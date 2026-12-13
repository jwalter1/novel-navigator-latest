import type { Novel, NovelMetadata } from '../types';

export interface ImportedCatalogItemLike {
  metadata?: NovelMetadata | null;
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
        coverImage: meta.coverImage || prev.coverImage,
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

    const isDuplicateTitle = combined.some(
      (c) => c.title.toLowerCase() === title.toLowerCase(),
    );
    if (!isDuplicateTitle) {
      combined.push(meta);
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
): NovelMetadata[] {
  return archivedNovelIdSet.size === 0
    ? allMetadata
    : allMetadata.filter((m) => !archivedNovelIdSet.has(m.id));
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

