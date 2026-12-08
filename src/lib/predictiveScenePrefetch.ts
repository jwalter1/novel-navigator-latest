import { BookVersion, Chapter } from "../types";
import { ReadingHistoryEntry } from "../services/readingHistoryService";
import {
  STAGE_TEXTURE_IMAGES,
  StageTextureType,
} from "../components/StageTextureOverlay";

export interface PredictedSceneTarget {
  chapterIndex: number;
  sceneIndex: number;
  flatIndex: number;
  score: number;
  reason: "markov-history" | "chapter-hop" | "direction-trend" | "revisit-hotspot" | "sequential";
}

interface FlatSceneEntry {
  chapterIndex: number;
  sceneIndex: number;
  flatIndex: number;
}

const DECODED_STAGE_TEXTURES = new Set<string>();

function sceneCoordKey(chapterIndex: number, sceneIndex: number): string {
  return `${chapterIndex}:${sceneIndex}`;
}

function flattenBookScenes(chapters: Chapter[]): {
  flat: FlatSceneEntry[];
  indexByCoord: Map<string, number>;
} {
  const flat: FlatSceneEntry[] = [];
  const indexByCoord = new Map<string, number>();
  for (let c = 0; c < chapters.length; c++) {
    const scenes = chapters[c]?.scenes || [];
    for (let s = 0; s < scenes.length; s++) {
      const flatIndex = flat.length;
      flat.push({ chapterIndex: c, sceneIndex: s, flatIndex });
      indexByCoord.set(sceneCoordKey(c, s), flatIndex);
    }
  }
  return { flat, indexByCoord };
}

/**
 * Analyzes the user's chronological reading history for the active book to predict
 * the next `maxPredictions` (default 3) scenes they are most likely to visit next.
 *
 * Combines:
 *  1. Observed 1st-order Markov scene transitions from the current scene
 *  2. Recent navigation direction & stride velocity (forward sequential, backward review, or chapter hopping)
 *  3. Revisit hotspot affinity across sessions/days
 *  4. Sequential lookahead fallback so brand-new readers still get 3 predicted scenes
 */
