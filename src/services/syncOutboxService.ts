import { auth } from '../firebase';
import { apiFetch, apiKeepalivePost } from '../lib/apiAuthFetch';
import { beginCloudSyncOperation } from './cloudSyncStatusService';
import { isAppOffline, onAppReconnect } from './offlineModeService';

const OUTBOX_STORAGE_PREFIX = 'visual_library_sync_outbox_v1';
const MAX_OUTBOX_PROGRESS = 100;
const MAX_OUTBOX_SESSIONS = 150;
const MAX_OUTBOX_HISTORY = 500;
const KEEPALIVE_MAX_BYTES = 52_000;
const KEEPALIVE_DEDUPE_WINDOW_MS = 400;
const PROGRESS_DEBOUNCE_MS = 250;
const HISTORY_DEBOUNCE_MS = 1800;
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

export interface OutboxProgressPayload {
  novelId: string;
  version: string;
  sceneProgress: Record<string, number>;
  lastPosition?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  };
  updatedAt: string;
  summary?: Record<string, unknown>;
  deleted?: boolean;
  overwrite?: boolean;
}

interface OutboxProgressItem extends OutboxProgressPayload {
  seq: number;
}

interface OutboxSessionItem {
  id: string;
  payload: Record<string, unknown>;
  seq: number;
}

interface OutboxHistoryItem {
  id: string;
  dateKey?: string;
  entry: Record<string, unknown>;
  seq: number;
}

interface UserSyncOutbox {
  nextSeq: number;
  progress: Record<string, OutboxProgressItem>;
  sessions: Record<string, OutboxSessionItem>;
  history: Record<string, OutboxHistoryItem>;
}

interface FlushedSnapshot {
  progress: Map<string, number>;
  sessions: Map<string, number>;
  history: Map<string, number>;
}

interface SyncBatchResponse {
  ok?: boolean;
  savedProgressKeys?: string[];
  savedSessionIds?: string[];
  savedHistoryIds?: string[];
}

let activeOutboxUid: string | null = null;
let lifecycleListenersRegistered = false;
const memoryCache = new Map<string, UserSyncOutbox>();
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const retryAttempts = new Map<string, number>();
const inFlightFlushes = new Map<string, Promise<void>>();
const lastKeepaliveDispatch = new Map<string, { sig: string; at: number }>();
const outboxChangeListeners = new Set<() => void>();

function notifyOutboxChange(): void {
  for (const listener of outboxChangeListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function getOutboxStorageKey(uid: string): string {
  return `${OUTBOX_STORAGE_PREFIX}:${uid}`;
}

function normalizeVersion(version?: string | null): string {
  return version === 'abridged' || version === 'unabridged' ? version : '';
}

export function buildProgressOutboxKey(novelId: string, version?: string | null): string {
  return `${novelId}::${normalizeVersion(version)}`;
}

function createEmptyOutbox(): UserSyncOutbox {
  return {
    nextSeq: 1,
    progress: {},
    sessions: {},
    history: {},
  };
}

function isOutboxEmpty(outbox: UserSyncOutbox): boolean {
  return (
    Object.keys(outbox.progress).length === 0 &&
    Object.keys(outbox.sessions).length === 0 &&
    Object.keys(outbox.history).length === 0
  );
}

function isNavigatorOffline(): boolean {
  return isAppOffline();
}

function canSyncForUid(uid: string | null | undefined): uid is string {
  if (!uid || isNavigatorOffline()) return false;
  return Boolean(auth.currentUser && auth.currentUser.uid === uid);
}

function loadOutbox(uid: string): UserSyncOutbox {
  const cached = memoryCache.get(uid);
  if (cached) return cached;

  if (typeof localStorage === 'undefined') {
    const empty = createEmptyOutbox();
    memoryCache.set(uid, empty);
    return empty;
  }

  try {
    const raw = localStorage.getItem(getOutboxStorageKey(uid));
    if (!raw) {
      const empty = createEmptyOutbox();
      memoryCache.set(uid, empty);
      return empty;
    }
    const parsed = JSON.parse(raw) as Partial<UserSyncOutbox>;
    const normalized: UserSyncOutbox = {
      nextSeq:
        typeof parsed.nextSeq === 'number' && Number.isFinite(parsed.nextSeq) && parsed.nextSeq >= 1
          ? Math.floor(parsed.nextSeq)
          : 1,
      progress:
        parsed.progress && typeof parsed.progress === 'object' ? { ...parsed.progress } : {},
      sessions:
        parsed.sessions && typeof parsed.sessions === 'object' ? { ...parsed.sessions } : {},
      history:
        parsed.history && typeof parsed.history === 'object' ? { ...parsed.history } : {},
    };
    memoryCache.set(uid, normalized);
    return normalized;
  } catch {
    const empty = createEmptyOutbox();
    memoryCache.set(uid, empty);
    return empty;
  }
}

function persistOutbox(uid: string, outbox: UserSyncOutbox): void {
  memoryCache.set(uid, outbox);
  if (typeof localStorage === 'undefined') return;
  const key = getOutboxStorageKey(uid);
  try {
    if (isOutboxEmpty(outbox)) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(outbox));
    }
  } catch {
    // Trim oldest history entries first if localStorage quota is tight
    const historyKeys = Object.keys(outbox.history);
    if (historyKeys.length > 50) {
      const sorted = historyKeys
        .map((id) => outbox.history[id])
        .sort((a, b) => b.seq - a.seq)
        .slice(0, 50);
      outbox.history = {};
      for (const item of sorted) {
        outbox.history[item.id] = item;
      }
      try {
        localStorage.setItem(key, JSON.stringify(outbox));
      } catch {
        // Non-fatal: in-memory outbox still flushes on active session
      }
    }
  }
  notifyOutboxChange();
}

