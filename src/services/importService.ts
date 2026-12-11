import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { Chapter, Character, NovelMetadata } from "../types";
import { paginateChapters } from "./paginationService";
import type {
  ActualUsageTracker,
  AnalyzedBookMetrics,
  ImportBookMode,
  ImportCostEstimate,
  ImportPipelineOptions,
} from "../lib/importCostEstimator";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";
import type { BatchImportMode, BatchQueueItem } from "../lib/batchImportUtils";

export interface BookSearchResult {
  id: string;
  title: string;
  author: string;
  languages: string[];
  textUrl: string;
}

export interface BookSearchResponse {
  books: BookSearchResult[];
  correctedQuery: string | null;
}

export async function searchBooksByTitle(
  query: string,
): Promise<BookSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) return { books: [], correctedQuery: null };
  const res = await fetch(
    `/api/import/search?q=${encodeURIComponent(trimmed)}`,
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to search books");
  }
  return {
    books: Array.isArray(data.books) ? data.books : [],
    correctedQuery:
      typeof data?.correctedQuery === "string" && data.correctedQuery.trim()
        ? data.correctedQuery.trim()
        : null,
  };
}

export interface QueueBookLookupResult {
  id: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  sourceUrl?: string;
}

export async function searchBooksForImportQueue(
  query: string,
  signal?: AbortSignal,
): Promise<QueueBookLookupResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const res = await fetch(
    `/api/import-queue/book-search?q=${encodeURIComponent(trimmed)}`,
    { signal },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return [];
  }
  return Array.isArray(data.results) ? data.results : [];
}

export async function fetchRawBookText(url: string): Promise<string> {
  const res = await fetch(`/api/import/fetch?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error("Failed to fetch book text from server");
  const data = await res.json();
  return data.text;
}

export async function extractNovelMetadata(text: string): Promise<Partial<NovelMetadata>> {
  const res = await fetch("/api/import/metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to extract metadata from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to extract metadata");
  }
  return data.metadata;
}

export async function extractCharacters(text: string): Promise<Record<string, Character>> {
  const res = await fetch("/api/import/characters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to extract characters from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to extract characters");
  }

  const parsed = data.characters;
  const characters: Record<string, Character> = {};

  Object.entries(parsed).forEach(([id, char]: [string, any]) => {
    characters[id] = {
      ...char,
      id,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`,
    };
  });

  return characters;
}

export async function splitIntoChapters(text: string): Promise<{ title: string; text: string }[]> {
  const res = await fetch("/api/import/chapters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to split chapters from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to split chapters");
  }

  const structure = data.chapters;
  const chapters: { title: string; text: string }[] = [];

  for (let i = 0; i < structure.length; i++) {
    const current = structure[i];
    const next = structure[i + 1];

    const startIndex = text.indexOf(current.startingSnippet);
    const endIndex = next ? text.indexOf(next.startingSnippet) : text.length;

    if (startIndex !== -1) {
      chapters.push({
        title: current.title,
        text: text.substring(startIndex, endIndex).trim(),
      });
    }
  }

  return chapters;
}

export async function processChapter(
  chapterTitle: string,
  chapterId: number,
  text: string,
  characters: Record<string, Character>,
): Promise<Chapter> {
  const res = await fetch("/api/import/process-chapter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chapterTitle, chapterId, text, characters }),
  });
  if (!res.ok) throw new Error("Failed to process chapter from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to process chapter");
  }

  const rawChapter: Chapter = {
    id: chapterId,
    title: chapterTitle,
    scenes: (data.sceneData.scenes || []).map((s: any, idx: number) => ({
      ...s,
      id: `ch${chapterId}-s${idx}`,
      background: "default",
    })),
  };

  return paginateChapters([rawChapter])[0];
}

// ============================================================================
// Full S3 Scratch + Resumable Harness + Review Gate + Cost Estimator API
// ============================================================================

export interface ImportCapabilities {
  s3Ready: boolean;
  geminiReady: boolean;
  sqlReady: boolean;
  elevenLabsReady: boolean;
}

