import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Clock,
  History,
  Loader2,
  Search,
  Trash2,
  X,
  ArrowUpRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  deleteAllReadingSessions,
  deleteReadingSession,
  deleteReadingSessionsBatch,
  getReadingSessions,
  ReadingSessionRecord,
  subscribeToReadingSessions,
} from '../services/readingSessionsService';
import {
  formatPageCount,
  getLocalDateKey,
  shiftLocalDateKey,
  wordsToPages,
} from '../services/readingStatsService';
import { formatSessionDuration } from './ReadingSessionSummaryModal';
import { ReadingTimeline } from './ReadingTimeline';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { getDynamicCatalogRecord } from '../lib/dynamicCatalog';
import { NovelMetadata } from '../types';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { SearchableBookDropdown } from './SearchableBookDropdown';

interface ReadingSessionLogViewProps {
  uid?: string | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  activeNovelId?: string | null;
  activeNovelTitle?: string;
  onSelectNovel?: (novelId: string) => void;
  compact?: boolean;
  initialScope?: 'all' | 'current';
}

interface ReadingSessionLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  uid?: string | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  activeNovelId?: string | null;
  activeNovelTitle?: string;
  onSelectNovel?: (novelId: string) => void;
  onSelectSession?: (session: ReadingSessionRecord) => void;
  initialScope?: 'all' | 'current';
  initialView?: 'log' | 'timeline';
}

function formatDayGroupHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftLocalDateKey(todayKey, -1)) return 'Yesterday';
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  const date = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

function formatTimeRange(startedAt: number, endedAt: number): string {
  const startDate = new Date(startedAt);
  const endDate = new Date(endedAt);
  const fmt: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  };
  const startStr = startDate.toLocaleTimeString(undefined, fmt);
  const endStr = endDate.toLocaleTimeString(undefined, fmt);
  if (startStr === endStr) return endStr;
  return `${startStr} – ${endStr}`;
}

function computeSessionWpm(session: ReadingSessionRecord): number | null {
  if (session.wordsRead <= 0 || session.durationSeconds < 10) return null;
  const wpm = Math.round((session.wordsRead / session.durationSeconds) * 60);
  if (wpm < 20 || wpm > 1200) return null;
  return wpm;
}

const SESSION_PAGE_SIZE = 20;

interface PendingBatchDelete {
  mode: 'selected' | 'day' | 'book' | 'all';
  label: string;
  count: number;
  ids: string[];
}

