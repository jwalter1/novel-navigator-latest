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
