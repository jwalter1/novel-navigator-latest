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
  FileText,
  Image as ImageIcon,
  Volume2,
  Search,
  X,
  Loader2,
  CloudOff,
  AlertCircle,
  DownloadCloud,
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
  downloadAllBooksForOffline,
  formatOfflineBytes,
  getOfflineStorageEstimate,
  hasOfflineText,
  isOfflineRecordSatisfied,
  removeOfflineBook,
  saveBookForOffline,
  type OfflineBulkProgress,
  type OfflineBulkResult,
  type OfflineDownloadOptions,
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
  const [includeText, setIncludeText] = useState(true);
  const [includeArtwork, setIncludeArtwork] = useState(true);
  const [includeTtsAudio, setIncludeTtsAudio] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<OfflineDownloadProgress | null>(null);
  const [bulkProgress, setBulkProgress] =
    useState<OfflineBulkProgress | null>(null);
  const [bulkSummary, setBulkSummary] = useState<OfflineBulkResult | null>(null);
  const [showBulkFailures, setShowBulkFailures] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [storageEstimate, setStorageEstimate] =
    useState<OfflineStorageEstimate | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [isSyncingNow, setIsSyncingNow] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isDownloadingAny = Boolean(downloadProgress || bulkProgress);

  const selectedDownloadOptions: OfflineDownloadOptions = useMemo(
    () => ({
      includeText,
      includeArtwork,
      includeTtsAudio,
    }),
    [includeText, includeArtwork, includeTtsAudio],
  );
  const hasAnyDownloadOption = includeText || includeArtwork || includeTtsAudio;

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

  const allEligibleNovels = useMemo(
    () => novels.filter((n) => n.available !== false),
    [novels],
  );

  const availableNovels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEligibleNovels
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
  }, [allEligibleNovels, searchQuery, selectedNovelId]);

  const resolvePreferredVersion = (meta: NovelMetadata): BookVersion => {
    if (meta.allowedVersions && meta.allowedVersions.length > 0) {
      if (meta.allowedVersions.includes('unabridged')) return 'unabridged';
      return meta.allowedVersions[0];
    }
    return 'unabridged';
  };

  const bulkCounts = useMemo(() => {
    let satisfied = 0;
    for (const meta of allEligibleNovels) {
      const version = resolvePreferredVersion(meta);
      const rec =
        offlineBooks.find((b) => b.novelId === meta.id && b.version === version) ??
        null;
      if (isOfflineRecordSatisfied(rec, selectedDownloadOptions)) {
        satisfied += 1;
      }
    }
    return {
      total: allEligibleNovels.length,
      satisfied,
      remaining: Math.max(0, allEligibleNovels.length - satisfied),
    };
  }, [allEligibleNovels, offlineBooks, selectedDownloadOptions]);

  const handleSaveNovel = async (meta: NovelMetadata) => {
    if (isOffline) {
      setDownloadError(
        manualOfflineMode
          ? 'Turn off Offline Mode first to download new books.'
          : 'You need an internet connection to save new books for offline reading.',
      );
      return;
    }
    if (!hasAnyDownloadOption) {
      setDownloadError('Select at least one option (Text, Images, or Cached TTS Audio).');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const version = resolvePreferredVersion(meta);
    const existing = offlineBooks.find(
      (b) => b.novelId === meta.id && b.version === version,
    );
    const needNovelPayload =
      includeText || (includeArtwork && !existing);

    setDownloadError(null);
    setBulkSummary(null);
    setDownloadProgress({
      novelId: meta.id,
      version,
      phase: includeText ? 'text' : 'metadata',
      completed: 0,
      total: 1,
      currentLabel: `Downloading "${meta.title}"…`,
    });

    try {
      let novel = null;
      if (needNovelPayload) {
        novel = await getNovelData(meta.id, version);
        if (controller.signal.aborted) return;
        if (!novel && includeText) {
          throw new Error(`Could not load "${meta.title}" for offline storage.`);
        }
      }
      await saveBookForOffline(novel, {
        ...selectedDownloadOptions,
        metadataFallback: meta,
        version,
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

  const handleDownloadAllBooks = async () => {
    if (isOffline) {
      setDownloadError(
        manualOfflineMode
          ? 'Turn off Offline Mode first to download books.'
          : 'You need an internet connection to download books for offline reading.',
      );
      return;
    }
    if (!hasAnyDownloadOption) {
      setDownloadError('Select at least one option (Text, Images, or Cached TTS Audio).');
      return;
    }
    if (allEligibleNovels.length === 0) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setDownloadError(null);
    setBulkSummary(null);
    setShowBulkFailures(false);
    setBulkProgress({
      currentIndex: 0,
      totalBooks: allEligibleNovels.length,
      currentNovelId: '',
      currentTitle: '',
      bookPhase: 'metadata',
      bookCompleted: 0,
      bookTotal: 1,
      currentLabel: `Preparing ${allEligibleNovels.length} books…`,
      savedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      bytesDownloaded: 0,
      failures: [],
    });

    try {
      const result = await downloadAllBooksForOffline({
        novels: allEligibleNovels,
        options: selectedDownloadOptions,
        resolveVersion: resolvePreferredVersion,
        loadNovel: getNovelData,
        signal: controller.signal,
        onProgress: (p) => setBulkProgress(p),
      });
      setBulkSummary(result);
      await refreshStorageEstimate();
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        const msg =
          err instanceof Error ? err.message : 'Bulk offline download failed.';
        setDownloadError(msg);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setBulkProgress(null);
    }
  };

  const handleCancelDownload = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setDownloadProgress(null);
    setBulkProgress(null);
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
                    {storageEstimate?.quotaBytes && storageEstimate.quotaBytes > 0 && (
                      <div
                        className={cn(
                          'text-[10px] mt-0.5 tabular-nums',
                          isDarkMode ? 'text-[#8c8173]' : 'text-[#7a6144]',
                        )}
                      >
                        Device storage: {formatOfflineBytes(storageEstimate.usageBytes ?? 0)} /{' '}
                        {formatOfflineBytes(storageEstimate.quotaBytes)}
                      </div>
                    )}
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

              {/* Active Bulk Download Progress */}
              {bulkProgress && (
                <div
                  className={cn(
                    'rounded-lg border p-3.5 space-y-2.5',
                    isDarkMode
                      ? 'bg-amber-950/30 border-amber-700/50'
                      : 'bg-amber-100/80 border-amber-500/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium">
                    <span className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 shrink-0" />
                      <span className="truncate font-semibold">
                        Downloading library ({bulkProgress.currentIndex}/
                        {bulkProgress.totalBooks})
                        {bulkProgress.currentTitle ? ` — ${bulkProgress.currentTitle}` : ''}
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

                  {/* Overall Library Bar */}
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full overflow-hidden bg-black/15 dark:bg-white/10">
                      <div
                        className="h-full bg-amber-500 transition-all duration-200"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              3,
                              Math.round(
                                ((Math.max(0, bulkProgress.currentIndex - 1) +
                                  bulkProgress.bookCompleted /
                                    Math.max(1, bulkProgress.bookTotal)) /
                                  Math.max(1, bulkProgress.totalBooks)) *
                                  100,
                              ),
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                    <div
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums',
                        isDarkMode ? 'text-[#cbbca6]' : 'text-[#5b432a]',
                      )}
                    >
                      <span className="truncate">{bulkProgress.currentLabel}</span>
                      <span className="shrink-0">
                        {bulkProgress.savedCount} saved · {bulkProgress.skippedCount} skipped
                        {bulkProgress.failedCount > 0
                          ? ` · ${bulkProgress.failedCount} failed`
                          : ''}
                        {bulkProgress.bytesDownloaded > 0
                          ? ` · ${formatOfflineBytes(bulkProgress.bytesDownloaded)}`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Bulk Download Summary */}
              {!bulkProgress && bulkSummary && (
                <div
                  role="status"
                  className={cn(
                    'rounded-lg border p-3 text-xs space-y-2',
                    bulkSummary.quotaExceeded || bulkSummary.failedCount > 0
                      ? isDarkMode
                        ? 'bg-amber-950/35 border-amber-700/50 text-amber-100'
                        : 'bg-amber-50 border-amber-400 text-amber-950'
                      : isDarkMode
                        ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-100'
                        : 'bg-emerald-50 border-emerald-400 text-emerald-950',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        {bulkSummary.quotaExceeded
                          ? 'Download paused — storage quota reached'
                          : bulkSummary.cancelled
                            ? 'Bulk download cancelled'
                            : 'Library download complete'}
                      </div>
                      <div className="opacity-85 tabular-nums">
                        {bulkSummary.savedCount} saved · {bulkSummary.skippedCount} already up to date
                        {bulkSummary.failedCount > 0
                          ? ` · ${bulkSummary.failedCount} failed`
                          : ''}
                        {bulkSummary.bytesDownloaded > 0
                          ? ` · ${formatOfflineBytes(bulkSummary.bytesDownloaded)} added`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBulkSummary(null)}
                      className="underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                  {bulkSummary.failures.length > 0 && (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setShowBulkFailures((v) => !v)}
                        className="text-[11px] underline cursor-pointer opacity-90 hover:opacity-100"
                      >
                        {showBulkFailures ? 'Hide error details' : `Show ${bulkSummary.failures.length} error(s)`}
                      </button>
                      {showBulkFailures && (
                        <ul className="max-h-28 overflow-y-auto text-[11px] space-y-0.5 pl-4 list-disc opacity-85">
                          {bulkSummary.failures.map((f) => (
                            <li key={`${f.novelId}:${f.title}`}>
                              <span className="font-medium">{f.title}:</span> {f.error}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Active Single-Book Download Progress */}
              {!bulkProgress && downloadProgress && (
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
                                {rec.includesArtwork && rec.includesAudio
                                  ? 'Text + Media + Audio'
                                  : rec.includesArtwork
                                    ? 'Text + Images'
                                    : rec.includesAudio
                                      ? 'Text + Audio'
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
                              {hasOfflineText(rec) && (
                                <>
                                  <span>·</span>
                                  <span>Text</span>
                                </>
                              )}
                              {rec.artworkCount > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{rec.artworkCount} images</span>
                                </>
                              )}
                              {(rec.audioCount ?? 0) > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{rec.audioCount} audio</span>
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
                    <span
                      className={cn(
                        'text-[11px] tabular-nums',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                      )}
                    >
                      {bulkCounts.satisfied} of {bulkCounts.total} ready with selected options
                    </span>
                  </div>

                  {/* Download Content Options */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label
                      className={cn(
                        'rounded-lg border px-3 py-2 flex items-start gap-2.5 text-xs cursor-pointer select-none transition-colors',
                        includeText
                          ? isDarkMode
                            ? 'bg-amber-950/30 border-amber-600/60 text-[#f5ebd9]'
                            : 'bg-amber-100/80 border-amber-600/60 text-[#24160b]'
                          : isDarkMode
                            ? 'bg-[#1c1814] border-[#312922] text-[#9c9284]'
                            : 'bg-[#f8efe0]/70 border-[#cdb793] text-[#6c5236]',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={includeText}
                        disabled={isDownloadingAny}
                        onChange={(e) => setIncludeText(e.target.checked)}
                        className="mt-0.5 rounded border-amber-600 accent-amber-600 cursor-pointer"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <FileText className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>Text</span>
                        </span>
                        <span className="block text-[10px] opacity-80 mt-0.5">
                          Chapters, dialogue &amp; profiles
                        </span>
                      </span>
                    </label>

                    <label
                      className={cn(
                        'rounded-lg border px-3 py-2 flex items-start gap-2.5 text-xs cursor-pointer select-none transition-colors',
                        includeArtwork
                          ? isDarkMode
                            ? 'bg-amber-950/30 border-amber-600/60 text-[#f5ebd9]'
                            : 'bg-amber-100/80 border-amber-600/60 text-[#24160b]'
                          : isDarkMode
                            ? 'bg-[#1c1814] border-[#312922] text-[#9c9284]'
                            : 'bg-[#f8efe0]/70 border-[#cdb793] text-[#6c5236]',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={includeArtwork}
                        disabled={isDownloadingAny}
                        onChange={(e) => setIncludeArtwork(e.target.checked)}
                        className="mt-0.5 rounded border-amber-600 accent-amber-600 cursor-pointer"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <ImageIcon className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>Images</span>
                        </span>
                        <span className="block text-[10px] opacity-80 mt-0.5">
                          Covers, scenes &amp; sprites
                        </span>
                      </span>
                    </label>

                    <label
                      className={cn(
                        'rounded-lg border px-3 py-2 flex items-start gap-2.5 text-xs cursor-pointer select-none transition-colors',
                        includeTtsAudio
                          ? isDarkMode
                            ? 'bg-amber-950/30 border-amber-600/60 text-[#f5ebd9]'
                            : 'bg-amber-100/80 border-amber-600/60 text-[#24160b]'
                          : isDarkMode
                            ? 'bg-[#1c1814] border-[#312922] text-[#9c9284]'
                            : 'bg-[#f8efe0]/70 border-[#cdb793] text-[#6c5236]',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={includeTtsAudio}
                        disabled={isDownloadingAny}
                        onChange={(e) => setIncludeTtsAudio(e.target.checked)}
                        className="mt-0.5 rounded border-amber-600 accent-amber-600 cursor-pointer"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Volume2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>Cached TTS Audio</span>
                        </span>
                        <span className="block text-[10px] opacity-80 mt-0.5">
                          Pre-generated only (no credits)
                        </span>
                      </span>
                    </label>
                  </div>

                  {/* Download All Bar */}
                  <div
                    className={cn(
                      'rounded-lg border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5',
                      isDarkMode
                        ? 'bg-[#211c17] border-[#352c23]'
                        : 'bg-[#ecdcbe] border-[#b4966c]',
                    )}
                  >
                    <div className="min-w-0 text-[11px] leading-snug">
                      {!hasAnyDownloadOption ? (
                        <span className="text-amber-500 font-medium">
                          Choose at least one option above to download books.
                        </span>
                      ) : includeTtsAudio ? (
                        <span className={isDarkMode ? 'text-[#cbbca6]' : 'text-[#5b432a]'}>
                          Downloads only existing server-cached narration — never generates new TTS or uses credits. Audio may use significant storage.
                        </span>
                      ) : (
                        <span className={isDarkMode ? 'text-[#cbbca6]' : 'text-[#5b432a]'}>
                          Save your entire library ({bulkCounts.total} books) for offline access. Already-saved books matching your options are skipped automatically.
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        isOffline ||
                        isDownloadingAny ||
                        !hasAnyDownloadOption ||
                        bulkCounts.remaining === 0
                      }
                      onClick={() => void handleDownloadAllBooks()}
                      className={cn(
                        'h-8 px-3.5 text-xs font-semibold gap-1.5 shrink-0',
                        bulkCounts.remaining === 0 && hasAnyDownloadOption
                          ? 'bg-emerald-600/20 text-emerald-500 border border-emerald-500/30 cursor-default'
                          : isDarkMode
                            ? 'bg-amber-600 hover:bg-amber-500 text-white cursor-pointer'
                            : 'bg-amber-800 hover:bg-amber-700 text-amber-50 cursor-pointer',
                      )}
                    >
                      {bulkProgress ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>
                            Downloading {bulkProgress.currentIndex}/{bulkProgress.totalBooks}…
                          </span>
                        </>
                      ) : bulkCounts.remaining === 0 && hasAnyDownloadOption ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>All {bulkCounts.total} Saved</span>
                        </>
                      ) : (
                        <>
                          <DownloadCloud className="w-3.5 h-3.5" />
                          <span>
                            {bulkCounts.satisfied > 0
                              ? `Download Remaining (${bulkCounts.remaining})`
                              : `Download All (${bulkCounts.total})`}
                          </span>
                        </>
                      )}
                    </Button>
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
                      const preferredVersion = resolvePreferredVersion(meta);
                      const existing =
                        offlineBooks.find(
                          (b) =>
                            b.novelId === meta.id && b.version === preferredVersion,
                        ) ?? offlineByNovelId.get(meta.id);
                      const isDownloadingThis =
                        downloadProgress?.novelId === meta.id ||
                        bulkProgress?.currentNovelId === meta.id;
                      const alreadyFullPack =
                        hasAnyDownloadOption &&
                        isOfflineRecordSatisfied(existing, selectedDownloadOptions);

                      const cachedParts: string[] = [];
                      if (existing) {
                        if (hasOfflineText(existing)) cachedParts.push('Text');
                        if (existing.includesArtwork) {
                          cachedParts.push(`${existing.artworkCount} img`);
                        } else if (existing.artworkChecked) {
                          cachedParts.push('No img');
                        }
                        if (existing.includesAudio) {
                          cachedParts.push(`${existing.audioCount ?? 0} audio`);
                        } else if (existing.audioChecked) {
                          cachedParts.push('No cached audio');
                        }
                      }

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
                              {cachedParts.length > 0
                                ? ` · ${cachedParts.join(' · ')}`
                                : ''}
                            </div>
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            variant={alreadyFullPack ? 'ghost' : 'outline'}
                            disabled={
                              isOffline ||
                              isDownloadingAny ||
                              !hasAnyDownloadOption ||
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
                    {availableNovels.length > 40 && (
                      <div
                        className={cn(
                          'py-2 text-center text-[11px]',
                          isDarkMode ? 'text-[#9c9284]' : 'text-[#6c5236]',
                        )}
                      >
                        Showing 40 of {availableNovels.length} books — filter above or use Download All to save all {bulkCounts.total}.
                      </div>
                    )}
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
