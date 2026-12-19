import React from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  BookOpen,
  BookOpenCheck,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getLocalizedShelfName,
  getShelfStoreState,
  getSubShelves,
  getTopLevelShelves,
  removeBookFromCustomShelf,
  subscribeToShelves,
  toggleBookInCustomShelf,
  type ShelfDefinition,
} from '../services/shelfService';
import { useLanguage } from '../contexts/LanguageContext';

export interface TitlePageMoveToShelfMenuProps {
  novelId: string;
  isDarkMode: boolean;
  currentlyReadingNovelIds: string[];
  wantToReadNovelIds: string[];
  onToggleCurrentlyReading: (novelId: string) => void;
  onToggleWantToRead: (novelId: string) => void;
}

export const TitlePageMoveToShelfMenu: React.FC<TitlePageMoveToShelfMenuProps> = ({
  novelId,
  isDarkMode,
  currentlyReadingNovelIds,
  wantToReadNovelIds,
  onToggleCurrentlyReading,
  onToggleWantToRead,
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = React.useState(false);
  const [expandedParentIds, setExpandedParentIds] = React.useState<Record<string, boolean>>({});
  const [menuPos, setMenuPos] = React.useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [shelves, setShelves] = React.useState<ShelfDefinition[]>(
    () => getShelfStoreState().shelves,
  );
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  const computeMenuPosition = React.useCallback((requiredHeight: number) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const menuW = 240;
    const gap = 6;
    const margin = 10;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const left = Math.max(margin, Math.min(rect.right - menuW, vw - menuW - margin));
    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);
    const capHeight = Math.round(vh * 0.65);

    if (spaceBelow >= requiredHeight || spaceBelow >= spaceAbove) {
      return {
        left,
        top: rect.bottom + gap,
        maxHeight: Math.max(120, Math.min(capHeight, spaceBelow)),
      };
    }
    return {
      left,
      bottom: vh - rect.top + gap,
      maxHeight: Math.max(120, Math.min(capHeight, spaceAbove)),
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!isOpen || !menuRef.current) return;
    const measuredHeight = menuRef.current.offsetHeight;
    if (measuredHeight <= 0) return;
    const next = computeMenuPosition(measuredHeight);
    if (!next) return;
    setMenuPos((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.bottom === next.bottom &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next,
    );
  }, [isOpen, computeMenuPosition]);

  React.useEffect(() => {
    setShelves(getShelfStoreState().shelves);
    return subscribeToShelves(() => {
      setShelves(getShelfStoreState().shelves);
    });
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleScroll = () => setIsOpen(false);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen]);

  const visibleTopShelves = React.useMemo(
    () => getTopLevelShelves(shelves, false),
    [shelves],
  );

  const isOnShelf = React.useCallback(
    (shelfId: string): boolean => {
      if (shelfId === 'currently-reading') return currentlyReadingNovelIds.includes(novelId);
      if (shelfId === 'want-to-read') return wantToReadNovelIds.includes(novelId);
      return shelves.find((s) => s.id === shelfId)?.novelIds.includes(novelId) ?? false;
    },
    [currentlyReadingNovelIds, wantToReadNovelIds, shelves, novelId],
  );

  const activeShelfNames = React.useMemo(() => {
    const names: string[] = [];
    for (const shelf of shelves) {
      if (!shelf.hidden && isOnShelf(shelf.id)) {
        names.push(getLocalizedShelfName(shelf, t));
      }
    }
    return names;
  }, [shelves, isOnShelf, t]);

  const handleToggleShelf = (shelfId: string) => {
    const currentlyActive = isOnShelf(shelfId);
    const targetDef = shelves.find((s) => s.id === shelfId);

    // Prevent book from living on both parent shelf and one of its sub-shelves
    if (!currentlyActive && targetDef) {
      if (targetDef.parentId) {
        if (targetDef.parentId === 'currently-reading' && currentlyReadingNovelIds.includes(novelId)) {
          onToggleCurrentlyReading(novelId);
        } else if (targetDef.parentId === 'want-to-read' && wantToReadNovelIds.includes(novelId)) {
          onToggleWantToRead(novelId);
        } else {
          removeBookFromCustomShelf(targetDef.parentId, novelId);
        }
      } else {
        for (const sub of shelves) {
          if (sub.parentId === shelfId && sub.novelIds.includes(novelId)) {
            removeBookFromCustomShelf(sub.id, novelId);
          }
        }
      }
    }

    if (shelfId === 'currently-reading') {
      onToggleCurrentlyReading(novelId);
      return;
    }
    if (shelfId === 'want-to-read') {
      onToggleWantToRead(novelId);
      return;
    }
    toggleBookInCustomShelf(shelfId, novelId);
  };

  const toggleMenu = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    const pos = computeMenuPosition(240);
    if (pos) {
      setMenuPos(pos);
    }
    setIsOpen(true);
  };

  const renderIcon = (shelfId: string, active: boolean) => {
    switch (shelfId) {
      case 'currently-reading':
        return active ? (
          <BookOpenCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        ) : (
          <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        );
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

  const hasActiveShelf = activeShelfNames.length > 0;
  const triggerLabel =
    activeShelfNames.length === 1
      ? activeShelfNames[0]
      : activeShelfNames.length > 1
        ? `${activeShelfNames[0]} +${activeShelfNames.length - 1}`
        : t('moveToEllipsis');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={
          hasActiveShelf
            ? t('onShelvesTooltip', { shelves: activeShelfNames.join(', ') })
            : t('moveToShelfTooltip')
        }
        className={cn(
          'h-8 px-3 text-[11px] font-sans font-semibold rounded-full inline-flex items-center gap-1.5 border transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
          hasActiveShelf
            ? isDarkMode
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30'
              : 'light-bronze-btn'
            : isDarkMode
              ? 'bg-[#211c18] border-[#383027] text-[#cfc7bc] hover:bg-[#2c251f] hover:text-white'
              : 'light-vellum-btn',
        )}
      >
        <FolderInput className="w-3.5 h-3.5 shrink-0" />
        <span className="max-w-[160px] truncate">{triggerLabel}</span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 shrink-0 opacity-75 transition-transform',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={t('moveToShelf')}
            onClick={(e) => e.stopPropagation()}
            style={{
              left: menuPos.left,
              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
              maxHeight: menuPos.maxHeight,
            }}
            className={cn(
              'fixed z-[240] w-60 overflow-y-auto rounded-xl border shadow-2xl font-sans text-xs p-1.5 space-y-0.5 backdrop-blur-xl select-none',
              isDarkMode
                ? 'bg-[#1a1714]/98 border-[#383027] text-[#ece6dd]'
                : 'bg-[#fdfdfb]/98 border-[#ddd5c8] text-[#1b1109]',
            )}
          >
            <div
              className={cn(
                'px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest',
                isDarkMode ? 'text-[#8c8173]' : 'text-[#7a7062]',
              )}
            >
              {t('moveToShelf')}
            </div>
            {visibleTopShelves.map((shelf) => {
              const active = isOnShelf(shelf.id);
              const subShelves = getSubShelves(shelves, shelf.id, false);
              const isSubExpanded = Boolean(expandedParentIds[shelf.id]);
              return (
                <div key={shelf.id}>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={active}
                      onClick={() => handleToggleShelf(shelf.id)}
                      className={cn(
                        'flex-1 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left font-medium transition-colors cursor-pointer min-w-0',
                        isDarkMode
                          ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                          : 'hover:bg-[#e6d7be] text-[#1b1109]',
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {renderIcon(shelf.id, active)}
                        <span className="truncate">{getLocalizedShelfName(shelf, t)}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                    </button>
                    {subShelves.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedParentIds((prev) => ({
                            ...prev,
                            [shelf.id]: !prev[shelf.id],
                          }))
                        }
                        aria-label={`Toggle sub-shelves for ${shelf.name}`}
                        className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <ChevronRight
                          className={cn(
                            'w-3.5 h-3.5 opacity-65 transition-transform',
                            isSubExpanded && 'rotate-90',
                          )}
                        />
                      </button>
                    )}
                  </div>
                  {subShelves.length > 0 && isSubExpanded && (
                    <div
                      className={cn(
                        'ml-4 pl-2 border-l space-y-0.5 my-0.5',
                        isDarkMode ? 'border-[#383027]' : 'border-[#ddd5c8]',
                      )}
                    >
                      {subShelves.map((sub) => {
                        const subActive = isOnShelf(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={subActive}
                            onClick={() => handleToggleShelf(sub.id)}
                            className={cn(
                              'w-full px-2 py-1 rounded-md flex items-center justify-between gap-2 text-left text-[11px] font-medium transition-colors cursor-pointer',
                              isDarkMode
                                ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                                : 'hover:bg-[#e6d7be] text-[#1b1109]',
                            )}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <Folder className="w-3 h-3 text-amber-500/80 shrink-0" />
                              <span className="truncate">{getLocalizedShelfName(sub, t)}</span>
                            </span>
                            {subActive && (
                              <Check className="w-3 h-3 text-amber-500 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
};
