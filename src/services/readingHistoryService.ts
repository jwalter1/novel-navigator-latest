import {
  auth,
  db,
  doc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  handleFirestoreError,
  OperationType,
  isFirestoreQuotaExceeded,
} from '../firebase';
import { BookVersion } from '../types';
import {
  countWords,
  getLocalDateKey,
} from './readingStatsService';

const MAX_ENTRIES_PER_DAY = 250;
const MAX_TOTAL_LOCAL_ENTRIES = 10000;
const CLOUD_FLUSH_DEBOUNCE_MS = 3500;
const STORAGE_KEY = 'visual_library_reading_history_v1';
const DELETED_KEY = 'visual_library_reading_history_deleted_v1';
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ENTRY_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export interface ReadingHistoryEntry {
  id: string;
  uid?: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  characterId?: string;
  speakerName?: string;
  text: string;
  wordCount: number;
  readAt: number;
  dateKey: string;
}

export interface ReadingHistoryInput {
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  characterId?: string;
  speakerName?: string;
  text: string;
  readAt?: number;
  uid?: string | null;
}

interface ReadingHistoryDayDoc {
  id: string;
  uid: string;
  dateKey: string;
  entries: ReadingHistoryEntry[];
  updatedAt: number;
}

const historyEmitter = new EventTarget();
let activeUserId: string | null = null;
const pendingCloudDays = new Map<string, Set<string>>(); // uid -> Set<dateKey>
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightSync = new Map<string, Promise<ReadingHistoryEntry[]>>();
let unloadHookRegistered = false;

function resolveEffectiveUid(explicitUid?: string | null): string | null {
  if (explicitUid) return explicitUid;
  if (activeUserId) return activeUserId;
  return auth.currentUser?.uid ?? null;
}

function getUserStorageKey(uid: string): string {
  return `${STORAGE_KEY}:${uid}`;
}

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline')
  );
}

function canWriteCloudForUid(uid: string | null): boolean {
  if (!uid || isFirestoreQuotaExceeded || isNavigatorOffline()) return false;
  const current = auth.currentUser;
  return Boolean(current && current.uid === uid && current.emailVerified === true);
}

function notifyHistoryChange(): void {
  historyEmitter.dispatchEvent(new Event('change'));
}

export function subscribeToReadingHistory(callback: () => void): () => void {
  historyEmitter.addEventListener('change', callback);
  return () => historyEmitter.removeEventListener('change', callback);
}

function isValidDateKey(dateKey: string): boolean {
  return DATE_KEY_REGEX.test(dateKey);
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function buildDailyEntryId(
  dateKey: string,
  novelId: string,
  version: BookVersion,
  chapterIndex: number,
  sceneIndex: number,
  dialogueIndex: number,
): string {
  const compactDate = dateKey.replace(/-/g, '');
  const locKey = `${novelId}|${version}|${chapterIndex}|${sceneIndex}|${dialogueIndex}`;
  return `rh_${compactDate}_${fnv1aHash(locKey)}`.slice(0, 128);
}

function getDeletedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function addDeletedIds(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const set = getDeletedIds();
    for (const id of ids) {
      if (id && ENTRY_ID_REGEX.test(id)) set.add(id);
    }
    localStorage.setItem(DELETED_KEY, JSON.stringify(Array.from(set).slice(-1500)));
  } catch {
    // ignore storage quota errors
  }
}

