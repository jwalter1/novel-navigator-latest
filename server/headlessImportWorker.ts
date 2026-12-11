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

export const HEADLESS_WORKER_STATE_S3_KEY = "import-scratch/headless-worker/state.json";
export const HEADLESS_WORKER_BATCH_HISTORY_S3_KEY =
  "import-scratch/headless-worker/batch-history.json";

const MAX_BATCH_ITEMS = 250;
const MAX_BATCH_HISTORY_ENTRIES = 100;
const MAX_ITEM_LOGS = 80;
const STEP_MAX_RETRIES = 4;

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
  generateCover: boolean;
  runCoverCritic: boolean;
  generateSprites: boolean;
  autoAssignVoices: boolean;
  runValidationHarness: boolean;
  indexForSearch: boolean;
  generateEmbeddings: boolean;
  includeWebSearch: boolean;
  fallbackToAdaptationIfMissing: boolean;
  reimportOptions: ReimportPreservationOptions;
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
  publishedNovelId?: string;
  publishedCatalogRecord?: ImportedCatalogRecord;
  firestoreSynced?: boolean;
  hasScratchCheckpoint?: boolean;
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
  title: string;
  author: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "cancelled";
  stage: string;
  stageLabel: string;
  progressPercent: number;
  completedChapters: number;
  totalChapters: number;
  hasScratchCheckpoint: boolean;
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
}

export const MIN_BATCH_CONCURRENCY = 1;
export const MAX_BATCH_CONCURRENCY = 10;

function clampBatchConcurrency(value: unknown, fallback = 1): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) {
    return Math.max(MIN_BATCH_CONCURRENCY, Math.min(MAX_BATCH_CONCURRENCY, Math.round(fallback)));
  }
  return Math.max(MIN_BATCH_CONCURRENCY, Math.min(MAX_BATCH_CONCURRENCY, Math.round(num)));
}

const DEFAULT_HEADLESS_BATCH_SETTINGS: HeadlessBatchSettings = {
  concurrency: 1,
  autoPublish: true,
  continueOnError: true,
  includeAbridged: true,
  generateCover: true,
  runCoverCritic: true,
  generateSprites: true,
  autoAssignVoices: true,
  runValidationHarness: true,
  indexForSearch: true,
  generateEmbeddings: false,
  includeWebSearch: false,
  fallbackToAdaptationIfMissing: false,
  reimportOptions: { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS },
};

const RETRYABLE_ERROR_RE =
  /econnreset|etimedout|socket hang up|temporarily unavailable|timed?\s*out|rate limit|too many requests|429|overloaded|bad gateway|gateway timeout|service unavailable|500|502|503|504|connection terminated|fetch failed|network|currently busy|already running/i;

