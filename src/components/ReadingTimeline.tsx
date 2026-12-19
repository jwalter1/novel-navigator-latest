import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  ArrowDownUp,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Clock,
  Flame,
  History,
  Loader2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '@/lib/utils';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveBackendUrl } from '../lib/platform';
import { resolveCoverThumbnail } from '../lib/resolutionUtils';
import { getNovelData } from '../data/bookData';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { getDynamicCatalogRecord } from '../lib/dynamicCatalog';
import { Chapter, NovelMetadata } from '../types';
import { SearchableBookDropdown } from './SearchableBookDropdown';
import {
  getBookCompletion,
  getChapterCompletion,
  getProgress,
  subscribeToProgress,
} from '../services/progressService';
import {
  getReadingSessions,
  MIN_SAVED_SESSION_SECONDS,
  ReadingSessionRecord,
  subscribeToReadingSessions,
  syncReadingSessionsFromCloud,
} from '../services/readingSessionsService';
import {
  formatHoursAndMinutes,
  formatPageCount,
  getLocalDateKey,
  shiftLocalDateKey,
  wordsToPages,
} from '../services/readingStatsService';
import { formatSessionDuration } from './ReadingSessionSummaryModal';

export interface ReadingTimelineProps {
  uid?: string | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  activeNovelId?: string | null;
  activeNovelTitle?: string;
  onSelectNovel?: (novelId: string) => void;
  onSelectSession?: (session: ReadingSessionRecord) => void;
  compact?: boolean;
  initialScope?: 'all' | 'current';
  timelinesOnly?: boolean;
}

type TimelineRange = '7d' | '30d' | '90d' | 'all';
type SortOrder = 'newest' | 'oldest';

const TIMELINE_CHART_MARGIN = { top: 8, right: 6, left: -16, bottom: 0 };
const TIMELINE_TOOLTIP_ESCAPE = { x: true, y: true };
const TIMELINE_TOOLTIP_WRAPPER_STYLE: React.CSSProperties = {
  pointerEvents: 'none',
  zIndex: 95,
};

interface BookColorInfo {
  novelId: string;
  novelTitle: string;
  cardColor: string;
  barColor: string;
  needsLightRingInDark: boolean;
}

interface DayBookBreakdown {
  novelId: string;
  novelTitle: string;
  seconds: number;
  minutes: number;
  barColor: string;
  cardColor: string;
  needsLightRingInDark: boolean;
  chapterProgress: string;
  completionSummary: string | null;
  sessionCount: number;
}

interface DayChartPoint {
  dateKey: string;
  shortLabel: string;
  fullDateLabel: string;
  minutes: number;
  totalSeconds: number;
  wordsRead: number;
  passagesRead: number;
  sessionCount: number;
  bookBreakdowns: DayBookBreakdown[];
  [bookSeriesKey: string]: unknown;
}

interface SessionBarTooltipData {
  id: string;
  novelTitle: string;
  novelAuthor?: string;
  coverImage?: string;
  cardColor: string;
  barColor: string;
  needsLightRingInDark: boolean;
  chapterProgress: string;
  completionSummary: string | null;
  durationSeconds: number;
  clockRange: string;
  wordsRead: number;
  centerPct: number;
}

interface DayGroup {
  dateKey: string;
  heading: string;
  subHeading: string;
  totalSeconds: number;
  totalWords: number;
  totalPassages: number;
  primaryColor: string;
  sessions: ReadingSessionRecord[];
  segments: Array<{
    id: string;
    novelId: string;
    session: ReadingSessionRecord;
    x: number;
    width: number;
    novelTitle: string;
    durationSeconds: number;
    color: string;
    tooltip: SessionBarTooltipData;
  }>;
}

const FALLBACK_BOOK_PALETTE = [
  '#b45309',
  '#1d4ed8',
  '#0f766e',
  '#be123c',
  '#6d28d9',
  '#047857',
  '#c2410c',
  '#0369a1',
];

function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned[0] + cleaned[0], 16),
      g: parseInt(cleaned[1] + cleaned[1], 16),
      b: parseInt(cleaned[2] + cleaned[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  return null;
}

function getRelativeLuminance(r: number, g: number, b: number): number {
  const channel = (v: number) => {
    const srgb = v / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function mixHexWithWhite(
  r: number,
  g: number,
  b: number,
  ratio: number,
): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r + (255 - r) * ratio)}${toHex(g + (255 - g) * ratio)}${toHex(b + (255 - b) * ratio)}`;
}

function mixHexWithBlack(
  r: number,
  g: number,
  b: number,
  ratio: number,
): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r * (1 - ratio))}${toHex(g * (1 - ratio))}${toHex(b * (1 - ratio))}`;
}

export function hashFallbackColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BOOK_PALETTE[hash % FALLBACK_BOOK_PALETTE.length];
}

export function computeDisplayBookColor(
  cardHex: string,
  isDarkMode: boolean,
): { barColor: string; needsLightRingInDark: boolean } {
  const rgb = parseHexColor(cardHex);
  if (!rgb) {
    return { barColor: cardHex, needsLightRingInDark: false };
  }
  const lum = getRelativeLuminance(rgb.r, rgb.g, rgb.b);
  if (isDarkMode) {
    // Lift very dark book card colors (e.g. 1984 #1f2937, Hamlet #4c1d95, Crime & Punishment #7f1d1d)
    // so bars & ribbons stay crisp against #171310 / #1b1713 dark surfaces while keeping the book hue.
    if (lum < 0.035) {
      return {
        barColor: mixHexWithWhite(rgb.r, rgb.g, rgb.b, 0.36),
        needsLightRingInDark: true,
      };
    }
    if (lum < 0.085) {
      return {
        barColor: mixHexWithWhite(rgb.r, rgb.g, rgb.b, 0.22),
        needsLightRingInDark: true,
      };
    }
    return { barColor: cardHex, needsLightRingInDark: false };
  }

  // In light mode, gently deepen very bright accent colors so thin bars remain sharp on alabaster paper.
  if (lum > 0.45) {
    return {
      barColor: mixHexWithBlack(rgb.r, rgb.g, rgb.b, 0.16),
      needsLightRingInDark: false,
    };
  }
  return { barColor: cardHex, needsLightRingInDark: false };
}

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function getDayWindowBounds(dateKey: string): { startMs: number; endMs: number } {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  const startMs = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
  return { startMs, endMs: startMs + 86_400_000 };
}

function formatDayHeading(dateKey: string, todayKey: string): {
  primary: string;
  secondary: string;
} {
  const date = parseDateKeyLocal(dateKey);
  const full = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });

  if (dateKey === todayKey) {
    return { primary: 'Today', secondary: full };
  }
  if (dateKey === shiftLocalDateKey(todayKey, -1)) {
    return { primary: 'Yesterday', secondary: full };
  }
  return {
    primary: date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    }),
    secondary: date.toLocaleDateString(undefined, { weekday: 'long' }),
  };
}

function formatShortAxisDate(dateKey: string): string {
  const date = parseDateKeyLocal(dateKey);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function formatFullTooltipDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return `Today · ${formatShortAxisDate(dateKey)}`;
  if (dateKey === shiftLocalDateKey(todayKey, -1)) {
    return `Yesterday · ${formatShortAxisDate(dateKey)}`;
  }
  return parseDateKeyLocal(dateKey).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatClockRange(startedAt: number, endedAt: number): string {
  const fmt: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  };
  const start = new Date(startedAt).toLocaleTimeString(undefined, fmt);
  const end = new Date(endedAt).toLocaleTimeString(undefined, fmt);
  return start === end ? end : `${start} – ${end}`;
}

function formatYAxisMinutes(minutes: number): string {
  return formatHoursAndMinutes(minutes);
}

function computeReadingPaceWpm(session: ReadingSessionRecord): number | null {
  if (session.wordsRead <= 0 || session.durationSeconds < 15) return null;
  const wpm = Math.round((session.wordsRead / session.durationSeconds) * 60);
  if (wpm < 20 || wpm > 1200) return null;
  return wpm;
}

function TooltipBookCover({
  coverImage,
  title,
  cardColor,
  isDarkMode = true,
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
          'w-9 h-12 rounded-[3px] overflow-hidden shrink-0 border shadow-sm',
          isDarkMode
            ? 'border-[#3a3026] bg-[#120f0c]'
            : 'border-[#9b7d53] bg-[#d0ba97]',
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
        'w-9 h-12 rounded-[3px] shrink-0 border flex items-center justify-center shadow-sm',
        isDarkMode ? 'border-white/15' : 'border-black/10',
      )}
      style={{ backgroundColor: cardColor }}
      aria-hidden="true"
    >
      <BookOpen className="w-4 h-4 text-white/90" />
    </div>
  );
}

