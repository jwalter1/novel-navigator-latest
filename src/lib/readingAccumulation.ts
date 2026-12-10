import { useEffect, useMemo, useState } from 'react';
import {
  WORDS_PER_PAGE,
  getLocalDateKey,
  getReadingStats,
  shiftLocalDateKey,
  subscribeToReadingStats,
  wordsToPages,
} from '../services/readingStatsService';
import {
  getReadingHistoryEntries,
  subscribeToReadingHistory,
} from '../services/readingHistoryService';
import {
  getReadingSessions,
  subscribeToReadingSessions,
} from '../services/readingSessionsService';

export type ReadingAccumulationMetric = 'pages' | 'time';
export type ReadingAccumulationRange = '30d' | '90d' | 'all';

export interface AccumulationDayPoint {
  dateKey: string;
  label: string;
  fullDate: string;
  dayWords: number;
  dayPages: number;
  daySeconds: number;
  dayMinutes: number;
  cumulativeWords: number;
  cumulativePages: number;
  cumulativePagesRounded: number;
  cumulativeSeconds: number;
  cumulativeMinutes: number;
  books: string[];
}

export interface ReadingAccumulationSeries {
  points: AccumulationDayPoint[];
  totalWords: number;
  totalPages: number;
  totalSeconds: number;
  totalMinutes: number;
  activeDays: number;
  firstActivityDateKey: string | null;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function diffLocalDays(startKey: string, endKey: string): number {
  const start = parseLocalDateKey(startKey).getTime();
  const end = parseLocalDateKey(endKey).getTime();
  return Math.round((end - start) / (24 * 60 * 60 * 1000));
}

export function computeReadingAccumulationSeries(
  uid?: string | null,
  referenceDate: Date = new Date(),
): ReadingAccumulationSeries {
  const stats = getReadingStats(uid);
  const historyEntries = getReadingHistoryEntries(uid);
  const sessions = getReadingSessions(uid);
  const todayKey = getLocalDateKey(referenceDate);

  const dayAggregates = new Map<
    string,
    {
      statsWords: number;
      historyWords: number;
      sessionWords: number;
      statsSeconds: number;
      sessionSeconds: number;
      books: Set<string>;
    }
  >();

  const ensureDay = (dateKey: string) => {
    let rec = dayAggregates.get(dateKey);
    if (!rec) {
      rec = {
        statsWords: 0,
        historyWords: 0,
        sessionWords: 0,
        statsSeconds: 0,
        sessionSeconds: 0,
        books: new Set<string>(),
      };
      dayAggregates.set(dateKey, rec);
    }
    return rec;
  };

  for (const [dateKey, raw] of Object.entries(stats.dailyActivity || {})) {
    if (!DATE_KEY_RE.test(dateKey) || dateKey > todayKey) continue;
    const words = Math.max(0, Math.floor(Number(raw?.words) || 0));
    const seconds = Math.max(0, Math.floor(Number(raw?.seconds) || 0));
    if (words > 0 || seconds > 0) {
      const rec = ensureDay(dateKey);
      rec.statsWords = Math.max(rec.statsWords, words);
      rec.statsSeconds = Math.max(rec.statsSeconds, seconds);
    }
  }

  for (const entry of historyEntries) {
    const dateKey =
      entry.dateKey && DATE_KEY_RE.test(entry.dateKey)
        ? entry.dateKey
        : entry.readAt > 0
          ? getLocalDateKey(new Date(entry.readAt))
          : '';
    if (!dateKey || dateKey > todayKey) continue;
    const rec = ensureDay(dateKey);
    rec.historyWords += Math.max(0, Math.floor(Number(entry.wordCount) || 0));
    if (entry.novelTitle) {
      rec.books.add(entry.novelTitle);
    }
  }

  for (const session of sessions) {
    if (!session.endedAt || session.endedAt <= 0) continue;
    const dateKey = getLocalDateKey(new Date(session.endedAt));
    if (!DATE_KEY_RE.test(dateKey) || dateKey > todayKey) continue;
    const rec = ensureDay(dateKey);
    rec.sessionWords += Math.max(0, Math.floor(Number(session.wordsRead) || 0));
    rec.sessionSeconds += Math.max(0, Math.floor(Number(session.durationSeconds) || 0));
    if (session.novelTitle) {
      rec.books.add(session.novelTitle);
    }
  }

  const activeKeys = Array.from(dayAggregates.keys())
    .filter((k) => {
      if (k < '2020-01-01' || k > todayKey) return false;
      const r = dayAggregates.get(k)!;
      return (
        Math.max(r.statsWords, r.historyWords, r.sessionWords) > 0 ||
        Math.max(r.statsSeconds, r.sessionSeconds) > 0
      );
    })
    .sort();

  const firstActivityDateKey = activeKeys.length > 0 ? activeKeys[0] : null;
  const minWindowStart = shiftLocalDateKey(todayKey, -13);
  const clampedEarliest = firstActivityDateKey
    ? diffLocalDays(firstActivityDateKey, todayKey) > 1095
      ? shiftLocalDateKey(todayKey, -1095)
      : firstActivityDateKey
    : minWindowStart;

  const startKey =
    firstActivityDateKey && firstActivityDateKey > minWindowStart
      ? shiftLocalDateKey(
          firstActivityDateKey,
          -Math.min(6, Math.max(1, 13 - diffLocalDays(firstActivityDateKey, todayKey))),
        )
      : clampedEarliest < minWindowStart
        ? clampedEarliest
        : minWindowStart;

  const totalSpanDays = Math.max(1, Math.min(1100, diffLocalDays(startKey, todayKey)));
  const points: AccumulationDayPoint[] = [];

  let cumulativeWords = 0;
  let cumulativeSeconds = 0;
  let activeDays = 0;

  if (firstActivityDateKey && firstActivityDateKey < startKey) {
    for (const k of activeKeys) {
      if (k >= startKey) break;
      const r = dayAggregates.get(k)!;
      const dw = Math.max(r.statsWords, r.historyWords, r.sessionWords);
      const ds = Math.max(r.statsSeconds, r.sessionSeconds);
      cumulativeWords += dw;
      cumulativeSeconds += ds;
      if (dw > 0 || ds > 0) activeDays += 1;
    }
  }

  const includesMultipleYears = startKey.slice(0, 4) !== todayKey.slice(0, 4);

  for (let i = 0; i <= totalSpanDays; i++) {
    const dateKey = shiftLocalDateKey(startKey, i);
    const rec = dayAggregates.get(dateKey);
    const dayWords = rec
      ? Math.max(rec.statsWords, rec.historyWords, rec.sessionWords)
      : 0;
    const daySeconds = rec
      ? Math.max(rec.statsSeconds, rec.sessionSeconds)
      : 0;

    if (dayWords > 0 || daySeconds > 0) {
      activeDays += 1;
    }

    cumulativeWords += dayWords;
    cumulativeSeconds += daySeconds;

    const date = parseLocalDateKey(dateKey);
    const label = includesMultipleYears
      ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' })
      : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const fullDate = date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    points.push({
      dateKey,
      label,
      fullDate,
      dayWords,
      dayPages: Math.round((dayWords / WORDS_PER_PAGE) * 10) / 10,
      daySeconds,
      dayMinutes: Math.round((daySeconds / 60) * 10) / 10,
      cumulativeWords,
      cumulativePages: Math.round((cumulativeWords / WORDS_PER_PAGE) * 10) / 10,
      cumulativePagesRounded: wordsToPages(cumulativeWords),
      cumulativeSeconds,
      cumulativeMinutes: Math.round((cumulativeSeconds / 60) * 10) / 10,
      books: rec ? Array.from(rec.books) : [],
    });
  }

  return {
    points,
    totalWords: cumulativeWords,
    totalPages: wordsToPages(cumulativeWords),
    totalSeconds: cumulativeSeconds,
    totalMinutes: Math.floor(cumulativeSeconds / 60),
    activeDays,
    firstActivityDateKey,
  };
}

export function useReadingAccumulationData(uid?: string | null): ReadingAccumulationSeries {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const unsubStats = subscribeToReadingStats(bump);
    const unsubHistory = subscribeToReadingHistory(bump);
    const unsubSessions = subscribeToReadingSessions(bump);
    return () => {
      unsubStats();
      unsubHistory();
      unsubSessions();
    };
  }, [uid]);

  return useMemo(() => computeReadingAccumulationSeries(uid), [uid, version]);
}
