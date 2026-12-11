import React, { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Clock3, FileText, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  WORDS_PER_PAGE,
  formatHoursAndMinutes,
  formatPageCount,
  wordsToPages,
} from '../services/readingStatsService';
import {
  AccumulationDayPoint,
  ReadingAccumulationMetric,
  ReadingAccumulationRange,
  ReadingAccumulationSeries,
  useReadingAccumulationData,
} from '../lib/readingAccumulation';
import { formatSessionDuration } from './ReadingSessionSummaryModal';

export type {
  AccumulationDayPoint,
  ReadingAccumulationMetric,
  ReadingAccumulationRange,
  ReadingAccumulationSeries,
};

const CHART_MARGIN = { top: 10, right: 8, left: 0, bottom: 0 };
const TOOLTIP_WRAPPER_STYLE: React.CSSProperties = {
  pointerEvents: 'none',
  zIndex: 40,
};

function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe === 0) return '0m';
  if (safe < 60) return formatSessionDuration(safe);
  return formatHoursAndMinutes(safe / 60);
}

function formatPagesAxisTick(val: number): string {
  if (val >= 1000) {
    const k = val / 1000;
    return `${k >= 10 ? Math.round(k) : Number(k.toFixed(1))}k`;
  }
  return Math.round(val).toLocaleString();
}

function formatTimeAxisTick(minutes: number): string {
  if (minutes <= 0) return '0m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = minutes / 60;
  if (hrs >= 10 || Math.abs(hrs - Math.round(hrs)) < 0.05) {
    return `${Math.round(hrs)}h`;
  }
  return `${Number(hrs.toFixed(1))}h`;
}

interface AccumulationTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: AccumulationDayPoint }>;
  metric: ReadingAccumulationMetric;
  isDarkMode?: boolean;
}

const AccumulationTooltip: React.FC<AccumulationTooltipProps> = ({
  active,
  payload,
  metric,
  isDarkMode,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const isTime = metric === 'time';
  const totalLabel = isTime
    ? formatDurationCompact(point.cumulativeSeconds)
    : `${formatPageCount(point.cumulativePagesRounded)} ${
        point.cumulativePagesRounded === 1 ? 'page' : 'pages'
      }`;

  const dayGainLabel = isTime
    ? point.daySeconds > 0
      ? `+${formatDurationCompact(point.daySeconds)} that day`
      : 'No reading logged'
    : point.dayWords > 0
      ? point.dayPages >= 1
        ? `+${formatPageCount(Math.round(point.dayPages))} ${
            Math.round(point.dayPages) === 1 ? 'page' : 'pages'
          } that day`
        : `+${point.dayWords.toLocaleString()} words that day`
      : 'No reading logged';

  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2 shadow-lg text-xs font-sans min-w-[168px] max-w-[230px]',
        isDarkMode
          ? 'bg-[#1a1612]/96 border-[#383027] text-[#ece6dd]'
          : 'bg-[#decaa9]/98 border-[#dcd2c3] text-[#1b1109]',
      )}
    >
      <div
        className={cn(
          'text-[11px] font-medium mb-1',
          isDarkMode ? 'text-[#a89e90]' : 'text-[#6b6257]',
        )}
      >
        {point.fullDate}
      </div>

      <div className="flex items-baseline justify-between gap-3 tabular-nums">
        <span className={cn('text-[11px]', isDarkMode ? 'text-[#9c9284]' : 'text-[#6b6257]')}>
          Cumulative
        </span>
        <span className="font-semibold">{totalLabel}</span>
      </div>

      <div
        className={cn(
          'mt-0.5 text-[11px] tabular-nums',
          (isTime ? point.daySeconds : point.dayWords) > 0
            ? isTime
              ? isDarkMode
                ? 'text-teal-300'
                : 'text-teal-700'
              : isDarkMode
                ? 'text-amber-300'
                : 'text-amber-700'
            : isDarkMode
              ? 'text-[#7c7367]'
              : 'text-[#8a8073]',
        )}
      >
        {dayGainLabel}
      </div>

      {point.books.length > 0 && (
        <div
          className={cn(
            'mt-1.5 pt-1.5 border-t text-[11px] truncate',
            isDarkMode
              ? 'border-[#2c251e] text-[#b8afa2]'
              : 'border-[#ebe4d9] text-[#5c5348]',
          )}
        >
          {point.books.slice(0, 2).join(' · ')}
          {point.books.length > 2 ? ` +${point.books.length - 2}` : ''}
        </div>
      )}
    </div>
  );
};

