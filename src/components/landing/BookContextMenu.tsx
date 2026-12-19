import React from 'react';
import { createPortal } from 'react-dom';
import {
  Tag,
  UserRound,
  SlidersHorizontal,
  Play,
  ChevronRight,
  Image as ImageIcon,
  List,
  BarChart3,
  Users,
  Network,
  Loader2,
  CheckCircle2,
  RotateCcw,
  Archive,
  Check,
  FilePenLine,
  Download,
  Trash2,
  BookOpen,
  BookmarkPlus,
  BookmarkCheck,
  Ban,
  Folder,
  FolderPlus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AdminTab } from '../AdminPanel';
import type { BookVersion, NovelMetadata } from '../../types';
import type { User } from '../../firebase';
import { getNovelBookPageCount } from '../../data/novelPageCounts';
import { getNovelGenres } from '../../lib/novelLandingHelpers';
import { getNovelData } from '../../data/bookData';
import {
  removeOfflineBook,
  saveBookForOffline,
} from '../../services/offlineBooksService';
import { useOfflineBooks, useOfflineMode } from '../../hooks/useOfflineMode';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  getLocalizedShelfName,
  getSubShelves,
  getTopLevelShelves,
  type ShelfDefinition,
} from '../../services/shelfService';

export interface BookContextMenuState {
  novel: NovelMetadata;
  x: number;
  y: number;
}

export interface BeginReadingSubmenuState {
  version: BookVersion;
  top: number;
  left: number;
}

export interface BookContextMenuProps {
  isDarkMode: boolean;
  user: User | null;
  contextMenu: BookContextMenuState | null;
  setContextMenu: React.Dispatch<React.SetStateAction<BookContextMenuState | null>>;
  contextMenuPos: { left: number; top: number } | null;
  contextMenuRef: React.RefObject<HTMLDivElement | null>;
  submenuRef: React.RefObject<HTMLDivElement | null>;
  completedNovelIds: string[];
  currentlyReadingNovelIds?: string[];
  wantToReadNovelIds?: string[];
  shelves?: ShelfDefinition[];
  novelPageProgress: Record<string, { read: number; total: number }>;
  novelCompletions: Record<string, number>;
  selectedGenre: string | null;
  setSelectedGenre: (updater: string | null | ((prev: string | null) => string | null)) => void;
  selectedAuthor: string | null;
  setSelectedAuthor: (updater: string | null | ((prev: string | null) => string | null)) => void;
  readerViewMode: 'visual' | 'stacked';
  beginReadingSubmenu: BeginReadingSubmenuState | null;
  setBeginReadingSubmenu: React.Dispatch<React.SetStateAction<BeginReadingSubmenuState | null>>;
  expandedTouchVersion: BookVersion | null;
  setExpandedTouchVersion: React.Dispatch<React.SetStateAction<BookVersion | null>>;
  openBeginReadingSubmenu: (triggerEl: HTMLElement, version: BookVersion) => void;
  closeBeginReadingMenus: () => void;
  scheduleSubmenuClose: () => void;
  clearSubmenuCloseTimer: () => void;
  onOpenAdmin: () => void;
  onOpenAdminForNovel?: (novelId: string, tab?: AdminTab) => void;
  onBeginReading?: (novelId: string, version: BookVersion, viewMode?: 'visual' | 'stacked') => void;
  onOpenProgress?: (novelId: string) => void;
  onOpenDramatisPersonae?: (novelId: string) => void;
  onOpenRelationshipMap?: (novelId: string) => void;
  onToggleCurrentlyReading?: (novelId: string) => void;
  onToggleWantToRead?: (novelId: string) => void;
  onToggleBookInShelf?: (shelfId: string, novelId: string) => void;
  isConfirmingMarkComplete: boolean;
  setIsConfirmingMarkComplete: React.Dispatch<React.SetStateAction<boolean>>;
  isMarkingComplete: boolean;
  handleContextMarkComplete: (novel: NovelMetadata) => Promise<void>;
  isConfirmingReset: boolean;
  setIsConfirmingReset: React.Dispatch<React.SetStateAction<boolean>>;
  handleContextResetProgress: (novel: NovelMetadata) => void;
  isConfirmingArchive: boolean;
  setIsConfirmingArchive: React.Dispatch<React.SetStateAction<boolean>>;
  isArchivingBook: boolean;
  handleContextArchiveBook: (novel: NovelMetadata) => Promise<void>;
}

