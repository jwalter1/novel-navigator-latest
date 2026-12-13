export type CloudSyncDomain = 'progress' | 'bookmarks' | 'highlights';
export type CloudSyncDirection = 'push' | 'pull';
export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'error';

export interface CloudSyncDomainStatus {
  domain: CloudSyncDomain;
  status: CloudSyncState;
  lastSyncedAt: number | null;
  lastLatencyMs: number | null;
  direction: CloudSyncDirection | null;
  errorMessage: string | null;
}

export type CloudSyncSnapshot = Record<CloudSyncDomain, CloudSyncDomainStatus>;

export interface CloudSyncOperationHandle {
  succeed: (direction: CloudSyncDirection, timestamp?: number, latencyMs?: number) => void;
  fail: (message?: string) => void;
  cancel: () => void;
}

interface PersistedDomainRecord {
  lastSyncedAt: number | null;
  lastLatencyMs?: number | null;
  direction: CloudSyncDirection | null;
}

type PersistedSyncMap = Partial<Record<CloudSyncDomain, PersistedDomainRecord>>;

interface LiveDomainRecord {
  activeOps: number;
  settledStatus: Exclude<CloudSyncState, 'syncing'> | null;
  errorMessage: string | null;
  hadSuccessInWave: boolean;
  waveStartedAt: number | null;
}

const STORAGE_KEY_PREFIX = 'visual_library_cloud_sync_status_v1_';
const DOMAINS: CloudSyncDomain[] = ['progress', 'bookmarks', 'highlights'];

const syncEvents = new EventTarget();
const EVENT_NAME = 'cloud-sync-status-change';

// In-memory reference-counted live status per user & domain
const liveStatusByUser = new Map<string, Partial<Record<CloudSyncDomain, LiveDomainRecord>>>();

function getStorageKey(uid: string): string {
  return `${STORAGE_KEY_PREFIX}${uid}`;
}

function readPersisted(uid: string): PersistedSyncMap {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as PersistedSyncMap;
  } catch {
    return {};
  }
}

function writePersisted(uid: string, data: PersistedSyncMap): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function emitChange(uid: string): void {
  syncEvents.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { uid } }));
}

function getNowPerfMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function getOrCreateLiveRecord(uid: string, domain: CloudSyncDomain): LiveDomainRecord {
  let userMap = liveStatusByUser.get(uid);
  if (!userMap) {
    userMap = {};
    liveStatusByUser.set(uid, userMap);
  }
  let entry = userMap[domain];
  if (!entry) {
    entry = {
      activeOps: 0,
      settledStatus: null,
      errorMessage: null,
      hadSuccessInWave: false,
      waveStartedAt: null,
    };
    userMap[domain] = entry;
  }
  return entry;
}

export function getCloudSyncSnapshot(uid: string | null | undefined): CloudSyncSnapshot {
  const persisted = uid ? readPersisted(uid) : {};
  const live = uid ? liveStatusByUser.get(uid) : undefined;

  const snapshot = {} as CloudSyncSnapshot;
  for (const domain of DOMAINS) {
    const saved = persisted[domain];
    const lastSyncedAt =
      typeof saved?.lastSyncedAt === 'number' && Number.isFinite(saved.lastSyncedAt)
        ? saved.lastSyncedAt
        : null;
    const lastLatencyMs =
      typeof saved?.lastLatencyMs === 'number' &&
      Number.isFinite(saved.lastLatencyMs) &&
      saved.lastLatencyMs >= 0
        ? Math.round(saved.lastLatencyMs)
        : null;
    const direction: CloudSyncDirection | null =
      saved?.direction === 'push' || saved?.direction === 'pull' ? saved.direction : null;
    const liveEntry = live?.[domain];

    let status: CloudSyncState;
    if (liveEntry && liveEntry.activeOps > 0) {
      status = 'syncing';
    } else if (liveEntry?.settledStatus) {
      status = liveEntry.settledStatus;
    } else if (lastSyncedAt !== null) {
      status = 'synced';
    } else {
      status = 'idle';
    }

    snapshot[domain] = {
      domain,
      status,
      lastSyncedAt,
      lastLatencyMs,
      direction,
      errorMessage: status === 'error' ? (liveEntry?.errorMessage ?? 'Sync failed') : null,
    };
  }
  return snapshot;
}

const NOOP_HANDLE: CloudSyncOperationHandle = {
  succeed: () => {},
  fail: () => {},
  cancel: () => {},
};

