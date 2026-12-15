/**
 * Dedicated Asset-Preserving Reimport Harness (`reimport-book` workflow).
 *
 * Kept intentionally separate from the New Book Import Harness (`server/importHarness.ts`)
 * while sharing core validators, ElevenLabs voice matching, and S3 catalog helpers:
 *
 *  1. `captureReimportSnapshot()` — audits an existing book in S3 before any destructive
 *     action: cover/thumbnail presence, bespoke S3 thematic background plates & keys,
 *     character sprites (`novels/<id>/sprites/<charId>.jpg`), existing characters & valid
 *     ElevenLabs voice assignments, curated metadata/premise/scores, and stale asset counts.
 *  2. `parseSourceWithAdaptiveValidation()` — spec-driven API source-structure parser:
 *     evaluates the heuristic split, and if needed calls `gemini-4-hydrogen` to emit a
 *     deterministic line-indexed chapter/body spec, slices the original text verbatim,
 *     validates word retention / empty chapters / mega-chapters / boilerplate, and retries
 *     up to `MAX_SOURCE_PARSE_ROUNDS` (2) times with targeted failure feedback.
 *  3. `cleanStaleReimportAssets()` — selectively purges ONLY stale cached TTS audio and
 *     stale scene/page background overrides while strictly preserving covers, thumbnails,
 *     bespoke S3 thematic fallback plates, character sprites, and voice assignments.
 */
import zlib from "zlib";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Character, NovelMetadata } from "../src/types.ts";
import type { NovelPageCountInfo } from "../src/data/novelPageCounts.ts";
import {
  loadCatalogBundleFromS3,
  type CatalogStoreDeps,
} from "./catalogStore.ts";
import { withApiCostContext } from "./apiCostTracker.ts";
import {
  AUDITED_GENRES_SET,
  MAX_SPRITES_PER_BOOK,
  PUBLIC_DOMAIN_SOURCE_PRIORITY,
  SHARED_HARNESS_STAGE_ORDER,
  SPRITE_BATCH_SIZE,
  VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  VOICE_REGISTRY_S3_KEY,
  buildCharacterSpritePrompt,
  buildRuntimeErrorQueueEntry,
  buildValidationErrorQueueEntries,
  checkLiveImportPrereqs,
  computeAdaptationLengthPlan,
  computeCharacterSpeakingCounts,
  critiqueCoverWithVision,
  formatErrorParamsCompact,
  formatStepInputCompact,
  generateCharacterSpriteWithGemini,
  isAdaptedBookMetadata,
  isStandardEbooksUrl,
  lookupOriginalPageLengthWithGrounding,
  lookupOriginalPageLengthsBatchWithGrounding,
  matchAndAuditElevenLabsVoices,
  matchAndAuditOriginalLanguageVoices,
  normalizeOriginalPageLength,
  optimizeCoverWithImageMagick,
  optimizeSpriteWithImageMagick,
  resolveNextHarnessStage,
  sanitizeStepInputForLog,
  selectSpriteTargetCharacterIds,
  resolveChaptersNeedingRevalidation,
  syncVoiceAssignmentsToS3Registry,
  validateBookDraft,
  validateBookDraftModular,
  type AdaptationLengthPlan,
  type HarnessPipelineStage,
  type ImportErrorKind,
  type ImportErrorParams,
  type ImportErrorQueueEntry,
  type ImportErrorQueueState,
  type ImportErrorQueueStatus,
  type ImportJobStatusRecord,
  type ImportStageRecord,
  type ImportValidationCache,
  type ImportValidationReport,
  type OriginalPageLengthLookupResult,
  type OriginalPageLengthSource,
  type PublicDomainSourceArchive,
  type ValidationIssue,
} from "./importHarness.ts";

/**
 * Re-export the shared core harness primitives from `server/importHarness.ts`.
 * Any correction, validator update, stage addition (such as character sprite generation),
 * source-priority update (Standard Ebooks EPUB first), cover QA fix, or voice-matching
 * improvement made to the Import Harness is automatically inherited by the Reimport Harness
 * through this single shared source of truth.
 */
export {
  AUDITED_GENRES_SET,
  MAX_SPRITES_PER_BOOK,
  PUBLIC_DOMAIN_SOURCE_PRIORITY,
  SHARED_HARNESS_STAGE_ORDER,
  SPRITE_BATCH_SIZE,
  VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  VOICE_REGISTRY_S3_KEY,
  buildCharacterSpritePrompt,
  buildRuntimeErrorQueueEntry,
  buildValidationErrorQueueEntries,
  checkLiveImportPrereqs,
  computeAdaptationLengthPlan,
  computeCharacterSpeakingCounts,
  critiqueCoverWithVision,
  formatErrorParamsCompact,
  formatStepInputCompact,
  generateCharacterSpriteWithGemini,
  isAdaptedBookMetadata,
  isStandardEbooksUrl,
  lookupOriginalPageLengthWithGrounding,
  lookupOriginalPageLengthsBatchWithGrounding,
  matchAndAuditElevenLabsVoices,
  matchAndAuditOriginalLanguageVoices,
  normalizeOriginalPageLength,
  optimizeCoverWithImageMagick,
  optimizeSpriteWithImageMagick,
  resolveNextHarnessStage,
  sanitizeStepInputForLog,
  selectSpriteTargetCharacterIds,
  resolveChaptersNeedingRevalidation,
  syncVoiceAssignmentsToS3Registry,
  validateBookDraft,
  validateBookDraftModular,
  type HarnessPipelineStage,
  type ImportErrorKind,
  type ImportErrorParams,
  type ImportErrorQueueEntry,
  type ImportErrorQueueState,
  type ImportErrorQueueStatus,
  type ImportJobStatusRecord,
  type ImportStageRecord,
  type ImportValidationCache,
  type ImportValidationReport,
  type PublicDomainSourceArchive,
  type ValidationIssue,
};