function BarHoverTooltip({
  data,
  isDarkMode = true,
  align = 'center',
  placement = 'top',
}: {
  data: SessionBarTooltipData;
  isDarkMode?: boolean;
  align?: 'left' | 'center' | 'right';
  placement?: 'top' | 'bottom';
}) {
  return (
    <div
      role="tooltip"
      className={cn(
        'pointer-events-none absolute z-[95] border px-3 py-2.5 shadow-xl text-xs font-sans w-72 sm:w-80 rounded-lg',
        placement === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2',
        align === 'left'
          ? 'left-0'
          : align === 'right'
            ? 'right-0'
            : 'left-1/2 -translate-x-1/2',
        isDarkMode
          ? 'bg-[#191511] border-[#3a3026] text-[#ece6dd]'
          : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]',
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 mb-2">
        <TooltipBookCover
          key={data.id}
          coverImage={data.coverImage}
          title={data.novelTitle}
          cardColor={data.cardColor}
          isDarkMode={isDarkMode}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
              <rect
                x={0.5}
                y={0.5}
                width={9}
                height={9}
                rx={1}
                fill={data.cardColor}
                stroke={
                  isDarkMode && data.needsLightRingInDark
                    ? 'rgba(255,255,255,0.32)'
                    : 'rgba(0,0,0,0.12)'
                }
                strokeWidth={1}
              />
            </svg>
            <span className="font-serif font-bold text-sm leading-tight truncate">
              {data.novelTitle}
            </span>
          </div>
          {data.novelAuthor && (
            <div
              className={cn(
                'text-[11px] truncate',
                isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
              )}
            >
              {data.novelAuthor}
            </div>
          )}
          <div
            className={cn(
              'text-[11px] tabular-nums',
              isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
            )}
          >
            {data.clockRange}
          </div>
        </div>
      </div>

      <div className="space-y-1 tabular-nums">
        <div className="flex items-baseline justify-between gap-3">
          <span className={cn('shrink-0', isDarkMode ? 'text-[#b5a48e]' : 'text-[#5e5040]')}>
            Chapter progress
          </span>
          <span className="font-medium text-right truncate">
            {data.chapterProgress}
          </span>
        </div>
        {data.completionSummary && (
          <div className="flex items-baseline justify-between gap-3 text-[11px]">
            <span className={cn('shrink-0', isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]')}>
              Completion
            </span>
            <span className={isDarkMode ? 'text-[#d4c5b0]' : 'text-[#3d342a]'}>
              {data.completionSummary}
            </span>
          </div>
        )}
        <div
          className={cn(
            'pt-1 mt-1 border-t flex items-baseline justify-between gap-3',
            isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
          )}
        >
          <span className={cn('shrink-0', isDarkMode ? 'text-[#b5a48e]' : 'text-[#5e5040]')}>
            Session duration
          </span>
          <span className="font-semibold">
            {formatSessionDuration(data.durationSeconds)} ·{' '}
            {formatPageCount(wordsToPages(data.wordsRead))}{' '}
            {wordsToPages(data.wordsRead) === 1 ? 'page' : 'pages'}
          </span>
        </div>
      </div>
    </div>
  );
}

function TimelineChartTooltip({
  active,
  payload,
  isDarkMode = true,
  seriesToNovelId,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string | number; payload: DayChartPoint }>;
  isDarkMode?: boolean;
  seriesToNovelId: Map<string, string>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const hoveredEntry = payload[0];
  const point = hoveredEntry?.payload;
  if (!point) return null;

  const hoveredDataKey =
    typeof hoveredEntry?.dataKey === 'string' ? hoveredEntry.dataKey : undefined;
  const hoveredNovelId = hoveredDataKey
    ? seriesToNovelId.get(hoveredDataKey) ?? null
    : null;
  const activeBook =
    (hoveredNovelId
      ? point.bookBreakdowns.find((b) => b.novelId === hoveredNovelId)
      : undefined) ?? point.bookBreakdowns[0];

  return (
    <div
      className={cn(
        'border px-3 py-2.5 shadow-lg text-xs font-sans w-[260px]',
        isDarkMode
          ? 'bg-[#191511] border-[#3a3026] text-[#ece6dd]'
          : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109]',
      )}
    >
      <div className="font-serif font-bold text-sm leading-tight mb-1.5">
        {point.fullDateLabel}
      </div>
      {point.sessionCount === 0 || !activeBook ? (
        <div
          className={cn(
            'text-[11px]',
            isDarkMode ? 'text-[#9c8f7d]' : 'text-[#6e5f4d]',
          )}
        >
          No sessions recorded
        </div>
      ) : (
        <div className="space-y-1.5 tabular-nums text-[11px]">
          <div className="flex items-center justify-between gap-2.5">
            <span className="inline-flex items-center gap-1.5 min-w-0 font-semibold text-xs">
              <svg
                viewBox="0 0 8 8"
                className="w-2 h-2 shrink-0"
                aria-hidden="true"
              >
                <rect
                  width={8}
                  height={8}
                  rx={1}
                  fill={activeBook.cardColor}
                  stroke={
                    isDarkMode && activeBook.needsLightRingInDark
                      ? 'rgba(255,255,255,0.32)'
                      : 'none'
                  }
                  strokeWidth={1}
                />
              </svg>
              <span className="truncate">{activeBook.novelTitle}</span>
            </span>
            <span
              className={cn(
                'shrink-0 font-semibold',
                isDarkMode ? 'text-[#f3ede4]' : 'text-[#1b1109]',
              )}
            >
              {formatSessionDuration(activeBook.seconds)}
            </span>
          </div>
          <div
            className={cn(
              'flex items-baseline justify-between gap-2',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#5e5040]',
            )}
          >
            <span className="truncate">{activeBook.chapterProgress}</span>
            {activeBook.completionSummary && (
              <span className="shrink-0 text-[10px]">
                {activeBook.completionSummary}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export const ReadingTimeline: React.FC<ReadingTimelineProps> = ({
  uid,
  isDarkMode = true,
  novels,
  activeNovelId = null,
  activeNovelTitle,
  onSelectNovel,
  onSelectSession,
  compact = false,
  initialScope = 'all',
  timelinesOnly = false,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const { t, languageMeta } = useLanguage();
  const [versionTick, setVersionTick] = useState(0);
  const [progressTick, setProgressTick] = useState(0);
  const [chaptersByKey, setChaptersByKey] = useState<Record<string, Chapter[]>>({});
  const attemptedChapterLoadsRef = useRef<Set<string>>(new Set());
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [range, setRange] = useState<TimelineRange>('30d');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'current'>(() =>
    activeNovelId && initialScope === 'current' ? 'current' : 'all',
  );
  const [selectedBookFilter, setSelectedBookFilter] = useState<string>('all');
  const [focusedDateKey, setFocusedDateKey] = useState<string | null>(null);
  const [hoveredBarKey, setHoveredBarKey] = useState<string | null>(null);
  const [expandedDayKeys, setExpandedDayKeys] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    setScopeFilter(activeNovelId && initialScope === 'current' ? 'current' : 'all');
  }, [activeNovelId, initialScope]);

  useEffect(() => {
    return subscribeToProgress(() => {
      setProgressTick((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    setVersionTick((v) => v + 1);
    const unsub = subscribeToReadingSessions(() => {
      setVersionTick((v) => v + 1);
    });

    let active = true;
    if (uid) {
      setIsSyncingCloud(true);
      void syncReadingSessionsFromCloud(uid)
        .catch(() => undefined)
        .finally(() => {
          if (active) setIsSyncingCloud(false);
        });
    } else {
      setIsSyncingCloud(false);
    }

    return () => {
      active = false;
      unsub();
    };
  }, [uid]);

  useEffect(() => {
    if (!activeNovelId && scopeFilter === 'current') {
      setScopeFilter('all');
    }
  }, [activeNovelId, scopeFilter]);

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

  const novelCardColorsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const [id, meta] of novelMetaById.entries()) {
      if (meta.accentColor) {
        map.set(id, meta.accentColor);
      }
    }
    return map;
  }, [novelMetaById]);

  const getBookColor = React.useCallback(
    (novelId: string, novelTitle: string): BookColorInfo => {
      const cardColor =
        novelCardColorsById.get(novelId) || hashFallbackColor(novelId);
      const { barColor, needsLightRingInDark } = computeDisplayBookColor(
        cardColor,
        isDarkMode,
      );
      return {
        novelId,
        novelTitle,
        cardColor,
        barColor,
        needsLightRingInDark,
      };
    },
    [novelCardColorsById, isDarkMode],
  );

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

  // Lazily load chapter lists for any (novelId, version) present in sessions so tooltips show live chapter progress
  useEffect(() => {
    let active = true;
    const missingPairs: Array<{ novelId: string; version: 'abridged' | 'unabridged'; key: string }> = [];

    for (const s of allSessions) {
      const key = `${s.novelId}:${s.version}`;
      if (!attemptedChapterLoadsRef.current.has(key) && !chaptersByKey[key]) {
        attemptedChapterLoadsRef.current.add(key);
        missingPairs.push({ novelId: s.novelId, version: s.version, key });
      }
    }

    if (missingPairs.length === 0) return;

    void (async () => {
      const loaded: Record<string, Chapter[]> = {};
      await Promise.all(
        missingPairs.map(async (pair) => {
          try {
            const data = await getNovelData(pair.novelId, pair.version);
            if (data?.chapters) {
              loaded[pair.key] = data.chapters;
            }
          } catch {
            // Ignore optional chapter metadata errors
          }
        }),
      );
      if (active && Object.keys(loaded).length > 0) {
        setChaptersByKey((prev) => ({ ...prev, ...loaded }));
      }
    })();

    return () => {
      active = false;
    };
  }, [allSessions]);

  const resolveChapterProgress = React.useCallback(
    (session: ReadingSessionRecord): {
      chapterProgress: string;
      completionSummary: string | null;
    } => {
      const cacheKey = `${session.novelId}:${session.version}`;
      const chapters = chaptersByKey[cacheKey];
      const progress = getProgress(session.novelId, session.version);

      let matchedChapterIndex = -1;
      if (chapters && chapters.length > 0) {
        if (session.chapterTitle) {
          const target = session.chapterTitle.trim().toLowerCase();
          matchedChapterIndex = chapters.findIndex(
            (ch) => ch.title.trim().toLowerCase() === target,
          );
          if (matchedChapterIndex === -1) {
            matchedChapterIndex = chapters.findIndex(
              (ch) =>
                ch.title.trim().toLowerCase().includes(target) ||
                target.includes(ch.title.trim().toLowerCase()),
            );
          }
        }
        if (
          matchedChapterIndex === -1 &&
          progress.lastPosition &&
          progress.lastPosition.chapterIndex >= 0 &&
          progress.lastPosition.chapterIndex < chapters.length
        ) {
          matchedChapterIndex = progress.lastPosition.chapterIndex;
        }
      }

      const chapterTitle =
        session.chapterTitle ||
        (matchedChapterIndex >= 0 && chapters
          ? chapters[matchedChapterIndex]?.title
          : undefined);

      let chapterProgress: string;
      if (chapters && matchedChapterIndex >= 0) {
        chapterProgress = chapterTitle
          ? `Ch. ${matchedChapterIndex + 1}/${chapters.length} · ${chapterTitle}`
          : `Chapter ${matchedChapterIndex + 1} of ${chapters.length}`;
      } else if (chapterTitle) {
        chapterProgress = session.sceneTitle
          ? `${chapterTitle} · ${session.sceneTitle}`
          : chapterTitle;
      } else if (session.sceneTitle) {
        chapterProgress = session.sceneTitle;
      } else {
        chapterProgress = `${session.passagesRead.toLocaleString()} ${session.passagesRead === 1 ? 'passage' : 'passages'} read`;
      }

      let completionSummary: string | null = null;
      if (chapters && chapters.length > 0) {
        const bookPct = getBookCompletion(
          session.novelId,
          chapters,
          session.version,
        );
        if (matchedChapterIndex >= 0) {
          const chPct = getChapterCompletion(
            session.novelId,
            matchedChapterIndex,
            chapters,
            session.version,
          );
          completionSummary = `${chPct}% chapter · ${bookPct}% book`;
        } else if (bookPct > 0) {
          completionSummary = `${bookPct}% book`;
        }
      }

      return { chapterProgress, completionSummary };
    },
    [chaptersByKey, progressTick],
  );

  const distinctNovels = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allSessions) {
      if (!map.has(s.novelId)) {
        map.set(s.novelId, s.novelTitle);
      }
    }
    return Array.from(map.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [allSessions]);

  useEffect(() => {
    if (
      selectedBookFilter !== 'all' &&
      !distinctNovels.some((b) => b.id === selectedBookFilter)
    ) {
      setSelectedBookFilter('all');
    }
  }, [selectedBookFilter, distinctNovels]);

  const bookFilteredSessions = useMemo(() => {
    if (activeNovelId && scopeFilter === 'current') {
      return allSessions.filter((s) => s.novelId === activeNovelId);
    }
    if (selectedBookFilter !== 'all') {
      return allSessions.filter((s) => s.novelId === selectedBookFilter);
    }
    return allSessions;
  }, [allSessions, activeNovelId, scopeFilter, selectedBookFilter]);

  const todayKey = getLocalDateKey();

  const rangeStartDateKey = useMemo(() => {
    if (range === '7d') return shiftLocalDateKey(todayKey, -6);
    if (range === '30d') return shiftLocalDateKey(todayKey, -29);
    if (range === '90d') return shiftLocalDateKey(todayKey, -89);
    return null;
  }, [range, todayKey]);

  const rangeSessions = useMemo(() => {
    if (!rangeStartDateKey) return bookFilteredSessions;
    return bookFilteredSessions.filter(
      (s) => getLocalDateKey(new Date(s.endedAt)) >= rangeStartDateKey,
    );
  }, [bookFilteredSessions, rangeStartDateKey]);

  useEffect(() => {
    if (!focusedDateKey) return;
    if (rangeStartDateKey && focusedDateKey < rangeStartDateKey) {
      setFocusedDateKey(null);
    }
  }, [focusedDateKey, rangeStartDateKey]);

  // Distinct books appearing in the active date window (ordered by total reading duration desc)
  const activeBooksInRange = useMemo(() => {
    const agg = new Map<
      string,
      { novelId: string; novelTitle: string; totalSeconds: number }
    >();
    for (const s of rangeSessions) {
      const existing = agg.get(s.novelId);
      if (existing) {
        existing.totalSeconds += s.durationSeconds;
      } else {
        agg.set(s.novelId, {
          novelId: s.novelId,
          novelTitle: s.novelTitle,
          totalSeconds: s.durationSeconds,
        });
      }
    }
    return Array.from(agg.values())
      .sort((a, b) => b.totalSeconds - a.totalSeconds)
      .map((item, idx) => ({
        ...item,
        seriesKey: `book_${idx}`,
        color: getBookColor(item.novelId, item.novelTitle),
      }));
  }, [rangeSessions, getBookColor]);

  const seriesToNovelId = useMemo(() => {
    const map = new Map<string, string>();
    for (const book of activeBooksInRange) {
      map.set(book.seriesKey, book.novelId);
    }
    return map;
  }, [activeBooksInRange]);

  // Aggregate sessions by local calendar date
  const daySummaryMap = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        totalSeconds: number;
        wordsRead: number;
        passagesRead: number;
        sessions: ReadingSessionRecord[];
        secondsByBook: Map<
          string,
          {
            title: string;
            seconds: number;
            sessionCount: number;
            latestSession: ReadingSessionRecord;
          }
        >;
      }
    >();

    for (const session of rangeSessions) {
      const dateKey = getLocalDateKey(new Date(session.endedAt));
      let entry = map.get(dateKey);
      if (!entry) {
        entry = {
          dateKey,
          totalSeconds: 0,
          wordsRead: 0,
          passagesRead: 0,
          sessions: [],
          secondsByBook: new Map(),
        };
        map.set(dateKey, entry);
      }
      entry.totalSeconds += session.durationSeconds;
      entry.wordsRead += session.wordsRead;
      entry.passagesRead += session.passagesRead;
      entry.sessions.push(session);

      const prevBook = entry.secondsByBook.get(session.novelId);
      if (prevBook) {
        prevBook.seconds += session.durationSeconds;
        prevBook.sessionCount += 1;
        if (session.endedAt >= prevBook.latestSession.endedAt) {
          prevBook.latestSession = session;
        }
      } else {
        entry.secondsByBook.set(session.novelId, {
          title: session.novelTitle,
          seconds: session.durationSeconds,
          sessionCount: 1,
          latestSession: session,
        });
      }
    }

    return map;
  }, [rangeSessions]);

  // Build stacked chart data by date & book (oldest -> newest left-to-right)
  const { chartPoints, isShowingActiveDatesOnly } = useMemo(() => {
    const dateKeys: string[] = [];
    let activeDatesOnly = false;

    if (range !== 'all' && rangeStartDateKey) {
      const span = range === '7d' ? 7 : range === '30d' ? 30 : 90;
      for (let i = 0; i < span; i++) {
        dateKeys.push(shiftLocalDateKey(rangeStartDateKey, i));
      }
    } else if (daySummaryMap.size > 0) {
      const sortedActiveKeys = Array.from(daySummaryMap.keys()).sort();
      const firstKey = sortedActiveKeys[0];
      const firstDate = parseDateKeyLocal(firstKey);
      const todayDate = parseDateKeyLocal(todayKey);
      const dayDiff = Math.round(
        (todayDate.getTime() - firstDate.getTime()) / 86_400_000,
      );
      if (dayDiff >= 0 && dayDiff <= 90) {
        for (let i = 0; i <= dayDiff; i++) {
          dateKeys.push(shiftLocalDateKey(firstKey, i));
        }
      } else {
        activeDatesOnly = true;
        dateKeys.push(...sortedActiveKeys);
      }
    }

    const points: DayChartPoint[] = dateKeys.map((dateKey) => {
      const summary = daySummaryMap.get(dateKey);
      const totalSeconds = summary?.totalSeconds ?? 0;

      const bookBreakdowns: DayBookBreakdown[] = [];
      const point: DayChartPoint = {
        dateKey,
        shortLabel: formatShortAxisDate(dateKey),
        fullDateLabel: formatFullTooltipDate(dateKey, todayKey),
        minutes: Number((totalSeconds / 60).toFixed(1)),
        totalSeconds,
        wordsRead: summary?.wordsRead ?? 0,
        passagesRead: summary?.passagesRead ?? 0,
        sessionCount: summary?.sessions.length ?? 0,
        bookBreakdowns,
      };

      for (const book of activeBooksInRange) {
        const entry = summary?.secondsByBook.get(book.novelId);
        const bookSeconds = entry?.seconds ?? 0;
        const bookMinutes = Number((bookSeconds / 60).toFixed(2));
        point[book.seriesKey] = bookMinutes;
        if (entry && bookSeconds > 0) {
          const prog = resolveChapterProgress(entry.latestSession);
          bookBreakdowns.push({
            novelId: book.novelId,
            novelTitle: book.novelTitle,
            seconds: bookSeconds,
            minutes: bookMinutes,
            barColor: book.color.barColor,
            cardColor: book.color.cardColor,
            needsLightRingInDark: book.color.needsLightRingInDark,
            chapterProgress: prog.chapterProgress,
            completionSummary: prog.completionSummary,
            sessionCount: entry.sessionCount,
          });
        }
      }

      bookBreakdowns.sort((a, b) => b.seconds - a.seconds);

      return point;
    });

    return { chartPoints: points, isShowingActiveDatesOnly: activeDatesOnly };
  }, [
    range,
    rangeStartDateKey,
    daySummaryMap,
    todayKey,
    activeBooksInRange,
    resolveChapterProgress,
  ]);

  const timelineGroups = useMemo<DayGroup[]>(() => {
    const keys = Array.from(daySummaryMap.keys()).sort((a, b) =>
      sortOrder === 'newest' ? b.localeCompare(a) : a.localeCompare(b),
    );

    const visibleKeys =
      focusedDateKey && daySummaryMap.has(focusedDateKey)
        ? [focusedDateKey]
        : keys;

    return visibleKeys.map((dateKey) => {
      const summary = daySummaryMap.get(dateKey)!;
      const sortedSessions = [...summary.sessions].sort((a, b) =>
        sortOrder === 'newest' ? b.endedAt - a.endedAt : a.endedAt - b.endedAt,
      );
      const heading = formatDayHeading(dateKey, todayKey);
      const { startMs, endMs } = getDayWindowBounds(dateKey);
      const daySpan = Math.max(1, endMs - startMs);

      let topBookId = sortedSessions[0]?.novelId || '';
      let topBookTitle = sortedSessions[0]?.novelTitle || '';
      let topBookSeconds = -1;
      for (const [bId, bStats] of summary.secondsByBook.entries()) {
        if (bStats.seconds > topBookSeconds) {
          topBookSeconds = bStats.seconds;
          topBookId = bId;
          topBookTitle = bStats.title;
        }
      }
      const primaryColor = getBookColor(topBookId, topBookTitle).barColor;

      const segments = sortedSessions.map((s) => {
        const clampedStart = Math.max(startMs, Math.min(endMs, s.startedAt));
        const clampedEnd = Math.max(clampedStart, Math.min(endMs, s.endedAt));
        const x = ((clampedStart - startMs) / daySpan) * 240;
        const rawWidth = ((clampedEnd - clampedStart) / daySpan) * 240;
        const width = Math.max(3, Math.min(240 - x, rawWidth));
        const colorInfo = getBookColor(s.novelId, s.novelTitle);
        const prog = resolveChapterProgress(s);
        const centerPct = ((x + width / 2) / 240) * 100;

        return {
          id: s.id,
          novelId: s.novelId,
          session: s,
          x,
          width,
          novelTitle: s.novelTitle,
          durationSeconds: s.durationSeconds,
          color: colorInfo.barColor,
          tooltip: {
            id: `ribbon:${s.id}`,
            novelTitle: s.novelTitle,
            novelAuthor: s.novelAuthor || novelMetaById.get(s.novelId)?.author,
            coverImage: novelMetaById.get(s.novelId)?.coverImage,
            cardColor: colorInfo.cardColor,
            barColor: colorInfo.barColor,
            needsLightRingInDark: colorInfo.needsLightRingInDark,
            chapterProgress: prog.chapterProgress,
            completionSummary: prog.completionSummary,
            durationSeconds: s.durationSeconds,
            clockRange: formatClockRange(s.startedAt, s.endedAt),
            wordsRead: s.wordsRead,
            centerPct,
          },
        };
      });

      return {
        dateKey,
        heading: heading.primary,
        subHeading: heading.secondary,
        totalSeconds: summary.totalSeconds,
        totalWords: summary.wordsRead,
        totalPassages: summary.passagesRead,
        primaryColor,
        sessions: sortedSessions,
        segments,
      };
    });
  }, [
    daySummaryMap,
    sortOrder,
    focusedDateKey,
    todayKey,
    getBookColor,
    resolveChapterProgress,
    novelMetaById,
  ]);

  const totals = useMemo(() => {
    let totalSeconds = 0;
    let totalWords = 0;
    let longestSessionSeconds = 0;
    const books = new Set<string>();

    for (const s of rangeSessions) {
      totalSeconds += s.durationSeconds;
      totalWords += s.wordsRead;
      if (s.durationSeconds > longestSessionSeconds) {
        longestSessionSeconds = s.durationSeconds;
      }
      books.add(s.novelId);
    }

    const activeDays = daySummaryMap.size;
    const sessionsCount = rangeSessions.length;

    return {
      totalSeconds,
      totalWords,
      sessionsCount,
      activeDays,
      booksCount: books.size,
      longestSessionSeconds,
      avgPerSessionSeconds:
        sessionsCount > 0 ? Math.round(totalSeconds / sessionsCount) : 0,
      avgPerActiveDaySeconds:
        activeDays > 0 ? Math.round(totalSeconds / activeDays) : 0,
    };
  }, [rangeSessions, daySummaryMap]);

  const maxSessionDurationSeconds = useMemo(() => {
    let maxVal = 60;
    for (const group of timelineGroups) {
      for (const s of group.sessions) {
        if (s.durationSeconds > maxVal) maxVal = s.durationSeconds;
      }
    }
    return maxVal;
  }, [timelineGroups]);

  const xAxisInterval = useMemo(() => {
    if (chartPoints.length <= 10) return 0;
    if (chartPoints.length <= 31) return 4;
    if (chartPoints.length <= 60) return 8;
    return Math.max(1, Math.floor(chartPoints.length / 7));
  }, [chartPoints.length]);

  const timelineAxisTick = useMemo(
    () => ({
      fontSize: 10,
      fill: isDarkMode ? '#9e8f7c' : '#6e5f4d',
    }),
    [isDarkMode],
  );

  const timelineAxisLine = useMemo(
    () => ({
      stroke: isDarkMode ? '#2c241c' : '#e2dacb',
    }),
    [isDarkMode],
  );

  const timelineTooltipContent = useMemo(
    () => (
      <TimelineChartTooltip
        isDarkMode={isDarkMode}
        seriesToNovelId={seriesToNovelId}
      />
    ),
    [isDarkMode, seriesToNovelId],
  );

  const handleBarSelect = React.useCallback((point: DayChartPoint) => {
    if (!point || point.sessionCount === 0) return;
    setFocusedDateKey((prev) => (prev === point.dateKey ? null : point.dateKey));
    setExpandedDayKeys((keys) => {
      if (keys.has(point.dateKey)) return keys;
      const updated = new Set(keys);
      updated.add(point.dateKey);
      return updated;
    });
  }, []);

  const handleBarClick = React.useCallback(
    (barData: unknown) => {
      const point = (barData as { payload?: DayChartPoint } | null)?.payload;
      if (point) handleBarSelect(point);
    },
    [handleBarSelect],
  );

  const toggleDayExpanded = (dateKey: string) => {
    setExpandedDayKeys((prev) => {
      const next = new Set(prev);
      if (next.has(dateKey)) {
        next.delete(dateKey);
      } else {
        next.add(dateKey);
      }
      return next;
    });
  };

  const allVisibleExpanded =
    timelineGroups.length > 0 &&
    timelineGroups.every((group) => expandedDayKeys.has(group.dateKey));

  const handleToggleAllDays = () => {
    setExpandedDayKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleExpanded) {
        for (const group of timelineGroups) {
          next.delete(group.dateKey);
        }
      } else {
        for (const group of timelineGroups) {
          next.add(group.dateKey);
        }
      }
      return next;
    });
  };

  return (
    <div className="space-y-5 font-sans">
      {/* Top Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Range Segmented Switch */}
          <div
            role="group"
            aria-label="Timeline date range"
            className={cn(
              'inline-flex items-center p-1 border',
              isDarkMode
                ? 'bg-[#120f0c] border-[#2c241c]'
                : 'bg-[#f3efe6] border-[#ddd5c7]',
            )}
          >
            {(
              [
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: '90d', label: '90 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer',
                  prefersReducedMotion
                    ? 'transition-none'
                    : 'transition-colors',
                  range === opt.id
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9e8f7c] hover:text-white'
                      : 'text-[#6e5f4d] hover:text-[#241910]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Book Scope Filter */}
          {activeNovelId ? (
            <div
              role="group"
              aria-label="Book scope filter"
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
                  'px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer',
                  prefersReducedMotion ? 'transition-none' : 'transition-colors',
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
                title={activeNovelTitle || 'This Book'}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 max-w-[160px] truncate cursor-pointer',
                  prefersReducedMotion ? 'transition-none' : 'transition-colors',
                  scopeFilter === 'current'
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-white'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                    : isDarkMode
                      ? 'text-[#9e8f7c] hover:text-white'
                      : 'text-[#6e5f4d] hover:text-[#241910]',
                )}
              >
                {activeNovelTitle || 'This Book'}
              </button>
            </div>
          ) : distinctNovels.length > 1 ? (
            <SearchableBookDropdown
              value={selectedBookFilter}
              onChange={setSelectedBookFilter}
              isDarkMode={isDarkMode}
              ariaLabel="Filter timeline by book"
              placeholder="Search books…"
              allOption={{
                value: 'all',
                label: 'All Books',
                count: distinctNovels.length,
              }}
              options={distinctNovels.map((b) => ({
                value: b.id,
                label: b.title,
              }))}
              className="max-w-[215px]"
              triggerClassName="rounded-none"
            />
          ) : null}
        </div>

        {/* Chronological Order Toggle */}
        {rangeSessions.length > 1 && (
          <button
            type="button"
            onClick={() =>
              setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
            }
            className={cn(
              'h-8 px-2.5 border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer',
              prefersReducedMotion ? 'transition-none' : 'transition-colors',
              isDarkMode
                ? 'bg-[#1b1713] border-[#2c241c] text-[#cfc5b7] hover:bg-[#241f19] hover:text-white'
                : 'bg-[#decaa9] border-[#9b7d53] text-[#4a3f35] hover:bg-[#f3efe6] hover:text-[#241910]',
            )}
          >
            <ArrowDownUp className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>
              {sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}
            </span>
          </button>
        )}
      </div>

      {/* Archival Summary Strip */}
      {!timelinesOnly && (
      <div
        className={cn(
          'grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x border',
          isDarkMode
            ? 'bg-[#1b1713] border-[#2c241c] divide-[#2c241c]'
            : 'bg-[#decaa9] border-[#e2dacb] divide-[#e2dacb]',
        )}
      >
        <div className={cn(compact ? 'p-3' : 'p-3.5', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <Clock className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Total Duration</span>
          </div>
          <div className="text-xl sm:text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {formatSessionDuration(totals.totalSeconds)}
          </div>
          <div
            className={cn(
              'text-xs tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.sessionsCount}{' '}
            {totals.sessionsCount === 1 ? 'session' : 'sessions'}
          </div>
        </div>

        <div className={cn(compact ? 'p-3' : 'p-3.5', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <CalendarDays className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Active Dates</span>
          </div>
          <div className="text-xl sm:text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {totals.activeDays}
          </div>
          <div
            className={cn(
              'text-xs tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.activeDays > 0
              ? `Avg ${formatSessionDuration(totals.avgPerActiveDaySeconds)} / day`
              : 'No active dates'}
          </div>
        </div>

        <div className={cn(compact ? 'p-3' : 'p-3.5', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <Flame className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Longest Sitting</span>
          </div>
          <div className="text-xl sm:text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {formatSessionDuration(totals.longestSessionSeconds)}
          </div>
          <div
            className={cn(
              'text-xs tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.sessionsCount > 0
              ? `Avg ${formatSessionDuration(totals.avgPerSessionSeconds)} / sitting`
              : '—'}
          </div>
        </div>

        <div className={cn(compact ? 'p-3' : 'p-3.5', 'space-y-1')}>
          <div
            className={cn(
              'text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1.5',
              isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]',
            )}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
            <span>Pages Read</span>
          </div>
          <div className="text-xl sm:text-2xl font-sans font-semibold tabular-nums tracking-tight">
            {formatPageCount(wordsToPages(totals.totalWords))}
          </div>
          <div
            className={cn(
              'text-xs tabular-nums',
              isDarkMode ? 'text-[#b0a28f]' : 'text-[#5e5040]',
            )}
          >
            {totals.booksCount}{' '}
            {totals.booksCount === 1 ? 'book read' : 'books read'}
          </div>
        </div>
      </div>
      )}

      {/* Empty / Syncing / Populated States */}
      {isSyncingCloud && allSessions.length === 0 ? (
        <div
          className={cn(
            'border px-6 py-12 text-center space-y-2',
            isDarkMode
              ? 'bg-[#1b1713]/60 border-[#2c241c] text-[#b5a48e]'
              : 'bg-[#decaa9]/70 border-[#e2dacb] text-[#6e5f4d]',
          )}
        >
          <Loader2 className="w-6 h-6 mx-auto animate-spin opacity-70" />
          <p
            className={cn(
              'font-serif text-base font-semibold',
              isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
            )}
          >
            Retrieving your reading timeline
          </p>
        </div>
      ) : allSessions.length === 0 ? (
        <div
          className={cn(
            'border px-6 py-12 text-center space-y-2.5',
            isDarkMode
              ? 'bg-[#1b1713]/60 border-[#2c241c] text-[#b5a48e]'
              : 'bg-[#decaa9]/70 border-[#e2dacb] text-[#6e5f4d]',
          )}
        >
          <History className="w-7 h-7 mx-auto opacity-45" />
          <p
            className={cn(
              'font-serif text-lg font-semibold',
              isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]',
            )}
          >
            Your Reading Timeline is waiting
          </p>
          <p className="text-xs max-w-md mx-auto leading-relaxed">
            Completed sittings lasting at least {MIN_SAVED_SESSION_SECONDS}{' '}
            seconds are plotted here chronologically by date, time of day, and
            session duration.
          </p>
        </div>
      ) : rangeSessions.length === 0 ? (
        <div
          className={cn(
            'border px-6 py-10 text-center space-y-2.5',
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
            {scopeFilter === 'current'
              ? `No sessions logged for ${activeNovelTitle || 'this book'} in this window`
              : 'No reading sessions in this date range'}
          </p>
          <p className="text-xs max-w-md mx-auto leading-relaxed">
            Try expanding the date window to All Time or switching back to all
            books in your library.
          </p>
          <div className="flex items-center justify-center gap-4 pt-1">
            {range !== 'all' && (
              <button
                type="button"
                onClick={() => setRange('all')}
                className="text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
              >
                Show All Time
              </button>
            )}
            {(scopeFilter === 'current' || selectedBookFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setScopeFilter('all');
                  setSelectedBookFilter('all');
                }}
                className="text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
              >
                Show All Books
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Daily Duration Stacked-by-Book Bar Chart */}
          {!timelinesOnly && (
          <section
            aria-label="Session Duration by Date Chart"
            className={cn(
              'border p-4 space-y-3',
              isDarkMode
                ? 'bg-[#1b1713] border-[#2c241c]'
                : 'bg-[#decaa9] border-[#e2dacb]',
            )}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3
                  className={cn(
                    'text-xs uppercase tracking-[0.16em] font-semibold',
                    isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
                  )}
                >
                  Duration by Date
                </h3>
                <p
                  className={cn(
                    'text-xs mt-0.5',
                    isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                  )}
                >
                  {isShowingActiveDatesOnly
                    ? 'Active reading dates color-coded by book · click any bar to focus'
                    : 'Daily reading time color-coded by book · click any active date to isolate'}
                </p>
              </div>

              {focusedDateKey && (
                <button
                  type="button"
                  onClick={() => setFocusedDateKey(null)}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 border whitespace-nowrap shrink-0 cursor-pointer',
                    isDarkMode
                      ? 'bg-[#2a231c] border-[#3d3328] text-[#ece6dd] hover:bg-[#342b22]'
                      : 'bg-[#f3efe6] border-[#9b7d53] text-[#1b1109] hover:bg-[#ebe5d8]',
                  )}
                >
                  <span>Focused: {formatShortAxisDate(focusedDateKey)}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="w-full h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartPoints}
                  margin={TIMELINE_CHART_MARGIN}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDarkMode ? '#2c241c' : '#ece6dc'}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    interval={xAxisInterval}
                    tick={timelineAxisTick}
                    axisLine={timelineAxisLine}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickFormatter={formatYAxisMinutes}
                    tick={timelineAxisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    shared={false}
                    cursor={false}
                    isAnimationActive={false}
                    animationDuration={0}
                    allowEscapeViewBox={TIMELINE_TOOLTIP_ESCAPE}
                    wrapperStyle={TIMELINE_TOOLTIP_WRAPPER_STYLE}
                    content={timelineTooltipContent}
                  />
                  {activeBooksInRange.map((book) => (
                    <Bar
                      key={book.novelId}
                      dataKey={book.seriesKey}
                      name={book.novelTitle}
                      stackId="duration"
                      maxBarSize={22}
                      activeBar={false}
                      isAnimationActive={false}
                      onClick={handleBarClick}
                    >
                      {chartPoints.map((entry) => {
                        const isDimmed =
                          focusedDateKey !== null &&
                          focusedDateKey !== entry.dateKey;
                        return (
                          <Cell
                            key={`${book.novelId}-${entry.dateKey}`}
                            fill={book.color.barColor}
                            fillOpacity={isDimmed ? 0.28 : 1}
                            className={
                              entry.sessionCount > 0 ? 'cursor-pointer' : undefined
                            }
                          />
                        );
                      })}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Book Card Color Key (unboxed flat inline legend) */}
            {activeBooksInRange.length > 0 && (
              <div
                className={cn(
                  'pt-2.5 border-t flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs',
                  isDarkMode
                    ? 'border-[#2c241c] text-[#c7b9a5]'
                    : 'border-[#ece5d7] text-[#4a3f35]',
                )}
              >
                {activeBooksInRange.map((book) => {
                  const canFilterBook = !activeNovelId && distinctNovels.length > 1;
                  const isFilteredToBook = selectedBookFilter === book.novelId;
                  const content = (
                    <>
                      <svg
                        viewBox="0 0 10 10"
                        className="w-2.5 h-2.5 shrink-0"
                        aria-hidden="true"
                      >
                        <rect
                          x={0.5}
                          y={0.5}
                          width={9}
                          height={9}
                          rx={1}
                          fill={book.color.barColor}
                          stroke={
                            isDarkMode && book.color.needsLightRingInDark
                              ? 'rgba(255,255,255,0.28)'
                              : 'none'
                          }
                          strokeWidth={1}
                        />
                      </svg>
                      <span className="truncate max-w-[170px] font-medium">
                        {book.novelTitle}
                      </span>
                      <span
                        className={cn(
                          'tabular-nums text-[11px]',
                          isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                        )}
                      >
                        {formatSessionDuration(book.totalSeconds)}
                      </span>
                    </>
                  );

                  if (canFilterBook) {
                    return (
                      <button
                        key={book.novelId}
                        type="button"
                        onClick={() =>
                          setSelectedBookFilter((prev) =>
                            prev === book.novelId ? 'all' : book.novelId,
                          )
                        }
                        title={
                          isFilteredToBook
                            ? 'Show all books'
                            : `Filter timeline to ${book.novelTitle}`
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 cursor-pointer hover:underline underline-offset-4',
                          isFilteredToBook && 'font-semibold underline',
                        )}
                      >
                        {content}
                      </button>
                    );
                  }

                  return (
                    <span
                      key={book.novelId}
                      className="inline-flex items-center gap-1.5"
                    >
                      {content}
                    </span>
                  );
                })}
              </div>
            )}
          </section>
          )}

          {/* Vertical Chronological Timeline Track */}
          <section
            aria-label="Chronological Reading Timeline"
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h3
                  className={cn(
                    'text-xs uppercase tracking-[0.16em] font-semibold',
                    isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
                  )}
                >
                  Daily Timeline
                </h3>
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                  )}
                >
                  {timelineGroups.length}{' '}
                  {timelineGroups.length === 1 ? 'day' : 'days'}
                </span>
              </div>

              {!timelinesOnly && timelineGroups.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllDays}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 border whitespace-nowrap shrink-0 cursor-pointer',
                    prefersReducedMotion ? 'transition-none' : 'transition-colors',
                    isDarkMode
                      ? 'bg-[#1b1713] border-[#2c241c] text-[#cfc5b7] hover:bg-[#241f19] hover:text-white'
                      : 'bg-[#decaa9] border-[#9b7d53] text-[#4a3f35] hover:bg-[#f3efe6] hover:text-[#241910]',
                  )}
                >
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 text-[#8b7355] shrink-0',
                      prefersReducedMotion
                        ? 'transition-none'
                        : 'transition-transform duration-150',
                      allVisibleExpanded ? 'rotate-180' : 'rotate-0',
                    )}
                    aria-hidden="true"
                  />
                  <span>
                    {allVisibleExpanded ? 'Collapse all' : 'Expand all'}
                  </span>
                </button>
              )}
            </div>

            {timelinesOnly ? (
              <div
                className={cn(
                  'rounded-xl border divide-y',
                  isDarkMode
                    ? 'bg-[#1b1713] border-[#2c241c] divide-[#261f18]'
                    : 'bg-[#decaa9] border-[#e2dacb] divide-[#ece5d7]',
                )}
              >
                {/* Shared Aligned 24-Hour Time Axis Header */}
                <div
                  className={cn(
                    'px-3.5 py-2 flex items-center justify-between text-[10px] font-medium tabular-nums rounded-t-xl',
                    isDarkMode
                      ? 'bg-[#15120e] text-[#847664]'
                      : 'bg-[#f8f5ee] text-[#7c6e5d]',
                  )}
                >
                  <span>12a</span>
                  <span>6a</span>
                  <span>12p</span>
                  <span>6p</span>
                  <span>12a</span>
                </div>

                {timelineGroups.map((group, groupIndex) => {
                  const activeSegment = group.segments.find(
                    (seg) => hoveredBarKey === seg.tooltip.id,
                  );
                  const align: 'left' | 'center' | 'right' = activeSegment
                    ? activeSegment.tooltip.centerPct < 28
                      ? 'left'
                      : activeSegment.tooltip.centerPct > 72
                        ? 'right'
                        : 'center'
                    : 'center';

                  return (
                    <div
                      key={group.dateKey}
                      className="px-3.5 py-2.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <svg
                            viewBox="0 0 10 10"
                            className="w-2.5 h-2.5 shrink-0"
                            aria-hidden="true"
                          >
                            <circle
                              cx={5}
                              cy={5}
                              r={4}
                              fill={group.primaryColor}
                              stroke={isDarkMode ? '#ece6dd' : '#ffffff'}
                              strokeOpacity={0.3}
                              strokeWidth={1}
                            />
                          </svg>
                          <h4
                            className={cn(
                              'font-serif text-sm font-bold tracking-tight',
                              isDarkMode ? 'text-[#f3ede4]' : 'text-[#1b1109]',
                            )}
                          >
                            {group.heading}
                          </h4>
                          <span
                            className={cn(
                              'text-[11px] uppercase tracking-wider',
                              isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                            )}
                          >
                            {group.subHeading}
                          </span>
                        </div>

                        <div
                          className={cn(
                            'flex items-center gap-2 text-xs font-medium tabular-nums',
                            isDarkMode ? 'text-[#d4c5b0]' : 'text-[#3d342a]',
                          )}
                        >
                          <span className="font-semibold">
                            {formatSessionDuration(group.totalSeconds)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {group.sessions.length}{' '}
                            {group.sessions.length === 1 ? 'session' : 'sessions'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {formatPageCount(wordsToPages(group.totalWords))}{' '}
                            {wordsToPages(group.totalWords) === 1 ? 'page' : 'pages'}
                          </span>
                        </div>
                      </div>

                      {/* Stacked 24-Hour Strip */}
                      <div className="relative">
                        {activeSegment && (
                          <BarHoverTooltip
                            data={activeSegment.tooltip}
                            isDarkMode={isDarkMode}
                            align={align}
                            placement={groupIndex <= 1 ? 'bottom' : 'top'}
                          />
                        )}
                        <svg
                          viewBox="0 0 240 10"
                          preserveAspectRatio="none"
                          className="w-full h-3.5 block"
                          role="img"
                          aria-label={`Reading times across 24 hours on ${group.heading}`}
                        >
                          <rect
                            x={0}
                            y={2}
                            width={240}
                            height={6}
                            rx={1}
                            fill={isDarkMode ? '#120f0c' : '#f1ece2'}
                          />
                          {[60, 120, 180].map((tickX) => (
                            <line
                              key={tickX}
                              x1={tickX}
                              y1={1}
                              x2={tickX}
                              y2={9}
                              stroke={isDarkMode ? '#2c241c' : '#ddd5c7'}
                              strokeWidth={0.75}
                            />
                          ))}
                          {group.segments.map((seg) => {
                            const isHovered = hoveredBarKey === seg.tooltip.id;
                            return (
                              <rect
                                key={seg.id}
                                x={seg.x}
                                y={1.5}
                                width={Math.min(240 - seg.x, Math.max(4, seg.width))}
                                height={7}
                                rx={1}
                                fill={seg.color}
                                stroke={
                                  isHovered
                                    ? isDarkMode
                                      ? '#ece6dd'
                                      : '#1c1917'
                                    : 'none'
                                }
                                strokeWidth={isHovered ? 0.7 : 0}
                                tabIndex={0}
                                role="button"
                                aria-label={`${seg.novelTitle}: ${seg.tooltip.chapterProgress}, ${formatSessionDuration(seg.durationSeconds)}`}
                                className="cursor-pointer outline-none"
                                onClick={() => {
                                  if (onSelectSession) {
                                    onSelectSession(seg.session);
                                  } else {
                                    onSelectNovel?.(seg.novelId);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    if (onSelectSession) {
                                      onSelectSession(seg.session);
                                    } else {
                                      onSelectNovel?.(seg.novelId);
                                    }
                                  }
                                }}
                                onMouseEnter={() =>
                                  setHoveredBarKey(seg.tooltip.id)
                                }
                                onMouseLeave={() =>
                                  setHoveredBarKey((prev) =>
                                    prev === seg.tooltip.id ? null : prev,
                                  )
                                }
                                onFocus={() => setHoveredBarKey(seg.tooltip.id)}
                                onBlur={() =>
                                  setHoveredBarKey((prev) =>
                                    prev === seg.tooltip.id ? null : prev,
                                  )
                                }
                              />
                            );
                          })}
                        </svg>
                      </div>
                    </div>
                  );
                })}

                {timelineGroups.length > 4 && (
                  <div
                    className={cn(
                      'px-3.5 py-2 flex items-center justify-between text-[10px] font-medium tabular-nums rounded-b-xl',
                      isDarkMode
                        ? 'bg-[#15120e] text-[#847664]'
                        : 'bg-[#f8f5ee] text-[#7c6e5d]',
                    )}
                  >
                    <span>12a</span>
                    <span>6a</span>
                    <span>12p</span>
                    <span>6p</span>
                    <span>12a</span>
                  </div>
                )}
              </div>
            ) : (
            timelineGroups.map((group, groupIndex) => {
              const isExpanded = expandedDayKeys.has(group.dateKey);
              const sessionsPanelId = `timeline-day-sessions-${group.dateKey}`;
              const uniqueDayBooks = Array.from(
                new Set(group.sessions.map((s) => s.novelTitle).filter(Boolean)),
              );

              return (
              <div key={group.dateKey} className="relative flex gap-3 sm:gap-4">
                {/* Spine Column */}
                <div className="flex flex-col items-center w-4 shrink-0 pt-1.5">
                  <svg
                    viewBox="0 0 12 12"
                    className="w-3 h-3 shrink-0"
                    aria-hidden="true"
                  >
                    <circle
                      cx={6}
                      cy={6}
                      r={4.5}
                      fill={group.primaryColor}
                      stroke={isDarkMode ? '#ece6dd' : '#ffffff'}
                      strokeOpacity={0.35}
                      strokeWidth={1.25}
                    />
                  </svg>
                  <div
                    aria-hidden="true"
                    className={cn(
                      'w-px flex-1 mt-1.5',
                      isDarkMode ? 'bg-[#2c241c]' : 'bg-[#ddd5c7]',
                    )}
                  />
                </div>

                {/* Day Content Column */}
                <div className="flex-1 min-w-0 pb-4">
                  <div
                    className={cn(
                      'border',
                      isDarkMode
                        ? 'bg-[#1b1713] border-[#2c241c]'
                        : 'bg-[#decaa9] border-[#e2dacb]',
                    )}
                  >
                    {/* Date Header + 24h Time-of-Day Ribbon */}
                    <div className="p-3 sm:p-3.5 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                        <h4
                          className={cn(
                            'font-serif text-base font-bold tracking-tight',
                            isDarkMode ? 'text-[#f3ede4]' : 'text-[#1b1109]',
                          )}
                        >
                          {group.heading}
                        </h4>
                        <span
                          className={cn(
                            'text-xs uppercase tracking-wider',
                            isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {group.subHeading}
                        </span>
                      </div>

                      <div
                        className={cn(
                          'flex items-center gap-2 text-xs font-medium tabular-nums',
                          isDarkMode ? 'text-[#d4c5b0]' : 'text-[#3d342a]',
                        )}
                      >
                        <span className="font-semibold">
                          {formatSessionDuration(group.totalSeconds)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {group.sessions.length}{' '}
                          {group.sessions.length === 1 ? 'session' : 'sessions'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {formatPageCount(wordsToPages(group.totalWords))}{' '}
                          {wordsToPages(group.totalWords) === 1 ? 'page' : 'pages'}
                        </span>
                      </div>
                    </div>

                    {/* 24-Hour Time-of-Day Activity Strip (color-coded by book card with interactive hover tooltips) */}
                    {(() => {
                      const activeSegment = group.segments.find(
                        (seg) => hoveredBarKey === seg.tooltip.id,
                      );
                      const align: 'left' | 'center' | 'right' = activeSegment
                        ? activeSegment.tooltip.centerPct < 28
                          ? 'left'
                          : activeSegment.tooltip.centerPct > 72
                            ? 'right'
                            : 'center'
                        : 'center';

                      return (
                        <div className="relative space-y-1">
                          {activeSegment && (
                            <BarHoverTooltip
                              data={activeSegment.tooltip}
                              isDarkMode={isDarkMode}
                              align={align}
                              placement={groupIndex === 0 ? 'bottom' : 'top'}
                            />
                          )}
                          <svg
                            viewBox="0 0 240 10"
                            preserveAspectRatio="none"
                            className="w-full h-3 block"
                            role="img"
                            aria-label={`Reading times across 24 hours on ${group.heading}`}
                          >
                            <rect
                              x={0}
                              y={2}
                              width={240}
                              height={6}
                              rx={1}
                              fill={isDarkMode ? '#120f0c' : '#f1ece2'}
                            />
                            {[60, 120, 180].map((tickX) => (
                              <line
                                key={tickX}
                                x1={tickX}
                                y1={1}
                                x2={tickX}
                                y2={9}
                                stroke={isDarkMode ? '#2c241c' : '#ddd5c7'}
                                strokeWidth={0.75}
                              />
                            ))}
                            {group.segments.map((seg) => {
                              const isHovered = hoveredBarKey === seg.tooltip.id;
                              return (
                                <rect
                                  key={seg.id}
                                  x={seg.x}
                                  y={isHovered ? 0.5 : 1.5}
                                  width={seg.width}
                                  height={isHovered ? 9 : 7}
                                  rx={1}
                                  fill={seg.color}
                                  stroke={
                                    isHovered
                                      ? isDarkMode
                                        ? '#ece6dd'
                                        : '#1c1917'
                                      : 'none'
                                  }
                                  strokeWidth={isHovered ? 0.6 : 0}
                                  tabIndex={0}
                                  role="button"
                                  aria-label={`${seg.novelTitle}: ${seg.tooltip.chapterProgress}, ${formatSessionDuration(seg.durationSeconds)}`}
                                  className="cursor-pointer outline-none"
                                  onMouseEnter={() =>
                                    setHoveredBarKey(seg.tooltip.id)
                                  }
                                  onMouseLeave={() =>
                                    setHoveredBarKey((prev) =>
                                      prev === seg.tooltip.id ? null : prev,
                                    )
                                  }
                                  onFocus={() => setHoveredBarKey(seg.tooltip.id)}
                                  onBlur={() =>
                                    setHoveredBarKey((prev) =>
                                      prev === seg.tooltip.id ? null : prev,
                                    )
                                  }
                                />
                              );
                            })}
                          </svg>
                          <div
                            className={cn(
                              'flex items-center justify-between text-[10px] tabular-nums',
                              isDarkMode ? 'text-[#847664]' : 'text-[#7c6e5d]',
                            )}
                          >
                            <span>12a</span>
                            <span>6a</span>
                            <span>12p</span>
                            <span>6p</span>
                            <span>12a</span>
                          </div>
                        </div>
                      );
                    })()}
                    </div>

                    {/* Collapsible Sessions Toggle Bar */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={sessionsPanelId}
                      onClick={() => toggleDayExpanded(group.dateKey)}
                      className={cn(
                        'w-full border-t px-3 sm:px-3.5 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer text-left focus:outline-none focus-visible:ring-1',
                        prefersReducedMotion
                          ? 'transition-none'
                          : 'transition-colors',
                        isDarkMode
                          ? 'border-[#2c241c] bg-[#16120f] text-[#c7b9a5] hover:bg-[#201b16] hover:text-[#f3ede4] focus-visible:ring-[#8b7355]'
                          : 'border-[#ebe4d6] bg-[#faf7f1] text-[#5e5040] hover:bg-[#f3efe6] hover:text-[#241910] focus-visible:ring-[#8b7355]',
                      )}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <ChevronDown
                          className={cn(
                            'w-3.5 h-3.5 text-[#8b7355] shrink-0',
                            prefersReducedMotion
                              ? 'transition-none'
                              : 'transition-transform duration-150',
                            isExpanded ? 'rotate-0' : '-rotate-90',
                          )}
                          aria-hidden="true"
                        />
                        <span className="font-medium tabular-nums shrink-0">
                          {group.sessions.length}{' '}
                          {group.sessions.length === 1 ? 'session' : 'sessions'}
                        </span>
                        {!isExpanded && uniqueDayBooks.length > 0 && (
                          <span
                            className={cn(
                              'truncate text-[11px]',
                              isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                            )}
                          >
                            · {uniqueDayBooks.slice(0, 2).join(', ')}
                            {uniqueDayBooks.length > 2
                              ? ` +${uniqueDayBooks.length - 2}`
                              : ''}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          'text-[11px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0',
                          isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                        )}
                      >
                        {isExpanded ? 'Hide sessions' : 'Show sessions'}
                      </span>
                    </button>

                    {/* Sessions on This Date */}
                    {isExpanded && (
                      <div
                        id={sessionsPanelId}
                        className={cn(
                          'border-t divide-y',
                          isDarkMode
                            ? 'bg-[#171310] border-[#2c241c] divide-[#261f18]'
                            : 'bg-[#fcfaf6] border-[#e2dacb] divide-[#ece5d7]',
                        )}
                      >
                    {group.sessions.map((session) => {
                      const durationRatio = Math.max(
                        0.04,
                        Math.min(
                          1,
                          session.durationSeconds / maxSessionDurationSeconds,
                        ),
                      );
                      const barWidth = Math.round(durationRatio * 100);
                      const wpm = computeReadingPaceWpm(session);
                      const bookColor = getBookColor(
                        session.novelId,
                        session.novelTitle,
                      );

                      return (
                        <div
                          key={session.id}
                          className="p-3 sm:p-3.5 space-y-2"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5 sm:gap-4">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                <svg
                                  viewBox="0 0 12 12"
                                  className="w-3 h-3 shrink-0"
                                  aria-hidden="true"
                                >
                                  <rect
                                    x={0.5}
                                    y={0.5}
                                    width={11}
                                    height={11}
                                    rx={1.5}
                                    fill={bookColor.cardColor}
                                    stroke={
                                      isDarkMode && bookColor.needsLightRingInDark
                                        ? 'rgba(255,255,255,0.32)'
                                        : 'rgba(0,0,0,0.12)'
                                    }
                                    strokeWidth={1}
                                  />
                                </svg>
                                {onSelectSession || onSelectNovel ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (onSelectSession) {
                                        onSelectSession(session);
                                      } else {
                                        onSelectNovel?.(session.novelId);
                                      }
                                    }}
                                    className={cn(
                                      'font-serif text-sm sm:text-base font-bold text-left inline-flex items-center gap-1 hover:underline underline-offset-4 cursor-pointer truncate',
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
                                  <span
                                    className={cn(
                                      'font-serif text-sm sm:text-base font-bold truncate',
                                      isDarkMode
                                        ? 'text-[#ece6dd]'
                                        : 'text-[#1b1109]',
                                    )}
                                  >
                                    {session.novelTitle}
                                  </span>
                                )}

                                <span
                                  className={cn(
                                    'text-[11px] uppercase tracking-wider shrink-0',
                                    isDarkMode
                                      ? 'text-[#9e8f7c]'
                                      : 'text-[#6e5f4d]',
                                  )}
                                >
                                  {session.version === 'unabridged'
                                    ? 'Unabridged'
                                    : 'Abridged'}
                                </span>
                              </div>

                              <div
                                className={cn(
                                  'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums pl-5',
                                  isDarkMode
                                    ? 'text-[#a89985]'
                                    : 'text-[#5e5040]',
                                )}
                              >
                                <span>
                                  {formatClockRange(
                                    session.startedAt,
                                    session.endedAt,
                                  )}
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
                                    <span className="truncate max-w-[200px]">
                                      {session.chapterTitle}
                                    </span>
                                  </>
                                )}
                                {session.sceneTitle && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate max-w-[180px]">
                                      {session.sceneTitle}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-baseline gap-2.5 text-xs tabular-nums shrink-0 pl-5 sm:pl-0">
                              <span
                                className={cn(
                                  'text-sm font-semibold',
                                  isDarkMode
                                    ? 'text-[#f3ede4]'
                                    : 'text-[#1b1109]',
                                )}
                              >
                                {formatSessionDuration(session.durationSeconds)}
                              </span>
                              <span
                                className={
                                  isDarkMode ? 'text-[#5e5040]' : 'text-[#c4b9a8]'
                                }
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span
                                className={
                                  isDarkMode
                                    ? 'text-[#b5a48e]'
                                    : 'text-[#5e5040]'
                                }
                              >
                                {formatPageCount(wordsToPages(session.wordsRead))}{' '}
                                {wordsToPages(session.wordsRead) === 1 ? 'page' : 'pages'}
                              </span>
                              {wpm && (
                                <>
                                  <span
                                    className={
                                      isDarkMode
                                        ? 'text-[#5e5040]'
                                        : 'text-[#c4b9a8]'
                                    }
                                    aria-hidden="true"
                                  >
                                    ·
                                  </span>
                                  <span
                                    className={
                                      isDarkMode
                                        ? 'text-[#9e8f7c]'
                                        : 'text-[#6e5f4d]'
                                    }
                                  >
                                    ~{wpm} wpm
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Proportional Session Duration Bar (color-coded by book card with interactive hover tooltip) */}
                          {(() => {
                            const sessionBarKey = `session:${session.id}`;
                            const isHovered = hoveredBarKey === sessionBarKey;
                            const prog = resolveChapterProgress(session);
                            const sessionMeta = novelMetaById.get(session.novelId);
                            const tooltipData: SessionBarTooltipData = {
                              id: sessionBarKey,
                              novelTitle: session.novelTitle,
                              novelAuthor: session.novelAuthor || sessionMeta?.author,
                              coverImage: sessionMeta?.coverImage,
                              cardColor: bookColor.cardColor,
                              barColor: bookColor.barColor,
                              needsLightRingInDark: bookColor.needsLightRingInDark,
                              chapterProgress: prog.chapterProgress,
                              completionSummary: prog.completionSummary,
                              durationSeconds: session.durationSeconds,
                              clockRange: formatClockRange(
                                session.startedAt,
                                session.endedAt,
                              ),
                              wordsRead: session.wordsRead,
                              centerPct: Math.min(100, barWidth / 2),
                            };

                            return (
                              <div
                                className="relative py-1 -my-1 cursor-pointer outline-none"
                                tabIndex={0}
                                role="button"
                                aria-label={`${session.novelTitle}: ${prog.chapterProgress}, ${formatSessionDuration(session.durationSeconds)}`}
                                onMouseEnter={() => setHoveredBarKey(sessionBarKey)}
                                onMouseLeave={() =>
                                  setHoveredBarKey((prev) =>
                                    prev === sessionBarKey ? null : prev,
                                  )
                                }
                                onFocus={() => setHoveredBarKey(sessionBarKey)}
                                onBlur={() =>
                                  setHoveredBarKey((prev) =>
                                    prev === sessionBarKey ? null : prev,
                                  )
                                }
                              >
                                {isHovered && (
                                  <BarHoverTooltip
                                    data={tooltipData}
                                    isDarkMode={isDarkMode}
                                    align="left"
                                  />
                                )}
                                <svg
                                  viewBox="0 0 100 4"
                                  preserveAspectRatio="none"
                                  className={cn(
                                    'w-full block',
                                    isHovered ? 'h-1.5' : 'h-1',
                                    prefersReducedMotion
                                      ? 'transition-none'
                                      : 'transition-all',
                                  )}
                                  aria-hidden="true"
                                >
                                  <rect
                                    x={0}
                                    y={0}
                                    width={100}
                                    height={4}
                                    rx={1}
                                    fill={isDarkMode ? '#241e18' : '#ebe4d6'}
                                  />
                                  <rect
                                    x={0}
                                    y={0}
                                    width={barWidth}
                                    height={4}
                                    rx={1}
                                    fill={bookColor.barColor}
                                  />
                                </svg>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              );
            })
            )}
          </section>
        </>
      )}
    </div>
  );
};

export interface TodayReadingTimelineProps {
  uid?: string | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  onSelectNovel?: (novelId: string) => void;
  onSelectSession?: (session: ReadingSessionRecord) => void;
  onOpenFullTimeline?: () => void;
  compact?: boolean;
  variant?: 'card' | 'strip';
}

export const TodayReadingTimeline: React.FC<TodayReadingTimelineProps> = ({
  uid,
  isDarkMode = true,
  novels,
  onSelectNovel,
  onSelectSession,
  onOpenFullTimeline,
  compact = false,
  variant = 'card',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const { t, languageMeta } = useLanguage();
  const [versionTick, setVersionTick] = useState(0);
  const [progressTick, setProgressTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [chaptersByKey, setChaptersByKey] = useState<Record<string, Chapter[]>>({});
  const attemptedChapterLoadsRef = useRef<Set<string>>(new Set());
  const [hoveredBarKey, setHoveredBarKey] = useState<string | null>(null);
  const [hoveredNovelId, setHoveredNovelId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return subscribeToProgress(() => {
      setProgressTick((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    setVersionTick((v) => v + 1);
    const unsub = subscribeToReadingSessions(() => {
      setVersionTick((v) => v + 1);
    });

    if (uid) {
      void syncReadingSessionsFromCloud(uid).catch(() => undefined);
    }

    return () => {
      unsub();
    };
  }, [uid]);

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

  const novelCardColorsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const [id, meta] of novelMetaById.entries()) {
      if (meta.accentColor) {
        map.set(id, meta.accentColor);
      }
    }
    return map;
  }, [novelMetaById]);

  const getBookColor = React.useCallback(
    (novelId: string, novelTitle: string): BookColorInfo => {
      const cardColor =
        novelCardColorsById.get(novelId) || hashFallbackColor(novelId);
      const { barColor, needsLightRingInDark } = computeDisplayBookColor(
        cardColor,
        isDarkMode,
      );
      return {
        novelId,
        novelTitle,
        cardColor,
        barColor,
        needsLightRingInDark,
      };
    },
    [novelCardColorsById, isDarkMode],
  );

  const todayKey = getLocalDateKey(new Date(nowMs));
  const { startMs: todayStartMs, endMs: todayEndMs } = useMemo(
    () => getDayWindowBounds(todayKey),
    [todayKey],
  );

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

  const todaySessions = useMemo(() => {
    return allSessions
      .filter((s) => {
        if (s.durationSeconds <= MIN_SAVED_SESSION_SECONDS) return false;
        const endedDateKey = getLocalDateKey(new Date(s.endedAt));
        return (
          endedDateKey === todayKey ||
          (s.startedAt < todayEndMs && s.endedAt > todayStartMs)
        );
      })
      .sort((a, b) => a.startedAt - b.startedAt);
  }, [allSessions, todayKey, todayStartMs, todayEndMs]);

  useEffect(() => {
    let active = true;
    const missingPairs: Array<{
      novelId: string;
      version: 'abridged' | 'unabridged';
      key: string;
    }> = [];

    for (const s of todaySessions) {
      const key = `${s.novelId}:${s.version}`;
      if (!attemptedChapterLoadsRef.current.has(key) && !chaptersByKey[key]) {
        attemptedChapterLoadsRef.current.add(key);
        missingPairs.push({ novelId: s.novelId, version: s.version, key });
      }
    }

    if (missingPairs.length === 0) return;

    void (async () => {
      const loaded: Record<string, Chapter[]> = {};
      await Promise.all(
        missingPairs.map(async (pair) => {
          try {
            const data = await getNovelData(pair.novelId, pair.version);
            if (data?.chapters) {
              loaded[pair.key] = data.chapters;
            }
          } catch {
            // Ignore optional chapter metadata errors
          }
        }),
      );
      if (active && Object.keys(loaded).length > 0) {
        setChaptersByKey((prev) => ({ ...prev, ...loaded }));
      }
    })();

    return () => {
      active = false;
    };
  }, [todaySessions]);

  const resolveChapterProgress = React.useCallback(
    (
      session: ReadingSessionRecord,
    ): {
      chapterProgress: string;
      completionSummary: string | null;
    } => {
      const cacheKey = `${session.novelId}:${session.version}`;
      const chapters = chaptersByKey[cacheKey];
      const progress = getProgress(session.novelId, session.version);

      let matchedChapterIndex = -1;
      if (chapters && chapters.length > 0) {
        if (session.chapterTitle) {
          const target = session.chapterTitle.trim().toLowerCase();
          matchedChapterIndex = chapters.findIndex(
            (ch) => ch.title.trim().toLowerCase() === target,
          );
          if (matchedChapterIndex === -1) {
            matchedChapterIndex = chapters.findIndex(
              (ch) =>
                ch.title.trim().toLowerCase().includes(target) ||
                target.includes(ch.title.trim().toLowerCase()),
            );
          }
        }
        if (
          matchedChapterIndex === -1 &&
          progress.lastPosition &&
          progress.lastPosition.chapterIndex >= 0 &&
          progress.lastPosition.chapterIndex < chapters.length
        ) {
          matchedChapterIndex = progress.lastPosition.chapterIndex;
        }
      }

      const chapterTitle =
        session.chapterTitle ||
        (matchedChapterIndex >= 0 && chapters
          ? chapters[matchedChapterIndex]?.title
          : undefined);

      let chapterProgress: string;
      if (chapters && matchedChapterIndex >= 0) {
        chapterProgress = chapterTitle
          ? `Ch. ${matchedChapterIndex + 1}/${chapters.length} · ${chapterTitle}`
          : `Chapter ${matchedChapterIndex + 1} of ${chapters.length}`;
      } else if (chapterTitle) {
        chapterProgress = session.sceneTitle
          ? `${chapterTitle} · ${session.sceneTitle}`
          : chapterTitle;
      } else if (session.sceneTitle) {
        chapterProgress = session.sceneTitle;
      } else {
        chapterProgress = `${session.passagesRead.toLocaleString()} ${session.passagesRead === 1 ? 'passage' : 'passages'} read`;
      }

      let completionSummary: string | null = null;
      if (chapters && chapters.length > 0) {
        const bookPct = getBookCompletion(
          session.novelId,
          chapters,
          session.version,
        );
        if (matchedChapterIndex >= 0) {
          const chPct = getChapterCompletion(
            session.novelId,
            matchedChapterIndex,
            chapters,
            session.version,
          );
          completionSummary = `${chPct}% chapter · ${bookPct}% book`;
        } else if (bookPct > 0) {
          completionSummary = `${bookPct}% book`;
        }
      }

      return { chapterProgress, completionSummary };
    },
    [chaptersByKey, progressTick],
  );

  const todaySummary = useMemo(() => {
    const daySpan = Math.max(1, todayEndMs - todayStartMs);
    let totalSeconds = 0;
    let totalWords = 0;
    const bookMap = new Map<
      string,
      {
        novelId: string;
        novelTitle: string;
        novelAuthor?: string;
        coverImage?: string;
        seconds: number;
        words: number;
        sessionsCount: number;
        color: BookColorInfo;
        latestSession: ReadingSessionRecord;
      }
    >();

    const segments = todaySessions.map((s) => {
      totalSeconds += s.durationSeconds;
      totalWords += s.wordsRead;
      const colorInfo = getBookColor(s.novelId, s.novelTitle);
      const meta = novelMetaById.get(s.novelId);
      const existingBook = bookMap.get(s.novelId);
      if (existingBook) {
        existingBook.seconds += s.durationSeconds;
        existingBook.words += s.wordsRead;
        existingBook.sessionsCount += 1;
        if (s.endedAt >= existingBook.latestSession.endedAt) {
          existingBook.latestSession = s;
        }
      } else {
        bookMap.set(s.novelId, {
          novelId: s.novelId,
          novelTitle: s.novelTitle,
          novelAuthor: s.novelAuthor || meta?.author,
          coverImage: meta?.coverImage,
          seconds: s.durationSeconds,
          words: s.wordsRead,
          sessionsCount: 1,
          color: colorInfo,
          latestSession: s,
        });
      }

      const clampedStart = Math.max(todayStartMs, Math.min(todayEndMs, s.startedAt));
      const clampedEnd = Math.max(clampedStart, Math.min(todayEndMs, s.endedAt));
      const x = ((clampedStart - todayStartMs) / daySpan) * 240;
      const rawWidth = ((clampedEnd - clampedStart) / daySpan) * 240;
      const width = Math.max(4, Math.min(240 - x, rawWidth));
      const prog = resolveChapterProgress(s);
      const centerPct = ((x + width / 2) / 240) * 100;

      return {
        id: s.id,
        novelId: s.novelId,
        session: s,
        x,
        width,
        novelTitle: s.novelTitle,
        durationSeconds: s.durationSeconds,
        color: colorInfo.barColor,
        tooltip: {
          id: `today-ribbon:${s.id}`,
          novelTitle: s.novelTitle,
          novelAuthor: s.novelAuthor || meta?.author,
          coverImage: meta?.coverImage,
          cardColor: colorInfo.cardColor,
          barColor: colorInfo.barColor,
          needsLightRingInDark: colorInfo.needsLightRingInDark,
          chapterProgress: prog.chapterProgress,
          completionSummary: prog.completionSummary,
          durationSeconds: s.durationSeconds,
          clockRange: formatClockRange(s.startedAt, s.endedAt),
          wordsRead: s.wordsRead,
          centerPct,
        } satisfies SessionBarTooltipData,
      };
    });

    const books = Array.from(bookMap.values()).sort(
      (a, b) => b.seconds - a.seconds,
    );

    const nowX = Math.max(
      0,
      Math.min(240, ((nowMs - todayStartMs) / daySpan) * 240),
    );

    return {
      totalSeconds,
      totalWords,
      sessionsCount: todaySessions.length,
      segments,
      books,
      nowX,
    };
  }, [
    todaySessions,
    todayStartMs,
    todayEndMs,
    nowMs,
    getBookColor,
    resolveChapterProgress,
    novelMetaById,
  ]);

  const todayFormattedDate = useMemo(() => {
    return parseDateKeyLocal(todayKey).toLocaleDateString(languageMeta.bcp47, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }, [todayKey, languageMeta.bcp47]);

  const activeSegment = todaySummary.segments.find(
    (seg) => hoveredBarKey === seg.tooltip.id,
  );
  const tooltipAlign: 'left' | 'center' | 'right' = activeSegment
    ? activeSegment.tooltip.centerPct < 28
      ? 'left'
      : activeSegment.tooltip.centerPct > 72
        ? 'right'
        : 'center'
    : 'center';

  return (
    <div
      className={cn(
        'font-sans transition-colors',
        variant === 'card' && [
          'rounded-xl border',
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5',
          isDarkMode
            ? 'bg-[#16181e] border-[#262a34] text-slate-100'
            : 'light-vellum-card text-[#1b1109]',
        ],
        variant === 'strip' && (isDarkMode ? 'text-slate-100' : 'text-[#1b1109]'),
      )}
    >
      {/* Main Compact Row: Title/Date | Inline 24h Bar (md+) | Stats & Full Timeline */}
      <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
        {/* Left: Label + Date (plus mobile stats/action on <md) */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 text-xs">
            <Clock
              className={cn(
                'w-3.5 h-3.5 shrink-0',
                isDarkMode ? 'text-amber-500' : 'text-[#8c5319]',
              )}
            />
            <span
              className={cn(
                'font-semibold whitespace-nowrap',
                isDarkMode ? 'text-slate-100' : 'text-[#1b1109]',
              )}
            >
              {t('today')}
            </span>
            <span
              className={isDarkMode ? 'text-slate-600' : 'text-[#7c5d39]'}
              aria-hidden="true"
            >
              ·
            </span>
            <span
              className={cn(
                'whitespace-nowrap',
                isDarkMode ? 'text-slate-400' : 'text-[#4e3621]',
              )}
            >
              {todayFormattedDate}
            </span>
          </div>

          {/* Mobile-only right summary + button */}
          <div className="flex md:hidden items-center gap-2 shrink-0 text-[11px] tabular-nums">
            {todaySummary.sessionsCount > 0 ? (
              <span className={isDarkMode ? 'text-slate-300' : 'text-[#332112]'}>
                <strong className="font-semibold">
                  {formatSessionDuration(todaySummary.totalSeconds)}
                </strong>{' '}
                · {formatPageCount(wordsToPages(todaySummary.totalWords))}p
              </span>
            ) : (
              <span className={isDarkMode ? 'text-slate-500' : 'text-[#4e3621]'}>
                {t('noSessions')}
              </span>
            )}
            {onOpenFullTimeline && (
              <button
                type="button"
                onClick={onOpenFullTimeline}
                className={cn(
                  'h-6 px-2 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer',
                  prefersReducedMotion ? 'transition-none' : 'transition-all',
                  isDarkMode
                    ? 'bg-[#1d2028] border-[#2e3442] text-slate-200 hover:bg-[#262b36]'
                    : 'light-vellum-btn',
                )}
              >
                {t('fullTimeline')}
              </button>
            )}
          </div>
        </div>

        {/* Center: 24-Hour Activity Strip */}
        <div className="relative flex-1 min-w-0">
          {activeSegment && (
            <BarHoverTooltip
              data={activeSegment.tooltip}
              isDarkMode={isDarkMode}
              align={tooltipAlign}
              placement="bottom"
            />
          )}
          <svg
            viewBox="0 0 240 8"
            preserveAspectRatio="none"
            className="w-full h-3 block"
            role="img"
            aria-label={t('todayTimelineAria')}
          >
            <rect
              x={0}
              y={1.5}
              width={240}
              height={5}
              rx={1}
              fill={isDarkMode ? '#0f1116' : '#bfa47c'}
            />
            {[60, 120, 180].map((tickX) => (
              <line
                key={tickX}
                x1={tickX}
                y1={0.5}
                x2={tickX}
                y2={7.5}
                stroke={isDarkMode ? '#272c38' : '#8f6f44'}
                strokeWidth={0.75}
              />
            ))}
            <line
              x1={todaySummary.nowX}
              y1={0}
              x2={todaySummary.nowX}
              y2={8}
              stroke={
                isDarkMode
                  ? 'rgba(245, 158, 11, 0.6)'
                  : 'rgba(180, 83, 9, 0.65)'
              }
              strokeWidth={0.75}
              strokeDasharray="1.5 1"
            />
            {todaySummary.segments.map((seg) => {
              const isHovered = hoveredBarKey === seg.tooltip.id;
              const isBookDimmed =
                hoveredNovelId !== null && hoveredNovelId !== seg.novelId;
              return (
                <rect
                  key={seg.id}
                  x={seg.x}
                  y={1}
                  width={seg.width}
                  height={6}
                  rx={1}
                  fill={seg.color}
                  fillOpacity={isBookDimmed ? 0.25 : 1}
                  stroke={
                    isHovered
                      ? isDarkMode
                        ? '#f8fafc'
                        : '#1f1b16'
                      : 'none'
                  }
                  strokeWidth={isHovered ? 0.7 : 0}
                  tabIndex={0}
                  role="button"
                  aria-label={`${seg.novelTitle}: ${seg.tooltip.chapterProgress}, ${formatSessionDuration(seg.durationSeconds)}`}
                  className="cursor-pointer outline-none"
                  onClick={() => {
                    if (onSelectSession) {
                      onSelectSession(seg.session);
                    } else {
                      onSelectNovel?.(seg.novelId);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (onSelectSession) {
                        onSelectSession(seg.session);
                      } else {
                        onSelectNovel?.(seg.novelId);
                      }
                    }
                  }}
                  onMouseEnter={() => setHoveredBarKey(seg.tooltip.id)}
                  onMouseLeave={() =>
                    setHoveredBarKey((prev) =>
                      prev === seg.tooltip.id ? null : prev,
                    )
                  }
                  onFocus={() => setHoveredBarKey(seg.tooltip.id)}
                  onBlur={() =>
                    setHoveredBarKey((prev) =>
                      prev === seg.tooltip.id ? null : prev,
                    )
                  }
                />
              );
            })}
          </svg>
          <div
            className={cn(
              'mt-0.5 flex items-center justify-between text-[9.5px] leading-none tabular-nums',
              isDarkMode ? 'text-slate-500' : 'text-[#4e3621]',
            )}
          >
            <span>12a</span>
            <span>6a</span>
            <span>12p</span>
            <span>6p</span>
            <span>12a</span>
          </div>
        </div>

        {/* Desktop-only Right: Stats & Full Timeline */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          {todaySummary.sessionsCount > 0 ? (
            <div
              className={cn(
                'flex items-center gap-1.5 text-xs tabular-nums whitespace-nowrap',
                isDarkMode ? 'text-slate-300' : 'text-[#52483d]',
              )}
            >
              <span
                className={cn(
                  'font-semibold',
                  isDarkMode ? 'text-slate-100' : 'text-[#1b1109]',
                )}
              >
                {formatSessionDuration(todaySummary.totalSeconds)}
              </span>
              <span className="opacity-45" aria-hidden="true">
                ·
              </span>
              <span>
                {todaySummary.sessionsCount}{' '}
                {todaySummary.sessionsCount === 1 ? t('sessionSingular') : t('sessionPlural')}
              </span>
              <span className="opacity-45" aria-hidden="true">
                ·
              </span>
              <span>
                {formatPageCount(wordsToPages(todaySummary.totalWords))}{' '}
                {wordsToPages(todaySummary.totalWords) === 1 ? t('page') : t('pages')}
              </span>
            </div>
          ) : (
            <span
              className={cn(
                'text-xs whitespace-nowrap',
                isDarkMode ? 'text-slate-500' : 'text-[#4e3621]',
              )}
            >
              {t('noReadingLoggedToday')}
            </span>
          )}

          {onOpenFullTimeline && (
            <button
              type="button"
              onClick={onOpenFullTimeline}
                className={cn(
                  'h-6.5 px-2.5 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                  prefersReducedMotion ? 'transition-none' : 'transition-all',
                  isDarkMode
                    ? 'bg-[#1d2028] border-[#2e3442] text-slate-200 hover:bg-[#262b36]'
                    : 'light-vellum-btn',
                )}
            >
              Full Timeline
            </button>
          )}
        </div>
      </div>

      {/* Compact Book Color Legend for Today */}
      {todaySummary.books.length > 0 && (
        <div
          className={cn(
            'mt-2 pt-1.5 border-t flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] tabular-nums',
            variant === 'strip'
              ? isDarkMode
                ? 'border-[#1f232d]'
                : 'border-[#8f6d42]/25'
              : isDarkMode
                ? 'border-[#232732]'
                : 'border-[#8f6d43]/35',
          )}
        >
          {todaySummary.books.map((book) => {
            const isLegendHovered = hoveredNovelId === book.novelId;
            const label = (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <svg
                  viewBox="0 0 10 10"
                  className="w-2 h-2 shrink-0"
                  aria-hidden="true"
                >
                  <rect
                    x={0.5}
                    y={0.5}
                    width={9}
                    height={9}
                    rx={1.5}
                    fill={book.color.cardColor}
                    stroke={
                      isDarkMode && book.color.needsLightRingInDark
                        ? 'rgba(255,255,255,0.32)'
                        : 'rgba(0,0,0,0.12)'
                    }
                    strokeWidth={1}
                  />
                </svg>
                <span
                  className={cn(
                    'font-medium truncate max-w-[170px]',
                    isDarkMode ? 'text-slate-200' : 'text-[#21150c]',
                  )}
                >
                  {book.novelTitle}
                </span>
                <span
                  className={isDarkMode ? 'text-slate-400' : 'text-[#665c50]'}
                >
                  · {formatSessionDuration(book.seconds)}
                </span>
              </span>
            );

            const legendPopover = isLegendHovered ? (
              <div
                role="tooltip"
                className={cn(
                  'pointer-events-none absolute left-0 top-full mt-2 z-[95] border px-3 py-2.5 shadow-xl text-xs font-sans w-64 rounded-lg text-left',
                  isDarkMode
                    ? 'bg-[#15171c] border-[#2e3442] text-slate-100'
                    : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]',
                )}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <TooltipBookCover
                    key={book.novelId}
                    coverImage={book.coverImage}
                    title={book.novelTitle}
                    cardColor={book.color.cardColor}
                    isDarkMode={isDarkMode}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-serif font-bold text-sm leading-tight truncate">
                      {book.novelTitle}
                    </div>
                    {book.novelAuthor && (
                      <div
                        className={cn(
                          'text-[11px] truncate',
                          isDarkMode ? 'text-slate-400' : 'text-[#665c50]',
                        )}
                      >
                        {book.novelAuthor}
                      </div>
                    )}
                    <div
                      className={cn(
                        'text-[11px] tabular-nums pt-0.5',
                        isDarkMode ? 'text-slate-300' : 'text-[#332112]',
                      )}
                    >
                      <span className="font-semibold">
                        {formatSessionDuration(book.seconds)}
                      </span>{' '}
                      · {book.sessionsCount}{' '}
                      {book.sessionsCount === 1 ? 'session' : 'sessions'} ·{' '}
                      {formatPageCount(wordsToPages(book.words))}{' '}
                      {wordsToPages(book.words) === 1 ? 'page' : 'pages'}
                    </div>
                  </div>
                </div>
              </div>
            ) : null;

            return onSelectSession || onSelectNovel ? (
              <div key={book.novelId} className="relative inline-flex items-center">
                {legendPopover}
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectSession) {
                      onSelectSession(book.latestSession);
                    } else {
                      onSelectNovel?.(book.novelId);
                    }
                  }}
                  onMouseEnter={() => setHoveredNovelId(book.novelId)}
                  onMouseLeave={() =>
                    setHoveredNovelId((prev) =>
                      prev === book.novelId ? null : prev,
                    )
                  }
                  onFocus={() => setHoveredNovelId(book.novelId)}
                  onBlur={() =>
                    setHoveredNovelId((prev) =>
                      prev === book.novelId ? null : prev,
                    )
                  }
                  className="inline-flex items-center hover:underline underline-offset-4 cursor-pointer"
                >
                  {label}
                </button>
              </div>
            ) : (
              <span
                key={book.novelId}
                onMouseEnter={() => setHoveredNovelId(book.novelId)}
                onMouseLeave={() =>
                  setHoveredNovelId((prev) =>
                    prev === book.novelId ? null : prev,
                  )
                }
                className="relative inline-flex items-center"
              >
                {legendPopover}
                {label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

