import crypto from "crypto";
import type { S3Client } from "@aws-sdk/client-s3";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";
import {
  bulkUpsertImportedNovelsInNeon,
  deleteImportedNovelFromNeon,
  isImportNeonReady,
  listImportedNovelsFromNeon,
  markImportQueueMatchingBookImportedInNeon,
  upsertImportedNovelInNeon,
  withPostgresDistributedLock,
} from "../src/db/importStore.ts";
import type { NovelMetadata } from "../src/types.ts";
import {
  createAsyncWriteLock,
  readS3JsonObject,
  writeS3JsonObject,
} from "./s3JsonStore.ts";

export const CATALOG_MANIFEST_S3_KEY = "metadata/imported_catalog_manifest.json";
export const CATALOG_MANIFEST_TTL_MS = 5 * 60_000;

export interface ImportedCatalogManifestNeonStore {
  isImportNeonReady: () => boolean;
  listImportedNovelsFromNeon: () => Promise<ImportedCatalogRecord[]>;
  upsertImportedNovelInNeon: (record: ImportedCatalogRecord) => Promise<unknown>;
  bulkUpsertImportedNovelsInNeon: (records: ImportedCatalogRecord[]) => Promise<unknown>;
  deleteImportedNovelFromNeon: (novelId: string) => Promise<unknown>;
  markImportQueueMatchingBookImportedInNeon: (params: {
    novelId: string;
    title?: string;
    author?: string;
  }) => Promise<unknown>;
}

const DEFAULT_NEON_STORE: ImportedCatalogManifestNeonStore = {
  isImportNeonReady,
  listImportedNovelsFromNeon,
  upsertImportedNovelInNeon,
  bulkUpsertImportedNovelsInNeon,
  deleteImportedNovelFromNeon,
  markImportQueueMatchingBookImportedInNeon,
};

export interface ImportedCatalogManifestDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  neonStore?: ImportedCatalogManifestNeonStore;
}

export interface CatalogManifestPayload {
  version: number;
  updatedAt: string;
  records: ImportedCatalogRecord[];
}

export interface CatalogManifestCache {
  payload: CatalogManifestPayload;
  jsonBuffer: Buffer;
  etag: string;
  expiresAt: number;
}

let catalogManifestCache: CatalogManifestCache | null = null;
let neonCatalogMigratedFromS3 = false;
const catalogManifestLock = createAsyncWriteLock();

export function invalidateServerCatalogManifestCache(): void {
  catalogManifestCache = null;
}

export function resetCatalogManifestStateForTests(): void {
  catalogManifestCache = null;
  neonCatalogMigratedFromS3 = false;
  catalogManifestLock.resetForTests();
}

export function buildCatalogManifestCacheEntry(
  records: ImportedCatalogRecord[],
  version: number,
  updatedAt?: string,
): CatalogManifestCache {
  const latestUpdatedAt =
    updatedAt ||
    records.reduce(
      (max, rec) => (rec.updatedAt && rec.updatedAt > max ? rec.updatedAt : max),
      "",
    ) ||
    new Date().toISOString();
  const payload: CatalogManifestPayload = {
    version,
    updatedAt: latestUpdatedAt,
    records,
  };
  const jsonBuffer = Buffer.from(JSON.stringify(payload), "utf8");
  const etag = `"${crypto.createHash("sha1").update(jsonBuffer).digest("hex").slice(0, 20)}"`;
  return {
    payload,
    jsonBuffer,
    etag,
    expiresAt: Date.now() + CATALOG_MANIFEST_TTL_MS,
  };
}

