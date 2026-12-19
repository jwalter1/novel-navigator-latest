import React from 'react';
import {
  ArrowRight,
  BookMarked,
  Bookmark as BookmarkIcon,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  FileText,
  Highlighter,
  Loader2,
  MessageSquare,
  Play,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { BookVersion } from '../../types';
import {
  clearRecentSearchItems,
  removeRecentSearchItem,
  type RecentSearchSelection,
} from '../../lib/recentSearchItems';
import {
  EXAMPLE_QUERIES_BY_TAB,
  INITIAL_VISIBLE_RECENT_ROWS,
  MOBILE_RECENT_INITIAL_BATCH,
  formatRecentTimestamp,
  getLocalizedEmptyTabDescription,
  getLocalizedEmptyTabHeading,
  getLocalizedRecentKindLabel,
  getLocalizedSearchTabLabel,
  getLocalizedSearchTabPlaceholder,
  type BlendedRecentEntry,
  type FlatNavItem,
  type LibrarySectionBookmarkTarget,
  type UnifiedSearchTab,
} from '../../lib/librarySearchHelpers';
import { CharacterSearchAvatar } from './CharacterSearchAvatar';
import { useLanguage } from '../../contexts/LanguageContext';
import { useTranslatedTexts } from '../../hooks/useTranslatedTexts';

export interface SearchEmptyRecentViewProps {
  activeTab: UnifiedSearchTab;
  isDarkMode: boolean;
  activeUserId?: string | null;
  activeEmptyRecentItems: BlendedRecentEntry[];
  visibleEmptyRecentItems: BlendedRecentEntry[];
  hiddenRecentCount: number;
  isMobileViewport: boolean;
  hasMoreMobileRecents: boolean;
  showAllRecents: boolean;
  setShowAllRecents: React.Dispatch<React.SetStateAction<boolean>>;
  loadMoreMobileRecents: () => void;
  recentLoadMoreSentinelRef: React.RefObject<HTMLDivElement | null>;
  indexByKey: Map<string, number>;
  activeIndex: number;
  setActiveIndex: React.Dispatch<React.SetStateAction<number>>;
  currentlyReadingSet: Set<string>;
  onClose: () => void;
  onSelectBook: (novelId: string) => void;
  onToggleCurrentlyReading?: (novelId: string) => void;
  onToggleSectionBookmark?: (target: LibrarySectionBookmarkTarget) => Promise<void> | void;
  isSectionBookmarked: (
    novelId: string,
    version: BookVersion,
    chapterIndex: number,
    sceneIndex: number,
  ) => boolean;
  handleActivateItem: (item: FlatNavItem) => void;
  renderBookThumb: (novelId: string) => React.ReactNode;
  setRecentSearchItems: React.Dispatch<React.SetStateAction<RecentSearchSelection[]>>;
  onSelectExampleQuery: (query: string) => void;
}

export const SearchEmptyRecentView: React.FC<SearchEmptyRecentViewProps> = ({
  activeTab,
  isDarkMode,
  activeUserId,
  activeEmptyRecentItems,
  visibleEmptyRecentItems,
  hiddenRecentCount,
  isMobileViewport,
  hasMoreMobileRecents,
  showAllRecents,
  setShowAllRecents,
  loadMoreMobileRecents,
  recentLoadMoreSentinelRef,
  indexByKey,
  activeIndex,
  setActiveIndex,
  currentlyReadingSet,
  onClose,
  onSelectBook,
  onToggleCurrentlyReading,
  onToggleSectionBookmark,
  isSectionBookmarked,
  handleActivateItem,
  renderBookThumb,
  setRecentSearchItems,
  onSelectExampleQuery,
}) => {
  const { t, isNonEnglish } = useLanguage();

  const textsToTranslate = React.useMemo(() => {
    if (!isNonEnglish) return [] as string[];
    const list: string[] = [];
    for (const entry of visibleEmptyRecentItems) {
      if (entry.kind === 'book-reading') {
        if (entry.book.novel.title) list.push(entry.book.novel.title);
        if (entry.book.locationText) list.push(entry.book.locationText);
      } else {
        if (entry.selection.title) list.push(entry.selection.title);
        if (entry.selection.subtitle) list.push(entry.selection.subtitle);
        if (entry.selection.snippet) list.push(entry.selection.snippet);
      }
    }
    return list;
  }, [isNonEnglish, visibleEmptyRecentItems]);

  const tr = useTranslatedTexts(textsToTranslate, { enabled: isNonEnglish });

  if (activeEmptyRecentItems.length > 0) {
    return (
      <div className="space-y-4">
        <section aria-label={getLocalizedEmptyTabHeading(activeTab, t)} className="space-y-2">
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
              )}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{getLocalizedEmptyTabHeading(activeTab, t)}</span>
            </h3>
            {activeEmptyRecentItems.some(
              (item) => item.kind === 'search-selection' && item.removable,
            ) && (
              <button
                type="button"
                onClick={() => {
                  clearRecentSearchItems(activeUserId);
                  setRecentSearchItems([]);
                }}
                className={cn(
                  'text-[11px] font-sans cursor-pointer transition-colors hover:underline underline-offset-2',
                  isDarkMode
                    ? 'text-[#8e8477] hover:text-[#cfc6b9]'
                    : 'text-[#776d61] hover:text-[#2e2822]',
                )}
              >
                {t('clearSearches')}
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {visibleEmptyRecentItems.map((entry) => {
              const idx = indexByKey.get(entry.key) ?? -1;
              const isActive = idx === activeIndex;

              if (entry.kind === 'book-reading') {
                const recent = entry.book;
                return (
                  <div
                    key={entry.key}
                    data-result-index={idx}
                    onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                    className={cn(
                      'w-full rounded-lg border px-2.5 py-2 transition-colors flex items-center justify-between gap-2.5 group',
                      isActive
                        ? isDarkMode
                          ? 'bg-[#211c17] border-amber-500/45'
                          : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
                        : isDarkMode
                          ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
                          : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectBook(recent.novel.id);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
                      title={`Open ${recent.novel.title}`}
                    >
                      {renderBookThumb(recent.novel.id)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span
                            className={cn(
                              'font-serif font-semibold text-sm leading-snug truncate',
                              isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                            )}
                          >
                            {tr(recent.novel.title)}
                          </span>
                          {entry.isLatestRead && (
                            <span
                              className={cn(
                                'text-[10px] font-sans uppercase tracking-wider font-semibold shrink-0',
                                isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                              )}
                            >
                              {t('latestRead')}
                            </span>
                          )}
                        </div>
                        <div
                          className={cn(
                            'text-[11px] font-sans truncate mt-0.5 tabular-nums',
                            isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
                          )}
                        >
                          {recent.locationText
                            ? `${tr(recent.locationText)} · `
                            : `${recent.novel.author} · `}
                          {formatRecentTimestamp(entry.sortTs)}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div
                            className={cn(
                              'flex-1 max-w-[84px] h-1 rounded-full overflow-hidden',
                              isDarkMode ? 'bg-[#2a241e]' : 'bg-[#e6dfd5]',
                            )}
                          >
                            <div
                              className="h-full rounded-full bg-amber-500 transition-all duration-300"
                              style={{ width: `${recent.percent}%` }}
                            />
                          </div>
                          <span
                            className={cn(
                              'text-[10px] font-sans font-medium tabular-nums',
                              isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
                            )}
                          >
                            {recent.percent}%
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onToggleCurrentlyReading &&
                        (() => {
                          const isCurrentlyReading = currentlyReadingSet.has(recent.novel.id);
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleCurrentlyReading(recent.novel.id);
                              }}
                              aria-label={
                                isCurrentlyReading
                                  ? `Remove ${recent.novel.title} from Currently Reading`
                                  : `Add ${recent.novel.title} to Currently Reading`
                              }
                              aria-pressed={isCurrentlyReading}
                              title={
                                isCurrentlyReading
                                  ? 'Currently Reading (click to remove)'
                                  : 'Set as Currently Reading'
                              }
                              className={cn(
                                'h-7 w-7 rounded-md inline-flex items-center justify-center border transition-colors cursor-pointer shrink-0',
                                isCurrentlyReading
                                  ? isDarkMode
                                    ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                                    : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                                  : isDarkMode
                                    ? 'text-[#968c7f] border-transparent hover:text-[#f2ece4] hover:bg-[#2a241e] hover:border-[#3b332b]'
                                    : 'text-[#776d61] border-transparent hover:text-[#1c1814] hover:bg-[#efeae2] hover:border-[#dfd7cb]',
                              )}
                            >
                              {isCurrentlyReading ? (
                                <BookOpenCheck className="w-3.5 h-3.5" />
                              ) : (
                                <BookOpen className="w-3.5 h-3.5" />
                              )}
                            </button>
                          );
                        })()}
                      <button
                        type="button"
                        onClick={() =>
                          handleActivateItem({
                            type: 'recent',
                            key: entry.key,
                            item: recent,
                          })
                        }
                        className="h-7 px-2.5 text-[11px] font-sans font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                        <span>{recent.readPages > 0 ? t('continueReading') : t('openLabel')}</span>
                      </button>
                    </div>
                  </div>
                );
              }

              const sel = entry.selection;
              const kindLabel = getLocalizedRecentKindLabel(sel.kind, t);
              const renderLeadingVisual = () => {
                if (sel.kind === 'book') {
                  return renderBookThumb(sel.novelId);
                }
                if (sel.kind === 'character') {
                  return (
                    <CharacterSearchAvatar
                      novelId={sel.novelId}
                      characterId={sel.characterId}
                      name={sel.title}
                      color={sel.color}
                      isDarkMode={isDarkMode}
                      size="sm"
                    />
                  );
                }
                if (sel.kind === 'highlight') {
                  return (
                    <div
                      className={cn(
                        'w-7 h-7 rounded-md shrink-0 flex items-center justify-center border',
                        isDarkMode
                          ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                          : 'bg-[#d5bb90] border-amber-200 text-amber-800',
                      )}
                      aria-hidden="true"
                    >
                      <Highlighter className="w-3.5 h-3.5" />
                    </div>
                  );
                }
                if (sel.kind === 'bookmark') {
                  return (
                    <div
                      className={cn(
                        'w-7 h-7 rounded-md shrink-0 flex items-center justify-center border',
                        isDarkMode
                          ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                          : 'bg-sky-50 border-sky-200 text-sky-800',
                      )}
                      aria-hidden="true"
                    >
                      <BookmarkIcon className="w-3.5 h-3.5" />
                    </div>
                  );
                }
                if (sel.kind === 'chat') {
                  return (
                    <div
                      className={cn(
                        'w-7 h-7 rounded-md shrink-0 flex items-center justify-center border',
                        isDarkMode
                          ? 'bg-violet-500/15 border-violet-400/30 text-violet-300'
                          : 'bg-violet-50 border-violet-200 text-violet-800',
                      )}
                      aria-hidden="true"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </div>
                  );
                }
                const IconComp =
                  sel.kind === 'chapter'
                    ? BookMarked
                    : sel.kind === 'scene'
                      ? Clapperboard
                      : FileText;
                return (
                  <div
                    className={cn(
                      'w-7 h-7 rounded-md shrink-0 flex items-center justify-center border',
                      isDarkMode
                        ? 'bg-[#231e19] border-[#332c25] text-[#c7bdb0]'
                        : 'bg-[#f4efe7] border-[#e2d9cc] text-[#5c5348]',
                    )}
                    aria-hidden="true"
                  >
                    <IconComp className="w-3.5 h-3.5" />
                  </div>
                );
              };

              return (
                <div
                  key={entry.key}
                  data-result-index={idx}
                  onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                  className={cn(
                    'w-full rounded-lg border px-2.5 py-2 transition-colors flex items-center justify-between gap-2 group',
                    isActive
                      ? isDarkMode
                        ? 'bg-[#211c17] border-amber-500/45'
                        : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
                      : isDarkMode
                        ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
                        : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() =>
                      handleActivateItem({
                        type: 'recentSearch',
                        key: entry.key,
                        item: sel,
                      })
                    }
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
                  >
                    {renderLeadingVisual()}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span
                          className={cn(
                            'font-serif font-semibold text-sm leading-snug truncate',
                            isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                          )}
                        >
                          {tr(sel.title)}
                        </span>
                        <span
                          className={cn(
                            'text-[10px] font-sans uppercase tracking-wider shrink-0',
                            isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
                          )}
                        >
                          {kindLabel}
                        </span>
                      </div>
                      <div
                        className={cn(
                          'text-[11px] font-sans truncate mt-0.5 tabular-nums',
                          isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
                        )}
                      >
                        {sel.subtitle ? `${tr(sel.subtitle)} · ` : ''}
                        {formatRecentTimestamp(sel.selectedAt)}
                      </div>
                      {sel.snippet && (
                        <p
                          className={cn(
                            'text-xs font-sans truncate mt-0.5',
                            isDarkMode ? 'text-[#b5aa9d]' : 'text-[#4c443b]',
                          )}
                        >
                          {tr(sel.snippet)}
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {sel.kind === 'book' &&
                      onToggleCurrentlyReading &&
                      (() => {
                        const isCurrentlyReading = currentlyReadingSet.has(sel.novelId);
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCurrentlyReading(sel.novelId);
                            }}
                            aria-label={
                              isCurrentlyReading
                                ? `Remove ${sel.title} from Currently Reading`
                                : `Add ${sel.title} to Currently Reading`
                            }
                            aria-pressed={isCurrentlyReading}
                            title={
                              isCurrentlyReading
                                ? 'Currently Reading (click to remove)'
                                : 'Set as Currently Reading'
                            }
                            className={cn(
                              'p-1 rounded-md border transition-colors cursor-pointer',
                              isCurrentlyReading
                                ? isDarkMode
                                  ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                                  : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                                : isDarkMode
                                  ? 'text-[#8e8477] border-transparent hover:text-[#ece6dd] hover:bg-[#2a241e]'
                                  : 'text-[#776d61] border-transparent hover:text-[#1c1814] hover:bg-[#efeae2]',
                            )}
                          >
                            {isCurrentlyReading ? (
                              <BookOpenCheck className="w-3.5 h-3.5" />
                            ) : (
                              <BookOpen className="w-3.5 h-3.5" />
                            )}
                          </button>
                        );
                      })()}
                    {(sel.kind === 'chapter' || sel.kind === 'scene') &&
                      sel.jumpTarget &&
                      onToggleSectionBookmark &&
                      (() => {
                        const jt = sel.jumpTarget;
                        const targetSceneIdx = sel.kind === 'chapter' ? 0 : jt.sceneIndex;
                        const isBookmarked = isSectionBookmarked(
                          jt.novelId,
                          jt.version,
                          jt.chapterIndex,
                          targetSceneIdx,
                        );
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onToggleSectionBookmark({
                                kind: sel.kind as 'chapter' | 'scene',
                                novelId: jt.novelId,
                                version: jt.version,
                                chapterIndex: jt.chapterIndex,
                                chapterNumber: jt.chapterIndex + 1,
                                chapterTitle: jt.chapterTitle,
                                sceneIndex: targetSceneIdx,
                                sceneTitle:
                                  sel.kind === 'scene'
                                    ? jt.sceneTitle || sel.title
                                    : '',
                              });
                            }}
                            aria-label={
                              isBookmarked
                                ? `Remove bookmark for ${sel.title}`
                                : `Bookmark ${sel.kind === 'chapter' ? 'chapter' : 'scene'} ${sel.title}`
                            }
                            aria-pressed={isBookmarked}
                            title={
                              isBookmarked
                                ? 'Remove bookmark'
                                : sel.kind === 'chapter'
                                  ? 'Bookmark chapter'
                                  : 'Bookmark scene'
                            }
                            className={cn(
                              'p-1 rounded-md border transition-colors cursor-pointer',
                              isBookmarked
                                ? isDarkMode
                                  ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                                  : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                                : isDarkMode
                                  ? 'text-[#8e8477] border-transparent hover:text-[#ece6dd] hover:bg-[#2a241e]'
                                  : 'text-[#776d61] border-transparent hover:text-[#1c1814] hover:bg-[#efeae2]',
                            )}
                          >
                            <BookmarkIcon
                              className={cn('w-3.5 h-3.5', isBookmarked && 'fill-current')}
                            />
                          </button>
                        );
                      })()}
                    {entry.removable && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRecentSearchItems(removeRecentSearchItem(sel.id, activeUserId));
                        }}
                        aria-label={`Remove ${sel.title} from recent searches`}
                        title="Remove from recent"
                        className={cn(
                          'p-1 rounded transition-opacity cursor-pointer opacity-0 group-hover:opacity-80 hover:!opacity-100 focus:opacity-100',
                          isDarkMode
                            ? 'text-[#8e8477] hover:text-[#ece6dd] hover:bg-[#2a241e]'
                            : 'text-[#776d61] hover:text-[#1c1814] hover:bg-[#efeae2]',
                        )}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <ArrowRight
                      className={cn(
                        'w-3.5 h-3.5 shrink-0 transition-transform',
                        isActive
                          ? isDarkMode
                            ? 'text-amber-300 translate-x-0.5'
                            : 'text-amber-800 translate-x-0.5'
                          : 'opacity-0 group-hover:opacity-60',
                      )}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {isMobileViewport ? (
            hasMoreMobileRecents ? (
              <div
                ref={recentLoadMoreSentinelRef}
                onClick={loadMoreMobileRecents}
                className={cn(
                  'w-full flex items-center justify-center gap-2 py-2.5 px-3 text-[11px] font-sans cursor-pointer select-none',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#6e6459]',
                )}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin opacity-70" />
                <span>Loading more recents ({hiddenRecentCount} more)…</span>
              </div>
            ) : (
              activeEmptyRecentItems.length > MOBILE_RECENT_INITIAL_BATCH && (
                <div
                  className={cn(
                    'w-full text-center py-1.5 text-[11px] font-sans',
                    isDarkMode ? 'text-[#7f7568]' : 'text-[#7b7063]',
                  )}
                >
                  Showing all {activeEmptyRecentItems.length} recent items
                </div>
              )
            )
          ) : (
            activeEmptyRecentItems.length > INITIAL_VISIBLE_RECENT_ROWS && (
              <button
                type="button"
                onClick={() => setShowAllRecents((prev) => !prev)}
                className={cn(
                  'w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border text-[12px] font-sans font-medium transition-colors cursor-pointer',
                  isDarkMode
                    ? 'border-[#2d261e] bg-[#1a1612]/70 text-[#bfb5a7] hover:bg-[#231d17] hover:text-[#f0e8dc] hover:border-[#3d342a]'
                    : 'border-[#e6dfd4] bg-[#f8f5ef] text-[#5e5448] hover:bg-[#efe9de] hover:text-[#231e19] hover:border-[#d6ccbe]',
                )}
              >
                {showAllRecents ? (
                  <>
                    <span>{t('showLess')}</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>{t('showMore')} ({hiddenRecentCount})</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )
          )}
        </section>

        <div
          className={cn(
            'pt-3 border-t space-y-2',
            isDarkMode ? 'border-[#26201a]' : 'border-[#eae3d9]',
          )}
        >
          <p
            className={cn(
              'text-[11px] font-sans',
              isDarkMode ? 'text-[#8f8578]' : 'text-[#756b5f]',
            )}
          >
            {activeTab === 'all' ? (
              <>
                {t('trySearchingFor')}:{' '}
                {getLocalizedSearchTabPlaceholder('all', t)}
              </>
            ) : (
              getLocalizedSearchTabPlaceholder(activeTab, t)
            )}
          </p>
          {EXAMPLE_QUERIES_BY_TAB[activeTab].length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {EXAMPLE_QUERIES_BY_TAB[activeTab].map((example) => (
                <button
                  key={example.label}
                  type="button"
                  onClick={() => onSelectExampleQuery(example.query)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-serif border transition-colors cursor-pointer inline-flex items-center gap-1.5',
                    isDarkMode
                      ? 'bg-[#1c1814] border-[#2e2822] text-[#d6cdc0] hover:border-amber-500/40 hover:text-amber-200'
                      : 'bg-[#decaa9] border-[#ad9168] text-[#3a332b] hover:border-amber-700/40 hover:text-amber-900',
                  )}
                >
                  <span>{example.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="py-10 px-4 text-center max-w-lg mx-auto">
      <p
        className={cn(
          'font-serif text-base mb-1.5',
          isDarkMode ? 'text-[#e5ddd2]' : 'text-[#29231d]',
        )}
      >
        {getLocalizedEmptyTabDescription(activeTab, t)}
      </p>
      <p
        className={cn(
          'text-xs font-sans leading-relaxed mb-5',
          isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
        )}
      >
        {activeTab === 'all' || activeTab === 'text' ? (
          getLocalizedSearchTabPlaceholder(activeTab, t)
        ) : (
          t('resultsScopedTo', { scope: getLocalizedSearchTabLabel(activeTab, t) })
        )}
      </p>

      {EXAMPLE_QUERIES_BY_TAB[activeTab].length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {EXAMPLE_QUERIES_BY_TAB[activeTab].map((example) => (
            <button
              key={example.label}
              type="button"
              onClick={() => onSelectExampleQuery(example.query)}
              className={cn(
                'px-2.5 py-1.5 rounded-md text-xs font-serif border transition-colors cursor-pointer inline-flex items-center gap-1.5',
                isDarkMode
                  ? 'bg-[#1c1814] border-[#2e2822] text-[#d6cdc0] hover:border-amber-500/40 hover:text-amber-200'
                  : 'bg-[#decaa9] border-[#ad9168] text-[#3a332b] hover:border-amber-700/40 hover:text-amber-900',
              )}
            >
              <span>{example.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
