import { NovelMetadata } from '../types';
import { apiFetch } from '../lib/apiAuthFetch';
import {
  auth,
  db,
  doc,
  getDoc,
  setDoc,
  handleFirestoreError,
  OperationType,
  isFirestoreQuotaExceeded,
} from '../firebase';
import {
  lookupGreatestBooksEntry,
  registerPersistedGreatestBooksScores,
} from '../data/greatestBooksScores';
import { lookupGreatestAuthorEntry } from '../data/greatestAuthorsScores';
import { GREATEST_BOOKS_MASTER_CATALOG } from '../data/greatestBooksCatalog';
import { UNIMPORTED_RELATED_CATALOG } from '../data/unimportedRelatedCatalog';
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from '../data/novelShortOverviews';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  ImportQueueItem,
  normalizeBookComparisonKey,
  titlesMatchForSameAuthor,
} from './importQueueService';

export interface AuthorDirectoryEntry {
  name: string;
  normalizedKey: string;
  importedCount: number;
  queuedCount: number;
  catalogCount: number;
  authorScore: number | null;
  authorRank: number;
}

export interface RemoteAuthorWork {
  title: string;
  year?: string;
  genre?: string;
  notes?: string;
  greatestBooksScore?: number;
}

export interface AuthorBibliographyResponse {
  canonicalAuthor: string;
  works: RemoteAuthorWork[];
  updatedAt?: number;
}

export type AuthorWorkStatus = 'imported' | 'queued' | 'not_imported';

export interface UnifiedAuthorWork {
  key: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  notes?: string;
  status: AuthorWorkStatus;
  greatestBooksScore: number | null;
  greatestBooksRank: number;
  matchedNovel?: NovelMetadata | null;
  matchedQueueItem?: ImportQueueItem | null;
}

const IGNORED_AUTHOR_KEYS = new Set([
  'unknown',
  'anonymous',
  'god',
  'traditional',
  'ancient vedic sages',
  'various',
  'various authors',
]);

const AUTHOR_PARTICLES = new Set([
  'von',
  'van',
  'der',
  'den',
  'del',
  'della',
  'de',
  'la',
  'le',
  'da',
  'di',
  'du',
  'st',
  'saint',
  'jr',
  'sr',
  'ii',
  'iii',
]);

const AUTHOR_CACHE_STORAGE_KEY = 'author_bibliographies_cache_v2';
const AUTHOR_CACHE_SCHEMA_VERSION = 2;
const AUTHOR_CACHE_MAX_LOCAL_ENTRIES = 250;

const clientAuthorCache = new Map<string, AuthorBibliographyResponse>();
let localAuthorCacheHydrated = false;

function toFirestoreAuthorDocId(normalizedAuthorKey: string): string {
  const slug = normalizedAuthorKey
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return slug || 'unknown-author';
}

function sanitizeRemoteWorks(raw: unknown): RemoteAuthorWork[] {
  if (!Array.isArray(raw)) return [];
  const works: RemoteAuthorWork[] = [];
  for (const w of raw) {
    if (!w || typeof w !== 'object') continue;
    const item = w as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 220) : '';
    if (!title) continue;
    const year = typeof item.year === 'string' ? item.year.trim().slice(0, 40) : undefined;
    const genre = typeof item.genre === 'string' ? item.genre.trim().slice(0, 80) : undefined;
    const notes = typeof item.notes === 'string' ? item.notes.trim().slice(0, 260) : undefined;
    const rawScore = Number(item.greatestBooksScore);
    const greatestBooksScore =
      Number.isFinite(rawScore) && rawScore >= 1 && rawScore <= 100
        ? Math.round(rawScore)
        : undefined;

    works.push({
      title,
      ...(year ? { year } : {}),
      ...(genre ? { genre } : {}),
      ...(notes ? { notes } : {}),
      ...(greatestBooksScore !== undefined ? { greatestBooksScore } : {}),
    });
    if (works.length >= 40) break;
  }
  return works;
}