/** Hard cap on automatic source-structure reparse retries when source validation fails. */
export const MAX_SOURCE_PARSE_ROUNDS = 2;

export interface ReimportPreservationOptions {
  preserveCover: boolean;
  preserveThematicBackgrounds: boolean;
  preserveSpritesAndCharacterIds: boolean;
  preserveVoices: boolean;
  preserveMetadata: boolean;
  cleanStaleAudio: boolean;
  cleanStaleSceneBackgrounds: boolean;
  useAdaptiveSourceParser: boolean;
  /**
   * When true, skips all English source analysis and book reworking. Loads the existing
   * published chapters, characters, and metadata directly from S3, attaches verbatim
   * original-language text (and optional native-language voices), and preserves every
   * other part of the book untouched.
   */
  nativeLanguageOnly?: boolean;
}

export const DEFAULT_REIMPORT_PRESERVATION_OPTIONS: ReimportPreservationOptions = {
  preserveCover: true,
  preserveThematicBackgrounds: true,
  preserveSpritesAndCharacterIds: true,
  preserveVoices: true,
  preserveMetadata: true,
  cleanStaleAudio: true,
  cleanStaleSceneBackgrounds: true,
  useAdaptiveSourceParser: true,
  nativeLanguageOnly: false,
};

export function normalizeReimportPreservationOptions(
  raw?: Partial<ReimportPreservationOptions> | null,
): ReimportPreservationOptions {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS };
  }
  const nativeLanguageOnly = Boolean(raw.nativeLanguageOnly);
  if (nativeLanguageOnly) {
    return {
      preserveCover: true,
      preserveThematicBackgrounds: true,
      preserveSpritesAndCharacterIds: true,
      preserveVoices: true,
      preserveMetadata: true,
      cleanStaleAudio: false,
      cleanStaleSceneBackgrounds: false,
      useAdaptiveSourceParser: false,
      nativeLanguageOnly: true,
    };
  }
  return {
    preserveCover: raw.preserveCover !== false,
    preserveThematicBackgrounds: raw.preserveThematicBackgrounds !== false,
    preserveSpritesAndCharacterIds: raw.preserveSpritesAndCharacterIds !== false,
    preserveVoices: raw.preserveVoices !== false,
    preserveMetadata: raw.preserveMetadata !== false,
    cleanStaleAudio: raw.cleanStaleAudio !== false,
    cleanStaleSceneBackgrounds: raw.cleanStaleSceneBackgrounds !== false,
    useAdaptiveSourceParser: raw.useAdaptiveSourceParser !== false,
    nativeLanguageOnly: false,
  };
}

export interface ReimportSnapshot {
  capturedAt: string;
  novelId: string;
  existsInCatalog: boolean;
  metadata: NovelMetadata | null;
  shortOverview: string | null;
  greatestBooksScore: number | null;
  greatestAuthorScore: number | null;
  pageCounts: NovelPageCountInfo | null;
  metadataAudit: {
    invalidGenres: string[];
    hasStylePrompt: boolean;
    hasHideChapterNumbering: boolean;
    hasShortOverview: boolean;
    hasWikidataId: boolean;
    hasOpenLibraryWorkId: boolean;
    hasWikipediaUrl: boolean;
    hasTranslatedBy: boolean;
    hasOriginalPageLength: boolean;
    hasOriginalLanguageText: boolean;
    originalLanguage?: string | null;
    originalLanguageCode?: string | null;
    originalLanguageSourceUrl?: string | null;
    canPreserveDirectly: boolean;
  };
  cover: {
    exists: boolean;
    key: string | null;
    bytes: number;
    thumbnailExists: boolean;
    thumbnailBytes: number;
  };
  themes: {
    themeMap: Record<string, string>;
    bespokeThemeKeys: string[];
    coverFallbackThemeKeys: string[];
    s3FallbackPlateCount: number;
  };
  characters: Record<string, Character>;
  characterAudit: {
    totalCharacters: number;
    principalCharacterIds: string[];
    validVoiceCharacterIds: string[];
    invalidOrMissingVoiceIds: string[];
    originalLanguageVoiceCount?: number;
    sparseProfileIds: string[];
    spriteCharacterIds: string[];
    principalSpriteCharacterIds: string[];
    orphanSpriteIds: string[];
  };
  staleAssets: {
    sceneBackgroundCount: number;
    audioCount: number;
    assignmentFiles: string[];
  };
}

export interface AdaptiveSplitChapter {
  index: number;
  title: string;
  text: string;
  wordCount: number;
  charCount: number;
}

export interface SourceSplitValidationReport {
  passed: boolean;
  score: number;
  errors: string[];
  warnings: string[];
  stats: {
    inputWords: number;
    retainedWords: number;
    retentionRatio: number;
    chapterCount: number;
    emptyOrStubChapters: number;
    maxChapterShare: number;
    usedSyntheticChunking: boolean;
  };
}