/**
 * Starts a reference-counted cloud sync operation for a user & domain.
 * While any operation is active (`activeOps > 0`), status stays smoothly in `'syncing'`
 * without flickering as individual sub-requests finish. Always call `succeed`, `fail`,
 * or `cancel` (e.g. `cancel()` in a `finally` block) to guarantee completion.
 */
export function beginCloudSyncOperation(
  uid: string | null | undefined,
  domain: CloudSyncDomain,
): CloudSyncOperationHandle {
  if (!uid) return NOOP_HANDLE;

  const entry = getOrCreateLiveRecord(uid, domain);
  const opStartedAt = getNowPerfMs();
  const wasActive = entry.activeOps > 0;
  entry.activeOps += 1;
  if (!wasActive) {
    entry.hadSuccessInWave = false;
    entry.errorMessage = null;
    entry.waveStartedAt = opStartedAt;
    emitChange(uid);
  }

  let settled = false;

  const persistSuccess = (
    direction: CloudSyncDirection,
    timestamp: number,
    latencyMs: number,
  ) => {
    const persisted = readPersisted(uid);
    const previousTs = persisted[domain]?.lastSyncedAt ?? 0;
    const effectiveTs = Math.max(timestamp, previousTs);
    persisted[domain] = {
      lastSyncedAt: effectiveTs,
      lastLatencyMs: Math.max(1, Math.round(latencyMs)),
      direction,
    };
    writePersisted(uid, persisted);
  };

  return {
    succeed(
      direction: CloudSyncDirection,
      timestamp: number = Date.now(),
      latencyMs?: number,
    ) {
      if (settled) return;
      settled = true;

      const measuredLatency =
        typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0
          ? latencyMs
          : Math.max(1, getNowPerfMs() - opStartedAt);

      persistSuccess(direction, timestamp, measuredLatency);
      entry.hadSuccessInWave = true;
      entry.errorMessage = null;
      entry.activeOps = Math.max(0, entry.activeOps - 1);

      if (entry.activeOps === 0) {
        entry.waveStartedAt = null;
        entry.settledStatus = 'synced';
        emitChange(uid);
      }
    },

    fail(message?: string) {
      if (settled) return;
      settled = true;

      entry.activeOps = Math.max(0, entry.activeOps - 1);
      if (!entry.hadSuccessInWave) {
        entry.errorMessage = message || 'Sync failed';
      }

      if (entry.activeOps === 0) {
        entry.waveStartedAt = null;
        entry.settledStatus = entry.hadSuccessInWave ? 'synced' : 'error';
        emitChange(uid);
      }
    },

    cancel() {
      if (settled) return;
      settled = true;

      entry.activeOps = Math.max(0, entry.activeOps - 1);
      if (entry.activeOps === 0) {
        entry.waveStartedAt = null;
        if (entry.hadSuccessInWave) {
          entry.settledStatus = 'synced';
          entry.errorMessage = null;
        } else if (entry.errorMessage) {
          entry.settledStatus = 'error';
        } else {
          const persisted = readPersisted(uid);
          const hasTimestamp =
            typeof persisted[domain]?.lastSyncedAt === 'number' &&
            Number.isFinite(persisted[domain]?.lastSyncedAt);
          entry.settledStatus = hasTimestamp ? 'synced' : 'idle';
        }
        emitChange(uid);
      }
    },
  };
}

export function recordCloudSyncStart(uid: string | null | undefined, domain: CloudSyncDomain): void {
  if (!uid) return;
  const entry = getOrCreateLiveRecord(uid, domain);
  if (entry.activeOps === 0) {
    entry.activeOps = 1;
    entry.hadSuccessInWave = false;
    entry.errorMessage = null;
    entry.waveStartedAt = getNowPerfMs();
    emitChange(uid);
  }
}

