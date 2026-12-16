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
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Server,
  Settings2,
  SkipForward,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  clearHeadlessImportBatch,
  DEFAULT_REIMPORT_PRESERVATION_OPTIONS,
  fetchHeadlessImportStatus,
  formatShortInstanceId,
  getBookImportJob,
  type HeadlessBatchItemStateDto,
  type HeadlessBatchItemStatus,
  type HeadlessBatchSettingsDto,
  type HeadlessWorkerStateDto,
  type HeadlessWorkerStatusResponseDto,
  markHeadlessItemFirestoreSynced,
  pauseHeadlessImportBatch,
  pruneHeadlessAlreadyImported,
  publishHeadlessReviewItem,
  type ReimportPreservationOptions,
  resumeHeadlessImportBatch,
  retryFailedHeadlessImportItems,
  skipHeadlessImportItem,
  startHeadlessImportBatch,
  updateHeadlessImportSettings,
} from "../services/importService";
import {
  WorkerInstanceBreakdownStrip,
  WorkerInstanceUtilizationBadge,
} from "./WorkerInstanceUtilizationBadge";
import { saveImportedCatalogRecord } from "../services/novelService";
import {
  syncImportQueueFromCloud,
  updateImportQueueItem,
} from "../services/importQueueService";
import { invalidateClientNovelCache } from "../data/bookData";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";
import { formatUsd } from "../lib/importCostEstimator";
import {
  type BatchImportMode,
  batchItemToBookImportDraft,
  type BatchQueueItem,
  isDirectPublicDomainBookUrl,
  isStandardEbooksUrl,
  shouldDefaultToAdaptation,
} from "../lib/batchImportUtils";
import type { BookImportDraft } from "./BookImporterTab";

export type BatchItemStatus = HeadlessBatchItemStatus;

interface BatchImportRunnerProps {
  mode: BatchImportMode;
  initialItems: BatchQueueItem[];
  /** When true, immediately attach to the existing server background batch instead of staging initialItems. */
  attachToServerBatch?: boolean;
  isDarkMode?: boolean;
  onBookImported?: (record: ImportedCatalogRecord) => Promise<void> | void;
  onOpenNovel?: (novelId: string) => void;
  onOpenInSingleImporter?: (draft: BookImportDraft) => void;
  onRunningChange?: (isRunning: boolean) => void;
  onBatchCleared?: () => void;
}

const DEFAULT_SETTINGS: HeadlessBatchSettingsDto = {
  concurrency: 1,
  autoPublish: true,
  includeAbridged: true,
  importOriginalLanguageText: false,
  castOriginalLanguageVoices: true,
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
  parallelChapters: false,
  chapterConcurrency: 4,
  maxInstances: null,
  reimportOptions: { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS },
};

function makeStagedBatchItem(item: BatchQueueItem): HeadlessBatchItemStateDto {
  return {
    item,
    status: "pending",
    statusMessage: "Ready to submit to server background worker",
    progressPercent: 0,
    actualCostUsd: 0,
    error: null,
    logs: [],
    updatedAt: Date.now(),
  };
}

