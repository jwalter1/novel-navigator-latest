import crypto from "crypto";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import {
  ADAPTATION_BOUNDS,
  type AnalyzedBookMetrics,
  type ImportBookMode,
  type ImportCostEstimate,
  type ImportPipelineOptions,
} from "../src/lib/importCostEstimator.ts";
import {
  isDirectPublicDomainBookUrl,
  isStandardEbooksUrl,
  pickBestMatchingArchiveSources,
  shouldDefaultToAdaptation,
  type BatchImportMode,
  type BatchQueueItem,
} from "../src/lib/batchImportUtils.ts";
import {
  DEFAULT_REIMPORT_PRESERVATION_OPTIONS,
  normalizeReimportPreservationOptions,
  type ReimportPreservationOptions,
  type ReimportSnapshot,
} from "./reimportHarness.ts";
import type {
  AdaptationResearchResult,
  DiscoveredBookSource,
  SourceCleaningOptions,
} from "./sourceDiscoveryAndCleaning.ts";
import { normalizeBookComparisonKey } from "../src/lib/bookComparisonKey.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  workAuthorityIdsConflict,
} from "../src/lib/workAuthorityId.ts";
import { recordCentralError } from "./centralErrorRepository.ts";

const activeHeadlessWorkers = new Set<HeadlessImportWorker>();

export async function pauseAllActiveImportWorkersForShutdown(signal = "SIGTERM"): Promise<void> {
  if (activeHeadlessWorkers.size === 0) return;
  await Promise.allSettled(
    Array.from(activeHeadlessWorkers).map((worker) =>
      worker.pauseActiveSingleJobsForShutdown(signal),
    ),
  );
}
import {
  isImportNeonReady,
  markImportQueueMatchingBookImportedInNeon,
  markImportQueueMatchingBookInProgressInNeon,
  markImportQueueMatchingBookQueuedInNeon,
  readHeadlessBatchHistoryFromNeon,
  upsertHeadlessBatchHistoryInNeon,
  replaceHeadlessBatchHistoryInNeon,
} from "../src/db/importStore.ts";
import {
  createNeonDistributedStoreAdapter,
  getWorkerHostname,
  type DistributedImportStoreAdapter,
  type DistributedWorkerInstanceInfo,
  type HeadlessWarmupResponse,
} from "./distributedImportCoordinator.ts";
import {
  clearImportQuotaHalt,
  getImportQuotaHaltEvent,
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  isImportQuotaHalted,
  onImportQuotaHalt,
  runWithImportContext,
  tripImportQuotaHalt,
  type ImportQuotaHaltEvent,
} from "./importQuotaGuard.ts";

export type { DistributedWorkerInstanceInfo, HeadlessWarmupResponse };

export const HEADLESS_WORKER_STATE_S3_KEY = "import-scratch/headless-worker/state.json";
export const HEADLESS_WORKER_CONTROL_S3_KEY = "import-scratch/headless-worker/control.json";
export const HEADLESS_WORKER_BATCH_HISTORY_S3_KEY =
  "import-scratch/headless-worker/batch-history.json";
export const HEADLESS_WORKER_PRUNE_LOGS_PREFIX =
  "import-scratch/headless-worker/prune-logs";

interface HeadlessWorkerControlSignal {
  batchId: string | null;
  pauseRequestedAt: number | null;
  resumeRequestedAt: number | null;
  pauseAllSingleJobsAt?: number | null;
  prunedItemIds?: string[];
  disallowReimportAt?: number | null;
  updatedAt: number;
}

const MAX_BATCH_ITEMS = 250;
const MAX_BATCH_HISTORY_ENTRIES = 100;
const MAX_ITEM_LOGS = 80;
const STEP_MAX_RETRIES = 4;
const WORKER_LEASE_TTL_MS = 90_000;
const WORKER_HEARTBEAT_INTERVAL_MS = 20_000;
const CONTROL_SYNC_THROTTLE_MS = 1500;

export type HeadlessWorkerStatus =
  | "idle"
  | "running"
  | "pausing"
  | "paused"
  | "completed"
  | "failed";

export type HeadlessBatchItemStatus =
  | "pending"
  | "resolving"
  | "running"
  | "awaiting_review"
  | "completed"
  | "failed"
  | "skipped"
  | "paused";

export interface HeadlessBatchSettings {
  concurrency: number;
  autoPublish: boolean;
  continueOnError: boolean;
  includeAbridged: boolean;
  importOriginalLanguageText: boolean;
  castOriginalLanguageVoices: boolean;
  generateCover: boolean;
  runCoverCritic: boolean;
  generateSprites: boolean;
  autoAssignVoices: boolean;
  runValidationHarness: boolean;
  indexForSearch: boolean;
  generateEmbeddings: boolean;
  includeWebSearch: boolean;
  fallbackToAdaptationIfMissing: boolean;
  parallelChapters: boolean;
  chapterConcurrency: number;
  maxInstances?: number | null;
  reimportOptions: ReimportPreservationOptions;
}

export type HeadlessErrorCategory = "source_not_found" | "in_process_error";

const SOURCE_NOT_FOUND_ERROR_RE =
  /no\s+(?:usable|matching|downloadable)?\s*public[- ]domain\s+(?:source|text|edition)|source\s+not\s+found|unable\s+to\s+find\s+(?:a\s+)?source|could\s+not\s+(?:resolve|find)\s+(?:a\s+)?source|no\s+matching\s+public[- ]domain|no\s+source\s+url|source\s+discovery\s+failed|no\s+archive\s+candidates|no\s+downloadable\s+source/i;

export function classifyImportErrorCategory(
  error?: string | null,
  stage?: string | null,
): HeadlessErrorCategory {
  const s = String(stage || "").trim().toLowerCase();
  const msg = String(error || "").trim();
  if (s === "source_resolve" || s === "source_discovery") {
    return "source_not_found";
  }
  if (msg && SOURCE_NOT_FOUND_ERROR_RE.test(msg)) {
    return "source_not_found";
  }
  return "in_process_error";
}

export interface InProcessTargetInput {
  jobId?: string;
  queueItemId?: string;
  novelId?: string;
  batchItemId?: string;
  title: string;
  author: string;
  year?: string;
  sourceUrl?: string;
  mode?: BatchImportMode;
  error?: string | null;
  errorCategory?: HeadlessErrorCategory | null;
}

export interface HeadlessBatchItemState {
  item: BatchQueueItem;
  status: HeadlessBatchItemStatus;
  statusMessage: string;
  resolvedSourceLabel?: string;
  resolvedBookMode?: ImportBookMode;
  jobId?: string;
  stage?: string;
  stageLabel?: string;
  progressPercent: number;
  actualCostUsd: number;
  completedChapters?: number;
  totalChapters?: number;
  error: string | null;
  errorCategory?: HeadlessErrorCategory | null;
  retriedWithWebSearch?: boolean;
  supersededByBatchId?: string | null;
  detachedReason?: string | null;
  publishedNovelId?: string;
  publishedCatalogRecord?: ImportedCatalogRecord;
  firestoreSynced?: boolean;
  hasScratchCheckpoint?: boolean;
  ownerInstanceId?: string | null;
  logs: string[];
  updatedAt: number;
}

export interface HeadlessWorkerState {
  version: 1;
  batchId: string | null;
  mode: BatchImportMode;
  status: HeadlessWorkerStatus;
  startedAt: number | null;
  updatedAt: number;
  finishedAt: number | null;
  startedByUid?: string;
  ownerInstanceId?: string | null;
  ownerHeartbeatAt?: number | null;
  activeItemId: string | null;
  activeItemIds: string[];
  skipRequestedItemId: string | null;
  skipRequestedItemIds: string[];
  notice: string | null;
  settings: HeadlessBatchSettings;
  items: HeadlessBatchItemState[];
}

export interface HeadlessBatchHistoryItemSummary {
  itemId: string;
  queueItemId?: string;
  jobId?: string;
  novelId?: string;
  title: string;
  author: string;
  mode: BatchImportMode;
  status: HeadlessBatchItemStatus;
  statusMessage: string;
  progressPercent: number;
  actualCostUsd: number;
  completedChapters?: number;
  totalChapters?: number;
  error: string | null;
  errorCategory?: HeadlessErrorCategory | null;
  retriedWithWebSearch?: boolean;
  supersededByBatchId?: string | null;
  detachedReason?: string | null;
  publishedNovelId?: string;
  updatedAt: number;
}

export interface HeadlessBatchHistoryEntry {
  batchId: string;
  mode: BatchImportMode;
  status: HeadlessWorkerStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  totalItems: number;
  completedCount: number;
  awaitingReviewCount: number;
  failedCount: number;
  skippedCount: number;
  pausedOrPendingCount: number;
  totalCostUsd: number;
  notice: string | null;
  items: HeadlessBatchHistoryItemSummary[];
}

export interface HeadlessWorkerStatusResponse {
  state: HeadlessWorkerState;
  activeLoopRunning: boolean;
  activeSingleJobIds: string[];
  distributedMode?: boolean;
  instanceId?: string;
  liveWorkers?: DistributedWorkerInstanceInfo[];
  liveWorkerCount?: number;
  activeWorkerCount?: number;
}

export interface HeadlessAnalyzeBookResult {
  analysisToken: string;
  entry: unknown;
  metrics: AnalyzedBookMetrics;
  estimate: ImportCostEstimate;
  capabilities: {
    s3Ready: boolean;
    geminiReady: boolean;
    sqlReady: boolean;
    elevenLabsReady: boolean;
  };
}

export interface HeadlessJobSnapshotLike {
  jobId: string;
  novelId: string;
  queueItemId?: string;
  title: string;
  author: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "cancelled";
  stage: string;
  stageLabel: string;
  progressPercent: number;
  completedChapters: number;
  totalChapters: number;
  hasScratchCheckpoint: boolean;
  unresumable?: boolean;
  actualCostUsd: number;
  logs: string[];
  error: string | null;
  options: ImportPipelineOptions;
  result?: {
    record?: ImportedCatalogRecord;
  } | null;
}

export interface HeadlessImportWorkerDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  getGenAI: () => GoogleGenAI | null;
  searchMultiArchiveSources: (params: {
    query: string;
    includeWebSearch: boolean;
    gAI: GoogleGenAI | null;
  }) => Promise<{ results: DiscoveredBookSource[] }>;
  researchAdaptationMaterial: (params: {
    gAI: GoogleGenAI;
    title: string;
    author: string;
    year?: string;
    desiredChapters?: number;
    originalPageLength?: number | null;
    wikidataId?: string;
    wikipediaUrl?: string;
    openLibraryWorkId?: string;
  }) => Promise<AdaptationResearchResult>;
  captureReimportSnapshot: (novelId: string) => Promise<ReimportSnapshot>;
  analyzeBookSource: (body: {
    sourceUrl?: string;
    titleHint?: string;
    authorHint?: string;
    yearHint?: string;
    adaptationMode?: boolean;
    adaptationSynopsis?: string;
    adaptationChapters?: number;
    originalPageLength?: number | null;
    cleaningOptions?: Partial<SourceCleaningOptions>;
    useAdaptiveSourceParser?: boolean;
    reimportReason?: string | null;
    reimportOptions?: Partial<ReimportPreservationOptions>;
    options?: Partial<ImportPipelineOptions>;
  }) => Promise<HeadlessAnalyzeBookResult>;
  createBookImportJob: (
    payload: {
      analysisToken?: string;
      novelId: string;
      title: string;
      author: string;
      translatedBy?: string;
      year?: string;
      culture?: string;
      greatestBooksScore?: number | null;
      greatestAuthorScore?: number | null;
      goodreadsRating?: number | null;
      goodreadsUrl?: string;
      originalPageLength?: number | null;
      wikidataId?: string;
      openLibraryWorkId?: string;
      wikipediaUrl?: string;
      shortOverview?: string;
      isReimport?: boolean;
      reimportOptions?: Partial<ReimportPreservationOptions>;
      options?: Partial<ImportPipelineOptions>;
      importedByUid?: string;
      queueItemId?: string;
    },
    entryOverride?: unknown,
  ) => Promise<HeadlessJobSnapshotLike>;
  stepBookImportJob: (
    jobId: string,
  ) => Promise<{ job: HeadlessJobSnapshotLike; hasMoreSteps: boolean }>;
  publishBookImportJob: (jobId: string) => Promise<HeadlessJobSnapshotLike>;
  cancelBookImportJob: (
    jobId: string,
    reasonMessage?: string,
  ) => Promise<HeadlessJobSnapshotLike>;
  getBookImportJob: (jobId: string) => Promise<HeadlessJobSnapshotLike | null>;
  findRecoverableScratchJob?: (criteria: {
    novelId?: string;
    title?: string;
    author?: string;
    isReimport?: boolean;
  }) => Promise<HeadlessJobSnapshotLike | null>;
  findRecoverableScratchJobsForItems?: (
    items: Array<{
      itemId: string;
      novelId?: string;
      title?: string;
      author?: string;
      isReimport?: boolean;
    }>,
    excludeJobIds?: Set<string>,
  ) => Promise<Map<string, HeadlessJobSnapshotLike>>;
  listLibraryCatalogBooks?: (forceRefresh?: boolean) => Promise<LibraryCatalogLookupEntry[]>;
  distributedStore?: DistributedImportStoreAdapter;
  workerInstanceId?: string;
  distributedDiscoveryIntervalMs?: number;
  distributedPeerWaitMs?: number;
}

export interface LibraryCatalogLookupEntry {
  id: string;
  title: string;
  author: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
}

export interface PrunedBatchItemSummary {
  itemId: string;
  jobId?: string;
  title: string;
  author: string;
  previousStatus: HeadlessBatchItemStatus;
  matchedNovelId: string;
  matchedTitle: string;
}

export interface PruneAlreadyImportedResult {
  removedCount: number;
  removedItems: PrunedBatchItemSummary[];
  remainingCount: number;
  modeChangedToImport: boolean;
  pruneLogS3Key: string | null;
  status: HeadlessWorkerStatusResponse;
}

export const MIN_BATCH_CONCURRENCY = 1;

function clampBatchConcurrency(value: unknown, fallback = 1): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) {
    const safeFallback = Number.isFinite(fallback) ? fallback : MIN_BATCH_CONCURRENCY;
    return Math.max(MIN_BATCH_CONCURRENCY, Math.round(safeFallback));
  }
  return Math.max(MIN_BATCH_CONCURRENCY, Math.round(num));
}

const DEFAULT_HEADLESS_BATCH_SETTINGS: HeadlessBatchSettings = {
  concurrency: 1,
  autoPublish: true,
  continueOnError: true,
  includeAbridged: true,
  importOriginalLanguageText: false,
  castOriginalLanguageVoices: true,
  generateCover: true,
  runCoverCritic: true,
  generateSprites: true,
  autoAssignVoices: true,
  runValidationHarness: true,
  indexForSearch: true,
  generateEmbeddings: false,
  includeWebSearch: false,
  fallbackToAdaptationIfMissing: false,
  parallelChapters: false,
  chapterConcurrency: 4,
  maxInstances: null,
  reimportOptions: { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS },
};

const RETRYABLE_ERROR_RE =
  /econnreset|etimedout|socket hang up|temporarily unavailable|timed?\s*out|rate limit|too many requests|429|overloaded|bad gateway|gateway timeout|service unavailable|500|502|503|504|connection terminated|fetch failed|network|currently busy|already running/i;

function isRetryableServerError(err: any): boolean {
  if (err?.code === "DUPLICATE_BOOK_ACTIVE") return false;
  if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err) || isImportQuotaHalted()) {
    return false;
  }
  const status = typeof err?.status === "number" ? err.status : null;
  if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429) {
    return false;
  }
  const msg = String(err?.message || err || "");
  return RETRYABLE_ERROR_RE.test(msg);
}

function closestAdaptationChapterPreset(target: number): number {
  return [...ADAPTATION_BOUNDS.chapterPresets].reduce((prev, curr) =>
    Math.abs(curr - target) < Math.abs(prev - target) ? curr : prev,
  );
}

function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0.00";
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

function normalizeHeadlessSettings(
  raw?: Partial<HeadlessBatchSettings> | null,
  base: HeadlessBatchSettings = DEFAULT_HEADLESS_BATCH_SETTINGS,
): HeadlessBatchSettings {
  if (!raw || typeof raw !== "object") {
    return {
      ...base,
      concurrency: clampBatchConcurrency(base.concurrency, 1),
      reimportOptions: { ...base.reimportOptions },
    };
  }
  const normalizedReimportOptions = raw.reimportOptions
    ? normalizeReimportPreservationOptions({
        ...base.reimportOptions,
        ...raw.reimportOptions,
      })
    : normalizeReimportPreservationOptions({ ...base.reimportOptions });
  return {
    concurrency: clampBatchConcurrency(
      raw.concurrency !== undefined ? raw.concurrency : base.concurrency,
      base.concurrency,
    ),
    autoPublish: typeof raw.autoPublish === "boolean" ? raw.autoPublish : base.autoPublish,
    continueOnError:
      typeof raw.continueOnError === "boolean" ? raw.continueOnError : base.continueOnError,
    includeAbridged:
      typeof raw.includeAbridged === "boolean" ? raw.includeAbridged : base.includeAbridged,
    importOriginalLanguageText: normalizedReimportOptions.nativeLanguageOnly
      ? true
      : typeof raw.importOriginalLanguageText === "boolean"
        ? raw.importOriginalLanguageText
        : base.importOriginalLanguageText,
    castOriginalLanguageVoices:
      typeof raw.castOriginalLanguageVoices === "boolean"
        ? raw.castOriginalLanguageVoices
        : base.castOriginalLanguageVoices,
    generateCover:
      typeof raw.generateCover === "boolean" ? raw.generateCover : base.generateCover,
    runCoverCritic:
      typeof raw.runCoverCritic === "boolean" ? raw.runCoverCritic : base.runCoverCritic,
    generateSprites:
      typeof raw.generateSprites === "boolean" ? raw.generateSprites : base.generateSprites,
    autoAssignVoices:
      typeof raw.autoAssignVoices === "boolean" ? raw.autoAssignVoices : base.autoAssignVoices,
    runValidationHarness:
      typeof raw.runValidationHarness === "boolean"
        ? raw.runValidationHarness
        : base.runValidationHarness,
    indexForSearch:
      typeof raw.indexForSearch === "boolean" ? raw.indexForSearch : base.indexForSearch,
    generateEmbeddings:
      typeof raw.generateEmbeddings === "boolean"
        ? raw.generateEmbeddings
        : base.generateEmbeddings,
    includeWebSearch:
      typeof raw.includeWebSearch === "boolean" ? raw.includeWebSearch : base.includeWebSearch,
    fallbackToAdaptationIfMissing:
      typeof raw.fallbackToAdaptationIfMissing === "boolean"
        ? raw.fallbackToAdaptationIfMissing
        : base.fallbackToAdaptationIfMissing,
    parallelChapters:
      typeof raw.parallelChapters === "boolean" ? raw.parallelChapters : base.parallelChapters,
    chapterConcurrency:
      typeof raw.chapterConcurrency === "number" && Number.isFinite(raw.chapterConcurrency)
        ? Math.max(2, Math.min(8, Math.floor(raw.chapterConcurrency)))
        : base.chapterConcurrency,
    maxInstances:
      raw.maxInstances === null
        ? null
        : typeof raw.maxInstances === "number" && Number.isFinite(raw.maxInstances) && raw.maxInstances > 0
          ? Math.max(1, Math.min(10, Math.floor(raw.maxInstances)))
          : base.maxInstances ?? null,
    reimportOptions: normalizedReimportOptions,
  };
}

function sanitizeBatchQueueItem(raw: any, fallbackMode: BatchImportMode): BatchQueueItem | null {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 240);
  if (!title) return null;
  const author = String(raw.author || "").trim().slice(0, 180) || "Unknown Author";
  const mode: BatchImportMode = raw.mode === "reimport" ? "reimport" : fallbackMode;
  const id =
    String(raw.id || raw.novelId || raw.queueItemId || "").trim().slice(0, 120) ||
    `item_${crypto.randomBytes(6).toString("hex")}`;

  const recommendedBookMode: ImportBookMode | undefined =
    raw.recommendedBookMode === "public_domain_prose" ||
    raw.recommendedBookMode === "early_modern_verse" ||
    raw.recommendedBookMode === "editorial_adaptation"
      ? raw.recommendedBookMode
      : undefined;

  return {
    id,
    mode,
    ...(typeof raw.novelId === "string" && raw.novelId.trim()
      ? { novelId: raw.novelId.trim().slice(0, 100) }
      : {}),
    ...(typeof raw.queueItemId === "string" && raw.queueItemId.trim()
      ? { queueItemId: raw.queueItemId.trim().slice(0, 120) }
      : {}),
    title,
    author,
    ...(typeof raw.translatedBy === "string" && raw.translatedBy.trim()
      ? { translatedBy: raw.translatedBy.trim().slice(0, 160) }
      : {}),
    ...(typeof raw.year === "string" && raw.year.trim()
      ? { year: raw.year.trim().slice(0, 40) }
      : {}),
    ...(typeof raw.sourceUrl === "string" && raw.sourceUrl.trim()
      ? { sourceUrl: raw.sourceUrl.trim().slice(0, 600) }
      : {}),
    ...(typeof raw.shortOverview === "string" && raw.shortOverview.trim()
      ? { shortOverview: raw.shortOverview.trim().slice(0, 500) }
      : {}),
    ...(typeof raw.reimportReason === "string" && raw.reimportReason.trim()
      ? { reimportReason: raw.reimportReason.trim().slice(0, 400) }
      : {}),
    ...(typeof raw.reimportCategory === "string" && raw.reimportCategory.trim()
      ? { reimportCategory: raw.reimportCategory.trim().slice(0, 120) }
      : {}),
    ...(raw.reimportSeverity === "critical" ||
    raw.reimportSeverity === "high" ||
    raw.reimportSeverity === "standard"
      ? { reimportSeverity: raw.reimportSeverity }
      : {}),
    ...(recommendedBookMode ? { recommendedBookMode } : {}),
    ...(typeof raw.goodreadsRating === "number" && Number.isFinite(raw.goodreadsRating)
      ? { goodreadsRating: raw.goodreadsRating }
      : {}),
    ...(typeof raw.goodreadsUrl === "string" && raw.goodreadsUrl.trim()
      ? { goodreadsUrl: raw.goodreadsUrl.trim().slice(0, 400) }
      : {}),
    ...(typeof raw.wikidataId === "string" && raw.wikidataId.trim()
      ? { wikidataId: raw.wikidataId.trim().slice(0, 40) }
      : {}),
    ...(typeof raw.openLibraryWorkId === "string" && raw.openLibraryWorkId.trim()
      ? { openLibraryWorkId: raw.openLibraryWorkId.trim().slice(0, 60) }
      : {}),
    ...(typeof raw.wikipediaUrl === "string" && raw.wikipediaUrl.trim()
      ? { wikipediaUrl: raw.wikipediaUrl.trim().slice(0, 400) }
      : {}),
    ...(typeof raw.greatestBooksScore === "number" && Number.isFinite(raw.greatestBooksScore)
      ? { greatestBooksScore: raw.greatestBooksScore }
      : {}),
    ...(typeof raw.greatestAuthorScore === "number" && Number.isFinite(raw.greatestAuthorScore)
      ? { greatestAuthorScore: raw.greatestAuthorScore }
      : {}),
  };
}

function createEmptyWorkerState(): HeadlessWorkerState {
  return {
    version: 1,
    batchId: null,
    mode: "import",
    status: "idle",
    startedAt: null,
    updatedAt: Date.now(),
    finishedAt: null,
    ownerInstanceId: null,
    ownerHeartbeatAt: null,
    activeItemId: null,
    activeItemIds: [],
    skipRequestedItemId: null,
    skipRequestedItemIds: [],
    notice: null,
    settings: normalizeHeadlessSettings(null),
    items: [],
  };
}

