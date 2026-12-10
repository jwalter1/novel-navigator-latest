import React, { useId, useMemo } from 'react';
import { cn } from '@/lib/utils';
import type {
  AccumulationDayPoint,
  ReadingAccumulationMetric,
} from '../lib/readingAccumulation';

interface MiniAccumulationSparklineProps {
  points: AccumulationDayPoint[];
  metric?: ReadingAccumulationMetric;
  isDarkMode?: boolean;
  isActive?: boolean;
  className?: string;
}

export const MiniAccumulationSparkline: React.FC<MiniAccumulationSparklineProps> = ({
  points,
  metric = 'pages',
  isDarkMode = false,
  isActive = false,
  className,
}) => {
  const rawId = useId();
  const gradId = `mini-acc-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const { linePath, areaPath, lastX, lastY, hasData } = useMemo(() => {
    const slice = points.slice(-30);
    const w = 26;
    const h = 13;
    const padX = 1.5;
    const padTop = 2;
    const padBottom = 1.5;
    const innerW = w - padX * 2;
    const innerH = h - padTop - padBottom;

    if (slice.length < 2) {
      const y = h - padBottom;
      return {
        linePath: `M ${padX} ${y} L ${w - padX} ${y}`,
        areaPath: '',
        lastX: w - padX,
        lastY: y,
        hasData: false,
      };
    }

    const values = slice.map((pt) =>
      metric === 'time' ? pt.cumulativeSeconds : pt.cumulativeWords,
    );
    const maxVal = Math.max(...values);
    const minVal = Math.min(...values);
    const hasActivity = maxVal > 0;
    const floorVal = minVal === maxVal ? 0 : minVal * 0.85;
    const span = Math.max(1, maxVal - floorVal);

    const coords = values.map((val, idx) => {
      const x = padX + (idx / Math.max(1, values.length - 1)) * innerW;
      const norm = hasActivity ? Math.max(0, Math.min(1, (val - floorVal) / span)) : 0;
      const y = padTop + (1 - norm) * innerH;
      return { x, y };
    });

    const line = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const baselineY = (h - padBottom).toFixed(1);
    const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY} L ${coords[0].x.toFixed(1)} ${baselineY} Z`;

    return {
      linePath: line,
      areaPath: hasActivity ? area : '',
      lastX: coords[coords.length - 1].x,
      lastY: coords[coords.length - 1].y,
      hasData: hasActivity,
    };
  }, [points, metric]);

  const strokeColor =
    metric === 'time'
      ? isDarkMode
        ? '#2dd4bf'
        : '#0d9488'
      : isDarkMode
        ? '#fbbf24'
        : '#d97706';

  return (
    <svg
      width="26"
      height="13"
      viewBox="0 0 26 13"
      fill="none"
      aria-hidden="true"
      className={cn(
        'shrink-0 transition-opacity',
        isActive ? 'opacity-100' : 'opacity-80 hover:opacity-100',
        className,
      )}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity={isDarkMode ? 0.38 : 0.28} />
          <stop offset="100%" stopColor={strokeColor} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
      <path
        d={linePath}
        stroke={hasData ? strokeColor : isDarkMode ? '#64748b' : '#94a3b8'}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {hasData && <circle cx={lastX} cy={lastY} r="1.75" fill={strokeColor} />}
    </svg>
  );
};
