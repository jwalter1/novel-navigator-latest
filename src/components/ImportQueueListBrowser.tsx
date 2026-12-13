import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ListOrdered,
  ListPlus,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { shouldAutoFocusDropdownInput } from '../lib/platform';
import { NovelMetadata } from '../types';
import {
  addImportQueueItemsBatch,
  ImportQueueItem,
} from '../services/importQueueService';
import {
  buildGreatestBooksListDirectory,
  GREATEST_BOOKS_LIST_CATEGORY_LABELS,
  GreatestBooksListCategory,
  GreatestBooksListDirectoryEntry,
  resolveGreatestBooksListEntries,
  UnifiedListBook,
} from '../data/greatestBooksLists';
import {
  ensureAuxiliaryCatalogLoaded,
  subscribeCatalogHydration,
} from '../lib/catalogDataLoader';
import { BookPremiseTooltip, resolveBookPremise } from './BookPremiseTooltip';

interface ImportQueueListBrowserProps {
  novels: NovelMetadata[];
  queueItems: ImportQueueItem[];
  isDarkMode: boolean;
  onSelectNovel: (novelId: string) => void;
  onCloseModal: () => void;
  onBatchAdded: (info: {
    count: number;
    listName: string;
    syncedToCloud: boolean;
  }) => void;
  onError: (message: string) => void;
}

type StatusFilter = 'all' | 'not_imported' | 'imported';
type ListSortField = 'default' | 'name' | 'books' | 'imported';
type ListSortDirection = 'asc' | 'desc';

function normalizeDropdownSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function sortListEntries(
  entries: GreatestBooksListDirectoryEntry[],
  sortField: ListSortField,
  sortDirection: ListSortDirection,
): GreatestBooksListDirectoryEntry[] {
  if (sortField === 'default') return entries;
  const sorted = [...entries];
  const dir = sortDirection === 'asc' ? 1 : -1;
  if (sortField === 'name') {
    sorted.sort(
      (a, b) =>
        a.list.name.localeCompare(b.list.name, undefined, { sensitivity: 'base' }) *
        dir,
    );
  } else if (sortField === 'books') {
    sorted.sort((a, b) => {
      const diff = (a.totalCount - b.totalCount) * dir;
      return diff !== 0 ? diff : a.list.name.localeCompare(b.list.name);
    });
  } else {
    sorted.sort((a, b) => {
      const diff = (a.completionPercent - b.completionPercent) * dir;
      if (diff !== 0) return diff;
      const countDiff = (a.importedCount - b.importedCount) * dir;
      return countDiff !== 0 ? countDiff : a.list.name.localeCompare(b.list.name);
    });
  }
  return sorted;
}

interface SearchableListSelectProps {
  entries: GreatestBooksListDirectoryEntry[];
  selectedListId: string;
  selectedLabel: string;
  onSelect: (listId: string) => void;
  onClear: () => void;
  isDarkMode: boolean;
}

