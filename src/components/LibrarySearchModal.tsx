import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  X,
  CornerDownLeft,
  BookOpen,
  BookMarked,
  Clapperboard,
  FileText,
  Sparkles,
  Loader2,
  SlidersHorizontal,
  Users,
  Highlighter,
  Bookmark as BookmarkIcon,
  MessageSquare,
  Languages,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { BookVersion, NovelMetadata } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { useCachedTranslation } from '../hooks/useTranslatedTexts';
import { getCachedPassageTranslation } from '../services/translationService';
import { resolveBackendUrl } from '../lib/platform';
import { resolveCoverThumbnail } from '../lib/resolutionUtils';
import { CachedAsset } from './CachedAsset';
import {
  ModalCloseButton,
  ModalMaximizeButton,
  useModalMaximize,
  isMobileModalViewport,
  MOBILE_MODAL_MEDIA_QUERY,
} from './ModalMaximizeButton';
import { SearchableBookDropdown } from './SearchableBookDropdown';
import {
  getBookChats,
  getBookmarks,
  getHighlights,
  type BookChatSession,
  type Bookmark,
  type Highlight,
} from '../services/cacheService';
import {
  searchCompanionChats,
  searchPersonalSavedItems,
  type PersonalChatMatch,
  type PersonalSavedMatch,
} from '../lib/personalLibrarySearch';
import { computeUnifiedRanking, type SearchCategoryId } from '../lib/searchRelevance';
import { getLandingProgressSummarySync } from '../services/progressService';
import {
  getReadingHistoryEntries,
  type ReadingHistoryEntry,
} from '../services/readingHistoryService';
import { getNovelBookPageCount } from '../data/novelPageCounts';
import {
  loadRecentSearchItems,
  recordRecentSearchItem,
  RECENT_SEARCH_UPDATED_EVENT,
  type RecentSearchSelection,
} from '../lib/recentSearchItems';
import {
  buildSearchKey,
  deduplicateSearchItems,
  foldAccents,
  getServerScopeForTab,
  INITIAL_VISIBLE_RECENT_ROWS,
  MAX_MOBILE_RECENT_PER_TAB,
  MAX_RECENT_PER_TAB,
  MOBILE_RECENT_BATCH_SIZE,
  MOBILE_RECENT_INITIAL_BATCH,
  NON_CHARACTER_SPEAKER_RE,
  NonJsonSearchResponseError,
  normalizeDedupeText,
  PAGE_SIZE,
  parseSearchJsonSafely,
  scoreBookMatch,
  getLocalizedSearchLoadingLabel,
  getLocalizedSearchTabLabel,
  getLocalizedSearchTabPlaceholder,
  SEARCH_TAB_LABELS,
  SEARCH_TAB_LOADING_LABELS,
  SEARCH_TAB_PLACEHOLDERS,
  shouldRunSemanticStage,
  type BlendedRecentEntry,
  type FlatNavItem,
  type LibraryCharacterResultItem,
  type LibraryPassageJumpTarget,
  type LibraryRecentBookItem,
  type LibrarySearchResultItem,
  type LibrarySectionBookmarkTarget,
  type LibrarySectionResultItem,
  type SearchModeOption,
  type ServerSearchScope,
  type UnifiedSearchTab,
} from '../lib/librarySearchHelpers';
import { SearchEmptyRecentView } from './search/SearchEmptyRecentView';
import { SearchResultsSections } from './search/SearchResultsSections';
import { useOfflineBooks, useOfflineMode } from '../hooks/useOfflineMode';

export type {
  UnifiedSearchTab,
  SearchModeOption,
  LibraryCharacterResultItem,
  LibrarySectionResultItem,
  LibrarySearchResultItem,
  LibraryPassageJumpTarget,
  LibrarySectionBookmarkTarget,
  LibraryRecentBookItem,
};

interface LibrarySearchApiResponse {
  query: string;
  effectiveQuery: string;
  mode: SearchModeOption;
  scope: 'all' | 'characters' | 'chapters' | 'scenes' | 'text';
  didYouMean: string | null;
  autoCorrectedFrom: string | null;
  translatedFromQuery?: string | null;
  translatedQuery?: string | null;
  expandedTerms: string[];
  semanticUsed: boolean;
  characters: LibraryCharacterResultItem[];
  totalCharacters: number;
  hasMoreCharacters: boolean;
  chapters: LibrarySectionResultItem[];
  totalChapters: number;
  hasMoreChapters: boolean;
  scenes: LibrarySectionResultItem[];
  totalScenes: number;
  hasMoreScenes: boolean;
  matches: LibrarySearchResultItem[];
  totalMatches: number;
  totalCapped: boolean;
  hasMore: boolean;
  limit: number;
  offset: number;
  indexedBookCount: number;
  durationMs: number;
}

