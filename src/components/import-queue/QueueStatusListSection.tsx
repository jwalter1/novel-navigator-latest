import React from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Ban,
  BookMarked,
  Check,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SearchX,
  Server,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../../types';
import type { User } from '../../firebase';
import {
  canArchiveImportQueueItem,
  canDeleteImportQueueItem,
  canModifyImportQueueItem,
  sanitizeSafeHttpUrl,
  type ImportQueueItem,
} from '../../services/importQueueService';
import { getGreatestBooksScoreForBook } from '../../data/greatestBooksScores';
import {
  cleanImportQueueNote,
  isMeaningfulImportQueueNote,
} from '../../data/novelShortOverviews';
import { lookupGreatestBooksListPremise } from '../../data/greatestBooksListPremises';
import { BookPremiseTooltip, resolveBookPremise } from '../BookPremiseTooltip';
import type { BookImportDraft } from '../BookImporterTab';
import {
  PRIORITY_LABELS,
  formatAddedDate,
  type BookBatchAssociation,
  type ImportQueueTab,
  type InProcessSubTab,
  type QueueCounts,
  type QueueEntryMatch,
} from './importQueueTypes';

export interface QueueStatusListSectionProps {
  isDarkMode: boolean;
  isAdmin: boolean;
  user: User | null;
  subtleBg: string;
  mutedText: string;
  activeTab: ImportQueueTab;
  setActiveTab: React.Dispatch<React.SetStateAction<ImportQueueTab>>;
  counts: QueueCounts;
  syncReady: boolean;
  items: ImportQueueItem[];
  itemsWithMatch: QueueEntryMatch[];
  filteredEntries: QueueEntryMatch[];
  searchQuery: string;
  isAddFormOpen: boolean;
  setIsAddFormOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectableImportedEntries: QueueEntryMatch[];
  selectedImportedEntries: QueueEntryMatch[];
  selectedImportedIds: Set<string>;
  setSelectedImportedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  toggleSelectImportedId: (itemId: string, shiftKey: boolean) => void;
  isRefreshingImported: boolean;
  handleRefreshImportedQueue: () => Promise<void>;
  importedAssociatedCounts: { byItemId: Map<string, number>; total: number };
  isArchivingAllAssociatedRecords: boolean;
  busyArchiveAssociatedId: string | null;
  handleArchiveAssociatedRecords: (
    targets: Array<{ item: ImportQueueItem; matchedNovel: NovelMetadata | null }>,
    single?: { itemId: string; title: string },
  ) => Promise<void>;
  inProcessSubTab: InProcessSubTab;
  setInProcessSubTab: React.Dispatch<React.SetStateAction<InProcessSubTab>>;
  selectableInProcessEntries: QueueEntryMatch[];
  selectedInProcessEntries: QueueEntryMatch[];
  selectedInProcessIds: Set<string>;
  setSelectedInProcessIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  toggleSelectInProcessId: (itemId: string, shiftKey: boolean) => void;
  busyInProcessBatchAction: null | 'pause' | 'resume' | 'reimport' | 'queued' | 'delete_disable';
  handleBatchPauseInProcess: () => Promise<void>;
  handleBatchResumeInProcess: () => Promise<void>;
  handleBatchMoveInProcessToReimport: () => Promise<void>;
  handleBatchReturnInProcessToQueued: () => Promise<void>;
  confirmDeleteDisableJobId: string | null;
  setConfirmDeleteDisableJobId: React.Dispatch<React.SetStateAction<string | null>>;
  busyDeleteDisableJobId: string | null;
  handleDeleteAndDisableJob: (jobId: string, title: string) => Promise<void>;
  confirmBatchDeleteDisableInProcess: boolean;
  setConfirmBatchDeleteDisableInProcess: React.Dispatch<React.SetStateAction<boolean>>;
  handleBatchDeleteAndDisableInProcess: () => Promise<void>;
  selectableQueuedEntries: QueueEntryMatch[];
  selectedQueuedEntries: QueueEntryMatch[];
  selectedDeletableQueuedEntries: QueueEntryMatch[];
  selectedImportIds: Set<string>;
  setSelectedImportIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  selectTopImportIds: (count: number) => void;
  toggleSelectImportId: (itemId: string, shiftKey: boolean) => void;
  confirmBatchDeleteQueued: boolean;
  setConfirmBatchDeleteQueued: React.Dispatch<React.SetStateAction<boolean>>;
  isBatchDeletingQueued: boolean;
  handleBatchDeleteQueued: () => Promise<void>;
  handleLaunchBatchImport: () => void;
  busyItemId: string | null;
  confirmDeleteId: string | null;
  setConfirmDeleteId: React.Dispatch<React.SetStateAction<string | null>>;
  pendingReimportNovelIds: Set<string>;
  busyReimportId: string | null;
  archivedNovelIdSet: Set<string>;
  handleTogglePin: (item: ImportQueueItem) => Promise<void>;
  handleMoveToQueued: (item: ImportQueueItem) => Promise<void>;
  handleAddBookToReimport: (novel: NovelMetadata) => Promise<void>;
  handleArchive: (item: ImportQueueItem, matchedNovel: NovelMetadata | null) => Promise<void>;
  handleUnarchive: (item: ImportQueueItem, matchedNovel: NovelMetadata | null) => Promise<void>;
  handleDelete: (item: ImportQueueItem) => Promise<void>;
  setImporterDraft: React.Dispatch<React.SetStateAction<BookImportDraft | null>>;
  setIsImporterOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsJobsOverviewOpen: React.Dispatch<React.SetStateAction<boolean>>;
  renderAssociatedBatchesSublist: (
    bookKey: string,
    batches: BookBatchAssociation[],
    defaultExpanded?: boolean,
  ) => React.ReactNode;
  onClose: () => void;
  onSelectNovel: (novelId: string) => void;
}

