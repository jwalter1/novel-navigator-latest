import {
  auth,
  db,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  handleFirestoreError,
  OperationType,
  isFirestoreQuotaExceeded,
} from '../firebase';

export const WORDS_PER_PAGE = 250;

export type ReadingGoalType = 'dialogs' | 'pages' | 'minutes';

export interface DailyActivityRecord {
  dialogues: number;
  words: number;
  seconds: number;
}

export interface ReadingGoalSettings {
  goalType: ReadingGoalType;
  dailyDialogTarget: number;
  dailyPageTarget: number;
  dailyWordTarget: number;
  dailyMinuteTarget: number;
}

export interface ReadingStatsState extends ReadingGoalSettings {
  dailyActivity: Record<string, DailyActivityRecord>;
  updatedAt: string;
  goalUpdatedAt?: string;
}

export interface ReadingGoalSummary extends ReadingGoalSettings {
  todayKey: string;
  todayDialogues: number;
  todayWords: number;
  todayPages: number;
  todaySeconds: number;
  todayMinutes: number;
  totalWords: number;
  totalPages: number;
  totalSeconds: number;
  totalMinutes: number;
  goalCurrent: number;
  goalTarget: number;
  goalPercent: number;
  remaining: number;
  goalMetToday: boolean;
  currentStreak: number;
  longestStreak: number;
}

export interface DailyReadingChartPoint {
  dateKey: string;
  shortLabel: string;
  label: string;
  fullDate: string;
  dialogues: number;
  words: number;
  pages: number;
  minutes: number;
  seconds: number;
  goalMet: boolean;
}

export type ReadingStatsSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface ReadingStatsSyncInfo {
  status: ReadingStatsSyncStatus;
  lastSyncedAt: number | null;
}

const STATS_STORAGE_KEY = 'visual_library_reading_stats_v1';
const STATS_SYNC_STORAGE_KEY = 'visual_library_reading_stats_sync_v1';
const VISITED_STORAGE_KEY = 'visual_library_daily_visited_v1';
const MAX_STORED_DAYS = 90;

const DEFAULT_DIALOG_TARGET = 25;
const DEFAULT_PAGE_TARGET = 10;
const DEFAULT_WORD_TARGET = 500;
const DEFAULT_MINUTE_TARGET = 15;

const readingStatsEmitter = new EventTarget();
const readingStatsSyncEmitter = new EventTarget();
let activeUserId: string | null = null;
let cloudSyncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSyncUid: string | null = null;
let onlineListenerRegistered = false;
let snapshotUnsubscribe: (() => void) | null = null;
let snapshotUid: string | null = null;

const hydratedUids = new Set<string>();
const inFlightHydration = new Map<string, Promise<ReadingStatsState>>();
const syncStatusByUid = new Map<string, ReadingStatsSyncStatus>();
const lastSyncedAtByUid = new Map<string, number>();

function resolveEffectiveUid(explicitUid?: string | null): string | null {
  if (explicitUid) return explicitUid;
  if (activeUserId) return activeUserId;
  return auth.currentUser?.uid ?? null;
}