export async function loadCatalogManifestFromS3(
  deps: ImportedCatalogManifestDeps,
  forceRefresh = false,
): Promise<CatalogManifestCache> {
  if (!forceRefresh && catalogManifestCache && catalogManifestCache.expiresAt > Date.now()) {
    return catalogManifestCache;
  }

  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  const neon = deps.neonStore || DEFAULT_NEON_STORE;

  if (neon.isImportNeonReady()) {
    try {
      const neonRecords = await neon.listImportedNovelsFromNeon();
      if (neonRecords.length > 0 || neonCatalogMigratedFromS3 || !client || !bucket) {
        neonCatalogMigratedFromS3 = true;
        const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
        catalogManifestCache = buildCatalogManifestCacheEntry(neonRecords, nextVersion);
        return catalogManifestCache;
      }
    } catch (err: any) {
      console.warn(
        "[CatalogManifest] Failed to read imported_novels from Neon:",
        err?.message || err,
      );
    }
  }

  let payload: CatalogManifestPayload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    records: [],
  };

  if (client && bucket) {
    try {
      const parsed = await readS3JsonObject<CatalogManifestPayload>(
        client,
        bucket,
        CATALOG_MANIFEST_S3_KEY,
      );
      if (parsed && Array.isArray(parsed.records)) {
        payload = {
          version: typeof parsed.version === "number" ? parsed.version : 1,
          updatedAt:
            typeof parsed.updatedAt === "string"
              ? parsed.updatedAt
              : new Date().toISOString(),
          records: parsed.records,
        };
        if (neon.isImportNeonReady() && payload.records.length > 0) {
          await neon.bulkUpsertImportedNovelsInNeon(payload.records).catch((err) => {
            console.warn(
              "[CatalogManifest] One-time S3->Neon backfill warning:",
              err?.message || err,
            );
          });
        }
      }
      if (neon.isImportNeonReady()) {
        neonCatalogMigratedFromS3 = true;
      }
    } catch (err: any) {
      console.warn("[CatalogManifest] Failed to read S3 manifest:", err?.message || err);
    }
  }

  catalogManifestCache = buildCatalogManifestCacheEntry(
    payload.records,
    payload.version,
    payload.updatedAt,
  );
  return catalogManifestCache;
}

export function withCatalogManifestWriteLock<T>(
  fn: () => Promise<T>,
  useDistributedLock = false,
): Promise<T> {
  return catalogManifestLock.withLock(() =>
    useDistributedLock ? withPostgresDistributedLock("catalog_manifest_write", fn) : fn(),
  );
}

export async function upsertCatalogManifestRecord(
  deps: ImportedCatalogManifestDeps,
  record: ImportedCatalogRecord,
): Promise<boolean> {
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const neon = deps.neonStore || DEFAULT_NEON_STORE;
    if (neon.isImportNeonReady()) {
      await neon.upsertImportedNovelInNeon(record);
      neonCatalogMigratedFromS3 = true;
      void neon.markImportQueueMatchingBookImportedInNeon({
        novelId: record.id,
        title: record.metadata?.title,
        author: record.metadata?.author,
      }).catch(() => {});
      const allRecords = await neon.listImportedNovelsFromNeon();
      const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
      catalogManifestCache = buildCatalogManifestCacheEntry(allRecords, nextVersion);
      return true;
    }

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return false;

    const current = await loadCatalogManifestFromS3(deps, true);
    const filtered = current.payload.records.filter((r) => r.id !== record.id);
    const nextRecords = [record, ...filtered];
    const nextPayload: CatalogManifestPayload = {
      version: current.payload.version + 1,
      updatedAt: new Date().toISOString(),
      records: nextRecords,
    };
    await writeS3JsonObject(client, bucket, CATALOG_MANIFEST_S3_KEY, nextPayload);
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextPayload.records,
      nextPayload.version,
      nextPayload.updatedAt,
    );
    return true;
  }, useDistLock);
}