export type DiscoverySourceArchive =
  | "standard_ebooks"
  | "gutenberg"
  | "internet_archive"
  | "wikisource"
  | "web_search";

export interface DiscoveredBookSource {
  id: string;
  title: string;
  author: string;
  source: DiscoverySourceArchive;
  sourceLabel: string;
  format: "epub" | "txt" | "html" | "wikisource";
  textUrl: string;
  qualityBadge: string;
  year?: string;
  notes?: string;
}

export interface MultiArchiveSearchResponse {
  results: DiscoveredBookSource[];
  archiveCounts: Record<DiscoverySourceArchive, number>;
}

export interface SourceCleaningOptions {
  stripFrontBackMatter: boolean;
  scrubOcrArtifacts: boolean;
  startMarker?: string;
  endMarker?: string;
}

export interface SourceCleaningReport {
  originalCharCount: number;
  cleanedCharCount: number;
  frontMatterCharsTrimmed: number;
  backMatterCharsTrimmed: number;
  ocrFixesApplied: number;
  illustrationTagsRemoved: number;
  runningHeadersRemoved: number;
  openingSnippet: string;
  closingSnippet: string;
  appliedStartMarker: string | null;
  appliedEndMarker: string | null;
}

export interface AdaptationResearchResult {
  title: string;
  author: string;
  year: string;
  culture: string;
  recommendedChapters: number;
  historicalSetting: string;
  themes: string[];
  keyCharacters: Array<{ name: string; role: string }>;
  chapterOutline: Array<{ title: string; focus: string }>;
  synopsisBrief: string;
  goodreadsRating: number | null;
  goodreadsUrl: string;
  originalPageLength?: number | null;
  targetAdaptationPages?: number;
  targetAdaptationWords?: number;
  suggestedGreatestBooksScore: number | null;
  suggestedGreatestAuthorScore: number | null;
  groundingSources: Array<{ title: string; url: string }>;
  wikipediaUrl: string | null;
}

export interface ReimportPreservationOptions {
  preserveCover: boolean;
  preserveThematicBackgrounds: boolean;
  preserveSpritesAndCharacterIds: boolean;
  preserveVoices: boolean;
  preserveMetadata: boolean;
  cleanStaleAudio: boolean;
  cleanStaleSceneBackgrounds: boolean;
  useAdaptiveSourceParser: boolean;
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
};

export interface SourceParseReport {
  method: "epub_semantic" | "heuristic" | "adaptive_llm";
  roundsUsed: number;
  maxRounds: number;
  passed: boolean;
  score: number;
  errors: string[];
  warnings: string[];
}

export interface ReimportSnapshotSummary {
  capturedAt: string;
  novelId: string;
  existsInCatalog: boolean;
  characterCount: number;
  metadataAudit: {
    invalidGenres: string[];
    hasStylePrompt: boolean;
    hasHideChapterNumbering: boolean;
    hasShortOverview: boolean;
    hasWikidataId?: boolean;
    hasOpenLibraryWorkId?: boolean;
    hasWikipediaUrl?: boolean;
    hasTranslatedBy?: boolean;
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
    bespokeThemeKeys: string[];
    coverFallbackThemeKeys: string[];
    s3FallbackPlateCount: number;
  };
  characterAudit: {
    totalCharacters: number;
    principalCharacterIds?: string[];
    validVoiceCharacterIds: string[];
    invalidOrMissingVoiceIds: string[];
    sparseProfileIds: string[];
    spriteCharacterIds: string[];
    principalSpriteCharacterIds?: string[];
    orphanSpriteIds: string[];
  };
  staleAssets: {
    sceneBackgroundCount: number;
    audioCount: number;
    assignmentFiles: string[];
  };
}

