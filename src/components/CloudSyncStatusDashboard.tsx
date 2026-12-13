import React, { useEffect, useState, useCallback } from 'react';
import {
  BookOpen,
  Bookmark as BookmarkIcon,
  Highlighter,
  RefreshCw,
  Check,
  AlertCircle,
  CloudOff,
  Clock,
  Loader2,
  LogIn,
  X,
} from 'lucide-react';
import type { User } from '../firebase';
import {
  CloudSyncDomain,
  CloudSyncDomainStatus,
  CloudSyncSnapshot,
  formatSyncLatency,
  formatSyncTimestamp,
  getCloudSyncSnapshot,
  getLatestSyncLatency,
  getLatestSyncTimestamp,
  subscribeToCloudSyncStatus,
} from '../services/cloudSyncStatusService';
import {
  getTrackedProgressBookCount,
  subscribeToProgress,
} from '../services/progressService';
import { cn } from '@/lib/utils';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

export interface CloudSyncStatusDashboardProps {
  user: User | null;
  isDarkMode?: boolean;
  variant?: 'default' | 'compact';
  bookmarksCount?: number;
  highlightsCount?: number;
  onSyncNow?: () => Promise<void> | void;
  onSignIn?: () => void;
  className?: string;
}

interface DomainMeta {
  key: CloudSyncDomain;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const DOMAIN_ITEMS: DomainMeta[] = [
  { key: 'progress', label: 'Reading Progress', Icon: BookOpen },
  { key: 'bookmarks', label: 'Bookmarks', Icon: BookmarkIcon },
  { key: 'highlights', label: 'Highlights', Icon: Highlighter },
];

export const CloudSyncStatusDashboard: React.FC<CloudSyncStatusDashboardProps> = ({
  user,
  isDarkMode = true,
  variant = 'default',
  bookmarksCount = 0,
  highlightsCount = 0,
  onSyncNow,
  onSignIn,
  className,
}) => {
  const uid = user?.uid ?? null;
  const [snapshot, setSnapshot] = useState<CloudSyncSnapshot>(() => getCloudSyncSnapshot(uid));
  const [trackedBooksCount, setTrackedBooksCount] = useState<number>(() =>
    getTrackedProgressBookCount(),
  );
  const [now, setNow] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [lastManualSyncMs, setLastManualSyncMs] = useState<number | null>(null);

  useEffect(() => {
    setLastManualSyncMs(null);
    setSnapshot(getCloudSyncSnapshot(uid));
    return subscribeToCloudSyncStatus(uid, (next) => {
      setSnapshot(next);
      setNow(Date.now());
    });
  }, [uid]);

  useEffect(() => {
    setTrackedBooksCount(getTrackedProgressBookCount());
    return subscribeToProgress(() => {
      setTrackedBooksCount(getTrackedProgressBookCount());
    });
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isAnySyncing =
    isManualSyncing ||
    DOMAIN_ITEMS.some(({ key }) => snapshot[key].status === 'syncing');

  const handleSyncClick = useCallback(async () => {
    if (!onSyncNow || !user || !isOnline || isAnySyncing) return;
    setIsManualSyncing(true);
    const startedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    try {
      await onSyncNow();
      const elapsed =
        (typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now()) - startedAt;
      setLastManualSyncMs(Math.max(1, Math.round(elapsed)));
    } finally {
      setIsManualSyncing(false);
      setNow(Date.now());
      setTrackedBooksCount(getTrackedProgressBookCount());
    }
  }, [onSyncNow, user, isOnline, isAnySyncing]);

  const latestTs = getLatestSyncTimestamp(snapshot);
  const latestFormatted = formatSyncTimestamp(latestTs, now);
  const headerLatencyLabel = formatSyncLatency(
    lastManualSyncMs ?? getLatestSyncLatency(snapshot),
  );
  const isCompact = variant === 'compact';

  const getCountLabel = (domain: CloudSyncDomain): string => {
    if (domain === 'progress') {
      if (trackedBooksCount === 0) return 'No reading progress yet';
      return `${trackedBooksCount.toLocaleString()} ${trackedBooksCount === 1 ? 'book' : 'books'} tracked`;
    }
    if (domain === 'bookmarks') {
      if (bookmarksCount === 0) return 'No bookmarks saved';
      return `${bookmarksCount.toLocaleString()} ${bookmarksCount === 1 ? 'bookmark' : 'bookmarks'}`;
    }
    if (highlightsCount === 0) return 'No highlights saved';
    return `${highlightsCount.toLocaleString()} ${highlightsCount === 1 ? 'highlight' : 'highlights'}`;
  };

  const renderDomainStatus = (entry: CloudSyncDomainStatus) => {
    if (!user) {
      return {
        primary: 'Local only',
        secondary: 'Sign in required',
        tooltip: 'Sign in to synchronize this data with the cloud.',
        toneClass: isDarkMode ? 'text-[#9e9182]' : 'text-[#736454]',
        StateIcon: CloudOff,
        spin: false,
      };
    }

    if (!isOnline) {
      const formatted = formatSyncTimestamp(entry.lastSyncedAt, now);
      return {
        primary: entry.lastSyncedAt ? formatted.relative : 'Offline',
        secondary: 'Offline',
        tooltip: formatted.fullTooltip
          ? `Offline · Last synced ${formatted.fullTooltip}`
          : 'You are currently offline. Changes are saved locally.',
        toneClass: isDarkMode ? 'text-amber-300/90' : 'text-amber-700',
        StateIcon: CloudOff,
        spin: false,
      };
    }

    if (entry.status === 'syncing') {
      return {
        primary: 'Syncing…',
        secondary: 'In progress',
        tooltip: 'Synchronizing with cloud storage',
        toneClass: isDarkMode ? 'text-amber-300' : 'text-amber-700',
        StateIcon: Loader2,
        spin: true,
      };
    }

    if (entry.status === 'error') {
      const formatted = formatSyncTimestamp(entry.lastSyncedAt, now);
      return {
        primary: entry.lastSyncedAt ? formatted.relative : 'Sync error',
        secondary: 'Retry needed',
        tooltip: entry.errorMessage || 'Last sync attempt did not complete.',
        toneClass: isDarkMode ? 'text-red-300' : 'text-red-700',
        StateIcon: AlertCircle,
        spin: false,
      };
    }

    if (entry.lastSyncedAt !== null) {
      const formatted = formatSyncTimestamp(entry.lastSyncedAt, now);
      const latencyLabel = formatSyncLatency(entry.lastLatencyMs);
      const baseSecondary = formatted.exact || 'Synced';
      return {
        primary: formatted.relative,
        secondary: latencyLabel ? `${baseSecondary} · ${latencyLabel}` : baseSecondary,
        tooltip: formatted.fullTooltip
          ? `Last synchronized ${formatted.fullTooltip}${latencyLabel ? ` (${latencyLabel})` : ''}`
          : undefined,
        toneClass: isDarkMode ? 'text-emerald-300/90' : 'text-emerald-700',
        StateIcon: Check,
        spin: false,
      };
    }

    return {
      primary: 'Not yet synced',
      secondary: 'Pending',
      tooltip: 'No cloud sync recorded on this device yet.',
      toneClass: isDarkMode ? 'text-[#9e9182]' : 'text-[#736454]',
      StateIcon: Clock,
      spin: false,
    };
  };

  const summaryText = (() => {
    if (!user) return 'Saved locally on this device';
    if (!isOnline) return 'Offline · changes saved locally';
    if (isAnySyncing) return 'Synchronizing with cloud…';
    if (latestTs !== null) {
      const base = `Last synced ${latestFormatted.relative.toLowerCase()}`;
      return headerLatencyLabel ? `${base} · ${headerLatencyLabel}` : base;
    }
    return 'No cloud sync recorded yet';
  })();

  return (
    <section
      aria-label="Cloud Sync Status"
      className={cn(
        'rounded-lg border overflow-hidden font-sans',
        isDarkMode
          ? 'bg-[#1c1814] border-[#332b23] text-[#ece6dd]'
          : 'bg-[#decaa9] border-[#a78a61] text-[#21150c]',
        className,
      )}
    >
      {/* Header Row */}
      <div
        className={cn(
          'flex items-center justify-between gap-3 border-b',
          isCompact ? 'px-3.5 py-2.5' : 'px-4 py-3',
          isDarkMode
            ? 'bg-[#211c17] border-[#302820]'
            : 'bg-[#d7c09c] border-[#e7dfd3]',
        )}
      >
        <div className="min-w-0">
          <h3
            className={cn(
              'font-semibold tracking-tight truncate',
              isCompact ? 'text-xs' : 'text-sm',
            )}
          >
            Cloud Sync Status
          </h3>
          <p
            className={cn(
              'tabular-nums truncate mt-0.5',
              isCompact ? 'text-[11px]' : 'text-xs',
              isDarkMode ? 'text-[#a89c8c]' : 'text-[#6c5e4d]',
            )}
          >
            {summaryText}
          </p>
        </div>

        {user && onSyncNow && (
          <button
            type="button"
            disabled={isAnySyncing || !isOnline}
            onClick={handleSyncClick}
            className={cn(
              'h-8 px-2.5 rounded-md border inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
              isDarkMode
                ? 'bg-[#28221c] border-[#3d342b] text-[#f2ece4] hover:bg-[#312922]'
                : 'bg-[#decaa9] border-[#d6c9b8] text-[#21150c] hover:bg-[#c1a67d]',
            )}
          >
            <RefreshCw className={cn('w-3.5 h-3.5 shrink-0', isAnySyncing && 'animate-spin')} />
            <span>{isAnySyncing ? 'Syncing' : 'Sync now'}</span>
          </button>
        )}

        {!user && onSignIn && (
          <button
            type="button"
            onClick={onSignIn}
            className={cn(
              'h-8 px-3 rounded-md inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
              isDarkMode
                ? 'bg-[#ece6dd] text-[#181512] hover:bg-white'
                : 'bg-[#2c241a] text-[#fdfbf7] hover:bg-black',
            )}
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Sign in</span>
          </button>
        )}
      </div>

      {/* Sync Domains List */}
      <ul
        className={cn(
          'divide-y',
          isDarkMode ? 'divide-[#2b241d]' : 'divide-[#ede6db]',
        )}
      >
        {DOMAIN_ITEMS.map(({ key, label, Icon }) => {
          const entry = snapshot[key];
          const view = renderDomainStatus(entry);
          const { StateIcon } = view;

          return (
            <li
              key={key}
              className={cn(
                'flex items-center justify-between gap-3',
                isCompact ? 'px-3.5 py-2.5' : 'px-4 py-3',
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    'flex items-center justify-center rounded-md border shrink-0',
                    isCompact ? 'w-7 h-7' : 'w-8 h-8',
                    isDarkMode
                      ? 'bg-[#241f1a] border-[#342c24] text-[#c9baa6]'
                      : 'bg-[#d9c3a0] border-[#ae926a] text-[#3d2817]',
                  )}
                >
                  <Icon className={isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                </div>
                <div className="min-w-0">
                  <p
                    className={cn(
                      'font-medium truncate',
                      isCompact ? 'text-xs' : 'text-sm',
                    )}
                  >
                    {label}
                  </p>
                  <p
                    className={cn(
                      'truncate tabular-nums',
                      isCompact ? 'text-[11px]' : 'text-xs',
                      entry.status === 'error'
                        ? isDarkMode
                          ? 'text-red-300/90'
                          : 'text-red-700'
                        : isDarkMode
                          ? 'text-[#9a8d7e]'
                          : 'text-[#746555]',
                    )}
                  >
                    {entry.status === 'error' && entry.errorMessage
                      ? entry.errorMessage
                      : getCountLabel(key)}
                  </p>
                </div>
              </div>

              <div
                className="text-right shrink-0"
                title={view.tooltip}
              >
                <div
                  className={cn(
                    'font-mono tabular-nums font-medium whitespace-nowrap',
                    isCompact ? 'text-xs' : 'text-[13px]',
                  )}
                >
                  {view.primary}
                </div>
                <div
                  className={cn(
                    'inline-flex items-center justify-end gap-1 font-mono tabular-nums whitespace-nowrap mt-0.5',
                    isCompact ? 'text-[10px]' : 'text-[11px]',
                    view.toneClass,
                  )}
                >
                  <StateIcon
                    className={cn('w-3 h-3 shrink-0', view.spin && 'animate-spin')}
                    aria-hidden="true"
                  />
                  <span>{view.secondary}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export interface CloudSyncStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  isDarkMode?: boolean;
  bookmarksCount?: number;
  highlightsCount?: number;
  onSyncNow?: () => Promise<void> | void;
  onSignIn?: () => void;
}

export const CloudSyncStatusModal: React.FC<CloudSyncStatusModalProps> = ({
  isOpen,
  onClose,
  user,
  isDarkMode = true,
  bookmarksCount = 0,
  highlightsCount = 0,
  onSyncNow,
  onSignIn,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 z-[150] flex items-center justify-center bg-black/70 backdrop-blur-sm modal-safe-backdrop',
        isMaximized && 'modal-maximized-backdrop',
      )}
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-sync-modal-title"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full max-w-md max-h-[var(--modal-safe-max-h)] flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans',
          isDarkMode
            ? 'bg-[#181512] text-[#ece6dd] border-[#383027]'
            : 'bg-[#decaa9] text-[#21150c] border-[#d8cbb8]',
          isMaximized && 'modal-maximized-panel',
        )}
      >
        {/* Modal Header */}
        <div
          className={cn(
            'px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0',
            isDarkMode
              ? 'bg-[#1f1a16] border-[#322a22]'
              : 'bg-[#f6f1e8] border-[#a78a61]',
          )}
        >
          <div className="min-w-0">
            <h2
              id="cloud-sync-modal-title"
              className="text-lg font-serif font-bold tracking-tight"
            >
              Cloud Sync
            </h2>
            <p
              className={cn(
                'text-xs mt-0.5 truncate',
                isDarkMode ? 'text-[#a89c8c]' : 'text-[#6c5e4d]',
              )}
            >
              {user
                ? user.email || user.displayName || 'Signed-in account'
                : 'Sign in to sync across devices'}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className={cn(
                'h-8 w-8 rounded-lg',
                isDarkMode
                  ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                  : 'text-[#3d2817] hover:text-black hover:bg-black/5',
              )}
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={cn(
                'h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                isDarkMode
                  ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                  : 'text-[#3d2817] hover:text-black hover:bg-black/5',
              )}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto">
          <CloudSyncStatusDashboard
            user={user}
            isDarkMode={isDarkMode}
            bookmarksCount={bookmarksCount}
            highlightsCount={highlightsCount}
            onSyncNow={onSyncNow}
            onSignIn={
              onSignIn
                ? () => {
                    onClose();
                    onSignIn();
                  }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};