function getUserStorageKey(uid: string): string {
  return `${STATS_STORAGE_KEY}:${uid}`;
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

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function registerOnlineSyncRetry() {
  if (onlineListenerRegistered || typeof window === 'undefined') return;
  onlineListenerRegistered = true;
  window.addEventListener('online', () => {
    if (pendingSyncUid && !isFirestoreQuotaExceeded) {
      const uid = pendingSyncUid;
      pendingSyncUid = null;
      void syncReadingStatsToCloud(uid);
    }
  });
}

export function subscribeToReadingStats(callback: () => void): () => void {
  readingStatsEmitter.addEventListener('change', callback);
  return () => readingStatsEmitter.removeEventListener('change', callback);
}

function notifyReadingStatsChange() {
  readingStatsEmitter.dispatchEvent(new Event('change'));
}

function getSyncStorageKey(uid: string): string {
  return `${STATS_SYNC_STORAGE_KEY}:${uid}`;
}

function readStoredLastSyncAt(uid: string): number | null {
  const cached = lastSyncedAtByUid.get(uid);
  if (typeof cached === 'number' && Number.isFinite(cached) && cached > 0) {
    return cached;
  }
  try {
    const raw = localStorage.getItem(getSyncStorageKey(uid));
    if (!raw) return null;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      lastSyncedAtByUid.set(uid, parsed);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function notifyReadingStatsSyncChange() {
  readingStatsSyncEmitter.dispatchEvent(new Event('change'));
}

function setSyncStatus(uid: string, status: ReadingStatsSyncStatus) {
  if (!uid) return;
  syncStatusByUid.set(uid, status);
  notifyReadingStatsSyncChange();
}

function markSyncSuccess(uid: string, timestamp: number = Date.now()) {
  if (!uid) return;
  lastSyncedAtByUid.set(uid, timestamp);
  syncStatusByUid.set(uid, 'synced');
  try {
    localStorage.setItem(getSyncStorageKey(uid), String(timestamp));
  } catch {
    // Ignore localStorage quota warnings
  }
  notifyReadingStatsSyncChange();
}

export function subscribeToReadingStatsSync(callback: () => void): () => void {
  readingStatsSyncEmitter.addEventListener('change', callback);
  return () => readingStatsSyncEmitter.removeEventListener('change', callback);
}

export function getReadingStatsSyncInfo(uidOverride?: string | null): ReadingStatsSyncInfo {
  const uid = uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  if (!uid) {
    return { status: 'idle', lastSyncedAt: null };
  }
  const lastSyncedAt = readStoredLastSyncAt(uid);
  if (isNavigatorOffline()) {
    return { status: 'offline', lastSyncedAt };
  }
  const explicitStatus = syncStatusByUid.get(uid);
  const status: ReadingStatsSyncStatus =
    explicitStatus ?? (lastSyncedAt !== null ? 'synced' : 'idle');
  return { status, lastSyncedAt };
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const date = parseLocalDateKey(dateKey);
  date.setDate(date.getDate() + deltaDays);
  return getLocalDateKey(date);
}

export function countWords(text: string): number {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function wordsToPages(words: number): number {
  const safe = Math.max(0, Number(words) || 0);
  return Math.round(safe / WORDS_PER_PAGE);
}

export function formatPageCount(pages: number): string {
  const safe = Math.max(0, Number(pages) || 0);
  return Math.round(safe).toLocaleString();
}

function normalizeGoalType(raw: unknown): ReadingGoalType {
  if (raw === 'minutes') return 'minutes';
  if (raw === 'dialogs') return 'dialogs';
  return 'pages';
}

function clampDialogTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DIALOG_TARGET;
  return Math.max(1, Math.min(5000, Math.round(value)));
}

function clampPageTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PAGE_TARGET;
  return Math.max(1, Math.min(500, Math.round(value)));
}

function clampWordTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WORD_TARGET;
  return Math.max(50, Math.min(50000, Math.round(value)));
}

function clampMinuteTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MINUTE_TARGET;
  return Math.max(1, Math.min(600, Math.round(value)));
}

function sanitizeDailyRecord(raw: any): DailyActivityRecord {
  return {
    dialogues: Math.max(0, Math.floor(Number(raw?.dialogues) || 0)),
    words: Math.max(0, Math.floor(Number(raw?.words) || 0)),
    seconds: Math.max(0, Math.floor(Number(raw?.seconds) || 0)),
  };
}

function pruneDailyActivity(
  rawMap: Record<string, any> | undefined,
): Record<string, DailyActivityRecord> {
  if (!rawMap || typeof rawMap !== 'object') return {};
  const validKeys = Object.keys(rawMap)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort()
    .slice(-MAX_STORED_DAYS);

  const pruned: Record<string, DailyActivityRecord> = {};
  for (const key of validKeys) {
    const rec = sanitizeDailyRecord(rawMap[key]);
    if (rec.dialogues > 0 || rec.words > 0 || rec.seconds > 0) {
      pruned[key] = rec;
    }
  }
  return pruned;
}

/**
 * Untouched default state uses an empty `updatedAt` and undefined `goalUpdatedAt`
 * so a fresh browser/incognito session never appears "newer" than saved cloud goals.
 */
function createDefaultState(): ReadingStatsState {
  return {
    goalType: 'pages',
    dailyDialogTarget: DEFAULT_DIALOG_TARGET,
    dailyPageTarget: DEFAULT_PAGE_TARGET,
    dailyWordTarget: DEFAULT_WORD_TARGET,
    dailyMinuteTarget: DEFAULT_MINUTE_TARGET,
    dailyActivity: {},
    updatedAt: '',
    goalUpdatedAt: undefined,
  };
}

