import React from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { LogIn, ArrowLeft, ChevronRight, ChevronDown, ChevronUp, Pin, Search as SearchIcon, Sparkles, Loader2, Moon, Sun, Flame, Target, Clock, CheckCircle2, SlidersHorizontal, Highlighter, Bookmark as BookmarkIcon, BookOpen, BookOpenCheck, RotateCcw, Tag, Play, BarChart3, Users, UserRound, Network, List, LayoutGrid, ListPlus, History, Image as ImageIcon, Share2, Check, Copy, X, ArrowUpDown, GripVertical, Calendar, Layers, Award, TrendingUp, Archive } from 'lucide-react';
import { Novel, NovelMetadata, BookVersion } from '../types';
import { User } from '../firebase';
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
import { PWAInstallButton } from './PWAInstallButton';

import type { LibraryPassageJumpTarget, UnifiedSearchTab } from './LibrarySearchModal';
import type { BookChatSession, Bookmark, Highlight } from '../services/cacheService';
import type { QuoteSharePayload } from '../lib/quoteImageGenerator';
import type { ReadingSessionRecord } from '../services/readingSessionsService';

const HEADER_SEARCH_TAB_LABELS: Record<UnifiedSearchTab, string> = {
  all: 'All',
  books: 'Books',
  characters: 'Characters',
  chapters: 'Chapters',
  scenes: 'Scenes',
  text: 'Full Text',
  saved: 'Saved',
  companion: 'Companion',
};

const HEADER_SEARCH_TAB_PLACEHOLDERS: Record<UnifiedSearchTab, string> = {
  all: 'Search books, characters, notes, text...',
  books: 'Search books...',
  characters: 'Search characters...',
  chapters: 'Search chapters...',
  scenes: 'Search scenes...',
  text: 'Search full text & quotes...',
  saved: 'Search saved highlights & bookmarks...',
  companion: 'Search Companion chats...',
};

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
const ReadingCalendarHeatmap = lazyWithRetry(() =>
  import('./ReadingCalendarHeatmap').then((m) => ({ default: m.ReadingCalendarHeatmap })),
);
const ReadingAccumulationChart = lazyWithRetry(() =>
  import('./ReadingAccumulationChart').then((m) => ({ default: m.ReadingAccumulationChart })),
);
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
import { resolveCoverThumbnail } from '../lib/resolutionUtils';
import {
  AvailableNovelsFilters,
  NovelGroupOption,
  NovelSortOption,
  NovelStatusFilterOption,
  loadAvailableNovelsFiltersLocal,
  saveAvailableNovelsFiltersLocal,
  sanitizeAvailableNovelsFilters,
} from '../services/settingsService';

// Tracks landing cover URLs already decoded in this session so remounts (back from book,
// filter/sort changes, drag overlays) render at full opacity on frame 0 with zero flicker.
const LOADED_LANDING_COVER_URLS = new Set<string>();

interface LandingCoverImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  onError?: () => void;
}

const LandingCoverImage: React.FC<LandingCoverImageProps> = React.memo(
  ({ src: rawSrc, alt, className, priority = false, onError }) => {
    const fullSrc = resolveDirectMediaUrl(rawSrc);
    const thumbSrc = resolveDirectMediaUrl(resolveCoverThumbnail(rawSrc));
    const proxyFullSrc = resolveBackendUrl(rawSrc);
    const hasDistinctThumb = Boolean(thumbSrc && thumbSrc !== fullSrc);
    const initialSrc = hasDistinctThumb ? thumbSrc : fullSrc;

    const imgRef = React.useRef<HTMLImageElement | null>(null);
    const fallbackStepRef = React.useRef<'thumb' | 'full' | 'proxy' | 'bust'>(
      hasDistinctThumb ? 'thumb' : 'full',
    );
    const [activeSrc, setActiveSrc] = React.useState(initialSrc);
    const [isReady, setIsReady] = React.useState(
      () =>
        LOADED_LANDING_COVER_URLS.has(initialSrc) ||
        LOADED_LANDING_COVER_URLS.has(fullSrc),
    );

    React.useEffect(() => {
      fallbackStepRef.current = hasDistinctThumb ? 'thumb' : 'full';
      setActiveSrc(initialSrc);
      setIsReady(
        LOADED_LANDING_COVER_URLS.has(initialSrc) ||
          LOADED_LANDING_COVER_URLS.has(fullSrc),
      );
    }, [initialSrc, fullSrc, hasDistinctThumb]);

    // Synchronously reveal before paint if the browser already has the decoded image in memory
    React.useLayoutEffect(() => {
      const el = imgRef.current;
      if (el && el.complete && el.naturalWidth > 0) {
        LOADED_LANDING_COVER_URLS.add(activeSrc);
        if (!isReady) setIsReady(true);
      }
    }, [activeSrc, isReady]);

    const handleLoad = React.useCallback(() => {
      LOADED_LANDING_COVER_URLS.add(activeSrc);
      setIsReady(true);
    }, [activeSrc]);

    const handleError = React.useCallback(() => {
      if (fallbackStepRef.current === 'thumb' && fullSrc) {
        fallbackStepRef.current = 'full';
        setActiveSrc(fullSrc);
        return;
      }
      if (
        fallbackStepRef.current === 'full' &&
        proxyFullSrc &&
        proxyFullSrc !== fullSrc
      ) {
        fallbackStepRef.current = 'proxy';
        setActiveSrc(proxyFullSrc);
        return;
      }
      if (
        (fallbackStepRef.current === 'full' || fallbackStepRef.current === 'proxy') &&
        proxyFullSrc &&
        !proxyFullSrc.startsWith('data:') &&
        !proxyFullSrc.startsWith('blob:')
      ) {
        fallbackStepRef.current = 'bust';
        const sep = proxyFullSrc.includes('?') ? '&' : '?';
        setActiveSrc(`${proxyFullSrc}${sep}cb=${Date.now()}`);
        return;
      }
      onError?.();
    }, [fullSrc, proxyFullSrc, onError]);

    return (
      <img
        ref={imgRef}
        src={activeSrc}
        alt={alt}
        width={128}
        height={192}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={handleLoad}
        onError={handleError}
        className={cn(
          className,
          isReady ? 'opacity-100' : 'opacity-0',
          'transition-[opacity,transform] duration-150 ease-out',
        )}
      />
    );
  },
);
LandingCoverImage.displayName = 'LandingCoverImage';

interface CatalogCardHandlers {
  onCardClick: (novelId: string, isAvailable: boolean) => void;
  onSelect: (novelId: string) => void;
  onBeginReading?: (novelId: string, version: BookVersion, viewMode?: 'visual' | 'stacked') => void;
  onTogglePin?: (novelId: string) => void;
  onToggleCurrentlyReading?: (novelId: string) => void;
  onOpenProgress?: (novelId: string) => void;
  onOpenBookmarksForNovel?: (novelId: string, tab: 'bookmarks' | 'highlights') => void;
  schedulePrefetch: (novelId: string, version: BookVersion) => void;
  cancelScheduledPrefetch: () => void;
  triggerImmediatePrefetch: (novelId: string, version: BookVersion) => void;
  handleCardContextMenu: (e: React.MouseEvent, novel: NovelMetadata) => void;
  onCoverError: (novelId: string) => void;
}

interface CatalogNovelCardProps {
  novel: NovelMetadata;
  cardIndex: number;
  isDarkMode: boolean;
  isAvailable: boolean;
  isPinned: boolean;
  isCurrentlyReading: boolean;
  isCompleted: boolean;
  isContextMenuOpen: boolean;
  editionVersion: BookVersion;
  readPages: number;
  totalPages: number;
  percent: number;
  showCoverImage: boolean;
  primaryGenre?: string;
  bookmarkCount: number;
  highlightCount: number;
  greatestBooksScore: number | null;
  canTogglePin: boolean;
  canToggleCurrentlyReading: boolean;
  canOpenProgress: boolean;
  canOpenBookmarks: boolean;
  importQueueNote?: string;
  handlersRef: React.RefObject<CatalogCardHandlers>;
}

function wrapTooltipTwoLines(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 36) return cleaned;

  const words = cleaned.split(' ');
  if (words.length < 4) return cleaned;

  const half = cleaned.length / 2;
  let bestSplitIdx = -1;
  let bestDiff = Infinity;
  let runningLen = 0;

  for (let i = 0; i < words.length - 1; i++) {
    runningLen += (i > 0 ? 1 : 0) + words[i].length;
    const diff = Math.abs(runningLen - half);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplitIdx = i + 1;
    }
  }

  if (bestSplitIdx <= 0 || bestSplitIdx >= words.length) return cleaned;
  return `${words.slice(0, bestSplitIdx).join(' ')}\n${words.slice(bestSplitIdx).join(' ')}`;
}

function buildCoverPremiseTooltip(
  novel: NovelMetadata,
  importQueueNote?: string,
  isAvailable = true,
): string {
  const coverPremise = getQuickBookOverview(novel.id, novel.description, importQueueNote);
  const raw = coverPremise
    ? isAvailable
      ? coverPremise
      : `${coverPremise} (Coming Soon)`
    : isAvailable
      ? `Open ${novel.title}`
      : `${novel.title} (Coming Soon)`;
  return wrapTooltipTwoLines(raw);
}

const CatalogNovelCard: React.FC<CatalogNovelCardProps> = React.memo(
  ({
    novel,
    cardIndex,
    isDarkMode,
    isAvailable,
    isPinned,
    isCurrentlyReading,
    isCompleted,
    isContextMenuOpen,
    editionVersion,
    readPages,
    totalPages,
    percent,
    showCoverImage,
    primaryGenre,
    bookmarkCount,
    highlightCount,
    greatestBooksScore,
    canTogglePin,
    canToggleCurrentlyReading,
    canOpenProgress,
    canOpenBookmarks,
    importQueueNote,
    handlersRef,
  }) => {
    const handleCoverError = React.useCallback(() => {
      handlersRef.current.onCoverError(novel.id);
    }, [handlersRef, novel.id]);
    const coverTooltip = React.useMemo(
      () => buildCoverPremiseTooltip(novel, importQueueNote, isAvailable),
      [novel, importQueueNote, isAvailable],
    );

    return (
      <div className="h-full [content-visibility:auto] [contain-intrinsic-size:auto_116px]">
        <div
          tabIndex={isAvailable ? 0 : -1}
          onClick={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;
            handlersRef.current.onCardClick(novel.id, isAvailable);
          }}
          onKeyDown={(e) => {
            if (!isAvailable || e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handlersRef.current.onSelect(novel.id);
            }
          }}
          onMouseEnter={() => {
            if (isAvailable) handlersRef.current.schedulePrefetch(novel.id, editionVersion);
          }}
          onMouseLeave={() => handlersRef.current.cancelScheduledPrefetch()}
          onPointerDown={() => {
            if (isAvailable) handlersRef.current.triggerImmediatePrefetch(novel.id, editionVersion);
          }}
          onContextMenu={(e) => handlersRef.current.handleCardContextMenu(e, novel)}
          className={cn(
            "group relative h-full rounded-xl p-2.5 flex items-center gap-2.5 sm:gap-3 border transition-[box-shadow,border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700/80 focus-visible:ring-offset-2",
            isDarkMode
              ? "focus-visible:ring-offset-[#0f0d0b]"
              : "focus-visible:ring-offset-[#d0ba97]",
            !isAvailable
              ? cn(
                  "opacity-65 grayscale cursor-not-allowed shadow-xs",
                  isDarkMode
                    ? "bg-[#17191e] border-[#2a2e38] text-slate-300"
                    : "light-vellum-card text-[#3d2817]"
                )
              : cn(
                  "cursor-pointer",
                  isDarkMode
                    ? "bg-[#17191e] border-[#2a2e38] text-slate-100 shadow-xs hover:shadow-md hover:border-[#3c4250]"
                    : "light-vellum-card-interactive text-[#1b1109]",
                  isPinned && (isDarkMode ? "border-amber-500/45" : "border-[#9c641d]/75")
                ),
            isContextMenuOpen &&
              cn(
                "ring-2 ring-amber-700/80 ring-offset-2",
                isDarkMode ? "ring-offset-[#0f0d0b]" : "ring-offset-[#d0ba97]"
              )
          )}
        >
          {/* Top-Right Quick Actions (Pin & Currently Reading Toggle) */}
          {isAvailable && (canTogglePin || canToggleCurrentlyReading) && (
            <div className="absolute top-1.5 right-2 flex items-center gap-0.5 z-10">
              {canTogglePin && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onTogglePin?.(novel.id);
                  }}
                  aria-label={isPinned ? `Unpin ${novel.title}` : `Pin ${novel.title}`}
                  aria-pressed={isPinned}
                  title={isPinned ? 'Unpin from Top' : 'Pin to Top'}
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer",
                    isPinned
                      ? isDarkMode
                        ? "text-amber-300 bg-amber-500/15 hover:bg-amber-500/25"
                        : "text-amber-800 bg-amber-100/90 hover:bg-amber-200/80"
                      : isDarkMode
                        ? "text-slate-400 hover:text-white hover:bg-white/10"
                        : "text-[#4e3621] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  <Pin className={cn("w-3.5 h-3.5", isPinned && "fill-current")} />
                </button>
              )}
              {canToggleCurrentlyReading && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onToggleCurrentlyReading?.(novel.id);
                  }}
                  aria-label={
                    isCurrentlyReading
                      ? `Remove ${novel.title} from Currently Reading`
                      : `Add ${novel.title} to Currently Reading`
                  }
                  aria-pressed={isCurrentlyReading}
                  title={
                    isCurrentlyReading
                      ? 'Currently Reading (click to remove)'
                      : 'Add to Currently Reading'
                  }
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer",
                    isCurrentlyReading
                      ? isDarkMode
                        ? "text-amber-300 bg-amber-500/15 hover:bg-amber-500/25"
                        : "text-amber-800 bg-amber-100/90 hover:bg-amber-200/80"
                      : isDarkMode
                        ? "text-slate-400 hover:text-white hover:bg-white/10"
                        : "text-[#4e3621] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  {isCurrentlyReading ? (
                    <BookOpenCheck className="w-3.5 h-3.5" />
                  ) : (
                    <BookOpen className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          )}

          {/* Portrait Mini Cover (matching Currently Reading cards) */}
          <button
            type="button"
            disabled={!isAvailable}
            onClick={(e) => {
              e.stopPropagation();
              if (!isAvailable) return;
              handlersRef.current.onSelect(novel.id);
            }}
            className={cn(
              "relative w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-sm ring-1 ring-black/10 dark:ring-white/10 text-left",
              isAvailable ? "cursor-pointer" : "cursor-not-allowed"
            )}
            style={{ backgroundColor: novel.accentColor }}
            aria-label={isAvailable ? `Open ${novel.title}` : `${novel.title} (Coming Soon)`}
            title={coverTooltip}
          >
            <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
              <span className="text-[6px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                {novel.author}
              </span>
              <span className="mt-0.5 text-[8.5px] font-serif font-bold text-white leading-tight line-clamp-3">
                {novel.title}
              </span>
            </div>
            {showCoverImage && (
              <LandingCoverImage
                src={novel.coverImage}
                alt={novel.title}
                priority={cardIndex < 12}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 pointer-events-none select-none"
                onError={handleCoverError}
              />
            )}
            <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
          </button>

          {/* Book Metadata, Progress & Quick Actions */}
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
            <div className="min-w-0">
              <div className="pr-14 flex items-center gap-1.5 min-w-0">
                <h3 className="font-serif font-bold text-sm leading-tight truncate">
                  {novel.title}
                </h3>
              </div>
              <p
                title={[novel.author, novel.year, primaryGenre].filter(Boolean).join(' · ')}
                className={cn(
                  "text-[11px] font-sans truncate mt-0.5",
                  isDarkMode ? "text-slate-400" : "text-[#422f1d]"
                )}
              >
                {greatestBooksScore !== null && (
                  <span
                    className={cn(
                      "font-medium tabular-nums",
                      isDarkMode ? "text-amber-300/90" : "text-amber-900"
                    )}
                    title="Greatest Books of All Time score (out of 100)"
                  >
                    {greatestBooksScore}/100 ·{' '}
                  </span>
                )}
                {novel.author}
                {novel.year ? ` · ${novel.year}` : ''}
                {primaryGenre ? ` · ${primaryGenre}` : ''}
                {!isAvailable ? ' · Coming Soon' : isCompleted ? ' · Completed' : ''}
              </p>
            </div>

            {isAvailable ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 font-sans">
                  <div
                    className={cn(
                      "h-1 flex-1 rounded-full overflow-hidden",
                      isDarkMode ? "bg-[#262a33]" : "bg-[#b4976c]"
                    )}
                  >
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        isCompleted ? "bg-emerald-600 dark:bg-emerald-500" : "bg-amber-600 dark:bg-amber-500"
                      )}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      "text-[10.5px] tabular-nums shrink-0",
                      isDarkMode ? "text-slate-400" : "text-[#422f1d]"
                    )}
                  >
                    {readPages.toLocaleString()}/{totalPages.toLocaleString()}{' '}
                    {totalPages === 1 ? 'page' : 'pages'} ·{' '}
                    <strong
                      className={cn(
                        "font-semibold",
                        isCompleted
                          ? "text-emerald-800 dark:text-emerald-400"
                          : "text-[#7a430a] dark:text-amber-400"
                      )}
                    >
                      {percent}%
                    </strong>
                  </span>
                </div>

                <div className="flex items-center flex-wrap gap-1.5 font-sans">
                  <Button
                    type="button"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (handlersRef.current.onBeginReading) {
                        handlersRef.current.onBeginReading(novel.id, editionVersion, 'stacked');
                      } else {
                        handlersRef.current.onSelect(novel.id);
                      }
                    }}
                    className={cn(
                      "h-6.5 px-2.5 text-[11px] font-semibold rounded-md gap-1 cursor-pointer whitespace-nowrap border transition-all",
                      isDarkMode
                        ? "bg-amber-600 hover:bg-amber-700 border-transparent text-[#fffdf9]"
                        : "light-bronze-btn"
                    )}
                  >
                    <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                    <span>
                      {isCompleted ? 'Read Again' : readPages > 0 ? 'Continue' : 'Read'}
                    </span>
                  </Button>
                  {canOpenProgress && (readPages > 0 || isCompleted) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlersRef.current.onOpenProgress?.(novel.id);
                      }}
                      title={`View reading progress for ${novel.title}`}
                      className={cn(
                        "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 cursor-pointer whitespace-nowrap transition-all",
                        isDarkMode
                          ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                          : "light-vellum-btn"
                      )}
                    >
                      <BarChart3 className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                      <span>Progress</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlersRef.current.onSelect(novel.id);
                    }}
                    className={cn(
                      "h-6.5 px-2 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap transition-all",
                      isDarkMode
                        ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                        : "light-vellum-btn"
                    )}
                  >
                    Details
                  </Button>
                  {canOpenBookmarks && bookmarkCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlersRef.current.onOpenBookmarksForNovel?.(novel.id, 'bookmarks');
                      }}
                      aria-label={`View ${bookmarkCount} ${bookmarkCount === 1 ? 'bookmark' : 'bookmarks'} in ${novel.title}`}
                      title={`View ${bookmarkCount} ${bookmarkCount === 1 ? 'bookmark' : 'bookmarks'} in ${novel.title}`}
                      className={cn(
                        "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 tabular-nums cursor-pointer transition-all",
                        isDarkMode
                          ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                          : "light-vellum-btn"
                      )}
                    >
                      <BookmarkIcon className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                      <span>{bookmarkCount}</span>
                    </Button>
                  )}
                  {canOpenBookmarks && highlightCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlersRef.current.onOpenBookmarksForNovel?.(novel.id, 'highlights');
                      }}
                      aria-label={`View ${highlightCount} ${highlightCount === 1 ? 'highlight' : 'highlights'} in ${novel.title}`}
                      title={`View ${highlightCount} ${highlightCount === 1 ? 'highlight' : 'highlights'} in ${novel.title}`}
                      className={cn(
                        "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 tabular-nums cursor-pointer transition-all",
                        isDarkMode
                          ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                          : "light-vellum-btn"
                      )}
                    >
                      <Highlighter className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                      <span>{highlightCount}</span>
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <p
                className={cn(
                  "text-[11px] font-sans",
                  isDarkMode ? "text-slate-500" : "text-[#4a331f]"
                )}
              >
                Coming soon to the library
              </p>
            )}
          </div>
        </div>
      </div>
    );
  },
);
CatalogNovelCard.displayName = 'CatalogNovelCard';

