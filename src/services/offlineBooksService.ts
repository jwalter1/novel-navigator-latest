import type { BookVersion, Chapter, Character, Novel, NovelMetadata } from '../types';
import { apiFetch } from '../lib/apiAuthFetch';
import { resolveBackendUrl } from '../lib/platform';
import { deleteFromCache, getFromCache, saveToCache } from './cacheService';

const OFFLINE_BOOKS_INDEX_KEY = 'chronicle_offline_books_index_v1';
const OFFLINE_BOOKS_CACHE_NAME = 'novel-offline-books-v1';
const OFFLINE_MEDIA_CACHE_NAME = 'novel-offline-media-v1';
const OFFLINE_AUDIO_KEY_PREFIX = 's3:';
const MAX_MEDIA_CONCURRENCY = 4;
const IMAGE_KEY_RE = /\.(?:png|jpe?g|webp|avif|gif)(?:$|\?)/i;
const AUDIO_KEY_RE = /^novels\/[^/]+\/audio\/.+\.(?:pcm|mp3|wav|ogg|m4a)$/i;

export type OfflineBookSource = 'explicit' | 'auto';

export interface OfflineDownloadOptions {
  includeText?: boolean;
  includeArtwork?: boolean;
  includeTtsAudio?: boolean;
}

export interface OfflineMediaEntryRef {
  store: 'backgrounds' | 'sprites';
  key: string;
}

export interface CachedAssetsBundleData {
  novelId: string;
  rawAssignments: Record<string, any> | null;
  assignmentSprites: Record<string, string>;
  voiceIdOverrides: Record<string, string>;
  s3Items: Array<{ key: string; url: string; lastModified?: string | null; size?: number }>;
  s3Sprites: Record<string, string>;
  fetchedAt: number;
  hadTransientError: boolean;
}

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
  includesText?: boolean;
  includesArtwork: boolean;
  artworkCount: number;
  artworkChecked?: boolean;
  includesAudio?: boolean;
  audioCount?: number;
  audioChecked?: boolean;
  chapterCount: number;
  estimatedBytes: number;
  textBytes?: number;
  artworkBytes?: number;
  audioBytes?: number;
}

export interface OfflineBookPayload {
  metadata: NovelMetadata;
  chapters: Chapter[];
  characters: Record<string, Character>;
  version: BookVersion;
  savedAt: number;
  hasText?: boolean;
  mediaUrls?: string[];
  idbMediaEntries?: OfflineMediaEntryRef[];
  audioKeys?: string[];
}

export interface OfflineDownloadProgress {
  novelId: string;
  version: BookVersion;
  phase: 'metadata' | 'text' | 'artwork' | 'audio' | 'complete';
  completed: number;
  total: number;
  currentLabel?: string;
}

export interface OfflineBulkFailure {
  novelId: string;
  title: string;
  error: string;
}

export interface OfflineBulkProgress {
  currentIndex: number;
  totalBooks: number;
  currentNovelId: string;
  currentTitle: string;
  bookPhase: OfflineDownloadProgress['phase'];
  bookCompleted: number;
  bookTotal: number;
  currentLabel: string;
  savedCount: number;
  skippedCount: number;
  failedCount: number;
  bytesDownloaded: number;
  failures: OfflineBulkFailure[];
}

export interface OfflineBulkResult {
  totalBooks: number;
  savedCount: number;
  skippedCount: number;
  failedCount: number;
  bytesDownloaded: number;
  failures: OfflineBulkFailure[];
  cancelled: boolean;
  quotaExceeded: boolean;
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
const memoryAssetsBundleFallback = new Map<string, CachedAssetsBundleData>();
let indexCache: Record<string, OfflineBookRecord> | null = null;
let sortedSnapshotCache: OfflineBookRecord[] | null = null;

export function buildOfflineBookKey(novelId: string, version: BookVersion): string {
  return `${novelId}:${version}`;
}

export function buildOfflineAudioCacheKey(s3Key: string): string {
  return `${OFFLINE_AUDIO_KEY_PREFIX}${s3Key}`;
}

export function hasOfflineText(record: OfflineBookRecord | null | undefined): boolean {
  if (!record) return false;
  if (record.includesText === false) return false;
  return true;
}

export function isOfflineRecordSatisfied(
  record: OfflineBookRecord | null | undefined,
  options: OfflineDownloadOptions,
): boolean {
  if (!record || record.source !== 'explicit') return false;
  const wantText = options.includeText !== false;
  const wantArtwork = Boolean(options.includeArtwork);
  const wantAudio = Boolean(options.includeTtsAudio);
  if (!wantText && !wantArtwork && !wantAudio) return true;
  if (wantText && !hasOfflineText(record)) return false;
  if (wantArtwork && !record.includesArtwork && !record.artworkChecked) return false;
  if (wantAudio && !record.includesAudio && !record.audioChecked) return false;
  return true;
}

export function normalizeOfflineMediaCacheKey(rawSrc: string): string {
  if (!rawSrc) return '';
  try {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const url = new URL(rawSrc, origin);
    url.searchParams.delete('t');
    url.searchParams.delete('v');
    url.searchParams.delete('assetVersion');
    return url.toString();
  } catch {
    return rawSrc.split('?')[0].split('&')[0];
  }
}

function buildPayloadCacheUrl(novelId: string, version: BookVersion): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  return `${origin}/__offline_books__/${encodeURIComponent(novelId)}/${encodeURIComponent(version)}.json`;
}