export interface AnalyzeBookRequest {
  sourceUrl?: string;
  rawText?: string;
  epubBase64?: string;
  fileName?: string;
  titleHint?: string;
  authorHint?: string;
  yearHint?: string;
  adaptationMode?: boolean;
  adaptationSynopsis?: string;
  adaptationChapters?: number;
  originalPageLength?: number | null;
  cleaningOptions?: Partial<SourceCleaningOptions>;
  recleanToken?: string;
  useAdaptiveSourceParser?: boolean;
  reimportReason?: string | null;
  reimportOptions?: Partial<ReimportPreservationOptions>;
  options?: Partial<ImportPipelineOptions>;
}

export interface AnalyzeBookResponse {
  analysisToken: string;
  metrics: AnalyzedBookMetrics;
  estimate: ImportCostEstimate;
  cleaningReport: SourceCleaningReport | null;
  cleaningOptions: SourceCleaningOptions | null;
  sourceParseReport: SourceParseReport | null;
  capabilities: ImportCapabilities;
  limits?: {
    maxSourceParseRetries: number;
    maxChapterValidationRetries: number;
  };
}

export type ImportErrorParamValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[];

export type ImportErrorParams = Record<string, ImportErrorParamValue>;

export interface ValidationIssue {
  severity: "error" | "warning";
  chapterId?: number;
  sceneId?: string;
  code: string;
  message: string;
  params?: ImportErrorParams;
}

export interface ImportValidationReport {
  passed: boolean;
  checkedAt: string;
  totalErrors: number;
  totalWarnings: number;
  failingChapterIds: number[];
  repairedChapterIds: number[];
  repairRoundsUsed: number;
  issues: ValidationIssue[];
}

export type ImportErrorKind =
  | "validation"
  | "stage_error"
  | "source_parse"
  | "publish_warning";

export type ImportErrorQueueStatus = "open" | "resolved" | "dismissed";

