import React from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../../types';
import type { ReimportQueueEntryDto } from '../../services/importService';
import { BookPremiseTooltip, resolveBookPremise } from '../BookPremiseTooltip';
import type {
  BookBatchAssociation,
  ReimportEntryView,
  ReimportSeverityFilter,
} from './importQueueTypes';

export interface QueueReimportTabProps {
  isDarkMode: boolean;
  isAdmin: boolean;
  subtleBg: string;
  mutedText: string;
  inputClass: string;
  searchQuery: string;
  reimportEntries: ReimportEntryView[];
  filteredReimportEntries: ReimportEntryView[];
  reimportSeverityFilter: ReimportSeverityFilter;
  setReimportSeverityFilter: React.Dispatch<React.SetStateAction<ReimportSeverityFilter>>;
  isReimportAddOpen: boolean;
  setIsReimportAddOpen: React.Dispatch<React.SetStateAction<boolean>>;
  reimportAddQuery: string;
  setReimportAddQuery: React.Dispatch<React.SetStateAction<string>>;
  reimportAddCandidates: NovelMetadata[];
  busyReimportId: string | null;
  handleAddBookToReimport: (novel: NovelMetadata) => Promise<void>;
  selectableReimportEntries: ReimportEntryView[];
  selectedReimportEntries: ReimportEntryView[];
  pendingReimportVisibleEntries: ReimportEntryView[];
  selectedReimportIds: Set<string>;
  setSelectedReimportIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  selectTopReimportIds: (count: number) => void;
  toggleSelectReimportId: (novelId: string, shiftKey: boolean) => void;
  confirmBatchRemoveReimport: boolean;
  setConfirmBatchRemoveReimport: React.Dispatch<React.SetStateAction<boolean>>;
  isBatchRemovingReimport: boolean;
  handleBatchDismissReimport: () => Promise<void>;
  handleLaunchBatchReimport: () => void;
  handleLaunchReimport: (entry: ReimportQueueEntryDto, novel: NovelMetadata | null) => void;
  confirmDismissReimportId: string | null;
  setConfirmDismissReimportId: React.Dispatch<React.SetStateAction<string | null>>;
  handleDismissReimport: (novelId: string) => Promise<void>;
  renderAssociatedBatchesSublist: (
    bookKey: string,
    batches: BookBatchAssociation[],
    defaultExpanded?: boolean,
  ) => React.ReactNode;
  onClose: () => void;
  onSelectNovel: (novelId: string) => void;
}