function trimOutboxBounds(outbox: UserSyncOutbox): void {
  const progressEntries = Object.entries(outbox.progress);
  if (progressEntries.length > MAX_OUTBOX_PROGRESS) {
    progressEntries.sort((a, b) => b[1].seq - a[1].seq);
    outbox.progress = Object.fromEntries(progressEntries.slice(0, MAX_OUTBOX_PROGRESS));
  }

  const sessionEntries = Object.entries(outbox.sessions);
  if (sessionEntries.length > MAX_OUTBOX_SESSIONS) {
    sessionEntries.sort((a, b) => b[1].seq - a[1].seq);
    outbox.sessions = Object.fromEntries(sessionEntries.slice(0, MAX_OUTBOX_SESSIONS));
  }

  const historyEntries = Object.entries(outbox.history);
  if (historyEntries.length > MAX_OUTBOX_HISTORY) {
    historyEntries.sort((a, b) => b[1].seq - a[1].seq);
    outbox.history = Object.fromEntries(historyEntries.slice(0, MAX_OUTBOX_HISTORY));
  }
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

function clearConfirmedItems(
  uid: string,
  snapshot: FlushedSnapshot,
  response?: SyncBatchResponse | null,
): boolean {
  const outbox = loadOutbox(uid);
  let mutated = false;

  const confirmedProgress = response?.savedProgressKeys
    ? new Set(response.savedProgressKeys)
    : null;
  const confirmedSessions = response?.savedSessionIds
    ? new Set(response.savedSessionIds)
    : null;
  const confirmedHistory = response?.savedHistoryIds
    ? new Set(response.savedHistoryIds)
    : null;

  for (const [key, seq] of snapshot.progress.entries()) {
    if (confirmedProgress && !confirmedProgress.has(key)) continue;
    const current = outbox.progress[key];
    if (current && current.seq === seq) {
      delete outbox.progress[key];
      mutated = true;
    }
  }

  for (const [id, seq] of snapshot.sessions.entries()) {
    if (confirmedSessions && !confirmedSessions.has(id)) continue;
    const current = outbox.sessions[id];
    if (current && current.seq === seq) {
      delete outbox.sessions[id];
      mutated = true;
    }
  }

  for (const [id, seq] of snapshot.history.entries()) {
    if (confirmedHistory && !confirmedHistory.has(id)) continue;
    const current = outbox.history[id];
    if (current && current.seq === seq) {
      delete outbox.history[id];
      mutated = true;
    }
  }

  if (mutated) {
    persistOutbox(uid, outbox);
  }
  return mutated;
}

function scheduleFlush(uid: string, delayMs: number): void {
  if (typeof window === 'undefined') return;
  const existing = flushTimers.get(uid);
  if (existing) {
    if (delayMs > 0) {
      clearTimeout(existing);
    } else {
      clearTimeout(existing);
      flushTimers.delete(uid);
      void flushSyncOutbox(uid);
      return;
    }
  }
  if (delayMs <= 0) {
    void flushSyncOutbox(uid);
    return;
  }
  const timer = setTimeout(() => {
    flushTimers.delete(uid);
    void flushSyncOutbox(uid);
  }, delayMs);
  flushTimers.set(uid, timer);
}

function scheduleRetry(uid: string): void {
  if (typeof window === 'undefined' || retryTimers.has(uid)) return;
  const attempt = retryAttempts.get(uid) ?? 0;
  const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempts.set(uid, attempt + 1);
  const timer = setTimeout(() => {
    retryTimers.delete(uid);
    void flushSyncOutbox(uid);
  }, delay);
  retryTimers.set(uid, timer);
}

function clearPendingTimers(uid: string): void {
  const ft = flushTimers.get(uid);
  if (ft) {
    clearTimeout(ft);
    flushTimers.delete(uid);
  }
  const rt = retryTimers.get(uid);
  if (rt) {
    clearTimeout(rt);
    retryTimers.delete(uid);
  }
}

function buildKeepaliveBatch(uid: string): {
  bodyJson: string;
  snapshot: FlushedSnapshot;
  sig: string;
} | null {
  const outbox = loadOutbox(uid);
  if (isOutboxEmpty(outbox)) return null;

  const progressPayload: OutboxProgressPayload[] = [];
  const sessionsPayload: Record<string, unknown>[] = [];
  const historyPayload: Record<string, unknown>[] = [];
  const snapshot: FlushedSnapshot = {
    progress: new Map(),
    sessions: new Map(),
    history: new Map(),
  };

  // Prioritize sessions (small, finalized on close) -> progress (newest first) -> history (newest first)
  const sessionsSorted = Object.values(outbox.sessions).sort((a, b) => b.seq - a.seq);
  const progressSorted = Object.entries(outbox.progress).sort((a, b) => b[1].seq - a[1].seq);
  const historySorted = Object.values(outbox.history).sort((a, b) => b.seq - a.seq);

  let currentBytes = 64; // base JSON envelope overhead

  for (const s of sessionsSorted.slice(0, 60)) {
    const serialized = JSON.stringify(s.payload);
    const itemBytes = getUtf8ByteLength(serialized) + 2;
    if (currentBytes + itemBytes > KEEPALIVE_MAX_BYTES && sessionsPayload.length > 0) {
      break;
    }
    if (currentBytes + itemBytes <= KEEPALIVE_MAX_BYTES) {
      sessionsPayload.push(s.payload);
      snapshot.sessions.set(s.id, s.seq);
      currentBytes += itemBytes;
    }
  }

  for (const [key, item] of progressSorted.slice(0, 40)) {
    const { seq: _seq, ...clean } = item;
    const serialized = JSON.stringify(clean);
    const itemBytes = getUtf8ByteLength(serialized) + 2;
    if (currentBytes + itemBytes <= KEEPALIVE_MAX_BYTES) {
      progressPayload.push(clean);
      snapshot.progress.set(key, item.seq);
      currentBytes += itemBytes;
    }
  }

  for (const h of historySorted.slice(0, 200)) {
    const serialized = JSON.stringify(h.entry);
    const itemBytes = getUtf8ByteLength(serialized) + 2;
    if (currentBytes + itemBytes > KEEPALIVE_MAX_BYTES) break;
    historyPayload.push(h.entry);
    snapshot.history.set(h.id, h.seq);
    currentBytes += itemBytes;
  }

  if (
    progressPayload.length === 0 &&
    sessionsPayload.length === 0 &&
    historyPayload.length === 0
  ) {
    return null;
  }

  const bodyJson = JSON.stringify({
    ...(progressPayload.length > 0 ? { progress: progressPayload } : {}),
    ...(sessionsPayload.length > 0 ? { sessions: sessionsPayload } : {}),
    ...(historyPayload.length > 0 ? { historyEntries: historyPayload } : {}),
  });

  const sig = [
    ...Array.from(snapshot.progress.entries()).map(([k, s]) => `p:${k}=${s}`),
    ...Array.from(snapshot.sessions.entries()).map(([k, s]) => `s:${k}=${s}`),
    ...Array.from(snapshot.history.entries()).map(([k, s]) => `h:${k}=${s}`),
  ].join('|');

  return { bodyJson, snapshot, sig };
}

/**
 * Synchronously dispatches a `fetch(..., { keepalive: true })` batch request for any
 * dirty progress, session, or reading history records. Safe to call directly inside
 * `pagehide`, `beforeunload`, and `visibilitychange` (hidden) handlers.
 *
 * Items remain in the durable `localStorage` outbox until the server confirms persistence
 * (so offline/interrupted closes automatically retry on next app open).
 */
export function flushSyncOutboxKeepalive(uidOverride?: string | null): boolean {
  const uid = uidOverride ?? activeOutboxUid ?? auth.currentUser?.uid ?? null;
  if (!canSyncForUid(uid)) return false;

  const pending = buildKeepaliveBatch(uid);
  if (!pending) return false;

  const now = Date.now();
  const prev = lastKeepaliveDispatch.get(uid);
  if (prev && prev.sig === pending.sig && now - prev.at < KEEPALIVE_DEDUPE_WINDOW_MS) {
    return true;
  }

  const responsePromise = apiKeepalivePost('/api/user/sync-batch', pending.bodyJson, uid);
  if (!responsePromise) return false;

  lastKeepaliveDispatch.set(uid, { sig: pending.sig, at: now });
  clearPendingTimers(uid);

  // If the page stays alive (e.g., tab switch on visibilitychange: hidden), clear confirmed
  // items as soon as the server responds 200 OK.
  void responsePromise
    .then(async (res) => {
      const data = (await res.json().catch(() => null)) as SyncBatchResponse | null;
      if (res.ok || data?.savedProgressKeys || data?.savedSessionIds || data?.savedHistoryIds) {
        clearConfirmedItems(uid, pending.snapshot, data);
      }
    })
    .catch(() => {
      // Expected if browser closes before reading response; outbox retains items until confirmed.
    });

  return true;
}

function ensureLifecycleListeners(): void {
  if (lifecycleListenersRegistered || typeof window === 'undefined') return;
  lifecycleListenersRegistered = true;

  const handleUnloadFlush = () => {
    flushSyncOutboxKeepalive();
  };

  window.addEventListener('pagehide', handleUnloadFlush);
  window.addEventListener('beforeunload', handleUnloadFlush);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushSyncOutboxKeepalive();
      } else if (document.visibilityState === 'visible') {
        const uid = activeOutboxUid ?? auth.currentUser?.uid ?? null;
        if (uid && !isOutboxEmpty(loadOutbox(uid))) {
          void flushSyncOutbox(uid);
        }
      }
    });
  }

  onAppReconnect(() => {
    const uid = activeOutboxUid ?? auth.currentUser?.uid ?? null;
    if (!uid) return;
    retryAttempts.set(uid, 0);
    if (!isOutboxEmpty(loadOutbox(uid))) {
      void flushSyncOutbox(uid);
    }
  });
}

