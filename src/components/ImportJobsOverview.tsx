import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Ban,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Eye,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Server,
  SkipForward,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  batchDeleteAndDisableInProcessBooks,
  clearHeadlessImportBatch,
  discardBookImportJob,
  fetchUnifiedImportOverview,
  getBookImportJob,
  markHeadlessItemFirestoreSynced,
  pauseHeadlessImportBatch,
  pruneHeadlessAlreadyImported,
  publishBookImportJob,
  publishHeadlessReviewItem,
  rectifyImportJobQueue,
  resumeHeadlessImportBatch,
  retryFailedHeadlessImportItems,
  rollbackImportQueueRectification,
  runBookImportJobInBackground,
  skipHeadlessImportItem,
  stopAndArchiveBookImportJob,
  updateHeadlessImportSettings,
  type HeadlessBatchHistoryEntryDto,
  type HeadlessWorkerStatusResponseDto,
  type UnifiedImportJobDto,
  type UnifiedImportJobStatus,
  type UnifiedImportOverviewResponseDto,
} from "../services/importService";
import {
  listImportedNovels,
  saveImportedCatalogRecord,
} from "../services/novelService";
import { ensureCoreCatalogLoaded } from "../lib/catalogDataLoader";
import { invalidateClientNovelCache } from "../data/bookData";
import {
  syncImportQueueFromCloud,
  updateImportQueueItem,
} from "../services/importQueueService";
import { formatUsd } from "../lib/importCostEstimator";
import type { ImportedCatalogRecord } from "../lib/dynamicCatalog";
import type { BookImportDraft } from "./BookImporterTab";
import type { BatchImportMode } from "../lib/batchImportUtils";
import {
  WorkerInstanceBreakdownStrip,
  WorkerInstanceUtilizationBadge,
} from "./WorkerInstanceUtilizationBadge";

interface ImportJobsOverviewProps {
  isDarkMode?: boolean;
  onOpenBook?: (novelId: string) => void;
  onOpenInSingleImporter?: (draft: BookImportDraft) => void;
  onOpenBatchControls?: (mode: BatchImportMode) => void;
  onBookImported?: (record: ImportedCatalogRecord) => Promise<void> | void;
  onRefreshLibrary?: () => Promise<void> | void;
  onHeadlessStatusSync?: (status: HeadlessWorkerStatusResponseDto) => void;
}

type StatusFilter =
  | "all"
  | "active"
  | "paused"
  | "review"
  | "completed"
  | "failed"
  | "batches";

type OriginFilter = "all" | "batch" | "individual";

function formatRelativeTime(ts?: number | null): string {
  if (!ts || ts <= 0) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatAbsoluteTime(ts?: number | null): string {
  if (!ts || ts <= 0) return "—";
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getStatusDisplay(
  status: UnifiedImportJobStatus,
  isDarkMode: boolean,
): { label: string; textClass: string } {
  switch (status) {
    case "running":
      return {
        label: "Running",
        textClass: isDarkMode ? "text-emerald-400" : "text-emerald-700",
      };
    case "awaiting_review":
      return {
        label: "Awaiting review",
        textClass: isDarkMode ? "text-amber-400" : "text-amber-700",
      };
    case "paused":
      return {
        label: "Paused",
        textClass: isDarkMode ? "text-amber-300" : "text-amber-700",
      };
    case "queued":
      return {
        label: "Queued",
        textClass: isDarkMode ? "text-[#b8afa2]" : "text-[#5a5248]",
      };
    case "completed":
      return {
        label: "Completed",
        textClass: isDarkMode ? "text-emerald-300" : "text-emerald-700",
      };
    case "failed":
      return {
        label: "Failed",
        textClass: isDarkMode ? "text-rose-400" : "text-rose-700",
      };
    case "skipped":
      return {
        label: "Skipped",
        textClass: isDarkMode ? "text-[#9c9284]" : "text-[#665e53]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        textClass: isDarkMode ? "text-[#9c9284]" : "text-[#665e53]",
      };
  }
}

function getStableJobKey(job: UnifiedImportJobDto): string {
  if (job.batchId && job.batchItemId) {
    return `batch:${job.batchId}:${job.batchItemId}`;
  }
  return job.id;
}

function buildPaginationItems(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set<number>([1, totalPages, currentPage]);
  if (currentPage - 1 >= 1) pages.add(currentPage - 1);
  if (currentPage + 1 <= totalPages) pages.add(currentPage + 1);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  } else if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);
  const items: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      items.push("ellipsis");
    }
    items.push(sorted[i]);
  }
  return items;
}

const JOB_STATUS_GROUP_RANK: Record<UnifiedImportJobStatus, number> = {
  running: 0,
  awaiting_review: 1,
  paused: 2,
  queued: 3,
  failed: 10,
  completed: 10,
  cancelled: 10,
  skipped: 10,
};

/**
 * Preserves the exact relative order of jobs whose status has not changed
 * since the previous snapshot, while letting jobs whose status changed (or
 * newly arrived jobs) take their server-sorted position in their status group.
 */
function stabilizeJobOrder(
  incomingJobs: UnifiedImportJobDto[],
  prevPositions: Map<string, { status: UnifiedImportJobStatus; index: number }>,
): UnifiedImportJobDto[] {
  if (prevPositions.size === 0 || incomingJobs.length <= 1) {
    prevPositions.clear();
    incomingJobs.forEach((job, idx) => {
      prevPositions.set(getStableJobKey(job), { status: job.status, index: idx });
    });
    return incomingJobs;
  }

  const groupBuckets = new Map<number, UnifiedImportJobDto[]>();
  const groupOrder: number[] = [];
  for (const job of incomingJobs) {
    const groupRank = JOB_STATUS_GROUP_RANK[job.status] ?? 10;
    let bucket = groupBuckets.get(groupRank);
    if (!bucket) {
      bucket = [];
      groupBuckets.set(groupRank, bucket);
      groupOrder.push(groupRank);
    }
    bucket.push(job);
  }
  groupOrder.sort((a, b) => a - b);

  const stabilized: UnifiedImportJobDto[] = [];
  for (const groupRank of groupOrder) {
    const bucket = groupBuckets.get(groupRank)!;
    const unchangedSlots: number[] = [];
    const unchangedEntries: Array<{ job: UnifiedImportJobDto; prevIndex: number }> = [];

    bucket.forEach((job, slotIdx) => {
      const prev = prevPositions.get(getStableJobKey(job));
      if (prev && prev.status === job.status) {
        unchangedSlots.push(slotIdx);
        unchangedEntries.push({ job, prevIndex: prev.index });
      }
    });

    if (unchangedEntries.length <= 1) {
      stabilized.push(...bucket);
      continue;
    }

    unchangedEntries.sort((a, b) => a.prevIndex - b.prevIndex);
    const merged = [...bucket];
    unchangedSlots.forEach((slotIdx, i) => {
      merged[slotIdx] = unchangedEntries[i].job;
    });
    stabilized.push(...merged);
  }

  prevPositions.clear();
  stabilized.forEach((job, idx) => {
    prevPositions.set(getStableJobKey(job), { status: job.status, index: idx });
  });
  return stabilized;
}

