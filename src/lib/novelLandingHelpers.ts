import type { BookVersion, Novel, NovelMetadata } from '../types';
import { getQuickBookOverview } from '../data/novelShortOverviews';
import type { UnifiedSearchTab } from '../components/LibrarySearchModal';

export const HEADER_SEARCH_TAB_LABELS: Record<UnifiedSearchTab, string> = {
  all: 'All',
  books: 'Books',
  characters: 'Characters',
  chapters: 'Chapters',
  scenes: 'Scenes',
  text: 'Full Text',
  saved: 'Saved',
  companion: 'Companion',
};

export const HEADER_SEARCH_TAB_PLACEHOLDERS: Record<UnifiedSearchTab, string> = {
  all: 'Search books, characters, notes, text...',
  books: 'Search books...',
  characters: 'Search characters...',
  chapters: 'Search chapters...',
  scenes: 'Search scenes...',
  text: 'Search full text & quotes...',
  saved: 'Search saved highlights & bookmarks...',
  companion: 'Search Companion chats...',
};

export function wrapTooltipTwoLines(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 36) return cleaned;

  const words = cleaned.split(' ');
  if (words.length < 4) return cleaned;

  const half = cleaned.length / 2;
  let bestSplitIdx = -1;
  let bestDiff = Infinity;
  let runningLen = 0;

  for (let i = 0; i < words.length - 1; i++) {
    runningLen += (i > 0 ? 1 : 0) + words[i].length;
    const diff = Math.abs(runningLen - half);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplitIdx = i + 1;
    }
  }

  if (bestSplitIdx <= 0 || bestSplitIdx >= words.length) return cleaned;
  return `${words.slice(0, bestSplitIdx).join(' ')}\n${words.slice(bestSplitIdx).join(' ')}`;
}

export function buildCoverPremiseTooltip(
  novel: NovelMetadata,
  importQueueNote?: string,
  isAvailable = true,
): string {
  const coverPremise = getQuickBookOverview(novel.id, novel.description, importQueueNote);
  const raw = coverPremise
    ? isAvailable
      ? coverPremise
      : `${coverPremise} (Coming Soon)`
    : isAvailable
      ? `Open ${novel.title}`
      : `${novel.title} (Coming Soon)`;
  return wrapTooltipTwoLines(raw);
}

export interface PublicationEraBucket {
  id: string;
  label: string;
  subtitle: string;
  minYear: number;
  maxYear: number;
}

export const PUBLICATION_ERA_BUCKETS: PublicationEraBucket[] = [
  { id: '21st-century', label: '21st Century', subtitle: '2000–Present', minYear: 2000, maxYear: Infinity },
  { id: 'late-20th', label: 'Late 20th Century', subtitle: '1950–1999', minYear: 1950, maxYear: 1999 },
  { id: 'early-20th', label: 'Early 20th Century', subtitle: '1900–1949', minYear: 1900, maxYear: 1949 },
  { id: '19th-century', label: '19th Century', subtitle: '1800–1899', minYear: 1800, maxYear: 1899 },
  { id: '17th-18th', label: '17th & 18th Centuries', subtitle: '1600–1799', minYear: 1600, maxYear: 1799 },
  { id: 'medieval-renaissance', label: 'Medieval & Renaissance', subtitle: '500–1599', minYear: 500, maxYear: 1599 },
  { id: 'antiquity', label: 'Antiquity', subtitle: 'Before 500 CE', minYear: -Infinity, maxYear: 499 },
];

export function parsePublicationYear(yearStr?: string): number {
  if (!yearStr) return 0;
  const normalized = yearStr.trim();
  const isBce = /\bb\.?c\.?e?\.?\b/i.test(normalized);
  const centuryMatch = normalized.match(/(\d+)(?:st|nd|rd|th)\s+century/i);
  if (centuryMatch) {
    const century = parseInt(centuryMatch[1], 10);
    return isBce ? -((century - 1) * 100 + 50) : (century - 1) * 100 + 50;
  }
  const yearMatch = normalized.match(/\d+/);
  if (!yearMatch) return 0;
  const num = parseInt(yearMatch[0], 10);
  return isBce ? -num : num;
}

export function getNovelGenres(novel: NovelMetadata): string[] {
  if (Array.isArray(novel.genre)) {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const g of novel.genre) {
      if (g && !seen.has(g)) {
        seen.add(g);
        result.push(g);
      }
    }
    return result;
  }
  return novel.genre ? [novel.genre] : [];
}

export function getPrimaryGenre(novel: NovelMetadata): string {
  return getNovelGenres(novel)[0] || 'Uncategorized';
}

export function getPublicationEraBucket(yearNum: number): PublicationEraBucket {
  return (
    PUBLICATION_ERA_BUCKETS.find((b) => yearNum >= b.minYear && yearNum <= b.maxYear) ||
    PUBLICATION_ERA_BUCKETS[PUBLICATION_ERA_BUCKETS.length - 1]
  );
}