function buildAssetsBundleCacheUrl(novelId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  return `${origin}/__offline_books__/${encodeURIComponent(novelId)}/assets-bundle.json`;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name || '';
  const message = String((err as { message?: string }).message || '').toLowerCase();
  return name === 'QuotaExceededError' || message.includes('quota');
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

interface ArtworkCandidate {
  url: string;
  store: 'backgrounds' | 'sprites';
  cacheKey: string;
}

interface AudioCandidate {
  s3Key: string;
  url: string;
  estimatedSize: number;
}

function isFetchableAssetUrl(raw?: string | null): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return false;
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  );
}

function isDisallowedAssetMime(mime: string): boolean {
  const normalized = mime.toLowerCase().trim();
  return (
    normalized.startsWith('text/') ||
    normalized.includes('html') ||
    normalized.includes('json') ||
    normalized.includes('javascript') ||
    normalized.includes('xml')
  );
}

function isHtmlBytes(bytes: Uint8Array): boolean {
  let i = 0;
  while (
    i < bytes.byteLength &&
    (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)
  ) {
    i++;
  }
  if (i >= bytes.byteLength || bytes[i] !== 0x3c) return false;
  const preview = new TextDecoder()
    .decode(bytes.subarray(i, Math.min(bytes.byteLength, i + 32)))
    .toLowerCase();
  return (
    preview.startsWith('<!doctype') ||
    preview.startsWith('<html') ||
    preview.startsWith('<head') ||
    preview.startsWith('<body')
  );
}

async function isValidImageBlob(blob: Blob): Promise<boolean> {
  if (!(blob instanceof Blob) || blob.size === 0) return false;
  const type = (blob.type || '').toLowerCase().trim();
  if (type === 'image/svg+xml') return blob.size >= 16;
  if (type && isDisallowedAssetMime(type)) return false;
  if (type.startsWith('image/')) return true;

  try {
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (header.length < 4) return false;
    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const isPng =
      header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
    const isGif =
      header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38;
    const isWebp =
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50;
    return isJpeg || isPng || isGif || isWebp;
  } catch {
    return false;
  }
}

function collectNovelArtworkCandidates(
  novel: Novel | null,
  metadata: NovelMetadata,
  bundle: CachedAssetsBundleData | null,
): ArtworkCandidate[] {
  const byKey = new Map<string, ArtworkCandidate>();

  const addCandidate = (raw: string | null | undefined, store: 'backgrounds' | 'sprites') => {
    if (!isFetchableAssetUrl(raw)) return;
    const resolved = resolveBackendUrl(raw.trim());
    const cacheKey = normalizeOfflineMediaCacheKey(resolved);
    if (!cacheKey || byKey.has(cacheKey)) return;
    byKey.set(cacheKey, { url: resolved, store, cacheKey });
  };

  addCandidate(metadata?.coverImage, 'backgrounds');

  if (novel) {
    for (const chapter of novel.chapters || []) {
      for (const scene of chapter.scenes || []) {
        addCandidate(scene.background, 'backgrounds');
      }
    }
    for (const char of Object.values(novel.characters || {})) {
      addCandidate(char?.image, 'sprites');
      addCandidate(char?.avatarUrl, 'sprites');
    }
  }

  if (bundle) {
    for (const url of Object.values(bundle.assignmentSprites || {})) {
      addCandidate(url, 'sprites');
    }
    for (const url of Object.values(bundle.s3Sprites || {})) {
      addCandidate(url, 'sprites');
    }
    if (bundle.rawAssignments?.scenes && typeof bundle.rawAssignments.scenes === 'object') {
      for (const val of Object.values(bundle.rawAssignments.scenes as Record<string, unknown>)) {
        if (typeof val === 'string') {
          addCandidate(val, 'backgrounds');
        } else if (val && typeof val === 'object') {
          const obj = val as Record<string, unknown>;
          if (typeof obj.background === 'string') addCandidate(obj.background, 'backgrounds');
          if (typeof obj.url === 'string') addCandidate(obj.url, 'backgrounds');
        }
      }
    }
    for (const item of bundle.s3Items || []) {
      if (!item?.key || !item?.url || item.key.includes('_hist_')) continue;
      if (!IMAGE_KEY_RE.test(item.key)) continue;
      const store: 'backgrounds' | 'sprites' = item.key.includes('/sprites/')
        ? 'sprites'
        : 'backgrounds';
      addCandidate(item.url, store);
    }
  }

  return Array.from(byKey.values());
}

