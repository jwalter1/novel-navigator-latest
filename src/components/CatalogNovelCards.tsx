import React from 'react';
import { createPortal } from 'react-dom';
import {
  Pin,
  BookOpen,
  BookOpenCheck,
  Play,
  BarChart3,
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  BookmarkCheck,
  Highlighter,
  MoreHorizontal,
  Check,
  ChevronRight,
  CheckCircle2,
  Ban,
  Folder,
} from 'lucide-react';
import type { BookVersion, NovelMetadata } from '../types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { extractFirstSentence, getQuickBookOverview } from '../data/novelShortOverviews';
import { resolveBackendUrl, resolveDirectMediaUrl } from '../lib/platform';
import { applyCoverCacheVersion, resolveCoverThumbnail } from '../lib/resolutionUtils';
import { buildCoverPremiseTooltip } from '../lib/novelLandingHelpers';
import { TruncatedBlurbTooltip, textEndsWithEllipsis } from './TruncatedBlurbTooltip';
import { useLanguage } from '../contexts/LanguageContext';
import { useCachedTranslation } from '../hooks/useTranslatedTexts';
import {
  getLocalizedShelfName,
  getSubShelves,
  getTopLevelShelves,
  type ShelfDefinition,
} from '../services/shelfService';
import { endBookHtmlDrag, startBookHtmlDrag } from '../lib/shelfDragDrop';

// Retained for backwards compatibility with callers that check loaded cover URLs.
export const LOADED_LANDING_COVER_URLS = new Set<string>();

/**
 * No-op: covers load directly from CloudFront over HTTP/2 via native <img> priority
 * without competing background JS Image() prewarm workers.
 */
export function prewarmLandingCoverThumbnail(
  _rawSrc: string,
  _coverRefreshVersion?: number,
): Promise<void> {
  return Promise.resolve();
}

export interface LandingCoverImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  coverRefreshVersion?: number;
  onError?: () => void;
}

export const LandingCoverImage: React.FC<LandingCoverImageProps> = React.memo(
  ({ src: rawSrc, alt, className, priority = false, coverRefreshVersion, onError }) => {
    const versionedRawSrc = applyCoverCacheVersion(rawSrc, coverRefreshVersion);
    const fullSrc = resolveDirectMediaUrl(versionedRawSrc);
    const thumbSrc = resolveDirectMediaUrl(resolveCoverThumbnail(versionedRawSrc));
    const primarySrc = thumbSrc || fullSrc;

    const handleError = React.useCallback(
      (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        if (img.dataset.fallbackUsed !== '1' && fullSrc && img.src !== fullSrc) {
          img.dataset.fallbackUsed = '1';
          img.src = fullSrc;
          return;
        }
        onError?.();
      },
      [fullSrc, onError],
    );

    return (
      <img
        src={primarySrc}
        alt={alt}
        width={128}
        height={192}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={handleError}
        className={className}
      />
    );
  },
);
LandingCoverImage.displayName = 'LandingCoverImage';

export interface CatalogCardHandlers {
  onCardClick: (novelId: string, isAvailable: boolean) => void;
  onSelect: (novelId: string) => void;
  onBeginReading?: (novelId: string, version: BookVersion, viewMode?: 'visual' | 'stacked') => void;
  onTogglePin?: (novelId: string) => void;
  onToggleCurrentlyReading?: (novelId: string) => void;
  onToggleWantToRead?: (novelId: string) => void;
  onToggleBookInShelf?: (shelfId: string, novelId: string) => void;
  getShelves?: () => ShelfDefinition[];
  isBookOnShelf?: (shelfId: string, novelId: string) => boolean;
  onOpenProgress?: (novelId: string) => void;
  onOpenBookmarksForNovel?: (novelId: string, tab: 'bookmarks' | 'highlights') => void;
  schedulePrefetch: (novelId: string, version: BookVersion) => void;
  cancelScheduledPrefetch: () => void;
  triggerImmediatePrefetch: (novelId: string, version: BookVersion) => void;
  handleCardContextMenu: (e: React.MouseEvent, novel: NovelMetadata) => void;
  onCoverError: (novelId: string) => void;
}

