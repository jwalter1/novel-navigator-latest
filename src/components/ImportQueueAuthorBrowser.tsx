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
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { shouldAutoFocusDropdownInput } from '../lib/platform';
import { NovelMetadata } from '../types';
import {
  compareAuthorsByGreatestScore,
  getGreatestAuthorScore,
} from '../data/greatestAuthorsScores';
import {
  addImportQueueItemsBatch,
  ImportQueueItem,
} from '../services/importQueueService';
import {
  AuthorDirectoryEntry,
  buildAuthorDirectory,
  buildUnifiedAuthorWorks,
  cleanCanonicalAuthorName,
  fetchAuthorBibliography,
  getCachedAuthorBibliography,
  RemoteAuthorWork,
  UnifiedAuthorWork,
} from '../services/authorWorksService';
import {
  ensureAuxiliaryCatalogLoaded,
  subscribeCatalogHydration,
} from '../lib/catalogDataLoader';
import { BookPremiseTooltip, resolveBookPremise } from './BookPremiseTooltip';

interface ImportQueueAuthorBrowserProps {
  novels: NovelMetadata[];
  queueItems: ImportQueueItem[];
  isDarkMode: boolean;
  onSelectNovel: (novelId: string) => void;
  onCloseModal: () => void;
  onBatchAdded: (info: {
    count: number;
    author: string;
    syncedToCloud: boolean;
  }) => void;
  onError: (message: string) => void;
}

type StatusFilter = 'all' | 'not_imported' | 'imported';
type AuthorSortField = 'score' | 'name';
type AuthorSortDirection = 'asc' | 'desc';

function sortAuthorEntries(
  entries: AuthorDirectoryEntry[],
  sortField: AuthorSortField,
  sortDirection: AuthorSortDirection,
): AuthorDirectoryEntry[] {
  const sorted = [...entries];
  if (sortField === 'score') {
    sorted.sort((a, b) =>
      compareAuthorsByGreatestScore(a.name, b.name, sortDirection),
    );
  } else {
    const dir = sortDirection === 'asc' ? 1 : -1;
    sorted.sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) * dir,
    );
  }
  return sorted;
}

function formatRefreshedDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatRefreshedDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function normalizeDropdownSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface SearchableAuthorSelectProps {
  entries: AuthorDirectoryEntry[];
  selectedValue: string;
  selectedLabel: string;
  sortField: AuthorSortField;
  sortDirection: AuthorSortDirection;
  onToggleSort: (field: AuthorSortField) => void;
  onSelect: (authorName: string) => void;
  onClear: () => void;
  isDarkMode: boolean;
}