function removeDeletedId(id: string): void {
  try {
    const set = getDeletedIds();
    if (!set.has(id)) return;
    set.delete(id);
    localStorage.setItem(DELETED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function sanitizeEntry(
  raw: any,
  fallbackUid?: string | null,
): ReadingHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;

  const novelId =
    typeof raw.novelId === 'string' ? raw.novelId.trim().slice(0, 128) : '';
  const novelTitle =
    typeof raw.novelTitle === 'string'
      ? raw.novelTitle.trim().slice(0, 250)
      : '';
  const text =
    typeof raw.text === 'string'
      ? raw.text.replace(/\s+/g, ' ').trim().slice(0, 1200)
      : '';
  if (!novelId || !novelTitle || !text) return null;

  const version: BookVersion =
    raw.version === 'unabridged' ? 'unabridged' : 'abridged';

  const chapterIndex = Math.max(0, Math.floor(Number(raw.chapterIndex) || 0));
  const sceneIndex = Math.max(0, Math.floor(Number(raw.sceneIndex) || 0));
  const dialogueIndex = Math.max(0, Math.floor(Number(raw.dialogueIndex) || 0));

  const rawReadAt = Number(raw.readAt);
  const readAt =
    Number.isFinite(rawReadAt) && rawReadAt > 0
      ? Math.floor(rawReadAt)
      : Date.now();

  const dateKey =
    typeof raw.dateKey === 'string' && DATE_KEY_REGEX.test(raw.dateKey)
      ? raw.dateKey
      : getLocalDateKey(new Date(readAt));

  if (!isValidDateKey(dateKey)) return null;

  const rawId =
    typeof raw.id === 'string' && ENTRY_ID_REGEX.test(raw.id.trim())
      ? raw.id.trim().slice(0, 128)
      : buildDailyEntryId(
          dateKey,
          novelId,
          version,
          chapterIndex,
          sceneIndex,
          dialogueIndex,
        );

  const uidCandidate =
    typeof raw.uid === 'string' && raw.uid.trim()
      ? raw.uid.trim().slice(0, 128)
      : fallbackUid
        ? fallbackUid.slice(0, 128)
        : undefined;

  const novelAuthor =
    typeof raw.novelAuthor === 'string' && raw.novelAuthor.trim()
      ? raw.novelAuthor.trim().slice(0, 200)
      : undefined;

  const chapterTitle =
    typeof raw.chapterTitle === 'string' && raw.chapterTitle.trim()
      ? raw.chapterTitle.trim().slice(0, 250)
      : undefined;

  const sceneTitle =
    typeof raw.sceneTitle === 'string' && raw.sceneTitle.trim()
      ? raw.sceneTitle.trim().slice(0, 250)
      : undefined;

  const characterId =
    typeof raw.characterId === 'string' && raw.characterId.trim()
      ? raw.characterId.trim().slice(0, 120)
      : undefined;

  const speakerName =
    typeof raw.speakerName === 'string' && raw.speakerName.trim()
      ? raw.speakerName.trim().slice(0, 160)
      : undefined;

  const wordCount = Math.max(
    1,
    Math.min(10000, Math.floor(Number(raw.wordCount) || countWords(text) || 1)),
  );

  return {
    id: rawId,
    ...(uidCandidate ? { uid: uidCandidate } : {}),
    novelId,
    novelTitle,
    ...(novelAuthor ? { novelAuthor } : {}),
    version,
    chapterIndex,
    sceneIndex,
    dialogueIndex,
    ...(chapterTitle ? { chapterTitle } : {}),
    ...(sceneTitle ? { sceneTitle } : {}),
    ...(characterId ? { characterId } : {}),
    ...(speakerName ? { speakerName } : {}),
    text,
    wordCount,
    readAt,
    dateKey,
  };
}

function pruneAndSortEntries(entries: ReadingHistoryEntry[]): ReadingHistoryEntry[] {
  const byId = new Map<string, ReadingHistoryEntry>();
  for (const item of entries) {
    if (!isValidDateKey(item.dateKey)) continue;
    const prev = byId.get(item.id);
    if (!prev || item.readAt >= prev.readAt) {
      byId.set(item.id, item);
    }
  }

  // Enforce per-day cap (most recent 250 dialogs per day)
  const byDay = new Map<string, ReadingHistoryEntry[]>();
  for (const item of byId.values()) {
    const bucket = byDay.get(item.dateKey);
    if (bucket) {
      bucket.push(item);
    } else {
      byDay.set(item.dateKey, [item]);
    }
  }

  const kept: ReadingHistoryEntry[] = [];
  for (const list of byDay.values()) {
    list.sort((a, b) => b.readAt - a.readAt);
    kept.push(...list.slice(0, MAX_ENTRIES_PER_DAY));
  }

  kept.sort((a, b) => b.readAt - a.readAt);
  return kept.slice(0, MAX_TOTAL_LOCAL_ENTRIES);
}

function readLocalRaw(storageKey: string, fallbackUid?: string | null): ReadingHistoryEntry[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean: ReadingHistoryEntry[] = [];
    for (const item of parsed) {
      const sanitized = sanitizeEntry(item, fallbackUid);
      if (sanitized) clean.push(sanitized);
    }
    return pruneAndSortEntries(clean);
  } catch {
    return [];
  }
}

function writeLocalEntries(
  entries: ReadingHistoryEntry[],
  uid?: string | null,
): void {
  const pruned = pruneAndSortEntries(entries);
  const effectiveUid = resolveEffectiveUid(uid);
  const key = effectiveUid ? getUserStorageKey(effectiveUid) : STORAGE_KEY;
  try {
    localStorage.setItem(key, JSON.stringify(pruned));
  } catch {
    // If localStorage is tight, retry progressively with smaller local caches (full history stays in Firestore)
    for (const cap of [4000, 1500, 600]) {
      if (pruned.length <= cap) continue;
      try {
        localStorage.setItem(key, JSON.stringify(pruned.slice(0, cap)));
        return;
      } catch {
        // continue trying smaller cap
      }
    }
  }
}

export function getReadingHistoryEntries(
  uid?: string | null,
): ReadingHistoryEntry[] {
  const effectiveUid = resolveEffectiveUid(uid);
  if (effectiveUid) {
    const userEntries = readLocalRaw(getUserStorageKey(effectiveUid), effectiveUid);
    const guestEntries = readLocalRaw(STORAGE_KEY, effectiveUid);
    if (guestEntries.length > 0) {
      const deleted = getDeletedIds();
      const merged = pruneAndSortEntries([
        ...userEntries,
        ...guestEntries.filter((e) => !deleted.has(e.id)),
      ]);
      writeLocalEntries(merged, effectiveUid);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      return merged;
    }
    return userEntries;
  }
  return readLocalRaw(STORAGE_KEY, null);
}

function buildDayDocPayload(
  uid: string,
  dateKey: string,
  dayEntries: ReadingHistoryEntry[],
): ReadingHistoryDayDoc {
  const trimmed = [...dayEntries]
    .sort((a, b) => b.readAt - a.readAt)
    .slice(0, MAX_ENTRIES_PER_DAY)
    .map((entry) => {
      const clean: ReadingHistoryEntry = {
        id: entry.id,
        novelId: entry.novelId,
        novelTitle: entry.novelTitle,
        version: entry.version,
        chapterIndex: entry.chapterIndex,
        sceneIndex: entry.sceneIndex,
        dialogueIndex: entry.dialogueIndex,
        text: entry.text.slice(0, 1200),
        wordCount: entry.wordCount,
        readAt: entry.readAt,
        dateKey: entry.dateKey,
      };
      if (entry.novelAuthor) clean.novelAuthor = entry.novelAuthor;
      if (entry.chapterTitle) clean.chapterTitle = entry.chapterTitle;
      if (entry.sceneTitle) clean.sceneTitle = entry.sceneTitle;
      if (entry.characterId) clean.characterId = entry.characterId;
      if (entry.speakerName) clean.speakerName = entry.speakerName;
      return clean;
    });

  return {
    id: dateKey,
    uid,
    dateKey,
    entries: trimmed,
    updatedAt: Date.now(),
  };
}

async function flushDayToFirestore(uid: string, dateKey: string): Promise<void> {
  if (!canWriteCloudForUid(uid)) return;
  if (!isValidDateKey(dateKey)) return;

  const allEntries = getReadingHistoryEntries(uid);
  const dayEntries = allEntries.filter((e) => e.dateKey === dateKey);
  const docPath = `users/${uid}/readingHistory/${dateKey}`;

  try {
    if (dayEntries.length === 0) {
      await deleteDoc(doc(db, 'users', uid, 'readingHistory', dateKey));
      return;
    }
    const payload = buildDayDocPayload(uid, dateKey, dayEntries);
    await setDoc(doc(db, 'users', uid, 'readingHistory', dateKey), payload);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    try {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    } catch {
      // Never crash reading flow if cloud sync fails
    }
  }
}

export function flushPendingReadingHistorySync(uid?: string | null): void {
  const targets = uid ? [uid] : Array.from(pendingCloudDays.keys());
  for (const targetUid of targets) {
    const timer = flushTimers.get(targetUid);
    if (timer) {
      clearTimeout(timer);
      flushTimers.delete(targetUid);
    }
    const daySet = pendingCloudDays.get(targetUid);
    if (!daySet || daySet.size === 0) continue;
    const daysToFlush = Array.from(daySet);
    daySet.clear();
    for (const dateKey of daysToFlush) {
      void flushDayToFirestore(targetUid, dateKey);
    }
  }
}

function ensureUnloadFlushRegistered(): void {
  if (unloadHookRegistered || typeof window === 'undefined') return;
  unloadHookRegistered = true;
  const handleFlush = () => flushPendingReadingHistorySync();
  window.addEventListener('pagehide', handleFlush);
  window.addEventListener('beforeunload', handleFlush);
}

function scheduleCloudDayFlush(uid: string, dateKey: string): void {
  if (!canWriteCloudForUid(uid)) return;
  ensureUnloadFlushRegistered();

  let daySet = pendingCloudDays.get(uid);
  if (!daySet) {
    daySet = new Set<string>();
    pendingCloudDays.set(uid, daySet);
  }
  daySet.add(dateKey);

  const existingTimer = flushTimers.get(uid);
  if (existingTimer) clearTimeout(existingTimer);
  const timer = setTimeout(() => {
    flushTimers.delete(uid);
    flushPendingReadingHistorySync(uid);
  }, CLOUD_FLUSH_DEBOUNCE_MS);
  flushTimers.set(uid, timer);
}

export function recordReadingHistoryDialogue(
  input: ReadingHistoryInput,
): ReadingHistoryEntry | null {
  const readAt =
    typeof input.readAt === 'number' && Number.isFinite(input.readAt) && input.readAt > 0
      ? Math.floor(input.readAt)
      : Date.now();
  const dateKey = getLocalDateKey(new Date(readAt));
  const effectiveUid = resolveEffectiveUid(input.uid);

  const entryId = buildDailyEntryId(
    dateKey,
    input.novelId,
    input.version,
    input.chapterIndex,
    input.sceneIndex,
    input.dialogueIndex,
  );

  const sanitized = sanitizeEntry(
    {
      ...input,
      id: entryId,
      readAt,
      dateKey,
      wordCount: countWords(input.text),
    },
    effectiveUid,
  );
  if (!sanitized) return null;

  removeDeletedId(sanitized.id);

  const current = getReadingHistoryEntries(effectiveUid);
  const existingIdx = current.findIndex((item) => item.id === sanitized.id);

  let nextList: ReadingHistoryEntry[];
  if (existingIdx >= 0) {
    // Avoid redundant storage churn if the exact same dialog was recorded seconds ago
    if (Math.abs(sanitized.readAt - current[existingIdx].readAt) < 2000) {
      return current[existingIdx];
    }
    nextList = [
      sanitized,
      ...current.slice(0, existingIdx),
      ...current.slice(existingIdx + 1),
    ];
  } else {
    nextList = [sanitized, ...current];
  }

  writeLocalEntries(nextList, effectiveUid);
  notifyHistoryChange();

  if (effectiveUid) {
    scheduleCloudDayFlush(effectiveUid, dateKey);
  }

  return sanitized;
}

export function setActiveReadingHistoryUser(uid: string | null): void {
  if (activeUserId && activeUserId !== uid) {
    flushPendingReadingHistorySync(activeUserId);
  }
  activeUserId = uid;
  notifyHistoryChange();
}

export async function syncReadingHistoryFromCloud(
  uid: string,
): Promise<ReadingHistoryEntry[]> {
  if (!uid) return getReadingHistoryEntries(null);
  activeUserId = uid;

  if (isFirestoreQuotaExceeded || isNavigatorOffline()) {
    return getReadingHistoryEntries(uid);
  }

  const existing = inFlightSync.get(uid);
  if (existing) return existing;

  const task = (async () => {
    const colPath = `users/${uid}/readingHistory`;
    try {
      const q = query(
        collection(db, 'users', uid, 'readingHistory'),
        where('uid', '==', uid),
      );
      const snap = await getDocs(q);
      const deleted = getDeletedIds();
      const cloudEntries: ReadingHistoryEntry[] = [];

      snap.forEach((docSnap) => {
        const data = docSnap.data();
        const docDateKey =
          typeof data?.dateKey === 'string' ? data.dateKey : docSnap.id;
        if (!isValidDateKey(docDateKey)) {
          return;
        }
        if (Array.isArray(data?.entries)) {
          for (const rawEntry of data.entries) {
            const clean = sanitizeEntry(
              { ...rawEntry, dateKey: rawEntry?.dateKey || docDateKey },
              uid,
            );
            if (clean && !deleted.has(clean.id)) {
              cloudEntries.push(clean);
            }
          }
        }
      });

      const localEntries = getReadingHistoryEntries(uid).filter(
        (e) => !deleted.has(e.id),
      );
      const merged = pruneAndSortEntries([...cloudEntries, ...localEntries]);
      writeLocalEntries(merged, uid);
      notifyHistoryChange();

      // If local had entries not yet in cloud, push their days
      if (canWriteCloudForUid(uid)) {
        const cloudIds = new Set(cloudEntries.map((e) => e.id));
        const daysToPush = new Set<string>();
        for (const localEntry of localEntries) {
          if (!cloudIds.has(localEntry.id)) {
            daysToPush.add(localEntry.dateKey);
          }
        }
        for (const dayKey of daysToPush) {
          scheduleCloudDayFlush(uid, dayKey);
        }
      }

      return merged;
    } catch (error) {
      if (!isOfflineFirestoreError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, colPath);
        } catch {
          // fall back gracefully to local cache
        }
      }
      return getReadingHistoryEntries(uid);
    } finally {
      inFlightSync.delete(uid);
    }
  })();

  inFlightSync.set(uid, task);
  return task;
}

