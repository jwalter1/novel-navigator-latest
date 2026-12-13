import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Flame,
  Target,
  BarChart3,
  BookOpen,
  History,
  CalendarDays,
  Clock3,
  FileText,
  Sparkles,
  Check,
  TrendingUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { resolveBackendUrl } from '../lib/platform';
import { resolveCoverThumbnail } from '../lib/resolutionUtils';
import { User } from '../firebase';
import { NovelMetadata } from '../types';
import { NOVELS_METADATA } from '../data/novels/metadata';
import {
  WORDS_PER_PAGE,
  wordsToPages,
  formatPageCount,
  formatHoursAndMinutes,
  getLast30DaysReadingChart,
  getLocalDateKey,
  getReadingGoalSummary,
  subscribeToReadingStats,
  updateReadingGoal,
  ReadingGoalSummary,
  ReadingGoalType,
} from '../services/readingStatsService';
import {
  getReadingSessions,
  ReadingSessionRecord,
  subscribeToReadingSessions,
} from '../services/readingSessionsService';
import {
  getReadingHistoryEntries,
  subscribeToReadingHistory,
} from '../services/readingHistoryService';
import { ReadingSessionLogView } from './ReadingSessionLogModal';
import { ReadingCalendarHeatmap } from './ReadingCalendarHeatmap';
import {
  computeDisplayBookColor,
  hashFallbackColor,
  ReadingTimeline,
} from './ReadingTimeline';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { formatSessionDuration } from './ReadingSessionSummaryModal';
import { AnchoredDropdownPortal, type AnchoredDropdownAlign } from './AnchoredDropdownPortal';
import {
  ReadingAccumulationChart,
  type ReadingAccumulationMetric,
} from './ReadingAccumulationChart';

export type GoalStreakModalTab =
  | 'overview'
  | 'calendar'
  | 'timeline'
  | 'sessions'
  | 'goal';

export type ReadingDisplayMetric = 'dialogs' | 'pages' | 'time';

export type OverviewChartMode = 'daily' | 'cumulative';

interface GoalStreakModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  totalPagesRead?: number;
  initialTab?: GoalStreakModalTab;
  initialOverviewMode?: OverviewChartMode;
  initialMetric?: ReadingDisplayMetric;
  onSelectNovel?: (novelId: string) => void;
  onSelectSession?: (session: ReadingSessionRecord) => void;
  anchorEl?: HTMLElement | null;
  anchorAlign?: AnchoredDropdownAlign;
}

interface StackedDayBookBreakdown {
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  coverImage?: string;
  cardColor: string;
  barColor: string;
  needsLightRingInDark: boolean;
  seconds: number;
  words: number;
  dialogs: number;
  wordPages: number;
  sessionCount: number;
  chapterTitle?: string;
}

interface Stacked30DayPoint {
  dateKey: string;
  label: string;
  fullDate: string;
  dialogues: number;
  wordPages: number;
  words: number;
  totalSeconds: number;
  goalMet: boolean;
  bookBreakdowns: StackedDayBookBreakdown[];
  [seriesKey: string]: unknown;
}

interface ActiveBookSeries {
  novelId: string;
  novelTitle: string;
  seriesKey: string;
  cardColor: string;
  barColor: string;
  needsLightRingInDark: boolean;
  coverImage?: string;
  totalSeconds: number;
  totalWords: number;
  totalDialogs: number;
  totalWordPages: number;
}

function TooltipCoverThumb({
  coverImage,
  title,
  cardColor,
  isDarkMode,
}: {
  coverImage?: string;
  title: string;
  cardColor: string;
  isDarkMode?: boolean;
}) {
  const [useFullFallback, setUseFullFallback] = useState(false);
  const [hasError, setHasError] = useState(false);

  const thumbUrl = coverImage ? resolveCoverThumbnail(coverImage) : '';
  const activeUrl =
    !useFullFallback && thumbUrl && thumbUrl !== coverImage
      ? thumbUrl
      : coverImage || '';

  if (activeUrl && !hasError) {
    return (
      <div
        className={cn(
          'w-7 h-10 rounded-[3px] overflow-hidden shrink-0 border',
          isDarkMode ? 'border-[#383027] bg-[#14110e]' : 'border-[#dcd4c8] bg-[#d0ba97]',
        )}
      >
        <img
          src={resolveBackendUrl(activeUrl)}
          alt={title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!useFullFallback && thumbUrl && thumbUrl !== coverImage) {
              setUseFullFallback(true);
            } else {
              setHasError(true);
            }
          }}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'w-7 h-10 rounded-[3px] shrink-0 border flex items-center justify-center',
        isDarkMode ? 'border-white/15' : 'border-black/10',
      )}
      style={{ backgroundColor: cardColor }}
      aria-hidden="true"
    >
      <BookOpen className="w-3.5 h-3.5 text-white/90" />
    </div>
  );
}

function formatDayDuration(seconds: number, fallbackMinutes: number): string {
  if (seconds > 0 && seconds < 60) {
    return formatSessionDuration(seconds);
  }
  return formatHoursAndMinutes(seconds > 0 ? seconds / 60 : fallbackMinutes);
}

const CHART_MARGIN = { top: 18, right: 8, left: 0, bottom: 0 };
const TOOLTIP_WRAPPER_STYLE: React.CSSProperties = { pointerEvents: 'none', zIndex: 30 };

