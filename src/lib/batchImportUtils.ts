import type { NovelMetadata } from "../types.ts";
import type { ImportQueueItem } from "../services/importQueueService.ts";
import type {
  DiscoveredBookSource,
  DiscoverySourceArchive,
  ReimportQueueEntryDto,
} from "../services/importService.ts";
import type { ImportBookMode } from "./importCostEstimator.ts";
import type { BookImportDraft } from "../components/BookImporterTab.tsx";
import {
  canonicalizeBookTitle,
  extractAuthorSurname,
} from "./bookSearchDedupe.ts";
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from "../data/novelShortOverviews.ts";
import { lookupGreatestBooksListPremise } from "../data/greatestBooksListPremises.ts";
import { getGreatestBooksScoreForBook } from "../data/greatestBooksScores.ts";
import { getGreatestAuthorScore } from "../data/greatestAuthorsScores.ts";

export type BatchImportMode = "import" | "reimport";

export interface BatchQueueItem {
  /** Stable unique ID within the batch (queueItem.id or novel.id) */
  id: string;
  mode: BatchImportMode;
  novelId?: string;
  queueItemId?: string;
  title: string;
  author: string;
  translatedBy?: string;
  year?: string;
  sourceUrl?: string;
  shortOverview?: string;
  reimportReason?: string;
  reimportCategory?: string;
  reimportSeverity?: "critical" | "high" | "standard";
  recommendedBookMode?: ImportBookMode;
  goodreadsRating?: number;
  goodreadsUrl?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  wikipediaUrl?: string;
  greatestBooksScore?: number | null;
  greatestAuthorScore?: number | null;
}

const ARCHIVE_PRIORITY_BONUS: Record<DiscoverySourceArchive, number> = {
  standard_ebooks: 35,
  gutenberg: 14,
  wikisource: 7,
  internet_archive: 4,
  web_search: 0,
};

const FORMAT_PRIORITY_BONUS: Record<DiscoveredBookSource["format"], number> = {
  epub: 6,
  txt: 4,
  wikisource: 2,
  html: 0,
};

const DERIVATIVE_NOISE_REGEX =
  /\b(?:study\s+guide|reading\s+guide|literature\s+guide|cliffs?\s*notes|spark\s*notes|york\s+notes|coles\s+notes|book\s+summary|summary\s+and\s+analysis|abridged\s+version|teacher'?s\s+guide)\b/i;

function normalizeTokens(raw: string): string[] {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !/^(?:the|and|of|in|to|a|an|for|on|at|by|or|la|le|el|de|des|du)$/.test(t));
}

function surnamesMatch(expected: string, candidate: string): boolean {
  if (!expected || !candidate) return false;
  if (expected === candidate) return true;
  // Handle minor transliteration variants ("dostoyevsky" vs "dostoevsky", "tolstoi" vs "tolstoy")
  if (expected.length >= 5 && candidate.length >= 5) {
    if (expected.slice(0, 5) === candidate.slice(0, 5)) return true;
  }
  return false;
}

/**
 * Checks whether a URL points to Standard Ebooks (preferred #1 public-domain EPUB source).
 */