/**
 * Fetches another user's reading history from Firestore in read-only mode
 * (used by admin accounts). Never writes to localStorage or mutates active user state.
 */
export async function fetchReadingHistoryForUser(
  targetUid: string,
): Promise<ReadingHistoryEntry[]> {
  if (!targetUid) return [];
  if (isFirestoreQuotaExceeded || isNavigatorOffline()) {
    throw new Error('Cannot load user history while offline or over quota.');
  }

  const colPath = `users/${targetUid}/readingHistory`;
  try {
    const q = query(
      collection(db, 'users', targetUid, 'readingHistory'),
      where('uid', '==', targetUid),
    );
    const snap = await getDocs(q);
    const cloudEntries: ReadingHistoryEntry[] = [];

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const docDateKey =
        typeof data?.dateKey === 'string' ? data.dateKey : docSnap.id;
      if (!isValidDateKey(docDateKey)) {
        return;
      }
      if (Array.isArray(data?.entries)) {
        for (const rawEntry of data.entries) {
          const clean = sanitizeEntry(
            { ...rawEntry, dateKey: rawEntry?.dateKey || docDateKey },
            targetUid,
          );
          if (clean) {
            cloudEntries.push(clean);
          }
        }
      }
    });

    return pruneAndSortEntries(cloudEntries);
  } catch (error) {
    if (!isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
    throw error;
  }
}

