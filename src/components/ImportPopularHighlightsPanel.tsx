import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { apiFetch } from '../lib/apiAuthFetch';
import {
  normalizeHighlightKey,
  type DiscoveredHighlightCandidate,
  type MatchedHighlightLocation,
} from '../lib/highlightMatcher';
import type { Highlight } from '../services/cacheService';
import type { NovelMetadata } from '../types';
import { SearchableBookDropdown } from './SearchableBookDropdown';

export interface ImportPopularHighlightsPanelProps {
  novels: NovelMetadata[];
  defaultNovelId: string | null;
  bookVersions?: Record<string, 'abridged' | 'unabridged'>;
  existingHighlights: Highlight[];
  isDarkMode: boolean;
  onClose: () => void;
  onResolveLocations?: (
    novelId: string,
    candidates: DiscoveredHighlightCandidate[],
  ) => Promise<Record<string, MatchedHighlightLocation>>;
  onImportHighlights: (
    novelId: string,
    items: Array<{
      candidate: DiscoveredHighlightCandidate;
      location?: MatchedHighlightLocation;
    }>,
  ) => Promise<{
    importedCount: number;
    skippedDuplicates: number;
    matchedCount: number;
  }>;
  onAfterImport?: (novelId: string, importedCount: number) => void;
}

type PromptPresetId = 'popular' | 'themes' | 'dialogue' | 'turning-points';

const PROMPT_PRESETS: Array<{
  id: PromptPresetId;
  label: string;
  build: (title: string) => string;
}> = [
  {
    id: 'popular',
    label: 'Most Popular',
    build: (title) => `What are the most popular highlights in the book "${title}"?`,
  },
  {
    id: 'themes',
    label: 'Key Themes',
    build: (title) =>
      `What are the most important thematic and philosophical passages in "${title}"?`,
  },
  {
    id: 'dialogue',
    label: 'Memorable Dialogue',
    build: (title) => `What are the most memorable lines of dialogue in "${title}"?`,
  },
  {
    id: 'turning-points',
    label: 'Turning Points',
    build: (title) =>
      `What are the pivotal turning-point passages readers highlight most in "${title}"?`,
  },
];

