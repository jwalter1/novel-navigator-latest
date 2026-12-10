import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { Chapter, Character, NovelMetadata } from "../types";
import { paginateChapters } from "./paginationService";
import type {
  ActualUsageTracker,
  AnalyzedBookMetrics,
  ImportCostEstimate,
  ImportPipelineOptions,
} from "../lib/importCostEstimator";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";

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
    validVoiceCharacterIds: string[];
    invalidOrMissingVoiceIds: string[];
    sparseProfileIds: string[];
    spriteCharacterIds: string[];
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

export interface ValidationIssue {
  severity: "error" | "warning";
  chapterId?: number;
  sceneId?: string;
  code: string;
  message: string;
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
  stageLabel: string;
  progressPercent: number;
  completedChapters: number;
  abridgedCompletedChapters: number;
  totalChapters: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  hasScratchCheckpoint: boolean;
  options: ImportPipelineOptions;
  estimate: ImportCostEstimate;
  actualUsage: ActualUsageTracker;
  actualCostUsd: number;
  logs: string[];
  error: string | null;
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
  year?: string;
  culture?: string;
  greatestBooksScore?: number | null;
  greatestAuthorScore?: number | null;
  goodreadsRating?: number | null;
  goodreadsUrl?: string;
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

export async function stepBookImportJob(
  jobId: string,
): Promise<{ job: ClientImportJobSnapshot; hasMoreSteps: boolean }> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/step`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Import step failed");
  }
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
    year?: string;
    description?: string;
    shortOverview?: string;
    greatestBooksScore?: number | null;
    greatestAuthorScore?: number | null;
    goodreadsRating?: number | null;
    goodreadsUrl?: string;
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
): Promise<ClientImportJobSnapshot> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to publish book");
  }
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

export async function fetchReimportQueue(
  forceRefresh = false,
): Promise<ReimportQueueEntryDto[]> {
  const res = await fetch(
    forceRefresh ? "/api/import-queue/reimport?refresh=1" : "/api/import-queue/reimport",
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !Array.isArray(data.items)) {
    return [];
  }
  return data.items as ReimportQueueEntryDto[];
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
