import { BookVersion, Chapter, Character, Novel } from '../types';
import { NOVELS_METADATA as BASE_METADATA } from './novels/metadata';
import { getNovelExpectedStructureHash } from './novelPageCounts';
import { loadImportedNovel } from '../services/novelService';
import { paginateChapters } from '../services/paginationService';
import { enrichNovelCharacters } from '../lib/characterEnrichment';
import { injectChapterIntros } from '../lib/progressChecksums';
import {
  getDynamicCatalogRecord,
  getDynamicNovelMetadata,
  subscribeDynamicCatalog,
  type ImportedCatalogRecord,
} from '../lib/dynamicCatalog';
import { isAppOffline } from '../services/offlineModeService';
import {
  getAnyOfflineNovelData,
  getOfflineNovelData,
  recordAutoCachedOfflineBook,
} from '../services/offlineBooksService';

export class OfflineBookUnavailableError extends Error {
  novelId: string;
  version: BookVersion;

  constructor(novelId: string, version: BookVersion) {
    super(
      `This book isn't saved for offline reading yet. Reconnect to the internet or choose an offline-ready book.`,
    );
    this.name = 'OfflineBookUnavailableError';
    this.novelId = novelId;
    this.version = version;
  }
}

interface ResolvedNovelVersionInfo {
  dataVersion?: string;
  structureHash?: string;
  importedAt?: string;
}

const jsonCache: Record<string, unknown> = {};
const jsonPromiseCache: Record<string, Promise<unknown>> = {};
const staticNovelPromiseCache: Record<string, Promise<Novel | null>> = {};
const resolvedNovelCache: Record<string, Novel> = {};
const resolvedNovelVersionCache: Record<string, ResolvedNovelVersionInfo> = {};

subscribeDynamicCatalog(() => {
  const invalidatedIds = new Set<string>();
  for (const [cacheKey, cachedNovel] of Object.entries(resolvedNovelCache)) {
    const id = cachedNovel?.metadata?.id;
    if (!id || invalidatedIds.has(id)) continue;
    const dynamicRecord = getDynamicCatalogRecord(id);
    const latestMeta =
      dynamicRecord?.metadata || getDynamicNovelMetadata(id) || cachedNovel.metadata;
    const nextVersionInfo = resolveNovelVersionInfo(
      id,
      cachedNovel.version,
      dynamicRecord,
      latestMeta,
    );
    if (hasNovelVersionChanged(resolvedNovelVersionCache[cacheKey], nextVersionInfo)) {
      invalidatedIds.add(id);
      invalidateClientNovelCache(id);
      continue;
    }
    if (latestMeta && cachedNovel.metadata !== latestMeta) {
      resolvedNovelCache[cacheKey] = {
        ...cachedNovel,
        metadata: latestMeta,
      };
    }
  }
});

const NOVEL_FALLBACK_CACHE_NAME = 'novel-json-fallback-v1';
let isPageUnloading = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    isPageUnloading = true;
  });
  window.addEventListener('pagehide', () => {
    isPageUnloading = true;
  });
  window.addEventListener('pageshow', () => {
    isPageUnloading = false;
  });
}

export function isWindowUnloading(): boolean {
  return isPageUnloading;
}

class HttpFetchError extends Error {
  status: number;
  constructor(status: number, url: string) {
    super(`HTTP ${status} while fetching ${url}`);
    this.name = 'HttpFetchError';
    this.status = status;
  }
}

function resolveNovelVersionInfo(
  id: string,
  version: BookVersion,
  dynamicRecord?: ImportedCatalogRecord,
  metadata?: { importedAt?: string },
): ResolvedNovelVersionInfo {
  const dataVersion = dynamicRecord?.dataVersion?.trim() || undefined;
  const structureHash = getNovelExpectedStructureHash(id, version)?.trim() || undefined;
  const importedAt =
    metadata?.importedAt?.trim() || dynamicRecord?.metadata?.importedAt?.trim() || undefined;
  return { dataVersion, structureHash, importedAt };
}

function buildNovelVersionTag(info: ResolvedNovelVersionInfo): string {
  const compactImportedAt = info.importedAt
    ? info.importedAt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)
    : '';
  const releasePart = info.dataVersion || compactImportedAt;
  if (releasePart && info.structureHash) {
    return `${releasePart}-${info.structureHash}`;
  }
  return releasePart || info.structureHash || '';
}

