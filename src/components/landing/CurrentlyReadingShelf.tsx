import React from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  ChevronRight,
  BookOpen,
  BookOpenCheck,
  GripVertical,
  X,
  Play,
  BarChart3,
  Bookmark as BookmarkIcon,
  Highlighter,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { BookVersion, NovelMetadata } from '../../types';
import type { ActiveReadingEditionInfo } from '../../services/progressService';
import { getNovelBookPageCount } from '../../data/novelPageCounts';
import {
  buildCoverPremiseTooltip,
  formatLastReadLabel,
} from '../../lib/novelLandingHelpers';
import { LandingCoverImage } from '../CatalogNovelCards';
import { useLanguage } from '../../contexts/LanguageContext';
import { useCachedTranslation } from '../../hooks/useTranslatedTexts';

export interface CrDragOverlayMetrics {
  width: number;
  height: number;
  initialX: number;
  initialY: number;
}

export interface CurrentlyReadingShelfProps {
  isDarkMode: boolean;
  isCurrentlyReadingCollapsed: boolean;
  toggleCurrentlyReadingCollapsed: () => void;
  currentlyReadingNovels: NovelMetadata[];
  isOffline?: boolean;
  hiddenOfflineCount?: number;
  canReorderCurrentlyReading: boolean;
  draggingCrId: string | null;
  draggingCrPreviewIndex: number;
  confirmClearCurrentlyReading: boolean;
  setConfirmClearCurrentlyReading: React.Dispatch<React.SetStateAction<boolean>>;
  handleClearCurrentlyReading: () => void;
  onClearCurrentlyReading?: () => void;
  onRemoveCurrentlyReading?: (id: string) => void;
  crGridRef: React.RefObject<HTMLDivElement | null>;
  crSuppressClickUntilRef: React.MutableRefObject<number>;
  crFloatingOverlayRef: React.RefObject<HTMLDivElement | null>;
  crLatestOverlayPosRef: React.MutableRefObject<{ x: number; y: number }>;
  crDragOverlayMetrics: CrDragOverlayMetrics | null;
  novelActiveEdition: Record<string, ActiveReadingEditionInfo>;
  novelPageProgress: Record<string, { read: number; total: number }>;
  novelCompletions: Record<string, number>;
  completedIdSet: Set<string>;
  novelLastOpened: Record<string, number>;
  coverErrorIds: Record<string, boolean>;
  setCoverErrorIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  coverRefreshVersion: number;
  selectedCrNovelId: string | null;
  setSelectedCrNovelId: React.Dispatch<React.SetStateAction<string | null>>;
  schedulePrefetch: (novelId: string, version?: BookVersion) => void;
  cancelScheduledPrefetch: () => void;
  triggerImmediatePrefetch: (novelId: string, version?: BookVersion) => void;
  startCrPointerDrag: (
    e: React.PointerEvent<HTMLElement>,
    novelId: string,
    fromHandle: boolean,
  ) => void;
  moveCrByKeyboard: (novelId: string, delta: -1 | 1) => void;
  handleCardContextMenu: (e: React.MouseEvent, novel: NovelMetadata) => void;
  importQueueNotesByNovelId: Record<string, string>;
  onSelect: (id: string) => void;
  onBeginReading?: (novelId: string, version: BookVersion, viewMode?: 'visual' | 'stacked') => void;
  onOpenProgress?: (novelId: string) => void;
  onOpenBookmarksForNovel?: (novelId: string, tab: 'bookmarks' | 'highlights') => void;
  novelBookmarkCounts?: Record<string, number>;
  novelHighlightCounts?: Record<string, number>;
}