export const BatchImportRunner: React.FC<BatchImportRunnerProps> = ({
  mode,
  initialItems,
  attachToServerBatch = false,
  isDarkMode = true,
  onBookImported,
  onOpenNovel,
  onOpenInSingleImporter,
  onRunningChange,
  onBatchCleared,
}) => {
  const [stagedItems, setStagedItems] = useState<HeadlessBatchItemStateDto[]>(() =>
    initialItems.map(makeStagedBatchItem),
  );
  const [settings, setSettings] = useState<HeadlessBatchSettingsDto>(() => ({
    ...DEFAULT_SETTINGS,
    reimportOptions: { ...DEFAULT_REIMPORT_PRESERVATION_OPTIONS },
  }));

  const [serverState, setServerState] = useState<HeadlessWorkerStateDto | null>(null);
  const [workerStatus, setWorkerStatus] = useState<HeadlessWorkerStatusResponseDto | null>(null);
  const [showInstanceBreakdown, setShowInstanceBreakdown] = useState(false);
  const [activeLoopRunning, setActiveLoopRunning] = useState(false);
  const [isAttachedToServer, setIsAttachedToServer] = useState(attachToServerBatch);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [publishingIds, setPublishingIds] = useState<Set<string>>(new Set());
  const [isPublishingAll, setIsPublishingAll] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Set<string>>(new Set());
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const savedJobIdsRef = useRef<Set<string>>(new Set());
  const syncingJobIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // Do NOT pause or cancel the server worker on unmount — it runs headlessly on the server!
      mountedRef.current = false;
    };
  }, []);

  // Reconcile any completed server items into client Firestore + live catalog state
  const reconcileCompletedServerItems = useCallback(
    async (items: HeadlessBatchItemStateDto[]) => {
      for (const entry of items) {
        if (
          entry.status !== "completed" ||
          !entry.jobId ||
          !entry.publishedNovelId ||
          entry.firestoreSynced ||
          savedJobIdsRef.current.has(entry.jobId) ||
          syncingJobIdsRef.current.has(entry.jobId)
        ) {
          continue;
        }
        const jobId = entry.jobId;
        syncingJobIdsRef.current.add(jobId);
        try {
          let record: ImportedCatalogRecord | undefined = entry.publishedCatalogRecord;
          if (!record) {
            const fullJob = await getBookImportJob(jobId).catch(() => null);
            record = fullJob?.result?.record;
          }
          if (record) {
            invalidateClientNovelCache(record.id);
            await saveImportedCatalogRecord(record);
            if (entry.item.queueItemId) {
              await updateImportQueueItem(entry.item.queueItemId, {
                status: "imported",
                importedNovelId: record.id,
              }).catch(() => {});
            }
            await onBookImported?.(record);
            savedJobIdsRef.current.add(jobId);
            await markHeadlessItemFirestoreSynced(jobId);
          }
        } catch (err) {
          console.warn(`[BatchImportRunner] Firestore sync deferred for ${jobId}:`, err);
        } finally {
          syncingJobIdsRef.current.delete(jobId);
        }
      }
    },
    [onBookImported],
  );

  const applyServerResponse = useCallback(
    (res: HeadlessWorkerStatusResponseDto, forceAttach = false) => {
      if (!mountedRef.current) return;
      setServerState(res.state);
      setWorkerStatus(res);
      setActiveLoopRunning(res.activeLoopRunning);
      if (forceAttach) {
        setIsAttachedToServer(true);
        setSettings(res.state.settings);
      } else if (
        attachToServerBatch &&
        res.state.batchId &&
        res.state.items.length > 0
      ) {
        setIsAttachedToServer(true);
        setSettings(res.state.settings);
      } else if (
        initialItems.length === 0 &&
        res.state.batchId &&
        res.state.items.length > 0
      ) {
        setIsAttachedToServer(true);
        setSettings(res.state.settings);
      }
      void reconcileCompletedServerItems(res.state.items);
    },
    [attachToServerBatch, initialItems.length, reconcileCompletedServerItems],
  );

  // Initial fetch on mount
  useEffect(() => {
    let active = true;
    setIsLoadingStatus(true);
    void fetchHeadlessImportStatus()
      .then((res) => {
        if (!active) return;
        applyServerResponse(res, attachToServerBatch);
      })
      .catch((err: any) => {
        if (active) {
          setLocalNotice(err?.message || "Could not reach server background worker.");
        }
      })
      .finally(() => {
        if (active) setIsLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [applyServerResponse, attachToServerBatch]);

  // Poll server background worker every 2.5s while running or pausing
  const isServerWorkerBusy = Boolean(
    activeLoopRunning ||
      serverState?.status === "running" ||
      serverState?.status === "pausing",
  );

  useEffect(() => {
    onRunningChange?.(isServerWorkerBusy);
  }, [isServerWorkerBusy, onRunningChange]);

  useEffect(() => {
    if (!isAttachedToServer && !isServerWorkerBusy) return;
    const pollMs = isServerWorkerBusy ? 2500 : 12000;
    const timer = window.setInterval(() => {
      void fetchHeadlessImportStatus()
        .then((res) => {
          if (!mountedRef.current) return;
          setServerState(res.state);
          setWorkerStatus(res);
          setActiveLoopRunning(res.activeLoopRunning);
          void reconcileCompletedServerItems(res.state.items);
        })
        .catch(() => {});
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [isAttachedToServer, isServerWorkerBusy, reconcileCompletedServerItems]);

  // Effective displayed items & mode
  const effectiveMode: BatchImportMode =
    isAttachedToServer && serverState?.batchId ? serverState.mode : mode;
  const displayedItems: HeadlessBatchItemStateDto[] =
    isAttachedToServer && serverState?.batchId ? serverState.items : stagedItems;
  const activeItemIds: string[] = isAttachedToServer
    ? serverState?.activeItemIds && serverState.activeItemIds.length > 0
      ? serverState.activeItemIds
      : serverState?.activeItemId
        ? [serverState.activeItemId]
        : []
    : [];
  const activeItemIdSet = useMemo(() => new Set(activeItemIds), [activeItemIds]);
  const activeItemId = activeItemIds[0] || null;
  const effectiveConcurrency = Math.max(1, Math.round(settings.concurrency || 1));
  const [concurrencyInput, setConcurrencyInput] = useState<string>(() =>
    String(effectiveConcurrency),
  );
  useEffect(() => {
    setConcurrencyInput(String(effectiveConcurrency));
  }, [effectiveConcurrency]);
  const isRunning = isAttachedToServer && isServerWorkerBusy;
  const isPauseRequested = isAttachedToServer && serverState?.status === "pausing";
  const batchNotice = localNotice || (isAttachedToServer ? serverState?.notice || null : null);

  const hasActiveOtherServerBatch = Boolean(
    !isAttachedToServer &&
      serverState?.batchId &&
      serverState.items.length > 0 &&
      (serverState.status === "running" ||
        serverState.status === "pausing" ||
        serverState.status === "paused" ||
        serverState.items.some((e) => e.status === "awaiting_review")),
  );

  const handleUpdateSetting = async (patch: Partial<HeadlessBatchSettingsDto>) => {
    setSettings((prev) => ({
      ...prev,
      ...patch,
      reimportOptions: patch.reimportOptions
        ? { ...prev.reimportOptions, ...patch.reimportOptions }
        : prev.reimportOptions,
    }));
    if (isAttachedToServer && serverState?.batchId) {
      try {
        const res = await updateHeadlessImportSettings(patch);
        applyServerResponse(res, true);
      } catch (err: any) {
        setLocalNotice(err?.message || "Failed to update live worker settings.");
      }
    }
  };

  const handleStartOrResume = async () => {
    if (isSubmittingAction) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      if (isAttachedToServer && serverState?.batchId) {
        const res = await resumeHeadlessImportBatch(settings);
        applyServerResponse(res, true);
      } else {
        const itemsToRun = stagedItems.map((e) => e.item);
        if (itemsToRun.length === 0) return;
        const res = await startHeadlessImportBatch({
          mode,
          items: itemsToRun,
          settings,
          append: false,
        });
        applyServerResponse(res, true);
      }
      void syncImportQueueFromCloud({ force: true });
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to start headless server batch.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleAppendStagedToServerBatch = async () => {
    if (isSubmittingAction || stagedItems.length === 0) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await startHeadlessImportBatch({
        mode: serverState?.mode || mode,
        items: stagedItems.map((e) => e.item),
        settings,
        append: true,
      });
      applyServerResponse(res, true);
      void syncImportQueueFromCloud({ force: true });
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to append items to active server batch.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handlePauseBatch = async () => {
    if (isSubmittingAction) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await pauseHeadlessImportBatch();
      applyServerResponse(res, true);
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to pause server batch.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleSkipCurrent = async (targetItemId?: string) => {
    const idToSkip = targetItemId || activeItemId;
    if (!idToSkip || isSubmittingAction) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await skipHeadlessImportItem(idToSkip);
      applyServerResponse(res, true);
      void syncImportQueueFromCloud({ force: true });
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to skip active book.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleRetryFailed = async (itemId?: string) => {
    if (isSubmittingAction) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await retryFailedHeadlessImportItems(itemId);
      applyServerResponse(res, true);
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to queue retry on server.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handlePruneAlreadyImported = async () => {
    if (isSubmittingAction || !isAttachedToServer || !serverState?.batchId) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await pruneHeadlessAlreadyImported();
      applyServerResponse(res, true);
      setLocalNotice(
        res.removedCount > 0 || res.modeChangedToImport
          ? `Removed ${res.removedCount} already-imported book${res.removedCount === 1 ? "" : "s"} from active batch (${res.remainingCount} remaining; reimport disabled).`
          : "No already-imported books found in the active batch.",
      );
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to remove already-imported books.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleApproveAndPublish = async (entry: HeadlessBatchItemStateDto) => {
    if (!entry.jobId || publishingIds.has(entry.item.id)) return;
    setLocalNotice(null);
    setPublishingIds((prev) => {
      const next = new Set(prev);
      next.add(entry.item.id);
      return next;
    });
    try {
      const res = await publishHeadlessReviewItem(entry.item.id);
      applyServerResponse(res, true);
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to publish staged book.");
    } finally {
      if (mountedRef.current) {
        setPublishingIds((prev) => {
          const next = new Set(prev);
          next.delete(entry.item.id);
          return next;
        });
      }
    }
  };

  const handlePublishAllReviewed = async () => {
    if (isPublishingAll) return;
    const ready = displayedItems.filter(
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

  const handleClearBatch = async () => {
    if (isRunning || isSubmittingAction) return;
    setLocalNotice(null);
    setIsSubmittingAction(true);
    try {
      const res = await clearHeadlessImportBatch();
      setServerState(res.state);
      setWorkerStatus(res);
      setActiveLoopRunning(res.activeLoopRunning);
      setIsAttachedToServer(attachToServerBatch);
      onBatchCleared?.();
      void syncImportQueueFromCloud({ force: true });
    } catch (err: any) {
      setLocalNotice(err?.message || "Failed to clear batch.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleManualRefreshStatus = async () => {
    if (isLoadingStatus) return;
    setLocalNotice(null);
    setIsLoadingStatus(true);
    try {
      const res = await fetchHeadlessImportStatus();
      applyServerResponse(res, attachToServerBatch || isAttachedToServer);
    } catch (err: any) {
      setLocalNotice(err?.message || "Could not refresh server background worker status.");
    } finally {
      if (mountedRef.current) setIsLoadingStatus(false);
    }
  };

  const handleMoveStagedItem = (index: number, delta: -1 | 1) => {
    if (isAttachedToServer) return;
    const target = index + delta;
    if (target < 0 || target >= stagedItems.length) return;
    setStagedItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleRemoveStagedItem = (itemId: string) => {
    if (isAttachedToServer) return;
    setStagedItems((prev) => prev.filter((e) => e.item.id !== itemId));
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

    for (const e of displayedItems) {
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

    const total = displayedItems.length;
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
  }, [displayedItems]);

  const cardBg = isDarkMode
    ? "bg-[#1b1713] border-[#2f2922]"
    : "bg-[#decaa9] border-[#e2dacd]";
  const subtlePanelBg = isDarkMode
    ? "bg-[#14110e] border-[#2a241e]"
    : "bg-[#f6f2ea] border-[#e5dfd3]";
  const mutedText = isDarkMode ? "text-[#9c9284]" : "text-[#665e53]";
  const isReimportBatch = effectiveMode === "reimport";

  return (
    <div className="space-y-4">
      {/* Existing Active Server Batch Banner (when opening newly staged items while another server batch exists) */}
      {hasActiveOtherServerBatch && serverState && (
        <div
          className={cn(
            "rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3",
            isDarkMode
              ? "bg-sky-950/30 border-sky-800/55 text-sky-200"
              : "bg-sky-50 border-sky-200 text-sky-900",
          )}
        >
          <div className="min-w-0 text-xs space-y-0.5">
            <div className="font-semibold flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 shrink-0" />
              <span>
                Server background batch is already{" "}
                {serverState.status === "running" || serverState.status === "pausing"
                  ? "running"
                  : serverState.status}{" "}
                ({serverState.items.length} books)
              </span>
            </div>
            <p className="opacity-85 text-[11px]">
              Switch to monitor it live, or append your {stagedItems.length} selected book
              {stagedItems.length === 1 ? "" : "s"} to its queue.
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setIsAttachedToServer(true);
                setSettings(serverState.settings);
              }}
              className={cn(
                "h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 cursor-pointer",
                isDarkMode
                  ? "bg-sky-950/60 border-sky-700/60 text-sky-200 hover:bg-sky-900/60"
                  : "bg-[#decaa9] border-sky-300 text-sky-800 hover:bg-sky-100",
              )}
            >
              <Eye className="w-3 h-3" />
              <span>View Active Batch</span>
            </Button>
            {stagedItems.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={isSubmittingAction}
                onClick={() => void handleAppendStagedToServerBatch()}
                className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 bg-sky-600 hover:bg-sky-700 text-white cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Append ({stagedItems.length})</span>
              </Button>
            )}
          </div>
        </div>
      )}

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
                  {isReimportBatch ? "Headless Batch Reimport" : "Headless Batch Import"}
                </span>
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold",
                  isRunning
                    ? isDarkMode
                      ? "bg-emerald-950/50 border-emerald-700/50 text-emerald-300"
                      : "bg-emerald-50 border-emerald-300 text-emerald-800"
                    : isDarkMode
                      ? "bg-[#231e19] border-[#352e27] text-[#b8afa2]"
                      : "bg-[#f3efe7] border-[#ddd5c8] text-[#5a5248]",
                )}
              >
                <Server className="w-2.5 h-2.5" />
                <span>
                  {isRunning
                    ? "Server Worker Active"
                    : isAttachedToServer
                      ? "Server-Backed · S3 Persisted"
                      : "Server Background Worker"}
                </span>
              </span>
              <WorkerInstanceUtilizationBadge
                status={workerStatus}
                isDarkMode={isDarkMode}
                expanded={showInstanceBreakdown}
                onToggleExpand={() => setShowInstanceBreakdown((v) => !v)}
              />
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

            <div className={cn("mt-1 flex items-center flex-wrap gap-3 text-[11px] tabular-nums", mutedText)}>
              <span className="inline-flex items-center gap-1">
                <DollarSign className="w-3 h-3 text-emerald-500" />
                Actual spend:{" "}
                <strong className={isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]"}>
                  {formatUsd(stats.totalCostUsd)}
                </strong>
              </span>
              <span>·</span>
              <span>
                Mode:{" "}
                <strong className={isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]"}>
                  {settings.autoPublish
                    ? "Straight-Through (Auto-Approve)"
                    : "Review Gate (Manual Approval)"}
                </strong>
              </span>
              <span>·</span>
              <span>
                Concurrency:{" "}
                <strong className={isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]"}>
                  {effectiveConcurrency}×
                </strong>
                {isRunning && activeItemIds.length > 0 ? ` (${activeItemIds.length} active)` : ""}
              </span>
              <span>·</span>
              <span>
                {isRunning
                  ? "Safe to close this modal or browser tab — server continues running"
                  : "Runs headlessly on server with durable S3 checkpoints"}
              </span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            {isAttachedToServer && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isLoadingStatus}
                onClick={() => void handleManualRefreshStatus()}
                title="Refresh server background worker status from S3"
                className={cn(
                  "h-8 px-2.5 text-xs rounded-lg gap-1.5 cursor-pointer",
                  isDarkMode
                    ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                    : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                )}
              >
                <RefreshCw className={cn("w-3.5 h-3.5", isLoadingStatus && "animate-spin")} />
                <span>Refresh</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowSettings((v) => !v)}
              className={cn(
                "h-8 px-2.5 text-xs rounded-lg gap-1.5 cursor-pointer",
                isDarkMode
                  ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                  : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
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

            {isAttachedToServer && !isRunning && stats.failed > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSubmittingAction}
                onClick={() => void handleRetryFailed()}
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

            {isAttachedToServer && !isRunning && serverState?.batchId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSubmittingAction}
                onClick={() => void handleClearBatch()}
                className={cn(
                  "h-8 px-2.5 text-xs font-medium rounded-lg gap-1.5 cursor-pointer",
                  isDarkMode
                    ? "bg-[#221d18] border-[#352e27] text-[#b8afa2] hover:text-rose-300 hover:bg-[#2b251f]"
                    : "bg-[#decaa9] border-[#d9d2c5] text-[#5a5248] hover:text-rose-700 hover:bg-[#e6d7be]",
                )}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Batch</span>
              </Button>
            )}

            {isRunning ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!activeItemId || isSubmittingAction}
                  onClick={() => void handleSkipCurrent()}
                  className={cn(
                    "h-8 px-2.5 text-xs font-medium rounded-lg gap-1.5 cursor-pointer",
                    isDarkMode
                      ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                      : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                  )}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Skip Current</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isSubmittingAction}
                  onClick={() => void handlePauseBatch()}
                  title={
                    isPauseRequested
                      ? "Pause requested — click again to re-send pause signal or force pause if worker is stalled"
                      : "Pause the server batch cleanly at the next checkpoint"
                  }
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
                disabled={!stats.hasRunnable || isSubmittingAction || isLoadingStatus}
                onClick={() => void handleStartOrResume()}
                className={cn(
                  "h-8 px-3.5 text-xs font-semibold rounded-lg gap-1.5 text-white cursor-pointer disabled:opacity-45",
                  isReimportBatch
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-[#8b7355] hover:bg-[#735e44]",
                )}
              >
                {isSubmittingAction ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                <span>
                  {isAttachedToServer && stats.paused > 0
                    ? `Resume Server Batch (${stats.pending + stats.paused})`
                    : isReimportBatch
                      ? `Start Headless Reimport (${stats.pending + stats.paused})`
                      : `Start Headless Import (${stats.pending + stats.paused})`}
                </span>
              </Button>
            )}
            {isAttachedToServer && serverState?.batchId && displayedItems.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSubmittingAction}
                onClick={() => void handlePruneAlreadyImported()}
                title="Remove books already imported in the library from this active batch and disable reimports"
                className={cn(
                  "h-8 px-2.5 text-xs font-medium rounded-lg gap-1.5 cursor-pointer",
                  isDarkMode
                    ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                    : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                )}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Prune Imported</span>
              </Button>
            )}
          </div>
        </div>

        {(!isRunning || showInstanceBreakdown) && (
          <WorkerInstanceBreakdownStrip
            status={workerStatus}
            isDarkMode={isDarkMode}
            alwaysShow={!isRunning}
            maxInstances={settings.maxInstances ?? null}
            disabled={isRunning}
            onChangeMaxInstances={(nextMax) =>
              void handleUpdateSetting({ maxInstances: nextMax })
            }
            onWorkersRefreshed={(fresh) => {
              applyServerResponse(fresh, attachToServerBatch || isAttachedToServer);
            }}
          />
        )}

        {/* Always-Visible Straight-Through vs Manual Review Mode Switcher */}
        <div
          className={cn(
            "rounded-lg border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
            isDarkMode
              ? "bg-[#191612] border-[#2e2822]"
              : "bg-[#d6bf9b] border-[#e5ded2]",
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
                ? "Straight-through processing: each book is automatically approved and published to S3 & catalog with zero manual stops."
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
              onClick={() => void handleUpdateSetting({ autoPublish: true })}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5",
                settings.autoPublish
                  ? "bg-emerald-600 text-white shadow-xs"
                  : isDarkMode
                    ? "text-[#a89e92] hover:text-[#ece6dd]"
                    : "text-[#63594d] hover:text-[#241910]",
              )}
            >
              <Rocket className="w-3 h-3" />
              <span>Straight-Through (Auto)</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!settings.autoPublish}
              onClick={() => void handleUpdateSetting({ autoPublish: false })}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5",
                !settings.autoPublish
                  ? "bg-amber-600 text-white shadow-xs"
                  : isDarkMode
                    ? "text-[#a89e92] hover:text-[#ece6dd]"
                    : "text-[#63594d] hover:text-[#241910]",
              )}
            >
              <Eye className="w-3 h-3" />
              <span>Manual Review Gate</span>
            </button>
          </div>
        </div>

        {/* Always-Visible Parallel Concurrency Control */}
        <div
          className={cn(
            "rounded-lg border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
            isDarkMode
              ? "bg-[#191612] border-[#2e2822]"
              : "bg-[#d6bf9b] border-[#e5ded2]",
          )}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Parallel Concurrency</span>
              <span className={cn("font-mono text-[11px] font-semibold tabular-nums", isDarkMode ? "text-amber-300" : "text-amber-800")}>
                {effectiveConcurrency} {effectiveConcurrency === 1 ? "book" : "books"} at a time
              </span>
            </div>
            <p className={cn("text-[11px] mt-0.5", mutedText)}>
              {effectiveConcurrency === 1
                ? "Sequential processing (1 book at a time). Enter any number to run imports in parallel — adjustable live."
                : effectiveConcurrency <= 4
                  ? `Running up to ${effectiveConcurrency} books concurrently on the server with serialized catalog publishing.`
                  : `High parallelism (${effectiveConcurrency}×): automatic retry/backoff handles Gemini rate limits; S3 catalog writes stay serialized.`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0 self-start sm:self-center">
            {(() => {
              const parsedDraft = Math.round(Number(concurrencyInput));
              const draftIsValid =
                concurrencyInput.trim() !== "" &&
                Number.isFinite(parsedDraft) &&
                parsedDraft >= 1;
              const draftChanged = draftIsValid && parsedDraft !== effectiveConcurrency;
              const commitConcurrencyDraft = () => {
                if (!draftIsValid) {
                  setConcurrencyInput(String(effectiveConcurrency));
                  return;
                }
                const next = Math.max(1, parsedDraft);
                setConcurrencyInput(String(next));
                if (next !== effectiveConcurrency) {
                  void handleUpdateSetting({ concurrency: next });
                }
              };
              return (
                <div className="inline-flex items-center gap-1.5">
                  <div
                    className={cn(
                      "inline-flex items-center rounded-lg border px-2 h-7",
                      isDarkMode
                        ? "bg-[#12100d] border-[#2e2822]"
                        : "bg-[#efe9df] border-[#d9d0c1]",
                    )}
                  >
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={concurrencyInput}
                      aria-label="Parallel import concurrency"
                      onChange={(e) => setConcurrencyInput(e.target.value)}
                      onBlur={commitConcurrencyDraft}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitConcurrencyDraft();
                        } else if (e.key === "Escape") {
                          setConcurrencyInput(String(effectiveConcurrency));
                        }
                      }}
                      className={cn(
                        "w-14 bg-transparent text-xs font-semibold tabular-nums focus:outline-none text-right",
                        isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]",
                      )}
                    />
                    <span className={cn("text-[11px] font-semibold ml-1 select-none", mutedText)}>
                      ×
                    </span>
                  </div>
                  {draftChanged && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitConcurrencyDraft}
                      className="px-2 h-7 rounded-lg text-[11px] font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  )}
                </div>
              );
            })()}
            <div
              role="group"
              aria-label="Concurrency presets"
              className={cn(
                "inline-flex items-center p-0.5 rounded-lg border",
                isDarkMode
                  ? "bg-[#12100d] border-[#2e2822]"
                  : "bg-[#efe9df] border-[#d9d0c1]",
              )}
            >
              {[1, 3, 5, 10, 20].map((preset) => {
                const selected = effectiveConcurrency === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setConcurrencyInput(String(preset));
                      void handleUpdateSetting({ concurrency: preset });
                    }}
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums transition-colors cursor-pointer",
                      selected
                        ? "bg-amber-600 text-white shadow-xs"
                        : isDarkMode
                          ? "text-[#a89e92] hover:text-[#ece6dd]"
                          : "text-[#63594d] hover:text-[#241910]",
                    )}
                  >
                    {preset}×
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Overall Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className={mutedText}>
              {isRunning
                ? effectiveConcurrency > 1
                  ? `Server background worker running ${activeItemIds.length} of up to ${effectiveConcurrency} books in parallel (survives closing tab)…`
                  : "Server background worker running sequentially (survives closing tab)…"
                : stats.total > 0 && stats.completed === stats.total
                  ? "All books in batch completed!"
                  : stats.paused > 0
                    ? "Batch paused — S3 checkpoints preserved for resume"
                    : "Ready to submit to server worker"}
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
              "text-xs px-3 py-2 rounded-lg border flex items-start justify-between gap-2",
              isDarkMode
                ? "bg-amber-950/25 border-amber-800/45 text-amber-200"
                : "bg-[#d5bb90] border-amber-200 text-amber-900",
            )}
          >
            <div className="min-w-0 flex-1 max-h-24 overflow-y-auto custom-scrollbar whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-snug">
              {batchNotice}
            </div>
            {localNotice && (
              <button
                type="button"
                onClick={() => setLocalNotice(null)}
                className="text-[11px] underline underline-offset-2 cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            )}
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
                    onChange={(e) => void handleUpdateSetting({ autoPublish: e.target.checked })}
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
                    onChange={(e) => void handleUpdateSetting({ includeAbridged: e.target.checked })}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Include Abridged Edition</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Generates both full &amp; abridged datasets
                    </span>
                  </span>
                </label>

                <div className="space-y-1.5">
                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.parallelChapters)}
                      disabled={isRunning}
                      onChange={(e) =>
                        void handleUpdateSetting({
                          parallelChapters: e.target.checked,
                          chapterConcurrency: settings.chapterConcurrency || 4,
                        })
                      }
                      className="mt-0.5 accent-amber-600"
                    />
                    <span>
                      <strong className="block font-medium">Import Chapters in Parallel</strong>
                      <span className={cn("text-[11px]", mutedText)}>
                        Processes multiple chapters &amp; large-chapter chunks concurrently per book
                      </span>
                    </span>
                  </label>
                  {settings.parallelChapters && (
                    <div className="pl-5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("text-[11px]", mutedText)}>Chapters per step:</span>
                        <select
                          aria-label="Batch parallel chapter concurrency"
                          disabled={isRunning}
                          value={settings.chapterConcurrency || 4}
                          onChange={(e) =>
                            void handleUpdateSetting({
                              chapterConcurrency: Number.parseInt(e.target.value, 10) || 4,
                            })
                          }
                          className={cn(
                            "h-6 px-2 rounded border text-[11px] font-mono cursor-pointer",
                            isDarkMode
                              ? "bg-[#1a1612] border-[#352e27] text-[#ece6dd]"
                              : "bg-[#f5efe6] border-[#d9d2c5] text-[#26211b]",
                          )}
                        >
                          <option value={2}>2</option>
                          <option value={4}>4</option>
                          <option value={6}>6</option>
                          <option value={8}>8</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className={cn("text-[11px]", mutedText)}>Max instances:</span>
                        <select
                          aria-label="Batch parallel max worker instances"
                          disabled={isRunning}
                          value={settings.maxInstances ?? "auto"}
                          onChange={(e) => {
                            const raw = e.target.value;
                            void handleUpdateSetting({
                              maxInstances: raw === "auto" ? null : Number.parseInt(raw, 10) || null,
                            });
                          }}
                          className={cn(
                            "h-6 px-2 rounded border text-[11px] font-mono cursor-pointer",
                            isDarkMode
                              ? "bg-[#1a1612] border-[#352e27] text-[#ece6dd]"
                              : "bg-[#f5efe6] border-[#d9d2c5] text-[#26211b]",
                          )}
                        >
                          <option value="auto">Auto (All)</option>
                          <option value={1}>1 (Local)</option>
                          <option value={2}>2</option>
                          <option value={3}>3</option>
                          <option value={4}>4</option>
                          <option value={5}>5</option>
                          <option value={6}>6</option>
                          <option value={8}>8</option>
                          <option value={10}>10</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.importOriginalLanguageText)}
                      disabled={isRunning}
                      onChange={(e) =>
                        void handleUpdateSetting({
                          importOriginalLanguageText: e.target.checked,
                          ...(e.target.checked && settings.castOriginalLanguageVoices === undefined
                            ? { castOriginalLanguageVoices: true }
                            : {}),
                        })
                      }
                      className="mt-0.5 accent-amber-600"
                    />
                    <span>
                      <strong className="block font-medium">
                        Import Original Language (Verbatim)
                      </strong>
                      <span className={cn("text-[11px]", mutedText)}>
                        Fetches authoritative original-language verbatim text &amp; aligns passages
                        (auto-skips originally English works)
                      </span>
                    </span>
                  </label>
                  {settings.importOriginalLanguageText && (
                    <label className="flex items-start gap-2 cursor-pointer select-none pl-5">
                      <input
                        type="checkbox"
                        checked={settings.castOriginalLanguageVoices !== false}
                        disabled={isRunning}
                        onChange={(e) =>
                          void handleUpdateSetting({
                            castOriginalLanguageVoices: e.target.checked,
                          })
                        }
                        className="mt-0.5 accent-amber-600"
                      />
                      <span>
                        <strong className="block font-medium text-[11px]">
                          Cast Additional Original-Language Voices
                        </strong>
                        <span className={cn("text-[10px]", mutedText)}>
                          Casts a native-language ElevenLabs voice ensemble alongside English voices
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.generateCover}
                    disabled={isRunning}
                    onChange={(e) =>
                      void handleUpdateSetting({
                        generateCover: e.target.checked,
                        runCoverCritic: e.target.checked ? settings.runCoverCritic : false,
                      })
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
                    onChange={(e) => void handleUpdateSetting({ generateSprites: e.target.checked })}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong className="block font-medium">Generate Character Sprites</strong>
                    <span className={cn("text-[11px]", mutedText)}>
                      Creates missing Principal Figure portraits (JPEG, max 15)
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.autoAssignVoices}
                    disabled={isRunning}
                    onChange={(e) =>
                      void handleUpdateSetting({ autoAssignVoices: e.target.checked })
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
                      void handleUpdateSetting({
                        indexForSearch: e.target.checked,
                        generateEmbeddings: e.target.checked ? settings.generateEmbeddings : false,
                      })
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
                    onChange={(e) => void handleUpdateSetting({ continueOnError: e.target.checked })}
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
                      void handleUpdateSetting({ includeWebSearch: e.target.checked })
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
                      void handleUpdateSetting({
                        fallbackToAdaptationIfMissing: e.target.checked,
                      })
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
                "pt-3 border-t space-y-2.5",
                isDarkMode ? "border-[#2a241e]" : "border-[#e3dcd0]",
              )}
            >
              <label
                className={cn(
                  "flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer select-none transition-colors",
                  settings.reimportOptions.nativeLanguageOnly
                    ? isDarkMode
                      ? "bg-emerald-950/35 border-emerald-700/70"
                      : "bg-emerald-50 border-emerald-400"
                    : isDarkMode
                      ? "bg-[#1a1612] border-[#2e261f] hover:border-amber-700/60"
                      : "bg-[#f8f4ec] border-[#dfd5c4] hover:border-amber-500/70",
                )}
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings.reimportOptions.nativeLanguageOnly)}
                  disabled={isRunning}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    void handleUpdateSetting({
                      ...(checked ? { importOriginalLanguageText: true } : {}),
                      reimportOptions: checked
                        ? {
                            ...settings.reimportOptions,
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
                            ...settings.reimportOptions,
                            nativeLanguageOnly: false,
                            cleanStaleAudio: true,
                            cleanStaleSceneBackgrounds: true,
                            useAdaptiveSourceParser: true,
                          },
                    });
                  }}
                  className="mt-0.5 accent-emerald-600"
                />
                <span className="min-w-0 flex-1 text-xs">
                  <strong className="block font-semibold text-emerald-700 dark:text-emerald-300">
                    Add Native Language Only (Do Not Rework Book)
                  </strong>
                  <span className={cn("text-[11px] block mt-0.5", mutedText)}>
                    Skips English source discovery &amp; book restructuring. Loads each existing
                    published book directly from S3, attaches verbatim original-language text (and
                    additional native-language voices if enabled above), and leaves all existing
                    English text, scenes, metadata, covers, sprites, English voices &amp; cached
                    assets untouched.
                  </span>
                </span>
              </label>

              <div className="text-xs font-semibold text-amber-500">
                Reimport Asset Preservation (applied to every book in this batch)
              </div>
              <div
                className={cn(
                  "grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]",
                  settings.reimportOptions.nativeLanguageOnly && "opacity-55 pointer-events-none",
                )}
              >
                {(
                  [
                    ["preserveCover", "Preserve Existing Cover"],
                    ["preserveThematicBackgrounds", "Preserve Thematic Stage Images"],
                    ["preserveSpritesAndCharacterIds", "Preserve Sprites & Cast IDs"],
                    ["preserveVoices", "Preserve Valid Voices"],
                    ["preserveMetadata", "Preserve Valid Metadata"],
                    ["cleanStaleAudio", "Clean Stale Audio"],
                    ["cleanStaleSceneBackgrounds", "Clean Stale Stage Images"],
                    ["useAdaptiveSourceParser", "Adaptive LLM Source Parser"],
                  ] as Array<[keyof ReimportPreservationOptions, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(settings.reimportOptions[key])}
                      disabled={isRunning || Boolean(settings.reimportOptions.nativeLanguageOnly)}
                      onChange={(e) =>
                        void handleUpdateSetting({
                          reimportOptions: {
                            ...settings.reimportOptions,
                            [key]: e.target.checked,
                          },
                        })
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
        {displayedItems.length === 0 ? (
          <div className={cn("rounded-xl border p-8 text-center space-y-2.5", cardBg)}>
            <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#8b7355]/15 text-[#8b7355] mx-auto">
              {isLoadingStatus ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Server className="w-4 h-4" />
              )}
            </div>
            <p className="text-sm font-semibold">
              {isLoadingStatus
                ? "Checking server background worker…"
                : isAttachedToServer
                  ? "Server background worker is idle"
                  : "No books in this batch"}
            </p>
            <p className={cn("text-xs max-w-md mx-auto leading-relaxed", mutedText)}>
              {isAttachedToServer
                ? "No headless batch is currently active on the server. Return to the Import Queue, check one or more books to import or reimport, and click Batch Import / Batch Reimport to launch one."
                : "Return to the Import Queue to select books for batch import or reimport."}
            </p>
            {isAttachedToServer && (
              <div className="pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isLoadingStatus}
                  onClick={() => void handleManualRefreshStatus()}
                  className={cn(
                    "h-8 px-3 text-xs rounded-lg gap-1.5 cursor-pointer",
                    isDarkMode
                      ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                      : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                  )}
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", isLoadingStatus && "animate-spin")} />
                  <span>Refresh Status</span>
                </Button>
              </div>
            )}
          </div>
        ) : (
          displayedItems.map((entry, idx) => {
            const { item } = entry;
            const isActive = activeItemIdSet.has(item.id);
            const isPublishing = publishingIds.has(item.id);
            const isLogExpanded = expandedLogIds.has(item.id);
            const canReorder = !isAttachedToServer && !isRunning && entry.status === "pending";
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
                      : "bg-[#d5bb90] text-amber-800 border-amber-300",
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
                      : "bg-[#d5bb90] text-amber-800 border-amber-200",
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
                      {entry.ownerInstanceId &&
                        (entry.status === "running" || entry.status === "resolving") && (
                          <>
                            {" · "}
                            <span
                              title={`Running on instance ${entry.ownerInstanceId}`}
                              className={cn(
                                "font-mono text-[11px]",
                                isDarkMode ? "text-emerald-300/90" : "text-emerald-700",
                              )}
                            >
                              {formatShortInstanceId(entry.ownerInstanceId)}
                            </span>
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
                      {typeof entry.totalChapters === "number" && entry.totalChapters > 0 && (
                        <span className={cn("tabular-nums shrink-0", mutedText)}>
                          ({entry.completedChapters || 0}/{entry.totalChapters} ch)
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
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                    {isActive && isRunning && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSubmittingAction}
                        onClick={() => void handleSkipCurrent(item.id)}
                        title="Skip this active book after its current step finishes"
                        className={cn(
                          "h-7.5 px-2 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                          isDarkMode
                            ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                            : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                        )}
                      >
                        <SkipForward className="w-3 h-3" />
                        <span>Skip</span>
                      </Button>
                    )}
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
                            onClick={() =>
                              onOpenInSingleImporter(
                                batchItemToBookImportDraft(item, entry.jobId),
                              )
                            }
                            className={cn(
                              "h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                              isDarkMode
                                ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                                : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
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
                          disabled={isRunning || isSubmittingAction}
                          onClick={() => void handleRetryFailed(item.id)}
                          className={cn(
                            "h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer",
                            isDarkMode
                              ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                              : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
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
                                : "bg-[#decaa9] border-[#d9d2c5] text-amber-800 hover:bg-[#e6d7be]",
                            )}
                          >
                            <Cloud className="w-3 h-3" />
                            <span>Open in Importer</span>
                          </Button>
                        )}
                      </>
                    )}

                    {entry.logs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleLogExpanded(item.id)}
                        className={cn(
                          "h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer",
                          isDarkMode
                            ? "text-[#a99f91] hover:text-[#ece6dd] hover:bg-white/5"
                            : "text-[#665e53] hover:text-[#241910] hover:bg-black/5",
                        )}
                      >
                        <span>Logs ({entry.logs.length})</span>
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
                          onClick={() => handleMoveStagedItem(idx, -1)}
                          title="Move earlier in batch"
                          aria-label={`Move ${item.title} earlier`}
                          className={cn(
                            "p-1 rounded-md cursor-pointer disabled:opacity-30",
                            isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/5"
                              : "text-[#665e53] hover:text-[#241910] hover:bg-black/5",
                          )}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === displayedItems.length - 1}
                          onClick={() => handleMoveStagedItem(idx, 1)}
                          title="Move later in batch"
                          aria-label={`Move ${item.title} later`}
                          className={cn(
                            "p-1 rounded-md cursor-pointer disabled:opacity-30",
                            isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/5"
                              : "text-[#665e53] hover:text-[#241910] hover:bg-black/5",
                          )}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveStagedItem(item.id)}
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

                {/* Expandable Live Logs */}
                {isLogExpanded && entry.logs.length > 0 && (
                  <div className="mt-3">
                    <div
                      className={cn(
                        "rounded-lg border p-2.5 max-h-48 overflow-y-auto font-mono text-[11px] leading-relaxed space-y-0.5 custom-scrollbar",
                        isDarkMode
                          ? "bg-[#100e0b] border-[#2a241e] text-[#bfb5a8]"
                          : "bg-[#f8f5ee] border-[#e2dacd] text-[#453e36]",
                      )}
                    >
                      {entry.logs.slice(-50).map((line, lineIdx) => (
                        <div
                          key={lineIdx}
                          className={cn(
                            "break-words",
                            /\[(VALIDATION ERROR|ERROR)\]|ERROR:/.test(line)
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