export interface ImportErrorQueueEntry {
  id: string;
  jobId: string;
  novelId: string;
  title: string;
  author: string;
  isReimport?: boolean;
  kind: ImportErrorKind;
  stage: string;
  severity: "error" | "warning";
  code: string;
  message: string;
  params: ImportErrorParams;
  stepInput?: Record<string, unknown>;
  status: ImportErrorQueueStatus;
  repairRound?: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export interface ImportStageRecord {
  stage: string;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  startedAt: string | null;
  updatedAt: string;
  completedAt: string | null;
  attempts: number;
  errorCount: number;
  lastError: string | null;
}

export interface ImportJobStatusRecord {
  version: 1;
  jobId: string;
  novelId: string;
  isReimport?: boolean;
  title: string;
  author: string;
  sourceUrl?: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "cancelled";
  stage: string;
  lastResumableStage: string;
  stageLabel: string;
  progressPercent: number;
  resumeCount: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  lastCheckpointAt: string;
  hasScratchCheckpoint: boolean;
  totalChapters: number;
  completedChapterIndices: number[];
  abridgedCompletedIndices: number[];
  options: ImportPipelineOptions;
  actualCostUsd: number;
  stageHistory: Record<string, ImportStageRecord>;
  validationReport: ImportValidationReport | null;
  sourceParseReport?: SourceParseReport | null;
  error: string | null;
  errors: ImportErrorQueueEntry[];
  logs: string[];
}

export interface ImportErrorQueueResponse {
  s3Key: string;
  updatedAt: string;
  counts: {
    total: number;
    open: number;
    openErrors: number;
    validationOpen: number;
    stageOpen: number;
    resolved: number;
    dismissed: number;
  };
  entries: ImportErrorQueueEntry[];
}

export interface CoverCriticResult {
  passed: boolean;
  hasWhiteBorder: boolean;
  hasGarbledText: boolean;
  hasWatermark: boolean;
  actionTaken: "approved" | "shaved_border" | "regenerated" | "skipped";
  feedback: string;
}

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

export interface ClientImportJobSnapshot {
  jobId: string;
  novelId: string;
  isReimport?: boolean;
  title: string;
  author: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "cancelled";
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

export async function searchMultiArchiveBookSources(
  query: string,
  includeWebSearch = false,
): Promise<MultiArchiveSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      results: [],
      archiveCounts: {
        standard_ebooks: 0,
        gutenberg: 0,
        internet_archive: 0,
        wikisource: 0,
        web_search: 0,
      },
    };
  }
  const params = new URLSearchParams({ q: trimmed });
  if (includeWebSearch) params.set("web", "1");
  const res = await fetch(`/api/import/search-sources?${params.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to search public-domain archives");
  }
  return {
    results: Array.isArray(data.results) ? data.results : [],
    archiveCounts: data.archiveCounts || {
      standard_ebooks: 0,
      gutenberg: 0,
      internet_archive: 0,
      wikisource: 0,
      web_search: 0,
    },
  };
}

export async function researchBookAdaptation(payload: {
  title: string;
  author: string;
  year?: string;
  desiredChapters?: number;
  originalPageLength?: number | null;
}): Promise<AdaptationResearchResult> {
  const res = await fetch("/api/import/research-adaptation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.research) {
    throw new Error(data?.error || "Failed to research adaptation material");
  }
  return data.research as AdaptationResearchResult;
}

export async function analyzeBookForImport(
  payload: AnalyzeBookRequest,
): Promise<AnalyzeBookResponse> {
  const res = await fetch("/api/import/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to analyze book source");
  }
  return {
    analysisToken: data.analysisToken,
    metrics: data.metrics,
    estimate: data.estimate,
    cleaningReport: data.cleaningReport || null,
    cleaningOptions: data.cleaningOptions || null,
    sourceParseReport: data.sourceParseReport || null,
    capabilities: data.capabilities,
    limits: data.limits || undefined,
  };
}

export async function fetchReimportSnapshot(novelId: string): Promise<{
  snapshot: ReimportSnapshotSummary;
  limits: {
    maxSourceParseRetries: number;
    maxChapterValidationRetries: number;
  };
}> {
  const res = await fetch(`/api/import/reimport-snapshot/${encodeURIComponent(novelId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.snapshot) {
    throw new Error(data?.error || "Failed to inspect existing S3 assets for reimport");
  }
  return {
    snapshot: data.snapshot as ReimportSnapshotSummary,
    limits: data.limits || {
      maxSourceParseRetries: 2,
      maxChapterValidationRetries: 2,
    },
  };
}

export async function startBookImportJob(payload: {
  analysisToken: string;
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
  options: ImportPipelineOptions;
}): Promise<ClientImportJobSnapshot> {
  const res = await fetch("/api/import/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to create import workspace");
  }
  return data.job as ClientImportJobSnapshot;
}

export interface ImportStepRetryInfo {
  attempt: number;
  maxRetries: number;
  delayMs: number;
  reason: string;
}

export interface ImportStepRetryOptions {
  maxRetries?: number;
  shouldAbort?: () => boolean;
  onRetry?: (info: ImportStepRetryInfo) => void;
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524]);
const RETRYABLE_ERROR_MESSAGE_RE =
  /failed to fetch|networkerror|load failed|network request failed|econnreset|etimedout|socket hang up|temporarily unavailable|timed?\s*out|rate limit|too many requests|overloaded|bad gateway|gateway timeout|service unavailable|connection terminated/i;

function isRetryableTransientError(status: number | null, message: string): boolean {
  if (status !== null) {
    if (RETRYABLE_HTTP_STATUSES.has(status)) return true;
    // Never retry deterministic 4xx client/auth/validation errors
    if (status >= 400 && status < 500) return false;
  }
  return RETRYABLE_ERROR_MESSAGE_RE.test(message);
}

async function sleepWithAbortCheck(
  delayMs: number,
  shouldAbort?: () => boolean,
): Promise<boolean> {
  const stepMs = 150;
  let elapsed = 0;
  while (elapsed < delayMs) {
    if (shouldAbort?.()) return false;
    const wait = Math.min(stepMs, delayMs - elapsed);
    await new Promise((resolve) => setTimeout(resolve, wait));
    elapsed += wait;
  }
  return !shouldAbort?.();
}

