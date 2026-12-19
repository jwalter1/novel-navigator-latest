import { BookVersion, Chapter, Novel, NovelMetadata } from "../types";
import { getNovelData } from "../data/bookData";
import { preloadCachedAsset } from "../components/CachedAsset";
import {
  STAGE_TEXTURE_IMAGES,
  StageTextureType,
} from "../components/StageTextureOverlay";
import {
  getAssignmentsKey,
  mergeAssignmentsForFilter,
  resolveCoverImage,
  resolveSceneBackground,
  sanitizeS3Url,
} from "./resolutionUtils";
import { loadNovelThemes } from "./thematicBackgroundsLoader";
import {
  getNovelsLastOpened,
  getProgress,
  loadProgressFromCloud,
  ProgressData,
} from "../services/progressService";
import { getReadingHistoryEntries } from "../services/readingHistoryService";
import { generateSpeechDetailed, VoiceName } from "../services/ttsService";
import { computeEffectiveNarrationSpeed } from "./narrationPacing";
import { getDialogueAudioTag } from "../utils/characterMood";
import { isAppOffline } from "../services/offlineModeService";
import { getOfflineAssetsBundle } from "../services/offlineBooksService";

export interface CachedNovelAssetMetadata {
  novelId: string;
  rawAssignments: Record<string, any> | null;
  assignmentSprites: Record<string, string>;
  voiceIdOverrides: Record<string, string>;
  s3Items: { key: string; url: string }[];
  s3Sprites: Record<string, string>;
  fetchedAt: number;
  hadTransientError: boolean;
}

const ASSET_METADATA_TTL_MS = 5 * 60 * 1000;
const NOVEL_ASSET_METADATA_CACHE = new Map<string, CachedNovelAssetMetadata>();
const IN_FLIGHT_ASSET_METADATA = new Map<
  string,
  Promise<CachedNovelAssetMetadata>
>();

interface WarmCloudProgressEntry {
  key: string;
  promise: Promise<ProgressData | null>;
  settled: boolean;
  result: ProgressData | null;
  startedAt: number;
}

const CLOUD_PROGRESS_TTL_MS = 60 * 1000;
const WARM_CLOUD_PROGRESS_CACHE = new Map<string, WarmCloudProgressEntry>();
const DECODED_STAGE_TEXTURES = new Set<string>();

function filterNonHistoryRecord(obj: unknown): Record<string, string> {
  const cleaned: Record<string, string> = {};
  if (!obj || typeof obj !== "object") return cleaned;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === "string" && v && !v.includes("_hist_")) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

export function getCachedNovelAssetMetadata(
  novelId: string,
): CachedNovelAssetMetadata | null {
  const entry = NOVEL_ASSET_METADATA_CACHE.get(novelId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > ASSET_METADATA_TTL_MS) {
    NOVEL_ASSET_METADATA_CACHE.delete(novelId);
    return null;
  }
  return entry;
}

export function invalidateNovelAssetMetadata(novelId?: string): void {
  if (!novelId) {
    NOVEL_ASSET_METADATA_CACHE.clear();
    return;
  }
  NOVEL_ASSET_METADATA_CACHE.delete(novelId);
}

/**
 * Fetches assignments.json + S3 asset listings for a novel in parallel,
 * deduplicating concurrent requests and caching metadata in RAM so opening
 * a preloaded book requires zero S3 metadata roundtrips.
 */