export function ImportPopularHighlightsPanel({
  novels,
  defaultNovelId,
  bookVersions,
  existingHighlights,
  isDarkMode,
  onClose,
  onResolveLocations,
  onImportHighlights,
  onAfterImport,
}: ImportPopularHighlightsPanelProps) {
  const sortedNovels = useMemo(() => {
    return [...novels].sort((a, b) => a.title.localeCompare(b.title));
  }, [novels]);

  const initialNovelId = useMemo(() => {
    if (defaultNovelId && novels.some((n) => n.id === defaultNovelId)) {
      return defaultNovelId;
    }
    return sortedNovels[0]?.id || '';
  }, [defaultNovelId, novels, sortedNovels]);

  const [targetNovelId, setTargetNovelId] = useState<string>(initialNovelId);
  const [activePreset, setActivePreset] = useState<PromptPresetId>('popular');
  const [customPromptTouched, setCustomPromptTouched] = useState(false);
  const [promptText, setPromptText] = useState<string>(() => {
    const initialTitle =
      novels.find((n) => n.id === initialNovelId)?.title || 'this book';
    return PROMPT_PRESETS[0].build(initialTitle);
  });
  const [count, setCount] = useState<number>(8);
  const [isLoading, setIsLoading] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isMatching, setIsMatching] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const [resultsNovelId, setResultsNovelId] = useState<string | null>(null);
  const [resultsFromCache, setResultsFromCache] = useState(false);
  const [validationRejectedCount, setValidationRejectedCount] = useState(0);
  const [groundingSources, setGroundingSources] = useState<
    Array<{ title: string; uri: string }>
  >([]);
  const [candidates, setCandidates] = useState<DiscoveredHighlightCandidate[]>([]);
  const [locationsById, setLocationsById] = useState<
    Record<string, MatchedHighlightLocation>
  >({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const selectedNovel = useMemo(
    () => novels.find((n) => n.id === targetNovelId) || null,
    [novels, targetNovelId],
  );

  // Keep default prompt synced when target book changes (unless user typed a custom prompt)
  useEffect(() => {
    if (!selectedNovel || customPromptTouched) return;
    const preset =
      PROMPT_PRESETS.find((p) => p.id === activePreset) || PROMPT_PRESETS[0];
    setPromptText(preset.build(selectedNovel.title));
  }, [selectedNovel, activePreset, customPromptTouched]);

  const existingKeysForBook = useMemo(() => {
    const effectiveNovelId = resultsNovelId || targetNovelId;
    const keys = new Set<string>();
    for (const h of existingHighlights) {
      if (h.novelId === effectiveNovelId) {
        const key = normalizeHighlightKey(h.text);
        if (key) keys.add(key);
      }
    }
    return keys;
  }, [existingHighlights, resultsNovelId, targetNovelId]);

  const isCandidateAlreadySaved = (candidate: DiscoveredHighlightCandidate): boolean => {
    const qKey = normalizeHighlightKey(candidate.quote);
    if (qKey && existingKeysForBook.has(qKey)) return true;
    const loc = locationsById[candidate.id];
    if (loc?.matchedText) {
      const mKey = normalizeHighlightKey(loc.matchedText);
      if (mKey && existingKeysForBook.has(mKey)) return true;
    }
    return false;
  };

  const handleSelectNovel = (nextId: string) => {
    setTargetNovelId(nextId);
    setError(null);
    setImportNotice(null);
    if (resultsNovelId && resultsNovelId !== nextId) {
      setCandidates([]);
      setLocationsById({});
      setSelectedIds(new Set());
      setResultsNovelId(null);
      setResultsFromCache(false);
      setValidationRejectedCount(0);
      setGroundingSources([]);
    }
  };

  const handleApplyPreset = (presetId: PromptPresetId) => {
    setActivePreset(presetId);
    setCustomPromptTouched(false);
    const title = selectedNovel?.title || 'this book';
    const preset = PROMPT_PRESETS.find((p) => p.id === presetId) || PROMPT_PRESETS[0];
    setPromptText(preset.build(title));
  };

  const handleDiscover = async (options?: { regenerate?: boolean }) => {
    const regenerate = Boolean(options?.regenerate);
    if (!selectedNovel || isLoading) return;
    setIsLoading(true);
    setIsRegenerating(regenerate);
    setError(null);
    setImportNotice(null);

    try {
      const existingQuotes = existingHighlights
        .filter((h) => h.novelId === selectedNovel.id)
        .slice(0, 35)
        .map((h) => h.text.slice(0, 140));

      const response = await apiFetch('/api/highlights/discover-popular', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          novelId: selectedNovel.id,
          version: bookVersions?.[selectedNovel.id] || 'unabridged',
          bookTitle: selectedNovel.title,
          author: selectedNovel.author,
          translatedBy: selectedNovel.translatedBy || undefined,
          wikidataId: selectedNovel.wikidataId || undefined,
          openLibraryWorkId: selectedNovel.openLibraryWorkId || undefined,
          year: selectedNovel.year,
          prompt: promptText.trim(),
          count,
          existingQuotes,
          regenerate,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(data?.highlights)) {
        throw new Error(
          data?.message ||
            data?.error ||
            'Failed to fetch popular highlights from Gemini.',
        );
      }

      const discovered: DiscoveredHighlightCandidate[] = data.highlights;
      setResultsFromCache(Boolean(data?.cached));
      setValidationRejectedCount(Number(data?.validation?.rejectedCount) || 0);
      setGroundingSources(
        Array.isArray(data?.groundingSources)
          ? data.groundingSources.filter(
              (s: any) => s && typeof s.uri === 'string' && /^https?:\/\//i.test(s.uri),
            )
          : [],
      );

      if (discovered.length === 0) {
        setError(
          'No verified quotations were confirmed for this prompt. Try regenerating or rephrasing your prompt.',
        );
        setCandidates([]);
        setLocationsById({});
        setSelectedIds(new Set());
        setResultsNovelId(selectedNovel.id);
        return;
      }

      setResultsNovelId(selectedNovel.id);
      setCandidates(discovered);
      setLocationsById({});

      // Pre-select all non-duplicate candidates immediately
      const existingKeysNow = new Set(
        existingHighlights
          .filter((h) => h.novelId === selectedNovel.id)
          .map((h) => normalizeHighlightKey(h.text)),
      );
      const initialSelected = new Set<string>();
      for (const c of discovered) {
        const key = normalizeHighlightKey(c.quote);
        if (!key || !existingKeysNow.has(key)) {
          initialSelected.add(c.id);
        }
      }
      setSelectedIds(initialSelected);

      // Match quotes against the novel's actual chapters so "Jump to highlight" lands cleanly
      if (onResolveLocations) {
        setIsMatching(true);
        try {
          const resolved = await onResolveLocations(selectedNovel.id, discovered);
          setLocationsById(resolved);
          // Uncheck any candidate whose matched verbatim text is already saved
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const c of discovered) {
              const matchedText = resolved[c.id]?.matchedText;
              if (matchedText && existingKeysNow.has(normalizeHighlightKey(matchedText))) {
                next.delete(c.id);
              }
            }
            return next;
          });
        } finally {
          setIsMatching(false);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to reach Gemini right now. Please try again.');
    } finally {
      setIsLoading(false);
      setIsRegenerating(false);
    }
  };

  const toggleCandidate = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectableCandidates = candidates.filter((c) => !isCandidateAlreadySaved(c));
  const activeSelectedCount = candidates.filter(
    (c) => selectedIds.has(c.id) && !isCandidateAlreadySaved(c),
  ).length;
  const matchedTotal = candidates.filter((c) => locationsById[c.id]?.matched).length;

  const handleSelectAllNew = () => {
    setSelectedIds(new Set(selectableCandidates.map((c) => c.id)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConfirmImport = async () => {
    const targetId = resultsNovelId || targetNovelId;
    if (!targetId || activeSelectedCount === 0 || isImporting) return;

    setIsImporting(true);
    setError(null);
    setImportNotice(null);

    try {
      const toImport = candidates
        .filter((c) => selectedIds.has(c.id) && !isCandidateAlreadySaved(c))
        .map((candidate) => ({
          candidate,
          location: locationsById[candidate.id],
        }));

      const result = await onImportHighlights(targetId, toImport);
      const bookName = novels.find((n) => n.id === targetId)?.title || 'this book';
      if (result.importedCount > 0) {
        const matchPart =
          result.matchedCount > 0
            ? ` (${result.matchedCount} matched directly in text)`
            : '';
        setImportNotice(
          `Imported ${result.importedCount} ${
            result.importedCount === 1 ? 'highlight' : 'highlights'
          } into ${bookName}${matchPart}.`,
        );
        setSelectedIds(new Set());
        onAfterImport?.(targetId, result.importedCount);
      } else if (result.skippedDuplicates > 0) {
        setImportNotice('All selected highlights were already saved.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save imported highlights.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className={cn(
        'mb-2 rounded-lg border p-2.5 shrink-0 font-sans',
        isDarkMode
          ? 'bg-[#171310] border-[#3d342b] text-[#ece6dd]'
          : 'bg-[#d4bc97] border-[#dfd3c2] text-[#21150c]',
      )}
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="text-[12px] font-semibold tracking-tight truncate">
            Import Highlights with Gemini
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close import highlights panel"
          className="p-0.5 rounded text-[#8a7c6c] hover:text-[#1a140e] dark:hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Book & Count Row */}
      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
        <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
          <BookOpen className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
          <SearchableBookDropdown
            value={targetNovelId}
            onChange={handleSelectNovel}
            isDarkMode={isDarkMode}
            ariaLabel="Choose book for highlight import"
            placeholder="Search books by title or author…"
            showIcon={false}
            allowClear={false}
            options={sortedNovels.map((n) => ({
              value: n.id,
              label: n.title,
              subtitle: [
                n.author,
                n.translatedBy ? `tr. ${n.translatedBy}` : '',
              ]
                .filter(Boolean)
                .join(' · ') || undefined,
              searchText: [n.title, n.author, n.translatedBy].filter(Boolean).join(' '),
            }))}
            className="flex-1 min-w-0"
            triggerClassName={cn(
              'h-7 px-2 text-[11px]',
              isDarkMode
                ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
                : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c]',
            )}
          />
        </div>

        <select
          value={count}
          onChange={(e) => setCount(Number(e.target.value) || 8)}
          aria-label="Number of highlights to fetch"
          className={cn(
            'h-7 rounded-md border px-2 text-[11px] font-sans cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-600 shrink-0',
            isDarkMode
              ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
              : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c]',
          )}
        >
          <option value={5}>5 highlights</option>
          <option value={8}>8 highlights</option>
          <option value={12}>12 highlights</option>
          <option value={15}>15 highlights</option>
        </select>
      </div>

      {selectedNovel?.translatedBy && (
        <p className="text-[10.5px] text-amber-800/90 dark:text-amber-300/90 mb-1.5">
          Matching edition wording:{' '}
          <span className="font-medium">Translated by {selectedNovel.translatedBy}</span>
        </p>
      )}

      {/* Prompt Input & Action */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleDiscover();
        }}
        className="flex items-center gap-1.5 mb-1.5"
      >
        <Input
          value={promptText}
          onChange={(e) => {
            setPromptText(e.target.value);
            setCustomPromptTouched(true);
          }}
          placeholder='e.g. What are the most popular highlights in the book "..."?'
          aria-label="Gemini prompt for discovering book highlights"
          className={cn(
            'flex-1 h-7 text-[11px] font-sans',
            isDarkMode
              ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#7c7063]'
              : 'bg-[#decaa9] border-[#dfd4c5] text-[#21150c] placeholder:text-gray-400',
          )}
        />
        <Button
          type="submit"
          size="sm"
          disabled={isLoading || !selectedNovel || !promptText.trim()}
          className="h-7 px-2.5 text-[11px] font-semibold bg-amber-700 hover:bg-amber-800 text-white cursor-pointer whitespace-nowrap gap-1 shrink-0"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>{isRegenerating ? 'Regenerating...' : 'Verifying...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3 h-3" />
              <span>Ask Gemini</span>
            </>
          )}
        </Button>
      </form>

      {/* Preset Prompt Quick-Select Bar */}
      <div className="flex items-center gap-1 flex-wrap mb-1">
        <span className="text-[10px] text-[#8a7c6c] dark:text-[#968877] mr-0.5">
          Presets:
        </span>
        {PROMPT_PRESETS.map((preset) => {
          const isActive = !customPromptTouched && activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className={cn(
                'px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer',
                isActive
                  ? 'bg-[#2c241a] dark:bg-[#d4c5b0] text-white dark:text-[#191613] border-transparent'
                  : isDarkMode
                    ? 'bg-[#211c18] border-[#383027] text-[#bfb3a2] hover:border-amber-500/60'
                    : 'bg-[#decaa9] border-[#dfd3c3] text-[#3d2817] hover:border-amber-600/70',
              )}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Error Message */}
      {error && (
        <div className="mt-1.5 px-2 py-1.5 rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-[11px] text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Import Confirmation Notice */}
      {importNotice && (
        <div className="mt-1.5 px-2 py-1.5 rounded border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/35 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{importNotice}</span>
        </div>
      )}

      {/* Discovered Highlights Preview Checklist */}
      {candidates.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[#e5dac9] dark:border-[#2e261f]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#7c6d5c] dark:text-[#a89b8b]">
              <span
                className="inline-flex items-center gap-1 font-medium tabular-nums"
                title={
                  validationRejectedCount > 0
                    ? `Verified against canonical book (${validationRejectedCount} unconfirmed ${validationRejectedCount === 1 ? 'quote' : 'quotes'} filtered out)`
                    : 'Verified against canonical book'
                }
              >
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {candidates.length} verified
                  {isMatching
                    ? ' · matching passages...'
                    : matchedTotal > 0
                      ? ` · ${matchedTotal} matched in book`
                      : ''}
                </span>
              </span>
              {selectableCandidates.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleSelectAllNew}
                    className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer font-medium"
                  >
                    Select new ({selectableCandidates.length})
                  </button>
                  {activeSelectedCount > 0 && (
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="text-[#8a7c6c] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isLoading || !selectedNovel || !promptText.trim()}
                onClick={() => void handleDiscover({ regenerate: true })}
                title={
                  resultsFromCache
                    ? 'Loaded from cache — click to regenerate fresh verified highlights'
                    : 'Regenerate fresh verified highlights'
                }
                className={cn(
                  'inline-flex items-center gap-1 h-6 px-2 rounded text-[10.5px] font-medium border transition-colors cursor-pointer disabled:opacity-50',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3a3128] text-[#cbbca9] hover:border-amber-500/60 hover:text-white'
                    : 'bg-[#decaa9] border-[#ddd0be] text-[#3d2817] hover:border-amber-600/70 hover:text-[#2d1f13]',
                )}
              >
                <RefreshCw className={cn('w-2.5 h-2.5', isRegenerating && 'animate-spin')} />
                <span>Regenerate</span>
              </button>

              <Button
                type="button"
                size="sm"
                disabled={activeSelectedCount === 0 || isImporting}
                onClick={() => void handleConfirmImport()}
                className="h-6 px-2.5 text-[11px] font-semibold bg-[#2c241a] hover:bg-[#3f3426] dark:bg-[#d4c5b0] dark:hover:bg-[#e5d8c4] text-[#fdfbf7] dark:text-[#191613] cursor-pointer whitespace-nowrap gap-1"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Import Selected ({activeSelectedCount})</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div
            className={cn(
              'max-h-[230px] overflow-y-auto pr-1 space-y-1.5',
              isDarkMode ? 'sidebar-scrollbar-dark' : 'sidebar-scrollbar-light',
            )}
          >
            {candidates.map((candidate) => {
              const alreadySaved = isCandidateAlreadySaved(candidate);
              const isChecked = !alreadySaved && selectedIds.has(candidate.id);
              const loc = locationsById[candidate.id];

              return (
                <div
                  key={candidate.id}
                  role="checkbox"
                  aria-checked={isChecked}
                  aria-disabled={alreadySaved}
                  tabIndex={alreadySaved ? -1 : 0}
                  onClick={() => {
                    if (!alreadySaved) toggleCandidate(candidate.id);
                  }}
                  onKeyDown={(e) => {
                    if (!alreadySaved && (e.key === ' ' || e.key === 'Enter')) {
                      e.preventDefault();
                      toggleCandidate(candidate.id);
                    }
                  }}
                  className={cn(
                    'flex items-start gap-2 p-2 rounded-md border transition-colors text-left',
                    alreadySaved
                      ? isDarkMode
                        ? 'bg-[#1b1713]/60 border-[#2d251e] opacity-65 cursor-default'
                        : 'bg-[#c5ac85]/70 border-[#e5dac9] opacity-70 cursor-default'
                      : isChecked
                        ? isDarkMode
                          ? 'bg-[#231d17] border-amber-600/60 cursor-pointer'
                          : 'bg-[#decaa9] border-amber-600/60 shadow-xs cursor-pointer'
                        : isDarkMode
                          ? 'bg-[#1c1713] border-[#312922] hover:border-[#4b3f34] cursor-pointer'
                          : 'bg-[#decaa9]/75 border-[#e5dac9] hover:border-[#c8b69d] cursor-pointer',
                  )}
                >
                  <div className="pt-0.5 shrink-0 text-amber-700 dark:text-amber-400">
                    {alreadySaved ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : isChecked ? (
                      <CheckSquare className="w-3.5 h-3.5" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[#9a8c7c]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 font-medium',
                            loc?.matchConfidence === 'semantic'
                              ? 'text-sky-700 dark:text-sky-400'
                              : loc?.matched
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[#8a7c6c] dark:text-[#9c8e7d]',
                          )}
                          title={
                            loc?.matchConfidence === 'semantic' && loc.matchedText
                              ? `Matched via semantic embeddings (${Math.round((loc.similarity || 0) * 100)}%): "${loc.matchedText}"`
                              : undefined
                          }
                        >
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          <span>
                            {loc?.matchConfidence === 'semantic'
                              ? `Semantic match (${Math.round((loc.similarity || 0) * 100)}%) · ${loc.chapterTitle}`
                              : loc?.matched
                                ? `Matched · ${loc.chapterTitle}`
                                : candidate.chapterHint || 'Popular Highlights'}
                          </span>
                        </span>
                        {candidate.speaker &&
                          candidate.speaker.toLowerCase() !== 'narrator' && (
                            <span className="text-[#8a7c6c] dark:text-[#9c8e7d]">
                              · {candidate.speaker}
                            </span>
                          )}
                      </div>

                      {alreadySaved && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 shrink-0">
                          Already saved
                        </span>
                      )}
                    </div>

                    <p className="font-serif text-[12.5px] leading-snug text-[#1a140e] dark:text-[#f6f0e6]">
                      &ldquo;{candidate.quote}&rdquo;
                    </p>

                    {loc?.matchConfidence === 'semantic' && loc.matchedText && (
                      <p className="text-[10px] leading-snug italic text-sky-800/85 dark:text-sky-300/80 line-clamp-2">
                        In this edition: &ldquo;{loc.matchedText}&rdquo;
                      </p>
                    )}

                    {candidate.insight && (
                      <p className="text-[10.5px] leading-snug text-[#6e5f4d] dark:text-[#b2a493]">
                        {candidate.insight}
                      </p>
                    )}

                    {candidate.tags && candidate.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {candidate.tags.map((tag) => (
                          <span
                            key={tag}
                            className={cn(
                              'text-[9.5px] px-1.5 py-0.2 rounded border',
                              isDarkMode
                                ? 'bg-[#171310] border-[#352c23] text-[#bfb3a2]'
                                : 'bg-[#d9c3a0] border-[#dfd3c3] text-[#3d2817]',
                            )}
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {groundingSources.length > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-[#e5dac9]/70 dark:border-[#2e261f]/80 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-[#8a7c6c] dark:text-[#968877]">
              <span className="font-medium shrink-0">Sources:</span>
              {groundingSources.slice(0, 5).map((src) => (
                <a
                  key={src.uri}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline text-amber-800/85 dark:text-amber-400/85 truncate max-w-[180px]"
                  title={src.title}
                >
                  {src.title}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