function ChartTooltip({
  active,
  payload,
  isDarkMode,
  displayMetric,
  goalType,
  goalTarget,
  seriesToNovelId,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string | number; payload: Stacked30DayPoint }>;
  isDarkMode?: boolean;
  displayMetric: ReadingDisplayMetric;
  goalType: ReadingGoalType;
  goalTarget: number;
  seriesToNovelId: Map<string, string>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const hoveredEntry = payload[0];
  const point = hoveredEntry?.payload;
  if (!point) return null;

  const hoveredDataKey =
    typeof hoveredEntry?.dataKey === 'string' ? hoveredEntry.dataKey : undefined;
  const hoveredNovelId =
    hoveredDataKey === 'book_other'
      ? '__other__'
      : hoveredDataKey
        ? seriesToNovelId.get(hoveredDataKey) ?? null
        : null;

  const isDialogsMode = displayMetric === 'dialogs';
  const isPagesMode = displayMetric === 'pages';
  const isTimeMode = displayMetric === 'time';
  const showActiveGoalStatus =
    (isDialogsMode && goalType === 'dialogs') ||
    (isPagesMode && goalType === 'pages') ||
    (isTimeMode && goalType === 'minutes');
  const currentGoalMetricValue = isDialogsMode
    ? point.dialogues
    : isPagesMode
      ? point.wordPages
      : point.totalSeconds / 60;
  const goalPct =
    goalTarget > 0
      ? Math.min(999, Math.round((currentGoalMetricValue / goalTarget) * 100))
      : 0;

  const activeBook =
    hoveredNovelId === '__other__'
      ? undefined
      : (hoveredNovelId
          ? point.bookBreakdowns.find((b) => b.novelId === hoveredNovelId)
          : undefined) ?? point.bookBreakdowns[0];

  const isOtherHovered =
    hoveredNovelId === '__other__' &&
    Number(point.book_other || 0) > 0;

  const hasAnyMetric = isDialogsMode
    ? point.dialogues > 0
    : isPagesMode
      ? point.words > 0
      : point.totalSeconds > 0;

  const headerRightText = showActiveGoalStatus
    ? point.goalMet
      ? 'Goal met'
      : point.totalSeconds > 0 || point.words > 0 || point.dialogues > 0
        ? `${Math.min(99, goalPct)}% of goal`
        : 'No reading'
    : isDialogsMode
      ? point.dialogues > 0
        ? `${point.dialogues.toLocaleString()} ${point.dialogues === 1 ? 'dialog' : 'dialogs'}`
        : 'No reading'
      : isPagesMode
        ? point.words > 0
          ? `${formatPageCount(point.wordPages)} ${point.wordPages === 1 ? 'page' : 'pages'}`
          : 'No reading'
        : point.totalSeconds > 0
          ? formatDayDuration(point.totalSeconds, 0)
          : 'No reading';

  const headerRightTone =
    showActiveGoalStatus && point.goalMet
      ? isDarkMode
        ? 'text-emerald-400'
        : 'text-emerald-700'
      : hasAnyMetric
        ? isDarkMode
          ? 'text-amber-400'
          : 'text-amber-700'
        : isDarkMode
          ? 'text-[#8c8173]'
          : 'text-[#8c7e6d]';

  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2.5 shadow-xl text-xs font-sans w-[260px]',
        isDarkMode
          ? 'bg-[#1a1714] border-[#383027] text-[#ece6dd]'
          : 'bg-[#decaa9] border-[#e2dad0] text-[#1b1109]',
      )}
    >
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="font-semibold">{point.fullDate}</span>
        <span className={cn('text-[11px] font-semibold tabular-nums shrink-0', headerRightTone)}>
          {headerRightText}
        </span>
      </div>

      {activeBook ? (
        <div
          className={cn(
            'pt-2 border-t flex items-center gap-2.5 min-w-0',
            isDarkMode ? 'border-[#2e2822]' : 'border-[#ece6dc]',
          )}
        >
          <TooltipCoverThumb
            key={activeBook.novelId}
            coverImage={activeBook.coverImage}
            title={activeBook.novelTitle}
            cardColor={activeBook.cardColor}
            isDarkMode={isDarkMode}
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2 h-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: activeBook.barColor }}
              />
              <span className="font-serif font-semibold text-xs truncate">
                {activeBook.novelTitle}
              </span>
            </div>
            <div
              className={cn(
                'text-[11px] tabular-nums flex items-center gap-1.5',
                isDarkMode ? 'text-[#b8afa2]' : 'text-[#5c5348]',
              )}
            >
              {isDialogsMode ? (
                <>
                  <span
                    className={cn(
                      'font-semibold',
                      isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
                    )}
                  >
                    {activeBook.dialogs.toLocaleString()}{' '}
                    {activeBook.dialogs === 1 ? 'dialog' : 'dialogs'}
                  </span>
                  {activeBook.seconds > 0 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatDayDuration(activeBook.seconds, 0)}</span>
                    </>
                  ) : activeBook.words > 0 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeBook.words.toLocaleString()} words</span>
                    </>
                  ) : null}
                </>
              ) : isPagesMode ? (
                <>
                  <span
                    className={cn(
                      'font-semibold',
                      isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
                    )}
                  >
                    {formatPageCount(activeBook.wordPages)}{' '}
                    {Math.round(activeBook.wordPages) === 1 ? 'page' : 'pages'}
                  </span>
                  {activeBook.seconds > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatDayDuration(activeBook.seconds, 0)}</span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span
                    className={cn(
                      'font-semibold',
                      isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
                    )}
                  >
                    {formatDayDuration(activeBook.seconds, 0)}
                  </span>
                  {activeBook.words > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatPageCount(activeBook.wordPages)}{' '}
                        {Math.round(activeBook.wordPages) === 1 ? 'page' : 'pages'}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
            {activeBook.chapterTitle && (
              <div
                className={cn(
                  'text-[10px] truncate',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                )}
              >
                {activeBook.chapterTitle}
              </div>
            )}
          </div>
        </div>
      ) : isOtherHovered ? (
        <div
          className={cn(
            'pt-2 border-t tabular-nums text-[11px] space-y-0.5',
            isDarkMode ? 'border-[#2e2822] text-[#b8afa2]' : 'border-[#ece6dc] text-[#5c5348]',
          )}
        >
          <div className="font-semibold text-xs">Other reading</div>
          <div>
            {isDialogsMode
              ? `${Number(point.book_other || 0).toLocaleString()} ${Number(point.book_other || 0) === 1 ? 'dialog' : 'dialogs'}`
              : isPagesMode
                ? `${formatPageCount(Number(point.book_other || 0))} ${Math.round(Number(point.book_other || 0)) === 1 ? 'page' : 'pages'}`
                : formatDayDuration(Math.round(Number(point.book_other || 0) * 60), 0)}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            'tabular-nums text-[11px]',
            isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
          )}
        >
          {isDialogsMode
            ? point.dialogues > 0
              ? `${point.dialogues.toLocaleString()} ${point.dialogues === 1 ? 'dialog' : 'dialogs'}${point.totalSeconds > 0 ? ` · ${formatDayDuration(point.totalSeconds, 0)}` : ''}`
              : 'No reading logged'
            : isPagesMode
              ? point.words > 0
                ? `${formatPageCount(point.wordPages)} ${Math.round(point.wordPages) === 1 ? 'page' : 'pages'}${point.totalSeconds > 0 ? ` · ${formatDayDuration(point.totalSeconds, 0)}` : ''}`
                : 'No reading logged'
              : point.totalSeconds > 0
                ? `${formatDayDuration(point.totalSeconds, 0)}${point.words > 0 ? ` · ${formatPageCount(point.wordPages)} ${Math.round(point.wordPages) === 1 ? 'page' : 'pages'}` : ''}`
                : 'No reading logged'}
        </div>
      )}
    </div>
  );
}

