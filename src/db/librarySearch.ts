import { sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import {
  connectWithRetry,
  db,
  isSqlConfigured,
  isTooManyConnectionsError,
  pool,
  queryWithRetry,
  withSinglePooledClient,
  withSqlConnectionRetry,
} from './index.ts';
import { bookCharacters, bookPassages, bookSections, indexedBooks } from './schema.ts';
import {
  embedSearchQuery,
  expandLiteraryQuery,
  getEmbeddingCoverage,
  isEmbeddingHnswDeferred,
  isGeminiSemanticConfigured,
} from './semanticSearch.ts';

export type LibrarySearchScope = 'all' | 'characters' | 'chapters' | 'scenes' | 'text';
export type LibrarySearchMode = 'keyword' | 'hybrid';
export type PassageMatchSource = 'exact' | 'hybrid' | 'semantic' | 'expanded';

export interface SearchIndexChapterInput {
  id: number;
  title: string;
  scenes: Array<{
    id?: string;
    title?: string;
    background?: string;
    backgroundDescription?: string;
    precedence?: string;
    dialogue?: Array<{
      speaker?: string;
      text?: string;
      modernText?: string;
    }>;
  }>;
}

export interface SearchIndexCharacterInput {
  id?: string;
  name?: string;
  color?: string;
  description?: string;
  personality?: string;
  relationships?: string;
  significance?: string;
  isMain?: boolean;
}

export interface IndexBookPayload {
  novelId: string;
  version: 'unabridged' | 'abridged';
  title: string;
  author: string;
  year?: string;
  hideChapterNumbering?: boolean;
  sourceKey?: string;
  chapters: SearchIndexChapterInput[];
  characters?: Record<string, SearchIndexCharacterInput>;
}

export interface LibrarySectionMatch {
  id: number;
  kind: 'chapter' | 'scene';
  novelId: string;
  version: 'unabridged' | 'abridged';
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

export interface LibrarySearchMatch {
  id: number;
  novelId: string;
  version: 'unabridged' | 'abridged';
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
  matchSource: PassageMatchSource;
}

export interface LibraryCharacterMatch {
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

export interface LibrarySearchResponse {
  query: string;
  effectiveQuery: string;
  mode: LibrarySearchMode;
  scope: LibrarySearchScope;
  didYouMean: string | null;
  autoCorrectedFrom: string | null;
  expandedTerms: string[];
  semanticUsed: boolean;
  characters: LibraryCharacterMatch[];
  totalCharacters: number;
  hasMoreCharacters: boolean;
  chapters: LibrarySectionMatch[];
  totalChapters: number;
  hasMoreChapters: boolean;
  scenes: LibrarySectionMatch[];
  totalScenes: number;
  hasMoreScenes: boolean;
  matches: LibrarySearchMatch[];
  totalMatches: number;
  totalCapped: boolean;
  hasMore: boolean;
  limit: number;
  offset: number;
  indexedBookCount: number;
  durationMs: number;
}

export interface SearchIndexStatus {
  configured: boolean;
  indexedBookCount: number;
  totalPassages: number;
  totalWords: number;
  embeddedPassages: number;
  fullyEmbeddedBooks: number;
  indexedNovelIds: string[];
}

const MAX_COUNT_CAP = 2500;
const INSERT_BATCH_SIZE = 400;

const NUMBER_WORDS = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty',
  'Twenty-One', 'Twenty-Two', 'Twenty-Three', 'Twenty-Four', 'Twenty-Five', 'Twenty-Six', 'Twenty-Seven', 'Twenty-Eight', 'Twenty-Nine', 'Thirty',
  'Thirty-One', 'Thirty-Two', 'Thirty-Three', 'Thirty-Four', 'Thirty-Five', 'Thirty-Six', 'Thirty-Seven', 'Thirty-Eight', 'Thirty-Nine', 'Forty',
  'Forty-One', 'Forty-Two', 'Forty-Three', 'Forty-Four', 'Forty-Five', 'Forty-Six', 'Forty-Seven', 'Forty-Eight', 'Forty-Nine', 'Fifty',
];

const SPELL_SKIP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was', 'one',
  'our', 'out', 'has', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see', 'two',
  'way', 'who', 'did', 'let', 'put', 'say', 'she', 'too', 'use', 'with', 'that', 'this',
  'from', 'have', 'they', 'were', 'been', 'will', 'what', 'when', 'where', 'which',
  'into', 'than', 'then', 'them', 'some', 'such', 'only', 'over', 'very', 'about',
]);

function numberToWords(n: number): string {
  if (n === undefined || n === null) return 'Unknown';
  return NUMBER_WORDS[n] || n.toString();
}

function splitTextIntoWordChunks(text: string, maxWords: number = 100): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const totalWords = trimmed.split(/\s+/).filter(Boolean).length;
  if (totalWords <= maxWords) {
    return [trimmed];
  }

  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let currentChunk: string[] = [];
  let currentWordCount = 0;

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    const sentenceWords = sentence.trim().split(/\s+/).filter(Boolean).length;

    if (sentenceWords > maxWords) {
      if (currentChunk.length > 0) {
        chunks.push(currentChunk.join(' '));
        currentChunk = [];
        currentWordCount = 0;
      }

      const wordsInSentence = sentence.trim().split(/\s+/).filter(Boolean);
      let subWordBlock: string[] = [];
      for (const w of wordsInSentence) {
        subWordBlock.push(w);
        if (subWordBlock.length >= maxWords) {
          chunks.push(subWordBlock.join(' '));
          subWordBlock = [];
        }
      }
      if (subWordBlock.length > 0) {
        currentChunk = subWordBlock;
        currentWordCount = subWordBlock.length;
      }
    } else {
      if (currentWordCount + sentenceWords > maxWords && currentChunk.length > 0) {
        chunks.push(currentChunk.join(' '));
        currentChunk = [];
        currentWordCount = 0;
      }
      currentChunk.push(sentence);
      currentWordCount += sentenceWords;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join(' '));
  }

  return chunks;
}

/**
 * Mirrors src/lib/progressChecksums.ts (injectChapterIntros) + src/services/paginationService.ts
 * (paginateChapters) so indexed (chapterIndex, sceneIndex, dialogueIndex) coordinates match the
 * live reader 1:1.
 */
function prepareRuntimeChaptersForIndex(
  rawChapters: SearchIndexChapterInput[],
  hideChapterNumbering?: boolean,
): SearchIndexChapterInput[] {
  if (!Array.isArray(rawChapters)) return [];

  const withIntros = rawChapters.map((chapter) => {
    if (!chapter || !Array.isArray(chapter.scenes)) return chapter;
    const introId = `chapter-${chapter.id}-intro`;
    if (chapter.scenes.length > 0 && chapter.scenes[0]?.id === introId) {
      return chapter;
    }
    const firstScene = chapter.scenes[0];
    const chapterWord = numberToWords(chapter.id);
    const introScene = {
      id: introId,
      title: hideChapterNumbering ? chapter.title : `Chapter ${chapterWord}: ${chapter.title}`,
      background: firstScene?.background || 'library',
      backgroundDescription: firstScene?.backgroundDescription,
      precedence: firstScene?.precedence || `Opening of ${chapter.title}.`,
      dialogue: [
        {
          text: hideChapterNumbering ? chapter.title : `Chapter ${chapterWord}\n\n${chapter.title}`,
        },
      ],
    };
    return {
      ...chapter,
      scenes: [introScene, ...chapter.scenes],
    };
  });

  return withIntros.map((chapter) => {
    if (!chapter || !Array.isArray(chapter.scenes)) return chapter;
    const paginatedScenes = chapter.scenes.map((scene) => {
      if (!scene || !Array.isArray(scene.dialogue)) return scene;
      const paginatedDialogue: Array<{ speaker?: string; text?: string; modernText?: string }> = [];
      for (const line of scene.dialogue) {
        if (!line?.text) continue;
        const chunks = splitTextIntoWordChunks(line.text, 100);
        if (chunks.length <= 1) {
          paginatedDialogue.push(line);
        } else {
          for (const chunk of chunks) {
            paginatedDialogue.push({
              ...line,
              text: chunk,
            });
          }
        }
      }
      return {
        ...scene,
        dialogue: paginatedDialogue,
      };
    });
    return {
      ...chapter,
      scenes: paginatedScenes,
    };
  });
}

