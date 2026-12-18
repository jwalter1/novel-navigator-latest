import zlib from "zlib";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Chapter, Character, NovelMetadata } from "../src/types.ts";
import type { NovelPageCountInfo } from "../src/data/novelPageCounts.ts";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import { enrichNovelCharacters } from "../src/lib/characterEnrichment.ts";
import { detectTranslatorForImportBook } from "./translatorDetector.ts";
import { resolveWorkAuthorityIdsForBook } from "./workAuthorityResolver.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";
import {
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";
import { computeActualUsageUsd } from "../src/lib/importCostEstimator.ts";
import { resolveSourceReferenceUrl } from "../src/lib/sourceReferenceUrl.ts";
import { isSqlConfigured } from "../src/db/index.ts";
import { refreshSearchVocabularyForNovel } from "../src/db/bootstrapSearchSchema.ts";
import {
  indexBookCharactersIntoSearchDb,
  indexBookIntoSearchDb,
  warmLibrarySearchPool,
  type SearchIndexChapterInput,
} from "../src/db/librarySearch.ts";
import { runPassageEmbeddingBackfill } from "../src/db/semanticSearch.ts";
import { generateTwoPartBookEmbeddings } from "../src/db/bookRecommendations.ts";
import { markImportQueueMatchingBookImportedInNeon } from "../src/db/importStore.ts";
import { resolveJobErrorsInS3 } from "./importErrorQueueStore.ts";
import { readS3BufferObject, readS3JsonObject } from "./s3JsonStore.ts";
import {
  type ImportErrorKind,
  type ImportErrorParams,
  type ImportErrorQueueEntry,
  type ImportStageRecord,
  lookupOriginalPageLengthWithGrounding,
  normalizeOriginalPageLength,
  syncVoiceAssignmentsToS3Registry,
  VOICE_REGISTRY_S3_KEY,
} from "./importHarness.ts";
import {
  loadCatalogBundleFromS3,
  updateThematicBackgroundsInS3Catalog,
  withCatalogBundleWriteLock,
  writeCatalogBundleToS3,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  cleanStaleReimportAssets,
  normalizeReimportPreservationOptions,
} from "./reimportHarness.ts";
import { countWords, formatReadingEstimate, slugifyBookId } from "./importSourceFetcher.ts";
import {
  loadCatalogManifestFromS3,
  upsertCatalogManifestRecord,
} from "./importedCatalogManifest.ts";
import { markReimportCompletedInS3 } from "./reimportAndArchiveStore.ts";
import { countRuntimeDialogs, doesScratchPlanMatchBook } from "./importJobMatchingAndChunking.ts";
import type {
  BookImportPipelineDeps,
  ImportJobSnapshot,
  ScratchPlanState,
} from "./bookImportPipeline.ts";

const SCRATCH_PREFIX = "import-scratch";
const SAFE_JOB_ID_RE = /^imp_[a-z0-9_]{6,48}$/;
const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;
const SAFE_CHAR_ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

function scratchKey(jobId: string, relPath: string): string {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new Error("Invalid import jobId.");
  }
  return `${SCRATCH_PREFIX}/${jobId}/${relPath}`;
}

function chapterFileName(indexOneBased: number): string {
  return `ch-${String(indexOneBased).padStart(4, "0")}.json`;
}

export function collectThemeBackgroundKeys(chapters: Chapter[]): string[] {
  const themeBgSet = new Set<string>();
  for (const ch of chapters) {
    for (const sc of ch.scenes || []) {
      const bg = String(sc.background || "").trim();
      if (bg && bg !== "default") {
        themeBgSet.add(bg);
      }
    }
  }
  return Array.from(themeBgSet).sort();
}

export function buildPublishedNovelMetadata(params: {
  plan: Pick<
    ScratchPlanState,
    | "novelId"
    | "title"
    | "author"
    | "translatedBy"
    | "year"
    | "description"
    | "shortOverview"
    | "stylePrompt"
    | "accentColor"
    | "genre"
    | "mood"
    | "options"
    | "goodreadsRating"
    | "goodreadsUrl"
    | "originalLanguage"
    | "originalLanguageCode"
    | "originalLanguageSourceUrl"
    | "originalLanguageSourceLabel"
    | "originalLanguageStatus"
    | "originalLanguageAlignedLines"
    | "originalLanguageVoicesAssigned"
  >;
  coverImage: string;
  resolvedHomepage?: string;
  resolvedWorkAuthorityIds: WorkAuthorityIds & { wikipediaUrl?: string };
  normalizedOriginalPageLength?: number;
  effectiveWordCount: number;
  hasAbridged: boolean;
  nowIso: string;
}): NovelMetadata {
  const {
    plan,
    coverImage,
    resolvedHomepage,
    resolvedWorkAuthorityIds,
    normalizedOriginalPageLength,
    effectiveWordCount,
    hasAbridged,
    nowIso,
  } = params;
  const hasModernEnglish = plan.options.bookMode === "early_modern_verse";

  return {
    id: plan.novelId,
    title: plan.title,
    author: plan.author,
    ...(plan.translatedBy && plan.translatedBy.trim()
      ? { translatedBy: plan.translatedBy.trim().slice(0, 160) }
      : {}),
    year: plan.year || "Classic",
    description: (plan.description || plan.shortOverview || "").trim().slice(0, 1800),
    coverImage,
    accentColor: plan.accentColor || "#5c4d3c",
    ...(resolvedHomepage ? { homepage: resolvedHomepage } : {}),
    ...(resolvedWorkAuthorityIds.wikipediaUrl
      ? { wikipediaUrl: resolvedWorkAuthorityIds.wikipediaUrl }
      : {}),
    ...(resolvedWorkAuthorityIds.wikidataId
      ? { wikidataId: resolvedWorkAuthorityIds.wikidataId }
      : {}),
    ...(resolvedWorkAuthorityIds.openLibraryWorkId
      ? { openLibraryWorkId: resolvedWorkAuthorityIds.openLibraryWorkId }
      : {}),
    stylePrompt: (plan.stylePrompt || "").trim().slice(0, 800),
    abridgedEstimate: formatReadingEstimate(Math.round(effectiveWordCount * 0.18)),
    unabridgedEstimate: formatReadingEstimate(effectiveWordCount),
    ...(normalizedOriginalPageLength
      ? { originalPageLength: normalizedOriginalPageLength }
      : {}),
    genre: plan.genre.length > 0 ? plan.genre : ["Literary Fiction"],
    mood: plan.mood.length > 0 ? plan.mood : ["Atmospheric", "Literary"],
    allowedVersions: hasAbridged ? ["unabridged", "abridged"] : ["unabridged"],
    hideChapterNumbering: true,
    ...(hasModernEnglish ? { hasModernEnglish: true } : {}),
    ...(plan.originalLanguage && plan.originalLanguage.trim()
      ? { originalLanguage: plan.originalLanguage.trim().slice(0, 60) }
      : {}),
    ...(plan.originalLanguageCode && plan.originalLanguageCode.trim()
      ? { originalLanguageCode: plan.originalLanguageCode.trim().slice(0, 12) }
      : {}),
    ...(plan.originalLanguageSourceUrl && /^https?:\/\//i.test(plan.originalLanguageSourceUrl)
      ? { originalLanguageSourceUrl: plan.originalLanguageSourceUrl.trim().slice(0, 500) }
      : {}),
    ...(plan.originalLanguageSourceLabel && plan.originalLanguageSourceLabel.trim()
      ? { originalLanguageSourceLabel: plan.originalLanguageSourceLabel.trim().slice(0, 120) }
      : {}),
    ...(plan.originalLanguageStatus === "imported" || (plan.originalLanguageAlignedLines || 0) > 0
      ? { hasOriginalLanguageText: true }
      : {}),
    ...((plan.originalLanguageVoicesAssigned || 0) > 0
      ? { hasOriginalLanguageVoices: true }
      : {}),
    sourceType:
      plan.options.bookMode === "editorial_adaptation"
        ? "adaptation"
        : "public-domain",
    ...(typeof plan.goodreadsRating === "number" &&
    plan.goodreadsRating >= 0 &&
    plan.goodreadsRating <= 5
      ? { goodreadsRating: Number(plan.goodreadsRating.toFixed(2)) }
      : {}),
    ...(plan.goodreadsUrl && /^https?:\/\//i.test(plan.goodreadsUrl)
      ? { goodreadsUrl: plan.goodreadsUrl.trim().slice(0, 400) }
      : {}),
    importedAt: nowIso,
    available: true,
  };
}

