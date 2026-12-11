import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  BookMarked,
  Check,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Layers,
  ListPlus,
  Loader2,
  LogIn,
  Pin,
  Plus,
  RefreshCw,
  Search,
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
} from '../services/importQueueService';
import {
  getNextGreatestBooksCandidates,
  searchCuratedCatalogEntries,
} from '../services/importQueueSuggestions';
import {
  addBookToReimportQueue,
  archiveLibraryBook,
  fetchHeadlessImportStatus,
  fetchReimportQueueState,
  removeBookFromReimportQueue,
  searchBooksForImportQueue,
  unarchiveLibraryBook,
  type HeadlessWorkerStateDto,
  type QueueBookLookupResult,
  type ReimportQueueEntryDto,
} from '../services/importService';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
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
import type { BookImportDraft } from './BookImporterTab';
import type { ImportedCatalogRecord } from '../lib/dynamicCatalog';
import {
  canonicalizeBookTitle,
  deduplicateBookCandidates,
  extractAuthorSurname,
} from '../lib/bookSearchDedupe';
import {
  ensureAuxiliaryCatalogLoaded,
  subscribeCatalogHydration,
} from '../lib/catalogDataLoader';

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
  const [batchRunnerConfig, setBatchRunnerConfig] = useState<{
    mode: BatchImportMode;
    items: BatchQueueItem[];
    attachToServerBatch?: boolean;
  } | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [headlessServerBatch, setHeadlessServerBatch] = useState<HeadlessWorkerStateDto | null>(
    null,
  );
  const [headlessActiveSingleJobIds, setHeadlessActiveSingleJobIds] = useState<string[]>([]);
  const [selectedImportIds, setSelectedImportIds] = useState<Set<string>>(() => new Set());
  const [selectedReimportIds, setSelectedReimportIds] = useState<Set<string>>(() => new Set());
  const [items, setItems] = useState<ImportQueueItem[]>(() => getImportQueueItems());
  const [syncState, setSyncState] = useState(() => getImportQueueSyncState());
  const [activeTab, setActiveTab] = useState<'queued' | 'reimport' | 'imported' | 'author' | 'list'>('queued');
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
  const [reimportSeverityFilter, setReimportSeverityFilter] = useState<'all' | 'critical' | 'high' | 'short' | 'standard'>('all');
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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showArchivedImported, setShowArchivedImported] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const addSearchInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    }
    return () => {
      unsub();
      unsubCatalog();
    };
  }, [isOpen, isAdmin]);

  // Poll server headless worker status while Import Queue is open for admins
  useEffect(() => {
    if (!isOpen || !isAdmin || batchRunnerConfig || isJobsOverviewOpen) return;
    let active = true;
    const poll = () => {
      void fetchHeadlessImportStatus()
        .then((res) => {
          if (!active) return;
          setHeadlessServerBatch(res.state);
          setHeadlessActiveSingleJobIds(res.activeSingleJobIds || []);
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOpen, isAdmin, batchRunnerConfig, isJobsOverviewOpen]);

  useEffect(() => {
    if (!isOpen) {
      setIsImporterOpen(false);
      setIsJobsOverviewOpen(false);
      setImporterDraft(null);
      setBatchRunnerConfig(null);
      setIsBatchRunning(false);
      setSelectedImportIds(new Set());
      setSelectedReimportIds(new Set());
      setIsAddFormOpen(false);
      setIsReimportAddOpen(false);
      setReimportAddQuery('');
      setAddSearchQuery('');
      setRemoteBookResults([]);
      setConfirmDeleteId(null);
      setConfirmDismissReimportId(null);
      setShowArchivedImported(false);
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
    () => new Set(archivedNovelIds ?? []),
    [archivedNovelIds],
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

  const itemsWithMatch = useMemo(() => {
    const representedNovelIds = new Set<string>();
    const mapped = items.map((item) => {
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
      const reimportedAt = matchedNovel
        ? completedReimportByNovelId.get(matchedNovel.id) ?? null
        : null;
      return { item, matchedNovel, isImported, isArchived, reimportedAt };
    });

    // Ensure books completed via the Reimport Queue appear in the Imported list
    // even if they predated the Import Queue (no Firestore importQueue doc).
    for (const [novelId, reimportedAt] of completedReimportByNovelId.entries()) {
      if (representedNovelIds.has(novelId)) continue;
      const novel = novelsById.get(novelId);
      if (!novel) continue;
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
      mapped.push({
        item: syntheticItem,
        matchedNovel: novel,
        isImported: !isLibraryArchived,
        isArchived: isLibraryArchived,
        reimportedAt,
      });
    }

    return mapped;
  }, [items, catalogNovels, novelsById, archivedNovelIdSet, completedReimportByNovelId]);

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
        const score = novel
          ? getGreatestBooksScoreForBook({
              importedNovelId: novel.id,
              title: novel.title,
              author: novel.author,
            })
          : null;
        return { entry, novel, score };
      })
      .filter((x) => Boolean(x.novel))
      .sort((a, b) => {
        const sevDiff = severityOrder[a.entry.severity] - severityOrder[b.entry.severity];
        if (sevDiff !== 0) return sevDiff;
        const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
        return (a.novel?.title || '').localeCompare(b.novel?.title || '');
      });
  }, [reimportItems, novelsById]);

  const filteredReimportEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reimportEntries.filter(({ entry, novel }) => {
      if (reimportSeverityFilter === 'short') {
        if (entry.category !== 'Short Adaptation') return false;
      } else if (reimportSeverityFilter === 'standard') {
        if (entry.severity !== 'standard' || entry.category === 'Short Adaptation') return false;
      } else if (reimportSeverityFilter !== 'all' && entry.severity !== reimportSeverityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (novel?.title || '').toLowerCase().includes(q) ||
        (novel?.author || '').toLowerCase().includes(q) ||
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
    let pinned = 0;
    let imported = 0;
    let archived = 0;
    for (const entry of itemsWithMatch) {
      if (entry.isArchived) {
        archived += 1;
      } else if (entry.isImported) {
        imported += 1;
      } else {
        queued += 1;
        if (entry.item.pinned) pinned += 1;
      }
    }
    const reimport = reimportEntries.filter((e) => !e.entry.reimportedAt).length;
    return { queued, pinned, reimport, imported, archived };
  }, [itemsWithMatch, reimportEntries]);

  useEffect(() => {
    if (showArchivedImported && counts.archived === 0) {
      setShowArchivedImported(false);
    }
  }, [showArchivedImported, counts.archived]);

  const filteredEntries = useMemo(() => {
    if (activeTab === 'reimport' || activeTab === 'author' || activeTab === 'list') return [];
    const q = searchQuery.trim().toLowerCase();
    return itemsWithMatch
      .filter(({ item, isImported, isArchived }) => {
        if (activeTab === 'imported') {
          if (showArchivedImported ? !isArchived : !isImported) return false;
        } else {
          if (isImported || isArchived) return false;
        }
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.author.toLowerCase().includes(q) ||
          (item.genre || '').toLowerCase().includes(q) ||
          (item.year || '').toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        compareImportQueueItems(a.item, b.item, {
          aMatchedNovelId: a.matchedNovel?.id,
          bMatchedNovelId: b.matchedNovel?.id,
          deferHugoNebulaToBottom: activeTab !== 'imported',
          respectPinned: activeTab !== 'imported',
        }),
      );
  }, [itemsWithMatch, activeTab, showArchivedImported, searchQuery]);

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
        await archiveLibraryBook(matchedNovel.id);
        await onBookArchiveChanged?.(matchedNovel.id, true);
      }
      if (!item.id.startsWith('reimported_')) {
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
      if (matchedNovel) {
        await unarchiveLibraryBook(matchedNovel.id);
        await onBookArchiveChanged?.(matchedNovel.id, false);
      }
      if (item.status === 'archived' && !item.id.startsWith('reimported_')) {
        await unarchiveImportQueueItem(item.id);
      }
      setFeedbackNotice(
        matchedNovel
          ? `Restored "${item.title}" to the library.`
          : `Restored "${item.title}" to the Imported list.`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 5000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to restore archived book.',
      );
    } finally {
      setBusyItemId(null);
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

  const handleLaunchReimport = (entry: ReimportQueueEntryDto, novel: NovelMetadata) => {
    setImporterDraft({
      novelId: novel.id,
      isReimport: true,
      reimportReason: `${entry.category}: ${entry.reason}`,
      recommendedBookMode: entry.recommendedBookMode,
      title: novel.title,
      author: novel.author,
      translatedBy: novel.translatedBy,
      year: novel.year,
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
    });
    setIsImporterOpen(true);
  };

  const selectableQueuedEntries = useMemo(
    () =>
      activeTab === 'queued'
        ? filteredEntries.filter((e) => !e.isImported && !e.isArchived)
        : [],
    [activeTab, filteredEntries],
  );

  const selectedQueuedEntries = useMemo(
    () => selectableQueuedEntries.filter((e) => selectedImportIds.has(e.item.id)),
    [selectableQueuedEntries, selectedImportIds],
  );

  const selectableReimportEntries = useMemo(
    () =>
      filteredReimportEntries.filter(
        (e): e is typeof e & { novel: NovelMetadata } => Boolean(e.novel),
      ),
    [filteredReimportEntries],
  );

  const pendingReimportVisibleEntries = useMemo(
    () => selectableReimportEntries.filter((e) => !e.entry.reimportedAt),
    [selectableReimportEntries],
  );

  const selectedReimportEntries = useMemo(
    () => selectableReimportEntries.filter((e) => selectedReimportIds.has(e.novel.id)),
    [selectableReimportEntries, selectedReimportIds],
  );

  const toggleSelectImportId = (id: string) => {
    setSelectedImportIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectTopImportIds = (limit: number) => {
    setSelectedImportIds(
      new Set(selectableQueuedEntries.slice(0, limit).map((e) => e.item.id)),
    );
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

  const toggleSelectReimportId = (novelId: string) => {
    setSelectedReimportIds((prev) => {
      const next = new Set(prev);
      if (next.has(novelId)) next.delete(novelId);
      else next.add(novelId);
      return next;
    });
  };

  const selectTopReimportIds = (limit: number) => {
    const pool =
      pendingReimportVisibleEntries.length > 0
        ? pendingReimportVisibleEntries
        : selectableReimportEntries;
    setSelectedReimportIds(new Set(pool.slice(0, limit).map((e) => e.novel.id)));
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
    const batchItems = sourceEntries.map((e) =>
      buildBatchQueueItemFromReimport(e.entry, e.novel),
    );
    setIsImporterOpen(false);
    setImporterDraft(null);
    setBatchRunnerConfig({ mode: 'reimport', items: batchItems });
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
          'px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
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
              'h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Queue</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-amber-500 shrink-0" />
              <h2
                id="import-queue-title"
                className="font-serif font-bold text-base sm:text-lg tracking-tight leading-none truncate"
              >
                Import Status &amp; History
              </h2>
            </div>
            <p className={cn('text-[11px] mt-1 truncate', mutedText)}>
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Import Status & History"
            className={cn(
              'p-1.5 rounded-lg transition-colors cursor-pointer',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Combined Job Status & History Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 custom-scrollbar">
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
          'px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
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
              'h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer disabled:opacity-45',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Queue</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {batchRunnerConfig.mode === 'reimport' ? (
                <RefreshCw className="w-4 h-4 text-amber-500 shrink-0" />
              ) : (
                <Layers className="w-4 h-4 text-amber-500 shrink-0" />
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
            <p className={cn('text-[11px] mt-1 truncate', mutedText)}>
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Batch Runner"
            className={cn(
              'p-1.5 rounded-lg transition-colors cursor-pointer',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Embedded Batch Import / Reimport Runner */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 custom-scrollbar">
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
          'px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0',
          isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setIsImporterOpen(false);
              setImporterDraft(null);
            }}
            className={cn(
              'h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 shrink-0 cursor-pointer',
              isDarkMode
                ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Queue</span>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-500 shrink-0" />
              <h2
                id="import-queue-title"
                className="font-serif font-bold text-base sm:text-lg tracking-tight leading-none truncate"
              >
                Import Book to Cloud
              </h2>
            </div>
            <p className={cn('text-[11px] mt-1 truncate', mutedText)}>
              Multi-archive discovery, source cleaning, adaptation research, cost estimator &amp; S3 + Firebase publish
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Import Book"
            className={cn(
              'p-1.5 rounded-lg transition-colors cursor-pointer',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Embedded Cloud Book Importer */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 custom-scrollbar">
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
            onBookImported={async (record) => {
              await onBookImported?.(record);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
            }}
            onBookDeleted={async (deletedNovelId) => {
              await onBookDeleted?.(deletedNovelId);
              void syncImportQueueFromCloud({ force: true });
              refreshReimportQueue(true);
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
                'px-5 py-4 border-b flex items-start justify-between gap-4 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ListPlus className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                  <h2
                    id="import-queue-title"
                    className="font-serif font-bold text-lg tracking-tight leading-none"
                  >
                    Import Queue
                  </h2>
                </div>
                <p className={cn('text-xs mt-1.5 tabular-nums', mutedText)}>
                  {counts.queued} queued
                  {counts.pinned > 0 ? ` (${counts.pinned} pinned)` : ''}
                  {' · '}
                  {counts.reimport} to reimport · {counts.imported} imported
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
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
                        'h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer',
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
                    className="h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold bg-[#8b7355] hover:bg-[#735e44] text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
                    'h-8 px-2.5 sm:px-3 rounded-lg text-xs font-medium gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45',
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
                  className="h-8 px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Import Queue"
                  className={cn(
                    'p-1.5 rounded-lg transition-colors cursor-pointer',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                      : 'text-[#665e53] hover:text-[#241910] hover:bg-black/5',
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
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
                                  <span className="font-serif font-bold text-[13px] leading-snug truncate">
                                    {candidate.title}
                                  </span>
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
                'px-5 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              {/* Status tabs: Queued, Imported, By Author */}
              <div
                role="tablist"
                aria-label="Switch import queue view"
                className={cn(
                  'inline-flex items-center p-0.5 rounded-lg border text-xs tabular-nums self-start',
                  isDarkMode
                    ? 'bg-[#110f0c] border-[#2c2620]'
                    : 'bg-[#f1ede5] border-[#dfd8cc]',
                )}
              >
                {(
                  [
                    { key: 'queued', label: 'Queued', count: counts.queued },
                    { key: 'reimport', label: 'Reimport', count: counts.reimport },
                    { key: 'imported', label: 'Imported', count: counts.imported },
                    { key: 'author', label: 'By Author', count: null },
                    { key: 'list', label: 'By List', count: null },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={cn(
                        'px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer',
                        active
                          ? isDarkMode
                            ? 'bg-[#26201a] text-[#ece6dd] shadow-xs'
                            : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                          : isDarkMode
                            ? 'text-[#9c9284] hover:text-[#ece6dd]'
                            : 'text-[#665e53] hover:text-[#241910]',
                      )}
                    >
                      {tab.label}
                      {tab.count !== null && (
                        <>
                          {' '}
                          <span className="opacity-65">{tab.count}</span>
                        </>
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
                    placeholder="Filter queue..."
                    aria-label="Filter queued books"
                    className={cn(inputClass, 'pl-8 pr-7 h-8')}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                        mutedText,
                      )}
                    >
                      <X className="w-3 h-3" />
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
                    'px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
                    subtleBg,
                  )}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: `All (${reimportEntries.length})` },
                        {
                          key: 'critical',
                          label: `Broken / Truncated (${reimportEntries.filter((e) => e.entry.severity === 'critical').length})`,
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
                            'px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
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
                        'inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap',
                        isDarkMode ? 'text-amber-300 hover:text-amber-200' : 'text-amber-800 hover:text-amber-900',
                      )}
                    >
                      {isReimportAddOpen ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      <span>{isReimportAddOpen ? 'Close Picker' : 'Queue Library Book'}</span>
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
                              <span className="font-serif font-bold">{novel.title}</span>{' '}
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
                          setSelectedReimportIds(new Set(pool.map((e) => e.novel.id)));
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
                          onClick={() => setSelectedReimportIds(new Set())}
                          className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
                        >
                          Clear
                        </button>
                      )}
                    </div>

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
                )}

                <div className="flex-1 overflow-y-auto px-5 py-3">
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
                      {filteredReimportEntries.map(({ entry, novel, score }) => {
                        if (!novel) return null;
                        const isDone = Boolean(entry.reimportedAt);
                        const isBusy = busyReimportId === novel.id;
                        const isConfirmingDismiss = confirmDismissReimportId === novel.id;
                        const isSelected = selectedReimportIds.has(novel.id);
                        const severityColor =
                          entry.severity === 'critical'
                            ? isDarkMode
                              ? 'text-rose-400 font-semibold'
                              : 'text-rose-700 font-semibold'
                            : entry.severity === 'high'
                              ? isDarkMode
                                ? 'text-amber-300 font-semibold'
                                : 'text-amber-800 font-semibold'
                              : mutedText;

                        return (
                          <li key={novel.id} className="py-3.5 flex flex-col gap-2">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                {isAdmin && (
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSelectReimportId(novel.id)}
                                    aria-label={`Select ${novel.title} for batch reimport`}
                                    className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                                    <h3 className="font-serif font-bold text-[15px] leading-snug">
                                      {novel.title}
                                    </h3>
                                  {novel.year && (
                                    <span className={cn('text-xs tabular-nums', mutedText)}>
                                      {novel.year}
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
                                    {novel.author}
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
                                  {' · '}
                                  <span className="font-mono text-[11px]">{novel.id}</span>
                                </p>

                                <p
                                  className={cn(
                                    'text-xs mt-1.5 leading-relaxed',
                                    isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                                  )}
                                >
                                  {entry.reason}
                                </p>
                              </div>
                              </div>

                              <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                                {isAdmin && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleLaunchReimport(entry, novel)}
                                    title="Clean out existing datasets, stale assignments/audio, voice entry & search index, then import fresh"
                                    className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>{isDone ? 'Reimport Again' : 'Clean & Reimport'}</span>
                                  </Button>
                                )}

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

                                {isAdmin && (
                                  isConfirmingDismiss ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleDismissReimport(novel.id)}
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
                                      onClick={() => setConfirmDismissReimportId(novel.id)}
                                      disabled={isBusy}
                                      title="Dismiss from reimport list"
                                      aria-label={`Dismiss ${novel.title} from reimport list`}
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
              {activeTab === 'imported' && counts.archived > 0 && (
                <div
                  className={cn(
                    'px-5 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0',
                    subtleBg,
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowArchivedImported(false)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                        !showArchivedImported
                          ? isDarkMode
                            ? 'bg-[#2a231c] text-[#f5efe6]'
                            : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                          : mutedText,
                      )}
                    >
                      Active ({counts.imported})
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArchivedImported(true)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                        showArchivedImported
                          ? isDarkMode
                            ? 'bg-[#2a231c] text-[#f5efe6]'
                            : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                          : mutedText,
                      )}
                    >
                      Archived ({counts.archived})
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'queued' && isAdmin && selectableQueuedEntries.length > 0 && (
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
                      onClick={() =>
                        setSelectedImportIds(
                          new Set(selectableQueuedEntries.map((e) => e.item.id)),
                        )
                      }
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
                        onClick={() => setSelectedImportIds(new Set())}
                        className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
                      >
                        Clear
                      </button>
                    )}
                  </div>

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
                </div>
              )}

              <div className="flex-1 overflow-y-auto px-5 py-3">
              {!syncState.ready && items.length === 0 ? (
                <div className={cn('py-14 flex flex-col items-center justify-center gap-2 text-xs', mutedText)}>
                  <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                  <span>Loading import queue…</span>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="py-12 px-4 text-center max-w-md mx-auto">
                  <BookMarked className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                  <h3 className="font-serif font-bold text-base">
                    {items.length === 0
                      ? 'Your import queue is empty'
                      : searchQuery.trim()
                        ? 'No matching books in this tab'
                        : activeTab === 'imported'
                          ? showArchivedImported
                            ? 'No archived books'
                            : 'No imported books yet'
                          : 'No queued books remaining'}
                  </h3>
                  <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
                    {items.length === 0
                      ? 'Keep track of classic works, philosophy, and nonfiction you want to import into the Visual Library next.'
                      : searchQuery.trim()
                        ? 'Try clearing your search or switching tabs.'
                        : activeTab === 'imported'
                          ? showArchivedImported
                            ? 'Archived imported items appear here and can be restored anytime.'
                            : 'Books from the queue appear here automatically once they are imported into the library.'
                          : 'All queued books have been imported. Add a new book or check the Imported tab.'}
                  </p>
                  {(items.length === 0 || (activeTab === 'queued' && !searchQuery.trim())) && !isAddFormOpen && (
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
                  {filteredEntries.map(({ item, matchedNovel, isImported, isArchived, reimportedAt }) => {
                    const greatestBooksScore = getGreatestBooksScoreForBook({
                      importedNovelId: matchedNovel?.id ?? item.importedNovelId,
                      title: item.title,
                      author: item.author,
                    });
                    const safeHref = sanitizeSafeHttpUrl(item.sourceUrl);
                    const canModify = canModifyImportQueueItem(item, user);
                    const canDelete = canDeleteImportQueueItem(item, user);
                    const canArchive = canArchiveImportQueueItem(item, user);
                    const isPinned = Boolean(item.pinned && !isImported && !isArchived);
                    const isBusy = busyItemId === item.id;
                    const isConfirmingDelete = confirmDeleteId === item.id;
                    const isPendingReimport = Boolean(
                      matchedNovel && pendingReimportNovelIds.has(matchedNovel.id),
                    );
                    const isBusyReimport = Boolean(
                      matchedNovel && busyReimportId === matchedNovel.id,
                    );

                    const statusColorClass = isArchived
                      ? mutedText
                      : isImported
                        ? isDarkMode
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : mutedText;

                    const priorityColorClass =
                      item.priority === 'high'
                        ? isDarkMode
                          ? 'text-amber-300 font-semibold'
                          : 'text-amber-800 font-semibold'
                        : mutedText;

                    const canBatchSelect = activeTab === 'queued' && isAdmin && !isImported && !isArchived;
                    const isSelectedForImport = canBatchSelect && selectedImportIds.has(item.id);

                    return (
                      <li key={item.id} className="py-3.5 flex flex-col gap-2">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            {canBatchSelect && (
                              <input
                                type="checkbox"
                                checked={isSelectedForImport}
                                onChange={() => toggleSelectImportId(item.id)}
                                aria-label={`Select ${item.title} for batch import`}
                                className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                                <h3 className="font-serif font-bold text-[15px] leading-snug">
                                  {item.title}
                                </h3>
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
                              {' · '}
                              <span className={priorityColorClass}>
                                {PRIORITY_LABELS[item.priority]}
                              </span>
                              {' · '}
                              <span className={cn('font-medium', statusColorClass)}>
                                {isArchived
                                  ? 'Archived'
                                  : isImported
                                    ? reimportedAt
                                      ? 'Reimported'
                                      : 'Imported'
                                    : 'Queued'}
                              </span>
                              {' · '}
                              <span>
                                {reimportedAt
                                  ? `Reimported ${formatAddedDate(Date.parse(reimportedAt) || item.createdAt)}`
                                  : `Added ${formatAddedDate(item.createdAt)}`}
                              </span>
                              {item.localOnly && (
                                <>
                                  {' · '}
                                  <span>Local only</span>
                                </>
                              )}
                            </p>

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

                            {!isImported && !isArchived && canModify && (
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

                            {!isImported && !isArchived && isAdmin && (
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

                            {activeTab === 'imported' ? (
                              <>
                                {isAdmin && matchedNovel && (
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

                                {(matchedNovel ? isAdmin : canArchive) && (
                                  isArchived ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isBusy}
                                      onClick={() => void handleUnarchive(item, matchedNovel)}
                                      title="Restore book to the library"
                                      aria-label={`Restore ${item.title} to the library`}
                                      className={cn(
                                        'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                        isDarkMode
                                          ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                          : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                                      )}
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <ArchiveRestore className="w-3 h-3" />
                                      )}
                                      <span>Restore</span>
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
                              canDelete && (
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
