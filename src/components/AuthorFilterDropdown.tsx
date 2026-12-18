import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, UserRound, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { shouldAutoFocusDropdownInput } from '../lib/platform';
import { useLanguage } from '../contexts/LanguageContext';

interface AuthorFilterDropdownProps {
  authors: string[];
  authorCounts: {
    all: number;
    byAuthor: Record<string, number>;
  };
  selectedAuthor: string | null;
  onSelectAuthor: (author: string | null) => void;
  isDarkMode: boolean;
  className?: string;
}

function normalizeForFilter(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export const AuthorFilterDropdown: React.FC<AuthorFilterDropdownProps> = ({
  authors,
  authorCounts,
  selectedAuthor,
  onSelectAuthor,
  isDarkMode,
  className,
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const normalizedQuery = normalizeForFilter(query);

  const filteredAuthors = useMemo(() => {
    return authors.filter((author) => {
      if ((authorCounts.byAuthor[author] ?? 0) <= 0) return false;
      if (!normalizedQuery) return true;
      return normalizeForFilter(author).includes(normalizedQuery);
    });
  }, [authors, authorCounts.byAuthor, normalizedQuery]);

  const showAllOption =
    !normalizedQuery || 'all authors'.includes(normalizedQuery);

  // Flattened navigable option list: null represents "All Authors"
  const options = useMemo<Array<string | null>>(() => {
    const list: Array<string | null> = [];
    if (showAllOption) list.push(null);
    for (const author of filteredAuthors) {
      list.push(author);
    }
    return list;
  }, [showAllOption, filteredAuthors]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const selectedIdx = options.indexOf(selectedAuthor);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
    if (!shouldAutoFocusDropdownInput()) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 15);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setHighlightedIndex((prev) => {
      if (options.length === 0) return -1;
      if (prev < 0 || prev >= options.length) return 0;
      return prev;
    });
  }, [options.length, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-author-option-index="${highlightedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const selectOption = (author: string | null) => {
    onSelectAuthor(author);
    setIsOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (query) {
        setQuery('');
      } else {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (options.length === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % options.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (options.length === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? options.length - 1 : prev - 1,
      );
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < options.length) {
        selectOption(options[highlightedIndex]);
      } else if (options.length > 0) {
        selectOption(options[0]);
      }
    }
  };

  const selectableAuthorCount = useMemo(
    () => authors.filter((author) => (authorCounts.byAuthor[author] ?? 0) > 0).length,
    [authors, authorCounts.byAuthor],
  );

  const selectedCount = selectedAuthor
    ? authorCounts.byAuthor[selectedAuthor] ?? 0
    : selectableAuthorCount;

  const triggerLabel = selectedAuthor
    ? `${selectedAuthor} (${selectedCount})`
    : `${t('allAuthors')} (${selectableAuthorCount})`;

  return (
    <div
      ref={containerRef}
      className={cn('relative w-full sm:w-auto', className)}
    >
      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Filter novels by author"
          onClick={() => setIsOpen((prev) => !prev)}
          className={cn(
            'w-full sm:w-[178px] h-8 px-2.5 rounded-lg shadow-sm font-sans text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer tabular-nums focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500',
            selectedAuthor
              ? isDarkMode
                ? 'bg-[#221c15] border border-amber-500/50 text-amber-200 pr-7'
                : 'light-reading-sheet-active text-[#5c360c] pr-7'
              : isDarkMode
                ? 'bg-[#1a1714] border border-[#2e2822] text-[#ece6dd] hover:border-[#3d342a]'
                : 'light-vellum-btn text-[#1b1109]',
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <UserRound className="w-3 h-3 opacity-70 shrink-0" />
            <span className="truncate">{triggerLabel}</span>
          </span>
          {!selectedAuthor && (
            <ChevronDown
              className={cn(
                'w-3.5 h-3.5 opacity-60 shrink-0 transition-transform duration-150',
                isOpen && 'rotate-180',
              )}
            />
          )}
        </button>

        {selectedAuthor && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectAuthor(null);
              setIsOpen(false);
            }}
            title="Clear author filter"
            aria-label="Clear author filter"
            className={cn(
              'absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded transition-colors cursor-pointer',
              isDarkMode
                ? 'text-amber-200/80 hover:text-amber-100 hover:bg-amber-500/20'
                : 'text-[#6b3f0e]/85 hover:text-[#3d2205] hover:bg-[#9c631c]/15',
            )}
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Filter by author"
          className={cn(
            'absolute top-full left-0 mt-1.5 z-50 w-full sm:w-64 rounded-lg border shadow-xl overflow-hidden font-sans text-xs backdrop-blur-md',
            isDarkMode
              ? 'bg-[#1a1714]/98 border-[#3d342a] text-[#ece6dd]'
              : 'bg-[#f0e2c8]/96 border-[#8e6d42]/55 text-[#1b1109] shadow-[0_14px_34px_-12px_rgba(38,22,8,0.34)]',
          )}
        >
          {/* Filterable Search Input */}
          <div
            className={cn(
              'p-2 border-b',
              isDarkMode ? 'border-[#2c251e]' : 'border-[#8f6d43]/35',
            )}
          >
            <div className="relative">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                )}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={t('filterAuthorsPlaceholder')}
                aria-label="Filter authors list"
                className={cn(
                  'w-full h-7.5 pl-7 pr-6 rounded-md border text-xs focus:outline-none focus:ring-1 focus:ring-amber-600',
                  isDarkMode
                    ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#7a7064]'
                    : 'light-vellum-inset text-[#1b1109] placeholder:text-[#664b31]',
                )}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear author filter search"
                  className={cn(
                    'absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd]'
                      : 'text-[#5b4027] hover:text-[#1b1109]',
                  )}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Author Options List */}
          <div
            ref={listRef}
            role="listbox"
            aria-label="Authors"
            className="max-h-64 overflow-y-auto p-1 tabular-nums"
          >
            {options.length === 0 ? (
              <div
                className={cn(
                  'px-2.5 py-5 text-center text-xs',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#4a331f]',
                )}
              >
                {t('noAuthorsMatching', { query: query.trim() })}
              </div>
            ) : (
              options.map((option, idx) => {
                const isSelected = option === selectedAuthor;
                const isHighlighted = idx === highlightedIndex;
                const label = option ?? t('allAuthors');
                const count =
                  option === null
                    ? selectableAuthorCount
                    : authorCounts.byAuthor[option] ?? 0;

                return (
                  <button
                    key={option ?? '__all_authors__'}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-author-option-index={idx}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selectOption(option)}
                    className={cn(
                      'w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer',
                      isHighlighted
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-[#ece6dd]'
                          : 'bg-[#dfc9a5]/85 text-[#1b1109]'
                        : isDarkMode
                          ? 'text-[#d9d0c3]'
                          : 'text-[#2b1d10]',
                      isSelected &&
                        (isDarkMode
                          ? 'text-amber-300 font-medium'
                          : 'text-[#7a4813] font-medium'),
                    )}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <Check
                        className={cn(
                          'w-3.5 h-3.5 shrink-0',
                          isSelected
                            ? isDarkMode
                              ? 'text-amber-400 opacity-100'
                              : 'text-[#8a5418] opacity-100'
                            : 'opacity-0',
                        )}
                      />
                      <span className="truncate">{label}</span>
                    </span>
                    <span
                      className={cn(
                        'text-[11px] shrink-0',
                        isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                      )}
                    >
                      ({count})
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
