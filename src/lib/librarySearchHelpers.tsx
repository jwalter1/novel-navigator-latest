import React from 'react';
import { cn } from '@/lib/utils';
import { BookVersion, NovelMetadata } from '../types';
import type { PersonalChatMatch, PersonalSavedMatch } from './personalLibrarySearch';
import type { RecentSearchItemKind, RecentSearchSelection } from './recentSearchItems';
import type { TranslationKey } from '../i18n/translations';

type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function stripSearchHighlightMarkup(text: string): string {
  return text.replace(/\[\[\/?H\]\]|<\/?mark>/gi, '');
}

export type UnifiedSearchTab =
  | 'all'
  | 'books'
  | 'characters'
  | 'chapters'
  | 'scenes'
  | 'text'
  | 'saved'
  | 'companion';

export type SearchModeOption = 'keyword' | 'hybrid';

export type ServerSearchScope = 'all' | 'characters' | 'chapters' | 'scenes' | 'text';

export interface LibraryCharacterResultItem {
  id: number;
  novelId: string;
  characterId: string;
  name: string;
  color: string;
  description: string;
  personality: string;
  relationships: string;
  significance: string;
  isMain: boolean;
  bookTitle: string;
  bookAuthor: string;
  bookYear: string;
  matchedField: 'name' | 'description' | 'personality' | 'relationships' | 'significance';
  snippet: string;
  rank: number;
}

export interface LibrarySectionResultItem {
  id: number;
  kind: 'chapter' | 'scene';
  novelId: string;
  version: BookVersion;
  bookTitle: string;
  bookAuthor: string;
  bookYear: string;
  chapterIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneIndex: number;
  sceneTitle: string;
  title: string;
  rank: number;
}

export interface LibrarySearchResultItem {
  id: number;
  novelId: string;
  version: BookVersion;
  bookTitle: string;
  bookAuthor: string;
  bookYear: string;
  chapterIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneIndex: number;
  sceneTitle: string;
  dialogueIndex: number;
  speakerId: string | null;
  speakerName: string | null;
  text: string;
  snippet: string;
  modernSnippet: string | null;
  rank: number;
  matchSource?: 'exact' | 'hybrid' | 'semantic' | 'expanded';
}

export interface LibraryPassageJumpTarget {
  novelId: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  matchText?: string;
}

export interface LibrarySectionBookmarkTarget {
  kind: 'chapter' | 'scene';
  novelId: string;
  version: BookVersion;
  chapterIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneIndex: number;
  sceneTitle: string;
}

export interface LibraryRecentBookItem {
  novel: NovelMetadata;
  timestamp: number;
  editionVersion: BookVersion;
  readPages: number;
  totalPages: number;
  percent: number;
  locationText: string;
}

export type FlatNavItem =
  | { type: 'recent'; key: string; item: LibraryRecentBookItem }
  | { type: 'recentSearch'; key: string; item: RecentSearchSelection }
  | { type: 'book'; key: string; book: NovelMetadata }
  | { type: 'character'; key: string; item: LibraryCharacterResultItem }
  | { type: 'saved'; key: string; item: PersonalSavedMatch }
  | { type: 'chat'; key: string; item: PersonalChatMatch }
  | { type: 'chapter'; key: string; item: LibrarySectionResultItem }
  | { type: 'scene'; key: string; item: LibrarySectionResultItem }
  | { type: 'passage'; key: string; item: LibrarySearchResultItem };

export type BlendedRecentEntry =
  | {
      kind: 'book-reading';
      key: string;
      sortTs: number;
      isLatestRead: boolean;
      book: LibraryRecentBookItem;
      matchedSearchItemId?: string;
    }
  | {
      kind: 'search-selection';
      key: string;
      sortTs: number;
      selection: RecentSearchSelection;
      removable?: boolean;
    };

export const SEARCH_TAB_LABELS: Record<UnifiedSearchTab, string> = {
  all: 'All',
  books: 'Books',
  characters: 'Characters',
  chapters: 'Chapters',
  scenes: 'Scenes',
  text: 'Full Text',
  saved: 'Saved',
  companion: 'Companion',
};