function hasNovelVersionChanged(
  prev: ResolvedNovelVersionInfo | undefined,
  next: ResolvedNovelVersionInfo,
): boolean {
  if (!prev) return false;
  if (prev.structureHash && next.structureHash && prev.structureHash !== next.structureHash) {
    return true;
  }
  if (prev.dataVersion && next.dataVersion && prev.dataVersion !== next.dataVersion) {
    return true;
  }
  if (prev.importedAt && next.importedAt && prev.importedAt !== next.importedAt) {
    return true;
  }
  const prevHasAny = Boolean(prev.structureHash || prev.dataVersion || prev.importedAt);
  const nextHasAny = Boolean(next.structureHash || next.dataVersion || next.importedAt);
  return !prevHasAny && nextHasAny;
}

async function readFallbackCacheJson<T>(url: string): Promise<T | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(NOVEL_FALLBACK_CACHE_NAME);
    const cached = await cache.match(url);
    if (!cached || !cached.ok) return null;
    return (await cached.json()) as T;
  } catch {
    return null;
  }
}

async function writeFallbackCacheJson(url: string, data: unknown): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(NOVEL_FALLBACK_CACHE_NAME);
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const targetUrl = new URL(url, origin);
    const targetEdition = targetUrl.searchParams.get('version');

    await cache.put(
      url,
      new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );

    // Prune superseded versions of the same novel resource so re-imports don't accumulate stale entries
    const existingReqs = await cache.keys();
    await Promise.all(
      existingReqs
        .filter((req) => {
          try {
            const reqUrl = new URL(req.url);
            if (reqUrl.href === targetUrl.href) return false;
            if (reqUrl.pathname !== targetUrl.pathname) return false;
            if (targetEdition !== null && reqUrl.searchParams.get('version') !== targetEdition) {
              return false;
            }
            return true;
          } catch {
            return false;
          }
        })
        .map((req) => cache.delete(req)),
    );
  } catch {
    // Ignore storage quota or private-mode cache errors
  }
}

async function fetchJsonOnce<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new HttpFetchError(response.status, url);
  }
  const contentType = response.headers.get('content-type') || '';
  if (contentType && !contentType.includes('json') && !contentType.includes('octet-stream')) {
    throw new HttpFetchError(502, url);
  }
  return (await response.json()) as T;
}

function isRetriableStaticFetchError(err: unknown): boolean {
  if (isPageUnloading) return false;
  if (err instanceof HttpFetchError) {
    return err.status === 408 || err.status === 429 || err.status >= 500;
  }
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
    return false;
  }
  return true;
}

async function waitForRetryOrOnline(delayMs: number): Promise<void> {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener('online', onOnline);
        resolve();
      }, delayMs);
      const onOnline = () => {
        clearTimeout(timer);
        resolve();
      };
      window.addEventListener('online', onOnline, { once: true });
    });
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function loadStaticJsonWithRetry<T>(url: string): Promise<T | null> {
  if (Object.prototype.hasOwnProperty.call(jsonCache, url)) {
    return jsonCache[url] as T | null;
  }

  if (jsonPromiseCache[url]) {
    return jsonPromiseCache[url] as Promise<T | null>;
  }

  const loadPromise = (async () => {
    if (isAppOffline()) {
      const fallback = await readFallbackCacheJson<T>(url);
      if (fallback !== null) {
        jsonCache[url] = fallback;
        return fallback;
      }
      throw new TypeError(`Offline: cached data unavailable for ${url}`);
    }

    const retryDelays = [400, 1000, 2000, 3000, 4000, 5000];
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const data = await fetchJsonOnce<T>(url);
        if (data !== null) {
          jsonCache[url] = data;
          void writeFallbackCacheJson(url, data);
        }
        return data;
      } catch (err) {
        lastError = err;
        if (isAppOffline() || !isRetriableStaticFetchError(err) || attempt >= retryDelays.length) {
          break;
        }
        await waitForRetryOrOnline(retryDelays[attempt]);
      }
    }

    const fallback = await readFallbackCacheJson<T>(url);
    if (fallback !== null) {
      jsonCache[url] = fallback;
      return fallback;
    }

    throw lastError;
  })();

  jsonPromiseCache[url] = loadPromise;
  try {
    return await loadPromise;
  } catch (err) {
    delete jsonPromiseCache[url];
    throw err;
  }
}

