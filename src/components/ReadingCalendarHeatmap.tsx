import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  LayoutGrid,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getReadingSessions,
  ReadingSessionRecord,
  subscribeToReadingSessions,
} from '../services/readingSessionsService';
import {
  getReadingHistoryEntries,
  subscribeToReadingHistory,
} from '../services/readingHistoryService';
import {
  WORDS_PER_PAGE,
  wordsToPages,
  formatPageCount,
  getLocalDateKey,
  ReadingGoalType,
  shiftLocalDateKey,
} from '../services/readingStatsService';
import { formatSessionDuration } from './ReadingSessionSummaryModal';
import { SearchableBookDropdown } from './SearchableBookDropdown';

export type CalendarDisplayMetric = 'dialogs' | 'pages' | 'time';

interface ReadingCalendarHeatmapProps {
  uid?: string | null;
  isDarkMode?: boolean;
  goalType: ReadingGoalType;
  dailyDialogTarget?: number;
  dailyPageTarget?: number;
  dailyWordTarget: number;
  dailyMinuteTarget: number;
  displayMetric?: CalendarDisplayMetric;
  onDisplayMetricChange?: (metric: CalendarDisplayMetric) => void;
  onSelectNovel?: (novelId: string) => void;
  compact?: boolean;
}

interface DayBookAggregate {
  novelId: string;
  novelTitle: string;
  words: number;
  seconds: number;
  pages: number;
  sessionsCount: number;
}

interface DaySessionSummary {
  dateKey: string;
  words: number;
  seconds: number;
  pages: number;
  sessions: ReadingSessionRecord[];
  books: string[];
  perBook: DayBookAggregate[];
}

interface NovelPieSlice {
  novelId: string;
  novelTitle: string;
  words: number;
  seconds: number;
  pages: number;
  sessionsCount: number;
  value: number;
  percent: number;
  color: string;
}

interface HoverCardState {
  dateKey: string;
  rect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
  source: 'hover' | 'touch';
}

type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_WEEKDAY_LABELS = ['', 'Mon', '', 'Wed', '', 'Fri', ''];

const PIE_COLORS = [
  '#d97706', // amber
  '#10b981', // emerald
  '#3b82f6', // cobalt
  '#ec4899', // rose
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#84cc16', // lime
];

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function formatFullDateHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftLocalDateKey(todayKey, -1)) return 'Yesterday';
  return parseDateKeyLocal(dateKey).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCompactDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h${rem}m` : `${hrs}h`;
}

function buildNovelPieSlices(
  summary: DaySessionSummary | undefined,
  displayMetric: CalendarDisplayMetric,
  novelColorMap: Map<string, string>,
): NovelPieSlice[] {
  if (!summary || summary.perBook.length === 0) return [];

  const useTime = displayMetric === 'time';
  const usePages = displayMetric === 'pages';
  const rawEntries = summary.perBook.filter((item) =>
    useTime ? item.seconds > 0 : usePages ? item.words > 0 : item.pages > 0,
  );
  const candidates = rawEntries.length > 0 ? rawEntries : summary.perBook;

  const totalPrimary = candidates.reduce(
    (acc, item) => acc + (useTime ? item.seconds : usePages ? item.words : item.pages),
    0,
  );

  const enriched = candidates
    .map((item, idx) => {
      const primary = useTime ? item.seconds : usePages ? item.words : item.pages;
      const fallback = useTime ? item.pages : item.seconds;
      const value =
        totalPrimary > 0 ? primary : fallback > 0 ? fallback : Math.max(1, item.sessionsCount);
      return {
        ...item,
        value: Math.max(0, value),
        color: novelColorMap.get(item.novelId) || PIE_COLORS[idx % PIE_COLORS.length],
      };
    })
    .sort((a, b) => b.value - a.value);

  // Cap legend/slices cleanly at 6 items so hover tooltip stays compact
  let grouped = enriched;
  if (enriched.length > 6) {
    const top = enriched.slice(0, 5);
    const rest = enriched.slice(5);
    grouped = [
      ...top,
      {
        novelId: '__other__',
        novelTitle: `Other (${rest.length} books)`,
        words: rest.reduce((s, r) => s + r.words, 0),
        seconds: rest.reduce((s, r) => s + r.seconds, 0),
        pages: rest.reduce((s, r) => s + r.pages, 0),
        sessionsCount: rest.reduce((s, r) => s + r.sessionsCount, 0),
        value: rest.reduce((s, r) => s + r.value, 0),
        color: '#78716c',
      },
    ];
  }

  const totalValue = grouped.reduce((acc, s) => acc + s.value, 0);
  if (totalValue <= 0) {
    const equalPercent = Math.round(100 / grouped.length);
    return grouped.map((item) => ({
      ...item,
      value: 1,
      percent: equalPercent,
    }));
  }

  return grouped.map((item) => ({
    ...item,
    percent: Math.round((item.value / totalValue) * 100),
  }));
}

function describePieWedge(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const largeArcFlag = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(3)} ${y1.toFixed(3)} A ${r} ${r} 0 ${largeArcFlag} 1 ${x2.toFixed(3)} ${y2.toFixed(3)} Z`;
}