const CatalogNovelListItem: React.FC<CatalogNovelCardProps> = React.memo(
  ({
    novel,
    isDarkMode,
    isAvailable,
    isPinned,
    isCurrentlyReading,
    isCompleted,
    isContextMenuOpen,
    editionVersion,
    readPages,
    totalPages,
    percent,
    primaryGenre,
    bookmarkCount,
    highlightCount,
    canTogglePin,
    canToggleCurrentlyReading,
    canOpenProgress,
    canOpenBookmarks,
    importQueueNote,
    handlersRef,
  }) => {
    const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#422f1d]';
    const oneSentenceDescription = React.useMemo(
      () => getQuickBookOverview(novel.id, novel.description, importQueueNote),
      [novel.id, novel.description, importQueueNote],
    );
    const statusLabel = !isAvailable
      ? 'Coming Soon'
      : isCompleted
        ? 'Completed'
        : isCurrentlyReading
          ? 'Currently Reading'
          : readPages > 0
            ? 'In Progress'
            : 'Not Started';

    const statusColorClass = !isAvailable
      ? mutedText
      : isCompleted
        ? isDarkMode
          ? 'text-emerald-400 font-medium'
          : 'text-emerald-700 font-medium'
        : isCurrentlyReading
          ? isDarkMode
            ? 'text-amber-300 font-semibold'
            : 'text-amber-800 font-semibold'
          : readPages > 0
            ? isDarkMode
              ? 'text-amber-300/90 font-medium'
              : 'text-amber-700 font-medium'
            : mutedText;

    return (
      <li
        tabIndex={isAvailable ? 0 : -1}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;
          handlersRef.current.onCardClick(novel.id, isAvailable);
        }}
        onKeyDown={(e) => {
          if (!isAvailable || e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handlersRef.current.onSelect(novel.id);
          }
        }}
        onMouseEnter={() => {
          if (isAvailable) handlersRef.current.schedulePrefetch(novel.id, editionVersion);
        }}
        onMouseLeave={() => handlersRef.current.cancelScheduledPrefetch()}
        onPointerDown={() => {
          if (isAvailable) handlersRef.current.triggerImmediatePrefetch(novel.id, editionVersion);
        }}
        onContextMenu={(e) => handlersRef.current.handleCardContextMenu(e, novel)}
        className={cn(
          'relative h-full p-4 border-r border-b flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600/80 [content-visibility:auto] [contain-intrinsic-size:auto_148px]',
          isDarkMode ? 'border-[#26211c]' : 'border-[#8f6d43]/30',
          !isAvailable
            ? 'opacity-60 grayscale cursor-not-allowed'
            : cn(
                'cursor-pointer',
                isDarkMode ? 'hover:bg-[#1e1a16]' : 'hover:bg-[#f9efd9]/55',
              ),
          isPinned &&
            (isDarkMode
              ? 'shadow-[inset_3px_0_0_rgba(245,158,11,0.75)]'
              : 'shadow-[inset_3px_0_0_rgba(154,96,33,0.85)]'),
          isContextMenuOpen &&
            (isDarkMode ? 'bg-amber-500/10' : 'bg-[#d5bb90]/70'),
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2 flex-nowrap min-w-0">
            <h3
              title={novel.title}
              className={cn(
                'font-serif font-bold text-[15px] leading-snug truncate whitespace-nowrap min-w-0 flex-1',
                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
              )}
            >
              {novel.title}
            </h3>

            {isAvailable && (canTogglePin || canToggleCurrentlyReading) && (
              <div className="flex items-center gap-0.5 shrink-0 -mr-1">
                {canTogglePin && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlersRef.current.onTogglePin?.(novel.id);
                    }}
                    aria-label={isPinned ? `Unpin ${novel.title}` : `Pin ${novel.title}`}
                    aria-pressed={isPinned}
                    title={isPinned ? 'Unpin from Top' : 'Pin to Top'}
                    className={cn(
                      'p-1 rounded-md transition-colors cursor-pointer',
                      isPinned
                        ? isDarkMode
                          ? 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25'
                          : 'text-amber-700 bg-amber-100/80 hover:bg-amber-200/80'
                        : isDarkMode
                          ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                          : 'text-[#422f1d] hover:text-[#1b1109] hover:bg-black/5',
                    )}
                  >
                    <Pin className={cn('w-3.5 h-3.5', isPinned && 'fill-current')} />
                  </button>
                )}

                {canToggleCurrentlyReading && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlersRef.current.onToggleCurrentlyReading?.(novel.id);
                    }}
                    aria-label={
                      isCurrentlyReading
                        ? `Remove ${novel.title} from Currently Reading`
                        : `Add ${novel.title} to Currently Reading`
                    }
                    aria-pressed={isCurrentlyReading}
                    title={
                      isCurrentlyReading
                        ? 'Currently Reading (click to remove)'
                        : 'Add to Currently Reading'
                    }
                    className={cn(
                      'p-1 rounded-md transition-colors cursor-pointer',
                      isCurrentlyReading
                        ? isDarkMode
                          ? 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25'
                          : 'text-amber-800 bg-amber-100/80 hover:bg-amber-200/80'
                        : isDarkMode
                          ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                          : 'text-[#422f1d] hover:text-[#1b1109] hover:bg-black/5',
                    )}
                  >
                    {isCurrentlyReading ? (
                      <BookOpenCheck className="w-3.5 h-3.5" />
                    ) : (
                      <BookOpen className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Uniform-weight author, year, and genre metadata matching card layout */}
          <p
            title={[novel.author, novel.year, primaryGenre].filter(Boolean).join(' · ')}
            className={cn(
              'text-xs font-sans font-normal truncate mt-0.5 leading-snug tabular-nums',
              mutedText,
            )}
          >
            {novel.author}
            {novel.year ? ` · ${novel.year}` : ''}
            {primaryGenre ? ` · ${primaryGenre}` : ''}
          </p>

          {oneSentenceDescription && (
            <p
              className={cn(
                'text-xs font-sans mt-1.5 leading-relaxed',
                isDarkMode ? 'text-[#b5aba0]' : 'text-[#362415]',
              )}
            >
              {oneSentenceDescription}
            </p>
          )}
        </div>

        {/* Cell Footer: Actions (lower left) + Status, Length & Progress (lower right) */}
        <div className="flex items-end justify-between flex-wrap gap-x-3 gap-y-2 font-sans pt-0.5">
          {isAvailable && (
            <div className="flex items-center flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  if (handlersRef.current.onBeginReading) {
                    handlersRef.current.onBeginReading(novel.id, editionVersion, 'stacked');
                  } else {
                    handlersRef.current.onSelect(novel.id);
                  }
                }}
                className="h-7 px-2.5 text-[11px] font-semibold bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-700 text-[#fffdf9] rounded-lg gap-1 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                <span>
                  {isCompleted ? 'Read Again' : readPages > 0 ? 'Continue' : 'Read'}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current.onSelect(novel.id);
                }}
                className={cn(
                  'h-7 px-2.5 text-[11px] font-medium rounded-lg cursor-pointer whitespace-nowrap',
                  isDarkMode
                    ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                    : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                )}
              >
                Details
              </Button>

              {canOpenProgress && (readPages > 0 || isCompleted) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onOpenProgress?.(novel.id);
                  }}
                  title={`View reading progress for ${novel.title}`}
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer whitespace-nowrap',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                  )}
                >
                  <BarChart3 className="w-3 h-3 text-amber-700 dark:text-amber-500 shrink-0" />
                  <span>Progress</span>
                </Button>
              )}

              {canOpenBookmarks && bookmarkCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onOpenBookmarksForNovel?.(novel.id, 'bookmarks');
                  }}
                  aria-label={`View ${bookmarkCount} ${bookmarkCount === 1 ? 'bookmark' : 'bookmarks'} in ${novel.title}`}
                  title={`View ${bookmarkCount} ${bookmarkCount === 1 ? 'bookmark' : 'bookmarks'} in ${novel.title}`}
                  className={cn(
                    'h-7 px-2 text-[11px] font-medium rounded-lg gap-1 tabular-nums cursor-pointer',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                  )}
                >
                  <BookmarkIcon className="w-3 h-3 text-amber-700 dark:text-amber-500 shrink-0" />
                  <span>{bookmarkCount}</span>
                </Button>
              )}

              {canOpenBookmarks && highlightCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onOpenBookmarksForNovel?.(novel.id, 'highlights');
                  }}
                  aria-label={`View ${highlightCount} ${highlightCount === 1 ? 'highlight' : 'highlights'} in ${novel.title}`}
                  title={`View ${highlightCount} ${highlightCount === 1 ? 'highlight' : 'highlights'} in ${novel.title}`}
                  className={cn(
                    'h-7 px-2 text-[11px] font-medium rounded-lg gap-1 tabular-nums cursor-pointer',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                  )}
                >
                  <Highlighter className="w-3 h-3 text-amber-700 dark:text-amber-500 shrink-0" />
                  <span>{highlightCount}</span>
                </Button>
              )}
            </div>
          )}

          {/* Status, Length & Progress (lower right) */}
          <div className="ml-auto flex flex-col items-end text-right tabular-nums leading-tight">
            <span className="text-[11px]">
              <span className={statusColorClass}>{statusLabel}</span>
              {isAvailable && (readPages > 0 || isCompleted) && (
                <>
                  <span className={mutedText}> · </span>
                  <strong
                    className={cn(
                      'font-semibold',
                      isCompleted
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400',
                    )}
                  >
                    {percent}%
                  </strong>
                </>
              )}
            </span>
            {isAvailable && (
              <span className={cn('text-[10.5px] mt-0.5', mutedText)}>
                {readPages > 0 || isCompleted
                  ? `${readPages.toLocaleString()} / ${totalPages.toLocaleString()} ${totalPages === 1 ? 'page' : 'pages'}`
                  : `${totalPages.toLocaleString()} ${totalPages === 1 ? 'page' : 'pages'}`}
              </span>
            )}
          </div>
        </div>
      </li>
    );
  },
);
CatalogNovelListItem.displayName = 'CatalogNovelListItem';

interface PublicationEraBucket {
  id: string;
  label: string;
  subtitle: string;
  minYear: number;
  maxYear: number;
}

const PUBLICATION_ERA_BUCKETS: PublicationEraBucket[] = [
  { id: '21st-century', label: '21st Century', subtitle: '2000–Present', minYear: 2000, maxYear: Infinity },
  { id: 'late-20th', label: 'Late 20th Century', subtitle: '1950–1999', minYear: 1950, maxYear: 1999 },
  { id: 'early-20th', label: 'Early 20th Century', subtitle: '1900–1949', minYear: 1900, maxYear: 1949 },
  { id: '19th-century', label: '19th Century', subtitle: '1800–1899', minYear: 1800, maxYear: 1899 },
  { id: '17th-18th', label: '17th & 18th Centuries', subtitle: '1600–1799', minYear: 1600, maxYear: 1799 },
  { id: 'medieval-renaissance', label: 'Medieval & Renaissance', subtitle: '500–1599', minYear: 500, maxYear: 1599 },
  { id: 'antiquity', label: 'Antiquity', subtitle: 'Before 500 CE', minYear: -Infinity, maxYear: 499 },
];

function parsePublicationYear(yearStr?: string): number {
  if (!yearStr) return 0;
  const normalized = yearStr.trim();
  const isBce = /\bb\.?c\.?e?\.?\b/i.test(normalized);
  const centuryMatch = normalized.match(/(\d+)(?:st|nd|rd|th)\s+century/i);
  if (centuryMatch) {
    const century = parseInt(centuryMatch[1], 10);
    return isBce ? -((century - 1) * 100 + 50) : (century - 1) * 100 + 50;
  }
  const yearMatch = normalized.match(/\d+/);
  if (!yearMatch) return 0;
  const num = parseInt(yearMatch[0], 10);
  return isBce ? -num : num;
}