export function setActiveSyncOutboxUser(uid: string | null): void {
  ensureLifecycleListeners();
  const prevUid = activeOutboxUid;
  activeOutboxUid = uid;

  if (prevUid && prevUid !== uid) {
    clearPendingTimers(prevUid);
  }

  if (uid) {
    retryAttempts.set(uid, 0);
    const outbox = loadOutbox(uid);
    if (!isOutboxEmpty(outbox)) {
      scheduleFlush(uid, 200);
    }
  }
  notifyOutboxChange();
}

export function hasPendingOutboxItems(uidOverride?: string | null): boolean {
  const uid = uidOverride ?? activeOutboxUid ?? auth.currentUser?.uid ?? null;
  if (!uid) return false;
  return !isOutboxEmpty(loadOutbox(uid));
}

export function getPendingOutboxCount(uidOverride?: string | null): number {
  const uid = uidOverride ?? activeOutboxUid ?? auth.currentUser?.uid ?? null;
  if (!uid) return 0;
  const outbox = loadOutbox(uid);
  return (
    Object.keys(outbox.progress).length +
    Object.keys(outbox.sessions).length +
    Object.keys(outbox.history).length
  );
}

export function subscribeOutboxChanges(listener: () => void): () => void {
  outboxChangeListeners.add(listener);
  return () => {
    outboxChangeListeners.delete(listener);
  };
}

