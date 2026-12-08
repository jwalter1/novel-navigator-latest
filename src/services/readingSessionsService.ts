import {
  auth,
  db,
  doc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
  limit,
  writeBatch,
  handleFirestoreError,
  OperationType,
  isFirestoreQuotaExceeded,
} from '../firebase';
import { BookVersion } from '../types';

export interface ReadingSessionRecord {
  id: string;
  uid?: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  wordsRead: number;
  passagesRead: number;
  durationSeconds: number;
  startedAt: number;
  endedAt: number;
  chapterTitle?: string;
  sceneTitle?: string;
}

export interface ReadingSessionInput {
  id?: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  wordsRead: number;
  passagesRead: number;
  durationSeconds: number;
  startedAt: number;
  endedAt: number;
  chapterTitle?: string;
  sceneTitle?: string;
}

const SESSIONS_STORAGE_KEY = 'visual_library_reading_sessions_v1';
const DELETED_SESSIONS_KEY = 'visual_library_deleted_sessions_v1';
const MAX_STORED_SESSIONS = 500;
const SESSION_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const MIN_SAVED_SESSION_SECONDS = 60;

const readingSessionsEmitter = new EventTarget();
let activeUserId: string | null = null;
let snapshotUnsubscribe: (() => void) | null = null;
let snapshotUid: string | null = null;
const inFlightHydration = new Map<string, Promise<ReadingSessionRecord[]>>();

function resolveEffectiveUid(explicitUid?: string | null): string | null {
  if (explicitUid) return explicitUid;
  if (activeUserId) return activeUserId;
  return auth.currentUser?.uid ?? null;
}

function getUserStorageKey(uid: string): string {
  return `${SESSIONS_STORAGE_KEY}:${uid}`;
}

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = (error as any)?.code;
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline')
  );
}

export function subscribeToReadingSessions(callback: () => void): () => void {
  readingSessionsEmitter.addEventListener('change', callback);
  return () => readingSessionsEmitter.removeEventListener('change', callback);
}

function notifyReadingSessionsChange(): void {
  readingSessionsEmitter.dispatchEvent(new Event('change'));
}

export function generateSessionId(endedAt: number = Date.now()): string {
  const safeTs = Math.max(1, Math.floor(endedAt));
  const rand = Math.random().toString(36).slice(2, 10);
  return `sess_${safeTs}_${rand}`.slice(0, 128);
}

function getDeletedSessionIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_SESSIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id) => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function addDeletedSessionIds(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const deleted = getDeletedSessionIds();
    for (const id of ids) {
      if (id && SESSION_ID_REGEX.test(id)) {
        deleted.add(id);
      }
    }
    const trimmed = Array.from(deleted).slice(-800);
    localStorage.setItem(DELETED_SESSIONS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota warnings
  }
}

function addDeletedSessionId(id: string): void {
  addDeletedSessionIds([id]);
}

function sanitizeSessionRecord(
  raw: any,
  fallbackUid?: string | null,
): ReadingSessionRecord | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawId = typeof raw.id === 'string' ? raw.id.trim().slice(0, 128) : '';
  if (!rawId || !SESSION_ID_REGEX.test(rawId)) return null;

  const novelId =
    typeof raw.novelId === 'string' ? raw.novelId.trim().slice(0, 128) : '';
  const novelTitle =
    typeof raw.novelTitle === 'string'
      ? raw.novelTitle.trim().slice(0, 250)
      : '';
  if (!novelId || !novelTitle) return null;

  const version: BookVersion =
    raw.version === 'unabridged' ? 'unabridged' : 'abridged';

  const wordsRead = Math.max(
    0,
    Math.min(1_000_000, Math.floor(Number(raw.wordsRead) || 0)),
  );
  const passagesRead = Math.max(
    0,
    Math.min(100_000, Math.floor(Number(raw.passagesRead) || 0)),
  );
  const durationSeconds = Math.max(
    0,
    Math.min(86_400, Math.floor(Number(raw.durationSeconds) || 0)),
  );

  if (wordsRead === 0 && durationSeconds === 0) return null;

  const now = Date.now();
  const rawEndedAt = Number(raw.endedAt);
  const endedAt =
    Number.isFinite(rawEndedAt) && rawEndedAt > 0
      ? Math.floor(rawEndedAt)
      : now;

  const rawStartedAt = Number(raw.startedAt);
  const startedAt =
    Number.isFinite(rawStartedAt) && rawStartedAt > 0
      ? Math.min(endedAt, Math.floor(rawStartedAt))
      : Math.max(1, endedAt - durationSeconds * 1000);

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

  return {
    id: rawId,
    ...(uidCandidate ? { uid: uidCandidate } : {}),
    novelId,
    novelTitle,
    ...(novelAuthor ? { novelAuthor } : {}),
    version,
    wordsRead,
    passagesRead,
    durationSeconds,
    startedAt,
    endedAt,
    ...(chapterTitle ? { chapterTitle } : {}),
    ...(sceneTitle ? { sceneTitle } : {}),
  };
}