async function postImportActionWithRetry<T>(
  url: string,
  fallbackError: string,
  options?: ImportStepRetryOptions & { defaultMaxRetries?: number },
): Promise<T> {
  const maxRetries = options?.maxRetries ?? options?.defaultMaxRetries ?? 4;
  let attempt = 0;

  while (true) {
    let status: number | null = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      status = res.status;
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        return data as T;
      }
      const message =
        typeof data?.error === "string" && data.error.trim()
          ? data.error.trim()
          : `${fallbackError} (HTTP ${res.status})`;

      if (attempt < maxRetries && isRetryableTransientError(status, message) && !options?.shouldAbort?.()) {
        attempt += 1;
        const baseDelayMs = Math.min(15_000, 2000 * Math.pow(2, attempt - 1));
        const delayMs = baseDelayMs + Math.floor(Math.random() * 500);
        options?.onRetry?.({
          attempt,
          maxRetries,
          delayMs,
          reason: status ? `HTTP ${status}: ${message}` : message,
        });
        const shouldContinue = await sleepWithAbortCheck(delayMs, options?.shouldAbort);
        if (!shouldContinue) {
          throw new Error(message);
        }
        continue;
      }
      throw new Error(message);
    } catch (err: any) {
      const message = err?.message || fallbackError;
      if (
        status === null &&
        attempt < maxRetries &&
        isRetryableTransientError(null, message) &&
        !options?.shouldAbort?.()
      ) {
        attempt += 1;
        const baseDelayMs = Math.min(15_000, 2000 * Math.pow(2, attempt - 1));
        const delayMs = baseDelayMs + Math.floor(Math.random() * 500);
        options?.onRetry?.({
          attempt,
          maxRetries,
          delayMs,
          reason: message,
        });
        const shouldContinue = await sleepWithAbortCheck(delayMs, options?.shouldAbort);
        if (!shouldContinue) {
          throw err instanceof Error ? err : new Error(message);
        }
        continue;
      }
      throw err instanceof Error ? err : new Error(message);
    }
  }
}

export async function stepBookImportJob(
  jobId: string,
  retryOptions?: ImportStepRetryOptions,
): Promise<{ job: ClientImportJobSnapshot; hasMoreSteps: boolean }> {
  const data = await postImportActionWithRetry<{
    success: boolean;
    job: ClientImportJobSnapshot;
    hasMoreSteps?: boolean;
  }>(
    `/api/import/jobs/${encodeURIComponent(jobId)}/step`,
    "Import step failed",
    { ...retryOptions, defaultMaxRetries: 4 },
  );
  return {
    job: data.job as ClientImportJobSnapshot,
    hasMoreSteps: Boolean(data.hasMoreSteps),
  };
}

export async function listBookImportJobs(): Promise<ClientImportJobSnapshot[]> {
  const res = await fetch("/api/import/jobs");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) return [];
  return Array.isArray(data.jobs) ? data.jobs : [];
}

export async function getBookImportJob(
  jobId: string,
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to fetch import job status");
  }
  return data.job as ClientImportJobSnapshot;
}

export async function cancelBookImportJob(
  jobId: string,
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to pause import job");
  }
  return data.job as ClientImportJobSnapshot;
}

export async function discardBookImportJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to discard scratch workspace");
  }
}

export async function fetchImportCoverPreviewBlobUrl(jobId: string): Promise<string | null> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/cover-preview`);
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function regenerateImportCover(
  jobId: string,
  customPromptNote?: string,
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/regenerate-cover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customPromptNote: customPromptNote || "" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to regenerate cover");
  }
  return data.job as ClientImportJobSnapshot;
}

export async function fetchImportSpritePreviewBlobUrl(
  jobId: string,
  charId: string,
): Promise<string | null> {
  const res = await fetch(
    `/api/import/jobs/${encodeURIComponent(jobId)}/sprite-preview/${encodeURIComponent(charId)}`,
  );
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function regenerateImportSprite(
  jobId: string,
  charId: string,
  customPromptNote?: string,
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(
    `/api/import/jobs/${encodeURIComponent(jobId)}/regenerate-sprite/${encodeURIComponent(charId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customPromptNote: customPromptNote || "" }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to regenerate character sprite");
  }
  return data.job as ClientImportJobSnapshot;
}