export const SEARCH_TAB_PLACEHOLDERS: Record<UnifiedSearchTab, string> = {
  all: 'Search books, characters, notes, chats, scenes, or quotes...',
  books: 'Search books by title, author, genre, or year...',
  characters: 'Search characters by name, traits, or relationships...',
  chapters: 'Search chapter titles or numbers...',
  scenes: 'Search scene titles or settings...',
  text: 'Search quotes, themes, or passages across full text...',
  saved: 'Search your highlights, notes, tags, and bookmarks...',
  companion: 'Search your AI Reading Companion conversations...',
};

export const SEARCH_TAB_LOADING_LABELS: Record<ServerSearchScope, string> = {
  all: 'Searching across the library...',
  characters: 'Searching characters...',
  chapters: 'Searching chapters...',
  scenes: 'Searching scenes...',
  text: 'Searching full text...',
};

export const EXAMPLE_QUERIES_BY_TAB: Record<
  UnifiedSearchTab,
  Array<{ label: string; query: string }>
> = {
  all: [
    { label: 'Pride and Prejudice', query: 'Pride and Prejudice' },
    { label: 'Captain Ahab', query: 'Captain Ahab' },
    { label: '"white whale"', query: '"white whale"' },
    { label: 'unrequited love at a lavish party', query: 'unrequited love at a lavish party' },
  ],
  books: [
    { label: 'Pride and Prejudice', query: 'Pride and Prejudice' },
    { label: 'Herman Melville', query: 'Herman Melville' },
    { label: 'Gothic', query: 'Gothic' },
    { label: '1813', query: '1813' },
  ],
  characters: [
    { label: 'Captain Ahab', query: 'Captain Ahab' },
    { label: 'Elizabeth Bennet', query: 'Elizabeth Bennet' },
    { label: 'Sherlock Holmes', query: 'Sherlock Holmes' },
    { label: 'Heathcliff', query: 'Heathcliff' },
  ],
  chapters: [
    { label: 'Loomings', query: 'Loomings' },
    { label: 'Chapter 1', query: 'Chapter 1' },
    { label: 'Epilogue', query: 'Epilogue' },
    { label: 'Letter', query: 'Letter' },
  ],
  scenes: [
    { label: 'Quarter-Deck', query: 'Quarter-Deck' },
    { label: 'Pemberley', query: 'Pemberley' },
    { label: 'Baker Street', query: 'Baker Street' },
    { label: 'Storm', query: 'Storm' },
  ],
  text: [
    { label: '"Call me Ishmael"', query: '"Call me Ishmael"' },
    { label: '"white whale"', query: '"white whale"' },
    { label: 'unrequited love at a lavish party', query: 'unrequited love at a lavish party' },
    { label: 'revenge and obsession', query: 'revenge and obsession' },
  ],
  saved: [],
  companion: [],
};

export const CHARACTER_FIELD_LABELS: Record<LibraryCharacterResultItem['matchedField'], string> = {
  name: 'Character',
  description: 'Appearance & bio',
  personality: 'Personality',
  relationships: 'Relationships',
  significance: 'Significance',
};

export const RECENT_KIND_LABELS: Record<RecentSearchItemKind, string> = {
  book: 'Book',
  character: 'Character',
  chapter: 'Chapter',
  scene: 'Scene',
  passage: 'Passage',
  highlight: 'Highlight',
  bookmark: 'Bookmark',
  chat: 'AI Companion',
};

export const EMPTY_TAB_HEADINGS: Record<UnifiedSearchTab, string> = {
  all: 'Most Recent',
  books: 'Recent Books',
  characters: 'Recent Characters',
  chapters: 'Recent Chapters',
  scenes: 'Recent Scenes',
  text: 'Recent Passages',
  saved: 'Recent Saved',
  companion: 'Recent Companion Chats',
};

export const EMPTY_TAB_DESCRIPTIONS: Record<UnifiedSearchTab, string> = {
  all: 'Search books, characters, highlights, companion chats, and full text',
  books: 'No recent books yet — search by title, author, or genre',
  characters: 'No recent characters yet — search any character name or trait',
  chapters: 'No recent chapters yet — search chapter titles or numbers',
  scenes: 'No recent scenes yet — search scene titles or settings',
  text: 'No recent passages yet — search quotes, themes, or keywords across full text',
  saved: 'No recent highlights or bookmarks yet — save passages while reading to see them here',
  companion: 'No recent AI Companion chats yet — ask the Companion while reading to see them here',
};