export interface ReadingAccumulationChartProps {
  uid?: string | null;
  isDarkMode?: boolean;
  metric: ReadingAccumulationMetric;
  onMetricChange?: (metric: ReadingAccumulationMetric) => void;
  range?: ReadingAccumulationRange;
  onRangeChange?: (range: ReadingAccumulationRange) => void;
  compact?: boolean;
  height?: number;
  seriesOverride?: ReadingAccumulationSeries;
  showMetricToggle?: boolean;
}

export const ReadingAccumulationChart: React.FC<ReadingAccumulationChartProps> = ({
  uid,
  isDarkMode = false,
  metric,
  onMetricChange,
  range: controlledRange,
  onRangeChange,
  compact = false,
  height,
  seriesOverride,
  showMetricToggle = true,
}) => {
  const [internalRange, setInternalRange] = useState<ReadingAccumulationRange>('30d');
  const activeRange = controlledRange ?? internalRange;
  const setActiveRange = (next: ReadingAccumulationRange) => {
    if (onRangeChange) {
      onRangeChange(next);
    } else {
      setInternalRange(next);
    }
  };

  const liveSeries = useReadingAccumulationData(seriesOverride ? undefined : uid);
  const series = seriesOverride ?? liveSeries;
  const rawId = useId();
  const gradientId = `acc-area-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const visiblePoints = useMemo(() => {
    const all = series.points;
    if (all.length === 0) return [];
    if (activeRange === 'all') return all;
    const windowDays = activeRange === '30d' ? 30 : 90;
    if (all.length <= windowDays) return all;
    return all.slice(-windowDays);
  }, [series.points, activeRange]);

  const periodStats = useMemo(() => {
    if (visiblePoints.length === 0) {
      return {
        periodWords: 0,
        periodPages: 0,
        periodSeconds: 0,
        periodActiveDays: 0,
      };
    }
    let periodWords = 0;
    let periodSeconds = 0;
    let periodActiveDays = 0;
    for (const pt of visiblePoints) {
      periodWords += pt.dayWords;
      periodSeconds += pt.daySeconds;
      if (pt.dayWords > 0 || pt.daySeconds > 0) {
        periodActiveDays += 1;
      }
    }
    return {
      periodWords,
      periodPages: wordsToPages(periodWords),
      periodSeconds,
      periodActiveDays,
    };
  }, [visiblePoints]);

  const isTime = metric === 'time';
  const hasAnyMetricData = isTime ? series.totalSeconds > 0 : series.totalWords > 0;
  const dataKey = isTime ? 'cumulativeMinutes' : 'cumulativePages';

  const yDomain = useMemo<[number, number]>(() => {
    if (visiblePoints.length === 0) return [0, 10];
    let minVal = Infinity;
    let maxVal = 0;
    for (const pt of visiblePoints) {
      const val = isTime ? pt.cumulativeMinutes : pt.cumulativePages;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
    if (maxVal <= 0) return [0, isTime ? 30 : 10];
    const upper = Math.ceil(maxVal * 1.12);
    const lower =
      minVal > 0 && minVal > maxVal * 0.55
        ? Math.max(0, Math.floor(minVal * 0.92))
        : 0;
    return [lower, Math.max(lower + 1, upper)];
  }, [visiblePoints, isTime]);

  const strokeColor = isTime
    ? isDarkMode
      ? '#2dd4bf'
      : '#0d9488'
    : isDarkMode
      ? '#f59e0b'
      : '#d97706';

  const tickStyle = useMemo(
    () => ({ fontSize: 10, fill: isDarkMode ? '#9c9284' : '#78716c' }),
    [isDarkMode],
  );
  const axisLineStyle = useMemo(
    () => ({ stroke: isDarkMode ? '#2e2822' : '#e2dad0' }),
    [isDarkMode],
  );

  const chartHeight = height ?? (compact ? 176 : 256);

  const rangeLabel =
    activeRange === '30d' ? '30d' : activeRange === '90d' ? '90d' : 'all time';

  const avgPerActiveDay = useMemo(() => {
    if (periodStats.periodActiveDays <= 0) return null;
    if (isTime) {
      const avgSec = periodStats.periodSeconds / periodStats.periodActiveDays;
      return `${formatDurationCompact(avgSec)}/active day`;
    }
    const avgPages =
      periodStats.periodWords / WORDS_PER_PAGE / periodStats.periodActiveDays;
    return `${formatPageCount(Math.max(1, Math.round(avgPages)))} ${
      Math.round(avgPages) === 1 ? 'page' : 'pages'
    }/active day`;
  }, [periodStats, isTime]);

  return (
    <div className={cn('space-y-2.5 font-sans', compact ? 'text-xs' : 'text-sm')}>
      {/* Controls Row: Metric Toggle + Time Range */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showMetricToggle && onMetricChange ? (
          <div
            role="group"
            aria-label="Accumulation metric"
            className={cn(
              'inline-flex items-center p-0.5 rounded-lg border shrink-0',
              isDarkMode
                ? 'bg-[#120f0c] border-[#2e2822]'
                : 'bg-[#f4f0e8] border-[#e2dad0]',
            )}
          >
            <button
              type="button"
              aria-pressed={metric === 'pages'}
              onClick={() => onMetricChange('pages')}
              className={cn(
                'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                metric === 'pages'
                  ? isDarkMode
                    ? 'bg-[#2a231c] text-white shadow-sm'
                    : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                  : isDarkMode
                    ? 'text-[#9c9284] hover:text-white'
                    : 'text-[#5c5348] hover:text-[#241910]',
              )}
            >
              <FileText className="w-3 h-3 shrink-0" />
              <span>Pages</span>
            </button>
            <button
              type="button"
              aria-pressed={metric === 'time'}
              onClick={() => onMetricChange('time')}
              className={cn(
                'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                metric === 'time'
                  ? isDarkMode
                    ? 'bg-[#2a231c] text-white shadow-sm'
                    : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                  : isDarkMode
                    ? 'text-[#9c9284] hover:text-white'
                    : 'text-[#5c5348] hover:text-[#241910]',
              )}
            >
              <Clock3 className="w-3 h-3 shrink-0" />
              <span>Time</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium">
            <TrendingUp
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: strokeColor }}
            />
            <span>{isTime ? 'Cumulative Reading Time' : 'Cumulative Pages Read'}</span>
          </div>
        )}

        <div
          role="group"
          aria-label="Accumulation time range"
          className={cn(
            'inline-flex items-center p-0.5 rounded-lg border shrink-0',
            isDarkMode
              ? 'bg-[#120f0c] border-[#2e2822]'
              : 'bg-[#f4f0e8] border-[#e2dad0]',
          )}
        >
          {(
            [
              { id: '30d', label: '30D' },
              { id: '90d', label: '90D' },
              { id: 'all', label: 'All' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={activeRange === opt.id}
              onClick={() => setActiveRange(opt.id)}
              className={cn(
                'px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums',
                activeRange === opt.id
                  ? isDarkMode
                    ? 'bg-[#2a231c] text-white shadow-sm'
                    : 'bg-[#decaa9] text-[#1b1109] shadow-sm'
                  : isDarkMode
                    ? 'text-[#9c9284] hover:text-white'
                    : 'text-[#5c5348] hover:text-[#241910]',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quiet Unboxed Summary Strip */}
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums',
          isDarkMode ? 'text-[#a89e90]' : 'text-[#6b6257]',
        )}
      >
        <span>
          <strong className={cn('font-semibold', isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]')}>
            {isTime
              ? formatDurationCompact(series.totalSeconds)
              : `${formatPageCount(series.totalPages)} ${
                  series.totalPages === 1 ? 'page' : 'pages'
                }`}
          </strong>{' '}
          total
        </span>
        {activeRange !== 'all' &&
          (isTime ? periodStats.periodSeconds > 0 : periodStats.periodWords > 0) && (
            <>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span
                className={cn(
                  'font-medium',
                  isTime
                    ? isDarkMode
                      ? 'text-teal-300'
                      : 'text-teal-700'
                    : isDarkMode
                      ? 'text-amber-300'
                      : 'text-amber-700',
                )}
              >
                +
                {isTime
                  ? formatDurationCompact(periodStats.periodSeconds)
                  : `${formatPageCount(periodStats.periodPages)} ${
                      periodStats.periodPages === 1 ? 'page' : 'pages'
                    }`}{' '}
                in {rangeLabel}
              </span>
            </>
          )}
        {periodStats.periodActiveDays > 0 && (
          <>
            <span aria-hidden="true" className="opacity-45">·</span>
            <span>
              {periodStats.periodActiveDays}{' '}
              {periodStats.periodActiveDays === 1 ? 'active day' : 'active days'}
            </span>
          </>
        )}
        {avgPerActiveDay && (
          <>
            <span aria-hidden="true" className="opacity-45">·</span>
            <span>{avgPerActiveDay}</span>
          </>
        )}
      </div>

      {/* Cumulative Area Chart */}
      {hasAnyMetricData ? (
        <div style={{ height: `${chartHeight}px` }} className="w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={visiblePoints} margin={CHART_MARGIN}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={strokeColor}
                    stopOpacity={isDarkMode ? 0.34 : 0.24}
                  />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={isDarkMode ? '#2c251e' : '#ece6dc'}
              />
              <XAxis
                dataKey="label"
                tick={tickStyle}
                tickLine={false}
                axisLine={axisLineStyle}
                minTickGap={compact ? 26 : 36}
              />
              <YAxis
                domain={yDomain}
                width={isTime ? 42 : 38}
                tickFormatter={isTime ? formatTimeAxisTick : formatPagesAxisTick}
                tick={tickStyle}
                tickLine={false}
                axisLine={false}
                tickCount={4}
              />
              <Tooltip
                isAnimationActive={false}
                animationDuration={0}
                wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                cursor={{
                  stroke: isDarkMode ? '#4a3f34' : '#cfc5b6',
                  strokeWidth: 1,
                  strokeDasharray: '3 3',
                }}
                content={
                  <AccumulationTooltip metric={metric} isDarkMode={isDarkMode} />
                }
              />
              <Area
                type="monotone"
                dataKey={dataKey}
                stroke={strokeColor}
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                isAnimationActive={false}
                activeDot={{
                  r: 4,
                  fill: strokeColor,
                  stroke: isDarkMode ? '#1a1612' : '#ffffff',
                  strokeWidth: 2,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div
          style={{ height: `${Math.max(120, chartHeight - 28)}px` }}
          className={cn(
            'w-full rounded-lg border border-dashed flex flex-col items-center justify-center text-center px-5 gap-1.5',
            isDarkMode
              ? 'border-[#2e2822] bg-[#14110e]/70 text-[#9c9284]'
              : 'border-[#e2dad0] bg-[#d6bf9b]/80 text-[#6b6257]',
          )}
        >
          <TrendingUp className="w-4 h-4 opacity-60" />
          <p className="text-xs font-medium">
            No {isTime ? 'reading time' : 'pages'} recorded yet
          </p>
          <p className="text-[11px] opacity-80 max-w-[260px]">
            Open any book to start tracking your cumulative{' '}
            {isTime ? 'reading time' : 'pages read'} over time.
          </p>
        </div>
      )}
    </div>
  );
};
