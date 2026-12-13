import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { getFromCache, saveToCache, deleteFromCache } from '../services/cacheService';
import { apiFetch } from '../lib/apiAuthFetch';
import { resolveBackendUrl, resolveDirectMediaUrl } from '../lib/platform';
import { MEMORY_BUDGET } from '../lib/memoryBudget';
import { Loader2, Image as ImageIcon } from 'lucide-react';

export type AssetStoreType = 'backgrounds' | 'sprites' | 'audio';

const MAX_MEMORY_BLOBS = MEMORY_BUDGET.maxMemoryAssetBlobs;
const MAX_CONCURRENT_NETWORK_FETCHES = 8;
interface CachedMemoryEntry {
  blob: Blob;
  objectUrl: string;
}
const MEMORY_BLOB_CACHE = new Map<string, CachedMemoryEntry>();
const IN_FLIGHT_ASSET_FETCHES = new Map<string, Promise<Blob | null>>();
const DECODED_IMAGE_URLS = new Set<string>();
const MISSING_ASSET_TTL_MS = 5 * 60 * 1000;
const MISSING_ASSET_CACHE = new Map<string, number>();

function isKnownMissingAsset(store: AssetStoreType, src: string): boolean {
  const missingKey = `${store}:${src}`;
  const expiresAt = MISSING_ASSET_CACHE.get(missingKey);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    MISSING_ASSET_CACHE.delete(missingKey);
    return false;
  }
  return true;
}

function markAssetMissing(store: AssetStoreType, src: string): void {
  MISSING_ASSET_CACHE.set(`${store}:${src}`, Date.now() + MISSING_ASSET_TTL_MS);
  if (MISSING_ASSET_CACHE.size > 1000) {
    const oldestKey = MISSING_ASSET_CACHE.keys().next().value;
    if (oldestKey) MISSING_ASSET_CACHE.delete(oldestKey);
  }
}

function clearMissingAsset(store?: AssetStoreType, srcOrKey?: string): void {
  if (!store && !srcOrKey) {
    MISSING_ASSET_CACHE.clear();
    return;
  }
  if (store && srcOrKey) {
    MISSING_ASSET_CACHE.delete(`${store}:${srcOrKey}`);
    const normalized = normalizeAssetCacheKey(srcOrKey);
    for (const key of Array.from(MISSING_ASSET_CACHE.keys())) {
      if (key.startsWith(`${store}:`) && normalizeAssetCacheKey(key.slice(store.length + 1)) === normalized) {
        MISSING_ASSET_CACHE.delete(key);
      }
    }
    return;
  }
  if (store) {
    for (const key of Array.from(MISSING_ASSET_CACHE.keys())) {
      if (key.startsWith(`${store}:`)) {
        MISSING_ASSET_CACHE.delete(key);
      }
    }
  }
}

function predecodeImageUrl(store: AssetStoreType, objectUrl: string): void {
  if (
    (store !== 'backgrounds' && store !== 'sprites') ||
    !objectUrl ||
    typeof Image === 'undefined' ||
    DECODED_IMAGE_URLS.has(objectUrl)
  ) {
    return;
  }
  DECODED_IMAGE_URLS.add(objectUrl);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = objectUrl;
    if (typeof img.decode === 'function') {
      void img.decode().catch(() => {
        DECODED_IMAGE_URLS.delete(objectUrl);
      });
    }
  } catch {
    DECODED_IMAGE_URLS.delete(objectUrl);
  }
}

// Lightweight concurrency semaphore so mounting 135+ landing cards never floods
// the browser or backend proxy with simultaneous network fetches.
let activeNetworkFetches = 0;
const networkFetchQueue: Array<() => void> = [];

function acquireNetworkSlot(): Promise<void> {
  if (activeNetworkFetches < MAX_CONCURRENT_NETWORK_FETCHES) {
    activeNetworkFetches += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    networkFetchQueue.push(() => {
      activeNetworkFetches += 1;
      resolve();
    });
  });
}

function releaseNetworkSlot(): void {
  activeNetworkFetches = Math.max(0, activeNetworkFetches - 1);
  const next = networkFetchQueue.shift();
  if (next) next();
}

export function normalizeAssetCacheKey(src: string): string {
  if (!src) return '';
  try {
    const url = new URL(src, window.location.origin);
    url.searchParams.delete('t');
    url.searchParams.delete('v');
    url.searchParams.delete('assetVersion');
    return url.toString();
  } catch {
    return src.split('?')[0].split('&')[0];
  }
}

