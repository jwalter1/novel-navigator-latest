import { NovelMetadata } from '../types';
import { lookupGreatestBooksEntry } from '../data/greatestBooksScores';
import {
  GREATEST_BOOKS_MASTER_CATALOG,
  type GreatestBooksCatalogEntry,
} from '../data/greatestBooksCatalog';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  getImportQueueDeletedFilters,
  type ImportQueueItem,
} from './importQueueService';

/**
 * Computes the next ranked batch of Greatest Books not yet in the library or import queue.
 * Kept in a separate module imported only by the lazy-loaded ImportQueueModal so the
 * master reference catalog is never downloaded on the landing page.
 */
export function getNextGreatestBooksCandidates(
  novels: NovelMetadata[],
  existingItems: ImportQueueItem[],
  count: number = 20,
): { nextBatch: GreatestBooksCatalogEntry[]; totalRemaining: number } {
  const safeCount = Math.max(1, Math.floor(count));
  const { deletedIds, deletedBooks, makeBookKey } = getImportQueueDeletedFilters();
  const eligible = GREATEST_BOOKS_MASTER_CATALOG.filter((entry) => {
    if (deletedIds.has(entry.id) || deletedBooks.has(makeBookKey(entry.title, entry.author))) {
      return false;
    }
    if (findMatchingLibraryNovel(entry.title, entry.author, novels)) {
      return false;
    }
    if (findDuplicateQueueItem(entry.title, entry.author, existingItems)) {
      return false;
    }
    return true;
  }).sort((a, b) => {
    const aGb = lookupGreatestBooksEntry({ title: a.title, author: a.author });
    const bGb = lookupGreatestBooksEntry({ title: b.title, author: b.author });
    if (aGb.score !== null && bGb.score === null) return -1;
    if (aGb.score === null && bGb.score !== null) return 1;
    if (aGb.score !== null && bGb.score !== null) {
      if (aGb.score !== bGb.score) return bGb.score - aGb.score;
      if (aGb.rank !== bGb.rank) return aGb.rank - bGb.rank;
    }
    return 0;
  });

  return {
    nextBatch: eligible.slice(0, safeCount),
    totalRemaining: eligible.length,
  };
}
