import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, Check, ChevronDown, Minus, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ALL_NOVEL_SOURCE_KEYS,
  NOVEL_SOURCE_LABELS,
  NOVEL_SOURCE_SHORT_LABELS,
  PUBLIC_DOMAIN_SOURCE_KEYS,
  type NovelSourceKey,
} from '../lib/novelSource';
import { useLanguage } from '../contexts/LanguageContext';

export interface SourceFacetCounts {
  all: number;
  publicDomain: number;
  bySource: Record<NovelSourceKey, number>;
}

interface SourceFilterDropdownProps {
  selectedSources: NovelSourceKey[];
  onChangeSources: (next: NovelSourceKey[]) => void;
  sourceCounts: SourceFacetCounts;
  catalogSourceTotals: Record<NovelSourceKey, number>;
  allowAdaptations?: boolean;
  isDarkMode: boolean;
  className?: string;
}

function normalizeSelectedSources(
  nextSet: Set<NovelSourceKey>,
  activeCatalogKeys: NovelSourceKey[],
): NovelSourceKey[] {
  if (nextSet.size === 0) return [];
  const allActiveSelected =
    activeCatalogKeys.length > 0 &&
    activeCatalogKeys.every((k) => nextSet.has(k));
  if (allActiveSelected || nextSet.size >= ALL_NOVEL_SOURCE_KEYS.length) {
    return [];
  }
  return ALL_NOVEL_SOURCE_KEYS.filter((k) => nextSet.has(k));
}

