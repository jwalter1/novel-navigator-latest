import React from 'react';
import { createPortal } from 'react-dom';
import {
  Flame,
  ChevronRight,
  Loader2,
  TrendingUp,
  Share2,
  BookOpen,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../../types';
import type { User } from '../../firebase';
import type { ReadingGoalSummary } from '../../services/readingStatsService';
import type { ReadingHistoryEntry } from '../../services/readingHistoryService';
import type { Bookmark, Highlight } from '../../services/cacheService';
import type { QuoteSharePayload } from '../../lib/quoteImageGenerator';
import type { LibraryPassageJumpTarget } from '../LibrarySearchModal';
import type {
  ReadingAccumulationMetric,
  ReadingAccumulationSeries,
} from '../../lib/readingAccumulation';
import { getCachedNovelData } from '../../data/bookData';
import { resolveDirectMediaUrl } from '../../lib/platform';
import { applyCoverCacheVersion } from '../../lib/resolutionUtils';
import {
  extractPassageContextFromNovel,
  formatContextTimestamp,
  type HoveredEntryContextTarget,
} from '../../lib/novelLandingHelpers';
import { lazyWithRetry } from '../../lib/lazyWithRetry';

const ReadingCalendarHeatmap = lazyWithRetry(() =>
  import('../ReadingCalendarHeatmap').then((m) => ({ default: m.ReadingCalendarHeatmap })),
);
const ReadingAccumulationChart = lazyWithRetry(() =>
  import('../ReadingAccumulationChart').then((m) => ({ default: m.ReadingAccumulationChart })),
);

export interface PopoverAnchorRect {
  top: number;
  left: number;
  bottom: number;
  width: number;
}

export type RecentHighlightTooltipItem =
  | { id: string; text: string; kind: 'highlight'; highlight: Highlight }
  | { id: string; text: string; kind: 'bookmark'; bookmark: Bookmark };

export function renderHighlightedContextText(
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

export interface LandingActivityPopoversProps {
  isDarkMode: boolean;
  user: User | null;
  goalSummary: ReadingGoalSummary;
  goalStatsButtonRef: React.RefObject<HTMLButtonElement | null>;
  setGoalModalInitialTab: React.Dispatch<
    React.SetStateAction<'overview' | 'calendar' | 'timeline' | 'sessions' | 'goal'>
  >;
  setGoalModalInitialOverviewMode: React.Dispatch<React.SetStateAction<'daily' | 'cumulative'>>;
  setGoalModalInitialMetric: React.Dispatch<React.SetStateAction<'pages' | 'time' | undefined>>;
  setGoalModalAnchorEl: React.Dispatch<React.SetStateAction<HTMLElement | null>>;
  setIsGoalDetailsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  streakPopoverAnchor: PopoverAnchorRect | null;
  streakPopoverRef: React.RefObject<HTMLDivElement | null>;
  cancelStreakPopoverClose: () => void;
  scheduleStreakPopoverClose: () => void;
  closeStreakPopoverImmediately: () => void;
  accumulationPopoverAnchor: PopoverAnchorRect | null;
  accumulationPopoverRef: React.RefObject<HTMLDivElement | null>;
  accumulationPopoverMetric: ReadingAccumulationMetric;
  setAccumulationPopoverMetric: React.Dispatch<React.SetStateAction<ReadingAccumulationMetric>>;
  accumulationSeries: ReadingAccumulationSeries;
  cancelAccumulationPopoverClose: () => void;
  scheduleAccumulationPopoverClose: () => void;
  closeAccumulationPopoverImmediately: () => void;
  highlightsTooltipAnchor: PopoverAnchorRect | null;
  highlightsTooltipRef: React.RefObject<HTMLDivElement | null>;
  highlightsButtonRef: React.RefObject<HTMLButtonElement | null>;
  isBookmarksOpen: boolean;
  cancelHighlightsTooltipClose: () => void;
  scheduleHighlightsTooltipClose: () => void;
  closeHighlightsTooltipImmediately: () => void;
  recentHighlightTooltipItems: RecentHighlightTooltipItem[];
  onOpenBookmarks?: (anchorEl?: HTMLElement | null) => void;
  onSelectHighlightFromSearch?: (highlight: Highlight) => void;
  onSelectBookmarkFromSearch?: (bookmark: Bookmark) => void;
  onShareQuoteImage?: (payload: QuoteSharePayload) => void;
  historyTooltipAnchor: PopoverAnchorRect | null;
  historyTooltipRef: React.RefObject<HTMLDivElement | null>;
  historyButtonRef: React.RefObject<HTMLButtonElement | null>;
  isReadingHistoryOpen: boolean;
  cancelHistoryTooltipClose: () => void;
  scheduleHistoryTooltipClose: () => void;
  closeHistoryTooltipImmediately: () => void;
  recentHistoryEntries: ReadingHistoryEntry[];
  onOpenReadingHistory?: (anchorEl?: HTMLElement | null) => void;
  onJumpToPassage?: (target: LibraryPassageJumpTarget) => void;
  hoveredEntryContext: HoveredEntryContextTarget | null;
  setHoveredEntryContext: React.Dispatch<React.SetStateAction<HoveredEntryContextTarget | null>>;
  contextNovelLoadVersion: number;
  novelLookupById: Map<string, NovelMetadata>;
  coverRefreshVersion: number;
}

export const LandingActivityPopovers: React.FC<LandingActivityPopoversProps> = ({
  isDarkMode,
  user,
  goalSummary,
  goalStatsButtonRef,
  setGoalModalInitialTab,
  setGoalModalInitialOverviewMode,
  setGoalModalInitialMetric,
  setGoalModalAnchorEl,
  setIsGoalDetailsOpen,
  streakPopoverAnchor,
  streakPopoverRef,
  cancelStreakPopoverClose,
  scheduleStreakPopoverClose,
  closeStreakPopoverImmediately,
  accumulationPopoverAnchor,
  accumulationPopoverRef,
  accumulationPopoverMetric,
  setAccumulationPopoverMetric,
  accumulationSeries,
  cancelAccumulationPopoverClose,
  scheduleAccumulationPopoverClose,
  closeAccumulationPopoverImmediately,
  highlightsTooltipAnchor,
  highlightsTooltipRef,
  highlightsButtonRef,
  isBookmarksOpen,
  cancelHighlightsTooltipClose,
  scheduleHighlightsTooltipClose,
  closeHighlightsTooltipImmediately,
  recentHighlightTooltipItems,
  onOpenBookmarks,
  onSelectHighlightFromSearch,
  onSelectBookmarkFromSearch,
  onShareQuoteImage,
  historyTooltipAnchor,
  historyTooltipRef,
  historyButtonRef,
  isReadingHistoryOpen,
  cancelHistoryTooltipClose,
  scheduleHistoryTooltipClose,
  closeHistoryTooltipImmediately,
  recentHistoryEntries,
  onOpenReadingHistory,
  onJumpToPassage,
  hoveredEntryContext,
  setHoveredEntryContext,
  contextNovelLoadVersion,
  novelLookupById,
  coverRefreshVersion,
}) => {
  return (
    <>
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
                        src={resolveDirectMediaUrl(
                          applyCoverCacheVersion(coverImage, coverRefreshVersion),
                        )}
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
    </>
  );
};
