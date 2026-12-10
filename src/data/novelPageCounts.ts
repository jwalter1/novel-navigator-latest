export interface NovelPageCountInfo {
  abridged?: number;
  unabridged?: number;
  total: number;
  abridgedHash?: string;
  unabridgedHash?: string;
  abridgedBookPages?: number;
  unabridgedBookPages?: number;
}

/**
 * Hydrated dynamically at runtime from S3 (`catalog-data/core-catalog.json.gz`).
 */
export const NOVEL_PAGE_COUNTS: Record<string, NovelPageCountInfo> = {};

export function getNovelDefaultTotalPages(novelId: string, version: string = 'unabridged'): number {
  const item = NOVEL_PAGE_COUNTS[novelId];
  if (!item) return 0;
  if (version && item[version as 'abridged' | 'unabridged']) {
    return item[version as 'abridged' | 'unabridged']!;
  }
  return item.unabridged || item.total;
}

export function getNovelExpectedStructureHash(novelId: string, version: string = 'unabridged'): string | undefined {
  const item = NOVEL_PAGE_COUNTS[novelId];
  if (!item) return undefined;
  if (version === 'abridged') {
    return item.abridgedHash || item.unabridgedHash;
  }
  return item.unabridgedHash || item.abridgedHash;
}

export function getNovelBookPageCount(novelId: string, version: string = 'unabridged'): number {
  const item = NOVEL_PAGE_COUNTS[novelId];
  if (!item) return 0;
  if (version === 'abridged') {
    return item.abridgedBookPages ?? item.unabridgedBookPages ?? 0;
  }
  return item.unabridgedBookPages ?? item.abridgedBookPages ?? 0;
}
