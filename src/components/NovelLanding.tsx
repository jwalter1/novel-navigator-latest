import React from 'react';
import { motion } from 'motion/react';
import { LogIn, ArrowLeft, ChevronRight, ChevronDown, ChevronUp, Pin, Search as SearchIcon, Sparkles, Loader2, Moon, Sun, Flame, Target, Clock, CheckCircle2, SlidersHorizontal, Highlighter, Bookmark as BookmarkIcon, BookOpen, BookOpenCheck, RotateCcw, Tag, Play, BarChart3, Users, UserRound, Network, List, LayoutGrid, Grid3x3, ListPlus, History, Image as ImageIcon, Share2, Check, Copy, X, ArrowUpDown, GripVertical, Calendar, Layers, Award, TrendingUp, Archive, WifiOff, HardDriveDownload, HelpCircle, Heart, Compass } from 'lucide-react';
import { useOfflineBooks, useOfflineMode } from '../hooks/useOfflineMode';
import { Novel, NovelMetadata, BookVersion } from '../types';
import type { AdminTab } from './AdminPanel';
import { User } from '../firebase';
import { isAdminUser } from '../services/adminUsersService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getCachedNovelData, getNovelData, prefetchNovelData, NOVELS_METADATA } from '../data/bookData';
import { cn } from '@/lib/utils';
import {
  getLandingProgressSummary,
  getLandingProgressSummarySync,
  LandingProgressSummary,
  subscribeToProgress,
  NovelStatus,
  ActiveReadingEditionInfo,
  markNovelComplete,
  resetProgress,
} from '../services/progressService';
import {
  formatPageCount,
  wordsToPages,
  getReadingGoalSummary,
  subscribeToReadingStats,
  ReadingGoalSummary,
} from '../services/readingStatsService';
import { getNovelBookPageCount } from '../data/novelPageCounts';
import { AuthorFilterDropdown } from './AuthorFilterDropdown';
import { SourceFilterDropdown, type SourceFacetCounts } from './SourceFilterDropdown';
import {
  ALL_NOVEL_SOURCE_KEYS,
  NOVEL_SOURCE_LABELS,
  getNovelSourceKey,
  type NovelSourceKey,
} from '../lib/novelSource';
import {
  getImportQueueItems,
  getQueuedBooksCount,
  subscribeToImportQueue,
  syncImportQueueFromCloud,
} from '../services/importQueueService';
import { archiveLibraryBook } from '../services/importService';
import {
  getReadingHistoryEntries,
  subscribeToReadingHistory,
  ReadingHistoryEntry,
} from '../services/readingHistoryService';
import {
  aggregateInterestSeeds,
  computeWantToReadRecommendations,
  dismissWantToReadRecommendation,
  fetchSemanticSeedRecommendations,
  getBookInterestEvents,
  getCachedSemanticSeedRecommendations,
  getDismissedWantToReadRecommendations,
  subscribeToBookInterest,
  type BookInterestEvent,
  type SemanticSeedRecommendation,
} from '../services/bookInterestService';
import {
  addBookToCustomShelf,
  clearCustomShelfBooks,
  createShelf,
  deleteShelf,
  getShelfStoreState,
  removeBookFromCustomShelf,
  reorderShelves,
  setPromptOnExitReading,
  setShelfHidden,
  subscribeToShelves,
  toggleBookInCustomShelf,
  type ShelfStoreState,
} from '../services/shelfService';
import { PWAInstallButton } from './PWAInstallButton';

import type { LibraryPassageJumpTarget, UnifiedSearchTab } from './LibrarySearchModal';
import type { BookChatSession, Bookmark, Highlight } from '../services/cacheService';
import type { QuoteSharePayload } from '../lib/quoteImageGenerator';
import type { ReadingSessionRecord } from '../services/readingSessionsService';
import {
  HEADER_SEARCH_TAB_LABELS,
  HEADER_SEARCH_TAB_PLACEHOLDERS,
  buildCoverPremiseTooltip,
  PUBLICATION_ERA_BUCKETS,
  parsePublicationYear,
  getNovelGenres,
  getPrimaryGenre,
  getPublicationEraBucket,
  GREATEST_BOOKS_SCORE_BUCKETS,
  getGreatestBooksScoreBucket,
  STATUS_GROUP_BUCKETS,
  formatLastReadLabel,
  type HoveredEntryContextTarget,
} from '../lib/novelLandingHelpers';
import {
  LOADED_LANDING_COVER_URLS,
  prewarmLandingCoverThumbnail,
  LandingCoverImage,
  CatalogNovelCard,
  CatalogNovelListItem,
  type CatalogCardHandlers,
  type CatalogNovelCardProps,
} from './CatalogNovelCards';
import { CatalogNovelCoverFlipCard } from './CatalogNovelCoverFlipCard';
import {
  GuestWalkthroughTour,
  GuestTourFloatingResumePill,
  getSavedGuestTourStep,
  hasGuestTourBeenDismissed,
  hasGuestTourPaused,
} from './landing/GuestWalkthroughTour';

import { lazyWithRetry } from '../lib/lazyWithRetry';

const GoalStreakModal = lazyWithRetry(() =>
  import('./GoalStreakModal').then((m) => ({ default: m.GoalStreakModal })),
);
const ImportQueueModal = lazyWithRetry(() =>
  import('./ImportQueueModal').then((m) => ({ default: m.ImportQueueModal })),
);
const LibrarySearchModal = lazyWithRetry(() =>
  import('./LibrarySearchModal').then((m) => ({ default: m.LibrarySearchModal })),
);
const TodayReadingTimeline = lazyWithRetry(() =>
  import('./ReadingTimeline').then((m) => ({ default: m.TodayReadingTimeline })),
);
import { CurrentlyReadingShelf, type ReadingShelfTab } from './landing/CurrentlyReadingShelf';
import { LandingActivityPopovers } from './landing/LandingActivityPopovers';
import { BookContextMenu } from './landing/BookContextMenu';
import { LanguageSelector } from './LanguageSelector';
import { useLanguage } from '../contexts/LanguageContext';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';
import { MiniAccumulationSparkline } from './MiniAccumulationSparkline';
import {
  useReadingAccumulationData,
  type ReadingAccumulationMetric,
} from '../lib/readingAccumulation';
import { SessionGoalTimerButton } from './SessionGoalTimer';
import { getGreatestBooksScore, compareByGreatestBooks } from '../data/greatestBooksScores';
import {
  getGreatestAuthorScore,
  compareAuthorsByGreatestScore,
} from '../data/greatestAuthorsScores';
import { getQuickBookOverview } from '../data/novelShortOverviews';
import { buildImportQueueNotesByNovelId } from '../services/importQueueService';
import { resolveBackendUrl, resolveDirectMediaUrl } from '../lib/platform';
import { applyCoverCacheVersion, resolveCoverThumbnail } from '../lib/resolutionUtils';
import {
  AvailableNovelsFilters,
  NovelGroupOption,
  NovelSortOption,
  NovelStatusFilterOption,
  loadAvailableNovelsFiltersLocal,
  saveAvailableNovelsFiltersLocal,
  sanitizeAvailableNovelsFilters,
} from '../services/settingsService';

// Pure helpers (bucketing, date labels, tooltip wrapping, passage context) and
// memoized card components live in ../lib/novelLandingHelpers and ./CatalogNovelCards.

interface NovelLandingProps {
  /** Whether the landing page is currently visible/active (false when kept warm in memory while reading). */
  isActive?: boolean;
  /** True during initial cold load before S3 catalog metadata finishes hydrating. */
  isCatalogLoading?: boolean;
  novels?: NovelMetadata[];
  onSelect: (id: string) => void;
  pinnedNovelIds?: string[];
  onTogglePin?: (id: string) => void;
  currentlyReadingNovelIds?: string[];
  onToggleCurrentlyReading?: (id: string) => void;
  onRemoveCurrentlyReading?: (id: string) => void;
  onClearCurrentlyReading?: () => void;
  onReorderCurrentlyReading?: (orderedIds: string[]) => void;
  currentlyReadingInitialized?: boolean;
  onSeedCurrentlyReading?: (ids: string[]) => void;
  wantToReadNovelIds?: string[];
  onToggleWantToRead?: (id: string) => void;
  onRemoveWantToRead?: (id: string) => void;
  onClearWantToRead?: () => void;
  onReorderWantToRead?: (orderedIds: string[]) => void;
  user: User | null;
  isAuthResolved?: boolean;
  onLogin: (anchorEl?: HTMLElement | null) => void;
  onLogout: () => void;
  onManageAccount?: (anchorEl?: HTMLElement | null) => void;
  onOpenAdmin: () => void;
  onOpenAdminForNovel?: (novelId: string, tab?: AdminTab) => void;
  onOpenCostDashboard?: () => void;
  onBookImported?: () => Promise<void> | void;
  onRefreshLibrary?: () => Promise<void> | void;
  coverRefreshVersion?: number;
  onBookDeleted?: (novelId: string) => Promise<void> | void;
  allCatalogNovels?: NovelMetadata[];
  archivedNovelIds?: string[];
  onBookArchiveChanged?: (novelId: string, archived: boolean) => Promise<void> | void;
  onBeginReading?: (novelId: string, version: BookVersion, viewMode?: 'visual' | 'stacked') => void;
  onOpenProgress?: (novelId: string) => void;
  onOpenDramatisPersonae?: (novelId: string) => void;
  onOpenRelationshipMap?: (novelId: string) => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onOpenBookmarks?: (anchorEl?: HTMLElement | null) => void;
  onOpenBookmarksForNovel?: (novelId: string, tab: 'bookmarks' | 'highlights') => void;
  onOpenSessionLog?: () => void;
  onOpenReadingHistory?: (anchorEl?: HTMLElement | null) => void;
  onOpenLibrarySearch?: (initialQuery?: string) => void;
  onOpenOfflineLibrary?: () => void;
  onJumpToPassage?: (target: LibraryPassageJumpTarget) => void;
  onSelectSession?: (session: ReadingSessionRecord) => void;
  onSelectCharacterFromSearch?: (novelId: string, characterId: string) => void;
  onSelectHighlightFromSearch?: (highlight: Highlight) => void;
  onSelectBookmarkFromSearch?: (bookmark: Bookmark) => void;
  onSelectChatFromSearch?: (session: BookChatSession) => void;
  onShareQuoteImage?: (payload: QuoteSharePayload) => void;
  highlights?: Highlight[];
  bookmarks?: Bookmark[];
  isBookmarksOpen?: boolean;
  isReadingHistoryOpen?: boolean;
  isAuthModalOpen?: boolean;
  bookmarksCount?: number;
  highlightsCount?: number;
  novelBookmarkCounts?: Record<string, number>;
  novelHighlightCounts?: Record<string, number>;
  readerViewMode?: 'visual' | 'stacked';
  availableNovelsFilters?: AvailableNovelsFilters;
  onChangeAvailableNovelsFilters?: (
    updater: AvailableNovelsFilters | ((prev: AvailableNovelsFilters) => AvailableNovelsFilters)
  ) => void;
}

// Date formatting and passage context helpers imported from ../lib/novelLandingHelpers

const EMPTY_STRING_ARRAY: string[] = [];