export async function fetchNovelAssetMetadata(
  novelId: string,
  options?: { forceRefresh?: boolean },
): Promise<CachedNovelAssetMetadata> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh) {
    const cached = getCachedNovelAssetMetadata(novelId);
    if (cached && !cached.hadTransientError) {
      return cached;
    }
    const inFlight = IN_FLIGHT_ASSET_METADATA.get(novelId);
    if (inFlight) return inFlight;
  } else {
    NOVEL_ASSET_METADATA_CACHE.delete(novelId);
  }

  const task = (async (): Promise<CachedNovelAssetMetadata> => {
    if (isAppOffline()) {
      const offlineBundle = await getOfflineAssetsBundle(novelId);
      if (offlineBundle) {
        const entry: CachedNovelAssetMetadata = {
          novelId,
          rawAssignments: offlineBundle.rawAssignments,
          assignmentSprites: filterNonHistoryRecord(offlineBundle.assignmentSprites),
          voiceIdOverrides: { ...offlineBundle.voiceIdOverrides },
          s3Items: Array.isArray(offlineBundle.s3Items)
            ? offlineBundle.s3Items.filter(
                (item: any) =>
                  typeof item?.key === "string" && !item.key.includes("_hist_"),
              )
            : [],
          s3Sprites: { ...offlineBundle.s3Sprites },
          fetchedAt: offlineBundle.fetchedAt,
          hadTransientError: false,
        };
        NOVEL_ASSET_METADATA_CACHE.set(novelId, entry);
        return entry;
      }
      return {
        novelId,
        rawAssignments: null,
        assignmentSprites: {},
        voiceIdOverrides: {},
        s3Items: [],
        s3Sprites: {},
        fetchedAt: Date.now(),
        hadTransientError: true,
      };
    }

    let hadTransientError = false;
    let rawAssignments: Record<string, any> | null = null;
    let assignmentSprites: Record<string, string> = {};
    let voiceIdOverrides: Record<string, string> = {};
    let filteredItems: { key: string; url: string }[] = [];
    let s3Sprites: Record<string, string> = {};

    const bundleUrl = `/api/novels/${encodeURIComponent(novelId)}/assets-bundle${forceRefresh ? "?refresh=1" : ""}`;
    let loadedFromBundle = false;

    try {
      const bundleRes = await fetch(bundleUrl);
      if (bundleRes.ok) {
        const data = await bundleRes.json();
        if (data && data.success) {
          loadedFromBundle = true;
          rawAssignments =
            data.rawAssignments && data.rawAssignments.novelId === novelId
              ? data.rawAssignments
              : null;
          assignmentSprites =
            data.assignmentSprites && typeof data.assignmentSprites === "object"
              ? filterNonHistoryRecord(data.assignmentSprites)
              : {};
          if (data.voiceIdOverrides && typeof data.voiceIdOverrides === "object") {
            voiceIdOverrides = { ...data.voiceIdOverrides };
          }
          filteredItems = Array.isArray(data.s3Items)
            ? data.s3Items.filter(
                (item: any) =>
                  typeof item?.key === "string" && !item.key.includes("_hist_"),
              )
            : [];
          s3Sprites =
            data.s3Sprites && typeof data.s3Sprites === "object"
              ? { ...data.s3Sprites }
              : {};
          hadTransientError = Boolean(data.hadTransientError);
        }
      } else if (bundleRes.status >= 500 || bundleRes.status === 429) {
        hadTransientError = true;
      }
    } catch {
      hadTransientError = true;
    }

    // Legacy fallback if the bundle endpoint is unreachable (e.g. older backend build)
    if (!loadedFromBundle && !hadTransientError) {
      const assignmentsKey = getAssignmentsKey(novelId);
      const prefix = `novels/${novelId}/`;
      const fallbackPrefix = `backgrounds/fallbacks/${novelId}/`;
      const combinedItems: { key: string; url: string }[] = [];

      const [assignmentsRes, s3Res, fallbackS3Res] = await Promise.allSettled([
        fetch(`/api/s3/get?key=${encodeURIComponent(assignmentsKey)}`),
        fetch(`/api/s3/list?prefix=${encodeURIComponent(prefix)}`),
        fetch(`/api/s3/list?prefix=${encodeURIComponent(fallbackPrefix)}`),
      ]);

      if (assignmentsRes.status === "fulfilled") {
        try {
          if (assignmentsRes.value.ok) {
            const parsed = await assignmentsRes.value.json();
            if (parsed && parsed.novelId === novelId) {
              rawAssignments = parsed;
              if (parsed.sprites) {
                assignmentSprites = filterNonHistoryRecord(parsed.sprites);
              }
              if (parsed.voices && typeof parsed.voices === "object") {
                for (const [charId, cfg] of Object.entries(
                  parsed.voices as Record<string, any>,
                )) {
                  if (cfg && typeof cfg.voiceId === "string" && cfg.voiceId) {
                    voiceIdOverrides[charId] = cfg.voiceId;
                  }
                }
              }
            }
          } else if (
            assignmentsRes.value.status >= 500 ||
            assignmentsRes.value.status === 429
          ) {
            hadTransientError = true;
          }
        } catch {
          hadTransientError = true;
        }
      } else {
        hadTransientError = true;
      }

      const collectListResponse = async (
        settled: PromiseSettledResult<Response>,
      ) => {
        if (settled.status !== "fulfilled") {
          hadTransientError = true;
          return;
        }
        try {
          if (settled.value.ok) {
            const data = await settled.value.json();
            if (data?.success && Array.isArray(data.items)) {
              combinedItems.push(...data.items);
            }
          } else if (
            settled.value.status >= 500 ||
            settled.value.status === 429
          ) {
            hadTransientError = true;
          }
        } catch {
          hadTransientError = true;
        }
      };

      await Promise.all([
        collectListResponse(s3Res),
        collectListResponse(fallbackS3Res),
      ]);

      filteredItems = combinedItems.filter(
        (item) => typeof item?.key === "string" && !item.key.includes("_hist_"),
      );

      for (const item of filteredItems) {
        if (item.key.includes("/sprites/") && item.key.toLowerCase().endsWith(".jpg")) {
          const filename = item.key.split("/").pop();
          if (filename) {
            const charId = filename.replace(/\.jpg$/i, "");
            if (charId && charId !== "narrator") {
              s3Sprites[charId] = item.url;
            }
          }
        }
      }
    }

    const entry: CachedNovelAssetMetadata = {
      novelId,
      rawAssignments,
      assignmentSprites,
      voiceIdOverrides,
      s3Items: filteredItems,
      s3Sprites,
      fetchedAt: Date.now(),
      hadTransientError,
    };

    if (!hadTransientError) {
      NOVEL_ASSET_METADATA_CACHE.set(novelId, entry);
    }
    return entry;
  })();

  if (!forceRefresh) {
    IN_FLIGHT_ASSET_METADATA.set(novelId, task);
  }
  try {
    return await task;
  } finally {
    if (IN_FLIGHT_ASSET_METADATA.get(novelId) === task) {
      IN_FLIGHT_ASSET_METADATA.delete(novelId);
    }
  }
}