export const ImportJobsOverview: React.FC<ImportJobsOverviewProps> = ({
  isDarkMode = true,
  onOpenBook,
  onOpenInSingleImporter,
  onOpenBatchControls,
  onBookImported,
  onRefreshLibrary,
  onHeadlessStatusSync,
}) => {
  const [overview, setOverview] = useState<UnifiedImportOverviewResponseDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [expandedBatchIds, setExpandedBatchIds] = useState<Set<string>>(() => new Set());
  const [busyJobIds, setBusyJobIds] = useState<Set<string>>(() => new Set());
  const [isBatchActionBusy, setIsBatchActionBusy] = useState(false);
  const [batchConcurrencyInput, setBatchConcurrencyInput] = useState<string>("1");
  const [isRectifying, setIsRectifying] = useState(false);
  const [lastRectifyRunId, setLastRectifyRunId] = useState<string | null>(null);
  const [isRollingBackRectify, setIsRollingBackRectify] = useState(false);
  const [confirmDiscardJobId, setConfirmDiscardJobId] = useState<string | null>(null);
  const [confirmStopArchiveJobId, setConfirmStopArchiveJobId] = useState<string | null>(null);
  const [confirmDeleteDisableKey, setConfirmDeleteDisableKey] = useState<string | null>(null);
  const [confirmDeleteAllFailed, setConfirmDeleteAllFailed] = useState(false);
  const [isDeletingAllFailed, setIsDeletingAllFailed] = useState(false);
  const [isBatchNoticeExpanded, setIsBatchNoticeExpanded] = useState(false);
  const [showInstanceBreakdown, setShowInstanceBreakdown] = useState(false);
  const [jobsPage, setJobsPage] = useState(1);
  const [jobsPageSize, setJobsPageSize] = useState(25);
  const [batchesPage, setBatchesPage] = useState(1);
  const [batchesPageSize, setBatchesPageSize] = useState(10);
  const [batchItemsPageById, setBatchItemsPageById] = useState<Record<string, number>>({});

  const mountedRef = useRef(true);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const syncedJobIdsRef = useRef<Set<string>>(new Set());
  const syncingJobIdsRef = useRef<Set<string>>(new Set());
  const stableOrderRef = useRef<Map<string, { status: UnifiedImportJobStatus; index: number }>>(
    new Map(),
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const serverBatchConcurrency = overview?.headlessBatch?.state?.settings?.concurrency;
  useEffect(() => {
    if (typeof serverBatchConcurrency === "number" && Number.isFinite(serverBatchConcurrency)) {
      setBatchConcurrencyInput(String(Math.max(1, Math.round(serverBatchConcurrency))));
    }
  }, [serverBatchConcurrency]);

  const serverBatchNotice = overview?.headlessBatch?.state?.notice;
  useEffect(() => {
    setIsBatchNoticeExpanded(false);
  }, [serverBatchNotice]);

  const reconcileCompletedBatchItems = useCallback(
    async (data: UnifiedImportOverviewResponseDto) => {
      const items = data.headlessBatch?.state?.items || [];
      for (const entry of items) {
        if (
          entry.status !== "completed" ||
          !entry.jobId ||
          !entry.publishedNovelId ||
          entry.firestoreSynced ||
          syncedJobIdsRef.current.has(entry.jobId) ||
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
            syncedJobIdsRef.current.add(jobId);
            await markHeadlessItemFirestoreSynced(jobId);
          }
        } catch {
          // Retry on next poll
        } finally {
          syncingJobIdsRef.current.delete(jobId);
        }
      }
    },
    [onBookImported],
  );

  const overviewInFlightRef = useRef(false);

  const loadOverview = useCallback(
    async (forceRefresh = false, showSpinner = false) => {
      if (!forceRefresh && overviewInFlightRef.current) return;
      overviewInFlightRef.current = true;
      if (showSpinner) setIsRefreshing(true);
      try {
        const data = await fetchUnifiedImportOverview(forceRefresh);
        if (!mountedRef.current) return;
        const stabilizedJobs = stabilizeJobOrder(data.jobs, stableOrderRef.current);
        const stabilizedData = { ...data, jobs: stabilizedJobs };
        setOverview(stabilizedData);
        setErrorBanner(null);
        onHeadlessStatusSync?.(data.headlessBatch);
        void reconcileCompletedBatchItems(stabilizedData);
      } catch (err: any) {
        if (!mountedRef.current) return;
        setErrorBanner(err?.message || "Failed to load import job overview.");
      } finally {
        overviewInFlightRef.current = false;
        if (mountedRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [onHeadlessStatusSync, reconcileCompletedBatchItems],
  );

  useEffect(() => {
    void loadOverview(false, false);
  }, [loadOverview]);

  const hasAnyActiveJob = Boolean(
    overview &&
      (overview.summary.running > 0 ||
        overview.headlessBatch.activeLoopRunning ||
        overview.headlessBatch.state.status === "running" ||
        overview.headlessBatch.state.status === "pausing" ||
        overview.headlessBatch.activeSingleJobIds.length > 0),
  );

  useEffect(() => {
    const intervalMs = hasAnyActiveJob ? 4000 : 12000;
    const timer = window.setInterval(() => {
      void loadOverview(false, false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [hasAnyActiveJob, loadOverview]);

  const setJobBusy = (key: string, busy: boolean) => {
    setBusyJobIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleBatchControl = async (
    action: "pause" | "resume" | "skip" | "retry_failed" | "clear" | "prune_imported",
  ) => {
    if (isBatchActionBusy) return;
    setIsBatchActionBusy(true);
    setNoticeBanner(null);
    setErrorBanner(null);
    try {
      let res: HeadlessWorkerStatusResponseDto;
      if (action === "pause") res = await pauseHeadlessImportBatch();
      else if (action === "resume") res = await resumeHeadlessImportBatch();
      else if (action === "skip") res = await skipHeadlessImportItem();
      else if (action === "retry_failed") res = await retryFailedHeadlessImportItems();
      else if (action === "prune_imported") {
        const pruneRes = await pruneHeadlessAlreadyImported();
        res = pruneRes;
        setNoticeBanner(
          pruneRes.removedCount > 0 || pruneRes.modeChangedToImport
            ? `Removed ${pruneRes.removedCount} already-imported book${pruneRes.removedCount === 1 ? "" : "s"} from active batch (${pruneRes.remainingCount} remaining; reimport disabled).`
            : "No already-imported books found in the active batch.",
        );
      } else res = await clearHeadlessImportBatch();

      onHeadlessStatusSync?.(res);
      if (action === "pause") {
        setNoticeBanner(
          res.state.status === "paused"
            ? "Batch paused (S3 checkpoints preserved)."
            : "Pause signal sent — active books will pause cleanly at their current checkpoint.",
        );
      }
      await loadOverview(true, false);
      void syncImportQueueFromCloud({ force: true });
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to update server batch.");
    } finally {
      if (mountedRef.current) setIsBatchActionBusy(false);
    }
  };

  const handleBatchConcurrencyChange = async (nextConcurrency: number) => {
    if (!Number.isFinite(nextConcurrency) || nextConcurrency < 1) return;
    const normalized = Math.max(1, Math.round(nextConcurrency));
    if (isBatchActionBusy) return;
    setIsBatchActionBusy(true);
    setErrorBanner(null);
    try {
      const res = await updateHeadlessImportSettings({ concurrency: normalized });
      onHeadlessStatusSync?.(res);
      setBatchConcurrencyInput(String(normalized));
      setNoticeBanner(`Updated batch concurrency to ${normalized}× parallel.`);
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to update concurrency setting.");
    } finally {
      if (mountedRef.current) setIsBatchActionBusy(false);
    }
  };

  const handleRectifyQueue = async () => {
    if (isRectifying) return;
    setIsRectifying(true);
    setErrorBanner(null);
    setNoticeBanner(null);
    setLastRectifyRunId(null);
    try {
      const r = await rectifyImportJobQueue();
      const parts: string[] = [];
      if (r.repairedScratchPlans > 0) {
        parts.push(`${r.repairedScratchPlans} plan${r.repairedScratchPlans === 1 ? "" : "s"} repaired from S3 artifacts`);
      }
      if (r.reconstructedBatchItems > 0) {
        parts.push(`${r.reconstructedBatchItems} queue item${r.reconstructedBatchItems === 1 ? "" : "s"} reconstructed from S3 scratch`);
      }
      if (r.prunedOrphanScratchFolders > 0) {
        parts.push(`${r.prunedOrphanScratchFolders} orphan scratch folder${r.prunedOrphanScratchFolders === 1 ? "" : "s"} invalidated`);
      }
      if (r.removedDuplicateScratchJobs > 0) {
        parts.push(`${r.removedDuplicateScratchJobs} duplicate scratch job${r.removedDuplicateScratchJobs === 1 ? "" : "s"} invalidated`);
      }
      if (r.prunedPublishedScratchJobs > 0) {
        parts.push(`${r.prunedPublishedScratchJobs} already-published scratch folder${r.prunedPublishedScratchJobs === 1 ? "" : "s"} invalidated`);
      }
      if (r.prunedDuplicateArchives > 0) {
        parts.push(`${r.prunedDuplicateArchives} duplicate archive${r.prunedDuplicateArchives === 1 ? "" : "s"} invalidated`);
      }
      if (r.mergedDuplicateBatchItems > 0) {
        parts.push(`${r.mergedDuplicateBatchItems} duplicate queue item${r.mergedDuplicateBatchItems === 1 ? "" : "s"} merged`);
      }
      if (r.relinkedBatchItems > 0) {
        parts.push(`${r.relinkedBatchItems} queue item${r.relinkedBatchItems === 1 ? "" : "s"} relinked`);
      }
      const totalReset = r.resetStuckScratchPlans + r.resetStuckBatchItems;
      if (totalReset > 0) {
        parts.push(`${totalReset} stuck running status${totalReset === 1 ? "" : "es"} reset to paused`);
      }
      if (r.syncedCompletedBatchItems > 0) {
        parts.push(`${r.syncedCompletedBatchItems} completed item${r.syncedCompletedBatchItems === 1 ? "" : "s"} synced`);
      }
      if (r.dedupedHistoryItems > 0) {
        parts.push(`${r.dedupedHistoryItems} duplicate history record${r.dedupedHistoryItems === 1 ? "" : "s"} cleaned`);
      }
      const scanPrefix =
        r.scannedScratchFolders > 0
          ? `Scanned ${r.scannedScratchFolders} S3 scratch folder${r.scannedScratchFolders === 1 ? "" : "s"}`
          : "Queue rectified";
      if (r.runId && parts.length > 0) {
        setLastRectifyRunId(r.runId);
      }
      setNoticeBanner(
        parts.length > 0
          ? `${scanPrefix}: ${parts.join(", ")} (zero files deleted; logged as ${r.runId || "reversible snapshot"}).`
          : `${scanPrefix} — all plans and queue entries are consistent.`,
      );
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to rectify import job queue.");
    } finally {
      if (mountedRef.current) setIsRectifying(false);
    }
  };

  const handleRollbackRectification = async () => {
    if (!lastRectifyRunId || isRollingBackRectify) return;
    setIsRollingBackRectify(true);
    setErrorBanner(null);
    try {
      const s = await rollbackImportQueueRectification(lastRectifyRunId);
      setLastRectifyRunId(null);
      setNoticeBanner(
        `Reversed rectification ${s.runId}: restored ${s.restoredScratchFolders} invalidated scratch folder${s.restoredScratchFolders === 1 ? "" : "s"}, ${s.restoredModifiedPlans} plan${s.restoredModifiedPlans === 1 ? "" : "s"}, and ${s.restoredArchives} archive${s.restoredArchives === 1 ? "" : "s"}.`,
      );
      await loadOverview(true, true);
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to reverse queue rectification.");
    } finally {
      if (mountedRef.current) setIsRollingBackRectify(false);
    }
  };

  const handleRunSingleInBackground = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (!job.jobId || busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      await runBookImportJobInBackground(job.jobId, { autoPublish: false });
      setNoticeBanner(`Started "${job.title}" in the server background worker.`);
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to start "${job.title}" in background.`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handlePublishJob = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      if (job.isCurrentBatch && job.batchItemId) {
        const res = await publishHeadlessReviewItem(job.batchItemId);
        onHeadlessStatusSync?.(res);
      } else if (job.jobId) {
        const snap = await publishBookImportJob(job.jobId);
        if (snap.result?.record) {
          invalidateClientNovelCache(snap.result.record.id);
          await saveImportedCatalogRecord(snap.result.record);
          await onBookImported?.(snap.result.record);
        }
      }
      setNoticeBanner(`Published "${job.title}" to S3 and live catalog.`);
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to publish "${job.title}".`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handleRetryBatchItem = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (!job.batchItemId || busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      const res = await retryFailedHeadlessImportItems(job.batchItemId);
      onHeadlessStatusSync?.(res);
      setNoticeBanner(`Queued "${job.title}" for retry on the server worker.`);
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to retry "${job.title}".`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handleDiscardScratch = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (!job.jobId || busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setConfirmDiscardJobId(null);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      await discardBookImportJob(job.jobId);
      setNoticeBanner(`Discarded S3 scratch checkpoint for "${job.title}".`);
      void syncImportQueueFromCloud({ force: true });
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to discard checkpoint for "${job.title}".`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handleStopAndArchiveJob = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (!job.jobId || busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setConfirmStopArchiveJobId(null);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      await stopAndArchiveBookImportJob(job.jobId);
      setNoticeBanner(
        `Stopped "${job.title}" — marked unresumable and automatically archived.`,
      );
      void syncImportQueueFromCloud({ force: true });
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to stop and archive "${job.title}".`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handleDeleteAndDisableJob = async (job: UnifiedImportJobDto) => {
    const stableKey = getStableJobKey(job);
    if (busyJobIds.has(stableKey)) return;
    setJobBusy(stableKey, true);
    setConfirmDeleteDisableKey(null);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      await batchDeleteAndDisableInProcessBooks([
        {
          jobId: job.jobId,
          novelId: job.novelId,
          title: job.title,
          author: job.author,
        },
      ]);
      setNoticeBanner(
        `Deleted and disabled "${job.title}" — removed from batch/history and marked unresumable.`,
      );
      void syncImportQueueFromCloud({ force: true });
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || `Failed to delete and disable "${job.title}".`);
    } finally {
      if (mountedRef.current) setJobBusy(stableKey, false);
    }
  };

  const handleDeleteAndDisableAllFailed = async () => {
    const targets = filteredJobs
      .filter((j) => j.status === "failed" || j.status === "cancelled")
      .map((j) => ({
        jobId: j.jobId,
        novelId: j.novelId,
        title: j.title,
        author: j.author,
      }));
    if (targets.length === 0 || isDeletingAllFailed) return;
    setIsDeletingAllFailed(true);
    setConfirmDeleteAllFailed(false);
    setErrorBanner(null);
    setNoticeBanner(null);
    try {
      await batchDeleteAndDisableInProcessBooks(targets);
      setNoticeBanner(
        `Deleted and disabled ${targets.length} failed/stopped ${targets.length === 1 ? "job" : "jobs"} — removed from batch/history and marked unresumable.`,
      );
      void syncImportQueueFromCloud({ force: true });
      await loadOverview(true, false);
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to delete and disable failed/stopped jobs.");
    } finally {
      if (mountedRef.current) setIsDeletingAllFailed(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBatchExpand = (batchId: string) => {
    setExpandedBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) next.delete(batchId);
      else next.add(batchId);
      return next;
    });
  };

  const filteredJobs = useMemo(() => {
    const all = overview?.jobs || [];
    const q = searchQuery.trim().toLowerCase();

    return all.filter((job) => {
      if (originFilter !== "all" && job.origin !== originFilter) return false;

      if (statusFilter === "active" && job.status !== "running") return false;
      if (statusFilter === "paused" && job.status !== "paused" && job.status !== "queued") {
        return false;
      }
      if (statusFilter === "review" && job.status !== "awaiting_review") return false;
      if (statusFilter === "completed" && job.status !== "completed") return false;
      if (
        statusFilter === "failed" &&
        job.status !== "failed" &&
        job.status !== "cancelled"
      ) {
        return false;
      }

      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.author.toLowerCase().includes(q) ||
        (job.novelId || "").toLowerCase().includes(q) ||
        (job.jobId || "").toLowerCase().includes(q) ||
        (job.batchId || "").toLowerCase().includes(q) ||
        (job.stageLabel || "").toLowerCase().includes(q)
      );
    });
  }, [overview?.jobs, originFilter, searchQuery, statusFilter]);

  const runningBookKeys = useMemo(() => {
    const keys = new Set<string>();
    const normalize = (v?: string | null) =>
      String(v || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    for (const j of overview?.jobs || []) {
      if (j.status !== "running") continue;
      if (j.novelId) keys.add(`novel:${j.novelId.trim().toLowerCase()}`);
      const baseTitle = String(j.title || "").split(/\s*(?::|—|–| - |;|\()\s*/)[0] || j.title;
      const normTitle = normalize(baseTitle) || normalize(j.title);
      if (normTitle) {
        keys.add(`book:${normTitle}|${normalize(j.author)}`);
      }
    }
    return keys;
  }, [overview?.jobs]);

  const filteredBatches = useMemo(() => {
    const list = overview?.batchHistory || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (b) =>
        b.batchId.toLowerCase().includes(q) ||
        b.mode.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q) ||
        b.items.some(
          (it) =>
            it.title.toLowerCase().includes(q) || it.author.toLowerCase().includes(q),
        ),
    );
  }, [overview?.batchHistory, searchQuery]);

  // Reset pagination to page 1 when filters or search change
  useEffect(() => {
    setJobsPage(1);
    setBatchesPage(1);
  }, [statusFilter, originFilter, searchQuery]);

  const totalJobsPages = Math.max(1, Math.ceil(filteredJobs.length / jobsPageSize));
  const safeJobsPage = Math.min(jobsPage, totalJobsPages);
  const paginatedJobs = useMemo(() => {
    const start = (safeJobsPage - 1) * jobsPageSize;
    return filteredJobs.slice(start, start + jobsPageSize);
  }, [filteredJobs, safeJobsPage, jobsPageSize]);

  const totalBatchesPages = Math.max(1, Math.ceil(filteredBatches.length / batchesPageSize));
  const safeBatchesPage = Math.min(batchesPage, totalBatchesPages);
  const paginatedBatches = useMemo(() => {
    const start = (safeBatchesPage - 1) * batchesPageSize;
    return filteredBatches.slice(start, start + batchesPageSize);
  }, [filteredBatches, safeBatchesPage, batchesPageSize]);

  useEffect(() => {
    if (jobsPage > totalJobsPages) setJobsPage(totalJobsPages);
  }, [jobsPage, totalJobsPages]);

  useEffect(() => {
    if (batchesPage > totalBatchesPages) setBatchesPage(totalBatchesPages);
  }, [batchesPage, totalBatchesPages]);

  const scrollToListTop = useCallback(() => {
    listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const borderTone = isDarkMode ? "border-[#2a241e]" : "border-[#e6e0d5]";
  const surfaceBg = isDarkMode ? "bg-[#1a1612]" : "bg-[#decaa9]";
  const mutedText = isDarkMode ? "text-[#9c9284]" : "text-[#665e53]";
  const subtleBg = isDarkMode ? "bg-[#211c17]" : "bg-[#f5f1ea]";
  const divideTone = isDarkMode ? "divide-[#2a241e]" : "divide-[#ebe5da]";
  const paginationBtnClass = isDarkMode
    ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
    : "bg-[#efe7d8] border-[#d4c8b5] text-[#26211b] hover:bg-[#e6d7be]";

  const renderPaginationFooter = (opts: {
    totalItems: number;
    currentPage: number;
    totalPages: number;
    pageSize: number;
    pageSizeOptions: number[];
    itemLabel: string;
    onPageChange: (nextPage: number) => void;
    onPageSizeChange: (nextSize: number) => void;
  }) => {
    const startRow = opts.totalItems === 0 ? 0 : (opts.currentPage - 1) * opts.pageSize + 1;
    const endRow = Math.min(opts.totalItems, opts.currentPage * opts.pageSize);
    const pageItems = buildPaginationItems(opts.currentPage, opts.totalPages);
    const goTo = (nextPage: number) => {
      const clamped = Math.max(1, Math.min(opts.totalPages, nextPage));
      if (clamped !== opts.currentPage) {
        opts.onPageChange(clamped);
        scrollToListTop();
      }
    };

    return (
      <div
        className={cn(
          "px-4 py-3 border-t flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs",
          borderTone,
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className={cn("font-mono tabular-nums", mutedText)}>
            Showing {startRow.toLocaleString()}–{endRow.toLocaleString()} of{" "}
            {opts.totalItems.toLocaleString()} {opts.itemLabel}
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span className={mutedText}>Rows:</span>
            <select
              aria-label={`Rows per page for ${opts.itemLabel}`}
              value={opts.pageSize}
              onChange={(e) => {
                opts.onPageSizeChange(Number(e.target.value));
                opts.onPageChange(1);
                scrollToListTop();
              }}
              className={cn(
                "h-7 px-2 rounded-md border text-xs font-mono tabular-nums focus:outline-none focus:ring-1 focus:ring-amber-500/60 cursor-pointer",
                isDarkMode
                  ? "bg-[#221d18] border-[#352e27] text-[#ece6dd]"
                  : "bg-[#efe7d8] border-[#d4c8b5] text-[#1b1109]",
              )}
            >
              {opts.pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>

        {opts.totalPages > 1 && (
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => goTo(1)}
              disabled={opts.currentPage <= 1}
              aria-label="First page"
              className={cn(
                "h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                paginationBtnClass,
              )}
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => goTo(opts.currentPage - 1)}
              disabled={opts.currentPage <= 1}
              aria-label="Previous page"
              className={cn(
                "h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                paginationBtnClass,
              )}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prev</span>
            </button>

            {pageItems.map((item, idx) =>
              item === "ellipsis" ? (
                <span
                  key={`ellipsis-${idx}`}
                  className={cn("px-1.5 font-mono select-none", mutedText)}
                >
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => goTo(item)}
                  aria-current={item === opts.currentPage ? "page" : undefined}
                  className={cn(
                    "h-7 min-w-[28px] px-2 inline-flex items-center justify-center rounded-md border text-xs font-mono tabular-nums transition-colors cursor-pointer",
                    item === opts.currentPage
                      ? isDarkMode
                        ? "bg-amber-600 border-amber-500 text-white font-semibold"
                        : "bg-[#8b7355] border-[#735e44] text-white font-semibold"
                      : paginationBtnClass,
                  )}
                >
                  {item}
                </button>
              ),
            )}

            <button
              type="button"
              onClick={() => goTo(opts.currentPage + 1)}
              disabled={opts.currentPage >= opts.totalPages}
              aria-label="Next page"
              className={cn(
                "h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                paginationBtnClass,
              )}
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => goTo(opts.totalPages)}
              disabled={opts.currentPage >= opts.totalPages}
              aria-label="Last page"
              className={cn(
                "h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                paginationBtnClass,
              )}
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const currentBatch = overview?.headlessBatch?.state;
  const hasCurrentBatch = Boolean(currentBatch?.batchId && currentBatch.items.length > 0);
  const currentBatchRunning = Boolean(
    hasCurrentBatch &&
      (overview?.headlessBatch.activeLoopRunning ||
        currentBatch?.status === "running" ||
        currentBatch?.status === "pausing"),
  );
  const currentBatchCompleted = hasCurrentBatch
    ? currentBatch!.items.filter((i) => i.status === "completed").length
    : 0;
  const currentBatchFailed = hasCurrentBatch
    ? currentBatch!.items.filter((i) => i.status === "failed").length
    : 0;
  const currentBatchRunnable = hasCurrentBatch
    ? currentBatch!.items.filter((i) => i.status === "pending" || i.status === "paused").length
    : 0;

  const summary = overview?.summary;
  const failedOrStoppedCount = useMemo(() => {
    if (!summary) return 0;
    if (typeof summary.cancelled === "number") {
      return summary.failed + summary.cancelled;
    }
    return (overview?.jobs || []).filter(
      (j) => j.status === "failed" || j.status === "cancelled",
    ).length;
  }, [overview?.jobs, summary]);

  return (
    <div className="space-y-4">
      {/* Summary Strip — flat single-elevation hairline grid with clickable filters */}
      <div
        className={cn(
          "rounded-xl border overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
          borderTone,
          surfaceBg,
          isDarkMode
            ? "divide-y sm:divide-y-0 sm:divide-x divide-[#2a241e]"
            : "divide-y sm:divide-y-0 sm:divide-x divide-[#e6e0d5]",
        )}
      >
        {[
          {
            key: "active" as StatusFilter,
            label: "Active",
            value: summary ? String(summary.running) : "—",
            accent:
              (summary?.running || 0) > 0
                ? isDarkMode
                  ? "text-emerald-400"
                  : "text-emerald-700"
                : "",
          },
          {
            key: "paused" as StatusFilter,
            label: "Paused / Queued",
            value: summary ? String(summary.paused) : "—",
            accent:
              (summary?.paused || 0) > 0
                ? isDarkMode
                  ? "text-amber-300"
                  : "text-amber-700"
                : "",
          },
          {
            key: "review" as StatusFilter,
            label: "Awaiting Review",
            value: summary ? String(summary.awaitingReview) : "—",
            accent:
              (summary?.awaitingReview || 0) > 0
                ? isDarkMode
                  ? "text-amber-400"
                  : "text-amber-700"
                : "",
          },
          {
            key: "completed" as StatusFilter,
            label: "Completed",
            value: summary ? String(summary.completed) : "—",
            accent: "",
          },
          {
            key: "failed" as StatusFilter,
            label: "Failed / Stopped",
            value: summary ? String(failedOrStoppedCount) : "—",
            accent:
              (summary?.failed || 0) > 0
                ? isDarkMode
                  ? "text-rose-400"
                  : "text-rose-700"
                : "",
          },
          {
            key: "all" as StatusFilter,
            label: "Tracked Spend",
            value: summary ? formatUsd(summary.totalCostUsd) : "—",
            accent: "",
          },
        ].map((metric) => {
          const isSelected = statusFilter === metric.key && metric.key !== "all";
          return (
            <button
              key={metric.label}
              type="button"
              onClick={() =>
                setStatusFilter((prev) => (prev === metric.key ? "all" : metric.key))
              }
              className={cn(
                "px-4 py-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                isSelected
                  ? isDarkMode
                    ? "bg-[#251f19]"
                    : "bg-[#f4eee3]"
                  : isDarkMode
                    ? "hover:bg-[#201b16]"
                    : "hover:bg-[#f0e4ce]",
              )}
            >
              <div className={cn("text-[11px] font-medium whitespace-nowrap", mutedText)}>
                {metric.label}
              </div>
              <div
                className={cn(
                  "text-lg font-semibold tabular-nums mt-0.5 leading-tight",
                  metric.accent || (isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]"),
                )}
              >
                {metric.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Headless Batch Bar (only when a server batch is loaded) */}
      {hasCurrentBatch && currentBatch && (
        <div
          className={cn(
            "rounded-xl border px-4 py-3 flex flex-col gap-2.5",
            borderTone,
            surfaceBg,
          )}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs flex-wrap">
                {currentBatchRunning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500 shrink-0" />
                ) : (
                  <Server className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span className="font-semibold">
                  Active Server Batch ({currentBatch.mode === "reimport" ? "Reimport" : "Import"})
                </span>
                <span className={mutedText} aria-hidden="true">
                  ·
                </span>
                <span className={cn("tabular-nums", mutedText)}>
                  {currentBatchCompleted}/{currentBatch.items.length} completed
                  {currentBatchRunning && (currentBatch.activeItemIds?.length || (currentBatch.activeItemId ? 1 : 0)) > 0
                    ? ` · ${currentBatch.activeItemIds?.length || 1} running`
                    : ""}
                  {currentBatchFailed > 0 ? ` · ${currentBatchFailed} failed` : ""}
                  {currentBatchRunnable > 0 ? ` · ${currentBatchRunnable} remaining` : ""}
                </span>
                <span className={mutedText} aria-hidden="true">
                  ·
                </span>
                <span className={cn("font-mono text-[11px]", mutedText)}>
                  {currentBatch.batchId}
                </span>
                <WorkerInstanceUtilizationBadge
                  status={overview?.headlessBatch}
                  isDarkMode={isDarkMode}
                  expanded={showInstanceBreakdown}
                  onToggleExpand={() => setShowInstanceBreakdown((v) => !v)}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
            {(() => {
              const savedConcurrency = Math.max(
                1,
                Math.round(currentBatch.settings?.concurrency || 1),
              );
              const parsedDraft = Math.round(Number(batchConcurrencyInput));
              const draftIsValid =
                batchConcurrencyInput.trim() !== "" &&
                Number.isFinite(parsedDraft) &&
                parsedDraft >= 1;
              const draftChanged = draftIsValid && parsedDraft !== savedConcurrency;
              const commitBatchConcurrency = () => {
                if (!draftIsValid) {
                  setBatchConcurrencyInput(String(savedConcurrency));
                  return;
                }
                const next = Math.max(1, parsedDraft);
                setBatchConcurrencyInput(String(next));
                if (next !== savedConcurrency) {
                  void handleBatchConcurrencyChange(next);
                }
              };
              return (
                <div className="inline-flex items-center gap-1.5 shrink-0">
                  <label
                    className={cn(
                      "inline-flex items-center gap-1.5 h-8 px-2 rounded-lg border text-xs whitespace-nowrap shrink-0",
                      isDarkMode
                        ? "bg-[#221d18] border-[#352e27] text-[#c7beb0]"
                        : "bg-[#decaa9] border-[#d9d2c5] text-[#4a433a]",
                    )}
                    title="Parallel batch concurrency (enter any number of books at once)"
                  >
                    <span className={mutedText}>Parallel:</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={batchConcurrencyInput}
                      disabled={isBatchActionBusy}
                      onChange={(e) => setBatchConcurrencyInput(e.target.value)}
                      onBlur={commitBatchConcurrency}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitBatchConcurrency();
                        } else if (e.key === "Escape") {
                          setBatchConcurrencyInput(String(savedConcurrency));
                        }
                      }}
                      aria-label="Batch parallel concurrency"
                      className={cn(
                        "w-12 bg-transparent font-semibold tabular-nums text-right focus:outline-none",
                        isDarkMode ? "text-[#ece6dd]" : "text-[#1b1109]",
                      )}
                    />
                    <span className={cn("text-[11px] font-semibold select-none", mutedText)}>
                      ×
                    </span>
                  </label>
                  {draftChanged && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBatchActionBusy}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitBatchConcurrency}
                      className="h-8 px-2.5 text-xs rounded-lg bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                    >
                      Set
                    </Button>
                  )}
                </div>
              );
            })()}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isBatchActionBusy}
              onClick={() => void handleBatchControl("prune_imported")}
              title="Remove books already in the library from this active batch and prevent any reimports"
              className={cn(
                "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                isDarkMode
                  ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                  : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
              )}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Prune Imported</span>
            </Button>
            {currentBatchRunning ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    isBatchActionBusy ||
                    (!currentBatch.activeItemId && !(currentBatch.activeItemIds?.length))
                  }
                  onClick={() => void handleBatchControl("skip")}
                  className={cn(
                    "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                    isDarkMode
                      ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                      : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                  )}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Skip Active</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isBatchActionBusy}
                  onClick={() => void handleBatchControl("pause")}
                  title={
                    currentBatch.status === "pausing"
                      ? "Pause requested — click again to re-send pause signal or force pause if worker is stalled"
                      : "Pause the server batch cleanly at the next checkpoint"
                  }
                  className="h-8 px-3 text-xs font-semibold rounded-lg gap-1.5 bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{currentBatch.status === "pausing" ? "Pausing…" : "Pause Batch"}</span>
                </Button>
              </>
            ) : (
              <>
                {currentBatchRunnable > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBatchActionBusy}
                    onClick={() => void handleBatchControl("resume")}
                    className="h-8 px-3 text-xs font-semibold rounded-lg gap-1.5 bg-[#8b7355] hover:bg-[#735e44] text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Resume ({currentBatchRunnable})</span>
                  </Button>
                )}
                {currentBatchFailed > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBatchActionBusy}
                    onClick={() => void handleBatchControl("retry_failed")}
                    className={cn(
                      "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                      isDarkMode
                        ? "bg-rose-950/35 border-rose-800/50 text-rose-300 hover:bg-rose-950/60"
                        : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                    )}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Failed ({currentBatchFailed})</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBatchActionBusy}
                  onClick={() => void handleBatchControl("clear")}
                  title="Archive this batch into Batch Runs history and reset the active batch slot"
                  className={cn(
                    "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                    isDarkMode
                      ? "bg-[#221d18] border-[#352e27] text-[#b8afa2] hover:text-rose-300 hover:bg-[#2b251f]"
                      : "bg-[#decaa9] border-[#d9d2c5] text-[#5a5248] hover:text-rose-700 hover:bg-[#e6d7be]",
                  )}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Archive & Clear</span>
                </Button>
              </>
            )}

            {onOpenBatchControls && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onOpenBatchControls(currentBatch.mode)}
                className={cn(
                  "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                  isDarkMode
                    ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                    : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                )}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Batch Options</span>
              </Button>
            )}
          </div>
          </div>

          {showInstanceBreakdown && (
            <WorkerInstanceBreakdownStrip
              status={overview?.headlessBatch}
              isDarkMode={isDarkMode}
              onWorkersRefreshed={(fresh) => {
                setOverview((prev) => (prev ? { ...prev, headlessBatch: fresh } : prev));
                onHeadlessStatusSync?.(fresh);
              }}
            />
          )}

          {currentBatch.notice && (() => {
            const noticeText = String(currentBatch.notice).trim();
            if (!noticeText) return null;
            const isLongNotice = noticeText.length > 140 || noticeText.includes("\n");
            const isErrorNotice = /error|fail|exception|quota|timed?\s*out|abort|refused|\b[45]\d\d\b/i.test(
              noticeText,
            );
            return (
              <div
                className={cn(
                  "w-full min-w-0 rounded-lg border px-3 py-2 text-xs flex items-start justify-between gap-2.5",
                  isErrorNotice
                    ? isDarkMode
                      ? "bg-rose-950/25 border-rose-800/45 text-rose-200/90"
                      : "bg-rose-50/85 border-rose-200 text-rose-900"
                    : isDarkMode
                      ? "bg-[#191512] border-[#2e2720] text-[#b8afa2]"
                      : "bg-[#f4eee3] border-[#ddd3c2] text-[#4a433a]",
                )}
              >
                <div
                  className={cn(
                    "min-w-0 flex-1 leading-snug break-words [overflow-wrap:anywhere]",
                    isBatchNoticeExpanded
                      ? "max-h-36 overflow-y-auto pr-1 custom-scrollbar whitespace-pre-wrap font-mono text-[11px]"
                      : "line-clamp-2",
                  )}
                  title={!isBatchNoticeExpanded && isLongNotice ? noticeText : undefined}
                >
                  {noticeText}
                </div>
                {isLongNotice && (
                  <button
                    type="button"
                    onClick={() => setIsBatchNoticeExpanded((prev) => !prev)}
                    className={cn(
                      "text-[11px] font-medium whitespace-nowrap shrink-0 underline underline-offset-2 cursor-pointer transition-opacity opacity-85 hover:opacity-100",
                      isErrorNotice
                        ? isDarkMode
                          ? "text-rose-300"
                          : "text-rose-700"
                        : isDarkMode
                          ? "text-amber-400"
                          : "text-[#7a5a2d]",
                    )}
                  >
                    {isBatchNoticeExpanded ? "Collapse" : "Show full"}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {!hasCurrentBatch &&
        overview?.headlessBatch &&
        ((overview.headlessBatch.liveWorkerCount || 0) > 0 ||
          (overview.headlessBatch.liveWorkers?.length || 0) > 0) && (
          <div
            className={cn(
              "rounded-xl border px-4 py-2.5 flex flex-col gap-2",
              borderTone,
              surfaceBg,
            )}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <Server className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="font-semibold">Server Import Workers</span>
                <WorkerInstanceUtilizationBadge
                  status={overview.headlessBatch}
                  isDarkMode={isDarkMode}
                  expanded={showInstanceBreakdown}
                  onToggleExpand={() => setShowInstanceBreakdown((v) => !v)}
                />
              </div>
              <span className={cn("text-[11px]", mutedText)}>
                {overview.headlessBatch.distributedMode
                  ? "Distributed multi-instance worker pool"
                  : "Single server worker instance"}
              </span>
            </div>
            {showInstanceBreakdown && (
              <WorkerInstanceBreakdownStrip
                status={overview.headlessBatch}
                isDarkMode={isDarkMode}
                onWorkersRefreshed={(fresh) => {
                  setOverview((prev) => (prev ? { ...prev, headlessBatch: fresh } : prev));
                  onHeadlessStatusSync?.(fresh);
                }}
              />
            )}
          </div>
        )}

      {/* Feedback Notices */}
      {errorBanner && (
        <div
          className={cn(
            "rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs",
            isDarkMode
              ? "bg-rose-950/35 border-rose-800/50 text-rose-200"
              : "bg-rose-50 border-rose-200 text-rose-800",
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss error"
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {noticeBanner && (
        <div
          className={cn(
            "rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs",
            isDarkMode
              ? "bg-emerald-950/30 border-emerald-800/50 text-emerald-200"
              : "bg-emerald-50 border-emerald-200 text-emerald-800",
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate">{noticeBanner}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {lastRectifyRunId && (
              <button
                type="button"
                disabled={isRollingBackRectify}
                onClick={() => void handleRollbackRectification()}
                className={cn(
                  "px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-emerald-700/70 bg-emerald-900/40 hover:bg-emerald-900/70 text-emerald-100"
                    : "border-emerald-300 bg-emerald-100 hover:bg-emerald-200 text-emerald-900",
                )}
              >
                {isRollingBackRectify ? "Reversing…" : "Undo"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNoticeBanner(null);
                setLastRectifyRunId(null);
              }}
              aria-label="Dismiss notice"
              className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          {/* Status segmented control */}
          <div
            className={cn("inline-flex items-center gap-0.5 p-1 rounded-lg border", borderTone, subtleBg)}
            role="tablist"
            aria-label="Filter imports by status"
          >
            {(
              [
                { id: "all", label: "All", count: summary?.total },
                { id: "active", label: "Active", count: summary?.running },
                { id: "paused", label: "Paused", count: summary?.paused },
                { id: "review", label: "Review", count: summary?.awaitingReview },
                { id: "completed", label: "Completed", count: summary?.completed },
                {
                  id: "failed",
                  label: "Failed",
                  count: summary ? failedOrStoppedCount : undefined,
                },
                {
                  id: "batches",
                  label: "Batch Runs",
                  count: overview?.batchHistory?.length,
                },
              ] as Array<{ id: StatusFilter; label: string; count?: number }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    "px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums",
                    active
                      ? isDarkMode
                        ? "bg-[#312921] text-[#f5efe6]"
                        : "bg-[#decaa9] text-[#1b1109] shadow-xs"
                      : isDarkMode
                        ? "text-[#9c9284] hover:text-[#ece6dd]"
                        : "text-[#665e53] hover:text-[#241910]",
                  )}
                >
                  {tab.label}
                  {typeof tab.count === "number" ? ` (${tab.count})` : ""}
                </button>
              );
            })}
          </div>

          {/* Origin segmented control (hidden when viewing Batch Runs tab) */}
          {statusFilter !== "batches" && (
            <div
              className={cn("inline-flex items-center gap-0.5 p-1 rounded-lg border", borderTone, subtleBg)}
              role="group"
              aria-label="Filter by import origin"
            >
              {(
                [
                  { id: "all", label: "All Origins" },
                  { id: "batch", label: `Batch (${summary?.batchJobs ?? 0})` },
                  { id: "individual", label: `Individual (${summary?.individualJobs ?? 0})` },
                ] as Array<{ id: OriginFilter; label: string }>
              ).map((opt) => {
                const active = originFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOriginFilter(opt.id)}
                    className={cn(
                      "px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums",
                      active
                        ? isDarkMode
                          ? "bg-[#312921] text-[#f5efe6]"
                          : "bg-[#decaa9] text-[#1b1109] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#665e53] hover:text-[#241910]",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Search + Refresh */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex-1 sm:w-56">
            <Search
              className={cn(
                "w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none",
                mutedText,
              )}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter title, author, job ID…"
              className={cn(
                "w-full h-8 pl-8 pr-7 text-xs rounded-lg border focus:outline-none focus:ring-1 focus:ring-amber-500/60",
                isDarkMode
                  ? "bg-[#1a1612] border-[#322b24] text-[#ece6dd] placeholder:text-[#786f63]"
                  : "bg-[#decaa9] border-[#d9d2c5] text-[#1b1109] placeholder:text-[#8c8478]",
              )}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear filter"
                className={cn(
                  "absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer",
                  mutedText,
                )}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {statusFilter === "failed" && filteredJobs.length > 0 && (
            confirmDeleteAllFailed ? (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={isDeletingAllFailed}
                  onClick={() => void handleDeleteAndDisableAllFailed()}
                  className="h-8 px-2.5 text-xs font-semibold rounded-lg bg-rose-700 hover:bg-rose-800 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isDeletingAllFailed ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                  ) : null}
                  Confirm Delete &amp; Disable ({filteredJobs.length})
                </Button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAllFailed(false)}
                  className={cn("text-xs px-1.5 py-1 cursor-pointer", mutedText)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDeletingAllFailed || isRefreshing}
                onClick={() => setConfirmDeleteAllFailed(true)}
                title="Delete and disable all failed/stopped jobs shown in this tab so they are removed and never resumed"
                className={cn(
                  "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
                  isDarkMode
                    ? "bg-rose-950/35 border-rose-800/50 text-rose-300 hover:bg-rose-950/60"
                    : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                )}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Delete &amp; Disable All ({filteredJobs.length})</span>
              </Button>
            )
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRectifying || isRefreshing}
            onClick={() => void handleRectifyQueue()}
            title="Scan S3 scratch space bottom-up, soft-invalidate duplicates/orphans without deleting files, and log a reversible snapshot"
            className={cn(
              "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
              isDarkMode
                ? "bg-[#1f1b17] border-[#352e27] text-amber-300 hover:bg-[#2a241e]"
                : "bg-[#decaa9] border-[#d9d2c5] text-[#5c3d16] hover:bg-[#e6d7be]",
            )}
          >
            {isRectifying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wrench className="w-3.5 h-3.5" />
            )}
            <span>Rectify Queue</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRefreshing}
            onClick={() => {
              void Promise.all([
                loadOverview(true, true),
                onRefreshLibrary
                  ? Promise.resolve(onRefreshLibrary())
                  : Promise.all([
                      ensureCoreCatalogLoaded({ forceRefresh: true }).catch(() => {}),
                      listImportedNovels({ forceRefresh: true }).catch(() => {}),
                    ]),
              ]);
            }}
            title="Force refresh all batch runs, checkpoints, history, and library page counts from server"
            className={cn(
              "h-8 px-2.5 text-xs rounded-lg gap-1.5 whitespace-nowrap shrink-0 cursor-pointer",
              isDarkMode
                ? "bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]"
                : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Main List Viewport */}
      <div ref={listTopRef} className="scroll-mt-4" />
      {isLoading ? (
        <div className={cn("rounded-xl border divide-y", borderTone, surfaceBg, divideTone)}>
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div
                  className={cn(
                    "h-4 w-52 rounded",
                    isDarkMode ? "bg-[#26201a]" : "bg-[#eee8de]",
                  )}
                />
                <div
                  className={cn(
                    "h-3 w-72 rounded",
                    isDarkMode ? "bg-[#211c17]" : "bg-[#f3eee5]",
                  )}
                />
              </div>
              <div
                className={cn(
                  "h-4 w-24 rounded",
                  isDarkMode ? "bg-[#26201a]" : "bg-[#eee8de]",
                )}
              />
            </div>
          ))}
        </div>
      ) : statusFilter === "batches" ? (
        /* Historical & Current Batch Runs View */
        filteredBatches.length === 0 ? (
          <div className={cn("rounded-xl border p-10 text-center space-y-2", borderTone, surfaceBg)}>
            <Layers className={cn("w-5 h-5 mx-auto", mutedText)} />
            <p className="text-sm font-semibold">No batch runs recorded yet</p>
            <p className={cn("text-xs max-w-md mx-auto leading-relaxed", mutedText)}>
              Select multiple books in the Queued or Reimport tab and start a headless batch to track batch runs here.
            </p>
          </div>
        ) : (
          <div className={cn("rounded-xl border overflow-hidden", borderTone, surfaceBg)}>
            <div className={cn("divide-y", divideTone)}>
            {paginatedBatches.map((batch: HeadlessBatchHistoryEntryDto) => {
              const isExpanded = expandedBatchIds.has(batch.batchId);
              const isCurrent = batch.batchId === currentBatch?.batchId;
              return (
                <div key={batch.batchId} className="px-4 py-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap text-sm">
                        <span className="font-serif font-bold">
                          {batch.mode === "reimport" ? "Batch Reimport" : "Batch Import"} ·{" "}
                          {batch.totalItems} {batch.totalItems === 1 ? "book" : "books"}
                        </span>
                        <span className={mutedText} aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={cn(
                            "text-xs font-medium capitalize",
                            batch.status === "running" || batch.status === "pausing"
                              ? isDarkMode
                                ? "text-emerald-400"
                                : "text-emerald-700"
                              : batch.status === "failed"
                                ? isDarkMode
                                  ? "text-rose-400"
                                  : "text-rose-700"
                                : batch.status === "paused"
                                  ? isDarkMode
                                    ? "text-amber-300"
                                    : "text-amber-700"
                                  : mutedText,
                          )}
                        >
                          {isCurrent ? `${batch.status} (current)` : batch.status}
                        </span>
                      </div>
                      <div className={cn("text-xs mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 tabular-nums", mutedText)}>
                        <span>Started {formatAbsoluteTime(batch.startedAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{batch.completedCount} completed</span>
                        {batch.awaitingReviewCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{batch.awaitingReviewCount} awaiting review</span>
                          </>
                        )}
                        {batch.failedCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{batch.failedCount} failed</span>
                          </>
                        )}
                        {batch.skippedCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{batch.skippedCount} skipped</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px]">{batch.batchId}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className={cn("text-xs font-mono tabular-nums", mutedText)}>
                        {formatUsd(batch.totalCostUsd)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleBatchExpand(batch.batchId)}
                        className={cn(
                          "inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0",
                          isDarkMode
                            ? "text-[#c7beb0] hover:bg-[#26201a]"
                            : "text-[#4a433a] hover:bg-[#f2ece2]",
                        )}
                      >
                        <span>{isExpanded ? "Hide books" : "View books"}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (() => {
                    const BATCH_ITEMS_PAGE_SIZE = 20;
                    const totalItemPages = Math.max(
                      1,
                      Math.ceil(batch.items.length / BATCH_ITEMS_PAGE_SIZE),
                    );
                    const currentItemPage = Math.min(
                      totalItemPages,
                      Math.max(1, batchItemsPageById[batch.batchId] || 1),
                    );
                    const startItemIdx = (currentItemPage - 1) * BATCH_ITEMS_PAGE_SIZE;
                    const visibleBatchItems = batch.items.slice(
                      startItemIdx,
                      startItemIdx + BATCH_ITEMS_PAGE_SIZE,
                    );
                    return (
                      <div
                        className={cn(
                          "mt-3 pt-2.5 border-t divide-y text-xs",
                          borderTone,
                          divideTone,
                        )}
                      >
                        {visibleBatchItems.map((it) => (
                          <div
                            key={`${batch.batchId}-${it.itemId}`}
                            className="py-2 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">
                                {it.title}{" "}
                                <span className={cn("font-normal", mutedText)}>— {it.author}</span>
                              </div>
                              <div className={cn("text-[11px] mt-0.5 truncate", mutedText)}>
                                {it.error ? it.error : it.statusMessage}
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 tabular-nums">
                              <span className={cn("capitalize text-[11px]", mutedText)}>
                                {it.status.replace("_", " ")}
                              </span>
                              <span className={cn("font-mono text-[11px]", mutedText)}>
                                {formatUsd(it.actualCostUsd)}
                              </span>
                              {it.jobId && onOpenInSingleImporter && (
                                <button
                                  type="button"
                                  onClick={() => onOpenInSingleImporter({ jobId: it.jobId })}
                                  className="text-[11px] font-medium text-amber-500 hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  Inspect
                                </button>
                              )}
                              {it.publishedNovelId && onOpenBook && (
                                <button
                                  type="button"
                                  onClick={() => onOpenBook(it.publishedNovelId!)}
                                  className="text-[11px] font-medium text-emerald-500 hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  Open
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                        {totalItemPages > 1 && (
                          <div className="pt-2.5 flex items-center justify-between gap-2 text-[11px]">
                            <span className={cn("font-mono tabular-nums", mutedText)}>
                              Showing {startItemIdx + 1}–
                              {Math.min(batch.items.length, startItemIdx + BATCH_ITEMS_PAGE_SIZE)}{" "}
                              of {batch.items.length} books
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={currentItemPage <= 1}
                                onClick={() =>
                                  setBatchItemsPageById((prev) => ({
                                    ...prev,
                                    [batch.batchId]: Math.max(1, currentItemPage - 1),
                                  }))
                                }
                                className={cn(
                                  "h-6 px-2 inline-flex items-center gap-1 rounded border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  paginationBtnClass,
                                )}
                              >
                                <ChevronLeft className="w-3 h-3" />
                                <span>Prev</span>
                              </button>
                              <span className={cn("px-1.5 font-mono tabular-nums", mutedText)}>
                                {currentItemPage}/{totalItemPages}
                              </span>
                              <button
                                type="button"
                                disabled={currentItemPage >= totalItemPages}
                                onClick={() =>
                                  setBatchItemsPageById((prev) => ({
                                    ...prev,
                                    [batch.batchId]: Math.min(totalItemPages, currentItemPage + 1),
                                  }))
                                }
                                className={cn(
                                  "h-6 px-2 inline-flex items-center gap-1 rounded border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  paginationBtnClass,
                                )}
                              >
                                <span>Next</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            </div>
            {renderPaginationFooter({
              totalItems: filteredBatches.length,
              currentPage: safeBatchesPage,
              totalPages: totalBatchesPages,
              pageSize: batchesPageSize,
              pageSizeOptions: [10, 20, 50],
              itemLabel: filteredBatches.length === 1 ? "batch run" : "batch runs",
              onPageChange: setBatchesPage,
              onPageSizeChange: setBatchesPageSize,
            })}
          </div>
        )
      ) : filteredJobs.length === 0 ? (
        <div className={cn("rounded-xl border p-10 text-center space-y-2", borderTone, surfaceBg)}>
          <Clock className={cn("w-5 h-5 mx-auto", mutedText)} />
          <p className="text-sm font-semibold">No matching import jobs</p>
          <p className={cn("text-xs max-w-md mx-auto leading-relaxed", mutedText)}>
            {searchQuery || statusFilter !== "all" || originFilter !== "all"
              ? "Try clearing your search or switching back to All to see every active, paused, and historical import."
              : "Once you start a single book import or headless batch run, live progress and full history appear here."}
          </p>
          {(searchQuery || statusFilter !== "all" || originFilter !== "all") && (
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                  setOriginFilter("all");
                }}
                className="h-8 px-3 text-xs rounded-lg cursor-pointer"
              >
                Reset Filters
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* Unified Job Rows */
        <div className={cn("rounded-xl border overflow-hidden", borderTone, surfaceBg)}>
          <div className={cn("divide-y", divideTone)}>
          {paginatedJobs.map((job) => {
            const stableKey = getStableJobKey(job);
            const isExpanded = expandedIds.has(stableKey);
            const isBusy = busyJobIds.has(stableKey);
            const statusDisplay = getStatusDisplay(job.status, isDarkMode);
            const showProgressBar =
              job.status === "running" ||
              job.status === "paused" ||
              job.status === "awaiting_review" ||
              (job.status === "failed" && job.progressPercent > 0 && job.progressPercent < 100);

            const anotherJobRunningForSameBook = (() => {
              if (job.status === "running") return false;
              if (job.novelId && runningBookKeys.has(`novel:${job.novelId.trim().toLowerCase()}`)) {
                return true;
              }
              const normalize = (v?: string | null) =>
                String(v || "")
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, " ")
                  .trim();
              const baseTitle =
                String(job.title || "").split(/\s*(?::|—|–| - |;|\()\s*/)[0] || job.title;
              const normTitle = normalize(baseTitle) || normalize(job.title);
              return Boolean(
                normTitle && runningBookKeys.has(`book:${normTitle}|${normalize(job.author)}`),
              );
            })();

            const canRunBackground =
              Boolean(job.jobId) &&
              job.hasScratchCheckpoint &&
              !job.unresumable &&
              !job.backgroundRunning &&
              !job.isCurrentBatch &&
              !anotherJobRunningForSameBook &&
              (job.status === "paused" || job.status === "queued" || job.status === "failed");

            const canPublish =
              job.status === "awaiting_review" &&
              !job.unresumable &&
              Boolean(job.jobId || (job.isCurrentBatch && job.batchItemId));

            const canRetryBatchItem =
              Boolean(job.isCurrentBatch && job.batchItemId) &&
              !currentBatchRunning &&
              (job.status === "failed" || job.status === "skipped");

            const isFailedOrStopped =
              job.status === "failed" || job.status === "cancelled";

            const canDeleteAndDisable = isFailedOrStopped;

            const canStopAndArchive =
              !isFailedOrStopped &&
              Boolean(job.jobId) &&
              !job.unresumable &&
              job.status !== "completed";

            const canDiscard =
              Boolean(job.jobId) &&
              job.hasScratchCheckpoint &&
              !job.backgroundRunning &&
              job.status !== "running" &&
              job.status !== "completed";

            return (
              <div
                key={stableKey}
                className={cn(
                  "px-4 py-3 transition-colors",
                  job.status === "running"
                    ? isDarkMode
                      ? "bg-emerald-950/15"
                      : "bg-emerald-50/40"
                    : isDarkMode
                      ? "hover:bg-[#1f1b16]"
                      : "hover:bg-[#faf7f1]",
                )}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  {/* Left: Book identity, clean unboxed metadata, and live stage */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h4 className="font-serif font-bold text-sm leading-snug">
                        {job.title}
                      </h4>
                      <span className={cn("text-xs", mutedText)}>{job.author}</span>
                    </div>

                    <div
                      className={cn(
                        "mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] tabular-nums",
                        mutedText,
                      )}
                    >
                      <span>{job.origin === "batch" ? "Batch" : "Individual"}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.mode === "reimport" ? "Reimport" : "Import"}</span>
                      {job.totalChapters > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {job.completedChapters}/{job.totalChapters} ch
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span title={formatAbsoluteTime(job.updatedAt)}>
                        {formatRelativeTime(job.updatedAt)}
                      </span>
                      {job.jobId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[10px] opacity-80">{job.jobId}</span>
                        </>
                      )}
                    </div>

                    {/* Stage & inline progress */}
                    <div className="mt-1.5 flex items-center gap-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 text-xs font-medium shrink-0",
                          statusDisplay.textClass,
                        )}
                      >
                        {job.status === "running" && (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        )}
                        {job.status === "completed" && (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        )}
                        {job.status === "failed" && (
                          <AlertCircle className="w-3 h-3 shrink-0" />
                        )}
                        {(job.status === "paused" || job.status === "queued") && (
                          <Pause className="w-3 h-3 shrink-0" />
                        )}
                        {job.status === "awaiting_review" && <Eye className="w-3 h-3 shrink-0" />}
                        <span>{statusDisplay.label}</span>
                      </span>

                      <span className={cn("text-xs truncate", mutedText)}>
                        {job.error ? job.error : job.stageLabel}
                      </span>
                    </div>

                    {showProgressBar && (
                      <div className="mt-2 flex items-center gap-2.5 max-w-md">
                        <div
                          className={cn(
                            "flex-1 h-1.5 rounded-full overflow-hidden",
                            isDarkMode ? "bg-[#2a241e]" : "bg-[#e7e0d4]",
                          )}
                        >
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              job.status === "failed"
                                ? "bg-rose-500"
                                : job.status === "running"
                                  ? "bg-emerald-500"
                                  : "bg-amber-500",
                            )}
                            style={{
                              width: `${Math.max(3, Math.min(100, job.progressPercent || 0))}%`,
                            }}
                          />
                        </div>
                        <span className={cn("text-[11px] font-mono tabular-nums", mutedText)}>
                          {Math.round(job.progressPercent || 0)}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right: Spend + Contextual Working Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                    <span
                      className={cn(
                        "text-xs font-mono tabular-nums mr-1.5",
                        mutedText,
                      )}
                    >
                      {job.actualCostUsd > 0 ? formatUsd(job.actualCostUsd) : "—"}
                    </span>

                    {canPublish && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handlePublishJob(job)}
                        className="h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Rocket className="w-3 h-3" />
                        )}
                        <span>Publish</span>
                      </Button>
                    )}

                    {canRunBackground && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleRunSingleInBackground(job)}
                        title="Resume this individual S3 checkpoint headlessly on the server"
                        className={cn(
                          "h-7 px-2.5 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                          isDarkMode
                            ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                            : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                        )}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3 fill-current" />
                        )}
                        <span>Resume Headless</span>
                      </Button>
                    )}

                    {canRetryBatchItem && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleRetryBatchItem(job)}
                        className={cn(
                          "h-7 px-2.5 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                          isDarkMode
                            ? "bg-rose-950/35 border-rose-800/50 text-rose-300 hover:bg-rose-950/60"
                            : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                        )}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Retry</span>
                      </Button>
                    )}

                    {job.jobId && onOpenInSingleImporter && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onOpenInSingleImporter({
                            jobId: job.jobId,
                            novelId: job.novelId,
                            isReimport: job.mode === "reimport",
                            title: job.title,
                            author: job.author,
                          })
                        }
                        className={cn(
                          "h-7 px-2.5 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                          isDarkMode
                            ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                            : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                        )}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{job.status === "awaiting_review" ? "Review" : "Inspect"}</span>
                      </Button>
                    )}

                    {job.status === "completed" && job.novelId && onOpenBook && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenBook(job.novelId!)}
                        className={cn(
                          "h-7 px-2.5 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                          isDarkMode
                            ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                            : "bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]",
                        )}
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>Open Book</span>
                      </Button>
                    )}

                    {(job.logs.length > 0 || job.error || job.sourceUrl) && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(stableKey)}
                        title={isExpanded ? "Hide logs & details" : "Show logs & details"}
                        className={cn(
                          "h-7 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0",
                          isDarkMode
                            ? "text-[#b8afa2] hover:bg-[#26201a] hover:text-[#ece6dd]"
                            : "text-[#5a5248] hover:bg-[#f1ebe0] hover:text-[#241910]",
                        )}
                      >
                        <Terminal className="w-3 h-3" />
                        <span>Logs</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}

                    {canDeleteAndDisable &&
                      (confirmDeleteDisableKey === stableKey ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleDeleteAndDisableJob(job)}
                            className="h-7 px-2 text-[11px] font-semibold rounded-md bg-rose-700 hover:bg-rose-800 text-white whitespace-nowrap cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin mr-1" />
                            ) : null}
                            Confirm Delete &amp; Disable
                          </Button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDisableKey(null)}
                            className={cn("text-[11px] px-1.5 py-1 cursor-pointer", mutedText)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDiscardJobId(null);
                            setConfirmStopArchiveJobId(null);
                            setConfirmDeleteDisableKey(stableKey);
                          }}
                          title="Delete this failed/stopped job from history & batches, mark it unresumable, and do not re-queue it"
                          className={cn(
                            "h-7 px-2 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                            isDarkMode
                              ? "bg-rose-950/30 border-rose-800/50 text-rose-300 hover:bg-rose-950/60"
                              : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                          )}
                        >
                          <Ban className="w-3 h-3" />
                          <span>Delete &amp; Disable</span>
                        </Button>
                      ))}

                    {canStopAndArchive &&
                      (confirmStopArchiveJobId === job.jobId ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleStopAndArchiveJob(job)}
                            className="h-7 px-2 text-[11px] font-semibold rounded-md bg-rose-700 hover:bg-rose-800 text-white whitespace-nowrap cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin mr-1" />
                            ) : null}
                            Confirm Stop &amp; Archive
                          </Button>
                          <button
                            type="button"
                            onClick={() => setConfirmStopArchiveJobId(null)}
                            className={cn("text-[11px] px-1.5 py-1 cursor-pointer", mutedText)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDiscardJobId(null);
                            setConfirmStopArchiveJobId(job.jobId || null);
                          }}
                          title="Permanently stop this job, mark it unresumable, and automatically archive it"
                          className={cn(
                            "h-7 px-2 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap shrink-0 cursor-pointer",
                            isDarkMode
                              ? "bg-rose-950/30 border-rose-800/50 text-rose-300 hover:bg-rose-950/60"
                              : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100",
                          )}
                        >
                          <Ban className="w-3 h-3" />
                          <span>Stop &amp; Archive</span>
                        </Button>
                      ))}

                    {canDiscard &&
                      (confirmDiscardJobId === job.jobId ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleDiscardScratch(job)}
                            className="h-7 px-2 text-[11px] font-semibold rounded-md bg-rose-600 hover:bg-rose-700 text-white whitespace-nowrap cursor-pointer"
                          >
                            Confirm Discard
                          </Button>
                          <button
                            type="button"
                            onClick={() => setConfirmDiscardJobId(null)}
                            className={cn("text-[11px] px-1.5 py-1 cursor-pointer", mutedText)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDiscardJobId(job.jobId || null)}
                          title="Discard S3 scratch checkpoint"
                          className={cn(
                            "h-7 w-7 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer",
                            isDarkMode
                              ? "text-[#8e8476] hover:text-rose-400 hover:bg-[#26201a]"
                              : "text-[#7a7165] hover:text-rose-700 hover:bg-[#f1ebe0]",
                          )}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>

                {/* Expanded Details & Log Output */}
                {isExpanded && (
                  <div className={cn("mt-3 pt-3 border-t space-y-2 text-xs", borderTone)}>
                    <div className={cn("flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums", mutedText)}>
                      <span>Started: {formatAbsoluteTime(job.startedAt)}</span>
                      <span>Updated: {formatAbsoluteTime(job.updatedAt)}</span>
                      {job.finishedAt && (
                        <span>Finished: {formatAbsoluteTime(job.finishedAt)}</span>
                      )}
                      {job.batchId && (
                        <span className="font-mono">Batch: {job.batchId}</span>
                      )}
                      {job.novelId && (
                        <span className="font-mono">Novel ID: {job.novelId}</span>
                      )}
                      {job.sourceUrl && (
                        <a
                          href={job.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-amber-500 hover:underline"
                        >
                          <span>Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {job.error && (
                      <div
                        className={cn(
                          "rounded-lg px-3 py-2 text-xs font-mono max-h-40 overflow-y-auto custom-scrollbar whitespace-pre-wrap break-words [overflow-wrap:anywhere]",
                          isDarkMode
                            ? "bg-rose-950/30 text-rose-300"
                            : "bg-rose-50 text-rose-800",
                        )}
                      >
                        {job.error}
                      </div>
                    )}

                    {job.logs.length > 0 && (
                      <div
                        className={cn(
                          "rounded-lg p-3 max-h-48 overflow-y-auto font-mono text-[11px] leading-relaxed space-y-0.5 custom-scrollbar",
                          isDarkMode
                            ? "bg-[#12100e] text-[#c7beb0]"
                            : "bg-[#f6f2eb] text-[#3a342c]",
                        )}
                      >
                        {job.logs.map((line, i) => (
                          <div key={i} className="break-words">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
          {renderPaginationFooter({
            totalItems: filteredJobs.length,
            currentPage: safeJobsPage,
            totalPages: totalJobsPages,
            pageSize: jobsPageSize,
            pageSizeOptions: [15, 25, 50, 100],
            itemLabel: filteredJobs.length === 1 ? "job" : "jobs",
            onPageChange: setJobsPage,
            onPageSizeChange: setJobsPageSize,
          })}
        </div>
      )}
    </div>
  );
};

export default ImportJobsOverview;