export function predictNextScenesFromHistory(params: {
  novelId: string;
  version: BookVersion;
  chapters: Chapter[];
  currentChapterIndex: number;
  currentSceneIndex: number;
  historyEntries: ReadingHistoryEntry[];
  maxPredictions?: number;
}): PredictedSceneTarget[] {
  const {
    novelId,
    version,
    chapters,
    currentChapterIndex,
    currentSceneIndex,
    historyEntries,
    maxPredictions = 3,
  } = params;

  if (!chapters || chapters.length === 0 || maxPredictions <= 0) return [];

  const { flat, indexByCoord } = flattenBookScenes(chapters);
  if (flat.length <= 1) return [];

  const currentFlatIdx = indexByCoord.get(
    sceneCoordKey(currentChapterIndex, currentSceneIndex),
  );
  if (currentFlatIdx === undefined) return [];

  // Filter reading history for the active book & version, ordered oldest -> newest
  const relevantHistory = historyEntries
    .filter(
      (entry) =>
        entry.novelId === novelId &&
        (!entry.version || entry.version === version) &&
        indexByCoord.has(sceneCoordKey(entry.chapterIndex, entry.sceneIndex)),
    )
    .sort((a, b) => a.readAt - b.readAt);

  // Compress consecutive passages within the same scene into a scene-visit timeline
  const sceneTimeline: Array<{
    flatIndex: number;
    chapterIndex: number;
    sceneIndex: number;
    readAt: number;
    dateKey: string;
  }> = [];

  for (const entry of relevantHistory) {
    const flatIdx = indexByCoord.get(
      sceneCoordKey(entry.chapterIndex, entry.sceneIndex),
    );
    if (flatIdx === undefined) continue;
    const prev = sceneTimeline[sceneTimeline.length - 1];
    if (prev && prev.flatIndex === flatIdx) {
      prev.readAt = entry.readAt;
      continue;
    }
    sceneTimeline.push({
      flatIndex: flatIdx,
      chapterIndex: entry.chapterIndex,
      sceneIndex: entry.sceneIndex,
      readAt: entry.readAt,
      dateKey: entry.dateKey,
    });
  }

  const scores = new Map<
    number,
    { score: number; reason: PredictedSceneTarget["reason"] }
  >();

  const addCandidate = (
    flatIndex: number,
    deltaScore: number,
    reason: PredictedSceneTarget["reason"],
  ) => {
    if (
      flatIndex < 0 ||
      flatIndex >= flat.length ||
      flatIndex === currentFlatIdx ||
      deltaScore <= 0
    ) {
      return;
    }
    const existing = scores.get(flatIndex);
    if (!existing) {
      scores.set(flatIndex, { score: deltaScore, reason });
    } else {
      const nextScore = existing.score + deltaScore;
      // Preserve the stronger/more specific reason
      const nextReason =
        deltaScore > existing.score ? reason : existing.reason;
      scores.set(flatIndex, { score: nextScore, reason: nextReason });
    }
  };

  // Signal 1: Observed Markov transitions from current scene (with recency decay)
  const now = Date.now();
  const markovCounts = new Map<number, number>();
  for (let i = 0; i < sceneTimeline.length - 1; i++) {
    const from = sceneTimeline[i];
    const to = sceneTimeline[i + 1];
    if (from.flatIndex === currentFlatIdx && to.flatIndex !== currentFlatIdx) {
      const ageDays = Math.max(0, (now - to.readAt) / (1000 * 60 * 60 * 24));
      const recencyWeight = 1 / (1 + ageDays * 0.12);
      markovCounts.set(
        to.flatIndex,
        (markovCounts.get(to.flatIndex) || 0) + recencyWeight,
      );
    }
  }
  for (const [targetFlat, weight] of markovCounts.entries()) {
    addCandidate(targetFlat, 1.35 * Math.min(2.2, weight), "markov-history");
  }

  // Signal 2: Recent navigation direction & chapter-hopping velocity (last 6 scene steps)
  const recentSteps: Array<{ deltaFlat: number; deltaChapter: number }> = [];
  const startStep = Math.max(0, sceneTimeline.length - 7);
  for (let i = startStep; i < sceneTimeline.length - 1; i++) {
    const from = sceneTimeline[i];
    const to = sceneTimeline[i + 1];
    // Ignore stale gaps > 4 hours when estimating active navigation momentum
    if (to.readAt - from.readAt > 4 * 60 * 60 * 1000) continue;
    recentSteps.push({
      deltaFlat: to.flatIndex - from.flatIndex,
      deltaChapter: to.chapterIndex - from.chapterIndex,
    });
  }

  let backwardSteps = 0;
  let forwardSteps = 0;
  let chapterHopSteps = 0;
  for (const step of recentSteps) {
    if (step.deltaFlat < 0) backwardSteps += 1;
    else if (step.deltaFlat > 0) forwardSteps += 1;
    if (Math.abs(step.deltaChapter) >= 1 && Math.abs(step.deltaFlat) > 1) {
      chapterHopSteps += 1;
    }
  }

  const isReviewingBackward =
    recentSteps.length >= 2 && backwardSteps > forwardSteps;
  const isChapterHopping =
    recentSteps.length >= 2 && chapterHopSteps >= 2;

  if (isReviewingBackward) {
    // User is actively stepping backward through scenes: prioritize -1, -2 and still keep +1 warm
    addCandidate(currentFlatIdx - 1, 1.15, "direction-trend");
    addCandidate(currentFlatIdx - 2, 0.82, "direction-trend");
    addCandidate(currentFlatIdx + 1, 0.72, "sequential");
  } else if (isChapterHopping) {
    // User is skimming across chapter openings: warm immediate next scene + next 2 chapter starts
    addCandidate(currentFlatIdx + 1, 1.1, "sequential");
    const nextChapterStart = indexByCoord.get(
      sceneCoordKey(currentChapterIndex + 1, 0),
    );
    const nextNextChapterStart = indexByCoord.get(
      sceneCoordKey(currentChapterIndex + 2, 0),
    );
    if (nextChapterStart !== undefined) {
      addCandidate(nextChapterStart, 1.0, "chapter-hop");
    }
    if (nextNextChapterStart !== undefined) {
      addCandidate(nextNextChapterStart, 0.78, "chapter-hop");
    }
  }

  // Signal 3: Revisit hotspots (scenes visited across multiple distinct days/sessions near current chapter)
  const visitDaysByScene = new Map<number, Set<string>>();
  for (const visit of sceneTimeline) {
    let days = visitDaysByScene.get(visit.flatIndex);
    if (!days) {
      days = new Set<string>();
      visitDaysByScene.set(visit.flatIndex, days);
    }
    days.add(visit.dateKey);
  }
  for (const [sceneFlat, days] of visitDaysByScene.entries()) {
    if (days.size >= 2 && sceneFlat !== currentFlatIdx) {
      const distance = Math.abs(sceneFlat - currentFlatIdx);
      const proximity = 1 / (1 + distance * 0.25);
      addCandidate(
        sceneFlat,
        Math.min(0.65, days.size * 0.22 * proximity),
        "revisit-hotspot",
      );
    }
  }

  // Signal 4: Sequential forward lookahead (+1, +2, +3) with strong primary weight
  addCandidate(currentFlatIdx + 1, 1.25, "sequential");
  addCandidate(currentFlatIdx + 2, 0.92, "sequential");
  addCandidate(currentFlatIdx + 3, 0.68, "sequential");

  // If near the end of the book and fewer than 3 forward scenes exist, pad with recent previous scenes
  if (scores.size < maxPredictions) {
    for (let back = 1; back <= maxPredictions && scores.size < maxPredictions; back++) {
      addCandidate(currentFlatIdx - back, 0.35 / back, "direction-trend");
    }
  }

  return Array.from(scores.entries())
    .sort((a, b) => b[1].score - a[1].score || a[0] - b[0])
    .slice(0, maxPredictions)
    .map(([flatIndex, info]) => {
      const entry = flat[flatIndex];
      return {
        chapterIndex: entry.chapterIndex,
        sceneIndex: entry.sceneIndex,
        flatIndex,
        score: Math.round(info.score * 1000) / 1000,
        reason: info.reason,
      };
    });
}