export function enqueueProgressSync(
  uid: string,
  payload: OutboxProgressPayload,
  options?: { immediate?: boolean },
): void {
  if (!uid || !payload.novelId) return;
  ensureLifecycleListeners();
  const outbox = loadOutbox(uid);
  const normalizedVersion = normalizeVersion(payload.version);
  const key = buildProgressOutboxKey(payload.novelId, normalizedVersion);
  const seq = outbox.nextSeq++;

  outbox.progress[key] = {
    ...payload,
    version: normalizedVersion,
    seq,
  };
  trimOutboxBounds(outbox);
  persistOutbox(uid, outbox);

  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    flushSyncOutboxKeepalive(uid);
    return;
  }

  scheduleFlush(uid, options?.immediate ? 0 : PROGRESS_DEBOUNCE_MS);
}

export function enqueueReadingSessionSync(
  uid: string,
  sessionId: string,
  payload: Record<string, unknown>,
  options?: { keepalive?: boolean },
): void {
  if (!uid || !sessionId) return;
  ensureLifecycleListeners();
  const outbox = loadOutbox(uid);
  const seq = outbox.nextSeq++;

  outbox.sessions[sessionId] = {
    id: sessionId,
    payload,
    seq,
  };
  trimOutboxBounds(outbox);
  persistOutbox(uid, outbox);

  if (
    options?.keepalive ||
    (typeof document !== 'undefined' && document.visibilityState === 'hidden')
  ) {
    flushSyncOutboxKeepalive(uid);
    return;
  }

  scheduleFlush(uid, 0);
}