const SearchableListSelect: React.FC<SearchableListSelectProps> = ({
  entries,
  selectedListId,
  selectedLabel,
  onSelect,
  onClear,
  isDarkMode,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const normalizedFilter = normalizeDropdownSearch(filterText);

  const filteredEntries = useMemo(() => {
    if (!normalizedFilter) return entries;
    return entries.filter((entry) => {
      const haystack = normalizeDropdownSearch(
        `${entry.list.name} ${entry.list.curator} ${GREATEST_BOOKS_LIST_CATEGORY_LABELS[entry.list.category]}`,
      );
      return haystack.includes(normalizedFilter);
    });
  }, [entries, normalizedFilter]);

  useEffect(() => {
    if (!isOpen) return;
    setFilterText('');
    const idx = selectedListId
      ? entries.findIndex((e) => e.list.id === selectedListId)
      : 0;
    setHighlightedIndex(idx >= 0 ? idx : 0);
    if (!shouldAutoFocusDropdownInput()) return;
    const id = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 15);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setHighlightedIndex((prev) => {
      if (filteredEntries.length === 0) return -1;
      if (prev < 0 || prev >= filteredEntries.length) return 0;
      return prev;
    });
  }, [filteredEntries.length, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    const handleCaptureKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (filterText) {
          setFilterText('');
        } else {
          setIsOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleCaptureKeyDown, true);
    };
  }, [isOpen, filterText]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-queue-list-option="${highlightedIndex}"]`,
    );
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const commitSelection = (listId: string) => {
    onSelect(listId);
    setIsOpen(false);
    setFilterText('');
    triggerRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredEntries.length === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % filteredEntries.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredEntries.length === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? filteredEntries.length - 1 : prev - 1,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredEntries.length) {
        commitSelection(filteredEntries[highlightedIndex].list.id);
      }
    }
  };

  const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]';

  return (
    <div ref={containerRef} className="relative w-full sm:w-64 shrink-0">
      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Choose a Greatest Books list"
          onClick={() => setIsOpen((prev) => !prev)}
          className={cn(
            'w-full h-8.5 pl-2.5 pr-8 rounded-lg font-sans text-xs border transition-colors flex items-center gap-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500',
            selectedLabel
              ? isDarkMode
                ? 'bg-[#221c15] border-amber-500/50 text-amber-100'
                : 'bg-[#d5bb90]/90 border-amber-400/70 text-amber-950'
              : isDarkMode
                ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] hover:border-[#42382f]'
                : 'bg-[#decaa9] border-[#dcd4c7] text-[#1b1109] hover:border-[#c8beae]',
          )}
        >
          <ListOrdered className="w-3.5 h-3.5 opacity-70 shrink-0" />
          <span
            className={cn(
              'truncate flex-1',
              !selectedLabel && mutedText,
            )}
          >
            {selectedLabel || 'Choose a Greatest Books list…'}
          </span>
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 opacity-60 shrink-0 transition-transform duration-150',
              isOpen && 'rotate-180',
            )}
          />
        </button>

        {selectedLabel && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
              setIsOpen(false);
            }}
            aria-label="Clear selected list"
            className={cn(
              'absolute right-7 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer transition-colors',
              mutedText,
              isDarkMode ? 'hover:text-[#ece6dd]' : 'hover:text-[#241910]',
            )}
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          className={cn(
            'absolute left-0 right-0 sm:w-[340px] top-full mt-1.5 rounded-xl border shadow-xl z-40 overflow-hidden font-sans',
            isDarkMode
              ? 'bg-[#1a1612]/98 border-[#342c24] text-[#ece6dd] backdrop-blur-md'
              : 'bg-[#decaa9]/98 border-[#96784e] text-[#1b1109] backdrop-blur-md',
          )}
        >
          <div
            className={cn(
              'p-2 border-b',
              isDarkMode ? 'border-[#2c251e]' : 'border-[#ebe4d9]',
            )}
          >
            <div className="relative">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                  mutedText,
                )}
              />
              <input
                ref={searchRef}
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Search lists…"
                aria-label="Filter Greatest Books lists"
                className={cn(
                  'w-full h-8 pl-8 pr-7 rounded-lg text-xs border focus:outline-none focus:ring-1 focus:ring-amber-500',
                  isDarkMode
                    ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#72685c]'
                    : 'bg-[#dcc7a5] border-[#dcd4c7] text-[#1b1109] placeholder:text-[#8c8376]',
                )}
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  aria-label="Clear list filter"
                  className={cn(
                    'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                    mutedText,
                  )}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div
            ref={listRef}
            role="listbox"
            aria-label="Greatest Books lists"
            className="max-h-72 overflow-y-auto p-1.5 space-y-0.5"
          >
            {filteredEntries.length === 0 ? (
              <div className={cn('py-6 px-3 text-center text-xs', mutedText)}>
                No lists match “{filterText.trim()}”.
              </div>
            ) : (
              filteredEntries.map((entry, idx) => {
                const isSelected = entry.list.id === selectedListId;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={entry.list.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-queue-list-option={idx}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => commitSelection(entry.list.id)}
                    className={cn(
                      'w-full px-2.5 py-2 rounded-lg text-left transition-colors flex items-start justify-between gap-2 cursor-pointer',
                      isHighlighted
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-[#ece6dd]'
                          : 'bg-[#c7ae87] text-[#1b1109]'
                        : isSelected
                          ? isDarkMode
                            ? 'bg-amber-500/10 text-amber-200'
                            : 'bg-[#d5bb90] text-amber-950'
                          : isDarkMode
                            ? 'text-[#ded6ca] hover:bg-white/[0.04]'
                            : 'text-[#2b2520] hover:bg-black/[0.03]',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-serif font-semibold text-xs leading-snug truncate">
                          {entry.list.name}
                        </span>
                        {isSelected && (
                          <Check className="w-3 h-3 text-amber-500 shrink-0" />
                        )}
                      </div>
                      <div className={cn('text-[11px] truncate mt-0.5', mutedText)}>
                        {GREATEST_BOOKS_LIST_CATEGORY_LABELS[entry.list.category]} ·{' '}
                        {entry.list.curator}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'text-[11px] tabular-nums whitespace-nowrap shrink-0 mt-0.5',
                        mutedText,
                      )}
                    >
                      {entry.importedCount}/{entry.totalCount}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ImportQueueListBrowser: React.FC<ImportQueueListBrowserProps> = ({
  novels,
  queueItems,
  isDarkMode,
  onSelectNovel,
  onCloseModal,
  onBatchAdded,
  onError,
}) => {
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [listQuery, setListQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<GreatestBooksListCategory | 'all'>('all');
  const [listSortField, setListSortField] = useState<ListSortField>('default');
  const [listSortDirection, setListSortDirection] = useState<ListSortDirection>('desc');

  const [bookFilter, setBookFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [isAddingSelected, setIsAddingSelected] = useState<boolean>(false);
  const [catalogVersion, setCatalogVersion] = useState<number>(0);

  useEffect(() => {
    const unsub = subscribeCatalogHydration(() => {
      setCatalogVersion((v) => v + 1);
    });
    void ensureAuxiliaryCatalogLoaded().catch(() => {});
    return unsub;
  }, []);

  const listDirectory = useMemo(
    () => buildGreatestBooksListDirectory(novels, queueItems),
    // catalogVersion re-runs directory construction once auxiliary lists hydrate from S3
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [novels, queueItems, catalogVersion],
  );

  const selectedListEntry = useMemo(
    () => listDirectory.find((entry) => entry.list.id === selectedListId) ?? null,
    [listDirectory, selectedListId],
  );

  const handleToggleListSort = useCallback((field: Exclude<ListSortField, 'default'>) => {
    setListSortField((prevField) => {
      if (prevField === field) {
        setListSortDirection((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return prevField;
      }
      setListSortDirection(field === 'name' ? 'asc' : 'desc');
      return field;
    });
  }, []);

  const filteredDirectory = useMemo(() => {
    const q = normalizeDropdownSearch(listQuery);
    const matched = listDirectory.filter((entry) => {
      if (categoryFilter !== 'all' && entry.list.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const metaHaystack = normalizeDropdownSearch(
        `${entry.list.name} ${entry.list.curator} ${entry.list.description} ${GREATEST_BOOKS_LIST_CATEGORY_LABELS[entry.list.category]}`,
      );
      if (metaHaystack.includes(q)) return true;
      return entry.list.books.some((b) =>
        normalizeDropdownSearch(`${b.title} ${b.author}`).includes(q),
      );
    });
    return sortListEntries(matched, listSortField, listSortDirection);
  }, [listDirectory, categoryFilter, listQuery, listSortField, listSortDirection]);

  const handleSelectList = useCallback((listId: string) => {
    setSelectedListId(listId);
    setBookFilter('');
    setStatusFilter('all');
    setSelectedKeys(new Set());
  }, []);

  const handleClearList = useCallback(() => {
    setSelectedListId('');
    setBookFilter('');
    setStatusFilter('all');
    setSelectedKeys(new Set());
  }, []);

  const resolved = useMemo(() => {
    if (!selectedListEntry) {
      return { notImported: [], queued: [], imported: [], all: [] };
    }
    return resolveGreatestBooksListEntries({
      list: selectedListEntry.list,
      novels,
      queueItems,
    });
  }, [selectedListEntry, novels, queueItems]);

  // Prune any selected keys that moved out of notImported (e.g. just queued)
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const validKeys = new Set(resolved.notImported.map((w) => w.key));
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (validKeys.has(k)) {
          next.add(k);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [resolved.notImported]);

  const filterBookList = useCallback(
    (list: UnifiedListBook[]) => {
      const q = normalizeDropdownSearch(bookFilter);
      if (!q) return list;
      return list.filter((b) =>
        normalizeDropdownSearch(
          `${b.title} ${b.author} ${b.year || ''} ${b.genre || ''} ${b.notes || ''} ${b.listNote || ''}`,
        ).includes(q),
      );
    },
    [bookFilter],
  );

  const visibleNotImported = useMemo(
    () => (statusFilter === 'imported' ? [] : filterBookList(resolved.notImported)),
    [statusFilter, filterBookList, resolved.notImported],
  );

  const visibleQueued = useMemo(
    () => (statusFilter === 'all' ? filterBookList(resolved.queued) : []),
    [statusFilter, filterBookList, resolved.queued],
  );

  const visibleImported = useMemo(
    () => (statusFilter === 'not_imported' ? [] : filterBookList(resolved.imported)),
    [statusFilter, filterBookList, resolved.imported],
  );

  const toggleBookSelection = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const book of visibleNotImported) {
        next.add(book.key);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedKeys(new Set());
  };

  const selectedBooks = useMemo(
    () => resolved.notImported.filter((b) => selectedKeys.has(b.key)),
    [resolved.notImported, selectedKeys],
  );

  const handleAddSelectedToQueue = async () => {
    if (!selectedListEntry || selectedBooks.length === 0 || isAddingSelected) return;
    setIsAddingSelected(true);
    try {
      const listName = selectedListEntry.list.name;
      const { items: added, syncedToCloud } = await addImportQueueItemsBatch(
        selectedBooks.map((book) => ({
          title: book.title,
          author: book.author,
          year: book.year,
          genre: book.genre,
          priority: 'normal',
          notes: book.notes || `From ${listName} (#${book.rank}).`,
        })),
      );

      setSelectedKeys(new Set());
      onBatchAdded({
        count: added.length,
        listName,
        syncedToCloud,
      });
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Unable to add the selected books to the queue.',
      );
    } finally {
      setIsAddingSelected(false);
    }
  };

  const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]';
  const borderColor = isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]';
  const dividerColor = isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]';
  const subtleSurface = isDarkMode
    ? 'bg-[#1a1612] border-[#2a241e]'
    : 'bg-[#f6f2ea] border-[#e6e0d5]';
  const inputClass = cn(
    'h-8.5 rounded-lg font-sans text-xs border shadow-none focus-visible:ring-1 focus-visible:ring-amber-500',
    isDarkMode
      ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#72685c]'
      : 'bg-[#decaa9] border-[#dcd4c7] text-[#1b1109] placeholder:text-[#8c8376]',
  );

  const allVisibleNotImportedSelected =
    visibleNotImported.length > 0 &&
    visibleNotImported.every((b) => selectedKeys.has(b.key));

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* List Picker & Directory Search Bar */}
      <div className={cn('px-5 py-3 border-b shrink-0 space-y-2.5', subtleSurface)}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <SearchableListSelect
            entries={listDirectory}
            selectedListId={selectedListId}
            selectedLabel={selectedListEntry?.list.name || ''}
            onSelect={(listId) => {
              setListQuery('');
              handleSelectList(listId);
            }}
            onClear={handleClearList}
            isDarkMode={isDarkMode}
          />

          <div className="relative flex-1 min-w-0">
            <Search
              className={cn(
                'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                mutedText,
              )}
            />
            <Input
              value={selectedListEntry ? bookFilter : listQuery}
              onChange={(e) =>
                selectedListEntry
                  ? setBookFilter(e.target.value)
                  : setListQuery(e.target.value)
              }
              placeholder={
                selectedListEntry
                  ? 'Filter books in this list by title or author…'
                  : 'Filter lists by name, curator, or book title…'
              }
              aria-label={
                selectedListEntry
                  ? 'Filter books in selected list'
                  : 'Filter Greatest Books lists'
              }
              className={cn(inputClass, 'pl-8 pr-7')}
            />
            {(selectedListEntry ? bookFilter : listQuery) && (
              <button
                type="button"
                onClick={() =>
                  selectedListEntry ? setBookFilter('') : setListQuery('')
                }
                aria-label="Clear filter"
                className={cn(
                  'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                  mutedText,
                )}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Row when browsing directory */}
        {!selectedListEntry && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            {(
              [
                { key: 'all', label: 'All Lists' },
                { key: 'all-time', label: GREATEST_BOOKS_LIST_CATEGORY_LABELS['all-time'] },
                { key: 'awards', label: GREATEST_BOOKS_LIST_CATEGORY_LABELS.awards },
                { key: 'genre-era', label: GREATEST_BOOKS_LIST_CATEGORY_LABELS['genre-era'] },
                { key: 'nonfiction', label: GREATEST_BOOKS_LIST_CATEGORY_LABELS.nonfiction },
                { key: 'world', label: GREATEST_BOOKS_LIST_CATEGORY_LABELS.world },
              ] as const
            ).map((cat) => {
              const active = categoryFilter === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(cat.key)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border',
                    active
                      ? isDarkMode
                        ? 'bg-[#2a231c] border-amber-500/45 text-amber-200'
                        : 'bg-[#decaa9] border-amber-400/70 text-amber-950 shadow-2xs'
                      : isDarkMode
                        ? 'bg-transparent border-transparent text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/[0.04]'
                        : 'bg-transparent border-transparent text-[#665e53] hover:text-[#241910] hover:bg-black/[0.03]',
                  )}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Selected List Context Bar */}
        {selectedListEntry && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleClearList}
                className={cn(
                  'inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  mutedText,
                  isDarkMode ? 'hover:text-[#ece6dd]' : 'hover:text-[#241910]',
                )}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All lists</span>
              </button>
              <span className={cn('opacity-35', mutedText)}>·</span>
              <h3 className="font-serif font-bold text-base leading-tight truncate">
                {selectedListEntry.list.name}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
              <span
                className={cn(
                  'font-semibold whitespace-nowrap',
                  isDarkMode ? 'text-amber-300/95' : 'text-amber-800',
                )}
              >
                {selectedListEntry.completionPercent}% in library
              </span>
              <span className={cn('opacity-35', mutedText)}>·</span>
              <span className={mutedText}>
                {resolved.imported.length} imported · {resolved.queued.length} queued ·{' '}
                {resolved.notImported.length} not imported
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {!selectedListEntry ? (
        /* Greatest Books Lists Directory View */
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {filteredDirectory.length === 0 ? (
            <div className="py-12 px-4 text-center max-w-md mx-auto">
              <ListOrdered className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
              <h3 className="font-serif font-bold text-base">
                No matching Greatest Books lists
              </h3>
              <p className={cn('text-xs mt-1.5 leading-relaxed', mutedText)}>
                Try a different keyword or switch back to All Lists to browse the full
                collection.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between pb-2">
                <p
                  className={cn(
                    'text-[11px] font-medium uppercase tracking-wider tabular-nums',
                    mutedText,
                  )}
                >
                  Greatest Books Lists · {filteredDirectory.length}
                </p>
                <p className={cn('text-[11px]', mutedText)}>
                  Select a list to browse &amp; queue books
                </p>
              </div>
              <div
                className={cn(
                  'pb-1.5 border-b flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider select-none',
                  borderColor,
                  mutedText,
                )}
              >
                <button
                  type="button"
                  onClick={() => handleToggleListSort('name')}
                  className={cn(
                    'flex-1 min-w-0 inline-flex items-center gap-1 text-left transition-colors cursor-pointer whitespace-nowrap',
                    listSortField === 'name'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                      : isDarkMode
                        ? 'hover:text-[#ece6dd]'
                        : 'hover:text-[#241910]',
                  )}
                >
                  <span>List</span>
                  {listSortField === 'name' ? (
                    listSortDirection === 'asc' ? (
                      <ArrowUp className="w-3 h-3 shrink-0" />
                    ) : (
                      <ArrowDown className="w-3 h-3 shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleListSort('books')}
                  className={cn(
                    'w-16 shrink-0 inline-flex items-center justify-end gap-1 transition-colors cursor-pointer whitespace-nowrap',
                    listSortField === 'books'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                      : isDarkMode
                        ? 'hover:text-[#ece6dd]'
                        : 'hover:text-[#241910]',
                  )}
                >
                  <span>Books</span>
                  {listSortField === 'books' ? (
                    listSortDirection === 'desc' ? (
                      <ArrowDown className="w-3 h-3 shrink-0" />
                    ) : (
                      <ArrowUp className="w-3 h-3 shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleListSort('imported')}
                  className={cn(
                    'w-32 sm:w-40 shrink-0 inline-flex items-center justify-end gap-1 transition-colors cursor-pointer whitespace-nowrap',
                    listSortField === 'imported'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                      : isDarkMode
                        ? 'hover:text-[#ece6dd]'
                        : 'hover:text-[#241910]',
                  )}
                >
                  <span>Library</span>
                  {listSortField === 'imported' ? (
                    listSortDirection === 'desc' ? (
                      <ArrowDown className="w-3 h-3 shrink-0" />
                    ) : (
                      <ArrowUp className="w-3 h-3 shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
                  )}
                </button>
              </div>
              <ul className={cn('divide-y', dividerColor)}>
                {filteredDirectory.map((entry) => {
                  const statParts: string[] = [];
                  if (entry.importedCount > 0) {
                    statParts.push(`${entry.importedCount} imported`);
                  }
                  if (entry.queuedCount > 0) {
                    statParts.push(`${entry.queuedCount} queued`);
                  }
                  if (statParts.length === 0) {
                    statParts.push(`${entry.notImportedCount} available`);
                  }

                  return (
                    <li key={entry.list.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setListQuery('');
                          handleSelectList(entry.list.id);
                        }}
                        className={cn(
                          'w-full py-2.5 px-1.5 -mx-1.5 rounded-lg flex items-center gap-3 text-left transition-colors cursor-pointer',
                          isDarkMode
                            ? 'hover:bg-white/[0.04]'
                            : 'hover:bg-black/[0.03]',
                        )}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-serif font-semibold text-[15px] leading-snug truncate">
                            {entry.list.name}
                          </div>
                          <div
                            className={cn(
                              'text-xs mt-0.5 truncate',
                              mutedText,
                            )}
                          >
                            {GREATEST_BOOKS_LIST_CATEGORY_LABELS[entry.list.category]} ·{' '}
                            {entry.list.curator}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'w-16 shrink-0 text-right text-xs tabular-nums whitespace-nowrap font-medium',
                            isDarkMode ? 'text-[#d4cabd]' : 'text-[#443d35]',
                          )}
                        >
                          {entry.totalCount}
                        </span>
                        <span
                          className={cn(
                            'w-32 sm:w-40 shrink-0 text-right text-xs tabular-nums whitespace-nowrap truncate',
                            mutedText,
                          )}
                        >
                          {statParts.join(' · ')}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      ) : (
        /* Selected List Books View */
        <>
          {/* Secondary status filter toolbar + list description */}
          <div
            className={cn(
              'px-5 py-2 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0',
              borderColor,
            )}
          >
            <div
              className={cn(
                'inline-flex items-center p-0.5 rounded-lg border text-xs tabular-nums self-start',
                isDarkMode
                  ? 'bg-[#110f0c] border-[#2c2620]'
                  : 'bg-[#f1ede5] border-[#dfd8cc]',
              )}
            >
              {(
                [
                  { key: 'all', label: 'All', count: resolved.all.length },
                  {
                    key: 'not_imported',
                    label: 'Not imported',
                    count: resolved.notImported.length,
                  },
                  {
                    key: 'imported',
                    label: 'Imported',
                    count: resolved.imported.length,
                  },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={cn(
                      'px-2.5 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer',
                      active
                        ? isDarkMode
                          ? 'bg-[#26201a] text-[#ece6dd]'
                          : 'bg-[#decaa9] text-[#1b1109]'
                        : isDarkMode
                          ? 'text-[#9c9284] hover:text-[#ece6dd]'
                          : 'text-[#665e53] hover:text-[#241910]',
                    )}
                  >
                    {tab.label} <span className="opacity-65">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            <p className={cn('text-xs truncate', mutedText)}>
              {selectedListEntry.list.curator}
            </p>
          </div>

          {/* Scrollable List Book Sections */}
          <div className="flex-1 overflow-y-auto px-5 py-3 space-y-5">
            {visibleNotImported.length === 0 &&
            visibleQueued.length === 0 &&
            visibleImported.length === 0 ? (
              <div className="py-12 px-4 text-center max-w-md mx-auto">
                <BookOpen className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                <h3 className="font-serif font-bold text-base">
                  {bookFilter.trim()
                    ? 'No matching books in this list'
                    : statusFilter === 'not_imported'
                      ? 'Every book on this list is imported or queued'
                      : statusFilter === 'imported'
                        ? 'No imported books from this list yet'
                        : 'No books found in this list'}
                </h3>
                <p className={cn('text-xs mt-1.5 leading-relaxed', mutedText)}>
                  {bookFilter.trim()
                    ? 'Try a different title or author keyword, or clear the search box.'
                    : 'Switch back to All to inspect the complete list.'}
                </p>
              </div>
            ) : (
              <>
                {/* Section 1: Not Imported (Checkbox selectable) */}
                {visibleNotImported.length > 0 && (
                  <section aria-label="Not imported books in list">
                    <div
                      className={cn(
                        'pb-2 border-b flex items-center justify-between gap-2',
                        borderColor,
                      )}
                    >
                      <h4
                        className={cn(
                          'text-[11px] font-semibold uppercase tracking-wider tabular-nums',
                          mutedText,
                        )}
                      >
                        Not Imported · {visibleNotImported.length}
                      </h4>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={
                            allVisibleNotImportedSelected
                              ? handleClearSelection
                              : handleSelectAllVisible
                          }
                          className={cn(
                            'font-medium transition-colors whitespace-nowrap cursor-pointer',
                            isDarkMode
                              ? 'text-amber-300 hover:text-amber-200'
                              : 'text-amber-800 hover:text-amber-900',
                          )}
                        >
                          {allVisibleNotImportedSelected
                            ? 'Deselect all'
                            : 'Select all'}
                        </button>
                        {selectedKeys.size > 0 && !allVisibleNotImportedSelected && (
                          <button
                            type="button"
                            onClick={handleClearSelection}
                            className={cn(
                              'font-medium transition-colors whitespace-nowrap cursor-pointer',
                              mutedText,
                              isDarkMode
                                ? 'hover:text-[#ece6dd]'
                                : 'hover:text-[#241910]',
                            )}
                          >
                            Clear ({selectedKeys.size})
                          </button>
                        )}
                      </div>
                    </div>

                    <ul className={cn('divide-y', dividerColor)}>
                      {visibleNotImported.map((book) => {
                        const checked = selectedKeys.has(book.key);
                        const metaParts: string[] = [book.author];
                        if (book.greatestBooksScore !== null) {
                          metaParts.push(`Greatest Books ${book.greatestBooksScore}`);
                        }
                        if (book.genre) {
                          metaParts.push(book.genre);
                        }
                        if (book.listNote) {
                          metaParts.push(book.listNote);
                        }
                        metaParts.push('Not imported');

                        return (
                          <li key={book.key}>
                            <label
                              className={cn(
                                'flex items-start gap-3 py-3 px-2 -mx-2 rounded-lg transition-colors cursor-pointer select-none',
                                checked
                                  ? isDarkMode
                                    ? 'bg-amber-500/[0.08]'
                                    : 'bg-amber-500/[0.07]'
                                  : isDarkMode
                                    ? 'hover:bg-white/[0.03]'
                                    : 'hover:bg-black/[0.025]',
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBookSelection(book.key)}
                                className="mt-1 h-4 w-4 rounded accent-amber-600 cursor-pointer shrink-0"
                              />
                              <span
                                className={cn(
                                  'w-6 text-right text-xs tabular-nums mt-0.5 shrink-0 font-medium',
                                  mutedText,
                                )}
                              >
                                #{book.rank}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  <BookPremiseTooltip
                                    premise={resolveBookPremise({
                                      title: book.title,
                                      author: book.author,
                                      notes: book.notes || book.matchedQueueItem?.notes,
                                      matchedNovel: book.matchedNovel,
                                      listNote: book.listNote,
                                    })}
                                    isDarkMode={isDarkMode}
                                  >
                                    <span className="font-serif font-bold text-[15px] leading-snug">
                                      {book.title}
                                    </span>
                                  </BookPremiseTooltip>
                                  {book.year && (
                                    <span className={cn('text-xs tabular-nums', mutedText)}>
                                      {book.year}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={cn(
                                    'text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
                                    mutedText,
                                  )}
                                >
                                  {metaParts.map((part, idx) => (
                                    <React.Fragment key={`${book.key}-m-${idx}`}>
                                      {idx > 0 && <span className="opacity-45">·</span>}
                                      <span
                                        className={
                                          idx === 0
                                            ? isDarkMode
                                              ? 'text-[#d4cabd] font-medium'
                                              : 'text-[#3b342c] font-medium'
                                            : part.startsWith('Greatest Books')
                                              ? isDarkMode
                                                ? 'text-amber-300 font-medium'
                                                : 'text-amber-800 font-medium'
                                              : undefined
                                        }
                                      >
                                        {part}
                                      </span>
                                    </React.Fragment>
                                  ))}
                                </div>
                                {book.notes && (
                                  <p
                                    className={cn(
                                      'text-xs mt-1 leading-relaxed line-clamp-2',
                                      mutedText,
                                    )}
                                  >
                                    {book.notes}
                                  </p>
                                )}
                              </div>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* Section 2: Already in Queue */}
                {visibleQueued.length > 0 && (
                  <section aria-label="List books already in queue">
                    <div className={cn('pb-2 border-b', borderColor)}>
                      <h4
                        className={cn(
                          'text-[11px] font-semibold uppercase tracking-wider tabular-nums',
                          mutedText,
                        )}
                      >
                        Already in Queue · {visibleQueued.length}
                      </h4>
                    </div>

                    <ul className={cn('divide-y', dividerColor)}>
                      {visibleQueued.map((book) => (
                        <li
                          key={book.key}
                          className="flex items-start gap-3 py-3"
                        >
                          <ListPlus
                            className={cn(
                              'w-4 h-4 mt-0.5 shrink-0',
                              isDarkMode ? 'text-amber-400/80' : 'text-amber-700/80',
                            )}
                          />
                          <span
                            className={cn(
                              'w-6 text-right text-xs tabular-nums mt-0.5 shrink-0 font-medium',
                              mutedText,
                            )}
                          >
                            #{book.rank}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <BookPremiseTooltip
                                premise={resolveBookPremise({
                                  title: book.title,
                                  author: book.author,
                                  notes: book.notes || book.matchedQueueItem?.notes,
                                  matchedNovel: book.matchedNovel,
                                  listNote: book.listNote,
                                })}
                                isDarkMode={isDarkMode}
                              >
                                <span className="font-serif font-bold text-[15px] leading-snug">
                                  {book.title}
                                </span>
                              </BookPremiseTooltip>
                              {book.year && (
                                <span className={cn('text-xs tabular-nums', mutedText)}>
                                  {book.year}
                                </span>
                              )}
                            </div>
                            <div
                              className={cn(
                                'text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
                                mutedText,
                              )}
                            >
                              <span
                                className={
                                  isDarkMode
                                    ? 'text-[#d4cabd] font-medium'
                                    : 'text-[#3b342c] font-medium'
                                }
                              >
                                {book.author}
                              </span>
                              {book.greatestBooksScore !== null && (
                                <>
                                  <span className="opacity-45">·</span>
                                  <span
                                    className={
                                      isDarkMode
                                        ? 'text-amber-300 font-medium'
                                        : 'text-amber-800 font-medium'
                                    }
                                  >
                                    Greatest Books {book.greatestBooksScore}
                                  </span>
                                </>
                              )}
                              {book.genre && (
                                <>
                                  <span className="opacity-45">·</span>
                                  <span>{book.genre}</span>
                                </>
                              )}
                              {book.listNote && (
                                <>
                                  <span className="opacity-45">·</span>
                                  <span>{book.listNote}</span>
                                </>
                              )}
                              <span className="opacity-45">·</span>
                              <span
                                className={
                                  isDarkMode
                                    ? 'text-amber-300/90 font-medium'
                                    : 'text-amber-800 font-medium'
                                }
                              >
                                In queue
                              </span>
                            </div>
                            {book.notes && (
                              <p
                                className={cn(
                                  'text-xs mt-1 leading-relaxed line-clamp-2',
                                  mutedText,
                                )}
                              >
                                {book.notes}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Section 3: Imported in Library */}
                {visibleImported.length > 0 && (
                  <section aria-label="Imported books from list">
                    <div className={cn('pb-2 border-b', borderColor)}>
                      <h4
                        className={cn(
                          'text-[11px] font-semibold uppercase tracking-wider tabular-nums',
                          mutedText,
                        )}
                      >
                        Imported in Library · {visibleImported.length}
                      </h4>
                    </div>

                    <ul className={cn('divide-y', dividerColor)}>
                      {visibleImported.map((book) => (
                        <li
                          key={book.key}
                          className="flex items-start justify-between gap-3 py-3"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <CheckCircle2
                              className={cn(
                                'w-4 h-4 mt-0.5 shrink-0',
                                isDarkMode ? 'text-emerald-400' : 'text-emerald-600',
                              )}
                            />
                            <span
                              className={cn(
                                'w-6 text-right text-xs tabular-nums mt-0.5 shrink-0 font-medium',
                                mutedText,
                              )}
                            >
                              #{book.rank}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <BookPremiseTooltip
                                  premise={resolveBookPremise({
                                    title: book.title,
                                    author: book.author,
                                    notes: book.notes || book.matchedQueueItem?.notes,
                                    matchedNovel: book.matchedNovel,
                                    listNote: book.listNote,
                                  })}
                                  isDarkMode={isDarkMode}
                                >
                                  <span className="font-serif font-bold text-[15px] leading-snug">
                                    {book.title}
                                  </span>
                                </BookPremiseTooltip>
                                {book.year && (
                                  <span className={cn('text-xs tabular-nums', mutedText)}>
                                    {book.year}
                                  </span>
                                )}
                              </div>
                              <div
                                className={cn(
                                  'text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
                                  mutedText,
                                )}
                              >
                                <span
                                  className={
                                    isDarkMode
                                      ? 'text-[#d4cabd] font-medium'
                                      : 'text-[#3b342c] font-medium'
                                  }
                                >
                                  {book.author}
                                </span>
                                {book.greatestBooksScore !== null && (
                                  <>
                                    <span className="opacity-45">·</span>
                                    <span
                                      className={
                                        isDarkMode
                                          ? 'text-amber-300 font-medium'
                                          : 'text-amber-800 font-medium'
                                      }
                                    >
                                      Greatest Books {book.greatestBooksScore}
                                    </span>
                                  </>
                                )}
                                {book.genre && (
                                  <>
                                    <span className="opacity-45">·</span>
                                    <span>{book.genre}</span>
                                  </>
                                )}
                                {book.listNote && (
                                  <>
                                    <span className="opacity-45">·</span>
                                    <span>{book.listNote}</span>
                                  </>
                                )}
                                <span className="opacity-45">·</span>
                                <span
                                  className={
                                    isDarkMode
                                      ? 'text-emerald-400 font-medium'
                                      : 'text-emerald-700 font-medium'
                                  }
                                >
                                  Imported
                                </span>
                              </div>
                              {book.notes && (
                                <p
                                  className={cn(
                                    'text-xs mt-1 leading-relaxed line-clamp-2',
                                    mutedText,
                                  )}
                                >
                                  {book.notes}
                                </p>
                              )}
                            </div>
                          </div>

                          {book.matchedNovel && (
                            <button
                              type="button"
                              onClick={() => {
                                onCloseModal();
                                onSelectNovel(book.matchedNovel!.id);
                              }}
                              className={cn(
                                'inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                                isDarkMode
                                  ? 'text-emerald-300 hover:bg-emerald-950/50'
                                  : 'text-emerald-800 hover:bg-emerald-50',
                              )}
                            >
                              <span>Open</span>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>

          {/* Sticky Bottom Selection Action Bar */}
          {selectedBooks.length > 0 && (
            <div
              className={cn(
                'px-5 py-3 border-t flex items-center justify-between gap-3 shrink-0',
                isDarkMode
                  ? 'bg-[#1c1814] border-[#2e2822]'
                  : 'bg-[#f4f1ea] border-[#ddd6ca]',
              )}
            >
              <div className="flex items-center gap-3 min-w-0 text-xs tabular-nums">
                <span className="font-semibold">
                  {selectedBooks.length}{' '}
                  {selectedBooks.length === 1 ? 'book' : 'books'} selected
                </span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  disabled={isAddingSelected}
                  className={cn(
                    'font-medium underline-offset-4 hover:underline cursor-pointer disabled:opacity-50',
                    mutedText,
                  )}
                >
                  Clear
                </button>
              </div>

              <Button
                type="button"
                size="sm"
                disabled={isAddingSelected}
                onClick={() => void handleAddSelectedToQueue()}
                className="h-8.5 px-4 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isAddingSelected ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>
                  {isAddingSelected
                    ? 'Adding…'
                    : `Add ${selectedBooks.length} to Queue`}
                </span>
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
