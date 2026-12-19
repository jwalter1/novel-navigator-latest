import React from 'react';
import {
  ArrowRight,
  BookMarked,
  Bookmark as BookmarkIcon,
  BookOpen,
  BookOpenCheck,
  Clapperboard,
  FileText,
  Highlighter,
  Loader2,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { BookVersion, NovelMetadata } from '../../types';
import type { PersonalChatMatch, PersonalSavedMatch } from '../../lib/personalLibrarySearch';
import type { SearchCategoryId } from '../../lib/searchRelevance';
import {
  getLocalizedCharacterFieldLabel,
  getLocalizedSearchTabLabel,
  renderMarkedSnippet,
  renderPlainHighlight,
  stripSearchHighlightMarkup,
  type FlatNavItem,
  type LibraryCharacterResultItem,
  type LibrarySearchResultItem,
  type LibrarySectionBookmarkTarget,
  type LibrarySectionResultItem,
  type SearchModeOption,
  type UnifiedSearchTab,
} from '../../lib/librarySearchHelpers';
import { CharacterSearchAvatar } from './CharacterSearchAvatar';
import { useLanguage } from '../../contexts/LanguageContext';
import { useTranslatedTexts } from '../../hooks/useTranslatedTexts';

export interface SearchResultsSectionsProps {
  isDarkMode: boolean;
  activeTab: UnifiedSearchTab;
  query: string;
  highlightQuery: string;
  selectedAuthor: string;
  selectedNovelId: string;
  skipAutoCorrectForQuery: string | null;
  activePassageMode: SearchModeOption;
  isLoading: boolean;
  isLoadingMore: boolean;
  indexByKey: Map<string, number>;
  activeIndex: number;
  setActiveIndex: React.Dispatch<React.SetStateAction<number>>;
  currentlyReadingSet: Set<string>;
  onToggleCurrentlyReading?: (novelId: string) => void;
  onToggleSectionBookmark?: (target: LibrarySectionBookmarkTarget) => Promise<void> | void;
  isSectionBookmarked: (
    novelId: string,
    version: BookVersion,
    chapterIndex: number,
    sceneIndex: number,
  ) => boolean;
  handleActivateItem: (item: FlatNavItem) => void;
  handleSwitchTab: (tab: UnifiedSearchTab) => void;
  renderBookThumb: (novelId: string) => React.ReactNode;
  topMatchItems: FlatNavItem[];
  categoryOrder: SearchCategoryId[];
  sectionBooks: NovelMetadata[];
  visibleBooks: NovelMetadata[];
  displayTotalBooks: number;
  sectionCharacters: LibraryCharacterResultItem[];
  visibleCharacters: LibraryCharacterResultItem[];
  displayTotalCharacters: number;
  hasMoreCharacters: boolean;
  totalLoadedCharacters: number;
  sectionSaved: PersonalSavedMatch[];
  visibleSaved: PersonalSavedMatch[];
  displayTotalSaved: number;
  sectionChats: PersonalChatMatch[];
  visibleChats: PersonalChatMatch[];
  displayTotalChats: number;
  sectionChapters: LibrarySectionResultItem[];
  visibleChapters: LibrarySectionResultItem[];
  displayTotalChapters: number;
  hasMoreChapters: boolean;
  totalLoadedChapters: number;
  sectionScenes: LibrarySectionResultItem[];
  visibleScenes: LibrarySectionResultItem[];
  displayTotalScenes: number;
  hasMoreScenes: boolean;
  totalLoadedScenes: number;
  sectionPassages: LibrarySearchResultItem[];
  visiblePassages: LibrarySearchResultItem[];
  displayTotalPassages: number;
  totalPassagesCapped: boolean;
  hasMorePassages: boolean;
  totalLoadedPassages: number;
  onLoadMore: (scope: 'characters' | 'chapters' | 'scenes' | 'text', offset: number, mode: SearchModeOption) => void;
}

export const SearchResultsSections: React.FC<SearchResultsSectionsProps> = ({
  isDarkMode,
  activeTab,
  query,
  highlightQuery,
  activePassageMode,
  isLoading,
  isLoadingMore,
  indexByKey,
  activeIndex,
  setActiveIndex,
  currentlyReadingSet,
  onToggleCurrentlyReading,
  onToggleSectionBookmark,
  isSectionBookmarked,
  handleActivateItem,
  handleSwitchTab,
  renderBookThumb,
  topMatchItems,
  categoryOrder,
  sectionBooks,
  visibleBooks,
  displayTotalBooks,
  sectionCharacters,
  visibleCharacters,
  displayTotalCharacters,
  hasMoreCharacters,
  totalLoadedCharacters,
  sectionSaved,
  visibleSaved,
  displayTotalSaved,
  sectionChats,
  visibleChats,
  displayTotalChats,
  sectionChapters,
  visibleChapters,
  displayTotalChapters,
  hasMoreChapters,
  totalLoadedChapters,
  sectionScenes,
  visibleScenes,
  displayTotalScenes,
  hasMoreScenes,
  totalLoadedScenes,
  sectionPassages,
  visiblePassages,
  displayTotalPassages,
  totalPassagesCapped,
  hasMorePassages,
  totalLoadedPassages,
  onLoadMore,
}) => {
  const { t, isNonEnglish } = useLanguage();

  const surfaceTextsToTranslate = React.useMemo(() => {
    if (!isNonEnglish) return [] as string[];
    const list: string[] = [];
    const pushBook = (b: NovelMetadata) => {
      if (b.title) list.push(b.title);
      if (b.description) list.push(b.description);
    };
    const pushChar = (c: LibraryCharacterResultItem) => {
      if (c.bookTitle) list.push(c.bookTitle);
      if (c.snippet) list.push(stripSearchHighlightMarkup(c.snippet));
    };
    const pushSection = (s: LibrarySectionResultItem) => {
      if (s.bookTitle) list.push(s.bookTitle);
      if (s.chapterTitle) list.push(s.chapterTitle);
      const st = s.sceneTitle || s.title;
      if (st) list.push(st);
    };
    const pushPassage = (p: LibrarySearchResultItem) => {
      if (p.bookTitle) list.push(p.bookTitle);
      if (p.chapterTitle) list.push(p.chapterTitle);
      if (p.sceneTitle) list.push(p.sceneTitle);
      if (p.snippet) list.push(stripSearchHighlightMarkup(p.snippet));
      if (p.modernSnippet) list.push(stripSearchHighlightMarkup(p.modernSnippet));
    };
    const pushSaved = (sv: PersonalSavedMatch) => {
      if (sv.bookTitle) list.push(sv.bookTitle);
      if (sv.chapterTitle) list.push(sv.chapterTitle);
      if (sv.sceneTitle) list.push(sv.sceneTitle);
      if (sv.snippet) list.push(stripSearchHighlightMarkup(sv.snippet));
      if (sv.noteSnippet) list.push(stripSearchHighlightMarkup(sv.noteSnippet));
      if (sv.aiInsightSnippet) list.push(stripSearchHighlightMarkup(sv.aiInsightSnippet));
    };
    const pushChat = (chat: PersonalChatMatch) => {
      if (chat.title) list.push(chat.title);
      if (chat.bookTitle) list.push(chat.bookTitle);
      if (chat.chapterTitle) list.push(chat.chapterTitle);
      if (chat.snippet) list.push(stripSearchHighlightMarkup(chat.snippet));
    };

    for (const b of visibleBooks) pushBook(b);
    for (const c of visibleCharacters) pushChar(c);
    for (const sv of visibleSaved) pushSaved(sv);
    for (const chat of visibleChats) pushChat(chat);
    for (const ch of visibleChapters) pushSection(ch);
    for (const sc of visibleScenes) pushSection(sc);
    for (const p of visiblePassages) pushPassage(p);
    for (const entry of topMatchItems) {
      if (entry.type === 'book') pushBook(entry.book);
      else if (entry.type === 'character') pushChar(entry.item);
      else if (entry.type === 'saved') pushSaved(entry.item);
      else if (entry.type === 'chat') pushChat(entry.item);
      else if (entry.type === 'chapter' || entry.type === 'scene') pushSection(entry.item);
      else if (entry.type === 'passage') pushPassage(entry.item);
    }
    return list;
  }, [
    isNonEnglish,
    visibleBooks,
    visibleCharacters,
    visibleSaved,
    visibleChats,
    visibleChapters,
    visibleScenes,
    visiblePassages,
    topMatchItems,
  ]);

  const tr = useTranslatedTexts(surfaceTextsToTranslate, { enabled: isNonEnglish });
  const activeHighlight = isNonEnglish && query.trim() ? `${query} ${highlightQuery}` : highlightQuery;

  const renderBookCard = (book: NovelMetadata) => {
    const key = `book:${book.id}`;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const isCurrentlyReading = currentlyReadingSet.has(book.id);
    return (
      <div
        key={key}
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        className={cn(
          'w-full rounded-lg border p-2.5 transition-colors flex gap-2.5 items-center group',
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
          onClick={() => handleActivateItem({ type: 'book', key, book })}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
        >
          {renderBookThumb(book.id)}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className={cn(
                  'font-serif font-semibold text-sm',
                  isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                )}
              >
                {renderPlainHighlight(tr(book.title), activeHighlight, isDarkMode)}
              </span>
              <span
                className={cn(
                  'text-xs font-sans',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#4e3621]',
                )}
              >
                {renderPlainHighlight(book.author, activeHighlight, isDarkMode)}
                {book.year ? ` · ${book.year}` : ''}
              </span>
            </div>
            {book.description && (
              <p
                className={cn(
                  'text-xs font-sans line-clamp-1 mt-0.5',
                  isDarkMode ? 'text-[#8e8477]' : 'text-[#4e3621]',
                )}
              >
                {tr(book.description)}
              </p>
            )}
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleCurrentlyReading && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCurrentlyReading(book.id);
              }}
              aria-label={
                isCurrentlyReading
                  ? `Remove ${book.title} from Currently Reading`
                  : `Set ${book.title} as Currently Reading`
              }
              aria-pressed={isCurrentlyReading}
              title={
                isCurrentlyReading
                  ? 'Currently Reading (click to remove)'
                  : 'Set as Currently Reading'
              }
              className={cn(
                'h-7 px-2 rounded-md border text-[11px] font-sans font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                isCurrentlyReading
                  ? isDarkMode
                    ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                    : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                  : isDarkMode
                    ? 'text-[#a29789] border-[#332c25] bg-[#1e1a15]/70 hover:text-[#f2ece4] hover:border-[#4b4238] hover:bg-[#2a241e]'
                    : 'text-[#4e3621] border-[#e2d9cc] bg-[#d6bf9b] hover:text-[#1c1814] hover:border-[#cfc4b6] hover:bg-[#efeae2]',
              )}
            >
              {isCurrentlyReading ? (
                <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isCurrentlyReading ? t('reading') : t('currentlyReading')}
              </span>
            </button>
          )}
          <ArrowRight
            className={cn(
              'w-3.5 h-3.5 shrink-0 transition-transform pointer-events-none',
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
  };

  const renderCharacterCard = (char: LibraryCharacterResultItem) => {
    const key = `character:${char.novelId}:${char.characterId}`;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;

    return (
      <button
        key={key}
        type="button"
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        onClick={() => handleActivateItem({ type: 'character', key, item: char })}
        className={cn(
          'w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer flex gap-3 items-start group',
          isActive
            ? isDarkMode
              ? 'bg-[#211c17] border-amber-500/45'
              : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
            : isDarkMode
              ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
              : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
        )}
      >
        <CharacterSearchAvatar
          novelId={char.novelId}
          characterId={char.characterId}
          name={char.name}
          color={char.color}
          isDarkMode={isDarkMode}
          size="md"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
              <span
                className={cn(
                  'font-serif font-semibold text-sm leading-snug',
                  isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                )}
              >
                {renderPlainHighlight(char.name, highlightQuery, isDarkMode)}
              </span>
              {char.isMain && (
                <span
                  className={cn(
                    'text-[10px] font-sans uppercase tracking-wider font-medium',
                    isDarkMode ? 'text-amber-300/80' : 'text-amber-800',
                  )}
                >
                  Main cast
                </span>
              )}
              {char.matchedField !== 'name' && (
                <span
                  className={cn(
                    'text-[10px] font-sans uppercase tracking-wider',
                    isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
                  )}
                >
                  · {getLocalizedCharacterFieldLabel(char.matchedField, t)}
                </span>
              )}
            </div>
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

          <div
            className={cn(
              'text-xs font-sans mt-0.5 truncate',
              isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
            )}
          >
            {tr(char.bookTitle)}
            {char.bookAuthor ? ` · ${char.bookAuthor}` : ''}
          </div>

          {char.snippet && (
            <p
              className={cn(
                'text-xs font-sans leading-relaxed line-clamp-2 mt-1',
                isDarkMode ? 'text-[#cfc6b9]' : 'text-[#3a332b]',
              )}
            >
              {renderPlainHighlight(
                tr(stripSearchHighlightMarkup(char.snippet)),
                activeHighlight,
                isDarkMode,
              )}
            </p>
          )}
        </div>
      </button>
    );
  };

  const renderSavedCard = (sv: PersonalSavedMatch) => {
    const key = sv.id;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const isHighlight = sv.kind === 'highlight';

    return (
      <button
        key={key}
        type="button"
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        onClick={() => handleActivateItem({ type: 'saved', key, item: sv })}
        className={cn(
          'w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer flex gap-3 items-start group',
          isActive
            ? isDarkMode
              ? 'bg-[#211c17] border-amber-500/45'
              : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
            : isDarkMode
              ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
              : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
        )}
      >
        <div
          className={cn(
            'w-7 h-7 rounded-md shrink-0 flex items-center justify-center mt-0.5 border',
            isHighlight
              ? isDarkMode
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                : 'bg-[#d5bb90] border-amber-200 text-amber-800'
              : isDarkMode
                ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                : 'bg-sky-50 border-sky-200 text-sky-800',
          )}
          aria-hidden="true"
        >
          {isHighlight ? (
            <Highlighter className="w-3.5 h-3.5" />
          ) : (
            <BookmarkIcon className="w-3.5 h-3.5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
              <span
                className={cn(
                  'font-serif font-semibold text-sm leading-snug',
                  isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                )}
              >
                {tr(sv.bookTitle)}
              </span>
              <span
                className={cn(
                  'text-[11px] font-sans uppercase tracking-wider',
                  isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
                )}
              >
                {isHighlight
                  ? t('searchKindHighlight')
                  : t('searchKindBookmark')}
              </span>
            </div>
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

          {(sv.chapterTitle || sv.sceneTitle) && (
            <div
              className={cn(
                'text-[11px] font-sans mt-0.5 truncate',
                isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
              )}
            >
              {tr(sv.chapterTitle)}
              {sv.sceneTitle ? ` — ${tr(sv.sceneTitle)}` : ''}
            </div>
          )}

          {sv.snippet && (
            <p
              className={cn(
                'font-serif text-[13px] leading-relaxed line-clamp-2 mt-1',
                isDarkMode ? 'text-[#d8d0c5]' : 'text-[#2e2822]',
              )}
            >
              &ldquo;{renderPlainHighlight(
                tr(stripSearchHighlightMarkup(sv.snippet)),
                activeHighlight,
                isDarkMode,
              )}&rdquo;
            </p>
          )}

          {sv.noteSnippet && (
            <p
              className={cn(
                'font-sans text-xs leading-relaxed mt-1 pl-2.5 border-l-2 line-clamp-2',
                isDarkMode
                  ? 'border-amber-500/40 text-[#c9bfb0]'
                  : 'border-amber-700/35 text-[#4c443b]',
              )}
            >
              <span className="font-medium opacity-80">{t('yourNote')}: </span>
              {renderPlainHighlight(
                tr(stripSearchHighlightMarkup(sv.noteSnippet)),
                activeHighlight,
                isDarkMode,
              )}
            </p>
          )}

          {sv.aiInsightSnippet && (
            <p
              className={cn(
                'font-sans text-xs leading-relaxed mt-1 pl-2.5 border-l-2 line-clamp-2',
                isDarkMode
                  ? 'border-violet-400/35 text-[#b5aa9d]'
                  : 'border-violet-600/30 text-[#574f45]',
              )}
            >
              <span className="font-medium opacity-80">{t('companion')}: </span>
              {renderPlainHighlight(
                tr(stripSearchHighlightMarkup(sv.aiInsightSnippet)),
                activeHighlight,
                isDarkMode,
              )}
            </p>
          )}

          {sv.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
              {sv.tags.slice(0, 5).map((tag) => (
                <span
                  key={tag}
                  className={cn(
                    'text-[11px] font-sans',
                    isDarkMode ? 'text-amber-300/75' : 'text-amber-800/85',
                  )}
                >
                  #{renderPlainHighlight(tag, highlightQuery, isDarkMode)}
                </span>
              ))}
            </div>
          )}
        </div>
      </button>
    );
  };

  const renderChatCard = (chat: PersonalChatMatch) => {
    const key = chat.id;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const roleLabel =
      chat.matchedRole === 'model'
        ? 'Companion'
        : chat.matchedRole === 'user'
          ? 'You'
          : chat.matchedRole === 'context'
            ? 'Passage'
            : null;

    return (
      <button
        key={key}
        type="button"
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        onClick={() => handleActivateItem({ type: 'chat', key, item: chat })}
        className={cn(
          'w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer flex gap-3 items-start group',
          isActive
            ? isDarkMode
              ? 'bg-[#211c17] border-amber-500/45'
              : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
            : isDarkMode
              ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
              : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
        )}
      >
        <div
          className={cn(
            'w-7 h-7 rounded-md shrink-0 flex items-center justify-center mt-0.5 border',
            isDarkMode
              ? 'bg-violet-500/15 border-violet-400/30 text-violet-300'
              : 'bg-violet-50 border-violet-200 text-violet-800',
          )}
          aria-hidden="true"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={cn(
                'font-serif font-semibold text-sm leading-snug truncate',
                isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
              )}
            >
              {renderPlainHighlight(tr(chat.title), activeHighlight, isDarkMode)}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={cn(
                  'text-[11px] font-sans tabular-nums',
                  isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
                )}
              >
                {chat.messageCount} {chat.messageCount === 1 ? 'msg' : 'msgs'}
              </span>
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

          <div
            className={cn(
              'text-[11px] font-sans mt-0.5 truncate',
              isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
            )}
          >
            {tr(chat.bookTitle)}
            {chat.chapterTitle ? ` · ${tr(chat.chapterTitle)}` : ''}
          </div>

          {chat.snippet && (
            <p
              className={cn(
                'text-xs font-sans leading-relaxed line-clamp-2 mt-1',
                isDarkMode ? 'text-[#cfc6b9]' : 'text-[#3a332b]',
              )}
            >
              {roleLabel && (
                <span
                  className={cn(
                    'font-medium mr-1',
                    isDarkMode ? 'text-violet-300/90' : 'text-violet-800',
                  )}
                >
                  {roleLabel}:
                </span>
              )}
              {renderPlainHighlight(
                tr(stripSearchHighlightMarkup(chat.snippet)),
                activeHighlight,
                isDarkMode,
              )}
            </p>
          )}
        </div>
      </button>
    );
  };

  const renderChapterCard = (ch: LibrarySectionResultItem) => {
    const key = `chapter:${ch.id}`;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const isBookmarked = isSectionBookmarked(ch.novelId, ch.version, ch.chapterIndex, 0);
    return (
      <div
        key={key}
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        className={cn(
          'w-full rounded-lg border px-3 py-2.5 transition-colors flex items-center justify-between gap-2.5 group',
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
          onClick={() => handleActivateItem({ type: 'chapter', key, item: ch })}
          className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
        >
          <div className="flex items-baseline gap-2 flex-wrap">
            <span
              className={cn(
                'text-[11px] font-sans font-medium tabular-nums shrink-0',
                isDarkMode ? 'text-amber-300/80' : 'text-amber-800',
              )}
            >
              Ch. {ch.chapterNumber}
            </span>
            <span
              className={cn(
                'font-serif font-semibold text-sm',
                isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
              )}
            >
              {renderPlainHighlight(tr(ch.chapterTitle), activeHighlight, isDarkMode)}
            </span>
          </div>
          <div
            className={cn(
              'text-xs font-sans mt-0.5 truncate',
              isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
            )}
          >
            {tr(ch.bookTitle)} · {ch.bookAuthor}
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleSectionBookmark && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onToggleSectionBookmark({
                  kind: 'chapter',
                  novelId: ch.novelId,
                  version: ch.version,
                  chapterIndex: ch.chapterIndex,
                  chapterNumber: ch.chapterNumber,
                  chapterTitle: ch.chapterTitle,
                  sceneIndex: 0,
                  sceneTitle: '',
                });
              }}
              aria-label={
                isBookmarked
                  ? `Remove bookmark for Chapter ${ch.chapterNumber}: ${ch.chapterTitle}`
                  : `Bookmark Chapter ${ch.chapterNumber}: ${ch.chapterTitle}`
              }
              aria-pressed={isBookmarked}
              title={isBookmarked ? 'Remove bookmark' : 'Bookmark chapter'}
              className={cn(
                'h-7 px-2 rounded-md border text-[11px] font-sans font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                isBookmarked
                  ? isDarkMode
                    ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                    : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                  : isDarkMode
                    ? 'text-[#a29789] border-[#332c25] bg-[#1e1a15]/70 hover:text-[#f2ece4] hover:border-[#4b4238] hover:bg-[#2a241e]'
                    : 'text-[#4e3621] border-[#e2d9cc] bg-[#d6bf9b] hover:text-[#1c1814] hover:border-[#cfc4b6] hover:bg-[#efeae2]',
              )}
            >
              <BookmarkIcon
                className={cn('w-3.5 h-3.5 shrink-0', isBookmarked && 'fill-current')}
              />
              <span className="hidden sm:inline">
                {isBookmarked ? t('saved') : t('bookmark')}
              </span>
            </button>
          )}
          <ArrowRight
            className={cn(
              'w-3.5 h-3.5 shrink-0 transition-transform pointer-events-none',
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
  };

  const renderSceneCard = (sc: LibrarySectionResultItem) => {
    const key = `scene:${sc.id}`;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const isBookmarked = isSectionBookmarked(sc.novelId, sc.version, sc.chapterIndex, sc.sceneIndex);
    const sceneDisplayTitle = sc.sceneTitle || sc.title;
    return (
      <div
        key={key}
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        className={cn(
          'w-full rounded-lg border px-3 py-2.5 transition-colors flex items-center justify-between gap-2.5 group',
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
          onClick={() => handleActivateItem({ type: 'scene', key, item: sc })}
          className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
        >
          <div
            className={cn(
              'font-serif font-semibold text-sm',
              isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
            )}
          >
            {renderPlainHighlight(tr(sceneDisplayTitle), activeHighlight, isDarkMode)}
          </div>
          <div
            className={cn(
              'text-xs font-sans mt-0.5 truncate',
              isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
            )}
          >
            {tr(sc.bookTitle)} · Ch. {sc.chapterNumber}
            {sc.chapterTitle ? ` (${tr(sc.chapterTitle)})` : ''}
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleSectionBookmark && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onToggleSectionBookmark({
                  kind: 'scene',
                  novelId: sc.novelId,
                  version: sc.version,
                  chapterIndex: sc.chapterIndex,
                  chapterNumber: sc.chapterNumber,
                  chapterTitle: sc.chapterTitle,
                  sceneIndex: sc.sceneIndex,
                  sceneTitle: sceneDisplayTitle,
                });
              }}
              aria-label={
                isBookmarked
                  ? `Remove bookmark for scene ${sceneDisplayTitle}`
                  : `Bookmark scene ${sceneDisplayTitle}`
              }
              aria-pressed={isBookmarked}
              title={isBookmarked ? 'Remove bookmark' : 'Bookmark scene'}
              className={cn(
                'h-7 px-2 rounded-md border text-[11px] font-sans font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                isBookmarked
                  ? isDarkMode
                    ? 'text-amber-300 bg-amber-500/15 border-amber-500/35 hover:bg-amber-500/25'
                    : 'text-amber-800 bg-amber-100/90 border-amber-300 hover:bg-amber-200/80'
                  : isDarkMode
                    ? 'text-[#a29789] border-[#332c25] bg-[#1e1a15]/70 hover:text-[#f2ece4] hover:border-[#4b4238] hover:bg-[#2a241e]'
                    : 'text-[#4e3621] border-[#e2d9cc] bg-[#d6bf9b] hover:text-[#1c1814] hover:border-[#cfc4b6] hover:bg-[#efeae2]',
              )}
            >
              <BookmarkIcon
                className={cn('w-3.5 h-3.5 shrink-0', isBookmarked && 'fill-current')}
              />
              <span className="hidden sm:inline">
                {isBookmarked ? t('saved') : t('bookmark')}
              </span>
            </button>
          )}
          <ArrowRight
            className={cn(
              'w-3.5 h-3.5 shrink-0 transition-transform pointer-events-none',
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
  };

  const renderPassageCard = (item: LibrarySearchResultItem) => {
    const key = `passage:${item.novelId}:${item.id}`;
    const idx = indexByKey.get(key) ?? -1;
    const isActive = idx === activeIndex;
    const snippetHasHit = item.snippet.includes('[[H]]');
    const showModern =
      !snippetHasHit && item.modernSnippet && item.modernSnippet.includes('[[H]]');

    return (
      <button
        key={key}
        type="button"
        data-result-index={idx}
        onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
        onClick={() => handleActivateItem({ type: 'passage', key, item })}
        className={cn(
          'w-full text-left rounded-lg border p-3 transition-colors cursor-pointer flex gap-3 items-start group',
          isActive
            ? isDarkMode
              ? 'bg-[#211c17] border-amber-500/45'
              : 'bg-[#decaa9] border-amber-700/45 shadow-sm'
            : isDarkMode
              ? 'bg-[#191511] border-[#29231d] hover:border-[#3b332b]'
              : 'bg-[#decaa9]/80 border-[#e7e0d6] hover:border-[#cfc4b6]',
        )}
      >
        {renderBookThumb(item.novelId)}

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
              <span
                className={cn(
                  'font-serif font-semibold text-sm leading-snug',
                  isDarkMode ? 'text-[#f2ece4]' : 'text-[#1c1814]',
                )}
              >
                {tr(item.bookTitle)}
              </span>
              <span
                className={cn(
                  'text-xs font-sans truncate',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#4e3621]',
                )}
              >
                {item.bookAuthor}
                {item.bookYear ? ` · ${item.bookYear}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(item.matchSource === 'semantic' || item.matchSource === 'hybrid') && (
                <span
                  className={cn(
                    'text-[10px] font-sans tracking-wide uppercase',
                    isDarkMode ? 'text-amber-300/75' : 'text-amber-800/80',
                  )}
                >
                  {item.matchSource === 'hybrid' ? t('hybridMatch') : t('semanticMatch')}
                </span>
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

          <div
            className={cn(
              'text-[11px] font-sans mt-0.5 mb-1.5 truncate',
              isDarkMode ? 'text-[#8e8477]' : 'text-[#776d61]',
            )}
          >
            Ch. {item.chapterNumber}
            {item.chapterTitle ? ` · ${tr(item.chapterTitle)}` : ''}
            {item.sceneTitle ? ` — ${tr(item.sceneTitle)}` : ''}
            {item.speakerName ? ` · ${item.speakerName}` : ''}
          </div>

          <p
            className={cn(
              'font-serif text-[13px] leading-relaxed',
              isDarkMode ? 'text-[#d8d0c5]' : 'text-[#2e2822]',
            )}
          >
            {(() => {
              if (isNonEnglish) {
                const plain = stripSearchHighlightMarkup(item.snippet);
                const translated = tr(plain);
                if (translated && translated !== plain) {
                  return renderPlainHighlight(translated, activeHighlight, isDarkMode);
                }
                return renderPlainHighlight(plain, activeHighlight, isDarkMode);
              }
              return snippetHasHit
                ? renderMarkedSnippet(item.snippet, isDarkMode, highlightQuery)
                : renderPlainHighlight(item.snippet, highlightQuery, isDarkMode);
            })()}
          </p>

          {showModern && item.modernSnippet && (
            <p
              className={cn(
                'font-sans text-xs leading-relaxed mt-1.5 pl-2.5 border-l-2',
                isDarkMode
                  ? 'border-amber-500/35 text-[#a99f91]'
                  : 'border-amber-700/30 text-[#5f564b]',
              )}
            >
              {t('modernLabel')}:{' '}
              {isNonEnglish
                ? renderPlainHighlight(
                    tr(stripSearchHighlightMarkup(item.modernSnippet)),
                    activeHighlight,
                    isDarkMode,
                  )
                : renderMarkedSnippet(item.modernSnippet, isDarkMode, highlightQuery)}
            </p>
          )}
        </div>
      </button>
    );
  };

  const getTopMatchCategoryLabel = (entry: FlatNavItem): string => {
    if (entry.type === 'book') return t('searchKindBook');
    if (entry.type === 'character') return t('searchKindCharacter');
    if (entry.type === 'saved') {
      return entry.item.kind === 'highlight' ? t('searchKindHighlight') : t('searchKindBookmark');
    }
    if (entry.type === 'chat') return t('searchKindCompanion');
    if (entry.type === 'chapter') return t('searchKindChapter');
    if (entry.type === 'scene') return t('searchKindScene');
    return t('searchTabFullText');
  };

  const renderTopMatchCard = (entry: FlatNavItem) => {
    if (entry.type === 'book') return renderBookCard(entry.book);
    if (entry.type === 'character') return renderCharacterCard(entry.item);
    if (entry.type === 'saved') return renderSavedCard(entry.item);
    if (entry.type === 'chat') return renderChatCard(entry.item);
    if (entry.type === 'chapter') return renderChapterCard(entry.item);
    if (entry.type === 'scene') return renderSceneCard(entry.item);
    if (entry.type === 'passage') return renderPassageCard(entry.item);
    return null;
  };

  const renderCategorySection = (category: SearchCategoryId) => {
    if (category === 'books') {
      if (sectionBooks.length === 0) return null;
      return (
        <section key="section-books" aria-label="Matching books" className="space-y-2">
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{t('booksLabel')}</span>
              <span className="tabular-nums opacity-75">({displayTotalBooks})</span>
            </h3>
            {activeTab === 'all' && displayTotalBooks > visibleBooks.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('books')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalBooks })}
              </button>
            )}
          </div>
          <div className="space-y-1.5">{sectionBooks.map(renderBookCard)}</div>
        </section>
      );
    }

    if (category === 'characters') {
      if (sectionCharacters.length === 0) return null;
      return (
        <section
          key="section-characters"
          aria-label="Matching character profiles"
          className="space-y-2"
        >
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{getLocalizedSearchTabLabel('characters', t)}</span>
              <span className="tabular-nums opacity-75">
                ({displayTotalCharacters.toLocaleString()})
              </span>
            </h3>
            {activeTab === 'all' && displayTotalCharacters > visibleCharacters.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('characters')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalCharacters.toLocaleString() })}
              </button>
            )}
          </div>

          <div className="space-y-1.5">{sectionCharacters.map(renderCharacterCard)}</div>

          {activeTab === 'characters' && hasMoreCharacters && !isLoading && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => onLoadMore('characters', totalLoadedCharacters, 'keyword')}
                className={cn(
                  'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-sans font-medium border transition-colors cursor-pointer disabled:opacity-50',
                  isDarkMode
                    ? 'bg-[#1c1814] border-[#332c25] text-[#ece6dd] hover:border-amber-500/45'
                    : 'bg-[#decaa9] border-[#dcd3c6] text-[#1c1814] hover:border-amber-700/45',
                )}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading more characters...</span>
                  </>
                ) : (
                  <span>{t('loadMoreResults')}</span>
                )}
              </button>
            </div>
          )}
        </section>
      );
    }

    if (category === 'saved') {
      if (sectionSaved.length === 0) return null;
      return (
        <section
          key="section-saved"
          aria-label="Matching highlights and bookmarks"
          className="space-y-2"
        >
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span>{t('highlightsAndBookmarks')}</span>
              <span className="tabular-nums opacity-75">
                ({displayTotalSaved.toLocaleString()})
              </span>
            </h3>
            {activeTab === 'all' && displayTotalSaved > visibleSaved.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('saved')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalSaved.toLocaleString() })}
              </button>
            )}
          </div>
          <div className="space-y-1.5">{sectionSaved.map(renderSavedCard)}</div>
        </section>
      );
    }

    if (category === 'companion') {
      if (sectionChats.length === 0) return null;
      return (
        <section
          key="section-companion"
          aria-label="Matching AI Companion conversations"
          className="space-y-2"
        >
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{t('searchKindCompanion')}</span>
              <span className="tabular-nums opacity-75">
                ({displayTotalChats.toLocaleString()})
              </span>
            </h3>
            {activeTab === 'all' && displayTotalChats > visibleChats.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('companion')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalChats.toLocaleString() })}
              </button>
            )}
          </div>
          <div className="space-y-1.5">{sectionChats.map(renderChatCard)}</div>
        </section>
      );
    }

    if (category === 'chapters') {
      if (sectionChapters.length === 0) return null;
      return (
        <section key="section-chapters" aria-label="Matching chapters" className="space-y-2">
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <BookMarked className="w-3.5 h-3.5" />
              <span>{getLocalizedSearchTabLabel('chapters', t)}</span>
              <span className="tabular-nums opacity-75">
                ({displayTotalChapters.toLocaleString()})
              </span>
            </h3>
            {activeTab === 'all' && displayTotalChapters > visibleChapters.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('chapters')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalChapters.toLocaleString() })}
              </button>
            )}
          </div>

          <div className="space-y-1.5">{sectionChapters.map(renderChapterCard)}</div>

          {activeTab === 'chapters' && hasMoreChapters && !isLoading && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => onLoadMore('chapters', totalLoadedChapters, 'keyword')}
                className={cn(
                  'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-sans font-medium border transition-colors cursor-pointer disabled:opacity-50',
                  isDarkMode
                    ? 'bg-[#1c1814] border-[#332c25] text-[#ece6dd] hover:border-amber-500/45'
                    : 'bg-[#decaa9] border-[#dcd3c6] text-[#1c1814] hover:border-amber-700/45',
                )}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading more chapters...</span>
                  </>
                ) : (
                  <span>{t('loadMoreResults')}</span>
                )}
              </button>
            </div>
          )}
        </section>
      );
    }

    if (category === 'scenes') {
      if (sectionScenes.length === 0) return null;
      return (
        <section key="section-scenes" aria-label="Matching scenes" className="space-y-2">
          <div className="flex items-center justify-between">
            <h3
              className={cn(
                'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
                isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
              )}
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>{getLocalizedSearchTabLabel('scenes', t)}</span>
              <span className="tabular-nums opacity-75">
                ({displayTotalScenes.toLocaleString()})
              </span>
            </h3>
            {activeTab === 'all' && displayTotalScenes > visibleScenes.length && (
              <button
                type="button"
                onClick={() => handleSwitchTab('scenes')}
                className={cn(
                  'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                )}
              >
                {t('seeAllCount', { count: displayTotalScenes.toLocaleString() })}
              </button>
            )}
          </div>

          <div className="space-y-1.5">{sectionScenes.map(renderSceneCard)}</div>

          {activeTab === 'scenes' && hasMoreScenes && !isLoading && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => onLoadMore('scenes', totalLoadedScenes, 'keyword')}
                className={cn(
                  'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-sans font-medium border transition-colors cursor-pointer disabled:opacity-50',
                  isDarkMode
                    ? 'bg-[#1c1814] border-[#332c25] text-[#ece6dd] hover:border-amber-500/45'
                    : 'bg-[#decaa9] border-[#dcd3c6] text-[#1c1814] hover:border-amber-700/45',
                )}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading more scenes...</span>
                  </>
                ) : (
                  <span>{t('loadMoreResults')}</span>
                )}
              </button>
            </div>
          )}
        </section>
      );
    }

    if (sectionPassages.length === 0) return null;
    return (
      <section
        key="section-text"
        aria-label="Matching full-text passages"
        className="space-y-2"
      >
        <div className="flex items-center justify-between">
          <h3
            className={cn(
              'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5',
              isDarkMode ? 'text-[#a29789]' : 'text-[#4e3621]',
            )}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t('searchTabFullText')}</span>
            <span className="tabular-nums opacity-75">
              (
              {totalPassagesCapped
                ? `${displayTotalPassages.toLocaleString()}+`
                : displayTotalPassages.toLocaleString()}
              )
            </span>
          </h3>
          {activeTab === 'all' && displayTotalPassages > visiblePassages.length && (
            <button
              type="button"
              onClick={() => handleSwitchTab('text')}
              className={cn(
                'text-[11px] font-sans cursor-pointer hover:underline underline-offset-2',
                isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
              )}
            >
              Full text view
            </button>
          )}
        </div>

        <div className="space-y-2">{sectionPassages.map(renderPassageCard)}</div>

        {hasMorePassages && !isLoading && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => onLoadMore('text', totalLoadedPassages, activePassageMode)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-sans font-medium border transition-colors cursor-pointer disabled:opacity-50',
                isDarkMode
                  ? 'bg-[#1c1814] border-[#332c25] text-[#ece6dd] hover:border-amber-500/45'
                  : 'bg-[#decaa9] border-[#dcd3c6] text-[#1c1814] hover:border-amber-700/45',
              )}
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading more passages...</span>
                </>
              ) : (
                <span>{t('loadMoreResults')}</span>
              )}
            </button>
          </div>
        )}
      </section>
    );
  };

  return (
    <>
      {/* TOP MATCHES SECTION (up to 3 highest-confidence matches across categories in All view) */}
      {topMatchItems.length > 0 &&
        (() => {
          const uniqueCategoryLabels = Array.from(
            new Set(topMatchItems.map((entry) => getTopMatchCategoryLabel(entry))),
          );
          return (
            <section
              aria-label={topMatchItems.length === 1 ? 'Top match' : 'Top matches'}
              className="space-y-2"
            >
              <div className="flex items-center justify-between">
                <h3
                  className={cn(
                    'text-[11px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 flex-wrap',
                    isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                  )}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('topMatches')}</span>
                  {topMatchItems.length > 1 && (
                    <span className="tabular-nums opacity-75">({topMatchItems.length})</span>
                  )}
                  <span
                    className={cn(
                      'font-normal',
                      isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
                    )}
                  >
                    · {uniqueCategoryLabels.join(' · ')}
                  </span>
                </h3>
              </div>
              <div className="space-y-1.5">
                {topMatchItems.map((entry) => renderTopMatchCard(entry))}
              </div>
            </section>
          );
        })()}

      {/* DYNAMICALLY RANKED CATEGORY SECTIONS */}
      {categoryOrder.map(renderCategorySection)}
    </>
  );
};