export async function deleteReadingHistoryEntry(
  entryId: string,
  uid?: string | null,
): Promise<void> {
  await deleteReadingHistoryEntries([entryId], uid);
}

export async function deleteReadingHistoryEntries(
  entryIds: string[],
  uid?: string | null,
): Promise<void> {
  if (!entryIds.length) return;
  const idSet = new Set(entryIds);
  const effectiveUid = resolveEffectiveUid(uid);
  const current = getReadingHistoryEntries(effectiveUid);
  const affectedDays = new Set<string>();
  const matchedIds: string[] = [];

  for (const item of current) {
    if (idSet.has(item.id)) {
      affectedDays.add(item.dateKey);
      matchedIds.push(item.id);
    }
  }
  if (matchedIds.length === 0) return;

  addDeletedIds(matchedIds);
  const next = current.filter((item) => !idSet.has(item.id));
  writeLocalEntries(next, effectiveUid);
  notifyHistoryChange();

  if (effectiveUid && canWriteCloudForUid(effectiveUid)) {
    for (const dateKey of affectedDays) {
      await flushDayToFirestore(effectiveUid, dateKey);
    }
  }
}

export async function clearReadingHistoryDay(
  dateKey: string,
  uid?: string | null,
): Promise<void> {
  if (!DATE_KEY_REGEX.test(dateKey)) return;
  const effectiveUid = resolveEffectiveUid(uid);
  const current = getReadingHistoryEntries(effectiveUid);
  const removedIds = current
    .filter((item) => item.dateKey === dateKey)
    .map((item) => item.id);
  if (removedIds.length === 0) return;

  addDeletedIds(removedIds);
  const next = current.filter((item) => item.dateKey !== dateKey);
  writeLocalEntries(next, effectiveUid);
  notifyHistoryChange();

  if (effectiveUid && canWriteCloudForUid(effectiveUid)) {
    await flushDayToFirestore(effectiveUid, dateKey);
  }
}

export async function clearAllReadingHistory(uid?: string | null): Promise<void> {
  const effectiveUid = resolveEffectiveUid(uid);
  const current = getReadingHistoryEntries(effectiveUid);
  const dayKeys = Array.from(new Set(current.map((item) => item.dateKey)));
  addDeletedIds(current.map((item) => item.id));
  writeLocalEntries([], effectiveUid);
  notifyHistoryChange();

  if (effectiveUid && canWriteCloudForUid(effectiveUid)) {
    for (const dateKey of dayKeys) {
      await flushDayToFirestore(effectiveUid, dateKey);
    }
  }
}