function shouldSkipLowPriorityPrefetch(): boolean {
  if (typeof navigator === "undefined") return false;
  if (navigator.onLine === false) return true;
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g") {
    return true;
  }
  return false;
}

/**
 * Yields to browser idle time between background prefetch operations so user
 * input, animations, scrolling, and active audio always keep top priority.
 */
function waitForLowPriorityIdleSlot(
  signal: AbortSignal,
  timeoutMs = 1800,
): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let idleHandle: number | null = null;
    let timerHandle: number | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (
        idleHandle !== null &&
        typeof window !== "undefined" &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleHandle);
      }
      if (timerHandle !== null) {
        window.clearTimeout(timerHandle);
      }
      resolve(ok);
    };

    const onAbort = () => finish(false);
    signal.addEventListener("abort", onAbort, { once: true });

    if (
      typeof window !== "undefined" &&
      typeof window.requestIdleCallback === "function"
    ) {
      idleHandle = window.requestIdleCallback(
        () => finish(!signal.aborted),
        { timeout: timeoutMs },
      );
    } else {
      timerHandle = window.setTimeout(
        () => finish(!signal.aborted),
        140,
      );
    }
  });
}

/**
 * Pre-decodes a bundled stage texture image (paper, canvas, parchment) once
 * in GPU/bitmap memory so textured scene backdrops crossfade without hitching.
 */
function predecodeStageTexture(texture: StageTextureType): void {
  if (texture === "none" || typeof Image === "undefined") return;
  const src = STAGE_TEXTURE_IMAGES[texture];
  if (!src || DECODED_STAGE_TEXTURES.has(src)) return;
  DECODED_STAGE_TEXTURES.add(src);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    if (typeof img.decode === "function") {
      void img.decode().catch(() => {
        DECODED_STAGE_TEXTURES.delete(src);
      });
    }
  } catch {
    DECODED_STAGE_TEXTURES.delete(src);
  }
}

