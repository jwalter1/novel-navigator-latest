import { auth, getLegacyFirestoreForMigration } from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';
import { BookVersion, Novel } from '../types';
import {
  getDynamicCatalogRecord,
  type ImportedCatalogRecord,
  registerDynamicCatalogRecord,
  registerDynamicCatalogRecords,
  unregisterDynamicCatalogRecord,
} from '../lib/dynamicCatalog';

function normalizeImportedRecord(raw: any): ImportedCatalogRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const meta = raw.metadata;
  if (!meta || typeof meta !== 'object' || typeof meta.id !== 'string' || !meta.id.trim()) {
    return null;
  }
  const id = String(raw.id || meta.id).trim();
  const storageMode: 's3' | 'firestore' = 's3';
  return {
    id,
    metadata: {
      ...meta,
      id,
      title: String(meta.title || id),
      author: String(meta.author || 'Unknown Author'),
      ...(typeof meta.translatedBy === 'string' && meta.translatedBy.trim()
        ? { translatedBy: meta.translatedBy.trim().slice(0, 160) }
        : {}),
      ...(typeof meta.originalPageLength === 'number' &&
      Number.isFinite(meta.originalPageLength) &&
      meta.originalPageLength > 0
        ? { originalPageLength: Math.round(meta.originalPageLength) }
        : {}),
      year: String(meta.year || ''),
      description: String(meta.description || ''),
      coverImage: String(meta.coverImage || ''),
      accentColor: String(meta.accentColor || '#5c4d3c'),
      available: meta.available !== false,
    },
    ...(typeof raw.shortOverview === 'string' && raw.shortOverview.trim()
      ? { shortOverview: raw.shortOverview.trim() }
      : {}),
    ...(raw.pageCounts && typeof raw.pageCounts === 'object'
      ? { pageCounts: raw.pageCounts }
      : {}),
    storageMode,
    ...(typeof raw.dataVersion === 'string' && raw.dataVersion.trim()
      ? { dataVersion: raw.dataVersion.trim() }
      : {}),
    ...(typeof raw.greatestBooksScore === 'number'
      ? { greatestBooksScore: raw.greatestBooksScore }
      : {}),
    ...(typeof raw.greatestAuthorScore === 'number'
      ? { greatestAuthorScore: raw.greatestAuthorScore }
      : {}),
    ...(typeof raw.characterCount === 'number' ? { characterCount: raw.characterCount } : {}),
    ...(typeof raw.chapterCount === 'number' ? { chapterCount: raw.chapterCount } : {}),
    ...(typeof raw.abridgedChapterCount === 'number'
      ? { abridgedChapterCount: raw.abridgedChapterCount }
      : {}),
    ...(typeof raw.wordCount === 'number' ? { wordCount: raw.wordCount } : {}),
    ...(typeof raw.importedByUid === 'string' ? { importedByUid: raw.importedByUid } : {}),
    ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

const IMPORTED_NOVELS_NEON_MIGRATED_KEY = 'visual_library_imported_novels_neon_migrated_v1';
const ADMIN_EMAIL = 'jwalter1@gmail.com';
let legacyNovelMigrationInFlight: Promise<number> | null = null;

function isVerifiedAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(user && user.email === ADMIN_EMAIL && user.emailVerified === true);
}

/**
 * One-time automatic migration: if signed in as the verified admin and not yet run
 * in this browser, lazily reads any legacy Firestore `imported_novels` docs and merges
 * them into Neon via POST /api/catalog/imported/migrate.
 */
