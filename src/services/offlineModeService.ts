const MANUAL_OFFLINE_STORAGE_KEY = 'chronicle_manual_offline_mode_v1';

export type OfflineReason = 'network' | 'manual' | null;

export interface OfflineModeSnapshot {
  isBrowserOnline: boolean;
  manualOfflineMode: boolean;
  isOffline: boolean;
  reason: OfflineReason;
  lastOfflineAt: number | null;
  lastReconnectedAt: number | null;
}

type OfflineListener = (snapshot: OfflineModeSnapshot) => void;
type ReconnectListener = () => void;

const listeners = new Set<OfflineListener>();
const reconnectListeners = new Set<ReconnectListener>();

let listenersInitialized = false;
let browserOnlineState =
  typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
let manualOfflineState = readStoredManualOfflineMode();
let lastOfflineAt: number | null = browserOnlineState && !manualOfflineState ? null : Date.now();
let lastReconnectedAt: number | null = null;
let cachedSnapshot: OfflineModeSnapshot | null = null;

function readStoredManualOfflineMode(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MANUAL_OFFLINE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredManualOfflineMode(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (enabled) {
      localStorage.setItem(MANUAL_OFFLINE_STORAGE_KEY, 'true');
    } else {
      localStorage.removeItem(MANUAL_OFFLINE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function buildSnapshot(): OfflineModeSnapshot {
  const isOffline = !browserOnlineState || manualOfflineState;
  const reason: OfflineReason = !browserOnlineState
    ? 'network'
    : manualOfflineState
      ? 'manual'
      : null;

  return {
    isBrowserOnline: browserOnlineState,
    manualOfflineMode: manualOfflineState,
    isOffline,
    reason,
    lastOfflineAt,
    lastReconnectedAt,
  };
}

function emitChange(wasOffline: boolean): void {
  const next = buildSnapshot();
  cachedSnapshot = next;

  for (const listener of listeners) {
    try {
      listener(next);
    } catch (err) {
      console.warn('[OfflineMode] Listener error:', err);
    }
  }

  if (wasOffline && !next.isOffline) {
    for (const listener of reconnectListeners) {
      try {
        listener();
      } catch (err) {
        console.warn('[OfflineMode] Reconnect listener error:', err);
      }
    }
  }
}

function updateBrowserOnline(nextOnline: boolean): void {
  if (browserOnlineState === nextOnline) return;
  const wasOffline = !browserOnlineState || manualOfflineState;
  browserOnlineState = nextOnline;
  const isNowOffline = !browserOnlineState || manualOfflineState;

  if (!wasOffline && isNowOffline) {
    lastOfflineAt = Date.now();
  } else if (wasOffline && !isNowOffline) {
    lastReconnectedAt = Date.now();
  }

  emitChange(wasOffline);
}

export function ensureOfflineModeListeners(): void {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  if (typeof navigator !== 'undefined') {
    browserOnlineState = navigator.onLine !== false;
  }

  window.addEventListener('online', () => {
    updateBrowserOnline(true);
  });

  window.addEventListener('offline', () => {
    updateBrowserOnline(false);
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== MANUAL_OFFLINE_STORAGE_KEY) return;
    const nextManual = event.newValue === 'true';
    if (nextManual === manualOfflineState) return;
    const wasOffline = !browserOnlineState || manualOfflineState;
    manualOfflineState = nextManual;
    const isNowOffline = !browserOnlineState || manualOfflineState;
    if (!wasOffline && isNowOffline) {
      lastOfflineAt = Date.now();
    } else if (wasOffline && !isNowOffline) {
      lastReconnectedAt = Date.now();
    }
    emitChange(wasOffline);
  });
}

export function getOfflineModeSnapshot(): OfflineModeSnapshot {
  ensureOfflineModeListeners();
  if (!cachedSnapshot) {
    cachedSnapshot = buildSnapshot();
  }
  return cachedSnapshot;
}

export function isBrowserOffline(): boolean {
  ensureOfflineModeListeners();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return !browserOnlineState;
}

export function isManualOfflineMode(): boolean {
  ensureOfflineModeListeners();
  return manualOfflineState;
}

export function isAppOffline(): boolean {
  return isBrowserOffline() || isManualOfflineMode();
}

export function setManualOfflineMode(enabled: boolean): void {
  ensureOfflineModeListeners();
  const next = Boolean(enabled);
  if (manualOfflineState === next) return;

  const wasOffline = !browserOnlineState || manualOfflineState;
  manualOfflineState = next;
  writeStoredManualOfflineMode(next);

  const isNowOffline = !browserOnlineState || manualOfflineState;
  if (!wasOffline && isNowOffline) {
    lastOfflineAt = Date.now();
  } else if (wasOffline && !isNowOffline) {
    lastReconnectedAt = Date.now();
  }

  emitChange(wasOffline);
}

export function toggleManualOfflineMode(): boolean {
  const next = !isManualOfflineMode();
  setManualOfflineMode(next);
  return next;
}

export function subscribeOfflineMode(listener: OfflineListener): () => void {
  ensureOfflineModeListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function onAppReconnect(listener: ReconnectListener): () => void {
  ensureOfflineModeListeners();
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
}

/**
 * Test helper to reset internal state between unit tests.
 */
export function __resetOfflineModeStateForTests(options?: {
  browserOnline?: boolean;
  manualOffline?: boolean;
}): void {
  browserOnlineState =
    options?.browserOnline ??
    (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
  manualOfflineState = options?.manualOffline ?? false;
  lastOfflineAt = !browserOnlineState || manualOfflineState ? Date.now() : null;
  lastReconnectedAt = null;
  cachedSnapshot = buildSnapshot();
}