export interface GreatestBooksScoreBucket {
  id: string;
  label: string;
  subtitle: string;
  minScore: number | null;
  maxScore: number | null;
}

export const GREATEST_BOOKS_SCORE_BUCKETS: GreatestBooksScoreBucket[] = [
  { id: 'gb-95-100', label: 'Essential Masterpieces', subtitle: 'Score 95–100', minScore: 95, maxScore: 100 },
  { id: 'gb-90-94', label: 'Canonical Landmarks', subtitle: 'Score 90–94', minScore: 90, maxScore: 94 },
  { id: 'gb-85-89', label: 'Major Classics', subtitle: 'Score 85–89', minScore: 85, maxScore: 89 },
  { id: 'gb-80-84', label: 'Acclaimed Works', subtitle: 'Score 80–84', minScore: 80, maxScore: 84 },
  { id: 'gb-70-79', label: 'Notable Works', subtitle: 'Score 70–79', minScore: 70, maxScore: 79 },
  { id: 'gb-under-70', label: 'Other Ranked Works', subtitle: 'Score under 70', minScore: 1, maxScore: 69 },
  { id: 'gb-unranked', label: 'Unranked', subtitle: 'No Greatest Books score', minScore: null, maxScore: null },
];

export function getGreatestBooksScoreBucket(score: number | null): GreatestBooksScoreBucket {
  if (score === null || !Number.isFinite(score)) {
    return GREATEST_BOOKS_SCORE_BUCKETS[GREATEST_BOOKS_SCORE_BUCKETS.length - 1];
  }
  return (
    GREATEST_BOOKS_SCORE_BUCKETS.find(
      (b) => b.minScore !== null && b.maxScore !== null && score >= b.minScore && score <= b.maxScore,
    ) || GREATEST_BOOKS_SCORE_BUCKETS[GREATEST_BOOKS_SCORE_BUCKETS.length - 1]
  );
}

export const STATUS_GROUP_BUCKETS = [
  { id: 'status-currently-reading', label: 'Currently Reading' },
  { id: 'status-want-to-read', label: 'Want to Read' },
  { id: 'status-in-progress', label: 'In Progress' },
  { id: 'status-not-started', label: 'Not Started' },
  { id: 'status-completed', label: 'Completed' },
] as const;

export function formatLastReadLabel(timestamp: number, nowDate: Date = new Date()): string {
  if (!timestamp || timestamp <= 0) return 'Not started';
  const date = new Date(timestamp);
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffDays <= 0) return 'Read today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatContextTimestamp(timestamp?: number, nowDate: Date = new Date()): string {
  if (!timestamp || timestamp <= 0) return '';
  const date = new Date(timestamp);
  const timeStr = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffDays === 0) return `Today, ${timeStr}`;
  if (diffDays === 1) return `Yesterday, ${timeStr}`;
  const sameYear = date.getFullYear() === nowDate.getFullYear();
  const dateStr = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${dateStr}, ${timeStr}`;
}

export interface EntryPassageContext {
  before?: { speaker?: string; text: string };
  current?: { speaker?: string; text: string };
  after?: { speaker?: string; text: string };
}

export interface HoveredEntryContextTarget {
  source: 'highlights' | 'history';
  itemId: string;
  novelId: string;
  novelTitle?: string;
  novelAuthor?: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  speakerName?: string;
  entryText: string;
  isHighlightQuote: boolean;
  note?: string;
  aiInsight?: string;
  tags?: string[];
  timestamp?: number;
  rowRect: { top: number; bottom: number; left: number; right: number; height: number };
}

export function extractPassageContextFromNovel(
  novelData: Novel | null,
  chapterIndex: number,
  sceneIndex: number,
  dialogueIndex: number,
): EntryPassageContext | null {
  if (!novelData) return null;
  const chapter = novelData.chapters?.[chapterIndex];
  const scene = chapter?.scenes?.[sceneIndex];
  const lines = scene?.dialogue;
  if (!Array.isArray(lines) || lines.length === 0) return null;

  const resolveSpeaker = (characterId?: string): string | undefined => {
    if (!characterId || characterId === 'narrator') return undefined;
    return novelData.characters?.[characterId]?.name || undefined;
  };

  const formatLine = (idx: number): { speaker?: string; text: string } | undefined => {
    if (idx < 0 || idx >= lines.length) return undefined;
    const line = lines[idx];
    const trimmed = typeof line?.text === 'string' ? line.text.trim() : '';
    if (!trimmed) return undefined;
    return { speaker: resolveSpeaker(line.characterId), text: trimmed };
  };

  const current = formatLine(dialogueIndex);
  const before = formatLine(dialogueIndex - 1);
  const after = formatLine(dialogueIndex + 1);
  if (!current && !before && !after) return null;
  return { before, current, after };
}