async function migrateLegacyFirestoreImportedNovelsOnce(
  existingNeonIds: Set<string>,
): Promise<number> {
  if (typeof localStorage === 'undefined') return 0;
  if (localStorage.getItem(IMPORTED_NOVELS_NEON_MIGRATED_KEY) === '1') return 0;
  if (!isVerifiedAdmin()) return 0;
  if (legacyNovelMigrationInFlight) return legacyNovelMigrationInFlight;

  legacyNovelMigrationInFlight = (async () => {
    try {
      const { db, fs } = await getLegacyFirestoreForMigration();
      const snap = await fs.getDocs(
        fs.query(
          fs.collection(db, 'imported_novels'),
          fs.where('storageMode', 'in', ['s3', 'firestore']),
          fs.limit(500),
        ),
      );
      const legacyRecords = snap.docs
        .map((d) => normalizeImportedRecord({ id: d.id, ...d.data() }))
        .filter((r): r is ImportedCatalogRecord => Boolean(r));

      const missingOrNewer = legacyRecords.filter((r) => !existingNeonIds.has(r.id));
      let migratedCount = 0;
      if (missingOrNewer.length > 0) {
        const res = await apiFetch('/api/catalog/imported/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ records: missingOrNewer }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          migratedCount = Number(data?.migratedCount || 0);
          localStorage.setItem(IMPORTED_NOVELS_NEON_MIGRATED_KEY, '1');
        }
      } else {
        localStorage.setItem(IMPORTED_NOVELS_NEON_MIGRATED_KEY, '1');
      }
      return migratedCount;
    } catch (err) {
      console.warn('[NovelService] One-time Firestore -> Neon catalog migration skipped:', err);
      return 0;
    } finally {
      legacyNovelMigrationInFlight = null;
    }
  })();

  return legacyNovelMigrationInFlight;
}

/**
 * Persists a compact S3-backed catalog record to Neon (`imported_novels`)
 * and immediately registers it in the local runtime catalog.
 */
export async function saveImportedCatalogRecord(
  record: ImportedCatalogRecord,
): Promise<void> {
  registerDynamicCatalogRecord(record);

  const novelId = record.metadata.id;
  const nowIso = new Date().toISOString();
  const currentUid = auth.currentUser?.uid;

  const payload: Record<string, unknown> = {
    id: novelId,
    metadata: {
      ...record.metadata,
      id: novelId,
      title: String(record.metadata.title || novelId).slice(0, 240),
      author: String(record.metadata.author || 'Unknown Author').slice(0, 180),
      ...(typeof record.metadata.translatedBy === 'string' && record.metadata.translatedBy.trim()
        ? { translatedBy: record.metadata.translatedBy.trim().slice(0, 160) }
        : {}),
      ...(typeof record.metadata.originalPageLength === 'number' &&
      Number.isFinite(record.metadata.originalPageLength) &&
      record.metadata.originalPageLength > 0
        ? { originalPageLength: Math.round(record.metadata.originalPageLength) }
        : {}),
      year: String(record.metadata.year || '').slice(0, 40),
      description: String(record.metadata.description || '').slice(0, 2000),
      coverImage: String(record.metadata.coverImage || '').slice(0, 600),
      accentColor: String(record.metadata.accentColor || '#5c4d3c').slice(0, 40),
    },
    storageMode: 's3',
    updatedAt: record.updatedAt || nowIso,
    createdAt: record.createdAt || nowIso,
  };

  if (record.shortOverview) {
    payload.shortOverview = record.shortOverview.slice(0, 300);
  }
  if (record.pageCounts && typeof record.pageCounts.total === 'number') {
    payload.pageCounts = record.pageCounts;
  }
  if (record.dataVersion) {
    payload.dataVersion = String(record.dataVersion).slice(0, 64);
  }
  if (
    typeof record.greatestBooksScore === 'number' &&
    record.greatestBooksScore >= 1 &&
    record.greatestBooksScore <= 100
  ) {
    payload.greatestBooksScore = Math.round(record.greatestBooksScore);
  }
  if (
    typeof record.greatestAuthorScore === 'number' &&
    record.greatestAuthorScore >= 1 &&
    record.greatestAuthorScore <= 100
  ) {
    payload.greatestAuthorScore = Math.round(record.greatestAuthorScore);
  }
  if (typeof record.characterCount === 'number') {
    payload.characterCount = record.characterCount;
  }
  if (typeof record.chapterCount === 'number') {
    payload.chapterCount = record.chapterCount;
  }
  if (typeof record.abridgedChapterCount === 'number') {
    payload.abridgedChapterCount = record.abridgedChapterCount;
  }
  if (typeof record.wordCount === 'number') {
    payload.wordCount = record.wordCount;
  }
  if (currentUid) {
    payload.importedByUid = currentUid;
  }

  try {
    const res = await apiFetch('/api/catalog/imported', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record: payload }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Failed to save imported catalog record (${res.status})`);
    }
  } catch (error) {
    console.error('[NovelService] Failed to save imported catalog record to Neon:', error);
    throw error;
  }
}

/**
 * Persists a novel's full characters + chapters JSON directly to S3
 * (`novel-data/${novelId}/characters.json.gz` and `unabridged.json.gz`) and
 * registers the catalog record in Neon with `storageMode: 's3'`.
 */
export async function saveImportedNovel(novel: Novel): Promise<void> {
  const novelId = novel.metadata.id;
  const res = await apiFetch(`/api/books/${encodeURIComponent(novelId)}/import-json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      metadata: novel.metadata,
      characters: novel.characters,
      chapters: novel.chapters,
    }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new Error(errData?.error || `Failed to save book JSON to S3 (${res.status})`);
  }
}