function parseStoredStats(raw: string | null): ReadingStatsState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const rawGoalType: ReadingGoalType = normalizeGoalType(parsed.goalType);
    const dailyDialogTarget = clampDialogTarget(
      Number(parsed.dailyDialogTarget ?? DEFAULT_DIALOG_TARGET),
    );
    const dailyWordTarget = clampWordTarget(Number(parsed.dailyWordTarget ?? DEFAULT_WORD_TARGET));
    const dailyPageTarget = clampPageTarget(
      parsed.dailyPageTarget !== undefined
        ? Number(parsed.dailyPageTarget)
        : parsed.goalType === 'words'
          ? Math.round(dailyWordTarget / WORDS_PER_PAGE)
          : DEFAULT_PAGE_TARGET,
    );
    const dailyMinuteTarget = clampMinuteTarget(
      Number(parsed.dailyMinuteTarget ?? DEFAULT_MINUTE_TARGET),
    );
    const isUntouchedLegacyDialogDefault =
      !isValidIsoTimestamp(parsed.goalUpdatedAt) &&
      rawGoalType === 'dialogs' &&
      dailyDialogTarget === DEFAULT_DIALOG_TARGET &&
      dailyPageTarget === DEFAULT_PAGE_TARGET &&
      dailyMinuteTarget === DEFAULT_MINUTE_TARGET;
    const goalType: ReadingGoalType = isUntouchedLegacyDialogDefault ? 'pages' : rawGoalType;
    const hasCustomGoal =
      goalType !== 'pages' ||
      dailyDialogTarget !== DEFAULT_DIALOG_TARGET ||
      dailyPageTarget !== DEFAULT_PAGE_TARGET ||
      dailyWordTarget !== DEFAULT_WORD_TARGET ||
      dailyMinuteTarget !== DEFAULT_MINUTE_TARGET;

    const updatedAt = isValidIsoTimestamp(parsed.updatedAt) ? parsed.updatedAt : '';
    const goalUpdatedAt = isValidIsoTimestamp(parsed.goalUpdatedAt)
      ? parsed.goalUpdatedAt
      : hasCustomGoal && updatedAt
        ? updatedAt
        : undefined;

    return {
      goalType,
      dailyDialogTarget,
      dailyPageTarget,
      dailyWordTarget,
      dailyMinuteTarget,
      dailyActivity: pruneDailyActivity(parsed.dailyActivity),
      updatedAt,
      ...(goalUpdatedAt ? { goalUpdatedAt } : {}),
    };
  } catch {
    return null;
  }
}

export function getReadingStats(uidOverride?: string | null): ReadingStatsState {
  try {
    const uid = uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
    if (uid) {
      const userParsed = parseStoredStats(localStorage.getItem(getUserStorageKey(uid)));
      if (userParsed) return userParsed;
    }
    const fallbackParsed = parseStoredStats(localStorage.getItem(STATS_STORAGE_KEY));
    return fallbackParsed || createDefaultState();
  } catch {
    return createDefaultState();
  }
}

function saveLocalReadingStats(state: ReadingStatsState, uidOverride?: string | null) {
  try {
    const uid = uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
    const sanitized: ReadingStatsState = {
      goalType: normalizeGoalType(state.goalType),
      dailyDialogTarget: clampDialogTarget(state.dailyDialogTarget),
      dailyPageTarget: clampPageTarget(state.dailyPageTarget),
      dailyWordTarget: clampWordTarget(state.dailyWordTarget),
      dailyMinuteTarget: clampMinuteTarget(state.dailyMinuteTarget),
      dailyActivity: pruneDailyActivity(state.dailyActivity),
      updatedAt: isValidIsoTimestamp(state.updatedAt)
        ? state.updatedAt
        : new Date().toISOString(),
      ...(isValidIsoTimestamp(state.goalUpdatedAt)
        ? { goalUpdatedAt: state.goalUpdatedAt }
        : {}),
    };
    const serialized = JSON.stringify(sanitized);
    if (uid) {
      localStorage.setItem(getUserStorageKey(uid), serialized);
    }
    // Keep primary boot cache warm so cold reloads show the user's goal immediately before auth resolves
    localStorage.setItem(STATS_STORAGE_KEY, serialized);
    notifyReadingStatsChange();
  } catch (err) {
    console.warn('Failed to persist reading stats locally:', err);
  }
}

