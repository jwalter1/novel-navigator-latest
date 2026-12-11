import {
  db,
  doc,
  setDoc,
  getDoc,
  handleFirestoreError,
  OperationType,
  collection,
  getDocs,
  query,
  where,
  limit,
  isFirestoreQuotaExceeded,
  deleteDoc,
  auth,
} from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';
import { Novel } from '../types';
import {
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
  const storageMode: 's3' | 'firestore' =
    raw.storageMode === 's3' ? 's3' : 'firestore';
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

/**
 * Persists a compact S3-backed catalog record to Firestore (`imported_novels/{novelId}`)
 * and immediately registers it in the local runtime catalog.
 */
export async function saveImportedCatalogRecord(
  record: ImportedCatalogRecord,
): Promise<void> {
  registerDynamicCatalogRecord(record);
  if (isFirestoreQuotaExceeded) return;

  const novelId = record.metadata.id;
  const path = `imported_novels/${novelId}`;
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
    storageMode: record.storageMode || 's3',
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
    await setDoc(doc(db, path), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveImportedNovel(novel: Novel): Promise<void> {
  if (isFirestoreQuotaExceeded) return;
  const path = `imported_novels/${novel.metadata.id}`;
  const nowIso = new Date().toISOString();
  try {
    await setDoc(
      doc(db, path),
      {
        id: novel.metadata.id,
        metadata: novel.metadata,
        characters: novel.characters,
        storageMode: 'firestore',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true },
    );

    for (const chapter of novel.chapters) {
      if (isFirestoreQuotaExceeded) break;
      const chapterPath = `imported_novels/${novel.metadata.id}/chapters/${chapter.id}`;
      await setDoc(doc(db, chapterPath), chapter);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadImportedNovel(novelId: string): Promise<Novel | null> {
  if (isFirestoreQuotaExceeded) return null;
  const path = `imported_novels/${novelId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;

    const mainData = snap.data();
    const chaptersSnap = await getDocs(
      query(collection(db, `${path}/chapters`), where('id', '>=', 0), limit(500)),
    );
    const chapters = chaptersSnap.docs
      .map((d) => d.data() as any)
      .sort((a, b) => a.id - b.id);

    if (!mainData.characters || chapters.length === 0) {
      return null;
    }

    return {
      metadata: mainData.metadata,
      characters: mainData.characters,
      chapters,
    };
  } catch (error) {
    console.error('Failed to load imported novel from Firestore:', error);
    return null;
  }
}

export interface CatalogBootstrapBundle {
  records: any[];
  archivedIds: string[];
  manifestUpdatedAt?: string;
  archivedUpdatedAt?: string;
}

/**
 * Fetches imported catalog manifest + archived book IDs in 1 bundled HTTP request
 * (/api/catalog/bootstrap) with ETag + 304 support.
 */
export async function fetchCatalogBootstrap(options?: {
  forceRefresh?: boolean;
}): Promise<CatalogBootstrapBundle> {
  const url = options?.forceRefresh
    ? '/api/catalog/bootstrap?refresh=1'
    : '/api/catalog/bootstrap';
  try {
    const res = await fetch(url);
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

  // Fallback to separate endpoints if bootstrap is unavailable
  const suffix = options?.forceRefresh ? '?refresh=1' : '';
  const [importedRes, archivedRes] = await Promise.all([
    fetch(`/api/catalog/imported${suffix}`).catch(() => null),
    fetch(`/api/catalog/archived${suffix}`).catch(() => null),
  ]);
  const importedJson = importedRes?.ok ? await importedRes.json().catch(() => null) : null;
  const archivedJson = archivedRes?.ok ? await archivedRes.json().catch(() => null) : null;
  return {
    records: Array.isArray(importedJson?.records) ? importedJson.records : [],
    archivedIds: Array.isArray(archivedJson?.archivedIds)
      ? archivedJson.archivedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [],
  };
}

/**
 * Loads dynamic imported books from the fast server-cached S3 catalog manifest
 * merged with Firestore `imported_novels`, registering all page counts & short overviews.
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
      } else {
        // Prefer S3-backed record or newer updatedAt
        const preferIncoming =
          (normalized.storageMode === 's3' && prev.storageMode !== 's3') ||
          normalized.updatedAt >= prev.updatedAt;
        if (preferIncoming) {
          byId.set(normalized.id, {
            ...prev,
            ...normalized,
            pageCounts: normalized.pageCounts || prev.pageCounts,
            shortOverview: normalized.shortOverview || prev.shortOverview,
          });
        }
      }
    }
  };

  // 1. Fast server-cached S3 catalog manifest (reuses bootstrap records if already fetched)
  const serverManifestPromise = Array.isArray(options?.preloadedManifestRecords)
    ? Promise.resolve(options.preloadedManifestRecords)
    : fetch(
        options?.forceRefresh ? '/api/catalog/imported?refresh=1' : '/api/catalog/imported',
      )
        .then(async (res) => {
          if (!res.ok) return [];
          const data = await res.json().catch(() => null);
          return Array.isArray(data?.records) ? data.records : [];
        })
        .catch(() => []);

  // 2. Firestore imported_novels catalog (bounded and aligned with Firestore list rule)
  const firestorePromise = isFirestoreQuotaExceeded
    ? Promise.resolve([])
    : getDocs(
        query(
          collection(db, 'imported_novels'),
          where('storageMode', 'in', ['s3', 'firestore']),
          limit(250),
        ),
      )
        .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
        .catch((err) => {
          console.warn('Failed to list imported_novels from Firestore:', err);
          return [];
        });

  const [manifestRecords, firestoreRecords] = await Promise.all([
    serverManifestPromise,
    firestorePromise,
  ]);

  ingest(firestoreRecords);
  ingest(manifestRecords);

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
      await apiFetch(`/api/import/books/${encodeURIComponent(novelId)}`, {
        method: 'DELETE',
      });
    } catch (err) {
      console.warn(`[NovelService] Failed to delete S3 assets for ${novelId}:`, err);
    }
  }

  if (isFirestoreQuotaExceeded) return;
  const path = `imported_novels/${novelId}`;
  try {
    const chaptersSnap = await getDocs(
      query(collection(db, `${path}/chapters`), where('id', '>=', 0), limit(500)),
    );
    if (!chaptersSnap.empty) {
      await Promise.all(chaptersSnap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, path));
    console.log(`[NovelService] Deleted imported novel: ${novelId}`);
  } catch (error) {
    console.error('Failed to delete imported novel from Firestore:', error);
  }
}

/**
 * Cleans out any existing Firestore records for a book (imported_novels/{id},
 * legacy chapters subcollection, and novelVoiceConfigs/{id}) prior to a clean reimport.
 */
export async function cleanFirestoreBookForReimport(novelId: string): Promise<void> {
  unregisterDynamicCatalogRecord(novelId);
  if (isFirestoreQuotaExceeded) return;

  const path = `imported_novels/${novelId}`;
  try {
    const chaptersSnap = await getDocs(
      query(collection(db, `${path}/chapters`), where('id', '>=', 0), limit(500)),
    );
    if (!chaptersSnap.empty) {
      await Promise.all(chaptersSnap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, path));
  } catch (error) {
    console.warn(`[NovelService] Cleanup of ${path} during reimport skipped:`, error);
  }

  try {
    await deleteDoc(doc(db, `novelVoiceConfigs/${novelId}`));
  } catch {
    // Optional legacy override doc may not exist
  }
}