function getNovelGenres(novel: NovelMetadata): string[] {
  if (Array.isArray(novel.genre)) {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const g of novel.genre) {
      if (g && !seen.has(g)) {
        seen.add(g);
        result.push(g);
      }
    }
    return result;
  }
  return novel.genre ? [novel.genre] : [];
}

function getPrimaryGenre(novel: NovelMetadata): string {
  return getNovelGenres(novel)[0] || 'Uncategorized';
}

function getPublicationEraBucket(yearNum: number): PublicationEraBucket {
  return (
    PUBLICATION_ERA_BUCKETS.find((b) => yearNum >= b.minYear && yearNum <= b.maxYear) ||
    PUBLICATION_ERA_BUCKETS[PUBLICATION_ERA_BUCKETS.length - 1]
  );
}

interface GreatestBooksScoreBucket {
  id: string;
  label: string;
  subtitle: string;
  minScore: number | null;
  maxScore: number | null;
}

const GREATEST_BOOKS_SCORE_BUCKETS: GreatestBooksScoreBucket[] = [
  { id: 'gb-95-100', label: 'Essential Masterpieces', subtitle: 'Score 95–100', minScore: 95, maxScore: 100 },
  { id: 'gb-90-94', label: 'Canonical Landmarks', subtitle: 'Score 90–94', minScore: 90, maxScore: 94 },
  { id: 'gb-85-89', label: 'Major Classics', subtitle: 'Score 85–89', minScore: 85, maxScore: 89 },
  { id: 'gb-80-84', label: 'Acclaimed Works', subtitle: 'Score 80–84', minScore: 80, maxScore: 84 },
  { id: 'gb-70-79', label: 'Notable Works', subtitle: 'Score 70–79', minScore: 70, maxScore: 79 },
  { id: 'gb-under-70', label: 'Other Ranked Works', subtitle: 'Score under 70', minScore: 1, maxScore: 69 },
  { id: 'gb-unranked', label: 'Unranked', subtitle: 'No Greatest Books score', minScore: null, maxScore: null },
];

function getGreatestBooksScoreBucket(score: number | null): GreatestBooksScoreBucket {
  if (score === null || !Number.isFinite(score)) {
    return GREATEST_BOOKS_SCORE_BUCKETS[GREATEST_BOOKS_SCORE_BUCKETS.length - 1];
  }
  return (
    GREATEST_BOOKS_SCORE_BUCKETS.find(
      (b) => b.minScore !== null && b.maxScore !== null && score >= b.minScore && score <= b.maxScore,
    ) || GREATEST_BOOKS_SCORE_BUCKETS[GREATEST_BOOKS_SCORE_BUCKETS.length - 1]
  );
}

const STATUS_GROUP_BUCKETS = [
  { id: 'status-currently-reading', label: 'Currently Reading' },
  { id: 'status-in-progress', label: 'In Progress' },
  { id: 'status-not-started', label: 'Not Started' },
  { id: 'status-completed', label: 'Completed' },
] as const;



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
  user: User | null;
  onLogin: (anchorEl?: HTMLElement | null) => void;
  onLogout: () => void;
  onManageAccount?: (anchorEl?: HTMLElement | null) => void;
  onOpenAdmin: () => void;
  onOpenAdminForNovel?: (novelId: string) => void;
  onOpenCostDashboard?: () => void;
  onBookImported?: () => Promise<void> | void;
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

function formatLastReadLabel(timestamp: number): string {
  if (!timestamp || timestamp <= 0) return 'Not started';
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffDays <= 0) return 'Read today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatContextTimestamp(timestamp?: number): string {
  if (!timestamp || timestamp <= 0) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const timeStr = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffDays === 0) return `Today, ${timeStr}`;
  if (diffDays === 1) return `Yesterday, ${timeStr}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const dateStr = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${dateStr}, ${timeStr}`;
}

interface EntryPassageContext {
  before?: { speaker?: string; text: string };
  current?: { speaker?: string; text: string };
  after?: { speaker?: string; text: string };
}

interface HoveredEntryContextTarget {
  source: 'highlights' | 'history';
  itemId: string;
  novelId: string;
  novelTitle?: string;
  novelAuthor?: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  speakerName?: string;
  entryText: string;
  isHighlightQuote: boolean;
  note?: string;
  aiInsight?: string;
  tags?: string[];
  timestamp?: number;
  rowRect: { top: number; bottom: number; left: number; right: number; height: number };
}

function extractPassageContextFromNovel(
  novelData: Novel | null,
  chapterIndex: number,
  sceneIndex: number,
  dialogueIndex: number,
): EntryPassageContext | null {
  if (!novelData) return null;
  const chapter = novelData.chapters?.[chapterIndex];
  const scene = chapter?.scenes?.[sceneIndex];
  const lines = scene?.dialogue;
  if (!Array.isArray(lines) || lines.length === 0) return null;

  const resolveSpeaker = (characterId?: string): string | undefined => {
    if (!characterId || characterId === 'narrator') return undefined;
    return novelData.characters?.[characterId]?.name || undefined;
  };

  const formatLine = (idx: number): { speaker?: string; text: string } | undefined => {
    if (idx < 0 || idx >= lines.length) return undefined;
    const line = lines[idx];
    const trimmed = typeof line?.text === 'string' ? line.text.trim() : '';
    if (!trimmed) return undefined;
    return { speaker: resolveSpeaker(line.characterId), text: trimmed };
  };

  const current = formatLine(dialogueIndex);
  const before = formatLine(dialogueIndex - 1);
  const after = formatLine(dialogueIndex + 1);
  if (!current && !before && !after) return null;
  return { before, current, after };
}