function isRetryableServerError(err: any): boolean {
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
    reimportOptions: raw.reimportOptions
      ? normalizeReimportPreservationOptions({
          ...base.reimportOptions,
          ...raw.reimportOptions,
        })
      : { ...base.reimportOptions },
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
    activeItemId: null,
    activeItemIds: [],
    skipRequestedItemId: null,
    skipRequestedItemIds: [],
    notice: null,
    settings: normalizeHeadlessSettings(null),
    items: [],
  };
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
  private state: HeadlessWorkerState = createEmptyWorkerState();
  private stateLoadedFromS3 = false;
  private saveChain: Promise<void> = Promise.resolve();
  private persistQueued = false;
  private activeLoopPromise: Promise<void> | null = null;
  private loopWakeResolvers: Array<() => void> = [];
  private lastControlSyncAt = 0;
  private controlSyncInFlight: Promise<void> | null = null;
  private pauseRequested = false;

  // Single-book background job tracking (for BookImporterTab "Run in Background")
  private singleJobLoops = new Map<string, Promise<void>>();
  private singleJobStopRequested = new Set<string>();

  constructor(deps: HeadlessImportWorkerDeps) {
    this.deps = deps;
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

  private async readStateFromS3(): Promise<HeadlessWorkerState | null> {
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
      const parsed = JSON.parse(bodyStr);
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
        activeItemId: activeItemIds[0] ?? null,
        activeItemIds,
        skipRequestedItemId: skipRequestedItemIds[0] ?? null,
        skipRequestedItemIds,
        notice: typeof parsed.notice === "string" ? parsed.notice : null,
        settings: normalizeHeadlessSettings(parsed.settings),
        items: parsed.items,
      };
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      console.warn("[HeadlessImportWorker] Failed to read state from S3:", err?.message || err);
      return null;
    }
  }

  private async ensureStateLoaded(forceRefresh = false): Promise<HeadlessWorkerState> {
    if (this.stateLoadedFromS3 && (!forceRefresh || Boolean(this.activeLoopPromise))) {
      return this.state;
    }
    const loaded = await this.readStateFromS3();
    if (loaded) {
      this.state = loaded;
    }
    this.stateLoadedFromS3 = true;
    return this.state;
  }

  private isRemotelyActive(): boolean {
    if (this.activeLoopPromise) return true;
    return (
      (this.state.status === "running" || this.state.status === "pausing") &&
      Date.now() - this.state.updatedAt < 5 * 60_000
    );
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

  private async syncExternalControlSignalsFromS3(): Promise<void> {
    const now = Date.now();
    if (now - this.lastControlSyncAt < 3000) return;
    if (this.controlSyncInFlight) {
      await this.controlSyncInFlight;
      return;
    }
    this.controlSyncInFlight = (async () => {
      try {
        this.lastControlSyncAt = Date.now();
        const remote = await this.readStateFromS3();
        if (!remote || remote.batchId !== this.state.batchId) return;
        if (remote.status === "pausing" || remote.status === "paused") {
          this.pauseRequested = true;
          this.state.status = "pausing";
        }
        const mergedSkips = new Set<string>(this.state.skipRequestedItemIds || []);
        for (const sid of remote.skipRequestedItemIds || []) {
          mergedSkips.add(sid);
        }
        if (remote.skipRequestedItemId) mergedSkips.add(remote.skipRequestedItemId);
        if (mergedSkips.size !== (this.state.skipRequestedItemIds?.length || 0)) {
          this.setSkipRequestedItemIds(Array.from(mergedSkips));
        }
        if (remote.settings) {
          const prevConcurrency = this.state.settings.concurrency;
          this.state.settings = normalizeHeadlessSettings(remote.settings, this.state.settings);
          if (this.state.settings.concurrency > prevConcurrency) {
            this.wakeBatchLoop();
          }
        }
      } finally {
        this.controlSyncInFlight = null;
      }
    })();
    await this.controlSyncInFlight;
  }

  private persistState(): Promise<void> {
    this.state.updatedAt = Date.now();
    if (this.persistQueued) {
      return this.saveChain;
    }
    this.persistQueued = true;
    this.saveChain = this.saveChain
      .catch(() => {})
      .then(async () => {
        this.persistQueued = false;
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

    const items: HeadlessBatchHistoryItemSummary[] = state.items.map((e) => {
      if (e.status === "completed") completedCount++;
      else if (e.status === "awaiting_review") awaitingReviewCount++;
      else if (e.status === "failed") failedCount++;
      else if (e.status === "skipped") skippedCount++;
      else pausedOrPendingCount++;
      totalCostUsd += Number(e.actualCostUsd || 0);
      return {
        itemId: e.item.id,
        ...(e.jobId ? { jobId: e.jobId } : {}),
        ...(e.publishedNovelId || e.item.novelId
          ? { novelId: e.publishedNovelId || e.item.novelId }
          : {}),
        title: e.item.title,
        author: e.item.author,
        mode: e.item.mode,
        status: e.status,
        statusMessage: e.statusMessage,
        progressPercent: e.progressPercent,
        actualCostUsd: Number(e.actualCostUsd || 0),
        ...(typeof e.completedChapters === "number"
          ? { completedChapters: e.completedChapters }
          : {}),
        ...(typeof e.totalChapters === "number" ? { totalChapters: e.totalChapters } : {}),
        error: e.error,
        ...(e.publishedNovelId ? { publishedNovelId: e.publishedNovelId } : {}),
        updatedAt: e.updatedAt,
      };
    });

    return {
      batchId: state.batchId,
      mode: state.mode,
      status: state.status,
      startedAt: state.startedAt || state.updatedAt || Date.now(),
      updatedAt: state.updatedAt || Date.now(),
      finishedAt: state.finishedAt,
      totalItems: state.items.length,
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

  private async readBatchHistoryFromS3(): Promise<HeadlessBatchHistoryEntry[]> {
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
      if (!text) return [];
      const parsed = JSON.parse(text);
      return Array.isArray(parsed?.batches) ? (parsed.batches as HeadlessBatchHistoryEntry[]) : [];
    } catch (err: any) {
      if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
        console.warn("[HeadlessImportWorker] Failed to read batch history:", err?.message || err);
      }
      return [];
    }
  }

  private async upsertBatchHistory(stateToRecord: HeadlessWorkerState): Promise<void> {
    const entry = this.buildBatchHistoryEntry(stateToRecord);
    if (!entry) return;
    const s3 = this.deps.getS3Client();
    const bucket = this.deps.getS3Bucket();
    if (!s3 || !bucket) return;
    try {
      const existing = await this.readBatchHistoryFromS3();
      const filtered = existing.filter((b) => b.batchId !== entry.batchId);
      const next = [entry, ...filtered]
        .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
        .slice(0, MAX_BATCH_HISTORY_ENTRIES);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: HEADLESS_WORKER_BATCH_HISTORY_S3_KEY,
          Body: JSON.stringify({ version: 1, updatedAt: Date.now(), batches: next }),
          ContentType: "application/json",
        }),
      );
    } catch (err: any) {
      console.warn("[HeadlessImportWorker] Failed to save batch history:", err?.message || err);
    }
  }

  public async getBatchHistory(): Promise<HeadlessBatchHistoryEntry[]> {
    await this.ensureStateLoaded(true);
    const archived = await this.readBatchHistoryFromS3();
    const current = this.buildBatchHistoryEntry(this.state);
    if (!current) return archived;
    const merged = [current, ...archived.filter((b) => b.batchId !== current.batchId)];
    return merged
      .sort((a, b) => (b.startedAt || b.updatedAt) - (a.startedAt || a.updatedAt))
      .slice(0, MAX_BATCH_HISTORY_ENTRIES);
  }

  public async getStatus(): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    return {
      state: this.state,
      activeLoopRunning: this.isRemotelyActive(),
      activeSingleJobIds: Array.from(this.singleJobLoops.keys()),
    };
  }

  public isSingleJobBackgroundRunning(jobId: string): boolean {
    return this.singleJobLoops.has(jobId);
  }

  /**
   * Called once on server boot: checks S3 for an interrupted headless batch
   * and automatically resumes from the last S3 scratch checkpoint.
   */
  public async bootstrapAutoResume(): Promise<void> {
    try {
      const state = await this.ensureStateLoaded();
      if (state.status === "pausing") {
        state.status = "paused";
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        state.notice = "Paused cleanly before server restart.";
        await this.persistState();
        return;
      }
      if (state.status !== "running") return;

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
        await this.persistState();
        return;
      }

      this.setActiveItemIds([]);
      this.setSkipRequestedItemIds([]);
      state.notice =
        recoveredCount > 0
          ? "Resumed automatically after server restart from S3 checkpoints."
          : "Resumed headless batch worker from S3 state.";
      await this.persistState();
      console.log(
        `[HeadlessImportWorker] Auto-resuming batch ${state.batchId} (${state.items.length} items, concurrency=${state.settings.concurrency}) after server boot.`,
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
    for (const raw of params.items.slice(0, MAX_BATCH_ITEMS)) {
      const clean = sanitizeBatchQueueItem(raw, mode);
      if (!clean || seenIds.has(clean.id)) continue;
      seenIds.add(clean.id);
      sanitizedItems.push(clean);
    }

    if (sanitizedItems.length === 0) {
      const err: any = new Error("No valid book items provided.");
      err.status = 400;
      throw err;
    }

    const now = Date.now();
    const toItemState = (item: BatchQueueItem): HeadlessBatchItemState => ({
      item,
      status: "pending",
      statusMessage: "Queued for server worker",
      progressPercent: 0,
      actualCostUsd: 0,
      error: null,
      logs: [],
      updatedAt: now,
    });

    if (params.append && this.state.batchId && this.state.items.length > 0) {
      const existingIds = new Set(this.state.items.map((e) => e.item.id));
      const additions = sanitizedItems
        .filter((it) => !existingIds.has(it.id))
        .slice(0, Math.max(0, MAX_BATCH_ITEMS - this.state.items.length))
        .map(toItemState);

      if (additions.length > 0) {
        this.state.items = [...this.state.items, ...additions];
      }
      if (params.settings) {
        this.state.settings = normalizeHeadlessSettings(params.settings, this.state.settings);
      }
      if (!this.activeLoopPromise && !this.isRemotelyActive() && this.state.status !== "running") {
        this.pauseRequested = false;
        this.state.status = "running";
        this.state.finishedAt = null;
        this.state.notice = `Appended ${additions.length} book${additions.length === 1 ? "" : "s"} and resumed server worker.`;
        await this.persistState();
        this.ensureWorkerLoopRunning();
      } else {
        this.state.notice = `Appended ${additions.length} book${additions.length === 1 ? "" : "s"} to running server batch.`;
        await this.persistState();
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

    this.pauseRequested = false;
    this.state = {
      version: 1,
      batchId: `batch_${now.toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
      mode,
      status: "running",
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      startedByUid: params.startedByUid,
      activeItemId: null,
      activeItemIds: [],
      skipRequestedItemId: null,
      skipRequestedItemIds: [],
      notice: null,
      settings: normalizeHeadlessSettings(params.settings),
      items: sanitizedItems.map(toItemState),
    };

    await this.persistState();
    this.ensureWorkerLoopRunning();
    return this.getStatus();
  }

  public async pauseBatch(): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    if (this.activeLoopPromise || this.isRemotelyActive()) {
      this.pauseRequested = true;
      this.state.status = "pausing";
      this.state.notice =
        "Pause requested — finishing active steps cleanly and saving S3 checkpoints…";
      await this.persistState();
      this.wakeBatchLoop();
    } else if (this.state.status === "running" || this.state.status === "pausing") {
      this.pauseRequested = false;
      this.state.status = "paused";
      this.setActiveItemIds([]);
      this.setSkipRequestedItemIds([]);
      this.state.notice = "Batch paused (S3 checkpoints preserved).";
      await this.persistState();
    }
    return this.getStatus();
  }

  public async resumeBatch(
    settingsPatch?: Partial<HeadlessBatchSettings>,
  ): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    if (settingsPatch) {
      this.state.settings = normalizeHeadlessSettings(settingsPatch, this.state.settings);
    }
    const hasRunnable = this.state.items.some(
      (e) => e.status === "pending" || e.status === "paused",
    );
    if (!hasRunnable) {
      const err: any = new Error("No pending or paused books remain to resume.");
      err.status = 400;
      throw err;
    }
    this.pauseRequested = false;
    this.state.status = "running";
    this.state.finishedAt = null;
    this.state.notice = null;
    await this.persistState();
    this.ensureWorkerLoopRunning();
    return this.getStatus();
  }

  public async updateSettings(
    settingsPatch: Partial<HeadlessBatchSettings>,
  ): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    const prevConcurrency = this.state.settings.concurrency;
    this.state.settings = normalizeHeadlessSettings(settingsPatch, this.state.settings);
    await this.persistState();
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

    const isCurrentlyActive =
      this.state.activeItemIds.includes(targetId) || this.state.activeItemId === targetId;

    if (isCurrentlyActive && (this.activeLoopPromise || this.isRemotelyActive())) {
      const nextSkips = Array.from(new Set([...(this.state.skipRequestedItemIds || []), targetId]));
      this.setSkipRequestedItemIds(nextSkips);
      this.state.notice = `Skipping "${entry.item.title}" after the current step finishes…`;
      await this.persistState();
    } else if (entry.status === "pending" || entry.status === "paused" || entry.status === "failed") {
      entry.status = "skipped";
      entry.statusMessage = "Skipped by admin";
      entry.updatedAt = Date.now();
      this.appendItemLog(entry, "Skipped by admin.");
      await this.persistState();
    }
    return this.getStatus();
  }

  public async retryFailed(itemId?: string): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    let resetCount = 0;
    for (const entry of this.state.items) {
      const matchesTarget = itemId
        ? entry.item.id === itemId
        : entry.status === "failed";
      if (!matchesTarget) continue;
      if (entry.status !== "failed" && entry.status !== "skipped" && entry.status !== "paused") {
        continue;
      }
      entry.status = entry.jobId && entry.hasScratchCheckpoint ? "paused" : "pending";
      entry.error = null;
      entry.statusMessage =
        entry.jobId && entry.hasScratchCheckpoint
          ? "Queued to resume from S3 checkpoint"
          : "Queued for retry";
      entry.updatedAt = Date.now();
      this.appendItemLog(entry, "Queued for retry by admin.");
      resetCount++;
    }

    if (resetCount === 0) {
      const err: any = new Error("No failed items matched to retry.");
      err.status = 400;
      throw err;
    }

    this.pauseRequested = false;
    this.state.status = "running";
    this.state.finishedAt = null;
    this.state.notice = `Retrying ${resetCount} book${resetCount === 1 ? "" : "s"}…`;
    await this.persistState();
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
    entry.updatedAt = Date.now();
    await this.persistState();
  }

  public async clearBatch(): Promise<HeadlessWorkerStatusResponse> {
    await this.ensureStateLoaded(true);
    if (this.activeLoopPromise || this.isRemotelyActive()) {
      const err: any = new Error(
        "Cannot clear batch while the server worker is actively running. Pause it first.",
      );
      err.status = 409;
      throw err;
    }
    if (this.state.batchId && this.state.items.length > 0) {
      await this.upsertBatchHistory(this.state);
    }
    this.pauseRequested = false;
    this.state = createEmptyWorkerState();
    await this.persistState();
    return this.getStatus();
  }

  private ensureWorkerLoopRunning(): void {
    if (this.activeLoopPromise) {
      this.wakeBatchLoop();
      return;
    }
    this.activeLoopPromise = this.runBatchLoop()
      .catch((err) => {
        console.error("[HeadlessImportWorker] Unhandled loop error:", err);
        this.state.status = "failed";
        this.state.notice = err?.message || "Headless worker encountered an unexpected error.";
        this.setActiveItemIds([]);
        this.setSkipRequestedItemIds([]);
        void this.persistState();
      })
      .finally(() => {
        this.activeLoopPromise = null;
        this.wakeBatchLoop();
      });
  }

  private finalizeBatchStatus(): void {
    const items = this.state.items;
    const anyPendingOrPaused = items.some(
      (e) => e.status === "pending" || e.status === "paused",
    );
    const anyFailed = items.some((e) => e.status === "failed");
    const completed = items.filter((e) => e.status === "completed").length;
    const review = items.filter((e) => e.status === "awaiting_review").length;
    const failed = items.filter((e) => e.status === "failed").length;

    if (this.pauseRequested || anyPendingOrPaused) {
      this.state.status = "paused";
      if (!this.state.notice) {
        this.state.notice = `Paused — ${completed} published, ${
          items.filter((e) => e.status === "pending" || e.status === "paused").length
        } remaining.`;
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

  private async runBatchLoop(): Promise<void> {
    this.state.status = "running";
    await this.persistState();

    const runningTasks = new Map<string, Promise<void>>();
    let stopSchedulingAfterError = false;

    const launchEntry = (entry: HeadlessBatchItemState) => {
      const itemId = entry.item.id;
      const wasPausedWithCheckpoint = Boolean(
        entry.status === "paused" && entry.jobId && entry.hasScratchCheckpoint !== false,
      );
      // Claim synchronously before any await so no two parallel slots pick the same book
      entry.status = wasPausedWithCheckpoint ? "running" : "resolving";
      entry.error = null;
      entry.statusMessage = wasPausedWithCheckpoint
        ? "Resuming from S3 checkpoint…"
        : entry.item.mode === "reimport"
          ? "Inspecting existing S3 assets…"
          : "Resolving book source…";
      entry.updatedAt = Date.now();

      this.setActiveItemIds([...runningTasks.keys(), itemId]);
      void this.persistState();

      const task = this.processSingleBatchItem(entry, wasPausedWithCheckpoint)
        .then((outcome) => {
          if (outcome === "failed" && !this.state.settings.continueOnError) {
            stopSchedulingAfterError = true;
            this.state.notice = `Stopped scheduling after "${entry.item.title}" failed (Continue on error is off).`;
          }
        })
        .catch((err: any) => {
          entry.status = "failed";
          entry.error = err?.message || "Unexpected worker error";
          entry.statusMessage = "Failed — click Retry or open in Single Importer";
          this.appendItemLog(entry, `ERROR: ${entry.error}`);
          if (!this.state.settings.continueOnError) {
            stopSchedulingAfterError = true;
            this.state.notice = `Stopped scheduling after "${entry.item.title}" failed (Continue on error is off).`;
          }
        })
        .finally(() => {
          runningTasks.delete(itemId);
          this.setActiveItemIds(Array.from(runningTasks.keys()));
          if (this.isItemSkipRequested(itemId)) {
            this.setSkipRequestedItemIds(
              (this.state.skipRequestedItemIds || []).filter((id) => id !== itemId),
            );
          }
          void this.persistState();
          this.wakeBatchLoop();
        });

      runningTasks.set(itemId, task);
    };

    while (true) {
      await this.syncExternalControlSignalsFromS3();
      const targetConcurrency = clampBatchConcurrency(this.state.settings.concurrency, 1);

      while (
        !this.pauseRequested &&
        !stopSchedulingAfterError &&
        runningTasks.size < targetConcurrency
      ) {
        const nextEntry = this.state.items.find(
          (e) =>
            (e.status === "pending" || e.status === "paused") &&
            !runningTasks.has(e.item.id),
        );
        if (!nextEntry) break;
        launchEntry(nextEntry);
      }

      if (runningTasks.size === 0) {
        break;
      }

      // Wait for any active book to finish OR a live concurrency increase / append / pause signal
      const wakePromise = new Promise<void>((resolve) => {
        this.loopWakeResolvers.push(resolve);
      });
      await Promise.race([...runningTasks.values(), wakePromise]);
    }

    this.setActiveItemIds([]);
    this.setSkipRequestedItemIds([]);
    this.finalizeBatchStatus();
    this.pauseRequested = false;
    await this.persistState();
  }

  private async processSingleBatchItem(
    entry: HeadlessBatchItemState,
    resumeFromPausedCheckpoint = false,
  ): Promise<"completed" | "awaiting_review" | "failed" | "skipped" | "paused"> {
    const item = entry.item;
    const isReimport = item.mode === "reimport";
    const isSkipped = () => this.isItemSkipRequested(item.id);
    const isPaused = () => this.pauseRequested;

    try {
      let currentJob: HeadlessJobSnapshotLike | null = null;

      // Resume directly from existing S3 scratch checkpoint when possible
      if (
        entry.jobId &&
        entry.hasScratchCheckpoint !== false &&
        (resumeFromPausedCheckpoint || entry.status === "paused" || entry.status === "failed")
      ) {
        const existingJob = await this.deps.getBookImportJob(entry.jobId).catch(() => null);
        if (existingJob && existingJob.hasScratchCheckpoint && existingJob.status !== "completed") {
          currentJob = existingJob;
          entry.status = "running";
          entry.error = null;
          entry.stage = existingJob.stage;
          entry.stageLabel = existingJob.stageLabel;
          entry.statusMessage = `Resuming from S3 checkpoint (${existingJob.stageLabel || "in progress"})…`;
          this.appendItemLog(entry, `Resuming scratch job ${entry.jobId} from S3 checkpoint.`);
          await this.persistState();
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

        const shouldSkipCoverForReimport =
          isReimport && cfg.reimportOptions.preserveCover && existingCoverExists;

        const basePipelineOptions: ImportPipelineOptions = {
          bookMode: item.recommendedBookMode || "public_domain_prose",
          includeAbridged: cfg.includeAbridged,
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

          if (!analysisResult && !isSkipped() && !isPaused()) {
            if (cfg.fallbackToAdaptationIfMissing) {
              analysisResult = await runAdaptationAnalysis(
                "No matching public-domain text found (fallback enabled)",
              );
            } else {
              throw new Error(
                lastAnalyzeError
                  ? `No usable public-domain source found (${lastAnalyzeError}). Open in Single Importer to pick or upload a source manually.`
                  : "No matching public-domain source found in archives. Open in Single Importer to pick a source, upload a file, or switch to Editorial Adaptation.",
              );
            }
          }
        }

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
        };

        const targetNovelId =
          isReimport && item.novelId ? item.novelId : analysisResult.metrics.suggestedId;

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
          },
          analysisResult.entry,
        );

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
        await this.persistState();

        if (job.status === "completed") {
          entry.status = "completed";
          entry.progressPercent = 100;
          entry.publishedNovelId = job.novelId;
          entry.publishedCatalogRecord = job.result?.record;
          entry.statusMessage = isReimport
            ? "Reimported & published to S3"
            : "Imported & published to S3";
          entry.actualCostUsd = job.actualCostUsd || 0;
          return "completed";
        }

        if (job.status === "awaiting_review") {
          if (this.state.settings.autoPublish) {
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
          entry.statusMessage = "Paused — S3 checkpoint saved";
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
        return "skipped";
      }
      if (isPaused()) {
        entry.status = "paused";
        entry.statusMessage = "Paused — S3 checkpoint preserved";
        return "paused";
      }
      const message = err?.message || "Unexpected error while importing book";
      entry.status = "failed";
      entry.error = message;
      entry.statusMessage = "Failed — click Retry or open in Single Importer";
      this.appendItemLog(entry, `ERROR: ${message}`);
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
    const existingJob = await this.deps.getBookImportJob(jobId);
    if (!existingJob) {
      const err: any = new Error("Import job not found.");
      err.status = 404;
      throw err;
    }
    if (existingJob.status === "completed") {
      return { job: existingJob, backgroundRunning: false };
    }
    if (this.singleJobLoops.has(jobId)) {
      return { job: existingJob, backgroundRunning: true };
    }

    this.singleJobStopRequested.delete(jobId);
    const autoPublish =
      typeof opts?.autoPublish === "boolean"
        ? opts.autoPublish
        : !existingJob.options?.pauseForReview;

    const loopPromise = (async () => {
      try {
        while (!this.singleJobStopRequested.has(jobId)) {
          const { job, hasMoreSteps } = await this.runWithRetry(
            () => this.deps.stepBookImportJob(jobId),
            () => this.singleJobStopRequested.has(jobId),
            () => {},
          );
          if (job.status === "completed") {
            break;
          }
          if (job.status === "awaiting_review") {
            if (autoPublish) {
              await this.runWithRetry(
                () => this.deps.publishBookImportJob(jobId),
                () => this.singleJobStopRequested.has(jobId),
                () => {},
              );
            }
            break;
          }
          if (job.status === "failed" || job.status === "cancelled" || !hasMoreSteps) {
            break;
          }
        }
      } catch (err: any) {
        console.error(
          `[HeadlessImportWorker] Single background job ${jobId} stopped with error:`,
          err?.message || err,
        );
      } finally {
        this.singleJobLoops.delete(jobId);
        this.singleJobStopRequested.delete(jobId);
      }
    })();

    this.singleJobLoops.set(jobId, loopPromise);
    return { job: existingJob, backgroundRunning: true };
  }

  public stopSingleJobBackground(jobId: string): void {
    this.singleJobStopRequested.add(jobId);
  }
}