export function isStandardEbooksUrl(url?: string | null): boolean {
  const trimmed = String(url || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return /(^|\.)standardebooks\.org$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Checks whether a URL looks like a directly fetchable public-domain book source
 * (Standard Ebooks, Project Gutenberg, Wikisource, Internet Archive, or raw .txt/.epub).
 */
export function isDirectPublicDomainBookUrl(url?: string | null): boolean {
  const trimmed = String(url || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (
      host.includes("standardebooks.org") ||
      host.includes("gutenberg.org") ||
      host.includes("wikisource.org") ||
      host.includes("archive.org")
    ) {
      return true;
    }
    if (/\.(?:epub|txt|html?)$/i.test(path)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function parseNumericYear(year?: string | null): number | null {
  const raw = String(year || "").trim();
  if (!raw) return null;
  const isBce = /\b(?:bce|bc)\b/i.test(raw);
  const match = raw.match(/\d{1,4}/);
  if (!match) return null;
  const num = Number.parseInt(match[0], 10);
  if (!Number.isFinite(num)) return null;
  return isBce ? -num : num;
}

/**
 * Determines whether a batch item should default to Grounded Editorial Adaptation
 * rather than searching public-domain full-text archives.
 */
export function shouldDefaultToAdaptation(item: BatchQueueItem): boolean {
  if (item.recommendedBookMode === "editorial_adaptation") {
    return true;
  }
  if (isDirectPublicDomainBookUrl(item.sourceUrl)) {
    return false;
  }
  if (
    item.recommendedBookMode === "public_domain_prose" ||
    item.recommendedBookMode === "early_modern_verse"
  ) {
    return false;
  }
  const numericYear = parseNumericYear(item.year);
  return numericYear !== null && numericYear >= 1931;
}

/**
 * Ranks and filters multi-archive search results to select only high-confidence matches
 * for the requested title & author so automated batch runs never import the wrong book.
 */
export function pickBestMatchingArchiveSources(
  results: DiscoveredBookSource[],
  expectedTitle: string,
  expectedAuthor: string,
  maxCandidates = 2,
): DiscoveredBookSource[] {
  const expectedTitleInfo = canonicalizeBookTitle(expectedTitle, expectedAuthor);
  const expectedSurname = extractAuthorSurname(expectedAuthor);
  const expectedTokens = normalizeTokens(expectedTitle);
  const expectedTitleIsNoise = DERIVATIVE_NOISE_REGEX.test(expectedTitle);

  const scored: Array<{ candidate: DiscoveredBookSource; score: number }> = [];

  for (const candidate of results) {
    if (!candidate.textUrl) continue;
    if (!expectedTitleIsNoise && DERIVATIVE_NOISE_REGEX.test(candidate.title)) {
      continue;
    }

    const candTitleInfo = canonicalizeBookTitle(candidate.title, candidate.author);
    const candSurname = extractAuthorSurname(candidate.author);
    const candTokens = normalizeTokens(candidate.title);

    // 1. Evaluate author compatibility
    let authorScore = 0;
    if (expectedSurname) {
      if (candSurname) {
        if (surnamesMatch(expectedSurname, candSurname)) {
          authorScore = 60;
        } else {
          // Check if expected surname appears anywhere in candidate's author string (e.g., co-authors / translators)
          const candAuthorNorm = String(candidate.author || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
          if (candAuthorNorm.includes(expectedSurname)) {
            authorScore = 45;
          } else {
            // Clearly different author — skip to avoid wrong book!
            continue;
          }
        }
      } else {
        // Candidate author is unknown/empty — only allow if title is a strong exact match
        authorScore = 5;
      }
    }

    // 2. Evaluate title compatibility
    let titleScore = 0;
    if (
      expectedTitleInfo.key &&
      candTitleInfo.key &&
      expectedTitleInfo.key === candTitleInfo.key
    ) {
      titleScore = 100;
    } else if (
      expectedTitleInfo.key.length >= 5 &&
      candTitleInfo.key.length >= 5 &&
      (candTitleInfo.key.startsWith(expectedTitleInfo.key) ||
        expectedTitleInfo.key.startsWith(candTitleInfo.key))
    ) {
      titleScore = 76;
    } else if (expectedTokens.length > 0 && candTokens.length > 0) {
      const candSet = new Set(candTokens);
      const expectedSet = new Set(expectedTokens);
      let intersection = 0;
      for (const tok of expectedSet) {
        if (candSet.has(tok)) intersection++;
      }
      const recall = intersection / expectedSet.size;
      const precision = intersection / candSet.size;
      if (recall >= 0.85 && precision >= 0.5) {
        titleScore = Math.round(55 + precision * 20);
      } else if (recall >= 0.75 && authorScore >= 45 && expectedSet.size >= 2) {
        titleScore = 52;
      }
    }

    // Require strong title match; if author was missing on candidate, require exact title match
    if (titleScore < 50) continue;
    if (expectedSurname && !candSurname && titleScore < 95) continue;

    const archiveBonus = ARCHIVE_PRIORITY_BONUS[candidate.source] ?? 0;
    const formatBonus = FORMAT_PRIORITY_BONUS[candidate.format] ?? 0;
    const totalScore = titleScore + authorScore + archiveBonus + formatBonus;

    scored.push({ candidate, score: totalScore });
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by URL and return top N
  const seenUrls = new Set<string>();
  const picked: DiscoveredBookSource[] = [];
  for (const entry of scored) {
    if (seenUrls.has(entry.candidate.textUrl)) continue;
    seenUrls.add(entry.candidate.textUrl);
    picked.push(entry.candidate);
    if (picked.length >= maxCandidates) break;
  }

  return picked;
}

export function buildBatchQueueItemFromImportQueue(
  item: ImportQueueItem,
): BatchQueueItem {
  const cleanedQueueNote = cleanImportQueueNote(item.notes);
  const preservedPremise =
    (isMeaningfulImportQueueNote(cleanedQueueNote) ? cleanedQueueNote : undefined) ??
    lookupGreatestBooksListPremise(item.title, item.author) ??
    undefined;

  return {
    id: item.id,
    mode: "import",
    queueItemId: item.id,
    title: item.title,
    author: item.author,
    year: item.year,
    sourceUrl: item.sourceUrl,
    wikidataId: item.wikidataId,
    openLibraryWorkId: item.openLibraryWorkId,
    shortOverview: preservedPremise,
    greatestBooksScore: getGreatestBooksScoreForBook({
      importedNovelId: item.importedNovelId,
      title: item.title,
      author: item.author,
    }),
    greatestAuthorScore: getGreatestAuthorScore(item.author),
  };
}

export function buildBatchQueueItemFromReimport(
  entry: ReimportQueueEntryDto,
  novel: NovelMetadata,
): BatchQueueItem {
  const preservedPremise =
    (novel.id !== "hugo-and-nebula-masters"
      ? getQuickBookOverview(novel.id, novel.description)
      : undefined) ||
    lookupGreatestBooksListPremise(novel.title, novel.author) ||
    undefined;

  return {
    id: novel.id,
    mode: "reimport",
    novelId: novel.id,
    title: novel.title,
    author: novel.author,
    translatedBy: novel.translatedBy,
    year: novel.year,
    reimportReason: `${entry.category}: ${entry.reason}`,
    reimportCategory: entry.category,
    reimportSeverity: entry.severity,
    recommendedBookMode: entry.recommendedBookMode,
    goodreadsRating: novel.goodreadsRating,
    goodreadsUrl: novel.goodreadsUrl,
    wikidataId: novel.wikidataId,
    openLibraryWorkId: novel.openLibraryWorkId,
    wikipediaUrl: novel.wikipediaUrl,
    shortOverview: preservedPremise,
    greatestBooksScore: getGreatestBooksScoreForBook({
      importedNovelId: novel.id,
      title: novel.title,
      author: novel.author,
    }),
    greatestAuthorScore: getGreatestAuthorScore(novel.author),
  };
}

export function batchItemToBookImportDraft(
  item: BatchQueueItem,
  jobId?: string,
): BookImportDraft {
  return {
    jobId,
    novelId: item.novelId,
    isReimport: item.mode === "reimport",
    reimportReason: item.reimportReason,
    recommendedBookMode: item.recommendedBookMode,
    title: item.title,
    author: item.author,
    translatedBy: item.translatedBy,
    year: item.year,
    sourceUrl: item.sourceUrl,
    queueItemId: item.queueItemId,
    goodreadsRating: item.goodreadsRating,
    goodreadsUrl: item.goodreadsUrl,
    wikidataId: item.wikidataId,
    openLibraryWorkId: item.openLibraryWorkId,
    wikipediaUrl: item.wikipediaUrl,
    shortOverview: item.shortOverview,
    greatestBooksScore: item.greatestBooksScore,
    greatestAuthorScore: item.greatestAuthorScore,
  };
}