export function getLocalizedSearchTabLabel(tab: UnifiedSearchTab, t: TranslateFn): string {
  switch (tab) {
    case 'all': return t('searchTabAll');
    case 'books': return t('searchTabBooks');
    case 'characters': return t('searchTabCharacters');
    case 'chapters': return t('searchTabChapters');
    case 'scenes': return t('searchTabScenes');
    case 'text': return t('searchTabFullText');
    case 'saved': return t('searchTabSaved');
    case 'companion': return t('searchTabCompanion');
  }
}

export function getLocalizedSearchTabPlaceholder(tab: UnifiedSearchTab, t: TranslateFn): string {
  switch (tab) {
    case 'all': return t('searchPlaceholderAll');
    case 'books': return t('searchPlaceholderBooks');
    case 'characters': return t('searchPlaceholderCharacters');
    case 'chapters': return t('searchPlaceholderChapters');
    case 'scenes': return t('searchPlaceholderScenes');
    case 'text': return t('searchPlaceholderText');
    case 'saved': return t('searchPlaceholderSaved');
    case 'companion': return t('searchPlaceholderCompanion');
  }
}

export function getLocalizedSearchLoadingLabel(scope: ServerSearchScope, t: TranslateFn): string {
  switch (scope) {
    case 'all': return t('searchingLibrary');
    case 'characters': return t('searchingCharacters');
    case 'chapters': return t('searchingChapters');
    case 'scenes': return t('searchingScenes');
    case 'text': return t('searchingFullText');
  }
}

export function getLocalizedCharacterFieldLabel(
  field: LibraryCharacterResultItem['matchedField'],
  t: TranslateFn,
): string {
  switch (field) {
    case 'name': return t('searchFieldCharacter');
    case 'description': return t('searchFieldAppearanceBio');
    case 'personality': return t('searchFieldPersonality');
    case 'relationships': return t('searchFieldRelationships');
    case 'significance': return t('searchFieldSignificance');
  }
}

export function getLocalizedRecentKindLabel(kind: RecentSearchItemKind, t: TranslateFn): string {
  switch (kind) {
    case 'book': return t('searchKindBook');
    case 'character': return t('searchKindCharacter');
    case 'chapter': return t('searchKindChapter');
    case 'scene': return t('searchKindScene');
    case 'passage': return t('searchKindPassage');
    case 'highlight': return t('searchKindHighlight');
    case 'bookmark': return t('searchKindBookmark');
    case 'chat': return t('searchKindCompanion');
  }
}

export function getLocalizedEmptyTabHeading(tab: UnifiedSearchTab, t: TranslateFn): string {
  switch (tab) {
    case 'all': return t('searchEmptyHeadingAll');
    case 'books': return t('searchEmptyHeadingBooks');
    case 'characters': return t('searchEmptyHeadingCharacters');
    case 'chapters': return t('searchEmptyHeadingChapters');
    case 'scenes': return t('searchEmptyHeadingScenes');
    case 'text': return t('searchEmptyHeadingText');
    case 'saved': return t('searchEmptyHeadingSaved');
    case 'companion': return t('searchEmptyHeadingCompanion');
  }
}

export function getLocalizedEmptyTabDescription(tab: UnifiedSearchTab, t: TranslateFn): string {
  switch (tab) {
    case 'all': return t('searchEmptyDescAll');
    case 'books': return t('searchEmptyDescBooks');
    case 'characters': return t('searchEmptyDescCharacters');
    case 'chapters': return t('searchEmptyDescChapters');
    case 'scenes': return t('searchEmptyDescScenes');
    case 'text': return t('searchEmptyDescText');
    case 'saved': return t('searchEmptyDescSaved');
    case 'companion': return t('searchEmptyDescCompanion');
  }
}

export const INITIAL_VISIBLE_RECENT_ROWS = 3;
export const MAX_RECENT_PER_TAB = 10;
export const MOBILE_RECENT_INITIAL_BATCH = 8;
export const MOBILE_RECENT_BATCH_SIZE = 8;
export const MAX_MOBILE_RECENT_PER_TAB = 100;
export const NON_CHARACTER_SPEAKER_RE =
  /^(narrator|narration|system|unknown|none|stage|direction|epigraph|title|heading)$/i;