export interface AdaptiveSourceParseResult {
  chapters: AdaptiveSplitChapter[];
  cleanedBodyText: string;
  method: "heuristic" | "adaptive_llm";
  roundsUsed: number;
  maxRounds: number;
  validation: SourceSplitValidationReport;
  parsingNotes: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

const LEGACY_VOICE_PLACEHOLDERS = new Set([
  "alloy",
  "echo",
  "onyx",
  "nova",
  "shimmer",
  "fable",
  "pro",
  "puck",
  "charon",
  "kore",
  "fenrir",
  "zephyr",
  "algieba",
  "algenib",
  "dipper",
]);

export function isValidElevenLabsVoiceId(voiceId: unknown): boolean {
  if (typeof voiceId !== "string") return false;
  const trimmed = voiceId.trim();
  if (trimmed.length < 15) return false;
  if (LEGACY_VOICE_PLACEHOLDERS.has(trimmed.toLowerCase())) return false;
  return /^[a-zA-Z0-9_-]{15,}$/.test(trimmed);
}

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

async function headS3Object(
  s3Client: S3Client,
  bucket: string,
  key: string,
): Promise<{ exists: boolean; bytes: number }> {
  try {
    const res = await s3Client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { exists: true, bytes: Number(res.ContentLength || 0) };
  } catch {
    return { exists: false, bytes: 0 };
  }
}

async function listS3Keys(
  s3Client: S3Client,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const res = await s3Client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
    );
    for (const item of res.Contents || []) {
      if (item.Key) keys.push(item.Key);
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function readS3GzipOrPlainJson<T>(
  s3Client: S3Client,
  bucket: string,
  key: string,
): Promise<T | null> {
  try {
    const res = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of res.Body as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks);
    const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
    const text = (isGzip ? zlib.gunzipSync(raw) : raw).toString("utf8");
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Captures a complete, read-only preservation snapshot of an existing book from S3
 * before starting a reimport job.
 */
export async function captureReimportSnapshot(params: {
  novelId: string;
  s3Client: S3Client;
  bucket: string;
  catalogDeps?: CatalogStoreDeps;
}): Promise<ReimportSnapshot> {
  const { novelId, s3Client, bucket, catalogDeps } = params;
  const effectiveCatalogDeps: CatalogStoreDeps = catalogDeps || {
    getS3Client: () => s3Client,
    getS3Bucket: () => bucket,
  };

  const [
    coreResult,
    themesResult,
    existingCharsGz,
    coverJpgHead,
    thumbHead,
    fallbackPlateKeys,
    novelPrefixKeys,
  ] = await Promise.all([
    loadCatalogBundleFromS3("core", effectiveCatalogDeps, false).catch(() => null),
    loadCatalogBundleFromS3("themes", effectiveCatalogDeps, false).catch(() => null),
    readS3GzipOrPlainJson<Record<string, Character>>(
      s3Client,
      bucket,
      `novel-data/${novelId}/characters.json.gz`,
    ),
    headS3Object(s3Client, bucket, `covers/${novelId}.jpg`),
    headS3Object(s3Client, bucket, `covers/thumbs/${novelId}.jpg`),
    listS3Keys(s3Client, bucket, `backgrounds/fallbacks/${novelId}/`).catch(() => []),
    listS3Keys(s3Client, bucket, `novels/${novelId}/`).catch(() => []),
  ]);

  const corePayload = coreResult?.payload || null;
  const themesPayload = themesResult?.payload || null;

  const metadata =
    corePayload?.novelsMetadata?.find((n) => n.id === novelId) || null;
  const shortOverview = corePayload?.novelShortOverviews?.[novelId] || null;
  const pageCounts = corePayload?.novelPageCounts?.[novelId] || null;
  const greatestBooksScore =
    typeof corePayload?.greatestBooksScores?.[novelId] === "number"
      ? corePayload.greatestBooksScores[novelId]
      : null;
  const authorKey = metadata?.author?.trim().toLowerCase() || "";
  const greatestAuthorScore =
    authorKey && typeof corePayload?.greatestAuthorsScores?.[authorKey] === "number"
      ? corePayload.greatestAuthorsScores[authorKey]
      : null;

  const metadataGenres = metadata
    ? Array.isArray(metadata.genre)
      ? metadata.genre
      : metadata.genre
        ? [metadata.genre]
        : []
    : [];
  const invalidGenres = metadataGenres.filter((g) => !AUDITED_GENRES_SET.has(g));
  const validGenres = metadataGenres.filter((g) => AUDITED_GENRES_SET.has(g));

  const canPreserveDirectly = Boolean(
    metadata &&
      metadata.title &&
      metadata.author &&
      metadata.description &&
      metadata.stylePrompt &&
      validGenres.length > 0 &&
      invalidGenres.length === 0,
  );

  // Thematic background audit
  const themeMap: Record<string, string> = themesPayload?.novelThemes?.[novelId]
    ? { ...themesPayload.novelThemes[novelId] }
    : {};
  const s3PlateFiles = fallbackPlateKeys.filter((k) =>
    /\.(?:jpg|jpeg)$/i.test(k),
  );
  const bespokeThemeKeys: string[] = [];
  const coverFallbackThemeKeys: string[] = [];
  const encodedNovel = encodeURIComponent(novelId);
  for (const [key, url] of Object.entries(themeMap)) {
    if (key === "default") continue;
    if (
      typeof url === "string" &&
      (url.includes(`backgrounds%2Ffallbacks%2F${encodedNovel}`) ||
        url.includes(`backgrounds/fallbacks/${novelId}/`))
    ) {
      bespokeThemeKeys.push(key);
    } else {
      coverFallbackThemeKeys.push(key);
    }
  }
  // Also discover any S3 plates under backgrounds/fallbacks/<novelId>/ that might not yet be wired in themeMap
  for (const plateKey of s3PlateFiles) {
    const match = plateKey.match(/^backgrounds\/fallbacks\/[^/]+\/([^/]+)\.(?:jpg|jpeg)$/i);
    if (match) {
      const k = match[1];
      if (k && k !== "default" && !bespokeThemeKeys.includes(k)) {
        bespokeThemeKeys.push(k);
        themeMap[k] = `/api/s3/get?key=${encodeURIComponent(plateKey)}`;
      }
    }
  }

  // Categorize novels/<novelId>/* assets
  const spriteCharIds = new Set<string>();
  let sceneBackgroundCount = 0;
  let audioCount = 0;
  const assignmentFiles: string[] = [];
  for (const key of novelPrefixKeys) {
    if (key.includes("/sprites/")) {
      const m = key.match(/\/sprites\/([^/]+)\.jpg$/i);
      if (m) spriteCharIds.add(m[1]);
    } else if (key.includes("/backgrounds/")) {
      sceneBackgroundCount += 1;
    } else if (key.includes("/audio/")) {
      audioCount += 1;
    } else if (key.endsWith("/assignments.json")) {
      assignmentFiles.push(key);
    }
  }

  // Audit characters & voices
  const characters: Record<string, Character> =
    existingCharsGz && typeof existingCharsGz === "object" && !Array.isArray(existingCharsGz)
      ? existingCharsGz
      : {};
  const validVoiceCharacterIds: string[] = [];
  const invalidOrMissingVoiceIds: string[] = [];
  const sparseProfileIds: string[] = [];
  let originalLanguageVoiceCount = 0;
  const snapOrigLangCode = metadata?.originalLanguageCode?.trim().toLowerCase() || "";
  for (const [cid, c] of Object.entries(characters)) {
    if (isValidElevenLabsVoiceId(c?.voiceId) && c?.voiceProvider === "ElevenLabs") {
      validVoiceCharacterIds.push(cid);
    } else {
      invalidOrMissingVoiceIds.push(cid);
    }
    if (
      snapOrigLangCode &&
      c?.voicesByLanguage?.[snapOrigLangCode]?.voiceId &&
      isValidElevenLabsVoiceId(c.voicesByLanguage[snapOrigLangCode].voiceId)
    ) {
      originalLanguageVoiceCount += 1;
    }
    if (
      cid !== "narrator" &&
      (!c?.personality || !c?.relationships || !c?.significance || !c?.visualDescription)
    ) {
      sparseProfileIds.push(cid);
    }
  }
  const principalCharacterIds = Object.entries(characters)
    .filter(([cid, c]) => cid !== "narrator" && Boolean(c?.isMain))
    .map(([cid]) => cid);
  const principalSet = new Set(principalCharacterIds);
  const principalSpriteCharacterIds = Array.from(spriteCharIds).filter((cid) =>
    principalSet.has(cid),
  );
  const orphanSpriteIds = Array.from(spriteCharIds).filter((cid) => !characters[cid]);

  const coverExists = coverJpgHead.exists;
  const coverKey = coverJpgHead.exists ? `covers/${novelId}.jpg` : null;
  const coverBytes = coverJpgHead.bytes;

  return {
    capturedAt: new Date().toISOString(),
    novelId,
    existsInCatalog: Boolean(metadata),
    metadata,
    shortOverview,
    greatestBooksScore,
    greatestAuthorScore,
    pageCounts,
    metadataAudit: {
      invalidGenres,
      hasStylePrompt: Boolean(metadata?.stylePrompt),
      hasHideChapterNumbering: Boolean(metadata?.hideChapterNumbering),
      hasShortOverview: Boolean(shortOverview),
      hasWikidataId: Boolean(metadata?.wikidataId),
      hasOpenLibraryWorkId: Boolean(metadata?.openLibraryWorkId),
      hasWikipediaUrl: Boolean(metadata?.wikipediaUrl),
      hasTranslatedBy: Boolean(metadata?.translatedBy),
      hasOriginalPageLength:
        typeof metadata?.originalPageLength === "number" && metadata.originalPageLength > 0,
      hasOriginalLanguageText: Boolean(metadata?.hasOriginalLanguageText),
      originalLanguage: metadata?.originalLanguage || null,
      originalLanguageCode: metadata?.originalLanguageCode || null,
      originalLanguageSourceUrl: metadata?.originalLanguageSourceUrl || null,
      canPreserveDirectly,
    },
    cover: {
      exists: coverExists,
      key: coverKey,
      bytes: coverBytes,
      thumbnailExists: thumbHead.exists,
      thumbnailBytes: thumbHead.bytes,
    },
    themes: {
      themeMap,
      bespokeThemeKeys,
      coverFallbackThemeKeys,
      s3FallbackPlateCount: s3PlateFiles.length,
    },
    characters,
    characterAudit: {
      totalCharacters: Object.keys(characters).length,
      principalCharacterIds,
      validVoiceCharacterIds,
      invalidOrMissingVoiceIds,
      originalLanguageVoiceCount,
      sparseProfileIds,
      spriteCharacterIds: Array.from(spriteCharIds),
      principalSpriteCharacterIds,
      orphanSpriteIds,
    },
    staleAssets: {
      sceneBackgroundCount,
      audioCount,
      assignmentFiles,
    },
  };
}

/**
 * Deterministic source-split validation script (zero LLM tokens).
 * Checks word retention, empty/stub chapters (e.g., TOC accidentally matched as chapters),
 * mega-collapsed chapters (e.g., 85% of book dumped in one chapter), and leftover boilerplate.
 */
export function validateSourceSplit(params: {
  sourceText: string;
  chapters: AdaptiveSplitChapter[];
  usedSyntheticChunking?: boolean;
}): SourceSplitValidationReport {
  const { sourceText, chapters, usedSyntheticChunking = false } = params;
  const inputWords = countWordsSimple(sourceText);
  const retainedWords = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const retentionRatio = inputWords > 0 ? retainedWords / inputWords : 0;

  const errors: string[] = [];
  const warnings: string[] = [];

  if (chapters.length === 0) {
    errors.push("Zero chapters extracted from source text.");
  }

  let emptyOrStubChapters = 0;
  let maxChapterWords = 0;
  let leftoverBoilerplateCount = 0;

  for (const ch of chapters) {
    if (ch.wordCount > maxChapterWords) maxChapterWords = ch.wordCount;
    if (chapters.length >= 3 && ch.wordCount < 60) {
      emptyOrStubChapters += 1;
    }
    if (
      /\*\*\*\s*(?:START|END)\s+OF\s+(?:THE\s+|THIS\s+)?PROJECT\s+GUTENBERG/i.test(ch.text) ||
      /Project Gutenberg(?:-tm)?\s+License/i.test(ch.text)
    ) {
      leftoverBoilerplateCount += 1;
    }
  }

  const maxChapterShare = retainedWords > 0 ? maxChapterWords / retainedWords : 0;

  // Hard checks
  if (inputWords >= 1500 && retentionRatio < 0.78) {
    errors.push(
      `Low text retention: only ${(retentionRatio * 100).toFixed(1)}% of source words (${retainedWords.toLocaleString()}/${inputWords.toLocaleString()}) were captured across chapters.`,
    );
  } else if (inputWords >= 1500 && retentionRatio < 0.9) {
    warnings.push(
      `Moderate text trimming: ${(retentionRatio * 100).toFixed(1)}% of source words retained (verify front/back matter trim).`,
    );
  }

  if (emptyOrStubChapters >= 2 || (chapters.length >= 4 && emptyOrStubChapters / chapters.length >= 0.25)) {
    errors.push(
      `Found ${emptyOrStubChapters} empty or stub chapter(s) (<60 words), likely caused by a Table of Contents or false heading matches.`,
    );
  } else if (emptyOrStubChapters === 1) {
    warnings.push("1 very short chapter (<60 words) detected.");
  }

  if (inputWords >= 8000 && chapters.length >= 2 && maxChapterShare > 0.65) {
    errors.push(
      `Mega-collapsed chapter detected: a single chapter holds ${(maxChapterShare * 100).toFixed(1)}% of the entire book (${maxChapterWords.toLocaleString()} words).`,
    );
  } else if (inputWords >= 12000 && chapters.length === 1) {
    errors.push(
      `Entire ${inputWords.toLocaleString()}-word book collapsed into a single chapter.`,
    );
  }

  if (leftoverBoilerplateCount > 0) {
    errors.push(
      `Detected Project Gutenberg header/license boilerplate inside ${leftoverBoilerplateCount} chapter(s).`,
    );
  }

  if (usedSyntheticChunking && inputWords >= 5000) {
    warnings.push(
      "Heuristic parser fell back to synthetic 24k-character chunks because standard chapter headings were not detected.",
    );
  }

  let score = 100;
  score -= errors.length * 30;
  score -= warnings.length * 8;
  if (retentionRatio < 0.95 && inputWords >= 1500) {
    score -= Math.round((0.95 - retentionRatio) * 80);
  }
  if (usedSyntheticChunking) score -= 12;
  score = Math.max(0, Math.min(100, score));

  return {
    passed: errors.length === 0,
    score,
    errors,
    warnings,
    stats: {
      inputWords,
      retainedWords,
      retentionRatio: Number(retentionRatio.toFixed(4)),
      chapterCount: chapters.length,
      emptyOrStubChapters,
      maxChapterShare: Number(maxChapterShare.toFixed(4)),
      usedSyntheticChunking,
    },
  };
}

/**
 * Extracts a compact structural outline of raw book lines (opening lines, closing lines,
 * and candidate heading lines with 1-based line numbers) for the cheap Gemini parsing-spec call.
 */
function buildSourceStructureOutline(lines: string[]): string {
  const totalLines = lines.length;
  const headCount = Math.min(90, totalLines);
  const tailStart = Math.max(headCount, totalLines - 70);

  const formatLine = (idx0: number) =>
    `L${idx0 + 1}: ${lines[idx0].trim().slice(0, 120)}`;

  const openingLines: string[] = [];
  for (let i = 0; i < headCount; i++) {
    if (lines[i].trim()) openingLines.push(formatLine(i));
  }

  const closingLines: string[] = [];
  for (let i = tailStart; i < totalLines; i++) {
    if (lines[i].trim()) closingLines.push(formatLine(i));
  }

  const primaryCandidates: Array<{ lineIdx: number; text: string }> = [];
  const secondaryCandidates: Array<{ lineIdx: number; text: string }> = [];

  const labeledHeadingRe =
    /^(?:CHAPTER|CHAP\.?|BOOK|PART|ACT|SCENE|CANTO|LETTER|STAVE|SECTION|PROLOGUE|EPILOGUE|INTRODUCTION|PREFACE)\b/i;
  const strictStandaloneRomanRe =
    /^(?:M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))\.?$/;
  const strictStandaloneNumberRe = /^\d{1,3}\.?$/;
  const numberedTitledHeadingRe =
    /^(?:(?:M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))|\d{1,3})(?:\.|\s*[—–:-])\s+\S/;

  for (let i = 0; i < totalLines; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 95) continue;
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === totalLines - 1 || !lines[i + 1].trim();

    const isLabeledHeading = labeledHeadingRe.test(trimmed);
    const isStandaloneRoman =
      trimmed.length <= 10 &&
      strictStandaloneRomanRe.test(trimmed) &&
      prevBlank &&
      nextBlank;
    const isStandaloneNumber =
      strictStandaloneNumberRe.test(trimmed) && prevBlank && nextBlank;
    const isNumberedTitledHeading =
      prevBlank &&
      trimmed.length <= 80 &&
      numberedTitledHeadingRe.test(trimmed) &&
      !(trimmed.length > 45 && /[.?!]["'”’]?$/.test(trimmed));

    const isPrimaryHeading =
      isLabeledHeading ||
      isStandaloneRoman ||
      isStandaloneNumber ||
      isNumberedTitledHeading;

    const isAllCaps =
      trimmed.length >= 3 &&
      trimmed.length <= 75 &&
      /[A-Z]/.test(trimmed) &&
      trimmed === trimmed.toUpperCase() &&
      !/[.?!,;]$/.test(trimmed);
    const isIsolatedShortTitle =
      prevBlank &&
      nextBlank &&
      trimmed.length >= 3 &&
      trimmed.length <= 65 &&
      !/[.?!,;:"']$/.test(trimmed) &&
      !/^\[/.test(trimmed);

    if (isPrimaryHeading || (prevBlank && isAllCaps) || isIsolatedShortTitle) {
      // Peek at the next non-empty line so Gemini can distinguish TOC entries from real chapter bodies
      let nextSnippet = "";
      for (let j = i + 1; j < Math.min(totalLines, i + 5); j++) {
        const nt = lines[j].trim();
        if (nt) {
          nextSnippet = nt.slice(0, 70);
          break;
        }
      }
      const formatted = `L${i + 1}: ${trimmed}${nextSnippet ? `   [next: ${nextSnippet}]` : ""}`;
      if (isPrimaryHeading) {
        primaryCandidates.push({ lineIdx: i, text: formatted });
      } else {
        secondaryCandidates.push({ lineIdx: i, text: formatted });
      }
    }
  }

  // Always preserve primary structural headings (chapters/acts/Roman numerals) before subsampling secondary cues
  const maxCandidates = 220;
  let keptPrimary = primaryCandidates;
  if (primaryCandidates.length > maxCandidates) {
    const step = primaryCandidates.length / maxCandidates;
    keptPrimary = Array.from(
      { length: maxCandidates },
      (_, k) => primaryCandidates[Math.floor(k * step)],
    );
  }
  const remainingSlots = Math.max(0, maxCandidates - keptPrimary.length);
  let keptSecondary: Array<{ lineIdx: number; text: string }> = [];
  if (remainingSlots > 0 && secondaryCandidates.length > 0) {
    if (secondaryCandidates.length <= remainingSlots) {
      keptSecondary = secondaryCandidates;
    } else {
      const step = secondaryCandidates.length / remainingSlots;
      keptSecondary = Array.from(
        { length: remainingSlots },
        (_, k) => secondaryCandidates[Math.floor(k * step)],
      );
    }
  }

  const totalFound = primaryCandidates.length + secondaryCandidates.length;
  const selectedCandidates = [...keptPrimary, ...keptSecondary]
    .sort((a, b) => a.lineIdx - b.lineIdx)
    .map((c) => c.text);

  return [
    `TOTAL_LINES: ${totalLines}`,
    `\n--- OPENING LINES ---`,
    openingLines.slice(0, 75).join("\n"),
    `\n--- CANDIDATE HEADING LINES (${selectedCandidates.length} of ${totalFound}) ---`,
    selectedCandidates.join("\n"),
    `\n--- CLOSING LINES ---`,
    closingLines.slice(-60).join("\n"),
  ].join("\n");
}

function cleanHeadingTitle(raw: string, fallbackIdx: number): string {
  const cleaned = raw
    .replace(
      /^\s*(?:CHAPTER|CHAP\.?|BOOK|PART|ACT|CANTO|LETTER|STAVE|SECTION)\s+(?:[IVXLCDM]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty)\b[\s.:\u2014-]*/i,
      "",
    )
    .replace(/^\s*(?:[IVXLCDM]{1,7}|\d{1,3})[.)\s:\u2014-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length >= 3 && !/\d/.test(cleaned)) {
    return cleaned.slice(0, 80);
  }
  const ordinals = [
    "Opening Movement",
    "Second Movement",
    "Third Movement",
    "Fourth Movement",
    "Fifth Movement",
    "Sixth Movement",
    "Seventh Movement",
    "Eighth Movement",
    "Ninth Movement",
    "Tenth Movement",
  ];
  return ordinals[fallbackIdx] || `Narrative Movement`;
}

function sliceLinesWithSpec(
  lines: string[],
  spec: {
    bodyStartLine: number;
    bodyEndLine: number;
    chapterStartLines: Array<{ line: number; title: string }>;
  },
): { cleanedBodyText: string; chapters: AdaptiveSplitChapter[] } {
  const totalLines = lines.length;
  const startIdx = Math.max(0, Math.min(totalLines - 1, Math.floor(spec.bodyStartLine) - 1));
  const endIdx = Math.max(startIdx + 1, Math.min(totalLines, Math.floor(spec.bodyEndLine)));

  const cleanedBodyText = lines.slice(startIdx, endIdx).join("\n").trim();

  // Deduplicate & sort chapter boundaries strictly inside [startIdx, endIdx)
  const validBoundaries = (spec.chapterStartLines || [])
    .map((entry) => ({
      idx: Math.floor(Number(entry.line)) - 1,
      title: String(entry.title || "").trim(),
    }))
    .filter((entry) => Number.isFinite(entry.idx) && entry.idx >= startIdx && entry.idx < endIdx)
    .sort((a, b) => a.idx - b.idx)
    .filter((entry, pos, arr) => pos === 0 || entry.idx > arr[pos - 1].idx);

  if (validBoundaries.length === 0) {
    return {
      cleanedBodyText,
      chapters: [
        {
          index: 1,
          title: cleanHeadingTitle("", 0),
          text: cleanedBodyText,
          wordCount: countWordsSimple(cleanedBodyText),
          charCount: cleanedBodyText.length,
        },
      ],
    };
  }

  const chapters: AdaptiveSplitChapter[] = [];
  // If substantial narrative prose precedes the first detected heading inside [startIdx, firstBoundary), prepend as Prologue
  if (validBoundaries[0].idx > startIdx) {
    const preText = lines.slice(startIdx, validBoundaries[0].idx).join("\n").trim();
    if (countWordsSimple(preText) >= 120) {
      chapters.push({
        index: 1,
        title: "Opening Prologue",
        text: preText,
        wordCount: countWordsSimple(preText),
        charCount: preText.length,
      });
    }
  }

  for (let i = 0; i < validBoundaries.length; i++) {
    const bStart = validBoundaries[i].idx;
    const bEnd = i + 1 < validBoundaries.length ? validBoundaries[i + 1].idx : endIdx;
    const chunkText = lines.slice(bStart, bEnd).join("\n").trim();
    if (!chunkText) continue;
    const idx = chapters.length;
    chapters.push({
      index: idx + 1,
      title: cleanHeadingTitle(validBoundaries[i].title, idx),
      text: chunkText,
      wordCount: countWordsSimple(chunkText),
      charCount: chunkText.length,
    });
  }

  return { cleanedBodyText, chapters };
}

/**
 * Adaptive source-structure parse -> validate -> reparse loop.
 *
 * Evaluates the fast heuristic split first; if validation fails (or synthetic chunking was
 * triggered on a long book), invokes `gemini-4-hydrogen` to produce a deterministic
 * line-number parsing spec, slices the original text verbatim, validates the split, and
 * retries up to `MAX_SOURCE_PARSE_ROUNDS` (2) times with exact failure feedback.
 * Always returns the highest-scoring split so it can never degrade a clean heuristic split.
 */
export async function parseSourceWithAdaptiveValidation(params: {
  gAI: GoogleGenAI | null;
  title: string;
  author: string;
  sourceText: string;
  heuristicChapters: AdaptiveSplitChapter[];
  usedSyntheticChunking: boolean;
  reimportReason?: string | null;
  useAdaptiveSourceParser?: boolean;
}): Promise<AdaptiveSourceParseResult> {
  const {
    gAI,
    title,
    author,
    sourceText,
    heuristicChapters,
    usedSyntheticChunking,
    reimportReason,
    useAdaptiveSourceParser = true,
  } = params;

  const heuristicValidation = validateSourceSplit({
    sourceText,
    chapters: heuristicChapters,
    usedSyntheticChunking,
  });

  // If heuristic split passed cleanly WITHOUT synthetic chunking, no LLM parsing call needed!
  if (
    !useAdaptiveSourceParser ||
    !gAI ||
    (heuristicValidation.passed && !usedSyntheticChunking)
  ) {
    return {
      chapters: heuristicChapters,
      cleanedBodyText: sourceText,
      method: "heuristic",
      roundsUsed: 0,
      maxRounds: MAX_SOURCE_PARSE_ROUNDS,
      validation: heuristicValidation,
      parsingNotes: "",
    };
  }

  const lines = sourceText.split(/\r?\n/);
  const outline = buildSourceStructureOutline(lines);

  let bestChapters = heuristicChapters;
  let bestBodyText = sourceText;
  let bestValidation = heuristicValidation;
  let bestMethod: "heuristic" | "adaptive_llm" = "heuristic";
  let bestParsingNotes = "";

  let totalPromptTokens = 0;
  let totalOutputTokens = 0;
  let lastErrors: string[] = [
    ...heuristicValidation.errors,
    ...heuristicValidation.warnings,
  ];
  let roundsUsed = 0;

  // Attempt 1 (initial adaptive spec) + up to MAX_SOURCE_PARSE_ROUNDS (2) retries on validation failure
  const totalAttempts = 1 + MAX_SOURCE_PARSE_ROUNDS;
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    roundsUsed = attempt;
    try {
      const prompt = `You are a literary text structure parser analyzing "${title}" by ${author}.
Below is a line-numbered structural outline of the source text (opening lines, candidate heading lines with [next: ...] previews, and closing lines).

Return a deterministic JSON parsing specification with exact 1-based line numbers:
1. "bodyStartLine": 1-based line number where the actual narrative/play/first chapter begins (AFTER any title page, publisher notes, or Table of Contents).
2. "bodyEndLine": 1-based line number of the final line of the book body (BEFORE any Project Gutenberg license, glossary/index boilerplate, or footnotes appendix).
3. "chapterStartLines": ordered array of { "line": number, "title": string } for EVERY real chapter, act, story, canto, book, or major section boundary inside [bodyStartLine, bodyEndLine].
   - NEVER include Table of Contents lines as chapter boundaries (TOC lines have another heading right after them in [next: ...], whereas real chapter headers are followed by body prose/dialogue).
   - Every title MUST be concise and numeral-free (no digits, no Roman numerals, no "Chapter One").
   - Preserve 100% of the book body—do not skip early or late chapters.
4. "parsingNotes": short 1-2 sentence note describing any speaker-cue, verse, or formatting pattern useful when converting chapters into scenes (e.g. "ALL-CAPS speaker labels followed by period", "Standalone Roman numeral chapters", or "").

${reimportReason ? `REIMPORT AUDIT CONTEXT: ${reimportReason}\n` : ""}${
        lastErrors.length > 0
          ? `ISSUES TO FIX FROM PREVIOUS PARSE (fix ALL of these):\n- ${lastErrors.join("\n- ")}\n`
          : ""
      }
${outline}`;

      const resp = await withApiCostContext(
        {
          module: "Reimport Harness",
          purpose: "Audit Book Chapter Structure",
          callType: "text",
        },
        () =>
          gAI.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  bodyStartLine: { type: Type.INTEGER },
                  bodyEndLine: { type: Type.INTEGER },
                  chapterStartLines: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        line: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                      },
                      required: ["line", "title"],
                    },
                  },
                  parsingNotes: { type: Type.STRING },
                },
                required: ["bodyStartLine", "bodyEndLine", "chapterStartLines"],
              },
            },
          }),
      );

      totalPromptTokens += resp.usageMetadata?.promptTokenCount || 0;
      totalOutputTokens += resp.usageMetadata?.candidatesTokenCount || 0;

      const spec = JSON.parse(resp.text || "{}");
      const sliced = sliceLinesWithSpec(lines, {
        bodyStartLine: Number(spec.bodyStartLine || 1),
        bodyEndLine: Number(spec.bodyEndLine || lines.length),
        chapterStartLines: Array.isArray(spec.chapterStartLines)
          ? spec.chapterStartLines
          : [],
      });

      const validation = validateSourceSplit({
        sourceText,
        chapters: sliced.chapters,
        usedSyntheticChunking: false,
      });

      if (validation.score > bestValidation.score || (validation.passed && !bestValidation.passed)) {
        bestChapters = sliced.chapters;
        bestBodyText = sliced.cleanedBodyText;
        bestValidation = validation;
        bestMethod = "adaptive_llm";
        bestParsingNotes = String(spec.parsingNotes || "").trim().slice(0, 400);
      }

      if (validation.passed) {
        break;
      }

      lastErrors = [
        ...validation.errors,
        `Previous spec yielded ${sliced.chapters.length} chapters, retention ${(validation.stats.retentionRatio * 100).toFixed(1)}%, maxChapterShare ${(validation.stats.maxChapterShare * 100).toFixed(1)}%, stubChapters=${validation.stats.emptyOrStubChapters}.`,
      ];
    } catch (err: any) {
      lastErrors = [`Adaptive parser call failed: ${err?.message || "unknown error"}`];
      break;
    }
  }

  return {
    chapters: bestChapters,
    cleanedBodyText: bestBodyText,
    method: bestMethod,
    roundsUsed,
    maxRounds: MAX_SOURCE_PARSE_ROUNDS,
    validation: bestValidation,
    parsingNotes: bestParsingNotes,
    usageMetadata:
      totalPromptTokens > 0 || totalOutputTokens > 0
        ? {
            promptTokenCount: totalPromptTokens,
            candidatesTokenCount: totalOutputTokens,
          }
        : undefined,
  };
}