export const ReadingSessionLogView: React.FC<ReadingSessionLogViewProps> = ({
  uid,
  isDarkMode = true,
  novels,
  activeNovelId = null,
  activeNovelTitle,
  onSelectNovel,
  compact = false,
  initialScope = 'all',
}) => {
  const [versionTick, setVersionTick] = useState(0);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'current'>(() =>
    activeNovelId && initialScope === 'current' ? 'current' : 'all',
  );
  const [selectedBookFilter, setSelectedBookFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(SESSION_PAGE_SIZE);
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchTargetBookId, setBatchTargetBookId] = useState<string>('');
  const [batchTargetDateKey, setBatchTargetDateKey] = useState<string>('');
  const [pendingBatchConfirm, setPendingBatchConfirm] =
    useState<PendingBatchDelete | null>(null);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setScopeFilter(activeNovelId && initialScope === 'current' ? 'current' : 'all');
  }, [initialScope, activeNovelId]);

  useEffect(() => {
    setVersionTick((v) => v + 1);
    return subscribeToReadingSessions(() => {
      setVersionTick((v) => v + 1);
    });
  }, [uid]);

  useEffect(() => {
    if (!activeNovelId && scopeFilter === 'current') {
      setScopeFilter('all');
    }
  }, [activeNovelId, scopeFilter]);

  // Reset progressive loading window when filter criteria or user change
  useEffect(() => {
    setVisibleLimit(SESSION_PAGE_SIZE);
  }, [scopeFilter, selectedBookFilter, searchQuery, uid]);

  const novelMetaById = useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const meta of NOVELS_METADATA) {
      if (meta.id) map.set(meta.id, meta);
    }
    if (novels) {
      for (const meta of novels) {
        if (meta.id) map.set(meta.id, meta);
      }
    }
    return map;
  }, [novels]);

  const allSessions = useMemo(
    () =>
      getReadingSessions(uid).map((s) => {
        const meta =
          novelMetaById.get(s.novelId) ||
          getDynamicCatalogRecord(s.novelId)?.metadata;
        if (!meta) return s;
        const nextTitle = meta.title || s.novelTitle;
        const nextAuthor = meta.author || s.novelAuthor;
        if (nextTitle === s.novelTitle && nextAuthor === s.novelAuthor) {
          return s;
        }
        return { ...s, novelTitle: nextTitle, novelAuthor: nextAuthor };
      }),
    [uid, versionTick, novelMetaById],
  );

  // Prune stale selections and close batch bar when all sessions are gone
  useEffect(() => {
    if (allSessions.length === 0) {
      setIsBatchOpen(false);
      setPendingBatchConfirm(null);
      setSelectedIds(new Set());
      return;
    }
    const validIdSet = new Set(allSessions.map((s) => s.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIdSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [allSessions]);

  const distinctNovels = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const s of allSessions) {
      const existing = map.get(s.novelId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(s.novelId, { id: s.novelId, title: s.novelTitle, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title));
  }, [allSessions]);

  const distinctDays = useMemo(() => {
    const todayKey = getLocalDateKey();
    const map = new Map<
      string,
      { dateKey: string; label: string; count: number; ids: string[] }
    >();
    for (const s of allSessions) {
      const dateKey = getLocalDateKey(new Date(s.endedAt));
      const existing = map.get(dateKey);
      if (existing) {
        existing.count += 1;
        existing.ids.push(s.id);
      } else {
        map.set(dateKey, {
          dateKey,
          label: formatDayGroupHeading(dateKey, todayKey),
          count: 1,
          ids: [s.id],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey),
    );
  }, [allSessions]);

  useEffect(() => {
    if (distinctNovels.length === 0) {
      setBatchTargetBookId('');
      return;
    }
    if (
      !batchTargetBookId ||
      !distinctNovels.some((b) => b.id === batchTargetBookId)
    ) {
      const preferred =
        activeNovelId && scopeFilter === 'current'
          ? activeNovelId
          : selectedBookFilter !== 'all'
            ? selectedBookFilter
            : distinctNovels[0].id;
      setBatchTargetBookId(
        distinctNovels.some((b) => b.id === preferred)
          ? preferred
          : distinctNovels[0].id,
      );
    }
  }, [distinctNovels, batchTargetBookId, activeNovelId, scopeFilter, selectedBookFilter]);

  useEffect(() => {
    if (distinctDays.length === 0) {
      setBatchTargetDateKey('');
      return;
    }
    if (
      !batchTargetDateKey ||
      !distinctDays.some((d) => d.dateKey === batchTargetDateKey)
    ) {
      setBatchTargetDateKey(distinctDays[0].dateKey);
    }
  }, [distinctDays, batchTargetDateKey]);

  const filteredSessions = useMemo(() => {
    let list = allSessions;

    if (activeNovelId && scopeFilter === 'current') {
      list = list.filter((s) => s.novelId === activeNovelId);
    } else if (selectedBookFilter !== 'all') {
      list = list.filter((s) => s.novelId === selectedBookFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          s.novelTitle.toLowerCase().includes(q) ||
          (s.novelAuthor && s.novelAuthor.toLowerCase().includes(q)) ||
          (s.chapterTitle && s.chapterTitle.toLowerCase().includes(q)) ||
          (s.sceneTitle && s.sceneTitle.toLowerCase().includes(q)),
      );
    }

    return list;
  }, [allSessions, activeNovelId, scopeFilter, selectedBookFilter, searchQuery]);

  const visibleSessions = useMemo(
    () => filteredSessions.slice(0, visibleLimit),
    [filteredSessions, visibleLimit],
  );

  const hasMoreSessions = visibleSessions.length < filteredSessions.length;
  const remainingSessionsCount = Math.max(
    0,
    filteredSessions.length - visibleSessions.length,
  );

  // Progressive auto-load when scrolling near the bottom of the session log
  useEffect(() => {
    if (!hasMoreSessions) return;
    const target = loadMoreSentinelRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) =>
            Math.min(filteredSessions.length, prev + SESSION_PAGE_SIZE),
          );
        }
      },
      { rootMargin: '120px' },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreSessions, filteredSessions.length]);

  const totals = useMemo(() => {
    let words = 0;
    let passages = 0;
    let seconds = 0;
    const bookSet = new Set<string>();
    for (const s of filteredSessions) {
      words += s.wordsRead;
      passages += s.passagesRead;
      seconds += s.durationSeconds;
      bookSet.add(s.novelId);
    }
    const avgSeconds =
      filteredSessions.length > 0
        ? Math.round(seconds / filteredSessions.length)
        : 0;
    return {
      count: filteredSessions.length,
      booksCount: bookSet.size,
      words,
      passages,
      seconds,
      avgSeconds,
    };
  }, [filteredSessions]);

  const fullDayStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { totalWords: number; totalSeconds: number; totalCount: number; ids: string[] }
    >();
    for (const s of filteredSessions) {
      const dateKey = getLocalDateKey(new Date(s.endedAt));
      const existing = map.get(dateKey);
      if (existing) {
        existing.totalWords += s.wordsRead;
        existing.totalSeconds += s.durationSeconds;
        existing.totalCount += 1;
        existing.ids.push(s.id);
      } else {
        map.set(dateKey, {
          totalWords: s.wordsRead,
          totalSeconds: s.durationSeconds,
          totalCount: 1,
          ids: [s.id],
        });
      }
    }
    return map;
  }, [filteredSessions]);

  const groupedByDay = useMemo(() => {
    const todayKey = getLocalDateKey();
    const groups: Array<{
      dateKey: string;
      heading: string;
      totalWords: number;
      totalSeconds: number;
      fullCount: number;
      fullIds: string[];
      sessions: ReadingSessionRecord[];
    }> = [];
    const indexByDate = new Map<string, number>();

    for (const session of visibleSessions) {
      const dateKey = getLocalDateKey(new Date(session.endedAt));
      let idx = indexByDate.get(dateKey);
      if (idx === undefined) {
        idx = groups.length;
        indexByDate.set(dateKey, idx);
        const dayStats = fullDayStatsMap.get(dateKey);
        groups.push({
          dateKey,
          heading: formatDayGroupHeading(dateKey, todayKey),
          totalWords: dayStats?.totalWords ?? 0,
          totalSeconds: dayStats?.totalSeconds ?? 0,
          fullCount: dayStats?.totalCount ?? 0,
          fullIds: dayStats?.ids ?? [],
          sessions: [],
        });
      }
      groups[idx].sessions.push(session);
    }

    return groups;
  }, [visibleSessions, fullDayStatsMap]);

  const handleDelete = async (sessionId: string) => {
    setConfirmDeleteId(null);
    await deleteReadingSession(sessionId, uid);
  };

  const toggleSelectSession = (sessionId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  };

  const handleRequestBatchByDay = (dateKey: string, headingLabel: string, ids: string[]) => {
    if (ids.length === 0) return;
    setConfirmDeleteId(null);
    setPendingBatchConfirm({
      mode: 'day',
      label: `${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} from ${headingLabel}`,
      count: ids.length,
      ids,
    });
  };

  const handleRequestBatchByBook = (novelId: string) => {
    const book = distinctNovels.find((b) => b.id === novelId);
    if (!book) return;
    const ids = allSessions.filter((s) => s.novelId === novelId).map((s) => s.id);
    if (ids.length === 0) return;
    setConfirmDeleteId(null);
    setPendingBatchConfirm({
      mode: 'book',
      label: `${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} for "${book.title}"`,
      count: ids.length,
      ids,
    });
  };

  const handleRequestBatchSelected = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setConfirmDeleteId(null);
    setPendingBatchConfirm({
      mode: 'selected',
      label: `${ids.length} selected ${ids.length === 1 ? 'session' : 'sessions'}`,
      count: ids.length,
      ids,
    });
  };

  const handleRequestBatchAll = () => {
    if (allSessions.length === 0) return;
    setConfirmDeleteId(null);
    setPendingBatchConfirm({
      mode: 'all',
      label: `all ${allSessions.length} reading ${allSessions.length === 1 ? 'session' : 'sessions'}`,
      count: allSessions.length,
      ids: allSessions.map((s) => s.id),
    });
  };

  const handleExecuteBatchDelete = async () => {
    if (!pendingBatchConfirm || isDeletingBatch) return;
    setIsDeletingBatch(true);
    try {
      if (pendingBatchConfirm.mode === 'all') {
        await deleteAllReadingSessions(uid);
      } else {
        await deleteReadingSessionsBatch(pendingBatchConfirm.ids, uid);
      }
      setSelectedIds(new Set());
      setPendingBatchConfirm(null);
    } finally {
      setIsDeletingBatch(false);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      {/* Totals Ledger */}
      <div
        className={cn(
          'grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x border',
          isDarkMode
            ? 'bg-[#1b1713] border-[#2c241c] divide-[#2c241c]'
            : 'bg-[#decaa9] border-[#e2dacb] divide-[#e2dacb]',
        )}
      >
        <div className={cn(compact ? 'p-3.5' : 'p-4', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <History className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Sessions Logged</span>
          </div>
          <div className="text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {totals.count.toLocaleString()}
          </div>
          <div
            className={cn(
              'text-xs font-sans tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.booksCount}{' '}
            {totals.booksCount === 1 ? 'book visited' : 'books visited'}
          </div>
        </div>

        <div className={cn(compact ? 'p-3.5' : 'p-4', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Total Pages Read</span>
          </div>
          <div className="text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {formatPageCount(wordsToPages(totals.words))}
          </div>
          <div
            className={cn(
              'text-xs font-sans tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.passages.toLocaleString()}{' '}
            {totals.passages === 1 ? 'passage' : 'passages'}
          </div>
        </div>

        <div className={cn(compact ? 'p-3.5' : 'p-4', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <Clock className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Active Time</span>
          </div>
          <div className="text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {formatSessionDuration(totals.seconds)}
          </div>
          <div
            className={cn(
              'text-xs font-sans tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.count > 0
              ? `Avg ${formatSessionDuration(totals.avgSeconds)} / session`
              : 'No sessions yet'}
          </div>
        </div>
      </div>

      {/* Filter, Search & Batch Delete Toolbar */}
      {allSessions.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {activeNovelId ? (
                <div
                  className={cn(
                    'inline-flex items-center p-1 border',
                    isDarkMode
                      ? 'bg-[#120f0c] border-[#2c241c]'
                      : 'bg-[#f3efe6] border-[#ddd5c7]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setScopeFilter('all')}
                    className={cn(
                      'px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                      scopeFilter === 'all'
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-white'
                          : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                        : isDarkMode
                          ? 'text-[#9e8f7c] hover:text-white'
                          : 'text-[#6e5f4d] hover:text-[#241910]',
                    )}
                  >
                    All Books
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeFilter('current')}
                    className={cn(
                      'px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 max-w-[180px] truncate',
                      scopeFilter === 'current'
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-white'
                          : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                        : isDarkMode
                          ? 'text-[#9e8f7c] hover:text-white'
                          : 'text-[#6e5f4d] hover:text-[#241910]',
                    )}
                    title={activeNovelTitle || 'This Book'}
                  >
                    {activeNovelTitle || 'This Book'}
                  </button>
                </div>
              ) : distinctNovels.length > 1 ? (
                <SearchableBookDropdown
                  value={selectedBookFilter}
                  onChange={setSelectedBookFilter}
                  isDarkMode={isDarkMode}
                  ariaLabel="Filter sessions by book"
                  placeholder="Search books…"
                  allOption={{
                    value: 'all',
                    label: 'All Books',
                    count: allSessions.length,
                  }}
                  options={distinctNovels.map((b) => ({
                    value: b.id,
                    label: b.title,
                    count: b.count,
                  }))}
                  className="max-w-[230px]"
                  triggerClassName="rounded-none"
                />
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setIsBatchOpen((prev) => !prev);
                  setPendingBatchConfirm(null);
                }}
                aria-expanded={isBatchOpen}
                className={cn(
                  'h-8 px-2.5 border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                  isBatchOpen
                    ? isDarkMode
                      ? 'bg-[#2a231c] border-[#463a2d] text-white'
                      : 'bg-[#f3efe6] border-[#c4b8a5] text-[#1b1109]'
                    : isDarkMode
                      ? 'bg-[#120f0c] border-[#2c241c] text-[#cfc5b7] hover:bg-[#1e1914] hover:text-white'
                      : 'bg-[#decaa9] border-[#9b7d53] text-[#4a3f35] hover:bg-[#c8af89] hover:text-[#241910]',
                )}
              >
                <Trash2 className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                <span>Batch Delete</span>
              </button>
            </div>

            <div className="relative w-full sm:w-60">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                  isDarkMode ? 'text-[#8e806f]' : 'text-[#8c7e6d]',
                )}
              />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search book, author, chapter..."
                aria-label="Search reading sessions"
                className={cn(
                  'pl-8 h-8 text-xs rounded-none',
                  isDarkMode
                    ? 'bg-[#120f0c] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59]'
                    : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7e6d]',
                )}
              />
            </div>
          </div>

          {/* Expandable Batch Delete Controls */}
          {isBatchOpen && (
            <div
              className={cn(
                'border p-3.5 space-y-3',
                isDarkMode
                  ? 'bg-[#1b1713] border-[#2c241c]'
                  : 'bg-[#decaa9] border-[#e2dacb]',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-inherit">
                <div className="text-xs font-semibold">
                  Batch Remove Reading Sessions
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(new Set(filteredSessions.map((s) => s.id)))
                    }
                    className={cn(
                      'text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap',
                      isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
                    )}
                  >
                    Select matching ({filteredSessions.length})
                  </button>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className={cn(
                          'text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap',
                          isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                        )}
                      >
                        Clear ({selectedIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={handleRequestBatchSelected}
                        className="h-7 px-2.5 border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer whitespace-nowrap tabular-nums"
                      >
                        Delete Selected ({selectedIds.size})
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleRequestBatchAll}
                    className="h-7 px-2.5 border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    Delete All ({allSessions.length})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Delete by Day */}
                {distinctDays.length > 0 && (
                  <div className="flex items-center gap-2 min-w-0">
                    <label
                      htmlFor="batch-delete-day-select"
                      className={cn(
                        'text-xs shrink-0',
                        isDarkMode ? 'text-[#b5a48e]' : 'text-[#5e5040]',
                      )}
                    >
                      By Day:
                    </label>
                    <select
                      id="batch-delete-day-select"
                      value={batchTargetDateKey}
                      onChange={(e) => setBatchTargetDateKey(e.target.value)}
                      className={cn(
                        'h-8 px-2 text-xs border focus:outline-none flex-1 min-w-0 tabular-nums',
                        isDarkMode
                          ? 'bg-[#120f0c] border-[#332a22] text-[#ece6dd]'
                          : 'bg-[#fcfaf6] border-[#9b7d53] text-[#1b1109]',
                      )}
                    >
                      {distinctDays.map((d) => (
                        <option key={d.dateKey} value={d.dateKey}>
                          {d.label} ({d.count})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!batchTargetDateKey}
                      onClick={() => {
                        const target = distinctDays.find(
                          (d) => d.dateKey === batchTargetDateKey,
                        );
                        if (target) {
                          handleRequestBatchByDay(
                            target.dateKey,
                            target.label,
                            target.ids,
                          );
                        }
                      }}
                      className={cn(
                        'h-8 px-2.5 border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40',
                        isDarkMode
                          ? 'bg-[#120f0c] border-[#3d3028] text-red-400 hover:bg-red-500/10'
                          : 'bg-[#decaa9] border-[#9b7d53] text-red-700 hover:bg-red-50',
                      )}
                    >
                      Delete Day
                    </button>
                  </div>
                )}

                {/* Delete by Book */}
                {distinctNovels.length > 0 && (
                  <div className="flex items-center gap-2 min-w-0">
                    <label
                      htmlFor="batch-delete-book-select"
                      className={cn(
                        'text-xs shrink-0',
                        isDarkMode ? 'text-[#b5a48e]' : 'text-[#5e5040]',
                      )}
                    >
                      By Book:
                    </label>
                    <SearchableBookDropdown
                      id="batch-delete-book-select"
                      value={batchTargetBookId}
                      onChange={setBatchTargetBookId}
                      isDarkMode={isDarkMode}
                      ariaLabel="Select book for batch session delete"
                      placeholder="Search books…"
                      allowClear={false}
                      options={distinctNovels.map((b) => ({
                        value: b.id,
                        label: b.title,
                        count: b.count,
                      }))}
                      className="flex-1 min-w-0"
                      triggerClassName={cn(
                        'rounded-none',
                        !isDarkMode && 'bg-[#fcfaf6]',
                      )}
                    />
                    <button
                      type="button"
                      disabled={!batchTargetBookId}
                      onClick={() => handleRequestBatchByBook(batchTargetBookId)}
                      className={cn(
                        'h-8 px-2.5 border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40',
                        isDarkMode
                          ? 'bg-[#120f0c] border-[#3d3028] text-red-400 hover:bg-red-500/10'
                          : 'bg-[#decaa9] border-[#9b7d53] text-red-700 hover:bg-red-50',
                      )}
                    >
                      Delete Book
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Inline Batch Delete Confirmation Banner */}
          {pendingBatchConfirm && (
            <div
              role="alertdialog"
              aria-label="Confirm batch delete reading sessions"
              className={cn(
                'border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                isDarkMode
                  ? 'bg-[#241614] border-red-500/40 text-[#f3ede4]'
                  : 'bg-red-50 border-red-300 text-[#1b1109]',
              )}
            >
              <div className="text-xs leading-relaxed">
                Permanently delete{' '}
                <strong className="font-semibold">
                  {pendingBatchConfirm.label}
                </strong>{' '}
                from your session log and cloud history? This cannot be undone.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isDeletingBatch}
                  onClick={handleExecuteBatchDelete}
                  className="h-8 px-3 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {isDeletingBatch && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  )}
                  <span>
                    {isDeletingBatch
                      ? 'Deleting...'
                      : `Confirm Delete (${pendingBatchConfirm.count})`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isDeletingBatch}
                  onClick={() => setPendingBatchConfirm(null)}
                  className={cn(
                    'h-8 px-3 border text-xs font-medium whitespace-nowrap cursor-pointer',
                    isDarkMode
                      ? 'bg-[#1b1713] border-[#3a3026] text-[#cfc5b7] hover:text-white'
                      : 'bg-[#decaa9] border-[#9b7d53] text-[#4a3f35] hover:text-[#241910]',
                  )}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Chronological Session Groups */}
      {allSessions.length === 0 ? (
        <div
          className={cn(
            'border px-6 py-12 text-center space-y-2',
            isDarkMode
              ? 'bg-[#1b1713]/60 border-[#2c241c] text-[#b5a48e]'
              : 'bg-[#decaa9]/70 border-[#e2dacb] text-[#6e5f4d]',
          )}
        >
          <History className="w-7 h-7 mx-auto opacity-50 mb-2" />
          <p
            className={cn(
              'font-serif text-lg font-semibold',
              isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
            )}
          >
            No reading sessions recorded yet
          </p>
          <p className="text-xs max-w-md mx-auto leading-relaxed">
            Each time you open a novel, read passages, and exit the reader, your
            session page count and active reading time will be archived here.
          </p>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div
          className={cn(
            'border px-6 py-10 text-center space-y-2',
            isDarkMode
              ? 'bg-[#1b1713]/60 border-[#2c241c] text-[#b5a48e]'
              : 'bg-[#decaa9]/70 border-[#e2dacb] text-[#6e5f4d]',
          )}
        >
          <p
            className={cn(
              'font-serif text-base font-semibold',
              isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
            )}
          >
            {scopeFilter === 'current' && !searchQuery.trim()
              ? `No completed sessions logged for ${activeNovelTitle || 'this book'} yet`
              : 'No matching sessions'}
          </p>
          {scopeFilter === 'current' && !searchQuery.trim() && (
            <p className="text-xs max-w-md mx-auto leading-relaxed">
              Your active reading session is currently in progress and will be
              archived here once you exit the reader.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedBookFilter('all');
              setScopeFilter('all');
            }}
            className="text-xs underline underline-offset-4 hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
          >
            {scopeFilter === 'current' && !searchQuery.trim()
              ? 'View all books'
              : 'Reset filters'}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDay.map((group) => (
            <section key={group.dateKey} className="space-y-2">
              {/* Day Header */}
              <div
                className={cn(
                  'flex flex-wrap items-baseline justify-between gap-3 pb-1.5 border-b',
                  isDarkMode ? 'border-[#2c241c]' : 'border-[#e2dacb]',
                )}
              >
                <h3
                  className={cn(
                    'text-xs uppercase tracking-[0.15em] font-semibold',
                    isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
                  )}
                >
                  {group.heading}
                </h3>
                <div
                  className={cn(
                    'text-xs font-sans font-medium tabular-nums flex flex-wrap items-center gap-2',
                    isDarkMode ? 'text-[#b5a48e]' : 'text-[#57493a]',
                  )}
                >
                  <span>
                    {formatPageCount(wordsToPages(group.totalWords))}{' '}
                    {wordsToPages(group.totalWords) === 1 ? 'page' : 'pages'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatSessionDuration(group.totalSeconds)}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleRequestBatchByDay(
                        group.dateKey,
                        group.heading,
                        group.fullIds,
                      )
                    }
                    className={cn(
                      'text-[11px] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap',
                      isDarkMode
                        ? 'text-[#9e8f7c] hover:text-red-400'
                        : 'text-[#6e5f4d] hover:text-red-600',
                    )}
                    title={`Delete all ${group.fullCount} sessions from ${group.heading}`}
                  >
                    Clear day ({group.fullCount})
                  </button>
                </div>
              </div>

              {/* Day Entries */}
              <div
                className={cn(
                  'divide-y border',
                  isDarkMode
                    ? 'bg-[#1b1713] border-[#2c241c] divide-[#2c241c]'
                    : 'bg-[#decaa9] border-[#e2dacb] divide-[#e2dacb]',
                )}
              >
                {group.sessions.map((session) => {
                  const wpm = computeSessionWpm(session);
                  const isConfirming = confirmDeleteId === session.id;
                  const isSelected = selectedIds.has(session.id);

                  return (
                    <div
                      key={session.id}
                      className={cn(
                        'p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                        isBatchOpen &&
                          isSelected &&
                          (isDarkMode ? 'bg-[#241d17]' : 'bg-[#f6f1e7]'),
                      )}
                    >
                      {/* Left: Optional Batch Checkbox + Book & Context Metadata */}
                      <div className="min-w-0 flex-1 flex items-start gap-3">
                        {isBatchOpen && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectSession(session.id)}
                            aria-label={`Select session for ${session.novelTitle}`}
                            className="mt-1 h-4 w-4 accent-amber-600 cursor-pointer shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {onSelectNovel ? (
                              <button
                                type="button"
                                onClick={() => onSelectNovel(session.novelId)}
                                className={cn(
                                  'font-serif text-base font-bold text-left truncate inline-flex items-center gap-1 hover:underline underline-offset-4 transition-colors',
                                  isDarkMode
                                    ? 'text-[#ece6dd] hover:text-white'
                                    : 'text-[#1b1109] hover:text-black',
                                )}
                              >
                                <span className="truncate">
                                  {session.novelTitle}
                                </span>
                                <ArrowUpRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                              </button>
                            ) : (
                              <span className="font-serif text-base font-bold truncate">
                                {session.novelTitle}
                              </span>
                            )}
                          </div>

                        {/* Unboxed Editorial Metadata */}
                        <div
                          className={cn(
                            'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-sans tabular-nums',
                            isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
                          )}
                        >
                          <span>
                            {formatTimeRange(
                              session.startedAt,
                              session.endedAt,
                            )}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {session.version === 'unabridged'
                              ? 'Unabridged'
                              : 'Abridged'}
                          </span>
                          {session.novelAuthor && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{session.novelAuthor}</span>
                            </>
                          )}
                          {session.chapterTitle && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[220px]">
                                {session.chapterTitle}
                              </span>
                            </>
                          )}
                        </div>
                        </div>
                      </div>

                      {/* Right: Metrics & Delete Control */}
                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                        <div className="flex items-center gap-4 text-right font-sans tabular-nums">
                          <div>
                            <div
                              className={cn(
                                'text-base font-sans font-semibold tracking-tight leading-snug',
                                isDarkMode ? 'text-[#f3ede4]' : 'text-[#1b1109]',
                              )}
                            >
                              {formatPageCount(wordsToPages(session.wordsRead))}{' '}
                              <span
                                className={cn(
                                  'text-xs font-sans font-normal tracking-normal',
                                  isDarkMode
                                    ? 'text-[#a89985]'
                                    : 'text-[#5e5040]',
                                )}
                              >
                                {wordsToPages(session.wordsRead) === 1
                                  ? 'page'
                                  : 'pages'}
                              </span>
                            </div>
                            <div
                              className={cn(
                                'text-xs font-sans tabular-nums',
                                isDarkMode
                                  ? 'text-[#a89985]'
                                  : 'text-[#5e5040]',
                              )}
                            >
                              {session.passagesRead.toLocaleString()}{' '}
                              {session.passagesRead === 1
                                ? 'passage'
                                : 'passages'}
                            </div>
                          </div>

                          <div
                            className={cn(
                              'h-8 w-px',
                              isDarkMode ? 'bg-[#2c241c]' : 'bg-[#e6dfd3]',
                            )}
                          />

                          <div className="min-w-[74px]">
                            <div
                              className={cn(
                                'text-base font-sans font-semibold tracking-tight leading-snug',
                                isDarkMode ? 'text-[#f3ede4]' : 'text-[#1b1109]',
                              )}
                            >
                              {formatSessionDuration(session.durationSeconds)}
                            </div>
                            <div
                              className={cn(
                                'text-xs font-sans tabular-nums',
                                isDarkMode
                                  ? 'text-[#a89985]'
                                  : 'text-[#5e5040]',
                              )}
                            >
                              {wpm ? `~${wpm} wpm` : 'Active'}
                            </div>
                          </div>
                        </div>

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(session.id)}
                              className="px-2 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className={cn(
                                'px-1.5 py-1 text-[11px] hover:underline whitespace-nowrap shrink-0',
                                isDarkMode
                                  ? 'text-[#9e8f7c]'
                                  : 'text-[#6e5f4d]',
                              )}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(session.id)}
                            aria-label="Remove session from log"
                            title="Remove session from log"
                            className={cn(
                              'p-1.5 transition-colors shrink-0',
                              isDarkMode
                                ? 'text-[#786b59] hover:text-red-400'
                                : 'text-[#9c8f7e] hover:text-red-600',
                            )}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {/* Progressive Loading Sentinel & Controls */}
          {hasMoreSessions ? (
            <div
              ref={loadMoreSentinelRef}
              className={cn(
                'border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums',
                isDarkMode
                  ? 'bg-[#1b1713] border-[#2c241c] text-[#b5a48e]'
                  : 'bg-[#decaa9] border-[#e2dacb] text-[#5e5040]',
              )}
            >
              <span>
                Showing {visibleSessions.length.toLocaleString()} of{' '}
                {filteredSessions.length.toLocaleString()} sessions
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleLimit((prev) =>
                      Math.min(
                        filteredSessions.length,
                        prev + SESSION_PAGE_SIZE,
                      ),
                    )
                  }
                  className={cn(
                    'h-8 px-3 border text-xs font-semibold cursor-pointer whitespace-nowrap',
                    isDarkMode
                      ? 'bg-[#2a231c] border-[#3d3328] text-white hover:bg-[#352c23]'
                      : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109] hover:bg-[#f0ebe2]',
                  )}
                >
                  Load Next{' '}
                  {Math.min(SESSION_PAGE_SIZE, remainingSessionsCount)}
                </button>
                {remainingSessionsCount > SESSION_PAGE_SIZE && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(filteredSessions.length)}
                    className="text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap"
                  >
                    Load All ({filteredSessions.length.toLocaleString()})
                  </button>
                )}
              </div>
            </div>
          ) : (
            filteredSessions.length > SESSION_PAGE_SIZE && (
              <div
                className={cn(
                  'text-center text-xs py-1 tabular-nums',
                  isDarkMode ? 'text-[#8e806f]' : 'text-[#6e5f4d]',
                )}
              >
                All {filteredSessions.length.toLocaleString()} matching sessions
                loaded
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};

export const ReadingSessionLogModal: React.FC<ReadingSessionLogModalProps> = ({
  isOpen,
  onClose,
  uid,
  isDarkMode = true,
  novels,
  activeNovelId = null,
  activeNovelTitle,
  onSelectNovel,
  onSelectSession,
  initialScope = 'all',
  initialView = 'timeline',
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const prefersReducedMotion = useReducedMotion();
  const [activeView, setActiveView] = useState<'timeline' | 'log'>(initialView);

  useEffect(() => {
    if (isOpen) {
      setActiveView(initialView);
    }
  }, [isOpen, initialView]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.18 }}
          className={cn(
            'fixed inset-0 z-[230] flex items-center justify-center modal-safe-backdrop bg-black/65 backdrop-blur-sm',
            isMaximized && 'modal-maximized-backdrop',
          )}
          onClick={onClose}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reading-session-log-title"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 8 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.97, y: 6 }
            }
            transition={{
              duration: prefersReducedMotion ? 0.12 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-3xl max-h-[min(86vh,var(--modal-safe-max-h))] border shadow-2xl flex flex-col overflow-hidden',
              isDarkMode
                ? 'bg-[#161310] border-[#332a22] text-[#ece6dd]'
                : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]',
              isMaximized && 'modal-maximized-panel',
            )}
          >
            {/* Header */}
            <div
              className={cn(
                'px-6 py-5 border-b flex items-start justify-between gap-4 shrink-0',
                isDarkMode ? 'border-[#2a231c]' : 'border-[#ae926a]',
              )}
            >
              <div className="space-y-1 min-w-0">
                <p
                  className={cn(
                    'text-[11px] uppercase tracking-[0.18em] font-sans font-semibold',
                    isDarkMode ? 'text-[#b5a48e]' : 'text-[#786b59]',
                  )}
                >
                  Archival Reading Ledger
                </p>
                <h2
                  id="reading-session-log-title"
                  className="text-2xl font-serif font-bold tracking-tight leading-tight"
                >
                  {activeView === 'timeline'
                    ? 'Reading Timeline'
                    : 'Reading Session Log'}
                </h2>
                <p
                  className={cn(
                    'hidden sm:block text-xs font-sans',
                    isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                  )}
                >
                  {activeView === 'timeline'
                    ? 'Visual history of your reading activity by date, clock span, and session duration'
                    : 'Chronological history of words read and active time spent per sitting'}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0 -mr-1 -mt-1">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    'h-9 w-9 rounded-none transition-colors',
                    isDarkMode
                      ? 'text-[#c9beae] hover:bg-[#241e19] hover:text-white'
                      : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]',
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  className="sm:h-9 sm:w-9"
                  ariaLabel="Close reading session log"
                />
              </div>
            </div>

            {/* Segmented View Bar */}
            <div
              className={cn(
                'px-3.5 sm:px-6 py-2 sm:py-2.5 border-b flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar',
                isDarkMode
                  ? 'bg-[#13100d] border-[#2a231c]'
                  : 'bg-[#cbb38e] border-[#ae926a]',
              )}
            >
              <button
                type="button"
                onClick={() => setActiveView('timeline')}
                className={cn(
                  'px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border',
                  activeView === 'timeline'
                    ? isDarkMode
                      ? 'bg-[#2a231c] border-[#3d3328] text-white'
                      : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109]'
                    : isDarkMode
                      ? 'border-transparent text-[#9e8f7c] hover:text-white'
                      : 'border-transparent text-[#6e5f4d] hover:text-[#241910]',
                )}
              >
                <Clock className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                <span>Reading Timeline</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('log')}
                className={cn(
                  'px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border',
                  activeView === 'log'
                    ? isDarkMode
                      ? 'bg-[#2a231c] border-[#3d3328] text-white'
                      : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109]'
                    : isDarkMode
                      ? 'border-transparent text-[#9e8f7c] hover:text-white'
                      : 'border-transparent text-[#6e5f4d] hover:text-[#241910]',
                )}
              >
                <History className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                <span>Session Log</span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 min-h-0">
              {activeView === 'timeline' ? (
                <ReadingTimeline
                  uid={uid}
                  isDarkMode={isDarkMode}
                  novels={novels}
                  activeNovelId={activeNovelId}
                  activeNovelTitle={activeNovelTitle}
                  initialScope={initialScope}
                  timelinesOnly
                  onSelectNovel={
                    onSelectNovel
                      ? (novelId) => {
                          onClose();
                          onSelectNovel(novelId);
                        }
                      : undefined
                  }
                  onSelectSession={
                    onSelectSession
                      ? (session) => {
                          onClose();
                          onSelectSession(session);
                        }
                      : undefined
                  }
                />
              ) : (
                <ReadingSessionLogView
                  uid={uid}
                  isDarkMode={isDarkMode}
                  novels={novels}
                  activeNovelId={activeNovelId}
                  activeNovelTitle={activeNovelTitle}
                  initialScope={initialScope}
                  onSelectNovel={
                    onSelectNovel
                      ? (novelId) => {
                          onClose();
                          onSelectNovel(novelId);
                        }
                      : undefined
                  }
                />
              )}
            </div>

            {/* Footer */}
            <div
              className={cn(
                'px-6 py-3.5 border-t flex items-center justify-end shrink-0',
                isDarkMode
                  ? 'border-[#2a231c] bg-[#13100d]'
                  : 'border-[#ae926a] bg-[#cbb38e]',
              )}
            >
              <Button
                type="button"
                onClick={onClose}
                className={cn(
                  'h-9 px-6 rounded-none text-xs uppercase tracking-widest font-sans font-semibold whitespace-nowrap shrink-0',
                  isDarkMode
                    ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                    : 'bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]',
                )}
              >
                Close
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
