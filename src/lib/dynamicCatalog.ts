import type { NovelMetadata } from '../types.ts';
import { NOVEL_PAGE_COUNTS, type NovelPageCountInfo } from '../data/novelPageCounts.ts';
import { NOVEL_SHORT_OVERVIEWS } from '../data/novelShortOverviews.ts';
import { GREATEST_BOOKS_SCORES } from '../data/greatestBooksScores.ts';
import { GREATEST_AUTHORS_SCORES } from '../data/greatestAuthorsScores.ts';
import { NOVEL_THEMES } from '../data/thematicBackgrounds.ts';
import { registerCorePostHydrateHook } from './catalogHydration.ts';

export interface ImportedCatalogRecord {
  id: string;
  metadata: NovelMetadata;
  shortOverview?: string;
  pageCounts?: NovelPageCountInfo;
  themeBackgroundKeys?: string[];
  storageMode: 's3' | 'firestore';
  /** Version stamp appended as ?v= on S3 fetches for multi-instance cache freshness */
  dataVersion?: string;
  /** Optional canonical Greatest Books rank score (1-100) for library sorting */
  greatestBooksScore?: number;
  /** Optional Greatest Authors rank score (1-100) for group-by-author sorting */
  greatestAuthorScore?: number;
  characterCount?: number;
  chapterCount?: number;
  abridgedChapterCount?: number;
  wordCount?: number;
  importedByUid?: string;
  createdAt?: string;
  updatedAt: string;
}

const dynamicCatalogMap = new Map<string, ImportedCatalogRecord>();
const listeners = new Set<() => void>();
let dynamicCatalogVersion = 0;

function normalizeAuthorScoreKey(author: string): string {
  return author
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function notifyListeners() {
  dynamicCatalogVersion += 1;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function getDynamicCatalogVersion(): number {
  return dynamicCatalogVersion;
}

function applyRecordToRuntimeTables(record: ImportedCatalogRecord): void {
  const id = record.metadata.id;
  if (record.pageCounts && typeof record.pageCounts.total === 'number' && record.pageCounts.total > 0) {
    const existing = NOVEL_PAGE_COUNTS[id];
    NOVEL_PAGE_COUNTS[id] = {
      ...(existing
        ? {
            abridgedBookPages: existing.abridgedBookPages,
            unabridgedBookPages: existing.unabridgedBookPages,
            abridgedHash: existing.abridgedHash,
            unabridgedHash: existing.unabridgedHash,
          }
        : {}),
      ...record.pageCounts,
    };
  }
  if (record.shortOverview && record.shortOverview.trim()) {
    NOVEL_SHORT_OVERVIEWS[id] = record.shortOverview.trim();
  }
  if (
    typeof record.greatestBooksScore === 'number' &&
    record.greatestBooksScore >= 1 &&
    record.greatestBooksScore <= 100
  ) {
    GREATEST_BOOKS_SCORES[id] = Math.round(record.greatestBooksScore);
  }
  if (
    typeof record.greatestAuthorScore === 'number' &&
    record.greatestAuthorScore >= 1 &&
    record.greatestAuthorScore <= 100 &&
    record.metadata.author
  ) {
    const authorKey = normalizeAuthorScoreKey(record.metadata.author);
    if (authorKey && !Object.prototype.hasOwnProperty.call(GREATEST_AUTHORS_SCORES, authorKey)) {
      GREATEST_AUTHORS_SCORES[authorKey] = Math.round(record.greatestAuthorScore);
    }
  }
  const coverUrl = record.metadata.coverImage || `/images/covers/${id}.jpg`;
  if (!NOVEL_THEMES[id]) {
    const map: Record<string, string> = { default: coverUrl };
    if (Array.isArray(record.themeBackgroundKeys)) {
      for (const key of record.themeBackgroundKeys) {
        if (typeof key === 'string' && key.trim()) {
          map[key.trim()] = coverUrl;
        }
      }
    }
    NOVEL_THEMES[id] = map;
  }
}

export function registerDynamicCatalogRecord(record: ImportedCatalogRecord): void {
  if (!record?.id || !record?.metadata?.id) return;
  const id = record.metadata.id;
  dynamicCatalogMap.set(id, record);
  applyRecordToRuntimeTables(record);
  notifyListeners();
}

export function registerDynamicCatalogRecords(records: ImportedCatalogRecord[]): void {
  let changed = false;
  for (const record of records) {
    if (!record?.id || !record?.metadata?.id) continue;
    const id = record.metadata.id;
    dynamicCatalogMap.set(id, record);
    applyRecordToRuntimeTables(record);
    changed = true;
  }
  if (changed) {
    notifyListeners();
  }
}

export function unregisterDynamicCatalogRecord(novelId: string): void {
  if (!novelId) return;
  if (dynamicCatalogMap.delete(novelId)) {
    notifyListeners();
  }
}

export function getDynamicCatalogRecord(novelId: string): ImportedCatalogRecord | undefined {
  if (!novelId) return undefined;
  return dynamicCatalogMap.get(novelId);
}

export function getDynamicNovelMetadata(novelId: string): NovelMetadata | undefined {
  if (!novelId) return undefined;
  return dynamicCatalogMap.get(novelId)?.metadata;
}

export function getAllDynamicCatalogRecords(): ImportedCatalogRecord[] {
  return Array.from(dynamicCatalogMap.values());
}

export function subscribeDynamicCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

registerCorePostHydrateHook(() => {
  for (const record of dynamicCatalogMap.values()) {
    applyRecordToRuntimeTables(record);
  }
});