function parseStoredSessions(
  raw: string | null,
  fallbackUid?: string | null,
): ReadingSessionRecord[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const deleted = getDeletedSessionIds();
    const byId = new Map<string, ReadingSessionRecord>();
    for (const item of parsed) {
      const clean = sanitizeSessionRecord(item, fallbackUid);
      if (clean && !deleted.has(clean.id)) {
        byId.set(clean.id, clean);
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, MAX_STORED_SESSIONS);
  } catch {
    return null;
  }
}

export function getReadingSessions(
  uidOverride?: string | null,
): ReadingSessionRecord[] {
  try {
    const uid = uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
    if (uid) {
      const userParsed = parseStoredSessions(
        localStorage.getItem(getUserStorageKey(uid)),
        uid,
      );
      if (userParsed) return userParsed;
    }
    const fallbackParsed = parseStoredSessions(
      localStorage.getItem(SESSIONS_STORAGE_KEY),
      uid,
    );
    return fallbackParsed || [];
  } catch {
    return [];
  }
}

function saveLocalReadingSessions(
  sessions: ReadingSessionRecord[],
  uidOverride?: string | null,
): ReadingSessionRecord[] {
  const uid = uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  const deleted = getDeletedSessionIds();
  const byId = new Map<string, ReadingSessionRecord>();

  for (const s of sessions) {
    const clean = sanitizeSessionRecord(s, uid);
    if (clean && !deleted.has(clean.id)) {
      byId.set(clean.id, clean);
    }
  }

  const normalized = Array.from(byId.values())
    .sort((a, b) => b.endedAt - a.endedAt)
    .slice(0, MAX_STORED_SESSIONS);

  try {
    const serialized = JSON.stringify(normalized);
    if (uid) {
      localStorage.setItem(getUserStorageKey(uid), serialized);
    }
    localStorage.setItem(SESSIONS_STORAGE_KEY, serialized);
  } catch (err) {
    console.warn('Failed to persist reading sessions locally:', err);
  }

  notifyReadingSessionsChange();
  return normalized;
}

function buildFirestoreSessionPayload(
  record: ReadingSessionRecord,
  uid: string,
): Record<string, any> {
  const payload: Record<string, any> = {
    id: record.id.slice(0, 128),
    uid: uid.slice(0, 128),
    novelId: record.novelId.slice(0, 128),
    novelTitle: record.novelTitle.slice(0, 250),
    version: record.version === 'unabridged' ? 'unabridged' : 'abridged',
    wordsRead: Math.max(0, Math.min(1_000_000, Math.floor(record.wordsRead))),
    passagesRead: Math.max(
      0,
      Math.min(100_000, Math.floor(record.passagesRead)),
    ),
    durationSeconds: Math.max(
      0,
      Math.min(86_400, Math.floor(record.durationSeconds)),
    ),
    startedAt: Math.max(1, Math.floor(record.startedAt)),
    endedAt: Math.max(
      Math.max(1, Math.floor(record.startedAt)),
      Math.floor(record.endedAt),
    ),
  };

  if (record.novelAuthor) {
    payload.novelAuthor = record.novelAuthor.slice(0, 200);
  }
  if (record.chapterTitle) {
    payload.chapterTitle = record.chapterTitle.slice(0, 250);
  }
  if (record.sceneTitle) {
    payload.sceneTitle = record.sceneTitle.slice(0, 250);
  }

  return payload;
}