export async function updateImportReview(
  jobId: string,
  edits: {
    title?: string;
    author?: string;
    translatedBy?: string | null;
    year?: string;
    description?: string;
    shortOverview?: string;
    greatestBooksScore?: number | null;
    greatestAuthorScore?: number | null;
    goodreadsRating?: number | null;
    goodreadsUrl?: string;
    originalPageLength?: number | null;
    wikidataId?: string | null;
    openLibraryWorkId?: string | null;
    wikipediaUrl?: string | null;
    voiceOverrides?: Array<{
      characterId: string;
      voiceId: string;
      voiceName: string;
    }>;
  },
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/update-review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(edits),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to save review edits");
  }
  return data.job as ClientImportJobSnapshot;
}

export async function publishBookImportJob(
  jobId: string,
  retryOptions?: ImportStepRetryOptions,
): Promise<ClientImportJobSnapshot> {
  const data = await postImportActionWithRetry<{
    success: boolean;
    job: ClientImportJobSnapshot;
  }>(
    `/api/import/jobs/${encodeURIComponent(jobId)}/publish`,
    "Failed to publish book",
    { ...retryOptions, defaultMaxRetries: 3 },
  );
  return data.job as ClientImportJobSnapshot;
}

export interface ReimportQueueEntryDto {
  novelId: string;
  severity: "critical" | "high" | "standard";
  category: string;
  reason: string;
  recommendedBookMode?: ImportPipelineOptions["bookMode"];
  isCustom: boolean;
  reimportedAt: string | null;
}

export interface ReimportQueueFetchResult {
  items: ReimportQueueEntryDto[];
  completedIds: Record<string, string>;
}

export async function fetchReimportQueueState(
  forceRefresh = false,
): Promise<ReimportQueueFetchResult> {
  const res = await fetch(
    forceRefresh ? "/api/import-queue/reimport?refresh=1" : "/api/import-queue/reimport",
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !Array.isArray(data.items)) {
    return { items: [], completedIds: {} };
  }
  const completedIds: Record<string, string> = {};
  if (data.completedIds && typeof data.completedIds === "object" && !Array.isArray(data.completedIds)) {
    for (const [k, v] of Object.entries(data.completedIds)) {
      if (typeof k === "string" && typeof v === "string" && v.trim()) {
        completedIds[k] = v;
      }
    }
  }
  return {
    items: data.items as ReimportQueueEntryDto[],
    completedIds,
  };
}

export async function fetchReimportQueue(
  forceRefresh = false,
): Promise<ReimportQueueEntryDto[]> {
  const { items } = await fetchReimportQueueState(forceRefresh);
  return items;
}

export async function addBookToReimportQueue(payload: {
  novelId: string;
  severity?: "critical" | "high" | "standard";
  reason?: string;
  recommendedBookMode?: ImportPipelineOptions["bookMode"];
}): Promise<void> {
  const res = await fetch("/api/import-queue/reimport", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to add book to reimport queue");
  }
}

