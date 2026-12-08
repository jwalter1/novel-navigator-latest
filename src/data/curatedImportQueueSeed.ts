import {
  GREATEST_BOOKS_MASTER_CATALOG,
  type GreatestBooksCatalogEntry,
} from './greatestBooksCatalog';

export type CuratedImportQueueSeedEntry = GreatestBooksCatalogEntry;

/**
 * Bump this version key whenever a new curated batch is added so browsers
 * apply the new entries at most once without resurrecting deleted items.
 */
export const CURATED_IMPORT_QUEUE_SEED_VERSION = 'top20_2026_12_v1';

/**
 * Initial top-20 seed derived directly from the ranked master catalog.
 */
export const CURATED_IMPORT_QUEUE_SEED: CuratedImportQueueSeedEntry[] =
  GREATEST_BOOKS_MASTER_CATALOG.slice(0, 20);
