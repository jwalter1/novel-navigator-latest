import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  DollarSign,
  Eye,
  FastForward,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  RotateCcw,
  Settings2,
  SkipForward,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  analyzeBookForImport,
  cancelBookImportJob,
  type ClientImportJobSnapshot,
  DEFAULT_REIMPORT_PRESERVATION_OPTIONS,
  fetchReimportSnapshot,
  publishBookImportJob,
  type ReimportPreservationOptions,
  researchBookAdaptation,
  searchMultiArchiveBookSources,
  startBookImportJob,
  stepBookImportJob,
} from "../services/importService";
import { saveImportedCatalogRecord } from "../services/novelService";
import { updateImportQueueItem } from "../services/importQueueService";
import { invalidateClientNovelCache } from "../data/bookData";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";
import {
  ADAPTATION_BOUNDS,
  formatUsd,
  type ImportBookMode,
  type ImportPipelineOptions,
} from "../lib/importCostEstimator";
import {
  type BatchImportMode,
  batchItemToBookImportDraft,
  type BatchQueueItem,
  isDirectPublicDomainBookUrl,
  isStandardEbooksUrl,
  pickBestMatchingArchiveSources,
  shouldDefaultToAdaptation,
} from "../lib/batchImportUtils";
import type { BookImportDraft } from "./BookImporterTab";

export type BatchItemStatus =
  | "pending"
  | "resolving"
  | "running"
  | "awaiting_review"
  | "paused"
  | "completed"
  | "failed"
  | "skipped";

interface BatchItemState {
  item: BatchQueueItem;
  status: BatchItemStatus;
  statusMessage: string;
  resolvedSourceLabel?: string;
  resolvedBookMode?: ImportBookMode;
  jobId?: string;
  job?: ClientImportJobSnapshot | null;
  progressPercent: number;
  actualCostUsd: number;
  error?: string | null;
  publishedNovelId?: string | null;
  logs: string[];
}

interface BatchRunSettings {
  autoPublish: boolean;
  includeAbridged: boolean;
  generateCover: boolean;
  runCoverCritic: boolean;
  generateSprites: boolean;
  autoAssignVoices: boolean;
  runValidationHarness: boolean;
  indexForSearch: boolean;
  generateEmbeddings: boolean;
  continueOnError: boolean;
  includeWebSearch: boolean;
  fallbackToAdaptationIfMissing: boolean;
  reimportOptions: ReimportPreservationOptions;
}

interface BatchImportRunnerProps {
  mode: BatchImportMode;
  initialItems: BatchQueueItem[];
  isDarkMode?: boolean;
  onBookImported?: (record: ImportedCatalogRecord) => Promise<void> | void;
  onOpenNovel?: (novelId: string) => void;
  onOpenInSingleImporter?: (draft: BookImportDraft) => void;
  onRunningChange?: (isRunning: boolean) => void;
}

function makeInitialBatchItemState(item: BatchQueueItem): BatchItemState {
  return {
    item,
    status: "pending",
    statusMessage: "Waiting in batch queue",
    progressPercent: 0,
    actualCostUsd: 0,
    error: null,
    publishedNovelId: null,
    job: null,
    logs: [],
  };
}

function closestAdaptationChapterPreset(target: number): number {
  return [...ADAPTATION_BOUNDS.chapterPresets].reduce((prev, curr) =>
    Math.abs(curr - target) < Math.abs(prev - target) ? curr : prev,
  );
}