export const QueueStatusListSection: React.FC<QueueStatusListSectionProps> = ({
  isDarkMode,
  isAdmin,
  user,
  subtleBg,
  mutedText,
  activeTab,
  setActiveTab,
  counts,
  syncReady,
  items,
  itemsWithMatch,
  filteredEntries,
  searchQuery,
  isAddFormOpen,
  setIsAddFormOpen,
  selectableImportedEntries,
  selectedImportedEntries,
  selectedImportedIds,
  setSelectedImportedIds,
  toggleSelectImportedId,
  isRefreshingImported,
  handleRefreshImportedQueue,
  importedAssociatedCounts,
  isArchivingAllAssociatedRecords,
  busyArchiveAssociatedId,
  handleArchiveAssociatedRecords,
  inProcessSubTab,
  setInProcessSubTab,
  selectableInProcessEntries,
  selectedInProcessEntries,
  selectedInProcessIds,
  setSelectedInProcessIds,
  toggleSelectInProcessId,
  busyInProcessBatchAction,
  handleBatchPauseInProcess,
  handleBatchResumeInProcess,
  handleBatchMoveInProcessToReimport,
  handleBatchReturnInProcessToQueued,
  confirmDeleteDisableJobId,
  setConfirmDeleteDisableJobId,
  busyDeleteDisableJobId,
  handleDeleteAndDisableJob,
  confirmBatchDeleteDisableInProcess,
  setConfirmBatchDeleteDisableInProcess,
  handleBatchDeleteAndDisableInProcess,
  selectableQueuedEntries,
  selectedQueuedEntries,
  selectedDeletableQueuedEntries,
  selectedImportIds,
  setSelectedImportIds,
  selectTopImportIds,
  toggleSelectImportId,
  confirmBatchDeleteQueued,
  setConfirmBatchDeleteQueued,
  isBatchDeletingQueued,
  handleBatchDeleteQueued,
  handleLaunchBatchImport,
  busyItemId,
  confirmDeleteId,
  setConfirmDeleteId,
  pendingReimportNovelIds,
  busyReimportId,
  archivedNovelIdSet,
  handleTogglePin,
  handleMoveToQueued,
  handleAddBookToReimport,
  handleArchive,
  handleUnarchive,
  handleDelete,
  setImporterDraft,
  setIsImporterOpen,
  setIsJobsOverviewOpen,
  renderAssociatedBatchesSublist,
  onClose,
  onSelectNovel,
}) => {
  return (
    <div className="flex-1 flex flex-col min-h-0">
      {activeTab === 'imported' && (() => {
        const allVisibleImportedSelected =
          selectableImportedEntries.length > 0 &&
          selectedImportedEntries.length === selectableImportedEntries.length;
        const bulkArchiveTargets =
          selectedImportedEntries.length > 0
            ? selectedImportedEntries
            : selectableImportedEntries.length > 0
              ? selectableImportedEntries
              : itemsWithMatch.filter((e) => e.isImported && !e.isArchived);
        return (
          <div
            className={cn(
              'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
              subtleBg,
            )}
          >
            <div className="flex items-center flex-wrap gap-1.5">
              {isAdmin && counts.imported > 0 ? (
                <>
                  <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
                    {selectedImportedEntries.length > 0
                      ? `${selectedImportedEntries.length} selected`
                      : 'Batch select:'}
                  </span>
                  <button
                    type="button"
                    disabled={selectableImportedEntries.length === 0}
                    onClick={() => {
                      if (allVisibleImportedSelected) {
                        setSelectedImportedIds(new Set());
                      } else {
                        setSelectedImportedIds(
                          new Set(selectableImportedEntries.map((e) => e.item.id)),
                        );
                      }
                    }}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-40',
                      allVisibleImportedSelected
                        ? isDarkMode
                          ? 'bg-amber-950/45 border border-amber-700/60 text-amber-200 hover:bg-amber-950/70'
                          : 'bg-[#e6d5b8] border border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                        : isDarkMode
                          ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                          : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                    )}
                  >
                    {allVisibleImportedSelected
                      ? `All Selected (${selectableImportedEntries.length})`
                      : `Select All (${selectableImportedEntries.length})`}
                  </button>
                  {selectedImportedEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedImportedIds(new Set())}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                        mutedText,
                        isDarkMode ? 'hover:bg-white/5' : 'hover:bg-black/5',
                      )}
                    >
                      Clear
                    </button>
                  )}
                  <span className={cn('hidden md:inline-flex items-center gap-1 text-[11px] ml-1', mutedText)}>
                    <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />
                    <span>Keeps active books in library &amp; Imported</span>
                  </span>
                </>
              ) : (
                <span className={cn('inline-flex items-center gap-1.5 text-[11px]', mutedText)}>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                  <span>Completed imports ({counts.imported})</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 ml-auto">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRefreshingImported}
                onClick={() => void handleRefreshImportedQueue()}
                title="Refresh imported queue, library metadata, and page counts from server"
                aria-label="Refresh imported queue and page counts"
                className={cn(
                  'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                  isDarkMode
                    ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                    : 'bg-[#decaa9] border-[#c4a77d] text-[#26211b] hover:bg-[#d5bd95]',
                )}
              >
                <RefreshCw
                  className={cn(
                    'w-3 h-3',
                    isDarkMode ? 'text-amber-400' : 'text-[#7c4d12]',
                    isRefreshingImported && 'animate-spin',
                  )}
                />
                <span>{isRefreshingImported ? 'Refreshing…' : 'Refresh'}</span>
              </Button>
              {isAdmin && counts.imported > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    bulkArchiveTargets.length === 0 ||
                    isArchivingAllAssociatedRecords ||
                    Boolean(busyArchiveAssociatedId)
                  }
                  onClick={() => {
                    void handleArchiveAssociatedRecords(bulkArchiveTargets).then(() => {
                      setSelectedImportedIds(new Set());
                    });
                  }}
                  title="Archive any associated records in Queue, In Process, Reimport, or paused/failed/stopped jobs without archiving active books from the library or Imported list"
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                    selectedImportedEntries.length > 0 || importedAssociatedCounts.total > 0
                      ? isDarkMode
                        ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/55'
                        : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                      : isDarkMode
                        ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                        : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                  )}
                >
                  {isArchivingAllAssociatedRecords ? (
                    <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                  ) : (
                    <Layers className="w-3 h-3 text-amber-500" />
                  )}
                  <span>
                    {isArchivingAllAssociatedRecords
                      ? 'Archiving Records…'
                      : selectedImportedEntries.length > 0
                        ? `Archive Associated Records (${selectedImportedEntries.length} ${selectedImportedEntries.length === 1 ? 'book' : 'books'})`
                        : importedAssociatedCounts.total > 0
                          ? `Archive Associated Records (${importedAssociatedCounts.total})`
                          : 'Archive Associated Records'}
                  </span>
                </Button>
              )}
            </div>
          </div>
        );
      })()}

      {activeTab === 'archived' && counts.archived > 0 && (
        <div
          className={cn(
            'px-5 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0',
            subtleBg,
          )}
        >
          <span className={cn('inline-flex items-center gap-1.5 text-[11px]', mutedText)}>
            <Archive className="w-3.5 h-3.5 shrink-0 text-amber-500" />
            <span>
              Archived books are hidden from the library while preserving all data, reading progress, and notes.
            </span>
          </span>
        </div>
      )}

      {activeTab === 'in_progress' && (
        <>
          {/* In Process Sub-Tab Toolbar */}
          <div
            className={cn(
              'px-3 sm:px-5 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0',
              subtleBg,
            )}
          >
            <div
              role="tablist"
              aria-label="Filter in-process books by status"
              className="flex items-center overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 tabular-nums w-full"
            >
              {(
                [
                  { key: 'all', label: `All (${counts.inProgress})` },
                  { key: 'running', label: `Running (${counts.inProcessRunning})` },
                  { key: 'paused', label: `Paused (${counts.inProcessPaused})` },
                  {
                    key: 'source_not_found',
                    label: `Source Not Found (${counts.inProcessSourceNotFound})`,
                  },
                  {
                    key: 'in_process_error',
                    label: `In-Process Error (${counts.inProcessError})`,
                  },
                ] as const
              ).map((sub) => {
                const active = inProcessSubTab === sub.key;
                return (
                  <button
                    key={sub.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setInProcessSubTab(sub.key);
                      setSelectedInProcessIds(new Set());
                    }}
                    className={cn(
                      'min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1',
                      active
                        ? isDarkMode
                          ? 'bg-[#2a231c] text-[#f5efe6]'
                          : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                        : mutedText,
                    )}
                  >
                    {sub.key === 'running' && counts.inProcessRunning > 0 && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {sub.key === 'source_not_found' && counts.inProcessSourceNotFound > 0 && (
                      <SearchX className="w-3 h-3 text-rose-400 shrink-0" />
                    )}
                    {sub.key === 'in_process_error' && counts.inProcessError > 0 && (
                      <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                    )}
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Admin In Process Batch Selection & Actions Toolbar */}
          {isAdmin && selectableInProcessEntries.length > 0 && (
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
                  {selectedInProcessEntries.length > 0
                    ? `${selectedInProcessEntries.length} selected`
                    : 'Batch select:'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedInProcessIds(
                      new Set(selectableInProcessEntries.map((e) => e.item.id)),
                    )
                  }
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                    isDarkMode
                      ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                      : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
                  )}
                >
                  All ({selectableInProcessEntries.length})
                </button>
                {selectedInProcessEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedInProcessIds(new Set())}
                    className={cn(
                      'px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline',
                      mutedText,
                    )}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex items-center flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    selectedInProcessEntries.length === 0 ||
                    Boolean(busyInProcessBatchAction)
                  }
                  onClick={() => void handleBatchPauseInProcess()}
                  title="Pause selected running or queued in-process books"
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                  )}
                >
                  {busyInProcessBatchAction === 'pause' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Pause className="w-3 h-3" />
                  )}
                  <span>Batch Pause</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={
                    selectedInProcessEntries.length === 0 ||
                    Boolean(busyInProcessBatchAction)
                  }
                  onClick={() => void handleBatchResumeInProcess()}
                  title="Start selected books in a brand-new batch and detach them so prior batch runs can no longer manage them"
                  className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-45"
                >
                  {busyInProcessBatchAction === 'resume' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  <span>Batch Resume (New Batch)</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    selectedInProcessEntries.length === 0 ||
                    Boolean(busyInProcessBatchAction)
                  }
                  onClick={() => void handleBatchMoveInProcessToReimport()}
                  title="Move selected books to the Error category in the Reimport tab"
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                    isDarkMode
                      ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                      : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                  )}
                >
                  {busyInProcessBatchAction === 'reimport' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  <span>Move to Reimport</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    selectedInProcessEntries.length === 0 ||
                    Boolean(busyInProcessBatchAction)
                  }
                  onClick={() => void handleBatchReturnInProcessToQueued()}
                  title="Detach from batches, discard incomplete scratch checkpoints, and return selected books to Queued"
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#352e27] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                  )}
                >
                  {busyInProcessBatchAction === 'queued' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  <span>Return to Queued</span>
                </Button>

                {selectedInProcessEntries.some(
                  (e) =>
                    Boolean(
                      e.activeScratchJob?.jobId ||
                        e.activeBatchEntry?.jobId ||
                        e.failedHistoryRef?.item.jobId,
                    ),
                ) && (
                  confirmBatchDeleteDisableInProcess ? (
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        disabled={Boolean(busyInProcessBatchAction)}
                        onClick={() => void handleBatchDeleteAndDisableInProcess()}
                        className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-700 hover:bg-rose-800 text-white disabled:opacity-45"
                      >
                        {busyInProcessBatchAction === 'delete_disable' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Ban className="w-3 h-3" />
                        )}
                        <span>Confirm Delete &amp; Disable</span>
                      </Button>
                      <button
                        type="button"
                        disabled={Boolean(busyInProcessBatchAction)}
                        onClick={() => setConfirmBatchDeleteDisableInProcess(false)}
                        className={cn(
                          'h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer',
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
                      disabled={
                        selectedInProcessEntries.length === 0 ||
                        Boolean(busyInProcessBatchAction)
                      }
                      onClick={() => setConfirmBatchDeleteDisableInProcess(true)}
                      title="Permanently stop, delete from In Process, mark unresumable, and archive selected jobs"
                      className={cn(
                        'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45',
                        isDarkMode
                          ? 'bg-rose-950/40 border-rose-800/70 text-rose-300 hover:bg-rose-950/70'
                          : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                      )}
                    >
                      <Ban className="w-3 h-3" />
                      <span>Delete &amp; Disable</span>
                    </Button>
                  )
                )}
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === 'queued' && selectableQueuedEntries.length > 0 && (
        <div
          className={cn(
            'px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0',
            subtleBg,
          )}
        >
          <div className="flex items-center flex-wrap gap-1.5">
            <span className={cn('text-[11px] font-medium tabular-nums mr-1', mutedText)}>
              {selectedQueuedEntries.length > 0
                ? `${selectedQueuedEntries.length} selected`
                : 'Batch select:'}
            </span>
            <button
              type="button"
              onClick={() => selectTopImportIds(3)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              Top 3
            </button>
            <button
              type="button"
              onClick={() => selectTopImportIds(5)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              Top 5
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmBatchDeleteQueued(false);
                setSelectedImportIds(
                  new Set(selectableQueuedEntries.map((e) => e.item.id)),
                );
              }}
              className={cn(
                'px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors',
                isDarkMode
                  ? 'bg-[#26201a] text-[#d5ccc0] hover:bg-[#312921]'
                  : 'bg-[#decaa9] border border-[#dfd8cb] text-[#3a332b] hover:bg-[#bca076]',
              )}
            >
              All ({selectableQueuedEntries.length})
            </button>
            {selectedQueuedEntries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setConfirmBatchDeleteQueued(false);
                  setSelectedImportIds(new Set());
                }}
                className={cn('px-1.5 py-0.5 text-[11px] cursor-pointer hover:underline', mutedText)}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
            {selectedDeletableQueuedEntries.length > 0 &&
              (confirmBatchDeleteQueued ? (
                <div className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      'text-[11px] font-medium whitespace-nowrap',
                      isDarkMode ? 'text-rose-300' : 'text-rose-700',
                    )}
                  >
                    Remove {selectedDeletableQueuedEntries.length}?
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBatchDeletingQueued}
                    onClick={() => void handleBatchDeleteQueued()}
                    className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-600 hover:bg-rose-700 text-white"
                  >
                    {isBatchDeletingQueued ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    <span>Confirm</span>
                  </Button>
                  <button
                    type="button"
                    disabled={isBatchDeletingQueued}
                    onClick={() => setConfirmBatchDeleteQueued(false)}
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
                  disabled={isBatchDeletingQueued}
                  onClick={() => setConfirmBatchDeleteQueued(true)}
                  className={cn(
                    'h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                    isDarkMode
                      ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/60'
                      : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                  )}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove ({selectedDeletableQueuedEntries.length})</span>
                </Button>
              ))}
            {isAdmin && (
              <Button
                type="button"
                size="sm"
                onClick={() => handleLaunchBatchImport()}
                className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
              >
                <Layers className="w-3 h-3" />
                <span>
                  {selectedQueuedEntries.length > 0
                    ? `Batch Import (${selectedQueuedEntries.length})`
                    : `Batch Import Top ${Math.min(5, selectableQueuedEntries.length)}`}
                </span>
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
        {!syncReady && items.length === 0 ? (
          <div className={cn('py-14 flex flex-col items-center justify-center gap-2 text-xs', mutedText)}>
            <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
            <span>Loading import queue…</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-12 px-4 text-center max-w-md mx-auto">
            {activeTab === 'archived' ? (
              <Archive className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
            ) : (
              <BookMarked className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
            )}
            <h3 className="font-serif font-bold text-base">
              {activeTab === 'archived'
                ? searchQuery.trim()
                  ? 'No matching archived books'
                  : 'No archived books'
                : activeTab === 'in_progress'
                  ? searchQuery.trim()
                    ? 'No matching in-process books'
                    : 'No books currently in process'
                  : items.length === 0
                    ? 'Your import queue is empty'
                    : searchQuery.trim()
                      ? 'No matching books in this tab'
                      : activeTab === 'imported'
                        ? 'No imported books yet'
                        : 'No queued books remaining'}
            </h3>
            <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
              {activeTab === 'archived'
                ? searchQuery.trim()
                  ? 'Try clearing your search or switching tabs.'
                  : 'Archived books are hidden from the library while keeping all data and reading progress. Archive a book from Imported to see it here and unarchive it anytime.'
                : activeTab === 'in_progress'
                  ? searchQuery.trim()
                    ? 'Try clearing your search or switching tabs.'
                    : 'Books move here automatically while being imported, paused, or awaiting pre-publish review, and move to Imported once published.'
                  : items.length === 0
                    ? 'Keep track of classic works, philosophy, and nonfiction you want to import into the Visual Library next.'
                    : searchQuery.trim()
                      ? 'Try clearing your search or switching tabs.'
                      : activeTab === 'imported'
                        ? 'Books from the queue appear here automatically once they are imported into the library.'
                        : 'All queued books have been started or imported. Add a new book or check In Process and Imported.'}
            </p>
            {((items.length === 0 && activeTab !== 'in_progress' && activeTab !== 'archived') ||
              (activeTab === 'queued' && !searchQuery.trim())) &&
              !isAddFormOpen && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsAddFormOpen(true)}
                  className="mt-4 h-8 px-4 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{items.length === 0 ? 'Add First Book' : 'Add Book'}</span>
                </Button>
              )}
          </div>
        ) : (
          <ul className={cn('divide-y', isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]')}>
            {filteredEntries.map(
              ({
                item,
                matchedNovel,
                isImported,
                isArchived,
                isInProgress,
                isSyntheticInProgress,
                isReimportJob,
                reimportedAt,
                activeScratchJob,
                activeBatchEntry,
                failedHistoryRef,
                inProcessBucket,
                errorCategory,
                retriedWithWebSearch,
                associatedBatches,
              }) => {
                const greatestBooksScore = getGreatestBooksScoreForBook({
                  importedNovelId: matchedNovel?.id ?? item.importedNovelId,
                  title: item.title,
                  author: item.author,
                });
                const safeHref = sanitizeSafeHttpUrl(item.sourceUrl);
                const canModify =
                  !isSyntheticInProgress && canModifyImportQueueItem(item, user);
                const canDelete =
                  !isSyntheticInProgress && canDeleteImportQueueItem(item, user);
                const canArchive =
                  !isSyntheticInProgress && canArchiveImportQueueItem(item, user);
                const isPinned = Boolean(
                  item.pinned && !isImported && !isArchived && !isInProgress,
                );
                const isBusy = busyItemId === item.id;
                const isConfirmingDelete = confirmDeleteId === item.id;
                const isPendingReimport = Boolean(
                  matchedNovel && pendingReimportNovelIds.has(matchedNovel.id),
                );
                const isBusyReimport = Boolean(
                  matchedNovel && busyReimportId === matchedNovel.id,
                );

                const activeJobId =
                  activeScratchJob?.jobId ||
                  activeBatchEntry?.jobId ||
                  failedHistoryRef?.item.jobId ||
                  null;
                const liveProgressPercent =
                  typeof activeScratchJob?.progressPercent === 'number'
                    ? activeScratchJob.progressPercent
                    : typeof activeBatchEntry?.progressPercent === 'number'
                      ? activeBatchEntry.progressPercent
                      : typeof failedHistoryRef?.item.progressPercent === 'number'
                        ? failedHistoryRef.item.progressPercent
                        : null;
                const liveStageLabel =
                  activeScratchJob?.stageLabel ||
                  activeBatchEntry?.stageLabel ||
                  activeBatchEntry?.statusMessage ||
                  failedHistoryRef?.item.statusMessage ||
                  null;
                const liveError =
                  activeScratchJob?.error ||
                  activeBatchEntry?.error ||
                  failedHistoryRef?.item.error ||
                  null;
                const jobStatus = activeScratchJob?.status;
                const batchStatus = activeBatchEntry?.status;
                const isActivelyRunning = inProcessBucket === 'running';
                const isAwaitingReview =
                  jobStatus === 'awaiting_review' || batchStatus === 'awaiting_review';
                const isSourceNotFound = inProcessBucket === 'source_not_found';
                const isInProcessError = inProcessBucket === 'in_process_error';
                const isFailedDraft = isSourceNotFound || isInProcessError;
                const isPausedDraft = !isActivelyRunning && !isFailedDraft && !isAwaitingReview;

                const inProcessStatusLabel = isActivelyRunning
                  ? batchStatus === 'resolving' && !activeScratchJob
                    ? 'Resolving source…'
                    : batchStatus === 'pending' && !activeScratchJob
                      ? 'Queued in batch'
                      : liveProgressPercent !== null && liveProgressPercent > 0
                        ? `Running · ${Math.round(liveProgressPercent)}%`
                        : 'Running'
                  : isAwaitingReview
                    ? liveProgressPercent !== null && liveProgressPercent > 0
                      ? `Awaiting Review · ${Math.round(liveProgressPercent)}%`
                      : 'Awaiting Review'
                    : isSourceNotFound
                      ? 'Source Not Found'
                      : isInProcessError
                        ? 'In-Process Error'
                        : isPausedDraft
                          ? liveProgressPercent !== null && liveProgressPercent > 0
                            ? `Paused · ${Math.round(liveProgressPercent)}%`
                            : 'Paused'
                          : 'In Process';

                const statusColorClass = isArchived
                  ? mutedText
                  : isImported
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : isInProgress
                      ? isFailedDraft
                        ? isDarkMode
                          ? 'text-rose-400'
                          : 'text-rose-700'
                        : isAwaitingReview
                          ? isDarkMode
                            ? 'text-emerald-400'
                            : 'text-emerald-700'
                          : isDarkMode
                            ? 'text-amber-300'
                            : 'text-amber-800'
                      : mutedText;

                const priorityColorClass =
                  item.priority === 'high'
                    ? isDarkMode
                      ? 'text-amber-300 font-semibold'
                      : 'text-amber-800 font-semibold'
                    : mutedText;

                const canBatchSelectQueued =
                  activeTab === 'queued' &&
                  !isImported &&
                  !isArchived &&
                  !isInProgress &&
                  (isAdmin || canDelete);
                const canBatchSelectInProcess =
                  activeTab === 'in_progress' && isInProgress && isAdmin;
                const canBatchSelectImported =
                  activeTab === 'imported' && isImported && !isArchived && isAdmin;
                const showBatchCheckbox =
                  canBatchSelectQueued || canBatchSelectInProcess || canBatchSelectImported;
                const isRowSelected = canBatchSelectQueued
                  ? selectedImportIds.has(item.id)
                  : canBatchSelectInProcess
                    ? selectedInProcessIds.has(item.id)
                    : canBatchSelectImported
                      ? selectedImportedIds.has(item.id)
                      : false;

                return (
                  <li key={item.id} className="py-3.5 flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {showBatchCheckbox && (
                          <input
                            type="checkbox"
                            checked={isRowSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (canBatchSelectQueued) {
                                toggleSelectImportId(item.id, e.shiftKey);
                              } else if (canBatchSelectInProcess) {
                                toggleSelectInProcessId(item.id, e.shiftKey);
                              } else if (canBatchSelectImported) {
                                toggleSelectImportedId(item.id, e.shiftKey);
                              }
                            }}
                            onChange={() => {}}
                            aria-label={`Select ${item.title} for batch actions`}
                            className="mt-1 h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                            <BookPremiseTooltip
                              premise={resolveBookPremise({
                                title: item.title,
                                author: item.author,
                                notes: item.notes,
                                matchedNovel,
                                fallbackDescription:
                                  activeScratchJob?.reviewDraft?.shortOverview ||
                                  activeScratchJob?.reviewDraft?.description ||
                                  matchedNovel?.description,
                              })}
                              isDarkMode={isDarkMode}
                            >
                              <h3 className="font-serif font-bold text-[15px] leading-snug">
                                {item.title}
                              </h3>
                            </BookPremiseTooltip>
                            {item.year && (
                              <span className={cn('text-xs tabular-nums', mutedText)}>
                                {item.year}
                              </span>
                            )}
                          </div>

                          {/* Clean unboxed inline metadata separated by interpuncts */}
                          <p className={cn('text-xs mt-0.5 leading-relaxed tabular-nums', mutedText)}>
                            {isPinned && (
                              <>
                                <span
                                  className={cn(
                                    'font-semibold',
                                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                  )}
                                >
                                  Pinned
                                </span>
                                {' · '}
                              </>
                            )}
                            <span className={isDarkMode ? 'text-[#d5ccc0]' : 'text-[#363029]'}>
                              {item.author}
                            </span>
                            {greatestBooksScore !== null && (
                              <>
                                {' · '}
                                <span
                                  className={cn(
                                    'font-semibold',
                                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                  )}
                                  title="Greatest Books of All Time score (0–100)"
                                >
                                  Greatest Books {greatestBooksScore}
                                </span>
                              </>
                            )}
                            {item.genre && (
                              <>
                                {' · '}
                                <span>{item.genre}</span>
                              </>
                            )}
                            {!isSyntheticInProgress && !item.id.startsWith('archived_lib_') && (
                              <>
                                {' · '}
                                <span className={priorityColorClass}>
                                  {PRIORITY_LABELS[item.priority]}
                                </span>
                              </>
                            )}
                            {isReimportJob && (
                              <>
                                {' · '}
                                <span
                                  className={cn(
                                    'font-medium',
                                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                  )}
                                >
                                  Reimport
                                </span>
                              </>
                            )}
                            {' · '}
                            <span className={cn('font-medium', statusColorClass)}>
                              {isArchived
                                ? 'Archived'
                                : isImported
                                  ? reimportedAt
                                    ? 'Reimported'
                                    : 'Imported'
                                  : isInProgress
                                    ? inProcessStatusLabel
                                    : 'Queued'}
                            </span>
                            {!item.id.startsWith('archived_lib_') && (
                              <>
                                {' · '}
                                <span>
                                  {reimportedAt
                                    ? `Reimported ${formatAddedDate(Date.parse(reimportedAt) || item.createdAt)}`
                                    : isSyntheticInProgress
                                      ? `Started ${formatAddedDate(item.createdAt)}`
                                      : `Added ${formatAddedDate(item.createdAt)}`}
                                </span>
                              </>
                            )}
                            {item.localOnly && (
                              <>
                                {' · '}
                                <span>Local only</span>
                              </>
                            )}
                          </p>

                          {isInProgress && (liveStageLabel || liveError || retriedWithWebSearch || (liveProgressPercent !== null && liveProgressPercent > 0)) && (
                            <div className="mt-1.5 space-y-1">
                              {(liveStageLabel || liveError) && (
                                <p
                                  className={cn(
                                    'text-[11px] leading-snug line-clamp-2',
                                    liveError && isFailedDraft
                                      ? isDarkMode
                                        ? 'text-rose-300'
                                        : 'text-rose-700'
                                      : mutedText,
                                  )}
                                >
                                  {liveError && isFailedDraft ? liveError : liveStageLabel}
                                </p>
                              )}
                              {retriedWithWebSearch && (
                                <p
                                  className={cn(
                                    'inline-flex items-center gap-1 text-[11px]',
                                    isDarkMode ? 'text-sky-300' : 'text-sky-700',
                                  )}
                                >
                                  <Globe className="w-3 h-3 shrink-0" />
                                  <span>Automatically retried with Google Search grounding</span>
                                </p>
                              )}
                              {liveProgressPercent !== null && liveProgressPercent > 0 && (
                                <div
                                  className={cn(
                                    'h-1 w-full max-w-sm rounded-full overflow-hidden',
                                    isDarkMode ? 'bg-[#2a241e]' : 'bg-[#e6dfd2]',
                                  )}
                                >
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-all duration-300',
                                      isFailedDraft
                                        ? 'bg-rose-500'
                                        : isAwaitingReview
                                          ? 'bg-emerald-500'
                                          : 'bg-amber-500',
                                    )}
                                    style={{
                                      width: `${Math.max(2, Math.min(100, Math.round(liveProgressPercent)))}%`,
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {(() => {
                            const cleanedNote = cleanImportQueueNote(item.notes);
                            if (!cleanedNote) return null;
                            return (
                              <p
                                className={cn(
                                  'text-xs mt-1.5 leading-relaxed line-clamp-2',
                                  isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                                )}
                              >
                                {cleanedNote}
                              </p>
                            );
                          })()}

                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cn(
                                'inline-flex items-center gap-1 text-[11px] mt-1.5 underline-offset-4 hover:underline',
                                isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                              )}
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-md">{safeHref}</span>
                            </a>
                          )}

                          {renderAssociatedBatchesSublist(
                            `queue_${item.id}`,
                            associatedBatches,
                            isInProgress,
                          )}
                        </div>
                      </div>

                      {/* Row Actions */}
                      <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                        {matchedNovel && !isArchived && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onClose();
                              onSelectNovel(matchedNovel.id);
                            }}
                            className={cn(
                              'h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                              isDarkMode
                                ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60'
                                : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100',
                            )}
                          >
                            <span>Open in Library</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </Button>
                        )}

                        {!isImported && !isArchived && !isInProgress && canModify && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(item)}
                            disabled={isBusy}
                            aria-pressed={isPinned}
                            title={
                              isPinned
                                ? 'Pinned to beginning of queue — click to unpin'
                                : 'Pin to beginning of queue'
                            }
                            aria-label={
                              isPinned
                                ? `Unpin ${item.title} from top of queue`
                                : `Pin ${item.title} to beginning of queue`
                            }
                            className={cn(
                              'p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-40',
                              isPinned
                                ? isDarkMode
                                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-300 hover:bg-amber-500/25'
                                  : 'bg-[#d5bb90] border-amber-300 text-amber-800 hover:bg-amber-100'
                                : isDarkMode
                                  ? 'border-transparent text-[#9c9284] hover:text-amber-300 hover:bg-white/5'
                                  : 'border-transparent text-[#665e53] hover:text-amber-800 hover:bg-black/5',
                            )}
                          >
                            <Pin
                              className={cn(
                                'w-3.5 h-3.5',
                                isPinned && 'fill-current',
                              )}
                            />
                          </button>
                        )}

                        {isInProgress && isAdmin && (
                          <>
                            {activeJobId && !isSourceNotFound ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  setImporterDraft({
                                    jobId: activeJobId,
                                    novelId: activeScratchJob?.novelId,
                                    isReimport: isReimportJob || undefined,
                                    title: item.title,
                                    author: item.author,
                                    year: item.year,
                                    queueItemId: isSyntheticInProgress ? undefined : item.id,
                                    autoEnableWebSearch:
                                      errorCategory === 'source_not_found' || undefined,
                                  });
                                  setIsImporterOpen(true);
                                }}
                                className={cn(
                                  'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer text-white',
                                  isAwaitingReview
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : 'bg-[#8b7355] hover:bg-[#735e44]',
                                )}
                              >
                                {isActivelyRunning ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Cloud className="w-3 h-3" />
                                )}
                                <span>
                                  {isAwaitingReview
                                    ? 'Review & Publish'
                                    : isPausedDraft || isFailedDraft
                                      ? 'Resume Import'
                                      : 'Open Importer'}
                                </span>
                              </Button>
                            ) : isSourceNotFound ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  const cleanedQueueNote = cleanImportQueueNote(item.notes);
                                  const preservedPremise =
                                    (isMeaningfulImportQueueNote(cleanedQueueNote)
                                      ? cleanedQueueNote
                                      : undefined) ??
                                    lookupGreatestBooksListPremise(item.title, item.author);
                                  setImporterDraft({
                                    novelId:
                                      activeScratchJob?.novelId ||
                                      activeBatchEntry?.item.novelId ||
                                      failedHistoryRef?.item.novelId,
                                    isReimport: isReimportJob || undefined,
                                    title: item.title,
                                    author: item.author,
                                    year: item.year,
                                    sourceUrl: item.sourceUrl || activeBatchEntry?.item.sourceUrl,
                                    wikidataId: item.wikidataId,
                                    openLibraryWorkId: item.openLibraryWorkId,
                                    shortOverview: preservedPremise,
                                    queueItemId: isSyntheticInProgress
                                      ? activeBatchEntry?.queueItemId ||
                                        activeBatchEntry?.item.queueItemId ||
                                        failedHistoryRef?.item.queueItemId
                                      : item.id,
                                    autoEnableWebSearch: true,
                                  });
                                  setIsImporterOpen(true);
                                }}
                                title="Open in Importer with Google Search grounding automatically enabled"
                                className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-amber-600 hover:bg-amber-700 text-white"
                              >
                                <Globe className="w-3 h-3" />
                                <span>Search w/ Grounding</span>
                              </Button>
                            ) : activeBatchEntry ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => setIsJobsOverviewOpen(true)}
                                className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                              >
                                <Server className="w-3 h-3" />
                                <span>Live View</span>
                              </Button>
                            ) : !isSyntheticInProgress ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  const cleanedQueueNote = cleanImportQueueNote(item.notes);
                                  const preservedPremise =
                                    (isMeaningfulImportQueueNote(cleanedQueueNote)
                                      ? cleanedQueueNote
                                      : undefined) ??
                                    lookupGreatestBooksListPremise(item.title, item.author);
                                  setImporterDraft({
                                    title: item.title,
                                    author: item.author,
                                    year: item.year,
                                    sourceUrl: item.sourceUrl,
                                    wikidataId: item.wikidataId,
                                    openLibraryWorkId: item.openLibraryWorkId,
                                    shortOverview: preservedPremise,
                                    queueItemId: item.id,
                                  });
                                  setIsImporterOpen(true);
                                }}
                                className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                              >
                                <Cloud className="w-3 h-3" />
                                <span>Import Now</span>
                              </Button>
                            ) : null}

                            {!isSyntheticInProgress &&
                              !activeScratchJob &&
                              !activeBatchEntry &&
                              !failedHistoryRef && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => void handleMoveToQueued(item)}
                                  title="Move back to Queued tab"
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                  )}
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3 h-3" />
                                  )}
                                  <span>Move to Queued</span>
                                </Button>
                              )}

                            {(() => {
                              const targetJobId =
                                activeScratchJob?.jobId ||
                                activeBatchEntry?.jobId ||
                                failedHistoryRef?.item.jobId ||
                                '';
                              if (!targetJobId) return null;
                              const isConfirmingDisable =
                                confirmDeleteDisableJobId === targetJobId;
                              const isBusyDisable =
                                busyDeleteDisableJobId === targetJobId ||
                                busyInProcessBatchAction === 'delete_disable';
                              return isConfirmingDisable ? (
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={isBusyDisable}
                                    onClick={() =>
                                      void handleDeleteAndDisableJob(targetJobId, item.title)
                                    }
                                    className="h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer bg-rose-700 hover:bg-rose-800 text-white"
                                  >
                                    {isBusyDisable ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Ban className="w-3 h-3" />
                                    )}
                                    <span>Confirm</span>
                                  </Button>
                                  <button
                                    type="button"
                                    disabled={isBusyDisable}
                                    onClick={() => setConfirmDeleteDisableJobId(null)}
                                    className={cn(
                                      'h-7 px-1.5 rounded-md text-[11px] font-medium cursor-pointer',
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
                                  disabled={isBusyDisable || isBusy}
                                  onClick={() => setConfirmDeleteDisableJobId(targetJobId)}
                                  title="Permanently stop this job, mark it unresumable, and remove it from In Process"
                                  aria-label={`Delete and disable ${item.title}`}
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-rose-950/35 border-rose-800/60 text-rose-300 hover:bg-rose-950/65'
                                      : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100',
                                  )}
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Delete &amp; Disable</span>
                                </Button>
                              );
                            })()}
                          </>
                        )}

                        {!isImported && !isArchived && !isInProgress && isAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              const cleanedQueueNote = cleanImportQueueNote(item.notes);
                              const preservedPremise =
                                (isMeaningfulImportQueueNote(cleanedQueueNote)
                                  ? cleanedQueueNote
                                  : undefined) ??
                                lookupGreatestBooksListPremise(item.title, item.author);
                              setImporterDraft({
                                title: item.title,
                                author: item.author,
                                year: item.year,
                                sourceUrl: item.sourceUrl,
                                wikidataId: item.wikidataId,
                                openLibraryWorkId: item.openLibraryWorkId,
                                shortOverview: preservedPremise,
                                queueItemId: item.id,
                              });
                              setIsImporterOpen(true);
                            }}
                            title="Analyze cost and import directly to S3 + Firebase"
                            className="h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer bg-[#8b7355] hover:bg-[#735e44] text-white"
                          >
                            <Cloud className="w-3 h-3" />
                            <span>Import Now</span>
                          </Button>
                        )}

                        {activeTab === 'imported' || activeTab === 'archived' ? (
                          <>
                            {activeTab === 'imported' && isAdmin && matchedNovel && (
                              isPendingReimport ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setActiveTab('reimport')}
                                  title="Already in Reimport Queue — open Reimport tab"
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-amber-950/30 border-amber-700/50 text-amber-300 hover:bg-amber-950/50'
                                      : 'bg-[#d5bb90] border-amber-300 text-amber-800 hover:bg-amber-100',
                                  )}
                                >
                                  <Check className="w-3 h-3" />
                                  <span>In Reimport</span>
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusyReimport}
                                  onClick={() => void handleAddBookToReimport(matchedNovel)}
                                  title="Add to Reimport Queue"
                                  aria-label={`Add ${item.title} to reimport queue`}
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#26211b] hover:bg-[#e6d7be]',
                                  )}
                                >
                                  {isBusyReimport ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                                  ) : (
                                    <RefreshCw className="w-3 h-3 text-amber-500" />
                                  )}
                                  <span>Add to Reimport</span>
                                </Button>
                              )
                            )}

                            {activeTab === 'imported' && isAdmin && (() => {
                              const assocCount =
                                importedAssociatedCounts.byItemId.get(item.id) || 0;
                              const isBusyAssoc =
                                busyArchiveAssociatedId === item.id ||
                                isArchivingAllAssociatedRecords;
                              return (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusyAssoc || isBusy}
                                  onClick={() =>
                                    void handleArchiveAssociatedRecords(
                                      [{ item, matchedNovel }],
                                      { itemId: item.id, title: item.title },
                                    )
                                  }
                                  title="Archive any associated records in Queue, In Process, Reimport, or paused/failed/stopped jobs (keeps active book in library and Imported list)"
                                  aria-label={`Archive associated queue and job records for ${item.title}`}
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                    assocCount > 0
                                      ? isDarkMode
                                        ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/55'
                                        : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]'
                                      : isDarkMode
                                        ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                        : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                  )}
                                >
                                  {busyArchiveAssociatedId === item.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                                  ) : (
                                    <Layers className="w-3 h-3 text-amber-500" />
                                  )}
                                  <span>
                                    {assocCount > 0
                                      ? `Archive Records (${assocCount})`
                                      : 'Archive Records'}
                                  </span>
                                </Button>
                              );
                            })()}

                            {((matchedNovel ||
                              (item.importedNovelId &&
                                archivedNovelIdSet.has(item.importedNovelId)))
                              ? isAdmin
                              : canArchive) && (
                              isArchived ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => void handleUnarchive(item, matchedNovel)}
                                  title="Unarchive book and restore it to the library"
                                  aria-label={`Unarchive ${item.title}`}
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-amber-950/35 border-amber-700/50 text-amber-200 hover:bg-amber-950/60'
                                      : 'bg-[#e6d5b8] border-[#c4a77d] text-[#2b1a0c] hover:bg-[#dec7a1]',
                                  )}
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <ArchiveRestore className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  )}
                                  <span>Unarchive</span>
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => void handleArchive(item, matchedNovel)}
                                  title="Archive book (hides from library while keeping all data and progress)"
                                  aria-label={`Archive ${item.title}`}
                                  className={cn(
                                    'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                    isDarkMode
                                      ? 'bg-[#1f1b17] border-[#342d26] text-[#c4b9ab] hover:bg-[#2a241e] hover:text-[#ece6dd]'
                                      : 'bg-[#decaa9] border-[#d9d2c5] text-[#524b42] hover:bg-[#e6d7be] hover:text-[#241910]',
                                  )}
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Archive className="w-3 h-3" />
                                  )}
                                  <span>Archive</span>
                                </Button>
                              )
                            )}
                          </>
                        ) : (
                          canDelete && !isActivelyRunning && (
                            isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  disabled={isBusy}
                                  className="h-7 px-2 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap cursor-pointer"
                                >
                                  {isBusy ? 'Removing…' : 'Remove'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className={cn(
                                    'h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer',
                                    mutedText,
                                  )}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                disabled={isBusy}
                                title="Remove from queue"
                                aria-label={`Remove ${item.title} from queue`}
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
