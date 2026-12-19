import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { shouldAutoFocusDropdownInput } from '../lib/platform';
import { useLanguage } from '../contexts/LanguageContext';

export interface SearchableBookOption {
  value: string;
  label: string;
  subtitle?: string;
  count?: number;
  searchText?: string;
}

export interface SearchableBookDropdownProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableBookOption[];
  allOption?: {
    value: string;
    label: string;
    count?: number;
  } | null;
  isDarkMode: boolean;
  ariaLabel?: string;
  placeholder?: string;
  showIcon?: boolean;
  allowClear?: boolean;
  align?: 'left' | 'right';
  menuMinWidth?: number;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
}

function normalizeForFilter(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxListHeight: number;
}

const VIEWPORT_PADDING = 10;
const MENU_OFFSET = 6;
const SEARCH_HEADER_HEIGHT = 48;

export const SearchableBookDropdown: React.FC<SearchableBookDropdownProps> = ({
  id,
  value,
  onChange,
  options,
  allOption = null,
  isDarkMode,
  ariaLabel,
  placeholder,
  showIcon = true,
  allowClear = true,
  align = 'left',
  menuMinWidth = 260,
  className,
  triggerClassName,
  menuClassName,
}) => {
  const { t } = useLanguage();
  const resolvedAriaLabel = ariaLabel ?? t('filterByBook');
  const resolvedPlaceholder = placeholder ?? t('searchBooksPlaceholder');
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const normalizedQuery = normalizeForFilter(query);

  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return options;
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return options.filter((opt) => {
      const haystack = normalizeForFilter(
        [opt.label, opt.subtitle, opt.searchText].filter(Boolean).join(' '),
      );
      return tokens.every((token) => haystack.includes(token));
    });
  }, [options, normalizedQuery]);

  const showAllOption = useMemo(() => {
    if (!allOption) return false;
    if (!normalizedQuery) return true;
    const allHaystack = normalizeForFilter(
      `${allOption.label} all books all novels`,
    );
    return allHaystack.includes(normalizedQuery);
  }, [allOption, normalizedQuery]);

  const flatEntries = useMemo<
    Array<{
      value: string;
      label: string;
      subtitle?: string;
      count?: number;
      isAll?: boolean;
    }>
  >(() => {
    const list: Array<{
      value: string;
      label: string;
      subtitle?: string;
      count?: number;
      isAll?: boolean;
    }> = [];
    if (showAllOption && allOption) {
      list.push({
        value: allOption.value,
        label: allOption.label,
        count: allOption.count,
        isAll: true,
      });
    }
    for (const opt of filteredOptions) {
      list.push(opt);
    }
    return list;
  }, [showAllOption, allOption, filteredOptions]);

  const computeCoords = (): MenuCoords | null => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return null;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const desiredWidth = Math.max(rect.width, menuMinWidth);
    const width = Math.min(desiredWidth, viewportW - VIEWPORT_PADDING * 2);

    const rawLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawLeft, viewportW - width - VIEWPORT_PADDING),
    );

    const spaceBelow = viewportH - rect.bottom - MENU_OFFSET - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_OFFSET - VIEWPORT_PADDING;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;

    const availableVertical = openUpward ? spaceAbove : spaceBelow;
    const maxListHeight = Math.max(
      110,
      Math.min(264, availableVertical - SEARCH_HEADER_HEIGHT),
    );
    const estimatedPanelHeight = SEARCH_HEADER_HEIGHT + maxListHeight;

    const top = openUpward
      ? Math.max(VIEWPORT_PADDING, rect.top - MENU_OFFSET - estimatedPanelHeight)
      : Math.min(
          rect.bottom + MENU_OFFSET,
          Math.max(VIEWPORT_PADDING, viewportH - estimatedPanelHeight - VIEWPORT_PADDING),
        );

    return {
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(width),
      maxListHeight: Math.round(maxListHeight),
    };
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    const update = () => {
      if (!triggerRef.current?.isConnected) {
        setIsOpen(false);
        return;
      }
      setCoords(computeCoords());
    };
    update();
    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      update();
    };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', handleScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, align, menuMinWidth]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const selectedIdx = flatEntries.findIndex((entry) => entry.value === value);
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
      if (flatEntries.length === 0) return -1;
      if (prev < 0 || prev >= flatEntries.length) return 0;
      return prev;
    });
  }, [flatEntries.length, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('touchstart', handlePointerDown, true);
    document.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      document.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-book-option-index="${highlightedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const selectEntry = (nextValue: string) => {
    onChange(nextValue);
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
      if (flatEntries.length === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % flatEntries.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatEntries.length === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? flatEntries.length - 1 : prev - 1,
      );
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < flatEntries.length) {
        selectEntry(flatEntries[highlightedIndex].value);
      } else if (flatEntries.length > 0) {
        selectEntry(flatEntries[0].value);
      }
    }
  };

  const isFilteredToSpecificBook = Boolean(allOption && value !== allOption.value);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const triggerLabel = useMemo(() => {
    if (allOption && value === allOption.value) {
      return typeof allOption.count === 'number'
        ? `${allOption.label} (${allOption.count})`
        : allOption.label;
    }
    if (selectedOption) {
      return typeof selectedOption.count === 'number'
        ? `${selectedOption.label} (${selectedOption.count})`
        : selectedOption.label;
    }
    if (allOption) {
      return typeof allOption.count === 'number'
        ? `${allOption.label} (${allOption.count})`
        : allOption.label;
    }
    return 'Select book';
  }, [allOption, selectedOption, value]);

  const showClearBtn = allowClear && isFilteredToSpecificBook && Boolean(allOption);

  return (
    <div className={cn('relative inline-flex items-center min-w-0', className)}>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        title={
          selectedOption?.subtitle
            ? `${selectedOption.label} — ${selectedOption.subtitle}`
            : triggerLabel
        }
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'w-full h-8 px-2.5 rounded-md border font-sans text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer tabular-nums focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500 min-w-0',
          isFilteredToSpecificBook
            ? isDarkMode
              ? 'bg-[#221c15] border-amber-500/50 text-amber-200'
              : 'bg-[#d8be94] border-amber-700/60 text-[#5c360c] font-medium'
            : isDarkMode
              ? 'bg-[#120f0c] border-[#332a22] text-[#ece6dd] hover:border-[#463a2e]'
              : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] hover:border-[#7c5f3a]',
          showClearBtn && 'pr-7',
          triggerClassName,
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {showIcon && <BookOpen className="w-3 h-3 opacity-70 shrink-0" />}
          <span className="truncate">{triggerLabel}</span>
        </span>
        {!showClearBtn && (
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 opacity-60 shrink-0 transition-transform duration-150',
              isOpen && 'rotate-180',
            )}
          />
        )}
      </button>

      {showClearBtn && allOption && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(allOption.value);
            setIsOpen(false);
          }}
          title="Clear book filter"
          aria-label="Clear book filter"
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

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label={resolvedAriaLabel}
            data-anchored-dropdown-ignore="true"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className={cn(
              'z-[220] rounded-lg border shadow-xl overflow-hidden font-sans text-xs backdrop-blur-md',
              isDarkMode
                ? 'bg-[#1a1714]/98 border-[#3d342a] text-[#ece6dd]'
                : 'bg-[#f0e2c8]/98 border-[#8e6d42]/65 text-[#1b1109] shadow-[0_14px_34px_-12px_rgba(38,22,8,0.34)]',
              menuClassName,
            )}
          >
            {/* Search Input */}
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
                  placeholder={resolvedPlaceholder}
                  aria-label={resolvedPlaceholder}
                  className={cn(
                    'w-full h-7.5 pl-7 pr-6 rounded-md border text-xs focus:outline-none focus:ring-1 focus:ring-amber-600',
                    isDarkMode
                      ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#7a7064]'
                      : 'bg-[#f7edd9] border-[#9c7e54]/60 text-[#1b1109] placeholder:text-[#664b31]',
                  )}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear book search"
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

            {/* Book Options List */}
            <div
              ref={listRef}
              role="listbox"
              aria-label={t('booksLabel')}
              style={{ maxHeight: coords.maxListHeight }}
              className="overflow-y-auto p-1 tabular-nums"
            >
              {flatEntries.length === 0 ? (
                <div
                  className={cn(
                    'px-2.5 py-5 text-center text-xs',
                    isDarkMode ? 'text-[#9c9284]' : 'text-[#4a331f]',
                  )}
                >
                  {t('noBooksMatching', { query: query.trim() })}
                </div>
              ) : (
                flatEntries.map((entry, idx) => {
                  const isSelected = entry.value === value;
                  const isHighlighted = idx === highlightedIndex;

                  return (
                    <button
                      key={entry.isAll ? `__all__:${entry.value}` : entry.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-book-option-index={idx}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => selectEntry(entry.value)}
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
                      <span className="flex items-start gap-1.5 min-w-0 flex-1">
                        <Check
                          className={cn(
                            'w-3.5 h-3.5 shrink-0 mt-0.5',
                            isSelected
                              ? isDarkMode
                                ? 'text-amber-400 opacity-100'
                                : 'text-[#8a5418] opacity-100'
                              : 'opacity-0',
                          )}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{entry.label}</span>
                          {entry.subtitle && (
                            <span
                              className={cn(
                                'block truncate text-[10.5px] font-normal',
                                isDarkMode ? 'text-[#8e8477]' : 'text-[#5b4027]/85',
                              )}
                            >
                              {entry.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      {typeof entry.count === 'number' && (
                        <span
                          className={cn(
                            'text-[11px] shrink-0',
                            isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                          )}
                        >
                          ({entry.count})
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
