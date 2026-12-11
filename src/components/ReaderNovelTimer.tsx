import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Pause } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getReadingSessions,
  subscribeToReadingSessions,
} from '../services/readingSessionsService';
import { formatSessionDuration } from '../lib/formatSessionDuration';

interface ReaderNovelTimerProps {
  novelId: string;
  novelTitle?: string;
  uid?: string | null;
  isPaused?: boolean;
  getCurrentSessionSeconds: () => number;
  onOpenSessionLog?: () => void;
}

export function formatNovelTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export const ReaderNovelTimer: React.FC<ReaderNovelTimerProps> = ({
  novelId,
  novelTitle,
  uid,
  isPaused = false,
  getCurrentSessionSeconds,
  onOpenSessionLog,
}) => {
  const [sessionsVersion, setSessionsVersion] = useState(0);
  const [liveSessionSeconds, setLiveSessionSeconds] = useState<number>(() =>
    getCurrentSessionSeconds(),
  );

  useEffect(() => {
    setSessionsVersion((v) => v + 1);
    const syncAll = () => {
      setSessionsVersion((v) => v + 1);
      const next = getCurrentSessionSeconds();
      setLiveSessionSeconds((prev) => (prev === next ? prev : next));
    };
    const unsubscribe = subscribeToReadingSessions(syncAll);
    window.addEventListener('reading-session-lifecycle', syncAll);
    return () => {
      unsubscribe();
      window.removeEventListener('reading-session-lifecycle', syncAll);
    };
  }, [novelId, uid, getCurrentSessionSeconds]);

  const historicalSeconds = useMemo(() => {
    if (!novelId) return 0;
    const sessions = getReadingSessions(uid);
    let total = 0;
    for (const session of sessions) {
      if (session.novelId === novelId) {
        total += session.durationSeconds;
      }
    }
    return total;
  }, [novelId, uid, sessionsVersion]);

  useEffect(() => {
    let intervalId: number | null = null;

    const syncLiveSeconds = () => {
      const next = getCurrentSessionSeconds();
      setLiveSessionSeconds((prev) => (prev === next ? prev : next));
    };

    const startTicker = () => {
      if (intervalId !== null || isPaused) return;
      intervalId = window.setInterval(syncLiveSeconds, 1000);
    };

    const stopTicker = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      syncLiveSeconds();
      if (document.visibilityState === 'visible' && !isPaused) {
        startTicker();
      } else {
        stopTicker();
      }
    };

    syncLiveSeconds();
    if (
      !isPaused &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      startTicker();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopTicker();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [novelId, isPaused, getCurrentSessionSeconds]);

  const totalSeconds = historicalSeconds + liveSessionSeconds;
  const formattedClock = formatNovelTimerClock(totalSeconds);
  const readableDuration = formatSessionDuration(totalSeconds);
  const pausedSuffix = isPaused ? ' (Paused)' : '';
  const label = novelTitle
    ? `Total reading time in ${novelTitle}: ${readableDuration}${pausedSuffix}${onOpenSessionLog ? ' — View Session Log' : ''}`
    : `Total reading time in this novel: ${readableDuration}${pausedSuffix}${onOpenSessionLog ? ' — View Session Log' : ''}`;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onOpenSessionLog?.();
      }}
      className={`bg-[#16120e]/70 border backdrop-blur-md px-3 py-1 tracking-wider text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors font-mono tabular-nums ${
        isPaused
          ? 'text-[#b8afa2]/75 border-[#96784e]/20'
          : 'text-[#ece6dd]/85 border-[#96784e]/25'
      }`}
    >
      {isPaused ? (
        <Pause className="w-3 h-3 text-[#d4c5b0]/65 shrink-0" />
      ) : (
        <Clock className="w-3 h-3 text-[#d4c5b0]/80 shrink-0" />
      )}
      <span>{formattedClock}</span>
    </Button>
  );
};
