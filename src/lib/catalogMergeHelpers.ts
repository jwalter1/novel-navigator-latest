import type { Novel, NovelMetadata } from '../types';
import { getNovelSourceType } from './novelSource';

export interface ImportedCatalogItemLike {
  metadata?: NovelMetadata | null;
}

function extractCoverVersionTimestamp(url?: string): number {
  if (!url || typeof url !== 'string') return 0;
  const match = url.match(/[?&]v=(\d+)/);
  return match ? Number(match[1]) || 0 : 0;
}

function stripCoverQuery(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  const idx = url.indexOf('?');
  return idx >= 0 ? url.slice(0, idx) : url;
}

function pickPreferredCoverImage(incoming?: string, existing?: string): string {
  if (!incoming) return existing || '';
  if (!existing) return incoming;
  if (stripCoverQuery(incoming) === stripCoverQuery(existing)) {
    const incomingVer = extractCoverVersionTimestamp(incoming);
    const existingVer = extractCoverVersionTimestamp(existing);
    if (existingVer > incomingVer) {
      return existing;
    }
  }
  return incoming;
}

/**
 * Merges static/core catalog metadata with S3 imported manifest records.
 * Reimported records override static metadata by ID while preserving fallback fields
 * (coverImage, translatedBy, originalPageLength, authority IDs, ratings) when omitted;
 * brand-new imported books append unless a case-insensitive duplicate title already exists.
 */
export function mergeCatalogMetadata(
  baseMetadata: readonly NovelMetadata[],
  importedList: readonly ImportedCatalogItemLike[],
): NovelMetadata[] {
  const combined = [...baseMetadata];
  importedList.forEach((item) => {
    const meta = item?.metadata;
    const id = meta?.id || '';
    const title = meta?.title || '';
    if (!id || !meta) return;

    const existingByIdIdx = combined.findIndex((c) => c.id === id);
    if (existingByIdIdx !== -1) {
      const prev = combined[existingByIdIdx];
      combined[existingByIdIdx] = {
        ...prev,
        ...meta,
        coverImage: pickPreferredCoverImage(meta.coverImage, prev.coverImage),
        translatedBy: meta.translatedBy || prev.translatedBy,
        originalPageLength: meta.originalPageLength ?? prev.originalPageLength,
        wikidataId: meta.wikidataId || prev.wikidataId,
        openLibraryWorkId: meta.openLibraryWorkId || prev.openLibraryWorkId,
        wikipediaUrl: meta.wikipediaUrl || prev.wikipediaUrl,
        goodreadsRating: meta.goodreadsRating ?? prev.goodreadsRating,
        goodreadsUrl: meta.goodreadsUrl || prev.goodreadsUrl,
      };
      return;
    }

    const existingByTitleIdx = combined.findIndex(
      (c) =>
        c.title.toLowerCase() === title.toLowerCase() &&
        (!c.author ||
          !meta.author ||
          c.author.trim().toLowerCase() === meta.author.trim().toLowerCase()),
    );
    if (existingByTitleIdx === -1) {
      combined.push(meta);
      return;
    }

    // If a newer imported record (with a different slug ID, e.g. `in-search-of-lost-time`
    // replacing legacy `lost-time`) has a strictly newer `importedAt`, let it supersede
    // the older entry instead of silently dropping the new import.
    const prev = combined[existingByTitleIdx];
    const incomingTs = meta.importedAt ? Date.parse(meta.importedAt) : 0;
    const existingTs = prev.importedAt ? Date.parse(prev.importedAt) : 0;
    if (Number.isFinite(incomingTs) && incomingTs > (Number.isFinite(existingTs) ? existingTs : 0)) {
      combined[existingByTitleIdx] = {
        ...prev,
        ...meta,
        coverImage: pickPreferredCoverImage(meta.coverImage, prev.coverImage),
        translatedBy: meta.translatedBy || prev.translatedBy,
        originalPageLength: meta.originalPageLength ?? prev.originalPageLength,
        wikidataId: meta.wikidataId || prev.wikidataId,
        openLibraryWorkId: meta.openLibraryWorkId || prev.openLibraryWorkId,
        wikipediaUrl: meta.wikipediaUrl || prev.wikipediaUrl,
        goodreadsRating: meta.goodreadsRating ?? prev.goodreadsRating,
        goodreadsUrl: meta.goodreadsUrl || prev.goodreadsUrl,
      };
    }
  });
  return combined;
}

/**
 * Updates the coverImage URL for a target novel inside an immutable metadata list.
 */
export function applyCoverUpdateToMetadataList(
  list: readonly NovelMetadata[],
  targetNovelId: string,
  versionedCoverUrl: string,
): NovelMetadata[] {
  if (!targetNovelId || !versionedCoverUrl) return [...list];
  return list.map((m) =>
    m.id === targetNovelId ? { ...m, coverImage: versionedCoverUrl } : m,
  );
}

/**
 * Updates the coverImage URL on an active Novel object if its ID matches targetNovelId.
 */
export function applyCoverUpdateToNovel(
  novel: Novel | null,
  targetNovelId: string,
  versionedCoverUrl: string,
): Novel | null {
  if (!novel || !targetNovelId || !versionedCoverUrl) return novel;
  if (novel.metadata.id !== targetNovelId) return novel;
  return {
    ...novel,
    metadata: { ...novel.metadata, coverImage: versionedCoverUrl },
  };
}

export function mergeHydratedBaseMetadata(
  prev: readonly NovelMetadata[],
  base: readonly NovelMetadata[],
): NovelMetadata[] {
  if (prev.length === 0) return [...base];
  const baseIds = new Set(base.map((m) => m.id));
  const extras = prev.filter((m) => !baseIds.has(m.id));
  return extras.length > 0 ? [...base, ...extras] : [...base];
}

export function filterVisibleLibraryMetadata(
  allMetadata: NovelMetadata[],
  archivedNovelIdSet: ReadonlySet<string>,
  allowAdaptations = true,
): NovelMetadata[] {
  if (archivedNovelIdSet.size === 0 && allowAdaptations) {
    return allMetadata;
  }
  return allMetadata.filter((m) => {
    if (archivedNovelIdSet.has(m.id)) return false;
    if (!allowAdaptations && getNovelSourceType(m) === 'adaptation') return false;
    return true;
  });
}

export function resolveActiveTitleMetadata(
  selectedNovelId: string | null,
  novel: Novel | null,
  allMetadata: readonly NovelMetadata[],
  staticMetadata: readonly NovelMetadata[] = [],
): NovelMetadata | null {
  if (!selectedNovelId) return novel?.metadata ?? null;
  const catalogMeta =
    allMetadata.find((m) => m.id === selectedNovelId) ||
    staticMetadata.find((m) => m.id === selectedNovelId) ||
    null;
  if (novel?.metadata?.id === selectedNovelId) {
    return catalogMeta ? { ...novel.metadata, ...catalogMeta } : novel.metadata;
  }
  return catalogMeta;
}

export function extractUniqueGenresFromMetadata(
  raw: string | string[] | undefined,
): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    for (const part of item.split(/\s*[,;·•|/]\s*/)) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