function mergeDailyActivityMaps(
  localActivity: Record<string, DailyActivityRecord> | undefined,
  cloudActivity: Record<string, any> | undefined,
): { merged: Record<string, DailyActivityRecord>; localHadNewerActivity: boolean } {
  const mergedActivity: Record<string, DailyActivityRecord> = {};
  let localHadNewerActivity = false;

  const allDates = new Set([
    ...Object.keys(localActivity || {}),
    ...Object.keys(cloudActivity || {}),
  ]);

  for (const dateKey of allDates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const localRec = sanitizeDailyRecord(localActivity?.[dateKey]);
    const cloudRec = sanitizeDailyRecord(cloudActivity?.[dateKey]);

    if (
      localRec.dialogues > cloudRec.dialogues ||
      localRec.words > cloudRec.words ||
      localRec.seconds > cloudRec.seconds
    ) {
      localHadNewerActivity = true;
    }

    mergedActivity[dateKey] = {
      dialogues: Math.max(localRec.dialogues, cloudRec.dialogues),
      words: Math.max(localRec.words, cloudRec.words),
      seconds: Math.max(localRec.seconds, cloudRec.seconds),
    };
  }

  return {
    merged: pruneDailyActivity(mergedActivity),
    localHadNewerActivity,
  };
}

function mergeLocalAndCloudState(
  localState: ReadingStatsState,
  cloud: any,
): {
  mergedState: ReadingStatsState;
  shouldWriteBackToCloud: boolean;
  changedFromLocal: boolean;
} {
  const cloudUpdatedMs = isValidIsoTimestamp(cloud?.updatedAt)
    ? Date.parse(cloud.updatedAt)
    : 0;
  const localUpdatedMs = isValidIsoTimestamp(localState.updatedAt)
    ? Date.parse(localState.updatedAt)
    : 0;

  // Compare goal customization timestamps independently from reading-activity timestamps!
  // If cloud exists, cloud has an authoritative saved goal unless local has an explicit newer goalUpdatedAt.
  const cloudGoalMs = isValidIsoTimestamp(cloud?.goalUpdatedAt)
    ? Date.parse(cloud.goalUpdatedAt)
    : cloudUpdatedMs || 1;
  const localGoalMs = isValidIsoTimestamp(localState.goalUpdatedAt)
    ? Date.parse(localState.goalUpdatedAt)
    : 0;

  const preferCloudGoal = cloudGoalMs >= localGoalMs;

  const nextGoalType: ReadingGoalType = preferCloudGoal
    ? normalizeGoalType(cloud?.goalType)
    : localState.goalType;

  const nextDialogTarget = preferCloudGoal
    ? clampDialogTarget(Number(cloud?.dailyDialogTarget ?? localState.dailyDialogTarget))
    : localState.dailyDialogTarget;

  const nextWordTarget = preferCloudGoal
    ? clampWordTarget(Number(cloud?.dailyWordTarget ?? localState.dailyWordTarget))
    : localState.dailyWordTarget;

  const nextPageTarget = preferCloudGoal
    ? clampPageTarget(
        cloud?.dailyPageTarget !== undefined
          ? Number(cloud.dailyPageTarget)
          : cloud?.goalType === 'words'
            ? Math.round(nextWordTarget / WORDS_PER_PAGE)
            : localState.dailyPageTarget,
      )
    : localState.dailyPageTarget;

  const nextMinuteTarget = preferCloudGoal
    ? clampMinuteTarget(Number(cloud?.dailyMinuteTarget ?? localState.dailyMinuteTarget))
    : localState.dailyMinuteTarget;

  const nextGoalUpdatedAt = preferCloudGoal
    ? isValidIsoTimestamp(cloud?.goalUpdatedAt)
      ? cloud.goalUpdatedAt
      : isValidIsoTimestamp(cloud?.updatedAt)
        ? cloud.updatedAt
        : undefined
    : localState.goalUpdatedAt;

  const { merged: mergedActivity, localHadNewerActivity } = mergeDailyActivityMaps(
    localState.dailyActivity,
    cloud?.dailyActivity,
  );

  const shouldWriteBackToCloud = !preferCloudGoal || localHadNewerActivity;

  const mergedUpdatedMs = Math.max(cloudUpdatedMs, localUpdatedMs);
  const nextUpdatedAt = shouldWriteBackToCloud
    ? new Date().toISOString()
    : mergedUpdatedMs > 0
      ? new Date(mergedUpdatedMs).toISOString()
      : new Date().toISOString();

  const mergedState: ReadingStatsState = {
    goalType: nextGoalType,
    dailyDialogTarget: nextDialogTarget,
    dailyPageTarget: nextPageTarget,
    dailyWordTarget: nextWordTarget,
    dailyMinuteTarget: nextMinuteTarget,
    dailyActivity: mergedActivity,
    updatedAt: nextUpdatedAt,
    ...(nextGoalUpdatedAt ? { goalUpdatedAt: nextGoalUpdatedAt } : {}),
  };

  const changedFromLocal =
    mergedState.goalType !== localState.goalType ||
    mergedState.dailyDialogTarget !== localState.dailyDialogTarget ||
    mergedState.dailyPageTarget !== localState.dailyPageTarget ||
    mergedState.dailyWordTarget !== localState.dailyWordTarget ||
    mergedState.dailyMinuteTarget !== localState.dailyMinuteTarget ||
    mergedState.goalUpdatedAt !== localState.goalUpdatedAt ||
    JSON.stringify(mergedState.dailyActivity) !== JSON.stringify(localState.dailyActivity);

  return { mergedState, shouldWriteBackToCloud, changedFromLocal };
}

