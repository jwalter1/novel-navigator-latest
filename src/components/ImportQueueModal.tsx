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
  unarchiveLibraryBook,
  type ClientImportJobSnapshot,
  type HeadlessBatchHistoryEntryDto,
  type HeadlessBatchItemStateDto,
  type HeadlessErrorCategory,
  type HeadlessWorkerStateDto,
  type InProcessTargetDto,
  type QueueBookLookupResult,
  type ReimportQueueEntryDto,
} from '../services/importService';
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

const PRIORITY_LABELS: Record<ImportQueuePriority, string> = {
  high: 'High priority',
  normal: 'Normal',
  low: 'Low priority',
};

function formatAddedDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

function formatShortDateTime(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatShortBatchId(batchId: string): string {
  if (!batchId) return 'batch';
  return batchId.length > 18 ? `${batchId.slice(0, 14)}…` : batchId;
}

type InProcessSubTab =
  | 'all'
  | 'running'
  | 'paused'
  | 'source_not_found'
  | 'in_process_error';

type InProcessBucket = 'running' | 'paused' | 'source_not_found' | 'in_process_error';

interface BookBatchAssociation {
  batchId: string;
  mode: BatchImportMode;
  batchStatus: HeadlessWorkerStateDto['status'];
  itemId: string;
  jobId?: string;
  itemStatus: HeadlessBatchItemStateDto['status'];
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
  startedAt: number;
  updatedAt: number;
  isCurrentBatch: boolean;
}

interface BookPickerCandidate {
  key: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  priority: ImportQueuePriority;
  sourceUrl?: string;
  notes?: string;
  greatestBooksScore: number | null;
  isCurated: boolean;
}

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
    null | 'pause' | 'resume' | 'reimport' | 'queued'
  >(null);
  const [items, setItems] = useState<ImportQueueItem[]>(() => getImportQueueItems());
  const [syncState, setSyncState] = useState(() => getImportQueueSyncState());
  const [activeTab, setActiveTab] = useState<
    'queued' | 'in_progress' | 'reimport' | 'imported' | 'archived' | 'author' | 'list'
  >('queued');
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
  const [reimportSeverityFilter, setReimportSeverityFilter] = useState<
    'all' | 'error' | 'critical' | 'high' | 'short' | 'standard'
  >('all');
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
    type FailedHistoryRef = {
      batchId: string;
      item: HeadlessBatchHistoryEntryDto['items'][number];
    };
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

    type QueueEntryMatch = {
      item: ImportQueueItem;
      matchedNovel: NovelMetadata | null;
      isImported: boolean;
      isArchived: boolean;
      isMovedToReimport: boolean;
      isInProgress: boolean;
      isSyntheticInProgress: boolean;
      isReimportJob: boolean;
      reimportedAt: string | null;
      activeScratchJob: ClientImportJobSnapshot | null;
      activeBatchEntry: HeadlessBatchItemStateDto | null;
      failedHistoryRef: FailedHistoryRef | null;
      inProcessBucket: InProcessBucket | null;
      errorCategory: HeadlessErrorCategory | null;
      retriedWithWebSearch: boolean;
      associatedBatches: BookBatchAssociation[];
    };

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
      if (
        !job.isReimport &&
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
                  .then((res) => setHeadlessServerBatch(res.state))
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
                  <div className="flex items-center gap-2">
                    <ListPlus className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                    <h2
                      id="import-queue-title"
                      className="font-serif font-bold text-lg tracking-tight leading-none truncate"
                    >
                      Import Queue
                    </h2>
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
            <AnimatePresence initial={false}>
              {isAddFormOpen && (
                <motion.div
                  initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden shrink-0"
                >
                  <div
                    className={cn(
                      'px-5 py-3.5 border-b space-y-2.5',
                      subtleBg,
                    )}
                  >
                    <div className="relative flex items-center">
                      <Search
                        className={cn(
                          'w-3.5 h-3.5 absolute left-3 pointer-events-none',
                          mutedText,
                        )}
                      />
                      <Input
                        ref={addSearchInputRef}
                        type="text"
                        value={addSearchQuery}
                        onChange={(e) => setAddSearchQuery(e.target.value)}
                        placeholder="Search any book title or author, or pick a suggestion below…"
                        maxLength={140}
                        className={cn(inputClass, 'pl-8.5 pr-9 h-9 text-xs')}
                      />
                      {isSearchingRemoteBooks ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 absolute right-3" />
                      ) : (
                        addSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setAddSearchQuery('')}
                            aria-label="Clear book search"
                            className={cn(
                              'absolute right-2.5 p-0.5 rounded transition-colors cursor-pointer',
                              mutedText,
                              isDarkMode ? 'hover:text-white' : 'hover:text-black',
                            )}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className={cn('font-medium', mutedText)}>
                        {addSearchQuery.trim()
                          ? isSearchingRemoteBooks
                            ? 'Searching curated catalog & Open Library…'
                            : `${addPickerCandidates.length} ${addPickerCandidates.length === 1 ? 'title' : 'titles'} found — click to add`
                          : 'Top recommended titles — pick one directly or type to search any book'}
                      </span>
                    </div>

                    <div
                      className={cn(
                        'max-h-56 overflow-y-auto rounded-lg border divide-y custom-scrollbar',
                        isDarkMode
                          ? 'bg-[#12100d] border-[#2e2822] divide-[#231e19]'
                          : 'bg-[#decaa9] border-[#dfd7ca] divide-[#efeae0]',
                      )}
                    >
                      {addPickerCandidates.length === 0 ? (
                        <div className={cn('px-3.5 py-6 text-center text-xs', mutedText)}>
                          {isSearchingRemoteBooks
                            ? 'Looking up titles…'
                            : addSearchQuery.trim().length === 1
                              ? 'Type one more character to search Open Library…'
                              : 'No matching titles found. Try a different book title or author.'}
                        </div>
                      ) : (
                        addPickerCandidates.map((candidate) => {
                          const matchedInLibrary = findMatchingLibraryNovel(
                            candidate.title,
                            candidate.author,
                            catalogNovels,
                          );
                          const alreadyQueued = findDuplicateQueueItem(
                            candidate.title,
                            candidate.author,
                            items,
                          );
                          const isAddingThis = addingCandidateKey === candidate.key;

                          return (
                            <div
                              key={candidate.key}
                              className={cn(
                                'px-3 py-2 flex items-center justify-between gap-3 transition-colors',
                                isDarkMode
                                  ? 'hover:bg-[#1c1814]'
                                  : 'hover:bg-[#efe2cc]',
                              )}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-1.5 flex-wrap">
                                  <BookPremiseTooltip
                                    premise={resolveBookPremise({
                                      title: candidate.title,
                                      author: candidate.author,
                                      notes: candidate.notes,
                                      matchedNovel: matchedInLibrary,
                                    })}
                                    isDarkMode={isDarkMode}
                                  >
                                    <span className="font-serif font-bold text-[13px] leading-snug truncate">
                                      {candidate.title}
                                    </span>
                                  </BookPremiseTooltip>
                                  {candidate.year && (
                                    <span className={cn('text-[11px] tabular-nums shrink-0', mutedText)}>
                                      {candidate.year}
                                    </span>
                                  )}
                                </div>
                                <div className={cn('text-[11px] truncate', mutedText)}>
                                  <span className={isDarkMode ? 'text-[#cfc6ba]' : 'text-[#3c362e]'}>
                                    {candidate.author}
                                  </span>
                                  {candidate.greatestBooksScore !== null && (
                                    <>
                                      {' · '}
                                      <span
                                        className={cn(
                                          'font-semibold',
                                          isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                        )}
                                      >
                                        Greatest Books {candidate.greatestBooksScore}
                                      </span>
                                    </>
                                  )}
                                  {candidate.genre && (
                                    <>
                                      {' · '}
                                      <span>{candidate.genre}</span>
                                    </>
                                  )}
                                  {candidate.sourceUrl && (
                                    <>
                                      {' · '}
                                      <span>Public Domain</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="shrink-0">
                                {matchedInLibrary ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      onClose();
                                      onSelectNovel(matchedInLibrary.id);
                                    }}
                                    className={cn(
                                      'h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 cursor-pointer',
                                      isDarkMode
                                        ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60'
                                        : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100',
                                    )}
                                  >
                                    <span>In Library</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </Button>
                                ) : alreadyQueued ? (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 px-2.5 h-7 rounded-md text-[11px] font-medium',
                                      isDarkMode
                                        ? 'text-emerald-300 bg-emerald-950/30'
                                        : 'text-emerald-800 bg-emerald-50',
                                    )}
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>Queued</span>
                                  </span>
                                ) : (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={isAddingThis}
                                    onClick={() => void handlePickBookToQueue(candidate)}
                                    className="h-7 px-2.5 text-[11px] font-semibold rounded-md bg-amber-600 hover:bg-amber-700 text-white gap-1 cursor-pointer"
                                  >
                                    {isAddingThis ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Plus className="w-3 h-3" />
                                    )}
                                    <span>Add</span>
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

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
              <div className="flex-1 flex flex-col min-h-0">
                {/* Reimport Area Toolbar: Severity filters + Add Library Book */}
                <div
                  className={cn(
                    'px-3 sm:px-5 py-2 sm:py-2.5 border-b flex items-center justify-between gap-2 text-xs shrink-0',
                    subtleBg,
                  )}
                >
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap min-w-0 flex-1">
                    {(
                      [
                        { key: 'all', label: `All (${reimportEntries.length})` },
                        {
                          key: 'error',
                          label: `Error (${reimportEntries.filter((e) => e.entry.category === 'Error').length})`,
                        },
                        {
                          key: 'critical',
                          label: `Broken / Truncated (${reimportEntries.filter((e) => e.entry.severity === 'critical' && e.entry.category !== 'Error').length})`,
                        },
                        {
                          key: 'high',
                          label: `Missing Speakers (${reimportEntries.filter((e) => e.entry.severity === 'high').length})`,
                        },
                        {
                          key: 'short',
                          label: `Short Adaptations <20% (${reimportEntries.filter((e) => e.entry.category === 'Short Adaptation').length})`,
                        },
                        {
                          key: 'standard',
                          label: `Unchunked / Legacy (${reimportEntries.filter((e) => e.entry.severity === 'standard' && e.entry.category !== 'Short Adaptation').length})`,
                        },
                      ] as const
                    ).map((f) => {
                      const active = reimportSeverityFilter === f.key;
                      return (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setReimportSeverityFilter(f.key)}
                          className={cn(
                            'min-h-[32px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                            active
                              ? isDarkMode
                                ? 'bg-[#2a231c] text-[#f5efe6]'
                                : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                              : mutedText,
                          )}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setIsReimportAddOpen((v) => !v)}
                      className={cn(
                        'inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 pl-1',
                        isDarkMode ? 'text-amber-300 hover:text-amber-200' : 'text-amber-800 hover:text-amber-900',
                      )}
                    >
                      {isReimportAddOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span className="hidden sm:inline">{isReimportAddOpen ? 'Close Picker' : 'Queue Library Book'}</span>
                      <span className="sm:hidden">{isReimportAddOpen ? 'Close' : 'Add'}</span>
                    </button>
                  )}
                </div>

                {/* Optional Admin Picker to Queue Any Existing Library Book for Clean Reimport */}
                {isAdmin && isReimportAddOpen && (
                  <div
                    className={cn(
                      'px-5 py-3 border-b space-y-2 shrink-0',
                      isDarkMode ? 'bg-[#13100d] border-[#2a241e]' : 'bg-[#f8f5ee] border-[#e6e0d5]',
                    )}
                  >
                    <div className="relative flex items-center">
                      <Search className={cn('w-3.5 h-3.5 absolute left-2.5 pointer-events-none', mutedText)} />
                      <Input
                        type="text"
                        value={reimportAddQuery}
                        onChange={(e) => setReimportAddQuery(e.target.value)}
                        placeholder="Search any existing library book to queue for clean reimport…"
                        className={cn(inputClass, 'pl-8 pr-7 h-8')}
                      />
                      {reimportAddQuery && (
                        <button
                          type="button"
                          onClick={() => setReimportAddQuery('')}
                          aria-label="Clear library search"
                          className={cn('absolute right-2 p-0.5 cursor-pointer', mutedText)}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div
                      className={cn(
                        'max-h-40 overflow-y-auto rounded-lg border divide-y custom-scrollbar',
                        isDarkMode
                          ? 'bg-[#12100d] border-[#2e2822] divide-[#231e19]'
                          : 'bg-[#decaa9] border-[#dfd7ca] divide-[#efeae0]',
                      )}
                    >
                      {reimportAddCandidates.length === 0 ? (
                        <div className={cn('px-3 py-4 text-center text-xs', mutedText)}>
                          No matching library books outside the reimport list.
                        </div>
                      ) : (
                        reimportAddCandidates.map((novel) => (
                          <div
                            key={novel.id}
                            className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 truncate">
                              <BookPremiseTooltip
                                premise={resolveBookPremise({
                                  title: novel.title,
                                  author: novel.author,
                                  matchedNovel: novel,
                                })}
                                isDarkMode={isDarkMode}
                                className="inline"
                              >
                                <span className="font-serif font-bold">{novel.title}</span>
                              </BookPremiseTooltip>{' '}
                              <span className={mutedText}>· {novel.author}</span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyReimportId === novel.id}
                              onClick={() => void handleAddBookToReimport(novel)}
                              className="h-6.5 px-2 text-[11px] font-semibold rounded-md bg-amber-600 hover:bg-amber-700 text-white shrink-0 cursor-pointer"
                            >
                              {busyReimportId === novel.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                'Add'
                              )}
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Admin Batch Reimport Selection Toolbar */}
                {isAdmin && selectableReimportEntries.length > 0 && (
                  <div
                    className={cn(
                      'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
                      isDarkMode
                        ? 'bg-[#171410] border-[#2a241e]'
                        : 'bg-[#f8f5ee] border-[#e6e0d5]',
                    )}
                  >
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
                        {selectedReimportEntries.length > 0
                          ? `${selectedReimportEntries.length} selected`
                          : 'Batch select:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => selectTopReimportIds(3)}
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                          isDarkMode
                            ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                            : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                        )}
                      >
                        Top 3
                      </button>
                      <button
                        type="button"
                        onClick={() => selectTopReimportIds(5)}
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                          isDarkMode
                            ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                            : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                        )}
                      >
                        Top 5
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const pool =
                            pendingReimportVisibleEntries.length > 0
                              ? pendingReimportVisibleEntries
                              : selectableReimportEntries;
                          setSelectedReimportIds(new Set(pool.map((e) => e.entry.novelId)));
                        }}
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                          isDarkMode
                            ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                            : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                        )}
                      >
                        All ({pendingReimportVisibleEntries.length > 0 ? pendingReimportVisibleEntries.length : selectableReimportEntries.length})
                      </button>
                      {selectedReimportEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmBatchRemoveReimport(false);
                            setSelectedReimportIds(new Set());
                          }}
                          className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5">
                      {selectedReimportEntries.length > 0 &&
                        (confirmBatchRemoveReimport ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className={cn(
                                'text-[11px] font-medium whitespace-nowrap',
                                isDarkMode ? 'text-rose-300' : 'text-rose-700',
                              )}
                            >
                              Remove {selectedReimportEntries.length}?
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBatchRemovingReimport}
                              onClick={() => void handleBatchDismissReimport()}
                              className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-600 hover:bg-rose-700 text-white"
                            >
                              {isBatchRemovingReimport ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                              <span>Confirm</span>
                            </Button>
                            <button
                              type="button"
                              disabled={isBatchRemovingReimport}
                              onClick={() => setConfirmBatchRemoveReimport(false)}
                              className={cn(
                                'px-2 h-7 text-[11px] rounded-lg cursor-pointer hover:underline',
                                mutedText,
                              )}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBatchRemovingReimport}
                            onClick={() => setConfirmBatchRemoveReimport(true)}
                            className={cn(
                              'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                              isDarkMode
                                ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                                : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                            )}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove ({selectedReimportEntries.length})</span>
                          </Button>
                        ))}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleLaunchBatchReimport()}
                        className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                      >
                        <Layers className="w-3 h-3" />
                        <span>
                          {selectedReimportEntries.length > 0
                            ? `Batch Reimport (${selectedReimportEntries.length})`
                            : `Batch Reimport Top ${Math.min(5, pendingReimportVisibleEntries.length > 0 ? pendingReimportVisibleEntries.length : selectableReimportEntries.length)}`}
                        </span>
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
                  {filteredReimportEntries.length === 0 ? (
                    <div className="py-12 px-4 text-center max-w-md mx-auto">
                      <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500/80 mb-2.5" />
                      <h3 className="font-serif font-bold text-base">
                        {searchQuery.trim() || reimportSeverityFilter !== 'all'
                          ? 'No matching books in this filter'
                          : 'All books match the latest architecture'}
                      </h3>
                      <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
                        {searchQuery.trim() || reimportSeverityFilter !== 'all'
                          ? 'Try clearing your filter to view all queued reimports.'
                          : 'Reimporting a book cleans out its existing datasets, stale scene assignments, audio caches, voice entry, and search index rows before importing fresh.'}
                      </p>
                    </div>
                  ) : (
                    <ul className={cn('divide-y', isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]')}>
                      {filteredReimportEntries.map(
                        ({
                          entry,
                          novel,
                          displayTitle,
                          displayAuthor,
                          displayYear,
                          score,
                          associatedBatches,
                        }) => {
                        const rowId = entry.novelId;
                        const isDone = Boolean(entry.reimportedAt);
                        const isBusy = busyReimportId === rowId;
                        const isConfirmingDismiss = confirmDismissReimportId === rowId;
                        const isSelected = selectedReimportIds.has(rowId);
                        const severityColor =
                          entry.category === 'Error' || entry.severity === 'critical'
                            ? isDarkMode
                              ? 'text-rose-400 font-semibold'
                              : 'text-rose-700 font-semibold'
                            : entry.severity === 'high'
                              ? isDarkMode
                                ? 'text-amber-300 font-semibold'
                                : 'text-amber-800 font-semibold'
                              : mutedText;

                        return (
                          <li key={rowId} className="py-3.5 flex flex-col gap-2">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                {isAdmin && (
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSelectReimportId(rowId, e.shiftKey);
                                    }}
                                    onChange={() => {}}
                                    aria-label={`Select ${displayTitle} for batch actions`}
                                    className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                                    <BookPremiseTooltip
                                      premise={resolveBookPremise({
                                        title: displayTitle,
                                        author: displayAuthor,
                                        matchedNovel: novel,
                                      })}
                                      isDarkMode={isDarkMode}
                                    >
                                      <h3 className="font-serif font-bold text-[15px] leading-snug">
                                        {displayTitle}
                                      </h3>
                                    </BookPremiseTooltip>
                                    {displayYear && (
                                      <span className={cn('text-xs tabular-nums', mutedText)}>
                                        {displayYear}
                                      </span>
                                    )}
                                    {isDone && (
                                      <span
                                        className={cn(
                                          'text-[11px] font-semibold',
                                          isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
                                        )}
                                      >
                                        Reimported
                                      </span>
                                    )}
                                  </div>

                                  <p className={cn('text-xs mt-0.5 leading-relaxed tabular-nums', mutedText)}>
                                    <span className={isDarkMode ? 'text-[#d5ccc0]' : 'text-[#363029]'}>
                                      {displayAuthor}
                                    </span>
                                    {score !== null && (
                                      <>
                                        {' · '}
                                        <span
                                          className={cn(
                                            'font-semibold',
                                            isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                          )}
                                        >
                                          Greatest Books {score}
                                        </span>
                                      </>
                                    )}
                                    {' · '}
                                    <span className={severityColor}>{entry.category}</span>
                                    {entry.errorCategory === 'source_not_found' && (
                                      <>
                                        {' · '}
                                        <span
                                          className={cn(
                                            'font-medium',
                                            isDarkMode ? 'text-sky-300' : 'text-sky-700',
                                          )}
                                        >
                                          Search Grounding Auto-Enabled
                                        </span>
                                      </>
                                    )}
                                    {' · '}
                                    <span className="font-mono text-[11px]">{rowId}</span>
                                  </p>

                                  <p
                                    className={cn(
                                      'text-xs mt-1.5 leading-relaxed',
                                      isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                                    )}
                                  >
                                    {entry.reason}
                                  </p>

                                  {renderAssociatedBatchesSublist(`reimport_${rowId}`, associatedBatches)}
                                </div>
                              </div>

                              <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                                {isAdmin && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleLaunchReimport(entry, novel)}
                                    title={
                                      novel
                                        ? 'Clean out existing datasets, stale assignments/audio, voice entry & search index, then import fresh'
                                        : 'Open in Direct Cloud Book Importer to resolve and import'
                                    }
                                    className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>
                                      {novel
                                        ? isDone
                                          ? 'Reimport Again'
                                          : 'Clean & Reimport'
                                        : 'Import & Resolve'}
                                    </span>
                                  </Button>
                                )}

                                {novel && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      onClose();
                                      onSelectNovel(novel.id);
                                    }}
                                    className={cn(
                                      'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                      isDarkMode
                                        ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                        : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                                    )}
                                  >
                                    <span>Open</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </Button>
                                )}

                                {isAdmin && (
                                  isConfirmingDismiss ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleDismissReimport(rowId)}
                                        disabled={isBusy}
                                        className="h-7 px-2 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap cursor-pointer"
                                      >
                                        {isBusy ? 'Removing…' : 'Dismiss'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDismissReimportId(null)}
                                        className={cn('h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer', mutedText)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDismissReimportId(rowId)}
                                      disabled={isBusy}
                                      title="Dismiss from reimport list"
                                      aria-label={`Dismiss ${displayTitle} from reimport list`}
                                      className={cn(
                                        'p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40',
                                        isDarkMode
                                          ? 'text-[#9c9284] hover:text-red-400 hover:bg-red-950/40'
                                          : 'text-[#665e53] hover:text-red-700 hover:bg-red-50',
                                      )}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {activeTab === 'imported' && (() => {
                const allVisibleImportedSelected =
                  selectableImportedEntries.length > 0 &&
                  selectedImportedEntries.length === selectableImportedEntries.length;
                const bulkArchiveTargets =
                  selectedImportedEntries.length > 0
                    ? selectedImportedEntries
                    : selectableImportedEntries.length > 0
                      ? selectableImportedEntries
                      : itemsWithMatch.filter((e) => e.isImported && !e.isArchived);
                return (
                  <div
                    className={cn(
                      'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
                      subtleBg,
                    )}
                  >
                    <div className="flex items-center flex-wrap gap-1.5">
                      {isAdmin && counts.imported > 0 ? (
                        <>
                          <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
                            {selectedImportedEntries.length > 0
                              ? `${selectedImportedEntries.length} selected`
                              : 'Batch select:'}
                          </span>
                          <button
                            type="button"
                            disabled={selectableImportedEntries.length === 0}
                            onClick={() => {
                              if (allVisibleImportedSelected) {
                                setSelectedImportedIds(new Set());
                              } else {
                                setSelectedImportedIds(
                                  new Set(selectableImportedEntries.map((e) => e.item.id)),
                                );
                              }
                            }}
                            className={cn(
                              'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-40',
                              allVisibleImportedSelected
                                ? isDarkMode
                                  ? 'bg-amber-950/45 border border-amber-700/60 text-amber-200 hover:bg-amber-950/70'
                                  : 'bg-[#e6d5b8] border border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                                : isDarkMode
                                  ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                            )}
                          >
                            {allVisibleImportedSelected
                              ? `All Selected (${selectableImportedEntries.length})`
                              : `Select All (${selectableImportedEntries.length})`}
                          </button>
                          {selectedImportedEntries.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedImportedIds(new Set())}
                              className={cn(
                                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                                mutedText,
                                isDarkMode ? 'hover:bg-white/5' : 'hover:bg-black/5',
                              )}
                            >
                              Clear
                            </button>
                          )}
                          <span className={cn('hidden md:inline-flex items-center gap-1 text-[11px] ml-1', mutedText)}>
                            <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />
                            <span>Keeps active books in library &amp; Imported</span>
                          </span>
                        </>
                      ) : (
                        <span className={cn('inline-flex items-center gap-1.5 text-[11px]', mutedText)}>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                          <span>Completed imports ({counts.imported})</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 ml-auto">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isRefreshingImported}
                        onClick={() => void handleRefreshImportedQueue()}
                        title="Refresh imported queue, library metadata, and page counts from server"
                        aria-label="Refresh imported queue and page counts"
                        className={cn(
                          'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                          isDarkMode
                            ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                            : 'bg-[#decaa9] border-[#c4a77d] text-[#26211b] hover:bg-[#d5bd95]',
                        )}
                      >
                        <RefreshCw
                          className={cn(
                            'w-3 h-3',
                            isDarkMode ? 'text-amber-400' : 'text-[#7c4d12]',
                            isRefreshingImported && 'animate-spin',
                          )}
                        />
                        <span>{isRefreshingImported ? 'Refreshing…' : 'Refresh'}</span>
                      </Button>
                      {isAdmin && counts.imported > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            bulkArchiveTargets.length === 0 ||
                            isArchivingAllAssociatedRecords ||
                            Boolean(busyArchiveAssociatedId)
                          }
                          onClick={() => {
                            void handleArchiveAssociatedRecords(bulkArchiveTargets).then(() => {
                              setSelectedImportedIds(new Set());
                            });
                          }}
                          title="Archive any associated records in Queue, In Process, Reimport, or paused/failed/stopped jobs without archiving active books from the library or Imported list"
                          className={cn(
                            'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                            selectedImportedEntries.length > 0 || importedAssociatedCounts.total > 0
                              ? isDarkMode
                                ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/55'
                                : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                              : isDarkMode
                                ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                          )}
                        >
                          {isArchivingAllAssociatedRecords ? (
                            <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                          ) : (
                            <Layers className="w-3 h-3 text-amber-500" />
                          )}
                          <span>
                            {isArchivingAllAssociatedRecords
                              ? 'Archiving Records…'
                              : selectedImportedEntries.length > 0
                                ? `Archive Associated Records (${selectedImportedEntries.length} ${selectedImportedEntries.length === 1 ? 'book' : 'books'})`
                                : importedAssociatedCounts.total > 0
                                  ? `Archive Associated Records (${importedAssociatedCounts.total})`
                                  : 'Archive Associated Records'}
                          </span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {activeTab === 'archived' && counts.archived > 0 && (
                <div
                  className={cn(
                    'px-5 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0',
                    subtleBg,
                  )}
                >
                  <span className={cn('inline-flex items-center gap-1.5 text-[11px]', mutedText)}>
                    <Archive className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                    <span>
                      Archived books are hidden from the library while preserving all data, reading progress, and notes.
                    </span>
                  </span>
                </div>
              )}

              {activeTab === 'in_progress' && (
                <>
                  {/* In Process Sub-Tab Toolbar */}
                  <div
                    className={cn(
                      'px-3 sm:px-5 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0',
                      subtleBg,
                    )}
                  >
                    <div
                      role="tablist"
                      aria-label="Filter in-process books by status"
                      className="flex items-center overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 tabular-nums w-full"
                    >
                      {(
                        [
                          { key: 'all', label: `All (${counts.inProgress})` },
                          { key: 'running', label: `Running (${counts.inProcessRunning})` },
                          { key: 'paused', label: `Paused (${counts.inProcessPaused})` },
                          {
                            key: 'source_not_found',
                            label: `Source Not Found (${counts.inProcessSourceNotFound})`,
                          },
                          {
                            key: 'in_process_error',
                            label: `In-Process Error (${counts.inProcessError})`,
                          },
                        ] as const
                      ).map((sub) => {
                        const active = inProcessSubTab === sub.key;
                        return (
                          <button
                            key={sub.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => {
                              setInProcessSubTab(sub.key);
                              setSelectedInProcessIds(new Set());
                            }}
                            className={cn(
                              'min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1',
                              active
                                ? isDarkMode
                                  ? 'bg-[#2a231c] text-[#f5efe6]'
                                  : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                                : mutedText,
                            )}
                          >
                            {sub.key === 'running' && counts.inProcessRunning > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            {sub.key === 'source_not_found' && counts.inProcessSourceNotFound > 0 && (
                              <SearchX className="w-3 h-3 text-rose-400 shrink-0" />
                            )}
                            {sub.key === 'in_process_error' && counts.inProcessError > 0 && (
                              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                            )}
                            <span>{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Admin In Process Batch Selection & Actions Toolbar */}
                  {isAdmin && selectableInProcessEntries.length > 0 && (
                    <div
                      className={cn(
                        'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
                        isDarkMode
                          ? 'bg-[#171410] border-[#2a241e]'
                          : 'bg-[#f8f5ee] border-[#e6e0d5]',
                      )}
                    >
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
                          {selectedInProcessEntries.length > 0
                            ? `${selectedInProcessEntries.length} selected`
                            : 'Batch select:'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedInProcessIds(
                              new Set(selectableInProcessEntries.map((e) => e.item.id)),
                            )
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                            isDarkMode
                              ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                              : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                          )}
                        >
                          All ({selectableInProcessEntries.length})
                        </button>
                        {selectedInProcessEntries.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedInProcessIds(new Set())}
                            className={cn(
                              'px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline',
                              mutedText,
                            )}
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            selectedInProcessEntries.length === 0 ||
                            Boolean(busyInProcessBatchAction)
                          }
                          onClick={() => void handleBatchPauseInProcess()}
                          title="Pause selected running or queued in-process books"
                          className={cn(
                            'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                            isDarkMode
                              ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                              : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                          )}
                        >
                          {busyInProcessBatchAction === 'pause' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Pause className="w-3 h-3" />
                          )}
                          <span>Batch Pause</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            selectedInProcessEntries.length === 0 ||
                            Boolean(busyInProcessBatchAction)
                          }
                          onClick={() => void handleBatchResumeInProcess()}
                          title="Start selected books in a brand-new batch and detach them so prior batch runs can no longer manage them"
                          className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-45"
                        >
                          {busyInProcessBatchAction === 'resume' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>Batch Resume (New Batch)</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            selectedInProcessEntries.length === 0 ||
                            Boolean(busyInProcessBatchAction)
                          }
                          onClick={() => void handleBatchMoveInProcessToReimport()}
                          title="Move selected books to the Error category in the Reimport tab"
                          className={cn(
                            'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                            isDarkMode
                              ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                              : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                          )}
                        >
                          {busyInProcessBatchAction === 'reimport' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>Move to Reimport</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            selectedInProcessEntries.length === 0 ||
                            Boolean(busyInProcessBatchAction)
                          }
                          onClick={() => void handleBatchReturnInProcessToQueued()}
                          title="Detach from batches, discard incomplete scratch checkpoints, and return selected books to Queued"
                          className={cn(
                            'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                            isDarkMode
                              ? 'bg-[#1f1b17] border-[#352e27] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                              : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                          )}
                        >
                          {busyInProcessBatchAction === 'queued' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3 h-3" />
                          )}
                          <span>Return to Queued</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {activeTab === 'queued' && selectableQueuedEntries.length > 0 && (
                <div
                  className={cn(
                    'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
                    subtleBg,
                  )}
                >
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
                      {selectedQueuedEntries.length > 0
                        ? `${selectedQueuedEntries.length} selected`
                        : 'Batch select:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTopImportIds(3)}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                        isDarkMode
                          ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                          : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                      )}
                    >
                      Top 3
                    </button>
                    <button
                      type="button"
                      onClick={() => selectTopImportIds(5)}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                        isDarkMode
                          ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                          : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                      )}
                    >
                      Top 5
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmBatchDeleteQueued(false);
                        setSelectedImportIds(
                          new Set(selectableQueuedEntries.map((e) => e.item.id)),
                        );
                      }}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                        isDarkMode
                          ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                          : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                      )}
                    >
                      All ({selectableQueuedEntries.length})
                    </button>
                    {selectedQueuedEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmBatchDeleteQueued(false);
                          setSelectedImportIds(new Set());
                        }}
                        className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap gap-1.5">
                    {selectedDeletableQueuedEntries.length > 0 &&
                      (confirmBatchDeleteQueued ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={cn(
                              'text-[11px] font-medium whitespace-nowrap',
                              isDarkMode ? 'text-rose-300' : 'text-rose-700',
                            )}
                          >
                            Remove {selectedDeletableQueuedEntries.length}?
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBatchDeletingQueued}
                            onClick={() => void handleBatchDeleteQueued()}
                            className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-600 hover:bg-rose-700 text-white"
                          >
                            {isBatchDeletingQueued ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            <span>Confirm</span>
                          </Button>
                          <button
                            type="button"
                            disabled={isBatchDeletingQueued}
                            onClick={() => setConfirmBatchDeleteQueued(false)}
                            className={cn(
                              'px-2 h-7 text-[11px] rounded-lg cursor-pointer hover:underline',
                              mutedText,
                            )}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBatchDeletingQueued}
                          onClick={() => setConfirmBatchDeleteQueued(true)}
                          className={cn(
                            'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                            isDarkMode
                              ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                              : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                          )}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove ({selectedDeletableQueuedEntries.length})</span>
                        </Button>
                      ))}
                    {isAdmin && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleLaunchBatchImport()}
                        className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                      >
                        <Layers className="w-3 h-3" />
                        <span>
                          {selectedQueuedEntries.length > 0
                            ? `Batch Import (${selectedQueuedEntries.length})`
                            : `Batch Import Top ${Math.min(5, selectableQueuedEntries.length)}`}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
              {!syncState.ready && items.length === 0 ? (
                <div className={cn('py-14 flex flex-col items-center justify-center gap-2 text-xs', mutedText)}>
                  <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                  <span>Loading import queue…</span>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="py-12 px-4 text-center max-w-md mx-auto">
                  {activeTab === 'archived' ? (
                    <Archive className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                  ) : (
                    <BookMarked className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                  )}
                  <h3 className="font-serif font-bold text-base">
                    {activeTab === 'archived'
                      ? searchQuery.trim()
                        ? 'No matching archived books'
                        : 'No archived books'
                      : activeTab === 'in_progress'
                        ? searchQuery.trim()
                          ? 'No matching in-process books'
                          : 'No books currently in process'
                        : items.length === 0
                          ? 'Your import queue is empty'
                          : searchQuery.trim()
                            ? 'No matching books in this tab'
                            : activeTab === 'imported'
                              ? 'No imported books yet'
                              : 'No queued books remaining'}
                  </h3>
                  <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
                    {activeTab === 'archived'
                      ? searchQuery.trim()
                        ? 'Try clearing your search or switching tabs.'
                        : 'Archived books are hidden from the library while keeping all data and reading progress. Archive a book from Imported to see it here and unarchive it anytime.'
                      : activeTab === 'in_progress'
                        ? searchQuery.trim()
                          ? 'Try clearing your search or switching tabs.'
                          : 'Books move here automatically while being imported, paused, or awaiting pre-publish review, and move to Imported once published.'
                        : items.length === 0
                          ? 'Keep track of classic works, philosophy, and nonfiction you want to import into the Visual Library next.'
                          : searchQuery.trim()
                            ? 'Try clearing your search or switching tabs.'
                            : activeTab === 'imported'
                              ? 'Books from the queue appear here automatically once they are imported into the library.'
                              : 'All queued books have been started or imported. Add a new book or check In Process and Imported.'}
                  </p>
                  {((items.length === 0 && activeTab !== 'in_progress' && activeTab !== 'archived') ||
                    (activeTab === 'queued' && !searchQuery.trim())) &&
                    !isAddFormOpen && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setIsAddFormOpen(true)}
                      className="mt-4 h-8 px-4 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{items.length === 0 ? 'Add First Book' : 'Add Book'}</span>
                    </Button>
                  )}
                </div>
              ) : (
                <ul className={cn('divide-y', isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]')}>
                  {filteredEntries.map(
                    ({
                      item,
                      matchedNovel,
                      isImported,
                      isArchived,
                      isInProgress,
                      isSyntheticInProgress,
                      isReimportJob,
                      reimportedAt,
                      activeScratchJob,
                      activeBatchEntry,
                      failedHistoryRef,
                      inProcessBucket,
                      errorCategory,
                      retriedWithWebSearch,
                      associatedBatches,
                    }) => {
                    const greatestBooksScore = getGreatestBooksScoreForBook({
                      importedNovelId: matchedNovel?.id ?? item.importedNovelId,
                      title: item.title,
                      author: item.author,
                    });
                    const safeHref = sanitizeSafeHttpUrl(item.sourceUrl);
                    const canModify =
                      !isSyntheticInProgress && canModifyImportQueueItem(item, user);
                    const canDelete =
                      !isSyntheticInProgress && canDeleteImportQueueItem(item, user);
                    const canArchive =
                      !isSyntheticInProgress && canArchiveImportQueueItem(item, user);
                    const isPinned = Boolean(
                      item.pinned && !isImported && !isArchived && !isInProgress,
                    );
                    const isBusy = busyItemId === item.id;
                    const isConfirmingDelete = confirmDeleteId === item.id;
                    const isPendingReimport = Boolean(
                      matchedNovel && pendingReimportNovelIds.has(matchedNovel.id),
                    );
                    const isBusyReimport = Boolean(
                      matchedNovel && busyReimportId === matchedNovel.id,
                    );

                    const activeJobId =
                      activeScratchJob?.jobId ||
                      activeBatchEntry?.jobId ||
                      failedHistoryRef?.item.jobId ||
                      null;
                    const liveProgressPercent =
                      typeof activeScratchJob?.progressPercent === 'number'
                        ? activeScratchJob.progressPercent
                        : typeof activeBatchEntry?.progressPercent === 'number'
                          ? activeBatchEntry.progressPercent
                          : typeof failedHistoryRef?.item.progressPercent === 'number'
                            ? failedHistoryRef.item.progressPercent
                            : null;
                    const liveStageLabel =
                      activeScratchJob?.stageLabel ||
                      activeBatchEntry?.stageLabel ||
                      activeBatchEntry?.statusMessage ||
                      failedHistoryRef?.item.statusMessage ||
                      null;
                    const liveError =
                      activeScratchJob?.error ||
                      activeBatchEntry?.error ||
                      failedHistoryRef?.item.error ||
                      null;
                    const jobStatus = activeScratchJob?.status;
                    const batchStatus = activeBatchEntry?.status;
                    const isActivelyRunning = inProcessBucket === 'running';
                    const isAwaitingReview =
                      jobStatus === 'awaiting_review' || batchStatus === 'awaiting_review';
                    const isSourceNotFound = inProcessBucket === 'source_not_found';
                    const isInProcessError = inProcessBucket === 'in_process_error';
                    const isFailedDraft = isSourceNotFound || isInProcessError;
                    const isPausedDraft = !isActivelyRunning && !isFailedDraft && !isAwaitingReview;

                    const inProcessStatusLabel = isActivelyRunning
                      ? batchStatus === 'resolving' && !activeScratchJob
                        ? 'Resolving source…'
                        : batchStatus === 'pending' && !activeScratchJob
                          ? 'Queued in batch'
                          : liveProgressPercent !== null && liveProgressPercent > 0
                            ? `Running · ${Math.round(liveProgressPercent)}%`
                            : 'Running'
                      : isAwaitingReview
                        ? liveProgressPercent !== null && liveProgressPercent > 0
                          ? `Awaiting Review · ${Math.round(liveProgressPercent)}%`
                          : 'Awaiting Review'
                        : isSourceNotFound
                          ? 'Source Not Found'
                          : isInProcessError
                            ? 'In-Process Error'
                            : isPausedDraft
                              ? liveProgressPercent !== null && liveProgressPercent > 0
                                ? `Paused · ${Math.round(liveProgressPercent)}%`
                                : 'Paused'
                              : 'In Process';

                    const statusColorClass = isArchived
                      ? mutedText
                      : isImported
                        ? isDarkMode
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isInProgress
                          ? isFailedDraft
                            ? isDarkMode
                              ? 'text-rose-400'
                              : 'text-rose-700'
                            : isAwaitingReview
                              ? isDarkMode
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                              : isDarkMode
                                ? 'text-amber-300'
                                : 'text-amber-800'
                          : mutedText;

                    const priorityColorClass =
                      item.priority === 'high'
                        ? isDarkMode
                          ? 'text-amber-300 font-semibold'
                          : 'text-amber-800 font-semibold'
                        : mutedText;

                    const canBatchSelectQueued =
                      activeTab === 'queued' &&
                      !isImported &&
                      !isArchived &&
                      !isInProgress &&
                      (isAdmin || canDelete);
                    const canBatchSelectInProcess =
                      activeTab === 'in_progress' && isInProgress && isAdmin;
                    const canBatchSelectImported =
                      activeTab === 'imported' && isImported && !isArchived && isAdmin;
                    const showBatchCheckbox =
                      canBatchSelectQueued || canBatchSelectInProcess || canBatchSelectImported;
                    const isRowSelected = canBatchSelectQueued
                      ? selectedImportIds.has(item.id)
                      : canBatchSelectInProcess
                        ? selectedInProcessIds.has(item.id)
                        : canBatchSelectImported
                          ? selectedImportedIds.has(item.id)
                          : false;

                    return (
                      <li key={item.id} className="py-3.5 flex flex-col gap-2">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            {showBatchCheckbox && (
                              <input
                                type="checkbox"
                                checked={isRowSelected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (canBatchSelectQueued) {
                                    toggleSelectImportId(item.id, e.shiftKey);
                                  } else if (canBatchSelectInProcess) {
                                    toggleSelectInProcessId(item.id, e.shiftKey);
                                  } else if (canBatchSelectImported) {
                                    toggleSelectImportedId(item.id, e.shiftKey);
                                  }
                                }}
                                onChange={() => {}}
                                aria-label={`Select ${item.title} for batch actions`}
                                className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                                <BookPremiseTooltip
                                  premise={resolveBookPremise({
                                    title: item.title,
                                    author: item.author,
                                    notes: item.notes,
                                    matchedNovel,
                                    fallbackDescription:
                                      activeScratchJob?.reviewDraft?.shortOverview ||
                                      activeScratchJob?.reviewDraft?.description ||
                                      matchedNovel?.description,
                                  })}
                                  isDarkMode={isDarkMode}
                                >
                                  <h3 className="font-serif font-bold text-[15px] leading-snug">
                                    {item.title}
                                  </h3>
                                </BookPremiseTooltip>
                              {item.year && (
                                <span className={cn('text-xs tabular-nums', mutedText)}>
                                  {item.year}
                                </span>
                              )}
                            </div>

                            {/* Clean unboxed inline metadata separated by interpuncts */}
                            <p className={cn('text-xs mt-0.5 leading-relaxed tabular-nums', mutedText)}>
                              {isPinned && (
                                <>
                                  <span
                                    className={cn(
                                      'font-semibold',
                                      isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                    )}
                                  >
                                    Pinned
                                  </span>
                                  {' · '}
                                </>
                              )}
                              <span className={isDarkMode ? 'text-[#d5ccc0]' : 'text-[#363029]'}>
                                {item.author}
                              </span>
                              {greatestBooksScore !== null && (
                                <>
                                  {' · '}
                                  <span
                                    className={cn(
                                      'font-semibold',
                                      isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                    )}
                                    title="Greatest Books of All Time score (0–100)"
                                  >
                                    Greatest Books {greatestBooksScore}
                                  </span>
                                </>
                              )}
                              {item.genre && (
                                <>
                                  {' · '}
                                  <span>{item.genre}</span>
                                </>
                              )}
                              {!isSyntheticInProgress && !item.id.startsWith('archived_lib_') && (
                                <>
                                  {' · '}
                                  <span className={priorityColorClass}>
                                    {PRIORITY_LABELS[item.priority]}
                                  </span>
                                </>
                              )}
                              {isReimportJob && (
                                <>
                                  {' · '}
                                  <span
                                    className={cn(
                                      'font-medium',
                                      isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                    )}
                                  >
                                    Reimport
                                  </span>
                                </>
                              )}
                              {' · '}
                              <span className={cn('font-medium', statusColorClass)}>
                                {isArchived
                                  ? 'Archived'
                                  : isImported
                                    ? reimportedAt
                                      ? 'Reimported'
                                      : 'Imported'
                                    : isInProgress
                                      ? inProcessStatusLabel
                                      : 'Queued'}
                              </span>
                              {!item.id.startsWith('archived_lib_') && (
                                <>
                                  {' · '}
                                  <span>
                                    {reimportedAt
                                      ? `Reimported ${formatAddedDate(Date.parse(reimportedAt) || item.createdAt)}`
                                      : isSyntheticInProgress
                                        ? `Started ${formatAddedDate(item.createdAt)}`
                                        : `Added ${formatAddedDate(item.createdAt)}`}
                                  </span>
                                </>
                              )}
                              {item.localOnly && (
                                <>
                                  {' · '}
                                  <span>Local only</span>
                                </>
                              )}
                            </p>

                            {isInProgress && (liveStageLabel || liveError || retriedWithWebSearch || (liveProgressPercent !== null && liveProgressPercent > 0)) && (
                              <div className="mt-1.5 space-y-1">
                                {(liveStageLabel || liveError) && (
                                  <p
                                    className={cn(
                                      'text-[11px] leading-snug line-clamp-2',
                                      liveError && isFailedDraft
                                        ? isDarkMode
                                          ? 'text-rose-300'
                                          : 'text-rose-700'
                                        : mutedText,
                                    )}
                                  >
                                    {liveError && isFailedDraft ? liveError : liveStageLabel}
                                  </p>
                                )}
                                {retriedWithWebSearch && (
                                  <p
                                    className={cn(
                                      'inline-flex items-center gap-1 text-[11px]',
                                      isDarkMode ? 'text-sky-300' : 'text-sky-700',
                                    )}
                                  >
                                    <Globe className="w-3 h-3 shrink-0" />
                                    <span>Automatically retried with Google Search grounding</span>
                                  </p>
                                )}
                                {liveProgressPercent !== null && liveProgressPercent > 0 && (
                                  <div
                                    className={cn(
                                      'h-1 w-full max-w-sm rounded-full overflow-hidden',
                                      isDarkMode ? 'bg-[#2a241e]' : 'bg-[#e6dfd2]',
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        'h-full rounded-full transition-all duration-300',
                                        isFailedDraft
                                          ? 'bg-rose-500'
                                          : isAwaitingReview
                                            ? 'bg-emerald-500'
                                            : 'bg-amber-500',
                                      )}
                                      style={{
                                        width: `${Math.max(2, Math.min(100, Math.round(liveProgressPercent)))}%`,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            )}

                            {(() => {
                              const cleanedNote = cleanImportQueueNote(item.notes);
                              if (!cleanedNote) return null;
                              return (
                                <p
                                  className={cn(
                                    'text-xs mt-1.5 leading-relaxed line-clamp-2',
                                    isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                                  )}
                                >
                                  {cleanedNote}
                                </p>
                              );
                            })()}

                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] mt-1.5 underline-offset-4 hover:underline',
                                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                                )}
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate max-w-md">{safeHref}</span>
                              </a>
                            )}

                            {renderAssociatedBatchesSublist(
                              `queue_${item.id}`,
                              associatedBatches,
                              isInProgress,
                            )}
                          </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                            {matchedNovel && !isArchived && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  onClose();
                                  onSelectNovel(matchedNovel.id);
                                }}
                                className={cn(
                                  'h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                  isDarkMode
                                    ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60'
                                    : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100',
                                )}
                              >
                                <span>Open in Library</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </Button>
                            )}

                            {!isImported && !isArchived && !isInProgress && canModify && (
                              <button
                                type="button"
                                onClick={() => void handleTogglePin(item)}
                                disabled={isBusy}
                                aria-pressed={isPinned}
                                title={
                                  isPinned
                                    ? 'Pinned to beginning of queue — click to unpin'
                                    : 'Pin to beginning of queue'
                                }
                                aria-label={
                                  isPinned
                                    ? `Unpin ${item.title} from top of queue`
                                    : `Pin ${item.title} to beginning of queue`
                                }
                                className={cn(
                                  'p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-40',
                                  isPinned
                                    ? isDarkMode
                                      ? 'bg-amber-500/15 border-amber-500/45 text-amber-300 hover:bg-amber-500/25'
                                      : 'bg-[#d5bb90] border-amber-300 text-amber-800 hover:bg-amber-100'
                                    : isDarkMode
                                      ? 'border-transparent text-[#9c9284] hover:text-amber-300 hover:bg-white/5'
                                      : 'border-transparent text-[#665e53] hover:text-amber-800 hover:bg-black/5',
                                )}
                              >
                                <Pin
                                  className={cn(
                                    'w-3.5 h-3.5',
                                    isPinned && 'fill-current',
                                  )}
                                />
                              </button>
                            )}

                            {isInProgress && isAdmin && (
                              <>
                                {activeJobId && !isSourceNotFound ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      setImporterDraft({
                                        jobId: activeJobId,
                                        novelId: activeScratchJob?.novelId,
                                        isReimport: isReimportJob || undefined,
                                        title: item.title,
                                        author: item.author,
                                        year: item.year,
                                        queueItemId: isSyntheticInProgress ? undefined : item.id,
                                        autoEnableWebSearch:
                                          errorCategory === 'source_not_found' || undefined,
                                      });
                                      setIsImporterOpen(true);
                                    }}
                                    className={cn(
                                      'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer text-white',
                                      isAwaitingReview
                                        ? 'bg-emerald-600 hover:bg-emerald-700'
                                        : 'bg-[#8b7355] hover:bg-[#735e44]',
                                    )}
                                  >
                                    {isActivelyRunning ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Cloud className="w-3 h-3" />
                                    )}
                                    <span>
                                      {isAwaitingReview
                                        ? 'Review & Publish'
                                        : isPausedDraft || isFailedDraft
                                          ? 'Resume Import'
                                          : 'Open Importer'}
                                    </span>
                                  </Button>
                                ) : isSourceNotFound ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      const cleanedQueueNote = cleanImportQueueNote(item.notes);
                                      const preservedPremise =
                                        (isMeaningfulImportQueueNote(cleanedQueueNote)
                                          ? cleanedQueueNote
                                          : undefined) ??
                                        lookupGreatestBooksListPremise(item.title, item.author);
                                      setImporterDraft({
                                        novelId:
                                          activeScratchJob?.novelId ||
                                          activeBatchEntry?.item.novelId ||
                                          failedHistoryRef?.item.novelId,
                                        isReimport: isReimportJob || undefined,
                                        title: item.title,
                                        author: item.author,
                                        year: item.year,
                                        sourceUrl: item.sourceUrl || activeBatchEntry?.item.sourceUrl,
                                        wikidataId: item.wikidataId,
                                        openLibraryWorkId: item.openLibraryWorkId,
                                        shortOverview: preservedPremise,
                                        queueItemId: isSyntheticInProgress
                                          ? activeBatchEntry?.queueItemId ||
                                            activeBatchEntry?.item.queueItemId ||
                                            failedHistoryRef?.item.queueItemId
                                          : item.id,
                                        autoEnableWebSearch: true,
                                      });
                                      setIsImporterOpen(true);
                                    }}
                                    title="Open in Importer with Google Search grounding automatically enabled"
                                    className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                                  >
                                    <Globe className="w-3 h-3" />
                                    <span>Search w/ Grounding</span>
                                  </Button>
                                ) : activeBatchEntry ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => setIsJobsOverviewOpen(true)}
                                    className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                                  >
                                    <Server className="w-3 h-3" />
                                    <span>Live View</span>
                                  </Button>
                                ) : !isSyntheticInProgress ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      const cleanedQueueNote = cleanImportQueueNote(item.notes);
                                      const preservedPremise =
                                        (isMeaningfulImportQueueNote(cleanedQueueNote)
                                          ? cleanedQueueNote
                                          : undefined) ??
                                        lookupGreatestBooksListPremise(item.title, item.author);
                                      setImporterDraft({
                                        title: item.title,
                                        author: item.author,
                                        year: item.year,
                                        sourceUrl: item.sourceUrl,
                                        wikidataId: item.wikidataId,
                                        openLibraryWorkId: item.openLibraryWorkId,
                                        shortOverview: preservedPremise,
                                        queueItemId: item.id,
                                      });
                                      setIsImporterOpen(true);
                                    }}
                                    className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                                  >
                                    <Cloud className="w-3 h-3" />
                                    <span>Import Now</span>
                                  </Button>
                                ) : null}

                                {!isSyntheticInProgress &&
                                  !activeScratchJob &&
                                  !activeBatchEntry &&
                                  !failedHistoryRef && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() => void handleMoveToQueued(item)}
                                    title="Move back to Queued tab"
                                    className={cn(
                                      'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                      isDarkMode
                                        ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                        : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                    )}
                                  >
                                    {isBusy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <RotateCcw className="w-3 h-3" />
                                    )}
                                    <span>Move to Queued</span>
                                  </Button>
                                )}
                              </>
                            )}

                            {!isImported && !isArchived && !isInProgress && isAdmin && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  const cleanedQueueNote = cleanImportQueueNote(item.notes);
                                  const preservedPremise =
                                    (isMeaningfulImportQueueNote(cleanedQueueNote)
                                      ? cleanedQueueNote
                                      : undefined) ??
                                    lookupGreatestBooksListPremise(item.title, item.author);
                                  setImporterDraft({
                                    title: item.title,
                                    author: item.author,
                                    year: item.year,
                                    sourceUrl: item.sourceUrl,
                                    wikidataId: item.wikidataId,
                                    openLibraryWorkId: item.openLibraryWorkId,
                                    shortOverview: preservedPremise,
                                    queueItemId: item.id,
                                  });
                                  setIsImporterOpen(true);
                                }}
                                title="Analyze cost and import directly to S3 + Firebase"
                                className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                              >
                                <Cloud className="w-3 h-3" />
                                <span>Import Now</span>
                              </Button>
                            )}

                            {activeTab === 'imported' || activeTab === 'archived' ? (
                              <>
                                {activeTab === 'imported' && isAdmin && matchedNovel && (
                                  isPendingReimport ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setActiveTab('reimport')}
                                      title="Already in Reimport Queue — open Reimport tab"
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        isDarkMode
                                          ? 'bg-amber-950/30 border-amber-700/50 text-amber-300 hover:bg-amber-950/50'
                                          : 'bg-[#d5bb90] border-amber-300 text-amber-800 hover:bg-amber-100',
                                      )}
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>In Reimport</span>
                                    </Button>
                                  ) : (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isBusyReimport}
                                      onClick={() => void handleAddBookToReimport(matchedNovel)}
                                      title="Add to Reimport Queue"
                                      aria-label={`Add ${item.title} to reimport queue`}
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        isDarkMode
                                          ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                          : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                                      )}
                                    >
                                      {isBusyReimport ? (
                                        <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                                      ) : (
                                        <RefreshCw className="w-3 h-3 text-amber-500" />
                                      )}
                                      <span>Add to Reimport</span>
                                    </Button>
                                  )
                                )}

                                {activeTab === 'imported' && isAdmin && (() => {
                                  const assocCount =
                                    importedAssociatedCounts.byItemId.get(item.id) || 0;
                                  const isBusyAssoc =
                                    busyArchiveAssociatedId === item.id ||
                                    isArchivingAllAssociatedRecords;
                                  return (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isBusyAssoc || isBusy}
                                      onClick={() =>
                                        void handleArchiveAssociatedRecords(
                                          [{ item, matchedNovel }],
                                          { itemId: item.id, title: item.title },
                                        )
                                      }
                                      title="Archive any associated records in Queue, In Process, Reimport, or paused/failed/stopped jobs (keeps active book in library and Imported list)"
                                      aria-label={`Archive associated queue and job records for ${item.title}`}
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        assocCount > 0
                                          ? isDarkMode
                                            ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/55'
                                            : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                                          : isDarkMode
                                            ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                            : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                      )}
                                    >
                                      {busyArchiveAssociatedId === item.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                                      ) : (
                                        <Layers className="w-3 h-3 text-amber-500" />
                                      )}
                                      <span>
                                        {assocCount > 0
                                          ? `Archive Records (${assocCount})`
                                          : 'Archive Records'}
                                      </span>
                                    </Button>
                                  );
                                })()}

                                {((matchedNovel ||
                                  (item.importedNovelId &&
                                    archivedNovelIdSet.has(item.importedNovelId)))
                                  ? isAdmin
                                  : canArchive) && (
                                  isArchived ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isBusy}
                                      onClick={() => void handleUnarchive(item, matchedNovel)}
                                      title="Unarchive book and restore it to the library"
                                      aria-label={`Unarchive ${item.title}`}
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        isDarkMode
                                          ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/60'
                                          : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]',
                                      )}
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <ArchiveRestore className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                      )}
                                      <span>Unarchive</span>
                                    </Button>
                                  ) : (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isBusy}
                                      onClick={() => void handleArchive(item, matchedNovel)}
                                      title="Archive book (hides from library while keeping all data and progress)"
                                      aria-label={`Archive ${item.title}`}
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        isDarkMode
                                          ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                          : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                      )}
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Archive className="w-3 h-3" />
                                      )}
                                      <span>Archive</span>
                                    </Button>
                                  )
                                )}
                              </>
                            ) : (
                              canDelete && !isActivelyRunning && (
                                isConfirmingDelete ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleDelete(item)}
                                      disabled={isBusy}
                                      className="h-7 px-2 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap cursor-pointer"
                                    >
                                      {isBusy ? 'Removing…' : 'Remove'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className={cn(
                                        'h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer',
                                        mutedText,
                                      )}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    disabled={isBusy}
                                    title="Remove from queue"
                                    aria-label={`Remove ${item.title} from queue`}
                                    className={cn(
                                      'p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40',
                                      isDarkMode
                                        ? 'text-[#9c9284] hover:text-red-400 hover:bg-red-950/40'
                                        : 'text-[#665e53] hover:text-red-700 hover:bg-red-50',
                                    )}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              </div>
            </div>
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