export const NovelLanding: React.FC<NovelLandingProps> = React.memo(function NovelLanding({
  isActive = true,
  isCatalogLoading = false,
  novels = NOVELS_METADATA, 
  onSelect, 
  pinnedNovelIds = EMPTY_STRING_ARRAY, 
  onTogglePin, 
  currentlyReadingNovelIds = EMPTY_STRING_ARRAY,
  onToggleCurrentlyReading,
  onRemoveCurrentlyReading,
  onClearCurrentlyReading,
  onReorderCurrentlyReading,
  currentlyReadingInitialized = true,
  onSeedCurrentlyReading,
  wantToReadNovelIds = EMPTY_STRING_ARRAY,
  onToggleWantToRead,
  onRemoveWantToRead,
  onClearWantToRead,
  onReorderWantToRead: _onReorderWantToRead,
  user,
  isAuthResolved = true,
  onLogin, 
  onLogout,
  onManageAccount,
  onOpenAdmin,
  onOpenAdminForNovel,
  onOpenCostDashboard,
  onBookImported,
  onRefreshLibrary,
  coverRefreshVersion = 0,
  onBookDeleted,
  allCatalogNovels,
  archivedNovelIds,
  onBookArchiveChanged,
  onBeginReading,
  onOpenProgress,
  onOpenDramatisPersonae,
  onOpenRelationshipMap,
  isDarkMode = true,
  onToggleDarkMode,
  onOpenBookmarks,
  onOpenBookmarksForNovel,
  onOpenSessionLog,
  onOpenReadingHistory,
  onOpenLibrarySearch,
  onOpenOfflineLibrary,
  onJumpToPassage,
  onSelectSession,
  onSelectCharacterFromSearch,
  onSelectHighlightFromSearch,
  onSelectBookmarkFromSearch,
  onSelectChatFromSearch,
  onShareQuoteImage,
  highlights,
  bookmarks,
  isBookmarksOpen = false,
  isReadingHistoryOpen = false,
  isAuthModalOpen = false,
  bookmarksCount = 0,
  highlightsCount = 0,
  novelBookmarkCounts,
  novelHighlightCounts,
  readerViewMode = 'stacked',
  availableNovelsFilters,
  onChangeAvailableNovelsFilters,
}: NovelLandingProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [headerSearchQuery, setHeaderSearchQuery] = React.useState('');
  const [headerSearchTab, setHeaderSearchTab] = React.useState<UnifiedSearchTab>('all');
  const [isHeaderSearchOpen, setIsHeaderSearchOpen] = React.useState(false);
  const headerSearchContainerRef = React.useRef<HTMLDivElement>(null);
  const headerSearchInputRef = React.useRef<HTMLInputElement>(null);
  const signInButtonRef = React.useRef<HTMLButtonElement>(null);
  const [isGuestTourOpen, setIsGuestTourOpen] = React.useState(false);
  const [isGuestTourPaused, setIsGuestTourPaused] = React.useState(false);
  const [guestTourStepIndex, setGuestTourStepIndex] = React.useState(0);
  const hasAutoTriggeredGuestTourRef = React.useRef(false);

  React.useEffect(() => {
    if (user || !isActive) {
      setIsGuestTourOpen(false);
      if (user) {
        setIsGuestTourPaused(false);
      }
      return;
    }
    if (isAuthModalOpen) {
      setIsGuestTourOpen(false);
      return;
    }
    if (!isAuthResolved || isCatalogLoading || hasAutoTriggeredGuestTourRef.current) {
      return;
    }
    hasAutoTriggeredGuestTourRef.current = true;
    if (hasGuestTourBeenDismissed()) {
      return;
    }
    if (hasGuestTourPaused()) {
      setGuestTourStepIndex(getSavedGuestTourStep());
      setIsGuestTourPaused(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setGuestTourStepIndex(0);
      setIsGuestTourOpen(true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [user, isActive, isAuthResolved, isAuthModalOpen, isCatalogLoading]);
  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  const [internalFilters, setInternalFilters] = React.useState<AvailableNovelsFilters>(() =>
    loadAvailableNovelsFiltersLocal(user?.uid ?? null)
  );

  React.useEffect(() => {
    if (!availableNovelsFilters) {
      setInternalFilters(loadAvailableNovelsFiltersLocal(user?.uid ?? null));
    }
  }, [availableNovelsFilters, user?.uid]);

  const activeFilters = availableNovelsFilters ?? internalFilters;
  const { statusFilter, selectedGenre, selectedAuthor, selectedSources, sortBy, groupBy } = activeFilters;

  const updateFilters = React.useCallback(
    (updater: (prev: AvailableNovelsFilters) => AvailableNovelsFilters) => {
      if (onChangeAvailableNovelsFilters) {
        onChangeAvailableNovelsFilters(updater);
        return;
      }
      setInternalFilters((prev) => {
        const next = sanitizeAvailableNovelsFilters(updater(prev));
        saveAvailableNovelsFiltersLocal(next, user?.uid ?? null);
        return next;
      });
    },
    [onChangeAvailableNovelsFilters, user?.uid],
  );

  const setStatusFilter = React.useCallback(
    (next: NovelStatusFilterOption) => {
      updateFilters((prev) => ({ ...prev, statusFilter: next }));
    },
    [updateFilters],
  );

  const setSelectedGenre = React.useCallback(
    (next: string | null | ((prev: string | null) => string | null)) => {
      updateFilters((prev) => ({
        ...prev,
        selectedGenre: typeof next === 'function' ? next(prev.selectedGenre) : next,
      }));
    },
    [updateFilters],
  );

  const setSelectedAuthor = React.useCallback(
    (next: string | null | ((prev: string | null) => string | null)) => {
      updateFilters((prev) => ({
        ...prev,
        selectedAuthor: typeof next === 'function' ? next(prev.selectedAuthor) : next,
      }));
    },
    [updateFilters],
  );

  const setSelectedSources = React.useCallback(
    (next: NovelSourceKey[]) => {
      updateFilters((prev) => ({ ...prev, selectedSources: next }));
    },
    [updateFilters],
  );

  const selectedSourcesKey = selectedSources.join(',');

  const setSortBy = React.useCallback(
    (next: NovelSortOption) => {
      updateFilters((prev) => ({ ...prev, sortBy: next }));
    },
    [updateFilters],
  );

  const setGroupBy = React.useCallback(
    (next: NovelGroupOption) => {
      updateFilters((prev) => ({ ...prev, groupBy: next }));
    },
    [updateFilters],
  );

  const clearAllAvailableNovelsFilters = React.useCallback(() => {
    setSearchQuery('');
    setSelectedGroupFilter(null);
    updateFilters((prev) => ({
      ...prev,
      statusFilter: 'all',
      selectedGenre: null,
      selectedAuthor: null,
      selectedSources: [],
      groupBy: 'none',
      sortBy: 'default',
    }));
  }, [updateFilters]);

  const [landingSummary, setLandingSummary] = React.useState<LandingProgressSummary>(
    () => getLandingProgressSummarySync(novels).summary,
  );
  const {
    totalPagesRead,
    completedNovelIds,
    novelStatuses,
    novelCompletions,
    novelPageProgress,
    novelLastOpened,
    novelActiveEdition,
  } = landingSummary;
  const INITIAL_VISIBLE_CARDS = 24;
  const VISIBLE_CARDS_BATCH = 24;
  const INITIAL_VISIBLE_GROUPS = 6;
  const VISIBLE_GROUPS_BATCH = 6;
  const GROUP_GRID_PREVIEW_COUNT = 3;
  const GROUP_LIST_PREVIEW_COUNT = 8;
  const GROUP_COVERS_PREVIEW_COUNT = 8;
  const GROUP_SMALL_COVERS_PREVIEW_COUNT = 12;
  const [visibleCardLimit, setVisibleCardLimit] = React.useState(INITIAL_VISIBLE_CARDS);
  const [visibleGroupLimit, setVisibleGroupLimit] = React.useState(INITIAL_VISIBLE_GROUPS);
  const [expandedGroupIds, setExpandedGroupIds] = React.useState<Record<string, boolean>>({});
  const [selectedGroupFilter, setSelectedGroupFilter] = React.useState<{
    id: string;
    label: string;
    subtitle?: string;
  } | null>(null);
  const availableNovelsHeaderRef = React.useRef<HTMLDivElement | null>(null);
  const [isAvailableNovelsSticky, setIsAvailableNovelsSticky] = React.useState(false);
  const [isMobileStickyFiltersOpen, setIsMobileStickyFiltersOpen] = React.useState(false);
  React.useEffect(() => {
    if (!isActive) {
      setIsAvailableNovelsSticky(false);
      setIsMobileStickyFiltersOpen(false);
      return;
    }
    const sentinelEl = availableNovelsHeaderRef.current;
    if (!sentinelEl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const stuck = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        setIsAvailableNovelsSticky(stuck);
        if (!stuck) {
          setIsMobileStickyFiltersOpen(false);
        }
      },
      { threshold: 0 },
    );
    observer.observe(sentinelEl);
    return () => observer.disconnect();
  }, [isActive]);
  const toggleGroupExpanded = React.useCallback((groupId: string) => {
    React.startTransition(() => {
      setExpandedGroupIds((prev) => ({
        ...prev,
        [groupId]: !prev[groupId],
      }));
    });
  }, []);
  React.useEffect(() => {
    setSelectedGroupFilter(null);
  }, [groupBy]);
  const handleToggleGroupFilter = React.useCallback(
    (group: { id: string; label: string; subtitle?: string }) => {
      React.startTransition(() => {
        setSelectedGroupFilter((prev) =>
          prev?.id === group.id
            ? null
            : { id: group.id, label: group.label, subtitle: group.subtitle },
        );
      });
      const headerEl = availableNovelsHeaderRef.current;
      if (headerEl) {
        const rect = headerEl.getBoundingClientRect();
        if (rect.top < 16) {
          headerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    },
    [],
  );
  const loadMoreSentinelRef = React.useRef<HTMLDivElement | null>(null);
  const [coverErrorIds, setCoverErrorIds] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => {
    if (!coverRefreshVersion) return;
    LOADED_LANDING_COVER_URLS.clear();
    setCoverErrorIds({});
  }, [coverRefreshVersion]);
  const [goalSummary, setGoalSummary] = React.useState<ReadingGoalSummary>(() => getReadingGoalSummary());
  const accumulationSeries = useReadingAccumulationData(user?.uid);
  const [isGoalDetailsOpen, setIsGoalDetailsOpen] = React.useState(false);
  const [goalModalAnchorEl, setGoalModalAnchorEl] = React.useState<HTMLElement | null>(null);
  const goalStatsButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const [goalModalInitialTab, setGoalModalInitialTab] = React.useState<'overview' | 'calendar' | 'timeline' | 'sessions' | 'goal'>('overview');
  const [goalModalInitialOverviewMode, setGoalModalInitialOverviewMode] = React.useState<'daily' | 'cumulative'>('daily');
  const [goalModalInitialMetric, setGoalModalInitialMetric] = React.useState<'pages' | 'time' | undefined>(undefined);
  const [streakPopoverAnchor, setStreakPopoverAnchor] = React.useState<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const streakPopoverRef = React.useRef<HTMLDivElement | null>(null);
  const streakCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const streakLastPointerTypeRef = React.useRef<string>('mouse');

  const [accumulationPopoverAnchor, setAccumulationPopoverAnchor] = React.useState<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const [accumulationPopoverMetric, setAccumulationPopoverMetric] =
    React.useState<ReadingAccumulationMetric>('pages');
  const accumulationPopoverRef = React.useRef<HTMLDivElement | null>(null);
  const accumulationCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const accumulationLastPointerTypeRef = React.useRef<string>('mouse');

  const [highlightsTooltipAnchor, setHighlightsTooltipAnchor] = React.useState<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const highlightsButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const highlightsTooltipRef = React.useRef<HTMLDivElement | null>(null);
  const highlightsCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightsLastPointerTypeRef = React.useRef<string>('mouse');

  const [historyTooltipAnchor, setHistoryTooltipAnchor] = React.useState<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const historyButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const historyTooltipRef = React.useRef<HTMLDivElement | null>(null);
  const historyCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyLastPointerTypeRef = React.useRef<string>('mouse');

  const [hoveredEntryContext, setHoveredEntryContext] =
    React.useState<HoveredEntryContextTarget | null>(null);
  const [contextNovelLoadVersion, setContextNovelLoadVersion] = React.useState(0);

  const novelLookupById = React.useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const n of allCatalogNovels || []) {
      map.set(n.id, n);
    }
    for (const n of novels) {
      map.set(n.id, n);
    }
    return map;
  }, [allCatalogNovels, novels]);

  React.useEffect(() => {
    setHoveredEntryContext((prev) => {
      if (!prev) return null;
      if (prev.source === 'highlights' && !highlightsTooltipAnchor) return null;
      if (prev.source === 'history' && !historyTooltipAnchor) return null;
      return prev;
    });
  }, [highlightsTooltipAnchor, historyTooltipAnchor]);

  React.useEffect(() => {
    if (!hoveredEntryContext) return;
    const { novelId, version } = hoveredEntryContext;
    if (getCachedNovelData(novelId, version)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getNovelData(novelId, version).then((loaded) => {
        if (!cancelled && loaded) {
          setContextNovelLoadVersion((v) => v + 1);
        }
      });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hoveredEntryContext?.novelId, hoveredEntryContext?.version]);

  const cancelStreakPopoverClose = React.useCallback(() => {
    if (streakCloseTimerRef.current !== null) {
      clearTimeout(streakCloseTimerRef.current);
      streakCloseTimerRef.current = null;
    }
  }, []);

  const cancelAccumulationPopoverClose = React.useCallback(() => {
    if (accumulationCloseTimerRef.current !== null) {
      clearTimeout(accumulationCloseTimerRef.current);
      accumulationCloseTimerRef.current = null;
    }
  }, []);

  const cancelHighlightsTooltipClose = React.useCallback(() => {
    if (highlightsCloseTimerRef.current !== null) {
      clearTimeout(highlightsCloseTimerRef.current);
      highlightsCloseTimerRef.current = null;
    }
  }, []);

  const cancelHistoryTooltipClose = React.useCallback(() => {
    if (historyCloseTimerRef.current !== null) {
      clearTimeout(historyCloseTimerRef.current);
      historyCloseTimerRef.current = null;
    }
  }, []);

  const closeStreakPopoverImmediately = React.useCallback(() => {
    cancelStreakPopoverClose();
    setStreakPopoverAnchor(null);
  }, [cancelStreakPopoverClose]);

  const closeAccumulationPopoverImmediately = React.useCallback(() => {
    cancelAccumulationPopoverClose();
    setAccumulationPopoverAnchor(null);
  }, [cancelAccumulationPopoverClose]);

  const closeHighlightsTooltipImmediately = React.useCallback(() => {
    cancelHighlightsTooltipClose();
    setHighlightsTooltipAnchor(null);
  }, [cancelHighlightsTooltipClose]);

  const closeHistoryTooltipImmediately = React.useCallback(() => {
    cancelHistoryTooltipClose();
    setHistoryTooltipAnchor(null);
  }, [cancelHistoryTooltipClose]);

  const openStreakPopover = React.useCallback(
    (el: HTMLElement) => {
      closeAccumulationPopoverImmediately();
      closeHighlightsTooltipImmediately();
      closeHistoryTooltipImmediately();
      cancelStreakPopoverClose();
      const rect = el.getBoundingClientRect();
      setStreakPopoverAnchor({
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        width: rect.width,
      });
    },
    [
      cancelStreakPopoverClose,
      closeAccumulationPopoverImmediately,
      closeHighlightsTooltipImmediately,
      closeHistoryTooltipImmediately,
    ],
  );

  const scheduleStreakPopoverClose = React.useCallback(() => {
    cancelStreakPopoverClose();
    streakCloseTimerRef.current = setTimeout(() => {
      setStreakPopoverAnchor(null);
      streakCloseTimerRef.current = null;
    }, 180);
  }, [cancelStreakPopoverClose]);

  const openAccumulationPopover = React.useCallback(
    (el: HTMLElement, metric?: ReadingAccumulationMetric) => {
      closeStreakPopoverImmediately();
      closeHighlightsTooltipImmediately();
      closeHistoryTooltipImmediately();
      cancelAccumulationPopoverClose();
      if (metric) {
        setAccumulationPopoverMetric(metric);
      }
      const rect = el.getBoundingClientRect();
      setAccumulationPopoverAnchor({
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        width: rect.width,
      });
    },
    [
      cancelAccumulationPopoverClose,
      closeStreakPopoverImmediately,
      closeHighlightsTooltipImmediately,
      closeHistoryTooltipImmediately,
    ],
  );

  const scheduleAccumulationPopoverClose = React.useCallback(() => {
    cancelAccumulationPopoverClose();
    accumulationCloseTimerRef.current = setTimeout(() => {
      setAccumulationPopoverAnchor(null);
      accumulationCloseTimerRef.current = null;
    }, 180);
  }, [cancelAccumulationPopoverClose]);

  const openHighlightsTooltip = React.useCallback(
    (el: HTMLElement) => {
      if (isBookmarksOpen) return;
      closeStreakPopoverImmediately();
      closeAccumulationPopoverImmediately();
      closeHistoryTooltipImmediately();
      cancelHighlightsTooltipClose();
      const rect = el.getBoundingClientRect();
      setHighlightsTooltipAnchor({
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        width: rect.width,
      });
    },
    [
      isBookmarksOpen,
      cancelHighlightsTooltipClose,
      closeStreakPopoverImmediately,
      closeAccumulationPopoverImmediately,
      closeHistoryTooltipImmediately,
    ],
  );

  const scheduleHighlightsTooltipClose = React.useCallback(() => {
    cancelHighlightsTooltipClose();
    highlightsCloseTimerRef.current = setTimeout(() => {
      setHighlightsTooltipAnchor(null);
      highlightsCloseTimerRef.current = null;
    }, 180);
  }, [cancelHighlightsTooltipClose]);

  const openHistoryTooltip = React.useCallback(
    (el: HTMLElement) => {
      if (isReadingHistoryOpen) return;
      closeStreakPopoverImmediately();
      closeAccumulationPopoverImmediately();
      closeHighlightsTooltipImmediately();
      cancelHistoryTooltipClose();
      const rect = el.getBoundingClientRect();
      setHistoryTooltipAnchor({
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        width: rect.width,
      });
    },
    [
      isReadingHistoryOpen,
      cancelHistoryTooltipClose,
      closeStreakPopoverImmediately,
      closeAccumulationPopoverImmediately,
      closeHighlightsTooltipImmediately,
    ],
  );

  const scheduleHistoryTooltipClose = React.useCallback(() => {
    cancelHistoryTooltipClose();
    historyCloseTimerRef.current = setTimeout(() => {
      setHistoryTooltipAnchor(null);
      historyCloseTimerRef.current = null;
    }, 180);
  }, [cancelHistoryTooltipClose]);

  React.useEffect(() => {
    if (isGoalDetailsOpen || !isActive) {
      closeStreakPopoverImmediately();
      closeAccumulationPopoverImmediately();
    }
    if (isBookmarksOpen || !isActive) {
      closeHighlightsTooltipImmediately();
    }
    if (isReadingHistoryOpen || !isActive) {
      closeHistoryTooltipImmediately();
    }
    if (!isActive) {
      setIsHeaderSearchOpen(false);
      setIsGoalDetailsOpen(false);
      setGoalModalAnchorEl(null);
      setIsImportQueueOpen(false);
      setImportQueueAnchorEl(null);
    }
  }, [
    isGoalDetailsOpen,
    isBookmarksOpen,
    isReadingHistoryOpen,
    isActive,
    closeStreakPopoverImmediately,
    closeAccumulationPopoverImmediately,
    closeHighlightsTooltipImmediately,
    closeHistoryTooltipImmediately,
  ]);

  React.useEffect(() => {
    if (
      !streakPopoverAnchor &&
      !accumulationPopoverAnchor &&
      !highlightsTooltipAnchor &&
      !historyTooltipAnchor
    ) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeStreakPopoverImmediately();
        closeAccumulationPopoverImmediately();
        closeHighlightsTooltipImmediately();
        closeHistoryTooltipImmediately();
      }
    };
    const handleScroll = (e: Event) => {
      if (
        e.target instanceof Node &&
        ((streakPopoverRef.current && streakPopoverRef.current.contains(e.target)) ||
          (accumulationPopoverRef.current && accumulationPopoverRef.current.contains(e.target)) ||
          (highlightsTooltipRef.current && highlightsTooltipRef.current.contains(e.target)) ||
          (historyTooltipRef.current && historyTooltipRef.current.contains(e.target)))
      ) {
        return;
      }
      closeStreakPopoverImmediately();
      closeAccumulationPopoverImmediately();
      closeHighlightsTooltipImmediately();
      closeHistoryTooltipImmediately();
    };
    const handleResize = () => {
      closeStreakPopoverImmediately();
      closeAccumulationPopoverImmediately();
      closeHighlightsTooltipImmediately();
      closeHistoryTooltipImmediately();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [
    streakPopoverAnchor,
    accumulationPopoverAnchor,
    highlightsTooltipAnchor,
    historyTooltipAnchor,
    closeStreakPopoverImmediately,
    closeAccumulationPopoverImmediately,
    closeHighlightsTooltipImmediately,
    closeHistoryTooltipImmediately,
  ]);

  React.useEffect(() => {
    return () => {
      if (streakCloseTimerRef.current !== null) {
        clearTimeout(streakCloseTimerRef.current);
      }
      if (accumulationCloseTimerRef.current !== null) {
        clearTimeout(accumulationCloseTimerRef.current);
      }
      if (highlightsCloseTimerRef.current !== null) {
        clearTimeout(highlightsCloseTimerRef.current);
      }
      if (historyCloseTimerRef.current !== null) {
        clearTimeout(historyCloseTimerRef.current);
      }
    };
  }, []);
  const [isImportQueueOpen, setIsImportQueueOpen] = React.useState(false);
  const [importQueueAnchorEl, setImportQueueAnchorEl] = React.useState<HTMLElement | null>(null);
  const [queuedBooksCount, setQueuedBooksCount] = React.useState<number>(() => getQueuedBooksCount(novels));
  const [readingHistoryCount, setReadingHistoryCount] = React.useState<number>(() => getReadingHistoryEntries(user?.uid).length);
  const [readingHistoryWords, setReadingHistoryWords] = React.useState<number>(() =>
    getReadingHistoryEntries(user?.uid).reduce((acc, entry) => acc + (entry.wordCount || 0), 0),
  );
  const [recentHistoryEntries, setRecentHistoryEntries] = React.useState<ReadingHistoryEntry[]>(() =>
    [...getReadingHistoryEntries(user?.uid)]
      .filter((entry) => typeof entry.text === 'string' && entry.text.trim().length > 0)
      .sort((a, b) => b.readAt - a.readAt)
      .slice(0, 25),
  );
  const [latestHistoryByNovel, setLatestHistoryByNovel] = React.useState<
    Record<string, ReadingHistoryEntry>
  >(() => {
    const byNovel: Record<string, ReadingHistoryEntry> = {};
    for (const entry of getReadingHistoryEntries(user?.uid)) {
      const existing = byNovel[entry.novelId];
      if (!existing || entry.readAt > existing.readAt) {
        byNovel[entry.novelId] = entry;
      }
    }
    return byNovel;
  });
  const recentHighlightTooltipItems = React.useMemo(() => {
    const highlightEntries = (highlights || [])
      .filter((h) => typeof h.text === 'string' && h.text.trim().length > 0)
      .sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0))
      .slice(0, 25)
      .map((highlight) => ({
        id: `h:${highlight.id}`,
        text: highlight.text.trim(),
        kind: 'highlight' as const,
        highlight,
      }));
    if (highlightEntries.length > 0) {
      return highlightEntries;
    }
    return (bookmarks || [])
      .filter((b) => typeof b.previewText === 'string' && b.previewText.trim().length > 0)
      .sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0))
      .slice(0, 25)
      .map((bookmark) => ({
        id: `b:${bookmark.id}`,
        text: bookmark.previewText.trim(),
        kind: 'bookmark' as const,
        bookmark,
      }));
  }, [highlights, bookmarks]);
  const [contextMenu, setContextMenu] = React.useState<{
    novel: NovelMetadata;
    x: number;
    y: number;
  } | null>(null);
  const [contextMenuPos, setContextMenuPos] = React.useState<{ left: number; top: number } | null>(null);
  const [isConfirmingReset, setIsConfirmingReset] = React.useState(false);
  const [isConfirmingMarkComplete, setIsConfirmingMarkComplete] = React.useState(false);
  const [isMarkingComplete, setIsMarkingComplete] = React.useState(false);
  const [isConfirmingArchive, setIsConfirmingArchive] = React.useState(false);
  const [isArchivingBook, setIsArchivingBook] = React.useState(false);
  const [beginReadingSubmenu, setBeginReadingSubmenu] = React.useState<{
    version: BookVersion;
    top: number;
    left: number;
  } | null>(null);
  const [expandedTouchVersion, setExpandedTouchVersion] = React.useState<BookVersion | null>(null);
  const contextMenuRef = React.useRef<HTMLDivElement | null>(null);
  const submenuRef = React.useRef<HTMLDivElement | null>(null);
  const submenuCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const clearSubmenuCloseTimer = React.useCallback(() => {
    if (submenuCloseTimerRef.current) {
      clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
  }, []);

  const closeBeginReadingMenus = React.useCallback(() => {
    clearSubmenuCloseTimer();
    setBeginReadingSubmenu(null);
  }, [clearSubmenuCloseTimer]);

  const scheduleSubmenuClose = React.useCallback(() => {
    clearSubmenuCloseTimer();
    submenuCloseTimerRef.current = setTimeout(() => {
      setBeginReadingSubmenu(null);
    }, 160);
  }, [clearSubmenuCloseTimer]);

  const openBeginReadingSubmenu = React.useCallback(
    (triggerEl: HTMLElement, version: BookVersion) => {
      clearSubmenuCloseTimer();
      const triggerRect = triggerEl.getBoundingClientRect();
      const menuRect = contextMenuRef.current?.getBoundingClientRect() || triggerRect;
      const submenuWidth = 228;
      const submenuHeight = 140;
      const margin = 12;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

      let left = menuRect.right + 4;
      if (left + submenuWidth + margin > vw) {
        left = Math.max(margin, menuRect.left - submenuWidth - 4);
      }

      let top = triggerRect.top - 4;
      if (top + submenuHeight + margin > vh) {
        top = Math.max(margin, vh - submenuHeight - margin);
      }
      if (top < margin) top = margin;

      setBeginReadingSubmenu({ version, top, left });
    },
    [clearSubmenuCloseTimer],
  );

  React.useEffect(() => {
    return () => clearSubmenuCloseTimer();
  }, [clearSubmenuCloseTimer]);

  React.useLayoutEffect(() => {
    if (!contextMenu) {
      setContextMenuPos(null);
      return;
    }
    const margin = 12;
    const el = contextMenuRef.current;
    const menuWidth = el ? el.offsetWidth : 244;
    const menuHeight = el ? el.offsetHeight : 280;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

    let left = contextMenu.x;
    if (left + menuWidth + margin > vw) {
      if (contextMenu.x - menuWidth >= margin) {
        left = contextMenu.x - menuWidth;
      } else {
        left = Math.max(margin, vw - menuWidth - margin);
      }
    }
    if (left < margin) left = margin;

    let top = contextMenu.y;
    if (top + menuHeight + margin > vh) {
      if (contextMenu.y - menuHeight >= margin) {
        top = contextMenu.y - menuHeight;
      } else {
        top = Math.max(margin, vh - menuHeight - margin);
      }
    }
    if (top < margin) top = margin;

    setContextMenuPos((prev) =>
      prev && prev.left === left && prev.top === top ? prev : { left, top },
    );
  }, [contextMenu, isConfirmingReset, isConfirmingMarkComplete, isMarkingComplete, isConfirmingArchive, isArchivingBook, expandedTouchVersion]);

  React.useEffect(() => {
    if (!contextMenu) return;

    const closeAllContextMenus = () => {
      setContextMenu(null);
      setBeginReadingSubmenu(null);
      setExpandedTouchVersion(null);
      setIsConfirmingReset(false);
      setIsConfirmingMarkComplete(false);
      setIsConfirmingArchive(false);
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inMain = contextMenuRef.current?.contains(target);
      const inSub = submenuRef.current?.contains(target);
      if (!inMain && !inSub) {
        closeAllContextMenus();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAllContextMenus();
      }
    };
    const handleCloseOnViewportChange = () => {
      closeAllContextMenus();
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleCloseOnViewportChange, true);
    window.addEventListener('resize', handleCloseOnViewportChange);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleCloseOnViewportChange, true);
      window.removeEventListener('resize', handleCloseOnViewportChange);
    };
  }, [contextMenu]);

  React.useLayoutEffect(() => {
    if (!isActive) return;
    // Synchronously refresh cached progress before browser paint when returning to a kept-alive landing page
    const syncResult = getLandingProgressSummarySync(
      novelsListRef.current.length > 0 ? novelsListRef.current : undefined,
    );
    setLandingSummary((prev) => (prev === syncResult.summary ? prev : syncResult.summary));
  }, [isActive]);

  React.useEffect(() => {
    if (!isActive) return;
    const handleLandingSearchShortcut = (e: KeyboardEvent) => {
      if (isGoalDetailsOpen || isImportQueueOpen || contextMenu) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;

      const isCmdOrCtrlK =
        (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k';
      const isSlash =
        e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey;

      if (!isCmdOrCtrlK && !isSlash) return;

      const activeEl = document.activeElement as HTMLElement | null;
      const activeTag = activeEl?.tagName;
      const isTypingTarget =
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT' ||
        Boolean(activeEl?.isContentEditable);

      if (isSlash && isTypingTarget) return;
      if (
        isCmdOrCtrlK &&
        isTypingTarget &&
        activeEl !== searchInputRef.current &&
        activeEl !== headerSearchInputRef.current
      ) {
        return;
      }

      // Desktop/tablet: focus the inline header search input directly
      const headerInputEl = headerSearchInputRef.current;
      if (headerInputEl && window.innerWidth >= 640) {
        e.preventDefault();
        setIsHeaderSearchOpen(true);
        headerInputEl.focus();
        headerInputEl.select();
        return;
      }

      if (onOpenLibrarySearch) {
        e.preventDefault();
        onOpenLibrarySearch(headerSearchQuery.trim() || searchQuery.trim() || undefined);
        return;
      }

      const inputEl = searchInputRef.current;
      if (!inputEl) return;

      e.preventDefault();
      inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inputEl.focus({ preventScroll: true });
      inputEl.select();
    };

    window.addEventListener('keydown', handleLandingSearchShortcut);
    return () => window.removeEventListener('keydown', handleLandingSearchShortcut);
  }, [isActive, isGoalDetailsOpen, isImportQueueOpen, contextMenu, onOpenLibrarySearch, searchQuery, headerSearchQuery]);

  // Close inline header search dropdown when clicking outside its container
  React.useEffect(() => {
    if (!isHeaderSearchOpen) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      const container = headerSearchContainerRef.current;
      if (container && !container.contains(e.target as Node)) {
        setIsHeaderSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, [isHeaderSearchOpen]);

  const handleCardContextMenu = (e: React.MouseEvent, novel: NovelMetadata) => {
    e.preventDefault();
    e.stopPropagation();
    setIsConfirmingReset(false);
    setIsConfirmingMarkComplete(false);
    setIsMarkingComplete(false);
    setIsConfirmingArchive(false);
    setIsArchivingBook(false);
    setBeginReadingSubmenu(null);
    setExpandedTouchVersion(null);
    let x = e.clientX;
    let y = e.clientY;
    if (x === 0 && y === 0) {
      const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
      if (rect) {
        x = Math.round(rect.left + rect.width / 2);
        y = Math.round(rect.top + Math.min(rect.height / 2, 48));
      }
    }
    setContextMenu({
      novel,
      x,
      y,
    });
  };

  const handleContextMarkComplete = async (targetNovel: NovelMetadata) => {
    if (isMarkingComplete) return;
    setIsMarkingComplete(true);
    try {
      const versionsToMark = targetNovel.allowedVersions || ['abridged', 'unabridged'];
      for (const version of versionsToMark) {
        const data = await getNovelData(targetNovel.id, version as BookVersion);
        if (data?.chapters) {
          markNovelComplete(targetNovel.id, data.chapters, user?.uid, version);
        }
      }
      if (currentlyReadingNovelIds.includes(targetNovel.id)) {
        onRemoveCurrentlyReading?.(targetNovel.id);
      }
    } catch (err) {
      console.warn('Failed to mark novel complete from context menu:', err);
    } finally {
      setIsMarkingComplete(false);
      setIsConfirmingMarkComplete(false);
      setContextMenu(null);
    }
  };

  const handleContextResetProgress = (targetNovel: NovelMetadata) => {
    const versionsToReset = targetNovel.allowedVersions || ['abridged', 'unabridged'];
    for (const version of versionsToReset) {
      resetProgress(targetNovel.id, user?.uid, version);
    }
    setIsConfirmingReset(false);
    setContextMenu(null);
  };

  const handleContextArchiveBook = async (targetNovel: NovelMetadata) => {
    if (isArchivingBook) return;
    setIsArchivingBook(true);
    try {
      await archiveLibraryBook(targetNovel.id);
      await onBookArchiveChanged?.(targetNovel.id, true);
    } catch (err) {
      console.warn('Failed to archive book from context menu:', err);
    } finally {
      setIsArchivingBook(false);
      setIsConfirmingArchive(false);
      setContextMenu(null);
    }
  };

  // Reset the progressive window whenever filters, search, sort, grouping, or offline state change
  // so every filter/search transition only reconciles the top viewport batch.
  const { t, formatDate } = useLanguage();
  const { isOffline, manualOfflineMode, reason: offlineReason, setManualOffline } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const offlineNovelIdSet = React.useMemo(() => {
    const ids = new Set<string>();
    for (const rec of offlineBooks) {
      ids.add(rec.novelId);
    }
    return ids;
  }, [offlineBooks]);

  const catalogNovels = React.useMemo(
    () => (isOffline ? novels.filter((n) => offlineNovelIdSet.has(n.id)) : novels),
    [isOffline, novels, offlineNovelIdSet],
  );

  React.useEffect(() => {
    setVisibleCardLimit(INITIAL_VISIBLE_CARDS);
    setVisibleGroupLimit(INITIAL_VISIBLE_GROUPS);
    setExpandedGroupIds({});
  }, [deferredSearchQuery, selectedGenre, selectedAuthor, selectedSourcesKey, statusFilter, sortBy, groupBy, selectedGroupFilter?.id, isOffline]);

  React.useEffect(() => {
    if (!isActive) return;
    const syncStats = () => {
      const next = getReadingGoalSummary();
      setGoalSummary((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
      );
    };
    syncStats();
    const unsubStats = subscribeToReadingStats(syncStats);
    return () => {
      unsubStats();
    };
  }, [isActive, user?.uid]);

  const [importQueueNotesVersion, setImportQueueNotesVersion] = React.useState(0);

  React.useEffect(() => {
    if (!isActive) return;
    const refreshQueueState = () => {
      const nextCount = getQueuedBooksCount(novels);
      setQueuedBooksCount((prev) => (prev === nextCount ? prev : nextCount));
      setImportQueueNotesVersion((v) => v + 1);
    };
    refreshQueueState();
    const unsubQueue = subscribeToImportQueue(refreshQueueState);
    const onAuthorCacheUpdated = () => setImportQueueNotesVersion((v) => v + 1);
    window.addEventListener('author-bibliographies-cache-updated', onAuthorCacheUpdated);
    void syncImportQueueFromCloud();
    return () => {
      unsubQueue();
      window.removeEventListener('author-bibliographies-cache-updated', onAuthorCacheUpdated);
    };
  }, [isActive, novels]);

  const importQueueNotesByNovelId = React.useMemo(
    () => buildImportQueueNotesByNovelId(novels, getImportQueueItems()),
    [novels, importQueueNotesVersion],
  );

  React.useEffect(() => {
    if (!isActive) return;
    const refreshHistory = () => {
      const entries = getReadingHistoryEntries(user?.uid);
      const nextCount = entries.length;
      let nextWords = 0;
      const nextByNovel: Record<string, ReadingHistoryEntry> = {};
      for (const entry of entries) {
        nextWords += entry.wordCount || 0;
        const existing = nextByNovel[entry.novelId];
        if (!existing || entry.readAt > existing.readAt) {
          nextByNovel[entry.novelId] = entry;
        }
      }
      const nextRecentTextEntries = [...entries]
        .filter((entry) => typeof entry.text === 'string' && entry.text.trim().length > 0)
        .sort((a, b) => b.readAt - a.readAt)
        .slice(0, 25);
      setReadingHistoryCount((prev) => (prev === nextCount ? prev : nextCount));
      setReadingHistoryWords((prev) => (prev === nextWords ? prev : nextWords));
      setRecentHistoryEntries((prev) => {
        if (
          prev.length === nextRecentTextEntries.length &&
          prev.every(
            (item, idx) =>
              item.id === nextRecentTextEntries[idx].id &&
              item.readAt === nextRecentTextEntries[idx].readAt,
          )
        ) {
          return prev;
        }
        return nextRecentTextEntries;
      });
      setLatestHistoryByNovel((prev) =>
        JSON.stringify(prev) === JSON.stringify(nextByNovel) ? prev : nextByNovel,
      );
    };
    refreshHistory();
    const unsubHistory = subscribeToReadingHistory(refreshHistory);
    return unsubHistory;
  }, [isActive, user?.uid]);

  const prefetchTimerRef = React.useRef<number | null>(null);

  const cancelScheduledPrefetch = React.useCallback(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);

  const schedulePrefetch = React.useCallback(
    (novelId: string, version: BookVersion = 'unabridged') => {
      cancelScheduledPrefetch();
      prefetchTimerRef.current = window.setTimeout(() => {
        prefetchTimerRef.current = null;
        prefetchNovelData(novelId, version);
      }, 120);
    },
    [cancelScheduledPrefetch],
  );

  const triggerImmediatePrefetch = React.useCallback(
    (novelId: string, version: BookVersion = 'unabridged') => {
      cancelScheduledPrefetch();
      prefetchNovelData(novelId, version);
    },
    [cancelScheduledPrefetch],
  );

  React.useEffect(() => cancelScheduledPrefetch, [cancelScheduledPrefetch]);

  const currentlyReadingIdsRef = React.useRef<string[]>(currentlyReadingNovelIds);
  currentlyReadingIdsRef.current = currentlyReadingNovelIds;
  const currentlyReadingInitializedRef = React.useRef<boolean>(currentlyReadingInitialized);
  currentlyReadingInitializedRef.current = currentlyReadingInitialized;
  const novelsListRef = React.useRef<NovelMetadata[]>(novels);
  novelsListRef.current = novels;

  const pinnedIdSet = React.useMemo(() => new Set(pinnedNovelIds), [pinnedNovelIds]);
  const currentlyReadingIdSet = React.useMemo(
    () => new Set(currentlyReadingNovelIds),
    [currentlyReadingNovelIds],
  );
  const wantToReadIdSet = React.useMemo(
    () => new Set(wantToReadNovelIds),
    [wantToReadNovelIds],
  );
  const completedIdSet = React.useMemo(
    () => new Set(completedNovelIds),
    [completedNovelIds],
  );

  const [shelfStoreState, setShelfStoreState] = React.useState<ShelfStoreState>(() =>
    getShelfStoreState(),
  );
  React.useEffect(() => {
    setShelfStoreState(getShelfStoreState());
    return subscribeToShelves(() => {
      setShelfStoreState(getShelfStoreState());
    });
  }, [user?.uid]);

  const isBookOnShelf = React.useCallback(
    (shelfId: string, novelId: string): boolean => {
      if (shelfId === 'currently-reading') return currentlyReadingNovelIds.includes(novelId);
      if (shelfId === 'want-to-read') return wantToReadNovelIds.includes(novelId);
      return (
        shelfStoreState.shelves.find((s) => s.id === shelfId)?.novelIds.includes(novelId) ??
        false
      );
    },
    [currentlyReadingNovelIds, wantToReadNovelIds, shelfStoreState.shelves],
  );

  const handleRemoveBookFromShelf = React.useCallback(
    (shelfId: string, novelId: string) => {
      if (shelfId === 'currently-reading') {
        if (onRemoveCurrentlyReading) {
          onRemoveCurrentlyReading(novelId);
        } else if (currentlyReadingNovelIds.includes(novelId)) {
          onToggleCurrentlyReading?.(novelId);
        }
        return;
      }
      if (shelfId === 'want-to-read') {
        if (onRemoveWantToRead) {
          onRemoveWantToRead(novelId);
        } else if (wantToReadNovelIds.includes(novelId)) {
          onToggleWantToRead?.(novelId);
        }
        return;
      }
      removeBookFromCustomShelf(shelfId, novelId);
    },
    [
      onRemoveCurrentlyReading,
      onToggleCurrentlyReading,
      currentlyReadingNovelIds,
      onRemoveWantToRead,
      onToggleWantToRead,
      wantToReadNovelIds,
    ],
  );

  const handleAddBookToShelf = React.useCallback(
    (shelfId: string, novelId: string) => {
      const targetDef = shelfStoreState.shelves.find((s) => s.id === shelfId);
      // Prevent a book from being listed in both a parent shelf and one of its sub-shelves
      if (targetDef?.parentId) {
        handleRemoveBookFromShelf(targetDef.parentId, novelId);
      } else if (targetDef && targetDef.parentId === null) {
        for (const child of shelfStoreState.shelves) {
          if (child.parentId === shelfId && child.novelIds.includes(novelId)) {
            removeBookFromCustomShelf(child.id, novelId);
          }
        }
      }

      if (shelfId === 'currently-reading') {
        if (!currentlyReadingNovelIds.includes(novelId)) {
          onToggleCurrentlyReading?.(novelId);
        }
        return;
      }
      if (shelfId === 'want-to-read') {
        if (!wantToReadNovelIds.includes(novelId)) {
          onToggleWantToRead?.(novelId);
        }
        return;
      }
      addBookToCustomShelf(shelfId, novelId);
    },
    [
      shelfStoreState.shelves,
      handleRemoveBookFromShelf,
      currentlyReadingNovelIds,
      wantToReadNovelIds,
      onToggleCurrentlyReading,
      onToggleWantToRead,
    ],
  );

  const handleToggleBookInShelf = React.useCallback(
    (shelfId: string, novelId: string) => {
      if (isBookOnShelf(shelfId, novelId)) {
        handleRemoveBookFromShelf(shelfId, novelId);
      } else {
        handleAddBookToShelf(shelfId, novelId);
      }
    },
    [isBookOnShelf, handleRemoveBookFromShelf, handleAddBookToShelf],
  );

  const handleDropBookOnShelf = React.useCallback(
    (novelId: string, targetShelfId: string, sourceShelfId: string | null) => {
      handleAddBookToShelf(targetShelfId, novelId);
      if (sourceShelfId && sourceShelfId !== targetShelfId) {
        handleRemoveBookFromShelf(sourceShelfId, novelId);
      }
    },
    [handleAddBookToShelf, handleRemoveBookFromShelf],
  );

  const handleClearShelf = React.useCallback(
    (shelfId: string) => {
      if (shelfId === 'currently-reading') {
        onClearCurrentlyReading?.();
        return;
      }
      if (shelfId === 'want-to-read') {
        onClearWantToRead?.();
        return;
      }
      clearCustomShelfBooks(shelfId);
    },
    [onClearCurrentlyReading, onClearWantToRead],
  );

  const catalogCardHandlersRef = React.useRef<CatalogCardHandlers>({
    onCardClick: () => {},
    onSelect,
    onBeginReading,
    onTogglePin,
    onToggleCurrentlyReading,
    onToggleWantToRead,
    onToggleBookInShelf: handleToggleBookInShelf,
    getShelves: () => shelfStoreState.shelves,
    isBookOnShelf,
    onOpenProgress,
    onOpenBookmarksForNovel,
    schedulePrefetch,
    cancelScheduledPrefetch,
    triggerImmediatePrefetch,
    handleCardContextMenu,
    onCoverError: () => {},
  });
  catalogCardHandlersRef.current = {
    onCardClick: (novelId, isAvailable) => {
      if (contextMenu) {
        setContextMenu(null);
        setIsConfirmingReset(false);
        return;
      }
      if (isAvailable) {
        onSelect(novelId);
      }
    },
    onSelect,
    onBeginReading,
    onTogglePin,
    onToggleCurrentlyReading,
    onToggleWantToRead,
    onToggleBookInShelf: handleToggleBookInShelf,
    getShelves: () => shelfStoreState.shelves,
    isBookOnShelf,
    onOpenProgress,
    onOpenBookmarksForNovel,
    schedulePrefetch,
    cancelScheduledPrefetch,
    triggerImmediatePrefetch,
    handleCardContextMenu,
    onCoverError: (novelId) => {
      setCoverErrorIds((prev) => (prev[novelId] ? prev : { ...prev, [novelId]: true }));
    },
  };

  React.useEffect(() => {
    if (!isActive) return;
    let active = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let pendingRefresh = false;

    const applySummary = (next: LandingProgressSummary) => {
      if (!active) return;
      setLandingSummary((prev) => (prev === next ? prev : next));
    };

    const fetchProgress = async (allowSkipWhenSyncClean: boolean) => {
      const syncResult = getLandingProgressSummarySync(
        novelsListRef.current.length > 0 ? novelsListRef.current : undefined,
      );
      applySummary(syncResult.summary);

      // Fast path: all started books already have valid cached summaries — zero async work needed
      if (allowSkipWhenSyncClean && syncResult.pendingResolutions.length === 0) {
        return;
      }

      if (inFlight) {
        pendingRefresh = true;
        return;
      }
      inFlight = true;
      try {
        const summary = await getLandingProgressSummary({
          priorityNovelIds: currentlyReadingIdsRef.current,
          novelsList: novelsListRef.current.length > 0 ? novelsListRef.current : undefined,
          onPriorityReady: (partial) => {
            applySummary(partial);
          },
        });
        applySummary(summary);
      } catch (e) {
        console.warn('Failed to refresh landing progress:', e);
      } finally {
        inFlight = false;
        if (pendingRefresh && active) {
          pendingRefresh = false;
          void fetchProgress(true);
        }
      }
    };

    void fetchProgress(true);

    const handleProgressChange = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchProgress(true);
      }, 120);
    };

    const unsubscribe = subscribeToProgress(handleProgressChange);
    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, [isActive, novels.length]);

  const genres = React.useMemo(() => {
    const allGenres = catalogNovels.flatMap(n => {
      if (Array.isArray(n.genre)) return n.genre;
      if (n.genre) return [n.genre];
      return [];
    });
    return Array.from(new Set(allGenres)).sort();
  }, [catalogNovels]);

  const authors = React.useMemo(() => {
    const uniqueAuthors = new Set<string>();
    for (const n of catalogNovels) {
      const trimmed = n.author?.trim();
      if (trimmed) uniqueAuthors.add(trimmed);
    }
    return Array.from(uniqueAuthors).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' }),
    );
  }, [catalogNovels]);

  // Pre-normalize searchable strings & genre sets once per catalog change so typing in
  // search performs zero repeated .toLowerCase() / Set allocations per book.
  const novelSearchIndex = React.useMemo(() => {
    const index = new Map<
      string,
      {
        haystack: string;
        authorTrimmed: string;
        genres: string[];
        genreSet: Set<string>;
        sourceKey: NovelSourceKey;
      }
    >();
    for (const n of catalogNovels) {
      const rawGenres = Array.isArray(n.genre)
        ? n.genre
        : n.genre
          ? [n.genre]
          : [];
      const uniqueGenres =
        rawGenres.length <= 1 ? rawGenres : Array.from(new Set(rawGenres));
      const authorTrimmed = n.author?.trim() || '';
      index.set(n.id, {
        haystack: `${n.title}\n${n.author}\n${n.description}\n${uniqueGenres.join('\n')}`.toLowerCase(),
        authorTrimmed,
        genres: uniqueGenres,
        genreSet: new Set(uniqueGenres),
        sourceKey: getNovelSourceKey(n),
      });
    }
    return index;
  }, [catalogNovels]);

  const catalogGenreTotals = React.useMemo(() => {
    const totals = new Map<string, number>();
    for (const entry of novelSearchIndex.values()) {
      for (const g of entry.genres) {
        totals.set(g, (totals.get(g) || 0) + 1);
      }
    }
    return totals;
  }, [novelSearchIndex]);

  const catalogSourceTotals = React.useMemo<Record<NovelSourceKey, number>>(() => {
    const totals: Record<NovelSourceKey, number> = {
      gutenberg: 0,
      'standard-ebooks': 0,
      wikisource: 0,
      'internet-archive': 0,
      'other-public-domain': 0,
      adaptation: 0,
    };
    for (const entry of novelSearchIndex.values()) {
      totals[entry.sourceKey] = (totals[entry.sourceKey] || 0) + 1;
    }
    return totals;
  }, [novelSearchIndex]);

  // Single-pass computation of status/genre/author/source facet counts + filtered catalog list
  // driven by deferredSearchQuery so keystrokes stay instantaneous at any library size.
  const { statusCounts, genreCounts, authorCounts, sourceCounts, filteredNovels } = React.useMemo(() => {
    const nextStatusCounts: Record<NovelStatusFilterOption, number> = {
      all: 0,
      'currently-reading': 0,
      'want-to-read': 0,
      'not-started': 0,
      'in-progress': 0,
      'not-completed': 0,
      completed: 0,
      'offline-ready': 0,
    };
    const byGenre: Record<string, number> = {};
    let genreAll = 0;
    const byAuthor: Record<string, number> = {};
    let authorAll = 0;
    const bySource: Record<NovelSourceKey, number> = {
      gutenberg: 0,
      'standard-ebooks': 0,
      wikisource: 0,
      'internet-archive': 0,
      'other-public-domain': 0,
      adaptation: 0,
    };
    let sourceAll = 0;
    let sourcePublicDomain = 0;
    const nextFiltered: NovelMetadata[] = [];

    const selectedSourceSet =
      selectedSources.length > 0 ? new Set<NovelSourceKey>(selectedSources) : null;

    const normalizedQuery = deferredSearchQuery.trim()
      ? deferredSearchQuery.toLowerCase()
      : '';

    for (const n of catalogNovels) {
      const entry = novelSearchIndex.get(n.id);
      if (normalizedQuery) {
        if (!entry || !entry.haystack.includes(normalizedQuery)) continue;
      }

      const isCurrentlyReading = currentlyReadingIdSet.has(n.id);
      const isWantToRead = wantToReadIdSet.has(n.id);
      const st = novelStatuses[n.id] || 'not-started';
      const sourceKey: NovelSourceKey = entry?.sourceKey ?? getNovelSourceKey(n);

      const matchesGenre = !selectedGenre || Boolean(entry?.genreSet.has(selectedGenre));
      const matchesAuthor = !selectedAuthor || entry?.authorTrimmed === selectedAuthor;
      const matchesSource = !selectedSourceSet || selectedSourceSet.has(sourceKey);

      const isOfflineReady = offlineNovelIdSet.has(n.id);

      let matchesStatus = true;
      if (statusFilter === 'currently-reading') {
        matchesStatus = isCurrentlyReading;
      } else if (statusFilter === 'want-to-read') {
        matchesStatus = isWantToRead;
      } else if (statusFilter === 'not-completed') {
        matchesStatus = st !== 'completed';
      } else if (statusFilter === 'offline-ready') {
        matchesStatus = isOfflineReady;
      } else if (statusFilter !== 'all') {
        matchesStatus = st === statusFilter;
      }

      if (matchesGenre && matchesAuthor && matchesSource) {
        nextStatusCounts.all += 1;
        if (isCurrentlyReading) {
          nextStatusCounts['currently-reading'] += 1;
        }
        if (isWantToRead) {
          nextStatusCounts['want-to-read'] += 1;
        }
        if (st !== 'completed') {
          nextStatusCounts['not-completed'] += 1;
        }
        if (isOfflineReady) {
          nextStatusCounts['offline-ready'] += 1;
        }
        if (st in nextStatusCounts) {
          nextStatusCounts[st] += 1;
        }
      }

      if (matchesStatus && matchesAuthor && matchesSource) {
        genreAll += 1;
        if (entry) {
          for (const g of entry.genres) {
            byGenre[g] = (byGenre[g] || 0) + 1;
          }
        }
      }

      if (matchesStatus && matchesGenre && matchesSource) {
        authorAll += 1;
        if (entry?.authorTrimmed) {
          byAuthor[entry.authorTrimmed] = (byAuthor[entry.authorTrimmed] || 0) + 1;
        }
      }

      if (matchesStatus && matchesGenre && matchesAuthor) {
        sourceAll += 1;
        bySource[sourceKey] = (bySource[sourceKey] || 0) + 1;
        if (sourceKey !== 'adaptation') {
          sourcePublicDomain += 1;
        }
      }

      if (matchesStatus && matchesGenre && matchesAuthor && matchesSource) {
        nextFiltered.push(n);
      }
    }

    const nextSourceCounts: SourceFacetCounts = {
      all: sourceAll,
      publicDomain: sourcePublicDomain,
      bySource,
    };

    return {
      statusCounts: nextStatusCounts,
      genreCounts: { all: genreAll, byGenre },
      authorCounts: { all: authorAll, byAuthor },
      sourceCounts: nextSourceCounts,
      filteredNovels: nextFiltered,
    };
  }, [
    catalogNovels,
    novelSearchIndex,
    deferredSearchQuery,
    selectedGenre,
    selectedAuthor,
    selectedSources,
    statusFilter,
    novelStatuses,
    currentlyReadingIdSet,
    wantToReadIdSet,
    offlineNovelIdSet,
  ]);

  const importOrderIndex = React.useMemo(() => {
    const map = new Map<string, number>();
    NOVELS_METADATA.forEach((n, idx) => map.set(n.id, idx));
    novels.forEach((n, idx) => {
      if (!map.has(n.id)) map.set(n.id, NOVELS_METADATA.length + idx);
    });
    return map;
  }, [novels]);

  const sortedNovels = React.useMemo(() => {
    const pinnedSet = pinnedIdSet;
    const getSortTitle = (title: string) => title.replace(/^The\s+/i, '');
    const getImportRank = (novel: NovelMetadata) => {
      const parsed = novel.importedAt ? Date.parse(novel.importedAt) : NaN;
      return {
        ts: Number.isFinite(parsed) ? parsed : 0,
        idx: importOrderIndex.get(novel.id) ?? 0,
      };
    };

    const getProgressRank = (novel: NovelMetadata) => {
      const pageInfo = novelPageProgress[novel.id];
      const readPages = pageInfo?.read ?? 0;
      const totalPages = pageInfo && pageInfo.total > 0 ? pageInfo.total : 0;
      const rawPercent =
        novelCompletions[novel.id] ??
        (totalPages > 0 ? Math.min(100, Math.round((readPages / totalPages) * 100)) : 0);
      const percent = completedIdSet.has(novel.id) ? Math.max(100, rawPercent) : rawPercent;
      return { percent, readPages };
    };

    return [...filteredNovels].sort((a, b) => {
      // Pinning always takes highest priority across every sort order
      const aPinned = pinnedSet.has(a.id);
      const bPinned = pinnedSet.has(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;

      if (sortBy === 'greatest-books') {
        return compareByGreatestBooks(a, b);
      }

      if (sortBy === 'progress-desc') {
        const aProg = getProgressRank(a);
        const bProg = getProgressRank(b);
        if (bProg.percent !== aProg.percent) return bProg.percent - aProg.percent;
        if (bProg.readPages !== aProg.readPages) return bProg.readPages - aProg.readPages;
        const aTime = novelLastOpened[a.id] || 0;
        const bTime = novelLastOpened[b.id] || 0;
        if (bTime !== aTime) return bTime - aTime;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'progress-asc') {
        const aProg = getProgressRank(a);
        const bProg = getProgressRank(b);
        if (aProg.percent !== bProg.percent) return aProg.percent - bProg.percent;
        if (aProg.readPages !== bProg.readPages) return aProg.readPages - bProg.readPages;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'pub-newest') {
        const diff = parsePublicationYear(b.year) - parsePublicationYear(a.year);
        if (diff !== 0) return diff;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'pub-oldest') {
        const diff = parsePublicationYear(a.year) - parsePublicationYear(b.year);
        if (diff !== 0) return diff;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'genre') {
        const genreDiff = getPrimaryGenre(a).localeCompare(getPrimaryGenre(b));
        if (genreDiff !== 0) return genreDiff;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'import-newest') {
        const aRank = getImportRank(a);
        const bRank = getImportRank(b);
        if (aRank.ts !== bRank.ts) return bRank.ts - aRank.ts;
        if (aRank.idx !== bRank.idx) return bRank.idx - aRank.idx;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'import-oldest') {
        const aRank = getImportRank(a);
        const bRank = getImportRank(b);
        if (aRank.ts !== bRank.ts) return aRank.ts - bRank.ts;
        if (aRank.idx !== bRank.idx) return aRank.idx - bRank.idx;
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      if (sortBy === 'title') {
        return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
      }

      const aTime = novelLastOpened[a.id] || 0;
      const bTime = novelLastOpened[b.id] || 0;

      if (aTime !== bTime) {
        return bTime - aTime;
      }

      // Secondary sort: Alphabetical by title (ignoring leading "The ")
      return getSortTitle(a.title).localeCompare(getSortTitle(b.title));
    });
  }, [
    filteredNovels,
    pinnedIdSet,
    novelLastOpened,
    novelCompletions,
    novelPageProgress,
    completedIdSet,
    sortBy,
    importOrderIndex,
  ]);

  const totalMatchingCards = sortedNovels.length;
  const hasMoreCatalogCards = totalMatchingCards > visibleCardLimit;

  const groupedNovels = React.useMemo(() => {
    if (groupBy === 'none') return null;

    const pinnedSet = pinnedIdSet;
    const pinnedNovels: NovelMetadata[] = [];
    const unpinnedNovels: NovelMetadata[] = [];
    for (const novel of sortedNovels) {
      if (pinnedSet.has(novel.id)) {
        pinnedNovels.push(novel);
      } else {
        unpinnedNovels.push(novel);
      }
    }

    const pinnedGroup =
      pinnedNovels.length > 0
        ? [
            {
              id: 'pinned',
              label: 'Pinned',
              subtitle: undefined as string | undefined,
              isPinnedGroup: true,
              novels: pinnedNovels,
            },
          ]
        : [];

    if (groupBy === 'publication-date') {
      const bucketMap = new Map<string, NovelMetadata[]>();
      for (const novel of unpinnedNovels) {
        const bucket = getPublicationEraBucket(parsePublicationYear(novel.year));
        const list = bucketMap.get(bucket.id);
        if (list) {
          list.push(novel);
        } else {
          bucketMap.set(bucket.id, [novel]);
        }
      }

      const orderedBuckets =
        sortBy === 'pub-oldest'
          ? [...PUBLICATION_ERA_BUCKETS].reverse()
          : PUBLICATION_ERA_BUCKETS;

      const eraGroups = orderedBuckets
        .filter((bucket) => (bucketMap.get(bucket.id)?.length || 0) > 0)
        .map((bucket) => {
          const items = bucketMap.get(bucket.id)!;
          const orderedItems =
            sortBy === 'default'
              ? [...items].sort((a, b) => {
                  const diff = parsePublicationYear(b.year) - parsePublicationYear(a.year);
                  if (diff !== 0) return diff;
                  return a.title.replace(/^The\s+/i, '').localeCompare(b.title.replace(/^The\s+/i, ''));
                })
              : items;
          return {
            id: bucket.id,
            label: bucket.label,
            subtitle: bucket.subtitle,
            isPinnedGroup: false,
            novels: orderedItems,
          };
        });

      return [...pinnedGroup, ...eraGroups];
    }

    if (groupBy === 'author') {
      const authorMap = new Map<string, NovelMetadata[]>();
      for (const novel of unpinnedNovels) {
        const groupLabel = novel.author?.trim() || 'Unknown Author';
        const list = authorMap.get(groupLabel);
        if (list) {
          list.push(novel);
        } else {
          authorMap.set(groupLabel, [novel]);
        }
      }

      const isGreatestSort = sortBy === 'greatest-books';
      const authorGroups = Array.from(authorMap.entries())
        .sort(([a], [b]) =>
          isGreatestSort
            ? compareAuthorsByGreatestScore(a, b, 'desc')
            : a.localeCompare(b, undefined, { sensitivity: 'base' }),
        )
        .map(([label, items]) => {
          const authorScore = isGreatestSort
            ? getGreatestAuthorScore(label)
            : null;
          return {
            id: `author-${label}`,
            label,
            subtitle:
              authorScore !== null
                ? `Author Score ${authorScore}`
                : (undefined as string | undefined),
            isPinnedGroup: false,
            novels: items,
          };
        });

      return [...pinnedGroup, ...authorGroups];
    }

    if (groupBy === 'status') {
      const statusMap = new Map<string, NovelMetadata[]>();
      for (const novel of unpinnedNovels) {
        const st = novelStatuses[novel.id] || 'not-started';
        const bucketId =
          st === 'completed'
            ? 'status-completed'
            : currentlyReadingIdSet.has(novel.id)
              ? 'status-currently-reading'
              : wantToReadIdSet.has(novel.id)
                ? 'status-want-to-read'
                : st === 'in-progress'
                  ? 'status-in-progress'
                  : 'status-not-started';
        const list = statusMap.get(bucketId);
        if (list) {
          list.push(novel);
        } else {
          statusMap.set(bucketId, [novel]);
        }
      }

      const statusGroups = STATUS_GROUP_BUCKETS
        .filter((bucket) => (statusMap.get(bucket.id)?.length || 0) > 0)
        .map((bucket) => ({
          id: bucket.id,
          label: bucket.label,
          subtitle: undefined as string | undefined,
          isPinnedGroup: false,
          novels: statusMap.get(bucket.id)!,
        }));

      return [...pinnedGroup, ...statusGroups];
    }

    if (groupBy === 'greatest-books') {
      const scoreMap = new Map<string, NovelMetadata[]>();
      for (const novel of unpinnedNovels) {
        const score = getGreatestBooksScore(novel.id);
        const bucket = getGreatestBooksScoreBucket(score);
        const list = scoreMap.get(bucket.id);
        if (list) {
          list.push(novel);
        } else {
          scoreMap.set(bucket.id, [novel]);
        }
      }

      const scoreGroups = GREATEST_BOOKS_SCORE_BUCKETS
        .filter((bucket) => (scoreMap.get(bucket.id)?.length || 0) > 0)
        .map((bucket) => {
          const items = scoreMap.get(bucket.id)!;
          const orderedItems =
            sortBy === 'default'
              ? [...items].sort((a, b) => compareByGreatestBooks(a, b))
              : items;
          return {
            id: bucket.id,
            label: bucket.label,
            subtitle: bucket.subtitle,
            isPinnedGroup: false,
            novels: orderedItems,
          };
        });

      return [...pinnedGroup, ...scoreGroups];
    }

    if (groupBy === 'source') {
      const sourceMap = new Map<NovelSourceKey, NovelMetadata[]>();
      for (const novel of unpinnedNovels) {
        const key = novelSearchIndex.get(novel.id)?.sourceKey ?? getNovelSourceKey(novel);
        const list = sourceMap.get(key);
        if (list) {
          list.push(novel);
        } else {
          sourceMap.set(key, [novel]);
        }
      }

      const sourceGroups = ALL_NOVEL_SOURCE_KEYS
        .filter((key) => (sourceMap.get(key)?.length || 0) > 0)
        .map((key) => ({
          id: `source-${key}`,
          label: NOVEL_SOURCE_LABELS[key],
          subtitle:
            key === 'adaptation'
              ? 'Original Visual-Novel Adaptation'
              : 'Public Domain Source',
          isPinnedGroup: false,
          novels: sourceMap.get(key)!,
        }));

      return [...pinnedGroup, ...sourceGroups];
    }

    if (groupBy === 'import-date') {
      const toLocalDayKey = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      const now = new Date();
      const todayKey = toLocalDayKey(now);
      const yesterdayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const yesterdayKey = toLocalDayKey(yesterdayDate);

      const dateMap = new Map<string, { sortDate: Date; items: NovelMetadata[] }>();
      const coreItems: NovelMetadata[] = [];

      for (const novel of unpinnedNovels) {
        const ts = novel.importedAt ? Date.parse(novel.importedAt) : NaN;
        if (Number.isFinite(ts)) {
          const d = new Date(ts);
          const dayKey = toLocalDayKey(d);
          const existing = dateMap.get(dayKey);
          if (existing) {
            existing.items.push(novel);
          } else {
            dateMap.set(dayKey, {
              sortDate: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
              items: [novel],
            });
          }
        } else {
          coreItems.push(novel);
        }
      }

      const isOldestFirst = sortBy === 'import-oldest';
      const sortedDateEntries = Array.from(dateMap.entries()).sort(([keyA], [keyB]) =>
        isOldestFirst ? keyA.localeCompare(keyB) : keyB.localeCompare(keyA),
      );

      const dateGroups = sortedDateEntries.map(([dayKey, { sortDate, items }]) => {
        const formattedDate = formatDate(sortDate, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        const weekday = formatDate(sortDate, { weekday: 'long' });
        const label =
          dayKey === todayKey
            ? t('today')
            : dayKey === yesterdayKey
              ? t('yesterday')
              : formattedDate;
        const subtitle =
          dayKey === todayKey || dayKey === yesterdayKey ? formattedDate : weekday;

        const orderedItems =
          sortBy === 'default'
            ? [...items].sort((a, b) => {
                const ta = a.importedAt ? Date.parse(a.importedAt) : 0;
                const tb = b.importedAt ? Date.parse(b.importedAt) : 0;
                if (tb !== ta) return tb - ta;
                return a.title.replace(/^The\s+/i, '').localeCompare(b.title.replace(/^The\s+/i, ''));
              })
            : items;

        return {
          id: `import-date-${dayKey}`,
          label,
          subtitle: subtitle as string | undefined,
          isPinnedGroup: false,
          novels: orderedItems,
        };
      });

      const coreGroup =
        coreItems.length > 0
          ? [
              {
                id: 'import-date-core',
                label: t('originalCoreCollection'),
                subtitle: t('preloadedClassics') as string | undefined,
                isPinnedGroup: false,
                novels: coreItems,
              },
            ]
          : [];

      return isOldestFirst
        ? [...pinnedGroup, ...coreGroup, ...dateGroups]
        : [...pinnedGroup, ...dateGroups, ...coreGroup];
    }

    // groupBy === 'genre'
    const genreMap = new Map<string, NovelMetadata[]>();
    for (const novel of unpinnedNovels) {
      const groupLabel = getPrimaryGenre(novel);
      const list = genreMap.get(groupLabel);
      if (list) {
        list.push(novel);
      } else {
        genreMap.set(groupLabel, [novel]);
      }
    }

    const genreGroups = Array.from(genreMap.entries())
      .sort(([a], [b]) => {
        if (selectedGenre) {
          if (a === selectedGenre && b !== selectedGenre) return -1;
          if (b === selectedGenre && a !== selectedGenre) return 1;
        }
        return a.localeCompare(b);
      })
      .map(([label, items]) => ({
        id: `genre-${label}`,
        label,
        subtitle: undefined as string | undefined,
        isPinnedGroup: false,
        novels: items,
      }));

    return [...pinnedGroup, ...genreGroups];
  }, [groupBy, sortedNovels, pinnedNovelIds, sortBy, selectedGenre, novelStatuses, currentlyReadingIdSet, wantToReadIdSet, novelSearchIndex, formatDate, t]);

  const activeFilteredGroup = React.useMemo(() => {
    if (!groupedNovels || !selectedGroupFilter) return null;
    return groupedNovels.find((group) => group.id === selectedGroupFilter.id) ?? null;
  }, [groupedNovels, selectedGroupFilter]);

  const isFilteringByGroup = Boolean(groupedNovels && selectedGroupFilter);
  const activeGroupTotalCards = activeFilteredGroup ? activeFilteredGroup.novels.length : 0;
  const hasMoreActiveGroupCards = Boolean(
    isFilteringByGroup && activeGroupTotalCards > visibleCardLimit,
  );

  const totalMatchingGroups = groupedNovels ? groupedNovels.length : 0;
  const hasMoreCatalogGroups = Boolean(
    groupedNovels && !isFilteringByGroup && totalMatchingGroups > visibleGroupLimit,
  );

  React.useEffect(() => {
    const hasMore = isFilteringByGroup
      ? hasMoreActiveGroupCards
      : groupedNovels
        ? hasMoreCatalogGroups
        : hasMoreCatalogCards;
    if (!isActive || !hasMore) return;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          React.startTransition(() => {
            if (isFilteringByGroup) {
              setVisibleCardLimit((prev) =>
                prev >= activeGroupTotalCards
                  ? prev
                  : Math.min(activeGroupTotalCards, prev + VISIBLE_CARDS_BATCH),
              );
            } else if (groupedNovels) {
              setVisibleGroupLimit((prev) =>
                prev >= totalMatchingGroups
                  ? prev
                  : Math.min(totalMatchingGroups, prev + VISIBLE_GROUPS_BATCH),
              );
            } else {
              setVisibleCardLimit((prev) =>
                prev >= totalMatchingCards
                  ? prev
                  : Math.min(totalMatchingCards, prev + VISIBLE_CARDS_BATCH),
              );
            }
          });
        }
      },
      { rootMargin: '450px 0px' },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    isActive,
    isFilteringByGroup,
    hasMoreActiveGroupCards,
    activeGroupTotalCards,
    groupedNovels,
    hasMoreCatalogGroups,
    hasMoreCatalogCards,
    totalMatchingGroups,
    totalMatchingCards,
    visibleGroupLimit,
    visibleCardLimit,
  ]);

  const baseCurrentlyReadingNovels = React.useMemo(() => {
    return currentlyReadingNovelIds
      .map((id) => catalogNovels.find((n) => n.id === id))
      .filter((n): n is NovelMetadata => Boolean(n && n.available !== false));
  }, [currentlyReadingNovelIds, catalogNovels]);

  const hiddenOfflineCurrentlyReadingCount = React.useMemo(() => {
    if (!isOffline) return 0;
    let count = 0;
    for (const id of currentlyReadingNovelIds) {
      if (offlineNovelIdSet.has(id)) continue;
      const match = novels.find((n) => n.id === id);
      if (match && match.available !== false) count += 1;
    }
    return count;
  }, [isOffline, currentlyReadingNovelIds, offlineNovelIdSet, novels]);

  const wantToReadNovels = React.useMemo(() => {
    return wantToReadNovelIds
      .map((id) => catalogNovels.find((n) => n.id === id))
      .filter((n): n is NovelMetadata => Boolean(n && n.available !== false));
  }, [wantToReadNovelIds, catalogNovels]);

  const hiddenOfflineWantToReadCount = React.useMemo(() => {
    if (!isOffline) return 0;
    let count = 0;
    for (const id of wantToReadNovelIds) {
      if (offlineNovelIdSet.has(id)) continue;
      const match = novels.find((n) => n.id === id);
      if (match && match.available !== false) count += 1;
    }
    return count;
  }, [isOffline, wantToReadNovelIds, offlineNovelIdSet, novels]);

  const [activeShelfTab, setActiveShelfTab] = React.useState<ReadingShelfTab>(() => {
    try {
      const saved = localStorage.getItem('novelNavigator.activeShelfTab');
      return saved && saved.trim().length > 0 ? saved.trim() : 'currently-reading';
    } catch {
      return 'currently-reading';
    }
  });

  const handleMoveWantToReadToCurrentlyReading = React.useCallback(
    (id: string) => {
      if (onToggleCurrentlyReading && !currentlyReadingIdSet.has(id)) {
        onToggleCurrentlyReading(id);
      }
      if (onRemoveWantToRead) {
        onRemoveWantToRead(id);
      } else if (onToggleWantToRead && wantToReadIdSet.has(id)) {
        onToggleWantToRead(id);
      }
    },
    [
      onToggleCurrentlyReading,
      currentlyReadingIdSet,
      onRemoveWantToRead,
      onToggleWantToRead,
      wantToReadIdSet,
    ],
  );

  const handleSelectShelfTab = React.useCallback((tab: ReadingShelfTab) => {
    setActiveShelfTab(tab);
    try {
      localStorage.setItem('novelNavigator.activeShelfTab', tab);
    } catch {
      // ignore storage errors
    }
  }, []);

  const [bookInterestEvents, setBookInterestEvents] = React.useState<BookInterestEvent[]>(() =>
    getBookInterestEvents(),
  );
  const [dismissedWtrRecIds, setDismissedWtrRecIds] = React.useState<string[]>(() =>
    getDismissedWantToReadRecommendations(),
  );
  const [semanticWtrRecsBySeed, setSemanticWtrRecsBySeed] = React.useState<
    Record<string, SemanticSeedRecommendation[]>
  >({});

  React.useEffect(() => {
    const syncInterest = () => {
      setBookInterestEvents(getBookInterestEvents());
      setDismissedWtrRecIds(getDismissedWantToReadRecommendations());
    };
    syncInterest();
    return subscribeToBookInterest(syncInterest);
  }, [user?.uid]);

  const effectiveInterestEvents = React.useMemo<BookInterestEvent[]>(() => {
    if (wantToReadNovels.length > 0) return [];
    if (bookInterestEvents.length > 0) return bookInterestEvents;
    const fallback: BookInterestEvent[] = [];
    const seen = new Set<string>();
    const recentEntries = Object.entries(novelLastOpened)
      .filter(([, ts]) => ts > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    for (const [id, ts] of recentEntries) {
      seen.add(id);
      fallback.push({ novelId: id, type: 'reading-open', timestamp: ts });
    }
    const now = Date.now();
    for (const crNovelId of currentlyReadingNovelIds) {
      if (fallback.length >= 5) break;
      if (!seen.has(crNovelId)) {
        seen.add(crNovelId);
        fallback.push({ novelId: crNovelId, type: 'reading-open', timestamp: now });
      }
    }
    return fallback;
  }, [wantToReadNovels.length, bookInterestEvents, novelLastOpened, currentlyReadingNovelIds]);

  const topInterestSeedIds = React.useMemo(() => {
    if (wantToReadNovels.length > 0 || effectiveInterestEvents.length === 0) return [];
    return aggregateInterestSeeds(effectiveInterestEvents, Date.now(), 2).map((s) => s.novelId);
  }, [wantToReadNovels.length, effectiveInterestEvents]);

  React.useEffect(() => {
    if (
      !isActive ||
      isOffline ||
      activeShelfTab !== 'want-to-read' ||
      wantToReadNovels.length > 0 ||
      topInterestSeedIds.length === 0
    ) {
      return;
    }
    let cancelled = false;
    for (const seedId of topInterestSeedIds) {
      const cached = getCachedSemanticSeedRecommendations(seedId);
      if (cached) {
        setSemanticWtrRecsBySeed((prev) => (prev[seedId] ? prev : { ...prev, [seedId]: cached }));
        continue;
      }
      void fetchSemanticSeedRecommendations(seedId).then((items) => {
        if (cancelled || items.length === 0) return;
        setSemanticWtrRecsBySeed((prev) => ({ ...prev, [seedId]: items }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [isActive, isOffline, activeShelfTab, wantToReadNovels.length, topInterestSeedIds]);

  const wantToReadRecommendations = React.useMemo(() => {
    if (wantToReadNovels.length > 0 || effectiveInterestEvents.length === 0) {
      return [];
    }
    const excludeIds = new Set<string>();
    for (const id of wantToReadIdSet) excludeIds.add(id);
    for (const id of currentlyReadingIdSet) excludeIds.add(id);
    for (const id of completedIdSet) excludeIds.add(id);
    for (const id of dismissedWtrRecIds) excludeIds.add(id);
    return computeWantToReadRecommendations({
      events: effectiveInterestEvents,
      allNovels: catalogNovels,
      excludeNovelIds: excludeIds,
      semanticBySeed: semanticWtrRecsBySeed,
      limit: 6,
    });
  }, [
    wantToReadNovels.length,
    effectiveInterestEvents,
    wantToReadIdSet,
    currentlyReadingIdSet,
    completedIdSet,
    dismissedWtrRecIds,
    catalogNovels,
    semanticWtrRecsBySeed,
  ]);

  const mostRecentReadings = React.useMemo(() => {
    const availableById = new Map<string, NovelMetadata>();
    for (const n of catalogNovels) {
      if (n.available !== false) {
        availableById.set(n.id, n);
      }
    }

    const candidates = new Map<
      string,
      { novel: NovelMetadata; timestamp: number; matchedHistory: ReadingHistoryEntry | null }
    >();

    for (const [id, ts] of Object.entries(novelLastOpened)) {
      if (ts > 0) {
        const match = availableById.get(id);
        if (match) {
          candidates.set(id, { novel: match, timestamp: ts, matchedHistory: null });
        }
      }
    }

    for (const [id, entry] of Object.entries(latestHistoryByNovel)) {
      if (!entry || entry.readAt <= 0) continue;
      const histNovel = availableById.get(id);
      if (!histNovel) continue;
      const existing = candidates.get(id);
      if (!existing) {
        candidates.set(id, {
          novel: histNovel,
          timestamp: entry.readAt,
          matchedHistory: entry,
        });
      } else {
        existing.matchedHistory = entry;
        if (entry.readAt > existing.timestamp) {
          existing.timestamp = entry.readAt;
        }
      }
    }

    return Array.from(candidates.values())
      .sort((a, b) => {
        if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
        return a.novel.title.localeCompare(b.novel.title);
      })
      .slice(0, 50)
      .map(({ novel: itemNovel, timestamp, matchedHistory }) => {
        const activeEdition = novelActiveEdition[itemNovel.id];
        const defaultVersion: BookVersion =
          itemNovel.allowedVersions && !itemNovel.allowedVersions.includes('unabridged')
            ? 'abridged'
            : 'unabridged';
        const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
        const totalPages =
          activeEdition?.total && activeEdition.total > 0
            ? activeEdition.total
            : novelPageProgress[itemNovel.id]?.total ||
              getNovelBookPageCount(itemNovel.id, editionVersion) ||
              1;
        const readPages =
          activeEdition?.read ?? novelPageProgress[itemNovel.id]?.read ?? 0;
        const percent = Math.min(
          100,
          Math.max(0, activeEdition?.percent ?? novelCompletions[itemNovel.id] ?? 0),
        );

        const locationText =
          matchedHistory?.chapterTitle ||
          activeEdition?.chapterTitle ||
          (matchedHistory && typeof matchedHistory.chapterIndex === 'number'
            ? `Ch. ${matchedHistory.chapterIndex + 1}`
            : '');

        return {
          novel: itemNovel,
          timestamp,
          editionVersion,
          readPages,
          totalPages,
          percent,
          locationText,
        };
      });
  }, [catalogNovels, novelLastOpened, latestHistoryByNovel, novelActiveEdition, novelPageProgress, novelCompletions]);

  const [selectedCrNovelId, setSelectedCrNovelId] = React.useState<string | null>(null);
  const [confirmClearCurrentlyReading, setConfirmClearCurrentlyReading] = React.useState(false);
  const [isCurrentlyReadingCollapsed, setIsCurrentlyReadingCollapsed] = React.useState<boolean>(() => {
    try {
      return localStorage.getItem('novelNavigator.currentlyReadingCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [catalogViewMode, setCatalogViewMode] = React.useState<'cards' | 'list' | 'covers' | 'small-covers'>(() => {
    try {
      const saved = localStorage.getItem('novelNavigator.catalogViewMode');
      if (saved === 'list' || saved === 'covers' || saved === 'small-covers' || saved === 'cards') {
        return saved;
      }
      return 'covers';
    } catch {
      return 'covers';
    }
  });

  // Proactively prewarm upcoming cover thumbnails ahead of scrolling so covers render on frame 0
  React.useEffect(() => {
    if (!isActive || catalogViewMode === 'list' || isOffline) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const sourceList = isFilteringByGroup
      ? activeFilteredGroup?.novels || []
      : sortedNovels;
    if (sourceList.length === 0) return;

    // Prewarm upcoming covers after visible above-the-fold covers finish so we never starve initial paint
    const prewarmStart = Math.min(sourceList.length, 16);
    const prewarmEnd = Math.min(sourceList.length, visibleCardLimit + 36);
    const candidates = sourceList
      .slice(prewarmStart, prewarmEnd)
      .map((n) => n.coverImage)
      .filter((src): src is string => Boolean(src));

    if (candidates.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const CONCURRENCY = 3;

    const runWorker = async () => {
      while (!cancelled && cursor < candidates.length) {
        const src = candidates[cursor++];
        await prewarmLandingCoverThumbnail(src, coverRefreshVersion);
      }
    };

    const startWorkers = () => {
      if (cancelled) return;
      for (let i = 0; i < Math.min(CONCURRENCY, candidates.length); i++) {
        void runWorker();
      }
    };

    let idleHandle: number | null = null;
    let fallbackTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleHandle = window.requestIdleCallback(startWorkers, { timeout: 1200 });
    } else {
      fallbackTimer = globalThis.setTimeout(startWorkers, 700);
    }

    return () => {
      cancelled = true;
      if (idleHandle !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
      if (fallbackTimer !== null) {
        globalThis.clearTimeout(fallbackTimer);
      }
    };
  }, [
    isActive,
    isOffline,
    catalogViewMode,
    isFilteringByGroup,
    activeFilteredGroup,
    sortedNovels,
    visibleCardLimit,
    coverRefreshVersion,
  ]);

  const [draggingCrId, setDraggingCrId] = React.useState<string | null>(null);
  const [crDragPreviewIds, setCrDragPreviewIds] = React.useState<string[] | null>(null);
  const [crDragOverlayMetrics, setCrDragOverlayMetrics] = React.useState<{
    width: number;
    height: number;
    initialX: number;
    initialY: number;
  } | null>(null);

  React.useEffect(() => {
    try {
      localStorage.setItem(
        'novelNavigator.currentlyReadingCollapsed',
        String(isCurrentlyReadingCollapsed),
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [isCurrentlyReadingCollapsed]);

  React.useEffect(() => {
    try {
      localStorage.setItem('novelNavigator.catalogViewMode', catalogViewMode);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [catalogViewMode]);

  const toggleCurrentlyReadingCollapsed = React.useCallback(() => {
    if (draggingCrId) return;
    setIsCurrentlyReadingCollapsed((prev) => {
      const next = !prev;
      if (next) {
        setSelectedCrNovelId(null);
        setConfirmClearCurrentlyReading(false);
      }
      return next;
    });
  }, [draggingCrId]);

  React.useEffect(() => {
    if (selectedCrNovelId && !baseCurrentlyReadingNovels.some((n) => n.id === selectedCrNovelId)) {
      setSelectedCrNovelId(null);
    }
    if (confirmClearCurrentlyReading && baseCurrentlyReadingNovels.length <= 1) {
      setConfirmClearCurrentlyReading(false);
    }
  }, [selectedCrNovelId, confirmClearCurrentlyReading, baseCurrentlyReadingNovels]);

  React.useEffect(() => {
    if (!isActive || (!selectedCrNovelId && !confirmClearCurrentlyReading)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !draggingCrId) {
        setSelectedCrNovelId(null);
        setConfirmClearCurrentlyReading(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, selectedCrNovelId, confirmClearCurrentlyReading, draggingCrId]);

  const mergeReorderedCurrentlyReadingIds = React.useCallback(
    (reorderedVisibleIds: string[]) => {
      if (!isOffline || hiddenOfflineCurrentlyReadingCount === 0) {
        return reorderedVisibleIds;
      }
      const visibleSet = new Set(reorderedVisibleIds);
      let cursor = 0;
      const merged = currentlyReadingNovelIds.map((id) =>
        visibleSet.has(id) && cursor < reorderedVisibleIds.length
          ? reorderedVisibleIds[cursor++]
          : id,
      );
      while (cursor < reorderedVisibleIds.length) {
        merged.push(reorderedVisibleIds[cursor++]);
      }
      return merged;
    },
    [isOffline, hiddenOfflineCurrentlyReadingCount, currentlyReadingNovelIds],
  );

  const handleClearCurrentlyReading = React.useCallback(() => {
    if (isOffline && hiddenOfflineCurrentlyReadingCount > 0 && onRemoveCurrentlyReading) {
      baseCurrentlyReadingNovels.forEach((n) => onRemoveCurrentlyReading(n.id));
    } else if (onClearCurrentlyReading) {
      onClearCurrentlyReading();
    } else if (onRemoveCurrentlyReading) {
      baseCurrentlyReadingNovels.forEach((n) => onRemoveCurrentlyReading(n.id));
    }
    setSelectedCrNovelId(null);
    setConfirmClearCurrentlyReading(false);
  }, [
    isOffline,
    hiddenOfflineCurrentlyReadingCount,
    onClearCurrentlyReading,
    onRemoveCurrentlyReading,
    baseCurrentlyReadingNovels,
  ]);

  const crGridRef = React.useRef<HTMLDivElement | null>(null);
  const crFloatingOverlayRef = React.useRef<HTMLDivElement | null>(null);
  const crLatestOverlayPosRef = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const crDragPreviewIdsRef = React.useRef<string[] | null>(null);
  const crSuppressClickUntilRef = React.useRef<number>(0);

  interface CrSlotRect {
    left: number;
    top: number;
    width: number;
    height: number;
    cx: number;
    cy: number;
  }

  interface CrDragSession {
    phase: 'pending' | 'dragging';
    novelId: string;
    pointerId: number;
    pointerType: string;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    offsetX: number;
    offsetY: number;
    cardWidth: number;
    cardHeight: number;
    threshold: number;
    cardEl: HTMLElement | null;
    slotRects: CrSlotRect[];
    currentIds: string[];
    currentIndex: number;
  }

  const crDragSessionRef = React.useRef<CrDragSession | null>(null);
  const crCleanupListenersRef = React.useRef<(() => void) | null>(null);
  const crAutoScrollRafRef = React.useRef<number | null>(null);

  const currentlyReadingNovels = React.useMemo(() => {
    if (!crDragPreviewIds) return baseCurrentlyReadingNovels;
    const byId = new Map(baseCurrentlyReadingNovels.map((n) => [n.id, n]));
    const ordered = crDragPreviewIds
      .map((id) => byId.get(id))
      .filter((n): n is NovelMetadata => Boolean(n));
    for (const n of baseCurrentlyReadingNovels) {
      if (!crDragPreviewIds.includes(n.id)) ordered.push(n);
    }
    return ordered;
  }, [baseCurrentlyReadingNovels, crDragPreviewIds]);

  const canReorderCurrentlyReading = Boolean(
    onReorderCurrentlyReading && baseCurrentlyReadingNovels.length > 1
  );

  const visibleCatalogTranslationTexts = React.useMemo(() => {
    if (!isActive || isOffline) return [] as string[];
    const list: string[] = [];
    const pushNovel = (n: NovelMetadata, includeBlurb: boolean) => {
      if (n.title) list.push(n.title);
      const genre = Array.isArray(n.genre) ? n.genre[0] : n.genre;
      if (genre) list.push(genre);
      if (includeBlurb) {
        const quick = getQuickBookOverview(n.id, n.description, importQueueNotesByNovelId[n.id]);
        if (quick) list.push(quick);
      }
    };
    for (const cr of baseCurrentlyReadingNovels) {
      pushNovel(cr, false);
      const activeEd = novelActiveEdition[cr.id];
      if (activeEd?.chapterTitle) list.push(activeEd.chapterTitle);
      if (activeEd?.sceneTitle) list.push(activeEd.sceneTitle);
    }
    const sourceList = isFilteringByGroup
      ? activeFilteredGroup?.novels || []
      : sortedNovels;
    const cap = Math.min(sourceList.length, Math.max(visibleCardLimit, 36));
    const includeBlurb = catalogViewMode === 'list';
    for (let i = 0; i < cap; i++) {
      pushNovel(sourceList[i], includeBlurb);
    }
    return list;
  }, [
    isActive,
    isOffline,
    baseCurrentlyReadingNovels,
    novelActiveEdition,
    isFilteringByGroup,
    activeFilteredGroup,
    sortedNovels,
    visibleCardLimit,
    catalogViewMode,
    importQueueNotesByNovelId,
  ]);

  useTranslatedTexts(visibleCatalogTranslationTexts, {
    enabled: isActive && !isOffline,
  });

  const draggingCrPreviewIndex = React.useMemo(() => {
    if (!draggingCrId) return -1;
    return currentlyReadingNovels.findIndex((n) => n.id === draggingCrId);
  }, [draggingCrId, currentlyReadingNovels]);

  const stopCrAutoScroll = React.useCallback(() => {
    if (crAutoScrollRafRef.current !== null) {
      cancelAnimationFrame(crAutoScrollRafRef.current);
      crAutoScrollRafRef.current = null;
    }
  }, []);

  const clearCrDragState = React.useCallback(() => {
    stopCrAutoScroll();
    if (crCleanupListenersRef.current) {
      crCleanupListenersRef.current();
      crCleanupListenersRef.current = null;
    }
    crDragSessionRef.current = null;
    crDragPreviewIdsRef.current = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    setDraggingCrId(null);
    setCrDragPreviewIds(null);
    setCrDragOverlayMetrics(null);
  }, [stopCrAutoScroll]);

  const commitCrDrag = React.useCallback(() => {
    const finalIds = crDragPreviewIdsRef.current;
    clearCrDragState();
    if (finalIds && onReorderCurrentlyReading) {
      onReorderCurrentlyReading(mergeReorderedCurrentlyReadingIds(finalIds));
    }
  }, [clearCrDragState, onReorderCurrentlyReading, mergeReorderedCurrentlyReadingIds]);

  const cancelCrDrag = React.useCallback(() => {
    clearCrDragState();
  }, [clearCrDragState]);

  React.useEffect(() => {
    return () => {
      if (crAutoScrollRafRef.current !== null) {
        cancelAnimationFrame(crAutoScrollRafRef.current);
      }
      if (crCleanupListenersRef.current) {
        crCleanupListenersRef.current();
        crCleanupListenersRef.current = null;
      }
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, []);

  const updateCrDropPreviewFromPoint = React.useCallback((clientX: number, clientY: number) => {
    const session = crDragSessionRef.current;
    const gridEl = crGridRef.current;
    if (!session || session.phase !== 'dragging' || !gridEl || session.slotRects.length === 0) return;

    // Position the floating card overlay directly via DOM transform for 60-120fps responsiveness
    const x = clientX - session.offsetX;
    const y = clientY - session.offsetY;
    crLatestOverlayPosRef.current = { x, y };
    if (crFloatingOverlayRef.current) {
      crFloatingOverlayRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    const gridRect = gridEl.getBoundingClientRect();
    const ptrX = clientX - gridRect.left;
    const ptrY = clientY - gridRect.top;

    // Hit-test against the fixed static slot rectangles measured at drag start so spring animations never cause oscillation
    let targetIndex = -1;
    for (let i = 0; i < session.slotRects.length; i++) {
      const r = session.slotRects[i];
      if (ptrX >= r.left && ptrX <= r.left + r.width && ptrY >= r.top && ptrY <= r.top + r.height) {
        targetIndex = i;
        break;
      }
    }

    // If pointer is in a grid gap or slightly outside the grid edge, smoothly snap to the nearest slot with hysteresis
    if (targetIndex === -1) {
      const margin = 96;
      const nearGrid =
        ptrX >= -margin &&
        ptrX <= gridRect.width + margin &&
        ptrY >= -margin &&
        ptrY <= gridRect.height + margin;

      if (nearGrid) {
        let bestIdx = session.currentIndex;
        let bestDist = Infinity;
        let currentDist = Infinity;
        for (let i = 0; i < session.slotRects.length; i++) {
          const r = session.slotRects[i];
          const dist = Math.hypot(ptrX - r.cx, ptrY - r.cy);
          if (i === session.currentIndex) currentDist = dist;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        if (bestIdx !== session.currentIndex && bestDist + 10 < currentDist) {
          targetIndex = bestIdx;
        }
      }
    }

    if (targetIndex !== -1 && targetIndex !== session.currentIndex && targetIndex < session.currentIds.length) {
      const next = [...session.currentIds];
      const [moved] = next.splice(session.currentIndex, 1);
      if (moved) {
        next.splice(targetIndex, 0, moved);
        session.currentIds = next;
        session.currentIndex = targetIndex;
        crDragPreviewIdsRef.current = next;
        setCrDragPreviewIds(next);
      }
    }
  }, []);

  const startCrPointerDrag = React.useCallback(
    (e: React.PointerEvent<HTMLElement>, novelId: string, fromHandle: boolean) => {
      if (!canReorderCurrentlyReading && !onRemoveCurrentlyReading && !onToggleCurrentlyReading) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      if (!fromHandle) {
        // On touch devices, reserve card body touches for scrolling; drag via the dedicated grip handle
        if (e.pointerType === 'touch') return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;
      } else {
        e.stopPropagation();
        if (e.pointerType === 'touch') {
          e.preventDefault();
        }
      }

      const gridEl = crGridRef.current;
      const cardEl = (e.currentTarget.closest('[data-cr-card-id]') as HTMLElement | null) ?? null;
      if (!gridEl || !cardEl) return;

      // Clear any stale drag listeners before starting a new gesture
      if (crCleanupListenersRef.current) {
        crCleanupListenersRef.current();
        crCleanupListenersRef.current = null;
      }

      const rect = cardEl.getBoundingClientRect();
      const initialIds = baseCurrentlyReadingNovels.map((n) => n.id);
      const startIndex = initialIds.indexOf(novelId);
      if (startIndex === -1) return;

      crDragSessionRef.current = {
        phase: 'pending',
        novelId,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startClientX: e.clientX,
        startClientY: e.clientY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        cardWidth: rect.width,
        cardHeight: rect.height,
        threshold: fromHandle ? 3 : 6,
        cardEl,
        slotRects: [],
        currentIds: initialIds,
        currentIndex: startIndex,
      };

      const runAutoScroll = () => {
        const session = crDragSessionRef.current;
        if (!session || session.phase !== 'dragging') {
          crAutoScrollRafRef.current = null;
          return;
        }
        const edge = 72;
        const y = session.lastClientY;
        let delta = 0;
        if (y < edge) {
          delta = -Math.ceil(((edge - y) / edge) * 12);
        } else if (y > window.innerHeight - edge) {
          delta = Math.ceil(((y - (window.innerHeight - edge)) / edge) * 12);
        }
        if (delta !== 0) {
          window.scrollBy(0, delta);
          updateCrDropPreviewFromPoint(session.lastClientX, session.lastClientY);
        }
        crAutoScrollRafRef.current = requestAnimationFrame(runAutoScroll);
      };

      const activateDrag = (clientX: number, clientY: number) => {
        const session = crDragSessionRef.current;
        const grid = crGridRef.current;
        if (!session || !grid) return;

        const gridRect = grid.getBoundingClientRect();
        const cardNodes = Array.from(grid.querySelectorAll<HTMLElement>('[data-cr-card-id]'));
        session.slotRects = cardNodes.map((node) => {
          const r = node.getBoundingClientRect();
          const left = r.left - gridRect.left;
          const top = r.top - gridRect.top;
          return {
            left,
            top,
            width: r.width,
            height: r.height,
            cx: left + r.width / 2,
            cy: top + r.height / 2,
          };
        });

        // Re-measure card dimensions right at activation for pixel-perfect overlay alignment
        if (session.cardEl) {
          const freshRect = session.cardEl.getBoundingClientRect();
          session.cardWidth = freshRect.width;
          session.cardHeight = freshRect.height;
          session.offsetX = Math.max(0, Math.min(freshRect.width, session.startClientX - freshRect.left));
          session.offsetY = Math.max(0, Math.min(freshRect.height, session.startClientY - freshRect.top));
        }

        session.phase = 'dragging';
        crDragPreviewIdsRef.current = session.currentIds;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';

        const initialX = clientX - session.offsetX;
        const initialY = clientY - session.offsetY;
        crLatestOverlayPosRef.current = { x: initialX, y: initialY };

        setCrDragOverlayMetrics({
          width: session.cardWidth,
          height: session.cardHeight,
          initialX,
          initialY,
        });
        setDraggingCrId(session.novelId);
        setCrDragPreviewIds(session.currentIds);

        if (crAutoScrollRafRef.current === null) {
          crAutoScrollRafRef.current = requestAnimationFrame(runAutoScroll);
        }
      };

      const handlePointerMove = (ev: PointerEvent) => {
        const session = crDragSessionRef.current;
        if (!session || ev.pointerId !== session.pointerId) return;

        session.lastClientX = ev.clientX;
        session.lastClientY = ev.clientY;

        if (session.phase === 'pending') {
          const dist = Math.hypot(
            ev.clientX - session.startClientX,
            ev.clientY - session.startClientY
          );
          if (dist < session.threshold) return;
          activateDrag(ev.clientX, ev.clientY);
        }

        if (ev.cancelable) ev.preventDefault();
        updateCrDropPreviewFromPoint(ev.clientX, ev.clientY);
      };

      const handlePointerUp = (ev: PointerEvent) => {
        const session = crDragSessionRef.current;
        if (!session || ev.pointerId !== session.pointerId) return;
        const wasDragging = session.phase === 'dragging';
        if (wasDragging) {
          crSuppressClickUntilRef.current = Date.now() + 260;
          const elementsAtDrop =
            typeof document.elementsFromPoint === 'function'
              ? document.elementsFromPoint(ev.clientX, ev.clientY)
              : [];
          const dropShelfEl = elementsAtDrop.find((el) =>
            el.closest?.('[data-shelf-drop-id]'),
          )?.closest('[data-shelf-drop-id]') as HTMLElement | null;
          const targetShelfId = dropShelfEl?.getAttribute('data-shelf-drop-id');
          const hitRemoveZone = elementsAtDrop.some((el) =>
            Boolean(el.closest?.('[data-shelf-remove-zone="true"]')),
          );

          if (targetShelfId && targetShelfId !== 'currently-reading') {
            const draggedNovelId = session.novelId;
            clearCrDragState();
            handleDropBookOnShelf(draggedNovelId, targetShelfId, 'currently-reading');
            return;
          }
          if (hitRemoveZone) {
            const draggedNovelId = session.novelId;
            clearCrDragState();
            handleRemoveBookFromShelf('currently-reading', draggedNovelId);
            return;
          }
          commitCrDrag();
        } else {
          clearCrDragState();
        }
      };

      const handlePointerCancel = (ev: PointerEvent) => {
        const session = crDragSessionRef.current;
        if (!session || ev.pointerId !== session.pointerId) return;
        cancelCrDrag();
      };

      const handleKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' && crDragSessionRef.current?.phase === 'dragging') {
          ev.preventDefault();
          cancelCrDrag();
        }
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
      window.addEventListener('keydown', handleKeyDown);

      crCleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        window.removeEventListener('keydown', handleKeyDown);
      };
    },
    [
      baseCurrentlyReadingNovels,
      canReorderCurrentlyReading,
      onRemoveCurrentlyReading,
      onToggleCurrentlyReading,
      handleDropBookOnShelf,
      handleRemoveBookFromShelf,
      cancelCrDrag,
      clearCrDragState,
      commitCrDrag,
      updateCrDropPreviewFromPoint,
    ]
  );

  const moveCrByKeyboard = React.useCallback(
    (id: string, delta: -1 | 1) => {
      if (!onReorderCurrentlyReading) return;
      const ids = baseCurrentlyReadingNovels.map((n) => n.id);
      const idx = ids.indexOf(id);
      const targetIdx = idx + delta;
      if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
      const next = [...ids];
      next.splice(idx, 1);
      next.splice(targetIdx, 0, id);
      onReorderCurrentlyReading(mergeReorderedCurrentlyReadingIds(next));
    },
    [baseCurrentlyReadingNovels, onReorderCurrentlyReading, mergeReorderedCurrentlyReadingIds]
  );

  return (
    <div className={cn(
      "relative min-h-screen w-full max-w-full overflow-x-clip overscroll-x-none touch-pan-y font-serif transition-colors duration-300 pb-[env(safe-area-inset-bottom)]",
      isDarkMode ? "bg-[#0f0d0b] text-[#ece6dd]" : "bg-[#d0ba97] text-[#1b1109]"
    )}>
      {!isDarkMode && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none select-none z-0 light-paper-bg"
        />
      )}
      {/* Streamlined Top Header */}
      <header
        className={cn(
          "relative z-40 w-full max-w-full border-b shrink-0 transition-colors duration-200 pt-[env(safe-area-inset-top)]",
          isDarkMode
            ? "bg-[#13151a] border-[#232732] text-slate-100"
            : "light-vellum-header backdrop-blur-md text-[#1b1109]"
        )}
      >
        {/* Primary 3-Zone Top Bar */}
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-16 sm:h-[76px] flex items-center justify-between gap-2 sm:gap-8">
          {/* Zone 1: Brand Wordmark & Subtitle */}
          <div className="min-w-0 shrink-0">
            <h1 className="text-lg sm:text-2xl md:text-[26px] font-serif font-bold tracking-tight leading-none whitespace-nowrap">
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                aria-label="Novel Navigator home"
                className="text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm"
              >
                Novel Navigator
              </button>
            </h1>
            <p
              className={cn(
                "text-[11px] sm:text-[13px] font-serif italic leading-tight mt-0.5 whitespace-nowrap",
                isDarkMode ? "text-amber-300/80" : "text-[#6d3e0f]"
              )}
            >
              {t('brandSubtitle')}
            </p>
          </div>

          {/* Zone 2: Unified Top Search Bar */}
          <div className="hidden sm:flex flex-1 items-center justify-center gap-4 min-w-0 max-w-2xl">
            {(onJumpToPassage || onOpenLibrarySearch) && (
              <div
                ref={headerSearchContainerRef}
                data-tour="unified-search"
                className="relative w-full max-w-[320px] md:max-w-[400px] lg:max-w-[460px] min-w-[200px]"
              >
                <div
                  className={cn(
                    "flex items-center gap-2.5 h-10 sm:h-11 px-3 rounded-lg border text-xs sm:text-sm font-sans transition-all",
                    isHeaderSearchOpen
                      ? isDarkMode
                        ? "bg-[#191511] border-amber-500/60 text-slate-100 ring-1 ring-amber-500/25"
                        : "bg-[#f6ebd5]/95 border-[#8c5718]/70 text-[#1b1109] ring-1 ring-[#8c5718]/20 shadow-sm"
                      : isDarkMode
                        ? "bg-[#1a1d24] border-[#2b303d] text-slate-300 hover:border-amber-500/50"
                        : "light-vellum-inset text-[#2e1c0e] hover:border-[#7c5324]/70 hover:bg-[#e8d5b6]/75"
                  )}
                >
                  <SearchIcon className="w-4 h-4 shrink-0 opacity-75" />
                  {headerSearchTab !== 'all' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeaderSearchTab('all');
                        headerSearchInputRef.current?.focus();
                      }}
                      title={`Searching ${HEADER_SEARCH_TAB_LABELS[headerSearchTab]} only — click to search all`}
                      aria-label={`Remove ${HEADER_SEARCH_TAB_LABELS[headerSearchTab]} search scope`}
                      className={cn(
                        "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 transition-colors cursor-pointer border",
                        isDarkMode
                          ? "bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25"
                          : "bg-[#d5bb90] border-amber-300/80 text-amber-900 hover:bg-amber-100/80"
                      )}
                    >
                      <span>{HEADER_SEARCH_TAB_LABELS[headerSearchTab]}</span>
                      <X className="w-2.5 h-2.5 opacity-75" />
                    </button>
                  )}
                  <input
                    ref={headerSearchInputRef}
                    type="text"
                    value={headerSearchQuery}
                    onFocus={() => setIsHeaderSearchOpen(true)}
                    onClick={() => setIsHeaderSearchOpen(true)}
                    onChange={(e) => {
                      setHeaderSearchQuery(e.target.value);
                      if (!isHeaderSearchOpen) setIsHeaderSearchOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !headerSearchQuery && headerSearchTab !== 'all') {
                        e.preventDefault();
                        setHeaderSearchTab('all');
                      }
                    }}
                    placeholder={HEADER_SEARCH_TAB_PLACEHOLDERS[headerSearchTab]}
                    aria-label={HEADER_SEARCH_TAB_PLACEHOLDERS[headerSearchTab]}
                    aria-expanded={isHeaderSearchOpen}
                    aria-haspopup="listbox"
                    className={cn(
                      "w-full bg-transparent outline-none text-xs sm:text-sm font-sans min-w-0",
                      isDarkMode
                        ? "text-slate-100 placeholder:text-slate-400"
                        : "text-[#1b1109] placeholder:text-[#706558]"
                    )}
                  />
                  {headerSearchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderSearchQuery('');
                        headerSearchInputRef.current?.focus();
                      }}
                      aria-label="Clear search query"
                      className={cn(
                        "h-7 w-7 inline-flex items-center justify-center rounded transition-colors cursor-pointer shrink-0 touch-manipulation",
                        isDarkMode
                          ? "text-slate-400 hover:text-slate-100"
                          : "text-[#4a331f] hover:text-[#241910]"
                      )}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : isHeaderSearchOpen ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderSearchOpen(false);
                        headerSearchInputRef.current?.blur();
                      }}
                      aria-label="Close search"
                      className={cn(
                        "h-7 w-7 inline-flex items-center justify-center rounded transition-colors cursor-pointer shrink-0 touch-manipulation",
                        isDarkMode
                          ? "text-slate-300 hover:text-white hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#1b1109] hover:bg-black/10"
                      )}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <kbd
                      aria-hidden="true"
                      className={cn(
                        "px-1.5 py-0.5 text-[10px] font-mono leading-none rounded border shrink-0",
                        isDarkMode
                          ? "border-[#313746] bg-[#13151a] text-slate-400"
                          : "border-[#9b7d53] bg-[#dcc7a5] text-[#4a331f]"
                      )}
                    >
                      /
                    </kbd>
                  )}
                </div>

                {/* Anchored Unified Search Results Dropdown */}
                {isHeaderSearchOpen && (
                  <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[min(700px,calc(100vw-2rem))] lg:w-[min(800px,calc(100vw-12rem))] z-[120]">
                    <React.Suspense
                      fallback={
                        <div
                          className={cn(
                            "rounded-xl border shadow-2xl p-6 flex items-center justify-center gap-2 text-xs font-sans",
                            isDarkMode
                              ? "bg-[#15120f] border-[#2e2822] text-[#9c9284]"
                              : "bg-[#dcc7a5] border-[#ad9168] text-[#4e3621]"
                          )}
                        >
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Loading search...</span>
                        </div>
                      }
                    >
                      <LibrarySearchModal
                        variant="inline"
                        isOpen={isHeaderSearchOpen}
                        onClose={() => {
                          setIsHeaderSearchOpen(false);
                          headerSearchInputRef.current?.blur();
                        }}
                        novels={catalogNovels}
                        isDarkMode={isDarkMode}
                        controlledQuery={headerSearchQuery}
                        onControlledQueryChange={setHeaderSearchQuery}
                        controlledTab={headerSearchTab}
                        onControlledTabChange={setHeaderSearchTab}
                        externalInputRef={headerSearchInputRef}
                        highlights={highlights}
                        bookmarks={bookmarks}
                        recentBooks={mostRecentReadings}
                        currentlyReadingNovelIds={currentlyReadingNovelIds}
                        onToggleCurrentlyReading={onToggleCurrentlyReading}
                        activeUserId={user?.uid ?? null}
                        onSelectBook={(id) => {
                          setIsHeaderSearchOpen(false);
                          onSelect(id);
                        }}
                        onContinueReading={(novelId, version) => {
                          setIsHeaderSearchOpen(false);
                          if (onBeginReading) {
                            onBeginReading(novelId, version, readerViewMode);
                          } else {
                            onSelect(novelId);
                          }
                        }}
                        onSelectCharacter={(novelId, characterId) => {
                          setIsHeaderSearchOpen(false);
                          if (onSelectCharacterFromSearch) {
                            onSelectCharacterFromSearch(novelId, characterId);
                          } else if (onOpenDramatisPersonae) {
                            onOpenDramatisPersonae(novelId);
                          } else {
                            onSelect(novelId);
                          }
                        }}
                        onSelectHighlight={(highlight) => {
                          setIsHeaderSearchOpen(false);
                          if (onSelectHighlightFromSearch) {
                            onSelectHighlightFromSearch(highlight);
                          } else if (onJumpToPassage) {
                            onJumpToPassage({
                              novelId: highlight.novelId,
                              version: highlight.version || 'unabridged',
                              chapterIndex: highlight.chapterIndex,
                              sceneIndex: highlight.sceneIndex,
                              dialogueIndex: highlight.dialogueIndex,
                              chapterTitle: highlight.chapterTitle,
                              sceneTitle: highlight.sceneTitle,
                              matchText: highlight.text,
                            });
                          }
                        }}
                        onSelectBookmark={(bookmark) => {
                          setIsHeaderSearchOpen(false);
                          if (onSelectBookmarkFromSearch) {
                            onSelectBookmarkFromSearch(bookmark);
                          } else if (onJumpToPassage) {
                            onJumpToPassage({
                              novelId: bookmark.novelId,
                              version: bookmark.version || 'unabridged',
                              chapterIndex: bookmark.chapterIndex,
                              sceneIndex: bookmark.sceneIndex,
                              dialogueIndex: bookmark.dialogueIndex,
                              chapterTitle: bookmark.chapterTitle,
                              sceneTitle: bookmark.sceneTitle,
                              matchText: bookmark.previewText,
                            });
                          }
                        }}
                        onSelectChat={(session) => {
                          setIsHeaderSearchOpen(false);
                          if (onSelectChatFromSearch) {
                            onSelectChatFromSearch(session);
                          } else {
                            onSelect(session.novelId);
                          }
                        }}
                        onJumpToPassage={(target) => {
                          setIsHeaderSearchOpen(false);
                          if (onJumpToPassage) {
                            onJumpToPassage(target);
                          } else {
                            onSelect(target.novelId);
                          }
                        }}
                      />
                    </React.Suspense>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Zone 3: Compact Utility Icons & Account */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0 font-sans">
            {onOpenLibrarySearch && (
              <button
                type="button"
                onClick={() => onOpenLibrarySearch()}
                aria-label="Search library"
                title="Search books, chapters, scenes, and text"
                className={cn(
                  "sm:hidden h-8 w-8 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                  isDarkMode
                    ? "text-amber-300 hover:text-amber-200 hover:bg-white/10"
                    : "text-amber-800 hover:text-amber-950 hover:bg-[#d9c6a8]"
                )}
              >
                <SearchIcon className="w-4 h-4" />
              </button>
            )}
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                aria-label={isDarkMode ? t('switchToLightMode') : t('switchToDarkMode')}
                title={isDarkMode ? t('switchToLightMode') : t('switchToDarkMode')}
                className={cn(
                  "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                  isDarkMode
                    ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                    : "text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]"
                )}
              >
                {isDarkMode ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            )}

            <LanguageSelector isDarkMode={isDarkMode} variant="header" />

            {user?.email?.toLowerCase() !== 'jwalter1@gmail.com' && (
              <>
                <a
                  href="/intro"
                  aria-label="Interactive Introduction & Video Tour"
                  title="Interactive Introduction & Video Tour"
                  className={cn(
                    "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "text-amber-300/90 hover:text-amber-200 hover:bg-white/10"
                      : "text-[#7a4b2a] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  <Sparkles className="w-4 h-4" />
                </a>

                <a
                  href="/features"
                  aria-label="Features & Reader Guide"
                  title="Features & Reader Guide"
                  className={cn(
                    "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                      : "text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  <HelpCircle className="w-4 h-4" />
                </a>

                <a
                  href="/support"
                  aria-label="Support & Donate to Novel Navigator"
                  title="Support & Donate to Novel Navigator"
                  className={cn(
                    "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "text-rose-400/90 hover:text-rose-300 hover:bg-white/10"
                      : "text-[#9f2b2b] hover:text-[#7a1d1d] hover:bg-[#d9c6a8]"
                  )}
                >
                  <Heart className="w-4 h-4" />
                </a>
              </>
            )}

            {onOpenOfflineLibrary && (
              <button
                type="button"
                onClick={onOpenOfflineLibrary}
                aria-label={
                  isOffline
                    ? `${t('offlineActive')} (${t('offlineReadyCount', { count: offlineNovelIdSet.size })})`
                    : `${t('offlineLibrary')} (${t('offlineReadyCount', { count: offlineNovelIdSet.size })})`
                }
                title={
                  isOffline
                    ? `${t('offlineActive')} · ${t('offlineReadyCount', { count: offlineNovelIdSet.size })}`
                    : `${t('offlineLibrary')} (${t('offlineReadyCount', { count: offlineNovelIdSet.size })})`
                }
                className={cn(
                  "relative h-8 sm:h-9 rounded-md inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                  isOffline
                    ? "px-2.5 bg-amber-600/20 border border-amber-500/50 text-amber-400 hover:bg-amber-600/30"
                    : cn(
                        "w-8 sm:w-9",
                        isDarkMode
                          ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]"
                      )
                )}
              >
                {isOffline ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[11px] font-sans font-semibold hidden md:inline">
                      {t('offline')}
                    </span>
                  </>
                ) : (
                  <HardDriveDownload className="w-4 h-4" />
                )}
              </button>
            )}

            <PWAInstallButton variant="compact" isDarkMode={isDarkMode} />

            {user?.email === 'jwalter1@gmail.com' && (
              <>
                {onOpenCostDashboard && (
                  <button
                    type="button"
                    onClick={onOpenCostDashboard}
                    aria-label="API Cost Dashboard"
                    title="API Cost Dashboard"
                    className={cn(
                      "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                      isDarkMode
                        ? "text-slate-400 hover:text-amber-300 hover:bg-white/10"
                        : "text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]"
                    )}
                  >
                    <BarChart3 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  aria-label="Asset Generation Admin"
                  title="Asset Generation Admin"
                  className={cn(
                    "h-8 w-8 sm:h-9 sm:w-9 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                      : "text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  <Sparkles className="w-4 h-4" />
                </button>
              </>
            )}

            <div
              className={cn(
                "h-5 w-px mx-1 hidden sm:block",
                isDarkMode ? "bg-[#2a2f3c]" : "bg-[#aa8c60]"
              )}
              aria-hidden="true"
            />

            {user ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    if (onManageAccount) {
                      onManageAccount(e.currentTarget);
                    } else {
                      onLogout();
                    }
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={isAuthModalOpen}
                  title={`Manage account (${user.displayName || user.email || 'Signed in'})`}
                  aria-label="Manage account"
                  className={cn(
                    "rounded-full shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 transition-shadow",
                    isAuthModalOpen && "ring-2 ring-amber-600/70"
                  )}
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Account'}
                      className={cn(
                        "w-8 h-8 rounded-full shrink-0 object-cover border",
                        isDarkMode ? "border-[#2e3442]" : "border-[#9b7d53]"
                      )}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div
                      className={cn(
                        "w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 border",
                        isDarkMode
                          ? "bg-[#1e222c] border-[#2e3442] text-slate-200"
                          : "bg-[#bc9f75] border-[#9b7d53] text-[#21150c]"
                      )}
                    >
                      {user.displayName?.charAt(0) || 'U'}
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className={cn(
                    "hidden sm:inline-block text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm px-1.5 py-1",
                    isDarkMode
                      ? "text-slate-400 hover:text-white"
                      : "text-[#3d2817] hover:text-[#241910]"
                  )}
                >
                  {t('signOut')}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (!isGuestTourPaused) {
                      setGuestTourStepIndex(0);
                    }
                    setIsGuestTourPaused(false);
                    setIsGuestTourOpen(true);
                  }}
                  aria-label="Start interactive feature tour"
                  title="Take an interactive walkthrough tour of Novel Navigator"
                  className={cn(
                    "h-8 sm:h-9 px-2.5 sm:px-3 text-xs font-medium rounded-md inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "bg-[#1a1d24] border-[#2e3442] text-amber-300 hover:bg-[#232833] hover:border-amber-500/50"
                      : "light-vellum-btn text-[#6d3e0f]"
                  )}
                >
                  <Compass className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Tour</span>
                </button>
                <Button
                  ref={signInButtonRef}
                  data-tour="sign-in-cta"
                  variant="default"
                  size="sm"
                  onClick={(e) => onLogin(e.currentTarget)}
                  aria-haspopup="dialog"
                  aria-expanded={isAuthModalOpen}
                  className={cn(
                    "h-8 sm:h-9 px-3 sm:px-4 text-xs font-medium rounded-md shrink-0 whitespace-nowrap cursor-pointer border transition-all",
                    isDarkMode
                      ? "bg-slate-100 text-slate-900 border-transparent hover:bg-white"
                      : "light-walnut-btn"
                  )}
                >
                  <LogIn className="w-3.5 h-3.5 mr-1.5" />
                  <span>{t('signIn')}</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Hairline Utility Strip: Reading Summary + Mobile Nav Links */}
        <div
          className={cn(
            "border-t",
            isDarkMode
              ? "border-[#1f232d] bg-[#101217]"
              : "light-vellum-strip"
          )}
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-4 md:py-2.5 flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-4 md:gap-y-2 no-scrollbar font-sans text-xs">
            {/* Mobile Row 1: Reading Stats Summary */}
            <div
              className={cn(
                "flex items-center justify-between py-2 overflow-x-auto no-scrollbar touch-pan-x border-b md:contents",
                isDarkMode ? "border-[#1f232d]" : "border-[#8f6d42]/25"
              )}
            >
              <button
                ref={goalStatsButtonRef}
                data-tour="reading-goals"
                type="button"
                onClick={(e) => {
                  const trigger = e.currentTarget;
                  if (isGoalDetailsOpen && goalModalAnchorEl === trigger) {
                    setIsGoalDetailsOpen(false);
                    setGoalModalAnchorEl(null);
                    return;
                  }
                  setGoalModalInitialTab('overview');
                  setGoalModalInitialOverviewMode('daily');
                  setGoalModalInitialMetric(undefined);
                  setGoalModalAnchorEl(trigger);
                  setIsGoalDetailsOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={isGoalDetailsOpen}
                className={cn(
                  "inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm",
                  isGoalDetailsOpen
                    ? isDarkMode
                      ? "text-amber-300"
                      : "text-amber-800"
                    : isDarkMode
                      ? "text-slate-400 hover:text-slate-100"
                      : "text-[#3d2817] hover:text-[#241910]"
                )}
              title="Open reading goal and streak details"
            >
              {(() => {
                const totalWordsRead = Math.max(goalSummary.totalWords, readingHistoryWords);
                const totalWordPages = wordsToPages(totalWordsRead);
                return (
                  <span
                    onPointerDown={(e) => {
                      accumulationLastPointerTypeRef.current = e.pointerType;
                    }}
                    onMouseEnter={(e) => {
                      if (accumulationLastPointerTypeRef.current === 'touch') return;
                      openAccumulationPopover(e.currentTarget, 'pages');
                    }}
                    onMouseLeave={scheduleAccumulationPopoverClose}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeAccumulationPopoverImmediately();
                      setGoalModalInitialTab('overview');
                      setGoalModalInitialOverviewMode('cumulative');
                      setGoalModalInitialMetric('pages');
                      setGoalModalAnchorEl(goalStatsButtonRef.current || e.currentTarget);
                      setIsGoalDetailsOpen(true);
                    }}
                    title={`${totalWordsRead.toLocaleString()} words read (250 words/page) — hover or click for cumulative chart`}
                    className={cn(
                      "rounded-sm px-1 -mx-1 py-0.5 transition-colors",
                      accumulationPopoverAnchor && accumulationPopoverMetric === 'pages'
                        ? isDarkMode
                          ? "bg-amber-500/15 text-amber-200"
                          : "bg-amber-100/80 text-amber-900"
                        : isDarkMode
                          ? "hover:bg-amber-500/10"
                          : "hover:bg-amber-100/60"
                    )}
                  >
                    <strong
                      className={cn(
                        "font-semibold",
                        isDarkMode ? "text-slate-100" : "text-[#1b1109]"
                      )}
                    >
                      {formatPageCount(totalWordPages)}
                    </strong>{' '}
                    {totalWordPages === 1 ? t('page') : t('pages')}
                  </span>
                );
              })()}
              <span className="opacity-40" aria-hidden="true">·</span>
              <span
                onPointerDown={(e) => {
                  accumulationLastPointerTypeRef.current = e.pointerType;
                }}
                onMouseEnter={(e) => {
                  if (accumulationLastPointerTypeRef.current === 'touch') return;
                  openAccumulationPopover(e.currentTarget, 'time');
                }}
                onMouseLeave={scheduleAccumulationPopoverClose}
                onClick={(e) => {
                  e.stopPropagation();
                  closeAccumulationPopoverImmediately();
                  setGoalModalInitialTab('overview');
                  setGoalModalInitialOverviewMode('cumulative');
                  setGoalModalInitialMetric('time');
                  setGoalModalAnchorEl(goalStatsButtonRef.current || e.currentTarget);
                  setIsGoalDetailsOpen(true);
                }}
                title="Total reading time — hover or click for cumulative chart"
                className={cn(
                  "rounded-sm px-1 -mx-1 py-0.5 transition-colors",
                  accumulationPopoverAnchor && accumulationPopoverMetric === 'time'
                    ? isDarkMode
                      ? "bg-teal-500/15 text-teal-200"
                      : "bg-teal-100/80 text-teal-900"
                    : isDarkMode
                      ? "hover:bg-amber-500/10"
                      : "hover:bg-amber-100/60"
                )}
              >
                {(() => {
                  const safeTotal = Math.max(0, Math.floor(goalSummary.totalMinutes));
                  const hrs = Math.floor(safeTotal / 60);
                  const mins = safeTotal % 60;
                  return hrs > 0 ? (
                    <>
                      <strong
                        className={cn(
                          "font-semibold",
                          isDarkMode ? "text-slate-100" : "text-[#1b1109]"
                        )}
                      >
                        {hrs.toLocaleString()}h {mins}m
                      </strong>{' '}
                      {t('readTimeSuffix')}
                    </>
                  ) : (
                    <>
                      <strong
                        className={cn(
                          "font-semibold",
                          isDarkMode ? "text-slate-100" : "text-[#1b1109]"
                        )}
                      >
                        {mins}m
                      </strong>{' '}
                      {t('readTimeSuffix')}
                    </>
                  );
                })()}
              </span>
              <span
                onPointerDown={(e) => {
                  accumulationLastPointerTypeRef.current = e.pointerType;
                }}
                onMouseEnter={(e) => {
                  if (accumulationLastPointerTypeRef.current === 'touch') return;
                  openAccumulationPopover(e.currentTarget);
                }}
                onMouseLeave={scheduleAccumulationPopoverClose}
                onClick={(e) => {
                  e.stopPropagation();
                  closeAccumulationPopoverImmediately();
                  setGoalModalInitialTab('overview');
                  setGoalModalInitialOverviewMode('cumulative');
                  setGoalModalInitialMetric(accumulationPopoverMetric);
                  setGoalModalAnchorEl(goalStatsButtonRef.current || e.currentTarget);
                  setIsGoalDetailsOpen(true);
                }}
                title="View cumulative pages & reading time chart"
                className={cn(
                  "inline-flex items-center rounded-sm px-1 py-0.5 -ml-0.5 transition-colors",
                  accumulationPopoverAnchor
                    ? isDarkMode
                      ? "bg-amber-500/15"
                      : "bg-amber-100/80"
                    : isDarkMode
                      ? "hover:bg-amber-500/10"
                      : "hover:bg-amber-100/60"
                )}
              >
                <MiniAccumulationSparkline
                  points={accumulationSeries.points}
                  metric={accumulationPopoverMetric}
                  isDarkMode={isDarkMode}
                  isActive={Boolean(accumulationPopoverAnchor)}
                />
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              <span
                onPointerDown={(e) => {
                  streakLastPointerTypeRef.current = e.pointerType;
                }}
                onMouseEnter={(e) => {
                  if (streakLastPointerTypeRef.current === 'touch') return;
                  openStreakPopover(e.currentTarget);
                }}
                onMouseLeave={scheduleStreakPopoverClose}
                onClick={(e) => {
                  e.stopPropagation();
                  closeStreakPopoverImmediately();
                  setGoalModalInitialTab('calendar');
                  setGoalModalInitialOverviewMode('daily');
                  setGoalModalInitialMetric(undefined);
                  setGoalModalAnchorEl(goalStatsButtonRef.current || e.currentTarget);
                  setIsGoalDetailsOpen(true);
                }}
                className={cn(
                  "rounded-sm px-1 -mx-1 py-0.5 transition-colors",
                  streakPopoverAnchor
                    ? isDarkMode
                      ? "bg-amber-500/15 text-amber-200"
                      : "bg-amber-100/80 text-amber-900"
                    : isDarkMode
                      ? "hover:bg-amber-500/10"
                      : "hover:bg-amber-100/60"
                )}
              >
                <strong
                  className={cn(
                    "font-semibold",
                    goalSummary.currentStreak > 0 || goalSummary.goalMetToday
                      ? isDarkMode
                        ? "text-amber-300"
                        : "text-amber-700"
                      : isDarkMode
                        ? "text-slate-100"
                        : "text-[#1b1109]"
                  )}
                >
                  {goalSummary.currentStreak}d
                </strong>{' '}
                {t('streak')}
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              <span
                title={
                  goalSummary.goalType === 'minutes'
                    ? `Today: ${goalSummary.todayMinutes}m / ${goalSummary.dailyMinuteTarget}m daily time goal`
                    : goalSummary.goalType === 'pages'
                      ? `Today: ${formatPageCount(goalSummary.todayPages)} / ${goalSummary.dailyPageTarget.toLocaleString()} pages daily goal (250 words/page)`
                      : `Today: ${goalSummary.todayDialogues.toLocaleString()} / ${goalSummary.dailyDialogTarget.toLocaleString()} dialogs daily goal`
                }
                className={cn(
                  goalSummary.goalMetToday
                    ? isDarkMode
                      ? "text-emerald-400"
                      : "text-emerald-700"
                    : undefined
                )}
              >
                <strong className="font-semibold">{goalSummary.goalPercent}%</strong> {t('dailyGoal')}
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Mobile Row 2: Quick nav links (Highlights, History, Queue) + Session Goal */}
            <div className="flex items-center justify-between gap-3 py-2 overflow-x-auto no-scrollbar touch-pan-x md:contents">
              <nav
                aria-label="Library navigation"
                data-tour="library-nav"
                className="flex items-center gap-x-3.5 sm:gap-x-4 lg:gap-x-5 gap-y-1 shrink-0 md:shrink md:flex-wrap md:pl-2"
              >
              {onOpenBookmarks && (
                <button
                  ref={highlightsButtonRef}
                  type="button"
                  onPointerDown={(e) => {
                    highlightsLastPointerTypeRef.current = e.pointerType;
                  }}
                  onMouseEnter={(e) => {
                    if (highlightsLastPointerTypeRef.current === 'touch') return;
                    openHighlightsTooltip(e.currentTarget);
                  }}
                  onMouseLeave={scheduleHighlightsTooltipClose}
                  onClick={(e) => {
                    closeHighlightsTooltipImmediately();
                    onOpenBookmarks(e.currentTarget);
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={isBookmarksOpen}
                  aria-label="Open saved highlights and bookmarks"
                  className={cn(
                    "whitespace-nowrap font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm px-1 -mx-1 py-0.5",
                    isBookmarksOpen || highlightsTooltipAnchor
                      ? isDarkMode
                        ? "text-amber-300"
                        : "text-amber-800"
                      : isDarkMode
                        ? "text-slate-300 hover:text-white"
                        : "text-[#332112] hover:text-[#241910]"
                  )}
                >
                  {t('highlights')}
                  {highlightsCount + bookmarksCount > 0
                    ? ` (${highlightsCount + bookmarksCount})`
                    : ''}
                </button>
              )}
              {onOpenReadingHistory && (
                <button
                  ref={historyButtonRef}
                  type="button"
                  onPointerDown={(e) => {
                    historyLastPointerTypeRef.current = e.pointerType;
                  }}
                  onMouseEnter={(e) => {
                    if (historyLastPointerTypeRef.current === 'touch') return;
                    openHistoryTooltip(e.currentTarget);
                  }}
                  onMouseLeave={scheduleHistoryTooltipClose}
                  onClick={(e) => {
                    closeHistoryTooltipImmediately();
                    onOpenReadingHistory(e.currentTarget);
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={isReadingHistoryOpen}
                  aria-label={t('history')}
                  className={cn(
                    "hidden md:inline-flex items-center whitespace-nowrap font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm px-1 -mx-1 py-0.5",
                    isReadingHistoryOpen || historyTooltipAnchor
                      ? isDarkMode
                        ? "text-amber-300"
                        : "text-amber-800"
                      : isDarkMode
                        ? "text-slate-300 hover:text-white"
                        : "text-[#332112] hover:text-[#241910]"
                  )}
                >
                  {t('history')}
                  {readingHistoryCount > 0 ? ` (${readingHistoryCount})` : ''}
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  const trigger = e.currentTarget;
                  if (isImportQueueOpen && importQueueAnchorEl === trigger) {
                    setIsImportQueueOpen(false);
                    setImportQueueAnchorEl(null);
                    return;
                  }
                  setImportQueueAnchorEl(trigger);
                  setIsImportQueueOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={isImportQueueOpen}
                title={t('queue')}
                className={cn(
                  "whitespace-nowrap font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm",
                  isImportQueueOpen
                    ? isDarkMode
                      ? "text-amber-300"
                      : "text-amber-800"
                    : isDarkMode
                      ? "text-slate-300 hover:text-white"
                      : "text-[#332112] hover:text-[#241910]"
                )}
              >
                {t('queue')}{queuedBooksCount > 0 ? ` (${queuedBooksCount})` : ''}
              </button>
            </nav>

            {/* Session Goal Trigger + Quiet Catalog Count */}
            <div className="flex items-center gap-3 shrink-0">
              <SessionGoalTimerButton
                isDarkMode={isDarkMode}
                variant="menu"
                className="h-7 px-2.5 rounded-md"
              />
              <span
                className={cn(
                  "hidden md:inline whitespace-nowrap shrink-0 tabular-nums",
                  isDarkMode ? "text-slate-500" : "text-[#382413] font-medium"
                )}
              >
                {catalogNovels.length.toLocaleString()}{' '}
                {isOffline ? `${t('offline')} ` : ''}
                {catalogNovels.length === 1 ? t('work') : t('works')}
              </span>
            </div>
            </div>
          </div>
        </div>

        {/* Row 3: Attached Today Reading Timeline (identically styled strip) */}
        {isActive && (
          <div
            className={cn(
              "border-t",
              isDarkMode
                ? "border-[#1f232d] bg-[#101217]"
                : "light-vellum-strip"
            )}
          >
            <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2 font-sans text-xs">
              <React.Suspense fallback={null}>
                <TodayReadingTimeline
                  uid={user?.uid}
                  isDarkMode={isDarkMode}
                  novels={allCatalogNovels || novels}
                  variant="strip"
                  onSelectNovel={onSelect}
                  onSelectSession={onSelectSession}
                  onOpenFullTimeline={() => {
                    setGoalModalInitialTab('timeline');
                    setGoalModalAnchorEl(null);
                    setIsGoalDetailsOpen(true);
                  }}
                />
              </React.Suspense>
            </div>
          </div>
        )}
      </header>

      {/* Novel Grid */}
      <main className="relative z-[1] w-full max-w-7xl mx-auto px-3 sm:px-4 pt-5 pb-10 md:pt-6 md:pb-12 overflow-x-clip">
        {/* Currently Reading, Want to Read, Done Reading, Did not Finish & Custom Shelves */}
        <CurrentlyReadingShelf
          isDarkMode={isDarkMode}
          shelves={shelfStoreState.shelves}
          allCatalogNovels={catalogNovels}
          activeShelfTab={activeShelfTab}
          onSelectShelfTab={handleSelectShelfTab}
          isCurrentlyReadingCollapsed={isCurrentlyReadingCollapsed}
          toggleCurrentlyReadingCollapsed={toggleCurrentlyReadingCollapsed}
          currentlyReadingNovels={currentlyReadingNovels}
          wantToReadNovels={wantToReadNovels}
          wantToReadRecommendations={wantToReadRecommendations}
          promptOnExitReading={shelfStoreState.promptOnExitReading}
          onTogglePromptOnExitReading={setPromptOnExitReading}
          onCreateShelf={(name, parentId) => {
            const created = createShelf(name, parentId);
            if (created && created.parentId === null) {
              handleSelectShelfTab(created.id);
            }
          }}
          onSetShelfHidden={setShelfHidden}
          onDeleteShelf={deleteShelf}
          onReorderShelves={reorderShelves}
          onDropBookOnShelf={handleDropBookOnShelf}
          onRemoveBookFromShelf={handleRemoveBookFromShelf}
          onClearShelf={handleClearShelf}
          isOffline={isOffline}
          hiddenOfflineCount={hiddenOfflineCurrentlyReadingCount}
          hiddenOfflineWantToReadCount={hiddenOfflineWantToReadCount}
          canReorderCurrentlyReading={canReorderCurrentlyReading}
          draggingCrId={draggingCrId}
          draggingCrPreviewIndex={draggingCrPreviewIndex}
          confirmClearCurrentlyReading={confirmClearCurrentlyReading}
          setConfirmClearCurrentlyReading={setConfirmClearCurrentlyReading}
          handleClearCurrentlyReading={handleClearCurrentlyReading}
          onClearCurrentlyReading={onClearCurrentlyReading}
          onRemoveCurrentlyReading={onRemoveCurrentlyReading}
          onClearWantToRead={onClearWantToRead}
          onRemoveWantToRead={onRemoveWantToRead}
          onAddWantToRead={onToggleWantToRead}
          onMoveWantToReadToCurrentlyReading={
            onToggleCurrentlyReading ? handleMoveWantToReadToCurrentlyReading : undefined
          }
          onDismissWantToReadRecommendation={dismissWantToReadRecommendation}
          crGridRef={crGridRef}
          crSuppressClickUntilRef={crSuppressClickUntilRef}
          crFloatingOverlayRef={crFloatingOverlayRef}
          crLatestOverlayPosRef={crLatestOverlayPosRef}
          crDragOverlayMetrics={crDragOverlayMetrics}
          novelActiveEdition={novelActiveEdition}
          novelPageProgress={novelPageProgress}
          novelCompletions={novelCompletions}
          completedIdSet={completedIdSet}
          novelLastOpened={novelLastOpened}
          coverErrorIds={coverErrorIds}
          setCoverErrorIds={setCoverErrorIds}
          coverRefreshVersion={coverRefreshVersion}
          selectedCrNovelId={selectedCrNovelId}
          setSelectedCrNovelId={setSelectedCrNovelId}
          schedulePrefetch={schedulePrefetch}
          cancelScheduledPrefetch={cancelScheduledPrefetch}
          triggerImmediatePrefetch={triggerImmediatePrefetch}
          startCrPointerDrag={startCrPointerDrag}
          moveCrByKeyboard={moveCrByKeyboard}
          handleCardContextMenu={handleCardContextMenu}
          importQueueNotesByNovelId={importQueueNotesByNovelId}
          onSelect={onSelect}
          onBeginReading={onBeginReading}
          onOpenProgress={onOpenProgress}
          onOpenBookmarksForNovel={onOpenBookmarksForNovel}
          novelBookmarkCounts={novelBookmarkCounts}
          novelHighlightCounts={novelHighlightCounts}
        />

        {(() => {
          const activeAvailableNovelsFilterCount =
            (searchQuery.trim().length > 0 ? 1 : 0) +
            (statusFilter !== 'all' ? 1 : 0) +
            (selectedGenre !== null ? 1 : 0) +
            (selectedAuthor !== null ? 1 : 0) +
            (selectedSources.length > 0 ? 1 : 0) +
            (groupBy !== 'none' ? 1 : 0) +
            (sortBy !== 'default' ? 1 : 0) +
            (selectedGroupFilter !== null ? 1 : 0);
          return (
            <>
              {/* Non-sticky Available Novels Header Row: Title + Count + Display Style Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                <div className={cn("shrink-0", !isDarkMode && "light-on-paper")}>
                  <h2 className={cn(
                    "text-base md:text-lg font-serif font-bold",
                    isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
                  )}>{t('availableNovels')}</h2>
                  <p className={cn(
                    "text-[11px] font-sans mt-0.5",
                    isDarkMode ? "text-[#9c9284]" : "text-[#362312] font-medium"
                  )}>
                    {isOffline
                      ? t('offlineBooksAvailable', { count: catalogNovels.length })
                      : t('availableBooksCount', { count: filteredNovels.length })}
                  </p>
                </div>

                {/* View Mode Switcher: Cards vs List vs Covers vs Small Covers (scrolls away, excluded from frozen row) */}
                <div
                  role="group"
                  aria-label="Available novels view style"
                  className={cn(
                    "inline-flex items-center p-0.5 rounded-lg border h-8 font-sans text-xs shrink-0",
                    isDarkMode
                      ? "bg-[#110f0c] border-[#2c2620]"
                      : "light-vellum-inset"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('cards')}
                    aria-pressed={catalogViewMode === 'cards'}
                    title={t('viewCards')}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 h-full rounded-md font-medium transition-all whitespace-nowrap cursor-pointer",
                      catalogViewMode === 'cards'
                        ? isDarkMode
                          ? "bg-[#26201a] text-[#ece6dd] shadow-xs"
                          : "bg-[#f6ebd5]/95 text-[#1b1109] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#3d2817] hover:text-[#1b1109]"
                    )}
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('viewCards')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('list')}
                    aria-pressed={catalogViewMode === 'list'}
                    title={t('viewList')}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 h-full rounded-md font-medium transition-all whitespace-nowrap cursor-pointer",
                      catalogViewMode === 'list'
                        ? isDarkMode
                          ? "bg-[#26201a] text-[#ece6dd] shadow-xs"
                          : "bg-[#f6ebd5]/95 text-[#1b1109] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#3d2817] hover:text-[#1b1109]"
                    )}
                  >
                    <List className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('viewList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('covers')}
                    aria-pressed={catalogViewMode === 'covers'}
                    title={t('viewCovers')}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 h-full rounded-md font-medium transition-all whitespace-nowrap cursor-pointer",
                      catalogViewMode === 'covers'
                        ? isDarkMode
                          ? "bg-[#26201a] text-[#ece6dd] shadow-xs"
                          : "bg-[#f6ebd5]/95 text-[#1b1109] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#3d2817] hover:text-[#1b1109]"
                    )}
                  >
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('viewCovers')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogViewMode('small-covers')}
                    aria-pressed={catalogViewMode === 'small-covers'}
                    title={t('viewSmallCovers')}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 h-full rounded-md font-medium transition-all whitespace-nowrap cursor-pointer",
                      catalogViewMode === 'small-covers'
                        ? isDarkMode
                          ? "bg-[#26201a] text-[#ece6dd] shadow-xs"
                          : "bg-[#f6ebd5]/95 text-[#1b1109] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#3d2817] hover:text-[#1b1109]"
                    )}
                  >
                    <Grid3x3 className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('viewSmallCovers')}</span>
                  </button>
                </div>
              </div>

              <div
                ref={availableNovelsHeaderRef}
                aria-hidden="true"
                className="h-px w-full scroll-mt-4"
              />
              <div
                data-sticky={isAvailableNovelsSticky ? 'true' : 'false'}
                data-tour="available-filters"
                className={cn(
                  "sticky top-0 z-30 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 mb-4 md:mb-5 flex flex-col gap-2 border-b transition-[background-color,border-color,box-shadow] duration-200",
                  isAvailableNovelsSticky
                    ? isDarkMode
                      ? "pt-[max(0.5rem,env(safe-area-inset-top))] bg-[#0f0d0b]/92 backdrop-blur-md border-[#2e2822]/90 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.75)]"
                      : "pt-[max(0.5rem,env(safe-area-inset-top))] light-vellum-header backdrop-blur-md shadow-[0_8px_20px_-10px_rgba(42,24,8,0.28)]"
                    : "bg-transparent border-transparent shadow-none"
                )}
              >
                {isAvailableNovelsSticky && (
                  <div className="sm:hidden flex items-center justify-between gap-2">
                    <span className={cn("text-xs font-serif font-bold", isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]")}>
                      {t('availableNovels')} ({filteredNovels.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsMobileStickyFiltersOpen((prev) => !prev)}
                      aria-expanded={isMobileStickyFiltersOpen}
                      aria-controls="available-novels-filters-row"
                      className={cn(
                        "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg font-sans text-xs font-medium border transition-all cursor-pointer shrink-0",
                        activeAvailableNovelsFilterCount > 0 || isMobileStickyFiltersOpen
                          ? isDarkMode
                            ? "bg-[#221c15] border-amber-500/50 text-amber-200"
                            : "light-reading-sheet-active text-[#5c360c]"
                          : isDarkMode
                            ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd]"
                            : "light-vellum-btn"
                      )}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Filters{activeAvailableNovelsFilterCount > 0 ? ` (${activeAvailableNovelsFilterCount})` : ''}
                      </span>
                      {isMobileStickyFiltersOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      )}
                    </button>
                  </div>
                )}

                <div
                  id="available-novels-filters-row"
                  className={cn(
                    "flex-wrap items-center gap-2 w-full",
                    isAvailableNovelsSticky && !isMobileStickyFiltersOpen
                      ? "hidden sm:flex"
                      : "flex"
                  )}
                >
            <div data-tour="catalog-search" className="relative w-full sm:w-64 md:w-72">
              <SearchIcon className={cn(
                "absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none",
                isDarkMode ? "text-[#9c9284]" : "text-[#4e3621]"
              )} />
              <Input 
                ref={searchInputRef}
                type="search"
                enterKeyHint="search"
                placeholder={t('searchCatalogPlaceholder')}
                title={t('searchCatalogPlaceholder')}
                aria-label={t('searchCatalogPlaceholder')}
                className={cn(
                  "pl-8 pr-8 h-8 rounded-lg font-sans text-xs focus-visible:ring-primary focus-visible:ring-1 [&::-webkit-search-cancel-button]:hidden border transition-all",
                  isDarkMode
                    ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd] placeholder:text-[#7a7064] shadow-xs"
                    : "light-vellum-btn placeholder:text-[#5c4328]"
                )}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (searchQuery) {
                      setSearchQuery('');
                    } else {
                      e.currentTarget.blur();
                    }
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  title="Clear filter (Esc)"
                  aria-label="Clear catalog filter"
                  className={cn(
                    "absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded transition-colors cursor-pointer",
                    isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-[#4e3621] hover:text-[#1b1109]"
                  )}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as any)}
            >
              <SelectTrigger className={cn(
                "w-full sm:w-[160px] h-8 rounded-lg font-sans text-xs focus:ring-primary tabular-nums border transition-all",
                isDarkMode
                  ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd] shadow-xs"
                  : "light-vellum-btn"
              )}>
                  <SelectValue>
                    {statusFilter === 'all' ? `${t('allStatuses')} (7)` : 
                     statusFilter === 'currently-reading' ? `${t('statusCurrentlyReading')} (${statusCounts['currently-reading']})` :
                     statusFilter === 'want-to-read' ? `Want to Read (${statusCounts['want-to-read']})` :
                     statusFilter === 'not-started' ? `${t('statusNotStarted')} (${statusCounts['not-started']})` : 
                     statusFilter === 'in-progress' ? `${t('statusInProgress')} (${statusCounts['in-progress']})` : 
                     statusFilter === 'not-completed' ? `${t('statusInProgress')} (${statusCounts['not-completed']})` :
                     statusFilter === 'completed' ? `${t('statusCompleted')} (${statusCounts.completed})` :
                     statusFilter === 'offline-ready' ? `${t('savedOffline')} (${statusCounts['offline-ready']})` : `${t('allStatuses')} (7)`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[184px] tabular-nums text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="all">{t('allStatuses')} (7)</SelectItem>
                  <SelectItem value="currently-reading">{t('statusCurrentlyReading')} ({statusCounts['currently-reading']})</SelectItem>
                  <SelectItem value="want-to-read">Want to Read ({statusCounts['want-to-read']})</SelectItem>
                  <SelectItem value="not-started">{t('statusNotStarted')} ({statusCounts['not-started']})</SelectItem>
                  <SelectItem value="in-progress">{t('statusInProgress')} ({statusCounts['in-progress']})</SelectItem>
                  <SelectItem value="not-completed">{t('statusNotStarted')} / {t('statusInProgress')} ({statusCounts['not-completed']})</SelectItem>
                  <SelectItem value="completed">{t('statusCompleted')} ({statusCounts.completed})</SelectItem>
                  <SelectItem value="offline-ready">{t('savedOffline')} ({statusCounts['offline-ready']})</SelectItem>
                </SelectContent>
              </Select>

              {(() => {
                const selectableGenres = genres.filter((genre) => (genreCounts.byGenre[genre] || 0) > 0);
                return (
              <Select
                value={selectedGenre || "All Genres"}
                onValueChange={(value) => setSelectedGenre(value === "All Genres" ? null : value)}
              >
                <SelectTrigger className={cn(
                  "w-full sm:w-[160px] h-8 rounded-lg font-sans text-xs focus:ring-primary tabular-nums border transition-all",
                  isDarkMode
                    ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd] shadow-xs"
                    : "light-vellum-btn"
                )}>
                  <SelectValue placeholder={`${t('allGenres')} (${selectableGenres.length})`}>
                    {selectedGenre
                      ? `${selectedGenre} (${genreCounts.byGenre[selectedGenre] || 0})`
                      : `${t('allGenres')} (${selectableGenres.length})`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[185px] tabular-nums text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="All Genres">{t('allGenres')} ({selectableGenres.length})</SelectItem>
                  {selectableGenres.map((genre) => (
                      <SelectItem key={genre} value={genre}>
                        {genre} ({genreCounts.byGenre[genre] || 0})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
                );
              })()}

              <AuthorFilterDropdown
                authors={authors}
                authorCounts={authorCounts}
                selectedAuthor={selectedAuthor}
                onSelectAuthor={setSelectedAuthor}
                isDarkMode={isDarkMode}
              />

              <SourceFilterDropdown
                selectedSources={selectedSources}
                onChangeSources={setSelectedSources}
                sourceCounts={sourceCounts}
                catalogSourceTotals={catalogSourceTotals}
                allowAdaptations={isAdminUser(user)}
                isDarkMode={isDarkMode}
              />

              <Select
                value={groupBy}
                onValueChange={(value) => setGroupBy(value as NovelGroupOption)}
              >
                <SelectTrigger
                  aria-label="Organize novels by"
                  className={cn(
                    "w-full sm:w-auto sm:min-w-[192px] h-8 rounded-lg font-sans text-xs focus:ring-primary whitespace-nowrap border transition-all",
                    groupBy !== 'none'
                      ? isDarkMode
                        ? "bg-[#221c15] border-amber-500/50 text-amber-200 shadow-xs"
                        : "light-reading-sheet-active text-[#5c360c]"
                      : isDarkMode
                        ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd] shadow-xs"
                        : "light-vellum-btn"
                  )}
                >
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <Layers className="w-3 h-3 opacity-70 shrink-0" />
                    <SelectValue>
                      {groupBy === 'publication-date' ? t('groupLabel', { value: t('groupPublicationDate') }) :
                       groupBy === 'import-date' ? t('groupLabel', { value: t('groupImportDate') }) :
                       groupBy === 'source' ? t('groupLabel', { value: t('source') }) :
                       groupBy === 'genre' ? t('groupLabel', { value: t('genre') }) :
                       groupBy === 'author' ? t('groupLabel', { value: t('author') }) :
                       groupBy === 'status' ? t('groupLabel', { value: t('status') }) :
                       groupBy === 'greatest-books' ? t('groupLabel', { value: t('groupGreatestBooks') }) : t('groupLabel', { value: t('groupNone') })}
                    </SelectValue>
                  </span>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[215px] text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="none">{t('groupLabel', { value: t('groupNoneAll') })}</SelectItem>
                  <SelectItem value="status">{t('groupLabel', { value: t('status') })}</SelectItem>
                  <SelectItem value="greatest-books">{t('groupLabel', { value: t('groupGreatestBooksScore') })}</SelectItem>
                  <SelectItem value="source">{t('groupLabel', { value: t('source') })}</SelectItem>
                  <SelectItem value="import-date">{t('groupLabel', { value: t('groupImportDate') })}</SelectItem>
                  <SelectItem value="publication-date">{t('groupLabel', { value: t('groupPublicationDate') })}</SelectItem>
                  <SelectItem value="genre">{t('groupLabel', { value: t('genre') })}</SelectItem>
                  <SelectItem value="author">{t('groupLabel', { value: t('author') })}</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={sortBy}
                onValueChange={(value) => setSortBy(value as NovelSortOption)}
              >
                <SelectTrigger
                  aria-label={t('sortBy')}
                  className={cn(
                    "w-full sm:w-[196px] h-8 rounded-lg font-sans text-xs focus:ring-primary border transition-all",
                    isDarkMode
                      ? "bg-[#1a1714] border-[#2e2822] text-[#ece6dd] shadow-xs"
                      : "light-vellum-btn"
                  )}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <ArrowUpDown className="w-3 h-3 opacity-60 shrink-0" />
                    <SelectValue>
                      {sortBy === 'greatest-books' ? t('sortGreatestBooks') :
                       sortBy === 'progress-desc' ? t('sortProgressMost') :
                       sortBy === 'progress-asc' ? t('sortProgressLeast') :
                       sortBy === 'pub-newest' ? t('sortPubNewest') :
                       sortBy === 'pub-oldest' ? t('sortPubOldest') :
                       sortBy === 'genre' ? t('sortGenreAsc') :
                       sortBy === 'import-newest' ? t('sortImportDateNewest') :
                       sortBy === 'import-oldest' ? t('sortImportDateOldest') :
                       sortBy === 'title' ? t('sortTitleAsc') : t('sortRecent')}
                    </SelectValue>
                  </span>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[215px] text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="default">{t('sortRecentPinned')}</SelectItem>
                  <SelectItem value="greatest-books">{t('sortGreatestBooksFull')}</SelectItem>
                  <SelectItem value="progress-desc">{t('sortProgressMost')}</SelectItem>
                  <SelectItem value="progress-asc">{t('sortProgressLeast')}</SelectItem>
                  <SelectItem value="pub-newest">{t('sortPubDateNewest')}</SelectItem>
                  <SelectItem value="pub-oldest">{t('sortPubDateOldest')}</SelectItem>
                  <SelectItem value="genre">{t('sortGenreAsc')}</SelectItem>
                  <SelectItem value="title">{t('sortTitleAsc')}</SelectItem>
                  <SelectItem value="import-newest">{t('sortImportDateNewest')}</SelectItem>
                  <SelectItem value="import-oldest">{t('sortImportDateOldest')}</SelectItem>
                </SelectContent>
              </Select>

              {activeAvailableNovelsFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllAvailableNovelsFilters}
                  title="Clear all filters, search, grouping, and sorting"
                  aria-label="Clear all Available Novels filters"
                  className={cn(
                    "inline-flex items-center gap-1 h-8 px-2.5 rounded-lg font-sans text-xs font-medium border transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600",
                    isDarkMode
                      ? "bg-[#221c15] border-amber-500/45 text-amber-200 hover:bg-[#2c241b] hover:border-amber-400/70 shadow-xs"
                      : "light-reading-sheet-active text-[#5c360c] hover:brightness-95"
                  )}
                >
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('clearFilters')}</span>
                </button>
              )}
          </div>
        </div>
            </>
          );
        })()}

        {filteredNovels.length === 0 ? (
          isCatalogLoading && novels.length === 0 ? (
            <div
              className={cn(
                "py-16 text-center animate-in fade-in duration-300",
                !isDarkMode && "light-vellum-card rounded-xl border max-w-md mx-auto my-6 px-6",
              )}
            >
              <Loader2 className="w-7 h-7 mx-auto mb-3 animate-spin text-primary/80" />
              <p
                className={cn(
                  "text-xs font-sans font-medium",
                  isDarkMode ? "text-muted-foreground" : "text-[#362312]",
                )}
              >
                {t('loadingCatalog')}
              </p>
            </div>
          ) : isOffline && catalogNovels.length === 0 ? (
            <div
              className={cn(
                "py-12 text-center animate-in fade-in slide-in-from-bottom-4 duration-500",
                !isDarkMode && "light-vellum-card rounded-xl border max-w-md mx-auto my-6 px-6",
              )}
            >
              <WifiOff className="w-10 h-10 mx-auto mb-3 opacity-35 text-amber-500" />
              <h3 className={cn("text-base font-bold mb-1", !isDarkMode && "text-[#140b04]")}>
                {t('noBooksOfflineTitle')}
              </h3>
              <p
                className={cn(
                  "text-xs font-sans max-w-sm mx-auto",
                  isDarkMode ? "text-muted-foreground" : "text-[#3a2614]",
                )}
              >
                {t('noBooksOfflineDescription')}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                {manualOfflineMode && offlineReason === 'manual' && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setManualOffline(false)}
                    className={cn(
                      "h-8 px-4 text-xs font-sans font-semibold cursor-pointer",
                      isDarkMode
                        ? "bg-amber-600 hover:bg-amber-500 text-white"
                        : "bg-[#7a4107] hover:bg-[#5e3105] text-white",
                    )}
                  >
                    {t('goBackOnline')}
                  </Button>
                )}
                {onOpenOfflineLibrary && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenOfflineLibrary}
                    className={cn(
                      "h-8 px-3.5 text-xs font-sans font-medium cursor-pointer",
                      isDarkMode
                        ? "bg-[#1b1714] border-[#322b24] text-[#ece6dd] hover:bg-[#241f1b]"
                        : "light-vellum-btn",
                    )}
                  >
                    Offline Library
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div
              className={cn(
                "py-12 text-center animate-in fade-in slide-in-from-bottom-4 duration-500",
                !isDarkMode && "light-vellum-card rounded-xl border max-w-md mx-auto my-6 px-6",
              )}
            >
              <SearchIcon className="w-10 h-10 mx-auto mb-3 opacity-25" />
              <h3 className={cn("text-base font-bold mb-0.5", !isDarkMode && "text-[#140b04]")}>
                {isOffline ? 'No offline books found' : 'No novels found'}
              </h3>
              <p
                className={cn(
                  "text-xs font-sans",
                  isDarkMode ? "text-muted-foreground" : "text-[#3a2614]",
                )}
              >
                {isOffline
                  ? 'No offline-available books match your current search or filters'
                  : 'Try adjusting your search query or saved filters'}
              </p>
              <Button
                variant="link"
                onClick={clearAllAvailableNovelsFilters}
                className={cn("mt-2 text-xs font-semibold", isDarkMode ? "text-primary" : "text-[#7a4107]")}
              >
                Clear search &amp; filters
              </Button>
            </div>
          )
        ) : (() => {
          const renderNovelCard = (novel: NovelMetadata, cardIndex: number) => {
            const isAvailable = novel.available !== false;
            const isPinned = pinnedIdSet.has(novel.id);
            const isCurrentlyReading = currentlyReadingIdSet.has(novel.id);
            const isWantToRead = wantToReadIdSet.has(novel.id);
            const editionVersion: BookVersion =
              novel.allowedVersions && !novel.allowedVersions.includes('unabridged')
                ? 'abridged'
                : 'unabridged';
            const pageInfo = novelPageProgress[novel.id];
            const totalPages =
              pageInfo && pageInfo.total > 0
                ? pageInfo.total
                : getNovelBookPageCount(novel.id, editionVersion);
            const readPages = pageInfo?.read ?? 0;
            const percent =
              novelCompletions[novel.id] ??
              (totalPages > 0 ? Math.min(100, Math.round((readPages / totalPages) * 100)) : 0);
            const isCompleted = percent >= 100 || completedIdSet.has(novel.id);
            const showCoverImage = Boolean(novel.coverImage && !coverErrorIds[novel.id]);
            const novelGenres = getNovelGenres(novel);
            const bookPrimaryGenre = novelGenres[0];
            const secondaryGenre =
              bookPrimaryGenre && selectedGenre && selectedGenre !== bookPrimaryGenre
                ? selectedGenre
                : groupBy === 'genre' && bookPrimaryGenre
                  ? novelGenres
                      .filter((g) => g !== bookPrimaryGenre)
                      .sort(
                        (a, b) =>
                          (catalogGenreTotals.get(a) ?? Number.MAX_SAFE_INTEGER) -
                          (catalogGenreTotals.get(b) ?? Number.MAX_SAFE_INTEGER),
                      )[0]
                  : undefined;
            const primaryGenre = bookPrimaryGenre
              ? secondaryGenre
                ? `${bookPrimaryGenre}, ${secondaryGenre}`
                : bookPrimaryGenre
              : selectedGenre || undefined;
            const bookmarkCount = novelBookmarkCounts?.[novel.id] || 0;
            const highlightCount = novelHighlightCounts?.[novel.id] || 0;
            const greatestBooksScore =
              catalogViewMode === 'covers' ||
              catalogViewMode === 'small-covers' ||
              (catalogViewMode === 'cards' &&
                (sortBy === 'greatest-books' || groupBy === 'greatest-books'))
                ? getGreatestBooksScore(novel.id)
                : null;

            const sharedProps: CatalogNovelCardProps = {
              novel,
              cardIndex,
              isDarkMode,
              isAvailable,
              isPinned,
              isCurrentlyReading,
              isWantToRead,
              isCompleted,
              isContextMenuOpen: contextMenu?.novel.id === novel.id,
              editionVersion,
              readPages,
              totalPages,
              percent,
              showCoverImage,
              coverRefreshVersion,
              primaryGenre,
              bookmarkCount,
              highlightCount,
              greatestBooksScore,
              canTogglePin: Boolean(onTogglePin),
              canToggleCurrentlyReading: Boolean(onToggleCurrentlyReading),
              canToggleWantToRead: Boolean(onToggleWantToRead),
              canOpenProgress: Boolean(onOpenProgress),
              canOpenBookmarks: Boolean(onOpenBookmarksForNovel),
              importQueueNote: importQueueNotesByNovelId[novel.id],
              handlersRef: catalogCardHandlersRef,
            };

            return catalogViewMode === 'list' ? (
              <CatalogNovelListItem key={novel.id} {...sharedProps} />
            ) : catalogViewMode === 'covers' ? (
              <CatalogNovelCoverFlipCard key={novel.id} {...sharedProps} />
            ) : catalogViewMode === 'small-covers' ? (
              <CatalogNovelCoverFlipCard key={novel.id} {...sharedProps} compact />
            ) : (
              <CatalogNovelCard key={novel.id} {...sharedProps} />
            );
          };

          const renderNovelsCollection = (itemsToRender: NovelMetadata[], indexOffset = 0) =>
            catalogViewMode === 'list' ? (
              <div
                className={cn(
                  'rounded-xl border overflow-hidden',
                  isDarkMode
                    ? 'bg-[#171411] border-[#2c2620]'
                    : 'light-vellum-card',
                )}
              >
                <ul data-tour="novel-catalog-grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 -mr-px -mb-px">
                  {itemsToRender.map((novel, index) => renderNovelCard(novel, indexOffset + index))}
                </ul>
              </div>
            ) : catalogViewMode === 'covers' ? (
              <div data-tour="novel-catalog-grid" className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-6 xl:grid-cols-8 gap-2 sm:gap-2.5">
                {itemsToRender.map((novel, index) => renderNovelCard(novel, indexOffset + index))}
              </div>
            ) : catalogViewMode === 'small-covers' ? (
              <div data-tour="novel-catalog-grid" className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-1.5 sm:gap-2">
                {itemsToRender.map((novel, index) => renderNovelCard(novel, indexOffset + index))}
              </div>
            ) : (
              <div data-tour="novel-catalog-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {itemsToRender.map((novel, index) => renderNovelCard(novel, indexOffset + index))}
              </div>
            );

          const renderLoadMoreFooter = (totalCount: number = totalMatchingCards) => {
            if (totalCount <= visibleCardLimit) return null;
            const remainingCount = totalCount - visibleCardLimit;
            const nextBatchCount = Math.min(VISIBLE_CARDS_BATCH, remainingCount);
            return (
              <div className={cn("mt-6 flex flex-col items-center gap-2.5", !isDarkMode && "light-on-paper")}>
                <div ref={loadMoreSentinelRef} className="h-1 w-full" aria-hidden="true" />
                <p
                  className={cn(
                    "text-xs font-sans tabular-nums",
                    isDarkMode ? "text-[#9c9284]" : "text-[#2c1b0e] font-medium",
                  )}
                >
                  Showing {visibleCardLimit} of {totalCount} books
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      React.startTransition(() => {
                        setVisibleCardLimit((prev) =>
                          Math.min(totalCount, prev + VISIBLE_CARDS_BATCH),
                        );
                      })
                    }
                    className={cn(
                      "text-xs font-sans h-8 px-4 rounded-lg",
                      isDarkMode
                        ? "bg-[#1b1714] border-[#322b24] text-[#ece6dd] hover:bg-[#241f1b]"
                        : "light-vellum-btn",
                    )}
                  >
                    Show {nextBatchCount} more
                  </Button>
                  {remainingCount > VISIBLE_CARDS_BATCH && (
                    <Button
                      type="button"
                      variant={isDarkMode ? "ghost" : "outline"}
                      size="sm"
                      onClick={() =>
                        React.startTransition(() => {
                          setVisibleCardLimit(totalCount);
                        })
                      }
                      className={cn(
                        "text-xs font-sans h-8 px-3 rounded-lg",
                        isDarkMode
                          ? "text-[#b8afa2] hover:text-[#ece6dd] hover:bg-[#241f1b]"
                          : "light-vellum-btn",
                      )}
                    >
                      Show all ({remainingCount} remaining)
                    </Button>
                  )}
                </div>
              </div>
            );
          };

          const renderGroupIcon = (groupId: string, isPinnedGroup: boolean) => {
            if (isPinnedGroup) {
              return <Pin className="w-4 h-4 text-amber-600 dark:text-amber-400 fill-current shrink-0" />;
            }
            if (groupBy === 'publication-date') {
              return <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            if (groupBy === 'import-date') {
              return <History className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            if (groupBy === 'source') {
              if (groupId === 'source-adaptation') {
                return <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
              }
              return <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            if (groupBy === 'author') {
              return <UserRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            if (groupBy === 'greatest-books') {
              return <Award className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            if (groupBy === 'status') {
              if (groupId === 'status-completed') {
                return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
              }
              if (groupId === 'status-in-progress') {
                return <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
              }
              return <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
            }
            return <Tag className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
          };

          if (groupedNovels) {
            const allGroupsLabel =
              groupBy === 'publication-date'
                ? 'All eras'
                : groupBy === 'import-date'
                  ? 'All import dates'
                  : groupBy === 'source'
                    ? 'All sources'
                    : groupBy === 'genre'
                      ? 'All genres'
                      : groupBy === 'author'
                        ? 'All authors'
                        : groupBy === 'status'
                          ? 'All statuses'
                          : groupBy === 'greatest-books'
                            ? 'All score tiers'
                            : 'All groups';

            if (isFilteringByGroup && selectedGroupFilter) {
              if (!activeFilteredGroup) {
                return (
                  <section aria-label={selectedGroupFilter.label}>
                    <div className={cn("flex flex-wrap items-center gap-2 mb-4", !isDarkMode && "light-on-paper")}>
                      <button
                        type="button"
                        onClick={() => setSelectedGroupFilter(null)}
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs font-sans font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0",
                          isDarkMode
                            ? "text-[#b8afa2] hover:text-[#ece6dd] hover:bg-[#241f1b]"
                            : "light-vellum-btn border",
                        )}
                      >
                        <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                        <span>{allGroupsLabel}</span>
                      </button>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "text-xs font-medium",
                          isDarkMode ? "text-[#544a40]" : "text-[#4e351e]",
                        )}
                      >
                        /
                      </span>
                      {renderGroupIcon(selectedGroupFilter.id, selectedGroupFilter.id === 'pinned')}
                      <h3 className={cn(
                        "text-sm md:text-base font-serif font-bold shrink-0",
                        isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
                      )}>
                        {selectedGroupFilter.label}
                      </h3>
                      <span className={cn(
                        "text-xs font-sans font-semibold tabular-nums shrink-0",
                        isDarkMode ? "text-amber-300/90" : "text-[#7a4107]"
                      )}>
                        · 0
                      </span>
                      <div className={cn(
                        "h-px flex-1 min-w-[24px]",
                        isDarkMode ? "bg-[#2e2822]" : "bg-[#8f6d42]/65"
                      )} />
                    </div>
                    <div
                      className={cn(
                        "py-10 text-center",
                        !isDarkMode && "light-vellum-card rounded-xl border max-w-md mx-auto my-4 px-6",
                      )}
                    >
                      <h4 className={cn(
                        "text-sm font-serif font-bold mb-1",
                        isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
                      )}>
                        No novels in {selectedGroupFilter.label} match your current filters
                      </h4>
                      <p
                        className={cn(
                          "text-xs font-sans mb-3",
                          isDarkMode ? "text-muted-foreground" : "text-[#3a2614]",
                        )}
                      >
                        Try clearing the group filter or adjusting your search criteria
                      </p>
                      <div className="flex items-center justify-center gap-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedGroupFilter(null)}
                          className={cn("text-xs h-8", !isDarkMode && "light-vellum-btn")}
                        >
                          Show {allGroupsLabel.toLowerCase()}
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedGroupFilter(null);
                            updateFilters((prev) => ({
                              ...prev,
                              statusFilter: 'all',
                              selectedGenre: null,
                              selectedAuthor: null,
                              selectedSources: [],
                            }));
                          }}
                          className={cn("text-xs font-semibold h-8", isDarkMode ? "text-primary" : "text-[#7a4107]")}
                        >
                          Clear all filters
                        </Button>
                      </div>
                    </div>
                  </section>
                );
              }

              const displayedFocusedNovels = hasMoreActiveGroupCards
                ? activeFilteredGroup.novels.slice(0, visibleCardLimit)
                : activeFilteredGroup.novels;

              return (
                <section aria-label={activeFilteredGroup.label}>
                  <div className={cn("flex flex-wrap items-center gap-2 mb-4", !isDarkMode && "light-on-paper")}>
                    <button
                      type="button"
                      onClick={() => setSelectedGroupFilter(null)}
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-sans font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0",
                        isDarkMode
                          ? "bg-[#1d1814] border border-[#2e2822] text-[#d6cdc0] hover:text-[#ece6dd] hover:bg-[#26201a]"
                          : "light-vellum-btn border",
                      )}
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>{allGroupsLabel}</span>
                    </button>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "text-xs font-medium",
                        isDarkMode ? "text-[#544a40]" : "text-[#4e351e]",
                      )}
                    >
                      /
                    </span>
                    <h3 className="shrink-0 max-w-full">
                      <button
                        type="button"
                        onClick={() => setSelectedGroupFilter(null)}
                        title={`Return to ${allGroupsLabel.toLowerCase()}`}
                        className={cn(
                          "inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5 px-1.5 -mx-1 rounded-md transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                          isDarkMode
                            ? "hover:bg-[#221d18]"
                            : "hover:bg-[#f4e8d2]/75",
                        )}
                      >
                        {renderGroupIcon(activeFilteredGroup.id, activeFilteredGroup.isPinnedGroup)}
                        <span className={cn(
                          "text-sm md:text-base font-serif font-bold",
                          isDarkMode ? "text-amber-200" : "text-[#140b04]"
                        )}>
                          {activeFilteredGroup.label}
                        </span>
                        {activeFilteredGroup.subtitle && (
                          <span className={cn(
                            "text-[11px] font-sans font-medium shrink-0",
                            isDarkMode ? "text-[#9c9284]" : "text-[#382413]"
                          )}>
                            {activeFilteredGroup.subtitle}
                          </span>
                        )}
                        <span className={cn(
                          "text-xs font-sans font-semibold tabular-nums shrink-0",
                          isDarkMode ? "text-amber-300/90" : "text-[#7a4107]"
                        )}>
                          · {activeFilteredGroup.novels.length}
                        </span>
                      </button>
                    </h3>
                    <div className={cn(
                      "h-px flex-1 min-w-[24px]",
                      isDarkMode ? "bg-[#2e2822]" : "bg-[#8f6d42]/65"
                    )} />
                    <button
                      type="button"
                      onClick={() => setSelectedGroupFilter(null)}
                      className={cn(
                        "inline-flex items-center gap-1 text-xs font-sans font-medium shrink-0 px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap",
                        isDarkMode
                          ? "text-amber-300/90 hover:text-amber-200 hover:bg-[#241f1b]"
                          : "light-vellum-btn border text-[#6e3a06]",
                      )}
                    >
                      <span>Clear filter</span>
                      <X className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                  {renderNovelsCollection(displayedFocusedNovels)}
                  {renderLoadMoreFooter(activeFilteredGroup.novels.length)}
                </section>
              );
            }

            const previewLimit =
              catalogViewMode === 'list'
                ? GROUP_LIST_PREVIEW_COUNT
                : catalogViewMode === 'covers'
                  ? GROUP_COVERS_PREVIEW_COUNT
                  : catalogViewMode === 'small-covers'
                    ? GROUP_SMALL_COVERS_PREVIEW_COUNT
                    : GROUP_GRID_PREVIEW_COUNT;
            const visibleGroups = hasMoreCatalogGroups
              ? groupedNovels.slice(0, visibleGroupLimit)
              : groupedNovels;

            const remainingGroupsCount = totalMatchingGroups - visibleGroupLimit;
            const nextGroupsBatch = Math.min(VISIBLE_GROUPS_BATCH, remainingGroupsCount);

            return (
              <>
                <div className="space-y-7">
                  {visibleGroups.map((group, groupIndex) => {
                    const totalGroupCount = group.novels.length;
                    const isExpanded = Boolean(expandedGroupIds[group.id]);
                    const isExpandable = totalGroupCount > previewLimit;
                    const displayedNovels =
                      isExpandable && !isExpanded
                        ? group.novels.slice(0, previewLimit)
                        : group.novels;
                    const hiddenCount = totalGroupCount - displayedNovels.length;

                    return (
                      <section key={group.id} aria-label={group.label}>
                        <div className={cn("flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 gap-y-1 mb-3", !isDarkMode && "light-on-paper")}>
                          <h3 className="shrink-0 max-w-full">
                            <button
                              type="button"
                              onClick={() => handleToggleGroupFilter(group)}
                              title={`Filter available novels to ${group.label}`}
                              aria-label={`Filter available novels to ${group.label} (${totalGroupCount} ${totalGroupCount === 1 ? 'book' : 'books'})`}
                              className={cn(
                                "group/header inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5 px-1.5 -ml-1.5 rounded-md transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                                isDarkMode
                                  ? "hover:bg-[#211c17]"
                                  : "hover:bg-[#f4e8d2]/75",
                              )}
                            >
                              {renderGroupIcon(group.id, group.isPinnedGroup)}
                              <span className={cn(
                                "text-sm md:text-base font-serif font-bold transition-colors",
                                isDarkMode
                                  ? "text-[#ece6dd] group-hover/header:text-amber-300"
                                  : "text-[#140b04] group-hover/header:text-[#7a4107]"
                              )}>
                                {group.label}
                              </span>
                              {group.subtitle && (
                                <span className={cn(
                                  "text-[11px] font-sans font-medium shrink-0",
                                  isDarkMode ? "text-[#8d8275]" : "text-[#382413]"
                                )}>
                                  {group.subtitle}
                                </span>
                              )}
                              <span className={cn(
                                "text-xs font-sans font-semibold tabular-nums shrink-0",
                                isDarkMode ? "text-amber-300/90" : "text-[#7a4107]"
                              )}>
                                · {totalGroupCount}
                              </span>
                              <ChevronRight
                                aria-hidden="true"
                                className={cn(
                                  "w-3.5 h-3.5 shrink-0 opacity-0 -ml-1 transition-all duration-150 group-hover/header:opacity-80 group-hover/header:translate-x-0.5 group-focus-visible/header:opacity-80",
                                  isDarkMode ? "text-amber-300" : "text-[#7a4107]",
                                )}
                              />
                            </button>
                          </h3>
                          <div className={cn(
                            "h-px flex-1",
                            isDarkMode ? "bg-[#2e2822]" : "bg-[#8f6d42]/65"
                          )} />
                          {isExpandable && (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleGroupExpanded(group.id)}
                              className={cn(
                                "inline-flex items-center gap-1 text-xs font-sans font-medium shrink-0 px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap",
                                isDarkMode
                                  ? "text-amber-300/90 hover:text-amber-200 hover:bg-[#241f1b]"
                                  : "light-vellum-btn border text-[#6e3a06]",
                              )}
                            >
                              <span>
                                {isExpanded
                                  ? 'Show less'
                                  : `Show ${hiddenCount} more`}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                        {renderNovelsCollection(displayedNovels, groupIndex * previewLimit)}
                        {isExpandable && isExpanded && totalGroupCount > previewLimit + 6 && (
                          <div className="mt-2.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() => toggleGroupExpanded(group.id)}
                              className={cn(
                                "inline-flex items-center gap-1 text-xs font-sans font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap",
                                isDarkMode
                                  ? "text-[#b8afa2] hover:text-[#ece6dd] hover:bg-[#241f1b]"
                                  : "light-vellum-btn border",
                              )}
                            >
                              <span>Collapse {group.label}</span>
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
                {hasMoreCatalogGroups && (
                  <div className={cn("mt-6 flex flex-col items-center gap-2.5", !isDarkMode && "light-on-paper")}>
                    <div ref={loadMoreSentinelRef} className="h-1 w-full" aria-hidden="true" />
                    <p
                      className={cn(
                        "text-xs font-sans tabular-nums",
                        isDarkMode ? "text-[#9c9284]" : "text-[#2c1b0e] font-medium",
                      )}
                    >
                      Showing {visibleGroups.length} of {totalMatchingGroups} groups
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          React.startTransition(() => {
                            setVisibleGroupLimit((prev) =>
                              Math.min(totalMatchingGroups, prev + VISIBLE_GROUPS_BATCH),
                            );
                          })
                        }
                        className={cn(
                          "text-xs font-sans h-8 px-4 rounded-lg",
                          isDarkMode
                            ? "bg-[#1b1714] border-[#322b24] text-[#ece6dd] hover:bg-[#241f1b]"
                            : "light-vellum-btn",
                        )}
                      >
                        Show {nextGroupsBatch} more groups
                      </Button>
                      {remainingGroupsCount > VISIBLE_GROUPS_BATCH && (
                        <Button
                          type="button"
                          variant={isDarkMode ? "ghost" : "outline"}
                          size="sm"
                          onClick={() =>
                            React.startTransition(() => {
                              setVisibleGroupLimit(totalMatchingGroups);
                            })
                          }
                          className={cn(
                            "text-xs font-sans h-8 px-3 rounded-lg",
                            isDarkMode
                              ? "text-[#b8afa2] hover:text-[#ece6dd] hover:bg-[#241f1b]"
                              : "light-vellum-btn",
                          )}
                        >
                          Show all ({remainingGroupsCount} remaining)
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </>
            );
          }

          const visibleSortedNovels = hasMoreCatalogCards
            ? sortedNovels.slice(0, visibleCardLimit)
            : sortedNovels;

          return (
            <>
              {renderNovelsCollection(visibleSortedNovels)}
              {renderLoadMoreFooter()}
            </>
          );
        })()}
      </main>

      {/* Footer */}
      <footer
        className={cn(
          "relative z-[1] py-8 border-t transition-colors",
          isDarkMode
            ? "bg-[#1a1a1a] text-white border-white/10"
            : "light-vellum-footer backdrop-blur-md text-[#21150c]"
        )}
      >
        <div className="max-w-7xl mx-auto px-4 text-center">
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="text-lg font-serif font-bold tracking-tight">Novel Navigator</span>
          </div>
          <p
            className={cn(
              "text-[11px] font-sans",
              isDarkMode ? "text-white/50" : "text-[#3a2614] font-medium"
            )}
          >
            © 2026 Novel Navigator · Classic Literature and More.
          </p>
        </div>
      </footer>

      <LandingActivityPopovers
        isDarkMode={isDarkMode}
        user={user}
        goalSummary={goalSummary}
        goalStatsButtonRef={goalStatsButtonRef}
        setGoalModalInitialTab={setGoalModalInitialTab}
        setGoalModalInitialOverviewMode={setGoalModalInitialOverviewMode}
        setGoalModalInitialMetric={setGoalModalInitialMetric}
        setGoalModalAnchorEl={setGoalModalAnchorEl}
        setIsGoalDetailsOpen={setIsGoalDetailsOpen}
        streakPopoverAnchor={streakPopoverAnchor}
        streakPopoverRef={streakPopoverRef}
        cancelStreakPopoverClose={cancelStreakPopoverClose}
        scheduleStreakPopoverClose={scheduleStreakPopoverClose}
        closeStreakPopoverImmediately={closeStreakPopoverImmediately}
        accumulationPopoverAnchor={accumulationPopoverAnchor}
        accumulationPopoverRef={accumulationPopoverRef}
        accumulationPopoverMetric={accumulationPopoverMetric}
        setAccumulationPopoverMetric={setAccumulationPopoverMetric}
        accumulationSeries={accumulationSeries}
        cancelAccumulationPopoverClose={cancelAccumulationPopoverClose}
        scheduleAccumulationPopoverClose={scheduleAccumulationPopoverClose}
        closeAccumulationPopoverImmediately={closeAccumulationPopoverImmediately}
        highlightsTooltipAnchor={highlightsTooltipAnchor}
        highlightsTooltipRef={highlightsTooltipRef}
        highlightsButtonRef={highlightsButtonRef}
        isBookmarksOpen={isBookmarksOpen}
        cancelHighlightsTooltipClose={cancelHighlightsTooltipClose}
        scheduleHighlightsTooltipClose={scheduleHighlightsTooltipClose}
        closeHighlightsTooltipImmediately={closeHighlightsTooltipImmediately}
        recentHighlightTooltipItems={recentHighlightTooltipItems}
        onOpenBookmarks={onOpenBookmarks}
        onSelectHighlightFromSearch={onSelectHighlightFromSearch}
        onSelectBookmarkFromSearch={onSelectBookmarkFromSearch}
        onShareQuoteImage={onShareQuoteImage}
        historyTooltipAnchor={historyTooltipAnchor}
        historyTooltipRef={historyTooltipRef}
        historyButtonRef={historyButtonRef}
        isReadingHistoryOpen={isReadingHistoryOpen}
        cancelHistoryTooltipClose={cancelHistoryTooltipClose}
        scheduleHistoryTooltipClose={scheduleHistoryTooltipClose}
        closeHistoryTooltipImmediately={closeHistoryTooltipImmediately}
        recentHistoryEntries={recentHistoryEntries}
        onOpenReadingHistory={onOpenReadingHistory}
        onJumpToPassage={onJumpToPassage}
        hoveredEntryContext={hoveredEntryContext}
        setHoveredEntryContext={setHoveredEntryContext}
        contextNovelLoadVersion={contextNovelLoadVersion}
        novelLookupById={novelLookupById}
        coverRefreshVersion={coverRefreshVersion}
      />

      {isGoalDetailsOpen && (
        <React.Suspense fallback={null}>
          <GoalStreakModal
            isOpen={isGoalDetailsOpen}
            onClose={() => {
              setIsGoalDetailsOpen(false);
              setGoalModalAnchorEl(null);
            }}
            user={user}
            isDarkMode={isDarkMode}
            novels={novels}
            totalPagesRead={totalPagesRead}
            initialTab={goalModalInitialTab}
            initialOverviewMode={goalModalInitialOverviewMode}
            initialMetric={goalModalInitialMetric}
            onSelectNovel={onSelect}
            onSelectSession={onSelectSession}
            anchorEl={goalModalAnchorEl}
            anchorAlign="left"
          />
        </React.Suspense>
      )}

      {isImportQueueOpen && (
        <React.Suspense fallback={null}>
          <ImportQueueModal
            isOpen={isImportQueueOpen}
            onClose={() => {
              setIsImportQueueOpen(false);
              setImportQueueAnchorEl(null);
            }}
            user={user}
            onLogin={() => onLogin(null)}
            isDarkMode={isDarkMode}
            novels={novels}
            allCatalogNovels={allCatalogNovels}
            archivedNovelIds={archivedNovelIds}
            onBookArchiveChanged={onBookArchiveChanged}
            onSelectNovel={onSelect}
            onBookImported={onBookImported}
            onRefreshLibrary={onRefreshLibrary}
            onBookDeleted={onBookDeleted}
            anchorEl={importQueueAnchorEl}
            anchorAlign="right"
          />
        </React.Suspense>
      )}

      {/* Book Card Right-Click Context Menu */}
      <BookContextMenu
        isDarkMode={isDarkMode}
        user={user}
        contextMenu={contextMenu}
        setContextMenu={setContextMenu}
        contextMenuPos={contextMenuPos}
        contextMenuRef={contextMenuRef}
        submenuRef={submenuRef}
        completedNovelIds={completedNovelIds}
        currentlyReadingNovelIds={currentlyReadingNovelIds}
        wantToReadNovelIds={wantToReadNovelIds}
        shelves={shelfStoreState.shelves}
        novelPageProgress={novelPageProgress}
        novelCompletions={novelCompletions}
        selectedGenre={selectedGenre}
        setSelectedGenre={setSelectedGenre}
        selectedAuthor={selectedAuthor}
        setSelectedAuthor={setSelectedAuthor}
        readerViewMode={readerViewMode}
        beginReadingSubmenu={beginReadingSubmenu}
        setBeginReadingSubmenu={setBeginReadingSubmenu}
        expandedTouchVersion={expandedTouchVersion}
        setExpandedTouchVersion={setExpandedTouchVersion}
        openBeginReadingSubmenu={openBeginReadingSubmenu}
        closeBeginReadingMenus={closeBeginReadingMenus}
        scheduleSubmenuClose={scheduleSubmenuClose}
        clearSubmenuCloseTimer={clearSubmenuCloseTimer}
        onOpenAdmin={onOpenAdmin}
        onOpenAdminForNovel={onOpenAdminForNovel}
        onBeginReading={onBeginReading}
        onOpenProgress={onOpenProgress}
        onOpenDramatisPersonae={onOpenDramatisPersonae}
        onOpenRelationshipMap={onOpenRelationshipMap}
        onToggleCurrentlyReading={onToggleCurrentlyReading}
        onToggleWantToRead={onToggleWantToRead}
        onToggleBookInShelf={handleToggleBookInShelf}
        isConfirmingMarkComplete={isConfirmingMarkComplete}
        setIsConfirmingMarkComplete={setIsConfirmingMarkComplete}
        isMarkingComplete={isMarkingComplete}
        handleContextMarkComplete={handleContextMarkComplete}
        isConfirmingReset={isConfirmingReset}
        setIsConfirmingReset={setIsConfirmingReset}
        handleContextResetProgress={handleContextResetProgress}
        isConfirmingArchive={isConfirmingArchive}
        setIsConfirmingArchive={setIsConfirmingArchive}
        isArchivingBook={isArchivingBook}
        handleContextArchiveBook={handleContextArchiveBook}
      />

      {!user && isActive && (
        <>
          <GuestWalkthroughTour
            isOpen={isGuestTourOpen}
            initialStepIndex={guestTourStepIndex}
            isDarkMode={isDarkMode}
            catalogViewMode={catalogViewMode}
            onChangeCatalogViewMode={setCatalogViewMode}
            onFocusSearch={() => {
              if (headerSearchInputRef.current && headerSearchInputRef.current.offsetParent !== null) {
                headerSearchInputRef.current.focus();
                setIsHeaderSearchOpen(true);
              } else {
                searchInputRef.current?.focus();
              }
            }}
            onOpenGoals={() => {
              setGoalModalInitialTab('overview');
              setGoalModalInitialOverviewMode('daily');
              setGoalModalInitialMetric(undefined);
              setGoalModalAnchorEl(goalStatsButtonRef.current);
              setIsGoalDetailsOpen(true);
            }}
            onOpenHighlights={
              onOpenBookmarks
                ? () => onOpenBookmarks(highlightsButtonRef.current)
                : undefined
            }
            onFocusCatalogFilter={() => {
              setIsMobileStickyFiltersOpen(true);
              window.requestAnimationFrame(() => {
                searchInputRef.current?.focus();
              });
            }}
            onSignIn={() => onLogin(signInButtonRef.current)}
            onPause={(pausedStep) => {
              setGuestTourStepIndex(pausedStep);
              setIsGuestTourOpen(false);
              setIsGuestTourPaused(true);
            }}
            onDismiss={() => {
              setIsGuestTourOpen(false);
              setIsGuestTourPaused(false);
              setGuestTourStepIndex(0);
            }}
          />
          <GuestTourFloatingResumePill
            isVisible={!isGuestTourOpen && isGuestTourPaused && !isAuthModalOpen}
            stepIndex={guestTourStepIndex}
            isDarkMode={isDarkMode}
            onResume={() => {
              setIsGuestTourPaused(false);
              setIsGuestTourOpen(true);
            }}
            onDismiss={() => {
              setIsGuestTourPaused(false);
              setGuestTourStepIndex(0);
            }}
          />
        </>
      )}
    </div>
  );
}, (prev, next) => {
  // While hidden in memory (reading a book), skip all React re-renders completely
  if (!prev.isActive && !next.isActive) return true;
  return false;
});
NovelLanding.displayName = 'NovelLanding';