function attachReadingStatsSnapshot(uid: string) {
  if (!uid || isFirestoreQuotaExceeded) return;
  if (snapshotUid === uid && snapshotUnsubscribe) return;

  if (snapshotUnsubscribe) {
    snapshotUnsubscribe();
    snapshotUnsubscribe = null;
    snapshotUid = null;
  }

  const path = `users/${uid}/readingStats/summary`;
  snapshotUid = uid;
  snapshotUnsubscribe = onSnapshot(
    doc(db, path),
    (snap) => {
      try {
        if (!snap.exists()) return;
        hydratedUids.add(uid);
        const currentLocal = getReadingStats(uid);
        const { mergedState, changedFromLocal } = mergeLocalAndCloudState(
          currentLocal,
          snap.data(),
        );
        if (changedFromLocal) {
          saveLocalReadingStats(mergedState, uid);
        }
        if (!snap.metadata?.fromCache && !isNavigatorOffline()) {
          markSyncSuccess(uid);
        }
      } catch (err) {
        console.warn('Error processing readingStats snapshot:', err);
      }
    },
    (error) => {
      if (isOfflineFirestoreError(error)) {
        setSyncStatus(uid, 'offline');
        return;
      }
      setSyncStatus(uid, 'error');
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Never throw synchronously inside a Firestore onSnapshot callback
      }
    },
  );
}

/**
 * Sets the active authenticated user for reading stats scoping and live sync.
 */
export function setActiveReadingStatsUser(uid: string | null): void {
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
    notifyReadingStatsChange();
    notifyReadingStatsSyncChange();
  }
}

interface VisitedTodayCache {
  date: string;
  keys: string[];
}

function getVisitedToday(dateKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(VISITED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as VisitedTodayCache;
    if (parsed?.date === dateKey && Array.isArray(parsed.keys)) {
      return new Set(parsed.keys);
    }
    return new Set();
  } catch {
    return new Set();
  }
}

function saveVisitedToday(dateKey: string, visited: Set<string>) {
  try {
    const keys = Array.from(visited).slice(-3000);
    localStorage.setItem(VISITED_STORAGE_KEY, JSON.stringify({ date: dateKey, keys }));
  } catch {
    // Ignore quota errors on deduplication cache
  }
}

function scheduleCloudSync(uid?: string, immediate = false) {
  const effectiveUid = resolveEffectiveUid(uid);
  if (!effectiveUid || isFirestoreQuotaExceeded) return;

  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }

  const runSync = async () => {
    // Always ensure initial cloud hydration finishes before writing activity back
    // so unhydrated local defaults can never overwrite saved cloud goals!
    if (!hydratedUids.has(effectiveUid)) {
      await syncReadingStatsFromCloud(effectiveUid);
      await syncReadingStatsToCloud(effectiveUid);
      return;
    }
    await syncReadingStatsToCloud(effectiveUid);
  };

  if (immediate) {
    void runSync();
    return;
  }
  cloudSyncTimer = setTimeout(() => {
    cloudSyncTimer = null;
    void runSync();
  }, 3000);
}

