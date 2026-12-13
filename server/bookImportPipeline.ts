import crypto from "crypto";
import dns from "dns";
import net from "net";
import zlib from "zlib";
import type { Express, Request, Response } from "express";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Chapter, Character, NovelMetadata, Scene } from "../src/types.ts";
import type { NovelPageCountInfo } from "../src/data/novelPageCounts.ts";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import {
  REIMPORT_CANDIDATE_SEEDS,
  type ReimportCandidateSeed,
  type ReimportSeverity,
} from "../src/data/reimportQueueSeed.ts";
import {
  computeNovelStructureHash,
  prepareRuntimeChapters,
} from "../src/lib/progressChecksums.ts";
import { paginateChapters } from "../src/services/paginationService.ts";
import { enrichNovelCharacters } from "../src/lib/characterEnrichment.ts";
import {
  canonicalizeBookTitle,
  deduplicateBookCandidates,
  extractAuthorSurname,
} from "../src/lib/bookSearchDedupe.ts";
import {
  detectTranslatorForImportBook,
  extractTranslatorFromImportSource,
} from "./translatorDetector.ts";
import { resolveWorkAuthorityIdsForBook } from "./workAuthorityResolver.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";
import {
  withApiCostContext,
  type ApiCostCallContext,
} from "./apiCostTracker.ts";
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  generateGeminiImageSingleAttempt,
  generateGeminiImageWithFallback,
} from "./geminiImageHelper.ts";
import {
  ImportQuotaHaltError,
  assertImportQuotaNotHalted,
  clearImportQuotaHalt,
  getImportQuotaContext,
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  isImportQuotaHalted,
  raceWithImportAbort,
  runWithImportContext,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";
import {
  type ActualUsageTracker,
  ADAPTATION_BOUNDS,
  type AnalyzedBookMetrics,
  computeActualUsageUsd,
  computeAdaptationLengthPlan,
  estimateImportCost,
  type ImportBookMode,
  type ImportCostEstimate,
  type ImportPipelineOptions,
} from "../src/lib/importCostEstimator.ts";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import { resolveSourceReferenceUrl } from "../src/lib/sourceReferenceUrl.ts";
import { isSqlConfigured } from "../src/db/index.ts";
import { refreshSearchVocabularyForNovel } from "../src/db/bootstrapSearchSchema.ts";
import {
  deleteBookFromSearchDb,
  indexBookCharactersIntoSearchDb,
  indexBookIntoSearchDb,
  warmLibrarySearchPool,
  type SearchIndexChapterInput,
} from "../src/db/librarySearch.ts";
import { runPassageEmbeddingBackfill } from "../src/db/semanticSearch.ts";
import { generateTwoPartBookEmbeddings } from "../src/db/bookRecommendations.ts";
import {
  archiveAssociatedQueueItemsForImportedBooksInNeon,
  batchDeleteImportQueueItemsFromNeon,
  batchUpsertImportQueueItemsInNeon,
  bulkUpsertImportedNovelsInNeon,
  deleteImportJobFromNeon,
  deleteImportQueueItemFromNeon,
  deleteImportedNovelFromNeon,
  ensureImportNeonSchema,
  getImportQueueItemFromNeon,
  isImportNeonReady,
  listArchivedJobStatusesFromNeon,
  listImportJobPlansFromNeon,
  listImportQueueItemsFromNeon,
  listImportedNovelsFromNeon,
  loadArchivedBooksStateFromNeon,
  loadImportErrorQueueFromNeon,
  loadImportJobPlanFromNeon,
  loadImportJobStatusFromNeon,
  loadReimportQueueStateFromNeon,
  markImportQueueMatchingBookImportedInNeon,
  markImportQueueMatchingBookInProgressInNeon,
  markImportQueueMatchingBookQueuedInNeon,
  markImportQueueMatchingBookReimportInNeon,
  saveArchivedBooksStateInNeon,
  saveImportErrorQueueInNeon,
  saveImportJobInNeon,
  saveReimportQueueStateInNeon,
  upsertImportQueueItemInNeon,
  upsertImportedNovelInNeon,
  type NeonImportQueueRow,
} from "../src/db/importStore.ts";
import {
  requireAdminMiddleware,
  requireVerifiedAuthMiddleware,
} from "./authAndQuota.ts";
import {
  buildRuntimeErrorQueueEntry,
  buildValidationErrorQueueEntries,
  checkLiveImportPrereqs,
  computeCharacterSpeakingCounts,
  type CoverCriticResult,
  critiqueCoverWithVision,
  detectRecommendedBookMode,
  formatErrorParamsCompact,
  formatStepInputCompact,
  generateCharacterSpriteWithGemini,
  type HarnessPipelineStage,
  type ImportErrorKind,
  type ImportErrorParams,
  type ImportErrorQueueEntry,
  type ImportErrorQueueState,
  type ImportErrorQueueStatus,
  type ImportJobStatusRecord,
  type ImportStageRecord,
  type ImportValidationReport,
  lookupOriginalPageLengthWithGrounding,
  lookupSuggestedCatalogScores,
  matchAndAuditElevenLabsVoices,
  MAX_SPRITES_PER_BOOK,
  normalizeOriginalPageLength,
  optimizeCoverWithImageMagick,
  resolveNextHarnessStage,
  resolvePreservedBookPremise,
  sanitizeStagedChapterDeterministic,
  screenBookContentSafety,
  selectSpriteTargetCharacterIds,
  SPRITE_BATCH_SIZE,
  syncVoiceAssignmentsToS3Registry,
  validateBookDraft,
  VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  VOICE_REGISTRY_S3_KEY,
} from "./importHarness.ts";
import {
  deepCleanBookSource,
  fetchWikisourceFullText,
  researchAdaptationMaterial,
  searchMultiArchiveSources,
  type SourceCleaningOptions,
  type SourceCleaningReport,
} from "./sourceDiscoveryAndCleaning.ts";
import {
  loadCatalogBundleFromS3,
  updateThematicBackgroundsInS3Catalog,
  withCatalogBundleWriteLock,
  writeCatalogBundleToS3,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  captureReimportSnapshot,
  cleanStaleReimportAssets,
  isValidElevenLabsVoiceId,
  MAX_SOURCE_PARSE_ROUNDS,
  normalizeReimportPreservationOptions,
  parseSourceWithAdaptiveValidation,
  validateSourceSplit,
  type AdaptiveSourceParseResult,
  type ReimportPreservationOptions,
  type ReimportSnapshot,
} from "./reimportHarness.ts";
import { parseEpubBuffer, type ParsedEpubBook } from "./epubParser.ts";
import {
  classifyImportErrorCategory,
  HeadlessImportWorker,
  type HeadlessErrorCategory,
  type InProcessTargetInput,
  type LibraryCatalogLookupEntry,
} from "./headlessImportWorker.ts";

const AUDITED_GENRES = [
  "Literary Fiction",
  "Philosophical Fiction",
  "Drama",
  "Philosophy",
  "Satire",
  "Modernist",
  "Tragedy",
  "Romance",
  "Coming-of-Age",
  "Russian Literature",
  "Adventure",
  "Nonfiction",
  "Epic",
  "Psychological Fiction",
  "Religious",
  "Dystopian",
  "Mystery",
  "Fantasy",
  "Historical Fiction",
  "Science Fiction",
  "Expressionist",
  "Folklore",
  "Political Science",
  "Mythology",
  "Gothic Fiction",
] as const;

const CHARACTER_PALETTE = [
  "#c27d38",
  "#4a7c8f",
  "#9b4d5a",
  "#5c7a52",
  "#7b5ea7",
  "#b85d3b",
  "#3d6b7d",
  "#8c6d3f",
  "#6e4e7a",
  "#4b7a6b",
  "#a64b63",
  "#5a6d8c",
];

const MAX_SOURCE_BYTES = 6 * 1024 * 1024;
const MAX_CHAPTER_CHUNK_CHARS = 18_000;
const ANALYSIS_CACHE_TTL_MS = 30 * 60_000;
const ANALYSIS_CACHE_MAX_ENTRIES = 6;
const CATALOG_MANIFEST_S3_KEY = "metadata/imported_catalog_manifest.json";
const CATALOG_MANIFEST_TTL_MS = 5 * 60_000;
const REIMPORT_QUEUE_S3_KEY = "metadata/reimport_queue.json";
const REIMPORT_QUEUE_TTL_MS = 60_000;
const ARCHIVED_BOOKS_S3_KEY = "metadata/archived_books.json";
const ARCHIVED_BOOKS_TTL_MS = 60_000;
const IMPORT_ERROR_QUEUE_S3_KEY = "metadata/import_error_queue.json";
const IMPORT_ERROR_QUEUE_TTL_MS = 15_000;
const IMPORT_ERROR_QUEUE_MAX_ENTRIES = 600;
const IMPORT_STATUS_ARCHIVE_PREFIX = "metadata/import-status";
const SCRATCH_PREFIX = "import-scratch";
const UNABRIDGED_BATCH_SIZE = 2;
const ABRIDGED_BATCH_SIZE = 3;
const REPAIR_BATCH_SIZE = 2;
const MAX_REPAIR_ROUNDS = 2;

const SAFE_JOB_ID_RE = /^imp_[a-z0-9_]{6,48}$/;
const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;
const SAFE_CHAR_ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const SAFE_ERROR_ID_RE = /^err_[a-z0-9_]{6,64}$/;

export interface BookImportPipelineDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  invalidateS3NovelDataCache: (keyOrPrefix: string) => void;
  setCachedS3NovelData: (key: string, gzBuffer: Buffer) => unknown;
  invalidateS3CoverCache: (keyOrPrefix: string) => void;
  setCachedS3Cover: (key: string, buffer: Buffer, contentType: string) => unknown;
  invalidateNovelAssetsBundleCache?: (novelIdOrKey?: string) => void;
  catalogDeps?: CatalogStoreDeps;
}

interface RawSplitChapter {
  index: number;
  title: string;
  text: string;
  wordCount: number;
  charCount: number;
}

interface CachedAnalysisEntry {
  token: string;
  createdAt: number;
  rawText: string;
  uncleanedRawText?: string;
  epubBuffer?: Buffer;
  sourceUrl?: string;
  headerHints?: { title?: string; author?: string; year?: string };
  adaptationSynopsis?: string;
  chapters: RawSplitChapter[];
  metrics: AnalyzedBookMetrics;
  sourceParsingNotes?: string;
  sourceParseReport?: {
    method: "epub_semantic" | "heuristic" | "adaptive_llm";
    roundsUsed: number;
    maxRounds: number;
    passed: boolean;
    score: number;
    errors: string[];
    warnings: string[];
  };
}

export type ImportJobStatus =
  | "queued"
  | "running"
  | "awaiting_review"
  | "completed"
  | "failed"
  | "cancelled";

export interface ImportReviewCharacterSummary {
  id: string;
  name: string;
  gender: "male" | "female";
  isMain: boolean;
  voiceId?: string;
  voiceName?: string;
  hasSpriteDraft?: boolean;
  hasExistingSprite?: boolean;
}

export interface ImportReviewDraft {
  title: string;
  author: string;
  translatedBy?: string;
  year: string;
  description: string;
  shortOverview: string;
  stylePrompt: string;
  accentColor: string;
  culture: string;
  genre: string[];
  mood: string[];
  greatestBooksScore: number | null;
  greatestAuthorScore: number | null;
  goodreadsRating: number | null;
  goodreadsUrl: string;
  originalPageLength?: number | null;
  wikidataId?: string;
  openLibraryWorkId?: string;
  wikipediaUrl?: string;
  hasCoverDraft: boolean;
  coverRevision: number;
  coverCritic: CoverCriticResult | null;
  spriteRevision?: number;
  spritesGeneratedCount?: number;
  spritesPreservedCount?: number;
  voiceAuditSummary: string | null;
  validationReport: ImportValidationReport | null;
  characters: ImportReviewCharacterSummary[];
  chapterTitles: string[];
}

export interface ImportJobSnapshot {
  jobId: string;
  novelId: string;
  queueItemId?: string;
  isReimport?: boolean;
  title: string;
  author: string;
  status: ImportJobStatus;
  stage: string;
  lastResumableStage?: string;
  stageLabel: string;
  progressPercent: number;
  resumeCount?: number;
  completedChapters: number;
  abridgedCompletedChapters: number;
  totalChapters: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  hasScratchCheckpoint: boolean;
  statusRecordS3Key?: string;
  options: ImportPipelineOptions;
  estimate: ImportCostEstimate;
  actualUsage: ActualUsageTracker;
  actualCostUsd: number;
  logs: string[];
  error: string | null;
  errors?: ImportErrorQueueEntry[];
  errorCount?: number;
  validationErrorCount?: number;
  stageHistory?: Record<string, ImportStageRecord>;
  validationReport?: ImportValidationReport | null;
  reviewDraft: ImportReviewDraft | null;
  result: {
    record: ImportedCatalogRecord;
    s3Keys: string[];
    coverGenerated: boolean;
    spritesGenerated?: number;
    spritesPreserved?: number;
    voicesAssigned: number;
    voiceRegistrySynced: boolean;
    searchIndexed: boolean;
    embeddingsGenerated: number;
  } | null;
}

interface ScratchPlanState {
  version: number;
  jobId: string;
  novelId: string;
  queueItemId?: string;
  isReimport?: boolean;
  sourceUrl?: string;
  importedByUid?: string;
  status: ImportJobStatus;
  stage:
    | "metadata"
    | "characters"
    | "unabridged"
    | "abridged"
    | "validate"
    | "cover"
    | "sprites"
    | "voices"
    | "awaiting_review"
    | "publishing"
    | "completed"
    | "failed"
    | "cancelled";
  stageLabel: string;
  progressPercent: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  options: ImportPipelineOptions;
  estimate: ImportCostEstimate;
  actualUsage: ActualUsageTracker;
  actualCostUsd: number;
  logs: string[];
  error: string | null;

  // Draft metadata (editable in Pre-Publish Review Gate)
  title: string;
  author: string;
  translatedBy?: string;
  year: string;
  description: string;
  shortOverview: string;
  stylePrompt: string;
  accentColor: string;
  culture: string;
  genre: string[];
  mood: string[];
  greatestBooksScore: number | null;
  greatestAuthorScore: number | null;
  goodreadsRating: number | null;
  goodreadsUrl: string;
  originalPageLength?: number | null;
  wikidataId?: string;
  openLibraryWorkId?: string;
  wikipediaUrl?: string;

  // Chapter & checkpoint progress
  totalChapters: number;
  completedChapterIndices: number[];
  abridgedCompletedIndices: number[];
  chapterTitles: Record<number, string>;
  adaptationContinuity?: Record<number, string>;

  // Harness / Cover / Sprite / Voice QA telemetry
  validationReport: ImportValidationReport | null;
  repairedChapterIds: number[];
  repairRoundsUsed: number;
  pendingRepairQueue: number[];
  hasCoverDraft: boolean;
  coverRevision: number;
  coverCritic: CoverCriticResult | null;
  spriteTargetIds?: string[];
  generatedSpriteIds?: string[];
  skippedExistingSpriteIds?: string[];
  spriteFailedIds?: string[];
  spriteRevision?: number;
  voicesAssigned: number;
  voiceAuditSummary: string | null;

  // Dedicated Reimport Harness preservation state
  reimportOptions?: ReimportPreservationOptions;
  preservedBespokeThemeKeys?: string[];
  preservedCoverImage?: string;
  preservedSpriteIds?: string[];
  sourceParsingNotes?: string;

  // Durable S3 Status Record & Error Reporting fields (for reliable resume & audit)
  lastResumableStage?: string;
  resumeCount?: number;
  stageHistory?: Record<string, ImportStageRecord>;
  errors?: ImportErrorQueueEntry[];
  sourceParseReport?: CachedAnalysisEntry["sourceParseReport"] | null;
  invalidatedAt?: number | null;
  invalidatedReason?: string | null;
  supersededByJobId?: string | null;
  invalidatedRunId?: string | null;
}

interface ScratchInvalidationMarker {
  version: 1;
  jobId: string;
  invalidatedAt: number;
  reason: string;
  supersededByJobId?: string | null;
  runId?: string | null;
  hadPlan: boolean;
  hadArchive: boolean;
  previousPlanSnapshot?: ScratchPlanState | null;
  previousStatusArchiveSnapshot?: ImportJobStatusRecord | null;
}

interface ScratchSourcePayload {
  rawText: string;
  adaptationSynopsis?: string;
  chapters: RawSplitChapter[];
}

interface CatalogManifestPayload {
  version: number;
  updatedAt: string;
  records: ImportedCatalogRecord[];
}

interface CatalogManifestCache {
  payload: CatalogManifestPayload;
  jsonBuffer: Buffer;
  etag: string;
  expiresAt: number;
}

interface ReimportQueueCustomEntry {
  novelId: string;
  severity: ReimportSeverity;
  category: ReimportCandidateSeed["category"] | "Manual Reimport" | "Short Adaptation" | "Error";
  reason: string;
  recommendedBookMode?: ImportBookMode;
  title?: string;
  author?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  errorCategory?: HeadlessErrorCategory;
  addedAt: string;
}

interface ReimportQueueState {
  version: number;
  updatedAt: string;
  customItems: ReimportQueueCustomEntry[];
  dismissedIds: string[];
  completedIds: Record<string, string>;
}

interface ArchivedBooksState {
  version: 1;
  updatedAt: string;
  archivedIds: string[];
  archivedAt: Record<string, string>;
}

const analysisCache = new Map<string, CachedAnalysisEntry>();
const recentCompletedJobs = new Map<string, ImportJobSnapshot>();
const activeStepLocks = new Set<string>();
const activeBookStepLocks = new Map<string, string>();
const activeBookCreateLocks = new Map<string, Promise<ImportJobSnapshot>>();
let catalogManifestCache: CatalogManifestCache | null = null;
let reimportQueueCache: { state: ReimportQueueState; expiresAt: number } | null = null;
let archivedBooksCache: { state: ArchivedBooksState; expiresAt: number } | null = null;
let importErrorQueueCache: { state: ImportErrorQueueState; expiresAt: number } | null = null;

export function invalidateServerCatalogManifestCache(): void {
  catalogManifestCache = null;
}

// ============================================================================
// SSRF-Hardened External Book Fetcher
// ============================================================================

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, "");
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80:") ||
      lower.startsWith("ff")
    ) {
      return true;
    }
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted.");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are not permitted.");
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error("Private or link-local IP addresses are not permitted.");
    }
    return parsed;
  }

  let resolved: dns.LookupAddress[];
  try {
    resolved = await dns.promises.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${hostname}".`);
  }
  if (!resolved || resolved.length === 0) {
    throw new Error(`Host "${hostname}" did not resolve to any address.`);
  }
  for (const addr of resolved) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error("Destination resolves to a private or restricted network address.");
    }
  }
  return parsed;
}

function resolveGutenbergMirrorFallbackUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!/(^|\.)gutenberg\.org$/i.test(parsed.hostname)) return null;
    const idMatch = parsed.pathname.match(/\/(?:cache\/epub|ebooks|files)\/(\d+)/i);
    if (!idMatch) return null;
    const pgId = idMatch[1];
    return `https://gutenberg.pglaf.org/cache/epub/${pgId}/pg${pgId}.txt`;
  } catch {
    return null;
  }
}

async function fetchSafePublicBookBufferOnce(
  rawUrl: string,
  maxRedirects = 3,
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  let currentUrl = rawUrl.trim();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    let response: globalThis.Response;
    try {
      response = await fetch(safeUrl.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "VisualLibraryBookImporter/1.0 (+public-domain-fetcher)",
          Accept: "text/plain, text/html, application/epub+zip, */*;q=0.8",
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`Redirect (${response.status}) missing Location header.`);
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error(`Source returned HTTP ${response.status} (${response.statusText || "Error"}).`);
    }

    const contentLength = Number(response.headers.get("content-length") || "0");
    if (contentLength > MAX_SOURCE_BYTES) {
      throw new Error(
        `Source file exceeds ${(MAX_SOURCE_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`,
      );
    }

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength > MAX_SOURCE_BYTES) {
      throw new Error(
        `Source file exceeds ${(MAX_SOURCE_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`,
      );
    }

    const buffer = Buffer.from(arrayBuf);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();

    // Standard Ebooks (and similar archives) serve a lightweight HTML download interstitial with
    // <meta http-equiv="refresh" content="0; url=...?download-token=..." /> before handing off the .epub binary.
    const looksLikeHtmlInterstitialForEpub =
      hop < maxRedirects &&
      (contentType.includes("html") || contentType.includes("xhtml")) &&
      buffer.byteLength < 120_000 &&
      (/\.epub(?:$|\?)/i.test(safeUrl.toString()) ||
        /standardebooks\.org\/ebooks\/.+\/downloads\//i.test(safeUrl.toString()));

    if (looksLikeHtmlInterstitialForEpub) {
      const htmlSnippet = buffer.toString("utf8");
      const metaRefreshMatch = htmlSnippet.match(
        /<meta\b[^>]*http-equiv\s*=\s*["']refresh["'][^>]*content\s*=\s*["'][^"']*url\s*=\s*([^"';\s]+)["']/i,
      );
      if (metaRefreshMatch?.[1]) {
        const nextUrl = new URL(metaRefreshMatch[1], safeUrl).toString();
        if (nextUrl !== safeUrl.toString()) {
          currentUrl = nextUrl;
          continue;
        }
      }
    }

    return {
      buffer,
      contentType,
      finalUrl: safeUrl.toString(),
    };
  }
  throw new Error("Too many redirects while fetching source URL.");
}

export async function fetchSafePublicBookBuffer(
  rawUrl: string,
  maxRedirects = 3,
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  try {
    return await fetchSafePublicBookBufferOnce(rawUrl, maxRedirects);
  } catch (err: any) {
    const msg = String(err?.message || "");
    const mirrorUrl = resolveGutenbergMirrorFallbackUrl(rawUrl);
    const shouldRetryMirror =
      Boolean(mirrorUrl) &&
      (/HTTP 5\d\d/i.test(msg) || /abort|timeout|fetch failed|network|ECONN|ETIMEDOUT/i.test(msg));
    if (mirrorUrl && shouldRetryMirror) {
      return await fetchSafePublicBookBufferOnce(mirrorUrl, maxRedirects);
    }
    throw err;
  }
}

// ============================================================================
// Text Extraction (Plain Text, HTML, EPUB) & Gutenberg Cleaning
// ============================================================================

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function htmlToPlainText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    // Strip Standard Ebooks / EPUB3 inline footnote reference links before tag removal
    .replace(
      /<a\b[^>]*(?:epub:type=["']noteref["']|role=["']doc-noteref["']|class=["'][^"']*noteref[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi,
      "",
    )
    .replace(/<(?:h[1-6]|p|div|section|article|blockquote|li|tr|br)\b[^>]*>/gi, "\n\n")
    .replace(/<\/(?:h[1-6]|p|div|section|article|blockquote|li|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withoutNoise)
    .replace(/\u200a/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripGutenbergBoilerplate(raw: string): string {
  let text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const startMatch = text.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (startMatch && startMatch.index !== undefined) {
    text = text.slice(startMatch.index + startMatch[0].length);
  }
  const endMatch = text.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (endMatch && endMatch.index !== undefined) {
    text = text.slice(0, endMatch.index);
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function extractGutenbergHeaderHints(raw: string): {
  title?: string;
  author?: string;
} {
  const header = raw.slice(0, 3500);
  const titleMatch = header.match(/^Title:\s*(.+)$/im);
  const authorMatch = header.match(/^Author:\s*(.+)$/im);
  return {
    title: titleMatch?.[1]?.trim(),
    author: authorMatch?.[1]?.trim(),
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function slugifyBookId(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || `book-${Date.now().toString(36)}`;
}

function cleanNumeralFreeHeading(rawHeading: string, fallbackIndex: number): string {
  const cleaned = rawHeading
    .replace(/^(?:chapter|book|part|act|canto|section|letter|stave)\s+(?:[ivxlcdm]+|\d+|[a-z-]+)\s*[:.\-—–]?\s*/i, "")
    .replace(/\b(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/g, "")
    .replace(/\d+/g, "")
    .replace(/^[:.\-—–\s]+|[:.\-—–\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length >= 3 && !/^[ivxlcdm.\s-]+$/i.test(cleaned)) {
    return cleaned.slice(0, 120);
  }
  const literaryMovements = [
    "Opening Threshold",
    "Gathering Currents",
    "Unspoken Reckoning",
    "Changing Winds",
    "Crossroads of Fate",
    "Shadows Lengthen",
    "Hidden Counsel",
    "Turning Point",
    "Deepening Storm",
    "Distant Horizon",
    "Quiet Resolve",
    "Final Reckoning",
  ];
  return literaryMovements[fallbackIndex % literaryMovements.length];
}

const STRICT_UPPERCASE_ROMAN_RE =
  /^(M{0,3})(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

function parseStrictRomanNumeral(raw: string): number | null {
  const token = raw.trim().replace(/\.$/, "");
  if (!token || token.length > 10 || !STRICT_UPPERCASE_ROMAN_RE.test(token)) {
    return null;
  }
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };
  let total = 0;
  for (let i = 0; i < token.length; i++) {
    const cur = values[token[i]];
    const next = i + 1 < token.length ? values[token[i + 1]] : 0;
    total += cur < next ? -cur : cur;
  }
  return total >= 1 && total <= 200 ? total : null;
}

function isPlausibleSequentialNumbering(numbers: number[]): boolean {
  if (numbers.length < 2) return false;
  if (numbers[0] > 2) return false;
  let progressiveSteps = 0;
  for (let i = 1; i < numbers.length; i++) {
    const prev = numbers[i - 1];
    const cur = numbers[i];
    if (cur === prev + 1 || cur === 1 || (cur > prev && cur <= prev + 2)) {
      progressiveSteps += 1;
    }
  }
  return progressiveSteps / (numbers.length - 1) >= 0.7;
}

function buildChaptersFromHeadings(
  lines: string[],
  realHeadings: Array<{ lineIdx: number; rawTitle: string }>,
): RawSplitChapter[] {
  const chapters: RawSplitChapter[] = [];
  for (let i = 0; i < realHeadings.length; i++) {
    const start = realHeadings[i].lineIdx;
    const end =
      i + 1 < realHeadings.length ? realHeadings[i + 1].lineIdx : lines.length;
    const chunkText = lines.slice(start, end).join("\n").trim();
    if (chunkText.length < 120) continue;
    chapters.push({
      index: chapters.length + 1,
      title: cleanNumeralFreeHeading(realHeadings[i].rawTitle, chapters.length),
      text: chunkText,
      wordCount: countWords(chunkText),
      charCount: chunkText.length,
    });
  }
  return chapters;
}

function splitBookTextIntoChaptersWithMeta(cleanText: string): {
  chapters: RawSplitChapter[];
  usedSyntheticChunking: boolean;
} {
  const lines = cleanText.split("\n");
  const headingPattern =
    /^\s*(?:CHAPTER|Chapter|CHAP\.?|Chap\.?|BOOK|Book|PART|Part|ACT|Act|CANTO|Canto|LETTER|Letter|STAVE|Stave|SECTION|Section)\s+(?:[IVXLCDM]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|First|Second|Third|Fourth|Fifth)(?:\[\d+\])?\b[^\n]{0,90}$/;

  const headingIndices: Array<{ lineIdx: number; rawTitle: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.length > 110) continue;
    if (headingPattern.test(line)) {
      const nextLine = (lines[i + 1] || "").trim();
      const subtitle =
        nextLine &&
        nextLine.length <= 90 &&
        !headingPattern.test(nextLine) &&
        !/[.!?]$/.test(nextLine)
          ? nextLine
          : "";
      headingIndices.push({
        lineIdx: i,
        rawTitle: subtitle ? `${line}: ${subtitle}` : line,
      });
    }
  }

  const realHeadings: Array<{ lineIdx: number; rawTitle: string }> = [];
  for (let i = 0; i < headingIndices.length; i++) {
    const cur = headingIndices[i];
    const nextLineIdx =
      i + 1 < headingIndices.length ? headingIndices[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realHeadings.push(cur);
    }
  }

  if (realHeadings.length >= 2) {
    const chapters = buildChaptersFromHeadings(lines, realHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  // Pass 2: Standalone uppercase Roman numeral headings (e.g., "I", "II", "III", ..., "IX", or "I. Title")
  // Common across Project Gutenberg novels such as The Great Gatsby, Heart of Darkness, The Sun Also Rises.
  const romanCandidates: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 90) continue;
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
    if (!prevBlank) continue;

    // Bare uppercase Roman numeral on an isolated line ("I", "II", "III", "IV.", etc.)
    const bareNum = parseStrictRomanNumeral(trimmed);
    if (bareNum !== null && nextBlank) {
      romanCandidates.push({ lineIdx: i, rawTitle: trimmed, num: bareNum });
      continue;
    }

    // Uppercase Roman numeral + punctuation + short title ("I. The Arrival", "IV — East Egg")
    const titledMatch = trimmed.match(/^([IVXLCDM]{1,7})(?:\.|\s*[—–:-])\s+(.{2,75})$/);
    if (titledMatch) {
      const titledNum = parseStrictRomanNumeral(titledMatch[1]);
      const rest = titledMatch[2].trim();
      if (
        titledNum !== null &&
        nextBlank &&
        !/[.!?]["'”’]?$/.test(rest)
      ) {
        romanCandidates.push({ lineIdx: i, rawTitle: rest, num: titledNum });
      }
    }
  }

  const realRomanHeadings: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < romanCandidates.length; i++) {
    const cur = romanCandidates[i];
    const nextLineIdx =
      i + 1 < romanCandidates.length ? romanCandidates[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realRomanHeadings.push(cur);
    }
  }

  if (
    realRomanHeadings.length >= 2 &&
    isPlausibleSequentialNumbering(realRomanHeadings.map((h) => h.num))
  ) {
    const chapters = buildChaptersFromHeadings(lines, realRomanHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  // Pass 3: Standalone sequential numbered headings ("1", "2", "3" or "1. Title") surrounded by blank lines
  const numericCandidates: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 90) continue;
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
    if (!prevBlank || !nextBlank) continue;

    const bareMatch = trimmed.match(/^(\d{1,3})\.?$/);
    if (bareMatch) {
      const num = Number.parseInt(bareMatch[1], 10);
      if (num >= 1 && num <= 200) {
        numericCandidates.push({ lineIdx: i, rawTitle: trimmed, num });
        continue;
      }
    }

    const titledMatch = trimmed.match(/^(\d{1,3})(?:\.|\s*[—–:-])\s+(.{2,75})$/);
    if (titledMatch) {
      const num = Number.parseInt(titledMatch[1], 10);
      const rest = titledMatch[2].trim();
      if (num >= 1 && num <= 200 && !/[.!?]["'”’]?$/.test(rest)) {
        numericCandidates.push({ lineIdx: i, rawTitle: rest, num });
      }
    }
  }

  const realNumericHeadings: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < numericCandidates.length; i++) {
    const cur = numericCandidates[i];
    const nextLineIdx =
      i + 1 < numericCandidates.length ? numericCandidates[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realNumericHeadings.push(cur);
    }
  }

  if (
    realNumericHeadings.length >= 2 &&
    isPlausibleSequentialNumbering(realNumericHeadings.map((h) => h.num))
  ) {
    const chapters = buildChaptersFromHeadings(lines, realNumericHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  const paragraphs = cleanText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const targetChars = 24_000;
  const fallbackChapters: RawSplitChapter[] = [];
  let buffer: string[] = [];
  let currentChars = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    const text = buffer.join("\n\n").trim();
    if (!text) return;
    fallbackChapters.push({
      index: fallbackChapters.length + 1,
      title: cleanNumeralFreeHeading("", fallbackChapters.length),
      text,
      wordCount: countWords(text),
      charCount: text.length,
    });
    buffer = [];
    currentChars = 0;
  };

  for (const para of paragraphs) {
    if (currentChars > 0 && currentChars + para.length > targetChars) {
      flush();
    }
    buffer.push(para);
    currentChars += para.length + 2;
  }
  flush();

  return { chapters: fallbackChapters, usedSyntheticChunking: true };
}

function splitBookTextIntoChapters(cleanText: string): RawSplitChapter[] {
  return splitBookTextIntoChaptersWithMeta(cleanText).chapters;
}

function pruneAnalysisCache() {
  const now = Date.now();
  for (const [key, entry] of analysisCache.entries()) {
    if (now - entry.createdAt > ANALYSIS_CACHE_TTL_MS) {
      analysisCache.delete(key);
    }
  }
  while (analysisCache.size > ANALYSIS_CACHE_MAX_ENTRIES) {
    const oldest = analysisCache.keys().next().value;
    if (!oldest) break;
    analysisCache.delete(oldest);
  }
}

function formatReadingEstimate(words: number): string {
  const minutes = Math.max(5, Math.round(words / 225));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 2) / 2;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

function normalizeBookMode(raw: unknown, fallback: ImportBookMode = "public_domain_prose"): ImportBookMode {
  if (raw === "public_domain_prose" || raw === "early_modern_verse" || raw === "editorial_adaptation") {
    return raw;
  }
  return fallback;
}

// ============================================================================
// Durable S3 Scratch Space Helpers (import-scratch/<jobId>/*)
// ============================================================================

function scratchKey(jobId: string, relPath: string): string {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new Error("Invalid import jobId.");
  }
  return `${SCRATCH_PREFIX}/${jobId}/${relPath}`;
}

function chapterFileName(indexOneBased: number): string {
  return `ch-${String(indexOneBased).padStart(4, "0")}.json`;
}

async function s3ReadBuffer(
  client: S3Client,
  bucket: string,
  key: string,
): Promise<Buffer | null> {
  try {
    const resp = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!resp.Body) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  } catch (err: any) {
    if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw err;
  }
}

async function s3ReadJson<T>(
  client: S3Client,
  bucket: string,
  key: string,
): Promise<T | null> {
  const buf = await s3ReadBuffer(client, bucket, key);
  if (!buf) return null;
  return JSON.parse(buf.toString("utf8")) as T;
}

async function s3WriteJson(
  client: S3Client,
  bucket: string,
  key: string,
  data: unknown,
  plan?: ScratchPlanState,
): Promise<number> {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: "application/json; charset=utf-8",
      CacheControl: "no-cache",
    }),
  );
  if (plan) {
    plan.actualUsage.s3PutCount += 1;
    plan.actualUsage.s3BytesUploaded += body.length;
    plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  }
  return body.length;
}

async function s3WriteGzipJson(
  client: S3Client,
  bucket: string,
  key: string,
  data: unknown,
  plan?: ScratchPlanState,
): Promise<number> {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(data), "utf8"), { level: 6 });
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: gz,
      ContentType: "application/gzip",
      CacheControl: "no-cache",
    }),
  );
  if (plan) {
    plan.actualUsage.s3PutCount += 1;
    plan.actualUsage.s3BytesUploaded += gz.length;
    plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  }
  return gz.length;
}

async function s3ReadGzipJson<T>(
  client: S3Client,
  bucket: string,
  key: string,
): Promise<T | null> {
  const gz = await s3ReadBuffer(client, bucket, key);
  if (!gz) return null;
  const plain = zlib.gunzipSync(gz).toString("utf8");
  return JSON.parse(plain) as T;
}

function statusArchiveKey(jobId: string): string {
  return `${IMPORT_STATUS_ARCHIVE_PREFIX}/${jobId}.json`;
}

function isResumableStageName(stage: string): boolean {
  return (
    stage !== "completed" &&
    stage !== "failed" &&
    stage !== "cancelled"
  );
}

function recordStageTransition(
  plan: ScratchPlanState,
  stage: string,
  status: ImportStageRecord["status"],
  lastError?: string | null,
): void {
  if (!plan.stageHistory || typeof plan.stageHistory !== "object") {
    plan.stageHistory = {};
  }
  const nowIso = new Date().toISOString();
  const existing = plan.stageHistory[stage];
  const next: ImportStageRecord = existing
    ? { ...existing, updatedAt: nowIso }
    : {
        stage,
        status,
        startedAt: nowIso,
        updatedAt: nowIso,
        completedAt: null,
        attempts: 0,
        errorCount: 0,
        lastError: null,
      };

  if (status === "running") {
    next.status = "running";
    if (!next.startedAt) next.startedAt = nowIso;
    next.attempts += 1;
  } else if (status === "completed") {
    next.status = "completed";
    next.completedAt = nowIso;
  } else if (status === "failed") {
    next.status = "failed";
    next.errorCount += 1;
    if (lastError) next.lastError = String(lastError).slice(0, 600);
  } else {
    next.status = status;
  }

  plan.stageHistory[stage] = next;
  if (isResumableStageName(stage)) {
    plan.lastResumableStage = stage;
  }
}

function buildJobStatusRecord(
  plan: ScratchPlanState,
  hasScratchCheckpoint: boolean,
): ImportJobStatusRecord {
  const resumableStage = isResumableStageName(plan.stage)
    ? plan.stage
    : plan.lastResumableStage || "metadata";
  return {
    version: 1,
    jobId: plan.jobId,
    novelId: plan.novelId,
    ...(plan.isReimport ? { isReimport: true } : {}),
    title: plan.title,
    author: plan.author,
    ...(plan.sourceUrl ? { sourceUrl: plan.sourceUrl } : {}),
    status: plan.status,
    stage: plan.stage,
    lastResumableStage: resumableStage,
    stageLabel: plan.stageLabel,
    progressPercent: plan.progressPercent,
    resumeCount: plan.resumeCount || 0,
    startedAt: plan.startedAt,
    updatedAt: plan.updatedAt,
    finishedAt: plan.finishedAt,
    lastCheckpointAt: new Date(plan.updatedAt || Date.now()).toISOString(),
    hasScratchCheckpoint,
    totalChapters: plan.totalChapters,
    completedChapterIndices: [...(plan.completedChapterIndices || [])],
    abridgedCompletedIndices: [...(plan.abridgedCompletedIndices || [])],
    options: plan.options,
    actualCostUsd: plan.actualCostUsd,
    stageHistory: plan.stageHistory ? { ...plan.stageHistory } : {},
    validationReport: plan.validationReport || null,
    sourceParseReport: plan.sourceParseReport || null,
    error: plan.error,
    errors: Array.isArray(plan.errors) ? [...plan.errors] : [],
    logs: Array.isArray(plan.logs) ? [...plan.logs] : [],
    ...(plan.invalidatedAt ? { invalidatedAt: plan.invalidatedAt } : {}),
    ...(plan.invalidatedReason ? { invalidatedReason: plan.invalidatedReason } : {}),
    ...(plan.supersededByJobId ? { supersededByJobId: plan.supersededByJobId } : {}),
    ...(plan.invalidatedRunId ? { invalidatedRunId: plan.invalidatedRunId } : {}),
  };
}

let archivedStatusListCache: {
  expiresAt: number;
  records: ImportJobStatusRecord[];
} | null = null;
let archivedStatusListInFlight: Promise<ImportJobStatusRecord[]> | null = null;
const knownInvalidatedArchiveJobIds = new Set<string>();

function invalidateArchivedStatusListCache(clearKnownInvalidated = false): void {
  archivedStatusListCache = null;
  if (clearKnownInvalidated) {
    knownInvalidatedArchiveJobIds.clear();
  }
}

function upsertArchivedStatusInCache(record: ImportJobStatusRecord): void {
  if (record.invalidatedAt) {
    knownInvalidatedArchiveJobIds.add(record.jobId);
  } else {
    knownInvalidatedArchiveJobIds.delete(record.jobId);
  }
  if (!archivedStatusListCache) return;
  const filtered = archivedStatusListCache.records.filter((r) => r.jobId !== record.jobId);
  if (!record.invalidatedAt) {
    filtered.unshift(record);
    filtered.sort((a, b) => (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0));
  }
  archivedStatusListCache = {
    expiresAt: Math.max(archivedStatusListCache.expiresAt, Date.now() + 30_000),
    records: filtered,
  };
}

let neonArchivedJobsMigratedFromS3 = false;
let neonScratchPlansMigratedFromS3 = false;
let neonErrorQueueMigratedFromS3 = false;

async function saveArchivedStatusRecord(
  client: S3Client,
  bucket: string,
  record: ImportJobStatusRecord,
): Promise<void> {
  if (!SAFE_JOB_ID_RE.test(record.jobId)) return;
  if (isImportNeonReady()) {
    await saveImportJobInNeon({
      jobId: record.jobId,
      novelId: record.novelId,
      title: record.title,
      author: record.author,
      status: record.status,
      stage: record.stage,
      isReimport: Boolean(record.isReimport),
      progressPercent: record.progressPercent,
      completedChapters: Array.isArray(record.completedChapterIndices)
        ? record.completedChapterIndices.length
        : 0,
      totalChapters: record.totalChapters,
      actualCostUsd: record.actualCostUsd,
      hasScratchCheckpoint: record.hasScratchCheckpoint,
      invalidatedAt: record.invalidatedAt ?? null,
      startedAt: record.startedAt,
      updatedAt: record.updatedAt,
      statusJson: record,
    });
  } else {
    await s3WriteJson(client, bucket, statusArchiveKey(record.jobId), record);
  }
  upsertArchivedStatusInCache(record);
}

async function loadJobStatusRecordFromS3(
  client: S3Client,
  bucket: string,
  jobId: string,
): Promise<ImportJobStatusRecord | null> {
  if (!SAFE_JOB_ID_RE.test(jobId)) return null;
  if (isImportNeonReady()) {
    const fromNeon = await loadImportJobStatusFromNeon<ImportJobStatusRecord>(jobId).catch(
      () => null,
    );
    if (fromNeon) return fromNeon;
  }
  const fromScratch = await s3ReadJson<ImportJobStatusRecord>(
    client,
    bucket,
    scratchKey(jobId, "status.json"),
  );
  const found =
    fromScratch ??
    (await s3ReadJson<ImportJobStatusRecord>(client, bucket, statusArchiveKey(jobId)));
  if (found && isImportNeonReady()) {
    void saveImportJobInNeon({
      jobId: found.jobId,
      novelId: found.novelId,
      title: found.title,
      author: found.author,
      status: found.status,
      stage: found.stage,
      isReimport: Boolean(found.isReimport),
      progressPercent: found.progressPercent,
      completedChapters: Array.isArray(found.completedChapterIndices)
        ? found.completedChapterIndices.length
        : 0,
      totalChapters: found.totalChapters,
      actualCostUsd: found.actualCostUsd,
      hasScratchCheckpoint: found.hasScratchCheckpoint,
      invalidatedAt: found.invalidatedAt ?? null,
      startedAt: found.startedAt,
      updatedAt: found.updatedAt,
      statusJson: found,
    }).catch(() => {});
  }
  return found;
}

async function listArchivedStatusRecordsFromS3(
  client: S3Client | null,
  bucket: string | undefined,
  limit = 250,
  forceRefresh = false,
): Promise<ImportJobStatusRecord[]> {
  if (!forceRefresh && archivedStatusListCache && archivedStatusListCache.expiresAt > Date.now()) {
    return archivedStatusListCache.records.slice(0, limit);
  }
  if (archivedStatusListInFlight) {
    const shared = await archivedStatusListInFlight;
    return shared.slice(0, limit);
  }

  const run = (async (): Promise<ImportJobStatusRecord[]> => {
    try {
      if (isImportNeonReady()) {
        const neonRes = await listArchivedJobStatusesFromNeon<ImportJobStatusRecord>(
          Math.max(limit, 250),
        );
        if (neonRes.count > 0 || neonArchivedJobsMigratedFromS3 || !client || !bucket) {
          neonArchivedJobsMigratedFromS3 = true;
          archivedStatusListCache = {
            expiresAt: Date.now() + 30_000,
            records: neonRes.records,
          };
          return neonRes.records;
        }
      }

      if (!client || !bucket) return [];

      const keys: Array<{ key: string; jobId: string; lastModified: number }> = [];
      let continuationToken: string | undefined;
      do {
        const listRes = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: `${IMPORT_STATUS_ARCHIVE_PREFIX}/`,
            ContinuationToken: continuationToken,
          }),
        );
        for (const obj of listRes.Contents || []) {
          if (!obj.Key || !obj.Key.endsWith(".json")) continue;
          const jobId = obj.Key
            .replace(`${IMPORT_STATUS_ARCHIVE_PREFIX}/`, "")
            .replace(/\.json$/, "");
          if (!SAFE_JOB_ID_RE.test(jobId)) continue;
          if (!forceRefresh && knownInvalidatedArchiveJobIds.has(jobId)) continue;
          keys.push({
            key: obj.Key,
            jobId,
            lastModified: obj.LastModified ? obj.LastModified.getTime() : 0,
          });
        }
        continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
      } while (continuationToken && keys.length < 1000);

      // Sort newest-first by LastModified then chronological jobId
      keys.sort((a, b) => b.lastModified - a.lastModified || b.jobId.localeCompare(a.jobId));
      const selected = keys.slice(0, Math.max(limit, 250));

      const records: ImportJobStatusRecord[] = [];
      const chunkSize = 24;
      for (let i = 0; i < selected.length; i += chunkSize) {
        const slice = selected.slice(i, i + chunkSize);
        const loaded = await Promise.all(
          slice.map((item) =>
            s3ReadJson<ImportJobStatusRecord>(client, bucket, item.key).catch(() => null),
          ),
        );
        for (const rec of loaded) {
          if (!rec || !rec.jobId) continue;
          if (isImportNeonReady()) {
            await saveImportJobInNeon({
              jobId: rec.jobId,
              novelId: rec.novelId,
              title: rec.title,
              author: rec.author,
              status: rec.status,
              stage: rec.stage,
              isReimport: Boolean(rec.isReimport),
              progressPercent: rec.progressPercent,
              completedChapters: rec.completedChapters,
              totalChapters: rec.totalChapters,
              actualCostUsd: rec.actualCostUsd,
              hasScratchCheckpoint: rec.hasScratchCheckpoint,
              invalidatedAt: rec.invalidatedAt ?? null,
              startedAt: rec.startedAt,
              updatedAt: rec.updatedAt,
              statusJson: rec,
            }).catch(() => {});
          }
          if (rec.invalidatedAt) {
            knownInvalidatedArchiveJobIds.add(rec.jobId);
          } else {
            knownInvalidatedArchiveJobIds.delete(rec.jobId);
            records.push(rec);
          }
        }
      }
      if (isImportNeonReady()) {
        neonArchivedJobsMigratedFromS3 = true;
      }
      records.sort((a, b) => (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0));
      archivedStatusListCache = {
        expiresAt: Date.now() + 60_000,
        records,
      };
      return records;
    } catch (err: any) {
      console.warn(
        "[BookImportPipeline] listArchivedStatusRecordsFromS3 warning:",
        err?.message || err,
      );
      return archivedStatusListCache?.records || [];
    } finally {
      archivedStatusListInFlight = null;
    }
  })();

  archivedStatusListInFlight = run;
  const all = await run;
  return all.slice(0, limit);
}

function defaultImportErrorQueueState(): ImportErrorQueueState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: [],
  };
}

async function loadImportErrorQueueFromS3(
  client: S3Client | null,
  bucket: string | undefined,
  forceRefresh = false,
): Promise<ImportErrorQueueState> {
  if (!forceRefresh && importErrorQueueCache && importErrorQueueCache.expiresAt > Date.now()) {
    return importErrorQueueCache.state;
  }
  let state = defaultImportErrorQueueState();
  if (isImportNeonReady()) {
    try {
      const neonState = await loadImportErrorQueueFromNeon<ImportErrorQueueEntry>(
        IMPORT_ERROR_QUEUE_MAX_ENTRIES,
      );
      if (neonState.exists || neonErrorQueueMigratedFromS3 || !client || !bucket) {
        neonErrorQueueMigratedFromS3 = true;
        state = {
          version: 1,
          updatedAt: neonState.updatedAt,
          entries: neonState.entries,
        };
        importErrorQueueCache = { state, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
        return state;
      }
    } catch (err: any) {
      console.warn("[ImportErrorQueue] Neon read warning:", err?.message || err);
    }
  }
  if (client && bucket) {
    const parsed = await s3ReadJson<Partial<ImportErrorQueueState>>(
      client,
      bucket,
      IMPORT_ERROR_QUEUE_S3_KEY,
    );
    if (parsed && Array.isArray(parsed.entries)) {
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        entries: parsed.entries.filter(
          (e): e is ImportErrorQueueEntry =>
            Boolean(e && typeof e.id === "string" && typeof e.code === "string" && typeof e.message === "string"),
        ),
      };
      if (isImportNeonReady() && state.entries.length > 0) {
        await saveImportErrorQueueInNeon(
          state.entries.map((e) => ({
            ...e,
            createdAt: Date.parse(e.createdAt || "") || Date.now(),
            updatedAt: Date.parse(e.updatedAt || e.createdAt || "") || Date.now(),
          })),
        ).catch(() => {});
      }
    }
    if (isImportNeonReady()) {
      neonErrorQueueMigratedFromS3 = true;
    }
  }
  importErrorQueueCache = { state, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
  return state;
}

async function saveImportErrorQueueToS3(
  client: S3Client | null,
  bucket: string | undefined,
  entries: ImportErrorQueueEntry[],
): Promise<ImportErrorQueueState> {
  // Prioritize retaining open entries first, then newest resolved/dismissed up to cap
  const openEntries = entries.filter((e) => e.status === "open");
  const closedEntries = entries.filter((e) => e.status !== "open");
  const trimmed = [...openEntries, ...closedEntries].slice(0, IMPORT_ERROR_QUEUE_MAX_ENTRIES);
  const next: ImportErrorQueueState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: trimmed,
  };
  if (isImportNeonReady()) {
    await saveImportErrorQueueInNeon(
      trimmed.map((e) => ({
        ...e,
        createdAt: Date.parse(e.createdAt || "") || Date.now(),
        updatedAt: Date.parse(e.updatedAt || e.createdAt || "") || Date.now(),
      })),
    );
    neonErrorQueueMigratedFromS3 = true;
  } else if (client && bucket) {
    await s3WriteJson(client, bucket, IMPORT_ERROR_QUEUE_S3_KEY, next);
  }
  importErrorQueueCache = { state: next, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
  return next;
}

async function enqueueImportErrorsToS3(
  client: S3Client | null,
  bucket: string | undefined,
  newEntries: ImportErrorQueueEntry[],
  options?: { resolvePriorMatchingKindForJob?: { jobId: string; kind: ImportErrorKind } },
): Promise<void> {
  if (!isImportNeonReady() && (!client || !bucket)) return;
  if (newEntries.length === 0 && !options?.resolvePriorMatchingKindForJob) return;
  try {
    const state = await loadImportErrorQueueFromS3(client, bucket, true);
    const nowIso = new Date().toISOString();
    let entries = state.entries.map((entry) => {
      if (
        options?.resolvePriorMatchingKindForJob &&
        entry.jobId === options.resolvePriorMatchingKindForJob.jobId &&
        entry.kind === options.resolvePriorMatchingKindForJob.kind &&
        entry.status === "open"
      ) {
        return {
          ...entry,
          status: "resolved" as const,
          updatedAt: nowIso,
          resolvedAt: nowIso,
        };
      }
      return entry;
    });
    if (newEntries.length > 0) {
      entries = [...newEntries, ...entries];
    }
    await saveImportErrorQueueToS3(client, bucket, entries);
  } catch (qErr: any) {
    console.warn("[ImportErrorQueue] Failed to update error queue:", qErr?.message || qErr);
  }
}

async function resolveJobErrorsInS3(
  client: S3Client | null,
  bucket: string | undefined,
  jobId: string,
  kinds?: ImportErrorKind[],
): Promise<void> {
  if (!isImportNeonReady() && (!client || !bucket)) return;
  try {
    const state = await loadImportErrorQueueFromS3(client, bucket, true);
    const nowIso = new Date().toISOString();
    let changed = false;
    const entries = state.entries.map((entry) => {
      if (
        entry.jobId === jobId &&
        entry.status === "open" &&
        (!kinds || kinds.includes(entry.kind))
      ) {
        changed = true;
        return {
          ...entry,
          status: "resolved" as const,
          updatedAt: nowIso,
          resolvedAt: nowIso,
        };
      }
      return entry;
    });
    if (changed) {
      await saveImportErrorQueueToS3(client, bucket, entries);
    }
  } catch (qErr: any) {
    console.warn("[ImportErrorQueue] Failed to resolve job errors:", qErr?.message || qErr);
  }
}

async function recordPlanErrorAndEnqueue(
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
): Promise<ImportErrorQueueEntry> {
  const entry = buildRuntimeErrorQueueEntry({
    jobId: plan.jobId,
    novelId: plan.novelId,
    title: plan.title,
    author: plan.author,
    isReimport: plan.isReimport,
    kind: input.kind,
    stage: input.stage,
    severity: input.severity,
    code: input.code,
    message: input.message,
    params: input.params,
    stepInput: input.stepInput,
  });

  if (!Array.isArray(plan.errors)) plan.errors = [];
  plan.errors.unshift(entry);
  if (plan.errors.length > 200) {
    plan.errors.length = 200;
  }

  const paramText = formatErrorParamsCompact(entry.params);
  const inputText = formatStepInputCompact(entry.stepInput, 360);
  const tag = entry.severity === "error" ? "ERROR" : "WARNING";
  const logLine = `[${tag}][${entry.stage}][${entry.code}] ${entry.message}${paramText ? ` | params: ${paramText}` : ""}${inputText ? ` | input: ${inputText}` : ""}`;
  appendPlanLog(plan, logLine);
  if (entry.severity === "error") {
    console.error(`[ImportHarness][${plan.jobId}][${plan.novelId}] ${logLine}`);
  } else {
    console.warn(`[ImportHarness][${plan.jobId}][${plan.novelId}] ${logLine}`);
  }

  await enqueueImportErrorsToS3(client, bucket, [entry]);
  return entry;
}

async function recordValidationReportErrors(
  client: S3Client | null,
  bucket: string | undefined,
  plan: ScratchPlanState,
  report: ImportValidationReport,
  context?: {
    stepInput?: Record<string, unknown>;
    chapters?: Chapter[];
    abridgedChapters?: Chapter[];
    rawChapters?: RawSplitChapter[];
    characters?: Record<string, Character>;
  },
): Promise<ImportErrorQueueEntry[]> {
  if (!Array.isArray(plan.errors)) plan.errors = [];
  const nowIso = new Date().toISOString();

  // Mark prior open validation entries on this job as resolved before recording the latest validation pass
  plan.errors = plan.errors.map((e) =>
    e.kind === "validation" && e.status === "open"
      ? { ...e, status: "resolved", updatedAt: nowIso, resolvedAt: nowIso }
      : e,
  );

  const chapterMap = new Map<number, Chapter>();
  for (const ch of context?.chapters || []) {
    chapterMap.set(ch.id, ch);
  }
  const abridgedChapterMap = new Map<number, Chapter>();
  for (const ch of context?.abridgedChapters || []) {
    abridgedChapterMap.set(ch.id, ch);
  }
  const rawChapterMap = new Map<number, RawSplitChapter>();
  for (const rc of context?.rawChapters || []) {
    rawChapterMap.set(rc.index, rc);
  }

  const entries = buildValidationErrorQueueEntries({
    jobId: plan.jobId,
    novelId: plan.novelId,
    title: plan.title,
    author: plan.author,
    isReimport: plan.isReimport,
    bookMode: plan.options.bookMode,
    stage: "validate",
    repairRound: plan.repairRoundsUsed,
    issues: report.issues,
    includeWarnings: true,
    stepInput: context?.stepInput,
    issueStepInputBuilder: (iss) => {
      const details: Record<string, unknown> = {};
      const isAbridgedIssue = iss.code.startsWith("ABRIDGED_") || iss.params?.edition === "abridged";
      if (typeof iss.chapterId === "number") {
        const ch = isAbridgedIssue
          ? abridgedChapterMap.get(iss.chapterId)
          : chapterMap.get(iss.chapterId);
        const rawCh = rawChapterMap.get(iss.chapterId);
        if (ch) {
          details.chapterInput = {
            id: ch.id,
            title: ch.title,
            sceneCount: (ch.scenes || []).length,
            ...(iss.sceneId
              ? (() => {
                  const sc = (ch.scenes || []).find((s) => s.id === iss.sceneId);
                  return sc
                    ? {
                        scene: {
                          id: sc.id,
                          title: sc.title,
                          dialogueCount: (sc.dialogue || []).length,
                          sampleLine: sc.dialogue?.[0]?.text?.slice(0, 140) || "",
                        },
                      }
                    : {};
                })()
              : {}),
          };
        }
        if (rawCh) {
          details.rawChapterInput = {
            index: rawCh.index,
            title: rawCh.title,
            wordCount: rawCh.wordCount,
            charCount: rawCh.charCount,
            textPreview: rawCh.text.slice(0, 220),
          };
        }
      }
      const charId = typeof iss.params?.characterId === "string" ? iss.params.characterId : null;
      if (charId && context?.characters?.[charId]) {
        const c = context.characters[charId];
        details.characterInput = {
          id: c.id,
          name: c.name,
          gender: c.gender,
          voiceId: c.voiceId || null,
          voiceName: c.voiceName || null,
          description: (c.description || "").slice(0, 160),
        };
      }
      return Object.keys(details).length > 0 ? details : undefined;
    },
  });

  if (entries.length > 0) {
    plan.errors = [...entries, ...plan.errors].slice(0, 200);
  }

  // Log EVERY validation error individually (and up to 15 warnings) with exact parameters + step input
  const errorIssues = entries.filter((e) => e.severity === "error");
  const warningIssues = entries.filter((e) => e.severity === "warning");
  for (const errEntry of errorIssues) {
    const paramText = formatErrorParamsCompact(errEntry.params);
    const inputText = formatStepInputCompact(errEntry.stepInput, 300);
    const line = `[VALIDATION ERROR][${errEntry.code}] ${errEntry.message}${paramText ? ` | params: ${paramText}` : ""}${inputText ? ` | input: ${inputText}` : ""}`;
    appendPlanLog(plan, line);
    console.error(`[ImportHarness][${plan.jobId}][${plan.novelId}] ${line}`);
  }
  for (const warnEntry of warningIssues.slice(0, 15)) {
    const paramText = formatErrorParamsCompact(warnEntry.params);
    const line = `[VALIDATION WARN][${warnEntry.code}] ${warnEntry.message}${paramText ? ` | params: ${paramText}` : ""}`;
    appendPlanLog(plan, line);
    console.warn(`[ImportHarness][${plan.jobId}][${plan.novelId}] ${line}`);
  }
  if (warningIssues.length > 15) {
    appendPlanLog(
      plan,
      `[VALIDATION WARN] ...plus ${warningIssues.length - 15} more validation warning(s) stored in the S3 Error Queue.`,
    );
  }

  await enqueueImportErrorsToS3(client, bucket, entries, {
    resolvePriorMatchingKindForJob: { jobId: plan.jobId, kind: "validation" },
  });

  return entries;
}

let scratchPlansListCache: {
  expiresAt: number;
  plans: ScratchPlanState[];
} | null = null;
let scratchPlansListInFlight: Promise<ScratchPlanState[]> | null = null;
const knownInvalidatedScratchJobIds = new Set<string>();

function invalidateScratchPlansListCache(clearKnownInvalidated = false): void {
  scratchPlansListCache = null;
  if (clearKnownInvalidated) {
    knownInvalidatedScratchJobIds.clear();
  }
}

function upsertScratchPlanInCache(plan: ScratchPlanState): void {
  if (plan.invalidatedAt) {
    knownInvalidatedScratchJobIds.add(plan.jobId);
  } else {
    knownInvalidatedScratchJobIds.delete(plan.jobId);
  }
  if (!scratchPlansListCache) return;
  const filtered = scratchPlansListCache.plans.filter((p) => p.jobId !== plan.jobId);
  if (!plan.invalidatedAt) {
    filtered.unshift(plan);
  }
  scratchPlansListCache = {
    expiresAt: Math.max(scratchPlansListCache.expiresAt, Date.now() + 20_000),
    plans: filtered,
  };
}

function removeScratchPlanFromCache(jobId: string, markInvalidated = false): void {
  if (markInvalidated) {
    knownInvalidatedScratchJobIds.add(jobId);
  }
  if (!scratchPlansListCache) return;
  scratchPlansListCache = {
    expiresAt: scratchPlansListCache.expiresAt,
    plans: scratchPlansListCache.plans.filter((p) => p.jobId !== jobId),
  };
}

async function saveScratchPlan(
  client: S3Client,
  bucket: string,
  plan: ScratchPlanState,
): Promise<void> {
  plan.updatedAt = Date.now();
  plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  if (isResumableStageName(plan.stage)) {
    plan.lastResumableStage = plan.stage;
  }
  const statusRecord = buildJobStatusRecord(plan, true);
  if (isImportNeonReady()) {
    await saveImportJobInNeon({
      jobId: plan.jobId,
      novelId: plan.novelId,
      title: plan.title,
      author: plan.author,
      status: plan.status,
      stage: plan.stage,
      isReimport: Boolean(plan.isReimport),
      progressPercent: plan.progressPercent,
      completedChapters: plan.completedChapterIndices.length,
      totalChapters: plan.totalChapters,
      actualCostUsd: plan.actualCostUsd,
      hasScratchCheckpoint: true,
      invalidatedAt: plan.invalidatedAt ?? null,
      startedAt: plan.startedAt,
      updatedAt: plan.updatedAt,
      planJson: plan,
      statusJson: statusRecord,
    });
    upsertArchivedStatusInCache(statusRecord);
  } else {
    await Promise.all([
      s3WriteJson(client, bucket, scratchKey(plan.jobId, "plan.json"), plan),
      s3WriteJson(client, bucket, scratchKey(plan.jobId, "status.json"), statusRecord),
      saveArchivedStatusRecord(client, bucket, statusRecord).catch(() => {}),
    ]);
  }
  upsertScratchPlanInCache(plan);
}

async function loadScratchPlan(
  client: S3Client,
  bucket: string,
  jobId: string,
): Promise<ScratchPlanState | null> {
  if (!SAFE_JOB_ID_RE.test(jobId)) return null;
  if (isImportNeonReady()) {
    const fromNeon = await loadImportJobPlanFromNeon<ScratchPlanState>(jobId).catch(() => null);
    if (fromNeon) return fromNeon;
  }
  const fromS3 = await s3ReadJson<ScratchPlanState>(client, bucket, scratchKey(jobId, "plan.json"));
  if (fromS3 && isImportNeonReady()) {
    const statusRecord = buildJobStatusRecord(fromS3, true);
    void saveImportJobInNeon({
      jobId: fromS3.jobId,
      novelId: fromS3.novelId,
      title: fromS3.title,
      author: fromS3.author,
      status: fromS3.status,
      stage: fromS3.stage,
      isReimport: Boolean(fromS3.isReimport),
      progressPercent: fromS3.progressPercent,
      completedChapters: fromS3.completedChapterIndices?.length || 0,
      totalChapters: fromS3.totalChapters || 0,
      actualCostUsd: fromS3.actualCostUsd || 0,
      hasScratchCheckpoint: true,
      invalidatedAt: fromS3.invalidatedAt ?? null,
      startedAt: fromS3.startedAt,
      updatedAt: fromS3.updatedAt,
      planJson: fromS3,
      statusJson: statusRecord,
    }).catch(() => {});
  }
  return fromS3;
}

async function deleteScratchFolder(
  client: S3Client,
  bucket: string,
  jobId: string,
): Promise<number> {
  if (!SAFE_JOB_ID_RE.test(jobId)) return 0;
  let continuationToken: string | undefined;
  let deleted = 0;
  do {
    const listRes = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: `${SCRATCH_PREFIX}/${jobId}/`,
        ContinuationToken: continuationToken,
      }),
    );
    const keys = (listRes.Contents || [])
      .map((c) => c.Key)
      .filter((k): k is string => Boolean(k));
    await Promise.all(
      keys.map((key) =>
        client
          .send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
          .then(() => {
            deleted += 1;
          })
          .catch(() => {}),
      ),
    );
    continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
  } while (continuationToken);
  return deleted;
}

const LIVE_SCRATCH_ACTIVITY_TTL_MS = 90_000;
let scratchDedupInFlight: Promise<number> | null = null;
let lastScratchDedupAt = 0;

async function deleteScratchAndArchivedJob(
  client: S3Client,
  bucket: string,
  jobId: string,
): Promise<void> {
  if (!SAFE_JOB_ID_RE.test(jobId)) return;
  recentCompletedJobs.delete(jobId);
  await Promise.all([
    isImportNeonReady() ? deleteImportJobFromNeon(jobId).catch(() => {}) : Promise.resolve(),
    deleteScratchFolder(client, bucket, jobId).catch(() => 0),
    client
      .send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: `${IMPORT_STATUS_ARCHIVE_PREFIX}/${jobId}.json`,
        }),
      )
      .catch(() => {}),
  ]);
  removeScratchPlanFromCache(jobId, false);
  if (archivedStatusListCache) {
    archivedStatusListCache = {
      expiresAt: archivedStatusListCache.expiresAt,
      records: archivedStatusListCache.records.filter((r) => r.jobId !== jobId),
    };
  }
}

async function invalidateScratchAndArchivedJob(
  client: S3Client,
  bucket: string,
  jobId: string,
  opts: {
    reason: string;
    supersededByJobId?: string | null;
    runId?: string | null;
    existingPlan?: ScratchPlanState | null;
  },
): Promise<{
  invalidatedAt: number;
  hadPlan: boolean;
  hadArchive: boolean;
  beforePlan: ScratchPlanState | null;
  beforeArchive: ImportJobStatusRecord | null;
}> {
  const invalidatedAt = Date.now();
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    return { invalidatedAt, hadPlan: false, hadArchive: false, beforePlan: null, beforeArchive: null };
  }
  recentCompletedJobs.delete(jobId);

  const [loadedPlan, loadedArchive] = await Promise.all([
    opts.existingPlan !== undefined
      ? Promise.resolve(opts.existingPlan)
      : loadScratchPlan(client, bucket, jobId).catch(() => null),
    loadJobStatusRecordFromS3(client, bucket, jobId).catch(() => null),
  ]);

  const beforePlan: ScratchPlanState | null = loadedPlan
    ? (JSON.parse(JSON.stringify(loadedPlan)) as ScratchPlanState)
    : null;
  const beforeArchive: ImportJobStatusRecord | null = loadedArchive
    ? (JSON.parse(JSON.stringify(loadedArchive)) as ImportJobStatusRecord)
    : null;

  const marker: ScratchInvalidationMarker = {
    version: 1,
    jobId,
    invalidatedAt,
    reason: opts.reason,
    supersededByJobId: opts.supersededByJobId || null,
    runId: opts.runId || null,
    hadPlan: Boolean(beforePlan),
    hadArchive: Boolean(beforeArchive),
    previousPlanSnapshot: beforePlan,
    previousStatusArchiveSnapshot: beforeArchive,
  };

  const writes: Promise<unknown>[] = [];
  if (!isImportNeonReady()) {
    writes.push(s3WriteJson(client, bucket, scratchKey(jobId, "invalidated.json"), marker));
  }

  if (loadedPlan) {
    const updatedPlan: ScratchPlanState = JSON.parse(JSON.stringify(loadedPlan));
    updatedPlan.invalidatedAt = invalidatedAt;
    updatedPlan.invalidatedReason = opts.reason;
    updatedPlan.supersededByJobId = opts.supersededByJobId || null;
    updatedPlan.invalidatedRunId = opts.runId || null;
    appendPlanLog(
      updatedPlan,
      `Soft-invalidated (${opts.reason}${opts.supersededByJobId ? `; superseded by ${opts.supersededByJobId}` : ""}${opts.runId ? `; run ${opts.runId}` : ""}) — preserved for reversibility.`,
    );
    const updatedStatus = buildJobStatusRecord(updatedPlan, true);
    if (isImportNeonReady()) {
      writes.push(
        saveImportJobInNeon({
          jobId: updatedPlan.jobId,
          novelId: updatedPlan.novelId,
          title: updatedPlan.title,
          author: updatedPlan.author,
          status: updatedPlan.status,
          stage: updatedPlan.stage,
          isReimport: Boolean(updatedPlan.isReimport),
          progressPercent: updatedPlan.progressPercent,
          completedChapters: updatedPlan.completedChapterIndices?.length || 0,
          totalChapters: updatedPlan.totalChapters || 0,
          actualCostUsd: updatedPlan.actualCostUsd || 0,
          hasScratchCheckpoint: true,
          invalidatedAt,
          startedAt: updatedPlan.startedAt,
          updatedAt: updatedPlan.updatedAt,
          planJson: updatedPlan,
          statusJson: updatedStatus,
        }),
      );
      upsertArchivedStatusInCache(updatedStatus);
    } else {
      writes.push(
        s3WriteJson(client, bucket, scratchKey(jobId, "plan.json"), updatedPlan),
        s3WriteJson(client, bucket, scratchKey(jobId, "status.json"), updatedStatus),
        saveArchivedStatusRecord(client, bucket, updatedStatus).catch(() => {}),
      );
    }
  } else if (loadedArchive) {
    const updatedArchive: ImportJobStatusRecord = {
      ...JSON.parse(JSON.stringify(loadedArchive)),
      invalidatedAt,
      invalidatedReason: opts.reason,
      supersededByJobId: opts.supersededByJobId || null,
      invalidatedRunId: opts.runId || null,
    };
    writes.push(saveArchivedStatusRecord(client, bucket, updatedArchive).catch(() => {}));
  }

  removeScratchPlanFromCache(jobId, true);
  knownInvalidatedArchiveJobIds.add(jobId);
  await Promise.all(writes);

  return {
    invalidatedAt,
    hadPlan: Boolean(beforePlan),
    hadArchive: Boolean(beforeArchive),
    beforePlan,
    beforeArchive,
  };
}

async function invalidateArchivedStatusOnly(
  client: S3Client,
  bucket: string,
  jobId: string,
  opts: {
    reason: string;
    supersededByJobId?: string | null;
    runId?: string | null;
    existingArchive?: ImportJobStatusRecord | null;
  },
): Promise<{
  invalidatedAt: number;
  beforeArchive: ImportJobStatusRecord | null;
}> {
  const invalidatedAt = Date.now();
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    return { invalidatedAt, beforeArchive: null };
  }
  const loadedArchive =
    opts.existingArchive !== undefined
      ? opts.existingArchive
      : await loadJobStatusRecordFromS3(client, bucket, jobId).catch(() => null);
  if (!loadedArchive) {
    return { invalidatedAt, beforeArchive: null };
  }
  const beforeArchive: ImportJobStatusRecord = JSON.parse(JSON.stringify(loadedArchive));
  const updatedArchive: ImportJobStatusRecord = {
    ...JSON.parse(JSON.stringify(loadedArchive)),
    invalidatedAt,
    invalidatedReason: opts.reason,
    supersededByJobId: opts.supersededByJobId || null,
    invalidatedRunId: opts.runId || null,
  };
  await saveArchivedStatusRecord(client, bucket, updatedArchive);
  return { invalidatedAt, beforeArchive };
}

async function listScratchPlansFromS3(
  client: S3Client | null,
  bucket: string | undefined,
  maxPlans = 500,
  forceRefresh = false,
): Promise<ScratchPlanState[]> {
  if (!forceRefresh && scratchPlansListCache && scratchPlansListCache.expiresAt > Date.now()) {
    return scratchPlansListCache.plans.slice(0, maxPlans);
  }
  if (scratchPlansListInFlight) {
    const shared = await scratchPlansListInFlight;
    return shared.slice(0, maxPlans);
  }

  const run = (async (): Promise<ScratchPlanState[]> => {
    try {
      if (isImportNeonReady()) {
        const neonRes = await listImportJobPlansFromNeon<ScratchPlanState>(Math.max(1, maxPlans));
        if (neonRes.count > 0 || neonScratchPlansMigratedFromS3 || !client || !bucket) {
          neonScratchPlansMigratedFromS3 = true;
          scratchPlansListCache = {
            expiresAt: Date.now() + 20_000,
            plans: neonRes.plans,
          };
          return neonRes.plans;
        }
      }

      if (!client || !bucket) return [];

      const allPrefixes: string[] = [];
      let continuationToken: string | undefined;
      do {
        const listRes = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: `${SCRATCH_PREFIX}/`,
            Delimiter: "/",
            ContinuationToken: continuationToken,
          }),
        );
        for (const p of listRes.CommonPrefixes || []) {
          if (p.Prefix) allPrefixes.push(p.Prefix);
        }
        continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
      } while (continuationToken && allPrefixes.length < 1500);

      // Job IDs embed chronological base36 timestamps (imp_<ts36>_<rand>), so sort newest-first
      const sortedJobIds = allPrefixes
        .map((prefix) => prefix.replace(`${SCRATCH_PREFIX}/`, "").replace(/\/$/, ""))
        .filter((jobId) => SAFE_JOB_ID_RE.test(jobId) && !knownInvalidatedScratchJobIds.has(jobId))
        .sort((a, b) => b.localeCompare(a))
        .slice(0, Math.max(1, maxPlans));

      const plans: ScratchPlanState[] = [];
      const batchSize = 24;
      for (let i = 0; i < sortedJobIds.length; i += batchSize) {
        const batch = sortedJobIds.slice(i, i + batchSize);
        const loaded = await Promise.all(
          batch.map((jobId) =>
            s3ReadJson<ScratchPlanState>(client, bucket, scratchKey(jobId, "plan.json")).catch(
              () => null,
            ),
          ),
        );
        for (let idx = 0; idx < loaded.length; idx++) {
          const p = loaded[idx];
          const jobId = batch[idx];
          if (!p) continue;
          if (isImportNeonReady()) {
            const statusRec = buildJobStatusRecord(p, true);
            await saveImportJobInNeon({
              jobId: p.jobId,
              novelId: p.novelId,
              title: p.title,
              author: p.author,
              status: p.status,
              stage: p.stage,
              isReimport: Boolean(p.isReimport),
              progressPercent: p.progressPercent,
              completedChapters: p.completedChapterIndices?.length || 0,
              totalChapters: p.totalChapters || 0,
              actualCostUsd: p.actualCostUsd || 0,
              hasScratchCheckpoint: true,
              invalidatedAt: p.invalidatedAt ?? null,
              startedAt: p.startedAt,
              updatedAt: p.updatedAt,
              planJson: p,
              statusJson: statusRec,
            }).catch(() => {});
          }
          if (p.invalidatedAt) {
            knownInvalidatedScratchJobIds.add(jobId);
          } else {
            knownInvalidatedScratchJobIds.delete(jobId);
            plans.push(p);
          }
        }
      }
      if (isImportNeonReady()) {
        neonScratchPlansMigratedFromS3 = true;
      }
      scratchPlansListCache = {
        expiresAt: Date.now() + 30_000,
        plans,
      };
      return plans;
    } catch (err: any) {
      console.warn("[BookImportPipeline] listScratchPlansFromS3 warning:", err?.message || err);
      return scratchPlansListCache?.plans || [];
    } finally {
      scratchPlansListInFlight = null;
    }
  })();

  scratchPlansListInFlight = run;
  const all = await run;
  return all.slice(0, maxPlans);
}

interface RecoverableScratchMatchCriteria {
  novelId?: string;
  title?: string;
  author?: string;
  isReimport?: boolean;
}

interface BookJobIdentity {
  jobId?: string;
  novelId?: string;
  title?: string;
  author?: string;
}

function normalizeScratchBookMatchText(value?: string | null): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripSubtitleForBookMatch(value?: string | null): string {
  const raw = String(value || "").trim();
  const base = raw.split(/\s*(?::|;|—|–| - |\()\s*/)[0] || raw;
  return normalizeScratchBookMatchText(base);
}

function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function areAuthorsCompatibleForScratchMatch(
  a?: string | null,
  b?: string | null,
): boolean {
  const normA = normalizeScratchBookMatchText(a);
  const normB = normalizeScratchBookMatchText(b);
  if (!normA || !normB || normA === "unknown author" || normB === "unknown author") {
    return true;
  }
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    return true;
  }
  const tokensA = normA.split(" ").filter(Boolean);
  const tokensB = normB.split(" ").filter(Boolean);
  const surnameA = tokensA[tokensA.length - 1] || "";
  const surnameB = tokensB[tokensB.length - 1] || "";
  if (surnameA.length >= 3 && surnameB.length >= 3) {
    if (surnameA === surnameB) return true;
    if (surnameA.length >= 5 && surnameB.length >= 5) {
      if (boundedEditDistance(surnameA, surnameB, 2) <= 2) return true;
    }
  }
  return false;
}

function doBookJobsMatch(a: BookJobIdentity, b: BookJobIdentity): boolean {
  if (a.jobId && b.jobId && a.jobId === b.jobId) return true;

  const slugA = a.novelId?.trim() ? slugifyBookId(a.novelId.trim()) : "";
  const slugB = b.novelId?.trim() ? slugifyBookId(b.novelId.trim()) : "";
  if (slugA.length >= 2 && slugB.length >= 2 && slugA === slugB) {
    return true;
  }

  if (!areAuthorsCompatibleForScratchMatch(a.author, b.author)) {
    return false;
  }

  const titleSlugA = a.title?.trim() ? slugifyBookId(a.title.trim()) : "";
  const titleSlugB = b.title?.trim() ? slugifyBookId(b.title.trim()) : "";
  if (
    (titleSlugA.length >= 3 && slugB.length >= 3 && titleSlugA === slugB) ||
    (titleSlugB.length >= 3 && slugA.length >= 3 && titleSlugB === slugA)
  ) {
    return true;
  }

  const normA = normalizeScratchBookMatchText(a.title);
  const normB = normalizeScratchBookMatchText(b.title);
  if (normA.length >= 3 && normB.length >= 3 && normA === normB) {
    return true;
  }

  const baseA = stripSubtitleForBookMatch(a.title);
  const baseB = stripSubtitleForBookMatch(b.title);
  if (
    baseA.length >= 4 &&
    baseB.length >= 4 &&
    (baseA === baseB || normA === baseB || normB === baseA)
  ) {
    return true;
  }

  return false;
}

function groupBySameBook<T>(items: T[], getIdentity: (item: T) => BookJobIdentity): T[][] {
  const n = items.length;
  if (n <= 1) return n === 1 ? [[items[0]]] : [];
  const identities = items.map(getIdentity);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (doBookJobsMatch(identities[i], identities[j])) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, T[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let bucket = groups.get(root);
    if (!bucket) {
      bucket = [];
      groups.set(root, bucket);
    }
    bucket.push(items[i]);
  }
  return Array.from(groups.values());
}

function doesScratchPlanMatchBook(
  plan: ScratchPlanState,
  criteria: RecoverableScratchMatchCriteria,
): boolean {
  if (plan.status === "completed") return false;
  return doBookJobsMatch(
    {
      novelId: plan.novelId,
      title: plan.title,
      author: plan.author,
    },
    {
      novelId: criteria.novelId,
      title: criteria.title,
      author: criteria.author,
    },
  );
}

function isScratchPlanActivelyRunning(
  plan: ScratchPlanState,
  activeJobIds?: Set<string>,
): boolean {
  if (activeStepLocks.has(plan.jobId)) return true;
  if (activeJobIds && activeJobIds.has(plan.jobId)) return true;
  return Boolean(
    plan.status === "running" &&
      typeof plan.updatedAt === "number" &&
      Date.now() - plan.updatedAt < LIVE_SCRATCH_ACTIVITY_TTL_MS,
  );
}

function compareRecoverableScratchPlans(
  a: ScratchPlanState,
  b: ScratchPlanState,
  activeJobIds?: Set<string>,
): number {
  const aLive = isScratchPlanActivelyRunning(a, activeJobIds) ? 1 : 0;
  const bLive = isScratchPlanActivelyRunning(b, activeJobIds) ? 1 : 0;
  if (bLive !== aLive) return bLive - aLive;

  const aReview = a.status === "awaiting_review" ? 1 : 0;
  const bReview = b.status === "awaiting_review" ? 1 : 0;
  if (bReview !== aReview) return bReview - aReview;

  const aChapters =
    (Array.isArray(a.completedChapterIndices) ? a.completedChapterIndices.length : 0) +
    (Array.isArray(a.abridgedCompletedIndices) ? a.abridgedCompletedIndices.length : 0);
  const bChapters =
    (Array.isArray(b.completedChapterIndices) ? b.completedChapterIndices.length : 0) +
    (Array.isArray(b.abridgedCompletedIndices) ? b.abridgedCompletedIndices.length : 0);
  if (bChapters !== aChapters) return bChapters - aChapters;

  const aPct = Number(a.progressPercent || 0);
  const bPct = Number(b.progressPercent || 0);
  if (bPct !== aPct) return bPct - aPct;

  return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0);
}

function pickBestRecoverableScratchPlan(
  plans: ScratchPlanState[],
  criteria: RecoverableScratchMatchCriteria,
  excludeJobIds?: Set<string>,
  activeJobIds?: Set<string>,
): ScratchPlanState | null {
  const candidates = plans.filter(
    (p) => (!excludeJobIds || !excludeJobIds.has(p.jobId)) && doesScratchPlanMatchBook(p, criteria),
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareRecoverableScratchPlans(a, b, activeJobIds));
  return candidates[0];
}

async function deduplicateScratchPlansInS3(
  client: S3Client,
  bucket: string,
  opts?: { activeJobIds?: Set<string>; force?: boolean },
): Promise<number> {
  if (!opts?.force && Date.now() - lastScratchDedupAt < 30_000) {
    return 0;
  }
  if (scratchDedupInFlight) {
    return scratchDedupInFlight;
  }
  scratchDedupInFlight = (async () => {
    try {
      lastScratchDedupAt = Date.now();
      const plans = await listScratchPlansFromS3(client, bucket, 500);
      const nonCompleted = plans.filter((p) => p.status !== "completed");
      if (nonCompleted.length <= 1) return 0;

      const groups = groupBySameBook(nonCompleted, (p) => ({
        jobId: p.jobId,
        novelId: p.novelId,
        title: p.title,
        author: p.author,
      }));

      let removedCount = 0;
      for (const group of groups) {
        if (group.length <= 1) continue;
        group.sort((a, b) => compareRecoverableScratchPlans(a, b, opts?.activeJobIds));
        const keeper = group[0];
        for (const dup of group.slice(1)) {
          if (isScratchPlanActivelyRunning(dup, opts?.activeJobIds)) continue;
          await invalidateScratchAndArchivedJob(client, bucket, dup.jobId, {
            reason: "duplicate_book_scratch_dedup",
            supersededByJobId: keeper.jobId,
            existingPlan: dup,
          });
          removedCount += 1;
        }
        if (group.length > 1) {
          console.log(
            `[BookImportPipeline] Deduplicated S3 scratch jobs for "${keeper.title}" (${keeper.novelId}): kept ${keeper.jobId} (${keeper.progressPercent}%), soft-invalidated ${group.length - 1} duplicate(s).`,
          );
        }
      }
      return removedCount;
    } catch (err: any) {
      console.warn("[BookImportPipeline] deduplicateScratchPlansInS3 warning:", err?.message || err);
      return 0;
    } finally {
      scratchDedupInFlight = null;
    }
  })();
  return scratchDedupInFlight;
}

async function findRecoverableScratchJobInternal(
  deps: BookImportPipelineDeps,
  criteria: RecoverableScratchMatchCriteria,
): Promise<ImportJobSnapshot | null> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket) return null;
  const plans = await listScratchPlansFromS3(s3Client, bucket, 500);
  const match = pickBestRecoverableScratchPlan(plans, criteria);
  if (!match) return null;
  return buildSnapshotFromPlan(
    s3Client,
    bucket,
    match,
    match.status === "awaiting_review",
  );
}

async function findRecoverableScratchJobsForItemsInternal(
  deps: BookImportPipelineDeps,
  items: Array<{
    itemId: string;
    novelId?: string;
    title?: string;
    author?: string;
    isReimport?: boolean;
  }>,
  excludeJobIds?: Set<string>,
): Promise<Map<string, ImportJobSnapshot>> {
  const result = new Map<string, ImportJobSnapshot>();
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket || items.length === 0) return result;
  const plans = await listScratchPlansFromS3(s3Client, bucket, 500);
  const recoverablePlans = plans.filter((p) => p.status !== "completed");
  if (recoverablePlans.length === 0) return result;

  const claimed = new Set<string>(excludeJobIds ? Array.from(excludeJobIds) : []);
  for (const item of items) {
    const match = pickBestRecoverableScratchPlan(
      recoverablePlans,
      {
        novelId: item.novelId,
        title: item.title,
        author: item.author,
        isReimport: item.isReimport,
      },
      claimed,
    );
    if (!match) continue;
    claimed.add(match.jobId);
    const snap = await buildSnapshotFromPlan(
      s3Client,
      bucket,
      match,
      match.status === "awaiting_review",
    );
    result.set(item.itemId, snap);
  }
  return result;
}

async function buildSnapshotFromPlan(
  client: S3Client | null,
  bucket: string | undefined,
  plan: ScratchPlanState,
  includeCharactersForReview = false,
): Promise<ImportJobSnapshot> {
  let charSummaries: ImportReviewCharacterSummary[] = [];
  const generatedSpriteSet = new Set(plan.generatedSpriteIds || []);
  const existingSpriteSet = new Set(
    plan.isReimport && plan.reimportOptions?.preserveSpritesAndCharacterIds !== false
      ? plan.preservedSpriteIds || []
      : [],
  );
  if (
    includeCharactersForReview &&
    client &&
    bucket &&
    (plan.status === "awaiting_review" ||
      plan.stage === "awaiting_review" ||
      plan.stage === "voices" ||
      plan.stage === "sprites" ||
      plan.stage === "cover")
  ) {
    const chars = await s3ReadJson<Record<string, Character>>(
      client,
      bucket,
      scratchKey(plan.jobId, "characters.json"),
    ).catch(() => null);
    if (chars) {
      charSummaries = (Object.values(chars) as Character[]).map((c) => ({
        id: c.id,
        name: c.name,
        gender: c.gender === "female" ? "female" : "male",
        isMain: Boolean(c.isMain),
        voiceId: c.voiceId,
        voiceName: c.voiceName,
        hasSpriteDraft: generatedSpriteSet.has(c.id),
        hasExistingSprite: existingSpriteSet.has(c.id),
      }));
    }
  }

  const orderedChapterTitles: string[] = [];
  for (let i = 1; i <= plan.totalChapters; i++) {
    if (plan.chapterTitles[i]) orderedChapterTitles.push(plan.chapterTitles[i]);
  }

  const reviewDraft: ImportReviewDraft | null =
    plan.status === "awaiting_review" || plan.stage === "awaiting_review" || includeCharactersForReview
      ? {
          title: plan.title,
          author: plan.author,
          ...(plan.translatedBy ? { translatedBy: plan.translatedBy } : {}),
          year: plan.year,
          description: plan.description,
          shortOverview: plan.shortOverview,
          stylePrompt: plan.stylePrompt,
          accentColor: plan.accentColor,
          culture: plan.culture,
          genre: plan.genre,
          mood: plan.mood,
          greatestBooksScore: plan.greatestBooksScore,
          greatestAuthorScore: plan.greatestAuthorScore,
          goodreadsRating: plan.goodreadsRating,
          goodreadsUrl: plan.goodreadsUrl,
          ...(typeof plan.originalPageLength === "number" && plan.originalPageLength > 0
            ? { originalPageLength: plan.originalPageLength }
            : {}),
          ...(plan.wikidataId ? { wikidataId: plan.wikidataId } : {}),
          ...(plan.openLibraryWorkId ? { openLibraryWorkId: plan.openLibraryWorkId } : {}),
          ...(plan.wikipediaUrl ? { wikipediaUrl: plan.wikipediaUrl } : {}),
          hasCoverDraft: plan.hasCoverDraft,
          coverRevision: plan.coverRevision,
          coverCritic: plan.coverCritic,
          spriteRevision: plan.spriteRevision || 0,
          spritesGeneratedCount: (plan.generatedSpriteIds || []).length,
          spritesPreservedCount: (plan.skippedExistingSpriteIds || []).length,
          voiceAuditSummary: plan.voiceAuditSummary,
          validationReport: plan.validationReport,
          characters: charSummaries,
          chapterTitles: orderedChapterTitles,
        }
      : null;

  const planErrors = Array.isArray(plan.errors) ? plan.errors : [];
  const openErrors = planErrors.filter((e) => e.status === "open" && e.severity === "error");
  const openValidationErrors = openErrors.filter((e) => e.kind === "validation");

  return {
    jobId: plan.jobId,
    novelId: plan.novelId,
    ...(plan.queueItemId ? { queueItemId: plan.queueItemId } : {}),
    ...(plan.isReimport ? { isReimport: true } : {}),
    title: plan.title,
    author: plan.author,
    status: plan.status,
    stage: plan.stage,
    lastResumableStage: plan.lastResumableStage || plan.stage,
    stageLabel: plan.stageLabel,
    progressPercent: plan.progressPercent,
    resumeCount: plan.resumeCount || 0,
    completedChapters: plan.completedChapterIndices.length,
    abridgedCompletedChapters: plan.abridgedCompletedIndices.length,
    totalChapters: plan.totalChapters,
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
    error: plan.error,
    errors: planErrors.slice(0, 80),
    errorCount: openErrors.length,
    validationErrorCount: openValidationErrors.length,
    stageHistory: plan.stageHistory || {},
    validationReport: plan.validationReport || null,
    reviewDraft,
    result: null,
  };
}

// ============================================================================
// Server-Side Cached S3 Catalog Manifest (Instant Landing Load + ETag)
// ============================================================================

let neonCatalogMigratedFromS3 = false;

function buildCatalogManifestCacheEntry(
  records: ImportedCatalogRecord[],
  version: number,
  updatedAt?: string,
): CatalogManifestCache {
  const latestUpdatedAt =
    updatedAt ||
    records.reduce(
      (max, rec) => (rec.updatedAt && rec.updatedAt > max ? rec.updatedAt : max),
      "",
    ) ||
    new Date().toISOString();
  const payload: CatalogManifestPayload = {
    version,
    updatedAt: latestUpdatedAt,
    records,
  };
  const jsonBuffer = Buffer.from(JSON.stringify(payload), "utf8");
  const etag = `"${crypto.createHash("sha1").update(jsonBuffer).digest("hex").slice(0, 20)}"`;
  return {
    payload,
    jsonBuffer,
    etag,
    expiresAt: Date.now() + CATALOG_MANIFEST_TTL_MS,
  };
}

async function loadCatalogManifestFromS3(
  deps: BookImportPipelineDeps,
  forceRefresh = false,
): Promise<CatalogManifestCache> {
  if (!forceRefresh && catalogManifestCache && catalogManifestCache.expiresAt > Date.now()) {
    return catalogManifestCache;
  }

  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (isImportNeonReady()) {
    try {
      const neonRecords = await listImportedNovelsFromNeon();
      if (neonRecords.length > 0 || neonCatalogMigratedFromS3 || !client || !bucket) {
        neonCatalogMigratedFromS3 = true;
        const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
        catalogManifestCache = buildCatalogManifestCacheEntry(neonRecords, nextVersion);
        return catalogManifestCache;
      }
    } catch (err: any) {
      console.warn("[CatalogManifest] Failed to read imported_novels from Neon:", err?.message || err);
    }
  }

  let payload: CatalogManifestPayload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    records: [],
  };

  if (client && bucket) {
    try {
      const parsed = await s3ReadJson<CatalogManifestPayload>(
        client,
        bucket,
        CATALOG_MANIFEST_S3_KEY,
      );
      if (parsed && Array.isArray(parsed.records)) {
        payload = {
          version: typeof parsed.version === "number" ? parsed.version : 1,
          updatedAt:
            typeof parsed.updatedAt === "string"
              ? parsed.updatedAt
              : new Date().toISOString(),
          records: parsed.records,
        };
        if (isImportNeonReady() && payload.records.length > 0) {
          await bulkUpsertImportedNovelsInNeon(payload.records).catch((err) => {
            console.warn("[CatalogManifest] One-time S3->Neon backfill warning:", err?.message || err);
          });
        }
      }
      if (isImportNeonReady()) {
        neonCatalogMigratedFromS3 = true;
      }
    } catch (err: any) {
      console.warn("[CatalogManifest] Failed to read S3 manifest:", err?.message || err);
    }
  }

  catalogManifestCache = buildCatalogManifestCacheEntry(
    payload.records,
    payload.version,
    payload.updatedAt,
  );
  return catalogManifestCache;
}

let catalogManifestWriteChain: Promise<unknown> = Promise.resolve();

function withCatalogManifestWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = catalogManifestWriteChain.catch(() => {}).then(fn);
  catalogManifestWriteChain = next.catch(() => {});
  return next;
}

async function upsertCatalogManifestRecord(
  deps: BookImportPipelineDeps,
  record: ImportedCatalogRecord,
): Promise<boolean> {
  return withCatalogManifestWriteLock(async () => {
    if (isImportNeonReady()) {
      await upsertImportedNovelInNeon(record);
      neonCatalogMigratedFromS3 = true;
      void markImportQueueMatchingBookImportedInNeon({
        novelId: record.id,
        title: record.metadata?.title,
        author: record.metadata?.author,
      }).catch(() => {});
      const allRecords = await listImportedNovelsFromNeon();
      const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
      catalogManifestCache = buildCatalogManifestCacheEntry(allRecords, nextVersion);
      return true;
    }

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return false;

    const current = await loadCatalogManifestFromS3(deps, true);
    const filtered = current.payload.records.filter((r) => r.id !== record.id);
    const nextRecords = [record, ...filtered];
    const nextPayload: CatalogManifestPayload = {
      version: current.payload.version + 1,
      updatedAt: new Date().toISOString(),
      records: nextRecords,
    };
    const jsonBuffer = Buffer.from(JSON.stringify(nextPayload), "utf8");
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: CATALOG_MANIFEST_S3_KEY,
        Body: jsonBuffer,
        ContentType: "application/json; charset=utf-8",
        CacheControl: "no-cache",
      }),
    );
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextPayload.records,
      nextPayload.version,
      nextPayload.updatedAt,
    );
    return true;
  });
}

async function removeCatalogManifestRecord(
  deps: BookImportPipelineDeps,
  novelId: string,
): Promise<boolean> {
  return withCatalogManifestWriteLock(async () => {
    if (isImportNeonReady()) {
      await deleteImportedNovelFromNeon(novelId);
      const allRecords = await listImportedNovelsFromNeon();
      const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
      catalogManifestCache = buildCatalogManifestCacheEntry(allRecords, nextVersion);
      return true;
    }

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return false;

    const current = await loadCatalogManifestFromS3(deps, true);
    const nextRecords = current.payload.records.filter((r) => r.id !== novelId);
    const nextPayload: CatalogManifestPayload = {
      version: current.payload.version + 1,
      updatedAt: new Date().toISOString(),
      records: nextRecords,
    };
    const jsonBuffer = Buffer.from(JSON.stringify(nextPayload), "utf8");
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: CATALOG_MANIFEST_S3_KEY,
        Body: jsonBuffer,
        ContentType: "application/json; charset=utf-8",
        CacheControl: "no-cache",
      }),
    );
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextPayload.records,
      nextPayload.version,
      nextPayload.updatedAt,
    );
    return true;
  });
}

export async function loadImportedCatalogNovelsFromS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  forceRefresh = true,
): Promise<NovelMetadata[]> {
  const manifest = await loadCatalogManifestFromS3(
    deps as BookImportPipelineDeps,
    forceRefresh,
  );
  return manifest.payload.records
    .map((r) => r?.metadata)
    .filter((m): m is NovelMetadata => Boolean(m && m.id));
}

export async function loadImportedCatalogRecordsFromS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  forceRefresh = true,
): Promise<CatalogManifestPayload["records"]> {
  const manifest = await loadCatalogManifestFromS3(
    deps as BookImportPipelineDeps,
    forceRefresh,
  );
  return Array.isArray(manifest.payload.records) ? manifest.payload.records : [];
}

async function persistPatchedCatalogRecords(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  current: CatalogManifestCache,
  nextRecords: ImportedCatalogRecord[],
  changedRecords: ImportedCatalogRecord[],
): Promise<void> {
  if (isImportNeonReady()) {
    await bulkUpsertImportedNovelsInNeon(changedRecords);
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextRecords,
      current.payload.version + 1,
    );
    return;
  }
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!client || !bucket) return;
  const nextPayload: CatalogManifestPayload = {
    version: current.payload.version + 1,
    updatedAt: new Date().toISOString(),
    records: nextRecords,
  };
  const jsonBuffer = Buffer.from(JSON.stringify(nextPayload), "utf8");
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: CATALOG_MANIFEST_S3_KEY,
      Body: jsonBuffer,
      ContentType: "application/json; charset=utf-8",
      CacheControl: "no-cache",
    }),
  );
  catalogManifestCache = buildCatalogManifestCacheEntry(
    nextPayload.records,
    nextPayload.version,
    nextPayload.updatedAt,
  );
}

export async function patchImportedCatalogManifestTranslators(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  translatorsByNovelId: Map<string, string>,
): Promise<number> {
  if (translatorsByNovelId.size === 0) return 0;

  const current = await loadCatalogManifestFromS3(
    deps as BookImportPipelineDeps,
    true,
  );
  const changed: ImportedCatalogRecord[] = [];
  const nextRecords = current.payload.records.map((record) => {
    const nextTranslator = translatorsByNovelId.get(record.id);
    if (!nextTranslator || record.metadata?.translatedBy === nextTranslator) {
      return record;
    }
    const updated: ImportedCatalogRecord = {
      ...record,
      metadata: {
        ...record.metadata,
        translatedBy: nextTranslator,
      },
      updatedAt: new Date().toISOString(),
    };
    changed.push(updated);
    return updated;
  });

  if (changed.length === 0) return 0;
  await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
  return changed.length;
}

export async function patchImportedCatalogManifestOriginalPageLengths(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  pageLengthsByNovelId: Map<string, number>,
): Promise<number> {
  if (pageLengthsByNovelId.size === 0) return 0;

  const current = await loadCatalogManifestFromS3(
    deps as BookImportPipelineDeps,
    true,
  );
  const changed: ImportedCatalogRecord[] = [];
  const nextRecords = current.payload.records.map((record) => {
    const nextLength = pageLengthsByNovelId.get(record.id);
    if (!nextLength || record.metadata?.originalPageLength === nextLength) {
      return record;
    }
    const updated: ImportedCatalogRecord = {
      ...record,
      metadata: {
        ...record.metadata,
        originalPageLength: nextLength,
      },
      updatedAt: new Date().toISOString(),
    };
    changed.push(updated);
    return updated;
  });

  if (changed.length === 0) return 0;
  await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
  return changed.length;
}

export async function patchImportedCatalogManifestWorkAuthorityIds(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  authorityIdsByNovelId: Map<string, WorkAuthorityIds>,
): Promise<number> {
  if (authorityIdsByNovelId.size === 0) return 0;

  const current = await loadCatalogManifestFromS3(
    deps as BookImportPipelineDeps,
    true,
  );
  const changed: ImportedCatalogRecord[] = [];
  const nextRecords = current.payload.records.map((record) => {
    const incoming = authorityIdsByNovelId.get(record.id);
    if (!incoming) return record;

    const nextWikidataId =
      normalizeWikidataId(incoming.wikidataId) ??
      normalizeWikidataId(record.metadata?.wikidataId);
    const nextOpenLibraryWorkId =
      normalizeOpenLibraryWorkId(incoming.openLibraryWorkId) ??
      normalizeOpenLibraryWorkId(record.metadata?.openLibraryWorkId);

    const wikiChanged = Boolean(
      nextWikidataId && nextWikidataId !== record.metadata?.wikidataId,
    );
    const olChanged = Boolean(
      nextOpenLibraryWorkId &&
        nextOpenLibraryWorkId !== record.metadata?.openLibraryWorkId,
    );
    if (!wikiChanged && !olChanged) {
      return record;
    }

    const updated: ImportedCatalogRecord = {
      ...record,
      metadata: {
        ...record.metadata,
        ...(nextWikidataId ? { wikidataId: nextWikidataId } : {}),
        ...(nextOpenLibraryWorkId
          ? { openLibraryWorkId: nextOpenLibraryWorkId }
          : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    changed.push(updated);
    return updated;
  });

  if (changed.length === 0) return 0;
  await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
  return changed.length;
}

// ============================================================================
// S3-Backed Reimport Queue State & Comprehensive Clean-Out Helper
// ============================================================================

function defaultReimportQueueState(): ReimportQueueState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    customItems: [],
    dismissedIds: [],
    completedIds: {},
  };
}

let neonReimportQueueMigratedFromS3 = false;
let neonArchivedBooksMigratedFromS3 = false;

async function loadReimportQueueStateFromS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  forceRefresh = false,
): Promise<ReimportQueueState> {
  if (!forceRefresh && reimportQueueCache && reimportQueueCache.expiresAt > Date.now()) {
    return reimportQueueCache.state;
  }
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (isImportNeonReady()) {
    try {
      const fromNeon = await loadReimportQueueStateFromNeon();
      if (fromNeon || neonReimportQueueMigratedFromS3 || !client || !bucket) {
        neonReimportQueueMigratedFromS3 = true;
        const normalized: ReimportQueueState = fromNeon
          ? {
              version: 1,
              updatedAt: fromNeon.updatedAt,
              customItems: fromNeon.customItems.filter(
                (item): item is ReimportQueueCustomEntry =>
                  Boolean(item && typeof item.novelId === "string" && SAFE_NOVEL_ID_RE.test(item.novelId)),
              ),
              dismissedIds: fromNeon.dismissedIds.filter(
                (id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id),
              ),
              completedIds: fromNeon.completedIds || {},
            }
          : defaultReimportQueueState();
        reimportQueueCache = { state: normalized, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
        return normalized;
      }
    } catch (err: any) {
      console.warn("[ReimportQueue] Neon read warning:", err?.message || err);
    }
  }
  let state = defaultReimportQueueState();
  if (client && bucket) {
    const parsed = await s3ReadJson<Partial<ReimportQueueState>>(
      client,
      bucket,
      REIMPORT_QUEUE_S3_KEY,
    );
    if (parsed && typeof parsed === "object") {
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        customItems: Array.isArray(parsed.customItems)
          ? parsed.customItems.filter(
              (item): item is ReimportQueueCustomEntry =>
                Boolean(item && typeof item.novelId === "string" && SAFE_NOVEL_ID_RE.test(item.novelId)),
            )
          : [],
        dismissedIds: Array.isArray(parsed.dismissedIds)
          ? parsed.dismissedIds.filter((id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id))
          : [],
        completedIds:
          parsed.completedIds && typeof parsed.completedIds === "object" && !Array.isArray(parsed.completedIds)
            ? Object.fromEntries(
                Object.entries(parsed.completedIds).filter(
                  ([k, v]) => SAFE_NOVEL_ID_RE.test(k) && typeof v === "string",
                ),
              )
            : {},
      };
      if (isImportNeonReady()) {
        await saveReimportQueueStateInNeon(state).catch(() => {});
      }
    }
    if (isImportNeonReady()) {
      neonReimportQueueMigratedFromS3 = true;
    }
  }
  reimportQueueCache = { state, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
  return state;
}

async function saveReimportQueueStateToS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  state: ReimportQueueState,
): Promise<ReimportQueueState> {
  const next: ReimportQueueState = {
    ...state,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  if (isImportNeonReady()) {
    await saveReimportQueueStateInNeon(next);
    neonReimportQueueMigratedFromS3 = true;
  } else {
    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (client && bucket) {
      await s3WriteJson(client, bucket, REIMPORT_QUEUE_S3_KEY, next);
    }
  }
  reimportQueueCache = { state: next, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
  return next;
}

function defaultArchivedBooksState(): ArchivedBooksState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    archivedIds: [],
    archivedAt: {},
  };
}

async function loadArchivedBooksStateFromS3(
  s3Deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  forceRefresh = false,
): Promise<ArchivedBooksState> {
  if (!forceRefresh && archivedBooksCache && archivedBooksCache.expiresAt > Date.now()) {
    return archivedBooksCache.state;
  }
  const client = s3Deps.getS3Client();
  const bucket = s3Deps.getS3Bucket();
  if (isImportNeonReady()) {
    try {
      const fromNeon = await loadArchivedBooksStateFromNeon();
      if (fromNeon || neonArchivedBooksMigratedFromS3 || !client || !bucket) {
        neonArchivedBooksMigratedFromS3 = true;
        const normalized = fromNeon ?? defaultArchivedBooksState();
        archivedBooksCache = { state: normalized, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
        return normalized;
      }
    } catch (err: any) {
      console.warn("[ArchivedBooks] Neon read warning:", err?.message || err);
    }
  }
  let state = defaultArchivedBooksState();
  if (client && bucket) {
    const parsed = await s3ReadJson<Partial<ArchivedBooksState>>(
      client,
      bucket,
      ARCHIVED_BOOKS_S3_KEY,
    );
    if (parsed && typeof parsed === "object") {
      const archivedIds = Array.isArray(parsed.archivedIds)
        ? Array.from(
            new Set(
              parsed.archivedIds.filter(
                (id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id),
              ),
            ),
          )
        : [];
      const archivedAt =
        parsed.archivedAt && typeof parsed.archivedAt === "object" && !Array.isArray(parsed.archivedAt)
          ? Object.fromEntries(
              Object.entries(parsed.archivedAt).filter(
                ([k, v]) => SAFE_NOVEL_ID_RE.test(k) && typeof v === "string",
              ),
            )
          : {};
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        archivedIds,
        archivedAt,
      };
      if (isImportNeonReady() && state.archivedIds.length > 0) {
        await saveArchivedBooksStateInNeon(state).catch(() => {});
      }
    }
    if (isImportNeonReady()) {
      neonArchivedBooksMigratedFromS3 = true;
    }
  }
  archivedBooksCache = { state, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
  return state;
}

async function saveArchivedBooksStateToS3(
  s3Deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  state: ArchivedBooksState,
): Promise<ArchivedBooksState> {
  const next: ArchivedBooksState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    archivedIds: Array.from(
      new Set(state.archivedIds.filter((id) => SAFE_NOVEL_ID_RE.test(id))),
    ),
    archivedAt: state.archivedAt,
  };
  if (isImportNeonReady()) {
    await saveArchivedBooksStateInNeon(next);
    neonArchivedBooksMigratedFromS3 = true;
  } else {
    const client = s3Deps.getS3Client();
    const bucket = s3Deps.getS3Bucket();
    if (client && bucket) {
      await s3WriteJson(client, bucket, ARCHIVED_BOOKS_S3_KEY, next);
    }
  }
  archivedBooksCache = { state: next, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
  return next;
}

export async function getArchivedBookIdsSet(
  s3Deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
): Promise<Set<string>> {
  try {
    const state = await loadArchivedBooksStateFromS3(s3Deps, false);
    return new Set(state.archivedIds);
  } catch {
    return new Set();
  }
}

let reimportQueueWriteChain: Promise<unknown> = Promise.resolve();

function withReimportQueueWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = reimportQueueWriteChain.catch(() => {}).then(fn);
  reimportQueueWriteChain = next.catch(() => {});
  return next;
}

export async function markReimportCompletedInS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  novelId: string,
  matchHints?: { queueItemId?: string | null; title?: string | null },
): Promise<void> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) return;
  const targetQueueId = matchHints?.queueItemId?.trim() || "";
  const targetNormTitle = (matchHints?.title || "").trim().toLowerCase();
  return withReimportQueueWriteLock(async () => {
    try {
      const state = await loadReimportQueueStateFromS3(deps, true);
      const next: ReimportQueueState = {
        ...state,
        customItems: state.customItems.filter((item) => {
          if (item.novelId === novelId) return false;
          if (targetQueueId && item.queueItemId && item.queueItemId === targetQueueId) return false;
          if (
            targetNormTitle &&
            item.category === "Error" &&
            item.title &&
            item.title.trim().toLowerCase() === targetNormTitle
          ) {
            return false;
          }
          return true;
        }),
        dismissedIds: state.dismissedIds.filter((id) => id !== novelId),
        completedIds: {
          ...state.completedIds,
          [novelId]: new Date().toISOString(),
        },
      };
      await saveReimportQueueStateToS3(deps, next);
    } catch (err: any) {
      console.warn(`[ReimportQueue] Failed to mark "${novelId}" as completed:`, err?.message || err);
    }
  });
}

export interface ReimportQueueBulkEntryInput {
  novelId: string;
  severity?: ReimportSeverity;
  category?: ReimportQueueCustomEntry["category"];
  reason: string;
  recommendedBookMode?: ImportBookMode;
  title?: string;
  author?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  errorCategory?: HeadlessErrorCategory;
}

export interface ReimportQueueBulkUpsertResult {
  totalRequested: number;
  newlyAddedCount: number;
  updatedExistingCount: number;
  invalidCount: number;
  totalCustomItems: number;
  totalPendingItems: number;
  updatedAt: string;
}

const REIMPORT_SEVERITY_RANK: Record<ReimportSeverity, number> = {
  critical: 0,
  high: 1,
  standard: 2,
};

const GENERIC_MANUAL_REIMPORT_REASON =
  "Queued manually for clean reimport under the latest architecture.";

export async function bulkUpsertReimportQueueInS3(
  deps: Pick<BookImportPipelineDeps, "getS3Client" | "getS3Bucket">,
  entries: ReimportQueueBulkEntryInput[],
  options?: { preserveHigherSeverity?: boolean },
): Promise<ReimportQueueBulkUpsertResult> {
  const preserveHigherSeverity = options?.preserveHigherSeverity !== false;
  return withReimportQueueWriteLock(async () => {
    const state = await loadReimportQueueStateFromS3(deps, true);
    const seedById = new Map(REIMPORT_CANDIDATE_SEEDS.map((s) => [s.novelId, s]));
    const dismissedSet = new Set(state.dismissedIds);
    const nextCompleted: Record<string, string> = { ...state.completedIds };
    const customById = new Map<string, ReimportQueueCustomEntry>(
      state.customItems.map((item) => [item.novelId, item]),
    );

    const existingPendingIds = new Set<string>();
    for (const seed of REIMPORT_CANDIDATE_SEEDS) {
      if (!dismissedSet.has(seed.novelId) && !state.completedIds[seed.novelId]) {
        existingPendingIds.add(seed.novelId);
      }
    }
    for (const custom of state.customItems) {
      if (!dismissedSet.has(custom.novelId) && !state.completedIds[custom.novelId]) {
        existingPendingIds.add(custom.novelId);
      }
    }

    const nowIso = new Date().toISOString();
    let newlyAddedCount = 0;
    let updatedExistingCount = 0;
    let invalidCount = 0;

    for (const raw of entries) {
      const novelId = String(raw?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        invalidCount += 1;
        continue;
      }

      const requestedSeverity: ReimportSeverity =
        raw.severity === "critical" || raw.severity === "high" ? raw.severity : "standard";
      const requestedCategory: ReimportQueueCustomEntry["category"] =
        raw.category || "Manual Reimport";
      const requestedReason = String(raw.reason || "").trim().slice(0, 400);
      const requestedMode = raw.recommendedBookMode
        ? normalizeBookMode(raw.recommendedBookMode)
        : undefined;

      const existingCustom = customById.get(novelId);
      const existingSeed = seedById.get(novelId);
      const wasActivePending = existingPendingIds.has(novelId);

      let finalSeverity = requestedSeverity;
      if (preserveHigherSeverity && wasActivePending) {
        const existingSev = existingCustom?.severity ?? existingSeed?.severity;
        if (existingSev && REIMPORT_SEVERITY_RANK[existingSev] < REIMPORT_SEVERITY_RANK[finalSeverity]) {
          finalSeverity = existingSev;
        }
      }

      let finalReason = requestedReason || GENERIC_MANUAL_REIMPORT_REASON;
      if (wasActivePending) {
        const existingReason = (existingCustom?.reason || existingSeed?.reason || "").trim();
        const isGeneric =
          !existingReason ||
          existingReason === GENERIC_MANUAL_REIMPORT_REASON ||
          existingReason.includes("Unabridged adaptation is ");
        if (!isGeneric && requestedReason && !existingReason.includes(requestedReason)) {
          finalReason = `${existingReason} · ${requestedReason}`.slice(0, 400);
        }
      }

      dismissedSet.delete(novelId);
      delete nextCompleted[novelId];

      const cleanTitle =
        typeof raw.title === "string" && raw.title.trim()
          ? raw.title.trim().slice(0, 240)
          : existingCustom?.title;
      const cleanAuthor =
        typeof raw.author === "string" && raw.author.trim()
          ? raw.author.trim().slice(0, 180)
          : existingCustom?.author;
      const cleanYear =
        typeof raw.year === "string" && raw.year.trim()
          ? raw.year.trim().slice(0, 40)
          : existingCustom?.year;
      const cleanSourceUrl =
        typeof raw.sourceUrl === "string" && /^https?:\/\/.+/.test(raw.sourceUrl.trim())
          ? raw.sourceUrl.trim().slice(0, 600)
          : existingCustom?.sourceUrl;
      const cleanQueueItemId =
        typeof raw.queueItemId === "string" && raw.queueItemId.trim()
          ? raw.queueItemId.trim().slice(0, 128)
          : existingCustom?.queueItemId;
      const cleanErrorCategory: HeadlessErrorCategory | undefined =
        raw.errorCategory === "source_not_found" || raw.errorCategory === "in_process_error"
          ? raw.errorCategory
          : existingCustom?.errorCategory;

      customById.set(novelId, {
        novelId,
        severity: finalSeverity,
        category: requestedCategory,
        reason: finalReason,
        ...(requestedMode
          ? { recommendedBookMode: requestedMode }
          : existingCustom?.recommendedBookMode
            ? { recommendedBookMode: existingCustom.recommendedBookMode }
            : existingSeed?.recommendedBookMode
              ? { recommendedBookMode: existingSeed.recommendedBookMode }
              : {}),
        ...(cleanTitle ? { title: cleanTitle } : {}),
        ...(cleanAuthor ? { author: cleanAuthor } : {}),
        ...(cleanYear ? { year: cleanYear } : {}),
        ...(cleanSourceUrl ? { sourceUrl: cleanSourceUrl } : {}),
        ...(cleanQueueItemId ? { queueItemId: cleanQueueItemId } : {}),
        ...(cleanErrorCategory ? { errorCategory: cleanErrorCategory } : {}),
        addedAt: nowIso,
      });

      if (wasActivePending) {
        updatedExistingCount += 1;
      } else {
        newlyAddedCount += 1;
        existingPendingIds.add(novelId);
      }
    }

    const nextState = await saveReimportQueueStateToS3(deps, {
      ...state,
      customItems: Array.from(customById.values()),
      dismissedIds: Array.from(dismissedSet),
      completedIds: nextCompleted,
    });

    const finalPendingIds = new Set<string>();
    const finalDismissed = new Set(nextState.dismissedIds);
    for (const seed of REIMPORT_CANDIDATE_SEEDS) {
      if (!finalDismissed.has(seed.novelId) && !nextState.completedIds[seed.novelId]) {
        finalPendingIds.add(seed.novelId);
      }
    }
    for (const custom of nextState.customItems) {
      if (!finalDismissed.has(custom.novelId) && !nextState.completedIds[custom.novelId]) {
        finalPendingIds.add(custom.novelId);
      }
    }

    return {
      totalRequested: entries.length,
      newlyAddedCount,
      updatedExistingCount,
      invalidCount,
      totalCustomItems: nextState.customItems.length,
      totalPendingItems: finalPendingIds.size,
      updatedAt: nextState.updatedAt,
    };
  });
}

async function deleteAllS3KeysUnderPrefix(
  s3Client: S3Client,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const deleted: string[] = [];
  let continuationToken: string | undefined;
  do {
    const listRes = await s3Client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
    );
    const keys = (listRes.Contents || [])
      .map((obj) => obj.Key)
      .filter((k): k is string => Boolean(k));
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      if (batch.length === 0) continue;
      await s3Client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
      deleted.push(...batch);
    }
    continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
  } while (continuationToken);
  return deleted;
}

export interface CleanBookResult {
  novelId: string;
  deletedS3Count: number;
  deletedS3KeysSample: string[];
  deletedScratchJobs: number;
  voiceRegistryCleaned: boolean;
  searchIndexCleaned: boolean;
  manifestCleaned: boolean;
}

async function cleanExistingBookAssets(
  deps: BookImportPipelineDeps,
  novelId: string,
  options?: {
    cleanCover?: boolean;
    cleanAssignmentsAndAudio?: boolean;
    cleanSearchDb?: boolean;
    excludeScratchJobId?: string;
  },
): Promise<CleanBookResult> {
  const cleanCover = options?.cleanCover !== false;
  const cleanAssignmentsAndAudio = options?.cleanAssignmentsAndAudio !== false;
  const cleanSearchDb = options?.cleanSearchDb !== false;

  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  const deletedKeys: string[] = [];
  let deletedScratchJobs = 0;
  let voiceRegistryCleaned = false;
  let searchIndexCleaned = false;
  let manifestCleaned = false;

  if (s3Client && bucket) {
    // 1. Delete old novel datasets (novel-data/<novelId>/*)
    deletedKeys.push(
      ...(await deleteAllS3KeysUnderPrefix(s3Client, bucket, `novel-data/${novelId}/`)),
    );

    // 2. Delete stale scene assignments, audio caches, sprites, and fallback images
    if (cleanAssignmentsAndAudio) {
      deletedKeys.push(
        ...(await deleteAllS3KeysUnderPrefix(s3Client, bucket, `novels/${novelId}/`)),
      );
      deletedKeys.push(
        ...(await deleteAllS3KeysUnderPrefix(
          s3Client,
          bucket,
          `backgrounds/fallbacks/${novelId}/`,
        )),
      );
    }

    // 3. Delete old cover art & thumbnails when regenerating covers (or deleting book)
    if (cleanCover) {
      const coverKeys = [
        `covers/${novelId}.jpg`,
        `covers/thumbs/${novelId}.jpg`,
      ];
      for (const key of coverKeys) {
        try {
          await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
          deletedKeys.push(key);
        } catch {
          // Ignore missing keys
        }
      }
    }

    // 4. Clean stale S3 scratch workspaces for the same novelId
    try {
      const existingScratchPlans = await listScratchPlansFromS3(s3Client, bucket);
      for (const oldPlan of existingScratchPlans) {
        if (
          oldPlan.novelId === novelId &&
          oldPlan.jobId !== options?.excludeScratchJobId
        ) {
          await deleteScratchFolder(s3Client, bucket, oldPlan.jobId);
          recentCompletedJobs.delete(oldPlan.jobId);
          deletedScratchJobs += 1;
        }
      }
    } catch {
      // Non-fatal
    }

    // 5. Remove stale voice assignments for novelId from metadata/all_voice_assignments.json
    try {
      const registry = await s3ReadJson<Record<string, unknown>>(
        s3Client,
        bucket,
        VOICE_REGISTRY_S3_KEY,
      );
      if (
        registry &&
        typeof registry === "object" &&
        !Array.isArray(registry) &&
        Object.prototype.hasOwnProperty.call(registry, novelId)
      ) {
        delete registry[novelId];
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: VOICE_REGISTRY_S3_KEY,
            Body: Buffer.from(JSON.stringify(registry, null, 2), "utf8"),
            ContentType: "application/json; charset=utf-8",
            CacheControl: "no-cache",
          }),
        );
        voiceRegistryCleaned = true;
      }
    } catch (err: any) {
      console.warn(`[ReimportClean] Could not clean voice registry for "${novelId}":`, err?.message || err);
    }

    // 6. Remove old dynamic catalog manifest entry
    try {
      await removeCatalogManifestRecord(deps, novelId);
      manifestCleaned = true;
    } catch {
      // Non-fatal
    }
  }

  // 7. Delete old Cloud SQL unified search index rows (passages, sections, characters, book)
  if (cleanSearchDb && isSqlConfigured()) {
    const res = await deleteBookFromSearchDb(novelId);
    searchIndexCleaned = res.deleted;
  }

  // 8. Invalidate server-side S3 LRU caches
  deps.invalidateS3NovelDataCache(`novel-data/${novelId}/`);
  deps.invalidateNovelAssetsBundleCache?.(novelId);
  if (cleanCover) {
    deps.invalidateS3CoverCache(`covers/${novelId}`);
    deps.invalidateS3CoverCache(`covers/thumbs/${novelId}`);
  }

  return {
    novelId,
    deletedS3Count: deletedKeys.length,
    deletedS3KeysSample: deletedKeys.slice(0, 12),
    deletedScratchJobs,
    voiceRegistryCleaned,
    searchIndexCleaned,
    manifestCleaned,
  };
}

// ============================================================================
// Gemini Helpers & Chapter Structuring / Repair / Cover Helpers
// ============================================================================

function recordGeminiUsageOnPlan(plan: ScratchPlanState, usageMetadata: any): void {
  if (!usageMetadata) return;
  if (typeof usageMetadata.promptTokenCount === "number") {
    plan.actualUsage.textInputTokens += usageMetadata.promptTokenCount;
  }
  if (typeof usageMetadata.candidatesTokenCount === "number") {
    plan.actualUsage.textOutputTokens += usageMetadata.candidatesTokenCount;
  }
  if (typeof usageMetadata.thoughtsTokenCount === "number") {
    plan.actualUsage.textThinkingTokens += usageMetadata.thoughtsTokenCount;
  }
  plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
}

const DEFAULT_IMPORT_GEMINI_TIMEOUT_MS = 120_000;

async function callGeminiWithRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  costContext?: ApiCostCallContext,
  timeoutMs = DEFAULT_IMPORT_GEMINI_TIMEOUT_MS,
): Promise<T> {
  const invoke = () =>
    costContext ? withApiCostContext(costContext, operation) : operation();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    assertImportQuotaNotHalted();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const callPromise = invoke();
      if (timeoutMs > 0) {
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              Object.assign(
                new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s`),
                { status: 504 },
              ),
            );
          }, timeoutMs);
          timer.unref?.();
        });
        return await raceWithImportAbort(Promise.race([callPromise, timeoutPromise]));
      }
      return await raceWithImportAbort(callPromise);
    } catch (err: any) {
      lastErr = err;
      if (isImportQuotaHaltError(err)) {
        throw err;
      }
      if (isCreditOrQuotaError(err)) {
        const event = tripImportQuotaHalt({ provider: "Gemini", err });
        throw new ImportQuotaHaltError(event);
      }
      assertImportQuotaNotHalted();
      const status = Number(err?.status || err?.code || 0);
      const retriable =
        status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 0;
      if (!retriable || attempt >= maxAttempts) {
        throw err;
      }
      await raceWithImportAbort(new Promise((r) => setTimeout(r, attempt * 1500)));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr;
}

function appendPlanLog(plan: ScratchPlanState, message: string): void {
  const ts = new Date().toLocaleTimeString("en-US", { hour12: false });
  plan.logs.push(`[${ts}] ${message}`);
  if (plan.logs.length > 2000) {
    plan.logs.splice(0, plan.logs.length - 2000);
  }
  plan.updatedAt = Date.now();
}

function splitChapterIntoChunks(text: string, maxChars = MAX_CHAPTER_CHUNK_CHARS): string[] {
  if (text.length <= maxChars) return [text];
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
  const chunks: string[] = [];
  let buf: string[] = [];
  let len = 0;
  for (const para of paragraphs) {
    if (len > 0 && len + para.length > maxChars) {
      chunks.push(buf.join("\n\n"));
      buf = [];
      len = 0;
    }
    if (para.length > maxChars) {
      for (let i = 0; i < para.length; i += maxChars) {
        chunks.push(para.slice(i, i + maxChars));
      }
    } else {
      buf.push(para);
      len += para.length + 2;
    }
  }
  if (buf.length > 0) chunks.push(buf.join("\n\n"));
  return chunks;
}

function enforceSceneSizeCap(
  scenes: Scene[],
  chapterId: number,
  maxDialogsPerScene: number = VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
): Scene[] {
  const result: Scene[] = [];
  for (const scene of scenes) {
    const dialogue = Array.isArray(scene.dialogue)
      ? scene.dialogue.filter((d) => d && typeof d.text === "string" && d.text.trim().length > 0)
      : [];
    if (dialogue.length === 0) continue;

    if (dialogue.length <= maxDialogsPerScene) {
      result.push({
        ...scene,
        id: `ch${chapterId}-s${result.length}`,
        background: scene.background || "default",
        dialogue,
      });
    } else {
      const numParts = Math.ceil(dialogue.length / maxDialogsPerScene);
      const chunkSize = Math.ceil(dialogue.length / numParts);
      for (let i = 0; i < dialogue.length; i += chunkSize) {
        const slice = dialogue.slice(i, i + chunkSize);
        result.push({
          ...scene,
          id: `ch${chapterId}-s${result.length}`,
          title: i === 0 ? scene.title : `${scene.title} — Deepening`,
          background: scene.background || "default",
          dialogue: slice,
        });
      }
    }
  }
  return result;
}

function countRuntimeDialogs(chapters: Chapter[], hideChapterNumbering?: boolean): {
  dialogCount: number;
  bookPages: number;
  structureHash: string;
} {
  const prepared = prepareRuntimeChapters(chapters, hideChapterNumbering);
  let dialogCount = 0;
  let totalWords = 0;
  for (const ch of prepared) {
    for (const sc of ch.scenes || []) {
      for (const line of sc.dialogue || []) {
        dialogCount += 1;
        totalWords += countWords(line.text || "");
      }
    }
  }
  const bookPages = Math.max(1, Math.round(totalWords / 250));
  const structureHash = computeNovelStructureHash(prepared);
  return { dialogCount, bookPages, structureHash };
}

function resolveNextStageAfter(
  current: ScratchPlanState["stage"],
  options: ImportPipelineOptions,
): ScratchPlanState["stage"] {
  const mappedCurrent: HarnessPipelineStage =
    current === "awaiting_review"
      ? "review"
      : current === "publishing" || current === "completed" || current === "failed" || current === "cancelled"
        ? "publish"
        : current;
  const next = resolveNextHarnessStage(mappedCurrent, options);
  if (next === "review") return "awaiting_review";
  if (next === "publish") return "publishing";
  return next;
}

function dialogueItemSchema(includeModernText: boolean) {
  return {
    type: Type.OBJECT,
    properties: {
      characterId: { type: Type.STRING },
      text: { type: Type.STRING },
      ...(includeModernText ? { modernText: { type: Type.STRING } } : {}),
      emotion: { type: Type.STRING },
    },
    required: includeModernText ? ["characterId", "text", "modernText"] : ["characterId", "text"],
  };
}

function parseAdaptationOutlineFromSynopsis(
  synopsis: string,
): Array<{ title: string; focus: string }> {
  if (!synopsis || !synopsis.trim()) return [];
  const results: Array<{ title: string; focus: string }> = [];
  const lines = synopsis.split(/\r?\n/);
  let inChapterArc = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^Chapter Arc:/i.test(line)) {
      inChapterArc = true;
      continue;
    }
    if (inChapterArc && /^[A-Z][A-Za-z\s&]+:$/.test(line)) {
      break;
    }
    const match = line.match(/^\d+\.\s+(.+?)\s+[—–-]\s+(.+)$/);
    if (match && (inChapterArc || results.length > 0)) {
      results.push({
        title: match[1].trim(),
        focus: match[2].trim(),
      });
    } else if (inChapterArc && /^\d+\.\s+(.+)$/.test(line)) {
      const m2 = line.match(/^\d+\.\s+(.+)$/);
      if (m2) {
        results.push({
          title: m2[1].trim(),
          focus: "",
        });
      }
    }
  }
  return results;
}

async function generateOneStructuredChapter(params: {
  gAI: GoogleGenAI;
  plan: ScratchPlanState;
  characters: Record<string, Character>;
  rawChapter: RawSplitChapter;
  chapterIndex: number;
  adaptationSynopsis?: string;
  repairFeedback?: string;
}): Promise<Chapter> {
  const { gAI, plan, characters, rawChapter, chapterIndex, adaptationSynopsis, repairFeedback } = params;
  const chapterId = chapterIndex + 1;
  const mode = plan.options.bookMode;
  const isVerse = mode === "early_modern_verse";
  const isAdaptation = mode === "editorial_adaptation";
  const charListText = Object.values(characters)
    .map((c) => `${c.id}: ${c.name}`)
    .join(", ");

  const collectedScenes: Scene[] = [];
  let refinedChapterTitle = rawChapter.title;

  if (isAdaptation) {
    const synopsisFull = String(adaptationSynopsis || "").slice(0, ADAPTATION_BOUNDS.maxSynopsisChars);
    const parsedBeats = parseAdaptationOutlineFromSynopsis(synopsisFull);
    const currentBeat = parsedBeats[chapterIndex];
    const prevBeat = chapterIndex > 0 ? parsedBeats[chapterIndex - 1] : undefined;
    const nextBeat = chapterIndex + 1 < parsedBeats.length ? parsedBeats[chapterIndex + 1] : undefined;

    const priorContinuityEntries = Object.entries(plan.adaptationContinuity || {})
      .map(([k, v]) => [Number(k), v] as const)
      .filter(([num, text]) => Number.isFinite(num) && num < chapterId && Boolean(text?.trim()))
      .sort((a, b) => a[0] - b[0]);
    const priorContinuityText =
      priorContinuityEntries.length > 0
        ? priorContinuityEntries
            .slice(-10)
            .map(([num, text]) => `Movement ${num} (${plan.chapterTitles[num] || "Prior"}): ${text}`)
            .join("\n")
        : "";

    const lengthPlan = computeAdaptationLengthPlan(plan.originalPageLength, plan.totalChapters);
    const targetScenes = lengthPlan.targetScenesPerChapter;
    const minScenes = lengthPlan.minScenesPerChapter;
    const maxScenes = lengthPlan.maxScenesPerChapter;
    const scaleNote = lengthPlan.originalPageLength
      ? `TARGET LENGTH SCALE: The original published work is ${lengthPlan.originalPageLength} print pages; this full adaptation targets ~${lengthPlan.targetPages} adapted book pages (~${lengthPlan.targetWords.toLocaleString()} words — 50% of the original print length), so this chapter should carry ~${lengthPlan.targetWordsPerChapter.toLocaleString()} words across ${targetScenes} distinct scenes.`
      : `TARGET LENGTH SCALE: Aim for ~${lengthPlan.targetWordsPerChapter.toLocaleString()} words across ${targetScenes} distinct scenes in this chapter.`;

    // PASS 1: Chapter Scene Blueprint (plans scaled distinct, non-repetitive dramatic scenes + continuity beat)
    const blueprintPrompt = `Plan Chapter ${chapterId} of ${plan.totalChapters} for a MAXIMALLY EXPANDED, ORIGINAL, DISCLOSED editorial visual-novel adaptation inspired by "${plan.title}" by ${plan.author} (${plan.year}).

${scaleNote}

CRITICAL COPYRIGHT, SAFETY & STRUCTURE RULES:
1. NEVER quote or reproduce verbatim prose, catchphrases, or dialogue from any copyrighted edition. Design fresh, original dramatized scenes that explore the story's dramatic arc, atmosphere, relationships, and themes.
2. CONTENT SAFETY & LITERARY RESTRAINT: Treat difficult adult themes (violence, trauma, systemic injustice, grief) with dignified, non-graphic literary restraint; NEVER depict sexual exploitation or abuse of minors.
3. Provide a vivid, numeral-free thematic chapterTitle (ZERO digits, NO "Chapter", NO Roman numerals, NO standalone uppercase "I").
4. Design ${targetScenes} distinct, escalating scenes (strictly between ${minScenes} and ${maxScenes} scenes). Each scene MUST advance the plot, deepen character conflict, or reveal new emotional/thematic stakes in a distinct setting or moment — ZERO filler or repetitive recaps.
5. Every scene title must be specific, vivid, and numeral-free (never generic placeholders like "Opening Passage" or "Continuation"), and include a short semantic snake_case "background" key (e.g., "farmhouse_porch", "harbor_dusk") matching the setting.
6. Pick featuredCharacters strictly from [${charListText}].
7. Write a concise 2-sentence "continuitySummary" capturing concrete plot developments, emotional shifts, and unresolved threads at the end of this chapter so subsequent chapters maintain seamless continuity.

${currentBeat ? `Assigned Movement Beat for Chapter ${chapterId}:\nTitle Hint: ${currentBeat.title}\nDramatic Focus: ${currentBeat.focus}` : `Working Movement Title: ${rawChapter.title}`}
${prevBeat ? `Preceding Movement (${chapterId - 1}): ${prevBeat.title} — ${prevBeat.focus}` : ""}
${nextBeat ? `Upcoming Movement (${chapterId + 1}): ${nextBeat.title} — ${nextBeat.focus}` : ""}
${priorContinuityText ? `\nRolling Story Continuity So Far:\n${priorContinuityText}` : ""}
${plan.preservedBespokeThemeKeys && plan.preservedBespokeThemeKeys.length > 0 ? `\nPRESERVED BESPOKE BACKGROUND KEYS (strongly prefer reusing the best-matching key from this list for each scene's "background" so existing S3 illustrations stay linked): [${plan.preservedBespokeThemeKeys.join(", ")}]` : ""}
${synopsisFull ? `\nFull Adaptation Reference Brief:\n${synopsisFull.slice(0, 10_000)}` : ""}
${repairFeedback ? `\nTARGETED REPAIR REQUIREMENTS (fix ALL of these issues):\n${repairFeedback}` : ""}`;

    const blueprintResp = await callGeminiWithRetry(
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: blueprintPrompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              chapterTitle: { type: Type.STRING },
              continuitySummary: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    background: { type: Type.STRING },
                    backgroundDescription: { type: Type.STRING },
                    precedence: { type: Type.STRING },
                    featuredCharacters: { type: Type.ARRAY, items: { type: Type.STRING } },
                    beatGoal: { type: Type.STRING },
                  },
                  required: ["title", "background", "backgroundDescription", "precedence", "beatGoal"],
                },
              },
            },
              required: ["chapterTitle", "continuitySummary", "scenes"],
            },
          },
        }),
      3,
      {
        module: "Book Import Pipeline",
        purpose: "Original Adaptation Blueprint",
        callType: "text",
        novelId: plan.novelId,
      },
    );
    recordGeminiUsageOnPlan(plan, blueprintResp.usageMetadata);
    const blueprint = JSON.parse(blueprintResp.text || "{}");

    if (typeof blueprint.chapterTitle === "string" && blueprint.chapterTitle.trim().length >= 3) {
      refinedChapterTitle = cleanNumeralFreeHeading(blueprint.chapterTitle, chapterIndex);
    } else if (currentBeat?.title) {
      refinedChapterTitle = cleanNumeralFreeHeading(currentBeat.title, chapterIndex);
    }

    const sanitizeBackgroundKey = (rawBg: unknown): string => {
      const cleaned = String(rawBg || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48);
      return cleaned && /^[a-z0-9_]+$/.test(cleaned) ? cleaned : "default";
    };

    const rawScenePlans: Array<{
      title: string;
      background: string;
      backgroundDescription: string;
      precedence: string;
      featuredCharacters: string[];
      beatGoal: string;
    }> = (Array.isArray(blueprint.scenes) ? blueprint.scenes : [])
      .slice(0, maxScenes)
      .map((sp: any, sIdx: number) => ({
        title: cleanNumeralFreeHeading(String(sp?.title || `Movement Scene`), sIdx),
        background: sanitizeBackgroundKey(sp?.background),
        backgroundDescription: String(sp?.backgroundDescription || plan.stylePrompt || "").trim(),
        precedence: String(sp?.precedence || "").trim(),
        featuredCharacters: Array.isArray(sp?.featuredCharacters)
          ? sp.featuredCharacters.map((c: unknown) => String(c || "").trim()).filter(Boolean)
          : [],
        beatGoal: String(sp?.beatGoal || "").trim(),
      }));

    // Ensure at least minScenes blueprints exist even if the model returned fewer
    while (rawScenePlans.length < minScenes) {
      const idxPad = rawScenePlans.length;
      rawScenePlans.push({
        title: cleanNumeralFreeHeading(`${refinedChapterTitle} Turning Point`, idxPad),
        background: "default",
        backgroundDescription: plan.stylePrompt || "Evocative classic literary setting in dramatic chiaroscuro lighting.",
        precedence: `Key dramatic confrontation advancing ${refinedChapterTitle}.`,
        featuredCharacters: Object.keys(characters).slice(0, 4),
        beatGoal: "Deepen the chapter's central conflict with vivid sensory narration and original character dialogue.",
      });
    }

    // PASS 2: Draft scenes in sequential pairs (2 scenes per Gemini call) for full novelistic richness without token truncation
    const SCENE_PAIR_SIZE = 2;
    let rollingSceneHandOff = priorContinuityText
      ? priorContinuityText.split("\n").slice(-2).join(" ")
      : "";

    for (let sStart = 0; sStart < rawScenePlans.length; sStart += SCENE_PAIR_SIZE) {
      const pair = rawScenePlans.slice(sStart, sStart + SCENE_PAIR_SIZE);
      const isOpeningPair = chapterId === 1 && sStart === 0;

      const draftPrompt = `Draft scenes ${sStart + 1}–${sStart + pair.length} (of ${rawScenePlans.length}) for Chapter ${chapterId} ("${refinedChapterTitle}") of "${plan.title}" by ${plan.author} (${plan.year}) — a MAXIMALLY EXPANDED, ORIGINAL visual-novel Editorial Adaptation.

COPYRIGHT, SAFETY & LITERARY CRAFT RULES:
1. NEVER quote or reproduce verbatim sentences or dialogue from any copyrighted edition. Write 100% fresh, richly atmospheric narration and psychologically textured dialogue that honors the work's themes, historical world, and character arcs.
2. CONTENT SAFETY: Handle painful or adult themes with dignified, non-graphic literary restraint; NEVER depict sexual exploitation or abuse of minors.
3. ${isOpeningPair ? 'CRITICAL: The VERY FIRST dialogue line of Scene 1 MUST be spoken by "narrator" and MUST begin with "Editorial Note: This is an original visual-novel adaptation..." explaining that it is a newly written editorial dramatization rather than the copyrighted source text.' : "Begin seamlessly from the preceding scene's dramatic momentum without repeating exposition."}
4. For EACH scene in the blueprint below, target ${lengthPlan.minDialogsPerScene} to ${lengthPlan.maxDialogsPerScene} vivid dialogue and narration entries (hard max <= ${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE} entries per scene). Make each entry substantive (${lengthPlan.minWordsPerEntry}–${lengthPlan.maxWordsPerEntry} words) with concrete sensory detail, distinct character voice, subtext, and emotional progression so this chapter reaches ~${lengthPlan.targetWordsPerChapter.toLocaleString()} words${lengthPlan.originalPageLength ? ` (calibrated toward ~${lengthPlan.targetPages} adapted book pages — 50% of the ${lengthPlan.originalPageLength}-page original)` : ""}.
5. Balance rich "narrator" atmosphere/interiority with sharp multi-character spoken exchanges. Use ONLY characterIds from [${charListText}].
6. Keep scene titles numeral-free, concrete, and evocative (ZERO digits, NO Roman numerals, NO standalone "I"), and preserve each scene's semantic snake_case "background" key.

${rollingSceneHandOff ? `Immediate Prior Moment:\n${rollingSceneHandOff}` : ""}

Scene Blueprints to Draft:
${JSON.stringify(pair, null, 2)}

${repairFeedback ? `\nTARGETED REPAIR REQUIREMENTS (fix ALL of these issues):\n${repairFeedback}` : ""}`;

      const draftResp = await callGeminiWithRetry(
        () =>
          gAI.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: draftPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  scenes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        background: { type: Type.STRING },
                        backgroundDescription: { type: Type.STRING },
                        precedence: { type: Type.STRING },
                        dialogue: { type: Type.ARRAY, items: dialogueItemSchema(false) },
                      },
                      required: ["title", "backgroundDescription", "precedence", "dialogue"],
                    },
                  },
                },
                required: ["scenes"],
              },
            },
          }),
        3,
        {
          module: "Book Import Pipeline",
          purpose: "Original Adaptation Chapter Draft",
          callType: "text",
          novelId: plan.novelId,
        },
      );
      recordGeminiUsageOnPlan(plan, draftResp.usageMetadata);
      const parsedPair = JSON.parse(draftResp.text || "{}");
      const draftedScenes = Array.isArray(parsedPair.scenes) ? parsedPair.scenes : [];

      for (let pIdx = 0; pIdx < draftedScenes.length; pIdx++) {
        const sc = draftedScenes[pIdx];
        const bp = pair[pIdx];
        const dialogue = (Array.isArray(sc?.dialogue) ? sc.dialogue : [])
          .map((line: any) => {
            const rawId = String(line?.characterId || "narrator")
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, "_")
              .replace(/^_+|_+$/g, "");
            const safeCharId = characters[rawId] ? rawId : "narrator";
            const text = String(line?.text || "").trim();
            if (!text) return null;
            return {
              characterId: safeCharId,
              text,
              ...(typeof line?.emotion === "string" && line.emotion.trim()
                ? { emotion: line.emotion.trim() }
                : {}),
            };
          })
          .filter(Boolean);
        if (dialogue.length > 0) {
          collectedScenes.push({
            id: `ch${chapterId}-s${collectedScenes.length}`,
            title: cleanNumeralFreeHeading(
              String(sc?.title || bp?.title || "Dramatic Movement"),
              collectedScenes.length,
            ),
            background: sanitizeBackgroundKey(sc?.background || bp?.background),
            backgroundDescription: String(
              sc?.backgroundDescription || bp?.backgroundDescription || plan.stylePrompt || "",
            ).trim(),
            precedence: String(sc?.precedence || bp?.precedence || "").trim(),
            dialogue,
          });
        }
      }

      const lastScene = collectedScenes[collectedScenes.length - 1];
      if (lastScene && lastScene.dialogue.length > 0) {
        const closingLines = lastScene.dialogue
          .slice(-2)
          .map((d) => `${d.characterId || "narrator"}: ${d.text.slice(0, 140)}`)
          .join(" ");
        rollingSceneHandOff = `[End of "${lastScene.title}"] ${closingLines}`;
      }
    }

    // Record rolling continuity summary for subsequent chapters
    plan.adaptationContinuity = plan.adaptationContinuity || {};
    const bpSummary =
      typeof blueprint.continuitySummary === "string" && blueprint.continuitySummary.trim()
        ? blueprint.continuitySummary.trim().slice(0, 420)
        : collectedScenes
            .map((s) => s.title)
            .slice(0, 5)
            .join(" → ");
    plan.adaptationContinuity[chapterId] = bpSummary;

    // Guarantee Editorial Note on Chapter 1, Scene 1, Line 1
    if (chapterId === 1 && collectedScenes.length > 0) {
      const firstLine = collectedScenes[0].dialogue[0];
      if (!firstLine || !/Editorial Note:/i.test(firstLine.text)) {
        collectedScenes[0].dialogue.unshift({
          characterId: "narrator",
          text: `Editorial Note: This is an original visual-novel adaptation inspired by "${plan.title}" by ${plan.author}. Because the original edition remains under copyright, all narration and dialogue here are newly written to honor its story and themes without reproducing the source text.`,
        });
      }
    }
  } else {
    const chunks = splitChapterIntoChunks(rawChapter.text, MAX_CHAPTER_CHUNK_CHARS);
    for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
      const chunk = chunks[cIdx];
      const verseRule = isVerse
        ? `6. EARLY-MODERN VERSE MODE: Preserve 100% of the original Early Modern English text in "text" AND provide a clear, faithful, natural Modern English translation in "modernText" on EVERY SINGLE dialogue entry — INCLUDING narrator lines and stage directions (never leave modernText empty).`
        : `6. Provide a vivid visual backgroundDescription and concise precedence summary for each scene.`;

      const chResp = await callGeminiWithRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Convert this literary chapter excerpt from "${plan.title}" into visual-novel scenes JSON.
STRICT RULES:
1. Preserve 100% of the verbatim prose/verse without summarizing, rewriting, or omitting sentences.
2. Provide a vivid, numeral-free thematic chapterTitle (ZERO digits, NO "Chapter One", NO Roman numerals) and specific evocative scene titles (never generic placeholders like "Opening Passage" or "Continuation").
3. Break into scenes by location or dramatic shift; target 6 to 18 dialogue/narration entries per scene (hard max <= ${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE}).
4. Assign spoken dialogue to the matching characterId strictly from [${charListText}]. Assign all narration, action, stage directions, and unnamed speakers to "narrator".
5. Keep each entry concise (~60–100 words max); split long paragraphs across consecutive "narrator" entries without dropping any words.
${verseRule}
${plan.preservedBespokeThemeKeys && plan.preservedBespokeThemeKeys.length > 0 ? `7. REIMPORT BACKGROUND REUSE: Prefer reusing the best-matching existing bespoke snake_case "background" key from [${plan.preservedBespokeThemeKeys.join(", ")}] whenever the setting fits so existing S3 thematic plates stay connected. Only introduce a new snake_case key for a genuinely new setting.` : ""}
${plan.sourceParsingNotes ? `\nSOURCE FORMATTING NOTES:\n${plan.sourceParsingNotes}` : ""}
${repairFeedback ? `\nTARGETED REPAIR REQUIREMENTS (fix ALL of these issues):\n${repairFeedback}` : ""}

Working chapter title: ${rawChapter.title} (part ${cIdx + 1} of ${chunks.length})
Text:
${chunk}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                chapterTitle: { type: Type.STRING },
                scenes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      background: { type: Type.STRING },
                      backgroundDescription: { type: Type.STRING },
                      precedence: { type: Type.STRING },
                      dialogue: { type: Type.ARRAY, items: dialogueItemSchema(isVerse) },
                    },
                    required: ["title", "backgroundDescription", "dialogue"],
                  },
                },
              },
              required: ["scenes"],
            },
          },
        }),
        3,
        {
          module: "Book Import Pipeline",
          purpose: "Adapt Chapter Excerpt to Scenes",
          callType: "text",
          novelId: plan.novelId,
        },
      );
      recordGeminiUsageOnPlan(plan, chResp.usageMetadata);

      const parsed = JSON.parse(chResp.text || "{}");
      if (
        cIdx === 0 &&
        typeof parsed.chapterTitle === "string" &&
        parsed.chapterTitle.trim().length >= 3
      ) {
        refinedChapterTitle = cleanNumeralFreeHeading(parsed.chapterTitle, chapterIndex);
      }

      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      for (const sc of rawScenes) {
        const dialogue = (Array.isArray(sc?.dialogue) ? sc.dialogue : [])
          .map((line: any) => {
            const rawId = String(line?.characterId || "narrator")
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, "_")
              .replace(/^_+|_+$/g, "");
            const safeCharId = characters[rawId] ? rawId : "narrator";
            const text = String(line?.text || "").trim();
            if (!text) return null;
            const modernText =
              typeof line?.modernText === "string" && line.modernText.trim()
                ? line.modernText.trim()
                : isVerse
                  ? text
                  : undefined;
            return {
              characterId: safeCharId,
              text,
              ...(modernText ? { modernText } : {}),
              ...(typeof line?.emotion === "string" && line.emotion.trim()
                ? { emotion: line.emotion.trim() }
                : {}),
            };
          })
          .filter(Boolean);

        if (dialogue.length > 0) {
          const cleanBg = String(sc?.background || "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .slice(0, 48);
          collectedScenes.push({
            id: `ch${chapterId}-s${collectedScenes.length}`,
            title: cleanNumeralFreeHeading(String(sc?.title || "Scene"), collectedScenes.length),
            background: cleanBg && /^[a-z0-9_]+$/.test(cleanBg) ? cleanBg : "default",
            backgroundDescription: String(sc?.backgroundDescription || plan.stylePrompt || "").trim(),
            precedence: String(sc?.precedence || "").trim(),
            dialogue,
          });
        }
      }
    }
  }

  const cappedScenes = enforceSceneSizeCap(
    collectedScenes,
    chapterId,
    VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  );
  const fallbackScene: Scene = {
    id: `ch${chapterId}-s0`,
    title: refinedChapterTitle,
    background: "default",
    backgroundDescription: plan.stylePrompt || "",
    dialogue: [
      {
        characterId: "narrator",
        text: (rawChapter.text || plan.description || plan.title).slice(0, 1200),
        ...(isVerse ? { modernText: (rawChapter.text || plan.title).slice(0, 1200) } : {}),
      },
    ],
  };

  return paginateChapters([
    {
      id: chapterId,
      title: refinedChapterTitle,
      scenes: cappedScenes.length > 0 ? cappedScenes : [fallbackScene],
    },
  ])[0];
}

async function generateAndCritiqueDraftCover(params: {
  gAI: GoogleGenAI;
  s3Client: S3Client;
  bucket: string;
  plan: ScratchPlanState;
  customPromptNote?: string;
}): Promise<CoverCriticResult> {
  const { gAI, s3Client, bucket, plan, customPromptNote } = params;

  const buildCoverPrompt = (stricterAttempt: boolean): string => {
    const extraGuidance = customPromptNote ? ` Additional art direction: ${customPromptNote}.` : "";
    const strictNote = stricterAttempt
      ? " CRITICAL: Fill 100% of the 3:4 rectangular frame cleanly edge-to-edge with ZERO white/cream margins, ZERO physical canvas edge, ZERO borders, ZERO picture frame, spell the title and author with 100% letter-by-letter accuracy, and include ZERO artist signatures, watermarks, or stray text."
      : "";
    return sanitizeVisualPrompt(
      `Full-bleed digital literary book cover illustration for "${plan.title}" by ${plan.author}. ${plan.stylePrompt || "Atmospheric painterly period literary artwork"}. Integrate the exact title "${plan.title}" and author "${plan.author}" cleanly in refined classic serif book-cover typography. Filling 100% of the 3:4 rectangular frame cleanly edge-to-edge with zero white margins, zero physical canvas edge, zero borders, zero picture frame, zero physical book mockups, and zero artist signatures or watermarks.${extraGuidance}${strictNote}`,
    );
  };

  const onCoverImageSuccess = () => {
    plan.actualUsage.imageCount += 1;
    plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  };

  const invokeCoverModel = async (prompt: string): Promise<{ buffer: Buffer; mimeType: string } | null> => {
    const extracted = await generateGeminiImageSingleAttempt({
      gAI,
      prompt,
      aspectRatio: "3:4",
      model: DEFAULT_GEMINI_IMAGE_MODEL,
      runImageCall: (fn) =>
        callGeminiWithRetry(fn, 3, {
          module: "Book Import Pipeline",
          purpose: "Generate Import Book Cover Art",
          callType: "image",
          novelId: plan.novelId,
        }),
      onImageSuccess: onCoverImageSuccess,
    });
    if (!extracted.base64) return null;
    return {
      buffer: Buffer.from(extracted.base64, "base64"),
      mimeType: extracted.mimeType || "image/jpeg",
    };
  };

  const generatedResult = await generateGeminiImageWithFallback({
    gAI,
    prompt: buildCoverPrompt(false),
    aspectRatio: "3:4",
    model: DEFAULT_GEMINI_IMAGE_MODEL,
    logPrefix: `[Import Cover:${plan.novelId}]`,
    runImageCall: (fn) =>
      callGeminiWithRetry(fn, 3, {
        module: "Book Import Pipeline",
        purpose: "Generate Import Book Cover Art",
        callType: "image",
        novelId: plan.novelId,
      }),
    runRewriteCall: (fn) =>
      callGeminiWithRetry(fn, 2, {
        module: "Book Import Pipeline",
        purpose: "Rewrite Cover Prompt Fallback",
        callType: "text",
        novelId: plan.novelId,
      }),
    onImageSuccess: onCoverImageSuccess,
    buildRewritePrompt: () =>
      `Write ONE concise (45-70 word) fine-art book cover illustration prompt inspired by the setting, period, and themes of "${plan.title}" by ${plan.author}. Do NOT include the book title, author name, or any character/trademark/studio names. Focus on original painterly landscape, nature, symbolic objects, and lighting in style: ${plan.stylePrompt || "Atmospheric painterly period literary artwork"}. Full-bleed 3:4 portrait, zero text, zero borders, zero watermarks. Output ONLY the prompt.`,
    buildFinalFallbackPrompt: () =>
      `Museum-quality classic literary fine-art illustration in ${plan.stylePrompt || "warm atmospheric oil painting style"}, evoking timeless sunlit countryside, ancient trees, and gentle atmospheric lighting, full-bleed 3:4 portrait, zero text, zero borders, zero watermarks.`,
  });

  let generated: { buffer: Buffer; mimeType: string } = {
    buffer: Buffer.from(generatedResult.base64, "base64"),
    mimeType: generatedResult.mimeType,
  };

  let criticResult: CoverCriticResult = {
    passed: true,
    hasWhiteBorder: false,
    hasGarbledText: false,
    hasWatermark: false,
    hasCornerSignature: false,
    actionTaken: "skipped",
    feedback: "Vision critic disabled; optimized generated cover directly.",
  };

  let shouldShaveBorder = false;
  let shouldCropSignature = false;

  if (plan.options.runCoverCritic) {
    criticResult = await critiqueCoverWithVision(
      gAI,
      generated.buffer,
      generated.mimeType,
      plan.title,
      plan.author,
    );
    recordGeminiUsageOnPlan(plan, criticResult.usageMetadata);

    if (criticResult.hasGarbledText || criticResult.hasWatermark) {
      appendPlanLog(
        plan,
        `Cover vision critic flagged defect (${criticResult.feedback}); regenerating once...`,
      );
      const retryGen = await invokeCoverModel(buildCoverPrompt(true));
      if (retryGen) {
        generated = retryGen;
        const secondCritic = await critiqueCoverWithVision(
          gAI,
          generated.buffer,
          generated.mimeType,
          plan.title,
          plan.author,
        );
        recordGeminiUsageOnPlan(plan, secondCritic.usageMetadata);
        criticResult = {
          ...secondCritic,
          actionTaken: "regenerated",
        };
        if (secondCritic.hasWhiteBorder) {
          shouldShaveBorder = true;
        }
        if (secondCritic.hasCornerSignature) {
          shouldCropSignature = true;
        }
      }
    } else if (criticResult.hasCornerSignature) {
      shouldCropSignature = true;
      if (criticResult.hasWhiteBorder) {
        shouldShaveBorder = true;
      }
      criticResult.actionTaken = "cropped_signature";
      appendPlanLog(
        plan,
        `Cover vision critic detected corner artist signature; cropping bottom/side edge cleanly via ImageMagick without regenerating.`,
      );
    } else if (criticResult.hasWhiteBorder) {
      shouldShaveBorder = true;
      criticResult.actionTaken = "shaved_border";
      appendPlanLog(
        plan,
        `Cover vision critic detected thin edge margin; auto-shaving border via ImageMagick.`,
      );
    } else {
      criticResult.actionTaken = "approved";
    }
  }

  const optimized = await optimizeCoverWithImageMagick(generated.buffer, {
    shaveBorder: shouldShaveBorder,
    cropCornerSignature: shouldCropSignature,
  });

  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: scratchKey(plan.jobId, "cover-draft.jpg"),
      Body: optimized.fullBuffer,
      ContentType: optimized.contentType,
      CacheControl: "no-cache",
    }),
  );
  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: scratchKey(plan.jobId, "cover-draft-thumb.jpg"),
      Body: optimized.thumbBuffer,
      ContentType: optimized.contentType,
      CacheControl: "no-cache",
    }),
  );

  plan.actualUsage.s3PutCount += 2;
  plan.actualUsage.s3BytesUploaded += optimized.fullBuffer.length + optimized.thumbBuffer.length;
  plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  plan.hasCoverDraft = true;
  plan.coverRevision += 1;
  plan.coverCritic = {
    passed: criticResult.passed,
    hasWhiteBorder: criticResult.hasWhiteBorder,
    hasGarbledText: criticResult.hasGarbledText,
    hasWatermark: criticResult.hasWatermark,
    hasCornerSignature: criticResult.hasCornerSignature,
    actionTaken: criticResult.actionTaken,
    feedback: criticResult.feedback,
  };

  appendPlanLog(
    plan,
    `Cover draft v${plan.coverRevision} staged (${Math.round(optimized.fullBuffer.length / 1024)} KB full, ${Math.round(optimized.thumbBuffer.length / 1024)} KB thumb${optimized.optimizedByImageMagick ? ", ImageMagick progressive JPEG" : ""}).`,
  );

  return plan.coverCritic;
}

// ============================================================================
// Resumable Single-Step Executor (Bounded ~5–25s per HTTP request)
// ============================================================================

async function executeOneImportStep(
  deps: BookImportPipelineDeps,
  jobId: string,
): Promise<{ job: ImportJobSnapshot; hasMoreSteps: boolean }> {
  const gAI = deps.getGenAI();
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (!s3Client || !bucket) {
    throw new Error("AWS S3 is not configured on the server.");
  }
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const plan = await loadScratchPlan(s3Client, bucket, jobId);
  if (!plan) {
    const completed = recentCompletedJobs.get(jobId);
    if (completed) {
      return { job: completed, hasMoreSteps: false };
    }
    throw new Error("Import job not found in S3 scratch storage.");
  }

  const quotaCtx = getImportQuotaContext();
  if (quotaCtx) {
    quotaCtx.jobId = plan.jobId;
    quotaCtx.novelId = plan.novelId;
    quotaCtx.title = plan.title;
  }

  if (plan.status === "completed" || plan.status === "awaiting_review") {
    const snap = await buildSnapshotFromPlan(
      s3Client,
      bucket,
      plan,
      plan.status === "awaiting_review",
    );
    return { job: snap, hasMoreSteps: false };
  }

  if (isImportQuotaHalted()) {
    const resumableStage = isResumableStageName(plan.stage)
      ? plan.stage
      : ((plan.lastResumableStage || "metadata") as ScratchPlanState["stage"]);
    plan.status = "cancelled";
    plan.lastResumableStage = resumableStage;
    plan.error = null;
    plan.stageLabel = "Auto-paused (credits/quota limit) — S3 checkpoints preserved";
    appendPlanLog(
      plan,
      "Auto-paused before starting next step because another import hit a credits/quota limit (S3 checkpoints preserved).",
    );
    await saveScratchPlan(s3Client, bucket, plan).catch(() => {});
    const pausedSnap = await buildSnapshotFromPlan(s3Client, bucket, plan, false);
    return { job: pausedSnap, hasMoreSteps: false };
  }

  const bookLockKey = slugifyBookId(plan.novelId || "");
  const activeBookLockOwner = bookLockKey ? activeBookStepLocks.get(bookLockKey) : undefined;
  if (activeBookLockOwner && activeBookLockOwner !== jobId) {
    const dupErr: any = new PipelineHttpError(
      409,
      `Another import job (${activeBookLockOwner}) is already running for "${plan.title}".`,
    );
    dupErr.code = "DUPLICATE_BOOK_ACTIVE";
    throw dupErr;
  }

  // Resume from failed or paused/cancelled state cleanly using complete S3 status record & checkpoints
  if (plan.status === "failed" || plan.status === "cancelled") {
    const targetStage = isResumableStageName(plan.stage)
      ? plan.stage
      : ((plan.lastResumableStage || "metadata") as ScratchPlanState["stage"]);
    plan.stage = targetStage;
    plan.status = "running";
    plan.error = null;
    plan.resumeCount = (plan.resumeCount || 0) + 1;
    appendPlanLog(
      plan,
      `Resuming import (resume #${plan.resumeCount}) from S3 status record at stage "${plan.stage}" (${plan.completedChapterIndices.length}/${plan.totalChapters} ch done).`,
    );
  } else {
    plan.status = "running";
  }

  if (!plan.isReimport) {
    void markImportQueueMatchingBookInProgressInNeon({
      queueItemId: plan.queueItemId,
      title: plan.title,
      author: plan.author,
    }).catch(() => {});
  }

  const activeStageAtStepStart = plan.stage;
  recordStageTransition(plan, activeStageAtStepStart, "running");

  // Captures the exact input data fed into the active step so any error log & S3 error queue
  // entry preserves the step's inputs for rapid root-cause inspection and replay.
  let currentStepInput: Record<string, unknown> = {
    jobId: plan.jobId,
    novelId: plan.novelId,
    title: plan.title,
    author: plan.author,
    stage: plan.stage,
    bookMode: plan.options.bookMode,
    isReimport: Boolean(plan.isReimport),
    totalChapters: plan.totalChapters,
    completedChapters: plan.completedChapterIndices.length,
    abridgedCompletedChapters: plan.abridgedCompletedIndices.length,
    resumeCount: plan.resumeCount || 0,
  };

  if (bookLockKey) {
    activeBookStepLocks.set(bookLockKey, jobId);
  }

  try {
    // ------------------------------------------------------------------
    // STAGE 1: Metadata, Genres, Moods, Style Prompt, Short Overview
    // ------------------------------------------------------------------
    if (plan.stage === "metadata") {
      plan.stageLabel = "Extracting literary metadata & overview";
      plan.progressPercent = 6;

      const source = await s3ReadGzipJson<ScratchSourcePayload>(
        s3Client,
        bucket,
        scratchKey(jobId, "source.json.gz"),
      );
      const metaSample = (source?.rawText || source?.adaptationSynopsis || "").slice(0, 7500);

      const existingPremise = plan.shortOverview.trim();
      currentStepInput = {
        ...currentStepInput,
        yearHint: plan.year || "",
        cultureHint: plan.culture || "",
        sourceUrl: plan.sourceUrl || null,
        existingPremise: existingPremise || null,
        metaSampleChars: metaSample.length,
        metaSamplePreview: metaSample.slice(0, 360),
      };

      const metaResp = await callGeminiWithRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Produce rich literary catalog metadata as JSON for this book.
Known hints: Title="${plan.title}", Author="${plan.author}", Year="${plan.year || ""}", Mode="${plan.options.bookMode}".
${existingPremise ? `Preserved Premise (keep consistent with this): "${existingPremise}"\n` : ""}Rules:
- genre MUST contain 1 to 3 values strictly chosen from: ${AUDITED_GENRES.join(", ")}.
- mood should contain 3 to 4 evocative one-word literary moods (e.g. Atmospheric, Melancholic, Witty, Suspenseful).
- shortOverview MUST be a crisp 10–15 word standalone premise with NO character names, NO author name, and NO edition boilerplate.${existingPremise ? " Preserve the provided premise verbatim unless it contains boilerplate." : ""}
- stylePrompt should describe the visual art style, historical period, lighting, and painterly aesthetic for book illustrations.
- accentColor must be a rich dark-friendly hex color (e.g. "#3d5a73").
- culture must be one of: british, american, russian, french, german, spanish, irish, indian, classical, european.
${plan.options.bookMode === "editorial_adaptation" ? "- description should note that this edition is a visual-novel adaptation." : ""}

${metaSample ? `Excerpt / Notes:\n${metaSample}` : "Use accurate literary knowledge of this work."}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                author: { type: Type.STRING },
                year: { type: Type.STRING },
                description: { type: Type.STRING },
                shortOverview: { type: Type.STRING },
                stylePrompt: { type: Type.STRING },
                accentColor: { type: Type.STRING },
                culture: { type: Type.STRING },
                genre: { type: Type.ARRAY, items: { type: Type.STRING } },
                mood: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                "title",
                "author",
                "year",
                "description",
                "shortOverview",
                "stylePrompt",
                "accentColor",
                "genre",
                "mood",
              ],
            },
          },
        }),
        3,
        {
          module: "Book Import Pipeline",
          purpose: "Generate Book Catalog Metadata",
          callType: "text",
          novelId: plan.novelId,
        },
      );
      recordGeminiUsageOnPlan(plan, metaResp.usageMetadata);
      const metaJson = JSON.parse(metaResp.text || "{}");

      const validGenres = (Array.isArray(metaJson.genre) ? metaJson.genre : [])
        .filter(
          (g: unknown): g is string =>
            typeof g === "string" && (AUDITED_GENRES as readonly string[]).includes(g),
        )
        .slice(0, 3);
      if (validGenres.length === 0) validGenres.push("Literary Fiction");

      plan.title = (plan.title || metaJson.title || "Untitled Work").trim();
      plan.author = (plan.author || metaJson.author || "Unknown Author").trim();
      plan.year = (plan.year || metaJson.year || "Classic").trim();
      plan.description = String(metaJson.description || existingPremise || metaJson.shortOverview || "").trim().slice(0, 1800);
      plan.shortOverview = (
        existingPremise || String(metaJson.shortOverview || "").trim()
      ).slice(0, 280);
      plan.stylePrompt = String(metaJson.stylePrompt || "").trim().slice(0, 800);
      plan.accentColor =
        typeof metaJson.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(metaJson.accentColor.trim())
          ? metaJson.accentColor.trim()
          : "#5c4d3c";
      if (!plan.culture && typeof metaJson.culture === "string" && metaJson.culture.trim()) {
        plan.culture = metaJson.culture.trim().toLowerCase();
      }
      plan.genre = validGenres;
      plan.mood = (Array.isArray(metaJson.mood) ? metaJson.mood : ["Atmospheric", "Literary"])
        .filter((m: unknown): m is string => typeof m === "string")
        .slice(0, 4);

      // Enrich canonical work authority IDs (wikidataId, openLibraryWorkId) & wikipediaUrl
      // plus Gutendex/Gemini translator detection early so they are visible & editable in review.
      try {
        const resolvedAuth = await resolveWorkAuthorityIdsForBook({
          id: plan.novelId,
          title: plan.title,
          author: plan.author,
          year: plan.year || "Classic",
          homepage: plan.sourceUrl,
          wikipediaUrl: plan.wikipediaUrl,
          wikidataId: plan.wikidataId,
          openLibraryWorkId: plan.openLibraryWorkId,
        });
        if (resolvedAuth.wikidataId) plan.wikidataId = resolvedAuth.wikidataId;
        if (resolvedAuth.openLibraryWorkId) plan.openLibraryWorkId = resolvedAuth.openLibraryWorkId;
        if (resolvedAuth.wikipediaUrl) plan.wikipediaUrl = resolvedAuth.wikipediaUrl;
      } catch {
        // Non-fatal: publish stage will retry if any authority ID is still missing
      }

      if (!plan.translatedBy && plan.options.bookMode !== "editorial_adaptation") {
        try {
          const detected = await detectTranslatorForImportBook({
            title: plan.title,
            author: plan.author,
            year: plan.year,
            sourceUrl: plan.sourceUrl,
            rawText: source?.rawText,
            gAI,
          });
          if (detected.translatedBy) {
            plan.translatedBy = detected.translatedBy;
          }
        } catch {
          // Non-fatal: translator detection is best-effort
        }
      }

      if (!plan.originalPageLength && plan.options.bookMode === "editorial_adaptation") {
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
          // Non-fatal: publish stage will retry grounded lookup if still missing
        }
      }

      recordStageTransition(plan, "metadata", "completed");
      plan.stage = resolveNextStageAfter("metadata", plan.options);
      plan.stageLabel = "Extracting Dramatis Personae";
      plan.progressPercent = 12;
      const authoritySummary = [
        plan.wikidataId ? `QID=${plan.wikidataId}` : "",
        plan.openLibraryWorkId ? `OL=${plan.openLibraryWorkId}` : "",
        plan.translatedBy ? `tr="${plan.translatedBy}"` : "",
        plan.originalPageLength ? `origPages=${plan.originalPageLength}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      appendPlanLog(
        plan,
        `Metadata staged: "${plan.title}" by ${plan.author} (${plan.year}) [${plan.genre.join(", ")}]${authoritySummary ? ` (${authoritySummary})` : ""}`,
      );
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 2: Dramatis Personae (Character Extraction)
    // ------------------------------------------------------------------
    if (plan.stage === "characters") {
      plan.stageLabel = "Extracting Dramatis Personae";
      const source = await s3ReadGzipJson<ScratchSourcePayload>(
        s3Client,
        bucket,
        scratchKey(jobId, "source.json.gz"),
      );
      const rawText = source?.rawText || "";
      const thirdLen = Math.min(11_000, Math.floor(rawText.length / 3));
      const midOffset = Math.max(0, Math.floor(rawText.length * 0.45));
      const endOffset = Math.max(0, rawText.length - thirdLen);
      const charExcerpt =
        rawText.length === 0
          ? source?.adaptationSynopsis || ""
          : rawText.length <= 34_000
            ? rawText
            : [
                rawText.slice(0, thirdLen),
                rawText.slice(midOffset, midOffset + thirdLen),
                rawText.slice(endOffset),
              ].join("\n\n[...]\n\n");

      const reimportSnapshot = plan.isReimport
        ? await s3ReadGzipJson<ReimportSnapshot>(
            s3Client,
            bucket,
            scratchKey(jobId, "reimport-snapshot.json.gz"),
          )
        : null;
      const preserveCharIds = Boolean(
        plan.isReimport &&
          reimportSnapshot &&
          (plan.reimportOptions?.preserveSpritesAndCharacterIds !== false ||
            plan.reimportOptions?.preserveVoices !== false) &&
          Object.keys(reimportSnapshot.characters || {}).length > 0,
      );
      currentStepInput = {
        ...currentStepInput,
        rawTextChars: rawText.length,
        charExcerptChars: charExcerpt.length,
        charExcerptPreview: charExcerpt.slice(0, 320),
        preserveCharIds,
        preservedCharacterIds: preserveCharIds && reimportSnapshot
          ? Object.keys(reimportSnapshot.characters || {}).slice(0, 12)
          : [],
      };
      const preservedRosterPrompt = preserveCharIds && reimportSnapshot
        ? `\nPRESERVED EXISTING CAST ROSTER (CRITICAL — reuse these EXACT canonical "id" values for every matching character so existing S3 character sprites & ElevenLabs voices stay linked; enrich any sparse descriptions/personalities/relationships/significance and add newly discovered speaking characters as needed):\n${Object.values(reimportSnapshot.characters)
            .filter((c) => c.id !== "narrator")
            .map((c) => {
              const hasSprite = reimportSnapshot.characterAudit.spriteCharacterIds.includes(c.id);
              const hasVoice = reimportSnapshot.characterAudit.validVoiceCharacterIds.includes(c.id);
              return `- ${c.id}: "${c.name}" (${c.gender || "unspecified"}${hasSprite ? ", has S3 sprite" : ""}${hasVoice ? ", has ElevenLabs voice" : ""})`;
            })
            .join("\n")}\n`
        : "";

      const charResp = await callGeminiWithRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Identify the main and recurring speaking characters in "${plan.title}" by ${plan.author} and return a Dramatis Personae JSON array (up to 22 characters).
For each character provide:
- id: lowercase snake_case slug (e.g. "captain_ahab")
- name: canonical display name
- gender: "male" or "female"
- isMain: true for top 4-6 central characters, false for supporting
- description: 1-2 sentence literary introduction including clear age cue ("young", "middle-aged", or "elderly")
- personality: 1-2 sentences on temperament and vocal presence
- relationships: 1-2 sentences naming ties to other characters
- significance: 1-2 sentences on thematic importance
${preservedRosterPrompt}
${charExcerpt ? `Excerpts / Notes:\n${charExcerpt}` : "Use canonical literary knowledge of this work."}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  name: { type: Type.STRING },
                  gender: { type: Type.STRING, enum: ["male", "female"] },
                  isMain: { type: Type.BOOLEAN },
                  description: { type: Type.STRING },
                  personality: { type: Type.STRING },
                  relationships: { type: Type.STRING },
                  significance: { type: Type.STRING },
                },
                required: [
                  "id",
                  "name",
                  "gender",
                  "isMain",
                  "description",
                  "personality",
                  "relationships",
                  "significance",
                ],
              },
            },
          },
        }),
        3,
        {
          module: "Book Import Pipeline",
          purpose: "Extract Dramatis Personae",
          callType: "text",
          novelId: plan.novelId,
        },
      );
      recordGeminiUsageOnPlan(plan, charResp.usageMetadata);

      const parsedChars = JSON.parse(charResp.text || "[]");
      const existingNarrator = preserveCharIds ? reimportSnapshot?.characters?.narrator : undefined;
      const keepValidVoice = (existing?: Character): Partial<Character> => {
        if (
          plan.isReimport &&
          plan.reimportOptions?.preserveVoices !== false &&
          existing &&
          isValidElevenLabsVoiceId(existing.voiceId) &&
          existing.voiceProvider === "ElevenLabs"
        ) {
          return {
            voiceId: existing.voiceId,
            voiceName: existing.voiceName,
            voiceProvider: "ElevenLabs",
          };
        }
        return {};
      };

      const characters: Record<string, Character> = {
        narrator: {
          id: "narrator",
          name: existingNarrator?.name || "Narrator",
          color: existingNarrator?.color || "#8b7355",
          gender: existingNarrator?.gender || "male",
          description:
            existingNarrator?.description ||
            `The literary narrator of ${plan.title}, guiding the reader through scene, atmosphere, and inner thought.`,
          personality: existingNarrator?.personality || "Measured, articulate, and evocative.",
          isMain: false,
          ...keepValidVoice(existingNarrator),
        },
      };

      if (Array.isArray(parsedChars)) {
        parsedChars.forEach((rawChar: any, idx: number) => {
          const cleanId = String(rawChar?.id || "")
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, "_")
            .replace(/^_+|_+$/g, "");
          if (!cleanId || cleanId === "narrator") return;
          const existing = preserveCharIds ? reimportSnapshot?.characters?.[cleanId] : undefined;
          characters[cleanId] = {
            id: cleanId,
            name: String(rawChar?.name || existing?.name || cleanId).trim().slice(0, 120),
            color: existing?.color || CHARACTER_PALETTE[idx % CHARACTER_PALETTE.length],
            gender: rawChar?.gender === "female" ? "female" : "male",
            isMain: Boolean(rawChar?.isMain ?? existing?.isMain),
            description: String(rawChar?.description || existing?.description || "").trim().slice(0, 600),
            personality: String(rawChar?.personality || existing?.personality || "").trim().slice(0, 600),
            relationships: String(rawChar?.relationships || existing?.relationships || "").trim().slice(0, 600),
            significance: String(rawChar?.significance || existing?.significance || "").trim().slice(0, 600),
            ...(existing?.visualDescription ? { visualDescription: existing.visualDescription } : {}),
            ...keepValidVoice(existing),
          };
        });
      }

      // Guarantee every sprite-linked existing character remains in the roster when preserving sprites/IDs
      if (preserveCharIds && reimportSnapshot && plan.reimportOptions?.preserveSpritesAndCharacterIds !== false) {
        let preservedExtraCount = 0;
        for (const spriteCharId of reimportSnapshot.characterAudit.spriteCharacterIds) {
          const existing = reimportSnapshot.characters[spriteCharId];
          if (existing && !characters[spriteCharId]) {
            characters[spriteCharId] = {
              ...existing,
              id: spriteCharId,
              ...keepValidVoice(existing),
            };
            preservedExtraCount += 1;
          }
        }
        if (preservedExtraCount > 0) {
          appendPlanLog(
            plan,
            `Retained ${preservedExtraCount} additional sprite-linked character(s) from existing cast.`,
          );
        }
      }

      const preservedVoiceCount = Object.values(characters).filter((c) =>
        isValidElevenLabsVoiceId(c.voiceId),
      ).length;

      await s3WriteJson(
        s3Client,
        bucket,
        scratchKey(jobId, "characters.json"),
        characters,
        plan,
      );

      recordStageTransition(plan, "characters", "completed");
      plan.stage = resolveNextStageAfter("characters", plan.options);
      plan.stageLabel = `Structuring chapters (0/${plan.totalChapters})`;
      plan.progressPercent = 18;
      appendPlanLog(
        plan,
        `Staged ${Object.keys(characters).length - 1} characters + narrator to S3 scratch${preservedVoiceCount > 0 ? ` (${preservedVoiceCount} existing ElevenLabs voices preserved)` : ""}.`,
      );
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 3: Unabridged / Verse / Adaptation Chapters (2 per step, checkpointed)
    // ------------------------------------------------------------------
    if (plan.stage === "unabridged") {
      const [source, characters] = await Promise.all([
        s3ReadGzipJson<ScratchSourcePayload>(s3Client, bucket, scratchKey(jobId, "source.json.gz")),
        s3ReadJson<Record<string, Character>>(s3Client, bucket, scratchKey(jobId, "characters.json")),
      ]);
      if (!source || !characters) {
        throw new Error("Missing source or character scratch data in S3.");
      }

      const doneSet = new Set(plan.completedChapterIndices);
      const pendingIndices: number[] = [];
      for (let i = 0; i < plan.totalChapters; i++) {
        if (!doneSet.has(i)) pendingIndices.push(i);
      }

      // Run editorial_adaptation 1 chapter per step so rolling continuity flows seamlessly from chapter N -> N+1
      const effectiveBatchSize =
        plan.options.bookMode === "editorial_adaptation" ? 1 : UNABRIDGED_BATCH_SIZE;
      const batch = pendingIndices.slice(0, effectiveBatchSize);
      currentStepInput = {
        ...currentStepInput,
        batchChapterNumbers: batch.map((idx) => idx + 1),
        characterCount: Object.keys(characters).length,
        chapters: batch.map((idx) => {
          const rc = source.chapters[idx];
          return {
            chapterNumber: idx + 1,
            title: rc?.title || "",
            wordCount: rc?.wordCount || 0,
            charCount: rc?.charCount || 0,
            textPreview: (rc?.text || "").slice(0, 260),
          };
        }),
      };
      if (batch.length > 0) {
        await Promise.all(
          batch.map(async (idx) => {
            const rawChapter = source.chapters[idx] || {
              index: idx + 1,
              title: cleanNumeralFreeHeading("", idx),
              text: "",
              wordCount: 0,
              charCount: 0,
            };
            const chapter = await generateOneStructuredChapter({
              gAI,
              plan,
              characters,
              rawChapter,
              chapterIndex: idx,
              adaptationSynopsis: source.adaptationSynopsis,
            });
            await s3WriteJson(
              s3Client,
              bucket,
              scratchKey(jobId, `chapters/${chapterFileName(idx + 1)}`),
              chapter,
              plan,
            );
            doneSet.add(idx);
            plan.chapterTitles[idx + 1] = chapter.title;
            appendPlanLog(
              plan,
              `Checkpointed chapter ${idx + 1}/${plan.totalChapters}: "${chapter.title}" (${chapter.scenes.length} scenes)`,
            );
          }),
        );
      }

      plan.completedChapterIndices = Array.from(doneSet).sort((a, b) => a - b);
      const pct = 18 + Math.round((plan.completedChapterIndices.length / Math.max(1, plan.totalChapters)) * 46);
      plan.progressPercent = Math.min(64, pct);

      if (plan.completedChapterIndices.length >= plan.totalChapters) {
        recordStageTransition(plan, "unabridged", "completed");
        plan.stage = resolveNextStageAfter("unabridged", plan.options);
        plan.stageLabel =
          plan.stage === "abridged"
            ? "Condensing abridged highlights edition"
            : plan.stage === "validate"
              ? "Running validation & auto-repair harness"
              : "Advancing to finishing stages";
      } else {
        plan.stageLabel = `Structuring chapters (${plan.completedChapterIndices.length}/${plan.totalChapters})`;
      }

      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 4: Optional Abridged Edition (3 chapters per step, checkpointed)
    // ------------------------------------------------------------------
    if (plan.stage === "abridged") {
      const characters = await s3ReadJson<Record<string, Character>>(
        s3Client,
        bucket,
        scratchKey(jobId, "characters.json"),
      );
      if (!characters) throw new Error("Missing characters scratch file.");

      const charListText = Object.values(characters)
        .map((c) => `${c.id}: ${c.name}`)
        .join(", ");
      const isVerse = plan.options.bookMode === "early_modern_verse";

      const doneSet = new Set(plan.abridgedCompletedIndices);
      const pendingIndices: number[] = [];
      for (let i = 0; i < plan.totalChapters; i++) {
        if (!doneSet.has(i)) pendingIndices.push(i);
      }
      const batch = pendingIndices.slice(0, ABRIDGED_BATCH_SIZE);
      currentStepInput = {
        ...currentStepInput,
        batchChapterNumbers: batch.map((idx) => idx + 1),
        characterCount: Object.keys(characters).length,
        isVerse,
      };

      await Promise.all(
        batch.map(async (idx) => {
          const ch = await s3ReadJson<Chapter>(
            s3Client,
            bucket,
            scratchKey(jobId, `chapters/${chapterFileName(idx + 1)}`),
          );
          if (!ch) return;

          const summaryInput = ch.scenes
            .map(
              (s) =>
                `[${s.title}]\n` +
                s.dialogue
                  .slice(0, 14)
                  .map((d) => `${d.characterId || "narrator"}: ${d.text}`)
                  .join("\n"),
            )
            .join("\n\n")
            .slice(0, 16_000);

          const abResp = await callGeminiWithRetry(
            () =>
              gAI.models.generateContent({
                model: "gemini-4-hydrogen",
                contents: `Condense this chapter from "${plan.title}" into 1 concise visual-novel highlight scene (6 to 12 dialogue/narration entries) preserving iconic lines and tone.
Allowed characterIds: [${charListText}].
Scene title MUST be vivid and numeral-free.
${isVerse ? 'Include "modernText" on every entry (including narrator).' : ""}
Chapter Title: ${ch.title}
Content:
${summaryInput}`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      backgroundDescription: { type: Type.STRING },
                      precedence: { type: Type.STRING },
                      dialogue: { type: Type.ARRAY, items: dialogueItemSchema(isVerse) },
                    },
                    required: ["title", "backgroundDescription", "dialogue"],
                  },
                },
              }),
            3,
            {
              module: "Book Import Pipeline",
              purpose: "Condense Chapter for Abridged Edition",
              callType: "text",
              novelId: plan.novelId,
            },
          );
          recordGeminiUsageOnPlan(plan, abResp.usageMetadata);
          const parsedAb = JSON.parse(abResp.text || "{}");
          const abDialogue = (Array.isArray(parsedAb?.dialogue) ? parsedAb.dialogue : [])
            .map((d: any) => {
              const cid = String(d?.characterId || "narrator").toLowerCase();
              const text = String(d?.text || "").trim();
              if (!text) return null;
              const modernText =
                typeof d?.modernText === "string" && d.modernText.trim()
                  ? d.modernText.trim()
                  : isVerse
                    ? text
                    : undefined;
              return {
                characterId: characters[cid] ? cid : "narrator",
                text,
                ...(modernText ? { modernText } : {}),
              };
            })
            .filter(Boolean);

          const fallbackScene = ch.scenes[0];
          const isAdaptationMode = plan.options.bookMode === "editorial_adaptation";
          const finalAbDialogue =
            abDialogue.length > 0
              ? abDialogue
              : (fallbackScene?.dialogue || []).slice(0, 6);
          if (isAdaptationMode && ch.id === 1) {
            const firstAb = finalAbDialogue[0];
            if (!firstAb || !/Editorial Note:/i.test(firstAb.text)) {
              finalAbDialogue.unshift({
                characterId: "narrator",
                text: `Editorial Note: This is an original abridged visual-novel adaptation inspired by "${plan.title}" by ${plan.author}. Because the original edition remains under copyright, all narration and dialogue here are newly written to honor its story and themes without reproducing the source text.`,
              });
            }
          }

          const abridgedCh = paginateChapters([
            {
              id: ch.id,
              title: ch.title,
              scenes: enforceSceneSizeCap(
                [
                  {
                    id: `ch${ch.id}-s0`,
                    title: cleanNumeralFreeHeading(
                      String(parsedAb?.title || fallbackScene?.title || ch.title),
                      idx,
                    ),
                    background: fallbackScene?.background || "default",
                    backgroundDescription: String(
                      parsedAb?.backgroundDescription || fallbackScene?.backgroundDescription || "",
                    ).trim(),
                    precedence: String(parsedAb?.precedence || fallbackScene?.precedence || "").trim(),
                    dialogue: finalAbDialogue,
                  },
                ],
                ch.id,
                VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
              ),
            },
          ])[0];

          await s3WriteJson(
            s3Client,
            bucket,
            scratchKey(jobId, `abridged/${chapterFileName(idx + 1)}`),
            abridgedCh,
            plan,
          );
          doneSet.add(idx);
        }),
      );

      plan.abridgedCompletedIndices = Array.from(doneSet).sort((a, b) => a - b);
      plan.progressPercent =
        64 + Math.round((plan.abridgedCompletedIndices.length / Math.max(1, plan.totalChapters)) * 10);

      if (plan.abridgedCompletedIndices.length >= plan.totalChapters) {
        recordStageTransition(plan, "abridged", "completed");
        appendPlanLog(plan, `Staged ${plan.abridgedCompletedIndices.length} abridged highlight chapters.`);
        plan.stage = resolveNextStageAfter("abridged", plan.options);
        plan.stageLabel =
          plan.stage === "validate"
            ? "Running validation & auto-repair harness"
            : "Advancing to cover & voice stages";
      } else {
        plan.stageLabel = `Condensing abridged highlights (${plan.abridgedCompletedIndices.length}/${plan.totalChapters})`;
      }

      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 5: Validation Harness & Targeted Auto-Repair (up to 2 rounds)
    // ------------------------------------------------------------------
    if (plan.stage === "validate") {
      plan.stageLabel = "Validating chapter integrity & auto-repairing issues";
      plan.progressPercent = 76;

      const [source, characters] = await Promise.all([
        s3ReadGzipJson<ScratchSourcePayload>(s3Client, bucket, scratchKey(jobId, "source.json.gz")),
        s3ReadJson<Record<string, Character>>(s3Client, bucket, scratchKey(jobId, "characters.json")),
      ]);
      if (!source || !characters) throw new Error("Missing scratch files for validation.");

      const chapters: Chapter[] = [];
      const abridgedChapters: Chapter[] = [];
      const S3_CHAPTER_READ_BATCH = 10;
      for (let start = 1; start <= plan.totalChapters; start += S3_CHAPTER_READ_BATCH) {
        const end = Math.min(plan.totalChapters, start + S3_CHAPTER_READ_BATCH - 1);
        const indices = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
        const batchResults = await Promise.all(
          indices.map(async (i) => {
            const [ch, abCh] = await Promise.all([
              s3ReadJson<Chapter>(s3Client, bucket, scratchKey(jobId, `chapters/${chapterFileName(i)}`)),
              plan.options.includeAbridged
                ? s3ReadJson<Chapter>(s3Client, bucket, scratchKey(jobId, `abridged/${chapterFileName(i)}`))
                : Promise.resolve(null),
            ]);
            return { ch, abCh };
          }),
        );
        for (const { ch, abCh } of batchResults) {
          if (ch) chapters.push(ch);
          if (abCh) abridgedChapters.push(abCh);
        }
      }

      // Deterministically pre-sanitize mechanical chapter issues (numeral/generic titles,
      // sequential chapter/scene IDs, unknown character IDs, empty dialogue lines, and
      // oversized scenes) at $0 before deciding whether any chapter needs LLM regeneration.
      if (chapters.length > 0) {
        const validCharIds = new Set(Object.keys(characters));
        const sanitizedWrites: Array<{ idx: number; chapter: Chapter; fixes: string[] }> = [];
        for (let idx = 0; idx < chapters.length; idx++) {
          const result = sanitizeStagedChapterDeterministic({
            chapter: chapters[idx],
            expectedChapterId: idx + 1,
            validCharacterIds: validCharIds,
            maxDialogsPerScene: VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
          });
          if (result.changed) {
            const paginated = paginateChapters([result.chapter])[0];
            chapters[idx] = paginated;
            plan.chapterTitles[paginated.id] = paginated.title;
            sanitizedWrites.push({ idx, chapter: paginated, fixes: result.fixesApplied });
          }
        }
        if (sanitizedWrites.length > 0) {
          await Promise.all(
            sanitizedWrites.map(({ chapter }) =>
              s3WriteJson(
                s3Client,
                bucket,
                scratchKey(jobId, `chapters/${chapterFileName(chapter.id)}`),
                chapter,
                plan,
              ),
            ),
          );
          appendPlanLog(
            plan,
            `Deterministically auto-sanitized ${sanitizedWrites.length} chapter(s) at $0 before LLM repair (ch ${sanitizedWrites.map((w) => w.chapter.id).slice(0, 12).join(", ")}).`,
          );
        }
      }

      // Deterministically sanitize abridged chapters (Editorial Note on Ch 1 + <= VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE dialogue cap)
      if (abridgedChapters.length > 0) {
        let abridgedSanitized = false;
        for (let abIdx = 0; abIdx < abridgedChapters.length; abIdx++) {
          const abCh = abridgedChapters[abIdx];
          let changed = false;
          if (
            plan.options.bookMode === "editorial_adaptation" &&
            abCh.id === 1 &&
            abCh.scenes.length > 0
          ) {
            const firstAb = abCh.scenes[0].dialogue[0];
            if (!firstAb || !/Editorial Note:/i.test(firstAb.text)) {
              abCh.scenes[0].dialogue.unshift({
                characterId: "narrator",
                text: `Editorial Note: This is an original abridged visual-novel adaptation inspired by "${plan.title}" by ${plan.author}. Because the original edition remains under copyright, all narration and dialogue here are newly written to honor its story and themes without reproducing the source text.`,
              });
              changed = true;
            }
          }
          if (abCh.scenes.some((sc) => (sc.dialogue?.length || 0) > VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE)) {
            abCh.scenes = enforceSceneSizeCap(
              abCh.scenes,
              abCh.id,
              VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
            );
            changed = true;
          }
          if (changed) {
            abridgedChapters[abIdx] = paginateChapters([abCh])[0];
            await s3WriteJson(
              s3Client,
              bucket,
              scratchKey(jobId, `abridged/${chapterFileName(abCh.id)}`),
              abridgedChapters[abIdx],
              plan,
            );
            abridgedSanitized = true;
          }
        }
        if (abridgedSanitized) {
          appendPlanLog(plan, "Auto-sanitized abridged chapters for Editorial Note and scene dialog cap.");
        }
      }

      const validateStepInputBase: Record<string, unknown> = {
        ...currentStepInput,
        repairRound: plan.repairRoundsUsed,
        chapterCount: chapters.length,
        abridgedChapterCount: abridgedChapters.length,
        characterCount: Object.keys(characters).length,
        shortOverview: plan.shortOverview,
        genre: plan.genre,
        pendingRepairQueue: [...plan.pendingRepairQueue],
      };
      currentStepInput = validateStepInputBase;

      // If we have queued repairs in the current round, repair up to REPAIR_BATCH_SIZE chapters now
      if (plan.pendingRepairQueue.length > 0) {
        const batchChapterIds = plan.pendingRepairQueue.splice(0, REPAIR_BATCH_SIZE);
        const currentReport = validateBookDraft({
          bookMode: plan.options.bookMode,
          characters,
          chapters,
          abridgedChapters: abridgedChapters.length > 0 ? abridgedChapters : undefined,
          rawChapters: source.chapters.slice(0, plan.totalChapters),
          shortOverview: plan.shortOverview,
          genre: plan.genre,
          greatestBooksScore: plan.greatestBooksScore,
          originalPageLength: plan.originalPageLength,
          previousRepairedChapterIds: plan.repairedChapterIds,
          repairRoundsUsed: plan.repairRoundsUsed,
        });

        currentStepInput = {
          ...validateStepInputBase,
          action: "auto_repair",
          batchChapterIds,
          repairIssuesByChapter: batchChapterIds.map((cid) => ({
            chapterId: cid,
            issues: currentReport.issues
              .filter((iss) => iss.chapterId === cid && iss.severity === "error")
              .map((iss) => ({ code: iss.code, message: iss.message, params: iss.params })),
          })),
        };

        await Promise.all(
          batchChapterIds.map(async (chapterId) => {
            const idx = chapterId - 1;
            const rawChapter = source.chapters[idx];
            if (!rawChapter) return;
            const chIssues = currentReport.issues
              .filter((iss) => iss.chapterId === chapterId && iss.severity === "error")
              .map((iss) => `- [${iss.code}] ${iss.message}`)
              .join("\n");

            const repaired = await generateOneStructuredChapter({
              gAI,
              plan,
              characters,
              rawChapter,
              chapterIndex: idx,
              adaptationSynopsis: source.adaptationSynopsis,
              repairFeedback:
                chIssues ||
                (plan.options.bookMode === "editorial_adaptation"
                  ? (() => {
                      const lp = computeAdaptationLengthPlan(
                        plan.originalPageLength,
                        plan.totalChapters,
                      );
                      return `Produce ${lp.minScenesPerChapter}–${lp.maxScenesPerChapter} vivid original scenes (target ${lp.minDialogsPerScene}–${lp.maxDialogsPerScene} lines each, ${lp.minWordsPerEntry}–${lp.maxWordsPerEntry} words/entry, ~${lp.targetWordsPerChapter.toLocaleString()} words/chapter, <=${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE} max), numeral-free titles, valid characterIds, zero verbatim copyrighted prose, and Editorial Note on Chapter 1 Line 1.`;
                    })()
                  : `Ensure 100% verbatim prose retention, numeral-free titles, <=${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE} dialogs/scene, and valid characterIds.`),
            });
            await s3WriteJson(
              s3Client,
              bucket,
              scratchKey(jobId, `chapters/${chapterFileName(chapterId)}`),
              repaired,
              plan,
            );
            chapters[idx] = repaired;
            plan.chapterTitles[chapterId] = repaired.title;
            if (!plan.repairedChapterIds.includes(chapterId)) {
              plan.repairedChapterIds.push(chapterId);
            }
            appendPlanLog(plan, `Auto-repaired chapter ${chapterId}: "${repaired.title}"`);
          }),
        );

        // If queue still has items in this round, return and continue next step
        if (plan.pendingRepairQueue.length > 0) {
          plan.stageLabel = `Auto-repairing chapters (${plan.pendingRepairQueue.length} remaining in round ${plan.repairRoundsUsed})`;
          await saveScratchPlan(s3Client, bucket, plan);
          return {
            job: await buildSnapshotFromPlan(s3Client, bucket, plan),
            hasMoreSteps: true,
          };
        }
      }

      // Run full validation across all staged chapters
      const rawChaptersSlice = source.chapters.slice(0, plan.totalChapters);
      const report = validateBookDraft({
        bookMode: plan.options.bookMode,
        characters,
        chapters,
        abridgedChapters: abridgedChapters.length > 0 ? abridgedChapters : undefined,
        rawChapters: rawChaptersSlice,
        shortOverview: plan.shortOverview,
        genre: plan.genre,
        greatestBooksScore: plan.greatestBooksScore,
        originalPageLength: plan.originalPageLength,
        previousRepairedChapterIds: plan.repairedChapterIds,
        repairRoundsUsed: plan.repairRoundsUsed,
      });
      plan.validationReport = report;

      await recordValidationReportErrors(s3Client, bucket, plan, report, {
        stepInput: validateStepInputBase,
        chapters,
        abridgedChapters,
        rawChapters: rawChaptersSlice,
        characters,
      });

      if (!report.passed && plan.repairRoundsUsed < MAX_REPAIR_ROUNDS && report.failingChapterIds.length > 0) {
        plan.repairRoundsUsed += 1;
        plan.pendingRepairQueue = [...report.failingChapterIds];
        plan.stageLabel = `Validation found ${report.totalErrors} issue(s); starting auto-repair round ${plan.repairRoundsUsed}`;
        appendPlanLog(
          plan,
          `Validation flagged ${report.totalErrors} error(s) in chapter(s) [${report.failingChapterIds.join(", ")}]; queueing auto-repair round ${plan.repairRoundsUsed}/${MAX_REPAIR_ROUNDS}.`,
        );
        await saveScratchPlan(s3Client, bucket, plan);
        return {
          job: await buildSnapshotFromPlan(s3Client, bucket, plan),
          hasMoreSteps: true,
        };
      }

      appendPlanLog(
        plan,
        report.passed
          ? `Validation harness PASSED (${report.totalWarnings} warnings${report.repairedChapterIds.length > 0 ? `, auto-repaired ${report.repairedChapterIds.length} ch` : ""}).`
          : `Validation finished with ${report.totalErrors} remaining issue(s) after ${plan.repairRoundsUsed} repair round(s); logged to S3 Error Queue & surfaced in Review Gate.`,
      );
      recordStageTransition(plan, "validate", "completed");
      plan.stage = resolveNextStageAfter("validate", plan.options);
      plan.progressPercent = 80;
      plan.stageLabel =
        plan.stage === "cover"
          ? "Generating cover art & running vision critic"
          : plan.stage === "sprites"
            ? "Generating & optimizing 3:4 character portrait sprites"
            : plan.stage === "voices"
              ? "Matching & auditing ElevenLabs voices"
              : "Preparing review draft";
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 6: Cover Generation + Multimodal Vision Critic + ImageMagick
    // ------------------------------------------------------------------
    if (plan.stage === "cover") {
      plan.stageLabel = plan.options.runCoverCritic
        ? "Generating cover art, running vision QA & ImageMagick optimization"
        : "Generating & optimizing 3:4 cover art";
      plan.progressPercent = 82;

      const coverStepInput: Record<string, unknown> = {
        ...currentStepInput,
        year: plan.year,
        stylePrompt: plan.stylePrompt,
        accentColor: plan.accentColor,
        culture: plan.culture,
        genre: plan.genre,
        mood: plan.mood,
        runCoverCritic: plan.options.runCoverCritic,
        coverRevision: plan.coverRevision,
      };
      currentStepInput = coverStepInput;

      try {
        await generateAndCritiqueDraftCover({
          gAI,
          s3Client,
          bucket,
          plan,
        });
      } catch (coverErr: any) {
        if (
          isImportQuotaHaltError(coverErr) ||
          isCreditOrQuotaError(coverErr) ||
          isImportQuotaHalted()
        ) {
          const event = isImportQuotaHaltError(coverErr)
            ? coverErr.event
            : tripImportQuotaHalt({
                provider: "Gemini",
                err: coverErr,
                jobId: plan.jobId,
                novelId: plan.novelId,
                title: plan.title,
              });
          throw new ImportQuotaHaltError(event);
        }
        await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "stage_error",
          stage: "cover",
          severity: "warning",
          code: "COVER_GENERATION_ERROR",
          message: `Cover generation failed: ${coverErr?.message || "model error"} (retryable in Review Gate).`,
          params: {
            runCoverCritic: plan.options.runCoverCritic,
            coverRevision: plan.coverRevision,
          },
          stepInput: coverStepInput,
        });
      }

      recordStageTransition(plan, "cover", "completed");
      plan.stage = resolveNextStageAfter("cover", plan.options);
      plan.progressPercent = 84;
      plan.stageLabel =
        plan.stage === "sprites"
          ? "Generating & optimizing 3:4 character portrait sprites"
          : plan.stage === "voices"
            ? "Matching & auditing ElevenLabs voices"
            : "Preparing pre-publish review";
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 6b: Resumable Character Portrait Sprite Generation (Shared by Import & Reimport)
    // ------------------------------------------------------------------
    if (plan.stage === "sprites") {
      const characters = await s3ReadJson<Record<string, Character>>(
        s3Client,
        bucket,
        scratchKey(jobId, "characters.json"),
      );

      if (!characters) {
        plan.stage = resolveNextStageAfter("sprites", plan.options);
        plan.progressPercent = 87;
        plan.stageLabel =
          plan.stage === "voices"
            ? "Matching & auditing ElevenLabs voices"
            : "Preparing pre-publish review";
        await saveScratchPlan(s3Client, bucket, plan);
        return {
          job: await buildSnapshotFromPlan(s3Client, bucket, plan),
          hasMoreSteps: true,
        };
      }

      if (!Array.isArray(plan.spriteTargetIds)) {
        const stagedChapters: Chapter[] = [];
        const completedIndices = plan.completedChapterIndices || [];
        const SPRITE_READ_BATCH = 10;
        for (let start = 0; start < completedIndices.length; start += SPRITE_READ_BATCH) {
          const slice = completedIndices.slice(start, start + SPRITE_READ_BATCH);
          const loaded = await Promise.all(
            slice.map((chIdx) =>
              s3ReadJson<Chapter>(
                s3Client,
                bucket,
                scratchKey(jobId, `chapters/${chapterFileName(chIdx)}`),
              ).catch(() => null),
            ),
          );
          for (const ch of loaded) {
            if (ch) stagedChapters.push(ch);
          }
        }
        const speakingCounts = computeCharacterSpeakingCounts(stagedChapters);
        const preserveExistingSprites = Boolean(
          plan.isReimport && plan.reimportOptions?.preserveSpritesAndCharacterIds !== false,
        );
        const selection = selectSpriteTargetCharacterIds(characters, {
          existingSpriteIds: plan.preservedSpriteIds || [],
          preserveExistingSprites,
          speakingCounts,
          maxSprites: MAX_SPRITES_PER_BOOK,
          principalOnly: true,
        });
        plan.spriteTargetIds = selection.targetIds;
        plan.skippedExistingSpriteIds = selection.skippedExistingIds;
        plan.generatedSpriteIds = plan.generatedSpriteIds || [];
        plan.spriteFailedIds = plan.spriteFailedIds || [];
        plan.spriteRevision = plan.spriteRevision || 0;

        appendPlanLog(
          plan,
          selection.targetIds.length > 0
            ? `Sprite stage queued ${selection.targetIds.length} principal-figure portrait(s) to generate${selection.skippedExistingIds.length > 0 ? ` (${selection.skippedExistingIds.length} existing S3 sprite(s) preserved at $0)` : ""} out of ${selection.principalCount} principal figure(s) (${selection.eligibleCount} total cast, max ${selection.maxSprites}/book).`
            : selection.principalCount === 0
              ? `Sprite stage: 0 principal figures marked (isMain=true) out of ${selection.eligibleCount} cast member(s) — skipped sprite generation.`
              : `Sprite stage: all ${selection.principalCount} principal figure(s) already covered by ${selection.skippedExistingIds.length} preserved S3 sprite(s) at $0.`,
        );
      }

      const generatedSet = new Set(plan.generatedSpriteIds || []);
      const failedSet = new Set(plan.spriteFailedIds || []);
      const targetIds = plan.spriteTargetIds || [];
      const remaining = targetIds.filter(
        (id) => !generatedSet.has(id) && !failedSet.has(id),
      );

      if (remaining.length > 0) {
        const batch = remaining.slice(0, SPRITE_BATCH_SIZE);
        const doneBefore = generatedSet.size + failedSet.size;
        plan.stageLabel = `Generating character sprites (${doneBefore + 1}–${doneBefore + batch.length} of ${targetIds.length})`;

        for (const charId of batch) {
          assertImportQuotaNotHalted();
          const char = characters[charId];
          if (!char) {
            failedSet.add(charId);
            continue;
          }
          try {
            const generated = await generateCharacterSpriteWithGemini({
              gAI,
              title: plan.title,
              stylePrompt: plan.stylePrompt,
              character: char,
              novelId: plan.novelId,
            });
            const jpgKey = scratchKey(jobId, `sprites/${charId}.jpg`);
            const metaKey = scratchKey(jobId, `sprites/${charId}.json`);
            const metaBuf = Buffer.from(
              JSON.stringify(
                {
                  prompt: generated.prompt,
                  generatedAt: new Date().toISOString(),
                  novelId: plan.novelId,
                  charId,
                },
                null,
                2,
              ),
              "utf8",
            );

            await Promise.all([
              s3Client.send(
                new PutObjectCommand({
                  Bucket: bucket,
                  Key: jpgKey,
                  Body: generated.buffer,
                  ContentType: generated.contentType,
                  CacheControl: "no-cache",
                }),
              ),
              s3Client.send(
                new PutObjectCommand({
                  Bucket: bucket,
                  Key: metaKey,
                  Body: metaBuf,
                  ContentType: "application/json",
                  CacheControl: "no-cache",
                }),
              ),
            ]);

            generatedSet.add(charId);
            plan.spriteRevision = (plan.spriteRevision || 0) + 1;
            plan.actualUsage.imageCount += 1;
            plan.actualUsage.s3PutCount += 2;
            plan.actualUsage.s3BytesUploaded += generated.buffer.length + metaBuf.length;
            plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
            const spriteFmt = generated.contentType === "image/png" ? "PNG" : "JPEG";
            appendPlanLog(
              plan,
              `Staged 3:4 portrait sprite for "${char.name}" (${Math.round(generated.buffer.length / 1024)} KB ${spriteFmt}${generated.optimizedByImageMagick ? ", ImageMagick optimized" : ""}).`,
            );
          } catch (spriteErr: any) {
            if (
              isImportQuotaHaltError(spriteErr) ||
              isCreditOrQuotaError(spriteErr) ||
              isImportQuotaHalted()
            ) {
              plan.generatedSpriteIds = Array.from(generatedSet);
              plan.spriteFailedIds = Array.from(failedSet);
              const event = isImportQuotaHaltError(spriteErr)
                ? spriteErr.event
                : tripImportQuotaHalt({
                    provider: "Gemini",
                    err: spriteErr,
                    jobId: plan.jobId,
                    novelId: plan.novelId,
                    title: plan.title,
                  });
              throw new ImportQuotaHaltError(event);
            }
            failedSet.add(charId);
            await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
              kind: "stage_error",
              stage: "sprites",
              severity: "warning",
              code: "SPRITE_GENERATION_ERROR",
              message: `Sprite generation failed for "${char.name}" (${charId}): ${spriteErr?.message || "generation failed"} (retryable in Review Gate).`,
              params: {
                characterId: charId,
                characterName: char.name,
                gender: char.gender || "male",
              },
              stepInput: {
                ...currentStepInput,
                stylePrompt: plan.stylePrompt,
                character: {
                  id: char.id,
                  name: char.name,
                  gender: char.gender,
                  description: char.description,
                  visualDescription: char.visualDescription,
                },
              },
            });
          }
        }

        plan.generatedSpriteIds = Array.from(generatedSet);
        plan.spriteFailedIds = Array.from(failedSet);
      }

      const stillRemaining = targetIds.filter(
        (id) => !generatedSet.has(id) && !failedSet.has(id),
      );

      if (stillRemaining.length > 0) {
        const completedCount = generatedSet.size + failedSet.size;
        const frac = targetIds.length > 0 ? completedCount / targetIds.length : 1;
        plan.progressPercent = Math.min(86, 84 + Math.round(frac * 2));
        plan.stageLabel = `Generated ${completedCount}/${targetIds.length} character sprites`;
        await saveScratchPlan(s3Client, bucket, plan);
        return {
          job: await buildSnapshotFromPlan(s3Client, bucket, plan),
          hasMoreSteps: true,
        };
      }

      appendPlanLog(
        plan,
        `Character sprites stage finished: ${generatedSet.size} staged${(plan.skippedExistingSpriteIds || []).length > 0 ? `, ${(plan.skippedExistingSpriteIds || []).length} preserved` : ""}${failedSet.size > 0 ? `, ${failedSet.size} skipped/retryable` : ""}.`,
      );

      recordStageTransition(plan, "sprites", "completed");
      plan.stage = resolveNextStageAfter("sprites", plan.options);
      plan.progressPercent = 87;
      plan.stageLabel =
        plan.stage === "voices"
          ? "Matching & auditing ElevenLabs voices"
          : "Preparing pre-publish review";
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 7: ElevenLabs Voice Matching + LLM Quality Audit
    // ------------------------------------------------------------------
    if (plan.stage === "voices") {
      plan.stageLabel = "Matching ElevenLabs voices & running quality audit";
      plan.progressPercent = 88;

      const characters = await s3ReadJson<Record<string, Character>>(
        s3Client,
        bucket,
        scratchKey(jobId, "characters.json"),
      );
      if (characters) {
        const voiceStepInput: Record<string, unknown> = {
          ...currentStepInput,
          culture: plan.culture || "british",
          characterCount: Object.keys(characters).length,
          characterIds: Object.keys(characters).slice(0, 20),
        };
        currentStepInput = voiceStepInput;

        const voiceRes = await matchAndAuditElevenLabsVoices(gAI, characters, {
          novelId: plan.novelId,
          title: plan.title,
          author: plan.author,
          culture: plan.culture || "british",
          s3Client,
          bucket,
        });
        recordGeminiUsageOnPlan(plan, voiceRes.usageMetadata);
        plan.voicesAssigned = voiceRes.assignedCount;
        plan.voiceAuditSummary = voiceRes.auditSummary;
        await s3WriteJson(
          s3Client,
          bucket,
          scratchKey(jobId, "characters.json"),
          characters,
          plan,
        );
        appendPlanLog(
          plan,
          `Voice casting complete (${voiceRes.assignedCount} voices): ${voiceRes.auditSummary}`,
        );
        const unassignedCharIds = Object.values(characters)
          .filter((c) => !c.voiceId)
          .map((c) => c.id);
        if (unassignedCharIds.length > 0) {
          await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
            kind: "stage_error",
            stage: "voices",
            severity: "warning",
            code: "UNASSIGNED_CHARACTER_VOICES",
            message: `${unassignedCharIds.length} character(s) still lack an ElevenLabs voiceId after voice casting: ${unassignedCharIds.slice(0, 8).join(", ")}.`,
            params: {
              unassignedCount: unassignedCharIds.length,
              unassignedCharacterIds: unassignedCharIds.slice(0, 12),
              assignedCount: voiceRes.assignedCount,
            },
            stepInput: voiceStepInput,
          });
        }
      }

      recordStageTransition(plan, "voices", "completed");
      plan.stage = resolveNextStageAfter("voices", plan.options);
      if (plan.stage === "awaiting_review") {
        plan.status = "awaiting_review";
        plan.progressPercent = 92;
        plan.stageLabel = "Ready for pre-publish review & approval";
        appendPlanLog(plan, "Paused at Pre-Publish Review Gate. Inspect cover, validation report, scores & voices before publishing.");
        await saveScratchPlan(s3Client, bucket, plan);
        return {
          job: await buildSnapshotFromPlan(s3Client, bucket, plan, true),
          hasMoreSteps: false,
        };
      }

      plan.stageLabel = "Publishing book atomically to S3 & search";
      plan.progressPercent = 92;
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan),
        hasMoreSteps: true,
      };
    }

    // ------------------------------------------------------------------
    // STAGE 8: Atomic Publish (when pauseForReview is disabled)
    // ------------------------------------------------------------------
    if (plan.stage === "publishing") {
      const published = await publishScratchJobAtomically(deps, jobId);
      return { job: published, hasMoreSteps: false };
    }

    // If we arrived at awaiting_review directly (e.g. cover & voices skipped)
    if (plan.stage === "awaiting_review") {
      plan.status = "awaiting_review";
      plan.progressPercent = 92;
      plan.stageLabel = "Ready for pre-publish review & approval";
      await saveScratchPlan(s3Client, bucket, plan);
      return {
        job: await buildSnapshotFromPlan(s3Client, bucket, plan, true),
        hasMoreSteps: false,
      };
    }

    const fallbackSnap = await buildSnapshotFromPlan(s3Client, bucket, plan, true);
    return { job: fallbackSnap, hasMoreSteps: false };
  } catch (err: any) {
    const failedStage = isResumableStageName(plan.stage)
      ? plan.stage
      : plan.lastResumableStage || activeStageAtStepStart;
    if (
      isImportQuotaHaltError(err) ||
      isCreditOrQuotaError(err) ||
      isImportQuotaHalted()
    ) {
      const haltEvent = isImportQuotaHaltError(err)
        ? err.event
        : tripImportQuotaHalt({
            provider: "API",
            err,
            jobId: plan.jobId,
            novelId: plan.novelId,
            title: plan.title,
          });
      plan.status = "cancelled";
      plan.lastResumableStage = failedStage;
      plan.error = null;
      plan.stageLabel = "Auto-paused (credits/quota limit) — S3 checkpoints preserved";
      appendPlanLog(
        plan,
        `Auto-paused at stage "${failedStage}" due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason} (all S3 checkpoints preserved for resume).`,
      );
      await saveScratchPlan(s3Client, bucket, plan).catch(() => {});
      const pausedSnap = await buildSnapshotFromPlan(s3Client, bucket, plan, false);
      return { job: pausedSnap, hasMoreSteps: false };
    }
    const errMsg = err?.message || "Step execution failed";
    plan.status = "failed";
    plan.lastResumableStage = failedStage;
    plan.error = errMsg;
    plan.stageLabel = `Paused after error in "${failedStage}" — click Resume to retry`;
    recordStageTransition(plan, failedStage, "failed", errMsg);
    await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
      kind: "stage_error",
      stage: failedStage,
      severity: "error",
      code: "STAGE_EXECUTION_ERROR",
      message: `Error in stage "${failedStage}": ${errMsg} (complete S3 status record & checkpoints preserved for resume).`,
      params: {
        stage: failedStage,
        bookMode: plan.options.bookMode,
        completedChapters: plan.completedChapterIndices.length,
        abridgedCompletedChapters: plan.abridgedCompletedIndices.length,
        totalChapters: plan.totalChapters,
        resumeCount: plan.resumeCount || 0,
        repairRoundsUsed: plan.repairRoundsUsed,
        errorName: String(err?.name || "Error"),
      },
      stepInput: currentStepInput,
    });
    await saveScratchPlan(s3Client, bucket, plan).catch(() => {});
    const failedSnap = await buildSnapshotFromPlan(s3Client, bucket, plan, false);
    return { job: failedSnap, hasMoreSteps: false };
  } finally {
    if (bookLockKey && activeBookStepLocks.get(bookLockKey) === jobId) {
      activeBookStepLocks.delete(bookLockKey);
    }
  }
}

// ============================================================================
// Atomic Publish: Promote S3 Scratch -> Production S3 + Voice Registry + LRU + Search
// ============================================================================

async function publishScratchJobAtomically(
  deps: BookImportPipelineDeps,
  jobId: string,
): Promise<ImportJobSnapshot> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket) {
    throw new Error("AWS S3 is not configured on the server.");
  }

  const plan = await loadScratchPlan(s3Client, bucket, jobId);
  if (!plan) {
    throw new Error("Import draft not found in S3 scratch.");
  }
  if (!SAFE_NOVEL_ID_RE.test(plan.novelId)) {
    throw new Error("Invalid novelId.");
  }

  const publishBookLockKey = slugifyBookId(plan.novelId || "");
  const activePublishLockOwner = publishBookLockKey
    ? activeBookStepLocks.get(publishBookLockKey)
    : undefined;
  if (activePublishLockOwner && activePublishLockOwner !== jobId) {
    const dupErr: any = new PipelineHttpError(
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
    activeBookStepLocks.set(publishBookLockKey, jobId);
  }

  try {

  const characters = await s3ReadJson<Record<string, Character>>(
    s3Client,
    bucket,
    scratchKey(jobId, "characters.json"),
  );
  if (!characters) {
    throw new Error("Characters draft missing from S3 scratch.");
  }

  const unabridgedChapters: Chapter[] = [];
  const abridgedChapters: Chapter[] = [];
  for (let i = 1; i <= plan.totalChapters; i++) {
    const ch = await s3ReadJson<Chapter>(
      s3Client,
      bucket,
      scratchKey(jobId, `chapters/${chapterFileName(i)}`),
    );
    if (ch) unabridgedChapters.push(ch);
    if (plan.options.includeAbridged) {
      const ab = await s3ReadJson<Chapter>(
        s3Client,
        bucket,
        scratchKey(jobId, `abridged/${chapterFileName(i)}`),
      );
      if (ab) abridgedChapters.push(ab);
    }
  }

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
      s3ReadBuffer(s3Client, bucket, scratchKey(jobId, "cover-draft.jpg")),
      s3ReadBuffer(s3Client, bucket, scratchKey(jobId, "cover-draft-thumb.jpg")),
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
      appendPlanLog(plan, `Promoted optimized cover & thumbnail to S3 and pre-warmed Cover LRU.`);
    }
  }

  // 2. Sync Voices into Global S3 Registry (metadata/all_voice_assignments.json)
  let voiceRegistrySynced = false;
  let voicesAssigned = Object.values(characters).filter((c) => Boolean(c.voiceId)).length;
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
      appendPlanLog(
        plan,
        `Merged ${voicesAssigned} voice assignments into S3 global registry (metadata/all_voice_assignments.json).`,
      );
    } catch (vErr: any) {
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
        kind: "publish_warning",
        stage: "publishing",
        severity: "warning",
        code: "VOICE_REGISTRY_SYNC_WARNING",
        message: `Voice registry sync warning: ${vErr?.message || "S3 error"}`,
        params: { novelId: plan.novelId, voicesAssigned },
        stepInput: { novelId: plan.novelId, voicesAssigned, targetKey: VOICE_REGISTRY_S3_KEY },
      });
    }
  }

  // 3. Guarantee complete character profiles at write time, then compress & upload production datasets
  const canonicalCharacters = enrichNovelCharacters(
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
  const charsGz = zlib.gzipSync(Buffer.from(JSON.stringify(canonicalCharacters), "utf8"), { level: 9 });
  const unabridgedGz = zlib.gzipSync(
    Buffer.from(JSON.stringify(unabridgedChapters), "utf8"),
    { level: 9 },
  );
  const abridgedPayload = abridgedChapters.length > 0 ? abridgedChapters : unabridgedChapters;
  const abridgedGz = zlib.gzipSync(Buffer.from(JSON.stringify(abridgedPayload), "utf8"), {
    level: 9,
  });

  const prodUploads = [
    { key: `novel-data/${plan.novelId}/characters.json.gz`, body: charsGz },
    { key: `novel-data/${plan.novelId}/unabridged.json.gz`, body: unabridgedGz },
    { key: `novel-data/${plan.novelId}/abridged.json.gz`, body: abridgedGz },
  ];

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
  const hasModernEnglish = plan.options.bookMode === "early_modern_verse";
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
  if (
    !resolvedWorkAuthorityIds.wikidataId ||
    !resolvedWorkAuthorityIds.openLibraryWorkId ||
    !resolvedWorkAuthorityIds.wikipediaUrl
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

  if (!plan.translatedBy && plan.options.bookMode !== "editorial_adaptation") {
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

  if (!plan.originalPageLength && plan.options.bookMode === "editorial_adaptation") {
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

  const metadata: NovelMetadata = {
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
    ...(normalizedOriginalPageLength ? { originalPageLength: normalizedOriginalPageLength } : {}),
    genre: plan.genre.length > 0 ? plan.genre : ["Literary Fiction"],
    mood: plan.mood.length > 0 ? plan.mood : ["Atmospheric", "Literary"],
    allowedVersions:
      abridgedChapters.length > 0 ? ["unabridged", "abridged"] : ["unabridged"],
    hideChapterNumbering: true,
    ...(hasModernEnglish ? { hasModernEnglish: true } : {}),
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

  const themeBgSet = new Set<string>();
  for (const ch of [...unabridgedChapters, ...abridgedPayload]) {
    for (const sc of ch.scenes || []) {
      const bg = String(sc.background || "").trim();
      if (bg && bg !== "default") {
        themeBgSet.add(bg);
      }
    }
  }
  const themeBackgroundKeys = Array.from(themeBgSet).sort();

  const catalogRecord: ImportedCatalogRecord = {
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
    characterCount: Object.keys(characters).length,
    chapterCount: unabridgedChapters.length,
    abridgedChapterCount: abridgedChapters.length,
    wordCount: effectiveWordCount,
    ...(plan.importedByUid ? { importedByUid: plan.importedByUid } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await upsertCatalogManifestRecord(deps, catalogRecord);
  plan.actualUsage.s3PutCount += 1;
  plan.actualUsage.firestoreWrites += 1;
  plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);
  appendPlanLog(
    plan,
    `Published version "${dataVersion}" to S3 production & refreshed dynamic catalog manifest.`,
  );

  // 4b. Keep S3 core catalog page counts & metadata fresh whenever reimporting OR overwriting
  // an existing book already present in core-catalog.json.gz.
  const effectiveCatalogDeps: CatalogStoreDeps = deps.catalogDeps || {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
  };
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
        nextNovels[existingIdx] = {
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
        novelPageCounts: {
          ...coreEntry.payload.novelPageCounts,
          [plan.novelId]: pageCounts,
        },
        novelShortOverviews: {
          ...coreEntry.payload.novelShortOverviews,
          ...(plan.shortOverview ? { [plan.novelId]: plan.shortOverview } : {}),
        },
      };
      await writeCatalogBundleToS3("core", nextCore, effectiveCatalogDeps);
    });
  } catch (coreCatalogErr: any) {
    appendPlanLog(
      plan,
      `Core catalog page-count update warning (non-fatal): ${coreCatalogErr?.message || coreCatalogErr}`,
    );
  }

  // 4c. Dedicated Reimport Harness Finalization: update S3 themes catalog bundle
  // (preserving bespoke S3 thematic plates & curated scores) and selectively clean ONLY stale assets.
  if (plan.isReimport) {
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
        await updateThematicBackgroundsInS3Catalog(plan.novelId, themePatch, effectiveCatalogDeps);
      }
      appendPlanLog(
        plan,
        `Updated S3 core & thematic catalog bundles (preserved existing bespoke plates; added ${Object.keys(themePatch).length} new fallback key(s)).`,
      );
    } catch (catErr: any) {
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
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
      appendPlanLog(
        plan,
        `Selective reimport cleanup: removed ${cleanRes.deletedAudioCount} stale audio & ${cleanRes.deletedSceneBackgroundCount} stale scene bg file(s); preserved cover, bespoke thematic plates, sprites & ${cleanRes.preservedVoiceAssignmentCount} voice assignment(s).`,
      );
    } catch (cleanErr: any) {
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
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

  // 4c. Promote Staged Character Portrait Sprites from S3 Scratch -> Production S3 + assignments.json
  // Runs after selective reimport cleanup so newly merged `sprites` bindings are always preserved.
  let spritesGenerated = 0;
  const spritesPreserved = (plan.skippedExistingSpriteIds || []).length;
  const stagedSpriteIds = Array.from(new Set(plan.generatedSpriteIds || [])).filter((id) =>
    SAFE_CHAR_ID_RE.test(id),
  );
  if (stagedSpriteIds.length > 0) {
    const promotedSpriteUrls: Record<string, string> = {};
    for (const charId of stagedSpriteIds) {
      try {
        const [jpgBuf, metaBuf] = await Promise.all([
          s3ReadBuffer(s3Client, bucket, scratchKey(jobId, `sprites/${charId}.jpg`)),
          s3ReadBuffer(s3Client, bucket, scratchKey(jobId, `sprites/${charId}.json`)),
        ]);
        if (!jpgBuf) continue;

        const destJpgKey = `novels/${plan.novelId}/sprites/${charId}.jpg`;
        const destMetaKey = `novels/${plan.novelId}/sprites/${charId}.json`;

        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: destJpgKey,
            Body: jpgBuf,
            ContentType: "image/jpeg",
            CacheControl: "public, max-age=2592000",
          }),
        );
        s3Keys.push(destJpgKey);
        plan.actualUsage.s3PutCount += 1;
        plan.actualUsage.s3BytesUploaded += jpgBuf.length;

        if (metaBuf) {
          await s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: destMetaKey,
              Body: metaBuf,
              ContentType: "application/json",
              CacheControl: "no-cache",
            }),
          );
          s3Keys.push(destMetaKey);
          plan.actualUsage.s3PutCount += 1;
          plan.actualUsage.s3BytesUploaded += metaBuf.length;
        }

        promotedSpriteUrls[charId] = `/api/s3/get?key=${encodeURIComponent(destJpgKey)}`;
        spritesGenerated += 1;
      } catch (spritePromErr: any) {
        await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "SPRITE_PROMOTE_WARNING",
          message: `Sprite promote warning for "${charId}": ${spritePromErr?.message || "S3 error"}`,
          params: { novelId: plan.novelId, characterId: charId },
          stepInput: { novelId: plan.novelId, charId, scratchKey: scratchKey(jobId, `sprites/${charId}.jpg`) },
        });
      }
    }

    if (spritesGenerated > 0) {
      const assignmentKey = `novels/${plan.novelId}/assignments.json`;
      try {
        const existingAssignments =
          (await s3ReadJson<Record<string, any>>(s3Client, bucket, assignmentKey).catch(() => null)) ||
          {};
        const existingSprites =
          existingAssignments.sprites && typeof existingAssignments.sprites === "object"
            ? { ...existingAssignments.sprites }
            : {};
        delete existingSprites.narrator;
        const mergedAssignments = {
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
          ...existingAssignments,
          novelId: plan.novelId,
          sprites: {
            ...existingSprites,
            ...promotedSpriteUrls,
          },
          updatedAt: new Date().toISOString(),
        };
        const assignmentsBuf = Buffer.from(JSON.stringify(mergedAssignments, null, 2), "utf8");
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
        appendPlanLog(
          plan,
          `Promoted ${spritesGenerated} character portrait sprite(s) to S3 & merged bindings into ${assignmentKey}${spritesPreserved > 0 ? ` (${spritesPreserved} existing sprite(s) preserved)` : ""}.`,
        );
      } catch (assignErr: any) {
        await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
          kind: "publish_warning",
          stage: "publishing",
          severity: "warning",
          code: "SPRITE_ASSIGNMENTS_WARNING",
          message: `Sprite assignments.json update warning: ${assignErr?.message || "S3 error"}`,
          params: { novelId: plan.novelId, spritesGenerated },
          stepInput: { novelId: plan.novelId, assignmentKey, promotedSpriteIds: Object.keys(promotedSpriteUrls) },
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
      appendPlanLog(plan, `Warmed up search database connection before indexing "${plan.novelId}".`);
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
        appendPlanLog(
          plan,
          `Merged ${vocabRes.wordsMerged} spelling vocabulary terms for "${plan.novelId}".`,
        );
      } catch (vocabErr: any) {
        await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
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
      appendPlanLog(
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
        appendPlanLog(plan, `Generated semantic embeddings for ${embeddingsGenerated} passages.`);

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
          appendPlanLog(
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
          await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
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
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
        kind: "publish_warning",
        stage: "publishing",
        severity: "warning",
        code: "SEARCH_INDEXING_WARNING",
        message: `Search indexing warning: ${idxErr?.message || "Failed"} (book still published live on S3).`,
        params: { novelId: plan.novelId, generateEmbeddings: plan.options.generateEmbeddings },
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
  await resolveJobErrorsInS3(s3Client, bucket, jobId, ["stage_error"]);

  plan.status = "completed";
  plan.stage = "completed";
  plan.stageLabel = plan.isReimport
    ? "Cleaned old data & published fresh reimport live on S3 (scratch & logs preserved)"
    : "Published live on S3 & pre-warmed in LRU cache (scratch & logs preserved)";
  plan.progressPercent = 100;
  plan.updatedAt = Date.now();
  plan.finishedAt = plan.updatedAt;
  plan.error = null;
  recordStageTransition(plan, "publishing", "completed");
  appendPlanLog(
    plan,
    `Publish complete! Preserved S3 scratch workspace (${SCRATCH_PREFIX}/${jobId}/) and full logs for debugging.`,
  );

  await saveScratchPlan(s3Client, bucket, plan).catch(() => {});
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
      voiceRegistrySynced,
      searchIndexed,
      embeddingsGenerated,
    },
  };

  recentCompletedJobs.set(jobId, finalSnapshot);
  if (recentCompletedJobs.size > 15) {
    const oldest = recentCompletedJobs.keys().next().value;
    if (oldest && oldest !== jobId) recentCompletedJobs.delete(oldest);
  }

  // Sweep any leftover duplicate non-completed scratch workspaces for this same book
  void (async () => {
    try {
      const existingPlans = await listScratchPlansFromS3(s3Client, bucket, 500);
      for (const other of existingPlans) {
        if (other.jobId === jobId || other.status === "completed") continue;
        if (
          doesScratchPlanMatchBook(other, {
            novelId: plan.novelId,
            title: plan.title,
            author: plan.author,
          }) &&
          !isScratchPlanActivelyRunning(other)
        ) {
          await invalidateScratchAndArchivedJob(s3Client, bucket, other.jobId, {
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
      activeBookStepLocks.get(publishBookLockKey) === jobId
    ) {
      activeBookStepLocks.delete(publishBookLockKey);
    }
  }
}

// ============================================================================
// Reusable Internal Pipeline Operations (Shared by HTTP Routes & Headless Worker)
// ============================================================================

class PipelineHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "PipelineHttpError";
    this.status = status;
  }
}

async function analyzeBookSourceInternal(
  deps: BookImportPipelineDeps,
  body: Record<string, any>,
) {
  return runWithImportContext(
    {
      source: "analyze",
      title: typeof body?.titleHint === "string" ? body.titleHint.trim() || undefined : undefined,
    },
    () => analyzeBookSourceInternalImpl(deps, body),
  );
}

async function analyzeBookSourceInternalImpl(
  deps: BookImportPipelineDeps,
  body: Record<string, any>,
) {
  const {
    sourceUrl,
    rawText,
    epubBase64,
    fileName,
    titleHint,
    authorHint,
    yearHint,
    adaptationMode,
    adaptationSynopsis,
    adaptationChapters,
    originalPageLength: rawOriginalPageLength,
    cleaningOptions,
    recleanToken,
    options,
    useAdaptiveSourceParser: rawUseAdaptiveSourceParser,
    reimportReason,
    reimportOptions,
  } = body || {};

  const normalizedOriginalPageLength = normalizeOriginalPageLength(rawOriginalPageLength);

  const normalizedCleaningOptions: SourceCleaningOptions = {
    stripFrontBackMatter: cleaningOptions?.stripFrontBackMatter !== false,
    scrubOcrArtifacts: cleaningOptions?.scrubOcrArtifacts !== false,
    startMarker:
      typeof cleaningOptions?.startMarker === "string"
        ? cleaningOptions.startMarker.trim().slice(0, 140)
        : "",
    endMarker:
      typeof cleaningOptions?.endMarker === "string"
        ? cleaningOptions.endMarker.trim().slice(0, 140)
        : "",
  };

  let extractedRaw = "";
  let sourceKind: "url" | "file" | "paste" | "adaptation" = "paste";
  let resolvedUrl: string | undefined;
  let cleanText = "";
  let cleaningReport: SourceCleaningReport | null = null;
  let chapters: RawSplitChapter[] = [];
  let headerHints: { title?: string; author?: string; year?: string } = {};
  let sourceParsingNotes = "";
  let sourceParseReport: CachedAnalysisEntry["sourceParseReport"] = undefined;
  let cachedEpubBuffer: Buffer | undefined = undefined;
  let parsedEpub: ParsedEpubBook | null = null;
  let adaptationLengthPlan =
    adaptationMode === true
      ? computeAdaptationLengthPlan(
          normalizedOriginalPageLength,
          typeof adaptationChapters === "number" && adaptationChapters > 0
            ? adaptationChapters
            : Number.parseInt(String(adaptationChapters || ""), 10) || null,
        )
      : null;

  if (adaptationMode === true) {
    sourceKind = "adaptation";
    const titleCheck = String(titleHint || "").trim();
    const authorCheck = String(authorHint || "").trim();
    if (!titleCheck || !authorCheck) {
      throw new PipelineHttpError(
        400,
        "Editorial Adaptation mode requires both Book Title and Author.",
      );
    }
    const planForSizing =
      adaptationLengthPlan || computeAdaptationLengthPlan(normalizedOriginalPageLength, null);
    adaptationLengthPlan = planForSizing;
    const chapterCount = planForSizing.chapters;
    const synopsisStr = String(adaptationSynopsis || "")
      .trim()
      .slice(0, ADAPTATION_BOUNDS.maxSynopsisChars);
    const parsedOutline = parseAdaptationOutlineFromSynopsis(synopsisStr);
    cleanText = synopsisStr;
    chapters = Array.from({ length: chapterCount }, (_, idx) => ({
      index: idx + 1,
      title: cleanNumeralFreeHeading(parsedOutline[idx]?.title || "", idx),
      text: "",
      wordCount: planForSizing.targetWordsPerChapter,
      charCount: planForSizing.estimatedCharsPerChapter,
    }));
  } else {
    const cachedReclean =
      typeof recleanToken === "string" && recleanToken.trim()
        ? analysisCache.get(recleanToken.trim())
        : undefined;

    if (cachedReclean && (cachedReclean.epubBuffer || cachedReclean.uncleanedRawText)) {
      sourceKind = cachedReclean.metrics.sourceKind;
      resolvedUrl = cachedReclean.sourceUrl;
      headerHints = cachedReclean.headerHints || {};
      if (cachedReclean.epubBuffer) {
        cachedEpubBuffer = cachedReclean.epubBuffer;
        parsedEpub = await parseEpubBuffer(cachedReclean.epubBuffer, {
          stripFrontBackMatter: normalizedCleaningOptions.stripFrontBackMatter,
          cleanHeadingTitle: cleanNumeralFreeHeading,
        });
        extractedRaw = parsedEpub.fullRawText;
      } else {
        extractedRaw = cachedReclean.uncleanedRawText || "";
      }
    } else if (typeof sourceUrl === "string" && sourceUrl.trim()) {
      sourceKind = "url";
      const trimmedUrl = sourceUrl.trim();
      if (
        /^wikisource:/i.test(trimmedUrl) ||
        /^https?:\/\/en\.wikisource\.org\/wiki\//i.test(trimmedUrl)
      ) {
        const ws = await fetchWikisourceFullText(trimmedUrl);
        resolvedUrl = ws.sourceUrl;
        extractedRaw = ws.text;
        if (!titleHint && ws.title) {
          headerHints.title = ws.title;
        }
      } else {
        const fetched = await fetchSafePublicBookBuffer(trimmedUrl);
        resolvedUrl = fetched.finalUrl;
        const isZip =
          fetched.buffer.length >= 4 &&
          fetched.buffer[0] === 0x50 &&
          fetched.buffer[1] === 0x4b &&
          fetched.buffer[2] === 0x03 &&
          fetched.buffer[3] === 0x04;
        if (
          isZip ||
          fetched.contentType.includes("epub") ||
          /\.epub(?:$|\?)/i.test(resolvedUrl)
        ) {
          cachedEpubBuffer = fetched.buffer;
          parsedEpub = await parseEpubBuffer(fetched.buffer, {
            stripFrontBackMatter: normalizedCleaningOptions.stripFrontBackMatter,
            cleanHeadingTitle: cleanNumeralFreeHeading,
          });
          extractedRaw = parsedEpub.fullRawText;
        } else if (
          fetched.contentType.includes("html") ||
          /\.html?(?:$|\?)/i.test(resolvedUrl)
        ) {
          extractedRaw = htmlToPlainText(fetched.buffer.toString("utf8"));
        } else {
          extractedRaw = fetched.buffer.toString("utf8");
        }
      }
    } else if (typeof epubBase64 === "string" && epubBase64.trim()) {
      sourceKind = "file";
      const buf = Buffer.from(epubBase64, "base64");
      if (buf.byteLength > MAX_SOURCE_BYTES) {
        throw new PipelineHttpError(413, "Uploaded EPUB exceeds 6 MB size limit.");
      }
      cachedEpubBuffer = buf;
      parsedEpub = await parseEpubBuffer(buf, {
        stripFrontBackMatter: normalizedCleaningOptions.stripFrontBackMatter,
        cleanHeadingTitle: cleanNumeralFreeHeading,
      });
      extractedRaw = parsedEpub.fullRawText;
    } else if (typeof rawText === "string" && rawText.trim()) {
      sourceKind = fileName ? "file" : "paste";
      if (Buffer.byteLength(rawText, "utf8") > MAX_SOURCE_BYTES) {
        throw new PipelineHttpError(413, "Uploaded text exceeds 6 MB size limit.");
      }
      extractedRaw =
        (typeof fileName === "string" && /\.html?$/i.test(fileName)) ||
        /^\s*<(?:!doctype|html)/i.test(rawText)
          ? htmlToPlainText(rawText)
          : rawText;
    } else {
      throw new PipelineHttpError(
        400,
        "Provide a sourceUrl, uploaded file, pasted text, or use Editorial Adaptation mode.",
      );
    }

    if (parsedEpub) {
      headerHints = {
        title: headerHints.title || parsedEpub.metadata.title,
        author: headerHints.author || parsedEpub.metadata.author,
        year: headerHints.year || parsedEpub.metadata.year,
      };
    } else {
      const extractedHints = extractGutenbergHeaderHints(extractedRaw);
      headerHints = {
        title: headerHints.title || extractedHints.title,
        author: headerHints.author || extractedHints.author,
        year: headerHints.year,
      };
    }

    const hasCustomMarkers = Boolean(
      normalizedCleaningOptions.startMarker || normalizedCleaningOptions.endMarker,
    );

    if (parsedEpub && parsedEpub.usedSemanticChapters && !hasCustomMarkers) {
      chapters = parsedEpub.chapters.map((ch) => ({
        index: ch.index,
        title: ch.title,
        text: ch.text,
        wordCount: ch.wordCount,
        charCount: ch.charCount,
      }));
      cleanText = parsedEpub.plainText;

      if (cleanText.length < 300) {
        throw new PipelineHttpError(
          400,
          "Cleaned EPUB text is too short (fewer than 300 characters). Try disabling Front/Back Matter stripping.",
        );
      }

      const trimmedTotal = Math.max(0, parsedEpub.fullRawText.length - cleanText.length);
      const openingCompact = cleanText.slice(0, 260).replace(/\s+/g, " ").trim();
      const closingCompact = cleanText.slice(-260).replace(/\s+/g, " ").trim();
      cleaningReport = {
        originalCharCount: parsedEpub.fullRawText.length,
        cleanedCharCount: cleanText.length,
        frontMatterCharsTrimmed: trimmedTotal,
        backMatterCharsTrimmed: 0,
        ocrFixesApplied: 0,
        illustrationTagsRemoved: 0,
        runningHeadersRemoved: parsedEpub.stats.skippedSpineFiles,
        openingSnippet: openingCompact,
        closingSnippet: closingCompact,
        appliedStartMarker: null,
        appliedEndMarker: null,
      };

      const epubValidation = validateSourceSplit({
        sourceText: cleanText,
        chapters,
        usedSyntheticChunking: false,
      });
      sourceParsingNotes = `Parsed directly from ${
        parsedEpub.metadata.isStandardEbooks ? "Standard Ebooks" : "EPUB"
      } semantic spine (${chapters.length} chapters extracted, ${
        parsedEpub.stats.skippedSpineFiles
      } front/back-matter sections skipped).`;
      sourceParseReport = {
        method: "epub_semantic",
        roundsUsed: 0,
        maxRounds: MAX_SOURCE_PARSE_ROUNDS,
        passed: epubValidation.passed,
        score: epubValidation.score,
        errors: epubValidation.errors,
        warnings: epubValidation.warnings,
      };
    } else {
      const textToClean =
        parsedEpub && normalizedCleaningOptions.stripFrontBackMatter && !hasCustomMarkers
          ? parsedEpub.plainText
          : extractedRaw;
      const cleaned = deepCleanBookSource(textToClean, normalizedCleaningOptions);
      cleanText = cleaned.cleanedText;
      cleaningReport = cleaned.report;

      if (cleanText.length < 300) {
        throw new PipelineHttpError(
          400,
          "Cleaned book text is too short (fewer than 300 characters). Try relaxing your Start/End markers or disabling Front/Back Matter stripping.",
        );
      }
      const splitMeta = splitBookTextIntoChaptersWithMeta(cleanText);
      chapters = splitMeta.chapters;

      const useAdaptiveParser =
        rawUseAdaptiveSourceParser !== false &&
        reimportOptions?.useAdaptiveSourceParser !== false;
      const adaptiveResult: AdaptiveSourceParseResult = await parseSourceWithAdaptiveValidation({
        gAI: deps.getGenAI(),
        title:
          (typeof titleHint === "string" && titleHint.trim()) ||
          headerHints.title ||
          "Untitled Work",
        author:
          (typeof authorHint === "string" && authorHint.trim()) ||
          headerHints.author ||
          "Unknown Author",
        sourceText: cleanText,
        heuristicChapters: chapters,
        usedSyntheticChunking: splitMeta.usedSyntheticChunking,
        reimportReason: typeof reimportReason === "string" ? reimportReason : null,
        useAdaptiveSourceParser: useAdaptiveParser,
      });
      chapters = adaptiveResult.chapters;
      cleanText = adaptiveResult.cleanedBodyText;
      sourceParsingNotes = adaptiveResult.parsingNotes;
      sourceParseReport = {
        method: adaptiveResult.method,
        roundsUsed: adaptiveResult.roundsUsed,
        maxRounds: adaptiveResult.maxRounds,
        passed: adaptiveResult.validation.passed,
        score: adaptiveResult.validation.score,
        errors: adaptiveResult.validation.errors,
        warnings: adaptiveResult.validation.warnings,
      };
    }
  }

  const title =
    (typeof titleHint === "string" && titleHint.trim()) ||
    headerHints.title ||
    (typeof fileName === "string"
      ? fileName.replace(/\.(?:txt|html?|epub)$/i, "").replace(/[_-]+/g, " ").trim()
      : "Untitled Work");
  const author =
    (typeof authorHint === "string" && authorHint.trim()) ||
    headerHints.author ||
    "Unknown Author";
  const year =
    (typeof yearHint === "string" && yearHint.trim()) ||
    headerHints.year ||
    "";

  const safety = screenBookContentSafety({
    title,
    author,
    sampleText: cleanText,
  });
  if (!safety.allowed) {
    throw new PipelineHttpError(
      400,
      safety.reason || "Content blocked by library safety policy.",
    );
  }

  const suggestedId = slugifyBookId(title);
  const modeDetection = detectRecommendedBookMode({
    title,
    author,
    year,
    rawText: cleanText,
    sourceKind,
  });
  const suggestedScores = lookupSuggestedCatalogScores({
    novelId: suggestedId,
    title,
    author,
  });

  const wordCount =
    sourceKind === "adaptation"
      ? chapters.reduce((sum, ch) => sum + ch.wordCount, 0)
      : countWords(cleanText);
  const charCount =
    sourceKind === "adaptation"
      ? chapters.reduce((sum, ch) => sum + ch.charCount, 0)
      : cleanText.length;

  const metrics: AnalyzedBookMetrics = {
    title,
    author,
    year: year || undefined,
    suggestedId,
    sourceKind,
    sourceUrl: resolvedUrl,
    detectedBookMode: modeDetection.mode,
    detectedModeReason: modeDetection.reason,
    suggestedGreatestBooksScore: suggestedScores.suggestedGreatestBooksScore,
    suggestedGreatestAuthorScore: suggestedScores.suggestedGreatestAuthorScore,
    charCount,
    wordCount,
    chapterCount: chapters.length,
    estimatedDialogs:
      sourceKind === "adaptation" && adaptationLengthPlan
        ? chapters.length *
          (adaptationLengthPlan.targetScenesPerChapter * adaptationLengthPlan.targetDialogsPerScene +
            1)
        : Math.max(
            chapters.length * 6,
            Math.round(wordCount / 65) + chapters.length,
          ),
    estimatedBookPages:
      sourceKind === "adaptation" && adaptationLengthPlan
        ? adaptationLengthPlan.targetPages
        : Math.max(1, Math.round(wordCount / 250)),
    estimatedUnabridgedMinutes: Math.max(5, Math.round(wordCount / 225)),
    estimatedAbridgedMinutes: Math.max(
      5,
      Math.round((wordCount * (sourceKind === "adaptation" ? 0.14 : 0.18)) / 225),
    ),
    chaptersPreview: chapters.map((ch) => ({
      index: ch.index,
      title: ch.title,
      wordCount: ch.wordCount,
      charCount: ch.charCount,
    })),
  };

  const normalizedOptions: ImportPipelineOptions = {
    bookMode: normalizeBookMode(options?.bookMode, modeDetection.mode),
    includeAbridged: options?.includeAbridged !== false,
    generateCover: options?.generateCover !== false,
    runCoverCritic: options?.runCoverCritic !== false,
    generateSprites: options?.generateSprites !== false,
    autoAssignVoices: options?.autoAssignVoices !== false,
    runValidationHarness: options?.runValidationHarness !== false,
    pauseForReview: options?.pauseForReview !== false,
    indexForSearch: options?.indexForSearch !== false && isSqlConfigured(),
    generateEmbeddings: Boolean(options?.generateEmbeddings) && isSqlConfigured(),
    maxChapters:
      typeof options?.maxChapters === "number" && options.maxChapters > 0
        ? Math.min(chapters.length, Math.floor(options.maxChapters))
        : null,
  };

  const estimate = estimateImportCost(metrics, normalizedOptions, {
    originalPageLength: normalizedOriginalPageLength,
  });

  pruneAnalysisCache();
  const analysisToken = crypto.randomBytes(16).toString("hex");
  const entry: CachedAnalysisEntry = {
    token: analysisToken,
    createdAt: Date.now(),
    rawText: sourceKind === "adaptation" ? "" : cleanText,
    uncleanedRawText: sourceKind === "adaptation" ? undefined : extractedRaw,
    epubBuffer: sourceKind === "adaptation" ? undefined : cachedEpubBuffer,
    sourceUrl: resolvedUrl,
    headerHints,
    adaptationSynopsis: sourceKind === "adaptation" ? cleanText : undefined,
    chapters,
    metrics,
    sourceParsingNotes,
    sourceParseReport,
  };
  analysisCache.set(analysisToken, entry);

  return {
    analysisToken,
    entry,
    metrics,
    estimate,
    cleaningReport,
    cleaningOptions: sourceKind === "adaptation" ? null : normalizedCleaningOptions,
    sourceParseReport,
    capabilities: {
      s3Ready: Boolean(deps.getS3Client() && deps.getS3Bucket()),
      geminiReady: Boolean(deps.getGenAI()),
      sqlReady: isSqlConfigured(),
      elevenLabsReady: Boolean((process.env.ELEVENLABS_API_KEY || "").trim()),
    },
    limits: {
      maxSourceParseRetries: MAX_SOURCE_PARSE_ROUNDS,
      maxChapterValidationRetries: MAX_REPAIR_ROUNDS,
    },
  };
}

async function createBookImportJobInternal(
  deps: BookImportPipelineDeps,
  payload: Record<string, any>,
  entryOverride?: CachedAnalysisEntry,
): Promise<ImportJobSnapshot> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket) {
    throw new PipelineHttpError(503, "AWS S3 is not configured on the server.");
  }

  const {
    analysisToken,
    novelId: rawNovelId,
    title,
    author,
    translatedBy: rawTranslatedBy,
    year,
    culture,
    greatestBooksScore,
    greatestAuthorScore,
    goodreadsRating,
    goodreadsUrl,
    originalPageLength: rawOriginalPageLength,
    wikidataId: rawWikidataId,
    openLibraryWorkId: rawOpenLibraryWorkId,
    wikipediaUrl: rawWikipediaUrl,
    shortOverview,
    isReimport,
    reimportOptions: rawReimportOptions,
    options,
    importedByUid,
    queueItemId: rawQueueItemId,
  } = payload || {};
  const cleanQueueItemId =
    typeof rawQueueItemId === "string" && rawQueueItemId.trim()
      ? rawQueueItemId.trim().slice(0, 128)
      : undefined;

  const entry =
    entryOverride ??
    (typeof analysisToken === "string" ? analysisCache.get(analysisToken) : undefined);

  if (!entry) {
    throw new PipelineHttpError(
      400,
      "Analysis session expired or missing. Please analyze the book source again.",
    );
  }

  const novelId = slugifyBookId(
    typeof rawNovelId === "string" && rawNovelId.trim()
      ? rawNovelId.trim()
      : entry.metrics.suggestedId,
  );

  if (!SAFE_NOVEL_ID_RE.test(novelId)) {
    throw new PipelineHttpError(
      400,
      "Book ID must be 2–80 lowercase letters, numbers, or hyphens.",
    );
  }

  const inflightCreate = activeBookCreateLocks.get(novelId);
  if (inflightCreate) {
    return inflightCreate;
  }

  const createPromise = (async (): Promise<ImportJobSnapshot> => {

  const reimportMode = Boolean(isReimport);
  const reimportOptions = reimportMode
    ? normalizeReimportPreservationOptions(rawReimportOptions)
    : undefined;

  let reimportSnapshot: ReimportSnapshot | null = null;
  if (reimportMode) {
    reimportSnapshot = await captureReimportSnapshot({
      novelId,
      s3Client,
      bucket,
      catalogDeps: deps.catalogDeps,
    });
  }

  const preserveExistingCover = Boolean(
    reimportMode &&
      reimportOptions?.preserveCover &&
      reimportSnapshot?.cover.exists,
  );

  const normalizedOptions: ImportPipelineOptions = {
    bookMode: normalizeBookMode(options?.bookMode, entry.metrics.detectedBookMode),
    includeAbridged: options?.includeAbridged !== false,
    generateCover: preserveExistingCover ? false : options?.generateCover !== false,
    runCoverCritic: preserveExistingCover ? false : options?.runCoverCritic !== false,
    generateSprites: options?.generateSprites !== false,
    autoAssignVoices: options?.autoAssignVoices !== false,
    runValidationHarness: options?.runValidationHarness !== false,
    pauseForReview: options?.pauseForReview !== false,
    indexForSearch: options?.indexForSearch !== false && isSqlConfigured(),
    generateEmbeddings: Boolean(options?.generateEmbeddings) && isSqlConfigured(),
    maxChapters:
      typeof options?.maxChapters === "number" && options.maxChapters > 0
        ? Math.min(entry.chapters.length, Math.floor(options.maxChapters))
        : null,
  };

  const targetChapters =
    normalizedOptions.maxChapters && normalizedOptions.maxChapters > 0
      ? entry.chapters.slice(0, normalizedOptions.maxChapters)
      : entry.chapters;

  const estimate = estimateImportCost(entry.metrics, normalizedOptions, {
    existingSpriteCount:
      reimportMode && reimportOptions?.preserveSpritesAndCharacterIds !== false
        ? reimportSnapshot?.characterAudit.principalSpriteCharacterIds?.length ??
          reimportSnapshot?.characterAudit.spriteCharacterIds.length ??
          0
        : 0,
    preserveExistingSprites: Boolean(
      reimportMode && reimportOptions?.preserveSpritesAndCharacterIds !== false,
    ),
    estimatedCastSize:
      reimportMode &&
      reimportSnapshot &&
      (reimportSnapshot.characterAudit.principalCharacterIds?.length || 0) > 0
        ? reimportSnapshot.characterAudit.principalCharacterIds.length
        : undefined,
    originalPageLength:
      normalizeOriginalPageLength(rawOriginalPageLength) ??
      reimportSnapshot?.metadata?.originalPageLength ??
      null,
  });
  const existingMeta =
    reimportMode && reimportOptions?.preserveMetadata ? reimportSnapshot?.metadata || null : null;
  const finalTitle =
    (typeof title === "string" && title.trim()) ||
    existingMeta?.title ||
    entry.metrics.title;
  const finalAuthor =
    (typeof author === "string" && author.trim()) ||
    existingMeta?.author ||
    entry.metrics.author;

  // Strictly enforce a single non-completed S3 scratch workspace per book.
  const existingPlans = await listScratchPlansFromS3(s3Client, bucket, 500);
  const matchingPlans = existingPlans
    .filter((p) =>
      doesScratchPlanMatchBook(p, {
        novelId,
        title: finalTitle,
        author: finalAuthor,
        isReimport: reimportMode,
      }),
    )
    .sort((a, b) => compareRecoverableScratchPlans(a, b));

  if (matchingPlans.length > 0) {
    if (payload?.forceNew === true) {
      const runningConflict = matchingPlans.find((p) => isScratchPlanActivelyRunning(p));
      if (runningConflict) {
        const dupErr: any = new PipelineHttpError(
          409,
          `An import job (${runningConflict.jobId}) is already running for "${finalTitle}".`,
        );
        dupErr.code = "DUPLICATE_BOOK_ACTIVE";
        throw dupErr;
      }
      for (const stale of matchingPlans) {
        await invalidateScratchAndArchivedJob(s3Client, bucket, stale.jobId, {
          reason: "replaced_by_force_new_import",
          existingPlan: stale,
        });
      }
    } else {
      const reusablePlan = matchingPlans[0];
      // Soft-invalidate any inferior duplicate non-running scratch workspaces for this same book
      for (const dup of matchingPlans.slice(1)) {
        if (!isScratchPlanActivelyRunning(dup)) {
          await invalidateScratchAndArchivedJob(s3Client, bucket, dup.jobId, {
            reason: "duplicate_book_on_create_reuse",
            supersededByJobId: reusablePlan.jobId,
            existingPlan: dup,
          });
        }
      }
      if (cleanQueueItemId && !reusablePlan.queueItemId) {
        reusablePlan.queueItemId = cleanQueueItemId;
      }
      if (reusablePlan.status === "failed" || reusablePlan.status === "cancelled") {
        const targetStage = isResumableStageName(reusablePlan.stage)
          ? reusablePlan.stage
          : ((reusablePlan.lastResumableStage || "metadata") as ScratchPlanState["stage"]);
        reusablePlan.stage = targetStage;
        reusablePlan.status = "running";
        reusablePlan.error = null;
        reusablePlan.resumeCount = (reusablePlan.resumeCount || 0) + 1;
        reusablePlan.updatedAt = Date.now();
        appendPlanLog(
          reusablePlan,
          `Reusing existing recoverable S3 checkpoint (${reusablePlan.jobId}) at stage "${reusablePlan.stage}" (${reusablePlan.completedChapterIndices.length}/${reusablePlan.totalChapters} ch done) instead of starting a new import.`,
        );
        await saveScratchPlan(s3Client, bucket, reusablePlan);
      } else {
        appendPlanLog(
          reusablePlan,
          `Attached to existing S3 checkpoint (${reusablePlan.jobId}, status "${reusablePlan.status}", stage "${reusablePlan.stage}") instead of starting a duplicate import.`,
        );
        await saveScratchPlan(s3Client, bucket, reusablePlan);
      }
      if (!reimportMode) {
        await markImportQueueMatchingBookInProgressInNeon({
          queueItemId: reusablePlan.queueItemId || cleanQueueItemId,
          title: reusablePlan.title,
          author: reusablePlan.author,
        }).catch(() => {});
      }
      return buildSnapshotFromPlan(
        s3Client,
        bucket,
        reusablePlan,
        reusablePlan.status === "awaiting_review",
      );
    }
  }

  const jobId = `imp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  const parsedBookScore =
    typeof greatestBooksScore === "number" && greatestBooksScore >= 1 && greatestBooksScore <= 100
      ? Math.round(greatestBooksScore)
      : reimportSnapshot?.greatestBooksScore ??
        entry.metrics.suggestedGreatestBooksScore ??
        null;
  const parsedAuthorScore =
    typeof greatestAuthorScore === "number" &&
    greatestAuthorScore >= 1 &&
    greatestAuthorScore <= 100
      ? Math.round(greatestAuthorScore)
      : reimportSnapshot?.greatestAuthorScore ??
        entry.metrics.suggestedGreatestAuthorScore ??
        null;
  const parsedGrRating =
    typeof goodreadsRating === "number" && goodreadsRating >= 0 && goodreadsRating <= 5
      ? Number(goodreadsRating.toFixed(2))
      : typeof existingMeta?.goodreadsRating === "number"
        ? existingMeta.goodreadsRating
        : null;
  const cleanGrUrl =
    typeof goodreadsUrl === "string" && /^https?:\/\//i.test(goodreadsUrl.trim())
      ? goodreadsUrl.trim().slice(0, 400)
      : existingMeta?.goodreadsUrl || "";

  const preservedPremise = resolvePreservedBookPremise({
    novelId,
    title: finalTitle,
    author: finalAuthor,
    candidatePremise:
      (typeof shortOverview === "string" && shortOverview.trim()) ||
      reimportSnapshot?.shortOverview ||
      undefined,
  });

  const canSkipMetadataStage = Boolean(
    reimportMode &&
      reimportOptions?.preserveMetadata &&
      reimportSnapshot?.metadataAudit.canPreserveDirectly &&
      existingMeta,
  );
  const preservedGenres = existingMeta
    ? (Array.isArray(existingMeta.genre)
        ? existingMeta.genre
        : existingMeta.genre
          ? [existingMeta.genre]
          : []
      ).filter((g) => (AUDITED_GENRES as readonly string[]).includes(g))
    : [];
  const preservedMoods = existingMeta && Array.isArray(existingMeta.mood)
    ? existingMeta.mood.slice(0, 4)
    : [];

  const plan: ScratchPlanState = {
    version: 2,
    jobId,
    novelId,
    ...(cleanQueueItemId ? { queueItemId: cleanQueueItemId } : {}),
    ...(reimportMode ? { isReimport: true } : {}),
    ...(reimportOptions ? { reimportOptions } : {}),
    ...(reimportMode &&
    reimportOptions?.preserveThematicBackgrounds &&
    reimportSnapshot &&
    reimportSnapshot.themes.bespokeThemeKeys.length > 0
      ? { preservedBespokeThemeKeys: reimportSnapshot.themes.bespokeThemeKeys }
      : {}),
    ...(preserveExistingCover && existingMeta?.coverImage
      ? { preservedCoverImage: existingMeta.coverImage }
      : {}),
    ...(reimportMode &&
    reimportOptions?.preserveSpritesAndCharacterIds &&
    reimportSnapshot &&
    reimportSnapshot.characterAudit.spriteCharacterIds.length > 0
      ? { preservedSpriteIds: reimportSnapshot.characterAudit.spriteCharacterIds }
      : {}),
    ...(entry.sourceParsingNotes ? { sourceParsingNotes: entry.sourceParsingNotes } : {}),
    sourceUrl: entry.metrics.sourceUrl || existingMeta?.homepage,
    importedByUid: typeof importedByUid === "string" ? importedByUid : undefined,
    status: "running",
    stage: canSkipMetadataStage ? "characters" : "metadata",
    stageLabel: reimportMode
      ? canSkipMetadataStage
        ? "Preserved existing metadata — merging & enriching cast"
        : "Snapshot captured — updating metadata while preserving existing assets"
      : "Staged in S3 scratch — starting metadata extraction",
    progressPercent: canSkipMetadataStage ? 12 : 2,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    finishedAt: null,
    options: normalizedOptions,
    estimate,
    actualUsage: {
      textInputTokens: 0,
      textOutputTokens: 0,
      textThinkingTokens: 0,
      imageCount: 0,
      embeddingTokens: 0,
      s3PutCount: 0,
      s3BytesUploaded: 0,
      firestoreWrites: 0,
    },
    actualCostUsd: 0,
    logs: [],
    error: null,
    title: finalTitle,
    author: finalAuthor,
    ...(() => {
      const detectedTranslator =
        (typeof rawTranslatedBy === "string" && rawTranslatedBy.trim()) ||
        existingMeta?.translatedBy ||
        reimportSnapshot?.metadata?.translatedBy ||
        extractTranslatorFromImportSource(
          entry.metrics.sourceUrl || existingMeta?.homepage,
          entry.rawText,
        );
      return detectedTranslator
        ? { translatedBy: detectedTranslator.trim().slice(0, 160) }
        : {};
    })(),
    ...(() => {
      const initWiki = normalizeWikidataId(
        (typeof rawWikidataId === "string" && rawWikidataId.trim()) ||
          existingMeta?.wikidataId ||
          reimportSnapshot?.metadata?.wikidataId,
      );
      const initOl = normalizeOpenLibraryWorkId(
        (typeof rawOpenLibraryWorkId === "string" && rawOpenLibraryWorkId.trim()) ||
          existingMeta?.openLibraryWorkId ||
          reimportSnapshot?.metadata?.openLibraryWorkId,
      );
      const candidateWikiUrl =
        (typeof rawWikipediaUrl === "string" && rawWikipediaUrl.trim()) ||
        existingMeta?.wikipediaUrl ||
        reimportSnapshot?.metadata?.wikipediaUrl ||
        "";
      const initWikiUrl = /^https?:\/\/[^/]*wikipedia\.org\//i.test(candidateWikiUrl)
        ? candidateWikiUrl.slice(0, 400)
        : undefined;
      return {
        ...(initWiki ? { wikidataId: initWiki } : {}),
        ...(initOl ? { openLibraryWorkId: initOl } : {}),
        ...(initWikiUrl ? { wikipediaUrl: initWikiUrl } : {}),
      };
    })(),
    year:
      (typeof year === "string" && year.trim()) ||
      existingMeta?.year ||
      entry.metrics.year ||
      "",
    description: existingMeta?.description || "",
    shortOverview: preservedPremise.premise,
    stylePrompt: existingMeta?.stylePrompt || "",
    accentColor: existingMeta?.accentColor || "#5c4d3c",
    culture: (typeof culture === "string" && culture.trim().toLowerCase()) || "british",
    genre: preservedGenres,
    mood: preservedMoods,
    greatestBooksScore: parsedBookScore,
    greatestAuthorScore: parsedAuthorScore,
    goodreadsRating: parsedGrRating,
    goodreadsUrl: cleanGrUrl,
    ...(() => {
      const initOriginalPageLength = normalizeOriginalPageLength(
        rawOriginalPageLength ??
          existingMeta?.originalPageLength ??
          reimportSnapshot?.metadata?.originalPageLength,
      );
      return initOriginalPageLength ? { originalPageLength: initOriginalPageLength } : {};
    })(),
    totalChapters: targetChapters.length,
    completedChapterIndices: [],
    abridgedCompletedIndices: [],
    chapterTitles: {},
    validationReport: null,
    repairedChapterIds: [],
    repairRoundsUsed: 0,
    pendingRepairQueue: [],
    hasCoverDraft: false,
    coverRevision: 0,
    coverCritic: null,
    voicesAssigned: 0,
    voiceAuditSummary: null,
    lastResumableStage: canSkipMetadataStage ? "characters" : "metadata",
    resumeCount: 0,
    stageHistory: {},
    errors: [],
    sourceParseReport: entry.sourceParseReport || null,
  };

  if (reimportMode && reimportSnapshot) {
    await s3WriteGzipJson(
      s3Client,
      bucket,
      scratchKey(jobId, "reimport-snapshot.json.gz"),
      reimportSnapshot,
      plan,
    );
    appendPlanLog(
      plan,
      `Reimport Harness snapshot captured for "${novelId}": cover=${reimportSnapshot.cover.exists ? (preserveExistingCover ? "KEEP" : "REGENERATE") : "MISSING"}, bespokePlates=${reimportSnapshot.themes.bespokeThemeKeys.length} (${reimportOptions?.preserveThematicBackgrounds ? "KEEP & REUSE" : "REPLACE"}), sprites=${reimportSnapshot.characterAudit.spriteCharacterIds.length} (${reimportOptions?.preserveSpritesAndCharacterIds ? "KEEP IDs" : "FRESH"}), validVoices=${reimportSnapshot.characterAudit.validVoiceCharacterIds.length} (${reimportOptions?.preserveVoices ? "KEEP" : "REASSIGN"}), metadata=${canSkipMetadataStage ? "PRESERVED (skipped LLM call)" : "UPDATING"}.`,
    );
  }

  if (entry.sourceParseReport) {
    appendPlanLog(
      plan,
      `Source parser [${entry.sourceParseReport.method}]: ${targetChapters.length} chapters, validation=${entry.sourceParseReport.passed ? "PASSED" : "WARNINGS"} (score ${entry.sourceParseReport.score}/100, retries ${entry.sourceParseReport.roundsUsed}/${entry.sourceParseReport.maxRounds}).`,
    );
    const parseStepInput: Record<string, unknown> = {
      title: finalTitle,
      author: finalAuthor,
      sourceUrl: plan.sourceUrl || null,
      method: entry.sourceParseReport.method,
      chapterCount: targetChapters.length,
      score: entry.sourceParseReport.score,
      roundsUsed: entry.sourceParseReport.roundsUsed,
      maxRounds: entry.sourceParseReport.maxRounds,
      rawTextChars: entry.rawText.length,
    };
    for (const parseErrMsg of entry.sourceParseReport.errors || []) {
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
        kind: "source_parse",
        stage: "source_parse",
        severity: "error",
        code: "SOURCE_PARSE_ERROR",
        message: parseErrMsg,
        params: {
          method: entry.sourceParseReport.method,
          score: entry.sourceParseReport.score,
          chapterCount: targetChapters.length,
          roundsUsed: entry.sourceParseReport.roundsUsed,
        },
        stepInput: parseStepInput,
      });
    }
    for (const parseWarnMsg of entry.sourceParseReport.warnings || []) {
      await recordPlanErrorAndEnqueue(s3Client, bucket, plan, {
        kind: "source_parse",
        stage: "source_parse",
        severity: "warning",
        code: "SOURCE_PARSE_WARNING",
        message: parseWarnMsg,
        params: {
          method: entry.sourceParseReport.method,
          score: entry.sourceParseReport.score,
          chapterCount: targetChapters.length,
        },
        stepInput: parseStepInput,
      });
    }
  }

  if (preservedPremise.premise) {
    appendPlanLog(
      plan,
      `Preserved existing premise (${preservedPremise.source}): "${preservedPremise.premise}"`,
    );
  }

  appendPlanLog(
    plan,
    `Created durable S3 scratch workspace (${SCRATCH_PREFIX}/${jobId}/) & status record for "${finalTitle}" [${normalizedOptions.bookMode}, ${targetChapters.length} chapters].`,
  );

  await s3WriteGzipJson(
    s3Client,
    bucket,
    scratchKey(jobId, "source.json.gz"),
    {
      rawText: entry.rawText,
      adaptationSynopsis: entry.adaptationSynopsis,
      chapters: targetChapters,
    } satisfies ScratchSourcePayload,
    plan,
  );
  await saveScratchPlan(s3Client, bucket, plan);
  if (!reimportMode) {
    await markImportQueueMatchingBookInProgressInNeon({
      queueItemId: plan.queueItemId,
      title: plan.title,
      author: plan.author,
    }).catch(() => {});
  }

  return buildSnapshotFromPlan(s3Client, bucket, plan);
  })();

  activeBookCreateLocks.set(novelId, createPromise);
  try {
    return await createPromise;
  } finally {
    if (activeBookCreateLocks.get(novelId) === createPromise) {
      activeBookCreateLocks.delete(novelId);
    }
  }
}

async function stepBookImportJobInternal(
  deps: BookImportPipelineDeps,
  jobId: string,
): Promise<{ job: ImportJobSnapshot; hasMoreSteps: boolean }> {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new PipelineHttpError(400, "Invalid job ID");
  }
  if (activeStepLocks.has(jobId)) {
    throw new PipelineHttpError(409, "A step is already running for this import job.");
  }
  activeStepLocks.add(jobId);
  try {
    return await runWithImportContext({ jobId, source: "step" }, () =>
      executeOneImportStep(deps, jobId),
    );
  } finally {
    activeStepLocks.delete(jobId);
  }
}

async function publishBookImportJobInternal(
  deps: BookImportPipelineDeps,
  jobId: string,
): Promise<ImportJobSnapshot> {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new PipelineHttpError(400, "Invalid job ID");
  }
  if (activeStepLocks.has(jobId)) {
    throw new PipelineHttpError(409, "This import job is currently busy.");
  }
  activeStepLocks.add(jobId);
  try {
    return await runWithImportContext({ jobId, source: "publish" }, () =>
      publishScratchJobAtomically(deps, jobId),
    );
  } catch (err: any) {
    const isQuotaHalt =
      isImportQuotaHaltError(err) ||
      isCreditOrQuotaError(err) ||
      isImportQuotaHalted();
    const errMsg = err?.message || "Failed to publish book";
    const s3Client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (s3Client && bucket) {
      const failedPlan = await loadScratchPlan(s3Client, bucket, jobId).catch(() => null);
      if (failedPlan) {
        if (isQuotaHalt) {
          const haltEvent = isImportQuotaHaltError(err)
            ? err.event
            : tripImportQuotaHalt({
                provider: "API",
                err,
                jobId: failedPlan.jobId,
                novelId: failedPlan.novelId,
                title: failedPlan.title,
              });
          failedPlan.status = "cancelled";
          failedPlan.lastResumableStage = "publishing";
          failedPlan.error = null;
          failedPlan.stageLabel =
            "Auto-paused (credits/quota limit) during publish — draft preserved";
          appendPlanLog(
            failedPlan,
            `Auto-paused during publish due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason} (S3 draft preserved for resume).`,
          );
          await saveScratchPlan(s3Client, bucket, failedPlan).catch(() => {});
          throw new ImportQuotaHaltError(haltEvent);
        }
        failedPlan.status = "failed";
        failedPlan.lastResumableStage = "publishing";
        failedPlan.error = errMsg;
        failedPlan.stageLabel = `Publish failed — S3 draft preserved for retry`;
        recordStageTransition(failedPlan, "publishing", "failed", errMsg);
        await recordPlanErrorAndEnqueue(s3Client, bucket, failedPlan, {
          kind: "stage_error",
          stage: "publishing",
          severity: "error",
          code: "PUBLISH_FAILED",
          message: `Atomic publish failed: ${errMsg}`,
          params: {
            novelId: failedPlan.novelId,
            isReimport: Boolean(failedPlan.isReimport),
            totalChapters: failedPlan.totalChapters,
            errorName: String(err?.name || "Error"),
          },
          stepInput: {
            jobId: failedPlan.jobId,
            novelId: failedPlan.novelId,
            title: failedPlan.title,
            author: failedPlan.author,
            isReimport: Boolean(failedPlan.isReimport),
            totalChapters: failedPlan.totalChapters,
            completedChapters: failedPlan.completedChapterIndices.length,
            abridgedCompletedChapters: failedPlan.abridgedCompletedIndices.length,
            hasCoverDraft: failedPlan.hasCoverDraft,
            generatedSpriteCount: (failedPlan.generatedSpriteIds || []).length,
            options: failedPlan.options,
          },
        });
        await saveScratchPlan(s3Client, bucket, failedPlan).catch(() => {});
      }
    }
    throw err;
  } finally {
    activeStepLocks.delete(jobId);
  }
}

async function cancelBookImportJobInternal(
  deps: BookImportPipelineDeps,
  jobId: string,
  reasonMessage?: string,
): Promise<ImportJobSnapshot> {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new PipelineHttpError(400, "Invalid job ID");
  }
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!s3Client || !bucket) {
    throw new PipelineHttpError(503, "S3 not configured");
  }
  const plan = await loadScratchPlan(s3Client, bucket, jobId);
  if (!plan) {
    throw new PipelineHttpError(404, "Import job not found");
  }
  plan.status = "cancelled";
  plan.stageLabel = `Paused at "${plan.stage}" — checkpoints saved on S3`;
  appendPlanLog(
    plan,
    reasonMessage || "Import paused by admin (S3 scratch checkpoints preserved for Resume).",
  );
  await saveScratchPlan(s3Client, bucket, plan);
  return buildSnapshotFromPlan(s3Client, bucket, plan, false);
}

async function getBookImportJobInternal(
  deps: BookImportPipelineDeps,
  jobId: string,
  includeReviewDraft = true,
): Promise<ImportJobSnapshot | null> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3Client && bucket) {
    const plan = await loadScratchPlan(s3Client, bucket, jobId);
    if (plan) {
      const snap = await buildSnapshotFromPlan(s3Client, bucket, plan, includeReviewDraft);
      const recentCompleted = recentCompletedJobs.get(jobId);
      if (snap.status === "completed" && !snap.result) {
        if (recentCompleted?.result) {
          snap.result = recentCompleted.result;
        } else {
          // Hydrate catalog record from S3 manifest so completed jobs still carry result.record across restarts
          const manifest = await loadCatalogManifestFromS3(deps, false).catch(() => null);
          const manifestRecord = manifest?.books?.find((b) => b.id === snap.novelId);
          if (manifestRecord) {
            snap.result = {
              record: manifestRecord,
              s3Keys: [],
              coverGenerated: Boolean(plan.hasCoverDraft),
              spritesGenerated: (plan.generatedSpriteIds || []).length,
              spritesPreserved: (plan.skippedExistingSpriteIds || []).length,
              voicesAssigned: plan.voicesAssigned || 0,
              voiceRegistrySynced: false,
              searchIndexed: false,
              embeddingsGenerated: 0,
            };
          }
        }
      }
      return snap;
    }
  }
  const completed = recentCompletedJobs.get(jobId);
  if (completed) return completed;
  return null;
}

// ============================================================================
// Express Route Registration
// ============================================================================

export function registerBookImportRoutes(
  app: Express,
  deps: BookImportPipelineDeps,
): void {
  const headlessWorker = new HeadlessImportWorker({
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    getGenAI: deps.getGenAI,
    searchMultiArchiveSources: async (params) => searchMultiArchiveSources(params),
    researchAdaptationMaterial: async (params) => researchAdaptationMaterial(params),
    captureReimportSnapshot: async (novelId) => {
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        throw new Error("AWS S3 is not configured on the server.");
      }
      return captureReimportSnapshot({
        novelId,
        s3Client,
        bucket,
        catalogDeps: deps.catalogDeps,
      });
    },
    analyzeBookSource: async (body) => analyzeBookSourceInternal(deps, body),
    createBookImportJob: async (payload, entryOverride) =>
      createBookImportJobInternal(deps, payload, entryOverride as CachedAnalysisEntry | undefined),
    stepBookImportJob: async (jobId) => stepBookImportJobInternal(deps, jobId),
    publishBookImportJob: async (jobId) => publishBookImportJobInternal(deps, jobId),
    cancelBookImportJob: async (jobId, reasonMessage) =>
      cancelBookImportJobInternal(deps, jobId, reasonMessage),
    getBookImportJob: async (jobId) => getBookImportJobInternal(deps, jobId, false),
    findRecoverableScratchJob: async (criteria) =>
      findRecoverableScratchJobInternal(deps, criteria),
    findRecoverableScratchJobsForItems: async (items, excludeJobIds) =>
      findRecoverableScratchJobsForItemsInternal(deps, items, excludeJobIds),
    listLibraryCatalogBooks: async (forceRefresh = false): Promise<LibraryCatalogLookupEntry[]> => {
      const effectiveCatalogDeps: CatalogStoreDeps = deps.catalogDeps || {
        getS3Client: deps.getS3Client,
        getS3Bucket: deps.getS3Bucket,
      };
      const [coreEntry, manifest] = await Promise.all([
        loadCatalogBundleFromS3("core", effectiveCatalogDeps, Boolean(forceRefresh)).catch(
          () => null,
        ),
        loadCatalogManifestFromS3(deps, Boolean(forceRefresh)).catch(() => null),
      ]);
      const byId = new Map<string, LibraryCatalogLookupEntry>();
      for (const novel of coreEntry?.payload?.novelsMetadata || []) {
        if (!novel?.id) continue;
        byId.set(novel.id, {
          id: novel.id,
          title: String(novel.title || ""),
          author: String(novel.author || ""),
          ...(novel.wikidataId ? { wikidataId: novel.wikidataId } : {}),
          ...(novel.openLibraryWorkId ? { openLibraryWorkId: novel.openLibraryWorkId } : {}),
        });
      }
      for (const rec of manifest?.payload?.records || []) {
        const id = rec?.metadata?.id || rec?.id;
        if (!id) continue;
        const prev = byId.get(id);
        byId.set(id, {
          id,
          title: String(rec?.metadata?.title || prev?.title || ""),
          author: String(rec?.metadata?.author || prev?.author || ""),
          ...((rec?.metadata?.wikidataId || prev?.wikidataId)
            ? { wikidataId: rec?.metadata?.wikidataId || prev?.wikidataId }
            : {}),
          ...((rec?.metadata?.openLibraryWorkId || prev?.openLibraryWorkId)
            ? { openLibraryWorkId: rec?.metadata?.openLibraryWorkId || prev?.openLibraryWorkId }
            : {}),
        });
      }
      return Array.from(byId.values());
    },
  });

  const QUEUE_RECTIFY_MARKER_S3_KEY = "import-scratch/headless-worker/rectify-v3.json";
  const RECTIFY_LOGS_PREFIX = "import-scratch/headless-worker/rectification-logs";
  const RECTIFY_LOGS_INDEX_S3_KEY = `${RECTIFY_LOGS_PREFIX}/index.json`;
  const SAFE_RECTIFY_RUN_ID_RE = /^rect_[a-z0-9]+_[a-f0-9]{6,12}$/i;

  interface RectificationActionLogEntry {
    timestamp: number;
    action:
      | "invalidate_orphan_scratch"
      | "invalidate_duplicate_scratch"
      | "invalidate_published_scratch"
      | "invalidate_duplicate_archive"
      | "repair_plan_from_artifacts"
      | "reset_stuck_scratch_plan"
      | "rectify_batch_state";
    jobId?: string;
    novelId?: string;
    title?: string;
    supersededByJobId?: string | null;
    reason: string;
    details?: Record<string, unknown>;
  }

  interface RectificationRollbackData {
    version: 1;
    preBatchState: unknown | null;
    preBatchHistory: unknown[] | null;
    batchStateChanged: boolean;
    batchHistoryChanged: boolean;
    modifiedPlans: Array<{
      jobId: string;
      reason: string;
      beforePlan: ScratchPlanState;
    }>;
    invalidatedScratchFolders: Array<{
      jobId: string;
      reason: string;
      supersededByJobId?: string | null;
      hadPlan: boolean;
      hadArchive: boolean;
      markerKey?: string;
      beforePlan?: ScratchPlanState | null;
      beforeArchive?: ImportJobStatusRecord | null;
    }>;
    invalidatedArchives: Array<{
      jobId: string;
      reason: string;
      supersededByJobId?: string | null;
      beforeArchive: ImportJobStatusRecord;
    }>;
  }

  interface RectificationRunLogDocument {
    version: 1;
    runId: string;
    trigger: "boot_auto" | "manual";
    startedAt: number;
    completedAt: number;
    reversedAt: number | null;
    reversedSummary?: Record<string, unknown> | null;
    logS3Key: string;
    report: Record<string, unknown>;
    actions: RectificationActionLogEntry[];
    rollbackData: RectificationRollbackData;
  }

  interface RectificationLogIndexEntry {
    runId: string;
    trigger: "boot_auto" | "manual";
    startedAt: number;
    completedAt: number;
    reversedAt: number | null;
    actionCount: number;
    logS3Key: string;
    report: Record<string, unknown>;
  }

  const inspectScratchFolderArtifacts = async (
    s3Client: S3Client,
    bucket: string,
    jobId: string,
  ): Promise<{
    hasPlanJson: boolean;
    hasSourceJsonGz: boolean;
    hasCharactersJson: boolean;
    hasCoverDraft: boolean;
    hasInvalidationMarker: boolean;
    unabridgedIndices: number[];
    abridgedIndices: number[];
    spriteIds: string[];
    latestModifiedAt: number;
    objectCount: number;
  }> => {
    const prefix = `${SCRATCH_PREFIX}/${jobId}/`;
    let hasPlanJson = false;
    let hasSourceJsonGz = false;
    let hasCharactersJson = false;
    let hasCoverDraft = false;
    let hasInvalidationMarker = false;
    const unabridgedSet = new Set<number>();
    const abridgedSet = new Set<number>();
    const spriteSet = new Set<string>();
    let latestModifiedAt = 0;
    let objectCount = 0;

    let continuationToken: string | undefined;
    do {
      const listRes = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      for (const obj of listRes.Contents || []) {
        if (!obj.Key) continue;
        objectCount += 1;
        const mod = obj.LastModified ? obj.LastModified.getTime() : 0;
        if (mod > latestModifiedAt) latestModifiedAt = mod;
        const rel = obj.Key.slice(prefix.length);
        if (rel === "plan.json") hasPlanJson = true;
        else if (rel === "source.json.gz") hasSourceJsonGz = true;
        else if (rel === "characters.json") hasCharactersJson = true;
        else if (rel === "cover-draft.jpg") hasCoverDraft = true;
        else if (rel === "invalidated.json") hasInvalidationMarker = true;
        else {
          const unMatch = rel.match(/^chapters\/ch-(\d{4})\.json$/);
          if (unMatch) {
            const idx = Number.parseInt(unMatch[1], 10) - 1;
            if (idx >= 0) unabridgedSet.add(idx);
            continue;
          }
          const abMatch = rel.match(/^abridged\/ch-(\d{4})\.json$/);
          if (abMatch) {
            const idx = Number.parseInt(abMatch[1], 10) - 1;
            if (idx >= 0) abridgedSet.add(idx);
            continue;
          }
          const spMatch = rel.match(/^sprites\/([^/]+)\.jpg$/);
          if (spMatch && spMatch[1]) {
            spriteSet.add(spMatch[1]);
          }
        }
      }
      continuationToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
    } while (continuationToken);

    return {
      hasPlanJson,
      hasSourceJsonGz,
      hasCharactersJson,
      hasCoverDraft,
      hasInvalidationMarker,
      unabridgedIndices: Array.from(unabridgedSet).sort((a, b) => a - b),
      abridgedIndices: Array.from(abridgedSet).sort((a, b) => a - b),
      spriteIds: Array.from(spriteSet).sort(),
      latestModifiedAt,
      objectCount,
    };
  };

  const reconcilePlanFromBottomUpArtifacts = (
    plan: ScratchPlanState,
    artifacts: Awaited<ReturnType<typeof inspectScratchFolderArtifacts>>,
  ): boolean => {
    let changed = false;
    const totalCh = Math.max(
      plan.totalChapters || 0,
      artifacts.unabridgedIndices.length > 0
        ? artifacts.unabridgedIndices[artifacts.unabridgedIndices.length - 1] + 1
        : 0,
    );
    if (totalCh > 0 && plan.totalChapters !== totalCh) {
      plan.totalChapters = totalCh;
      changed = true;
    }

    const validUnabridged =
      totalCh > 0
        ? artifacts.unabridgedIndices.filter((i) => i >= 0 && i < totalCh)
        : artifacts.unabridgedIndices;
    const validAbridged =
      totalCh > 0
        ? artifacts.abridgedIndices.filter((i) => i >= 0 && i < totalCh)
        : artifacts.abridgedIndices;

    const sameNumArr = (a: number[] | undefined, b: number[]): boolean =>
      Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

    if (!sameNumArr(plan.completedChapterIndices, validUnabridged)) {
      plan.completedChapterIndices = validUnabridged;
      changed = true;
    }
    if (!sameNumArr(plan.abridgedCompletedIndices, validAbridged)) {
      plan.abridgedCompletedIndices = validAbridged;
      changed = true;
    }
    if (Boolean(plan.hasCoverDraft) !== artifacts.hasCoverDraft) {
      plan.hasCoverDraft = artifacts.hasCoverDraft;
      changed = true;
    }
    const prevSprites = Array.isArray(plan.generatedSpriteIds)
      ? [...plan.generatedSpriteIds].sort()
      : [];
    if (
      prevSprites.length !== artifacts.spriteIds.length ||
      prevSprites.some((id, idx) => id !== artifacts.spriteIds[idx])
    ) {
      plan.generatedSpriteIds = artifacts.spriteIds;
      changed = true;
    }

    // Recompute truthful resumable stage & progress percentage from actual S3 artifacts
    const safeTotal = Math.max(1, plan.totalChapters || 1);
    const hasMetadata = Boolean(
      plan.description?.trim() || (Array.isArray(plan.genre) && plan.genre.length > 0),
    );
    let computedStage: ScratchPlanState["stage"] = plan.stage;
    let computedProgress = Number(plan.progressPercent || 0);

    if (!artifacts.hasCharactersJson) {
      if (
        plan.stage !== "metadata" &&
        plan.stage !== "characters"
      ) {
        computedStage = hasMetadata ? "characters" : "metadata";
      }
      computedProgress = computedStage === "characters" ? 12 : 2;
    } else if (validUnabridged.length < safeTotal) {
      computedStage = "unabridged";
      computedProgress = Math.min(
        64,
        18 + Math.round((validUnabridged.length / safeTotal) * 46),
      );
    } else if (plan.options.includeAbridged && validAbridged.length < safeTotal) {
      computedStage = "abridged";
      computedProgress = 64 + Math.round((validAbridged.length / safeTotal) * 10);
    } else {
      // All chapters (and abridged highlights if enabled) exist on S3
      if (
        plan.stage === "metadata" ||
        plan.stage === "characters" ||
        plan.stage === "unabridged" ||
        plan.stage === "abridged"
      ) {
        computedStage = resolveNextStageAfter(
          plan.options.includeAbridged ? "abridged" : "unabridged",
          plan.options,
        );
        computedProgress = Math.max(computedProgress, 74);
      }
      if (computedStage === "cover" && artifacts.hasCoverDraft) {
        computedStage = resolveNextStageAfter("cover", plan.options);
        computedProgress = Math.max(computedProgress, 82);
      }
    }

    if (computedStage !== plan.stage) {
      plan.stage = computedStage;
      if (isResumableStageName(computedStage)) {
        plan.lastResumableStage = computedStage;
      }
      changed = true;
    }
    if (computedProgress !== plan.progressPercent) {
      plan.progressPercent = computedProgress;
      changed = true;
    }
    if (artifacts.latestModifiedAt > (plan.updatedAt || 0)) {
      plan.updatedAt = artifacts.latestModifiedAt;
      changed = true;
    }
    if (changed) {
      appendPlanLog(
        plan,
        `Bottom-up S3 scan verified artifacts (${validUnabridged.length}/${safeTotal} ch, ${validAbridged.length} abridged, cover=${artifacts.hasCoverDraft ? "yes" : "no"}, sprites=${artifacts.spriteIds.length}) → stage "${plan.stage}" (${plan.progressPercent}%).`,
      );
    }
    return changed;
  };

  const rectifyJobQueueInternal = async (opts?: { force?: boolean }) => {
    const s3Client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!s3Client || !bucket) {
      throw new PipelineHttpError(503, "AWS S3 is not configured on the server.");
    }

    const headlessStatus = await headlessWorker.getStatus();
    const trigger: "boot_auto" | "manual" = opts?.force ? "manual" : "boot_auto";

    const emptyReport = (reason: string, completedAt?: number) => ({
      skipped: true,
      reason,
      ...(completedAt ? { completedAt } : {}),
      runId: null as string | null,
      logS3Key: null as string | null,
      actionCount: 0,
      scannedScratchFolders: 0,
      skippedInvalidatedFolders: 0,
      repairedScratchPlans: 0,
      prunedOrphanScratchFolders: 0,
      removedDuplicateScratchJobs: 0,
      prunedPublishedScratchJobs: 0,
      resetStuckScratchPlans: 0,
      prunedDuplicateArchives: 0,
      mergedDuplicateBatchItems: 0,
      relinkedBatchItems: 0,
      reconstructedBatchItems: 0,
      resetStuckBatchItems: 0,
      syncedCompletedBatchItems: 0,
      dedupedHistoryItems: 0,
    });

    // Automatic one-time boot run: skip if already rectified or if another live worker owns the batch
    if (!opts?.force) {
      const existingMarker = await s3ReadJson<{ completedAt?: number }>(
        s3Client,
        bucket,
        QUEUE_RECTIFY_MARKER_S3_KEY,
      ).catch(() => null);
      if (existingMarker?.completedAt) {
        return emptyReport("already_rectified", existingMarker.completedAt);
      }
      if (headlessWorker.isBatchOwnedByAnotherLiveInstance()) {
        return emptyReport("owned_by_another_live_instance");
      }
    }

    const startedAt = Date.now();
    const runId = `rect_${startedAt.toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const logS3Key = `${RECTIFY_LOGS_PREFIX}/${runId}.json`;

    const actions: RectificationActionLogEntry[] = [];
    const modifiedPlansByJobId = new Map<
      string,
      { jobId: string; reason: string; beforePlan: ScratchPlanState }
    >();
    const invalidatedScratchFolders: RectificationRollbackData["invalidatedScratchFolders"] = [];
    const invalidatedArchives: RectificationRollbackData["invalidatedArchives"] = [];

    const recordPlanBeforeMutation = (plan: ScratchPlanState, reason: string) => {
      if (!modifiedPlansByJobId.has(plan.jobId)) {
        modifiedPlansByJobId.set(plan.jobId, {
          jobId: plan.jobId,
          reason,
          beforePlan: JSON.parse(JSON.stringify(plan)) as ScratchPlanState,
        });
      }
    };

    // 1. Enumerate EVERY scratch folder prefix under import-scratch/ bottom-up
    const allScratchJobIds: string[] = [];
    let prefixToken: string | undefined;
    do {
      const listRes = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: `${SCRATCH_PREFIX}/`,
          Delimiter: "/",
          ContinuationToken: prefixToken,
        }),
      );
      for (const p of listRes.CommonPrefixes || []) {
        if (!p.Prefix) continue;
        const jobId = p.Prefix.replace(`${SCRATCH_PREFIX}/`, "").replace(/\/$/, "");
        if (SAFE_JOB_ID_RE.test(jobId)) {
          allScratchJobIds.push(jobId);
        }
      }
      prefixToken = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
    } while (prefixToken && allScratchJobIds.length < 2000);

    const [allArchivedRecords, manifest] = await Promise.all([
      listArchivedStatusRecordsFromS3(s3Client, bucket, 500, true),
      loadCatalogManifestFromS3(deps, true).catch(() => null),
    ]);

    const publishedRecordByNovelId = new Map<string, number>();
    for (const rec of manifest?.payload?.records || []) {
      if (!rec?.id) continue;
      const ts = Date.parse(rec.updatedAt || rec.createdAt || "") || 0;
      publishedRecordByNovelId.set(slugifyBookId(rec.id), ts);
    }

    const baseLiveRunningJobIds = new Set<string>(headlessStatus.activeSingleJobIds || []);
    for (const activeId of activeStepLocks) {
      baseLiveRunningJobIds.add(activeId);
    }
    const batchReportedActiveIds = new Set<string>();
    if (headlessStatus.activeLoopRunning) {
      for (const item of headlessStatus.state.items || []) {
        if (item.jobId && (item.status === "running" || item.status === "resolving")) {
          batchReportedActiveIds.add(item.jobId);
        }
      }
    }

    // 2. Bottom-up scan of actual S3 files inside EVERY scratch folder & repair drifted plan.json files
    let scannedScratchFolders = 0;
    let skippedInvalidatedFolders = 0;
    let repairedScratchPlans = 0;
    let prunedOrphanScratchFolders = 0;
    const invalidatedJobIds = new Set<string>();
    const liveRunningJobIds = new Set<string>(baseLiveRunningJobIds);
    const allScratchPlans: ScratchPlanState[] = [];

    const scanBatchSize = 6;
    for (let i = 0; i < allScratchJobIds.length; i += scanBatchSize) {
      const slice = allScratchJobIds.slice(i, i + scanBatchSize);
      const scanned = await Promise.all(
        slice.map(async (jobId) => {
          const artifacts = await inspectScratchFolderArtifacts(s3Client, bucket, jobId);
          const plan =
            !artifacts.hasInvalidationMarker && artifacts.hasPlanJson
              ? await loadScratchPlan(s3Client, bucket, jobId).catch(() => null)
              : null;
          return { jobId, artifacts, plan };
        }),
      );

      for (const { jobId, artifacts, plan } of scanned) {
        scannedScratchFolders += 1;

        // Already soft-invalidated in an earlier run: skip without touching files
        if (artifacts.hasInvalidationMarker || Boolean(plan?.invalidatedAt)) {
          skippedInvalidatedFolders += 1;
          invalidatedJobIds.add(jobId);
          knownInvalidatedScratchJobIds.add(jobId);
          continue;
        }

        const isLive =
          baseLiveRunningJobIds.has(jobId) ||
          Boolean(
            batchReportedActiveIds.has(jobId) &&
              plan &&
              plan.status === "running" &&
              Date.now() - Math.max(plan.updatedAt || 0, artifacts.latestModifiedAt) <
                LIVE_SCRATCH_ACTIVITY_TTL_MS,
          );
        if (isLive) {
          liveRunningJobIds.add(jobId);
        }

        // Soft-invalidate empty/orphaned/corrupted scratch folders missing plan.json or source.json.gz (zero files deleted)
        if (!plan) {
          if (!isLive && Date.now() - artifacts.latestModifiedAt > 120_000) {
            const inv = await invalidateScratchAndArchivedJob(s3Client, bucket, jobId, {
              reason: "orphan_missing_plan_json",
              runId,
              existingPlan: null,
            });
            invalidatedScratchFolders.push({
              jobId,
              reason: "orphan_missing_plan_json",
              supersededByJobId: null,
              hadPlan: inv.hadPlan,
              hadArchive: inv.hadArchive,
              markerKey: scratchKey(jobId, "invalidated.json"),
            });
            actions.push({
              timestamp: Date.now(),
              action: "invalidate_orphan_scratch",
              jobId,
              reason: "orphan_missing_plan_json",
              details: {
                objectCount: artifacts.objectCount,
                hasSourceJsonGz: artifacts.hasSourceJsonGz,
                unabridgedChaptersFound: artifacts.unabridgedIndices.length,
                abridgedChaptersFound: artifacts.abridgedIndices.length,
              },
            });
            invalidatedJobIds.add(jobId);
            prunedOrphanScratchFolders += 1;
          }
          continue;
        }
        if (
          !artifacts.hasSourceJsonGz &&
          plan.status !== "completed" &&
          !isLive &&
          Date.now() - Math.max(plan.updatedAt || 0, artifacts.latestModifiedAt) > 120_000
        ) {
          const inv = await invalidateScratchAndArchivedJob(s3Client, bucket, jobId, {
            reason: "orphan_missing_source_json_gz",
            runId,
            existingPlan: plan,
          });
          invalidatedScratchFolders.push({
            jobId,
            reason: "orphan_missing_source_json_gz",
            supersededByJobId: null,
            hadPlan: inv.hadPlan,
            hadArchive: inv.hadArchive,
            markerKey: scratchKey(jobId, "invalidated.json"),
          });
          actions.push({
            timestamp: Date.now(),
            action: "invalidate_orphan_scratch",
            jobId,
            novelId: plan.novelId,
            title: plan.title,
            reason: "orphan_missing_source_json_gz",
            details: {
              objectCount: artifacts.objectCount,
              unabridgedChaptersFound: artifacts.unabridgedIndices.length,
              abridgedChaptersFound: artifacts.abridgedIndices.length,
            },
          });
          invalidatedJobIds.add(jobId);
          prunedOrphanScratchFolders += 1;
          continue;
        }

        // Repair non-completed, non-actively-stepping plan.json directly from ground-truth S3 files
        if (plan.status !== "completed" && !isLive) {
          const beforeSnapshot = JSON.parse(JSON.stringify(plan)) as ScratchPlanState;
          const repaired = reconcilePlanFromBottomUpArtifacts(plan, artifacts);
          if (repaired) {
            if (!modifiedPlansByJobId.has(plan.jobId)) {
              modifiedPlansByJobId.set(plan.jobId, {
                jobId: plan.jobId,
                reason: "reconcile_plan_from_s3_artifacts",
                beforePlan: beforeSnapshot,
              });
            }
            await saveScratchPlan(s3Client, bucket, plan);
            actions.push({
              timestamp: Date.now(),
              action: "repair_plan_from_artifacts",
              jobId: plan.jobId,
              novelId: plan.novelId,
              title: plan.title,
              reason: "reconcile_plan_from_s3_artifacts",
              details: {
                beforeStage: beforeSnapshot.stage,
                afterStage: plan.stage,
                beforeProgress: beforeSnapshot.progressPercent,
                afterProgress: plan.progressPercent,
                beforeChapters: beforeSnapshot.completedChapterIndices?.length || 0,
                afterChapters: plan.completedChapterIndices?.length || 0,
                beforeAbridged: beforeSnapshot.abridgedCompletedIndices?.length || 0,
                afterAbridged: plan.abridgedCompletedIndices?.length || 0,
                hasCoverDraft: plan.hasCoverDraft,
                spritesFound: plan.generatedSpriteIds?.length || 0,
              },
            });
            repairedScratchPlans += 1;
          }
        }
        allScratchPlans.push(plan);
      }
    }

    let removedDuplicateScratchJobs = 0;
    let prunedPublishedScratchJobs = 0;
    let resetStuckScratchPlans = 0;

    // 3. Deduplicate non-completed S3 scratch plans strictly to 1 canonical job per book (via soft invalidation)
    const nonCompletedScratch = allScratchPlans.filter((p) => p.status !== "completed");
    const scratchGroups = groupBySameBook(nonCompletedScratch, (p) => ({
      jobId: p.jobId,
      novelId: p.novelId,
      title: p.title,
      author: p.author,
    }));

    const survivingScratchPlans: ScratchPlanState[] = allScratchPlans.filter(
      (p) => p.status === "completed",
    );

    for (const group of scratchGroups) {
      group.sort((a, b) => compareRecoverableScratchPlans(a, b, liveRunningJobIds));
      const keeper = group[0];

      // Soft-invalidate all inferior duplicate non-running scratch jobs for this book (files preserved on S3)
      for (const dup of group.slice(1)) {
        if (liveRunningJobIds.has(dup.jobId)) {
          survivingScratchPlans.push(dup);
          continue;
        }
        const inv = await invalidateScratchAndArchivedJob(s3Client, bucket, dup.jobId, {
          reason: "duplicate_book_scratch",
          supersededByJobId: keeper.jobId,
          runId,
          existingPlan: dup,
        });
        invalidatedScratchFolders.push({
          jobId: dup.jobId,
          reason: "duplicate_book_scratch",
          supersededByJobId: keeper.jobId,
          hadPlan: inv.hadPlan,
          hadArchive: inv.hadArchive,
          markerKey: scratchKey(dup.jobId, "invalidated.json"),
        });
        actions.push({
          timestamp: Date.now(),
          action: "invalidate_duplicate_scratch",
          jobId: dup.jobId,
          novelId: dup.novelId,
          title: dup.title,
          supersededByJobId: keeper.jobId,
          reason: "duplicate_book_scratch",
          details: {
            dupProgress: dup.progressPercent,
            dupChapters: dup.completedChapterIndices?.length || 0,
            keeperProgress: keeper.progressPercent,
            keeperChapters: keeper.completedChapterIndices?.length || 0,
          },
        });
        invalidatedJobIds.add(dup.jobId);
        removedDuplicateScratchJobs += 1;
      }

      // If keeper is a non-reimport job for a book already published after it started, soft-invalidate it
      const keeperSlug = slugifyBookId(keeper.novelId || "");
      const publishedAt = keeperSlug ? publishedRecordByNovelId.get(keeperSlug) : undefined;
      if (
        !keeper.isReimport &&
        publishedAt !== undefined &&
        publishedAt >= (keeper.startedAt || 0) &&
        !liveRunningJobIds.has(keeper.jobId)
      ) {
        const inv = await invalidateScratchAndArchivedJob(s3Client, bucket, keeper.jobId, {
          reason: "already_published_in_catalog",
          runId,
          existingPlan: keeper,
        });
        invalidatedScratchFolders.push({
          jobId: keeper.jobId,
          reason: "already_published_in_catalog",
          supersededByJobId: null,
          hadPlan: inv.hadPlan,
          hadArchive: inv.hadArchive,
          markerKey: scratchKey(keeper.jobId, "invalidated.json"),
        });
        actions.push({
          timestamp: Date.now(),
          action: "invalidate_published_scratch",
          jobId: keeper.jobId,
          novelId: keeper.novelId,
          title: keeper.title,
          reason: "already_published_in_catalog",
          details: {
            publishedAt,
            jobStartedAt: keeper.startedAt || 0,
            progressPercent: keeper.progressPercent,
          },
        });
        invalidatedJobIds.add(keeper.jobId);
        prunedPublishedScratchJobs += 1;
        continue;
      }

      // If keeper is stuck in "running" with no live worker driving it, reset cleanly to paused (cancelled)
      if (keeper.status === "running" && !liveRunningJobIds.has(keeper.jobId)) {
        recordPlanBeforeMutation(keeper, "reset_stale_running_status");
        keeper.status = "cancelled";
        keeper.stageLabel = `Paused at "${keeper.stage}" — checkpoints preserved (rectified)`;
        appendPlanLog(
          keeper,
          `Queue rectification (${runId}) reset stale running status to paused while preserving all S3 checkpoints.`,
        );
        await saveScratchPlan(s3Client, bucket, keeper);
        actions.push({
          timestamp: Date.now(),
          action: "reset_stuck_scratch_plan",
          jobId: keeper.jobId,
          novelId: keeper.novelId,
          title: keeper.title,
          reason: "reset_stale_running_status",
          details: {
            stage: keeper.stage,
            progressPercent: keeper.progressPercent,
          },
        });
        resetStuckScratchPlans += 1;
      }

      survivingScratchPlans.push(keeper);
    }

    // 4. Soft-invalidate duplicate archived status records (metadata/import-status/*.json) strictly to 1 per book
    const survivingScratchJobIds = new Set(survivingScratchPlans.map((p) => p.jobId));
    const remainingArchives = allArchivedRecords.filter(
      (r) => !invalidatedJobIds.has(r.jobId) && !r.invalidatedAt,
    );
    const archiveGroups = groupBySameBook(remainingArchives, (r) => ({
      jobId: r.jobId,
      novelId: r.novelId,
      title: r.title,
      author: r.author,
    }));

    let prunedDuplicateArchives = 0;
    for (const group of archiveGroups) {
      if (group.length <= 1) continue;
      group.sort((a, b) => {
        const aLive = liveRunningJobIds.has(a.jobId) ? 1 : 0;
        const bLive = liveRunningJobIds.has(b.jobId) ? 1 : 0;
        if (bLive !== aLive) return bLive - aLive;
        const aScratch = survivingScratchJobIds.has(a.jobId) ? 1 : 0;
        const bScratch = survivingScratchJobIds.has(b.jobId) ? 1 : 0;
        if (bScratch !== aScratch) return bScratch - aScratch;
        const aComp = a.status === "completed" ? 1 : 0;
        const bComp = b.status === "completed" ? 1 : 0;
        if (bComp !== aComp) return bComp - aComp;
        const aCh = Array.isArray(a.completedChapterIndices) ? a.completedChapterIndices.length : 0;
        const bCh = Array.isArray(b.completedChapterIndices) ? b.completedChapterIndices.length : 0;
        if (bCh !== aCh) return bCh - aCh;
        return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0);
      });
      const keeperRec = group[0];
      for (const dupRec of group.slice(1)) {
        if (survivingScratchJobIds.has(dupRec.jobId) || liveRunningJobIds.has(dupRec.jobId)) {
          continue;
        }
        const invArc = await invalidateArchivedStatusOnly(s3Client, bucket, dupRec.jobId, {
          reason: "duplicate_book_archive",
          supersededByJobId: keeperRec.jobId,
          runId,
          existingArchive: dupRec,
        });
        if (invArc.beforeArchive) {
          invalidatedArchives.push({
            jobId: dupRec.jobId,
            reason: "duplicate_book_archive",
            supersededByJobId: keeperRec.jobId,
            beforeArchive: invArc.beforeArchive,
          });
        }
        actions.push({
          timestamp: Date.now(),
          action: "invalidate_duplicate_archive",
          jobId: dupRec.jobId,
          novelId: dupRec.novelId,
          title: dupRec.title,
          supersededByJobId: keeperRec.jobId,
          reason: "duplicate_book_archive",
        });
        prunedDuplicateArchives += 1;
      }
    }
    archivedStatusListCache = null;

    // 5. Reconstruct & reconcile headless-worker/state.json & batch-history.json bottom-up from surviving S3 scratch workspaces
    const scratchSummaries = survivingScratchPlans.map((p) => ({
      jobId: p.jobId,
      novelId: p.novelId,
      title: p.title,
      author: p.author,
      year: p.year || undefined,
      sourceUrl: p.sourceUrl || undefined,
      isReimport: Boolean(p.isReimport),
      status: p.status,
      stage: p.stage,
      stageLabel: p.stageLabel,
      progressPercent: Number(p.progressPercent || 0),
      completedChapters: Array.isArray(p.completedChapterIndices)
        ? p.completedChapterIndices.length
        : 0,
      totalChapters: Number(p.totalChapters || 0),
      actualCostUsd: Number(p.actualCostUsd || 0),
      updatedAt: p.updatedAt || p.startedAt || 0,
    }));
    const scratchSummariesByJobId = new Map(scratchSummaries.map((s) => [s.jobId, s]));
    const survivingUnfinishedSummaries = scratchSummaries.filter((s) => s.status !== "completed");

    const batchRectify = await headlessWorker.rectifyBatchState({
      scratchPlansByJobId: scratchSummariesByJobId,
      survivingUnfinishedScratchPlans: survivingUnfinishedSummaries,
      findCanonicalScratchForBook: (criteria) => {
        const match = pickBestRecoverableScratchPlan(
          survivingScratchPlans,
          criteria,
          undefined,
          liveRunningJobIds,
        );
        return match ? scratchSummariesByJobId.get(match.jobId) || null : null;
      },
      completedNovelIds: new Set(publishedRecordByNovelId.keys()),
      liveRunningJobIds,
    });

    if (batchRectify.stateChanged || batchRectify.historyChanged) {
      actions.push({
        timestamp: Date.now(),
        action: "rectify_batch_state",
        reason: "reconcile_headless_queue_bottom_up",
        details: {
          mergedDuplicateBatchItems: batchRectify.mergedDuplicateBatchItems,
          relinkedBatchItems: batchRectify.relinkedBatchItems,
          reconstructedBatchItems: batchRectify.reconstructedBatchItems,
          resetStuckBatchItems: batchRectify.resetStuckBatchItems,
          syncedCompletedBatchItems: batchRectify.syncedCompletedBatchItems,
          dedupedHistoryItems: batchRectify.dedupedHistoryItems,
        },
      });
    }

    const completedAt = Date.now();
    const report = {
      skipped: false,
      runId,
      logS3Key,
      actionCount: actions.length,
      completedAt,
      scannedScratchFolders,
      skippedInvalidatedFolders,
      repairedScratchPlans,
      prunedOrphanScratchFolders,
      removedDuplicateScratchJobs,
      prunedPublishedScratchJobs,
      resetStuckScratchPlans,
      prunedDuplicateArchives,
      mergedDuplicateBatchItems: batchRectify.mergedDuplicateBatchItems,
      relinkedBatchItems: batchRectify.relinkedBatchItems,
      reconstructedBatchItems: batchRectify.reconstructedBatchItems,
      resetStuckBatchItems: batchRectify.resetStuckBatchItems,
      syncedCompletedBatchItems: batchRectify.syncedCompletedBatchItems,
      dedupedHistoryItems: batchRectify.dedupedHistoryItems,
    };

    // 6. Persist full chronological audit log + lossless reversibility snapshot to S3
    const logDoc: RectificationRunLogDocument = {
      version: 1,
      runId,
      trigger,
      startedAt,
      completedAt,
      reversedAt: null,
      reversedSummary: null,
      logS3Key,
      report,
      actions,
      rollbackData: {
        version: 1,
        preBatchState: batchRectify.stateChanged ? batchRectify.preBatchStateSnapshot : null,
        preBatchHistory: batchRectify.historyChanged ? batchRectify.preBatchHistorySnapshot : null,
        batchStateChanged: batchRectify.stateChanged,
        batchHistoryChanged: batchRectify.historyChanged,
        modifiedPlans: Array.from(modifiedPlansByJobId.values()),
        invalidatedScratchFolders,
        invalidatedArchives,
      },
    };

    await s3WriteJson(s3Client, bucket, logS3Key, logDoc);

    const existingIndex = await s3ReadJson<{ version: number; runs: RectificationLogIndexEntry[] }>(
      s3Client,
      bucket,
      RECTIFY_LOGS_INDEX_S3_KEY,
    ).catch(() => null);
    const nextIndexRuns: RectificationLogIndexEntry[] = [
      {
        runId,
        trigger,
        startedAt,
        completedAt,
        reversedAt: null,
        actionCount: actions.length,
        logS3Key,
        report,
      },
      ...(Array.isArray(existingIndex?.runs) ? existingIndex.runs : []),
    ].slice(0, 50);

    await Promise.all([
      s3WriteJson(s3Client, bucket, RECTIFY_LOGS_INDEX_S3_KEY, {
        version: 1,
        updatedAt: completedAt,
        runs: nextIndexRuns,
      }).catch(() => {}),
      s3WriteJson(s3Client, bucket, QUEUE_RECTIFY_MARKER_S3_KEY, report).catch(() => {}),
    ]);

    console.log(
      `[BookImportPipeline] Reversible bottom-up S3 queue rectification (${runId}) completed (log saved at ${logS3Key}):`,
      JSON.stringify(report),
    );
    return report;
  };

  const listRectificationLogsInternal = async () => {
    const s3Client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!s3Client || !bucket) {
      throw new PipelineHttpError(503, "AWS S3 is not configured on the server.");
    }
    const indexDoc = await s3ReadJson<{ version: number; updatedAt?: number; runs?: RectificationLogIndexEntry[] }>(
      s3Client,
      bucket,
      RECTIFY_LOGS_INDEX_S3_KEY,
    ).catch(() => null);
    return Array.isArray(indexDoc?.runs) ? indexDoc.runs : [];
  };

  const loadRectificationLogInternal = async (runId: string) => {
    const s3Client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!s3Client || !bucket) {
      throw new PipelineHttpError(503, "AWS S3 is not configured on the server.");
    }
    if (!SAFE_RECTIFY_RUN_ID_RE.test(runId)) {
      throw new PipelineHttpError(400, "Invalid rectification runId.");
    }
    const doc = await s3ReadJson<RectificationRunLogDocument>(
      s3Client,
      bucket,
      `${RECTIFY_LOGS_PREFIX}/${runId}.json`,
    );
    if (!doc) {
      throw new PipelineHttpError(404, `Rectification log ${runId} not found.`);
    }
    return doc;
  };

  const rollbackRectificationRunInternal = async (runId: string) => {
    const s3Client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!s3Client || !bucket) {
      throw new PipelineHttpError(503, "AWS S3 is not configured on the server.");
    }
    const logDoc = await loadRectificationLogInternal(runId);
    if (logDoc.reversedAt) {
      throw new PipelineHttpError(409, `Rectification run ${runId} was already reversed.`);
    }

    const rb = logDoc.rollbackData;
    let restoredScratchFolders = 0;
    let restoredModifiedPlans = 0;
    let restoredArchives = 0;

    // 1. Re-enable every soft-invalidated scratch folder (read snapshots from invalidated.json marker, delete ONLY our tombstone, restore exact pre-run plan/archive)
    for (const item of rb.invalidatedScratchFolders || []) {
      const markerKey = item.markerKey || scratchKey(item.jobId, "invalidated.json");
      const marker = await s3ReadJson<ScratchInvalidationMarker>(s3Client, bucket, markerKey).catch(
        () => null,
      );
      const beforePlan = item.beforePlan ?? marker?.previousPlanSnapshot ?? null;
      const beforeArchive = item.beforeArchive ?? marker?.previousStatusArchiveSnapshot ?? null;

      await s3Client
        .send(
          new DeleteObjectCommand({
            Bucket: bucket,
            Key: markerKey,
          }),
        )
        .catch(() => {});

      const writes: Promise<unknown>[] = [];
      if (beforePlan) {
        const restoredStatus = buildJobStatusRecord(beforePlan, true);
        writes.push(
          s3WriteJson(s3Client, bucket, scratchKey(item.jobId, "plan.json"), beforePlan),
          s3WriteJson(s3Client, bucket, scratchKey(item.jobId, "status.json"), restoredStatus),
        );
      }
      if (beforeArchive) {
        writes.push(saveArchivedStatusRecord(s3Client, bucket, beforeArchive));
      } else if (beforePlan) {
        writes.push(
          saveArchivedStatusRecord(s3Client, bucket, buildJobStatusRecord(beforePlan, true)),
        );
      }
      await Promise.all(writes);
      restoredScratchFolders += 1;
    }

    // 2. Restore exact pre-run archived status records
    for (const arc of rb.invalidatedArchives || []) {
      if (arc.beforeArchive) {
        await saveArchivedStatusRecord(s3Client, bucket, arc.beforeArchive);
        restoredArchives += 1;
      }
    }

    // 3. Restore exact pre-run plan.json for any repaired or reset scratch plans
    for (const mod of rb.modifiedPlans || []) {
      if (mod.beforePlan) {
        const restoredStatus = buildJobStatusRecord(mod.beforePlan, true);
        await Promise.all([
          s3WriteJson(s3Client, bucket, scratchKey(mod.jobId, "plan.json"), mod.beforePlan),
          s3WriteJson(s3Client, bucket, scratchKey(mod.jobId, "status.json"), restoredStatus),
          saveArchivedStatusRecord(s3Client, bucket, restoredStatus).catch(() => {}),
        ]);
        restoredModifiedPlans += 1;
      }
    }

    // 4. Restore exact pre-run headless worker state.json and batch-history.json
    const batchRestore = await headlessWorker.restoreBatchSnapshot({
      batchState: rb.batchStateChanged ? (rb.preBatchState as any) : null,
      batchHistory: rb.batchHistoryChanged ? (rb.preBatchHistory as any) : null,
    });

    invalidateArchivedStatusListCache(true);
    invalidateScratchPlansListCache(true);

    const reversedAt = Date.now();
    const reversedSummary = {
      runId,
      reversedAt,
      restoredScratchFolders,
      restoredModifiedPlans,
      restoredArchives,
      restoredBatchState: batchRestore.restoredState,
      restoredBatchHistory: batchRestore.restoredHistory,
    };

    logDoc.reversedAt = reversedAt;
    logDoc.reversedSummary = reversedSummary;
    await s3WriteJson(s3Client, bucket, logDoc.logS3Key, logDoc);

    const existingIndex = await s3ReadJson<{ version: number; runs?: RectificationLogIndexEntry[] }>(
      s3Client,
      bucket,
      RECTIFY_LOGS_INDEX_S3_KEY,
    ).catch(() => null);
    if (existingIndex && Array.isArray(existingIndex.runs)) {
      const updatedRuns = existingIndex.runs.map((entry) =>
        entry.runId === runId ? { ...entry, reversedAt } : entry,
      );
      await s3WriteJson(s3Client, bucket, RECTIFY_LOGS_INDEX_S3_KEY, {
        version: 1,
        updatedAt: reversedAt,
        runs: updatedRuns,
      }).catch(() => {});
    }

    console.log(
      `[BookImportPipeline] Reversed rectification run ${runId}:`,
      JSON.stringify(reversedSummary),
    );
    return reversedSummary;
  };

  // Run one-time bottom-up queue rectification + active-batch already-imported prune on startup
  // (both guarded by S3 markers), then auto-resume if unowned.
  const PRUNE_IMPORTED_BOOT_MARKER_S3_KEY =
    "import-scratch/headless-worker/prune-already-imported-v1.json";
  const autoResumeTimer = setTimeout(() => {
    void (async () => {
      try {
        await rectifyJobQueueInternal({ force: false });
      } catch (err: any) {
        console.warn("[BookImportPipeline] Startup queue rectification warning:", err?.message || err);
      }
      try {
        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        if (s3Client && bucket) {
          const existingMarker = await s3ReadJson<{ completedAt?: number }>(
            s3Client,
            bucket,
            PRUNE_IMPORTED_BOOT_MARKER_S3_KEY,
          ).catch(() => null);
          if (!existingMarker?.completedAt) {
            const pruneResult = await headlessWorker.pruneAlreadyImportedItems({
              disallowReimport: true,
              trigger: "boot_auto",
            });
            await s3WriteJson(s3Client, bucket, PRUNE_IMPORTED_BOOT_MARKER_S3_KEY, {
              version: 1,
              completedAt: Date.now(),
              removedCount: pruneResult.removedCount,
              remainingCount: pruneResult.remainingCount,
              modeChangedToImport: pruneResult.modeChangedToImport,
              pruneLogS3Key: pruneResult.pruneLogS3Key,
            }).catch(() => {});
            if (pruneResult.removedCount > 0 || pruneResult.modeChangedToImport) {
              console.log(
                `[BookImportPipeline] Boot prune removed ${pruneResult.removedCount} already-imported item(s) from active batch (${pruneResult.remainingCount} remaining, modeChangedToImport=${pruneResult.modeChangedToImport}).`,
              );
            }
          }
        }
      } catch (err: any) {
        console.warn("[BookImportPipeline] Startup active-batch prune warning:", err?.message || err);
      }
      await headlessWorker.bootstrapAutoResume();
    })();
  }, 3000);
  if (typeof autoResumeTimer.unref === "function") {
    autoResumeTimer.unref();
  }
  // Eagerly bootstrap Neon import/catalog/batch tables on startup (non-blocking)
  void ensureImportNeonSchema().catch(() => {});

  // Public fast server-cached dynamic catalog manifest (Neon primary + ETag + in-memory cache)
  app.get("/api/catalog/imported", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const manifest = await loadCatalogManifestFromS3(deps, force);
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        force ? "no-store" : "public, max-age=60, stale-while-revalidate=300",
      );
      res.setHeader("ETag", manifest.etag);
      if (!force && req.headers["if-none-match"] === manifest.etag) {
        return res.status(304).end();
      }
      return res.status(200).send(manifest.jsonBuffer);
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load dynamic catalog manifest",
      });
    }
  });

  // Admin: Upsert a single imported catalog record into Neon `imported_novels`
  app.post("/api/catalog/imported", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const raw = req.body?.record ?? req.body;
      if (!raw || typeof raw !== "object" || !raw.metadata || typeof raw.metadata !== "object") {
        return res.status(400).json({ success: false, error: "Valid catalog record required." });
      }
      const novelId = String(raw.id || raw.metadata.id || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      const nowIso = new Date().toISOString();
      const record: ImportedCatalogRecord = {
        id: novelId,
        metadata: {
          ...raw.metadata,
          id: novelId,
          title: String(raw.metadata.title || novelId).slice(0, 240),
          author: String(raw.metadata.author || "Unknown Author").slice(0, 180),
          year: String(raw.metadata.year || "").slice(0, 40),
          description: String(raw.metadata.description || "").slice(0, 2000),
          coverImage: String(raw.metadata.coverImage || "").slice(0, 600),
          accentColor: String(raw.metadata.accentColor || "#5c4d3c").slice(0, 40),
        },
        storageMode: raw.storageMode === "firestore" ? "firestore" : "s3",
        ...(typeof raw.shortOverview === "string" && raw.shortOverview.trim()
          ? { shortOverview: raw.shortOverview.trim().slice(0, 300) }
          : {}),
        ...(raw.pageCounts && typeof raw.pageCounts === "object"
          ? { pageCounts: raw.pageCounts }
          : {}),
        ...(typeof raw.dataVersion === "string" && raw.dataVersion.trim()
          ? { dataVersion: raw.dataVersion.trim().slice(0, 64) }
          : {}),
        ...(typeof raw.greatestBooksScore === "number"
          ? { greatestBooksScore: Math.round(raw.greatestBooksScore) }
          : {}),
        ...(typeof raw.greatestAuthorScore === "number"
          ? { greatestAuthorScore: Math.round(raw.greatestAuthorScore) }
          : {}),
        ...(typeof raw.characterCount === "number"
          ? { characterCount: Math.round(raw.characterCount) }
          : {}),
        ...(typeof raw.chapterCount === "number"
          ? { chapterCount: Math.round(raw.chapterCount) }
          : {}),
        ...(typeof raw.abridgedChapterCount === "number"
          ? { abridgedChapterCount: Math.round(raw.abridgedChapterCount) }
          : {}),
        ...(typeof raw.wordCount === "number" ? { wordCount: Math.round(raw.wordCount) } : {}),
        importedByUid: req.authUser?.uid || (typeof raw.importedByUid === "string" ? raw.importedByUid : undefined),
        createdAt: typeof raw.createdAt === "string" ? raw.createdAt : nowIso,
        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : nowIso,
      };
      await upsertCatalogManifestRecord(deps, record);
      return res.json({ success: true, record });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to save imported catalog record",
      });
    }
  });

  // Admin: One-time migration endpoint to import legacy Firestore `imported_novels` records into Neon
  app.post(
    "/api/catalog/imported/migrate",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const rawRecords: unknown[] = Array.isArray(req.body?.records) ? req.body.records : [];
        const valid: ImportedCatalogRecord[] = [];
        const nowIso = new Date().toISOString();
        for (const raw of rawRecords.slice(0, 2000)) {
          if (!raw || typeof raw !== "object") continue;
          const r = raw as any;
          if (!r.metadata || typeof r.metadata !== "object") continue;
          const id = String(r.id || r.metadata.id || "").trim();
          if (!SAFE_NOVEL_ID_RE.test(id)) continue;
          valid.push({
            id,
            metadata: {
              ...r.metadata,
              id,
              title: String(r.metadata.title || id).slice(0, 240),
              author: String(r.metadata.author || "Unknown Author").slice(0, 180),
              year: String(r.metadata.year || "").slice(0, 40),
              description: String(r.metadata.description || "").slice(0, 2000),
              coverImage: String(r.metadata.coverImage || "").slice(0, 600),
              accentColor: String(r.metadata.accentColor || "#5c4d3c").slice(0, 40),
            },
            storageMode: r.storageMode === "firestore" ? "firestore" : "s3",
            ...(typeof r.shortOverview === "string" ? { shortOverview: r.shortOverview.slice(0, 300) } : {}),
            ...(r.pageCounts && typeof r.pageCounts === "object" ? { pageCounts: r.pageCounts } : {}),
            ...(typeof r.dataVersion === "string" ? { dataVersion: r.dataVersion.slice(0, 64) } : {}),
            ...(typeof r.greatestBooksScore === "number" ? { greatestBooksScore: Math.round(r.greatestBooksScore) } : {}),
            ...(typeof r.greatestAuthorScore === "number" ? { greatestAuthorScore: Math.round(r.greatestAuthorScore) } : {}),
            ...(typeof r.characterCount === "number" ? { characterCount: Math.round(r.characterCount) } : {}),
            ...(typeof r.chapterCount === "number" ? { chapterCount: Math.round(r.chapterCount) } : {}),
            ...(typeof r.abridgedChapterCount === "number" ? { abridgedChapterCount: Math.round(r.abridgedChapterCount) } : {}),
            ...(typeof r.wordCount === "number" ? { wordCount: Math.round(r.wordCount) } : {}),
            ...(typeof r.importedByUid === "string" ? { importedByUid: r.importedByUid.slice(0, 128) } : {}),
            createdAt: typeof r.createdAt === "string" ? r.createdAt : nowIso,
            updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : nowIso,
          });
        }
        const migratedCount = await bulkUpsertImportedNovelsInNeon(valid);
        catalogManifestCache = null;
        return res.json({ success: true, migratedCount });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to migrate imported catalog records to Neon",
        });
      }
    },
  );

  // ============================================================================
  // Neon-Backed Import Queue REST API (replaces Firestore `importQueue`)
  // ============================================================================

  const SAFE_QUEUE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

  function sanitizeIncomingImportQueueItem(
    raw: any,
    authUser: { uid: string; isAdmin: boolean },
    existing?: NeonImportQueueRow | null,
    allowPreserveOwnerForMigration = false,
  ): NeonImportQueueRow | null {
    if (!raw || typeof raw !== "object") return null;
    const id = String(raw.id || "").trim();
    if (!SAFE_QUEUE_ID_RE.test(id)) return null;
    const title = String(raw.title || "").trim().slice(0, 240);
    const author = String(raw.author || "").trim().slice(0, 180);
    if (!title || !author) return null;

    const priority: NeonImportQueueRow["priority"] =
      raw.priority === "high" || raw.priority === "low" ? raw.priority : "normal";
    let status: NeonImportQueueRow["status"] =
      raw.status === "in_progress" ||
      raw.status === "reimport" ||
      raw.status === "imported" ||
      raw.status === "archived"
        ? raw.status
        : "queued";
    if (!existing && !authUser.isAdmin) {
      status = "queued";
    }

    const sourceUrlRaw = typeof raw.sourceUrl === "string" ? raw.sourceUrl.trim().slice(0, 600) : "";
    const sourceUrl =
      sourceUrlRaw && /^https?:\/\/.+/.test(sourceUrlRaw) ? sourceUrlRaw : undefined;

    const year = typeof raw.year === "string" && raw.year.trim() ? raw.year.trim().slice(0, 40) : undefined;
    const genre = typeof raw.genre === "string" && raw.genre.trim() ? raw.genre.trim().slice(0, 80) : undefined;
    const notes = typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim().slice(0, 1500) : undefined;
    const importedNovelIdRaw = typeof raw.importedNovelId === "string" ? raw.importedNovelId.trim() : "";
    const importedNovelId =
      importedNovelIdRaw && SAFE_QUEUE_ID_RE.test(importedNovelIdRaw)
        ? importedNovelIdRaw
        : undefined;
    const wikidataId = normalizeWikidataId(raw.wikidataId) || undefined;
    const openLibraryWorkId = normalizeOpenLibraryWorkId(raw.openLibraryWorkId) || undefined;

    const now = Date.now();
    const createdAt = existing
      ? existing.createdAt
      : typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) && raw.createdAt > 0
        ? Math.floor(raw.createdAt)
        : now;
    const updatedAt = Math.max(
      createdAt,
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
        ? Math.floor(raw.updatedAt)
        : now,
    );

    const isTerminal = status === "imported" || status === "archived";
    const pinned = isTerminal ? false : Boolean(raw.pinned);
    const pinnedAt = pinned
      ? typeof raw.pinnedAt === "number" && Number.isFinite(raw.pinnedAt) && raw.pinnedAt > 0
        ? Math.floor(raw.pinnedAt)
        : now
      : undefined;

    const createdByUid = existing
      ? existing.createdByUid
      : allowPreserveOwnerForMigration &&
          authUser.isAdmin &&
          typeof raw.createdByUid === "string" &&
          raw.createdByUid.trim().length > 0 &&
          raw.createdByUid.trim() !== "local"
        ? raw.createdByUid.trim().slice(0, 128)
        : authUser.uid;

    return {
      id,
      title,
      author,
      ...(year ? { year } : {}),
      ...(genre ? { genre } : {}),
      priority,
      status,
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(notes ? { notes } : {}),
      createdByUid,
      ...(importedNovelId ? { importedNovelId } : {}),
      ...(wikidataId ? { wikidataId } : {}),
      ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
      ...(pinned ? { pinned: true, pinnedAt } : {}),
      createdAt,
      updatedAt,
    };
  }

  function canUserUpdateQueueItem(
    existing: NeonImportQueueRow,
    next: NeonImportQueueRow,
    authUser: { uid: string; isAdmin: boolean },
  ): boolean {
    if (authUser.isAdmin) return true;
    if (existing.createdByUid !== authUser.uid) return false;
    if (existing.status !== "imported" && existing.status !== "archived") {
      return next.status === "queued" || next.status === "in_progress";
    }
    // Non-admin owner may only toggle archived <-> imported on their own imported/archived item
    const onlyStatusChanged =
      existing.title === next.title &&
      existing.author === next.author &&
      existing.priority === next.priority &&
      (existing.year || "") === (next.year || "") &&
      (existing.genre || "") === (next.genre || "") &&
      (existing.notes || "") === (next.notes || "") &&
      (existing.sourceUrl || "") === (next.sourceUrl || "") &&
      (existing.importedNovelId || "") === (next.importedNovelId || "");
    if (!onlyStatusChanged) return false;
    return (
      (existing.status === "imported" && next.status === "archived") ||
      (existing.status === "archived" && next.status === "imported")
    );
  }

  app.get("/api/import-queue", async (_req: Request, res: Response) => {
    try {
      if (!isImportNeonReady()) {
        return res.json({ success: true, backend: "unconfigured", items: [] });
      }
      const items = await listImportQueueItemsFromNeon(2500);
      return res.json({ success: true, backend: "neon", items });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load import queue from Neon",
      });
    }
  });

  app.post(
    "/api/import-queue",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const raw = req.body?.item ?? req.body;
        const id = String(raw?.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await getImportQueueItemFromNeon(id);
        const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, existing, false);
        if (!sanitized) {
          return res.status(400).json({ success: false, error: "Valid title and author are required." });
        }
        if (existing && !canUserUpdateQueueItem(existing, sanitized, authUser)) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to modify this queued book.",
          });
        }
        const saved = await upsertImportQueueItemInNeon(sanitized);
        return res.json({ success: true, item: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to save import queue item",
        });
      }
    },
  );

  app.post(
    "/api/import-queue/batch",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
        if (rawItems.length === 0) {
          return res.json({ success: true, items: [] });
        }
        const toSave: NeonImportQueueRow[] = [];
        for (const raw of rawItems.slice(0, 500)) {
          const id = String((raw as any)?.id || "").trim();
          if (!SAFE_QUEUE_ID_RE.test(id)) continue;
          const existing = await getImportQueueItemFromNeon(id);
          const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, existing, false);
          if (!sanitized) continue;
          if (existing && !canUserUpdateQueueItem(existing, sanitized, authUser)) continue;
          toSave.push(sanitized);
        }
        const saved = await batchUpsertImportQueueItemsInNeon(toSave);
        return res.json({ success: true, items: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to save import queue batch",
        });
      }
    },
  );

  app.patch(
    "/api/import-queue/:id",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const id = String(req.params.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await getImportQueueItemFromNeon(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: "Queue item not found." });
        }
        const patch = req.body?.item ?? req.body ?? {};
        const mergedRaw = {
          ...existing,
          ...patch,
          id,
          createdAt: existing.createdAt,
          createdByUid: existing.createdByUid,
        };
        const sanitized = sanitizeIncomingImportQueueItem(mergedRaw, authUser, existing, false);
        if (!sanitized) {
          return res.status(400).json({ success: false, error: "Invalid update payload." });
        }
        if (!canUserUpdateQueueItem(existing, sanitized, authUser)) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to update this queued book.",
          });
        }
        const saved = await upsertImportQueueItemInNeon(sanitized);
        return res.json({ success: true, item: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update import queue item",
        });
      }
    },
  );

  app.delete(
    "/api/import-queue/:id",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const id = String(req.params.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await getImportQueueItemFromNeon(id);
        if (!existing) {
          return res.json({ success: true, deleted: false, id });
        }
        if (!authUser.isAdmin && existing.createdByUid !== authUser.uid) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to delete this queued book.",
          });
        }
        const deleted = await deleteImportQueueItemFromNeon(id);
        return res.json({ success: true, deleted, id });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to delete import queue item",
        });
      }
    },
  );

  app.post(
    "/api/import-queue/batch-delete",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids: string[] = Array.from(
          new Set(
            rawIds
              .map((v) => String(v || "").trim())
              .filter((id) => SAFE_QUEUE_ID_RE.test(id)),
          ),
        ).slice(0, 500);
        if (ids.length === 0) {
          return res.json({ success: true, removedIds: [] });
        }
        let allowedIds = ids;
        if (!authUser.isAdmin) {
          const permitted: string[] = [];
          for (const id of ids) {
            const existing = await getImportQueueItemFromNeon(id);
            if (!existing) continue;
            if (existing.createdByUid !== authUser.uid) {
              return res.status(403).json({
                success: false,
                error: "You do not have permission to remove one or more selected queued books.",
              });
            }
            permitted.push(id);
          }
          allowedIds = permitted;
        }
        const removedIds = await batchDeleteImportQueueItemsFromNeon(allowedIds);
        return res.json({ success: true, removedIds });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to batch-delete import queue items",
        });
      }
    },
  );

  // Admin: One-time migration endpoint to import legacy Firestore `importQueue` items into Neon
  app.post(
    "/api/import-queue/migrate",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
        const valid: NeonImportQueueRow[] = [];
        for (const raw of rawItems.slice(0, 2000)) {
          const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, null, true);
          if (sanitized) valid.push(sanitized);
        }
        const saved = await batchUpsertImportQueueItemsInNeon(valid);
        return res.json({ success: true, migratedCount: saved.length });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to migrate import queue items to Neon",
        });
      }
    },
  );

  // Bundled startup catalog payload: imported catalog manifest + archived book IDs in 1 round trip
  app.get("/api/catalog/bootstrap", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const [manifest, archivedState] = await Promise.all([
        loadCatalogManifestFromS3(deps, force),
        loadArchivedBooksStateFromS3(deps, force),
      ]);
      const etagSource = `${manifest.etag}|${archivedState.updatedAt}|${archivedState.archivedIds.join(",")}`;
      const etag = `"${crypto.createHash("sha1").update(etagSource).digest("hex").slice(0, 20)}"`;
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        force ? "no-store" : "public, max-age=30, stale-while-revalidate=120",
      );
      res.setHeader("ETag", etag);
      if (!force && req.headers["if-none-match"] === etag) {
        return res.status(304).end();
      }
      return res.status(200).json({
        success: true,
        manifestVersion: manifest.payload.version,
        manifestUpdatedAt: manifest.payload.updatedAt,
        records: manifest.payload.records,
        archivedUpdatedAt: archivedState.updatedAt,
        archivedIds: archivedState.archivedIds,
        archivedAt: archivedState.archivedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load catalog bootstrap bundle",
      });
    }
  });

  // Public fast server-cached list of archived library books (hides books from catalog/search without deleting data)
  app.get("/api/catalog/archived", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const state = await loadArchivedBooksStateFromS3(deps, force);
      const etag = `"${crypto
        .createHash("sha1")
        .update(`${state.updatedAt}|${state.archivedIds.join(",")}`)
        .digest("hex")
        .slice(0, 20)}"`;
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.setHeader("ETag", etag);
      if (!force && req.headers["if-none-match"] === etag) {
        return res.status(304).end();
      }
      return res.json({
        success: true,
        updatedAt: state.updatedAt,
        archivedIds: state.archivedIds,
        archivedAt: state.archivedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load archived books list",
      });
    }
  });

  // Admin: Archive a book (hides from main library catalog & search while preserving all S3 assets & user progress)
  app.post("/api/catalog/archived", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawId = String(req.body?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(rawId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      const state = await loadArchivedBooksStateFromS3(deps, true);
      const archivedIds = Array.from(new Set([...state.archivedIds, rawId]));
      const archivedAt = {
        ...state.archivedAt,
        [rawId]: state.archivedAt[rawId] || new Date().toISOString(),
      };
      const saved = await saveArchivedBooksStateToS3(deps, {
        ...state,
        archivedIds,
        archivedAt,
      });
      return res.json({
        success: true,
        novelId: rawId,
        archivedIds: saved.archivedIds,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to archive book",
      });
    }
  });

  // Admin: Restore (unarchive) a book back to full library accessibility
  app.delete(
    "/api/catalog/archived/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid book ID" });
      }
      try {
        const state = await loadArchivedBooksStateFromS3(deps, true);
        const archivedIds = state.archivedIds.filter((id) => id !== novelId);
        const archivedAt = { ...state.archivedAt };
        delete archivedAt[novelId];
        const saved = await saveArchivedBooksStateToS3(deps, {
          ...state,
          archivedIds,
          archivedAt,
        });
        return res.json({
          success: true,
          novelId,
          archivedIds: saved.archivedIds,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to restore archived book",
        });
      }
    },
  );

  // Public read of the Reimport Queue (seeded 40-book audit list + custom admin additions - dismissed/completed)
  app.get("/api/import-queue/reimport", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const state = await loadReimportQueueStateFromS3(deps, force);
      const dismissedSet = new Set(state.dismissedIds);
      const completedMap = state.completedIds || {};

      const mergedById = new Map<
        string,
        {
          novelId: string;
          severity: ReimportSeverity;
          category: string;
          reason: string;
          recommendedBookMode?: ImportBookMode;
          title?: string;
          author?: string;
          year?: string;
          sourceUrl?: string;
          queueItemId?: string;
          errorCategory?: HeadlessErrorCategory;
          isCustom: boolean;
          reimportedAt: string | null;
        }
      >();

      for (const seed of REIMPORT_CANDIDATE_SEEDS) {
        if (dismissedSet.has(seed.novelId)) continue;
        mergedById.set(seed.novelId, {
          novelId: seed.novelId,
          severity: seed.severity,
          category: seed.category,
          reason: seed.reason,
          recommendedBookMode: seed.recommendedBookMode,
          isCustom: false,
          reimportedAt: completedMap[seed.novelId] || null,
        });
      }

      for (const custom of state.customItems) {
        if (dismissedSet.has(custom.novelId)) continue;
        mergedById.set(custom.novelId, {
          novelId: custom.novelId,
          severity: custom.severity,
          category: custom.category,
          reason: custom.reason,
          recommendedBookMode: custom.recommendedBookMode,
          ...(custom.title ? { title: custom.title } : {}),
          ...(custom.author ? { author: custom.author } : {}),
          ...(custom.year ? { year: custom.year } : {}),
          ...(custom.sourceUrl ? { sourceUrl: custom.sourceUrl } : {}),
          ...(custom.queueItemId ? { queueItemId: custom.queueItemId } : {}),
          ...(custom.errorCategory ? { errorCategory: custom.errorCategory } : {}),
          isCustom: true,
          reimportedAt: completedMap[custom.novelId] || null,
        });
      }

      const items = Array.from(mergedById.values());
      return res.json({
        success: true,
        updatedAt: state.updatedAt,
        items,
        completedIds: completedMap,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load reimport queue",
      });
    }
  });

  // Admin: Add (or restore) an existing library book to the Reimport Queue
  app.post("/api/import-queue/reimport", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawId = String(req.body?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(rawId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      const rawSeverity = String(req.body?.severity || "standard").trim();
      const severity: ReimportSeverity =
        rawSeverity === "critical" || rawSeverity === "high" ? rawSeverity : "standard";
      const reason =
        typeof req.body?.reason === "string" && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 400)
          : "Queued manually for clean reimport under the latest architecture.";
      const recommendedBookMode = req.body?.recommendedBookMode
        ? normalizeBookMode(req.body.recommendedBookMode)
        : undefined;

      const state = await loadReimportQueueStateFromS3(deps, true);
      const nextDismissed = state.dismissedIds.filter((id) => id !== rawId);
      const nextCompleted = { ...state.completedIds };
      delete nextCompleted[rawId];

      const isSeeded = REIMPORT_CANDIDATE_SEEDS.some((s) => s.novelId === rawId);
      const filteredCustom = state.customItems.filter((item) => item.novelId !== rawId);
      const nextCustom = isSeeded && !req.body?.reason
        ? filteredCustom
        : [
            ...filteredCustom,
            {
              novelId: rawId,
              severity,
              category: "Manual Reimport" as const,
              reason,
              ...(recommendedBookMode ? { recommendedBookMode } : {}),
              addedAt: new Date().toISOString(),
            },
          ];

      await saveReimportQueueStateToS3(deps, {
        ...state,
        customItems: nextCustom,
        dismissedIds: nextDismissed,
        completedIds: nextCompleted,
      });

      return res.json({ success: true, novelId: rawId });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to add book to reimport queue",
      });
    }
  });

  // Admin: Bulk add/update books in the Reimport Queue atomically
  app.post("/api/import-queue/reimport/bulk", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: "items array is required." });
      }
      const result = await bulkUpsertReimportQueueInS3(deps, rawItems, {
        preserveHigherSeverity: req.body?.preserveHigherSeverity !== false,
      });
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to bulk update reimport queue",
      });
    }
  });

  // Admin: Dismiss / remove a book from the Reimport Queue
  app.delete(
    "/api/import-queue/reimport/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid book ID" });
      }
      try {
        const state = await loadReimportQueueStateFromS3(deps, true);
        const isSeeded = REIMPORT_CANDIDATE_SEEDS.some((s) => s.novelId === novelId);
        const nextCustom = state.customItems.filter((item) => item.novelId !== novelId);
        const nextDismissed = isSeeded
          ? Array.from(new Set([...state.dismissedIds, novelId]))
          : state.dismissedIds.filter((id) => id !== novelId);

        await saveReimportQueueStateToS3(deps, {
          ...state,
          customItems: nextCustom,
          dismissedIds: nextDismissed,
        });
        return res.json({ success: true, novelId });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to remove book from reimport queue",
        });
      }
    },
  );

  // Admin: Batch dismiss / remove multiple books from the Reimport Queue atomically
  app.post(
    "/api/import-queue/reimport/batch-remove",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const rawIds: unknown[] = Array.isArray(req.body?.novelIds) ? req.body.novelIds : [];
      const novelIds: string[] = Array.from(
        new Set<string>(
          rawIds
            .map((id) => String(id || "").trim())
            .filter((id) => SAFE_NOVEL_ID_RE.test(id)),
        ),
      );
      if (novelIds.length === 0) {
        return res.status(400).json({ success: false, error: "novelIds array is required." });
      }
      try {
        await withReimportQueueWriteLock(async () => {
          const state = await loadReimportQueueStateFromS3(deps, true);
          const removeSet = new Set(novelIds);
          const seededSet = new Set(REIMPORT_CANDIDATE_SEEDS.map((s) => s.novelId));
          const nextCustom = state.customItems.filter((item) => !removeSet.has(item.novelId));
          const dismissedSet = new Set(state.dismissedIds);
          for (const id of novelIds) {
            if (seededSet.has(id)) {
              dismissedSet.add(id);
            } else {
              dismissedSet.delete(id);
            }
          }
          await saveReimportQueueStateToS3(deps, {
            ...state,
            customItems: nextCustom,
            dismissedIds: Array.from(dismissedSet),
          });
        });
        return res.json({ success: true, removedCount: novelIds.length, novelIds });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to batch remove books from reimport queue",
        });
      }
    },
  );

  // Public: Fast book title/author lookup for the Import Queue "Add Book" search picker
  app.get("/api/import-queue/book-search", async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || "").trim().slice(0, 140);
      if (q.length < 2) {
        return res.json({ success: true, results: [] });
      }

      const olRes = await fetch(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=key,title,author_name,first_publish_year,subject,id_project_gutenberg,edition_count&limit=30`,
        {
          signal: AbortSignal.timeout(7000),
          headers: {
            "User-Agent": "VisualLibraryImportQueue/1.0",
            Accept: "application/json",
          },
        },
      );
      if (!olRes.ok) {
        return res.json({ success: true, results: [] });
      }

      const data = (await olRes.json()) as {
        docs?: Array<{
          key?: string;
          title?: string;
          author_name?: string[];
          first_publish_year?: number;
          subject?: string[];
          id_project_gutenberg?: string[];
          edition_count?: number;
        }>;
      };

      const inferGenre = (subjects: string[] | undefined): string => {
        if (!Array.isArray(subjects) || subjects.length === 0) return "";
        const joined = subjects.slice(0, 20).join(" | ").toLowerCase();
        if (/\bscience fiction\b|\bsci-fi\b|\bspace opera\b/.test(joined)) return "Science Fiction";
        if (/\bdystopi/.test(joined)) return "Dystopian";
        if (/\bfantasy\b|\bmagic\b|\bmythical\b/.test(joined)) return "Fantasy";
        if (/\bgothic\b|\bhorror\b|\bvampire\b|\bghost/.test(joined)) return "Gothic Fiction";
        if (/\bdetective\b|\bmystery\b|\bcrime\b|\bmurder\b/.test(joined)) return "Mystery";
        if (/\bphilosophy\b|\bethics\b|\bmetaphysics\b|\bstoic/.test(joined)) return "Philosophy";
        if (/\bpolitical\b|\bgovernment\b|\beconomics\b/.test(joined)) return "Political Science";
        if (/\bhistory\b|\bbiography\b|\bessays\b|\bmemoir\b|\bnonfiction\b|\bscience\b/.test(joined)) {
          return /\bhistorical fiction\b/.test(joined) ? "Historical Fiction" : "Nonfiction";
        }
        if (/\bhistorical fiction\b/.test(joined)) return "Historical Fiction";
        if (/\bsatire\b|\bhumorous\b/.test(joined)) return "Satire";
        if (/\btragedy\b/.test(joined)) return "Tragedy";
        if (/\bdrama\b|\bplays\b/.test(joined)) return "Drama";
        if (/\bromance\b|\blove stories\b/.test(joined)) return "Romance";
        if (/\badventure\b|\bsea stories\b|\bvoyages\b/.test(joined)) return "Adventure";
        if (/\bpoetry\b|\bpoems\b/.test(joined)) return "Poetry";
        if (/\bmythology\b/.test(joined)) return "Mythology";
        if (/\bfolklore\b|\bfairy tales\b/.test(joined)) return "Folklore";
        if (/\bcoming of age\b|\bbildungsroman\b/.test(joined)) return "Coming-of-Age";
        if (/\bpsychological\b/.test(joined)) return "Psychological Fiction";
        if (/\bfiction\b|\bnovels?\b/.test(joined)) return "Literary Fiction";
        return "";
      };

      const rawCandidates: Array<{
        id: string;
        title: string;
        author: string;
        year?: string;
        genre?: string;
        sourceUrl?: string;
        editionCount: number;
      }> = [];

      for (const doc of data.docs || []) {
        const title = String(doc.title || "").replace(/\s+/g, " ").trim();
        const author = String(doc.author_name?.[0] || "").replace(/\s+/g, " ").trim();
        if (!title || !author || title.length > 220) continue;

        const rawYear = doc.first_publish_year;
        const year =
          typeof rawYear === "number" && Number.isFinite(rawYear) && rawYear !== 0
            ? rawYear < 0
              ? `${Math.abs(rawYear)} BCE`
              : String(rawYear)
            : undefined;

        const pgId = Array.isArray(doc.id_project_gutenberg)
          ? doc.id_project_gutenberg.find((id) => /^\d+$/.test(String(id)))
          : undefined;
        const sourceUrl = pgId
          ? `https://www.gutenberg.org/cache/epub/${pgId}/pg${pgId}.txt`
          : undefined;

        const genre = inferGenre(doc.subject) || undefined;
        const canonicalKey = canonicalizeBookTitle(title, author).key;
        rawCandidates.push({
          id: doc.key || `ol-${rawCandidates.length}-${canonicalKey.slice(0, 24)}`,
          title,
          author,
          year,
          genre,
          sourceUrl,
          editionCount:
            typeof doc.edition_count === "number" && Number.isFinite(doc.edition_count)
              ? doc.edition_count
              : 0,
        });
      }

      const results = deduplicateBookCandidates(rawCandidates, {
        query: q,
        maxResults: 12,
      }).map(({ editionCount: _editionCount, ...rest }) => rest);

      return res.json({ success: true, results });
    } catch {
      return res.json({ success: true, results: [] });
    }
  });

  // Admin: Live Import Preflight Verification (mirrors check_import_prereqs.ts)
  app.get("/api/import/prereqs", requireAdminMiddleware, async (_req: Request, res: Response) => {
    try {
      const result = await checkLiveImportPrereqs({
        s3Client: deps.getS3Client(),
        bucket: deps.getS3Bucket(),
      });
      return res.status(result.ready ? 200 : 503).json({
        success: result.ready,
        ok: result.ready,
        ...result,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        ok: false,
        ready: false,
        errors: [err?.message || "Failed to verify live import prerequisites."],
      });
    }
  });

  // Admin: Multi-Archive Public-Domain Source Discovery
  // (Standard Ebooks EPUB first, Project Gutenberg, Wikisource, Internet Archive, optional Gemini Web Search)
  app.get("/api/import/search-sources", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || "").trim();
      if (!q) {
        return res.status(400).json({
          success: false,
          error: "Query parameter 'q' is required.",
        });
      }
      const includeWebSearch = req.query.web === "1" || req.query.web === "true";
      const gAI = deps.getGenAI();
      const discovery = await searchMultiArchiveSources({
        query: q,
        includeWebSearch,
        gAI,
      });
      return res.json({
        success: true,
        results: discovery.results,
        archiveCounts: discovery.archiveCounts,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to search public-domain archives.",
      });
    }
  });

  // Admin: Grounded Editorial Adaptation Research (Wikipedia + Gemini Google Search Grounding)
  app.post("/api/import/research-adaptation", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const { title, author, year, desiredChapters } = req.body || {};
      const cleanTitle = String(title || "").trim();
      const cleanAuthor = String(author || "").trim();
      if (!cleanTitle || !cleanAuthor) {
        return res.status(400).json({
          success: false,
          error: "Both book title and author are required to research adaptation material.",
        });
      }
      const safety = screenBookContentSafety({
        title: cleanTitle,
        author: cleanAuthor,
        sampleText: "",
      });
      if (!safety.allowed) {
        return res.status(400).json({
          success: false,
          error: safety.reason || "Content blocked by library safety policy.",
        });
      }
      const gAI = deps.getGenAI();
      if (!gAI) {
        return res.status(503).json({
          success: false,
          error: "Gemini API is not configured on the server for adaptation research.",
        });
      }
      const explicitDesired = Number.parseInt(String(desiredChapters ?? ""), 10);
      const research = await researchAdaptationMaterial({
        gAI,
        title: cleanTitle,
        author: cleanAuthor,
        year: typeof year === "string" ? year.trim() : undefined,
        desiredChapters:
          Number.isFinite(explicitDesired) && explicitDesired > 0 ? explicitDesired : undefined,
        originalPageLength: normalizeOriginalPageLength(req.body?.originalPageLength),
      });
      return res.json({
        success: true,
        research,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to research adaptation material.",
      });
    }
  });

  // Admin: Analyze book source (Multi-Archive URL, Wikisource, upload/paste, instant re-clean, or Editorial Adaptation) + Cost Estimator
  app.post("/api/import/analyze", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      clearImportQuotaHalt();
      const result = await analyzeBookSourceInternal(deps, req.body || {});
      return res.json({
        success: true,
        analysisToken: result.analysisToken,
        metrics: result.metrics,
        estimate: result.estimate,
        cleaningReport: result.cleaningReport,
        cleaningOptions: result.cleaningOptions,
        sourceParseReport: result.sourceParseReport,
        capabilities: result.capabilities,
        limits: result.limits,
      });
    } catch (err: any) {
      const status = err instanceof PipelineHttpError ? err.status : 400;
      return res.status(status).json({
        success: false,
        error: err?.message || "Failed to analyze book source",
      });
    }
  });

  // Admin: Capture read-only Reimport Preservation Snapshot before starting a reimport
  app.get(
    "/api/import/reimport-snapshot/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const novelId = slugifyBookId(String(req.params.novelId || ""));
        if (!SAFE_NOVEL_ID_RE.test(novelId)) {
          return res.status(400).json({ success: false, error: "Invalid novelId." });
        }
        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        if (!s3Client || !bucket) {
          return res.status(503).json({
            success: false,
            error: "AWS S3 is not configured on the server.",
          });
        }
        const snapshot = await captureReimportSnapshot({
          novelId,
          s3Client,
          bucket,
          catalogDeps: deps.catalogDeps,
        });
        return res.json({
          success: true,
          snapshot: {
            ...snapshot,
            // Omit full character bio payloads from summary GET to keep response snappy
            characterCount: Object.keys(snapshot.characters).length,
            characters: undefined,
          },
          limits: {
            maxSourceParseRetries: MAX_SOURCE_PARSE_ROUNDS,
            maxChapterValidationRetries: MAX_REPAIR_ROUNDS,
          },
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to capture reimport preservation snapshot.",
        });
      }
    },
  );

  // Admin: Create a durable S3-backed resumable import or asset-preserving reimport job
  app.post("/api/import/jobs", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      clearImportQuotaHalt();
      const snapshot = await createBookImportJobInternal(deps, {
        ...(req.body || {}),
        importedByUid: req.authUser?.uid,
      });
      return res.status(201).json({ success: true, job: snapshot });
    } catch (err: any) {
      const status = err instanceof PipelineHttpError ? err.status : 500;
      return res.status(status).json({
        success: false,
        error: err?.message || "Failed to initialize import job",
      });
    }
  });

  // Admin: Execute ONE bounded resumable step on an S3 scratch job
  app.post(
    "/api/import/jobs/:jobId/step",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      try {
        const { job, hasMoreSteps } = await stepBookImportJobInternal(deps, jobId);
        return res.json({ success: true, job, hasMoreSteps });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Import step failed",
        });
      }
    },
  );

  // Admin: Hand off a single-book S3 scratch job to run headless in the server background
  app.post(
    "/api/import/jobs/:jobId/run-background",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      try {
        const autoPublish =
          typeof req.body?.autoPublish === "boolean" ? req.body.autoPublish : undefined;
        const result = await headlessWorker.startSingleJobBackground(jobId, { autoPublish });
        return res.json({
          success: true,
          job: result.job,
          backgroundRunning: result.backgroundRunning,
        });
      } catch (err: any) {
        const status = typeof err?.status === "number" ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to start background job runner",
        });
      }
    },
  );

  // Admin: List durable S3 scratch jobs (survive server restarts!) + recent completed jobs
  app.get("/api/import/jobs", requireAdminMiddleware, async (_req: Request, res: Response) => {
    try {
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      const merged = new Map<string, ImportJobSnapshot>();

      if (s3Client && bucket) {
        const scratchPlans = await listScratchPlansFromS3(s3Client, bucket);
        const snaps = await Promise.all(
          scratchPlans.map((p) =>
            buildSnapshotFromPlan(s3Client, bucket, p, p.status === "awaiting_review"),
          ),
        );
        for (const snap of snaps) {
          merged.set(snap.jobId, snap);
        }
      }

      for (const [id, completed] of recentCompletedJobs.entries()) {
        const existing = merged.get(id);
        if (!existing) {
          merged.set(id, completed);
        } else if (existing.status === "completed" && !existing.result && completed.result) {
          merged.set(id, { ...existing, result: completed.result });
        }
      }

      const jobStatusRank: Record<ImportJobSnapshot["status"], number> = {
        running: 0,
        awaiting_review: 1,
        queued: 2,
        failed: 3,
        completed: 4,
        cancelled: 5,
      };
      // Deduplicate strictly to 1 canonical job per book
      const groupedSnapshots = groupBySameBook(Array.from(merged.values()), (j) => ({
        jobId: j.jobId,
        novelId: j.novelId,
        title: j.title,
        author: j.author,
      }));
      if (s3Client && bucket && groupedSnapshots.some((g) => g.filter((j) => j.status !== "completed").length > 1)) {
        void deduplicateScratchPlansInS3(s3Client, bucket);
      }
      const dedupedSnapshots = groupedSnapshots.map((group) => {
        if (group.length === 1) return group[0];
        const latestCompletedTs = group
          .filter((j) => j.status === "completed")
          .reduce((max, j) => Math.max(max, j.finishedAt || j.updatedAt || 0), 0);
        const snapTier = (j: ImportJobSnapshot): number => {
          if (j.status === "running") return 0;
          if (j.status === "awaiting_review") return 1;
          if (j.status === "queued") return 2;
          if (j.status === "failed" && j.hasScratchCheckpoint && (j.updatedAt || 0) > latestCompletedTs) {
            return 3;
          }
          if (j.status === "completed") return 4;
          if (j.status === "failed") return 5;
          return 6;
        };
        group.sort((a, b) => {
          const td = snapTier(a) - snapTier(b);
          if (td !== 0) return td;
          if (b.completedChapters !== a.completedChapters) return b.completedChapters - a.completedChapters;
          if (b.progressPercent !== a.progressPercent) return b.progressPercent - a.progressPercent;
          return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0);
        });
        return group[0];
      });
      const jobs = dedupedSnapshots.sort((a, b) => {
        const aGroup = jobStatusRank[a.status] <= 2 ? jobStatusRank[a.status] : 10;
        const bGroup = jobStatusRank[b.status] <= 2 ? jobStatusRank[b.status] : 10;
        if (aGroup !== bGroup) return aGroup - bGroup;
        if (aGroup === 10) {
          const aDone = a.finishedAt || a.startedAt || 0;
          const bDone = b.finishedAt || b.startedAt || 0;
          if (bDone !== aDone) return bDone - aDone;
        } else {
          const aStart = a.startedAt || 0;
          const bStart = b.startedAt || 0;
          if (bStart !== aStart) return bStart - aStart;
        }
        return a.jobId.localeCompare(b.jobId);
      });
      return res.json({ success: true, jobs });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to list import jobs",
      });
    }
  });

  // Admin: Fetch single job snapshot (including reviewDraft when paused for review)
  app.get("/api/import/jobs/:jobId", requireAdminMiddleware, async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || "").trim();
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      return res.status(400).json({ success: false, error: "Invalid job ID" });
    }
    try {
      const snap = await getBookImportJobInternal(deps, jobId, true);
      if (snap) {
        return res.json({
          success: true,
          job: snap,
          backgroundRunning:
            headlessWorker.isJobBackgroundRunning(jobId) || activeStepLocks.has(jobId),
        });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3Client && bucket) {
        const archived = await loadJobStatusRecordFromS3(s3Client, bucket, jobId);
        if (archived) {
          const openErrors = (archived.errors || []).filter(
            (e) => e.status === "open" && e.severity === "error",
          );
          const archivedSnap: ImportJobSnapshot = {
            jobId: archived.jobId,
            novelId: archived.novelId,
            ...(archived.isReimport ? { isReimport: true } : {}),
            title: archived.title,
            author: archived.author,
            status: archived.status,
            stage: archived.stage,
            lastResumableStage: archived.lastResumableStage,
            stageLabel: archived.stageLabel,
            progressPercent: archived.progressPercent,
            resumeCount: archived.resumeCount,
            completedChapters: archived.completedChapterIndices.length,
            abridgedCompletedChapters: archived.abridgedCompletedIndices.length,
            totalChapters: archived.totalChapters,
            startedAt: archived.startedAt,
            updatedAt: archived.updatedAt,
            finishedAt: archived.finishedAt,
            hasScratchCheckpoint: archived.hasScratchCheckpoint,
            statusRecordS3Key: archived.hasScratchCheckpoint
              ? scratchKey(archived.jobId, "status.json")
              : statusArchiveKey(archived.jobId),
            options: archived.options,
            estimate: {
              currency: "USD",
              lowUsd: archived.actualCostUsd,
              expectedUsd: archived.actualCostUsd,
              highUsd: archived.actualCostUsd,
              totalInputTokens: 0,
              totalOutputTokens: 0,
              estimatedDurationSeconds: 0,
              estimatedS3StorageKb: 0,
              effectiveChapterCount: archived.totalChapters,
              effectiveWordCount: 0,
              lineItems: [],
              pricingDisclaimer: "Restored from archived S3 status record.",
            },
            actualUsage: {
              textInputTokens: 0,
              textOutputTokens: 0,
              textThinkingTokens: 0,
              imageCount: 0,
              embeddingTokens: 0,
              s3PutCount: 0,
              s3BytesUploaded: 0,
              firestoreWrites: 0,
            },
            actualCostUsd: archived.actualCostUsd,
            logs: archived.logs || [],
            error: archived.error,
            errors: (archived.errors || []).slice(0, 80),
            errorCount: openErrors.length,
            validationErrorCount: openErrors.filter((e) => e.kind === "validation").length,
            stageHistory: archived.stageHistory || {},
            validationReport: archived.validationReport || null,
            reviewDraft: null,
            result: null,
          };
          return res.json({ success: true, job: archivedSnap });
        }
      }
      return res.status(404).json({ success: false, error: "Import job not found" });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load import job",
      });
    }
  });

  // Admin: Fetch complete durable S3 status record for any active, failed, or completed import job
  app.get(
    "/api/import/jobs/:jobId/status-record",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const record = await loadJobStatusRecordFromS3(s3Client, bucket, jobId);
        if (!record) {
          return res.status(404).json({ success: false, error: "S3 status record not found" });
        }
        return res.json({
          success: true,
          s3Key: record.hasScratchCheckpoint
            ? scratchKey(jobId, "status.json")
            : statusArchiveKey(jobId),
          record,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to fetch S3 status record",
        });
      }
    },
  );

  // Admin: Preview staged cover image from S3 scratch
  app.get(
    "/api/import/jobs/:jobId/cover-preview",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const buf = await s3ReadBuffer(s3Client, bucket, scratchKey(jobId, "cover-draft.jpg"));
        if (!buf) {
          return res.status(404).json({ success: false, error: "Cover draft not found" });
        }
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).send(buf);
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to fetch cover preview",
        });
      }
    },
  );

  // Admin: Regenerate & re-critique cover draft inside Review Gate
  app.post(
    "/api/import/jobs/:jobId/regenerate-cover",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      const gAI = deps.getGenAI();
      if (!s3Client || !bucket || !gAI) {
        return res.status(503).json({ success: false, error: "S3 or Gemini not configured" });
      }
      try {
        const plan = await loadScratchPlan(s3Client, bucket, jobId);
        if (!plan) {
          return res.status(404).json({ success: false, error: "Import draft not found" });
        }
        const customPromptNote =
          typeof req.body?.customPromptNote === "string"
            ? req.body.customPromptNote.trim().slice(0, 400)
            : undefined;
        await generateAndCritiqueDraftCover({
          gAI,
          s3Client,
          bucket,
          plan,
          customPromptNote,
        });
        await saveScratchPlan(s3Client, bucket, plan);
        const snap = await buildSnapshotFromPlan(s3Client, bucket, plan, true);
        return res.json({ success: true, job: snap });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to regenerate cover",
        });
      }
    },
  );

  // Admin: Preview staged character sprite from S3 scratch (falls back to preserved live S3 sprite in reimport mode)
  app.get(
    "/api/import/jobs/:jobId/sprite-preview/:charId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      const charId = String(req.params.charId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId) || !SAFE_CHAR_ID_RE.test(charId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID or character ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        let buf = await s3ReadBuffer(s3Client, bucket, scratchKey(jobId, `sprites/${charId}.jpg`));
        if (!buf) {
          const plan = await loadScratchPlan(s3Client, bucket, jobId);
          if (plan && SAFE_NOVEL_ID_RE.test(plan.novelId)) {
            buf = await s3ReadBuffer(
              s3Client,
              bucket,
              `novels/${plan.novelId}/sprites/${charId}.jpg`,
            );
          }
        }
        if (!buf) {
          return res.status(404).json({ success: false, error: "Character sprite not found" });
        }
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).send(buf);
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to fetch sprite preview",
        });
      }
    },
  );

  // Admin: Generate or regenerate a single character sprite draft inside Review Gate
  app.post(
    "/api/import/jobs/:jobId/regenerate-sprite/:charId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      const charId = String(req.params.charId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId) || !SAFE_CHAR_ID_RE.test(charId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID or character ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      const gAI = deps.getGenAI();
      if (!s3Client || !bucket || !gAI) {
        return res.status(503).json({ success: false, error: "S3 or Gemini not configured" });
      }
      try {
        const plan = await loadScratchPlan(s3Client, bucket, jobId);
        if (!plan) {
          return res.status(404).json({ success: false, error: "Import draft not found" });
        }
        const characters = await s3ReadJson<Record<string, Character>>(
          s3Client,
          bucket,
          scratchKey(jobId, "characters.json"),
        );
        const char = characters?.[charId];
        if (!char) {
          return res.status(404).json({ success: false, error: `Character "${charId}" not found in draft` });
        }

        const customPromptNote =
          typeof req.body?.customPromptNote === "string"
            ? req.body.customPromptNote.trim().slice(0, 400)
            : undefined;

        const generated = await generateCharacterSpriteWithGemini({
          gAI,
          title: plan.title,
          stylePrompt: plan.stylePrompt,
          character: char,
          customPromptNote,
          novelId: plan.novelId,
        });

        const jpgKey = scratchKey(jobId, `sprites/${charId}.jpg`);
        const metaKey = scratchKey(jobId, `sprites/${charId}.json`);
        const metaBuf = Buffer.from(
          JSON.stringify(
            {
              prompt: generated.prompt,
              generatedAt: new Date().toISOString(),
              novelId: plan.novelId,
              charId,
            },
            null,
            2,
          ),
          "utf8",
        );

        await Promise.all([
          s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: jpgKey,
              Body: generated.buffer,
              ContentType: generated.contentType,
              CacheControl: "no-cache",
            }),
          ),
          s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: metaKey,
              Body: metaBuf,
              ContentType: "application/json",
              CacheControl: "no-cache",
            }),
          ),
        ]);

        const genSet = new Set(plan.generatedSpriteIds || []);
        genSet.add(charId);
        plan.generatedSpriteIds = Array.from(genSet);
        plan.spriteFailedIds = (plan.spriteFailedIds || []).filter((id) => id !== charId);
        plan.skippedExistingSpriteIds = (plan.skippedExistingSpriteIds || []).filter(
          (id) => id !== charId,
        );
        plan.spriteRevision = (plan.spriteRevision || 0) + 1;
        plan.actualUsage.imageCount += 1;
        plan.actualUsage.s3PutCount += 2;
        plan.actualUsage.s3BytesUploaded += generated.buffer.length + metaBuf.length;
        plan.actualCostUsd = computeActualUsageUsd(plan.actualUsage);

        const spriteFmt = generated.contentType === "image/png" ? "PNG" : "JPEG";
        appendPlanLog(
          plan,
          `Regenerated 3:4 portrait sprite for "${char.name}" in Review Gate (${Math.round(generated.buffer.length / 1024)} KB ${spriteFmt}${generated.optimizedByImageMagick ? ", ImageMagick optimized" : ""}).`,
        );

        await saveScratchPlan(s3Client, bucket, plan);
        const snap = await buildSnapshotFromPlan(s3Client, bucket, plan, true);
        return res.json({ success: true, job: snap });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to regenerate character sprite",
        });
      }
    },
  );

  // Admin: Save metadata, scores, Goodreads info & voice edits in Review Gate before Publish
  app.post(
    "/api/import/jobs/:jobId/update-review",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const plan = await loadScratchPlan(s3Client, bucket, jobId);
        if (!plan) {
          return res.status(404).json({ success: false, error: "Import draft not found" });
        }
        const body = req.body || {};
        if (typeof body.title === "string" && body.title.trim()) {
          plan.title = body.title.trim().slice(0, 180);
        }
        if (typeof body.author === "string" && body.author.trim()) {
          plan.author = body.author.trim().slice(0, 180);
        }
        if (typeof body.year === "string") {
          plan.year = body.year.trim().slice(0, 40);
        }
        if (typeof body.description === "string") {
          plan.description = body.description.trim().slice(0, 1800);
        }
        if (typeof body.shortOverview === "string") {
          plan.shortOverview = body.shortOverview.trim().slice(0, 280);
        }
        if (body.greatestBooksScore === null || body.greatestBooksScore === "") {
          plan.greatestBooksScore = null;
        } else if (
          typeof body.greatestBooksScore === "number" &&
          body.greatestBooksScore >= 1 &&
          body.greatestBooksScore <= 100
        ) {
          plan.greatestBooksScore = Math.round(body.greatestBooksScore);
        }
        if (body.greatestAuthorScore === null || body.greatestAuthorScore === "") {
          plan.greatestAuthorScore = null;
        } else if (
          typeof body.greatestAuthorScore === "number" &&
          body.greatestAuthorScore >= 1 &&
          body.greatestAuthorScore <= 100
        ) {
          plan.greatestAuthorScore = Math.round(body.greatestAuthorScore);
        }
        if (body.goodreadsRating === null || body.goodreadsRating === "") {
          plan.goodreadsRating = null;
        } else if (
          typeof body.goodreadsRating === "number" &&
          body.goodreadsRating >= 0 &&
          body.goodreadsRating <= 5
        ) {
          plan.goodreadsRating = Number(body.goodreadsRating.toFixed(2));
        }
        if (typeof body.goodreadsUrl === "string") {
          const trimmed = body.goodreadsUrl.trim();
          plan.goodreadsUrl = /^https?:\/\//i.test(trimmed) ? trimmed.slice(0, 400) : "";
        }
        if (body.originalPageLength === null || body.originalPageLength === "") {
          delete plan.originalPageLength;
        } else if (body.originalPageLength !== undefined) {
          const normalized = normalizeOriginalPageLength(body.originalPageLength);
          if (normalized) plan.originalPageLength = normalized;
        }
        if (body.translatedBy === null || body.translatedBy === "") {
          delete plan.translatedBy;
        } else if (typeof body.translatedBy === "string") {
          const trimmed = body.translatedBy.trim().slice(0, 160);
          if (trimmed) plan.translatedBy = trimmed;
          else delete plan.translatedBy;
        }
        if (body.wikidataId === null || body.wikidataId === "") {
          delete plan.wikidataId;
        } else if (typeof body.wikidataId === "string") {
          const normalized = normalizeWikidataId(body.wikidataId);
          if (normalized) plan.wikidataId = normalized;
        }
        if (body.openLibraryWorkId === null || body.openLibraryWorkId === "") {
          delete plan.openLibraryWorkId;
        } else if (typeof body.openLibraryWorkId === "string") {
          const normalized = normalizeOpenLibraryWorkId(body.openLibraryWorkId);
          if (normalized) plan.openLibraryWorkId = normalized;
        }
        if (body.wikipediaUrl === null || body.wikipediaUrl === "") {
          delete plan.wikipediaUrl;
        } else if (typeof body.wikipediaUrl === "string") {
          const trimmed = body.wikipediaUrl.trim();
          if (/^https?:\/\/[^/]*wikipedia\.org\//i.test(trimmed)) {
            plan.wikipediaUrl = trimmed.slice(0, 400);
          } else if (!trimmed) {
            delete plan.wikipediaUrl;
          }
        }

        if (Array.isArray(body.voiceOverrides)) {
          const characters = await s3ReadJson<Record<string, Character>>(
            s3Client,
            bucket,
            scratchKey(jobId, "characters.json"),
          );
          if (characters) {
            for (const ov of body.voiceOverrides) {
              const cid = String(ov?.characterId || "").trim();
              if (!characters[cid]) continue;
              const vid = typeof ov?.voiceId === "string" ? ov.voiceId.trim() : "";
              const vname = typeof ov?.voiceName === "string" ? ov.voiceName.trim() : "";
              if (vid) {
                characters[cid].voiceId = vid;
                characters[cid].voiceName = vname || characters[cid].voiceName || "Custom Voice";
                characters[cid].voiceProvider = "ElevenLabs";
              } else {
                delete characters[cid].voiceId;
                delete characters[cid].voiceName;
              }
            }
            await s3WriteJson(
              s3Client,
              bucket,
              scratchKey(jobId, "characters.json"),
              characters,
              plan,
            );
          }
        }

        await saveScratchPlan(s3Client, bucket, plan);
        const snap = await buildSnapshotFromPlan(s3Client, bucket, plan, true);
        return res.json({ success: true, job: snap });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update review draft",
        });
      }
    },
  );

  // Admin: Atomic Approve & Publish from Review Gate
  app.post(
    "/api/import/jobs/:jobId/publish",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      try {
        clearImportQuotaHalt();
        const published = await publishBookImportJobInternal(deps, jobId);
        await headlessWorker
          .detachTargetsFromBatches(
            [
              {
                jobId: published.jobId,
                queueItemId: published.queueItemId,
                novelId: published.novelId,
                title: published.title,
                author: published.author,
              },
            ],
            { reason: "Published via single-book import" },
          )
          .catch(() => {});
        return res.json({ success: true, job: published });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to publish book",
        });
      }
    },
  );

  // Admin: Pause / cancel an active job (keeps S3 scratch checkpoints intact for later resume or discard)
  app.post(
    "/api/import/jobs/:jobId/cancel",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      try {
        headlessWorker.stopSingleJobBackground(jobId);
        const snap = await cancelBookImportJobInternal(deps, jobId);
        return res.json({ success: true, job: snap });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to pause import job",
        });
      }
    },
  );

  // Admin: Discard an S3 scratch workspace completely
  app.delete(
    "/api/import/jobs/:jobId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || "").trim();
      if (!SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Invalid job ID" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const existingPlan = await loadScratchPlan(s3Client, bucket, jobId).catch(() => null);
        const deletedFiles = await deleteScratchFolder(s3Client, bucket, jobId);
        recentCompletedJobs.delete(jobId);
        if (existingPlan && !existingPlan.isReimport && existingPlan.status !== "completed") {
          await markImportQueueMatchingBookQueuedInNeon({
            queueItemId: existingPlan.queueItemId,
            title: existingPlan.title,
            author: existingPlan.author,
          }).catch(() => {});
        }
        return res.json({ success: true, jobId, deletedFiles });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to discard scratch workspace",
        });
      }
    },
  );

  // Admin: Delete an imported S3 book's assets, voice registry, search index, manifest entry, and invalidate LRU caches
  app.delete(
    "/api/import/books/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid book ID" });
      }

      try {
        const result = await cleanExistingBookAssets(deps, novelId, {
          cleanCover: true,
          cleanAssignmentsAndAudio: true,
          cleanSearchDb: true,
        });

        return res.json({
          success: true,
          novelId,
          deletedCount: result.deletedS3Count,
          deletedKeys: result.deletedS3KeysSample,
          voiceRegistryCleaned: result.voiceRegistryCleaned,
          searchIndexCleaned: result.searchIndexCleaned,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to clean up assets for book",
        });
      }
    },
  );

  // Admin: List durable S3 Import Error Queue entries (validation errors + stage/runtime errors + parameters + step input)
  app.get(
    "/api/import/error-queue",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const forceRefresh = req.query.refresh === "1";
        const statusFilter = String(req.query.status || "open").trim().toLowerCase();
        const kindFilter = String(req.query.kind || "all").trim().toLowerCase();
        const jobIdFilter = String(req.query.jobId || "").trim();
        const novelIdFilter = String(req.query.novelId || "").trim();
        const limitRaw = Number(req.query.limit || 200);
        const limit = Number.isFinite(limitRaw)
          ? Math.max(1, Math.min(500, Math.floor(limitRaw)))
          : 200;

        if (jobIdFilter && !SAFE_JOB_ID_RE.test(jobIdFilter)) {
          return res.status(400).json({ success: false, error: "Invalid jobId filter" });
        }
        if (novelIdFilter && !SAFE_NOVEL_ID_RE.test(novelIdFilter)) {
          return res.status(400).json({ success: false, error: "Invalid novelId filter" });
        }

        const state = await loadImportErrorQueueFromS3(s3Client, bucket, forceRefresh);
        const allEntries = state.entries || [];
        const counts = {
          total: allEntries.length,
          open: allEntries.filter((e) => e.status === "open").length,
          openErrors: allEntries.filter((e) => e.status === "open" && e.severity === "error").length,
          validationOpen: allEntries.filter((e) => e.status === "open" && e.kind === "validation").length,
          stageOpen: allEntries.filter((e) => e.status === "open" && e.kind !== "validation").length,
          resolved: allEntries.filter((e) => e.status === "resolved").length,
          dismissed: allEntries.filter((e) => e.status === "dismissed").length,
        };

        const filtered = allEntries
          .filter((entry) => {
            if (statusFilter !== "all" && entry.status !== statusFilter) return false;
            if (kindFilter !== "all" && entry.kind !== kindFilter) return false;
            if (jobIdFilter && entry.jobId !== jobIdFilter) return false;
            if (novelIdFilter && entry.novelId !== novelIdFilter) return false;
            return true;
          })
          .slice(0, limit);

        return res.json({
          success: true,
          s3Key: IMPORT_ERROR_QUEUE_S3_KEY,
          updatedAt: state.updatedAt,
          counts,
          entries: filtered,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to load import error queue",
        });
      }
    },
  );

  // Admin: Update status of an Import Error Queue entry ("open" | "resolved" | "dismissed")
  app.post(
    "/api/import/error-queue/:errorId/status",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const errorId = String(req.params.errorId || "").trim();
      if (!SAFE_ERROR_ID_RE.test(errorId)) {
        return res.status(400).json({ success: false, error: "Invalid error entry ID" });
      }
      const nextStatus = String(req.body?.status || "").trim().toLowerCase();
      if (nextStatus !== "open" && nextStatus !== "resolved" && nextStatus !== "dismissed") {
        return res.status(400).json({
          success: false,
          error: 'Status must be "open", "resolved", or "dismissed".',
        });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const state = await loadImportErrorQueueFromS3(s3Client, bucket, true);
        const nowIso = new Date().toISOString();
        let found: ImportErrorQueueEntry | null = null;
        const nextEntries = state.entries.map((entry) => {
          if (entry.id !== errorId) return entry;
          found = {
            ...entry,
            status: nextStatus as ImportErrorQueueStatus,
            updatedAt: nowIso,
            resolvedAt: nextStatus === "open" ? null : nowIso,
          };
          return found;
        });
        if (!found) {
          return res.status(404).json({ success: false, error: "Error queue entry not found" });
        }
        await saveImportErrorQueueToS3(s3Client, bucket, nextEntries);
        return res.json({ success: true, entry: found });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update error queue entry",
        });
      }
    },
  );

  // Admin: Clear resolved/dismissed/job/all entries from the S3 Import Error Queue
  app.post(
    "/api/import/error-queue/clear",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const scope = String(req.body?.scope || "resolved").trim().toLowerCase();
      const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
      if (scope !== "resolved" && scope !== "dismissed" && scope !== "all" && scope !== "job") {
        return res.status(400).json({
          success: false,
          error: 'Scope must be "resolved", "dismissed", "job", or "all".',
        });
      }
      if (scope === "job" && !SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Valid jobId required for job scope" });
      }
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (!s3Client || !bucket) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const state = await loadImportErrorQueueFromS3(s3Client, bucket, true);
        const beforeCount = state.entries.length;
        const remaining = state.entries.filter((entry) => {
          if (scope === "all") return false;
          if (scope === "resolved") return entry.status !== "resolved" && entry.status !== "dismissed";
          if (scope === "dismissed") return entry.status !== "dismissed";
          if (scope === "job") return entry.jobId !== jobId;
          return true;
        });
        await saveImportErrorQueueToS3(s3Client, bucket, remaining);
        return res.json({
          success: true,
          removedCount: beforeCount - remaining.length,
          remainingCount: remaining.length,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to clear import error queue",
        });
      }
    },
  );

  // ============================================================================
  // Admin: Headless Server Background Import Worker Endpoints
  // ============================================================================

  app.get(
    "/api/import/headless/status",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        const status = await headlessWorker.getStatus();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to fetch headless worker status",
        });
      }
    },
  );

  interface SerializedOverviewResponse {
    jsonBuf: Buffer;
    gzBuf: Buffer;
    rawBytes: number;
  }

  let overviewResponseCache: { expiresAt: number; serialized: SerializedOverviewResponse } | null =
    null;
  let overviewInFlight: Promise<SerializedOverviewResponse> | null = null;
  const invalidateOverviewCache = () => {
    overviewResponseCache = null;
  };

  app.post(
    "/api/import/headless/start",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const { mode, items, settings, append } = req.body || {};
        const status = await headlessWorker.startBatch({
          mode: mode === "reimport" ? "reimport" : "import",
          items: Array.isArray(items) ? items : [],
          settings: settings && typeof settings === "object" ? settings : undefined,
          startedByUid: req.authUser?.uid,
          append: Boolean(append),
        });
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to start headless batch worker",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/pause",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        const status = await headlessWorker.pauseBatch();
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to pause headless batch worker",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/resume",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const settings =
          req.body?.settings && typeof req.body.settings === "object"
            ? req.body.settings
            : undefined;
        const status = await headlessWorker.resumeBatch(settings);
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to resume headless batch worker",
        });
      }
    },
  );

  app.patch(
    "/api/import/headless/settings",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const settings =
          req.body?.settings && typeof req.body.settings === "object"
            ? req.body.settings
            : req.body && typeof req.body === "object"
              ? req.body
              : {};
        const status = await headlessWorker.updateSettings(settings);
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update headless worker settings",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/skip",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const itemId = typeof req.body?.itemId === "string" ? req.body.itemId.trim() : undefined;
        const status = await headlessWorker.skipItem(itemId);
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to skip item in headless batch",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/retry-failed",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const itemId = typeof req.body?.itemId === "string" ? req.body.itemId.trim() : undefined;
        const status = await headlessWorker.retryFailed(itemId);
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to retry failed items",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/publish-item",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const itemId = typeof req.body?.itemId === "string" ? req.body.itemId.trim() : "";
        if (!itemId) {
          return res.status(400).json({ success: false, error: "itemId is required." });
        }
        const status = await headlessWorker.publishReviewItem(itemId);
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to publish reviewed batch item",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/mark-synced",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
        if (!SAFE_JOB_ID_RE.test(jobId)) {
          return res.status(400).json({ success: false, error: "Invalid jobId." });
        }
        await headlessWorker.markItemFirestoreSynced(jobId);
        return res.json({ success: true });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to mark item synced",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/clear",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        const status = await headlessWorker.clearBatch();
        invalidateOverviewCache();
        return res.json({ success: true, ...status });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to clear headless batch state",
        });
      }
    },
  );

  app.post(
    "/api/import/headless/prune-imported",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        const result = await headlessWorker.pruneAlreadyImportedItems({
          disallowReimport: true,
          trigger: "manual",
        });
        invalidateOverviewCache();
        return res.json({
          success: true,
          removedCount: result.removedCount,
          removedItems: result.removedItems,
          remainingCount: result.remainingCount,
          modeChangedToImport: result.modeChangedToImport,
          pruneLogS3Key: result.pruneLogS3Key,
          ...result.status,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to prune already-imported items from active batch",
        });
      }
    },
  );

  // Admin: Lightweight batch history endpoint for per-book associated batch context in Import Queue
  app.get(
    "/api/import/headless/history",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const forceRefresh = req.query.refresh === "1";
        const batches = await headlessWorker.getBatchHistory(forceRefresh);
        return res.json({
          success: true,
          batches: batches.slice(0, 60),
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to load batch history",
        });
      }
    },
  );

  const sanitizeInProcessTargets = (raw: unknown): InProcessTargetInput[] => {
    if (!Array.isArray(raw)) return [];
    const out: InProcessTargetInput[] = [];
    for (const item of raw.slice(0, 200)) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const title = typeof r.title === "string" ? r.title.trim().slice(0, 240) : "";
      if (!title) continue;
      const author =
        typeof r.author === "string" && r.author.trim()
          ? r.author.trim().slice(0, 180)
          : "Unknown Author";
      const jobId =
        typeof r.jobId === "string" && SAFE_JOB_ID_RE.test(r.jobId.trim())
          ? r.jobId.trim()
          : undefined;
      const queueItemId =
        typeof r.queueItemId === "string" && r.queueItemId.trim()
          ? r.queueItemId.trim().slice(0, 128)
          : undefined;
      const novelId =
        typeof r.novelId === "string" && SAFE_NOVEL_ID_RE.test(r.novelId.trim())
          ? r.novelId.trim()
          : undefined;
      const batchItemId =
        typeof r.batchItemId === "string" && r.batchItemId.trim()
          ? r.batchItemId.trim().slice(0, 128)
          : undefined;
      const year =
        typeof r.year === "string" && r.year.trim() ? r.year.trim().slice(0, 40) : undefined;
      const sourceUrl =
        typeof r.sourceUrl === "string" && /^https?:\/\/.+/.test(r.sourceUrl.trim())
          ? r.sourceUrl.trim().slice(0, 600)
          : undefined;
      const mode = r.mode === "reimport" ? "reimport" : "import";
      const error =
        typeof r.error === "string" && r.error.trim() ? r.error.trim().slice(0, 400) : null;
      const errorCategory: HeadlessErrorCategory | null =
        r.errorCategory === "source_not_found" || r.errorCategory === "in_process_error"
          ? r.errorCategory
          : error
            ? classifyImportErrorCategory(error)
            : null;
      out.push({
        title,
        author,
        ...(jobId ? { jobId } : {}),
        ...(queueItemId ? { queueItemId } : {}),
        ...(novelId ? { novelId } : {}),
        ...(batchItemId ? { batchItemId } : {}),
        ...(year ? { year } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        mode,
        error,
        errorCategory,
      });
    }
    return out;
  };

  // Admin: Batch pause selected in-process books/jobs
  app.post(
    "/api/import/in-process/batch-pause",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const targets = sanitizeInProcessTargets(req.body?.targets);
        if (targets.length === 0) {
          return res.status(400).json({ success: false, error: "Select at least one book to pause." });
        }
        const result = await headlessWorker.pauseSelectedItems(targets);
        invalidateOverviewCache();
        return res.json({
          success: true,
          pausedCount: result.pausedCount,
          ...result.status,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to batch pause selected jobs",
        });
      }
    },
  );

  // Admin: Batch resume selected in-process books into a brand-new batch run,
  // detaching them so prior batch runs can no longer manage them.
  app.post(
    "/api/import/in-process/batch-resume",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const targets = sanitizeInProcessTargets(req.body?.targets);
        if (targets.length === 0) {
          return res.status(400).json({ success: false, error: "Select at least one book to resume." });
        }
        const settings =
          req.body?.settings && typeof req.body.settings === "object"
            ? req.body.settings
            : undefined;
        const result = await headlessWorker.resumeSelectedIntoNewBatch({
          targets,
          startedByUid: req.authUser?.uid,
          settings,
        });
        invalidateOverviewCache();
        return res.json({
          success: true,
          newBatchId: result.newBatchId,
          detachedFromBatchIds: result.detachedFromBatchIds,
          ...result.status,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to resume selected books in a new batch",
        });
      }
    },
  );

  // Admin: Batch move selected in-process books to the Reimport tab under the 'Error' category
  app.post(
    "/api/import/in-process/batch-move-reimport",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const targets = sanitizeInProcessTargets(req.body?.targets);
        if (targets.length === 0) {
          return res.status(400).json({
            success: false,
            error: "Select at least one book to move to Reimport.",
          });
        }

        await headlessWorker.pauseSelectedItems(targets).catch(() => {});
        const detachRes = await headlessWorker.detachTargetsFromBatches(targets, {
          reason: "Moved to Reimport (Error category)",
        });

        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        const reimportInputs: ReimportQueueBulkEntryInput[] = [];

        for (const t of targets) {
          let resolvedNovelId = t.novelId || slugifyBookId(t.title);
          if (!SAFE_NOVEL_ID_RE.test(resolvedNovelId)) {
            resolvedNovelId = `book-${crypto.randomBytes(4).toString("hex")}`;
          }

          if (t.jobId && s3Client && bucket) {
            const plan = await loadScratchPlan(s3Client, bucket, t.jobId).catch(() => null);
            if (plan && plan.novelId && SAFE_NOVEL_ID_RE.test(plan.novelId)) {
              resolvedNovelId = plan.novelId;
            }
            if (!plan || plan.status !== "completed") {
              await deleteScratchFolder(s3Client, bucket, t.jobId).catch(() => {});
              recentCompletedJobs.delete(t.jobId);
            }
          }

          const errCategory =
            t.errorCategory || classifyImportErrorCategory(t.error, undefined);
          const reason =
            t.error ||
            (errCategory === "source_not_found"
              ? "Import error: no downloadable public-domain source found."
              : "Moved from In Process due to import error.");

          reimportInputs.push({
            novelId: resolvedNovelId,
            severity: "critical",
            category: "Error",
            reason,
            title: t.title,
            author: t.author,
            year: t.year,
            sourceUrl: t.sourceUrl,
            queueItemId: t.queueItemId,
            errorCategory: errCategory,
          });

          await markImportQueueMatchingBookReimportInNeon({
            queueItemId: t.queueItemId,
            title: t.title,
            author: t.author,
          }).catch(() => {});
        }

        const bulkRes = await bulkUpsertReimportQueueInS3(deps, reimportInputs, {
          preserveHigherSeverity: false,
        });
        invalidateOverviewCache();
        const status = await headlessWorker.getStatus();
        return res.json({
          success: true,
          movedCount: reimportInputs.length,
          detachedFromBatchIds: detachRes.detachedFromBatchIds,
          reimportResult: bulkRes,
          ...status,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to move selected books to Reimport",
        });
      }
    },
  );

  // Admin: Batch return selected in-process books back to the Queued tab
  app.post(
    "/api/import/in-process/batch-return-queued",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const targets = sanitizeInProcessTargets(req.body?.targets);
        if (targets.length === 0) {
          return res.status(400).json({
            success: false,
            error: "Select at least one book to return to Queued.",
          });
        }

        await headlessWorker.pauseSelectedItems(targets).catch(() => {});
        const detachRes = await headlessWorker.detachTargetsFromBatches(targets, {
          reason: "Returned to Queued",
        });

        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        let returnedCount = 0;

        for (const t of targets) {
          if (t.jobId && s3Client && bucket) {
            const plan = await loadScratchPlan(s3Client, bucket, t.jobId).catch(() => null);
            if (!plan || plan.status !== "completed") {
              await deleteScratchFolder(s3Client, bucket, t.jobId).catch(() => {});
              recentCompletedJobs.delete(t.jobId);
            }
          }

          const updatedRows = await markImportQueueMatchingBookQueuedInNeon({
            queueItemId: t.queueItemId,
            title: t.title,
            author: t.author,
          }).catch(() => 0);

          if (updatedRows === 0 && t.mode !== "reimport") {
            const now = Date.now();
            const newId = `iq_${now.toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
            await upsertImportQueueItemInNeon({
              id: newId,
              title: t.title,
              author: t.author,
              year: t.year,
              sourceUrl: t.sourceUrl,
              priority: "normal",
              status: "queued",
              createdByUid: req.authUser?.uid || "admin",
              createdAt: now,
              updatedAt: now,
            }).catch(() => {});
          }
          returnedCount += 1;
        }

        invalidateOverviewCache();
        const status = await headlessWorker.getStatus();
        return res.json({
          success: true,
          returnedCount,
          detachedFromBatchIds: detachRes.detachedFromBatchIds,
          ...status,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error: err?.message || "Failed to return selected books to Queued",
        });
      }
    },
  );

  // Admin: Archive any associated lingering records in Queue, In Process, Reimport,
  // or paused/failed/stopped jobs for already-imported books — while NEVER archiving
  // the active book from the library or removing it from the Imported (completed) list.
  app.post(
    "/api/import/imported/archive-associated",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const rawBooks: unknown[] = Array.isArray(req.body?.books) ? req.body.books : [];
        const books = rawBooks
          .map((entry: any) => {
            const title = String(entry?.title || "").trim().slice(0, 240);
            const author = String(entry?.author || "").trim().slice(0, 180);
            const rawNovelId = String(entry?.novelId || "").trim();
            const novelId =
              rawNovelId &&
              rawNovelId !== "hugo-and-nebula-masters" &&
              SAFE_NOVEL_ID_RE.test(rawNovelId)
                ? rawNovelId
                : undefined;
            const rawQueueItemId = String(entry?.queueItemId || "").trim();
            const queueItemId =
              rawQueueItemId &&
              !rawQueueItemId.startsWith("reimported_") &&
              !rawQueueItemId.startsWith("archived_lib_") &&
              !rawQueueItemId.startsWith("inproc_")
                ? rawQueueItemId.slice(0, 120)
                : undefined;
            const wikidataId = entry?.wikidataId
              ? String(entry.wikidataId).trim().slice(0, 40)
              : undefined;
            const openLibraryWorkId = entry?.openLibraryWorkId
              ? String(entry.openLibraryWorkId).trim().slice(0, 60)
              : undefined;
            if (!title && !novelId) return null;
            return {
              novelId,
              queueItemId,
              title: title || novelId || "",
              author: author || "Unknown Author",
              wikidataId,
              openLibraryWorkId,
            };
          })
          .filter((b): b is NonNullable<typeof b> => Boolean(b));

        if (books.length === 0) {
          return res.status(400).json({
            success: false,
            error: "Provide at least one imported book to clean up associated records.",
          });
        }

        const placeholderAuthors = new Set([
          "",
          "unknown",
          "unknown author",
          "anonymous",
          "public domain",
          "wikisource",
          "wikisource public domain",
          "project gutenberg",
          "internet archive",
          "standard ebooks",
        ]);
        const isPlaceholderAuthor = (raw?: string | null): boolean =>
          placeholderAuthors.has(
            String(raw || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " "),
          );

        const doesCandidateMatchAnyBook = (candidate: {
          novelId?: string | null;
          queueItemId?: string | null;
          title?: string | null;
          author?: string | null;
        }): boolean => {
          const candNovelId =
            candidate.novelId && candidate.novelId !== "hugo-and-nebula-masters"
              ? candidate.novelId.trim()
              : "";
          const candQueueId = String(candidate.queueItemId || "").trim();
          const candTitle = String(candidate.title || "").trim();
          const candAuthor = String(candidate.author || "").trim();
          const candTitleNorm = candTitle.toLowerCase().replace(/\s+/g, " ");
          const candAuthorNorm = candAuthor.toLowerCase().replace(/\s+/g, " ");
          const candCanon = candTitle ? canonicalizeBookTitle(candTitle, candAuthor).key : "";
          const candSurname = extractAuthorSurname(candAuthor);

          for (const book of books) {
            if (book.novelId && candNovelId && book.novelId === candNovelId) return true;
            if (book.queueItemId && candQueueId && book.queueItemId === candQueueId) return true;
            if (!candTitleNorm) continue;

            const bookTitleNorm = book.title.toLowerCase().replace(/\s+/g, " ");
            const bookAuthorNorm = book.author.toLowerCase().replace(/\s+/g, " ");
            const bookCanon = canonicalizeBookTitle(book.title, book.author).key;
            const bookSurname = extractAuthorSurname(book.author);

            const titleMatches =
              candTitleNorm === bookTitleNorm ||
              Boolean(candCanon && bookCanon && candCanon === bookCanon);
            if (!titleMatches) continue;

            if (
              candAuthorNorm === bookAuthorNorm ||
              isPlaceholderAuthor(candAuthor) ||
              isPlaceholderAuthor(book.author) ||
              (candSurname && bookSurname && candSurname === bookSurname)
            ) {
              return true;
            }
          }
          return false;
        };

        // 1. Queue (`import_queue_items`): archive duplicate/lingering non-imported rows
        // while keeping every book live in the library and in the Imported list.
        const queueResult = await archiveAssociatedQueueItemsForImportedBooksInNeon(books).catch(
          (err) => {
            console.warn(
              "[BookImportPipeline] archive-associated queue cleanup warning:",
              err?.message || err,
            );
            return { archivedQueueItems: 0, promotedQueueItems: 0 };
          },
        );

        // 2. In Process Queue (`headless_batch_state` + `headless_batch_history`):
        // detach lingering non-completed entries while skipping actively running jobs.
        const batchTargets: InProcessTargetInput[] = books.map((b) => ({
          novelId: b.novelId,
          queueItemId: b.queueItemId,
          title: b.title,
          author: b.author,
        }));
        const detachRes = await headlessWorker
          .detachTargetsFromBatches(batchTargets, {
            reason: "Archived associated record for already-imported book",
            skipAlreadyDetached: true,
            skipActivelyRunning: true,
          })
          .catch((err) => {
            console.warn(
              "[BookImportPipeline] archive-associated batch detach warning:",
              err?.message || err,
            );
            return { detachedFromBatchIds: [] as string[], detachedCount: 0, skippedRunningCount: 0 };
          });

        // 3. Reimport Queue (`reimport_queue_state`):
        // dismiss/remove any pending reimport entries while preserving `completedIds`.
        let archivedReimportEntries = 0;
        await withReimportQueueWriteLock(async () => {
          const state = await loadReimportQueueStateFromS3(deps, true);
          const completedMap = state.completedIds || {};
          const dismissedSet = new Set(state.dismissedIds);
          const seededSet = new Set(REIMPORT_CANDIDATE_SEEDS.map((s) => s.novelId));
          const novelIdSet = new Set(
            books.map((b) => b.novelId).filter((id): id is string => Boolean(id)),
          );

          let reimportChanged = false;
          const nextCustom = state.customItems.filter((item) => {
            const isPending = !completedMap[item.novelId] && !dismissedSet.has(item.novelId);
            const matches = doesCandidateMatchAnyBook({
              novelId: item.novelId,
              queueItemId: item.queueItemId,
              title: item.title,
              author: item.author,
            });
            if (!matches) return true;
            if (isPending) {
              archivedReimportEntries += 1;
            }
            if (seededSet.has(item.novelId)) {
              dismissedSet.add(item.novelId);
            }
            reimportChanged = true;
            return false;
          });

          for (const seed of REIMPORT_CANDIDATE_SEEDS) {
            if (dismissedSet.has(seed.novelId) || completedMap[seed.novelId]) continue;
            if (novelIdSet.has(seed.novelId)) {
              dismissedSet.add(seed.novelId);
              archivedReimportEntries += 1;
              reimportChanged = true;
            }
          }

          if (reimportChanged) {
            await saveReimportQueueStateToS3(deps, {
              ...state,
              customItems: nextCustom,
              dismissedIds: Array.from(dismissedSet),
            });
          }
        }).catch((err) => {
          console.warn(
            "[BookImportPipeline] archive-associated reimport cleanup warning:",
            err?.message || err,
          );
        });

        // 4. Paused / Failed / Stopped Jobs (`import_jobs`, S3 scratch, archived status records, error queue):
        // soft-invalidate/archive any non-completed, non-running jobs matching these books.
        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        let archivedJobs = 0;
        let skippedRunningJobs = detachRes.skippedRunningCount || 0;
        const handledJobIds = new Set<string>();
        const archiveReason = "Archived associated non-completed job for already-imported book";

        if (isImportNeonReady() || (s3Client && bucket)) {
          const [scratchPlans, archivedRecords] = await Promise.all([
            listScratchPlansFromS3(s3Client, bucket, 500, true).catch(() => []),
            listArchivedStatusRecordsFromS3(s3Client, bucket, 500, true).catch(() => []),
          ]);

          for (const plan of scratchPlans) {
            if (!plan || plan.status === "completed" || plan.invalidatedAt) continue;
            if (
              !doesCandidateMatchAnyBook({
                novelId: plan.novelId,
                queueItemId: plan.queueItemId,
                title: plan.title,
                author: plan.author,
              })
            ) {
              continue;
            }
            const isActivelyRunning =
              headlessWorker.isJobBackgroundRunning(plan.jobId) ||
              activeStepLocks.has(plan.jobId);
            if (isActivelyRunning) {
              skippedRunningJobs += 1;
              handledJobIds.add(plan.jobId);
              continue;
            }

            handledJobIds.add(plan.jobId);
            if (s3Client && bucket) {
              await invalidateScratchAndArchivedJob(s3Client, bucket, plan.jobId, {
                reason: archiveReason,
                existingPlan: plan,
              }).catch(() => {});
            } else if (isImportNeonReady()) {
              const invalidatedAt = Date.now();
              const updatedPlan: ScratchPlanState = {
                ...JSON.parse(JSON.stringify(plan)),
                invalidatedAt,
                invalidatedReason: archiveReason,
              };
              const updatedStatus = buildJobStatusRecord(updatedPlan, true);
              await saveImportJobInNeon({
                jobId: updatedPlan.jobId,
                novelId: updatedPlan.novelId,
                title: updatedPlan.title,
                author: updatedPlan.author,
                status: updatedPlan.status,
                stage: updatedPlan.stage,
                isReimport: Boolean(updatedPlan.isReimport),
                progressPercent: updatedPlan.progressPercent,
                completedChapters: updatedPlan.completedChapterIndices?.length || 0,
                totalChapters: updatedPlan.totalChapters || 0,
                actualCostUsd: updatedPlan.actualCostUsd || 0,
                hasScratchCheckpoint: true,
                invalidatedAt,
                startedAt: updatedPlan.startedAt,
                updatedAt: updatedPlan.updatedAt,
                planJson: updatedPlan,
                statusJson: updatedStatus,
              }).catch(() => {});
              removeScratchPlanFromCache(plan.jobId, true);
            }
            await resolveJobErrorsInS3(s3Client, bucket, plan.jobId).catch(() => {});
            archivedJobs += 1;
          }

          for (const rec of archivedRecords) {
            if (!rec || rec.status === "completed" || rec.invalidatedAt) continue;
            if (handledJobIds.has(rec.jobId)) continue;
            if (
              !doesCandidateMatchAnyBook({
                novelId: rec.novelId,
                title: rec.title,
                author: rec.author,
              })
            ) {
              continue;
            }
            const isActivelyRunning =
              headlessWorker.isJobBackgroundRunning(rec.jobId) ||
              activeStepLocks.has(rec.jobId);
            if (isActivelyRunning) {
              skippedRunningJobs += 1;
              continue;
            }

            handledJobIds.add(rec.jobId);
            if (s3Client && bucket) {
              await invalidateArchivedStatusOnly(s3Client, bucket, rec.jobId, {
                reason: archiveReason,
                existingArchive: rec,
              }).catch(() => {});
            } else if (isImportNeonReady()) {
              const invalidatedAt = Date.now();
              const updatedArchive: ImportJobStatusRecord = {
                ...JSON.parse(JSON.stringify(rec)),
                invalidatedAt,
                invalidatedReason: archiveReason,
              };
              await saveImportJobInNeon({
                jobId: updatedArchive.jobId,
                novelId: updatedArchive.novelId,
                title: updatedArchive.title,
                author: updatedArchive.author,
                status: updatedArchive.status,
                stage: updatedArchive.stage,
                isReimport: Boolean(updatedArchive.isReimport),
                progressPercent: updatedArchive.progressPercent,
                completedChapters: Array.isArray(updatedArchive.completedChapterIndices)
                  ? updatedArchive.completedChapterIndices.length
                  : 0,
                totalChapters: updatedArchive.totalChapters || 0,
                actualCostUsd: updatedArchive.actualCostUsd || 0,
                hasScratchCheckpoint: Boolean(updatedArchive.hasScratchCheckpoint),
                invalidatedAt,
                startedAt: updatedArchive.startedAt,
                updatedAt: updatedArchive.updatedAt,
                statusJson: updatedArchive,
              }).catch(() => {});
              upsertArchivedStatusInCache(updatedArchive);
            }
            await resolveJobErrorsInS3(s3Client, bucket, rec.jobId).catch(() => {});
            archivedJobs += 1;
          }
        }

        invalidateOverviewCache();

        const archivedQueueCount =
          queueResult.archivedQueueItems + queueResult.promotedQueueItems;
        const archivedInProcessEntries = detachRes.detachedCount || 0;
        const totalArchived =
          archivedQueueCount +
          archivedInProcessEntries +
          archivedReimportEntries +
          archivedJobs;

        return res.json({
          success: true,
          archivedQueueItems: queueResult.archivedQueueItems,
          promotedQueueItems: queueResult.promotedQueueItems,
          archivedInProcessEntries,
          archivedReimportEntries,
          archivedJobs,
          skippedRunningJobs,
          totalArchived,
        });
      } catch (err: any) {
        const statusCode = typeof err?.status === "number" ? err.status : 500;
        return res.status(statusCode).json({
          success: false,
          error:
            err?.message ||
            "Failed to archive associated queue and job records for imported books",
        });
      }
    },
  );

  const sendOverviewResponse = (
    req: Request,
    res: Response,
    serialized: SerializedOverviewResponse,
  ) => {
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const wantsGzip = /\bgzip\b/i.test(acceptEncoding);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Vary", "Accept-Encoding");
    if (wantsGzip) {
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Length", String(serialized.gzBuf.length));
      return res.status(200).send(serialized.gzBuf);
    }
    res.setHeader("Content-Length", String(serialized.jsonBuf.length));
    return res.status(200).send(serialized.jsonBuf);
  };

  // Admin: Unified Job Status & Complete History (merges active/paused/completed batch runs + individual S3 jobs + catalog history)
  app.get(
    "/api/import/overview",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const forceRefresh = req.query.refresh === "1";
        if (!forceRefresh && overviewResponseCache && overviewResponseCache.expiresAt > Date.now()) {
          return sendOverviewResponse(req, res, overviewResponseCache.serialized);
        }
        if (!forceRefresh && overviewInFlight) {
          const sharedSerialized = await overviewInFlight;
          return sendOverviewResponse(req, res, sharedSerialized);
        }

        const buildOverviewPayload = async (): Promise<SerializedOverviewResponse> => {
        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();

        const [headlessBatch, batchHistory, scratchPlans, archivedRecords, manifest] =
          await Promise.all([
            headlessWorker.getStatus(),
            headlessWorker.getBatchHistory(forceRefresh).catch((err) => {
              console.warn("[BookImportPipeline] overview getBatchHistory warning:", err?.message || err);
              return [];
            }),
            isImportNeonReady() || (s3Client && bucket)
              ? listScratchPlansFromS3(s3Client, bucket, 500, forceRefresh).catch((err) => {
                  console.warn("[BookImportPipeline] overview listScratchPlans warning:", err?.message || err);
                  return [];
                })
              : Promise.resolve([]),
            isImportNeonReady() || (s3Client && bucket)
              ? listArchivedStatusRecordsFromS3(s3Client, bucket, 300, forceRefresh).catch((err) => {
                  console.warn("[BookImportPipeline] overview listArchivedStatus warning:", err?.message || err);
                  return [];
                })
              : Promise.resolve([]),
            loadCatalogManifestFromS3(deps, false).catch(() => null),
          ]);

        type UnifiedStatus =
          | "running"
          | "queued"
          | "paused"
          | "awaiting_review"
          | "completed"
          | "failed"
          | "cancelled"
          | "skipped";

        interface UnifiedJobEntry {
          id: string;
          jobId?: string;
          novelId?: string;
          title: string;
          author: string;
          origin: "batch" | "individual";
          mode: "import" | "reimport";
          batchId?: string;
          batchItemId?: string;
          status: UnifiedStatus;
          stage: string;
          stageLabel: string;
          progressPercent: number;
          completedChapters: number;
          totalChapters: number;
          actualCostUsd: number;
          startedAt: number;
          updatedAt: number;
          finishedAt: number | null;
          hasScratchCheckpoint: boolean;
          backgroundRunning: boolean;
          sourceUrl?: string;
          error: string | null;
          errorCount: number;
          logs: string[];
          isCurrentBatch?: boolean;
          fromCatalogManifest?: boolean;
        }

        const activeSingleSet = new Set(headlessBatch.activeSingleJobIds || []);
        const scratchJobIds = new Set(scratchPlans.map((p) => p.jobId));
        const currentBatchItems = Array.isArray(headlessBatch.state?.items)
          ? headlessBatch.state.items.filter((it) => it && it.item && typeof it.item.id === "string")
          : [];

        // Build lookup from jobId -> batch metadata across current batch & archived batch history
        const jobBatchMeta = new Map<
          string,
          {
            batchId: string;
            batchItemId: string;
            batchOrderIndex: number;
            batchStartedAt: number;
            isCurrentBatch: boolean;
            mode: "import" | "reimport";
          }
        >();
        for (const histBatch of batchHistory) {
          if (!histBatch || !Array.isArray(histBatch.items)) continue;
          histBatch.items.forEach((it, idx) => {
            if (it && it.jobId && !jobBatchMeta.has(it.jobId)) {
              jobBatchMeta.set(it.jobId, {
                batchId: histBatch.batchId,
                batchItemId: it.itemId,
                batchOrderIndex: idx,
                batchStartedAt: histBatch.startedAt || 0,
                isCurrentBatch: histBatch.batchId === headlessBatch.state.batchId,
                mode: it.mode || histBatch.mode || "import",
              });
            }
          });
        }
        if (headlessBatch.state.batchId) {
          currentBatchItems.forEach((it, idx) => {
            if (it.jobId) {
              jobBatchMeta.set(it.jobId, {
                batchId: headlessBatch.state.batchId!,
                batchItemId: it.item.id,
                batchOrderIndex: idx,
                batchStartedAt: headlessBatch.state.startedAt || 0,
                isCurrentBatch: true,
                mode: it.item.mode || headlessBatch.state.mode || "import",
              });
            }
          });
        }

        const RECENT_LIVE_S3_ACTIVITY_MS = 90_000;
        const normalizeJobStatus = (
          rawStatus: string,
          jobId: string | undefined,
          hasScratch: boolean,
          updatedAt?: number,
        ): UnifiedStatus => {
          const isSingleBg = Boolean(jobId && activeSingleSet.has(jobId));
          const isBatchActiveJob = Boolean(
            jobId &&
              headlessBatch.activeLoopRunning &&
              currentBatchItems.some(
                (i) => i.jobId === jobId && (i.status === "running" || i.status === "resolving"),
              ),
          );
          const isRecentlyActiveInS3 = Boolean(
            hasScratch &&
              typeof updatedAt === "number" &&
              updatedAt > 0 &&
              Date.now() - updatedAt < RECENT_LIVE_S3_ACTIVITY_MS,
          );
          if (rawStatus === "completed") return "completed";
          if (rawStatus === "awaiting_review") return "awaiting_review";
          if (rawStatus === "failed") return "failed";
          if (rawStatus === "skipped") return "skipped";
          if (rawStatus === "cancelled") return hasScratch ? "paused" : "cancelled";
          if (rawStatus === "running" || rawStatus === "resolving") {
            if (isSingleBg || isBatchActiveJob || isRecentlyActiveInS3) return "running";
            return hasScratch ? "paused" : "failed";
          }
          if (rawStatus === "queued" || rawStatus === "pending") {
            return isSingleBg || isBatchActiveJob ? "running" : hasScratch ? "paused" : "queued";
          }
          if (rawStatus === "paused") return "paused";
          return "paused";
        };

        const byId = new Map<string, UnifiedJobEntry>();
        const sortMetaById = new Map<
          string,
          { batchOrderIndex?: number; batchStartedAt?: number; stableKey: string }
        >();

        // 1. Archived status records (complete historical S3 record for every import job)
        for (const rec of archivedRecords) {
          const bMeta = jobBatchMeta.get(rec.jobId);
          const hasScratch = scratchJobIds.has(rec.jobId);
          const bgRunning =
            activeSingleSet.has(rec.jobId) ||
            Boolean(
              headlessBatch.activeLoopRunning &&
                headlessBatch.state.items.some(
                  (i) => i.jobId === rec.jobId && (i.status === "running" || i.status === "resolving"),
                ),
            );
          const openErrors = Array.isArray(rec.errors)
            ? rec.errors.filter((e) => e && e.status === "open" && e.severity === "error")
            : [];
          byId.set(rec.jobId, {
            id: rec.jobId,
            jobId: rec.jobId,
            novelId: rec.novelId,
            title: rec.title || "Untitled",
            author: rec.author || "Unknown Author",
            origin: bMeta ? "batch" : "individual",
            mode: bMeta?.mode || (rec.isReimport ? "reimport" : "import"),
            ...(bMeta ? { batchId: bMeta.batchId, batchItemId: bMeta.batchItemId, isCurrentBatch: bMeta.isCurrentBatch } : {}),
            status: normalizeJobStatus(rec.status, rec.jobId, hasScratch, rec.updatedAt),
            stage: rec.stage || "metadata",
            stageLabel: rec.stageLabel || rec.stage || "Processing",
            progressPercent: Number(rec.progressPercent || 0),
            completedChapters: Array.isArray(rec.completedChapterIndices)
              ? rec.completedChapterIndices.length
              : 0,
            totalChapters: Number(rec.totalChapters || 0),
            actualCostUsd: Number(rec.actualCostUsd || 0),
            startedAt: rec.startedAt || rec.updatedAt || Date.now(),
            updatedAt: rec.updatedAt || rec.startedAt || Date.now(),
            finishedAt: rec.finishedAt ?? null,
            hasScratchCheckpoint: hasScratch,
            backgroundRunning: bgRunning,
            ...(rec.sourceUrl ? { sourceUrl: rec.sourceUrl } : {}),
            error: rec.error || null,
            errorCount: openErrors.length,
            logs: Array.isArray(rec.logs) ? rec.logs.slice(-50) : [],
          });
          sortMetaById.set(rec.jobId, {
            batchOrderIndex: bMeta?.batchOrderIndex,
            batchStartedAt: bMeta?.batchStartedAt,
            stableKey: bMeta ? `batch:${bMeta.batchId}:${bMeta.batchItemId}` : rec.jobId,
          });
        }

        // 2. Live S3 scratch plans (authoritative for in-progress / paused / awaiting_review jobs)
        for (const plan of scratchPlans) {
          const bMeta = jobBatchMeta.get(plan.jobId);
          const isLiveRecentPlan = Boolean(
            plan.status === "running" &&
              typeof plan.updatedAt === "number" &&
              Date.now() - plan.updatedAt < RECENT_LIVE_S3_ACTIVITY_MS,
          );
          const bgRunning =
            activeSingleSet.has(plan.jobId) ||
            isLiveRecentPlan ||
            Boolean(
              headlessBatch.activeLoopRunning &&
                currentBatchItems.some(
                  (i) => i.jobId === plan.jobId && (i.status === "running" || i.status === "resolving"),
                ),
            );
          const openErrors = Array.isArray(plan.errors)
            ? plan.errors.filter((e) => e && e.status === "open" && e.severity === "error")
            : [];
          byId.set(plan.jobId, {
            id: plan.jobId,
            jobId: plan.jobId,
            novelId: plan.novelId,
            title: plan.title,
            author: plan.author,
            origin: bMeta ? "batch" : "individual",
            mode: bMeta?.mode || (plan.isReimport ? "reimport" : "import"),
            ...(bMeta ? { batchId: bMeta.batchId, batchItemId: bMeta.batchItemId, isCurrentBatch: bMeta.isCurrentBatch } : {}),
            status: normalizeJobStatus(plan.status, plan.jobId, true, plan.updatedAt),
            stage: plan.stage || "metadata",
            stageLabel: plan.stageLabel || plan.stage || "Processing",
            progressPercent: Number(plan.progressPercent || 0),
            completedChapters: Array.isArray(plan.completedChapterIndices)
              ? plan.completedChapterIndices.length
              : 0,
            totalChapters: Number(plan.totalChapters || 0),
            actualCostUsd: Number(plan.actualCostUsd || 0),
            startedAt: plan.startedAt || plan.updatedAt || Date.now(),
            updatedAt: plan.updatedAt || plan.startedAt || Date.now(),
            finishedAt: plan.finishedAt ?? null,
            hasScratchCheckpoint: true,
            backgroundRunning: bgRunning,
            ...(plan.sourceUrl ? { sourceUrl: plan.sourceUrl } : {}),
            error: plan.error || null,
            errorCount: openErrors.length,
            logs: Array.isArray(plan.logs) ? plan.logs.slice(-50) : [],
          });
          sortMetaById.set(plan.jobId, {
            batchOrderIndex: bMeta?.batchOrderIndex,
            batchStartedAt: bMeta?.batchStartedAt,
            stableKey: bMeta ? `batch:${bMeta.batchId}:${bMeta.batchItemId}` : plan.jobId,
          });
        }

        // 3. Recent in-memory completed jobs
        for (const [id, snap] of recentCompletedJobs.entries()) {
          if (byId.has(id)) continue;
          const bMeta = jobBatchMeta.get(id);
          byId.set(id, {
            id,
            jobId: id,
            novelId: snap.novelId,
            title: snap.title,
            author: snap.author,
            origin: bMeta ? "batch" : "individual",
            mode: bMeta?.mode || (snap.isReimport ? "reimport" : "import"),
            ...(bMeta ? { batchId: bMeta.batchId, batchItemId: bMeta.batchItemId, isCurrentBatch: bMeta.isCurrentBatch } : {}),
            status: "completed",
            stage: "completed",
            stageLabel: snap.stageLabel || "Published to S3",
            progressPercent: 100,
            completedChapters: snap.completedChapters || snap.totalChapters || 0,
            totalChapters: snap.totalChapters || 0,
            actualCostUsd: Number(snap.actualCostUsd || 0),
            startedAt: snap.startedAt,
            updatedAt: snap.updatedAt,
            finishedAt: snap.finishedAt,
            hasScratchCheckpoint: scratchJobIds.has(id),
            backgroundRunning: false,
            error: null,
            errorCount: 0,
            logs: Array.isArray(snap.logs) ? snap.logs.slice(-50) : [],
          });
          sortMetaById.set(id, {
            batchOrderIndex: bMeta?.batchOrderIndex,
            batchStartedAt: bMeta?.batchStartedAt,
            stableKey: bMeta ? `batch:${bMeta.batchId}:${bMeta.batchItemId}` : id,
          });
        }

        // 4. Current headless batch items (overlaps jobId or adds queued/resolving/failed/skipped items without jobId)
        if (headlessBatch.state.batchId) {
          currentBatchItems.forEach((entry, idx) => {
            const key = entry.jobId || `batch:${headlessBatch.state.batchId}:${entry.item.id}`;
            const existing = byId.get(key);
            const isItemActive =
              headlessBatch.activeLoopRunning &&
              (entry.status === "running" || entry.status === "resolving");
            const isExistingLiveRunning = Boolean(
              existing && existing.status === "running" && existing.backgroundRunning,
            );
            const mappedStatus: UnifiedStatus =
              entry.status === "completed" ||
              entry.status === "awaiting_review" ||
              entry.status === "failed" ||
              entry.status === "skipped"
                ? entry.status
                : isItemActive || isExistingLiveRunning
                  ? "running"
                  : entry.status === "resolving" || entry.status === "running"
                    ? "paused"
                    : entry.status === "pending"
                      ? "queued"
                      : entry.status;
            const preferExistingProgress = Boolean(
              existing && (existing.updatedAt || 0) > (entry.updatedAt || 0),
            );

            byId.set(key, {
              id: key,
              ...(entry.jobId ? { jobId: entry.jobId } : {}),
              novelId: entry.publishedNovelId || existing?.novelId || entry.item.novelId,
              title: entry.item.title,
              author: entry.item.author,
              origin: "batch",
              mode: entry.item.mode || headlessBatch.state.mode || "import",
              batchId: headlessBatch.state.batchId,
              batchItemId: entry.item.id,
              isCurrentBatch: true,
              status: mappedStatus,
              stage:
                (preferExistingProgress ? existing?.stage : entry.stage) ||
                entry.stage ||
                existing?.stage ||
                mappedStatus,
              stageLabel:
                (preferExistingProgress && existing?.stageLabel
                  ? existing.stageLabel
                  : entry.statusMessage || entry.stageLabel || existing?.stageLabel) ||
                mappedStatus,
              progressPercent: Math.max(
                Number(entry.progressPercent || 0),
                existing?.progressPercent || 0,
              ),
              completedChapters: Math.max(
                Number(entry.completedChapters ?? 0),
                Number(existing?.completedChapters ?? 0),
              ),
              totalChapters: entry.totalChapters ?? existing?.totalChapters ?? 0,
              actualCostUsd: Math.max(
                Number(entry.actualCostUsd || 0),
                existing?.actualCostUsd || 0,
              ),
              startedAt: existing?.startedAt || headlessBatch.state.startedAt || entry.updatedAt,
              updatedAt: Math.max(entry.updatedAt || 0, existing?.updatedAt || 0),
              finishedAt:
                mappedStatus === "completed" || mappedStatus === "failed" || mappedStatus === "skipped"
                  ? existing?.finishedAt || entry.updatedAt
                  : null,
              hasScratchCheckpoint: Boolean(
                entry.hasScratchCheckpoint || (entry.jobId && scratchJobIds.has(entry.jobId)),
              ),
              backgroundRunning: isItemActive || isExistingLiveRunning,
              ...(entry.item.sourceUrl || existing?.sourceUrl
                ? { sourceUrl: entry.item.sourceUrl || existing?.sourceUrl }
                : {}),
              error: entry.error || existing?.error || null,
              errorCount: existing?.errorCount || (entry.error ? 1 : 0),
              logs:
                entry.logs && entry.logs.length > 0
                  ? entry.logs.slice(-50)
                  : existing?.logs || [],
            });
            sortMetaById.set(key, {
              batchOrderIndex: idx,
              batchStartedAt: headlessBatch.state.startedAt || 0,
              stableKey: `batch:${headlessBatch.state.batchId}:${entry.item.id}`,
            });
          });
        }

        // 5. Historical batch items that failed/skipped before creating an S3 jobId
        for (const histBatch of batchHistory) {
          if (histBatch.batchId === headlessBatch.state.batchId) continue;
          (histBatch.items || []).forEach((it, idx) => {
            if (it.jobId && byId.has(it.jobId)) return;
            const key = it.jobId || `batch:${histBatch.batchId}:${it.itemId}`;
            if (byId.has(key)) return;
            const hasScratch = Boolean(it.jobId && scratchJobIds.has(it.jobId));
            const mappedStatus: UnifiedStatus =
              it.status === "pending"
                ? "cancelled"
                : it.status === "resolving" || it.status === "running"
                  ? hasScratch
                    ? "paused"
                    : "cancelled"
                  : it.status;
            byId.set(key, {
              id: key,
              ...(it.jobId ? { jobId: it.jobId } : {}),
              ...(it.publishedNovelId || it.novelId
                ? { novelId: it.publishedNovelId || it.novelId }
                : {}),
              title: it.title,
              author: it.author,
              origin: "batch",
              mode: it.mode || histBatch.mode || "import",
              batchId: histBatch.batchId,
              batchItemId: it.itemId,
              isCurrentBatch: false,
              status: mappedStatus,
              stage: mappedStatus,
              stageLabel: it.statusMessage || mappedStatus,
              progressPercent: Number(it.progressPercent || 0),
              completedChapters: it.completedChapters ?? 0,
              totalChapters: it.totalChapters ?? 0,
              actualCostUsd: Number(it.actualCostUsd || 0),
              startedAt: histBatch.startedAt || it.updatedAt,
              updatedAt: it.updatedAt || histBatch.updatedAt,
              finishedAt: histBatch.finishedAt || it.updatedAt,
              hasScratchCheckpoint: hasScratch,
              backgroundRunning: false,
              error: it.error || null,
              errorCount: it.error ? 1 : 0,
              logs: [],
            });
            sortMetaById.set(key, {
              batchOrderIndex: idx,
              batchStartedAt: histBatch.startedAt || 0,
              stableKey: `batch:${histBatch.batchId}:${it.itemId}`,
            });
          });
        }

        // 6. Backfill older cloud-imported books from catalog/manifest.json if no job archive exists for that novelId
        const coveredCompletedNovelIds = new Set<string>();
        for (const j of byId.values()) {
          if (j.status === "completed" && j.novelId) {
            coveredCompletedNovelIds.add(j.novelId);
          }
        }
        for (const rec of manifest?.payload?.records || []) {
          if (!rec?.id || coveredCompletedNovelIds.has(rec.id)) continue;
          const ts = Date.parse(rec.updatedAt || rec.createdAt || "") || 0;
          byId.set(`catalog:${rec.id}`, {
            id: `catalog:${rec.id}`,
            novelId: rec.id,
            title: rec.metadata?.title || rec.id,
            author: rec.metadata?.author || "Unknown Author",
            origin: "individual",
            mode: "import",
            status: "completed",
            stage: "completed",
            stageLabel: "Published in cloud catalog",
            progressPercent: 100,
            completedChapters: rec.chapterCount || 0,
            totalChapters: rec.chapterCount || 0,
            actualCostUsd: 0,
            startedAt: Date.parse(rec.createdAt || "") || ts,
            updatedAt: ts,
            finishedAt: ts || null,
            hasScratchCheckpoint: false,
            backgroundRunning: false,
            error: null,
            errorCount: 0,
            logs: [],
            fromCatalogManifest: true,
          });
          sortMetaById.set(`catalog:${rec.id}`, {
            stableKey: `catalog:${rec.id}`,
          });
        }

        // Automatically prune any duplicate non-completed S3 scratch jobs in the background
        if (s3Client && bucket && scratchPlans.length > 1) {
          const nonCompletedPlans = scratchPlans.filter((p) => p.status !== "completed");
          const scratchGroups = groupBySameBook(nonCompletedPlans, (p) => ({
            jobId: p.jobId,
            novelId: p.novelId,
            title: p.title,
            author: p.author,
          }));
          if (scratchGroups.some((g) => g.length > 1)) {
            const activeIds = new Set<string>(activeSingleSet);
            if (headlessBatch.activeLoopRunning) {
              for (const item of headlessBatch.state.items || []) {
                if (item.jobId && (item.status === "running" || item.status === "resolving")) {
                  activeIds.add(item.jobId);
                }
              }
            }
            void deduplicateScratchPlansInS3(s3Client, bucket, { activeJobIds: activeIds });
          }
        }

        // Deduplicate strictly to 1 canonical job row per book across all sources
        const groupedUnified = groupBySameBook(Array.from(byId.values()), (j) => ({
          jobId: j.jobId,
          novelId: j.novelId,
          title: j.title,
          author: j.author,
        }));
        const dedupedUnified: UnifiedJobEntry[] = groupedUnified.map((group) => {
          if (group.length === 1) return group[0];
          const hasCurrentBatchCompleted = group.some(
            (j) => j.isCurrentBatch && j.status === "completed",
          );
          const latestCompletedTs = group
            .filter((j) => j.status === "completed")
            .reduce((max, j) => Math.max(max, j.finishedAt || j.updatedAt || j.startedAt || 0), 0);
          const hasCompleted =
            hasCurrentBatchCompleted ||
            latestCompletedTs > 0 ||
            group.some((j) => j.status === "completed");

          const isSupersedingActiveWork = (j: UnifiedJobEntry): boolean => {
            if (j.status === "running") {
              if (j.backgroundRunning || j.isCurrentBatch) return true;
              return !hasCompleted || (j.updatedAt || j.startedAt || 0) > latestCompletedTs;
            }
            if (
              j.status === "awaiting_review" ||
              j.status === "paused" ||
              j.status === "queued"
            ) {
              if (!hasCompleted) return true;
              // Never let stale historical or pre-completion scratch entries hide a current-batch completion
              if (hasCurrentBatchCompleted) {
                return (
                  j.mode === "reimport" &&
                  j.hasScratchCheckpoint &&
                  (j.startedAt || j.updatedAt || 0) > latestCompletedTs
                );
              }
              if (j.isCurrentBatch) return true;
              if (!j.hasScratchCheckpoint) return false;
              return j.mode === "reimport" || (j.startedAt || 0) > latestCompletedTs;
            }
            return false;
          };

          const unifiedTier = (j: UnifiedJobEntry): number => {
            if (j.status === "running" && isSupersedingActiveWork(j)) return 0;
            if (j.status === "awaiting_review" && isSupersedingActiveWork(j)) return 1;
            if ((j.status === "paused" || j.status === "queued") && isSupersedingActiveWork(j)) {
              return 2;
            }
            if (
              j.status === "failed" &&
              !hasCurrentBatchCompleted &&
              (j.isCurrentBatch || j.hasScratchCheckpoint) &&
              (j.updatedAt || 0) > latestCompletedTs
            ) {
              return 3;
            }
            if (j.status === "completed") return 4;
            if (j.status === "failed") return 5;
            return 6;
          };
          group.sort((a, b) => {
            const td = unifiedTier(a) - unifiedTier(b);
            if (td !== 0) return td;
            const aBatch = a.isCurrentBatch ? 1 : 0;
            const bBatch = b.isCurrentBatch ? 1 : 0;
            if (bBatch !== aBatch) return bBatch - aBatch;
            const aReal = a.fromCatalogManifest ? 0 : 1;
            const bReal = b.fromCatalogManifest ? 0 : 1;
            if (bReal !== aReal) return bReal - aReal;
            const aScratch = a.hasScratchCheckpoint ? 1 : 0;
            const bScratch = b.hasScratchCheckpoint ? 1 : 0;
            if (bScratch !== aScratch) return bScratch - aScratch;
            if (b.completedChapters !== a.completedChapters) {
              return b.completedChapters - a.completedChapters;
            }
            if (b.progressPercent !== a.progressPercent) {
              return b.progressPercent - a.progressPercent;
            }
            return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0);
          });
          return group[0];
        });

        // Sort strictly by status group first, then by immutable queue/start/finish order
        // (never by updatedAt) so a job never changes order unless its status changes.
        const statusRank: Record<UnifiedStatus, number> = {
          running: 0,
          awaiting_review: 1,
          paused: 2,
          queued: 3,
          failed: 4,
          completed: 5,
          cancelled: 6,
          skipped: 7,
        };

        const jobs = dedupedUnified.sort((a, b) => {
          const aActiveGroup = statusRank[a.status] <= 3 ? statusRank[a.status] : 10;
          const bActiveGroup = statusRank[b.status] <= 3 ? statusRank[b.status] : 10;
          if (aActiveGroup !== bActiveGroup) return aActiveGroup - bActiveGroup;

          const aMeta = sortMetaById.get(a.id);
          const bMeta = sortMetaById.get(b.id);

          // Terminal/historical jobs (completed, failed, cancelled, skipped):
          // order by immutable finishedAt (falling back to startedAt), never updatedAt.
          if (aActiveGroup === 10) {
            const aDoneTs = a.finishedAt || a.startedAt || 0;
            const bDoneTs = b.finishedAt || b.startedAt || 0;
            if (bDoneTs !== aDoneTs) return bDoneTs - aDoneTs;
            if (
              a.batchId &&
              a.batchId === b.batchId &&
              aMeta?.batchOrderIndex != null &&
              bMeta?.batchOrderIndex != null &&
              aMeta.batchOrderIndex !== bMeta.batchOrderIndex
            ) {
              return aMeta.batchOrderIndex - bMeta.batchOrderIndex;
            }
            return (aMeta?.stableKey || a.id).localeCompare(bMeta?.stableKey || b.id);
          }

          // Active / pending jobs (running, awaiting_review, paused, queued):
          // preserve exact batch queue order for items in the same batch.
          if (
            a.batchId &&
            a.batchId === b.batchId &&
            aMeta?.batchOrderIndex != null &&
            bMeta?.batchOrderIndex != null &&
            aMeta.batchOrderIndex !== bMeta.batchOrderIndex
          ) {
            return aMeta.batchOrderIndex - bMeta.batchOrderIndex;
          }

          // Across different batches or individual jobs, sort by immutable anchor start time
          // (batchStartedAt for batch items so resolving -> running with jobId never shifts order).
          const aAnchorTs = aMeta?.batchStartedAt || a.startedAt || 0;
          const bAnchorTs = bMeta?.batchStartedAt || b.startedAt || 0;
          if (bAnchorTs !== aAnchorTs) return bAnchorTs - aAnchorTs;

          if (
            aMeta?.batchOrderIndex != null &&
            bMeta?.batchOrderIndex != null &&
            aMeta.batchOrderIndex !== bMeta.batchOrderIndex
          ) {
            return aMeta.batchOrderIndex - bMeta.batchOrderIndex;
          }
          return (aMeta?.stableKey || a.id).localeCompare(bMeta?.stableKey || b.id);
        });

        const summary = {
          total: jobs.length,
          running: jobs.filter((j) => j.status === "running").length,
          paused: jobs.filter((j) => j.status === "paused" || j.status === "queued").length,
          awaitingReview: jobs.filter((j) => j.status === "awaiting_review").length,
          completed: jobs.filter((j) => j.status === "completed").length,
          failed: jobs.filter((j) => j.status === "failed").length,
          cancelled: jobs.filter((j) => j.status === "cancelled").length,
          skipped: jobs.filter((j) => j.status === "skipped").length,
          cancelledOrSkipped: jobs.filter(
            (j) => j.status === "cancelled" || j.status === "skipped",
          ).length,
          batchJobs: jobs.filter((j) => j.origin === "batch").length,
          individualJobs: jobs.filter((j) => j.origin === "individual").length,
          totalCostUsd: Number(
            jobs.reduce((sum, j) => sum + Number(j.actualCostUsd || 0), 0).toFixed(4),
          ),
        };

        const compactText = (value: string | null | undefined, maxChars: number): string | null => {
          if (typeof value !== "string") return value ?? null;
          return value.length > maxChars ? `${value.slice(0, maxChars - 3)}...` : value;
        };

        const compactLogLines = (raw: unknown, maxLines: number, maxChars: number): string[] => {
          if (!Array.isArray(raw) || raw.length === 0) return [];
          return raw.slice(-maxLines).map((line) => {
            const str = typeof line === "string" ? line : String(line ?? "");
            return str.length > maxChars ? `${str.slice(0, maxChars - 3)}...` : str;
          });
        };

        const compactJobs = jobs.map((job) => {
          const isTerminal =
            job.status === "completed" || job.status === "cancelled" || job.status === "skipped";
          return {
            ...job,
            error: compactText(job.error, 600),
            logs: compactLogLines(job.logs, isTerminal ? 10 : 20, isTerminal ? 260 : 320),
          };
        });

        // Strip duplicate per-item logs (already present on `jobs`) and already-synced catalog records
        // without mutating headlessWorker's in-memory state.
        const compactHeadlessBatch = {
          ...headlessBatch,
          state: {
            ...headlessBatch.state,
            items: currentBatchItems.map((entry) => {
              const { publishedCatalogRecord, ...rest } = entry;
              return {
                ...rest,
                logs: [],
                ...(entry.statusMessage
                  ? { statusMessage: compactText(entry.statusMessage, 400) || undefined }
                  : {}),
                ...(entry.error ? { error: compactText(entry.error, 500) || undefined } : {}),
                ...(!entry.firestoreSynced && publishedCatalogRecord
                  ? { publishedCatalogRecord }
                  : {}),
              };
            }),
          },
        };

        const compactBatchHistory = batchHistory.slice(0, 20).map((batch) => ({
          ...batch,
          items: Array.isArray(batch.items)
            ? batch.items.map((it) => ({
                ...it,
                ...(it.statusMessage
                  ? { statusMessage: compactText(it.statusMessage, 300) || undefined }
                  : {}),
                ...(it.error ? { error: compactText(it.error, 400) || undefined } : {}),
              }))
            : [],
        }));

        const payload = {
          success: true,
          generatedAt: Date.now(),
          headlessBatch: compactHeadlessBatch,
          batchHistory: compactBatchHistory,
          jobs: compactJobs,
          summary,
        };
        const jsonBuf = Buffer.from(JSON.stringify(payload), "utf8");
        const gzBuf = zlib.gzipSync(jsonBuf, { level: 6 });
        const serialized: SerializedOverviewResponse = {
          jsonBuf,
          gzBuf,
          rawBytes: jsonBuf.length,
        };
        if (jsonBuf.length > 512 * 1024) {
          console.log(
            `[BookImportPipeline] GET /api/import/overview payload: ${Math.round(jsonBuf.length / 1024)} KB raw -> ${Math.round(gzBuf.length / 1024)} KB gzip (${compactJobs.length} jobs, ${compactHeadlessBatch.state.items.length} batch items, ${compactBatchHistory.length} history runs)`,
          );
        }
        overviewResponseCache = {
          expiresAt: Date.now() + 2000,
          serialized,
        };
        return serialized;
        };

        if (forceRefresh) {
          const fresh = await buildOverviewPayload();
          return sendOverviewResponse(req, res, fresh);
        }

        overviewInFlight = buildOverviewPayload().finally(() => {
          overviewInFlight = null;
        });
        const serialized = await overviewInFlight;
        return sendOverviewResponse(req, res, serialized);
      } catch (err: any) {
        console.error("[BookImportPipeline] GET /api/import/overview failed:", err);
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to load unified import job overview",
        });
      }
    },
  );

  // Admin: One-time / on-demand reversible queue rectification (soft-invalidates duplicates/orphans, logs all actions & pre-run snapshots)
  app.post(
    "/api/import/rectify-queue",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        const report = await rectifyJobQueueInternal({ force: true });
        return res.json({ success: true, report });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to rectify import job queue",
        });
      }
    },
  );

  // Admin: Inspect persisted rectification audit logs (pass ?runId=... for detailed action journal)
  app.get(
    "/api/import/rectify-queue/logs",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const runId = typeof req.query.runId === "string" ? req.query.runId.trim() : "";
        if (runId) {
          const doc = await loadRectificationLogInternal(runId);
          return res.json({
            success: true,
            run: {
              runId: doc.runId,
              trigger: doc.trigger,
              startedAt: doc.startedAt,
              completedAt: doc.completedAt,
              reversedAt: doc.reversedAt,
              reversedSummary: doc.reversedSummary || null,
              logS3Key: doc.logS3Key,
              report: doc.report,
              actions: doc.actions,
              rollbackSummary: {
                batchStateChanged: doc.rollbackData.batchStateChanged,
                batchHistoryChanged: doc.rollbackData.batchHistoryChanged,
                modifiedPlansCount: doc.rollbackData.modifiedPlans.length,
                invalidatedScratchFoldersCount: doc.rollbackData.invalidatedScratchFolders.length,
                invalidatedArchivesCount: doc.rollbackData.invalidatedArchives.length,
              },
            },
          });
        }
        const runs = await listRectificationLogsInternal();
        return res.json({ success: true, runs });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to load rectification logs",
        });
      }
    },
  );

  // Admin: Reverse a previous queue rectification run losslessly from its S3 reversibility snapshot
  app.post(
    "/api/import/rectify-queue/rollback",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        const runId = typeof req.body?.runId === "string" ? req.body.runId.trim() : "";
        if (!runId) {
          return res.status(400).json({ success: false, error: "runId is required." });
        }
        const summary = await rollbackRectificationRunInternal(runId);
        return res.json({ success: true, summary });
      } catch (err: any) {
        const status = err instanceof PipelineHttpError ? err.status : 500;
        return res.status(status).json({
          success: false,
          error: err?.message || "Failed to reverse rectification run",
        });
      }
    },
  );
}