export interface CatalogNovelCardProps {
  novel: NovelMetadata;
  cardIndex: number;
  isDarkMode: boolean;
  isAvailable: boolean;
  isPinned: boolean;
  isCurrentlyReading: boolean;
  isWantToRead: boolean;
  isCompleted: boolean;
  isContextMenuOpen: boolean;
  editionVersion: BookVersion;
  readPages: number;
  totalPages: number;
  percent: number;
  showCoverImage: boolean;
  coverRefreshVersion?: number;
  primaryGenre?: string;
  bookmarkCount: number;
  highlightCount: number;
  greatestBooksScore: number | null;
  canTogglePin: boolean;
  canToggleCurrentlyReading: boolean;
  canToggleWantToRead: boolean;
  canOpenProgress: boolean;
  canOpenBookmarks: boolean;
  importQueueNote?: string;
  handlersRef: React.RefObject<CatalogCardHandlers>;
}

export interface CatalogCardOptionsMenuProps {
  novel: NovelMetadata;
  isDarkMode: boolean;
  isPinned: boolean;
  isCurrentlyReading: boolean;
  isWantToRead: boolean;
  canTogglePin: boolean;
  canToggleCurrentlyReading: boolean;
  canToggleWantToRead: boolean;
  handlersRef: React.RefObject<CatalogCardHandlers>;
  size?: 'sm' | 'xs';
  onOpenChange?: (open: boolean) => void;
}