export const ReadingCalendarHeatmap: React.FC<ReadingCalendarHeatmapProps> = ({
  uid,
  isDarkMode = true,
  goalType,
  dailyDialogTarget,
  dailyPageTarget,
  dailyWordTarget,
  dailyMinuteTarget,
  displayMetric: controlledMetric,
  onDisplayMetricChange,
  compact = false,
}) => {
  const [sessionsVersion, setSessionsVersion] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [internalMetric, setInternalMetric] = useState<CalendarDisplayMetric>(() =>
    goalType === 'minutes' ? 'time' : goalType === 'dialogs' ? 'dialogs' : 'pages',
  );
  const [viewMode, setViewMode] = useState<'month' | 'overview'>('month');
  const [bookFilter, setBookFilter] = useState<string>('all');
  const [hoverCard, setHoverCard] = useState<HoverCardState | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const activeMetric: CalendarDisplayMetric = controlledMetric ?? internalMetric;
  const setActiveMetric = useCallback(
    (next: CalendarDisplayMetric) => {
      if (onDisplayMetricChange) {
        onDisplayMetricChange(next);
      } else {
        setInternalMetric(next);
      }
    },
    [onDisplayMetricChange],
  );

  const todayKey = getLocalDateKey();
  const todayDate = useMemo(() => parseDateKeyLocal(todayKey), [todayKey]);

  const [cursorMonth, setCursorMonth] = useState<{ year: number; month: number }>(() => ({
    year: todayDate.getFullYear(),
    month: todayDate.getMonth(),
  }));

  useEffect(() => {
    setSessionsVersion((v) => v + 1);
    setHistoryVersion((v) => v + 1);
    const unsubSessions = subscribeToReadingSessions(() => {
      setSessionsVersion((v) => v + 1);
    });
    const unsubHistory = subscribeToReadingHistory(() => {
      setHistoryVersion((v) => v + 1);
    });
    return () => {
      unsubSessions();
      unsubHistory();
    };
  }, [uid]);

  useEffect(() => {
    setHoverCard(null);
  }, [viewMode, cursorMonth, bookFilter, activeMetric]);

  useEffect(() => {
    if (!hoverCard) return;
    const clear = () => setHoverCard(null);
    window.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    return () => {
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('resize', clear);
    };
  }, [hoverCard]);

  const allSessions = useMemo(
    () => getReadingSessions(uid),
    [uid, sessionsVersion],
  );

  const allHistoryEntries = useMemo(
    () => getReadingHistoryEntries(uid),
    [uid, historyVersion],
  );

  const distinctBooks = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allSessions) {
      if (!map.has(s.novelId)) {
        map.set(s.novelId, s.novelTitle);
      }
    }
    for (const h of allHistoryEntries) {
      if (!map.has(h.novelId)) {
        map.set(h.novelId, h.novelTitle);
      }
    }
    return Array.from(map.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [allSessions, allHistoryEntries]);

  const novelColorMap = useMemo(() => {
    const map = new Map<string, string>();
    distinctBooks.forEach((book, idx) => {
      map.set(book.id, PIE_COLORS[idx % PIE_COLORS.length]);
    });
    return map;
  }, [distinctBooks]);

  useEffect(() => {
    if (bookFilter !== 'all' && !distinctBooks.some((b) => b.id === bookFilter)) {
      setBookFilter('all');
    }
  }, [bookFilter, distinctBooks]);

  const filteredSessions = useMemo(() => {
    if (bookFilter === 'all') return allSessions;
    return allSessions.filter((s) => s.novelId === bookFilter);
  }, [allSessions, bookFilter]);

  const filteredHistoryEntries = useMemo(() => {
    if (bookFilter === 'all') return allHistoryEntries;
    return allHistoryEntries.filter((h) => h.novelId === bookFilter);
  }, [allHistoryEntries, bookFilter]);

  const dayMap = useMemo(() => {
    const perDayBooks = new Map<
      string,
      Map<
        string,
        {
          novelId: string;
          novelTitle: string;
          sessionWords: number;
          historyWords: number;
          seconds: number;
          sessionPages: number;
          historyPages: number;
          sessionsCount: number;
        }
      >
    >();
    const sessionsByDay = new Map<string, ReadingSessionRecord[]>();

    for (const session of filteredSessions) {
      const key = getLocalDateKey(new Date(session.endedAt));
      let daySessions = sessionsByDay.get(key);
      if (!daySessions) {
        daySessions = [];
        sessionsByDay.set(key, daySessions);
      }
      daySessions.push(session);

      let bookMap = perDayBooks.get(key);
      if (!bookMap) {
        bookMap = new Map();
        perDayBooks.set(key, bookMap);
      }
      const prev = bookMap.get(session.novelId);
      if (prev) {
        prev.sessionWords += session.wordsRead;
        prev.seconds += session.durationSeconds;
        prev.sessionPages += session.passagesRead;
        prev.sessionsCount += 1;
      } else {
        bookMap.set(session.novelId, {
          novelId: session.novelId,
          novelTitle: session.novelTitle,
          sessionWords: session.wordsRead,
          historyWords: 0,
          seconds: session.durationSeconds,
          sessionPages: session.passagesRead,
          historyPages: 0,
          sessionsCount: 1,
        });
      }
    }

    for (const entry of filteredHistoryEntries) {
      const key = entry.dateKey;
      let bookMap = perDayBooks.get(key);
      if (!bookMap) {
        bookMap = new Map();
        perDayBooks.set(key, bookMap);
      }
      const prev = bookMap.get(entry.novelId);
      if (prev) {
        prev.historyPages += 1;
        prev.historyWords += entry.wordCount;
      } else {
        bookMap.set(entry.novelId, {
          novelId: entry.novelId,
          novelTitle: entry.novelTitle,
          sessionWords: 0,
          historyWords: entry.wordCount,
          seconds: 0,
          sessionPages: 0,
          historyPages: 1,
          sessionsCount: 0,
        });
      }
    }

    const map = new Map<string, DaySessionSummary>();
    for (const [dateKey, bookMap] of perDayBooks.entries()) {
      const sessions = (sessionsByDay.get(dateKey) || []).sort(
        (a, b) => b.endedAt - a.endedAt,
      );
      const perBook: DayBookAggregate[] = [];
      let words = 0;
      let seconds = 0;
      let pages = 0;
      const books: string[] = [];

      for (const agg of bookMap.values()) {
        const bookWords = Math.max(agg.sessionWords, agg.historyWords);
        const bookPages = Math.max(agg.sessionPages, agg.historyPages);
        words += bookWords;
        seconds += agg.seconds;
        pages += bookPages;
        if (!books.includes(agg.novelTitle)) {
          books.push(agg.novelTitle);
        }
        perBook.push({
          novelId: agg.novelId,
          novelTitle: agg.novelTitle,
          words: bookWords,
          seconds: agg.seconds,
          pages: bookPages,
          sessionsCount: agg.sessionsCount,
        });
      }

      map.set(dateKey, {
        dateKey,
        words,
        seconds,
        pages,
        sessions,
        books,
        perBook,
      });
    }

    return map;
  }, [filteredSessions, filteredHistoryEntries]);

  const maxDailyPages = useMemo(() => {
    let maxVal = 0;
    for (const entry of dayMap.values()) {
      if (entry.pages > maxVal) maxVal = entry.pages;
    }
    return Math.max(12, maxVal);
  }, [dayMap]);

  const maxDailyWords = useMemo(() => {
    let maxVal = 0;
    for (const entry of dayMap.values()) {
      if (entry.words > maxVal) maxVal = entry.words;
    }
    return Math.max(WORDS_PER_PAGE * 10, maxVal);
  }, [dayMap]);

  const getHeatmapLevel = useCallback(
    (summary: DaySessionSummary | undefined): HeatmapLevel => {
      if (!summary) return 0;

      if (activeMetric === 'dialogs') {
        if (summary.pages <= 0) return 0;
        if (goalType === 'dialogs' && dailyDialogTarget && dailyDialogTarget > 0) {
          const ratio = summary.pages / dailyDialogTarget;
          if (ratio >= 1) return 4;
          if (ratio >= 0.65) return 3;
          if (ratio >= 0.3) return 2;
          return 1;
        }
        const ratio = summary.pages / maxDailyPages;
        if (ratio >= 0.8) return 4;
        if (ratio >= 0.5) return 3;
        if (ratio >= 0.2) return 2;
        return 1;
      }

      if (activeMetric === 'pages') {
        if (summary.words <= 0) return 0;
        const pageWordTarget =
          dailyPageTarget && dailyPageTarget > 0
            ? dailyPageTarget * WORDS_PER_PAGE
            : dailyWordTarget;
        if (goalType === 'pages' && pageWordTarget > 0) {
          const ratio = summary.words / pageWordTarget;
          if (ratio >= 1) return 4;
          if (ratio >= 0.65) return 3;
          if (ratio >= 0.3) return 2;
          return 1;
        }
        const ratio = summary.words / maxDailyWords;
        if (ratio >= 0.8) return 4;
        if (ratio >= 0.5) return 3;
        if (ratio >= 0.2) return 2;
        return 1;
      }

      if (summary.seconds <= 0) return 0;
      const targetSeconds = Math.max(60, dailyMinuteTarget * 60);
      const ratio = summary.seconds / targetSeconds;

      if (ratio >= 1) return 4;
      if (ratio >= 0.65) return 3;
      if (ratio >= 0.3) return 2;
      return 1;
    },
    [
      activeMetric,
      maxDailyPages,
      maxDailyWords,
      dailyMinuteTarget,
      goalType,
      dailyDialogTarget,
      dailyPageTarget,
      dailyWordTarget,
    ],
  );

  const getLevelCellClass = (level: HeatmapLevel, isMonthTile: boolean): string => {
    if (level === 0) {
      return isDarkMode
        ? 'bg-[#1a1612] border-[#2b241d] text-[#8d8275]'
        : 'bg-[#f4f0e8]/75 border-[#e7dfd3] text-[#7a7064]';
    }
    if (level === 1) {
      return isDarkMode
        ? 'bg-amber-950/60 border-amber-900/70 text-amber-200'
        : 'bg-amber-100/90 border-amber-200 text-amber-950';
    }
    if (level === 2) {
      return isDarkMode
        ? 'bg-amber-800/55 border-amber-700/70 text-amber-100'
        : 'bg-amber-200/90 border-amber-300 text-amber-950';
    }
    if (level === 3) {
      return isDarkMode
        ? 'bg-amber-600/75 border-amber-500/80 text-white'
        : 'bg-amber-400/90 border-amber-500/80 text-[#23190d]';
    }
    // Level 4: daily goal met
    return isDarkMode
      ? 'bg-emerald-600 border-emerald-500 text-white'
      : isMonthTile
        ? 'bg-emerald-600 border-emerald-700/80 text-white'
        : 'bg-emerald-600 border-emerald-700 text-white';
  };

  // Month grid cells (Sunday -> Saturday, padded before/after)
  const monthGrid = useMemo(() => {
    const firstOfMonth = new Date(cursorMonth.year, cursorMonth.month, 1, 12, 0, 0, 0);
    const daysInMonth = new Date(cursorMonth.year, cursorMonth.month + 1, 0, 12, 0, 0, 0).getDate();
    const startWeekday = firstOfMonth.getDay();

    const cells: Array<{
      dateKey: string;
      dayNum: number;
      inMonth: boolean;
      summary?: DaySessionSummary;
      level: HeatmapLevel;
    }> = [];

    for (let i = 0; i < startWeekday; i++) {
      cells.push({
        dateKey: `pad-start-${i}`,
        dayNum: 0,
        inMonth: false,
        level: 0,
      });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(cursorMonth.year, cursorMonth.month, day, 12, 0, 0, 0);
      const dateKey = getLocalDateKey(date);
      const summary = dayMap.get(dateKey);
      cells.push({
        dateKey,
        dayNum: day,
        inMonth: true,
        summary,
        level: getHeatmapLevel(summary),
      });
    }

    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i++) {
      cells.push({
        dateKey: `pad-end-${i}`,
        dayNum: 0,
        inMonth: false,
        level: 0,
      });
    }

    const monthPrefix = `${cursorMonth.year}-${String(cursorMonth.month + 1).padStart(2, '0')}-`;
    let activeDays = 0;
    let totalSessions = 0;
    let totalWords = 0;
    let totalSeconds = 0;
    let goalsMet = 0;

    for (const [key, entry] of dayMap.entries()) {
      if (key.startsWith(monthPrefix)) {
        activeDays += 1;
        totalSessions += entry.sessions.length;
        totalWords += entry.words;
        totalSeconds += entry.seconds;
        if (getHeatmapLevel(entry) === 4) goalsMet += 1;
      }
    }

    const monthLabel = firstOfMonth.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    });

    return {
      cells,
      monthLabel,
      activeDays,
      totalSessions,
      totalWords,
      totalSeconds,
      goalsMet,
    };
  }, [cursorMonth, dayMap, getHeatmapLevel]);

  // Rolling 26-week (6-month) activity matrix aligned Sunday -> Saturday
  const multiMonthGrid = useMemo(() => {
    const today = parseDateKeyLocal(todayKey);
    const todayWeekday = today.getDay();
    const totalWeeks = 26;
    const totalDays = (totalWeeks - 1) * 7 + (todayWeekday + 1);
    const startKey = shiftLocalDateKey(todayKey, -(totalDays - 1));

    const columns: Array<{
      weekIndex: number;
      monthLabel?: string;
      days: Array<{
        dateKey: string;
        summary?: DaySessionSummary;
        level: HeatmapLevel;
      }>;
    }> = [];

    let lastLabeledMonth = -1;
    let activeDays = 0;
    let totalSessions = 0;
    let totalWords = 0;
    let totalSeconds = 0;
    let goalsMet = 0;

    for (let week = 0; week < totalWeeks; week++) {
      const days: Array<{
        dateKey: string;
        summary?: DaySessionSummary;
        level: HeatmapLevel;
      }> = [];
      let columnMonthLabel: string | undefined;

      for (let weekday = 0; weekday < 7; weekday++) {
        const offset = week * 7 + weekday;
        if (offset >= totalDays) continue;
        const dateKey = shiftLocalDateKey(startKey, offset);
        const date = parseDateKeyLocal(dateKey);
        const summary = dayMap.get(dateKey);
        const level = getHeatmapLevel(summary);

        if (summary) {
          activeDays += 1;
          totalSessions += summary.sessions.length;
          totalWords += summary.words;
          totalSeconds += summary.seconds;
          if (level === 4) goalsMet += 1;
        }

        if (weekday === 0 && date.getMonth() !== lastLabeledMonth) {
          lastLabeledMonth = date.getMonth();
          columnMonthLabel = date.toLocaleDateString(undefined, { month: 'short' });
        }

        days.push({ dateKey, summary, level });
      }

      columns.push({
        weekIndex: week,
        monthLabel: columnMonthLabel,
        days,
      });
    }

    return {
      columns,
      activeDays,
      totalSessions,
      totalWords,
      totalSeconds,
      goalsMet,
    };
  }, [todayKey, dayMap, getHeatmapLevel]);

  const inspectedDateKey = hoverCard?.dateKey || null;
  const inspectedSummary = inspectedDateKey ? dayMap.get(inspectedDateKey) : undefined;

  const isCurrentMonthDisplayed =
    cursorMonth.year === todayDate.getFullYear() &&
    cursorMonth.month === todayDate.getMonth();

  const shiftMonth = (delta: number) => {
    setCursorMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1, 12, 0, 0, 0);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const jumpToToday = () => {
    setCursorMonth({ year: todayDate.getFullYear(), month: todayDate.getMonth() });
  };

  const showHoverForElement = useCallback(
    (dateKey: string, el: HTMLElement, source: 'hover' | 'touch') => {
      const r = el.getBoundingClientRect();
      setHoverCard({
        dateKey,
        rect: {
          top: r.top,
          left: r.left,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
        source,
      });
    },
    [],
  );

  const hoverSlices = useMemo(
    () => buildNovelPieSlices(inspectedSummary, activeMetric, novelColorMap),
    [inspectedSummary, activeMetric, novelColorMap],
  );

  const renderHoverPieCard = () => {
    if (!hoverCard || typeof document === 'undefined') return null;

    const summary = dayMap.get(hoverCard.dateKey);
    const hasMetricActivity = Boolean(
      summary &&
        (activeMetric === 'time'
          ? summary.seconds > 0
          : activeMetric === 'pages'
            ? summary.words > 0
            : summary.pages > 0) &&
        hoverSlices.length > 0,
    );
    const hasActivity = hasMetricActivity;
    const cardWidth = hasActivity ? Math.min(340, window.innerWidth - 24) : 220;
    const estimatedHeight = hasActivity
      ? Math.min(280, 96 + hoverSlices.length * 30)
      : 66;
    const gap = 10;

    const anchorCenterX = hoverCard.rect.left + hoverCard.rect.width / 2;
    let left = anchorCenterX - cardWidth / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - cardWidth - 12));

    let top = hoverCard.rect.top - estimatedHeight - gap;
    if (top < 12) {
      top = Math.min(
        hoverCard.rect.bottom + gap,
        window.innerHeight - estimatedHeight - 12,
      );
    }

    const sliceStroke = isDarkMode ? '#1b1713' : '#ffffff';

    let currentAngle = -Math.PI / 2;
    const totalSliceValue = hoverSlices.reduce((acc, s) => acc + s.value, 0) || 1;

    return createPortal(
      <div
        role="tooltip"
        style={{
          position: 'fixed',
          top: `${Math.round(top)}px`,
          left: `${Math.round(left)}px`,
          width: `${cardWidth}px`,
          zIndex: 145,
        }}
        className={cn(
          'rounded-xl border shadow-2xl p-3.5 font-sans transition-opacity duration-100',
          hoverCard.source === 'hover' ? 'pointer-events-none' : 'pointer-events-auto',
          isDarkMode
            ? 'bg-[#1b1713]/95 border-[#3a3128] text-[#ece6dd] backdrop-blur-md'
            : 'bg-[#decaa9]/95 border-[#dcd0bf] text-[#1b1109] backdrop-blur-md',
        )}
      >
        <div
          className={cn(
            'flex items-center justify-between gap-2',
            hasActivity && 'pb-2.5 mb-2.5 border-b',
            isDarkMode ? 'border-[#2e2822]' : 'border-[#eee8de]',
          )}
        >
          <span className="text-xs font-semibold truncate">
            {formatFullDateHeading(hoverCard.dateKey, todayKey)}
          </span>
          {hasActivity && summary ? (
            <span
              className={cn(
                'text-[11px] font-semibold tabular-nums shrink-0',
                isDarkMode ? 'text-amber-300' : 'text-amber-700',
              )}
            >
              {activeMetric === 'dialogs'
                ? `${summary.pages.toLocaleString()} ${summary.pages === 1 ? 'dialog' : 'dialogs'}${summary.seconds > 0 ? ` · ${formatSessionDuration(summary.seconds)}` : ''}`
                : activeMetric === 'pages'
                  ? `${formatPageCount(wordsToPages(summary.words))} ${wordsToPages(summary.words) === 1 ? 'page' : 'pages'}${summary.seconds > 0 ? ` · ${formatSessionDuration(summary.seconds)}` : ''}`
                  : `${formatSessionDuration(summary.seconds)}${summary.words > 0 ? ` · ${formatPageCount(wordsToPages(summary.words))} ${wordsToPages(summary.words) === 1 ? 'page' : 'pages'}` : ''}`}
            </span>
          ) : (
            <span
              className={cn(
                'text-[11px] shrink-0',
                isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
              )}
            >
              No reading
            </span>
          )}
        </div>

        {hasActivity && (
          <div className="flex items-center gap-3.5">
            {/* SVG Pie Chart */}
            <svg
              viewBox="0 0 100 100"
              className="w-24 h-24 shrink-0 drop-shadow-sm"
              aria-hidden="true"
            >
              {hoverSlices.length === 1 ? (
                <circle
                  cx="50"
                  cy="50"
                  r="46"
                  fill={hoverSlices[0].color}
                  stroke={sliceStroke}
                  strokeWidth="1.5"
                />
              ) : (
                hoverSlices.map((slice) => {
                  const fraction = slice.value / totalSliceValue;
                  const angle = fraction * Math.PI * 2;
                  const start = currentAngle;
                  const end = start + angle;
                  currentAngle = end;

                  if (fraction >= 0.9999) {
                    return (
                      <circle
                        key={slice.novelId}
                        cx="50"
                        cy="50"
                        r="46"
                        fill={slice.color}
                        stroke={sliceStroke}
                        strokeWidth="1.5"
                      />
                    );
                  }

                  return (
                    <path
                      key={slice.novelId}
                      d={describePieWedge(50, 50, 46, start, end)}
                      fill={slice.color}
                      stroke={sliceStroke}
                      strokeWidth="1.75"
                      strokeLinejoin="round"
                    />
                  );
                })
              )}
            </svg>

            {/* Novel Breakdown Legend */}
            <div className="flex-1 min-w-0 space-y-1.5">
              {hoverSlices.map((slice) => (
                <div key={slice.novelId} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-xs leading-tight">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="font-serif font-semibold truncate">
                        {slice.novelTitle}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums shrink-0 text-[11px]">
                      {slice.percent}%
                    </span>
                  </div>
                  <div
                    className={cn(
                      'pl-4 text-[10px] tabular-nums flex items-center gap-1.5',
                      isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                    )}
                  >
                    {activeMetric === 'dialogs' ? (
                      <>
                        <span>
                          {slice.pages.toLocaleString()}{' '}
                          {slice.pages === 1 ? 'dialog' : 'dialogs'}
                        </span>
                        {slice.seconds > 0 && (
                          <>
                            <span>·</span>
                            <span>{formatCompactDuration(slice.seconds)}</span>
                          </>
                        )}
                      </>
                    ) : activeMetric === 'pages' ? (
                      <>
                        <span>
                          {formatPageCount(wordsToPages(slice.words))}{' '}
                          {wordsToPages(slice.words) === 1 ? 'page' : 'pages'}
                        </span>
                        {slice.seconds > 0 && (
                          <>
                            <span>·</span>
                            <span>{formatCompactDuration(slice.seconds)}</span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span>{formatCompactDuration(slice.seconds)}</span>
                        {slice.words > 0 && (
                          <>
                            <span>·</span>
                            <span>
                              {formatPageCount(wordsToPages(slice.words))}{' '}
                              {wordsToPages(slice.words) === 1 ? 'page' : 'pages'}
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>,
      document.body,
    );
  };

  return (
    <div className={cn('font-sans', compact ? 'space-y-2.5' : 'space-y-4')}>
      {/* Main Heatmap Calendar Card */}
      <div
        className={cn(
          compact
            ? 'space-y-3'
            : 'rounded-xl border p-4 space-y-4',
          !compact &&
            (isDarkMode
              ? 'bg-[#1f1b16] border-[#2e2822]'
              : 'bg-[#decaa9] border-[#e5dfd5]'),
        )}
        onClick={(e) => {
          if (hoverCard?.source === 'touch' && !(e.target as HTMLElement).closest('[data-cal-day]')) {
            setHoverCard(null);
          }
        }}
      >
        {/* Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div
              className={cn(
                'inline-flex items-center p-0.5 rounded-lg border',
                isDarkMode
                  ? 'bg-[#120f0c] border-[#2e2822]'
                  : 'bg-[#f4f0e8] border-[#e2dad0]',
              )}
            >
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  viewMode === 'month'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                <span>Month</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('overview')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  viewMode === 'overview'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>6 Months</span>
              </button>
            </div>

            <div
              role="group"
              aria-label="Calendar metric"
              className={cn(
                'inline-flex items-center p-0.5 rounded-lg border',
                isDarkMode
                  ? 'bg-[#120f0c] border-[#2e2822]'
                  : 'bg-[#f4f0e8] border-[#e2dad0]',
              )}
            >
              <button
                type="button"
                aria-pressed={activeMetric === 'pages'}
                onClick={() => setActiveMetric('pages')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeMetric === 'pages'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Pages</span>
              </button>
              <button
                type="button"
                aria-pressed={activeMetric === 'dialogs'}
                onClick={() => setActiveMetric('dialogs')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeMetric === 'dialogs'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Dialogs</span>
              </button>
              <button
                type="button"
                aria-pressed={activeMetric === 'time'}
                onClick={() => setActiveMetric('time')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeMetric === 'time'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <Clock3 className="w-3.5 h-3.5 shrink-0" />
                <span>Time</span>
              </button>
            </div>

            {viewMode === 'month' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous month"
                  className={cn(
                    'h-7 w-7 rounded-md border flex items-center justify-center transition-colors cursor-pointer',
                    isDarkMode
                      ? 'bg-[#171310] border-[#2e2822] text-[#cfc3b3] hover:bg-[#2a231c]'
                      : 'bg-[#dcc7a5] border-[#e2dad0] text-[#332112] hover:bg-[#f0ebe2]',
                  )}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-semibold px-2 min-w-[132px] text-center tabular-nums">
                  {monthGrid.monthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next month"
                  disabled={isCurrentMonthDisplayed}
                  className={cn(
                    'h-7 w-7 rounded-md border flex items-center justify-center transition-colors',
                    isCurrentMonthDisplayed
                      ? 'opacity-35 cursor-not-allowed'
                      : 'cursor-pointer',
                    isDarkMode
                      ? 'bg-[#171310] border-[#2e2822] text-[#cfc3b3] hover:bg-[#2a231c]'
                      : 'bg-[#dcc7a5] border-[#e2dad0] text-[#332112] hover:bg-[#f0ebe2]',
                  )}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                {!isCurrentMonthDisplayed && (
                  <button
                    type="button"
                    onClick={jumpToToday}
                    className={cn(
                      'ml-1 px-2 h-7 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                      isDarkMode
                        ? 'bg-[#171310] border-[#2e2822] text-amber-300 hover:bg-[#2a231c]'
                        : 'bg-[#dcc7a5] border-[#e2dad0] text-amber-800 hover:bg-[#f0ebe2]',
                    )}
                  >
                    Today
                  </button>
                )}
              </div>
            )}
          </div>

          {distinctBooks.length > 1 && (
            <SearchableBookDropdown
              value={bookFilter}
              onChange={setBookFilter}
              isDarkMode={isDarkMode}
              ariaLabel="Filter calendar by book"
              placeholder="Search books…"
              align="right"
              allOption={{
                value: 'all',
                label: 'All Books',
                count: distinctBooks.length,
              }}
              options={distinctBooks.map((book) => ({
                value: book.id,
                label: book.title,
              }))}
              className="max-w-[205px]"
              triggerClassName={cn(
                bookFilter === 'all' &&
                  (isDarkMode
                    ? 'bg-[#171310] border-[#2e2822] text-[#ece6dd]'
                    : 'bg-[#dcc7a5] border-[#e2dad0] text-[#21150c]'),
              )}
            />
          )}
        </div>

        {/* Month Grid View */}
        {viewMode === 'month' ? (
          <div className="space-y-1.5">
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAY_LABELS.map((day) => (
                <div
                  key={day}
                  className={cn(
                    'text-[11px] font-medium text-center py-1',
                    isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                  )}
                >
                  {day}
                </div>
              ))}
            </div>

            <div className={cn('grid grid-cols-7', compact ? 'gap-1' : 'gap-1.5')}>
              {monthGrid.cells.map((cell) => {
                if (!cell.inMonth) {
                  return (
                    <div
                      key={cell.dateKey}
                      className={cn(
                        'rounded-lg opacity-25',
                        compact ? 'h-11' : 'h-14 sm:h-16',
                      )}
                      aria-hidden="true"
                    />
                  );
                }

                const isFuture = cell.dateKey > todayKey;
                const isToday = cell.dateKey === todayKey;
                const isHovered = hoverCard?.dateKey === cell.dateKey;
                const pages = cell.summary?.pages ?? 0;
                const words = cell.summary?.words ?? 0;
                const wordPages = wordsToPages(words);
                const seconds = cell.summary?.seconds ?? 0;
                const sessionCount = cell.summary?.sessions.length ?? 0;

                const metricBadge =
                  activeMetric === 'time'
                    ? seconds > 0
                      ? formatCompactDuration(seconds)
                      : ''
                    : activeMetric === 'pages'
                      ? words > 0
                        ? `${formatPageCount(wordPages)}p`
                        : ''
                      : pages > 0
                        ? pages >= 1000
                          ? `${(pages / 1000).toFixed(1)}k`
                          : `${pages} dlg`
                        : '';

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    data-cal-day="true"
                    disabled={isFuture}
                    onPointerDown={(e) => {
                      lastPointerTypeRef.current = e.pointerType;
                    }}
                    onMouseEnter={(e) => {
                      if (lastPointerTypeRef.current === 'touch') return;
                      showHoverForElement(cell.dateKey, e.currentTarget, 'hover');
                    }}
                    onMouseLeave={() => {
                      if (hoverCard?.source === 'hover') {
                        setHoverCard(null);
                      }
                    }}
                    onFocus={(e) => showHoverForElement(cell.dateKey, e.currentTarget, 'hover')}
                    onBlur={() => {
                      if (hoverCard?.source === 'hover') {
                        setHoverCard(null);
                      }
                    }}
                    onClick={(e) => {
                      if (lastPointerTypeRef.current === 'touch') {
                        if (hoverCard?.dateKey === cell.dateKey) {
                          setHoverCard(null);
                        } else {
                          showHoverForElement(cell.dateKey, e.currentTarget, 'touch');
                        }
                      }
                    }}
                    aria-label={
                      activeMetric === 'dialogs'
                        ? pages > 0
                          ? `${cell.dateKey}: ${pages} ${pages === 1 ? 'dialog' : 'dialogs'}`
                          : `${cell.dateKey}: No dialogs read`
                        : activeMetric === 'pages'
                          ? words > 0
                            ? `${cell.dateKey}: ${formatPageCount(wordPages)} ${wordPages === 1 ? 'page' : 'pages'}`
                            : `${cell.dateKey}: No pages read`
                          : seconds > 0
                            ? `${cell.dateKey}: ${formatCompactDuration(seconds)}, ${formatPageCount(wordPages)} ${wordPages === 1 ? 'page' : 'pages'}`
                            : `${cell.dateKey}: No sessions logged`
                    }
                    className={cn(
                      'relative rounded-lg border flex flex-col justify-between text-left transition-all',
                      compact ? 'h-11 p-1' : 'h-14 sm:h-16 p-1.5',
                      isFuture ? 'opacity-30 cursor-default' : 'cursor-pointer',
                      getLevelCellClass(cell.level, true),
                      isHovered &&
                        (isDarkMode
                          ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-[#1f1b16]'
                          : 'ring-2 ring-[#2c241a] ring-offset-1 ring-offset-white'),
                      isToday &&
                        !isHovered &&
                        (isDarkMode
                          ? 'ring-1 ring-amber-500/70'
                          : 'ring-1 ring-amber-600/70'),
                    )}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={cn(
                          'text-xs font-semibold tabular-nums leading-none',
                          isToday && 'underline decoration-2 underline-offset-2',
                        )}
                      >
                        {cell.dayNum}
                      </span>
                      {sessionCount > 1 && (
                        <span className="text-[9px] font-semibold tabular-nums opacity-80 leading-none">
                          {sessionCount}x
                        </span>
                      )}
                    </div>

                    {metricBadge ? (
                      <div className="text-[10px] sm:text-[11px] font-semibold tabular-nums leading-none truncate w-full">
                        {metricBadge}
                      </div>
                    ) : (
                      <span className="sr-only">No reading logged</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* 26-Week Rolling Heatmap Matrix */
          <div className="overflow-x-auto pb-1">
            <div className="inline-flex flex-col gap-1 min-w-full">
              {/* Month Labels Row */}
              <div className="flex items-center gap-1 pl-8">
                {multiMonthGrid.columns.map((col) => (
                  <div
                    key={`month-lbl-${col.weekIndex}`}
                    className={cn(
                      'w-3.5 sm:w-4 shrink-0 text-[10px] font-medium leading-none overflow-visible whitespace-nowrap',
                      isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                    )}
                  >
                    {col.monthLabel || ''}
                  </div>
                ))}
              </div>

              {/* Weekday Labels + Columns */}
              <div className="flex items-start gap-1">
                <div className="flex flex-col gap-1 pr-1.5 shrink-0">
                  {SHORT_WEEKDAY_LABELS.map((label, idx) => (
                    <div
                      key={idx}
                      className={cn(
                        'h-3.5 sm:h-4 w-6 text-[10px] leading-none flex items-center',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                      )}
                    >
                      {label}
                    </div>
                  ))}
                </div>

                {multiMonthGrid.columns.map((col) => (
                  <div key={col.weekIndex} className="flex flex-col gap-1 shrink-0">
                    {col.days.map((day) => {
                      const isHovered = hoverCard?.dateKey === day.dateKey;
                      const pages = day.summary?.pages ?? 0;
                      const words = day.summary?.words ?? 0;
                      const wordPages = wordsToPages(words);
                      const seconds = day.summary?.seconds ?? 0;
                      return (
                        <button
                          key={day.dateKey}
                          type="button"
                          data-cal-day="true"
                          onPointerDown={(e) => {
                            lastPointerTypeRef.current = e.pointerType;
                          }}
                          onMouseEnter={(e) => {
                            if (lastPointerTypeRef.current === 'touch') return;
                            showHoverForElement(day.dateKey, e.currentTarget, 'hover');
                          }}
                          onMouseLeave={() => {
                            if (hoverCard?.source === 'hover') {
                              setHoverCard(null);
                            }
                          }}
                          onFocus={(e) => showHoverForElement(day.dateKey, e.currentTarget, 'hover')}
                          onBlur={() => {
                            if (hoverCard?.source === 'hover') {
                              setHoverCard(null);
                            }
                          }}
                          onClick={(e) => {
                            if (lastPointerTypeRef.current === 'touch') {
                              if (hoverCard?.dateKey === day.dateKey) {
                                setHoverCard(null);
                              } else {
                                showHoverForElement(day.dateKey, e.currentTarget, 'touch');
                              }
                            }
                          }}
                          aria-label={
                            activeMetric === 'dialogs'
                              ? `${day.dateKey}: ${pages} ${pages === 1 ? 'dialog' : 'dialogs'}`
                              : activeMetric === 'pages'
                                ? `${day.dateKey}: ${formatPageCount(wordPages)} ${wordPages === 1 ? 'page' : 'pages'}`
                                : `${day.dateKey}: ${formatCompactDuration(seconds)}, ${formatPageCount(wordPages)} ${wordPages === 1 ? 'page' : 'pages'}`
                          }
                          className={cn(
                            'w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-[3px] border transition-transform cursor-pointer hover:scale-110',
                            getLevelCellClass(day.level, false),
                            isHovered &&
                              (isDarkMode
                                ? 'ring-2 ring-amber-400'
                                : 'ring-2 ring-[#2c241a]'),
                          )}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Heatmap Legend & Live Hover Readout */}
        <div
          className={cn(
            'pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]',
            isDarkMode
              ? 'border-[#2e2822] text-[#9c9284]'
              : 'border-[#eee8de] text-[#6b6257]',
          )}
        >
          <div className="tabular-nums truncate">
            {inspectedDateKey ? (
              inspectedSummary &&
              (activeMetric === 'time'
                ? inspectedSummary.seconds > 0
                : activeMetric === 'pages'
                  ? inspectedSummary.words > 0
                  : inspectedSummary.pages > 0) ? (
                <span>
                  <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                    {formatFullDateHeading(inspectedDateKey, todayKey)}
                  </strong>
                  {' · '}
                  {inspectedSummary.books.length}{' '}
                  {inspectedSummary.books.length === 1 ? 'novel' : 'novels'}
                  {' · '}
                  {activeMetric === 'dialogs' ? (
                    <>
                      {inspectedSummary.pages.toLocaleString()}{' '}
                      {inspectedSummary.pages === 1 ? 'dialog' : 'dialogs'}
                      {inspectedSummary.seconds > 0
                        ? ` · ${formatSessionDuration(inspectedSummary.seconds)}`
                        : ''}
                    </>
                  ) : activeMetric === 'pages' ? (
                    <>
                      {formatPageCount(wordsToPages(inspectedSummary.words))}{' '}
                      {wordsToPages(inspectedSummary.words) === 1 ? 'page' : 'pages'}
                      {inspectedSummary.seconds > 0
                        ? ` · ${formatSessionDuration(inspectedSummary.seconds)}`
                        : ''}
                    </>
                  ) : (
                    <>
                      {formatSessionDuration(inspectedSummary.seconds)}
                      {inspectedSummary.words > 0
                        ? ` · ${formatPageCount(wordsToPages(inspectedSummary.words))} ${wordsToPages(inspectedSummary.words) === 1 ? 'page' : 'pages'}`
                        : ''}
                    </>
                  )}
                </span>
              ) : (
                <span>
                  <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                    {formatFullDateHeading(inspectedDateKey, todayKey)}
                  </strong>
                  {' · '}
                  {activeMetric === 'dialogs'
                    ? 'No dialogs read'
                    : activeMetric === 'pages'
                      ? 'No pages read'
                      : 'No sessions logged'}
                </span>
              )
            ) : allSessions.length === 0 && allHistoryEntries.length === 0 ? (
              <span>Complete a reading session to populate your reading calendar.</span>
            ) : (
              <span>Hover any day to view its novel breakdown</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span>Less</span>
            <span
              className={cn(
                'w-3 h-3 rounded-[3px] border inline-block',
                getLevelCellClass(0, false),
              )}
              title={
                activeMetric === 'dialogs'
                  ? 'No dialogs read'
                  : activeMetric === 'pages'
                    ? 'No pages read'
                    : 'No sessions'
              }
            />
            <span
              className={cn(
                'w-3 h-3 rounded-[3px] border inline-block',
                getLevelCellClass(1, false),
              )}
              title="Light reading"
            />
            <span
              className={cn(
                'w-3 h-3 rounded-[3px] border inline-block',
                getLevelCellClass(2, false),
              )}
              title="Moderate reading"
            />
            <span
              className={cn(
                'w-3 h-3 rounded-[3px] border inline-block',
                getLevelCellClass(3, false),
              )}
              title="High activity"
            />
            <span
              className={cn(
                'w-3 h-3 rounded-[3px] border inline-block',
                getLevelCellClass(4, false),
              )}
              title={
                activeMetric === 'dialogs'
                  ? goalType === 'dialogs'
                    ? 'Daily dialog target met'
                    : 'Peak dialogs read'
                  : activeMetric === 'pages'
                    ? goalType === 'pages'
                      ? 'Daily page target met'
                      : 'Peak pages read'
                    : 'Daily time target met'
              }
            />
            <span>
              {activeMetric === 'dialogs'
                ? goalType === 'dialogs'
                  ? 'Goal met'
                  : 'More'
                : activeMetric === 'pages'
                  ? goalType === 'pages'
                    ? 'Goal met'
                    : 'More'
                  : goalType === 'minutes'
                    ? 'Goal met'
                    : 'More'}
            </span>
          </div>
        </div>
      </div>

      {renderHoverPieCard()}
    </div>
  );
};