async function writeSessionToCloud(
  uid: string,
  record: ReadingSessionRecord,
): Promise<void> {
  if (!uid || isFirestoreQuotaExceeded || isNavigatorOffline()) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  if (auth.currentUser.emailVerified !== true) return;

  const path = `users/${uid}/readingSessions/${record.id}`;
  const payload = buildFirestoreSessionPayload(record, uid);

  try {
    await setDoc(doc(db, path), payload);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function recordReadingSession(
  input: ReadingSessionInput,
  uidOverride?: string | null,
): ReadingSessionRecord | null {
  const effectiveUid =
    uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  const id =
    input.id && SESSION_ID_REGEX.test(input.id)
      ? input.id.slice(0, 128)
      : generateSessionId(input.endedAt);

  const sanitized = sanitizeSessionRecord(
    {
      ...input,
      id,
      uid: effectiveUid ?? undefined,
    },
    effectiveUid,
  );
  if (!sanitized || sanitized.durationSeconds <= MIN_SAVED_SESSION_SECONDS) {
    return null;
  }

  const existing = getReadingSessions(effectiveUid);
  saveLocalReadingSessions([sanitized, ...existing], effectiveUid);

  if (effectiveUid) {
    void writeSessionToCloud(effectiveUid, sanitized);
  }

  return sanitized;
}

export async function deleteReadingSession(
  sessionId: string,
  uidOverride?: string | null,
): Promise<void> {
  if (!sessionId || !SESSION_ID_REGEX.test(sessionId)) return;
  const effectiveUid =
    uidOverride !== undefined ? uidOverride : resolveEffectiveUid();

  addDeletedSessionId(sessionId);
  const remaining = getReadingSessions(effectiveUid).filter(
    (s) => s.id !== sessionId,
  );
  saveLocalReadingSessions(remaining, effectiveUid);

  if (
    !effectiveUid ||
    isFirestoreQuotaExceeded ||
    isNavigatorOffline() ||
    !auth.currentUser ||
    auth.currentUser.uid !== effectiveUid ||
    auth.currentUser.emailVerified !== true
  ) {
    return;
  }

  const path = `users/${effectiveUid}/readingSessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function canMutateCloudSessions(effectiveUid: string | null): effectiveUid is string {
  return Boolean(
    effectiveUid &&
      !isFirestoreQuotaExceeded &&
      !isNavigatorOffline() &&
      auth.currentUser &&
      auth.currentUser.uid === effectiveUid &&
      auth.currentUser.emailVerified === true,
  );
}

async function commitCloudSessionBatchDeletes(
  uid: string,
  sessionIds: string[],
): Promise<void> {
  if (sessionIds.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < sessionIds.length; i += CHUNK_SIZE) {
    const chunk = sessionIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, `users/${uid}/readingSessions/${id}`));
    }
    const path = `users/${uid}/readingSessions`;
    try {
      await batch.commit();
    } catch (error) {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function deleteReadingSessionsBatch(
  sessionIds: string[],
  uidOverride?: string | null,
): Promise<number> {
  const validIds = Array.from(
    new Set(
      sessionIds.filter((id) => typeof id === 'string' && SESSION_ID_REGEX.test(id)),
    ),
  );
  if (validIds.length === 0) return 0;

  const effectiveUid =
    uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  const idSet = new Set(validIds);

  addDeletedSessionIds(validIds);
  const current = getReadingSessions(effectiveUid);
  const remaining = current.filter((s) => !idSet.has(s.id));
  const deletedLocalCount = current.length - remaining.length;
  saveLocalReadingSessions(remaining, effectiveUid);

  if (canMutateCloudSessions(effectiveUid)) {
    await commitCloudSessionBatchDeletes(effectiveUid, validIds);
  }

  return deletedLocalCount > 0 ? deletedLocalCount : validIds.length;
}

export async function deleteAllReadingSessions(
  uidOverride?: string | null,
): Promise<number> {
  const effectiveUid =
    uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  const currentLocal = getReadingSessions(effectiveUid);
  const allIds = new Set<string>(currentLocal.map((s) => s.id));

  if (canMutateCloudSessions(effectiveUid)) {
    const path = `users/${effectiveUid}/readingSessions`;
    try {
      const snap = await getDocs(
        query(
          collection(db, path),
          where('uid', '==', effectiveUid),
          limit(MAX_STORED_SESSIONS),
        ),
      );
      snap.forEach((docSnap) => {
        if (SESSION_ID_REGEX.test(docSnap.id)) {
          allIds.add(docSnap.id);
        }
      });
    } catch (error) {
      if (!isOfflineFirestoreError(error)) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  }

  const idsToDelete = Array.from(allIds);
  if (idsToDelete.length === 0) return 0;

  addDeletedSessionIds(idsToDelete);
  saveLocalReadingSessions([], effectiveUid);

  if (canMutateCloudSessions(effectiveUid)) {
    await commitCloudSessionBatchDeletes(effectiveUid, idsToDelete);
  }

  return idsToDelete.length;
}

function mergeSessionLists(
  localSessions: ReadingSessionRecord[],
  cloudSessions: ReadingSessionRecord[],
  uid: string,
): {
  merged: ReadingSessionRecord[];
  localOnly: ReadingSessionRecord[];
  changedFromLocal: boolean;
} {
  const deleted = getDeletedSessionIds();
  const cloudMap = new Map<string, ReadingSessionRecord>();
  for (const c of cloudSessions) {
    if (!deleted.has(c.id)) {
      cloudMap.set(c.id, c);
    }
  }

  const mergedMap = new Map<string, ReadingSessionRecord>(cloudMap);
  const localOnly: ReadingSessionRecord[] = [];

  for (const l of localSessions) {
    if (deleted.has(l.id)) continue;
    // Skip records explicitly belonging to a different user
    if (l.uid && l.uid !== uid) continue;
    const withUid: ReadingSessionRecord = { ...l, uid };
    if (!cloudMap.has(l.id)) {
      localOnly.push(withUid);
      mergedMap.set(l.id, withUid);
    }
  }

  const merged = Array.from(mergedMap.values())
    .sort((a, b) => b.endedAt - a.endedAt)
    .slice(0, MAX_STORED_SESSIONS);

  const localIdsSig = localSessions.map((s) => `${s.id}:${s.endedAt}`).join('|');
  const mergedIdsSig = merged.map((s) => `${s.id}:${s.endedAt}`).join('|');

  return {
    merged,
    localOnly,
    changedFromLocal: localIdsSig !== mergedIdsSig,
  };
}

function attachReadingSessionsSnapshot(uid: string): void {
  if (!uid || isFirestoreQuotaExceeded) return;
  if (snapshotUid === uid && snapshotUnsubscribe) return;

  if (snapshotUnsubscribe) {
    snapshotUnsubscribe();
    snapshotUnsubscribe = null;
    snapshotUid = null;
  }

  const path = `users/${uid}/readingSessions`;
  const sessionsQuery = query(
    collection(db, path),
    where('uid', '==', uid),
    limit(MAX_STORED_SESSIONS),
  );

  snapshotUid = uid;
  snapshotUnsubscribe = onSnapshot(
    sessionsQuery,
    (snap) => {
      try {
        const cloudSessions: ReadingSessionRecord[] = [];
        snap.forEach((docSnap) => {
          const clean = sanitizeSessionRecord(
            { id: docSnap.id, ...docSnap.data() },
            uid,
          );
          if (clean) cloudSessions.push(clean);
        });

        const currentLocal = getReadingSessions(uid);
        const { merged, changedFromLocal } = mergeSessionLists(
          currentLocal,
          cloudSessions,
          uid,
        );
        if (changedFromLocal) {
          saveLocalReadingSessions(merged, uid);
        }
      } catch (err) {
        console.warn('Error processing readingSessions snapshot:', err);
      }
    },
    (error) => {
      if (isOfflineFirestoreError(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Never throw synchronously inside a Firestore onSnapshot callback
      }
    },
  );
}

export function setActiveReadingSessionsUser(uid: string | null): void {
  const prevUid = activeUserId;
  activeUserId = uid;

  if (!uid || (snapshotUid && snapshotUid !== uid)) {
    if (snapshotUnsubscribe) {
      snapshotUnsubscribe();
      snapshotUnsubscribe = null;
      snapshotUid = null;
    }
  }

  if (prevUid !== uid) {
    notifyReadingSessionsChange();
  }
}

export async function syncReadingSessionsFromCloud(
  uid: string,
): Promise<ReadingSessionRecord[]> {
  if (!uid) return getReadingSessions(null);
  setActiveReadingSessionsUser(uid);

  if (snapshotUid === uid && snapshotUnsubscribe) {
    return getReadingSessions(uid);
  }

  const existing = inFlightHydration.get(uid);
  if (existing) return existing;

  const task = (async (): Promise<ReadingSessionRecord[]> => {
    const initialLocal = getReadingSessions(uid);
    if (isFirestoreQuotaExceeded || isNavigatorOffline()) {
      return initialLocal;
    }

    const path = `users/${uid}/readingSessions`;
    try {
      const sessionsQuery = query(
        collection(db, path),
        where('uid', '==', uid),
        limit(MAX_STORED_SESSIONS),
      );
      const snap = await getDocs(sessionsQuery);
      const cloudSessions: ReadingSessionRecord[] = [];
      snap.forEach((docSnap) => {
        const clean = sanitizeSessionRecord(
          { id: docSnap.id, ...docSnap.data() },
          uid,
        );
        if (clean) cloudSessions.push(clean);
      });

      const freshLocal = getReadingSessions(uid);
      const { merged, localOnly } = mergeSessionLists(
        freshLocal,
        cloudSessions,
        uid,
      );

      saveLocalReadingSessions(merged, uid);

      // Push up to 40 unsynced local sessions to cloud
      if (localOnly.length > 0) {
        await Promise.all(
          localOnly.slice(0, 40).map((s) => writeSessionToCloud(uid, s)),
        );
      }

      return merged;
    } catch (error) {
      if (isOfflineFirestoreError(error)) {
        return getReadingSessions(uid);
      }
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Keep local sessions if cloud sync fails
      }
      return getReadingSessions(uid);
    } finally {
      inFlightHydration.delete(uid);
      if (activeUserId === uid) {
        attachReadingSessionsSnapshot(uid);
      }
    }
  })();

  inFlightHydration.set(uid, task);
  return task;
}