interface LibrarySearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  novels: NovelMetadata[];
  isDarkMode: boolean;
  initialQuery?: string;
  onSelectBook: (novelId: string) => void;
  onContinueReading?: (novelId: string, version: BookVersion) => void;
  currentlyReadingNovelIds?: string[];
  onToggleCurrentlyReading?: (novelId: string) => void;
  onToggleSectionBookmark?: (target: LibrarySectionBookmarkTarget) => Promise<void> | void;
  onJumpToPassage: (target: LibraryPassageJumpTarget) => void;
  highlights?: Highlight[];
  bookmarks?: Bookmark[];
  recentBooks?: LibraryRecentBookItem[];
  activeUserId?: string | null;
  onSelectCharacter?: (novelId: string, characterId: string) => void;
  onSelectHighlight?: (highlight: Highlight) => void;
  onSelectBookmark?: (bookmark: Bookmark) => void;
  onSelectChat?: (session: BookChatSession) => void;
  variant?: 'modal' | 'inline';
  controlledQuery?: string;
  onControlledQueryChange?: (nextQuery: string) => void;
  controlledTab?: UnifiedSearchTab;
  onControlledTabChange?: (nextTab: UnifiedSearchTab) => void;
  externalInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const LibrarySearchModal: React.FC<LibrarySearchModalProps> = ({
  isOpen,
  onClose,
  novels,
  isDarkMode,
  initialQuery = '',
  onSelectBook,
  onContinueReading,
  currentlyReadingNovelIds,
  onToggleCurrentlyReading,
  onToggleSectionBookmark,
  onJumpToPassage,
  highlights: highlightsProp,
  bookmarks: bookmarksProp,
  recentBooks: recentBooksProp,
  activeUserId,
  onSelectCharacter,
  onSelectHighlight,
  onSelectBookmark,
  onSelectChat,
  variant = 'modal',
  controlledQuery,
  onControlledQueryChange,
  controlledTab,
  onControlledTabChange,
  externalInputRef,
}) => {
  const isInline = variant === 'inline';
  const { isOffline } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const offlineNovelIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const rec of offlineBooks) {
      ids.add(rec.novelId);
    }
    return ids;
  }, [offlineBooks]);
  const effectiveNovels = useMemo(
    () => (isOffline ? novels.filter((n) => offlineNovelIdSet.has(n.id)) : novels),
    [isOffline, novels, offlineNovelIdSet],
  );
  const currentlyReadingSet = useMemo(
    () => new Set(currentlyReadingNovelIds ?? []),
    [currentlyReadingNovelIds],
  );
  const isControlled = typeof controlledQuery === 'string';
  const isTabControlled = typeof controlledTab === 'string';
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen && !isInline);
  const [internalQuery, setInternalQuery] = useState(initialQuery);
  const query = isControlled ? controlledQuery : internalQuery;
  const setQuery = useCallback(
    (next: string) => {
      if (isControlled) {
        onControlledQueryChange?.(next);
      } else {
        setInternalQuery(next);
      }
    },
    [isControlled, onControlledQueryChange],
  );
  const [skipAutoCorrectForQuery, setSkipAutoCorrectForQuery] = useState<string | null>(null);
  const [internalTab, setInternalTab] = useState<UnifiedSearchTab>('all');
  const activeTab: UnifiedSearchTab = isTabControlled ? controlledTab : internalTab;
  const setActiveTab = useCallback(
    (next: UnifiedSearchTab) => {
      if (isTabControlled) {
        onControlledTabChange?.(next);
      } else {
        setInternalTab(next);
      }
    },
    [isTabControlled, onControlledTabChange],
  );
  const [selectedAuthor, setSelectedAuthor] = useState('');
  const [selectedNovelId, setSelectedNovelId] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [characters, setCharacters] = useState<LibraryCharacterResultItem[]>([]);
  const [totalCharacters, setTotalCharacters] = useState(0);
  const [hasMoreCharacters, setHasMoreCharacters] = useState(false);

  const [chapters, setChapters] = useState<LibrarySectionResultItem[]>([]);
  const [totalChapters, setTotalChapters] = useState(0);
  const [hasMoreChapters, setHasMoreChapters] = useState(false);

  const [scenes, setScenes] = useState<LibrarySectionResultItem[]>([]);
  const [totalScenes, setTotalScenes] = useState(0);
  const [hasMoreScenes, setHasMoreScenes] = useState(false);

  const [passages, setPassages] = useState<LibrarySearchResultItem[]>([]);
  const [totalPassages, setTotalPassages] = useState(0);
  const [totalPassagesCapped, setTotalPassagesCapped] = useState(false);
  const [hasMorePassages, setHasMorePassages] = useState(false);

  const [fallbackHighlights, setFallbackHighlights] = useState<Highlight[]>([]);
  const [fallbackBookmarks, setFallbackBookmarks] = useState<Bookmark[]>([]);
  const [bookChats, setBookChats] = useState<BookChatSession[]>([]);

  const { language, t, isNonEnglish } = useLanguage();
  const trBook = useCachedTranslation();
  const [didYouMean, setDidYouMean] = useState<string | null>(null);
  const [autoCorrectedFrom, setAutoCorrectedFrom] = useState<string | null>(null);
  const [translatedFromQuery, setTranslatedFromQuery] = useState<string | null>(null);
  const [translatedQuery, setTranslatedQuery] = useState<string | null>(null);
  const [effectiveQuery, setEffectiveQuery] = useState('');
  const [expandedTerms, setExpandedTerms] = useState<string[]>([]);
  const [activePassageMode, setActivePassageMode] = useState<SearchModeOption>('keyword');

  const [indexedBookCount, setIndexedBookCount] = useState<number | null>(null);
  const [fetchedScopesKey, setFetchedScopesKey] = useState('');
  const [fetchedScopes, setFetchedScopes] = useState<ReadonlySet<ServerSearchScope>>(
    () => new Set(),
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isEnhancingSemantic, setIsEnhancingSemantic] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [showAllRecents, setShowAllRecents] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    isMobileModalViewport(),
  );
  const [mobileRecentLimit, setMobileRecentLimit] = useState<number>(
    MOBILE_RECENT_INITIAL_BATCH,
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const recentLoadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const semanticAbortRef = useRef<AbortController | null>(null);
  const semanticTimerRef = useRef<number | null>(null);
  const searchGenerationRef = useRef(0);
  const fetchedSearchKeyRef = useRef('');
  const fetchedScopesRef = useRef<Set<ServerSearchScope>>(new Set());
  const charactersLenRef = useRef(0);
  const hasMoreCharactersRef = useRef(false);
  const chaptersLenRef = useRef(0);
  const hasMoreChaptersRef = useRef(false);
  const scenesLenRef = useRef(0);
  const hasMoreScenesRef = useRef(false);
  const warmedRef = useRef(false);
  const backdropPointerDownRef = useRef(false);

  const handleClose = useCallback(() => {
    inputRef.current?.blur();
    externalInputRef?.current?.blur();
    onClose();
  }, [externalInputRef, onClose]);

  const trimmedQuery = query.trim();
  const exactOverride = skipAutoCorrectForQuery === trimmedQuery && trimmedQuery.length >= 2;
  const currentSearchKey =
    trimmedQuery.length >= 2
      ? `${language}|${buildSearchKey(trimmedQuery, selectedAuthor, selectedNovelId, exactOverride)}`
      : '';
  const activeServerScope = getServerScopeForTab(activeTab);
  const hasAllScopeForCurrentKey =
    Boolean(currentSearchKey) &&
    fetchedScopesKey === currentSearchKey &&
    fetchedScopes.has('all');

  const shouldMatchBooks =
    activeTab === 'all' || activeTab === 'books' || hasAllScopeForCurrentKey;
  const shouldMatchSaved =
    activeTab === 'all' || activeTab === 'saved' || hasAllScopeForCurrentKey;
  const shouldMatchChats =
    activeTab === 'all' || activeTab === 'companion' || hasAllScopeForCurrentKey;

  const novelById = useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const n of effectiveNovels) {
      map.set(n.id, n);
    }
    return map;
  }, [effectiveNovels]);

  const authorsList = useMemo(() => {
    const set = new Set<string>();
    for (const n of effectiveNovels) {
      if (n.author?.trim()) set.add(n.author.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [effectiveNovels]);

  const filteredBooksForSelect = useMemo(() => {
    const base = selectedAuthor
      ? effectiveNovels.filter((n) => n.author === selectedAuthor)
      : effectiveNovels;
    return [...base].sort((a, b) => a.title.localeCompare(b.title));
  }, [effectiveNovels, selectedAuthor]);

  // Instant client-side book matches (0ms latency, accent-insensitive + 1-edit typo tolerance + surface translations)
  const matchedBooks = useMemo(() => {
    if (!shouldMatchBooks) return [];
    const normalizeQuery = (raw: string) =>
      foldAccents(
        raw
          .replace(/[\u201C\u201D"]/g, '')
          .replace(/\bOR\b/g, ' ')
          .replace(/(?:^|\s)-\S+/g, ' ')
          .trim(),
      ).toLowerCase();

    const baseQuery =
      activeTab === 'all' && autoCorrectedFrom && effectiveQuery ? effectiveQuery : query;
    const clean = normalizeQuery(baseQuery);
    const cleanTranslated =
      translatedFromQuery && translatedQuery ? normalizeQuery(translatedQuery) : '';
    if (clean.length < 2 && cleanTranslated.length < 2) return [];

    const terms = clean.split(/\s+/).filter(Boolean);
    const translatedTerms = cleanTranslated ? cleanTranslated.split(/\s+/).filter(Boolean) : [];

    const scored: Array<{ book: NovelMetadata; score: number }> = [];
    for (const book of effectiveNovels) {
      if (selectedAuthor && book.author !== selectedAuthor) continue;
      if (selectedNovelId && book.id !== selectedNovelId) continue;

      const extraTexts =
        language !== 'en'
          ? [
              getCachedPassageTranslation(language, book.title),
              getCachedPassageTranslation(language, book.description || ''),
            ]
          : undefined;
      const directScore =
        clean.length >= 2 ? scoreBookMatch(book, clean, terms, extraTexts) : 0;
      const translatedScore =
        cleanTranslated.length >= 2
          ? scoreBookMatch(book, cleanTranslated, translatedTerms)
          : 0;
      const score = Math.max(directScore, translatedScore);
      if (score > 0) {
        scored.push({ book, score });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title));
    return scored.map((s) => s.book);
  }, [
    shouldMatchBooks,
    activeTab,
    effectiveNovels,
    query,
    autoCorrectedFrom,
    translatedFromQuery,
    translatedQuery,
    effectiveQuery,
    language,
    selectedAuthor,
    selectedNovelId,
  ]);

  const effectiveHighlights = highlightsProp ?? fallbackHighlights;
  const effectiveBookmarks = bookmarksProp ?? fallbackBookmarks;

  const bookmarkedSectionKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const b of effectiveBookmarks) {
      if (b.dialogueIndex !== 0) continue;
      const versionKey = b.version || '*';
      keys.add(`${b.novelId}|${versionKey}|${b.chapterIndex}|${b.sceneIndex}`);
    }
    return keys;
  }, [effectiveBookmarks]);

  const isSectionBookmarked = useCallback(
    (novelId: string, version: BookVersion, chapterIndex: number, sceneIndex: number) =>
      bookmarkedSectionKeys.has(`${novelId}|${version}|${chapterIndex}|${sceneIndex}`) ||
      bookmarkedSectionKeys.has(`${novelId}|*|${chapterIndex}|${sceneIndex}`),
    [bookmarkedSectionKeys],
  );

  const matchedSaved = useMemo(() => {
    if (!shouldMatchSaved) return [];
    const direct = searchPersonalSavedItems({
      query,
      highlights: effectiveHighlights,
      bookmarks: effectiveBookmarks,
      novelsById: novelById,
      novelIdFilter: selectedNovelId || undefined,
      authorFilter: selectedAuthor || undefined,
    });
    if (
      direct.length > 0 ||
      activeTab !== 'all' ||
      !(autoCorrectedFrom || translatedFromQuery) ||
      !effectiveQuery ||
      effectiveQuery === query
    ) {
      return direct;
    }
    return searchPersonalSavedItems({
      query: effectiveQuery,
      highlights: effectiveHighlights,
      bookmarks: effectiveBookmarks,
      novelsById: novelById,
      novelIdFilter: selectedNovelId || undefined,
      authorFilter: selectedAuthor || undefined,
    });
  }, [
    shouldMatchSaved,
    activeTab,
    query,
    autoCorrectedFrom,
    translatedFromQuery,
    effectiveQuery,
    effectiveHighlights,
    effectiveBookmarks,
    novelById,
    selectedNovelId,
    selectedAuthor,
  ]);

  const matchedChats = useMemo(() => {
    if (!shouldMatchChats) return [];
    const direct = searchCompanionChats({
      query,
      chats: bookChats,
      novelsById: novelById,
      novelIdFilter: selectedNovelId || undefined,
      authorFilter: selectedAuthor || undefined,
    });
    if (
      direct.length > 0 ||
      activeTab !== 'all' ||
      !(autoCorrectedFrom || translatedFromQuery) ||
      !effectiveQuery ||
      effectiveQuery === query
    ) {
      return direct;
    }
    return searchCompanionChats({
      query: effectiveQuery,
      chats: bookChats,
      novelsById: novelById,
      novelIdFilter: selectedNovelId || undefined,
      authorFilter: selectedAuthor || undefined,
    });
  }, [
    shouldMatchChats,
    activeTab,
    query,
    autoCorrectedFrom,
    translatedFromQuery,
    effectiveQuery,
    bookChats,
    novelById,
    selectedNovelId,
    selectedAuthor,
  ]);

  const activeInputRef = externalInputRef ?? inputRef;

  // Clear stale exact-override when controlled query changes externally
  useEffect(() => {
    if (skipAutoCorrectForQuery && skipAutoCorrectForQuery !== query.trim()) {
      setSkipAutoCorrectForQuery(null);
    }
  }, [query, skipAutoCorrectForQuery]);

  // Reset personal cached state immediately when the active user changes or signs out
  useEffect(() => {
    setBookChats([]);
    setFallbackHighlights([]);
    setFallbackBookmarks([]);
  }, [activeUserId]);

  // Load personal companion chats (and fallback highlights/bookmarks) scoped to active user when search opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      try {
        const [chats, hl, bm] = await Promise.all([
          getBookChats(undefined, activeUserId),
          highlightsProp ? Promise.resolve(null) : getHighlights(undefined, activeUserId),
          bookmarksProp ? Promise.resolve(null) : getBookmarks(undefined, activeUserId),
        ]);
        if (cancelled) return;
        setBookChats(Array.isArray(chats) ? chats : []);
        if (hl) setFallbackHighlights(hl);
        if (bm) setFallbackBookmarks(bm);
      } catch {
        // Non-fatal: catalog & full-text search continue working
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeUserId, highlightsProp, bookmarksProp]);

  // Pre-warm search backend silently when search opens
  useEffect(() => {
    if (!isOpen) return;
    if (!isControlled && initialQuery) {
      setInternalQuery(initialQuery);
    }
    const timer = !isInline
      ? window.setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 50)
      : null;

    if (!warmedRef.current && !isOffline) {
      warmedRef.current = true;
      fetch(resolveBackendUrl('/api/library-search/warm'), {
        method: 'POST',
      }).catch(() => {
        // Non-fatal: keep warmedRef true so reopening the modal does not amplify warm-up load;
        // actual search queries will establish a connection when submitted.
      });
    }

    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [isOpen, initialQuery, isControlled, isInline, isOffline]);

  // Reset book filter if selected book is no longer visible (e.g. offline mode or author filter)
  useEffect(() => {
    if (selectedNovelId) {
      const book = novelById.get(selectedNovelId);
      if (!book || (selectedAuthor && book.author !== selectedAuthor)) {
        setSelectedNovelId('');
      }
    }
  }, [selectedAuthor, selectedNovelId, novelById]);

  const cancelSemanticStage = useCallback(() => {
    if (semanticTimerRef.current !== null) {
      window.clearTimeout(semanticTimerRef.current);
      semanticTimerRef.current = null;
    }
    semanticAbortRef.current?.abort();
    semanticAbortRef.current = null;
    setIsEnhancingSemantic(false);
  }, []);

  const clearServerResults = useCallback(() => {
    charactersLenRef.current = 0;
    hasMoreCharactersRef.current = false;
    chaptersLenRef.current = 0;
    hasMoreChaptersRef.current = false;
    scenesLenRef.current = 0;
    hasMoreScenesRef.current = false;
    setCharacters([]);
    setTotalCharacters(0);
    setHasMoreCharacters(false);
    setChapters([]);
    setTotalChapters(0);
    setHasMoreChapters(false);
    setScenes([]);
    setTotalScenes(0);
    setHasMoreScenes(false);
    setPassages([]);
    setTotalPassages(0);
    setTotalPassagesCapped(false);
    setHasMorePassages(false);
    setDidYouMean(null);
    setAutoCorrectedFrom(null);
    setTranslatedFromQuery(null);
    setTranslatedQuery(null);
    setEffectiveQuery('');
    setExpandedTerms([]);
    setActivePassageMode('keyword');
    setErrorMsg(null);
  }, []);

  const executeServerSearch = useCallback(
    async (
      searchText: string,
      opts: {
        mode: SearchModeOption;
        scope: ServerSearchScope;
        author: string;
        novelId: string;
        offset: number;
        append: boolean;
        exact?: boolean;
        progressiveSemantic?: boolean;
        searchKey?: string;
      },
    ) => {
      const trimmed = searchText.trim();
      if (trimmed.length < 2) {
        searchGenerationRef.current += 1;
        abortControllerRef.current?.abort();
        cancelSemanticStage();
        fetchedSearchKeyRef.current = '';
        fetchedScopesRef.current = new Set();
        setFetchedScopesKey('');
        setFetchedScopes(new Set());
        clearServerResults();
        setIsLoading(false);
        setIsLoadingMore(false);
        return;
      }

      const resolvedKey =
        opts.searchKey ?? buildSearchKey(trimmed, opts.author, opts.novelId, Boolean(opts.exact));
      const generation = opts.append ? searchGenerationRef.current : ++searchGenerationRef.current;
      if (!opts.append) {
        cancelSemanticStage();
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (opts.append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      setErrorMsg(null);

      try {
        const params = new URLSearchParams({
          q: trimmed,
          mode: opts.mode,
          scope: opts.scope,
          limit: String(PAGE_SIZE),
          offset: String(opts.offset),
        });
        if (opts.novelId) params.set('novelId', opts.novelId);
        if (opts.author) params.set('author', opts.author);
        if (opts.exact) params.set('exact', '1');
        if (language !== 'en') params.set('lang', language);

        const searchUrl = resolveBackendUrl(`/api/library-search?${params.toString()}`);
        let res = await fetch(searchUrl, { signal: controller.signal });
        let parsedData = res.ok ? await parseSearchJsonSafely<LibrarySearchApiResponse>(res) : null;

        // Retry once if the server/proxy transiently returned an HTML restart page or 502/503/504
        if (
          !controller.signal.aborted &&
          ((res.ok && !parsedData) || res.status === 502 || res.status === 503 || res.status === 504)
        ) {
          await new Promise((resolve) => window.setTimeout(resolve, 650));
          if (controller.signal.aborted || generation !== searchGenerationRef.current) return;
          res = await fetch(searchUrl, { signal: controller.signal });
          parsedData = res.ok ? await parseSearchJsonSafely<LibrarySearchApiResponse>(res) : null;
        }

        if (!res.ok) {
          const payload = await parseSearchJsonSafely<{ error?: string }>(res);
          throw new Error(payload?.error || 'Unable to complete search right now.');
        }

        if (!parsedData) {
          throw new NonJsonSearchResponseError();
        }

        const data = parsedData;
        if (controller.signal.aborted || generation !== searchGenerationRef.current) return;

        if (opts.scope === 'all' || opts.scope === 'characters') {
          const incomingChars = Array.isArray(data.characters) ? data.characters : [];
          setCharacters((prev) => {
            const next =
              opts.append && opts.scope === 'characters'
                ? [...prev, ...incomingChars]
                : incomingChars;
            charactersLenRef.current = next.length;
            return next;
          });
          setTotalCharacters(Number(data.totalCharacters) || 0);
          const nextHasMoreChars = Boolean(data.hasMoreCharacters);
          hasMoreCharactersRef.current = nextHasMoreChars;
          setHasMoreCharacters(nextHasMoreChars);
        }

        if (opts.scope === 'all' || opts.scope === 'chapters') {
          setChapters((prev) => {
            const next =
              opts.append && opts.scope === 'chapters' ? [...prev, ...data.chapters] : data.chapters;
            chaptersLenRef.current = next.length;
            return next;
          });
          setTotalChapters(data.totalChapters);
          const nextHasMoreChapters = Boolean(data.hasMoreChapters);
          hasMoreChaptersRef.current = nextHasMoreChapters;
          setHasMoreChapters(nextHasMoreChapters);
        }

        if (opts.scope === 'all' || opts.scope === 'scenes') {
          setScenes((prev) => {
            const next =
              opts.append && opts.scope === 'scenes' ? [...prev, ...data.scenes] : data.scenes;
            scenesLenRef.current = next.length;
            return next;
          });
          setTotalScenes(data.totalScenes);
          const nextHasMoreScenes = Boolean(data.hasMoreScenes);
          hasMoreScenesRef.current = nextHasMoreScenes;
          setHasMoreScenes(nextHasMoreScenes);
        }

        if (opts.scope === 'all' || opts.scope === 'text') {
          setPassages((prev) =>
            opts.append && (opts.scope === 'text' || opts.scope === 'all')
              ? [...prev, ...data.matches]
              : data.matches,
          );
          setTotalPassages(data.totalMatches);
          setTotalPassagesCapped(Boolean(data.totalCapped));
          setHasMorePassages(Boolean(data.hasMore));
          if (!opts.append) {
            setActivePassageMode(opts.mode);
          }
        }

        if (!opts.append) {
          setDidYouMean(data.didYouMean || null);
          setAutoCorrectedFrom(data.autoCorrectedFrom || null);
          setTranslatedFromQuery(data.translatedFromQuery || null);
          setTranslatedQuery(data.translatedQuery || null);
          setEffectiveQuery(data.effectiveQuery || data.translatedQuery || data.query);
          if (opts.scope === 'all' || opts.scope === 'text') {
            setExpandedTerms(Array.isArray(data.expandedTerms) ? data.expandedTerms : []);
          }
          setActiveIndex(0);
          listRef.current?.scrollTo({ top: 0 });
        }

        setIndexedBookCount(data.indexedBookCount);
        if (fetchedSearchKeyRef.current !== resolvedKey) {
          fetchedSearchKeyRef.current = resolvedKey;
          fetchedScopesRef.current = new Set([opts.scope]);
        } else {
          fetchedScopesRef.current = new Set(fetchedScopesRef.current);
          fetchedScopesRef.current.add(opts.scope);
        }
        setFetchedScopesKey(resolvedKey);
        setFetchedScopes(new Set(fetchedScopesRef.current));
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to complete search right now.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [cancelSemanticStage, clearServerResults, language],
  );

  // Explicit user-triggered semantic + literary query expansion search (never auto-fired on typing)
  const triggerSemanticSearch = useCallback(async () => {
    const trimmed = trimmedQuery;
    if (trimmed.length < 2 || isEnhancingSemantic) return;

    cancelSemanticStage();
    const generation = searchGenerationRef.current;
    const semController = new AbortController();
    semanticAbortRef.current = semController;
    setIsEnhancingSemantic(true);
    setErrorMsg(null);

    const semParams = new URLSearchParams({
      q: trimmed,
      mode: 'hybrid',
      scope: 'text',
      limit: String(PAGE_SIZE),
      offset: '0',
    });
    if (selectedNovelId) semParams.set('novelId', selectedNovelId);
    if (selectedAuthor) semParams.set('author', selectedAuthor);
    if (language !== 'en') semParams.set('lang', language);

    try {
      const semRes = await fetch(
        resolveBackendUrl(`/api/library-search?${semParams.toString()}`),
        { signal: semController.signal },
      );
      if (!semRes.ok) {
        const payload = await parseSearchJsonSafely<{ error?: string }>(semRes);
        throw new Error(payload?.error || 'Unable to run semantic search right now.');
      }
      const semData = await parseSearchJsonSafely<LibrarySearchApiResponse>(semRes);
      if (
        !semData ||
        semController.signal.aborted ||
        generation !== searchGenerationRef.current
      ) {
        return;
      }

      setPassages(semData.matches);
      setTotalPassages(semData.totalMatches);
      setTotalPassagesCapped(Boolean(semData.totalCapped));
      setHasMorePassages(Boolean(semData.hasMore));
      setActivePassageMode('hybrid');
      setIndexedBookCount(semData.indexedBookCount);
      if (Array.isArray(semData.expandedTerms) && semData.expandedTerms.length > 0) {
        setExpandedTerms(semData.expandedTerms);
      }
      if (semData.autoCorrectedFrom) {
        setAutoCorrectedFrom((prev) => prev || semData.autoCorrectedFrom || null);
        setEffectiveQuery((prev) => prev || semData.effectiveQuery || semData.query);
      }
      if (semData.translatedFromQuery && semData.translatedQuery) {
        setTranslatedFromQuery((prev) => prev || semData.translatedFromQuery || null);
        setTranslatedQuery((prev) => prev || semData.translatedQuery || null);
        setEffectiveQuery((prev) => prev || semData.effectiveQuery || semData.translatedQuery || semData.query);
      }
      if (semData.didYouMean) {
        setDidYouMean((prev) => prev || semData.didYouMean || null);
      }
      fetchedScopesRef.current = new Set(fetchedScopesRef.current);
      fetchedScopesRef.current.add('text');
      setFetchedScopes(new Set(fetchedScopesRef.current));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || semController.signal.aborted) {
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to run semantic search right now.',
      );
    } finally {
      if (!semController.signal.aborted && generation === searchGenerationRef.current) {
        setIsEnhancingSemantic(false);
      }
    }
  }, [trimmedQuery, isEnhancingSemantic, selectedNovelId, selectedAuthor, language, cancelSemanticStage]);

  // Scoped debounced search: runs ONLY for the selected tab's item type (and fetches on demand when switching tabs)
  useEffect(() => {
    if (!isOpen) return;
    if (trimmedQuery.length < 2) {
      searchGenerationRef.current += 1;
      abortControllerRef.current?.abort();
      cancelSemanticStage();
      fetchedSearchKeyRef.current = '';
      fetchedScopesRef.current = new Set();
      setFetchedScopesKey('');
      setFetchedScopes(new Set());
      clearServerResults();
      setIsLoading(false);
      setIsLoadingMore(false);
      return;
    }

    const keyChanged = fetchedSearchKeyRef.current !== currentSearchKey;
    if (keyChanged) {
      fetchedSearchKeyRef.current = currentSearchKey;
      fetchedScopesRef.current = new Set();
      setFetchedScopesKey(currentSearchKey);
      setFetchedScopes(new Set());
      clearServerResults();
    }

    // Client-only tabs (Books, Saved, Companion) and Offline Mode never hit the search backend
    if (activeServerScope === null || isOffline) {
      searchGenerationRef.current += 1;
      abortControllerRef.current?.abort();
      cancelSemanticStage();
      if (isOffline) {
        fetchedSearchKeyRef.current = '';
        fetchedScopesRef.current = new Set();
        setFetchedScopesKey('');
        setFetchedScopes(new Set());
        clearServerResults();
      } else {
        setErrorMsg(null);
      }
      setIsLoading(false);
      setIsLoadingMore(false);
      return;
    }

    // Check whether the active tab's server scope is already satisfied for currentSearchKey
    const fetched = fetchedScopesRef.current;
    const isScopeAlreadyLoaded = (() => {
      if (fetched.has(activeServerScope)) return true;
      if (activeServerScope === 'all') return false;
      if (!fetched.has('all')) return false;
      if (activeServerScope === 'text') return true;
      if (activeServerScope === 'characters') {
        return !hasMoreCharactersRef.current || charactersLenRef.current >= PAGE_SIZE;
      }
      if (activeServerScope === 'chapters') {
        return !hasMoreChaptersRef.current || chaptersLenRef.current >= PAGE_SIZE;
      }
      if (activeServerScope === 'scenes') {
        return !hasMoreScenesRef.current || scenesLenRef.current >= PAGE_SIZE;
      }
      return false;
    })();

    if (isScopeAlreadyLoaded) {
      return;
    }

    const runSearch = () => {
      void executeServerSearch(trimmedQuery, {
        mode: 'keyword',
        scope: activeServerScope,
        author: selectedAuthor,
        novelId: selectedNovelId,
        offset: 0,
        append: false,
        exact: exactOverride,
        progressiveSemantic: false,
        searchKey: currentSearchKey,
      });
    };

    // Debounce while typing/filtering, but fetch immediately when switching tabs on an existing query
    if (!keyChanged) {
      runSearch();
      return;
    }

    const handle = window.setTimeout(runSearch, 240);
    return () => window.clearTimeout(handle);
  }, [
    isOpen,
    isOffline,
    trimmedQuery,
    currentSearchKey,
    activeServerScope,
    selectedAuthor,
    selectedNovelId,
    exactOverride,
    executeServerSearch,
    cancelSemanticStage,
    clearServerResults,
  ]);

  const handleSwitchTab = useCallback(
    (nextTab: UnifiedSearchTab) => {
      setActiveTab(nextTab);
      setActiveIndex(0);
      listRef.current?.scrollTo({ top: 0 });
    },
    [setActiveTab],
  );

  useEffect(() => {
    if (!isOpen) {
      abortControllerRef.current?.abort();
      cancelSemanticStage();
    }
  }, [isOpen, cancelSemanticStage]);

  const dedupedBooks = useMemo(
    () => deduplicateSearchItems(matchedBooks, (b) => [`id:${b.id}`]),
    [matchedBooks],
  );

  const dedupedCharacters = useMemo(() => {
    const src = isOffline
      ? characters.filter((c) => offlineNovelIdSet.has(c.novelId))
      : characters;
    return deduplicateSearchItems(src, (c) => [
      `cid:${c.novelId}:${normalizeDedupeText(c.characterId)}`,
      `vis:${c.novelId}:${normalizeDedupeText(c.name)}:${normalizeDedupeText(c.snippet)}`,
    ]);
  }, [characters, isOffline, offlineNovelIdSet]);

  const dedupedSaved = useMemo(
    () =>
      deduplicateSearchItems(matchedSaved, (sv) => [
        `id:${sv.id}`,
        `vis:${sv.kind}|${sv.novelId}|${normalizeDedupeText(sv.chapterTitle)}|${normalizeDedupeText(sv.sceneTitle)}|${normalizeDedupeText(sv.snippet)}|${normalizeDedupeText(sv.noteSnippet)}|${normalizeDedupeText(sv.aiInsightSnippet)}`,
      ]),
    [matchedSaved],
  );

  const dedupedChats = useMemo(
    () =>
      deduplicateSearchItems(matchedChats, (chat) => [
        `id:${chat.id}`,
        `vis:${chat.novelId}|${normalizeDedupeText(chat.title)}|${normalizeDedupeText(chat.chapterTitle)}|${normalizeDedupeText(chat.snippet)}`,
      ]),
    [matchedChats],
  );

  const dedupedChapters = useMemo(() => {
    const src = isOffline
      ? chapters.filter((ch) => offlineNovelIdSet.has(ch.novelId))
      : chapters;
    return deduplicateSearchItems(
      src,
      (ch) => [
        `id:${ch.id}`,
        `sec:${ch.novelId}|${ch.version}|${ch.chapterIndex}`,
        `vis:${ch.novelId}|${ch.chapterNumber}|${normalizeDedupeText(ch.chapterTitle)}`,
      ],
      (ch) =>
        (isSectionBookmarked(ch.novelId, ch.version, ch.chapterIndex, 0) ? 10 : 0) +
        (ch.version === 'unabridged' ? 2 : 0),
    );
  }, [chapters, isSectionBookmarked, isOffline, offlineNovelIdSet]);

  const dedupedScenes = useMemo(() => {
    const src = isOffline
      ? scenes.filter((sc) => offlineNovelIdSet.has(sc.novelId))
      : scenes;
    return deduplicateSearchItems(
      src,
      (sc) => [
        `id:${sc.id}`,
        `sec:${sc.novelId}|${sc.version}|${sc.chapterIndex}|${sc.sceneIndex}`,
        `vis:${sc.novelId}|${sc.chapterNumber}|${normalizeDedupeText(sc.chapterTitle)}|${normalizeDedupeText(sc.sceneTitle || sc.title)}`,
      ],
      (sc) =>
        (isSectionBookmarked(sc.novelId, sc.version, sc.chapterIndex, sc.sceneIndex) ? 10 : 0) +
        (sc.version === 'unabridged' ? 2 : 0),
    );
  }, [scenes, isSectionBookmarked, isOffline, offlineNovelIdSet]);

  const dedupedPassages = useMemo(() => {
    const src = isOffline
      ? passages.filter((p) => offlineNovelIdSet.has(p.novelId))
      : passages;
    return deduplicateSearchItems(
      src,
      (p) => [
        `id:${p.novelId}:${p.id}`,
        `loc:${p.novelId}|${p.version}|${p.chapterIndex}|${p.sceneIndex}|${p.dialogueIndex}`,
        `vis:${p.novelId}|${p.chapterNumber}|${normalizeDedupeText(p.chapterTitle)}|${normalizeDedupeText(p.sceneTitle)}|${normalizeDedupeText(p.speakerName)}|${normalizeDedupeText(p.snippet || p.text)}`,
      ],
      (p) =>
        (p.matchSource === 'hybrid' ? 4 : p.matchSource === 'exact' ? 3 : 1) +
        (p.version === 'unabridged' ? 2 : 0),
    );
  }, [passages, isOffline, offlineNovelIdSet]);

  const visibleBooks = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedBooks.slice(0, 4)
        : activeTab === 'books'
          ? dedupedBooks
          : [],
    [activeTab, dedupedBooks],
  );
  const visibleCharacters = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedCharacters.slice(0, 4)
        : activeTab === 'characters'
          ? dedupedCharacters
          : [],
    [activeTab, dedupedCharacters],
  );
  const visibleSaved = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedSaved.slice(0, 3)
        : activeTab === 'saved'
          ? dedupedSaved
          : [],
    [activeTab, dedupedSaved],
  );
  const visibleChats = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedChats.slice(0, 2)
        : activeTab === 'companion'
          ? dedupedChats
          : [],
    [activeTab, dedupedChats],
  );
  const visibleChapters = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedChapters.slice(0, 4)
        : activeTab === 'chapters'
          ? dedupedChapters
          : [],
    [activeTab, dedupedChapters],
  );
  const visibleScenes = useMemo(
    () =>
      activeTab === 'all'
        ? dedupedScenes.slice(0, 4)
        : activeTab === 'scenes'
          ? dedupedScenes
          : [],
    [activeTab, dedupedScenes],
  );
  const visiblePassages = useMemo(
    () => (activeTab === 'all' || activeTab === 'text' ? dedupedPassages : []),
    [activeTab, dedupedPassages],
  );

  const unifiedRanking = useMemo(() => {
    if (activeTab !== 'all' || query.trim().length < 2) {
      return {
        topMatch: null,
        topMatches: [],
        categoryOrder: [
          'books',
          'characters',
          'saved',
          'companion',
          'chapters',
          'scenes',
          'text',
        ] as SearchCategoryId[],
      };
    }
    return computeUnifiedRanking({
      query,
      effectiveQuery:
        (autoCorrectedFrom || translatedFromQuery) && effectiveQuery
          ? effectiveQuery
          : undefined,
      books: visibleBooks,
      characters: visibleCharacters,
      saved: visibleSaved,
      chats: visibleChats,
      chapters: visibleChapters,
      scenes: visibleScenes,
      passages: visiblePassages,
    });
  }, [
    activeTab,
    query,
    autoCorrectedFrom,
    translatedFromQuery,
    effectiveQuery,
    visibleBooks,
    visibleCharacters,
    visibleSaved,
    visibleChats,
    visibleChapters,
    visibleScenes,
    visiblePassages,
  ]);

  const topMatchItems = useMemo<FlatNavItem[]>(() => {
    if (activeTab !== 'all' || unifiedRanking.topMatches.length === 0) return [];

    const resolved: FlatNavItem[] = [];
    for (const top of unifiedRanking.topMatches) {
      if (top.category === 'books') {
        const book = visibleBooks.find((b) => `book:${b.id}` === top.itemKey);
        if (book) resolved.push({ type: 'book', key: top.itemKey, book });
      } else if (top.category === 'characters') {
        const ch = visibleCharacters.find(
          (c) => `character:${c.novelId}:${c.characterId}` === top.itemKey,
        );
        if (ch) resolved.push({ type: 'character', key: top.itemKey, item: ch });
      } else if (top.category === 'saved') {
        const sv = visibleSaved.find((s) => s.id === top.itemKey);
        if (sv) resolved.push({ type: 'saved', key: top.itemKey, item: sv });
      } else if (top.category === 'companion') {
        const chat = visibleChats.find((c) => c.id === top.itemKey);
        if (chat) resolved.push({ type: 'chat', key: top.itemKey, item: chat });
      } else if (top.category === 'chapters') {
        const ch = visibleChapters.find((c) => `chapter:${c.id}` === top.itemKey);
        if (ch) resolved.push({ type: 'chapter', key: top.itemKey, item: ch });
      } else if (top.category === 'scenes') {
        const sc = visibleScenes.find((s) => `scene:${s.id}` === top.itemKey);
        if (sc) resolved.push({ type: 'scene', key: top.itemKey, item: sc });
      } else {
        const p = visiblePassages.find((item) => `passage:${item.novelId}:${item.id}` === top.itemKey);
        if (p) resolved.push({ type: 'passage', key: top.itemKey, item: p });
      }
    }
    return resolved;
  }, [
    unifiedRanking.topMatches,
    activeTab,
    visibleBooks,
    visibleCharacters,
    visibleSaved,
    visibleChats,
    visibleChapters,
    visibleScenes,
    visiblePassages,
  ]);

  const topMatchKeys = useMemo(
    () => new Set(topMatchItems.map((item) => item.key)),
    [topMatchItems],
  );

  const sectionBooks = useMemo(
    () =>
      topMatchKeys.size > 0
        ? visibleBooks.filter((b) => !topMatchKeys.has(`book:${b.id}`))
        : visibleBooks,
    [visibleBooks, topMatchKeys],
  );
  const sectionCharacters = useMemo(
    () =>
      topMatchKeys.size > 0
        ? visibleCharacters.filter(
            (c) => !topMatchKeys.has(`character:${c.novelId}:${c.characterId}`),
          )
        : visibleCharacters,
    [visibleCharacters, topMatchKeys],
  );
  const sectionSaved = useMemo(
    () =>
      topMatchKeys.size > 0 ? visibleSaved.filter((s) => !topMatchKeys.has(s.id)) : visibleSaved,
    [visibleSaved, topMatchKeys],
  );
  const sectionChats = useMemo(
    () =>
      topMatchKeys.size > 0 ? visibleChats.filter((c) => !topMatchKeys.has(c.id)) : visibleChats,
    [visibleChats, topMatchKeys],
  );
  const sectionChapters = useMemo(
    () =>
      topMatchKeys.size > 0
        ? visibleChapters.filter((c) => !topMatchKeys.has(`chapter:${c.id}`))
        : visibleChapters,
    [visibleChapters, topMatchKeys],
  );
  const sectionScenes = useMemo(
    () =>
      topMatchKeys.size > 0
        ? visibleScenes.filter((s) => !topMatchKeys.has(`scene:${s.id}`))
        : visibleScenes,
    [visibleScenes, topMatchKeys],
  );
  const sectionPassages = useMemo(
    () =>
      topMatchKeys.size > 0
        ? visiblePassages.filter((p) => !topMatchKeys.has(`passage:${p.novelId}:${p.id}`))
        : visiblePassages,
    [visiblePassages, topMatchKeys],
  );

  const fallbackRecentBooks = useMemo<LibraryRecentBookItem[]>(() => {
    if (recentBooksProp || !isOpen) return [];
    try {
      const { summary } = getLandingProgressSummarySync(effectiveNovels);
      const historyEntries = getReadingHistoryEntries();
      const latestHistoryByNovel = new Map<string, ReadingHistoryEntry>();
      for (const entry of historyEntries) {
        if (!entry?.novelId || entry.readAt <= 0) continue;
        const prev = latestHistoryByNovel.get(entry.novelId);
        if (!prev || entry.readAt > prev.readAt) {
          latestHistoryByNovel.set(entry.novelId, entry);
        }
      }

      const availableById = new Map<string, NovelMetadata>();
      for (const n of effectiveNovels) {
        if (n.available !== false) availableById.set(n.id, n);
      }

      const candidates = new Map<
        string,
        { novel: NovelMetadata; timestamp: number; matchedHistory: ReadingHistoryEntry | null }
      >();

      for (const [id, ts] of Object.entries(summary.novelLastOpened)) {
        if (ts > 0) {
          const match = availableById.get(id);
          if (match) {
            candidates.set(id, { novel: match, timestamp: ts, matchedHistory: null });
          }
        }
      }

      for (const [id, entry] of latestHistoryByNovel.entries()) {
        const histNovel = availableById.get(id);
        if (!histNovel) continue;
        const existing = candidates.get(id);
        if (!existing) {
          candidates.set(id, { novel: histNovel, timestamp: entry.readAt, matchedHistory: entry });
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
          const activeEdition = summary.novelActiveEdition[itemNovel.id];
          const defaultVersion: BookVersion =
            itemNovel.allowedVersions && !itemNovel.allowedVersions.includes('unabridged')
              ? 'abridged'
              : 'unabridged';
          const editionVersion: BookVersion =
            matchedHistory?.version || activeEdition?.version || defaultVersion;
          const totalPages =
            activeEdition?.total && activeEdition.total > 0
              ? activeEdition.total
              : summary.novelPageProgress[itemNovel.id]?.total ||
                getNovelBookPageCount(itemNovel.id, editionVersion) ||
                1;
          const readPages =
            activeEdition?.read ?? summary.novelPageProgress[itemNovel.id]?.read ?? 0;
          const percent = Math.min(
            100,
            Math.max(0, activeEdition?.percent ?? summary.novelCompletions[itemNovel.id] ?? 0),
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
    } catch {
      return [];
    }
  }, [recentBooksProp, isOpen, effectiveNovels, activeUserId]);

  const [recentSearchItems, setRecentSearchItems] = useState<RecentSearchSelection[]>(() =>
    loadRecentSearchItems(activeUserId),
  );

  useEffect(() => {
    setRecentSearchItems(loadRecentSearchItems(activeUserId));
  }, [activeUserId, isOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUpdated = () => {
      setRecentSearchItems(loadRecentSearchItems(activeUserId));
    };
    window.addEventListener(RECENT_SEARCH_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(RECENT_SEARCH_UPDATED_EVENT, onUpdated);
  }, [activeUserId]);

  const effectiveRecentBooks = useMemo(() => {
    const rawBase = recentBooksProp ?? fallbackRecentBooks;
    const base = isOffline
      ? rawBase.filter((item) => offlineNovelIdSet.has(item.novel.id))
      : rawBase;
    if (!selectedAuthor && !selectedNovelId) return base;
    return base.filter((item) => {
      if (selectedAuthor && item.novel.author !== selectedAuthor) return false;
      if (selectedNovelId && item.novel.id !== selectedNovelId) return false;
      return true;
    });
  }, [recentBooksProp, fallbackRecentBooks, isOffline, offlineNovelIdSet, selectedAuthor, selectedNovelId]);

  const filteredRecentSearchItems = useMemo(() => {
    return recentSearchItems.filter((item) => {
      const meta = novelById.get(item.novelId);
      if (!meta) return false;
      if (selectedAuthor && meta.author !== selectedAuthor) return false;
      if (selectedNovelId && item.novelId !== selectedNovelId) return false;
      return true;
    });
  }, [recentSearchItems, novelById, selectedAuthor, selectedNovelId]);

  const filteredReadingHistory = useMemo<ReadingHistoryEntry[]>(() => {
    if (!isOpen) return [];
    try {
      const entries = getReadingHistoryEntries(activeUserId);
      return entries.filter((entry) => {
        if (!entry?.novelId || entry.readAt <= 0) return false;
        const meta = novelById.get(entry.novelId);
        if (!meta || meta.available === false) return false;
        if (selectedAuthor && meta.author !== selectedAuthor) return false;
        if (selectedNovelId && entry.novelId !== selectedNovelId) return false;
        return true;
      });
    } catch {
      return [];
    }
  }, [isOpen, activeUserId, novelById, selectedAuthor, selectedNovelId]);

  const latestReadNovelId = effectiveRecentBooks[0]?.novel.id ?? null;


  const recentBookEntries = useMemo<BlendedRecentEntry[]>(() => {
    const mergedBookEntries = new Map<
      string,
      { book: LibraryRecentBookItem; sortTs: number; matchedSearchItemId?: string }
    >();
    for (const rb of effectiveRecentBooks) {
      mergedBookEntries.set(rb.novel.id, { book: rb, sortTs: rb.timestamp });
    }

    const searchOnlyBooks: BlendedRecentEntry[] = [];
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'book') continue;
      if (mergedBookEntries.has(sel.novelId)) {
        const existing = mergedBookEntries.get(sel.novelId)!;
        if (sel.selectedAt > existing.sortTs) {
          existing.sortTs = sel.selectedAt;
        }
        existing.matchedSearchItemId = sel.id;
      } else {
        searchOnlyBooks.push({
          kind: 'search-selection',
          key: `recent-search:${sel.id}`,
          sortTs: sel.selectedAt,
          selection: sel,
          removable: true,
        });
      }
    }

    const readingBooks: BlendedRecentEntry[] = Array.from(mergedBookEntries.values()).map(
      ({ book, sortTs, matchedSearchItemId }) => ({
        kind: 'book-reading',
        key: `recent:${book.novel.id}`,
        sortTs,
        isLatestRead: book.novel.id === latestReadNovelId,
        book,
        matchedSearchItemId,
      }),
    );

    return [...readingBooks, ...searchOnlyBooks].sort((a, b) => b.sortTs - a.sortTs);
  }, [effectiveRecentBooks, filteredRecentSearchItems, latestReadNovelId]);

  const effectiveMaxRecentPerTab = isMobileViewport
    ? MAX_MOBILE_RECENT_PER_TAB
    : MAX_RECENT_PER_TAB;

  const blendedMostRecent = useMemo<BlendedRecentEntry[]>(() => {
    const nonBookSearchEntries: BlendedRecentEntry[] = filteredRecentSearchItems
      .filter((sel) => sel.kind !== 'book')
      .map((sel) => ({
        kind: 'search-selection',
        key: `recent-search:${sel.id}`,
        sortTs: sel.selectedAt,
        selection: sel,
        removable: true,
      }));

    const combined = [...recentBookEntries, ...nonBookSearchEntries].sort(
      (a, b) => b.sortTs - a.sortTs,
    );
    if (combined.length <= effectiveMaxRecentPerTab) return combined;

    const sliced = combined.slice(0, effectiveMaxRecentPerTab);
    if (latestReadNovelId && !sliced.some((e) => e.kind === 'book-reading' && e.isLatestRead)) {
      const latestEntry = recentBookEntries.find(
        (e) => e.kind === 'book-reading' && e.isLatestRead,
      );
      if (latestEntry) {
        return [...sliced.slice(0, effectiveMaxRecentPerTab - 1), latestEntry];
      }
    }
    return sliced;
  }, [recentBookEntries, filteredRecentSearchItems, latestReadNovelId, effectiveMaxRecentPerTab]);

  const recentItemsByTab = useMemo<Record<UnifiedSearchTab, BlendedRecentEntry[]>>(() => {
    const booksTab = recentBookEntries.slice(0, effectiveMaxRecentPerTab);

    // Characters: recent character search picks + recently encountered speakers in reading history
    const charMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'character') continue;
      const dedupeKey = `${sel.novelId}:${(sel.characterId || sel.title).toLowerCase()}`;
      if (!charMap.has(dedupeKey)) {
        charMap.set(dedupeKey, {
          kind: 'search-selection',
          key: `recent-char:${sel.id}`,
          sortTs: sel.selectedAt,
          selection: sel,
          removable: true,
        });
      }
    }
    for (const h of filteredReadingHistory) {
      const charId = (h.characterId || '').trim();
      const speaker = (h.speakerName || '').trim();
      if (!charId || !speaker) continue;
      if (NON_CHARACTER_SPEAKER_RE.test(charId) || NON_CHARACTER_SPEAKER_RE.test(speaker)) continue;
      const dedupeKey = `${h.novelId}:${charId.toLowerCase()}`;
      if (charMap.has(dedupeKey)) continue;
      const meta = novelById.get(h.novelId);
      if (!meta) continue;
      charMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-char-hist:${dedupeKey}`,
        sortTs: h.readAt,
        removable: false,
        selection: {
          id: `character:${h.novelId}:${charId}`,
          kind: 'character',
          selectedAt: h.readAt,
          novelId: h.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: speaker,
          subtitle: [meta.title, h.chapterTitle].filter(Boolean).join(' · '),
          snippet: h.text?.trim() ? h.text.trim().slice(0, 140) : undefined,
          characterId: charId,
        },
      });
    }
    const charactersTab = Array.from(charMap.values())
      .sort((a, b) => b.sortTs - a.sortTs)
      .slice(0, effectiveMaxRecentPerTab);

    const pickMostRecentDistinctBooks = (
      entries: BlendedRecentEntry[],
      limit: number,
    ): BlendedRecentEntry[] => {
      const sorted = [...entries].sort((a, b) => b.sortTs - a.sortTs);
      if (selectedNovelId) {
        return sorted.slice(0, limit);
      }
      const seenNovelIds = new Set<string>();
      const distinct: BlendedRecentEntry[] = [];
      const overflow: BlendedRecentEntry[] = [];
      for (const entry of sorted) {
        const novelId =
          entry.kind === 'book-reading' ? entry.book.novel.id : entry.selection.novelId;
        if (novelId && seenNovelIds.has(novelId)) {
          if (isMobileViewport) overflow.push(entry);
          continue;
        }
        if (novelId) seenNovelIds.add(novelId);
        distinct.push(entry);
        if (distinct.length >= limit) break;
      }
      if (isMobileViewport && distinct.length < limit && overflow.length > 0) {
        for (const extra of overflow) {
          distinct.push(extra);
          if (distinct.length >= limit) break;
        }
      }
      return distinct;
    };

    // Chapters: recent chapter search picks + most recently read chapters (one per book)
    const chapterMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'chapter') continue;
      const dedupeKey = sel.jumpTarget
        ? `${sel.novelId}:${sel.jumpTarget.version}:${sel.jumpTarget.chapterIndex}`
        : `sel:${sel.id}`;
      const existing = chapterMap.get(dedupeKey);
      if (!existing || sel.selectedAt > existing.sortTs) {
        chapterMap.set(dedupeKey, {
          kind: 'search-selection',
          key: `recent-ch:${sel.id}`,
          sortTs: sel.selectedAt,
          selection: sel,
          removable: true,
        });
      }
    }
    for (const h of filteredReadingHistory) {
      const dedupeKey = `${h.novelId}:${h.version}:${h.chapterIndex}`;
      const existing = chapterMap.get(dedupeKey);
      if (existing && existing.sortTs >= h.readAt) continue;
      const meta = novelById.get(h.novelId);
      if (!meta) continue;
      const chTitle = h.chapterTitle?.trim() || `Chapter ${h.chapterIndex + 1}`;
      chapterMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-ch-hist:${dedupeKey}`,
        sortTs: h.readAt,
        removable: false,
        selection: {
          id: `chapter-hist:${dedupeKey}`,
          kind: 'chapter',
          selectedAt: h.readAt,
          novelId: h.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: h.chapterTitle?.trim()
            ? `Ch. ${h.chapterIndex + 1} · ${h.chapterTitle.trim()}`
            : `Chapter ${h.chapterIndex + 1}`,
          subtitle: [meta.title, meta.author].filter(Boolean).join(' · '),
          jumpTarget: {
            novelId: h.novelId,
            version: h.version,
            chapterIndex: h.chapterIndex,
            sceneIndex: h.sceneIndex,
            dialogueIndex: h.dialogueIndex,
            chapterTitle: chTitle,
            sceneTitle: h.sceneTitle || '',
          },
        },
      });
    }
    const chaptersTab = pickMostRecentDistinctBooks(
      Array.from(chapterMap.values()),
      effectiveMaxRecentPerTab,
    );

    // Scenes: recent scene search picks + most recently read scenes (one per book)
    const sceneMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'scene') continue;
      const dedupeKey = sel.jumpTarget
        ? `${sel.novelId}:${sel.jumpTarget.version}:${sel.jumpTarget.chapterIndex}:${sel.jumpTarget.sceneIndex}`
        : `sel:${sel.id}`;
      const existing = sceneMap.get(dedupeKey);
      if (!existing || sel.selectedAt > existing.sortTs) {
        sceneMap.set(dedupeKey, {
          kind: 'search-selection',
          key: `recent-sc:${sel.id}`,
          sortTs: sel.selectedAt,
          selection: sel,
          removable: true,
        });
      }
    }
    for (const h of filteredReadingHistory) {
      const dedupeKey = `${h.novelId}:${h.version}:${h.chapterIndex}:${h.sceneIndex}`;
      const existing = sceneMap.get(dedupeKey);
      if (existing && existing.sortTs >= h.readAt) continue;
      const meta = novelById.get(h.novelId);
      if (!meta) continue;
      const sceneLabel = h.sceneTitle?.trim() || `Scene ${h.sceneIndex + 1}`;
      const chLabel = h.chapterTitle?.trim() || `Ch. ${h.chapterIndex + 1}`;
      sceneMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-sc-hist:${dedupeKey}`,
        sortTs: h.readAt,
        removable: false,
        selection: {
          id: `scene-hist:${dedupeKey}`,
          kind: 'scene',
          selectedAt: h.readAt,
          novelId: h.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: sceneLabel,
          subtitle: `${meta.title} · Ch. ${h.chapterIndex + 1}${h.chapterTitle ? ` (${h.chapterTitle})` : ''}`,
          jumpTarget: {
            novelId: h.novelId,
            version: h.version,
            chapterIndex: h.chapterIndex,
            sceneIndex: h.sceneIndex,
            dialogueIndex: h.dialogueIndex,
            chapterTitle: chLabel,
            sceneTitle: sceneLabel,
          },
        },
      });
    }
    const scenesTab = pickMostRecentDistinctBooks(
      Array.from(sceneMap.values()),
      effectiveMaxRecentPerTab,
    );

    // Full Text / Passages: recent passage search picks + most recently read passages (one per book)
    const passageMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'passage') continue;
      const dedupeKey = sel.jumpTarget
        ? `${sel.novelId}:${sel.jumpTarget.version}:${sel.jumpTarget.chapterIndex}:${sel.jumpTarget.sceneIndex}:${sel.jumpTarget.dialogueIndex}`
        : `sel:${sel.id}`;
      const existing = passageMap.get(dedupeKey);
      if (!existing || sel.selectedAt > existing.sortTs) {
        passageMap.set(dedupeKey, {
          kind: 'search-selection',
          key: `recent-txt:${sel.id}`,
          sortTs: sel.selectedAt,
          selection: sel,
          removable: true,
        });
      }
    }
    for (const h of filteredReadingHistory) {
      const text = (h.text || '').trim();
      if (!text) continue;
      const dedupeKey = `${h.novelId}:${h.version}:${h.chapterIndex}:${h.sceneIndex}:${h.dialogueIndex}`;
      const existing = passageMap.get(dedupeKey);
      if (existing && existing.sortTs >= h.readAt) continue;
      const meta = novelById.get(h.novelId);
      if (!meta) continue;
      passageMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-txt-hist:${dedupeKey}`,
        sortTs: h.readAt,
        removable: false,
        selection: {
          id: `passage-hist:${dedupeKey}`,
          kind: 'passage',
          selectedAt: h.readAt,
          novelId: h.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: meta.title,
          subtitle: [
            `Ch. ${h.chapterIndex + 1}`,
            h.chapterTitle,
            h.speakerName && !NON_CHARACTER_SPEAKER_RE.test(h.speakerName) ? h.speakerName : null,
          ]
            .filter(Boolean)
            .join(' · '),
          snippet: text.slice(0, 160),
          jumpTarget: {
            novelId: h.novelId,
            version: h.version,
            chapterIndex: h.chapterIndex,
            sceneIndex: h.sceneIndex,
            dialogueIndex: h.dialogueIndex,
            chapterTitle: h.chapterTitle || `Chapter ${h.chapterIndex + 1}`,
            sceneTitle: h.sceneTitle || '',
            matchText: text,
          },
        },
      });
    }
    const textTab = pickMostRecentDistinctBooks(
      Array.from(passageMap.values()),
      effectiveMaxRecentPerTab,
    );

    // Saved: most recent highlights & bookmarks (merged with recent search picks)
    const savedMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'highlight' && sel.kind !== 'bookmark') continue;
      const dedupeKey =
        sel.kind === 'highlight' && sel.highlightId
          ? `highlight:${sel.highlightId}`
          : sel.kind === 'bookmark' && sel.bookmarkId
            ? `bookmark:${sel.bookmarkId}`
            : `sel:${sel.id}`;
      savedMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-saved:${dedupeKey}`,
        sortTs: sel.selectedAt,
        selection: sel,
        removable: true,
      });
    }
    for (const hl of effectiveHighlights) {
      const meta = novelById.get(hl.novelId);
      if (!meta || meta.available === false) continue;
      if (selectedAuthor && meta.author !== selectedAuthor) continue;
      if (selectedNovelId && hl.novelId !== selectedNovelId) continue;
      const ts = hl.updatedAt || hl.timestamp || 0;
      const dedupeKey = `highlight:${hl.id}`;
      const existing = savedMap.get(dedupeKey);
      if (existing && existing.sortTs >= ts) continue;
      savedMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-saved:${dedupeKey}`,
        sortTs: ts,
        removable: existing?.kind === 'search-selection' ? existing.removable : false,
        selection: {
          id: dedupeKey,
          kind: 'highlight',
          selectedAt: ts,
          novelId: hl.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: meta.title,
          subtitle: [hl.chapterTitle, hl.sceneTitle].filter(Boolean).join(' — '),
          snippet: (hl.note || hl.text || '').trim().slice(0, 160) || undefined,
          highlightId: hl.id,
          jumpTarget: {
            novelId: hl.novelId,
            version: hl.version || 'unabridged',
            chapterIndex: hl.chapterIndex,
            sceneIndex: hl.sceneIndex,
            dialogueIndex: hl.dialogueIndex,
            chapterTitle: hl.chapterTitle,
            sceneTitle: hl.sceneTitle,
            matchText: hl.text,
          },
        },
      });
    }
    for (const bm of effectiveBookmarks) {
      const meta = novelById.get(bm.novelId);
      if (!meta || meta.available === false) continue;
      if (selectedAuthor && meta.author !== selectedAuthor) continue;
      if (selectedNovelId && bm.novelId !== selectedNovelId) continue;
      const ts = bm.updatedAt || bm.timestamp || 0;
      const dedupeKey = `bookmark:${bm.id}`;
      const existing = savedMap.get(dedupeKey);
      if (existing && existing.sortTs >= ts) continue;
      savedMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-saved:${dedupeKey}`,
        sortTs: ts,
        removable: existing?.kind === 'search-selection' ? existing.removable : false,
        selection: {
          id: dedupeKey,
          kind: 'bookmark',
          selectedAt: ts,
          novelId: bm.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: meta.title,
          subtitle: [bm.chapterTitle, bm.sceneTitle].filter(Boolean).join(' — '),
          snippet: (bm.note || bm.previewText || '').trim().slice(0, 160) || undefined,
          bookmarkId: bm.id,
          jumpTarget: {
            novelId: bm.novelId,
            version: bm.version || 'unabridged',
            chapterIndex: bm.chapterIndex,
            sceneIndex: bm.sceneIndex,
            dialogueIndex: bm.dialogueIndex,
            chapterTitle: bm.chapterTitle,
            sceneTitle: bm.sceneTitle,
            matchText: bm.previewText,
          },
        },
      });
    }
    const savedTab = Array.from(savedMap.values())
      .sort((a, b) => b.sortTs - a.sortTs)
      .slice(0, effectiveMaxRecentPerTab);

    // Companion: most recent AI Companion chats (merged with recent search picks)
    const chatMap = new Map<string, BlendedRecentEntry>();
    for (const sel of filteredRecentSearchItems) {
      if (sel.kind !== 'chat') continue;
      const dedupeKey = sel.chatId ? `chat:${sel.novelId}:${sel.chatId}` : `sel:${sel.id}`;
      chatMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-chat:${dedupeKey}`,
        sortTs: sel.selectedAt,
        selection: sel,
        removable: true,
      });
    }
    for (const session of bookChats) {
      const meta = novelById.get(session.novelId);
      if (!meta || meta.available === false) continue;
      if (selectedAuthor && meta.author !== selectedAuthor) continue;
      if (selectedNovelId && session.novelId !== selectedNovelId) continue;
      const ts = session.updatedAt || session.createdAt || 0;
      const dedupeKey = `chat:${session.novelId}:${session.id}`;
      const existing = chatMap.get(dedupeKey);
      if (existing && existing.sortTs >= ts) continue;
      const lastMsg =
        Array.isArray(session.messages) && session.messages.length > 0
          ? session.messages[session.messages.length - 1]?.text
          : '';
      const snippet = (lastMsg || session.contextExcerpt || '').trim().slice(0, 160) || undefined;
      chatMap.set(dedupeKey, {
        kind: 'search-selection',
        key: `recent-chat:${dedupeKey}`,
        sortTs: ts,
        removable: existing?.kind === 'search-selection' ? existing.removable : false,
        selection: {
          id: dedupeKey,
          kind: 'chat',
          selectedAt: ts,
          novelId: session.novelId,
          bookTitle: meta.title,
          bookAuthor: meta.author || '',
          title: session.title?.trim() || 'AI Companion Chat',
          subtitle: [meta.title, session.chapterTitle].filter(Boolean).join(' · '),
          snippet,
          chatId: session.id,
        },
      });
    }
    const companionTab = Array.from(chatMap.values())
      .sort((a, b) => b.sortTs - a.sortTs)
      .slice(0, effectiveMaxRecentPerTab);

    return {
      all: blendedMostRecent,
      books: booksTab,
      characters: charactersTab,
      chapters: chaptersTab,
      scenes: scenesTab,
      text: textTab,
      saved: savedTab,
      companion: companionTab,
    };
  }, [
    blendedMostRecent,
    recentBookEntries,
    filteredRecentSearchItems,
    filteredReadingHistory,
    effectiveHighlights,
    effectiveBookmarks,
    bookChats,
    novelById,
    selectedAuthor,
    selectedNovelId,
    effectiveMaxRecentPerTab,
    isMobileViewport,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(MOBILE_MODAL_MEDIA_QUERY);
    setIsMobileViewport(mql.matches);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }
    mql.addListener(handleChange);
    return () => mql.removeListener(handleChange);
  }, []);

  const activeEmptyRecentItems = recentItemsByTab[activeTab];
  const visibleEmptyRecentItems = useMemo(() => {
    if (isMobileViewport) {
      return activeEmptyRecentItems.slice(0, mobileRecentLimit);
    }
    return showAllRecents
      ? activeEmptyRecentItems
      : activeEmptyRecentItems.slice(0, INITIAL_VISIBLE_RECENT_ROWS);
  }, [activeEmptyRecentItems, isMobileViewport, mobileRecentLimit, showAllRecents]);
  const hiddenRecentCount = Math.max(
    0,
    activeEmptyRecentItems.length - visibleEmptyRecentItems.length,
  );
  const hasMoreMobileRecents = isMobileViewport && hiddenRecentCount > 0;

  const loadMoreMobileRecents = useCallback(() => {
    setMobileRecentLimit((prev) =>
      prev >= activeEmptyRecentItems.length
        ? prev
        : Math.min(activeEmptyRecentItems.length, prev + MOBILE_RECENT_BATCH_SIZE),
    );
  }, [activeEmptyRecentItems.length]);

  useEffect(() => {
    setShowAllRecents(false);
    setMobileRecentLimit(MOBILE_RECENT_INITIAL_BATCH);
  }, [isOpen, activeTab, selectedAuthor, selectedNovelId]);

  useEffect(() => {
    if (!isOpen || !hasMoreMobileRecents || query.trim().length >= 2) return;
    const rootEl = listRef.current;
    const sentinelEl = recentLoadMoreSentinelRef.current;
    if (!rootEl || !sentinelEl) return;

    if (typeof IntersectionObserver === 'function') {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            loadMoreMobileRecents();
          }
        },
        {
          root: rootEl,
          rootMargin: '0px 0px 180px 0px',
          threshold: 0.01,
        },
      );
      observer.observe(sentinelEl);
      return () => observer.disconnect();
    }
    return undefined;
  }, [isOpen, hasMoreMobileRecents, query, visibleEmptyRecentItems.length, loadMoreMobileRecents]);

  const flatItems = useMemo<FlatNavItem[]>(() => {
    if (query.trim().length < 2) {
      return visibleEmptyRecentItems.map((entry) =>
        entry.kind === 'book-reading'
          ? { type: 'recent' as const, key: entry.key, item: entry.book }
          : { type: 'recentSearch' as const, key: entry.key, item: entry.selection },
      );
    }

    const list: FlatNavItem[] = [];
    for (const item of topMatchItems) {
      list.push(item);
    }

    for (const category of unifiedRanking.categoryOrder) {
      if (category === 'books') {
        for (const book of sectionBooks) {
          list.push({ type: 'book', key: `book:${book.id}`, book });
        }
      } else if (category === 'characters') {
        for (const ch of sectionCharacters) {
          list.push({
            type: 'character',
            key: `character:${ch.novelId}:${ch.characterId}`,
            item: ch,
          });
        }
      } else if (category === 'saved') {
        for (const sv of sectionSaved) {
          list.push({ type: 'saved', key: sv.id, item: sv });
        }
      } else if (category === 'companion') {
        for (const chat of sectionChats) {
          list.push({ type: 'chat', key: chat.id, item: chat });
        }
      } else if (category === 'chapters') {
        for (const ch of sectionChapters) {
          list.push({ type: 'chapter', key: `chapter:${ch.id}`, item: ch });
        }
      } else if (category === 'scenes') {
        for (const sc of sectionScenes) {
          list.push({ type: 'scene', key: `scene:${sc.id}`, item: sc });
        }
      } else if (category === 'text') {
        for (const p of sectionPassages) {
          list.push({ type: 'passage', key: `passage:${p.novelId}:${p.id}`, item: p });
        }
      }
    }
    return list;
  }, [
    query,
    visibleEmptyRecentItems,
    topMatchItems,
    unifiedRanking.categoryOrder,
    sectionBooks,
    sectionCharacters,
    sectionSaved,
    sectionChats,
    sectionChapters,
    sectionScenes,
    sectionPassages,
  ]);

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>();
    flatItems.forEach((it, idx) => map.set(it.key, idx));
    return map;
  }, [flatItems]);

  useEffect(() => {
    if (activeIndex >= flatItems.length && flatItems.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, flatItems.length]);

  const handleActivateItem = useCallback(
    (entry: FlatNavItem) => {
      onClose();
      if (entry.type === 'recent') {
        if (onContinueReading) {
          onContinueReading(entry.item.novel.id, entry.item.editionVersion);
        } else {
          onSelectBook(entry.item.novel.id);
        }
        return;
      }
      if (entry.type === 'recentSearch') {
        const sel = entry.item;
        const { selectedAt: _ignoredTs, ...rest } = sel;
        setRecentSearchItems(recordRecentSearchItem(rest, activeUserId));

        if (sel.kind === 'book') {
          onSelectBook(sel.novelId);
          return;
        }
        if (sel.kind === 'character') {
          if (onSelectCharacter && sel.characterId) {
            onSelectCharacter(sel.novelId, sel.characterId);
          } else {
            onSelectBook(sel.novelId);
          }
          return;
        }
        if (sel.kind === 'highlight') {
          const matchedHighlight = sel.highlightId
            ? effectiveHighlights.find((h) => h.id === sel.highlightId)
            : undefined;
          if (matchedHighlight && onSelectHighlight) {
            onSelectHighlight(matchedHighlight);
          } else if (sel.jumpTarget) {
            onJumpToPassage(sel.jumpTarget);
          } else {
            onSelectBook(sel.novelId);
          }
          return;
        }
        if (sel.kind === 'bookmark') {
          const matchedBookmark = sel.bookmarkId
            ? effectiveBookmarks.find((b) => b.id === sel.bookmarkId)
            : undefined;
          if (matchedBookmark && onSelectBookmark) {
            onSelectBookmark(matchedBookmark);
          } else if (sel.jumpTarget) {
            onJumpToPassage(sel.jumpTarget);
          } else {
            onSelectBook(sel.novelId);
          }
          return;
        }
        if (sel.kind === 'chat') {
          const matchedChat = sel.chatId
            ? bookChats.find((c) => c.id === sel.chatId && c.novelId === sel.novelId)
            : undefined;
          if (matchedChat && onSelectChat) {
            onSelectChat(matchedChat);
          } else if (onSelectChat && sel.chatId) {
            void getBookChats(sel.novelId, activeUserId).then((list) => {
              const found = list.find((c) => c.id === sel.chatId);
              if (found) {
                onSelectChat(found);
              } else {
                onSelectBook(sel.novelId);
              }
            });
          } else {
            onSelectBook(sel.novelId);
          }
          return;
        }
        if (sel.jumpTarget) {
          onJumpToPassage(sel.jumpTarget);
        } else {
          onSelectBook(sel.novelId);
        }
        return;
      }
      if (entry.type === 'book') {
        setRecentSearchItems(
          recordRecentSearchItem(
            {
              id: `book:${entry.book.id}`,
              kind: 'book',
              novelId: entry.book.id,
              bookTitle: entry.book.title,
              bookAuthor: entry.book.author || '',
              title: entry.book.title,
              subtitle: [entry.book.author, entry.book.year].filter(Boolean).join(' · '),
            },
            activeUserId,
          ),
        );
        onSelectBook(entry.book.id);
        return;
      }
      if (entry.type === 'character') {
        setRecentSearchItems(
          recordRecentSearchItem(
            {
              id: `character:${entry.item.novelId}:${entry.item.characterId}`,
              kind: 'character',
              novelId: entry.item.novelId,
              bookTitle: entry.item.bookTitle,
              bookAuthor: entry.item.bookAuthor || '',
              title: entry.item.name,
              subtitle: [entry.item.bookTitle, entry.item.bookAuthor].filter(Boolean).join(' · '),
              snippet: entry.item.snippet || undefined,
              color: entry.item.color || undefined,
              characterId: entry.item.characterId,
            },
            activeUserId,
          ),
        );
        if (onSelectCharacter) {
          onSelectCharacter(entry.item.novelId, entry.item.characterId);
        } else {
          onSelectBook(entry.item.novelId);
        }
        return;
      }
      if (entry.type === 'saved') {
        if (entry.item.kind === 'highlight' && entry.item.highlight) {
          const hl = entry.item.highlight;
          const jumpTarget: LibraryPassageJumpTarget = {
            novelId: hl.novelId,
            version: hl.version || 'unabridged',
            chapterIndex: hl.chapterIndex,
            sceneIndex: hl.sceneIndex,
            dialogueIndex: hl.dialogueIndex,
            chapterTitle: hl.chapterTitle,
            sceneTitle: hl.sceneTitle,
            matchText: hl.text,
          };
          setRecentSearchItems(
            recordRecentSearchItem(
              {
                id: `highlight:${hl.id}`,
                kind: 'highlight',
                novelId: hl.novelId,
                bookTitle: entry.item.bookTitle,
                bookAuthor: entry.item.bookAuthor || '',
                title: entry.item.bookTitle,
                subtitle: [entry.item.chapterTitle, entry.item.sceneTitle]
                  .filter(Boolean)
                  .join(' — '),
                snippet: entry.item.noteSnippet || entry.item.snippet || undefined,
                highlightId: hl.id,
                jumpTarget,
              },
              activeUserId,
            ),
          );
          if (onSelectHighlight) {
            onSelectHighlight(hl);
          } else {
            onJumpToPassage(jumpTarget);
          }
          return;
        }
        if (entry.item.kind === 'bookmark' && entry.item.bookmark) {
          const bm = entry.item.bookmark;
          const jumpTarget: LibraryPassageJumpTarget = {
            novelId: bm.novelId,
            version: bm.version || 'unabridged',
            chapterIndex: bm.chapterIndex,
            sceneIndex: bm.sceneIndex,
            dialogueIndex: bm.dialogueIndex,
            chapterTitle: bm.chapterTitle,
            sceneTitle: bm.sceneTitle,
            matchText: bm.previewText,
          };
          setRecentSearchItems(
            recordRecentSearchItem(
              {
                id: `bookmark:${bm.id}`,
                kind: 'bookmark',
                novelId: bm.novelId,
                bookTitle: entry.item.bookTitle,
                bookAuthor: entry.item.bookAuthor || '',
                title: entry.item.bookTitle,
                subtitle: [entry.item.chapterTitle, entry.item.sceneTitle]
                  .filter(Boolean)
                  .join(' — '),
                snippet: entry.item.noteSnippet || entry.item.snippet || undefined,
                bookmarkId: bm.id,
                jumpTarget,
              },
              activeUserId,
            ),
          );
          if (onSelectBookmark) {
            onSelectBookmark(bm);
          } else {
            onJumpToPassage(jumpTarget);
          }
          return;
        }
        return;
      }
      if (entry.type === 'chat') {
        setRecentSearchItems(
          recordRecentSearchItem(
            {
              id: `chat:${entry.item.novelId}:${entry.item.session.id}`,
              kind: 'chat',
              novelId: entry.item.novelId,
              bookTitle: entry.item.bookTitle,
              bookAuthor: entry.item.bookAuthor || '',
              title: entry.item.title,
              subtitle: [entry.item.bookTitle, entry.item.chapterTitle]
                .filter(Boolean)
                .join(' · '),
              snippet: entry.item.snippet || undefined,
              chatId: entry.item.session.id,
            },
            activeUserId,
          ),
        );
        if (onSelectChat) {
          onSelectChat(entry.item.session);
        } else {
          onSelectBook(entry.item.novelId);
        }
        return;
      }
      if (entry.type === 'chapter') {
        const jumpTarget: LibraryPassageJumpTarget = {
          novelId: entry.item.novelId,
          version: entry.item.version,
          chapterIndex: entry.item.chapterIndex,
          sceneIndex: entry.item.sceneIndex,
          dialogueIndex: 0,
          chapterTitle: entry.item.chapterTitle,
          sceneTitle: '',
        };
        setRecentSearchItems(
          recordRecentSearchItem(
            {
              id: `chapter:${entry.item.id}`,
              kind: 'chapter',
              novelId: entry.item.novelId,
              bookTitle: entry.item.bookTitle,
              bookAuthor: entry.item.bookAuthor || '',
              title: `Ch. ${entry.item.chapterNumber} · ${entry.item.chapterTitle}`,
              subtitle: [entry.item.bookTitle, entry.item.bookAuthor].filter(Boolean).join(' · '),
              jumpTarget,
            },
            activeUserId,
          ),
        );
        onJumpToPassage(jumpTarget);
        return;
      }
      if (entry.type === 'scene') {
        const jumpTarget: LibraryPassageJumpTarget = {
          novelId: entry.item.novelId,
          version: entry.item.version,
          chapterIndex: entry.item.chapterIndex,
          sceneIndex: entry.item.sceneIndex,
          dialogueIndex: 0,
          chapterTitle: entry.item.chapterTitle,
          sceneTitle: entry.item.sceneTitle,
        };
        setRecentSearchItems(
          recordRecentSearchItem(
            {
              id: `scene:${entry.item.id}`,
              kind: 'scene',
              novelId: entry.item.novelId,
              bookTitle: entry.item.bookTitle,
              bookAuthor: entry.item.bookAuthor || '',
              title: entry.item.sceneTitle || entry.item.title,
              subtitle: `${entry.item.bookTitle} · Ch. ${entry.item.chapterNumber}${
                entry.item.chapterTitle ? ` (${entry.item.chapterTitle})` : ''
              }`,
              jumpTarget,
            },
            activeUserId,
          ),
        );
        onJumpToPassage(jumpTarget);
        return;
      }
      const jumpTarget: LibraryPassageJumpTarget = {
        novelId: entry.item.novelId,
        version: entry.item.version,
        chapterIndex: entry.item.chapterIndex,
        sceneIndex: entry.item.sceneIndex,
        dialogueIndex: entry.item.dialogueIndex,
        chapterTitle: entry.item.chapterTitle,
        sceneTitle: entry.item.sceneTitle,
        matchText: entry.item.text,
      };
      const cleanSnippet = entry.item.snippet.replace(/\[\[\/?H\]\]/gi, '').trim();
      setRecentSearchItems(
        recordRecentSearchItem(
          {
            id: `passage:${entry.item.novelId}:${entry.item.id}`,
            kind: 'passage',
            novelId: entry.item.novelId,
            bookTitle: entry.item.bookTitle,
            bookAuthor: entry.item.bookAuthor || '',
            title: entry.item.bookTitle,
            subtitle: [
              `Ch. ${entry.item.chapterNumber}`,
              entry.item.chapterTitle,
              entry.item.speakerName,
            ]
              .filter(Boolean)
              .join(' · '),
            snippet: cleanSnippet || entry.item.text,
            jumpTarget,
          },
          activeUserId,
        ),
      );
      onJumpToPassage(jumpTarget);
    },
    [
      activeUserId,
      bookChats,
      effectiveBookmarks,
      effectiveHighlights,
      onClose,
      onSelectBook,
      onContinueReading,
      onSelectCharacter,
      onSelectHighlight,
      onSelectBookmark,
      onSelectChat,
      onJumpToPassage,
    ],
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (flatItems.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(prev + 1, flatItems.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter' && document.activeElement === activeInputRef.current) {
        const target = flatItems[activeIndex];
        if (target) {
          e.preventDefault();
          handleActivateItem(target);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, flatItems, activeIndex, onClose, handleActivateItem, activeInputRef]);

  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-result-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const activeFilterCount = (selectedAuthor ? 1 : 0) + (selectedNovelId ? 1 : 0);
  const displayTotalBooks = dedupedBooks.length;
  const displayTotalCharacters = hasMoreCharacters ? totalCharacters : dedupedCharacters.length;
  const displayTotalSaved = dedupedSaved.length;
  const displayTotalChats = dedupedChats.length;
  const displayTotalChapters = hasMoreChapters ? totalChapters : dedupedChapters.length;
  const displayTotalScenes = hasMoreScenes ? totalScenes : dedupedScenes.length;
  const displayTotalPassages =
    hasMorePassages || totalPassagesCapped ? totalPassages : dedupedPassages.length;
  const totalAllCount =
    displayTotalBooks +
    displayTotalCharacters +
    displayTotalSaved +
    displayTotalChats +
    displayTotalChapters +
    displayTotalScenes +
    displayTotalPassages;
  const hasAnyResults = flatItems.length > 0;
  const highlightQuery = activeServerScope !== null && effectiveQuery ? effectiveQuery : query;

  const isSearchActive = trimmedQuery.length >= 2;
  const hasServerScopeForCurrentKey = (scope: Exclude<ServerSearchScope, 'all'>) =>
    Boolean(currentSearchKey) &&
    fetchedScopesKey === currentSearchKey &&
    (fetchedScopes.has('all') || fetchedScopes.has(scope));
  const isActiveScopeFetched =
    activeServerScope === null ||
    (Boolean(currentSearchKey) &&
      fetchedScopesKey === currentSearchKey &&
      (fetchedScopes.has(activeServerScope) || fetchedScopes.has('all')));

  const tabs: Array<{ id: UnifiedSearchTab; label: string; count?: number; capped?: boolean }> = [
    { id: 'all', label: getLocalizedSearchTabLabel('all', t) },
    {
      id: 'books',
      label: getLocalizedSearchTabLabel('books', t),
      count: isSearchActive
        ? shouldMatchBooks
          ? displayTotalBooks
          : undefined
        : recentItemsByTab.books.length,
    },
    {
      id: 'characters',
      label: getLocalizedSearchTabLabel('characters', t),
      count: isSearchActive
        ? hasServerScopeForCurrentKey('characters')
          ? displayTotalCharacters
          : undefined
        : recentItemsByTab.characters.length,
    },
    {
      id: 'chapters',
      label: getLocalizedSearchTabLabel('chapters', t),
      count: isSearchActive
        ? hasServerScopeForCurrentKey('chapters')
          ? displayTotalChapters
          : undefined
        : recentItemsByTab.chapters.length,
    },
    {
      id: 'scenes',
      label: getLocalizedSearchTabLabel('scenes', t),
      count: isSearchActive
        ? hasServerScopeForCurrentKey('scenes')
          ? displayTotalScenes
          : undefined
        : recentItemsByTab.scenes.length,
    },
    {
      id: 'text',
      label: getLocalizedSearchTabLabel('text', t),
      count: isSearchActive
        ? hasServerScopeForCurrentKey('text')
          ? displayTotalPassages
          : undefined
        : recentItemsByTab.text.length,
      capped:
        isSearchActive && hasServerScopeForCurrentKey('text') ? totalPassagesCapped : false,
    },
    {
      id: 'saved',
      label: getLocalizedSearchTabLabel('saved', t),
      count: isSearchActive
        ? shouldMatchSaved
          ? displayTotalSaved
          : undefined
        : recentItemsByTab.saved.length,
    },
    {
      id: 'companion',
      label: getLocalizedSearchTabLabel('companion', t),
      count: isSearchActive
        ? shouldMatchChats
          ? displayTotalChats
          : undefined
        : recentItemsByTab.companion.length,
    },
  ];

  const renderBookThumb = (novelId: string) => {
    const meta = novelById.get(novelId);
    const coverUrl = meta?.coverImage
      ? resolveBackendUrl(resolveCoverThumbnail(meta.coverImage))
      : null;
    if (coverUrl) {
      return (
        <img
          src={coverUrl}
          alt=""
          width={36}
          height={54}
          loading="lazy"
          decoding="async"
          className="w-9 h-[54px] object-cover rounded shrink-0 border border-black/15 mt-0.5"
        />
      );
    }
    return (
      <div
        className={cn(
          'w-9 h-[54px] rounded shrink-0 flex items-center justify-center mt-0.5 border',
          isDarkMode
            ? 'bg-[#221d18] border-[#332c24] text-[#7a7064]'
            : 'bg-[#f1ece4] border-[#e0d8cc] text-[#8d8275]',
        )}
      >
        <BookOpen className="w-4 h-4" />
      </div>
    );
  };

  const panelContent = (
    <motion.div
      initial={{ opacity: 0, y: isInline ? 6 : 12, scale: isInline ? 0.995 : 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: isInline ? 4 : 8, scale: isInline ? 0.995 : 0.985 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      onPointerDown={(e) => {
        backdropPointerDownRef.current = false;
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      role={isInline ? 'region' : 'dialog'}
      aria-modal={isInline ? undefined : true}
      aria-label={t('searchLibrary')}
      className={cn(
        'flex flex-col w-full overflow-hidden shadow-2xl border',
        isInline
          ? 'max-h-[calc(100dvh-5.25rem)] rounded-xl'
          : isMaximized
            ? 'modal-maximized-panel sm:rounded-xl'
            : 'max-w-3xl max-h-[min(90dvh,var(--modal-safe-max-h))] rounded-xl',
        isDarkMode
          ? 'bg-[#15120f] border-[#2e2822] text-[#ece6dd]'
          : 'bg-[#dcc7a5] border-[#ad9168] text-[#1c1814]',
      )}
    >
      {/* Header + Unified Search Input + Scope Tabs */}
      <div
        className={cn(
          'px-4 pb-0 border-b shrink-0',
          isInline ? 'pt-2' : 'pt-3.5',
          isDarkMode ? 'border-[#28221c] bg-[#191511]' : 'border-[#e8e2d8] bg-[#decaa9]',
        )}
      >
        {!isInline && (
          <>
            <div className="flex items-center justify-between gap-2 sm:gap-3 mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Search
                  className={cn(
                    'w-4 h-4 shrink-0',
                    isDarkMode ? 'text-amber-400/90' : 'text-amber-700',
                  )}
                />
                <h2 className="font-serif font-semibold text-base tracking-tight truncate">
                  {t('searchLibrary')}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  aria-expanded={showFilters}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 h-9 sm:h-7 rounded-md text-xs font-sans transition-colors cursor-pointer border',
                    showFilters || activeFilterCount > 0
                      ? isDarkMode
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                        : 'bg-[#d5bb90] border-amber-300 text-amber-900'
                      : isDarkMode
                        ? 'bg-transparent border-[#2e2822] text-[#a79c8e] hover:text-[#ece6dd] hover:bg-[#241f1a]'
                        : 'bg-transparent border-[#e2dad0] text-[#5c5349] hover:text-[#1c1814] hover:bg-[#f4efe7]',
                  )}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('filter')}</span>
                  {activeFilterCount > 0 && (
                    <span className="tabular-nums font-medium">({activeFilterCount})</span>
                  )}
                </button>
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    'p-1.5 rounded-md',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-[#241f1a]'
                      : 'text-[#4e3621] hover:text-[#1c1814] hover:bg-[#efeae2]',
                  )}
                />
                <ModalCloseButton
                  onClick={handleClose}
                  isDarkMode={isDarkMode}
                  ariaLabel={t('close')}
                />
              </div>
            </div>

            {/* Search Bar */}
            <div className="flex items-center gap-2">
              <div
                className={cn(
                  'flex-1 min-w-0 flex items-center gap-2 h-10 px-3 rounded-lg border transition-colors',
                  isDarkMode
                    ? 'bg-[#120f0c] border-[#332c25] focus-within:border-amber-500/60'
                    : 'bg-[#efe5d4] border-[#b49870] focus-within:border-amber-700/70',
                )}
              >
                <Search
                  className={cn(
                    'w-4 h-4 shrink-0 pointer-events-none',
                    isDarkMode ? 'text-[#8c8275]' : 'text-[#6e5538]',
                  )}
                />
                {activeTab !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      handleSwitchTab('all');
                      activeInputRef.current?.focus();
                    }}
                    title={t('searchingScopeOnly', { scope: getLocalizedSearchTabLabel(activeTab, t) })}
                    aria-label={t('removeSearchScope', { scope: getLocalizedSearchTabLabel(activeTab, t) })}
                    className={cn(
                      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-sans font-medium shrink-0 transition-colors cursor-pointer border',
                      isDarkMode
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25'
                        : 'bg-[#d5bb90] border-amber-300/80 text-amber-900 hover:bg-amber-100/80',
                    )}
                  >
                    <span>{getLocalizedSearchTabLabel(activeTab, t)}</span>
                    <X className="w-2.5 h-2.5 opacity-75" />
                  </button>
                )}
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSkipAutoCorrectForQuery(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !query && activeTab !== 'all') {
                      e.preventDefault();
                      handleSwitchTab('all');
                    }
                  }}
                  placeholder={getLocalizedSearchTabPlaceholder(activeTab, t)}
                  aria-label={getLocalizedSearchTabPlaceholder(activeTab, t)}
                  className={cn(
                    'w-full bg-transparent text-sm font-sans outline-none min-w-0',
                    isDarkMode
                      ? 'text-[#f3eee7] placeholder:text-[#786e63]'
                      : 'text-[#1c1814] placeholder:text-[#7a6449]',
                  )}
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  {isLoading && (
                    <Loader2
                      className={cn(
                        'w-4 h-4 animate-spin',
                        isDarkMode ? 'text-amber-400/80' : 'text-amber-700',
                      )}
                    />
                  )}
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setSkipAutoCorrectForQuery(null);
                        activeInputRef.current?.focus();
                      }}
                      aria-label="Clear search query"
                      className={cn(
                        'h-7 w-7 inline-flex items-center justify-center rounded transition-colors cursor-pointer touch-manipulation',
                        isDarkMode
                          ? 'text-[#8c8275] hover:text-[#ece6dd]'
                          : 'text-[#5c4429] hover:text-[#1c1814]',
                      )}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className={cn(
                  'sm:hidden h-10 px-3 rounded-lg text-sm font-sans font-medium shrink-0 border transition-colors cursor-pointer touch-manipulation',
                  isDarkMode
                    ? 'border-[#332c25] bg-[#211c17] text-amber-300 active:bg-[#2d261f]'
                    : 'border-[#9b7d53] bg-[#d4bc95] text-[#2b1a0c] active:bg-[#c7ac82]',
                )}
              >
                {t('cancel')}
              </button>
            </div>
          </>
        )}

        {/* Inline header row: Scope Tabs + Filter + Close in one sleek bar */}
        {isInline && (
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Search categories"
              className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar min-w-0"
            >
              {tabs.map((tab) => {
                const isSelected = activeTab === tab.id;
                const showCount =
                  typeof tab.count === 'number' && (isSearchActive || tab.count > 0);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSwitchTab(tab.id)}
                    className={cn(
                      'px-2 py-2 text-xs font-sans font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5',
                      isSelected
                        ? isDarkMode
                          ? 'border-amber-400 text-amber-200'
                          : 'border-amber-700 text-amber-950'
                        : isDarkMode
                          ? 'border-transparent text-[#9c9284] hover:text-[#ece6dd]'
                          : 'border-transparent text-[#4e3621] hover:text-[#1c1814]',
                    )}
                  >
                    <span>{tab.label}</span>
                    {showCount && (
                      <span
                        className={cn(
                          'text-[11px] tabular-nums',
                          isSelected
                            ? isDarkMode
                              ? 'text-amber-300/90'
                              : 'text-amber-800'
                            : isDarkMode
                              ? 'text-[#73695e]'
                              : 'text-[#92877a]',
                        )}
                      >
                        {tab.capped
                          ? `${tab.count.toLocaleString()}+`
                          : tab.count.toLocaleString()}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pb-1">
              {isLoading && (
                <Loader2
                  className={cn(
                    'w-3.5 h-3.5 animate-spin',
                    isDarkMode ? 'text-amber-400/80' : 'text-amber-700',
                  )}
                />
              )}
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2 h-7 rounded-md text-xs font-sans transition-colors cursor-pointer border',
                  showFilters || activeFilterCount > 0
                    ? isDarkMode
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                      : 'bg-[#d5bb90] border-amber-300 text-amber-900'
                    : isDarkMode
                      ? 'bg-transparent border-[#2e2822] text-[#a79c8e] hover:text-[#ece6dd] hover:bg-[#241f1a]'
                      : 'bg-transparent border-[#e2dad0] text-[#5c5349] hover:text-[#1c1814] hover:bg-[#f4efe7]',
                )}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{t('filter')}</span>
                {activeFilterCount > 0 && (
                  <span className="tabular-nums font-medium">({activeFilterCount})</span>
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close library search"
                className={cn(
                  'h-9 px-2.5 md:h-7 md:w-7 md:px-0 inline-flex items-center justify-center gap-1 rounded-md border md:border-transparent text-xs font-sans font-medium transition-colors cursor-pointer touch-manipulation shrink-0',
                  isDarkMode
                    ? 'border-[#332c25] bg-[#211c17] md:bg-transparent text-[#ece6dd] md:text-[#9c9284] hover:text-[#ece6dd] hover:bg-[#241f1a]'
                    : 'border-[#9b7d53] bg-[#d4bc95] md:bg-transparent text-[#21150c] md:text-[#4e3621] hover:text-[#1c1814] hover:bg-[#efeae2]',
                )}
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0" />
                <span className="md:hidden">{t('close')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Optional Author / Book Filters */}
        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pb-2.5 pt-2 border-t border-dashed border-current/10">
            <label className="flex flex-col gap-1">
              <span
                className={cn(
                  'text-[11px] font-sans uppercase tracking-wider',
                  isDarkMode ? 'text-[#8f8578]' : 'text-[#766c60]',
                )}
              >
                {t('author')}
              </span>
              <select
                value={selectedAuthor}
                onChange={(e) => setSelectedAuthor(e.target.value)}
                className={cn(
                  'h-8 px-2.5 rounded-md text-xs font-sans border outline-none cursor-pointer',
                  isDarkMode
                    ? 'bg-[#120f0c] border-[#332c25] text-[#ece6dd]'
                    : 'bg-[#decaa9] border-[#dcd3c6] text-[#1c1814]',
                )}
              >
                <option value="">{t('allAuthorsCount', { count: authorsList.length })}</option>
                {authorsList.map((author) => (
                  <option key={author} value={author}>
                    {author}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col gap-1">
              <span
                className={cn(
                  'text-[11px] font-sans uppercase tracking-wider',
                  isDarkMode ? 'text-[#8f8578]' : 'text-[#766c60]',
                )}
              >
                {t('bookLabel')}
              </span>
              <SearchableBookDropdown
                value={selectedNovelId}
                onChange={setSelectedNovelId}
                isDarkMode={isDarkMode}
                ariaLabel={t('filterByBook')}
                placeholder={t('searchBooksPlaceholder')}
                allOption={{
                  value: '',
                  label: t('allBooks'),
                  count: filteredBooksForSelect.length,
                }}
                options={filteredBooksForSelect.map((book) => ({
                  value: book.id,
                  label: isNonEnglish ? trBook(book.title) : book.title,
                  subtitle: book.author || undefined,
                  searchText: book.title,
                }))}
                className="w-full"
              />
            </div>

            {activeFilterCount > 0 && (
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAuthor('');
                    setSelectedNovelId('');
                  }}
                  className={cn(
                    'text-[11px] font-sans underline underline-offset-2 cursor-pointer',
                    isDarkMode
                      ? 'text-amber-300/80 hover:text-amber-200'
                      : 'text-amber-800 hover:text-amber-950',
                  )}
                >
                  {t('resetFilters')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Unified Scope Tabs (Modal Mode) */}
        {!isInline && (
          <div
            role="tablist"
            aria-label="Search categories"
            className="flex items-center gap-1 sm:gap-2 mt-2.5 overflow-x-auto no-scrollbar"
          >
            {tabs.map((tab) => {
              const isSelected = activeTab === tab.id;
              const showCount =
                typeof tab.count === 'number' && (isSearchActive || tab.count > 0);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSwitchTab(tab.id)}
                  className={cn(
                    'px-2.5 py-2 text-xs font-sans font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5',
                    isSelected
                      ? isDarkMode
                        ? 'border-amber-400 text-amber-200'
                        : 'border-amber-700 text-amber-950'
                      : isDarkMode
                        ? 'border-transparent text-[#9c9284] hover:text-[#ece6dd]'
                        : 'border-transparent text-[#4e3621] hover:text-[#1c1814]',
                  )}
                >
                  <span>{tab.label}</span>
                  {showCount && (
                    <span
                      className={cn(
                        'text-[11px] tabular-nums',
                        isSelected
                          ? isDarkMode
                            ? 'text-amber-300/90'
                            : 'text-amber-800'
                          : isDarkMode
                            ? 'text-[#73695e]'
                            : 'text-[#92877a]',
                      )}
                    >
                      {tab.capped
                        ? `${tab.count.toLocaleString()}+`
                        : tab.count.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

            {/* Results Area */}
            <div
              ref={listRef}
              onScroll={(e) => {
                if (!hasMoreMobileRecents || query.trim().length >= 2) return;
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight <= 180) {
                  loadMoreMobileRecents();
                }
              }}
              className="flex-1 overflow-y-auto px-4 py-3 space-y-4 min-h-[300px]"
            >
              {/* Empty initial state: Per-tab Most Recent items + Example Queries */}
              {query.trim().length < 2 && (
                <SearchEmptyRecentView
                  activeTab={activeTab}
                  isDarkMode={isDarkMode}
                  activeUserId={activeUserId}
                  activeEmptyRecentItems={activeEmptyRecentItems}
                  visibleEmptyRecentItems={visibleEmptyRecentItems}
                  hiddenRecentCount={hiddenRecentCount}
                  isMobileViewport={isMobileViewport}
                  hasMoreMobileRecents={hasMoreMobileRecents}
                  showAllRecents={showAllRecents}
                  setShowAllRecents={setShowAllRecents}
                  loadMoreMobileRecents={loadMoreMobileRecents}
                  recentLoadMoreSentinelRef={recentLoadMoreSentinelRef}
                  indexByKey={indexByKey}
                  activeIndex={activeIndex}
                  setActiveIndex={setActiveIndex}
                  currentlyReadingSet={currentlyReadingSet}
                  onClose={onClose}
                  onSelectBook={onSelectBook}
                  onToggleCurrentlyReading={onToggleCurrentlyReading}
                  onToggleSectionBookmark={onToggleSectionBookmark}
                  isSectionBookmarked={isSectionBookmarked}
                  handleActivateItem={handleActivateItem}
                  renderBookThumb={renderBookThumb}
                  setRecentSearchItems={setRecentSearchItems}
                  onSelectExampleQuery={(exampleQuery) => {
                    setQuery(exampleQuery);
                    setSkipAutoCorrectForQuery(null);
                    activeInputRef.current?.focus();
                  }}
                />
              )}

              {/* Multilanguage Surface-Translation Query Notice */}
              {isSearchActive &&
                activeServerScope !== null &&
                translatedFromQuery &&
                translatedQuery && (
                  <div
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs font-sans flex flex-wrap items-center justify-between gap-2',
                      isDarkMode
                        ? 'bg-sky-500/10 border-sky-500/25 text-sky-100'
                        : 'bg-[#dce7ee]/90 border-sky-700/25 text-sky-950',
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Languages className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span>
                        {t('translatedFromQuery', { query: translatedFromQuery })} &rarr;{' '}
                        <strong className="font-semibold">&ldquo;{translatedQuery}&rdquo;</strong>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSkipAutoCorrectForQuery(translatedFromQuery)}
                      className="underline underline-offset-2 opacity-80 hover:opacity-100 cursor-pointer"
                    >
                      Search literally for &ldquo;{translatedFromQuery}&rdquo;
                    </button>
                  </div>
                )}

              {/* Spelling Correction Notice */}
              {isSearchActive && activeServerScope !== null && autoCorrectedFrom && effectiveQuery && (
                <div
                  className={cn(
                    'rounded-lg border px-3 py-2 text-xs font-sans flex flex-wrap items-center justify-between gap-2',
                    isDarkMode
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-100'
                      : 'bg-[#d5bb90]/90 border-amber-200 text-amber-950',
                  )}
                >
                  <span>
                    {t('showingResultsFor')}{' '}
                    <strong className="font-semibold">&ldquo;{effectiveQuery}&rdquo;</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSkipAutoCorrectForQuery(autoCorrectedFrom)}
                    className="underline underline-offset-2 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    Search instead for &ldquo;{autoCorrectedFrom}&rdquo;
                  </button>
                </div>
              )}

              {isSearchActive && activeServerScope !== null && !autoCorrectedFrom && didYouMean && (
                <div
                  className={cn(
                    'rounded-lg border px-3 py-2 text-xs font-sans flex items-center gap-2',
                    isDarkMode
                      ? 'bg-[#1b1713] border-[#2f2821] text-[#cfc6b9]'
                      : 'bg-[#decaa9] border-[#ad9168] text-[#3d362e]',
                  )}
                >
                  <span>{t('didYouMean')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(didYouMean);
                      setSkipAutoCorrectForQuery(null);
                    }}
                    className={cn(
                      'font-semibold underline underline-offset-2 cursor-pointer',
                      isDarkMode ? 'text-amber-300 hover:text-amber-200' : 'text-amber-800 hover:text-amber-950',
                    )}
                  >
                    {didYouMean}
                  </button>
                  <span>?</span>
                </div>
              )}

              {/* Expanded Literary Terms Bar */}
              {(activeTab === 'all' || activeTab === 'text') &&
                expandedTerms.length > 0 &&
                isSearchActive && (
                  <div
                    className={cn(
                      'text-[11px] font-sans flex flex-wrap items-center gap-1.5',
                      isDarkMode ? 'text-[#9a9083]' : 'text-[#4e3621]',
                    )}
                  >
                    <Sparkles className="w-3 h-3 opacity-75 shrink-0" />
                    <span>Related literary terms:</span>
                    {expandedTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setQuery(term);
                          setSkipAutoCorrectForQuery(null);
                        }}
                        className={cn(
                          'px-1.5 py-0.5 rounded border text-[11px] transition-colors cursor-pointer',
                          isDarkMode
                            ? 'bg-[#1c1814] border-[#2e2822] text-[#d6cdc0] hover:border-amber-500/40'
                            : 'bg-[#decaa9] border-[#ad9168] text-[#3a332b] hover:border-amber-700/40',
                        )}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                )}

              {/* Error banner */}
              {errorMsg && activeServerScope !== null && (
                <div
                  className={cn(
                    'rounded-lg border px-3.5 py-3 text-xs font-sans flex items-center justify-between gap-3',
                    isDarkMode
                      ? 'bg-red-950/30 border-red-900/50 text-red-200'
                      : 'bg-red-50 border-red-200 text-red-800',
                  )}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() =>
                      void executeServerSearch(query, {
                        mode: 'keyword',
                        scope: activeServerScope,
                        author: selectedAuthor,
                        novelId: selectedNovelId,
                        offset: 0,
                        append: false,
                        exact: exactOverride,
                        progressiveSemantic: false,
                        searchKey: currentSearchKey,
                      })
                    }
                    className="underline underline-offset-2 font-medium shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Loading state when nothing is visible yet */}
              {(isLoading ||
                (isEnhancingSemantic && (activeTab === 'all' || activeTab === 'text'))) &&
                !hasAnyResults &&
                activeServerScope !== null &&
                isSearchActive && (
                  <div className="py-12 flex flex-col items-center justify-center gap-2.5">
                    <Loader2
                      className={cn(
                        'w-5 h-5 animate-spin',
                        isDarkMode ? 'text-amber-400/80' : 'text-amber-700',
                      )}
                    />
                    <p
                      className={cn(
                        'text-xs font-sans',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#4e3621]',
                      )}
                    >
                      {isEnhancingSemantic && !isLoading
                        ? getLocalizedSearchLoadingLabel('text', t)
                        : getLocalizedSearchLoadingLabel(activeServerScope, t)}
                    </p>
                  </div>
                )}

              {/* No matches state */}
              {isActiveScopeFetched &&
                !isLoading &&
                !(isEnhancingSemantic && (activeTab === 'all' || activeTab === 'text')) &&
                !errorMsg &&
                isSearchActive &&
                !hasAnyResults && (
                  <div className="py-10 px-4 text-center max-w-md mx-auto">
                    <p
                      className={cn(
                        'font-serif text-base mb-1',
                        isDarkMode ? 'text-[#e5ddd2]' : 'text-[#29231d]',
                      )}
                    >
                      {t('noSearchResults')}: &ldquo;{trimmedQuery}&rdquo;
                    </p>
                    <p
                      className={cn(
                        'text-xs font-sans',
                        isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
                      )}
                    >
                      {activeTab === 'saved'
                        ? 'Highlights, notes, tags, and bookmarks you save while reading will appear here.'
                        : activeTab === 'companion'
                          ? 'Saved AI Reading Companion conversations will appear here as you chat about books.'
                          : 'Try fewer words, broader phrasing, clearing filters, or running semantic search by meaning.'}
                    </p>
                    {(activeTab === 'all' || activeTab === 'text') &&
                      activePassageMode !== 'hybrid' &&
                      shouldRunSemanticStage(trimmedQuery, exactOverride) && (
                        <div className="mt-4 flex justify-center">
                          <button
                            type="button"
                            onClick={() => void triggerSemanticSearch()}
                            disabled={isEnhancingSemantic}
                            className={cn(
                              'px-3.5 py-2 rounded-md text-xs font-sans font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'bg-[#211c17] border-amber-500/40 text-amber-200 hover:bg-[#2a231c] hover:border-amber-400/60'
                                : 'bg-[#decaa9] border-[#8c5a2b]/50 text-[#2d1a0a] hover:bg-[#d2ba92]',
                            )}
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>Run Semantic Search</span>
                          </button>
                        </div>
                      )}
                  </div>
                )}

              {/* Subtle summary bar + on-demand Semantic Search trigger */}
              {isSearchActive &&
                hasAnyResults &&
                (activeTab === 'all' || activeTab === 'text') && (
                  <div
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans -mb-1',
                      isDarkMode ? 'text-[#968c7f]' : 'text-[#4e3621]',
                    )}
                  >
                    <span className="tabular-nums">
                      {activeTab === 'all' ? (
                        <>
                          {totalPassagesCapped
                            ? `${totalAllCount.toLocaleString()}+`
                            : totalAllCount.toLocaleString()}{' '}
                          results
                          {indexedBookCount && indexedBookCount > 0
                            ? ` across ${indexedBookCount.toLocaleString()} books`
                            : ''}
                        </>
                      ) : (
                        <>
                          {totalPassagesCapped
                            ? `${displayTotalPassages.toLocaleString()}+`
                            : displayTotalPassages.toLocaleString()}{' '}
                          {displayTotalPassages === 1 ? 'passage' : 'passages'}
                        </>
                      )}
                    </span>

                    <div className="flex items-center gap-2">
                      {isLoading ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Searching characters, chapters &amp; text...
                        </span>
                      ) : isEnhancingSemantic ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Running semantic search...
                        </span>
                      ) : activePassageMode === 'hybrid' ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 font-medium',
                            isDarkMode ? 'text-amber-300/90' : 'text-amber-900',
                          )}
                        >
                          <Sparkles className="w-3 h-3 shrink-0" />
                          Semantic matches included
                        </span>
                      ) : (
                        shouldRunSemanticStage(trimmedQuery, exactOverride) && (
                          <button
                            type="button"
                            onClick={() => void triggerSemanticSearch()}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-[11px] font-sans font-medium border transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'bg-[#1c1814] border-amber-500/35 text-amber-200 hover:bg-[#251f19] hover:border-amber-400/60'
                                : 'bg-[#e6d5b8] border-[#8c5a2b]/45 text-[#3a2210] hover:bg-[#dac39d]',
                            )}
                            title="Search passages by meaning and literary themes using AI embeddings"
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span>Semantic Search</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

              <SearchResultsSections
                isDarkMode={isDarkMode}
                activeTab={activeTab}
                query={query}
                highlightQuery={highlightQuery}
                selectedAuthor={selectedAuthor}
                selectedNovelId={selectedNovelId}
                skipAutoCorrectForQuery={skipAutoCorrectForQuery}
                activePassageMode={activePassageMode}
                isLoading={isLoading}
                isLoadingMore={isLoadingMore}
                indexByKey={indexByKey}
                activeIndex={activeIndex}
                setActiveIndex={setActiveIndex}
                currentlyReadingSet={currentlyReadingSet}
                onToggleCurrentlyReading={onToggleCurrentlyReading}
                onToggleSectionBookmark={onToggleSectionBookmark}
                isSectionBookmarked={isSectionBookmarked}
                handleActivateItem={handleActivateItem}
                handleSwitchTab={handleSwitchTab}
                renderBookThumb={renderBookThumb}
                topMatchItems={topMatchItems}
                categoryOrder={unifiedRanking.categoryOrder}
                sectionBooks={sectionBooks}
                visibleBooks={visibleBooks}
                displayTotalBooks={displayTotalBooks}
                sectionCharacters={sectionCharacters}
                visibleCharacters={visibleCharacters}
                displayTotalCharacters={displayTotalCharacters}
                hasMoreCharacters={hasMoreCharacters}
                totalLoadedCharacters={characters.length}
                sectionSaved={sectionSaved}
                visibleSaved={visibleSaved}
                displayTotalSaved={displayTotalSaved}
                sectionChats={sectionChats}
                visibleChats={visibleChats}
                displayTotalChats={displayTotalChats}
                sectionChapters={sectionChapters}
                visibleChapters={visibleChapters}
                displayTotalChapters={displayTotalChapters}
                hasMoreChapters={hasMoreChapters}
                totalLoadedChapters={chapters.length}
                sectionScenes={sectionScenes}
                visibleScenes={visibleScenes}
                displayTotalScenes={displayTotalScenes}
                hasMoreScenes={hasMoreScenes}
                totalLoadedScenes={scenes.length}
                sectionPassages={sectionPassages}
                visiblePassages={visiblePassages}
                displayTotalPassages={displayTotalPassages}
                totalPassagesCapped={totalPassagesCapped}
                hasMorePassages={hasMorePassages}
                totalLoadedPassages={passages.length}
                onLoadMore={(scope, offset, mode) => {
                  void executeServerSearch(query, {
                    mode,
                    scope,
                    author: selectedAuthor,
                    novelId: selectedNovelId,
                    offset,
                    append: true,
                    exact: skipAutoCorrectForQuery === query.trim(),
                  });
                }}
              />
            </div>

            {/* Footer keyboard hint bar (desktop) */}
            <div
              className={cn(
                'hidden sm:flex px-4 py-2 border-t text-[11px] font-sans items-center justify-between shrink-0',
                isDarkMode
                  ? 'border-[#26201a] bg-[#13100d] text-[#83796c]'
                  : 'border-[#c8b08a] bg-[#d4be98] text-[#4a3520]',
              )}
            >
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="px-1 py-0.5 rounded border border-current/20 font-mono text-[10px]">
                    ↑↓
                  </kbd>
                  {t('keyNavigate')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="px-1 py-0.5 rounded border border-current/20 font-mono text-[10px]">
                    <CornerDownLeft className="w-2.5 h-2.5 inline" />
                  </kbd>
                  {t('keySelect')}
                </span>
              </div>
              <span className="inline-flex items-center gap-1">
                <kbd className="px-1 py-0.5 rounded border border-current/20 font-mono text-[10px]">
                  Esc
                </kbd>
                {t('keyClose')}
              </span>
            </div>

            {/* Thumb-friendly Close footer bar (mobile) */}
            {!isInline && (
              <div
                className={cn(
                  'sm:hidden px-3 py-2 border-t shrink-0',
                  isDarkMode
                    ? 'border-[#26201a] bg-[#13100d]'
                    : 'border-[#b99d73] bg-[#d4be98]',
                )}
              >
                <button
                  type="button"
                  onClick={handleClose}
                  className={cn(
                    'w-full h-10 rounded-lg border text-sm font-sans font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation',
                    isDarkMode
                      ? 'border-[#332c25] bg-[#1e1a15] text-[#ece6dd] active:bg-[#2a231c]'
                      : 'border-[#9b7d53] bg-[#e5d3b5] text-[#21150c] active:bg-[#d8c19c]',
                  )}
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span>{t('close')}</span>
                </button>
              </div>
            )}
    </motion.div>
  );

  if (isInline) {
    return <AnimatePresence>{isOpen && panelContent}</AnimatePresence>;
  }

  const modalOverlay = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onPointerDown={(e) => {
            backdropPointerDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const startedOnBackdrop = backdropPointerDownRef.current;
            backdropPointerDownRef.current = false;
            if (startedOnBackdrop && e.target === e.currentTarget) {
              handleClose();
            }
          }}
          className={cn(
            'fixed inset-0 z-[240] flex items-start justify-center bg-black/65 backdrop-blur-sm modal-safe-backdrop',
            isMaximized ? 'modal-maximized-backdrop' : 'md:pt-10',
          )}
        >
          {panelContent}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalOverlay, document.body);
  }

  return modalOverlay;
};