const SearchableAuthorSelect: React.FC<SearchableAuthorSelectProps> = ({
  entries,
  selectedValue,
  selectedLabel,
  sortField,
  sortDirection,
  onToggleSort,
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
    const matched = !normalizedFilter
      ? entries
      : entries.filter((entry) =>
          normalizeDropdownSearch(entry.name).includes(normalizedFilter),
        );
    return sortAuthorEntries(matched, sortField, sortDirection);
  }, [entries, normalizedFilter, sortField, sortDirection]);

  const trimmedQuery = filterText.trim();
  const hasExactMatch = useMemo(() => {
    if (!normalizedFilter) return true;
    return entries.some(
      (entry) => normalizeDropdownSearch(entry.name) === normalizedFilter,
    );
  }, [entries, normalizedFilter]);

  const showCustomLookupOption = trimmedQuery.length >= 2 && !hasExactMatch;
  const totalNavigableCount =
    filteredEntries.length + (showCustomLookupOption ? 1 : 0);

  useEffect(() => {
    if (!isOpen) return;
    setFilterText('');
    const ordered = sortAuthorEntries(entries, sortField, sortDirection);
    const idx = selectedValue
      ? ordered.findIndex(
          (e) => e.name.toLowerCase() === selectedValue.toLowerCase(),
        )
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
      if (totalNavigableCount === 0) return -1;
      if (prev < 0 || prev >= totalNavigableCount) return 0;
      return prev;
    });
  }, [totalNavigableCount, isOpen]);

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
      `[data-queue-author-option="${highlightedIndex}"]`,
    );
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const commitSelection = (authorName: string) => {
    onSelect(authorName);
    setIsOpen(false);
    setFilterText('');
    triggerRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalNavigableCount === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % totalNavigableCount);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalNavigableCount === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? totalNavigableCount - 1 : prev - 1,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredEntries.length) {
        commitSelection(filteredEntries[highlightedIndex].name);
      } else if (showCustomLookupOption) {
        commitSelection(trimmedQuery);
      }
    }
  };

  const hasSelection = Boolean(selectedLabel);

  return (
    <div ref={containerRef} className="relative sm:w-64 shrink-0">
      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          id="import-queue-author-select"
          type="button"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Choose an author"
          onClick={() => setIsOpen((prev) => !prev)}
          className={cn(
            'w-full h-8.5 px-2.5 rounded-lg font-sans text-xs border flex items-center justify-between gap-1.5 transition-colors cursor-pointer tabular-nums focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500',
            hasSelection
              ? isDarkMode
                ? 'bg-[#221c15] border-amber-500/50 text-amber-200 pr-7'
                : 'bg-[#d5bb90]/90 border-amber-400/70 text-amber-900 pr-7'
              : isDarkMode
                ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] hover:border-[#42392f]'
                : 'bg-[#decaa9] border-[#dcd4c7] text-[#1b1109] hover:border-[#c8beae]',
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <UserRound className="w-3.5 h-3.5 opacity-65 shrink-0" />
            <span className="truncate">
              {hasSelection
                ? selectedLabel
                : `Choose an author (${entries.length})…`}
            </span>
          </span>
          {!hasSelection && (
            <ChevronDown
              className={cn(
                'w-3.5 h-3.5 opacity-60 shrink-0 transition-transform duration-150',
                isOpen && 'rotate-180',
              )}
            />
          )}
        </button>

        {hasSelection && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
              setIsOpen(false);
            }}
            title="Clear selected author"
            aria-label="Clear selected author"
            className={cn(
              'absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded transition-colors cursor-pointer',
              isDarkMode
                ? 'text-amber-200/80 hover:text-amber-100 hover:bg-amber-500/20'
                : 'text-amber-800/80 hover:text-amber-950 hover:bg-amber-200/60',
            )}
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Search authors"
          className={cn(
            'absolute top-full left-0 mt-1.5 z-40 w-full sm:w-[26rem] max-w-[calc(100vw-2.5rem)] rounded-lg border shadow-xl overflow-hidden font-sans text-xs backdrop-blur-md',
            isDarkMode
              ? 'bg-[#1a1612]/98 border-[#3b332a] text-[#ece6dd]'
              : 'bg-[#decaa9]/98 border-[#96784e] text-[#1b1109]',
          )}
        >
          {/* Search Input */}
          <div
            className={cn(
              'p-2 border-b',
              isDarkMode ? 'border-[#2c251e]' : 'border-[#e8dfd1]',
            )}
          >
            <div className="relative">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#7a7064]',
                )}
              />
              <input
                ref={searchRef}
                type="text"
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Search authors…"
                aria-label="Search authors in dropdown"
                className={cn(
                  'w-full h-7.5 pl-7 pr-6 rounded-md border text-xs focus:outline-none focus:ring-1 focus:ring-amber-500',
                  isDarkMode
                    ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#72685c]'
                    : 'bg-[#d6bf9b] border-[#dcd3c4] text-[#1b1109] placeholder:text-[#8c8376]',
                )}
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    searchRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className={cn(
                    'absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd]'
                      : 'text-[#7a7064] hover:text-[#241910]',
                  )}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Sortable Column Header */}
          <div
            className={cn(
              'px-3 py-1.5 border-b flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider select-none',
              isDarkMode
                ? 'bg-[#14110e] border-[#2c251e] text-[#9c9284]'
                : 'bg-[#d4bc97] border-[#e8dfd1] text-[#73695d]',
            )}
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onToggleSort('name');
                setHighlightedIndex(0);
              }}
              aria-label="Sort authors alphabetically"
              className={cn(
                'flex-1 min-w-0 inline-flex items-center gap-1 pl-5 text-left transition-colors cursor-pointer whitespace-nowrap',
                sortField === 'name'
                  ? isDarkMode
                    ? 'text-amber-300'
                    : 'text-amber-800'
                  : isDarkMode
                    ? 'hover:text-[#ece6dd]'
                    : 'hover:text-[#241910]',
              )}
            >
              <span>Author</span>
              {sortField === 'name' ? (
                sortDirection === 'asc' ? (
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
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onToggleSort('score');
                setHighlightedIndex(0);
              }}
              title="Sort by Greatest Books Author Score (thegreatestbooks.org)"
              aria-label="Sort by Greatest Books Author Score"
              className={cn(
                'w-14 shrink-0 inline-flex items-center justify-end gap-1 transition-colors cursor-pointer whitespace-nowrap',
                sortField === 'score'
                  ? isDarkMode
                    ? 'text-amber-300'
                    : 'text-amber-800'
                  : isDarkMode
                    ? 'hover:text-[#ece6dd]'
                    : 'hover:text-[#241910]',
              )}
            >
              <span>Score</span>
              {sortField === 'score' ? (
                sortDirection === 'desc' ? (
                  <ArrowDown className="w-3 h-3 shrink-0" />
                ) : (
                  <ArrowUp className="w-3 h-3 shrink-0" />
                )
              ) : (
                <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
              )}
            </button>

            <span className="w-[5.25rem] shrink-0 text-right whitespace-nowrap">
              Library
            </span>
          </div>

          {/* Filtered Author Options */}
          <div
            ref={listRef}
            role="listbox"
            aria-label="Authors"
            className="max-h-[min(16rem,45vh)] overflow-y-auto p-1 tabular-nums"
          >
            {filteredEntries.length === 0 && !showCustomLookupOption ? (
              <div
                className={cn(
                  'px-2.5 py-5 text-center text-xs',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]',
                )}
              >
                No matching authors
              </div>
            ) : (
              <>
                {filteredEntries.map((entry, idx) => {
                  const isSelected =
                    Boolean(selectedValue) &&
                    entry.name.toLowerCase() === selectedValue.toLowerCase();
                  const isHighlighted = idx === highlightedIndex;
                  const statLabel =
                    entry.importedCount > 0
                      ? `${entry.importedCount} imported`
                      : entry.queuedCount > 0
                        ? `${entry.queuedCount} queued`
                        : entry.catalogCount > 0
                          ? `${entry.catalogCount} works`
                          : '';

                  return (
                    <button
                      key={entry.normalizedKey}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-queue-author-option={idx}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => commitSelection(entry.name)}
                      className={cn(
                        'w-full px-2 py-1.5 rounded-md flex items-center gap-2 text-left transition-colors cursor-pointer',
                        isHighlighted
                          ? isDarkMode
                            ? 'bg-[#2a231c] text-[#ece6dd]'
                            : 'bg-[#d0ba97] text-[#1b1109]'
                          : isDarkMode
                            ? 'text-[#d9d0c3]'
                            : 'text-[#26211b]',
                        isSelected &&
                          (isDarkMode
                            ? 'text-amber-300 font-medium'
                            : 'text-amber-900 font-medium'),
                      )}
                    >
                      <span className="flex-1 min-w-0 flex items-center gap-1.5 truncate">
                        <Check
                          className={cn(
                            'w-3.5 h-3.5 shrink-0',
                            isSelected
                              ? isDarkMode
                                ? 'text-amber-400 opacity-100'
                                : 'text-amber-700 opacity-100'
                              : 'opacity-0',
                          )}
                        />
                        <span className="truncate">{entry.name}</span>
                      </span>

                      <span
                        title={
                          entry.authorScore !== null
                            ? `Greatest Books Author Score: ${entry.authorScore}`
                            : 'Unranked on Greatest Books Authors'
                        }
                        className={cn(
                          'w-14 shrink-0 text-right tabular-nums text-[11px] whitespace-nowrap',
                          entry.authorScore !== null
                            ? isDarkMode
                              ? 'text-amber-300/95 font-semibold'
                              : 'text-amber-800 font-semibold'
                            : isDarkMode
                              ? 'text-[#6c6256]'
                              : 'text-[#a3998b]',
                        )}
                      >
                        {entry.authorScore !== null ? entry.authorScore : '—'}
                      </span>

                      <span
                        className={cn(
                          'w-[5.25rem] shrink-0 text-right text-[11px] whitespace-nowrap truncate',
                          isDarkMode ? 'text-[#9c9284]' : 'text-[#7a7064]',
                        )}
                      >
                        {statLabel}
                      </span>
                    </button>
                  );
                })}

                {showCustomLookupOption && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    data-queue-author-option={filteredEntries.length}
                    onMouseEnter={() =>
                      setHighlightedIndex(filteredEntries.length)
                    }
                    onClick={() => commitSelection(trimmedQuery)}
                    className={cn(
                      'w-full px-2 py-1.5 rounded-md flex items-center gap-1.5 text-left transition-colors cursor-pointer mt-0.5 border-t pt-2',
                      isDarkMode ? 'border-[#2c251e]' : 'border-[#ebe4d8]',
                      highlightedIndex === filteredEntries.length
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-amber-300'
                          : 'bg-[#d0ba97] text-amber-900'
                        : isDarkMode
                          ? 'text-amber-300/90'
                          : 'text-amber-800',
                    )}
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      Look up “{trimmedQuery}”
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ImportQueueAuthorBrowser: React.FC<ImportQueueAuthorBrowserProps> = ({
  novels,
  queueItems,
  isDarkMode,
  onSelectNovel,
  onCloseModal,
  onBatchAdded,
  onError,
}) => {
  const [selectedAuthor, setSelectedAuthor] = useState<string>('');
  const [canonicalAuthor, setCanonicalAuthor] = useState<string>('');
  const [authorQuery, setAuthorQuery] = useState<string>('');
  const [workFilter, setWorkFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [fetchedWorks, setFetchedWorks] = useState<RemoteAuthorWork[]>([]);
  const [bibliographyRefreshedAt, setBibliographyRefreshedAt] = useState<number | null>(null);
  const [isLoadingWorks, setIsLoadingWorks] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [isAddingSelected, setIsAddingSelected] = useState<boolean>(false);
  const [directoryRevision, setDirectoryRevision] = useState<number>(0);
  const [authorSortField, setAuthorSortField] = useState<AuthorSortField>('score');
  const [authorSortDirection, setAuthorSortDirection] =
    useState<AuthorSortDirection>('desc');

  const requestIdRef = useRef(0);

  useEffect(() => {
    const unsub = subscribeCatalogHydration(() => {
      setDirectoryRevision((r) => r + 1);
    });
    void ensureAuxiliaryCatalogLoaded().catch(() => {});
    return unsub;
  }, []);

  const handleToggleAuthorSort = useCallback((field: AuthorSortField) => {
    setAuthorSortField((prevField) => {
      if (prevField === field) {
        setAuthorSortDirection((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return prevField;
      }
      setAuthorSortDirection(field === 'score' ? 'desc' : 'asc');
      return field;
    });
  }, []);

  const authorDirectory = useMemo(
    () => buildAuthorDirectory(novels, queueItems),
    // directoryRevision intentionally invalidates when a newly searched author is cached
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [novels, queueItems, directoryRevision],
  );

  const filteredDirectory = useMemo(() => {
    const q = authorQuery.trim().toLowerCase();
    const matched = !q
      ? authorDirectory
      : authorDirectory.filter((entry) => entry.name.toLowerCase().includes(q));
    return sortAuthorEntries(matched, authorSortField, authorSortDirection);
  }, [authorDirectory, authorQuery, authorSortField, authorSortDirection]);

  const loadAuthorWorks = useCallback(
    async (rawAuthor: string, options?: { forceRefresh?: boolean }) => {
      const cleaned = cleanCanonicalAuthorName(rawAuthor);
      if (!cleaned) return;

      const reqId = ++requestIdRef.current;
      setSelectedAuthor(cleaned);
      setWorkFilter('');
      setStatusFilter('all');
      setSelectedKeys(new Set());
      setFetchError(null);

      if (!options?.forceRefresh) {
        const cached = getCachedAuthorBibliography(cleaned);
        if (cached) {
          setCanonicalAuthor(cached.canonicalAuthor || cleaned);
          setFetchedWorks(cached.works);
          setBibliographyRefreshedAt(cached.updatedAt ?? null);
          setIsLoadingWorks(false);
          return;
        }
      }

      setCanonicalAuthor(cleaned);
      setFetchedWorks([]);
      if (!options?.forceRefresh) {
        setBibliographyRefreshedAt(null);
      }
      setIsLoadingWorks(true);

      try {
        const result = await fetchAuthorBibliography(cleaned, {
          ...options,
          source: 'import-queue',
        });
        if (requestIdRef.current !== reqId) return;
        setCanonicalAuthor(result.canonicalAuthor || cleaned);
        setFetchedWorks(result.works);
        setBibliographyRefreshedAt(result.updatedAt ?? Date.now());
        setDirectoryRevision((v) => v + 1);
      } catch (err) {
        if (requestIdRef.current !== reqId) return;
        setFetchError(
          err instanceof Error
            ? err.message
            : 'Could not load full bibliography for this author right now.',
        );
      } finally {
        if (requestIdRef.current === reqId) {
          setIsLoadingWorks(false);
        }
      }
    },
    [],
  );

  const handleClearAuthor = () => {
    requestIdRef.current += 1;
    setSelectedAuthor('');
    setCanonicalAuthor('');
    setFetchedWorks([]);
    setBibliographyRefreshedAt(null);
    setFetchError(null);
    setIsLoadingWorks(false);
    setSelectedKeys(new Set());
    setWorkFilter('');
    setStatusFilter('all');
  };

  const handleAuthorLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = authorQuery.trim();
    if (!trimmed) return;
    // Prefer exact/best directory match if one matches cleanly
    const exactMatch = authorDirectory.find(
      (entry) => entry.name.toLowerCase() === trimmed.toLowerCase(),
    );
    void loadAuthorWorks(exactMatch ? exactMatch.name : trimmed);
  };

  const effectiveAuthorName = canonicalAuthor || selectedAuthor;
  const effectiveAuthorScore = useMemo(
    () =>
      effectiveAuthorName ? getGreatestAuthorScore(effectiveAuthorName) : null,
    [effectiveAuthorName],
  );

  const unified = useMemo(() => {
    if (!effectiveAuthorName) {
      return { notImported: [], queued: [], imported: [], all: [] };
    }
    return buildUnifiedAuthorWorks({
      authorName: effectiveAuthorName,
      novels,
      queueItems,
      fetchedWorks,
    });
  }, [effectiveAuthorName, novels, queueItems, fetchedWorks]);

  // Prune any selected keys that transitioned out of notImported (e.g. just queued)
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const validKeys = new Set(unified.notImported.map((w) => w.key));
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
  }, [unified.notImported]);

  const filterWorkList = useCallback(
    (list: UnifiedAuthorWork[]) => {
      const q = workFilter.trim().toLowerCase();
      if (!q) return list;
      return list.filter(
        (w) =>
          w.title.toLowerCase().includes(q) ||
          (w.year || '').toLowerCase().includes(q) ||
          (w.genre || '').toLowerCase().includes(q) ||
          (w.notes || '').toLowerCase().includes(q),
      );
    },
    [workFilter],
  );

  const visibleNotImported = useMemo(
    () =>
      statusFilter === 'imported' ? [] : filterWorkList(unified.notImported),
    [statusFilter, filterWorkList, unified.notImported],
  );

  const visibleQueued = useMemo(
    () => (statusFilter === 'all' ? filterWorkList(unified.queued) : []),
    [statusFilter, filterWorkList, unified.queued],
  );

  const visibleImported = useMemo(
    () =>
      statusFilter === 'not_imported' ? [] : filterWorkList(unified.imported),
    [statusFilter, filterWorkList, unified.imported],
  );

  const toggleWorkSelection = (key: string) => {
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
      for (const work of visibleNotImported) {
        next.add(work.key);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedKeys(new Set());
  };

  const selectedWorks = useMemo(
    () => unified.notImported.filter((w) => selectedKeys.has(w.key)),
    [unified.notImported, selectedKeys],
  );

  const handleAddSelectedToQueue = async () => {
    if (selectedWorks.length === 0 || isAddingSelected) return;
    setIsAddingSelected(true);
    try {
      const { items: added, syncedToCloud } = await addImportQueueItemsBatch(
        selectedWorks.map((work) => ({
          title: work.title,
          author: effectiveAuthorName,
          year: work.year,
          genre: work.genre,
          priority: 'normal',
          notes: work.notes,
        })),
      );

      setSelectedKeys(new Set());
      onBatchAdded({
        count: added.length,
        author: effectiveAuthorName,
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

  const selectedDirectoryValue = useMemo(() => {
    if (!selectedAuthor) return '';
    const match = authorDirectory.find(
      (a) =>
        a.name.toLowerCase() === selectedAuthor.toLowerCase() ||
        a.name.toLowerCase() === canonicalAuthor.toLowerCase(),
    );
    return match ? match.name : '';
  }, [authorDirectory, selectedAuthor, canonicalAuthor]);

  const allVisibleNotImportedSelected =
    visibleNotImported.length > 0 &&
    visibleNotImported.every((w) => selectedKeys.has(w.key));

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Author Picker & Custom Lookup Bar */}
      <div className={cn('px-5 py-3 border-b shrink-0 space-y-2.5', subtleSurface)}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <SearchableAuthorSelect
            entries={authorDirectory}
            selectedValue={selectedDirectoryValue}
            selectedLabel={effectiveAuthorName}
            sortField={authorSortField}
            sortDirection={authorSortDirection}
            onToggleSort={handleToggleAuthorSort}
            onSelect={(value) => {
              setAuthorQuery('');
              void loadAuthorWorks(value);
            }}
            onClear={handleClearAuthor}
            isDarkMode={isDarkMode}
          />

          <form
            onSubmit={handleAuthorLookupSubmit}
            className="flex-1 flex items-center gap-2 min-w-0"
          >
            <div className="relative flex-1 min-w-0">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                  mutedText,
                )}
              />
              <Input
                value={authorQuery}
                onChange={(e) => setAuthorQuery(e.target.value)}
                placeholder="Search directory or enter any author name…"
                aria-label="Search directory or enter any author name"
                className={cn(inputClass, 'pl-8 pr-7')}
              />
              {authorQuery && (
                <button
                  type="button"
                  onClick={() => setAuthorQuery('')}
                  aria-label="Clear author search"
                  className={cn(
                    'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                    mutedText,
                  )}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={!authorQuery.trim() || isLoadingWorks}
              className={cn(
                'h-8.5 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45',
                isDarkMode
                  ? 'bg-[#2a241e] hover:bg-[#352e27] text-[#ece6dd]'
                  : 'bg-[#e9e2d6] hover:bg-[#dfd6c6] text-[#1b1109]',
              )}
            >
              Look up
            </Button>
          </form>
        </div>

        {/* Selected author context bar */}
        {selectedAuthor && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleClearAuthor}
                className={cn(
                  'inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  mutedText,
                  isDarkMode ? 'hover:text-[#ece6dd]' : 'hover:text-[#241910]',
                )}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All authors</span>
              </button>
              <span className={cn('opacity-35', mutedText)}>·</span>
              <h3 className="font-serif font-bold text-base leading-tight truncate">
                {effectiveAuthorName}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
              {isLoadingWorks ? (
                <span className={cn('inline-flex items-center gap-1.5', mutedText)}>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                  <span>Loading full bibliography…</span>
                </span>
              ) : (
                <>
                  {effectiveAuthorScore !== null && (
                    <span
                      title="Greatest Books Author Score (thegreatestbooks.org)"
                      className={cn(
                        'font-semibold whitespace-nowrap',
                        isDarkMode ? 'text-amber-300/95' : 'text-amber-800',
                      )}
                    >
                      Author Score {effectiveAuthorScore}
                    </span>
                  )}
                  {effectiveAuthorScore !== null && (
                    <span className={cn('opacity-35', mutedText)}>·</span>
                  )}
                  <span className={mutedText}>
                    {unified.imported.length} imported · {unified.queued.length} queued ·{' '}
                    {unified.notImported.length} not imported
                  </span>
                  {bibliographyRefreshedAt !== null && (
                    <span
                      title={`Bibliography last refreshed ${formatRefreshedDateTime(bibliographyRefreshedAt)}`}
                      className={cn(mutedText, 'whitespace-nowrap')}
                    >
                      · Refreshed {formatRefreshedDate(bibliographyRefreshedAt)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void loadAuthorWorks(effectiveAuthorName, { forceRefresh: true })
                    }
                    title={
                      bibliographyRefreshedAt !== null
                        ? `Refresh author bibliography (last refreshed ${formatRefreshedDateTime(bibliographyRefreshedAt)})`
                        : 'Refresh author bibliography'
                    }
                    aria-label="Refresh author bibliography"
                    className={cn(
                      'p-1 rounded-md transition-colors cursor-pointer',
                      mutedText,
                      isDarkMode
                        ? 'hover:text-[#ece6dd] hover:bg-white/10'
                        : 'hover:text-[#241910] hover:bg-black/5',
                    )}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Inline non-blocking bibliography error */}
        {selectedAuthor && fetchError && (
          <div
            className={cn(
              'text-xs flex items-center justify-between gap-2 pt-1',
              isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
            )}
          >
            <span>
              {fetchError} Showing works known in your library and catalogs.
            </span>
            <button
              type="button"
              onClick={() =>
                void loadAuthorWorks(effectiveAuthorName, { forceRefresh: true })
              }
              className="font-semibold underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {!selectedAuthor ? (
        /* Author Directory View */
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {authorQuery.trim() && (
            <div
              className={cn(
                'pb-3 mb-2 border-b flex items-center justify-between gap-3',
                borderColor,
              )}
            >
              <span className={cn('text-xs', mutedText)}>
                Look up complete bibliography for{' '}
                <strong
                  className={isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'}
                >
                  {authorQuery.trim()}
                </strong>
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => void loadAuthorWorks(authorQuery.trim())}
                className="h-7.5 px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Browse works
              </Button>
            </div>
          )}

          {filteredDirectory.length === 0 ? (
            <div className="py-12 px-4 text-center max-w-md mx-auto">
              <UserRound className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
              <h3 className="font-serif font-bold text-base">
                No matching author in local directory
              </h3>
              <p className={cn('text-xs mt-1.5 leading-relaxed', mutedText)}>
                Press Enter or click “Browse works” above to look up the complete
                bibliography for “{authorQuery.trim()}”.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between pb-2">
                <p className={cn('text-[11px] font-medium uppercase tracking-wider', mutedText)}>
                  Authors in Library &amp; Catalogs · {filteredDirectory.length}
                </p>
                <p className={cn('text-[11px]', mutedText)}>
                  Select an author to view all works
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
                  onClick={() => handleToggleAuthorSort('name')}
                  className={cn(
                    'flex-1 min-w-0 inline-flex items-center gap-1 text-left transition-colors cursor-pointer whitespace-nowrap',
                    authorSortField === 'name'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                      : isDarkMode
                        ? 'hover:text-[#ece6dd]'
                        : 'hover:text-[#241910]',
                  )}
                >
                  <span>Author</span>
                  {authorSortField === 'name' ? (
                    authorSortDirection === 'asc' ? (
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
                  onClick={() => handleToggleAuthorSort('score')}
                  title="Sort by Greatest Books Author Score (thegreatestbooks.org)"
                  className={cn(
                    'w-20 shrink-0 inline-flex items-center justify-end gap-1 transition-colors cursor-pointer whitespace-nowrap',
                    authorSortField === 'score'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                      : isDarkMode
                        ? 'hover:text-[#ece6dd]'
                        : 'hover:text-[#241910]',
                  )}
                >
                  <span>Score</span>
                  {authorSortField === 'score' ? (
                    authorSortDirection === 'desc' ? (
                      <ArrowDown className="w-3 h-3 shrink-0" />
                    ) : (
                      <ArrowUp className="w-3 h-3 shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" />
                  )}
                </button>
                <span className="w-28 sm:w-36 shrink-0 text-right whitespace-nowrap">
                  Library
                </span>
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
                  if (statParts.length === 0 && entry.catalogCount > 0) {
                    statParts.push(`${entry.catalogCount} in catalog`);
                  }

                  return (
                    <li key={entry.normalizedKey}>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthorQuery('');
                          void loadAuthorWorks(entry.name);
                        }}
                        className={cn(
                          'w-full py-2.5 px-1.5 -mx-1.5 rounded-lg flex items-center gap-3 text-left transition-colors cursor-pointer',
                          isDarkMode
                            ? 'hover:bg-white/[0.04]'
                            : 'hover:bg-black/[0.03]',
                        )}
                      >
                        <span className="flex-1 min-w-0 font-serif font-semibold text-[15px] leading-snug truncate">
                          {entry.name}
                        </span>
                        <span
                          title={
                            entry.authorScore !== null
                              ? `Greatest Books Author Score: ${entry.authorScore}`
                              : 'Unranked on Greatest Books Authors'
                          }
                          className={cn(
                            'w-20 shrink-0 text-right text-xs tabular-nums whitespace-nowrap',
                            entry.authorScore !== null
                              ? isDarkMode
                                ? 'text-amber-300/95 font-semibold'
                                : 'text-amber-800 font-semibold'
                              : isDarkMode
                                ? 'text-[#6c6256]'
                                : 'text-[#a3998b]',
                          )}
                        >
                          {entry.authorScore !== null ? entry.authorScore : '—'}
                        </span>
                        <span
                          className={cn(
                            'w-28 sm:w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap truncate',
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
        /* Selected Author Bibliography View */
        <>
          {/* Secondary work filter toolbar when author has multiple works */}
          {unified.all.length >= 6 && (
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
                    { key: 'all', label: 'All', count: unified.all.length },
                    {
                      key: 'not_imported',
                      label: 'Not imported',
                      count: unified.notImported.length,
                    },
                    {
                      key: 'imported',
                      label: 'Imported',
                      count: unified.imported.length,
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

              <div className="relative w-full sm:w-52">
                <Search
                  className={cn(
                    'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                    mutedText,
                  )}
                />
                <Input
                  value={workFilter}
                  onChange={(e) => setWorkFilter(e.target.value)}
                  placeholder="Filter works…"
                  aria-label="Filter author works"
                  className={cn(inputClass, 'pl-8 pr-7 h-7.5')}
                />
                {workFilter && (
                  <button
                    type="button"
                    onClick={() => setWorkFilter('')}
                    aria-label="Clear work filter"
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
          )}

          {/* Scrollable Works Sections */}
          <div className="flex-1 overflow-y-auto px-5 py-3 space-y-5">
            {isLoadingWorks && unified.all.length === 0 ? (
              <div
                className={cn(
                  'py-14 flex flex-col items-center justify-center gap-2 text-xs',
                  mutedText,
                )}
              >
                <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                <span>Looking up works by {effectiveAuthorName}…</span>
              </div>
            ) : visibleNotImported.length === 0 &&
              visibleQueued.length === 0 &&
              visibleImported.length === 0 ? (
              <div className="py-12 px-4 text-center max-w-md mx-auto">
                <BookOpen className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                <h3 className="font-serif font-bold text-base">
                  {workFilter.trim()
                    ? 'No matching works'
                    : statusFilter === 'not_imported'
                      ? 'All known works are imported or queued'
                      : statusFilter === 'imported'
                        ? 'No imported works by this author yet'
                        : 'No works found for this author'}
                </h3>
                <p className={cn('text-xs mt-1.5 leading-relaxed', mutedText)}>
                  {workFilter.trim()
                    ? 'Try a different filter term or clear the search box.'
                    : statusFilter !== 'all'
                      ? 'Switch back to All to see the rest of this author’s bibliography.'
                      : 'Check the spelling of the author’s name or try refreshing.'}
                </p>
              </div>
            ) : (
              <>
                {/* Section 1: Not Imported (Checkbox selectable) */}
                {visibleNotImported.length > 0 && (
                  <section aria-label="Not imported works">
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
                      {visibleNotImported.map((work) => {
                        const checked = selectedKeys.has(work.key);
                        const metaParts: string[] = [];
                        if (work.greatestBooksScore !== null) {
                          metaParts.push(`Greatest Books ${work.greatestBooksScore}`);
                        }
                        if (work.genre) {
                          metaParts.push(work.genre);
                        }
                        metaParts.push('Not imported');

                        return (
                          <li key={work.key}>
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
                                onChange={() => toggleWorkSelection(work.key)}
                                className="mt-1 h-4 w-4 rounded accent-amber-600 cursor-pointer shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  <BookPremiseTooltip
                                    premise={resolveBookPremise({
                                      title: work.title,
                                      author: work.author,
                                      notes: work.notes || work.matchedQueueItem?.notes,
                                      matchedNovel: work.matchedNovel,
                                    })}
                                    isDarkMode={isDarkMode}
                                  >
                                    <span className="font-serif font-bold text-[15px] leading-snug">
                                      {work.title}
                                    </span>
                                  </BookPremiseTooltip>
                                  {work.year && (
                                    <span className={cn('text-xs tabular-nums', mutedText)}>
                                      {work.year}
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
                                    <React.Fragment key={`${work.key}-m-${idx}`}>
                                      {idx > 0 && <span className="opacity-45">·</span>}
                                      <span
                                        className={
                                          part.startsWith('Greatest Books')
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
                                {work.notes && (
                                  <p
                                    className={cn(
                                      'text-xs mt-1 leading-relaxed line-clamp-2',
                                      mutedText,
                                    )}
                                  >
                                    {work.notes}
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
                  <section aria-label="Works already in queue">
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
                      {visibleQueued.map((work) => (
                        <li
                          key={work.key}
                          className="flex items-start gap-3 py-3"
                        >
                          <ListPlus
                            className={cn(
                              'w-4 h-4 mt-0.5 shrink-0',
                              isDarkMode ? 'text-amber-400/80' : 'text-amber-700/80',
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <BookPremiseTooltip
                                premise={resolveBookPremise({
                                  title: work.title,
                                  author: work.author,
                                  notes: work.notes || work.matchedQueueItem?.notes,
                                  matchedNovel: work.matchedNovel,
                                })}
                                isDarkMode={isDarkMode}
                              >
                                <span className="font-serif font-bold text-[15px] leading-snug">
                                  {work.title}
                                </span>
                              </BookPremiseTooltip>
                              {work.year && (
                                <span className={cn('text-xs tabular-nums', mutedText)}>
                                  {work.year}
                                </span>
                              )}
                            </div>
                            <div
                              className={cn(
                                'text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
                                mutedText,
                              )}
                            >
                              {work.greatestBooksScore !== null && (
                                <>
                                  <span
                                    className={
                                      isDarkMode
                                        ? 'text-amber-300 font-medium'
                                        : 'text-amber-800 font-medium'
                                    }
                                  >
                                    Greatest Books {work.greatestBooksScore}
                                  </span>
                                  <span className="opacity-45">·</span>
                                </>
                              )}
                              {work.genre && (
                                <>
                                  <span>{work.genre}</span>
                                  <span className="opacity-45">·</span>
                                </>
                              )}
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
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Section 3: Imported in Library */}
                {visibleImported.length > 0 && (
                  <section aria-label="Imported works in library">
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
                      {visibleImported.map((work) => (
                        <li
                          key={work.key}
                          className="flex items-start justify-between gap-3 py-3"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <CheckCircle2
                              className={cn(
                                'w-4 h-4 mt-0.5 shrink-0',
                                isDarkMode ? 'text-emerald-400' : 'text-emerald-600',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <BookPremiseTooltip
                                  premise={resolveBookPremise({
                                    title: work.title,
                                    author: work.author,
                                    notes: work.notes || work.matchedQueueItem?.notes,
                                    matchedNovel: work.matchedNovel,
                                  })}
                                  isDarkMode={isDarkMode}
                                >
                                  <span className="font-serif font-bold text-[15px] leading-snug">
                                    {work.title}
                                  </span>
                                </BookPremiseTooltip>
                                {work.year && (
                                  <span className={cn('text-xs tabular-nums', mutedText)}>
                                    {work.year}
                                  </span>
                                )}
                              </div>
                              <div
                                className={cn(
                                  'text-xs mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
                                  mutedText,
                                )}
                              >
                                {work.greatestBooksScore !== null && (
                                  <>
                                    <span
                                      className={
                                        isDarkMode
                                          ? 'text-amber-300 font-medium'
                                          : 'text-amber-800 font-medium'
                                      }
                                    >
                                      Greatest Books {work.greatestBooksScore}
                                    </span>
                                    <span className="opacity-45">·</span>
                                  </>
                                )}
                                {work.genre && (
                                  <>
                                    <span>{work.genre}</span>
                                    <span className="opacity-45">·</span>
                                  </>
                                )}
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
                            </div>
                          </div>

                          {work.matchedNovel && (
                            <button
                              type="button"
                              onClick={() => {
                                onCloseModal();
                                onSelectNovel(work.matchedNovel!.id);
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
          {selectedWorks.length > 0 && (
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
                  {selectedWorks.length}{' '}
                  {selectedWorks.length === 1 ? 'book' : 'books'} selected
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
                    : `Add ${selectedWorks.length} to Queue`}
                </span>
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