export async function removeCatalogManifestRecord(
  deps: ImportedCatalogManifestDeps,
  novelId: string,
): Promise<boolean> {
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const neon = deps.neonStore || DEFAULT_NEON_STORE;
    if (neon.isImportNeonReady()) {
      await neon.deleteImportedNovelFromNeon(novelId);
      const allRecords = await neon.listImportedNovelsFromNeon();
      const nextVersion = (catalogManifestCache?.payload.version || 0) + 1;
      catalogManifestCache = buildCatalogManifestCacheEntry(allRecords, nextVersion);
      return true;
    }

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return false;

    const current = await loadCatalogManifestFromS3(deps, true);
    const nextRecords = current.payload.records.filter((r) => r.id !== novelId);
    const nextPayload: CatalogManifestPayload = {
      version: current.payload.version + 1,
      updatedAt: new Date().toISOString(),
      records: nextRecords,
    };
    await writeS3JsonObject(client, bucket, CATALOG_MANIFEST_S3_KEY, nextPayload);
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextPayload.records,
      nextPayload.version,
      nextPayload.updatedAt,
    );
    return true;
  }, useDistLock);
}

export async function loadImportedCatalogNovelsFromS3(
  deps: ImportedCatalogManifestDeps,
  forceRefresh = true,
): Promise<NovelMetadata[]> {
  const manifest = await loadCatalogManifestFromS3(deps, forceRefresh);
  return manifest.payload.records
    .map((r) => r?.metadata)
    .filter((m): m is NovelMetadata => Boolean(m && m.id));
}

export async function loadImportedCatalogRecordsFromS3(
  deps: ImportedCatalogManifestDeps,
  forceRefresh = true,
): Promise<CatalogManifestPayload["records"]> {
  const manifest = await loadCatalogManifestFromS3(deps, forceRefresh);
  return Array.isArray(manifest.payload.records) ? manifest.payload.records : [];
}

async function persistPatchedCatalogRecords(
  deps: ImportedCatalogManifestDeps,
  current: CatalogManifestCache,
  nextRecords: ImportedCatalogRecord[],
  changedRecords: ImportedCatalogRecord[],
): Promise<void> {
  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  if (neon.isImportNeonReady()) {
    await neon.bulkUpsertImportedNovelsInNeon(changedRecords);
    catalogManifestCache = buildCatalogManifestCacheEntry(
      nextRecords,
      current.payload.version + 1,
    );
    return;
  }
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!client || !bucket) return;
  const nextPayload: CatalogManifestPayload = {
    version: current.payload.version + 1,
    updatedAt: new Date().toISOString(),
    records: nextRecords,
  };
  await writeS3JsonObject(client, bucket, CATALOG_MANIFEST_S3_KEY, nextPayload);
  catalogManifestCache = buildCatalogManifestCacheEntry(
    nextPayload.records,
    nextPayload.version,
    nextPayload.updatedAt,
  );
}

export async function patchImportedCatalogManifestTranslators(
  deps: ImportedCatalogManifestDeps,
  translatorsByNovelId: Map<string, string>,
): Promise<number> {
  if (translatorsByNovelId.size === 0) return 0;

  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const current = await loadCatalogManifestFromS3(deps, true);
    const changed: ImportedCatalogRecord[] = [];
    const nextRecords = current.payload.records.map((record) => {
      const nextTranslator = translatorsByNovelId.get(record.id);
      if (!nextTranslator || record.metadata?.translatedBy === nextTranslator) {
        return record;
      }
      const updated: ImportedCatalogRecord = {
        ...record,
        metadata: {
          ...record.metadata,
          translatedBy: nextTranslator,
        },
        updatedAt: new Date().toISOString(),
      };
      changed.push(updated);
      return updated;
    });

    if (changed.length === 0) return 0;
    await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
    return changed.length;
  }, useDistLock);
}

export async function patchImportedCatalogManifestOriginalPageLengths(
  deps: ImportedCatalogManifestDeps,
  pageLengthsByNovelId: Map<string, number>,
): Promise<number> {
  if (pageLengthsByNovelId.size === 0) return 0;

  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const current = await loadCatalogManifestFromS3(deps, true);
    const changed: ImportedCatalogRecord[] = [];
    const nextRecords = current.payload.records.map((record) => {
      const nextLength = pageLengthsByNovelId.get(record.id);
      if (!nextLength || record.metadata?.originalPageLength === nextLength) {
        return record;
      }
      const updated: ImportedCatalogRecord = {
        ...record,
        metadata: {
          ...record.metadata,
          originalPageLength: nextLength,
        },
        updatedAt: new Date().toISOString(),
      };
      changed.push(updated);
      return updated;
    });

    if (changed.length === 0) return 0;
    await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
    return changed.length;
  }, useDistLock);
}