export const BookContextMenu: React.FC<BookContextMenuProps> = ({
  isDarkMode,
  user,
  contextMenu,
  setContextMenu,
  contextMenuPos,
  contextMenuRef,
  submenuRef,
  completedNovelIds,
  currentlyReadingNovelIds = [],
  wantToReadNovelIds = [],
  shelves = [],
  novelPageProgress,
  novelCompletions,
  selectedGenre,
  setSelectedGenre,
  selectedAuthor,
  setSelectedAuthor,
  readerViewMode,
  beginReadingSubmenu,
  setBeginReadingSubmenu,
  expandedTouchVersion,
  setExpandedTouchVersion,
  openBeginReadingSubmenu,
  closeBeginReadingMenus,
  scheduleSubmenuClose,
  clearSubmenuCloseTimer,
  onOpenAdmin,
  onOpenAdminForNovel,
  onBeginReading,
  onOpenProgress,
  onOpenDramatisPersonae,
  onOpenRelationshipMap,
  onToggleCurrentlyReading,
  onToggleWantToRead,
  onToggleBookInShelf,
  isConfirmingMarkComplete,
  setIsConfirmingMarkComplete,
  isMarkingComplete,
  handleContextMarkComplete,
  isConfirmingReset,
  setIsConfirmingReset,
  handleContextResetProgress,
  isConfirmingArchive,
  setIsConfirmingArchive,
  isArchivingBook,
  handleContextArchiveBook,
}) => {
  const { t } = useLanguage();
  const { isOffline } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const [isSavingOffline, setIsSavingOffline] = React.useState(false);
  const [addToSubmenuPos, setAddToSubmenuPos] = React.useState<{ top: number; left: number } | null>(null);
  const [activeParentShelfSubmenu, setActiveParentShelfSubmenu] = React.useState<{
    parentId: string;
    top: number;
    left: number;
  } | null>(null);
  const [isTouchAddToExpanded, setIsTouchAddToExpanded] = React.useState(false);
  const [touchExpandedParentShelfId, setTouchExpandedParentShelfId] = React.useState<string | null>(null);
  const addToCloseTimerRef = React.useRef<number | null>(null);

  const clearAddToCloseTimer = React.useCallback(() => {
    if (addToCloseTimerRef.current !== null) {
      window.clearTimeout(addToCloseTimerRef.current);
      addToCloseTimerRef.current = null;
    }
  }, []);

  const closeAddToMenus = React.useCallback(() => {
    clearAddToCloseTimer();
    setAddToSubmenuPos(null);
    setActiveParentShelfSubmenu(null);
  }, [clearAddToCloseTimer]);

  const scheduleAddToClose = React.useCallback(() => {
    clearAddToCloseTimer();
    addToCloseTimerRef.current = window.setTimeout(() => {
      setAddToSubmenuPos(null);
      setActiveParentShelfSubmenu(null);
    }, 180);
  }, [clearAddToCloseTimer]);

  React.useEffect(() => {
    setAddToSubmenuPos(null);
    setActiveParentShelfSubmenu(null);
    setIsTouchAddToExpanded(false);
    setTouchExpandedParentShelfId(null);
    clearAddToCloseTimer();
  }, [contextMenu?.novel.id, clearAddToCloseTimer]);

  React.useEffect(() => {
    return () => clearAddToCloseTimer();
  }, [clearAddToCloseTimer]);

  if (!contextMenu || typeof document === 'undefined') return null;

  const targetNovel = contextMenu.novel;
  const offlineRecord = offlineBooks.find((b) => b.novelId === targetNovel.id) ?? null;
  const isAvailable = targetNovel.available !== false;
  const isCompleted = completedNovelIds.includes(targetNovel.id);
  const visibleTopShelves = getTopLevelShelves(shelves, false);
  const hasShelfActions = Boolean(
    visibleTopShelves.length > 0 &&
      (onToggleBookInShelf || onToggleCurrentlyReading || onToggleWantToRead),
  );

  const isBookOnShelf = (shelfId: string): boolean => {
    if (shelfId === 'currently-reading') return currentlyReadingNovelIds.includes(targetNovel.id);
    if (shelfId === 'want-to-read') return wantToReadNovelIds.includes(targetNovel.id);
    return shelves.find((s) => s.id === shelfId)?.novelIds.includes(targetNovel.id) ?? false;
  };

  const handleToggleShelfMembership = (shelfId: string) => {
    if (onToggleBookInShelf) {
      onToggleBookInShelf(shelfId, targetNovel.id);
    } else if (shelfId === 'currently-reading' && onToggleCurrentlyReading) {
      onToggleCurrentlyReading(targetNovel.id);
    } else if (shelfId === 'want-to-read' && onToggleWantToRead) {
      onToggleWantToRead(targetNovel.id);
    }
  };

  const renderShelfMenuIcon = (shelfId: string, active: boolean) => {
    switch (shelfId) {
      case 'currently-reading':
        return <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
      case 'want-to-read':
        return active ? (
          <BookmarkCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        ) : (
          <BookmarkPlus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        );
      case 'done-reading':
        return <CheckCircle2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
      case 'did-not-finish':
        return <Ban className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
      default:
        return <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
    }
  };

  const openFlyoutNextTo = (triggerEl: HTMLElement, flyoutWidth: number, estHeight: number) => {
    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left =
      rect.right + 6 + flyoutWidth <= vw - 12
        ? rect.right + 6
        : Math.max(12, rect.left - flyoutWidth - 6);
    const top = Math.max(12, Math.min(rect.top - 6, vh - estHeight - 12));
    return { top, left };
  };
  const pageInfo = novelPageProgress[targetNovel.id];
  const totalPages = (pageInfo && pageInfo.total > 0)
    ? pageInfo.total
    : getNovelBookPageCount(targetNovel.id, 'unabridged');
  const readPages = pageInfo?.read || 0;
  const percent = novelCompletions[targetNovel.id] ?? (totalPages > 0 ? Math.min(100, Math.round((readPages / totalPages) * 100)) : 0);
  const hasProgress = readPages > 0 || isCompleted;
  const targetGenres = getNovelGenres(targetNovel);
  const primaryGenre = selectedGenre || targetGenres[0];
  const isAdmin = user?.email === 'jwalter1@gmail.com';

  const supportsAbridged =
    isAvailable && (!targetNovel.allowedVersions || targetNovel.allowedVersions.includes('abridged'));
  const supportsUnabridged =
    isAvailable && (!targetNovel.allowedVersions || targetNovel.allowedVersions.includes('unabridged'));

  return createPortal(
    <>
      <div
        ref={contextMenuRef}
        role="menu"
        aria-label={`Actions for ${targetNovel.title}`}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          left: contextMenuPos ? `${contextMenuPos.left}px` : `${contextMenu.x}px`,
          top: contextMenuPos ? `${contextMenuPos.top}px` : `${contextMenu.y}px`,
          visibility: contextMenuPos ? 'visible' : 'hidden',
        }}
        className={cn(
          "fixed z-[250] w-64 max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none",
          isDarkMode
            ? "bg-[#1a1714]/95 border-[#383027] text-[#ece6dd]"
            : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
        )}
      >
        {/* Card Context Header */}
        <div className={cn(
          "px-3.5 py-2.5 border-b flex items-start gap-2.5",
          isDarkMode ? "bg-[#14110e]/80 border-[#2e2822]" : "bg-[#f6f3ec]/90 border-[#e5dfd5]"
        )}>
          <span
            className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ring-1 ring-white/20"
            style={{ backgroundColor: targetNovel.accentColor }}
          />
          <div className="min-w-0 flex-1">
            <div className="font-serif font-bold text-xs leading-snug line-clamp-1">
              {targetNovel.title}
            </div>
            <div className={cn(
              "text-[11px] leading-tight mt-0.5 flex items-center justify-between gap-2 tabular-nums",
              isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
            )}>
              <span className="truncate">{targetNovel.author}</span>
              {isAvailable && (
                <span className="shrink-0 font-semibold">
                  {percent}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Area 1: Filter & Admin Actions */}
        {(primaryGenre || targetNovel.author || (isAdmin && isAvailable && (onOpenAdminForNovel || onOpenAdmin))) && (
          <div className="p-1.5 space-y-0.5 text-xs" onMouseEnter={closeBeginReadingMenus}>
            {/* Filter by Genre */}
            {primaryGenre && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSelectedGenre((prev) => (prev === primaryGenre ? null : primaryGenre));
                  setContextMenu(null);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#e6d7be] text-[#1b1109]"
                )}
              >
                <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">
                  {selectedGenre === primaryGenre
                    ? t('clearFilterFor', { name: primaryGenre })
                    : t('filterBy', { name: primaryGenre })}
                </span>
              </button>
            )}

            {/* Filter by Author */}
            {targetNovel.author && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const trimmedAuthor = targetNovel.author.trim();
                  setSelectedAuthor((prev) =>
                    prev === trimmedAuthor ? null : trimmedAuthor
                  );
                  setContextMenu(null);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#e6d7be] text-[#1b1109]"
                )}
              >
                <UserRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">
                  {selectedAuthor === targetNovel.author.trim()
                    ? t('clearFilterFor', { name: targetNovel.author })
                    : t('filterBy', { name: targetNovel.author })}
                </span>
              </button>
            )}

            {/* Admin: Edit Book Details & Open in Asset Manager */}
            {isAdmin && isAvailable && onOpenAdminForNovel && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onOpenAdminForNovel(targetNovel.id, 'details');
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#e6d7be] text-[#1b1109]"
                )}
              >
                <FilePenLine className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Edit Book Details</span>
              </button>
            )}
            {isAdmin && isAvailable && (onOpenAdminForNovel || onOpenAdmin) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  if (onOpenAdminForNovel) {
                    onOpenAdminForNovel(targetNovel.id);
                  } else {
                    onOpenAdmin();
                  }
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#e6d7be] text-[#1b1109]"
                )}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Open in Asset Manager</span>
              </button>
            )}
          </div>
        )}

        {/* Area 2: Editions & Companion Views */}
        {isAvailable && (
          <div className={cn(
            "p-1.5 space-y-0.5 text-xs border-t",
            isDarkMode
              ? "bg-[#15120f]/60 border-[#2e2822]"
              : "bg-[#f8f5ee]/70 border-[#e7e0d4]"
          )}>
            <div className={cn(
              "px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-widest",
              isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
            )}>
              {t('readAndExplore')}
            </div>

            {/* Split Begin Reading: Unabridged & Abridged (Level 1 -> Reader Type Submenu) */}
            {onBeginReading && (supportsUnabridged || supportsAbridged) && (
              <>
                {(['unabridged', 'abridged'] as BookVersion[]).map((versionOption) => {
                  const supported =
                    versionOption === 'abridged' ? supportsAbridged : supportsUnabridged;
                  const isSubmenuOpen = beginReadingSubmenu?.version === versionOption;
                  const isTouchExpanded = expandedTouchVersion === versionOption;
                  const editionLabel =
                    versionOption === 'abridged' ? t('abridged') : t('unabridged');

                  return (
                    <div key={versionOption}>
                      <button
                        type="button"
                        role="menuitem"
                        data-version={versionOption}
                        aria-haspopup="menu"
                        aria-expanded={isSubmenuOpen || isTouchExpanded}
                        disabled={!supported}
                        onMouseEnter={(e) => {
                          if (!supported) {
                            closeBeginReadingMenus();
                            return;
                          }
                          openBeginReadingSubmenu(e.currentTarget, versionOption);
                        }}
                        onMouseLeave={scheduleSubmenuClose}
                        onKeyDown={(e) => {
                          if (!supported) return;
                          if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            openBeginReadingSubmenu(e.currentTarget, versionOption);
                            window.setTimeout(() => {
                              submenuRef.current?.querySelector('button')?.focus();
                            }, 0);
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!supported) return;
                          const isTouchOnly =
                            typeof window !== 'undefined' &&
                            window.matchMedia('(hover: none)').matches;
                          if (isTouchOnly) {
                            setExpandedTouchVersion((prev) =>
                              prev === versionOption ? null : versionOption
                            );
                            return;
                          }
                          closeBeginReadingMenus();
                          setContextMenu(null);
                          onBeginReading(targetNovel.id, versionOption, readerViewMode);
                        }}
                        className={cn(
                          "w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors",
                          !supported
                            ? "opacity-40 cursor-not-allowed"
                            : cn(
                                "cursor-pointer",
                                isSubmenuOpen
                                  ? isDarkMode
                                    ? "bg-[#2a231c] text-amber-200"
                                    : "bg-[#eee8dc] text-[#1b1109]"
                                  : isDarkMode
                                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                                    : "hover:bg-[#b99d73] text-[#1b1109]"
                              )
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Play className="w-3.5 h-3.5 text-amber-500 fill-amber-500/20 shrink-0" />
                          <span className="truncate">{t('beginReading')} ({editionLabel})</span>
                        </span>
                        {supported ? (
                          <ChevronRight
                            className={cn(
                              "w-3.5 h-3.5 opacity-55 shrink-0 transition-transform",
                              isTouchExpanded && "rotate-90"
                            )}
                          />
                        ) : (
                          <span className="text-[9px] uppercase tracking-wider opacity-70 shrink-0">
                            N/A
                          </span>
                        )}
                      </button>

                      {/* Touch fallback inline Reader Type options */}
                      {supported && isTouchExpanded && (
                        <div className={cn(
                          "mt-0.5 ml-4 pl-2 border-l space-y-0.5",
                          isDarkMode ? "border-[#383027]" : "border-[#ddd5c8]"
                        )}>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExpandedTouchVersion(null);
                              setContextMenu(null);
                              onBeginReading(targetNovel.id, versionOption, 'visual');
                            }}
                            className={cn(
                              "w-full px-2 py-1 rounded-md flex items-center gap-2 text-left text-[11px] font-medium cursor-pointer",
                              isDarkMode ? "hover:bg-[#2a231c] text-[#ece6dd]" : "hover:bg-[#b99d73] text-[#1b1109]"
                            )}
                          >
                            <ImageIcon className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>{t('visualMode')}</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExpandedTouchVersion(null);
                              setContextMenu(null);
                              onBeginReading(targetNovel.id, versionOption, 'stacked');
                            }}
                            className={cn(
                              "w-full px-2 py-1 rounded-md flex items-center gap-2 text-left text-[11px] font-medium cursor-pointer",
                              isDarkMode ? "hover:bg-[#2a231c] text-[#ece6dd]" : "hover:bg-[#b99d73] text-[#1b1109]"
                            )}
                          >
                            <List className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>{t('stackedView')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            {/* Progress */}
            {onOpenProgress && (
              <button
                type="button"
                role="menuitem"
                onMouseEnter={closeBeginReadingMenus}
                onClick={() => {
                  closeBeginReadingMenus();
                  setContextMenu(null);
                  onOpenProgress(targetNovel.id);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#b99d73] text-[#1b1109]"
                )}
              >
                <BarChart3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{t('progress')}</span>
              </button>
            )}

            {/* Dramatis Personae */}
            {onOpenDramatisPersonae && (
              <button
                type="button"
                role="menuitem"
                onMouseEnter={closeBeginReadingMenus}
                onClick={() => {
                  closeBeginReadingMenus();
                  setContextMenu(null);
                  onOpenDramatisPersonae(targetNovel.id);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#b99d73] text-[#1b1109]"
                )}
              >
                <Users className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{t('dramatisPersonae')}</span>
              </button>
            )}

            {/* Relationship Map */}
            {onOpenRelationshipMap && (
              <button
                type="button"
                role="menuitem"
                onMouseEnter={closeBeginReadingMenus}
                onClick={() => {
                  closeBeginReadingMenus();
                  setContextMenu(null);
                  onOpenRelationshipMap(targetNovel.id);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-[#ece6dd]"
                    : "hover:bg-[#b99d73] text-[#1b1109]"
                )}
              >
                <Network className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{t('relationshipMap')}</span>
              </button>
            )}

            {/* Save / Remove Offline Copy */}
            {offlineRecord && offlineRecord.source === 'explicit' ? (
              <button
                type="button"
                role="menuitem"
                onMouseEnter={closeBeginReadingMenus}
                onClick={async () => {
                  await removeOfflineBook(targetNovel.id);
                  setContextMenu(null);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "hover:bg-[#2a231c] text-emerald-300"
                    : "hover:bg-[#b99d73] text-emerald-900"
                )}
              >
                <Trash2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">{t('removeOfflineCopy')}</span>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                disabled={isOffline || isSavingOffline}
                onMouseEnter={closeBeginReadingMenus}
                onClick={async () => {
                  if (isOffline || isSavingOffline) return;
                  setIsSavingOffline(true);
                  try {
                    const preferredVersion: BookVersion =
                      targetNovel.allowedVersions &&
                      targetNovel.allowedVersions.length > 0
                        ? targetNovel.allowedVersions.includes('unabridged')
                          ? 'unabridged'
                          : targetNovel.allowedVersions[0]
                        : 'unabridged';
                    const loaded = await getNovelData(targetNovel.id, preferredVersion);
                    if (loaded) {
                      await saveBookForOffline(loaded, { includeArtwork: true });
                    }
                    setContextMenu(null);
                  } catch (err) {
                    console.warn('Failed to save book for offline:', err);
                  } finally {
                    setIsSavingOffline(false);
                  }
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors",
                  isOffline || isSavingOffline
                    ? "opacity-50 cursor-not-allowed"
                    : cn(
                        "cursor-pointer",
                        isDarkMode
                          ? "hover:bg-[#2a231c] text-[#ece6dd]"
                          : "hover:bg-[#b99d73] text-[#1b1109]"
                      )
                )}
              >
                {isSavingOffline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span className="truncate">
                  {isSavingOffline
                    ? t('savingOffline')
                    : t('saveForOffline')}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Area 3: Shelves (Add to…), Progress Status & Admin Archive Mutations */}
        {((isAvailable && (!isCompleted || hasProgress || hasShelfActions)) || isAdmin) && (
          <div
            onMouseEnter={closeBeginReadingMenus}
            className={cn(
              "p-1.5 space-y-0.5 text-xs border-t",
              isDarkMode ? "border-[#2e2822]" : "border-[#e7e0d4]"
            )}
          >
            {isAvailable && hasShelfActions && (
              <div>
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(addToSubmenuPos) || isTouchAddToExpanded}
                  onMouseEnter={(e) => {
                    clearAddToCloseTimer();
                    closeBeginReadingMenus();
                    setAddToSubmenuPos(
                      openFlyoutNextTo(
                        e.currentTarget,
                        224,
                        Math.min(340, visibleTopShelves.length * 36 + 32),
                      ),
                    );
                  }}
                  onMouseLeave={scheduleAddToClose}
                  onClick={(e) => {
                    e.stopPropagation();
                    const isTouchOnly =
                      typeof window !== 'undefined' &&
                      window.matchMedia('(hover: none)').matches;
                    if (isTouchOnly) {
                      setIsTouchAddToExpanded((prev) => !prev);
                      return;
                    }
                    clearAddToCloseTimer();
                    setAddToSubmenuPos((prev) =>
                      prev
                        ? null
                        : openFlyoutNextTo(
                            e.currentTarget,
                            224,
                            Math.min(340, visibleTopShelves.length * 36 + 32),
                          ),
                    );
                  }}
                  className={cn(
                    "w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer",
                    addToSubmenuPos
                      ? isDarkMode
                        ? "bg-[#2a231c] text-amber-200"
                        : "bg-[#eee8dc] text-[#1b1109]"
                      : isDarkMode
                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                        : "hover:bg-[#e6d7be] text-[#1b1109]"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <FolderPlus className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">{t('addToEllipsis')}</span>
                  </span>
                  <ChevronRight
                    className={cn(
                      "w-3.5 h-3.5 opacity-55 shrink-0 transition-transform",
                      isTouchAddToExpanded && "rotate-90"
                    )}
                  />
                </button>

                {/* Touch-device inline expansion for Add to… -> Shelves -> Sub-shelves */}
                {isTouchAddToExpanded && (
                  <div
                    className={cn(
                      "mt-0.5 ml-4 pl-2 border-l space-y-0.5",
                      isDarkMode ? "border-[#383027]" : "border-[#ddd5c8]"
                    )}
                  >
                    {visibleTopShelves.map((shelf) => {
                      const active = isBookOnShelf(shelf.id);
                      const subShelves = getSubShelves(shelves, shelf.id, false);
                      const isSubExpanded = touchExpandedParentShelfId === shelf.id;
                      return (
                        <div key={shelf.id}>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              role="menuitemcheckbox"
                              aria-checked={active}
                              onClick={() => {
                                handleToggleShelfMembership(shelf.id);
                                setContextMenu(null);
                              }}
                              className={cn(
                                "flex-1 px-2 py-1 rounded-md flex items-center justify-between gap-2 text-left text-[11px] font-medium cursor-pointer",
                                isDarkMode
                                  ? "hover:bg-[#2a231c] text-[#ece6dd]"
                                  : "hover:bg-[#e6d7be] text-[#1b1109]"
                              )}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {renderShelfMenuIcon(shelf.id, active)}
                                <span className="truncate">{getLocalizedShelfName(shelf, t)}</span>
                              </span>
                              {active && <Check className="w-3 h-3 text-amber-500 shrink-0" />}
                            </button>
                            {subShelves.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTouchExpandedParentShelfId((prev) =>
                                    prev === shelf.id ? null : shelf.id,
                                  )
                                }
                                aria-label={`Show sub-shelves for ${getLocalizedShelfName(shelf, t)}`}
                                className="p-1 rounded hover:bg-white/10 cursor-pointer"
                              >
                                <ChevronRight
                                  className={cn(
                                    "w-3 h-3 transition-transform",
                                    isSubExpanded && "rotate-90",
                                  )}
                                />
                              </button>
                            )}
                          </div>
                          {subShelves.length > 0 && isSubExpanded && (
                            <div
                              className={cn(
                                "ml-3 pl-2 border-l space-y-0.5 mt-0.5",
                                isDarkMode ? "border-[#383027]" : "border-[#ddd5c8]"
                              )}
                            >
                              {subShelves.map((sub) => {
                                const subActive = isBookOnShelf(sub.id);
                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    role="menuitemcheckbox"
                                    aria-checked={subActive}
                                    onClick={() => {
                                      handleToggleShelfMembership(sub.id);
                                      setContextMenu(null);
                                    }}
                                    className={cn(
                                      "w-full px-2 py-1 rounded-md flex items-center justify-between gap-2 text-left text-[11px] cursor-pointer",
                                      isDarkMode
                                        ? "hover:bg-[#2a231c] text-[#ece6dd]"
                                        : "hover:bg-[#e6d7be] text-[#1b1109]"
                                    )}
                                  >
                                    <span className="truncate">{getLocalizedShelfName(sub, t)}</span>
                                    {subActive && <Check className="w-3 h-3 text-amber-500 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isAvailable && !isCompleted && (
              <button
                type="button"
                role="menuitem"
                disabled={isMarkingComplete}
                onClick={() => {
                  if (!isConfirmingMarkComplete) {
                    setIsConfirmingReset(false);
                    setIsConfirmingArchive(false);
                    setIsConfirmingMarkComplete(true);
                    return;
                  }
                  void handleContextMarkComplete(targetNovel);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer disabled:opacity-60",
                  isConfirmingMarkComplete && !isMarkingComplete
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : isDarkMode
                      ? "hover:bg-[#2a231c] text-emerald-300"
                      : "hover:bg-emerald-50 text-emerald-800"
                )}
              >
                {isMarkingComplete ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isMarkingComplete
                    ? `${t('loading')}…`
                    : isConfirmingMarkComplete
                      ? t('confirmMarkComplete')
                      : t('markAsComplete')}
                </span>
              </button>
            )}

            {isAvailable && hasProgress && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!isConfirmingReset) {
                    setIsConfirmingMarkComplete(false);
                    setIsConfirmingArchive(false);
                    setIsConfirmingReset(true);
                    return;
                  }
                  handleContextResetProgress(targetNovel);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer",
                  isConfirmingReset
                    ? "bg-red-600 text-white hover:bg-red-700"
                    : isDarkMode
                      ? "hover:bg-red-950/50 text-red-400"
                      : "hover:bg-red-50 text-red-700"
                )}
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>{isConfirmingReset ? t('confirmResetProgress') : t('resetProgress')}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                role="menuitem"
                disabled={isArchivingBook}
                onClick={() => {
                  if (!isConfirmingArchive) {
                    setIsConfirmingMarkComplete(false);
                    setIsConfirmingReset(false);
                    setIsConfirmingArchive(true);
                    return;
                  }
                  void handleContextArchiveBook(targetNovel);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors cursor-pointer disabled:opacity-60",
                  isConfirmingArchive && !isArchivingBook
                    ? "bg-amber-600 text-white hover:bg-amber-700"
                    : isDarkMode
                      ? "hover:bg-[#2a231c] text-amber-300"
                      : "hover:bg-amber-50 text-amber-800"
                )}
              >
                {isArchivingBook ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Archive className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isArchivingBook
                    ? 'Archiving...'
                    : isConfirmingArchive
                      ? 'Confirm Archive Book'
                      : 'Archive Book'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Level 1 Flyout: Add to… -> Shelves */}
      {addToSubmenuPos && hasShelfActions && (
        <div
          role="menu"
          aria-label={t('addToShelf')}
          onMouseEnter={clearAddToCloseTimer}
          onMouseLeave={scheduleAddToClose}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            left: `${addToSubmenuPos.left}px`,
            top: `${addToSubmenuPos.top}px`,
          }}
          className={cn(
            "fixed z-[255] w-56 max-h-[65vh] overflow-y-auto rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none p-1.5 space-y-0.5 text-xs",
            isDarkMode
              ? "bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]"
              : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
          )}
        >
          <div
            className={cn(
              "px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest",
              isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
            )}
          >
            {t('shelvesHeading')}
          </div>
          {visibleTopShelves.map((shelf) => {
            const active = isBookOnShelf(shelf.id);
            const subShelves = getSubShelves(shelves, shelf.id, false);
            const isSubOpen = activeParentShelfSubmenu?.parentId === shelf.id;
            return (
              <button
                key={shelf.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={active}
                aria-haspopup={subShelves.length > 0 ? 'menu' : undefined}
                aria-expanded={subShelves.length > 0 ? isSubOpen : undefined}
                onMouseEnter={(e) => {
                  clearAddToCloseTimer();
                  if (subShelves.length > 0) {
                    const pos = openFlyoutNextTo(
                      e.currentTarget,
                      208,
                      Math.min(280, subShelves.length * 34 + 32),
                    );
                    setActiveParentShelfSubmenu({ parentId: shelf.id, ...pos });
                  } else {
                    setActiveParentShelfSubmenu(null);
                  }
                }}
                onClick={() => {
                  handleToggleShelfMembership(shelf.id);
                  closeAddToMenus();
                  setContextMenu(null);
                }}
                className={cn(
                  "w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer",
                  isSubOpen
                    ? isDarkMode
                      ? "bg-[#2a231c] text-amber-200"
                      : "bg-[#eee8dc] text-[#1b1109]"
                    : isDarkMode
                      ? "hover:bg-[#2a231c] text-[#ece6dd]"
                      : "hover:bg-[#e6d7be] text-[#1b1109]"
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {renderShelfMenuIcon(shelf.id, active)}
                  <span className="truncate">{getLocalizedShelfName(shelf, t)}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {active && <Check className="w-3.5 h-3.5 text-amber-500" />}
                  {subShelves.length > 0 && (
                    <ChevronRight className="w-3.5 h-3.5 opacity-55" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Level 2 Flyout: Sub-Shelves for hovered shelf */}
      {activeParentShelfSubmenu && (() => {
        const parentShelf = shelves.find((s) => s.id === activeParentShelfSubmenu.parentId);
        const subShelves = getSubShelves(shelves, activeParentShelfSubmenu.parentId, false);
        if (!parentShelf || subShelves.length === 0) return null;
        return (
          <div
            role="menu"
            aria-label={`Sub-shelves of ${parentShelf.name}`}
            onMouseEnter={clearAddToCloseTimer}
            onMouseLeave={scheduleAddToClose}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: `${activeParentShelfSubmenu.left}px`,
              top: `${activeParentShelfSubmenu.top}px`,
            }}
            className={cn(
              "fixed z-[260] w-52 max-h-[60vh] overflow-y-auto rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none p-1.5 space-y-0.5 text-xs",
              isDarkMode
                ? "bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]"
                : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
            )}
          >
            <div
              className={cn(
                "px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest truncate",
                isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
              )}
            >
              {getLocalizedShelfName(parentShelf, t)}
            </div>
            {subShelves.map((sub) => {
              const subActive = isBookOnShelf(sub.id);
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={subActive}
                  onClick={() => {
                    handleToggleShelfMembership(sub.id);
                    closeAddToMenus();
                    setContextMenu(null);
                  }}
                  className={cn(
                    "w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer",
                    isDarkMode
                      ? "hover:bg-[#2a231c] text-[#ece6dd]"
                      : "hover:bg-[#e6d7be] text-[#1b1109]"
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Folder className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />
                    <span className="truncate">{getLocalizedShelfName(sub, t)}</span>
                  </span>
                  {subActive && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Level 2 Submenu: Reader Type for Abridged / Unabridged */}
      {beginReadingSubmenu && onBeginReading && (
        <div
          ref={submenuRef}
          role="menu"
          aria-label={`Reader type for ${beginReadingSubmenu.version} edition`}
          onMouseEnter={clearSubmenuCloseTimer}
          onMouseLeave={scheduleSubmenuClose}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prevVersion = beginReadingSubmenu.version;
              setBeginReadingSubmenu(null);
              const btn = contextMenuRef.current?.querySelector(`button[data-version="${prevVersion}"]`) as HTMLButtonElement | null;
              btn?.focus();
            }
          }}
          style={{
            left: `${beginReadingSubmenu.left}px`,
            top: `${beginReadingSubmenu.top}px`,
          }}
          className={cn(
            "fixed z-[255] w-56 rounded-xl border shadow-2xl font-sans backdrop-blur-xl select-none p-1.5 space-y-0.5 text-xs",
            isDarkMode
              ? "bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]"
              : "bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]"
          )}
        >
          <div className={cn(
            "px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest flex items-center justify-between gap-2",
            isDarkMode ? "text-[#8c8173]" : "text-[#7a7062]"
          )}>
            <span>{t('readerType')}</span>
            <span className="opacity-80">
              {beginReadingSubmenu.version === 'abridged' ? t('abridged') : t('unabridged')}
            </span>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const version = beginReadingSubmenu.version;
              closeBeginReadingMenus();
              setContextMenu(null);
              onBeginReading(targetNovel.id, version, 'visual');
            }}
            className={cn(
              "w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
              isDarkMode
                ? "hover:bg-[#2a231c] text-[#ece6dd]"
                : "hover:bg-[#b99d73] text-[#1b1109]"
            )}
          >
            <span className="flex items-start gap-2.5 min-w-0">
              <ImageIcon className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span className="min-w-0">
                <span className="block font-medium leading-tight">{t('visualMode')}</span>
                <span className={cn(
                  "block text-[10px] leading-tight mt-0.5",
                  isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
                )}>
                  {t('illustratedSceneCanvas')}
                </span>
              </span>
            </span>
            {readerViewMode === 'visual' && (
              <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const version = beginReadingSubmenu.version;
              closeBeginReadingMenus();
              setContextMenu(null);
              onBeginReading(targetNovel.id, version, 'stacked');
            }}
            className={cn(
              "w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer",
              isDarkMode
                ? "hover:bg-[#2a231c] text-[#ece6dd]"
                : "hover:bg-[#b99d73] text-[#1b1109]"
            )}
          >
            <span className="flex items-start gap-2.5 min-w-0">
              <List className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span className="min-w-0">
                <span className="block font-medium leading-tight">{t('stackedView')}</span>
                <span className={cn(
                  "block text-[10px] leading-tight mt-0.5",
                  isDarkMode ? "text-[#9c9284]" : "text-[#6b6257]"
                )}>
                  {t('continuousScrolledPassages')}
                </span>
              </span>
            </span>
            {readerViewMode === 'stacked' && (
              <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
          </button>
        </div>
      )}
    </>,
    document.body,
  );
};
