import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Ban,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  DollarSign,
  ExternalLink,
  Eye,
  Feather,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  type AdaptationResearchResult,
  analyzeBookForImport,
  type AnalyzeBookResponse,
  cancelBookImportJob,
  type ClientImportJobSnapshot,
  DEFAULT_REIMPORT_PRESERVATION_OPTIONS,
  discardBookImportJob,
  type DetectedOriginalLanguageDto,
  type DiscoveredBookSource,
  type DiscoverySourceArchive,
  type OriginalLanguageSourceCandidateDto,
  fetchImportCoverPreviewBlobUrl,
  fetchImportSpritePreviewBlobUrl,
  fetchReimportSnapshot,
  getBookImportJobWithMeta,
  listBookImportJobs,
  publishBookImportJob,
  regenerateImportCover,
  stopAndArchiveBookImportJob,
  regenerateImportSprite,
  type ReimportPreservationOptions,
  type ReimportSnapshotSummary,
  researchBookAdaptation,
  runBookImportJobInBackground,
  searchMultiArchiveBookSources,
  searchOriginalLanguageSources,
  skipOriginalLanguageImportJob,
  type SourceCleaningOptions,
  startBookImportJob,
  updateImportReview,
} from "../services/importService";
import { saveImportedCatalogRecord } from "../services/novelService";
import { invalidateClientNovelCache } from "../data/bookData";
import { NOVELS_METADATA } from "../data/novels/metadata";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";
import {
  ADAPTATION_BOUNDS,
  estimateImportCost,
  formatCompactNumber,
  formatEstimatedDuration,
  formatUsd,
  IMPORT_TEXT_MODEL_OPTIONS,
  resolveImportTextModelOption,
  type ImportBookMode,
  type ImportPipelineOptions,
  type ImportTextModelId,
} from "../lib/importCostEstimator";
import { apiFetch } from "../lib/apiAuthFetch";
import {
  findDuplicateQueueItem,
  getImportQueueItems,
  syncImportQueueFromCloud,
  updateImportQueueItem,
} from "../services/importQueueService";

