import React from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  CornerDownRight,
  Eye,
  EyeOff,
  FolderPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getSubShelves,
  getTopLevelShelves,
  getLocalizedShelfName,
  type ShelfDefinition,
} from '../../services/shelfService';
import { useLanguage } from '../../contexts/LanguageContext';

export interface ManageShelvesPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  shelves: ShelfDefinition[];
  bookCountByShelfId: Record<string, number>;
  promptOnExitReading: boolean;
  onTogglePromptOnExitReading: (enabled: boolean) => void;
  onCreateShelf: (name: string, parentId: string | null) => void;
  onSetShelfHidden: (shelfId: string, hidden: boolean) => void;
  onDeleteShelf: (shelfId: string) => void;
  onReorderShelves: (parentId: string | null, orderedIds: string[]) => void;
}

export const ManageShelvesPopover: React.FC<ManageShelvesPopoverProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  shelves,
  bookCountByShelfId,
  promptOnExitReading,
  onTogglePromptOnExitReading,
  onCreateShelf,
  onSetShelfHidden,
  onDeleteShelf,
  onReorderShelves,
}) => {
  const { t } = useLanguage();
  const [newName, setNewName] = React.useState('');
  const [selectedParentId, setSelectedParentId] = React.useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      setConfirmDeleteId(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const topShelves = getTopLevelShelves(shelves, true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateShelf(trimmed, selectedParentId || null);
    setNewName('');
    inputRef.current?.focus();
  };

  const moveSibling = (parentId: string | null, list: ShelfDefinition[], index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    const ids = list.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    onReorderShelves(parentId, ids);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('manageShelves')}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full max-w-md max-h-[85vh] flex flex-col rounded-2xl border shadow-2xl font-sans overflow-hidden',
          isDarkMode
            ? 'bg-[#181512] border-[#352d25] text-[#ece6dd]'
            : 'bg-[#f8eedb] border-[#9d7a4a]/70 text-[#1b1109]',
        )}
      >
        {/* Header */}
        <div
          className={cn(
            'px-4 py-3 border-b flex items-center justify-between gap-2',
            isDarkMode ? 'bg-[#13100d] border-[#2e2822]' : 'bg-[#efe0c5] border-[#b29161]/50',
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <FolderPlus className="w-4 h-4 text-amber-500 shrink-0" />
            <h2 className="font-serif font-bold text-base truncate">{t('manageShelves')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className={cn(
              'p-1 rounded-md transition-colors cursor-pointer',
              isDarkMode
                ? 'text-[#9c9284] hover:text-white hover:bg-white/10'
                : 'text-[#5b3f23] hover:text-[#1b1109] hover:bg-black/10',
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Create New Shelf / Sub-shelf Form */}
        <form
          onSubmit={handleSubmit}
          className={cn(
            'px-4 py-3 border-b space-y-2',
            isDarkMode ? 'border-[#2e2822] bg-[#15120f]' : 'border-[#b29161]/40 bg-[#f4e5c9]/65',
          )}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider opacity-75">
            {t('createShelfOrSubShelf')}
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={48}
              placeholder={selectedParentId ? t('newSubShelfNamePlaceholder') : t('newShelfNamePlaceholder')}
              className={cn(
                'flex-1 min-w-0 h-8 px-2.5 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/60',
                isDarkMode
                  ? 'bg-[#1e1a16] border-[#383027] text-[#ece6dd] placeholder:text-[#7c7265]'
                  : 'bg-[#fcf6ea] border-[#a58354]/60 text-[#1b1109] placeholder:text-[#7a5d3b]',
              )}
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className={cn(
                'inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold transition-colors shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                isDarkMode
                  ? 'bg-amber-500 text-[#140e07] hover:bg-amber-400'
                  : 'bg-[#7a4107] text-[#fdf6ea] hover:bg-[#5f3105]',
              )}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('createLabel')}</span>
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <label
              htmlFor="manage-shelf-parent-select"
              className={isDarkMode ? 'text-[#9c9284]' : 'text-[#5b3f23]'}
            >
              {t('placeUnderLabel')}
            </label>
            <select
              id="manage-shelf-parent-select"
              value={selectedParentId}
              onChange={(e) => setSelectedParentId(e.target.value)}
              className={cn(
                'flex-1 h-7 px-2 rounded-md border text-[11px] focus:outline-none focus:ring-2 focus:ring-amber-500/60',
                isDarkMode
                  ? 'bg-[#1e1a16] border-[#383027] text-[#ece6dd]'
                  : 'bg-[#fcf6ea] border-[#a58354]/60 text-[#1b1109]',
              )}
            >
              <option value="">{t('topLevelShelf')}</option>
              {topShelves.map((shelf) => (
                <option key={shelf.id} value={shelf.id}>
                  {t('subShelfOf', { name: getLocalizedShelfName(shelf, t) })}
                </option>
              ))}
            </select>
          </div>
        </form>

        {/* Shelf Hierarchy List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wider opacity-75">
              {t('yourShelves')}
            </span>
            <span className={isDarkMode ? 'text-[#9c9284]' : 'text-[#5b3f23]'}>
              {t('dragShelfTabsTip')}
            </span>
          </div>

          <ul className="space-y-1.5">
            {topShelves.map((shelf, idx) => {
              const subShelves = getSubShelves(shelves, shelf.id, true);
              const count = bookCountByShelfId[shelf.id] ?? shelf.novelIds.length;
              return (
                <li
                  key={shelf.id}
                  className={cn(
                    'rounded-xl border p-2 transition-colors',
                    shelf.hidden
                      ? isDarkMode
                        ? 'bg-[#14120f]/60 border-[#29231d] opacity-70'
                        : 'bg-[#ead8b9]/50 border-[#b29161]/40 opacity-75'
                      : isDarkMode
                        ? 'bg-[#1e1a16] border-[#322b23]'
                        : 'bg-[#fcf5e7]/85 border-[#b29161]/55',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="font-medium text-xs truncate">{getLocalizedShelfName(shelf, t)}</span>
                      <span
                        className={cn(
                          'text-[10px] tabular-nums px-1.5 py-px rounded-full',
                          isDarkMode
                            ? 'bg-white/5 text-[#9c9284]'
                            : 'bg-[#7a4107]/10 text-[#5b3f23]',
                        )}
                      >
                        {count}
                      </span>
                      {shelf.hidden && (
                        <span className="text-[10px] uppercase tracking-wider opacity-70">
                          {t('hiddenLabel')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSibling(null, topShelves, idx, -1)}
                        title="Move shelf left"
                        aria-label={`Move ${shelf.name} earlier`}
                        className="p-1 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === topShelves.length - 1}
                        onClick={() => moveSibling(null, topShelves, idx, 1)}
                        title="Move shelf right"
                        aria-label={`Move ${shelf.name} later`}
                        className="p-1 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedParentId(shelf.id);
                          inputRef.current?.focus();
                        }}
                        title={`Add sub-shelf under ${shelf.name}`}
                        aria-label={`Add sub-shelf under ${shelf.name}`}
                        className="p-1 rounded hover:bg-amber-500/15 text-amber-500 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetShelfHidden(shelf.id, !shelf.hidden)}
                        title={shelf.hidden ? `Show ${shelf.name}` : `Hide ${shelf.name}`}
                        aria-label={shelf.hidden ? `Show ${shelf.name}` : `Hide ${shelf.name}`}
                        className="p-1 rounded hover:bg-white/10 cursor-pointer"
                      >
                        {shelf.hidden ? (
                          <EyeOff className="w-3.5 h-3.5 opacity-75" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {!shelf.isBuiltIn && (
                        confirmDeleteId === shelf.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteShelf(shelf.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            {t('deleteConfirmShort')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(shelf.id)}
                            title={`Delete ${shelf.name}`}
                            aria-label={`Delete ${shelf.name}`}
                            className="p-1 rounded hover:bg-red-500/15 text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Nested Sub-Shelves */}
                  {subShelves.length > 0 && (
                    <ul
                      className={cn(
                        'mt-1.5 ml-3 pl-2.5 border-l space-y-1',
                        isDarkMode ? 'border-[#352d25]' : 'border-[#b29161]/50',
                      )}
                    >
                      {subShelves.map((sub, subIdx) => {
                        const subCount = bookCountByShelfId[sub.id] ?? sub.novelIds.length;
                        return (
                          <li
                            key={sub.id}
                            className={cn(
                              'flex items-center justify-between gap-2 py-0.5 text-[11px]',
                              sub.hidden && 'opacity-65',
                            )}
                          >
                            <div className="min-w-0 flex items-center gap-1.5">
                              <CornerDownRight className="w-3 h-3 opacity-55 shrink-0" />
                              <span className="truncate">{getLocalizedShelfName(sub, t)}</span>
                              <span className="text-[10px] opacity-65 tabular-nums">
                                ({subCount})
                              </span>
                              {sub.hidden && (
                                <span className="text-[9px] uppercase opacity-65">{t('hiddenLabel')}</span>
                              )}
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={subIdx === 0}
                                onClick={() => moveSibling(shelf.id, subShelves, subIdx, -1)}
                                title="Move sub-shelf up"
                                className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={subIdx === subShelves.length - 1}
                                onClick={() => moveSibling(shelf.id, subShelves, subIdx, 1)}
                                title="Move sub-shelf down"
                                className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetShelfHidden(sub.id, !sub.hidden)}
                                title={sub.hidden ? `Show ${sub.name}` : `Hide ${sub.name}`}
                                className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
                              >
                                {sub.hidden ? (
                                  <EyeOff className="w-3 h-3 opacity-75" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                              </button>
                              {confirmDeleteId === sub.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteShelf(sub.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
                                >
                                  {t('deleteConfirmShort')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(sub.id)}
                                  title={`Delete ${sub.name}`}
                                  className="p-0.5 rounded hover:bg-red-500/15 text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer: Exit Reading Reminder Toggle + Done */}
        <div
          className={cn(
            'px-4 py-3 border-t flex items-center justify-between gap-3',
            isDarkMode ? 'bg-[#13100d] border-[#2e2822]' : 'bg-[#efe0c5] border-[#b29161]/50',
          )}
        >
          <button
            type="button"
            onClick={() => onTogglePromptOnExitReading(!promptOnExitReading)}
            className={cn(
              'inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer rounded-md px-2 py-1 transition-colors',
              isDarkMode
                ? 'text-[#c9bfb2] hover:bg-white/10'
                : 'text-[#3d2817] hover:bg-black/5',
            )}
            title="Toggle asking to add books to a shelf when exiting reading mode"
          >
            {promptOnExitReading ? (
              <Bell className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <BellOff className="w-3.5 h-3.5 opacity-60 shrink-0" />
            )}
            <span>
              {t('shelfReminderExitTitle')}: <strong>{promptOnExitReading ? t('on') : t('off')}</strong>
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className={cn(
              'h-8 px-4 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
              isDarkMode
                ? 'bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]'
                : 'bg-[#2c241a] text-white hover:bg-[#3f3426]',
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