export function getWarmCloudProgressEntry(
  uid: string,
  novelId: string,
  version: BookVersion,
): WarmCloudProgressEntry | null {
  const key = `${uid}:${novelId}:${version}`;
  const entry = WARM_CLOUD_PROGRESS_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.startedAt > CLOUD_PROGRESS_TTL_MS) {
    WARM_CLOUD_PROGRESS_CACHE.delete(key);
    return null;
  }
  return entry;
}

export function warmCloudProgress(
  uid: string,
  novelId: string,
  version: BookVersion,
): WarmCloudProgressEntry {
  const existing = getWarmCloudProgressEntry(uid, novelId, version);
  if (existing) return existing;

  const key = `${uid}:${novelId}:${version}`;
  const entry: WarmCloudProgressEntry = {
    key,
    promise: Promise.resolve(null),
    settled: false,
    result: null,
    startedAt: Date.now(),
  };

  entry.promise = loadProgressFromCloud(uid, novelId, version, {
    timeoutMs: 3500,
  })
    .then((synced) => {
      entry.settled = true;
      entry.result = synced;
      return synced;
    })
    .catch(() => {
      entry.settled = true;
      entry.result = null;
      return null;
    });

  WARM_CLOUD_PROGRESS_CACHE.set(key, entry);
  return entry;
}