export const PAGE_SIZE = 24;

export function getServerScopeForTab(tab: UnifiedSearchTab): ServerSearchScope | null {
  if (
    tab === 'all' ||
    tab === 'characters' ||
    tab === 'chapters' ||
    tab === 'scenes' ||
    tab === 'text'
  ) {
    return tab;
  }
  return null;
}

export function buildSearchKey(
  trimmedQuery: string,
  author: string,
  novelId: string,
  exact: boolean,
): string {
  return `${trimmedQuery}\0${author}\0${novelId}\0${exact ? '1' : '0'}`;
}

export class NonJsonSearchResponseError extends Error {
  constructor() {
    super('Search service is temporarily restarting. Please try again in a moment.');
    this.name = 'NonJsonSearchResponseError';
  }
}

export async function parseSearchJsonSafely<T>(res: Response): Promise<T | null> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (
    !trimmed ||
    trimmed.startsWith('<') ||
    (contentType &&
      !contentType.includes('json') &&
      !trimmed.startsWith('{') &&
      !trimmed.startsWith('['))
  ) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export function shouldRunSemanticStage(rawQuery: string, exactOverride: boolean): boolean {
  if (exactOverride) return false;
  const trimmed = rawQuery.trim();
  if (trimmed.length < 3) return false;
  // Respect quoted exact phrases and explicit boolean operators as strictly exact
  if (/["\u201C\u201D]/.test(trimmed)) return false;
  if (/\bOR\b/.test(trimmed) || /(?:^|\s)-\S+/.test(trimmed)) return false;
  return true;
}

export function foldAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Fast bounded edit distance <= 1 check (insertion, deletion, substitution, adjacent transpose) */
export function isWithinEditDistanceOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  if (la === lb) {
    let diffs = 0;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        // Adjacent transposition check
        if (diffs === 0 && i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i]) {
          i += 1;
          diffs += 1;
          continue;
        }
        diffs += 1;
        if (diffs > 1) return false;
      }
    }
    return diffs === 1;
  }

  const shorter = la < lb ? a : b;
  const longer = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      if (skipped) return false;
      skipped = true;
      j += 1;
    }
  }
  return true;
}

export function parseHighlightMarkers(raw: string): Array<{ text: string; hit: boolean }> {
  if (!raw) return [];
  const segments: Array<{ text: string; hit: boolean }> = [];
  const regex = /\[\[H\]\]([\s\S]*?)\[\[\/H\]\]/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: raw.slice(lastIdx, match.index), hit: false });
    }
    if (match[1]) {
      segments.push({ text: match[1], hit: true });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < raw.length) {
    segments.push({ text: raw.slice(lastIdx), hit: false });
  }

  return segments.length > 0 ? segments : [{ text: raw, hit: false }];
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function mergeHighlightRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push([curr[0], curr[1]]);
    }
  }
  return merged;
}