function isDisallowedMimeType(mime: string): boolean {
  const normalized = mime.toLowerCase().trim();
  return (
    normalized.startsWith('text/') ||
    normalized.includes('html') ||
    normalized.includes('json') ||
    normalized.includes('javascript') ||
    normalized.includes('xml')
  );
}

async function isValidAssetBlob(
  value: unknown,
  store: AssetStoreType,
): Promise<boolean> {
  if (!(value instanceof Blob) || value.size === 0) return false;

  const type = (value.type || '').toLowerCase().trim();
  if (store === 'backgrounds' || store === 'sprites') {
    if (type === 'image/svg+xml') return value.size >= 16;
    if (type && isDisallowedMimeType(type)) return false;
    if (type.startsWith('image/')) return true;

    // Unknown/octet-stream MIME: verify image magic bytes so SPA HTML fallbacks
    // or truncated error bodies are never treated as valid images.
    try {
      const header = new Uint8Array(await value.slice(0, 12).arrayBuffer());
      if (header.length < 4) return false;
      const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
      const isPng =
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47;
      const isGif =
        header[0] === 0x47 &&
        header[1] === 0x49 &&
        header[2] === 0x46 &&
        header[3] === 0x38;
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

  // Audio store
  if (type && isDisallowedMimeType(type)) return false;
  return type.startsWith('audio/') || type === '' || type === 'application/octet-stream';
}

async function purgeFromServiceWorkerCaches(src: string): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    const absoluteUrl = new URL(src, window.location.origin).toString();
    await Promise.all(
      cacheNames.map(async (name) => {
        try {
          const cache = await window.caches.open(name);
          await cache.delete(src, { ignoreSearch: true });
          await cache.delete(absoluteUrl, { ignoreSearch: true });
        } catch {
          // Ignore individual cache errors
        }
      }),
    );
  } catch {
    // Ignore CacheStorage errors
  }
}

function getMemoryEntry(store: AssetStoreType, cacheKey: string): CachedMemoryEntry | null {
  const fullKey = `${store}:${cacheKey}`;
  const existing = MEMORY_BLOB_CACHE.get(fullKey);
  if (!existing) return null;
  // Refresh LRU order
  MEMORY_BLOB_CACHE.delete(fullKey);
  MEMORY_BLOB_CACHE.set(fullKey, existing);
  return existing;
}

/**
 * Returns the shared, already-decoded object URL for an asset if it is hot in RAM.
 * Allows stage/reader views to reuse CachedAsset's objectUrl without duplicating blobs
 * or triggering redundant image decodes.
 */
export function getCachedAssetObjectUrl(
  rawSrc: string,
  store: AssetStoreType = 'backgrounds',
): string | null {
  if (typeof rawSrc !== 'string' || !rawSrc) return null;
  if (rawSrc.startsWith('blob:') || rawSrc.startsWith('data:')) return rawSrc;
  const src = resolveBackendUrl(rawSrc);
  const entry = getMemoryEntry(store, normalizeAssetCacheKey(src));
  return entry ? entry.objectUrl : null;
}

function setMemoryBlob(store: AssetStoreType, cacheKey: string, blob: Blob): CachedMemoryEntry {
  const fullKey = `${store}:${cacheKey}`;
  const existing = MEMORY_BLOB_CACHE.get(fullKey);
  if (existing) {
    if (existing.blob === blob) {
      MEMORY_BLOB_CACHE.delete(fullKey);
      MEMORY_BLOB_CACHE.set(fullKey, existing);
      return existing;
    }
    URL.revokeObjectURL(existing.objectUrl);
    DECODED_IMAGE_URLS.delete(existing.objectUrl);
    MEMORY_BLOB_CACHE.delete(fullKey);
  }
  const entry: CachedMemoryEntry = {
    blob,
    objectUrl: URL.createObjectURL(blob),
  };
  MEMORY_BLOB_CACHE.set(fullKey, entry);
  while (MEMORY_BLOB_CACHE.size > MAX_MEMORY_BLOBS) {
    const oldestKey = MEMORY_BLOB_CACHE.keys().next().value;
    if (!oldestKey) break;
    const evicted = MEMORY_BLOB_CACHE.get(oldestKey);
    if (evicted) {
      URL.revokeObjectURL(evicted.objectUrl);
      DECODED_IMAGE_URLS.delete(evicted.objectUrl);
    }
    MEMORY_BLOB_CACHE.delete(oldestKey);
  }
  return entry;
}

