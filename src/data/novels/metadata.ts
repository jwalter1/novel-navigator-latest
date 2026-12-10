import type { NovelMetadata } from '../../types.ts';

/**
 * Hydrated dynamically at runtime from S3 (`catalog-data/core-catalog.json.gz`)
 * via `/api/catalog/core` (browser) and `server/catalogStore.ts` (server).
 */
export const NOVELS_METADATA: NovelMetadata[] = [];
