import { auth } from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';
import { BookVersion } from '../types';
import {
  countWords,
  getLocalDateKey,
} from './readingStatsService';
import {
  enqueueReadingHistorySync,
  flushSyncOutbox,
  flushSyncOutboxKeepalive,
  removeOutboxHistory,
} from './syncOutboxService';

const MAX_ENTRIES_PER_DAY = 250;
const MAX_TOTAL_LOCAL_ENTRIES = 10000;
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

const historyEmitter = new EventTarget();
let activeUserId: string | null = null;
const inFlightSync = new Map<string, Promise<ReadingHistoryEntry[]>>();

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

function isOfflineNetworkError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('client is offline')
  );
}

function canWriteCloudForUid(uid: string | null): boolean {
  if (!uid || isNavigatorOffline()) return false;
  const current = auth.currentUser;
  return Boolean(current && current.uid === uid);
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

async function pushEntriesToNeon(
  uid: string,
  entries: ReadingHistoryEntry[],
): Promise<void> {
  if (!canWriteCloudForUid(uid) || entries.length === 0) return;

  const CHUNK_SIZE = 200;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    try {
      const res = await apiFetch('/api/user/reading-history/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: chunk }),
      });
      if (!res.ok) {
        throw new Error(`Reading history upsert failed (${res.status})`);
      }
    } catch (error) {
      if (isOfflineNetworkError(error)) return;
      console.warn('Reading history cloud save failed:', error);
      return;
    }
  }
}

export function flushPendingReadingHistorySync(uid?: string | null): void {
  const targetUid = uid ?? activeUserId ?? auth.currentUser?.uid ?? null;
  if (!targetUid) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    flushSyncOutboxKeepalive(targetUid);
    return;
  }
  void flushSyncOutbox(targetUid);
}

function scheduleCloudEntryFlush(uid: string, entry: ReadingHistoryEntry): void {
  if (!uid) return;
  if (auth.currentUser && auth.currentUser.uid !== uid) return;
  enqueueReadingHistorySync(uid, [
    entry as unknown as Record<string, unknown> & { id: string; dateKey?: string },
  ]);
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
    scheduleCloudEntryFlush(effectiveUid, sanitized);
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

  if (isNavigatorOffline()) {
    return getReadingHistoryEntries(uid);
  }

  const existing = inFlightSync.get(uid);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await apiFetch('/api/user/reading-history', { method: 'GET' });
      if (!res.ok) {
        throw new Error(`Reading history load failed (${res.status})`);
      }
      const data = await res.json();
      const rawEntries = Array.isArray(data?.entries) ? data.entries : [];
      const deleted = getDeletedIds();
      const cloudEntries: ReadingHistoryEntry[] = [];

      for (const rawEntry of rawEntries) {
        const clean = sanitizeEntry(rawEntry, uid);
        if (clean && !deleted.has(clean.id)) {
          cloudEntries.push(clean);
        }
      }

      const localEntries = getReadingHistoryEntries(uid).filter(
        (e) => !deleted.has(e.id),
      );
      const merged = pruneAndSortEntries([...cloudEntries, ...localEntries]);
      writeLocalEntries(merged, uid);
      notifyHistoryChange();

      // Push any local-only entries not yet in Neon
      if (canWriteCloudForUid(uid)) {
        const cloudIds = new Set(cloudEntries.map((e) => e.id));
        const localOnly = localEntries.filter((e) => !cloudIds.has(e.id));
        if (localOnly.length > 0) {
          void pushEntriesToNeon(uid, localOnly.slice(0, 500));
        }
      }

      return merged;
    } catch (error) {
      if (!isOfflineNetworkError(error)) {
        console.warn('Reading history cloud sync failed:', error);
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
 * Fetches another user's reading history from Neon in read-only mode
 * (used by admin accounts). Never writes to localStorage or mutates active user state.
 */
export async function fetchReadingHistoryForUser(
  targetUid: string,
): Promise<ReadingHistoryEntry[]> {
  if (!targetUid) return [];
  if (isNavigatorOffline()) {
    throw new Error('Cannot load user history while offline.');
  }

  const res = await apiFetch(
    `/api/admin/users/${encodeURIComponent(targetUid)}/reading-history`,
    { method: 'GET' },
  );
  if (!res.ok) {
    throw new Error(`Failed to load user reading history (${res.status})`);
  }
  const data = await res.json();
  const rawEntries = Array.isArray(data?.entries) ? data.entries : [];
  const cloudEntries: ReadingHistoryEntry[] = [];
  for (const rawEntry of rawEntries) {
    const clean = sanitizeEntry(rawEntry, targetUid);
    if (clean) cloudEntries.push(clean);
  }
  return pruneAndSortEntries(cloudEntries);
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
  const matchedIds = current
    .filter((item) => idSet.has(item.id))
    .map((item) => item.id);
  const idsToDelete = matchedIds.length > 0 ? matchedIds : Array.from(idSet);

  addDeletedIds(idsToDelete);
  const next = current.filter((item) => !idSet.has(item.id));
  writeLocalEntries(next, effectiveUid);
  notifyHistoryChange();

  if (effectiveUid) {
    removeOutboxHistory(effectiveUid, { entryIds: idsToDelete });
    if (canWriteCloudForUid(effectiveUid)) {
      try {
        await apiFetch('/api/user/reading-history/delete-entries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: idsToDelete }),
        });
      } catch (error) {
        if (!isOfflineNetworkError(error)) {
          console.warn('Reading history entries delete failed:', error);
        }
      }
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

  addDeletedIds(removedIds);
  const next = current.filter((item) => item.dateKey !== dateKey);
  writeLocalEntries(next, effectiveUid);
  notifyHistoryChange();

  if (effectiveUid) {
    removeOutboxHistory(effectiveUid, { dateKey });
    if (canWriteCloudForUid(effectiveUid)) {
      try {
        await apiFetch(
          `/api/user/reading-history/day/${encodeURIComponent(dateKey)}`,
          { method: 'DELETE' },
        );
      } catch (error) {
        if (!isOfflineNetworkError(error)) {
          console.warn('Reading history day clear failed:', error);
        }
      }
    }
  }
}

export async function clearAllReadingHistory(uid?: string | null): Promise<void> {
  const effectiveUid = resolveEffectiveUid(uid);
  const current = getReadingHistoryEntries(effectiveUid);
  addDeletedIds(current.map((item) => item.id));
  writeLocalEntries([], effectiveUid);
  notifyHistoryChange();

  if (effectiveUid) {
    removeOutboxHistory(effectiveUid, { all: true });
    if (canWriteCloudForUid(effectiveUid)) {
      try {
        await apiFetch('/api/user/reading-history', { method: 'DELETE' });
      } catch (error) {
        if (!isOfflineNetworkError(error)) {
          console.warn('Reading history clear all failed:', error);
        }
      }
    }
  }
}