const PLACEHOLDER_IMPORT_AUTHORS = new Set([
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

function isPlaceholderImportAuthor(author?: string | null): boolean {
  const norm = String(author || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return PLACEHOLDER_IMPORT_AUTHORS.has(norm);
}

export interface BookImportDraft {
  jobId?: string;
  novelId?: string;
  isReimport?: boolean;
  reimportReason?: string;
  recommendedBookMode?: ImportBookMode;
  title?: string;
  author?: string;
  translatedBy?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  goodreadsRating?: number;
  goodreadsUrl?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  wikipediaUrl?: string;
  shortOverview?: string;
  greatestBooksScore?: number | null;
  greatestAuthorScore?: number | null;
  autoEnableWebSearch?: boolean;
}

interface BookImporterTabProps {
  initialDraft?: BookImportDraft | null;
  onClearInitialDraft?: () => void;
  onBookImported?: (record: ImportedCatalogRecord) => Promise<void> | void;
  onBookDeleted?: (novelId: string) => Promise<void> | void;
  onOpenNovel?: (novelId: string) => void;
  onFocusedBookChange?: (
    info: { title?: string; author?: string; isReimport?: boolean } | null,
  ) => void;
}

const CULTURE_OPTIONS = [
  { value: "british", label: "British" },
  { value: "american", label: "American" },
  { value: "irish", label: "Irish" },
  { value: "russian", label: "Russian" },
  { value: "french", label: "French" },
  { value: "german", label: "German" },
  { value: "spanish", label: "Spanish" },
  { value: "indian", label: "Indian" },
  { value: "classical", label: "Classical" },
  { value: "european", label: "European" },
];

const BOOK_MODE_META: Record<
  ImportBookMode,
  { label: string; badge: string; hint: string }
> = {
  public_domain_prose: {
    label: "Public-Domain Prose",
    badge: "100% Verbatim",
    hint: "Preserves complete verbatim public-domain prose across visual-novel scenes.",
  },
  early_modern_verse: {
    label: "Early-Modern Verse",
    badge: "+ Modern English",
    hint: "Preserves 100% of original verse/drama plus parallel Modern English on every line.",
  },
  editorial_adaptation: {
    label: "Editorial Adaptation",
    badge: "Expanded · Post-1930 Safe",
    hint: "Maximally expanded two-stage visual-novel dramatization (6–24 chapters, 5–7 scenes/ch, rolling continuity, Editorial Note disclosure, zero copied prose).",
  },
};

const ARCHIVE_BADGE_STYLES: Record<
  DiscoverySourceArchive,
  { label: string; className: string }
> = {
  standard_ebooks: {
    label: "Standard Ebooks",
    className:
      "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
  },
  gutenberg: {
    label: "Project Gutenberg",
    className:
      "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  },
  wikisource: {
    label: "Wikisource",
    className: "bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30",
  },
  internet_archive: {
    label: "Internet Archive",
    className:
      "bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/30",
  },
  web_search: {
    label: "Web Discovery",
    className:
      "bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30",
  },
};

type SourceMode = "search" | "url" | "upload" | "adaptation";

export const BookImporterTab: React.FC<BookImporterTabProps> = ({
  initialDraft,
  onClearInitialDraft,
  onBookImported,
  onOpenNovel,
  onFocusedBookChange,
}) => {
  const [sourceMode, setSourceMode] = useState<SourceMode>("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DiscoveredBookSource[]>([]);
  const [archiveCounts, setArchiveCounts] = useState<Record<
    DiscoverySourceArchive,
    number
  > | null>(null);
  const [includeWebSearch, setIncludeWebSearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  const [sourceUrl, setSourceUrl] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedFileSize, setUploadedFileSize] = useState<number>(0);
  const [uploadedEpubBase64, setUploadedEpubBase64] = useState<string | null>(null);

  // Deep Source Cleaning Options (editable + instant re-clean)
  const [cleaningOptions, setCleaningOptions] = useState<SourceCleaningOptions>({
    stripFrontBackMatter: true,
    scrubOcrArtifacts: true,
    startMarker: "",
    endMarker: "",
  });
  const [isRecleaning, setIsRecleaning] = useState(false);
  const [showCleaningPanel, setShowCleaningPanel] = useState(true);

  // Editorial Adaptation source-free + Grounded Research fields
  const [adaptationSynopsis, setAdaptationSynopsis] = useState("");
  const [adaptationChapters, setAdaptationChapters] = useState<number>(
    ADAPTATION_BOUNDS.defaultChapters,
  );
  const [isResearchingAdaptation, setIsResearchingAdaptation] = useState(false);
  const [adaptationResearch, setAdaptationResearch] =
    useState<AdaptationResearchResult | null>(null);

  // Identity, Scores & Goodreads
  const [titleHint, setTitleHint] = useState("");
  const [authorHint, setAuthorHint] = useState("");
  const [yearHint, setYearHint] = useState("");
  const [novelIdInput, setNovelIdInput] = useState("");
  const [culture, setCulture] = useState("british");
  const [greatestBooksScoreInput, setGreatestBooksScoreInput] = useState<string>("");
  const [greatestAuthorScoreInput, setGreatestAuthorScoreInput] = useState<string>("");
  const [goodreadsRatingInput, setGoodreadsRatingInput] = useState<string>("");
  const [goodreadsUrlInput, setGoodreadsUrlInput] = useState<string>("");
  const [translatedByHint, setTranslatedByHint] = useState<string>("");
  const [wikidataIdHint, setWikidataIdHint] = useState<string>("");
  const [openLibraryWorkIdHint, setOpenLibraryWorkIdHint] = useState<string>("");
  const [wikipediaUrlHint, setWikipediaUrlHint] = useState<string>("");
  const [shortOverviewHint, setShortOverviewHint] = useState<string>("");
  const [linkedQueueItemId, setLinkedQueueItemId] = useState<string | null>(null);
  const [isReimportMode, setIsReimportMode] = useState(false);
  const [reimportTargetNovelId, setReimportTargetNovelId] = useState<string | null>(null);
  const [reimportReason, setReimportReason] = useState<string | null>(null);
  const [preferredReimportBookMode, setPreferredReimportBookMode] = useState<ImportBookMode | null>(null);
  const [reimportOptions, setReimportOptions] = useState<ReimportPreservationOptions>({
    ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS,
  });
  const [reimportSnapshot, setReimportSnapshot] = useState<ReimportSnapshotSummary | null>(null);
  const [reimportLimits, setReimportLimits] = useState<{
    maxSourceParseRetries: number;
    maxChapterValidationRetries: number;
  }>({ maxSourceParseRetries: 2, maxChapterValidationRetries: 2 });
  const [isLoadingReimportSnapshot, setIsLoadingReimportSnapshot] = useState(false);
  const [reimportSnapshotError, setReimportSnapshotError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzeBookResponse | null>(null);
  const [showChapterPreview, setShowChapterPreview] = useState(false);
  const [showBreakdownDetails, setShowBreakdownDetails] = useState(true);

  const [options, setOptions] = useState<ImportPipelineOptions>({
    bookMode: "public_domain_prose",
    includeAbridged: true,
    importOriginalLanguageText: false,
    castOriginalLanguageVoices: true,
    originalLanguageCode: "",
    originalLanguageName: "",
    originalLanguageSourceUrl: "",
    originalLanguageSourceLabel: "",
    generateCover: true,
    runCoverCritic: true,
    generateSprites: true,
    autoAssignVoices: true,
    runValidationHarness: true,
    pauseForReview: true,
    indexForSearch: true,
    generateEmbeddings: true,
    maxChapters: null,
    parallelChapters: false,
    chapterConcurrency: 4,
    maxInstances: null,
    textModel: null,
  });

  // Server-wide Text AI Model Settings (for default label & live cost estimation)
  const [serverDefaultImportModel, setServerDefaultImportModel] =
    useState<ImportTextModelId>("gemini-4-hydrogen");
  const [hasOpenAiKey, setHasOpenAiKey] = useState<boolean>(true);
  const [hasMetaKey, setHasMetaKey] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    apiFetch("/api/admin/ai-model-settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const effectiveModel =
          data.settings?.importPipelineTextModel &&
          data.settings.importPipelineTextModel !== "inherit"
            ? data.settings.importPipelineTextModel
            : data.settings?.defaultTextModel;
        if (typeof effectiveModel === "string" && effectiveModel) {
          setServerDefaultImportModel(resolveImportTextModelOption(effectiveModel).id);
        }
        if (data.credentials && typeof data.credentials.hasOpenAiApiKey === "boolean") {
          setHasOpenAiKey(data.credentials.hasOpenAiApiKey);
        }
        if (data.credentials && typeof data.credentials.hasMetaApiKey === "boolean") {
          setHasMetaKey(data.credentials.hasMetaApiKey);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Authoritative Original-Language Verbatim Source Discovery UI state
  const [isSearchingOrigLang, setIsSearchingOrigLang] = useState(false);
  const [origLangSearchError, setOrigLangSearchError] = useState<string | null>(null);
  const [origLangDetected, setOrigLangDetected] = useState<DetectedOriginalLanguageDto | null>(null);
  const [origLangCandidates, setOrigLangCandidates] = useState<OriginalLanguageSourceCandidateDto[]>(
    [],
  );

  // Resumable Job & Step Runner State (single book)
  const [activeJob, setActiveJob] = useState<ClientImportJobSnapshot | null>(null);
  const [scratchDrafts, setScratchDrafts] = useState<ClientImportJobSnapshot[]>([]);
  const [isStepping, setIsStepping] = useState(false);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const [isSkippingOriginalLanguage, setIsSkippingOriginalLanguage] = useState(false);
  const [skipOriginalLanguageNotice, setSkipOriginalLanguageNotice] = useState<string | null>(null);
  const [isPausingJob, setIsPausingJob] = useState(false);
  const [showJobLogs, setShowJobLogs] = useState(true);
  const [firestoreSaveStatus, setFirestoreSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);

  // Pre-Publish Review Gate State
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewAuthor, setReviewAuthor] = useState("");
  const [reviewYear, setReviewYear] = useState("");
  const [reviewShortOverview, setReviewShortOverview] = useState("");
  const [reviewDescription, setReviewDescription] = useState("");
  const [reviewBookScore, setReviewBookScore] = useState("");
  const [reviewAuthorScore, setReviewAuthorScore] = useState("");
  const [reviewGrRating, setReviewGrRating] = useState("");
  const [reviewGrUrl, setReviewGrUrl] = useState("");
  const [reviewTranslatedBy, setReviewTranslatedBy] = useState("");
  const [reviewWikidataId, setReviewWikidataId] = useState("");
  const [reviewOpenLibraryWorkId, setReviewOpenLibraryWorkId] = useState("");
  const [reviewWikipediaUrl, setReviewWikipediaUrl] = useState("");
  const [reviewVoices, setReviewVoices] = useState<
    Record<
      string,
      {
        voiceId: string;
        voiceName: string;
        originalLanguageVoiceId?: string;
        originalLanguageVoiceName?: string;
      }
    >
  >({});
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [customCoverNote, setCustomCoverNote] = useState("");
  const [isRegeneratingCover, setIsRegeneratingCover] = useState(false);
  const [spritePreviewUrls, setSpritePreviewUrls] = useState<Record<string, string>>({});
  const [regeneratingSpriteCharId, setRegeneratingSpriteCharId] = useState<string | null>(null);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [confirmDiscardJobId, setConfirmDiscardJobId] = useState<string | null>(null);
  const [discardingJobId, setDiscardingJobId] = useState<string | null>(null);
  const [confirmStopArchiveJobId, setConfirmStopArchiveJobId] = useState<string | null>(null);
  const [isStoppingUnresumable, setIsStoppingUnresumable] = useState(false);

  const savedCompletedJobIdsRef = useRef<Set<string>>(new Set());
  const isSteppingRef = useRef(false);
  const pauseRequestedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // Stop client polling only; the server background runner continues unattended!
      mountedRef.current = false;
    };
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [expandedErrorInputIds, setExpandedErrorInputIds] = useState<Record<string, boolean>>({});

  const refreshScratchJobs = useCallback(async () => {
    const jobs = await listBookImportJobs();
    setScratchDrafts(jobs.filter((j) => j.hasScratchCheckpoint && j.status !== "completed"));
    return jobs;
  }, []);

  const hydrateReviewFields = useCallback((job: ClientImportJobSnapshot) => {
    const draft = job.reviewDraft;
    if (!draft) return;
    setReviewTitle(draft.title || job.title);
    setReviewAuthor(draft.author || job.author);
    setReviewYear(draft.year || "");
    setReviewShortOverview(draft.shortOverview || "");
    setReviewDescription(draft.description || "");
    setReviewBookScore(draft.greatestBooksScore != null ? String(draft.greatestBooksScore) : "");
    setReviewAuthorScore(draft.greatestAuthorScore != null ? String(draft.greatestAuthorScore) : "");
    setReviewGrRating(draft.goodreadsRating != null ? String(draft.goodreadsRating) : "");
    setReviewGrUrl(draft.goodreadsUrl || "");
    setReviewTranslatedBy(draft.translatedBy || "");
    setReviewWikidataId(draft.wikidataId || "");
    setReviewOpenLibraryWorkId(draft.openLibraryWorkId || "");
    setReviewWikipediaUrl(draft.wikipediaUrl || "");
    const voiceMap: Record<
      string,
      {
        voiceId: string;
        voiceName: string;
        originalLanguageVoiceId?: string;
        originalLanguageVoiceName?: string;
      }
    > = {};
    for (const c of draft.characters || []) {
      voiceMap[c.id] = {
        voiceId: c.voiceId || "",
        voiceName: c.voiceName || "",
        originalLanguageVoiceId: c.originalLanguageVoiceId || "",
        originalLanguageVoiceName: c.originalLanguageVoiceName || "",
      };
    }
    setReviewVoices(voiceMap);
  }, []);

  const persistPublishedJobToFirestore = useCallback(
    async (completedJob: ClientImportJobSnapshot) => {
      if (
        completedJob.status !== "completed" ||
        !completedJob.result?.record ||
        savedCompletedJobIdsRef.current.has(completedJob.jobId)
      ) {
        return;
      }
      savedCompletedJobIdsRef.current.add(completedJob.jobId);
      setFirestoreSaveStatus("saving");
      try {
        invalidateClientNovelCache(completedJob.novelId);
        await saveImportedCatalogRecord(completedJob.result.record);
        if (!completedJob.isReimport && !isReimportMode) {
          const matchedQueueId =
            completedJob.queueItemId ||
            linkedQueueItemId ||
            findDuplicateQueueItem(
              completedJob.title,
              completedJob.author,
              getImportQueueItems(),
            )?.id ||
            null;
          if (matchedQueueId) {
            await updateImportQueueItem(matchedQueueId, {
              status: "imported",
              importedNovelId: completedJob.novelId,
            }).catch(() => {});
          }
        }
        setFirestoreSaveStatus("saved");
        await onBookImported?.(completedJob.result.record);
        await refreshScratchJobs();
      } catch (err: any) {
        setFirestoreSaveStatus("error");
        setErrorMessage(
          `Book published to S3, but saving catalog metadata to Firebase failed: ${err?.message || "Permission error"}`,
        );
      }
    },
    [isReimportMode, linkedQueueItemId, onBookImported, refreshScratchJobs],
  );

  // Headless Server Background Runner + Live Polling (survives closing tab/modal & restarts)
  const driveJobSteps = useCallback(
    async (jobId: string, alreadyRunningOnServer = false) => {
      if (isSteppingRef.current) return;
      isSteppingRef.current = true;
      pauseRequestedRef.current = false;
      setIsStepping(true);
      setErrorMessage(null);
      setRetryNotice(null);

      try {
        if (!alreadyRunningOnServer) {
          try {
            const started = await runBookImportJobInBackground(jobId);
            if (mountedRef.current) {
              setActiveJob(started.job);
            }
          } catch (startErr: any) {
            const msg = String(startErr?.message || "");
            const isSameJobAlreadyRunningRemotely =
              msg.includes(`(${jobId})`) && /already running/i.test(msg);
            if (!isSameJobAlreadyRunningRemotely) {
              throw startErr;
            }
            // Same jobId is already running on another worker instance — attach to live polling.
          }
        }

        let consecutiveNotRunningPolls = 0;

        while (mountedRef.current && !pauseRequestedRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 2200));
          if (!mountedRef.current || pauseRequestedRef.current) break;

          const { job, backgroundRunning } = await getBookImportJobWithMeta(jobId);
          if (!mountedRef.current) break;

          setRetryNotice(null);
          setActiveJob(job);

          if (job.status === "awaiting_review") {
            hydrateReviewFields(job);
            await refreshScratchJobs();
            break;
          }

          if (job.status === "completed") {
            await persistPublishedJobToFirestore(job);
            break;
          }

          if (job.status === "failed" || job.status === "cancelled") {
            await refreshScratchJobs();
            break;
          }

          if (!backgroundRunning) {
            consecutiveNotRunningPolls += 1;
            if (consecutiveNotRunningPolls >= 4) {
              await refreshScratchJobs();
              if (mountedRef.current && job.status === "running") {
                setErrorMessage(
                  "Background worker is no longer active for this job (the server instance may have restarted or scaled down). All S3 checkpoints are saved — click Resume to continue.",
                );
              }
              break;
            }
          } else {
            consecutiveNotRunningPolls = 0;
          }
        }
      } catch (err: any) {
        if (mountedRef.current) {
          setRetryNotice(null);
          setErrorMessage(
            err?.message || "Lost connection while polling background job. S3 checkpoints are saved — click Resume.",
          );
          await refreshScratchJobs();
        }
      } finally {
        isSteppingRef.current = false;
        if (mountedRef.current) {
          setRetryNotice(null);
          setIsStepping(false);
          setIsPausingJob(false);
        }
      }
    },
    [hydrateReviewFields, persistPublishedJobToFirestore, refreshScratchJobs],
  );

  // Discover any resumable S3 scratch draft on mount so a matching single-book draft can be resumed
  useEffect(() => {
    void refreshScratchJobs().catch(() => {});
  }, [refreshScratchJobs]);

  // Keep the modal header synced with the single book currently focused
  useEffect(() => {
    if (!onFocusedBookChange) return;
    const focusedTitle = (
      activeJob?.title ||
      analysis?.metrics?.title ||
      titleHint ||
      ""
    ).trim();
    const focusedAuthor = (
      activeJob?.author ||
      analysis?.metrics?.author ||
      authorHint ||
      ""
    ).trim();
    if (focusedTitle || focusedAuthor || isReimportMode) {
      onFocusedBookChange({
        title: focusedTitle || undefined,
        author: focusedAuthor || undefined,
        isReimport: isReimportMode || Boolean(activeJob?.isReimport),
      });
    } else {
      onFocusedBookChange(null);
    }
  }, [
    onFocusedBookChange,
    activeJob?.title,
    activeJob?.author,
    activeJob?.isReimport,
    analysis?.metrics?.title,
    analysis?.metrics?.author,
    titleHint,
    authorHint,
    isReimportMode,
  ]);

  // Fetch authenticated cover preview blob when activeJob has a cover draft
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    const hasCover = Boolean(activeJob?.reviewDraft?.hasCoverDraft);
    const rev = activeJob?.reviewDraft?.coverRevision ?? 0;

    if (!activeJob || !hasCover) {
      setCoverPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    void fetchImportCoverPreviewBlobUrl(activeJob.jobId).then((url) => {
      if (!active) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setCoverPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [activeJob?.jobId, activeJob?.reviewDraft?.hasCoverDraft, activeJob?.reviewDraft?.coverRevision]);

  // Pre-fill when launched from Import Queue (new import OR clean reimport)
  useEffect(() => {
    if (!initialDraft) return;
    setErrorMessage(null);
    setAnalysis(null);
    setAdaptationResearch(null);
    setLinkedQueueItemId(initialDraft.queueItemId || null);
    setTitleHint(initialDraft.title || "");
    setAuthorHint(initialDraft.author || "");
    setYearHint(initialDraft.year || "");
    setGreatestBooksScoreInput(
      initialDraft.greatestBooksScore != null ? String(initialDraft.greatestBooksScore) : "",
    );
    setGreatestAuthorScoreInput(
      initialDraft.greatestAuthorScore != null ? String(initialDraft.greatestAuthorScore) : "",
    );
    setGoodreadsRatingInput(
      initialDraft.goodreadsRating != null ? String(initialDraft.goodreadsRating) : "",
    );
    setGoodreadsUrlInput(initialDraft.goodreadsUrl || "");
    setTranslatedByHint(initialDraft.translatedBy || "");
    setWikidataIdHint(initialDraft.wikidataId || "");
    setOpenLibraryWorkIdHint(initialDraft.openLibraryWorkId || "");
    setWikipediaUrlHint(initialDraft.wikipediaUrl || "");
    setShortOverviewHint(initialDraft.shortOverview || "");

    const reimporting = Boolean(initialDraft.isReimport && initialDraft.novelId);
    setIsReimportMode(reimporting);
    setReimportTargetNovelId(reimporting ? initialDraft.novelId || null : null);
    setReimportReason(reimporting ? initialDraft.reimportReason || null : null);
    setPreferredReimportBookMode(initialDraft.recommendedBookMode || null);
    if (initialDraft.novelId) {
      setNovelIdInput(initialDraft.novelId);
    }
    if (initialDraft.recommendedBookMode) {
      setOptions((prev) => ({
        ...prev,
        bookMode: initialDraft.recommendedBookMode!,
      }));
    }

    const parsedYear = Number.parseInt(String(initialDraft.year || "").replace(/[^0-9]/g, ""), 10);
    const hasStandardEbooksSourceUrl = Boolean(
      initialDraft.sourceUrl &&
        /^https?:\/\/(?:[^/]+\.)?standardebooks\.org\//i.test(initialDraft.sourceUrl.trim()),
    );
    if (initialDraft.sourceUrl) {
      setSourceUrl(initialDraft.sourceUrl);
    }

    if (initialDraft.autoEnableWebSearch) {
      setIncludeWebSearch(true);
    }

    if (initialDraft.recommendedBookMode === "editorial_adaptation") {
      setSourceMode("adaptation");
    } else if (hasStandardEbooksSourceUrl) {
      setSourceMode("url");
    } else if (
      !initialDraft.recommendedBookMode &&
      !initialDraft.sourceUrl &&
      Number.isFinite(parsedYear) &&
      parsedYear >= 1931
    ) {
      setSourceMode("adaptation");
    } else if (initialDraft.title) {
      // Always search Standard Ebooks first even if the queue item carries a Gutenberg fallback URL
      setSourceMode("search");
      const q = initialDraft.author
        ? `${initialDraft.title} ${initialDraft.author}`
        : initialDraft.title;
      setSearchQuery(q);
      setIsSearching(true);
      const startWithWebSearch = Boolean(initialDraft.autoEnableWebSearch);
      void (async () => {
        try {
          let res = await searchMultiArchiveBookSources(q, startWithWebSearch);
          if (!startWithWebSearch && res.results.length === 0) {
            // Source not found in primary archives: automatically enable Google Search grounding & retry once
            setIncludeWebSearch(true);
            res = await searchMultiArchiveBookSources(q, true);
          }
          setSearchResults(res.results);
          setArchiveCounts(res.archiveCounts);
        } catch {
          // Non-fatal; user can retry manually
        } finally {
          setIsSearching(false);
        }
      })();
    } else if (initialDraft.sourceUrl) {
      setSourceMode("url");
    }
    if (initialDraft.jobId) {
      void getBookImportJobWithMeta(initialDraft.jobId)
        .then(({ job, backgroundRunning }) => {
          setActiveJob(job);
          if (job.status === "awaiting_review") {
            hydrateReviewFields(job);
          } else if (job.status === "completed") {
            void persistPublishedJobToFirestore(job);
          } else if (backgroundRunning) {
            void driveJobSteps(job.jobId, true);
          }
        })
        .catch(() => {});
    }
    onClearInitialDraft?.();
  }, [initialDraft, onClearInitialDraft, hydrateReviewFields, persistPublishedJobToFirestore, driveJobSteps]);

  // Fetch read-only S3 Reimport Preservation Snapshot whenever Reimport Harness mode activates
  useEffect(() => {
    if (!isReimportMode || !reimportTargetNovelId) {
      setReimportSnapshot(null);
      setReimportSnapshotError(null);
      setIsLoadingReimportSnapshot(false);
      return;
    }
    let active = true;
    setIsLoadingReimportSnapshot(true);
    setReimportSnapshotError(null);
    setReimportOptions({ ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS });

    void fetchReimportSnapshot(reimportTargetNovelId)
      .then(({ snapshot, limits }) => {
        if (!active) return;
        setReimportSnapshot(snapshot);
        setReimportLimits(limits);
        // When an existing S3 cover is preserved, skip cover generation in the cost estimator by default
        if (snapshot.cover.exists) {
          setOptions((prev) => ({
            ...prev,
            generateCover: false,
            runCoverCritic: false,
          }));
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setReimportSnapshot(null);
        setReimportSnapshotError(err?.message || "Failed to inspect existing S3 assets.");
      })
      .finally(() => {
        if (active) setIsLoadingReimportSnapshot(false);
      });

    return () => {
      active = false;
    };
  }, [isReimportMode, reimportTargetNovelId]);

  // Load staged or preserved character sprite previews when entering Review Gate
  useEffect(() => {
    let active = true;
    const jobId = activeJob?.jobId;
    const reviewChars = activeJob?.reviewDraft?.characters || [];

    const previewableIds = reviewChars
      .filter((ch) => ch.id !== "narrator" && (ch.hasSpriteDraft || ch.hasExistingSprite))
      .map((ch) => ch.id);

    if (!jobId || previewableIds.length === 0) {
      setSpritePreviewUrls((prev) => {
        Object.values(prev).forEach((u) => URL.revokeObjectURL(u));
        return {};
      });
      return;
    }

    const createdUrls: string[] = [];
    void Promise.all(
      previewableIds.map(async (charId) => {
        const url = await fetchImportSpritePreviewBlobUrl(jobId, charId).catch(() => null);
        if (url) createdUrls.push(url);
        return [charId, url] as const;
      }),
    ).then((pairs) => {
      if (!active) {
        createdUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      const nextMap: Record<string, string> = {};
      for (const [charId, url] of pairs) {
        if (url) nextMap[charId] = url;
      }
      setSpritePreviewUrls((prev) => {
        Object.values(prev).forEach((u) => URL.revokeObjectURL(u));
        return nextMap;
      });
    });

    return () => {
      active = false;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [
    activeJob?.jobId,
    activeJob?.reviewDraft?.spriteRevision,
    activeJob?.reviewDraft?.characters?.length,
  ]);

  // Live recalculated cost estimate whenever options or reimport snapshot change
  const liveEstimate = useMemo(() => {
    if (!analysis) return null;
    return estimateImportCost(analysis.metrics, options, {
      existingSpriteCount:
        isReimportMode && reimportOptions.preserveSpritesAndCharacterIds
          ? reimportSnapshot?.characterAudit.principalSpriteCharacterIds?.length ??
            reimportSnapshot?.characterAudit.spriteCharacterIds.length ??
            0
          : 0,
      preserveExistingSprites: Boolean(
        isReimportMode && reimportOptions.preserveSpritesAndCharacterIds,
      ),
      estimatedCastSize:
        isReimportMode &&
        reimportSnapshot &&
        (reimportSnapshot.characterAudit.principalCharacterIds?.length || 0) > 0
          ? reimportSnapshot.characterAudit.principalCharacterIds!.length
          : undefined,
      originalPageLength: adaptationResearch?.originalPageLength ?? null,
      defaultTextModel: serverDefaultImportModel,
    });
  }, [
    analysis,
    options,
    isReimportMode,
    reimportOptions.preserveSpritesAndCharacterIds,
    reimportSnapshot,
    adaptationResearch?.originalPageLength,
    serverDefaultImportModel,
  ]);

  const handlePauseJob = async () => {
    if (!activeJob) return;
    setIsPausingJob(true);
    try {
      const updated = await cancelBookImportJob(activeJob.jobId);
      if (updated) {
        setActiveJob(updated);
      }
      // If the job is still running (finishing its in-flight step), keep polling so the user
      // sees the in-flight step complete and transition cleanly to Paused.
      if (updated?.status === "cancelled") {
        pauseRequestedRef.current = true;
        setIsPausingJob(false);
        await refreshScratchJobs();
      } else if (!isSteppingRef.current) {
        void driveJobSteps(activeJob.jobId, true);
      }
    } catch (err: any) {
      setIsPausingJob(false);
      setErrorMessage(err?.message || "Failed to pause import job.");
    }
  };

  const handleStopAndArchiveJob = async () => {
    if (!activeJob || isStoppingUnresumable) return;
    pauseRequestedRef.current = true;
    setIsStoppingUnresumable(true);
    setConfirmStopArchiveJobId(null);
    setErrorMessage(null);
    try {
      const { job: stoppedJob } = await stopAndArchiveBookImportJob(activeJob.jobId);
      setIsStepping(false);
      isSteppingRef.current = false;
      setActiveJob(stoppedJob);
      const stoppedQueueItemId = activeJob.queueItemId || linkedQueueItemId;
      if (stoppedQueueItemId && !isReimportMode) {
        void updateImportQueueItem(stoppedQueueItemId, { status: "queued" }).catch(() => {});
      }
      void syncImportQueueFromCloud({ force: true });
      await refreshScratchJobs();
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to stop and archive import job.");
    } finally {
      if (mountedRef.current) setIsStoppingUnresumable(false);
    }
  };

  const handleOpenOrResumeDraft = async (draft: ClientImportJobSnapshot) => {
    setErrorMessage(null);
    setFirestoreSaveStatus("idle");
    try {
      const { job: fullJob, backgroundRunning } = await getBookImportJobWithMeta(draft.jobId);
      setActiveJob(fullJob);
      if (fullJob.status === "awaiting_review") {
        hydrateReviewFields(fullJob);
      } else if (fullJob.status === "completed") {
        setShowJobLogs(true);
      } else {
        void driveJobSteps(fullJob.jobId, backgroundRunning);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to load S3 scratch draft.");
    }
  };

  const handleDiscardDraft = async (jobId: string) => {
    setDiscardingJobId(jobId);
    setErrorMessage(null);
    try {
      pauseRequestedRef.current = true;
      await discardBookImportJob(jobId);
      const discardedQueueItemId =
        activeJob?.jobId === jobId ? activeJob.queueItemId || linkedQueueItemId : undefined;
      if (activeJob?.jobId === jobId) {
        setActiveJob(null);
      }
      if (discardedQueueItemId && !isReimportMode) {
        void updateImportQueueItem(discardedQueueItemId, { status: "queued" }).catch(() => {});
      }
      void syncImportQueueFromCloud({ force: true });
      setConfirmDiscardJobId(null);
      await refreshScratchJobs();
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to discard scratch draft.");
    } finally {
      setDiscardingJobId(null);
    }
  };

  const handleSearchArchives = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setErrorMessage(null);
    setIsSearching(true);
    try {
      let usedWebSearch = includeWebSearch;
      let res = await searchMultiArchiveBookSources(q, usedWebSearch);
      if (!usedWebSearch && res.results.length === 0) {
        // Automatically enable Google Search grounding and retry once when primary archives find nothing
        usedWebSearch = true;
        setIncludeWebSearch(true);
        res = await searchMultiArchiveBookSources(q, true);
      }
      setSearchResults(res.results);
      setArchiveCounts(res.archiveCounts);
      if (res.results.length === 0) {
        setErrorMessage(
          "No matching public-domain editions found across Standard Ebooks, Gutenberg, Wikisource, Internet Archive, or Google Search grounding. Try pasting a direct URL, uploading an EPUB/TXT, or using Editorial Adaptation.",
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Multi-archive book search failed.");
    } finally {
      setIsSearching(false);
    }
  };

  const handleResearchAdaptation = async () => {
    const cleanTitle = titleHint.trim();
    const cleanAuthor = authorHint.trim();
    if (!cleanTitle || !cleanAuthor) {
      setErrorMessage("Enter both Title and Author before running grounded adaptation research.");
      return;
    }
    setErrorMessage(null);
    setIsResearchingAdaptation(true);
    try {
      const research = await researchBookAdaptation({
        title: cleanTitle,
        author: cleanAuthor,
        year: yearHint.trim() || undefined,
        // Let the server auto-size chapter count to ~50% of the book's original page length
        desiredChapters:
          adaptationChapters !== ADAPTATION_BOUNDS.defaultChapters
            ? adaptationChapters
            : undefined,
      });
      setAdaptationResearch(research);
      if (research.title) setTitleHint(research.title);
      if (research.author) setAuthorHint(research.author);
      if (research.year) setYearHint(research.year);
      if (research.culture) setCulture(research.culture);
      if (research.recommendedChapters) {
        const clamped = Math.max(
          ADAPTATION_BOUNDS.minChapters,
          Math.min(ADAPTATION_BOUNDS.maxChapters, Math.round(research.recommendedChapters)),
        );
        setAdaptationChapters(clamped);
      }
      if (research.synopsisBrief) {
        setAdaptationSynopsis(research.synopsisBrief);
      }
      if (research.goodreadsRating != null) {
        setGoodreadsRatingInput(String(research.goodreadsRating));
      }
      if (research.goodreadsUrl) {
        setGoodreadsUrlInput(research.goodreadsUrl);
      }
      if (research.suggestedGreatestBooksScore != null) {
        setGreatestBooksScoreInput(String(research.suggestedGreatestBooksScore));
      }
      if (research.suggestedGreatestAuthorScore != null) {
        setGreatestAuthorScoreInput(String(research.suggestedGreatestAuthorScore));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to research adaptation material.");
    } finally {
      setIsResearchingAdaptation(false);
    }
  };

  const runAnalyze = async (payload: {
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
    recleanToken?: string;
    customCleaningOptions?: SourceCleaningOptions;
  }) => {
    setErrorMessage(null);
    const isReclean = Boolean(payload.recleanToken);
    if (isReclean) {
      setIsRecleaning(true);
    } else {
      setIsAnalyzing(true);
      setAnalysis(null);
      setFirestoreSaveStatus("idle");
    }
    try {
      const activeCleaning = payload.customCleaningOptions || cleaningOptions;
      const res = await analyzeBookForImport({
        sourceUrl: payload.sourceUrl,
        sourceUrls: payload.sourceUrls,
        rawText: payload.rawText,
        epubBase64: payload.epubBase64,
        fileName: payload.fileName,
        titleHint: payload.titleHint,
        authorHint: payload.authorHint,
        yearHint: payload.yearHint,
        adaptationMode: payload.adaptationMode,
        adaptationSynopsis: payload.adaptationSynopsis,
        adaptationChapters: payload.adaptationChapters,
        originalPageLength: payload.originalPageLength,
        recleanToken: payload.recleanToken,
        cleaningOptions: payload.adaptationMode ? undefined : activeCleaning,
        useAdaptiveSourceParser: isReimportMode ? reimportOptions.useAdaptiveSourceParser : true,
        reimportReason: isReimportMode ? reimportReason : null,
        reimportOptions: isReimportMode ? reimportOptions : undefined,
        options,
      });
      setAnalysis(res);
      if (res.cleaningOptions) {
        setCleaningOptions(res.cleaningOptions);
      }
      if (!isReclean) {
        // In Reimport Mode, preserve the existing book's canonical slug ID so we replace it in-place
        setNovelIdInput((prev) =>
          isReimportMode && reimportTargetNovelId
            ? reimportTargetNovelId
            : res.metrics.suggestedId || prev,
        );
        setTitleHint((prev) => (isReimportMode && prev.trim() ? prev : res.metrics.title));
        setAuthorHint((prev) => {
          const prevClean = prev.trim();
          const nextClean = (res.metrics.author || "").trim();
          if (prevClean && !isPlaceholderImportAuthor(prevClean)) {
            if (isReimportMode || isPlaceholderImportAuthor(nextClean)) {
              return prev;
            }
          }
          return nextClean || prev;
        });
        if (res.metrics.year && !isReimportMode) setYearHint(res.metrics.year);
        setGreatestBooksScoreInput((prev) =>
          prev ||
          (res.metrics.suggestedGreatestBooksScore != null
            ? String(res.metrics.suggestedGreatestBooksScore)
            : ""),
        );
        setGreatestAuthorScoreInput((prev) =>
          prev ||
          (res.metrics.suggestedGreatestAuthorScore != null
            ? String(res.metrics.suggestedGreatestAuthorScore)
            : ""),
        );
        setOptions((prev) => ({
          ...prev,
          bookMode:
            isReimportMode && preferredReimportBookMode
              ? preferredReimportBookMode
              : res.metrics.detectedBookMode,
          indexForSearch: prev.indexForSearch && res.capabilities.sqlReady,
          generateEmbeddings: prev.generateEmbeddings && res.capabilities.sqlReady,
          autoAssignVoices: prev.autoAssignVoices && res.capabilities.elevenLabsReady,
          castOriginalLanguageVoices:
            prev.castOriginalLanguageVoices !== false && res.capabilities.elevenLabsReady,
          maxChapters: null,
        }));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to analyze book source.");
    } finally {
      setIsAnalyzing(false);
      setIsRecleaning(false);
    }
  };

  const handleRecleanCurrentSource = () => {
    if (!analysis) return;
    void runAnalyze({
      recleanToken: analysis.analysisToken,
      titleHint: titleHint.trim() || analysis.metrics.title,
      authorHint: authorHint.trim() || analysis.metrics.author,
      yearHint: yearHint.trim() || analysis.metrics.year,
      customCleaningOptions: cleaningOptions,
    });
  };

  const handleSelectSearchResult = (book: DiscoveredBookSource) => {
    const resolvedAuthor =
      isPlaceholderImportAuthor(book.author) &&
      authorHint.trim() &&
      !isPlaceholderImportAuthor(authorHint)
        ? authorHint.trim()
        : book.author;
    setSourceUrl(book.textUrl);
    setTitleHint(book.title);
    setAuthorHint(resolvedAuthor);
    if (book.year) setYearHint(book.year);
    const defaultCleaning: SourceCleaningOptions = {
      stripFrontBackMatter: true,
      scrubOcrArtifacts: true,
      startMarker: "",
      endMarker: "",
    };
    setCleaningOptions(defaultCleaning);
    void runAnalyze({
      sourceUrl: book.textUrl,
      titleHint: book.title,
      authorHint: resolvedAuthor,
      yearHint: book.year || yearHint,
      customCleaningOptions: defaultCleaning,
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    if (file.size > 20 * 1024 * 1024) {
      setErrorMessage("File exceeds the 20 MB maximum upload size.");
      return;
    }
    setUploadedFileName(file.name);
    setUploadedFileSize(file.size);

    const isEpub = /\.epub$/i.test(file.name) || file.type === "application/epub+zip";
    const reader = new FileReader();
    reader.onload = () => {
      if (isEpub) {
        const result = typeof reader.result === "string" ? reader.result : "";
        const base64 = result.includes(",") ? result.split(",")[1] : result;
        setUploadedEpubBase64(base64);
        setPastedText("");
      } else {
        setPastedText(typeof reader.result === "string" ? reader.result : "");
        setUploadedEpubBase64(null);
      }
    };
    if (isEpub) {
      reader.readAsDataURL(file);
    } else {
      reader.readAsText(file, "utf-8");
    }
  };

  const parseOptionalInt = (raw: string, min: number, max: number): number | null => {
    const n = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return n;
  };

  const parseOptionalFloat = (raw: string, min: number, max: number): number | null => {
    const n = Number.parseFloat(raw.trim());
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return Number(n.toFixed(2));
  };

  const handleSearchOriginalLanguageSources = async () => {
    const queryTitle = (titleHint.trim() || analysis?.metrics.title || "").trim();
    if (!queryTitle) {
      setOrigLangSearchError("Enter or analyze a book title before searching original sources.");
      return;
    }
    setIsSearchingOrigLang(true);
    setOrigLangSearchError(null);
    try {
      const res = await searchOriginalLanguageSources({
        title: queryTitle,
        author: (authorHint.trim() || analysis?.metrics.author || "").trim() || undefined,
        year: (yearHint.trim() || analysis?.metrics.year || "").trim() || undefined,
        translatedBy: translatedByHint.trim() || undefined,
        languageCode: options.originalLanguageCode?.trim() || undefined,
        languageName: options.originalLanguageName?.trim() || undefined,
        includeWebSearch: true,
      });
      setOrigLangDetected(res.detected);
      setOrigLangCandidates(res.candidates);
      if (res.detected && !res.detected.isOriginallyEnglish) {
        setOptions((prev) => ({
          ...prev,
          originalLanguageCode: prev.originalLanguageCode || res.detected.languageCode,
          originalLanguageName: prev.originalLanguageName || res.detected.languageName,
          ...(prev.originalLanguageSourceUrl
            ? {}
            : res.candidates[0]
              ? {
                  originalLanguageSourceUrl: res.candidates[0].textUrl,
                  originalLanguageSourceLabel: res.candidates[0].sourceLabel,
                }
              : {}),
        }));
      }
    } catch (err: any) {
      setOrigLangSearchError(
        err?.message || "Failed to search authoritative original-language sources.",
      );
    } finally {
      setIsSearchingOrigLang(false);
    }
  };

  const existingLibraryConflict = useMemo(() => {
    if (isReimportMode) return null;
    const slug = novelIdInput.trim().toLowerCase();
    if (!slug) return null;
    return NOVELS_METADATA.find((n) => n.id.toLowerCase() === slug) || null;
  }, [isReimportMode, novelIdInput]);

  const handleStartImport = async () => {
    const isNativeOnlyReimport = Boolean(isReimportMode && reimportOptions.nativeLanguageOnly);
    if (!isNativeOnlyReimport && !analysis) return;
    setErrorMessage(null);
    setIsStartingJob(true);
    setFirestoreSaveStatus("idle");
    try {
      const targetNovelId =
        (isReimportMode && reimportTargetNovelId) ||
        novelIdInput.trim() ||
        analysis?.metrics.suggestedId ||
        "";
      if (!targetNovelId) {
        setErrorMessage("Missing target book ID for reimport.");
        return;
      }

      const effectiveOptions: ImportPipelineOptions = isNativeOnlyReimport
        ? {
            ...options,
            importOriginalLanguageText: true,
            castOriginalLanguageVoices: options.castOriginalLanguageVoices !== false,
            generateCover: false,
            runCoverCritic: false,
            generateSprites: false,
            autoAssignVoices: false,
            runValidationHarness: false,
            indexForSearch: false,
            generateEmbeddings: false,
            maxChapters: null,
          }
        : options;

      const job = await startBookImportJob({
        ...(isNativeOnlyReimport ? {} : { analysisToken: analysis!.analysisToken }),
        novelId: targetNovelId,
        title: titleHint.trim() || analysis?.metrics.title || targetNovelId,
        author: authorHint.trim() || analysis?.metrics.author || "Unknown Author",
        translatedBy: translatedByHint.trim() || undefined,
        year: yearHint.trim() || undefined,
        culture,
        greatestBooksScore: parseOptionalInt(greatestBooksScoreInput, 1, 100),
        greatestAuthorScore: parseOptionalInt(greatestAuthorScoreInput, 1, 100),
        goodreadsRating: parseOptionalFloat(goodreadsRatingInput, 0, 5),
        goodreadsUrl: goodreadsUrlInput.trim() || undefined,
        originalPageLength:
          effectiveOptions.bookMode === "editorial_adaptation"
            ? adaptationResearch?.originalPageLength ?? undefined
            : undefined,
        wikidataId: wikidataIdHint.trim() || undefined,
        openLibraryWorkId: openLibraryWorkIdHint.trim() || undefined,
        wikipediaUrl: wikipediaUrlHint.trim() || undefined,
        shortOverview: shortOverviewHint.trim() || undefined,
        isReimport: isReimportMode,
        reimportOptions: isReimportMode ? reimportOptions : undefined,
        queueItemId: !isReimportMode ? linkedQueueItemId || undefined : undefined,
        options: effectiveOptions,
      });
      setActiveJob(job);
      if (linkedQueueItemId && !isReimportMode) {
        void updateImportQueueItem(linkedQueueItemId, { status: "in_progress" }).catch(() => {});
      } else if (!isReimportMode) {
        void syncImportQueueFromCloud({ force: true });
      }
      await refreshScratchJobs();
      void driveJobSteps(job.jobId);
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to initialize S3 import job.");
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleSkipOriginalLanguage = async () => {
    if (!activeJob || isSkippingOriginalLanguage) return;
    setIsSkippingOriginalLanguage(true);
    setErrorMessage(null);
    setSkipOriginalLanguageNotice(null);
    try {
      const res = await skipOriginalLanguageImportJob(activeJob.jobId);
      setActiveJob(res.job);
      setSkipOriginalLanguageNotice(
        res.deferredUntilStepFinishes
          ? "Skip requested — native-language alignment will be skipped as soon as the current in-flight batch finishes."
          : res.advancedStage
            ? `Native-language alignment skipped — advanced to "${res.job.stage}".`
            : "Native-language alignment disabled for this import.",
      );
      void refreshScratchJobs();
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to skip native-language alignment.");
    } finally {
      setIsSkippingOriginalLanguage(false);
    }
  };

  const handleSaveReviewEdits = async (): Promise<ClientImportJobSnapshot | null> => {
    if (!activeJob) return null;
    setIsSavingReview(true);
    setErrorMessage(null);
    try {
      const hasOrigLangVoiceReview = Boolean(
        activeJob.reviewDraft?.originalLanguageCode &&
          activeJob.reviewDraft.originalLanguageCode !== "en",
      );
      const voiceOverrides = Object.entries(reviewVoices).map(([characterId, v]) => ({
        characterId,
        voiceId: v.voiceId,
        voiceName: v.voiceName,
        ...(hasOrigLangVoiceReview
          ? {
              originalLanguageVoiceId: v.originalLanguageVoiceId || "",
              originalLanguageVoiceName: v.originalLanguageVoiceName || "",
            }
          : {}),
      }));
      const updated = await updateImportReview(activeJob.jobId, {
        title: reviewTitle.trim(),
        author: reviewAuthor.trim(),
        translatedBy: reviewTranslatedBy.trim(),
        year: reviewYear.trim(),
        shortOverview: reviewShortOverview.trim(),
        description: reviewDescription.trim(),
        greatestBooksScore: parseOptionalInt(reviewBookScore, 1, 100),
        greatestAuthorScore: parseOptionalInt(reviewAuthorScore, 1, 100),
        goodreadsRating: parseOptionalFloat(reviewGrRating, 0, 5),
        goodreadsUrl: reviewGrUrl.trim(),
        wikidataId: reviewWikidataId.trim(),
        openLibraryWorkId: reviewOpenLibraryWorkId.trim(),
        wikipediaUrl: reviewWikipediaUrl.trim(),
        voiceOverrides,
      });
      setActiveJob(updated);
      hydrateReviewFields(updated);
      return updated;
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to save review edits.");
      return null;
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleRegenerateCover = async () => {
    if (!activeJob) return;
    setIsRegeneratingCover(true);
    setErrorMessage(null);
    try {
      // Save title/author edits first so regenerated cover spells any corrected title/author
      await handleSaveReviewEdits();
      const updated = await regenerateImportCover(activeJob.jobId, customCoverNote.trim());
      setActiveJob(updated);
      hydrateReviewFields(updated);
      setCustomCoverNote("");
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to regenerate cover.");
    } finally {
      setIsRegeneratingCover(false);
    }
  };

  const handleRegenerateSprite = async (charId: string) => {
    if (!activeJob) return;
    setRegeneratingSpriteCharId(charId);
    setErrorMessage(null);
    try {
      const updated = await regenerateImportSprite(activeJob.jobId, charId);
      setActiveJob(updated);
      hydrateReviewFields(updated);
    } catch (err: any) {
      setErrorMessage(err?.message || `Failed to regenerate sprite for ${charId}.`);
    } finally {
      setRegeneratingSpriteCharId(null);
    }
  };

  const handleApproveAndPublish = async () => {
    if (!activeJob) return;
    setIsPublishing(true);
    setErrorMessage(null);
    try {
      await handleSaveReviewEdits();
      const published = await publishBookImportJob(activeJob.jobId, {
        onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
          const sec = Math.max(1, Math.round(delayMs / 1000));
          setRetryNotice(
            `Publish hiccup (${reason}) — retrying in ${sec}s (attempt ${attempt}/${maxRetries})…`,
          );
        },
      });
      setRetryNotice(null);
      setActiveJob(published);
      await persistPublishedJobToFirestore(published);
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to publish book to library.");
    } finally {
      setRetryNotice(null);
      setIsPublishing(false);
    }
  };

  // Only surface an existing resumable draft if it belongs to THIS focused book
  const matchingBookDraft = useMemo(() => {
    if (activeJob) return null;
    const targetSlug = (reimportTargetNovelId || novelIdInput || "").trim().toLowerCase();
    const targetTitle = (analysis?.metrics?.title || titleHint || "").trim().toLowerCase();
    if (!targetSlug && !targetTitle) return null;
    return (
      scratchDrafts.find((d) => {
        if (targetSlug && d.novelId?.toLowerCase() === targetSlug) return true;
        if (targetTitle && d.title?.trim().toLowerCase() === targetTitle) return true;
        return false;
      }) || null
    );
  }, [activeJob, scratchDrafts, reimportTargetNovelId, novelIdInput, analysis?.metrics?.title, titleHint]);

  return (
    <div className="flex-1 flex flex-col space-y-5">

      {isReimportMode && reimportTargetNovelId && (
        <div className="p-4 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-300/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100 text-xs space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold flex flex-wrap items-center gap-2">
                  <span>
                    Reimport Harness · <span className="font-mono">{reimportTargetNovelId}</span>
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                    Asset-Preserving · Max {reimportLimits.maxSourceParseRetries} Parse /{" "}
                    {reimportLimits.maxChapterValidationRetries} Chapter Retries
                  </span>
                </div>
                {reimportReason && (
                  <p className="text-emerald-900/90 dark:text-emerald-200/90">
                    Audit finding: {reimportReason}
                  </p>
                )}
                <p className="text-[11px] text-emerald-800/85 dark:text-emerald-300/80">
                  Live readers stay undisturbed while the new text builds in S3 scratch. Verified
                  covers, bespoke thematic plates, character sprites, valid ElevenLabs voices, and
                  curated metadata are preserved automatically; stale audio &amp; scene overrides
                  are cleaned atomically on publish.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsReimportMode(false);
                setReimportTargetNovelId(null);
                setReimportReason(null);
                setPreferredReimportBookMode(null);
                setReimportSnapshot(null);
                setReimportOptions({ ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS });
                setOptions((prev) => ({
                  ...prev,
                  generateCover: true,
                  runCoverCritic: true,
                }));
              }}
              className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:underline shrink-0 cursor-pointer"
            >
              Exit Reimport
            </button>
          </div>

          {isLoadingReimportSnapshot ? (
            <div className="flex items-center gap-2 text-[11px] text-emerald-800 dark:text-emerald-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Auditing live S3 cover, thematic plates, sprites, voices &amp; stale caches...
            </div>
          ) : reimportSnapshotError ? (
            <div className="text-[11px] text-amber-800 dark:text-amber-300">
              Snapshot warning: {reimportSnapshotError}
            </div>
          ) : reimportSnapshot ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
              <div className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-emerald-200/80 dark:border-emerald-900/50">
                <div className="text-[10px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b]">
                  Cover &amp; Thumb
                </div>
                <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  {reimportSnapshot.cover.exists
                    ? `${Math.round(reimportSnapshot.cover.bytes / 1024)} KB`
                    : "Missing"}
                  {reimportSnapshot.cover.thumbnailExists ? " + Thumb" : ""}
                </div>
              </div>
              <div className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-emerald-200/80 dark:border-emerald-900/50">
                <div className="text-[10px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b]">
                  Bespoke Plates
                </div>
                <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  {reimportSnapshot.themes.bespokeThemeKeys.length} themes (
                  {reimportSnapshot.themes.s3FallbackPlateCount} S3)
                </div>
              </div>
              <div className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-emerald-200/80 dark:border-emerald-900/50">
                <div className="text-[10px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b]">
                  Sprites &amp; Cast
                </div>
                <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  {reimportSnapshot.characterAudit.spriteCharacterIds.length} sprites ·{" "}
                  {reimportSnapshot.characterCount} chars
                </div>
              </div>
              <div className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-emerald-200/80 dark:border-emerald-900/50">
                <div className="text-[10px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b]">
                  Valid Voices
                </div>
                <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  {reimportSnapshot.characterAudit.validVoiceCharacterIds.length} /{" "}
                  {reimportSnapshot.characterCount} valid
                </div>
              </div>
              <div className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-emerald-200/80 dark:border-emerald-900/50">
                <div className="text-[10px] uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b]">
                  Stale to Purge
                </div>
                <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  {reimportSnapshot.staleAssets.audioCount} audio ·{" "}
                  {reimportSnapshot.staleAssets.sceneBackgroundCount} scenes
                </div>
              </div>
            </div>
          ) : null}
          {reimportSnapshot?.metadataAudit.hasOriginalLanguageText && (
            <div className="text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>
                Existing verbatim original-language text:{" "}
                <strong>{reimportSnapshot.metadataAudit.originalLanguage || "Imported"}</strong>
                {" — enable Original Authored Language Text below to re-fetch & realign."}
              </span>
            </div>
          )}

          {/* Prominent Native-Language-Only (No Book Rework) Reimport Option */}
          <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-900/40 space-y-3">
            <label
              className={cn(
                "flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors",
                reimportOptions.nativeLanguageOnly
                  ? "bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-500 dark:border-emerald-700"
                  : "bg-[#decaa9]/80 dark:bg-[#191613] border-emerald-300/60 dark:border-emerald-900/50 hover:border-emerald-500/70",
              )}
            >
              <input
                type="checkbox"
                checked={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setReimportOptions((prev) =>
                    checked
                      ? {
                          ...prev,
                          nativeLanguageOnly: true,
                          preserveCover: true,
                          preserveThematicBackgrounds: true,
                          preserveSpritesAndCharacterIds: true,
                          preserveVoices: true,
                          preserveMetadata: true,
                          cleanStaleAudio: false,
                          cleanStaleSceneBackgrounds: false,
                          useAdaptiveSourceParser: false,
                        }
                      : {
                          ...prev,
                          nativeLanguageOnly: false,
                          cleanStaleAudio: true,
                          cleanStaleSceneBackgrounds: true,
                          useAdaptiveSourceParser: true,
                        },
                  );
                  if (checked) {
                    setOptions((prev) => ({
                      ...prev,
                      importOriginalLanguageText: true,
                      ...(reimportSnapshot?.metadataAudit.originalLanguageSourceUrl &&
                      !prev.originalLanguageSourceUrl
                        ? {
                            originalLanguageSourceUrl:
                              reimportSnapshot.metadataAudit.originalLanguageSourceUrl,
                            originalLanguageCode:
                              reimportSnapshot.metadataAudit.originalLanguageCode ||
                              prev.originalLanguageCode,
                            originalLanguageName:
                              reimportSnapshot.metadataAudit.originalLanguage ||
                              prev.originalLanguageName,
                          }
                        : {}),
                    }));
                  }
                }}
                className="mt-0.5 accent-emerald-700"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5 flex-wrap">
                  <Globe className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>Add Native Language Only (Do Not Rework Book)</span>
                </div>
                <p className="text-[11px] text-emerald-900/85 dark:text-emerald-300/85 mt-0.5">
                  Skips English source upload/analysis and leaves all existing chapters, scenes,
                  English text, metadata, cover, sprites, English voices, cached audio &amp;
                  backgrounds untouched. Only aligns verbatim original-language text (and optional
                  native-language voices) onto the existing book in S3.
                </p>
              </div>
            </label>

            {reimportOptions.nativeLanguageOnly && !activeJob && (
              <div className="p-3.5 rounded-lg bg-[#decaa9] dark:bg-[#1b1713] border border-[#96784e] dark:border-[#3a2f24] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b] mb-1">
                      Original Language (Optional)
                    </label>
                    <select
                      value={options.originalLanguageCode || ""}
                      onChange={(e) => {
                        const code = e.target.value;
                        const labelMap: Record<string, string> = {
                          "": "",
                          fr: "French",
                          es: "Spanish",
                          de: "German",
                          it: "Italian",
                          pt: "Portuguese",
                          ru: "Russian",
                          uk: "Ukrainian",
                          ja: "Japanese",
                          zh: "Chinese",
                          ko: "Korean",
                          ar: "Arabic",
                          he: "Hebrew",
                          arc: "Aramaic",
                          pi: "Pali",
                          grc: "Ancient Greek",
                          la: "Latin",
                          sa: "Sanskrit",
                          no: "Norwegian",
                          sv: "Swedish",
                          pl: "Polish",
                        };
                        setOptions((o) => ({
                          ...o,
                          originalLanguageCode: code,
                          originalLanguageName: labelMap[code] || "",
                        }));
                      }}
                      className="w-full h-8 px-2 rounded bg-[#ede1cc] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                    >
                      <option value="">Auto-detect original language</option>
                      <option value="fr">French (Français)</option>
                      <option value="es">Spanish (Español)</option>
                      <option value="de">German (Deutsch)</option>
                      <option value="it">Italian (Italiano)</option>
                      <option value="pt">Portuguese (Português)</option>
                      <option value="ru">Russian (Русский)</option>
                      <option value="uk">Ukrainian (Українська)</option>
                      <option value="ja">Japanese (日本語)</option>
                      <option value="zh">Chinese / Classical Chinese (中文)</option>
                      <option value="ko">Korean (한국어)</option>
                      <option value="ar">Arabic (العربية)</option>
                      <option value="he">Hebrew (עברית)</option>
                      <option value="arc">Aramaic (ארמית)</option>
                      <option value="pi">Pali (Pāli)</option>
                      <option value="grc">Ancient Greek (Ἑλληνική)</option>
                      <option value="la">Latin (Latina)</option>
                      <option value="sa">Sanskrit (संस्कृतम्)</option>
                      <option value="no">Norwegian (Norsk)</option>
                      <option value="sv">Swedish (Svenska)</option>
                      <option value="pl">Polish (Polski)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b] mb-1">
                      Authoritative Verbatim Source URL (Leave Blank to Auto-Discover)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="url"
                        value={options.originalLanguageSourceUrl || ""}
                        onChange={(e) =>
                          setOptions((o) => ({
                            ...o,
                            originalLanguageSourceUrl: e.target.value,
                            originalLanguageSourceLabel: e.target.value
                              ? o.originalLanguageSourceLabel
                              : "",
                          }))
                        }
                        placeholder="https://fr.wikisource.org/wiki/... or https://www.gutenberg.org/..."
                        className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#ede1cc] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSearchingOrigLang}
                        onClick={() => void handleSearchOriginalLanguageSources()}
                        className="h-8 px-2.5 text-xs shrink-0 border-[#8b7355] text-[#21150c] dark:text-[#f5efe6]"
                      >
                        {isSearchingOrigLang ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                        ) : (
                          <Search className="w-3.5 h-3.5 mr-1" />
                        )}
                        Find Source
                      </Button>
                    </div>
                  </div>
                </div>

                {origLangSearchError && (
                  <div className="text-[11px] text-red-700 dark:text-red-300">
                    {origLangSearchError}
                  </div>
                )}

                {origLangDetected && (
                  <div className="text-[11px] text-[#5c4d3c] dark:text-[#b8afa2]">
                    {origLangDetected.isOriginallyEnglish ? (
                      <span>
                        Detected original authored language: <strong>English</strong> — unless you
                        provide an explicit non-English source URL, this work has no separate native
                        edition.
                      </span>
                    ) : (
                      <span>
                        Detected: <strong>{origLangDetected.languageName}</strong> (
                        <code>{origLangDetected.languageCode}</code>) · Native title:{" "}
                        <strong>{origLangDetected.originalTitle}</strong>
                      </span>
                    )}
                  </div>
                )}

                {origLangCandidates.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {origLangCandidates.map((cand) => {
                      const isSelected = options.originalLanguageSourceUrl === cand.textUrl;
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() =>
                            setOptions((o) => ({
                              ...o,
                              originalLanguageCode: cand.languageCode,
                              originalLanguageName: cand.languageName,
                              originalLanguageSourceUrl: cand.textUrl,
                              originalLanguageSourceLabel: cand.sourceLabel,
                            }))
                          }
                          className={cn(
                            "w-full text-left p-2 rounded border transition-colors text-[11px] cursor-pointer",
                            isSelected
                              ? "bg-[#cbb48f]/70 dark:bg-amber-950/40 border-amber-600 dark:border-amber-500"
                              : "bg-[#ede1cc]/70 dark:bg-[#141210] border-[#c5b095] dark:border-[#2e261f] hover:border-[#8b7355]",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#21150c] dark:text-[#f5efe6] truncate">
                              {cand.title}
                            </span>
                            <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-900/15 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200">
                              {cand.qualityBadge}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#6b5d4d] dark:text-[#9c8f7f] truncate mt-0.5">
                            {cand.textUrl}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={options.castOriginalLanguageVoices !== false}
                        onChange={(e) =>
                          setOptions((o) => ({
                            ...o,
                            castOriginalLanguageVoices: e.target.checked,
                          }))
                        }
                        className="accent-emerald-700"
                      />
                      <span className="font-medium text-[#21150c] dark:text-[#f5efe6] inline-flex items-center gap-1">
                        <Mic className="w-3.5 h-3.5 text-[#8b7355]" />
                        Cast Native-Language Voices
                        {(reimportSnapshot?.characterAudit.originalLanguageVoiceCount || 0) > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/15 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200">
                            {reimportSnapshot?.characterAudit.originalLanguageVoiceCount} existing
                          </span>
                        )}
                      </span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={options.pauseForReview}
                        onChange={(e) =>
                          setOptions((o) => ({
                            ...o,
                            pauseForReview: e.target.checked,
                          }))
                        }
                        className="accent-emerald-700"
                      />
                      <span className="font-medium text-[#21150c] dark:text-[#f5efe6]">
                        Pause for Review Gate
                      </span>
                    </label>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={isStartingJob || !reimportTargetNovelId}
                    onClick={() => void handleStartImport()}
                    className="h-8 px-4 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    {isStartingJob ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                        Loading Existing Book...
                      </>
                    ) : (
                      <>
                        <Globe className="w-3.5 h-3.5 mr-1.5" />
                        Add Native Language Only
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div
            className={cn(
              "grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-emerald-200/70 dark:border-emerald-900/40 text-[11px]",
              reimportOptions.nativeLanguageOnly && "opacity-55 pointer-events-none",
            )}
          >
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.preserveCover}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setReimportOptions((prev) => ({ ...prev, preserveCover: checked }));
                  if (reimportSnapshot?.cover.exists) {
                    setOptions((prev) => ({
                      ...prev,
                      generateCover: !checked,
                      runCoverCritic: !checked,
                    }));
                  }
                }}
                className="accent-emerald-700"
              />
              <span>Preserve Cover &amp; Thumb</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.preserveThematicBackgrounds}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({
                    ...prev,
                    preserveThematicBackgrounds: e.target.checked,
                  }))
                }
                className="accent-emerald-700"
              />
              <span>Preserve Bespoke Plates</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.preserveSpritesAndCharacterIds}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({
                    ...prev,
                    preserveSpritesAndCharacterIds: e.target.checked,
                  }))
                }
                className="accent-emerald-700"
              />
              <span>Preserve Sprites &amp; IDs</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.preserveVoices}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({ ...prev, preserveVoices: e.target.checked }))
                }
                className="accent-emerald-700"
              />
              <span>Preserve Valid Voices</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.preserveMetadata}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({ ...prev, preserveMetadata: e.target.checked }))
                }
                className="accent-emerald-700"
              />
              <span>Preserve Curated Metadata</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.useAdaptiveSourceParser}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({
                    ...prev,
                    useAdaptiveSourceParser: e.target.checked,
                  }))
                }
                className="accent-emerald-700"
              />
              <span>Adaptive Source Parser</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.cleanStaleAudio}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({ ...prev, cleanStaleAudio: e.target.checked }))
                }
                className="accent-emerald-700"
              />
              <span>Clean Stale Audio</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reimportOptions.cleanStaleSceneBackgrounds}
                disabled={Boolean(reimportOptions.nativeLanguageOnly)}
                onChange={(e) =>
                  setReimportOptions((prev) => ({
                    ...prev,
                    cleanStaleSceneBackgrounds: e.target.checked,
                  }))
                }
                className="accent-emerald-700"
              />
              <span>Clean Scene Overrides</span>
            </label>
          </div>
        </div>
      )}

      {retryNotice && (
        <div className="p-3.5 rounded-lg bg-[#d5bb90] dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
          <span className="flex-1">{retryNotice}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-500 hover:text-red-700 dark:hover:text-red-200 text-xs font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Focused single-book resumable draft notice (only shown if a draft exists for THIS book) */}
      {matchingBookDraft && (
        <div className="bg-[#d5bb90]/70 dark:bg-amber-950/20 border border-amber-300/70 dark:border-amber-800/50 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <RefreshCw className="w-3.5 h-3.5 text-amber-800 dark:text-amber-300 shrink-0" />
              <span className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                Unfinished draft found for this book
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#bc9f75] dark:bg-[#2d251d] text-[#4a3f32] dark:text-[#d5c8b6]">
                {matchingBookDraft.progressPercent}% ·{" "}
                {matchingBookDraft.lastResumableStage || matchingBookDraft.stage}
              </span>
            </div>
            <div className="text-[11px] text-[#5e5143] dark:text-[#b3a594]">
              {matchingBookDraft.completedChapters}/{matchingBookDraft.totalChapters} chapters saved
              {" · "}
              {formatUsd(matchingBookDraft.actualCostUsd)} spent
              {matchingBookDraft.error
                ? ` · Last error: ${matchingBookDraft.error.slice(0, 100)}`
                : ""}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              onClick={() => void handleOpenOrResumeDraft(matchingBookDraft)}
              className="h-7 text-xs bg-[#8b7355] hover:bg-[#735e44] text-white"
            >
              {matchingBookDraft.status === "awaiting_review" ? (
                <>
                  <Eye className="w-3 h-3 mr-1" />
                  Review &amp; Publish
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 mr-1" />
                  Resume Draft
                </>
              )}
            </Button>
            {confirmDiscardJobId === matchingBookDraft.jobId ? (
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  disabled={discardingJobId === matchingBookDraft.jobId}
                  onClick={() => void handleDiscardDraft(matchingBookDraft.jobId)}
                  className="h-7 text-[11px] bg-red-600 hover:bg-red-700 text-white"
                >
                  {discardingJobId === matchingBookDraft.jobId ? "Deleting..." : "Confirm"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDiscardJobId(null)}
                  className="h-7 text-[11px]"
                >
                  Keep
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmDiscardJobId(matchingBookDraft.jobId)}
                className="h-7 text-xs text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/50"
              >
                <Trash2 className="w-3 h-3 mr-1" />
                Discard
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Active Import Progress, Resumable Controls & Pre-Publish Review Gate */}
      {activeJob && (
        <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#c5b095] dark:border-[#4b3e30] rounded-lg p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {isStepping ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600 dark:text-amber-400 shrink-0" />
                ) : activeJob.status === "completed" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : activeJob.status === "awaiting_review" ? (
                  <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <h4 className="font-serif font-bold text-base text-[#21150c] dark:text-[#f5efe6] truncate">
                  {activeJob.title}
                </h4>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#bc9f75] dark:bg-[#2d251d] text-[#6b5d4d] dark:text-[#b8aa98]">
                  {activeJob.novelId}
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#8b7355]/15 text-[#6b5335] dark:text-[#d4b88c]">
                  {BOOK_MODE_META[activeJob.options.bookMode]?.label || activeJob.options.bookMode}
                </span>
              </div>
              <p className="text-xs text-[#6b5d4d] dark:text-[#a89b8b]">
                {activeJob.stageLabel}
                {activeJob.totalChapters > 0 && activeJob.stage === "unabridged"
                  ? ` · ${activeJob.completedChapters}/${activeJob.totalChapters} chapters checkpointed`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {isStepping && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPausingJob}
                  onClick={handlePauseJob}
                  className="h-8 text-xs border-amber-400 text-amber-800 dark:text-amber-200"
                >
                  <Pause className="w-3 h-3 mr-1.5" />
                  {isPausingJob ? "Pausing..." : "Pause (Keep Checkpoints)"}
                </Button>
              )}
              {!isStepping &&
                activeJob.hasScratchCheckpoint &&
                !activeJob.unresumable &&
                activeJob.status !== "awaiting_review" &&
                activeJob.status !== "completed" && (
                  <Button
                    size="sm"
                    onClick={() => void driveJobSteps(activeJob.jobId)}
                    className="h-8 text-xs bg-[#8b7355] hover:bg-[#735e44] text-white"
                  >
                    <Play className="w-3 h-3 mr-1.5" />
                    Resume from Checkpoint
                  </Button>
                )}
              {activeJob.status !== "completed" && !activeJob.unresumable && (
                confirmStopArchiveJobId === activeJob.jobId ? (
                  <div className="inline-flex items-center gap-1.5">
                    <Button
                      size="sm"
                      disabled={isStoppingUnresumable}
                      onClick={() => void handleStopAndArchiveJob()}
                      className="h-8 text-xs bg-rose-700 hover:bg-rose-800 text-white"
                    >
                      {isStoppingUnresumable ? (
                        <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                      ) : (
                        <Ban className="w-3 h-3 mr-1.5" />
                      )}
                      Confirm Stop &amp; Archive
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isStoppingUnresumable}
                      onClick={() => setConfirmStopArchiveJobId(null)}
                      className="h-8 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isStoppingUnresumable}
                    onClick={() => setConfirmStopArchiveJobId(activeJob.jobId)}
                    title="Permanently stop this import job, mark it unresumable, and automatically archive it"
                    className="h-8 text-xs border-rose-400 text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    <Ban className="w-3 h-3 mr-1.5" />
                    Stop &amp; Archive
                  </Button>
                )
              )}
              {activeJob.status === "completed" && onOpenNovel && (
                <Button
                  size="sm"
                  onClick={() => onOpenNovel(activeJob.novelId)}
                  className="h-8 text-xs bg-[#8b7355] hover:bg-[#735e44] text-white"
                >
                  <BookOpen className="w-3.5 h-3.5 mr-1.5" />
                  Open Book in Reader
                </Button>
              )}
              {!isStepping && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActiveJob(null);
                    if (activeJob.status === "completed") {
                      setAnalysis(null);
                      setAdaptationResearch(null);
                      setTitleHint("");
                      setAuthorHint("");
                      setYearHint("");
                      setNovelIdInput("");
                      setSearchQuery("");
                      setSearchResults([]);
                      setIsReimportMode(false);
                      setReimportTargetNovelId(null);
                      setReimportReason(null);
                      setLinkedQueueItemId(null);
                    }
                  }}
                  className="h-8 text-xs"
                >
                  {activeJob.status === "completed" ? "Import Another Book" : "Back to Source"}
                </Button>
              )}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full bg-[#e8dec9] dark:bg-[#141210] overflow-hidden">
              <div
                className={cn(
                  "h-full transition-all duration-300 rounded-full",
                  activeJob.status === "failed"
                    ? "bg-red-500"
                    : activeJob.status === "completed"
                      ? "bg-emerald-500"
                      : activeJob.status === "awaiting_review"
                        ? "bg-amber-500"
                        : "bg-[#8b7355] dark:bg-[#c9a87c]",
                )}
                style={{ width: `${Math.max(2, activeJob.progressPercent)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#6b5d4d] dark:text-[#a89b8b]">
              <span>{activeJob.progressPercent}% complete</span>
              <span>
                Live spend:{" "}
                <strong className="font-mono text-[#21150c] dark:text-[#f5efe6]">
                  {formatUsd(activeJob.actualCostUsd)}
                </strong>{" "}
                / est. {formatUsd(activeJob.estimate.expectedUsd)}
              </span>
            </div>
          </div>

          {(activeJob.options.importOriginalLanguageText ||
            activeJob.originalLanguageStatus === "skipped_by_admin") && (
            <div className="p-2.5 rounded-md bg-[#decaa9]/80 dark:bg-[#191613] border border-[#c5b095] dark:border-[#352c23] text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                <span className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                  Original Language Verbatim Text:
                </span>
                <span className="text-[#5c4d3c] dark:text-[#b8afa2]">
                  {activeJob.originalLanguageStatus === "skipped_english"
                    ? "Skipped (originally authored in English)"
                    : activeJob.originalLanguageStatus === "skipped_by_admin"
                      ? "Skipped by admin"
                      : activeJob.originalLanguageStatus === "source_not_found"
                        ? `Unavailable (${activeJob.originalLanguage || "source not found"})`
                        : activeJob.originalLanguageStatus === "imported"
                          ? `${activeJob.originalLanguage || "Original"} · ${activeJob.originalLanguageAlignedLines ?? 0}/${activeJob.originalLanguageTotalLines ?? 0} passages aligned`
                          : activeJob.originalLanguage
                            ? `${activeJob.originalLanguage} (${activeJob.originalLanguageCompletedChapters ?? 0}/${activeJob.totalChapters} ch)`
                            : "Queued for authoritative source lookup"}
                  {(activeJob.originalLanguageVoicesAssigned || 0) > 0
                    ? ` · ${activeJob.originalLanguageVoicesAssigned} ${activeJob.originalLanguage || activeJob.originalLanguageCode} voices cast`
                    : ""}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeJob.options.importOriginalLanguageText &&
                  !activeJob.nativeLanguageOnly &&
                  activeJob.status !== "completed" &&
                  activeJob.status !== "awaiting_review" &&
                  activeJob.originalLanguageStatus !== "imported" &&
                  activeJob.originalLanguageStatus !== "skipped_english" &&
                  activeJob.originalLanguageStatus !== "skipped_by_admin" &&
                  activeJob.originalLanguageStatus !== "source_not_found" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSkippingOriginalLanguage}
                      onClick={() => void handleSkipOriginalLanguage()}
                      className="h-7 px-2.5 text-[11px] border-[#96784e] dark:border-[#4b3e31] hover:bg-[#d5bf9b] dark:hover:bg-[#2a231c]"
                    >
                      {isSkippingOriginalLanguage ? (
                        <Loader2 className="w-3 h-3 animate-spin mr-1" />
                      ) : (
                        <Ban className="w-3 h-3 mr-1" />
                      )}
                      Skip Native Alignment
                    </Button>
                  )}
                {activeJob.originalLanguageSourceUrl &&
                  /^https?:\/\//i.test(activeJob.originalLanguageSourceUrl) && (
                    <a
                      href={activeJob.originalLanguageSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8b7355] dark:text-[#d4b88c] hover:underline shrink-0"
                    >
                      <span>{activeJob.originalLanguageSourceLabel || "Authoritative Source"}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
              </div>
            </div>
          )}

          {skipOriginalLanguageNotice && (
            <div className="px-2.5 py-1.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>{skipOriginalLanguageNotice}</span>
              <button
                type="button"
                onClick={() => setSkipOriginalLanguageNotice(null)}
                className="text-[11px] underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Live Token & Cloud Usage Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded bg-[#decaa9]/70 dark:bg-[#191613] border border-[#e5dac8] dark:border-[#2e261f]">
              <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                Input Tokens
              </div>
              <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6] mt-0.5">
                {formatCompactNumber(activeJob.actualUsage.textInputTokens)}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#decaa9]/70 dark:bg-[#191613] border border-[#e5dac8] dark:border-[#2e261f]">
              <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                Output + Thinking
              </div>
              <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6] mt-0.5">
                {formatCompactNumber(
                  activeJob.actualUsage.textOutputTokens +
                    activeJob.actualUsage.textThinkingTokens,
                )}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#decaa9]/70 dark:bg-[#191613] border border-[#e5dac8] dark:border-[#2e261f]">
              <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                S3 Checkpoints
              </div>
              <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6] mt-0.5">
                {activeJob.actualUsage.s3PutCount} PUTs ·{" "}
                {activeJob.actualUsage.s3BytesUploaded > 0
                  ? `${Math.max(1, Math.round(activeJob.actualUsage.s3BytesUploaded / 1024))} KB`
                  : "0 KB"}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#decaa9]/70 dark:bg-[#191613] border border-[#e5dac8] dark:border-[#2e261f]">
              <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                Firebase Catalog
              </div>
              <div className="font-semibold text-[#21150c] dark:text-[#f5efe6] mt-0.5">
                {firestoreSaveStatus === "saved"
                  ? "Synced"
                  : firestoreSaveStatus === "saving"
                    ? "Saving..."
                    : firestoreSaveStatus === "error"
                      ? "Sync failed"
                      : activeJob.status === "awaiting_review"
                        ? "Awaiting Approval"
                        : "Pending"}
              </div>
            </div>
          </div>

          {/* PRE-PUBLISH REVIEW GATE */}
          {activeJob.status === "awaiting_review" && activeJob.reviewDraft && (
            <div className="border-t border-[#96784e] dark:border-[#3a2f24] pt-4 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h5 className="font-serif font-bold text-base text-[#21150c] dark:text-[#f5efe6] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    Pre-Publish Review Gate
                  </h5>
                  <p className="text-xs text-[#6b5d4d] dark:text-[#a89b8b]">
                    Inspect validation results, cover art, ranking scores, and voice assignments
                    before promoting this draft from S3 scratch to production.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isSavingReview || isPublishing}
                    onClick={() => void handleSaveReviewEdits()}
                    className="h-8 text-xs"
                  >
                    {isSavingReview ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    Save Draft Edits
                  </Button>
                  <Button
                    size="sm"
                    disabled={isPublishing || isRegeneratingCover}
                    onClick={() => void handleApproveAndPublish()}
                    className="h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    {isPublishing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Rocket className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {isPublishing ? "Publishing Atomically..." : "Approve & Publish to Library"}
                  </Button>
                </div>
              </div>

              {/* Validation Harness Report */}
              {activeJob.reviewDraft.validationReport && (
                <div
                  className={cn(
                    "p-3.5 rounded-lg border text-xs space-y-2",
                    activeJob.reviewDraft.validationReport.passed
                      ? "bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200"
                      : "bg-[#d5bb90]/80 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-200",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-semibold flex items-center gap-1.5">
                      {activeJob.reviewDraft.validationReport.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      )}
                      Validation Harness:{" "}
                      {activeJob.reviewDraft.validationReport.passed
                        ? "PASSED"
                        : `${activeJob.reviewDraft.validationReport.totalErrors} Error(s)`}
                      {activeJob.reviewDraft.validationReport.totalWarnings > 0
                        ? ` · ${activeJob.reviewDraft.validationReport.totalWarnings} Warning(s)`
                        : ""}
                    </div>
                    {activeJob.reviewDraft.validationReport.repairedChapterIds.length > 0 && (
                      <span className="text-[11px] font-mono">
                        Auto-repaired ch:{" "}
                        {activeJob.reviewDraft.validationReport.repairedChapterIds.join(", ")} (
                        {activeJob.reviewDraft.validationReport.repairRoundsUsed} round
                        {activeJob.reviewDraft.validationReport.repairRoundsUsed === 1 ? "" : "s"})
                      </span>
                    )}
                  </div>
                  {activeJob.reviewDraft.validationReport.issues.length > 0 && (
                    <div className="max-h-44 overflow-y-auto space-y-1.5 text-[11px] custom-scrollbar">
                      {activeJob.reviewDraft.validationReport.issues.slice(0, 40).map((iss, i) => {
                        const paramPairs = Object.entries(iss.params || {}).filter(
                          ([, v]) => v !== undefined && v !== null && v !== "",
                        );
                        return (
                          <div key={i} className="space-y-0.5">
                            <div className="flex items-start gap-1.5 flex-wrap">
                              <span className="font-mono uppercase text-[10px] opacity-80 shrink-0">
                                [{iss.severity}]
                              </span>
                              <span className="font-mono text-[10px] px-1 rounded bg-black/5 dark:bg-[#decaa9]/10 shrink-0">
                                {iss.code}
                              </span>
                              <span>{iss.message}</span>
                            </div>
                            {paramPairs.length > 0 && (
                              <div className="pl-4 flex items-center gap-1 flex-wrap">
                                {paramPairs.map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="font-mono text-[9.5px] px-1 py-0.2 rounded bg-black/5 dark:bg-[#decaa9]/10 opacity-85"
                                  >
                                    {k}={Array.isArray(v) ? `[${v.join(",")}]` : String(v)}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Cover Preview + Vision Critic & Editable Metadata Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Cover Preview + Regenerate */}
                <div className="p-3.5 rounded-lg bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#8b7355]" />
                      Cover Candidate (v{activeJob.reviewDraft.coverRevision})
                    </span>
                    {activeJob.reviewDraft.coverCritic && (
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase",
                          activeJob.reviewDraft.coverCritic.passed
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                        )}
                      >
                        {activeJob.reviewDraft.coverCritic.actionTaken.replace("_", " ")}
                      </span>
                    )}
                  </div>

                  <div className="aspect-[2/3] w-full max-w-[200px] mx-auto rounded-md overflow-hidden border border-[#96784e] dark:border-[#352c23] bg-[#bc9f75] dark:bg-[#120f0d] flex items-center justify-center">
                    {coverPreviewUrl ? (
                      <img
                        src={coverPreviewUrl}
                        alt={`Cover draft for ${reviewTitle}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[11px] text-[#7a6b5a] px-3 text-center">
                        No cover generated yet
                      </span>
                    )}
                  </div>

                  {activeJob.reviewDraft.coverCritic?.feedback && (
                    <p className="text-[11px] text-[#6b5d4d] dark:text-[#a89b8b] leading-snug">
                      <strong>Vision QA:</strong> {activeJob.reviewDraft.coverCritic.feedback}
                    </p>
                  )}

                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={customCoverNote}
                      onChange={(e) => setCustomCoverNote(e.target.value)}
                      placeholder="Optional visual tweak (e.g. darker sea, gold serif title)..."
                      className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isRegeneratingCover || isPublishing}
                      onClick={() => void handleRegenerateCover()}
                      className="w-full h-8 text-xs"
                    >
                      {isRegeneratingCover ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                      )}
                      {isRegeneratingCover ? "Regenerating & Auditing..." : "Regenerate Cover"}
                    </Button>
                  </div>
                </div>

                {/* Metadata, Scores & Goodreads */}
                <div className="lg:col-span-2 p-3.5 rounded-lg bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        value={reviewTitle}
                        onChange={(e) => setReviewTitle(e.target.value)}
                        className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Year
                      </label>
                      <input
                        type="text"
                        value={reviewYear}
                        onChange={(e) => setReviewYear(e.target.value)}
                        className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Author
                      </label>
                      <input
                        type="text"
                        value={reviewAuthor}
                        onChange={(e) => setReviewAuthor(e.target.value)}
                        className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Short Overview (10–15 words)
                      </label>
                      <input
                        type="text"
                        value={reviewShortOverview}
                        onChange={(e) => setReviewShortOverview(e.target.value)}
                        className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                      Catalog Description
                    </label>
                    <textarea
                      rows={2}
                      value={reviewDescription}
                      onChange={(e) => setReviewDescription(e.target.value)}
                      className="w-full p-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Greatest Books (1–100)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={reviewBookScore}
                        onChange={(e) => setReviewBookScore(e.target.value)}
                        placeholder="e.g. 88"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Greatest Author (1–100)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={reviewAuthorScore}
                        onChange={(e) => setReviewAuthorScore(e.target.value)}
                        placeholder="e.g. 92"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Goodreads (0–5)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={5}
                        value={reviewGrRating}
                        onChange={(e) => setReviewGrRating(e.target.value)}
                        placeholder="4.12"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Goodreads URL
                      </label>
                      <input
                        type="url"
                        value={reviewGrUrl}
                        onChange={(e) => setReviewGrUrl(e.target.value)}
                        placeholder="https://goodreads.com/..."
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                  </div>

                  {/* Edition Translator & Work Authority IDs */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Translated By
                      </label>
                      <input
                        type="text"
                        value={reviewTranslatedBy}
                        onChange={(e) => setReviewTranslatedBy(e.target.value)}
                        placeholder="e.g. Constance Garnett"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Wikidata ID
                      </label>
                      <input
                        type="text"
                        value={reviewWikidataId}
                        onChange={(e) => setReviewWikidataId(e.target.value)}
                        placeholder="e.g. Q214371"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Open Library Work ID
                      </label>
                      <input
                        type="text"
                        value={reviewOpenLibraryWorkId}
                        onChange={(e) => setReviewOpenLibraryWorkId(e.target.value)}
                        placeholder="e.g. OL468431W"
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Wikipedia URL
                      </label>
                      <input
                        type="url"
                        value={reviewWikipediaUrl}
                        onChange={(e) => setReviewWikipediaUrl(e.target.value)}
                        placeholder="https://en.wikipedia.org/wiki/..."
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                  </div>

                  {/* Character Sprites & Voice Cast Audit */}
                  {activeJob.reviewDraft.characters.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                          <Mic className="w-3.5 h-3.5 text-[#8b7355]" />
                          Cast Sprites &amp; Voices ({activeJob.reviewDraft.characters.length})
                          {((activeJob.reviewDraft.spritesGeneratedCount || 0) > 0 ||
                            (activeJob.reviewDraft.spritesPreservedCount || 0) > 0) && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#f4efe4] dark:bg-[#2a241d] text-[#6b5d4d] dark:text-[#b7aa99]">
                              {activeJob.reviewDraft.spritesGeneratedCount || 0} staged
                              {(activeJob.reviewDraft.spritesPreservedCount || 0) > 0
                                ? ` · ${activeJob.reviewDraft.spritesPreservedCount} preserved`
                                : ""}
                            </span>
                          )}
                        </span>
                        <div className="flex flex-col items-end gap-0.5 max-w-[65%]">
                          {activeJob.reviewDraft.voiceAuditSummary && (
                            <span className="text-[11px] text-[#6b5d4d] dark:text-[#a89b8b] truncate max-w-full">
                              {activeJob.reviewDraft.voiceAuditSummary}
                            </span>
                          )}
                          {activeJob.reviewDraft.originalLanguageVoiceAuditSummary && (
                            <span className="text-[11px] text-emerald-800 dark:text-emerald-300 truncate max-w-full">
                              {activeJob.reviewDraft.originalLanguageVoiceAuditSummary}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#ebe3d4] dark:divide-[#2e261f] border border-[#e0d4c0] dark:border-[#2e261f] rounded custom-scrollbar">
                        {activeJob.reviewDraft.characters.map((ch) => {
                          const entry = reviewVoices[ch.id] || {
                            voiceId: ch.voiceId || "",
                            voiceName: ch.voiceName || "",
                            originalLanguageVoiceId: ch.originalLanguageVoiceId || "",
                            originalLanguageVoiceName: ch.originalLanguageVoiceName || "",
                          };
                          const showOrigLangVoiceRow = Boolean(
                            activeJob.reviewDraft?.originalLanguageCode &&
                              activeJob.reviewDraft.originalLanguageCode !== "en" &&
                              (activeJob.options.importOriginalLanguageText ||
                                entry.originalLanguageVoiceId ||
                                ch.originalLanguageVoiceId),
                          );
                          const origLangLabel =
                            activeJob.reviewDraft?.originalLanguage ||
                            activeJob.reviewDraft?.originalLanguageCode?.toUpperCase() ||
                            "Original";
                          const spriteUrl = spritePreviewUrls[ch.id];
                          const isNarrator = ch.id === "narrator";
                          const isRegenThis = regeneratingSpriteCharId === ch.id;
                          return (
                            <div
                              key={ch.id}
                              className="px-2.5 py-1.5 space-y-1.5 text-xs"
                            >
                              <div className="grid grid-cols-12 gap-2 items-center">
                                <div className="col-span-5 flex items-center gap-2 min-w-0">
                                  {!isNarrator && (
                                    <div className="w-8 h-10 rounded overflow-hidden shrink-0 border border-[#96784e] dark:border-[#352c23] bg-[#f4efe4] dark:bg-[#211c18] flex items-center justify-center">
                                      {spriteUrl ? (
                                        <img
                                          src={spriteUrl}
                                          alt={ch.name}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <span className="text-[10px] font-bold text-[#8b7355]">
                                          {ch.name.slice(0, 1).toUpperCase()}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate">
                                      <span className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                                        {ch.name}
                                      </span>{" "}
                                      <span className="text-[10px] text-[#8b7355]">
                                        ({ch.gender[0].toUpperCase()})
                                      </span>
                                    </div>
                                    {!isNarrator && (
                                      <div className="flex items-center gap-1.5 mt-0.5">
                                        <span
                                          className={cn(
                                            "text-[10px] font-medium",
                                            ch.hasSpriteDraft
                                              ? "text-emerald-700 dark:text-emerald-400"
                                              : ch.hasExistingSprite
                                                ? "text-sky-700 dark:text-sky-400"
                                                : "text-[#8b7355]",
                                          )}
                                        >
                                          {ch.hasSpriteDraft
                                            ? "Staged"
                                            : ch.hasExistingSprite
                                              ? "Preserved"
                                              : "No sprite"}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={Boolean(regeneratingSpriteCharId)}
                                          onClick={() => void handleRegenerateSprite(ch.id)}
                                          className="text-[10px] text-[#8b7355] hover:text-[#2d1f13] dark:hover:text-[#f5efe6] underline disabled:opacity-50 inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                          {isRegenThis ? (
                                            <>
                                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                              Generating...
                                            </>
                                          ) : ch.hasSpriteDraft || ch.hasExistingSprite ? (
                                            "Regen"
                                          ) : (
                                            "Generate"
                                          )}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <input
                                  type="text"
                                  value={entry.voiceName}
                                  onChange={(e) =>
                                    setReviewVoices((prev) => ({
                                      ...prev,
                                      [ch.id]: { ...entry, voiceName: e.target.value },
                                    }))
                                  }
                                  placeholder="English Voice Name"
                                  className="col-span-3 h-7 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-[11px]"
                                />
                                <input
                                  type="text"
                                  value={entry.voiceId}
                                  onChange={(e) =>
                                    setReviewVoices((prev) => ({
                                      ...prev,
                                      [ch.id]: { ...entry, voiceId: e.target.value },
                                    }))
                                  }
                                  placeholder="English Voice ID"
                                  className="col-span-4 h-7 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-[10px] font-mono"
                                />
                              </div>

                              {showOrigLangVoiceRow && (
                                <div className="grid grid-cols-12 gap-2 items-center">
                                  <div className="col-span-5 pl-1 flex items-center gap-1.5 text-[10px] text-emerald-800 dark:text-emerald-300 font-medium truncate">
                                    <Globe className="w-3 h-3 shrink-0 opacity-80" />
                                    <span className="truncate">{origLangLabel} Voice</span>
                                  </div>
                                  <input
                                    type="text"
                                    value={entry.originalLanguageVoiceName || ""}
                                    onChange={(e) =>
                                      setReviewVoices((prev) => ({
                                        ...prev,
                                        [ch.id]: {
                                          ...entry,
                                          originalLanguageVoiceName: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder={`${origLangLabel} Voice Name`}
                                    className="col-span-3 h-7 px-2 rounded bg-[#ede1cc] dark:bg-[#161c17] border border-emerald-700/40 dark:border-emerald-700/60 text-[11px]"
                                  />
                                  <input
                                    type="text"
                                    value={entry.originalLanguageVoiceId || ""}
                                    onChange={(e) =>
                                      setReviewVoices((prev) => ({
                                        ...prev,
                                        [ch.id]: {
                                          ...entry,
                                          originalLanguageVoiceId: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder={`${origLangLabel} Voice ID`}
                                    className="col-span-4 h-7 px-2 rounded bg-[#ede1cc] dark:bg-[#161c17] border border-emerald-700/40 dark:border-emerald-700/60 text-[10px] font-mono"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Discard Draft Control */}
                  <div className="flex justify-end pt-1">
                    {confirmDiscardJobId === activeJob.jobId ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-red-600 dark:text-red-400">
                          Delete all S3 scratch checkpoints for this draft?
                        </span>
                        <Button
                          size="sm"
                          disabled={discardingJobId === activeJob.jobId}
                          onClick={() => void handleDiscardDraft(activeJob.jobId)}
                          className="h-7 text-xs bg-red-600 hover:bg-red-700 text-white"
                        >
                          Confirm Discard
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmDiscardJobId(null)}
                          className="h-7 text-xs"
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardJobId(activeJob.jobId)}
                        className="text-[11px] text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Discard Draft &amp; Clean S3 Scratch
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Published Result Banner */}
          {activeJob.status === "completed" && activeJob.result && (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong>{activeJob.result.record.chapterCount}</strong> chapters published to S3
              </span>
              <span>
                <strong>{activeJob.result.record.characterCount}</strong> characters
              </span>
              <span>
                Cover: <strong>{activeJob.result.coverGenerated ? "Optimized JPEG + Thumb" : "Fallback"}</strong>
              </span>
              {((activeJob.result.spritesGenerated || 0) > 0 ||
                (activeJob.result.spritesPreserved || 0) > 0) && (
                <span>
                  Sprites:{" "}
                  <strong>
                    {activeJob.result.spritesGenerated || 0} generated
                    {(activeJob.result.spritesPreserved || 0) > 0
                      ? ` · ${activeJob.result.spritesPreserved} preserved`
                      : ""}
                  </strong>
                </span>
              )}
              <span>
                Voices:{" "}
                <strong>
                  {activeJob.result.voicesAssigned}
                  {(activeJob.result.originalLanguageVoicesAssigned || 0) > 0
                    ? ` + ${activeJob.result.originalLanguageVoicesAssigned} ${activeJob.originalLanguage || activeJob.originalLanguageCode || "original"}`
                    : ""}
                  {activeJob.result.voiceRegistrySynced ? " (S3 Registry Synced)" : ""}
                </strong>
              </span>
              <span>
                Search:{" "}
                <strong>
                  {activeJob.result.searchIndexed
                    ? activeJob.result.embeddingsGenerated > 0
                      ? `Indexed + ${activeJob.result.embeddingsGenerated} embeddings`
                      : "Indexed"
                    : "Skipped"}
                </strong>
              </span>
            </div>
          )}

          {/* Preserved Scratch & Logs Debug Info for Completed Jobs */}
          {activeJob.status === "completed" && activeJob.hasScratchCheckpoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#f5efe5] dark:bg-[#191613] border border-[#e0d4c2] dark:border-[#352c23] text-[11px] text-[#6b5d4d] dark:text-[#b8aa98]">
              <span>
                Scratch &amp; logs preserved in S3:{" "}
                <code className="font-mono text-[#21150c] dark:text-[#efe7dc]">
                  import-scratch/{activeJob.jobId}/
                </code>
              </span>
              {confirmDiscardJobId === activeJob.jobId ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    disabled={discardingJobId === activeJob.jobId}
                    onClick={() => void handleDiscardDraft(activeJob.jobId)}
                    className="h-6 text-[10px] bg-red-600 hover:bg-red-700 text-white"
                  >
                    {discardingJobId === activeJob.jobId ? "Deleting..." : "Confirm Delete"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmDiscardJobId(null)}
                    className="h-6 text-[10px]"
                  >
                    Keep
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDiscardJobId(activeJob.jobId)}
                  className="text-[11px] text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete Scratch
                </button>
              )}
            </div>
          )}

          {/* Active Job Recorded Errors & Validation Issues (from S3 Status Record) */}
          {((activeJob.errors && activeJob.errors.length > 0) || activeJob.error) && (
            <div className="rounded-lg border border-red-200/80 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-red-900 dark:text-red-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  Recorded Errors &amp; Warnings ({activeJob.errors?.length || (activeJob.error ? 1 : 0)})
                </span>
                {activeJob.statusRecordS3Key && (
                  <span className="text-[10px] font-mono text-red-800/75 dark:text-red-300/75">
                    Status Record: {activeJob.statusRecordS3Key}
                  </span>
                )}
              </div>
              {activeJob.error && (!activeJob.errors || activeJob.errors.length === 0) && (
                <div className="text-red-800 dark:text-red-300 font-mono text-[11px]">
                  {activeJob.error}
                </div>
              )}
              {activeJob.errors && activeJob.errors.length > 0 && (
                <div className="max-h-48 overflow-y-auto space-y-1.5 custom-scrollbar">
                  {activeJob.errors.slice(0, 25).map((errEntry) => {
                    const paramPairs = Object.entries(errEntry.params || {}).filter(
                      ([, v]) => v !== undefined && v !== null && v !== "",
                    );
                    const isInputOpen = Boolean(expandedErrorInputIds[errEntry.id]);
                    return (
                      <div
                        key={errEntry.id}
                        className="p-2 rounded bg-[#decaa9]/80 dark:bg-[#191613] border border-red-200/60 dark:border-red-900/40 space-y-1 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono uppercase text-[9.5px] px-1 rounded bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300">
                            {errEntry.severity}
                          </span>
                          <span className="font-mono text-[10px] text-[#594b3b] dark:text-[#cbbda9]">
                            [{errEntry.stage} · {errEntry.code}]
                          </span>
                          {errEntry.status === "resolved" && (
                            <span className="font-mono text-[9.5px] px-1 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                              resolved
                            </span>
                          )}
                        </div>
                        <div className="text-[#21150c] dark:text-[#efe7dc] break-words">
                          {errEntry.message}
                        </div>
                        {paramPairs.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            {paramPairs.map(([k, v]) => (
                              <span
                                key={k}
                                className="font-mono text-[9.5px] px-1 rounded bg-[#f5efe5] dark:bg-[#251f19] text-[#594b3b] dark:text-[#cbbda9]"
                              >
                                {k}={Array.isArray(v) ? `[${v.join(",")}]` : String(v)}
                              </span>
                            ))}
                          </div>
                        )}
                        {errEntry.stepInput && Object.keys(errEntry.stepInput).length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedErrorInputIds((prev) => ({
                                  ...prev,
                                  [errEntry.id]: !prev[errEntry.id],
                                }))
                              }
                              className="text-[10px] font-mono text-[#8b7355] dark:text-[#d4b88c] hover:underline"
                            >
                              {isInputOpen ? "Hide step input" : "Show step input"}
                            </button>
                            {isInputOpen && (
                              <pre className="mt-1 p-2 rounded bg-[#181411] text-[#d9cfc1] font-mono text-[10px] overflow-x-auto max-h-36 custom-scrollbar whitespace-pre-wrap break-words">
                                {JSON.stringify(errEntry.stepInput, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Pipeline Logs */}
          <div>
            <button
              type="button"
              onClick={() => setShowJobLogs((v) => !v)}
              className="text-[11px] font-semibold text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-1 hover:underline"
            >
              {showJobLogs ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              Pipeline Log ({activeJob.logs.length})
            </button>
            {showJobLogs && activeJob.logs.length > 0 && (
              <div className="mt-2 max-h-48 overflow-y-auto rounded bg-[#181411] text-[#d9cfc1] font-mono text-[11px] p-3 space-y-1 custom-scrollbar">
                {activeJob.logs.map((line, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "leading-relaxed break-words",
                      /\[(VALIDATION ERROR|ERROR)\]/.test(line)
                        ? "text-red-400"
                        : /\[(VALIDATION WARN|WARNING)\]/.test(line)
                          ? "text-amber-300"
                          : "",
                    )}
                  >
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 1: Choose Source (hidden while a single-book job is active or in Native-Language-Only Reimport mode) */}
      {!activeJob && !(isReimportMode && reimportOptions.nativeLanguageOnly) && (
      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-[#8b7355] text-white text-xs font-bold flex items-center justify-center">
              1
            </span>
            <h3 className="font-serif font-bold text-base text-[#21150c] dark:text-[#f5efe6]">
              Choose Book Source
            </h3>
          </div>

          <div className="flex flex-wrap bg-[#e8dec9] dark:bg-[#141210] p-0.5 rounded-md w-fit">
            {(
              [
                { id: "search", label: "Archive Search", icon: Search },
                { id: "url", label: "Direct URL", icon: Globe },
                { id: "upload", label: "Upload / Paste", icon: Upload },
                { id: "adaptation", label: "Post-1930 Adaptation", icon: Feather },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setSourceMode(mode.id)}
                className={cn(
                  "px-2.5 py-1.5 text-[11px] font-semibold rounded flex items-center gap-1.5 transition-colors",
                  sourceMode === mode.id
                    ? "bg-white dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                    : "text-[#5c4d3c] dark:text-[#b8aa98] hover:text-[#2d1f13] dark:hover:text-white",
                )}
              >
                <mode.icon className="w-3.5 h-3.5" />
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {sourceMode === "search" && (
          <div className="space-y-3">
            <form onSubmit={handleSearchArchives} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Standard Ebooks, Project Gutenberg, Wikisource & Internet Archive..."
                className="flex-1 h-10 px-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm text-[#21150c] dark:text-[#f5efe6] focus:outline-none focus:ring-2 focus:ring-[#8b7355]/40"
              />
              <Button
                type="submit"
                disabled={isSearching || !searchQuery.trim()}
                className="h-10 px-4 bg-[#8b7355] hover:bg-[#735e44] text-white shrink-0"
              >
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4 mr-1.5" />
                )}
                Search Archives
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6b5d4d] dark:text-[#a89b8b]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeWebSearch}
                  onChange={(e) => setIncludeWebSearch(e.target.checked)}
                  className="accent-[#8b7355]"
                />
                <span>Also search wider public-domain web via Google Search grounding</span>
              </label>

              {archiveCounts && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    Object.entries(archiveCounts) as Array<[DiscoverySourceArchive, number]>
                  )
                    .filter(([, count]) => count > 0)
                    .map(([archive, count]) => (
                      <span
                        key={archive}
                        className={cn(
                          "px-1.5 py-0.5 rounded border text-[10px] font-semibold",
                          ARCHIVE_BADGE_STYLES[archive].className,
                        )}
                      >
                        {ARCHIVE_BADGE_STYLES[archive].label}: {count}
                      </span>
                    ))}
                </div>
              )}
            </div>

            {searchResults.length > 0 && (
              <div className="divide-y divide-[#e8dec9] dark:divide-[#2e261f] border border-[#e0d4c0] dark:border-[#2e261f] rounded-md bg-[#decaa9] dark:bg-[#191613] max-h-72 overflow-y-auto custom-scrollbar">
                {searchResults.map((book, idx) => {
                  const badge = ARCHIVE_BADGE_STYLES[book.source];
                  return (
                    <div
                      key={`${book.source}-${book.id}-${idx}`}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#f0e4ce] dark:hover:bg-[#221d18] transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-serif font-semibold text-sm text-[#21150c] dark:text-[#f5efe6] truncate">
                            {book.title}
                          </span>
                          <span
                            className={cn(
                              "px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0",
                              badge.className,
                            )}
                          >
                            {book.sourceLabel}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#bc9f75] dark:bg-[#2d251d] text-[10px] font-mono uppercase text-[#6b5d4d] dark:text-[#b8aa98] shrink-0">
                            {book.format}
                          </span>
                        </div>
                        <div className="text-xs text-[#6b5d4d] dark:text-[#a89b8b] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{book.author}</span>
                          {book.year && <span>· {book.year}</span>}
                          <span className="text-[#8b7355] dark:text-[#d4b88c]">
                            · {book.qualityBadge}
                          </span>
                        </div>
                        {book.notes && (
                          <div className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] truncate">
                            {book.notes}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isAnalyzing}
                          title="Append this volume URL to the Direct URLs list for multi-volume omnibus stitching"
                          onClick={() => {
                            setSourceUrl((prev) => {
                              const lines = prev
                                .split(/\r?\n/)
                                .map((l) => l.trim())
                                .filter(Boolean);
                              if (!lines.includes(book.textUrl)) {
                                lines.push(book.textUrl);
                              }
                              return lines.join("\n");
                            });
                            setSourceMode("url");
                          }}
                          className="h-8 text-xs shrink-0"
                        >
                          + Volume URL
                        </Button>
                        <Button
                          size="sm"
                          disabled={isAnalyzing}
                          onClick={() => handleSelectSearchResult(book)}
                          className="h-8 text-xs bg-[#2c241a] dark:bg-[#a88b67] text-white dark:text-[#141210] hover:opacity-90 shrink-0"
                        >
                          {isAnalyzing && sourceUrl === book.textUrl ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                          ) : (
                            <Calculator className="w-3.5 h-3.5 mr-1.5" />
                          )}
                          Fetch, Clean &amp; Estimate
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {sourceMode === "url" && (() => {
          const parsedUrlLines = sourceUrl
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
          const isMultiVolume = parsedUrlLines.length > 1;
          return (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-start">
              <textarea
                rows={isMultiVolume ? Math.min(8, parsedUrlLines.length + 1) : 2}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={"https://standardebooks.org/ebooks/.../downloads/....epub?source=download\n(Paste one URL per line in volume order to stitch a multi-volume omnibus, up to 20 volumes / 25 MB)"}
                className="flex-1 px-3 py-2 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm text-[#21150c] dark:text-[#f5efe6] focus:outline-none focus:ring-2 focus:ring-[#8b7355]/40 font-mono text-xs leading-relaxed"
              />
              <Button
                type="button"
                disabled={isAnalyzing || parsedUrlLines.length === 0}
                onClick={() =>
                  void runAnalyze({
                    sourceUrl: parsedUrlLines[0],
                    sourceUrls: isMultiVolume ? parsedUrlLines : undefined,
                    titleHint: titleHint.trim() || undefined,
                    authorHint: authorHint.trim() || undefined,
                    yearHint: yearHint.trim() || undefined,
                  })
                }
                className="h-10 px-4 bg-[#8b7355] hover:bg-[#735e44] text-white shrink-0"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                ) : (
                  <Calculator className="w-4 h-4 mr-1.5" />
                )}
                {isMultiVolume ? `Stitch ${parsedUrlLines.length} Volumes & Estimate` : "Analyze & Estimate"}
              </Button>
            </div>
            {isMultiVolume && (
              <div className="text-[11px] font-medium text-[#5c4d3c] dark:text-[#d5c3a8] bg-[#e5d4b7]/70 dark:bg-[#241e18] border border-[#96784e]/40 dark:border-[#3d3328] rounded px-2.5 py-1.5">
                Multi-volume omnibus mode: {parsedUrlLines.length} volume URLs will be fetched, cleaned independently (stripping each volume&apos;s headers/footers), and stitched in order.
              </div>
            )}
            <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f]">
              Fetches public-domain <code>.epub</code> (Standard Ebooks semantic chapters),{" "}
              <code>.txt</code>, <code>.html</code>, or Wikisource URLs directly on the server (up to 20 MB per file / 25 MB stitched omnibus). Paste one URL per line to combine multi-volume works.
            </p>
          </div>
          );
        })()}

        {sourceMode === "upload" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.html,.htm,.epub"
                onChange={handleFileChange}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 text-xs"
              >
                <Upload className="w-3.5 h-3.5 mr-1.5" />
                Choose .txt, .html, or .epub
              </Button>
              {uploadedFileName && (
                <span className="text-xs text-[#5c4d3c] dark:text-[#cfc3b3] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#8b7355]" />
                  {uploadedFileName} ({Math.max(1, Math.round(uploadedFileSize / 1024))} KB)
                </span>
              )}
            </div>

            {!uploadedEpubBase64 && (
              <textarea
                rows={4}
                value={pastedText}
                onChange={(e) => {
                  setPastedText(e.target.value);
                  setUploadedFileName(null);
                }}
                placeholder="Or paste raw public-domain book text here..."
                className="w-full p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs font-mono text-[#21150c] dark:text-[#f5efe6] focus:outline-none focus:ring-2 focus:ring-[#8b7355]/40"
              />
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                disabled={isAnalyzing || (!pastedText.trim() && !uploadedEpubBase64)}
                onClick={() =>
                  void runAnalyze({
                    rawText: uploadedEpubBase64 ? undefined : pastedText,
                    epubBase64: uploadedEpubBase64 || undefined,
                    fileName: uploadedFileName || undefined,
                    titleHint: titleHint.trim() || undefined,
                    authorHint: authorHint.trim() || undefined,
                    yearHint: yearHint.trim() || undefined,
                  })
                }
                className="h-9 px-4 bg-[#8b7355] hover:bg-[#735e44] text-white text-xs"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Calculator className="w-3.5 h-3.5 mr-1.5" />
                )}
                Analyze &amp; Estimate Cost
              </Button>
            </div>
          </div>
        )}

        {sourceMode === "adaptation" && (
          <div className="space-y-3">
            <div className="p-3 rounded-md bg-[#f5efe3] dark:bg-[#1b1713] border border-[#dfd2bc] dark:border-[#332a21] text-xs text-[#5c4d3c] dark:text-[#c7baa8]">
              Use <strong>Maximally Expanded Editorial Adaptation</strong> for post-1930
              copyrighted titles. Uses two-stage scene blueprints ({ADAPTATION_BOUNDS.minScenesPerChapter}–
              {ADAPTATION_BOUNDS.maxScenesPerChapter} scenes/chapter, {ADAPTATION_BOUNDS.minDialogsPerScene}–
              {ADAPTATION_BOUNDS.maxDialogsPerScene} lines/scene) with rolling chapter continuity
              and zero verbatim source copying — plus mandatory <em>Editorial Note</em> disclosure
              on line 1 of both editions.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  value={titleHint}
                  onChange={(e) => setTitleHint(e.target.value)}
                  placeholder="e.g. Beloved, The Catcher in the Rye"
                  className="w-full h-9 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                  Author *
                </label>
                <input
                  type="text"
                  value={authorHint}
                  onChange={(e) => setAuthorHint(e.target.value)}
                  placeholder="e.g. Toni Morrison"
                  className="w-full h-9 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                    Year
                  </label>
                  <input
                    type="text"
                    value={yearHint}
                    onChange={(e) => setYearHint(e.target.value)}
                    placeholder="1987"
                    className="w-full h-9 px-2 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                    Chapters
                  </label>
                  <select
                    value={adaptationChapters}
                    onChange={(e) => setAdaptationChapters(Number(e.target.value))}
                    className="w-full h-9 px-1.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs"
                  >
                    {Array.from(
                      new Set([...ADAPTATION_BOUNDS.chapterPresets, adaptationChapters]),
                    )
                      .sort((a, b) => a - b)
                      .map((n) => (
                        <option key={n} value={n}>
                          {adaptationResearch?.recommendedChapters === n &&
                          adaptationResearch?.originalPageLength
                            ? `${n} ch (50% target)`
                            : n === ADAPTATION_BOUNDS.defaultChapters
                              ? `${n} ch (Default)`
                              : n === ADAPTATION_BOUNDS.maxChapters
                                ? `${n} ch (Max)`
                                : `${n} ch`}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>
            <textarea
              rows={adaptationSynopsis ? 5 : 2}
              value={adaptationSynopsis}
              onChange={(e) => setAdaptationSynopsis(e.target.value)}
              placeholder="Optional thematic focus, key settings, or chapter outline notes — or click Research Material below to auto-build a grounded brief..."
              className="w-full p-2.5 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs leading-relaxed"
            />

            {adaptationResearch && (
              <div className="p-3 rounded-md bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Grounded Adaptation Brief Ready
                  </div>
                  <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 tabular-nums">
                    {adaptationResearch.keyCharacters.length} characters ·{" "}
                    {adaptationResearch.chapterOutline.length} chapter beats
                    {adaptationResearch.originalPageLength != null
                      ? ` · Original ${adaptationResearch.originalPageLength.toLocaleString()} pp.${
                          adaptationResearch.targetAdaptationPages
                            ? ` → Target ~${adaptationResearch.targetAdaptationPages.toLocaleString()} pp. (50%)`
                            : ""
                        }`
                      : ""}
                    {adaptationResearch.goodreadsRating != null
                      ? ` · Goodreads ${adaptationResearch.goodreadsRating}`
                      : ""}
                  </div>
                </div>
                {adaptationResearch.themes.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {adaptationResearch.themes.map((theme) => (
                      <span
                        key={theme}
                        className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[10px] font-medium"
                      >
                        {theme}
                      </span>
                    ))}
                  </div>
                )}
                {adaptationResearch.groundingSources.length > 0 && (
                  <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-900/40 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                      Sources:
                    </span>
                    {adaptationResearch.groundingSources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline max-w-[220px] truncate"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isResearchingAdaptation || isAnalyzing || !titleHint.trim() || !authorHint.trim()}
                onClick={() => void handleResearchAdaptation()}
                className="h-9 px-3.5 text-xs border-[#8b7355]/50 text-[#5c462e] dark:text-[#e5d2b5]"
              >
                {isResearchingAdaptation ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 mr-1.5" />
                )}
                {isResearchingAdaptation
                  ? "Researching Wikipedia + Google..."
                  : "Research Material (Wikipedia + Google Search)"}
              </Button>
              <Button
                type="button"
                disabled={isAnalyzing || isResearchingAdaptation || !titleHint.trim() || !authorHint.trim()}
                onClick={() =>
                  void runAnalyze({
                    adaptationMode: true,
                    adaptationSynopsis: adaptationSynopsis.trim() || undefined,
                    adaptationChapters,
                    originalPageLength: adaptationResearch?.originalPageLength ?? undefined,
                    titleHint: titleHint.trim(),
                    authorHint: authorHint.trim(),
                    yearHint: yearHint.trim() || undefined,
                  })
                }
                className="h-9 px-4 bg-[#8b7355] hover:bg-[#735e44] text-white text-xs"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Calculator className="w-3.5 h-3.5 mr-1.5" />
                )}
                Estimate Editorial Adaptation
              </Button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Step 2: Configure Import, Mode & Interactive Cost Estimator */}
      {!activeJob && !(isReimportMode && reimportOptions.nativeLanguageOnly) && analysis && liveEstimate && (
        <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] rounded-lg p-4 sm:p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#8b7355] text-white text-xs font-bold flex items-center justify-center">
                2
              </span>
              <h3 className="font-serif font-bold text-base text-[#21150c] dark:text-[#f5efe6]">
                Configure Import &amp; Cost Estimator
              </h3>
            </div>
            <span className="text-xs text-[#6b5d4d] dark:text-[#a89b8b]">
              {liveEstimate.effectiveWordCount.toLocaleString()} words ·{" "}
              {liveEstimate.effectiveChapterCount} of {analysis.metrics.chapterCount} chapters · ~
              {analysis.metrics.estimatedBookPages} print pages
            </span>
          </div>

          {/* Deep Source Cleaning & Boundary Trim Panel */}
          {analysis.cleaningReport && (
            <div className="rounded-lg bg-[#decaa9] dark:bg-[#191613] border border-[#dfd2bc] dark:border-[#332a21] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowCleaningPanel((v) => !v)}
                  className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5 hover:underline"
                >
                  <Scissors className="w-3.5 h-3.5 text-[#8b7355]" />
                  Deep Source Cleaning &amp; Boundary Trim
                  {showCleaningPanel ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[#8b7355]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8b7355]" />
                  )}
                </button>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-[#6b5d4d] dark:text-[#a89b8b]">
                  <span>
                    Front trimmed: {analysis.cleaningReport.frontMatterCharsTrimmed.toLocaleString()} ch
                  </span>
                  <span>·</span>
                  <span>
                    Back trimmed: {analysis.cleaningReport.backMatterCharsTrimmed.toLocaleString()} ch
                  </span>
                  <span>·</span>
                  <span>OCR fixes: {analysis.cleaningReport.ocrFixesApplied}</span>
                  {analysis.cleaningReport.illustrationTagsRemoved > 0 && (
                    <>
                      <span>·</span>
                      <span>Tags: {analysis.cleaningReport.illustrationTagsRemoved}</span>
                    </>
                  )}
                  {analysis.cleaningReport.runningHeadersRemoved > 0 && (
                    <>
                      <span>·</span>
                      <span>Headers: {analysis.cleaningReport.runningHeadersRemoved}</span>
                    </>
                  )}
                </div>
              </div>

              {showCleaningPanel && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded bg-[#d9c3a0] dark:bg-[#14110e] border border-[#e8dec9] dark:border-[#2a221b]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Cleaned Opening
                      </div>
                      <p className="font-mono text-[#3d3226] dark:text-[#cfc3b3] leading-relaxed line-clamp-3">
                        {analysis.cleaningReport.openingSnippet}
                      </p>
                    </div>
                    <div className="p-2.5 rounded bg-[#d9c3a0] dark:bg-[#14110e] border border-[#e8dec9] dark:border-[#2a221b]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Cleaned Closing
                      </div>
                      <p className="font-mono text-[#3d3226] dark:text-[#cfc3b3] leading-relaxed line-clamp-3">
                        {analysis.cleaningReport.closingSnippet}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
                    <label className="flex items-center gap-2 text-xs text-[#21150c] dark:text-[#f5efe6] cursor-pointer h-8">
                      <input
                        type="checkbox"
                        checked={cleaningOptions.stripFrontBackMatter}
                        onChange={(e) =>
                          setCleaningOptions((c) => ({
                            ...c,
                            stripFrontBackMatter: e.target.checked,
                          }))
                        }
                        className="accent-[#8b7355]"
                      />
                      <span>Strip Front &amp; Back Matter</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#21150c] dark:text-[#f5efe6] cursor-pointer h-8">
                      <input
                        type="checkbox"
                        checked={cleaningOptions.scrubOcrArtifacts}
                        onChange={(e) =>
                          setCleaningOptions((c) => ({
                            ...c,
                            scrubOcrArtifacts: e.target.checked,
                          }))
                        }
                        className="accent-[#8b7355]"
                      />
                      <span>Scrub OCR &amp; Page Headers</span>
                    </label>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                        Custom Start Marker (optional)
                      </label>
                      <input
                        type="text"
                        value={cleaningOptions.startMarker || ""}
                        onChange={(e) =>
                          setCleaningOptions((c) => ({ ...c, startMarker: e.target.value }))
                        }
                        placeholder="e.g. Call me Ishmael."
                        className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] mb-1">
                          Custom End Marker (optional)
                        </label>
                        <input
                          type="text"
                          value={cleaningOptions.endMarker || ""}
                          onChange={(e) =>
                            setCleaningOptions((c) => ({ ...c, endMarker: e.target.value }))
                          }
                          placeholder="e.g. THE END"
                          className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isRecleaning || isAnalyzing}
                        onClick={handleRecleanCurrentSource}
                        className="h-8 px-2.5 text-xs shrink-0 border-[#8b7355]/50"
                      >
                        {isRecleaning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5 mr-1" />
                        )}
                        {isRecleaning ? "" : "Re-Clean"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Adaptive Source-Structure Validation Report */}
          {analysis.sourceParseReport && (
            <div
              className={cn(
                "rounded-lg border p-3 text-xs space-y-1.5",
                analysis.sourceParseReport.passed
                  ? "bg-emerald-50/60 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/50 text-emerald-950 dark:text-emerald-100"
                  : "bg-[#d5bb90]/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60 text-amber-950 dark:text-amber-100",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  {analysis.sourceParseReport.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>
                    Source Structure Validation:{" "}
                    {analysis.sourceParseReport.passed ? "Passed" : "Needs Attention"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-[#decaa9]/10">
                    Parser:{" "}
                    {analysis.sourceParseReport.method === "epub_semantic"
                      ? "EPUB Semantic Spine"
                      : analysis.sourceParseReport.method === "adaptive_llm"
                        ? "Adaptive Spec LLM"
                        : "Heuristic"}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-[#decaa9]/10">
                    Score: {analysis.sourceParseReport.score}/100
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-[#decaa9]/10">
                    Reparse Retries: {analysis.sourceParseReport.roundsUsed}/
                    {analysis.sourceParseReport.maxRounds}
                  </span>
                </div>
              </div>
              {(analysis.sourceParseReport.errors.length > 0 ||
                analysis.sourceParseReport.warnings.length > 0) && (
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] opacity-90">
                  {analysis.sourceParseReport.errors.map((err, idx) => (
                    <li key={`err-${idx}`} className="font-medium">
                      {err}
                    </li>
                  ))}
                  {analysis.sourceParseReport.warnings.map((warn, idx) => (
                    <li key={`warn-${idx}`}>{warn}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Book Mode Selector + Auto-Detection Note */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                Import Mode
              </span>
              {analysis.metrics.detectedModeReason && (
                <span className="text-[11px] text-[#6b5d4d] dark:text-[#a89b8b]">
                  Auto-detected: {analysis.metrics.detectedModeReason}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(["public_domain_prose", "early_modern_verse", "editorial_adaptation"] as const).map(
                (modeKey) => {
                  const meta = BOOK_MODE_META[modeKey];
                  const active = options.bookMode === modeKey;
                  const disabled =
                    analysis.metrics.sourceKind === "adaptation" &&
                    modeKey !== "editorial_adaptation";
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      disabled={disabled}
                      onClick={() => setOptions((o) => ({ ...o, bookMode: modeKey }))}
                      className={cn(
                        "p-3 rounded-md border text-left transition-colors",
                        active
                          ? "bg-[#f3ebdc] dark:bg-[#2b231b] border-[#8b7355] ring-1 ring-[#8b7355]/40"
                          : "bg-[#decaa9] dark:bg-[#191613] border-[#e0d4c0] dark:border-[#2e261f] hover:border-[#8b7355]/60",
                        disabled && "opacity-45 cursor-not-allowed",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6]">
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#8b7355]/15 text-[#6b5335] dark:text-[#d4b88c]">
                          {meta.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-1 leading-snug">
                        {meta.hint}
                      </p>
                    </button>
                  );
                },
              )}
            </div>
          </div>

          {/* Book Identity, Scores & Goodreads */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Book Title
              </label>
              <input
                type="text"
                value={titleHint}
                onChange={(e) => setTitleHint(e.target.value)}
                className="w-full h-9 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Author
              </label>
              <input
                type="text"
                value={authorHint}
                onChange={(e) => setAuthorHint(e.target.value)}
                className="w-full h-9 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Book Slug ID{isReimportMode ? " (Locked for Reimport)" : ""}
              </label>
              <input
                type="text"
                value={novelIdInput}
                readOnly={isReimportMode}
                onChange={(e) => {
                  if (isReimportMode) return;
                  setNovelIdInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                }}
                className={cn(
                  "w-full h-9 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border text-xs font-mono",
                  existingLibraryConflict
                    ? "border-red-500 dark:border-red-400"
                    : "border-[#96784e] dark:border-[#352c23]",
                  isReimportMode && "opacity-75 cursor-not-allowed",
                )}
              />
              {existingLibraryConflict && (
                <p className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-400 flex items-start gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    &ldquo;{existingLibraryConflict.title}&rdquo; already exists in the library under this ID. Start a Reimport to replace it safely, or use a different Book Slug ID.
                  </span>
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                  Year
                </label>
                <input
                  type="text"
                  value={yearHint}
                  onChange={(e) => setYearHint(e.target.value)}
                  placeholder="1883"
                  className="w-full h-9 px-2 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                  Accent
                </label>
                <select
                  value={culture}
                  onChange={(e) => setCulture(e.target.value)}
                  className="w-full h-9 px-1.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs"
                >
                  {CULTURE_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Ranking Scores & Goodreads Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Greatest Books Score (1–100)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={greatestBooksScoreInput}
                onChange={(e) => setGreatestBooksScoreInput(e.target.value)}
                placeholder="Auto-filled if ranked"
                className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Greatest Author Score (1–100)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={greatestAuthorScoreInput}
                onChange={(e) => setGreatestAuthorScoreInput(e.target.value)}
                placeholder="Auto-filled if ranked"
                className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Goodreads Rating (0–5)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={5}
                value={goodreadsRatingInput}
                onChange={(e) => setGoodreadsRatingInput(e.target.value)}
                placeholder="Optional (e.g. 4.18)"
                className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b] mb-1">
                Goodreads URL
              </label>
              <input
                type="url"
                value={goodreadsUrlInput}
                onChange={(e) => setGoodreadsUrlInput(e.target.value)}
                placeholder="https://goodreads.com/book/..."
                className="w-full h-8 px-2.5 rounded bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] text-xs"
              />
            </div>
          </div>

          {/* Pipeline Feature Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.runValidationHarness}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, runValidationHarness: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8b7355]" />
                  Validation &amp; Auto-Repair Harness
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  Audits titles, scene caps, prose retention &amp; repairs failing chapters.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.pauseForReview}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, pauseForReview: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#8b7355]" />
                  Pre-Publish Review Gate
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  Pause to preview cover, validation report &amp; voices before publishing.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.includeAbridged}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, includeAbridged: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#8b7355]" />
                  Generate Abridged Edition
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  Condenses highlights alongside full Unabridged text.
                </p>
              </div>
            </label>

            <div className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] hover:border-[#8b7355]/60 transition-colors">
              <input
                id="importer-parallel-chapters"
                type="checkbox"
                checked={Boolean(options.parallelChapters)}
                disabled={options.bookMode === "editorial_adaptation"}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    parallelChapters: e.target.checked,
                    chapterConcurrency: o.chapterConcurrency || 4,
                  }))
                }
                className="mt-0.5 accent-[#8b7355] cursor-pointer disabled:opacity-50"
              />
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="importer-parallel-chapters"
                  className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-[#8b7355]" />
                  Import Chapters in Parallel
                </label>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  {options.bookMode === "editorial_adaptation"
                    ? "Disabled for Editorial Adaptation to preserve rolling chapter continuity."
                    : "Structures multiple chapters and large-chapter chunks concurrently for faster imports."}
                </p>
                {options.parallelChapters && options.bookMode !== "editorial_adaptation" && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-[#5c4d3c] dark:text-[#c7baa8]">
                        Concurrency:
                      </span>
                      <select
                        aria-label="Parallel chapter concurrency"
                        value={options.chapterConcurrency || 4}
                        onChange={(e) =>
                          setOptions((o) => ({
                            ...o,
                            chapterConcurrency: Number.parseInt(e.target.value, 10) || 4,
                          }))
                        }
                        className="h-6 px-2 rounded border border-[#c7b392] dark:border-[#3c3229] bg-[#f5efe6] dark:bg-[#231d18] text-[11px] font-mono text-[#21150c] dark:text-[#f5efe6] cursor-pointer"
                      >
                        <option value={2}>2 chapters</option>
                        <option value={4}>4 chapters</option>
                        <option value={6}>6 chapters</option>
                        <option value={8}>8 chapters</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-[#5c4d3c] dark:text-[#c7baa8]">
                        Max instances:
                      </span>
                      <select
                        aria-label="Parallel max worker instances"
                        value={options.maxInstances ?? "auto"}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setOptions((o) => ({
                            ...o,
                            maxInstances: raw === "auto" ? null : Number.parseInt(raw, 10) || null,
                          }));
                        }}
                        className="h-6 px-2 rounded border border-[#c7b392] dark:border-[#3c3229] bg-[#f5efe6] dark:bg-[#231d18] text-[11px] font-mono text-[#21150c] dark:text-[#f5efe6] cursor-pointer"
                      >
                        <option value="auto">Auto (All ready)</option>
                        <option value={1}>1 (Local only)</option>
                        <option value={2}>2 instances</option>
                        <option value={3}>3 instances</option>
                        <option value={4}>4 instances</option>
                        <option value={5}>5 instances</option>
                        <option value={6}>6 instances</option>
                        <option value={8}>8 instances</option>
                        <option value={10}>10 instances</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Authoritative Original-Language Verbatim Text Import */}
            <div className="sm:col-span-2 lg:col-span-3 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] space-y-2.5">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(options.importOriginalLanguageText)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setOptions((o) => ({
                      ...o,
                      importOriginalLanguageText: checked,
                      ...(checked &&
                      isReimportMode &&
                      !o.originalLanguageSourceUrl &&
                      reimportSnapshot?.metadataAudit.originalLanguageSourceUrl
                        ? {
                            originalLanguageSourceUrl:
                              reimportSnapshot.metadataAudit.originalLanguageSourceUrl,
                            originalLanguageCode:
                              reimportSnapshot.metadataAudit.originalLanguageCode || o.originalLanguageCode,
                            originalLanguageName:
                              reimportSnapshot.metadataAudit.originalLanguage || o.originalLanguageName,
                          }
                        : {}),
                    }));
                  }}
                  className="mt-0.5 accent-[#8b7355]"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5 flex-wrap">
                    <Globe className="w-3.5 h-3.5 text-[#8b7355]" />
                    <span>Import Original Authored Language Text (Verbatim)</span>
                    <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-[#cbb48f] dark:bg-[#2a231c] text-[#5c4d3c] dark:text-[#c4b5a0]">
                      Optional
                    </span>
                  </div>
                  <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                    Fetches verbatim text in the book&apos;s originally authored language from an
                    authoritative public-domain archive (Wikisource, Project Gutenberg, Sefaria,
                    Perseus, SuttaCentral, CText, etc.) and aligns passages line-by-line (auto-skipped
                    if originally authored in English).
                  </p>
                </div>
              </label>

              {options.importOriginalLanguageText && (
                <div className="pt-2 border-t border-[#c5b095]/70 dark:border-[#2e261f] space-y-2.5 pl-6">
                  <label className="flex items-start gap-2.5 p-2 rounded-md bg-[#ede1cc]/70 dark:bg-[#141210] border border-[#c5b095] dark:border-[#2e261f] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.castOriginalLanguageVoices !== false}
                      disabled={Boolean(analysis && !analysis.capabilities.elevenLabsReady)}
                      onChange={(e) =>
                        setOptions((o) => ({
                          ...o,
                          castOriginalLanguageVoices: e.target.checked,
                        }))
                      }
                      className="mt-0.5 accent-[#8b7355]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5 flex-wrap">
                        <Mic className="w-3.5 h-3.5 text-[#8b7355]" />
                        <span>Cast Additional Original-Language Voices (ElevenLabs)</span>
                        {isReimportMode &&
                          (reimportSnapshot?.characterAudit.originalLanguageVoiceCount || 0) > 0 && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-900/15 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200">
                              {reimportSnapshot?.characterAudit.originalLanguageVoiceCount} existing
                            </span>
                          )}
                      </div>
                      <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                        Casts a dedicated native-language narrator &amp; character voice ensemble
                        for the original authored language alongside English voices (saved per
                        language and used automatically when reading in that language).
                      </p>
                    </div>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b] mb-1">
                        Original Language (Optional)
                      </label>
                      <select
                        value={options.originalLanguageCode || ""}
                        onChange={(e) => {
                          const code = e.target.value;
                          const labelMap: Record<string, string> = {
                            "": "",
                            fr: "French",
                            es: "Spanish",
                            de: "German",
                            it: "Italian",
                            pt: "Portuguese",
                            ru: "Russian",
                            uk: "Ukrainian",
                            ja: "Japanese",
                            zh: "Chinese",
                            ko: "Korean",
                            ar: "Arabic",
                            he: "Hebrew",
                            arc: "Aramaic",
                            pi: "Pali",
                            grc: "Ancient Greek",
                            la: "Latin",
                            sa: "Sanskrit",
                            no: "Norwegian",
                            sv: "Swedish",
                            pl: "Polish",
                          };
                          setOptions((o) => ({
                            ...o,
                            originalLanguageCode: code,
                            originalLanguageName: labelMap[code] || "",
                          }));
                        }}
                        className="w-full h-8 px-2 rounded bg-[#ede1cc] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                      >
                        <option value="">Auto-detect original language</option>
                        <option value="fr">French (Français)</option>
                        <option value="es">Spanish (Español)</option>
                        <option value="de">German (Deutsch)</option>
                        <option value="it">Italian (Italiano)</option>
                        <option value="pt">Portuguese (Português)</option>
                        <option value="ru">Russian (Русский)</option>
                        <option value="uk">Ukrainian (Українська)</option>
                        <option value="ja">Japanese (日本語)</option>
                        <option value="zh">Chinese / Classical Chinese (中文)</option>
                        <option value="ko">Korean (한국어)</option>
                        <option value="ar">Arabic (العربية)</option>
                        <option value="he">Hebrew (עברית)</option>
                        <option value="arc">Aramaic (ארמית)</option>
                        <option value="pi">Pali (Pāli)</option>
                        <option value="grc">Ancient Greek (Ἑλληνική)</option>
                        <option value="la">Latin (Latina)</option>
                        <option value="sa">Sanskrit (संस्कृतम्)</option>
                        <option value="no">Norwegian (Norsk)</option>
                        <option value="sv">Swedish (Svenska)</option>
                        <option value="pl">Polish (Polski)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6b5d4d] dark:text-[#a89b8b] mb-1">
                        Authoritative Verbatim Source URL (Leave Blank to Auto-Discover)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={options.originalLanguageSourceUrl || ""}
                          onChange={(e) =>
                            setOptions((o) => ({
                              ...o,
                              originalLanguageSourceUrl: e.target.value,
                              originalLanguageSourceLabel: e.target.value ? o.originalLanguageSourceLabel : "",
                            }))
                          }
                          placeholder="https://fr.wikisource.org/wiki/... or https://www.gutenberg.org/..."
                          className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#ede1cc] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isSearchingOrigLang}
                          onClick={() => void handleSearchOriginalLanguageSources()}
                          className="h-8 px-2.5 text-xs shrink-0 border-[#8b7355] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          {isSearchingOrigLang ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                          ) : (
                            <Search className="w-3.5 h-3.5 mr-1" />
                          )}
                          Find Source
                        </Button>
                      </div>
                    </div>
                  </div>

                  {origLangSearchError && (
                    <div className="text-[11px] text-red-700 dark:text-red-300">
                      {origLangSearchError}
                    </div>
                  )}

                  {origLangDetected && (
                    <div className="text-[11px] text-[#5c4d3c] dark:text-[#b8afa2]">
                      {origLangDetected.isOriginallyEnglish ? (
                        <span>
                          Detected original authored language: <strong>English</strong> — this stage
                          will automatically skip unless you supply an explicit source URL.
                        </span>
                      ) : (
                        <span>
                          Detected: <strong>{origLangDetected.languageName}</strong> (
                          <code>{origLangDetected.languageCode}</code>) · Native title:{" "}
                          <strong>{origLangDetected.originalTitle}</strong>
                        </span>
                      )}
                    </div>
                  )}

                  {origLangCandidates.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {origLangCandidates.map((cand) => {
                        const isSelected = options.originalLanguageSourceUrl === cand.textUrl;
                        return (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() =>
                              setOptions((o) => ({
                                ...o,
                                originalLanguageCode: cand.languageCode,
                                originalLanguageName: cand.languageName,
                                originalLanguageSourceUrl: cand.textUrl,
                                originalLanguageSourceLabel: cand.sourceLabel,
                              }))
                            }
                            className={cn(
                              "w-full text-left p-2 rounded border transition-colors text-[11px] cursor-pointer",
                              isSelected
                                ? "bg-[#cbb48f]/70 dark:bg-amber-950/40 border-amber-600 dark:border-amber-500"
                                : "bg-[#ede1cc]/70 dark:bg-[#141210] border-[#c5b095] dark:border-[#2e261f] hover:border-[#8b7355]",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#21150c] dark:text-[#f5efe6] truncate">
                                {cand.title}
                              </span>
                              <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-900/15 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200">
                                {cand.qualityBadge}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#6b5d4d] dark:text-[#9c8f7f] truncate mt-0.5">
                              {cand.textUrl}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.generateCover}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    generateCover: e.target.checked,
                    runCoverCritic: e.target.checked ? o.runCoverCritic : false,
                  }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#8b7355]" />
                  Generate 3:4 Cover + Thumb
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  ImageMagick 600×900 &amp; 200×300 progressive JPEGs.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.runCoverCritic}
                disabled={!options.generateCover}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, runCoverCritic: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#8b7355]" />
                  Multimodal Cover Vision QA
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  Checks spelling/borders; auto-shaves or regenerates defects.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={Boolean(options.generateSprites)}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, generateSprites: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#8b7355]" />
                  Character Portrait Sprites (Principal Figures)
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  {isReimportMode &&
                  reimportOptions.preserveSpritesAndCharacterIds &&
                  (reimportSnapshot?.characterAudit.spriteCharacterIds.length || 0) > 0
                    ? `Preserves ${reimportSnapshot?.characterAudit.spriteCharacterIds.length} existing S3 sprite(s) at $0; generates 3:4 portraits only for missing Principal Figures (up to 15 max).`
                    : "Generates 3:4 literary portraits only for Principal Figures (isMain, up to 15 max, $0.039 each), optimizes JPEGs & binds assignments."}
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.autoAssignVoices}
                disabled={!analysis.capabilities.elevenLabsReady}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, autoAssignVoices: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-[#8b7355]" />
                  Voices + LLM Audit + S3 Sync
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  {analysis.capabilities.elevenLabsReady
                    ? "Casts $0 public voices, filters novelties & updates registry."
                    : "ElevenLabs key not set on server."}
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.indexForSearch}
                disabled={!analysis.capabilities.sqlReady}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    indexForSearch: e.target.checked,
                    generateEmbeddings: e.target.checked ? o.generateEmbeddings : false,
                  }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-[#8b7355]" />
                  Index for Unified Search
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  {analysis.capabilities.sqlReady
                    ? "Adds chapters, scenes & characters to Cloud SQL."
                    : "Cloud SQL search DB not configured."}
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f] cursor-pointer hover:border-[#8b7355]/60 transition-colors">
              <input
                type="checkbox"
                checked={options.generateEmbeddings}
                disabled={!analysis.capabilities.sqlReady || !options.indexForSearch}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, generateEmbeddings: e.target.checked }))
                }
                className="mt-0.5 accent-[#8b7355]"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#8b7355]" />
                  Semantic Search Vectors
                </div>
                <p className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                  Generates passage embeddings for concept search.
                </p>
              </div>
            </label>

            <div className="p-3 rounded-md bg-[#decaa9] dark:bg-[#191613] border border-[#e0d4c0] dark:border-[#2e261f]">
              <label className="block text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] mb-1">
                Chapter Scope
              </label>
              <select
                value={options.maxChapters ?? "all"}
                onChange={(e) => {
                  const val = e.target.value;
                  setOptions((o) => ({
                    ...o,
                    maxChapters: val === "all" ? null : Number.parseInt(val, 10),
                  }));
                }}
                className="w-full h-8 px-2 rounded bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] text-xs"
              >
                <option value="all">Full book ({analysis.metrics.chapterCount} chapters)</option>
                {[1, 3, 5, 10, 20]
                  .filter((n) => n < analysis.metrics.chapterCount)
                  .map((n) => (
                    <option key={n} value={n}>
                      First {n} chapter{n === 1 ? "" : "s"} (test / preview)
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Interactive Cost Estimator Card */}
          <div className="rounded-lg border border-[#c5b095] dark:border-[#4b3e30] bg-[#faf6ee] dark:bg-[#1a1612] overflow-hidden">
            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e5dac8] dark:border-[#2e261f]">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  <DollarSign className="w-3.5 h-3.5" />
                  Estimated Import Cost
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono font-bold text-2xl text-[#21150c] dark:text-[#f5efe6]">
                    {formatUsd(liveEstimate.expectedUsd)}
                  </span>
                  <span className="text-xs text-[#6b5d4d] dark:text-[#a89b8b]">
                    range {formatUsd(liveEstimate.lowUsd)} – {formatUsd(liveEstimate.highUsd)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="px-3 py-2 rounded bg-[#decaa9]/80 dark:bg-[#221d18] border border-[#e5dac8] dark:border-[#2e261f]">
                  <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                    Est. Tokens
                  </div>
                  <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6]">
                    {formatCompactNumber(
                      liveEstimate.totalInputTokens + liveEstimate.totalOutputTokens,
                    )}
                  </div>
                </div>
                <div className="px-3 py-2 rounded bg-[#decaa9]/80 dark:bg-[#221d18] border border-[#e5dac8] dark:border-[#2e261f]">
                  <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                    Est. Time
                  </div>
                  <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6]">
                    {formatEstimatedDuration(liveEstimate.estimatedDurationSeconds)}
                  </div>
                </div>
                <div className="px-3 py-2 rounded bg-[#decaa9]/80 dark:bg-[#221d18] border border-[#e5dac8] dark:border-[#2e261f]">
                  <div className="text-[10px] uppercase tracking-wider text-[#8b7355] dark:text-[#a89b8b]">
                    S3 Footprint
                  </div>
                  <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6]">
                    {liveEstimate.estimatedS3StorageKb >= 1024
                      ? `${(liveEstimate.estimatedS3StorageKb / 1024).toFixed(2)} MB`
                      : `${liveEstimate.estimatedS3StorageKb} KB`}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 border-b border-[#e5dac8] dark:border-[#2e261f] bg-[#f2e8d6]/70 dark:bg-[#1e1914] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c] shrink-0" />
                <label
                  htmlFor="cost-estimator-text-model"
                  className="text-[11px] font-bold uppercase tracking-wider text-[#5c4d3c] dark:text-[#d4b88c] shrink-0"
                >
                  Import Text AI Model
                </label>
              </div>
              <div className="flex flex-col sm:items-end gap-1 flex-1 sm:max-w-md">
                <select
                  id="cost-estimator-text-model"
                  aria-label="Import Text AI Model"
                  value={options.textModel || "default"}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOptions((o) => ({
                      ...o,
                      textModel: val === "default" ? null : (val as ImportTextModelId),
                    }));
                  }}
                  className="w-full h-8 px-2.5 rounded bg-[#faf6ee] dark:bg-[#15120f] border border-[#96784e] dark:border-[#3c3229] text-xs font-semibold text-[#21150c] dark:text-[#f5efe6] cursor-pointer"
                >
                  <option value="default">
                    Server Default ({resolveImportTextModelOption(serverDefaultImportModel).shortLabel})
                  </option>
                  {IMPORT_TEXT_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {(() => {
                  const chosen = resolveImportTextModelOption(
                    options.textModel || serverDefaultImportModel,
                  );
                  if (chosen.provider === "OpenAI" && !hasOpenAiKey) {
                    return (
                      <span className="text-[10px] text-amber-800 dark:text-amber-300">
                        OPENAI_API_KEY is not configured on the server; calls will fall back to Gemini.
                      </span>
                    );
                  }
                  if (chosen.provider === "Meta" && !hasMetaKey) {
                    return (
                      <span className="text-[10px] text-amber-800 dark:text-amber-300">
                        META_MUSE_TOKEN or META_API_KEY is not configured on the server.
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>
            </div>

            <div className="px-4 py-2 bg-white/50 dark:bg-[#171310] flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowBreakdownDetails((v) => !v)}
                className="text-[11px] font-semibold text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-1 hover:underline"
              >
                {showBreakdownDetails ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                Itemized Cost Breakdown ({liveEstimate.lineItems.filter((i) => i.enabled).length}{" "}
                active stages)
              </button>
              <button
                type="button"
                onClick={() => setShowChapterPreview((v) => !v)}
                className="text-[11px] font-semibold text-[#6b5d4d] dark:text-[#b8aa98] hover:underline"
              >
                {showChapterPreview
                  ? "Hide chapters"
                  : `Preview ${analysis.metrics.chapterCount} detected chapters`}
              </button>
            </div>

            {showBreakdownDetails && (
              <div className="divide-y divide-[#ebe3d4] dark:divide-[#2b241d] text-xs">
                {liveEstimate.lineItems.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "px-4 py-2.5 flex items-center justify-between gap-3",
                      !item.enabled && "opacity-45",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[#21150c] dark:text-[#f5efe6]">
                          {item.label}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#bc9f75] dark:bg-[#2a221b] text-[#6b5d4d] dark:text-[#b8aa98]">
                          {item.modelOrResource}
                        </span>
                      </div>
                      {item.notes && (
                        <div className="text-[11px] text-[#7a6b5a] dark:text-[#9c8f7f] mt-0.5">
                          {item.notes}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-semibold text-[#21150c] dark:text-[#f5efe6]">
                        {item.enabled ? formatUsd(item.estimatedUsd) : "$0.00"}
                      </div>
                      <div className="text-[10px] text-[#7a6b5a] dark:text-[#9c8f7f]">
                        {item.unitsLabel}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {showChapterPreview && (
              <div className="p-3 border-t border-[#e5dac8] dark:border-[#2e261f] bg-[#decaa9] dark:bg-[#161310] max-h-48 overflow-y-auto custom-scrollbar">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                  {analysis.metrics.chaptersPreview.map((ch) => (
                    <div
                      key={ch.index}
                      className={cn(
                        "flex items-center justify-between px-2 py-1 rounded bg-[#d9c3a0] dark:bg-[#201b17]",
                        options.maxChapters && ch.index > options.maxChapters && "opacity-40",
                      )}
                    >
                      <span className="truncate text-[#21150c] dark:text-[#e8dfd2]">
                        {ch.index}. {ch.title}
                      </span>
                      <span className="font-mono text-[#7a6b5a] dark:text-[#9c8f7f] ml-2 shrink-0">
                        {ch.wordCount.toLocaleString()}w
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="px-4 py-2.5 border-t border-[#e5dac8] dark:border-[#2e261f] bg-white/40 dark:bg-[#15120f] text-[10px] text-[#7a6b5a] dark:text-[#9c8f7f]">
              {liveEstimate.pricingDisclaimer}
            </div>
          </div>

          {/* Launch CTA */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="text-xs text-[#6b5d4d] dark:text-[#a89b8b]">
              {!analysis.capabilities.s3Ready
                ? "Configure AWS S3 credentials on the server to enable direct cloud publishing."
                : !analysis.capabilities.geminiReady
                  ? "Configure GEMINI_API_KEY on the server to run structuring."
                  : options.pauseForReview
                    ? "Runs in resumable S3-checkpointed chunks, then pauses at the Pre-Publish Review Gate."
                    : "Runs in resumable S3-checkpointed chunks and publishes automatically to S3 + Firebase."}
            </div>
            <Button
              type="button"
              disabled={
                isStartingJob ||
                isStepping ||
                !analysis.capabilities.s3Ready ||
                !analysis.capabilities.geminiReady ||
                !novelIdInput.trim() ||
                Boolean(existingLibraryConflict)
              }
              onClick={handleStartImport}
              className="h-10 px-5 bg-[#8b7355] hover:bg-[#735e44] text-white font-semibold shrink-0"
            >
              {isStartingJob ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : isReimportMode ? (
                <RefreshCw className="w-4 h-4 mr-2" />
              ) : (
                <Zap className="w-4 h-4 mr-2" />
              )}
              {isStartingJob
                ? isReimportMode
                  ? "Cleaning Existing & Staging..."
                  : "Staging S3 Workspace..."
                : isReimportMode
                  ? `Clean Existing & Reimport (~${formatUsd(liveEstimate.expectedUsd)})`
                  : `Start Resumable Import (~${formatUsd(liveEstimate.expectedUsd)})`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
