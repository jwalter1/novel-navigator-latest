import { BookVersion, Chapter, Character, Novel } from '../types';
import { NOVELS_METADATA as BASE_METADATA } from './novels/metadata';
import { loadImportedNovel } from '../services/novelService';
import { paginateChapters } from '../services/paginationService';
import { enrichNovelCharacters } from '../lib/characterEnrichment';
import { injectChapterIntros } from '../lib/progressChecksums';

const jsonCache: Record<string, unknown> = {};
const jsonPromiseCache: Record<string, Promise<unknown>> = {};
const staticNovelPromiseCache: Record<string, Promise<Novel | null>> = {};
const resolvedNovelCache: Record<string, Novel> = {};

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
    await cache.put(
      url,
      new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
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
        if (!isRetriableStaticFetchError(err) || attempt >= retryDelays.length) {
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

export function getCachedNovelData(
  id: string,
  version: BookVersion = 'abridged',
): Novel | null {
  return resolvedNovelCache[`${id}:${version}`] || null;
}

export async function getNovelData(id: string, version: BookVersion = 'abridged'): Promise<Novel | null> {
  const cacheKey = `${id}:${version}`;
  if (resolvedNovelCache[cacheKey]) {
    return resolvedNovelCache[cacheKey];
  }

  const metadata = BASE_METADATA.find((n) => n.id === id);

  if (metadata) {
    if (staticNovelPromiseCache[cacheKey]) {
      return staticNovelPromiseCache[cacheKey];
    }

    const buildPromise = (async (): Promise<Novel | null> => {
      const editionFile = version === 'unabridged' ? 'unabridged.json' : 'abridged.json';
      const [characters, editionChapters] = await Promise.all([
        loadStaticJsonWithRetry<Record<string, Character>>(`/data/novels/${id}/characters.json`),
        loadStaticJsonWithRetry<Chapter[]>(`/data/novels/${id}/${editionFile}`),
      ]);

      if (!characters) return null;

      let chapters = editionChapters;
      if ((!chapters || chapters.length === 0) && version === 'abridged') {
        chapters = await loadStaticJsonWithRetry<Chapter[]>(`/data/novels/${id}/unabridged.json`);
      }
      if (!chapters) return null;

      const finalChapters = injectChapterIntros(chapters, metadata.hideChapterNumbering);
      const enrichedCharacters = enrichNovelCharacters(
        metadata,
        characters,
        chapters,
      );

      const novelObj: Novel = {
        metadata,
        chapters: paginateChapters(finalChapters),
        characters: enrichedCharacters,
        version,
      };
      resolvedNovelCache[cacheKey] = novelObj;
      return novelObj;
    })();

    staticNovelPromiseCache[cacheKey] = buildPromise;
    try {
      const result = await buildPromise;
      if (!result) {
        delete staticNovelPromiseCache[cacheKey];
      }
      return result;
    } catch (err) {
      delete staticNovelPromiseCache[cacheKey];
      throw err;
    }
  }

  // Otherwise, check dynamically imported novels
  try {
    const imported = await loadImportedNovel(id);
    if (imported) {
      const importedChapters = imported.chapters || [];
      const novelObj: Novel = {
        ...imported,
        characters: enrichNovelCharacters(
          imported.metadata,
          imported.characters,
          importedChapters,
        ),
        chapters: paginateChapters(
          injectChapterIntros(importedChapters, imported.metadata?.hideChapterNumbering),
        ),
      };
      resolvedNovelCache[cacheKey] = novelObj;
      return novelObj;
    }
  } catch (error) {
    console.warn('Failed to load imported novel:', error);
  }

  return null;
}

export function prefetchNovelData(id: string, version: BookVersion = 'unabridged'): void {
  const metadata = BASE_METADATA.find((n) => n.id === id);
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
