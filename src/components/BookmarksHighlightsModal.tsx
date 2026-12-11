import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark as BookmarkIcon,
  Highlighter,
  X,
  RefreshCw,
  Trash2,
  ChevronRight,
  Sparkles,
  Copy,
  Check,
  Search,
  Tag,
  StickyNote,
  Pencil,
  Plus,
  BookA,
  BookOpen,
  Loader2,
  Share2,
  Mail,
  Download,
  MessageCircle,
  ChevronDown,
  CalendarDays,
  List,
  Layers,
  RotateCcw,
  Image as ImageIcon,
} from 'lucide-react';
import Markdown from 'react-markdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { Bookmark, Highlight } from '../services/cacheService';
import { extractSingleVocabWord } from '../lib/vocabularyExtractor';
import { getLocalDateKey, shiftLocalDateKey } from '../services/readingStatsService';
import { NovelMetadata } from '../types';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import {
  shareHighlightCardToFacebook,
  type QuoteSharePayload,
} from '../lib/quoteImageGenerator';
import {
  buildBlueskyShareIntentUrl,
  buildGmailShareIntentUrl,
  buildRedditShareIntentUrl,
  buildSmsShareIntentUrl,
  buildThreadsShareIntentUrl,
  buildWhatsAppShareIntentUrl,
  buildXShareIntentUrl,
  canUseNativeWebShare,
  copyTextToClipboard,
  triggerNativeWebShare,
} from '../lib/socialShare';
import {
  BlueskyBrandIcon,
  FacebookBrandIcon,
  RedditBrandIcon,
  ThreadsBrandIcon,
  WhatsAppBrandIcon,
  XBrandIcon,
} from './SocialShareIcons';
import { AnchoredDropdownPortal, type AnchoredDropdownAlign } from './AnchoredDropdownPortal';
import { ImportPopularHighlightsPanel } from './ImportPopularHighlightsPanel';
import type {
  DiscoveredHighlightCandidate,
  MatchedHighlightLocation,
} from '../lib/highlightMatcher';

interface BookmarksHighlightsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'bookmarks' | 'highlights';
  onTabChange: (tab: 'bookmarks' | 'highlights') => void;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  novels: NovelMetadata[];
  currentNovelId: string | null;
  bookVersions?: Record<string, 'abridged' | 'unabridged'>;
  initialBookFilter?: string | null;
  isDarkMode?: boolean;
  initialEditingItem?: { type: 'bookmark' | 'highlight'; id: string } | null;
  onLoadBookmark: (bookmark: Bookmark) => void;
  onDeleteBookmark: (bookmark: Bookmark) => void;
  onUpdateBookmark: (bookmark: Bookmark, note?: string, tags?: string[]) => Promise<void>;
  onLoadHighlight: (highlight: Highlight) => void;
  onDeleteHighlight: (highlight: Highlight) => void;
  onUpdateHighlight: (highlight: Highlight, note?: string, tags?: string[]) => Promise<void>;
  onImportHighlights?: (
    novelId: string,
    items: Array<{
      candidate: DiscoveredHighlightCandidate;
      location?: MatchedHighlightLocation;
    }>,
  ) => Promise<{
    importedCount: number;
    skippedDuplicates: number;
    matchedCount: number;
  }>;
  onResolveHighlightLocations?: (
    novelId: string,
    candidates: DiscoveredHighlightCandidate[],
  ) => Promise<Record<string, MatchedHighlightLocation>>;
  onCopyHighlight: (highlight: Highlight) => void;
  onAddHighlightToVocab?: (
    highlight: Highlight,
  ) => Promise<{ added?: boolean; alreadyExists?: boolean; error?: string } | void> | void;
  copiedHighlightId: string | null;
  onSyncCloud?: () => Promise<void>;
  canSyncCloud?: boolean;
  onShareQuoteImage?: (payload: QuoteSharePayload) => void;
  anchorEl?: HTMLElement | null;
  anchorAlign?: AnchoredDropdownAlign;
}

