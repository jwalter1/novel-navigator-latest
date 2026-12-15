import type { BookVersion, Chapter, Character, Novel, NovelMetadata } from '../types';
import { resolveBackendUrl } from '../lib/platform';

const OFFLINE_BOOKS_INDEX_KEY = 'chronicle_offline_books_index_v1';
const OFFLINE_BOOKS_CACHE_NAME = 'novel-offline-books-v1';
const OFFLINE_MEDIA_CACHE_NAME = 'novel-offline-media-v1';
const MAX_ARTWORK_CONCURRENCY = 4;

export type OfflineBookSource = 'explicit' | 'auto';

export interface OfflineBookRecord {
  key: string; // `${novelId}:${version}`
  novelId: string;
  version: BookVersion;
  title: string;
  author: string;
  coverImage?: string;
  accentColor?: string;
  savedAt: number;
  source: OfflineBookSource;
  includesArtwork: boolean;
  artworkCount: number;
  chapterCount: number;
  estimatedBytes: number;
}

export interface OfflineBookPayload {
  metadata: NovelMetadata;
  chapters: Chapter[];
  characters: Record<string, Character>;
  version: BookVersion;
  savedAt: number;
  mediaUrls?: string[];
}

export interface OfflineDownloadProgress {
  novelId: string;
  version: BookVersion;
  phase: 'text' | 'artwork' | 'complete';
  completed: number;
  total: number;
  currentLabel?: string;
}

export interface OfflineStorageEstimate {
  usageBytes: number | null;
  quotaBytes: number | null;
  offlineBooksBytes: number;
  bookCount: number;
}

type OfflineBooksListener = () => void;

const listeners = new Set<OfflineBooksListener>();
const memoryPayloadFallback = new Map<string, OfflineBookPayload>();
let indexCache: Record<string, OfflineBookRecord> | null = null;
let sortedSnapshotCache: OfflineBookRecord[] | null = null;

export function buildOfflineBookKey(novelId: string, version: BookVersion): string {
  return `${novelId}:${version}`;
}

function buildPayloadCacheUrl(novelId: string, version: BookVersion): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  return `${origin}/__offline_books__/${encodeURIComponent(novelId)}/${encodeURIComponent(version)}.json`;
}

function emitOfflineBooksChange(): void {
  sortedSnapshotCache = null;
  for (const listener of listeners) {
    try {
      listener();
    } catch (err) {
      console.warn('[OfflineBooks] Listener error:', err);
    }
  }
}

function loadIndex(): Record<string, OfflineBookRecord> {
  if (indexCache) return indexCache;
  if (typeof localStorage === 'undefined') {
    indexCache = {};
    return indexCache;
  }

  try {
    const raw = localStorage.getItem(OFFLINE_BOOKS_INDEX_KEY);
    if (!raw) {
      indexCache = {};
      return indexCache;
    }
    const parsed = JSON.parse(raw) as Record<string, OfflineBookRecord>;
    if (!parsed || typeof parsed !== 'object') {
      indexCache = {};
      return indexCache;
    }
    const normalized: Record<string, OfflineBookRecord> = {};
    for (const [k, rec] of Object.entries(parsed)) {
      if (rec && typeof rec.novelId === 'string' && (rec.version === 'abridged' || rec.version === 'unabridged')) {
        normalized[k] = rec;
      }
    }
    indexCache = normalized;
    return indexCache;
  } catch {
    indexCache = {};
    return indexCache;
  }
}

function persistIndex(nextIndex: Record<string, OfflineBookRecord>): void {
  indexCache = nextIndex;
  if (typeof localStorage !== 'undefined') {
    try {
      if (Object.keys(nextIndex).length === 0) {
        localStorage.removeItem(OFFLINE_BOOKS_INDEX_KEY);
      } else {
        localStorage.setItem(OFFLINE_BOOKS_INDEX_KEY, JSON.stringify(nextIndex));
      }
    } catch {
      // Ignore storage quota errors
    }
  }
  emitOfflineBooksChange();
}

export function getOfflineBooksSnapshot(): OfflineBookRecord[] {
  if (!sortedSnapshotCache) {
    const idx = loadIndex();
    sortedSnapshotCache = Object.values(idx).sort((a, b) => {
      if (a.source !== b.source) {
        return a.source === 'explicit' ? -1 : 1;
      }
      return b.savedAt - a.savedAt;
    });
  }
  return sortedSnapshotCache;
}

