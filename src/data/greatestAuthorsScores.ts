/**
 * Hydrated dynamically at runtime from S3 (`catalog-data/core-catalog.json.gz`).
 */
export const GREATEST_AUTHORS_SCORES: Record<string, number> = {};

export const GREATEST_AUTHORS_RANK_ORDER: Record<string, number> = {};

export function hydrateGreatestAuthorsScoresData(
  scores: Record<string, number>,
): void {
  Object.assign(GREATEST_AUTHORS_SCORES, scores);
  for (const key of Object.keys(GREATEST_AUTHORS_RANK_ORDER)) {
    delete GREATEST_AUTHORS_RANK_ORDER[key];
  }
  Object.keys(GREATEST_AUTHORS_SCORES).forEach((key, index) => {
    GREATEST_AUTHORS_RANK_ORDER[key] = index;
  });
}

function normalizeAuthorScoreKey(raw: string): string {
  return raw
    .replace(/\s*\([^)]*\)/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface GreatestAuthorLookupResult {
  score: number | null;
  rank: number;
}

/**
 * Resolves a Greatest Books Author score + canonical tie-break rank for an author name.
 * Handles diacritics, initials, parentheticals, and co-author strings cleanly.
 */
export function lookupGreatestAuthorEntry(
  authorName: string,
): GreatestAuthorLookupResult {
  if (!authorName || typeof authorName !== 'string') {
    return { score: null, rank: Number.MAX_SAFE_INTEGER };
  }

  const fullKey = normalizeAuthorScoreKey(authorName);
  if (fullKey && Object.prototype.hasOwnProperty.call(GREATEST_AUTHORS_SCORES, fullKey)) {
    return {
      score: GREATEST_AUTHORS_SCORES[fullKey],
      rank: GREATEST_AUTHORS_RANK_ORDER[fullKey] ?? Number.MAX_SAFE_INTEGER,
    };
  }

  // Try matching individual co-authors (e.g. "Alexander Hamilton, James Madison & John Jay")
  const segments = authorName
    .replace(/\s*\([^)]*\)/g, '')
    .split(/\s*(?:&|,|;|\band\b)\s*/i)
    .map((s) => normalizeAuthorScoreKey(s))
    .filter(Boolean);

  let best: GreatestAuthorLookupResult = {
    score: null,
    rank: Number.MAX_SAFE_INTEGER,
  };

  for (const seg of segments) {
    if (Object.prototype.hasOwnProperty.call(GREATEST_AUTHORS_SCORES, seg)) {
      const score = GREATEST_AUTHORS_SCORES[seg];
      const rank = GREATEST_AUTHORS_RANK_ORDER[seg] ?? Number.MAX_SAFE_INTEGER;
      if (
        best.score === null ||
        score > best.score ||
        (score === best.score && rank < best.rank)
      ) {
        best = { score, rank };
      }
    }
  }

  return best;
}

export function getGreatestAuthorScore(authorName: string): number | null {
  return lookupGreatestAuthorEntry(authorName).score;
}

/**
 * Compares two authors by Greatest Books Author Score (highest first),
 * then canonical rank order, then alphabetical name.
 */
export function compareAuthorsByGreatestScore(
  authorA: string,
  authorB: string,
  direction: 'desc' | 'asc' = 'desc',
): number {
  const a = lookupGreatestAuthorEntry(authorA);
  const b = lookupGreatestAuthorEntry(authorB);

  // Unranked authors always sink to the bottom regardless of asc/desc
  if (a.score !== null && b.score === null) return -1;
  if (a.score === null && b.score !== null) return 1;

  if (a.score !== null && b.score !== null) {
    if (a.score !== b.score) {
      return direction === 'desc' ? b.score - a.score : a.score - b.score;
    }
    if (a.rank !== b.rank) {
      return direction === 'desc' ? a.rank - b.rank : b.rank - a.rank;
    }
  }

  return authorA.localeCompare(authorB, undefined, { sensitivity: 'base' });
}