function renderHighlightedContextText(
  fullText: string,
  highlightText: string,
  isDarkMode: boolean,
): React.ReactNode {
  const needle = highlightText.trim();
  const markClass = cn(
    'rounded-xs px-0.5',
    isDarkMode
      ? 'bg-amber-500/25 text-amber-100'
      : 'bg-amber-200/80 text-[#1b1109]',
  );
  if (!needle || needle.length >= fullText.length) {
    return <mark className={markClass}>{fullText}</mark>;
  }
  const matchIdx = fullText.toLowerCase().indexOf(needle.toLowerCase());
  if (matchIdx === -1) {
    return fullText;
  }
  return (
    <>
      {fullText.slice(0, matchIdx)}
      <mark className={markClass}>{fullText.slice(matchIdx, matchIdx + needle.length)}</mark>
      {fullText.slice(matchIdx + needle.length)}
    </>
  );
}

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
  user, 
  onLogin, 
  onLogout,
  onManageAccount,
  onOpenAdmin,
  onOpenAdminForNovel,
  onOpenCostDashboard,
  onBookImported,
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
  const INITIAL_VISIBLE_CARDS = 36;
  const VISIBLE_CARDS_BATCH = 36;
  const INITIAL_VISIBLE_GROUPS = 18;
  const VISIBLE_GROUPS_BATCH = 18;
  const GROUP_GRID_PREVIEW_COUNT = 3;
  const GROUP_LIST_PREVIEW_COUNT = 6;
  const [visibleCardLimit, setVisibleCardLimit] = React.useState(INITIAL_VISIBLE_CARDS);
  const [visibleGroupLimit, setVisibleGroupLimit] = React.useState(INITIAL_VISIBLE_GROUPS);
  const [expandedGroupIds, setExpandedGroupIds] = React.useState<Record<string, boolean>>({});
  const [selectedGroupFilter, setSelectedGroupFilter] = React.useState<{
    id: string;
    label: string;
    subtitle?: string;
  } | null>(null);
  const availableNovelsHeaderRef = React.useRef<HTMLDivElement | null>(null);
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
      left = Math.max(margin, contextMenu.x - menuWidth);
    }
    if (left < margin) left = margin;

    let top = contextMenu.y;
    if (top + menuHeight + margin > vh) {
      top = Math.max(margin, contextMenu.y - menuHeight);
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
    setContextMenu({
      novel,
      x: e.clientX,
      y: e.clientY,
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

  // Reset the progressive window whenever filters, search, sort, or grouping change
  // so every filter/search transition only reconciles the top viewport batch.
  React.useEffect(() => {
    setVisibleCardLimit(INITIAL_VISIBLE_CARDS);
    setVisibleGroupLimit(INITIAL_VISIBLE_GROUPS);
    setExpandedGroupIds({});
  }, [deferredSearchQuery, selectedGenre, selectedAuthor, selectedSourcesKey, statusFilter, sortBy, groupBy, selectedGroupFilter?.id]);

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
  const completedIdSet = React.useMemo(
    () => new Set(completedNovelIds),
    [completedNovelIds],
  );

  const catalogCardHandlersRef = React.useRef<CatalogCardHandlers>({
    onCardClick: () => {},
    onSelect,
    onBeginReading,
    onTogglePin,
    onToggleCurrentlyReading,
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
    const allGenres = novels.flatMap(n => {
      if (Array.isArray(n.genre)) return n.genre;
      if (n.genre) return [n.genre];
      return [];
    });
    return Array.from(new Set(allGenres)).sort();
  }, [novels]);

  const authors = React.useMemo(() => {
    const uniqueAuthors = new Set<string>();
    for (const n of novels) {
      const trimmed = n.author?.trim();
      if (trimmed) uniqueAuthors.add(trimmed);
    }
    return Array.from(uniqueAuthors).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' }),
    );
  }, [novels]);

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
    for (const n of novels) {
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
  }, [novels]);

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
      'not-started': 0,
      'in-progress': 0,
      'not-completed': 0,
      completed: 0,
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

    for (const n of novels) {
      const entry = novelSearchIndex.get(n.id);
      if (normalizedQuery) {
        if (!entry || !entry.haystack.includes(normalizedQuery)) continue;
      }

      const isCurrentlyReading = currentlyReadingIdSet.has(n.id);
      const st = novelStatuses[n.id] || 'not-started';
      const sourceKey: NovelSourceKey = entry?.sourceKey ?? getNovelSourceKey(n);

      const matchesGenre = !selectedGenre || Boolean(entry?.genreSet.has(selectedGenre));
      const matchesAuthor = !selectedAuthor || entry?.authorTrimmed === selectedAuthor;
      const matchesSource = !selectedSourceSet || selectedSourceSet.has(sourceKey);

      let matchesStatus = true;
      if (statusFilter === 'currently-reading') {
        matchesStatus = isCurrentlyReading;
      } else if (statusFilter === 'not-completed') {
        matchesStatus = st !== 'completed';
      } else if (statusFilter !== 'all') {
        matchesStatus = st === statusFilter;
      }

      if (matchesGenre && matchesAuthor && matchesSource) {
        nextStatusCounts.all += 1;
        if (isCurrentlyReading) {
          nextStatusCounts['currently-reading'] += 1;
        }
        if (st !== 'completed') {
          nextStatusCounts['not-completed'] += 1;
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
    novels,
    novelSearchIndex,
    deferredSearchQuery,
    selectedGenre,
    selectedAuthor,
    selectedSources,
    statusFilter,
    novelStatuses,
    currentlyReadingIdSet,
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
        const formattedDate = sortDate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        const weekday = sortDate.toLocaleDateString('en-US', { weekday: 'long' });
        const label =
          dayKey === todayKey
            ? 'Today'
            : dayKey === yesterdayKey
              ? 'Yesterday'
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
                label: 'Original Core Collection',
                subtitle: 'Pre-loaded classics' as string | undefined,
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
  }, [groupBy, sortedNovels, pinnedNovelIds, sortBy, selectedGenre, novelStatuses, currentlyReadingIdSet, novelSearchIndex]);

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
      { rootMargin: '900px 0px' },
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
      .map((id) => novels.find((n) => n.id === id))
      .filter((n): n is NovelMetadata => Boolean(n && n.available !== false));
  }, [currentlyReadingNovelIds, novels]);

  const mostRecentReadings = React.useMemo(() => {
    const availableById = new Map<string, NovelMetadata>();
    for (const n of novels) {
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
  }, [novels, novelLastOpened, latestHistoryByNovel, novelActiveEdition, novelPageProgress, novelCompletions]);

  const [selectedCrNovelId, setSelectedCrNovelId] = React.useState<string | null>(null);
  const [confirmClearCurrentlyReading, setConfirmClearCurrentlyReading] = React.useState(false);
  const [isCurrentlyReadingCollapsed, setIsCurrentlyReadingCollapsed] = React.useState<boolean>(() => {
    try {
      return localStorage.getItem('novelNavigator.currentlyReadingCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [catalogViewMode, setCatalogViewMode] = React.useState<'cards' | 'list'>(() => {
    try {
      return localStorage.getItem('novelNavigator.catalogViewMode') === 'list' ? 'list' : 'cards';
    } catch {
      return 'cards';
    }
  });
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

  const handleClearCurrentlyReading = React.useCallback(() => {
    if (onClearCurrentlyReading) {
      onClearCurrentlyReading();
    } else if (onRemoveCurrentlyReading) {
      baseCurrentlyReadingNovels.forEach((n) => onRemoveCurrentlyReading(n.id));
    }
    setSelectedCrNovelId(null);
    setConfirmClearCurrentlyReading(false);
  }, [onClearCurrentlyReading, onRemoveCurrentlyReading, baseCurrentlyReadingNovels]);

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
      onReorderCurrentlyReading(finalIds);
    }
  }, [clearCrDragState, onReorderCurrentlyReading]);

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
      if (!canReorderCurrentlyReading) return;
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
      onReorderCurrentlyReading(next);
    },
    [baseCurrentlyReadingNovels, onReorderCurrentlyReading]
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
              Classic Literature and More
            </p>
          </div>

          {/* Zone 2: Unified Top Search Bar */}
          <div className="hidden sm:flex flex-1 items-center justify-center gap-4 min-w-0 max-w-2xl">
            {(onJumpToPassage || onOpenLibrarySearch) && (
              <div
                ref={headerSearchContainerRef}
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
                        "p-0.5 rounded transition-colors cursor-pointer shrink-0",
                        isDarkMode
                          ? "text-slate-400 hover:text-slate-100"
                          : "text-[#4a331f] hover:text-[#241910]"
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
                        novels={novels}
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
                aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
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
                  Sign out
                </button>
              </div>
            ) : (
              <Button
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
                <span>Sign in</span>
              </Button>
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
                    {totalWordPages === 1 ? 'page' : 'pages'}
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
                      read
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
                      read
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
                streak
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
                <strong className="font-semibold">{goalSummary.goalPercent}%</strong> daily goal
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Mobile Row 2: Quick nav links (Highlights, History, Queue) + Session Goal */}
            <div className="flex items-center justify-between gap-3 py-2 overflow-x-auto no-scrollbar touch-pan-x md:contents">
              <nav
                aria-label="Library navigation"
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
                  Highlights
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
                  aria-label="View your reading history"
                  className={cn(
                    "whitespace-nowrap font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm px-1 -mx-1 py-0.5",
                    isReadingHistoryOpen || historyTooltipAnchor
                      ? isDarkMode
                        ? "text-amber-300"
                        : "text-amber-800"
                      : isDarkMode
                        ? "text-slate-300 hover:text-white"
                        : "text-[#332112] hover:text-[#241910]"
                  )}
                >
                  History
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
                title="Open import queue for upcoming books"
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
                Queue{queuedBooksCount > 0 ? ` (${queuedBooksCount})` : ''}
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
                {novels.length.toLocaleString()} {novels.length === 1 ? 'work' : 'works'}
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
                  novels={novels}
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
        {/* Currently Reading Shelf */}
        <section
          aria-label="Currently Reading"
          className={cn(isCurrentlyReadingCollapsed ? "mb-7 md:mb-8" : "mb-9 md:mb-11")}
        >
          <div className={cn(
            "flex items-center justify-between gap-2",
            isCurrentlyReadingCollapsed ? "mb-0" : "mb-3.5",
            !isDarkMode && "light-on-paper"
          )}>
            <button
              type="button"
              onClick={toggleCurrentlyReadingCollapsed}
              aria-expanded={!isCurrentlyReadingCollapsed}
              aria-controls="currently-reading-shelf-content"
              title={isCurrentlyReadingCollapsed ? "Expand Currently Reading" : "Collapse Currently Reading"}
              className={cn(
                "group inline-flex items-center gap-2 -ml-1.5 px-1.5 py-0.5 rounded-md text-left transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                isDarkMode
                  ? "hover:bg-white/[0.05]"
                  : "hover:bg-[#f4e8d2]/60"
              )}
            >
              <ChevronRight
                className={cn(
                  "w-4 h-4 shrink-0 transition-transform duration-200",
                  !isCurrentlyReadingCollapsed && "rotate-90",
                  isDarkMode
                    ? "text-slate-400 group-hover:text-amber-400"
                    : "text-[#382413] group-hover:text-[#7a4107]"
                )}
              />
              <BookOpenCheck className="w-4 h-4 text-[#7c4308] dark:text-amber-400 shrink-0" />
              <h2 className={cn(
                "text-base md:text-lg font-serif font-bold",
                isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
              )}>
                Currently Reading
              </h2>
              {currentlyReadingNovels.length > 0 && (
                <span className={cn(
                  "text-xs font-sans tabular-nums",
                  isDarkMode ? "text-slate-400" : "text-[#382413] font-medium"
                )}>
                  · {currentlyReadingNovels.length}
                </span>
              )}
            </button>
            {!isCurrentlyReadingCollapsed && (
              <div className="flex items-center gap-2.5 flex-wrap justify-end">
                {canReorderCurrentlyReading && !confirmClearCurrentlyReading && (
                  <span className={cn(
                    "inline-flex items-center gap-1.5 text-[11px] font-sans select-none transition-colors",
                    draggingCrId
                      ? isDarkMode
                        ? "text-amber-300 font-medium"
                        : "text-[#7a4107] font-semibold"
                      : cn("hidden sm:inline-flex", isDarkMode ? "text-[#8d8275]" : "text-[#382413] font-medium")
                  )}>
                    <GripVertical className="w-3 h-3 opacity-80" />
                    <span>
                      {draggingCrId && draggingCrPreviewIndex >= 0
                        ? `Drop to place at #${draggingCrPreviewIndex + 1} · Esc to cancel`
                        : 'Drag cards to reorder'}
                    </span>
                  </span>
                )}
                {currentlyReadingNovels.length > 0 &&
                  !draggingCrId &&
                  (onClearCurrentlyReading || onRemoveCurrentlyReading) && (
                    confirmClearCurrentlyReading ? (
                      <div className="inline-flex items-center gap-1.5 font-sans text-xs">
                        <span className={cn(
                          "font-semibold",
                          isDarkMode ? "text-red-400" : "text-red-800"
                        )}>
                          Clear all {currentlyReadingNovels.length}?
                        </span>
                        <button
                          type="button"
                          onClick={handleClearCurrentlyReading}
                          className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearCurrentlyReading(false)}
                          className={cn(
                            "px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap",
                            isDarkMode
                              ? "text-slate-300 hover:bg-white/10"
                              : "light-vellum-btn border"
                          )}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (currentlyReadingNovels.length > 1) {
                            setConfirmClearCurrentlyReading(true);
                          } else {
                            handleClearCurrentlyReading();
                          }
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-sans font-medium border transition-colors cursor-pointer whitespace-nowrap",
                          isDarkMode
                            ? "border-[#2a2e38] bg-[#16181d] text-slate-400 hover:text-red-400 hover:border-red-500/40 hover:bg-red-500/10"
                            : "light-vellum-btn hover:text-red-800 hover:border-red-400"
                        )}
                        aria-label="Clear Currently Reading shelf"
                        title="Remove all books from Currently Reading"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    )
                  )}
              </div>
            )}
          </div>

          {!isCurrentlyReadingCollapsed && (
            <div id="currently-reading-shelf-content">
          {currentlyReadingNovels.length === 0 ? (
            <div className={cn(
              "rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-sans text-xs",
              isDarkMode
                ? "bg-[#16181d] border-[#292d36] text-slate-400"
                : "light-vellum-card text-[#2b1a0c]"
            )}>
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen className="w-4 h-4 text-[#7c4308] dark:text-amber-500/80 shrink-0" />
                <span>
                  No books on your Currently Reading shelf yet. Click the bookmark icon on any novel card or mark a book on its title page to feature it here.
                </span>
              </div>
            </div>
          ) : (
            <div
              ref={crGridRef}
              onClickCapture={(e) => {
                if (Date.now() < crSuppressClickUntilRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              className={cn(
                "grid gap-2.5",
                currentlyReadingNovels.length === 1
                  ? "grid-cols-1 max-w-xl"
                  : currentlyReadingNovels.length === 2
                    ? "grid-cols-1 md:grid-cols-2"
                    : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
              )}
            >
              {currentlyReadingNovels.map((crNovel, crIndex) => {
                const activeEdition = novelActiveEdition[crNovel.id];
                const defaultVersion: BookVersion =
                  crNovel.allowedVersions && !crNovel.allowedVersions.includes('unabridged')
                    ? 'abridged'
                    : 'unabridged';
                const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
                const totalPages = activeEdition?.total && activeEdition.total > 0
                  ? activeEdition.total
                  : (novelPageProgress[crNovel.id]?.total || getNovelBookPageCount(crNovel.id, editionVersion));
                const readPages = activeEdition?.read ?? novelPageProgress[crNovel.id]?.read ?? 0;
                const percent = activeEdition?.percent ?? novelCompletions[crNovel.id] ?? 0;
                const isCrCompleted = percent >= 100 || completedIdSet.has(crNovel.id);
                const lastOpenedTs = novelLastOpened[crNovel.id] || 0;
                const locationText = [activeEdition?.chapterTitle, activeEdition?.sceneTitle]
                  .filter(Boolean)
                  .join(' · ');
                const showCoverImage = Boolean(crNovel.coverImage && !coverErrorIds[crNovel.id]);
                const isDraggingThis = draggingCrId === crNovel.id;
                const isSelected = selectedCrNovelId === crNovel.id;

                return (
                  <motion.div
                    key={crNovel.id}
                    layout="position"
                    transition={{ type: 'spring', stiffness: 460, damping: 35, mass: 0.7 }}
                    data-cr-card-id={crNovel.id}
                    className="h-full"
                  >
                    <div
                      tabIndex={0}
                      aria-selected={isSelected}
                      data-selected={isSelected ? 'true' : 'false'}
                      onClick={(e) => {
                        const target = e.target as HTMLElement | null;
                        if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;
                        setSelectedCrNovelId((prev) => (prev === crNovel.id ? null : crNovel.id));
                      }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedCrNovelId((prev) => (prev === crNovel.id ? null : crNovel.id));
                        } else if (e.key === 'Escape' && isSelected) {
                          e.preventDefault();
                          setSelectedCrNovelId(null);
                        }
                      }}
                      onMouseEnter={() => schedulePrefetch(crNovel.id, editionVersion)}
                      onMouseLeave={cancelScheduledPrefetch}
                      onPointerDown={(e) => {
                        triggerImmediatePrefetch(crNovel.id, editionVersion);
                        startCrPointerDrag(e, crNovel.id, false);
                      }}
                      onContextMenu={(e) => handleCardContextMenu(e, crNovel)}
                      className={cn(
                        "group relative h-full rounded-xl p-2.5 flex items-center gap-2.5 sm:gap-3 transition-[box-shadow,border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700/80 focus-visible:ring-offset-2",
                        isDarkMode ? "focus-visible:ring-offset-[#0f0d0b]" : "focus-visible:ring-offset-[#d0ba97]",
                        isDraggingThis
                          ? cn(
                              "border-2 border-dashed select-none",
                              isDarkMode
                                ? "bg-amber-500/[0.08] border-amber-400/75 shadow-[inset_0_0_24px_rgba(245,158,11,0.12)]"
                                : "bg-[#e3cfa9]/80 border-[#8c5319]/75 shadow-[inset_0_0_20px_rgba(124,70,18,0.12)]"
                            )
                          : isSelected
                            ? cn(
                                "border shadow-md ring-2 ring-offset-2 cursor-pointer",
                                isDarkMode
                                  ? "bg-[#1e2128] border-amber-400 text-slate-100 ring-amber-400 ring-offset-[#0f0d0b] shadow-amber-500/15"
                                  : "light-reading-sheet-active text-[#1b1109] ring-[#9a6021]/75 ring-offset-[#d0ba97]",
                                canReorderCurrentlyReading && "active:cursor-grabbing"
                              )
                            : cn(
                                "border cursor-pointer",
                                isDarkMode
                                  ? "bg-[#17191e] border-[#2a2e38] text-slate-100 shadow-xs hover:shadow-md hover:border-[#3c4250]"
                                  : "light-vellum-card-interactive text-[#1b1109]",
                                canReorderCurrentlyReading && "active:cursor-grabbing"
                              )
                      )}
                    >
                      {/* Live Drop-Zone Preview Badge when this slot is the active drop target */}
                      {isDraggingThis && (
                        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-sans font-semibold tracking-wide shadow-sm border backdrop-blur-sm",
                              isDarkMode
                                ? "bg-[#1a1714]/90 border-amber-400/60 text-amber-300"
                                : "bg-[#decaa9]/95 border-amber-400 text-amber-800"
                            )}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                            <span>Drop here · #{crIndex + 1}</span>
                          </span>
                        </div>
                      )}

                      {/* Card inner content (ghosted smoothly inside the drop-target preview slot) */}
                      <div
                        className={cn(
                          "contents",
                          isDraggingThis && "pointer-events-none"
                        )}
                      >
                        {/* Drag Handle (mouse, touch & keyboard accessible) */}
                        {canReorderCurrentlyReading && (
                          <button
                            type="button"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => startCrPointerDrag(e, crNovel.id, true)}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                                e.preventDefault();
                                moveCrByKeyboard(crNovel.id, -1);
                              } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                                e.preventDefault();
                                moveCrByKeyboard(crNovel.id, 1);
                              }
                            }}
                            aria-label={`Reorder ${crNovel.title}. Drag or use arrow keys to move.`}
                            title="Drag to reorder (or use arrow keys)"
                            className={cn(
                              "touch-none -ml-1 px-0.5 py-2 self-stretch flex items-center justify-center rounded-md transition-colors cursor-grab active:cursor-grabbing shrink-0",
                              isDarkMode
                                ? "text-[#6f6559] hover:text-[#cfc4b4] hover:bg-white/5"
                                : "text-[#5a4229] hover:text-[#241509] hover:bg-black/5",
                              isDraggingThis && "opacity-20 pointer-events-none"
                            )}
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Card Action (Remove) */}
                        {onRemoveCurrentlyReading && (
                          <div
                            className={cn(
                              "absolute top-2 right-2 flex items-center gap-0.5",
                              isDraggingThis && "opacity-20 pointer-events-none"
                            )}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveCurrentlyReading(crNovel.id);
                              }}
                              aria-label={`Remove ${crNovel.title} from Currently Reading`}
                              title="Remove from Currently Reading"
                              className={cn(
                                "p-1 rounded-md transition-colors cursor-pointer",
                                isDarkMode
                                  ? "text-slate-400 hover:text-white hover:bg-white/10"
                                  : "text-[#5c4126] hover:text-[#1b1109] hover:bg-[#5c3d1e]/10"
                              )}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Mini Cover */}
                        <button
                          type="button"
                          draggable={false}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onBeginReading) {
                              onBeginReading(crNovel.id, editionVersion, 'stacked');
                            } else {
                              onSelect(crNovel.id);
                            }
                          }}
                          className={cn(
                            "relative w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-sm ring-1 ring-black/10 dark:ring-white/10 cursor-pointer text-left",
                            isDraggingThis && "opacity-25 saturate-50 pointer-events-none"
                          )}
                          style={{ backgroundColor: crNovel.accentColor }}
                          aria-label={readPages > 0 ? `Continue ${crNovel.title}` : `Start ${crNovel.title}`}
                          title={buildCoverPremiseTooltip(
                            crNovel,
                            importQueueNotesByNovelId[crNovel.id],
                            crNovel.available !== false,
                          )}
                        >
                          <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
                            <span className="text-[6px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                              {crNovel.author}
                            </span>
                            <span className="mt-0.5 text-[8.5px] font-serif font-bold text-white leading-tight line-clamp-3">
                              {crNovel.title}
                            </span>
                          </div>
                          {showCoverImage && (
                            <LandingCoverImage
                              src={crNovel.coverImage}
                              alt={crNovel.title}
                              priority
                              className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 pointer-events-none select-none"
                              onError={() =>
                                setCoverErrorIds((prev) =>
                                  prev[crNovel.id] ? prev : { ...prev, [crNovel.id]: true }
                                )
                              }
                            />
                          )}
                          <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
                        </button>

                        {/* Book Progress & Resume Controls */}
                        <div
                          className={cn(
                            "flex-1 min-w-0 flex flex-col justify-between gap-1.5",
                            isDraggingThis && "opacity-25 saturate-50 pointer-events-none"
                          )}
                        >
                          <div className="pr-7 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h3 className="font-serif font-bold text-sm leading-tight truncate">
                                {crNovel.title}
                              </h3>
                                <span className={cn(
                                "shrink-0 text-[9px] uppercase tracking-wider font-semibold font-sans px-1.5 py-px rounded border leading-tight",
                                isDarkMode
                                  ? "bg-[#111318] border-[#2c313b] text-slate-300"
                                  : "light-vellum-inset text-[#3d2817]"
                              )}>
                                {editionVersion}
                              </span>
                            </div>
                            <p className={cn(
                              "text-[11px] font-sans truncate mt-0.5",
                              isDarkMode ? "text-slate-400" : "text-[#4e3621]"
                            )}>
                              {crNovel.author}
                              {locationText ? ` · ${locationText}` : ''}
                              {lastOpenedTs > 0 ? ` · ${formatLastReadLabel(lastOpenedTs)}` : ''}
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 font-sans">
                              <div className={cn(
                                "h-1.5 flex-1 rounded-full overflow-hidden",
                                isDarkMode ? "bg-[#262a33]" : "bg-[#9e7e52]/40 shadow-[inset_0_1px_1px_rgba(42,24,8,0.16)]"
                              )}>
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all duration-500",
                                    isCrCompleted
                                      ? "bg-emerald-600 dark:bg-emerald-500"
                                      : "bg-gradient-to-r from-[#8f5516] to-[#b57424] dark:from-amber-500 dark:to-amber-500"
                                  )}
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                              <span className={cn(
                                "text-[10.5px] tabular-nums shrink-0",
                                isDarkMode ? "text-slate-400" : "text-[#4e3621]"
                              )}>
                                {readPages.toLocaleString()}/{totalPages.toLocaleString()}{' '}
                                {totalPages === 1 ? 'page' : 'pages'} ·{' '}
                                <strong
                                  className={cn(
                                    "font-semibold",
                                    isCrCompleted
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-[#7d4912] dark:text-amber-400"
                                  )}
                                >
                                  {isCrCompleted ? 'Completed' : `${percent}%`}
                                </strong>
                              </span>
                            </div>

                            <div className="flex items-center flex-wrap gap-1.5 font-sans">
                              <Button
                                type="button"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onBeginReading) {
                                    onBeginReading(crNovel.id, editionVersion, 'stacked');
                                  } else {
                                    onSelect(crNovel.id);
                                  }
                                }}
                                className={cn(
                                  "h-6.5 px-2.5 text-[11px] font-semibold rounded-md gap-1 cursor-pointer border transition-all",
                                  isDarkMode
                                    ? "bg-amber-600 hover:bg-amber-700 border-transparent text-[#fffdf9]"
                                    : "light-bronze-btn"
                                )}
                              >
                                <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                                <span>{isCrCompleted ? 'Read Again' : readPages > 0 ? 'Continue' : 'Start Reading'}</span>
                              </Button>
                              {onOpenProgress && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenProgress(crNovel.id);
                                  }}
                                  title={`View reading progress for ${crNovel.title}`}
                                  className={cn(
                                    "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 cursor-pointer transition-all",
                                    isDarkMode
                                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                      : "light-vellum-btn"
                                  )}
                                >
                                  <BarChart3 className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                                  <span>Progress</span>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelect(crNovel.id);
                                }}
                                className={cn(
                                  "h-6.5 px-2 text-[11px] font-medium rounded-md cursor-pointer transition-all",
                                  isDarkMode
                                    ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                    : "light-vellum-btn"
                                )}
                              >
                                Details
                              </Button>
                              {onOpenBookmarksForNovel && (novelBookmarkCounts?.[crNovel.id] || 0) > 0 && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenBookmarksForNovel(crNovel.id, 'bookmarks');
                                  }}
                                  aria-label={`View ${novelBookmarkCounts?.[crNovel.id]} ${novelBookmarkCounts?.[crNovel.id] === 1 ? 'bookmark' : 'bookmarks'} in ${crNovel.title}`}
                                  title={`View ${novelBookmarkCounts?.[crNovel.id]} ${novelBookmarkCounts?.[crNovel.id] === 1 ? 'bookmark' : 'bookmarks'} in ${crNovel.title}`}
                                  className={cn(
                                    "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 tabular-nums cursor-pointer transition-all",
                                    isDarkMode
                                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                      : "light-vellum-btn"
                                  )}
                                >
                                  <BookmarkIcon className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                                  <span>{novelBookmarkCounts?.[crNovel.id]}</span>
                                </Button>
                              )}
                              {onOpenBookmarksForNovel && (novelHighlightCounts?.[crNovel.id] || 0) > 0 && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenBookmarksForNovel(crNovel.id, 'highlights');
                                  }}
                                  aria-label={`View ${novelHighlightCounts?.[crNovel.id]} ${novelHighlightCounts?.[crNovel.id] === 1 ? 'highlight' : 'highlights'} in ${crNovel.title}`}
                                  title={`View ${novelHighlightCounts?.[crNovel.id]} ${novelHighlightCounts?.[crNovel.id] === 1 ? 'highlight' : 'highlights'} in ${crNovel.title}`}
                                  className={cn(
                                    "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 tabular-nums cursor-pointer transition-all",
                                    isDarkMode
                                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                      : "light-vellum-btn"
                                  )}
                                >
                                  <Highlighter className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                                  <span>{novelHighlightCounts?.[crNovel.id]}</span>
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
            </div>
          )}

          {/* Floating Lifted Dragged Card Overlay (tracks pointer smoothly at 60-120fps) */}
          {draggingCrId && crDragOverlayMetrics && typeof document !== 'undefined' && (() => {
            const draggedNovel = currentlyReadingNovels.find((n) => n.id === draggingCrId);
            if (!draggedNovel) return null;
            const activeEdition = novelActiveEdition[draggedNovel.id];
            const defaultVersion: BookVersion =
              draggedNovel.allowedVersions && !draggedNovel.allowedVersions.includes('unabridged')
                ? 'abridged'
                : 'unabridged';
            const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
            const totalPages = activeEdition?.total && activeEdition.total > 0
              ? activeEdition.total
              : (novelPageProgress[draggedNovel.id]?.total || getNovelBookPageCount(draggedNovel.id, editionVersion));
            const readPages = activeEdition?.read ?? novelPageProgress[draggedNovel.id]?.read ?? 0;
            const percent = activeEdition?.percent ?? novelCompletions[draggedNovel.id] ?? 0;
            const lastOpenedTs = novelLastOpened[draggedNovel.id] || 0;
            const locationText = [activeEdition?.chapterTitle, activeEdition?.sceneTitle]
              .filter(Boolean)
              .join(' · ');
            const showCoverImage = Boolean(draggedNovel.coverImage && !coverErrorIds[draggedNovel.id]);

            return createPortal(
              <div
                ref={crFloatingOverlayRef}
                aria-hidden="true"
                className="fixed top-0 left-0 z-[100] pointer-events-none select-none will-change-transform"
                style={{
                  width: crDragOverlayMetrics.width,
                  height: crDragOverlayMetrics.height,
                  transform: `translate3d(${crLatestOverlayPosRef.current.x}px, ${crLatestOverlayPosRef.current.y}px, 0)`,
                }}
              >
                <div
                  className={cn(
                    "relative h-full w-full rounded-xl border p-2.5 flex items-center gap-2.5 sm:gap-3 scale-[1.03] -rotate-[0.6deg] shadow-2xl ring-2 ring-amber-500/75 transition-transform duration-150",
                    isDarkMode
                      ? "bg-[#1c1f26] border-amber-500/60 text-slate-100"
                      : "bg-[#dcc7a5] border-amber-500/70 text-[#1b1109]"
                  )}
                >
                  <div className={cn(
                    "-ml-1 px-0.5 py-2 self-stretch flex items-center justify-center shrink-0",
                    isDarkMode ? "text-amber-300" : "text-amber-700"
                  )}>
                    <GripVertical className="w-3.5 h-3.5" />
                  </div>

                  {/* Mini Cover */}
                  <div
                    className="relative w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-md ring-1 ring-black/10 dark:ring-white/10"
                    style={{ backgroundColor: draggedNovel.accentColor }}
                  >
                    <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
                      <span className="text-[6px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                        {draggedNovel.author}
                      </span>
                      <span className="mt-0.5 text-[8.5px] font-serif font-bold text-white leading-tight line-clamp-3">
                        {draggedNovel.title}
                      </span>
                    </div>
                    {showCoverImage && (
                      <LandingCoverImage
                        src={draggedNovel.coverImage}
                        alt={draggedNovel.title}
                        priority
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    )}
                    <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent" />
                  </div>

                  {/* Book Summary */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div className="pr-4 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="font-serif font-bold text-sm leading-tight truncate">
                          {draggedNovel.title}
                        </h3>
                        <span className={cn(
                          "shrink-0 text-[9px] uppercase tracking-wider font-semibold font-sans px-1.5 py-px rounded border leading-tight",
                          isDarkMode
                            ? "bg-[#111318] border-[#2c313b] text-slate-300"
                            : "bg-[#c5ac85] border-[#9b7d53] text-[#332112]"
                        )}>
                          {editionVersion}
                        </span>
                      </div>
                      <p className={cn(
                        "text-[11px] font-sans truncate mt-0.5",
                        isDarkMode ? "text-slate-400" : "text-[#665c50]"
                      )}>
                        {draggedNovel.author}
                        {locationText ? ` · ${locationText}` : ''}
                        {lastOpenedTs > 0 ? ` · ${formatLastReadLabel(lastOpenedTs)}` : ''}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 font-sans">
                        <div className={cn(
                          "h-1 flex-1 rounded-full overflow-hidden",
                          isDarkMode ? "bg-[#262a33]" : "bg-[#b4976c]"
                        )}>
                          <div
                            className="h-full rounded-full bg-amber-600 dark:bg-amber-500"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className={cn(
                          "text-[10.5px] tabular-nums shrink-0",
                          isDarkMode ? "text-slate-400" : "text-[#665c50]"
                        )}>
                          {readPages.toLocaleString()}/{totalPages.toLocaleString()}{' '}
                          {totalPages === 1 ? 'page' : 'pages'} ·{' '}
                          <strong className="font-semibold text-amber-700 dark:text-amber-400">
                            {percent}%
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5 font-sans">
                        <span className="inline-flex items-center h-6.5 px-2.5 text-[11px] font-semibold bg-amber-700 dark:bg-amber-600 text-[#fffdf9] rounded-md gap-1">
                          <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                          <span>{readPages > 0 ? 'Continue' : 'Start Reading'}</span>
                        </span>
                        {onOpenProgress && (
                          <span className={cn(
                            "inline-flex items-center h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 border",
                            isDarkMode
                              ? "bg-[#1f2229] border-[#323744] text-slate-200"
                              : "bg-[#c5ac85] border-[#9b7d53] text-[#302921]"
                          )}>
                            <BarChart3 className="w-3 h-3 text-amber-600 dark:text-amber-500 shrink-0" />
                            <span>Progress</span>
                          </span>
                        )}
                        <span className={cn(
                          "inline-flex items-center h-6.5 px-2 text-[11px] font-medium rounded-md border",
                          isDarkMode
                            ? "bg-[#1f2229] border-[#323744] text-slate-200"
                            : "bg-[#c5ac85] border-[#9b7d53] text-[#302921]"
                        )}>
                          Details
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>,
              document.body
            );
          })()}
        </section>

        <div
          ref={availableNovelsHeaderRef}
          className="flex flex-col lg:flex-row lg:items-center justify-between mb-6 md:mb-7 gap-4 scroll-mt-6"
        >
          <div className={cn("shrink-0", !isDarkMode && "light-on-paper")}>
            <h2 className={cn(
              "text-base md:text-lg font-serif font-bold",
              isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
            )}>Available Novels</h2>
            <p className={cn(
              "text-[11px] font-sans mt-0.5",
              isDarkMode ? "text-[#9c9284]" : "text-[#362312] font-medium"
            )}>Select a masterpiece to begin your journey</p>
          </div>
          
          <div className="flex flex-wrap items-center lg:justify-end gap-2 w-full lg:w-auto">
            <div className="relative w-full sm:w-64 md:w-72">
              <SearchIcon className={cn(
                "absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none",
                isDarkMode ? "text-[#9c9284]" : "text-[#4e3621]"
              )} />
              <Input 
                ref={searchInputRef}
                type="search"
                enterKeyHint="search"
                placeholder="Filter catalog..." 
                title="Filter visible catalog grid"
                aria-label="Filter catalog grid"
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
                    {statusFilter === 'all' ? `All Statuses (${statusCounts.all})` : 
                     statusFilter === 'currently-reading' ? `Currently Reading (${statusCounts['currently-reading']})` :
                     statusFilter === 'not-started' ? `Not Started (${statusCounts['not-started']})` : 
                     statusFilter === 'in-progress' ? `In Progress (${statusCounts['in-progress']})` : 
                     statusFilter === 'not-completed' ? `Not Completed (${statusCounts['not-completed']})` :
                     statusFilter === 'completed' ? `Completed (${statusCounts.completed})` : `All (${statusCounts.all})`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[184px] tabular-nums text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="all">All Statuses ({statusCounts.all})</SelectItem>
                  <SelectItem value="currently-reading">Currently Reading ({statusCounts['currently-reading']})</SelectItem>
                  <SelectItem value="not-started">Not Started ({statusCounts['not-started']})</SelectItem>
                  <SelectItem value="in-progress">In Progress ({statusCounts['in-progress']})</SelectItem>
                  <SelectItem value="not-completed">Not Completed ({statusCounts['not-completed']})</SelectItem>
                  <SelectItem value="completed">Completed ({statusCounts.completed})</SelectItem>
                </SelectContent>
              </Select>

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
                  <SelectValue placeholder={`All Genres (${genreCounts.all})`}>
                    {selectedGenre
                      ? `${selectedGenre} (${genreCounts.byGenre[selectedGenre] || 0})`
                      : `All Genres (${genreCounts.all})`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[185px] tabular-nums text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="All Genres">All Genres ({genreCounts.all})</SelectItem>
                  {genres
                    .filter((genre) => (genreCounts.byGenre[genre] || 0) > 0)
                    .map((genre) => (
                      <SelectItem key={genre} value={genre}>
                        {genre} ({genreCounts.byGenre[genre] || 0})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>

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
                      {groupBy === 'publication-date' ? 'Group: Publication Date' :
                       groupBy === 'import-date' ? 'Group: Import Date' :
                       groupBy === 'source' ? 'Group: Source' :
                       groupBy === 'genre' ? 'Group: Genre' :
                       groupBy === 'author' ? 'Group: Author' :
                       groupBy === 'status' ? 'Group: Status' :
                       groupBy === 'greatest-books' ? 'Group: Greatest Books' : 'Group: None'}
                    </SelectValue>
                  </span>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[215px] text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="none">Group: None (All Together)</SelectItem>
                  <SelectItem value="status">Group: Status</SelectItem>
                  <SelectItem value="greatest-books">Group: Greatest Books Score</SelectItem>
                  <SelectItem value="source">Group: Source</SelectItem>
                  <SelectItem value="import-date">Group: Import Date</SelectItem>
                  <SelectItem value="publication-date">Group: Publication Date</SelectItem>
                  <SelectItem value="genre">Group: Genre</SelectItem>
                  <SelectItem value="author">Group: Author</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={sortBy}
                onValueChange={(value) => setSortBy(value as NovelSortOption)}
              >
                <SelectTrigger
                  aria-label="Order novels by"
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
                      {sortBy === 'greatest-books' ? 'Greatest Books Score' :
                       sortBy === 'progress-desc' ? 'Progress (Most Read)' :
                       sortBy === 'progress-asc' ? 'Progress (Least Read)' :
                       sortBy === 'pub-newest' ? 'Published (Newest)' :
                       sortBy === 'pub-oldest' ? 'Published (Oldest)' :
                       sortBy === 'genre' ? 'Genre (A–Z)' :
                       sortBy === 'import-newest' ? 'Import Date (Newest)' :
                       sortBy === 'import-oldest' ? 'Import Date (Oldest)' :
                       sortBy === 'title' ? 'Title (A–Z)' : 'Order: Recent'}
                    </SelectValue>
                  </span>
                </SelectTrigger>
                <SelectContent className="bg-[#f0e2c8]/96 backdrop-blur-md border border-[#8e6d42]/55 shadow-xl font-sans text-xs min-w-[215px] text-[#1b1109] dark:bg-[#1a1714]/95 dark:border-[#3d342a] dark:text-[#ece6dd]">
                  <SelectItem value="default">Order: Recent &amp; Pinned</SelectItem>
                  <SelectItem value="greatest-books">Greatest Books of All Time</SelectItem>
                  <SelectItem value="progress-desc">Progress (Most Read)</SelectItem>
                  <SelectItem value="progress-asc">Progress (Least Read)</SelectItem>
                  <SelectItem value="pub-newest">Publication Date (Newest)</SelectItem>
                  <SelectItem value="pub-oldest">Publication Date (Oldest)</SelectItem>
                  <SelectItem value="genre">Genre (A–Z)</SelectItem>
                  <SelectItem value="title">Title (A–Z)</SelectItem>
                  <SelectItem value="import-newest">Import Date (Newest)</SelectItem>
                  <SelectItem value="import-oldest">Import Date (Oldest)</SelectItem>
                </SelectContent>
              </Select>

              {(searchQuery.trim().length > 0 ||
                statusFilter !== 'all' ||
                selectedGenre !== null ||
                selectedAuthor !== null ||
                selectedSources.length > 0 ||
                groupBy !== 'none' ||
                sortBy !== 'default' ||
                selectedGroupFilter !== null) && (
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
                  <span>Clear all</span>
                </button>
              )}

              {/* View Mode Switcher: Cards vs Queue-style List */}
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
                  title="Card grid view"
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
                  <span>Cards</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogViewMode('list')}
                  aria-pressed={catalogViewMode === 'list'}
                  title="Editorial list view (Import Queue style)"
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
                  <span>List</span>
                </button>
              </div>
          </div>
        </div>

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
                Loading library catalog…
              </p>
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
                No novels found
              </h3>
              <p
                className={cn(
                  "text-xs font-sans",
                  isDarkMode ? "text-muted-foreground" : "text-[#3a2614]",
                )}
              >
                Try adjusting your search query or saved filters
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
              catalogViewMode === 'cards' &&
              (sortBy === 'greatest-books' || groupBy === 'greatest-books')
                ? getGreatestBooksScore(novel.id)
                : null;

            const sharedProps: CatalogNovelCardProps = {
              novel,
              cardIndex,
              isDarkMode,
              isAvailable,
              isPinned,
              isCurrentlyReading,
              isCompleted,
              isContextMenuOpen: contextMenu?.novel.id === novel.id,
              editionVersion,
              readPages,
              totalPages,
              percent,
              showCoverImage,
              primaryGenre,
              bookmarkCount,
              highlightCount,
              greatestBooksScore,
              canTogglePin: Boolean(onTogglePin),
              canToggleCurrentlyReading: Boolean(onToggleCurrentlyReading),
              canOpenProgress: Boolean(onOpenProgress),
              canOpenBookmarks: Boolean(onOpenBookmarksForNovel),
              importQueueNote: importQueueNotesByNovelId[novel.id],
              handlersRef: catalogCardHandlersRef,
            };

            return catalogViewMode === 'list' ? (
              <CatalogNovelListItem key={novel.id} {...sharedProps} />
            ) : (
              <CatalogNovelCard key={novel.id} {...sharedProps} />
            );
          };

          const renderNovelsCollection = (itemsToRender: NovelMetadata[]) =>
            catalogViewMode === 'list' ? (
              <div
                className={cn(
                  'rounded-xl border overflow-hidden',
                  isDarkMode
                    ? 'bg-[#171411] border-[#2c2620]'
                    : 'light-vellum-card',
                )}
              >
                <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 -mr-px -mb-px">
                  {itemsToRender.map((novel, index) => renderNovelCard(novel, index))}
                </ul>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {itemsToRender.map((novel, index) => renderNovelCard(novel, index))}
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
              catalogViewMode === 'list' ? GROUP_LIST_PREVIEW_COUNT : GROUP_GRID_PREVIEW_COUNT;
            const visibleGroups = hasMoreCatalogGroups
              ? groupedNovels.slice(0, visibleGroupLimit)
              : groupedNovels;

            const remainingGroupsCount = totalMatchingGroups - visibleGroupLimit;
            const nextGroupsBatch = Math.min(VISIBLE_GROUPS_BATCH, remainingGroupsCount);

            return (
              <>
                <div className="space-y-7">
                  {visibleGroups.map((group) => {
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
                        {renderNovelsCollection(displayedNovels)}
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

      {streakPopoverAnchor &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
            const popoverWidth = Math.min(540, Math.max(320, viewportWidth - 24));
            const anchorCenterX = streakPopoverAnchor.left + streakPopoverAnchor.width / 2;
            const left = Math.max(
              12,
              Math.min(anchorCenterX - popoverWidth / 2, viewportWidth - popoverWidth - 12),
            );
            const estimatedHeight = 470;
            const spaceBelow = viewportHeight - streakPopoverAnchor.bottom - 12;
            const openAbove = spaceBelow < 320 && streakPopoverAnchor.top > spaceBelow;
            const top = openAbove
              ? Math.max(12, streakPopoverAnchor.top - estimatedHeight - 8)
              : Math.min(streakPopoverAnchor.bottom + 8, Math.max(12, viewportHeight - 340));

            return (
              <div
                ref={streakPopoverRef}
                role="dialog"
                aria-label="Reading streak calendar"
                onMouseEnter={cancelStreakPopoverClose}
                onMouseLeave={scheduleStreakPopoverClose}
                style={{
                  position: 'fixed',
                  top: `${Math.round(top)}px`,
                  left: `${Math.round(left)}px`,
                  width: `${Math.round(popoverWidth)}px`,
                  maxHeight: `${Math.max(280, Math.round(viewportHeight - top - 12))}px`,
                  zIndex: 130,
                }}
                className={cn(
                  'rounded-xl border shadow-2xl font-sans flex flex-col overflow-visible',
                  isDarkMode
                    ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
                    : 'bg-[#dcc7a5]/98 border-[#9b7d53] text-[#1b1109] backdrop-blur-md',
                )}
              >
                {/* Hover bridge so moving pointer from trigger to popover never drops hover */}
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-x-0 h-3',
                    openAbove ? '-bottom-3' : '-top-3',
                  )}
                />

                {/* Popover Header */}
                <div
                  className={cn(
                    'px-3.5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 rounded-t-xl',
                    isDarkMode
                      ? 'border-[#2c251e] bg-[#16120f]/80'
                      : 'border-[#ab8e65] bg-[#c5ac85]/90',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Flame
                      className={cn(
                        'w-4 h-4 shrink-0',
                        goalSummary.currentStreak > 0 || goalSummary.goalMetToday
                          ? 'text-amber-500'
                          : isDarkMode
                            ? 'text-slate-400'
                            : 'text-[#665c50]',
                      )}
                    />
                    <span className="text-xs font-semibold tabular-nums truncate">
                      {goalSummary.currentStreak}-day streak
                    </span>
                    {goalSummary.longestStreak > 0 && (
                      <span
                        className={cn(
                          'text-[11px] tabular-nums whitespace-nowrap',
                          isDarkMode ? 'text-[#9c9284]' : 'text-[#665c50]',
                        )}
                      >
                        · Best {goalSummary.longestStreak}d
                      </span>
                    )}
                    {goalSummary.goalMetToday && (
                      <span
                        className={cn(
                          'text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap',
                          isDarkMode
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-emerald-100 text-emerald-800',
                        )}
                      >
                        Goal met today
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      closeStreakPopoverImmediately();
                      setGoalModalInitialTab('calendar');
                      setGoalModalAnchorEl(goalStatsButtonRef.current);
                      setIsGoalDetailsOpen(true);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      isDarkMode
                        ? 'text-amber-300 hover:text-amber-200'
                        : 'text-amber-700 hover:text-amber-900',
                    )}
                  >
                    <span>Full view</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>

                {/* Popover Calendar Body */}
                <div className="p-3 overflow-y-auto">
                  <React.Suspense
                    fallback={
                      <div className="py-10 flex items-center justify-center">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                      </div>
                    }
                  >
                    <ReadingCalendarHeatmap
                      compact
                      uid={user?.uid}
                      isDarkMode={isDarkMode}
                      goalType={goalSummary.goalType}
                      dailyDialogTarget={goalSummary.dailyDialogTarget}
                      dailyPageTarget={goalSummary.dailyPageTarget}
                      dailyWordTarget={goalSummary.dailyWordTarget}
                      dailyMinuteTarget={goalSummary.dailyMinuteTarget}
                    />
                  </React.Suspense>
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {accumulationPopoverAnchor &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
            const popoverWidth = Math.min(480, Math.max(320, viewportWidth - 24));
            const anchorCenterX =
              accumulationPopoverAnchor.left + accumulationPopoverAnchor.width / 2;
            const left = Math.max(
              12,
              Math.min(anchorCenterX - popoverWidth / 2, viewportWidth - popoverWidth - 12),
            );
            const estimatedHeight = 310;
            const spaceBelow = viewportHeight - accumulationPopoverAnchor.bottom - 12;
            const openAbove = spaceBelow < 280 && accumulationPopoverAnchor.top > spaceBelow;
            const top = openAbove
              ? Math.max(12, accumulationPopoverAnchor.top - estimatedHeight - 8)
              : Math.min(
                  accumulationPopoverAnchor.bottom + 8,
                  Math.max(12, viewportHeight - 300),
                );

            return (
              <div
                ref={accumulationPopoverRef}
                role="dialog"
                aria-label="Cumulative reading accumulation chart"
                onMouseEnter={cancelAccumulationPopoverClose}
                onMouseLeave={scheduleAccumulationPopoverClose}
                style={{
                  position: 'fixed',
                  top: `${Math.round(top)}px`,
                  left: `${Math.round(left)}px`,
                  width: `${Math.round(popoverWidth)}px`,
                  maxHeight: `${Math.max(240, Math.round(viewportHeight - top - 12))}px`,
                  zIndex: 130,
                }}
                className={cn(
                  'rounded-xl border shadow-2xl font-sans flex flex-col overflow-visible',
                  isDarkMode
                    ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
                    : 'bg-[#dcc7a5]/98 border-[#9b7d53] text-[#1b1109] backdrop-blur-md',
                )}
              >
                {/* Hover bridge so moving pointer from trigger to popover never drops hover */}
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-x-0 h-3',
                    openAbove ? '-bottom-3' : '-top-3',
                  )}
                />

                {/* Popover Header */}
                <div
                  className={cn(
                    'px-3.5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 rounded-t-xl',
                    isDarkMode
                      ? 'border-[#2c251e] bg-[#16120f]/80'
                      : 'border-[#ab8e65] bg-[#c5ac85]/90',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <TrendingUp
                      className={cn(
                        'w-4 h-4 shrink-0',
                        accumulationPopoverMetric === 'time'
                          ? isDarkMode
                            ? 'text-teal-400'
                            : 'text-teal-700'
                          : isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-700',
                      )}
                    />
                    <span className="text-xs font-semibold truncate">
                      {accumulationPopoverMetric === 'time'
                        ? 'Cumulative Reading Time'
                        : 'Cumulative Pages Read'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      closeAccumulationPopoverImmediately();
                      setGoalModalInitialTab('overview');
                      setGoalModalInitialOverviewMode('cumulative');
                      setGoalModalInitialMetric(accumulationPopoverMetric);
                      setGoalModalAnchorEl(goalStatsButtonRef.current);
                      setIsGoalDetailsOpen(true);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      isDarkMode
                        ? 'text-amber-300 hover:text-amber-200'
                        : 'text-amber-700 hover:text-amber-900',
                    )}
                  >
                    <span>Full view</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>

                {/* Popover Chart Body */}
                <div className="p-3.5 overflow-y-auto">
                  <React.Suspense
                    fallback={
                      <div className="py-12 flex items-center justify-center">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                      </div>
                    }
                  >
                    <ReadingAccumulationChart
                      compact
                      uid={user?.uid}
                      isDarkMode={isDarkMode}
                      metric={accumulationPopoverMetric}
                      onMetricChange={setAccumulationPopoverMetric}
                      seriesOverride={accumulationSeries}
                      height={176}
                    />
                  </React.Suspense>
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {highlightsTooltipAnchor &&
        !isBookmarksOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
            const popoverWidth = Math.min(392, Math.max(272, viewportWidth - 24));
            const anchorCenterX =
              highlightsTooltipAnchor.left + highlightsTooltipAnchor.width / 2;
            const left = Math.max(
              12,
              Math.min(anchorCenterX - popoverWidth / 2, viewportWidth - popoverWidth - 12),
            );
            const estimatedHeight = 300;
            const spaceBelow = viewportHeight - highlightsTooltipAnchor.bottom - 12;
            const openAbove = spaceBelow < 220 && highlightsTooltipAnchor.top > spaceBelow;
            const top = openAbove
              ? Math.max(12, highlightsTooltipAnchor.top - estimatedHeight - 8)
              : Math.min(
                  highlightsTooltipAnchor.bottom + 8,
                  Math.max(12, viewportHeight - 240),
                );
            const maxListHeight = Math.min(320, Math.max(160, Math.round(viewportHeight - top - 56)));

            return (
              <div
                ref={highlightsTooltipRef}
                role="tooltip"
                aria-label="Recent highlights"
                onMouseEnter={cancelHighlightsTooltipClose}
                onMouseLeave={scheduleHighlightsTooltipClose}
                style={{
                  position: 'fixed',
                  top: `${Math.round(top)}px`,
                  left: `${Math.round(left)}px`,
                  width: `${Math.round(popoverWidth)}px`,
                  zIndex: 130,
                }}
                className={cn(
                  'rounded-xl border shadow-2xl flex flex-col overflow-visible',
                  isDarkMode
                    ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
                    : 'bg-[#dcc7a5]/98 border-[#9b7d53] text-[#1b1109] backdrop-blur-md',
                )}
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-x-0 h-3',
                    openAbove ? '-bottom-3' : '-top-3',
                  )}
                />
                <div
                  className={cn(
                    'px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 rounded-t-xl',
                    isDarkMode
                      ? 'border-[#2c251e] bg-[#16120f]/80'
                      : 'border-[#ab8e65] bg-[#c5ac85]/90',
                  )}
                >
                  <span className="text-[11px] font-sans font-semibold truncate">
                    Highlights
                  </span>
                  {onOpenBookmarks && (
                    <button
                      type="button"
                      onClick={() => {
                        closeHighlightsTooltipImmediately();
                        onOpenBookmarks(highlightsButtonRef.current);
                      }}
                      className={cn(
                        'inline-flex items-center gap-0.5 text-[11px] font-sans font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm',
                        isDarkMode
                          ? 'text-amber-300 hover:text-amber-200'
                          : 'text-amber-800 hover:text-amber-950',
                      )}
                    >
                      <span>Open</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div
                  style={{ maxHeight: `${maxListHeight}px` }}
                  onScroll={() =>
                    setHoveredEntryContext((prev) =>
                      prev?.source === 'highlights' ? null : prev,
                    )
                  }
                  className="p-1.5 overflow-y-auto"
                >
                  {recentHighlightTooltipItems.length === 0 ? (
                    <p
                      className={cn(
                        'px-2.5 py-2 text-xs font-sans',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#665c50]',
                      )}
                    >
                      No highlights yet
                    </p>
                  ) : (
                    <ul className="space-y-0.5">
                      {recentHighlightTooltipItems.map((item) => {
                        const isItemHovered =
                          hoveredEntryContext?.source === 'highlights' &&
                          hoveredEntryContext.itemId === item.id;
                        const record =
                          item.kind === 'highlight' ? item.highlight : item.bookmark;
                        const meta = novelLookupById.get(record.novelId);
                        const bookTitle = meta?.title || record.novelId;
                        const bookAuthor = meta?.author || '';

                        const openRowContext = (el: HTMLElement) => {
                          cancelHighlightsTooltipClose();
                          const r = el.getBoundingClientRect();
                          setHoveredEntryContext({
                            source: 'highlights',
                            itemId: item.id,
                            novelId: record.novelId,
                            version: record.version || 'unabridged',
                            chapterIndex: record.chapterIndex,
                            sceneIndex: record.sceneIndex,
                            dialogueIndex: record.dialogueIndex,
                            chapterTitle: record.chapterTitle,
                            sceneTitle: record.sceneTitle,
                            entryText: item.text,
                            isHighlightQuote: item.kind === 'highlight',
                            note: record.note,
                            aiInsight:
                              item.kind === 'highlight' ? item.highlight.aiInsight : undefined,
                            tags: record.tags,
                            timestamp: record.updatedAt || record.timestamp,
                            rowRect: {
                              top: r.top,
                              bottom: r.bottom,
                              left: r.left,
                              right: r.right,
                              height: r.height,
                            },
                          });
                        };

                        const iconBtnClass = cn(
                          'w-6 h-6 rounded-md shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                          isDarkMode
                            ? 'text-[#bfb4a5] hover:text-amber-200 hover:bg-[#342c24]'
                            : 'text-[#4c3824] hover:text-[#1b1109] hover:bg-[#d8c19e]',
                        );

                        return (
                          <li
                            key={item.id}
                            onMouseEnter={(e) => openRowContext(e.currentTarget)}
                            onFocus={(e) => openRowContext(e.currentTarget)}
                            onMouseLeave={() =>
                              setHoveredEntryContext((prev) =>
                                prev?.itemId === item.id ? null : prev,
                              )
                            }
                            onBlur={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setHoveredEntryContext((prev) =>
                                  prev?.itemId === item.id ? null : prev,
                                );
                              }
                            }}
                            className={cn(
                              'group flex items-center gap-1 rounded-lg transition-colors',
                              isItemHovered
                                ? isDarkMode
                                  ? 'bg-[#26201a] text-amber-100'
                                  : 'bg-[#efe8dc] text-amber-950'
                                : isDarkMode
                                  ? 'text-[#ece6dd] hover:bg-[#26201a] hover:text-amber-100'
                                  : 'text-[#1b1109] hover:bg-[#b99d73] hover:text-amber-950',
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setHoveredEntryContext(null);
                                closeHighlightsTooltipImmediately();
                                if (item.kind === 'highlight') {
                                  onSelectHighlightFromSearch?.(item.highlight);
                                } else {
                                  onSelectBookmarkFromSearch?.(item.bookmark);
                                }
                              }}
                              className="flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg font-serif text-[13px] leading-snug cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                            >
                              <span className="line-clamp-2 block">{item.text}</span>
                            </button>
                            {onShareQuoteImage && (
                              <div
                                className={cn(
                                  'pr-1.5 flex items-center gap-0.5 shrink-0 transition-opacity',
                                  isItemHovered
                                    ? 'opacity-100'
                                    : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setHoveredEntryContext(null);
                                    closeHighlightsTooltipImmediately();
                                    const cachedNovel = getCachedNovelData(
                                      record.novelId,
                                      record.version || 'unabridged',
                                    );
                                    const passageCtx = extractPassageContextFromNovel(
                                      cachedNovel,
                                      record.chapterIndex,
                                      record.sceneIndex,
                                      record.dialogueIndex,
                                    );
                                    onShareQuoteImage({
                                      text:
                                        item.kind === 'highlight'
                                          ? item.text
                                          : passageCtx?.current?.text || item.text,
                                      bookTitle,
                                      author: bookAuthor,
                                      chapterTitle:
                                        record.chapterTitle?.trim() ||
                                        cachedNovel?.chapters?.[record.chapterIndex]?.title,
                                      characterName: passageCtx?.current?.speaker,
                                      coverImage: meta?.coverImage,
                                    });
                                  }}
                                  title="Share quote card"
                                  aria-label="Share quote card"
                                  className={cn(
                                    iconBtnClass,
                                    isDarkMode
                                      ? 'text-amber-300/90 hover:text-amber-200'
                                      : 'text-amber-800 hover:text-amber-950',
                                  )}
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {historyTooltipAnchor &&
        !isReadingHistoryOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
            const popoverWidth = Math.min(360, Math.max(260, viewportWidth - 24));
            const anchorCenterX =
              historyTooltipAnchor.left + historyTooltipAnchor.width / 2;
            const left = Math.max(
              12,
              Math.min(anchorCenterX - popoverWidth / 2, viewportWidth - popoverWidth - 12),
            );
            const estimatedHeight = 300;
            const spaceBelow = viewportHeight - historyTooltipAnchor.bottom - 12;
            const openAbove = spaceBelow < 220 && historyTooltipAnchor.top > spaceBelow;
            const top = openAbove
              ? Math.max(12, historyTooltipAnchor.top - estimatedHeight - 8)
              : Math.min(
                  historyTooltipAnchor.bottom + 8,
                  Math.max(12, viewportHeight - 240),
                );
            const maxListHeight = Math.min(320, Math.max(160, Math.round(viewportHeight - top - 56)));

            return (
              <div
                ref={historyTooltipRef}
                role="tooltip"
                aria-label="Recent reading history"
                onMouseEnter={cancelHistoryTooltipClose}
                onMouseLeave={scheduleHistoryTooltipClose}
                style={{
                  position: 'fixed',
                  top: `${Math.round(top)}px`,
                  left: `${Math.round(left)}px`,
                  width: `${Math.round(popoverWidth)}px`,
                  zIndex: 130,
                }}
                className={cn(
                  'rounded-xl border shadow-2xl flex flex-col overflow-visible',
                  isDarkMode
                    ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
                    : 'bg-[#dcc7a5]/98 border-[#9b7d53] text-[#1b1109] backdrop-blur-md',
                )}
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-x-0 h-3',
                    openAbove ? '-bottom-3' : '-top-3',
                  )}
                />
                <div
                  className={cn(
                    'px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 rounded-t-xl',
                    isDarkMode
                      ? 'border-[#2c251e] bg-[#16120f]/80'
                      : 'border-[#ab8e65] bg-[#c5ac85]/90',
                  )}
                >
                  <span className="text-[11px] font-sans font-semibold truncate">
                    History
                  </span>
                  {onOpenReadingHistory && (
                    <button
                      type="button"
                      onClick={() => {
                        closeHistoryTooltipImmediately();
                        onOpenReadingHistory(historyButtonRef.current);
                      }}
                      className={cn(
                        'inline-flex items-center gap-0.5 text-[11px] font-sans font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm',
                        isDarkMode
                          ? 'text-amber-300 hover:text-amber-200'
                          : 'text-amber-800 hover:text-amber-950',
                      )}
                    >
                      <span>Open</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div
                  style={{ maxHeight: `${maxListHeight}px` }}
                  onScroll={() =>
                    setHoveredEntryContext((prev) =>
                      prev?.source === 'history' ? null : prev,
                    )
                  }
                  className="p-1.5 overflow-y-auto"
                >
                  {recentHistoryEntries.length === 0 ? (
                    <p
                      className={cn(
                        'px-2.5 py-2 text-xs font-sans',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#665c50]',
                      )}
                    >
                      No history entries yet
                    </p>
                  ) : (
                    <ul className="space-y-0.5">
                      {recentHistoryEntries.map((entry) => {
                        const isEntryHovered =
                          hoveredEntryContext?.source === 'history' &&
                          hoveredEntryContext.itemId === entry.id;
                        const openRowContext = (el: HTMLElement) => {
                          cancelHistoryTooltipClose();
                          const r = el.getBoundingClientRect();
                          setHoveredEntryContext({
                            source: 'history',
                            itemId: entry.id,
                            novelId: entry.novelId,
                            novelTitle: entry.novelTitle,
                            novelAuthor: entry.novelAuthor,
                            version: entry.version,
                            chapterIndex: entry.chapterIndex,
                            sceneIndex: entry.sceneIndex,
                            dialogueIndex: entry.dialogueIndex,
                            chapterTitle: entry.chapterTitle,
                            sceneTitle: entry.sceneTitle,
                            speakerName: entry.speakerName,
                            entryText: entry.text.trim(),
                            isHighlightQuote: false,
                            timestamp: entry.readAt,
                            rowRect: {
                              top: r.top,
                              bottom: r.bottom,
                              left: r.left,
                              right: r.right,
                              height: r.height,
                            },
                          });
                        };
                        return (
                          <li key={entry.id}>
                            <button
                              type="button"
                              onMouseEnter={(e) => openRowContext(e.currentTarget)}
                              onFocus={(e) => openRowContext(e.currentTarget)}
                              onMouseLeave={() =>
                                setHoveredEntryContext((prev) =>
                                  prev?.itemId === entry.id ? null : prev,
                                )
                              }
                              onBlur={() =>
                                setHoveredEntryContext((prev) =>
                                  prev?.itemId === entry.id ? null : prev,
                                )
                              }
                              onClick={() => {
                                setHoveredEntryContext(null);
                                closeHistoryTooltipImmediately();
                                onJumpToPassage?.({
                                  novelId: entry.novelId,
                                  version: entry.version,
                                  chapterIndex: entry.chapterIndex,
                                  sceneIndex: entry.sceneIndex,
                                  dialogueIndex: entry.dialogueIndex,
                                  chapterTitle: entry.chapterTitle || '',
                                  sceneTitle: entry.sceneTitle || '',
                                  matchText: entry.text,
                                });
                              }}
                              className={cn(
                                'group w-full flex items-center justify-between gap-2 text-left px-2.5 py-2 rounded-lg font-serif text-[13px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                                isEntryHovered
                                  ? isDarkMode
                                    ? 'bg-[#26201a] text-amber-100'
                                    : 'bg-[#efe8dc] text-amber-950'
                                  : isDarkMode
                                    ? 'text-[#ece6dd] hover:bg-[#26201a] hover:text-amber-100'
                                    : 'text-[#1b1109] hover:bg-[#b99d73] hover:text-amber-950',
                              )}
                            >
                              <span className="line-clamp-2 flex-1 min-w-0">
                                {entry.text.trim()}
                              </span>
                              <ChevronRight
                                aria-hidden="true"
                                className={cn(
                                  'w-3.5 h-3.5 shrink-0 transition-opacity',
                                  isEntryHovered
                                    ? 'opacity-80'
                                    : 'opacity-0 group-hover:opacity-75 group-focus-visible:opacity-75',
                                  isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                )}
                              />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {hoveredEntryContext &&
        typeof document !== 'undefined' &&
        ((hoveredEntryContext.source === 'highlights' &&
          highlightsTooltipAnchor &&
          !isBookmarksOpen) ||
          (hoveredEntryContext.source === 'history' &&
            historyTooltipAnchor &&
            !isReadingHistoryOpen)) &&
        createPortal(
          (() => {
            void contextNovelLoadVersion;
            const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
            const parentRect =
              (hoveredEntryContext.source === 'highlights'
                ? highlightsTooltipRef.current
                : historyTooltipRef.current
              )?.getBoundingClientRect() || hoveredEntryContext.rowRect;
            const gap = 8;
            const margin = 12;
            const idealWidth = 320;
            const minSideWidth = 220;
            const spaceRight = Math.floor(viewportWidth - parentRect.right - gap - margin);
            const spaceLeft = Math.floor(parentRect.left - gap - margin);

            let contextWidth: number;
            let left: number;
            let top: number;
            const estimatedHeight = 260;

            if (spaceRight >= idealWidth) {
              contextWidth = idealWidth;
              left = parentRect.right + gap;
              top = Math.max(
                margin,
                Math.min(
                  hoveredEntryContext.rowRect.top - 10,
                  viewportHeight - estimatedHeight - margin,
                ),
              );
            } else if (spaceLeft >= idealWidth) {
              contextWidth = idealWidth;
              left = parentRect.left - gap - contextWidth;
              top = Math.max(
                margin,
                Math.min(
                  hoveredEntryContext.rowRect.top - 10,
                  viewportHeight - estimatedHeight - margin,
                ),
              );
            } else if (spaceRight >= minSideWidth || spaceLeft >= minSideWidth) {
              if (spaceRight >= spaceLeft) {
                contextWidth = Math.min(idealWidth, spaceRight);
                left = parentRect.right + gap;
              } else {
                contextWidth = Math.min(idealWidth, spaceLeft);
                left = parentRect.left - gap - contextWidth;
              }
              top = Math.max(
                margin,
                Math.min(
                  hoveredEntryContext.rowRect.top - 10,
                  viewportHeight - estimatedHeight - margin,
                ),
              );
            } else {
              // Narrow viewport: place cleanly below (or above) the parent tooltip so it never overlaps it
              contextWidth = Math.min(
                Math.max(240, Math.round(parentRect.right - parentRect.left)),
                viewportWidth - margin * 2,
              );
              left = Math.max(
                margin,
                Math.min(parentRect.left, viewportWidth - contextWidth - margin),
              );
              const spaceBelowParent = viewportHeight - parentRect.bottom - gap - margin;
              if (spaceBelowParent >= 160 || spaceBelowParent >= parentRect.top - margin) {
                top = parentRect.bottom + gap;
              } else {
                top = Math.max(margin, parentRect.top - gap - estimatedHeight);
              }
            }
            const maxContextHeight = Math.max(150, Math.round(viewportHeight - top - margin));

            const meta = novelLookupById.get(hoveredEntryContext.novelId);
            const bookTitle = meta?.title || hoveredEntryContext.novelTitle || 'Unknown work';
            const bookAuthor = meta?.author || hoveredEntryContext.novelAuthor || '';
            const coverImage = meta?.coverImage;
            const accentColor = meta?.accentColor || '#5c4b37';
            const cachedNovel = getCachedNovelData(
              hoveredEntryContext.novelId,
              hoveredEntryContext.version,
            );
            const passageContext = extractPassageContextFromNovel(
              cachedNovel,
              hoveredEntryContext.chapterIndex,
              hoveredEntryContext.sceneIndex,
              hoveredEntryContext.dialogueIndex,
            );
            const chapterLabel =
              hoveredEntryContext.chapterTitle?.trim() ||
              cachedNovel?.chapters?.[hoveredEntryContext.chapterIndex]?.title ||
              `Chapter ${hoveredEntryContext.chapterIndex + 1}`;
            const sceneLabel =
              hoveredEntryContext.sceneTitle?.trim() ||
              cachedNovel?.chapters?.[hoveredEntryContext.chapterIndex]?.scenes?.[
                hoveredEntryContext.sceneIndex
              ]?.title ||
              '';
            const currentSpeaker =
              passageContext?.current?.speaker || hoveredEntryContext.speakerName;
            const currentFullText =
              passageContext?.current?.text || hoveredEntryContext.entryText;
            const timestampLabel = formatContextTimestamp(hoveredEntryContext.timestamp);

            return (
              <div
                role="tooltip"
                aria-label="Passage context"
                style={{
                  position: 'fixed',
                  top: `${Math.round(top)}px`,
                  left: `${Math.round(left)}px`,
                  width: `${Math.round(contextWidth)}px`,
                  maxHeight: `${maxContextHeight}px`,
                  zIndex: 135,
                }}
                className={cn(
                  'pointer-events-none rounded-xl border shadow-2xl overflow-hidden flex flex-col',
                  isDarkMode
                    ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
                    : 'bg-[#dcc7a5]/98 border-[#9b7d53] text-[#1b1109] backdrop-blur-md',
                )}
              >
                {/* Book & Location Header */}
                <div
                  className={cn(
                    'px-3 py-2.5 border-b flex items-start gap-2.5 shrink-0',
                    isDarkMode
                      ? 'border-[#2c251e] bg-[#16120f]/85'
                      : 'border-[#ab8e65] bg-[#c5ac85]/90',
                  )}
                >
                  <div
                    className="relative w-7 aspect-[2/3] rounded overflow-hidden shrink-0 shadow-xs ring-1 ring-black/15 dark:ring-white/10 mt-0.5"
                    style={{ backgroundColor: accentColor }}
                  >
                    {coverImage ? (
                      <img
                        src={coverImage}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <BookOpen className="w-3.5 h-3.5 text-white/85" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-serif font-bold text-xs leading-snug truncate">
                      {bookTitle}
                    </div>
                    {bookAuthor && (
                      <div
                        className={cn(
                          'text-[11px] font-sans truncate',
                          isDarkMode ? 'text-[#a39889]' : 'text-[#665c50]',
                        )}
                      >
                        {bookAuthor}
                      </div>
                    )}
                    <div
                      className={cn(
                        'mt-1 text-[10.5px] font-sans leading-snug line-clamp-2',
                        isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                      )}
                    >
                      {chapterLabel}
                      {sceneLabel && sceneLabel !== chapterLabel ? ` · ${sceneLabel}` : ''}
                    </div>
                  </div>
                </div>

                {/* Surrounding Passage Context */}
                <div className="px-3 py-2.5 space-y-2 overflow-hidden">
                  {passageContext?.before && (
                    <p
                      className={cn(
                        'font-serif text-[11.5px] leading-relaxed line-clamp-2',
                        isDarkMode ? 'text-[#8c8173]' : 'text-[#786d5f]',
                      )}
                    >
                      {passageContext.before.speaker && (
                        <span className="font-sans text-[10px] font-semibold uppercase tracking-wide mr-1.5 opacity-80">
                          {passageContext.before.speaker}
                        </span>
                      )}
                      {passageContext.before.text}
                    </p>
                  )}

                  <div
                    className={cn(
                      'pl-2.5 border-l-2 font-serif text-[12.5px] leading-relaxed',
                      isDarkMode
                        ? 'border-amber-400/70 text-[#f3ede4]'
                        : 'border-amber-700/75 text-[#1b1109]',
                    )}
                  >
                    {currentSpeaker && (
                      <div
                        className={cn(
                          'font-sans text-[10px] font-semibold uppercase tracking-wide mb-0.5',
                          isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                        )}
                      >
                        {currentSpeaker}
                      </div>
                    )}
                    <p className="line-clamp-5">
                      {hoveredEntryContext.isHighlightQuote
                        ? renderHighlightedContextText(
                            currentFullText,
                            hoveredEntryContext.entryText,
                            isDarkMode,
                          )
                        : currentFullText}
                    </p>
                  </div>

                  {passageContext?.after && (
                    <p
                      className={cn(
                        'font-serif text-[11.5px] leading-relaxed line-clamp-2',
                        isDarkMode ? 'text-[#8c8173]' : 'text-[#786d5f]',
                      )}
                    >
                      {passageContext.after.speaker && (
                        <span className="font-sans text-[10px] font-semibold uppercase tracking-wide mr-1.5 opacity-80">
                          {passageContext.after.speaker}
                        </span>
                      )}
                      {passageContext.after.text}
                    </p>
                  )}

                  {(hoveredEntryContext.note || hoveredEntryContext.aiInsight) && (
                    <div
                      className={cn(
                        'pt-1.5 border-t text-[11px] font-sans leading-snug line-clamp-3',
                        isDarkMode
                          ? 'border-[#2c251e] text-[#c7bdb0]'
                          : 'border-[#e8e0d3] text-[#332112]',
                      )}
                    >
                      {hoveredEntryContext.note || hoveredEntryContext.aiInsight}
                    </div>
                  )}

                  {(timestampLabel || (hoveredEntryContext.tags && hoveredEntryContext.tags.length > 0)) && (
                    <div
                      className={cn(
                        'pt-1 flex items-center justify-between gap-2 text-[10px] font-sans',
                        isDarkMode ? 'text-[#8d8275]' : 'text-[#4e3621]',
                      )}
                    >
                      <span className="truncate">
                        {hoveredEntryContext.tags && hoveredEntryContext.tags.length > 0
                          ? hoveredEntryContext.tags.slice(0, 3).map((t) => `#${t}`).join('  ')
                          : ''}
                      </span>
                      {timestampLabel && (
                        <span className="shrink-0 tabular-nums">{timestampLabel}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })(),
          document.body,
        )}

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
            onBookDeleted={onBookDeleted}
            anchorEl={importQueueAnchorEl}
            anchorAlign="right"
          />
        </React.Suspense>
      )}

      {/* Book Card Right-Click Context Menu */}
      {contextMenu && (() => {
        const targetNovel = contextMenu.novel;
        const isAvailable = targetNovel.available !== false;
        const isCompleted = completedNovelIds.includes(targetNovel.id);
        const pageInfo = novelPageProgress[targetNovel.id];
        const totalPages = (pageInfo && pageInfo.total > 0)
          ? pageInfo.total
          : getNovelBookPageCount(targetNovel.id, 'unabridged');
        const readPages = pageInfo?.read || 0;
        const percent = novelCompletions[targetNovel.id] ?? (totalPages > 0 ? Math.min(100, Math.round((readPages / totalPages) * 100)) : 0);
        const hasProgress = readPages > 0 || isCompleted;
        const targetGenres = getNovelGenres(targetNovel);
        const primaryGenre = selectedGenre || targetGenres[0];
        const isAdmin = user?.email === 'jwalter1@gmail.com';

        const supportsAbridged =
          isAvailable && (!targetNovel.allowedVersions || targetNovel.allowedVersions.includes('abridged'));
        const supportsUnabridged =
          isAvailable && (!targetNovel.allowedVersions || targetNovel.allowedVersions.includes('unabridged'));

        return (
          <>
          <div
            ref={contextMenuRef}
            role="menu"
            aria-label={`Actions for ${targetNovel.title}`}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: contextMenuPos ? `${contextMenuPos.left}px` : `${contextMenu.x}px`,
              top: contextMenuPos ? `${contextMenuPos.top}px` : `${contextMenu.y}px`,
              visibility: contextMenuPos ? 'visible' : 'hidden',
            }}
            className={cn(
              "fixed z-[250] w-64 max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none",
              isDarkMode
                ? "bg-[#1a1714]/95 border-[#383027] text-[#ece6dd]"
                : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
            )}
          >
            {/* Card Context Header */}
            <div className={cn(
              "px-3.5 py-2.5 border-b flex items-start gap-2.5",
              isDarkMode ? "bg-[#14110e]/80 border-[#2e2822]" : "bg-[#f6f3ec]/90 border-[#e5dfd5]"
            )}>
              <span
                className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ring-1 ring-white/20"
                style={{ backgroundColor: targetNovel.accentColor }}
              />
              <div className="min-w-0 flex-1">
                <div className="font-serif font-bold text-xs leading-snug line-clamp-1">
                  {targetNovel.title}
                </div>
                <div className={cn(
                  "text-[11px] leading-tight mt-0.5 flex items-center justify-between gap-2 tabular-nums",
                  isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
                )}>
                  <span className="truncate">{targetNovel.author}</span>
                  {isAvailable && (
                    <span className="shrink-0 font-semibold">
                      {percent}%
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Area 1: Filter & Admin Actions */}
            {(primaryGenre || targetNovel.author || (isAdmin && isAvailable && (onOpenAdminForNovel || onOpenAdmin))) && (
              <div className="p-1.5 space-y-0.5 text-xs" onMouseEnter={closeBeginReadingMenus}>
                {/* Filter by Genre */}
                {primaryGenre && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSelectedGenre((prev) => (prev === primaryGenre ? null : primaryGenre));
                      setContextMenu(null);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#e6d7be] text-[#1b1109]"
                    )}
                  >
                    <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">
                      {selectedGenre === primaryGenre
                        ? `Clear "${primaryGenre}" Filter`
                        : `Filter by ${primaryGenre}`}
                    </span>
                  </button>
                )}

                {/* Filter by Author */}
                {targetNovel.author && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const trimmedAuthor = targetNovel.author.trim();
                      setSelectedAuthor((prev) =>
                        prev === trimmedAuthor ? null : trimmedAuthor
                      );
                      setContextMenu(null);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#e6d7be] text-[#1b1109]"
                    )}
                  >
                    <UserRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">
                      {selectedAuthor === targetNovel.author.trim()
                        ? `Clear "${targetNovel.author}" Filter`
                        : `Filter by ${targetNovel.author}`}
                    </span>
                  </button>
                )}

                {/* Admin: Open in Asset Manager */}
                {isAdmin && isAvailable && (onOpenAdminForNovel || onOpenAdmin) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      if (onOpenAdminForNovel) {
                        onOpenAdminForNovel(targetNovel.id);
                      } else {
                        onOpenAdmin();
                      }
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#e6d7be] text-[#1b1109]"
                    )}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Open in Asset Manager</span>
                  </button>
                )}
              </div>
            )}

            {/* Area 2: Editions & Companion Views */}
            {isAvailable && (
              <div className={cn(
                "p-1.5 space-y-0.5 text-xs border-t",
                isDarkMode
                  ? "bg-[#15120f]/60 border-[#2e2822]"
                  : "bg-[#f8f5ee]/70 border-[#e7e0d4]"
              )}>
                <div className={cn(
                  "px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-widest",
                  isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
                )}>
                  Read &amp; Explore
                </div>

                {/* Split Begin Reading: Unabridged & Abridged (Level 1 -> Reader Type Submenu) */}
                {onBeginReading && (supportsUnabridged || supportsAbridged) && (
                  <>
                    {(['unabridged', 'abridged'] as BookVersion[]).map((versionOption) => {
                      const supported =
                        versionOption === 'abridged' ? supportsAbridged : supportsUnabridged;
                      const isSubmenuOpen = beginReadingSubmenu?.version === versionOption;
                      const isTouchExpanded = expandedTouchVersion === versionOption;
                      const editionLabel = versionOption === 'abridged' ? 'Abridged' : 'Unabridged';

                      return (
                        <div key={versionOption}>
                          <button
                            type="button"
                            role="menuitem"
                            data-version={versionOption}
                            aria-haspopup="menu"
                            aria-expanded={isSubmenuOpen || isTouchExpanded}
                            disabled={!supported}
                            onMouseEnter={(e) => {
                              if (!supported) {
                                closeBeginReadingMenus();
                                return;
                              }
                              openBeginReadingSubmenu(e.currentTarget, versionOption);
                            }}
                            onMouseLeave={scheduleSubmenuClose}
                            onKeyDown={(e) => {
                              if (!supported) return;
                              if (e.key === 'ArrowRight') {
                                e.preventDefault();
                                openBeginReadingSubmenu(e.currentTarget, versionOption);
                                window.setTimeout(() => {
                                  submenuRef.current?.querySelector('button')?.focus();
                                }, 0);
                              }
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!supported) return;
                              const isTouchOnly =
                                typeof window !== 'undefined' &&
                                window.matchMedia('(hover: none)').matches;
                              if (isTouchOnly) {
                                setExpandedTouchVersion((prev) =>
                                  prev === versionOption ? null : versionOption
                                );
                                return;
                              }
                              closeBeginReadingMenus();
                              setContextMenu(null);
                              onBeginReading(targetNovel.id, versionOption, readerViewMode);
                            }}
                            className={cn(
                              "w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors",
                              !supported
                                ? "opacity-40 cursor-not-allowed"
                                : cn(
                                    "cursor-pointer",
                                    isSubmenuOpen
                                      ? isDarkMode
                                        ? "bg-[#2a231c] text-amber-200"
                                        : "bg-[#eee8dc] text-[#1b1109]"
                                      : isDarkMode
                                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                                        : "hover:bg-[#b99d73] text-[#1b1109]"
                                  )
                            )}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Play className="w-3.5 h-3.5 text-amber-500 fill-amber-500/20 shrink-0" />
                              <span className="truncate">Begin Reading ({editionLabel})</span>
                            </span>
                            {supported ? (
                              <ChevronRight
                                className={cn(
                                  "w-3.5 h-3.5 opacity-55 shrink-0 transition-transform",
                                  isTouchExpanded && "rotate-90"
                                )}
                              />
                            ) : (
                              <span className="text-[9px] uppercase tracking-wider opacity-70 shrink-0">
                                N/A
                              </span>
                            )}
                          </button>

                          {/* Touch fallback inline Reader Type options */}
                          {supported && isTouchExpanded && (
                            <div className={cn(
                              "mt-0.5 ml-4 pl-2 border-l space-y-0.5",
                              isDarkMode ? "border-[#383027]" : "border-[#ddd5c8]"
                            )}>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setExpandedTouchVersion(null);
                                  setContextMenu(null);
                                  onBeginReading(targetNovel.id, versionOption, 'visual');
                                }}
                                className={cn(
                                  "w-full px-2 py-1 rounded-md flex items-center gap-2 text-left text-[11px] font-medium cursor-pointer",
                                  isDarkMode ? "hover:bg-[#2a231c] text-[#ece6dd]" : "hover:bg-[#b99d73] text-[#1b1109]"
                                )}
                              >
                                <ImageIcon className="w-3 h-3 text-amber-500 shrink-0" />
                                <span>Visual Stage</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setExpandedTouchVersion(null);
                                  setContextMenu(null);
                                  onBeginReading(targetNovel.id, versionOption, 'stacked');
                                }}
                                className={cn(
                                  "w-full px-2 py-1 rounded-md flex items-center gap-2 text-left text-[11px] font-medium cursor-pointer",
                                  isDarkMode ? "hover:bg-[#2a231c] text-[#ece6dd]" : "hover:bg-[#b99d73] text-[#1b1109]"
                                )}
                              >
                                <List className="w-3 h-3 text-amber-500 shrink-0" />
                                <span>Stacked List</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}

                {/* Progress */}
                {onOpenProgress && (
                  <button
                    type="button"
                    role="menuitem"
                    onMouseEnter={closeBeginReadingMenus}
                    onClick={() => {
                      closeBeginReadingMenus();
                      setContextMenu(null);
                      onOpenProgress(targetNovel.id);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#b99d73] text-[#1b1109]"
                    )}
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Progress</span>
                  </button>
                )}

                {/* Dramatis Personae */}
                {onOpenDramatisPersonae && (
                  <button
                    type="button"
                    role="menuitem"
                    onMouseEnter={closeBeginReadingMenus}
                    onClick={() => {
                      closeBeginReadingMenus();
                      setContextMenu(null);
                      onOpenDramatisPersonae(targetNovel.id);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#b99d73] text-[#1b1109]"
                    )}
                  >
                    <Users className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Dramatis Personae</span>
                  </button>
                )}

                {/* Relationship Map */}
                {onOpenRelationshipMap && (
                  <button
                    type="button"
                    role="menuitem"
                    onMouseEnter={closeBeginReadingMenus}
                    onClick={() => {
                      closeBeginReadingMenus();
                      setContextMenu(null);
                      onOpenRelationshipMap(targetNovel.id);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#b99d73] text-[#1b1109]"
                    )}
                  >
                    <Network className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>Relationship Map</span>
                  </button>
                )}
              </div>
            )}

            {/* Area 3: Progress Status & Admin Archive Mutations */}
            {((isAvailable && (!isCompleted || hasProgress)) || isAdmin) && (
              <div
                onMouseEnter={closeBeginReadingMenus}
                className={cn(
                  "p-1.5 space-y-0.5 text-xs border-t",
                  isDarkMode ? "border-[#2e2822]" : "border-[#e7e0d4]"
                )}
              >
                {isAvailable && !isCompleted && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isMarkingComplete}
                    onClick={() => {
                      if (!isConfirmingMarkComplete) {
                        setIsConfirmingReset(false);
                        setIsConfirmingArchive(false);
                        setIsConfirmingMarkComplete(true);
                        return;
                      }
                      void handleContextMarkComplete(targetNovel);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer disabled:opacity-60",
                      isConfirmingMarkComplete && !isMarkingComplete
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : isDarkMode
                          ? "hover:bg-[#2a231c] text-emerald-300"
                          : "hover:bg-emerald-50 text-emerald-800"
                    )}
                  >
                    {isMarkingComplete ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {isMarkingComplete
                        ? 'Marking Completed...'
                        : isConfirmingMarkComplete
                          ? 'Confirm Mark Completed'
                          : 'Mark as Completed'}
                    </span>
                  </button>
                )}

                {isAvailable && hasProgress && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (!isConfirmingReset) {
                        setIsConfirmingMarkComplete(false);
                        setIsConfirmingArchive(false);
                        setIsConfirmingReset(true);
                        return;
                      }
                      handleContextResetProgress(targetNovel);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                      isConfirmingReset
                        ? "bg-red-600 text-white hover:bg-red-700"
                        : isDarkMode
                          ? "hover:bg-red-950/50 text-red-400"
                          : "hover:bg-red-50 text-red-700"
                    )}
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{isConfirmingReset ? 'Confirm Reset Progress' : 'Reset Progress'}</span>
                  </button>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isArchivingBook}
                    onClick={() => {
                      if (!isConfirmingArchive) {
                        setIsConfirmingMarkComplete(false);
                        setIsConfirmingReset(false);
                        setIsConfirmingArchive(true);
                        return;
                      }
                      void handleContextArchiveBook(targetNovel);
                    }}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer disabled:opacity-60",
                      isConfirmingArchive && !isArchivingBook
                        ? "bg-amber-600 text-white hover:bg-amber-700"
                        : isDarkMode
                          ? "hover:bg-[#2a231c] text-amber-300"
                          : "hover:bg-amber-50 text-amber-800"
                    )}
                  >
                    {isArchivingBook ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Archive className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {isArchivingBook
                        ? 'Archiving...'
                        : isConfirmingArchive
                          ? 'Confirm Archive Book'
                          : 'Archive Book'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Level 2 Submenu: Reader Type for Abridged / Unabridged */}
          {beginReadingSubmenu && onBeginReading && (
            <div
              ref={submenuRef}
              role="menu"
              aria-label={`Reader type for ${beginReadingSubmenu.version} edition`}
              onMouseEnter={clearSubmenuCloseTimer}
              onMouseLeave={scheduleSubmenuClose}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const prevVersion = beginReadingSubmenu.version;
                  setBeginReadingSubmenu(null);
                  const btn = contextMenuRef.current?.querySelector(`button[data-version="${prevVersion}"]`) as HTMLButtonElement | null;
                  btn?.focus();
                }
              }}
              style={{
                left: `${beginReadingSubmenu.left}px`,
                top: `${beginReadingSubmenu.top}px`,
              }}
              className={cn(
                "fixed z-[255] w-56 rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none p-1.5 space-y-0.5 text-xs",
                isDarkMode
                  ? "bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]"
                  : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
              )}
            >
              <div className={cn(
                "px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest flex items-center justify-between gap-2",
                isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
              )}>
                <span>Reader Type</span>
                <span className="opacity-80">
                  {beginReadingSubmenu.version === 'abridged' ? 'Abridged' : 'Unabridged'}
                </span>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const version = beginReadingSubmenu.version;
                  closeBeginReadingMenus();
                  setContextMenu(null);
                  onBeginReading(targetNovel.id, version, 'visual');
                }}
                className={cn(
                  "w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#b99d73] text-[#1b1109]"
                )}
              >
                <span className="flex items-start gap-2.5 min-w-0">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="block font-medium leading-tight">Visual Stage</span>
                    <span className={cn(
                      "block text-[10px] leading-tight mt-0.5",
                      isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
                    )}>
                      Illustrated scene canvas
                    </span>
                  </span>
                </span>
                {readerViewMode === 'visual' && (
                  <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const version = beginReadingSubmenu.version;
                  closeBeginReadingMenus();
                  setContextMenu(null);
                  onBeginReading(targetNovel.id, version, 'stacked');
                }}
                className={cn(
                  "w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#b99d73] text-[#1b1109]"
                )}
              >
                <span className="flex items-start gap-2.5 min-w-0">
                  <List className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="block font-medium leading-tight">Stacked List</span>
                    <span className={cn(
                      "block text-[10px] leading-tight mt-0.5",
                      isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
                    )}>
                      Continuous scrolled passages
                    </span>
                  </span>
                </span>
                {readerViewMode === 'stacked' && (
                  <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
              </button>
            </div>
          )}
        </>
        );
      })()}
    </div>
  );
}, (prev, next) => {
  // While hidden in memory (reading a book), skip all React re-renders completely
  if (!prev.isActive && !next.isActive) return true;
  return false;
});
NovelLanding.displayName = 'NovelLanding';