export const BatchImportRunner: React.FC<BatchImportRunnerProps> = ({
  mode,
  initialItems,
  isDarkMode = true,
  onBookImported,
  onOpenNovel,
  onOpenInSingleImporter,
  onRunningChange,
}) => {
  const [batchItems, setBatchItems] = useState<BatchItemState[]>(() =>
    initialItems.map(makeInitialBatchItemState),
  );
  const [settings, setSettings] = useState<BatchRunSettings>(() => ({
    autoPublish: true,
    includeAbridged: true,
    generateCover: true,
    runCoverCritic: true,
    generateSprites: true,
    autoAssignVoices: true,
    runValidationHarness: true,
    indexForSearch: true,
    generateEmbeddings: true,
    continueOnError: true,
    includeWebSearch: false,
    fallbackToAdaptationIfMissing: false,
    reimportOptions: { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS },
  }));

  const [isRunning, setIsRunning] = useState(false);
  const [isPauseRequested, setIsPauseRequested] = useState(false);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(true);
  const [expandedLogIds, setExpandedLogIds] = useState<Set<string>>(() => new Set());
  const [publishingIds, setPublishingIds] = useState<Set<string>>(() => new Set());
  const [isPublishingAll, setIsPublishingAll] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);

  const itemsRef = useRef<BatchItemState[]>(batchItems);
  const settingsRef = useRef<BatchRunSettings>(settings);
  const runningRef = useRef(false);
  const pauseRequestedRef = useRef(false);
  const skipItemIdRef = useRef<string | null>(null);
  const savedJobIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    itemsRef.current = batchItems;
  }, [batchItems]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pauseRequestedRef.current = true;
    };
  }, []);

  const updateItemState = useCallback(
    (itemId: string, updater: (prev: BatchItemState) => BatchItemState) => {
      setBatchItems((prev) => {
        const next = prev.map((entry) => (entry.item.id === itemId ? updater(entry) : entry));
        itemsRef.current = next;
        return next;
      });
    },
    [],
  );

  const appendItemLog = useCallback(
    (itemId: string, message: string) => {
      const ts = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      updateItemState(itemId, (prev) => ({
        ...prev,
        logs: [...prev.logs.slice(-60), `[${ts}] ${message}`],
      }));
    },
    [updateItemState],
  );

  const persistPublishedJob = useCallback(
    async (item: BatchQueueItem, completedJob: ClientImportJobSnapshot) => {
      if (
        completedJob.status !== "completed" ||
        !completedJob.result?.record ||
        savedJobIdsRef.current.has(completedJob.jobId)
      ) {
        return;
      }
      savedJobIdsRef.current.add(completedJob.jobId);
      invalidateClientNovelCache(completedJob.novelId);
      await saveImportedCatalogRecord(completedJob.result.record);
      if (item.queueItemId) {
        await updateImportQueueItem(item.queueItemId, {
          status: "imported",
          importedNovelId: completedJob.novelId,
        }).catch(() => {});
      }
      await onBookImported?.(completedJob.result.record);
    },
    [onBookImported],
  );

  const processSingleBatchItem = useCallback(
    async (entry: BatchItemState): Promise<"completed" | "awaiting_review" | "paused" | "skipped" | "failed"> => {
      const { item } = entry;
      const cfg = settingsRef.current;
      const isReimport = item.mode === "reimport";

      const isSkipped = () => skipItemIdRef.current === item.id;
      const isPaused = () => pauseRequestedRef.current || !mountedRef.current;

      try {
        let currentJob: ClientImportJobSnapshot | null = null;

        // Resume directly from an existing S3 scratch checkpoint when possible
        if (
          entry.jobId &&
          entry.job?.hasScratchCheckpoint &&
          (entry.status === "paused" || entry.status === "failed")
        ) {
          currentJob = entry.job;
          updateItemState(item.id, (prev) => ({
            ...prev,
            status: "running",
            error: null,
            statusMessage: `Resuming from S3 checkpoint (${currentJob?.stageLabel || "in progress"})…`,
          }));
          appendItemLog(item.id, `Resuming scratch job ${entry.jobId} from S3 checkpoint.`);
        } else {
          updateItemState(item.id, (prev) => ({
            ...prev,
            status: "resolving",
            error: null,
            progressPercent: 2,
            statusMessage: isReimport
              ? "Inspecting existing S3 assets…"
              : "Resolving book source…",
          }));

          // 1. For reimports, inspect existing S3 assets so we can skip cover generation at $0 when preserved
          let existingCoverExists = false;
          if (isReimport && item.novelId) {
            try {
              const { snapshot } = await fetchReimportSnapshot(item.novelId);
              existingCoverExists = Boolean(snapshot.cover.exists);
              appendItemLog(
                item.id,
                `S3 snapshot: ${snapshot.characterCount} chars, cover=${existingCoverExists ? "exists" : "none"}, sprites=${snapshot.characterAudit.spriteCharacterIds.length}.`,
              );
            } catch (snapErr: any) {
              appendItemLog(
                item.id,
                `S3 snapshot warning (continuing): ${snapErr?.message || "unavailable"}`,
              );
            }
          }

          if (isSkipped()) {
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "skipped",
              statusMessage: "Skipped by user",
            }));
            return "skipped";
          }
          if (isPaused()) {
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "paused",
              statusMessage: "Paused before analysis",
            }));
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

          let analysisResult: Awaited<ReturnType<typeof analyzeBookForImport>> | null = null;
          let resolvedSourceLabel = "";
          let resolvedCulture = "british";
          let resolvedYear = item.year || "";
          let resolvedGrRating = item.goodreadsRating ?? null;
          let resolvedGrUrl = item.goodreadsUrl || "";
          let resolvedBookScore = item.greatestBooksScore ?? null;
          let resolvedAuthorScore = item.greatestAuthorScore ?? null;

          const runAdaptationAnalysis = async (reasonLabel: string) => {
            updateItemState(item.id, (prev) => ({
              ...prev,
              statusMessage: "Researching grounded editorial adaptation…",
              progressPercent: 5,
            }));
            appendItemLog(item.id, `${reasonLabel} — running grounded adaptation research.`);
            const research = await researchBookAdaptation({
              title: item.title,
              author: item.author,
              year: item.year,
              desiredChapters: ADAPTATION_BOUNDS.defaultChapters,
            });
            const chapters = research.recommendedChapters
              ? closestAdaptationChapterPreset(research.recommendedChapters)
              : ADAPTATION_BOUNDS.defaultChapters;
            if (research.culture) resolvedCulture = research.culture;
            if (!resolvedYear && research.year) resolvedYear = research.year;
            if (resolvedGrRating == null && research.goodreadsRating != null) {
              resolvedGrRating = research.goodreadsRating;
            }
            if (!resolvedGrUrl && research.goodreadsUrl) {
              resolvedGrUrl = research.goodreadsUrl;
            }
            if (resolvedBookScore == null && research.suggestedGreatestBooksScore != null) {
              resolvedBookScore = research.suggestedGreatestBooksScore;
            }
            if (resolvedAuthorScore == null && research.suggestedGreatestAuthorScore != null) {
              resolvedAuthorScore = research.suggestedGreatestAuthorScore;
            }
            appendItemLog(
              item.id,
              `Adaptation brief ready (${chapters} chapters, culture=${resolvedCulture}). Analyzing…`,
            );
            updateItemState(item.id, (prev) => ({
              ...prev,
              statusMessage: `Analyzing ${chapters}-chapter editorial adaptation…`,
              progressPercent: 8,
            }));
            const analyzed = await analyzeBookForImport({
              adaptationMode: true,
              adaptationSynopsis: research.synopsisBrief,
              adaptationChapters: chapters,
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
            // Public-domain text discovery & analysis — always look for Standard Ebooks EPUB first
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

            if (queueUrlIsStandardEbooks) {
              pushCandidate("Standard Ebooks · EPUB", item.sourceUrl!);
            } else {
              const query = item.author ? `${item.title} ${item.author}` : item.title;
              updateItemState(item.id, (prev) => ({
                ...prev,
                statusMessage: "Searching Standard Ebooks & public-domain archives…",
                progressPercent: 4,
              }));
              appendItemLog(
                item.id,
                `Searching Standard Ebooks first (plus public-domain archives) for "${query}"…`,
              );
              const searchRes = await searchMultiArchiveBookSources(query, cfg.includeWebSearch);
              searchedArchives = true;
              const matched = pickBestMatchingArchiveSources(
                searchRes.results,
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
              appendItemLog(
                item.id,
                `Found ${searchRes.results.length} raw results → ${matched.length} high-confidence match${matched.length === 1 ? "" : "es"} (${standardEbooksMatches.length} Standard Ebooks EPUB).`,
              );
              // 1. Standard Ebooks EPUB matches strictly first
              for (const m of standardEbooksMatches) {
                pushCandidate(`${m.sourceLabel} · ${m.format.toUpperCase()}`, m.textUrl);
              }
              // 2. Existing direct queue URL (e.g. Gutenberg .txt) next
              if (queueUrlIsPublicDomain && item.sourceUrl) {
                pushCandidate("Queue Source URL", item.sourceUrl);
              }
              // 3. Remaining high-confidence archive fallbacks (Gutenberg, Wikisource, IA, Web)
              for (const m of otherMatches) {
                pushCandidate(`${m.sourceLabel} · ${m.format.toUpperCase()}`, m.textUrl);
              }
            }

            let lastAnalyzeError: string | null = null;
            for (const candidate of candidatesToTry) {
              if (isSkipped() || isPaused()) break;
              try {
                updateItemState(item.id, (prev) => ({
                  ...prev,
                  statusMessage: `Fetching & analyzing ${candidate.label}…`,
                  progressPercent: 7,
                }));
                appendItemLog(item.id, `Analyzing ${candidate.label} (${candidate.url})`);
                const analyzed = await analyzeBookForImport({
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
                appendItemLog(item.id, `Candidate failed (${candidate.label}): ${lastAnalyzeError}`);
              }
            }

            // If a direct Standard Ebooks queue URL failed and we haven't searched archives yet, run archive search backup
            if (
              !analysisResult &&
              !searchedArchives &&
              queueUrlIsStandardEbooks &&
              !isSkipped() &&
              !isPaused()
            ) {
              const query = item.author ? `${item.title} ${item.author}` : item.title;
              appendItemLog(
                item.id,
                `Direct Standard Ebooks URL failed; searching public-domain archives for "${query}"…`,
              );
              const searchRes = await searchMultiArchiveBookSources(query, cfg.includeWebSearch);
              const matched = pickBestMatchingArchiveSources(
                searchRes.results,
                item.title,
                item.author,
                3,
              ).filter((m) => !seenCandidateUrls.has(m.textUrl.trim()));
              for (const m of matched) {
                if (isSkipped() || isPaused()) break;
                try {
                  const label = `${m.sourceLabel} · ${m.format.toUpperCase()}`;
                  updateItemState(item.id, (prev) => ({
                    ...prev,
                    statusMessage: `Fetching & analyzing ${label}…`,
                    progressPercent: 7,
                  }));
                  const analyzed = await analyzeBookForImport({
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
                  appendItemLog(item.id, `Backup candidate failed: ${lastAnalyzeError}`);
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
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "skipped",
              statusMessage: "Skipped by user",
            }));
            return "skipped";
          }
          if (isPaused()) {
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "paused",
              statusMessage: "Paused before starting pipeline job",
            }));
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
            isReimport && item.novelId
              ? item.novelId
              : analysisResult.metrics.suggestedId;

          const finalBookScore =
            resolvedBookScore ?? analysisResult.metrics.suggestedGreatestBooksScore ?? null;
          const finalAuthorScore =
            resolvedAuthorScore ?? analysisResult.metrics.suggestedGreatestAuthorScore ?? null;

          appendItemLog(
            item.id,
            `Analyzed (${analysisResult.metrics.chapterCount} ch, est. ${formatUsd(analysisResult.estimate.expectedUsd)}). Starting S3 pipeline job for "${targetNovelId}"…`,
          );

          updateItemState(item.id, (prev) => ({
            ...prev,
            status: "running",
            resolvedSourceLabel,
            resolvedBookMode,
            progressPercent: 10,
            statusMessage: "Creating S3 scratch workspace…",
          }));

          currentJob = await startBookImportJob({
            analysisToken: analysisResult.analysisToken,
            novelId: targetNovelId,
            title: isReimport && item.title.trim() ? item.title : analysisResult.metrics.title || item.title,
            author: isReimport && item.author.trim() ? item.author : analysisResult.metrics.author || item.author,
            year: resolvedYear || analysisResult.metrics.year || undefined,
            culture: resolvedCulture,
            greatestBooksScore: finalBookScore,
            greatestAuthorScore: finalAuthorScore,
            goodreadsRating: resolvedGrRating,
            goodreadsUrl: resolvedGrUrl || undefined,
            shortOverview: item.shortOverview || undefined,
            isReimport,
            reimportOptions: isReimport ? cfg.reimportOptions : undefined,
            options: finalJobOptions,
          });

          updateItemState(item.id, (prev) => ({
            ...prev,
            jobId: currentJob!.jobId,
            job: currentJob,
            statusMessage: currentJob!.stageLabel || "Pipeline started",
            progressPercent: Math.max(10, currentJob!.progressPercent),
            actualCostUsd: currentJob!.actualCostUsd || 0,
            logs: currentJob!.logs.length > 0 ? currentJob!.logs : prev.logs,
          }));
        }

        // 2. Drive the resumable server step loop until completion, review gate, pause, skip, or error
        if (!currentJob) {
          throw new Error("Import job was not initialized.");
        }

        while (true) {
          if (isSkipped()) {
            try {
              await cancelBookImportJob(currentJob.jobId);
            } catch {
              // ignore cancel error on skip
            }
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "skipped",
              statusMessage: "Skipped by user (checkpoint saved in S3)",
            }));
            return "skipped";
          }

          if (isPaused()) {
            try {
              const pausedSnap = await cancelBookImportJob(currentJob.jobId);
              currentJob = pausedSnap;
            } catch {
              // keep latest snapshot
            }
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "paused",
              job: currentJob,
              statusMessage: `Paused at ${currentJob?.stageLabel || "checkpoint"} (resumable)`,
            }));
            return "paused";
          }

          const { job, hasMoreSteps } = await stepBookImportJob(currentJob.jobId, {
            shouldAbort: () => isPaused() || isSkipped(),
            onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
              const sec = Math.max(1, Math.round(delayMs / 1000));
              const retryMsg = `Temporary glitch (${reason}) — retrying in ${sec}s (${attempt}/${maxRetries})…`;
              updateItemState(item.id, (prev) => ({
                ...prev,
                statusMessage: retryMsg,
              }));
              appendItemLog(item.id, retryMsg);
            },
          });
          currentJob = job;

          updateItemState(item.id, (prev) => ({
            ...prev,
            job,
            jobId: job.jobId,
            progressPercent: job.progressPercent,
            actualCostUsd: job.actualCostUsd || 0,
            statusMessage: job.stageLabel || prev.statusMessage,
            logs: job.logs.length > 0 ? job.logs : prev.logs,
          }));

          if (job.status === "completed") {
            updateItemState(item.id, (prev) => ({
              ...prev,
              statusMessage: "Syncing catalog record to Firebase…",
              progressPercent: 99,
            }));
            await persistPublishedJob(item, job);
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "completed",
              progressPercent: 100,
              publishedNovelId: job.novelId,
              statusMessage: isReimport
                ? "Reimported & published to S3 + Firebase"
                : "Imported & published to S3 + Firebase",
              actualCostUsd: job.actualCostUsd || 0,
            }));
            return "completed";
          }

          if (job.status === "awaiting_review") {
            // If user enabled Straight-Through Processing (even mid-run or on a resumed draft),
            // automatically approve & publish without pausing for manual review.
            if (settingsRef.current.autoPublish) {
              appendItemLog(
                item.id,
                "Straight-through processing active — auto-approving & publishing book…",
              );
              updateItemState(item.id, (prev) => ({
                ...prev,
                status: "running",
                job,
                progressPercent: Math.max(94, job.progressPercent),
                statusMessage: "Auto-approving & publishing to S3 + Firebase…",
                actualCostUsd: job.actualCostUsd || 0,
              }));
              const published = await publishBookImportJob(job.jobId, {
                shouldAbort: () => isPaused() || isSkipped(),
                onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
                  const sec = Math.max(1, Math.round(delayMs / 1000));
                  const retryMsg = `Auto-publish glitch (${reason}) — retrying in ${sec}s (${attempt}/${maxRetries})…`;
                  updateItemState(item.id, (prev) => ({
                    ...prev,
                    statusMessage: retryMsg,
                  }));
                  appendItemLog(item.id, retryMsg);
                },
              });
              await persistPublishedJob(item, published);
              updateItemState(item.id, (prev) => ({
                ...prev,
                status: "completed",
                job: published,
                progressPercent: 100,
                publishedNovelId: published.novelId,
                statusMessage: isReimport
                  ? "Auto-approved · Reimported & published to S3 + Firebase"
                  : "Auto-approved · Imported & published to S3 + Firebase",
                actualCostUsd: published.actualCostUsd || 0,
              }));
              return "completed";
            }

            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "awaiting_review",
              statusMessage: "Ready at Review Gate — approve or inspect in Importer",
              actualCostUsd: job.actualCostUsd || 0,
            }));
            return "awaiting_review";
          }

          if (job.status === "failed") {
            throw new Error(job.error || "Import pipeline failed");
          }

          if (job.status === "cancelled") {
            updateItemState(item.id, (prev) => ({
              ...prev,
              status: "paused",
              statusMessage: "Paused (checkpoint preserved)",
            }));
            return "paused";
          }

          if (!hasMoreSteps) {
            break;
          }
        }

        return "paused";
      } catch (err: any) {
        const message = err?.message || "Unexpected error during batch import";
        updateItemState(item.id, (prev) => ({
          ...prev,
          status: "failed",
          error: message,
          statusMessage: "Failed",
        }));
        appendItemLog(item.id, `ERROR: ${message}`);
        return "failed";
      }
    },
    [appendItemLog, persistPublishedJob, updateItemState],
  );

  const runBatchLoop = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    pauseRequestedRef.current = false;
    skipItemIdRef.current = null;
    setIsRunning(true);
    setIsPauseRequested(false);
    setBatchNotice(null);
    setShowSettings(false);

    try {
      while (true) {
        if (pauseRequestedRef.current || !mountedRef.current) break;
        const nextEntry = itemsRef.current.find(
          (e) => e.status === "pending" || e.status === "paused",
        );
        if (!nextEntry) break;

        setActiveItemId(nextEntry.item.id);
        const outcome = await processSingleBatchItem(nextEntry);
        if (skipItemIdRef.current === nextEntry.item.id) {
          skipItemIdRef.current = null;
        }

        if (outcome === "paused") {
          break;
        }
        if (outcome === "failed" && !settingsRef.current.continueOnError) {
          setBatchNotice(
            `Stopped batch after "${nextEntry.item.title}" failed (Continue on error is off).`,
          );
          break;
        }
      }
    } finally {
      runningRef.current = false;
      if (mountedRef.current) {
        setIsRunning(false);
        setIsPauseRequested(false);
        setActiveItemId(null);
      }
    }
  }, [processSingleBatchItem]);

  const handlePauseBatch = () => {
    pauseRequestedRef.current = true;
    setIsPauseRequested(true);
    setBatchNotice("Pausing after the current step finishes (S3 checkpoint will be saved)…");
  };

  const handleSkipCurrent = () => {
    if (!activeItemId) return;
    skipItemIdRef.current = activeItemId;
    setBatchNotice("Skipping current book after the active step finishes…");
  };

  const handleRetryFailed = () => {
    setBatchItems((prev) => {
      const next = prev.map((entry) =>
        entry.status === "failed"
          ? {
              ...entry,
              status: "pending" as BatchItemStatus,
              error: null,
              statusMessage: entry.job?.hasScratchCheckpoint
                ? "Queued to resume from S3 checkpoint"
                : "Queued for retry",
            }
          : entry,
      );
      itemsRef.current = next;
      return next;
    });
    if (!runningRef.current) {
      setTimeout(() => {
        void runBatchLoop();
      }, 0);
    }
  };

  const handleRetrySingle = (itemId: string) => {
    setBatchItems((prev) => {
      const next = prev.map((entry) =>
        entry.item.id === itemId
          ? {
              ...entry,
              status: "pending" as BatchItemStatus,
              error: null,
              statusMessage: "Queued for retry",
            }
          : entry,
      );
      itemsRef.current = next;
      return next;
    });
    if (!runningRef.current) {
      setTimeout(() => {
        void runBatchLoop();
      }, 0);
    }
  };

  const handleApproveAndPublish = async (entry: BatchItemState) => {
    if (!entry.jobId || publishingIds.has(entry.item.id)) return;
    setPublishingIds((prev) => new Set(prev).add(entry.item.id));
    updateItemState(entry.item.id, (prev) => ({
      ...prev,
      statusMessage: "Publishing to S3 & syncing Firebase…",
      error: null,
    }));
    try {
      const published = await publishBookImportJob(entry.jobId, {
        onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
          const sec = Math.max(1, Math.round(delayMs / 1000));
          const retryMsg = `Publish glitch (${reason}) — retrying in ${sec}s (${attempt}/${maxRetries})…`;
          updateItemState(entry.item.id, (prev) => ({
            ...prev,
            statusMessage: retryMsg,
          }));
          appendItemLog(entry.item.id, retryMsg);
        },
      });
      await persistPublishedJob(entry.item, published);
      updateItemState(entry.item.id, (prev) => ({
        ...prev,
        status: "completed",
        job: published,
        progressPercent: 100,
        actualCostUsd: published.actualCostUsd || prev.actualCostUsd,
        publishedNovelId: published.novelId,
        statusMessage:
          entry.item.mode === "reimport"
            ? "Reimported & published to S3 + Firebase"
            : "Imported & published to S3 + Firebase",
      }));
    } catch (err: any) {
      updateItemState(entry.item.id, (prev) => ({
        ...prev,
        error: err?.message || "Failed to publish staged book",
        statusMessage: "Publish failed — retry or inspect in Importer",
      }));
    } finally {
      setPublishingIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.item.id);
        return next;
      });
    }
  };

  const handlePublishAllReviewed = async () => {
    if (isPublishingAll) return;
    const ready = itemsRef.current.filter(
      (e) => e.status === "awaiting_review" && Boolean(e.jobId),
    );
    if (ready.length === 0) return;
    setIsPublishingAll(true);
    try {
      for (const entry of ready) {
        await handleApproveAndPublish(entry);
      }
    } finally {
      if (mountedRef.current) setIsPublishingAll(false);
    }
  };

  const handleMoveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= batchItems.length) return;
    setBatchItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      itemsRef.current = copy;
      return copy;
    });
  };

  const handleRemoveItem = (itemId: string) => {
    setBatchItems((prev) => {
      const next = prev.filter((e) => e.item.id !== itemId);
      itemsRef.current = next;
      return next;
    });
  };

  const toggleLogExpanded = (itemId: string) => {
    setExpandedLogIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const stats = useMemo(() => {
    let pending = 0;
    let paused = 0;
    let active = 0;
    let review = 0;
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    let totalCostUsd = 0;
    let progressSum = 0;

    for (const e of batchItems) {
      totalCostUsd += e.actualCostUsd || 0;
      if (e.status === "pending") pending++;
      else if (e.status === "paused") {
        paused++;
        progressSum += e.progressPercent;
      } else if (e.status === "resolving" || e.status === "running") {
        active++;
        progressSum += e.progressPercent;
      } else if (e.status === "awaiting_review") {
        review++;
        progressSum += 92;
      } else if (e.status === "completed") {
        completed++;
        progressSum += 100;
      } else if (e.status === "failed") {
        failed++;
        progressSum += e.progressPercent;
      } else if (e.status === "skipped") {
        skipped++;
        progressSum += 100;
      }
    }

    const total = batchItems.length;
    const overallPercent = total > 0 ? Math.round(progressSum / total) : 0;
    return {
      total,
      pending,
      paused,
      active,
      review,
      completed,
      failed,
      skipped,
      totalCostUsd,
      overallPercent,
      hasRunnable: pending + paused > 0,
    };
  }, [batchItems]);

  const cardBg = isDarkMode
    ? "bg-[#1b1713] border-[#2f2922]"
    : "bg-white border-[#e2dacd]";
  const subtlePanelBg = isDarkMode
    ? "bg-[#14110e] border-[#2a241e]"
    : "bg-[#f6f2ea] border-[#e5dfd3]";
  const mutedText = isDarkMode ? "text-[#9c9284]" : "text-[#665e53]";

  const isReimportBatch = mode === "reimport";

  return (
    <div className="space-y-4">
      {/* Top Batch Control Bar & Summary */}
      <div className={cn("rounded-xl border p-4 space-y-3.5", cardBg)}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-xs font-semibold",
                  isReimportBatch
                    ? isDarkMode
                      ? "text-amber-300"
                      : "text-amber-800"
                    : isDarkMode
                      ? "text-[#e5d4b8]"
                      : "text-[#5f4c35]",
                )}
              >
                {isReimportBatch ? (
                  <RefreshCw className="w-3.5 h-3.5" />
                ) : (
                  <Layers className="w-3.5 h-3.5" />
                )}
                <span>
                  {stats.total} {stats.total === 1 ? "book" : "books"} in{" "}
                  {isReimportBatch ? "Batch Reimport" : "Batch Import"}
                </span>
              </span>
              <span className={cn("text-xs tabular-nums", mutedText)}>
                · {stats.completed} published
                {stats.review > 0 ? ` · ${stats.review} awaiting review` : ""}
                {stats.failed > 0 ? ` · ${stats.failed} failed` : ""}
                {stats.skipped > 0 ? ` · ${stats.skipped} skipped` : ""}
                {stats.pending + stats.paused > 0
                  ? ` · ${stats.pending + stats.paused} remaining`
                  : ""}
              </span>
            </div>

            <div className={cn("mt-1 flex items-center gap-3 text-[11px] tabular-nums", mutedText)}>
              <span className="inline-flex items-center gap-1">
                <DollarSign className="w-3 h-3 text-emerald-500" />
                Actual spend:{" "}
                <strong className={isDarkMode ? "text-[#ece6dd]" : "text-[#1a1a1a]"}>
                  {formatUsd(stats.totalCostUsd)}
                </strong>
              </span>
              <span>·</span>
              <span>
                Mode:{" "}
                <strong className={isDarkMode ? "text-[#ece6dd]" : "text-[#1a1a1a]"}>
                  {settings.autoPublish
                    ? "Straight-Through (Auto-Approve)"
                    : "Review Gate (Manual Approval)"}
                </strong>
              </span>
              <span>·</span>
              <span>Runs sequentially with S3 checkpoints</span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowSettings((v) => !v)}
              className={cn(
                "h-8 px-2.5 text-xs rounded-lg gap-1.5 cursor-pointer",
                isDarkMode
                  ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                  : "bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]",
              )}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Options</span>
              {showSettings ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </Button>

            {stats.review > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={isPublishingAll}
                onClick={() => void handlePublishAllReviewed()}
                className="h-8 px-3 text-xs font-semibold rounded-lg gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
              >
                {isPublishingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Rocket className="w-3.5 h-3.5" />
                )}
                <span>Publish All Reviewed ({stats.review})</span>
              </Button>
            )}

            {!isRunning && stats.failed > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRetryFailed}
                className={cn(
                  "h-8 px-2.5 text-xs font-medium rounded-lg gap-1.5 cursor-pointer",
                  isDarkMode
                    ? "bg-rose-950/30 border-rose-800/50 text-rose-300 hover:bg-rose-950/55"
                    : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                )}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Failed ({stats.failed})</span>
              </Button>
            )}

            {isRunning ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!activeItemId}
                  onClick={handleSkipCurrent}
                  className={cn(
                    "h-8 px-2.5 text-xs font-medium rounded-lg gap-1.5 cursor-pointer",
                    isDarkMode
                      ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                      : "bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]",
                  )}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Skip Current</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPauseRequested}
                  onClick={handlePauseBatch}
                  className="h-8 px-3 text-xs font-semibold rounded-lg gap-1.5 bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{isPauseRequested ? "Pausing…" : "Pause Batch"}</span>
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={!stats.hasRunnable}
                onClick={() => void runBatchLoop()}
                className={cn(
                  "h-8 px-3.5 text-xs font-semibold rounded-lg gap-1.5 text-white cursor-pointer disabled:opacity-45",
                  isReimportBatch
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-[#8b7355] hover:bg-[#735e44]",
                )}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {stats.paused > 0
                    ? `Resume Batch (${stats.pending + stats.paused})`
                    : isReimportBatch
                      ? `Start Batch Reimport (${stats.pending})`
                      : `Start Batch Import (${stats.pending})`}
                </span>
              </Button>
            )}
          </div>
        </div>

        {/* Always-Visible Straight-Through vs Manual Review Mode Switcher */}
        <div
          className={cn(
            "rounded-lg border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
            isDarkMode
              ? "bg-[#191612] border-[#2e2822]"
              : "bg-[#faf7f2] border-[#e5ded2]",
          )}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              {settings.autoPublish ? (
                <Rocket className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              )}
              <span>Approval Workflow</span>
            </div>
            <p className={cn("text-[11px] mt-0.5", mutedText)}>
              {settings.autoPublish
                ? "Straight-through processing: each book is automatically approved and published to S3, search & Firebase with zero manual stops."
                : "Manual review gate: each book pauses after voice casting so you can inspect covers, sprites & validation before publishing."}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="Batch approval mode"
            className={cn(
              "inline-flex items-center p-0.5 rounded-lg border shrink-0 self-start sm:self-center",
              isDarkMode
                ? "bg-[#12100d] border-[#2e2822]"
                : "bg-[#efe9df] border-[#d9d0c1]",
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={settings.autoPublish}
              onClick={() => {
                settingsRef.current = { ...settingsRef.current, autoPublish: true };
                setSettings((prev) => ({ ...prev, autoPublish: true }));
              }}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5",
                settings.autoPublish
                  ? "bg-emerald-600 text-white shadow-xs"
                  : isDarkMode
                    ? "text-[#a89e92] hover:text-[#ece6dd]"
                    : "text-[#63594d] hover:text-[#1f1b16]",
              )}
            >
              <Rocket className="w-3 h-3" />
              <span>Straight-Through (Auto)</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!settings.autoPublish}
              onClick={() => {
                settingsRef.current = { ...settingsRef.current, autoPublish: false };
                setSettings((prev) => ({ ...prev, autoPublish: false }));
              }}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5",
                !settings.autoPublish
                  ? "bg-amber-600 text-white shadow-xs"
                  : isDarkMode
                    ? "text-[#a89e92] hover:text-[#ece6dd]"
                    : "text-[#63594d] hover:text-[#1f1b16]",
              )}
            >
              <Eye className="w-3 h-3" />
              <span>Manual Review Gate</span>
            </button>
          </div>
        </div>

        {/* Overall Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className={mutedText}>
              {isRunning
                ? "Batch pipeline running sequentially…"
                : stats.total > 0 && stats.completed === stats.total
                  ? "All books in batch completed!"
                  : stats.paused > 0
                    ? "Batch paused — S3 checkpoints preserved for resume"
                    : "Ready to run"}
            </span>
            <span className="font-semibold">{stats.overallPercent}%</span>
          </div>
          <div
            className={cn(
              "h-2 w-full rounded-full overflow-hidden",
              isDarkMode ? "bg-[#28221c]" : "bg-[#e9e2d6]",
            )}
          >
            <div
              className={cn(
                "h-full transition-all duration-300 rounded-full",
                stats.failed > 0 && !isRunning && stats.completed < stats.total
                  ? "bg-amber-500"
                  : isReimportBatch
                    ? "bg-amber-500"
                    : "bg-emerald-500",
              )}
              style={{ width: `${stats.overallPercent}%` }}
            />
          </div>
        </div>

        {batchNotice && (
          <div
            className={cn(
              "text-xs px-3 py-2 rounded-lg border flex items-center justify-between gap-2",
              isDarkMode
                ? "bg-amber-950/25 border-amber-800/45 text-amber-200"
                : "bg-amber-50 border-amber-200 text-amber-900",
            )}
          >
            <span>{batchNotice}</span>
            <button
              type="button"
              onClick={() => setBatchNotice(null)}
              className="text-[11px] underline underline-offset-2 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Shared Pipeline & Reimport Options Panel */}
      {showSettings && (
        <div className={cn("rounded-xl border p-4 space-y-4", subtlePanelBg)}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Pipeline Options */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Shared Pipeline Settings</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.autoPublish}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      settingsRef.current = { ...settingsRef.current, autoPublish: nextVal };
                      setSettings((prev) => ({ ...prev, autoPublish: nextVal }));
                    }}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block font-medium">
                      Straight-Through (Auto-Approve)
                    </strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Automatically approves &amp; publishes each book without Review Gate stops
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.includeAbridged}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, includeAbridged: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Include Abridged Edition</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Generates both full &amp; abridged datasets
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.generateCover}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        generateCover: e.target.checked,
                        runCoverCritic: e.target.checked ? prev.runCoverCritic : false,
                      }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Generate Cover Art</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      {isReimportBatch
                        ? "Auto-skipped ($0) when existing cover is preserved"
                        : "Creates cover, thumbnail & critic pass"}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.generateSprites}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, generateSprites: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Generate Character Sprites</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Creates missing cast portraits (JPEG, max 15)
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.autoAssignVoices}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, autoAssignVoices: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Auto-Assign Voices</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Assigns ElevenLabs voices &amp; syncs registry
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.indexForSearch}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        indexForSearch: e.target.checked,
                        generateEmbeddings: e.target.checked ? prev.generateEmbeddings : false,
                      }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Search Index &amp; Embeddings</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Indexes passages in SQL + vector search
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* Batch Discovery & Resilience Options */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <FastForward className="w-3.5 h-3.5 text-amber-500" />
                <span>Source Resolution &amp; Error Handling</span>
              </div>
              <div className="space-y-2 text-xs">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.continueOnError}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, continueOnError: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Continue batch if a book fails</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Failed books can be retried or opened individually afterward
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.includeWebSearch}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, includeWebSearch: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Include Web Search archive fallback</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Broadens discovery beyond Standard Ebooks, Gutenberg, Wikisource &amp; IA
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.fallbackToAdaptationIfMissing}
                    disabled={isRunning}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        fallbackToAdaptationIfMissing: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">
                      Fallback to Editorial Adaptation if no public-domain text found
                    </strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Post-1930 works always use Editorial Adaptation automatically
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Reimport Asset Preservation Options */}
          {isReimportBatch && (
            <div
              className={cn(
                "pt-3 border-t space-y-2",
                isDarkMode ? "border-[#2a241e]" : "border-[#e3dcd0]",
              )}
            >
              <div className="text-xs font-semibold text-amber-500">
                Reimport Asset Preservation (applied to every book in this batch)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                {(
                  [
                    ["preserveCover", "Preserve Existing Cover"],
                    ["preserveThematicBackgrounds", "Preserve Thematic BGs"],
                    ["preserveSpritesAndCharacterIds", "Preserve Sprites & Cast IDs"],
                    ["preserveVoices", "Preserve Valid Voices"],
                    ["preserveMetadata", "Preserve Valid Metadata"],
                    ["cleanStaleAudio", "Clean Stale Audio"],
                    ["cleanStaleSceneBackgrounds", "Clean Stale Scene BGs"],
                    ["useAdaptiveSourceParser", "Adaptive LLM Source Parser"],
                  ] as Array<[keyof ReimportPreservationOptions, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={settings.reimportOptions[key]}
                      disabled={isRunning}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          reimportOptions: {
                            ...prev.reimportOptions,
                            [key]: e.target.checked,
                          },
                        }))
                      }
                      className="accent-amber-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-Book Queue List */}
      <div className="space-y-2.5">
        {batchItems.length === 0 ? (
          <div className={cn("rounded-xl border p-8 text-center text-xs", cardBg, mutedText)}>
            No books remaining in this batch. Return to the queue to select books.
          </div>
        ) : (
          batchItems.map((entry, idx) => {
            const { item } = entry;
            const isActive = activeItemId === item.id;
            const isPublishing = publishingIds.has(item.id);
            const isLogExpanded = expandedLogIds.has(item.id);
            const canReorder = !isRunning && entry.status === "pending";
            const defaultToAdapt = shouldDefaultToAdaptation(item);

            const statusBadge = (() => {
              switch (entry.status) {
                case "completed":
                  return {
                    label: "Published",
                    className: isDarkMode
                      ? "bg-emerald-950/50 text-emerald-300 border-emerald-700/50"
                      : "bg-emerald-50 text-emerald-800 border-emerald-300",
                  };
                case "awaiting_review":
                  return {
                    label: "Awaiting Review",
                    className: isDarkMode
                      ? "bg-amber-950/50 text-amber-300 border-amber-700/50"
                      : "bg-amber-50 text-amber-800 border-amber-300",
                  };
                case "resolving":
                case "running":
                  return {
                    label: entry.status === "resolving" ? "Resolving" : "Running",
                    className: isDarkMode
                      ? "bg-sky-950/50 text-sky-300 border-sky-700/50"
                      : "bg-sky-50 text-sky-800 border-sky-300",
                  };
                case "paused":
                  return {
                    label: "Paused",
                    className: isDarkMode
                      ? "bg-amber-950/40 text-amber-200 border-amber-700/40"
                      : "bg-amber-50 text-amber-800 border-amber-200",
                  };
                case "failed":
                  return {
                    label: "Failed",
                    className: isDarkMode
                      ? "bg-rose-950/50 text-rose-300 border-rose-800/50"
                      : "bg-rose-50 text-rose-800 border-rose-300",
                  };
                case "skipped":
                  return {
                    label: "Skipped",
                    className: isDarkMode
                      ? "bg-neutral-800/60 text-neutral-400 border-neutral-700"
                      : "bg-neutral-100 text-neutral-600 border-neutral-300",
                  };
                default:
                  return {
                    label: "Queued",
                    className: isDarkMode
                      ? "bg-[#231e19] text-[#b8afa2] border-[#342d26]"
                      : "bg-[#f3efe7] text-[#5a5248] border-[#ddd5c8]",
                  };
              }
            })();

            return (
              <div
                key={item.id}
                className={cn(
                  "rounded-xl border p-3.5 transition-colors",
                  cardBg,
                  isActive &&
                    (isDarkMode
                      ? "border-amber-500/60 bg-[#201b15]"
                      : "border-amber-400 bg-[#fffdf8]"),
                )}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className={cn("text-[11px] font-mono tabular-nums", mutedText)}>
                        #{idx + 1}
                      </span>
                      <h4 className="font-serif font-bold text-sm leading-snug">
                        {item.title}
                      </h4>
                      {item.year && (
                        <span className={cn("text-xs tabular-nums", mutedText)}>
                          {item.year}
                        </span>
                      )}
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold",
                          statusBadge.className,
                        )}
                      >
                        {(entry.status === "resolving" || entry.status === "running") && (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        )}
                        {entry.status === "completed" && (
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        )}
                        {entry.status === "failed" && (
                          <AlertCircle className="w-2.5 h-2.5" />
                        )}
                        <span>{statusBadge.label}</span>
                      </span>
                    </div>

                    <p className={cn("text-xs mt-0.5 tabular-nums", mutedText)}>
                      <span className={isDarkMode ? "text-[#d5ccc0]" : "text-[#363029]"}>
                        {item.author}
                      </span>
                      {item.novelId && (
                        <>
                          {" · "}
                          <span className="font-mono text-[11px]">{item.novelId}</span>
                        </>
                      )}
                      {entry.resolvedSourceLabel ? (
                        <>
                          {" · "}
                          <span className={isDarkMode ? "text-amber-300/90" : "text-amber-800"}>
                            {entry.resolvedSourceLabel}
                          </span>
                        </>
                      ) : (
                        <>
                          {" · "}
                          <span>
                            {defaultToAdapt
                              ? "Auto: Editorial Adaptation"
                              : isStandardEbooksUrl(item.sourceUrl)
                                ? "Auto: Standard Ebooks EPUB"
                                : isDirectPublicDomainBookUrl(item.sourceUrl)
                                  ? "Auto: Standard Ebooks → Queue URL"
                                  : "Auto: Standard Ebooks First"}
                          </span>
                        </>
                      )}
                      {entry.actualCostUsd > 0 && (
                        <>
                          {" · "}
                          <span className="font-semibold text-emerald-500">
                            {formatUsd(entry.actualCostUsd)}
                          </span>
                        </>
                      )}
                    </p>

                    <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                      <span
                        className={cn(
                          entry.status === "failed"
                            ? isDarkMode
                              ? "text-rose-300"
                              : "text-rose-700"
                            : mutedText,
                        )}
                      >
                        {entry.error || entry.statusMessage}
                      </span>
                      {entry.job && entry.job.totalChapters > 0 && (
                        <span className={cn("tabular-nums shrink-0", mutedText)}>
                          ({entry.job.completedChapters}/{entry.job.totalChapters} ch)
                        </span>
                      )}
                    </div>

                    {(entry.status === "resolving" ||
                      entry.status === "running" ||
                      entry.status === "paused" ||
                      entry.status === "awaiting_review") && (
                      <div
                        className={cn(
                          "mt-2 h-1.5 w-full rounded-full overflow-hidden",
                          isDarkMode ? "bg-[#2a241e]" : "bg-[#eae3d7]",
                        )}
                      >
                        <div
                          className={cn(
                            "h-full transition-all duration-300 rounded-full",
                            entry.status === "awaiting_review"
                              ? "bg-amber-500"
                              : entry.status === "paused"
                                ? "bg-amber-500/70"
                                : "bg-sky-500",
                          )}
                          style={{ width: `${Math.max(4, entry.progressPercent)}%` }}
                        />
                      </div>
                    )}

                    {entry.status === "completed" && entry.job?.result && (
                      <p className={cn("mt-1.5 text-[11px] tabular-nums", mutedText)}>
                        {entry.job.totalChapters} chapters
                        {entry.job.result.spritesGenerated
                          ? ` · ${entry.job.result.spritesGenerated} sprites generated`
                          : entry.job.result.spritesPreserved
                            ? ` · ${entry.job.result.spritesPreserved} sprites preserved`
                            : ""}
                        {entry.job.result.voicesAssigned
                          ? ` · ${entry.job.result.voicesAssigned} voices`
                          : ""}
                        {entry.job.result.searchIndexed ? " · Search indexed" : ""}
                      </p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                    {entry.status === "awaiting_review" && entry.jobId && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPublishing}
                          onClick={() => void handleApproveAndPublish(entry)}
                          className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          {isPublishing ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Rocket className="w-3 h-3" />
                          )}
                          <span>Approve &amp; Publish</span>
                        </Button>
                        {onOpenInSingleImporter && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isRunning}
                            onClick={() =>
                              onOpenInSingleImporter(
                                batchItemToBookImportDraft(item, entry.jobId),
                              )
                            }
                            className={cn(
                              "h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                              isDarkMode
                                ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                                : "bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]",
                            )}
                          >
                            <Eye className="w-3 h-3" />
                            <span>Inspect</span>
                          </Button>
                        )}
                      </>
                    )}

                    {entry.status === "completed" &&
                      entry.publishedNovelId &&
                      onOpenNovel && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenNovel(entry.publishedNovelId!)}
                          className={cn(
                            "h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 cursor-pointer",
                            isDarkMode
                              ? "bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60"
                              : "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100",
                          )}
                        >
                          <span>Open in Library</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </Button>
                      )}

                    {entry.status === "failed" && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isRunning}
                          onClick={() => handleRetrySingle(item.id)}
                          className={cn(
                            "h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                            isDarkMode
                              ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                              : "bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]",
                          )}
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry</span>
                        </Button>
                        {onOpenInSingleImporter && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isRunning}
                            onClick={() =>
                              onOpenInSingleImporter(
                                batchItemToBookImportDraft(item, entry.jobId),
                              )
                            }
                            title="Open in Single Importer to select a source, upload a file, or inspect logs"
                            className={cn(
                              "h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                              isDarkMode
                                ? "bg-[#221d18] border-[#352e27] text-amber-300 hover:bg-[#2b251f]"
                                : "bg-white border-[#d9d2c5] text-amber-800 hover:bg-[#f2ede4]",
                            )}
                          >
                            <Cloud className="w-3 h-3" />
                            <span>Open in Importer</span>
                          </Button>
                        )}
                      </>
                    )}

                    {(entry.logs.length > 0 || (entry.job?.errors?.length || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => toggleLogExpanded(item.id)}
                        className={cn(
                          "h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer",
                          (entry.job?.errorCount || 0) > 0
                            ? isDarkMode
                              ? "text-rose-300 hover:bg-rose-950/40"
                              : "text-rose-700 hover:bg-rose-50"
                            : isDarkMode
                              ? "text-[#a99f91] hover:text-[#ece6dd] hover:bg-white/5"
                              : "text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5",
                        )}
                      >
                        <span>
                          Logs ({entry.logs.length})
                          {(entry.job?.errorCount || 0) > 0
                            ? ` · ${entry.job!.errorCount} err`
                            : ""}
                        </span>
                        {isLogExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}

                    {canReorder && (
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveItem(idx, -1)}
                          title="Move earlier in batch"
                          aria-label={`Move ${item.title} earlier`}
                          className={cn(
                            "p-1 rounded-md cursor-pointer disabled:opacity-30",
                            isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/5"
                              : "text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5",
                          )}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === batchItems.length - 1}
                          onClick={() => handleMoveItem(idx, 1)}
                          title="Move later in batch"
                          aria-label={`Move ${item.title} later`}
                          className={cn(
                            "p-1 rounded-md cursor-pointer disabled:opacity-30",
                            isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/5"
                              : "text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5",
                          )}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          title="Remove from this batch"
                          aria-label={`Remove ${item.title} from batch`}
                          className={cn(
                            "p-1 rounded-md cursor-pointer",
                            isDarkMode
                              ? "text-[#9c9284] hover:text-rose-400 hover:bg-rose-950/40"
                              : "text-[#665e53] hover:text-rose-700 hover:bg-rose-50",
                          )}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Expandable Live Logs + Structured Validation/Stage Errors */}
                {isLogExpanded && (entry.logs.length > 0 || (entry.job?.errors?.length || 0) > 0) && (
                  <div className="mt-3 space-y-2">
                    {entry.job?.errors && entry.job.errors.length > 0 && (
                      <div
                        className={cn(
                          "rounded-lg border p-2.5 max-h-44 overflow-y-auto text-[11px] space-y-1.5 custom-scrollbar",
                          isDarkMode
                            ? "bg-rose-950/20 border-rose-900/50 text-rose-200"
                            : "bg-rose-50/80 border-rose-200 text-rose-950",
                        )}
                      >
                        <div className="font-semibold flex items-center justify-between gap-2">
                          <span>
                            Queued Validation &amp; Stage Errors ({entry.job.errors.length})
                          </span>
                          {entry.job.statusRecordS3Key && (
                            <span className="font-mono text-[10px] opacity-75">
                              S3: {entry.job.statusRecordS3Key}
                            </span>
                          )}
                        </div>
                        {entry.job.errors.slice(0, 15).map((errItem) => {
                          const paramPairs = Object.entries(errItem.params || {}).filter(
                            ([, v]) => v !== undefined && v !== null && v !== "",
                          );
                          return (
                            <div
                              key={errItem.id}
                              className={cn(
                                "rounded p-1.5 border space-y-0.5",
                                isDarkMode
                                  ? "bg-[#15110e] border-rose-900/40"
                                  : "bg-white/90 border-rose-200/70",
                              )}
                            >
                              <div className="font-mono text-[10px]">
                                [{errItem.severity.toUpperCase()}][{errItem.stage}][{errItem.code}]{" "}
                                {errItem.message}
                              </div>
                              {paramPairs.length > 0 && (
                                <div className="font-mono text-[9.5px] opacity-80 break-words">
                                  params:{" "}
                                  {paramPairs
                                    .map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.join(",")}]` : String(v)}`)
                                    .join(", ")}
                                </div>
                              )}
                              {errItem.stepInput && Object.keys(errItem.stepInput).length > 0 && (
                                <div className="font-mono text-[9.5px] opacity-75 break-words">
                                  input: {JSON.stringify(errItem.stepInput).slice(0, 260)}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {entry.logs.length > 0 && (
                      <div
                        className={cn(
                          "rounded-lg border p-2.5 max-h-44 overflow-y-auto font-mono text-[11px] leading-relaxed space-y-0.5 custom-scrollbar",
                          isDarkMode
                            ? "bg-[#100e0b] border-[#2a241e] text-[#bfb5a8]"
                            : "bg-[#f8f5ee] border-[#e2dacd] text-[#453e36]",
                        )}
                      >
                        {entry.logs.slice(-40).map((line, lineIdx) => (
                          <div
                            key={lineIdx}
                            className={cn(
                              "break-words",
                              /\[(VALIDATION ERROR|ERROR)\]/.test(line)
                                ? isDarkMode
                                  ? "text-rose-400"
                                  : "text-rose-700 font-semibold"
                                : /\[(VALIDATION WARN|WARNING)\]/.test(line)
                                  ? isDarkMode
                                    ? "text-amber-300"
                                    : "text-amber-700"
                                  : "",
                            )}
                          >
                            {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
