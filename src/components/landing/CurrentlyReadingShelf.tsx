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
  BookmarkPlus,
  BookmarkCheck,
  Highlighter,
  Sparkles,
  CheckCircle2,
  Ban,
  Folder,
  SlidersHorizontal,
  Trash2,
  CornerDownRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { BookVersion, NovelMetadata } from '../../types';
import type { ActiveReadingEditionInfo } from '../../services/progressService';
import type { WantToReadRecommendation } from '../../services/bookInterestService';
import {
  getSubShelves,
  getTopLevelShelves,
  type ShelfDefinition,
} from '../../services/shelfService';
import {
  DND_SHELF_TAB_MIME,
  endBookHtmlDrag,
  getActiveBookDrag,
  isBookDragEvent,
  readBookDragPayload,
  startBookHtmlDrag,
  subscribeToActiveBookDrag,
  type ActiveBookDragPayload,
} from '../../lib/shelfDragDrop';
import { ManageShelvesPopover } from './ManageShelvesPopover';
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

export type ReadingShelfTab = string;

export interface CurrentlyReadingShelfProps {
  isDarkMode: boolean;
  viewMode: 'cards' | 'list' | 'covers' | 'small-covers';
  shelves: ShelfDefinition[];
  allCatalogNovels: NovelMetadata[];
  activeShelfTab: ReadingShelfTab;
  onSelectShelfTab: (tab: ReadingShelfTab) => void;
  isCurrentlyReadingCollapsed: boolean;
  toggleCurrentlyReadingCollapsed: () => void;
  currentlyReadingNovels: NovelMetadata[];
  wantToReadNovels: NovelMetadata[];
  wantToReadRecommendations?: WantToReadRecommendation[];
  promptOnExitReading?: boolean;
  onTogglePromptOnExitReading?: (enabled: boolean) => void;
  onCreateShelf?: (name: string, parentId: string | null) => void;
  onSetShelfHidden?: (shelfId: string, hidden: boolean) => void;
  onDeleteShelf?: (shelfId: string) => void;
  onReorderShelves?: (parentId: string | null, orderedIds: string[]) => void;
  onDropBookOnShelf?: (novelId: string, targetShelfId: string, sourceShelfId: string | null) => void;
  onRemoveBookFromShelf?: (shelfId: string, novelId: string) => void;
  onClearShelf?: (shelfId: string) => void;
  isOffline?: boolean;
  hiddenOfflineCount?: number;
  hiddenOfflineWantToReadCount?: number;
  canReorderCurrentlyReading: boolean;
  draggingCrId: string | null;
  draggingCrPreviewIndex: number;
  confirmClearCurrentlyReading: boolean;
  setConfirmClearCurrentlyReading: React.Dispatch<React.SetStateAction<boolean>>;
  handleClearCurrentlyReading: () => void;
  onClearCurrentlyReading?: () => void;
  onRemoveCurrentlyReading?: (id: string) => void;
  onClearWantToRead?: () => void;
  onRemoveWantToRead?: (id: string) => void;
  onAddWantToRead?: (id: string) => void;
  onMoveWantToReadToCurrentlyReading?: (id: string) => void;
  onDismissWantToReadRecommendation?: (id: string) => void;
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
  viewMode,
  shelves,
  allCatalogNovels,
  activeShelfTab,
  onSelectShelfTab,
  isCurrentlyReadingCollapsed,
  toggleCurrentlyReadingCollapsed,
  currentlyReadingNovels,
  wantToReadNovels,
  wantToReadRecommendations = [],
  promptOnExitReading = true,
  onTogglePromptOnExitReading,
  onCreateShelf,
  onSetShelfHidden,
  onDeleteShelf,
  onReorderShelves,
  onDropBookOnShelf,
  onRemoveBookFromShelf,
  onClearShelf,
  isOffline = false,
  hiddenOfflineCount = 0,
  hiddenOfflineWantToReadCount = 0,
  canReorderCurrentlyReading,
  draggingCrId,
  draggingCrPreviewIndex,
  confirmClearCurrentlyReading,
  setConfirmClearCurrentlyReading,
  handleClearCurrentlyReading,
  onClearCurrentlyReading,
  onRemoveCurrentlyReading,
  onClearWantToRead,
  onRemoveWantToRead,
  onAddWantToRead,
  onMoveWantToReadToCurrentlyReading,
  onDismissWantToReadRecommendation,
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
  const [confirmClearWantToRead, setConfirmClearWantToRead] = React.useState(false);
  const [confirmClearGenericShelf, setConfirmClearGenericShelf] = React.useState(false);
  const [collapsedSubShelfIds, setCollapsedSubShelfIds] = React.useState<Record<string, boolean>>({});
  const [confirmClearSubShelfId, setConfirmClearSubShelfId] = React.useState<string | null>(null);
  const [isManageShelvesOpen, setIsManageShelvesOpen] = React.useState(false);
  const [draggingShelfTabId, setDraggingShelfTabId] = React.useState<string | null>(null);
  const [dragOverShelfId, setDragOverShelfId] = React.useState<string | null>(null);
  const [dragOverRemoveZone, setDragOverRemoveZone] = React.useState(false);
  const [activeBookDrag, setActiveBookDrag] = React.useState<ActiveBookDragPayload | null>(() =>
    getActiveBookDrag(),
  );

  React.useEffect(() => {
    return subscribeToActiveBookDrag(() => {
      setActiveBookDrag(getActiveBookDrag());
    });
  }, []);

  const visibleTopShelves = React.useMemo(
    () => getTopLevelShelves(shelves, false),
    [shelves],
  );

  const effectiveTopShelfId = React.useMemo(() => {
    if (visibleTopShelves.some((s) => s.id === activeShelfTab)) {
      return activeShelfTab;
    }
    return visibleTopShelves[0]?.id ?? 'currently-reading';
  }, [visibleTopShelves, activeShelfTab]);

  React.useEffect(() => {
    if (visibleTopShelves.length > 0 && !visibleTopShelves.some((s) => s.id === activeShelfTab)) {
      onSelectShelfTab(visibleTopShelves[0].id);
    }
  }, [visibleTopShelves, activeShelfTab, onSelectShelfTab]);

  const activeSubShelves = React.useMemo(
    () => getSubShelves(shelves, effectiveTopShelfId, false),
    [shelves, effectiveTopShelfId],
  );

  React.useEffect(() => {
    setConfirmClearWantToRead(false);
    setConfirmClearGenericShelf(false);
    setConfirmClearSubShelfId(null);
    setConfirmClearCurrentlyReading(false);
  }, [effectiveTopShelfId, setConfirmClearCurrentlyReading]);

  const effectiveDisplayShelfId = effectiveTopShelfId;
  const activeShelfDef = React.useMemo(
    () => shelves.find((s) => s.id === effectiveDisplayShelfId) ?? null,
    [shelves, effectiveDisplayShelfId],
  );

