import { NOVELS_METADATA } from './novels/metadata.ts';

/**
 * Hydrated dynamically at runtime from S3 (`catalog-data/core-catalog.json.gz`).
 */
export const GREATEST_BOOKS_SCORES: Record<string, number> = {};

export const GREATEST_BOOKS_RANK_ORDER: Record<string, number> = {};

export const UNIMPORTED_GREATEST_BOOKS_SCORES: Record<string, number> = {};

const UNIMPORTED_RANK_ORDER: Record<string, number> = {};

let catalogAuthorByIdCache: Map<string, string> | null = null;
let catalogAuthorByIdSize = -1;

export function hydrateGreatestBooksScoresData(
  scores: Record<string, number>,
  unimportedScores?: Record<string, number>,
): void {
  Object.assign(GREATEST_BOOKS_SCORES, scores);
  for (const key of Object.keys(GREATEST_BOOKS_RANK_ORDER)) {
    delete GREATEST_BOOKS_RANK_ORDER[key];
  }
  Object.keys(GREATEST_BOOKS_SCORES).forEach((id, index) => {
    GREATEST_BOOKS_RANK_ORDER[id] = index;
  });

  if (unimportedScores) {
    Object.assign(UNIMPORTED_GREATEST_BOOKS_SCORES, unimportedScores);
    for (const key of Object.keys(UNIMPORTED_RANK_ORDER)) {
      delete UNIMPORTED_RANK_ORDER[key];
    }
    Object.keys(UNIMPORTED_GREATEST_BOOKS_SCORES).forEach((key, index) => {
      UNIMPORTED_RANK_ORDER[key] = index;
    });
  }
  catalogAuthorByIdCache = null;
  catalogAuthorByIdSize = -1;
}