export async function patchImportedCatalogManifestWorkAuthorityIds(
  deps: ImportedCatalogManifestDeps,
  authorityIdsByNovelId: Map<string, WorkAuthorityIds>,
): Promise<number> {
  if (authorityIdsByNovelId.size === 0) return 0;

  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const current = await loadCatalogManifestFromS3(deps, true);
    const changed: ImportedCatalogRecord[] = [];
    const nextRecords = current.payload.records.map((record) => {
      const incoming = authorityIdsByNovelId.get(record.id);
      if (!incoming) return record;

      const nextWikidataId =
        normalizeWikidataId(incoming.wikidataId) ??
        normalizeWikidataId(record.metadata?.wikidataId);
      const nextOpenLibraryWorkId =
        normalizeOpenLibraryWorkId(incoming.openLibraryWorkId) ??
        normalizeOpenLibraryWorkId(record.metadata?.openLibraryWorkId);

      const wikiChanged = Boolean(
        nextWikidataId && nextWikidataId !== record.metadata?.wikidataId,
      );
      const olChanged = Boolean(
        nextOpenLibraryWorkId &&
          nextOpenLibraryWorkId !== record.metadata?.openLibraryWorkId,
      );
      if (!wikiChanged && !olChanged) {
        return record;
      }

      const updated: ImportedCatalogRecord = {
        ...record,
        metadata: {
          ...record.metadata,
          ...(nextWikidataId ? { wikidataId: nextWikidataId } : {}),
          ...(nextOpenLibraryWorkId
            ? { openLibraryWorkId: nextOpenLibraryWorkId }
            : {}),
        },
        updatedAt: new Date().toISOString(),
      };
      changed.push(updated);
      return updated;
    });

    if (changed.length === 0) return 0;
    await persistPatchedCatalogRecords(deps, current, nextRecords, changed);
    return changed.length;
  }, useDistLock);
}

export interface BookBasicMetadataPatch {
  title?: string;
  author?: string;
  year?: string;
  description?: string;
  shortOverview?: string | null;
}

export async function patchImportedCatalogManifestBasicMetadata(
  deps: ImportedCatalogManifestDeps,
  novelId: string,
  patch: BookBasicMetadataPatch,
): Promise<{ updated: boolean; record?: ImportedCatalogRecord }> {
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withCatalogManifestWriteLock(async () => {
    const current = await loadCatalogManifestFromS3(deps, true);
    let updatedRecord: ImportedCatalogRecord | undefined;

    const nextRecords = current.payload.records.map((record) => {
      if (record.id !== novelId) return record;

      const nextMetadata: NovelMetadata = {
        ...record.metadata,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.author !== undefined ? { author: patch.author } : {}),
        ...(patch.year !== undefined ? { year: patch.year } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
      };

      const nextRecord: ImportedCatalogRecord = {
        ...record,
        metadata: nextMetadata,
        updatedAt: new Date().toISOString(),
      };

      if (patch.shortOverview !== undefined) {
        if (patch.shortOverview && patch.shortOverview.trim()) {
          nextRecord.shortOverview = patch.shortOverview.trim();
        } else {
          delete nextRecord.shortOverview;
        }
      }

      updatedRecord = nextRecord;
      return nextRecord;
    });

    if (!updatedRecord) {
      return { updated: false };
    }

    await persistPatchedCatalogRecords(deps, current, nextRecords, [updatedRecord]);
    return { updated: true, record: updatedRecord };
  }, useDistLock);
}