export const SourceFilterDropdown: React.FC<SourceFilterDropdownProps> = ({
  selectedSources,
  onChangeSources,
  sourceCounts,
  catalogSourceTotals,
  allowAdaptations = (catalogSourceTotals.adaptation ?? 0) > 0,
  isDarkMode,
  className,
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const selectedSet = useMemo(() => {
    const filtered = allowAdaptations
      ? selectedSources
      : selectedSources.filter((s) => s !== 'adaptation');
    return new Set<NovelSourceKey>(filtered);
  }, [selectedSources, allowAdaptations]);

  const visiblePdKeys = useMemo(
    () =>
      PUBLIC_DOMAIN_SOURCE_KEYS.filter(
        (key) => (catalogSourceTotals[key] ?? 0) > 0 || selectedSet.has(key),
      ),
    [catalogSourceTotals, selectedSet],
  );

  const activeCatalogKeys = useMemo<NovelSourceKey[]>(() => {
    const keys: NovelSourceKey[] = [...visiblePdKeys];
    if (
      allowAdaptations &&
      ((catalogSourceTotals.adaptation ?? 0) > 0 || selectedSet.has('adaptation'))
    ) {
      keys.push('adaptation');
    }
    return keys;
  }, [visiblePdKeys, catalogSourceTotals.adaptation, selectedSet, allowAdaptations]);

  const selectedPdCount = useMemo(
    () => visiblePdKeys.filter((k) => selectedSet.has(k)).length,
    [visiblePdKeys, selectedSet],
  );

  const isAllPdSelected = visiblePdKeys.length > 0 && selectedPdCount === visiblePdKeys.length;
  const isSomePdSelected = selectedPdCount > 0 && !isAllPdSelected;
  const isAdaptationSelected = allowAdaptations && selectedSet.has('adaptation');
  const hasActiveFilter = selectedSet.size > 0;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const toggleSourceKey = (key: NovelSourceKey) => {
    const next = new Set(selectedSet);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    onChangeSources(normalizeSelectedSources(next, activeCatalogKeys));
  };

  const togglePublicDomainGroup = () => {
    const next = new Set(selectedSet);
    if (isAllPdSelected) {
      for (const k of PUBLIC_DOMAIN_SOURCE_KEYS) {
        next.delete(k);
      }
    } else {
      for (const k of visiblePdKeys) {
        next.add(k);
      }
    }
    onChangeSources(normalizeSelectedSources(next, activeCatalogKeys));
  };

  const selectedMatchTotal = useMemo(() => {
    if (!hasActiveFilter) return sourceCounts.all;
    let sum = 0;
    for (const key of selectedSources) {
      sum += sourceCounts.bySource[key] ?? 0;
    }
    return sum;
  }, [hasActiveFilter, selectedSources, sourceCounts]);

  const triggerLabel = useMemo(() => {
    if (!hasActiveFilter) {
      return `${t('allSources')} (${activeCatalogKeys.length})`;
    }
    if (isAllPdSelected && !isAdaptationSelected) {
      return `${t('publicDomain')} (${sourceCounts.publicDomain})`;
    }
    if (selectedSources.length === 1) {
      const only = selectedSources[0];
      return `${NOVEL_SOURCE_SHORT_LABELS[only]} (${sourceCounts.bySource[only] ?? 0})`;
    }
    return `${t('sourcesCount', { count: selectedSources.length })} (${selectedMatchTotal})`;
  }, [
    hasActiveFilter,
    activeCatalogKeys.length,
    isAllPdSelected,
    isAdaptationSelected,
    selectedSources,
    sourceCounts,
    selectedMatchTotal,
    t,
  ]);

  const triggerTooltip = useMemo(() => {
    if (!hasActiveFilter) {
      return 'Filter novels by source (Public Domain archives or Generated Original Adaptation)';
    }
    if (isAllPdSelected && !isAdaptationSelected) {
      return 'Source: Public Domain Source';
    }
    return `Sources: ${selectedSources.map((k) => NOVEL_SOURCE_LABELS[k]).join(', ')}`;
  }, [hasActiveFilter, isAllPdSelected, isAdaptationSelected, selectedSources]);

  const renderCheckbox = (state: 'checked' | 'indeterminate' | 'unchecked') => (
    <span
      aria-hidden="true"
      className={cn(
        'w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors',
        state !== 'unchecked'
          ? isDarkMode
            ? 'bg-amber-500/25 border-amber-400/80 text-amber-300'
            : 'bg-[#8a5418] border-[#7a4813] text-[#fcf4e3]'
          : isDarkMode
            ? 'border-[#4a4035] bg-[#12100d]'
            : 'border-[#8f6d43]/65 bg-[#f7ecda]/80',
      )}
    >
      {state === 'checked' && <Check className="w-2.5 h-2.5 stroke-[2.75]" />}
      {state === 'indeterminate' && <Minus className="w-2.5 h-2.5 stroke-[2.75]" />}
    </span>
  );

  return (
    <div
      ref={containerRef}
      className={cn('relative w-full sm:w-auto', className)}
    >
      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label="Filter novels by source"
          title={triggerTooltip}
          onClick={() => setIsOpen((prev) => !prev)}
          className={cn(
            'w-full sm:w-[176px] h-8 px-2.5 rounded-lg shadow-sm font-sans text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer tabular-nums focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500',
            hasActiveFilter
              ? isDarkMode
                ? 'bg-[#221c15] border border-amber-500/50 text-amber-200 pr-7'
                : 'light-reading-sheet-active text-[#5c360c] pr-7'
              : isDarkMode
                ? 'bg-[#1a1714] border border-[#2e2822] text-[#ece6dd] hover:border-[#3d342a]'
                : 'light-vellum-btn text-[#1b1109]',
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <BookMarked className="w-3 h-3 opacity-70 shrink-0" />
            <span className="truncate">{triggerLabel}</span>
          </span>
          {!hasActiveFilter && (
            <ChevronDown
              className={cn(
                'w-3.5 h-3.5 opacity-60 shrink-0 transition-transform duration-150',
                isOpen && 'rotate-180',
              )}
            />
          )}
        </button>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChangeSources([]);
              setIsOpen(false);
            }}
            title="Clear source filter"
            aria-label="Clear source filter"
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
          aria-label="Filter by source"
          className={cn(
            'absolute top-full left-0 mt-1.5 z-50 w-full sm:w-72 rounded-lg border shadow-xl overflow-hidden font-sans text-xs backdrop-blur-md',
            isDarkMode
              ? 'bg-[#1a1714]/98 border-[#3d342a] text-[#ece6dd]'
              : 'bg-[#f0e2c8]/96 border-[#8e6d42]/55 text-[#1b1109] shadow-[0_14px_34px_-12px_rgba(38,22,8,0.34)]',
          )}
        >
          {/* Header / All Sources Reset */}
          <div
            className={cn(
              'px-2 py-1.5 border-b flex items-center justify-between gap-2',
              isDarkMode ? 'border-[#2c251e]' : 'border-[#8f6d43]/35',
            )}
          >
            <button
              type="button"
              onClick={() => onChangeSources([])}
              className={cn(
                'flex items-center gap-1.5 px-1.5 py-1 rounded-md transition-colors cursor-pointer tabular-nums',
                !hasActiveFilter
                  ? isDarkMode
                    ? 'text-amber-300 font-medium'
                    : 'text-[#7a4813] font-semibold'
                  : isDarkMode
                    ? 'text-[#d9d0c3] hover:bg-[#2a231c]'
                    : 'text-[#2b1d10] hover:bg-[#dfc9a5]/70',
              )}
            >
              <Check
                className={cn(
                  'w-3.5 h-3.5 shrink-0',
                  !hasActiveFilter
                    ? isDarkMode
                      ? 'text-amber-400 opacity-100'
                      : 'text-[#8a5418] opacity-100'
                    : 'opacity-0',
                )}
              />
              <span>{t('allSources')}</span>
              <span
                className={cn(
                  'text-[11px]',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                )}
              >
                ({activeCatalogKeys.length})
              </span>
            </button>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => onChangeSources([])}
                className={cn(
                  'text-[11px] font-medium px-1.5 py-0.5 rounded transition-colors cursor-pointer',
                  isDarkMode
                    ? 'text-amber-300/90 hover:text-amber-200 hover:bg-amber-500/15'
                    : 'text-[#7a4813] hover:text-[#4e2a06] hover:bg-[#9c631c]/15',
                )}
              >
                {t('reset')}
              </button>
            )}
          </div>

          <div className="p-1.5 space-y-1 tabular-nums">
            {/* Public Domain Source Group */}
            <button
              type="button"
              role="checkbox"
              aria-checked={
                isAllPdSelected ? true : isSomePdSelected ? 'mixed' : false
              }
              onClick={togglePublicDomainGroup}
              className={cn(
                'w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer',
                isDarkMode
                  ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                  : 'hover:bg-[#dfc9a5]/80 text-[#1b1109]',
                (isAllPdSelected || isSomePdSelected) &&
                  (isDarkMode
                    ? 'text-amber-200 font-medium'
                    : 'text-[#6c3c0c] font-semibold'),
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                {renderCheckbox(
                  isAllPdSelected
                    ? 'checked'
                    : isSomePdSelected
                      ? 'indeterminate'
                      : 'unchecked',
                )}
                <span className="truncate font-medium">{t('publicDomainSource')}</span>
              </span>
              <span
                className={cn(
                  'text-[11px] shrink-0',
                  isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                )}
              >
                ({sourceCounts.publicDomain})
              </span>
            </button>

            {/* Specific Public Domain Archives */}
            <div
              className={cn(
                'ml-3.5 pl-2 border-l space-y-0.5',
                isDarkMode ? 'border-[#2e2720]' : 'border-[#8f6d43]/35',
              )}
            >
              {visiblePdKeys.map((key) => {
                const isChecked = selectedSet.has(key);
                const count = sourceCounts.bySource[key] ?? 0;
                return (
                  <button
                    key={key}
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    onClick={() => toggleSourceKey(key)}
                    className={cn(
                      'w-full px-2 py-1 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer',
                      isDarkMode
                        ? 'hover:bg-[#2a231c] text-[#d6cdc0]'
                        : 'hover:bg-[#dfc9a5]/75 text-[#2b1d10]',
                      isChecked &&
                        (isDarkMode
                          ? 'text-amber-300 font-medium'
                          : 'text-[#7a4813] font-medium'),
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {renderCheckbox(isChecked ? 'checked' : 'unchecked')}
                      <span className="truncate">{NOVEL_SOURCE_LABELS[key]}</span>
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
              })}
            </div>

            {allowAdaptations && (
              <>
                <div
                  className={cn(
                    'my-1 border-t',
                    isDarkMode ? 'border-[#2c251e]' : 'border-[#8f6d43]/30',
                  )}
                />

                {/* Generated Original Adaptation */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isAdaptationSelected}
                  onClick={() => toggleSourceKey('adaptation')}
                  className={cn(
                    'w-full px-2 py-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors cursor-pointer',
                    isDarkMode
                      ? 'hover:bg-[#2a231c] text-[#ece6dd]'
                      : 'hover:bg-[#dfc9a5]/80 text-[#1b1109]',
                    isAdaptationSelected &&
                      (isDarkMode
                        ? 'text-amber-200 font-medium'
                        : 'text-[#6c3c0c] font-semibold'),
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {renderCheckbox(isAdaptationSelected ? 'checked' : 'unchecked')}
                    <Sparkles
                      className={cn(
                        'w-3 h-3 shrink-0',
                        isDarkMode ? 'text-amber-400/80' : 'text-[#8a5418]',
                      )}
                    />
                    <span className="truncate font-medium">
                      {NOVEL_SOURCE_LABELS.adaptation}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'text-[11px] shrink-0',
                      isDarkMode ? 'text-[#9c9284]' : 'text-[#5b4027]',
                    )}
                  >
                    ({sourceCounts.bySource.adaptation ?? 0})
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