function normalizeTitleForGreatestBooksLookup(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toKebabSlug(normalizedTitle: string): string {
  return normalizedTitle.replace(/\s+/g, '-');
}

export function getGreatestBooksScore(novelId: string): number | null {
  return Object.prototype.hasOwnProperty.call(GREATEST_BOOKS_SCORES, novelId)
    ? GREATEST_BOOKS_SCORES[novelId]
    : null;
}

export interface GreatestBooksLookupResult {
  score: number | null;
  rank: number;
}

const PERSISTED_DYNAMIC_SCORES_STORAGE_KEY = 'greatest_books_persisted_scores_v1';
const MAX_PERSISTED_DYNAMIC_SCORES = 2500;
const persistedDynamicScores = new Map<string, number>();
let dynamicScoresLoaded = false;

function ensureDynamicScoresLoaded(): void {
  if (dynamicScoresLoaded) return;
  dynamicScoresLoaded = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(PERSISTED_DYNAMIC_SCORES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const num = Number(v);
      if (k && Number.isFinite(num) && num >= 1 && num <= 100) {
        persistedDynamicScores.set(k, Math.round(num));
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function flushDynamicScoresToStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries = Array.from(persistedDynamicScores.entries()).slice(
      -MAX_PERSISTED_DYNAMIC_SCORES
    );
    window.localStorage.setItem(
      PERSISTED_DYNAMIC_SCORES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage write errors
  }
}

const GENERIC_SCORE_AUTHORS = new Set([
  'unknown',
  'anonymous',
  'traditional',
  'various',
  'various authors',
  'multiple authors',
  'ancient vedic sages',
]);

const SCORE_AUTHOR_PARTICLES = new Set([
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

function getCatalogAuthorById(): Map<string, string> {
  if (!catalogAuthorByIdCache || catalogAuthorByIdSize !== NOVELS_METADATA.length) {
    catalogAuthorByIdCache = new Map(NOVELS_METADATA.map((n) => [n.id, n.author]));
    catalogAuthorByIdSize = NOVELS_METADATA.length;
  }
  return catalogAuthorByIdCache;
}

function normalizeAuthorForScoreLookup(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractScoreAuthorSurnames(raw: string): string[] {
  const cleaned = raw
    .replace(/\([^)]*\)/g, ' ')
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
      .filter((t) => t.length >= 4 && !SCORE_AUTHOR_PARTICLES.has(t));
    if (tokens.length > 0) surnames.push(tokens[tokens.length - 1]);
  }
  return Array.from(new Set(surnames));
}

function authorsCompatibleForScoreLookup(authorA?: string, authorB?: string): boolean {
  if (!authorA || !authorB) return true;
  const normA = normalizeAuthorForScoreLookup(authorA);
  const normB = normalizeAuthorForScoreLookup(authorB);
  if (!normA || !normB || GENERIC_SCORE_AUTHORS.has(normA) || GENERIC_SCORE_AUTHORS.has(normB)) {
    return true;
  }
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    return true;
  }
  if (normA.replace(/\s+/g, '') === normB.replace(/\s+/g, '')) {
    return true;
  }
  const surnamesA = extractScoreAuthorSurnames(authorA);
  const surnamesB = new Set(extractScoreAuthorSurnames(authorB));
  if (!surnamesA.some((s) => surnamesB.has(s))) {
    return false;
  }
  const tokensA = normA.split(' ').filter(Boolean);
  const tokensB = normB.split(' ').filter(Boolean);
  if (
    tokensA.length >= 2 &&
    tokensB.length >= 2 &&
    !authorA.includes('&') &&
    !authorB.includes('&') &&
    !authorA.includes(',') &&
    !authorB.includes(',')
  ) {
    const firstA = tokensA[0];
    const firstB = tokensB[0];
    if (
      firstA !== firstB &&
      !(firstA.length === 1 && firstB.startsWith(firstA)) &&
      !(firstB.length === 1 && firstA.startsWith(firstB))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Registers persisted Greatest Books scores discovered via By Author lookups
 * so they remain available across reloads and inside the Import Queue.
 */
export function registerPersistedGreatestBooksScores(
  items: Array<{ title: string; author?: string; greatestBooksScore?: number | null }>
): void {
  ensureDynamicScoresLoaded();
  let changed = false;
  for (const item of items) {
    const rawScore = item.greatestBooksScore;
    if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) continue;
    const clamped = Math.round(rawScore);
    if (clamped < 1 || clamped > 100) continue;

    const fullNorm = normalizeTitleForGreatestBooksLookup(item.title);
    const beforeSubtitle = normalizeTitleForGreatestBooksLookup(
      item.title.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? item.title
    );
    const normAuthor = item.author ? normalizeAuthorForScoreLookup(item.author) : '';
    const useScopedKey = Boolean(normAuthor && !GENERIC_SCORE_AUTHORS.has(normAuthor));

    for (const norm of [fullNorm, beforeSubtitle]) {
      if (!norm) continue;
      const storageKey = useScopedKey ? `${normAuthor}::${norm}` : norm;
      if (persistedDynamicScores.get(storageKey) !== clamped) {
        persistedDynamicScores.set(storageKey, clamped);
        changed = true;
      }
    }
  }
  if (changed) {
    flushDynamicScoresToStorage();
  }
}

/**
 * Resolves a Greatest Books score + canonical tie-break rank for any library or queued book
 * using its imported novel ID (if known) or normalized title (validated against author when provided).
 */
export function lookupGreatestBooksEntry(book: {
  id?: string;
  importedNovelId?: string;
  title: string;
  author?: string;
}): GreatestBooksLookupResult {
  const directIds = [book.importedNovelId, book.id].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  for (const id of directIds) {
    const score = getGreatestBooksScore(id);
    if (score !== null) {
      return {
        score,
        rank: GREATEST_BOOKS_RANK_ORDER[id] ?? Number.MAX_SAFE_INTEGER,
      };
    }
  }

  const fullNorm = normalizeTitleForGreatestBooksLookup(book.title);
  const beforeSubtitle = normalizeTitleForGreatestBooksLookup(
    book.title.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? book.title
  );
  const titleCandidates = Array.from(
    new Set([fullNorm, beforeSubtitle].filter((s) => s.length > 0))
  );
  const catalogAuthors = getCatalogAuthorById();

  for (const norm of titleCandidates) {
    if (Object.prototype.hasOwnProperty.call(UNIMPORTED_GREATEST_BOOKS_SCORES, norm)) {
      return {
        score: UNIMPORTED_GREATEST_BOOKS_SCORES[norm],
        rank: 10000 + (UNIMPORTED_RANK_ORDER[norm] ?? 9999),
      };
    }
    const slug = toKebabSlug(norm);
    const catalogScore = getGreatestBooksScore(slug);
    if (
      catalogScore !== null &&
      authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(slug))
    ) {
      return {
        score: catalogScore,
        rank: GREATEST_BOOKS_RANK_ORDER[slug] ?? Number.MAX_SAFE_INTEGER,
      };
    }
    const theSlug = `the-${slug}`;
    const theCatalogScore = getGreatestBooksScore(theSlug);
    if (
      theCatalogScore !== null &&
      authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(theSlug))
    ) {
      return {
        score: theCatalogScore,
        rank: GREATEST_BOOKS_RANK_ORDER[theSlug] ?? Number.MAX_SAFE_INTEGER,
      };
    }
  }

  ensureDynamicScoresLoaded();
  const normAuthor = book.author ? normalizeAuthorForScoreLookup(book.author) : '';
  const hasSpecificAuthor = Boolean(normAuthor && !GENERIC_SCORE_AUTHORS.has(normAuthor));

  for (const norm of titleCandidates) {
    if (hasSpecificAuthor) {
      const scopedScore = persistedDynamicScores.get(`${normAuthor}::${norm}`);
      if (scopedScore !== undefined) {
        return {
          score: scopedScore,
          rank: 50000,
        };
      }
    }
    const dynamicScore = persistedDynamicScores.get(norm);
    if (dynamicScore !== undefined) {
      const slug = toKebabSlug(norm);
      const theSlug = `the-${slug}`;
      const collidesWithOtherCatalogAuthor =
        hasSpecificAuthor &&
        ((catalogAuthors.has(slug) &&
          !authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(slug))) ||
          (catalogAuthors.has(theSlug) &&
            !authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(theSlug))));
      if (!collidesWithOtherCatalogAuthor) {
        return {
          score: dynamicScore,
          rank: 50000,
        };
      }
    }
  }

  return { score: null, rank: Number.MAX_SAFE_INTEGER };
}

export function getGreatestBooksScoreForBook(book: {
  id?: string;
  importedNovelId?: string;
  title: string;
  author?: string;
}): number | null {
  return lookupGreatestBooksEntry(book).score;
}

export function compareByGreatestBooks(
  a: { id?: string; importedNovelId?: string; title: string; author?: string },
  b: { id?: string; importedNovelId?: string; title: string; author?: string }
): number {
  const aEntry = lookupGreatestBooksEntry(a);
  const bEntry = lookupGreatestBooksEntry(b);

  if (aEntry.score !== null && bEntry.score === null) return -1;
  if (aEntry.score === null && bEntry.score !== null) return 1;

  if (aEntry.score !== null && bEntry.score !== null) {
    if (aEntry.score !== bEntry.score) return bEntry.score - aEntry.score;
    if (aEntry.rank !== bEntry.rank) return aEntry.rank - bEntry.rank;
  }

  return a.title.replace(/^The\s+/i, '').localeCompare(b.title.replace(/^The\s+/i, ''));
}