/**
 * Loads an imported novel's characters and chapters from the S3-backed
 * `/api/novels/:novelId/data-bundle` endpoint.
 */
export async function loadImportedNovel(
  novelId: string,
  version: BookVersion = 'unabridged',
): Promise<Novel | null> {
  try {
    const res = await fetch(
      `/api/novels/${encodeURIComponent(novelId)}/data-bundle?version=${encodeURIComponent(version)}`,
    );
    if (!res.ok) return null;
    const bundle = await res.json().catch(() => null);
    if (!bundle || !bundle.characters || !Array.isArray(bundle.chapters) || bundle.chapters.length === 0) {
      return null;
    }
    let catalogRecord = getDynamicCatalogRecord(novelId);
    if (!catalogRecord) {
      // Cold page loads or direct book opens may race ahead of initial catalog bootstrap.
      // Join the in-flight bootstrap (or fetch once) so real title, author, and cover hydrate immediately.
      try {
        const bootstrap = await fetchCatalogBootstrap();
        if (bootstrap.records.length > 0) {
          await listImportedNovels({ preloadedManifestRecords: bootstrap.records });
        } else {
          await listImportedNovels();
        }
        catalogRecord = getDynamicCatalogRecord(novelId);
      } catch {
        // Non-fatal: fall back below if catalog is temporarily unreachable
      }
    }
    const metadata = catalogRecord?.metadata || {
      id: novelId,
      title: novelId,
      author: 'Unknown Author',
      year: '',
      description: '',
      coverImage: `/images/covers/${novelId}.jpg`,
      accentColor: '#5c4d3c',
      available: true,
    };
    return {
      metadata,
      characters: bundle.characters,
      chapters: bundle.chapters,
      version: bundle.version === 'abridged' || bundle.version === 'unabridged' ? bundle.version : version,
    };
  } catch (error) {
    console.error('Failed to load imported novel from S3:', error);
    return null;
  }
}

export interface CatalogBootstrapBundle {
  records: any[];
  archivedIds: string[];
  manifestUpdatedAt?: string;
  archivedUpdatedAt?: string;
}

let inFlightBootstrapPromise: Promise<CatalogBootstrapBundle> | null = null;

/**
 * Fetches imported catalog manifest + archived book IDs in 1 bundled HTTP request
 * (/api/catalog/bootstrap) with ETag + 304 support (backed by Neon).
 */
export async function fetchCatalogBootstrap(options?: {
  forceRefresh?: boolean;
}): Promise<CatalogBootstrapBundle> {
  if (!options?.forceRefresh && inFlightBootstrapPromise) {
    return inFlightBootstrapPromise;
  }

  const runFetch = async (): Promise<CatalogBootstrapBundle> => {
    const cacheBust = options?.forceRefresh ? `?_t=${Date.now()}&refresh=1` : '';
    const fetchInit: RequestInit | undefined = options?.forceRefresh
      ? { cache: 'no-store' }
      : undefined;
    const url = options?.forceRefresh
      ? `/api/catalog/bootstrap?refresh=1&_t=${Date.now()}`
      : '/api/catalog/bootstrap';
    try {
      const res = await fetch(url, fetchInit);
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          return {
            records: Array.isArray(data.records) ? data.records : [],
            archivedIds: Array.isArray(data.archivedIds)
              ? data.archivedIds.filter((id: unknown): id is string => typeof id === 'string')
              : [],
            manifestUpdatedAt:
              typeof data.manifestUpdatedAt === 'string' ? data.manifestUpdatedAt : undefined,
            archivedUpdatedAt:
              typeof data.archivedUpdatedAt === 'string' ? data.archivedUpdatedAt : undefined,
          };
        }
      }
    } catch (err) {
      console.warn('[NovelService] /api/catalog/bootstrap failed, falling back:', err);
    }

    const [importedRes, archivedRes] = await Promise.all([
      fetch(`/api/catalog/imported${cacheBust}`, fetchInit).catch(() => null),
      fetch(`/api/catalog/archived${cacheBust}`, fetchInit).catch(() => null),
    ]);
    const importedJson = importedRes?.ok ? await importedRes.json().catch(() => null) : null;
    const archivedJson = archivedRes?.ok ? await archivedRes.json().catch(() => null) : null;
    return {
      records: Array.isArray(importedJson?.records) ? importedJson.records : [],
      archivedIds: Array.isArray(archivedJson?.archivedIds)
        ? archivedJson.archivedIds.filter((id: unknown): id is string => typeof id === 'string')
        : [],
    };
  };

  if (options?.forceRefresh) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    if (inFlightBootstrapPromise === promise) {
      inFlightBootstrapPromise = null;
    }
  });
  inFlightBootstrapPromise = promise;
  return promise;
}

