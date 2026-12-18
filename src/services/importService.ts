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

export interface DetectedOriginalLanguageDto {
  isOriginallyEnglish: boolean;
  languageCode: string;
  languageName: string;
  originalTitle: string;
  nativeAuthorName: string;
  searchQueries: string[];
  confidence: "high" | "medium" | "low";
}

export interface OriginalLanguageSourceCandidateDto {
  id: string;
  title: string;
  author: string;
  languageCode: string;
  languageName: string;
  sourceLabel: string;
  authorityTier: "authoritative" | "scholarly" | "archive";
  format: "wikisource" | "sefaria" | "txt" | "epub" | "html";
  textUrl: string;
  qualityBadge: string;
  notes?: string;
}

export interface OriginalLanguageSearchResponse {
  detected: DetectedOriginalLanguageDto;
  candidates: OriginalLanguageSourceCandidateDto[];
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
    hasOriginalLanguageText?: boolean;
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
    bespokeThemeKeys: string[];
    coverFallbackThemeKeys: string[];
    s3FallbackPlateCount: number;
  };
  characterAudit: {
    totalCharacters: number;
    principalCharacterIds?: string[];
    validVoiceCharacterIds: string[];
    invalidOrMissingVoiceIds: string[];
    originalLanguageVoiceCount?: number;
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
  sourceUrls?: string[];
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
  originalLanguageVoiceId?: string;
  originalLanguageVoiceName?: string;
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
  originalLanguage?: string;
  originalLanguageCode?: string;
  originalLanguageSourceUrl?: string;
  originalLanguageSourceLabel?: string;
  originalLanguageStatus?: "pending" | "imported" | "skipped_english" | "skipped_by_admin" | "source_not_found" | "failed";
  originalLanguageAlignedLines?: number;
  originalLanguageTotalLines?: number;
  originalLanguageNotes?: string;
  hasCoverDraft: boolean;
  coverRevision: number;
  coverCritic: CoverCriticResult | null;
  spriteRevision?: number;
  spritesGeneratedCount?: number;
  spritesPreservedCount?: number;
  voiceAuditSummary: string | null;
  originalLanguageVoicesAssigned?: number;
  originalLanguageVoiceAuditSummary?: string | null;
  validationReport: ImportValidationReport | null;
  characters: ImportReviewCharacterSummary[];
  chapterTitles: string[];
}