export function enqueueReadingHistorySync(
  uid: string,
  entries: Array<Record<string, unknown> & { id: string; dateKey?: string }>,
  options?: { immediate?: boolean },
): void {
  if (!uid || entries.length === 0) return;
  ensureLifecycleListeners();
  const outbox = loadOutbox(uid);

  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
    const seq = outbox.nextSeq++;
    outbox.history[entry.id] = {
      id: entry.id,
      dateKey: typeof entry.dateKey === 'string' ? entry.dateKey : undefined,
      entry,
      seq,
    };
  }
  trimOutboxBounds(outbox);
  persistOutbox(uid, outbox);

  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    flushSyncOutboxKeepalive(uid);
    return;
  }

  scheduleFlush(uid, options?.immediate ? 0 : HISTORY_DEBOUNCE_MS);
}

export function removeOutboxProgress(
  uid: string,
  novelId?: string,
  version?: string,
): void {
  if (!uid) return;
  const outbox = loadOutbox(uid);
  let mutated = false;
  if (!novelId) {
    if (Object.keys(outbox.progress).length > 0) {
      outbox.progress = {};
      mutated = true;
    }
  } else {
    const key = buildProgressOutboxKey(novelId, version);
    if (outbox.progress[key]) {
      delete outbox.progress[key];
      mutated = true;
    }
  }
  if (mutated) persistOutbox(uid, outbox);
}

export function removeOutboxSessions(uid: string, sessionIds?: string[]): void {
  if (!uid) return;
  const outbox = loadOutbox(uid);
  let mutated = false;
  if (!sessionIds) {
    if (Object.keys(outbox.sessions).length > 0) {
      outbox.sessions = {};
      mutated = true;
    }
  } else {
    for (const id of sessionIds) {
      if (outbox.sessions[id]) {
        delete outbox.sessions[id];
        mutated = true;
      }
    }
  }
  if (mutated) persistOutbox(uid, outbox);
}