export async function removeBookFromReimportQueue(novelId: string): Promise<void> {
  const res = await fetch(`/api/import-queue/reimport/${encodeURIComponent(novelId)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to remove book from reimport queue");
  }
}

export async function fetchArchivedBookIds(
  forceRefresh = false,
): Promise<string[]> {
  const res = await fetch(
    forceRefresh ? "/api/catalog/archived?refresh=1" : "/api/catalog/archived",
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !Array.isArray(data.archivedIds)) {
    return [];
  }
  return data.archivedIds.filter((id: unknown): id is string => typeof id === "string");
}

export async function archiveLibraryBook(novelId: string): Promise<string[]> {
  const res = await fetch("/api/catalog/archived", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ novelId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to archive book");
  }
  return Array.isArray(data.archivedIds) ? data.archivedIds : [];
}

export async function unarchiveLibraryBook(novelId: string): Promise<string[]> {
  const res = await fetch(`/api/catalog/archived/${encodeURIComponent(novelId)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to restore archived book");
  }
  return Array.isArray(data.archivedIds) ? data.archivedIds : [];
}

export async function fetchImportErrorQueue(params?: {
  status?: "open" | "resolved" | "dismissed" | "all";
  kind?: ImportErrorKind | "all";
  jobId?: string;
  novelId?: string;
  limit?: number;
  refresh?: boolean;
}): Promise<ImportErrorQueueResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.kind) qs.set("kind", params.kind);
  if (params?.jobId) qs.set("jobId", params.jobId);
  if (params?.novelId) qs.set("novelId", params.novelId);
  if (typeof params?.limit === "number") qs.set("limit", String(params.limit));
  if (params?.refresh) qs.set("refresh", "1");
  const queryStr = qs.toString();
  const res = await fetch(`/api/import/error-queue${queryStr ? `?${queryStr}` : ""}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to load import error queue");
  }
  return {
    s3Key: String(data.s3Key || "metadata/import_error_queue.json"),
    updatedAt: String(data.updatedAt || ""),
    counts: data.counts || {
      total: 0,
      open: 0,
      openErrors: 0,
      validationOpen: 0,
      stageOpen: 0,
      resolved: 0,
      dismissed: 0,
    },
    entries: Array.isArray(data.entries) ? (data.entries as ImportErrorQueueEntry[]) : [],
  };
}

export async function updateImportErrorQueueStatus(
  errorId: string,
  status: ImportErrorQueueStatus,
): Promise<ImportErrorQueueEntry> {
  const res = await fetch(`/api/import/error-queue/${encodeURIComponent(errorId)}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.entry) {
    throw new Error(data?.error || "Failed to update error queue entry");
  }
  return data.entry as ImportErrorQueueEntry;
}

export async function clearImportErrorQueue(
  scope: "resolved" | "dismissed" | "all" | "job",
  jobId?: string,
): Promise<{ removedCount: number; remainingCount: number }> {
  const res = await fetch("/api/import/error-queue/clear", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope, ...(jobId ? { jobId } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to clear import error queue");
  }
  return {
    removedCount: Number(data.removedCount || 0),
    remainingCount: Number(data.remainingCount || 0),
  };
}

export async function fetchImportJobStatusRecord(
  jobId: string,
): Promise<{ s3Key: string; record: ImportJobStatusRecord }> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/status-record`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.record) {
    throw new Error(data?.error || "Failed to fetch S3 status record");
  }
  return {
    s3Key: String(data.s3Key || ""),
    record: data.record as ImportJobStatusRecord,
  };
}

export async function getBookImportJobWithMeta(
  jobId: string,
): Promise<{ job: ClientImportJobSnapshot; backgroundRunning: boolean }> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.job) {
    throw new Error(data?.error || "Failed to fetch import job status");
  }
  return {
    job: data.job as ClientImportJobSnapshot,
    backgroundRunning: Boolean(data.backgroundRunning),
  };
}

export async function runBookImportJobInBackground(
  jobId: string,
  options?: { autoPublish?: boolean },
): Promise<{ job: ClientImportJobSnapshot; backgroundRunning: boolean }> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/run-background`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.job) {
    throw new Error(data?.error || "Failed to start server background runner for job");
  }
  return {
    job: data.job as ClientImportJobSnapshot,
    backgroundRunning: Boolean(data.backgroundRunning),
  };
}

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

