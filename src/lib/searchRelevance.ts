export type SearchCategoryId =
  | 'books'
  | 'characters'
  | 'saved'
  | 'companion'
  | 'chapters'
  | 'scenes'
  | 'text';

export interface BookRankInput {
  id: string;
  title: string;
  author: string;
  description?: string;
  genre?: string | string[];
  mood?: string | string[];
}

export interface CharacterRankInput {
  novelId: string;
  characterId: string;
  name: string;
  isMain: boolean;
  matchedField: 'name' | 'description' | 'personality' | 'relationships' | 'significance';
}

export interface SavedRankInput {
  id: string;
  kind: 'highlight' | 'bookmark';
  snippet: string;
  noteSnippet: string | null;
  aiInsightSnippet: string | null;
  tags: string[];
  matchedField: 'text' | 'note' | 'tag' | 'aiInsight' | 'location';
  score: number;
}

export interface ChatRankInput {
  id: string;
  title: string;
  matchedRole: 'title' | 'context' | 'user' | 'model';
  snippet: string;
  score: number;
}

export interface SectionRankInput {
  id: string | number;
  title: string;
  chapterTitle: string;
  sceneTitle: string;
}

export interface PassageRankInput {
  id: number;
  novelId: string;
  snippet: string;
  modernSnippet?: string;
  matchSource?: 'exact' | 'keyword' | 'semantic' | 'hybrid' | 'expanded';
}

export interface ParsedRankQuery {
  isQuotedPhrase: boolean;
  isTagQuery: boolean;
  cleanNorm: string;
  terms: string[];
}

const DEFAULT_CATEGORY_ORDER: SearchCategoryId[] = [
  'books',
  'characters',
  'saved',
  'companion',
  'chapters',
  'scenes',
  'text',
];

const HONORIFIC_WORDS = new Set([
  'captain',
  'capt',
  'mr',
  'mrs',
  'ms',
  'miss',
  'dr',
  'doctor',
  'prof',
  'professor',
  'sir',
  'lady',
  'lord',
  'king',
  'queen',
  'prince',
  'princess',
  'count',
  'countess',
  'duke',
  'duchess',
  'baron',
  'baroness',
  'father',
  'mother',
  'sister',
  'brother',
  'uncle',
  'aunt',
  'inspector',
  'detective',
  'general',
  'colonel',
  'major',
  'lieutenant',
  'sergeant',
  'master',
  'monsieur',
  'madame',
  'mademoiselle',
  'don',
  'dona',
  'herr',
  'frau',
  'rev',
  'reverend',
  'saint',
  'st',
  'judge',
  'senator',
  'chief',
  'admiral',
  'old',
  'young',
]);

function foldAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeWords(value: string): string {
  return foldAccents(value || '')
    .toLowerCase()
    .replace(/\[\[\/?h\]\]/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingArticle(norm: string): string {
  const stripped = norm.replace(/^(?:the|a|an)\s+/, '').trim();
  return stripped.length >= 3 ? stripped : norm;
}

function stripLeadingHonorifics(norm: string): string {
  const words = norm.split(' ').filter(Boolean);
  let start = 0;
  while (start < words.length - 1 && start < 2 && HONORIFIC_WORDS.has(words[start])) {
    start += 1;
  }
  const remainder = words.slice(start).join(' ').trim();
  return remainder.length >= 2 ? remainder : norm;
}

function stripChapterPrefix(norm: string): string {
  const stripped = norm
    .replace(/^(?:chapter|ch|book|part|act|canto|section|letter)\s+[0-9ivxlcdm]+\s*/, '')
    .replace(/^[0-9ivxlcdm]+\s+/, '')
    .trim();
  return stripped.length >= 2 ? stripped : norm;
}

function hasWholeWordPhrase(haystackNorm: string, needleNorm: string): boolean {
  if (!haystackNorm || !needleNorm) return false;
  return ` ${haystackNorm} `.includes(` ${needleNorm} `);
}

function startsWithWholePhrase(haystackNorm: string, needleNorm: string): boolean {
  if (!haystackNorm || !needleNorm) return false;
  return haystackNorm === needleNorm || haystackNorm.startsWith(`${needleNorm} `);
}

export function parseRankQuery(rawQuery: string, effectiveQuery?: string): ParsedRankQuery {
  const rawTrimmed = rawQuery.trim();
  const isQuotedPhrase = /^["\u201C].+["\u201D]$/.test(rawTrimmed);
  const isTagQuery = /^#[a-z0-9_-]{2,}/i.test(rawTrimmed);

  const source = effectiveQuery && effectiveQuery.trim().length >= 2 ? effectiveQuery : rawTrimmed;
  const cleaned = source
    .replace(/[\u201C\u201D"]/g, ' ')
    .replace(/\bOR\b/g, ' ')
    .replace(/(?:^|\s)-\S+/g, ' ')
    .trim();

  const cleanNorm = normalizeWords(cleaned);
  const terms = cleanNorm ? cleanNorm.split(' ').filter(Boolean) : [];

  return {
    isQuotedPhrase,
    isTagQuery,
    cleanNorm,
    terms,
  };
}

export function scoreBookConfidence(book: BookRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const titleNorm = normalizeWords(book.title);
  const titleNoArticle = stripLeadingArticle(titleNorm);
  const authorNorm = normalizeWords(book.author);
  const genreNorm = normalizeWords(
    Array.isArray(book.genre) ? book.genre.join(' ') : book.genre || '',
  );
  const moodNorm = normalizeWords(
    Array.isArray(book.mood) ? book.mood.join(' ') : book.mood || '',
  );
  const descNorm = normalizeWords(book.description || '');

  let score = 0;

  if (titleNorm === q.cleanNorm || titleNoArticle === q.cleanNorm) {
    score = 100;
  } else if (authorNorm === q.cleanNorm) {
    score = 92;
  } else if (
    (startsWithWholePhrase(titleNorm, q.cleanNorm) ||
      startsWithWholePhrase(titleNoArticle, q.cleanNorm)) &&
    q.cleanNorm.length >= 3
  ) {
    score = 88;
  } else if (hasWholeWordPhrase(authorNorm, q.cleanNorm)) {
    score = 86;
  } else if (hasWholeWordPhrase(titleNorm, q.cleanNorm)) {
    const titleWords = titleNoArticle.split(' ').filter(Boolean).length || 1;
    const coverage = q.terms.length / titleWords;
    score = coverage >= 0.5 ? 86 : 82;
  } else if (
    q.terms.length >= 2 &&
    q.terms.every((t) => titleNorm.includes(t) || authorNorm.includes(t))
  ) {
    score = 78;
  } else if (titleNorm.includes(q.cleanNorm)) {
    score = 70;
  } else if (authorNorm.includes(q.cleanNorm)) {
    score = 64;
  } else if (
    q.terms.every((t) => hasWholeWordPhrase(`${genreNorm} ${moodNorm}`, t))
  ) {
    score = 40;
  } else if (descNorm && q.terms.every((t) => descNorm.includes(t))) {
    // Description-only mention (e.g. "ahab" inside Moby-Dick's blurb) stays well below direct entity matches
    score = 24;
  } else {
    // Fuzzy title/author fallback match
    score = 52;
  }

  if (q.isQuotedPhrase && q.terms.length >= 3 && score < 95) {
    score = Math.round(score * 0.72);
  }
  if (q.isTagQuery) {
    score = Math.round(score * 0.55);
  }

  return score;
}

export function scoreCharacterConfidence(char: CharacterRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const nameNorm = normalizeWords(char.name);
  const coreName = stripLeadingHonorifics(nameNorm);
  const mainBoost = char.isMain ? 5 : 0;

  let score = 0;

  if (nameNorm === q.cleanNorm) {
    score = 94 + mainBoost; // 99 for main character exact name
  } else if (coreName === q.cleanNorm) {
    // e.g. "ahab" -> "Captain Ahab", "darcy" -> "Mr. Darcy"
    score = 91 + mainBoost; // 96 for main character
  } else if (hasWholeWordPhrase(nameNorm, q.cleanNorm)) {
    // e.g. "holmes" -> "Sherlock Holmes", "raskolnikov" -> "Rodion Raskolnikov"
    score = 86 + mainBoost; // 91 for main character
  } else if (
    nameNorm.startsWith(q.cleanNorm) ||
    coreName.startsWith(q.cleanNorm)
  ) {
    score = 78 + mainBoost;
  } else if (q.terms.every((t) => nameNorm.includes(t))) {
    score = 75 + mainBoost;
  } else if (char.matchedField === 'name') {
    score = 66 + mainBoost;
  } else {
    // Matched only inside bio / relationships / significance
    score = 36 + (char.isMain ? 3 : 0);
  }

  if (q.isQuotedPhrase && q.terms.length >= 3 && score < 90) {
    score = Math.round(score * 0.72);
  }
  if (q.isTagQuery) {
    score = Math.round(score * 0.55);
  }

  return score;
}

export function scoreChapterConfidence(chapter: SectionRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const rawTitle = chapter.chapterTitle || chapter.title || '';
  const titleNorm = normalizeWords(rawTitle);
  const strippedNorm = stripChapterPrefix(titleNorm);

  let score = 45;
  if (titleNorm === q.cleanNorm || strippedNorm === q.cleanNorm) {
    score = 82;
  } else if (
    startsWithWholePhrase(titleNorm, q.cleanNorm) ||
    startsWithWholePhrase(strippedNorm, q.cleanNorm)
  ) {
    score = 74;
  } else if (hasWholeWordPhrase(strippedNorm, q.cleanNorm)) {
    const words = strippedNorm.split(' ').filter(Boolean).length || 1;
    score = q.terms.length / words >= 0.5 ? 72 : 66;
  } else if (q.terms.every((t) => strippedNorm.includes(t))) {
    score = 58;
  }

  if (q.isQuotedPhrase && q.terms.length >= 3 && score < 80) {
    score = Math.round(score * 0.8);
  }
  return score;
}

export function scoreSceneConfidence(scene: SectionRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const rawTitle = scene.sceneTitle || scene.title || '';
  const titleNorm = normalizeWords(rawTitle);

  let score = 42;
  if (titleNorm === q.cleanNorm) {
    score = 80;
  } else if (startsWithWholePhrase(titleNorm, q.cleanNorm)) {
    score = 72;
  } else if (hasWholeWordPhrase(titleNorm, q.cleanNorm)) {
    const words = titleNorm.split(' ').filter(Boolean).length || 1;
    score = q.terms.length / words >= 0.5 ? 69 : 63;
  } else if (q.terms.every((t) => titleNorm.includes(t))) {
    score = 55;
  }

  if (q.isQuotedPhrase && q.terms.length >= 3 && score < 78) {
    score = Math.round(score * 0.8);
  }
  return score;
}

export function scoreSavedConfidence(item: SavedRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const normalizedTags = item.tags.map((t) => normalizeWords(t));
  const exactTagMatch = normalizedTags.some((t) => t === q.cleanNorm);

  if (q.isTagQuery || exactTagMatch) {
    return 95;
  }

  const noteNorm = normalizeWords(item.noteSnippet || '');
  if (item.matchedField === 'note' && noteNorm && hasWholeWordPhrase(noteNorm, q.cleanNorm)) {
    return q.terms.length >= 3 ? 85 : 76;
  }

  const snippetNorm = normalizeWords(item.snippet || '');
  if (
    item.matchedField === 'text' &&
    snippetNorm &&
    (q.isQuotedPhrase || q.terms.length >= 3) &&
    hasWholeWordPhrase(snippetNorm, q.cleanNorm)
  ) {
    return 77;
  }

  if (item.matchedField === 'aiInsight' && q.terms.length >= 3) {
    return 70;
  }

  if (item.matchedField === 'tag') {
    return 72;
  }

  return 50;
}

export function scoreChatConfidence(chat: ChatRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const titleNorm = normalizeWords(chat.title || '');
  if (titleNorm === q.cleanNorm) {
    return 90;
  }
  if (chat.matchedRole === 'title' && hasWholeWordPhrase(titleNorm, q.cleanNorm)) {
    return q.terms.length >= 2 ? 79 : 66;
  }
  if ((chat.matchedRole === 'user' || chat.matchedRole === 'model') && q.terms.length >= 4) {
    return 74;
  }
  return 46;
}

export function scorePassageConfidence(passage: PassageRankInput, q: ParsedRankQuery): number {
  if (!q.cleanNorm || q.terms.length === 0) return 0;

  const snippetNorm = normalizeWords(passage.snippet || '');
  const modernNorm = normalizeWords(passage.modernSnippet || '');
  const hasExactPhrase =
    hasWholeWordPhrase(snippetNorm, q.cleanNorm) ||
    hasWholeWordPhrase(modernNorm, q.cleanNorm);

  if (q.isQuotedPhrase && hasExactPhrase) {
    return 95;
  }
  if (q.terms.length >= 3 && hasExactPhrase) {
    return 90;
  }
  if (q.terms.length >= 2 && hasExactPhrase) {
    return 74;
  }
  if (passage.matchSource === 'hybrid') {
    return 62;
  }
  if (passage.matchSource === 'semantic') {
    return 48;
  }
  if (passage.matchSource === 'expanded') {
    return 50;
  }
  return 54;
}

export interface TopMatchSelection {
  category: SearchCategoryId;
  itemKey: string;
  score: number;
}

export interface UnifiedRankingResult {
  topMatch: TopMatchSelection | null;
  topMatches: TopMatchSelection[];
  categoryOrder: SearchCategoryId[];
  categoryScores: Record<SearchCategoryId, number>;
}

const MAX_TOP_MATCHES = 3;

export function computeUnifiedRanking(params: {
  query: string;
  effectiveQuery?: string;
  books: BookRankInput[];
  characters: CharacterRankInput[];
  saved: SavedRankInput[];
  chats: ChatRankInput[];
  chapters: SectionRankInput[];
  scenes: SectionRankInput[];
  passages: PassageRankInput[];
}): UnifiedRankingResult {
  const q = parseRankQuery(params.query, params.effectiveQuery);

  const allCandidates: Array<TopMatchSelection & { orderIndex: number }> = [];
  let matchedCategoryCount = 0;
  const scores: Record<SearchCategoryId, number> = {
    books: 0,
    characters: 0,
    saved: 0,
    companion: 0,
    chapters: 0,
    scenes: 0,
    text: 0,
  };

  if (params.books.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.books.slice(0, 4).forEach((book, idx) => {
      const s = scoreBookConfidence(book, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'books',
        itemKey: `book:${book.id}`,
        score: s,
        orderIndex: idx,
      });
    });
    scores.books = bestScore;
  }

  if (params.characters.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.characters.slice(0, 4).forEach((ch, idx) => {
      const s = scoreCharacterConfidence(ch, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'characters',
        itemKey: `character:${ch.novelId}:${ch.characterId}`,
        score: s,
        orderIndex: idx,
      });
    });
    scores.characters = bestScore;
  }

  if (params.saved.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.saved.slice(0, 3).forEach((sv, idx) => {
      const s = scoreSavedConfidence(sv, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'saved',
        itemKey: sv.id,
        score: s,
        orderIndex: idx,
      });
    });
    scores.saved = bestScore;
  }

  if (params.chats.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.chats.slice(0, 2).forEach((chat, idx) => {
      const s = scoreChatConfidence(chat, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'companion',
        itemKey: chat.id,
        score: s,
        orderIndex: idx,
      });
    });
    scores.companion = bestScore;
  }

  if (params.chapters.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.chapters.slice(0, 4).forEach((ch, idx) => {
      const s = scoreChapterConfidence(ch, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'chapters',
        itemKey: `chapter:${ch.id}`,
        score: s,
        orderIndex: idx,
      });
    });
    scores.chapters = bestScore;
  }

  if (params.scenes.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.scenes.slice(0, 4).forEach((sc, idx) => {
      const s = scoreSceneConfidence(sc, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'scenes',
        itemKey: `scene:${sc.id}`,
        score: s,
        orderIndex: idx,
      });
    });
    scores.scenes = bestScore;
  }

  if (params.passages.length > 0) {
    matchedCategoryCount += 1;
    let bestScore = 0;
    params.passages.slice(0, 4).forEach((p, idx) => {
      const s = scorePassageConfidence(p, q);
      if (s > bestScore) bestScore = s;
      allCandidates.push({
        category: 'text',
        itemKey: `passage:${p.novelId}:${p.id}`,
        score: s,
        orderIndex: idx,
      });
    });
    scores.text = bestScore;
  }

  // Promote up to 3 high-confidence Top Matches when multiple categories matched
  let topMatches: TopMatchSelection[] = [];
  if (matchedCategoryCount >= 2) {
    const seenKeys = new Set<string>();
    const sortedCandidates = allCandidates
      .filter((entry) => entry.score >= 45)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const catDiff =
          DEFAULT_CATEGORY_ORDER.indexOf(a.category) -
          DEFAULT_CATEGORY_ORDER.indexOf(b.category);
        if (catDiff !== 0) return catDiff;
        return a.orderIndex - b.orderIndex;
      });

    for (const candidate of sortedCandidates) {
      if (seenKeys.has(candidate.itemKey)) continue;
      seenKeys.add(candidate.itemKey);
      topMatches.push({
        category: candidate.category,
        itemKey: candidate.itemKey,
        score: candidate.score,
      });
      if (topMatches.length >= MAX_TOP_MATCHES) break;
    }
  }

  const topMatch = topMatches[0] ?? null;

  // Order remaining categories by relevance score descending, keeping familiar tie-break order
  const categoryOrder = [...DEFAULT_CATEGORY_ORDER].sort((a, b) => {
    const diff = scores[b] - scores[a];
    if (diff !== 0) return diff;
    return DEFAULT_CATEGORY_ORDER.indexOf(a) - DEFAULT_CATEGORY_ORDER.indexOf(b);
  });

  // Always present Matching Books before Matching Characters
  const booksIdx = categoryOrder.indexOf('books');
  const charactersIdx = categoryOrder.indexOf('characters');
  if (booksIdx > charactersIdx && charactersIdx !== -1) {
    categoryOrder.splice(booksIdx, 1);
    categoryOrder.splice(charactersIdx, 0, 'books');
  }

  return {
    topMatch,
    topMatches,
    categoryOrder,
    categoryScores: scores,
  };
}