export function GoalStreakModal({
  isOpen,
  onClose,
  user,
  isDarkMode = true,
  novels,
  initialTab = 'overview',
  initialOverviewMode = 'daily',
  initialMetric,
  onSelectNovel,
  onSelectSession,
  anchorEl = null,
  anchorAlign = 'left',
}: GoalStreakModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [statsVersion, setStatsVersion] = useState(0);
  const [sessionsVersion, setSessionsVersion] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [activeTab, setActiveTab] = useState<GoalStreakModalTab>(initialTab);
  const [overviewChartMode, setOverviewChartMode] =
    useState<OverviewChartMode>(initialOverviewMode);
  const [displayMetric, setDisplayMetric] = useState<ReadingDisplayMetric>('pages');
  const [hoveredLegendNovelId, setHoveredLegendNovelId] = useState<string | null>(null);
  const [suggestedGoalApplied, setSuggestedGoalApplied] = useState(false);
  const suggestedGoalTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const goalSummary: ReadingGoalSummary = useMemo(
    () => getReadingGoalSummary(),
    [statsVersion],
  );
  const raw30DayStats = useMemo(
    () => getLast30DaysReadingChart(),
    [statsVersion],
  );
  const allSessions = useMemo(
    () => getReadingSessions(user?.uid),
    [user?.uid, sessionsVersion],
  );
  const allHistoryEntries = useMemo(
    () => getReadingHistoryEntries(user?.uid),
    [user?.uid, historyVersion],
  );
  const sessionsCount = allSessions.length;

  const novelMetaById = useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const n of NOVELS_METADATA) {
      map.set(n.id, n);
    }
    if (novels) {
      for (const n of novels) {
        map.set(n.id, n);
      }
    }
    return map;
  }, [novels]);

  const {
    stackedChartData,
    activeBookSeries,
    hasUnattributedSeries,
    total30DaySeconds,
    total30DayDialogs,
    total30DayWordPages,
  } = useMemo(() => {
    const firstDateKey = raw30DayStats[0]?.dateKey || '';
    const lastDateKey = raw30DayStats[raw30DayStats.length - 1]?.dateKey || '';
    const metricIsTime = displayMetric === 'time';
    const metricIsPages = displayMetric === 'pages';

    // Map dateKey -> novelId -> accumulated metrics from sessions + reading history
    const dayBookMap = new Map<
      string,
      Map<
        string,
        {
          novelId: string;
          novelTitle: string;
          novelAuthor?: string;
          seconds: number;
          sessionWords: number;
          historyWords: number;
          sessionDialogs: number;
          historyDialogs: number;
          sessionCount: number;
          latestEndedAt: number;
          chapterTitle?: string;
        }
      >
    >();

    for (const s of allSessions) {
      const dateKey = getLocalDateKey(new Date(s.endedAt));
      if (firstDateKey && dateKey < firstDateKey) continue;
      if (lastDateKey && dateKey > lastDateKey) continue;

      let byBook = dayBookMap.get(dateKey);
      if (!byBook) {
        byBook = new Map();
        dayBookMap.set(dateKey, byBook);
      }

      const prev = byBook.get(s.novelId);
      if (prev) {
        prev.seconds += s.durationSeconds;
        prev.sessionWords += s.wordsRead;
        prev.sessionDialogs += s.passagesRead;
        prev.sessionCount += 1;
        if (s.endedAt >= prev.latestEndedAt) {
          prev.latestEndedAt = s.endedAt;
          if (s.chapterTitle) prev.chapterTitle = s.chapterTitle;
        }
      } else {
        byBook.set(s.novelId, {
          novelId: s.novelId,
          novelTitle: s.novelTitle,
          novelAuthor: s.novelAuthor,
          seconds: s.durationSeconds,
          sessionWords: s.wordsRead,
          historyWords: 0,
          sessionDialogs: s.passagesRead,
          historyDialogs: 0,
          sessionCount: 1,
          latestEndedAt: s.endedAt,
          chapterTitle: s.chapterTitle,
        });
      }
    }

    for (const h of allHistoryEntries) {
      const dateKey = h.dateKey;
      if (firstDateKey && dateKey < firstDateKey) continue;
      if (lastDateKey && dateKey > lastDateKey) continue;

      let byBook = dayBookMap.get(dateKey);
      if (!byBook) {
        byBook = new Map();
        dayBookMap.set(dateKey, byBook);
      }

      const prev = byBook.get(h.novelId);
      if (prev) {
        prev.historyDialogs += 1;
        prev.historyWords += h.wordCount;
        if (h.readAt >= prev.latestEndedAt) {
          prev.latestEndedAt = h.readAt;
          if (h.chapterTitle) prev.chapterTitle = h.chapterTitle;
        }
      } else {
        byBook.set(h.novelId, {
          novelId: h.novelId,
          novelTitle: h.novelTitle,
          novelAuthor: h.novelAuthor,
          seconds: 0,
          sessionWords: 0,
          historyWords: h.wordCount,
          sessionDialogs: 0,
          historyDialogs: 1,
          sessionCount: 0,
          latestEndedAt: h.readAt,
          chapterTitle: h.chapterTitle,
        });
      }
    }

    const bookTotals = new Map<
      string,
      {
        novelId: string;
        novelTitle: string;
        totalSeconds: number;
        totalWords: number;
        totalDialogs: number;
      }
    >();

    for (const byBook of dayBookMap.values()) {
      for (const entry of byBook.values()) {
        const entryWords = entry.historyWords > 0 ? entry.historyWords : entry.sessionWords;
        const entryDialogs = entry.historyDialogs > 0 ? entry.historyDialogs : entry.sessionDialogs;
        const prevTot = bookTotals.get(entry.novelId);
        if (prevTot) {
          prevTot.totalSeconds += entry.seconds;
          prevTot.totalWords += entryWords;
          prevTot.totalDialogs += entryDialogs;
        } else {
          bookTotals.set(entry.novelId, {
            novelId: entry.novelId,
            novelTitle: entry.novelTitle,
            totalSeconds: entry.seconds,
            totalWords: entryWords,
            totalDialogs: entryDialogs,
          });
        }
      }
    }

    const seriesList: ActiveBookSeries[] = Array.from(bookTotals.values())
      .filter((item) =>
        metricIsTime
          ? item.totalSeconds > 0
          : metricIsPages
            ? item.totalWords > 0
            : item.totalDialogs > 0,
      )
      .sort((a, b) =>
        metricIsTime
          ? b.totalSeconds - a.totalSeconds || b.totalDialogs - a.totalDialogs
          : metricIsPages
            ? b.totalWords - a.totalWords || b.totalSeconds - a.totalSeconds
            : b.totalDialogs - a.totalDialogs || b.totalSeconds - a.totalSeconds,
      )
      .map((item, idx) => {
        const meta = novelMetaById.get(item.novelId);
        const cardColor = meta?.accentColor || hashFallbackColor(item.novelId);
        const { barColor, needsLightRingInDark } = computeDisplayBookColor(
          cardColor,
          isDarkMode,
        );
        return {
          novelId: item.novelId,
          novelTitle: meta?.title || item.novelTitle,
          seriesKey: `book_${idx}`,
          cardColor,
          barColor,
          needsLightRingInDark,
          coverImage: meta?.coverImage,
          totalSeconds: item.totalSeconds,
          totalWords: item.totalWords,
          totalDialogs: item.totalDialogs,
          totalWordPages: wordsToPages(item.totalWords),
        };
      });

    let foundUnattributed = false;
    let sum30DaySeconds = 0;
    let sum30DayDialogs = 0;
    let sum30DayWords = 0;

    const points: Stacked30DayPoint[] = raw30DayStats.map((day) => {
      const byBook = dayBookMap.get(day.dateKey);
      let sessionSecondsSum = 0;
      let attributedWordsSum = 0;
      let attributedDialogsSum = 0;
      const breakdowns: StackedDayBookBreakdown[] = [];

      const point: Stacked30DayPoint = {
        dateKey: day.dateKey,
        label: day.label,
        fullDate: day.fullDate,
        dialogues: day.dialogues,
        wordPages: day.pages,
        words: day.words,
        totalSeconds: day.seconds,
        goalMet: day.goalMet,
        bookBreakdowns: breakdowns,
      };

      const rawBookRows: Array<{
        book: ActiveBookSeries;
        entry: NonNullable<ReturnType<NonNullable<typeof byBook>['get']>>;
        seconds: number;
        words: number;
        dialogs: number;
      }> = [];

      for (const book of seriesList) {
        const entry = byBook?.get(book.novelId);
        const seconds = entry?.seconds ?? 0;
        const words = entry
          ? entry.historyWords > 0
            ? entry.historyWords
            : entry.sessionWords
          : 0;
        const dialogs = entry
          ? entry.historyDialogs > 0
            ? entry.historyDialogs
            : entry.sessionDialogs
          : 0;
        sessionSecondsSum += seconds;
        attributedWordsSum += words;
        attributedDialogsSum += dialogs;

        if (entry && (seconds > 0 || dialogs > 0 || words > 0)) {
          rawBookRows.push({ book, entry, seconds, words, dialogs });
        } else {
          point[book.seriesKey] = 0;
        }
      }

      // Reconcile per-book segments against authoritative readingStatsService daily totals
      // so the chart bars, tooltip percentages, and landing-page daily goal always agree.
      const isToday = day.dateKey === goalSummary.todayKey;
      const authoritativeDialogs =
        day.dialogues > 0 || isToday ? day.dialogues : attributedDialogsSum;
      const authoritativeWords =
        day.words > 0 || isToday ? day.words : attributedWordsSum;
      const authoritativeSeconds =
        day.seconds > 0 || isToday ? day.seconds : sessionSecondsSum;

      // Apportion integer dialog counts if raw per-book counts exceed authoritative daily dialogs
      const scaledDialogsByKey = new Map<string, number>();
      if (attributedDialogsSum > authoritativeDialogs && attributedDialogsSum > 0) {
        const ratio = authoritativeDialogs / attributedDialogsSum;
        const floors = rawBookRows.map((r) => {
          const exact = r.dialogs * ratio;
          const floored = Math.floor(exact);
          return { key: r.book.seriesKey, floored, frac: exact - floored };
        });
        let remainder =
          authoritativeDialogs - floors.reduce((acc, item) => acc + item.floored, 0);
        const byFrac = [...floors].sort((a, b) => b.frac - a.frac);
        for (let i = 0; i < byFrac.length && remainder > 0; i++) {
          byFrac[i].floored += 1;
          remainder -= 1;
        }
        for (const item of floors) {
          scaledDialogsByKey.set(item.key, item.floored);
        }
      } else {
        for (const r of rawBookRows) {
          scaledDialogsByKey.set(r.book.seriesKey, r.dialogs);
        }
      }

      const timeScaleRatio =
        sessionSecondsSum > authoritativeSeconds && sessionSecondsSum > 0
          ? authoritativeSeconds / sessionSecondsSum
          : 1;
      const wordScaleRatio =
        attributedWordsSum > authoritativeWords && attributedWordsSum > 0
          ? authoritativeWords / attributedWordsSum
          : 1;

      let plottedDialogsSum = 0;
      let plottedWordsSum = 0;
      let plottedSecondsSum = 0;

      for (const r of rawBookRows) {
        const displayDialogs = scaledDialogsByKey.get(r.book.seriesKey) ?? 0;
        const displayWords = Math.round(r.words * wordScaleRatio);
        const displayWordPages = wordsToPages(displayWords);
        const displaySeconds = Math.round(r.seconds * timeScaleRatio);
        plottedDialogsSum += displayDialogs;
        plottedWordsSum += displayWords;
        plottedSecondsSum += displaySeconds;

        point[r.book.seriesKey] = metricIsTime
          ? Number((displaySeconds / 60).toFixed(2))
          : metricIsPages
            ? Number((displayWords / WORDS_PER_PAGE).toFixed(2))
            : displayDialogs;

        if (
          metricIsTime
            ? displaySeconds > 0
            : metricIsPages
              ? displayWords > 0
              : displayDialogs > 0
        ) {
          const meta = novelMetaById.get(r.book.novelId);
          breakdowns.push({
            novelId: r.book.novelId,
            novelTitle: r.book.novelTitle,
            novelAuthor: meta?.author || r.entry.novelAuthor,
            coverImage: r.book.coverImage,
            cardColor: r.book.cardColor,
            barColor: r.book.barColor,
            needsLightRingInDark: r.book.needsLightRingInDark,
            seconds: displaySeconds,
            words: displayWords,
            dialogs: displayDialogs,
            wordPages: displayWordPages,
            sessionCount: r.entry.sessionCount,
            chapterTitle: r.entry.chapterTitle,
          });
        }
      }

      breakdowns.sort((a, b) =>
        metricIsTime
          ? b.seconds - a.seconds
          : metricIsPages
            ? b.words - a.words
            : b.dialogs - a.dialogs,
      );

      point.totalSeconds = authoritativeSeconds;
      point.words = authoritativeWords;
      point.dialogues = authoritativeDialogs;
      point.wordPages = wordsToPages(authoritativeWords);

      sum30DaySeconds += point.totalSeconds;
      sum30DayDialogs += point.dialogues;
      sum30DayWords += point.words;

      // Include any recorded daily activity not backed by saved sessions/history
      if (metricIsTime) {
        const remainderMins = (authoritativeSeconds - plottedSecondsSum) / 60;
        if (remainderMins > 0.25) {
          foundUnattributed = true;
          point.book_other = Number(remainderMins.toFixed(2));
        } else {
          point.book_other = 0;
        }
      } else if (metricIsPages) {
        const remainderPages = (authoritativeWords - plottedWordsSum) / WORDS_PER_PAGE;
        if (remainderPages >= 0.1) {
          foundUnattributed = true;
          point.book_other = Number(remainderPages.toFixed(2));
        } else {
          point.book_other = 0;
        }
      } else {
        const remainder = authoritativeDialogs - plottedDialogsSum;
        if (remainder >= 1) {
          foundUnattributed = true;
          point.book_other = Math.round(remainder);
        } else {
          point.book_other = 0;
        }
      }

      return point;
    });

    return {
      stackedChartData: points,
      activeBookSeries: seriesList,
      hasUnattributedSeries: foundUnattributed,
      total30DaySeconds: sum30DaySeconds,
      total30DayDialogs: sum30DayDialogs,
      total30DayWordPages: wordsToPages(sum30DayWords),
    };
  }, [
    raw30DayStats,
    allSessions,
    allHistoryEntries,
    displayMetric,
    novelMetaById,
    isDarkMode,
    goalSummary.todayKey,
  ]);

  // Daily goal configuration state (Set Daily Goal tab)
  const [draftGoalType, setDraftGoalType] = useState<ReadingGoalType>(
    () => goalSummary.goalType,
  );
  const [draftDialogTarget, setDraftDialogTarget] = useState<string>(() =>
    String(goalSummary.dailyDialogTarget),
  );
  const [draftPageTarget, setDraftPageTarget] = useState<string>(() =>
    String(goalSummary.dailyPageTarget),
  );
  const [draftHours, setDraftHours] = useState<string>(() =>
    String(Math.floor(goalSummary.dailyMinuteTarget / 60)),
  );
  const [draftMinutes, setDraftMinutes] = useState<string>(() =>
    String(goalSummary.dailyMinuteTarget % 60),
  );
  const [isDraftDirty, setIsDraftDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedNoticeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncDraftFromSummary = (summary: ReadingGoalSummary) => {
    setDraftGoalType(summary.goalType);
    setDraftDialogTarget(String(summary.dailyDialogTarget));
    setDraftPageTarget(String(summary.dailyPageTarget));
    setDraftHours(String(Math.floor(summary.dailyMinuteTarget / 60)));
    setDraftMinutes(String(summary.dailyMinuteTarget % 60));
  };

  const flashSavedNotice = () => {
    setSavedNotice(true);
    if (savedNoticeTimerRef.current) {
      clearTimeout(savedNoticeTimerRef.current);
    }
    savedNoticeTimerRef.current = setTimeout(() => {
      setSavedNotice(false);
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (savedNoticeTimerRef.current) {
        clearTimeout(savedNoticeTimerRef.current);
      }
      if (suggestedGoalTimerRef.current) {
        clearTimeout(suggestedGoalTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const current = getReadingGoalSummary();
    setActiveTab(initialTab);
    setOverviewChartMode(initialOverviewMode);
    setDisplayMetric(
      initialMetric ??
        (current.goalType === 'minutes'
          ? 'time'
          : current.goalType === 'dialogs'
            ? 'dialogs'
            : 'pages'),
    );
    setHoveredLegendNovelId(null);
    setSuggestedGoalApplied(false);
    setStatsVersion((v) => v + 1);
    setSessionsVersion((v) => v + 1);
    setHistoryVersion((v) => v + 1);
    syncDraftFromSummary(current);
    setIsDraftDirty(false);
    setSavedNotice(false);
    const unsubStats = subscribeToReadingStats(() => {
      setStatsVersion((v) => v + 1);
      setIsDraftDirty((dirty) => {
        if (!dirty) {
          syncDraftFromSummary(getReadingGoalSummary());
        }
        return dirty;
      });
    });
    const unsubSessions = subscribeToReadingSessions(() => {
      setSessionsVersion((v) => v + 1);
    });
    const unsubHistory = subscribeToReadingHistory(() => {
      setHistoryVersion((v) => v + 1);
    });
    return () => {
      unsubStats();
      unsubSessions();
      unsubHistory();
    };
  }, [isOpen, user?.uid, initialTab, initialOverviewMode, initialMetric]);

  const handleSelectDialogPreset = (preset: number) => {
    setDraftDialogTarget(String(preset));
    setIsDraftDirty(false);
    updateReadingGoal({ goalType: 'dialogs', dailyDialogTarget: preset }, user?.uid);
    flashSavedNotice();
  };

  const handleSelectPagePreset = (preset: number) => {
    setDraftPageTarget(String(preset));
    setIsDraftDirty(false);
    updateReadingGoal({ goalType: 'pages', dailyPageTarget: preset }, user?.uid);
    flashSavedNotice();
  };

  const handleSelectTimePreset = (totalMins: number) => {
    setDraftHours(String(Math.floor(totalMins / 60)));
    setDraftMinutes(String(totalMins % 60));
    setIsDraftDirty(false);
    updateReadingGoal(
      { goalType: 'minutes', dailyMinuteTarget: totalMins },
      user?.uid,
    );
    flashSavedNotice();
  };

  const handleSaveGoal = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (draftGoalType === 'minutes') {
      const parsedHrs = Math.max(0, Math.min(10, parseInt(draftHours || '0', 10) || 0));
      const parsedMins = Math.max(0, Math.min(59, parseInt(draftMinutes || '0', 10) || 0));
      const combined = Math.max(1, Math.min(600, parsedHrs * 60 + parsedMins));
      updateReadingGoal(
        { goalType: 'minutes', dailyMinuteTarget: combined },
        user?.uid,
      );
      setDraftHours(String(Math.floor(combined / 60)));
      setDraftMinutes(String(combined % 60));
    } else if (draftGoalType === 'pages') {
      const numeric = parseInt(draftPageTarget, 10);
      const target = Number.isFinite(numeric)
        ? Math.max(1, Math.min(500, numeric))
        : goalSummary.dailyPageTarget;
      updateReadingGoal({ goalType: 'pages', dailyPageTarget: target }, user?.uid);
      setDraftPageTarget(String(target));
    } else {
      const numeric = parseInt(draftDialogTarget, 10);
      const target = Number.isFinite(numeric)
        ? Math.max(1, Math.min(5000, numeric))
        : goalSummary.dailyDialogTarget;
      updateReadingGoal({ goalType: 'dialogs', dailyDialogTarget: target }, user?.uid);
      setDraftDialogTarget(String(target));
    }
    setIsDraftDirty(false);
    flashSavedNotice();
  };

  const goalReferenceValue =
    displayMetric === 'time'
      ? goalSummary.dailyMinuteTarget
      : displayMetric === 'pages'
        ? goalSummary.dailyPageTarget
        : goalSummary.dailyDialogTarget;
  const showGoalReferenceLine = goalReferenceValue > 0;

  // Compute 30-day average, active-day average, and a rounded suggested daily goal
  // for the currently displayed chart metric (Dialogs, Pages, or Time).
  const chartAverages = useMemo(() => {
    const totalDays = Math.max(1, stackedChartData.length);
    if (displayMetric === 'time') {
      let activeDays = 0;
      let totalMinutes = 0;
      for (const pt of stackedChartData) {
        const mins = pt.totalSeconds / 60;
        if (mins > 0) {
          activeDays += 1;
          totalMinutes += mins;
        }
      }
      const overallAvg = totalMinutes / totalDays;
      const activeAvg = activeDays > 0 ? totalMinutes / activeDays : 0;
      const blended = activeDays > 0 ? (activeAvg + overallAvg) / 2 : 0;
      let suggested = 0;
      if (blended > 0) {
        const rounded =
          blended < 15 ? Math.max(5, Math.round(blended)) : Math.round(blended / 5) * 5;
        suggested = Math.max(1, Math.min(600, rounded));
      }
      return {
        activeDays,
        overallAvg,
        activeAvg,
        suggested,
      };
    }

    if (displayMetric === 'pages') {
      let activeDays = 0;
      let totalWordPages = 0;
      for (const pt of stackedChartData) {
        if (pt.words > 0) {
          activeDays += 1;
          totalWordPages += pt.words / WORDS_PER_PAGE;
        }
      }
      const overallAvg = totalWordPages / totalDays;
      const activeAvg = activeDays > 0 ? totalWordPages / activeDays : 0;
      const blended = activeDays > 0 ? (activeAvg + overallAvg) / 2 : 0;
      let suggested = 0;
      if (blended > 0) {
        let rounded: number;
        if (blended < 10) {
          rounded = Math.max(1, Math.round(blended));
        } else if (blended < 50) {
          rounded = Math.round(blended / 5) * 5;
        } else {
          rounded = Math.round(blended / 10) * 10;
        }
        suggested = Math.max(1, Math.min(500, rounded));
      }
      return {
        activeDays,
        overallAvg,
        activeAvg,
        suggested,
      };
    }

    let activeDays = 0;
    let totalDialogs = 0;
    for (const pt of stackedChartData) {
      if (pt.dialogues > 0) {
        activeDays += 1;
        totalDialogs += pt.dialogues;
      }
    }
    const overallAvg = totalDialogs / totalDays;
    const activeAvg = activeDays > 0 ? totalDialogs / activeDays : 0;
    const blended = activeDays > 0 ? (activeAvg + overallAvg) / 2 : 0;
    let suggested = 0;
    if (blended > 0) {
      let rounded: number;
      if (blended < 15) {
        rounded = Math.max(5, Math.round(blended));
      } else if (blended < 100) {
        rounded = Math.round(blended / 5) * 5;
      } else if (blended < 500) {
        rounded = Math.round(blended / 10) * 10;
      } else {
        rounded = Math.round(blended / 25) * 25;
      }
      suggested = Math.max(1, Math.min(5000, rounded));
    }
    return {
      activeDays,
      overallAvg,
      activeAvg,
      suggested,
    };
  }, [stackedChartData, displayMetric]);

  const isGoalMatchingSuggested =
    chartAverages.suggested > 0 &&
    ((displayMetric === 'time' &&
      goalSummary.goalType === 'minutes' &&
      goalSummary.dailyMinuteTarget === chartAverages.suggested) ||
      (displayMetric === 'pages' &&
        goalSummary.goalType === 'pages' &&
        goalSummary.dailyPageTarget === chartAverages.suggested) ||
      (displayMetric === 'dialogs' &&
        goalSummary.goalType === 'dialogs' &&
        goalSummary.dailyDialogTarget === chartAverages.suggested));

  const handleApplySuggestedGoal = () => {
    if (chartAverages.suggested <= 0) return;
    if (displayMetric === 'time') {
      const targetMins = chartAverages.suggested;
      setDraftGoalType('minutes');
      setDraftHours(String(Math.floor(targetMins / 60)));
      setDraftMinutes(String(targetMins % 60));
      setIsDraftDirty(false);
      updateReadingGoal(
        { goalType: 'minutes', dailyMinuteTarget: targetMins },
        user?.uid,
      );
    } else if (displayMetric === 'pages') {
      const targetPages = chartAverages.suggested;
      setDraftGoalType('pages');
      setDraftPageTarget(String(targetPages));
      setIsDraftDirty(false);
      updateReadingGoal(
        { goalType: 'pages', dailyPageTarget: targetPages },
        user?.uid,
      );
    } else {
      const targetDialogs = chartAverages.suggested;
      setDraftGoalType('dialogs');
      setDraftDialogTarget(String(targetDialogs));
      setIsDraftDirty(false);
      updateReadingGoal(
        { goalType: 'dialogs', dailyDialogTarget: targetDialogs },
        user?.uid,
      );
    }
    setSuggestedGoalApplied(true);
    if (suggestedGoalTimerRef.current) {
      clearTimeout(suggestedGoalTimerRef.current);
    }
    suggestedGoalTimerRef.current = setTimeout(() => {
      setSuggestedGoalApplied(false);
    }, 2200);
  };

  const yAxisMax = useMemo(() => {
    let maxVal = showGoalReferenceLine ? goalReferenceValue : 0;
    for (const point of stackedChartData) {
      const dayVal =
        displayMetric === 'time'
          ? point.totalSeconds / 60
          : displayMetric === 'pages'
            ? point.wordPages
            : point.dialogues;
      if (dayVal > maxVal) maxVal = dayVal;
    }
    const floorMin = displayMetric === 'dialogs' ? 4 : displayMetric === 'pages' ? 2 : 1;
    return Math.max(floorMin, Math.ceil(maxVal * 1.15));
  }, [stackedChartData, showGoalReferenceLine, goalReferenceValue, displayMetric]);

  const yAxisDomain = useMemo<[number, number]>(
    () => [0, yAxisMax],
    [yAxisMax],
  );

  const goalReferenceLabel =
    displayMetric === 'time'
      ? `Goal: ${formatHoursAndMinutes(goalSummary.dailyMinuteTarget)}`
      : displayMetric === 'pages'
        ? `Goal: ${goalSummary.dailyPageTarget.toLocaleString()} ${goalSummary.dailyPageTarget === 1 ? 'page' : 'pages'}`
        : `Goal: ${goalSummary.dailyDialogTarget.toLocaleString()} ${goalSummary.dailyDialogTarget === 1 ? 'dialog' : 'dialogs'}`;

  const draftTimePreviewMinutes = useMemo(() => {
    const h = Math.max(0, Math.min(10, parseInt(draftHours || '0', 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(draftMinutes || '0', 10) || 0));
    return Math.max(1, Math.min(600, h * 60 + m));
  }, [draftHours, draftMinutes]);

  const draftPagePreviewCount = useMemo(() => {
    const numeric = parseInt(draftPageTarget || '0', 10);
    return Number.isFinite(numeric)
      ? Math.max(1, Math.min(500, numeric))
      : goalSummary.dailyPageTarget;
  }, [draftPageTarget, goalSummary.dailyPageTarget]);

  const seriesToNovelId = useMemo(() => {
    const map = new Map<string, string>();
    for (const book of activeBookSeries) {
      map.set(book.seriesKey, book.novelId);
    }
    return map;
  }, [activeBookSeries]);

  const xAxisTick = useMemo(
    () => ({ fontSize: 10, fill: isDarkMode ? '#9c9284' : '#78716c' }),
    [isDarkMode],
  );
  const xAxisLine = useMemo(
    () => ({ stroke: isDarkMode ? '#2e2822' : '#e2dad0' }),
    [isDarkMode],
  );
  const yAxisTickFormatter = React.useCallback(
    (val: number) => {
      if (displayMetric === 'time') {
        return formatHoursAndMinutes(val);
      }
      if (val === 0) return '0';
      return val >= 1000
        ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`
        : `${val}`;
    },
    [displayMetric],
  );
  const refLineLabel = useMemo(
    () => ({
      value: goalReferenceLabel,
      position: 'insideTopRight' as const,
      fill: isDarkMode ? '#6ee7b7' : '#047857',
      fontSize: 10,
      fontWeight: 600,
    }),
    [goalReferenceLabel, isDarkMode],
  );

  const chartTooltipContent = useMemo(
    () => (
      <ChartTooltip
        isDarkMode={isDarkMode}
        displayMetric={displayMetric}
        goalType={goalSummary.goalType}
        goalTarget={goalReferenceValue}
        seriesToNovelId={seriesToNovelId}
      />
    ),
    [
      isDarkMode,
      displayMetric,
      goalSummary.goalType,
      goalReferenceValue,
      seriesToNovelId,
    ],
  );

  const unattributedColor = isDarkMode ? '#6f6457' : '#b8ab99';

  const shellContent = (
    <div
      className={cn(
        anchorEl
          ? 'relative w-full max-h-full rounded-xl shadow-2xl overflow-hidden flex flex-col border min-h-0'
          : 'relative w-full max-w-3xl max-h-[min(88vh,var(--modal-safe-max-h))] rounded-2xl shadow-2xl overflow-hidden flex flex-col border',
        isDarkMode
          ? 'bg-[#171411] border-[#2e2822] text-[#ece6dd]'
          : 'bg-[#dcc7a5] border-[#a08258] text-[#1b1109]',
        isMaximized && 'modal-maximized-panel',
      )}
    >
            {/* Header */}
            <div
              className={cn(
                'px-6 py-4 border-b flex items-center justify-between shrink-0',
                isDarkMode
                  ? 'bg-[#1a1a1a] text-white border-white/10'
                  : 'bg-[#c5ac85] text-[#1b1109] border-[#a08258]',
              )}
            >
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    'w-9 h-9 rounded-lg border flex items-center justify-center',
                    isDarkMode
                      ? 'bg-amber-500/20 border-amber-400/30'
                      : 'bg-amber-700/10 border-amber-700/25',
                  )}
                >
                  <Flame
                    className={cn(
                      'w-5 h-5',
                      isDarkMode ? 'text-amber-400' : 'text-amber-700',
                    )}
                  />
                </div>
                <div>
                  <h2 className="text-lg md:text-xl font-serif font-bold tracking-tight">
                    Reading Goal & Streak Details
                  </h2>
                  <p
                    className={cn(
                      'text-xs font-sans',
                      isDarkMode ? 'text-white/60' : 'text-[#665c50]',
                    )}
                  >
                    30-day overview, reading calendar, timelines, and goal target
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    'h-9 w-9 rounded-full',
                    isDarkMode
                      ? 'text-white/70 hover:text-white hover:bg-white/10'
                      : 'text-[#3d2817] hover:text-[#241910] hover:bg-black/5',
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={onClose}
                  className={cn(
                    'rounded-full',
                    isDarkMode
                      ? 'text-white/70 hover:text-white hover:bg-white/10'
                      : 'text-[#3d2817] hover:text-[#241910] hover:bg-black/5',
                  )}
                  aria-label="Close goal and streak details"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {/* Segmented Tab Bar */}
            <div
              className={cn(
                'px-5 md:px-6 py-2.5 border-b flex items-center gap-2 shrink-0 font-sans overflow-x-auto',
                isDarkMode
                  ? 'bg-[#14110e] border-[#2e2822]'
                  : 'bg-[#f6f1e8] border-[#e2d9c9]',
              )}
            >
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeTab === 'overview'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm border border-[#e5dfd5]'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <BarChart3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Overview</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('calendar')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeTab === 'calendar'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm border border-[#e5dfd5]'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <CalendarDays className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Reading Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('timeline')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeTab === 'timeline'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm border border-[#e5dfd5]'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <Clock3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Reading Timeline</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sessions')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 tabular-nums cursor-pointer',
                  activeTab === 'sessions'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm border border-[#e5dfd5]'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <History className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  Session Log{sessionsCount > 0 ? ` (${sessionsCount})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('goal')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                  activeTab === 'goal'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white shadow-sm'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm border border-[#e5dfd5]'
                    : isDarkMode
                      ? 'text-[#9c9284] hover:text-white'
                      : 'text-[#5c5348] hover:text-[#241910]',
                )}
              >
                <Target className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Set Daily Goal</span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-6 font-sans">
              {activeTab === 'sessions' ? (
                <ReadingSessionLogView
                  uid={user?.uid}
                  isDarkMode={isDarkMode}
                  compact
                  onSelectNovel={
                    onSelectNovel
                      ? (novelId) => {
                          onClose();
                          onSelectNovel(novelId);
                        }
                      : undefined
                  }
                />
              ) : activeTab === 'timeline' ? (
                <ReadingTimeline
                  uid={user?.uid}
                  isDarkMode={isDarkMode}
                  novels={novels}
                  compact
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
              ) : activeTab === 'calendar' ? (
                <ReadingCalendarHeatmap
                  uid={user?.uid}
                  isDarkMode={isDarkMode}
                  goalType={goalSummary.goalType}
                  dailyDialogTarget={goalSummary.dailyDialogTarget}
                  dailyPageTarget={goalSummary.dailyPageTarget}
                  dailyWordTarget={goalSummary.dailyWordTarget}
                  dailyMinuteTarget={goalSummary.dailyMinuteTarget}
                  displayMetric={displayMetric}
                  onDisplayMetricChange={setDisplayMetric}
                  onSelectNovel={
                    onSelectNovel
                      ? (novelId) => {
                          onClose();
                          onSelectNovel(novelId);
                        }
                      : undefined
                  }
                />
              ) : activeTab === 'goal' ? (
                <form
                  onSubmit={handleSaveGoal}
                  className={cn(
                    'rounded-xl border p-5 space-y-5',
                    isDarkMode
                      ? 'bg-[#1f1b16] border-[#2e2822]'
                      : 'bg-[#decaa9] border-[#e5dfd5]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <h3 className="text-base font-serif font-semibold">
                        Set Daily Reading Goal
                      </h3>
                      <p
                        className={cn(
                          'text-xs',
                          isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                        )}
                      >
                        Current daily target:{' '}
                        <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                          {goalSummary.goalType === 'minutes'
                            ? formatHoursAndMinutes(goalSummary.dailyMinuteTarget)
                            : goalSummary.goalType === 'pages'
                              ? `${goalSummary.dailyPageTarget.toLocaleString()} ${goalSummary.dailyPageTarget === 1 ? 'page' : 'pages'}`
                              : `${goalSummary.dailyDialogTarget.toLocaleString()} ${goalSummary.dailyDialogTarget === 1 ? 'dialog' : 'dialogs'}`}
                        </strong>{' '}
                        / day
                      </p>
                    </div>
                    {savedNotice && (
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        Goal updated
                      </span>
                    )}
                  </div>

                  {/* Goal Metric Mode Toggle */}
                  <div className="space-y-3">
                    <div
                      className={cn(
                        'inline-flex flex-wrap items-center p-1 rounded-lg border gap-0.5',
                        isDarkMode
                          ? 'bg-[#120f0c] border-[#2e2822]'
                          : 'bg-[#f4f0e8] border-[#e2dad0]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGoalType('pages');
                          setDraftPageTarget(String(goalSummary.dailyPageTarget));
                          setIsDraftDirty(true);
                        }}
                        className={cn(
                          'px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                          draftGoalType === 'pages'
                            ? isDarkMode
                              ? 'bg-[#2a231c] text-white shadow-sm'
                              : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                            : isDarkMode
                              ? 'text-[#9c9284] hover:text-white'
                              : 'text-[#5c5348] hover:text-[#241910]',
                        )}
                      >
                        Pages per day
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGoalType('dialogs');
                          setDraftDialogTarget(String(goalSummary.dailyDialogTarget));
                          setIsDraftDirty(true);
                        }}
                        className={cn(
                          'px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                          draftGoalType === 'dialogs'
                            ? isDarkMode
                              ? 'bg-[#2a231c] text-white shadow-sm'
                              : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                            : isDarkMode
                              ? 'text-[#9c9284] hover:text-white'
                              : 'text-[#5c5348] hover:text-[#241910]',
                        )}
                      >
                        Dialogs per day
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGoalType('minutes');
                          setDraftHours(
                            String(Math.floor(goalSummary.dailyMinuteTarget / 60)),
                          );
                          setDraftMinutes(
                            String(goalSummary.dailyMinuteTarget % 60),
                          );
                          setIsDraftDirty(true);
                        }}
                        className={cn(
                          'px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                          draftGoalType === 'minutes'
                            ? isDarkMode
                              ? 'bg-[#2a231c] text-white shadow-sm'
                              : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                            : isDarkMode
                              ? 'text-[#9c9284] hover:text-white'
                              : 'text-[#5c5348] hover:text-[#241910]',
                        )}
                      >
                        Hours &amp; minutes per day
                      </button>
                    </div>

                    {/* Quick Presets */}
                    <div className="space-y-1.5">
                      <div
                        className={cn(
                          'text-xs font-medium',
                          isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                        )}
                      >
                        Quick presets
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {draftGoalType === 'dialogs'
                          ? [10, 25, 50, 100].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => handleSelectDialogPreset(preset)}
                                className={cn(
                                  'px-3 py-1.5 rounded-md text-xs font-medium border transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer',
                                  draftDialogTarget === String(preset)
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : isDarkMode
                                      ? 'bg-[#120f0c] border-[#2e2822] text-[#cfc7bc] hover:bg-[#241f1a]'
                                      : 'bg-[#decaa9] border-[#ddd5c8] text-[#332112] hover:bg-[#e6d7be]',
                                )}
                              >
                                {preset.toLocaleString()} dialogs
                              </button>
                            ))
                          : draftGoalType === 'pages'
                            ? [5, 10, 20, 40, 60].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => handleSelectPagePreset(preset)}
                                  className={cn(
                                    'px-3 py-1.5 rounded-md text-xs font-medium border transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer',
                                    draftPageTarget === String(preset)
                                      ? 'bg-amber-600 border-amber-600 text-white'
                                      : isDarkMode
                                        ? 'bg-[#120f0c] border-[#2e2822] text-[#cfc7bc] hover:bg-[#241f1a]'
                                        : 'bg-[#decaa9] border-[#ddd5c8] text-[#332112] hover:bg-[#e6d7be]',
                                  )}
                                >
                                  {preset.toLocaleString()} pages
                                </button>
                              ))
                            : [15, 30, 45, 60, 90, 120].map((presetMins) => {
                                const currentDraftMins =
                                  (parseInt(draftHours || '0', 10) || 0) * 60 +
                                  (parseInt(draftMinutes || '0', 10) || 0);
                                return (
                                  <button
                                    key={presetMins}
                                    type="button"
                                    onClick={() => handleSelectTimePreset(presetMins)}
                                    className={cn(
                                      'px-3 py-1.5 rounded-md text-xs font-medium border transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer',
                                      currentDraftMins === presetMins
                                        ? 'bg-amber-600 border-amber-600 text-white'
                                        : isDarkMode
                                          ? 'bg-[#120f0c] border-[#2e2822] text-[#cfc7bc] hover:bg-[#241f1a]'
                                          : 'bg-[#decaa9] border-[#ddd5c8] text-[#332112] hover:bg-[#e6d7be]',
                                    )}
                                  >
                                    {formatHoursAndMinutes(presetMins)}
                                  </button>
                                );
                              })}
                      </div>
                    </div>
                  </div>

                  {/* Custom Target Inputs */}
                  <div
                    className={cn(
                      'pt-4 border-t flex flex-wrap items-center justify-between gap-3',
                      isDarkMode ? 'border-[#2e2822]' : 'border-[#ece6dc]',
                    )}
                  >
                    {draftGoalType === 'minutes' ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={10}
                            value={draftHours}
                            onChange={(e) => {
                              setDraftHours(e.target.value);
                              setIsDraftDirty(true);
                            }}
                            aria-label="Daily reading target hours"
                            className={cn(
                              'w-16 h-9 text-xs tabular-nums',
                              isDarkMode
                                ? 'bg-[#120f0c] border-[#383027] text-white'
                                : 'bg-[#decaa9] border-[#dcd4c8]',
                            )}
                          />
                          <span
                            className={cn(
                              'text-xs font-medium whitespace-nowrap',
                              isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                            )}
                          >
                            hr
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={59}
                            value={draftMinutes}
                            onChange={(e) => {
                              setDraftMinutes(e.target.value);
                              setIsDraftDirty(true);
                            }}
                            aria-label="Daily reading target minutes"
                            className={cn(
                              'w-16 h-9 text-xs tabular-nums',
                              isDarkMode
                                ? 'bg-[#120f0c] border-[#383027] text-white'
                                : 'bg-[#decaa9] border-[#dcd4c8]',
                            )}
                          />
                          <span
                            className={cn(
                              'text-xs font-medium whitespace-nowrap',
                              isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                            )}
                          >
                            min / day
                          </span>
                        </div>
                        <span
                          className={cn(
                            'text-xs tabular-nums',
                            isDarkMode ? 'text-[#b8afa2]' : 'text-[#5c5348]',
                          )}
                        >
                          ({formatHoursAndMinutes(draftTimePreviewMinutes)})
                        </span>
                      </div>
                    ) : draftGoalType === 'pages' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={500}
                          value={draftPageTarget}
                          onChange={(e) => {
                            setDraftPageTarget(e.target.value);
                            setIsDraftDirty(true);
                          }}
                          aria-label="Daily reading page target"
                          className={cn(
                            'w-24 h-9 text-xs tabular-nums',
                            isDarkMode
                              ? 'bg-[#120f0c] border-[#383027] text-white'
                              : 'bg-[#decaa9] border-[#dcd4c8]',
                          )}
                        />
                        <span
                          className={cn(
                            'text-xs whitespace-nowrap',
                            isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                          )}
                        >
                          pages / day
                        </span>
                        <span
                          className={cn(
                            'text-xs tabular-nums',
                            isDarkMode ? 'text-[#b8afa2]' : 'text-[#5c5348]',
                          )}
                        >
                          (250 words/page · {(draftPagePreviewCount * WORDS_PER_PAGE).toLocaleString()} words)
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={5000}
                          value={draftDialogTarget}
                          onChange={(e) => {
                            setDraftDialogTarget(e.target.value);
                            setIsDraftDirty(true);
                          }}
                          aria-label="Daily reading dialog target"
                          className={cn(
                            'w-28 h-9 text-xs tabular-nums',
                            isDarkMode
                              ? 'bg-[#120f0c] border-[#383027] text-white'
                              : 'bg-[#decaa9] border-[#dcd4c8]',
                          )}
                        />
                        <span
                          className={cn(
                            'text-xs whitespace-nowrap',
                            isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                          )}
                        >
                          dialogs / day
                        </span>
                      </div>
                    )}

                    <Button
                      type="submit"
                      size="sm"
                      className="h-9 px-5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Save Goal
                    </Button>
                  </div>
                </form>
              ) : (
                /* Overview Tab: Daily Consistency or Cumulative Accumulation Chart */
                <div
                  className={cn(
                    'rounded-xl border p-4 space-y-3',
                    isDarkMode
                      ? 'bg-[#1f1b16] border-[#2e2822]'
                      : 'bg-[#decaa9] border-[#e5dfd5]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5">
                      {overviewChartMode === 'cumulative' ? (
                        <TrendingUp className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <BarChart3 className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <h3 className="text-sm font-semibold">
                        {overviewChartMode === 'cumulative'
                          ? 'Cumulative Reading Over Time'
                          : '30-Day Daily Reading Consistency'}
                      </h3>
                      <div
                        role="group"
                        aria-label="Chart view mode"
                        className={cn(
                          'inline-flex items-center p-0.5 rounded-lg border shrink-0',
                          isDarkMode
                            ? 'bg-[#120f0c] border-[#2e2822]'
                            : 'bg-[#f4f0e8] border-[#e2dad0]',
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={overviewChartMode === 'daily'}
                          onClick={() => setOverviewChartMode('daily')}
                          className={cn(
                            'px-2.5 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                            overviewChartMode === 'daily'
                              ? isDarkMode
                                ? 'bg-[#2a231c] text-white shadow-sm'
                                : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                              : isDarkMode
                                ? 'text-[#9c9284] hover:text-white'
                                : 'text-[#5c5348] hover:text-[#241910]',
                          )}
                        >
                          Daily
                        </button>
                        <button
                          type="button"
                          aria-pressed={overviewChartMode === 'cumulative'}
                          onClick={() => {
                            setOverviewChartMode('cumulative');
                            if (displayMetric === 'dialogs') {
                              setDisplayMetric('pages');
                            }
                          }}
                          className={cn(
                            'px-2.5 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                            overviewChartMode === 'cumulative'
                              ? isDarkMode
                                ? 'bg-[#2a231c] text-white shadow-sm'
                                : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                              : isDarkMode
                                ? 'text-[#9c9284] hover:text-white'
                                : 'text-[#5c5348] hover:text-[#241910]',
                          )}
                        >
                          Cumulative
                        </button>
                      </div>
                    </div>

                    {overviewChartMode === 'daily' && (
                    <div className="flex flex-wrap items-center gap-3">
                      <div
                        className={cn(
                          'flex items-center gap-2 text-xs tabular-nums',
                          isDarkMode ? 'text-[#b8afa2]' : 'text-[#5c5348]',
                        )}
                      >
                        {showGoalReferenceLine ? (
                          <>
                            <span
                              className="inline-block w-4 border-t-2 border-dashed border-emerald-500"
                              aria-hidden="true"
                            />
                            <span>
                              {goalReferenceLabel} / day
                              {!(
                                (displayMetric === 'dialogs' && goalSummary.goalType === 'dialogs') ||
                                (displayMetric === 'pages' && goalSummary.goalType === 'pages') ||
                                (displayMetric === 'time' && goalSummary.goalType === 'minutes')
                              ) && (
                                <span className="opacity-70">
                                  {' '}
                                  · Active goal:{' '}
                                  {goalSummary.goalType === 'minutes'
                                    ? 'Time'
                                    : goalSummary.goalType === 'pages'
                                      ? 'Pages'
                                      : 'Dialogs'}{' '}
                                  ({goalSummary.goalPercent}% today)
                                </span>
                              )}
                            </span>
                          </>
                        ) : displayMetric === 'dialogs' ? (
                          <span>
                            {total30DayDialogs.toLocaleString()}{' '}
                            {total30DayDialogs === 1 ? 'dialog' : 'dialogs'} in 30d
                          </span>
                        ) : displayMetric === 'pages' ? (
                          <span>
                            {formatPageCount(total30DayWordPages)}{' '}
                            {total30DayWordPages === 1 ? 'page' : 'pages'} in 30d
                          </span>
                        ) : (
                          <span>
                            {formatDayDuration(total30DaySeconds, 0)} in 30d
                          </span>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label="Chart metric"
                        className={cn(
                          'inline-flex items-center p-0.5 rounded-lg border shrink-0',
                          isDarkMode
                            ? 'bg-[#120f0c] border-[#2e2822]'
                            : 'bg-[#f4f0e8] border-[#e2dad0]',
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={displayMetric === 'pages'}
                          onClick={() => {
                            setDisplayMetric('pages');
                            setHoveredLegendNovelId(null);
                            setSuggestedGoalApplied(false);
                          }}
                          className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            displayMetric === 'pages'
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
                          aria-pressed={displayMetric === 'dialogs'}
                          onClick={() => {
                            setDisplayMetric('dialogs');
                            setHoveredLegendNovelId(null);
                            setSuggestedGoalApplied(false);
                          }}
                          className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            displayMetric === 'dialogs'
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
                          aria-pressed={displayMetric === 'time'}
                          onClick={() => {
                            setDisplayMetric('time');
                            setHoveredLegendNovelId(null);
                            setSuggestedGoalApplied(false);
                          }}
                          className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            displayMetric === 'time'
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
                    </div>
                    )}
                  </div>

                  {overviewChartMode === 'cumulative' ? (
                    <ReadingAccumulationChart
                      uid={user?.uid}
                      isDarkMode={isDarkMode}
                      metric={displayMetric === 'time' ? 'time' : 'pages'}
                      onMetricChange={(next: ReadingAccumulationMetric) =>
                        setDisplayMetric(next)
                      }
                      height={272}
                    />
                  ) : (
                    <>
                  {/* 30-day averages & one-click suggested goal bar */}
                  <div
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                      isDarkMode
                        ? 'bg-[#17130f] border-[#2e2822] text-[#b8afa2]'
                        : 'bg-[#d6bf9b] border-[#ebe4d8] text-[#5c5348]',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                      <span>
                        30d avg:{' '}
                        <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                          {displayMetric === 'time'
                            ? `${formatHoursAndMinutes(Math.round(chartAverages.overallAvg))}/day`
                            : displayMetric === 'pages'
                              ? `${formatPageCount(chartAverages.overallAvg)} ${Math.round(chartAverages.overallAvg) === 1 ? 'page' : 'pages'}/day`
                              : `${Math.round(chartAverages.overallAvg).toLocaleString()} dialogs/day`}
                        </strong>
                      </span>
                      {chartAverages.activeDays > 0 && (
                        <>
                          <span aria-hidden="true" className="opacity-40">·</span>
                          <span>
                            Active days ({chartAverages.activeDays}):{' '}
                            <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                              {displayMetric === 'time'
                                ? `${formatHoursAndMinutes(Math.round(chartAverages.activeAvg))}/day`
                                : displayMetric === 'pages'
                                  ? `${formatPageCount(chartAverages.activeAvg)} ${Math.round(chartAverages.activeAvg) === 1 ? 'page' : 'pages'}/day`
                                  : `${Math.round(chartAverages.activeAvg).toLocaleString()} dialogs/day`}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>

                    {chartAverages.suggested > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isGoalMatchingSuggested && !suggestedGoalApplied}
                        onClick={handleApplySuggestedGoal}
                        title="Updates your daily reading goal to a balanced target derived from your 30-day and active-day averages"
                        className={cn(
                          'h-7 px-2.5 text-[11px] font-semibold gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                          suggestedGoalApplied || isGoalMatchingSuggested
                            ? isDarkMode
                              ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                              : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : isDarkMode
                              ? 'bg-amber-950/40 border-amber-700/60 text-amber-200 hover:bg-amber-900/50 hover:text-white'
                              : 'bg-[#d5bb90] border-amber-300 text-amber-900 hover:bg-amber-100',
                        )}
                      >
                        {suggestedGoalApplied ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Goal updated to{' '}
                              {displayMetric === 'time'
                                ? `${formatHoursAndMinutes(chartAverages.suggested)}/day`
                                : displayMetric === 'pages'
                                  ? `${chartAverages.suggested.toLocaleString()} ${chartAverages.suggested === 1 ? 'page' : 'pages'}/day`
                                  : `${chartAverages.suggested.toLocaleString()} dialogs/day`}
                            </span>
                          </>
                        ) : isGoalMatchingSuggested ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Matches suggested (
                              {displayMetric === 'time'
                                ? `${formatHoursAndMinutes(chartAverages.suggested)}/day`
                                : displayMetric === 'pages'
                                  ? `${chartAverages.suggested.toLocaleString()} ${chartAverages.suggested === 1 ? 'page' : 'pages'}/day`
                                  : `${chartAverages.suggested.toLocaleString()}/day`}
                              )
                            </span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Set goal to{' '}
                              {displayMetric === 'time'
                                ? `${formatHoursAndMinutes(chartAverages.suggested)}/day`
                                : displayMetric === 'pages'
                                  ? `${chartAverages.suggested.toLocaleString()} ${chartAverages.suggested === 1 ? 'page' : 'pages'}/day`
                                  : `${chartAverages.suggested.toLocaleString()} dialogs/day`}
                            </span>
                          </>
                        )}
                      </Button>
                    )}
                  </div>

                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={stackedChartData}
                        margin={CHART_MARGIN}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke={isDarkMode ? '#2e2822' : '#ece6dc'}
                        />
                        <XAxis
                          dataKey="label"
                          tick={xAxisTick}
                          tickLine={false}
                          axisLine={xAxisLine}
                          interval={4}
                        />
                        <YAxis
                          allowDecimals={false}
                          width={displayMetric === 'time' ? 46 : 42}
                          domain={yAxisDomain}
                          tickFormatter={yAxisTickFormatter}
                          tick={xAxisTick}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          shared={false}
                          cursor={false}
                          isAnimationActive={false}
                          animationDuration={0}
                          wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                          content={chartTooltipContent}
                        />
                        {showGoalReferenceLine && (
                          <ReferenceLine
                            y={goalReferenceValue}
                            stroke={isDarkMode ? '#34d399' : '#059669'}
                            strokeDasharray="4 4"
                            strokeWidth={1.5}
                            ifOverflow="extendDomain"
                            label={refLineLabel}
                          />
                        )}

                        {activeBookSeries.map((book) => {
                          const dimmed =
                            hoveredLegendNovelId !== null &&
                            hoveredLegendNovelId !== book.novelId;
                          return (
                            <Bar
                              key={book.novelId}
                              dataKey={book.seriesKey}
                              name={book.novelTitle}
                              stackId="reading"
                              maxBarSize={16}
                              fill={book.barColor}
                              fillOpacity={dimmed ? 0.28 : 1}
                              activeBar={false}
                              isAnimationActive={false}
                            />
                          );
                        })}

                        {hasUnattributedSeries && (
                          <Bar
                            dataKey="book_other"
                            name="Other reading"
                            stackId="reading"
                            maxBarSize={16}
                            fill={unattributedColor}
                            activeBar={false}
                            isAnimationActive={false}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Book Color Legend (top 5 books, inline, unboxed) */}
                  {(activeBookSeries.length > 0 || hasUnattributedSeries) && (
                    <div
                      className={cn(
                        'pt-2.5 border-t flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs',
                        isDarkMode
                          ? 'border-[#2e2822] text-[#c7b9a5]'
                          : 'border-[#ece6dc] text-[#4a3f35]',
                      )}
                    >
                      {activeBookSeries.slice(0, 5).map((book) => (
                        <span
                          key={book.novelId}
                          onMouseEnter={() => setHoveredLegendNovelId(book.novelId)}
                          onMouseLeave={() => setHoveredLegendNovelId(null)}
                          className="inline-flex items-center gap-1.5 cursor-default"
                        >
                          <span
                            className={cn(
                              'w-2.5 h-2.5 rounded-[2px] shrink-0 inline-block',
                              isDarkMode &&
                                book.needsLightRingInDark &&
                                'ring-1 ring-white/25',
                            )}
                            style={{ backgroundColor: book.barColor }}
                          />
                          <span className="font-medium truncate max-w-[180px]">
                            {book.novelTitle}
                          </span>
                          <span
                            className={cn(
                              'tabular-nums text-[11px]',
                              isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]',
                            )}
                          >
                            {displayMetric === 'dialogs'
                              ? `${book.totalDialogs.toLocaleString()} ${book.totalDialogs === 1 ? 'dialog' : 'dialogs'}`
                              : displayMetric === 'pages'
                                ? `${formatPageCount(book.totalWordPages)} ${book.totalWordPages === 1 ? 'page' : 'pages'}`
                                : formatDayDuration(book.totalSeconds, 0)}
                          </span>
                        </span>
                      ))}
                      {activeBookSeries.length === 0 && hasUnattributedSeries && (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] shrink-0 inline-block"
                            style={{ backgroundColor: unattributedColor }}
                          />
                          <span className="font-medium">Other reading</span>
                        </span>
                      )}
                    </div>
                  )}
                    </>
                  )}
                </div>
              )}
            </div>
    </div>
  );

  if (anchorEl) {
    return (
      <AnimatePresence>
        {isOpen && (
          <AnchoredDropdownPortal
            isOpen={isOpen}
            anchorEl={anchorEl}
            onClose={onClose}
            preferredWidth={820}
            align={anchorAlign}
            maxHeightPx={720}
            isMaximized={isMaximized}
            ariaLabel="Reading Goal and Streak Details"
          >
            {shellContent}
          </AnchoredDropdownPortal>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            'fixed inset-0 z-50 flex items-center justify-center modal-safe-backdrop',
            isMaximized && 'modal-maximized-backdrop',
          )}
          role="dialog"
          aria-modal="true"
          aria-label="Reading Goal and Streak Details"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className={cn(
              'relative w-full max-w-3xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col min-h-0',
              isMaximized && 'modal-maximized-panel',
            )}
          >
            {shellContent}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
