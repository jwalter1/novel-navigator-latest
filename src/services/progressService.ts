import { apiFetch as fetch } from '../lib/apiAuthFetch';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { getNovelData } from '../data/bookData';
import {
  getNovelBookPageCount,
  getNovelDefaultTotalPages,
  getNovelExpectedStructureHash,
} from '../data/novelPageCounts';
import {
  computeNovelStructureHash,
  computeProgressCoreHash,
} from '../lib/progressChecksums';
import { BookVersion } from '../types';
import { beginCloudSyncOperation } from './cloudSyncStatusService';
import { countWords, WORDS_PER_PAGE } from './readingStatsService';


export interface ProgressSummary {
  readSegments: number;
  rawReadPages: number;
  totalSegments: number;
  percent: number;
  readWords?: number;
  totalWords?: number;
  readBookPages?: number;
  totalBookPages?: number;
  chapterTitle?: string;
  sceneTitle?: string;
  progressHash: string;
  structureHash: string;
}

function countSceneDialogueWords(dialogue: any[]): number {
  if (!Array.isArray(dialogue) || dialogue.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < dialogue.length; i++) {
    total += countWords(dialogue[i]?.text);
  }
  return total;
}

function wordsToRoundedBookTotalPages(words: number): number {
  if (words <= 0) return 0;
  return Math.max(1, Math.round(words / WORDS_PER_PAGE));
}

function wordsToRoundedReadBookPages(
  readWords: number,
  totalBookPages: number,
  isFullyRead: boolean,
): number {
  if (totalBookPages <= 0) return 0;
  if (isFullyRead) return totalBookPages;
  return Math.min(totalBookPages, Math.max(0, Math.round(readWords / WORDS_PER_PAGE)));
}

export interface ProgressData {
  sceneProgress: Record<string, number>; // key: "chapterIndex:sceneIndex", value: maxDialogueIndexReached
  lastPosition?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  };
  updatedAt?: string;
  summary?: ProgressSummary;
}

const PROGRESS_PREFIX = 'novel_progress_v3_';
const progressEmitter = new EventTarget();

export function subscribeToProgress(callback: () => void) {
  progressEmitter.addEventListener('change', callback);
  return () => progressEmitter.removeEventListener('change', callback);
}

export function getTrackedProgressBookCount(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  const novelIds = new Set<string>();
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(PROGRESS_PREFIX)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as ProgressData;
      if (parsed?.sceneProgress && Object.keys(parsed.sceneProgress).length > 0) {
        const suffix = key.slice(PROGRESS_PREFIX.length);
        const normalizedId = suffix.replace(/_(abridged|unabridged)$/, '');
        if (normalizedId) novelIds.add(normalizedId);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return novelIds.size;
}

interface CachedNovelLandingEntry {
  pagesReadContribution: number;
  isCompleted: boolean;
  status: NovelStatus;
  pageProgress: { read: number; total: number };
  completion: number;
  lastOpened: number;
  activeEdition: ActiveReadingEditionInfo;
  pendingResolutions: Array<{
    novelId: string;
    version: BookVersion;
    progress: ProgressData;
  }>;
}

const landingEntryCache = new Map<string, CachedNovelLandingEntry>();
let cachedLandingSummarySnapshot: LandingProgressSummary | null = null;
let cachedLandingPendingResolutions: Array<{
  novelId: string;
  version: BookVersion;
  progress: ProgressData;
}> = [];
let cachedLandingSummaryCatalogSig = '';

function invalidateLandingEntry(novelId?: string) {
  cachedLandingSummarySnapshot = null;
  cachedLandingPendingResolutions = [];
  if (novelId) {
    landingEntryCache.delete(novelId);
  } else {
    landingEntryCache.clear();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.startsWith(PROGRESS_PREFIX)) {
      invalidateLandingEntry();
    }
  });
}

function notifyProgressChange() {
  progressEmitter.dispatchEvent(new Event('change'));
}

function getNovelKey(novelId: string, version?: string) {
  return `${PROGRESS_PREFIX}${novelId}${version ? `_${version}` : ''}`;
}

export function getProgress(novelId: string, version?: string): ProgressData {
  const saved = localStorage.getItem(getNovelKey(novelId, version));
  if (!saved) return { sceneProgress: {} };
  try {
    return JSON.parse(saved);
  } catch (e) {
    return { sceneProgress: {} };
  }
}

function computeProgressSummary(progress: ProgressData, chapters: any[]): ProgressSummary | undefined {
  if (!Array.isArray(chapters) || chapters.length === 0) {
    return undefined;
  }

  let totalSegments = 0;
  let readSegments = 0;
  let rawReadPages = 0;
  let totalWords = 0;
  let readWords = 0;

  chapters.forEach((chapter, chIdx) => {
    const scenes = Array.isArray(chapter?.scenes) ? chapter.scenes : [];
    scenes.forEach((scene: any, scIdx: number) => {
      const dialogue = Array.isArray(scene?.dialogue) ? scene.dialogue : [];
      const sceneLen = dialogue.length;
      totalSegments += sceneLen;
      const sceneWords = countSceneDialogueWords(dialogue);
      totalWords += sceneWords;
      const key = `${chIdx}:${scIdx}`;
      const maxDialogue = progress.sceneProgress[key];
      if (maxDialogue !== undefined) {
        rawReadPages += maxDialogue + 1;
        const reachedCount = Math.min(sceneLen, maxDialogue + 1);
        readSegments += reachedCount;
        if (reachedCount >= sceneLen) {
          readWords += sceneWords;
        } else {
          for (let dIdx = 0; dIdx < reachedCount; dIdx++) {
            readWords += countWords(dialogue[dIdx]?.text);
          }
        }
      }
    });
  });

  if (totalSegments <= 0) {
    return undefined;
  }

  const isFullyRead = readSegments >= totalSegments;
  const percent = isFullyRead
    ? 100
    : totalWords > 0
      ? Math.min(100, Math.round((readWords / totalWords) * 100))
      : Math.min(100, Math.round((readSegments / totalSegments) * 100));
  const totalBookPages = wordsToRoundedBookTotalPages(totalWords);
  const readBookPages = wordsToRoundedReadBookPages(readWords, totalBookPages, isFullyRead);
  const pos = progress.lastPosition;
  const posChapter = pos ? chapters[pos.chapterIndex] : undefined;
  const posScene = posChapter && pos ? posChapter.scenes?.[pos.sceneIndex] : undefined;

  return {
    readSegments,
    rawReadPages,
    totalSegments,
    percent,
    readWords,
    totalWords,
    readBookPages,
    totalBookPages,
    ...(posChapter?.title ? { chapterTitle: posChapter.title } : {}),
    ...(posScene?.title ? { sceneTitle: posScene.title } : {}),
    progressHash: computeProgressCoreHash(progress.sceneProgress, progress.lastPosition),
    structureHash: computeNovelStructureHash(chapters),
  };
}