export async function syncReadingStatsToCloud(
  uid: string,
  stateOverride?: ReadingStatsState,
): Promise<void> {
  if (!uid) return;
  if (isFirestoreQuotaExceeded) {
    setSyncStatus(uid, 'error');
    return;
  }
  if (isNavigatorOffline()) {
    pendingSyncUid = uid;
    registerOnlineSyncRetry();
    setSyncStatus(uid, 'offline');
    return;
  }
  setSyncStatus(uid, 'syncing');
  const state = stateOverride || getReadingStats(uid);
  const path = `users/${uid}/readingStats/summary`;
  const payload: Record<string, any> = {
    uid,
    goalType: normalizeGoalType(state.goalType),
    dailyDialogTarget: clampDialogTarget(state.dailyDialogTarget),
    dailyPageTarget: clampPageTarget(state.dailyPageTarget),
    dailyWordTarget: clampWordTarget(state.dailyWordTarget),
    dailyMinuteTarget: clampMinuteTarget(state.dailyMinuteTarget),
    dailyActivity: pruneDailyActivity(state.dailyActivity),
    updatedAt: isValidIsoTimestamp(state.updatedAt)
      ? state.updatedAt
      : new Date().toISOString(),
  };
  if (isValidIsoTimestamp(state.goalUpdatedAt)) {
    payload.goalUpdatedAt = state.goalUpdatedAt;
  }

  try {
    await setDoc(doc(db, path), payload);
    if (pendingSyncUid === uid) pendingSyncUid = null;
    markSyncSuccess(uid);
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      pendingSyncUid = uid;
      registerOnlineSyncRetry();
      setSyncStatus(uid, 'offline');
      console.warn(
        'Firestore offline during reading stats write; keeping local cache until online.',
      );
      return;
    }
    setSyncStatus(uid, 'error');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncReadingStatsFromCloud(uid: string): Promise<ReadingStatsState> {
  if (!uid) return getReadingStats(null);
  setActiveReadingStatsUser(uid);

  if (snapshotUid === uid && snapshotUnsubscribe && hydratedUids.has(uid)) {
    return getReadingStats(uid);
  }

  const existingPromise = inFlightHydration.get(uid);
  if (existingPromise) return existingPromise;

  const hydrationTask = (async (): Promise<ReadingStatsState> => {
    const initialLocal = getReadingStats(uid);
    if (isFirestoreQuotaExceeded) {
      setSyncStatus(uid, 'error');
      return initialLocal;
    }
    if (isNavigatorOffline()) {
      setSyncStatus(uid, 'offline');
      return initialLocal;
    }

    setSyncStatus(uid, 'syncing');
    const path = `users/${uid}/readingStats/summary`;
    try {
      const snap = await getDoc(doc(db, path));
      // Re-read fresh local state AFTER network await so any goal saved while getDoc was in-flight is preserved!
      const freshLocal = getReadingStats(uid);
      hydratedUids.add(uid);

      if (!snap.exists()) {
        const hasLocalData =
          Object.keys(freshLocal.dailyActivity).length > 0 ||
          Boolean(freshLocal.goalUpdatedAt) ||
          freshLocal.goalType !== 'pages' ||
          freshLocal.dailyDialogTarget !== DEFAULT_DIALOG_TARGET ||
          freshLocal.dailyPageTarget !== DEFAULT_PAGE_TARGET ||
          freshLocal.dailyWordTarget !== DEFAULT_WORD_TARGET ||
          freshLocal.dailyMinuteTarget !== DEFAULT_MINUTE_TARGET;

        if (hasLocalData) {
          saveLocalReadingStats(freshLocal, uid);
          await syncReadingStatsToCloud(uid, freshLocal);
        } else {
          markSyncSuccess(uid);
        }
        return freshLocal;
      }

      const { mergedState, shouldWriteBackToCloud } = mergeLocalAndCloudState(
        freshLocal,
        snap.data(),
      );

      saveLocalReadingStats(mergedState, uid);
      if (shouldWriteBackToCloud) {
        await syncReadingStatsToCloud(uid, mergedState);
      } else {
        markSyncSuccess(uid);
      }
      return mergedState;
    } catch (error) {
      if (isOfflineFirestoreError(error)) {
        setSyncStatus(uid, 'offline');
        console.warn('Firestore offline during reading stats sync; using local cache.');
        return getReadingStats(uid);
      }
      setSyncStatus(uid, 'error');
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Keep local stats if cloud sync fails
      }
      return getReadingStats(uid);
    } finally {
      inFlightHydration.delete(uid);
      if (activeUserId === uid) {
        attachReadingStatsSnapshot(uid);
      }
    }
  })();

  inFlightHydration.set(uid, hydrationTask);
  return hydrationTask;
}