export function buildPhraseCandidates(rawQuery: string): string[] {
  if (!rawQuery) return [];
  const candidates = new Set<string>();

  // 1. Explicitly quoted phrases first (e.g. "call me Ishmael")
  const quoteRegex = /["\u201C]([^"\u201D]+)["\u201D]/g;
  let qm: RegExpExecArray | null;
  while ((qm = quoteRegex.exec(rawQuery)) !== null) {
    const phrase = qm[1].replace(/\s+/g, ' ').trim();
    if (phrase.length >= 2) candidates.add(phrase);
  }

  // 2. Full cleaned query and contiguous multi-word sub-phrases (handles "moby-dick call me ishmael")
  const cleaned = rawQuery
    .replace(/[\u201C\u201D"]/g, '')
    .replace(/\bOR\b/g, ' ')
    .replace(/(?:^|\s)-\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 2) {
    const words = cleaned.split(' ').filter(Boolean);
    if (words.length >= 2 && words.length <= 8) {
      candidates.add(words.join(' '));
      // Sub-phrases of 2..words.length-1 words (e.g. stripping leading book title)
      for (let len = words.length - 1; len >= 2; len--) {
        for (let start = 0; start + len <= words.length; start++) {
          candidates.add(words.slice(start, start + len).join(' '));
        }
      }
    }
  }

  return Array.from(candidates).sort((a, b) => b.length - a.length);
}

export function findPhraseRanges(plainText: string, rawQuery: string): Array<[number, number]> {
  const phrases = buildPhraseCandidates(rawQuery);
  if (phrases.length === 0 || !plainText) return [];

  const ranges: Array<[number, number]> = [];
  for (const phrase of phrases) {
    const words = phrase.split(/\s+/).filter(Boolean);
    if (words.length < 2) continue;
    // Allow flexible whitespace / light punctuation between words inside the phrase
    const pattern = words.map(escapeRegExp).join(`[\\s,;:'"\\-\\u2014\\u2013]+`);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(plainText)) !== null) {
      if (m[0].length > 0) {
        ranges.push([m.index, m.index + m[0].length]);
      }
    }
    // Once a longer phrase matched, avoid redundant shorter sub-phrase scans unless needed
    if (ranges.length > 0 && words.length >= 3) break;
  }
  return ranges;
}

export function renderRanges(
  plainText: string,
  ranges: Array<[number, number]>,
  isDarkMode: boolean,
): React.ReactNode {
  const merged = mergeHighlightRanges(ranges);
  if (merged.length === 0) return plainText;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  merged.forEach(([start, end], i) => {
    if (start > cursor) {
      nodes.push(
        <React.Fragment key={`t-${i}`}>{plainText.slice(cursor, start)}</React.Fragment>,
      );
    }
    nodes.push(
      <mark
        key={`m-${i}`}
        className={cn(
          'rounded-sm px-0.5 font-medium not-italic',
          isDarkMode
            ? 'bg-amber-500/25 text-amber-200'
            : 'bg-amber-200/80 text-amber-950',
        )}
      >
        {plainText.slice(start, end)}
      </mark>,
    );
    cursor = end;
  });
  if (cursor < plainText.length) {
    nodes.push(<React.Fragment key="t-end">{plainText.slice(cursor)}</React.Fragment>);
  }
  return nodes;
}

export function renderMarkedSnippet(
  raw: string,
  isDarkMode: boolean,
  highlightQuery?: string,
): React.ReactNode {
  const segments = parseHighlightMarkers(raw);
  let plain = '';
  const ranges: Array<[number, number]> = [];
  for (const seg of segments) {
    const start = plain.length;
    plain += seg.text;
    if (seg.hit && seg.text.length > 0) {
      ranges.push([start, plain.length]);
    }
  }

  if (highlightQuery) {
    const phraseRanges = findPhraseRanges(plain, highlightQuery);
    if (phraseRanges.length > 0) {
      ranges.push(...phraseRanges);
    }
  }

  return renderRanges(plain, ranges, isDarkMode);
}

export function renderPlainHighlight(
  text: string,
  rawQuery: string,
  isDarkMode: boolean,
): React.ReactNode {
  const clean = rawQuery
    .replace(/[\u201C\u201D"]/g, '')
    .replace(/\bOR\b/g, ' ')
    .replace(/(?:^|\s)-\S+/g, ' ')
    .trim();
  if (!text || clean.length < 2) return text;

  const ranges: Array<[number, number]> = findPhraseRanges(text, rawQuery);

  const terms = clean
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, 6);

  if (terms.length > 0) {
    const regex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (m[0].length > 0) {
        ranges.push([m.index, m.index + m[0].length]);
      }
    }
  }

  if (ranges.length === 0) return text;
  return renderRanges(text, ranges, isDarkMode);
}