function normalizeBookLockText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripBookLockSubtitle(title?: string | null): string {
  const raw = String(title || "").trim();
  const base = raw.split(/\s*(?::|—|–| - |;|\()\s*/)[0] || raw;
  return normalizeBookLockText(base);
}

function buildBookLockKeys(params: {
  novelId?: string | null;
  title?: string | null;
  author?: string | null;
  jobId?: string | null;
}): string[] {
  const keys = new Set<string>();
  const cleanNovelId = String(params.novelId || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (cleanNovelId.length >= 2) {
    keys.add(`novel:${cleanNovelId}`);
  }
  const normTitle = stripBookLockSubtitle(params.title) || normalizeBookLockText(params.title);
  const normAuthor = normalizeBookLockText(params.author);
  if (normTitle) {
    keys.add(`book:${normTitle}|${normAuthor}`);
  }
  const cleanJobId = String(params.jobId || "").trim();
  if (cleanJobId) {
    keys.add(`job:${cleanJobId}`);
  }
  return Array.from(keys);
}

const GENERIC_AUTHOR_LABELS = new Set([
  "",
  "unknown",
  "anonymous",
  "various",
  "various authors",
  "traditional",
  "n a",
  "none",
]);

function slugifyLookupNovelId(value?: string | null): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractAuthorSurnames(author?: string | null): {
  norm: string;
  isGeneric: boolean;
  surnames: string[];
} {
  const norm = normalizeBookLockText(author);
  if (GENERIC_AUTHOR_LABELS.has(norm)) {
    return { norm: "", isGeneric: true, surnames: [] };
  }
  const tokens = norm.split(/\s+/).filter(Boolean);
  const surnames = tokens.filter((t) => t.length >= 4);
  return { norm, isGeneric: false, surnames };
}

function authorsCompatible(
  a: { norm: string; isGeneric: boolean; surnames: string[] },
  b: { norm: string; isGeneric: boolean; surnames: string[] },
): boolean {
  if (a.isGeneric || b.isGeneric) return true;
  if (a.norm === b.norm) return true;
  if (a.norm.includes(b.norm) || b.norm.includes(a.norm)) return true;
  const aLast = a.norm.split(/\s+/).pop() || "";
  const bLast = b.norm.split(/\s+/).pop() || "";
  if (aLast.length >= 3 && aLast === bLast) return true;
  const bSet = new Set(b.surnames);
  return a.surnames.some((s) => bSet.has(s));
}

function findLibraryMatchForBatchItem(
  candidate: {
    novelId?: string | null;
    publishedNovelId?: string | null;
    title?: string | null;
    author?: string | null;
    wikidataId?: string | null;
    openLibraryWorkId?: string | null;
  },
  libraryBooks: LibraryCatalogLookupEntry[],
): LibraryCatalogLookupEntry | null {
  if (!Array.isArray(libraryBooks) || libraryBooks.length === 0) return null;

  const candidateIds = new Set<string>();
  const id1 = slugifyLookupNovelId(candidate.novelId);
  const id2 = slugifyLookupNovelId(candidate.publishedNovelId);
  if (id1.length >= 2) candidateIds.add(id1);
  if (id2.length >= 2) candidateIds.add(id2);

  if (candidateIds.size > 0) {
    for (const book of libraryBooks) {
      const bookId = slugifyLookupNovelId(book.id);
      if (bookId && candidateIds.has(bookId)) {
        return book;
      }
    }
  }

  const candQid = normalizeWikidataId(candidate.wikidataId);
  const candOl = normalizeOpenLibraryWorkId(candidate.openLibraryWorkId);
  const candAuthority =
    candQid || candOl ? { wikidataId: candQid, openLibraryWorkId: candOl } : null;

  if (candQid) {
    for (const book of libraryBooks) {
      const bookQid = normalizeWikidataId(book.wikidataId);
      if (bookQid && bookQid === candQid) {
        return book;
      }
    }
  }
  if (candOl) {
    for (const book of libraryBooks) {
      const bookOl = normalizeOpenLibraryWorkId(book.openLibraryWorkId);
      if (bookOl && bookOl === candOl && !workAuthorityIdsConflict(candAuthority, book)) {
        return book;
      }
    }
  }

  const rawTitle = String(candidate.title || "").trim();
  const normFullTitle = normalizeBookComparisonKey(rawTitle);
  const baseTitleRaw = rawTitle.split(/\s*(?::|—|–| - |;|\()\s*/)[0] || rawTitle;
  const normBaseTitle = normalizeBookComparisonKey(baseTitleRaw);
  if (!normFullTitle && !normBaseTitle) return null;

  const candAuthor = extractAuthorSurnames(candidate.author);

  for (const book of libraryBooks) {
    if (candAuthority && workAuthorityIdsConflict(candAuthority, book)) {
      continue;
    }
    const bookRawTitle = String(book.title || "").trim();
    const bookFull = normalizeBookComparisonKey(bookRawTitle);
    const bookBaseRaw = bookRawTitle.split(/\s*(?::|—|–| - |;|\()\s*/)[0] || bookRawTitle;
    const bookBase = normalizeBookComparisonKey(bookBaseRaw);

    const exactFullMatch = normFullTitle.length >= 2 && bookFull === normFullTitle;
    const exactBaseMatch =
      normBaseTitle.length >= 4 &&
      bookBase.length >= 4 &&
      (bookBase === normBaseTitle || bookFull === normBaseTitle || normFullTitle === bookBase);

    if (!exactFullMatch && !exactBaseMatch) continue;

    const bookAuthor = extractAuthorSurnames(book.author);
    const sameAuthor = !candAuthor.isGeneric && !bookAuthor.isGeneric && authorsCompatible(candAuthor, bookAuthor);
    const compatible = authorsCompatible(candAuthor, bookAuthor);

    if (exactFullMatch && compatible && (normFullTitle.length >= 4 || sameAuthor)) {
      return book;
    }
    if (exactBaseMatch && sameAuthor) {
      return book;
    }
  }

  return null;
}

async function sleepWithInterrupt(
  delayMs: number,
  shouldInterrupt: () => boolean,
): Promise<boolean> {
  const stepMs = 200;
  let elapsed = 0;
  while (elapsed < delayMs) {
    if (shouldInterrupt()) return false;
    const wait = Math.min(stepMs, delayMs - elapsed);
    await new Promise((resolve) => setTimeout(resolve, wait));
    elapsed += wait;
  }
  return !shouldInterrupt();
}

export class HeadlessImportWorker {
  private readonly deps: HeadlessImportWorkerDeps;
  private readonly distributedStore: DistributedImportStoreAdapter;
  private readonly usingCustomDistributedStore: boolean;
  private readonly workerInstanceId: string;
  private readonly workerStartedAt = Date.now();
  private readonly distributedDiscoveryIntervalMs: number;
  private readonly distributedPeerWaitMs: number;
  private state: HeadlessWorkerState = createEmptyWorkerState();
  private stateLoadedFromS3 = false;
  private lastStateLoadedAt = 0;
  private stateLoadInFlight: Promise<HeadlessWorkerState> | null = null;
  private batchHistoryCache: { expiresAt: number; batches: HeadlessBatchHistoryEntry[] } | null =
    null;
  private batchHistoryInFlight: Promise<HeadlessBatchHistoryEntry[]> | null = null;
  private saveChain: Promise<void> = Promise.resolve();
  private persistQueued = false;
  private activeLoopPromise: Promise<void> | null = null;
  private activeLoopGeneration = 0;
  private batchGeneration = 0;
  private pauseItemIds = new Set<string>();
  private loopWakeResolvers: Array<() => void> = [];
  private lastControlSyncAt = 0;
  private controlSyncInFlight: Promise<void> | null = null;
  private pauseRequested = false;
  private quotaAutoPauseNotice: string | null = null;
  private leaseLost = false;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private discoveryTimer: ReturnType<typeof setInterval> | null = null;
  private localOwnedItemIds = new Set<string>();
  private lostItemLeases = new Set<string>();

  // Per-book mutual exclusion locks spanning both batch slots and single-job background loops
  private activeBookLocks = new Map<string, { ownerId: string; jobId?: string; title: string }>();

  // Single-book background job tracking (for BookImporterTab "Run in Background")
  private singleJobLoops = new Map<string, Promise<void>>();
  private singleJobStopRequested = new Set<string>();

  // Distributed chapter sub-tasks executed on this instance + remembered public service origin
  private activeChapterTaskCount = 0;
  private serviceBaseUrl: string | null = process.env.CLOUD_RUN_SERVICE_URL?.trim() || null;

  // One-time legacy S3 -> Neon backfill sentinels
  private neonStateBackfilledFromS3 = false;
  private neonControlBackfilledFromS3 = false;
  private neonHistoryBackfilledFromS3 = false;

  constructor(deps: HeadlessImportWorkerDeps) {
    this.deps = deps;
    this.usingCustomDistributedStore = Boolean(deps.distributedStore);
    this.distributedStore = deps.distributedStore || createNeonDistributedStoreAdapter();
    this.workerInstanceId =
      deps.workerInstanceId ||
      `worker_${process.env.K_REVISION || "local"}_${process.pid}_${crypto.randomBytes(4).toString("hex")}`;
    this.distributedDiscoveryIntervalMs = Math.max(
      200,
      deps.distributedDiscoveryIntervalMs ?? 15_000,
    );
    this.distributedPeerWaitMs = Math.max(50, deps.distributedPeerWaitMs ?? 2_000);
    onImportQuotaHalt((event) => {
      this.handleImportQuotaHalt(event);
    });
    activeHeadlessWorkers.add(this);
  }

  public getInstanceId(): string {
    return this.workerInstanceId;
  }

  private isDistributedModeEnabled(): boolean {
    return this.distributedStore.isReady();
  }

  private canCallDirectNeonAuxTables(): boolean {
    return !this.usingCustomDistributedStore && isImportNeonReady();
  }

  private buildDistributedSeedPayload(
    items: HeadlessBatchItemState[],
  ): Array<{ entry: HeadlessBatchItemState; bookLockKeys: string[]; position: number }> {
    return items.map((entry, idx) => ({
      entry,
      bookLockKeys: buildBookLockKeys({
        novelId: entry.publishedNovelId || entry.item.novelId,
        title: entry.item.title,
        author: entry.item.author,
        jobId: entry.jobId,
      }),
      position: idx,
    }));
  }

  private async mergeDistributedItemsIntoState(
    targetState: HeadlessWorkerState,
    reclaimStale = false,
  ): Promise<boolean> {
    if (!this.isDistributedModeEnabled() || !targetState.batchId) return false;
    try {
      if (reclaimStale) {
        await this.distributedStore
          .reclaimStaleHeadlessBatchItems(targetState.batchId)
          .catch(() => 0);
      }
      const rows = await this.distributedStore.listHeadlessBatchItems<HeadlessBatchItemState>(
        targetState.batchId,
      );
      if (rows.length === 0) return false;
      const mergedItems: HeadlessBatchItemState[] = rows.map((row) => ({
        ...row.entry,
        status: row.status as HeadlessBatchItemStatus,
        jobId: row.jobId || row.entry?.jobId,
        ownerInstanceId: row.ownerInstanceId ?? null,
        updatedAt: Math.max(Number(row.updatedAt || 0), Number(row.entry?.updatedAt || 0)),
      }));
      targetState.items = mergedItems;
      const activeIds = mergedItems
        .filter((e) => e.status === "running" || e.status === "resolving")
        .map((e) => e.item.id);
      targetState.activeItemIds = activeIds;
      targetState.activeItemId = activeIds[0] ?? null;
      return true;
    } catch (err: any) {
      console.warn(
        "[HeadlessImportWorker] Failed to merge distributed batch items:",
        err?.message || err,
      );
      return false;
    }
  }

  public getWorkerInstanceId(): string {
    return this.workerInstanceId;
  }

  public setServiceBaseUrl(url?: string | null): void {
    const clean = String(url || "").trim().replace(/\/+$/, "");
    if (!clean) return;
    if (/^https?:\/\/[^/\s]+/i.test(clean)) {
      this.serviceBaseUrl = clean;
    }
  }

  public getServiceBaseUrl(): string | null {
    return this.serviceBaseUrl;
  }

  public beginExternalChapterTask(): void {
    this.activeChapterTaskCount += 1;
    void this.publishWorkerHeartbeat();
  }

  public endExternalChapterTask(): void {
    this.activeChapterTaskCount = Math.max(0, this.activeChapterTaskCount - 1);
    void this.publishWorkerHeartbeat();
  }

  public async getClusterAvailability(): Promise<{
    totalInstances: number;
    activeInstances: number;
    readyInstances: number;
    maxInstances: number | null;
    distributedMode: boolean;
    liveWorkers: DistributedWorkerInstanceInfo[];
  }> {
    const distributedMode = this.isDistributedModeEnabled();
    const activeSlots =
      this.localOwnedItemIds.size + this.singleJobLoops.size + this.activeChapterTaskCount;
    const maxSlots = clampBatchConcurrency(this.state.settings.concurrency, 1);
    const now = Date.now();
    let liveWorkers: DistributedWorkerInstanceInfo[] = [];
    if (distributedMode) {
      liveWorkers = await this.distributedStore
        .listLiveWorkerInstances(Math.max(60_000, this.distributedDiscoveryIntervalMs * 4))
        .catch(() => []);
    }
    if (!liveWorkers.some((w) => w.instanceId === this.workerInstanceId)) {
      liveWorkers.unshift({
        instanceId: this.workerInstanceId,
        hostname: getWorkerHostname(),
        activeSlots,
        maxSlots,
        activeBatchId: this.activeLoopPromise && this.state.batchId ? this.state.batchId : null,
        status: activeSlots > 0 ? "busy" : "ready",
        startedAt: this.workerStartedAt,
        lastHeartbeatAt: now,
      });
    }
    const activeInstances = liveWorkers.filter(
      (w) => (w.activeSlots || 0) > 0 || w.status === "busy",
    ).length;
    const totalInstances = liveWorkers.length;
    const readyInstances = Math.max(0, totalInstances - activeInstances);
    return {
      totalInstances,
      activeInstances,
      readyInstances,
      maxInstances: this.state.settings.maxInstances ?? null,
      distributedMode,
      liveWorkers,
    };
  }

  private async publishWorkerHeartbeat(): Promise<void> {
    if (!this.isDistributedModeEnabled()) return;
    const activeSlots =
      this.localOwnedItemIds.size + this.singleJobLoops.size + this.activeChapterTaskCount;
    const maxSlots = clampBatchConcurrency(this.state.settings.concurrency, 1);
    const activeBatchId =
      this.activeLoopPromise && this.state.batchId ? this.state.batchId : null;
    try {
      await this.distributedStore.upsertWorkerInstanceHeartbeat({
        instanceId: this.workerInstanceId,
        hostname: getWorkerHostname(),
        activeSlots,
        maxSlots,
        activeBatchId,
        status: activeSlots > 0 ? "busy" : "ready",
        startedAt: this.workerStartedAt,
        lastHeartbeatAt: Date.now(),
      });
    } catch (err: any) {
      console.warn(
        "[HeadlessImportWorker] Failed to publish worker heartbeat:",
        err?.message || err,
      );
    }
  }

  private async checkAndJoinDistributedBatch(): Promise<boolean> {
    if (!this.isDistributedModeEnabled()) return false;
    if (this.activeLoopPromise || this.pauseRequested || isImportQuotaHalted()) return false;
    try {
      const [remote, control] = await Promise.all([
        this.readStateFromS3(),
        this.readControlSignalFromS3(),
      ]);
      if (!remote || !remote.batchId || remote.status !== "running") return false;
      if (this.isControlSignalPausing(control, remote.batchId)) return false;

      // Respect maxInstances utilization cap if configured by the admin
      const maxInstances =
        typeof remote.settings?.maxInstances === "number" && remote.settings.maxInstances > 0
          ? Math.floor(remote.settings.maxInstances)
          : null;
      if (maxInstances !== null) {
        const liveWorkers = await this.distributedStore
          .listLiveWorkerInstances(Math.max(60_000, this.distributedDiscoveryIntervalMs * 4))
          .catch(() => []);
        const activeBatchInstances = liveWorkers.filter(
          (w) =>
            w.instanceId !== this.workerInstanceId &&
            (w.activeBatchId === remote.batchId || (w.activeSlots || 0) > 0),
        ).length;
        if (activeBatchInstances >= maxInstances) {
          return false;
        }
      }

      await this.mergeDistributedItemsIntoState(remote, true);
      const hasClaimable = remote.items.some(
        (e) =>
          !e.supersededByBatchId &&
          (e.status === "pending" || e.status === "paused"),
      );
      if (!hasClaimable) return false;

      this.state = remote;
      this.stateLoadedFromS3 = true;
      this.lastStateLoadedAt = Date.now();
      this.pauseRequested = false;
      this.leaseLost = false;
      console.log(
        `[HeadlessImportWorker] Container ${this.workerInstanceId} joining active distributed batch ${remote.batchId}.`,
      );
      this.ensureWorkerLoopRunning();
      return true;
    } catch {
      return false;
    }
  }

  public startInstanceHeartbeatAndDiscovery(): void {
    if (this.discoveryTimer) return;
    void this.publishWorkerHeartbeat();
    this.discoveryTimer = setInterval(() => {
      void (async () => {
        await this.publishWorkerHeartbeat();
        await this.checkAndJoinDistributedBatch();
      })();
    }, this.distributedDiscoveryIntervalMs);
    this.discoveryTimer.unref?.();
  }

  public async stopBackgroundTimers(): Promise<void> {
    if (this.discoveryTimer) {
      clearInterval(this.discoveryTimer);
      this.discoveryTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.isDistributedModeEnabled()) {
      await this.distributedStore
        .markWorkerInstanceDraining(this.workerInstanceId)
        .catch(() => {});
    }
  }

  /**
   * Pre-flight warmup check used before starting or resuming a distributed batch.
   * Verifies Neon, S3, and Gemini readiness, registers this container's live heartbeat,
   * auto-joins any already-running distributed batch, and returns active cluster workers.
   */
  public async runWarmupCheck(opts?: { holdMs?: number }): Promise<HeadlessWarmupResponse> {
    const neonReady = await this.distributedStore.ensureReady().catch(() => false);
    const s3Ready = Boolean(this.deps.getS3Client() && this.deps.getS3Bucket());
    const geminiReady = Boolean(this.deps.getGenAI());

    this.startInstanceHeartbeatAndDiscovery();
    if (neonReady) {
      await this.publishWorkerHeartbeat();
      await this.checkAndJoinDistributedBatch().catch(() => false);
    }

    const holdMs =
      typeof opts?.holdMs === "number" && Number.isFinite(opts.holdMs)
        ? Math.max(0, Math.min(8_000, Math.floor(opts.holdMs)))
        : 0;
    if (holdMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
      if (neonReady) {
        await this.publishWorkerHeartbeat();
      }
    }

    const activeSlots =
      this.localOwnedItemIds.size + this.singleJobLoops.size + this.activeChapterTaskCount;
    const maxSlots = clampBatchConcurrency(this.state.settings.concurrency, 1);
    const now = Date.now();

    let liveWorkers: DistributedWorkerInstanceInfo[] = [];
    if (neonReady) {
      liveWorkers = await this.distributedStore
        .listLiveWorkerInstances(Math.max(60_000, this.distributedDiscoveryIntervalMs * 4))
        .catch(() => []);
    }
    if (!liveWorkers.some((w) => w.instanceId === this.workerInstanceId)) {
      liveWorkers.unshift({
        instanceId: this.workerInstanceId,
        hostname: getWorkerHostname(),
        activeSlots,
        maxSlots,
        activeBatchId: this.activeLoopPromise && this.state.batchId ? this.state.batchId : null,
        status: activeSlots > 0 ? "busy" : "ready",
        startedAt: this.workerStartedAt,
        lastHeartbeatAt: now,
      });
    }

    return {
      instanceId: this.workerInstanceId,
      ready: s3Ready && geminiReady,
      distributedMode: neonReady,
      checks: {
        neonReady,
        s3Ready,
        geminiReady,
      },
      activeSlots,
      maxSlots,
      activeBatchId:
        this.state.status === "running" || this.state.status === "pausing"
          ? this.state.batchId
          : null,
      liveWorkers,
      liveWorkerCount: liveWorkers.length,
      checkedAt: now,
    };
  }

  private handleImportQuotaHalt(event: ImportQuotaHaltEvent): void {
    const bookSuffix = event.title ? ` while importing "${event.title}"` : "";
    const notice = `Auto-paused: ${event.provider} credits/quota limit${bookSuffix} (${event.reason}). All in-flight jobs and API calls stopped — S3 checkpoints preserved. Top up credits/quota and click Resume.`;
    this.quotaAutoPauseNotice = notice;
    this.pauseRequested = true;
    this.stopAllLocalSingleJobLoops();

    const now = Date.now();
    const hasActiveBatch =
      Boolean(this.activeLoopPromise) ||
      this.state.status === "running" ||
      this.state.status === "pausing";

    if (hasActiveBatch) {
      this.state.status = "pausing";
      this.state.notice = notice;
      this.state.updatedAt = now;
    } else if (this.state.batchId) {
      this.state.notice = notice;
      this.state.updatedAt = now;
    }

    this.wakeBatchLoop();

    void this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt: now,
      resumeRequestedAt: null,
      pauseAllSingleJobsAt: now,
      updatedAt: now,
    }).catch(() => {});

    if (hasActiveBatch || this.state.batchId) {
      void this.persistState().catch(() => {});
    }
  }

  private appendItemLog(entry: HeadlessBatchItemState, line: string): void {
    const stamped = `[${new Date().toLocaleTimeString("en-US", { hour12: false })}] ${line}`;
    entry.logs = [...entry.logs.slice(-(MAX_ITEM_LOGS - 1)), stamped];
    entry.updatedAt = Date.now();
  }

  private mergeJobLogs(entry: HeadlessBatchItemState, jobLogs: string[]): void {
    if (!Array.isArray(jobLogs) || jobLogs.length === 0) return;
    entry.logs = jobLogs.slice(-MAX_ITEM_LOGS);
  }

  private normalizeLoadedWorkerState(parsed: any): HeadlessWorkerState | null {
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items)) {
      return null;
    }
    const activeItemIds: string[] = Array.isArray(parsed.activeItemIds)
      ? parsed.activeItemIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
      : typeof parsed.activeItemId === "string" && parsed.activeItemId
        ? [parsed.activeItemId]
        : [];
    const skipRequestedItemIds: string[] = Array.isArray(parsed.skipRequestedItemIds)
      ? parsed.skipRequestedItemIds.filter(
          (id: unknown): id is string => typeof id === "string" && id.length > 0,
        )
      : typeof parsed.skipRequestedItemId === "string" && parsed.skipRequestedItemId
        ? [parsed.skipRequestedItemId]
        : [];
    return {
      version: 1,
      batchId: typeof parsed.batchId === "string" ? parsed.batchId : null,
      mode: parsed.mode === "reimport" ? "reimport" : "import",
      status:
        parsed.status === "running" ||
        parsed.status === "pausing" ||
        parsed.status === "paused" ||
        parsed.status === "completed" ||
        parsed.status === "failed"
          ? parsed.status
          : "idle",
      startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : null,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      finishedAt: typeof parsed.finishedAt === "number" ? parsed.finishedAt : null,
      ...(typeof parsed.startedByUid === "string" ? { startedByUid: parsed.startedByUid } : {}),
      ownerInstanceId:
        typeof parsed.ownerInstanceId === "string" && parsed.ownerInstanceId
          ? parsed.ownerInstanceId
          : null,
      ownerHeartbeatAt:
        typeof parsed.ownerHeartbeatAt === "number" && Number.isFinite(parsed.ownerHeartbeatAt)
          ? parsed.ownerHeartbeatAt
          : null,
      activeItemId: activeItemIds[0] ?? null,
      activeItemIds,
      skipRequestedItemId: skipRequestedItemIds[0] ?? null,
      skipRequestedItemIds,
      notice: typeof parsed.notice === "string" ? parsed.notice : null,
      settings: normalizeHeadlessSettings(parsed.settings),
      items: parsed.items.filter(
        (entry: any) =>
          entry &&
          typeof entry === "object" &&
          entry.item &&
          typeof entry.item === "object" &&
          typeof entry.item.id === "string",
      ),
    };
  }

  private normalizeLoadedControlSignal(parsed: any): HeadlessWorkerControlSignal | null {
    if (!parsed || typeof parsed !== "object") return null;
    return {
      batchId: typeof parsed.batchId === "string" ? parsed.batchId : null,
      pauseRequestedAt:
        typeof parsed.pauseRequestedAt === "number" ? parsed.pauseRequestedAt : null,
      resumeRequestedAt:
        typeof parsed.resumeRequestedAt === "number" ? parsed.resumeRequestedAt : null,
      pauseAllSingleJobsAt:
        typeof parsed.pauseAllSingleJobsAt === "number" ? parsed.pauseAllSingleJobsAt : null,
      prunedItemIds: Array.isArray(parsed.prunedItemIds)
        ? parsed.prunedItemIds.filter(
            (id: unknown): id is string => typeof id === "string" && id.length > 0,
          )
        : [],
      disallowReimportAt:
        typeof parsed.disallowReimportAt === "number" ? parsed.disallowReimportAt : null,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  }

  private async readStateFromLegacyS3(): Promise<HeadlessWorkerState | null> {
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return null;
    try {
      const resp = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: HEADLESS_WORKER_STATE_S3_KEY,
        }),
      );
      const bodyStr = await resp.Body?.transformToString("utf8");
      if (!bodyStr) return null;
      return this.normalizeLoadedWorkerState(JSON.parse(bodyStr));
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      console.warn("[HeadlessImportWorker] Failed to read state from S3:", err?.message || err);
      return null;
    }
  }

  private async readStateFromS3(): Promise<HeadlessWorkerState | null> {
    if (this.isDistributedModeEnabled()) {
      try {
        const neonState = await this.distributedStore.readBatchState<any>();
        const normalized = this.normalizeLoadedWorkerState(neonState);
        if (normalized) {
          this.neonStateBackfilledFromS3 = true;
          return normalized;
        }
        if (!this.neonStateBackfilledFromS3) {
          this.neonStateBackfilledFromS3 = true;
          const legacy = await this.readStateFromLegacyS3();
          if (legacy) {
            await this.distributedStore.writeBatchState(legacy).catch(() => {});
            console.log(
              `[HeadlessImportWorker] Backfilled batch state (${legacy.batchId || "idle"}) from S3 into Neon.`,
            );
            return legacy;
          }
        }
        return null;
      } catch (err: any) {
        console.warn(
          "[HeadlessImportWorker] Failed to read state from Neon, falling back to S3:",
          err?.message || err,
        );
      }
    }
    return this.readStateFromLegacyS3();
  }

  private async readControlSignalFromLegacyS3(): Promise<HeadlessWorkerControlSignal | null> {
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return null;
    try {
      const resp = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: HEADLESS_WORKER_CONTROL_S3_KEY,
        }),
      );
      const bodyStr = await resp.Body?.transformToString("utf8");
      if (!bodyStr) return null;
      return this.normalizeLoadedControlSignal(JSON.parse(bodyStr));
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      return null;
    }
  }

  private async readControlSignalFromS3(): Promise<HeadlessWorkerControlSignal | null> {
    if (this.isDistributedModeEnabled()) {
      try {
        const neonControl = await this.distributedStore.readBatchControl();
        const normalized = this.normalizeLoadedControlSignal(neonControl);
        if (normalized) {
          this.neonControlBackfilledFromS3 = true;
          return normalized;
        }
        if (!this.neonControlBackfilledFromS3) {
          this.neonControlBackfilledFromS3 = true;
          const legacy = await this.readControlSignalFromLegacyS3();
          if (legacy) {
            await this.distributedStore.writeBatchControl(legacy).catch(() => {});
            return legacy;
          }
        }
        return null;
      } catch (err: any) {
        console.warn(
          "[HeadlessImportWorker] Failed to read control signal from Neon, falling back to S3:",
          err?.message || err,
        );
      }
    }
    return this.readControlSignalFromLegacyS3();
  }

  private async writeControlSignalToS3(signal: HeadlessWorkerControlSignal): Promise<void> {
    if (this.isDistributedModeEnabled()) {
      try {
        await this.distributedStore.writeBatchControl(signal);
        this.neonControlBackfilledFromS3 = true;
        return;
      } catch (err: any) {
        console.warn(
          "[HeadlessImportWorker] Failed to persist control signal to Neon, falling back to S3:",
          err?.message || err,
        );
      }
    }
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return;
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: HEADLESS_WORKER_CONTROL_S3_KEY,
          Body: JSON.stringify(signal),
          ContentType: "application/json",
        }),
      );
    } catch (err: any) {
      console.warn(
        "[HeadlessImportWorker] Failed to persist control signal to S3:",
        err?.message || err,
      );
    }
  }

  private isControlSignalPausing(
    control: HeadlessWorkerControlSignal | null,
    batchId: string | null,
  ): boolean {
    if (!control || !control.pauseRequestedAt) return false;
    if (control.resumeRequestedAt && control.resumeRequestedAt >= control.pauseRequestedAt) {
      return false;
    }
    if (control.batchId && batchId && control.batchId !== batchId) {
      return false;
    }
    return true;
  }

  private stopAllLocalSingleJobLoops(): string[] {
    const stopped: string[] = [];
    for (const jobId of this.singleJobLoops.keys()) {
      this.singleJobStopRequested.add(jobId);
      stopped.push(jobId);
    }
    return stopped;
  }

  private async ensureStateLoaded(
    forceRefresh = false,
    bypassFreshness = false,
  ): Promise<HeadlessWorkerState> {
    if (this.stateLoadedFromS3 && (!forceRefresh || Boolean(this.activeLoopPromise))) {
      return this.state;
    }
    if (
      !bypassFreshness &&
      this.stateLoadedFromS3 &&
      Date.now() - this.lastStateLoadedAt < 1500
    ) {
      return this.state;
    }
    if (!bypassFreshness && this.stateLoadInFlight) {
      return this.stateLoadInFlight;
    }
    const loader = (async () => {
      try {
        const loaded = await this.readStateFromS3();
        if (loaded) {
          if (this.isDistributedModeEnabled() && loaded.batchId) {
            await this.mergeDistributedItemsIntoState(loaded, false);
          }
          this.state = loaded;
        }
        this.stateLoadedFromS3 = true;
        this.lastStateLoadedAt = Date.now();
        return this.state;
      } finally {
        if (this.stateLoadInFlight === loader) {
          this.stateLoadInFlight = null;
        }
      }
    })();
    this.stateLoadInFlight = loader;
    return loader;
  }

  private isOwnedByAnotherLiveInstance(state: HeadlessWorkerState = this.state): boolean {
    if (state.status !== "running" && state.status !== "pausing") return false;
    if (state.ownerInstanceId && state.ownerInstanceId === this.workerInstanceId) {
      return false;
    }
    const lastAliveAt = Math.max(state.ownerHeartbeatAt || 0, state.updatedAt || 0);
    if (lastAliveAt <= 0) return false;
    return Date.now() - lastAliveAt < WORKER_LEASE_TTL_MS;
  }

  private isRemotelyActive(): boolean {
    if (this.activeLoopPromise && !this.leaseLost) return true;
    return this.isOwnedByAnotherLiveInstance(this.state);
  }

  private async tryAcquireBatchLease(): Promise<boolean> {
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) {
      this.leaseLost = false;
      this.state.ownerInstanceId = this.workerInstanceId;
      this.state.ownerHeartbeatAt = Date.now();
      return true;
    }

    const remote = await this.readStateFromS3();
    if (remote && this.isOwnedByAnotherLiveInstance(remote)) {
      console.log(
        `[HeadlessImportWorker] Batch ${remote.batchId} is actively owned by ${remote.ownerInstanceId || "another instance"} — skipping duplicate start on ${this.workerInstanceId}.`,
      );
      return false;
    }

    this.leaseLost = false;
    this.state.ownerInstanceId = this.workerInstanceId;
    this.state.ownerHeartbeatAt = Date.now();
    await this.persistState({ forceClaimLease: true });

    // Optimistic fencing pause so two containers booting simultaneously resolve to one winner
    await new Promise((resolve) => setTimeout(resolve, 450));

    const verified = await this.readStateFromS3();
    if (
      verified &&
      verified.ownerInstanceId &&
      verified.ownerInstanceId !== this.workerInstanceId
    ) {
      console.warn(
        `[HeadlessImportWorker] Lost optimistic batch lease race to ${verified.ownerInstanceId} — standing down on ${this.workerInstanceId}.`,
      );
      this.leaseLost = true;
      return false;
    }

    return true;
  }

  private isBookLockedByOther(
    keys: string[],
    ownerId: string,
  ): { ownerId: string; jobId?: string; title: string } | null {
    for (const key of keys) {
      const existing = this.activeBookLocks.get(key);
      if (existing && existing.ownerId !== ownerId) {
        return existing;
      }
    }
    return null;
  }

  private acquireBookLock(
    keys: string[],
    ownerId: string,
    title: string,
    jobId?: string,
  ): boolean {
    if (this.isBookLockedByOther(keys, ownerId)) {
      return false;
    }
    for (const key of keys) {
      this.activeBookLocks.set(key, { ownerId, jobId, title });
    }
    return true;
  }

  private releaseBookLock(ownerId: string): void {
    for (const [key, lock] of this.activeBookLocks.entries()) {
      if (lock.ownerId === ownerId) {
        this.activeBookLocks.delete(key);
      }
    }
  }

  private wakeBatchLoop(): void {
    if (this.loopWakeResolvers.length === 0) return;
    const pending = this.loopWakeResolvers.splice(0);
    for (const resolve of pending) {
      try {
        resolve();
      } catch {
        // ignore
      }
    }
  }

  private setActiveItemIds(ids: string[]): void {
    this.state.activeItemIds = ids;
    this.state.activeItemId = ids[0] ?? null;
  }

  private setSkipRequestedItemIds(ids: string[]): void {
    this.state.skipRequestedItemIds = ids;
    this.state.skipRequestedItemId = ids[0] ?? null;
  }

  private isItemSkipRequested(itemId: string): boolean {
    return (
      this.state.skipRequestedItemId === itemId ||
      this.state.skipRequestedItemIds.includes(itemId)
    );
  }

  private async syncExternalControlSignalsFromS3(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastControlSyncAt < CONTROL_SYNC_THROTTLE_MS) return;
    if (this.controlSyncInFlight) {
      await this.controlSyncInFlight;
      if (!force) return;
    }
    const syncPromise = (async () => {
      try {
        this.lastControlSyncAt = Date.now();
        const [control, remote] = await Promise.all([
          this.readControlSignalFromS3(),
          this.readStateFromS3(),
        ]);

        // Always honor the dedicated S3 control signal first (immune to state.json overwrite races)
        if (this.isControlSignalPausing(control, this.state.batchId)) {
          this.pauseRequested = true;
          if (this.state.status === "running") {
            this.state.status = "pausing";
            if (!this.quotaAutoPauseNotice) {
              this.state.notice =
                "Pause requested — stopping active books cleanly at next checkpoint…";
            }
          }
          this.stopAllLocalSingleJobLoops();
          this.wakeBatchLoop();
        }

        const prunedSetForBatch = new Set<string>(
          control &&
            (!control.batchId || !this.state.batchId || control.batchId === this.state.batchId) &&
            Array.isArray(control.prunedItemIds)
            ? control.prunedItemIds
            : [],
        );
        if (
          control &&
          control.disallowReimportAt &&
          (!control.batchId || !this.state.batchId || control.batchId === this.state.batchId)
        ) {
          if (this.state.mode === "reimport") {
            this.state.mode = "import";
          }
          for (const entry of this.state.items) {
            if (entry.item.mode === "reimport") {
              entry.item.mode = "import";
            }
          }
        }
        if (prunedSetForBatch.size > 0) {
          const prevLen = this.state.items.length;
          const nextSkips = new Set<string>(this.state.skipRequestedItemIds || []);
          for (const entry of this.state.items) {
            if (prunedSetForBatch.has(entry.item.id)) {
              nextSkips.add(entry.item.id);
              if (entry.jobId && this.singleJobLoops.has(entry.jobId)) {
                this.singleJobStopRequested.add(entry.jobId);
              }
            }
          }
          this.state.items = this.state.items.filter((e) => !prunedSetForBatch.has(e.item.id));
          if (this.state.items.length !== prevLen) {
            this.setActiveItemIds(
              (this.state.activeItemIds || []).filter((id) => !prunedSetForBatch.has(id)),
            );
            this.setSkipRequestedItemIds(Array.from(nextSkips));
            this.wakeBatchLoop();
          }
        }

        if (!remote) return;

        // In single-leader S3 mode, yield if another live instance owns the batch lease.
        // In distributed Neon mode, multiple containers intentionally share the same running batch!
        if (
          !this.isDistributedModeEnabled() &&
          remote.ownerInstanceId &&
          remote.ownerInstanceId !== this.workerInstanceId &&
          Date.now() - Math.max(remote.ownerHeartbeatAt || 0, remote.updatedAt || 0) <
            WORKER_LEASE_TTL_MS
        ) {
          console.warn(
            `[HeadlessImportWorker] Detected live batch lease owned by ${remote.ownerInstanceId}; yielding worker loop on ${this.workerInstanceId}.`,
          );
          this.leaseLost = true;
          this.pauseRequested = true;
          this.wakeBatchLoop();
          return;
        }

        if (remote.batchId !== this.state.batchId) {
          this.leaseLost = true;
          this.pauseRequested = true;
          this.wakeBatchLoop();
          return;
        }

        if (remote.status === "pausing" || remote.status === "paused") {
          this.pauseRequested = true;
          if (this.state.status === "running") {
            this.state.status = "pausing";
          }
          this.stopAllLocalSingleJobLoops();
          this.wakeBatchLoop();
        }
        const mergedSkips = new Set<string>(this.state.skipRequestedItemIds || []);
        for (const sid of remote.skipRequestedItemIds || []) {
          mergedSkips.add(sid);
        }
        if (remote.skipRequestedItemId) mergedSkips.add(remote.skipRequestedItemId);
        if (mergedSkips.size !== (this.state.skipRequestedItemIds?.length || 0)) {
          this.setSkipRequestedItemIds(Array.from(mergedSkips));
        }

        // Merge newly appended items or externally retried failed/skipped items from another container
        const localById = new Map(this.state.items.map((e) => [e.item.id, e]));
        let itemsChanged = false;
        for (const remoteEntry of remote.items || []) {
          if (prunedSetForBatch.has(remoteEntry.item.id)) continue;
          const localEntry = localById.get(remoteEntry.item.id);
          if (!localEntry) {
            this.state.items.push(remoteEntry);
            localById.set(remoteEntry.item.id, remoteEntry);
            itemsChanged = true;
          } else if (
            (localEntry.status === "failed" || localEntry.status === "skipped") &&
            (remoteEntry.status === "pending" || remoteEntry.status === "paused") &&
            remoteEntry.updatedAt > localEntry.updatedAt
          ) {
            localEntry.status = remoteEntry.status;
            localEntry.error = null;
            localEntry.statusMessage = remoteEntry.statusMessage;
            localEntry.updatedAt = remoteEntry.updatedAt;
            itemsChanged = true;
          }
        }
        if (itemsChanged) {
          this.wakeBatchLoop();
        }

        if (remote.settings) {
          const prevConcurrency = this.state.settings.concurrency;
          this.state.settings = normalizeHeadlessSettings(remote.settings, this.state.settings);
          if (this.state.settings.concurrency > prevConcurrency) {
            this.wakeBatchLoop();
          }
        }
      } finally {
        if (this.controlSyncInFlight === syncPromise) {
          this.controlSyncInFlight = null;
        }
      }
    })();
    this.controlSyncInFlight = syncPromise;
    await syncPromise;
  }

  private persistState(opts?: {
    forceClaimLease?: boolean;
    batchLevelWrite?: boolean;
  }): Promise<void> {
    if (this.leaseLost && !opts?.forceClaimLease) {
      return this.saveChain;
    }
    const now = Date.now();
    // Never revert "pausing" back to "running" once a pause has been requested
    if (this.pauseRequested && this.state.status === "running") {
      this.state.status = "pausing";
    }
    this.state.updatedAt = now;
    if (opts?.forceClaimLease || (this.activeLoopPromise && !this.leaseLost)) {
      this.state.ownerInstanceId = this.workerInstanceId;
      this.state.ownerHeartbeatAt = now;
    }

    const distributedItemOnlyWrite =
      this.isDistributedModeEnabled() &&
      Boolean(this.state.batchId) &&
      Boolean(this.activeLoopPromise) &&
      !opts?.forceClaimLease &&
      !opts?.batchLevelWrite;

    if (this.persistQueued && !opts?.batchLevelWrite && !opts?.forceClaimLease) {
      return this.saveChain;
    }
    this.persistQueued = true;
    this.saveChain = this.saveChain
      .catch(() => {})
      .then(async () => {
        this.persistQueued = false;
        if (this.leaseLost && !opts?.forceClaimLease) return;

        if (this.isDistributedModeEnabled()) {
          // Always flush fenced per-item updates for books owned by this container
          if (this.state.batchId && this.localOwnedItemIds.size > 0) {
            const ownedIds = Array.from(this.localOwnedItemIds);
            for (const itemId of ownedIds) {
              if (this.lostItemLeases.has(itemId)) continue;
              const entry = this.state.items.find((e) => e.item.id === itemId);
              if (!entry) continue;
              try {
                const renewed = await this.distributedStore.renewHeadlessBatchItemLease({
                  batchId: this.state.batchId,
                  itemId,
                  ownerInstanceId: this.workerInstanceId,
                  leaseMs: WORKER_LEASE_TTL_MS,
                  entry,
                  bookLockKeys: buildBookLockKeys({
                    novelId: entry.publishedNovelId || entry.item.novelId,
                    title: entry.item.title,
                    author: entry.item.author,
                    jobId: entry.jobId,
                  }),
                });
                if (!renewed) {
                  this.lostItemLeases.add(itemId);
                }
              } catch (err: any) {
                console.warn(
                  `[HeadlessImportWorker] Failed to renew item lease for ${itemId}:`,
                  err?.message || err,
                );
              }
            }
          }

          // During an active distributed worker loop, do NOT clobber headless_batch_state
          // with stale snapshots of items owned by sibling containers.
          if (distributedItemOnlyWrite) {
            return;
          }

          try {
            await this.distributedStore.writeBatchState(this.state);
            this.neonStateBackfilledFromS3 = true;
            return;
          } catch (err: any) {
            console.error(
              "[HeadlessImportWorker] Failed to persist state to Neon, falling back to S3:",
              err?.message || err,
            );
          }
        }
        const s3 = this.deps.getS3Client();
        const bucket = this.deps.getS3Bucket();
        if (!s3 || !bucket) return;
        const snapshotJson = JSON.stringify(this.state);
        try {
          await s3.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: HEADLESS_WORKER_STATE_S3_KEY,
              Body: snapshotJson,
              ContentType: "application/json",
            }),
          );
        } catch (err: any) {
          console.error(
            "[HeadlessImportWorker] Failed to persist state to S3:",
            err?.message || err,
          );
        }
      });
    return this.saveChain;
  }

  private buildBatchHistoryEntry(state: HeadlessWorkerState): HeadlessBatchHistoryEntry | null {
    if (!state.batchId || state.items.length === 0) return null;
    let completedCount = 0;
    let awaitingReviewCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let pausedOrPendingCount = 0;
    let totalCostUsd = 0;

    const validStateItems = (state.items || []).filter(
      (e) => e && e.item && typeof e.item.id === "string",
    );
    const items: HeadlessBatchHistoryItemSummary[] = validStateItems.map((e) => {
      if (e.status === "completed") completedCount++;
      else if (e.status === "awaiting_review") awaitingReviewCount++;
      else if (e.status === "failed") failedCount++;
      else if (e.status === "skipped") skippedCount++;
      else pausedOrPendingCount++;
      totalCostUsd += Number(e.actualCostUsd || 0);
      return {
        itemId: e.item.id,
        ...(e.item.queueItemId ? { queueItemId: e.item.queueItemId } : {}),
        ...(e.jobId ? { jobId: e.jobId } : {}),
        ...(e.publishedNovelId || e.item.novelId
          ? { novelId: e.publishedNovelId || e.item.novelId }
          : {}),
        title: e.item.title || "Untitled",
        author: e.item.author || "Unknown Author",
        mode: e.item.mode || "import",
        status: e.status,
        statusMessage: e.statusMessage || "",
        progressPercent: Number(e.progressPercent || 0),
        actualCostUsd: Number(e.actualCostUsd || 0),
        ...(typeof e.completedChapters === "number"
          ? { completedChapters: e.completedChapters }
          : {}),
        ...(typeof e.totalChapters === "number" ? { totalChapters: e.totalChapters } : {}),
        error: e.error ?? null,
        ...(e.errorCategory
          ? { errorCategory: e.errorCategory }
          : e.status === "failed"
            ? { errorCategory: classifyImportErrorCategory(e.error, e.stage) }
            : {}),
        ...(e.retriedWithWebSearch ? { retriedWithWebSearch: true } : {}),
        ...(e.supersededByBatchId ? { supersededByBatchId: e.supersededByBatchId } : {}),
        ...(e.detachedReason ? { detachedReason: e.detachedReason } : {}),
        ...(e.publishedNovelId ? { publishedNovelId: e.publishedNovelId } : {}),
        updatedAt: e.updatedAt || Date.now(),
      };
    });

    return {
      batchId: state.batchId,
      mode: state.mode,
      status: state.status,
      startedAt: state.startedAt || state.updatedAt || Date.now(),
      updatedAt: state.updatedAt || Date.now(),
      finishedAt: state.finishedAt,
      totalItems: validStateItems.length,
      completedCount,
      awaitingReviewCount,
      failedCount,
      skippedCount,
      pausedOrPendingCount,
      totalCostUsd: Number(totalCostUsd.toFixed(4)),
      notice: state.notice,
      items,
    };
  }

  private async readBatchHistoryFromLegacyS3(): Promise<HeadlessBatchHistoryEntry[]> {
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return [];
    try {
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: HEADLESS_WORKER_BATCH_HISTORY_S3_KEY,
        }),
      );
      const text = await res.Body?.transformToString("utf-8");
      const parsed = text ? JSON.parse(text) : null;
      return Array.isArray(parsed?.batches)
        ? (parsed.batches as HeadlessBatchHistoryEntry[])
        : [];
    } catch (err: any) {
      if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
        console.warn("[HeadlessImportWorker] Failed to read batch history from S3:", err?.message || err);
      }
      return [];
    }
  }

  private async readBatchHistoryFromS3(forceRefresh = false): Promise<HeadlessBatchHistoryEntry[]> {
    if (
      !forceRefresh &&
      this.batchHistoryCache &&
      this.batchHistoryCache.expiresAt > Date.now()
    ) {
      return this.batchHistoryCache.batches;
    }
    if (this.batchHistoryInFlight) {
      return this.batchHistoryInFlight;
    }

    this.batchHistoryInFlight = (async () => {
      try {
        if (this.usingCustomDistributedStore) {
          return this.batchHistoryCache?.batches || [];
        }
        if (this.canCallDirectNeonAuxTables()) {
          let batches = await readHeadlessBatchHistoryFromNeon<HeadlessBatchHistoryEntry>(
            MAX_BATCH_HISTORY_ENTRIES,
          );
          if (batches.length === 0 && !this.neonHistoryBackfilledFromS3) {
            this.neonHistoryBackfilledFromS3 = true;
            const legacy = await this.readBatchHistoryFromLegacyS3();
            if (legacy.length > 0) {
              batches = legacy
                .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
                .slice(0, MAX_BATCH_HISTORY_ENTRIES);
              await replaceHeadlessBatchHistoryInNeon(batches).catch(() => {});
              console.log(
                `[HeadlessImportWorker] Backfilled ${batches.length} batch history entries from S3 into Neon.`,
              );
            }
          } else if (batches.length > 0) {
            this.neonHistoryBackfilledFromS3 = true;
          }
          this.batchHistoryCache = {
            expiresAt: Date.now() + 15_000,
            batches,
          };
          return batches;
        }
        const batches = await this.readBatchHistoryFromLegacyS3();
        this.batchHistoryCache = {
          expiresAt: Date.now() + 15_000,
          batches,
        };
        return batches;
      } catch (err: any) {
        console.warn("[HeadlessImportWorker] Failed to read batch history:", err?.message || err);
        return this.batchHistoryCache?.batches || [];
      } finally {
        this.batchHistoryInFlight = null;
      }
    })();
    return this.batchHistoryInFlight;
  }

  private async writeBatchHistoryList(batches: HeadlessBatchHistoryEntry[]): Promise<void> {
    const trimmed = [...batches]
      .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
      .slice(0, MAX_BATCH_HISTORY_ENTRIES);
    if (this.usingCustomDistributedStore) {
      this.batchHistoryCache = {
        expiresAt: Date.now() + 15_000,
        batches: trimmed,
      };
      return;
    }
    if (this.canCallDirectNeonAuxTables()) {
      await replaceHeadlessBatchHistoryInNeon(trimmed);
      this.neonHistoryBackfilledFromS3 = true;
      this.batchHistoryCache = {
        expiresAt: Date.now() + 15_000,
        batches: trimmed,
      };
      return;
    }
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return;
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: HEADLESS_WORKER_BATCH_HISTORY_S3_KEY,
        Body: JSON.stringify({ version: 1, updatedAt: Date.now(), batches: trimmed }),
        ContentType: "application/json",
      }),
    );
    this.batchHistoryCache = {
      expiresAt: Date.now() + 15_000,
      batches: trimmed,
    };
  }

  private async upsertBatchHistory(stateToRecord: HeadlessWorkerState): Promise<void> {
    const entry = this.buildBatchHistoryEntry(stateToRecord);
    if (!entry) return;
    try {
      if (this.usingCustomDistributedStore) {
        const cached = this.batchHistoryCache?.batches || [];
        const next = [entry, ...cached.filter((b) => b.batchId !== entry.batchId)]
          .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
          .slice(0, MAX_BATCH_HISTORY_ENTRIES);
        this.batchHistoryCache = {
          expiresAt: Date.now() + 15_000,
          batches: next,
        };
        return;
      }
      if (this.canCallDirectNeonAuxTables()) {
        await upsertHeadlessBatchHistoryInNeon(entry, MAX_BATCH_HISTORY_ENTRIES);
        this.neonHistoryBackfilledFromS3 = true;
        const cached = this.batchHistoryCache?.batches || [];
        const next = [entry, ...cached.filter((b) => b.batchId !== entry.batchId)]
          .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
          .slice(0, MAX_BATCH_HISTORY_ENTRIES);
        this.batchHistoryCache = {
          expiresAt: Date.now() + 15_000,
          batches: next,
        };
        return;
      }
      const existing = await this.readBatchHistoryFromS3(true);
      const filtered = existing.filter((b) => b.batchId !== entry.batchId);
      const next = [entry, ...filtered]
        .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
        .slice(0, MAX_BATCH_HISTORY_ENTRIES);
      await this.writeBatchHistoryList(next);
    } catch (err: any) {
      console.warn("[HeadlessImportWorker] Failed to save batch history:", err?.message || err);
    }
  }

  private reconcileTerminalBatchState(
    state: HeadlessWorkerState,
    options?: { allowRunning?: boolean },
  ): boolean {
    if (!state.batchId || !Array.isArray(state.items) || state.items.length === 0) {
      return false;
    }
    const isReconcilableStatus =
      state.status === "paused" ||
      state.status === "pausing" ||
      (Boolean(options?.allowRunning) && state.status === "running");
    if (!isReconcilableStatus) {
      return false;
    }
    const hasUnfinished = state.items.some(
      (e) =>
        e.status === "pending" ||
        e.status === "paused" ||
        e.status === "running" ||
        e.status === "resolving",
    );
    if (hasUnfinished) {
      return false;
    }
    const completed = state.items.filter((e) => e.status === "completed").length;
    const review = state.items.filter((e) => e.status === "awaiting_review").length;
    const failed = state.items.filter((e) => e.status === "failed").length;
    const now = Date.now();
    state.status = failed > 0 && completed === 0 && review === 0 ? "failed" : "completed";
    state.finishedAt = state.finishedAt || state.updatedAt || now;
    state.updatedAt = now;
    state.ownerInstanceId = null;
    state.ownerHeartbeatAt = null;
    state.activeItemIds = [];
    state.activeItemId = null;
    state.skipRequestedItemIds = [];
    state.notice = `Batch finished: ${completed} published${
      review > 0 ? `, ${review} awaiting review` : ""
    }${failed > 0 ? `, ${failed} failed` : ""}.`;
    return true;
  }

  private reconcileTerminalBatchHistoryEntry(batch: HeadlessBatchHistoryEntry): boolean {
    if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) {
      return false;
    }
    if (batch.status !== "paused" && batch.status !== "pausing") {
      return false;
    }
    const unfinishedCount = batch.items.filter(
      (i) =>
        i.status === "pending" ||
        i.status === "paused" ||
        i.status === "running" ||
        i.status === "resolving",
    ).length;
    if (unfinishedCount > 0) {
      return false;
    }
    const completedCount = batch.items.filter((i) => i.status === "completed").length;
    const awaitingReviewCount = batch.items.filter((i) => i.status === "awaiting_review").length;
    const failedCount = batch.items.filter((i) => i.status === "failed").length;
    const skippedCount = batch.items.filter((i) => i.status === "skipped").length;
    const now = Date.now();
    batch.completedCount = completedCount;
    batch.awaitingReviewCount = awaitingReviewCount;
    batch.failedCount = failedCount;
    batch.skippedCount = skippedCount;
    batch.pausedOrPendingCount = 0;
    batch.status =
      failedCount > 0 && completedCount === 0 && awaitingReviewCount === 0 ? "failed" : "completed";
    batch.finishedAt = batch.finishedAt || batch.updatedAt || now;
    batch.updatedAt = now;
    batch.notice = `Batch finished: ${completedCount} published${
      awaitingReviewCount > 0 ? `, ${awaitingReviewCount} awaiting review` : ""
    }${failedCount > 0 ? `, ${failedCount} failed` : ""}.`;
    return true;
  }

  public async getBatchHistory(forceRefresh = false): Promise<HeadlessBatchHistoryEntry[]> {
    await this.ensureStateLoaded(forceRefresh);
    if (
      !this.activeLoopPromise &&
      !this.isRemotelyActive() &&
      this.reconcileTerminalBatchState(this.state)
    ) {
      await this.persistState({ batchLevelWrite: true }).catch(() => {});
      await this.upsertBatchHistory(this.state).catch(() => {});
    }
    const archived = await this.readBatchHistoryFromS3(forceRefresh);
    let healedHistory = false;
    for (const batch of archived) {
      if (this.reconcileTerminalBatchHistoryEntry(batch)) {
        healedHistory = true;
      }
    }
    if (healedHistory) {
      await this.writeBatchHistoryList(archived).catch(() => {});
    }
    const current = this.buildBatchHistoryEntry(this.state);
    if (!current) return archived;
    const merged = [current, ...archived.filter((b) => b.batchId !== current.batchId)];
    return merged
      .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
      .slice(0, MAX_BATCH_HISTORY_ENTRIES);
  }

  public async getStatus(): Promise<HeadlessWorkerStatusResponse> {
    this.startInstanceHeartbeatAndDiscovery();
    await this.ensureStateLoaded(true);
    let effectiveState = this.state;
    const distributedMode = this.isDistributedModeEnabled();
    let liveWorkers: DistributedWorkerInstanceInfo[] | undefined;

    if (distributedMode) {
      // Read fresh authoritative cluster batch state (another container may have finalized/paused it)
      const remoteBatchRaw = await this.distributedStore
        .readBatchState<any>()
        .catch(() => null);
      const baseState = remoteBatchRaw
        ? this.normalizeLoadedWorkerState(remoteBatchRaw)
        : this.state;
      // Refresh authoritative per-item states across all containers (and reclaim stale leases)
      const clonedState: HeadlessWorkerState = {
        ...baseState,
        items: baseState.items.map((e) => ({ ...e })),
      };
      if (clonedState.batchId) {
        await this.mergeDistributedItemsIntoState(clonedState, true);
      }
      if (
        remoteBatchRaw &&
        clonedState.batchId === this.state.batchId &&
        clonedState.status !== "running" &&
        clonedState.status !== "pausing" &&
        !this.activeLoopPromise
      ) {
        this.state = {
          ...clonedState,
          items: clonedState.items.map((e) => ({ ...e })),
        };
      }
      effectiveState = clonedState;
      liveWorkers = await this.distributedStore
        .listLiveWorkerInstances(Math.max(60_000, this.distributedDiscoveryIntervalMs * 4))
        .catch(() => []);
    }

    if (effectiveState.status === "running") {
      if (this.pauseRequested) {
        effectiveState = { ...effectiveState, status: "pausing" };
      } else if (!this.activeLoopPromise) {
        const control = await this.readControlSignalFromS3().catch(() => null);
        if (this.isControlSignalPausing(control, effectiveState.batchId)) {
          effectiveState = {
            ...effectiveState,
            status: "pausing",
            notice:
              effectiveState.notice ||
              "Pause requested — stopping active books cleanly at next checkpoint…",
          };
        }
      }
    }

    const hasDistributedActiveItems =
      distributedMode &&
      (effectiveState.status === "running" || effectiveState.status === "pausing") &&
      effectiveState.items.some((e) => e.status === "running" || e.status === "resolving");

    // Auto-heal any batch stuck in paused/pausing (or idle running) when every item is already terminal,
    // or a batch stuck in pausing/paused with a stale "Pause requested" notice when no books are active.
    let healedActiveState = false;
    if (
      !this.activeLoopPromise &&
      !hasDistributedActiveItems &&
      this.reconcileTerminalBatchState(effectiveState, {
        allowRunning: !this.isRemotelyActive(),
      })
    ) {
      this.pauseRequested = false;
      healedActiveState = true;
    } else if (
      !this.activeLoopPromise &&
      !hasDistributedActiveItems &&
      effectiveState.batchId &&
      effectiveState.items.length > 0 &&
      (effectiveState.status === "paused" ||
        (effectiveState.status === "pausing" && !this.isRemotelyActive())) &&
      !effectiveState.items.some((e) => e.status === "running" || e.status === "resolving") &&
      (effectiveState.status === "pausing" ||
        Boolean(effectiveState.notice && effectiveState.notice.startsWith("Pause requested")))
    ) {
      const completed = effectiveState.items.filter((e) => e.status === "completed").length;
      const remaining = effectiveState.items.filter(
        (e) => e.status === "pending" || e.status === "paused",
      ).length;
      effectiveState.status = "paused";
      effectiveState.ownerInstanceId = null;
      effectiveState.ownerHeartbeatAt = null;
      effectiveState.activeItemIds = [];
      effectiveState.activeItemId = null;
      effectiveState.skipRequestedItemIds = [];
      effectiveState.notice = `Paused — ${completed} published, ${remaining} remaining.`;
      effectiveState.updatedAt = Date.now();
      this.pauseRequested = false;
      healedActiveState = true;
    }

    if (healedActiveState) {
      this.state = {
        ...effectiveState,
        items: effectiveState.items.map((e) => ({ ...e })),
      };
      await this.persistState({ batchLevelWrite: true }).catch(() => {});
      void this.upsertBatchHistory(this.state);
    }

    const now = Date.now();
    const effectiveMaxSlots = clampBatchConcurrency(effectiveState.settings.concurrency, 1);
    const localActiveSlots =
      this.localOwnedItemIds.size + this.singleJobLoops.size + this.activeChapterTaskCount;
    const workerMap = new Map<string, DistributedWorkerInstanceInfo>();
    for (const w of liveWorkers || []) {
      if (!w?.instanceId) continue;
      workerMap.set(w.instanceId, { ...w });
    }

    // Always include this serving instance with real-time in-memory slot counts (zero heartbeat lag).
    const existingSelf = workerMap.get(this.workerInstanceId);
    workerMap.set(this.workerInstanceId, {
      instanceId: this.workerInstanceId,
      hostname: existingSelf?.hostname || getWorkerHostname(),
      activeSlots: localActiveSlots,
      maxSlots: effectiveMaxSlots,
      activeBatchId:
        this.activeLoopPromise && effectiveState.batchId
          ? effectiveState.batchId
          : existingSelf?.activeBatchId ?? null,
      status: localActiveSlots > 0 ? "busy" : "ready",
      startedAt: existingSelf?.startedAt || this.workerStartedAt,
      lastHeartbeatAt: Math.max(now, existingSelf?.lastHeartbeatAt || 0),
    });

    // Cross-reference running/resolving batch items' ownerInstanceId so an instance actively
    // processing a book is reflected immediately even between periodic heartbeats.
    const ownedRunningByInstance = new Map<string, number>();
    for (const entry of effectiveState.items || []) {
      if (
        !entry.supersededByBatchId &&
        (entry.status === "running" || entry.status === "resolving") &&
        entry.ownerInstanceId
      ) {
        ownedRunningByInstance.set(
          entry.ownerInstanceId,
          (ownedRunningByInstance.get(entry.ownerInstanceId) || 0) + 1,
        );
      }
    }
    for (const [ownerId, ownedCount] of ownedRunningByInstance.entries()) {
      const existing = workerMap.get(ownerId);
      if (existing) {
        const mergedSlots = Math.max(existing.activeSlots, ownedCount);
        workerMap.set(ownerId, {
          ...existing,
          activeSlots: mergedSlots,
          status: mergedSlots > 0 ? "busy" : existing.status,
          activeBatchId: existing.activeBatchId || effectiveState.batchId,
        });
      } else {
        workerMap.set(ownerId, {
          instanceId: ownerId,
          hostname: "",
          activeSlots: ownedCount,
          maxSlots: effectiveMaxSlots,
          activeBatchId: effectiveState.batchId,
          status: "busy",
          startedAt: now,
          lastHeartbeatAt: now,
        });
      }
    }

    const enrichedWorkers = Array.from(workerMap.values()).sort(
      (a, b) =>
        b.activeSlots - a.activeSlots ||
        b.lastHeartbeatAt - a.lastHeartbeatAt ||
        a.instanceId.localeCompare(b.instanceId),
    );
    const activeWorkerCount = enrichedWorkers.filter(
      (w) => w.activeSlots > 0 || w.status === "busy",
    ).length;

    return {
      state: effectiveState,
      activeLoopRunning: this.isRemotelyActive() || hasDistributedActiveItems,
      activeSingleJobIds: Array.from(this.singleJobLoops.keys()),
      distributedMode,
      instanceId: this.workerInstanceId,
      liveWorkers: enrichedWorkers,
      liveWorkerCount: enrichedWorkers.length,
      activeWorkerCount,
    };
  }

  public isSingleJobBackgroundRunning(jobId: string): boolean {
    return this.singleJobLoops.has(jobId);
  }

  public isJobBackgroundRunning(jobId: string): boolean {
    if (this.singleJobLoops.has(jobId)) return true;
    const batchLive =
      Boolean(this.activeLoopPromise) ||
      this.isRemotelyActive() ||
      this.state.status === "running" ||
      this.state.status === "pausing";
    if (!batchLive) return false;
    return this.state.items.some(
      (entry) =>
        entry.jobId === jobId &&
        !entry.supersededByBatchId &&
        (entry.status === "running" || entry.status === "resolving"),
    );
  }

  public isBatchOwnedByAnotherLiveInstance(): boolean {
    return this.isOwnedByAnotherLiveInstance(this.state);
  }

  private deduplicateStateItems(): number {
    const items = this.state.items;
    if (items.length <= 1) return 0;

    const statusPriority: Record<HeadlessBatchItemStatus, number> = {
      completed: 0,
      running: 1,
      resolving: 2,
      awaiting_review: 3,
      paused: 4,
      pending: 5,
      failed: 6,
      skipped: 7,
    };

    const keySets = items.map((e) =>
      new Set(
        buildBookLockKeys({
          novelId: e.publishedNovelId || e.item.novelId,
          title: e.item.title,
          author: e.item.author,
          jobId: e.jobId,
        }),
      ),
    );

    // Union-Find grouping by shared book/job keys
    const n = items.length;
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
        for (const k of keySets[i]) {
          if (keySets[j].has(k)) {
            union(i, j);
            break;
          }
        }
      }
    }

    const groups = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const root = find(i);
      const arr = groups.get(root) || [];
      arr.push(i);
      groups.set(root, arr);
    }

    if (groups.size === n) return 0;

    const winningIndices = new Set<number>();
    for (const group of groups.values()) {
      if (group.length === 1) {
        winningIndices.add(group[0]);
        continue;
      }
      group.sort((ia, ib) => {
        const a = items[ia];
        const b = items[ib];
        const pd = statusPriority[a.status] - statusPriority[b.status];
        if (pd !== 0) return pd;
        const aCh = Number(a.completedChapters || 0);
        const bCh = Number(b.completedChapters || 0);
        if (bCh !== aCh) return bCh - aCh;
        if (b.progressPercent !== a.progressPercent) return b.progressPercent - a.progressPercent;
        const aJob = a.jobId ? 1 : 0;
        const bJob = b.jobId ? 1 : 0;
        if (bJob !== aJob) return bJob - aJob;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
      winningIndices.add(group[0]);
    }

    const removed = n - winningIndices.size;
    // Preserve original queue order of surviving items
    this.state.items = items.filter((_, idx) => winningIndices.has(idx));
    const survivingIds = new Set(this.state.items.map((e) => e.item.id));
    this.setActiveItemIds((this.state.activeItemIds || []).filter((id) => survivingIds.has(id)));
    this.setSkipRequestedItemIds(
      (this.state.skipRequestedItemIds || []).filter((id) => survivingIds.has(id)),
    );
    return removed;
  }

  public async rectifyBatchState(params: {
    scratchPlansByJobId: Map<
      string,
      {
        jobId: string;
        novelId: string;
        title: string;
        author: string;
        year?: string;
        sourceUrl?: string;
        isReimport?: boolean;
        status: string;
        stage: string;
        stageLabel: string;
        progressPercent: number;
        completedChapters: number;
        totalChapters: number;
        actualCostUsd: number;
        updatedAt: number;
      }
    >;
    survivingUnfinishedScratchPlans?: Array<{
      jobId: string;
      novelId: string;
      title: string;
      author: string;
      year?: string;
      sourceUrl?: string;
      isReimport?: boolean;
      status: string;
      stage: string;
      stageLabel: string;
      progressPercent: number;
      completedChapters: number;
      totalChapters: number;
      actualCostUsd: number;
      updatedAt: number;
    }>;
    findCanonicalScratchForBook: (criteria: {
      novelId?: string;
      title?: string;
      author?: string;
    }) => {
      jobId: string;
      novelId: string;
      title: string;
      author: string;
      year?: string;
      sourceUrl?: string;
      isReimport?: boolean;
      status: string;
      stage: string;
      stageLabel: string;
      progressPercent: number;
      completedChapters: number;
      totalChapters: number;
      actualCostUsd: number;
      updatedAt: number;
    } | null;
    completedNovelIds: Set<string>;
    liveRunningJobIds: Set<string>;
  }): Promise<{
    mergedDuplicateBatchItems: number;
    relinkedBatchItems: number;
    reconstructedBatchItems: number;
    resetStuckBatchItems: number;
    syncedCompletedBatchItems: number;
    dedupedHistoryItems: number;
    stateChanged: boolean;
    historyChanged: boolean;
    preBatchStateSnapshot: HeadlessWorkerState;
    preBatchHistorySnapshot: HeadlessBatchHistoryEntry[] | null;
  }> {
    await this.ensureStateLoaded(true);

    const preBatchStateSnapshot: HeadlessWorkerState = JSON.parse(
      JSON.stringify(this.state),
    );
    const s3ForSnap = this.deps.getS3Client();
    const bucketForSnap = this.deps.getS3Bucket();
    const preBatchHistoryRaw =
      isImportNeonReady() || (s3ForSnap && bucketForSnap)
        ? await this.readBatchHistoryFromS3()
        : null;
    const preBatchHistorySnapshot: HeadlessBatchHistoryEntry[] | null = preBatchHistoryRaw
      ? JSON.parse(JSON.stringify(preBatchHistoryRaw))
      : null;

    let stateChanged = false;
    const clampedConcurrency = clampBatchConcurrency(this.state.settings.concurrency, 1);
    if (this.state.settings.concurrency !== clampedConcurrency) {
      this.state.settings.concurrency = clampedConcurrency;
      stateChanged = true;
    }

    const mergedDuplicateBatchItems = this.deduplicateStateItems();
    if (mergedDuplicateBatchItems > 0) stateChanged = true;

    let relinkedBatchItems = 0;
    let reconstructedBatchItems = 0;
    let resetStuckBatchItems = 0;
    let syncedCompletedBatchItems = 0;

    const locallyActiveIds = new Set(this.activeLoopPromise ? this.state.activeItemIds || [] : []);

    for (const entry of this.state.items) {
      const linkedPlan = entry.jobId ? params.scratchPlansByJobId.get(entry.jobId) || null : null;
      const canonicalPlan =
        linkedPlan ||
        params.findCanonicalScratchForBook({
          novelId: entry.publishedNovelId || entry.item.novelId,
          title: entry.item.title,
          author: entry.item.author,
        });

      if (canonicalPlan) {
        if (entry.jobId !== canonicalPlan.jobId) {
          entry.jobId = canonicalPlan.jobId;
          relinkedBatchItems += 1;
          stateChanged = true;
        }
        entry.hasScratchCheckpoint = canonicalPlan.status !== "completed";
        if (entry.progressPercent !== canonicalPlan.progressPercent) {
          entry.progressPercent = canonicalPlan.progressPercent;
          stateChanged = true;
        }
        if ((entry.completedChapters || 0) !== canonicalPlan.completedChapters) {
          entry.completedChapters = canonicalPlan.completedChapters;
          stateChanged = true;
        }
        if (canonicalPlan.totalChapters > 0 && entry.totalChapters !== canonicalPlan.totalChapters) {
          entry.totalChapters = canonicalPlan.totalChapters;
          stateChanged = true;
        }
        if (entry.stage !== canonicalPlan.stage) {
          entry.stage = canonicalPlan.stage;
          entry.stageLabel = canonicalPlan.stageLabel;
          stateChanged = true;
        }
        if (canonicalPlan.actualCostUsd > (entry.actualCostUsd || 0)) {
          entry.actualCostUsd = canonicalPlan.actualCostUsd;
          stateChanged = true;
        }

        if (canonicalPlan.status === "completed" && entry.status !== "completed") {
          entry.status = "completed";
          entry.progressPercent = 100;
          entry.stage = "completed";
          entry.stageLabel = canonicalPlan.stageLabel || "Published to S3";
          entry.publishedNovelId = canonicalPlan.novelId;
          entry.error = null;
          entry.statusMessage =
            entry.item.mode === "reimport"
              ? "Reimported & published to S3"
              : "Imported & published to S3";
          syncedCompletedBatchItems += 1;
          stateChanged = true;
          continue;
        }
        if (canonicalPlan.status === "awaiting_review" && entry.status !== "awaiting_review") {
          entry.status = "awaiting_review";
          entry.stage = "awaiting_review";
          entry.stageLabel = canonicalPlan.stageLabel || "Ready at Review Gate";
          entry.statusMessage = "Ready at Review Gate — approve or inspect in Importer";
          entry.error = null;
          stateChanged = true;
          continue;
        }
      } else if (entry.jobId && entry.hasScratchCheckpoint !== false && entry.status !== "completed") {
        // Pointed to a scratch job that no longer exists in S3
        entry.hasScratchCheckpoint = false;
        entry.jobId = undefined;
        stateChanged = true;
      }

      // If a non-reimport item is already published in catalog/manifest.json with no active scratch, mark completed
      const cleanNovelId = (entry.publishedNovelId || entry.item.novelId || "").trim().toLowerCase();
      if (
        !canonicalPlan &&
        entry.status !== "completed" &&
        entry.item.mode !== "reimport" &&
        cleanNovelId &&
        params.completedNovelIds.has(cleanNovelId)
      ) {
        entry.status = "completed";
        entry.progressPercent = 100;
        entry.stage = "completed";
        entry.publishedNovelId = cleanNovelId;
        entry.error = null;
        entry.statusMessage = "Already published in cloud catalog";
        syncedCompletedBatchItems += 1;
        stateChanged = true;
        continue;
      }

      // Reset stuck running/resolving items that are not genuinely executing right now
      if (entry.status === "running" || entry.status === "resolving") {
        const isGenuinelyLive =
          locallyActiveIds.has(entry.item.id) ||
          Boolean(entry.jobId && params.liveRunningJobIds.has(entry.jobId));
        if (!isGenuinelyLive) {
          if (entry.jobId && canonicalPlan) {
            entry.status = "paused";
            entry.statusMessage = `Paused at ${canonicalPlan.stageLabel || entry.stageLabel || "checkpoint"} (rectified)`;
          } else {
            entry.status = "pending";
            entry.statusMessage = "Queued for server worker (rectified)";
          }
          entry.error = null;
          resetStuckBatchItems += 1;
          stateChanged = true;
        }
      }
    }

    // Bottom-up reconstruction: add any surviving unfinished S3 scratch workspace missing from state.items
    const survivingUnfinished = params.survivingUnfinishedScratchPlans || [];
    if (survivingUnfinished.length > 0) {
      const coveredKeys = new Set<string>();
      for (const entry of this.state.items) {
        for (const k of buildBookLockKeys({
          novelId: entry.publishedNovelId || entry.item.novelId,
          title: entry.item.title,
          author: entry.item.author,
          jobId: entry.jobId,
        })) {
          coveredKeys.add(k);
        }
      }

      const now = Date.now();
      for (const plan of survivingUnfinished) {
        if (this.state.items.length >= MAX_BATCH_ITEMS) break;
        const planKeys = buildBookLockKeys({
          novelId: plan.novelId,
          title: plan.title,
          author: plan.author,
          jobId: plan.jobId,
        });
        if (planKeys.some((k) => coveredKeys.has(k))) continue;

        const reconstructedStatus: HeadlessBatchItemStatus =
          plan.status === "awaiting_review"
            ? "awaiting_review"
            : params.liveRunningJobIds.has(plan.jobId)
              ? "running"
              : "paused";

        this.state.items.push({
          item: {
            id: `recovered_${plan.jobId}`,
            mode: plan.isReimport ? "reimport" : "import",
            title: plan.title,
            author: plan.author,
            novelId: plan.novelId,
            ...(plan.year ? { year: plan.year } : {}),
            ...(plan.sourceUrl ? { sourceUrl: plan.sourceUrl } : {}),
          },
          status: reconstructedStatus,
          statusMessage:
            reconstructedStatus === "awaiting_review"
              ? "Ready at Review Gate — reconstructed from S3 scratch"
              : `Reconstructed from S3 scratch (${plan.completedChapters}/${plan.totalChapters} ch, ${plan.progressPercent}%)`,
          jobId: plan.jobId,
          hasScratchCheckpoint: true,
          stage: plan.stage,
          stageLabel: plan.stageLabel,
          progressPercent: plan.progressPercent,
          completedChapters: plan.completedChapters,
          totalChapters: plan.totalChapters,
          actualCostUsd: plan.actualCostUsd,
          error: null,
          logs: [
            `Reconstructed queue entry bottom-up from S3 scratch workspace ${plan.jobId} (${plan.completedChapters}/${plan.totalChapters} chapters verified in S3).`,
          ],
          updatedAt: plan.updatedAt || now,
        });
        for (const k of planKeys) coveredKeys.add(k);
        reconstructedBatchItems += 1;
        stateChanged = true;
      }

      if (reconstructedBatchItems > 0 && !this.state.batchId) {
        this.state.batchId = `batch_rectified_${now.toString(36)}`;
        this.state.startedAt = now;
        this.state.finishedAt = null;
        this.state.status = "paused";
        this.state.notice = `Reconstructed ${reconstructedBatchItems} book${reconstructedBatchItems === 1 ? "" : "s"} bottom-up from S3 scratch checkpoints.`;
        stateChanged = true;
      }
    }

    // Re-run dedupe in case relinking or reconstructing matched any book keys
    const postRelinkMerged = this.deduplicateStateItems();
    if (postRelinkMerged > 0) stateChanged = true;

    // Reconcile activeItemIds & batch-level status if no live loop is running
    const validActiveIds = this.state.items
      .filter((e) => e.status === "running" || e.status === "resolving")
      .map((e) => e.item.id);
    if (
      validActiveIds.length !== (this.state.activeItemIds?.length || 0) ||
      validActiveIds.some((id, idx) => this.state.activeItemIds[idx] !== id)
    ) {
      this.setActiveItemIds(validActiveIds);
      stateChanged = true;
    }

    if (!this.activeLoopPromise && !this.isOwnedByAnotherLiveInstance(this.state)) {
      if (this.state.ownerInstanceId || this.state.ownerHeartbeatAt) {
        this.state.ownerInstanceId = null;
        this.state.ownerHeartbeatAt = null;
        stateChanged = true;
      }
      if (this.state.status === "running" || this.state.status === "pausing") {
        if (this.state.items.length === 0) {
          this.state.status = "idle";
        } else {
          this.finalizeBatchStatus();
        }
        this.state.notice =
          "Queue reconstructed bottom-up from S3 scratch — stale active jobs reset cleanly with checkpoints preserved.";
        stateChanged = true;
      } else if (
        this.state.status === "paused" &&
        this.reconcileTerminalBatchState(this.state)
      ) {
        stateChanged = true;
      } else if (
        reconstructedBatchItems > 0 &&
        (this.state.status === "completed" || this.state.status === "idle" || this.state.status === "failed")
      ) {
        this.state.status = "paused";
        this.state.finishedAt = null;
        this.state.notice =
          "Queue reconstructed bottom-up from S3 scratch — click Resume to continue paused checkpoints.";
        stateChanged = true;
      }
    }

    if (stateChanged) {
      await this.persistState();
    }

    // Also deduplicate items and reconcile terminal paused batches inside historical batch-history records
    let dedupedHistoryItems = 0;
    let historyChanged = false;
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (isImportNeonReady() || (s3 && bucket)) {
      const history = preBatchHistoryRaw
        ? (JSON.parse(JSON.stringify(preBatchHistoryRaw)) as HeadlessBatchHistoryEntry[])
        : await this.readBatchHistoryFromS3();
      for (const batch of history) {
        if (Array.isArray(batch.items) && batch.items.length > 1) {
          const seenKeys = new Set<string>();
          const cleaned = [];
          for (const it of batch.items) {
            const keys = buildBookLockKeys({
              novelId: it.publishedNovelId || it.novelId,
              title: it.title,
              author: it.author,
              jobId: it.jobId,
            });
            if (keys.some((k) => seenKeys.has(k))) {
              dedupedHistoryItems += 1;
              historyChanged = true;
              continue;
            }
            for (const k of keys) seenKeys.add(k);
            cleaned.push(it);
          }
          batch.items = cleaned;
          batch.totalItems = cleaned.length;
        }
        if (this.reconcileTerminalBatchHistoryEntry(batch)) {
          historyChanged = true;
        }
      }
      if (historyChanged) {
        await this.writeBatchHistoryList(history).catch(() => {});
      }
    }

    return {
      mergedDuplicateBatchItems: mergedDuplicateBatchItems + postRelinkMerged,
      relinkedBatchItems,
      reconstructedBatchItems,
      resetStuckBatchItems,
      syncedCompletedBatchItems,
      dedupedHistoryItems,
      stateChanged,
      historyChanged,
      preBatchStateSnapshot,
      preBatchHistorySnapshot,
    };
  }

  public async restoreBatchSnapshot(params: {
    batchState?: HeadlessWorkerState | null;
    batchHistory?: HeadlessBatchHistoryEntry[] | null;
  }): Promise<{ restoredState: boolean; restoredHistory: boolean }> {
    await this.ensureStateLoaded(true);
    let restoredState = false;
    let restoredHistory = false;

    if (params.batchState) {
      this.state = JSON.parse(JSON.stringify(params.batchState));
      this.state.updatedAt = Date.now();
      await this.persistState();
      restoredState = true;
    }

    if (Array.isArray(params.batchHistory)) {
      const s3 = this.deps.getS3Client();
      const bucket = this.deps.getS3Bucket();
      if (isImportNeonReady() || (s3 && bucket)) {
        await this.writeBatchHistoryList(params.batchHistory);
        restoredHistory = true;
      }
    }

    return { restoredState, restoredHistory };
  }

  /**
   * Called once on server boot: checks S3 for an interrupted headless batch
   * and automatically resumes from the last S3 scratch checkpoint.
   */
  public async bootstrapAutoResume(): Promise<void> {
    try {
      this.startInstanceHeartbeatAndDiscovery();

      const state = await this.ensureStateLoaded(true);
      void this.publishWorkerHeartbeat();
      if (state.status !== "running" && state.status !== "pausing") return;

      // In distributed Neon mode, multiple containers safely share the same running batch!
      if (this.isDistributedModeEnabled() && state.batchId) {
        await this.distributedStore.reclaimStaleHeadlessBatchItems(state.batchId).catch(() => 0);
        const existingRows = await this.distributedStore
          .listHeadlessBatchItems<HeadlessBatchItemState>(state.batchId)
          .catch(() => []);
        // Backfill headless_batch_items if an older batch predated the distributed queue table
        if (existingRows.length === 0 && state.items.length > 0) {
          for (const entry of state.items) {
            if (entry.status === "resolving") {
              entry.status = "pending";
            } else if (entry.status === "running") {
              entry.status = entry.jobId && entry.hasScratchCheckpoint !== false ? "paused" : "pending";
            }
          }
          await this.distributedStore
            .seedHeadlessBatchItems({
              batchId: state.batchId,
              items: this.buildDistributedSeedPayload(state.items),
              replaceOtherBatches: true,
            })
            .catch(() => {});
        } else if (existingRows.length > 0) {
          await this.mergeDistributedItemsIntoState(state, false);
        }

        const control = await this.readControlSignalFromS3().catch(() => null);
        if (state.status === "pausing" || this.isControlSignalPausing(control, state.batchId)) {
          const anyActive = state.items.some(
            (e) => e.status === "running" || e.status === "resolving",
          );
          if (!anyActive) {
            state.status = "paused";
            state.ownerInstanceId = null;
            state.ownerHeartbeatAt = null;
            this.setActiveItemIds([]);
            this.setSkipRequestedItemIds([]);
            state.notice = "Paused cleanly before server restart.";
            await this.persistState({ batchLevelWrite: true });
          }
          return;
        }

        const hasRunnable = state.items.some(
          (e) => !e.supersededByBatchId && (e.status === "pending" || e.status === "paused"),
        );
        const hasActiveElsewhere = state.items.some(
          (e) => !e.supersededByBatchId && (e.status === "running" || e.status === "resolving"),
        );
        if (!hasRunnable && !hasActiveElsewhere) {
          this.finalizeBatchStatus();
          state.ownerInstanceId = null;
          state.ownerHeartbeatAt = null;
          await this.persistState({ batchLevelWrite: true });
          return;
        }
        if (hasRunnable) {
          this.pauseRequested = false;
          this.leaseLost = false;
          console.log(
            `[HeadlessImportWorker] Joining distributed batch ${state.batchId} (${state.items.length} items, concurrency=${state.settings.concurrency}) on ${this.workerInstanceId}.`,
          );
          this.ensureWorkerLoopRunning();
        }
        return;
      }

      // Single-leader S3 fallback: never hijack a batch actively owned by another live instance
      if (this.isOwnedByAnotherLiveInstance(state)) {
        console.log(
          `[HeadlessImportWorker] Skipping auto-resume on boot: batch ${state.batchId} is actively running on ${state.ownerInstanceId || "another live instance"}.`,
        );
        return;
      }

      if (state.status === "pausing") {
        const acquired = await this.tryAcquireBatchLease();
        if (!acquired) return;
        state.status = "paused";
        state.ownerInstanceId = null;
        state.ownerHeartbeatAt = null;
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        state.notice = "Paused cleanly before server restart.";
        await this.persistState({ forceClaimLease: false, batchLevelWrite: true });
        return;
      }

      const acquired = await this.tryAcquireBatchLease();
      if (!acquired) return;

      this.deduplicateStateItems();

      let recoveredCount = 0;
      for (const entry of state.items) {
        if (entry.status === "resolving") {
          entry.status = "pending";
          entry.statusMessage = "Server restarted during discovery — queued to retry";
          this.appendItemLog(entry, "Server restarted during source discovery — retrying.");
          recoveredCount++;
        } else if (entry.status === "running") {
          if (entry.jobId && entry.hasScratchCheckpoint !== false) {
            entry.status = "paused";
            entry.statusMessage = "Server restarted — resuming from S3 scratch checkpoint";
            this.appendItemLog(
              entry,
              `Server restarted — automatically resuming scratch job ${entry.jobId}.`,
            );
          } else {
            entry.status = "pending";
            entry.statusMessage = "Server restarted — restarting book";
            this.appendItemLog(entry, "Server restarted before S3 checkpoint — retrying.");
          }
          recoveredCount++;
        }
      }

      const hasRunnable = state.items.some(
        (e) => e.status === "pending" || e.status === "paused",
      );
      if (!hasRunnable) {
        this.finalizeBatchStatus();
        state.ownerInstanceId = null;
        state.ownerHeartbeatAt = null;
        await this.persistState({ batchLevelWrite: true });
        return;
      }

      this.setActiveItemIds([]);
      this.setSkipRequestedItemIds([]);
      state.notice =
        recoveredCount > 0
          ? "Resumed automatically after server restart from S3 checkpoints."
          : "Resumed headless batch worker from S3 state.";
      await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
      console.log(
        `[HeadlessImportWorker] Auto-resuming batch ${state.batchId} (${state.items.length} items, concurrency=${state.settings.concurrency}) on ${this.workerInstanceId}.`,
      );
      this.ensureWorkerLoopRunning();
    } catch (err: any) {
      console.error("[HeadlessImportWorker] bootstrapAutoResume failed:", err?.message || err);
    }
  }

  public async startBatch(params: {
    mode: BatchImportMode;
    items: unknown[];
    settings?: Partial<HeadlessBatchSettings>;
    startedByUid?: string;
    append?: boolean;
  }): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);

    const mode: BatchImportMode = params.mode === "reimport" ? "reimport" : "import";
    if (!Array.isArray(params.items) || params.items.length === 0) {
      const err: any = new Error("At least one book item is required to start a headless batch.");
      err.status = 400;
      throw err;
    }

    const sanitizedItems: BatchQueueItem[] = [];
    const seenIds = new Set<string>();
    const seenBookKeys = new Set<string>();
    let filteredAlreadyImportedCount = 0;
    const libraryBooks =
      mode === "import" && this.deps.listLibraryCatalogBooks
        ? await this.deps.listLibraryCatalogBooks(true).catch(() => [])
        : [];
    for (const raw of params.items.slice(0, MAX_BATCH_ITEMS)) {
      const clean = sanitizeBatchQueueItem(raw, mode);
      if (!clean || seenIds.has(clean.id)) continue;
      if (
        mode === "import" &&
        libraryBooks.length > 0 &&
        findLibraryMatchForBatchItem(
          {
            novelId: clean.novelId,
            title: clean.title,
            author: clean.author,
            wikidataId: clean.wikidataId,
            openLibraryWorkId: clean.openLibraryWorkId,
          },
          libraryBooks,
        )
      ) {
        filteredAlreadyImportedCount += 1;
        continue;
      }
      const itemBookKeys = buildBookLockKeys({
        novelId: clean.novelId,
        title: clean.title,
        author: clean.author,
      });
      if (itemBookKeys.some((k) => seenBookKeys.has(k))) continue;
      seenIds.add(clean.id);
      for (const k of itemBookKeys) seenBookKeys.add(k);
      sanitizedItems.push(clean);
    }

    if (sanitizedItems.length === 0) {
      const err: any = new Error(
        filteredAlreadyImportedCount > 0
          ? `All ${filteredAlreadyImportedCount} selected book${filteredAlreadyImportedCount === 1 ? " is" : "s are"} already imported in the library (nothing to import).`
          : "No valid book items provided.",
      );
      err.status = 400;
      throw err;
    }

    const now = Date.now();
    const normalizeBatchBookKey = (title?: string, author?: string): string =>
      `${String(title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()}|${String(author || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()}`;

    const buildItemStatesWithCheckpointLookup = async (
      itemsToQueue: BatchQueueItem[],
      excludeJobIds?: Set<string>,
    ): Promise<HeadlessBatchItemState[]> => {
      let matchedByItemId = new Map<string, HeadlessJobSnapshotLike>();
      if (this.deps.findRecoverableScratchJobsForItems && itemsToQueue.length > 0) {
        try {
          matchedByItemId = await this.deps.findRecoverableScratchJobsForItems(
            itemsToQueue.map((item) => ({
              itemId: item.id,
              novelId: item.novelId,
              title: item.title,
              author: item.author,
              isReimport: item.mode === "reimport",
            })),
            excludeJobIds,
          );
        } catch {
          // Fallback: processSingleBatchItem will still check per-item before discovery
        }
      }

      return itemsToQueue.map((item): HeadlessBatchItemState => {
        const existing = matchedByItemId.get(item.id);
        if (existing && existing.hasScratchCheckpoint && existing.status !== "completed") {
          return {
            item,
            status: "paused",
            statusMessage: `Queued to resume existing S3 checkpoint (${existing.stageLabel || existing.stage})`,
            jobId: existing.jobId,
            hasScratchCheckpoint: true,
            stage: existing.stage,
            stageLabel: existing.stageLabel,
            progressPercent: existing.progressPercent || 0,
            completedChapters: existing.completedChapters,
            totalChapters: existing.totalChapters,
            actualCostUsd: existing.actualCostUsd || 0,
            error: null,
            logs: [
              `Linked existing recoverable S3 checkpoint ${existing.jobId} (${existing.progressPercent}% complete) — resuming instead of starting a new import.`,
            ],
            updatedAt: now,
          };
        }
        return {
          item,
          status: "pending",
          statusMessage: "Queued for server worker",
          progressPercent: 0,
          actualCostUsd: 0,
          error: null,
          logs: [],
          updatedAt: now,
        };
      });
    };

    if (params.append && this.state.batchId && this.state.items.length > 0) {
      this.deduplicateStateItems();
      const existingClaimedJobIds = new Set(
        this.state.items.map((e) => e.jobId).filter((id): id is string => Boolean(id)),
      );

      const findExistingMatchingEntry = (it: BatchQueueItem): HeadlessBatchItemState | undefined => {
        const itKeys = new Set(
          buildBookLockKeys({
            novelId: it.novelId,
            title: it.title,
            author: it.author,
          }),
        );
        return this.state.items.find((e) => {
          if (e.item.id === it.id) return true;
          const eKeys = buildBookLockKeys({
            novelId: e.publishedNovelId || e.item.novelId,
            title: e.item.title,
            author: e.item.author,
            jobId: e.jobId,
          });
          return eKeys.some((k) => itKeys.has(k));
        });
      };

      let reenabledCount = 0;
      const filteredToAppend: BatchQueueItem[] = [];
      for (const it of sanitizedItems) {
        const existingMatch = findExistingMatchingEntry(it);
        if (existingMatch) {
          if (existingMatch.status === "failed" || existingMatch.status === "skipped") {
            existingMatch.status =
              existingMatch.jobId && existingMatch.hasScratchCheckpoint ? "paused" : "pending";
            existingMatch.error = null;
            existingMatch.statusMessage =
              existingMatch.jobId && existingMatch.hasScratchCheckpoint
                ? "Re-queued to resume from S3 checkpoint"
                : "Re-queued for server worker";
            existingMatch.updatedAt = now;
            reenabledCount += 1;
          }
          continue;
        }
        if (this.state.items.length + filteredToAppend.length >= MAX_BATCH_ITEMS) break;
        filteredToAppend.push(it);
      }

      const additions = await buildItemStatesWithCheckpointLookup(
        filteredToAppend,
        existingClaimedJobIds,
      );

      if (additions.length > 0) {
        this.state.items = [...this.state.items, ...additions];
      }
      this.deduplicateStateItems();
      const totalQueued = additions.length + reenabledCount;
      if (params.settings) {
        this.state.settings = normalizeHeadlessSettings(params.settings, this.state.settings);
      }
      if (this.isDistributedModeEnabled() && this.state.batchId) {
        await this.distributedStore
          .upsertHeadlessBatchItems({
            batchId: this.state.batchId,
            items: this.buildDistributedSeedPayload(this.state.items),
            onlyWhenUnleased: true,
          })
          .catch(() => {});
      }
      if (!this.activeLoopPromise && !this.isRemotelyActive() && this.state.status !== "running") {
        clearImportQuotaHalt();
        this.quotaAutoPauseNotice = null;
        this.pauseRequested = false;
        this.leaseLost = false;
        this.state.status = "running";
        this.state.finishedAt = null;
        this.state.notice = `Appended ${totalQueued} book${totalQueued === 1 ? "" : "s"} and resumed server worker.`;
        await this.writeControlSignalToS3({
          batchId: this.state.batchId,
          pauseRequestedAt: null,
          resumeRequestedAt: Date.now(),
          pauseAllSingleJobsAt: null,
          updatedAt: Date.now(),
        });
        await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
        this.ensureWorkerLoopRunning();
      } else {
        this.state.notice = `Appended ${totalQueued} book${totalQueued === 1 ? "" : "s"} to running server batch.`;
        await this.persistState({ batchLevelWrite: true });
        if (this.isDistributedModeEnabled() && !this.activeLoopPromise && this.state.status === "running") {
          this.ensureWorkerLoopRunning();
        }
        this.wakeBatchLoop();
      }
      return this.getStatus();
    }

    if (this.activeLoopPromise || this.isRemotelyActive()) {
      const err: any = new Error(
        "A headless batch is already running on the server. Pause it first or append items.",
      );
      err.status = 409;
      throw err;
    }

    if (this.state.batchId && this.state.items.length > 0) {
      await this.upsertBatchHistory(this.state);
    }

    const initialItems = await buildItemStatesWithCheckpointLookup(sanitizedItems);

    clearImportQuotaHalt();
    this.quotaAutoPauseNotice = null;
    this.pauseRequested = false;
    this.leaseLost = false;
    this.state = {
      version: 1,
      batchId: `batch_${now.toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      mode,
      status: "running",
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      startedByUid: params.startedByUid,
      ownerInstanceId: this.workerInstanceId,
      ownerHeartbeatAt: now,
      activeItemId: null,
      activeItemIds: [],
      skipRequestedItemId: null,
      skipRequestedItemIds: [],
      notice: null,
      settings: normalizeHeadlessSettings(params.settings),
      items: initialItems,
    };

    if (this.isDistributedModeEnabled() && this.state.batchId) {
      await this.distributedStore.seedHeadlessBatchItems({
        batchId: this.state.batchId,
        items: this.buildDistributedSeedPayload(initialItems),
        replaceOtherBatches: true,
      });
    }

    await this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt: null,
      resumeRequestedAt: now,
      pauseAllSingleJobsAt: null,
      updatedAt: now,
    });
    await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
    this.ensureWorkerLoopRunning();
    return this.getStatus();
  }

  public async pauseBatch(): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true, true);
    const now = Date.now();

    // 1. Always write the dedicated S3 control signal first so multi-instance Cloud Run workers
    //    see the pause request immediately and can NEVER clobber it via state.json heartbeats.
    await this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt: now,
      resumeRequestedAt: null,
      pauseAllSingleJobsAt: now,
      updatedAt: now,
    });

    // 2. Also stop any individual single-book background loops running on this container.
    this.stopAllLocalSingleJobLoops();

      if (this.activeLoopPromise || this.isRemotelyActive()) {
      this.pauseRequested = true;
      this.state.status = "pausing";
      this.state.notice =
        "Pause requested — stopping active books cleanly at their next checkpoint (S3 checkpoints preserved)…";
      await this.persistState({ batchLevelWrite: true });
      this.wakeBatchLoop();
    } else {
      // No live worker loop owns the lease (either idle, crashed container, or stale lease):
      // immediately transition any stuck running/resolving items and their S3 scratch plans to paused.
      this.pauseRequested = false;
      const stuckRunningEntries = this.state.items.filter(
        (e) => e.status === "running" || e.status === "resolving",
      );
      for (const entry of stuckRunningEntries) {
        entry.status = "paused";
        entry.statusMessage = "Paused by admin (S3 checkpoint preserved)";
        entry.updatedAt = now;
        if (entry.jobId) {
          await this.deps
            .cancelBookImportJob(
              entry.jobId,
              "Paused by admin in headless batch worker (S3 checkpoints preserved).",
            )
            .catch(() => {});
        }
      }
      if (this.isDistributedModeEnabled() && this.state.batchId && stuckRunningEntries.length > 0) {
        await this.distributedStore
          .upsertHeadlessBatchItems({
            batchId: this.state.batchId,
            items: this.buildDistributedSeedPayload(this.state.items),
            onlyWhenUnleased: false,
          })
          .catch(() => {});
      }
      if (
        this.state.status === "running" ||
        this.state.status === "pausing" ||
        stuckRunningEntries.length > 0
      ) {
        this.state.ownerInstanceId = null;
        this.state.ownerHeartbeatAt = null;
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        this.state.notice = "Batch paused (S3 checkpoints preserved).";
        this.finalizeBatchStatus();
        await this.persistState({ batchLevelWrite: true });
        void this.upsertBatchHistory(this.state);
      }
    }
    return this.getStatus();
  }

  public async resumeBatch(
    settingsPatch?: Partial<HeadlessBatchSettings>,
  ): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true, true);
    if (settingsPatch) {
      this.state.settings = normalizeHeadlessSettings(settingsPatch, this.state.settings);
    }

    // In single-leader S3 mode, never spawn a 2nd loop if another live server instance is running.
    // In distributed Neon mode, this container can join the running batch to claim remaining items!
    if (
      !this.isDistributedModeEnabled() &&
      !this.activeLoopPromise &&
      this.isOwnedByAnotherLiveInstance(this.state) &&
      this.state.status === "running"
    ) {
      if (settingsPatch) {
        await this.persistState({ batchLevelWrite: true });
      }
      return this.getStatus();
    }

    // For non-reimport batches, automatically prune any books that are already in the library before resuming
    if (this.state.mode !== "reimport" && this.deps.listLibraryCatalogBooks) {
      await this.pruneAlreadyImportedItems({
        disallowReimport: true,
        trigger: "runtime",
      }).catch(() => {});
    }

    const hasRunnable = this.state.items.some(
      (e) =>
        !e.supersededByBatchId && (e.status === "pending" || e.status === "paused"),
    );
    if (!hasRunnable) {
      if (this.reconcileTerminalBatchState(this.state, { allowRunning: !this.activeLoopPromise && !this.isRemotelyActive() })) {
        this.pauseRequested = false;
        await this.persistState({ batchLevelWrite: true });
        void this.upsertBatchHistory(this.state);
        return this.getStatus();
      }
      const err: any = new Error("No pending or paused books remain to resume in this batch.");
      err.status = 400;
      throw err;
    }
    const now = Date.now();
    clearImportQuotaHalt();
    this.quotaAutoPauseNotice = null;
    this.pauseRequested = false;
    this.leaseLost = false;
    this.state.status = "running";
    this.state.finishedAt = null;
    this.state.notice = null;
    if (this.isDistributedModeEnabled() && this.state.batchId) {
      await this.distributedStore
        .upsertHeadlessBatchItems({
          batchId: this.state.batchId,
          items: this.buildDistributedSeedPayload(this.state.items),
          onlyWhenUnleased: true,
        })
        .catch(() => {});
    }
    await this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt: null,
      resumeRequestedAt: now,
      pauseAllSingleJobsAt: null,
      updatedAt: now,
    });
    await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
    this.ensureWorkerLoopRunning();
    return this.getStatus();
  }

  public async updateSettings(
    settingsPatch: Partial<HeadlessBatchSettings>,
  ): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    const prevConcurrency = this.state.settings.concurrency;
    this.state.settings = normalizeHeadlessSettings(settingsPatch, this.state.settings);
    await this.persistState({ batchLevelWrite: true });
    if (this.activeLoopPromise && this.state.settings.concurrency > prevConcurrency) {
      this.wakeBatchLoop();
    }
    return this.getStatus();
  }

  public async skipItem(itemId?: string): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    const targetId = (itemId || this.state.activeItemIds[0] || this.state.activeItemId || "").trim();
    if (!targetId) {
      const err: any = new Error("No active or target item to skip.");
      err.status = 400;
      throw err;
    }
    const entry = this.state.items.find((e) => e.item.id === targetId);
    if (!entry) {
      const err: any = new Error("Batch item not found.");
      err.status = 404;
      throw err;
    }

    if (entry.supersededByBatchId) {
      return this.getStatus();
    }

    const isCurrentlyActive =
      this.state.activeItemIds.includes(targetId) || this.state.activeItemId === targetId;

    if (isCurrentlyActive && (this.activeLoopPromise || this.isRemotelyActive())) {
      const nextSkips = Array.from(new Set([...(this.state.skipRequestedItemIds || []), targetId]));
      this.setSkipRequestedItemIds(nextSkips);
      this.state.notice = `Skipping "${entry.item.title}" after the current step finishes…`;
      await this.persistState({ batchLevelWrite: true });
    } else if (entry.status === "pending" || entry.status === "paused" || entry.status === "failed") {
      entry.status = "skipped";
      entry.statusMessage = "Skipped by admin";
      entry.updatedAt = Date.now();
      this.appendItemLog(entry, "Skipped by admin.");
      if (this.canCallDirectNeonAuxTables() && this.state.mode !== "reimport" && !entry.jobId) {
        void markImportQueueMatchingBookQueuedInNeon({
          queueItemId: entry.item.queueItemId,
          title: entry.item.title,
          author: entry.item.author,
        }).catch(() => {});
      }
      if (this.isDistributedModeEnabled() && this.state.batchId) {
        await this.distributedStore
          .upsertHeadlessBatchItems({
            batchId: this.state.batchId,
            items: this.buildDistributedSeedPayload([entry]),
            onlyWhenUnleased: true,
          })
          .catch(() => {});
      }
      this.reconcileTerminalBatchState(this.state);
      await this.persistState({ batchLevelWrite: true });
      void this.upsertBatchHistory(this.state);
    }
    return this.getStatus();
  }

  public async retryFailed(itemId?: string): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    let resetCount = 0;
    const resetEntries: HeadlessBatchItemState[] = [];
    for (const entry of this.state.items) {
      const matchesTarget = itemId
        ? entry.item.id === itemId
        : entry.status === "failed";
      if (!matchesTarget) continue;
      if (entry.supersededByBatchId) {
        if (itemId) {
          const err: any = new Error(
            `This book was resumed in batch ${entry.supersededByBatchId} and can no longer be managed by the old batch.`,
          );
          err.status = 409;
          throw err;
        }
        continue;
      }
      if (entry.status !== "failed" && entry.status !== "skipped" && entry.status !== "paused") {
        continue;
      }
      entry.status = entry.jobId && entry.hasScratchCheckpoint ? "paused" : "pending";
      entry.error = null;
      entry.errorCategory = null;
      entry.statusMessage =
        entry.jobId && entry.hasScratchCheckpoint
          ? "Queued to resume from S3 checkpoint"
          : "Queued for retry";
      entry.updatedAt = Date.now();
      this.appendItemLog(entry, "Queued for retry by admin.");
      resetEntries.push(entry);
      resetCount++;
    }

    if (resetCount === 0) {
      const err: any = new Error("No failed items matched to retry.");
      err.status = 400;
      throw err;
    }

    if (this.isDistributedModeEnabled() && this.state.batchId && resetEntries.length > 0) {
      await this.distributedStore
        .upsertHeadlessBatchItems({
          batchId: this.state.batchId,
          items: this.buildDistributedSeedPayload(resetEntries),
          onlyWhenUnleased: true,
        })
        .catch(() => {});
    }

    // In single-leader S3 mode, save reset without hijacking a live remote leader
    if (
      !this.isDistributedModeEnabled() &&
      !this.activeLoopPromise &&
      this.isOwnedByAnotherLiveInstance(this.state)
    ) {
      this.state.notice = `Queued ${resetCount} book${resetCount === 1 ? "" : "s"} for retry on active server worker…`;
      await this.persistState({ batchLevelWrite: true });
      return this.getStatus();
    }

    const now = Date.now();
    clearImportQuotaHalt();
    this.quotaAutoPauseNotice = null;
    this.pauseRequested = false;
    this.leaseLost = false;
    this.state.status = "running";
    this.state.finishedAt = null;
    this.state.notice = `Retrying ${resetCount} book${resetCount === 1 ? "" : "s"}…`;
    await this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt: null,
      resumeRequestedAt: now,
      pauseAllSingleJobsAt: null,
      updatedAt: now,
    });
    await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
    this.ensureWorkerLoopRunning();
    return this.getStatus();
  }

  public async publishReviewItem(itemId: string): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    const entry = this.state.items.find((e) => e.item.id === itemId);
    if (!entry || !entry.jobId) {
      const err: any = new Error("Batch item or staged S3 job not found.");
      err.status = 404;
      throw err;
    }
    if (entry.supersededByBatchId) {
      const err: any = new Error(
        `This book was moved to batch ${entry.supersededByBatchId} and can no longer be managed by the old batch.`,
      );
      err.status = 409;
      throw err;
    }
    if (entry.status !== "awaiting_review") {
      const err: any = new Error("Book is not currently awaiting review.");
      err.status = 400;
      throw err;
    }

    entry.statusMessage = "Publishing staged book to S3 & catalog…";
    entry.updatedAt = Date.now();
    await this.persistState();

    try {
      const published = await this.runWithRetry(
        () => this.deps.publishBookImportJob(entry.jobId!),
        () => false,
        (msg) => {
          entry.statusMessage = msg;
          this.appendItemLog(entry, msg);
          void this.persistState();
        },
      );
      entry.status = "completed";
      entry.progressPercent = 100;
      entry.actualCostUsd = published.actualCostUsd || entry.actualCostUsd;
      entry.publishedNovelId = published.novelId;
      entry.publishedCatalogRecord = published.result?.record;
      entry.stage = "completed";
      entry.stageLabel = published.stageLabel;
      entry.error = null;
      entry.statusMessage =
        entry.item.mode === "reimport"
          ? "Reimported & published to S3"
          : "Imported & published to S3";
      this.mergeJobLogs(entry, published.logs);
      entry.updatedAt = Date.now();
      if (!this.activeLoopPromise) {
        this.finalizeBatchStatus();
      }
      await this.persistState();
      void this.upsertBatchHistory(this.state);
      return this.getStatus();
    } catch (err: any) {
      entry.error = err?.message || "Failed to publish staged book";
      entry.statusMessage = "Publish failed — retry or inspect in Importer";
      this.appendItemLog(entry, `Publish failed: ${entry.error}`);
      await this.persistState();
      throw err;
    }
  }

  public async markItemFirestoreSynced(jobId: string): Promise<void> {
    await this.ensureStateLoaded(true);
    const entry = this.state.items.find((e) => e.jobId === jobId);
    if (!entry || entry.firestoreSynced) return;
    entry.firestoreSynced = true;
    await this.persistState();
  }

  public async clearBatch(): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true, true);
    if (this.activeLoopPromise || this.isRemotelyActive()) {
      const err: any = new Error(
        "Cannot clear batch while the server worker is actively running. Pause it first.",
      );
      err.status = 409;
      throw err;
    }
    if (this.state.batchId && this.state.items.length > 0) {
      await this.upsertBatchHistory(this.state);
      if (this.state.mode !== "reimport") {
        for (const entry of this.state.items) {
          if (this.canCallDirectNeonAuxTables() && entry.status !== "completed" && !entry.jobId) {
            void markImportQueueMatchingBookQueuedInNeon({
              queueItemId: entry.item.queueItemId,
              title: entry.item.title,
              author: entry.item.author,
            }).catch(() => {});
          }
        }
      }
    }
    const clearedBatchId = this.state.batchId;
    this.pauseRequested = false;
    this.state = createEmptyWorkerState();
    if (this.isDistributedModeEnabled()) {
      await this.distributedStore.deleteHeadlessBatchItems(clearedBatchId).catch(() => {});
    }
    await this.writeControlSignalToS3({
      batchId: null,
      pauseRequestedAt: null,
      resumeRequestedAt: null,
      pauseAllSingleJobsAt: null,
      updatedAt: Date.now(),
    });
    await this.persistState({ batchLevelWrite: true });
    return this.getStatus();
  }

  private doesTargetMatchItemLike(
    target: InProcessTargetInput,
    candidate: {
      itemId?: string;
      jobId?: string;
      queueItemId?: string;
      novelId?: string;
      title?: string;
      author?: string;
    },
  ): boolean {
    if (target.jobId && candidate.jobId && target.jobId === candidate.jobId) return true;
    if (target.batchItemId && candidate.itemId && target.batchItemId === candidate.itemId) return true;
    if (target.queueItemId && candidate.queueItemId && target.queueItemId === candidate.queueItemId) {
      return true;
    }
    if (target.queueItemId && candidate.itemId && target.queueItemId === candidate.itemId) {
      return true;
    }
    const targetKeys = new Set(
      buildBookLockKeys({
        novelId: target.novelId,
        title: target.title,
        author: target.author,
        jobId: target.jobId,
      }),
    );
    const candKeys = buildBookLockKeys({
      novelId: candidate.novelId,
      title: candidate.title,
      author: candidate.author,
      jobId: candidate.jobId,
    });
    if (candKeys.some((k) => targetKeys.has(k))) return true;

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
    const targetAuthorNorm = normalizeBookLockText(target.author);
    const candAuthorNorm = normalizeBookLockText(candidate.author);
    if (placeholderAuthors.has(targetAuthorNorm) || placeholderAuthors.has(candAuthorNorm)) {
      const targetTitleNorm = normalizeBookLockText(target.title);
      const candTitleNorm = normalizeBookLockText(candidate.title);
      if (targetTitleNorm && candTitleNorm && targetTitleNorm === candTitleNorm) {
        return true;
      }
    }
    return false;
  }

  public async pauseSelectedItems(targets: InProcessTargetInput[]): Promise<{
    pausedCount: number;
    status: HeadlessWorkerStatusResponse;
  }> {
    await this.ensureStateLoaded(true, true);
    const now = Date.now();
    let pausedCount = 0;

    // 1. Stop any matching single-book background jobs & cancel their S3 scratch plan cleanly
    const handledJobIds = new Set<string>();
    for (const target of targets) {
      if (target.jobId && !handledJobIds.has(target.jobId)) {
        handledJobIds.add(target.jobId);
        if (this.singleJobLoops.has(target.jobId)) {
          this.singleJobStopRequested.add(target.jobId);
        }
        const cancelled = await this.deps
          .cancelBookImportJob(
            target.jobId,
            "Paused by admin via batch pause (S3 checkpoint preserved).",
          )
          .catch(() => null);
        if (cancelled) pausedCount += 1;
      }
    }

    // 2. Pause matching entries in the active headless batch
    let matchedBatchEntries = 0;
    for (const entry of this.state.items) {
      if (entry.supersededByBatchId) continue;
      const matches = targets.some((t) =>
        this.doesTargetMatchItemLike(t, {
          itemId: entry.item.id,
          jobId: entry.jobId,
          queueItemId: entry.item.queueItemId,
          novelId: entry.publishedNovelId || entry.item.novelId,
          title: entry.item.title,
          author: entry.item.author,
        }),
      );
      if (!matches) continue;
      if (entry.status === "running" || entry.status === "resolving") {
        matchedBatchEntries += 1;
        this.pauseItemIds.add(entry.item.id);
        if (entry.jobId && !handledJobIds.has(entry.jobId)) {
          handledJobIds.add(entry.jobId);
          await this.deps
            .cancelBookImportJob(
              entry.jobId,
              "Paused by admin via batch pause (S3 checkpoint preserved).",
            )
            .catch(() => {});
        }
        if (!this.activeLoopPromise && !this.isRemotelyActive()) {
          entry.status = "paused";
          entry.statusMessage = "Paused by admin (S3 checkpoint preserved)";
          entry.updatedAt = now;
        } else {
          entry.statusMessage = "Pausing at next checkpoint (batch pause)…";
          entry.updatedAt = now;
        }
        this.appendItemLog(entry, "Pause requested by admin (batch pause).");
        pausedCount += 1;
      } else if (entry.status === "pending") {
        matchedBatchEntries += 1;
        entry.status = "paused";
        entry.statusMessage = "Paused by admin";
        entry.updatedAt = now;
        this.appendItemLog(entry, "Paused by admin before starting.");
        pausedCount += 1;
      }
    }

    if (matchedBatchEntries > 0) {
      const anyUnpausedActiveOrPending = this.state.items.some(
        (e) =>
          !e.supersededByBatchId &&
          !this.pauseItemIds.has(e.item.id) &&
          (e.status === "running" || e.status === "resolving" || e.status === "pending"),
      );
      if (!anyUnpausedActiveOrPending && (this.activeLoopPromise || this.isRemotelyActive())) {
        await this.pauseBatch();
      } else {
        await this.persistState();
        void this.upsertBatchHistory(this.state);
        this.wakeBatchLoop();
      }
    }

    return {
      pausedCount,
      status: await this.getStatus(),
    };
  }

  public async detachTargetsFromBatches(
    targets: InProcessTargetInput[],
    opts: {
      newBatchId?: string;
      reason: string;
      skipAlreadyDetached?: boolean;
      skipActivelyRunning?: boolean;
    },
  ): Promise<{
    detachedFromBatchIds: string[];
    detachedCount: number;
    skippedRunningCount: number;
  }> {
    await this.ensureStateLoaded(true, true);
    const now = Date.now();
    const detachedBatchIds = new Set<string>();
    let detachedCount = 0;
    let skippedRunningCount = 0;

    // 1. Detach from current active state if it is a different batch
    let currentStateChanged = false;
    if (this.state.batchId && this.state.batchId !== opts.newBatchId) {
      for (const entry of this.state.items) {
        if (entry.status === "completed") continue;
        if (opts.skipAlreadyDetached && entry.status === "skipped") continue;
        const matches = targets.some((t) =>
          this.doesTargetMatchItemLike(t, {
            itemId: entry.item.id,
            jobId: entry.jobId,
            queueItemId: entry.item.queueItemId,
            novelId: entry.publishedNovelId || entry.item.novelId,
            title: entry.item.title,
            author: entry.item.author,
          }),
        );
        if (!matches) continue;
        if (opts.skipActivelyRunning) {
          const isActivelyRunningInBatch =
            (entry.status === "running" || entry.status === "resolving") &&
            (this.state.activeItemIds.includes(entry.item.id) ||
              (entry.jobId ? this.isJobBackgroundRunning(entry.jobId) : false));
          if (isActivelyRunningInBatch) {
            skippedRunningCount += 1;
            continue;
          }
        }
        entry.supersededByBatchId = opts.newBatchId || null;
        entry.detachedReason = opts.reason;
        entry.status = "skipped";
        entry.statusMessage = opts.newBatchId
          ? `Moved to batch ${opts.newBatchId} — no longer managed by this batch`
          : opts.reason;
        entry.updatedAt = now;
        this.appendItemLog(entry, entry.statusMessage);
        if (this.state.activeItemIds.includes(entry.item.id)) {
          this.setSkipRequestedItemIds(
            Array.from(new Set([...(this.state.skipRequestedItemIds || []), entry.item.id])),
          );
        }
        detachedBatchIds.add(this.state.batchId);
        detachedCount += 1;
        currentStateChanged = true;
      }
      if (currentStateChanged) {
        this.reconcileTerminalBatchState(this.state);
        await this.persistState({ batchLevelWrite: true });
        await this.upsertBatchHistory(this.state);
      }
    }

    // 2. Detach across all historical batches in Neon/S3 so old batches permanently mark ownership transfer
    const history = await this.readBatchHistoryFromS3(true);
    let historyChanged = false;
    for (const histBatch of history) {
      if (opts.newBatchId && histBatch.batchId === opts.newBatchId) continue;
      let batchModified = false;
      for (const histItem of histBatch.items || []) {
        if (histItem.status === "completed") continue;
        if (opts.skipAlreadyDetached && histItem.status === "skipped") continue;
        if (opts.newBatchId && histItem.supersededByBatchId === opts.newBatchId) continue;
        const matches = targets.some((t) =>
          this.doesTargetMatchItemLike(t, {
            itemId: histItem.itemId,
            jobId: histItem.jobId,
            queueItemId: histItem.queueItemId,
            novelId: histItem.publishedNovelId || histItem.novelId,
            title: histItem.title,
            author: histItem.author,
          }),
        );
        if (!matches) continue;
        if (
          opts.skipActivelyRunning &&
          histItem.jobId &&
          this.isJobBackgroundRunning(histItem.jobId)
        ) {
          skippedRunningCount += 1;
          continue;
        }
        histItem.supersededByBatchId = opts.newBatchId || histItem.supersededByBatchId || null;
        histItem.detachedReason = opts.reason;
        histItem.status = "skipped";
        histItem.statusMessage = opts.newBatchId
          ? `Moved to batch ${opts.newBatchId} — no longer managed by this batch`
          : opts.reason;
        histItem.updatedAt = now;
        detachedBatchIds.add(histBatch.batchId);
        detachedCount += 1;
        batchModified = true;
      }
      if (batchModified) {
        histBatch.updatedAt = now;
        histBatch.completedCount = histBatch.items.filter((i) => i.status === "completed").length;
        histBatch.awaitingReviewCount = histBatch.items.filter(
          (i) => i.status === "awaiting_review",
        ).length;
        histBatch.failedCount = histBatch.items.filter((i) => i.status === "failed").length;
        histBatch.skippedCount = histBatch.items.filter((i) => i.status === "skipped").length;
        histBatch.pausedOrPendingCount = histBatch.items.filter(
          (i) =>
            i.status === "paused" ||
            i.status === "pending" ||
            i.status === "running" ||
            i.status === "resolving",
        ).length;
        this.reconcileTerminalBatchHistoryEntry(histBatch);
        historyChanged = true;
      }
    }
    if (historyChanged) {
      await this.writeBatchHistoryList(history);
    }

    return {
      detachedFromBatchIds: Array.from(detachedBatchIds),
      detachedCount,
      skippedRunningCount,
    };
  }

  public async resumeSelectedIntoNewBatch(params: {
    targets: InProcessTargetInput[];
    startedByUid?: string;
    settings?: Partial<HeadlessBatchSettings>;
  }): Promise<{
    newBatchId: string;
    detachedFromBatchIds: string[];
    status: HeadlessWorkerStatusResponse;
  }> {
    await this.ensureStateLoaded(true, true);
    const targets = (params.targets || []).filter(
      (t) => t && typeof t.title === "string" && t.title.trim(),
    );
    if (targets.length === 0) {
      const err: any = new Error("Select at least one in-process book to resume.");
      err.status = 400;
      throw err;
    }

    const now = Date.now();
    const newBatchId = `batch_${now.toString(36)}_${crypto.randomBytes(3).toString("hex")}`;

    // 1. Stop any running single-book background loops for the selected jobs
    for (const t of targets) {
      if (t.jobId && this.singleJobLoops.has(t.jobId)) {
        this.singleJobStopRequested.add(t.jobId);
      }
    }

    // 2. Detach selected items from the currently active batch AND all historical batches
    //    so old batch runs can NEVER manage these resumed jobs again.
    const { detachedFromBatchIds } = await this.detachTargetsFromBatches(targets, {
      newBatchId,
      reason: `Resumed in new batch ${newBatchId}`,
    });

    // 3. Pause and archive any currently running old batch cleanly before starting the new batch
    if (this.state.batchId && this.state.items.length > 0) {
      if (this.activeLoopPromise || this.isRemotelyActive()) {
        this.pauseRequested = true;
        for (const oldEntry of this.state.items) {
          if (
            !oldEntry.supersededByBatchId &&
            (oldEntry.status === "running" || oldEntry.status === "resolving")
          ) {
            oldEntry.status = "paused";
            oldEntry.statusMessage = `Paused when new batch ${newBatchId} started (S3 checkpoint preserved)`;
            oldEntry.updatedAt = now;
            if (oldEntry.jobId) {
              await this.deps
                .cancelBookImportJob(
                  oldEntry.jobId,
                  `Paused because new batch ${newBatchId} started.`,
                )
                .catch(() => {});
            }
          }
        }
        this.state.status = "paused";
        this.state.ownerInstanceId = null;
        this.state.ownerHeartbeatAt = null;
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        this.state.notice = `Paused when selected jobs were resumed in new batch ${newBatchId}.`;
        this.wakeBatchLoop();
      }
      await this.upsertBatchHistory(this.state);
    }

    // 4. Advance generation so any previous loop exits cleanly without touching the new batch state
    this.batchGeneration += 1;
    this.pauseItemIds.clear();

    const anyReimport = targets.every((t) => t.mode === "reimport");
    const batchMode: BatchImportMode = anyReimport ? "reimport" : "import";
    const anySourceNotFound = targets.some(
      (t) =>
        t.errorCategory === "source_not_found" ||
        classifyImportErrorCategory(t.error, undefined) === "source_not_found",
    );

    const queueItems: BatchQueueItem[] = targets.map((t, idx) => ({
      id:
        (t.queueItemId && t.queueItemId.trim()) ||
        (t.novelId && t.novelId.trim()) ||
        `resume_${now.toString(36)}_${idx}`,
      mode: t.mode === "reimport" ? "reimport" : "import",
      ...(t.novelId ? { novelId: t.novelId } : {}),
      ...(t.queueItemId ? { queueItemId: t.queueItemId } : {}),
      title: t.title.trim(),
      author: (t.author || "Unknown Author").trim(),
      ...(t.year ? { year: t.year } : {}),
      ...(t.sourceUrl ? { sourceUrl: t.sourceUrl } : {}),
    }));

    // Lookup existing S3 checkpoints by explicit jobId or recoverable lookup
    let matchedByItemId = new Map<string, HeadlessJobSnapshotLike>();
    if (this.deps.findRecoverableScratchJobsForItems) {
      matchedByItemId = await this.deps
        .findRecoverableScratchJobsForItems(
          queueItems.map((it) => ({
            itemId: it.id,
            novelId: it.novelId,
            title: it.title,
            author: it.author,
            isReimport: it.mode === "reimport",
          })),
        )
        .catch(() => new Map());
    }

    const newItems: HeadlessBatchItemState[] = [];
    for (let i = 0; i < queueItems.length; i++) {
      const qItem = queueItems[i];
      const target = targets[i];
      let checkpointJob: HeadlessJobSnapshotLike | null = null;
      if (target.jobId) {
        const direct = await this.deps.getBookImportJob(target.jobId).catch(() => null);
        if (direct && direct.hasScratchCheckpoint && direct.status !== "completed") {
          checkpointJob = direct;
        }
      }
      if (!checkpointJob) {
        checkpointJob = matchedByItemId.get(qItem.id) || null;
      }

      if (checkpointJob && checkpointJob.hasScratchCheckpoint && checkpointJob.status !== "completed") {
        newItems.push({
          item: qItem,
          status: "paused",
          statusMessage: `Queued in new batch ${newBatchId} to resume S3 checkpoint (${checkpointJob.stageLabel || checkpointJob.stage})`,
          jobId: checkpointJob.jobId,
          hasScratchCheckpoint: true,
          stage: checkpointJob.stage,
          stageLabel: checkpointJob.stageLabel,
          progressPercent: checkpointJob.progressPercent || 0,
          completedChapters: checkpointJob.completedChapters,
          totalChapters: checkpointJob.totalChapters,
          actualCostUsd: checkpointJob.actualCostUsd || 0,
          error: null,
          errorCategory: null,
          logs: [
            `Resumed into new batch ${newBatchId} from S3 checkpoint ${checkpointJob.jobId} (${checkpointJob.progressPercent}% complete). Detached from prior batch runs.`,
          ],
          updatedAt: now,
        });
      } else {
        newItems.push({
          item: qItem,
          status: "pending",
          statusMessage: anySourceNotFound
            ? `Queued in new batch ${newBatchId} (Google Search grounding enabled)`
            : `Queued in new batch ${newBatchId}`,
          progressPercent: 0,
          actualCostUsd: 0,
          error: null,
          errorCategory: null,
          logs: [
            `Resumed into new batch ${newBatchId}${anySourceNotFound ? " with Google Search grounding enabled" : ""}. Detached from prior batch runs.`,
          ],
          updatedAt: now,
        });
      }

      if (this.canCallDirectNeonAuxTables() && qItem.mode !== "reimport") {
        void markImportQueueMatchingBookInProgressInNeon({
          queueItemId: qItem.queueItemId,
          title: qItem.title,
          author: qItem.author,
        }).catch(() => {});
      }
    }

    const baseSettings = normalizeHeadlessSettings(
      {
        ...this.state.settings,
        ...(params.settings || {}),
        ...(anySourceNotFound ? { includeWebSearch: true } : {}),
      },
      this.state.settings,
    );

    clearImportQuotaHalt();
    this.quotaAutoPauseNotice = null;
    this.pauseRequested = false;
    this.leaseLost = false;
    this.state = {
      version: 1,
      batchId: newBatchId,
      mode: batchMode,
      status: "running",
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      startedByUid: params.startedByUid,
      ownerInstanceId: this.workerInstanceId,
      ownerHeartbeatAt: now,
      activeItemId: null,
      activeItemIds: [],
      skipRequestedItemId: null,
      skipRequestedItemIds: [],
      notice: `Started new batch ${newBatchId} for ${newItems.length} resumed book${newItems.length === 1 ? "" : "s"}${
        detachedFromBatchIds.length > 0
          ? ` (detached from ${detachedFromBatchIds.length} prior batch${detachedFromBatchIds.length === 1 ? "" : "es"})`
          : ""
      }.`,
      settings: baseSettings,
      items: newItems,
    };

    await this.writeControlSignalToS3({
      batchId: newBatchId,
      pauseRequestedAt: null,
      resumeRequestedAt: now,
      pauseAllSingleJobsAt: null,
      updatedAt: now,
    });
    await this.persistState({ forceClaimLease: true });
    await this.upsertBatchHistory(this.state);
    this.ensureWorkerLoopRunning();

    return {
      newBatchId,
      detachedFromBatchIds,
      status: await this.getStatus(),
    };
  }

  public async pruneAlreadyImportedItems(options?: {
    disallowReimport?: boolean;
    includeCompleted?: boolean;
    trigger?: "manual" | "boot_auto" | "runtime";
  }): Promise<PruneAlreadyImportedResult> {
    await this.ensureStateLoaded(true, true);
    const disallowReimport = options?.disallowReimport !== false;
    const includeCompleted = Boolean(options?.includeCompleted);
    const trigger = options?.trigger || "manual";

    if (!this.state.batchId || this.state.items.length === 0) {
      return {
        removedCount: 0,
        removedItems: [],
        remainingCount: 0,
        modeChangedToImport: false,
        pruneLogS3Key: null,
        status: await this.getStatus(),
      };
    }

    const libraryBooks = this.deps.listLibraryCatalogBooks
      ? await this.deps.listLibraryCatalogBooks(true).catch(() => [])
      : [];

    const preStateSnapshot = JSON.parse(JSON.stringify(this.state)) as HeadlessWorkerState;
    const removedItems: PrunedBatchItemSummary[] = [];
    const removedIdSet = new Set<string>();
    const keptItems: HeadlessBatchItemState[] = [];
    const activeJobIdsToCancel: Array<{ jobId: string; title: string; matchedNovelId: string }> = [];

    for (const entry of this.state.items) {
      if (!includeCompleted && entry.status === "completed") {
        keptItems.push(entry);
        continue;
      }

      const matched = findLibraryMatchForBatchItem(
        {
          novelId: entry.item.novelId,
          publishedNovelId: entry.publishedNovelId,
          title: entry.item.title,
          author: entry.item.author,
          wikidataId: entry.item.wikidataId,
          openLibraryWorkId: entry.item.openLibraryWorkId,
        },
        libraryBooks,
      );

      if (matched) {
        removedIdSet.add(entry.item.id);
        removedItems.push({
          itemId: entry.item.id,
          jobId: entry.jobId,
          title: entry.item.title,
          author: entry.item.author,
          previousStatus: entry.status,
          matchedNovelId: matched.id,
          matchedTitle: matched.title,
        });
        if (entry.jobId && (entry.status === "running" || entry.status === "resolving")) {
          activeJobIdsToCancel.push({
            jobId: entry.jobId,
            title: entry.item.title,
            matchedNovelId: matched.id,
          });
        }
      } else {
        keptItems.push(entry);
      }
    }

    let modeChangedToImport = false;
    if (disallowReimport) {
      if (this.state.mode === "reimport") {
        this.state.mode = "import";
        modeChangedToImport = true;
      }
      for (const entry of keptItems) {
        if (entry.item.mode === "reimport") {
          entry.item.mode = "import";
          modeChangedToImport = true;
        }
      }
    }

    if (removedItems.length === 0 && !modeChangedToImport) {
      return {
        removedCount: 0,
        removedItems: [],
        remainingCount: this.state.items.length,
        modeChangedToImport: false,
        pruneLogS3Key: null,
        status: await this.getStatus(),
      };
    }

    const now = Date.now();
    let pruneLogS3Key: string | null = null;
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (s3 && bucket) {
      pruneLogS3Key = `${HEADLESS_WORKER_PRUNE_LOGS_PREFIX}/prune_${now.toString(36)}_${crypto
        .randomBytes(3)
        .toString("hex")}.json`;
      await s3
        .send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: pruneLogS3Key,
            Body: JSON.stringify({
              version: 1,
              trigger,
              timestamp: now,
              batchId: this.state.batchId,
              disallowReimport,
              modeChangedToImport,
              removedCount: removedItems.length,
              remainingCount: keptItems.length,
              removedItems,
              preBatchState: preStateSnapshot,
            }),
            ContentType: "application/json",
          }),
        )
        .catch((err) => {
          console.warn("[HeadlessImportWorker] Failed to write prune audit log to S3:", err?.message || err);
        });
    }

    // Soft-cancel any active scratch jobs for pruned items (zero S3 files deleted)
    for (const activeJob of activeJobIdsToCancel) {
      if (this.singleJobLoops.has(activeJob.jobId)) {
        this.singleJobStopRequested.add(activeJob.jobId);
      }
      await this.deps
        .cancelBookImportJob(
          activeJob.jobId,
          `Removed from active batch — "${activeJob.title}" is already imported in the library (${activeJob.matchedNovelId}).`,
        )
        .catch(() => {});
    }

    const nextSkips = new Set<string>(this.state.skipRequestedItemIds || []);
    for (const id of removedIdSet) {
      nextSkips.add(id);
    }

    this.state.items = keptItems;
    this.setActiveItemIds(
      (this.state.activeItemIds || []).filter((id) => !removedIdSet.has(id)),
    );
    this.setSkipRequestedItemIds(Array.from(nextSkips));

    const summaryParts: string[] = [];
    if (removedItems.length > 0) {
      summaryParts.push(
        `Removed ${removedItems.length} already-imported book${removedItems.length === 1 ? "" : "s"} from active batch`,
      );
    }
    if (modeChangedToImport) {
      summaryParts.push("disabled reimport mode for remaining items");
    }
    this.state.notice = `${summaryParts.join("; ")} (${keptItems.length} remaining).`;

    const hasRemainingActiveOrRunnable = keptItems.some(
      (e) =>
        e.status === "pending" ||
        e.status === "paused" ||
        e.status === "running" ||
        e.status === "resolving",
    );
    if (!hasRemainingActiveOrRunnable && (this.state.status === "running" || this.state.status === "paused" || this.state.status === "pausing")) {
      this.pauseRequested = false;
      this.finalizeBatchStatus();
      this.state.ownerInstanceId = null;
      this.state.ownerHeartbeatAt = null;
    }

    // Write pruned IDs + disallowReimportAt to the dedicated S3 control signal so any live Cloud Run
    // instance holding the worker lease drops them immediately and never resurrects them.
    const existingControl = await this.readControlSignalFromS3();
    const existingPruned =
      existingControl && existingControl.batchId === this.state.batchId && Array.isArray(existingControl.prunedItemIds)
        ? existingControl.prunedItemIds
        : [];
    const mergedPruned = Array.from(new Set([...existingPruned, ...Array.from(removedIdSet)]));
    await this.writeControlSignalToS3({
      batchId: this.state.batchId,
      pauseRequestedAt:
        existingControl && existingControl.batchId === this.state.batchId
          ? existingControl.pauseRequestedAt
          : null,
      resumeRequestedAt:
        existingControl && existingControl.batchId === this.state.batchId
          ? existingControl.resumeRequestedAt
          : null,
      pauseAllSingleJobsAt:
        existingControl && existingControl.batchId === this.state.batchId
          ? existingControl.pauseAllSingleJobsAt ?? null
          : null,
      prunedItemIds: mergedPruned,
      disallowReimportAt: disallowReimport
        ? now
        : existingControl && existingControl.batchId === this.state.batchId
          ? existingControl.disallowReimportAt ?? null
          : null,
      updatedAt: now,
    });

    await this.persistState();
    void this.upsertBatchHistory(this.state);
    this.wakeBatchLoop();

    return {
      removedCount: removedItems.length,
      removedItems,
      remainingCount: keptItems.length,
      modeChangedToImport,
      pruneLogS3Key,
      status: await this.getStatus(),
    };
  }

  private ensureWorkerLoopRunning(): void {
    if (this.activeLoopPromise && this.activeLoopGeneration === this.batchGeneration) {
      this.wakeBatchLoop();
      return;
    }
    const myGen = this.batchGeneration;
    this.activeLoopGeneration = myGen;
    this.activeLoopPromise = this.runBatchLoop(myGen)
      .catch((err) => {
        if (myGen !== this.batchGeneration) return;
        console.error("[HeadlessImportWorker] Unhandled loop error:", err);
        this.state.status = "failed";
        this.state.notice = err?.message || "Headless worker encountered an unexpected error.";
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        void this.persistState();
      })
      .finally(() => {
        if (myGen === this.batchGeneration) {
          this.activeLoopPromise = null;
        }
        this.wakeBatchLoop();
      });
  }

  private finalizeBatchStatus(): void {
    const items = this.state.items;
    const unfinishedCount = items.filter(
      (e) =>
        e.status === "pending" ||
        e.status === "paused" ||
        e.status === "running" ||
        e.status === "resolving",
    ).length;
    const anyFailed = items.some((e) => e.status === "failed");
    const completed = items.filter((e) => e.status === "completed").length;
    const review = items.filter((e) => e.status === "awaiting_review").length;
    const failed = items.filter((e) => e.status === "failed").length;

    if (unfinishedCount > 0) {
      this.state.status = "paused";
      if (this.quotaAutoPauseNotice) {
        this.state.notice = this.quotaAutoPauseNotice;
      } else if (!this.state.notice || this.state.notice.startsWith("Pause requested")) {
        this.state.notice = `Paused — ${completed} published, ${unfinishedCount} remaining.`;
      }
      void this.upsertBatchHistory(this.state);
      return;
    }

    this.state.finishedAt = Date.now();
    this.state.status = anyFailed && completed === 0 && review === 0 ? "failed" : "completed";
    this.state.notice = `Batch finished: ${completed} published${
      review > 0 ? `, ${review} awaiting review` : ""
    }${failed > 0 ? `, ${failed} failed` : ""}.`;
    void this.upsertBatchHistory(this.state);
  }

  private async runWithRetry<T>(
    action: () => Promise<T>,
    shouldInterrupt: () => boolean,
    onRetryMessage: (msg: string) => void,
  ): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await action();
      } catch (err: any) {
        const message = err?.message || "Transient error";
        if (attempt < STEP_MAX_RETRIES && isRetryableServerError(err) && !shouldInterrupt()) {
          attempt += 1;
          const delayMs = Math.min(20_000, 2500 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 500);
          const sec = Math.max(1, Math.round(delayMs / 1000));
          onRetryMessage(`Temporary glitch (${message}) — retrying in ${sec}s (${attempt}/${STEP_MAX_RETRIES})…`);
          const shouldContinue = await sleepWithInterrupt(delayMs, shouldInterrupt);
          if (!shouldContinue) {
            throw err;
          }
          continue;
        }
        throw err;
      }
    }
  }

  private async runBatchLoop(myGeneration = this.batchGeneration): Promise<void> {
    if (myGeneration !== this.batchGeneration) return;
    const distributed = this.isDistributedModeEnabled();
    const activeBatchId = this.state.batchId;

    if (!distributed) {
      if (this.state.ownerInstanceId !== this.workerInstanceId) {
        const acquired = await this.tryAcquireBatchLease();
        if (!acquired) return;
      } else {
        this.leaseLost = false;
      }
      this.state.status = this.pauseRequested ? "pausing" : "running";
      await this.persistState({ forceClaimLease: true, batchLevelWrite: true });
    } else {
      this.leaseLost = false;
      this.startInstanceHeartbeatAndDiscovery();
      await this.publishWorkerHeartbeat();
    }

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = setInterval(() => {
      if (this.leaseLost || !this.activeLoopPromise) return;
      void (async () => {
        await this.syncExternalControlSignalsFromS3(true).catch(() => {});
        if (this.leaseLost || !this.activeLoopPromise) return;
        if (distributed) {
          await this.publishWorkerHeartbeat();
          await this.persistState();
        } else {
          this.state.ownerInstanceId = this.workerInstanceId;
          this.state.ownerHeartbeatAt = Date.now();
          await this.persistState();
        }
      })();
    }, WORKER_HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();

    const runningTasks = new Map<string, Promise<void>>();
    let stopSchedulingAfterError = false;

    const launchEntry = (
      entry: HeadlessBatchItemState,
      alreadyClaimedInDistributedQueue = false,
    ) => {
      const itemId = entry.item.id;
      const lockOwnerId = `batch:${itemId}`;
      const initialLockKeys = buildBookLockKeys({
        novelId: entry.publishedNovelId || entry.item.novelId,
        title: entry.item.title,
        author: entry.item.author,
        jobId: entry.jobId,
      });
      if (!this.acquireBookLock(initialLockKeys, lockOwnerId, entry.item.title, entry.jobId)) {
        if (alreadyClaimedInDistributedQueue && activeBatchId) {
          void this.distributedStore
            .releaseHeadlessBatchItem({
              batchId: activeBatchId,
              itemId,
              ownerInstanceId: this.workerInstanceId,
              entry: {
                ...entry,
                status: entry.jobId && entry.hasScratchCheckpoint !== false ? "paused" : "pending",
              },
            })
            .catch(() => {});
        }
        return;
      }

      const wasPausedWithCheckpoint = Boolean(
        entry.jobId &&
          entry.hasScratchCheckpoint !== false &&
          (entry.status === "paused" || alreadyClaimedInDistributedQueue),
      );
      // Claim synchronously before any await so no two parallel slots pick the same book
      entry.status = wasPausedWithCheckpoint ? "running" : "resolving";
      entry.ownerInstanceId = this.workerInstanceId;
      entry.error = null;
      entry.statusMessage = wasPausedWithCheckpoint
        ? "Resuming from S3 checkpoint…"
        : entry.item.mode === "reimport"
          ? "Inspecting existing S3 assets…"
          : "Resolving book source…";
      entry.updatedAt = Date.now();

      if (alreadyClaimedInDistributedQueue) {
        this.localOwnedItemIds.add(itemId);
        this.lostItemLeases.delete(itemId);
        void this.publishWorkerHeartbeat();
      }

      this.setActiveItemIds([...runningTasks.keys(), itemId]);
      void this.persistState();
      if (this.canCallDirectNeonAuxTables() && this.state.mode !== "reimport" && entry.item.mode !== "reimport") {
        void markImportQueueMatchingBookInProgressInNeon({
          queueItemId: entry.item.queueItemId,
          title: entry.item.title,
          author: entry.item.author,
        }).catch(() => {});
      }

      const task = this.processSingleBatchItem(entry, wasPausedWithCheckpoint, lockOwnerId)
        .then((outcome) => {
          if (outcome === "failed" && !this.state.settings.continueOnError) {
            stopSchedulingAfterError = true;
            this.state.notice = `Stopped scheduling after "${entry.item.title}" failed (Continue on error is off).`;
          }
        })
        .catch((err: any) => {
          if (this.leaseLost || this.lostItemLeases.has(itemId)) return;
          if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err) || isImportQuotaHalted()) {
            const haltEvent = isImportQuotaHaltError(err)
              ? err.event
              : isImportQuotaHalted()
                ? getImportQuotaHaltEvent()!
                : tripImportQuotaHalt({
                    provider: "API",
                    err,
                    jobId: entry.jobId,
                    novelId: entry.publishedNovelId || entry.item.novelId,
                    title: entry.item.title,
                  });
            entry.status = "paused";
            entry.error = null;
            entry.statusMessage = "Auto-paused (credits/quota limit) — S3 checkpoint preserved";
            this.appendItemLog(
              entry,
              `AUTO-PAUSED (${haltEvent.provider} credits/quota): ${haltEvent.reason}`,
            );
            return;
          }
          entry.status = "failed";
          entry.error = err?.message || "Unexpected worker error";
          entry.statusMessage = "Failed — click Retry or open in Single Importer";
          this.appendItemLog(entry, `ERROR: ${entry.error}`);
          if (!this.state.settings.continueOnError) {
            stopSchedulingAfterError = true;
            this.state.notice = `Stopped scheduling after "${entry.item.title}" failed (Continue on error is off).`;
          }
        })
        .finally(async () => {
          const itemLeaseWasLost = this.lostItemLeases.has(itemId);
          runningTasks.delete(itemId);
          this.localOwnedItemIds.delete(itemId);
          this.lostItemLeases.delete(itemId);
          this.releaseBookLock(lockOwnerId);
          this.pauseItemIds.delete(itemId);

          if (alreadyClaimedInDistributedQueue && activeBatchId && !itemLeaseWasLost) {
            if (entry.status === "running" || entry.status === "resolving") {
              entry.status = "paused";
              entry.statusMessage = this.quotaAutoPauseNotice
                ? "Auto-paused (credits/quota limit) — S3 checkpoint preserved"
                : `Paused at ${entry.stageLabel || "checkpoint"} (resumable)`;
            }
            entry.ownerInstanceId = null;
            entry.updatedAt = Date.now();
            await this.distributedStore
              .releaseHeadlessBatchItem({
                batchId: activeBatchId,
                itemId,
                ownerInstanceId: this.workerInstanceId,
                entry,
              })
              .catch(() => {});
            void this.publishWorkerHeartbeat();
          }

          if (myGeneration !== this.batchGeneration) {
            this.wakeBatchLoop();
            return;
          }
          this.setActiveItemIds(Array.from(runningTasks.keys()));
          if (this.isItemSkipRequested(itemId)) {
            this.setSkipRequestedItemIds(
              (this.state.skipRequestedItemIds || []).filter((id) => id !== itemId),
            );
          }
          if (!this.leaseLost && !alreadyClaimedInDistributedQueue) {
            void this.persistState();
            void this.upsertBatchHistory(this.state);
          }
          this.wakeBatchLoop();
        });

      runningTasks.set(itemId, task);
    };

    try {
      while (myGeneration === this.batchGeneration) {
        await this.syncExternalControlSignalsFromS3();
        if (myGeneration !== this.batchGeneration) break;
        const targetConcurrency = clampBatchConcurrency(this.state.settings.concurrency, 1);

        while (
          myGeneration === this.batchGeneration &&
          !this.pauseRequested &&
          !isImportQuotaHalted() &&
          !this.leaseLost &&
          !stopSchedulingAfterError &&
          runningTasks.size < targetConcurrency
        ) {
          if (distributed && activeBatchId) {
            const claimed = await this.distributedStore
              .claimNextHeadlessBatchItem<HeadlessBatchItemState>({
                batchId: activeBatchId,
                ownerInstanceId: this.workerInstanceId,
                leaseMs: WORKER_LEASE_TTL_MS,
                excludeItemIds: [
                  ...runningTasks.keys(),
                  ...Array.from(this.pauseItemIds),
                ],
              })
              .catch(() => null);
            if (!claimed) break;

            let localRef = this.state.items.find((e) => e.item.id === claimed.itemId);
            if (localRef) {
              Object.assign(localRef, claimed.entry, {
                ownerInstanceId: this.workerInstanceId,
              });
            } else {
              localRef = {
                ...claimed.entry,
                ownerInstanceId: this.workerInstanceId,
              };
              this.state.items.push(localRef);
            }
            launchEntry(localRef, true);
          } else {
            const nextEntry = this.state.items.find((e) => {
              if (e.supersededByBatchId) return false;
              if (this.pauseItemIds.has(e.item.id)) return false;
              if (e.status !== "pending" && e.status !== "paused") return false;
              if (runningTasks.has(e.item.id)) return false;
              const keys = buildBookLockKeys({
                novelId: e.publishedNovelId || e.item.novelId,
                title: e.item.title,
                author: e.item.author,
                jobId: e.jobId,
              });
              return !this.isBookLockedByOther(keys, `batch:${e.item.id}`);
            });
            if (!nextEntry) break;
            launchEntry(nextEntry, false);
          }
        }

        if (runningTasks.size === 0) {
          if (distributed && activeBatchId) {
            // Check whether sibling containers still have live items or whether we should finalize
            await this.distributedStore
              .reclaimStaleHeadlessBatchItems(activeBatchId)
              .catch(() => 0);
            const clusterItems = await this.distributedStore
              .listHeadlessBatchItems<HeadlessBatchItemState>(activeBatchId)
              .catch(() => []);
            const anyClaimableNow =
              !this.pauseRequested &&
              !isImportQuotaHalted() &&
              !this.leaseLost &&
              !stopSchedulingAfterError &&
              clusterItems.some(
                (r) =>
                  !r.entry?.supersededByBatchId &&
                  (r.status === "pending" || r.status === "paused"),
              );
            if (anyClaimableNow) {
              continue;
            }
            const anyRunningOnPeers =
              !this.pauseRequested &&
              !this.leaseLost &&
              !stopSchedulingAfterError &&
              clusterItems.some((r) => r.status === "running" || r.status === "resolving");
            if (anyRunningOnPeers) {
              const wakePromise = new Promise<void>((resolve) => {
                this.loopWakeResolvers.push(resolve);
              });
              await Promise.race([
                wakePromise,
                new Promise<void>((resolve) => setTimeout(resolve, this.distributedPeerWaitMs)),
              ]);
              continue;
            }
            break;
          }

          // Single-leader S3 mode: wait if runnable items are only blocked by an active single-job loop
          const hasBlockedRunnable =
            !this.pauseRequested &&
            !this.leaseLost &&
            !stopSchedulingAfterError &&
            this.singleJobLoops.size > 0 &&
            this.state.items.some((e) => e.status === "pending" || e.status === "paused");
          if (!hasBlockedRunnable) {
            break;
          }
          const wakePromise = new Promise<void>((resolve) => {
            this.loopWakeResolvers.push(resolve);
          });
          await Promise.race([...this.singleJobLoops.values(), wakePromise]);
          continue;
        }

        // Wait for any active book to finish OR a live concurrency increase / append / pause signal
        const wakePromise = new Promise<void>((resolve) => {
          this.loopWakeResolvers.push(resolve);
        });
        await Promise.race([...runningTasks.values(), wakePromise]);
      }
    } finally {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (distributed) {
        void this.publishWorkerHeartbeat();
      }
    }

    if (this.leaseLost || myGeneration !== this.batchGeneration) {
      if (myGeneration === this.batchGeneration) {
        this.pauseRequested = false;
      }
      return;
    }

    if (distributed && activeBatchId) {
      let finalizedStateForHistory: HeadlessWorkerState | null = null;
      // Coordinate batch finalization cleanly across all containers with a distributed lock
      await this.distributedStore
        .withDistributedLock(
          `headless_batch_finalize:${activeBatchId}`,
          async () => {
            await this.distributedStore
              .reclaimStaleHeadlessBatchItems(activeBatchId)
              .catch(() => 0);
            const remote = await this.readStateFromS3();
            if (!remote || remote.batchId !== activeBatchId) return;
            await this.mergeDistributedItemsIntoState(remote, false);
            const stillRunning = remote.items.some(
              (e) => e.status === "running" || e.status === "resolving",
            );
            const stillClaimable = remote.items.some(
              (e) =>
                !e.supersededByBatchId && (e.status === "pending" || e.status === "paused"),
            );
            // If another container is still actively working on books, leave status alone
            if (stillRunning) {
              return;
            }
            if (!this.pauseRequested && !stopSchedulingAfterError && stillClaimable) {
              return;
            }
            this.state = remote;
            this.setActiveItemIds([]);
            this.setSkipRequestedItemIds([]);
            this.finalizeBatchStatus();
            this.state.ownerInstanceId = null;
            this.state.ownerHeartbeatAt = null;
            await this.persistState({ batchLevelWrite: true });
            finalizedStateForHistory = {
              ...this.state,
              items: this.state.items.map((e) => ({ ...e })),
            };
          },
          { ownerInstanceId: this.workerInstanceId, leaseMs: 30_000, waitTimeoutMs: 15_000 },
        )
        .catch((err: any) => {
          console.warn(
            "[HeadlessImportWorker] Distributed batch finalization warning:",
            err?.message || err,
          );
        });
      if (finalizedStateForHistory) {
        void this.upsertBatchHistory(finalizedStateForHistory);
      }
      this.pauseRequested = false;
      return;
    }

    if (this.pauseRequested) {
      for (const entry of this.state.items) {
        if (entry.status === "running" || entry.status === "resolving") {
          entry.status = "paused";
          entry.statusMessage = this.quotaAutoPauseNotice
            ? "Auto-paused (credits/quota limit) — S3 checkpoint preserved"
            : `Paused at ${entry.stageLabel || "checkpoint"} (resumable)`;
          entry.updatedAt = Date.now();
        }
      }
    }

    this.setActiveItemIds([]);
    this.setSkipRequestedItemIds([]);
    this.finalizeBatchStatus();
    this.state.ownerInstanceId = null;
    this.state.ownerHeartbeatAt = null;
    this.pauseRequested = false;
    await this.persistState({ batchLevelWrite: true });
  }

  private async processSingleBatchItem(
    entry: HeadlessBatchItemState,
    resumeFromPausedCheckpoint = false,
    lockOwnerId = `batch:${entry.item.id}`,
  ): Promise<"completed" | "awaiting_review" | "failed" | "skipped" | "paused"> {
    return runWithImportContext(
      {
        jobId: entry.jobId,
        novelId: entry.publishedNovelId || entry.item.novelId,
        title: entry.item.title,
        source: "batch",
      },
      () => this.processSingleBatchItemImpl(entry, resumeFromPausedCheckpoint, lockOwnerId),
    );
  }

  private async processSingleBatchItemImpl(
    entry: HeadlessBatchItemState,
    resumeFromPausedCheckpoint = false,
    lockOwnerId = `batch:${entry.item.id}`,
  ): Promise<"completed" | "awaiting_review" | "failed" | "skipped" | "paused"> {
    const item = entry.item;
    const isReimport = this.state.mode === "reimport" && item.mode === "reimport";
    const isSkipped = () =>
      this.isItemSkipRequested(item.id) || Boolean(entry.supersededByBatchId);
    const isPaused = () =>
      this.pauseRequested ||
      this.leaseLost ||
      this.lostItemLeases.has(item.id) ||
      isImportQuotaHalted() ||
      this.pauseItemIds.has(item.id);

    try {
      // Never reimport a book that is already in the library when this batch is not in reimport mode
      if (!isReimport && this.deps.listLibraryCatalogBooks) {
        const libraryBooks = await this.deps.listLibraryCatalogBooks(false).catch(() => []);
        const libraryMatch = findLibraryMatchForBatchItem(
          {
            novelId: entry.publishedNovelId || item.novelId,
            title: item.title,
            author: item.author,
            wikidataId: item.wikidataId,
            openLibraryWorkId: item.openLibraryWorkId,
          },
          libraryBooks,
        );
        if (libraryMatch) {
          this.state.items = this.state.items.filter((e) => e.item.id !== entry.item.id);
          this.setActiveItemIds(
            (this.state.activeItemIds || []).filter((id) => id !== entry.item.id),
          );
          await this.persistState();
          return "skipped";
        }
      }

      // Skip if another entry for the exact same book already completed in this batch
      const itemKeys = new Set(
        buildBookLockKeys({
          novelId: entry.publishedNovelId || item.novelId,
          title: item.title,
          author: item.author,
          jobId: entry.jobId,
        }),
      );
      const alreadyCompletedSibling = this.state.items.find((other) => {
        if (other.item.id === entry.item.id || other.status !== "completed") return false;
        const otherKeys = buildBookLockKeys({
          novelId: other.publishedNovelId || other.item.novelId,
          title: other.item.title,
          author: other.item.author,
          jobId: other.jobId,
        });
        return otherKeys.some((k) => itemKeys.has(k));
      });
      if (alreadyCompletedSibling) {
        entry.status = "skipped";
        entry.publishedNovelId = alreadyCompletedSibling.publishedNovelId;
        entry.jobId = entry.jobId || alreadyCompletedSibling.jobId;
        entry.statusMessage = "Already completed earlier in this batch";
        this.appendItemLog(
          entry,
          `Skipping duplicate entry — "${item.title}" was already completed earlier in this batch.`,
        );
        await this.persistState();
        return "skipped";
      }

      let currentJob: HeadlessJobSnapshotLike | null = null;

      // 1a. Resume directly from entry's linked S3 scratch checkpoint when available
      if (entry.jobId && entry.hasScratchCheckpoint !== false) {
        const inflightSingleForLinked = this.singleJobLoops.get(entry.jobId);
        if (inflightSingleForLinked) {
          entry.status = "running";
          entry.statusMessage = `Attached to already-running background import (${entry.jobId})…`;
          this.appendItemLog(
            entry,
            `Attached to existing active background job ${entry.jobId} instead of stepping concurrently.`,
          );
          await this.persistState();
          await inflightSingleForLinked.catch(() => {});
        }
        const existingJob = await this.deps.getBookImportJob(entry.jobId).catch(() => null);
        if (existingJob?.status === "completed") {
          entry.status = "completed";
          entry.progressPercent = 100;
          entry.stage = "completed";
          entry.stageLabel = existingJob.stageLabel;
          entry.publishedNovelId = existingJob.novelId;
          entry.publishedCatalogRecord = existingJob.result?.record;
          entry.actualCostUsd = existingJob.actualCostUsd || entry.actualCostUsd;
          entry.statusMessage = isReimport
            ? "Reimported & published to S3"
            : "Imported & published to S3";
          return "completed";
        }
        if (existingJob && existingJob.hasScratchCheckpoint && existingJob.status !== "completed") {
          const jobKeys = buildBookLockKeys({
            novelId: existingJob.novelId,
            title: existingJob.title,
            author: existingJob.author,
            jobId: existingJob.jobId,
          });
          if (!this.acquireBookLock(jobKeys, lockOwnerId, existingJob.title, existingJob.jobId)) {
            entry.status = "skipped";
            entry.statusMessage = `Already running in another active slot (${existingJob.jobId})`;
            this.appendItemLog(
              entry,
              `Skipping duplicate — job ${existingJob.jobId} is already locked by another active worker.`,
            );
            await this.persistState();
            return "skipped";
          }
          currentJob = existingJob;
          entry.status = "running";
          entry.error = null;
          entry.stage = existingJob.stage;
          entry.stageLabel = existingJob.stageLabel;
          entry.progressPercent = existingJob.progressPercent || entry.progressPercent;
          entry.completedChapters = existingJob.completedChapters;
          entry.totalChapters = existingJob.totalChapters;
          entry.actualCostUsd = existingJob.actualCostUsd || entry.actualCostUsd;
          entry.statusMessage = `Resuming from S3 checkpoint (${existingJob.stageLabel || "in progress"})…`;
          this.appendItemLog(entry, `Resuming scratch job ${entry.jobId} from S3 checkpoint.`);
          await this.persistState();
        }
      }

      // 1b. Before running discovery or starting a new job, check S3 for ANY existing paused,
      //     failed, awaiting_review, or interrupted scratch checkpoint for this same book.
      if (!currentJob && this.deps.findRecoverableScratchJob) {
        const recoverable = await this.deps
          .findRecoverableScratchJob({
            novelId: item.novelId,
            title: item.title,
            author: item.author,
            isReimport,
          })
          .catch(() => null);

        if (recoverable && recoverable.hasScratchCheckpoint && recoverable.status !== "completed") {
          // If another batch item already owns this checkpoint, don't duplicate it
          const claimedByOtherBatchItem = this.state.items.some(
            (other) =>
              other.item.id !== entry.item.id &&
              other.jobId === recoverable.jobId &&
              (other.status === "running" ||
                other.status === "resolving" ||
                other.status === "paused" ||
                other.status === "awaiting_review"),
          );
          if (claimedByOtherBatchItem) {
            entry.jobId = recoverable.jobId;
            entry.hasScratchCheckpoint = true;
            entry.status = "skipped";
            entry.statusMessage = `Already queued/running in this batch (${recoverable.jobId})`;
            this.appendItemLog(
              entry,
              `Skipping duplicate entry — S3 checkpoint ${recoverable.jobId} is already active in this batch.`,
            );
            await this.persistState();
            return "skipped";
          }

          // If this checkpoint is already being driven by a single-job background loop, attach & wait
          const inflightSingleLoop = this.singleJobLoops.get(recoverable.jobId);
          if (inflightSingleLoop) {
            entry.jobId = recoverable.jobId;
            entry.hasScratchCheckpoint = true;
            entry.status = "running";
            entry.error = null;
            entry.stage = recoverable.stage;
            entry.stageLabel = recoverable.stageLabel;
            entry.progressPercent = recoverable.progressPercent || entry.progressPercent;
            entry.completedChapters = recoverable.completedChapters;
            entry.totalChapters = recoverable.totalChapters;
            entry.actualCostUsd = recoverable.actualCostUsd || entry.actualCostUsd;
            entry.statusMessage = `Attached to already-running background import (${recoverable.jobId})…`;
            this.appendItemLog(
              entry,
              `Attached to existing active background job ${recoverable.jobId} instead of starting a duplicate import.`,
            );
            await this.persistState();
            await inflightSingleLoop.catch(() => {});
            const refreshed = await this.deps
              .getBookImportJob(recoverable.jobId)
              .catch(() => null);
            if (refreshed?.status === "completed") {
              entry.status = "completed";
              entry.progressPercent = 100;
              entry.stage = "completed";
              entry.stageLabel = refreshed.stageLabel;
              entry.publishedNovelId = refreshed.novelId;
              entry.publishedCatalogRecord = refreshed.result?.record;
              entry.actualCostUsd = refreshed.actualCostUsd || entry.actualCostUsd;
              entry.statusMessage = isReimport
                ? "Reimported & published to S3"
                : "Imported & published to S3";
              return "completed";
            }
            if (refreshed && refreshed.hasScratchCheckpoint && refreshed.status !== "completed") {
              currentJob = refreshed;
            }
          } else {
            const recoverableKeys = buildBookLockKeys({
              novelId: recoverable.novelId,
              title: recoverable.title,
              author: recoverable.author,
              jobId: recoverable.jobId,
            });
            if (
              !this.acquireBookLock(
                recoverableKeys,
                lockOwnerId,
                recoverable.title,
                recoverable.jobId,
              )
            ) {
              entry.jobId = recoverable.jobId;
              entry.hasScratchCheckpoint = true;
              entry.status = "skipped";
              entry.statusMessage = `Already running in another active slot (${recoverable.jobId})`;
              this.appendItemLog(
                entry,
                `Skipping duplicate — S3 checkpoint ${recoverable.jobId} is already locked by another active worker.`,
              );
              await this.persistState();
              return "skipped";
            }
            currentJob = recoverable;
            entry.jobId = recoverable.jobId;
            entry.hasScratchCheckpoint = true;
            entry.status = "running";
            entry.error = null;
            entry.stage = recoverable.stage;
            entry.stageLabel = recoverable.stageLabel;
            entry.progressPercent = recoverable.progressPercent || entry.progressPercent;
            entry.completedChapters = recoverable.completedChapters;
            entry.totalChapters = recoverable.totalChapters;
            entry.actualCostUsd = recoverable.actualCostUsd || entry.actualCostUsd;
            entry.statusMessage = `Resuming existing S3 checkpoint (${recoverable.stageLabel || recoverable.status})…`;
            this.appendItemLog(
              entry,
              `Found existing recoverable S3 checkpoint ${recoverable.jobId} (${recoverable.progressPercent}% complete) — resuming instead of starting a new import.`,
            );
            await this.persistState();
          }
        }
      }

      if (!currentJob) {
        const cfg = this.state.settings;
        entry.status = "resolving";
        entry.error = null;
        entry.progressPercent = 2;
        entry.statusMessage = isReimport
          ? "Inspecting existing S3 assets…"
          : "Resolving book source…";
        await this.persistState();

        // 1. Reimport preservation snapshot check
        let existingCoverExists = false;
        if (isReimport && item.novelId) {
          try {
            const snapshot = await this.deps.captureReimportSnapshot(item.novelId);
            existingCoverExists = Boolean(snapshot.cover.exists);
            this.appendItemLog(
              entry,
              `S3 snapshot: ${Object.keys(snapshot.characters || {}).length} chars, cover=${
                existingCoverExists ? "exists" : "none"
              }, sprites=${snapshot.characterAudit.spriteCharacterIds.length}.`,
            );
          } catch (snapErr: any) {
            this.appendItemLog(
              entry,
              `S3 snapshot warning (continuing): ${snapErr?.message || "unavailable"}`,
            );
          }
        }

        if (isSkipped()) {
          entry.status = "skipped";
          entry.statusMessage = "Skipped by admin";
          return "skipped";
        }
        if (isPaused()) {
          entry.status = "paused";
          entry.statusMessage = "Paused before analysis";
          return "paused";
        }

        if (isReimport && cfg.reimportOptions.nativeLanguageOnly) {
          const targetNovelId = String(item.novelId || "").trim();
          if (!targetNovelId) {
            throw new Error(
              "Native-language-only reimport requires an existing catalog book ID (novelId).",
            );
          }

          const nativeLockKeys = buildBookLockKeys({
            novelId: targetNovelId,
            title: item.title,
            author: item.author,
          });
          if (!this.acquireBookLock(nativeLockKeys, lockOwnerId, item.title)) {
            entry.status = "skipped";
            entry.statusMessage = `Another import for "${targetNovelId}" is already running`;
            this.appendItemLog(
              entry,
              `Skipping duplicate — another worker slot is already importing "${targetNovelId}".`,
            );
            await this.persistState();
            return "skipped";
          }

          const nativeOnlyJobOptions: ImportPipelineOptions = {
            bookMode: item.recommendedBookMode || "public_domain_prose",
            includeAbridged: false,
            importOriginalLanguageText: true,
            castOriginalLanguageVoices: cfg.castOriginalLanguageVoices !== false,
            generateCover: false,
            runCoverCritic: false,
            generateSprites: false,
            autoAssignVoices: false,
            runValidationHarness: false,
            pauseForReview: !cfg.autoPublish,
            indexForSearch: false,
            generateEmbeddings: false,
            maxChapters: null,
          };

          this.appendItemLog(
            entry,
            `Native-Language-Only Reimport enabled — skipping English source discovery/rework and loading existing "${targetNovelId}" directly from S3.`,
          );

          entry.status = "running";
          entry.resolvedSourceLabel = "Existing S3 Book (Native Language Only)";
          entry.resolvedBookMode = item.recommendedBookMode || "public_domain_prose";
          entry.progressPercent = 10;
          entry.statusMessage = "Loading existing S3 book for native-language alignment…";
          await this.persistState();

          currentJob = await this.deps.createBookImportJob({
            novelId: targetNovelId,
            title: item.title,
            author: item.author,
            isReimport: true,
            reimportOptions: cfg.reimportOptions,
            options: nativeOnlyJobOptions,
            importedByUid: this.state.startedByUid,
            queueItemId: item.queueItemId,
          });
        } else {
        const shouldSkipCoverForReimport =
          isReimport && cfg.reimportOptions.preserveCover && existingCoverExists;

        const basePipelineOptions: ImportPipelineOptions = {
          bookMode: item.recommendedBookMode || "public_domain_prose",
          includeAbridged: cfg.includeAbridged,
          importOriginalLanguageText: cfg.importOriginalLanguageText,
          castOriginalLanguageVoices:
            cfg.importOriginalLanguageText && cfg.castOriginalLanguageVoices !== false,
          generateCover: shouldSkipCoverForReimport ? false : cfg.generateCover,
          runCoverCritic: shouldSkipCoverForReimport
            ? false
            : cfg.generateCover && cfg.runCoverCritic,
          generateSprites: cfg.generateSprites,
          autoAssignVoices: cfg.autoAssignVoices,
          runValidationHarness: cfg.runValidationHarness,
          pauseForReview: !cfg.autoPublish,
          indexForSearch: cfg.indexForSearch,
          generateEmbeddings: cfg.indexForSearch && cfg.generateEmbeddings,
          maxChapters: null,
          parallelChapters: cfg.parallelChapters,
          chapterConcurrency: cfg.chapterConcurrency,
        };

        let analysisResult: HeadlessAnalyzeBookResult | null = null;
        let resolvedSourceLabel = "";
        let resolvedCulture = "british";
        let resolvedYear = item.year || "";
        let resolvedGrRating = item.goodreadsRating ?? null;
        let resolvedGrUrl = item.goodreadsUrl || "";
        let resolvedOriginalPageLength: number | null = null;
        let resolvedBookScore = item.greatestBooksScore ?? null;
        let resolvedAuthorScore = item.greatestAuthorScore ?? null;

        const runAdaptationAnalysis = async (reasonLabel: string) => {
          const gAI = this.deps.getGenAI();
          if (!gAI) {
            throw new Error("Gemini API is not configured on the server for adaptation research.");
          }
          entry.statusMessage = "Researching grounded editorial adaptation…";
          entry.progressPercent = 5;
          this.appendItemLog(entry, `${reasonLabel} — running grounded adaptation research.`);
          await this.persistState();

          const research = await this.deps.researchAdaptationMaterial({
            gAI,
            title: item.title,
            author: item.author,
            year: item.year,
            originalPageLength: resolvedOriginalPageLength ?? undefined,
            wikidataId: item.wikidataId,
            openLibraryWorkId: item.openLibraryWorkId,
            wikipediaUrl: item.wikipediaUrl,
          });
          const chapters = research.recommendedChapters
            ? Math.max(
                ADAPTATION_BOUNDS.minChapters,
                Math.min(ADAPTATION_BOUNDS.maxChapters, Math.round(research.recommendedChapters)),
              )
            : ADAPTATION_BOUNDS.defaultChapters;
          if (research.culture) resolvedCulture = research.culture;
          if (!resolvedYear && research.year) resolvedYear = research.year;
          if (resolvedGrRating == null && research.goodreadsRating != null) {
            resolvedGrRating = research.goodreadsRating;
          }
          if (!resolvedGrUrl && research.goodreadsUrl) {
            resolvedGrUrl = research.goodreadsUrl;
          }
          if (resolvedOriginalPageLength == null && research.originalPageLength != null) {
            resolvedOriginalPageLength = research.originalPageLength;
          }
          if (resolvedBookScore == null && research.suggestedGreatestBooksScore != null) {
            resolvedBookScore = research.suggestedGreatestBooksScore;
          }
          if (resolvedAuthorScore == null && research.suggestedGreatestAuthorScore != null) {
            resolvedAuthorScore = research.suggestedGreatestAuthorScore;
          }

          const targetPageNote = research.targetAdaptationPages
            ? `, target ~${research.targetAdaptationPages} pp. (50%)`
            : "";
          this.appendItemLog(
            entry,
            `Adaptation brief ready (${chapters} chapters, culture=${resolvedCulture}${resolvedOriginalPageLength ? `, origPages=${resolvedOriginalPageLength}${targetPageNote}` : ""}). Analyzing…`,
          );
          entry.statusMessage = `Analyzing ${chapters}-chapter editorial adaptation…`;
          entry.progressPercent = 8;
          await this.persistState();

          const analyzed = await this.deps.analyzeBookSource({
            adaptationMode: true,
            adaptationSynopsis: research.synopsisBrief,
            adaptationChapters: chapters,
            originalPageLength: resolvedOriginalPageLength ?? undefined,
            titleHint: research.title || item.title,
            authorHint: research.author || item.author,
            yearHint: resolvedYear || undefined,
            reimportReason: isReimport ? item.reimportReason || null : null,
            reimportOptions: isReimport ? cfg.reimportOptions : undefined,
            options: {
              ...basePipelineOptions,
              bookMode: "editorial_adaptation",
            },
          });
          resolvedSourceLabel = `Editorial Adaptation · ${chapters} ch`;
          return analyzed;
        };

        if (shouldDefaultToAdaptation(item)) {
          analysisResult = await runAdaptationAnalysis(
            item.recommendedBookMode === "editorial_adaptation"
              ? "Recommended Editorial Adaptation mode"
              : `Post-1930 work (${item.year || "copyrighted"})`,
          );
        } else {
          // Public-domain text discovery & analysis — Standard Ebooks EPUB strictly first
          const candidatesToTry: Array<{ label: string; url: string }> = [];
          const seenCandidateUrls = new Set<string>();
          const pushCandidate = (label: string, url: string) => {
            const trimmed = url.trim();
            if (!trimmed || seenCandidateUrls.has(trimmed)) return;
            seenCandidateUrls.add(trimmed);
            candidatesToTry.push({ label, url: trimmed });
          };

          const queueUrlIsStandardEbooks = isStandardEbooksUrl(item.sourceUrl);
          const queueUrlIsPublicDomain = isDirectPublicDomainBookUrl(item.sourceUrl);
          let searchedArchives = false;

          if (queueUrlIsStandardEbooks && item.sourceUrl) {
            pushCandidate("Standard Ebooks · EPUB", item.sourceUrl);
          } else {
            const query = item.author ? `${item.title} ${item.author}` : item.title;
            entry.statusMessage = "Searching Standard Ebooks & public-domain archives…";
            entry.progressPercent = 4;
            this.appendItemLog(
              entry,
              `Searching Standard Ebooks first (plus public-domain archives) for "${query}"…`,
            );
            await this.persistState();

            const searchRes = await this.deps.searchMultiArchiveSources({
              query,
              includeWebSearch: cfg.includeWebSearch,
              gAI: this.deps.getGenAI(),
            });
            searchedArchives = true;
            const matched = pickBestMatchingArchiveSources(
              searchRes.results as any,
              item.title,
              item.author,
              3,
            );
            const standardEbooksMatches = matched.filter(
              (m) => m.source === "standard_ebooks" || isStandardEbooksUrl(m.textUrl),
            );
            const otherMatches = matched.filter(
              (m) => m.source !== "standard_ebooks" && !isStandardEbooksUrl(m.textUrl),
            );
            this.appendItemLog(
              entry,
              `Found ${searchRes.results.length} raw results → ${matched.length} high-confidence match${
                matched.length === 1 ? "" : "es"
              } (${standardEbooksMatches.length} Standard Ebooks EPUB).`,
            );
            for (const m of standardEbooksMatches) {
              pushCandidate(`${m.sourceLabel} · ${m.format.toUpperCase()}`, m.textUrl);
            }
            if (queueUrlIsPublicDomain && item.sourceUrl) {
              pushCandidate("Queue Source URL", item.sourceUrl);
            }
            for (const m of otherMatches) {
              pushCandidate(`${m.sourceLabel} · ${m.format.toUpperCase()}`, m.textUrl);
            }
          }

          let lastAnalyzeError: string | null = null;
          for (const candidate of candidatesToTry) {
            if (isSkipped() || isPaused()) break;
            try {
              entry.statusMessage = `Fetching & analyzing ${candidate.label}…`;
              entry.progressPercent = 7;
              this.appendItemLog(entry, `Analyzing ${candidate.label} (${candidate.url})`);
              await this.persistState();

              const analyzed = await this.deps.analyzeBookSource({
                sourceUrl: candidate.url,
                titleHint: item.title,
                authorHint: item.author,
                yearHint: item.year || undefined,
                cleaningOptions: {
                  stripFrontBackMatter: true,
                  scrubOcrArtifacts: true,
                  startMarker: "",
                  endMarker: "",
                },
                useAdaptiveSourceParser: isReimport
                  ? cfg.reimportOptions.useAdaptiveSourceParser
                  : true,
                reimportReason: isReimport ? item.reimportReason || null : null,
                reimportOptions: isReimport ? cfg.reimportOptions : undefined,
                options: basePipelineOptions,
              });
              analysisResult = analyzed;
              resolvedSourceLabel = candidate.label;
              break;
            } catch (err: any) {
              lastAnalyzeError = err?.message || "Source analysis failed";
              this.appendItemLog(entry, `Candidate failed (${candidate.label}): ${lastAnalyzeError}`);
            }
          }

          // Backup archive search if direct Standard Ebooks queue URL failed
          if (
            !analysisResult &&
            !searchedArchives &&
            queueUrlIsStandardEbooks &&
            !isSkipped() &&
            !isPaused()
          ) {
            const query = item.author ? `${item.title} ${item.author}` : item.title;
            this.appendItemLog(
              entry,
              `Direct Standard Ebooks URL failed; searching public-domain archives for "${query}"…`,
            );
            const searchRes = await this.deps.searchMultiArchiveSources({
              query,
              includeWebSearch: cfg.includeWebSearch,
              gAI: this.deps.getGenAI(),
            });
            const matched = pickBestMatchingArchiveSources(
              searchRes.results as any,
              item.title,
              item.author,
              3,
            ).filter((m) => !seenCandidateUrls.has(m.textUrl.trim()));
            for (const m of matched) {
              if (isSkipped() || isPaused()) break;
              try {
                const label = `${m.sourceLabel} · ${m.format.toUpperCase()}`;
                entry.statusMessage = `Fetching & analyzing ${label}…`;
                entry.progressPercent = 7;
                await this.persistState();
                const analyzed = await this.deps.analyzeBookSource({
                  sourceUrl: m.textUrl,
                  titleHint: item.title,
                  authorHint: item.author,
                  yearHint: item.year || undefined,
                  cleaningOptions: {
                    stripFrontBackMatter: true,
                    scrubOcrArtifacts: true,
                    startMarker: "",
                    endMarker: "",
                  },
                  useAdaptiveSourceParser: isReimport
                    ? cfg.reimportOptions.useAdaptiveSourceParser
                    : true,
                  reimportReason: isReimport ? item.reimportReason || null : null,
                  reimportOptions: isReimport ? cfg.reimportOptions : undefined,
                  options: basePipelineOptions,
                });
                analysisResult = analyzed;
                resolvedSourceLabel = label;
                break;
              } catch (err: any) {
                lastAnalyzeError = err?.message || "Archive candidate failed";
                this.appendItemLog(entry, `Backup candidate failed: ${lastAnalyzeError}`);
              }
            }
          }

          // Straight-through batch auto-retry ONCE with Google Search grounding when source cannot be found
          if (
            !analysisResult &&
            !cfg.includeWebSearch &&
            !isSkipped() &&
            !isPaused()
          ) {
            const query = item.author ? `${item.title} ${item.author}` : item.title;
            entry.retriedWithWebSearch = true;
            entry.statusMessage =
              "Source not found in primary archives — retrying once with Google Search grounding…";
            entry.progressPercent = 6;
            this.appendItemLog(
              entry,
              `Primary archives returned no usable source for "${query}" — automatically retrying once with Google Search grounding enabled.`,
            );
            await this.persistState();

            try {
              const groundedSearchRes = await this.deps.searchMultiArchiveSources({
                query,
                includeWebSearch: true,
                gAI: this.deps.getGenAI(),
              });
              const groundedMatched = pickBestMatchingArchiveSources(
                groundedSearchRes.results as any,
                item.title,
                item.author,
                3,
              ).filter((m) => !seenCandidateUrls.has(m.textUrl.trim()));

              this.appendItemLog(
                entry,
                `Google Search grounding retry returned ${groundedSearchRes.results.length} raw results → ${groundedMatched.length} new candidate${
                  groundedMatched.length === 1 ? "" : "s"
                }.`,
              );

              for (const m of groundedMatched) {
                if (isSkipped() || isPaused()) break;
                seenCandidateUrls.add(m.textUrl.trim());
                try {
                  const label = `${m.sourceLabel} · ${m.format.toUpperCase()} (Search Grounding)`;
                  entry.statusMessage = `Fetching & analyzing ${label}…`;
                  entry.progressPercent = 7;
                  this.appendItemLog(entry, `Analyzing grounded candidate ${label} (${m.textUrl})`);
                  await this.persistState();
                  const analyzed = await this.deps.analyzeBookSource({
                    sourceUrl: m.textUrl,
                    titleHint: item.title,
                    authorHint: item.author,
                    yearHint: item.year || undefined,
                    cleaningOptions: {
                      stripFrontBackMatter: true,
                      scrubOcrArtifacts: true,
                      startMarker: "",
                      endMarker: "",
                    },
                    useAdaptiveSourceParser: isReimport
                      ? cfg.reimportOptions.useAdaptiveSourceParser
                      : true,
                    reimportReason: isReimport ? item.reimportReason || null : null,
                    reimportOptions: isReimport ? cfg.reimportOptions : undefined,
                    options: basePipelineOptions,
                  });
                  analysisResult = analyzed;
                  resolvedSourceLabel = label;
                  break;
                } catch (err: any) {
                  lastAnalyzeError = err?.message || "Search grounding candidate failed";
                  this.appendItemLog(
                    entry,
                    `Search grounding candidate failed: ${lastAnalyzeError}`,
                  );
                }
              }
            } catch (groundErr: any) {
              lastAnalyzeError = groundErr?.message || lastAnalyzeError || "Google Search grounding failed";
              this.appendItemLog(
                entry,
                `Google Search grounding retry error: ${lastAnalyzeError}`,
              );
            }
          }

          if (!analysisResult && !isSkipped() && !isPaused()) {
            if (cfg.fallbackToAdaptationIfMissing) {
              analysisResult = await runAdaptationAnalysis(
                "No matching public-domain text found (fallback enabled)",
              );
            } else {
              const sourceErr: any = new Error(
                lastAnalyzeError
                  ? `No usable public-domain source found after Google Search grounding retry (${lastAnalyzeError}). Open in Single Importer to pick or upload a source manually.`
                  : "No matching public-domain source found in archives or Google Search grounding. Open in Single Importer to pick a source, upload a file, or switch to Editorial Adaptation.",
              );
              sourceErr.errorCategory = "source_not_found";
              throw sourceErr;
            }
          }
        }

        await this.syncExternalControlSignalsFromS3();
        if (isSkipped()) {
          entry.status = "skipped";
          entry.statusMessage = "Skipped by admin";
          return "skipped";
        }
        if (isPaused()) {
          entry.status = "paused";
          entry.statusMessage = "Paused before starting pipeline job";
          return "paused";
        }
        if (!analysisResult) {
          throw new Error("Book analysis did not return a valid result.");
        }

        const resolvedBookMode: ImportBookMode =
          isReimport && item.recommendedBookMode
            ? item.recommendedBookMode
            : analysisResult.metrics.detectedBookMode;

        const finalJobOptions: ImportPipelineOptions = {
          ...basePipelineOptions,
          bookMode: resolvedBookMode,
          indexForSearch:
            basePipelineOptions.indexForSearch && analysisResult.capabilities.sqlReady,
          generateEmbeddings:
            basePipelineOptions.generateEmbeddings && analysisResult.capabilities.sqlReady,
          autoAssignVoices:
            basePipelineOptions.autoAssignVoices && analysisResult.capabilities.elevenLabsReady,
          castOriginalLanguageVoices:
            Boolean(basePipelineOptions.importOriginalLanguageText) &&
            basePipelineOptions.castOriginalLanguageVoices !== false &&
            analysisResult.capabilities.elevenLabsReady,
        };

        const targetNovelId =
          isReimport && item.novelId ? item.novelId : analysisResult.metrics.suggestedId;

        if (!isReimport && this.deps.listLibraryCatalogBooks) {
          const libraryBooks = await this.deps.listLibraryCatalogBooks(false).catch(() => []);
          const resolvedLibraryMatch = findLibraryMatchForBatchItem(
            {
              novelId: targetNovelId,
              title: analysisResult.metrics.title || item.title,
              author: analysisResult.metrics.author || item.author,
              wikidataId: item.wikidataId,
              openLibraryWorkId: item.openLibraryWorkId,
            },
            libraryBooks,
          );
          if (resolvedLibraryMatch) {
            this.state.items = this.state.items.filter((e) => e.item.id !== entry.item.id);
            this.setActiveItemIds(
              (this.state.activeItemIds || []).filter((id) => id !== entry.item.id),
            );
            await this.persistState();
            return "skipped";
          }
        }

        const resolvedBookKeys = buildBookLockKeys({
          novelId: targetNovelId,
          title: analysisResult.metrics.title || item.title,
          author: analysisResult.metrics.author || item.author,
        });
        if (!this.acquireBookLock(resolvedBookKeys, lockOwnerId, item.title)) {
          entry.status = "skipped";
          entry.statusMessage = `Another import for "${targetNovelId}" is already running`;
          this.appendItemLog(
            entry,
            `Skipping duplicate — another worker slot is already importing "${targetNovelId}".`,
          );
          await this.persistState();
          return "skipped";
        }

        const finalBookScore =
          resolvedBookScore ?? analysisResult.metrics.suggestedGreatestBooksScore ?? null;
        const finalAuthorScore =
          resolvedAuthorScore ?? analysisResult.metrics.suggestedGreatestAuthorScore ?? null;

        this.appendItemLog(
          entry,
          `Analyzed (${analysisResult.metrics.chapterCount} ch, est. ${formatUsd(
            analysisResult.estimate.expectedUsd,
          )}). Starting S3 pipeline job for "${targetNovelId}"…`,
        );

        entry.status = "running";
        entry.resolvedSourceLabel = resolvedSourceLabel;
        entry.resolvedBookMode = resolvedBookMode;
        entry.progressPercent = 10;
        entry.statusMessage = "Creating S3 scratch workspace…";
        await this.persistState();

        currentJob = await this.deps.createBookImportJob(
          {
            novelId: targetNovelId,
            title:
              isReimport && item.title.trim()
                ? item.title
                : analysisResult.metrics.title || item.title,
            author:
              isReimport && item.author.trim()
                ? item.author
                : analysisResult.metrics.author || item.author,
            translatedBy: item.translatedBy || undefined,
            year: resolvedYear || analysisResult.metrics.year || undefined,
            culture: resolvedCulture,
            greatestBooksScore: finalBookScore,
            greatestAuthorScore: finalAuthorScore,
            goodreadsRating: resolvedGrRating,
            goodreadsUrl: resolvedGrUrl || undefined,
            originalPageLength: resolvedOriginalPageLength,
            wikidataId: item.wikidataId || undefined,
            openLibraryWorkId: item.openLibraryWorkId || undefined,
            wikipediaUrl: item.wikipediaUrl || undefined,
            shortOverview: item.shortOverview || undefined,
            isReimport,
            reimportOptions: isReimport ? cfg.reimportOptions : undefined,
            options: finalJobOptions,
            importedByUid: this.state.startedByUid,
            queueItemId: item.queueItemId,
          },
          analysisResult.entry,
        );
        }

        const createdKeys = buildBookLockKeys({
          novelId: currentJob.novelId,
          title: currentJob.title,
          author: currentJob.author,
          jobId: currentJob.jobId,
        });
        if (!this.acquireBookLock(createdKeys, lockOwnerId, currentJob.title, currentJob.jobId)) {
          entry.jobId = currentJob.jobId;
          entry.status = "skipped";
          entry.statusMessage = `Already running in another active slot (${currentJob.jobId})`;
          this.appendItemLog(
            entry,
            `Skipping duplicate — job ${currentJob.jobId} is already active in another slot.`,
          );
          await this.persistState();
          return "skipped";
        }

        entry.jobId = currentJob.jobId;
        entry.hasScratchCheckpoint = currentJob.hasScratchCheckpoint;
        entry.stage = currentJob.stage;
        entry.stageLabel = currentJob.stageLabel;
        entry.completedChapters = currentJob.completedChapters;
        entry.totalChapters = currentJob.totalChapters;
        entry.statusMessage = currentJob.stageLabel || "Pipeline started";
        entry.progressPercent = Math.max(10, currentJob.progressPercent);
        entry.actualCostUsd = currentJob.actualCostUsd || 0;
        this.mergeJobLogs(entry, currentJob.logs);
        await this.persistState();
      }

      // 2. Drive the resumable server step loop until completion, review gate, pause, skip, or error
      while (true) {
        await this.syncExternalControlSignalsFromS3();
        if (this.leaseLost) {
          // Another live server instance now owns the batch — exit cleanly without cancelling the job
          return "paused";
        }
        if (isSkipped()) {
          await this.deps
            .cancelBookImportJob(currentJob.jobId, "Skipped by admin in headless batch worker.")
            .catch(() => {});
          entry.status = "skipped";
          entry.statusMessage = "Skipped by admin (checkpoint saved in S3)";
          return "skipped";
        }
        if (isPaused()) {
          const pausedSnap = await this.deps
            .cancelBookImportJob(
              currentJob.jobId,
              "Paused by admin in headless batch worker (S3 checkpoints preserved).",
            )
            .catch(() => null);
          if (pausedSnap) {
            entry.stage = pausedSnap.stage;
            entry.stageLabel = pausedSnap.stageLabel;
            entry.progressPercent = pausedSnap.progressPercent;
            entry.actualCostUsd = pausedSnap.actualCostUsd || entry.actualCostUsd;
          }
          entry.status = "paused";
          entry.statusMessage = `Paused at ${entry.stageLabel || "checkpoint"} (resumable)`;
          return "paused";
        }

        const { job, hasMoreSteps } = await this.runWithRetry(
          () => this.deps.stepBookImportJob(currentJob!.jobId),
          () => isPaused() || isSkipped(),
          (msg) => {
            entry.statusMessage = msg;
            this.appendItemLog(entry, msg);
            void this.persistState();
          },
        );
        currentJob = job;

        entry.jobId = job.jobId;
        entry.hasScratchCheckpoint = job.hasScratchCheckpoint;
        entry.stage = job.stage;
        entry.stageLabel = job.stageLabel;
        entry.completedChapters = job.completedChapters;
        entry.totalChapters = job.totalChapters;
        entry.progressPercent = job.progressPercent;
        entry.actualCostUsd = job.actualCostUsd || 0;
        entry.statusMessage = job.stageLabel || entry.statusMessage;
        this.mergeJobLogs(entry, job.logs);

        // Sync control signals IMMEDIATELY after each step BEFORE persisting state.json or auto-publishing,
        // so a pause request sent to another Cloud Run instance is detected immediately and never overwritten.
        await this.syncExternalControlSignalsFromS3(true);
        if (this.leaseLost) {
          return "paused";
        }

        if (job.status === "completed") {
          entry.status = "completed";
          entry.progressPercent = 100;
          entry.publishedNovelId = job.novelId;
          entry.publishedCatalogRecord = job.result?.record;
          entry.statusMessage = isReimport
            ? "Reimported & published to S3"
            : "Imported & published to S3";
          entry.actualCostUsd = job.actualCostUsd || 0;
          if (this.canCallDirectNeonAuxTables() && !isReimport) {
            void markImportQueueMatchingBookImportedInNeon({
              queueItemId: item.queueItemId,
              novelId: job.novelId,
              title: item.title,
              author: item.author,
            }).catch(() => {});
          }
          await this.persistState();
          return "completed";
        }

        if (isSkipped()) {
          await this.deps
            .cancelBookImportJob(job.jobId, "Skipped by admin in headless batch worker.")
            .catch(() => {});
          entry.status = "skipped";
          entry.statusMessage = "Skipped by admin (checkpoint saved in S3)";
          await this.persistState();
          return "skipped";
        }

        if (isPaused()) {
          if (job.status !== "awaiting_review" && job.status !== "cancelled") {
            const haltEvent = getImportQuotaHaltEvent();
            await this.deps
              .cancelBookImportJob(
                job.jobId,
                haltEvent
                  ? `Auto-paused due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason}`
                  : "Paused by admin in headless batch worker (S3 checkpoints preserved).",
              )
              .catch(() => null);
          }
          entry.status = "paused";
          entry.statusMessage = isImportQuotaHalted()
            ? "Auto-paused (credits/quota limit) — S3 checkpoint preserved"
            : `Paused at ${entry.stageLabel || "checkpoint"} (resumable)`;
          await this.persistState();
          return "paused";
        }

        await this.persistState();

        if (job.status === "awaiting_review") {
          if (this.state.settings.autoPublish) {
            if (!isReimport && this.deps.listLibraryCatalogBooks) {
              const libraryBooks = await this.deps.listLibraryCatalogBooks(false).catch(() => []);
              const prePublishMatch = findLibraryMatchForBatchItem(
                {
                  novelId: job.novelId,
                  title: job.title || item.title,
                  author: job.author || item.author,
                  wikidataId: item.wikidataId,
                  openLibraryWorkId: item.openLibraryWorkId,
                },
                libraryBooks,
              );
              if (prePublishMatch) {
                await this.deps
                  .cancelBookImportJob(
                    job.jobId,
                    `Skipped publish — "${job.title || item.title}" is already imported in the library (${prePublishMatch.id}).`,
                  )
                  .catch(() => {});
                this.state.items = this.state.items.filter((e) => e.item.id !== entry.item.id);
                this.setActiveItemIds(
                  (this.state.activeItemIds || []).filter((id) => id !== entry.item.id),
                );
                await this.persistState();
                return "skipped";
              }
            }
            this.appendItemLog(
              entry,
              "Straight-through processing active — auto-approving & publishing book…",
            );
            entry.status = "running";
            entry.progressPercent = Math.max(94, job.progressPercent);
            entry.statusMessage = "Auto-approving & publishing to S3 & catalog…";
            await this.persistState();

            const published = await this.runWithRetry(
              () => this.deps.publishBookImportJob(job.jobId),
              () => isPaused() || isSkipped(),
              (msg) => {
                entry.statusMessage = msg;
                this.appendItemLog(entry, msg);
                void this.persistState();
              },
            );
            entry.status = "completed";
            entry.progressPercent = 100;
            entry.stage = "completed";
            entry.stageLabel = published.stageLabel;
            entry.publishedNovelId = published.novelId;
            entry.publishedCatalogRecord = published.result?.record;
            entry.actualCostUsd = published.actualCostUsd || entry.actualCostUsd;
            entry.statusMessage = isReimport
              ? "Auto-approved · Reimported & published to S3"
              : "Auto-approved · Imported & published to S3";
            this.mergeJobLogs(entry, published.logs);
            if (this.canCallDirectNeonAuxTables() && !isReimport) {
              void markImportQueueMatchingBookImportedInNeon({
                queueItemId: item.queueItemId,
                novelId: published.novelId,
                title: item.title,
                author: item.author,
              }).catch(() => {});
            }
            return "completed";
          }

          entry.status = "awaiting_review";
          entry.statusMessage = "Ready at Review Gate — approve or inspect in Importer";
          return "awaiting_review";
        }

        if (job.status === "failed") {
          throw new Error(job.error || "Import pipeline failed");
        }

        if (job.status === "cancelled") {
          entry.status = "paused";
          entry.statusMessage = isImportQuotaHalted()
            ? "Auto-paused (credits/quota limit) — S3 checkpoint preserved"
            : "Paused — S3 checkpoint saved";
          return "paused";
        }

        if (!hasMoreSteps) {
          throw new Error("Pipeline stopped unexpectedly before reaching review or completion.");
        }
      }
    } catch (err: any) {
      if (isSkipped()) {
        entry.status = "skipped";
        entry.statusMessage = "Skipped by admin";
        if (this.canCallDirectNeonAuxTables() && !isReimport && !entry.jobId) {
          void markImportQueueMatchingBookQueuedInNeon({
            queueItemId: item.queueItemId,
            title: item.title,
            author: item.author,
          }).catch(() => {});
        }
        return "skipped";
      }
      if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err) || isImportQuotaHalted()) {
        const haltEvent = isImportQuotaHaltError(err)
          ? err.event
          : isImportQuotaHalted()
            ? getImportQuotaHaltEvent()!
            : tripImportQuotaHalt({
                provider: "API",
                err,
                jobId: entry.jobId,
                novelId: entry.publishedNovelId || item.novelId,
                title: item.title,
              });
        if (entry.jobId) {
          await this.deps
            .cancelBookImportJob(
              entry.jobId,
              `Auto-paused due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason}`,
            )
            .catch(() => {});
        }
        entry.status = "paused";
        entry.error = null;
        entry.statusMessage = "Auto-paused (credits/quota limit) — S3 checkpoint preserved";
        this.appendItemLog(
          entry,
          `AUTO-PAUSED (${haltEvent.provider} credits/quota): ${haltEvent.reason}`,
        );
        return "paused";
      }
      if (isPaused()) {
        entry.status = "paused";
        entry.statusMessage = "Paused — S3 checkpoint preserved";
        return "paused";
      }
      const message = err?.message || "Unexpected error while importing book";
      const errCategory: HeadlessErrorCategory =
        err?.errorCategory === "source_not_found"
          ? "source_not_found"
          : classifyImportErrorCategory(message, entry.stage || (!entry.jobId ? "source_resolve" : undefined));
      entry.status = "failed";
      entry.error = message;
      entry.errorCategory = errCategory;
      entry.statusMessage =
        errCategory === "source_not_found"
          ? "Source not found — open in Single Importer (Search Grounding enabled) or retry"
          : "Failed — click Resume or open in Single Importer";
      this.appendItemLog(entry, `ERROR [${errCategory}]: ${message}`);
      return "failed";
    }
  }

  /**
   * Runs an existing single-book S3 scratch job in the background on the server
   * (so BookImporterTab can hand off a single book and survive closing the browser tab).
   */
  public async startSingleJobBackground(
    jobId: string,
    opts?: { autoPublish?: boolean },
  ): Promise<{ job: HeadlessJobSnapshotLike; backgroundRunning: boolean }> {
    await this.ensureStateLoaded(true);
    const existingJob = await this.deps.getBookImportJob(jobId);
    if (!existingJob) {
      const err: any = new Error("Import job not found.");
      err.status = 404;
      throw err;
    }
    if (existingJob.unresumable) {
      const err: any = new Error(
        "This import job was permanently stopped and archived (unresumable). Start a new import instead.",
      );
      err.status = 409;
      err.code = "JOB_UNRESUMABLE";
      throw err;
    }
    if (existingJob.status === "completed") {
      return { job: existingJob, backgroundRunning: false };
    }
    if (this.singleJobLoops.has(jobId)) {
      return { job: existingJob, backgroundRunning: true };
    }

    // If this exact jobId is already actively running inside the headless batch worker, return cleanly
    const activeBatchEntryForSameJob =
      this.isRemotelyActive() &&
      this.state.items.some(
        (e) => e.jobId === jobId && (e.status === "running" || e.status === "resolving"),
      );
    if (activeBatchEntryForSameJob) {
      return { job: existingJob, backgroundRunning: true };
    }

    const ownerId = `single:${jobId}`;
    const lockKeys = buildBookLockKeys({
      novelId: existingJob.novelId,
      title: existingJob.title,
      author: existingJob.author,
      jobId,
    });

    const localConflict = this.isBookLockedByOther(lockKeys, ownerId);
    if (localConflict) {
      const err: any = new Error(
        `Another import for "${existingJob.title}"${localConflict.jobId ? ` (${localConflict.jobId})` : ""} is already running.`,
      );
      err.status = 409;
      err.code = "DUPLICATE_BOOK_ACTIVE";
      throw err;
    }

    // Also block starting a single job if another live instance's batch is actively running the same book
    if (this.isRemotelyActive()) {
      const lockKeySet = new Set(lockKeys);
      const remoteConflict = this.state.items.find((e) => {
        if (e.status !== "running" && e.status !== "resolving") return false;
        if (e.jobId === jobId) return false;
        const otherKeys = buildBookLockKeys({
          novelId: e.publishedNovelId || e.item.novelId,
          title: e.item.title,
          author: e.item.author,
          jobId: e.jobId,
        });
        return otherKeys.some((k) => lockKeySet.has(k));
      });
      if (remoteConflict) {
        const err: any = new Error(
          `Another import for "${existingJob.title}"${remoteConflict.jobId ? ` (${remoteConflict.jobId})` : ""} is already running in the active batch.`,
        );
        err.status = 409;
        err.code = "DUPLICATE_BOOK_ACTIVE";
        throw err;
      }
    }

    if (!this.acquireBookLock(lockKeys, ownerId, existingJob.title, jobId)) {
      const err: any = new Error(`Another import for "${existingJob.title}" is already running.`);
      err.status = 409;
      err.code = "DUPLICATE_BOOK_ACTIVE";
      throw err;
    }

    const distributed = this.isDistributedModeEnabled();
    if (distributed) {
      const distLockRes = await this.distributedStore.acquireDistributedLocks({
        lockKeys: [...lockKeys, ownerId],
        ownerInstanceId: this.workerInstanceId,
        ownerId,
        jobId,
        title: existingJob.title,
        leaseMs: WORKER_LEASE_TTL_MS,
      });
      if (!distLockRes.acquired) {
        this.releaseBookLock(ownerId);
        const err: any = new Error(
          `Another import for "${existingJob.title}"${distLockRes.conflict?.jobId ? ` (${distLockRes.conflict.jobId})` : ""} is already running on another worker instance.`,
        );
        err.status = 409;
        err.code = "DUPLICATE_BOOK_ACTIVE";
        throw err;
      }
      await this.distributedStore.clearDistributedJobCancel(jobId).catch(() => {});
    }

    clearImportQuotaHalt();
    this.quotaAutoPauseNotice = null;
    this.singleJobStopRequested.delete(jobId);
    const autoPublish =
      typeof opts?.autoPublish === "boolean"
        ? opts.autoPublish
        : !existingJob.options?.pauseForReview;

    const singleLoopStartedAt = Date.now();
    const getSingleJobStopReason = async (): Promise<string | null> => {
      if (isImportQuotaHalted()) {
        const haltEvent = getImportQuotaHaltEvent();
        return haltEvent
          ? `Auto-paused due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason}`
          : "Auto-paused due to API credits/quota limit (S3 checkpoints preserved).";
      }
      if (this.singleJobStopRequested.has(jobId)) {
        return "Paused by admin after in-flight step finished (S3 checkpoints preserved).";
      }
      if (distributed) {
        const remoteCancelled = await this.distributedStore
          .isDistributedJobCancelRequested(jobId, singleLoopStartedAt)
          .catch(() => false);
        if (remoteCancelled) {
          this.singleJobStopRequested.add(jobId);
          return "Paused via distributed pause/cancel signal from another instance (S3 checkpoints preserved).";
        }
      }
      const control = await this.readControlSignalFromS3().catch(() => null);
      if (control?.pauseAllSingleJobsAt && control.pauseAllSingleJobsAt >= singleLoopStartedAt) {
        this.singleJobStopRequested.add(jobId);
        return "Paused by global pause-all-imports control signal (S3 checkpoints preserved).";
      }
      return null;
    };

    const singleLeaseRenewTimer = distributed
      ? setInterval(() => {
          void this.distributedStore
            .renewDistributedLocksByOwner({
              ownerInstanceId: this.workerInstanceId,
              ownerId,
              leaseMs: WORKER_LEASE_TTL_MS,
            })
            .catch(() => {});
        }, WORKER_HEARTBEAT_INTERVAL_MS)
      : null;
    singleLeaseRenewTimer?.unref?.();

    const loopPromise = runWithImportContext(
      {
        jobId,
        novelId: existingJob.novelId,
        title: existingJob.title,
        source: "single-bg",
      },
      async () => {
        try {
          while (true) {
            const preStepStopReason = await getSingleJobStopReason();
            if (preStepStopReason) {
              const latest = await this.deps.getBookImportJob(jobId).catch(() => null);
              if (
                latest &&
                latest.status !== "awaiting_review" &&
                latest.status !== "cancelled" &&
                latest.status !== "completed" &&
                latest.status !== "failed"
              ) {
                await this.deps.cancelBookImportJob(jobId, preStepStopReason).catch(() => {});
              }
              break;
            }
            const stepResult = await (async () => {
              const lockWaitDeadline = Date.now() + 75_000;
              while (true) {
                try {
                  return await this.runWithRetry(
                    () => this.deps.stepBookImportJob(jobId),
                    () => this.singleJobStopRequested.has(jobId) || isImportQuotaHalted(),
                    () => {},
                  );
                } catch (stepErr: any) {
                  const isStepLockConflict =
                    stepErr?.status === 409 &&
                    /step is already running/i.test(String(stepErr?.message || ""));
                  if (
                    isStepLockConflict &&
                    Date.now() < lockWaitDeadline &&
                    !(await getSingleJobStopReason())
                  ) {
                    await new Promise((r) => setTimeout(r, 3_000));
                    continue;
                  }
                  throw stepErr;
                }
              }
            })();
            const { job, hasMoreSteps } = stepResult;
            if (job.status === "completed") {
              await this.detachTargetsFromBatches(
                [
                  {
                    jobId: job.jobId,
                    queueItemId: job.queueItemId,
                    novelId: job.novelId,
                    title: job.title,
                    author: job.author,
                  },
                ],
                { reason: "Published via single-book import" },
              ).catch(() => {});
              break;
            }
            const postStepStopReason = await getSingleJobStopReason();
            if (postStepStopReason) {
              if (job.status !== "awaiting_review" && job.status !== "cancelled") {
                await this.deps.cancelBookImportJob(jobId, postStepStopReason).catch(() => {});
              }
              break;
            }
            if (job.status === "awaiting_review") {
              if (autoPublish) {
                const published = await this.runWithRetry(
                  () => this.deps.publishBookImportJob(jobId),
                  () => this.singleJobStopRequested.has(jobId) || isImportQuotaHalted(),
                  () => {},
                );
                await this.detachTargetsFromBatches(
                  [
                    {
                      jobId: published.jobId,
                      queueItemId: published.queueItemId || job.queueItemId,
                      novelId: published.novelId,
                      title: published.title,
                      author: published.author,
                    },
                  ],
                  { reason: "Published via single-book import" },
                ).catch(() => {});
              }
              break;
            }
            if (job.status === "failed" || job.status === "cancelled") {
              break;
            }
            if (!hasMoreSteps) {
              await this.deps
                .cancelBookImportJob(
                  jobId,
                  `Background runner paused at stage "${job.stage}" (no further automated steps returned; checkpoints preserved).`,
                )
                .catch(() => {});
              break;
            }
          }
        } catch (err: any) {
          if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err) || isImportQuotaHalted()) {
            const haltEvent = isImportQuotaHaltError(err)
              ? err.event
              : isImportQuotaHalted()
                ? getImportQuotaHaltEvent()!
                : tripImportQuotaHalt({
                    provider: "API",
                    err,
                    jobId,
                    novelId: existingJob.novelId,
                    title: existingJob.title,
                  });
            await this.deps
              .cancelBookImportJob(
                jobId,
                `Auto-paused due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason}`,
              )
              .catch(() => {});
            console.warn(
              `[HeadlessImportWorker] Single background job ${jobId} auto-paused due to ${haltEvent.provider} credits/quota limit: ${haltEvent.reason}`,
            );
          } else {
            const errMsg = err?.message || String(err || "Unknown background runner error");
            console.error(
              `[HeadlessImportWorker] Single background job ${jobId} stopped with error:`,
              errMsg,
            );
            recordCentralError({
              source: "import-pipeline",
              severity: "error",
              category: "background_import_stopped",
              module: "HeadlessImportWorker",
              message: `Single background job ${jobId} (${existingJob.title}) stopped with error: ${errMsg}`,
              error: err,
              novelId: existingJob.novelId,
              context: {
                jobId,
                title: existingJob.title,
                stage: existingJob.stage,
              },
            });
            const latestSnap = await this.deps.getBookImportJob(jobId).catch(() => null);
            if (
              latestSnap &&
              latestSnap.status !== "failed" &&
              latestSnap.status !== "completed" &&
              latestSnap.status !== "awaiting_review"
            ) {
              await this.deps
                .cancelBookImportJob(
                  jobId,
                  `Background runner stopped with error: ${errMsg} (checkpoints preserved for resume).`,
                )
                .catch(() => {});
            }
          }
        } finally {
          if (singleLeaseRenewTimer) {
            clearInterval(singleLeaseRenewTimer);
          }
          this.singleJobLoops.delete(jobId);
          this.singleJobStopRequested.delete(jobId);
          this.releaseBookLock(ownerId);
          if (distributed) {
            await this.distributedStore
              .releaseDistributedLocksByOwner({
                ownerInstanceId: this.workerInstanceId,
                ownerId,
              })
              .catch(() => {});
            void this.publishWorkerHeartbeat();
          }
          this.wakeBatchLoop();
        }
      },
    );

    this.singleJobLoops.set(jobId, loopPromise);
    if (distributed) {
      void this.publishWorkerHeartbeat();
    }
    return { job: existingJob, backgroundRunning: true };
  }

  public stopSingleJobBackground(jobId: string): void {
    this.singleJobStopRequested.add(jobId);
    if (this.isDistributedModeEnabled()) {
      void this.distributedStore
        .requestDistributedJobCancel(jobId, this.workerInstanceId)
        .catch(() => {});
    }
    for (const entry of this.state.items) {
      if (
        entry.jobId === jobId &&
        !entry.supersededByBatchId &&
        (entry.status === "running" || entry.status === "resolving")
      ) {
        this.pauseItemIds.add(entry.item.id);
      }
    }
  }

  public async detachOrSkipJobIfInBatch(jobId: string): Promise<boolean> {
    this.stopSingleJobBackground(jobId);
    await this.ensureStateLoaded(true).catch(() => {});
    const matchingEntries = this.state.items.filter(
      (entry) =>
        entry.jobId === jobId &&
        !entry.supersededByBatchId &&
        entry.status !== "completed" &&
        entry.status !== "skipped",
    );
    if (matchingEntries.length === 0) return false;
    for (const entry of matchingEntries) {
      await this.skipItem(entry.item.id).catch(() => {});
    }
    return true;
  }

  /**
   * Called during Cloud Run / server SIGTERM or SIGINT shutdown so any active
   * single-book background jobs record a clear pause reason instead of vanishing
   * silently without a message on container rollover.
   */
  public async pauseActiveSingleJobsForShutdown(signal = "SIGTERM"): Promise<void> {
    const activeJobIds = Array.from(this.singleJobLoops.keys());
    if (activeJobIds.length === 0) return;
    console.warn(
      `[HeadlessImportWorker] Graceful shutdown (${signal}): pausing ${activeJobIds.length} active background import job(s): ${activeJobIds.join(", ")}`,
    );
    const distributed = this.isDistributedModeEnabled();
    await Promise.allSettled(
      activeJobIds.map(async (jobId) => {
        this.singleJobStopRequested.add(jobId);
        await this.deps
          .cancelBookImportJob(
            jobId,
            `Paused automatically during server restart/deploy (${signal}) — checkpoints preserved for Resume.`,
          )
          .catch(() => {});
        const ownerId = `single:${jobId}`;
        this.releaseBookLock(ownerId);
        if (distributed) {
          await this.distributedStore
            .releaseDistributedLocksByOwner({
              ownerInstanceId: this.workerInstanceId,
              ownerId,
            })
            .catch(() => {});
        }
      }),
    );
  }
}