function isValidProgressSummary(
  summary: unknown,
  progress: ProgressData,
  novelId: string,
  version?: string,
): summary is ProgressSummary {
  if (!summary || typeof summary !== 'object') return false;
  const s = summary as Partial<ProgressSummary>;
  const hasValidNumbers =
    typeof s.readSegments === 'number' &&
    Number.isFinite(s.readSegments) &&
    s.readSegments >= 0 &&
    typeof s.totalSegments === 'number' &&
    Number.isFinite(s.totalSegments) &&
    s.totalSegments > 0 &&
    typeof s.percent === 'number' &&
    Number.isFinite(s.percent) &&
    s.percent >= 0 &&
    s.percent <= 100;
  if (!hasValidNumbers) return false;

  if (typeof s.progressHash !== 'string' || !s.progressHash) return false;
  if (typeof s.structureHash !== 'string' || !s.structureHash) return false;

  const expectedProgressHash = computeProgressCoreHash(
    progress.sceneProgress,
    progress.lastPosition,
  );
  if (s.progressHash !== expectedProgressHash) return false;

  const expectedStructureHash = getNovelExpectedStructureHash(
    novelId,
    version || 'unabridged',
  );
  if (expectedStructureHash && s.structureHash !== expectedStructureHash) {
    return false;
  }

  return true;
}

function backfillLocalProgressSummary(
  novelId: string,
  version: string | undefined,
  expectedProgress: ProgressData,
  summary: ProgressSummary,
) {
  try {
    const current = getProgress(novelId, version);
    const currentHash = computeProgressCoreHash(
      current.sceneProgress,
      current.lastPosition,
    );
    const expectedHash = computeProgressCoreHash(
      expectedProgress.sceneProgress,
      expectedProgress.lastPosition,
    );
    if (currentHash !== expectedHash) {
      return;
    }
    const existing = current.summary;
    if (
      existing &&
      existing.progressHash === summary.progressHash &&
      existing.structureHash === summary.structureHash &&
      existing.readSegments === summary.readSegments &&
      existing.rawReadPages === summary.rawReadPages &&
      existing.totalSegments === summary.totalSegments &&
      existing.percent === summary.percent &&
      existing.chapterTitle === summary.chapterTitle &&
      existing.sceneTitle === summary.sceneTitle
    ) {
      return;
    }
    // Preserve updatedAt and avoid cloud sync so local backfill never causes sync conflicts
    const updated: ProgressData = {
      ...current,
      summary,
    };
    localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(updated));
    invalidateLandingEntry(novelId);
  } catch {
    // Ignore storage quota or serialization errors on non-critical cache backfill
  }
}

export function updateProgress(
  novelId: string,
  chapterIndex: number,
  sceneIndex: number,
  dialogueIndex: number,
  uid?: string,
  version?: string,
  chapters?: any[],
) {
  const progress = getProgress(novelId, version);
  const key = `${chapterIndex}:${sceneIndex}`;
  const currentMax = progress.sceneProgress[key] ?? -1;
  
  let changed = false;
  
  // Update scene-specific max dialogue index
  if (dialogueIndex > currentMax) {
    progress.sceneProgress[key] = dialogueIndex;
    changed = true;
  }
  
  // Check if lastPosition has actually changed
  const isPosChanged = !progress.lastPosition || 
    progress.lastPosition.chapterIndex !== chapterIndex || 
    progress.lastPosition.sceneIndex !== sceneIndex || 
    progress.lastPosition.dialogueIndex !== dialogueIndex;

  if (isPosChanged) {
    progress.lastPosition = { chapterIndex, sceneIndex, dialogueIndex };
    progress.updatedAt = new Date().toISOString();
    changed = true;
  }

  if (changed) {
    if (chapters) {
      const computedSummary = computeProgressSummary(progress, chapters);
      if (computedSummary) {
        progress.summary = computedSummary;
      } else {
        delete progress.summary;
      }
    } else {
      // Never leave a stale summary behind if chapters were not provided
      delete progress.summary;
    }
    localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(progress));
    invalidateLandingEntry(novelId);
    notifyProgressChange();
    if (uid) {
      syncProgressToCloud(uid, novelId, progress, version);
    }
  } else if (chapters && Object.keys(progress.sceneProgress).length > 0) {
    // Quietly refresh missing or drifted summary (e.g. legacy record or re-imported book) without bumping updatedAt
    const computedSummary = computeProgressSummary(progress, chapters);
    if (computedSummary) {
      backfillLocalProgressSummary(novelId, version, progress, computedSummary);
    }
  }
}

function isTransientNetworkOrAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name;
  return name === 'AbortError' || error instanceof TypeError;
}

export async function syncProgressToCloud(uid: string, novelId: string, progress: ProgressData, version?: string) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const novelKey = novelId + (version ? `_${version}` : '');
  const key = `users/${uid}/progress/${novelKey}.json`;
  const op = beginCloudSyncOperation(uid, 'progress');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
  try {
    // If progress is empty, delete the document to ensure a true clean state across browsers
    if (Object.keys(progress.sceneProgress).length === 0) {
      const deleteRes = await fetch('/api/s3/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (deleteRes.ok || deleteRes.status === 404) {
        op.succeed('push');
      } else {
        op.fail('Could not update cloud progress');
      }
      return;
    }

    // Otherwise, overwrite entirely without merge so deletions/resets propagate
    const jsonStr = JSON.stringify({
      ...progress,
      uid,
      novelId,
      version: version || 'abridged',
      updatedAt: new Date().toISOString()
    });
    
    const putRes = await fetch('/api/s3/put-object-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key,
        data: jsonStr,
        contentType: 'application/json'
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (putRes.ok) {
      op.succeed('push');
    } else {
      op.fail('Could not save progress to cloud');
    }
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      op.fail('Request timed out');
    } else {
      op.fail('Connection interrupted');
    }
    if (!isTransientNetworkOrAbortError(error)) {
      console.error(`Failed to sync progress for ${novelKey}:`, error);
    }
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    op.cancel();
  }
}