export function scoreBookMatch(
  book: NovelMetadata,
  cleanQuery: string,
  terms: string[],
  extraSearchableTexts?: Array<string | null | undefined>,
): number {
  const titleLower = foldAccents(book.title).toLowerCase();
  const authorLower = foldAccents(book.author).toLowerCase();
  const yearLower = (book.year || '').toLowerCase();
  const descLower = foldAccents(book.description || '').toLowerCase();
  const genreLower = foldAccents(
    Array.isArray(book.genre) ? book.genre.join(' ') : book.genre || '',
  ).toLowerCase();
  const moodLower = foldAccents(
    Array.isArray(book.mood) ? book.mood.join(' ') : book.mood || '',
  ).toLowerCase();
  const extraLowerList = (extraSearchableTexts || [])
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map((t) => foldAccents(t).toLowerCase());
  const extraTitleLower = extraLowerList[0] || '';
  const combined = `${titleLower} ${authorLower} ${yearLower} ${genreLower} ${moodLower} ${descLower}${
    extraLowerList.length > 0 ? ` ${extraLowerList.join(' ')}` : ''
  }`;

  if (terms.length === 0) return 0;

  let titleAuthorWords: string[] | null = null;
  let fuzzyBonus = 0;

  for (const term of terms) {
    if (combined.includes(term)) continue;
    // Allow 1-edit typo tolerance on title/author words >= 5 chars
    if (term.length >= 5) {
      if (!titleAuthorWords) {
        titleAuthorWords = `${titleLower} ${authorLower} ${extraTitleLower}`
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4);
      }
      const fuzzyHit = titleAuthorWords.some((w) => isWithinEditDistanceOne(w, term));
      if (fuzzyHit) {
        fuzzyBonus += 8;
        continue;
      }
    }
    return 0;
  }

  let score = fuzzyBonus;
  if (titleLower === cleanQuery || (extraTitleLower && extraTitleLower === cleanQuery)) score += 100;
  else if (
    titleLower.startsWith(cleanQuery) ||
    (extraTitleLower && extraTitleLower.startsWith(cleanQuery))
  ) {
    score += 70;
  } else if (
    titleLower.includes(cleanQuery) ||
    (extraTitleLower && extraTitleLower.includes(cleanQuery))
  ) {
    score += 50;
  }

  if (authorLower === cleanQuery) score += 60;
  else if (authorLower.startsWith(cleanQuery)) score += 40;
  else if (authorLower.includes(cleanQuery)) score += 30;

  for (const term of terms) {
    if (titleLower.includes(term) || (extraTitleLower && extraTitleLower.includes(term))) score += 15;
    if (authorLower.includes(term)) score += 10;
    if (genreLower.includes(term) || moodLower.includes(term)) score += 5;
    if (descLower.includes(term)) score += 2;
  }

  return score;
}

export function formatRecentTimestamp(timestamp: number): string {
  if (!timestamp || timestamp <= 0) return '';
  const diffMs = Date.now() - timestamp;
  if (diffMs < 60_000) return 'Just now';
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  const now = new Date();
  const date = new Date(timestamp);
  const sameDay =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();
  if (sameDay && diffHours < 24) return `${diffHours}h ago`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    yesterday.getFullYear() === date.getFullYear() &&
    yesterday.getMonth() === date.getMonth() &&
    yesterday.getDate() === date.getDate()
  ) {
    return 'Yesterday';
  }
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays > 1 && diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function normalizeDedupeText(value?: string | null): string {
  return (value ?? '')
    .replace(/\[\[\/?H\]\]/gi, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function deduplicateSearchItems<T>(
  items: readonly T[],
  getKeys: (item: T) => string[],
  getPriority?: (item: T) => number,
): T[] {
  if (items.length <= 1) return items.length === 0 ? [] : [...items];
  const result: T[] = [];
  const priorities: number[] = [];
  const slotByKey = new Map<string, number>();

  for (const item of items) {
    const keys = getKeys(item).filter(Boolean);
    let existingIdx: number | undefined;
    for (const k of keys) {
      const found = slotByKey.get(k);
      if (found !== undefined) {
        existingIdx = found;
        break;
      }
    }

    const priority = getPriority ? getPriority(item) : 0;
    if (existingIdx === undefined) {
      const slotIdx = result.length;
      result.push(item);
      priorities.push(priority);
      for (const k of keys) {
        slotByKey.set(k, slotIdx);
      }
    } else {
      if (priority > priorities[existingIdx]) {
        result[existingIdx] = item;
        priorities[existingIdx] = priority;
      }
      for (const k of keys) {
        if (!slotByKey.has(k)) {
          slotByKey.set(k, existingIdx);
        }
      }
    }
  }

  return result;
}