export function invalidateClientNovelCache(novelId: string): void {
  if (!novelId) return;
  for (const key of Object.keys(resolvedNovelCache)) {
    if (key.startsWith(`${novelId}:`)) delete resolvedNovelCache[key];
  }
  for (const key of Object.keys(resolvedNovelVersionCache)) {
    if (key.startsWith(`${novelId}:`)) delete resolvedNovelVersionCache[key];
  }
  for (const key of Object.keys(staticNovelPromiseCache)) {
    if (key.startsWith(`${novelId}:`)) delete staticNovelPromiseCache[key];
  }
  const prefix = `/data/novels/${novelId}/`;
  const bundlePrefix = `/api/novels/${encodeURIComponent(novelId)}/data-bundle`;
  const matchesNovelCacheUrl = (key: string) =>
    key.startsWith(prefix) || key.startsWith(bundlePrefix);

  for (const key of Object.keys(jsonCache)) {
    if (matchesNovelCacheUrl(key)) delete jsonCache[key];
  }
  for (const key of Object.keys(jsonPromiseCache)) {
    if (matchesNovelCacheUrl(key)) delete jsonPromiseCache[key];
  }
  if (typeof caches !== 'undefined') {
    void caches
      .open(NOVEL_FALLBACK_CACHE_NAME)
      .then(async (cache) => {
        const reqs = await cache.keys();
        await Promise.all(
          reqs
            .filter((r) => matchesNovelCacheUrl(new URL(r.url).pathname))
            .map((r) => cache.delete(r)),
        );
      })
      .catch(() => {});
  }
}

export function getCachedNovelData(
  id: string,
  version: BookVersion = 'abridged',
): Novel | null {
  const cacheKey = `${id}:${version}`;
  const cached = resolvedNovelCache[cacheKey];
  if (!cached) return null;
  const dynamicRecord = getDynamicCatalogRecord(id);
  const latestMeta =
    dynamicRecord?.metadata ||
    getDynamicNovelMetadata(id) ||
    BASE_METADATA.find((n) => n.id === id);
  const nextVersionInfo = resolveNovelVersionInfo(id, version, dynamicRecord, latestMeta);
  if (hasNovelVersionChanged(resolvedNovelVersionCache[cacheKey], nextVersionInfo)) {
    invalidateClientNovelCache(id);
    return null;
  }
  if (latestMeta && cached.metadata !== latestMeta) {
    const refreshed: Novel = { ...cached, metadata: latestMeta };
    resolvedNovelCache[cacheKey] = refreshed;
    return refreshed;
  }
  return cached;
}