export async function forceSyncReadingStatsNow(
  uidOverride?: string | null,
): Promise<ReadingStatsState> {
  const effectiveUid =
    uidOverride !== undefined ? uidOverride : resolveEffectiveUid();
  if (!effectiveUid) return getReadingStats(null);

  const hadPendingTimer = cloudSyncTimer !== null;
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }

  const merged = await syncReadingStatsFromCloud(effectiveUid);
  if (hadPendingTimer) {
    await syncReadingStatsToCloud(effectiveUid, merged);
  }
  return merged;
}

export function recordDialogueRead(params: {
  novelId: string;
  version?: string;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  text: string;
  uid?: string;
}): boolean {
  const { novelId, version = 'abridged', chapterIndex, sceneIndex, dialogueIndex, text, uid } =
    params;
  const effectiveUid = resolveEffectiveUid(uid);
  const todayKey = getLocalDateKey();
  const visitKey = `${novelId}:${version}:${chapterIndex}:${sceneIndex}:${dialogueIndex}`;
  const visitedToday = getVisitedToday(todayKey);

  if (visitedToday.has(visitKey)) {
    return false;
  }

  visitedToday.add(visitKey);
  saveVisitedToday(todayKey, visitedToday);

  const state = getReadingStats(effectiveUid);
  const existing = sanitizeDailyRecord(state.dailyActivity[todayKey]);
  const words = countWords(text);

  state.dailyActivity[todayKey] = {
    dialogues: existing.dialogues + 1,
    words: existing.words + words,
    seconds: existing.seconds,
  };
  state.updatedAt = new Date().toISOString();

  saveLocalReadingStats(state, effectiveUid);
  scheduleCloudSync(effectiveUid ?? undefined, false);
  return true;
}

export function recordReadingSeconds(seconds: number, uid?: string): void {
  const wholeSeconds = Math.floor(seconds);
  if (wholeSeconds <= 0) return;

  const effectiveUid = resolveEffectiveUid(uid);
  const todayKey = getLocalDateKey();
  const state = getReadingStats(effectiveUid);
  const existing = sanitizeDailyRecord(state.dailyActivity[todayKey]);

  state.dailyActivity[todayKey] = {
    dialogues: existing.dialogues,
    words: existing.words,
    seconds: existing.seconds + wholeSeconds,
  };
  state.updatedAt = new Date().toISOString();

  saveLocalReadingStats(state, effectiveUid);
  scheduleCloudSync(effectiveUid ?? undefined, false);
}

export function updateReadingGoal(
  updates: Partial<ReadingGoalSettings>,
  uid?: string,
): ReadingStatsState {
  const effectiveUid = resolveEffectiveUid(uid);
  const state = getReadingStats(effectiveUid);
  const nowIso = new Date().toISOString();

  const nextState: ReadingStatsState = {
    ...state,
    goalType: updates.goalType ?? state.goalType,
    dailyDialogTarget:
      updates.dailyDialogTarget !== undefined
        ? clampDialogTarget(updates.dailyDialogTarget)
        : state.dailyDialogTarget,
    dailyPageTarget:
      updates.dailyPageTarget !== undefined
        ? clampPageTarget(updates.dailyPageTarget)
        : state.dailyPageTarget,
    dailyWordTarget:
      updates.dailyWordTarget !== undefined
        ? clampWordTarget(updates.dailyWordTarget)
        : updates.dailyPageTarget !== undefined
          ? clampWordTarget(clampPageTarget(updates.dailyPageTarget) * WORDS_PER_PAGE)
          : state.dailyWordTarget,
    dailyMinuteTarget:
      updates.dailyMinuteTarget !== undefined
        ? clampMinuteTarget(updates.dailyMinuteTarget)
        : state.dailyMinuteTarget,
    updatedAt: nowIso,
    goalUpdatedAt: nowIso,
  };

  saveLocalReadingStats(nextState, effectiveUid);
  scheduleCloudSync(effectiveUid ?? undefined, true);
  return nextState;
}

export function isGoalMetForDay(
  record: DailyActivityRecord | undefined,
  settings: ReadingGoalSettings,
): boolean {
  if (!record) return false;
  if (settings.goalType === 'minutes') {
    return record.seconds >= settings.dailyMinuteTarget * 60;
  }
  if (settings.goalType === 'pages') {
    return record.words >= settings.dailyPageTarget * WORDS_PER_PAGE;
  }
  return record.dialogues >= settings.dailyDialogTarget;
}

