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
import { deduplicateBookCandidates } from '../lib/bookSearchDedupe';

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

/**
 * Searches the curated master catalog (Greatest Books + Hugo/Nebula) by title, author,
 * genre, or year for instant zero-latency matches inside the Import Queue "Add Book" picker.
 */
export function searchCuratedCatalogEntries(
  query: string,
  limit: number = 12,
): GreatestBooksCatalogEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const safeLimit = Math.max(1, Math.floor(limit));

  const scored = GREATEST_BOOKS_MASTER_CATALOG.map((entry) => {
    const titleLower = entry.title.toLowerCase();
    const authorLower = entry.author.toLowerCase();
    const genreLower = (entry.genre || '').toLowerCase();
    let relevance = 0;
    if (titleLower === q) relevance = 100;
    else if (titleLower.startsWith(q)) relevance = 85;
    else if (titleLower.includes(q)) relevance = 70;
    else if (authorLower.startsWith(q)) relevance = 60;
    else if (authorLower.includes(q)) relevance = 50;
    else if (genreLower.includes(q)) relevance = 30;
    if (relevance === 0) return null;
    const gb = lookupGreatestBooksEntry({ title: entry.title, author: entry.author });
    return { entry, relevance, score: gb.score ?? -1 };
  })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (b.relevance !== a.relevance) return b.relevance - a.relevance;
      return b.score - a.score;
    });

  const deduped = deduplicateBookCandidates(
    scored.map((s) => ({ ...s.entry, isCurated: true })),
    { query: q, maxResults: safeLimit },
  );
  return deduped;
}

