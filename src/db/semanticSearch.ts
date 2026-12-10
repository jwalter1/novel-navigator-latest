import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { isSqlConfigured, pool, queryWithRetry } from './index.ts';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const QUERY_EXPANSION_MODEL = 'gemini-3.1-flash-lite';
export const EMBEDDING_DIMENSIONS = 768;

export interface ExpandedQueryResult {
  originalQuery: string;
  correctedQuery: string | null;
  expandedKeywords: string[];
  hypotheticalPassage: string;
  cached: boolean;
}

export interface EmbeddingJobSnapshot {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  booksProcessed: number;
  passagesEmbedded: number;
  failedBatches: number;
  currentNovelId: string | null;
  lastError: string | null;
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function isGeminiSemanticConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim());
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-12) return vec;
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function formatHalfvecLiteral(values: number[]): string {
  const normalized = l2Normalize(values);
  // 5 decimal places keeps halfvec precision intact while keeping SQL payload compact
  const parts = new Array<string>(normalized.length);
  for (let i = 0; i < normalized.length; i++) {
    const v = normalized[i];
    parts[i] = Number.isFinite(v) ? v.toFixed(5) : '0';
  }
  return `[${parts.join(',')}]`;
}

// Lightweight LRU caches so pagination & repeat semantic searches are instant
const queryEmbedCache = new Map<string, { literal: string; ts: number }>();
const queryExpandCache = new Map<string, { value: ExpandedQueryResult; ts: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

function trimCache<T>(map: Map<string, { ts: number } & T>) {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  const firstKey = map.keys().next().value;
  if (firstKey !== undefined) map.delete(firstKey);
}

async function withExponentialBackoff<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isNonRetryableBillingOrAuth =
        msg.includes('402') ||
        msg.includes('401') ||
        msg.includes('403') ||
        msg.includes('prepayment') ||
        msg.includes('credits are depleted') ||
        msg.includes('spending cap') ||
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED');
      const isTransient =
        !isNonRetryableBillingOrAuth &&
        (msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('503') ||
          msg.includes('500') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('ECONNRESET') ||
          msg.includes('fetch failed'));
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

export async function embedTextsBatch(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
): Promise<number[][]> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('Semantic search is not configured (missing Gemini API key).');
  }
  if (texts.length === 0) return [];

  // gemini-embedding-2 invokes tContents() on contents: passing string[] collapses
  // multiple strings into parts of a single Content. Wrap each string as its own Content.
  const contentItems = texts.map((text) => ({
    role: 'user',
    parts: [{ text }],
  }));

  const result = await withExponentialBackoff(() =>
    ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: contentItems,
      config: {
        taskType,
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    }),
  );

  const embeddings = result.embeddings;
  if (!embeddings || embeddings.length !== texts.length) {
    throw new Error(
      `Embedding response count mismatch (expected ${texts.length}, got ${embeddings?.length ?? 0}).`,
    );
  }

  return embeddings.map((e) => {
    const vals = e.values;
    if (!vals || vals.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Unexpected embedding dimensionality (${vals?.length ?? 0}, expected ${EMBEDDING_DIMENSIONS}).`,
      );
    }
    return vals;
  });
}

export async function embedSearchQuery(queryText: string): Promise<string> {
  const key = queryText.trim().toLowerCase();
  const cached = queryEmbedCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.literal;
  }

  const [vec] = await embedTextsBatch([queryText], 'RETRIEVAL_QUERY');
  const literal = formatHalfvecLiteral(vec);
  queryEmbedCache.set(key, { literal, ts: Date.now() });
  trimCache(queryEmbedCache);
  return literal;
}

export async function expandLiteraryQuery(rawQuery: string): Promise<ExpandedQueryResult> {
  const clean = rawQuery.trim();
  const cacheKey = clean.toLowerCase();
  const cached = queryExpandCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.value, cached: true };
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('Query expansion is not configured.');
  }

  const response = await withExponentialBackoff(() =>
    ai.models.generateContent({
      model: QUERY_EXPANSION_MODEL,
      contents: `Reader search query: ${JSON.stringify(clean)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        systemInstruction:
          'You assist a classic literature full-text search engine across 500+ novels. ' +
          'Given a reader search query, return concise JSON with: ' +
          '(1) correctedQuery: fixed spelling if the query has a clear typo, otherwise empty string; ' +
          '(2) expandedKeywords: 4 to 6 strong single words or short two-word literary phrases (synonyms, archaic/classic phrasing, motifs) useful for keyword retrieval; ' +
          '(3) hypotheticalPassage: 1 to 2 short sentences written in classic-novel prose capturing the exact scene, theme, or emotion sought (used for semantic passage matching). Keep output brief.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            correctedQuery: {
              type: Type.STRING,
              description: 'Spelling-corrected query if there was a clear typo, otherwise empty string.',
            },
            expandedKeywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '4 to 6 literary keywords or short phrases for keyword expansion.',
            },
            hypotheticalPassage: {
              type: Type.STRING,
              description: '1-2 sentences of classic literary prose reflecting the concept or scene.',
            },
          },
          required: ['correctedQuery', 'expandedKeywords', 'hypotheticalPassage'],
        },
      },
    }),
  );

  const rawJson = (response.text || '{}').trim();
  let parsed: {
    correctedQuery?: string;
    expandedKeywords?: string[];
    hypotheticalPassage?: string;
  } = {};
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    parsed = {};
  }

  const corrected =
    typeof parsed.correctedQuery === 'string' &&
    parsed.correctedQuery.trim() &&
    parsed.correctedQuery.trim().toLowerCase() !== clean.toLowerCase()
      ? parsed.correctedQuery.trim()
      : null;

  const expandedKeywords = Array.isArray(parsed.expandedKeywords)
    ? parsed.expandedKeywords
        .filter((k): k is string => typeof k === 'string')
        .map((k) => k.trim().replace(/[^\p{L}\p{N}\s'-]/gu, ''))
        .filter((k) => k.length >= 2 && k.length <= 40)
        .slice(0, 6)
    : [];

  const hypotheticalPassage =
    typeof parsed.hypotheticalPassage === 'string' && parsed.hypotheticalPassage.trim()
      ? parsed.hypotheticalPassage.trim().slice(0, 500)
      : clean;

  const value: ExpandedQueryResult = {
    originalQuery: clean,
    correctedQuery: corrected,
    expandedKeywords,
    hypotheticalPassage,
    cached: false,
  };

  queryExpandCache.set(cacheKey, { value, ts: Date.now() });
  trimCache(queryExpandCache);
  return value;
}

// ============================================================================
// Resumable Passage Embedding Backfill Worker
// ============================================================================

let activeEmbeddingJob: Promise<EmbeddingJobSnapshot> | null = null;
let stopRequested = false;
let lastEmbeddingJob: EmbeddingJobSnapshot = {
  running: false,
  startedAt: null,
  finishedAt: null,
  booksProcessed: 0,
  passagesEmbedded: 0,
  failedBatches: 0,
  currentNovelId: null,
  lastError: null,
};

export function getEmbeddingJobSnapshot(): EmbeddingJobSnapshot {
  return { ...lastEmbeddingJob };
}

export function requestStopEmbeddingJob(): void {
  stopRequested = true;
}

const EMBEDDING_COVERAGE_CACHE_TTL_MS = 60_000;
let embeddingCoverageCache: {
  value: {
    totalPassages: number;
    embeddedPassages: number;
    totalBooks: number;
    fullyEmbeddedBooks: number;
  };
  fetchedAt: number;
} | null = null;

export function invalidateEmbeddingCoverageCache(): void {
  embeddingCoverageCache = null;
}

export async function getEmbeddingCoverage(options?: { bypassCache?: boolean }): Promise<{
  totalPassages: number;
  embeddedPassages: number;
  totalBooks: number;
  fullyEmbeddedBooks: number;
}> {
  if (!isSqlConfigured()) {
    return { totalPassages: 0, embeddedPassages: 0, totalBooks: 0, fullyEmbeddedBooks: 0 };
  }
  if (
    !options?.bypassCache &&
    embeddingCoverageCache &&
    Date.now() - embeddingCoverageCache.fetchedAt < EMBEDDING_COVERAGE_CACHE_TTL_MS
  ) {
    return embeddingCoverageCache.value;
  }
  const res = await queryWithRetry<{
    total_passages: string;
    embedded_passages: string;
    total_books: string;
    fully_embedded_books: string;
  }>(`
    SELECT
      COALESCE(SUM(passage_count), 0)::text AS total_passages,
      COALESCE(SUM(embedded_passage_count), 0)::text AS embedded_passages,
      COUNT(*)::text AS total_books,
      COUNT(*) FILTER (WHERE passage_count > 0 AND embedded_passage_count >= passage_count)::text AS fully_embedded_books
    FROM indexed_books
  `);
  const row = res.rows[0];
  const value = {
    totalPassages: Number(row?.total_passages || 0),
    embeddedPassages: Number(row?.embedded_passages || 0),
    totalBooks: Number(row?.total_books || 0),
    fullyEmbeddedBooks: Number(row?.fully_embedded_books || 0),
  };
  embeddingCoverageCache = { value, fetchedAt: Date.now() };
  return value;
}

function buildPassageEmbeddingInput(row: {
  book_title: string;
  book_author: string;
  chapter_title: string;
  scene_title: string;
  speaker_name: string | null;
  text: string;
  modern_text: string | null;
}): string {
  const header = `${row.book_title} (${row.book_author}) — ${row.chapter_title}${
    row.scene_title ? ` / ${row.scene_title}` : ''
  }`;
  const speaker = row.speaker_name ? `${row.speaker_name}: ` : '';
  const body = row.text.length > 750 ? row.text.slice(0, 750) : row.text;
  const modern =
    row.modern_text && row.modern_text.trim()
      ? `\nModern: ${row.modern_text.slice(0, 350)}`
      : '';
  return `${header}\n${speaker}${body}${modern}`;
}

export async function embedPassagesForNovel(
  novelId: string,
  options?: {
    batchSize?: number;
    maxPassages?: number;
    onBatch?: (embeddedCount: number) => void;
  },
): Promise<{ novelId: string; embedded: number }> {
  if (!isSqlConfigured()) {
    throw new Error('Search database is not configured.');
  }
  const batchSize = Math.min(Math.max(Number(options?.batchSize) || 100, 5), 100);
  const maxPassages = options?.maxPassages ?? Infinity;
  let embeddedTotal = 0;

  const bookRes = await pool.query<{ title: string; author: string }>(
    `SELECT title, author FROM indexed_books WHERE novel_id = $1`,
    [novelId],
  );
  if (bookRes.rows.length === 0) {
    return { novelId, embedded: 0 };
  }
  const bookTitle = bookRes.rows[0].title;
  const bookAuthor = bookRes.rows[0].author;

  while (embeddedTotal < maxPassages && !stopRequested) {
    const remaining = Math.min(batchSize, maxPassages - embeddedTotal);
    const { rows } = await pool.query<{
      id: number;
      chapter_title: string;
      scene_title: string;
      speaker_name: string | null;
      text: string;
      modern_text: string | null;
    }>(
      `
      SELECT id, chapter_title, scene_title, speaker_name, text, modern_text
      FROM book_passages
      WHERE novel_id = $1 AND embedding IS NULL
      ORDER BY id ASC
      LIMIT $2
      `,
      [novelId, remaining],
    );

    if (rows.length === 0) break;

    const inputs = rows.map((r) =>
      buildPassageEmbeddingInput({
        book_title: bookTitle,
        book_author: bookAuthor,
        chapter_title: r.chapter_title,
        scene_title: r.scene_title,
        speaker_name: r.speaker_name,
        text: r.text,
        modern_text: r.modern_text,
      }),
    );

    const vectors = await embedTextsBatch(inputs, 'RETRIEVAL_DOCUMENT');
    const ids: number[] = [];
    const literals: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      ids.push(rows[i].id);
      literals.push(formatHalfvecLiteral(vectors[i]));
    }

    await pool.query(
      `
      UPDATE book_passages AS bp
      SET embedding = v.emb::halfvec(768)
      FROM (
        SELECT unnest($1::int[]) AS id, unnest($2::text[]) AS emb
      ) AS v
      WHERE bp.id = v.id
      `,
      [ids, literals],
    );

    embeddedTotal += rows.length;
    options?.onBatch?.(rows.length);
  }

  // Reconcile embedded_passage_count for this book
  await queryWithRetry(
    `
    UPDATE indexed_books
    SET embedded_passage_count = (
      SELECT COUNT(*)::int FROM book_passages WHERE novel_id = $1 AND embedding IS NOT NULL
    )
    WHERE novel_id = $1
    `,
    [novelId],
  );
  invalidateEmbeddingCoverageCache();

  return { novelId, embedded: embeddedTotal };
}

export async function runPassageEmbeddingBackfill(options?: {
  novelIds?: string[];
  batchSize?: number;
  maxBooks?: number;
  concurrency?: number;
  onProgress?: (snapshot: EmbeddingJobSnapshot) => void;
}): Promise<EmbeddingJobSnapshot> {
  if (activeEmbeddingJob) {
    return activeEmbeddingJob;
  }

  stopRequested = false;
  const batchSize = Math.min(Math.max(Number(options?.batchSize) || 100, 5), 100);
  const maxBooks = options?.maxBooks && options.maxBooks > 0 ? options.maxBooks : 600;
  const concurrency = Math.min(Math.max(Number(options?.concurrency) || 4, 1), 8);

  const job = (async () => {
    lastEmbeddingJob = {
      running: true,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      booksProcessed: 0,
      passagesEmbedded: 0,
      failedBatches: 0,
      currentNovelId: null,
      lastError: null,
    };
    options?.onProgress?.(getEmbeddingJobSnapshot());

    try {
      let targetNovelIds: string[];
      if (options?.novelIds && options.novelIds.length > 0) {
        targetNovelIds = options.novelIds.slice(0, maxBooks);
      } else {
        const res = await pool.query<{ novel_id: string }>(
          `
          SELECT novel_id
          FROM indexed_books
          WHERE embedded_passage_count < passage_count
          ORDER BY passage_count ASC, novel_id ASC
          LIMIT $1
          `,
          [maxBooks],
        );
        targetNovelIds = res.rows.map((r) => r.novel_id);
      }

      let cursor = 0;
      const worker = async () => {
        while (!stopRequested) {
          const idx = cursor++;
          if (idx >= targetNovelIds.length) break;
          const novelId = targetNovelIds[idx];
          lastEmbeddingJob.currentNovelId = novelId;
          try {
            await embedPassagesForNovel(novelId, {
              batchSize,
              onBatch: (count) => {
                lastEmbeddingJob.passagesEmbedded += count;
              },
            });
            lastEmbeddingJob.booksProcessed += 1;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            lastEmbeddingJob.failedBatches += 1;
            lastEmbeddingJob.lastError = msg;
            console.error(`[Embeddings] Failed for novel ${novelId}:`, err);
            if (
              msg.includes('402') ||
              msg.includes('401') ||
              msg.includes('403') ||
              msg.includes('prepayment') ||
              msg.includes('credits are depleted') ||
              msg.includes('API_KEY_INVALID')
            ) {
              stopRequested = true;
            }
          }
          options?.onProgress?.(getEmbeddingJobSnapshot());
        }
      };

      const workerCount = Math.min(concurrency, Math.max(1, targetNovelIds.length));
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    } finally {
      lastEmbeddingJob.running = false;
      lastEmbeddingJob.currentNovelId = null;
      lastEmbeddingJob.finishedAt = new Date().toISOString();
      options?.onProgress?.(getEmbeddingJobSnapshot());
    }

    return getEmbeddingJobSnapshot();
  })();

  activeEmbeddingJob = job;
  try {
    return await job;
  } finally {
    activeEmbeddingJob = null;
  }
}
