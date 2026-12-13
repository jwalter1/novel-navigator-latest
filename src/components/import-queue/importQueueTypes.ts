import type { NovelMetadata } from '../../types';
import type {
  ImportQueueItem,
  ImportQueuePriority,
} from '../../services/importQueueService';
import type {
  ClientImportJobSnapshot,
  HeadlessBatchHistoryEntryDto,
  HeadlessBatchItemStateDto,
  HeadlessErrorCategory,
  HeadlessWorkerStateDto,
  ReimportQueueEntryDto,
} from '../../services/importService';
import type { BatchImportMode } from '../../lib/batchImportUtils';

export const PRIORITY_LABELS: Record<ImportQueuePriority, string> = {
  high: 'High priority',
  normal: 'Normal',
  low: 'Low priority',
};

export function formatAddedDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

export function formatShortDateTime(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatShortBatchId(batchId: string): string {
  if (!batchId) return 'batch';
  return batchId.length > 18 ? `${batchId.slice(0, 14)}…` : batchId;
}

export type ImportQueueTab =
  | 'queued'
  | 'in_progress'
  | 'reimport'
  | 'imported'
  | 'archived'
  | 'author'
  | 'list';

export type InProcessSubTab =
  | 'all'
  | 'running'
  | 'paused'
  | 'source_not_found'
  | 'in_process_error';

export type InProcessBucket = 'running' | 'paused' | 'source_not_found' | 'in_process_error';

export type ReimportSeverityFilter = 'all' | 'error' | 'critical' | 'high' | 'short' | 'standard';

export interface BookBatchAssociation {
  batchId: string;
  mode: BatchImportMode;
  batchStatus: HeadlessWorkerStateDto['status'];
  itemId: string;
  jobId?: string;
  itemStatus: HeadlessBatchItemStateDto['status'];
  statusMessage: string;
  progressPercent: number;
  actualCostUsd: number;
  completedChapters?: number;
  totalChapters?: number;
  error: string | null;
  errorCategory?: HeadlessErrorCategory | null;
  retriedWithWebSearch?: boolean;
  supersededByBatchId?: string | null;
  detachedReason?: string | null;
  startedAt: number;
  updatedAt: number;
  isCurrentBatch: boolean;
}

export interface BookPickerCandidate {
  key: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  priority: ImportQueuePriority;
  sourceUrl?: string;
  notes?: string;
  greatestBooksScore: number | null;
  isCurated: boolean;
}

export interface FailedHistoryRef {
  batchId: string;
  item: HeadlessBatchHistoryEntryDto['items'][number];
}

export interface QueueEntryMatch {
  item: ImportQueueItem;
  matchedNovel: NovelMetadata | null;
  isImported: boolean;
  isArchived: boolean;
  isMovedToReimport: boolean;
  isInProgress: boolean;
  isSyntheticInProgress: boolean;
  isReimportJob: boolean;
  reimportedAt: string | null;
  activeScratchJob: ClientImportJobSnapshot | null;
  activeBatchEntry: HeadlessBatchItemStateDto | null;
  failedHistoryRef: FailedHistoryRef | null;
  inProcessBucket: InProcessBucket | null;
  errorCategory: HeadlessErrorCategory | null;
  retriedWithWebSearch: boolean;
  associatedBatches: BookBatchAssociation[];
}

export interface ReimportEntryView {
  entry: ReimportQueueEntryDto;
  novel: NovelMetadata | null;
  displayTitle: string;
  displayAuthor: string;
  displayYear?: string;
  score: number | null;
  associatedBatches: BookBatchAssociation[];
}

export interface QueueCounts {
  queued: number;
  inProgress: number;
  activelyRunning: number;
  inProcessRunning: number;
  inProcessPaused: number;
  inProcessSourceNotFound: number;
  inProcessError: number;
  pinned: number;
  reimport: number;
  imported: number;
  archived: number;
}