function collectNovelAudioCandidates(bundle: CachedAssetsBundleData | null): AudioCandidate[] {
  if (!bundle?.s3Items?.length) return [];
  const byKey = new Map<string, AudioCandidate>();
  for (const item of bundle.s3Items) {
    if (!item?.key || !item?.url || item.key.includes('_hist_')) continue;
    if (!AUDIO_KEY_RE.test(item.key)) continue;
    if (typeof item.size === 'number' && item.size <= 0) continue;
    if (byKey.has(item.key)) continue;
    byKey.set(item.key, {
      s3Key: item.key,
      url: resolveBackendUrl(item.url),
      estimatedSize: typeof item.size === 'number' && item.size > 0 ? item.size : 0,
    });
  }
  return Array.from(byKey.values());
}

async function writeAssetsBundleToCache(bundle: CachedAssetsBundleData): Promise<void> {
  memoryAssetsBundleFallback.set(bundle.novelId, bundle);
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
    await cache.put(
      buildAssetsBundleCacheUrl(bundle.novelId),
      new Response(JSON.stringify(bundle), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  } catch (err) {
    console.warn('[OfflineBooks] Failed to cache assets bundle:', err);
  }
}

export async function getOfflineAssetsBundle(
  novelId: string,
): Promise<CachedAssetsBundleData | null> {
  const mem = memoryAssetsBundleFallback.get(novelId);
  if (mem) return mem;
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
    const match = await cache.match(buildAssetsBundleCacheUrl(novelId));
    if (!match || !match.ok) return null;
    const parsed = (await match.json()) as CachedAssetsBundleData;
    if (!parsed || typeof parsed.novelId !== 'string') return null;
    memoryAssetsBundleFallback.set(novelId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export async function getOfflineVoiceAssignments(
  novelId: string,
): Promise<Record<string, any> | null> {
  const bundle = await getOfflineAssetsBundle(novelId);
  const voices = bundle?.rawAssignments?.voices;
  return voices && typeof voices === 'object' ? (voices as Record<string, any>) : null;
}

async function fetchAndCacheAssetsBundle(
  novelId: string,
  signal?: AbortSignal,
): Promise<CachedAssetsBundleData | null> {
  try {
    const response = await apiFetch(
      `/api/novels/${encodeURIComponent(novelId)}/assets-bundle`,
      { signal },
    );
    if (!response.ok) {
      return await getOfflineAssetsBundle(novelId);
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('json')) {
      return await getOfflineAssetsBundle(novelId);
    }
    const data = await response.json();
    if (!data?.success) {
      return await getOfflineAssetsBundle(novelId);
    }
    const bundle: CachedAssetsBundleData = {
      novelId,
      rawAssignments:
        data.rawAssignments && data.rawAssignments.novelId === novelId
          ? data.rawAssignments
          : null,
      assignmentSprites:
        data.assignmentSprites && typeof data.assignmentSprites === 'object'
          ? data.assignmentSprites
          : {},
      voiceIdOverrides:
        data.voiceIdOverrides && typeof data.voiceIdOverrides === 'object'
          ? data.voiceIdOverrides
          : {},
      s3Items: Array.isArray(data.s3Items)
        ? data.s3Items.filter(
            (item: any) => typeof item?.key === 'string' && !item.key.includes('_hist_'),
          )
        : [],
      s3Sprites:
        data.s3Sprites && typeof data.s3Sprites === 'object' ? data.s3Sprites : {},
      fetchedAt: Date.now(),
      hadTransientError: Boolean(data.hadTransientError),
    };
    if (!bundle.hadTransientError) {
      await writeAssetsBundleToCache(bundle);
    }
    return bundle;
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    return await getOfflineAssetsBundle(novelId);
  }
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
      if (isQuotaExceededError(err)) throw err;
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

async function cacheArtworkCandidate(
  mediaCache: Cache | null,
  candidate: ArtworkCandidate,
  signal?: AbortSignal,
): Promise<{ bytes: number; saved: boolean }> {
  try {
    const hasIdb = typeof indexedDB !== 'undefined';
    if (hasIdb) {
      const existingIdb = await getFromCache(candidate.store, candidate.cacheKey);
      if (existingIdb instanceof Blob && existingIdb.size > 0) {
        return { bytes: existingIdb.size, saved: true };
      }
    }
    if (mediaCache) {
      const existingCache = await mediaCache.match(candidate.url);
      if (existingCache) {
        const blob = await existingCache.blob().catch(() => null);
        if (blob && (await isValidImageBlob(blob))) {
          if (hasIdb) {
            await saveToCache(candidate.store, candidate.cacheKey, blob);
          }
          return { bytes: blob.size || 45_000, saved: true };
        }
      }
    }

    const response = await apiFetch(candidate.url, { signal });
    if (!response.ok && response.type !== 'opaque') {
      return { bytes: 0, saved: false };
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && isDisallowedAssetMime(contentType)) {
      return { bytes: 0, saved: false };
    }

    const clone = response.clone();
    const blob = await response.blob();
    if (!(await isValidImageBlob(blob))) {
      return { bytes: 0, saved: false };
    }

    if (hasIdb) {
      await saveToCache(candidate.store, candidate.cacheKey, blob);
    }
    if (mediaCache) {
      try {
        await mediaCache.put(candidate.url, clone);
      } catch (err) {
        if (isQuotaExceededError(err)) throw err;
      }
    }
    return { bytes: blob.size || 45_000, saved: true };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || isQuotaExceededError(err)) {
      throw err;
    }
    return { bytes: 0, saved: false };
  }
}

async function cacheAudioCandidate(
  candidate: AudioCandidate,
  signal?: AbortSignal,
): Promise<{ bytes: number; saved: boolean }> {
  if (typeof indexedDB === 'undefined') {
    return { bytes: 0, saved: false };
  }
  const cacheKey = buildOfflineAudioCacheKey(candidate.s3Key);
  try {
    const existing = await getFromCache('audio', cacheKey);
    if (existing instanceof Blob && existing.size > 0) {
      return { bytes: existing.size, saved: true };
    }

    const response = await apiFetch(candidate.url, { signal });
    if (!response.ok) {
      return { bytes: 0, saved: false };
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && isDisallowedAssetMime(contentType)) {
      return { bytes: 0, saved: false };
    }
    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.byteLength === 0 || isHtmlBytes(bytes)) {
      return { bytes: 0, saved: false };
    }
    const blob = new Blob([bytes], {
      type: contentType.startsWith('audio/') ? contentType : 'application/octet-stream',
    });
    await saveToCache('audio', cacheKey, blob);
    return { bytes: bytes.byteLength, saved: true };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || isQuotaExceededError(err)) {
      throw err;
    }
    return { bytes: 0, saved: false };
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
  const existingPayload = await readPayloadFromCache(novelId, version);

  const payload: OfflineBookPayload = {
    metadata: novel.metadata,
    chapters: novel.chapters,
    characters: novel.characters || {},
    version,
    savedAt: Date.now(),
    hasText: true,
    mediaUrls: existingPayload?.mediaUrls,
    idbMediaEntries: existingPayload?.idbMediaEntries,
    audioKeys: existingPayload?.audioKeys,
  };

  const textBytes = await writePayloadToCache(novelId, version, payload);
  const artworkBytes = existing?.artworkBytes ?? 0;
  const audioBytes = existing?.audioBytes ?? 0;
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
    includesText: true,
    includesArtwork: existing?.includesArtwork ?? false,
    artworkCount: existing?.artworkCount ?? 0,
    artworkChecked: existing?.artworkChecked,
    includesAudio: existing?.includesAudio ?? false,
    audioCount: existing?.audioCount ?? 0,
    audioChecked: existing?.audioChecked,
    chapterCount: novel.chapters.length,
    textBytes,
    artworkBytes,
    audioBytes,
    estimatedBytes: existing?.source === 'explicit'
      ? Math.max(existing.estimatedBytes, textBytes + artworkBytes + audioBytes)
      : textBytes,
  };

  persistIndex(nextIndex);
}

/**
 * Explicitly downloads and caches a novel's selected components (text, images,
 * and/or pre-generated cached TTS audio from S3 — never invoking ElevenLabs)
 * so the user can read and listen reliably without an internet connection.
 */
export async function saveBookForOffline(
  novel: Novel | null,
  options?: OfflineDownloadOptions & {
    metadataFallback?: NovelMetadata;
    version?: BookVersion;
    signal?: AbortSignal;
    onProgress?: (progress: OfflineDownloadProgress) => void;
  },
): Promise<OfflineBookRecord> {
  const metadata = novel?.metadata ?? options?.metadataFallback;
  if (!metadata?.id) {
    throw new Error('Cannot save an empty book for offline reading.');
  }

  const novelId = metadata.id;
  const version: BookVersion =
    novel?.version === 'abridged' || novel?.version === 'unabridged'
      ? novel.version
      : options?.version === 'abridged'
        ? 'abridged'
        : 'unabridged';
  const includeText = options?.includeText !== false;
  const includeArtwork = Boolean(options?.includeArtwork);
  const includeTtsAudio = Boolean(options?.includeTtsAudio);
  const signal = options?.signal;

  if (!includeText && !includeArtwork && !includeTtsAudio) {
    throw new Error('Select at least one option (text, images, or cached TTS audio).');
  }

  if (signal?.aborted) {
    throw new DOMException('Offline download cancelled', 'AbortError');
  }

  const key = buildOfflineBookKey(novelId, version);
  const existingRecord = loadIndex()[key];
  const existingPayload = await readPayloadFromCache(novelId, version);

  let bundle: CachedAssetsBundleData | null = null;
  if (includeArtwork || includeTtsAudio || includeText) {
    options?.onProgress?.({
      novelId,
      version,
      phase: 'metadata',
      completed: 0,
      total: 1,
      currentLabel: `Checking cached assets for "${metadata.title}"…`,
    });
    bundle = await fetchAndCacheAssetsBundle(novelId, signal);
  }

  const artworkCandidates = includeArtwork
    ? collectNovelArtworkCandidates(novel, metadata, bundle)
    : [];
  const audioCandidates = includeTtsAudio ? collectNovelAudioCandidates(bundle) : [];
  const textSteps = includeText && novel ? 1 : 0;
  const totalSteps = Math.max(1, textSteps + artworkCandidates.length + audioCandidates.length);
  let completedSteps = 0;

  let textBytes = existingRecord?.textBytes ?? 0;
  let artworkBytes = existingRecord?.artworkBytes ?? 0;
  let cachedArtworkCount = existingRecord?.artworkCount ?? 0;
  let audioBytes = existingRecord?.audioBytes ?? 0;
  let cachedAudioCount = existingRecord?.audioCount ?? 0;
  let artworkChecked = existingRecord?.artworkChecked ?? false;
  let audioChecked = existingRecord?.audioChecked ?? false;

  const hasSavedText = includeText
    ? Boolean(novel)
    : Boolean(existingPayload?.hasText !== false && existingPayload?.chapters?.length);

  const trackedMediaUrls = new Set<string>(existingPayload?.mediaUrls ?? []);
  const trackedIdbEntriesMap = new Map<string, OfflineMediaEntryRef>();
  for (const ref of existingPayload?.idbMediaEntries ?? []) {
    trackedIdbEntriesMap.set(`${ref.store}:${ref.key}`, ref);
  }
  const trackedAudioKeys = new Set<string>(existingPayload?.audioKeys ?? []);

  if (includeText && novel) {
    options?.onProgress?.({
      novelId,
      version,
      phase: 'text',
      completed: completedSteps,
      total: totalSteps,
      currentLabel: `Saving "${novel.metadata.title}" text & chapters…`,
    });
    const textPayload: OfflineBookPayload = {
      metadata: novel.metadata,
      chapters: novel.chapters,
      characters: novel.characters || {},
      version,
      savedAt: Date.now(),
      hasText: true,
      mediaUrls: Array.from(trackedMediaUrls),
      idbMediaEntries: Array.from(trackedIdbEntriesMap.values()),
      audioKeys: Array.from(trackedAudioKeys),
    };
    textBytes = await writePayloadToCache(novelId, version, textPayload);
    completedSteps += 1;
  }

  if (includeArtwork) {
    artworkBytes = 0;
    cachedArtworkCount = 0;
    if (artworkCandidates.length > 0) {
      options?.onProgress?.({
        novelId,
        version,
        phase: 'artwork',
        completed: completedSteps,
        total: totalSteps,
        currentLabel: `Caching ${artworkCandidates.length} cover, scene & character images…`,
      });
      const mediaCache =
        typeof caches !== 'undefined'
          ? await caches.open(OFFLINE_MEDIA_CACHE_NAME).catch(() => null)
          : null;
      let cursor = 0;
      let completedArtwork = 0;

      const worker = async () => {
        while (cursor < artworkCandidates.length) {
          if (signal?.aborted) {
            throw new DOMException('Offline download cancelled', 'AbortError');
          }
          const idx = cursor++;
          const candidate = artworkCandidates[idx];
          const res = await cacheArtworkCandidate(mediaCache, candidate, signal);
          if (res.saved) {
            artworkBytes += res.bytes;
            cachedArtworkCount += 1;
            trackedMediaUrls.add(candidate.url);
            trackedIdbEntriesMap.set(`${candidate.store}:${candidate.cacheKey}`, {
              store: candidate.store,
              key: candidate.cacheKey,
            });
          }
          completedArtwork += 1;
          completedSteps += 1;
          options?.onProgress?.({
            novelId,
            version,
            phase: 'artwork',
            completed: completedSteps,
            total: totalSteps,
            currentLabel: `Caching images (${completedArtwork}/${artworkCandidates.length})…`,
          });
        }
      };

      const workerCount = Math.min(MAX_MEDIA_CONCURRENCY, artworkCandidates.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }
    artworkChecked = Boolean(bundle && !bundle.hadTransientError) || cachedArtworkCount > 0;
  }

  if (includeTtsAudio) {
    audioBytes = 0;
    cachedAudioCount = 0;
    if (audioCandidates.length > 0) {
      options?.onProgress?.({
        novelId,
        version,
        phase: 'audio',
        completed: completedSteps,
        total: totalSteps,
        currentLabel: `Caching ${audioCandidates.length} pre-generated TTS audio clips…`,
      });
      let cursor = 0;
      let completedAudio = 0;

      const worker = async () => {
        while (cursor < audioCandidates.length) {
          if (signal?.aborted) {
            throw new DOMException('Offline download cancelled', 'AbortError');
          }
          const idx = cursor++;
          const candidate = audioCandidates[idx];
          const res = await cacheAudioCandidate(candidate, signal);
          if (res.saved) {
            audioBytes += res.bytes;
            cachedAudioCount += 1;
            trackedAudioKeys.add(candidate.s3Key);
          }
          completedAudio += 1;
          completedSteps += 1;
          options?.onProgress?.({
            novelId,
            version,
            phase: 'audio',
            completed: completedSteps,
            total: totalSteps,
            currentLabel: `Caching TTS audio (${completedAudio}/${audioCandidates.length})…`,
          });
        }
      };

      const workerCount = Math.min(MAX_MEDIA_CONCURRENCY, audioCandidates.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }
    audioChecked = Boolean(bundle && !bundle.hadTransientError);
  }

  // Persist final payload including updated media/audio references so cleanup stays accurate.
  const finalPayload: OfflineBookPayload = {
    metadata: includeText && novel ? novel.metadata : existingPayload?.metadata ?? metadata,
    chapters: includeText && novel ? novel.chapters : existingPayload?.chapters ?? [],
    characters: includeText && novel ? novel.characters || {} : existingPayload?.characters ?? {},
    version,
    savedAt: Date.now(),
    hasText: hasSavedText,
    mediaUrls: Array.from(trackedMediaUrls),
    idbMediaEntries: Array.from(trackedIdbEntriesMap.values()),
    audioKeys: Array.from(trackedAudioKeys),
  };
  await writePayloadToCache(novelId, version, finalPayload);

  const record: OfflineBookRecord = {
    key,
    novelId,
    version,
    title: finalPayload.metadata.title,
    author: finalPayload.metadata.author,
    coverImage: finalPayload.metadata.coverImage,
    accentColor: finalPayload.metadata.accentColor,
    savedAt: Date.now(),
    source: 'explicit',
    includesText: hasSavedText,
    includesArtwork: includeArtwork
      ? cachedArtworkCount > 0
      : existingRecord?.includesArtwork ?? false,
    artworkCount: cachedArtworkCount,
    artworkChecked,
    includesAudio: includeTtsAudio
      ? cachedAudioCount > 0
      : existingRecord?.includesAudio ?? false,
    audioCount: cachedAudioCount,
    audioChecked,
    chapterCount: finalPayload.chapters.length,
    textBytes,
    artworkBytes,
    audioBytes,
    estimatedBytes: textBytes + artworkBytes + audioBytes,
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

/**
 * Downloads all eligible novels sequentially with the requested asset options
 * (text, images, and/or cached TTS audio). Skips books already satisfying all
 * requested options, continues past per-book errors, and stops cleanly on
 * cancellation or browser storage quota exhaustion.
 */
export async function downloadAllBooksForOffline(params: {
  novels: NovelMetadata[];
  options: OfflineDownloadOptions;
  resolveVersion?: (meta: NovelMetadata) => BookVersion;
  loadNovel: (novelId: string, version: BookVersion) => Promise<Novel | null>;
  signal?: AbortSignal;
  onProgress?: (progress: OfflineBulkProgress) => void;
}): Promise<OfflineBulkResult> {
  const { novels, options, loadNovel, signal, onProgress } = params;
  const resolveVersion =
    params.resolveVersion ??
    ((meta: NovelMetadata): BookVersion => {
      if (meta.allowedVersions && meta.allowedVersions.length > 0) {
        return meta.allowedVersions.includes('unabridged')
          ? 'unabridged'
          : meta.allowedVersions[0];
      }
      return 'unabridged';
    });

  const eligible = novels.filter((n) => n && n.available !== false);
  const failures: OfflineBulkFailure[] = [];
  let savedCount = 0;
  let skippedCount = 0;
  let bytesDownloaded = 0;
  let cancelled = false;
  let quotaExceeded = false;

  const emitProgress = (
    currentIndex: number,
    meta: NovelMetadata,
    bookPhase: OfflineDownloadProgress['phase'],
    bookCompleted: number,
    bookTotal: number,
    currentLabel: string,
  ) => {
    onProgress?.({
      currentIndex,
      totalBooks: eligible.length,
      currentNovelId: meta.id,
      currentTitle: meta.title,
      bookPhase,
      bookCompleted,
      bookTotal,
      currentLabel,
      savedCount,
      skippedCount,
      failedCount: failures.length,
      bytesDownloaded,
      failures: [...failures],
    });
  };

  for (let i = 0; i < eligible.length; i++) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }

    const meta = eligible[i];
    const version = resolveVersion(meta);
    const existing = getOfflineBookRecord(meta.id, version);

    if (isOfflineRecordSatisfied(existing, options)) {
      skippedCount += 1;
      emitProgress(
        i + 1,
        meta,
        'complete',
        1,
        1,
        `Skipping "${meta.title}" (already downloaded)`,
      );
      continue;
    }

    const prevBytes = existing?.estimatedBytes ?? 0;
    const needNovelPayload =
      options.includeText !== false ||
      (Boolean(options.includeArtwork) && !existing);

    try {
      let novel: Novel | null = null;
      if (needNovelPayload) {
        emitProgress(
          i + 1,
          meta,
          'text',
          0,
          1,
          `Loading "${meta.title}"…`,
        );
        novel = await loadNovel(meta.id, version);
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        if (!novel && options.includeText !== false) {
          throw new Error(`Could not load "${meta.title}" data.`);
        }
      }

      const saved = await saveBookForOffline(novel, {
        ...options,
        metadataFallback: meta,
        version,
        signal,
        onProgress: (p) => {
          emitProgress(
            i + 1,
            meta,
            p.phase,
            p.completed,
            p.total,
            p.currentLabel || `Saving "${meta.title}"…`,
          );
        },
      });

      savedCount += 1;
      bytesDownloaded += Math.max(0, saved.estimatedBytes - prevBytes);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
        cancelled = true;
        break;
      }
      if (isQuotaExceededError(err)) {
        quotaExceeded = true;
        failures.push({
          novelId: meta.id,
          title: meta.title,
          error: 'Browser storage quota reached. Free up space or disable images/audio.',
        });
        break;
      }
      failures.push({
        novelId: meta.id,
        title: meta.title,
        error: err instanceof Error ? err.message : 'Download failed.',
      });
    }
  }

  return {
    totalBooks: eligible.length,
    savedCount,
    skippedCount,
    failedCount: failures.length,
    bytesDownloaded,
    failures,
    cancelled,
    quotaExceeded,
  };
}

export async function getOfflineNovelData(
  novelId: string,
  version: BookVersion,
): Promise<Novel | null> {
  const payload = await readPayloadFromCache(novelId, version);
  if (!payload || payload.hasText === false || !Array.isArray(payload.chapters) || payload.chapters.length === 0) {
    return null;
  }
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
  const urlsToMaybeDelete = new Set<string>();
  const idbEntriesToMaybeDelete = new Map<string, OfflineMediaEntryRef>();
  const audioKeysToMaybeDelete = new Set<string>();

  for (const ver of targetVersions) {
    const key = buildOfflineBookKey(novelId, ver);
    const payload = await readPayloadFromCache(novelId, ver);
    if (payload?.mediaUrls) {
      for (const u of payload.mediaUrls) urlsToMaybeDelete.add(u);
    }
    if (payload?.idbMediaEntries) {
      for (const ref of payload.idbMediaEntries) {
        idbEntriesToMaybeDelete.set(`${ref.store}:${ref.key}`, ref);
      }
    }
    if (payload?.audioKeys) {
      for (const k of payload.audioKeys) audioKeysToMaybeDelete.add(k);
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

  // Keep shared media/audio keys referenced by remaining offline book records
  const remainingRecords = Object.values(idx);
  const stillHasNovel = remainingRecords.some((r) => r.novelId === novelId);
  if (!stillHasNovel) {
    memoryAssetsBundleFallback.delete(novelId);
    if (typeof caches !== 'undefined') {
      try {
        const bookCache = await caches.open(OFFLINE_BOOKS_CACHE_NAME);
        await bookCache.delete(buildAssetsBundleCacheUrl(novelId));
      } catch {
        // Ignore cache deletion error
      }
    }
  }

  for (const rec of remainingRecords) {
    const other = await readPayloadFromCache(rec.novelId, rec.version);
    if (!other) continue;
    for (const u of other.mediaUrls ?? []) urlsToMaybeDelete.delete(u);
    for (const ref of other.idbMediaEntries ?? []) {
      idbEntriesToMaybeDelete.delete(`${ref.store}:${ref.key}`);
    }
    for (const k of other.audioKeys ?? []) audioKeysToMaybeDelete.delete(k);
  }

  if (urlsToMaybeDelete.size > 0 && typeof caches !== 'undefined') {
    try {
      const mediaCache = await caches.open(OFFLINE_MEDIA_CACHE_NAME);
      await Promise.all(Array.from(urlsToMaybeDelete).map((u) => mediaCache.delete(u)));
    } catch {
      // Ignore cache deletion error
    }
  }

  if (typeof indexedDB !== 'undefined') {
    const idbDeletes: Promise<unknown>[] = [];
    for (const ref of idbEntriesToMaybeDelete.values()) {
      idbDeletes.push(deleteFromCache(ref.store, ref.key).catch(() => {}));
    }
    for (const s3Key of audioKeysToMaybeDelete) {
      idbDeletes.push(
        deleteFromCache('audio', buildOfflineAudioCacheKey(s3Key)).catch(() => {}),
      );
    }
    if (idbDeletes.length > 0) {
      await Promise.all(idbDeletes);
    }
  }

  persistIndex(idx);
}

export async function clearAllOfflineBooks(): Promise<void> {
  const existingRecords = Object.values(loadIndex());
  const idbDeletes: Promise<unknown>[] = [];

  if (typeof indexedDB !== 'undefined') {
    const seenEntries = new Set<string>();
    const seenAudio = new Set<string>();
    for (const rec of existingRecords) {
      const payload = await readPayloadFromCache(rec.novelId, rec.version);
      if (!payload) continue;
      for (const ref of payload.idbMediaEntries ?? []) {
        const refKey = `${ref.store}:${ref.key}`;
        if (seenEntries.has(refKey)) continue;
        seenEntries.add(refKey);
        idbDeletes.push(deleteFromCache(ref.store, ref.key).catch(() => {}));
      }
      for (const s3Key of payload.audioKeys ?? []) {
        if (seenAudio.has(s3Key)) continue;
        seenAudio.add(s3Key);
        idbDeletes.push(
          deleteFromCache('audio', buildOfflineAudioCacheKey(s3Key)).catch(() => {}),
        );
      }
    }
  }

  memoryPayloadFallback.clear();
  memoryAssetsBundleFallback.clear();

  if (idbDeletes.length > 0) {
    await Promise.all(idbDeletes);
  }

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
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Test helper to clear in-memory caches between unit tests.
 */
export function __resetOfflineBooksStateForTests(): void {
  indexCache = null;
  sortedSnapshotCache = null;
  memoryPayloadFallback.clear();
  memoryAssetsBundleFallback.clear();
}