export function subscribeOfflineBooks(listener: OfflineBooksListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function listOfflineBooks(): OfflineBookRecord[] {
  return getOfflineBooksSnapshot();
}

export function getOfflineBookRecord(
  novelId: string,
  version?: BookVersion,
): OfflineBookRecord | null {
  const idx = loadIndex();
  if (version) {
    return idx[buildOfflineBookKey(novelId, version)] ?? null;
  }
  const unabridged = idx[buildOfflineBookKey(novelId, 'unabridged')];
  const abridged = idx[buildOfflineBookKey(novelId, 'abridged')];
  if (unabridged && abridged) {
    if (unabridged.source !== abridged.source) {
      return unabridged.source === 'explicit' ? unabridged : abridged;
    }
    return unabridged.savedAt >= abridged.savedAt ? unabridged : abridged;
  }
  return unabridged ?? abridged ?? null;
}

export function isNovelAvailableOffline(
  novelId: string,
  version?: BookVersion,
): boolean {
  return getOfflineBookRecord(novelId, version) !== null;
}

export function getOfflineAvailableNovelIds(): Set<string> {
  const ids = new Set<string>();
  for (const record of getOfflineBooksSnapshot()) {
    ids.add(record.novelId);
  }
  return ids;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

function collectNovelArtworkUrls(novel: Novel): string[] {
  const urls = new Set<string>();

  const addIfHttpOrRelative = (raw?: string | null) => {
    if (!raw || typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return;
    if (
      !trimmed.startsWith('/') &&
      !trimmed.startsWith('http://') &&
      !trimmed.startsWith('https://')
    ) {
      return;
    }
    urls.add(resolveBackendUrl(trimmed));
  };

  addIfHttpOrRelative(novel.metadata?.coverImage);

  for (const chapter of novel.chapters || []) {
    for (const scene of chapter.scenes || []) {
      addIfHttpOrRelative(scene.background);
    }
  }

  for (const char of Object.values(novel.characters || {})) {
    addIfHttpOrRelative(char?.image);
    addIfHttpOrRelative(char?.avatarUrl);
  }

  return Array.from(urls);
}

async function writePayloadToCache(
  novelId: string,
  version: BookVersion,
  payload: OfflineBookPayload,
): Promise<number> {
  const serialized = JSON.stringify(payload);
  const bytes = getUtf8ByteLength(serialized);
  const key = buildOfflineBookKey(novelId, version);
  memoryPayloadFallback.set(key, payload);

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
      const cacheUrl = buildPayloadCacheUrl(novelId, version);
      await cache.put(
        cacheUrl,
        new Response(serialized, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    } catch (err) {
      console.warn('[OfflineBooks] CacheStorage write failed, using memory fallback:', err);
    }
  }

  return bytes;
}

async function readPayloadFromCache(
  novelId: string,
  version: BookVersion,
): Promise<OfflineBookPayload | null> {
  const key = buildOfflineBookKey(novelId, version);
  const inMemory = memoryPayloadFallback.get(key);
  if (inMemory) return inMemory;

  if (typeof caches === 'undefined') return null;

  try {
    const cache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
    const match = await cache.match(buildPayloadCacheUrl(novelId, version));
    if (!match || !match.ok) return null;
    const parsed = (await match.json()) as OfflineBookPayload;
    if (!parsed || !Array.isArray(parsed.chapters) || !parsed.metadata) {
      return null;
    }
    memoryPayloadFallback.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

async function cacheMediaUrl(
  cache: Cache,
  url: string,
  signal?: AbortSignal,
): Promise<number> {
  try {
    const existing = await cache.match(url);
    if (existing) {
      const len = Number(existing.headers.get('content-length') || 0);
      return Number.isFinite(len) && len > 0 ? len : 45_000;
    }
    const response = await fetch(url, { signal });
    if (!response.ok && response.type !== 'opaque') {
      return 0;
    }
    const clone = response.clone();
    await cache.put(url, clone);
    const len = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(len) && len > 0) return len;
    try {
      const blob = await response.blob();
      return blob.size || 45_000;
    } catch {
      return 45_000;
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    return 0;
  }
}

/**
 * Silently caches a novel that the user just loaded online so it remains
 * readable offline automatically. Preserves explicit full-pack records.
 */
export async function recordAutoCachedOfflineBook(novel: Novel): Promise<void> {
  if (!novel?.metadata?.id || !Array.isArray(novel.chapters) || novel.chapters.length === 0) {
    return;
  }
  const novelId = novel.metadata.id;
  const version: BookVersion = novel.version === 'abridged' ? 'abridged' : 'unabridged';
  const key = buildOfflineBookKey(novelId, version);
  const existing = loadIndex()[key];

  const payload: OfflineBookPayload = {
    metadata: novel.metadata,
    chapters: novel.chapters,
    characters: novel.characters || {},
    version,
    savedAt: Date.now(),
    mediaUrls: existing?.includesArtwork ? collectNovelArtworkUrls(novel) : undefined,
  };

  const textBytes = await writePayloadToCache(novelId, version, payload);
  const nextIndex = { ...loadIndex() };

  nextIndex[key] = {
    key,
    novelId,
    version,
    title: novel.metadata.title,
    author: novel.metadata.author,
    coverImage: novel.metadata.coverImage,
    accentColor: novel.metadata.accentColor,
    savedAt: Date.now(),
    source: existing?.source === 'explicit' ? 'explicit' : 'auto',
    includesArtwork: existing?.includesArtwork ?? false,
    artworkCount: existing?.artworkCount ?? 0,
    chapterCount: novel.chapters.length,
    estimatedBytes: existing?.includesArtwork
      ? Math.max(existing.estimatedBytes, textBytes)
      : textBytes,
  };

  persistIndex(nextIndex);
}

/**
 * Explicitly downloads and caches a novel (text + characters + optional artwork)
 * so the user can read it reliably without an internet connection.
 */
export async function saveBookForOffline(
  novel: Novel,
  options?: {
    includeArtwork?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: OfflineDownloadProgress) => void;
  },
): Promise<OfflineBookRecord> {
  if (!novel?.metadata?.id) {
    throw new Error('Cannot save an empty book for offline reading.');
  }

  const novelId = novel.metadata.id;
  const version: BookVersion = novel.version === 'abridged' ? 'abridged' : 'unabridged';
  const includeArtwork = options?.includeArtwork !== false;
  const signal = options?.signal;

  if (signal?.aborted) {
    throw new DOMException('Offline download cancelled', 'AbortError');
  }

  const artworkUrls = includeArtwork ? collectNovelArtworkUrls(novel) : [];
  const totalSteps = 1 + artworkUrls.length;

  options?.onProgress?.({
    novelId,
    version,
    phase: 'text',
    completed: 0,
    total: totalSteps,
    currentLabel: `Saving "${novel.metadata.title}" text & chapters…`,
  });

  const payload: OfflineBookPayload = {
    metadata: novel.metadata,
    chapters: novel.chapters,
    characters: novel.characters || {},
    version,
    savedAt: Date.now(),
    mediaUrls: artworkUrls,
  };

  const textBytes = await writePayloadToCache(novelId, version, payload);
  let mediaBytes = 0;
  let cachedArtworkCount = 0;

  options?.onProgress?.({
    novelId,
    version,
    phase: artworkUrls.length > 0 ? 'artwork' : 'complete',
    completed: 1,
    total: totalSteps,
    currentLabel:
      artworkUrls.length > 0
        ? `Caching ${artworkUrls.length} cover, scene & character images…`
        : 'Saved for offline reading',
  });

  if (includeArtwork && artworkUrls.length > 0 && typeof caches !== 'undefined') {
    const mediaCache = await caches.open(OFFLINE_MEDIA_CACHE_NAME);
    let cursor = 0;
    let completedArtwork = 0;

    const worker = async () => {
      while (cursor < artworkUrls.length) {
        if (signal?.aborted) {
          throw new DOMException('Offline download cancelled', 'AbortError');
        }
        const index = cursor++;
        const url = artworkUrls[index];
        const bytes = await cacheMediaUrl(mediaCache, url, signal);
        if (bytes > 0) {
          mediaBytes += bytes;
          cachedArtworkCount += 1;
        }
        completedArtwork += 1;
        options?.onProgress?.({
          novelId,
          version,
          phase: 'artwork',
          completed: 1 + completedArtwork,
          total: totalSteps,
          currentLabel: `Caching artwork (${completedArtwork}/${artworkUrls.length})…`,
        });
      }
    };

    const workerCount = Math.min(MAX_ARTWORK_CONCURRENCY, artworkUrls.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  const key = buildOfflineBookKey(novelId, version);
  const record: OfflineBookRecord = {
    key,
    novelId,
    version,
    title: novel.metadata.title,
    author: novel.metadata.author,
    coverImage: novel.metadata.coverImage,
    accentColor: novel.metadata.accentColor,
    savedAt: Date.now(),
    source: 'explicit',
    includesArtwork: includeArtwork && cachedArtworkCount > 0,
    artworkCount: cachedArtworkCount,
    chapterCount: novel.chapters.length,
    estimatedBytes: textBytes + mediaBytes,
  };

  const nextIndex = { ...loadIndex(), [key]: record };
  persistIndex(nextIndex);

  options?.onProgress?.({
    novelId,
    version,
    phase: 'complete',
    completed: totalSteps,
    total: totalSteps,
    currentLabel: 'Ready for offline reading',
  });

  return record;
}

export async function getOfflineNovelData(
  novelId: string,
  version: BookVersion,
): Promise<Novel | null> {
  const payload = await readPayloadFromCache(novelId, version);
  if (!payload) return null;
  return {
    metadata: payload.metadata,
    chapters: payload.chapters,
    characters: payload.characters,
    version: payload.version,
  };
}

export async function getAnyOfflineNovelData(
  novelId: string,
  preferredVersion: BookVersion = 'unabridged',
): Promise<Novel | null> {
  const primary = await getOfflineNovelData(novelId, preferredVersion);
  if (primary) return primary;
  const fallbackVersion: BookVersion =
    preferredVersion === 'unabridged' ? 'abridged' : 'unabridged';
  return getOfflineNovelData(novelId, fallbackVersion);
}

export async function removeOfflineBook(
  novelId: string,
  version?: BookVersion,
): Promise<void> {
  const idx = { ...loadIndex() };
  const targetVersions: BookVersion[] = version ? [version] : ['unabridged', 'abridged'];
  const urlsToMaybeDelete: string[] = [];

  for (const ver of targetVersions) {
    const key = buildOfflineBookKey(novelId, ver);
    const payload = await readPayloadFromCache(novelId, ver);
    if (payload?.mediaUrls) {
      urlsToMaybeDelete.push(...payload.mediaUrls);
    }
    delete idx[key];
    memoryPayloadFallback.delete(key);

    if (typeof caches !== 'undefined') {
      try {
        const bookCache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
        await bookCache.delete(buildPayloadCacheUrl(novelId, ver));
      } catch {
        // Ignore cache deletion error
      }
    }
  }

  if (urlsToMaybeDelete.length > 0 && typeof caches !== 'undefined') {
    try {
      const mediaCache = await caches.open(OFFLINE_MEDIA_CACHE_NAME);
      await Promise.all(urlsToMaybeDelete.map((u) => mediaCache.delete(u)));
    } catch {
      // Ignore cache deletion error
    }
  }

  persistIndex(idx);
}

export async function clearAllOfflineBooks(): Promise<void> {
  memoryPayloadFallback.clear();
  if (typeof caches !== 'undefined') {
    try {
      await Promise.all([
        caches.delete(OFFLINE_BOOKS_CACHE_NAME),
        caches.delete(OFFLINE_MEDIA_CACHE_NAME),
      ]);
    } catch {
      // Ignore cache deletion error
    }
  }
  persistIndex({});
}

export async function getOfflineStorageEstimate(): Promise<OfflineStorageEstimate> {
  const records = getOfflineBooksSnapshot();
  const offlineBooksBytes = records.reduce(
    (sum, rec) => sum + (Number.isFinite(rec.estimatedBytes) ? rec.estimatedBytes : 0),
    0,
  );

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
    } catch {
      // Ignore unsupported storage estimate
    }
  }

  return {
    usageBytes,
    quotaBytes,
    offlineBooksBytes,
    bookCount: records.length,
  };
}

export function formatOfflineBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Test helper to clear in-memory caches between unit tests.
 */
export function __resetOfflineBooksStateForTests(): void {
  indexCache = null;
  sortedSnapshotCache = null;
  memoryPayloadFallback.clear();
}