  const catalogById = React.useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const n of allCatalogNovels) {
      map.set(n.id, n);
    }
    return map;
  }, [allCatalogNovels]);

  const getNovelsForShelf = React.useCallback(
    (shelfId: string): NovelMetadata[] => {
      if (shelfId === 'currently-reading') return currentlyReadingNovels;
      if (shelfId === 'want-to-read') return wantToReadNovels;
      const def = shelves.find((s) => s.id === shelfId);
      if (!def) return [];
      const out: NovelMetadata[] = [];
      for (const id of def.novelIds) {
        const match = catalogById.get(id);
        if (match && match.available !== false) {
          out.push(match);
        }
      }
      return out;
    },
    [currentlyReadingNovels, wantToReadNovels, shelves, catalogById],
  );

  const activeSubShelfNovelIdSet = React.useMemo(() => {
    const ids = new Set<string>();
    for (const sub of activeSubShelves) {
      for (const n of getNovelsForShelf(sub.id)) {
        ids.add(n.id);
      }
    }
    return ids;
  }, [activeSubShelves, getNovelsForShelf]);

  const displayedCurrentlyReadingNovels = React.useMemo(
    () =>
      effectiveTopShelfId === 'currently-reading' && activeSubShelfNovelIdSet.size > 0
        ? currentlyReadingNovels.filter((n) => !activeSubShelfNovelIdSet.has(n.id))
        : currentlyReadingNovels,
    [effectiveTopShelfId, currentlyReadingNovels, activeSubShelfNovelIdSet],
  );

  const displayedWantToReadNovels = React.useMemo(
    () =>
      effectiveTopShelfId === 'want-to-read' && activeSubShelfNovelIdSet.size > 0
        ? wantToReadNovels.filter((n) => !activeSubShelfNovelIdSet.has(n.id))
        : wantToReadNovels,
    [effectiveTopShelfId, wantToReadNovels, activeSubShelfNovelIdSet],
  );

  const bookCountByShelfId = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of shelves) {
      if (s.parentId === null) {
        const unique = new Set<string>();
        for (const n of getNovelsForShelf(s.id)) unique.add(n.id);
        for (const sub of getSubShelves(shelves, s.id, false)) {
          for (const n of getNovelsForShelf(sub.id)) unique.add(n.id);
        }
        counts[s.id] = unique.size;
      } else {
        counts[s.id] = getNovelsForShelf(s.id).length;
      }
    }
    return counts;
  }, [shelves, getNovelsForShelf]);

  const activeGenericNovels = React.useMemo(() => {
    if (effectiveDisplayShelfId === 'currently-reading' || effectiveDisplayShelfId === 'want-to-read') {
      return [];
    }
    const base = getNovelsForShelf(effectiveDisplayShelfId);
    return activeSubShelfNovelIdSet.size > 0
      ? base.filter((n) => !activeSubShelfNovelIdSet.has(n.id))
      : base;
  }, [effectiveDisplayShelfId, getNovelsForShelf, activeSubShelfNovelIdSet]);

  const handleClearWantToRead = React.useCallback(() => {
    setConfirmClearWantToRead(false);
    if (onClearWantToRead) {
      onClearWantToRead();
    } else if (onRemoveWantToRead) {
      for (const n of wantToReadNovels) {
        onRemoveWantToRead(n.id);
      }
    }
  }, [onClearWantToRead, onRemoveWantToRead, wantToReadNovels]);

  const handleTabClick = (tab: ReadingShelfTab) => {
    if (effectiveTopShelfId === tab) {
      toggleCurrentlyReadingCollapsed();
    } else {
      onSelectShelfTab(tab);
      if (isCurrentlyReadingCollapsed) {
        toggleCurrentlyReadingCollapsed();
      }
    }
  };

  const renderShelfIcon = (shelf: ShelfDefinition, isSelected: boolean) => {
    switch (shelf.id) {
      case 'currently-reading':
        return (
          <BookOpenCheck
            className={cn(
              "w-4 h-4 shrink-0",
              isSelected ? "text-[#7c4308] dark:text-amber-400" : "opacity-75",
            )}
          />
        );
      case 'want-to-read':
        return (
          <BookmarkCheck
            className={cn(
              "w-4 h-4 shrink-0",
              isSelected ? "text-emerald-800 dark:text-emerald-400" : "opacity-75",
            )}
          />
        );
      case 'done-reading':
        return (
          <CheckCircle2
            className={cn(
              "w-4 h-4 shrink-0",
              isSelected ? "text-sky-800 dark:text-sky-400" : "opacity-75",
            )}
          />
        );
      case 'did-not-finish':
        return (
          <Ban
            className={cn(
              "w-4 h-4 shrink-0",
              isSelected ? "text-rose-800 dark:text-rose-400" : "opacity-75",
            )}
          />
        );
      default:
        return (
          <Folder
            className={cn(
              "w-4 h-4 shrink-0",
              isSelected ? "text-[#7c4308] dark:text-amber-400" : "opacity-75",
            )}
          />
        );
    }
  };

  const getShelfDisplayName = (shelf: ShelfDefinition) => {
    if (shelf.id === 'currently-reading') return t('currentlyReading');
    return shelf.name;
  };

  const handleTabDrop = (e: React.DragEvent, targetShelf: ShelfDefinition) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverShelfId(null);

    const draggedTabId =
      e.dataTransfer.getData(DND_SHELF_TAB_MIME) || draggingShelfTabId;
    if (draggedTabId && onReorderShelves) {
      const draggedShelf = shelves.find((s) => s.id === draggedTabId);
      if (draggedShelf && draggedShelf.parentId === targetShelf.parentId && draggedTabId !== targetShelf.id) {
        const siblings =
          targetShelf.parentId === null
            ? getTopLevelShelves(shelves, true)
            : getSubShelves(shelves, targetShelf.parentId, true);
        const ids = siblings.map((s) => s.id).filter((id) => id !== draggedTabId);
        const targetIndex = ids.indexOf(targetShelf.id);
        if (targetIndex >= 0) {
          ids.splice(targetIndex, 0, draggedTabId);
          onReorderShelves(targetShelf.parentId, ids);
        }
      }
      setDraggingShelfTabId(null);
      return;
    }

    const bookPayload = readBookDragPayload(e);
    if (bookPayload && onDropBookOnShelf) {
      onDropBookOnShelf(bookPayload.novelId, targetShelf.id, bookPayload.sourceShelfId);
      endBookHtmlDrag();
    }
  };

  const renderCoversShelfGrid = (
    shelfId: string,
    shelfNovels: NovelMetadata[],
    shelfName: string,
    compact: boolean,
  ) => {
    const isCurrentlyReadingGrid = shelfId === 'currently-reading';
    return (
    <div
      ref={isCurrentlyReadingGrid ? crGridRef : undefined}
      onClickCapture={
        isCurrentlyReadingGrid
          ? (e) => {
              if (Date.now() < crSuppressClickUntilRef.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }
          : undefined
      }
      className={
        compact
          ? "grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-1.5 sm:gap-2"
          : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3"
      }
    >
      {shelfNovels.map((shelfNovel) => {
        const activeEdition = novelActiveEdition[shelfNovel.id];
        const defaultVersion: BookVersion =
          shelfNovel.allowedVersions && !shelfNovel.allowedVersions.includes('unabridged')
            ? 'abridged'
            : 'unabridged';
        const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
        const percent = activeEdition?.percent ?? novelCompletions[shelfNovel.id] ?? 0;
        const displayTitle = tr(shelfNovel.title);
        const showCoverImage = Boolean(shelfNovel.coverImage && !coverErrorIds[shelfNovel.id]);
        const isDraggingThis = isCurrentlyReadingGrid && draggingCrId === shelfNovel.id;
        const handleRemove =
          shelfId === 'currently-reading'
            ? onRemoveCurrentlyReading
            : shelfId === 'want-to-read'
              ? onRemoveWantToRead
              : onRemoveBookFromShelf
                ? (id: string) => onRemoveBookFromShelf(shelfId, id)
                : undefined;

        const coverCard = (
          <div
            draggable={!isCurrentlyReadingGrid}
            onDragStart={
              !isCurrentlyReadingGrid
                ? (e) => startBookHtmlDrag(e, shelfNovel.id, shelfId)
                : undefined
            }
            onDragEnd={!isCurrentlyReadingGrid ? endBookHtmlDrag : undefined}
            onClick={() => onSelect(shelfNovel.id)}
            onMouseEnter={() => schedulePrefetch(shelfNovel.id, editionVersion)}
            onMouseLeave={cancelScheduledPrefetch}
            onPointerDown={(e) => {
              triggerImmediatePrefetch(shelfNovel.id, editionVersion);
              if (isCurrentlyReadingGrid) {
                startCrPointerDrag(e, shelfNovel.id, false);
              }
            }}
            onContextMenu={(e) => handleCardContextMenu(e, shelfNovel)}
            title={
              isCurrentlyReadingGrid
                ? `${displayTitle} by ${shelfNovel.author} — drag to reorder, move to another shelf, or drop off shelf to remove`
                : `${displayTitle} by ${shelfNovel.author} — drag to move or drop off shelf to remove`
            }
            className={cn(
              "group relative aspect-[2/3] overflow-hidden shadow-sm transition-all duration-150 select-none",
              compact ? "rounded-md" : "rounded-lg",
              isDraggingThis
                ? cn(
                    "border-2 border-dashed cursor-grabbing",
                    isDarkMode
                      ? "bg-amber-500/[0.10] border-amber-400/80 shadow-[inset_0_0_18px_rgba(245,158,11,0.16)]"
                      : "bg-[#e3cfa9]/85 border-[#8c5319]/80 shadow-[inset_0_0_16px_rgba(124,70,18,0.14)]"
                  )
                : cn(
                    "cursor-grab active:cursor-grabbing hover:shadow-lg hover:-translate-y-0.5",
                    isDarkMode ? "ring-1 ring-white/10" : "ring-1 ring-black/15"
                  )
            )}
            style={isDraggingThis ? undefined : { backgroundColor: shelfNovel.accentColor }}
          >
            <div className={cn("w-full h-full flex flex-col items-center justify-center p-2 text-center", isDraggingThis && "opacity-20")}>
              <span className={cn("uppercase tracking-wider text-white/75 line-clamp-1 font-sans", compact ? "text-[6.5px]" : "text-[8px]")}>
                {shelfNovel.author}
              </span>
              <span className={cn("mt-0.5 font-serif font-bold text-white leading-snug line-clamp-3", compact ? "text-[9.5px]" : "text-xs")}>
                {displayTitle}
              </span>
            </div>
            {showCoverImage && (
              <LandingCoverImage
                src={shelfNovel.coverImage}
                alt={displayTitle}
                priority
                coverRefreshVersion={coverRefreshVersion}
                className={cn(
                  "absolute inset-0 w-full h-full object-cover pointer-events-none select-none transition-opacity",
                  isDraggingThis && "opacity-15"
                )}
                onError={() =>
                  setCoverErrorIds((prev) =>
                    prev[shelfNovel.id] ? prev : { ...prev, [shelfNovel.id]: true }
                  )
                }
              />
            )}
            {!isDraggingThis && (
              <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
            )}
            {!isDraggingThis && (
              <span
                aria-hidden={!isCurrentlyReadingGrid}
                onPointerDown={
                  isCurrentlyReadingGrid
                    ? (e) => startCrPointerDrag(e, shelfNovel.id, true)
                    : undefined
                }
                className={cn(
                  "absolute top-1 left-1 rounded bg-black/55 text-white/90 opacity-0 group-hover:opacity-100 transition-opacity",
                  compact ? "p-0.5" : "p-1",
                  isCurrentlyReadingGrid
                    ? "cursor-grab active:cursor-grabbing touch-none"
                    : "pointer-events-none"
                )}
              >
                <GripVertical className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
              </span>
            )}
            {handleRemove && !isDraggingThis && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove(shelfNovel.id);
                }}
                aria-label={`Remove ${shelfNovel.title} from ${shelfName}`}
                title={`Remove from ${shelfName}`}
                className={cn(
                  "absolute top-1 right-1 rounded bg-black/65 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-600 transition-all cursor-pointer",
                  compact ? "p-0.5" : "p-1"
                )}
              >
                <X className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
              </button>
            )}
            {!isDraggingThis && (
              <button
                type="button"
                draggable={false}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(shelfNovel.id);
                }}
                aria-label={`Open ${shelfNovel.title}`}
                title={`Open ${displayTitle}`}
                className={cn(
                  "absolute inset-x-0 z-10 flex items-center justify-center gap-1 font-sans font-semibold text-white bg-black/75 hover:bg-amber-600/95 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer",
                  percent > 0 ? "bottom-1" : "bottom-0",
                  compact ? "py-1 text-[9.5px]" : "py-1.5 text-[11px]"
                )}
              >
                <BookOpen className={compact ? "w-2.5 h-2.5 shrink-0" : "w-3 h-3 shrink-0"} />
                <span>Open</span>
              </button>
            )}
            {percent > 0 && !isDraggingThis && (
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-1 bg-black/45 pointer-events-none"
              >
                <div
                  className="h-full bg-amber-400"
                  style={{ width: `${Math.min(100, Math.max(4, percent))}%` }}
                />
              </div>
            )}
          </div>
        );

        if (isCurrentlyReadingGrid) {
          return (
            <motion.div
              key={shelfNovel.id}
              layout="position"
              transition={{ type: 'spring', stiffness: 460, damping: 35, mass: 0.7 }}
              data-cr-card-id={shelfNovel.id}
            >
              {coverCard}
            </motion.div>
          );
        }

        return <React.Fragment key={shelfNovel.id}>{coverCard}</React.Fragment>;
      })}
    </div>
    );
  };

  const renderListShelfGrid = (
    shelfId: string,
    shelfNovels: NovelMetadata[],
    shelfName: string,
  ) => {
    const isCurrentlyReadingGrid = shelfId === 'currently-reading';
    return (
      <div
        ref={isCurrentlyReadingGrid ? crGridRef : undefined}
        onClickCapture={
          isCurrentlyReadingGrid
            ? (e) => {
                if (Date.now() < crSuppressClickUntilRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }
            : undefined
        }
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2"
      >
        {shelfNovels.map((shelfNovel) => {
          const activeEdition = novelActiveEdition[shelfNovel.id];
          const defaultVersion: BookVersion =
            shelfNovel.allowedVersions && !shelfNovel.allowedVersions.includes('unabridged')
              ? 'abridged'
              : 'unabridged';
          const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
          const percent = activeEdition?.percent ?? novelCompletions[shelfNovel.id] ?? 0;
          const displayTitle = tr(shelfNovel.title);
          const showCoverImage = Boolean(shelfNovel.coverImage && !coverErrorIds[shelfNovel.id]);
          const isDraggingThis = isCurrentlyReadingGrid && draggingCrId === shelfNovel.id;
          const handleRemove =
            shelfId === 'currently-reading'
              ? onRemoveCurrentlyReading
              : shelfId === 'want-to-read'
                ? onRemoveWantToRead
                : onRemoveBookFromShelf
                  ? (id: string) => onRemoveBookFromShelf(shelfId, id)
                  : undefined;

          const rowCard = (
            <div
              draggable={!isCurrentlyReadingGrid}
              onDragStart={
                !isCurrentlyReadingGrid
                  ? (e) => startBookHtmlDrag(e, shelfNovel.id, shelfId)
                  : undefined
              }
              onDragEnd={!isCurrentlyReadingGrid ? endBookHtmlDrag : undefined}
              onClick={() => onSelect(shelfNovel.id)}
              onMouseEnter={() => schedulePrefetch(shelfNovel.id, editionVersion)}
              onMouseLeave={cancelScheduledPrefetch}
              onPointerDown={(e) => {
                triggerImmediatePrefetch(shelfNovel.id, editionVersion);
                if (isCurrentlyReadingGrid) {
                  startCrPointerDrag(e, shelfNovel.id, false);
                }
              }}
              onContextMenu={(e) => handleCardContextMenu(e, shelfNovel)}
              className={cn(
                "group relative rounded-lg px-2 py-1.5 flex items-center gap-2 border transition-[box-shadow,border-color,background-color] duration-150 select-none",
                isDraggingThis
                  ? cn(
                      "border-2 border-dashed cursor-grabbing",
                      isDarkMode
                        ? "bg-amber-500/[0.08] border-amber-400/75"
                        : "bg-[#e3cfa9]/80 border-[#8c5319]/75"
                    )
                  : cn(
                      "cursor-pointer",
                      isDarkMode
                        ? "bg-[#17191e] border-[#2a2e38] text-slate-100 hover:border-amber-500/40"
                        : "light-vellum-card-interactive text-[#1b1109]"
                    )
              )}
            >
              <span
                title={
                  isCurrentlyReadingGrid
                    ? "Drag to reorder, move to another shelf, or drop off shelf to remove"
                    : "Drag to move to another shelf or drop off shelf to remove"
                }
                onPointerDown={
                  isCurrentlyReadingGrid
                    ? (e) => startCrPointerDrag(e, shelfNovel.id, true)
                    : undefined
                }
                className={cn(
                  "-ml-0.5 px-0.5 py-1 flex items-center justify-center rounded transition-colors cursor-grab active:cursor-grabbing shrink-0 touch-none",
                  isDarkMode
                    ? "text-[#6f6559] hover:text-[#cfc4b4]"
                    : "text-[#5a4229] hover:text-[#241509]"
                )}
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>

              <div
                className={cn(
                  "relative w-8 aspect-[2/3] rounded overflow-hidden shrink-0 shadow-xs ring-1 ring-black/15",
                  isDraggingThis && "opacity-25"
                )}
                style={{ backgroundColor: shelfNovel.accentColor }}
              >
                {showCoverImage && (
                  <LandingCoverImage
                    src={shelfNovel.coverImage}
                    alt={displayTitle}
                    priority
                    coverRefreshVersion={coverRefreshVersion}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                    onError={() =>
                      setCoverErrorIds((prev) =>
                        prev[shelfNovel.id] ? prev : { ...prev, [shelfNovel.id]: true }
                      )
                    }
                  />
                )}
              </div>

              <div className={cn("flex-1 min-w-0", isDraggingThis && "opacity-25")}>
                <div className="font-serif font-bold text-xs leading-tight truncate">
                  {displayTitle}
                </div>
                <div
                  className={cn(
                    "text-[10.5px] font-sans truncate mt-0.5",
                    isDarkMode ? "text-slate-400" : "text-[#4e3621]"
                  )}
                >
                  {shelfNovel.author}
                  {percent > 0 ? ` · ${percent}%` : ''}
                </div>
              </div>

              {handleRemove && !isDraggingThis && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemove(shelfNovel.id);
                  }}
                  aria-label={`Remove ${shelfNovel.title} from ${shelfName}`}
                  title={`Remove from ${shelfName}`}
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer shrink-0",
                    isDarkMode
                      ? "text-slate-400 hover:text-white hover:bg-white/10"
                      : "text-[#5c4126] hover:text-[#1b1109] hover:bg-[#5c3d1e]/10"
                  )}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );

          if (isCurrentlyReadingGrid) {
            return (
              <motion.div
                key={shelfNovel.id}
                layout="position"
                transition={{ type: 'spring', stiffness: 460, damping: 35, mass: 0.7 }}
                data-cr-card-id={shelfNovel.id}
              >
                {rowCard}
              </motion.div>
            );
          }

          return <React.Fragment key={shelfNovel.id}>{rowCard}</React.Fragment>;
        })}
      </div>
    );
  };

  const renderGenericShelfCardsGrid = (
    shelfId: string,
    shelfNovels: NovelMetadata[],
    shelfName: string,
  ) =>
    viewMode === 'small-covers' ? (
      renderCoversShelfGrid(shelfId, shelfNovels, shelfName, true)
    ) : viewMode === 'covers' ? (
      renderCoversShelfGrid(shelfId, shelfNovels, shelfName, false)
    ) : viewMode === 'list' ? (
      renderListShelfGrid(shelfId, shelfNovels, shelfName)
    ) : (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
      {shelfNovels.map((shelfNovel) => {
        const activeEdition = novelActiveEdition[shelfNovel.id];
        const defaultVersion: BookVersion =
          shelfNovel.allowedVersions && !shelfNovel.allowedVersions.includes('unabridged')
            ? 'abridged'
            : 'unabridged';
        const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
        const totalPages =
          activeEdition?.total && activeEdition.total > 0
            ? activeEdition.total
            : novelPageProgress[shelfNovel.id]?.total ||
              getNovelBookPageCount(shelfNovel.id, editionVersion);
        const readPages = activeEdition?.read ?? novelPageProgress[shelfNovel.id]?.read ?? 0;
        const percent = activeEdition?.percent ?? novelCompletions[shelfNovel.id] ?? 0;
        const isShelfBookCompleted = percent >= 100 || completedIdSet.has(shelfNovel.id);
        const displayTitle = tr(shelfNovel.title);
        const showCoverImage = Boolean(shelfNovel.coverImage && !coverErrorIds[shelfNovel.id]);

        return (
          <div
            key={shelfNovel.id}
            draggable
            onDragStart={(e) => startBookHtmlDrag(e, shelfNovel.id, shelfId)}
            onDragEnd={endBookHtmlDrag}
            onClick={() => onSelect(shelfNovel.id)}
            onMouseEnter={() => schedulePrefetch(shelfNovel.id, editionVersion)}
            onMouseLeave={cancelScheduledPrefetch}
            onPointerDown={() => triggerImmediatePrefetch(shelfNovel.id, editionVersion)}
            onContextMenu={(e) => handleCardContextMenu(e, shelfNovel)}
            className={cn(
              "group relative h-full rounded-xl p-2.5 flex items-center gap-2.5 sm:gap-3 border cursor-pointer transition-[box-shadow,border-color,background-color] duration-150",
              isDarkMode
                ? "bg-[#17191e] border-[#2a2e38] text-slate-100 shadow-xs hover:shadow-md hover:border-amber-500/40"
                : "light-vellum-card-interactive text-[#1b1109]"
            )}
          >
            {/* Drag Handle Affordance */}
            <span
              title="Drag to move to another shelf or drop off shelf to remove"
              aria-label={`Drag ${shelfNovel.title} to move or remove from ${shelfName}`}
              className={cn(
                "-ml-1 px-0.5 py-2 self-stretch flex items-center justify-center rounded-md transition-colors cursor-grab active:cursor-grabbing shrink-0",
                isDarkMode
                  ? "text-[#6f6559] hover:text-[#cfc4b4] hover:bg-white/5"
                  : "text-[#5a4229] hover:text-[#241509] hover:bg-black/5"
              )}
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>

            {onRemoveBookFromShelf && (
              <div className="absolute top-2 right-2 flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveBookFromShelf(shelfId, shelfNovel.id);
                  }}
                  aria-label={`Remove ${shelfNovel.title} from ${shelfName}`}
                  title={`Remove from ${shelfName}`}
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

            <button
              type="button"
              draggable={false}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(shelfNovel.id);
              }}
              className="relative w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-sm ring-1 ring-black/10 dark:ring-white/10 cursor-pointer text-left"
              style={{ backgroundColor: shelfNovel.accentColor }}
              aria-label={`Open ${shelfNovel.title}`}
              title={buildCoverPremiseTooltip(
                shelfNovel,
                importQueueNotesByNovelId[shelfNovel.id],
                shelfNovel.available !== false,
              )}
            >
              <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
                <span className="text-[6px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                  {shelfNovel.author}
                </span>
                <span className="mt-0.5 text-[8.5px] font-serif font-bold text-white leading-tight line-clamp-3">
                  {displayTitle}
                </span>
              </div>
              {showCoverImage && (
                <LandingCoverImage
                  src={shelfNovel.coverImage}
                  alt={displayTitle}
                  priority
                  coverRefreshVersion={coverRefreshVersion}
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 pointer-events-none select-none"
                  onError={() =>
                    setCoverErrorIds((prev) =>
                      prev[shelfNovel.id] ? prev : { ...prev, [shelfNovel.id]: true }
                    )
                  }
                />
              )}
              <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
            </button>

            <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
              <div className="pr-7 min-w-0">
                <h3 className="font-serif font-bold text-sm leading-tight truncate">
                  {displayTitle}
                </h3>
                <p
                  className={cn(
                    "text-[11px] font-sans truncate mt-0.5",
                    isDarkMode ? "text-slate-400" : "text-[#4e3621]"
                  )}
                >
                  {shelfNovel.author}
                  {shelfNovel.year ? ` · ${shelfNovel.year}` : ''}
                  {totalPages > 0
                    ? ` · ${totalPages.toLocaleString()} ${totalPages === 1 ? t('page') : t('pages')}`
                    : ''}
                </p>
              </div>

              <div className="flex items-center flex-wrap gap-1.5 font-sans">
                <Button
                  type="button"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onBeginReading) {
                      onBeginReading(shelfNovel.id, editionVersion, 'stacked');
                    } else {
                      onSelect(shelfNovel.id);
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
                  <span>
                    {isShelfBookCompleted ? t('readAgain') : readPages > 0 ? t('continueReading') : t('read')}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(shelfNovel.id);
                  }}
                  className={cn(
                    "h-6.5 px-2 text-[11px] font-medium rounded-md cursor-pointer",
                    isDarkMode
                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#2a2f39]"
                      : "light-vellum-btn"
                  )}
                >
                  {t('details')}
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const showRemoveDropZone = Boolean(
    (activeBookDrag && activeBookDrag.sourceShelfId) || draggingCrId,
  );
  const removeZoneSourceShelfId = activeBookDrag?.sourceShelfId ?? (draggingCrId ? 'currently-reading' : null);
  const removeZoneShelfName =
    shelves.find((s) => s.id === removeZoneSourceShelfId)?.name ?? 'this shelf';

  return (
    <section
      aria-label={activeShelfDef ? getShelfDisplayName(activeShelfDef) : t('currentlyReading')}
      className={cn(isCurrentlyReadingCollapsed ? "mb-7 md:mb-8" : "mb-9 md:mb-11")}
    >
      <div className={cn(
        "flex items-center justify-between gap-2 flex-wrap",
        isCurrentlyReadingCollapsed ? "mb-0" : "mb-3",
        !isDarkMode && "light-on-paper"
      )}>
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={toggleCurrentlyReadingCollapsed}
            aria-expanded={!isCurrentlyReadingCollapsed}
            aria-controls="currently-reading-shelf-content"
            title={isCurrentlyReadingCollapsed ? t('expand') : t('collapse')}
            className={cn(
              "inline-flex items-center justify-center p-1 -ml-1 rounded-md transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
              isDarkMode
                ? "text-slate-400 hover:text-amber-400 hover:bg-white/[0.05]"
                : "text-[#382413] hover:text-[#7a4107] hover:bg-[#f4e8d2]/60"
            )}
          >
            <ChevronRight
              className={cn(
                "w-4 h-4 shrink-0 transition-transform duration-200",
                !isCurrentlyReadingCollapsed && "rotate-90"
              )}
            />
          </button>

          {visibleTopShelves.length === 0 ? (
            <span className={cn("text-xs font-sans", isDarkMode ? "text-slate-400" : "text-[#4e3621]")}>
              All shelves hidden
            </span>
          ) : (
            <div role="tablist" aria-label="Reading shelves" className="inline-flex items-center gap-1 sm:gap-1.5 flex-wrap">
              {visibleTopShelves.map((shelf) => {
                const isSelected = effectiveTopShelfId === shelf.id;
                const count = bookCountByShelfId[shelf.id] ?? 0;
                const isDragOver = dragOverShelfId === shelf.id;
                return (
                  <button
                    key={shelf.id}
                    type="button"
                    role="tab"
                    id={`shelf-tab-${shelf.id}`}
                    data-shelf-drop-id={shelf.id}
                    aria-selected={isSelected}
                    aria-controls="currently-reading-shelf-content"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData(DND_SHELF_TAB_MIME, shelf.id);
                      setDraggingShelfTabId(shelf.id);
                    }}
                    onDragEnd={() => {
                      setDraggingShelfTabId(null);
                      setDragOverShelfId(null);
                    }}
                    onDragOver={(e) => {
                      if (
                        draggingShelfTabId ||
                        isBookDragEvent(e) ||
                        Array.from(e.dataTransfer.types).includes(DND_SHELF_TAB_MIME)
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = draggingShelfTabId ? 'move' : 'copy';
                        if (dragOverShelfId !== shelf.id) {
                          setDragOverShelfId(shelf.id);
                        }
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverShelfId === shelf.id) {
                        setDragOverShelfId(null);
                      }
                    }}
                    onDrop={(e) => handleTabDrop(e, shelf)}
                    onClick={() => handleTabClick(shelf.id)}
                    title={`${getShelfDisplayName(shelf)} — drag tab to reorder or drop books here`}
                    className={cn(
                      "group inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-left transition-all cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 border",
                      isDragOver && "ring-2 ring-amber-500 scale-[1.03]",
                      isSelected
                        ? shelf.id === 'want-to-read'
                          ? isDarkMode
                            ? "bg-emerald-500/12 border-emerald-500/35 text-[#ece6dd]"
                            : "bg-emerald-100/80 border-emerald-700/40 text-[#140b04] shadow-xs"
                          : shelf.id === 'done-reading'
                            ? isDarkMode
                              ? "bg-sky-500/12 border-sky-500/35 text-[#ece6dd]"
                              : "bg-sky-100/80 border-sky-700/40 text-[#140b04] shadow-xs"
                            : shelf.id === 'did-not-finish'
                              ? isDarkMode
                                ? "bg-rose-500/12 border-rose-500/35 text-[#ece6dd]"
                                : "bg-rose-100/80 border-rose-700/40 text-[#140b04] shadow-xs"
                              : isDarkMode
                                ? "bg-amber-500/12 border-amber-500/35 text-[#ece6dd]"
                                : "bg-[#f4e8d2]/85 border-[#9c641d]/45 text-[#140b04] shadow-xs"
                        : isDarkMode
                          ? "border-transparent text-slate-400 hover:text-[#ece6dd] hover:bg-white/[0.05]"
                          : "border-transparent text-[#5a3d22] hover:text-[#140b04] hover:bg-[#f4e8d2]/55"
                    )}
                  >
                    {renderShelfIcon(shelf, isSelected)}
                    <span className="text-sm sm:text-base font-serif font-bold leading-none whitespace-nowrap">
                      {getShelfDisplayName(shelf)}
                    </span>
                    {count > 0 ? (
                      <span
                        className={cn(
                          "text-xs font-sans tabular-nums",
                          isSelected
                            ? isDarkMode
                              ? "text-amber-300/90"
                              : "text-[#7a4107] font-semibold"
                            : isDarkMode
                              ? "text-slate-500"
                              : "text-[#5a3d22]"
                        )}
                      >
                        · {count}
                      </span>
                    ) : shelf.id === 'want-to-read' && wantToReadRecommendations.length > 0 ? (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 text-[11px] font-sans",
                          isSelected
                            ? isDarkMode
                              ? "text-emerald-300/90"
                              : "text-emerald-800 font-semibold"
                            : isDarkMode
                              ? "text-amber-300/80"
                              : "text-[#7a4107] font-medium"
                        )}
                      >
                        · <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{wantToReadRecommendations.length}</span>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {onCreateShelf && (
            <button
              type="button"
              onClick={() => setIsManageShelvesOpen(true)}
              aria-label="Manage shelves"
              title="Create, reorder, hide, or delete shelves & sub-shelves"
              className={cn(
                "inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-sans font-medium border transition-colors cursor-pointer shrink-0",
                isDarkMode
                  ? "border-[#2a2e38] bg-[#16181d] text-slate-300 hover:text-amber-200 hover:border-amber-500/40"
                  : "light-vellum-btn text-[#4e3621]"
              )}
            >
              <SlidersHorizontal className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Shelves</span>
            </button>
          )}
        </div>
        {!isCurrentlyReadingCollapsed && (
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {effectiveDisplayShelfId === 'currently-reading' && canReorderCurrentlyReading && !confirmClearCurrentlyReading && (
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
            {effectiveDisplayShelfId === 'currently-reading' &&
              currentlyReadingNovels.length > 0 &&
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
            {effectiveDisplayShelfId === 'want-to-read' &&
              wantToReadNovels.length > 0 &&
              (onClearWantToRead || onRemoveWantToRead) && (
                confirmClearWantToRead ? (
                  <div className="inline-flex items-center gap-1.5 font-sans text-xs">
                    <span className={cn(
                      "font-semibold",
                      isDarkMode ? "text-red-400" : "text-red-800"
                    )}>
                      {t('confirmClear')} ({wantToReadNovels.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleClearWantToRead}
                      className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t('clearShelf')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearWantToRead(false)}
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
                      if (wantToReadNovels.length > 1) {
                        setConfirmClearWantToRead(true);
                      } else {
                        handleClearWantToRead();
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
            {effectiveDisplayShelfId !== 'currently-reading' &&
              effectiveDisplayShelfId !== 'want-to-read' &&
              activeGenericNovels.length > 0 &&
              onClearShelf && (
                confirmClearGenericShelf ? (
                  <div className="inline-flex items-center gap-1.5 font-sans text-xs">
                    <span className={cn("font-semibold", isDarkMode ? "text-red-400" : "text-red-800")}>
                      {t('confirmClear')} ({activeGenericNovels.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearGenericShelf(false);
                        onClearShelf(effectiveDisplayShelfId);
                      }}
                      className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t('clearShelf')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearGenericShelf(false)}
                      className={cn(
                        "px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap",
                        isDarkMode ? "text-slate-300 hover:bg-white/10" : "light-vellum-btn border"
                      )}
                    >
                      {t('cancel')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeGenericNovels.length > 1) {
                        setConfirmClearGenericShelf(true);
                      } else {
                        onClearShelf(effectiveDisplayShelfId);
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

      {!isCurrentlyReadingCollapsed && visibleTopShelves.length > 0 && (
        <div
          id="currently-reading-shelf-content"
          role="tabpanel"
          aria-labelledby={`shelf-tab-${effectiveTopShelfId}`}
          onDragOver={(e) => {
            if (isBookDragEvent(e)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(e) => {
            const payload = readBookDragPayload(e);
            if (payload && onDropBookOnShelf) {
              e.preventDefault();
              if (payload.sourceShelfId !== effectiveDisplayShelfId) {
                onDropBookOnShelf(payload.novelId, effectiveDisplayShelfId, payload.sourceShelfId);
              }
              endBookHtmlDrag();
            }
          }}
        >
          {effectiveDisplayShelfId === 'want-to-read' ? (
            displayedWantToReadNovels.length === 0 ? (
              wantToReadNovels.length === 0 && wantToReadRecommendations.length > 0 ? (
                <div
                  data-testid="want-to-read-recommendations"
                  className={cn(
                    "rounded-xl border px-4 py-3 font-sans text-xs",
                    isDarkMode
                      ? "bg-[#16181d] border-[#292d36] text-slate-300"
                      : "light-vellum-card text-[#2b1a0c]"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                    <span className={cn("font-semibold", isDarkMode ? "text-slate-100" : "text-[#140b04]")}>
                      Suggested for Want to Read
                    </span>
                    <span className={cn("text-[11px]", isDarkMode ? "text-slate-400" : "text-[#5a3d22]")}>
                      · Based on covers you&apos;ve flipped, title pages you&apos;ve viewed, and books you&apos;ve opened
                    </span>
                  </div>

                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-1">
                    {wantToReadRecommendations.map((rec) => {
                      const recNovel = rec.novel;
                      const defaultVersion: BookVersion =
                        recNovel.allowedVersions && !recNovel.allowedVersions.includes('unabridged')
                          ? 'abridged'
                          : 'unabridged';
                      const displayRecTitle = tr(recNovel.title);

                      return (
                        <li
                          key={recNovel.id}
                          onMouseEnter={() => schedulePrefetch(recNovel.id, defaultVersion)}
                          onMouseLeave={cancelScheduledPrefetch}
                          onContextMenu={(e) => handleCardContextMenu(e, recNovel)}
                          className={cn(
                            "group flex items-center justify-between gap-2 py-1 px-2 -mx-2 rounded-lg transition-colors",
                            isDarkMode
                              ? "hover:bg-white/[0.04]"
                              : "hover:bg-[#5c3d1e]/[0.07]"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => onSelect(recNovel.id)}
                            onPointerDown={() => triggerImmediatePrefetch(recNovel.id, defaultVersion)}
                            title={buildCoverPremiseTooltip(
                              recNovel,
                              importQueueNotesByNovelId[recNovel.id],
                              recNovel.available !== false,
                            )}
                            className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm"
                          >
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span
                                className={cn(
                                  "font-serif font-semibold text-[13px] truncate underline-offset-2 group-hover:underline",
                                  isDarkMode ? "text-[#ece6dd]" : "text-[#140b04]"
                                )}
                              >
                                {displayRecTitle}
                              </span>
                              <span
                                className={cn(
                                  "text-[11px] truncate shrink-0 max-w-[42%]",
                                  isDarkMode ? "text-slate-400" : "text-[#4e3621]"
                                )}
                              >
                                by {recNovel.author}
                              </span>
                            </div>
                            <p
                              className={cn(
                                "text-[10.5px] truncate leading-snug",
                                isDarkMode ? "text-amber-300/80" : "text-[#7a4107]"
                              )}
                            >
                              {rec.sourceLabel} · {rec.reason}
                            </p>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            {onAddWantToRead && (
                              <button
                                type="button"
                                onClick={() => onAddWantToRead(recNovel.id)}
                                aria-label={`Add ${recNovel.title} to Want to Read`}
                                title="Add to Want to Read"
                                className={cn(
                                  "inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium border transition-colors cursor-pointer",
                                  isDarkMode
                                    ? "bg-emerald-600/15 border-emerald-500/35 text-emerald-200 hover:bg-emerald-600/25"
                                    : "bg-emerald-800/10 border-emerald-800/30 text-emerald-900 hover:bg-emerald-800/20"
                                )}
                              >
                                <BookmarkPlus className="w-3 h-3 shrink-0" />
                                <span>Add</span>
                              </button>
                            )}
                            {onDismissWantToReadRecommendation && (
                              <button
                                type="button"
                                onClick={() => onDismissWantToReadRecommendation(recNovel.id)}
                                aria-label={`Dismiss recommendation for ${recNovel.title}`}
                                title="Dismiss suggestion"
                                className={cn(
                                  "p-1 rounded-md transition-colors cursor-pointer",
                                  isDarkMode
                                    ? "text-slate-500 hover:text-slate-200 hover:bg-white/10"
                                    : "text-[#6e4f2d] hover:text-[#1b1109] hover:bg-[#5c3d1e]/10"
                                )}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : activeSubShelves.length > 0 && wantToReadNovels.length > 0 ? null : (
                <div className={cn(
                  "rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-sans text-xs",
                  isDarkMode
                    ? "bg-[#16181d] border-[#292d36] text-slate-400"
                    : "light-vellum-card text-[#2b1a0c]"
                )}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BookmarkPlus className="w-4 h-4 text-emerald-800 dark:text-emerald-400/80 shrink-0" />
                    <span>
                      {isOffline
                        ? hiddenOfflineWantToReadCount > 0
                          ? t('offlineHiddenShelfNote', { count: hiddenOfflineWantToReadCount })
                          : t('noBooksOfflineTitle')
                        : 'No books marked Want to Read yet. Bookmark any book — or flip covers, view title pages, or start reading to get personalized recommendations here.'}
                    </span>
                  </div>
                </div>
              )
            ) : viewMode === 'small-covers' ? (
              renderCoversShelfGrid('want-to-read', displayedWantToReadNovels, 'Want to Read', true)
            ) : viewMode === 'covers' ? (
              renderCoversShelfGrid('want-to-read', displayedWantToReadNovels, 'Want to Read', false)
            ) : viewMode === 'list' ? (
              renderListShelfGrid('want-to-read', displayedWantToReadNovels, 'Want to Read')
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {displayedWantToReadNovels.map((wtrNovel) => {
                  const activeEdition = novelActiveEdition[wtrNovel.id];
                  const defaultVersion: BookVersion =
                    wtrNovel.allowedVersions && !wtrNovel.allowedVersions.includes('unabridged')
                      ? 'abridged'
                      : 'unabridged';
                  const editionVersion: BookVersion = activeEdition?.version || defaultVersion;
                  const totalPages = activeEdition?.total && activeEdition.total > 0
                    ? activeEdition.total
                    : (novelPageProgress[wtrNovel.id]?.total || getNovelBookPageCount(wtrNovel.id, editionVersion));
                  const readPages = activeEdition?.read ?? novelPageProgress[wtrNovel.id]?.read ?? 0;
                  const percent = activeEdition?.percent ?? novelCompletions[wtrNovel.id] ?? 0;
                  const isWtrCompleted = percent >= 100 || completedIdSet.has(wtrNovel.id);
                  const displayWtrTitle = tr(wtrNovel.title);
                  const showCoverImage = Boolean(wtrNovel.coverImage && !coverErrorIds[wtrNovel.id]);

                  return (
                    <div
                      key={wtrNovel.id}
                      draggable
                      onDragStart={(e) => startBookHtmlDrag(e, wtrNovel.id, 'want-to-read')}
                      onDragEnd={endBookHtmlDrag}
                      onClick={() => onSelect(wtrNovel.id)}
                      onMouseEnter={() => schedulePrefetch(wtrNovel.id, editionVersion)}
                      onMouseLeave={cancelScheduledPrefetch}
                      onPointerDown={() => triggerImmediatePrefetch(wtrNovel.id, editionVersion)}
                      onContextMenu={(e) => handleCardContextMenu(e, wtrNovel)}
                      className={cn(
                        "group relative h-full rounded-xl p-2.5 flex items-center gap-2.5 sm:gap-3 border cursor-pointer transition-[box-shadow,border-color,background-color] duration-150",
                        isDarkMode
                          ? "bg-[#17191e] border-[#2a2e38] text-slate-100 shadow-xs hover:shadow-md hover:border-emerald-500/40"
                          : "light-vellum-card-interactive text-[#1b1109]"
                      )}
                    >
                      {/* Drag Handle Affordance */}
                      <span
                        title="Drag to move to another shelf or drop off shelf to remove"
                        aria-label={`Drag ${wtrNovel.title} to move or remove from Want to Read`}
                        className={cn(
                          "-ml-1 px-0.5 py-2 self-stretch flex items-center justify-center rounded-md transition-colors cursor-grab active:cursor-grabbing shrink-0",
                          isDarkMode
                            ? "text-[#6f6559] hover:text-[#cfc4b4] hover:bg-white/5"
                            : "text-[#5a4229] hover:text-[#241509] hover:bg-black/5"
                        )}
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>

                      {onRemoveWantToRead && (
                        <div className="absolute top-2 right-2 flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveWantToRead(wtrNovel.id);
                            }}
                            aria-label={`Remove ${wtrNovel.title} from Want to Read`}
                            title="Remove from Want to Read"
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
                          onSelect(wtrNovel.id);
                        }}
                        className="relative w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-sm ring-1 ring-black/10 dark:ring-white/10 cursor-pointer text-left"
                        style={{ backgroundColor: wtrNovel.accentColor }}
                        aria-label={`Open ${wtrNovel.title}`}
                        title={buildCoverPremiseTooltip(
                          wtrNovel,
                          importQueueNotesByNovelId[wtrNovel.id],
                          wtrNovel.available !== false,
                        )}
                      >
                        <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
                          <span className="text-[6px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                            {wtrNovel.author}
                          </span>
                          <span className="mt-0.5 text-[8.5px] font-serif font-bold text-white leading-tight line-clamp-3">
                            {displayWtrTitle}
                          </span>
                        </div>
                        {showCoverImage && (
                          <LandingCoverImage
                            src={wtrNovel.coverImage}
                            alt={displayWtrTitle}
                            priority
                            coverRefreshVersion={coverRefreshVersion}
                            className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 pointer-events-none select-none"
                            onError={() =>
                              setCoverErrorIds((prev) =>
                                prev[wtrNovel.id] ? prev : { ...prev, [wtrNovel.id]: true }
                              )
                            }
                          />
                        )}
                        <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
                      </button>

                      {/* Book Details & Quick Actions */}
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                        <div className="pr-7 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="font-serif font-bold text-sm leading-tight truncate">
                              {displayWtrTitle}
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
                            {wtrNovel.author}
                            {wtrNovel.year ? ` · ${wtrNovel.year}` : ''}
                            {totalPages > 0 ? ` · ${totalPages.toLocaleString()} ${totalPages === 1 ? t('page') : t('pages')}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center flex-wrap gap-1.5 font-sans">
                          <Button
                            type="button"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onBeginReading) {
                                onBeginReading(wtrNovel.id, editionVersion, 'stacked');
                              } else {
                                onSelect(wtrNovel.id);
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
                            <span>{isWtrCompleted ? t('readAgain') : readPages > 0 ? t('continueReading') : t('read')}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelect(wtrNovel.id);
                            }}
                            className={cn(
                              "h-6.5 px-2 text-[11px] font-medium rounded-md cursor-pointer",
                              isDarkMode
                                ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#2a2f39]"
                                : "light-vellum-btn"
                            )}
                          >
                            {t('details')}
                          </Button>
                          {onMoveWantToReadToCurrentlyReading && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMoveWantToReadToCurrentlyReading(wtrNovel.id);
                              }}
                              title="Move to Currently Reading"
                              aria-label={`Move ${wtrNovel.title} to Currently Reading`}
                              className={cn(
                                "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 cursor-pointer",
                                isDarkMode
                                  ? "bg-[#1f2229] border-[#323744] text-amber-300 hover:bg-[#2a2f39] hover:border-amber-500/40"
                                  : "light-vellum-btn text-[#6e3a06]"
                              )}
                            >
                              <BookOpen className="w-3 h-3 shrink-0" />
                              <span>{t('currentlyReading')}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : effectiveDisplayShelfId !== 'currently-reading' ? (
            activeGenericNovels.length === 0 ? (
              activeSubShelves.length > 0 && activeSubShelfNovelIdSet.size > 0 ? null : (
              <div
                className={cn(
                  "rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-sans text-xs",
                  isDarkMode
                    ? "bg-[#16181d] border-[#292d36] text-slate-400"
                    : "light-vellum-card text-[#2b1a0c]"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {activeShelfDef && renderShelfIcon(activeShelfDef, true)}
                  <span>
                    No books on <strong>{activeShelfDef?.name ?? 'this shelf'}</strong> yet. Drag any book here or use a book&apos;s options menu to add it.
                  </span>
                </div>
              </div>
              )
            ) : (
              renderGenericShelfCardsGrid(
                effectiveDisplayShelfId,
                activeGenericNovels,
                activeShelfDef?.name ?? 'shelf',
              )
            )
          ) : displayedCurrentlyReadingNovels.length === 0 ? (
            activeSubShelves.length > 0 && activeSubShelfNovelIdSet.size > 0 ? null : (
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
            )
          ) : viewMode === 'small-covers' ? (
            renderCoversShelfGrid('currently-reading', displayedCurrentlyReadingNovels, t('currentlyReading'), true)
          ) : viewMode === 'covers' ? (
            renderCoversShelfGrid('currently-reading', displayedCurrentlyReadingNovels, t('currentlyReading'), false)
          ) : viewMode === 'list' ? (
            renderListShelfGrid('currently-reading', displayedCurrentlyReadingNovels, t('currentlyReading'))
          ) : (
            <div
              ref={crGridRef}
              onClickCapture={(e) => {
                if (Date.now() < crSuppressClickUntilRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5"
            >
              {displayedCurrentlyReadingNovels.map((crNovel, crIndex) => {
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
                        {(canReorderCurrentlyReading || Boolean(onRemoveCurrentlyReading) || Boolean(onDropBookOnShelf)) && (
                          <button
                            type="button"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => startCrPointerDrag(e, crNovel.id, true)}
                            onKeyDown={(e) => {
                              if (!canReorderCurrentlyReading) return;
                              if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                                e.preventDefault();
                                moveCrByKeyboard(crNovel.id, -1);
                              } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                                e.preventDefault();
                                moveCrByKeyboard(crNovel.id, 1);
                              }
                            }}
                            aria-label={`Drag ${crNovel.title} to reorder, move to another shelf, or remove.`}
                            title={
                              canReorderCurrentlyReading
                                ? 'Drag to reorder, move to another shelf, or remove (or use arrow keys)'
                                : 'Drag to move to another shelf or drop off shelf to remove'
                            }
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
                                  aria-label={`${t('progress')} · ${displayCrTitle}`}
                                  className={cn(
                                    "h-6.5 w-6.5 px-0 justify-center rounded-md cursor-pointer transition-all",
                                    isDarkMode
                                      ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                                      : "light-vellum-btn"
                                  )}
                                >
                                  <BarChart3 className="w-3.5 h-3.5 text-[#8c5319] dark:text-amber-500 shrink-0" />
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

          {/* Stacked Sub-Shelves beneath the active parent shelf */}
          {activeSubShelves.length > 0 && (
            <div
              className={cn(
                "mt-4 space-y-3.5 ml-1.5 sm:ml-3 pl-3 border-l-2",
                isDarkMode ? "border-[#2a2e38]" : "border-[#9c7849]/50"
              )}
              data-testid="stacked-sub-shelves"
            >
              {activeSubShelves.map((sub) => {
                const subNovels = getNovelsForShelf(sub.id);
                const isSubCollapsed = Boolean(collapsedSubShelfIds[sub.id]);
                const isSubDragOver = dragOverShelfId === sub.id;
                const isConfirmingClearSub = confirmClearSubShelfId === sub.id;

                return (
                  <div
                    key={sub.id}
                    data-shelf-drop-id={sub.id}
                    onDragOver={(e) => {
                      if (
                        draggingShelfTabId ||
                        isBookDragEvent(e) ||
                        Array.from(e.dataTransfer.types).includes(DND_SHELF_TAB_MIME)
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = draggingShelfTabId ? 'move' : 'copy';
                        if (dragOverShelfId !== sub.id) {
                          setDragOverShelfId(sub.id);
                        }
                      }
                    }}
                    onDragLeave={(e) => {
                      if (
                        dragOverShelfId === sub.id &&
                        !e.currentTarget.contains(e.relatedTarget as Node | null)
                      ) {
                        setDragOverShelfId(null);
                      }
                    }}
                    onDrop={(e) => handleTabDrop(e, sub)}
                    className={cn(
                      "rounded-xl transition-all",
                      isSubDragOver && "ring-2 ring-amber-500/80 bg-amber-500/5 p-2 -m-2"
                    )}
                  >
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData(DND_SHELF_TAB_MIME, sub.id);
                        setDraggingShelfTabId(sub.id);
                      }}
                      onDragEnd={() => {
                        setDraggingShelfTabId(null);
                        setDragOverShelfId(null);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2 mb-2",
                        !isDarkMode && "light-on-paper"
                      )}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          title="Drag to reorder sub-shelf"
                          className={cn(
                            "p-0.5 rounded cursor-grab active:cursor-grabbing shrink-0",
                            isDarkMode ? "text-slate-500 hover:text-slate-300" : "text-[#6e4f2d] hover:text-[#241509]"
                          )}
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedSubShelfIds((prev) => ({
                              ...prev,
                              [sub.id]: !prev[sub.id],
                            }))
                          }
                          aria-expanded={!isSubCollapsed}
                          className="inline-flex items-center gap-1.5 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 rounded-sm"
                        >
                          <ChevronRight
                            className={cn(
                              "w-3.5 h-3.5 shrink-0 transition-transform duration-150 opacity-75",
                              !isSubCollapsed && "rotate-90"
                            )}
                          />
                          <CornerDownRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                          <Folder className="w-3.5 h-3.5 shrink-0 text-[#7c4308] dark:text-amber-400" />
                          <span className="font-serif font-bold text-sm truncate">
                            {sub.name}
                          </span>
                          <span
                            className={cn(
                              "text-xs font-sans tabular-nums shrink-0",
                              isDarkMode ? "text-slate-400" : "text-[#5a3d22]"
                            )}
                          >
                            · {subNovels.length}
                          </span>
                        </button>
                      </div>

                      {!isSubCollapsed && subNovels.length > 0 && onClearShelf && (
                        isConfirmingClearSub ? (
                          <div className="inline-flex items-center gap-1.5 font-sans text-xs shrink-0">
                            <span className={cn("font-semibold", isDarkMode ? "text-red-400" : "text-red-800")}>
                              {t('confirmClear')} ({subNovels.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmClearSubShelfId(null);
                                onClearShelf(sub.id);
                              }}
                              className="px-2 py-0.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {t('clearShelf')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearSubShelfId(null)}
                              className={cn(
                                "px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer",
                                isDarkMode ? "text-slate-300 hover:bg-white/10" : "light-vellum-btn border"
                              )}
                            >
                              {t('cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (subNovels.length > 1) {
                                setConfirmClearSubShelfId(sub.id);
                              } else {
                                onClearShelf(sub.id);
                              }
                            }}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-sans font-medium border transition-colors cursor-pointer shrink-0",
                              isDarkMode
                                ? "border-[#2a2e38] bg-[#16181d] text-slate-400 hover:text-red-400 hover:border-red-500/40"
                                : "light-vellum-btn hover:text-red-800 hover:border-red-400"
                            )}
                          >
                            <X className="w-3 h-3" />
                            <span>{t('clearShelf')}</span>
                          </button>
                        )
                      )}
                    </div>

                    {!isSubCollapsed && (
                      subNovels.length === 0 ? (
                        <div
                          className={cn(
                            "rounded-xl border border-dashed px-3.5 py-2.5 font-sans text-xs",
                            isDarkMode
                              ? "bg-[#14161b]/70 border-[#292d36] text-slate-400"
                              : "bg-[#f3e5cc]/55 border-[#9c7849]/45 text-[#4e3621]"
                          )}
                        >
                          No books in <strong>{sub.name}</strong> yet. Drag any book here or use <strong>Add to…</strong> to add one.
                        </div>
                      ) : (
                        renderGenericShelfCardsGrid(sub.id, subNovels, sub.name)
                      )
                    )}
                  </div>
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
            {viewMode === 'small-covers' || viewMode === 'covers' ? (
              <div
                className={cn(
                  "relative h-full w-full overflow-hidden scale-[1.06] -rotate-[1.5deg] shadow-2xl ring-2 ring-amber-500/80 transition-transform duration-150 opacity-75",
                  viewMode === 'small-covers' ? "rounded-md" : "rounded-lg"
                )}
                style={{ backgroundColor: draggedNovel.accentColor }}
              >
                <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center">
                  <span className="text-[6.5px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
                    {draggedNovel.author}
                  </span>
                  <span className="mt-0.5 text-[9.5px] font-serif font-bold text-white leading-snug line-clamp-3">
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
            ) : viewMode === 'list' ? (
              <div
                className={cn(
                  "relative h-full w-full rounded-lg border px-2 py-1.5 flex items-center gap-2 scale-[1.03] -rotate-[0.6deg] shadow-2xl ring-2 ring-amber-500/75 transition-transform duration-150 opacity-75 backdrop-blur-sm",
                  isDarkMode
                    ? "bg-[#1c1f26]/90 border-amber-500/60 text-slate-100"
                    : "bg-[#dcc7a5]/90 border-amber-500/70 text-[#1b1109]"
                )}
              >
                <GripVertical className={cn("w-3.5 h-3.5 shrink-0", isDarkMode ? "text-amber-300" : "text-amber-700")} />
                <div
                  className="relative w-8 aspect-[2/3] rounded overflow-hidden shrink-0 shadow-xs"
                  style={{ backgroundColor: draggedNovel.accentColor }}
                >
                  {showCoverImage && (
                    <LandingCoverImage
                      src={draggedNovel.coverImage}
                      alt={tr(draggedNovel.title)}
                      priority
                      coverRefreshVersion={coverRefreshVersion}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-serif font-bold text-xs leading-tight truncate">
                    {tr(draggedNovel.title)}
                  </div>
                  <div className={cn("text-[10.5px] font-sans truncate mt-0.5", isDarkMode ? "text-slate-400" : "text-[#4e3621]")}>
                    {draggedNovel.author}
                    {percent > 0 ? ` · ${percent}%` : ''}
                  </div>
                </div>
              </div>
            ) : (
            <div
              className={cn(
                "relative h-full w-full rounded-xl border p-2.5 flex items-center gap-2.5 sm:gap-3 scale-[1.03] -rotate-[0.6deg] shadow-2xl ring-2 ring-amber-500/75 transition-transform duration-150 opacity-75 backdrop-blur-sm",
                isDarkMode
                  ? "bg-[#1c1f26]/90 border-amber-500/60 text-slate-100"
                  : "bg-[#dcc7a5]/90 border-amber-500/70 text-[#1b1109]"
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
                        "inline-flex items-center justify-center h-6.5 w-6.5 rounded-md border",
                        isDarkMode
                          ? "bg-[#1f2229] border-[#323744] text-slate-200"
                          : "bg-[#c5ac85] border-[#9b7d53] text-[#302921]"
                      )}>
                        <BarChart3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-500 shrink-0" />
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
            )}
          </div>,
          document.body
        );
      })()}

      {/* Drag-Off-Shelf Drop Zone (appears while dragging a book from any shelf) */}
      {showRemoveDropZone && onRemoveBookFromShelf && removeZoneSourceShelfId && (
        <div
          data-shelf-remove-zone="true"
          onDragOver={(e) => {
            if (isBookDragEvent(e)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (!dragOverRemoveZone) setDragOverRemoveZone(true);
            }
          }}
          onDragLeave={() => setDragOverRemoveZone(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverRemoveZone(false);
            const payload = readBookDragPayload(e);
            if (payload && payload.sourceShelfId) {
              onRemoveBookFromShelf(payload.sourceShelfId, payload.novelId);
            }
            endBookHtmlDrag();
          }}
          className={cn(
            "mt-3 rounded-xl border-2 border-dashed px-4 py-2.5 flex items-center justify-center gap-2 font-sans text-xs font-medium transition-all",
            dragOverRemoveZone
              ? "border-red-500 bg-red-500/15 text-red-300 scale-[1.01]"
              : isDarkMode
                ? "border-red-500/45 bg-red-500/8 text-red-300/90"
                : "border-red-700/45 bg-red-100/75 text-red-900"
          )}
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>
            Drop here to remove from <strong>{removeZoneShelfName}</strong> (or drop onto another shelf tab to move)
          </span>
        </div>
      )}

      {onCreateShelf && onSetShelfHidden && onDeleteShelf && onReorderShelves && (
        <ManageShelvesPopover
          isOpen={isManageShelvesOpen}
          onClose={() => setIsManageShelvesOpen(false)}
          isDarkMode={isDarkMode}
          shelves={shelves}
          bookCountByShelfId={bookCountByShelfId}
          promptOnExitReading={promptOnExitReading}
          onTogglePromptOnExitReading={(enabled) => onTogglePromptOnExitReading?.(enabled)}
          onCreateShelf={onCreateShelf}
          onSetShelfHidden={onSetShelfHidden}
          onDeleteShelf={onDeleteShelf}
          onReorderShelves={onReorderShelves}
        />
      )}
    </section>
  );
};