function hydrateLocalAuthorCacheOnce(): void {
  if (localAuthorCacheHydrated) return;
  localAuthorCacheHydrated = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(AUTHOR_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const allScoresToRegister: Array<{
      title: string;
      author?: string;
      greatestBooksScore?: number;
    }> = [];
    for (const [key, value] of Object.entries(parsed as Record<string, any>)) {
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.canonicalAuthor !== 'string' ||
        !Array.isArray(value.works)
      ) {
        continue;
      }
      const works = sanitizeRemoteWorks(value.works);
      const entry: AuthorBibliographyResponse = {
        canonicalAuthor: value.canonicalAuthor.trim().slice(0, 160),
        works,
        updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : undefined,
      };
      clientAuthorCache.set(key, entry);
      for (const w of works) {
        if (w.greatestBooksScore !== undefined) {
          allScoresToRegister.push({
            title: w.title,
            author: entry.canonicalAuthor,
            greatestBooksScore: w.greatestBooksScore,
          });
        }
      }
    }
    if (allScoresToRegister.length > 0) {
      registerPersistedGreatestBooksScores(allScoresToRegister);
    }
  } catch {
    // Ignore storage read errors
  }
}

function flushLocalAuthorCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries = Array.from(clientAuthorCache.entries()).slice(
      -AUTHOR_CACHE_MAX_LOCAL_ENTRIES,
    );
    window.localStorage.setItem(
      AUTHOR_CACHE_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore storage quota/serialization errors
  }
}

function saveAuthorCacheLocally(
  queryKey: string,
  result: AuthorBibliographyResponse,
): void {
  hydrateLocalAuthorCacheOnce();
  clientAuthorCache.set(queryKey, result);
  const canonicalKey = normalizeAuthorComparisonKey(result.canonicalAuthor);
  if (canonicalKey && canonicalKey !== queryKey) {
    clientAuthorCache.set(canonicalKey, result);
  }
  registerPersistedGreatestBooksScores(
    result.works.map((w) => ({
      title: w.title,
      author: result.canonicalAuthor,
      greatestBooksScore: w.greatestBooksScore,
    })),
  );
  flushLocalAuthorCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('author-bibliographies-cache-updated'));
  }
}

async function readAuthorBibliographyFromFirestore(
  normalizedKey: string,
): Promise<AuthorBibliographyResponse | null> {
  if (isFirestoreQuotaExceeded) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const docId = toFirestoreAuthorDocId(normalizedKey);
  const path = `authorBibliographies/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'authorBibliographies', docId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data || typeof data.canonicalAuthor !== 'string' || !Array.isArray(data.works)) {
      return null;
    }
    if (typeof data.schemaVersion !== 'number' || data.schemaVersion < AUTHOR_CACHE_SCHEMA_VERSION) {
      return null;
    }
    const works = sanitizeRemoteWorks(data.works);
    return {
      canonicalAuthor: data.canonicalAuthor.trim().slice(0, 160),
      works,
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      // Soft fallback to server lookup
    }
    return null;
  }
}

async function writeAuthorBibliographyToFirestore(
  queryKey: string,
  result: AuthorBibliographyResponse,
): Promise<void> {
  if (isFirestoreQuotaExceeded) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const canonicalKey = normalizeAuthorComparisonKey(result.canonicalAuthor) || queryKey;
  const targetIds = Array.from(
    new Set([toFirestoreAuthorDocId(canonicalKey), toFirestoreAuthorDocId(queryKey)]),
  ).filter((id) => /^[a-zA-Z0-9_-]+$/.test(id) && id.length <= 128);

  const sanitizedWorks = sanitizeRemoteWorks(result.works).map((w) => ({
    title: w.title,
    ...(w.year ? { year: w.year } : {}),
    ...(w.genre ? { genre: w.genre } : {}),
    ...(w.notes ? { notes: w.notes } : {}),
    ...(w.greatestBooksScore !== undefined
      ? { greatestBooksScore: w.greatestBooksScore }
      : {}),
  }));

  const updatedAt = result.updatedAt ?? Date.now();

  for (const docId of targetIds) {
    const path = `authorBibliographies/${docId}`;
    try {
      await setDoc(doc(db, 'authorBibliographies', docId), {
        id: docId,
        canonicalAuthor: result.canonicalAuthor.trim().slice(0, 160),
        works: sanitizedWorks,
        schemaVersion: AUTHOR_CACHE_SCHEMA_VERSION,
        updatedByUid: user.uid,
        updatedAt,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Non-blocking persistence failure
      }
    }
  }
}

export function cleanCanonicalAuthorName(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAuthorComparisonKey(raw: string): string {
  return cleanCanonicalAuthorName(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractAuthorSurnames(raw: string): string[] {
  const cleaned = cleanCanonicalAuthorName(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const segments = cleaned.split(/\s*(?:&|,|;|\band\b)\s*/i);
  const surnames: string[] = [];

  for (const segment of segments) {
    const tokens = segment
      .replace(/['’`.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !AUTHOR_PARTICLES.has(t));
    if (tokens.length > 0) {
      surnames.push(tokens[tokens.length - 1]);
    }
  }
  return Array.from(new Set(surnames));
}