export interface ClientImportJobSnapshot {
  jobId: string;
  novelId: string;
  queueItemId?: string;
  isReimport?: boolean;
  nativeLanguageOnly?: boolean;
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
  originalLanguageCompletedChapters?: number;
  originalLanguage?: string;
  originalLanguageCode?: string;
  originalLanguageSourceUrl?: string;
  originalLanguageSourceLabel?: string;
  originalLanguageStatus?: "pending" | "imported" | "skipped_english" | "skipped_by_admin" | "source_not_found" | "failed";
  originalLanguageAlignedLines?: number;
  originalLanguageTotalLines?: number;
  originalLanguageVoicesAssigned?: number;
  originalLanguageVoiceAuditSummary?: string | null;
  totalChapters: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  hasScratchCheckpoint: boolean;
  unresumable?: boolean;
  archived?: boolean;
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
    originalLanguageVoicesAssigned?: number;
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

export async function searchOriginalLanguageSources(params: {
  title: string;
  author?: string;
  year?: string;
  translatedBy?: string;
  languageCode?: string;
  languageName?: string;
  includeWebSearch?: boolean;
}): Promise<OriginalLanguageSearchResponse> {
  const queryParams = new URLSearchParams({ title: params.title.trim() });
  if (params.author?.trim()) queryParams.set("author", params.author.trim());
  if (params.year?.trim()) queryParams.set("year", params.year.trim());
  if (params.translatedBy?.trim()) queryParams.set("translatedBy", params.translatedBy.trim());
  if (params.languageCode?.trim()) queryParams.set("languageCode", params.languageCode.trim());
  if (params.languageName?.trim()) queryParams.set("languageName", params.languageName.trim());
  if (params.includeWebSearch === false) queryParams.set("web", "0");

  const res = await fetch(`/api/import/search-original-sources?${queryParams.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to search authoritative original-language sources");
  }
  return {
    detected: data.detected,
    candidates: Array.isArray(data.candidates) ? data.candidates : [],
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

export async function skipOriginalLanguageImportJob(jobId: string): Promise<{
  job: ClientImportJobSnapshot;
  advancedStage: boolean;
  deferredUntilStepFinishes: boolean;
}> {
  const res = await fetch(
    `/api/import/jobs/${encodeURIComponent(jobId)}/skip-original-language`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to skip native-language alignment");
  }
  return {
    job: data.job as ClientImportJobSnapshot,
    advancedStage: Boolean(data.advancedStage),
    deferredUntilStepFinishes: Boolean(data.deferredUntilStepFinishes),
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
  queueItemId?: string;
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
const CREDIT_OR_QUOTA_ERROR_RE =
  /resource_exhausted|quota[_\s-]*exceeded|exceeded\s+(?:your\s+)?(?:current\s+)?quota|insufficient[_\s-]*quota|out\s+of\s+quota|daily\s+quota|monthly\s+quota|free[\s-]*tier\s+quota|api\s+quota|token\s+quota|character\s+quota|quota\s+limit|character[_\s-]*limit[_\s-]*exceeded|out\s+of\s+credits?|insufficient[_\s-]*credits?|no\s+credits?\s+(?:left|remaining)|credits?\s+(?:are\s+)?(?:exhausted|depleted)|credit\s+balance|not\s+enough\s+credits?|low\s+credits?|prepayment|insufficient\s+(?:funds|balance)|payment\s+required|billing\s+(?:not\s+enabled|disabled|limit|issue|required|account|hard\s+limit)|check\s+your\s+(?:plan\s+and\s+)?billing|spending\s+(?:limit|cap)|spend\s+cap|budget\s+exceeded|usage\s+limit\s+exceeded|import\s+auto-paused|\b402\b/i;

function isRetryableTransientError(status: number | null, message: string): boolean {
  if (status === 402 || CREDIT_OR_QUOTA_ERROR_RE.test(message)) {
    return false;
  }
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
  opts?: { unresumable?: boolean; reason?: string },
): Promise<ClientImportJobSnapshot> {
  const hasBody = Boolean(opts && (opts.unresumable !== undefined || opts.reason));
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST",
    ...(hasBody
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(opts?.unresumable !== undefined ? { unresumable: opts.unresumable } : {}),
            ...(opts?.reason ? { reason: opts.reason } : {}),
          }),
        }
      : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(
      data?.error ||
        (opts?.unresumable
          ? "Failed to stop and archive import job"
          : "Failed to pause import job"),
    );
  }
  return data.job as ClientImportJobSnapshot;
}

export async function stopAndArchiveBookImportJob(
  jobId: string,
  reason?: string,
): Promise<{ job: ClientImportJobSnapshot; archived: boolean; unresumable: boolean }> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/stop-unresumable`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(reason ? { reason } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to stop and archive import job");
  }
  return {
    job: data.job as ClientImportJobSnapshot,
    archived: Boolean(data.archived),
    unresumable: Boolean(data.unresumable),
  };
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
      originalLanguageVoiceId?: string;
      originalLanguageVoiceName?: string;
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

export type HeadlessErrorCategory = "source_not_found" | "in_process_error";

export function classifyClientImportErrorCategory(
  error?: string | null,
  stage?: string | null,
): HeadlessErrorCategory {
  const msg = String(error || "").trim();
  const st = String(stage || "").trim().toLowerCase();
  if (
    /no downloadable public-domain source|no usable public-domain|no matching public-domain|no downloadable source|source (?:could )?not (?:be )?found|could not find .*source|cannot find .*source|failed to discover .*source|source_not_found|no archive match|no readable text found at source/i.test(
      msg,
    )
  ) {
    return "source_not_found";
  }
  if (st === "resolving" && /not found|no match|no results|0 results|no source/i.test(msg)) {
    return "source_not_found";
  }
  return "in_process_error";
}

export interface ReimportQueueEntryDto {
  novelId: string;
  severity: "critical" | "high" | "standard";
  category: string;
  reason: string;
  recommendedBookMode?: ImportPipelineOptions["bookMode"];
  isCustom: boolean;
  reimportedAt: string | null;
  title?: string;
  author?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  errorCategory?: HeadlessErrorCategory;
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

export async function removeBooksFromReimportQueue(
  novelIds: string[],
): Promise<{ removedCount: number }> {
  const res = await fetch("/api/import-queue/reimport/batch-remove", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ novelIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to batch remove books from reimport queue");
  }
  return {
    removedCount: typeof data.removedCount === "number" ? data.removedCount : novelIds.length,
  };
}

export interface ImportedBookArchiveTargetDto {
  novelId?: string;
  queueItemId?: string;
  title: string;
  author: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
}

export interface ArchiveAssociatedRecordsResult {
  archivedQueueItems: number;
  promotedQueueItems: number;
  archivedInProcessEntries: number;
  archivedReimportEntries: number;
  archivedJobs: number;
  skippedRunningJobs: number;
  totalArchived: number;
}

export async function archiveImportedBookAssociatedRecords(
  books: ImportedBookArchiveTargetDto[],
): Promise<ArchiveAssociatedRecordsResult> {
  const res = await fetch("/api/import/imported/archive-associated", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ books }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(
      data?.error || "Failed to archive associated queue and job records",
    );
  }
  return {
    archivedQueueItems: Number(data.archivedQueueItems) || 0,
    promotedQueueItems: Number(data.promotedQueueItems) || 0,
    archivedInProcessEntries: Number(data.archivedInProcessEntries) || 0,
    archivedReimportEntries: Number(data.archivedReimportEntries) || 0,
    archivedJobs: Number(data.archivedJobs) || 0,
    skippedRunningJobs: Number(data.skippedRunningJobs) || 0,
    totalArchived: Number(data.totalArchived) || 0,
  };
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
  importOriginalLanguageText?: boolean;
  castOriginalLanguageVoices?: boolean;
  generateCover: boolean;
  runCoverCritic: boolean;
  generateSprites: boolean;
  autoAssignVoices: boolean;
  runValidationHarness: boolean;
  indexForSearch: boolean;
  generateEmbeddings: boolean;
  includeWebSearch: boolean;
  fallbackToAdaptationIfMissing: boolean;
  parallelChapters?: boolean;
  chapterConcurrency?: number;
  maxInstances?: number | null;
  reimportOptions: ReimportPreservationOptions;
}

export interface HeadlessBatchItemStateDto {
  item: BatchQueueItem;
  status: HeadlessBatchItemStatus;
  statusMessage: string;
  resolvedSourceLabel?: string;
  resolvedBookMode?: ImportBookMode;
  jobId?: string;
  queueItemId?: string;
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

export interface DistributedWorkerInstanceDto {
  instanceId: string;
  hostname: string;
  activeSlots: number;
  maxSlots: number;
  activeBatchId: string | null;
  status: "ready" | "busy" | "draining";
  startedAt: number;
  lastHeartbeatAt: number;
}

export interface HeadlessWarmupResponseDto {
  instanceId: string;
  ready: boolean;
  distributedMode: boolean;
  checks: {
    neonReady: boolean;
    s3Ready: boolean;
    geminiReady: boolean;
  };
  activeSlots: number;
  maxSlots: number;
  activeBatchId: string | null;
  liveWorkers: DistributedWorkerInstanceDto[];
  liveWorkerCount: number;
  checkedAt: number;
}

export interface HeadlessWarmupClusterSummaryDto {
  ready: boolean;
  distributedMode: boolean;
  checks: {
    neonReady: boolean;
    s3Ready: boolean;
    geminiReady: boolean;
  };
  liveWorkers: DistributedWorkerInstanceDto[];
  liveWorkerCount: number;
  probedInstances: string[];
  checkedAt: number;
}

export interface HeadlessWorkerStatusResponseDto {
  state: HeadlessWorkerStateDto;
  activeLoopRunning: boolean;
  activeSingleJobIds: string[];
  distributedMode?: boolean;
  instanceId?: string;
  liveWorkers?: DistributedWorkerInstanceDto[];
  liveWorkerCount?: number;
  activeWorkerCount?: number;
}

export interface WorkerInstanceUtilizationSummary {
  totalInstances: number;
  activeInstances: number;
  idleInstances: number;
  totalActiveSlots: number;
  totalCapacitySlots: number;
  distributedMode: boolean;
  servingInstanceId: string | null;
  workers: DistributedWorkerInstanceDto[];
}

export function formatShortInstanceId(instanceId?: string | null): string {
  const raw = String(instanceId || "").trim();
  if (!raw) return "instance";
  if (raw.length <= 14) return raw;
  const parts = raw.split(/[-_]+/).filter(Boolean);
  if (parts.length >= 2) {
    const tail = parts[parts.length - 1];
    if (tail.length >= 4 && tail.length <= 10) {
      return `…${tail}`;
    }
  }
  return `…${raw.slice(-8)}`;
}

export function summarizeWorkerInstanceUtilization(
  status?: HeadlessWorkerStatusResponseDto | null,
): WorkerInstanceUtilizationSummary {
  const rawWorkers = Array.isArray(status?.liveWorkers) ? status!.liveWorkers : [];
  const workers = [...rawWorkers].sort(
    (a, b) =>
      b.activeSlots - a.activeSlots ||
      b.lastHeartbeatAt - a.lastHeartbeatAt ||
      a.instanceId.localeCompare(b.instanceId),
  );
  const totalInstances =
    typeof status?.liveWorkerCount === "number" && Number.isFinite(status.liveWorkerCount)
      ? Math.max(status.liveWorkerCount, workers.length)
      : workers.length > 0
        ? workers.length
        : status?.instanceId
          ? 1
          : 0;
  const computedActive = workers.filter(
    (w) => (w.activeSlots || 0) > 0 || w.status === "busy",
  ).length;
  const activeInstances =
    typeof status?.activeWorkerCount === "number" && Number.isFinite(status.activeWorkerCount)
      ? Math.max(0, Math.min(totalInstances || status.activeWorkerCount, status.activeWorkerCount))
      : computedActive;
  const totalActiveSlots = workers.reduce((sum, w) => sum + Math.max(0, w.activeSlots || 0), 0);
  const totalCapacitySlots = workers.reduce((sum, w) => sum + Math.max(1, w.maxSlots || 1), 0);

  return {
    totalInstances,
    activeInstances,
    idleInstances: Math.max(0, totalInstances - activeInstances),
    totalActiveSlots,
    totalCapacitySlots,
    distributedMode: Boolean(status?.distributedMode),
    servingInstanceId: status?.instanceId || null,
    workers,
  };
}

function parseHeadlessStatusResponse(data: any): HeadlessWorkerStatusResponseDto {
  const liveWorkers = Array.isArray(data.liveWorkers)
    ? (data.liveWorkers as DistributedWorkerInstanceDto[])
    : undefined;
  return {
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
    ...(typeof data.distributedMode === "boolean" ? { distributedMode: data.distributedMode } : {}),
    ...(typeof data.instanceId === "string" ? { instanceId: data.instanceId } : {}),
    ...(liveWorkers
      ? {
          liveWorkers,
          liveWorkerCount:
            typeof data.liveWorkerCount === "number" ? data.liveWorkerCount : liveWorkers.length,
        }
      : typeof data.liveWorkerCount === "number"
        ? { liveWorkerCount: data.liveWorkerCount }
        : {}),
    ...(typeof data.activeWorkerCount === "number"
      ? { activeWorkerCount: data.activeWorkerCount }
      : liveWorkers
        ? {
            activeWorkerCount: liveWorkers.filter(
              (w) => (w.activeSlots || 0) > 0 || w.status === "busy",
            ).length,
          }
        : {}),
  };
}

export interface ActivateWorkerInstancesResponseDto {
  targetInstances: number;
  beforeInstances: number;
  activatedInstances: number;
  totalInstances: number;
  activeInstances: number;
  readyInstances: number;
  distributedMode: boolean;
  liveWorkers: DistributedWorkerInstanceDto[];
  status: HeadlessWorkerStatusResponseDto;
}

/**
 * Actively wakes/scales up to `targetInstances` Cloud Run worker containers by running
 * bounded hold-open warmup fan-out waves on the server so new instances register in Neon
 * and become Ready & Waiting before a batch or parallel-chapter book import begins.
 */
export async function activateHeadlessImportWorkers(
  targetInstances = 4,
): Promise<ActivateWorkerInstancesResponseDto> {
  const res = await fetch("/api/import/headless/activate-instances", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetInstances: Math.max(1, Math.min(10, Math.floor(targetInstances || 4))),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to activate worker instances");
  }
  return {
    targetInstances: Number(data.targetInstances || targetInstances),
    beforeInstances: Number(data.beforeInstances || 0),
    activatedInstances: Number(data.activatedInstances || 0),
    totalInstances: Number(data.totalInstances || 0),
    activeInstances: Number(data.activeInstances || 0),
    readyInstances: Number(data.readyInstances || 0),
    distributedMode: Boolean(data.distributedMode),
    liveWorkers: Array.isArray(data.liveWorkers) ? data.liveWorkers : [],
    status: parseHeadlessStatusResponse(data.status || data),
  };
}

/**
 * Runs a bounded fan-out pre-flight warmup check against `/api/import/headless/warmup`
 * to verify Neon, S3, and Gemini readiness and wake/discover live Cloud Run worker instances
 * before distributing a batch import.
 */
export async function warmupHeadlessImportWorkers(opts?: {
  probeCount?: number;
  timeoutMs?: number;
}): Promise<HeadlessWarmupClusterSummaryDto> {
  const probeCount = Math.max(1, Math.min(12, Math.round(opts?.probeCount ?? 6)));
  const timeoutMs = Math.max(1500, Math.min(20_000, Math.round(opts?.timeoutMs ?? 8_000)));

  const runSingleProbe = async (): Promise<HeadlessWarmupResponseDto | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch("/api/import/headless/warmup", {
        method: "POST",
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return null;
      }
      return data as HeadlessWarmupResponseDto;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const results = await Promise.all(Array.from({ length: probeCount }, () => runSingleProbe()));
  const valid = results.filter((r): r is HeadlessWarmupResponseDto => Boolean(r));
  const workerMap = new Map<string, DistributedWorkerInstanceDto>();
  const probedInstances = new Set<string>();

  for (const r of valid) {
    if (r.instanceId) probedInstances.add(r.instanceId);
    for (const w of r.liveWorkers || []) {
      if (!w?.instanceId) continue;
      const prev = workerMap.get(w.instanceId);
      if (!prev || w.lastHeartbeatAt >= prev.lastHeartbeatAt) {
        workerMap.set(w.instanceId, w);
      }
    }
  }

  const liveWorkers = Array.from(workerMap.values()).sort(
    (a, b) => b.lastHeartbeatAt - a.lastHeartbeatAt,
  );
  const neonReady = valid.some((r) => Boolean(r.checks?.neonReady));
  const s3Ready = valid.length === 0 ? true : valid.some((r) => Boolean(r.checks?.s3Ready));
  const geminiReady = valid.length === 0 ? true : valid.some((r) => Boolean(r.checks?.geminiReady));
  const ready = valid.length > 0 ? valid.some((r) => Boolean(r.ready)) : true;

  return {
    ready,
    distributedMode: neonReady,
    checks: { neonReady, s3Ready, geminiReady },
    liveWorkers,
    liveWorkerCount: liveWorkers.length,
    probedInstances: Array.from(probedInstances),
    checkedAt: Date.now(),
  };
}

export async function fetchHeadlessImportStatus(): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/status");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to fetch headless worker status");
  }
  return parseHeadlessStatusResponse(data);
}

export async function startHeadlessImportBatch(payload: {
  mode: BatchImportMode;
  items: BatchQueueItem[];
  settings: Partial<HeadlessBatchSettingsDto>;
  append?: boolean;
  skipWarmup?: boolean;
}): Promise<HeadlessWorkerStatusResponseDto> {
  if (!payload.skipWarmup) {
    const warmup = await warmupHeadlessImportWorkers({
      probeCount: payload.items.length > 1 ? Math.min(8, Math.max(5, payload.items.length)) : 1,
      timeoutMs: 8_000,
    }).catch(() => null);
    if (warmup && warmup.probedInstances.length > 0 && !warmup.ready) {
      const missing: string[] = [];
      if (!warmup.checks.s3Ready) missing.push("S3 storage");
      if (!warmup.checks.geminiReady) missing.push("Gemini API");
      if (missing.length > 0) {
        throw new Error(
          `Pre-flight warmup check failed: ${missing.join(" and ")} not ready on server.`,
        );
      }
    }
  }

  const { skipWarmup: _omitSkipWarmup, ...requestPayload } = payload;
  const res = await fetch("/api/import/headless/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestPayload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to start headless server batch");
  }
  const parsed = parseHeadlessStatusResponse(data);

  // Nudge sibling warm containers to immediately discover and join a multi-book distributed batch
  if (!payload.skipWarmup && parsed.distributedMode && payload.items.length > 1) {
    void warmupHeadlessImportWorkers({
      probeCount: Math.min(8, Math.max(5, payload.items.length)),
      timeoutMs: 5_000,
    }).catch(() => {});
  }
  return parsed;
}

export async function pauseHeadlessImportBatch(): Promise<HeadlessWorkerStatusResponseDto> {
  const res = await fetch("/api/import/headless/pause", {
    method: "POST",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to pause headless batch");
  }
  return parseHeadlessStatusResponse(data);
}

export async function resumeHeadlessImportBatch(
  settings?: Partial<HeadlessBatchSettingsDto>,
  opts?: { skipWarmup?: boolean },
): Promise<HeadlessWorkerStatusResponseDto> {
  if (!opts?.skipWarmup) {
    const warmup = await warmupHeadlessImportWorkers({
      probeCount: 6,
      timeoutMs: 8_000,
    }).catch(() => null);
    if (warmup && warmup.probedInstances.length > 0 && !warmup.ready) {
      const missing: string[] = [];
      if (!warmup.checks.s3Ready) missing.push("S3 storage");
      if (!warmup.checks.geminiReady) missing.push("Gemini API");
      if (missing.length > 0) {
        throw new Error(
          `Pre-flight warmup check failed: ${missing.join(" and ")} not ready on server.`,
        );
      }
    }
  }

  const res = await fetch("/api/import/headless/resume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings ? { settings } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to resume headless batch");
  }
  const parsed = parseHeadlessStatusResponse(data);

  if (!opts?.skipWarmup && parsed.distributedMode) {
    void warmupHeadlessImportWorkers({ probeCount: 6, timeoutMs: 5_000 }).catch(() => {});
  }
  return parsed;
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
  return parseHeadlessStatusResponse(data);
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
  return parseHeadlessStatusResponse(data);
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
  return parseHeadlessStatusResponse(data);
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
  return parseHeadlessStatusResponse(data);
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
  return parseHeadlessStatusResponse(data);
}

export interface PruneHeadlessAlreadyImportedResponseDto
  extends HeadlessWorkerStatusResponseDto {
  removedCount: number;
  remainingCount: number;
  modeChangedToImport: boolean;
  pruneLogS3Key: string | null;
  removedItems: Array<{
    itemId: string;
    jobId?: string;
    title: string;
    author: string;
    previousStatus: string;
    matchedNovelId: string;
    matchedTitle: string;
  }>;
}

export async function pruneHeadlessAlreadyImported(): Promise<PruneHeadlessAlreadyImportedResponseDto> {
  const res = await fetch("/api/import/headless/prune-imported", {
    method: "POST",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to remove already-imported books from active batch");
  }
  return {
    ...parseHeadlessStatusResponse(data),
    removedCount: typeof data.removedCount === "number" ? data.removedCount : 0,
    remainingCount: typeof data.remainingCount === "number" ? data.remainingCount : 0,
    modeChangedToImport: Boolean(data.modeChangedToImport),
    pruneLogS3Key: typeof data.pruneLogS3Key === "string" ? data.pruneLogS3Key : null,
    removedItems: Array.isArray(data.removedItems) ? data.removedItems : [],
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
  unresumable?: boolean;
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
  queueItemId?: string;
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
  cancelled?: number;
  skipped?: number;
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
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const contentType = res.headers.get("content-type") || "";
      const rawText = await res.text();

      let data: any = null;
      let parseErrorMessage: string | null = null;
      if (rawText.trim().length > 0) {
        try {
          data = JSON.parse(rawText);
        } catch (parseErr: any) {
          parseErrorMessage = parseErr?.message || "Invalid JSON";
        }
      } else {
        parseErrorMessage = "Empty response body";
      }

      if (res.ok && data?.success && data.headlessBatch) {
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

      const looksLikeHtml =
        /text\/html/i.test(contentType) || /^\s*</.test(rawText);
      const retryableStatus =
        res.status === 429 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;
      const retryableTruncatedJson = Boolean(
        parseErrorMessage && !looksLikeHtml && (res.ok || retryableStatus),
      );

      let msg: string;
      if (data && typeof data === "object" && (data.message || data.error)) {
        msg = String(data.message || data.error);
      } else if (looksLikeHtml) {
        const snippet = rawText
          .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 100);
        msg = `Server returned HTML instead of JSON for import overview (HTTP ${res.status}${res.redirected ? ", redirected" : ""}, ${rawText.length} bytes${snippet ? `: "${snippet}"` : ""}). Try refreshing the page or signing in again.`;
      } else if (parseErrorMessage) {
        msg = `Import overview returned incomplete JSON (HTTP ${res.status}, ${rawText.length} bytes, type=${contentType || "unknown"}: ${parseErrorMessage})`;
      } else {
        const keys =
          data && typeof data === "object"
            ? Object.keys(data).slice(0, 8).join(", ")
            : typeof data;
        msg = `Unexpected import overview response (HTTP ${res.status}, keys=${keys || "none"})`;
      }

      lastError = new Error(msg);
      if ((!retryableStatus && !retryableTruncatedJson) || attempt === 2) {
        throw lastError;
      }
    } catch (err: any) {
      const message = String(err?.message || "");
      const isNetworkErr =
        err instanceof TypeError ||
        RETRYABLE_ERROR_MESSAGE_RE.test(message);
      lastError =
        err instanceof Error
          ? err
          : new Error(message || "Failed to load unified import status overview");
      if (!isNetworkErr || attempt === 2) {
        throw lastError;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
  }

  throw lastError || new Error("Failed to load unified import status overview");
}

export interface QueueRectificationReportDto {
  skipped: boolean;
  reason?: string;
  runId?: string | null;
  logS3Key?: string | null;
  actionCount?: number;
  completedAt?: number;
  scannedScratchFolders: number;
  skippedInvalidatedFolders?: number;
  repairedScratchPlans: number;
  prunedOrphanScratchFolders: number;
  removedDuplicateScratchJobs: number;
  prunedPublishedScratchJobs: number;
  resetStuckScratchPlans: number;
  prunedDuplicateArchives: number;
  mergedDuplicateBatchItems: number;
  relinkedBatchItems: number;
  reconstructedBatchItems: number;
  resetStuckBatchItems: number;
  syncedCompletedBatchItems: number;
  dedupedHistoryItems: number;
}

export interface RectificationRollbackSummaryDto {
  runId: string;
  reversedAt: number;
  restoredScratchFolders: number;
  restoredModifiedPlans: number;
  restoredArchives: number;
  restoredBatchState: boolean;
  restoredBatchHistory: boolean;
}

export async function rectifyImportJobQueue(): Promise<QueueRectificationReportDto> {
  const res = await fetch("/api/import/rectify-queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.report) {
    throw new Error(data?.error || "Failed to rectify import job queue");
  }
  return data.report as QueueRectificationReportDto;
}

export async function rollbackImportQueueRectification(
  runId: string,
): Promise<RectificationRollbackSummaryDto> {
  const res = await fetch("/api/import/rectify-queue/rollback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.summary) {
    throw new Error(data?.error || "Failed to reverse queue rectification run");
  }
  return data.summary as RectificationRollbackSummaryDto;
}

export interface InProcessTargetDto {
  title: string;
  author: string;
  jobId?: string;
  queueItemId?: string;
  novelId?: string;
  batchItemId?: string;
  year?: string;
  sourceUrl?: string;
  mode?: BatchImportMode;
  error?: string | null;
  errorCategory?: HeadlessErrorCategory | null;
}

export async function fetchHeadlessBatchHistory(
  forceRefresh = false,
): Promise<HeadlessBatchHistoryEntryDto[]> {
  const res = await fetch(
    forceRefresh ? "/api/import/headless/history?refresh=1" : "/api/import/headless/history",
    { cache: "no-store" },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !Array.isArray(data.batches)) {
    return [];
  }
  return data.batches as HeadlessBatchHistoryEntryDto[];
}

export interface BatchPauseInProcessResponseDto extends HeadlessWorkerStatusResponseDto {
  pausedCount: number;
}

export async function batchPauseInProcessBooks(
  targets: InProcessTargetDto[],
): Promise<BatchPauseInProcessResponseDto> {
  const res = await fetch("/api/import/in-process/batch-pause", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to batch pause selected books");
  }
  return {
    pausedCount: typeof data.pausedCount === "number" ? data.pausedCount : targets.length,
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export interface BatchResumeInProcessResponseDto extends HeadlessWorkerStatusResponseDto {
  newBatchId: string;
  detachedFromBatchIds: string[];
}

export async function batchResumeInProcessBooks(
  targets: InProcessTargetDto[],
  settings?: Partial<HeadlessBatchSettingsDto>,
): Promise<BatchResumeInProcessResponseDto> {
  const res = await fetch("/api/import/in-process/batch-resume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets, ...(settings ? { settings } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to resume selected books in a new batch");
  }
  return {
    newBatchId: String(data.newBatchId || data.state.batchId || ""),
    detachedFromBatchIds: Array.isArray(data.detachedFromBatchIds)
      ? data.detachedFromBatchIds
      : [],
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export interface BatchMoveToReimportResponseDto extends HeadlessWorkerStatusResponseDto {
  movedCount: number;
  detachedFromBatchIds: string[];
}

export async function batchMoveInProcessBooksToReimport(
  targets: InProcessTargetDto[],
): Promise<BatchMoveToReimportResponseDto> {
  const res = await fetch("/api/import/in-process/batch-move-reimport", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to move selected books to Reimport");
  }
  return {
    movedCount: typeof data.movedCount === "number" ? data.movedCount : targets.length,
    detachedFromBatchIds: Array.isArray(data.detachedFromBatchIds)
      ? data.detachedFromBatchIds
      : [],
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export interface BatchReturnToQueuedResponseDto extends HeadlessWorkerStatusResponseDto {
  returnedCount: number;
  detachedFromBatchIds: string[];
}

export async function batchReturnInProcessBooksToQueued(
  targets: InProcessTargetDto[],
): Promise<BatchReturnToQueuedResponseDto> {
  const res = await fetch("/api/import/in-process/batch-return-queued", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to return selected books to Queued");
  }
  return {
    returnedCount: typeof data.returnedCount === "number" ? data.returnedCount : targets.length,
    detachedFromBatchIds: Array.isArray(data.detachedFromBatchIds)
      ? data.detachedFromBatchIds
      : [],
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}

export interface BatchDeleteDisableInProcessResponseDto {
  disabledCount: number;
  detachedFromBatchIds: string[];
  state: HeadlessWorkerStateDto;
  activeLoopRunning: boolean;
  activeSingleJobIds: string[];
}

export async function batchDeleteAndDisableInProcessBooks(
  targets: InProcessTargetDto[],
): Promise<BatchDeleteDisableInProcessResponseDto> {
  const res = await fetch("/api/import/in-process/batch-delete-disable", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data.state) {
    throw new Error(data?.error || "Failed to delete and disable selected in-process entries");
  }
  return {
    disabledCount: typeof data.disabledCount === "number" ? data.disabledCount : targets.length,
    detachedFromBatchIds: Array.isArray(data.detachedFromBatchIds)
      ? data.detachedFromBatchIds
      : [],
    state: data.state as HeadlessWorkerStateDto,
    activeLoopRunning: Boolean(data.activeLoopRunning),
    activeSingleJobIds: Array.isArray(data.activeSingleJobIds) ? data.activeSingleJobIds : [],
  };
}