export function evictAssetFromMemoryCache(
  store?: AssetStoreType,
  srcOrKey?: string,
) {
  clearMissingAsset(store, srcOrKey);
  if (!store && !srcOrKey) {
    for (const entry of MEMORY_BLOB_CACHE.values()) {
      URL.revokeObjectURL(entry.objectUrl);
      DECODED_IMAGE_URLS.delete(entry.objectUrl);
    }
    MEMORY_BLOB_CACHE.clear();
    DECODED_IMAGE_URLS.clear();
    return;
  }
  if (store && srcOrKey) {
    const cacheKey = normalizeAssetCacheKey(srcOrKey);
    const fullKey = `${store}:${cacheKey}`;
    const existing = MEMORY_BLOB_CACHE.get(fullKey);
    if (existing) {
      URL.revokeObjectURL(existing.objectUrl);
      DECODED_IMAGE_URLS.delete(existing.objectUrl);
      MEMORY_BLOB_CACHE.delete(fullKey);
    }
    return;
  }
  if (store) {
    for (const k of Array.from(MEMORY_BLOB_CACHE.keys())) {
      if (k.startsWith(`${store}:`)) {
        const existing = MEMORY_BLOB_CACHE.get(k);
        if (existing) {
          URL.revokeObjectURL(existing.objectUrl);
          DECODED_IMAGE_URLS.delete(existing.objectUrl);
        }
        MEMORY_BLOB_CACHE.delete(k);
      }
    }
  }
}

/**
 * Evicts an asset URL from in-memory blob cache, IndexedDB, and Service Worker caches
 * so regenerated or refreshed covers never render a stale cached image.
 */
export async function invalidateCachedImageUrl(
  rawSrc?: string,
  store: AssetStoreType = 'backgrounds',
): Promise<void> {
  if (typeof rawSrc !== 'string' || !rawSrc || rawSrc.startsWith('blob:') || rawSrc.startsWith('data:')) {
    return;
  }
  const src = resolveBackendUrl(rawSrc);
  const directSrc = resolveDirectMediaUrl(rawSrc);
  const cacheKey = normalizeAssetCacheKey(src);
  evictAssetFromMemoryCache(store, src);
  if (directSrc && directSrc !== src) {
    evictAssetFromMemoryCache(store, directSrc);
  }
  await Promise.all([
    deleteFromCache(store, cacheKey).catch(() => {}),
    purgeFromServiceWorkerCaches(src),
    directSrc && directSrc !== src ? purgeFromServiceWorkerCaches(directSrc) : Promise.resolve(),
  ]);
}

function appendCacheBuster(src: string): string {
  try {
    const url = new URL(src, window.location.origin);
    url.searchParams.set('cb', String(Date.now()));
    return url.origin === window.location.origin
      ? `${url.pathname}${url.search}`
      : url.toString();
  } catch {
    const sep = src.includes('?') ? '&' : '?';
    return `${src}${sep}cb=${Date.now()}`;
  }
}

export async function preloadCachedAsset(
  rawSrc: string,
  store: AssetStoreType = 'backgrounds',
  forceFresh = false,
): Promise<Blob | null> {
  if (typeof rawSrc !== 'string' || !rawSrc || rawSrc.startsWith('blob:') || rawSrc.startsWith('data:')) {
    return null;
  }

  const src = resolveBackendUrl(rawSrc);
  const cacheKey = normalizeAssetCacheKey(src);
  const fullKey = `${store}:${cacheKey}`;

  if (forceFresh) {
    evictAssetFromMemoryCache(store, src);
  } else {
    const memEntry = getMemoryEntry(store, cacheKey);
    if (memEntry) {
      predecodeImageUrl(store, memEntry.objectUrl);
      return memEntry.blob;
    }
    if (isKnownMissingAsset(store, src)) {
      return null;
    }
  }

  const existingPromise = !forceFresh ? IN_FLIGHT_ASSET_FETCHES.get(fullKey) : undefined;
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<Blob | null> => {
    try {
      let needsFreshBypass = forceFresh;

      if (!forceFresh) {
        const cachedBlob = await getFromCache(store, cacheKey);
        if (cachedBlob) {
          if (await isValidAssetBlob(cachedBlob, store)) {
            const memEntry = setMemoryBlob(store, cacheKey, cachedBlob);
            predecodeImageUrl(store, memEntry.objectUrl);
            return cachedBlob;
          }
          // Self-heal: purge corrupted/HTML cached blobs (e.g. from prior SPA 200 fallback)
          await deleteFromCache(store, cacheKey);
          await purgeFromServiceWorkerCaches(src);
          needsFreshBypass = true;
        }
      } else {
        await deleteFromCache(store, cacheKey);
        await purgeFromServiceWorkerCaches(src);
      }

      await acquireNetworkSlot();
      try {
        const fetchUrl = needsFreshBypass ? appendCacheBuster(src) : src;
        const response = await apiFetch(
          fetchUrl,
          needsFreshBypass ? { cache: 'no-store' } : undefined,
        );
        if (!response.ok) {
          if (response.status === 404) {
            markAssetMissing(store, src);
          }
          return null;
        }

        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType && isDisallowedMimeType(contentType)) {
          // If a stale SW or browser cache returned HTML, retry once with cache bust
          if (!needsFreshBypass) {
            await purgeFromServiceWorkerCaches(src);
            const retryRes = await apiFetch(appendCacheBuster(src), { cache: 'no-store' });
            if (!retryRes.ok) return null;
            const retryType = (retryRes.headers.get('content-type') || '').toLowerCase();
            if (retryType && isDisallowedMimeType(retryType)) return null;
            const retryBlob = await retryRes.blob();
            if (!(await isValidAssetBlob(retryBlob, store))) return null;
            const retryEntry = setMemoryBlob(store, cacheKey, retryBlob);
            predecodeImageUrl(store, retryEntry.objectUrl);
            void saveToCache(store, cacheKey, retryBlob);
            return retryBlob;
          }
          return null;
        }

        const blob = await response.blob();
        if (!(await isValidAssetBlob(blob, store))) {
          return null;
        }

        clearMissingAsset(store, src);
        const entry = setMemoryBlob(store, cacheKey, blob);
        predecodeImageUrl(store, entry.objectUrl);
        void saveToCache(store, cacheKey, blob);
        return blob;
      } finally {
        releaseNetworkSlot();
      }
    } catch {
      return null;
    } finally {
      IN_FLIGHT_ASSET_FETCHES.delete(fullKey);
    }
  })();

  IN_FLIGHT_ASSET_FETCHES.set(fullKey, task);
  return task;
}