function authorMatchesTarget(candidateAuthor: string, targetAuthor: string): boolean {
  const normA = normalizeAuthorComparisonKey(candidateAuthor);
  const normB = normalizeAuthorComparisonKey(targetAuthor);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // Handle co-author strings (e.g. "Gabor Maté & Daniel Maté") or initials ("J. R. R. Tolkien" vs "J.R.R. Tolkien")
  const compactA = normA.replace(/\s+/g, '');
  const compactB = normB.replace(/\s+/g, '');
  if (compactA === compactB) return true;

  // Match if one author string contains the full other name as a distinct segment
  const segmentsA = cleanCanonicalAuthorName(candidateAuthor)
    .split(/\s*(?:&|,|;|\band\b)\s*/i)
    .map((s) => normalizeAuthorComparisonKey(s))
    .filter(Boolean);
  const segmentsB = cleanCanonicalAuthorName(targetAuthor)
    .split(/\s*(?:&|,|;|\band\b)\s*/i)
    .map((s) => normalizeAuthorComparisonKey(s))
    .filter(Boolean);

  for (const segA of segmentsA) {
    for (const segB of segmentsB) {
      if (segA === segB) return true;
      if (segA.replace(/\s+/g, '') === segB.replace(/\s+/g, '')) return true;
    }
  }

  // Fallback for "Cervantes" vs "Miguel de Cervantes Saavedra" when first + surname match
  const tokensA = normA.split(' ').filter((t) => t.length >= 2);
  const tokensB = normB.split(' ').filter((t) => t.length >= 2);
  if (tokensA.length >= 2 && tokensB.length >= 2) {
    const firstMatch = tokensA[0] === tokensB[0];
    const surnamesA = extractAuthorSurnames(candidateAuthor);
    const surnamesB = new Set(extractAuthorSurnames(targetAuthor));
    if (firstMatch && surnamesA.some((s) => surnamesB.has(s))) {
      return true;
    }
  }

  return false;
}

function normalizeWorkDedupeKey(title: string): string {
  const withoutParens = title.replace(/\s*\([^)]*\)/g, ' ');
  const beforeSubtitle =
    withoutParens.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? withoutParens;
  return normalizeBookComparisonKey(beforeSubtitle) || normalizeBookComparisonKey(title);
}