export function predecodeStageTextureAsset(texture: StageTextureType): void {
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

export interface PrimaryCurrentlyReadingTarget {
  novelId: string;
  version: BookVersion;
  metadata: NovelMetadata;
}

function resolveVersionForNovel(
  metadata: NovelMetadata,
  bookVersions: Record<string, BookVersion>,
): BookVersion {
  const allowed = metadata.allowedVersions || ["unabridged", "abridged"];
  const explicit = bookVersions[metadata.id];
  if (explicit && allowed.includes(explicit)) {
    return explicit;
  }
  if (allowed.length === 1) {
    return allowed[0];
  }
  // If user has more recent local progress in one edition, prefer that edition
  const unabridged = getProgress(metadata.id, "unabridged");
  const abridged = getProgress(metadata.id, "abridged");
  const uTime = unabridged?.updatedAt ? Date.parse(unabridged.updatedAt) || 0 : 0;
  const aTime = abridged?.updatedAt ? Date.parse(abridged.updatedAt) || 0 : 0;
  const hasAbridgedProgress = Object.keys(abridged.sceneProgress || {}).length > 0;
  const hasUnabridgedProgress = Object.keys(unabridged.sceneProgress || {}).length > 0;
  if (
    allowed.includes("abridged") &&
    (aTime > uTime || (hasAbridgedProgress && !hasUnabridgedProgress))
  ) {
    return "abridged";
  }
  return allowed.includes("unabridged") ? "unabridged" : allowed[0] || "abridged";
}

/**
 * Returns up to `maxCount` "currently reading" books ordered by most recently opened/read
 * (falling back to list order, or recent reading history when the shelf is empty).
 */
export function resolveTopCurrentlyReadingTargets(params: {
  currentlyReadingNovelIds: string[];
  allMetadata: NovelMetadata[];
  bookVersions: Record<string, BookVersion>;
  uid?: string | null;
  maxCount?: number;
}): PrimaryCurrentlyReadingTarget[] {
  const { currentlyReadingNovelIds, allMetadata, bookVersions, uid } = params;
  const maxCount = Math.max(1, params.maxCount ?? 1);
  if (!allMetadata || allMetadata.length === 0) return [];

  const metaById = new Map<string, NovelMetadata>();
  for (const m of allMetadata) {
    metaById.set(m.id, m);
  }

  const lastOpenedMap = getNovelsLastOpened();
  const historyEntries = getReadingHistoryEntries(uid || null);
  const lastHistoryByNovel = new Map<string, number>();
  for (const entry of historyEntries) {
    const prev = lastHistoryByNovel.get(entry.novelId) || 0;
    if (entry.readAt > prev) {
      lastHistoryByNovel.set(entry.novelId, entry.readAt);
    }
  }

  const validCurrentIds = Array.from(
    new Set(currentlyReadingNovelIds.filter((id) => metaById.has(id))),
  );

  const orderedIds: string[] = [];
  if (validCurrentIds.length > 0) {
    const indexed = validCurrentIds.map((id, orderIdx) => ({
      id,
      orderIdx,
      score: Math.max(lastOpenedMap[id] || 0, lastHistoryByNovel.get(id) || 0),
    }));
    indexed.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.orderIdx - b.orderIdx;
    });
    for (const item of indexed) {
      orderedIds.push(item.id);
      if (orderedIds.length >= maxCount) break;
    }
  }

  if (orderedIds.length < maxCount && historyEntries.length > 0) {
    const seen = new Set(orderedIds);
    const byRecency = Array.from(lastHistoryByNovel.entries())
      .filter(([id]) => metaById.has(id) && !seen.has(id))
      .sort((a, b) => b[1] - a[1]);
    for (const [id] of byRecency) {
      orderedIds.push(id);
      seen.add(id);
      if (orderedIds.length >= maxCount) break;
    }
  }

  const targets: PrimaryCurrentlyReadingTarget[] = [];
  for (const id of orderedIds) {
    const metadata = metaById.get(id);
    if (!metadata) continue;
    targets.push({
      novelId: id,
      version: resolveVersionForNovel(metadata, bookVersions),
      metadata,
    });
  }
  return targets;
}

/**
 * Determines the primary "currently reading" book to preload while on the Library view.
 * Picks the most recently opened book in `currentlyReadingNovelIds` (falling back to
 * list order, or the most recent book in reading history if the list is empty).
 */
export function resolvePrimaryCurrentlyReadingTarget(params: {
  currentlyReadingNovelIds: string[];
  allMetadata: NovelMetadata[];
  bookVersions: Record<string, BookVersion>;
  uid?: string | null;
}): PrimaryCurrentlyReadingTarget | null {
  return resolveTopCurrentlyReadingTargets({ ...params, maxCount: 1 })[0] ?? null;
}

function shouldSkipBackgroundPreload(): boolean {
  if (typeof navigator === "undefined") return false;
  if (navigator.onLine === false) return true;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g") {
    return true;
  }
  return false;
}

function waitForIdleSlot(
  signal: AbortSignal,
  timeoutMs = 1400,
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
      timerHandle = window.setTimeout(() => finish(!signal.aborted), 90);
    }
  });
}

function clampResumePosition(
  chapters: Chapter[],
  rawPos?: { chapterIndex: number; sceneIndex: number; dialogueIndex: number },
): { c: number; s: number; d: number } {
  if (!rawPos || chapters.length === 0) return { c: 0, s: 0, d: 0 };
  const c = Math.max(0, Math.min(rawPos.chapterIndex, chapters.length - 1));
  const scenes = chapters[c]?.scenes || [];
  const s = scenes.length > 0 ? Math.max(0, Math.min(rawPos.sceneIndex, scenes.length - 1)) : 0;
  const dialogues = scenes[s]?.dialogue || [];
  const d =
    dialogues.length > 0
      ? Math.max(0, Math.min(rawPos.dialogueIndex, dialogues.length - 1))
      : 0;
  return { c, s, d };
}

