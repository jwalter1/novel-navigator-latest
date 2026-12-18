import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  ExternalLink,
  Globe,
  Layers,
  ListPlus,
  Loader2,
  LogIn,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { NovelMetadata } from '../types';
import { User } from '../firebase';
import {
  addImportQueueItem,
  addImportQueueItemsBatch,
  archiveImportQueueItem,
  canArchiveImportQueueItem,
  canDeleteImportQueueItem,
  canModifyImportQueueItem,
  compareImportQueueItems,
  deleteImportQueueItem,
  deleteImportQueueItems,
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  getImportQueueItems,
  getImportQueueSyncState,
  ImportQueueItem,
  ImportQueuePriority,
  sanitizeSafeHttpUrl,
  subscribeToImportQueue,
  syncImportQueueFromCloud,
  togglePinImportQueueItem,
  unarchiveImportQueueItem,
  updateImportQueueItem,
} from '../services/importQueueService';
import {
  getNextGreatestBooksCandidates,
  searchCuratedCatalogEntries,
} from '../services/importQueueSuggestions';
import {
  addBookToReimportQueue,
  archiveImportedBookAssociatedRecords,
  archiveLibraryBook,
  batchMoveInProcessBooksToReimport,
  batchPauseInProcessBooks,
  batchResumeInProcessBooks,
  batchReturnInProcessBooksToQueued,
  classifyClientImportErrorCategory,
  fetchArchivedBookIds,
  fetchHeadlessBatchHistory,
  fetchHeadlessImportStatus,
  fetchReimportQueueState,
  listBookImportJobs,
  removeBookFromReimportQueue,
  removeBooksFromReimportQueue,
  searchBooksForImportQueue,
  stopAndArchiveBookImportJob,
  unarchiveLibraryBook,
  type ClientImportJobSnapshot,
  type HeadlessBatchHistoryEntryDto,
  type HeadlessBatchItemStateDto,
  type HeadlessErrorCategory,
  type HeadlessWorkerStateDto,
  type HeadlessWorkerStatusResponseDto,
  type InProcessTargetDto,
  type QueueBookLookupResult,
  type ReimportQueueEntryDto,
} from '../services/importService';
import {
  WorkerInstanceBreakdownStrip,
  WorkerInstanceUtilizationBadge,
} from './WorkerInstanceUtilizationBadge';
import {
  ModalCloseButton,
  ModalMaximizeButton,
  useModalMaximize,
} from './ModalMaximizeButton';
import { getGreatestBooksScoreForBook } from '../data/greatestBooksScores';
import { getGreatestAuthorScore } from '../data/greatestAuthorsScores';
import { REIMPORT_CANDIDATE_SEEDS } from '../data/reimportQueueSeed';
import { ImportQueueAuthorBrowser } from './ImportQueueAuthorBrowser';
import { ImportQueueListBrowser } from './ImportQueueListBrowser';
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from '../data/novelShortOverviews';
import { lookupGreatestBooksListPremise } from '../data/greatestBooksListPremises';
import { AnchoredDropdownPortal, type AnchoredDropdownAlign } from './AnchoredDropdownPortal';
import { BookPremiseTooltip, resolveBookPremise } from './BookPremiseTooltip';
import type { BookImportDraft } from './BookImporterTab';
import type { ImportedCatalogRecord } from '../lib/dynamicCatalog';
import {
  canonicalizeBookTitle,
  deduplicateBookCandidates,
  extractAuthorSurname,
} from '../lib/bookSearchDedupe';
import {
  ensureAuxiliaryCatalogLoaded,
  ensureCoreCatalogLoaded,
  subscribeCatalogHydration,
} from '../lib/catalogDataLoader';
import { listImportedNovels } from '../services/novelService';

import {
  buildBatchQueueItemFromImportQueue,
  buildBatchQueueItemFromReimport,
  type BatchImportMode,
  type BatchQueueItem,
} from '../lib/batchImportUtils';

const LazyBookImporterTab = React.lazy(() =>
  import('./BookImporterTab').then((m) => ({ default: m.BookImporterTab })),
);

const LazyBatchImportRunner = React.lazy(() =>
  import('./BatchImportRunner').then((m) => ({ default: m.BatchImportRunner })),
);

const LazyImportJobsOverview = React.lazy(() =>
  import('./ImportJobsOverview').then((m) => ({ default: m.ImportJobsOverview })),
);

import {
  formatShortBatchId,
  formatShortDateTime,
  type BookBatchAssociation,
  type BookPickerCandidate,
  type FailedHistoryRef,
  type ImportQueueTab,
  type InProcessBucket,
  type InProcessSubTab,
  type QueueEntryMatch,
  type ReimportSeverityFilter,
} from './import-queue/importQueueTypes';
import { QueueAddBookDrawer } from './import-queue/QueueAddBookDrawer';
import { QueueReimportTab } from './import-queue/QueueReimportTab';
import { QueueStatusListSection } from './import-queue/QueueStatusListSection';

interface ImportQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onLogin: () => void;
  isDarkMode?: boolean;
  novels: NovelMetadata[];
  allCatalogNovels?: NovelMetadata[];
  archivedNovelIds?: string[];
  onSelectNovel: (novelId: string) => void;
  onBookImported?: (record: ImportedCatalogRecord) => Promise<void> | void;
  onRefreshLibrary?: () => Promise<void> | void;
  onBookDeleted?: (novelId: string) => Promise<void> | void;
  onBookArchiveChanged?: (novelId: string, archived: boolean) => Promise<void> | void;
  anchorEl?: HTMLElement | null;
  anchorAlign?: AnchoredDropdownAlign;
}

// Shared queue types and formatting helpers live in ./import-queue/importQueueTypes.ts