function parseSortableYear(year?: string): number {
  if (!year) return Number.MAX_SAFE_INTEGER;
  const trimmed = year.trim();
  const isBce = /\b(bce|bc)\b/i.test(trimmed);
  const match = trimmed.match(/\d{1,4}/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const num = parseInt(match[0], 10);
  if (!Number.isFinite(num)) return Number.MAX_SAFE_INTEGER;
  return isBce ? -num : num;
}

function isPrimaryAuthorIgnored(raw: string): boolean {
  const key = normalizeAuthorComparisonKey(raw);
  if (!key || key.length < 2) return true;
  return IGNORED_AUTHOR_KEYS.has(key);
}

/**
 * Builds an alphabetically sorted directory of all authors represented across
 * the imported library, import queue, and curated unimported catalogs.
 */
export function buildAuthorDirectory(
  novels: NovelMetadata[],
  queueItems: ImportQueueItem[],
): AuthorDirectoryEntry[] {
  const map = new Map<string, AuthorDirectoryEntry>();

  const ensureAuthor = (rawAuthor: string): AuthorDirectoryEntry | null => {
    const clean = cleanCanonicalAuthorName(rawAuthor);
    if (!clean || isPrimaryAuthorIgnored(clean)) return null;
    const key = normalizeAuthorComparisonKey(clean);
    if (!key) return null;

    // Also unify compact-equal keys (e.g. "J.K. Rowling" vs "J. K. Rowling")
    const compactKey = key.replace(/\s+/g, '');
    let existing = map.get(compactKey);
    if (!existing) {
      existing = {
        name: clean,
        normalizedKey: key,
        importedCount: 0,
        queuedCount: 0,
        catalogCount: 0,
        authorScore: null,
        authorRank: Number.MAX_SAFE_INTEGER,
      };
      map.set(compactKey, existing);
    } else if (clean.length > existing.name.length && !existing.name.includes('&')) {
      // Prefer spaced initials ("J. R. R. Tolkien" over "J.R.R. Tolkien")
      existing.name = clean;
    }
    return existing;
  };

  for (const novel of novels) {
    const entry = ensureAuthor(novel.author);
    if (entry) entry.importedCount += 1;
  }

  for (const item of queueItems) {
    const isImported =
      item.status === 'imported' ||
      item.status === 'archived' ||
      Boolean(findMatchingLibraryNovel(item.title, item.author, novels));
    const entry = ensureAuthor(item.author);
    if (entry && !isImported) {
      entry.queuedCount += 1;
    }
  }

  for (const book of GREATEST_BOOKS_MASTER_CATALOG) {
    const entry = ensureAuthor(book.author);
    if (entry) entry.catalogCount += 1;
  }

  for (const book of UNIMPORTED_RELATED_CATALOG) {
    const entry = ensureAuthor(book.author);
    if (entry) entry.catalogCount += 1;
  }

  hydrateLocalAuthorCacheOnce();
  const seenCachedCanonical = new Set<string>();
  for (const cached of clientAuthorCache.values()) {
    const canonical = cleanCanonicalAuthorName(cached.canonicalAuthor);
    const canonicalKey = normalizeAuthorComparisonKey(canonical);
    if (!canonicalKey || seenCachedCanonical.has(canonicalKey)) continue;
    seenCachedCanonical.add(canonicalKey);
    const entry = ensureAuthor(canonical);
    if (entry && entry.catalogCount === 0 && cached.works.length > 0) {
      entry.catalogCount = cached.works.length;
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      const ranked = lookupGreatestAuthorEntry(entry.name);
      return {
        ...entry,
        authorScore: ranked.score,
        authorRank: ranked.rank,
      };
    })
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
}

export function getCachedAuthorBibliography(
  authorName: string,
): AuthorBibliographyResponse | null {
  hydrateLocalAuthorCacheOnce();
  const key = normalizeAuthorComparisonKey(authorName);
  if (!key) return null;
  return clientAuthorCache.get(key) ?? null;
}

const inFlightAuthorRequests = new Map<string, Promise<AuthorBibliographyResponse>>();

export async function fetchAuthorBibliography(
  authorName: string,
  options?: {
    forceRefresh?: boolean;
    source?: 'title-page' | 'import-queue';
    novelId?: string;
  },
): Promise<AuthorBibliographyResponse> {
  hydrateLocalAuthorCacheOnce();
  const cleaned = cleanCanonicalAuthorName(authorName);
  const key = normalizeAuthorComparisonKey(cleaned);
  if (!key) {
    return { canonicalAuthor: cleaned, works: [] };
  }

  if (!options?.forceRefresh) {
    const localCached = clientAuthorCache.get(key);
    if (localCached) return localCached;

    const existingFlight = inFlightAuthorRequests.get(key);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runFetch = async (): Promise<AuthorBibliographyResponse> => {
    if (!options?.forceRefresh) {
      const cloudCached = await readAuthorBibliographyFromFirestore(key);
      if (cloudCached) {
        saveAuthorCacheLocally(key, cloudCached);
        return cloudCached;
      }
    }

    const response = await apiFetch('/api/import-queue/author-works', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: cleaned,
        forceRefresh: Boolean(options?.forceRefresh),
        ...(options?.source ? { source: options.source } : {}),
        ...(options?.novelId ? { novelId: options.novelId } : {}),
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg =
        typeof payload?.message === 'string' && payload.message.trim()
          ? payload.message
          : typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Could not load full bibliography for this author right now.';
      throw new Error(msg);
    }

    const works = sanitizeRemoteWorks(payload?.works);
    const result: AuthorBibliographyResponse = {
      canonicalAuthor:
        typeof payload?.canonicalAuthor === 'string' && payload.canonicalAuthor.trim()
          ? payload.canonicalAuthor.trim().slice(0, 160)
          : cleaned,
      works,
      updatedAt:
        typeof payload?.updatedAt === 'number' ? payload.updatedAt : Date.now(),
    };

    saveAuthorCacheLocally(key, result);
    void writeAuthorBibliographyToFirestore(key, result);

    return result;
  };

  if (options?.forceRefresh) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    if (inFlightAuthorRequests.get(key) === promise) {
      inFlightAuthorRequests.delete(key);
    }
  });
  inFlightAuthorRequests.set(key, promise);
  return promise;
}