export async function getNovelData(id: string, version: BookVersion = 'abridged'): Promise<Novel | null> {
  const cacheKey = `${id}:${version}`;
  const staticMeta = BASE_METADATA.find((n) => n.id === id);
  const dynamicRecord = getDynamicCatalogRecord(id);
  const metadata = dynamicRecord?.metadata || staticMeta || getDynamicNovelMetadata(id);
  const preferS3Route = Boolean(staticMeta || (dynamicRecord && dynamicRecord.storageMode === 's3'));
  const versionInfo = resolveNovelVersionInfo(id, version, dynamicRecord, metadata);
  const versionTag = buildNovelVersionTag(versionInfo);

  if (resolvedNovelCache[cacheKey]) {
    if (!isAppOffline() && hasNovelVersionChanged(resolvedNovelVersionCache[cacheKey], versionInfo)) {
      delete resolvedNovelCache[cacheKey];
      delete resolvedNovelVersionCache[cacheKey];
      delete staticNovelPromiseCache[cacheKey];
    } else {
      const cached = resolvedNovelCache[cacheKey];
      if (metadata && cached.metadata !== metadata) {
        const refreshed: Novel = { ...cached, metadata };
        resolvedNovelCache[cacheKey] = refreshed;
        return refreshed;
      }
      return cached;
    }
  }

  // Offline fast path: serve directly from saved offline book cache without waiting on network
  if (isAppOffline()) {
    const offlineExact = await getOfflineNovelData(id, version);
    const offlineNovel = offlineExact || (await getAnyOfflineNovelData(id, version));
    if (offlineNovel) {
      const resolvedMeta = metadata || offlineNovel.metadata;
      const hydrated: Novel = {
        ...offlineNovel,
        metadata: resolvedMeta,
      };
      resolvedNovelCache[cacheKey] = hydrated;
      resolvedNovelVersionCache[cacheKey] = versionInfo;
      return hydrated;
    }
  }

  if (metadata && preferS3Route) {
    if (staticNovelPromiseCache[cacheKey]) {
      return staticNovelPromiseCache[cacheKey];
    }

    const buildPromise = (async (): Promise<Novel | null> => {
      const editionFile = version === 'unabridged' ? 'unabridged.json' : 'abridged.json';
      const versionSuffix = versionTag ? `?v=${encodeURIComponent(versionTag)}` : '';
      const bundleVersionParam = versionTag ? `&v=${encodeURIComponent(versionTag)}` : '';

      let characters: Record<string, Character> | null = null;
      let chapters: Chapter[] | null = null;

      // Primary path: 1 bundled gzipped JSON request combining characters + chapters
      try {
        const bundled = await loadStaticJsonWithRetry<{
          characters?: Record<string, Character>;
          chapters?: Chapter[];
        }>(
          `/api/novels/${encodeURIComponent(id)}/data-bundle?version=${encodeURIComponent(version)}${bundleVersionParam}`,
        );
        if (
          bundled &&
          bundled.characters &&
          typeof bundled.characters === 'object' &&
          Array.isArray(bundled.chapters) &&
          bundled.chapters.length > 0
        ) {
          characters = bundled.characters;
          chapters = bundled.chapters;
        }
      } catch {
        // Fall through to legacy 2-file fetch if bundle endpoint is unavailable
      }

      if (!characters || !chapters) {
        const [legacyCharacters, editionChapters] = await Promise.all([
          loadStaticJsonWithRetry<Record<string, Character>>(
            `/data/novels/${id}/characters.json${versionSuffix}`,
          ),
          loadStaticJsonWithRetry<Chapter[]>(
            `/data/novels/${id}/${editionFile}${versionSuffix}`,
          ),
        ]);

        if (!legacyCharacters) return null;
        characters = legacyCharacters;

        let resolvedChapters = editionChapters;
        if ((!resolvedChapters || resolvedChapters.length === 0) && version === 'abridged') {
          resolvedChapters = await loadStaticJsonWithRetry<Chapter[]>(
            `/data/novels/${id}/unabridged.json${versionSuffix}`,
          );
        }
        if (!resolvedChapters) return null;
        chapters = resolvedChapters;
      }

      const finalChapters = injectChapterIntros(chapters, metadata.hideChapterNumbering);

      const novelObj: Novel = {
        metadata,
        chapters: paginateChapters(finalChapters),
        characters,
        version,
      };
      resolvedNovelCache[cacheKey] = novelObj;
      resolvedNovelVersionCache[cacheKey] = versionInfo;
      void recordAutoCachedOfflineBook(novelObj);
      return novelObj;
    })();

    staticNovelPromiseCache[cacheKey] = buildPromise;
    try {
      const result = await buildPromise;
      if (result) {
        return result;
      }
      delete staticNovelPromiseCache[cacheKey];
      // If a dynamic S3 record somehow returned 404, fall through to legacy Firestore lookup
      if (staticMeta) return null;
    } catch (err) {
      delete staticNovelPromiseCache[cacheKey];
      const offlineFallback = await getAnyOfflineNovelData(id, version);
      if (offlineFallback) {
        const hydrated: Novel = {
          ...offlineFallback,
          metadata: metadata || offlineFallback.metadata,
        };
        resolvedNovelCache[cacheKey] = hydrated;
        return hydrated;
      }
      if (isAppOffline()) {
        throw new OfflineBookUnavailableError(id, version);
      }
      if (staticMeta) throw err;
    }
  }

  if (isAppOffline()) {
    throw new OfflineBookUnavailableError(id, version);
  }

  // Otherwise, check dynamically imported novels (and wait for catalog hydration if needed)
  try {
    const imported = await loadImportedNovel(id, version);
    if (imported) {
      const importedChapters = imported.chapters || [];
      const resolvedMeta =
        getDynamicNovelMetadata(id) || staticMeta || imported.metadata;
      const novelObj: Novel = {
        ...imported,
        metadata: resolvedMeta,
        characters: enrichNovelCharacters(
          resolvedMeta,
          imported.characters,
          importedChapters,
        ),
        chapters: paginateChapters(
          injectChapterIntros(importedChapters, resolvedMeta?.hideChapterNumbering),
        ),
      };
      resolvedNovelCache[cacheKey] = novelObj;
      const postLoadRecord = getDynamicCatalogRecord(id);
      if (postLoadRecord) {
        resolvedNovelVersionCache[cacheKey] = resolveNovelVersionInfo(
          id,
          version,
          postLoadRecord,
          resolvedMeta,
        );
      }
      void recordAutoCachedOfflineBook(novelObj);
      return novelObj;
    }
  } catch (error) {
    console.warn('Failed to load imported novel:', error);
    const offlineFallback = await getAnyOfflineNovelData(id, version);
    if (offlineFallback) {
      resolvedNovelCache[cacheKey] = offlineFallback;
      return offlineFallback;
    }
    if (isAppOffline()) {
      throw new OfflineBookUnavailableError(id, version);
    }
  }

  return null;
}

export function prefetchNovelData(id: string, version: BookVersion = 'unabridged'): void {
  const metadata = BASE_METADATA.find((n) => n.id === id) || getDynamicNovelMetadata(id);
  if (!metadata) return;
  const resolvedVersion: BookVersion =
    metadata.allowedVersions && !metadata.allowedVersions.includes(version)
      ? metadata.allowedVersions[0]
      : version;
  const cacheKey = `${id}:${resolvedVersion}`;
  if (resolvedNovelCache[cacheKey] || staticNovelPromiseCache[cacheKey]) return;
  void getNovelData(id, resolvedVersion).catch(() => {});
}

export { BASE_METADATA as NOVELS_METADATA };