export interface PredictivePrefetchTaskOptions {
  predictedScenes: PredictedSceneTarget[];
  chapters: Chapter[];
  stageTexture: StageTextureType;
  isAudioEnabled: boolean;
  audioSnippetsPerScene?: number;
  resolveBackground: (cIdx: number, sIdx: number, dIdx: number) => string;
  resolveCharacterSprite: (charId: string) => string;
  preloadBackground: (url: string) => Promise<unknown>;
  preloadSprite: (url: string) => Promise<unknown>;
  preloadCachedAudioSnippet: (
    cIdx: number,
    sIdx: number,
    dIdx: number,
  ) => Promise<unknown>;
  signal: AbortSignal;
}

/**
 * Prefetches background textures, scene backdrops, opening speaker sprites,
 * and cached opening audio snippets for the predicted next 3 scenes inside a
 * low-priority idle-scheduled background task.
 */
export async function runLowPriorityScenePrefetch(
  options: PredictivePrefetchTaskOptions,
): Promise<void> {
  const {
    predictedScenes,
    chapters,
    stageTexture,
    isAudioEnabled,
    audioSnippetsPerScene = 2,
    resolveBackground,
    resolveCharacterSprite,
    preloadBackground,
    preloadSprite,
    preloadCachedAudioSnippet,
    signal,
  } = options;

  if (
    signal.aborted ||
    predictedScenes.length === 0 ||
    shouldSkipLowPriorityPrefetch()
  ) {
    return;
  }

  // Wait for initial idle slot so active scene rendering & immediate next-line
  // prefetch always finish first without contention.
  if (!(await waitForLowPriorityIdleSlot(signal, 1600))) return;

  // Pre-decode active stage texture (paper / canvas / parchment) if enabled
  predecodeStageTexture(stageTexture);

  const seenBackgrounds = new Set<string>();
  const seenSprites = new Set<string>();

  for (const target of predictedScenes) {
    if (signal.aborted) return;
    const scene = chapters[target.chapterIndex]?.scenes?.[target.sceneIndex];
    if (!scene) continue;

    // 1. Prefetch & decode the predicted scene's background artwork
    const bgUrl = resolveBackground(target.chapterIndex, target.sceneIndex, 0);
    if (bgUrl && !seenBackgrounds.has(bgUrl)) {
      seenBackgrounds.add(bgUrl);
      if (!(await waitForLowPriorityIdleSlot(signal, 1800))) return;
      try {
        await preloadBackground(bgUrl);
      } catch {
        // Silent fail for low-priority background prefetch
      }
    }

    // 2. Prefetch opening speaker portrait sprite (if any)
    const firstLine = scene.dialogue?.[0];
    if (firstLine?.characterId) {
      const spriteUrl = resolveCharacterSprite(firstLine.characterId);
      if (spriteUrl && !seenSprites.has(spriteUrl)) {
        seenSprites.add(spriteUrl);
        if (!(await waitForLowPriorityIdleSlot(signal, 1800))) return;
        try {
          await preloadSprite(spriteUrl);
        } catch {
          // Silent fail
        }
      }
    }

    // 3. Prefetch opening cached audio snippets (RAM -> IDB -> S3, cacheOnly)
    if (isAudioEnabled) {
      const snippetCount = Math.min(
        audioSnippetsPerScene,
        scene.dialogue?.length || 0,
      );
      for (let dIdx = 0; dIdx < snippetCount; dIdx++) {
        if (signal.aborted) return;
        if (!(await waitForLowPriorityIdleSlot(signal, 2000))) return;
        try {
          await preloadCachedAudioSnippet(
            target.chapterIndex,
            target.sceneIndex,
            dIdx,
          );
        } catch {
          // Silent fail
        }
      }
    }
  }
}