export function getReadingGoalSummary(
  referenceDate: Date = new Date(),
  stateOverride?: ReadingStatsState,
): ReadingGoalSummary {
  const state = stateOverride || getReadingStats();
  const todayKey = getLocalDateKey(referenceDate);
  const todayRecord = sanitizeDailyRecord(state.dailyActivity[todayKey]);

  const todayMinutes = Math.floor(todayRecord.seconds / 60);
  const todayPages = wordsToPages(todayRecord.words);
  let totalSeconds = 0;
  let totalWords = 0;
  for (const key of Object.keys(state.dailyActivity)) {
    const rec = sanitizeDailyRecord(state.dailyActivity[key]);
    totalSeconds += rec.seconds;
    totalWords += rec.words;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalPages = wordsToPages(totalWords);

  const goalTarget =
    state.goalType === 'minutes'
      ? state.dailyMinuteTarget
      : state.goalType === 'pages'
        ? state.dailyPageTarget
        : state.dailyDialogTarget;
  const goalMetToday = isGoalMetForDay(todayRecord, state);
  const rawPageCurrent =
    !goalMetToday && goalTarget > 0 && todayPages >= goalTarget
      ? Math.max(0, goalTarget - 1)
      : todayPages;
  const goalCurrent =
    state.goalType === 'minutes'
      ? todayMinutes
      : state.goalType === 'pages'
        ? rawPageCurrent
        : todayRecord.dialogues;
  const rawGoalPercent =
    goalTarget > 0
      ? state.goalType === 'minutes'
        ? Math.round((todayRecord.seconds / (goalTarget * 60)) * 100)
        : state.goalType === 'pages'
          ? Math.round((todayRecord.words / (goalTarget * WORDS_PER_PAGE)) * 100)
          : Math.round((todayRecord.dialogues / goalTarget) * 100)
      : 0;
  const goalPercent = goalMetToday ? 100 : Math.min(99, rawGoalPercent);
  const remaining = Math.max(0, goalTarget - goalCurrent);

  // Current streak: consecutive days ending today (or yesterday if today is still in progress)
  let currentStreak = 0;
  let cursorKey = goalMetToday ? todayKey : shiftLocalDateKey(todayKey, -1);
  if (isGoalMetForDay(state.dailyActivity[cursorKey], state)) {
    while (isGoalMetForDay(state.dailyActivity[cursorKey], state)) {
      currentStreak++;
      cursorKey = shiftLocalDateKey(cursorKey, -1);
    }
  }

  // Longest streak across recorded history
  const metDateKeys = Object.keys(state.dailyActivity)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && isGoalMetForDay(state.dailyActivity[k], state))
    .sort();

  let longestStreak = currentStreak;
  let running = 0;
  let prevKey: string | null = null;
  for (const key of metDateKeys) {
    if (prevKey && shiftLocalDateKey(prevKey, 1) === key) {
      running++;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
    prevKey = key;
  }

  return {
    goalType: state.goalType,
    dailyDialogTarget: state.dailyDialogTarget,
    dailyPageTarget: state.dailyPageTarget,
    dailyWordTarget: state.dailyWordTarget,
    dailyMinuteTarget: state.dailyMinuteTarget,
    todayKey,
    todayDialogues: todayRecord.dialogues,
    todayWords: todayRecord.words,
    todayPages,
    todaySeconds: todayRecord.seconds,
    todayMinutes,
    totalWords,
    totalPages,
    totalSeconds,
    totalMinutes,
    goalCurrent,
    goalTarget,
    goalPercent,
    remaining,
    goalMetToday,
    currentStreak,
    longestStreak,
  };
}

export function getLast30DaysReadingChart(
  referenceDate: Date = new Date(),
  stateOverride?: ReadingStatsState,
): DailyReadingChartPoint[] {
  const state = stateOverride || getReadingStats();
  const todayKey = getLocalDateKey(referenceDate);
  const points: DailyReadingChartPoint[] = [];

  for (let offset = -29; offset <= 0; offset++) {
    const dateKey = shiftLocalDateKey(todayKey, offset);
    const date = parseLocalDateKey(dateKey);
    const rec = sanitizeDailyRecord(state.dailyActivity[dateKey]);

    const shortLabel = date.toLocaleDateString(undefined, { day: 'numeric' });
    const label = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const fullDate = date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

    points.push({
      dateKey,
      shortLabel,
      label,
      fullDate,
      dialogues: rec.dialogues,
      words: rec.words,
      pages: wordsToPages(rec.words),
      minutes: Math.round((rec.seconds / 60) * 10) / 10,
      seconds: rec.seconds,
      goalMet: isGoalMetForDay(rec, state),
    });
  }

  return points;
}

export function formatHoursAndMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