export function BookmarksHighlightsModal({
  isOpen,
  onClose,
  activeTab,
  onTabChange,
  bookmarks,
  highlights,
  novels,
  currentNovelId,
  bookVersions,
  initialBookFilter = null,
  isDarkMode = true,
  initialEditingItem = null,
  onLoadBookmark,
  onDeleteBookmark,
  onUpdateBookmark,
  onLoadHighlight,
  onDeleteHighlight,
  onUpdateHighlight,
  onImportHighlights,
  onResolveHighlightLocations,
  onCopyHighlight,
  onAddHighlightToVocab,
  copiedHighlightId,
  onSyncCloud,
  canSyncCloud = false,
  onShareQuoteImage,
  anchorEl = null,
  anchorAlign = 'center',
}: BookmarksHighlightsModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'any' | 'all'>('any');
  const [bookFilter, setBookFilter] = useState<string>(initialBookFilter || currentNovelId || 'all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [shareMenuTarget, setShareMenuTarget] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<{ targetId: string; label: string } | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [facebookShareBusyId, setFacebookShareBusyId] = useState<string | null>(null);
  const [facebookReadyLink, setFacebookReadyLink] = useState<{
    targetId: string;
    facebookShareUrl: string;
  } | null>(null);
  const [expandedInsightIds, setExpandedInsightIds] = useState<Set<string>>(() => new Set());
  const [addingVocabId, setAddingVocabId] = useState<string | null>(null);
  const [addedVocabIds, setAddedVocabIds] = useState<Set<string>>(() => new Set());
  const [bookmarkGrouping, setBookmarkGrouping] = useState<'none' | 'book' | 'chapter' | 'date'>('none');
  const [highlightGrouping, setHighlightGrouping] = useState<'none' | 'book' | 'chapter' | 'date'>('none');
  const [isImportPanelOpen, setIsImportPanelOpen] = useState(false);

  const toggleInsightExpanded = (highlightId: string) => {
    setExpandedInsightIds((prev) => {
      const next = new Set(prev);
      if (next.has(highlightId)) {
        next.delete(highlightId);
      } else {
        next.add(highlightId);
      }
      return next;
    });
  };

  // Sync default book filter whenever modal opens or context changes
  useEffect(() => {
    if (isOpen) {
      setBookFilter(initialBookFilter || currentNovelId || 'all');
      setChapterFilter('all');
      setSelectedTags([]);
      setTagMatchMode('any');
      setSearchQuery('');
      setShareMenuTarget(null);
      setShareFeedback(null);
      setShareError(null);
      setFacebookShareBusyId(null);
      setFacebookReadyLink(null);
      setExpandedInsightIds(new Set());
      setIsImportPanelOpen(false);
      if (initialEditingItem) {
        const key = `${initialEditingItem.type}:${initialEditingItem.id}`;
        const item =
          initialEditingItem.type === 'bookmark'
            ? bookmarks.find((b) => b.id === initialEditingItem.id)
            : highlights.find((h) => h.id === initialEditingItem.id);
        if (item) {
          setEditingKey(key);
          setDraftNote(item.note || '');
          setDraftTags(item.tags ? [...item.tags] : []);
          setTagInput('');
        }
      } else {
        setEditingKey(null);
      }
    }
  }, [isOpen, initialBookFilter, currentNovelId, initialEditingItem]);

  // Quick '/' or Cmd/Ctrl+K shortcut to focus search inside the modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !isTyping)) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const novelMetaMap = useMemo(() => {
    const map = new Map<string, { title: string; author?: string; coverImage?: string }>();
    for (const n of novels) {
      map.set(n.id, { title: n.title, author: n.author, coverImage: n.coverImage });
    }
    return map;
  }, [novels]);

  const getNovelTitle = (novelId: string) => {
    return novelMetaMap.get(novelId)?.title || novelId;
  };

  const getNovelAuthor = (novelId: string) => {
    return novelMetaMap.get(novelId)?.author || '';
  };

  // All existing tags across both bookmarks and highlights for quick suggestions
  const allKnownTags = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    const addTags = (tags?: string[]) => {
      if (!tags) return;
      for (const t of tags) {
        const key = t.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: t, count: 1 });
        }
      }
    };
    bookmarks.forEach((b) => addTags(b.tags));
    highlights.forEach((h) => addTags(h.tags));
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [bookmarks, highlights]);

  // Novels that actually have saved items in either tab (plus currentNovelId if reading)
  const booksWithSavedItems = useMemo(() => {
    const counts = new Map<string, { highlights: number; bookmarks: number }>();
    if (currentNovelId) {
      counts.set(currentNovelId, { highlights: 0, bookmarks: 0 });
    }
    bookmarks.forEach((b) => {
      const entry = counts.get(b.novelId) || { highlights: 0, bookmarks: 0 };
      entry.bookmarks += 1;
      counts.set(b.novelId, entry);
    });
    highlights.forEach((h) => {
      const entry = counts.get(h.novelId) || { highlights: 0, bookmarks: 0 };
      entry.highlights += 1;
      counts.set(h.novelId, entry);
    });
    return Array.from(counts.entries())
      .map(([id, c]) => ({
        id,
        title: getNovelTitle(id),
        activeCount: activeTab === 'highlights' ? c.highlights : c.bookmarks,
        totalCount: c.highlights + c.bookmarks,
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [bookmarks, highlights, currentNovelId, novelMetaMap, activeTab]);

  // Scope items by selected book first
  const scopedBookmarks = useMemo(() => {
    if (bookFilter === 'all') return bookmarks;
    return bookmarks.filter((b) => b.novelId === bookFilter);
  }, [bookmarks, bookFilter]);

  const scopedHighlights = useMemo(() => {
    if (bookFilter === 'all') return highlights;
    return highlights.filter((h) => h.novelId === bookFilter);
  }, [highlights, bookFilter]);

  const makeChapterKey = (novelId: string, chapterIndex: number, chapterTitle: string) =>
    `${novelId}::${chapterIndex}::${chapterTitle || ''}`;

  // Unique chapters available in the active tab + selected novel scope
  const availableChapters = useMemo(() => {
    const items = activeTab === 'bookmarks' ? scopedBookmarks : scopedHighlights;
    const chapterMap = new Map<
      string,
      {
        key: string;
        novelId: string;
        novelTitle: string;
        chapterIndex: number;
        chapterTitle: string;
        count: number;
      }
    >();
    for (const item of items) {
      const key = makeChapterKey(item.novelId, item.chapterIndex, item.chapterTitle);
      const existing = chapterMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        chapterMap.set(key, {
          key,
          novelId: item.novelId,
          novelTitle: getNovelTitle(item.novelId),
          chapterIndex: item.chapterIndex,
          chapterTitle: item.chapterTitle || `Chapter ${item.chapterIndex + 1}`,
          count: 1,
        });
      }
    }
    return Array.from(chapterMap.values()).sort((a, b) => {
      if (a.novelId !== b.novelId) {
        return a.novelTitle.localeCompare(b.novelTitle);
      }
      if (a.chapterIndex !== b.chapterIndex) {
        return a.chapterIndex - b.chapterIndex;
      }
      return a.chapterTitle.localeCompare(b.chapterTitle);
    });
  }, [activeTab, scopedBookmarks, scopedHighlights, novelMetaMap]);

  // Reset chapter filter if switching book/tab makes the selected chapter unavailable
  useEffect(() => {
    if (chapterFilter !== 'all' && !availableChapters.some((ch) => ch.key === chapterFilter)) {
      setChapterFilter('all');
    }
  }, [availableChapters, chapterFilter]);

  // Items scoped by book + chapter for tag counts
  const chapterScopedBookmarks = useMemo(() => {
    if (chapterFilter === 'all') return scopedBookmarks;
    return scopedBookmarks.filter(
      (b) => makeChapterKey(b.novelId, b.chapterIndex, b.chapterTitle) === chapterFilter,
    );
  }, [scopedBookmarks, chapterFilter]);

  const chapterScopedHighlights = useMemo(() => {
    if (chapterFilter === 'all') return scopedHighlights;
    return scopedHighlights.filter(
      (h) => makeChapterKey(h.novelId, h.chapterIndex, h.chapterTitle) === chapterFilter,
    );
  }, [scopedHighlights, chapterFilter]);

  // Tags available for the currently active tab + book + chapter scope
  const activeTabTags = useMemo(() => {
    const items = activeTab === 'bookmarks' ? chapterScopedBookmarks : chapterScopedHighlights;
    const counts = new Map<string, { label: string; count: number }>();
    for (const item of items) {
      for (const tag of item.tags || []) {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: tag, count: 1 });
        }
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [activeTab, chapterScopedBookmarks, chapterScopedHighlights]);

  // Prune any selected tags that no longer exist in the current scope
  useEffect(() => {
    if (selectedTags.length === 0) return;
    const availableKeys = new Set(activeTabTags.map((t) => t.label.toLowerCase()));
    const valid = selectedTags.filter((tag) => availableKeys.has(tag.toLowerCase()));
    if (valid.length !== selectedTags.length) {
      setSelectedTags(valid);
    }
  }, [activeTabTags, selectedTags]);

  const toggleSelectedTag = (tagLabel: string) => {
    setSelectedTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tagLabel.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== tagLabel.toLowerCase());
      }
      return [...prev, tagLabel];
    });
  };

  const searchTerms = useMemo(
    () =>
      searchQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [searchQuery],
  );

  const matchesSelectedTags = (itemTags?: string[]) => {
    if (selectedTags.length === 0) return true;
    const lowerTags = new Set((itemTags || []).map((t) => t.toLowerCase()));
    if (tagMatchMode === 'all') {
      return selectedTags.every((selected) => lowerTags.has(selected.toLowerCase()));
    }
    return selectedTags.some((selected) => lowerTags.has(selected.toLowerCase()));
  };

  const filteredBookmarks = useMemo(() => {
    return chapterScopedBookmarks.filter((b) => {
      if (!matchesSelectedTags(b.tags)) return false;
      if (searchTerms.length === 0) return true;
      const searchableBlob = [
        getNovelTitle(b.novelId),
        getNovelAuthor(b.novelId),
        b.chapterTitle,
        b.sceneTitle,
        b.previewText,
        b.note || '',
        ...(b.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return searchTerms.every((term) => searchableBlob.includes(term));
    });
  }, [chapterScopedBookmarks, searchTerms, selectedTags, tagMatchMode, novelMetaMap]);

  const filteredHighlights = useMemo(() => {
    return chapterScopedHighlights.filter((h) => {
      if (!matchesSelectedTags(h.tags)) return false;
      if (searchTerms.length === 0) return true;
      const searchableBlob = [
        getNovelTitle(h.novelId),
        getNovelAuthor(h.novelId),
        h.chapterTitle,
        h.sceneTitle,
        h.text,
        h.aiInsight || '',
        h.note || '',
        ...(h.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return searchTerms.every((term) => searchableBlob.includes(term));
    });
  }, [chapterScopedHighlights, searchTerms, selectedTags, tagMatchMode, novelMetaMap]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      bookFilter !== 'all' ||
      chapterFilter !== 'all' ||
      selectedTags.length > 0,
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setBookFilter('all');
    setChapterFilter('all');
    setSelectedTags([]);
    setTagMatchMode('any');
  };

  const renderHighlightedText = (text: string): ReactNode => {
    const terms = Array.from(
      new Set(
        searchQuery
          .trim()
          .split(/\s+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2),
      ),
    ).sort((a, b) => b.length - a.length);
    if (terms.length === 0 || !text) return text;
    const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="bg-amber-200/80 dark:bg-amber-500/35 text-inherit rounded-[2px] px-0.5"
        >
          {part}
        </mark>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
  };

  const groupItemsByBook = <T extends { novelId: string; timestamp: number }>(items: T[]) => {
    const groups = new Map<
      string,
      { novelId: string; title: string; author: string; items: T[] }
    >();
    for (const item of items) {
      let group = groups.get(item.novelId);
      if (!group) {
        group = {
          novelId: item.novelId,
          title: getNovelTitle(item.novelId),
          author: getNovelAuthor(item.novelId),
          items: [],
        };
        groups.set(item.novelId, group);
      }
      group.items.push(item);
    }
    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) => b.timestamp - a.timestamp),
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  };

  const groupItemsByDate = <T extends { timestamp: number }>(items: T[]) => {
    const todayKey = getLocalDateKey();
    const yesterdayKey = shiftLocalDateKey(todayKey, -1);
    const groups = new Map<
      string,
      { dateKey: string; heading: string; items: T[] }
    >();

    const formatDateHeading = (dateKey: string): string => {
      if (dateKey === todayKey) return 'Today';
      if (dateKey === yesterdayKey) return 'Yesterday';
      const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
      const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
      return dt.toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: dt.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
      });
    };

    const sorted = [...items].sort((a, b) => b.timestamp - a.timestamp);
    for (const item of sorted) {
      const dateKey = getLocalDateKey(new Date(item.timestamp));
      let group = groups.get(dateKey);
      if (!group) {
        group = {
          dateKey,
          heading: formatDateHeading(dateKey),
          items: [],
        };
        groups.set(dateKey, group);
      }
      group.items.push(item);
    }

    return Array.from(groups.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey),
    );
  };

  const groupItemsByChapter = <
    T extends { novelId: string; chapterIndex: number; chapterTitle: string; timestamp: number },
  >(
    items: T[],
  ) => {
    const groups = new Map<
      string,
      {
        key: string;
        novelId: string;
        novelTitle: string;
        chapterIndex: number;
        chapterTitle: string;
        items: T[];
      }
    >();
    for (const item of items) {
      const key = makeChapterKey(item.novelId, item.chapterIndex, item.chapterTitle);
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          novelId: item.novelId,
          novelTitle: getNovelTitle(item.novelId),
          chapterIndex: item.chapterIndex,
          chapterTitle: item.chapterTitle || `Chapter ${item.chapterIndex + 1}`,
          items: [],
        };
        groups.set(key, group);
      }
      group.items.push(item);
    }
    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) => a.chapterIndex - b.chapterIndex || b.timestamp - a.timestamp),
      }))
      .sort((a, b) => {
        if (a.novelId !== b.novelId) return a.novelTitle.localeCompare(b.novelTitle);
        if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
        return a.chapterTitle.localeCompare(b.chapterTitle);
      });
  };

  const bookmarksByBook = useMemo(
    () => groupItemsByBook(filteredBookmarks),
    [filteredBookmarks, novelMetaMap],
  );

  const bookmarksByChapter = useMemo(
    () => groupItemsByChapter(filteredBookmarks),
    [filteredBookmarks, novelMetaMap],
  );

  const bookmarksByDate = useMemo(
    () => groupItemsByDate(filteredBookmarks),
    [filteredBookmarks],
  );

  const highlightsByBook = useMemo(
    () => groupItemsByBook(filteredHighlights),
    [filteredHighlights, novelMetaMap],
  );

  const highlightsByChapter = useMemo(
    () => groupItemsByChapter(filteredHighlights),
    [filteredHighlights, novelMetaMap],
  );

  const highlightsByDate = useMemo(
    () => groupItemsByDate(filteredHighlights),
    [filteredHighlights],
  );

  if (!isOpen) return null;

  const startEditing = (type: 'bookmark' | 'highlight', item: Bookmark | Highlight) => {
    setEditingKey(`${type}:${item.id}`);
    setDraftNote(item.note || '');
    setDraftTags(item.tags ? [...item.tags] : []);
    setTagInput('');
  };

  const cancelEditing = () => {
    setEditingKey(null);
    setDraftNote('');
    setDraftTags([]);
    setTagInput('');
  };

  const addDraftTag = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim().replace(/^#+/, '').trim().slice(0, 40))
      .filter(Boolean);
    if (parts.length === 0) return;

    setDraftTags((prev) => {
      const next = [...prev];
      const existingLower = new Set(next.map((t) => t.toLowerCase()));
      for (const p of parts) {
        if (next.length >= 10) break;
        if (!existingLower.has(p.toLowerCase())) {
          existingLower.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
  };

  const removeDraftTag = (tagToRemove: string) => {
    setDraftTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const commitBookmarkEdit = async (bookmark: Bookmark) => {
    setIsSavingEdit(true);
    try {
      const pendingTag = tagInput.trim().replace(/^#+/, '').trim().slice(0, 40);
      const finalTags = [...draftTags];
      if (pendingTag && finalTags.length < 10 && !finalTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase())) {
        finalTags.push(pendingTag);
      }
      await onUpdateBookmark(bookmark, draftNote, finalTags);
      cancelEditing();
    } finally {
      setIsSavingEdit(false);
    }
  };

  const commitHighlightEdit = async (highlight: Highlight) => {
    setIsSavingEdit(true);
    try {
      const pendingTag = tagInput.trim().replace(/^#+/, '').trim().slice(0, 40);
      const finalTags = [...draftTags];
      if (pendingTag && finalTags.length < 10 && !finalTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase())) {
        finalTags.push(pendingTag);
      }
      await onUpdateHighlight(highlight, draftNote, finalTags);
      cancelEditing();
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleSync = async () => {
    if (!onSyncCloud || isSyncing) return;
    setIsSyncing(true);
    try {
      await onSyncCloud();
    } finally {
      setIsSyncing(false);
    }
  };

  const slugify = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'export';

  const truncateText = (text: string, maxLength: number) => {
    if (text.length <= maxLength) return text;
    return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
  };

  const buildAttributionContext = (
    novelId: string,
    chapterTitle: string,
    sceneTitle?: string,
    includeBook = true,
  ) => {
    const bookTitle = getNovelTitle(novelId);
    const author = getNovelAuthor(novelId);
    const parts: string[] = [];
    if (includeBook) {
      parts.push(author ? `${bookTitle} by ${author}` : bookTitle);
    }
    if (chapterTitle) {
      parts.push(chapterTitle);
    }
    if (sceneTitle && sceneTitle !== chapterTitle) {
      parts.push(sceneTitle);
    }
    return parts.join(' • ');
  };

  const formatPassageWithContext = (text: string, context: string) => {
    const cleanText = text.trim();
    if (!context) return `"${cleanText}"`;
    return `"${cleanText}"\n— ${context}`;
  };

  const formatXWithContext = (text: string, context: string) => {
    const cleanText = text.replace(/\s+/g, ' ').trim();
    const suffix = context ? `\n— ${context}` : '';
    const maxQuoteLen = Math.max(40, 280 - suffix.length - 2);
    const fittedQuote = truncateText(cleanText, maxQuoteLen);
    return truncateText(`"${fittedQuote}"${suffix}`, 280);
  };

  interface SharePayload {
    title: string;
    quoteText: string;
    shortContext: string;
    fullText: string;
    xText: string;
    filename: string;
  }

  const getCollectionSharePayload = (): SharePayload | null => {
    const singleBookTitle = bookFilter !== 'all' ? getNovelTitle(bookFilter) : null;
    const singleBookAuthor = bookFilter !== 'all' ? getNovelAuthor(bookFilter) : '';
    if (activeTab === 'highlights') {
      if (filteredHighlights.length === 0) return null;
      const title = singleBookTitle
        ? `Highlights from ${singleBookTitle}${singleBookAuthor ? ` by ${singleBookAuthor}` : ''}`
        : `Reading Highlights (${filteredHighlights.length})`;
      const fullText = filteredHighlights
        .map((h) =>
          formatPassageWithContext(
            h.text,
            buildAttributionContext(h.novelId, h.chapterTitle, h.sceneTitle, true),
          ),
        )
        .join('\n\n');
      const first = filteredHighlights[0];
      const firstContext =
        filteredHighlights.length === 1
          ? buildAttributionContext(first.novelId, first.chapterTitle, first.sceneTitle, true)
          : `${buildAttributionContext(first.novelId, first.chapterTitle, undefined, true)} (+${filteredHighlights.length - 1} more)`;
      return {
        title,
        quoteText: first.text,
        shortContext: firstContext,
        fullText,
        xText: formatXWithContext(first.text, firstContext),
        filename: `highlights-${slugify(singleBookTitle || 'all-books')}.txt`,
      };
    } else {
      if (filteredBookmarks.length === 0) return null;
      const title = singleBookTitle
        ? `Bookmarks from ${singleBookTitle}${singleBookAuthor ? ` by ${singleBookAuthor}` : ''}`
        : `Reading Bookmarks (${filteredBookmarks.length})`;
      const fullText = filteredBookmarks
        .map((b) =>
          formatPassageWithContext(
            b.previewText,
            buildAttributionContext(b.novelId, b.chapterTitle, b.sceneTitle, true),
          ),
        )
        .join('\n\n');
      const first = filteredBookmarks[0];
      const firstContext =
        filteredBookmarks.length === 1
          ? buildAttributionContext(first.novelId, first.chapterTitle, first.sceneTitle, true)
          : `${buildAttributionContext(first.novelId, first.chapterTitle, undefined, true)} (+${filteredBookmarks.length - 1} more)`;
      return {
        title,
        quoteText: first.previewText,
        shortContext: firstContext,
        fullText,
        xText: formatXWithContext(first.previewText, firstContext),
        filename: `bookmarks-${slugify(singleBookTitle || 'all-books')}.txt`,
      };
    }
  };

  const getHighlightSharePayload = (highlight: Highlight): SharePayload => {
    const bookTitle = getNovelTitle(highlight.novelId);
    const context = buildAttributionContext(highlight.novelId, highlight.chapterTitle, highlight.sceneTitle, true);
    const shortContext = buildAttributionContext(highlight.novelId, highlight.chapterTitle, undefined, true);
    return {
      title: `Highlight from ${bookTitle}`,
      quoteText: highlight.text,
      shortContext,
      fullText: formatPassageWithContext(highlight.text, context),
      xText: formatXWithContext(highlight.text, shortContext),
      filename: `highlight-${slugify(bookTitle)}-${slugify(highlight.chapterTitle)}.txt`,
    };
  };

  const getBookmarkSharePayload = (bookmark: Bookmark): SharePayload => {
    const bookTitle = getNovelTitle(bookmark.novelId);
    const context = buildAttributionContext(bookmark.novelId, bookmark.chapterTitle, bookmark.sceneTitle, true);
    const shortContext = buildAttributionContext(bookmark.novelId, bookmark.chapterTitle, undefined, true);
    return {
      title: `Bookmark from ${bookTitle}`,
      quoteText: bookmark.previewText,
      shortContext,
      fullText: formatPassageWithContext(bookmark.previewText, context),
      xText: formatXWithContext(bookmark.previewText, shortContext),
      filename: `bookmark-${slugify(bookTitle)}-${slugify(bookmark.chapterTitle)}.txt`,
    };
  };

  const notifyShareAction = (targetId: string, label: string, closeMenu = true) => {
    setShareError(null);
    setShareFeedback({ targetId, label });
    if (closeMenu) {
      setShareMenuTarget(null);
    }
    setTimeout(() => {
      setShareFeedback((prev) => (prev?.targetId === targetId ? null : prev));
    }, 2200);
  };

  const handleCopySocialQuote = async (payload: SharePayload, targetId: string) => {
    const ok = await copyTextToClipboard(payload.fullText);
    if (ok) {
      notifyShareAction(targetId, 'Quote copied');
    } else {
      setShareError('Unable to copy quote to clipboard.');
      setTimeout(() => setShareError(null), 2500);
    }
  };

  const handleNativeShare = async (payload: SharePayload, targetId: string) => {
    const result = await triggerNativeWebShare({
      title: payload.title,
      text: payload.fullText,
    });
    if (result === 'shared') {
      notifyShareAction(targetId, 'Shared');
    }
  };

  const handleDownloadShare = (payload: SharePayload, targetId: string) => {
    try {
      const blob = new Blob([payload.fullText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = payload.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      notifyShareAction(targetId, 'Downloaded!');
    } catch (err) {
      console.error('Failed to download file:', err);
      setShareError('Unable to download file.');
      setTimeout(() => setShareError(null), 2500);
    }
  };

  const handleShareCardToFacebook = async (
    quoteCardPayload: QuoteSharePayload,
    targetId: string,
    closeMenu = false,
  ) => {
    if (facebookShareBusyId) return;
    setShareError(null);
    setFacebookShareBusyId(targetId);
    try {
      const published = await shareHighlightCardToFacebook(quoteCardPayload, {
        isDarkMode,
      });
      setFacebookReadyLink({
        targetId,
        facebookShareUrl: published.facebookShareUrl,
      });
      notifyShareAction(targetId, 'Facebook ready', closeMenu);
    } catch (err) {
      setShareError(
        err instanceof Error
          ? err.message
          : 'Could not publish highlight card for Facebook.',
      );
      setTimeout(() => setShareError(null), 3500);
    } finally {
      setFacebookShareBusyId((prev) => (prev === targetId ? null : prev));
    }
  };

  const nativeShareAvailable = canUseNativeWebShare();

  const renderShareOptions = (
    payload: SharePayload,
    targetId: string,
    layout: 'dropdown' | 'inline',
    quoteCardPayload?: QuoteSharePayload,
    options?: { excludePrimarySocials?: boolean },
  ) => {
    const gmailHref = buildGmailShareIntentUrl(payload.title, payload.fullText);
    const xHref = buildXShareIntentUrl(payload.quoteText, payload.shortContext);
    const threadsHref = buildThreadsShareIntentUrl(payload.quoteText, payload.shortContext);
    const blueskyHref = buildBlueskyShareIntentUrl(payload.quoteText, payload.shortContext);
    const whatsappHref = buildWhatsAppShareIntentUrl(payload.quoteText, payload.shortContext);
    const redditHref = buildRedditShareIntentUrl(
      payload.title,
      payload.quoteText,
      payload.shortContext,
    );
    const iMessageHref = buildSmsShareIntentUrl(payload.fullText);
    const excludePrimary = Boolean(options?.excludePrimarySocials);

    const itemClass =
      layout === 'dropdown'
        ? cn(
            'w-full flex items-center gap-2.5 px-3 py-2 text-xs font-sans font-medium rounded-md transition-colors cursor-pointer text-left',
            isDarkMode
              ? 'text-[#ece6dd] hover:bg-[#2a231c]'
              : 'text-[#21150c] hover:bg-[#c1a67d]',
          )
        : cn(
            'inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-sans font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap',
            isDarkMode
              ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] hover:bg-[#2c251f]'
              : 'bg-[#decaa9] border-[#96784e] text-[#21150c] hover:bg-[#c1a67d]',
          );

    return (
      <>
        {!excludePrimary && onShareQuoteImage && quoteCardPayload && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShareMenuTarget(null);
              onShareQuoteImage(quoteCardPayload);
            }}
            className={itemClass}
            title="Create aesthetic quote image for Facebook, Instagram, X, or Pinterest"
          >
            <ImageIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Quote Card</span>
          </button>
        )}
        {!excludePrimary && quoteCardPayload && (
          <button
            type="button"
            disabled={facebookShareBusyId === targetId}
            onClick={(e) => {
              e.stopPropagation();
              void handleShareCardToFacebook(quoteCardPayload, targetId, true);
            }}
            className={itemClass}
            title="Publish quote card and open Facebook post composer"
          >
            {facebookShareBusyId === targetId ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1877F2] shrink-0" />
            ) : (
              <FacebookBrandIcon className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
            )}
            <span>Facebook</span>
          </button>
        )}
        {!excludePrimary && (
          <>
            <a
              href={xHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                notifyShareAction(targetId, 'Opened X');
              }}
              className={itemClass}
            >
              <XBrandIcon className="w-3 h-3 shrink-0" />
              <span>X</span>
            </a>
            <a
              href={threadsHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                notifyShareAction(targetId, 'Opened Threads');
              }}
              className={itemClass}
            >
              <ThreadsBrandIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Threads</span>
            </a>
            <a
              href={blueskyHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                notifyShareAction(targetId, 'Opened Bluesky');
              }}
              className={itemClass}
            >
              <BlueskyBrandIcon className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
              <span>Bluesky</span>
            </a>
          </>
        )}
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            notifyShareAction(targetId, 'Opened WhatsApp');
          }}
          className={itemClass}
        >
          <WhatsAppBrandIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>WhatsApp</span>
        </a>
        <a
          href={redditHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            notifyShareAction(targetId, 'Opened Reddit');
          }}
          className={itemClass}
        >
          <RedditBrandIcon className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
          <span>Reddit</span>
        </a>
        <a
          href={gmailHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            notifyShareAction(targetId, 'Gmail opened');
          }}
          className={itemClass}
        >
          <Mail className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
          <span>Gmail</span>
        </a>
        {!excludePrimary && (
          <a
            href={iMessageHref}
            onClick={(e) => {
              e.stopPropagation();
              notifyShareAction(targetId, 'iMessage opened');
            }}
            className={itemClass}
          >
            <MessageCircle className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>iMessage</span>
          </a>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleCopySocialQuote(payload, targetId);
          }}
          className={itemClass}
        >
          <Copy className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400 shrink-0" />
          <span>Copy Quote</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleDownloadShare(payload, targetId);
          }}
          className={itemClass}
        >
          <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Download</span>
        </button>
        {nativeShareAvailable && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleNativeShare(payload, targetId);
            }}
            className={itemClass}
          >
            <Share2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>System Share</span>
          </button>
        )}
      </>
    );
  };

  const renderInlineEditor = (onSave: () => Promise<void>) => {
    const suggestedTags = allKnownTags
      .map((t) => t.label)
      .filter((t) => !draftTags.some((d) => d.toLowerCase() === t.toLowerCase()))
      .slice(0, 8);

    return (
      <div
        className={cn(
          'mt-2 p-2.5 rounded-lg border space-y-2',
          isDarkMode
            ? 'bg-[#171310] border-[#3d342b]'
            : 'bg-[#d4bc97] border-[#dcd0bf]',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              className={cn(
                'text-[10.5px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                isDarkMode ? 'text-[#cfc3b3]' : 'text-[#3d2817]',
              )}
            >
              <StickyNote className="w-3 h-3 text-amber-600" />
              Custom Note
            </label>
            <span className="text-[10px] text-gray-400 tabular-nums">
              {draftNote.length}/2000
            </span>
          </div>
          <textarea
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value.slice(0, 2000))}
            rows={2}
            placeholder="Write a personal reflection, motif note, or study reminder..."
            className={cn(
              'w-full rounded-md border px-2.5 py-1.5 text-xs leading-snug focus:outline-none focus:ring-1 focus:ring-amber-600 resize-y',
              isDarkMode
                ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e]'
                : 'bg-[#decaa9] border-[#96784e] text-[#21150c] placeholder:text-gray-400',
            )}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              className={cn(
                'text-[10.5px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                isDarkMode ? 'text-[#cfc3b3]' : 'text-[#3d2817]',
              )}
            >
              <Tag className="w-3 h-3 text-amber-600" />
              Tags
            </label>
            <span className="text-[10px] text-gray-400 tabular-nums">
              {draftTags.length}/10
            </span>
          </div>

          {draftTags.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-1.5">
              {draftTags.map((tag) => (
                <span
                  key={tag}
                  className={cn(
                    'inline-flex items-center gap-1 px-1.5 py-0 rounded text-[11px] border font-sans',
                    isDarkMode
                      ? 'bg-[#2a231c] border-[#4a3e34] text-[#e5dccf]'
                      : 'bg-[#decaa9] border-[#96784e] text-[#3d3225]',
                  )}
                >
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => removeDraftTag(tag)}
                    className="text-gray-400 hover:text-red-500 cursor-pointer ml-0.5"
                    aria-label={`Remove tag ${tag}`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex gap-1.5">
            <Input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  if (tagInput.trim()) {
                    addDraftTag(tagInput);
                    setTagInput('');
                  }
                }
              }}
              placeholder="Add tag (press Enter or comma)..."
              disabled={draftTags.length >= 10}
              className={cn(
                'h-7 text-xs',
                isDarkMode
                  ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
                  : 'bg-[#decaa9] border-[#96784e] text-[#21150c]',
              )}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!tagInput.trim() || draftTags.length >= 10}
              onClick={() => {
                addDraftTag(tagInput);
                setTagInput('');
              }}
              className={cn(
                'h-7 px-2 text-xs whitespace-nowrap shrink-0 cursor-pointer',
                isDarkMode
                  ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f]'
                  : 'border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#f1e9dd]',
              )}
            >
              <Plus className="w-3 h-3 mr-1" />
              Add
            </Button>
          </div>

          {suggestedTags.length > 0 && draftTags.length < 10 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-gray-400 mr-0.5">Existing:</span>
              {suggestedTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => addDraftTag(tag)}
                  className={cn(
                    'text-[10.5px] px-1.5 py-0 rounded border transition-colors cursor-pointer',
                    isDarkMode
                      ? 'border-[#3a3128] text-[#bfb3a2] hover:border-amber-500/60 hover:text-amber-300'
                      : 'border-[#ded2c2] text-[#6b5d4d] hover:border-amber-600 hover:text-amber-800',
                  )}
                >
                  +{tag}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-1.5 pt-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={cancelEditing}
            disabled={isSavingEdit}
            className="h-7 px-2.5 text-xs whitespace-nowrap cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onSave}
            disabled={isSavingEdit}
            className="h-7 px-3 text-xs font-semibold bg-[#2c241a] dark:bg-amber-600 text-white hover:bg-[#4a3e34] dark:hover:bg-amber-700 whitespace-nowrap cursor-pointer"
          >
            {isSavingEdit ? (
              <Loader2 className="w-3 h-3 animate-spin mr-1" />
            ) : (
              <Check className="w-3 h-3 mr-1" />
            )}
            Save
          </Button>
        </div>
      </div>
    );
  };

  const cardContent = (
    <Card
      className={cn(
        anchorEl
          ? 'w-full p-2.5 sm:p-3 bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#ece6dd] rounded-xl shadow-2xl border border-[#96784e] dark:border-[#3d342b] flex flex-col max-h-full min-h-0'
          : 'max-w-3xl w-full p-2.5 sm:p-3.5 bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#ece6dd] rounded-xl shadow-2xl border border-[#96784e] dark:border-[#3d342b] flex flex-col max-h-[min(92vh,var(--modal-safe-max-h))]',
        isMaximized && 'modal-maximized-panel',
      )}
      onClick={(e) => e.stopPropagation()}
    >
        {/* Header with Tabs */}
        <div className="flex justify-between items-center mb-1.5 border-b border-[#a78a61] dark:border-[#352c23] pb-1.5 shrink-0 gap-2">
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
            <button
              type="button"
              onClick={() => {
                onTabChange('highlights');
                cancelEditing();
                setShareMenuTarget(null);
              }}
              className={cn(
                'text-sm font-bold font-serif pb-0.5 relative transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap',
                activeTab === 'highlights'
                  ? 'text-[#1b1109] dark:text-[#fdfbf7] border-b-2 border-[#2c241a] dark:border-[#bfa580]'
                  : 'text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300',
              )}
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span>Highlights</span>
              <span className="text-[11px] tabular-nums text-[#7c6d5c] dark:text-[#a89b8b] font-sans font-semibold">
                ({scopedHighlights.length})
              </span>
            </button>
            <span className="text-gray-300 dark:text-gray-700 font-light text-xs">|</span>
            <button
              type="button"
              onClick={() => {
                onTabChange('bookmarks');
                cancelEditing();
                setShareMenuTarget(null);
              }}
              className={cn(
                'text-sm font-bold font-serif pb-0.5 relative transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap',
                activeTab === 'bookmarks'
                  ? 'text-[#1b1109] dark:text-[#fdfbf7] border-b-2 border-[#2c241a] dark:border-[#bfa580]'
                  : 'text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300',
              )}
            >
              <BookmarkIcon className="w-3.5 h-3.5" />
              <span>Bookmarks</span>
              <span className="text-[11px] tabular-nums text-[#7c6d5c] dark:text-[#a89b8b] font-sans font-semibold">
                ({scopedBookmarks.length})
              </span>
            </button>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onImportHighlights && novels.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (activeTab !== 'highlights') {
                    onTabChange('highlights');
                    setIsImportPanelOpen(true);
                  } else {
                    setIsImportPanelOpen((prev) => !prev);
                  }
                }}
                aria-expanded={activeTab === 'highlights' && isImportPanelOpen}
                title="Discover and import popular highlights with Gemini"
                className={cn(
                  'h-6 px-2 text-[11px] font-sans font-semibold whitespace-nowrap cursor-pointer gap-1',
                  activeTab === 'highlights' && isImportPanelOpen
                    ? 'border-amber-600 bg-amber-600/15 text-amber-800 dark:text-amber-300'
                    : isDarkMode
                      ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f]'
                      : 'border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]',
                )}
              >
                <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                <span>Import</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setShareMenuTarget((prev) => (prev === 'header' ? null : 'header'))
              }
              disabled={
                activeTab === 'highlights'
                  ? filteredHighlights.length === 0
                  : filteredBookmarks.length === 0
              }
              aria-expanded={shareMenuTarget === 'header'}
              title={
                activeTab === 'highlights'
                  ? 'Share visible highlights'
                  : 'Share visible bookmarks'
              }
              className={cn(
                'h-6 px-2 text-[11px] font-sans font-semibold whitespace-nowrap cursor-pointer gap-1',
                shareMenuTarget === 'header'
                  ? 'border-amber-600 bg-amber-600/15 text-amber-800 dark:text-amber-300'
                  : isDarkMode
                    ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f]'
                    : 'border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]',
              )}
            >
              {shareFeedback?.targetId === 'header' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span>{shareFeedback.label}</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>Share</span>
                </>
              )}
            </Button>
            {canSyncCloud && onSyncCloud && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-gray-400 hover:text-[#241910] dark:hover:text-[#fdfbf7] cursor-pointer"
                onClick={handleSync}
                disabled={isSyncing}
                title="Sync from cloud"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isSyncing && 'animate-spin')} />
              </Button>
            )}
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className="h-6 w-6 rounded-md text-gray-400 hover:text-[#241910] hover:bg-black/5 dark:hover:text-[#fdfbf7] dark:hover:bg-white/10"
              iconClassName="w-3.5 h-3.5"
            />
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-gray-400 hover:text-[#241910] dark:hover:text-[#fdfbf7] cursor-pointer"
              onClick={onClose}
              aria-label="Close Highlights and Bookmarks"
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        {shareMenuTarget === 'header' && (() => {
          const collectionPayload = getCollectionSharePayload();
          if (!collectionPayload) return null;
          return (
            <div
              className={cn(
                'mb-1.5 p-2 rounded-md border flex items-center flex-wrap gap-1.5 shrink-0',
                isDarkMode
                  ? 'bg-[#171310] border-[#3d342b]'
                  : 'bg-[#d4bc97] border-[#b2956b]',
              )}
            >
              <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400 mr-0.5">
                Share {activeTab === 'highlights' ? `${filteredHighlights.length}` : `${filteredBookmarks.length}`}:
              </span>
              {renderShareOptions(collectionPayload, 'header', 'inline')}
            </div>
          );
        })()}

        {shareError && (
          <div className="mb-1.5 px-2 py-1 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300 shrink-0">
            {shareError}
          </div>
        )}

        {/* Compact Search, Novel & Chapter Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5 shrink-0 font-sans">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3 h-3 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search passages, notes, tags, books..."
                aria-label="Search bookmarks and highlights"
                className={cn(
                  'pl-7 pr-6 h-7 text-[11px] font-sans',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#7c7063]'
                    : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c] placeholder:text-gray-400',
                )}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {booksWithSavedItems.length > 0 && currentNovelId && (
              <div className="inline-flex rounded-md border border-[#dfd4c5] dark:border-[#3d342b] overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => setBookFilter(currentNovelId)}
                  className={cn(
                    'px-2 h-7 text-[11px] font-sans font-medium whitespace-nowrap cursor-pointer transition-colors',
                    bookFilter === currentNovelId
                      ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613]'
                      : 'bg-[#decaa9] dark:bg-[#211c18] text-[#3d2817] dark:text-[#bfb3a2] hover:bg-[#c1a67d] dark:hover:bg-[#2b241e]',
                  )}
                >
                  This Book
                </button>
                <button
                  type="button"
                  onClick={() => setBookFilter('all')}
                  className={cn(
                    'px-2 h-7 text-[11px] font-sans font-medium whitespace-nowrap cursor-pointer transition-colors',
                    bookFilter === 'all'
                      ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613]'
                      : 'bg-[#decaa9] dark:bg-[#211c18] text-[#3d2817] dark:text-[#bfb3a2] hover:bg-[#c1a67d] dark:hover:bg-[#2b241e]',
                  )}
                >
                  All Books
                </button>
              </div>
            )}

            {booksWithSavedItems.length > 0 && (
              <select
                value={bookFilter}
                onChange={(e) => setBookFilter(e.target.value)}
                aria-label="Filter by novel"
                className={cn(
                  'h-7 rounded-md border px-1.5 text-[11px] font-sans max-w-[165px] truncate cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-600 shrink-0',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
                    : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c]',
                )}
              >
                <option value="all">All Novels ({booksWithSavedItems.length})</option>
                {booksWithSavedItems.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.title} ({book.activeCount})
                  </option>
                ))}
              </select>
            )}

            {availableChapters.length > 0 && (
              <select
                id="bh-chapter-filter"
                value={chapterFilter}
                onChange={(e) => setChapterFilter(e.target.value)}
                aria-label="Filter by chapter"
                className={cn(
                  'h-7 rounded-md border px-1.5 text-[11px] font-sans max-w-[180px] truncate cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-600 shrink-0',
                  chapterFilter !== 'all'
                    ? 'border-amber-600/70 dark:border-amber-500/60 font-medium'
                    : '',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
                    : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c]',
                )}
              >
                <option value="all">All Chapters ({availableChapters.length})</option>
                {availableChapters.map((ch) => (
                  <option key={ch.key} value={ch.key}>
                    {bookFilter === 'all' && booksWithSavedItems.length > 1
                      ? `${ch.chapterTitle} — ${ch.novelTitle} (${ch.count})`
                      : `${ch.chapterTitle} (${ch.count})`}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                title="Reset all filters"
                className={cn(
                  'inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors shrink-0',
                  isDarkMode
                    ? 'border-[#3d342b] bg-[#211c18] text-[#dfd5c6] hover:bg-[#2c251f] hover:border-amber-500/50'
                    : 'border-[#dfd4c5] bg-[#decaa9] text-[#3d2817] hover:bg-[#c1a67d] hover:border-amber-600/50',
                )}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
        </div>

        {/* Custom Tag Filter Bar (single-line horizontal scroll to save vertical space) */}
        {activeTabTags.length > 0 && (
          <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b border-[#efe7dc] dark:border-[#2d251e] shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1 py-0.5">
              <span className="text-[10px] font-sans font-medium text-gray-400 flex items-center gap-0.5 mr-0.5 shrink-0">
                <Tag className="w-2.5 h-2.5" />
                Tags:
              </span>
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10.5px] leading-tight font-sans transition-colors cursor-pointer whitespace-nowrap shrink-0 border',
                  selectedTags.length === 0
                    ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613] border-transparent font-medium'
                    : 'bg-transparent border-[#dfd4c5] dark:border-[#3d342b] text-[#6b5d4d] dark:text-[#bfb3a2] hover:border-[#b9a68f]',
                )}
              >
                All
              </button>
              {activeTabTags.map((tagItem) => {
                const isSelected = selectedTags.some(
                  (t) => t.toLowerCase() === tagItem.label.toLowerCase(),
                );
                return (
                  <button
                    key={tagItem.label}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleSelectedTag(tagItem.label)}
                    className={cn(
                      'px-1.5 py-0.5 rounded text-[10.5px] leading-tight font-sans transition-colors cursor-pointer whitespace-nowrap shrink-0 border',
                      isSelected
                        ? 'bg-amber-600 text-white border-amber-600 font-medium'
                        : 'bg-transparent border-[#dfd4c5] dark:border-[#3d342b] text-[#3d2817] dark:text-[#cfc3b3] hover:border-amber-500/60',
                    )}
                  >
                    #{tagItem.label}{' '}
                    <span className={cn('text-[10px] opacity-75 tabular-nums', isSelected && 'text-white/90')}>
                      ({tagItem.count})
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedTags.length >= 2 && (
              <div
                role="group"
                aria-label="Tag match mode"
                className={cn(
                  'inline-flex items-center p-0.5 rounded border text-[10px] font-sans shrink-0',
                  isDarkMode
                    ? 'bg-[#171310] border-[#352c23]'
                    : 'bg-[#c7ae87] border-[#dfd4c5]',
                )}
              >
                <span className="px-1 text-[#8a7c6c] dark:text-[#968877]">Match:</span>
                {(['any', 'all'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTagMatchMode(mode)}
                    aria-pressed={tagMatchMode === mode}
                    className={cn(
                      'px-1.5 py-0.5 rounded cursor-pointer font-medium capitalize transition-colors',
                      tagMatchMode === mode
                        ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613]'
                        : 'text-[#6b5d4d] dark:text-[#a89b8b] hover:text-[#1a140e] dark:hover:text-white',
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 1: Bookmarks */}
        {activeTab === 'bookmarks' && (
          <>
            {bookmarks.length > 0 && (
              <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0 font-sans">
                <div
                  role="group"
                  aria-label="Organize bookmarks"
                  className={cn(
                    'inline-flex items-center p-0.5 rounded-md border overflow-x-auto no-scrollbar',
                    isDarkMode
                      ? 'bg-[#171310] border-[#352c23]'
                      : 'bg-[#c7ae87] border-[#dfd4c5]',
                  )}
                >
                  {(
                    [
                      { id: 'none', label: 'Recent', icon: List },
                      { id: 'book', label: 'By Book', icon: BookOpen },
                      { id: 'chapter', label: 'By Chapter', icon: Layers },
                      { id: 'date', label: 'By Date', icon: CalendarDays },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const isActive = bookmarkGrouping === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBookmarkGrouping(opt.id)}
                        aria-pressed={isActive}
                        className={cn(
                          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                          isActive
                            ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613] shadow-sm'
                            : 'text-[#6b5d4d] dark:text-[#a89b8b] hover:text-[#1a140e] dark:hover:text-white',
                        )}
                      >
                        <Icon className="w-2.5 h-2.5 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="text-[10.5px] tabular-nums text-[#8a7c6c] dark:text-[#968877] whitespace-nowrap shrink-0">
                  {hasActiveFilters
                    ? `${filteredBookmarks.length} / ${bookmarks.length}`
                    : `${filteredBookmarks.length} ${
                        filteredBookmarks.length === 1 ? 'bookmark' : 'bookmarks'
                      }`}
                </span>
              </div>
            )}

            <div
              className={cn(
                'flex-1 min-h-0 pr-1 overflow-y-auto',
                isDarkMode ? 'sidebar-scrollbar-dark' : 'sidebar-scrollbar-light',
              )}
            >
              {filteredBookmarks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-gray-400 dark:text-gray-500 space-y-3">
                  <BookmarkIcon className="w-12 h-12 opacity-25" />
                  <p className="font-medium text-sm">
                    {bookmarks.length === 0
                      ? 'No bookmarks saved yet.'
                      : scopedBookmarks.length === 0 && bookFilter !== 'all'
                        ? `No bookmarks saved in ${getNovelTitle(bookFilter)}.`
                        : 'No bookmarks match your filters.'}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 text-center max-w-sm">
                    {bookmarks.length === 0
                      ? 'Press the Save icon in the reading controls to save your exact reading position with optional notes and tags.'
                      : 'Try clearing your search query or adjusting the novel, chapter, or tag filters.'}
                  </p>
                  {hasActiveFilters && bookmarks.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      {bookFilter !== 'all' && bookmarks.length > scopedBookmarks.length && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setBookFilter('all')}
                          className="h-7 text-xs cursor-pointer"
                        >
                          Show all novels ({bookmarks.length})
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={resetAllFilters}
                        className="h-7 text-xs cursor-pointer"
                      >
                        Reset filters
                      </Button>
                    </div>
                  )}
                </div>
              ) : (() => {
                const renderBookmarkCard = (
                  bookmark: Bookmark,
                  hideBookBadge = false,
                ) => {
                  const isEditing = editingKey === `bookmark:${bookmark.id}`;
                  const showNovelLabel = !hideBookBadge;
                  const bookmarkChapterKey = makeChapterKey(
                    bookmark.novelId,
                    bookmark.chapterIndex,
                    bookmark.chapterTitle,
                  );

                  return (
                    <div
                      key={bookmark.id}
                      className={cn(
                        'group relative border border-[#e8ded1] dark:border-[#2e2620] bg-[#decaa9]/75 dark:bg-[#211c18] px-3 py-2 rounded-lg transition-all shadow-sm',
                        !isEditing && 'hover:border-[#c5b59e] dark:hover:border-[#4a3e34] hover:shadow',
                      )}
                    >
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          {showNovelLabel && (
                            <button
                              type="button"
                              onClick={() =>
                                setBookFilter(
                                  bookFilter === bookmark.novelId ? 'all' : bookmark.novelId,
                                )
                              }
                              title={`Filter by ${getNovelTitle(bookmark.novelId)}`}
                              className="inline-flex items-center gap-1 text-[10.5px] font-sans font-medium text-amber-800/85 dark:text-amber-300/85 hover:underline truncate max-w-[180px] cursor-pointer"
                            >
                              <BookOpen className="w-2.5 h-2.5 shrink-0 opacity-80" />
                              <span className="truncate">
                                {renderHighlightedText(getNovelTitle(bookmark.novelId))}
                              </span>
                              <span className="text-[#8a7c6c] dark:text-[#968877] opacity-60 no-underline" aria-hidden="true">·</span>
                            </button>
                          )}
                          <p className="text-[10.5px] font-sans text-[#8a7c6c] dark:text-[#968877] leading-tight truncate flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setChapterFilter(
                                  chapterFilter === bookmarkChapterKey ? 'all' : bookmarkChapterKey,
                                )
                              }
                              title={`Filter by ${bookmark.chapterTitle}`}
                              className="hover:underline hover:text-[#2d1f13] dark:hover:text-[#ece6dd] cursor-pointer truncate"
                            >
                              {renderHighlightedText(bookmark.chapterTitle)}
                            </button>
                            {bookmark.sceneTitle && bookmark.sceneTitle !== bookmark.chapterTitle && (
                              <>
                                <span className="opacity-60" aria-hidden="true">·</span>
                                <span className="truncate">{renderHighlightedText(bookmark.sceneTitle)}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[11px] text-stone-500 dark:text-stone-400 hover:text-[#241910] dark:hover:text-white cursor-pointer whitespace-nowrap"
                            onClick={() =>
                              isEditing ? cancelEditing() : startEditing('bookmark', bookmark)
                            }
                            title={bookmark.note || bookmark.tags?.length ? 'Edit note or tags' : 'Add note or tags'}
                          >
                            <Pencil className="w-3 h-3 mr-1" />
                            <span>{bookmark.note || bookmark.tags?.length ? 'Edit' : 'Note'}</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-gray-400 hover:text-[#241910] dark:hover:text-white h-6 w-6 cursor-pointer"
                            onClick={() =>
                              setShareMenuTarget((prev) =>
                                prev === `bookmark:${bookmark.id}` ? null : `bookmark:${bookmark.id}`,
                              )
                            }
                            title="Share bookmark"
                          >
                            {shareFeedback?.targetId === `bookmark:${bookmark.id}` ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Share2 className="w-3 h-3" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-gray-400 hover:text-red-500 dark:hover:text-red-400 h-6 w-6 cursor-pointer"
                            onClick={() => onDeleteBookmark(bookmark)}
                            title="Delete bookmark"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>

                      <blockquote
                        className={cn(
                          'font-serif text-[13.5px] sm:text-[14px] leading-[1.45] font-medium text-[#1a140e] dark:text-[#f6f0e6] border-l border-[#cbb89e] dark:border-[#534638] pl-2.5',
                          !isEditing && 'cursor-pointer hover:border-[#8b7355] dark:hover:border-amber-500/70 transition-colors',
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isEditing) onLoadBookmark(bookmark);
                        }}
                      >
                        &ldquo;{renderHighlightedText(bookmark.previewText)}&rdquo;
                      </blockquote>

                      {!isEditing && bookmark.note && (
                        <div
                          className={cn(
                            'mt-1.5 px-2 py-1.5 rounded border text-[11px] leading-snug whitespace-pre-wrap',
                            isDarkMode
                              ? 'bg-[#191511] border-[#352c23] text-[#dfd5c6]'
                              : 'bg-[#d4bc97] border-[#e6dac8] text-[#3d3123]',
                          )}
                        >
                          <span className="inline-flex items-center gap-1 text-[9.5px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400 mr-1.5">
                            <StickyNote className="w-2.5 h-2.5" />
                            Note:
                          </span>
                          {renderHighlightedText(bookmark.note)}
                        </div>
                      )}

                      {!isEditing && bookmark.tags && bookmark.tags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {bookmark.tags.map((tag) => {
                            const isTagActive = selectedTags.some(
                              (t) => t.toLowerCase() === tag.toLowerCase(),
                            );
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => toggleSelectedTag(tag)}
                                className={cn(
                                  'text-[10px] font-sans px-1.5 py-0.5 rounded border transition-colors cursor-pointer',
                                  isTagActive
                                    ? 'bg-amber-600 text-white border-amber-600 font-medium'
                                    : isDarkMode
                                      ? 'bg-[#1b1713] border-[#383027] text-[#cfc3b3] hover:border-amber-500/60'
                                      : 'bg-[#d9c3a0] border-[#dfd3c3] text-[#3d2817] hover:border-amber-600',
                                )}
                                title={
                                  isTagActive
                                    ? `Remove #${tag} filter`
                                    : `Filter by #${tag}`
                                }
                              >
                                #{renderHighlightedText(tag)}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {shareMenuTarget === `bookmark:${bookmark.id}` && (
                        <div
                          className={cn(
                            'mt-1.5 p-2 rounded-md border flex items-center flex-wrap gap-1.5',
                            isDarkMode
                              ? 'bg-[#171310] border-[#3d342b]'
                              : 'bg-[#d4bc97] border-[#dcd0bf]',
                          )}
                        >
                          <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mr-1">
                            Share via:
                          </span>
                          {renderShareOptions(
                            getBookmarkSharePayload(bookmark),
                            `bookmark:${bookmark.id}`,
                            'inline',
                            bookmark.previewText?.trim()
                              ? {
                                  text: bookmark.previewText.trim(),
                                  bookTitle:
                                    novelMetaMap.get(bookmark.novelId)?.title ||
                                    bookmark.novelId,
                                  author:
                                    novelMetaMap.get(bookmark.novelId)?.author ||
                                    '',
                                  chapterTitle: bookmark.chapterTitle,
                                  coverImage:
                                    novelMetaMap.get(bookmark.novelId)?.coverImage,
                                }
                              : undefined,
                          )}
                        </div>
                      )}

                      {isEditing && renderInlineEditor(() => commitBookmarkEdit(bookmark))}

                      <div className="flex items-center justify-between text-[10px] text-gray-400 dark:text-gray-500 mt-1.5 pt-1 border-t border-[#f0e8dc] dark:border-[#2a231d]">
                        <span>{new Date(bookmark.timestamp).toLocaleString()}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-[11px] text-stone-700 dark:text-stone-300 hover:text-[#241910] dark:hover:text-white cursor-pointer gap-0.5 whitespace-nowrap"
                          onClick={(e) => {
                            e.stopPropagation();
                            onLoadBookmark(bookmark);
                          }}
                        >
                          <span>Jump to bookmark</span>
                          <ChevronRight className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  );
                };

                if (bookmarkGrouping === 'book') {
                  return (
                    <div className="space-y-3">
                      {bookmarksByBook.map((group) => (
                        <section key={group.novelId} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <BookOpen className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0 self-center" />
                              <h3 className="font-serif text-sm font-bold truncate">
                                {group.title}
                              </h3>
                              {group.author && (
                                <span className="text-[11px] font-sans text-[#8a7c6c] dark:text-[#968877] truncate hidden sm:inline">
                                  · {group.author}
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'bookmark' : 'bookmarks'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((b) => renderBookmarkCard(b, true))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                if (bookmarkGrouping === 'chapter') {
                  return (
                    <div className="space-y-3">
                      {bookmarksByChapter.map((group) => (
                        <section key={group.key} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <Layers className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0 self-center" />
                              <h3 className="font-serif text-sm font-bold truncate">
                                {group.chapterTitle}
                              </h3>
                              {bookFilter === 'all' && (
                                <span className="text-[11px] font-sans text-[#8a7c6c] dark:text-[#968877] truncate hidden sm:inline">
                                  · {group.novelTitle}
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'bookmark' : 'bookmarks'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((b) => renderBookmarkCard(b, bookFilter !== 'all'))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                if (bookmarkGrouping === 'date') {
                  return (
                    <div className="space-y-3">
                      {bookmarksByDate.map((group) => (
                        <section key={group.dateKey} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <CalendarDays className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                              <h3 className="text-[11px] font-sans uppercase tracking-[0.12em] font-semibold text-[#3d2817] dark:text-[#cfc3b3]">
                                {group.heading}
                              </h3>
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'bookmark' : 'bookmarks'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((b) => renderBookmarkCard(b, false))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                return (
                  <div className="space-y-1.5">
                    {filteredBookmarks.map((b) => renderBookmarkCard(b, false))}
                  </div>
                );
              })()}
            </div>
          </>
        )}

        {/* Tab 2: Highlights */}
        {activeTab === 'highlights' && (
          <>
            {isImportPanelOpen && onImportHighlights && novels.length > 0 && (
              <ImportPopularHighlightsPanel
                novels={novels}
                defaultNovelId={
                  bookFilter !== 'all' ? bookFilter : currentNovelId || novels[0]?.id || null
                }
                bookVersions={bookVersions}
                existingHighlights={highlights}
                isDarkMode={isDarkMode}
                onClose={() => setIsImportPanelOpen(false)}
                onResolveLocations={onResolveHighlightLocations}
                onImportHighlights={onImportHighlights}
                onAfterImport={(importedNovelId, importedCount) => {
                  if (importedCount > 0 && bookFilter !== 'all' && bookFilter !== importedNovelId) {
                    setBookFilter(importedNovelId);
                  }
                }}
              />
            )}

            {highlights.length > 0 && (
              <div className="flex items-center justify-between gap-2 mb-1.5 shrink-0 font-sans">
                <div
                  role="group"
                  aria-label="Organize highlights"
                  className={cn(
                    'inline-flex items-center p-0.5 rounded-md border overflow-x-auto no-scrollbar',
                    isDarkMode
                      ? 'bg-[#171310] border-[#352c23]'
                      : 'bg-[#c7ae87] border-[#dfd4c5]',
                  )}
                >
                  {(
                    [
                      { id: 'none', label: 'Recent', icon: List },
                      { id: 'book', label: 'By Book', icon: BookOpen },
                      { id: 'chapter', label: 'By Chapter', icon: Layers },
                      { id: 'date', label: 'By Date', icon: CalendarDays },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const isActive = highlightGrouping === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHighlightGrouping(opt.id)}
                        aria-pressed={isActive}
                        className={cn(
                          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                          isActive
                            ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613] shadow-sm'
                            : 'text-[#6b5d4d] dark:text-[#a89b8b] hover:text-[#1a140e] dark:hover:text-white',
                        )}
                      >
                        <Icon className="w-2.5 h-2.5 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="text-[10.5px] tabular-nums text-[#8a7c6c] dark:text-[#968877] whitespace-nowrap shrink-0">
                  {hasActiveFilters
                    ? `${filteredHighlights.length} / ${highlights.length}`
                    : `${filteredHighlights.length} ${
                        filteredHighlights.length === 1 ? 'highlight' : 'highlights'
                      }`}
                </span>
              </div>
            )}

            <div
              className={cn(
                'flex-1 min-h-0 pr-1 overflow-y-auto',
                isDarkMode ? 'sidebar-scrollbar-dark' : 'sidebar-scrollbar-light',
              )}
            >
              {filteredHighlights.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-gray-400 dark:text-gray-500 space-y-2.5">
                  <Highlighter className="w-10 h-10 opacity-25" />
                  <p className="font-medium text-sm">
                    {highlights.length === 0
                      ? 'No highlights saved yet.'
                      : scopedHighlights.length === 0 && bookFilter !== 'all'
                        ? `No highlights saved in ${getNovelTitle(bookFilter)}.`
                        : 'No highlights match your filters.'}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 text-center max-w-sm leading-relaxed">
                    {highlights.length === 0 ? (
                      <>
                        Select text while reading and tap{' '}
                        <strong className="text-gray-600 dark:text-gray-300">Highlight</strong> or{' '}
                        <strong className="text-gray-600 dark:text-gray-300">Ask Companion</strong> to save passages here.
                      </>
                    ) : (
                      'Try clearing your search query or adjusting the novel, chapter, or tag filters.'
                    )}
                  </p>
                  {!isImportPanelOpen &&
                    onImportHighlights &&
                    novels.length > 0 &&
                    (highlights.length === 0 || (scopedHighlights.length === 0 && bookFilter !== 'all')) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setIsImportPanelOpen(true)}
                        className={cn(
                          'h-7 px-2.5 text-xs font-medium cursor-pointer gap-1.5 mt-1',
                          isDarkMode
                            ? 'border-amber-600/50 bg-amber-950/30 text-amber-300 hover:bg-amber-950/55'
                            : 'border-amber-600/50 bg-[#d5bb90] text-amber-800 hover:bg-amber-100',
                        )}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Import Popular Highlights with Gemini</span>
                      </Button>
                    )}
                  {hasActiveFilters && highlights.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      {bookFilter !== 'all' && highlights.length > scopedHighlights.length && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setBookFilter('all')}
                          className="h-7 text-xs cursor-pointer"
                        >
                          Show all novels ({highlights.length})
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={resetAllFilters}
                        className="h-7 text-xs cursor-pointer"
                      >
                        Reset filters
                      </Button>
                    </div>
                  )}
                </div>
              ) : (() => {
                const renderHighlightCard = (
                  highlight: Highlight,
                  hideBookBadge = false,
                ) => {
                  const isEditing = editingKey === `highlight:${highlight.id}`;
                  const isInsightExpanded = expandedInsightIds.has(highlight.id);
                  const showNovelLabel = !hideBookBadge;
                  const highlightSharePayload = getHighlightSharePayload(highlight);
                  const highlightShareTargetId = `highlight:${highlight.id}`;
                  const highlightQuoteCardPayload: QuoteSharePayload = {
                    text: highlight.text,
                    bookTitle:
                      novelMetaMap.get(highlight.novelId)?.title || highlight.novelId,
                    author: novelMetaMap.get(highlight.novelId)?.author || '',
                    chapterTitle: highlight.chapterTitle,
                    coverImage: novelMetaMap.get(highlight.novelId)?.coverImage,
                  };
                  const highlightXHref = buildXShareIntentUrl(
                    highlightSharePayload.quoteText,
                    highlightSharePayload.shortContext,
                  );
                  const highlightThreadsHref = buildThreadsShareIntentUrl(
                    highlightSharePayload.quoteText,
                    highlightSharePayload.shortContext,
                  );
                  const highlightBlueskyHref = buildBlueskyShareIntentUrl(
                    highlightSharePayload.quoteText,
                    highlightSharePayload.shortContext,
                  );
                  const highlightIMessageHref = buildSmsShareIntentUrl(
                    highlightSharePayload.fullText,
                  );
                  const isHighlightShareExpanded =
                    shareMenuTarget === highlightShareTargetId;
                  const activeHighlightShareFeedback =
                    shareFeedback?.targetId === highlightShareTargetId
                      ? shareFeedback.label
                      : null;

                  const highlightChapterKey = makeChapterKey(
                    highlight.novelId,
                    highlight.chapterIndex,
                    highlight.chapterTitle,
                  );
                  const insightMatchesSearch =
                    searchTerms.length > 0 &&
                    Boolean(highlight.aiInsight) &&
                    searchTerms.every((term) =>
                      (highlight.aiInsight || '').toLowerCase().includes(term),
                    );

                  return (
                    <div
                      key={highlight.id}
                      tabIndex={0}
                      className={cn(
                        'group relative border border-[#e8ded1] dark:border-[#2e2620] bg-[#decaa9]/75 dark:bg-[#211c18] px-3 py-2 rounded-lg transition-all shadow-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-600/60',
                        !isEditing && 'hover:border-[#c5b59e] dark:hover:border-[#4a3e34] hover:shadow',
                      )}
                    >
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          {showNovelLabel && (
                            <button
                              type="button"
                              onClick={() =>
                                setBookFilter(
                                  bookFilter === highlight.novelId ? 'all' : highlight.novelId,
                                )
                              }
                              title={`Filter by ${getNovelTitle(highlight.novelId)}`}
                              className="inline-flex items-center gap-1 text-[10.5px] font-sans font-medium text-amber-800/85 dark:text-amber-300/85 hover:underline truncate max-w-[180px] cursor-pointer"
                            >
                              <BookOpen className="w-2.5 h-2.5 shrink-0 opacity-80" />
                              <span className="truncate">
                                {renderHighlightedText(getNovelTitle(highlight.novelId))}
                              </span>
                              <span className="text-[#8a7c6c] dark:text-[#968877] opacity-60 no-underline" aria-hidden="true">·</span>
                            </button>
                          )}
                          <p className="text-[10.5px] font-sans text-[#8a7c6c] dark:text-[#968877] leading-tight truncate flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setChapterFilter(
                                  chapterFilter === highlightChapterKey ? 'all' : highlightChapterKey,
                                )
                              }
                              title={`Filter by ${highlight.chapterTitle}`}
                              className="hover:underline hover:text-[#2d1f13] dark:hover:text-[#ece6dd] cursor-pointer truncate"
                            >
                              {renderHighlightedText(highlight.chapterTitle)}
                            </button>
                            {highlight.sceneTitle && highlight.sceneTitle !== highlight.chapterTitle && (
                              <>
                                <span className="opacity-60" aria-hidden="true">·</span>
                                <span className="truncate">{renderHighlightedText(highlight.sceneTitle)}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[11px] text-stone-500 dark:text-stone-400 hover:text-[#241910] dark:hover:text-white cursor-pointer whitespace-nowrap"
                            onClick={() =>
                              isEditing ? cancelEditing() : startEditing('highlight', highlight)
                            }
                            title={highlight.note || highlight.tags?.length ? 'Edit note or tags' : 'Add note or tags'}
                          >
                            <Pencil className="w-3 h-3 mr-1" />
                            <span>{highlight.note || highlight.tags?.length ? 'Edit' : 'Note'}</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-gray-400 hover:text-[#241910] dark:hover:text-white h-6 w-6 cursor-pointer"
                            onClick={() => onCopyHighlight(highlight)}
                            title="Copy passage"
                          >
                            {copiedHighlightId === highlight.id ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-gray-400 hover:text-red-500 dark:hover:text-red-400 h-6 w-6 cursor-pointer"
                            onClick={() => onDeleteHighlight(highlight)}
                            title="Delete highlight"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>

                      <blockquote
                        className={cn(
                          'font-serif text-[13.5px] sm:text-[14px] leading-[1.45] font-medium text-[#1a140e] dark:text-[#f6f0e6] border-l border-[#cbb89e] dark:border-[#534638] pl-2.5',
                          !isEditing && 'cursor-pointer hover:border-[#8b7355] dark:hover:border-amber-500/70 transition-colors',
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isEditing) onLoadHighlight(highlight);
                        }}
                      >
                        &ldquo;{renderHighlightedText(highlight.text)}&rdquo;
                      </blockquote>

                      {!isEditing && highlight.note && (
                        <div
                          className={cn(
                            'mt-1.5 px-2 py-1.5 rounded border text-[11px] leading-snug whitespace-pre-wrap',
                            isDarkMode
                              ? 'bg-[#191511] border-[#352c23] text-[#dfd5c6]'
                              : 'bg-[#d4bc97] border-[#e6dac8] text-[#3d3123]',
                          )}
                        >
                          <span className="inline-flex items-center gap-1 text-[9.5px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400 mr-1.5">
                            <StickyNote className="w-2.5 h-2.5" />
                            Note:
                          </span>
                          {renderHighlightedText(highlight.note)}
                        </div>
                      )}

                      {/* AI Insight Markdown if companion source (collapsed by default) */}
                      {!isEditing && highlight.aiInsight && (
                        <div
                          className={cn(
                            'mt-1.5 rounded border overflow-hidden text-xs',
                            isDarkMode
                              ? 'bg-[#191511] border-[#352c23] text-[#dfd5c6]'
                              : 'bg-[#d4bc97] border-[#e6dac8] text-[#3d3123]',
                          )}
                        >
                          <button
                            type="button"
                            aria-expanded={isInsightExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleInsightExpanded(highlight.id);
                            }}
                            className={cn(
                              'w-full px-2 py-1 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-600',
                              isDarkMode
                                ? 'hover:bg-[#231d18]'
                                : 'hover:bg-[#f1eadf]',
                            )}
                          >
                            <span className="flex items-center gap-1 text-[9.5px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                              <Sparkles className="w-2.5 h-2.5 shrink-0" />
                              <span>AI Companion Insight</span>
                              {insightMatchesSearch && !isInsightExpanded && (
                                <span className="ml-1 font-normal normal-case tracking-normal text-amber-700/80 dark:text-amber-300/80">
                                  (match)
                                </span>
                              )}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[10.5px] font-sans font-medium whitespace-nowrap shrink-0',
                                isDarkMode ? 'text-[#a89b8b]' : 'text-[#6e5f4d]',
                              )}
                            >
                              <span>{isInsightExpanded ? 'Hide' : 'Show'}</span>
                              <ChevronDown
                                className={cn(
                                  'w-3 h-3 transition-transform duration-150 shrink-0',
                                  isInsightExpanded && 'rotate-180',
                                )}
                              />
                            </span>
                          </button>

                          {isInsightExpanded && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              transition={{ duration: 0.15 }}
                              className={cn(
                                'px-2 pb-2 pt-1.5 border-t prose prose-xs dark:prose-invert max-w-none text-[11px] leading-snug',
                                isDarkMode ? 'border-[#2e261f]' : 'border-[#e6dac8]',
                              )}
                            >
                              <Markdown>{highlight.aiInsight}</Markdown>
                            </motion.div>
                          )}
                        </div>
                      )}

                      {!isEditing && highlight.tags && highlight.tags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {highlight.tags.map((tag) => {
                            const isTagActive = selectedTags.some(
                              (t) => t.toLowerCase() === tag.toLowerCase(),
                            );
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => toggleSelectedTag(tag)}
                                className={cn(
                                  'text-[10px] font-sans px-1.5 py-0.5 rounded border transition-colors cursor-pointer',
                                  isTagActive
                                    ? 'bg-amber-600 text-white border-amber-600 font-medium'
                                    : isDarkMode
                                      ? 'bg-[#1b1713] border-[#383027] text-[#cfc3b3] hover:border-amber-500/60'
                                      : 'bg-[#d9c3a0] border-[#dfd3c3] text-[#3d2817] hover:border-amber-600',
                                )}
                                title={
                                  isTagActive
                                    ? `Remove #${tag} filter`
                                    : `Filter by #${tag}`
                                }
                              >
                                #{renderHighlightedText(tag)}
                              </button>
                            );
                          })}
                        </div>
                      )}


                      {isEditing && renderInlineEditor(() => commitHighlightEdit(highlight))}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-gray-400 dark:text-gray-500 mt-1.5 pt-1.5 border-t border-[#d8c4a4] dark:border-[#2a231d]">
                        <div className="flex items-center flex-wrap gap-1 font-sans">
                          {onShareQuoteImage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShareMenuTarget(null);
                                onShareQuoteImage(highlightQuoteCardPayload);
                              }}
                              title="Create quote card for Facebook, Instagram, X, or Pinterest"
                              aria-label="Create quote card"
                              className={cn(
                                'inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                                isDarkMode
                                  ? 'bg-[#26201a] border-[#3d342b] text-amber-200 hover:bg-[#312921] hover:border-amber-500/50'
                                  : 'bg-[#d5bd97] border-[#9f8157] text-[#24170c] hover:bg-[#c6aa80]',
                              )}
                            >
                              <ImageIcon className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>Quote Card</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={facebookShareBusyId === highlightShareTargetId}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleShareCardToFacebook(
                                highlightQuoteCardPayload,
                                highlightShareTargetId,
                                false,
                              );
                            }}
                            title="Open a Facebook post with this highlight card preview"
                            aria-label="Share highlight card on Facebook"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60',
                              isDarkMode
                                ? 'text-[#cfc3b3] hover:text-white hover:bg-white/10'
                                : 'text-[#3a2a1c] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            {facebookShareBusyId === highlightShareTargetId ? (
                              <Loader2 className="w-3 h-3 animate-spin text-[#1877F2] shrink-0" />
                            ) : (
                              <FacebookBrandIcon className="w-3 h-3 text-[#1877F2] shrink-0" />
                            )}
                            <span className="hidden sm:inline">Facebook</span>
                          </button>
                          <a
                            href={highlightXHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              notifyShareAction(highlightShareTargetId, 'Opened X', false);
                            }}
                            title="Share quote on X"
                            aria-label="Share quote on X"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'text-[#cfc3b3] hover:text-white hover:bg-white/10'
                                : 'text-[#3a2a1c] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            <XBrandIcon className="w-3 h-3 shrink-0" />
                            <span className="hidden sm:inline">X</span>
                          </a>
                          <a
                            href={highlightThreadsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              notifyShareAction(highlightShareTargetId, 'Opened Threads', false);
                            }}
                            title="Share quote on Threads"
                            aria-label="Share quote on Threads"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'text-[#cfc3b3] hover:text-white hover:bg-white/10'
                                : 'text-[#3a2a1c] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            <ThreadsBrandIcon className="w-3 h-3 shrink-0" />
                            <span className="hidden md:inline">Threads</span>
                          </a>
                          <a
                            href={highlightBlueskyHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              notifyShareAction(highlightShareTargetId, 'Opened Bluesky', false);
                            }}
                            title="Share quote on Bluesky"
                            aria-label="Share quote on Bluesky"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'text-[#cfc3b3] hover:text-white hover:bg-white/10'
                                : 'text-[#3a2a1c] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            <BlueskyBrandIcon className="w-3 h-3 text-sky-500 dark:text-sky-400 shrink-0" />
                            <span className="hidden lg:inline">Bluesky</span>
                          </a>
                          <a
                            href={highlightIMessageHref}
                            onClick={(e) => {
                              e.stopPropagation();
                              notifyShareAction(highlightShareTargetId, 'iMessage opened', false);
                            }}
                            title="Share quote via iMessage"
                            aria-label="Share quote via iMessage"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                              isDarkMode
                                ? 'text-[#cfc3b3] hover:text-white hover:bg-white/10'
                                : 'text-[#3a2a1c] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            <MessageCircle className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span className="hidden sm:inline">iMessage</span>
                          </a>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShareMenuTarget((prev) =>
                                prev === highlightShareTargetId ? null : highlightShareTargetId,
                              );
                            }}
                            aria-expanded={isHighlightShareExpanded}
                            title="More social sharing options (WhatsApp, Reddit, Gmail, Copy, Download)"
                            aria-label="More sharing options"
                            className={cn(
                              'inline-flex items-center justify-center gap-1 h-6 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                              isHighlightShareExpanded
                                ? isDarkMode
                                  ? 'bg-amber-600/20 text-amber-200'
                                  : 'bg-[#c5aa80] text-[#1b1109]'
                                : isDarkMode
                                  ? 'text-[#a89b8b] hover:text-white hover:bg-white/10'
                                  : 'text-[#5b4733] hover:text-[#1b1109] hover:bg-black/8',
                            )}
                          >
                            <Share2 className="w-3 h-3 shrink-0" />
                            <span>More</span>
                          </button>
                          {activeHighlightShareFeedback && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 ml-1">
                              <Check className="w-3 h-3 shrink-0" />
                              <span>{activeHighlightShareFeedback}</span>
                            </span>
                          )}
                          {facebookReadyLink?.targetId === highlightShareTargetId && (
                            <a
                              href={facebookReadyLink.facebookShareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-0.5 text-[10.5px] font-medium underline underline-offset-2 text-[#1877F2] hover:opacity-80 ml-1 whitespace-nowrap"
                            >
                              <span>Open Post</span>
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-1 ml-auto">
                          <span
                            title={new Date(highlight.timestamp).toLocaleString()}
                            className="hidden sm:inline text-[10px] text-[#7c6d5c] dark:text-[#84786a] mr-1 tabular-nums"
                          >
                            {new Date(highlight.timestamp).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                          {onAddHighlightToVocab &&
                            Boolean(extractSingleVocabWord(highlight.text)) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={addingVocabId === highlight.id}
                                className="h-5 px-1.5 text-[11px] text-amber-800 dark:text-amber-300 hover:text-amber-950 dark:hover:text-amber-100 cursor-pointer gap-1 whitespace-nowrap"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  setAddingVocabId(highlight.id);
                                  try {
                                    const res = await onAddHighlightToVocab(highlight);
                                    if (!res || !res.error || res.added || res.alreadyExists) {
                                      setAddedVocabIds((prev) => {
                                        const next = new Set(prev);
                                        next.add(highlight.id);
                                        return next;
                                      });
                                    }
                                  } finally {
                                    setAddingVocabId(null);
                                  }
                                }}
                                title="Add highlighted word to Vocabulary Builder"
                              >
                                {addingVocabId === highlight.id ? (
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                ) : addedVocabIds.has(highlight.id) ? (
                                  <Check className="w-2.5 h-2.5 text-emerald-500" />
                                ) : (
                                  <BookA className="w-2.5 h-2.5" />
                                )}
                                <span>
                                  {addedVocabIds.has(highlight.id)
                                    ? 'In Vocab'
                                    : 'Add to Vocab'}
                                </span>
                              </Button>
                            )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 px-1.5 text-[11px] text-stone-700 dark:text-stone-300 hover:text-[#241910] dark:hover:text-white cursor-pointer gap-0.5 whitespace-nowrap"
                            onClick={(e) => {
                              e.stopPropagation();
                              onLoadHighlight(highlight);
                            }}
                          >
                            <span>Jump</span>
                            <ChevronRight className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>

                      {isHighlightShareExpanded && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            'mt-1.5 p-2 rounded-md border flex items-center flex-wrap gap-1.5',
                            isDarkMode
                              ? 'bg-[#171310] border-[#3d342b]'
                              : 'bg-[#d4bc97] border-[#b2956b]',
                          )}
                        >
                          <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400 mr-0.5">
                            More ways:
                          </span>
                          {renderShareOptions(
                            highlightSharePayload,
                            highlightShareTargetId,
                            'inline',
                            highlightQuoteCardPayload,
                            { excludePrimarySocials: true },
                          )}
                        </div>
                      )}
                    </div>
                  );
                };

                if (highlightGrouping === 'book') {
                  return (
                    <div className="space-y-3">
                      {highlightsByBook.map((group) => (
                        <section key={group.novelId} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <BookOpen className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0 self-center" />
                              <h3 className="font-serif text-sm font-bold truncate">
                                {group.title}
                              </h3>
                              {group.author && (
                                <span className="text-[11px] font-sans text-[#8a7c6c] dark:text-[#968877] truncate hidden sm:inline">
                                  · {group.author}
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'quote' : 'quotes'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((h) => renderHighlightCard(h, true))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                if (highlightGrouping === 'chapter') {
                  return (
                    <div className="space-y-3">
                      {highlightsByChapter.map((group) => (
                        <section key={group.key} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <Layers className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0 self-center" />
                              <h3 className="font-serif text-sm font-bold truncate">
                                {group.chapterTitle}
                              </h3>
                              {bookFilter === 'all' && (
                                <span className="text-[11px] font-sans text-[#8a7c6c] dark:text-[#968877] truncate hidden sm:inline">
                                  · {group.novelTitle}
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'quote' : 'quotes'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((h) => renderHighlightCard(h, bookFilter !== 'all'))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                if (highlightGrouping === 'date') {
                  return (
                    <div className="space-y-3">
                      {highlightsByDate.map((group) => (
                        <section key={group.dateKey} className="space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-[#a78a61] dark:border-[#352c23]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <CalendarDays className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                              <h3 className="text-[11px] font-sans uppercase tracking-[0.12em] font-semibold text-[#3d2817] dark:text-[#cfc3b3]">
                                {group.heading}
                              </h3>
                            </div>
                            <span className="text-[10.5px] font-sans tabular-nums text-[#8a7c6c] dark:text-[#968877] shrink-0">
                              {group.items.length}{' '}
                              {group.items.length === 1 ? 'quote' : 'quotes'}
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {group.items.map((h) => renderHighlightCard(h, false))}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                }

                return (
                  <div className="space-y-1.5">
                    {filteredHighlights.map((h) => renderHighlightCard(h, false))}
                  </div>
                );
              })()}
            </div>
          </>
        )}

        <Button
          className="w-full mt-1.5 h-7 text-[11px] bg-[#2c241a] dark:bg-[#3d342b] text-[#fdfbf7] hover:bg-[#4a3e34] rounded-md cursor-pointer transition-colors shrink-0"
          onClick={onClose}
        >
          Close
        </Button>
      </Card>
  );

  if (anchorEl) {
    return (
      <AnchoredDropdownPortal
        isOpen={isOpen}
        anchorEl={anchorEl}
        onClose={onClose}
        preferredWidth={800}
        align={anchorAlign}
        maxHeightPx={760}
        isMaximized={isMaximized}
        ariaLabel="Highlights and Bookmarks"
      >
        {cardContent}
      </AnchoredDropdownPortal>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      className={cn(
        'fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm',
        isMaximized && 'modal-maximized-backdrop',
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      {cardContent}
    </motion.div>
  );
}
