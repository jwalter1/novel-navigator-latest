import { NovelMetadata } from '../types';
import { lookupGreatestBooksEntry } from './greatestBooksScores';
import { lookupGreatestBooksListPremise } from './greatestBooksListPremises';
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from './novelShortOverviews';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  ImportQueueItem,
  normalizeBookComparisonKey,
} from '../services/importQueueService';

export type GreatestBooksListCategory =
  | 'all-time'
  | 'awards'
  | 'genre-era'
  | 'nonfiction'
  | 'world';

export const GREATEST_BOOKS_LIST_CATEGORY_LABELS: Record<
  GreatestBooksListCategory,
  string
> = {
  'all-time': 'All-Time Canon',
  awards: 'Awards & Prizes',
  'genre-era': 'Genre & Era',
  nonfiction: 'Nonfiction & Ideas',
  world: 'World & Regional',
};

export interface GreatestBookListEntry {
  rank: number;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  notes?: string;
}

export interface GreatestBooksListDefinition {
  id: string;
  name: string;
  curator: string;
  category: GreatestBooksListCategory;
  description: string;
  books: GreatestBookListEntry[];
}

export type ListBookStatus = 'imported' | 'queued' | 'not_imported';

export interface UnifiedListBook {
  key: string;
  rank: number;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  notes?: string;
  listNote?: string;
  status: ListBookStatus;
  greatestBooksScore: number | null;
  matchedNovel?: NovelMetadata | null;
  matchedQueueItem?: ImportQueueItem | null;
}

export interface GreatestBooksListDirectoryEntry {
  list: GreatestBooksListDefinition;
  totalCount: number;
  importedCount: number;
  queuedCount: number;
  notImportedCount: number;
  completionPercent: number;
}

/**
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const GREATEST_BOOKS_LISTS: GreatestBooksListDefinition[] = [];

export function resolveGreatestBooksListEntries(params: {
  list: GreatestBooksListDefinition;
  novels: NovelMetadata[];
  queueItems: ImportQueueItem[];
}): {
  notImported: UnifiedListBook[];
  queued: UnifiedListBook[];
  imported: UnifiedListBook[];
  all: UnifiedListBook[];
} {
  const { list, novels, queueItems } = params;
  const activeQueueItems = queueItems.filter((item) => item.status !== 'archived');

  const all: UnifiedListBook[] = list.books.map((entry) => {
    const matchedNovel = findMatchingLibraryNovel(entry.title, entry.author, novels);
    const matchedQueueItem = matchedNovel
      ? null
      : findDuplicateQueueItem(entry.title, entry.author, activeQueueItems);

    const status: ListBookStatus = matchedNovel
      ? 'imported'
      : matchedQueueItem
        ? 'queued'
        : 'not_imported';

    const scoreLookup = lookupGreatestBooksEntry({
      id: matchedNovel?.id,
      title: entry.title,
      author: entry.author,
    });

    const key = `${list.id}:${entry.rank}:${normalizeBookComparisonKey(entry.title)}:${normalizeBookComparisonKey(entry.author)}`;

    const cleanedQueueNote = cleanImportQueueNote(matchedQueueItem?.notes);
    const novelOverview =
      matchedNovel && matchedNovel.id !== 'hugo-and-nebula-masters'
        ? getQuickBookOverview(matchedNovel.id, matchedNovel.description)
        : undefined;
    const curatedPremise = lookupGreatestBooksListPremise(entry.title, entry.author);
    const cleanedEntryNote = cleanImportQueueNote(entry.notes);

    const resolvedPremise =
      (isMeaningfulImportQueueNote(cleanedQueueNote) ? cleanedQueueNote : undefined) ??
      (novelOverview || undefined) ??
      curatedPremise ??
      (isMeaningfulImportQueueNote(cleanedEntryNote) ? cleanedEntryNote : undefined) ??
      (cleanedEntryNote || undefined);

    const normalizedListNote = cleanedEntryNote
      ? cleanedEntryNote.replace(/\.+$/, '').trim()
      : undefined;
    const listNote =
      normalizedListNote && normalizedListNote !== resolvedPremise?.replace(/\.+$/, '').trim()
        ? normalizedListNote
        : undefined;

    return {
      key,
      rank: entry.rank,
      title: entry.title,
      author: entry.author,
      year: entry.year,
      genre: entry.genre,
      notes: resolvedPremise,
      ...(listNote ? { listNote } : {}),
      status,
      greatestBooksScore: scoreLookup.score,
      matchedNovel,
      matchedQueueItem,
    };
  });

  const notImported = all.filter((b) => b.status === 'not_imported');
  const queued = all.filter((b) => b.status === 'queued');
  const imported = all.filter((b) => b.status === 'imported');

  return { notImported, queued, imported, all };
}

export function buildGreatestBooksListDirectory(
  novels: NovelMetadata[],
  queueItems: ImportQueueItem[],
): GreatestBooksListDirectoryEntry[] {
  return GREATEST_BOOKS_LISTS.map((list) => {
    const resolved = resolveGreatestBooksListEntries({ list, novels, queueItems });
    const totalCount = resolved.all.length;
    const importedCount = resolved.imported.length;
    const queuedCount = resolved.queued.length;
    const notImportedCount = resolved.notImported.length;
    const completionPercent =
      totalCount > 0 ? Math.round((importedCount / totalCount) * 100) : 0;

    return {
      list,
      totalCount,
      importedCount,
      queuedCount,
      notImportedCount,
      completionPercent,
    };
  });
}
