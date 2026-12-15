import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, Wifi, BookCheck, HardDriveDownload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  useOfflineBooks,
  useOfflineMode,
  usePendingSyncCount,
} from '../hooks/useOfflineMode';

export interface OfflineIndicatorProps {
  isDarkMode?: boolean;
  activeUserId?: string | null;
  onOpenOfflineLibrary?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isDarkMode = true,
  activeUserId = null,
  onOpenOfflineLibrary,
}) => {
  const {
    isOffline,
    manualOfflineMode,
    reason,
    setManualOffline,
  } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const pendingSyncCount = usePendingSyncCount(activeUserId);

  const [showReconnectedToast, setShowReconnectedToast] = useState(false);
  const [isDismissedForSession, setIsDismissedForSession] = useState(false);
  const wasOfflineRef = useRef<boolean>(isOffline);

  useEffect(() => {
    const prevOffline = wasOfflineRef.current;
    wasOfflineRef.current = isOffline;

    if (isOffline) {
      setShowReconnectedToast(false);
      setIsDismissedForSession(false);
      return;
    }

    if (prevOffline && !isOffline) {
      setShowReconnectedToast(true);
      const timer = window.setTimeout(() => {
        setShowReconnectedToast(false);
      }, 4500);
      return () => window.clearTimeout(timer);
    }
  }, [isOffline]);

  const uniqueOfflineBookCount = new Set(offlineBooks.map((b) => b.novelId)).size;

  if (!isOffline && !showReconnectedToast) {
    return null;
  }

  if (!isOffline && showReconnectedToast) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          'fixed bottom-4 left-4 z-[130] flex items-center gap-2.5 rounded-lg px-3.5 py-2 text-xs font-sans font-medium shadow-xl border backdrop-blur-md transition-all',
          isDarkMode
            ? 'bg-emerald-950/92 border-emerald-600/50 text-emerald-100'
            : 'bg-emerald-900/95 border-emerald-500/50 text-emerald-50',
        )}
      >
        <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          {pendingSyncCount > 0
            ? `Back online — syncing ${pendingSyncCount} queued ${
                pendingSyncCount === 1 ? 'change' : 'changes'
              }…`
            : 'Back online — cloud sync restored'}
        </span>
      </div>
    );
  }

  if (isDismissedForSession) {
    return (
      <button
        type="button"
        onClick={() => setIsDismissedForSession(false)}
        aria-label="Expand Offline Mode status"
        title="Offline Mode active — click for options"
        className={cn(
          'fixed bottom-4 left-4 z-[130] flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-sans font-medium shadow-lg border backdrop-blur-md cursor-pointer transition-colors',
          isDarkMode
            ? 'bg-[#211a13]/95 border-amber-600/50 text-amber-200 hover:bg-[#2c2218]'
            : 'bg-[#3b2917]/95 border-amber-500/60 text-amber-100 hover:bg-[#4b351e]',
        )}
      >
        <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span>Offline</span>
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed bottom-4 left-4 right-4 sm:right-auto z-[130] flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3.5 py-2 text-xs font-sans shadow-xl border backdrop-blur-md max-w-[calc(100vw-2rem)]',
        isDarkMode
          ? 'bg-[#1f1914]/95 border-amber-600/55 text-[#f4eadc]'
          : 'bg-[#2c1e12]/95 border-amber-500/60 text-[#fbf3e4]',
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="font-semibold text-amber-300 shrink-0">
          Offline Mode
        </span>
        <span className="opacity-80 truncate">
          {reason === 'manual' ? 'Manual' : 'No internet'}
        </span>
      </div>

      <div className="flex items-center gap-2 text-[11px] opacity-85 tabular-nums">
        <span className="inline-flex items-center gap-1">
          <BookCheck className="w-3 h-3 text-emerald-400 shrink-0" />
          {uniqueOfflineBookCount}{' '}
          {uniqueOfflineBookCount === 1 ? 'book' : 'books'} ready
        </span>
        {pendingSyncCount > 0 && (
          <span className="text-amber-300">
            · {pendingSyncCount} queued
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 ml-auto sm:ml-1">
        {onOpenOfflineLibrary && (
          <button
            type="button"
            onClick={onOpenOfflineLibrary}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-medium transition-colors cursor-pointer"
          >
            <HardDriveDownload className="w-3 h-3" />
            <span>Offline Library</span>
          </button>
        )}

        {manualOfflineMode && reason === 'manual' && (
          <button
            type="button"
            onClick={() => setManualOffline(false)}
            className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-medium transition-colors cursor-pointer"
          >
            Go Online
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsDismissedForSession(true)}
          aria-label="Minimize Offline Mode banner"
          title="Minimize"
          className="p-1 rounded opacity-70 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
