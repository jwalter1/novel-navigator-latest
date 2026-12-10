import type { GreatestBooksCatalogEntry } from './greatestBooksCatalog';

export type CuratedImportQueueSeedEntry = GreatestBooksCatalogEntry;

/**
 * Bump this version key whenever a new curated batch is added so browsers
 * apply the new entries at most once without resurrecting deleted items.
 */
export const CURATED_IMPORT_QUEUE_SEED_VERSION = 'top20_2026_12_v1';

/**
 * Initial top-20 seed hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const CURATED_IMPORT_QUEUE_SEED: CuratedImportQueueSeedEntry[] = [];

/**
 * Versioned one-time additions requested explicitly for the shared import queue.
 */
export const REQUESTED_IMPORT_QUEUE_ADDITIONS_VERSION = 'requested_2026_12_hugo_nebula_and_classics_v1';

/** Queue document IDs explicitly removed by the user that must never be re-seeded and should be purged from Firestore. */
export const REMOVED_IMPORT_QUEUE_IDS: string[] = [
  'iq_pg_33283_calculus_made_easy',
];

/**
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const REQUESTED_IMPORT_QUEUE_ADDITIONS: CuratedImportQueueSeedEntry[] = [];