export const CatalogCardOptionsMenu: React.FC<CatalogCardOptionsMenuProps> = ({
  novel,
  isDarkMode,
  isPinned,
  isCurrentlyReading,
  isWantToRead,
  canTogglePin,
  canToggleCurrentlyReading,
  canToggleWantToRead,
  handlersRef,
  size = 'sm',
  onOpenChange,
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = React.useState(false);
  const setOpen = React.useCallback(
    (next: boolean) => {
      setIsOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const [expandedParentIds, setExpandedParentIds] = React.useState<Record<string, boolean>>({});
  const [menuPos, setMenuPos] = React.useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [, forceRender] = React.useReducer((c: number) => c + 1, 0);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  const computeMenuPosition = React.useCallback((requiredHeight: number) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const menuW = 224;
    const gap = 6;
    const margin = 10;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const left = Math.max(margin, Math.min(rect.right - menuW, vw - menuW - margin));
    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);
    const capHeight = Math.round(vh * 0.65);

    if (spaceBelow >= requiredHeight || spaceBelow >= spaceAbove) {
      return {
        left,
        top: rect.bottom + gap,
        maxHeight: Math.max(120, Math.min(capHeight, spaceBelow)),
      };
    }
    return {
      left,
      bottom: vh - rect.top + gap,
      maxHeight: Math.max(120, Math.min(capHeight, spaceAbove)),
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!isOpen || !menuRef.current) return;
    const measuredHeight = menuRef.current.offsetHeight;
    if (measuredHeight <= 0) return;
    const next = computeMenuPosition(measuredHeight);
    if (!next) return;
    setMenuPos((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.bottom === next.bottom &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next,
    );
  }, [isOpen, computeMenuPosition]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScroll = () => setOpen(false);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen, setOpen]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOpen) {
      setOpen(false);
      return;
    }
    const pos = computeMenuPosition(240);
    if (pos) {
      setMenuPos(pos);
    }
    setOpen(true);
  };

  const shelves = isOpen ? handlersRef.current.getShelves?.() ?? [] : [];
  const visibleTopShelves = getTopLevelShelves(shelves, false);
  const hasHighlight = isPinned || isCurrentlyReading || isWantToRead;

  const checkOnShelf = (shelfId: string): boolean => {
    if (handlersRef.current.isBookOnShelf) {
      return handlersRef.current.isBookOnShelf(shelfId, novel.id);
    }
    if (shelfId === 'currently-reading') return isCurrentlyReading;
    if (shelfId === 'want-to-read') return isWantToRead;
    return shelves.find((s) => s.id === shelfId)?.novelIds.includes(novel.id) ?? false;
  };

  const handleToggleShelf = (shelfId: string) => {
    if (handlersRef.current.onToggleBookInShelf) {
      handlersRef.current.onToggleBookInShelf(shelfId, novel.id);
    } else if (shelfId === 'currently-reading') {
      handlersRef.current.onToggleCurrentlyReading?.(novel.id);
    } else if (shelfId === 'want-to-read') {
      handlersRef.current.onToggleWantToRead?.(novel.id);
    }
    forceRender();
  };

  const renderIcon = (shelfId: string, active: boolean) => {
    switch (shelfId) {
      case 'currently-reading':
        return active ? (
          <BookOpenCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        ) : (
          <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        );
      case 'want-to-read':
        return active ? (
          <BookmarkCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        ) : (
          <BookmarkPlus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        );
      case 'done-reading':
        return <CheckCircle2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
      case 'did-not-finish':
        return <Ban className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
      default:
        return <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Options for ${novel.title}`}
        title={t('pinAndAddToShelfOptions')}
        className={cn(
          'relative rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
          size === 'xs' ? 'p-0.5' : 'p-1',
          isOpen
            ? isDarkMode
              ? 'bg-amber-500/20 text-amber-200'
              : 'bg-[#e6d2b0] text-[#1b1109]'
            : hasHighlight
              ? isDarkMode
                ? 'text-amber-300 bg-amber-500/12 hover:bg-amber-500/22'
                : 'text-[#7a4107] bg-amber-100/80 hover:bg-amber-200/80'
              : isDarkMode
                ? 'text-slate-400 hover:text-white hover:bg-white/10'
                : 'text-[#4e3621] hover:text-[#241910] hover:bg-[#d9c6a8]',
        )}
      >
        <MoreHorizontal className={size === 'xs' ? 'w-3 h-3' : 'w-4 h-4'} />
        {hasHighlight && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-500"
          />
        )}
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Shelf and quick options for ${novel.title}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              left: menuPos.left,
              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
              maxHeight: menuPos.maxHeight,
            }}
            className={cn(
              'fixed z-[240] w-56 overflow-y-auto rounded-xl border shadow-2xl font-sans text-xs p-1.5 space-y-0.5 backdrop-blur-xl select-none',
              isDarkMode
                ? 'bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]'
                : 'bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]',
            )}
          >
            {canTogglePin && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={isPinned}
                onClick={() => {
                  handlersRef.current.onTogglePin?.(novel.id);
                  setOpen(false);
                }}
                className={cn(
                  'w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer',
                  isDarkMode
                    ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                    : 'hover:bg-[#e6d7be] text-[#1b1109]',
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Pin className={cn('w-3.5 h-3.5 text-amber-500 shrink-0', isPinned && 'fill-current')} />
                  <span className="truncate">{isPinned ? 'Unpin from Top' : 'Pin to Top'}</span>
                </span>
                {isPinned && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
              </button>
            )}

            {(canToggleCurrentlyReading || canToggleWantToRead || visibleTopShelves.length > 0) && (
              <>
                {canTogglePin && (
                  <div
                    className={cn(
                      'my-1 border-t',
                      isDarkMode ? 'border-[#2e2822]' : 'border-[#e7e0d4]',
                    )}
                  />
                )}
                <div
                  className={cn(
                    'px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-widest',
                    isDarkMode ? 'text-[#8c8173]' : 'text-[#7a7062]',
                  )}
                >
                  {t('addToShelf')}
                </div>
                {(visibleTopShelves.length > 0
                  ? visibleTopShelves
                  : [
                      ...(canToggleCurrentlyReading
                        ? [{ id: 'currently-reading', name: 'Currently Reading' }]
                        : []),
                      ...(canToggleWantToRead
                        ? [{ id: 'want-to-read', name: 'Want to Read' }]
                        : []),
                    ]
                ).map((shelf) => {
                  const active = checkOnShelf(shelf.id);
                  const subShelves =
                    visibleTopShelves.length > 0
                      ? getSubShelves(shelves, shelf.id, false)
                      : [];
                  const isSubExpanded = Boolean(expandedParentIds[shelf.id]);
                  return (
                    <div key={shelf.id}>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          onClick={() => handleToggleShelf(shelf.id)}
                          className={cn(
                            'flex-1 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer min-w-0',
                            isDarkMode
                              ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                              : 'hover:bg-[#e6d7be] text-[#1b1109]',
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {renderIcon(shelf.id, active)}
                            <span className="truncate">{getLocalizedShelfName(shelf, t)}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                        </button>
                        {subShelves.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedParentIds((prev) => ({
                                ...prev,
                                [shelf.id]: !prev[shelf.id],
                              }))
                            }
                            aria-label={`Toggle sub-shelves for ${shelf.name}`}
                            className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
                          >
                            <ChevronRight
                              className={cn(
                                'w-3.5 h-3.5 opacity-65 transition-transform',
                                isSubExpanded && 'rotate-90',
                              )}
                            />
                          </button>
                        )}
                      </div>
                      {subShelves.length > 0 && isSubExpanded && (
                        <div
                          className={cn(
                            'ml-4 pl-2 border-l space-y-0.5 my-0.5',
                            isDarkMode ? 'border-[#383027]' : 'border-[#ddd5c8]',
                          )}
                        >
                          {subShelves.map((sub) => {
                            const subActive = checkOnShelf(sub.id);
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                role="menuitemcheckbox"
                                aria-checked={subActive}
                                onClick={() => handleToggleShelf(sub.id)}
                                className={cn(
                                  'w-full px-2 py-1 rounded-md flex items-center justify-between gap-2 text-left text-[11px] font-medium transition-colors cursor-pointer',
                                  isDarkMode
                                    ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                                    : 'hover:bg-[#e6d7be] text-[#1b1109]',
                                )}
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <Folder className="w-3 h-3 text-amber-500/80 shrink-0" />
                                  <span className="truncate">{getLocalizedShelfName(sub, t)}</span>
                                </span>
                                {subActive && (
                                  <Check className="w-3 h-3 text-amber-500 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};

export const CatalogNovelCard: React.FC<CatalogNovelCardProps> = React.memo(
  ({
    novel,
    cardIndex,
    isDarkMode,
    isAvailable,
    isPinned,
    isCurrentlyReading,
    isWantToRead,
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
    canToggleWantToRead,
    canOpenProgress,
    canOpenBookmarks,
    importQueueNote,
    coverRefreshVersion,
    handlersRef,
  }) => {
    const { t } = useLanguage();
    const tr = useCachedTranslation();
    const displayTitle = tr(novel.title);
    const displayGenre = primaryGenre ? tr(primaryGenre) : '';
    const handleCoverError = React.useCallback(() => {
      handlersRef.current.onCoverError(novel.id);
    }, [handlersRef, novel.id]);
    const coverTooltip = React.useMemo(
      () => tr(buildCoverPremiseTooltip(novel, importQueueNote, isAvailable)),
      [novel, importQueueNote, isAvailable, tr],
    );

    return (
      <div className="h-full">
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
          draggable={isAvailable}
          onDragStart={(e) => {
            if (!isAvailable) return;
            startBookHtmlDrag(e, novel.id, null);
          }}
          onDragEnd={endBookHtmlDrag}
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
          {/* Top-Right Consolidated Expandable Options (Pin & Shelves) */}
          {isAvailable && (canTogglePin || canToggleWantToRead || canToggleCurrentlyReading) && (
            <div className="absolute top-1.5 right-2 flex items-center gap-0.5 z-10">
              <CatalogCardOptionsMenu
                novel={novel}
                isDarkMode={isDarkMode}
                isPinned={isPinned}
                isCurrentlyReading={isCurrentlyReading}
                isWantToRead={isWantToRead}
                canTogglePin={canTogglePin}
                canToggleCurrentlyReading={canToggleCurrentlyReading}
                canToggleWantToRead={canToggleWantToRead}
                handlersRef={handlersRef}
              />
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
                {displayTitle}
              </span>
            </div>
            {showCoverImage && (
              <LandingCoverImage
                src={novel.coverImage}
                alt={displayTitle}
                priority={cardIndex < 18}
                coverRefreshVersion={coverRefreshVersion}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 pointer-events-none select-none"
                onError={handleCoverError}
              />
            )}
            <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
          </button>

          {/* Book Metadata, Progress & Quick Actions */}
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
            <div className="min-w-0">
              <div className="pr-20 flex items-center gap-1.5 min-w-0">
                <h3 className="font-serif font-bold text-sm leading-tight truncate">
                  {displayTitle}
                </h3>
              </div>
              <p
                title={[novel.author, novel.year, displayGenre].filter(Boolean).join(' · ')}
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
                    title={t('sortGreatestBooksFull')}
                  >
                    {greatestBooksScore}/100 ·{' '}
                  </span>
                )}
                {novel.author}
                {novel.year ? ` · ${novel.year}` : ''}
                {displayGenre ? ` · ${displayGenre}` : ''}
                {!isAvailable ? ` · ${t('statusComingSoon')}` : isCompleted ? ` · ${t('statusCompleted')}` : ''}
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
                    {totalPages === 1 ? t('page') : t('pages')} ·{' '}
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
                      {isCompleted ? t('readAgain') : readPages > 0 ? t('continueReading') : t('read')}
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
                      title={`${t('progress')} · ${displayTitle}`}
                      className={cn(
                        "h-6.5 px-2 text-[11px] font-medium rounded-md gap-1 cursor-pointer whitespace-nowrap transition-all",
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
                      handlersRef.current.onSelect(novel.id);
                    }}
                    className={cn(
                      "h-6.5 px-2 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap transition-all",
                      isDarkMode
                        ? "bg-[#1f2229] border-[#323744] text-slate-200 hover:bg-[#282c36]"
                        : "light-vellum-btn"
                    )}
                  >
                    {t('details')}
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
                      aria-label={`${bookmarkCount} ${t('bookmarks')} · ${displayTitle}`}
                      title={`${bookmarkCount} ${t('bookmarks')} · ${displayTitle}`}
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
                      aria-label={`${highlightCount} ${t('highlights')} · ${displayTitle}`}
                      title={`${highlightCount} ${t('highlights')} · ${displayTitle}`}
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
                {t('comingSoonToLibrary')}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  },
);
CatalogNovelCard.displayName = 'CatalogNovelCard';

export const CatalogNovelListItem: React.FC<CatalogNovelCardProps> = React.memo(
  ({
    novel,
    isDarkMode,
    isAvailable,
    isPinned,
    isCurrentlyReading,
    isWantToRead,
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
    canToggleWantToRead,
    canOpenProgress,
    canOpenBookmarks,
    importQueueNote,
    handlersRef,
  }) => {
    const { t } = useLanguage();
    const tr = useCachedTranslation();
    const displayTitle = tr(novel.title);
    const displayGenre = primaryGenre ? tr(primaryGenre) : '';
    const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#422f1d]';
    const cleanedFullDescription = React.useMemo(
      () =>
        String(novel.description || '')
          .replace(
            /\s*\((?:not verbatim copyrighted text|Copyrighted work:[^)]*|Project Gutenberg[^)]*|public domain[^)]*)\)\.?/gi,
            '',
          )
          .replace(/\s+/g, ' ')
          .trim(),
      [novel.description],
    );
    const oneSentenceDescription = React.useMemo(() => {
      const quick = getQuickBookOverview(novel.id, novel.description, importQueueNote);
      if (textEndsWithEllipsis(quick) && cleanedFullDescription.length > quick.length) {
        return extractFirstSentence(cleanedFullDescription) || cleanedFullDescription;
      }
      return quick;
    }, [novel.id, novel.description, importQueueNote, cleanedFullDescription]);
    const fullDescriptionForTooltip = React.useMemo(() => {
      return cleanedFullDescription.length > oneSentenceDescription.length
        ? cleanedFullDescription
        : oneSentenceDescription;
    }, [cleanedFullDescription, oneSentenceDescription]);
    const statusLabel = !isAvailable
      ? t('statusComingSoon')
      : isCompleted
        ? t('statusCompleted')
        : isCurrentlyReading
          ? t('statusCurrentlyReading')
          : readPages > 0
            ? t('statusInProgress')
            : t('statusNotStarted');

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
        draggable={isAvailable}
        onDragStart={(e) => {
          if (!isAvailable) return;
          startBookHtmlDrag(e, novel.id, null);
        }}
        onDragEnd={endBookHtmlDrag}
        className={cn(
          'relative h-full px-3 py-2 border-r border-b flex flex-col justify-between gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600/80 [content-visibility:auto] [contain-intrinsic-size:auto_96px]',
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
              title={displayTitle}
              className={cn(
                'font-serif font-bold text-[13.5px] leading-tight truncate whitespace-nowrap min-w-0 flex-1',
                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
              )}
            >
              {displayTitle}
            </h3>

            {isAvailable && (canTogglePin || canToggleWantToRead || canToggleCurrentlyReading) && (
              <div className="flex items-center gap-0.5 shrink-0 -mr-1">
                <CatalogCardOptionsMenu
                  novel={novel}
                  isDarkMode={isDarkMode}
                  isPinned={isPinned}
                  isCurrentlyReading={isCurrentlyReading}
                  isWantToRead={isWantToRead}
                  canTogglePin={canTogglePin}
                  canToggleCurrentlyReading={canToggleCurrentlyReading}
                  canToggleWantToRead={canToggleWantToRead}
                  handlersRef={handlersRef}
                />
              </div>
            )}
          </div>

          <p
            title={[novel.author, novel.year, displayGenre].filter(Boolean).join(' · ')}
            className={cn(
              'text-[11px] font-sans font-normal truncate mt-0.5 leading-tight tabular-nums',
              mutedText,
            )}
          >
            {novel.author}
            {novel.year ? ` · ${novel.year}` : ''}
            {displayGenre ? ` · ${displayGenre}` : ''}
          </p>

          {oneSentenceDescription && (
            <TruncatedBlurbTooltip
              fullText={tr(fullDescriptionForTooltip)}
              isDarkMode={isDarkMode}
              as="p"
              className={cn(
                'text-[11px] font-sans mt-1 leading-snug line-clamp-1',
                isDarkMode ? 'text-[#b5aba0]' : 'text-[#362415]',
              )}
            >
              {tr(oneSentenceDescription)}
            </TruncatedBlurbTooltip>
          )}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-x-2 gap-y-1 font-sans">
          {isAvailable && (
            <div className="flex items-center flex-wrap gap-1">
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
                className="h-6 px-2 text-[10.5px] font-semibold bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-700 text-[#fffdf9] rounded-md gap-1 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                <span>
                  {isCompleted ? t('readAgain') : readPages > 0 ? t('continueReading') : t('read')}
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
                  'h-6 px-2 text-[10.5px] font-medium rounded-md cursor-pointer whitespace-nowrap',
                  isDarkMode
                    ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                    : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                )}
              >
                {t('details')}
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
                  title={`${t('progress')} · ${displayTitle}`}
                  className={cn(
                    'h-6 px-2 text-[10.5px] font-medium rounded-md gap-1 cursor-pointer whitespace-nowrap',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                  )}
                >
                  <BarChart3 className="w-2.5 h-2.5 text-amber-700 dark:text-amber-500 shrink-0" />
                  <span>{t('progress')}</span>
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
                  aria-label={`${bookmarkCount} ${t('bookmarks')} · ${displayTitle}`}
                  title={`${bookmarkCount} ${t('bookmarks')} · ${displayTitle}`}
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
                  aria-label={`${highlightCount} ${t('highlights')} · ${displayTitle}`}
                  title={`${highlightCount} ${t('highlights')} · ${displayTitle}`}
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
                  ? `${readPages.toLocaleString()} / ${totalPages.toLocaleString()} ${totalPages === 1 ? t('page') : t('pages')}`
                  : `${totalPages.toLocaleString()} ${totalPages === 1 ? t('page') : t('pages')}`}
              </span>
            )}
          </div>
        </div>
      </li>
    );
  },
);
CatalogNovelListItem.displayName = 'CatalogNovelListItem';

export const CatalogNovelCoverItem: React.FC<CatalogNovelCardProps> = React.memo(
  ({
    novel,
    cardIndex,
    isDarkMode,
    isAvailable,
    isPinned,
    isWantToRead,
    isContextMenuOpen,
    editionVersion,
    showCoverImage,
    coverRefreshVersion,
    importQueueNote,
    handlersRef,
  }) => {
    const tr = useCachedTranslation();
    const displayTitle = tr(novel.title);
    const { t } = useLanguage();
    const handleCoverError = React.useCallback(() => {
      handlersRef.current.onCoverError(novel.id);
    }, [handlersRef, novel.id]);
    const coverTooltip = React.useMemo(
      () => tr(buildCoverPremiseTooltip(novel, importQueueNote, isAvailable)),
      [novel, importQueueNote, isAvailable, tr],
    );

    return (
      <div>
        <button
          type="button"
          disabled={!isAvailable}
          onClick={() => handlersRef.current.onCardClick(novel.id, isAvailable)}
          onMouseEnter={() => {
            if (isAvailable) handlersRef.current.schedulePrefetch(novel.id, editionVersion);
          }}
          onMouseLeave={() => handlersRef.current.cancelScheduledPrefetch()}
          onPointerDown={() => {
            if (isAvailable) handlersRef.current.triggerImmediatePrefetch(novel.id, editionVersion);
          }}
          onContextMenu={(e) => handlersRef.current.handleCardContextMenu(e, novel)}
          style={{ backgroundColor: novel.accentColor }}
          aria-label={
            isAvailable
              ? `${displayTitle} · ${novel.author}`
              : `${displayTitle} · ${novel.author}`
          }
          title={coverTooltip}
          className={cn(
            "group relative block w-full aspect-[2/3] rounded-lg overflow-hidden text-left shadow-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700/80 focus-visible:ring-offset-2",
            isDarkMode
              ? "ring-1 ring-white/10 focus-visible:ring-offset-[#0f0d0b]"
              : "ring-1 ring-black/15 focus-visible:ring-offset-[#d0ba97]",
            !isAvailable
              ? "opacity-60 grayscale cursor-not-allowed"
              : cn(
                  "cursor-pointer hover:-translate-y-0.5 hover:shadow-lg",
                  isDarkMode
                    ? "hover:ring-amber-400/50"
                    : "hover:ring-[#8a5718]/75",
                  isPinned &&
                    (isDarkMode
                      ? "ring-2 ring-amber-500/70"
                      : "ring-2 ring-[#9c641d]/85"),
                ),
            isContextMenuOpen &&
              cn(
                "ring-2 ring-amber-700/80 ring-offset-2",
                isDarkMode ? "ring-offset-[#0f0d0b]" : "ring-offset-[#d0ba97]",
              ),
          )}
        >
          <div className="w-full h-full flex flex-col items-center justify-center p-2.5 text-center">
            <span className="text-[8px] uppercase tracking-wider text-white/75 line-clamp-1 font-sans">
              {novel.author}
            </span>
            <span className="mt-1 text-[11px] font-serif font-bold text-white leading-snug line-clamp-4">
              {displayTitle}
            </span>
          </div>
          {showCoverImage && (
            <LandingCoverImage
              src={novel.coverImage}
              alt={displayTitle}
              priority={cardIndex < 32}
              coverRefreshVersion={coverRefreshVersion}
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] pointer-events-none select-none"
              onError={handleCoverError}
            />
          )}
          <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none" />
          {isWantToRead && (
            <span
              title={t('shelfWantToRead')}
              className="absolute top-1.5 right-1.5 z-10 inline-flex items-center justify-center rounded-md bg-emerald-700/90 text-white p-1 shadow-sm ring-1 ring-white/25 pointer-events-none"
            >
              <BookmarkCheck className="w-3 h-3" />
            </span>
          )}
        </button>
      </div>
    );
  },
);
CatalogNovelCoverItem.displayName = 'CatalogNovelCoverItem';