function normalizeSearchQuery(raw: string): string {
  return raw
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function foldAccents(raw: string): string {
  return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function escapeIlikeLiteral(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function stripSearchOperatorsForLike(raw: string): string {
  return raw
    .replace(/"/g, '')
    .replace(/\bOR\b/g, ' ')
    .replace(/(?:^|\s)-\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function buildTruncatedPreview(text: string, maxLen = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced}…`;
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function americanSoundex(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return '';
  const map: Record<string, string> = {
    b: '1', f: '1', p: '1', v: '1',
    c: '2', g: '2', j: '2', k: '2', q: '2', s: '2', x: '2', z: '2',
    d: '3', t: '3',
    l: '4',
    m: '5', n: '5',
    r: '6',
  };
  let out = clean[0].toUpperCase();
  let prev = map[clean[0]] || '';
  for (let i = 1; i < clean.length && out.length < 4; i++) {
    const ch = clean[i];
    if (ch === 'h' || ch === 'w') continue;
    const code = map[ch] || '';
    if (code && code !== prev) {
      out += code;
    }
    prev = code;
  }
  return out.padEnd(4, '0');
}

function consonantSkeleton(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length <= 1) return clean;
  // Keep first letter; collapse vowels, silent h, and repeated adjacent consonants
  const rest = clean.slice(1).replace(/[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
  return clean[0] + rest;
}

function nextAsciiPrefix(prefix: string): string {
  const lastCode = prefix.charCodeAt(prefix.length - 1);
  return prefix.slice(0, -1) + String.fromCharCode(lastCode + 1);
}

interface CatalogScopeEntry {
  novelId: string;
  title: string;
  author: string;
  titleKeys: string[]; // normalized forms (full, stripped leading article, slug)
  authorFullKey: string;
  authorLastKey: string;
}

let catalogCache: { entries: CatalogScopeEntry[]; fetchedAt: number } | null = null;
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

function normalizeScopeKey(raw: string): string {
  return foldAccents(raw)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function getCatalogScopeEntries(): Promise<CatalogScopeEntry[]> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache.entries;
  }
  const res = await queryWithRetry<{ novel_id: string; title: string; author: string }>(
    `SELECT novel_id, title, author FROM indexed_books`,
  );
  const entries: CatalogScopeEntry[] = res.rows.map((row) => {
    const fullTitle = normalizeScopeKey(row.title);
    const noArticle = fullTitle.replace(/^(the|a|an)\s+/, '');
    const slugKey = normalizeScopeKey(row.novel_id);
    const keys = new Set<string>();
    if (fullTitle.length >= 4) keys.add(fullTitle);
    if (noArticle.length >= 5) keys.add(noArticle);
    if (slugKey.length >= 4) keys.add(slugKey);

    const authorFullKey = normalizeScopeKey(row.author);
    const authorTokens = authorFullKey.split(' ').filter(Boolean);
    const authorLastKey = authorTokens.length > 0 ? authorTokens[authorTokens.length - 1] : '';

    return {
      novelId: row.novel_id,
      title: row.title,
      author: row.author,
      titleKeys: Array.from(keys),
      authorFullKey,
      authorLastKey,
    };
  });
  catalogCache = { entries, fetchedAt: Date.now() };
  return entries;
}

interface ExtractedScope {
  novelId: string | null;
  author: string | null;
  matchedLabel: string;
  remainderQuery: string;
  matchedAt: 'prefix' | 'suffix';
}

// Short/common single-word titles that are very likely regular search words unless clearly used alone
const AMBIGUOUS_SINGLE_WORD_TITLES = new Set([
  'job', 'kim', 'emma', 'jude', 'island', 'night', 'exile', 'crime', 'truth',
  'politics', 'ethics', 'nature', 'poems', 'songs', 'letters', 'essays',
]);

/**
 * Extracts a leading or trailing book title or author name from a combined unified search query,
 * e.g. "moby-dick call me ismeal" -> { novelId: "moby-dick", remainderQuery: "call me ismeal" }
 * or "shakespeare to be or not to be" -> { author: "William Shakespeare", remainderQuery: "to be or not to be" }.
 */
async function extractBookOrAuthorScope(rawQuery: string): Promise<ExtractedScope | null> {
  // Never strip book scope from quoted exact-phrase searches or explicit boolean operators
  if (rawQuery.includes('"') || /\bOR\b/.test(rawQuery)) return null;

  const rawTokens = rawQuery.split(/\s+/).filter(Boolean);
  if (rawTokens.length < 2) return null;

  const entries = await getCatalogScopeEntries().catch(() => [] as CatalogScopeEntry[]);
  if (entries.length === 0) return null;

  // Build maps for O(1) lookup by normalized phrase
  const titleMap = new Map<string, CatalogScopeEntry>();
  const authorFullMap = new Map<string, string>();
  const authorLastCounts = new Map<string, Set<string>>();

  for (const e of entries) {
    for (const k of e.titleKeys) {
      if (!titleMap.has(k)) titleMap.set(k, e);
    }
    if (e.authorFullKey.length >= 5) {
      authorFullMap.set(e.authorFullKey, e.author);
    }
    if (e.authorLastKey.length >= 6) {
      if (!authorLastCounts.has(e.authorLastKey)) {
        authorLastCounts.set(e.authorLastKey, new Set());
      }
      authorLastCounts.get(e.authorLastKey)!.add(e.author);
    }
  }

  // Try longest prefix first (up to 6 raw tokens), leaving at least 1 remainder token
  const maxSpan = Math.min(rawTokens.length - 1, 6);

  const tryMatchSpan = (spanTokens: string[], restTokens: string[], matchedAt: 'prefix' | 'suffix'): ExtractedScope | null => {
    const remainder = restTokens.join(' ').trim();
    if (remainder.length < 2) return null;
    const normSpan = normalizeScopeKey(spanTokens.join(' '));
    if (normSpan.length < 4) return null;

    // 1. Exact book title match (supports hyphens like "moby-dick" -> "moby dick")
    const book = titleMap.get(normSpan);
    if (book) {
      const wordCount = normSpan.split(' ').length;
      if (wordCount === 1 && AMBIGUOUS_SINGLE_WORD_TITLES.has(normSpan)) {
        return null;
      }
      return {
        novelId: book.novelId,
        author: null,
        matchedLabel: spanTokens.join(' '),
        remainderQuery: remainder,
        matchedAt,
      };
    }

    // 2. Full author name match (e.g., "herman melville", "jane austen")
    const fullAuthor = authorFullMap.get(normSpan);
    if (fullAuthor) {
      return {
        novelId: null,
        author: fullAuthor,
        matchedLabel: spanTokens.join(' '),
        remainderQuery: remainder,
        matchedAt,
      };
    }

    // 3. Unambiguous author surname (e.g., "shakespeare", "melville", "dostoevsky", "tolstoy")
    const lastAuthors = authorLastCounts.get(normSpan);
    if (lastAuthors && lastAuthors.size === 1) {
      return {
        novelId: null,
        author: Array.from(lastAuthors)[0],
        matchedLabel: spanTokens.join(' '),
        remainderQuery: remainder,
        matchedAt,
      };
    }

    return null;
  };

  // Check prefixes longest -> shortest
  for (let len = maxSpan; len >= 1; len--) {
    const match = tryMatchSpan(rawTokens.slice(0, len), rawTokens.slice(len), 'prefix');
    if (match) return match;
  }

  // Check suffixes longest -> shortest (e.g. "call me ismeal moby-dick")
  for (let len = maxSpan; len >= 1; len--) {
    const match = tryMatchSpan(
      rawTokens.slice(rawTokens.length - len),
      rawTokens.slice(0, rawTokens.length - len),
      'suffix',
    );
    if (match) return match;
  }

  return null;
}

/**
 * Fast phonetic + Damerau-Levenshtein + trigram spelling corrector backed by `search_vocabulary` (~80k words).
 * Only called when exact keyword search returns sparse/zero results (0ms overhead on normal queries).
 */
export async function suggestSpellingCorrection(
  rawQuery: string,
  options?: { scopedNovelId?: string | null },
): Promise<string | null> {
  const clean = normalizeSearchQuery(rawQuery);
  const hasQuotes = clean.includes('"');
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 10) return null;

  const candidateWords: Array<{ idx: number; rawToken: string; core: string; prefix: string; suffix: string }> = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === 'OR' || token.startsWith('-')) continue;
    const match = token.match(/^([^a-zA-Z\u00C0-\u024F]*)([a-zA-Z\u00C0-\u024F]{3,28})([^a-zA-Z\u00C0-\u024F]*)$/);
    if (!match) continue;
    const core = foldAccents(match[2]).toLowerCase();
    if (!/^[a-z]{3,28}$/.test(core) || SPELL_SKIP_WORDS.has(core)) continue;
    candidateWords.push({ idx: i, rawToken: token, core, prefix: match[1], suffix: match[3] });
  }

  if (candidateWords.length === 0) return null;

  const uniqueCores = Array.from(new Set(candidateWords.map((c) => c.core)));
  const scopedNovelId = options?.scopedNovelId || null;
  const replacements = new Map<string, string>();

  await withSinglePooledClient(async (client) => {
    const existingRes = await client.query<{ word: string; doc_freq: number }>(
      `SELECT word, doc_freq FROM search_vocabulary WHERE word = ANY($1::text[])`,
      [uniqueCores],
    );
    const existingMap = new Map<string, number>();
    for (const r of existingRes.rows) {
      existingMap.set(r.word, Number(r.doc_freq || 0));
    }

    const lookupCores = uniqueCores.filter((w) => !existingMap.has(w) || (existingMap.get(w) ?? 0) < 2);
    if (lookupCores.length === 0) return;

    for (const core of lookupCores) {
      const p2 = core.slice(0, 2);
      const p2Next = nextAsciiPrefix(p2);
      const res = await client.query<{ word: string; doc_freq: number; sim: number }>(
        `
        SELECT
          word,
          doc_freq,
          similarity(word, $1) AS sim
        FROM search_vocabulary
        WHERE (
          word % $1
          OR (word >= $2 AND word < $3 AND ABS(LENGTH(word) - LENGTH($1)) <= 2)
        )
          AND ABS(LENGTH(word) - LENGTH($1)) <= 3
        LIMIT 350
        `,
        [core, p2, p2Next],
      );

      if (res.rows.length === 0) continue;

      const coreSoundex = americanSoundex(core);
      const coreSkel = consonantSkeleton(core);
      const maxEditDist = core.length <= 4 ? 1 : core.length <= 8 ? 2 : 3;

      const scored: Array<{ word: string; score: number; dist: number }> = [];
      for (const row of res.rows) {
        if (row.word === core) continue;
        const dist = damerauLevenshtein(core, row.word);
        if (dist > maxEditDist) continue;

        const sameSoundex = coreSoundex === americanSoundex(row.word);
        const sameSkeleton = coreSkel.length >= 3 && coreSkel === consonantSkeleton(row.word);
        const sameFirst = core[0] === row.word[0];
        const sameLast = core[core.length - 1] === row.word[row.word.length - 1];

        // Require strong phonetic or trigram support for edit distance >= 2
        if (dist >= 2 && !sameSoundex && !sameSkeleton && row.sim < 0.34) {
          continue;
        }

        let score = 1.0 / (1.0 + dist * 1.45);
        if (sameSkeleton) score += 0.55;
        if (sameSoundex) score += 0.45;
        if (sameFirst) score += 0.14;
        if (sameLast) score += 0.12;
        score += Number(row.sim || 0) * 0.4;
        score *= 1.0 + Math.min(Math.log(Number(row.doc_freq || 0) + 1) / 18.0, 0.35);

        scored.push({ word: row.word, score, dist });
      }

      if (scored.length === 0) continue;
      scored.sort((a, b) => b.score - a.score);

      // If we know the target book (e.g. moby-dick), boost candidates that actually appear in that book
      if (scopedNovelId && scored.length > 1) {
        const topPool = scored.slice(0, 12).map((s) => s.word);
        try {
          const inBookRes = await client.query<{ w: string }>(
            `
            SELECT w
            FROM unnest($1::text[]) AS w
            WHERE EXISTS (
              SELECT 1
              FROM book_passages bp
              WHERE bp.novel_id = $2
                AND bp.search_vector @@ plainto_tsquery('english', w)
              LIMIT 1
            )
            `,
            [topPool, scopedNovelId],
          );
          const inBookSet = new Set(inBookRes.rows.map((r) => r.w));
          if (inBookSet.size > 0) {
            for (const cand of scored) {
              if (inBookSet.has(cand.word)) {
                cand.score *= 1.85;
              }
            }
            scored.sort((a, b) => b.score - a.score);
          }
        } catch {
          // Non-fatal; keep global ranking
        }
      }

      const best = scored[0];
      if (best && best.score >= 0.52) {
        replacements.set(core, best.word);
      }
    }
  });

  if (replacements.size === 0) return null;

  const rebuilt = [...tokens];
  let changed = false;
  for (const c of candidateWords) {
    const fixed = replacements.get(c.core);
    if (fixed) {
      rebuilt[c.idx] = `${c.prefix}${fixed}${c.suffix}`;
      changed = true;
    }
  }

  if (!changed) return null;
  const suggested = rebuilt.join(' ').trim();
  if (suggested.toLowerCase() === clean.toLowerCase()) return null;
  if (hasQuotes && !suggested.includes('"')) return `"${suggested}"`;
  return suggested;
}

const WARM_HEALTH_TTL_MS = 45_000;
let lastSqlWarmHealthyAt = 0;
let inFlightWarmPromise: Promise<boolean> | null = null;

export async function warmLibrarySearchPool(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  if (Date.now() - lastSqlWarmHealthyAt < WARM_HEALTH_TTL_MS) {
    return true;
  }
  if (inFlightWarmPromise) {
    return inFlightWarmPromise;
  }

  inFlightWarmPromise = (async () => {
    try {
      await withSqlConnectionRetry(() => pool.query('SELECT 1'), 4);
      lastSqlWarmHealthyAt = Date.now();
      return true;
    } catch (error) {
      if (isTooManyConnectionsError(error)) {
        console.warn(
          'Database warm-up deferred: SQL connection slots are momentarily full.',
        );
      } else {
        console.error('Database warm-up query failed:', error);
      }
      throw new Error('Search service is temporarily unavailable.', { cause: error });
    } finally {
      inFlightWarmPromise = null;
    }
  })();

  return inFlightWarmPromise;
}

export async function getSearchIndexStatus(): Promise<SearchIndexStatus> {
  if (!isSqlConfigured()) {
    return {
      configured: false,
      indexedBookCount: 0,
      totalPassages: 0,
      totalWords: 0,
      embeddedPassages: 0,
      fullyEmbeddedBooks: 0,
      indexedNovelIds: [],
    };
  }
  try {
    const { summaryRes, idsRes } = await withSinglePooledClient(async (client) => {
      const summary = await client.query<{
        book_count: string;
        total_passages: string | null;
        total_words: string | null;
        embedded_passages: string | null;
        fully_embedded_books: string | null;
      }>(`
        SELECT
          COUNT(*)::text AS book_count,
          COALESCE(SUM(passage_count), 0)::text AS total_passages,
          COALESCE(SUM(word_count), 0)::text AS total_words,
          COALESCE(SUM(embedded_passage_count), 0)::text AS embedded_passages,
          COUNT(*) FILTER (WHERE passage_count > 0 AND embedded_passage_count >= passage_count)::text AS fully_embedded_books
        FROM indexed_books
      `);
      const ids = await client.query<{ novel_id: string }>(
        `SELECT novel_id FROM indexed_books ORDER BY novel_id ASC`,
      );
      return { summaryRes: summary, idsRes: ids };
    });

    const row = summaryRes.rows[0];
    return {
      configured: true,
      indexedBookCount: Number(row?.book_count || 0),
      totalPassages: Number(row?.total_passages || 0),
      totalWords: Number(row?.total_words || 0),
      embeddedPassages: Number(row?.embedded_passages || 0),
      fullyEmbeddedBooks: Number(row?.fully_embedded_books || 0),
      indexedNovelIds: idsRes.rows.map((r) => r.novel_id),
    };
  } catch (error) {
    console.error('Database search index status query failed:', error);
    throw new Error('Failed to retrieve search index status.', { cause: error });
  }
}

export async function indexBookIntoSearchDb(
  payload: IndexBookPayload,
): Promise<{ novelId: string; passageCount: number; wordCount: number }> {
  if (!isSqlConfigured()) {
    throw new Error('Search database is not configured.');
  }

  // Wake Neon / SQL compute cleanly before opening a bulk indexing transaction
  await warmLibrarySearchPool();

  const runtimeChapters = prepareRuntimeChaptersForIndex(
    payload.chapters,
    payload.hideChapterNumbering,
  );
  const characters = payload.characters || {};

  const rows: Array<typeof bookPassages.$inferInsert> = [];
  const sectionRows: Array<typeof bookSections.$inferInsert> = [];
  let totalWords = 0;

  for (let cIdx = 0; cIdx < runtimeChapters.length; cIdx++) {
    const chapter = runtimeChapters[cIdx];
    if (!chapter || !Array.isArray(chapter.scenes)) continue;
    const chapterNumber = typeof chapter.id === 'number' ? chapter.id : cIdx + 1;
    const chapterTitle = (chapter.title || `Chapter ${chapterNumber}`).trim();
    const introId = `chapter-${chapter.id}-intro`;
    let firstRealSceneIndex: number | null = null;

    for (let sIdx = 0; sIdx < chapter.scenes.length; sIdx++) {
      const scene = chapter.scenes[sIdx];
      if (!scene || !Array.isArray(scene.dialogue)) continue;
      if (scene.id === introId) continue;

      if (firstRealSceneIndex === null) {
        firstRealSceneIndex = sIdx;
      }

      const sceneTitle = (scene.title || `Scene ${sIdx}`).trim();
      let sceneHasPassages = false;

      for (let dIdx = 0; dIdx < scene.dialogue.length; dIdx++) {
        const line = scene.dialogue[dIdx];
        const rawText = typeof line?.text === 'string' ? line.text.trim() : '';
        if (!rawText) continue;

        sceneHasPassages = true;
        const modernText =
          typeof line?.modernText === 'string' && line.modernText.trim()
            ? line.modernText.trim()
            : null;
        const speakerId =
          typeof line?.speaker === 'string' && line.speaker.trim()
            ? line.speaker.trim()
            : null;
        const speakerObj = speakerId ? characters[speakerId] : undefined;
        const speakerName =
          speakerObj?.name?.trim() ||
          (speakerId && speakerId.toLowerCase() !== 'narrator' ? speakerId : null);

        totalWords += countWords(rawText);

        rows.push({
          novelId: payload.novelId,
          version: payload.version,
          chapterIndex: cIdx,
          chapterNumber,
          chapterTitle,
          sceneIndex: sIdx,
          sceneTitle,
          dialogueIndex: dIdx,
          speakerId,
          speakerName,
          text: rawText,
          modernText,
        });
      }

      if (sceneHasPassages) {
        sectionRows.push({
          novelId: payload.novelId,
          version: payload.version,
          kind: 'scene',
          chapterIndex: cIdx,
          chapterNumber,
          chapterTitle,
          sceneIndex: sIdx,
          sceneTitle,
          title: sceneTitle,
        });
      }
    }

    if (firstRealSceneIndex !== null) {
      sectionRows.push({
        novelId: payload.novelId,
        version: payload.version,
        kind: 'chapter',
        chapterIndex: cIdx,
        chapterNumber,
        chapterTitle,
        sceneIndex: firstRealSceneIndex,
        sceneTitle: '',
        title: chapterTitle,
      });
    }
  }

  const characterRows = buildCharacterInsertRows(payload.novelId, characters);

  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(indexedBooks)
        .values({
          novelId: payload.novelId,
          version: payload.version,
          title: payload.title,
          author: payload.author,
          year: payload.year || '',
          passageCount: rows.length,
          embeddedPassageCount: 0,
          wordCount: totalWords,
          sourceKey: payload.sourceKey || '',
          indexedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: indexedBooks.novelId,
          set: {
            version: payload.version,
            title: payload.title,
            author: payload.author,
            year: payload.year || '',
            passageCount: rows.length,
            embeddedPassageCount: 0,
            wordCount: totalWords,
            sourceKey: payload.sourceKey || '',
            indexedAt: new Date(),
          },
        });

      await tx.delete(bookPassages).where(sql`${bookPassages.novelId} = ${payload.novelId}`);
      await tx.delete(bookSections).where(sql`${bookSections.novelId} = ${payload.novelId}`);
      await tx.delete(bookCharacters).where(sql`${bookCharacters.novelId} = ${payload.novelId}`);

      for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
        const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
        if (batch.length > 0) {
          await tx.insert(bookPassages).values(batch);
        }
      }

      for (let i = 0; i < sectionRows.length; i += INSERT_BATCH_SIZE) {
        const batch = sectionRows.slice(i, i + INSERT_BATCH_SIZE);
        if (batch.length > 0) {
          await tx.insert(bookSections).values(batch);
        }
      }

      for (let i = 0; i < characterRows.length; i += INSERT_BATCH_SIZE) {
        const batch = characterRows.slice(i, i + INSERT_BATCH_SIZE);
        if (batch.length > 0) {
          await tx.insert(bookCharacters).values(batch);
        }
      }
    });

    return {
      novelId: payload.novelId,
      passageCount: rows.length,
      wordCount: totalWords,
    };
  } catch (error) {
    console.error(`Database indexing failed for novel ${payload.novelId}:`, error);
    throw new Error('Failed to index book into search database.', { cause: error });
  }
}

export async function deleteBookFromSearchDb(
  novelId: string,
): Promise<{ deleted: boolean }> {
  if (!isSqlConfigured()) {
    return { deleted: false };
  }
  const cleanId = String(novelId || '').trim();
  if (!cleanId) return { deleted: false };

  try {
    await db.transaction(async (tx) => {
      await tx.delete(bookPassages).where(sql`${bookPassages.novelId} = ${cleanId}`);
      await tx.delete(bookSections).where(sql`${bookSections.novelId} = ${cleanId}`);
      await tx.delete(bookCharacters).where(sql`${bookCharacters.novelId} = ${cleanId}`);
      await tx.delete(indexedBooks).where(sql`${indexedBooks.novelId} = ${cleanId}`);
    });
    return { deleted: true };
  } catch (error) {
    console.warn(`Failed to delete search index rows for novel ${cleanId}:`, error);
    return { deleted: false };
  }
}

async function queryBookSections(params: {
  kind: 'chapter' | 'scene';
  normalizedQuery: string;
  likeClean: string;
  novelIdFilter: string | null;
  authorFilter: string | null;
  limit: number;
  offset: number;
  allowTrigramFallback?: boolean;
  client?: PoolClient;
}): Promise<{ items: LibrarySectionMatch[]; total: number; hasMore: boolean }> {
  const {
    kind,
    normalizedQuery,
    likeClean,
    novelIdFilter,
    authorFilter,
    limit,
    offset,
    allowTrigramFallback = true,
    client,
  } = params;

  const foldedLike = foldAccents(likeClean);
  const likePattern = foldedLike.length >= 2 ? `%${escapeIlikeLiteral(foldedLike)}%` : null;

  const queryParams: Array<string | number> = [normalizedQuery, kind];
  const filterClauses: string[] = [];

  if (novelIdFilter) {
    queryParams.push(novelIdFilter);
    filterClauses.push(`bs.novel_id = $${queryParams.length}`);
  }
  if (authorFilter) {
    queryParams.push(authorFilter);
    filterClauses.push(`ib.author = $${queryParams.length}`);
  }

  const hasNegation = /(?:^|\s)-\S/.test(normalizedQuery);
  // Restrict section full-text matching and ranking to weight 'A' (bs.title) so scene searches
  // match only the scene name rather than keywords in the associated chapter title.
  const titleVectorExpr = `ts_filter(bs.search_vector, '{a}')`;
  const titleVectorMatch = hasNegation
    ? `(q.tsq <> ''::tsquery AND ${titleVectorExpr} @@ q.tsq)`
    : `(q.tsq <> ''::tsquery AND bs.search_vector @@ q.tsq AND ${titleVectorExpr} @@ q.tsq)`;

  let matchClause = titleVectorMatch;
  let rankExpr = `CASE WHEN q.tsq <> ''::tsquery THEN ts_rank_cd(${titleVectorExpr}, q.tsq, 32) ELSE 0 END`;

  let likeIdx: number | null = null;
  if (likePattern) {
    queryParams.push(likePattern);
    likeIdx = queryParams.length;
    matchClause = `(${titleVectorMatch} OR bs.title ILIKE $${likeIdx} ESCAPE '\\')`;
  }

  const extraWhere = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';
  const countParams = [...queryParams];

  if (likePattern && likeIdx !== null) {
    queryParams.push(`${escapeIlikeLiteral(foldedLike)}%`);
    const prefixIdx = queryParams.length;
    rankExpr = `(
      CASE WHEN bs.title ILIKE $${prefixIdx} ESCAPE '\\' THEN 2.0
           WHEN bs.title ILIKE $${likeIdx} ESCAPE '\\' THEN 1.0
           ELSE 0.0 END
      + CASE WHEN q.tsq <> ''::tsquery THEN ts_rank_cd(${titleVectorExpr}, q.tsq, 32) ELSE 0 END
    )`;
  }

  queryParams.push(limit + 1);
  const limitIdx = queryParams.length;
  queryParams.push(offset);
  const offsetIdx = queryParams.length;

  const listSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    )
    SELECT
      bs.id,
      bs.kind,
      bs.novel_id,
      bs.version,
      ib.title AS book_title,
      ib.author AS book_author,
      ib.year AS book_year,
      bs.chapter_index,
      bs.chapter_number,
      bs.chapter_title,
      bs.scene_index,
      bs.scene_title,
      bs.title,
      ${rankExpr} AS rank
    FROM book_sections bs
    INNER JOIN indexed_books ib ON ib.novel_id = bs.novel_id
    CROSS JOIN q
    WHERE bs.kind = $2
      AND ${matchClause}
      ${extraWhere}
    ORDER BY rank DESC, ib.title ASC, bs.chapter_index ASC, bs.scene_index ASC
    LIMIT $${limitIdx}
    OFFSET $${offsetIdx}
  `;

  const countSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    )
    SELECT COUNT(*)::int AS total
    FROM (
      SELECT 1
      FROM book_sections bs
      ${authorFilter ? 'INNER JOIN indexed_books ib ON ib.novel_id = bs.novel_id' : ''}
      CROSS JOIN q
      WHERE bs.kind = $2
        AND ${matchClause}
        ${extraWhere}
      LIMIT ${MAX_COUNT_CAP + 1}
    ) capped
  `;

  const runQuery = <T extends Record<string, any> = any>(sqlText: string, values?: unknown[]) =>
    client ? client.query<T>(sqlText, values) : queryWithRetry<T>(sqlText, values);

  const listRes = await runQuery(listSql, queryParams);
  let rawRows = listRes.rows;
  let total: number;
  if (offset === 0 && rawRows.length <= limit) {
    total = rawRows.length;
  } else {
    const countRes = await runQuery<{ total: number }>(countSql, countParams);
    total = Math.min(Number(countRes.rows[0]?.total || 0), MAX_COUNT_CAP);
  }

  // Fast GIN trigram fuzzy fallback on chapter/scene titles when exact match found nothing
  if (allowTrigramFallback && offset === 0 && rawRows.length === 0 && foldedLike.length >= 4) {
    const trgmParams: Array<string | number> = [foldedLike, kind];
    const trgmFilters: string[] = [];
    if (novelIdFilter) {
      trgmParams.push(novelIdFilter);
      trgmFilters.push(`bs.novel_id = $${trgmParams.length}`);
    }
    if (authorFilter) {
      trgmParams.push(authorFilter);
      trgmFilters.push(`ib.author = $${trgmParams.length}`);
    }
    trgmParams.push(limit);
    const trgmLimitIdx = trgmParams.length;
    const trgmExtra = trgmFilters.length > 0 ? `AND ${trgmFilters.join(' AND ')}` : '';

    const trgmRes = await runQuery(
      `
      SELECT
        bs.id,
        bs.kind,
        bs.novel_id,
        bs.version,
        ib.title AS book_title,
        ib.author AS book_author,
        ib.year AS book_year,
        bs.chapter_index,
        bs.chapter_number,
        bs.chapter_title,
        bs.scene_index,
        bs.scene_title,
        bs.title,
        similarity(bs.title, $1) AS rank
      FROM book_sections bs
      INNER JOIN indexed_books ib ON ib.novel_id = bs.novel_id
      WHERE bs.kind = $2
        AND bs.title % $1
        ${trgmExtra}
      ORDER BY similarity(bs.title, $1) DESC, ib.title ASC
      LIMIT $${trgmLimitIdx}
      `,
      trgmParams,
    );
    if (trgmRes.rows.length > 0) {
      rawRows = trgmRes.rows;
      total = trgmRes.rows.length;
    }
  }

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  const items: LibrarySectionMatch[] = pageRows.map((row) => ({
    id: Number(row.id),
    kind: row.kind === 'chapter' ? 'chapter' : 'scene',
    novelId: String(row.novel_id),
    version: row.version === 'abridged' ? 'abridged' : 'unabridged',
    bookTitle: String(row.book_title),
    bookAuthor: String(row.book_author),
    bookYear: String(row.book_year || ''),
    chapterIndex: Number(row.chapter_index),
    chapterNumber: Number(row.chapter_number),
    chapterTitle: String(row.chapter_title),
    sceneIndex: Number(row.scene_index),
    sceneTitle: String(row.scene_title || ''),
    title: String(row.title),
    rank: Number(row.rank || 0),
  }));

  return { items, total, hasMore };
}

function buildCharacterInsertRows(
  novelId: string,
  characters: Record<string, SearchIndexCharacterInput>,
): Array<typeof bookCharacters.$inferInsert> {
  const rows: Array<typeof bookCharacters.$inferInsert> = [];
  for (const [key, raw] of Object.entries(characters || {})) {
    if (!raw || typeof raw !== 'object') continue;
    const characterId = (typeof raw.id === 'string' && raw.id.trim()) || key.trim();
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!characterId || !name) continue;
    if (characterId.toLowerCase() === 'narrator' && name.toLowerCase() === 'narrator') {
      continue;
    }
    rows.push({
      novelId,
      characterId,
      name,
      color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : '#d4a052',
      description: typeof raw.description === 'string' ? raw.description.trim() : '',
      personality: typeof raw.personality === 'string' ? raw.personality.trim() : '',
      relationships: typeof raw.relationships === 'string' ? raw.relationships.trim() : '',
      significance: typeof raw.significance === 'string' ? raw.significance.trim() : '',
      isMain: Boolean(raw.isMain),
    });
  }
  return rows;
}

export async function indexBookCharactersIntoSearchDb(
  novelId: string,
  characters: Record<string, SearchIndexCharacterInput>,
): Promise<{ novelId: string; characterCount: number }> {
  if (!isSqlConfigured()) {
    throw new Error('Search database is not configured.');
  }
  await warmLibrarySearchPool();
  const characterRows = buildCharacterInsertRows(novelId, characters);
  await db.transaction(async (tx) => {
    await tx.delete(bookCharacters).where(sql`${bookCharacters.novelId} = ${novelId}`);
    for (let i = 0; i < characterRows.length; i += INSERT_BATCH_SIZE) {
      const batch = characterRows.slice(i, i + INSERT_BATCH_SIZE);
      if (batch.length > 0) {
        await tx.insert(bookCharacters).values(batch);
      }
    }
  });
  return { novelId, characterCount: characterRows.length };
}

export async function getIndexedCharacterNovelIds(): Promise<Set<string>> {
  if (!isSqlConfigured()) return new Set();
  const res = await pool.query<{ novel_id: string }>(
    `SELECT DISTINCT novel_id FROM book_characters`,
  );
  return new Set(res.rows.map((r) => String(r.novel_id)));
}

function pickCharacterSnippet(
  row: {
    name: string;
    description: string;
    personality: string;
    relationships: string;
    significance: string;
  },
  queryText: string,
): { matchedField: LibraryCharacterMatch['matchedField']; snippet: string } {
  const cleaned = stripSearchOperatorsForLike(queryText).toLowerCase();
  const terms = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t.length >= 2);

  const countHits = (text: string): number => {
    if (!text) return 0;
    const lower = text.toLowerCase();
    if (cleaned.length >= 3 && lower.includes(cleaned)) return terms.length + 5;
    let hits = 0;
    for (const term of terms) {
      if (lower.includes(term)) hits += 1;
    }
    return hits;
  };

  const candidates: Array<{
    field: Exclude<LibraryCharacterMatch['matchedField'], 'name'>;
    text: string;
    hits: number;
  }> = [
    { field: 'description', text: row.description, hits: countHits(row.description) },
    { field: 'personality', text: row.personality, hits: countHits(row.personality) },
    { field: 'relationships', text: row.relationships, hits: countHits(row.relationships) },
    { field: 'significance', text: row.significance, hits: countHits(row.significance) },
  ];

  const best = candidates.reduce((acc, cur) => (cur.hits > acc.hits ? cur : acc), candidates[0]);
  if (best && best.hits > 0 && best.text) {
    return { matchedField: best.field, snippet: best.text };
  }

  return {
    matchedField: 'name',
    snippet: row.description || row.personality || row.significance || row.relationships || '',
  };
}

async function queryBookCharacters(params: {
  normalizedQuery: string;
  likeClean: string;
  novelIdFilter: string | null;
  authorFilter: string | null;
  limit: number;
  offset: number;
  allowTrigramFallback?: boolean;
  client?: PoolClient;
}): Promise<{
  items: LibraryCharacterMatch[];
  total: number;
  hasMore: boolean;
}> {
  const {
    normalizedQuery,
    likeClean,
    novelIdFilter,
    authorFilter,
    limit,
    offset,
    allowTrigramFallback = true,
    client,
  } = params;

  const foldedLike = foldAccents(likeClean);
  const queryParams: Array<string | number> = [normalizedQuery];
  const filterClauses: string[] = [];

  if (novelIdFilter) {
    queryParams.push(novelIdFilter);
    filterClauses.push(`bc.novel_id = $${queryParams.length}`);
  }
  if (authorFilter) {
    queryParams.push(authorFilter);
    filterClauses.push(`ib.author = $${queryParams.length}`);
  }

  let matchClause = `(q.tsq <> ''::tsquery AND bc.search_vector @@ q.tsq)`;
  let rankExpr = `(CASE WHEN bc.is_main THEN 0.4 ELSE 0.0 END + CASE WHEN q.tsq <> ''::tsquery THEN ts_rank_cd(bc.search_vector, q.tsq, 32) ELSE 0 END)`;
  let likeIdx: number | null = null;
  const likePattern = foldedLike.length >= 2 ? `%${escapeIlikeLiteral(foldedLike)}%` : null;

  if (likePattern) {
    queryParams.push(likePattern);
    likeIdx = queryParams.length;
    matchClause = `((q.tsq <> ''::tsquery AND bc.search_vector @@ q.tsq) OR bc.name ILIKE $${likeIdx} ESCAPE '\\')`;
  }

  const extraWhere = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';
  const countParams = [...queryParams];

  if (likePattern && likeIdx !== null) {
    queryParams.push(escapeIlikeLiteral(foldedLike));
    const exactIdx = queryParams.length;
    queryParams.push(`${escapeIlikeLiteral(foldedLike)}%`);
    const prefixIdx = queryParams.length;
    rankExpr = `(
      CASE WHEN bc.name ILIKE $${exactIdx} ESCAPE '\\' THEN 4.0
           WHEN bc.name ILIKE $${prefixIdx} ESCAPE '\\' THEN 2.5
           WHEN bc.name ILIKE $${likeIdx} ESCAPE '\\' THEN 1.2
           ELSE 0.0 END
      + CASE WHEN bc.is_main THEN 0.4 ELSE 0.0 END
      + CASE WHEN q.tsq <> ''::tsquery THEN ts_rank_cd(bc.search_vector, q.tsq, 32) ELSE 0 END
    )`;
  }

  queryParams.push(limit + 1);
  const limitIdx = queryParams.length;
  queryParams.push(offset);
  const offsetIdx = queryParams.length;

  const listSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    )
    SELECT
      bc.id,
      bc.novel_id,
      bc.character_id,
      bc.name,
      bc.color,
      bc.description,
      bc.personality,
      bc.relationships,
      bc.significance,
      bc.is_main,
      ib.title AS book_title,
      ib.author AS book_author,
      ib.year AS book_year,
      ${rankExpr} AS rank
    FROM book_characters bc
    INNER JOIN indexed_books ib ON ib.novel_id = bc.novel_id
    CROSS JOIN q
    WHERE ${matchClause}
      ${extraWhere}
    ORDER BY rank DESC, bc.is_main DESC, bc.name ASC, ib.title ASC
    LIMIT $${limitIdx}
    OFFSET $${offsetIdx}
  `;

  const countSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    )
    SELECT COUNT(*)::int AS total
    FROM (
      SELECT 1
      FROM book_characters bc
      ${authorFilter ? 'INNER JOIN indexed_books ib ON ib.novel_id = bc.novel_id' : ''}
      CROSS JOIN q
      WHERE ${matchClause}
        ${extraWhere}
      LIMIT ${MAX_COUNT_CAP + 1}
    ) capped
  `;

  const runQuery = <T extends Record<string, any> = any>(sqlText: string, values?: unknown[]) =>
    client ? client.query<T>(sqlText, values) : queryWithRetry<T>(sqlText, values);

  const listRes = await runQuery(listSql, queryParams);
  let rawRows = listRes.rows;
  let total: number;
  if (offset === 0 && rawRows.length <= limit) {
    total = rawRows.length;
  } else {
    const countRes = await runQuery<{ total: number }>(countSql, countParams);
    total = Math.min(Number(countRes.rows[0]?.total || 0), MAX_COUNT_CAP);
  }

  if (allowTrigramFallback && offset === 0 && rawRows.length === 0 && foldedLike.length >= 3) {
    const trgmParams: Array<string | number> = [foldedLike];
    const trgmFilters: string[] = [];
    if (novelIdFilter) {
      trgmParams.push(novelIdFilter);
      trgmFilters.push(`bc.novel_id = $${trgmParams.length}`);
    }
    if (authorFilter) {
      trgmParams.push(authorFilter);
      trgmFilters.push(`ib.author = $${trgmParams.length}`);
    }
    trgmParams.push(limit);
    const trgmLimitIdx = trgmParams.length;
    const trgmExtra = trgmFilters.length > 0 ? `AND ${trgmFilters.join(' AND ')}` : '';

    const trgmRes = await runQuery(
      `
      SELECT
        bc.id,
        bc.novel_id,
        bc.character_id,
        bc.name,
        bc.color,
        bc.description,
        bc.personality,
        bc.relationships,
        bc.significance,
        bc.is_main,
        ib.title AS book_title,
        ib.author AS book_author,
        ib.year AS book_year,
        (similarity(bc.name, $1) + CASE WHEN bc.is_main THEN 0.08 ELSE 0.0 END) AS rank
      FROM book_characters bc
      INNER JOIN indexed_books ib ON ib.novel_id = bc.novel_id
      WHERE bc.name % $1
        ${trgmExtra}
      ORDER BY rank DESC, ib.title ASC
      LIMIT $${trgmLimitIdx}
      `,
      trgmParams,
    );
    if (trgmRes.rows.length > 0) {
      rawRows = trgmRes.rows;
      total = trgmRes.rows.length;
    }
  }

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  const items: LibraryCharacterMatch[] = pageRows.map((row) => {
    const description = String(row.description || '');
    const personality = String(row.personality || '');
    const relationships = String(row.relationships || '');
    const significance = String(row.significance || '');
    const name = String(row.name || '');
    const { matchedField, snippet } = pickCharacterSnippet(
      { name, description, personality, relationships, significance },
      normalizedQuery,
    );
    return {
      id: Number(row.id),
      novelId: String(row.novel_id),
      characterId: String(row.character_id),
      name,
      color: String(row.color || '#d4a052'),
      description,
      personality,
      relationships,
      significance,
      isMain: Boolean(row.is_main),
      bookTitle: String(row.book_title),
      bookAuthor: String(row.book_author),
      bookYear: String(row.book_year || ''),
      matchedField,
      snippet,
      rank: Number(row.rank || 0),
    };
  });

  return { items, total, hasMore };
}

async function queryKeywordPassages(params: {
  queryText: string;
  novelIdFilter: string | null;
  authorFilter: string | null;
  limit: number;
  offset: number;
  matchSource?: PassageMatchSource;
  includeCount?: boolean;
  client?: PoolClient;
}): Promise<{
  matches: LibrarySearchMatch[];
  totalMatches: number;
  totalCapped: boolean;
  hasMore: boolean;
}> {
  const {
    queryText,
    novelIdFilter,
    authorFilter,
    limit,
    offset,
    matchSource = 'exact',
    includeCount = true,
    client,
  } = params;

  const queryParams: Array<string | number> = [queryText];
  const filterClauses: string[] = [];

  if (novelIdFilter) {
    queryParams.push(novelIdFilter);
    filterClauses.push(`bp.novel_id = $${queryParams.length}`);
  }
  if (authorFilter) {
    queryParams.push(authorFilter);
    filterClauses.push(`ib.author = $${queryParams.length}`);
  }

  const extraWhere = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';
  const countParams = [...queryParams];

  queryParams.push(limit + 1);
  const limitParamIdx = queryParams.length;
  queryParams.push(offset);
  const offsetParamIdx = queryParams.length;

  const searchSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    ),
    ranked AS (
      SELECT
        bp.id,
        bp.novel_id,
        bp.version,
        ib.title AS book_title,
        ib.author AS book_author,
        ib.year AS book_year,
        bp.chapter_index,
        bp.chapter_number,
        bp.chapter_title,
        bp.scene_index,
        bp.scene_title,
        bp.dialogue_index,
        bp.speaker_id,
        bp.speaker_name,
        bp.text,
        bp.modern_text,
        ts_rank_cd(bp.search_vector, q.tsq, 32) AS rank,
        q.tsq
      FROM book_passages bp
      INNER JOIN indexed_books ib ON ib.novel_id = bp.novel_id
      CROSS JOIN q
      WHERE q.tsq <> ''::tsquery
        AND bp.search_vector @@ q.tsq
        ${extraWhere}
      ORDER BY rank DESC, ib.title ASC, bp.chapter_index ASC, bp.scene_index ASC, bp.dialogue_index ASC
      LIMIT $${limitParamIdx}
      OFFSET $${offsetParamIdx}
    )
    SELECT
      id,
      novel_id,
      version,
      book_title,
      book_author,
      book_year,
      chapter_index,
      chapter_number,
      chapter_title,
      scene_index,
      scene_title,
      dialogue_index,
      speaker_id,
      speaker_name,
      text,
      ts_headline(
        'english',
        text,
        tsq,
        'StartSel=[[H]], StopSel=[[/H]], MaxWords=34, MinWords=14, MaxFragments=1, ShortWord=2'
      ) AS snippet,
      CASE
        WHEN modern_text IS NOT NULL AND modern_text <> ''
        THEN ts_headline(
          'english',
          modern_text,
          tsq,
          'StartSel=[[H]], StopSel=[[/H]], MaxWords=34, MinWords=14, MaxFragments=1, ShortWord=2'
        )
        ELSE NULL
      END AS modern_snippet,
      rank
    FROM ranked
  `;

  const countSql = `
    WITH q AS (
      SELECT websearch_to_tsquery('english', unaccent($1)) AS tsq
    )
    SELECT COUNT(*)::int AS total
    FROM (
      SELECT 1
      FROM book_passages bp
      ${authorFilter ? 'INNER JOIN indexed_books ib ON ib.novel_id = bp.novel_id' : ''}
      CROSS JOIN q
      WHERE q.tsq <> ''::tsquery
        AND bp.search_vector @@ q.tsq
        ${extraWhere}
      LIMIT ${MAX_COUNT_CAP + 1}
    ) capped
  `;

  const runQuery = <T extends Record<string, any> = any>(sqlText: string, values?: unknown[]) =>
    client ? client.query<T>(sqlText, values) : queryWithRetry<T>(sqlText, values);

  const searchRes = await runQuery(searchSql, queryParams);
  const rawRows = searchRes.rows;
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  let rawTotal: number;
  if (!includeCount) {
    rawTotal = pageRows.length;
  } else if (offset === 0 && !hasMore) {
    rawTotal = pageRows.length;
  } else {
    const countRes = await runQuery<{ total: number }>(countSql, countParams);
    rawTotal = Number(countRes.rows[0]?.total || 0);
  }
  const totalCapped = rawTotal > MAX_COUNT_CAP;
  const totalMatches = totalCapped ? MAX_COUNT_CAP : rawTotal;

  const matches: LibrarySearchMatch[] = pageRows.map((row) => ({
    id: Number(row.id),
    novelId: String(row.novel_id),
    version: row.version === 'abridged' ? 'abridged' : 'unabridged',
    bookTitle: String(row.book_title),
    bookAuthor: String(row.book_author),
    bookYear: String(row.book_year || ''),
    chapterIndex: Number(row.chapter_index),
    chapterNumber: Number(row.chapter_number),
    chapterTitle: String(row.chapter_title),
    sceneIndex: Number(row.scene_index),
    sceneTitle: String(row.scene_title),
    dialogueIndex: Number(row.dialogue_index),
    speakerId: row.speaker_id ? String(row.speaker_id) : null,
    speakerName: row.speaker_name ? String(row.speaker_name) : null,
    text: String(row.text),
    snippet: String(row.snippet || row.text),
    modernSnippet: row.modern_snippet ? String(row.modern_snippet) : null,
    rank: Number(row.rank || 0),
    matchSource,
  }));

  return { matches, totalMatches, totalCapped, hasMore };
}

async function queryVectorPassages(params: {
  vectorLiteral: string;
  novelIdFilter: string | null;
  authorFilter: string | null;
  limit: number;
}): Promise<LibrarySearchMatch[]> {
  if (isEmbeddingHnswDeferred()) {
    return [];
  }
  const { vectorLiteral, novelIdFilter, authorFilter, limit } = params;
  const queryParams: Array<string | number> = [vectorLiteral];
  const filterClauses: string[] = [];

  if (novelIdFilter) {
    queryParams.push(novelIdFilter);
    filterClauses.push(`bp.novel_id = $${queryParams.length}`);
  }
  if (authorFilter) {
    queryParams.push(authorFilter);
    filterClauses.push(`ib.author = $${queryParams.length}`);
  }

  queryParams.push(limit);
  const limitIdx = queryParams.length;
  const extraWhere = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';

  const client = await connectWithRetry();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL hnsw.ef_search = 64');
    const res = await client.query(
      `
      SELECT
        bp.id,
        bp.novel_id,
        bp.version,
        ib.title AS book_title,
        ib.author AS book_author,
        ib.year AS book_year,
        bp.chapter_index,
        bp.chapter_number,
        bp.chapter_title,
        bp.scene_index,
        bp.scene_title,
        bp.dialogue_index,
        bp.speaker_id,
        bp.speaker_name,
        bp.text,
        bp.modern_text,
        (1.0 - (bp.embedding <=> $1::halfvec(768))) AS similarity
      FROM book_passages bp
      INNER JOIN indexed_books ib ON ib.novel_id = bp.novel_id
      WHERE bp.embedding IS NOT NULL
        ${extraWhere}
      ORDER BY bp.embedding <=> $1::halfvec(768) ASC
      LIMIT $${limitIdx}
      `,
      queryParams,
    );
    await client.query('COMMIT');

    return res.rows
      .filter((row) => Number(row.similarity || 0) >= 0.32)
      .map((row) => ({
        id: Number(row.id),
        novelId: String(row.novel_id),
        version: row.version === 'abridged' ? 'abridged' : 'unabridged',
        bookTitle: String(row.book_title),
        bookAuthor: String(row.book_author),
        bookYear: String(row.book_year || ''),
        chapterIndex: Number(row.chapter_index),
        chapterNumber: Number(row.chapter_number),
        chapterTitle: String(row.chapter_title),
        sceneIndex: Number(row.scene_index),
        sceneTitle: String(row.scene_title),
        dialogueIndex: Number(row.dialogue_index),
        speakerId: row.speaker_id ? String(row.speaker_id) : null,
        speakerName: row.speaker_name ? String(row.speaker_name) : null,
        text: String(row.text),
        snippet: buildTruncatedPreview(String(row.text)),
        modernSnippet: row.modern_text ? buildTruncatedPreview(String(row.modern_text)) : null,
        rank: Number(row.similarity || 0),
        matchSource: 'semantic' as const,
      }));
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function fusePassagesRRF(params: {
  keywordMatches: LibrarySearchMatch[];
  semanticMatches: LibrarySearchMatch[];
  expandedMatches: LibrarySearchMatch[];
  limit: number;
  offset: number;
}): { matches: LibrarySearchMatch[]; totalFused: number; hasMore: boolean } {
  const { keywordMatches, semanticMatches, expandedMatches, limit, offset } = params;
  const byId = new Map<
    number,
    {
      item: LibrarySearchMatch;
      score: number;
      hasKeyword: boolean;
      hasSemantic: boolean;
      hasExpanded: boolean;
    }
  >();

  keywordMatches.forEach((item, idx) => {
    const rrf = 1.25 / (50 + idx + 1);
    byId.set(item.id, {
      item,
      score: rrf,
      hasKeyword: true,
      hasSemantic: false,
      hasExpanded: false,
    });
  });

  semanticMatches.forEach((item, idx) => {
    const rrf = 1.15 / (50 + idx + 1);
    const existing = byId.get(item.id);
    if (existing) {
      existing.score += rrf;
      existing.hasSemantic = true;
    } else {
      byId.set(item.id, {
        item,
        score: rrf,
        hasKeyword: false,
        hasSemantic: true,
        hasExpanded: false,
      });
    }
  });

  expandedMatches.forEach((item, idx) => {
    const rrf = 0.65 / (60 + idx + 1);
    const existing = byId.get(item.id);
    if (existing) {
      existing.score += rrf;
      existing.hasExpanded = true;
    } else {
      byId.set(item.id, {
        item,
        score: rrf,
        hasKeyword: false,
        hasSemantic: false,
        hasExpanded: true,
      });
    }
  });

  const sorted = Array.from(byId.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => {
      let matchSource: PassageMatchSource = 'exact';
      if (entry.hasKeyword && entry.hasSemantic) matchSource = 'hybrid';
      else if (entry.hasKeyword) matchSource = 'exact';
      else if (entry.hasSemantic) matchSource = 'semantic';
      else matchSource = 'expanded';
      return {
        ...entry.item,
        rank: Number(entry.score.toFixed(6)),
        matchSource,
      };
    });

  const page = sorted.slice(offset, offset + limit);
  return {
    matches: page,
    totalFused: sorted.length,
    hasMore: offset + limit < sorted.length,
  };
}

export async function searchLibraryPassages(params: {
  query: string;
  mode?: LibrarySearchMode;
  scope?: LibrarySearchScope;
  novelId?: string;
  author?: string;
  limit?: number;
  offset?: number;
  skipAutoCorrect?: boolean;
}): Promise<LibrarySearchResponse> {
  if (!isSqlConfigured()) {
    throw new Error('Library search is not configured.');
  }

  const startedAt = Date.now();
  const normalizedQuery = normalizeSearchQuery(params.query || '');
  const mode: LibrarySearchMode = params.mode === 'hybrid' ? 'hybrid' : 'keyword';
  const scope: LibrarySearchScope =
    params.scope === 'characters' ||
    params.scope === 'chapters' ||
    params.scope === 'scenes' ||
    params.scope === 'text'
      ? params.scope
      : 'all';
  const limit = Math.min(Math.max(Number(params.limit) || 24, 1), 50);
  const offset = Math.max(Number(params.offset) || 0, 0);
  const novelIdFilter = params.novelId?.trim() || null;
  const authorFilter = params.author?.trim() || null;

  if (normalizedQuery.length < 2) {
    return {
      query: normalizedQuery,
      effectiveQuery: normalizedQuery,
      mode,
      scope,
      didYouMean: null,
      autoCorrectedFrom: null,
      expandedTerms: [],
      semanticUsed: false,
      characters: [],
      totalCharacters: 0,
      hasMoreCharacters: false,
      chapters: [],
      totalChapters: 0,
      hasMoreChapters: false,
      scenes: [],
      totalScenes: 0,
      hasMoreScenes: false,
      matches: [],
      totalMatches: 0,
      totalCapped: false,
      hasMore: false,
      limit,
      offset,
      indexedBookCount: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  try {
    const shouldQueryCharacters = scope === 'all' || scope === 'characters';
    const shouldQueryChapters = scope === 'all' || scope === 'chapters';
    const shouldQueryScenes = scope === 'all' || scope === 'scenes';
    const shouldQueryPassages = scope === 'all' || scope === 'text';

    const characterLimit = scope === 'characters' ? limit : 8;
    const characterOffset = scope === 'characters' ? offset : 0;
    const chapterLimit = scope === 'chapters' ? limit : 8;
    const chapterOffset = scope === 'chapters' ? offset : 0;
    const sceneLimit = scope === 'scenes' ? limit : 10;
    const sceneOffset = scope === 'scenes' ? offset : 0;

    // Detect combined book/author + passage queries like "moby-dick call me ismeal"
    let activeNovelIdFilter = novelIdFilter;
    let activeAuthorFilter = authorFilter;
    let activeBaseQuery = normalizedQuery;
    let extractedScope: ExtractedScope | null = null;

    if (!activeNovelIdFilter && !activeAuthorFilter) {
      extractedScope = await extractBookOrAuthorScope(normalizedQuery).catch(() => null);
      if (extractedScope) {
        activeNovelIdFilter = extractedScope.novelId;
        activeAuthorFilter = extractedScope.author;
        activeBaseQuery = extractedScope.remainderQuery;
      }
    }

    const rebuildFullDisplayQuery = (innerQuery: string): string => {
      if (!extractedScope) return innerQuery;
      return extractedScope.matchedAt === 'prefix'
        ? `${extractedScope.matchedLabel} ${innerQuery}`
        : `${innerQuery} ${extractedScope.matchedLabel}`;
    };

    const runCoreKeywordPass = async (
      activeQuery: string,
      passageLimit: number,
      passageOffset: number,
      filterOverride?: { novelId: string | null; author: string | null },
    ) => {
      const useNovelId = filterOverride ? filterOverride.novelId : activeNovelIdFilter;
      const useAuthor = filterOverride ? filterOverride.author : activeAuthorFilter;
      const likeClean = stripSearchOperatorsForLike(activeQuery);
      return withSinglePooledClient(async (client) => {
        const chaptersRes = shouldQueryChapters
          ? await queryBookSections({
              kind: 'chapter',
              normalizedQuery: activeQuery,
              likeClean,
              novelIdFilter: useNovelId,
              authorFilter: useAuthor,
              limit: chapterLimit,
              offset: chapterOffset,
              client,
            })
          : { items: [] as LibrarySectionMatch[], total: 0, hasMore: false };

        const scenesRes = shouldQueryScenes
          ? await queryBookSections({
              kind: 'scene',
              normalizedQuery: activeQuery,
              likeClean,
              novelIdFilter: useNovelId,
              authorFilter: useAuthor,
              limit: sceneLimit,
              offset: sceneOffset,
              client,
            })
          : { items: [] as LibrarySectionMatch[], total: 0, hasMore: false };

        const passagesRes = shouldQueryPassages
          ? await queryKeywordPassages({
              queryText: activeQuery,
              novelIdFilter: useNovelId,
              authorFilter: useAuthor,
              limit: passageLimit,
              offset: passageOffset,
              client,
            })
          : {
              matches: [] as LibrarySearchMatch[],
              totalMatches: 0,
              totalCapped: false,
              hasMore: false,
            };

        let indexedCount: number;
        if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
          indexedCount = catalogCache.entries.length;
        } else {
          const cntRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM indexed_books`,
          );
          indexedCount = Number(cntRes.rows[0]?.cnt || 0);
        }
        const bookCountRes = { rows: [{ cnt: indexedCount }] };

        const charactersRes = shouldQueryCharacters
          ? await queryBookCharacters({
              normalizedQuery: activeQuery,
              likeClean,
              novelIdFilter: useNovelId,
              authorFilter: useAuthor,
              limit: characterLimit,
              offset: characterOffset,
              client,
            }).catch(() => ({ items: [] as LibraryCharacterMatch[], total: 0, hasMore: false }))
          : { items: [] as LibraryCharacterMatch[], total: 0, hasMore: false };

        return [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] as const;
      });
    };

    // ------------------------------------------------------------------------
    // HYBRID MODE (Full Passage pgvector + Gemini Query Expansion + Keyword RRF)
    // ------------------------------------------------------------------------
    if (mode === 'hybrid' && shouldQueryPassages && isGeminiSemanticConfigured()) {
      const poolFetchLimit = Math.max(offset + limit + 20, 60);

      // Run keyword pass + Gemini literary query expansion in parallel (1 DB connection max)
      const [keywordTuple, expansion] = await Promise.all([
        runCoreKeywordPass(activeBaseQuery, poolFetchLimit, 0),
        expandLiteraryQuery(normalizedQuery).catch((err) => {
          console.warn('[HybridSearch] Query expansion skipped:', err?.message || err);
          return null;
        }),
      ]);
      const embCoverage = await getEmbeddingCoverage().catch(() => ({
        totalPassages: 0,
        embeddedPassages: 0,
        totalBooks: 0,
        fullyEmbeddedBooks: 0,
      }));

      let [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = keywordTuple;
      let effectiveInnerQuery = activeBaseQuery;
      let didYouMean: string | null = null;
      let autoCorrectedFrom: string | null = null;

      // Spelling check via phonetic/trigram vocab or Gemini expansion if passage hits are sparse
      if (!params.skipAutoCorrect && offset === 0 && passagesRes.totalMatches < 3) {
        const vocabSuggestion = await suggestSpellingCorrection(activeBaseQuery, {
          scopedNovelId: activeNovelIdFilter,
        }).catch(() => null);
        // If Gemini returned a corrected full query, strip the extracted book prefix/suffix if present
        let geminiInnerCorrection: string | null = null;
        if (expansion?.correctedQuery) {
          if (extractedScope) {
            const reExtracted = await extractBookOrAuthorScope(expansion.correctedQuery).catch(() => null);
            geminiInnerCorrection = reExtracted ? reExtracted.remainderQuery : null;
          } else {
            geminiInnerCorrection = expansion.correctedQuery;
          }
        }
        const bestSuggestion = vocabSuggestion || geminiInnerCorrection || null;
        if (bestSuggestion && bestSuggestion.toLowerCase() !== activeBaseQuery.toLowerCase()) {
          didYouMean = rebuildFullDisplayQuery(bestSuggestion);
          const origTotal =
            charactersRes.total + chaptersRes.total + scenesRes.total + passagesRes.totalMatches;
          const retry = await runCoreKeywordPass(bestSuggestion, poolFetchLimit, 0);
          const retryTotal =
            retry[4].total + retry[0].total + retry[1].total + retry[2].totalMatches;
          if (
            retry[2].totalMatches > passagesRes.totalMatches ||
            retryTotal > origTotal ||
            (origTotal === 0 && retryTotal > 0)
          ) {
            [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = retry;
            effectiveInnerQuery = bestSuggestion;
            autoCorrectedFrom = normalizedQuery;
          }
        }
      }

      // Safety fallback: if scoped book/author search still found 0 hits, try unscoped full query
      if (
        extractedScope &&
        charactersRes.total + chaptersRes.total + scenesRes.total + passagesRes.totalMatches === 0
      ) {
        const unscoped = await runCoreKeywordPass(normalizedQuery, poolFetchLimit, 0, {
          novelId: null,
          author: null,
        });
        if (
          unscoped[4].total + unscoped[0].total + unscoped[1].total + unscoped[2].totalMatches > 0
        ) {
          [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = unscoped;
          activeNovelIdFilter = null;
          activeAuthorFilter = null;
          effectiveInnerQuery = normalizedQuery;
          extractedScope = null;
        }
      }

      const effectiveQuery = rebuildFullDisplayQuery(effectiveInnerQuery);
      const expandedTerms = expansion?.expandedKeywords || [];

      // Build expanded OR keyword query + HyDE semantic query embedding in parallel
      const expandedOrQuery = expandedTerms
        .map((t) => (t.includes(' ') ? `"${t}"` : t))
        .join(' OR ');

      const hydeText = expansion?.hypotheticalPassage
        ? `${effectiveQuery}\n${expansion.hypotheticalPassage}`
        : effectiveQuery;

      // Overlap Gemini query embedding (HTTP, 0 DB connections) with expanded keyword query (1 DB connection),
      // then execute pgvector retrieval sequentially so hybrid search never holds >1 DB connection concurrently.
      const [expandedPassagesRes, vecLiteral] = await Promise.all([
        expandedOrQuery
          ? queryKeywordPassages({
              queryText: expandedOrQuery,
              novelIdFilter: activeNovelIdFilter,
              authorFilter: activeAuthorFilter,
              limit: 40,
              offset: 0,
              matchSource: 'expanded',
              includeCount: false,
            }).catch(() => ({ matches: [] as LibrarySearchMatch[] }))
          : Promise.resolve({ matches: [] as LibrarySearchMatch[] }),
        embCoverage.embeddedPassages > 0
          ? embedSearchQuery(hydeText).catch((err) => {
              console.warn('[HybridSearch] Query embedding skipped:', err?.message || err);
              return null;
            })
          : Promise.resolve(null),
      ]);

      const vectorMatches = vecLiteral
        ? await queryVectorPassages({
            vectorLiteral: vecLiteral,
            novelIdFilter: activeNovelIdFilter,
            authorFilter: activeAuthorFilter,
            limit: poolFetchLimit,
          }).catch((err) => {
            console.warn('[HybridSearch] Vector retrieval skipped:', err?.message || err);
            return [] as LibrarySearchMatch[];
          })
        : [];

      const fused = fusePassagesRRF({
        keywordMatches: passagesRes.matches,
        semanticMatches: vectorMatches,
        expandedMatches: expandedPassagesRes.matches,
        limit,
        offset,
      });

      const effectiveTotalMatches = Math.max(passagesRes.totalMatches, fused.totalFused);

      return {
        query: normalizedQuery,
        effectiveQuery,
        mode,
        scope,
        didYouMean,
        autoCorrectedFrom,
        expandedTerms,
        semanticUsed: vectorMatches.length > 0 || expandedTerms.length > 0,
        characters: charactersRes.items,
        totalCharacters: charactersRes.total,
        hasMoreCharacters: charactersRes.hasMore,
        chapters: chaptersRes.items,
        totalChapters: chaptersRes.total,
        hasMoreChapters: chaptersRes.hasMore,
        scenes: scenesRes.items,
        totalScenes: scenesRes.total,
        hasMoreScenes: scenesRes.hasMore,
        matches: fused.matches,
        totalMatches: effectiveTotalMatches,
        totalCapped: passagesRes.totalCapped,
        hasMore: fused.hasMore || passagesRes.hasMore,
        limit,
        offset,
        indexedBookCount: Number(bookCountRes.rows[0]?.cnt || 0),
        durationMs: Date.now() - startedAt,
      };
    }

    // ------------------------------------------------------------------------
    // FAST KEYWORD MODE (0ms overhead + automatic phonetic/trigram spelling correction on typos)
    // ------------------------------------------------------------------------
    let [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = await runCoreKeywordPass(
      activeBaseQuery,
      limit,
      offset,
    );

    let effectiveInnerQuery = activeBaseQuery;
    let didYouMean: string | null = null;
    let autoCorrectedFrom: string | null = null;

    const totalHits =
      charactersRes.total + chaptersRes.total + scenesRes.total + passagesRes.totalMatches;
    const needsSpellCheck =
      !params.skipAutoCorrect &&
      offset === 0 &&
      (totalHits < 3 || (shouldQueryPassages && passagesRes.totalMatches < 3));

    if (needsSpellCheck) {
      const suggestion = await suggestSpellingCorrection(activeBaseQuery, {
        scopedNovelId: activeNovelIdFilter,
      }).catch(() => null);
      if (suggestion) {
        didYouMean = rebuildFullDisplayQuery(suggestion);
        const retry = await runCoreKeywordPass(suggestion, limit, offset);
        const retryTotal =
          retry[4].total + retry[0].total + retry[1].total + retry[2].totalMatches;
        const retryImproved =
          retry[2].totalMatches > passagesRes.totalMatches ||
          retryTotal > totalHits ||
          (retryTotal >= totalHits && retryTotal > 0);
        if (retryImproved) {
          [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = retry;
          effectiveInnerQuery = suggestion;
          autoCorrectedFrom = normalizedQuery;
        }
      }
    }

    // Safety fallback: if scoped book/author search still returned 0 hits, try unscoped full query
    if (
      extractedScope &&
      charactersRes.total + chaptersRes.total + scenesRes.total + passagesRes.totalMatches === 0
    ) {
      const unscoped = await runCoreKeywordPass(normalizedQuery, limit, offset, {
        novelId: null,
        author: null,
      });
      if (
        unscoped[4].total + unscoped[0].total + unscoped[1].total + unscoped[2].totalMatches > 0
      ) {
        [chaptersRes, scenesRes, passagesRes, bookCountRes, charactersRes] = unscoped;
        effectiveInnerQuery = normalizedQuery;
        extractedScope = null;
      }
    }

    return {
      query: normalizedQuery,
      effectiveQuery: rebuildFullDisplayQuery(effectiveInnerQuery),
      mode,
      scope,
      didYouMean,
      autoCorrectedFrom,
      expandedTerms: [],
      semanticUsed: false,
      characters: charactersRes.items,
      totalCharacters: charactersRes.total,
      hasMoreCharacters: charactersRes.hasMore,
      chapters: chaptersRes.items,
      totalChapters: chaptersRes.total,
      hasMoreChapters: chaptersRes.hasMore,
      scenes: scenesRes.items,
      totalScenes: scenesRes.total,
      hasMoreScenes: scenesRes.hasMore,
      matches: passagesRes.matches,
      totalMatches: passagesRes.totalMatches,
      totalCapped: passagesRes.totalCapped,
      hasMore: passagesRes.hasMore,
      limit,
      offset,
      indexedBookCount: Number(bookCountRes.rows[0]?.cnt || 0),
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (isTooManyConnectionsError(error)) {
      console.warn(
        'Library search deferred: Cloud SQL connection slots are momentarily full.',
      );
    } else {
      console.error('Library full-text search query failed:', error);
    }
    throw new Error('Search query failed. Please try again.', { cause: error });
  }
}