export const ImportQueueModal: React.FC<ImportQueueModalProps> = ({
  isOpen,
  onClose,
  user,
  onLogin,
  isDarkMode = true,
  novels,
  allCatalogNovels,
  archivedNovelIds,
  onSelectNovel,
  onBookImported,
  onRefreshLibrary,
  onBookDeleted,
  onBookArchiveChanged,
  anchorEl = null,
  anchorAlign = 'right',
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const prefersReducedMotion = useReducedMotion();
  const isAdmin = user?.email === 'jwalter1@gmail.com';
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isJobsOverviewOpen, setIsJobsOverviewOpen] = useState(false);
  const [importerDraft, setImporterDraft] = useState<BookImportDraft | null>(null);
  const [focusedImporterBook, setFocusedImporterBook] = useState<{
    title?: string;
    author?: string;
    isReimport?: boolean;
  } | null>(null);
  const [batchRunnerConfig, setBatchRunnerConfig] = useState<{
    mode: BatchImportMode;
    items: BatchQueueItem[];
    attachToServerBatch?: boolean;
  } | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [headlessServerBatch, setHeadlessServerBatch] = useState<HeadlessWorkerStateDto | null>(
    null,
  );
  const [headlessWorkerStatus, setHeadlessWorkerStatus] =
    useState<HeadlessWorkerStatusResponseDto | null>(null);
  const [showInstanceBreakdown, setShowInstanceBreakdown] = useState(false);
  const [headlessBatchHistory, setHeadlessBatchHistory] = useState<HeadlessBatchHistoryEntryDto[]>(
    [],
  );
  const [headlessActiveSingleJobIds, setHeadlessActiveSingleJobIds] = useState<string[]>([]);
  const [activeScratchJobs, setActiveScratchJobs] = useState<ClientImportJobSnapshot[]>([]);
  const [inProcessSubTab, setInProcessSubTab] = useState<InProcessSubTab>('all');
  const [selectedImportIds, setSelectedImportIds] = useState<Set<string>>(() => new Set());
  const [selectedInProcessIds, setSelectedInProcessIds] = useState<Set<string>>(() => new Set());
  const [selectedReimportIds, setSelectedReimportIds] = useState<Set<string>>(() => new Set());
  const [selectedImportedIds, setSelectedImportedIds] = useState<Set<string>>(() => new Set());
  const [expandedBatchBookIds, setExpandedBatchBookIds] = useState<Set<string>>(() => new Set());
  const [busyInProcessBatchAction, setBusyInProcessBatchAction] = useState<
    null | 'pause' | 'resume' | 'reimport' | 'queued' | 'delete_disable'
  >(null);
  const [confirmDeleteDisableJobId, setConfirmDeleteDisableJobId] = useState<string | null>(null);
  const [busyDeleteDisableJobId, setBusyDeleteDisableJobId] = useState<string | null>(null);
  const [confirmBatchDeleteDisableInProcess, setConfirmBatchDeleteDisableInProcess] =
    useState(false);
  const [items, setItems] = useState<ImportQueueItem[]>(() => getImportQueueItems());
  const [syncState, setSyncState] = useState(() => getImportQueueSyncState());
  const [activeTab, setActiveTab] = useState<ImportQueueTab>('queued');
  const [reimportItems, setReimportItems] = useState<ReimportQueueEntryDto[]>(() =>
    REIMPORT_CANDIDATE_SEEDS.map((s) => ({
      novelId: s.novelId,
      severity: s.severity,
      category: s.category,
      reason: s.reason,
      recommendedBookMode: s.recommendedBookMode,
      isCustom: false,
      reimportedAt: null,
    })),
  );
  const [completedReimportIds, setCompletedReimportIds] = useState<Record<string, string>>({});
  const [reimportSeverityFilter, setReimportSeverityFilter] = useState<ReimportSeverityFilter>('all');
  const [isReimportAddOpen, setIsReimportAddOpen] = useState(false);
  const [reimportAddQuery, setReimportAddQuery] = useState('');
  const [busyReimportId, setBusyReimportId] = useState<string | null>(null);
  const [confirmDismissReimportId, setConfirmDismissReimportId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [addSearchQuery, setAddSearchQuery] = useState('');
  const [remoteBookResults, setRemoteBookResults] = useState<QueueBookLookupResult[]>([]);
  const [isSearchingRemoteBooks, setIsSearchingRemoteBooks] = useState(false);
  const [addingCandidateKey, setAddingCandidateKey] = useState<string | null>(null);
  const [isAddingGreatestBatch, setIsAddingGreatestBatch] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [busyArchiveAssociatedId, setBusyArchiveAssociatedId] = useState<string | null>(null);
  const [isArchivingAllAssociatedRecords, setIsArchivingAllAssociatedRecords] = useState(false);
  const [isRefreshingImported, setIsRefreshingImported] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isBatchDeletingQueued, setIsBatchDeletingQueued] = useState(false);
  const [confirmBatchDeleteQueued, setConfirmBatchDeleteQueued] = useState(false);
  const [isBatchRemovingReimport, setIsBatchRemovingReimport] = useState(false);
  const [confirmBatchRemoveReimport, setConfirmBatchRemoveReimport] = useState(false);
  const [localArchivedIds, setLocalArchivedIds] = useState<string[] | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const addSearchInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSelectedImportIdRef = useRef<string | null>(null);
  const lastSelectedInProcessIdRef = useRef<string | null>(null);
  const lastSelectedReimportIdRef = useRef<string | null>(null);
  const lastSelectedImportedIdRef = useRef<string | null>(null);
  const lastInProcessSignatureRef = useRef<string>('');

  const refreshReimportQueue = (force = false) => {
    void fetchReimportQueueState(force)
      .then(({ items: list, completedIds }) => {
        if (list.length > 0 || force) {
          setReimportItems(list);
        }
        setCompletedReimportIds(completedIds);
      })
      .catch(() => {});
  };

  const [catalogHydrationTick, setCatalogHydrationTick] = useState(0);

  useEffect(() => {
    const refresh = () => {
      setItems(getImportQueueItems());
      setSyncState(getImportQueueSyncState());
    };
    refresh();
    const unsub = subscribeToImportQueue(refresh);
    const unsubCatalog = subscribeCatalogHydration(() => {
      setCatalogHydrationTick((n) => n + 1);
      if (REIMPORT_CANDIDATE_SEEDS.length > 0) {
        setReimportItems((prev) =>
          prev.length > 0
            ? prev
            : REIMPORT_CANDIDATE_SEEDS.map((s) => ({
                novelId: s.novelId,
                severity: s.severity,
                category: s.category,
                reason: s.reason,
                recommendedBookMode: s.recommendedBookMode,
                isCustom: false,
                reimportedAt: null,
              })),
        );
      }
    });
    if (isOpen) {
      void ensureAuxiliaryCatalogLoaded().catch(() => {});
      void syncImportQueueFromCloud({ force: true });
      refreshReimportQueue(false);
      void fetchArchivedBookIds(true)
        .then((ids) => {
          setLocalArchivedIds(ids);
        })
        .catch(() => {});
    }
    return () => {
      unsub();
      unsubCatalog();
    };
  }, [isOpen, isAdmin]);

  const refreshLiveWorkerData = async (forceHistory = false) => {
    const [statusRes, jobsRes, historyRes] = await Promise.all([
      fetchHeadlessImportStatus().catch(() => null),
      listBookImportJobs().catch(() => null),
      fetchHeadlessBatchHistory(forceHistory).catch(() => null),
    ]);
    if (statusRes) {
      setHeadlessServerBatch(statusRes.state);
      setHeadlessWorkerStatus(statusRes);
      setHeadlessActiveSingleJobIds(statusRes.activeSingleJobIds || []);
    }
    if (Array.isArray(jobsRes)) {
      setActiveScratchJobs(jobsRes.filter((j) => j.status !== 'completed'));
    }
    if (Array.isArray(historyRes)) {
      setHeadlessBatchHistory(historyRes);
    }
    return { statusRes, jobsRes, historyRes };
  };

  const handleRefreshImportedQueue = async () => {
    if (isRefreshingImported) return;
    setIsRefreshingImported(true);
    setFeedbackError(null);
    try {
      const refreshCatalogTask = onRefreshLibrary
        ? Promise.resolve(onRefreshLibrary())
        : Promise.all([
            ensureCoreCatalogLoaded({ forceRefresh: true }).catch(() => {}),
            listImportedNovels({ forceRefresh: true }).catch(() => {}),
          ]);
      const tasks: Promise<unknown>[] = [
        refreshCatalogTask,
        syncImportQueueFromCloud({ force: true }),
        fetchReimportQueueState(true)
          .then(({ items: list, completedIds }) => {
            setReimportItems(list);
            setCompletedReimportIds(completedIds);
          })
          .catch(() => {}),
        fetchArchivedBookIds(true)
          .then((ids) => {
            setLocalArchivedIds(ids);
          })
          .catch(() => {}),
      ];
      if (isAdmin) {
        tasks.push(refreshLiveWorkerData(true));
      }
      await Promise.all(tasks);
      showTransientNotice('Refreshed imported books, metadata, and page counts.', 4000);
    } catch (err: any) {
      setFeedbackError(err?.message || 'Failed to refresh imported queue.');
    } finally {
      setIsRefreshingImported(false);
    }
  };

  // Poll server headless worker, batch history & active scratch jobs while Import Queue is open for admins,
  // and immediately resync Neon queue items whenever an in-process book changes status.
  useEffect(() => {
    if (!isOpen || !isAdmin || batchRunnerConfig || isJobsOverviewOpen || isImporterOpen) return;
    let active = true;
    const poll = () => {
      void Promise.all([
        fetchHeadlessImportStatus().catch(() => null),
        listBookImportJobs().catch(() => null),
        fetchHeadlessBatchHistory(false).catch(() => null),
      ]).then(([statusRes, jobsRes, historyRes]) => {
        if (!active) return;
        if (statusRes) {
          setHeadlessServerBatch(statusRes.state);
          setHeadlessWorkerStatus(statusRes);
          setHeadlessActiveSingleJobIds(statusRes.activeSingleJobIds || []);
        }
        const nonCompletedJobs = Array.isArray(jobsRes)
          ? jobsRes.filter((j) => j.status !== 'completed')
          : null;
        if (nonCompletedJobs) {
          setActiveScratchJobs(nonCompletedJobs);
        }
        if (Array.isArray(historyRes)) {
          setHeadlessBatchHistory(historyRes);
        }
        const batchSig = statusRes?.state
          ? `${statusRes.state.batchId || ''}:${statusRes.state.status}:${statusRes.state.items
              .map((it) => `${it.item.id}=${it.status}:${it.supersededByBatchId || ''}`)
              .join(',')}`
          : '';
        const jobsSig = nonCompletedJobs
          ? nonCompletedJobs.map((j) => `${j.jobId}=${j.status}`).join(',')
          : '';
        const nextSig = `${batchSig}|${jobsSig}`;
        if (
          lastInProcessSignatureRef.current &&
          lastInProcessSignatureRef.current !== nextSig
        ) {
          void syncImportQueueFromCloud({ force: true });
          refreshReimportQueue(true);
        }
        lastInProcessSignatureRef.current = nextSig;
      });
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOpen, isAdmin, batchRunnerConfig, isJobsOverviewOpen, isImporterOpen]);

  useEffect(() => {
    if (!isOpen) {
      setIsImporterOpen(false);
      setIsJobsOverviewOpen(false);
      setImporterDraft(null);
      setFocusedImporterBook(null);
      setBatchRunnerConfig(null);
      setIsBatchRunning(false);
      setSelectedImportIds(new Set());
      setSelectedInProcessIds(new Set());
      setSelectedReimportIds(new Set());
      setExpandedBatchBookIds(new Set());
      setIsAddFormOpen(false);
      setIsReimportAddOpen(false);
      setReimportAddQuery('');
      setAddSearchQuery('');
      setRemoteBookResults([]);
      setConfirmDeleteId(null);
      setConfirmDismissReimportId(null);
      setLocalArchivedIds(null);
      setFeedbackError(null);
      setFeedbackNotice(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isAddFormOpen) {
          setIsAddFormOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isAddFormOpen, onClose]);

  useEffect(() => {
    if (isOpen && isAddFormOpen) {
      const id = window.setTimeout(() => {
        addSearchInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(id);
    }
    if (!isAddFormOpen) {
      setAddSearchQuery('');
      setRemoteBookResults([]);
      setIsSearchingRemoteBooks(false);
    }
  }, [isOpen, isAddFormOpen]);

  // Debounced live Open Library search when user types in the Add Book picker
  useEffect(() => {
    if (!isOpen || !isAddFormOpen) return;
    const q = addSearchQuery.trim();
    if (q.length < 2) {
      setRemoteBookResults([]);
      setIsSearchingRemoteBooks(false);
      return;
    }

    const controller = new AbortController();
    setIsSearchingRemoteBooks(true);
    const timer = window.setTimeout(() => {
      void searchBooksForImportQueue(q, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setRemoteBookResults(results);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setRemoteBookResults([]);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearchingRemoteBooks(false);
          }
        });
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, isAddFormOpen, addSearchQuery]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const catalogNovels = useMemo(
    () => allCatalogNovels ?? novels,
    [allCatalogNovels, novels],
  );

  const archivedNovelIdSet = useMemo(
    () => new Set(localArchivedIds ?? archivedNovelIds ?? []),
    [localArchivedIds, archivedNovelIds],
  );

  const novelsById = useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const n of catalogNovels) map.set(n.id, n);
    return map;
  }, [catalogNovels]);

  const completedReimportByNovelId = useMemo(() => {
    const map = new Map<string, string>();
    for (const [novelId, ts] of Object.entries(completedReimportIds)) {
      if (ts) map.set(novelId, ts);
    }
    for (const entry of reimportItems) {
      if (entry.reimportedAt) {
        map.set(entry.novelId, entry.reimportedAt);
      }
    }
    return map;
  }, [completedReimportIds, reimportItems]);

  const batchAssociationsLookup = useMemo(() => {
    const makeKey = (title: string, author: string) =>
      `${canonicalizeBookTitle(title, author).key}|${extractAuthorSurname(author)}`;
    const byQueueId = new Map<string, BookBatchAssociation[]>();
    const byJobId = new Map<string, BookBatchAssociation[]>();
    const byNovelId = new Map<string, BookBatchAssociation[]>();
    const byBookKey = new Map<string, BookBatchAssociation[]>();

    const pushTo = (
      map: Map<string, BookBatchAssociation[]>,
      key: string | undefined,
      assoc: BookBatchAssociation,
    ) => {
      if (!key) return;
      const list = map.get(key);
      if (!list) {
        map.set(key, [assoc]);
      } else if (!list.some((x) => x.batchId === assoc.batchId)) {
        list.push(assoc);
      }
    };

    const register = (
      assoc: BookBatchAssociation,
      ids: { queueItemId?: string; jobId?: string; novelId?: string; title: string; author: string },
    ) => {
      pushTo(byQueueId, ids.queueItemId, assoc);
      pushTo(byJobId, ids.jobId, assoc);
      pushTo(byNovelId, ids.novelId, assoc);
      pushTo(byBookKey, makeKey(ids.title, ids.author), assoc);
    };

    const currentBatchId = headlessServerBatch?.batchId || null;
    if (headlessServerBatch && currentBatchId) {
      for (const entry of headlessServerBatch.items || []) {
        const assoc: BookBatchAssociation = {
          batchId: currentBatchId,
          mode: entry.item.mode || headlessServerBatch.mode,
          batchStatus: headlessServerBatch.status,
          itemId: entry.item.id,
          jobId: entry.jobId,
          itemStatus: entry.status,
          statusMessage: entry.statusMessage,
          progressPercent: entry.progressPercent,
          actualCostUsd: entry.actualCostUsd,
          completedChapters: entry.completedChapters,
          totalChapters: entry.totalChapters,
          error: entry.error,
          errorCategory: entry.errorCategory,
          retriedWithWebSearch: entry.retriedWithWebSearch,
          supersededByBatchId: entry.supersededByBatchId,
          detachedReason: entry.detachedReason,
          startedAt: headlessServerBatch.startedAt || entry.updatedAt || Date.now(),
          updatedAt: entry.updatedAt || headlessServerBatch.updatedAt || Date.now(),
          isCurrentBatch: true,
        };
        register(assoc, {
          queueItemId: entry.queueItemId || entry.item.queueItemId,
          jobId: entry.jobId,
          novelId: entry.publishedNovelId || entry.item.novelId,
          title: entry.item.title,
          author: entry.item.author,
        });
      }
    }

    for (const batch of headlessBatchHistory) {
      const isCurrent = Boolean(currentBatchId && batch.batchId === currentBatchId);
      for (const it of batch.items || []) {
        const assoc: BookBatchAssociation = {
          batchId: batch.batchId,
          mode: it.mode || batch.mode,
          batchStatus: batch.status,
          itemId: it.itemId,
          jobId: it.jobId,
          itemStatus: it.status,
          statusMessage: it.statusMessage,
          progressPercent: it.progressPercent,
          actualCostUsd: it.actualCostUsd,
          completedChapters: it.completedChapters,
          totalChapters: it.totalChapters,
          error: it.error,
          errorCategory: it.errorCategory,
          retriedWithWebSearch: it.retriedWithWebSearch,
          supersededByBatchId: it.supersededByBatchId,
          detachedReason: it.detachedReason,
          startedAt: batch.startedAt || it.updatedAt || Date.now(),
          updatedAt: it.updatedAt || batch.updatedAt || Date.now(),
          isCurrentBatch: isCurrent,
        };
        register(assoc, {
          queueItemId: it.queueItemId,
          jobId: it.jobId,
          novelId: it.publishedNovelId || it.novelId,
          title: it.title,
          author: it.author,
        });
      }
    }

    const resolve = (params: {
      queueItemId?: string;
      jobId?: string;
      novelId?: string;
      title: string;
      author: string;
    }): BookBatchAssociation[] => {
      const merged = new Map<string, BookBatchAssociation>();
      const addList = (list?: BookBatchAssociation[]) => {
        if (!list) return;
        for (const a of list) {
          const prev = merged.get(a.batchId);
          if (!prev || (a.isCurrentBatch && !prev.isCurrentBatch) || a.updatedAt > prev.updatedAt) {
            merged.set(a.batchId, a);
          }
        }
      };
      if (params.queueItemId) addList(byQueueId.get(params.queueItemId));
      if (params.jobId) addList(byJobId.get(params.jobId));
      if (params.novelId) addList(byNovelId.get(params.novelId));
      addList(byBookKey.get(makeKey(params.title, params.author)));
      return Array.from(merged.values()).sort((a, b) => {
        if (a.isCurrentBatch !== b.isCurrentBatch) return a.isCurrentBatch ? -1 : 1;
        return (b.updatedAt || b.startedAt) - (a.updatedAt || a.startedAt);
      });
    };

    return { resolve };
  }, [headlessServerBatch, headlessBatchHistory]);

  const itemsWithMatch = useMemo(() => {
    const representedNovelIds = new Set<string>();
    const makeBookMatchKey = (title: string, author: string) =>
      `${canonicalizeBookTitle(title, author).key}|${extractAuthorSurname(author)}`;

    const pendingReimportBookKeys = new Set<string>();
    const pendingReimportQueueIds = new Set<string>();
    for (const r of reimportItems) {
      if (r.reimportedAt) continue;
      if (r.queueItemId) pendingReimportQueueIds.add(r.queueItemId);
      if (r.title) {
        pendingReimportBookKeys.add(makeBookMatchKey(r.title, r.author || ''));
      }
    }

    const activeBatchEntries: HeadlessBatchItemStateDto[] = (
      headlessServerBatch?.items || []
    ).filter(
      (entry) =>
        !entry.supersededByBatchId &&
        !entry.detachedReason &&
        (entry.status === 'pending' ||
          entry.status === 'resolving' ||
          entry.status === 'running' ||
          entry.status === 'awaiting_review' ||
          entry.status === 'paused' ||
          entry.status === 'failed'),
    );

    const nonReimportBatchByQueueId = new Map<string, HeadlessBatchItemStateDto>();
    const nonReimportBatchByKey = new Map<string, HeadlessBatchItemStateDto>();
    const batchByJobId = new Map<string, HeadlessBatchItemStateDto>();
    for (const entry of activeBatchEntries) {
      if (entry.jobId) batchByJobId.set(entry.jobId, entry);
      const entryIsReimport =
        entry.item.mode === 'reimport' || headlessServerBatch?.mode === 'reimport';
      if (!entryIsReimport) {
        const qId = entry.queueItemId || entry.item.queueItemId;
        if (qId) {
          nonReimportBatchByQueueId.set(qId, entry);
        }
        nonReimportBatchByKey.set(
          makeBookMatchKey(entry.item.title, entry.item.author),
          entry,
        );
      }
    }

    // Recent non-superseded failed items from batch history (so failed / source-not-found items
    // remain visible in In Process even after a batch ends or another batch starts)
    const failedHistoryByQueueId = new Map<string, FailedHistoryRef>();
    const failedHistoryByKey = new Map<string, FailedHistoryRef>();
    const failedHistoryList: FailedHistoryRef[] = [];
    const currentBatchId = headlessServerBatch?.batchId || null;
    for (const batch of headlessBatchHistory) {
      if (currentBatchId && batch.batchId === currentBatchId) continue;
      for (const it of batch.items || []) {
        if (it.status !== 'failed') continue;
        if (it.supersededByBatchId || it.detachedReason) continue;
        const key = makeBookMatchKey(it.title, it.author);
        if (it.queueItemId && pendingReimportQueueIds.has(it.queueItemId)) continue;
        if (pendingReimportBookKeys.has(key)) continue;
        const ref: FailedHistoryRef = { batchId: batch.batchId, item: it };
        if (it.queueItemId && !failedHistoryByQueueId.has(it.queueItemId)) {
          failedHistoryByQueueId.set(it.queueItemId, ref);
        }
        if (!failedHistoryByKey.has(key)) {
          failedHistoryByKey.set(key, ref);
          failedHistoryList.push(ref);
        }
      }
    }

    const nonCompletedScratch = activeScratchJobs.filter((j) => j.status !== 'completed');
    const nonReimportScratchByQueueId = new Map<string, ClientImportJobSnapshot>();
    const nonReimportScratchByKey = new Map<string, ClientImportJobSnapshot>();
    const scratchByJobId = new Map<string, ClientImportJobSnapshot>();
    for (const job of nonCompletedScratch) {
      scratchByJobId.set(job.jobId, job);
      if (!job.isReimport) {
        if (job.queueItemId) {
          nonReimportScratchByQueueId.set(job.queueItemId, job);
        }
        nonReimportScratchByKey.set(makeBookMatchKey(job.title, job.author), job);
      }
    }

    const computeInProcessMeta = (params: {
      isInProgress: boolean;
      activeScratchJob: ClientImportJobSnapshot | null;
      activeBatchEntry: HeadlessBatchItemStateDto | null;
      failedHistoryRef: FailedHistoryRef | null;
    }): {
      inProcessBucket: InProcessBucket | null;
      errorCategory: HeadlessErrorCategory | null;
      retriedWithWebSearch: boolean;
    } => {
      if (!params.isInProgress) {
        return { inProcessBucket: null, errorCategory: null, retriedWithWebSearch: false };
      }
      const job = params.activeScratchJob;
      const batchEntry = params.activeBatchEntry;
      const histItem = params.failedHistoryRef?.item || null;
      const jobId = job?.jobId || batchEntry?.jobId || histItem?.jobId || null;
      const jobStatus = job?.status;
      const batchStatus = batchEntry?.status;
      const retriedWithWebSearch = Boolean(
        batchEntry?.retriedWithWebSearch || histItem?.retriedWithWebSearch,
      );

      const batchIsRunning =
        headlessServerBatch?.status === 'running' || headlessServerBatch?.status === 'pausing';

      const isRunning = Boolean(
        jobStatus === 'running' ||
          batchStatus === 'running' ||
          batchStatus === 'resolving' ||
          (batchStatus === 'pending' && batchIsRunning) ||
          (jobId && headlessActiveSingleJobIds.includes(jobId)),
      );
      if (isRunning) {
        return { inProcessBucket: 'running', errorCategory: null, retriedWithWebSearch };
      }

      const isFailed = Boolean(
        jobStatus === 'failed' ||
          batchStatus === 'failed' ||
          (!job && !batchEntry && histItem?.status === 'failed'),
      );
      if (isFailed) {
        const liveError = job?.error || batchEntry?.error || histItem?.error || null;
        const liveStage = job?.stage || batchEntry?.stage || null;
        const explicitCategory = batchEntry?.errorCategory || histItem?.errorCategory || null;
        const category: HeadlessErrorCategory =
          explicitCategory || classifyClientImportErrorCategory(liveError, liveStage);
        return {
          inProcessBucket: category === 'source_not_found' ? 'source_not_found' : 'in_process_error',
          errorCategory: category,
          retriedWithWebSearch,
        };
      }

      return { inProcessBucket: 'paused', errorCategory: null, retriedWithWebSearch };
    };

    const representedJobIds = new Set<string>();
    const representedBatchItemIds = new Set<string>();
    const representedBookKeys = new Set<string>();
    const resolvedQueueIds = new Set<string>();
    const resolvedNovelIds = new Set<string>();
    const resolvedBookKeys = new Set<string>();

    const mapped: QueueEntryMatch[] = items.map((item) => {
      const isAnthologyOnlyLink = item.importedNovelId === 'hugo-and-nebula-masters';
      const rawImportedNovelId = !isAnthologyOnlyLink ? item.importedNovelId : undefined;
      const matchedNovel =
        (rawImportedNovelId
          ? novelsById.get(rawImportedNovelId) || null
          : null) ||
        findMatchingLibraryNovel(item.title, item.author, catalogNovels, {
          wikidataId: item.wikidataId,
          openLibraryWorkId: item.openLibraryWorkId,
        });
      if (matchedNovel) {
        representedNovelIds.add(matchedNovel.id);
      }
      const isLibraryArchived = Boolean(
        matchedNovel && archivedNovelIdSet.has(matchedNovel.id),
      );
      const isArchived = item.status === 'archived' || isLibraryArchived;
      const isImported =
        !isArchived &&
        ((item.status === 'imported' && !isAnthologyOnlyLink) || Boolean(matchedNovel));
      const isMovedToReimport = !isArchived && !isImported && item.status === 'reimport';
      const reimportedAt = matchedNovel
        ? completedReimportByNovelId.get(matchedNovel.id) ?? null
        : null;

      const key = makeBookMatchKey(item.title, item.author);
      if (isImported || isArchived) {
        resolvedQueueIds.add(item.id);
        resolvedBookKeys.add(key);
        if (matchedNovel) {
          resolvedNovelIds.add(matchedNovel.id);
          resolvedBookKeys.add(makeBookMatchKey(matchedNovel.title, matchedNovel.author));
        }
        if (rawImportedNovelId) {
          resolvedNovelIds.add(rawImportedNovelId);
        }
      }
      let activeBatchEntry: HeadlessBatchItemStateDto | null = null;
      let activeScratchJob: ClientImportJobSnapshot | null = null;
      let failedHistoryRef: FailedHistoryRef | null = null;
      if (!isArchived && !isImported && !isMovedToReimport) {
        activeBatchEntry =
          nonReimportBatchByQueueId.get(item.id) ||
          nonReimportBatchByKey.get(key) ||
          null;
        activeScratchJob =
          (activeBatchEntry?.jobId ? scratchByJobId.get(activeBatchEntry.jobId) : null) ||
          nonReimportScratchByQueueId.get(item.id) ||
          nonReimportScratchByKey.get(key) ||
          null;
        if (!activeBatchEntry && activeScratchJob?.jobId) {
          activeBatchEntry = batchByJobId.get(activeScratchJob.jobId) || null;
        }
        if (!activeBatchEntry && !activeScratchJob) {
          failedHistoryRef =
            failedHistoryByQueueId.get(item.id) || failedHistoryByKey.get(key) || null;
        }
        if (activeScratchJob) representedJobIds.add(activeScratchJob.jobId);
        if (activeBatchEntry) representedBatchItemIds.add(activeBatchEntry.item.id);
        if (activeBatchEntry || activeScratchJob || failedHistoryRef) {
          representedBookKeys.add(key);
        }
      }

      const isInProgress =
        !isArchived &&
        !isImported &&
        !isMovedToReimport &&
        (item.status === 'in_progress' ||
          Boolean(activeBatchEntry) ||
          Boolean(activeScratchJob) ||
          Boolean(failedHistoryRef));

      const { inProcessBucket, errorCategory, retriedWithWebSearch } = computeInProcessMeta({
        isInProgress,
        activeScratchJob,
        activeBatchEntry,
        failedHistoryRef,
      });

      const associatedBatches = batchAssociationsLookup.resolve({
        queueItemId: item.id,
        jobId: activeScratchJob?.jobId || activeBatchEntry?.jobId,
        novelId: matchedNovel?.id || item.importedNovelId,
        title: item.title,
        author: item.author,
      });

      return {
        item,
        matchedNovel,
        isImported,
        isArchived,
        isMovedToReimport,
        isInProgress,
        isSyntheticInProgress: false,
        isReimportJob: false,
        reimportedAt,
        activeScratchJob,
        activeBatchEntry,
        failedHistoryRef,
        inProcessBucket,
        errorCategory,
        retriedWithWebSearch,
        associatedBatches,
      };
    });

    const isAlreadyImportedOrArchivedNonReimport = (params: {
      queueItemId?: string;
      novelId?: string;
      title: string;
      author: string;
    }): boolean => {
      if (params.queueItemId && resolvedQueueIds.has(params.queueItemId)) return true;
      if (params.novelId && resolvedNovelIds.has(params.novelId)) return true;
      const key = makeBookMatchKey(params.title, params.author);
      if (resolvedBookKeys.has(key)) return true;
      return Boolean(findMatchingLibraryNovel(params.title, params.author, catalogNovels));
    };

    // Include standalone in-process S3 scratch jobs (direct "Import Book" jobs or active Reimports)
    // that aren't already matched to a non-imported queue item.
    for (const job of nonCompletedScratch) {
      if (representedJobIds.has(job.jobId)) continue;
      const matchedBatch = batchByJobId.get(job.jobId) || null;
      const matchedNovel = job.novelId ? novelsById.get(job.novelId) || null : null;
      const title = job.title || matchedNovel?.title || job.novelId;
      const author = job.author || matchedNovel?.author || 'Unknown Author';
      const isLiveOrDirectDraft =
        job.status === 'running' ||
        job.status === 'awaiting_review' ||
        headlessActiveSingleJobIds.includes(job.jobId) ||
        (!job.queueItemId && !matchedBatch) ||
        (Boolean(job.novelId) && !matchedNovel && !resolvedNovelIds.has(job.novelId));
      if (
        !job.isReimport &&
        !isLiveOrDirectDraft &&
        isAlreadyImportedOrArchivedNonReimport({
          queueItemId: job.queueItemId || matchedBatch?.queueItemId || matchedBatch?.item.queueItemId,
          novelId: job.novelId,
          title,
          author,
        })
      ) {
        if (matchedBatch) representedBatchItemIds.add(matchedBatch.item.id);
        representedJobIds.add(job.jobId);
        continue;
      }
      if (matchedBatch) representedBatchItemIds.add(matchedBatch.item.id);
      representedJobIds.add(job.jobId);
      representedBookKeys.add(makeBookMatchKey(title, author));
      const syntheticItem: ImportQueueItem = {
        id: `inproc_job_${job.jobId}`,
        title,
        author,
        year: job.reviewDraft?.year || matchedNovel?.year,
        priority: 'normal',
        status: 'in_progress',
        createdByUid: 'system',
        createdAt: job.startedAt || Date.now(),
        updatedAt: job.updatedAt || job.startedAt || Date.now(),
        localOnly: false,
      };
      const { inProcessBucket, errorCategory, retriedWithWebSearch } = computeInProcessMeta({
        isInProgress: true,
        activeScratchJob: job,
        activeBatchEntry: matchedBatch,
        failedHistoryRef: null,
      });
      const associatedBatches = batchAssociationsLookup.resolve({
        queueItemId: job.queueItemId,
        jobId: job.jobId,
        novelId: job.novelId,
        title,
        author,
      });
      mapped.push({
        item: syntheticItem,
        matchedNovel: null,
        isImported: false,
        isArchived: false,
        isMovedToReimport: false,
        isInProgress: true,
        isSyntheticInProgress: true,
        isReimportJob: Boolean(job.isReimport),
        reimportedAt: null,
        activeScratchJob: job,
        activeBatchEntry: matchedBatch,
        failedHistoryRef: null,
        inProcessBucket,
        errorCategory,
        retriedWithWebSearch,
        associatedBatches,
      });
    }

    // Include active/paused/failed headless batch items (including source-not-found without jobId)
    for (const batchEntry of activeBatchEntries) {
      if (representedBatchItemIds.has(batchEntry.item.id)) continue;
      if (batchEntry.jobId && representedJobIds.has(batchEntry.jobId)) continue;
      const isReimportJob =
        batchEntry.item.mode === 'reimport' || headlessServerBatch?.mode === 'reimport';
      if (
        !isReimportJob &&
        isAlreadyImportedOrArchivedNonReimport({
          queueItemId: batchEntry.queueItemId || batchEntry.item.queueItemId,
          novelId: batchEntry.publishedNovelId || batchEntry.item.novelId,
          title: batchEntry.item.title,
          author: batchEntry.item.author,
        })
      ) {
        representedBatchItemIds.add(batchEntry.item.id);
        continue;
      }
      representedBatchItemIds.add(batchEntry.item.id);
      representedBookKeys.add(makeBookMatchKey(batchEntry.item.title, batchEntry.item.author));
      const syntheticItem: ImportQueueItem = {
        id: `inproc_batch_${batchEntry.item.id}`,
        title: batchEntry.item.title,
        author: batchEntry.item.author,
        year: batchEntry.item.year,
        sourceUrl: batchEntry.item.sourceUrl,
        priority: 'normal',
        status: 'in_progress',
        createdByUid: 'system',
        createdAt: batchEntry.updatedAt || Date.now(),
        updatedAt: batchEntry.updatedAt || Date.now(),
        localOnly: false,
      };
      const { inProcessBucket, errorCategory, retriedWithWebSearch } = computeInProcessMeta({
        isInProgress: true,
        activeScratchJob: null,
        activeBatchEntry: batchEntry,
        failedHistoryRef: null,
      });
      const associatedBatches = batchAssociationsLookup.resolve({
        queueItemId: batchEntry.queueItemId || batchEntry.item.queueItemId,
        jobId: batchEntry.jobId,
        novelId: batchEntry.item.novelId,
        title: batchEntry.item.title,
        author: batchEntry.item.author,
      });
      mapped.push({
        item: syntheticItem,
        matchedNovel: null,
        isImported: false,
        isArchived: false,
        isMovedToReimport: false,
        isInProgress: true,
        isSyntheticInProgress: true,
        isReimportJob,
        reimportedAt: null,
        activeScratchJob: null,
        activeBatchEntry: batchEntry,
        failedHistoryRef: null,
        inProcessBucket,
        errorCategory,
        retriedWithWebSearch,
        associatedBatches,
      });
    }

    // Include unresolved non-superseded failed items from recent batch history (e.g. Source Not Found
    // or failed jobs whose batch completed/switched before the user resolved them)
    for (const ref of failedHistoryList) {
      const it = ref.item;
      const key = makeBookMatchKey(it.title, it.author);
      if (representedBookKeys.has(key)) continue;
      if (it.jobId && representedJobIds.has(it.jobId)) continue;
      if (
        it.mode !== 'reimport' &&
        isAlreadyImportedOrArchivedNonReimport({
          queueItemId: it.queueItemId,
          novelId: it.publishedNovelId || it.novelId,
          title: it.title,
          author: it.author,
        })
      ) {
        continue;
      }
      representedBookKeys.add(key);
      const syntheticItem: ImportQueueItem = {
        id: `inproc_hist_${ref.batchId}_${it.itemId}`,
        title: it.title,
        author: it.author,
        priority: 'normal',
        status: 'in_progress',
        createdByUid: 'system',
        createdAt: it.updatedAt || Date.now(),
        updatedAt: it.updatedAt || Date.now(),
        localOnly: false,
      };
      const { inProcessBucket, errorCategory, retriedWithWebSearch } = computeInProcessMeta({
        isInProgress: true,
        activeScratchJob: null,
        activeBatchEntry: null,
        failedHistoryRef: ref,
      });
      const associatedBatches = batchAssociationsLookup.resolve({
        queueItemId: it.queueItemId,
        jobId: it.jobId,
        novelId: it.novelId,
        title: it.title,
        author: it.author,
      });
      mapped.push({
        item: syntheticItem,
        matchedNovel: null,
        isImported: false,
        isArchived: false,
        isMovedToReimport: false,
        isInProgress: true,
        isSyntheticInProgress: true,
        isReimportJob: it.mode === 'reimport',
        reimportedAt: null,
        activeScratchJob: null,
        activeBatchEntry: null,
        failedHistoryRef: ref,
        inProcessBucket,
        errorCategory,
        retriedWithWebSearch,
        associatedBatches,
      });
    }

    // Ensure books completed via the Reimport Queue appear in the Imported list
    // even if they predated the Import Queue (no Neon import_queue_items row).
    for (const [novelId, reimportedAt] of completedReimportByNovelId.entries()) {
      if (representedNovelIds.has(novelId)) continue;
      const novel = novelsById.get(novelId);
      if (!novel) continue;
      representedNovelIds.add(novel.id);
      const isLibraryArchived = archivedNovelIdSet.has(novel.id);
      const parsedTs = Date.parse(reimportedAt);
      const ts = Number.isFinite(parsedTs) ? parsedTs : Date.now();
      const syntheticItem: ImportQueueItem = {
        id: `reimported_${novel.id}`,
        title: novel.title,
        author: novel.author,
        year: novel.year,
        genre: Array.isArray(novel.genre) ? novel.genre.join(', ') : novel.genre,
        priority: 'normal',
        status: isLibraryArchived ? 'archived' : 'imported',
        importedNovelId: novel.id,
        createdByUid: 'system',
        createdAt: ts,
        updatedAt: ts,
        localOnly: false,
      };
      const associatedBatches = batchAssociationsLookup.resolve({
        novelId: novel.id,
        title: novel.title,
        author: novel.author,
      });
      mapped.push({
        item: syntheticItem,
        matchedNovel: novel,
        isImported: !isLibraryArchived,
        isArchived: isLibraryArchived,
        isMovedToReimport: false,
        isInProgress: false,
        isSyntheticInProgress: false,
        isReimportJob: false,
        reimportedAt,
        activeScratchJob: null,
        activeBatchEntry: null,
        failedHistoryRef: null,
        inProcessBucket: null,
        errorCategory: null,
        retriedWithWebSearch: false,
        associatedBatches,
      });
    }

    // Ensure every archived library book appears in the Archived list even if it has
    // no Neon import_queue_items row (e.g. bundled classics or direct imports).
    for (const novelId of archivedNovelIdSet) {
      if (representedNovelIds.has(novelId)) continue;
      representedNovelIds.add(novelId);
      const novel = novelsById.get(novelId) || null;
      const fallbackTitle = novelId
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      const syntheticItem: ImportQueueItem = {
        id: `archived_lib_${novelId}`,
        title: novel?.title || fallbackTitle,
        author: novel?.author || 'Library Archive',
        year: novel?.year,
        genre: novel
          ? Array.isArray(novel.genre)
            ? novel.genre.join(', ')
            : novel.genre
          : undefined,
        priority: 'normal',
        status: 'archived',
        importedNovelId: novelId,
        createdByUid: 'system',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        localOnly: false,
      };
      const associatedBatches = novel
        ? batchAssociationsLookup.resolve({
            novelId: novel.id,
            title: novel.title,
            author: novel.author,
          })
        : [];
      mapped.push({
        item: syntheticItem,
        matchedNovel: novel,
        isImported: false,
        isArchived: true,
        isMovedToReimport: false,
        isInProgress: false,
        isSyntheticInProgress: false,
        isReimportJob: false,
        reimportedAt: completedReimportByNovelId.get(novelId) ?? null,
        activeScratchJob: null,
        activeBatchEntry: null,
        failedHistoryRef: null,
        inProcessBucket: null,
        errorCategory: null,
        retriedWithWebSearch: false,
        associatedBatches,
      });
    }

    return mapped;
  }, [
    items,
    catalogNovels,
    novelsById,
    archivedNovelIdSet,
    completedReimportByNovelId,
    reimportItems,
    headlessServerBatch,
    headlessBatchHistory,
    headlessActiveSingleJobIds,
    activeScratchJobs,
    batchAssociationsLookup,
  ]);

  const reimportEntries = useMemo(() => {
    const severityOrder: Record<'critical' | 'high' | 'standard', number> = {
      critical: 0,
      high: 1,
      standard: 2,
    };
    return reimportItems
      .filter((entry) => !entry.reimportedAt)
      .map((entry) => {
        const novel = novelsById.get(entry.novelId) || null;
        const displayTitle = novel?.title || entry.title || '';
        const displayAuthor = novel?.author || entry.author || 'Unknown Author';
        const displayYear = novel?.year || entry.year;
        const score = displayTitle
          ? getGreatestBooksScoreForBook({
              importedNovelId: novel?.id,
              title: displayTitle,
              author: displayAuthor,
            })
          : null;
        const associatedBatches = displayTitle
          ? batchAssociationsLookup.resolve({
              queueItemId: entry.queueItemId,
              novelId: novel?.id || entry.novelId,
              title: displayTitle,
              author: displayAuthor,
            })
          : [];
        return {
          entry,
          novel,
          displayTitle,
          displayAuthor,
          displayYear,
          score,
          associatedBatches,
        };
      })
      .filter((x) => Boolean(x.novel || x.displayTitle))
      .sort((a, b) => {
        const aIsError = a.entry.category === 'Error' ? 0 : 1;
        const bIsError = b.entry.category === 'Error' ? 0 : 1;
        if (aIsError !== bIsError) return aIsError - bIsError;
        const sevDiff = severityOrder[a.entry.severity] - severityOrder[b.entry.severity];
        if (sevDiff !== 0) return sevDiff;
        const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
        return a.displayTitle.localeCompare(b.displayTitle);
      });
  }, [reimportItems, novelsById, batchAssociationsLookup]);

  const filteredReimportEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reimportEntries.filter(({ entry, displayTitle, displayAuthor }) => {
      if (reimportSeverityFilter === 'error') {
        if (entry.category !== 'Error') return false;
      } else if (reimportSeverityFilter === 'critical') {
        if (entry.severity !== 'critical' || entry.category === 'Error') return false;
      } else if (reimportSeverityFilter === 'short') {
        if (entry.category !== 'Short Adaptation') return false;
      } else if (reimportSeverityFilter === 'standard') {
        if (entry.severity !== 'standard' || entry.category === 'Short Adaptation') return false;
      } else if (reimportSeverityFilter !== 'all' && entry.severity !== reimportSeverityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        displayTitle.toLowerCase().includes(q) ||
        displayAuthor.toLowerCase().includes(q) ||
        entry.novelId.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q)
      );
    });
  }, [reimportEntries, reimportSeverityFilter, searchQuery]);

  const reimportAddCandidates = useMemo(() => {
    const existingPendingIds = new Set(
      reimportItems.filter((i) => !i.reimportedAt).map((i) => i.novelId),
    );
    const q = reimportAddQuery.trim().toLowerCase();
    return catalogNovels
      .filter((n) => !existingPendingIds.has(n.id))
      .filter((n) => {
        if (!q) return true;
        return (
          n.title.toLowerCase().includes(q) ||
          n.author.toLowerCase().includes(q) ||
          n.id.toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [catalogNovels, reimportItems, reimportAddQuery]);

  const pendingReimportNovelIds = useMemo(() => {
    return new Set(
      reimportItems.filter((i) => !i.reimportedAt).map((i) => i.novelId),
    );
  }, [reimportItems]);

  const counts = useMemo(() => {
    let queued = 0;
    let inProgress = 0;
    let activelyRunning = 0;
    let inProcessRunning = 0;
    let inProcessPaused = 0;
    let inProcessSourceNotFound = 0;
    let inProcessError = 0;
    let pinned = 0;
    let imported = 0;
    let archived = 0;
    for (const entry of itemsWithMatch) {
      if (entry.isArchived) {
        archived += 1;
      } else if (entry.isImported) {
        imported += 1;
      } else if (entry.isMovedToReimport) {
        continue;
      } else if (entry.isInProgress) {
        inProgress += 1;
        if (entry.inProcessBucket === 'running') {
          activelyRunning += 1;
          inProcessRunning += 1;
        } else if (entry.inProcessBucket === 'source_not_found') {
          inProcessSourceNotFound += 1;
        } else if (entry.inProcessBucket === 'in_process_error') {
          inProcessError += 1;
        } else {
          inProcessPaused += 1;
        }
      } else {
        queued += 1;
        if (entry.item.pinned) pinned += 1;
      }
    }
    const reimport = reimportEntries.filter((e) => !e.entry.reimportedAt).length;
    return {
      queued,
      inProgress,
      activelyRunning,
      inProcessRunning,
      inProcessPaused,
      inProcessSourceNotFound,
      inProcessError,
      pinned,
      reimport,
      imported,
      archived,
    };
  }, [itemsWithMatch, reimportEntries]);

  const importedAssociatedCounts = useMemo(() => {
    const byItemId = new Map<string, number>();
    let total = 0;

    const activeSingleSet = new Set(headlessActiveSingleJobIds);
    const activeBatchRunningItemIds = new Set(headlessServerBatch?.activeItemIds || []);
    const makeKey = (title: string, author: string) =>
      `${canonicalizeBookTitle(title, author).key}|${extractAuthorSurname(author)}`;

    const staleQueueItems = items.filter(
      (q) => q.status === 'queued' || q.status === 'in_progress' || q.status === 'reimport',
    );
    const pendingReimports = reimportItems.filter((r) => !r.reimportedAt);
    const activeBatchRunningJobIds = new Set(
      (headlessServerBatch?.items || [])
        .filter(
          (entry) =>
            (entry.status === 'running' || entry.status === 'resolving') &&
            activeBatchRunningItemIds.has(entry.item.id) &&
            Boolean(entry.jobId),
        )
        .map((entry) => entry.jobId as string),
    );
    const nonRunningScratchJobs = activeScratchJobs.filter((j) => {
      if (j.status === 'completed') return false;
      const isLiveRunning =
        activeSingleSet.has(j.jobId) || activeBatchRunningJobIds.has(j.jobId);
      return !isLiveRunning;
    });

    const nonRunningBatchEntries: Array<{
      uid: string;
      novelId?: string;
      queueItemId?: string;
      jobId?: string;
      title: string;
      author: string;
    }> = [];
    const seenBatchKeys = new Set<string>();
    if (headlessServerBatch?.batchId) {
      for (const entry of headlessServerBatch.items || []) {
        if (entry.status === 'completed' || entry.status === 'skipped') continue;
        const isLiveRunning =
          (entry.status === 'running' || entry.status === 'resolving') &&
          (activeBatchRunningItemIds.has(entry.item.id) ||
            Boolean(entry.jobId && activeSingleSet.has(entry.jobId)));
        if (isLiveRunning) continue;
        const uid = `${headlessServerBatch.batchId}:${entry.item.id}`;
        seenBatchKeys.add(uid);
        nonRunningBatchEntries.push({
          uid,
          novelId: entry.publishedNovelId || entry.item.novelId,
          queueItemId: entry.queueItemId || entry.item.queueItemId,
          jobId: entry.jobId,
          title: entry.item.title,
          author: entry.item.author,
        });
      }
    }
    for (const batch of headlessBatchHistory) {
      for (const it of batch.items || []) {
        if (it.status === 'completed' || it.status === 'skipped') continue;
        if (it.jobId && activeSingleSet.has(it.jobId)) continue;
        const uid = `${batch.batchId}:${it.itemId}`;
        if (seenBatchKeys.has(uid)) continue;
        seenBatchKeys.add(uid);
        nonRunningBatchEntries.push({
          uid,
          novelId: it.publishedNovelId || it.novelId,
          queueItemId: it.queueItemId,
          jobId: it.jobId,
          title: it.title,
          author: it.author,
        });
      }
    }

    const importedEntries = itemsWithMatch.filter((e) => e.isImported && !e.isArchived);
    const countedQueueIds = new Set<string>();
    const countedReimportIds = new Set<string>();
    const countedJobIds = new Set<string>();
    const countedBatchUids = new Set<string>();

    for (const entry of importedEntries) {
      const novelId =
        entry.matchedNovel?.id ||
        (entry.item.importedNovelId && entry.item.importedNovelId !== 'hugo-and-nebula-masters'
          ? entry.item.importedNovelId
          : undefined);
      const bookKey = makeKey(entry.item.title, entry.item.author);
      const novelKey = entry.matchedNovel
        ? makeKey(entry.matchedNovel.title, entry.matchedNovel.author)
        : null;
      const matches = (cand: {
        novelId?: string;
        queueItemId?: string;
        title?: string;
        author?: string;
      }): boolean => {
        if (novelId && cand.novelId && cand.novelId === novelId) return true;
        if (cand.queueItemId && cand.queueItemId === entry.item.id) return true;
        if (cand.title) {
          const ck = makeKey(cand.title, cand.author || '');
          if (ck === bookKey || (novelKey && ck === novelKey)) return true;
        }
        return false;
      };

      let count = 0;

      for (const q of staleQueueItems) {
        if (
          matches({
            novelId:
              q.importedNovelId !== 'hugo-and-nebula-masters' ? q.importedNovelId : undefined,
            queueItemId: q.id,
            title: q.title,
            author: q.author,
          })
        ) {
          count += 1;
          countedQueueIds.add(q.id);
        }
      }

      for (const r of pendingReimports) {
        if (
          matches({
            novelId: r.novelId,
            queueItemId: r.queueItemId,
            title: r.title,
            author: r.author,
          })
        ) {
          count += 1;
          countedReimportIds.add(r.novelId);
        }
      }

      for (const j of nonRunningScratchJobs) {
        if (
          matches({
            novelId: j.novelId,
            queueItemId: j.queueItemId,
            title: j.title,
            author: j.author,
          })
        ) {
          count += 1;
          countedJobIds.add(j.jobId);
        }
      }

      for (const b of nonRunningBatchEntries) {
        if (
          matches({
            novelId: b.novelId,
            queueItemId: b.queueItemId,
            title: b.title,
            author: b.author,
          })
        ) {
          count += 1;
          countedBatchUids.add(b.uid);
        }
      }

      if (count > 0) {
        byItemId.set(entry.item.id, count);
      }
    }

    total =
      countedQueueIds.size +
      countedReimportIds.size +
      countedJobIds.size +
      countedBatchUids.size;

    return { byItemId, total };
  }, [
    items,
    itemsWithMatch,
    reimportItems,
    activeScratchJobs,
    headlessServerBatch,
    headlessBatchHistory,
    headlessActiveSingleJobIds,
  ]);

  const filteredEntries = useMemo(() => {
    if (activeTab === 'reimport' || activeTab === 'author' || activeTab === 'list') return [];
    const q = searchQuery.trim().toLowerCase();
    const bucketRank: Record<InProcessBucket, number> = {
      running: 0,
      paused: 1,
      source_not_found: 2,
      in_process_error: 3,
    };

    return itemsWithMatch
      .filter(({ item, isImported, isArchived, isMovedToReimport, isInProgress, inProcessBucket }) => {
        if (activeTab === 'archived') {
          if (!isArchived) return false;
        } else if (activeTab === 'imported') {
          if (!isImported || isArchived) return false;
        } else if (activeTab === 'in_progress') {
          if (!isInProgress || isImported || isArchived || isMovedToReimport) return false;
          if (inProcessSubTab !== 'all' && inProcessBucket !== inProcessSubTab) return false;
        } else {
          if (isImported || isArchived || isInProgress || isMovedToReimport) return false;
        }
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.author.toLowerCase().includes(q) ||
          (item.genre || '').toLowerCase().includes(q) ||
          (item.year || '').toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q) ||
          (item.importedNovelId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (activeTab === 'in_progress') {
          const aRank = a.inProcessBucket ? bucketRank[a.inProcessBucket] : 9;
          const bRank = b.inProcessBucket ? bucketRank[b.inProcessBucket] : 9;
          if (aRank !== bRank) return aRank - bRank;
          const aUpdated =
            a.activeScratchJob?.updatedAt ||
            a.activeBatchEntry?.updatedAt ||
            a.failedHistoryRef?.item.updatedAt ||
            a.item.updatedAt ||
            0;
          const bUpdated =
            b.activeScratchJob?.updatedAt ||
            b.activeBatchEntry?.updatedAt ||
            b.failedHistoryRef?.item.updatedAt ||
            b.item.updatedAt ||
            0;
          if (aUpdated !== bUpdated) return bUpdated - aUpdated;
        }
        return compareImportQueueItems(a.item, b.item, {
          aMatchedNovelId: a.matchedNovel?.id,
          bMatchedNovelId: b.matchedNovel?.id,
          deferHugoNebulaToBottom: activeTab !== 'imported' && activeTab !== 'archived',
          respectPinned: activeTab === 'queued',
        });
      });
  }, [
    itemsWithMatch,
    activeTab,
    inProcessSubTab,
    searchQuery,
  ]);

  const nextGreatestCandidates = useMemo(
    () => getNextGreatestBooksCandidates(catalogNovels, items, 20),
    // catalogHydrationTick refreshes curated suggestions after auxiliary catalog hydrates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogNovels, items, catalogHydrationTick],
  );

  // Unified zero-input + live-search candidates for the Add Book picker
  const addPickerCandidates = useMemo<BookPickerCandidate[]>(() => {
    const makeCandidateKey = (t: string, a: string) =>
      `${canonicalizeBookTitle(t, a).key}|${extractAuthorSurname(a)}`;
    const q = addSearchQuery.trim();

    if (!q) {
      const zeroInputRaw: BookPickerCandidate[] = nextGreatestCandidates.nextBatch
        .slice(0, 20)
        .map((entry) => ({
          key: makeCandidateKey(entry.title, entry.author),
          title: entry.title,
          author: entry.author,
          year: entry.year,
          genre: entry.genre,
          priority: entry.priority,
          notes: entry.notes,
          greatestBooksScore: getGreatestBooksScoreForBook({
            title: entry.title,
            author: entry.author,
          }),
          isCurated: true,
        }));
      return deduplicateBookCandidates(zeroInputRaw, { maxResults: 15 });
    }

    const combinedRaw: BookPickerCandidate[] = [];

    for (const entry of searchCuratedCatalogEntries(q, 10)) {
      combinedRaw.push({
        key: makeCandidateKey(entry.title, entry.author),
        title: entry.title,
        author: entry.author,
        year: entry.year,
        genre: entry.genre,
        priority: entry.priority,
        notes: entry.notes,
        greatestBooksScore: getGreatestBooksScoreForBook({
          title: entry.title,
          author: entry.author,
        }),
        isCurated: true,
      });
    }

    for (const remote of remoteBookResults) {
      combinedRaw.push({
        key: makeCandidateKey(remote.title, remote.author),
        title: remote.title,
        author: remote.author,
        year: remote.year,
        genre: remote.genre,
        priority: 'normal',
        sourceUrl: remote.sourceUrl,
        greatestBooksScore: getGreatestBooksScoreForBook({
          title: remote.title,
          author: remote.author,
        }),
        isCurated: false,
      });
    }

    return deduplicateBookCandidates(combinedRaw, { query: q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSearchQuery, nextGreatestCandidates.nextBatch, remoteBookResults, catalogHydrationTick]);

  const handleAddNextGreatestBatch = async () => {
    setFeedbackError(null);
    setFeedbackNotice(null);

    const { nextBatch } = nextGreatestCandidates;
    if (nextBatch.length === 0) {
      setFeedbackNotice('All curated Greatest Books are already imported or in the queue.');
      return;
    }

    setIsAddingGreatestBatch(true);
    try {
      const { items: added, syncedToCloud } = await addImportQueueItemsBatch(
        nextBatch.map((book) => ({
          title: book.title,
          author: book.author,
          year: book.year,
          genre: book.genre,
          priority: book.priority,
          notes: book.notes,
        })),
      );

      if (added.length === 0) {
        setFeedbackNotice('Those Greatest Books are already in the queue.');
        return;
      }

      setActiveTab('queued');
      const scores = added
        .map((book) =>
          getGreatestBooksScoreForBook({ title: book.title, author: book.author }),
        )
        .filter((s): s is number => s !== null);
      const scoreSummary =
        scores.length > 0
          ? Math.max(...scores) === Math.min(...scores)
            ? ` (Greatest Books ${Math.max(...scores)})`
            : ` (Greatest Books ${Math.max(...scores)}–${Math.min(...scores)})`
          : '';
      const syncSuffix = syncedToCloud
        ? ''
        : ' Sign in to sync across devices.';

      setFeedbackNotice(
        `Added ${added.length} highest-rated ${added.length === 1 ? 'book' : 'books'} to the queue${scoreSummary}.${syncSuffix}`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Unable to add the next batch of Greatest Books.',
      );
    } finally {
      setIsAddingGreatestBatch(false);
    }
  };

  const handleAuthorBatchAdded = ({
    count,
    author,
    syncedToCloud,
  }: {
    count: number;
    author: string;
    syncedToCloud: boolean;
  }) => {
    setFeedbackError(null);
    if (count === 0) {
      setFeedbackNotice(`Those works by ${author} are already in the queue.`);
    } else {
      const syncSuffix = syncedToCloud
        ? ''
        : ' Sign in to sync across devices.';
      setFeedbackNotice(
        `Added ${count} ${count === 1 ? 'book' : 'books'} by ${author} to the queue.${syncSuffix}`,
      );
    }
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
  };

  const handleListBatchAdded = ({
    count,
    listName,
    syncedToCloud,
  }: {
    count: number;
    listName: string;
    syncedToCloud: boolean;
  }) => {
    setFeedbackError(null);
    if (count === 0) {
      setFeedbackNotice(`Those books from "${listName}" are already in the queue.`);
    } else {
      const syncSuffix = syncedToCloud
        ? ''
        : ' Sign in to sync across devices.';
      setFeedbackNotice(
        `Added ${count} ${count === 1 ? 'book' : 'books'} from "${listName}" to the queue.${syncSuffix}`,
      );
    }
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
  };

  const handleArchive = async (item: ImportQueueItem, matchedNovel: NovelMetadata | null) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      if (matchedNovel) {
        const nextArchivedIds = await archiveLibraryBook(matchedNovel.id);
        setLocalArchivedIds(nextArchivedIds);
        await onBookArchiveChanged?.(matchedNovel.id, true);
      }
      if (!item.id.startsWith('reimported_') && !item.id.startsWith('archived_lib_')) {
        await archiveImportQueueItem(item.id);
      }
      setFeedbackNotice(
        matchedNovel
          ? `Archived "${item.title}". It is now hidden from the library; all data and progress are preserved.`
          : `Archived "${item.title}" from the Imported list.`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 6000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to archive imported book.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleUnarchive = async (item: ImportQueueItem, matchedNovel: NovelMetadata | null) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      const targetNovelId =
        matchedNovel?.id ||
        (item.importedNovelId && archivedNovelIdSet.has(item.importedNovelId)
          ? item.importedNovelId
          : null);
      if (targetNovelId) {
        const nextArchivedIds = await unarchiveLibraryBook(targetNovelId);
        setLocalArchivedIds(nextArchivedIds);
        await onBookArchiveChanged?.(targetNovelId, false);
      }
      if (
        item.status === 'archived' &&
        !item.id.startsWith('reimported_') &&
        !item.id.startsWith('archived_lib_')
      ) {
        await unarchiveImportQueueItem(item.id);
      }
      setFeedbackNotice(
        targetNovelId
          ? `Unarchived "${item.title}" and restored it to the library.`
          : `Unarchived "${item.title}" to the Imported list.`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to unarchive book.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleArchiveAssociatedRecords = async (
    targetEntries: Array<{ item: ImportQueueItem; matchedNovel: NovelMetadata | null }>,
    singleBookContext?: { itemId: string; title: string },
  ) => {
    if (targetEntries.length === 0) return;
    setFeedbackError(null);
    if (singleBookContext) {
      setBusyArchiveAssociatedId(singleBookContext.itemId);
    } else {
      setIsArchivingAllAssociatedRecords(true);
    }
    try {
      const books = targetEntries.map(({ item, matchedNovel }) => ({
        novelId:
          matchedNovel?.id ||
          (item.importedNovelId && item.importedNovelId !== 'hugo-and-nebula-masters'
            ? item.importedNovelId
            : undefined),
        queueItemId:
          !item.id.startsWith('reimported_') &&
          !item.id.startsWith('archived_lib_') &&
          !item.id.startsWith('inproc_')
            ? item.id
            : undefined,
        title: matchedNovel?.title || item.title,
        author: matchedNovel?.author || item.author,
        wikidataId: item.wikidataId || matchedNovel?.wikidataId,
        openLibraryWorkId: item.openLibraryWorkId || matchedNovel?.openLibraryWorkId,
      }));

      const res = await archiveImportedBookAssociatedRecords(books);

      await Promise.all([
        syncImportQueueFromCloud({ force: true }).catch(() => {}),
        fetchReimportQueueState(true)
          .then(({ items: list, completedIds }) => {
            setReimportItems(list);
            setCompletedReimportIds(completedIds);
          })
          .catch(() => {}),
        refreshLiveWorkerData(true).catch(() => {}),
      ]);

      const parts: string[] = [];
      const queueTotal = res.archivedQueueItems + res.promotedQueueItems;
      if (queueTotal > 0) parts.push(`${queueTotal} queue`);
      if (res.archivedInProcessEntries > 0) {
        parts.push(`${res.archivedInProcessEntries} in-process`);
      }
      if (res.archivedReimportEntries > 0) {
        parts.push(`${res.archivedReimportEntries} reimport`);
      }
      if (res.archivedJobs > 0) {
        parts.push(
          `${res.archivedJobs} paused/failed/stopped ${res.archivedJobs === 1 ? 'job' : 'jobs'}`,
        );
      }
      const skippedSuffix =
        res.skippedRunningJobs > 0
          ? ` Skipped ${res.skippedRunningJobs} actively running ${res.skippedRunningJobs === 1 ? 'job' : 'jobs'}.`
          : '';

      if (res.totalArchived > 0) {
        const subject = singleBookContext
          ? `for "${singleBookContext.title}"`
          : 'across imported books';
        setFeedbackNotice(
          `Archived ${res.totalArchived} associated ${res.totalArchived === 1 ? 'record' : 'records'} ${subject} (${parts.join(', ')}). Active ${singleBookContext ? 'book remains' : 'books remain'} in the library and Imported list.${skippedSuffix}`,
        );
      } else {
        setFeedbackNotice(
          singleBookContext
            ? `No lingering queue, in-process, reimport, or paused/failed/stopped job records found for "${singleBookContext.title}".${skippedSuffix}`
            : `No lingering queue, in-process, reimport, or paused/failed/stopped job records found for imported books.${skippedSuffix}`,
        );
      }
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Unable to archive associated queue and job records.',
      );
    } finally {
      if (singleBookContext) {
        setBusyArchiveAssociatedId(null);
      } else {
        setIsArchivingAllAssociatedRecords(false);
      }
    }
  };

  const handlePickBookToQueue = async (candidate: BookPickerCandidate) => {
    setFeedbackError(null);
    const duplicate = findDuplicateQueueItem(candidate.title, candidate.author, items);
    if (duplicate) {
      setFeedbackNotice(`"${duplicate.title}" is already in the import queue.`);
      return;
    }

    setAddingCandidateKey(candidate.key);
    try {
      const { syncedToCloud } = await addImportQueueItem({
        title: candidate.title,
        author: candidate.author,
        year: candidate.year,
        genre: candidate.genre,
        priority: candidate.priority,
        sourceUrl: candidate.sourceUrl,
        notes: candidate.notes,
      });
      setActiveTab('queued');
      const syncSuffix = syncedToCloud ? '' : ' Sign in to sync across devices.';
      setFeedbackNotice(`Added "${candidate.title}" by ${candidate.author} to the queue.${syncSuffix}`);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to add book to queue.',
      );
    } finally {
      setAddingCandidateKey(null);
    }
  };

  const handleTogglePin = async (item: ImportQueueItem) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      const updated = await togglePinImportQueueItem(item.id);
      if (updated) {
        setFeedbackNotice(
          updated.pinned
            ? `Pinned "${item.title}" to the beginning of the queue.`
            : `Unpinned "${item.title}".`,
        );
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 4000);
      }
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to update pin state.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDelete = async (item: ImportQueueItem) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      await deleteImportQueueItem(item.id);
      setConfirmDeleteId(null);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to remove queued book.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleMoveToQueued = async (item: ImportQueueItem) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      await updateImportQueueItem(item.id, { status: 'queued' });
      setFeedbackNotice(`Moved "${item.title}" back to Queued.`);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 4000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to move book back to queued.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleLaunchReimport = (entry: ReimportQueueEntryDto, novel: NovelMetadata | null) => {
    const autoWeb = entry.errorCategory === 'source_not_found';
    if (novel) {
      setImporterDraft({
        novelId: novel.id,
        isReimport: true,
        reimportReason: `${entry.category}: ${entry.reason}`,
        recommendedBookMode: entry.recommendedBookMode,
        title: novel.title,
        author: novel.author,
        translatedBy: novel.translatedBy,
        year: novel.year,
        sourceUrl: entry.sourceUrl,
        queueItemId: entry.queueItemId,
        goodreadsRating: novel.goodreadsRating,
        goodreadsUrl: novel.goodreadsUrl,
        wikidataId: novel.wikidataId,
        openLibraryWorkId: novel.openLibraryWorkId,
        wikipediaUrl: novel.wikipediaUrl,
        shortOverview:
          (novel.id !== 'hugo-and-nebula-masters'
            ? getQuickBookOverview(novel.id, novel.description)
            : undefined) ||
          lookupGreatestBooksListPremise(novel.title, novel.author) ||
          undefined,
        greatestBooksScore: getGreatestBooksScoreForBook({
          importedNovelId: novel.id,
          title: novel.title,
          author: novel.author,
        }),
        greatestAuthorScore: getGreatestAuthorScore(novel.author),
        autoEnableWebSearch: autoWeb || undefined,
      });
    } else {
      const displayTitle = entry.title || entry.novelId;
      const displayAuthor = entry.author || 'Unknown Author';
      setImporterDraft({
        novelId: entry.novelId,
        isReimport: false,
        reimportReason: `${entry.category}: ${entry.reason}`,
        recommendedBookMode: entry.recommendedBookMode,
        title: displayTitle,
        author: displayAuthor,
        year: entry.year,
        sourceUrl: entry.sourceUrl,
        queueItemId: entry.queueItemId,
        shortOverview: lookupGreatestBooksListPremise(displayTitle, displayAuthor) || undefined,
        greatestBooksScore: getGreatestBooksScoreForBook({
          title: displayTitle,
          author: displayAuthor,
        }),
        greatestAuthorScore: getGreatestAuthorScore(displayAuthor),
        autoEnableWebSearch: autoWeb || undefined,
      });
    }
    setIsImporterOpen(true);
  };

  const selectableQueuedEntries = useMemo(
    () =>
      activeTab === 'queued'
        ? filteredEntries.filter(
            (e) =>
              !e.isImported &&
              !e.isArchived &&
              !e.isMovedToReimport &&
              (isAdmin || canDeleteImportQueueItem(e.item, user)),
          )
        : [],
    [activeTab, filteredEntries, isAdmin, user],
  );

  const selectedQueuedEntries = useMemo(
    () => selectableQueuedEntries.filter((e) => selectedImportIds.has(e.item.id)),
    [selectableQueuedEntries, selectedImportIds],
  );

  const selectedDeletableQueuedEntries = useMemo(
    () => selectedQueuedEntries.filter((e) => canDeleteImportQueueItem(e.item, user)),
    [selectedQueuedEntries, user],
  );

  const selectableInProcessEntries = useMemo(
    () =>
      activeTab === 'in_progress' && isAdmin
        ? filteredEntries.filter((e) => e.isInProgress)
        : [],
    [activeTab, isAdmin, filteredEntries],
  );

  const selectedInProcessEntries = useMemo(
    () => selectableInProcessEntries.filter((e) => selectedInProcessIds.has(e.item.id)),
    [selectableInProcessEntries, selectedInProcessIds],
  );

  const selectableReimportEntries = useMemo(
    () => filteredReimportEntries,
    [filteredReimportEntries],
  );

  const pendingReimportVisibleEntries = useMemo(
    () => selectableReimportEntries.filter((e) => !e.entry.reimportedAt),
    [selectableReimportEntries],
  );

  const selectedReimportEntries = useMemo(
    () => selectableReimportEntries.filter((e) => selectedReimportIds.has(e.entry.novelId)),
    [selectableReimportEntries, selectedReimportIds],
  );

  const selectableImportedEntries = useMemo(
    () =>
      activeTab === 'imported' && isAdmin
        ? filteredEntries.filter((e) => e.isImported && !e.isArchived)
        : [],
    [activeTab, isAdmin, filteredEntries],
  );

  const selectedImportedEntries = useMemo(
    () => selectableImportedEntries.filter((e) => selectedImportedIds.has(e.item.id)),
    [selectableImportedEntries, selectedImportedIds],
  );

  const toggleSelectImportedId = (id: string, shiftKey = false) => {
    setSelectedImportedIds((prev) => {
      const next = new Set(prev);
      const shouldSelect = !next.has(id);
      if (shiftKey && lastSelectedImportedIdRef.current) {
        const ids = selectableImportedEntries.map((e) => e.item.id);
        const startIdx = ids.indexOf(lastSelectedImportedIdRef.current);
        const endIdx = ids.indexOf(id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(ids[i]);
            else next.delete(ids[i]);
          }
          lastSelectedImportedIdRef.current = id;
          return next;
        }
      }
      if (shouldSelect) next.add(id);
      else next.delete(id);
      lastSelectedImportedIdRef.current = id;
      return next;
    });
  };

  useEffect(() => {
    if (selectedDeletableQueuedEntries.length === 0 && confirmBatchDeleteQueued) {
      setConfirmBatchDeleteQueued(false);
    }
  }, [selectedDeletableQueuedEntries.length, confirmBatchDeleteQueued]);

  useEffect(() => {
    if (selectedReimportEntries.length === 0 && confirmBatchRemoveReimport) {
      setConfirmBatchRemoveReimport(false);
    }
  }, [selectedReimportEntries.length, confirmBatchRemoveReimport]);

  const toggleSelectImportId = (id: string, shiftKey = false) => {
    setConfirmBatchDeleteQueued(false);
    setSelectedImportIds((prev) => {
      const next = new Set(prev);
      const shouldSelect = !next.has(id);
      if (shiftKey && lastSelectedImportIdRef.current) {
        const ids = selectableQueuedEntries.map((e) => e.item.id);
        const startIdx = ids.indexOf(lastSelectedImportIdRef.current);
        const endIdx = ids.indexOf(id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(ids[i]);
            else next.delete(ids[i]);
          }
          lastSelectedImportIdRef.current = id;
          return next;
        }
      }
      if (shouldSelect) next.add(id);
      else next.delete(id);
      lastSelectedImportIdRef.current = id;
      return next;
    });
  };

  const selectTopImportIds = (limit: number) => {
    setConfirmBatchDeleteQueued(false);
    setSelectedImportIds(
      new Set(selectableQueuedEntries.slice(0, limit).map((e) => e.item.id)),
    );
  };

  const handleBatchDeleteQueued = async () => {
    if (isBatchDeletingQueued || selectedDeletableQueuedEntries.length === 0) return;
    const targetIds = selectedDeletableQueuedEntries.map((e) => e.item.id);
    setFeedbackError(null);
    setIsBatchDeletingQueued(true);
    try {
      const { removedIds } = await deleteImportQueueItems(targetIds);
      const removedSet = new Set(removedIds);
      setSelectedImportIds((prev) => {
        const next = new Set(prev);
        for (const id of removedSet) next.delete(id);
        return next;
      });
      setConfirmBatchDeleteQueued(false);
      setFeedbackNotice(
        `Removed ${removedIds.length} ${removedIds.length === 1 ? 'book' : 'books'} from the import queue.`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to remove selected books from the queue.',
      );
    } finally {
      setIsBatchDeletingQueued(false);
    }
  };

  const handleLaunchBatchImport = (entriesOverride?: typeof selectableQueuedEntries) => {
    const sourceEntries =
      entriesOverride && entriesOverride.length > 0
        ? entriesOverride
        : selectedQueuedEntries.length > 0
          ? selectedQueuedEntries
          : selectableQueuedEntries.slice(0, 5);
    if (sourceEntries.length === 0) return;
    const batchItems = sourceEntries.map((e) => buildBatchQueueItemFromImportQueue(e.item));
    setIsImporterOpen(false);
    setImporterDraft(null);
    setBatchRunnerConfig({ mode: 'import', items: batchItems });
  };

  const toggleSelectInProcessId = (id: string, shiftKey = false) => {
    setSelectedInProcessIds((prev) => {
      const next = new Set(prev);
      const shouldSelect = !next.has(id);
      if (shiftKey && lastSelectedInProcessIdRef.current) {
        const ids = selectableInProcessEntries.map((e) => e.item.id);
        const startIdx = ids.indexOf(lastSelectedInProcessIdRef.current);
        const endIdx = ids.indexOf(id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(ids[i]);
            else next.delete(ids[i]);
          }
          lastSelectedInProcessIdRef.current = id;
          return next;
        }
      }
      if (shouldSelect) next.add(id);
      else next.delete(id);
      lastSelectedInProcessIdRef.current = id;
      return next;
    });
  };

  const toggleExpandBatchesForBook = (bookKey: string) => {
    setExpandedBatchBookIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookKey)) next.delete(bookKey);
      else next.add(bookKey);
      return next;
    });
  };

  const buildInProcessTargets = (
    entries: typeof selectableInProcessEntries,
  ): InProcessTargetDto[] =>
    entries.map((e) => {
      const liveError =
        e.activeScratchJob?.error ||
        e.activeBatchEntry?.error ||
        e.failedHistoryRef?.item.error ||
        null;
      return {
        title: e.item.title,
        author: e.item.author,
        jobId:
          e.activeScratchJob?.jobId ||
          e.activeBatchEntry?.jobId ||
          e.failedHistoryRef?.item.jobId,
        queueItemId: e.isSyntheticInProgress
          ? e.activeScratchJob?.queueItemId ||
            e.activeBatchEntry?.queueItemId ||
            e.activeBatchEntry?.item.queueItemId ||
            e.failedHistoryRef?.item.queueItemId
          : e.item.id,
        novelId:
          e.activeScratchJob?.novelId ||
          e.activeBatchEntry?.item.novelId ||
          e.failedHistoryRef?.item.novelId ||
          e.matchedNovel?.id,
        batchItemId: e.activeBatchEntry?.item.id || e.failedHistoryRef?.item.itemId,
        year: e.item.year,
        sourceUrl: e.item.sourceUrl || e.activeBatchEntry?.item.sourceUrl,
        mode: e.isReimportJob ? 'reimport' : 'import',
        error: liveError,
        errorCategory: e.errorCategory,
      };
    });

  const showTransientNotice = (msg: string, ms = 6000) => {
    setFeedbackNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), ms);
  };

  const handleBatchPauseInProcess = async () => {
    if (busyInProcessBatchAction || selectedInProcessEntries.length === 0) return;
    setFeedbackError(null);
    setBusyInProcessBatchAction('pause');
    try {
      const targets = buildInProcessTargets(selectedInProcessEntries);
      const res = await batchPauseInProcessBooks(targets);
      setHeadlessServerBatch(res.state);
      setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
      setSelectedInProcessIds(new Set());
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      showTransientNotice(
        `Paused ${res.pausedCount} selected ${res.pausedCount === 1 ? 'book' : 'books'}.`,
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to batch pause selected books.',
      );
    } finally {
      setBusyInProcessBatchAction(null);
    }
  };

  const handleBatchResumeInProcess = async () => {
    if (busyInProcessBatchAction || selectedInProcessEntries.length === 0) return;
    setFeedbackError(null);
    setBusyInProcessBatchAction('resume');
    try {
      const targets = buildInProcessTargets(selectedInProcessEntries);
      const anySourceNotFound = selectedInProcessEntries.some(
        (e) => e.inProcessBucket === 'source_not_found' || e.errorCategory === 'source_not_found',
      );
      const res = await batchResumeInProcessBooks(
        targets,
        anySourceNotFound ? { includeWebSearch: true } : undefined,
      );
      setHeadlessServerBatch(res.state);
      setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
      setSelectedInProcessIds(new Set());
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      const detachedNote =
        res.detachedFromBatchIds.length > 0
          ? ` (detached from ${res.detachedFromBatchIds.length} prior ${res.detachedFromBatchIds.length === 1 ? 'batch' : 'batches'})`
          : '';
      const groundingNote = anySourceNotFound ? ' with Google Search grounding enabled' : '';
      showTransientNotice(
        `Resumed ${targets.length} ${targets.length === 1 ? 'book' : 'books'} in new batch ${formatShortBatchId(res.newBatchId)}${groundingNote}${detachedNote}.`,
        7000,
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to resume selected books in a new batch.',
      );
    } finally {
      setBusyInProcessBatchAction(null);
    }
  };

  const handleBatchMoveInProcessToReimport = async () => {
    if (busyInProcessBatchAction || selectedInProcessEntries.length === 0) return;
    setFeedbackError(null);
    setBusyInProcessBatchAction('reimport');
    try {
      const targets = buildInProcessTargets(selectedInProcessEntries);
      const res = await batchMoveInProcessBooksToReimport(targets);
      setHeadlessServerBatch(res.state);
      setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
      setSelectedInProcessIds(new Set());
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      refreshReimportQueue(true);
      showTransientNotice(
        `Moved ${res.movedCount} ${res.movedCount === 1 ? 'book' : 'books'} to the Error category in the Reimport tab.`,
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to move selected books to Reimport.',
      );
    } finally {
      setBusyInProcessBatchAction(null);
    }
  };

  const handleBatchReturnInProcessToQueued = async () => {
    if (busyInProcessBatchAction || selectedInProcessEntries.length === 0) return;
    setFeedbackError(null);
    setBusyInProcessBatchAction('queued');
    try {
      const targets = buildInProcessTargets(selectedInProcessEntries);
      const res = await batchReturnInProcessBooksToQueued(targets);
      setHeadlessServerBatch(res.state);
      setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
      setSelectedInProcessIds(new Set());
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      showTransientNotice(
        `Returned ${res.returnedCount} ${res.returnedCount === 1 ? 'book' : 'books'} to the Queued tab.`,
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to return selected books to Queued.',
      );
    } finally {
      setBusyInProcessBatchAction(null);
    }
  };

  const handleDeleteAndDisableJob = async (jobId: string, title: string) => {
    if (!jobId || busyDeleteDisableJobId || busyInProcessBatchAction) return;
    setFeedbackError(null);
    setBusyDeleteDisableJobId(jobId);
    try {
      await stopAndArchiveBookImportJob(
        jobId,
        'Deleted and disabled by admin from In Process tab.',
      );
      setConfirmDeleteDisableJobId(null);
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      showTransientNotice(
        `Deleted & disabled "${title}" (marked unresumable and archived).`,
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to delete and disable import job.',
      );
    } finally {
      setBusyDeleteDisableJobId(null);
    }
  };

  const handleBatchDeleteAndDisableInProcess = async () => {
    if (busyInProcessBatchAction || selectedInProcessEntries.length === 0) return;
    const jobIds = Array.from(
      new Set(
        selectedInProcessEntries
          .map(
            (e) =>
              e.activeScratchJob?.jobId ||
              e.activeBatchEntry?.jobId ||
              e.failedHistoryRef?.item.jobId ||
              '',
          )
          .filter(Boolean),
      ),
    );
    if (jobIds.length === 0) return;
    setFeedbackError(null);
    setBusyInProcessBatchAction('delete_disable');
    try {
      let stoppedCount = 0;
      const errors: string[] = [];
      for (const jobId of jobIds) {
        try {
          await stopAndArchiveBookImportJob(
            jobId,
            'Batch deleted and disabled by admin from In Process tab.',
          );
          stoppedCount += 1;
        } catch (err: any) {
          errors.push(err?.message || `Failed for ${jobId}`);
        }
      }
      setConfirmBatchDeleteDisableInProcess(false);
      setSelectedInProcessIds(new Set());
      await Promise.all([
        refreshLiveWorkerData(true),
        syncImportQueueFromCloud({ force: true }),
      ]);
      if (errors.length > 0 && stoppedCount === 0) {
        setFeedbackError(errors[0]);
      } else {
        showTransientNotice(
          `Deleted & disabled ${stoppedCount} ${stoppedCount === 1 ? 'job' : 'jobs'} (marked unresumable and archived).`,
        );
      }
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to delete and disable selected jobs.',
      );
    } finally {
      setBusyInProcessBatchAction(null);
    }
  };

  const toggleSelectReimportId = (novelId: string, shiftKey = false) => {
    setConfirmBatchRemoveReimport(false);
    setSelectedReimportIds((prev) => {
      const next = new Set(prev);
      const shouldSelect = !next.has(novelId);
      if (shiftKey && lastSelectedReimportIdRef.current) {
        const ids = selectableReimportEntries.map((e) => e.entry.novelId);
        const startIdx = ids.indexOf(lastSelectedReimportIdRef.current);
        const endIdx = ids.indexOf(novelId);
        if (startIdx !== -1 && endIdx !== -1) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(ids[i]);
            else next.delete(ids[i]);
          }
          lastSelectedReimportIdRef.current = novelId;
          return next;
        }
      }
      if (shouldSelect) next.add(novelId);
      else next.delete(novelId);
      lastSelectedReimportIdRef.current = novelId;
      return next;
    });
  };

  const selectTopReimportIds = (limit: number) => {
    setConfirmBatchRemoveReimport(false);
    const pool =
      pendingReimportVisibleEntries.length > 0
        ? pendingReimportVisibleEntries
        : selectableReimportEntries;
    setSelectedReimportIds(new Set(pool.slice(0, limit).map((e) => e.entry.novelId)));
  };

  const handleBatchDismissReimport = async () => {
    if (isBatchRemovingReimport || selectedReimportEntries.length === 0) return;
    const targetIds = selectedReimportEntries.map((e) => e.entry.novelId);
    setFeedbackError(null);
    setIsBatchRemovingReimport(true);
    try {
      const { removedCount } = await removeBooksFromReimportQueue(targetIds);
      const removedSet = new Set(targetIds);
      setReimportItems((prev) => prev.filter((i) => !removedSet.has(i.novelId)));
      setSelectedReimportIds((prev) => {
        const next = new Set(prev);
        for (const id of removedSet) next.delete(id);
        return next;
      });
      setConfirmBatchRemoveReimport(false);
      setFeedbackNotice(
        `Removed ${removedCount} ${removedCount === 1 ? 'book' : 'books'} from the reimport queue.`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to remove selected books from the reimport queue.',
      );
    } finally {
      setIsBatchRemovingReimport(false);
    }
  };

  const handleLaunchBatchReimport = (entriesOverride?: typeof selectableReimportEntries) => {
    const fallbackPool =
      pendingReimportVisibleEntries.length > 0
        ? pendingReimportVisibleEntries
        : selectableReimportEntries;
    const sourceEntries =
      entriesOverride && entriesOverride.length > 0
        ? entriesOverride
        : selectedReimportEntries.length > 0
          ? selectedReimportEntries
          : fallbackPool.slice(0, 5);
    if (sourceEntries.length === 0) return;
    const batchItems: BatchQueueItem[] = sourceEntries.map((e) =>
      e.novel
        ? buildBatchQueueItemFromReimport(e.entry, e.novel)
        : {
            id: e.entry.queueItemId || e.entry.novelId,
            mode: 'import',
            novelId: e.entry.novelId,
            queueItemId: e.entry.queueItemId,
            title: e.displayTitle,
            author: e.displayAuthor,
            year: e.displayYear,
            sourceUrl: e.entry.sourceUrl,
            reimportReason: `${e.entry.category}: ${e.entry.reason}`,
            reimportCategory: e.entry.category,
            reimportSeverity: e.entry.severity,
            recommendedBookMode: e.entry.recommendedBookMode,
            greatestBooksScore: e.score,
            greatestAuthorScore: getGreatestAuthorScore(e.displayAuthor),
          },
    );
    const hasExistingLibrary = sourceEntries.some((e) => Boolean(e.novel));
    setIsImporterOpen(false);
    setImporterDraft(null);
    setBatchRunnerConfig({
      mode: hasExistingLibrary ? 'reimport' : 'import',
      items: batchItems,
    });
  };

  const handleAddBookToReimport = async (novel: NovelMetadata) => {
    setFeedbackError(null);
    setBusyReimportId(novel.id);
    try {
      await addBookToReimportQueue({
        novelId: novel.id,
        severity: 'standard',
      });
      refreshReimportQueue(true);
      setFeedbackNotice(`Added "${novel.title}" to the Reimport area.`);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to add book to reimport queue.',
      );
    } finally {
      setBusyReimportId(null);
    }
  };

  const handleDismissReimport = async (novelId: string) => {
    setFeedbackError(null);
    setBusyReimportId(novelId);
    try {
      await removeBookFromReimportQueue(novelId);
      setConfirmDismissReimportId(null);
      setReimportItems((prev) => prev.filter((i) => i.novelId !== novelId));
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to remove book from reimport queue.',
      );
    } finally {
      setBusyReimportId(null);
    }
  };

  if (typeof document === 'undefined') return null;

  const surfaceBg = isDarkMode
    ? 'bg-[#161310] border-[#2e2822] text-[#ece6dd]'
    : 'bg-[#fcfbf8] border-[#ddd6ca] text-[#1b1109]';
  const subtleBg = isDarkMode
    ? 'bg-[#1d1915] border-[#2e2822]'
    : 'bg-[#f4f1ea] border-[#e5dfd4]';
  const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]';
  const inputClass = cn(
    'h-8.5 rounded-lg font-sans text-xs border shadow-none focus-visible:ring-1 focus-visible:ring-amber-500',
    isDarkMode
      ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#72685c]'
      : 'bg-[#decaa9] border-[#dcd4c7] text-[#1b1109] placeholder:text-[#8c8376]',
  );

  const isExpandedPanelOpen =
    isImporterOpen || isJobsOverviewOpen || Boolean(batchRunnerConfig);

  const renderAssociatedBatchesSublist = (
    bookKey: string,
    batches: BookBatchAssociation[],
    showSingleImportNote = false,
  ) => {
    if (batches.length === 0) {
      if (!showSingleImportNote) return null;
      return (
        <p className={cn('text-[11px] mt-1.5', mutedText)}>
          Single-book import (not part of a batch)
        </p>
      );
    }
    const isExpanded = expandedBatchBookIds.has(bookKey);
    const activeOwnerBatch = batches.find(
      (b) => b.isCurrentBatch && !b.supersededByBatchId && !b.detachedReason,
    );
    const latestBatch = activeOwnerBatch || batches[0];

    const describeItemStatus = (b: BookBatchAssociation): { label: string; className: string } => {
      if (b.supersededByBatchId) {
        return {
          label: `Superseded → ${formatShortBatchId(b.supersededByBatchId)}`,
          className: isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]',
        };
      }
      if (b.detachedReason) {
        return {
          label: `Detached`,
          className: isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]',
        };
      }
      if (b.itemStatus === 'running' || b.itemStatus === 'resolving') {
        return {
          label:
            b.itemStatus === 'resolving'
              ? 'Resolving source'
              : b.progressPercent > 0
                ? `Running ${Math.round(b.progressPercent)}%`
                : 'Running',
          className: isDarkMode ? 'text-amber-300 font-semibold' : 'text-amber-800 font-semibold',
        };
      }
      if (b.itemStatus === 'completed') {
        return {
          label: 'Completed',
          className: isDarkMode ? 'text-emerald-400 font-semibold' : 'text-emerald-700 font-semibold',
        };
      }
      if (b.itemStatus === 'awaiting_review') {
        return {
          label: 'Awaiting Review',
          className: isDarkMode ? 'text-emerald-300 font-semibold' : 'text-emerald-700 font-semibold',
        };
      }
      if (b.itemStatus === 'failed') {
        const isSourceMissing =
          b.errorCategory === 'source_not_found' ||
          classifyClientImportErrorCategory(b.error) === 'source_not_found';
        return {
          label: isSourceMissing ? 'Source Not Found' : 'Error',
          className: isDarkMode ? 'text-rose-400 font-semibold' : 'text-rose-700 font-semibold',
        };
      }
      if (b.itemStatus === 'paused') {
        return {
          label: b.progressPercent > 0 ? `Paused ${Math.round(b.progressPercent)}%` : 'Paused',
          className: isDarkMode ? 'text-amber-300' : 'text-amber-800',
        };
      }
      if (b.itemStatus === 'pending') {
        return {
          label: 'Queued in batch',
          className: mutedText,
        };
      }
      return {
        label: 'Skipped',
        className: mutedText,
      };
    };

    const latestStatus = describeItemStatus(latestBatch);

    return (
      <div className="mt-1.5">
        <button
          type="button"
          onClick={() => toggleExpandBatchesForBook(bookKey)}
          aria-expanded={isExpanded}
          className={cn(
            'inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer select-none',
            isDarkMode
              ? 'text-[#bfb5a8] hover:text-[#ece6dd]'
              : 'text-[#524a40] hover:text-[#1b1109]',
          )}
        >
          {isExpanded ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
          )}
          <Layers className="w-3 h-3 shrink-0 text-amber-500/85" />
          <span>
            Batches ({batches.length})
          </span>
          <span className={cn('opacity-70 font-normal', mutedText)}>
            · Latest:{' '}
            <span className="font-mono text-[10px]">{formatShortBatchId(latestBatch.batchId)}</span>
            {' · '}
            <span className={latestStatus.className}>{latestStatus.label}</span>
          </span>
        </button>

        {isExpanded && (
          <ul
            className={cn(
              'mt-1.5 ml-1.5 pl-3 border-l-2 space-y-1.5',
              isDarkMode ? 'border-[#352e27]' : 'border-[#d6cdbe]',
            )}
          >
            {batches.map((b) => {
              const statusMeta = describeItemStatus(b);
              const ownershipLabel = b.supersededByBatchId
                ? `Superseded — managed by ${formatShortBatchId(b.supersededByBatchId)}`
                : b.detachedReason
                  ? b.detachedReason
                  : b.isCurrentBatch
                    ? 'Active batch owner'
                    : 'Previous batch run';
              const contextLine = b.error || b.statusMessage;

              return (
                <li
                  key={`${bookKey}_${b.batchId}`}
                  className={cn(
                    'rounded-md px-2.5 py-1.5 text-[11px] leading-snug border',
                    isDarkMode
                      ? 'bg-[#12100d] border-[#29231d]'
                      : 'bg-[#f6f2ea] border-[#e4ddd0]',
                  )}
                >
                  <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 tabular-nums">
                    <span
                      className={cn(
                        'font-mono text-[10px] font-semibold',
                        isDarkMode ? 'text-[#e5ddd2]' : 'text-[#241910]',
                      )}
                      title={b.batchId}
                    >
                      {formatShortBatchId(b.batchId)}
                    </span>
                    <span className={mutedText}>·</span>
                    <span className={mutedText}>
                      {b.mode === 'reimport' ? 'Reimport batch' : 'Import batch'}
                    </span>
                    <span className={mutedText}>·</span>
                    <span className={statusMeta.className}>{statusMeta.label}</span>
                    {b.progressPercent > 0 &&
                      b.itemStatus !== 'running' &&
                      b.itemStatus !== 'paused' && (
                        <>
                          <span className={mutedText}>·</span>
                          <span className={mutedText}>{Math.round(b.progressPercent)}%</span>
                        </>
                      )}
                    {b.actualCostUsd > 0 && (
                      <>
                        <span className={mutedText}>·</span>
                        <span className={mutedText}>${b.actualCostUsd.toFixed(3)}</span>
                      </>
                    )}
                    {b.updatedAt > 0 && (
                      <>
                        <span className={mutedText}>·</span>
                        <span className={mutedText}>{formatShortDateTime(b.updatedAt)}</span>
                      </>
                    )}
                  </div>
                  <div className={cn('mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-0.5', mutedText)}>
                    <span
                      className={cn(
                        b.isCurrentBatch && !b.supersededByBatchId && !b.detachedReason
                          ? isDarkMode
                            ? 'text-emerald-300/90 font-medium'
                            : 'text-emerald-800 font-medium'
                          : undefined,
                      )}
                    >
                      {ownershipLabel}
                    </span>
                    {b.retriedWithWebSearch && (
                      <>
                        <span>·</span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1',
                            isDarkMode ? 'text-sky-300' : 'text-sky-700',
                          )}
                        >
                          <Globe className="w-2.5 h-2.5" />
                          <span>Retried w/ Search Grounding</span>
                        </span>
                      </>
                    )}
                    {b.jobId && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[10px]" title={b.jobId}>
                          {b.jobId.length > 22 ? `${b.jobId.slice(0, 18)}…` : b.jobId}
                        </span>
                      </>
                    )}
                  </div>
                  {contextLine && (
                    <p
                      className={cn(
                        'mt-0.5 text-[11px] leading-snug line-clamp-2',
                        b.error && b.itemStatus === 'failed'
                          ? isDarkMode
                            ? 'text-rose-300/90'
                            : 'text-rose-700'
                          : isDarkMode
                            ? 'text-[#ada295]'
                            : 'text-[#5b5349]',
                      )}
                    >
                      {contextLine}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const shellContent = isJobsOverviewOpen ? (
    <div
      className={cn(
        anchorEl
          ? 'relative w-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans min-h-0'
          : 'relative z-10 w-full max-w-5xl max-h-[min(90vh,var(--modal-safe-max-h))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans',
        surfaceBg,
        isMaximized && 'modal-maximized-panel',
      )}
    >
      {/* Combined Import Status & History Header */}
      <div
        className={cn(
          'px-3 sm:px-5 py-2.5 sm:py-3.5 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setIsJobsOverviewOpen(false);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
            }}
            className={cn(
              'h-9 sm:h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Queue</span>
            <span className="sm:hidden">Back</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-amber-500 shrink-0 hidden sm:block" />
              <h2
                id="import-queue-title"
                className="font-serif font-bold text-base sm:text-lg tracking-tight leading-none truncate"
              >
                Import Status &amp; History
              </h2>
            </div>
            <p className={cn('hidden sm:block text-[11px] mt-1 truncate', mutedText)}>
              Combined live status and complete history for batch and individual book imports
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ModalMaximizeButton
            isMaximized={isMaximized}
            onToggle={toggleMaximize}
            className={cn(
              'p-1.5 rounded-lg transition-colors',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          />
          <ModalCloseButton
            onClick={onClose}
            isDarkMode={isDarkMode}
            ariaLabel="Close Import Status & History"
          />
        </div>
      </div>

      {/* Combined Job Status & History Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 custom-scrollbar">
        <React.Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#8b7355]">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading Import Status &amp; History…</span>
            </div>
          }
        >
          <LazyImportJobsOverview
            isDarkMode={isDarkMode}
            onOpenBook={(importedId) => {
              onClose();
              onSelectNovel(importedId);
            }}
            onOpenInSingleImporter={(draft) => {
              setIsJobsOverviewOpen(false);
              setImporterDraft(draft);
              setIsImporterOpen(true);
            }}
            onOpenBatchControls={(mode) => {
              setIsJobsOverviewOpen(false);
              setBatchRunnerConfig({
                mode,
                items: [],
                attachToServerBatch: true,
              });
            }}
            onBookImported={async (record) => {
              await onBookImported?.(record);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
            }}
            onRefreshLibrary={onRefreshLibrary}
            onHeadlessStatusSync={(res) => {
              setHeadlessServerBatch(res.state);
              setHeadlessWorkerStatus(res);
              setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
            }}
          />
        </React.Suspense>
      </div>
    </div>
  ) : batchRunnerConfig ? (
    <div
      className={cn(
        anchorEl
          ? 'relative w-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans min-h-0'
          : 'relative z-10 w-full max-w-5xl max-h-[min(90vh,var(--modal-safe-max-h))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans',
        surfaceBg,
        isMaximized && 'modal-maximized-panel',
      )}
    >
      {/* Batch Runner Header */}
      <div
        className={cn(
          'px-3 sm:px-5 py-2.5 sm:py-3.5 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            title={
              isBatchRunning
                ? 'Return to Import Queue (the server background worker will keep running)'
                : 'Return to Import Queue'
            }
            onClick={() => {
              setBatchRunnerConfig(null);
              setSelectedImportIds(new Set());
              setSelectedReimportIds(new Set());
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
              if (isAdmin) {
                void fetchHeadlessImportStatus()
                  .then((res) => {
                    setHeadlessServerBatch(res.state);
                    setHeadlessWorkerStatus(res);
                    setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
                  })
                  .catch(() => {});
              }
            }}
            className={cn(
              'h-9 sm:h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer disabled:opacity-45',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Queue</span>
            <span className="sm:hidden">Back</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {batchRunnerConfig.mode === 'reimport' ? (
                <RefreshCw className="w-4 h-4 text-amber-500 shrink-0 hidden sm:block" />
              ) : (
                <Layers className="w-4 h-4 text-amber-500 shrink-0 hidden sm:block" />
              )}
              <h2
                id="import-queue-title"
                className="font-serif font-bold text-base sm:text-lg tracking-tight leading-none truncate"
              >
                {batchRunnerConfig.attachToServerBatch && batchRunnerConfig.items.length === 0
                  ? 'Headless Worker — Live View'
                  : batchRunnerConfig.mode === 'reimport'
                    ? 'Batch Reimport Queue'
                    : 'Batch Import Queue'}
              </h2>
            </div>
            <p className={cn('hidden sm:block text-[11px] mt-1 truncate', mutedText)}>
              {batchRunnerConfig.attachToServerBatch && batchRunnerConfig.items.length === 0
                ? 'Live server background worker status, checkpoints, logs & review approvals'
                : batchRunnerConfig.mode === 'reimport'
                  ? 'Sequential clean reimport with asset preservation, resumable S3 checkpoints & Firebase sync'
                  : 'Sequential archive discovery, source cleaning, S3 checkpoints & automatic or reviewed publish'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ModalMaximizeButton
            isMaximized={isMaximized}
            onToggle={toggleMaximize}
            className={cn(
              'p-1.5 rounded-lg transition-colors',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          />
          <ModalCloseButton
            onClick={onClose}
            isDarkMode={isDarkMode}
            ariaLabel="Close Batch Runner"
          />
        </div>
      </div>

      {/* Embedded Batch Import / Reimport Runner */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 custom-scrollbar">
        <React.Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#8b7355]">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading Batch Runner…</span>
            </div>
          }
        >
          <LazyBatchImportRunner
            mode={batchRunnerConfig.mode}
            initialItems={batchRunnerConfig.items}
            attachToServerBatch={Boolean(batchRunnerConfig.attachToServerBatch)}
            isDarkMode={isDarkMode}
            onRunningChange={setIsBatchRunning}
            onBatchCleared={() => {
              setHeadlessServerBatch(null);
            }}
            onBookImported={async (record) => {
              await onBookImported?.(record);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
            }}
            onOpenNovel={(importedId) => {
              onClose();
              onSelectNovel(importedId);
            }}
            onOpenInSingleImporter={(draft) => {
              setBatchRunnerConfig(null);
              setIsBatchRunning(false);
              setImporterDraft(draft);
              setIsImporterOpen(true);
            }}
          />
        </React.Suspense>
      </div>
    </div>
  ) : isImporterOpen ? (
    <div
      className={cn(
        anchorEl
          ? 'relative w-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans min-h-0'
          : 'relative z-10 w-full max-w-5xl max-h-[min(90vh,var(--modal-safe-max-h))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans',
        surfaceBg,
        isMaximized && 'modal-maximized-panel',
      )}
    >
      {/* Cloud Importer Header */}
      <div
        className={cn(
          'px-3 sm:px-5 py-2.5 sm:py-3.5 border-b flex items-center justify-between gap-2 sm:gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setIsImporterOpen(false);
              setImporterDraft(null);
              setFocusedImporterBook(null);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
              void refreshLiveWorkerData(true);
            }}
            className={cn(
              'h-9 sm:h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Queue</span>
            <span className="sm:hidden">Back</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-500 shrink-0 hidden sm:block" />
              <h2
                id="import-queue-title"
                className="font-serif font-bold text-base sm:text-lg tracking-tight leading-none truncate"
              >
                {focusedImporterBook?.isReimport
                  ? 'Reimport Book to Cloud'
                  : 'Import Book to Cloud'}
              </h2>
            </div>
            <p className={cn('hidden sm:block text-[11px] mt-1 truncate', mutedText)}>
              {focusedImporterBook?.title
                ? [focusedImporterBook.title, focusedImporterBook.author]
                    .filter(Boolean)
                    .join(' · ')
                : 'Find, upload, or adapt a single book and publish it to the library'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ModalMaximizeButton
            isMaximized={isMaximized}
            onToggle={toggleMaximize}
            className={cn(
              'p-1.5 rounded-lg transition-colors',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          />
          <ModalCloseButton
            onClick={onClose}
            isDarkMode={isDarkMode}
            ariaLabel="Close Import Book"
          />
        </div>
      </div>

      {/* Embedded Single-Book Cloud Importer */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 custom-scrollbar">
        <React.Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#8b7355]">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading Cloud Book Importer...</span>
            </div>
          }
        >
          <LazyBookImporterTab
            initialDraft={importerDraft}
            onClearInitialDraft={() => setImporterDraft(null)}
            onFocusedBookChange={setFocusedImporterBook}
            onBookImported={async (record) => {
              await onBookImported?.(record);
              await syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
              void refreshLiveWorkerData(true);
            }}
            onBookDeleted={async (deletedNovelId) => {
              await onBookDeleted?.(deletedNovelId);
              await syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
              void refreshLiveWorkerData(true);
            }}
            onOpenNovel={(importedId) => {
              onClose();
              onSelectNovel(importedId);
            }}
          />
        </React.Suspense>
      </div>
    </div>
  ) : (
    <div
      className={cn(
        anchorEl
          ? 'relative w-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans min-h-0'
          : 'relative z-10 w-full max-w-3xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans',
        surfaceBg,
        isMaximized && 'modal-maximized-panel',
      )}
    >
            {/* Header */}
            <div
              className={cn(
                'px-3 sm:px-5 py-2.5 sm:py-4 border-b flex flex-col gap-2.5 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              {/* Top Row: Title + Window Controls pinned at top-right */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ListPlus className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                    <h2
                      id="import-queue-title"
                      className="font-serif font-bold text-lg tracking-tight leading-none truncate"
                    >
                      Import Queue
                    </h2>
                    {isAdmin && (
                      <WorkerInstanceUtilizationBadge
                        status={headlessWorkerStatus}
                        isDarkMode={isDarkMode}
                        expanded={showInstanceBreakdown}
                        onToggleExpand={() => setShowInstanceBreakdown((v) => !v)}
                      />
                    )}
                  </div>
                  <p className={cn('text-xs mt-1 sm:mt-1.5 tabular-nums truncate', mutedText)}>
                    {counts.queued} queued
                    {counts.pinned > 0 ? ` (${counts.pinned} pinned)` : ''}
                    {' · '}
                    {counts.inProgress} in process
                    {' · '}
                    {counts.reimport} to reimport · {counts.imported} imported
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={isMaximized}
                    onToggle={toggleMaximize}
                    className={cn(
                      'p-1.5 rounded-lg transition-colors',
                      isDarkMode
                        ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                        : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
                    )}
                  />
                  <ModalCloseButton
                    onClick={onClose}
                    isDarkMode={isDarkMode}
                    ariaLabel="Close Import Queue"
                  />
                </div>
              </div>

              {isAdmin && showInstanceBreakdown && (
                <WorkerInstanceBreakdownStrip
                  status={headlessWorkerStatus}
                  isDarkMode={isDarkMode}
                  onWorkersRefreshed={(fresh) => {
                    setHeadlessServerBatch(fresh.state);
                    setHeadlessWorkerStatus(fresh);
                    setHeadlessActiveSingleJobIds(fresh.activeSingleJobIds || []);
                  }}
                />
              )}

              {/* Action Strip: Single-line swipeable rail on mobile, tidy wrap on larger screens */}
              <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5 sm:pb-0">
                {isAdmin && (() => {
                  const batch = headlessServerBatch;
                  const hasBatchItems = Boolean(batch?.batchId && batch.items.length > 0);
                  const completedCount = hasBatchItems
                    ? batch!.items.filter((i) => i.status === 'completed').length
                    : 0;
                  const reviewCount = hasBatchItems
                    ? batch!.items.filter((i) => i.status === 'awaiting_review').length
                    : 0;
                  const failedCount = hasBatchItems
                    ? batch!.items.filter((i) => i.status === 'failed').length
                    : 0;
                  const isBatchActive =
                    hasBatchItems &&
                    (batch!.status === 'running' || batch!.status === 'pausing');
                  const isBatchPausedOrReview =
                    hasBatchItems && (batch!.status === 'paused' || reviewCount > 0);
                  const isBatchFailed =
                    hasBatchItems &&
                    !isBatchActive &&
                    !isBatchPausedOrReview &&
                    (batch!.status === 'failed' || failedCount > 0);
                  const isBatchCompleted =
                    hasBatchItems &&
                    !isBatchActive &&
                    !isBatchPausedOrReview &&
                    !isBatchFailed &&
                    batch!.status === 'completed';
                  const singleJobId =
                    !hasBatchItems && headlessActiveSingleJobIds.length > 0
                      ? headlessActiveSingleJobIds[0]
                      : null;

                  const liveLabel = isBatchActive
                    ? `Live View (${completedCount}/${batch!.items.length})`
                    : reviewCount > 0
                      ? `Job Status · ${reviewCount} Review`
                      : isBatchPausedOrReview
                        ? `Job Status · Paused`
                        : isBatchFailed
                          ? `Job Status · ${failedCount || 1} Failed`
                          : isBatchCompleted
                            ? `Job Status · Done (${completedCount}/${batch!.items.length})`
                            : singleJobId
                              ? `Live View (${headlessActiveSingleJobIds.length} Job${headlessActiveSingleJobIds.length === 1 ? '' : 's'})`
                              : 'Job Status & History';

                  const buttonToneClass =
                    isBatchActive || Boolean(singleJobId)
                      ? isDarkMode
                        ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300 hover:bg-emerald-950/85'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                      : isBatchPausedOrReview
                        ? isDarkMode
                          ? 'bg-amber-950/50 border-amber-700/60 text-amber-300 hover:bg-amber-950/80'
                          : 'bg-[#d5bb90] border-amber-300 text-amber-800 hover:bg-amber-100'
                        : isBatchFailed
                          ? isDarkMode
                            ? 'bg-rose-950/45 border-rose-800/60 text-rose-300 hover:bg-rose-950/75'
                            : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                          : isDarkMode
                            ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                            : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]';

                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setIsJobsOverviewOpen(true);
                      }}
                      title="Open combined Import Status & History for all active, paused, review-gated, and completed batch and individual imports"
                      className={cn(
                        'h-9 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer',
                        buttonToneClass,
                      )}
                    >
                      {isBatchActive || Boolean(singleJobId) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Server className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{liveLabel}</span>
                    </Button>
                  );
                })()}
                {isAdmin && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setImporterDraft(null);
                      setIsImporterOpen(true);
                    }}
                    title="Open the Direct Cloud Book Importer (search archives, clean text, research adaptations, estimate costs & publish)"
                    className="h-9 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold bg-[#8b7355] hover:bg-[#735e44] text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>Import Book</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    isAddingGreatestBatch ||
                    nextGreatestCandidates.totalRemaining === 0
                  }
                  onClick={() => void handleAddNextGreatestBatch()}
                  title={
                    nextGreatestCandidates.totalRemaining === 0
                      ? 'All curated Greatest Books are already imported or queued'
                      : `Add the next ${nextGreatestCandidates.nextBatch.length} highest-rated books not yet imported or queued (${nextGreatestCandidates.totalRemaining} remaining)`
                  }
                  className={cn(
                    'h-9 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-medium gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                  )}
                >
                  {isAddingGreatestBatch ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                  ) : (
                    <ListPlus className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span className="hidden sm:inline">
                    {nextGreatestCandidates.totalRemaining === 0
                      ? 'All Greatest Added'
                      : `Next ${nextGreatestCandidates.nextBatch.length} Greatest`}
                  </span>
                  <span className="sm:hidden">
                    {nextGreatestCandidates.totalRemaining === 0
                      ? 'All Added'
                      : `+${nextGreatestCandidates.nextBatch.length} Greatest`}
                  </span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFeedbackError(null);
                    setIsAddFormOpen((prev) => !prev);
                  }}
                  className="h-9 sm:h-8 px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAddFormOpen ? (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>Done</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Book</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Guest Cloud-Sync Notice (subtle, non-intrusive) */}
            {!user && (
              <div
                className={cn(
                  'px-5 py-2 border-b flex items-center justify-between gap-3 text-xs shrink-0',
                  isDarkMode
                    ? 'bg-[#1c1814] border-[#2a241e] text-[#bfb5a8]'
                    : 'bg-[#f6f2ea] border-[#e6e0d5] text-[#524a40]',
                )}
              >
                <span>
                  Viewing the shared queue. Sign in to sync new additions across devices.
                </span>
                <button
                  type="button"
                  onClick={onLogin}
                  className={cn(
                    'inline-flex items-center gap-1.5 font-semibold whitespace-nowrap shrink-0 underline-offset-4 hover:underline cursor-pointer',
                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                  )}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in</span>
                </button>
              </div>
            )}

            {/* Collapsible Zero-Input Book Search & Pick Drawer */}
            <QueueAddBookDrawer
              isOpen={isAddFormOpen}
              prefersReducedMotion={prefersReducedMotion}
              isDarkMode={isDarkMode}
              subtleBg={subtleBg}
              mutedText={mutedText}
              inputClass={inputClass}
              addSearchInputRef={addSearchInputRef}
              addSearchQuery={addSearchQuery}
              setAddSearchQuery={setAddSearchQuery}
              isSearchingRemoteBooks={isSearchingRemoteBooks}
              addPickerCandidates={addPickerCandidates}
              catalogNovels={catalogNovels}
              items={items}
              addingCandidateKey={addingCandidateKey}
              handlePickBookToQueue={handlePickBookToQueue}
              onClose={onClose}
              onSelectNovel={onSelectNovel}
            />

            {/* Filter & Search Toolbar */}
            <div
              className={cn(
                'px-3 sm:px-5 py-2 sm:py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              {/* Status tabs: Queued, In Process, Reimport, Imported, Archived, By Author, By List */}
              <div
                role="tablist"
                aria-label="Switch import queue view"
                className={cn(
                  'flex sm:inline-flex items-center overflow-x-auto no-scrollbar sm:flex-wrap p-1 sm:p-0.5 rounded-lg border text-xs tabular-nums w-full sm:w-auto max-w-full',
                  isDarkMode
                    ? 'bg-[#110f0c] border-[#2c2620]'
                    : 'bg-[#f1ede5] border-[#dfd8cc]',
                )}
              >
                {(
                  [
                    { key: 'queued', label: 'Queued', count: counts.queued },
                    { key: 'in_progress', label: 'In Process', count: counts.inProgress },
                    { key: 'reimport', label: 'Reimport', count: counts.reimport },
                    { key: 'imported', label: 'Imported', count: counts.imported },
                    { key: 'archived', label: 'Archived', count: counts.archived },
                    { key: 'author', label: 'By Author', count: null },
                    { key: 'list', label: 'By List', count: null },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.key;
                  const showLivePulse =
                    tab.key === 'in_progress' && counts.activelyRunning > 0;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={cn(
                        'min-h-[34px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1',
                        active
                          ? isDarkMode
                            ? 'bg-[#26201a] text-[#ece6dd] shadow-xs'
                            : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                          : isDarkMode
                            ? 'text-[#9c9284] hover:text-[#ece6dd]'
                            : 'text-[#665e53] hover:text-[#241910]',
                      )}
                    >
                      {showLivePulse && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>{tab.label}</span>
                      {tab.count !== null && (
                        <span className="opacity-65">{tab.count}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Search (hidden in By Author / By List tabs, which have their own filters) */}
              {activeTab !== 'author' && activeTab !== 'list' && (
                <div className="relative w-full sm:w-56">
                  <Search
                    className={cn(
                      'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                      mutedText,
                    )}
                  />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      activeTab === 'archived'
                        ? 'Filter archived books...'
                        : 'Filter queue...'
                    }
                    aria-label={
                      activeTab === 'archived'
                        ? 'Filter archived books'
                        : 'Filter queued books'
                    }
                    className={cn(inputClass, 'pl-8 pr-7 h-9 sm:h-8')}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded cursor-pointer',
                        mutedText,
                      )}
                    >
                      <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Batch Confirmation Notice */}
            {feedbackNotice && (
              <div
                role="status"
                className={cn(
                  'px-5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0',
                  isDarkMode
                    ? 'bg-emerald-950/35 border-emerald-800/45 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900',
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                  <span>{feedbackNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setFeedbackNotice(null)}
                  className="p-0.5 cursor-pointer shrink-0"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Error Banner */}
            {(feedbackError || syncState.error) && (
              <div
                className={cn(
                  'px-5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0',
                  isDarkMode
                    ? 'bg-red-950/40 border-red-900/50 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-800',
                )}
              >
                <span>{feedbackError || syncState.error}</span>
                {feedbackError && (
                  <button
                    type="button"
                    onClick={() => setFeedbackError(null)}
                    className="p-0.5 cursor-pointer"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Modal Body: By Author Browser, By List Browser, Reimport Area, or Queue List */}
            {activeTab === 'author' ? (
              <ImportQueueAuthorBrowser
                novels={catalogNovels}
                queueItems={items}
                isDarkMode={isDarkMode}
                onSelectNovel={onSelectNovel}
                onCloseModal={onClose}
                onBatchAdded={handleAuthorBatchAdded}
                onError={(msg) => setFeedbackError(msg)}
              />
            ) : activeTab === 'list' ? (
              <ImportQueueListBrowser
                novels={catalogNovels}
                queueItems={items}
                isDarkMode={isDarkMode}
                onSelectNovel={onSelectNovel}
                onCloseModal={onClose}
                onBatchAdded={handleListBatchAdded}
                onError={(msg) => setFeedbackError(msg)}
              />
            ) : activeTab === 'reimport' ? (
              <QueueReimportTab
                isDarkMode={isDarkMode}
                isAdmin={isAdmin}
                subtleBg={subtleBg}
                mutedText={mutedText}
                inputClass={inputClass}
                searchQuery={searchQuery}
                reimportEntries={reimportEntries}
                filteredReimportEntries={filteredReimportEntries}
                reimportSeverityFilter={reimportSeverityFilter}
                setReimportSeverityFilter={setReimportSeverityFilter}
                isReimportAddOpen={isReimportAddOpen}
                setIsReimportAddOpen={setIsReimportAddOpen}
                reimportAddQuery={reimportAddQuery}
                setReimportAddQuery={setReimportAddQuery}
                reimportAddCandidates={reimportAddCandidates}
                busyReimportId={busyReimportId}
                handleAddBookToReimport={handleAddBookToReimport}
                selectableReimportEntries={selectableReimportEntries}
                selectedReimportEntries={selectedReimportEntries}
                pendingReimportVisibleEntries={pendingReimportVisibleEntries}
                selectedReimportIds={selectedReimportIds}
                setSelectedReimportIds={setSelectedReimportIds}
                selectTopReimportIds={selectTopReimportIds}
                toggleSelectReimportId={toggleSelectReimportId}
                confirmBatchRemoveReimport={confirmBatchRemoveReimport}
                setConfirmBatchRemoveReimport={setConfirmBatchRemoveReimport}
                isBatchRemovingReimport={isBatchRemovingReimport}
                handleBatchDismissReimport={handleBatchDismissReimport}
                handleLaunchBatchReimport={handleLaunchBatchReimport}
                handleLaunchReimport={handleLaunchReimport}
                confirmDismissReimportId={confirmDismissReimportId}
                setConfirmDismissReimportId={setConfirmDismissReimportId}
                handleDismissReimport={handleDismissReimport}
                renderAssociatedBatchesSublist={renderAssociatedBatchesSublist}
                onClose={onClose}
                onSelectNovel={onSelectNovel}
              />
            ) : (
              <QueueStatusListSection
                isDarkMode={isDarkMode}
                isAdmin={isAdmin}
                user={user}
                subtleBg={subtleBg}
                mutedText={mutedText}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                counts={counts}
                syncReady={syncState.ready}
                items={items}
                itemsWithMatch={itemsWithMatch}
                filteredEntries={filteredEntries}
                searchQuery={searchQuery}
                isAddFormOpen={isAddFormOpen}
                setIsAddFormOpen={setIsAddFormOpen}
                selectableImportedEntries={selectableImportedEntries}
                selectedImportedEntries={selectedImportedEntries}
                selectedImportedIds={selectedImportedIds}
                setSelectedImportedIds={setSelectedImportedIds}
                toggleSelectImportedId={toggleSelectImportedId}
                isRefreshingImported={isRefreshingImported}
                handleRefreshImportedQueue={handleRefreshImportedQueue}
                importedAssociatedCounts={importedAssociatedCounts}
                isArchivingAllAssociatedRecords={isArchivingAllAssociatedRecords}
                busyArchiveAssociatedId={busyArchiveAssociatedId}
                handleArchiveAssociatedRecords={handleArchiveAssociatedRecords}
                inProcessSubTab={inProcessSubTab}
                setInProcessSubTab={setInProcessSubTab}
                selectableInProcessEntries={selectableInProcessEntries}
                selectedInProcessEntries={selectedInProcessEntries}
                selectedInProcessIds={selectedInProcessIds}
                setSelectedInProcessIds={setSelectedInProcessIds}
                toggleSelectInProcessId={toggleSelectInProcessId}
                busyInProcessBatchAction={busyInProcessBatchAction}
                handleBatchPauseInProcess={handleBatchPauseInProcess}
                handleBatchResumeInProcess={handleBatchResumeInProcess}
                handleBatchMoveInProcessToReimport={handleBatchMoveInProcessToReimport}
                handleBatchReturnInProcessToQueued={handleBatchReturnInProcessToQueued}
                confirmDeleteDisableJobId={confirmDeleteDisableJobId}
                setConfirmDeleteDisableJobId={setConfirmDeleteDisableJobId}
                busyDeleteDisableJobId={busyDeleteDisableJobId}
                handleDeleteAndDisableJob={handleDeleteAndDisableJob}
                confirmBatchDeleteDisableInProcess={confirmBatchDeleteDisableInProcess}
                setConfirmBatchDeleteDisableInProcess={setConfirmBatchDeleteDisableInProcess}
                handleBatchDeleteAndDisableInProcess={handleBatchDeleteAndDisableInProcess}
                selectableQueuedEntries={selectableQueuedEntries}
                selectedQueuedEntries={selectedQueuedEntries}
                selectedDeletableQueuedEntries={selectedDeletableQueuedEntries}
                selectedImportIds={selectedImportIds}
                setSelectedImportIds={setSelectedImportIds}
                selectTopImportIds={selectTopImportIds}
                toggleSelectImportId={toggleSelectImportId}
                confirmBatchDeleteQueued={confirmBatchDeleteQueued}
                setConfirmBatchDeleteQueued={setConfirmBatchDeleteQueued}
                isBatchDeletingQueued={isBatchDeletingQueued}
                handleBatchDeleteQueued={handleBatchDeleteQueued}
                handleLaunchBatchImport={handleLaunchBatchImport}
                busyItemId={busyItemId}
                confirmDeleteId={confirmDeleteId}
                setConfirmDeleteId={setConfirmDeleteId}
                pendingReimportNovelIds={pendingReimportNovelIds}
                busyReimportId={busyReimportId}
                archivedNovelIdSet={archivedNovelIdSet}
                handleTogglePin={handleTogglePin}
                handleMoveToQueued={handleMoveToQueued}
                handleAddBookToReimport={handleAddBookToReimport}
                handleArchive={handleArchive}
                handleUnarchive={handleUnarchive}
                handleDelete={handleDelete}
                setImporterDraft={setImporterDraft}
                setIsImporterOpen={setIsImporterOpen}
                setIsJobsOverviewOpen={setIsJobsOverviewOpen}
                renderAssociatedBatchesSublist={renderAssociatedBatchesSublist}
                onClose={onClose}
                onSelectNovel={onSelectNovel}
              />
            )}
    </div>
  );

  if (anchorEl) {
    return (
      <AnimatePresence>
        {isOpen && (
          <AnchoredDropdownPortal
            isOpen={isOpen}
            anchorEl={anchorEl}
            onClose={onClose}
            preferredWidth={isExpandedPanelOpen ? 980 : 780}
            align={anchorAlign}
            maxHeightPx={isExpandedPanelOpen ? 820 : 700}
            isMaximized={isMaximized}
            ariaLabelledBy="import-queue-title"
          >
            {shellContent}
          </AnchoredDropdownPortal>
        )}
      </AnimatePresence>
    );
  }

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            'fixed inset-0 z-[220] flex items-center justify-center modal-safe-backdrop',
            isMaximized && 'modal-maximized-backdrop',
          )}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-queue-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
          />

          {/* Modal Shell */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            className={cn(
              'relative z-10 w-full flex flex-col min-h-0',
              isExpandedPanelOpen
                ? 'max-w-5xl max-h-[min(90vh,var(--modal-safe-max-h))]'
                : 'max-w-3xl max-h-[min(88vh,var(--modal-safe-max-h))]',
              isMaximized && 'modal-maximized-panel',
            )}
          >
            {shellContent}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};