export const QueueReimportTab: React.FC<QueueReimportTabProps> = ({
  isDarkMode,
  isAdmin,
  subtleBg,
  mutedText,
  inputClass,
  searchQuery,
  reimportEntries,
  filteredReimportEntries,
  reimportSeverityFilter,
  setReimportSeverityFilter,
  isReimportAddOpen,
  setIsReimportAddOpen,
  reimportAddQuery,
  setReimportAddQuery,
  reimportAddCandidates,
  busyReimportId,
  handleAddBookToReimport,
  selectableReimportEntries,
  selectedReimportEntries,
  pendingReimportVisibleEntries,
  selectedReimportIds,
  setSelectedReimportIds,
  selectTopReimportIds,
  toggleSelectReimportId,
  confirmBatchRemoveReimport,
  setConfirmBatchRemoveReimport,
  isBatchRemovingReimport,
  handleBatchDismissReimport,
  handleLaunchBatchReimport,
  handleLaunchReimport,
  confirmDismissReimportId,
  setConfirmDismissReimportId,
  handleDismissReimport,
  renderAssociatedBatchesSublist,
  onClose,
  onSelectNovel,
}) => {
  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Reimport Area Toolbar: Severity filters + Add Library Book */}
      <div
        className={cn(
          'px-3 sm:px-5 py-2 sm:py-2.5 border-b flex items-center justify-between gap-2 text-xs shrink-0',
          subtleBg,
        )}
      >
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap min-w-0 flex-1">
          {(
            [
              { key: 'all', label: `All (${reimportEntries.length})` },
              {
                key: 'error',
                label: `Error (${reimportEntries.filter((e) => e.entry.category === 'Error').length})`,
              },
              {
                key: 'critical',
                label: `Broken / Truncated (${reimportEntries.filter((e) => e.entry.severity === 'critical' && e.entry.category !== 'Error').length})`,
              },
              {
                key: 'high',
                label: `Missing Speakers (${reimportEntries.filter((e) => e.entry.severity === 'high').length})`,
              },
              {
                key: 'short',
                label: `Short Adaptations <20% (${reimportEntries.filter((e) => e.entry.category === 'Short Adaptation').length})`,
              },
              {
                key: 'standard',
                label: `Unchunked / Legacy (${reimportEntries.filter((e) => e.entry.severity === 'standard' && e.entry.category !== 'Short Adaptation').length})`,
              },
            ] as const
          ).map((f) => {
            const active = reimportSeverityFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setReimportSeverityFilter(f.key)}
                className={cn(
                  'min-h-[32px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                  active
                    ? isDarkMode
                      ? 'bg-[#2a231c] text-[#f5efe6]'
                      : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                    : mutedText,
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setIsReimportAddOpen((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 pl-1',
              isDarkMode ? 'text-amber-300 hover:text-amber-200' : 'text-amber-800 hover:text-amber-900',
            )}
          >
            {isReimportAddOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isReimportAddOpen ? 'Close Picker' : 'Queue Library Book'}</span>
            <span className="sm:hidden">{isReimportAddOpen ? 'Close' : 'Add'}</span>
          </button>
        )}
      </div>

      {/* Optional Admin Picker to Queue Any Existing Library Book for Clean Reimport */}
      {isAdmin && isReimportAddOpen && (
        <div
          className={cn(
            'px-5 py-3 border-b space-y-2 shrink-0',
            isDarkMode ? 'bg-[#13100d] border-[#2a241e]' : 'bg-[#f8f5ee] border-[#e6e0d5]',
          )}
        >
          <div className="relative flex items-center">
            <Search className={cn('w-3.5 h-3.5 absolute left-2.5 pointer-events-none', mutedText)} />
            <Input
              type="text"
              value={reimportAddQuery}
              onChange={(e) => setReimportAddQuery(e.target.value)}
              placeholder="Search any existing library book to queue for clean reimport…"
              className={cn(inputClass, 'pl-8 pr-7 h-8')}
            />
            {reimportAddQuery && (
              <button
                type="button"
                onClick={() => setReimportAddQuery('')}
                aria-label="Clear library search"
                className={cn('absolute right-2 p-0.5 cursor-pointer', mutedText)}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div
            className={cn(
              'max-h-40 overflow-y-auto rounded-lg border divide-y custom-scrollbar',
              isDarkMode
                ? 'bg-[#12100d] border-[#2e2822] divide-[#231e19]'
                : 'bg-[#decaa9] border-[#dfd7ca] divide-[#efeae0]',
            )}
          >
            {reimportAddCandidates.length === 0 ? (
              <div className={cn('px-3 py-4 text-center text-xs', mutedText)}>
                No matching library books outside the reimport list.
              </div>
            ) : (
              reimportAddCandidates.map((novel) => (
                <div
                  key={novel.id}
                  className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <BookPremiseTooltip
                      premise={resolveBookPremise({
                        title: novel.title,
                        author: novel.author,
                        matchedNovel: novel,
                      })}
                      isDarkMode={isDarkMode}
                      className="inline"
                    >
                      <span className="font-serif font-bold">{novel.title}</span>
                    </BookPremiseTooltip>{' '}
                    <span className={mutedText}>· {novel.author}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyReimportId === novel.id}
                    onClick={() => void handleAddBookToReimport(novel)}
                    className="h-6.5 px-2 text-[11px] font-semibold rounded-md bg-amber-600 hover:bg-amber-700 text-white shrink-0 cursor-pointer"
                  >
                    {busyReimportId === novel.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      'Add'
                    )}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Admin Batch Reimport Selection Toolbar */}
      {isAdmin && selectableReimportEntries.length > 0 && (
        <div
          className={cn(
            'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
            isDarkMode
              ? 'bg-[#171410] border-[#2a241e]'
              : 'bg-[#f8f5ee] border-[#e6e0d5]',
          )}
        >
          <div className="flex items-center flex-wrap gap-1.5">
            <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
              {selectedReimportEntries.length > 0
                ? `${selectedReimportEntries.length} selected`
                : 'Batch select:'}
            </span>
            <button
              type="button"
              onClick={() => selectTopReimportIds(3)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              Top 3
            </button>
            <button
              type="button"
              onClick={() => selectTopReimportIds(5)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              Top 5
            </button>
            <button
              type="button"
              onClick={() => {
                const pool =
                  pendingReimportVisibleEntries.length > 0
                    ? pendingReimportVisibleEntries
                    : selectableReimportEntries;
                setSelectedReimportIds(new Set(pool.map((e) => e.entry.novelId)));
              }}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#231e19] text-[#d5ccc0] hover:bg-[#2d2720]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              All ({pendingReimportVisibleEntries.length > 0 ? pendingReimportVisibleEntries.length : selectableReimportEntries.length})
            </button>
            {selectedReimportEntries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setConfirmBatchRemoveReimport(false);
                  setSelectedReimportIds(new Set());
                }}
                className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
            {selectedReimportEntries.length > 0 &&
              (confirmBatchRemoveReimport ? (
                <div className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      'text-[11px] font-medium whitespace-nowrap',
                      isDarkMode ? 'text-rose-300' : 'text-rose-700',
                    )}
                  >
                    Remove {selectedReimportEntries.length}?
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBatchRemovingReimport}
                    onClick={() => void handleBatchDismissReimport()}
                    className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-600 hover:bg-rose-700 text-white"
                  >
                    {isBatchRemovingReimport ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    <span>Confirm</span>
                  </Button>
                  <button
                    type="button"
                    disabled={isBatchRemovingReimport}
                    onClick={() => setConfirmBatchRemoveReimport(false)}
                    className={cn(
                      'px-2 h-7 text-[11px] rounded-lg cursor-pointer hover:underline',
                      mutedText,
                    )}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBatchRemovingReimport}
                  onClick={() => setConfirmBatchRemoveReimport(true)}
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                    isDarkMode
                      ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                      : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                  )}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove ({selectedReimportEntries.length})</span>
                </Button>
              ))}
            <Button
              type="button"
              size="sm"
              onClick={() => handleLaunchBatchReimport()}
              className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
            >
              <Layers className="w-3 h-3" />
              <span>
                {selectedReimportEntries.length > 0
                  ? `Batch Reimport (${selectedReimportEntries.length})`
                  : `Batch Reimport Top ${Math.min(5, pendingReimportVisibleEntries.length > 0 ? pendingReimportVisibleEntries.length : selectableReimportEntries.length)}`}
              </span>
            </Button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
        {filteredReimportEntries.length === 0 ? (
          <div className="py-12 px-4 text-center max-w-md mx-auto">
            <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500/80 mb-2.5" />
            <h3 className="font-serif font-bold text-base">
              {searchQuery.trim() || reimportSeverityFilter !== 'all'
                ? 'No matching books in this filter'
                : 'All books match the latest architecture'}
            </h3>
            <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
              {searchQuery.trim() || reimportSeverityFilter !== 'all'
                ? 'Try clearing your filter to view all queued reimports.'
                : 'Reimporting a book cleans out its existing datasets, stale scene assignments, audio caches, voice entry, and search index rows before importing fresh.'}
            </p>
          </div>
        ) : (
          <ul className={cn('divide-y', isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]')}>
            {filteredReimportEntries.map(
              ({
                entry,
                novel,
                displayTitle,
                displayAuthor,
                displayYear,
                score,
                associatedBatches,
              }) => {
                const rowId = entry.novelId;
                const isDone = Boolean(entry.reimportedAt);
                const isBusy = busyReimportId === rowId;
                const isConfirmingDismiss = confirmDismissReimportId === rowId;
                const isSelected = selectedReimportIds.has(rowId);
                const severityColor =
                  entry.category === 'Error' || entry.severity === 'critical'
                    ? isDarkMode
                      ? 'text-rose-400 font-semibold'
                      : 'text-rose-700 font-semibold'
                    : entry.severity === 'high'
                      ? isDarkMode
                        ? 'text-amber-300 font-semibold'
                        : 'text-amber-800 font-semibold'
                      : mutedText;

                return (
                  <li key={rowId} className="py-3.5 flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {isAdmin && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectReimportId(rowId, e.shiftKey);
                            }}
                            onChange={() => {}}
                            aria-label={`Select ${displayTitle} for batch actions`}
                            className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                            <BookPremiseTooltip
                              premise={resolveBookPremise({
                                title: displayTitle,
                                author: displayAuthor,
                                matchedNovel: novel,
                              })}
                              isDarkMode={isDarkMode}
                            >
                              <h3 className="font-serif font-bold text-[15px] leading-snug">
                                {displayTitle}
                              </h3>
                            </BookPremiseTooltip>
                            {displayYear && (
                              <span className={cn('text-xs tabular-nums', mutedText)}>
                                {displayYear}
                              </span>
                            )}
                            {isDone && (
                              <span
                                className={cn(
                                  'text-[11px] font-semibold',
                                  isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
                                )}
                              >
                                Reimported
                              </span>
                            )}
                          </div>

                          <p className={cn('text-xs mt-0.5 leading-relaxed tabular-nums', mutedText)}>
                            <span className={isDarkMode ? 'text-[#d5ccc0]' : 'text-[#363029]'}>
                              {displayAuthor}
                            </span>
                            {score !== null && (
                              <>
                                {' · '}
                                <span
                                  className={cn(
                                    'font-semibold',
                                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                  )}
                                >
                                  Greatest Books {score}
                                </span>
                              </>
                            )}
                            {' · '}
                            <span className={severityColor}>{entry.category}</span>
                            {entry.errorCategory === 'source_not_found' && (
                              <>
                                {' · '}
                                <span
                                  className={cn(
                                    'font-medium',
                                    isDarkMode ? 'text-sky-300' : 'text-sky-700',
                                  )}
                                >
                                  Search Grounding Auto-Enabled
                                </span>
                              </>
                            )}
                            {' · '}
                            <span className="font-mono text-[11px]">{rowId}</span>
                          </p>

                          <p
                            className={cn(
                              'text-xs mt-1.5 leading-relaxed',
                              isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                            )}
                          >
                            {entry.reason}
                          </p>

                          {renderAssociatedBatchesSublist(`reimport_${rowId}`, associatedBatches)}
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                        {isAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleLaunchReimport(entry, novel)}
                            title={
                              novel
                                ? 'Clean out existing datasets, stale assignments/audio, voice entry & search index, then import fresh'
                                : 'Open in Direct Cloud Book Importer to resolve and import'
                            }
                            className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>
                              {novel
                                ? isDone
                                  ? 'Reimport Again'
                                  : 'Clean & Reimport'
                                : 'Import & Resolve'}
                            </span>
                          </Button>
                        )}

                        {novel && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onClose();
                              onSelectNovel(novel.id);
                            }}
                            className={cn(
                              'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                              isDarkMode
                                ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                            )}
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </Button>
                        )}

                        {isAdmin && (
                          isConfirmingDismiss ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDismissReimport(rowId)}
                                disabled={isBusy}
                                className="h-7 px-2 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap cursor-pointer"
                              >
                                {isBusy ? 'Removing…' : 'Dismiss'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDismissReimportId(null)}
                                className={cn('h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer', mutedText)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDismissReimportId(rowId)}
                              disabled={isBusy}
                              title="Dismiss from reimport list"
                              aria-label={`Dismiss ${displayTitle} from reimport list`}
                              className={cn(
                                'p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40',
                                isDarkMode
                                  ? 'text-[#9c9284] hover:text-red-400 hover:bg-red-950/40'
                                  : 'text-[#665e53] hover:text-red-700 hover:bg-red-50',
                              )}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </li>
                );
              },
            )}
          </ul>
        )}
      </div>
    </div>
  );
};