export function recordCloudSyncSuccess(
  uid: string | null | undefined,
  domain: CloudSyncDomain,
  direction: CloudSyncDirection,
  timestamp: number = Date.now(),
  latencyMs?: number,
): void {
  if (!uid) return;
  const entry = getOrCreateLiveRecord(uid, domain);
  const measuredLatency =
    typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0
      ? Math.max(1, Math.round(latencyMs))
      : entry.waveStartedAt !== null
        ? Math.max(1, Math.round(getNowPerfMs() - entry.waveStartedAt))
        : null;

  const persisted = readPersisted(uid);
  const previousTs = persisted[domain]?.lastSyncedAt ?? 0;
  const effectiveTs = Math.max(timestamp, previousTs);

  persisted[domain] = {
    lastSyncedAt: effectiveTs,
    lastLatencyMs: measuredLatency ?? persisted[domain]?.lastLatencyMs ?? null,
    direction,
  };
  writePersisted(uid, persisted);

  entry.hadSuccessInWave = true;
  entry.errorMessage = null;
  entry.activeOps = Math.max(0, entry.activeOps - 1);
  if (entry.activeOps === 0) {
    entry.waveStartedAt = null;
    entry.settledStatus = 'synced';
    emitChange(uid);
  }
}

export function recordCloudSyncError(
  uid: string | null | undefined,
  domain: CloudSyncDomain,
  message?: string,
): void {
  if (!uid) return;
  const entry = getOrCreateLiveRecord(uid, domain);
  entry.activeOps = Math.max(0, entry.activeOps - 1);
  if (!entry.hadSuccessInWave) {
    entry.errorMessage = message || 'Sync failed';
  }
  if (entry.activeOps === 0) {
    entry.settledStatus = entry.hadSuccessInWave ? 'synced' : 'error';
    emitChange(uid);
  }
}

export function clearCloudSyncStatus(uid: string | null | undefined): void {
  if (!uid) return;
  liveStatusByUser.delete(uid);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(getStorageKey(uid));
    } catch {
      // Ignore storage errors
    }
  }
  emitChange(uid);
}

export function subscribeToCloudSyncStatus(
  uid: string | null | undefined,
  listener: (snapshot: CloudSyncSnapshot) => void,
): () => void {
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<{ uid?: string }>;
    if (!uid || !customEvent.detail?.uid || customEvent.detail.uid === uid) {
      listener(getCloudSyncSnapshot(uid));
    }
  };

  const storageHandler = (event: StorageEvent) => {
    if (uid && event.key === getStorageKey(uid)) {
      listener(getCloudSyncSnapshot(uid));
    }
  };

  syncEvents.addEventListener(EVENT_NAME, handler);
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', storageHandler);
  }

  return () => {
    syncEvents.removeEventListener(EVENT_NAME, handler);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', storageHandler);
    }
  };
}

export function getLatestSyncTimestamp(snapshot: CloudSyncSnapshot): number | null {
  let latest: number | null = null;
  for (const domain of DOMAINS) {
    const ts = snapshot[domain].lastSyncedAt;
    if (ts !== null && (latest === null || ts > latest)) {
      latest = ts;
    }
  }
  return latest;
}

export function getLatestSyncLatency(snapshot: CloudSyncSnapshot): number | null {
  let latestTs: number | null = null;
  let latency: number | null = null;
  for (const domain of DOMAINS) {
    const { lastSyncedAt, lastLatencyMs } = snapshot[domain];
    if (
      lastSyncedAt !== null &&
      lastLatencyMs !== null &&
      (latestTs === null || lastSyncedAt > latestTs)
    ) {
      latestTs = lastSyncedAt;
      latency = lastLatencyMs;
    }
  }
  return latency;
}

export function formatSyncLatency(latencyMs: number | null | undefined): string | null {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return null;
  }
  const rounded = Math.round(latencyMs);
  if (rounded < 1000) {
    return `${rounded} ms`;
  }
  const seconds = rounded / 1000;
  return seconds < 10 ? `${seconds.toFixed(2)} s` : `${seconds.toFixed(1)} s`;
}

export function formatSyncTimestamp(
  timestamp: number | null,
  now: number = Date.now(),
): { relative: string; exact: string | null; fullTooltip: string | null } {
  if (timestamp === null) {
    return {
      relative: 'Never synced',
      exact: null,
      fullTooltip: null,
    };
  }

  const date = new Date(timestamp);
  const diffMs = Math.max(0, now - timestamp);
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHr / 24);

  let relative: string;
  if (diffSec < 45) {
    relative = 'Just now';
  } else if (diffMin < 60) {
    relative = `${diffMin}m ago`;
  } else if (diffHr < 24) {
    relative = `${diffHr}h ago`;
  } else if (diffDays < 7) {
    relative = `${diffDays}d ago`;
  } else {
    relative = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  const nowDate = new Date(now);
  const isSameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();

  const exact = isSameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });

  const fullTooltip = date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });

  return { relative, exact, fullTooltip };
}
