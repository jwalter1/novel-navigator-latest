import type { SupportedLanguage } from '../i18n/translations';
import { resolveBackendUrl } from '../lib/platform';
import { isAppOffline } from './offlineModeService';

const STORAGE_KEY = 'novelNavigator.translationCache.v1';
const MAX_LOCAL_CACHE_ENTRIES = 2500;
const BATCH_SIZE = 24;

const memoryCache = new Map<string, string>();
const inflightByKey = new Map<string, Promise<string | null>>();
const cacheListeners = new Set<() => void>();
let storageHydrated = false;

function notifyCacheListeners(): void {
  for (const listener of cacheListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeToTranslationCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function hashText(input: string): string {
  // Fast deterministic FNV-1a 32-bit hash for compact cache keys
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function makePassageKey(targetLanguage: SupportedLanguage, text: string): string {
  const clean = text.trim();
  return `${targetLanguage}:${clean.length}:${hashText(clean)}`;
}

function ensureStorageHydrated(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

let persistTimer: number | null = null;
function schedulePersistCache(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      while (memoryCache.size > MAX_LOCAL_CACHE_ENTRIES) {
        const oldest = memoryCache.keys().next().value;
        if (!oldest) break;
        memoryCache.delete(oldest);
      }
      const obj: Record<string, string> = {};
      for (const [k, v] of memoryCache.entries()) {
        obj[k] = v;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota / private browsing errors
    }
  }, 400);
}

export function getCachedPassageTranslation(
  targetLanguage: SupportedLanguage,
  text: string,
): string | null {
  if (targetLanguage === 'en') return text;
  const clean = text.trim();
  if (!clean) return '';
  ensureStorageHydrated();
  return memoryCache.get(makePassageKey(targetLanguage, clean)) ?? null;
}

export interface TranslatePassagesResult {
  translations: Record<number, string>;
  error?: 'offline' | 'failed';
  errorMessage?: string;
}

export async function translatePassagesBatch(params: {
  targetLanguage: SupportedLanguage;
  passages: Array<{ index: number; text: string }>;
  novelTitle?: string;
  signal?: AbortSignal;
}): Promise<TranslatePassagesResult> {
  const { targetLanguage, passages, novelTitle, signal } = params;
  if (targetLanguage === 'en' || passages.length === 0) {
    const identity: Record<number, string> = {};
    for (const p of passages) identity[p.index] = p.text;
    return { translations: identity };
  }

  ensureStorageHydrated();

  const translations: Record<number, string> = {};
  const missing: Array<{ index: number; text: string; key: string }> = [];

  for (const item of passages) {
    const clean = item.text.trim();
    if (!clean) {
      translations[item.index] = item.text;
      continue;
    }
    const key = makePassageKey(targetLanguage, clean);
    const cached = memoryCache.get(key);
    if (cached !== undefined) {
      translations[item.index] = cached;
    } else {
      missing.push({ index: item.index, text: clean, key });
    }
  }

  if (missing.length === 0) {
    return { translations };
  }

  if (isAppOffline()) {
    return { translations, error: 'offline' };
  }

  try {
    for (let start = 0; start < missing.length; start += BATCH_SIZE) {
      if (signal?.aborted) break;
      const chunk = missing.slice(start, start + BATCH_SIZE);

      // Separate items already in-flight from brand-new requests
      const toFetch: typeof chunk = [];
      const awaitingInflight: Array<{ index: number; promise: Promise<string | null> }> = [];
      for (const item of chunk) {
        const existing = inflightByKey.get(item.key);
        if (existing) {
          awaitingInflight.push({ index: item.index, promise: existing });
        } else {
          toFetch.push(item);
        }
      }

      if (toFetch.length > 0) {
        const resolvers: Array<{
          key: string;
          resolve: (val: string | null) => void;
        }> = [];
        for (const item of toFetch) {
          let resolveFn!: (val: string | null) => void;
          const p = new Promise<string | null>((res) => {
            resolveFn = res;
          });
          inflightByKey.set(item.key, p);
          resolvers.push({ key: item.key, resolve: resolveFn });
        }

        try {
          const response = await fetch(resolveBackendUrl('/api/translate'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              targetLanguage,
              novelTitle,
              passages: toFetch.map((i) => i.text),
            }),
          });

          if (!response.ok) {
            const errJson = (await response.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `Translation failed (${response.status})`);
          }

          const data = (await response.json()) as { translations?: string[] };
          const arr = Array.isArray(data.translations) ? data.translations : [];

          for (let i = 0; i < toFetch.length; i++) {
            const item = toFetch[i];
            const translated =
              typeof arr[i] === 'string' && arr[i].trim() ? arr[i].trim() : item.text;
            memoryCache.set(item.key, translated);
            translations[item.index] = translated;
            resolvers[i].resolve(translated);
          }
          schedulePersistCache();
          notifyCacheListeners();
        } catch (err) {
          for (const r of resolvers) {
            r.resolve(null);
          }
          throw err;
        } finally {
          for (const item of toFetch) {
            inflightByKey.delete(item.key);
          }
        }
      }

      if (awaitingInflight.length > 0) {
        const resolved = await Promise.all(
          awaitingInflight.map(async (entry) => ({
            index: entry.index,
            value: await entry.promise,
          })),
        );
        for (const r of resolved) {
          if (r.value !== null) {
            translations[r.index] = r.value;
          }
        }
      }
    }

    return { translations };
  } catch (err) {
    if (signal?.aborted || (err as { name?: string })?.name === 'AbortError') {
      return { translations };
    }
    return {
      translations,
      error: 'failed',
      errorMessage: err instanceof Error ? err.message : undefined,
    };
  }
}
