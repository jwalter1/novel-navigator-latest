import React from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  BookOpenCheck,
  BookmarkCheck,
  Check,
  CheckCircle2,
  CornerDownRight,
  Folder,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../types';
import {
  getLocalizedShelfName,
  getShelfStoreState,
  getSubShelves,
  getTopLevelShelves,
  removeBookFromCustomShelf,
  setPromptOnExitReading,
  subscribeToShelves,
  toggleBookInCustomShelf,
  type ShelfDefinition,
} from '../services/shelfService';
import { useLanguage } from '../contexts/LanguageContext';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';

export interface ExitReadingShelfModalProps {
  novel: NovelMetadata | null;
  isDarkMode: boolean;
  currentlyReadingNovelIds: string[];
  wantToReadNovelIds: string[];
  onToggleCurrentlyReading: (novelId: string) => void;
  onToggleWantToRead: (novelId: string) => void;
  onClose: () => void;
}

export const ExitReadingShelfModal: React.FC<ExitReadingShelfModalProps> = ({
  novel,
  isDarkMode,
  currentlyReadingNovelIds,
  wantToReadNovelIds,
  onToggleCurrentlyReading,
  onToggleWantToRead,
  onClose,
}) => {
  const { t, isNonEnglish } = useLanguage();
  const trNovel = useTranslatedTexts(novel ? [novel.title] : [], {
    enabled: Boolean(novel) && isNonEnglish,
  });
  const [dontShowAgain, setDontShowAgain] = React.useState(false);
  const [shelves, setShelves] = React.useState<ShelfDefinition[]>(
    () => getShelfStoreState().shelves,
  );

  React.useEffect(() => {
    setShelves(getShelfStoreState().shelves);
    return subscribeToShelves(() => {
      setShelves(getShelfStoreState().shelves);
    });
  }, []);

  React.useEffect(() => {
    if (novel) {
      setDontShowAgain(false);
    }
  }, [novel]);

  const handleClose = React.useCallback(() => {
    if (dontShowAgain) {
      setPromptOnExitReading(false);
    }
    onClose();
  }, [dontShowAgain, onClose]);

  React.useEffect(() => {
    if (!novel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [novel, handleClose]);

  if (!novel || typeof document === 'undefined') return null;

  const visibleTopShelves = getTopLevelShelves(shelves, false);

  const isOnShelf = (shelfId: string): boolean => {
    if (shelfId === 'currently-reading') return currentlyReadingNovelIds.includes(novel.id);
    if (shelfId === 'want-to-read') return wantToReadNovelIds.includes(novel.id);
    return shelves.find((s) => s.id === shelfId)?.novelIds.includes(novel.id) ?? false;
  };

  const toggleShelf = (shelfId: string) => {
    const currentlyActive = isOnShelf(shelfId);
    const targetDef = shelves.find((s) => s.id === shelfId);

    // When adding to a sub-shelf, remove from its parent; when adding to a parent, remove from its sub-shelves
    if (!currentlyActive && targetDef) {
      if (targetDef.parentId) {
        if (targetDef.parentId === 'currently-reading' && currentlyReadingNovelIds.includes(novel.id)) {
          onToggleCurrentlyReading(novel.id);
        } else if (targetDef.parentId === 'want-to-read' && wantToReadNovelIds.includes(novel.id)) {
          onToggleWantToRead(novel.id);
        } else {
          removeBookFromCustomShelf(targetDef.parentId, novel.id);
        }
      } else {
        for (const sub of shelves) {
          if (sub.parentId === shelfId && sub.novelIds.includes(novel.id)) {
            removeBookFromCustomShelf(sub.id, novel.id);
          }
        }
      }
    }

    if (shelfId === 'currently-reading') {
      onToggleCurrentlyReading(novel.id);
      return;
    }
    if (shelfId === 'want-to-read') {
      onToggleWantToRead(novel.id);
      return;
    }
    toggleBookInCustomShelf(shelfId, novel.id);
  };

  const renderShelfIcon = (shelfId: string) => {
    switch (shelfId) {
      case 'currently-reading':
        return <BookOpenCheck className="w-4 h-4 text-amber-500 shrink-0" />;
      case 'want-to-read':
        return <BookmarkCheck className="w-4 h-4 text-emerald-500 shrink-0" />;
      case 'done-reading':
        return <CheckCircle2 className="w-4 h-4 text-sky-500 shrink-0" />;
      case 'did-not-finish':
        return <Ban className="w-4 h-4 text-rose-400 shrink-0" />;
      default:
        return <Folder className="w-4 h-4 text-amber-500 shrink-0" />;
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('addToShelfPromptTitle')}
      data-testid="exit-reading-shelf-modal"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full max-w-md rounded-2xl border shadow-2xl font-sans overflow-hidden',
          isDarkMode
            ? 'bg-[#181512] border-[#352d25] text-[#ece6dd]'
            : 'bg-[#f8eedb] border-[#9d7a4a]/70 text-[#1b1109]',
        )}
      >
        {/* Header */}
        <div
          className={cn(
            'px-4 py-3.5 border-b flex items-start justify-between gap-3',
            isDarkMode ? 'bg-[#13100d] border-[#2e2822]' : 'bg-[#efe0c5] border-[#b29161]/50',
          )}
        >
          <div className="min-w-0">
            <h2 className="font-serif font-bold text-base leading-snug">
              {t('addToShelfPromptTitle')}
            </h2>
            <p
              className={cn(
                'text-xs mt-0.5 truncate',
                isDarkMode ? 'text-[#a89e90]' : 'text-[#5b3f23]',
              )}
            >
              <strong className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}>
                {trNovel(novel.title)}
              </strong>{' '}
              · {t('byAuthor', { author: novel.author })}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('close')}
            className={cn(
              'p-1 rounded-md transition-colors cursor-pointer shrink-0',
              isDarkMode
                ? 'text-[#9c9284] hover:text-white hover:bg-white/10'
                : 'text-[#5b3f23] hover:text-[#1b1109] hover:bg-black/10',
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Shelves List */}
        <div className="px-4 py-3.5 max-h-[55vh] overflow-y-auto space-y-2">
          <p className={cn('text-xs', isDarkMode ? 'text-[#a89e90]' : 'text-[#5b3f23]')}>
            {t('addToShelfPromptSubtitle')}
          </p>

          <div className="space-y-1.5">
            {visibleTopShelves.map((shelf) => {
              const active = isOnShelf(shelf.id);
              const subShelves = getSubShelves(shelves, shelf.id, false);
              return (
                <div key={shelf.id} className="space-y-1">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleShelf(shelf.id)}
                    className={cn(
                      'w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left text-xs font-medium transition-all cursor-pointer',
                      active
                        ? isDarkMode
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-100'
                          : 'bg-[#ead6b2] border-[#8c5718]/65 text-[#1b1109]'
                        : isDarkMode
                          ? 'bg-[#1e1a16] border-[#2e2822] text-[#ece6dd] hover:border-[#463c32]'
                          : 'bg-[#fcf5e7]/80 border-[#b29161]/45 text-[#1b1109] hover:bg-[#f2e2c6]',
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {renderShelfIcon(shelf.id)}
                      <span className="truncate">{getLocalizedShelfName(shelf, t)}</span>
                    </span>
                    {active && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
                  </button>

                  {subShelves.length > 0 && (
                    <div className="ml-4 flex flex-wrap gap-1.5 pt-0.5">
                      {subShelves.map((sub) => {
                        const subActive = isOnShelf(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            aria-pressed={subActive}
                            onClick={() => toggleShelf(sub.id)}
                            className={cn(
                              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer',
                              subActive
                                ? isDarkMode
                                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                                  : 'bg-[#ead6b2] border-[#8c5718]/65 text-[#1b1109]'
                                : isDarkMode
                                  ? 'bg-[#15120f] border-[#2e2822] text-[#c4b9aa] hover:border-[#4a4035]'
                                  : 'bg-[#fcf5e7] border-[#b29161]/45 text-[#3d2817] hover:bg-[#f2e2c6]',
                            )}
                          >
                            <CornerDownRight className="w-3 h-3 opacity-60 shrink-0" />
                            <span>{getLocalizedShelfName(sub, t)}</span>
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
        </div>

        {/* Footer: Don't show again + Done */}
        <div
          className={cn(
            'px-4 py-3 border-t flex flex-wrap items-center justify-between gap-3',
            isDarkMode ? 'bg-[#13100d] border-[#2e2822]' : 'bg-[#efe0c5] border-[#b29161]/50',
          )}
        >
          <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded border-amber-600/50 accent-amber-600 cursor-pointer"
            />
            <span className={isDarkMode ? 'text-[#b4a99b]' : 'text-[#4e3621]'}>
              {t('dontShowReminderAgain')}{' '}
              <span className="opacity-75">{t('reEnableInSettings')}</span>
            </span>
          </label>

          <button
            type="button"
            onClick={handleClose}
            className={cn(
              'h-8 px-4 rounded-lg text-xs font-semibold cursor-pointer transition-colors shrink-0',
              isDarkMode
                ? 'bg-amber-500 text-[#140e07] hover:bg-amber-400'
                : 'bg-[#7a4107] text-[#fdf6ea] hover:bg-[#5f3105]',
            )}
          >
            {t('done')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