export function buildPublishedCatalogRecord(params: {
  plan: Pick<
    ScratchPlanState,
    | "novelId"
    | "shortOverview"
    | "greatestBooksScore"
    | "greatestAuthorScore"
    | "importedByUid"
  >;
  metadata: NovelMetadata;
  pageCounts: NovelPageCountInfo;
  dataVersion: string;
  themeBackgroundKeys: string[];
  characterCount: number;
  chapterCount: number;
  abridgedChapterCount: number;
  effectiveWordCount: number;
  nowIso: string;
}): ImportedCatalogRecord {
  const {
    plan,
    metadata,
    pageCounts,
    dataVersion,
    themeBackgroundKeys,
    characterCount,
    chapterCount,
    abridgedChapterCount,
    effectiveWordCount,
    nowIso,
  } = params;

  return {
    id: plan.novelId,
    metadata,
    ...(plan.shortOverview ? { shortOverview: plan.shortOverview } : {}),
    pageCounts,
    dataVersion,
    ...(themeBackgroundKeys.length > 0 ? { themeBackgroundKeys } : {}),
    ...(typeof plan.greatestBooksScore === "number" &&
    plan.greatestBooksScore >= 1 &&
    plan.greatestBooksScore <= 100
      ? { greatestBooksScore: Math.round(plan.greatestBooksScore) }
      : {}),
    ...(typeof plan.greatestAuthorScore === "number" &&
    plan.greatestAuthorScore >= 1 &&
    plan.greatestAuthorScore <= 100
      ? { greatestAuthorScore: Math.round(plan.greatestAuthorScore) }
      : {}),
    storageMode: "s3",
    characterCount,
    chapterCount,
    abridgedChapterCount,
    wordCount: effectiveWordCount,
    ...(plan.importedByUid ? { importedByUid: plan.importedByUid } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildMergedSpriteAssignments(
  existingAssignments: Record<string, any> | null | undefined,
  novelId: string,
  promotedSpriteUrls: Record<string, string>,
  updatedAtIso = new Date().toISOString(),
): Record<string, any> {
  const base = existingAssignments && typeof existingAssignments === "object"
    ? existingAssignments
    : {};
  const existingSprites =
    base.sprites && typeof base.sprites === "object"
      ? { ...base.sprites }
      : {};
  delete existingSprites.narrator;
  return {
    chapters: {},
    scenes: {},
    pages: {},
    backgrounds: {},
    chapters_abridged: {},
    chapters_unabridged: {},
    scenes_abridged: {},
    scenes_unabridged: {},
    pages_abridged: {},
    pages_unabridged: {},
    ...base,
    novelId,
    sprites: {
      ...existingSprites,
      ...promotedSpriteUrls,
    },
    updatedAt: updatedAtIso,
  };
}

export interface ImportPublishingContext {
  activeBookStepLocks: Map<string, string>;
  recentCompletedJobs: Map<string, ImportJobSnapshot>;
  loadScratchPlan: (
    client: S3Client,
    bucket: string,
    jobId: string,
  ) => Promise<ScratchPlanState | null>;
  saveScratchPlan: (
    client: S3Client,
    bucket: string,
    plan: ScratchPlanState,
  ) => Promise<void>;
  appendPlanLog: (plan: ScratchPlanState, message: string) => void;
  recordStageTransition: (
    plan: ScratchPlanState,
    stage: string,
    status: ImportStageRecord["status"],
    lastError?: string | null,
  ) => void;
  recordPlanErrorAndEnqueue: (
    client: S3Client | null,
    bucket: string | undefined,
    plan: ScratchPlanState,
    input: {
      kind: Exclude<ImportErrorKind, "validation">;
      stage: string;
      severity: "error" | "warning";
      code: string;
      message: string;
      params?: ImportErrorParams;
      stepInput?: Record<string, unknown>;
    },
  ) => Promise<ImportErrorQueueEntry>;
  listScratchPlansFromS3: (
    client: S3Client | null,
    bucket: string | undefined,
    maxPlans?: number,
    forceRefresh?: boolean,
  ) => Promise<ScratchPlanState[]>;
  isScratchPlanActivelyRunning: (plan: ScratchPlanState) => boolean;
  invalidateScratchAndArchivedJob: (
    client: S3Client,
    bucket: string,
    jobId: string,
    opts: {
      reason: string;
      supersededByJobId?: string | null;
      runId?: string | null;
      existingPlan?: ScratchPlanState | null;
    },
  ) => Promise<unknown>;
  createHttpError: (status: number, message: string) => Error;
}

export interface ExistingLibraryBookMatch {
  id: string;
  title: string;
  author: string;
}

/**
 * Checks both the S3 core catalog bundle and the dynamic imported catalog manifest
 * to determine whether a book with `novelId` already exists in the library.
 */
export async function findExistingLibraryNovelById(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket" | "catalogDeps">,
  novelId: string,
  forceRefresh = false,
): Promise<ExistingLibraryBookMatch | null> {
  const cleanId = slugifyBookId(novelId || "");
  if (!cleanId) return null;
  const effectiveCatalogDeps: CatalogStoreDeps = deps.catalogDeps || {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
  };
  const [coreEntry, manifest] = await Promise.all([
    loadCatalogBundleFromS3("core", effectiveCatalogDeps, Boolean(forceRefresh)).catch(() => null),
    loadCatalogManifestFromS3(deps, Boolean(forceRefresh)).catch(() => null),
  ]);
  for (const rec of manifest?.payload?.records || []) {
    const id = rec?.metadata?.id || rec?.id;
    if (id === cleanId) {
      return {
        id,
        title: String(rec?.metadata?.title || cleanId),
        author: String(rec?.metadata?.author || ""),
      };
    }
  }
  for (const novel of coreEntry?.payload?.novelsMetadata || []) {
    if (novel?.id === cleanId) {
      return {
        id: novel.id,
        title: String(novel.title || cleanId),
        author: String(novel.author || ""),
      };
    }
  }
  return null;
}

/**
 * Throws a 409 BOOK_ALREADY_IN_LIBRARY error if a non-reimport job targets a
 * `novelId` that already exists in the library catalog.
 */
export function assertNewImportDoesNotOverwriteExistingBook(
  existingBook: ExistingLibraryBookMatch | null,
  options: {
    novelId: string;
    isReimport?: boolean;
    phase: "create" | "publish";
    createHttpError: (status: number, message: string) => Error;
  },
): void {
  if (options.isReimport || !existingBook) return;
  const label = existingBook.title
    ? `"${existingBook.title}" (ID: "${existingBook.id}")`
    : `"${options.novelId}"`;
  const msg =
    options.phase === "publish"
      ? `Cannot publish as a new import: ${label} already exists in the library. Use Reimport mode to replace an existing book safely.`
      : `Book ${label} already exists in the library. Start a Reimport instead to replace it safely (preserving covers, sprites, voices, and cleaning stale audio), or choose a different Book Slug ID.`;
  const err: any = options.createHttpError(409, msg);
  err.code = "BOOK_ALREADY_IN_LIBRARY";
  throw err;
}

export async function publishScratchJobAtomically(
  deps: BookImportPipelineDeps,
  jobId: string,
  ctx: ImportPublishingContext,
): Promise<ImportJobSnapshot> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket) {
    throw new Error("AWS S3 is not configured on the server.");
  }

  const plan = await ctx.loadScratchPlan(s3Client, bucket, jobId);
  if (!plan) {
    throw new Error("Import draft not found in S3 scratch.");
  }
  if (plan.unresumable || plan.invalidatedAt) {
    throw ctx.createHttpError(
      409,
      "This import job was permanently stopped and archived (unresumable). Start a new import instead.",
    );
  }
  if (!SAFE_NOVEL_ID_RE.test(plan.novelId)) {
    throw new Error("Invalid novelId.");
  }

  if (!plan.isReimport) {
    const existingBook = await findExistingLibraryNovelById(deps, plan.novelId, false);
    assertNewImportDoesNotOverwriteExistingBook(existingBook, {
      novelId: plan.novelId,
      isReimport: plan.isReimport,
      phase: "publish",
      createHttpError: ctx.createHttpError,
    });
  }

  const publishBookLockKey = slugifyBookId(plan.novelId || "");
  const activePublishLockOwner = publishBookLockKey
    ? ctx.activeBookStepLocks.get(publishBookLockKey)
    : undefined;
  if (activePublishLockOwner && activePublishLockOwner !== jobId) {
    const dupErr: any = ctx.createHttpError(
      409,
      `Another import job (${activePublishLockOwner}) is currently active for "${plan.title}".`,
    );
    dupErr.code = "DUPLICATE_BOOK_ACTIVE";
    throw dupErr;
  }
  const acquiredPublishBookLock = Boolean(
    publishBookLockKey && activePublishLockOwner !== jobId,
  );
  if (acquiredPublishBookLock && publishBookLockKey) {
    ctx.activeBookStepLocks.set(publishBookLockKey, jobId);
  }

  try {
    const characters = await readS3JsonObject<Record<string, Character>>(
      s3Client,
      bucket,
      scratchKey(jobId, "characters.json"),
    );
    if (!characters) {
      throw new Error("Characters draft missing from S3 scratch.");
    }

    const isNativeLanguageOnlyReimport = Boolean(
      plan.isReimport && plan.reimportOptions?.nativeLanguageOnly,
    );
    const abridgedReadCount =
      isNativeLanguageOnlyReimport && typeof plan.nativeOnlyAbridgedCount === "number"
        ? plan.nativeOnlyAbridgedCount
        : plan.options.includeAbridged
          ? plan.totalChapters
          : 0;
    const S3_PUBLISH_READ_BATCH = 10;
    const unabridgedSlots: Array<Chapter | null> = new Array(plan.totalChapters).fill(null);
    const abridgedSlots: Array<Chapter | null> = new Array(abridgedReadCount).fill(null);
    const maxReadIdx = Math.max(plan.totalChapters, abridgedReadCount);
    for (let start = 1; start <= maxReadIdx; start += S3_PUBLISH_READ_BATCH) {
      const end = Math.min(maxReadIdx, start + S3_PUBLISH_READ_BATCH - 1);
      const indices: number[] = [];
      for (let i = start; i <= end; i++) indices.push(i);
      await Promise.all(
        indices.map(async (idx) => {
          const [ch, ab] = await Promise.all([
            idx <= plan.totalChapters
              ? readS3JsonObject<Chapter>(
                  s3Client,
                  bucket,
                  scratchKey(jobId, `chapters/${chapterFileName(idx)}`),
                )
              : Promise.resolve(null),
            idx <= abridgedReadCount
              ? readS3JsonObject<Chapter>(
                  s3Client,
                  bucket,
                  scratchKey(jobId, `abridged/${chapterFileName(idx)}`),
                )
              : Promise.resolve(null),
          ]);
          if (idx <= plan.totalChapters) unabridgedSlots[idx - 1] = ch;
          if (idx <= abridgedReadCount) abridgedSlots[idx - 1] = ab;
        }),
      );
    }
    const unabridgedChapters = unabridgedSlots.filter((ch): ch is Chapter => Boolean(ch));
    const abridgedChapters = abridgedSlots.filter((ch): ch is Chapter => Boolean(ch));

    if (unabridgedChapters.length === 0) {
      throw new Error("No structured chapters found in S3 scratch to publish.");
    }

    const s3Keys: string[] = [];

    // 1. Promote Cover + Thumbnail from S3 Scratch -> Production S3 + Cover LRU Warm
    let coverImage =
      plan.isReimport && !plan.options.generateCover
        ? plan.preservedCoverImage || `/images/covers/${plan.novelId}.jpg`
        : "";
    let coverGenerated = false;
    if (plan.hasCoverDraft) {
      const [fullCover, thumbCover] = await Promise.all([
        readS3BufferObject(s3Client, bucket, scratchKey(jobId, "cover-draft.jpg")),
        readS3BufferObject(s3Client, bucket, scratchKey(jobId, "cover-draft-thumb.jpg")),
      ]);
      if (fullCover) {
        const fullKey = `covers/${plan.novelId}.jpg`;
        const thumbKey = `covers/thumbs/${plan.novelId}.jpg`;
        const thumbBuf = thumbCover || fullCover;

        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: fullKey,
            Body: fullCover,
            ContentType: "image/jpeg",
            CacheControl: "public, max-age=2592000",
          }),
        );
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: thumbKey,
            Body: thumbBuf,
            ContentType: "image/jpeg",
            CacheControl: "public, max-age=2592000",
          }),
        );

        deps.invalidateS3CoverCache(`covers/${plan.novelId}`);
        deps.invalidateS3CoverCache(`covers/thumbs/${plan.novelId}`);
        deps.setCachedS3Cover(fullKey, fullCover, "image/jpeg");
        deps.setCachedS3Cover(thumbKey, thumbBuf, "image/jpeg");

        s3Keys.push(fullKey, thumbKey);
        plan.actualUsage.s3PutCount += 2;
        plan.actualUsage.s3BytesUploaded += fullCover.length + thumbBuf.length;
        coverImage = `/images/covers/${plan.novelId}.jpg?v=${Date.now()}`;
        coverGenerated = true;
        ctx.appendPlanLog(
          plan,
          `Promoted optimized cover & thumbnail to S3 and pre-warmed Cover LRU.`,
        );
      }
    }

    // 2. Sync Voices (English + Original Language Casts) into Global S3 Registry (metadata/all_voice_assignments.json)
    let voiceRegistrySynced = false;
    const origLangCodeForPublish = plan.originalLanguageCode?.trim().toLowerCase() || "";
    const originalLanguageVoicesAssigned =
      origLangCodeForPublish && origLangCodeForPublish !== "en"
        ? Object.values(characters).filter((c) =>
            Boolean(c.voicesByLanguage?.[origLangCodeForPublish]?.voiceId),
          ).length
        : 0;
    if (originalLanguageVoicesAssigned > 0) {
      plan.originalLanguageVoicesAssigned = originalLanguageVoicesAssigned;
    }
    let voicesAssigned = Object.values(characters).filter(
      (c) =>
        Boolean(c.voiceId) ||
        Boolean(c.voicesByLanguage && Object.keys(c.voicesByLanguage).length > 0),
    ).length;
    if (voicesAssigned > 0) {
      try {
        voicesAssigned = await syncVoiceAssignmentsToS3Registry(
          s3Client,
          bucket,
          plan.novelId,
          characters,
        );
        voiceRegistrySynced = true;
        plan.actualUsage.s3PutCount += 1;
        ctx.appendPlanLog(
          plan,
          `Merged ${voicesAssigned} voice assignments${originalLanguageVoicesAssigned > 0 ? ` (including ${originalLanguageVoicesAssigned} ${plan.originalLanguage || origLangCodeForPublish} voices)` : ""} into S3 global registry (metadata/all_voice_assignments.json).`,
        );
      } catch (vErr: any) {
        await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "VOICE_REGISTRY_SYNC_WARNING",
          message: `Voice registry sync warning: ${vErr?.message || "S3 error"}`,
          params: { novelId: plan.novelId, voicesAssigned, originalLanguageVoicesAssigned },
          stepInput: { novelId: plan.novelId, voicesAssigned, targetKey: VOICE_REGISTRY_S3_KEY },
        });
      }
    }

    // 3. Guarantee complete character profiles at write time (skip enrichment in nativeLanguageOnly mode so existing profiles stay untouched)
    const canonicalCharacters = isNativeLanguageOnlyReimport
      ? characters
      : enrichNovelCharacters(
          {
            id: plan.novelId,
            title: plan.title,
            author: plan.author,
            year: plan.year || "",
            description: plan.description || "",
            coverImage,
            accentColor: plan.accentColor || "#5c4d3c",
            available: true,
          },
          characters,
          unabridgedChapters,
        );
    const charsGz = zlib.gzipSync(Buffer.from(JSON.stringify(canonicalCharacters), "utf8"), {
      level: 9,
    });
    const unabridgedGz = zlib.gzipSync(
      Buffer.from(JSON.stringify(unabridgedChapters), "utf8"),
      { level: 9 },
    );
    const abridgedPayload = abridgedChapters.length > 0 ? abridgedChapters : unabridgedChapters;
    const abridgedGz = zlib.gzipSync(Buffer.from(JSON.stringify(abridgedPayload), "utf8"), {
      level: 9,
    });

    const prodUploads: Array<{ key: string; body: Buffer }> = [
      { key: `novel-data/${plan.novelId}/characters.json.gz`, body: charsGz },
      { key: `novel-data/${plan.novelId}/unabridged.json.gz`, body: unabridgedGz },
      ...(!isNativeLanguageOnlyReimport || abridgedChapters.length > 0
        ? [{ key: `novel-data/${plan.novelId}/abridged.json.gz`, body: abridgedGz }]
        : []),
    ];

    if (plan.options.importOriginalLanguageText && plan.originalLanguageStatus === "imported") {
      const origLangGz = await readS3BufferObject(
        s3Client,
        bucket,
        scratchKey(jobId, "original-language-source.json.gz"),
      ).catch(() => null);
      if (origLangGz && origLangGz.length > 0) {
        prodUploads.push({
          key: `novel-data/${plan.novelId}/original-language.json.gz`,
          body: origLangGz,
        });
      }
    }

    deps.invalidateS3NovelDataCache(`novel-data/${plan.novelId}/`);
    deps.invalidateNovelAssetsBundleCache?.(plan.novelId);
    for (const item of prodUploads) {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: item.key,
          Body: item.body,
          ContentType: "application/gzip",
          CacheControl: "public, max-age=86400",
        }),
      );
      deps.setCachedS3NovelData(item.key, item.body);
      s3Keys.push(item.key);
      plan.actualUsage.s3PutCount += 1;
      plan.actualUsage.s3BytesUploaded += item.body.length;
    }

    // 4. Compute Exact Dialog Counts, Structure Checksums & Multi-Instance dataVersion
    const unabridgedStats = countRuntimeDialogs(unabridgedChapters, true);
    const abridgedStats = countRuntimeDialogs(abridgedPayload, true);

    const pageCounts: NovelPageCountInfo = {
      abridged: abridgedStats.dialogCount,
      unabridged: unabridgedStats.dialogCount,
      total: unabridgedStats.dialogCount,
      abridgedHash: abridgedStats.structureHash,
      unabridgedHash: unabridgedStats.structureHash,
      abridgedBookPages: abridgedStats.bookPages,
      unabridgedBookPages: unabridgedStats.bookPages,
    };

    let effectiveWordCount = 0;
    for (const ch of unabridgedChapters) {
      for (const sc of ch.scenes || []) {
        for (const line of sc.dialogue || []) {
          effectiveWordCount += countWords(line.text || "");
        }
      }
    }

    const nowIso = new Date().toISOString();
    const dataVersion = Date.now().toString(36);
    const resolvedHomepage = plan.sourceUrl
      ? resolveSourceReferenceUrl(plan.sourceUrl) || plan.sourceUrl
      : undefined;

    let resolvedWorkAuthorityIds: WorkAuthorityIds & { wikipediaUrl?: string } = {
      ...(plan.wikidataId ? { wikidataId: normalizeWikidataId(plan.wikidataId) } : {}),
      ...(plan.openLibraryWorkId
        ? { openLibraryWorkId: normalizeOpenLibraryWorkId(plan.openLibraryWorkId) }
        : {}),
      ...(plan.wikipediaUrl && /^https?:\/\/[^/]*wikipedia\.org\//i.test(plan.wikipediaUrl)
        ? { wikipediaUrl: plan.wikipediaUrl.trim().slice(0, 400) }
        : {}),
    };
    const effectiveCatalogDeps: CatalogStoreDeps = deps.catalogDeps || {
      getS3Client: deps.getS3Client,
      getS3Bucket: deps.getS3Bucket,
    };

    let existingCoreMetadataForNativeOnly: NovelMetadata | null = null;
    let existingCorePageCountsForNativeOnly: NovelPageCountInfo | null = null;
    if (isNativeLanguageOnlyReimport) {
      try {
        const coreEntry = await loadCatalogBundleFromS3("core", effectiveCatalogDeps, true);
        existingCoreMetadataForNativeOnly =
          coreEntry.payload.novelsMetadata.find((item) => item.id === plan.novelId) || null;
        existingCorePageCountsForNativeOnly =
          coreEntry.payload.novelPageCounts[plan.novelId] || null;
      } catch {
        // Non-fatal fallback to built metadata below
      }
    }

    if (
      !isNativeLanguageOnlyReimport &&
      (!resolvedWorkAuthorityIds.wikidataId ||
        !resolvedWorkAuthorityIds.openLibraryWorkId ||
        !resolvedWorkAuthorityIds.wikipediaUrl)
    ) {
      try {
        const lookedUp = await resolveWorkAuthorityIdsForBook({
          id: plan.novelId,
          title: plan.title,
          author: plan.author,
          year: plan.year || "Classic",
          homepage: resolvedHomepage,
          wikipediaUrl: resolvedWorkAuthorityIds.wikipediaUrl,
          wikidataId: resolvedWorkAuthorityIds.wikidataId,
          openLibraryWorkId: resolvedWorkAuthorityIds.openLibraryWorkId,
        });
        resolvedWorkAuthorityIds = {
          ...resolvedWorkAuthorityIds,
          ...(lookedUp.wikidataId ? { wikidataId: lookedUp.wikidataId } : {}),
          ...(lookedUp.openLibraryWorkId
            ? { openLibraryWorkId: lookedUp.openLibraryWorkId }
            : {}),
          ...(lookedUp.wikipediaUrl ? { wikipediaUrl: lookedUp.wikipediaUrl } : {}),
        };
        if (resolvedWorkAuthorityIds.wikidataId) plan.wikidataId = resolvedWorkAuthorityIds.wikidataId;
        if (resolvedWorkAuthorityIds.openLibraryWorkId) {
          plan.openLibraryWorkId = resolvedWorkAuthorityIds.openLibraryWorkId;
        }
        if (resolvedWorkAuthorityIds.wikipediaUrl) {
          plan.wikipediaUrl = resolvedWorkAuthorityIds.wikipediaUrl;
        }
      } catch {
        // Non-fatal: new book imports proceed even if external authority lookup is unavailable
      }
    }

    if (
      !isNativeLanguageOnlyReimport &&
      !plan.translatedBy &&
      plan.options.bookMode !== "editorial_adaptation"
    ) {
      try {
        const openingLines: string[] = [];
        for (const ch of unabridgedChapters.slice(0, 2)) {
          for (const sc of (ch.scenes || []).slice(0, 3)) {
            for (const d of (sc.dialogue || []).slice(0, 12)) {
              if (d?.text) openingLines.push(d.text);
            }
          }
        }
        const detected = await detectTranslatorForImportBook({
          title: plan.title,
          author: plan.author,
          year: plan.year,
          sourceUrl: resolvedHomepage,
          rawText: openingLines.join(" ").slice(0, 1600),
          gAI: deps.getGenAI(),
        });
        if (detected.translatedBy) {
          plan.translatedBy = detected.translatedBy;
        }
      } catch {
        // Non-fatal: translator detection is best-effort
      }
    }

    if (
      !isNativeLanguageOnlyReimport &&
      !plan.originalPageLength &&
      plan.options.bookMode === "editorial_adaptation"
    ) {
      const gAI = deps.getGenAI();
      if (gAI) {
        try {
          const groundedLen = await lookupOriginalPageLengthWithGrounding({
            gAI,
            title: plan.title,
            author: plan.author,
            year: plan.year,
          });
          if (groundedLen.originalPageLength) {
            plan.originalPageLength = groundedLen.originalPageLength;
          }
        } catch {
          // Non-fatal: best-effort grounded original page length lookup
        }
      }
    }

    const normalizedOriginalPageLength = normalizeOriginalPageLength(plan.originalPageLength);

    const nativeLanguageMetaPatch: Partial<NovelMetadata> = {
      ...(plan.originalLanguage && plan.originalLanguage.trim()
        ? { originalLanguage: plan.originalLanguage.trim().slice(0, 60) }
        : {}),
      ...(plan.originalLanguageCode && plan.originalLanguageCode.trim()
        ? { originalLanguageCode: plan.originalLanguageCode.trim().slice(0, 12) }
        : {}),
      ...(plan.originalLanguageSourceUrl && /^https?:\/\//i.test(plan.originalLanguageSourceUrl)
        ? { originalLanguageSourceUrl: plan.originalLanguageSourceUrl.trim().slice(0, 500) }
        : {}),
      ...(plan.originalLanguageSourceLabel && plan.originalLanguageSourceLabel.trim()
        ? { originalLanguageSourceLabel: plan.originalLanguageSourceLabel.trim().slice(0, 120) }
        : {}),
      ...(plan.originalLanguageStatus === "imported" || (plan.originalLanguageAlignedLines || 0) > 0
        ? { hasOriginalLanguageText: true }
        : {}),
      ...((plan.originalLanguageVoicesAssigned || 0) > 0
        ? { hasOriginalLanguageVoices: true }
        : {}),
    };

    const metadata: NovelMetadata =
      isNativeLanguageOnlyReimport && existingCoreMetadataForNativeOnly
        ? {
            ...existingCoreMetadataForNativeOnly,
            ...nativeLanguageMetaPatch,
            id: plan.novelId,
          }
        : buildPublishedNovelMetadata({
            plan,
            coverImage,
            resolvedHomepage,
            resolvedWorkAuthorityIds,
            normalizedOriginalPageLength,
            effectiveWordCount,
            hasAbridged: abridgedChapters.length > 0,
            nowIso,
          });

    const effectivePageCounts =
      isNativeLanguageOnlyReimport && existingCorePageCountsForNativeOnly
        ? existingCorePageCountsForNativeOnly
        : pageCounts;

    const themeBackgroundKeys = collectThemeBackgroundKeys([
      ...unabridgedChapters,
      ...abridgedPayload,
    ]);

    const catalogRecord = buildPublishedCatalogRecord({
      plan,
      metadata,
      pageCounts: effectivePageCounts,
      dataVersion,
      themeBackgroundKeys,
      characterCount: Object.keys(characters).length,
      chapterCount: unabridgedChapters.length,
      abridgedChapterCount: abridgedChapters.length,
      effectiveWordCount,
      nowIso,
    });

    await upsertCatalogManifestRecord(deps, catalogRecord);
    plan.actualUsage.s3PutCount += 1;
    plan.actualUsage.firestoreWrites += 1;
    plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
    ctx.appendPlanLog(
      plan,
      isNativeLanguageOnlyReimport
        ? `Published native-language layer (v"${dataVersion}") to S3 without altering existing English text, metadata, cover, sprites, or cached assets.`
        : `Published version "${dataVersion}" to S3 production & refreshed dynamic catalog manifest.`,
    );

    // 4b. Keep S3 core catalog page counts & metadata fresh whenever reimporting OR overwriting
    // an existing book already present in core-catalog.json.gz.
    try {
      await withCatalogBundleWriteLock("core", async () => {
        const coreEntry = await loadCatalogBundleFromS3("core", effectiveCatalogDeps, true);
        const existingIdx = coreEntry.payload.novelsMetadata.findIndex(
          (item) => item.id === plan.novelId,
        );
        const existsInCoreCatalog =
          existingIdx >= 0 || Boolean(coreEntry.payload.novelPageCounts[plan.novelId]);
        if (!plan.isReimport && !existsInCoreCatalog) {
          return;
        }
        const nextNovels = coreEntry.payload.novelsMetadata.map((item) => ({ ...item }));
        if (existingIdx >= 0) {
          nextNovels[existingIdx] = isNativeLanguageOnlyReimport
            ? {
                ...nextNovels[existingIdx],
                ...nativeLanguageMetaPatch,
                id: plan.novelId,
              }
            : {
                ...nextNovels[existingIdx],
                ...metadata,
                id: plan.novelId,
              };
        } else {
          nextNovels.push(metadata);
        }
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: nowIso,
          novelsMetadata: nextNovels,
          novelPageCounts: isNativeLanguageOnlyReimport
            ? coreEntry.payload.novelPageCounts
            : {
                ...coreEntry.payload.novelPageCounts,
                [plan.novelId]: effectivePageCounts,
              },
          novelShortOverviews: isNativeLanguageOnlyReimport
            ? coreEntry.payload.novelShortOverviews
            : {
                ...coreEntry.payload.novelShortOverviews,
                ...(plan.shortOverview ? { [plan.novelId]: plan.shortOverview } : {}),
              },
        };
        await writeCatalogBundleToS3("core", nextCore, effectiveCatalogDeps);
      });
    } catch (coreCatalogErr: any) {
      ctx.appendPlanLog(
        plan,
        `Core catalog page-count update warning (non-fatal): ${coreCatalogErr?.message || coreCatalogErr}`,
      );
    }

    // 4c. Dedicated Reimport Harness Finalization: update S3 themes catalog bundle
    // (preserving bespoke S3 thematic plates & curated scores) and selectively clean ONLY stale assets.
    // Skipped completely in nativeLanguageOnly mode so existing backgrounds, audio & assignments remain untouched.
    if (plan.isReimport && !isNativeLanguageOnlyReimport) {
      try {
        // Preserve every existing bespoke S3 thematic plate; map only brand-new scene keys to coverImage
        const themesEntry = await loadCatalogBundleFromS3("themes", effectiveCatalogDeps, true);
        const existingThemeMap = themesEntry.payload.novelThemes[plan.novelId] || {};
        const themePatch: Record<string, string> = {};
        const fallbackCover = coverImage || `/images/covers/${plan.novelId}.jpg`;
        for (const bgKey of themeBackgroundKeys) {
          if (!existingThemeMap[bgKey]) {
            themePatch[bgKey] = fallbackCover;
          }
        }
        if (!existingThemeMap.default) {
          themePatch.default = fallbackCover;
        }
        if (Object.keys(themePatch).length > 0) {
          await updateThematicBackgroundsInS3Catalog(
            plan.novelId,
            themePatch,
            effectiveCatalogDeps,
          );
        }
        ctx.appendPlanLog(
          plan,
          `Updated S3 core & thematic catalog bundles (preserved existing bespoke plates; added ${Object.keys(themePatch).length} new fallback key(s)).`,
        );
      } catch (catErr: any) {
        await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "CATALOG_BUNDLE_SYNC_WARNING",
          message: `S3 catalog bundle sync warning: ${catErr?.message || "non-fatal"}`,
          params: { novelId: plan.novelId, isReimport: true },
          stepInput: { novelId: plan.novelId, title: plan.title, themeBackgroundKeys },
        });
      }

      try {
        const reimportOpts = normalizeReimportPreservationOptions(plan.reimportOptions);
        const cleanRes = await cleanStaleReimportAssets({
          s3Client,
          bucket,
          novelId: plan.novelId,
          cleanAudio: reimportOpts.cleanStaleAudio,
          cleanSceneBackgrounds: reimportOpts.cleanStaleSceneBackgrounds,
        });
        deps.invalidateNovelAssetsBundleCache?.(plan.novelId);
        ctx.appendPlanLog(
          plan,
          `Selective reimport cleanup: removed ${cleanRes.deletedAudioCount} stale audio & ${cleanRes.deletedSceneBackgroundCount} stale scene bg file(s); preserved cover, bespoke thematic plates, sprites & ${cleanRes.preservedVoiceAssignmentCount} voice assignment(s).`,
        );
      } catch (cleanErr: any) {
        await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "REIMPORT_CLEANUP_WARNING",
          message: `Selective reimport cleanup warning: ${cleanErr?.message || "non-fatal"}`,
          params: { novelId: plan.novelId },
          stepInput: { novelId: plan.novelId, reimportOptions: plan.reimportOptions || null },
        });
      }
    }

    // 4d. Promote Staged Character Portrait Sprites from S3 Scratch -> Production S3 + assignments.json
    // Runs after selective reimport cleanup so newly merged `sprites` bindings are always preserved.
    const S3_SPRITE_PROMOTE_BATCH = 8;
    let spritesGenerated = 0;
    const spritesPreserved = (plan.skippedExistingSpriteIds || []).length;
    const stagedSpriteIds = Array.from(new Set(plan.generatedSpriteIds || [])).filter((id) =>
      SAFE_CHAR_ID_RE.test(id),
    );
    if (stagedSpriteIds.length > 0) {
      const promotedSpriteUrls: Record<string, string> = {};
      for (let start = 0; start < stagedSpriteIds.length; start += S3_SPRITE_PROMOTE_BATCH) {
        const batch = stagedSpriteIds.slice(start, start + S3_SPRITE_PROMOTE_BATCH);
        const batchResults = await Promise.all(
          batch.map(async (charId) => {
            try {
              const [jpgBuf, metaBuf] = await Promise.all([
                readS3BufferObject(s3Client, bucket, scratchKey(jobId, `sprites/${charId}.jpg`)),
                readS3BufferObject(s3Client, bucket, scratchKey(jobId, `sprites/${charId}.json`)),
              ]);
              if (!jpgBuf) return { charId, promoted: false as const };

              const destJpgKey = `novels/${plan.novelId}/sprites/${charId}.jpg`;
              const destMetaKey = `novels/${plan.novelId}/sprites/${charId}.json`;
              const uploadedKeys: string[] = [destJpgKey];
              let bytesUploaded = jpgBuf.length;
              let putCount = 1;

              const putPromises: Promise<unknown>[] = [
                s3Client.send(
                  new PutObjectCommand({
                    Bucket: bucket,
                    Key: destJpgKey,
                    Body: jpgBuf,
                    ContentType: "image/jpeg",
                    CacheControl: "public, max-age=2592000",
                  }),
                ),
              ];
              if (metaBuf) {
                uploadedKeys.push(destMetaKey);
                bytesUploaded += metaBuf.length;
                putCount += 1;
                putPromises.push(
                  s3Client.send(
                    new PutObjectCommand({
                      Bucket: bucket,
                      Key: destMetaKey,
                      Body: metaBuf,
                      ContentType: "application/json",
                      CacheControl: "no-cache",
                    }),
                  ),
                );
              }
              await Promise.all(putPromises);

              return {
                charId,
                promoted: true as const,
                destJpgKey,
                uploadedKeys,
                putCount,
                bytesUploaded,
              };
            } catch (spritePromErr: any) {
              return {
                charId,
                promoted: false as const,
                errorMessage: spritePromErr?.message || "S3 error",
              };
            }
          }),
        );

        for (const resItem of batchResults) {
          if (resItem.promoted) {
            s3Keys.push(...resItem.uploadedKeys);
            plan.actualUsage.s3PutCount += resItem.putCount;
            plan.actualUsage.s3BytesUploaded += resItem.bytesUploaded;
            promotedSpriteUrls[resItem.charId] =
              `/api/s3/get?key=${encodeURIComponent(resItem.destJpgKey)}`;
            spritesGenerated += 1;
          } else if ("errorMessage" in resItem && resItem.errorMessage) {
            await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
              kind: "publish_warning",
              stage: "publishing",
              severity: "warning",
              code: "SPRITE_PROMOTE_WARNING",
              message: `Sprite promote warning for "${resItem.charId}": ${resItem.errorMessage}`,
              params: { novelId: plan.novelId, characterId: resItem.charId },
              stepInput: {
                novelId: plan.novelId,
                charId: resItem.charId,
                scratchKey: scratchKey(jobId, `sprites/${resItem.charId}.jpg`),
              },
            });
          }
        }
      }

      if (spritesGenerated > 0) {
        const assignmentKey = `novels/${plan.novelId}/assignments.json`;
        try {
          const existingAssignments =
            (await readS3JsonObject<Record<string, any>>(
              s3Client,
              bucket,
              assignmentKey,
            ).catch(() => null)) || {};
          const mergedAssignments = buildMergedSpriteAssignments(
            existingAssignments,
            plan.novelId,
            promotedSpriteUrls,
          );
          const assignmentsBuf = Buffer.from(
            JSON.stringify(mergedAssignments, null, 2),
            "utf8",
          );
          await s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: assignmentKey,
              Body: assignmentsBuf,
              ContentType: "application/json",
              CacheControl: "no-cache",
            }),
          );
          s3Keys.push(assignmentKey);
          plan.actualUsage.s3PutCount += 1;
          plan.actualUsage.s3BytesUploaded += assignmentsBuf.length;
          plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
          deps.invalidateNovelAssetsBundleCache?.(plan.novelId);
          ctx.appendPlanLog(
            plan,
            `Promoted ${spritesGenerated} character portrait sprite(s) to S3 & merged bindings into ${assignmentKey}${spritesPreserved > 0 ? ` (${spritesPreserved} existing sprite(s) preserved)` : ""}.`,
          );
        } catch (assignErr: any) {
          await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
            kind: "publish_warning",
            stage: "publishing",
            severity: "warning",
            code: "SPRITE_ASSIGNMENTS_WARNING",
            message: `Sprite assignments.json update warning: ${assignErr?.message || "S3 error"}`,
            params: { novelId: plan.novelId, spritesGenerated },
            stepInput: {
              novelId: plan.novelId,
              assignmentKey,
              promotedSpriteIds: Object.keys(promotedSpriteUrls),
            },
          });
        }
      }
    }

    // 5. Cloud SQL Unified Search & Optional Semantic Embeddings
    let searchIndexed = false;
    let embeddingsGenerated = 0;
    if (plan.options.indexForSearch && isSqlConfigured()) {
      try {
        await warmLibrarySearchPool();
        ctx.appendPlanLog(
          plan,
          `Warmed up search database connection before indexing "${plan.novelId}".`,
        );
        const searchChapters: SearchIndexChapterInput[] = unabridgedChapters.map((ch) => ({
          id: ch.id,
          title: ch.title,
          scenes: ch.scenes.map((sc) => ({
            id: sc.id,
            title: sc.title,
            background: sc.background,
            backgroundDescription: sc.backgroundDescription,
            precedence: sc.precedence,
            dialogue: sc.dialogue.map((line) => ({
              speaker: line.characterId || "narrator",
              text: line.text,
              modernText: line.modernText,
            })),
          })),
        }));

        const idxRes = await indexBookIntoSearchDb({
          novelId: plan.novelId,
          version: "unabridged",
          title: plan.title,
          author: plan.author,
          year: plan.year || "Classic",
          hideChapterNumbering: true,
          sourceKey: `s3:novel-data/${plan.novelId}/unabridged.json.gz`,
          chapters: searchChapters,
          characters,
        });
        await indexBookCharactersIntoSearchDb(plan.novelId, characters);
        try {
          const vocabRes = await refreshSearchVocabularyForNovel(plan.novelId);
          ctx.appendPlanLog(
            plan,
            `Merged ${vocabRes.wordsMerged} spelling vocabulary terms for "${plan.novelId}".`,
          );
        } catch (vocabErr: any) {
          await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
            kind: "publish_warning",
            stage: "publishing",
            severity: "warning",
            code: "VOCAB_REFRESH_WARNING",
            message: `Vocabulary refresh skipped: ${vocabErr?.message || "non-fatal"}`,
            params: { novelId: plan.novelId },
            stepInput: { novelId: plan.novelId },
          });
        }
        searchIndexed = true;
        ctx.appendPlanLog(
          plan,
          `Indexed ${idxRes.passageCount} passages & ${Object.keys(characters).length} characters into unified search.`,
        );

        if (plan.options.generateEmbeddings) {
          const embedSnap = await runPassageEmbeddingBackfill({
            novelIds: [plan.novelId],
            batchSize: 100,
            concurrency: 4,
            deferHnswIndex: false,
          });
          embeddingsGenerated = embedSnap.passagesEmbedded || 0;
          plan.actualUsage.embeddingTokens += Math.ceil(effectiveWordCount * 1.35);
          plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
          ctx.appendPlanLog(
            plan,
            `Generated semantic embeddings for ${embeddingsGenerated} passages.`,
          );

          try {
            await generateTwoPartBookEmbeddings({
              novelIds: [plan.novelId],
              force: true,
              metadataOverrides: {
                [plan.novelId]: {
                  title: plan.title,
                  author: plan.author,
                  year: plan.year || "Classic",
                  genre: plan.genre,
                  mood: plan.mood,
                  description: plan.description,
                },
              },
            });
            ctx.appendPlanLog(
              plan,
              `Generated two-part book embeddings (passage centroid + profile vector) for related-book recommendations.`,
            );
          } catch (bookEmbErr: any) {
            if (isImportQuotaHaltError(bookEmbErr) || isCreditOrQuotaError(bookEmbErr)) {
              tripImportQuotaHalt({
                provider: "Gemini",
                err: bookEmbErr,
                jobId: plan.jobId,
                novelId: plan.novelId,
                title: plan.title,
              });
            }
            await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
              kind: "publish_warning",
              stage: "publishing",
              severity: "warning",
              code: "BOOK_EMBEDDING_WARNING",
              message: `Book-level recommendation embedding warning: ${bookEmbErr?.message || "non-fatal"}`,
              params: { novelId: plan.novelId },
              stepInput: { novelId: plan.novelId, title: plan.title, author: plan.author },
            });
          }
        }
      } catch (idxErr: any) {
        if (isImportQuotaHaltError(idxErr) || isCreditOrQuotaError(idxErr)) {
          tripImportQuotaHalt({
            provider: "Gemini",
            err: idxErr,
            jobId: plan.jobId,
            novelId: plan.novelId,
            title: plan.title,
          });
        }
        await ctx.recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "SEARCH_INDEXING_WARNING",
          message: `Search indexing warning: ${idxErr?.message || "Failed"} (book still published live on S3).`,
          params: {
            novelId: plan.novelId,
            generateEmbeddings: plan.options.generateEmbeddings,
          },
          stepInput: {
            novelId: plan.novelId,
            title: plan.title,
            chapterCount: unabridgedChapters.length,
            characterCount: Object.keys(characters).length,
          },
        });
      }
    }

    // 6. Keep S3 Scratch Workspace & Logs for Post-Import Debugging, mark Reimport done,
    // and persist completed plan.json, status.json, logs.txt, and archived status record
    await markReimportCompletedInS3(deps, plan.novelId, {
      queueItemId: plan.queueItemId,
      title: plan.title,
    });
    if (!plan.isReimport) {
      await markImportQueueMatchingBookImportedInNeon({
        queueItemId: plan.queueItemId,
        novelId: plan.novelId,
        title: plan.title,
        author: plan.author,
      }).catch(() => {});
    }
    await resolveJobErrorsInS3(
      { getS3Client: () => s3Client, getS3Bucket: () => bucket },
      jobId,
      ["stage_error"],
    );

    plan.status = "completed";
    plan.stage = "completed";
    plan.stageLabel = plan.isReimport
      ? "Cleaned old data & published fresh reimport live on S3 (scratch & logs preserved)"
      : "Published live on S3 & pre-warmed in LRU cache (scratch & logs preserved)";
    plan.progressPercent = 100;
    plan.updatedAt = Date.now();
    plan.finishedAt = plan.updatedAt;
    plan.error = null;
    ctx.recordStageTransition(plan, "publishing", "completed");
    ctx.appendPlanLog(
      plan,
      `Publish complete! Preserved S3 scratch workspace (${SCRATCH_PREFIX}/${jobId}/) and full logs for debugging.`,
    );

    await ctx.saveScratchPlan(s3Client, bucket, plan).catch(() => {});
    await s3Client
      .send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: scratchKey(jobId, "logs.txt"),
          Body: Buffer.from(plan.logs.join("\n") + "\n", "utf8"),
          ContentType: "text/plain; charset=utf-8",
          CacheControl: "no-cache",
        }),
      )
      .catch(() => {});

    const planErrors = Array.isArray(plan.errors) ? plan.errors : [];
    const openErrors = planErrors.filter((e) => e.status === "open" && e.severity === "error");
    const openValidationErrors = openErrors.filter((e) => e.kind === "validation");

    const finalSnapshot: ImportJobSnapshot = {
      jobId: plan.jobId,
      novelId: plan.novelId,
      ...(plan.isReimport ? { isReimport: true } : {}),
      ...(plan.queueItemId ? { queueItemId: plan.queueItemId } : {}),
      title: plan.title,
      author: plan.author,
      status: "completed",
      stage: "completed",
      lastResumableStage: plan.lastResumableStage || "publishing",
      stageLabel: plan.stageLabel,
      progressPercent: 100,
      resumeCount: plan.resumeCount || 0,
      completedChapters: unabridgedChapters.length,
      abridgedCompletedChapters: abridgedChapters.length,
      totalChapters: unabridgedChapters.length,
      startedAt: plan.startedAt,
      updatedAt: plan.updatedAt,
      finishedAt: plan.finishedAt,
      hasScratchCheckpoint: true,
      statusRecordS3Key: scratchKey(plan.jobId, "status.json"),
      options: plan.options,
      estimate: plan.estimate,
      actualUsage: plan.actualUsage,
      actualCostUsd: plan.actualCostUsd,
      logs: plan.logs,
      error: null,
      errors: planErrors.slice(0, 80),
      errorCount: openErrors.length,
      validationErrorCount: openValidationErrors.length,
      stageHistory: plan.stageHistory || {},
      validationReport: plan.validationReport || null,
      reviewDraft: null,
      result: {
        record: catalogRecord,
        s3Keys,
        coverGenerated,
        spritesGenerated,
        spritesPreserved,
        voicesAssigned,
        ...(originalLanguageVoicesAssigned > 0 ? { originalLanguageVoicesAssigned } : {}),
        voiceRegistrySynced,
        searchIndexed,
        embeddingsGenerated,
      },
    };

    ctx.recentCompletedJobs.set(jobId, finalSnapshot);
    if (ctx.recentCompletedJobs.size > 15) {
      const oldest = ctx.recentCompletedJobs.keys().next().value;
      if (oldest && oldest !== jobId) ctx.recentCompletedJobs.delete(oldest);
    }

    // Sweep any leftover duplicate non-completed scratch workspaces for this same book
    void (async () => {
      try {
        const existingPlans = await ctx.listScratchPlansFromS3(s3Client, bucket, 500);
        for (const other of existingPlans) {
          if (other.jobId === jobId || other.status === "completed") continue;
          if (
            doesScratchPlanMatchBook(other, {
              novelId: plan.novelId,
              title: plan.title,
              author: plan.author,
            }) &&
            !ctx.isScratchPlanActivelyRunning(other)
          ) {
            await ctx.invalidateScratchAndArchivedJob(s3Client, bucket, other.jobId, {
              reason: "superseded_by_published_job",
              supersededByJobId: jobId,
              existingPlan: other,
            });
          }
        }
      } catch {
        // Best-effort cleanup
      }
    })();

    return finalSnapshot;
  } finally {
    if (
      acquiredPublishBookLock &&
      publishBookLockKey &&
      ctx.activeBookStepLocks.get(publishBookLockKey) === jobId
    ) {
      ctx.activeBookStepLocks.delete(publishBookLockKey);
    }
  }
}