function compareAuthorWorks(a: UnifiedAuthorWork, b: UnifiedAuthorWork): number {
  if (a.greatestBooksScore !== null && b.greatestBooksScore === null) return -1;
  if (a.greatestBooksScore === null && b.greatestBooksScore !== null) return 1;
  if (a.greatestBooksScore !== null && b.greatestBooksScore !== null) {
    if (a.greatestBooksScore !== b.greatestBooksScore) {
      return b.greatestBooksScore - a.greatestBooksScore;
    }
    if (a.greatestBooksRank !== b.greatestBooksRank) {
      return a.greatestBooksRank - b.greatestBooksRank;
    }
  }
  const yearDiff = parseSortableYear(a.year) - parseSortableYear(b.year);
  if (yearDiff !== 0) return yearDiff;
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

/**
 * Merges imported novels, existing queue items, local curated catalogs, and
 * fetched remote bibliography entries for a selected author into a single
 * deduplicated list partitioned into notImported, queued, and imported.
 */
export function buildUnifiedAuthorWorks(params: {
  authorName: string;
  novels: NovelMetadata[];
  queueItems: ImportQueueItem[];
  fetchedWorks?: RemoteAuthorWork[];
}): {
  notImported: UnifiedAuthorWork[];
  queued: UnifiedAuthorWork[];
  imported: UnifiedAuthorWork[];
  all: UnifiedAuthorWork[];
} {
  const { authorName, novels, queueItems, fetchedWorks = [] } = params;
  const cleanAuthor = cleanCanonicalAuthorName(authorName);
  if (!cleanAuthor) {
    return { notImported: [], queued: [], imported: [], all: [] };
  }

  const byKey = new Map<string, UnifiedAuthorWork>();
  const matchedNovelIds = new Set<string>();
  const matchedQueueIds = new Set<string>();
  const authorNovels = novels.filter((n) => authorMatchesTarget(n.author, cleanAuthor));

  const registerWork = (candidate: {
    title: string;
    author: string;
    year?: string;
    genre?: string;
    notes?: string;
    greatestBooksScore?: number;
    matchedNovel?: NovelMetadata | null;
    matchedQueueItem?: ImportQueueItem | null;
    notePriority?: 'novel' | 'queue' | 'catalog' | 'fetched';
  }) => {
    const title = candidate.title.trim();
    if (!title) return;

    const novelMatch =
      candidate.matchedNovel ??
      findMatchingLibraryNovel(title, candidate.author || cleanAuthor, authorNovels);
    const queueMatch =
      candidate.matchedQueueItem ??
      findDuplicateQueueItem(title, candidate.author || cleanAuthor, queueItems);

    const status: AuthorWorkStatus =
      novelMatch || queueMatch?.status === 'imported' || queueMatch?.status === 'archived'
        ? 'imported'
        : queueMatch
          ? 'queued'
          : 'not_imported';

    const dedupeKey = novelMatch
      ? `novel:${novelMatch.id}`
      : queueMatch
        ? `queue:${queueMatch.id}`
        : `work:${normalizeWorkDedupeKey(title)}`;

    const applyPreferredNote = (
      target: UnifiedAuthorWork,
      incomingNote?: string,
      priority?: 'novel' | 'queue' | 'catalog' | 'fetched',
    ) => {
      const cleanedIncoming = cleanImportQueueNote(incomingNote);
      if (!cleanedIncoming) return;
      if (!target.notes) {
        target.notes = cleanedIncoming;
        return;
      }
      if (
        (priority === 'queue' || priority === 'fetched') &&
        isMeaningfulImportQueueNote(cleanedIncoming)
      ) {
        if (
          priority === 'queue' ||
          !target.matchedQueueItem ||
          !isMeaningfulImportQueueNote(target.matchedQueueItem.notes)
        ) {
          target.notes = cleanedIncoming;
        }
      }
    };

    const existing = byKey.get(dedupeKey);
    if (existing) {
      if (!existing.year && candidate.year) existing.year = candidate.year;
      if (!existing.genre && candidate.genre) existing.genre = candidate.genre;
      applyPreferredNote(existing, candidate.notes, candidate.notePriority);
      if (
        existing.greatestBooksScore === null &&
        typeof candidate.greatestBooksScore === 'number'
      ) {
        existing.greatestBooksScore = candidate.greatestBooksScore;
      }
      return;
    }

    if (novelMatch && matchedNovelIds.has(novelMatch.id)) {
      return;
    }
    if (!novelMatch && queueMatch && matchedQueueIds.has(queueMatch.id)) {
      return;
    }

    // Also prevent title-level duplicates against already-added works (e.g. imported novel vs remote transliteration/spelling variant)
    const candidateNorm = normalizeWorkDedupeKey(title);
    for (const prev of byKey.values()) {
      const prevNorm = normalizeWorkDedupeKey(prev.title);
      if (
        prevNorm === candidateNorm ||
        titlesMatchForSameAuthor(title, prev.title, cleanAuthor, prev.author) ||
        (prevNorm.length >= 5 &&
          candidateNorm.length >= 5 &&
          (prevNorm.startsWith(`${candidateNorm} `) ||
            candidateNorm.startsWith(`${prevNorm} `)))
      ) {
        if (!prev.year && candidate.year) prev.year = candidate.year;
        if (!prev.genre && candidate.genre) prev.genre = candidate.genre;
        applyPreferredNote(prev, candidate.notes, candidate.notePriority);
        if (
          prev.greatestBooksScore === null &&
          typeof candidate.greatestBooksScore === 'number'
        ) {
          prev.greatestBooksScore = candidate.greatestBooksScore;
        }
        return;
      }
    }

    const displayTitle = novelMatch?.title ?? queueMatch?.title ?? title;
    const displayGenre =
      (Array.isArray(novelMatch?.genre)
        ? novelMatch?.genre[0]
        : novelMatch?.genre) ??
      queueMatch?.genre ??
      candidate.genre;
    const displayYear = novelMatch?.year ?? queueMatch?.year ?? candidate.year;
    const cleanedQueueNote = cleanImportQueueNote(queueMatch?.notes);
    const cleanedCandidateNote = cleanImportQueueNote(candidate.notes);
    const displayNotes =
      (isMeaningfulImportQueueNote(cleanedQueueNote) ? cleanedQueueNote : undefined) ??
      (isMeaningfulImportQueueNote(cleanedCandidateNote) ? cleanedCandidateNote : undefined) ??
      (novelMatch ? getQuickBookOverview(novelMatch.id, novelMatch.description) : undefined) ??
      (cleanedQueueNote || undefined) ??
      (cleanedCandidateNote || undefined);

    const gb = lookupGreatestBooksEntry({
      id: novelMatch?.id,
      importedNovelId: novelMatch?.id ?? queueMatch?.importedNovelId,
      title: displayTitle,
      author: cleanAuthor,
    });
    const resolvedScore =
      gb.score !== null
        ? gb.score
        : typeof candidate.greatestBooksScore === 'number'
          ? candidate.greatestBooksScore
          : null;

    if (novelMatch) matchedNovelIds.add(novelMatch.id);
    if (queueMatch) matchedQueueIds.add(queueMatch.id);

    byKey.set(dedupeKey, {
      key: dedupeKey,
      title: displayTitle,
      author: cleanAuthor,
      year: displayYear,
      genre: displayGenre,
      notes: displayNotes,
      status,
      greatestBooksScore: resolvedScore,
      greatestBooksRank: gb.rank,
      matchedNovel: novelMatch ?? null,
      matchedQueueItem: queueMatch ?? null,
    });
  };

  // 1. Imported library novels by this author (highest authority)
  for (const novel of novels) {
    if (authorMatchesTarget(novel.author, cleanAuthor)) {
      registerWork({
        title: novel.title,
        author: novel.author,
        year: novel.year,
        genre: Array.isArray(novel.genre) ? novel.genre[0] : novel.genre,
        notes: getQuickBookOverview(novel.id, novel.description),
        matchedNovel: novel,
        notePriority: 'novel',
      });
    }
  }

  // 2. Existing import queue items by this author
  for (const item of queueItems) {
    if (authorMatchesTarget(item.author, cleanAuthor)) {
      registerWork({
        title: item.title,
        author: item.author,
        year: item.year,
        genre: item.genre,
        notes: item.notes,
        matchedQueueItem: item,
        notePriority: 'queue',
      });
    }
  }

  // 3. Curated Greatest Books master catalog works by this author
  for (const book of GREATEST_BOOKS_MASTER_CATALOG) {
    if (authorMatchesTarget(book.author, cleanAuthor)) {
      registerWork({
        title: book.title,
        author: book.author,
        year: book.year,
        genre: book.genre,
        notes: book.notes,
        notePriority: 'catalog',
      });
    }
  }

  // 4. Curated unimported related catalog works by this author
  for (const book of UNIMPORTED_RELATED_CATALOG) {
    if (authorMatchesTarget(book.author, cleanAuthor)) {
      registerWork({
        title: book.title,
        author: book.author,
        year: book.year,
        genre: book.genre,
        notes: book.blurb,
        notePriority: 'catalog',
      });
    }
  }

  // 5. Fetched / persisted remote bibliography works for this author
  for (const work of fetchedWorks) {
    registerWork({
      title: work.title,
      author: cleanAuthor,
      year: work.year,
      genre: work.genre,
      notes: work.notes,
      greatestBooksScore: work.greatestBooksScore,
      notePriority: 'fetched',
    });
  }

  const all = Array.from(byKey.values());
  const notImported = all
    .filter((w) => w.status === 'not_imported')
    .sort(compareAuthorWorks);
  const queued = all
    .filter((w) => w.status === 'queued')
    .sort(compareAuthorWorks);
  const imported = all
    .filter((w) => w.status === 'imported')
    .sort(compareAuthorWorks);

  return {
    notImported,
    queued,
    imported,
    all: [...notImported, ...queued, ...imported],
  };
}
