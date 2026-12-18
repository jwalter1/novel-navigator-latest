import React from 'react';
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
          {/* Top-Right Quick Actions (Pin, Want to Read & Currently Reading Toggle) */}
          {isAvailable && (canTogglePin || canToggleWantToRead || canToggleCurrentlyReading) && (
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
              {canToggleWantToRead && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current.onToggleWantToRead?.(novel.id);
                  }}
                  aria-label={
                    isWantToRead
                      ? `Remove ${novel.title} from Want to Read`
                      : `Add ${novel.title} to Want to Read`
                  }
                  aria-pressed={isWantToRead}
                  title={
                    isWantToRead
                      ? 'Want to Read (click to remove)'
                      : 'Add to Want to Read'
                  }
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer",
                    isWantToRead
                      ? isDarkMode
                        ? "text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25"
                        : "text-emerald-800 bg-emerald-100/90 hover:bg-emerald-200/80"
                      : isDarkMode
                        ? "text-slate-400 hover:text-white hover:bg-white/10"
                        : "text-[#4e3621] hover:text-[#241910] hover:bg-[#d9c6a8]"
                  )}
                >
                  {isWantToRead ? (
                    <BookmarkCheck className="w-3.5 h-3.5" />
                  ) : (
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  )}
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
              title={displayTitle}
              className={cn(
                'font-serif font-bold text-[15px] leading-snug truncate whitespace-nowrap min-w-0 flex-1',
                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
              )}
            >
              {displayTitle}
            </h3>

            {isAvailable && (canTogglePin || canToggleWantToRead || canToggleCurrentlyReading) && (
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

                {canToggleWantToRead && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlersRef.current.onToggleWantToRead?.(novel.id);
                    }}
                    aria-label={
                      isWantToRead
                        ? `Remove ${novel.title} from Want to Read`
                        : `Add ${novel.title} to Want to Read`
                    }
                    aria-pressed={isWantToRead}
                    title={
                      isWantToRead
                        ? 'Want to Read (click to remove)'
                        : 'Add to Want to Read'
                    }
                    className={cn(
                      'p-1 rounded-md transition-colors cursor-pointer',
                      isWantToRead
                        ? isDarkMode
                          ? 'text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25'
                          : 'text-emerald-800 bg-emerald-100/80 hover:bg-emerald-200/80'
                        : isDarkMode
                          ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                          : 'text-[#422f1d] hover:text-[#1b1109] hover:bg-black/5',
                    )}
                  >
                    {isWantToRead ? (
                      <BookmarkCheck className="w-3.5 h-3.5" />
                    ) : (
                      <BookmarkPlus className="w-3.5 h-3.5" />
                    )}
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

          <p
            title={[novel.author, novel.year, displayGenre].filter(Boolean).join(' · ')}
            className={cn(
              'text-xs font-sans font-normal truncate mt-0.5 leading-snug tabular-nums',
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
                'text-xs font-sans mt-1.5 leading-relaxed',
                isDarkMode ? 'text-[#b5aba0]' : 'text-[#362415]',
              )}
            >
              {tr(oneSentenceDescription)}
            </TruncatedBlurbTooltip>
          )}
        </div>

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
                  'h-7 px-2.5 text-[11px] font-medium rounded-lg cursor-pointer whitespace-nowrap',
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
                    'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1 cursor-pointer whitespace-nowrap',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#c5ac85] border-[#9b7d53] text-[#21150c] hover:bg-[#b2956a]',
                  )}
                >
                  <BarChart3 className="w-3 h-3 text-amber-700 dark:text-amber-500 shrink-0" />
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
              title="Want to Read"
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