export interface SelectiveReimportCleanupResult {
  deletedAudioCount: number;
  deletedSceneBackgroundCount: number;
  assignmentsSanitized: boolean;
  preservedSpriteAssignmentCount: number;
  preservedVoiceAssignmentCount: number;
}

/**
 * Selectively clears ONLY stale reimport assets (`audio/`, `backgrounds/`, and scene/page
 * entries in `assignments.json`) while strictly preserving covers, thumbnails, bespoke S3
 * thematic fallback plates (`backgrounds/fallbacks/<novelId>/*`), character sprites
 * (`novels/<novelId>/sprites/*`), and `sprites`/`voices` inside `assignments.json`.
 */
export async function cleanStaleReimportAssets(params: {
  s3Client: S3Client;
  bucket: string;
  novelId: string;
  cleanAudio: boolean;
  cleanSceneBackgrounds: boolean;
}): Promise<SelectiveReimportCleanupResult> {
  const { s3Client, bucket, novelId, cleanAudio, cleanSceneBackgrounds } = params;

  const deletePrefix = async (prefix: string): Promise<number> => {
    const keys = await listS3Keys(s3Client, bucket, prefix);
    let deleted = 0;
    for (let i = 0; i < keys.length; i += 100) {
      const batch = keys.slice(i, i + 100);
      await s3Client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      deleted += batch.length;
    }
    return deleted;
  };

  const deletedAudioCount = cleanAudio
    ? await deletePrefix(`novels/${novelId}/audio/`)
    : 0;
  const deletedSceneBackgroundCount = cleanSceneBackgrounds
    ? await deletePrefix(`novels/${novelId}/backgrounds/`)
    : 0;

  let assignmentsSanitized = false;
  let preservedSpriteAssignmentCount = 0;
  let preservedVoiceAssignmentCount = 0;

  if (cleanSceneBackgrounds) {
    const assignmentKeys = [
      `novels/${novelId}/assignments.json`,
      `novels/${novelId}/unabridged/assignments.json`,
      `novels/${novelId}/abridged/assignments.json`,
    ];
    for (const assignmentKey of assignmentKeys) {
      const existing = await readS3GzipOrPlainJson<Record<string, any>>(
        s3Client,
        bucket,
        assignmentKey,
      );
      if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
        continue;
      }
      if (existing.sprites && typeof existing.sprites === "object") {
        preservedSpriteAssignmentCount += Object.keys(existing.sprites).length;
      }
      if (existing.voices && typeof existing.voices === "object") {
        preservedVoiceAssignmentCount += Object.keys(existing.voices).length;
      }
      const sanitized = {
        ...existing,
        backgrounds: {},
        scenes: {},
        pages: {},
        chapters: {},
      };
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: assignmentKey,
          Body: Buffer.from(JSON.stringify(sanitized, null, 2), "utf8"),
          ContentType: "application/json",
        }),
      );
      assignmentsSanitized = true;
    }
  }

  return {
    deletedAudioCount,
    deletedSceneBackgroundCount,
    assignmentsSanitized,
    preservedSpriteAssignmentCount,
    preservedVoiceAssignmentCount,
  };
}
