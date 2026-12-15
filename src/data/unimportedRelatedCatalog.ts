import { NovelMetadata } from '../types';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  ImportQueueItem,
} from '../services/importQueueService';

export interface UnimportedBookEntry {
  id: string;
  title: string;
  author: string;
  year: string;
  genre: string;
  genres: string[];
  moods: string[];
  blurb: string;
  tags: string[];
  /** Explicit library novel IDs this work pairs especially closely with. */
  relatedToIds?: string[];
  seriesKey?: string;
}

export interface UnimportedRelatedMatch {
  book: UnimportedBookEntry;
  score: number;
  reason: string;
}

/**
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const UNIMPORTED_RELATED_CATALOG: UnimportedBookEntry[] = [];

const STOPWORDS = new Set([
  'about', 'across', 'after', 'among', 'around', 'before', 'between', 'book',
  'classic', 'could', 'edition', 'first', 'follow', 'follows', 'found', 'great',
  'having', 'human', 'into', 'life', 'lives', 'novel', 'other', 'people',
  'present', 'rather', 'same', 'several', 'should', 'since', 'some', 'story',
  'stories', 'study', 'their', 'there', 'these', 'they', 'this', 'those',
  'though', 'three', 'through', 'times', 'together', 'toward', 'under', 'until',
  'where', 'which', 'while', 'within', 'without', 'world', 'would', 'years',
]);

function toStringList(value?: string | string[]): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v) => v.trim())
    .filter(Boolean);
}

function normalizeAuthors(author: string): string[] {
  return author
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split(/\s*(?:&|,|\band\b)\s*/i)
    .map((part) => part.replace(/\./g, '').replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 2);
}

function parseNumericYear(year?: string): number | null {
  if (!year) return null;
  const match = year.match(/(-?\d{3,4})/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  if (Number.isNaN(num)) return null;
  if (/bce|bc/i.test(year) && num > 0) return -num;
  return num;
}

function extractKeywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z]{4,}/g) || [];
  const out = new Set<string>();
  for (const w of words) {
    if (!STOPWORDS.has(w)) {
      out.add(w);
    }
  }
  return out;
}

/**
 * Returns top related books that have NOT yet been imported into the library,
 * ranked by direct editorial pairing, author, genre, mood, era, and thematic overlap.
 */
export function getUnimportedRelatedBooks(
  current: NovelMetadata,
  allImportedNovels: NovelMetadata[],
  limit: number = 8,
  importedQueueItems: ImportQueueItem[] = [],
): UnimportedRelatedMatch[] {
  const currentAuthors = new Set(normalizeAuthors(current.author || ''));
  const currentGenres = toStringList(current.genre);
  const currentGenreSet = new Set(currentGenres.map((g) => g.toLowerCase()));
  const currentMoods = toStringList(current.mood);
  const currentMoodSet = new Set(currentMoods.map((m) => m.toLowerCase()));
  const currentYear = parseNumericYear(current.year);
  const currentKeywords = extractKeywords(
    `${current.title} ${current.description || ''} ${currentGenres.join(' ')}`,
  );
  const completedQueueItems = importedQueueItems.filter(
    (item) => item.status === 'imported',
  );

  const scored: UnimportedRelatedMatch[] = [];
  const fallbackScored: UnimportedRelatedMatch[] = [];

  for (const candidate of UNIMPORTED_RELATED_CATALOG) {
    if (findMatchingLibraryNovel(candidate.title, candidate.author, allImportedNovels)) {
      continue;
    }
    if (
      completedQueueItems.length > 0 &&
      findDuplicateQueueItem(candidate.title, candidate.author, completedQueueItems)
    ) {
      continue;
    }

    let score = 0;

    const isDirectPair = Boolean(candidate.relatedToIds?.includes(current.id));
    if (isDirectPair) {
      score += 68;
    }

    const candAuthors = normalizeAuthors(candidate.author);
    const sameAuthor = candAuthors.some((a) => currentAuthors.has(a));
    if (sameAuthor) {
      score += 55;
    }

    const sharedGenres = candidate.genres.filter((g) =>
      currentGenreSet.has(g.toLowerCase()),
    );
    if (sharedGenres.length > 0) {
      score += sharedGenres.length * 16;
      if (
        currentGenres[0] &&
        candidate.genres[0] &&
        currentGenres[0].toLowerCase() === candidate.genres[0].toLowerCase()
      ) {
        score += 6;
      }
    }

    const sharedMoods = candidate.moods.filter((m) =>
      currentMoodSet.has(m.toLowerCase()),
    );
    if (sharedMoods.length > 0) {
      score += sharedMoods.length * 9;
    }

    const candYear = parseNumericYear(candidate.year);
    if (currentYear !== null && candYear !== null) {
      const diff = Math.abs(currentYear - candYear);
      if (diff <= 30) score += 6;
      else if (diff <= 80) score += 3;
    }

    const candKeywords = extractKeywords(
      `${candidate.title} ${candidate.blurb} ${candidate.tags.join(' ')}`,
    );
    let keywordHits = 0;
    for (const kw of candKeywords) {
      if (currentKeywords.has(kw)) {
        keywordHits += 1;
      }
    }
    if (keywordHits > 0) {
      score += Math.min(18, keywordHits * 4);
    }

    let reason = candidate.genre || 'Recommended Classic';
    if (sameAuthor) {
      reason = 'Same Author';
    } else if (isDirectPair) {
      reason = sharedGenres[0]
        ? `Companion Work · ${sharedGenres[0]}`
        : `Companion Work · ${candidate.genre}`;
    } else if (sharedGenres.length > 0) {
      reason = sharedGenres.slice(0, 2).join(' · ');
    } else if (sharedMoods.length > 0) {
      reason = `${sharedMoods[0]} Mood`;
    }

    if (score >= 12) {
      scored.push({ book: candidate, score, reason });
    } else {
      fallbackScored.push({ book: candidate, score, reason });
    }
  }

  const sortMatches = (list: UnimportedRelatedMatch[]) =>
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.book.title.localeCompare(b.book.title);
    });

  if (scored.length > 0) {
    return sortMatches(scored).slice(0, limit);
  }

  return sortMatches(fallbackScored).slice(0, Math.min(limit, 8));
}