export const CurrentlyReadingShelf: React.FC<CurrentlyReadingShelfProps> = ({
  isDarkMode,
  isCurrentlyReadingCollapsed,
  toggleCurrentlyReadingCollapsed,
  currentlyReadingNovels,
  isOffline = false,
  hiddenOfflineCount = 0,
  canReorderCurrentlyReading,
  draggingCrId,
  draggingCrPreviewIndex,
  confirmClearCurrentlyReading,
  setConfirmClearCurrentlyReading,
  handleClearCurrentlyReading,
  onClearCurrentlyReading,
  onRemoveCurrentlyReading,
  crGridRef,
  crSuppressClickUntilRef,
  crFloatingOverlayRef,
  crLatestOverlayPosRef,
  crDragOverlayMetrics,
  novelActiveEdition,
  novelPageProgress,
  novelCompletions,
  completedIdSet,
  novelLastOpened,
  coverErrorIds,
  setCoverErrorIds,
  coverRefreshVersion,
  selectedCrNovelId,
  setSelectedCrNovelId,
  schedulePrefetch,
  cancelScheduledPrefetch,
  triggerImmediatePrefetch,
  startCrPointerDrag,
  moveCrByKeyboard,
  handleCardContextMenu,
  importQueueNotesByNovelId,
  onSelect,
  onBeginReading,
  onOpenProgress,
  onOpenBookmarksForNovel,
  novelBookmarkCounts,
  novelHighlightCounts,
}) => {
  const { t } = useLanguage();
  const tr = useCachedTranslation();
  return (
    <section
      aria-label={t('currentlyReading')}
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
          title={isCurrentlyReadingCollapsed ? t('expand') : t('collapse')}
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
            {t('currentlyReading')}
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
                    ? `Drop to place at #${draggingCrPreviewIndex + 1} · Esc`
                    : t('dragToReorder')}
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
                      {t('confirmClear')} ({currentlyReadingNovels.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleClearCurrentlyReading}
                      className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t('clearShelf')}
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
                      {t('cancel')}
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
                    aria-label={t('clearShelf')}
                    title={t('clearShelf')}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{t('clearShelf')}</span>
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
                  {isOffline
                    ? hiddenOfflineCount > 0
                      ? t('offlineHiddenShelfNote', { count: hiddenOfflineCount })
                      : t('noBooksOfflineTitle')
                    : t('noCurrentlyReadingBooks')}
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
                const locationText = [
                  activeEdition?.chapterTitle ? tr(activeEdition.chapterTitle) : null,
                  activeEdition?.sceneTitle ? tr(activeEdition.sceneTitle) : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const displayCrTitle = tr(crNovel.title);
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
                              {displayCrTitle}
                            </span>
                          </div>
                          {showCoverImage && (
                            <LandingCoverImage
                              src={crNovel.coverImage}
                              alt={displayCrTitle}
                              priority
                              coverRefreshVersion={coverRefreshVersion}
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
                                {displayCrTitle}
                              </h3>
                              <span className={cn(
                                "shrink-0 text-[9px] uppercase tracking-wider font-semibold font-sans px-1.5 py-px rounded border leading-tight",
                                isDarkMode
                                  ? "bg-[#111318] border-[#2c313b] text-slate-300"
                                  : "light-vellum-inset text-[#3d2817]"
                              )}>
                                {editionVersion === 'abridged' ? t('abridged') : t('unabridged')}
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
                                {totalPages === 1 ? t('page') : t('pages')} ·{' '}
                                <strong
                                  className={cn(
                                    "font-semibold",
                                    isCrCompleted
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-[#7d4912] dark:text-amber-400"
                                  )}
                                >
                                  {isCrCompleted ? t('statusCompleted') : `${percent}%`}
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
                                <span>{isCrCompleted ? t('readAgain') : readPages > 0 ? t('continueReading') : t('read')}</span>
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
                                  title={`${t('progress')} · ${displayCrTitle}`}
                                  className={cn(
                                    "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 cursor-pointer transition-all",
                                    isDarkMode
                                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                      : "light-vellum-btn"
                                  )}
                                >
                                  <BarChart3 className="w-3 h-3 text-[#8c5319] dark:text-amber-500 shrink-0" />
                                  <span>{t('progress')}</span>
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
                                {t('details')}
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
                    {tr(draggedNovel.title)}
                  </span>
                </div>
                {showCoverImage && (
                  <LandingCoverImage
                    src={draggedNovel.coverImage}
                    alt={tr(draggedNovel.title)}
                    priority
                    coverRefreshVersion={coverRefreshVersion}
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
                      {tr(draggedNovel.title)}
                    </h3>
                    <span className={cn(
                      "shrink-0 text-[9px] uppercase tracking-wider font-semibold font-sans px-1.5 py-px rounded border leading-tight",
                      isDarkMode
                        ? "bg-[#111318] border-[#2c313b] text-slate-300"
                        : "bg-[#c5ac85] border-[#9b7d53] text-[#332112]"
                    )}>
                      {editionVersion === 'abridged' ? t('abridged') : t('unabridged')}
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
                      {totalPages === 1 ? t('page') : t('pages')} ·{' '}
                      <strong className="font-semibold text-amber-700 dark:text-amber-400">
                        {percent}%
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center flex-wrap gap-1.5 font-sans">
                    <span className="inline-flex items-center h-6.5 px-2.5 text-[11px] font-semibold bg-amber-700 dark:bg-amber-600 text-[#fffdf9] rounded-md gap-1">
                      <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                      <span>{readPages > 0 ? t('continueReading') : t('read')}</span>
                    </span>
                    {onOpenProgress && (
                      <span className={cn(
                        "inline-flex items-center h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 border",
                        isDarkMode
                          ? "bg-[#1f2229] border-[#323744] text-slate-200"
                          : "bg-[#c5ac85] border-[#9b7d53] text-[#302921]"
                      )}>
                        <BarChart3 className="w-3 h-3 text-amber-600 dark:text-amber-500 shrink-0" />
                        <span>{t('progress')}</span>
                      </span>
                    )}
                    <span className={cn(
                      "inline-flex items-center h-6.5 px-2 text-[11px] font-medium rounded-md border",
                      isDarkMode
                        ? "bg-[#1f2229] border-[#323744] text-slate-200"
                        : "bg-[#c5ac85] border-[#9b7d53] text-[#302921]"
                    )}>
                      {t('details')}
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
  );
};