function collectOpeningCoords(
  chapters: Chapter[],
  start: { c: number; s: number; d: number },
  count: number,
): Array<{ c: number; s: number; d: number }> {
  const coords: Array<{ c: number; s: number; d: number }> = [];
  let { c, s, d } = start;
  while (coords.length < count && c < chapters.length) {
    const scenes = chapters[c]?.scenes || [];
    if (s >= scenes.length) {
      c += 1;
      s = 0;
      d = 0;
      continue;
    }
    const dialogues = scenes[s]?.dialogue || [];
    if (d >= dialogues.length) {
      s += 1;
      d = 0;
      continue;
    }
    coords.push({ c, s, d });
    d += 1;
  }
  return coords;
}

export interface PreloadCurrentlyReadingOptions {
  target: PrimaryCurrentlyReadingTarget;
  uid?: string | null;
  stageTexture: StageTextureType;
  isAudioEnabled: boolean;
  readingSpeed: number;
  isVariableNarrationPacing: boolean;
  voiceOverrides: Record<string, VoiceName>;
  signal: AbortSignal;
}

/**
 * Preloads and preprocesses the user's primary currently reading book while on
 * the Library screen so clicking the book opens instantaneously without a loading
 * flash, and clicking Start/Resume begins playback with warm backdrops, portraits,
 * stage texture, and cached opening audio.
 */