export async function loadProgressFromCloud(
  uid: string,
  novelId: string,
  version?: string,
  options?: {
    silent?: boolean;
    onChanged?: () => void;
    timeoutMs?: number;
    trackStatus?: boolean;
    onSyncOutcome?: (succeeded: boolean) => void;
  },
): Promise<ProgressData | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return getProgress(novelId, version);
  }
  const novelKey = novelId + (version ? `_${version}` : '');
  const key = `users/${uid}/progress/${novelKey}.json`;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  const op = options?.trackStatus === false ? null : beginCloudSyncOperation(uid, 'progress');

  try {
    const res = await fetch(`/api/s3/get-object-post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.ok) {
      const cloudProgress = await res.json() as ProgressData;
      const localProgress = getProgress(novelId, version);

      // Validate cloud summary against both progress and structure checksums;
      // if cloud is a legacy/stale record whose core progress matches a valid local summary, preserve local summary
      let mergedCloudProgress: ProgressData;
      if (isValidProgressSummary(cloudProgress.summary, cloudProgress, novelId, version)) {
        mergedCloudProgress = cloudProgress;
      } else if (isValidProgressSummary(localProgress.summary, cloudProgress, novelId, version)) {
        mergedCloudProgress = { ...cloudProgress, summary: localProgress.summary };
      } else if (cloudProgress.summary !== undefined) {
        const { summary: _staleSummary, ...withoutStaleSummary } = cloudProgress;
        mergedCloudProgress = withoutStaleSummary;
      } else {
        mergedCloudProgress = cloudProgress;
      }

      const isIdentical = JSON.stringify(mergedCloudProgress) === JSON.stringify(localProgress);

      if (mergedCloudProgress.lastPosition && localProgress.lastPosition) {
        const cloudTime = new Date(mergedCloudProgress.updatedAt || 0).getTime();
        const localTime = new Date(localProgress.updatedAt || 0).getTime();

        if (cloudTime >= localTime) {
          if (!isIdentical) {
            localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(mergedCloudProgress));
            invalidateLandingEntry(novelId);
            options?.onChanged?.();
            if (!options?.silent) notifyProgressChange();
          }
          op?.succeed('pull');
          options?.onSyncOutcome?.(true);
          return mergedCloudProgress;
        } else {
          op?.succeed('pull');
          options?.onSyncOutcome?.(true);
          return localProgress;
        }
      }

      if (!isIdentical) {
        localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(mergedCloudProgress));
        invalidateLandingEntry(novelId);
        options?.onChanged?.();
        if (!options?.silent) notifyProgressChange();
      }
      op?.succeed('pull');
      options?.onSyncOutcome?.(true);
      return mergedCloudProgress;
    } else {
      if (res.status === 404) {
        op?.succeed('pull');
        options?.onSyncOutcome?.(true);
      } else {
        op?.fail('Could not check cloud progress');
        options?.onSyncOutcome?.(false);
      }
      return getProgress(novelId, version);
    }
  } catch (error) {
    // Transient network drops or timeouts fall back cleanly to local progress
    if ((error as { name?: string })?.name === 'AbortError') {
      op?.fail('Request timed out');
    } else {
      op?.fail('Connection interrupted');
    }
    options?.onSyncOutcome?.(false);
    if (!isTransientNetworkOrAbortError(error)) {
      console.warn(`Failed to load progress from cloud for ${novelKey}:`, error);
    }
    return getProgress(novelId, version);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    op?.cancel();
  }
}

export function getSceneCompletion(
  novelId: string,
  chapterIndex: number,
  sceneIndex: number,
  totalDialogue: number,
  version?: string,
  sceneDialogue?: Array<{ text?: string }>,
): number {
  const progress = getProgress(novelId, version);
  const key = `${chapterIndex}:${sceneIndex}`;
  const maxReached = progress.sceneProgress[key];
  if (maxReached === undefined) return 0;
  // If they reached the last index, it's 100%
  if (maxReached >= totalDialogue - 1) return 100;
  if (Array.isArray(sceneDialogue) && sceneDialogue.length > 0) {
    const totalWords = countSceneDialogueWords(sceneDialogue);
    if (totalWords > 0) {
      const limit = Math.min(sceneDialogue.length, maxReached + 1);
      let readWords = 0;
      for (let i = 0; i < limit; i++) {
        readWords += countWords(sceneDialogue[i]?.text || '');
      }
      return Math.min(100, Math.round((readWords / totalWords) * 100));
    }
  }
  return Math.round(((maxReached + 1) / totalDialogue) * 100);
}

export function getChapterCompletion(novelId: string, chapterIndex: number, chapters: any[], version?: string): number {
  const chapter = chapters[chapterIndex];
  if (!chapter) return 0;

  let totalSegments = 0;
  let readSegments = 0;
  let totalWords = 0;
  let readWords = 0;
  const progress = getProgress(novelId, version);

  chapter.scenes.forEach((scene: any, idx: number) => {
    const dialogue = Array.isArray(scene?.dialogue) ? scene.dialogue : [];
    const sceneLen = dialogue.length;
    totalSegments += sceneLen;
    const sceneWords = countSceneDialogueWords(dialogue);
    totalWords += sceneWords;
    const key = `${chapterIndex}:${idx}`;
    const maxReached = progress.sceneProgress[key];
    if (maxReached !== undefined) {
      const reachedCount = Math.min(sceneLen, maxReached + 1);
      readSegments += reachedCount;
      if (reachedCount >= sceneLen) {
        readWords += sceneWords;
      } else {
        for (let dIdx = 0; dIdx < reachedCount; dIdx++) {
          readWords += countWords(dialogue[dIdx]?.text);
        }
      }
    }
  });

  if (totalSegments === 0) return 0;
  if (readSegments >= totalSegments) return 100;
  if (totalWords > 0) {
    return Math.min(100, Math.round((readWords / totalWords) * 100));
  }
  return Math.min(100, Math.round((readSegments / totalSegments) * 100));
}

export function getBookCompletion(novelId: string, chapters: any[], version?: string): number {
  let totalSegments = 0;
  let readSegments = 0;
  let totalWords = 0;
  let readWords = 0;
  const progress = getProgress(novelId, version);

  chapters.forEach((chapter, chIdx) => {
    chapter.scenes.forEach((scene: any, scIdx: number) => {
      const dialogue = Array.isArray(scene?.dialogue) ? scene.dialogue : [];
      const sceneLen = dialogue.length;
      totalSegments += sceneLen;
      const sceneWords = countSceneDialogueWords(dialogue);
      totalWords += sceneWords;
      const key = `${chIdx}:${scIdx}`;
      const maxReached = progress.sceneProgress[key];
      if (maxReached !== undefined) {
        const reachedCount = Math.min(sceneLen, maxReached + 1);
        readSegments += reachedCount;
        if (reachedCount >= sceneLen) {
          readWords += sceneWords;
        } else {
          for (let dIdx = 0; dIdx < reachedCount; dIdx++) {
            readWords += countWords(dialogue[dIdx]?.text);
          }
        }
      }
    });
  });

  if (totalSegments === 0) return 0;
  if (readSegments >= totalSegments) return 100;
  if (totalWords > 0) {
    return Math.min(100, Math.round((readWords / totalWords) * 100));
  }
  return Math.min(100, Math.round((readSegments / totalSegments) * 100));
}

export function resetProgress(novelId: string, uid?: string, version?: string) {
  const emptyProgress: ProgressData = { sceneProgress: {} };
  localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(emptyProgress));
  invalidateLandingEntry(novelId);
  notifyProgressChange();
  if (uid) {
    syncProgressToCloud(uid, novelId, emptyProgress, version);
  }
}

function partitionByPriorityOrder<T>(
  items: T[],
  priorityIds: string[] | undefined,
  getId: (item: T) => string,
): { prioritized: T[]; remaining: T[] } {
  if (!priorityIds || priorityIds.length === 0) {
    return { prioritized: [], remaining: items };
  }
  const priorityRank = new Map<string, number>();
  priorityIds.forEach((id) => {
    if (id && !priorityRank.has(id)) {
      priorityRank.set(id, priorityRank.size);
    }
  });
  if (priorityRank.size === 0) {
    return { prioritized: [], remaining: items };
  }

  const prioritized: T[] = [];
  const remaining: T[] = [];
  for (const item of items) {
    if (priorityRank.has(getId(item))) {
      prioritized.push(item);
    } else {
      remaining.push(item);
    }
  }
  prioritized.sort(
    (a, b) => (priorityRank.get(getId(a)) ?? 0) - (priorityRank.get(getId(b)) ?? 0),
  );
  return { prioritized, remaining };
}

type ListCloudProgressKeysResult =
  | { status: 'ok'; keys: Set<string> }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string };

async function listCloudProgressKeys(uid: string): Promise<ListCloudProgressKeysResult> {
  const prefix = `users/${uid}/progress/`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
  try {
    const res = await fetch(`/api/s3/list?prefix=${encodeURIComponent(prefix)}`, {
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthorized' };
    }
    if (!res.ok) {
      return { status: 'error', message: 'Could not reach cloud storage' };
    }
    const payload = (await res.json()) as {
      items?: Array<{ key?: string }>;
    };
    const keys = new Set<string>();
    for (const item of payload.items || []) {
      if (typeof item?.key === 'string' && item.key.endsWith('.json')) {
        keys.add(item.key);
      }
    }
    return { status: 'ok', keys };
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      return { status: 'error', message: 'Cloud request timed out' };
    }
    return { status: 'error', message: 'Connection interrupted' };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

const inFlightProgressSyncByUser = new Map<string, Promise<void>>();

export async function syncAllProgressFromCloud(
  uid: string,
  allMetadata: any[],
  options?: { priorityNovelIds?: string[] },
) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const existingPromise = inFlightProgressSyncByUser.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const op = beginCloudSyncOperation(uid, 'progress');
    let priorityChanged = false;
    let remainingChanged = false;

    try {
      // Discover existing cloud progress keys in one GET call instead of blindly
      // issuing 100+ POST requests for novels the user has never opened.
      const listResult = await listCloudProgressKeys(uid);
      if (listResult.status === 'unauthorized') {
        op.cancel();
        return;
      }
      if (listResult.status === 'error') {
        op.fail(listResult.message);
        return;
      }

      const existingCloudKeys = listResult.keys;
      if (existingCloudKeys.size === 0) {
        op.succeed('pull');
        return;
      }

      const hasCloudKey = (novelId: string, version: string): boolean => {
        const novelKey = novelId + (version ? `_${version}` : '');
        return existingCloudKeys.has(`users/${uid}/progress/${novelKey}.json`);
      };

      const { prioritized, remaining } = partitionByPriorityOrder(
        allMetadata,
        options?.priorityNovelIds,
        (m) => m.id,
      );

      let totalChecked = 0;
      let totalSucceeded = 0;

      // Phase 1: Sync Currently Reading / priority books first and notify immediately
      const priorityTasks: Array<{ novelId: string; version: string }> = [];
      for (const metadata of prioritized) {
        const versionsToCheck = (metadata.allowedVersions || ['abridged', 'unabridged']).filter(
          (version: string) => hasCloudKey(metadata.id, version),
        );
        for (const version of versionsToCheck) {
          priorityTasks.push({ novelId: metadata.id, version });
        }
      }

      const batchSize = 6;
      for (let i = 0; i < priorityTasks.length; i += batchSize) {
        const batch = priorityTasks.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async ({ novelId, version }) => {
            totalChecked += 1;
            try {
              await loadProgressFromCloud(uid, novelId, version, {
                silent: true,
                trackStatus: false,
                onChanged: () => {
                  priorityChanged = true;
                },
                onSyncOutcome: (ok) => {
                  if (ok) totalSucceeded += 1;
                },
              });
            } catch (e) {
              if (!isTransientNetworkOrAbortError(e)) {
                console.warn(`Failed to sync priority progress for ${novelId}_${version}:`, e);
              }
            }
          }),
        );
      }

      if (priorityChanged) {
        notifyProgressChange();
      }

      // Phase 2: Bounded parallel batches for remaining library books that exist in cloud storage
      const remainingTasks: Array<{ novelId: string; version: string }> = [];
      for (const metadata of remaining) {
        const versionsToCheck = (metadata.allowedVersions || ['abridged', 'unabridged']).filter(
          (version: string) => hasCloudKey(metadata.id, version),
        );
        for (const version of versionsToCheck) {
          remainingTasks.push({ novelId: metadata.id, version });
        }
      }

      for (let i = 0; i < remainingTasks.length; i += batchSize) {
        const batch = remainingTasks.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async ({ novelId, version }) => {
            totalChecked += 1;
            try {
              await loadProgressFromCloud(uid, novelId, version, {
                silent: true,
                trackStatus: false,
                onChanged: () => {
                  remainingChanged = true;
                },
                onSyncOutcome: (ok) => {
                  if (ok) totalSucceeded += 1;
                },
              });
            } catch (e) {
              if (!isTransientNetworkOrAbortError(e)) {
                console.warn(`Failed to sync individual progress for ${novelId}_${version}:`, e);
              }
            }
          }),
        );
      }

      if (totalChecked === 0 || totalSucceeded > 0) {
        op.succeed('pull');
      } else {
        op.fail('Could not sync library progress');
      }
    } catch (error) {
      op.fail('Could not sync library progress');
      if (!isTransientNetworkOrAbortError(error)) {
        console.error("Failed to batch sync progress from cloud:", error);
      }
    } finally {
      op.cancel();
      if (remainingChanged) {
        notifyProgressChange();
      }
    }
  })();

  inFlightProgressSyncByUser.set(uid, run);
  try {
    await run;
  } finally {
    if (inFlightProgressSyncByUser.get(uid) === run) {
      inFlightProgressSyncByUser.delete(uid);
    }
  }
}

async function resolveProgressSummary(
  novelId: string,
  version: BookVersion,
  progress: ProgressData,
): Promise<ProgressSummary | null> {
  if (isValidProgressSummary(progress.summary, progress, novelId, version)) {
    return progress.summary;
  }

  const novelData = await getNovelData(novelId, version);
  if (!novelData) {
    return null;
  }

  const computed = computeProgressSummary(progress, novelData.chapters);
  if (computed) {
    backfillLocalProgressSummary(novelId, version, progress, computed);
    return computed;
  }
  return null;
}

export async function getTotalPagesRead(): Promise<number> {
  let total = 0;
  
  // We strictly iterate through the actual chapters/scenes (via cached summary or fallback) to bypass orphaned progress keys
  for (const metadata of NOVELS_METADATA) {
    for (const version of ['abridged', 'unabridged'] as BookVersion[]) {
      const progress = getProgress(metadata.id, version);
      if (progress && progress.sceneProgress && Object.keys(progress.sceneProgress).length > 0) {
        try {
          const summary = await resolveProgressSummary(metadata.id, version, progress);
          if (summary) {
            total += summary.rawReadPages ?? summary.readSegments;
          }
        } catch (e) {
          console.warn(`Failed to load novel data for pages count: ${metadata.id}`, e);
        }
      }
    }
  }
  
  return total;
}

export async function getCompletedNovelIds(): Promise<string[]> {
  const completedIds: string[] = [];
  
  for (const metadata of NOVELS_METADATA) {
    const versionsToCheck = metadata.allowedVersions || ['abridged', 'unabridged'];
    let allVersionsComplete = true;
    
    for (const version of versionsToCheck) {
      const progress = getProgress(metadata.id, version);
      // If no progress at all, it's definitely not complete
      if (!progress || Object.keys(progress.sceneProgress).length === 0) {
        allVersionsComplete = false;
        break;
      }
      
      try {
        const summary = await resolveProgressSummary(metadata.id, version as BookVersion, progress);
        if (!summary || summary.percent < 100) {
          allVersionsComplete = false;
          break;
        }
      } catch (e) {
        console.warn(`Failed to load novel data for completion check: ${metadata.id}`, e);
        allVersionsComplete = false;
        break;
      }
    }
    
    if (allVersionsComplete) {
      completedIds.push(metadata.id);
    }
  }
  
  return completedIds;
}

export type NovelStatus = 'not-started' | 'in-progress' | 'completed';

export async function getNovelsStatus(): Promise<Record<string, NovelStatus>> {
  const statusMap: Record<string, NovelStatus> = {};
  
  for (const metadata of NOVELS_METADATA) {
    const versionsToCheck = metadata.allowedVersions || ['abridged', 'unabridged'];
    let anyProgress = false;
    let allComplete = true;
    
    for (const version of versionsToCheck) {
      const progress = getProgress(metadata.id, version);
      const hasProgressRecord = progress && Object.keys(progress.sceneProgress).length > 0;
      
      if (hasProgressRecord) {
        try {
          const summary = await resolveProgressSummary(metadata.id, version as BookVersion, progress);
          if (summary) {
            if (summary.percent >= 2) {
              anyProgress = true;
            }
            if (summary.percent < 100) {
              allComplete = false;
            }
          } else {
            allComplete = false;
          }
        } catch (e) {
          allComplete = false;
        }
      } else {
        allComplete = false;
      }
    }
    
    if (allComplete) {
      statusMap[metadata.id] = 'completed';
    } else if (anyProgress) {
      statusMap[metadata.id] = 'in-progress';
    } else {
      statusMap[metadata.id] = 'not-started';
    }
  }
  
  return statusMap;
}

export async function getNovelsCompletion(precalculatedProgress?: Record<string, { read: number, total: number }>): Promise<Record<string, number>> {
  const completionMap: Record<string, number> = {};
  
  const progressMap = precalculatedProgress || await getNovelsPageProgress();
  
  for (const metadata of NOVELS_METADATA) {
    const prog = progressMap[metadata.id];
    if (prog && prog.total > 0) {
      completionMap[metadata.id] = Math.min(100, Math.round((prog.read / prog.total) * 100));
    } else {
      completionMap[metadata.id] = 0;
    }
  }
  
  return completionMap;
}

export function getNovelsLastOpened(): Record<string, number> {
  const lastOpenedMap: Record<string, number> = {};
  
  for (const metadata of NOVELS_METADATA) {
    const versionsToCheck = metadata.allowedVersions || ['abridged', 'unabridged'];
    let maxTime = 0;
    
    for (const version of versionsToCheck) {
      const progress = getProgress(metadata.id, version);
      if (progress && progress.updatedAt) {
        const time = new Date(progress.updatedAt).getTime();
        if (time > maxTime) {
          maxTime = time;
        }
      }
    }
    lastOpenedMap[metadata.id] = maxTime;
  }
  
  return lastOpenedMap;
}

export async function getNovelsPageProgress(): Promise<Record<string, { read: number, total: number }>> {
  const progressMap: Record<string, { read: number, total: number }> = {};
  
  for (const metadata of NOVELS_METADATA) {
    const version: BookVersion = (metadata.allowedVersions && !metadata.allowedVersions.includes('unabridged'))
      ? 'abridged'
      : 'unabridged';
    
    let read = 0;
    let total = 0;
    
    try {
      const progress = getProgress(metadata.id, version);
      const hasProgress = progress && progress.sceneProgress && Object.keys(progress.sceneProgress).length > 0;
      
      if (hasProgress) {
        const summary = await resolveProgressSummary(metadata.id, version, progress);
        if (summary) {
          const catalogBookPages = getNovelBookPageCount(metadata.id, version);
          total =
            typeof summary.totalBookPages === 'number' && summary.totalBookPages > 0
              ? summary.totalBookPages
              : catalogBookPages;
          read =
            typeof summary.readBookPages === 'number'
              ? summary.readBookPages
              : summary.percent >= 100
                ? total
                : total > 0 && summary.totalSegments > 0
                  ? Math.min(total, Math.round((summary.readSegments / summary.totalSegments) * total))
                  : 0;
        }
      }
    } catch (e) {
      // ignore
    }

    if (total === 0) {
      total = getNovelBookPageCount(metadata.id, version);
    }
    progressMap[metadata.id] = { read, total };
  }
  
  return progressMap;
}

export interface ActiveReadingEditionInfo {
  version: BookVersion;
  read: number;
  total: number;
  percent: number;
  chapterTitle?: string;
  sceneTitle?: string;
  updatedAt?: string;
}

export interface LandingProgressSummary {
  totalPagesRead: number;
  completedNovelIds: string[];
  novelStatuses: Record<string, NovelStatus>;
  novelPageProgress: Record<string, { read: number; total: number }>;
  novelCompletions: Record<string, number>;
  novelLastOpened: Record<string, number>;
  novelActiveEdition: Record<string, ActiveReadingEditionInfo>;
}

function getExistingProgressKeySet(): Set<string> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const keys = new Set<string>();
  try {
    const len = window.localStorage.length;
    for (let i = 0; i < len; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PROGRESS_PREFIX)) {
        keys.add(k);
      }
    }
    return keys;
  } catch {
    return null;
  }
}

function computeNovelLandingEntrySync(
  metadata: any,
  existingKeys: Set<string> | null,
): CachedNovelLandingEntry {
  const versionsToCheck = metadata.allowedVersions || ['abridged', 'unabridged'];
  const primaryVersion: BookVersion =
    metadata.allowedVersions && !metadata.allowedVersions.includes('unabridged')
      ? 'abridged'
      : 'unabridged';

  let pagesReadContribution = 0;
  let anyProgress = false;
  let allVersionsComplete = true;
  let maxLastOpened = 0;
  let primaryRead = 0;
  let primaryTotal = 0;
  let primaryPercent: number | null = null;

  let bestEdition: ActiveReadingEditionInfo | null = null;
  let bestEditionTime = -1;
  const pendingResolutions: Array<{
    novelId: string;
    version: BookVersion;
    progress: ProgressData;
  }> = [];

  for (const version of versionsToCheck) {
    const typedVersion = version as BookVersion;
    const storageKey = getNovelKey(metadata.id, version);
    if (existingKeys && !existingKeys.has(storageKey)) {
      allVersionsComplete = false;
      continue;
    }

    const progress = getProgress(metadata.id, version);
    const editionTime = progress?.updatedAt ? new Date(progress.updatedAt).getTime() : 0;
    if (editionTime > maxLastOpened) {
      maxLastOpened = editionTime;
    }

    const sceneKeys = progress?.sceneProgress ? Object.keys(progress.sceneProgress) : [];
    if (sceneKeys.length === 0) {
      allVersionsComplete = false;
      continue;
    }

    if (isValidProgressSummary(progress.summary, progress, metadata.id, version)) {
      const summary = progress.summary;
      const catalogBookPages = getNovelBookPageCount(metadata.id, typedVersion);
      const totalBookPages =
        typeof summary.totalBookPages === 'number' && summary.totalBookPages > 0
          ? summary.totalBookPages
          : catalogBookPages;
      const readBookPages =
        typeof summary.readBookPages === 'number'
          ? summary.readBookPages
          : summary.percent >= 100
            ? totalBookPages
            : totalBookPages > 0 && summary.totalSegments > 0
              ? Math.min(
                  totalBookPages,
                  Math.round((summary.readSegments / summary.totalSegments) * totalBookPages),
                )
              : 0;
      const completion = summary.percent;
      pagesReadContribution += readBookPages;

      if (completion >= 2) {
        anyProgress = true;
      }
      if (completion < 100) {
        allVersionsComplete = false;
      }

      if (typedVersion === primaryVersion) {
        primaryRead = readBookPages;
        primaryTotal = totalBookPages;
        primaryPercent = completion;
      }

      const editionCandidate: ActiveReadingEditionInfo = {
        version: typedVersion,
        read: readBookPages,
        total: totalBookPages,
        percent: completion,
        chapterTitle: summary.chapterTitle,
        sceneTitle: summary.sceneTitle,
        updatedAt: progress.updatedAt,
      };

      if (
        !bestEdition ||
        editionTime > bestEditionTime ||
        (editionTime === bestEditionTime && typedVersion === primaryVersion)
      ) {
        bestEdition = editionCandidate;
        bestEditionTime = editionTime;
      }
    } else {
      // Queue for async resolution (missing or drifted summary) while providing an immediate estimate
      allVersionsComplete = false;
      pendingResolutions.push({
        novelId: metadata.id,
        version: typedVersion,
        progress,
      });

      let rawRead = 0;
      for (let i = 0; i < sceneKeys.length; i++) {
        const val = progress.sceneProgress[sceneKeys[i]];
        if (typeof val === 'number' && val >= 0) {
          rawRead += val + 1;
        }
      }
      const fallbackSegmentTotal = getNovelDefaultTotalPages(metadata.id, typedVersion);
      const clampedSegmentRead =
        fallbackSegmentTotal > 0 ? Math.min(fallbackSegmentTotal, rawRead) : rawRead;
      const fallbackPercent =
        fallbackSegmentTotal > 0
          ? Math.min(100, Math.round((clampedSegmentRead / fallbackSegmentTotal) * 100))
          : 0;
      const fallbackBookPages = getNovelBookPageCount(metadata.id, typedVersion);
      const estimatedReadBookPages =
        fallbackBookPages > 0 && fallbackSegmentTotal > 0
          ? Math.min(
              fallbackBookPages,
              Math.round((clampedSegmentRead / fallbackSegmentTotal) * fallbackBookPages),
            )
          : 0;

      pagesReadContribution += estimatedReadBookPages;
      if (fallbackPercent >= 2) {
        anyProgress = true;
      }
      if (typedVersion === primaryVersion) {
        primaryRead = estimatedReadBookPages;
        primaryTotal = fallbackBookPages;
        primaryPercent = fallbackPercent;
      }

      const editionCandidate: ActiveReadingEditionInfo = {
        version: typedVersion,
        read: estimatedReadBookPages,
        total: fallbackBookPages,
        percent: fallbackPercent,
        updatedAt: progress.updatedAt,
      };
      if (
        !bestEdition ||
        editionTime > bestEditionTime ||
        (editionTime === bestEditionTime && typedVersion === primaryVersion)
      ) {
        bestEdition = editionCandidate;
        bestEditionTime = editionTime;
      }
    }
  }

  if (primaryTotal === 0) {
    primaryTotal = getNovelBookPageCount(metadata.id, primaryVersion);
  }

  const completion =
    primaryPercent !== null
      ? primaryPercent
      : primaryTotal > 0
        ? Math.min(100, Math.round((primaryRead / primaryTotal) * 100))
        : 0;

  const activeEdition: ActiveReadingEditionInfo = bestEdition || {
    version: primaryVersion,
    read: primaryRead,
    total: primaryTotal,
    percent: completion,
  };

  const status: NovelStatus = allVersionsComplete
    ? 'completed'
    : anyProgress
      ? 'in-progress'
      : 'not-started';

  return {
    pagesReadContribution,
    isCompleted: allVersionsComplete,
    status,
    pageProgress: { read: primaryRead, total: primaryTotal },
    completion,
    lastOpened: maxLastOpened,
    activeEdition,
    pendingResolutions,
  };
}

function getCatalogSignature(sourceMetadata: any[]): string {
  const len = sourceMetadata.length;
  if (len === 0) return '0';
  return `${len}:${sourceMetadata[0]?.id ?? ''}:${sourceMetadata[len >> 1]?.id ?? ''}:${sourceMetadata[len - 1]?.id ?? ''}`;
}

/**
 * Synchronously builds (or returns the incrementally cached) landing progress summary.
 * When returning from reading, only the single modified novel is recomputed from localStorage,
 * allowing the landing page to render accurate progress on Frame 0 with zero flicker.
 */
export function getLandingProgressSummarySync(novelsList?: any[]): {
  summary: LandingProgressSummary;
  pendingResolutions: Array<{
    novelId: string;
    version: BookVersion;
    progress: ProgressData;
  }>;
} {
  const sourceMetadata =
    novelsList && novelsList.length > 0 ? novelsList : NOVELS_METADATA;
  const catalogSig = getCatalogSignature(sourceMetadata);

  if (cachedLandingSummarySnapshot && cachedLandingSummaryCatalogSig === catalogSig) {
    return {
      summary: cachedLandingSummarySnapshot,
      pendingResolutions: cachedLandingPendingResolutions,
    };
  }

  let missingCount = 0;
  for (let i = 0; i < sourceMetadata.length; i++) {
    if (!landingEntryCache.has(sourceMetadata[i].id)) {
      missingCount++;
      if (missingCount > 4) break;
    }
  }
  // Only scan localStorage keys if building a cold/bulk cache (>4 uncached novels)
  const existingKeys = missingCount > 4 ? getExistingProgressKeySet() : null;

  let totalPagesRead = 0;
  const completedNovelIds: string[] = [];
  const novelStatuses: Record<string, NovelStatus> = {};
  const novelPageProgress: Record<string, { read: number; total: number }> = {};
  const novelCompletions: Record<string, number> = {};
  const novelLastOpened: Record<string, number> = {};
  const novelActiveEdition: Record<string, ActiveReadingEditionInfo> = {};
  const pendingResolutions: Array<{
    novelId: string;
    version: BookVersion;
    progress: ProgressData;
  }> = [];

  for (let i = 0; i < sourceMetadata.length; i++) {
    const metadata = sourceMetadata[i];
    let entry = landingEntryCache.get(metadata.id);
    if (!entry) {
      entry = computeNovelLandingEntrySync(metadata, existingKeys);
      landingEntryCache.set(metadata.id, entry);
    }

    totalPagesRead += entry.pagesReadContribution;
    if (entry.isCompleted) {
      completedNovelIds.push(metadata.id);
    }
    novelStatuses[metadata.id] = entry.status;
    novelPageProgress[metadata.id] = entry.pageProgress;
    novelCompletions[metadata.id] = entry.completion;
    novelLastOpened[metadata.id] = entry.lastOpened;
    novelActiveEdition[metadata.id] = entry.activeEdition;
    if (entry.pendingResolutions.length > 0) {
      for (let j = 0; j < entry.pendingResolutions.length; j++) {
        pendingResolutions.push(entry.pendingResolutions[j]);
      }
    }
  }

  const summary: LandingProgressSummary = {
    totalPagesRead,
    completedNovelIds,
    novelStatuses,
    novelPageProgress,
    novelCompletions,
    novelLastOpened,
    novelActiveEdition,
  };

  cachedLandingSummarySnapshot = summary;
  cachedLandingPendingResolutions = pendingResolutions;
  cachedLandingSummaryCatalogSig = catalogSig;

  return { summary, pendingResolutions };
}

export async function getLandingProgressSummary(options?: {
  priorityNovelIds?: string[];
  novelsList?: any[];
  onPriorityReady?: (partial: LandingProgressSummary) => void;
}): Promise<LandingProgressSummary> {
  const sourceMetadata =
    options?.novelsList && options.novelsList.length > 0
      ? options.novelsList
      : NOVELS_METADATA;

  const initial = getLandingProgressSummarySync(sourceMetadata);
  if (initial.pendingResolutions.length === 0) {
    return initial.summary;
  }

  const { prioritized, remaining } = partitionByPriorityOrder(
    initial.pendingResolutions,
    options?.priorityNovelIds,
    (item) => item.novelId,
  );

  const resolveBatch = async (
    items: Array<{ novelId: string; version: BookVersion; progress: ProgressData }>,
  ): Promise<boolean> => {
    let resolvedAny = false;
    const concurrency = 4;
    for (let i = 0; i < items.length; i += concurrency) {
      const slice = items.slice(i, i + concurrency);
      await Promise.all(
        slice.map(async (item) => {
          try {
            const summary = await resolveProgressSummary(
              item.novelId,
              item.version,
              item.progress,
            );
            if (summary) {
              invalidateLandingEntry(item.novelId);
              resolvedAny = true;
            }
          } catch (e) {
            console.warn(
              `Failed to load novel data for landing summary: ${item.novelId} (${item.version})`,
              e,
            );
          }
        }),
      );
    }
    return resolvedAny;
  };

  if (prioritized.length > 0) {
    const resolvedPriority = await resolveBatch(prioritized);
    if (resolvedPriority && options?.onPriorityReady) {
      options.onPriorityReady(getLandingProgressSummarySync(sourceMetadata).summary);
    }
  }

  if (remaining.length > 0) {
    await resolveBatch(remaining);
  }

  return getLandingProgressSummarySync(sourceMetadata).summary;
}

export function resetAllProgress(uid?: string) {
  // Clear all known metadata progress
  NOVELS_METADATA.forEach(metadata => {
    ['abridged', 'unabridged'].forEach(version => {
      resetProgress(metadata.id, uid, version);
    });
  });
  
  // Also scan for any orphan keys with our prefix and clear them
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(PROGRESS_PREFIX)) {
      localStorage.removeItem(key);
      i--; // Adjust index after removal
    }
  }
  invalidateLandingEntry();
  notifyProgressChange();
}

export function markChapterComplete(
  novelId: string,
  chapterIndex: number,
  chapter: any,
  uid?: string,
  version?: string,
  allChapters?: any[],
) {
  const progress = getProgress(novelId, version);
  let changed = false;

  chapter.scenes.forEach((scene: any, sceneIndex: number) => {
    const key = `${chapterIndex}:${sceneIndex}`;
    const totalDialogue = scene.dialogue.length;
    const currentMax = progress.sceneProgress[key] ?? -1;
    
    // Set to last dialogue index
    if (currentMax < totalDialogue - 1) {
      progress.sceneProgress[key] = totalDialogue - 1;
      changed = true;
    }
  });

  if (changed) {
    progress.updatedAt = new Date().toISOString();
    if (allChapters) {
      const computedSummary = computeProgressSummary(progress, allChapters);
      if (computedSummary) {
        progress.summary = computedSummary;
      } else {
        delete progress.summary;
      }
    } else {
      delete progress.summary;
    }
    localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(progress));
    invalidateLandingEntry(novelId);
    notifyProgressChange();
    if (uid) {
      syncProgressToCloud(uid, novelId, progress, version);
    }
  }
}

export function markNovelComplete(novelId: string, chapters: any[], uid?: string, version?: string) {
  const progress = getProgress(novelId, version);
  let changed = false;

  chapters.forEach((chapter, chapterIndex) => {
    chapter.scenes.forEach((scene: any, sceneIndex: number) => {
      const key = `${chapterIndex}:${sceneIndex}`;
      const totalDialogue = scene.dialogue.length;
      const currentMax = progress.sceneProgress[key] ?? -1;
      
      if (currentMax < totalDialogue - 1) {
        progress.sceneProgress[key] = totalDialogue - 1;
        changed = true;
      }
    });
  });

  if (changed) {
    progress.updatedAt = new Date().toISOString();
    const computedSummary = computeProgressSummary(progress, chapters);
    if (computedSummary) {
      progress.summary = computedSummary;
    } else {
      delete progress.summary;
    }
    localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(progress));
    invalidateLandingEntry(novelId);
    notifyProgressChange();
    if (uid) {
      syncProgressToCloud(uid, novelId, progress, version);
    }
  }
}

export function resetChapterProgress(
  novelId: string,
  chapterIndex: number,
  chapter: any,
  uid?: string,
  version?: string,
  allChapters?: any[],
) {
  const progress = getProgress(novelId, version);
  let changed = false;

  chapter.scenes.forEach((_: any, sceneIndex: number) => {
    const key = `${chapterIndex}:${sceneIndex}`;
    if (progress.sceneProgress[key] !== undefined) {
      delete progress.sceneProgress[key];
      changed = true;
    }
  });

  if (changed) {
    progress.updatedAt = new Date().toISOString();
    if (allChapters && Object.keys(progress.sceneProgress).length > 0) {
      const computedSummary = computeProgressSummary(progress, allChapters);
      if (computedSummary) {
        progress.summary = computedSummary;
      } else {
        delete progress.summary;
      }
    } else {
      delete progress.summary;
    }
    localStorage.setItem(getNovelKey(novelId, version), JSON.stringify(progress));
    invalidateLandingEntry(novelId);
    notifyProgressChange();
    if (uid) {
      syncProgressToCloud(uid, novelId, progress, version);
    }
  }
}