interface CachedAssetProps {
  src: string;
  alt: string;
  className?: string;
  refreshKey?: number;
  onError?: (e: React.SyntheticEvent<HTMLImageElement, Event>) => void;
  onClick?: (e: React.MouseEvent<HTMLImageElement, MouseEvent>) => void;
  store?: AssetStoreType;
  skipCache?: boolean;
  /** Suppresses the loading spinner and error icon placeholder (useful for layered avatars/thumbnails). */
  hideSpinner?: boolean;
  /** Fades the image in only after it has loaded/decoded when transitioning from an uncached state. */
  smoothFade?: boolean;
}

function resolveInitialUrl(
  src: string,
  store: AssetStoreType,
  skipCache: boolean,
): string | null {
  if (typeof src !== 'string' || !src) return null;
  if (skipCache || src.startsWith('blob:') || src.startsWith('data:')) return src;
  const entry = getMemoryEntry(store, normalizeAssetCacheKey(src));
  return entry ? entry.objectUrl : null;
}

export const CachedAsset: React.FC<CachedAssetProps> = ({
  src: rawSrc,
  alt,
  className,
  refreshKey,
  onError,
  onClick,
  store = 'backgrounds',
  skipCache = false,
  hideSpinner = false,
  smoothFade = false,
}) => {
  const src = typeof rawSrc === 'string' ? resolveBackendUrl(rawSrc) : rawSrc;
  const directImgSrc = typeof rawSrc === 'string' ? resolveDirectMediaUrl(rawSrc) : rawSrc;
  const initialUrl = resolveInitialUrl(skipCache ? directImgSrc : src, store, skipCache);
  const [displayUrl, setDisplayUrl] = useState<string | null>(() => initialUrl);
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof src !== 'string' || !src) return false;
    return !initialUrl;
  });
  const [imgLoaded, setImgLoaded] = useState<boolean>(() => Boolean(initialUrl));
  const [error, setError] = useState(false);
  const displayUrlRef = useRef<string | null>(displayUrl);
  displayUrlRef.current = displayUrl;
  const lastRefreshKeyRef = useRef(refreshKey);
  const hasAutoRetriedRef = useRef(false);

  // Synchronously promote already-cached object URLs before browser paint to avoid spinner flash
  useLayoutEffect(() => {
    if (typeof src !== 'string' || !src) return;
    if (skipCache || src.startsWith('blob:') || src.startsWith('data:')) {
      setDisplayUrl(skipCache ? directImgSrc : src);
      setError(false);
      setLoading(false);
      setImgLoaded(true);
      return;
    }

    const isFreshRequest = refreshKey !== undefined && refreshKey !== lastRefreshKeyRef.current;
    if (isFreshRequest) return;

    const entry = getMemoryEntry(store, normalizeAssetCacheKey(src));
    if (entry) {
      setDisplayUrl(entry.objectUrl);
      setError(false);
      setLoading(false);
      setImgLoaded(true);
    }
  }, [src, directImgSrc, refreshKey, store, skipCache]);

  useEffect(() => {
    let active = true;
    hasAutoRetriedRef.current = false;

    if (typeof src !== 'string' || !src) {
      setDisplayUrl(null);
      setLoading(false);
      setImgLoaded(false);
      return;
    }

    const load = async () => {
      if (skipCache || src.startsWith('blob:') || src.startsWith('data:')) {
        setDisplayUrl(skipCache ? directImgSrc : src);
        setError(false);
        setLoading(false);
        return;
      }

      const cacheKey = normalizeAssetCacheKey(src);
      const isFreshRequest = refreshKey !== undefined && refreshKey !== lastRefreshKeyRef.current;
      lastRefreshKeyRef.current = refreshKey;

      if (!isFreshRequest) {
        const entry = getMemoryEntry(store, cacheKey);
        if (entry) {
          if (active) {
            setDisplayUrl(entry.objectUrl);
            setError(false);
            setLoading(false);
            setImgLoaded(true);
          }
          return;
        }
        if (isKnownMissingAsset(store, src)) {
          if (active) {
            setError(true);
            setLoading(false);
            setDisplayUrl(hideSpinner ? null : src);
          }
          return;
        }
      }

      // Keep any currently displayed image visible during background refreshes (stale-while-revalidate)
      if (!displayUrlRef.current) {
        setLoading(true);
      }
      setError(false);

      try {
        const blob = await preloadCachedAsset(src, store, isFreshRequest);
        if (!active) return;

        if (blob) {
          const entry = getMemoryEntry(store, cacheKey) || setMemoryBlob(store, cacheKey, blob);
          setDisplayUrl(entry.objectUrl);
          setError(false);
          setLoading(false);
          return;
        }

        // Fallback when 404 or fetch miss occurs
        setError(true);
        setLoading(false);
        if (hideSpinner) {
          setDisplayUrl(null);
        } else {
          setDisplayUrl(src);
        }
      } catch (err) {
        console.error(`Failed to load/cache ${store} asset:`, err);
        if (active) {
          setError(true);
          setLoading(false);
          if (hideSpinner) {
            setDisplayUrl(null);
          } else {
            setDisplayUrl(src);
          }
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [src, refreshKey, store, skipCache, hideSpinner]);

  const handleImgError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    // If a cached blob or stale URL failed to decode, purge it once and retry fresh
    if (
      !hasAutoRetriedRef.current &&
      typeof src === 'string' &&
      src &&
      !skipCache &&
      !src.startsWith('blob:') &&
      !src.startsWith('data:')
    ) {
      hasAutoRetriedRef.current = true;
      void preloadCachedAsset(src, store, true).then((freshBlob) => {
        if (freshBlob) {
          const cacheKey = normalizeAssetCacheKey(src);
          const entry = getMemoryEntry(store, cacheKey) || setMemoryBlob(store, cacheKey, freshBlob);
          setError(false);
          setDisplayUrl(entry.objectUrl);
          return;
        }
        setError(true);
        if (hideSpinner) {
          setDisplayUrl(null);
        }
        onError?.(e);
      });
      return;
    }

    setError(true);
    if (hideSpinner) {
      setDisplayUrl(null);
    }
    onError?.(e);
  };

  if (loading && !displayUrl) {
    if (hideSpinner) return null;
    return (
      <div className={`flex items-center justify-center bg-[#efeae0] dark:bg-[#1d1915] ${className}`}>
        <Loader2 className="w-4 h-4 animate-spin text-[#8b7355]/70" />
      </div>
    );
  }

  if (error && !displayUrl) {
    if (hideSpinner) return null;
    return (
      <div className={`flex items-center justify-center bg-[#efeae0] dark:bg-[#1d1915] ${className}`}>
        <ImageIcon className="w-6 h-6 text-[#8b7355]/70" />
      </div>
    );
  }

  const resolvedImgSrc = displayUrl || directImgSrc;
  if (!resolvedImgSrc) return null;

  return (
    <img
      src={resolvedImgSrc}
      alt={alt}
      className={
        smoothFade
          ? `${className || ''} transition-opacity duration-150 ${imgLoaded ? 'opacity-100' : 'opacity-0'}`
          : className
      }
      decoding={imgLoaded ? 'sync' : 'async'}
      referrerPolicy="no-referrer"
      onLoad={() => setImgLoaded(true)}
      onError={handleImgError}
      onClick={onClick}
    />
  );
};