export async function preloadCurrentlyReadingBook(
  options: PreloadCurrentlyReadingOptions,
): Promise<void> {
  const {
    target,
    uid,
    stageTexture,
    isAudioEnabled,
    readingSpeed,
    isVariableNarrationPacing,
    voiceOverrides,
    signal,
  } = options;

  if (signal.aborted || shouldSkipBackgroundPreload()) return;

  const { novelId, version, metadata } = target;

  // Phase 1: Parallel fetch & parse of novel JSON (pagination + character enrichment),
  // S3 asset metadata (assignments + listings), and cloud progress sync (if signed in).
  const cloudSyncEntry = uid ? warmCloudProgress(uid, novelId, version) : null;

  const [novelResult, assetMetaResult] = await Promise.allSettled([
    getNovelData(novelId, version),
    fetchNovelAssetMetadata(novelId),
    loadNovelThemes(),
  ]);

  if (signal.aborted) return;

  const novel: Novel | null =
    novelResult.status === "fulfilled" ? novelResult.value : null;
  const assetMeta: CachedNovelAssetMetadata | null =
    assetMetaResult.status === "fulfilled" ? assetMetaResult.value : null;

  if (!novel || !novel.chapters || novel.chapters.length === 0) return;

  // Wait for cloud progress briefly if it's almost done so we warm the exact synced scene
  let syncedProgress: ProgressData | null = null;
  if (cloudSyncEntry) {
    syncedProgress = cloudSyncEntry.settled
      ? cloudSyncEntry.result
      : await Promise.race([
          cloudSyncEntry.promise,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 500)),
        ]);
  }
  if (signal.aborted) return;

  const effectiveProgress = syncedProgress || getProgress(novelId, version);
  const resumePos = clampResumePosition(
    novel.chapters,
    effectiveProgress?.lastPosition,
  );

  // Phase 2: Visual preprocessing (cover hero, active stage texture, resume scene backdrop,
  // next scene backdrop, and opening character portraits) yielded across idle slots.
  if (!(await waitForIdleSlot(signal, 1200))) return;
  predecodeStageTextureAsset(stageTexture);

  const coverUrl = resolveCoverImage(metadata, novelId);
  if (coverUrl) {
    void preloadCachedAsset(sanitizeS3Url(coverUrl), "backgrounds").catch(
      () => {},
    );
  }

  const mergedOverrides = assetMeta?.rawAssignments
    ? mergeAssignmentsForFilter(assetMeta.rawAssignments, version)
    : { pages: {}, scenes: {}, chapters: {}, backgrounds: {} };

  const combinedSprites: Record<string, string> = {
    ...(assetMeta?.assignmentSprites || {}),
    ...(assetMeta?.s3Sprites || {}),
  };

  const resolveBg = (cIdx: number, sIdx: number, dIdx: number): string => {
    const scene = novel.chapters[cIdx]?.scenes?.[sIdx];
    if (!scene) return "";
    const resolved = resolveSceneBackground(scene, dIdx, {
      novelId,
      assetVersion: 1,
      assetFilter: version,
      chapterIndex: cIdx,
      sceneIndex: sIdx,
      assets: assetMeta?.s3Items || [],
      overrides: {
        globalPageImageOverrides: mergedOverrides.pages,
        globalSceneImageOverrides: mergedOverrides.scenes,
        globalChapterImageOverrides: mergedOverrides.chapters,
        globalBackgroundOverrides: mergedOverrides.backgrounds,
      },
    });
    return resolved.url || "";
  };

  const seenBg = new Set<string>();
  const warmBg = async (cIdx: number, sIdx: number, dIdx: number) => {
    const bgUrl = resolveBg(cIdx, sIdx, dIdx);
    if (!bgUrl) return;
    const clean = sanitizeS3Url(bgUrl);
    if (!clean || seenBg.has(clean)) return;
    seenBg.add(clean);
    if (!(await waitForIdleSlot(signal, 1200))) return;
    await preloadCachedAsset(clean, "backgrounds").catch(() => null);
  };

  // Warm current resume backdrop + next scene backdrop
  await warmBg(resumePos.c, resumePos.s, resumePos.d);
  if (signal.aborted) return;

  let nextC = resumePos.c;
  let nextS = resumePos.s + 1;
  if (nextS >= (novel.chapters[nextC]?.scenes?.length || 0)) {
    nextC += 1;
    nextS = 0;
  }
  if (nextC < novel.chapters.length && novel.chapters[nextC]?.scenes?.[nextS]) {
    await warmBg(nextC, nextS, 0);
  }
  if (signal.aborted) return;

  // Warm character portrait sprites for the first 3 dialogue blocks
  const openingCoords = collectOpeningCoords(novel.chapters, resumePos, 3);
  const seenSprites = new Set<string>();
  for (const coord of openingCoords) {
    if (signal.aborted) return;
    const line =
      novel.chapters[coord.c]?.scenes?.[coord.s]?.dialogue?.[coord.d];
    const charId = line?.characterId;
    if (!charId || charId === "narrator") continue;
    const charObj = (novel.characters as Record<string, any>)?.[charId];
    const rawSprite = combinedSprites[charId] || charObj?.image || "";
    if (!rawSprite || typeof rawSprite !== "string") continue;
    const cleanSprite = sanitizeS3Url(rawSprite);
    if (!cleanSprite || seenSprites.has(cleanSprite)) continue;
    seenSprites.add(cleanSprite);
    if (!(await waitForIdleSlot(signal, 1200))) return;
    await preloadCachedAsset(cleanSprite, "sprites").catch(() => null);
  }

  // Phase 3: Warm opening cached audio snippets (RAM -> IndexedDB -> S3 only; cacheOnly: true
  // guarantees we never trigger paid ElevenLabs/Gemini live TTS from the Library screen).
  if (!isAudioEnabled || signal.aborted) return;

  const voiceIdOverrides = assetMeta?.voiceIdOverrides || {};
  for (const coord of openingCoords) {
    if (signal.aborted) return;
    if (!(await waitForIdleSlot(signal, 1600))) return;

    const scene = novel.chapters[coord.c]?.scenes?.[coord.s];
    const dialogue = scene?.dialogue?.[coord.d];
    if (!dialogue) continue;

    const charObj = dialogue.characterId
      ? (novel.characters as Record<string, any>)?.[dialogue.characterId]
      : undefined;
    const voiceKey = charObj?.id || "narrator";
    const voiceOverride = voiceOverrides[voiceKey];
    const customVoiceId = voiceIdOverrides[voiceKey] || charObj?.voiceId;
    const effectiveSpeed = computeEffectiveNarrationSpeed({
      text: dialogue.text,
      characterId: dialogue.characterId,
      nextCharacterId: scene?.dialogue?.[coord.d + 1]?.characterId,
      emotion: dialogue.emotion,
      readingSpeed,
      variablePacing: isVariableNarrationPacing,
    });
    const dialogueAudioTag = getDialogueAudioTag({
      dialogue,
      scene,
      dialogueIndex: coord.d,
      character: charObj,
    });

    try {
      await generateSpeechDetailed(
        dialogue.text,
        dialogue.characterId,
        voiceOverride,
        false,
        novelId,
        charObj?.gender,
        customVoiceId,
        undefined,
        version,
        effectiveSpeed,
        dialogueAudioTag,
        { cacheOnly: true },
      );
    } catch {
      // Silent fail for background audio cache warm-up
    }
  }
}
