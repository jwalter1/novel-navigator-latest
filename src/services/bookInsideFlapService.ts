import type { NovelMetadata } from '../types';
import { getDirectWikipediaUrl } from '../lib/wikipediaUrl';
import { resolveBackendUrl } from '../lib/platform';
import { isAppOffline } from './offlineModeService';

export interface BookInsideFlapAuthorData {
  name: string;
  bioUrl: string;
  descriptor?: string;
  bioSnippet?: string;
  hasPortrait: boolean;
  portraitUrl?: string;
}

export interface BookInsideFlapBookData {
  wikipediaUrl?: string;
  reviewQuote?: {
    text: string;
    attribution?: string;
  };
  accolades: string[];
  interestingFact?: string;
}

export interface BookInsideFlapResponse {
  author: BookInsideFlapAuthorData | null;
  book: BookInsideFlapBookData;
}

const SESSION_CACHE_PREFIX = 'chronicle_inside_flap_v2:';
const memoryCache = new Map<string, BookInsideFlapResponse>();
const inflightRequests = new Map<string, Promise<BookInsideFlapResponse | null>>();

function readSessionCache(novelId: string): BookInsideFlapResponse | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${novelId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BookInsideFlapResponse;
    if (parsed && typeof parsed === 'object' && parsed.book) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeSessionCache(novelId: string, data: BookInsideFlapResponse): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${novelId}`, JSON.stringify(data));
  } catch {
    // Ignore quota / private mode errors
  }
}

function normalizeResponseUrls(data: BookInsideFlapResponse): BookInsideFlapResponse {
  if (!data.author?.portraitUrl) return data;
  return {
    ...data,
    author: {
      ...data.author,
      portraitUrl: resolveBackendUrl(data.author.portraitUrl),
    },
  };
}

export function getCachedBookInsideFlap(novelId: string): BookInsideFlapResponse | null {
  const mem = memoryCache.get(novelId);
  if (mem) return mem;
  const stored = readSessionCache(novelId);
  if (stored) {
    const normalized = normalizeResponseUrls(stored);
    memoryCache.set(novelId, normalized);
    return normalized;
  }
  return null;
}

export async function fetchBookInsideFlap(
  novel: NovelMetadata,
): Promise<BookInsideFlapResponse | null> {
  const cached = getCachedBookInsideFlap(novel.id);
  if (cached) return cached;

  if (isAppOffline()) return null;

  const inflight = inflightRequests.get(novel.id);
  if (inflight) return inflight;

  const params = new URLSearchParams();
  params.set('novelId', novel.id);
  params.set('title', novel.title);
  if (novel.author) params.set('author', novel.author);
  const directWiki = getDirectWikipediaUrl(novel);
  if (directWiki) params.set('wikipediaUrl', directWiki);

  const url = resolveBackendUrl(`/api/books/inside-flap?${params.toString()}`);

  const promise = (async (): Promise<BookInsideFlapResponse | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_500);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as BookInsideFlapResponse;
      if (!json || typeof json !== 'object' || !json.book) return null;

      const normalized = normalizeResponseUrls(json);
      memoryCache.set(novel.id, normalized);
      writeSessionCache(novel.id, json);
      return normalized;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    inflightRequests.delete(novel.id);
  });

  inflightRequests.set(novel.id, promise);
  return promise;
}
