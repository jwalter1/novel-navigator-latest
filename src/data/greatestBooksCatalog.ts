import type { ImportQueuePriority } from '../services/importQueueService';

export interface GreatestBooksCatalogEntry {
  id: string;
  title: string;
  author: string;
  year: string;
  genre: string;
  priority: ImportQueuePriority;
  sourceUrl?: string;
  notes?: string;
}

/**
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const GREATEST_BOOKS_MASTER_CATALOG: GreatestBooksCatalogEntry[] = [];
