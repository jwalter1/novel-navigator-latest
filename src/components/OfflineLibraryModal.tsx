import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Wifi,
  WifiOff,
  Download,
  CheckCircle2,
  Trash2,
  HardDrive,
  RefreshCw,
  BookOpen,
  Image as ImageIcon,
  Search,
  X,
  Loader2,
  CloudOff,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { BookVersion, NovelMetadata } from '../types';
import { getNovelData } from '../data/bookData';
import {
  useOfflineBooks,
  useOfflineMode,
  usePendingSyncCount,
} from '../hooks/useOfflineMode';
import {
  clearAllOfflineBooks,
  formatOfflineBytes,
  getOfflineStorageEstimate,
  removeOfflineBook,
  saveBookForOffline,
  type OfflineDownloadProgress,
  type OfflineStorageEstimate,
} from '../services/offlineBooksService';
import { flushSyncOutbox } from '../services/syncOutboxService';
import { useLanguage } from '../contexts/LanguageContext';

export interface OfflineLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  novels: NovelMetadata[];
  activeUserId?: string | null;
  selectedNovelId?: string | null;
  onSelectBook?: (novelId: string, version?: BookVersion) => void;
  onSyncNow?: () => Promise<void>;
}

export const OfflineLibraryModal: React.FC<OfflineLibraryModalProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  novels,
  activeUserId,
  selectedNovelId,
  onSelectBook,
  onSyncNow,
}) => {
  const { t } = useLanguage();
  const {
    isBrowserOnline,
    manualOfflineMode,
    isOffline,
    reason,
    setManualOffline,
  } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const pendingSyncCount = usePendingSyncCount(activeUserId);

  const [searchQuery, setSearchQuery] = useState('');
  const [includeArtwork, setIncludeArtwork] = useState(true);
  const [downloadProgress, setDownloadProgress] =
    useState<OfflineDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [storageEstimate, setStorageEstimate] =
    useState<OfflineStorageEstimate | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  const refreshStorageEstimate = useCallback(async () => {
    const est = await getOfflineStorageEstimate();
    setStorageEstimate(est);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refreshStorageEstimate();
    setConfirmClearAll(false);
    setConfirmRemoveKey(null);
    setDownloadError(null);
  }, [isOpen, offlineBooks.length, refreshStorageEstimate]);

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

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const offlineByNovelId = useMemo(() => {
    const map = new Map<string, (typeof offlineBooks)[number]>();
    for (const rec of offlineBooks) {
      const existing = map.get(rec.novelId);
      if (
        !existing ||
        (rec.source === 'explicit' && existing.source !== 'explicit') ||
        rec.savedAt > existing.savedAt
      ) {
        map.set(rec.novelId, rec);
      }
    }
    return map;
  }, [offlineBooks]);

  const availableNovels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return novels
      .filter((n) => n.available !== false)
      .filter((n) => {
        if (!q) return true;
        return (
          n.title.toLowerCase().includes(q) ||
          n.author.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Float currently selected book first, then unsaved books alphabetically
        if (selectedNovelId) {
          if (a.id === selectedNovelId && b.id !== selectedNovelId) return -1;
          if (b.id === selectedNovelId && a.id !== selectedNovelId) return 1;
        }
        return a.title.localeCompare(b.title);
      });
  }, [novels, searchQuery, selectedNovelId]);

  const resolvePreferredVersion = (meta: NovelMetadata): BookVersion => {
    if (meta.allowedVersions && meta.allowedVersions.length > 0) {
      if (meta.allowedVersions.includes('unabridged')) return 'unabridged';
      return meta.allowedVersions[0];
    }
    return 'unabridged';
  };

  const handleSaveNovel = async (meta: NovelMetadata) => {
    if (isOffline) {
      setDownloadError(
        manualOfflineMode
          ? 'Turn off Offline Mode first to download new books.'
          : 'You need an internet connection to save new books for offline reading.',
      );
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const version = resolvePreferredVersion(meta);
    setDownloadError(null);
    setDownloadProgress({
      novelId: meta.id,
      version,
      phase: 'text',
      completed: 0,
      total: 1,
      currentLabel: `Downloading "${meta.title}"…`,
    });

    try {
      const novel = await getNovelData(meta.id, version);
      if (controller.signal.aborted) return;
      if (!novel) {
        throw new Error(`Could not load "${meta.title}" for offline storage.`);
      }
      await saveBookForOffline(novel, {
        includeArtwork,
        signal: controller.signal,
        onProgress: (p) => setDownloadProgress(p),
      });
      await refreshStorageEstimate();
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        const msg =
          err instanceof Error ? err.message : 'Failed to save book for offline reading.';
        setDownloadError(msg);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setDownloadProgress(null);
    }
  };

  const handleCancelDownload = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setDownloadProgress(null);
  };

  const handleRemoveOffline = async (novelId: string, version: BookVersion) => {
    await removeOfflineBook(novelId, version);
    setConfirmRemoveKey(null);
    await refreshStorageEstimate();
  };

  const handleClearAll = async () => {
    await clearAllOfflineBooks();
    setConfirmClearAll(false);
    await refreshStorageEstimate();
  };

  const handleManualSync = async () => {
    if (isOffline || isSyncingNow) return;
    setIsSyncingNow(true);
    try {
      await flushSyncOutbox(activeUserId);
      if (onSyncNow) {
        await onSyncNow();
      }
    } finally {
      setIsSyncingNow(false);
    }
  };

  const totalOfflineBytes = storageEstimate?.offlineBooksBytes ?? 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[210] flex items-center justify-center modal-safe-backdrop bg-black/65 backdrop-blur-sm p-3 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="offline-library-modal-title"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-2xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans',
              isDarkMode
                ? 'bg-[#191613] text-[#ece6dd] border-[#3d342b]'
                : 'bg-[#f4e8d2] text-[#21150c] border-[#96784e]',
            )}
          >
            {/* Header */}
            <div
              className={cn(
                'px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0',
                isDarkMode
                  ? 'bg-[#1f1a16] border-[#352c23]'
                  : 'bg-[#e6d3b3] border-[#a78a61]',
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    'w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border',
                    isOffline
                      ? isDarkMode
                        ? 'bg-amber-950/60 border-amber-700/60 text-amber-400'
                        : 'bg-amber-100 border-amber-400/70 text-amber-800'
                      : isDarkMode
                        ? 'bg-emerald-950/50 border-emerald-800/50 text-emerald-400'
                        : 'bg-emerald-50 border-emerald-400/60 text-emerald-800',
                  )}
                >
                  {isOffline ? (
                    <WifiOff className="w-4 h-4" />
                  ) : (
                    <Wifi className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2
                    id="offline-library-modal-title"
                    className="font-serif text-lg font-semibold leading-tight truncate"
                  >
                    {t('offlineModeAndLibrary')}
                  </h2>
                  <p
                    className={cn(
                      'text-xs truncate',
                      isDarkMode ? 'text-[#a89f91]' : 'text-[#5b432a]',
                    )}
                  >
                    {!isBrowserOnline
                      ? 'No internet connection detected — reading from local cache'
                      : manualOfflineMode
                        ? 'Manual Offline Mode active — network sync paused'
                        : 'Online — save books now to read anytime without internet'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Offline Mode dialog"
                className={cn(
                  'p-1.5 rounded-lg transition-colors cursor-pointer shrink-0',
                  isDarkMode
                    ? 'text-[#a89f91] hover:text-white hover:bg-white/10'
                    : 'text-[#5b432a] hover:text-[#1b1109] hover:bg-black/10',
                )}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Connection & Manual Offline Mode Switch */}
              <div
                className={cn(
                  'rounded-lg border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4',
                  isDarkMode
                    ? 'bg-[#211c17] border-[#352c23]'
                    : 'bg-[#ecdcbe] border-[#b4966c]',
                )}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <CloudOff className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{t('offlineModeToggle')}</span>
                    <span
                      className={cn(
                        'text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold',
                        isOffline
                          ? 'bg-amber-600/20 text-amber-500 border border-amber-500/30'
                          : 'bg-emerald-600/15 text-emerald-500 border border-emerald-500/30',
                      )}
                    >
                      {reason === 'network'
                        ? t('autoNoInternet')
                        : reason === 'manual'
                          ? t('enabled')
                          : t('off')}
                    </span>
                  </div>
                  <p
                    className={cn(
                      'text-xs leading-relaxed',
                      isDarkMode ? 'text-[#a89f91]' : 'text-[#5b432a]',
                    )}
                  >
                    {!isBrowserOnline
                      ? 'Automatically active while your device is disconnected. Your progress and notes are saved locally and will sync when you reconnect.'
                      : 'Enable Offline Mode manually to read strictly from downloaded books, pause cloud requests, or verify your offline shelf before a trip.'}
                  </p>
                </div>

                <button
                  type="button"
                  dir="ltr"
                  role="switch"
                  aria-checked={isOffline}
                  disabled={!isBrowserOnline}
                  onClick={() => setManualOffline(!manualOfflineMode)}
                  className={cn(
                    'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                    !isBrowserOnline ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer',
                    isOffline
                      ? 'bg-amber-600 border-amber-500'
                      : isDarkMode
                        ? 'bg-[#2d2620] border-[#453a2f]'
                        : 'bg-[#cbb38e] border-[#96784e]',
                  )}
                  title={
                    !isBrowserOnline
                      ? 'Reconnect to the internet to exit Offline Mode'
                      : manualOfflineMode
                        ? 'Turn off Offline Mode'
                        : 'Turn on Offline Mode'
                  }
                >
                  <span
                    className={cn(
                      'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                      isOffline ? 'translate-x-6' : 'translate-x-1',
                    )}
                  />
                </button>
              </div>

              {/* Pending Sync Queue & Storage Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  className={cn(
                    'rounded-lg border p-3.5 flex items-center justify-between gap-3',
                    isDarkMode
                      ? 'bg-[#201b17] border-[#332b23]'
                      : 'bg-[#ecdcbe] border-[#b4966c]',
                  )}
                >
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'text-[11px] uppercase tracking-wider font-semibold',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                      )}
                    >
                      {t('offlineStorage')}
                    </div>
                    <div className="text-sm font-semibold mt-0.5 tabular-nums">
                      {offlineBooks.length}{' '}
                      {offlineBooks.length === 1 ? t('edition') : t('editions')} ·{' '}
                      {formatOfflineBytes(totalOfflineBytes)}
                    </div>
                  </div>
                  <HardDrive
                    className={cn(
                      'w-4 h-4 shrink-0',
                      isDarkMode ? 'text-amber-400/80' : 'text-amber-800/80',
                    )}
                  />
                </div>

                <div
                  className={cn(
                    'rounded-lg border p-3.5 flex items-center justify-between gap-3',
                    isDarkMode
                      ? 'bg-[#201b17] border-[#332b23]'
                      : 'bg-[#ecdcbe] border-[#b4966c]',
                  )}
                >
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'text-[11px] uppercase tracking-wider font-semibold',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                      )}
                    >
                      {t('queuedCloudSync')}
                    </div>
                    <div className="text-sm font-semibold mt-0.5 tabular-nums">
                      {pendingSyncCount === 0
                        ? t('allCaughtUp')
                        : `${pendingSyncCount} pending ${
                            pendingSyncCount === 1 ? 'change' : 'changes'
                          }`}
                    </div>
                  </div>
                  {pendingSyncCount > 0 && !isOffline ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSyncingNow}
                      onClick={() => void handleManualSync()}
                      className="h-7 px-2.5 text-xs gap-1.5 cursor-pointer"
                    >
                      <RefreshCw
                        className={cn('w-3 h-3', isSyncingNow && 'animate-spin')}
                      />
                      <span>{t('syncNow')}</span>
                    </Button>
                  ) : (
                    <CheckCircle2
                      className={cn(
                        'w-4 h-4 shrink-0',
                        pendingSyncCount > 0
                          ? 'text-amber-500'
                          : 'text-emerald-500',
                      )}
                    />
                  )}
                </div>
              </div>

              {/* Active Download Progress */}
              {downloadProgress && (
                <div
                  className={cn(
                    'rounded-lg border p-3.5 space-y-2',
                    isDarkMode
                      ? 'bg-amber-950/30 border-amber-700/50'
                      : 'bg-amber-100/80 border-amber-500/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium">
                    <span className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 shrink-0" />
                      <span className="truncate">
                        {downloadProgress.currentLabel || 'Saving for offline reading…'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelDownload}
                      className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      {t('cancel')}
                    </button>
                  </div>
                  <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/15 dark:bg-white/10">
                    <div
                      className="h-full bg-amber-500 transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            6,
                            Math.round(
                              (downloadProgress.completed /
                                Math.max(1, downloadProgress.total)) *
                                100,
                            ),
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Download Error */}
              {downloadError && (
                <div
                  role="alert"
                  className={cn(
                    'rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2',
                    isDarkMode
                      ? 'bg-red-950/40 border-red-800/60 text-red-200'
                      : 'bg-red-50 border-red-300 text-red-900',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{downloadError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setDownloadError(null)}
                    className="underline cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Saved Offline Books */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider opacity-80">
                    Available Offline ({offlineBooks.length})
                  </h3>
                  {offlineBooks.length > 0 && (
                    <div>
                      {confirmClearAll ? (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => void handleClearAll()}
                            className="px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer font-medium"
                          >
                            Confirm Clear All
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearAll(false)}
                            className="underline opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(true)}
                          className={cn(
                            'text-xs flex items-center gap-1 transition-colors cursor-pointer',
                            isDarkMode
                              ? 'text-red-400 hover:text-red-300'
                              : 'text-red-700 hover:text-red-900',
                          )}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Clear All</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {offlineBooks.length === 0 ? (
                  <div
                    className={cn(
                      'rounded-lg border border-dashed p-5 text-center text-xs',
                      isDarkMode
                        ? 'border-[#3a3128] text-[#9c9284]'
                        : 'border-[#a78a61] text-[#6c5236]',
                    )}
                  >
                    No books saved offline yet. Any book you open is cached automatically,
                    or save favorites below for guaranteed offline access with artwork.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {offlineBooks.map((rec) => {
                      const isConfirming = confirmRemoveKey === rec.key;
                      return (
                        <div
                          key={rec.key}
                          className={cn(
                            'rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-3',
                            isDarkMode
                              ? 'bg-[#211c17] border-[#332b23]'
                              : 'bg-[#f8efe0] border-[#c4aa82]',
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-serif font-semibold text-sm truncate">
                                {rec.title}
                              </span>
                              <span
                                className={cn(
                                  'text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0',
                                  rec.source === 'explicit'
                                    ? isDarkMode
                                      ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/60'
                                      : 'bg-emerald-100 text-emerald-900 border border-emerald-400/60'
                                    : isDarkMode
                                      ? 'bg-[#2c251f] text-[#b8afa2] border border-[#3d342b]'
                                      : 'bg-[#e6d6bc] text-[#5b432a] border border-[#bca37e]',
                                )}
                              >
                                {rec.includesArtwork
                                  ? 'Full Pack'
                                  : rec.source === 'explicit'
                                    ? 'Saved'
                                    : 'Auto-Cached'}
                              </span>
                            </div>
                            <div
                              className={cn(
                                'text-[11px] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums',
                                isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                              )}
                            >
                              <span className="truncate">{rec.author}</span>
                              <span>·</span>
                              <span className="capitalize">{rec.version}</span>
                              <span>·</span>
                              <span>{formatOfflineBytes(rec.estimatedBytes)}</span>
                              {rec.artworkCount > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{rec.artworkCount} images</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {onSelectBook && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  onSelectBook(rec.novelId, rec.version);
                                  onClose();
                                }}
                                className={cn(
                                  'h-7 px-2.5 text-xs gap-1 cursor-pointer',
                                  isDarkMode
                                    ? 'border-[#3d342b] bg-[#2a231d] hover:bg-[#352c24] text-[#ece6dd]'
                                    : 'border-[#96784e] bg-[#e6d3b3] hover:bg-[#d8be94] text-[#21150c]',
                                )}
                              >
                                <BookOpen className="w-3 h-3" />
                                <span>{t('read')}</span>
                              </Button>
                            )}

                            {isConfirming ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRemoveOffline(rec.novelId, rec.version)
                                }
                                className="h-7 px-2 rounded text-[11px] font-medium bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              >
                                {t('confirm')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveKey(rec.key)}
                                aria-label={`Remove offline copy of ${rec.title}`}
                                title="Remove offline copy"
                                className={cn(
                                  'h-7 w-7 rounded inline-flex items-center justify-center transition-colors cursor-pointer',
                                  isDarkMode
                                    ? 'text-[#9c9284] hover:text-red-400 hover:bg-red-950/40'
                                    : 'text-[#6c5236] hover:text-red-700 hover:bg-red-100',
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
                )}
              </div>

              {/* Save More Books Section */}
              {isOffline ? (
                <div
                  className={cn(
                    'rounded-lg border border-dashed px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs',
                    isDarkMode
                      ? 'border-[#3a3128] bg-[#1c1814]/70 text-[#b8afa2]'
                      : 'border-[#b4966c] bg-[#f8efe0]/75 text-[#5b432a]',
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>
                      Books not available offline are hidden while Offline Mode is active. Go back online to browse and save additional books.
                    </span>
                  </div>
                  {manualOfflineMode && reason === 'manual' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setManualOffline(false)}
                      className={cn(
                        'h-7 px-3 text-xs shrink-0 cursor-pointer',
                        isDarkMode
                          ? 'border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
                          : 'border-amber-700/50 bg-amber-100 hover:bg-amber-200 text-amber-950',
                      )}
                    >
                      {t('goBackOnline')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider opacity-80">
                      Save Books for Offline Reading
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeArtwork}
                        onChange={(e) => setIncludeArtwork(e.target.checked)}
                        className="rounded border-amber-600 accent-amber-600 cursor-pointer"
                      />
                      <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
                      <span>Include cover, scene artwork &amp; sprites</span>
                    </label>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-55 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter library by title or author…"
                      className={cn(
                        'w-full h-9 pl-8 pr-8 rounded-lg border text-xs outline-none transition-colors',
                        isDarkMode
                          ? 'bg-[#13100e] border-[#352c23] text-[#ece6dd] placeholder:text-[#7c7063] focus:border-amber-600'
                          : 'bg-[#fbf4e6] border-[#b4966c] text-[#21150c] placeholder:text-[#7a6144] focus:border-amber-700',
                      )}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear filter"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                    {availableNovels.slice(0, 40).map((meta) => {
                      const existing = offlineByNovelId.get(meta.id);
                      const isDownloadingThis =
                        downloadProgress?.novelId === meta.id;
                      const alreadyFullPack =
                        existing?.source === 'explicit' &&
                        (!includeArtwork || existing.includesArtwork);

                      return (
                        <div
                          key={meta.id}
                          className={cn(
                            'rounded-lg border px-3 py-2 flex items-center justify-between gap-3 text-xs',
                            isDarkMode
                              ? 'bg-[#1e1a16] border-[#2e2720]'
                              : 'bg-[#f8efe0]/80 border-[#cdb793]',
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-serif font-semibold text-sm truncate">
                              {meta.title}
                            </div>
                            <div
                              className={cn(
                                'text-[11px] truncate',
                                isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                              )}
                            >
                              {meta.author}
                              {existing
                                ? ` · ${
                                    existing.includesArtwork
                                      ? 'Saved with artwork'
                                      : 'Text cached'
                                  }`
                                : ''}
                            </div>
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            variant={alreadyFullPack ? 'ghost' : 'outline'}
                            disabled={
                              isOffline ||
                              Boolean(downloadProgress) ||
                              alreadyFullPack
                            }
                            onClick={() => void handleSaveNovel(meta)}
                            className={cn(
                              'h-7 px-2.5 text-xs gap-1.5 shrink-0',
                              alreadyFullPack
                                ? 'text-emerald-500 cursor-default'
                                : 'cursor-pointer',
                              !alreadyFullPack &&
                                (isDarkMode
                                  ? 'border-[#3d342b] bg-[#2a231d] hover:bg-[#352c24] text-[#ece6dd]'
                                  : 'border-[#96784e] bg-[#e6d3b3] hover:bg-[#d8be94] text-[#21150c]'),
                            )}
                          >
                            {isDownloadingThis ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Saving…</span>
                              </>
                            ) : alreadyFullPack ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{t('saved')}</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3 h-3" />
                                <span>{existing ? 'Upgrade Pack' : t('saveForOffline')}</span>
                              </>
                            )}
                          </Button>
                        </div>
                      );
                    })}
                    {availableNovels.length === 0 && (
                      <div className="py-6 text-center text-xs opacity-65">
                        No matching books found.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              className={cn(
                'px-5 py-3 border-t flex items-center justify-between gap-3 shrink-0',
                isDarkMode
                  ? 'bg-[#1f1a16] border-[#352c23]'
                  : 'bg-[#e6d3b3] border-[#a78a61]',
              )}
            >
              <span
                className={cn(
                  'text-[11px]',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#5b432a]',
                )}
              >
                Bookmarks, highlights &amp; reading progress always work offline.
              </span>
              <Button
                type="button"
                onClick={onClose}
                className={cn(
                  'h-8 px-5 text-xs font-semibold cursor-pointer',
                  isDarkMode
                    ? 'bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]'
                    : 'bg-[#2c241a] text-white hover:bg-[#3f3426]',
                )}
              >
                {t('done')}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