/**
 * Loads dynamic imported books from the Neon-backed server catalog endpoint
 * (/api/catalog/imported), registering all page counts & short overviews.
 */
export async function listImportedNovels(options?: {
  forceRefresh?: boolean;
  preloadedManifestRecords?: any[];
}): Promise<ImportedCatalogRecord[]> {
  const byId = new Map<string, ImportedCatalogRecord>();

  const ingest = (items: any[]) => {
    for (const item of items) {
      const normalized = normalizeImportedRecord(item);
      if (!normalized) continue;
      const prev = byId.get(normalized.id);
      if (!prev) {
        byId.set(normalized.id, normalized);
      } else if (normalized.updatedAt >= prev.updatedAt) {
        const mergedPageCounts =
          normalized.pageCounts && prev.pageCounts
            ? { ...prev.pageCounts, ...normalized.pageCounts }
            : normalized.pageCounts || prev.pageCounts;
        byId.set(normalized.id, {
          ...prev,
          ...normalized,
          pageCounts: mergedPageCounts,
          shortOverview: normalized.shortOverview || prev.shortOverview,
        });
      }
    }
  };

  const manifestRecords: any[] = Array.isArray(options?.preloadedManifestRecords)
    ? options.preloadedManifestRecords
    : await fetch(
        options?.forceRefresh
          ? `/api/catalog/imported?refresh=1&_t=${Date.now()}`
          : '/api/catalog/imported',
        options?.forceRefresh ? { cache: 'no-store' } : undefined,
      )
        .then(async (res) => {
          if (!res.ok) return [];
          const data = await res.json().catch(() => null);
          return Array.isArray(data?.records) ? data.records : [];
        })
        .catch(() => []);

  ingest(manifestRecords);

  if (isVerifiedAdmin()) {
    void migrateLegacyFirestoreImportedNovelsOnce(new Set(byId.keys())).then(
      async (migratedCount) => {
        if (migratedCount > 0) {
          const refreshed = await fetch('/api/catalog/imported?refresh=1')
            .then((r) => (r.ok ? r.json().catch(() => null) : null))
            .catch(() => null);
          if (Array.isArray(refreshed?.records)) {
            const nextList = refreshed.records
              .map((item: any) => normalizeImportedRecord(item))
              .filter((r: ImportedCatalogRecord | null): r is ImportedCatalogRecord => Boolean(r));
            registerDynamicCatalogRecords(nextList);
          }
        }
      },
    );
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  );
  registerDynamicCatalogRecords(merged);
  return merged;
}

export async function deleteImportedNovel(
  novelId: string,
  options?: { deleteS3Assets?: boolean },
): Promise<void> {
  unregisterDynamicCatalogRecord(novelId);

  if (options?.deleteS3Assets !== false) {
    try {
      const res = await apiFetch(`/api/import/books/${encodeURIComponent(novelId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        console.warn(
          `[NovelService] Failed to delete book ${novelId}:`,
          errData?.error || res.status,
        );
      }
    } catch (err) {
      console.warn(`[NovelService] Failed to delete book ${novelId}:`, err);
    }
  }
}

/**
 * Cleans out any S3 voice config overrides for a book prior to a clean reimport.
 */
export async function cleanFirestoreBookForReimport(novelId: string): Promise<void> {
  unregisterDynamicCatalogRecord(novelId);
  try {
    await apiFetch(`/api/books/${encodeURIComponent(novelId)}/voice-config`, {
      method: 'DELETE',
    });
  } catch {
    // Optional override may not exist
  }
}