export function removeOutboxHistory(
  uid: string,
  options: { entryIds?: string[]; dateKey?: string; all?: boolean },
): void {
  if (!uid) return;
  const outbox = loadOutbox(uid);
  let mutated = false;
  if (options.all) {
    if (Object.keys(outbox.history).length > 0) {
      outbox.history = {};
      mutated = true;
    }
  } else {
    if (options.entryIds) {
      for (const id of options.entryIds) {
        if (outbox.history[id]) {
          delete outbox.history[id];
          mutated = true;
        }
      }
    }
    if (options.dateKey) {
      for (const [id, item] of Object.entries(outbox.history)) {
        if (item.dateKey === options.dateKey) {
          delete outbox.history[id];
          mutated = true;
        }
      }
    }
  }
  if (mutated) persistOutbox(uid, outbox);
}

async function runFlushLoop(uid: string): Promise<void> {
  if (!canSyncForUid(uid)) return;

  // Drain in bounded batches (max 30 progress / 50 sessions / 200 history per request)
  let iterations = 0;
  const MAX_ITERATIONS = 10;

  while (iterations < MAX_ITERATIONS) {
    iterations += 1;
    if (!canSyncForUid(uid)) return;

    const outbox = loadOutbox(uid);
    if (isOutboxEmpty(outbox)) {
      retryAttempts.set(uid, 0);
      return;
    }

    const progressSlice = Object.entries(outbox.progress).slice(0, 30);
    const sessionsSlice = Object.values(outbox.sessions).slice(0, 50);
    const historySlice = Object.values(outbox.history).slice(0, 200);

    const snapshot: FlushedSnapshot = {
      progress: new Map(progressSlice.map(([k, v]) => [k, v.seq])),
      sessions: new Map(sessionsSlice.map((s) => [s.id, s.seq])),
      history: new Map(historySlice.map((h) => [h.id, h.seq])),
    };

    const progressOp =
      progressSlice.length > 0 ? beginCloudSyncOperation(uid, 'progress') : null;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 12_000) : null;

    try {
      const res = await apiFetch('/api/user/sync-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(progressSlice.length > 0
            ? {
                progress: progressSlice.map(([, item]) => {
                  const { seq: _seq, ...clean } = item;
                  return clean;
                }),
              }
            : {}),
          ...(sessionsSlice.length > 0
            ? { sessions: sessionsSlice.map((s) => s.payload) }
            : {}),
          ...(historySlice.length > 0
            ? { historyEntries: historySlice.map((h) => h.entry) }
            : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });

      const data = (await res.json().catch(() => null)) as SyncBatchResponse | null;

      if (res.ok) {
        clearConfirmedItems(uid, snapshot, data);
        retryAttempts.set(uid, 0);
        progressOp?.succeed('push');
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        progressOp?.cancel();
        // Wait for next auth refresh / sign-in without discarding queued changes
        return;
      }

      // Partial save (e.g. 500 with saved* arrays): still clear whatever succeeded
      if (data?.savedProgressKeys || data?.savedSessionIds || data?.savedHistoryIds) {
        clearConfirmedItems(uid, snapshot, data);
      }

      progressOp?.fail('Could not save progress to cloud');
      scheduleRetry(uid);
      return;
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') {
        progressOp?.fail('Request timed out');
      } else {
        progressOp?.fail('Connection interrupted');
      }
      scheduleRetry(uid);
      return;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      progressOp?.cancel();
    }
  }
}

export async function flushSyncOutbox(uidOverride?: string | null): Promise<void> {
  const uid = uidOverride ?? activeOutboxUid ?? auth.currentUser?.uid ?? null;
  if (!uid) return;
  clearPendingTimers(uid);

  const existing = inFlightFlushes.get(uid);
  if (existing) {
    await existing;
    if (!isOutboxEmpty(loadOutbox(uid)) && canSyncForUid(uid)) {
      return flushSyncOutbox(uid);
    }
    return;
  }

  const runPromise = runFlushLoop(uid).finally(() => {
    inFlightFlushes.delete(uid);
  });
  inFlightFlushes.set(uid, runPromise);
  await runPromise;
}