export interface HeadlessBatchSettingsDto {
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

export interface HeadlessBatchItemStateDto {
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

export interface HeadlessWorkerStateDto {
  version: 1;
  batchId: string | null;
  mode: BatchImportMode;
  status: HeadlessWorkerStatus;
  startedAt: number | null;
  updatedAt: number;
  finishedAt: number | null;
  startedByUid?: string;
  activeItemId: string | null;
  activeItemIds?: string[];
  skipRequestedItemId: string | null;
  skipRequestedItemIds?: string[];
  notice: string | null;
  settings: HeadlessBatchSettingsDto;
  items: HeadlessBatchItemStateDto[];
}

export interface HeadlessWorkerStatusResponseDto {
  state: HeadlessWorkerStateDto;
  activeLoopRunning: boolean;
  activeSingleJobIds: string[];
}

export async function fetchHeadlessImportStatus(): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/status");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to fetch headless worker status");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function startHeadlessImportBatch(payload: {
  mode: BatchImportMode;
  items: BatchQueueItem[];
  settings: Partial<HeadlessBatchSettingsDto>;
  append?: boolean;
}): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to start headless server batch");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function pauseHeadlessImportBatch(): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/pause", {
    method: "POST",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to pause headless batch");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function resumeHeadlessImportBatch(
  settings?: Partial<HeadlessBatchSettingsDto>,
): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/resume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings ? { settings } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to resume headless batch");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function updateHeadlessImportSettings(
  settings: Partial<HeadlessBatchSettingsDto>,
): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to update headless batch settings");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function skipHeadlessImportItem(
  itemId?: string,
): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/skip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(itemId ? { itemId } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to skip item");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function retryFailedHeadlessImportItems(
  itemId?: string,
): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/retry-failed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(itemId ? { itemId } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to retry failed items");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function publishHeadlessReviewItem(
  itemId: string,
): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/publish-item", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to publish reviewed book");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export async function markHeadlessItemFirestoreSynced(jobId: string): Promise<void> {
  await fetch("/api/import/headless/mark-synced", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId }),
  }).catch(() => {});
}

export async function clearHeadlessImportBatch(): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/clear", {
    method: "POST",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to clear headless batch");
  }
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export type UnifiedImportJobStatus =
  | "running"
  | "queued"
  | "paused"
  | "awaiting_review"
  | "completed"
  | "failed"
  | "cancelled"
  | "skipped";

export interface UnifiedImportJobDto {
  id: string;
  jobId?: string;
  novelId?: string;
  title: string;
  author: string;
  origin: "batch" | "individual";
  mode: BatchImportMode;
  batchId?: string;
  batchItemId?: string;
  status: UnifiedImportJobStatus;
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

export interface HeadlessBatchHistoryItemSummaryDto {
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

export interface HeadlessBatchHistoryEntryDto {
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
  items: HeadlessBatchHistoryItemSummaryDto[];
}

export interface UnifiedImportOverviewSummaryDto {
  total: number;
  running: number;
  paused: number;
  awaitingReview: number;
  completed: number;
  failed: number;
  cancelledOrSkipped: number;
  batchJobs: number;
  individualJobs: number;
  totalCostUsd: number;
}

export interface UnifiedImportOverviewResponseDto {
  generatedAt: number;
  headlessBatch: HeadlessWorkerStatusResponseDto;
  batchHistory: HeadlessBatchHistoryEntryDto[];
  jobs: UnifiedImportJobDto[];
  summary: UnifiedImportOverviewSummaryDto;
}

export async function fetchUnifiedImportOverview(
  forceRefresh = false,
): Promise<UnifiedImportOverviewResponseDto> {
  const url = forceRefresh ? "/api/import/overview?refresh=1" : "/api/import/overview";
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.headlessBatch) {
    throw new Error(data?.error || "Failed to load unified import status overview");
  }
  return {
    generatedAt: Number(data.generatedAt || Date.now()),
    headlessBatch: data.headlessBatch as HeadlessWorkerStatusResponseDto,
    batchHistory: Array.isArray(data.batchHistory)
      ? (data.batchHistory as HeadlessBatchHistoryEntryDto[])
      : [],
    jobs: Array.isArray(data.jobs) ? (data.jobs as UnifiedImportJobDto[]) : [],
    summary: data.summary as UnifiedImportOverviewSummaryDto,
  };
}


