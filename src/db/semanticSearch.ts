import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { connectWithRetry, isSqlConfigured, pool, queryWithRetry } from './index.ts';
import {
  dropPassageEmbeddingHnswIndex,
  hasPassageEmbeddingHnswIndex,
  rebuildPassageEmbeddingHnswIndex,
} from './bootstrapSearchSchema.ts';
import {
  instrumentGenAI,
  withApiCostContext,
} from '../../server/apiCostTracker.ts';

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
  concurrency?: number;
  passagesPerMinute?: number;
  hnswIndexDeferred?: boolean;
  rebuildingHnswIndex?: boolean;
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (
    process.env.CUSTOM_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = instrumentGenAI(
      new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    );
  }
  return cachedClient;
}

export function isGeminiSemanticConfigured(): boolean {
  return Boolean(
    (
      process.env.CUSTOM_GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.API_KEY ||
      ''
    ).trim(),
  );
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

// Serialized token-bucket rate limiter for RETRIEVAL_DOCUMENT embeddings.
// Gemini Paid Tier 2 enforces 5,000 embed-content items/min (each item in a batch counts as 1).
// Pacing smoothly at 4,500 items/min (90% of Tier 2 limit) prevents 429 bursts while maximizing throughput.
function resolveMaxEmbedItemsPerMin(): number {
  const parsed = Number.parseInt(process.env['EMBEDDING_MAX_ITEMS_PER_MIN'] || '', 10);
  if (Number.isFinite(parsed) && parsed >= 500 && parsed <= 25000) {
    return parsed;
  }
  return 4500;
}

let pacerChain: Promise<void> = Promise.resolve();
let nextQuotaSlotMs = 0;
let globalRateLimitUntilMs = 0;

function parseRetryDelayMs(msg: string): number | null {
  const match =
    msg.match(/Please retry in\s+(\d+(?:\.\d+)?)s/i) ||
    msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (!match) return null;
  const seconds = Number.parseFloat(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(90_000, Math.max(1_000, Math.ceil(seconds * 1000)));
}

let lastRateLimitLogAt = 0;

function notifyDocumentRateLimit(waitMs: number): void {
  const now = Date.now();
  const until = now + Math.max(2_000, waitMs);
  if (until > globalRateLimitUntilMs) {
    globalRateLimitUntilMs = until;
  }
  if (until > nextQuotaSlotMs) {
    nextQuotaSlotMs = until;
  }
  if (now - lastRateLimitLogAt > 5_000) {
    lastRateLimitLogAt = now;
    console.log(
      `[Embeddings] Rate-limit cooldown: waiting ${Math.ceil(waitMs / 1000)}s before resuming...`,
    );
  }
}

async function acquireDocumentQuota(itemCount: number): Promise<void> {
  const count = Math.max(1, itemCount);
  const msPerItem = 60_000 / resolveMaxEmbedItemsPerMin();

  let waitMs = 0;
  const reservation = pacerChain.then(() => {
    const now = Date.now();
    const scheduledAt = Math.max(now, nextQuotaSlotMs, globalRateLimitUntilMs);
    nextQuotaSlotMs = scheduledAt + Math.ceil(count * msPerItem);
    waitMs = Math.max(0, scheduledAt - now);
  });
  pacerChain = reservation.catch(() => {});
  await reservation;

  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }

  // If another worker triggered a server retryDelay while we waited, honor it too
  while (globalRateLimitUntilMs > Date.now()) {
    const extraWait = globalRateLimitUntilMs - Date.now();
    if (extraWait <= 0) break;
    await new Promise((r) => setTimeout(r, extraWait));
  }
}

async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
    rateLimitBaseDelayMs?: number;
    onRateLimit?: (delayMs: number) => void;
  },
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 600;
  const rateLimitBaseDelayMs = options?.rateLimitBaseDelayMs ?? 2500;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (err?.code === 'IMPORT_QUOTA_HALT' || err?.isQuotaHalt === true) {
        throw err;
      }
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
      const isRateLimited = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      const isTransient =
        !isNonRetryableBillingOrAuth &&
        (isRateLimited ||
          msg.includes('503') ||
          msg.includes('500') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('ECONNRESET') ||
          msg.includes('fetch failed'));

      let delayMs: number;
      if (isRateLimited) {
        const serverDelayMs = parseRetryDelayMs(msg);
        delayMs =
          serverDelayMs !== null
            ? serverDelayMs + 1500 + Math.floor(Math.random() * 1000)
            : Math.min(60_000, rateLimitBaseDelayMs * Math.pow(2, attempt)) +
              Math.floor(Math.random() * 500);
        options?.onRateLimit?.(delayMs);
      } else {
        delayMs =
          Math.min(30_000, baseDelayMs * Math.pow(2, attempt)) +
          Math.floor(Math.random() * 500);
      }

      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

export async function embedTextsBatch(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' | 'SEMANTIC_SIMILARITY',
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

  const isBulkEmbed = taskType === 'RETRIEVAL_DOCUMENT' || taskType === 'SEMANTIC_SIMILARITY';
  const retryConfig = isBulkEmbed
    ? {
        maxRetries: 6,
        baseDelayMs: 800,
        rateLimitBaseDelayMs: 5000,
        onRateLimit: notifyDocumentRateLimit,
      }
    : { maxRetries: 2, baseDelayMs: 500, rateLimitBaseDelayMs: 1200 };

  const result = await withExponentialBackoff(
    async () => {
      if (isBulkEmbed) {
        await acquireDocumentQuota(texts.length);
      }
      return withApiCostContext(
        {
          module: 'Semantic Search',
          purpose:
            taskType === 'RETRIEVAL_QUERY'
              ? 'Search Query Embedding'
              : taskType === 'SEMANTIC_SIMILARITY'
                ? 'Book Similarity Embedding'
                : 'Passage Embedding Backfill',
          callType: 'embedding',
        },
        () =>
          ai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: contentItems,
            config: {
              taskType,
              outputDimensionality: EMBEDDING_DIMENSIONS,
            },
          }),
      );
    },
    retryConfig,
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
    withApiCostContext(
      {
        module: 'Semantic Search',
        purpose: 'Literary Query Expansion',
        callType: 'text',
      },
      () =>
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
    ),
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
let hnswIndexDeferred = false;
let lastEmbeddingJob: EmbeddingJobSnapshot = {
  running: false,
  startedAt: null,
  finishedAt: null,
  booksProcessed: 0,
  passagesEmbedded: 0,
  failedBatches: 0,
  currentNovelId: null,
  lastError: null,
  concurrency: 8,
  passagesPerMinute: 0,
  hnswIndexDeferred: false,
  rebuildingHnswIndex: false,
};

export function isEmbeddingHnswDeferred(): boolean {
  return hnswIndexDeferred;
}

export function getEmbeddingJobSnapshot(): EmbeddingJobSnapshot {
  const snap = { ...lastEmbeddingJob };
  if (snap.startedAt && snap.passagesEmbedded > 0) {
    const endMs = snap.finishedAt ? Date.parse(snap.finishedAt) : Date.now();
    const elapsedMin = Math.max(0.05, (endMs - Date.parse(snap.startedAt)) / 60_000);
    snap.passagesPerMinute = Math.round(snap.passagesEmbedded / elapsedMin);
  }
  return snap;
}

export function requestStopEmbeddingJob(): void {
  stopRequested = true;
}

export async function ensureEmbeddingHnswIndexIfComplete(): Promise<{
  checked: boolean;
  rebuilt: boolean;
  durationMs?: number;
}> {
  if (!isSqlConfigured()) return { checked: false, rebuilt: false };
  const coverage = await getEmbeddingCoverage({ bypassCache: true });
  if (coverage.totalPassages === 0 || coverage.embeddedPassages < coverage.totalPassages) {
    const hasIdx = await hasPassageEmbeddingHnswIndex();
    hnswIndexDeferred = !hasIdx;
    lastEmbeddingJob.hnswIndexDeferred = hnswIndexDeferred;
    return { checked: true, rebuilt: false };
  }
  const hasIdx = await hasPassageEmbeddingHnswIndex();
  if (hasIdx) {
    hnswIndexDeferred = false;
    lastEmbeddingJob.hnswIndexDeferred = false;
    return { checked: true, rebuilt: false };
  }
  lastEmbeddingJob.rebuildingHnswIndex = true;
  try {
    const res = await rebuildPassageEmbeddingHnswIndex();
    hnswIndexDeferred = false;
    lastEmbeddingJob.hnswIndexDeferred = false;
    return { checked: true, rebuilt: true, durationMs: res.durationMs };
  } finally {
    lastEmbeddingJob.rebuildingHnswIndex = false;
  }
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

function isTransientSqlTimeoutOrConnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string; cause?: unknown };
  if (err.code === '57014' || err.code === '53300' || err.code === '08006' || err.code === '08003') {
    return true;
  }
  const msg = typeof err.message === 'string' ? err.message : '';
  if (
    /query read timeout|statement timeout|canceling statement due to statement timeout|connection terminated|too many connections|econnreset|etimedout/i.test(
      msg,
    )
  ) {
    return true;
  }
  if (err.cause && err.cause !== error) {
    return isTransientSqlTimeoutOrConnError(err.cause);
  }
  return false;
}

async function queryWithTimeoutRetry<T extends Record<string, any>>(
  sql: string,
  values?: unknown[],
  maxRetries = 3,
): Promise<{ rows: T[] }> {
  let attempt = 0;
  while (true) {
    try {
      return await queryWithRetry<T>(sql, values, 2);
    } catch (err) {
      if (!isTransientSqlTimeoutOrConnError(err) || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      const delayMs = 750 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/**
 * Writes embedded vectors to `book_passages` in safe sub-batches.
 * When the HNSW vector index is active on a large corpus, updating 100 rows in one SQL
 * statement can exceed pg's 25s query_timeout (especially during Neon cold-page loads).
 * This writes smaller sub-batches (20 rows when HNSW is active, 100 when deferred) and
 * adaptively halves any sub-batch that hits a transient read/statement timeout.
 */
async function writeEmbeddingBatchResilient(
  ids: number[],
  literals: string[],
  maxChunkSize: number,
  depth = 0,
): Promise<void> {
  const chunkSize = Math.max(1, Math.min(maxChunkSize, ids.length));
  for (let start = 0; start < ids.length; start += chunkSize) {
    const subIds = ids.slice(start, start + chunkSize);
    const subLiterals = literals.slice(start, start + chunkSize);
    try {
      await queryWithTimeoutRetry(
        `
        UPDATE book_passages AS bp
        SET embedding = v.emb::halfvec(768)
        FROM (
          SELECT unnest($1::int[]) AS id, unnest($2::text[]) AS emb
        ) AS v
        WHERE bp.id = v.id
        `,
        [subIds, subLiterals],
        subIds.length <= 5 ? 3 : 1,
      );
    } catch (err) {
      if (isTransientSqlTimeoutOrConnError(err) && subIds.length > 1 && depth < 5) {
        const half = Math.max(1, Math.floor(subIds.length / 2));
        console.warn(
          `[Embeddings] DB write timed out for ${subIds.length} rows; splitting into ${half}-row sub-batches...`,
        );
        await new Promise((r) => setTimeout(r, 400));
        await writeEmbeddingBatchResilient(subIds, subLiterals, half, depth + 1);
      } else {
        throw err;
      }
    }
  }
}

export async function embedPassagesForNovel(
  novelId: string,
  options?: {
    batchSize?: number;
    maxPassages?: number;
    batchDelayMs?: number;
    onBatch?: (embeddedCount: number) => void;
  },
): Promise<{ novelId: string; embedded: number }> {
  if (!isSqlConfigured()) {
    throw new Error('Search database is not configured.');
  }
  const batchSize = Math.min(Math.max(Number(options?.batchSize) || 100, 5), 100);
  const maxPassages = options?.maxPassages ?? Infinity;
  const batchDelayMs = Math.max(0, Number(options?.batchDelayMs ?? 0));
  const fetchChunkSize = Math.max(batchSize * 5, 500);
  let embeddedTotal = 0;
  let lastSeenId = 0;
  let unsyncedBookCount = 0;

  // Keep Gemini API batching at 100 passages/call, but use smaller SQL UPDATE sub-batches
  // when the HNSW vector index is live so incremental writes stay well under the 25s timeout.
  const hnswActive =
    !hnswIndexDeferred && (await hasPassageEmbeddingHnswIndex().catch(() => true));
  const dbWriteChunkSize = hnswActive ? Math.min(batchSize, 20) : batchSize;

  const bookRes = await queryWithTimeoutRetry<{ title: string; author: string }>(
    `SELECT title, author FROM indexed_books WHERE novel_id = $1`,
    [novelId],
  );
  if (bookRes.rows.length === 0) {
    return { novelId, embedded: 0 };
  }
  const bookTitle = bookRes.rows[0].title;
  const bookAuthor = bookRes.rows[0].author;

  let pendingWrite: Promise<void> | null = null;

  const flushPendingWrite = async () => {
    if (!pendingWrite) return;
    const p = pendingWrite;
    pendingWrite = null;
    await p;
  };

  try {
    while (embeddedTotal < maxPassages && !stopRequested) {
      const remainingBudget = Number.isFinite(maxPassages)
        ? Math.min(fetchChunkSize, maxPassages - embeddedTotal)
        : fetchChunkSize;

      const { rows } = await queryWithTimeoutRetry<{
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
        WHERE novel_id = $1 AND embedding IS NULL AND id > $2
        ORDER BY id ASC
        LIMIT $3
        `,
        [novelId, lastSeenId, remainingBudget],
      );

      if (rows.length === 0) break;
      lastSeenId = rows[rows.length - 1].id;

      for (let offset = 0; offset < rows.length && !stopRequested; offset += batchSize) {
        const slice = rows.slice(offset, offset + batchSize);
        const inputs = slice.map((r) =>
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

        // Run Gemini embedding concurrently while the previous batch's DB write completes
        const vectors = await embedTextsBatch(inputs, 'RETRIEVAL_DOCUMENT');
        const ids: number[] = new Array(slice.length);
        const literals: string[] = new Array(slice.length);
        for (let i = 0; i < slice.length; i++) {
          ids[i] = slice[i].id;
          literals[i] = formatHalfvecLiteral(vectors[i]);
        }

        // Wait for the prior DB write before starting the next one (keeps 1 DB write in-flight per worker)
        await flushPendingWrite();

        const batchCount = slice.length;
        pendingWrite = (async () => {
          await writeEmbeddingBatchResilient(ids, literals, dbWriteChunkSize);
          embeddedTotal += batchCount;
          unsyncedBookCount += batchCount;
          options?.onBatch?.(batchCount);

          // Periodically sync progress for large novels so live status stays up to date
          if (unsyncedBookCount >= 500) {
            const delta = unsyncedBookCount;
            unsyncedBookCount = 0;
            await queryWithTimeoutRetry(
              `
              UPDATE indexed_books
              SET embedded_passage_count = LEAST(passage_count, embedded_passage_count + $2)
              WHERE novel_id = $1
              `,
              [novelId, delta],
            );
            invalidateEmbeddingCoverageCache();
          }
        })();

        if (batchDelayMs > 0 && !stopRequested) {
          await new Promise((r) => setTimeout(r, batchDelayMs));
        }
      }
    }

    await flushPendingWrite();
  } finally {
    await flushPendingWrite().catch(() => {});
    if (embeddedTotal > 0 || unsyncedBookCount > 0) {
      // Exact reconciliation of embedded_passage_count for this book
      await queryWithRetry(
        `
        UPDATE indexed_books
        SET embedded_passage_count = (
          SELECT COUNT(*)::int FROM book_passages WHERE novel_id = $1 AND embedding IS NOT NULL
        )
        WHERE novel_id = $1
        `,
        [novelId],
      ).catch(() => {});
      invalidateEmbeddingCoverageCache();
    }
  }

  return { novelId, embedded: embeddedTotal };
}

export async function runPassageEmbeddingBackfill(options?: {
  novelIds?: string[];
  batchSize?: number;
  maxBooks?: number;
  concurrency?: number;
  batchDelayMs?: number;
  deferHnswIndex?: boolean;
  onProgress?: (snapshot: EmbeddingJobSnapshot) => void;
}): Promise<EmbeddingJobSnapshot> {
  if (activeEmbeddingJob) {
    return activeEmbeddingJob;
  }

  stopRequested = false;
  const batchSize = Math.min(Math.max(Number(options?.batchSize) || 100, 5), 100);
  const maxBooks = options?.maxBooks && options.maxBooks > 0 ? options.maxBooks : 600;
  const concurrency = Math.min(Math.max(Number(options?.concurrency) || 4, 1), 12);
  const batchDelayMs = Math.max(0, Number(options?.batchDelayMs ?? 0));
  const deferHnswIndex = options?.deferHnswIndex !== false;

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
      concurrency,
      passagesPerMinute: 0,
      hnswIndexDeferred,
      rebuildingHnswIndex: false,
    };
    options?.onProgress?.(getEmbeddingJobSnapshot());

    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    try {
      const preCoverage = await getEmbeddingCoverage({ bypassCache: true });
      const totalPassages = preCoverage.totalPassages;
      const totalBooks = preCoverage.totalBooks;
      const initialEmbeddedPassages = preCoverage.embeddedPassages;
      const initialFullyEmbeddedBooks = preCoverage.fullyEmbeddedBooks;
      const remaining = Math.max(0, totalPassages - initialEmbeddedPassages);
      const initialPct = totalPassages > 0 ? ((initialEmbeddedPassages / totalPassages) * 100).toFixed(1) : '0.0';

      console.log(
        `[Embeddings] Started backfill: ${initialFullyEmbeddedBooks}/${totalBooks} books | ${initialEmbeddedPassages.toLocaleString()}/${totalPassages.toLocaleString()} passages (${initialPct}%) | concurrency=${concurrency} | cap=${resolveMaxEmbedItemsPerMin()}/min`,
      );

      // Periodic 30s status heartbeat so server logs clearly show ongoing progress
      heartbeatTimer = setInterval(() => {
        const snap = getEmbeddingJobSnapshot();
        if (snap.rebuildingHnswIndex) {
          console.log('[Embeddings] Heartbeat: rebuilding HNSW vector index on Neon...');
          return;
        }
        const embeddedNow = Math.min(totalPassages, initialEmbeddedPassages + snap.passagesEmbedded);
        const booksNow = Math.min(totalBooks, initialFullyEmbeddedBooks + snap.booksProcessed);
        const pct = totalPassages > 0 ? ((embeddedNow / totalPassages) * 100).toFixed(1) : '0.0';
        const rate = snap.passagesPerMinute || 0;
        const left = Math.max(0, totalPassages - embeddedNow);
        const etaMin = rate > 0 ? Math.ceil(left / rate) : null;
        const etaText =
          etaMin === null
            ? 'calculating...'
            : etaMin >= 60
              ? `${Math.floor(etaMin / 60)}h ${etaMin % 60}m`
              : `${etaMin}m`;
        const skippedPart =
          snap.failedBatches > 0 ? ` | skipped batches: ${snap.failedBatches}` : '';
        console.log(
          `[Embeddings] Progress: ${booksNow}/${totalBooks} books | ${embeddedNow.toLocaleString()}/${totalPassages.toLocaleString()} passages (${pct}%) | ${rate.toLocaleString()}/min | ETA ~${etaText} | active: ${snap.currentNovelId || 'starting'}${skippedPart}`,
        );
      }, 30_000);
      heartbeatTimer.unref?.();

      // For bulk backfills (>5,000 remaining passages), drop the HNSW index first so
      // Neon UPDATEs don't incrementally rewrite the HNSW graph on every 100-row batch.
      if (deferHnswIndex && remaining > 5000) {
        try {
          const dropRes = await dropPassageEmbeddingHnswIndex();
          hnswIndexDeferred = true;
          lastEmbeddingJob.hnswIndexDeferred = true;
          if (dropRes.dropped) {
            console.log(
              `[Embeddings] Deferred HNSW vector index during bulk backfill (${remaining.toLocaleString()} passages remaining).`,
            );
          }
        } catch (err) {
          console.warn('[Embeddings] Could not drop HNSW index before backfill:', err);
        }
      }

      let targetNovelIds: string[];
      if (options?.novelIds && options.novelIds.length > 0) {
        targetNovelIds = options.novelIds.slice(0, maxBooks);
      } else {
        const res = await queryWithTimeoutRetry<{ novel_id: string }>(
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
              batchDelayMs,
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
              msg.includes('API_KEY_INVALID') ||
              msg.includes('project size limit')
            ) {
              stopRequested = true;
            }
          }
          options?.onProgress?.(getEmbeddingJobSnapshot());
        }
      };

      const workerCount = Math.min(concurrency, Math.max(1, targetNovelIds.length));
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      // Once all passages are embedded, automatically rebuild the HNSW vector index once
      if (!stopRequested) {
        const postCoverage = await getEmbeddingCoverage({ bypassCache: true });
        if (
          postCoverage.totalPassages > 0 &&
          postCoverage.embeddedPassages >= postCoverage.totalPassages
        ) {
          const hasIdx = await hasPassageEmbeddingHnswIndex();
          if (!hasIdx) {
            lastEmbeddingJob.rebuildingHnswIndex = true;
            lastEmbeddingJob.currentNovelId = '__rebuilding_hnsw_index__';
            options?.onProgress?.(getEmbeddingJobSnapshot());
            console.log('[Embeddings] All passages embedded. Rebuilding HNSW vector index...');
            const rebuildRes = await rebuildPassageEmbeddingHnswIndex();
            hnswIndexDeferred = false;
            lastEmbeddingJob.hnswIndexDeferred = false;
            lastEmbeddingJob.rebuildingHnswIndex = false;
            console.log(
              `[Embeddings] HNSW vector index rebuilt in ${(rebuildRes.durationMs / 1000).toFixed(1)}s.`,
            );
          } else {
            hnswIndexDeferred = false;
            lastEmbeddingJob.hnswIndexDeferred = false;
          }
        }
      }
    } finally {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      lastEmbeddingJob.running = false;
      lastEmbeddingJob.rebuildingHnswIndex = false;
      lastEmbeddingJob.currentNovelId = null;
      lastEmbeddingJob.finishedAt = new Date().toISOString();
      const finalSnap = getEmbeddingJobSnapshot();
      const skippedSuffix =
        finalSnap.failedBatches > 0 ? ` (${finalSnap.failedBatches} skipped batches)` : '';
      console.log(
        `[Embeddings] Backfill ${stopRequested ? 'stopped' : 'finished'}: +${finalSnap.booksProcessed} books, +${finalSnap.passagesEmbedded.toLocaleString()} passages this run${skippedSuffix}.`,
      );
      options?.onProgress?.(finalSnap);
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

export interface SemanticQuoteMatch {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  matchedText: string;
  similarity: number;
  version: string;
}

function parseHintChapterNumber(hint?: string): number | null {
  if (!hint) return null;
  const arabic = hint.match(
    /\b(?:chapter|ch\.?|book|part|letter|act|canto|section)\s*(\d{1,3})\b/i,
  );
  if (arabic) {
    const n = Number.parseInt(arabic[1], 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  const romanMatch = hint.match(
    /\b(?:chapter|ch\.?|book|part|letter|act|canto)\s+([IVXLCDM]{1,8})\b/i,
  );
  if (romanMatch) {
    const upper = romanMatch[1].toUpperCase();
    const map: Record<string, number> = {
      I: 1,
      V: 5,
      X: 10,
      L: 50,
      C: 100,
      D: 500,
      M: 1000,
    };
    let total = 0;
    for (let i = 0; i < upper.length; i++) {
      const curr = map[upper[i]] || 0;
      const next = map[upper[i + 1]] || 0;
      total += curr < next ? -curr : curr;
    }
    if (total > 0 && total < 500) return total;
  }
  return null;
}

/**
 * Semantically matches discovered book quotes against pre-indexed Cloud SQL
 * passage embeddings (`book_passages.embedding`) for a single novel.
 * Returns an empty map cleanly when SQL/embeddings are unavailable for the book.
 */
export async function matchQuotesByEmbeddings(params: {
  novelId: string;
  version?: 'abridged' | 'unabridged';
  quotes: Array<{ id: string; quote: string; chapterHint?: string }>;
  minSimilarity?: number;
}): Promise<Record<string, SemanticQuoteMatch>> {
  const { novelId, version, quotes } = params;
  const minSimilarity = Math.min(0.95, Math.max(0.5, params.minSimilarity ?? 0.68));

  if (
    !isSqlConfigured() ||
    !isGeminiSemanticConfigured() ||
    !novelId ||
    quotes.length === 0
  ) {
    return {};
  }

  const safeQuotes = quotes
    .filter((q) => q && typeof q.id === 'string' && typeof q.quote === 'string' && q.quote.trim().length >= 6)
    .slice(0, 20);
  if (safeQuotes.length === 0) return {};

  // Fast pre-check: verify this novel actually has indexed embeddings before calling Gemini
  let effectiveVersion: string | null = version || null;
  try {
    if (effectiveVersion) {
      const checkRes = await queryWithRetry<{ cnt: number }>(
        `
        SELECT COUNT(*)::int AS cnt
        FROM book_passages
        WHERE novel_id = $1 AND version = $2 AND embedding IS NOT NULL
        `,
        [novelId, effectiveVersion],
      );
      if ((checkRes.rows[0]?.cnt ?? 0) === 0) {
        effectiveVersion = null;
      }
    }

    if (!effectiveVersion) {
      const anyRes = await queryWithRetry<{ cnt: number }>(
        `
        SELECT COUNT(*)::int AS cnt
        FROM book_passages
        WHERE novel_id = $1 AND embedding IS NOT NULL
        `,
        [novelId],
      );
      if ((anyRes.rows[0]?.cnt ?? 0) === 0) {
        return {};
      }
    }
  } catch (err) {
    console.warn(`[Embeddings] Skipping highlight embedding pre-check for ${novelId}:`, err);
    return {};
  }

  // Embed all candidate quotes in one batched Gemini call
  let vectors: number[][];
  try {
    vectors = await embedTextsBatch(
      safeQuotes.map((q) => q.quote.trim().slice(0, 1800)),
      'RETRIEVAL_QUERY',
    );
  } catch (err) {
    console.warn(`[Embeddings] Failed to embed highlight quotes for ${novelId}:`, err);
    return {};
  }

  const matches: Record<string, SemanticQuoteMatch> = {};
  const client = await connectWithRetry();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL hnsw.ef_search = 64');

    for (let i = 0; i < safeQuotes.length; i++) {
      const item = safeQuotes[i];
      const vec = vectors[i];
      if (!vec) continue;

      const vectorLiteral = formatHalfvecLiteral(vec);
      const queryParams: Array<string> = effectiveVersion
        ? [vectorLiteral, novelId, effectiveVersion]
        : [vectorLiteral, novelId];
      const versionFilter = effectiveVersion ? 'AND bp.version = $3' : '';

      const res = await client.query<{
        version: string;
        chapter_index: number;
        chapter_number: number | null;
        chapter_title: string | null;
        scene_index: number;
        scene_title: string | null;
        dialogue_index: number;
        text: string;
        similarity: number;
      }>(
        `
        SELECT
          bp.version,
          bp.chapter_index,
          bp.chapter_number,
          bp.chapter_title,
          bp.scene_index,
          bp.scene_title,
          bp.dialogue_index,
          bp.text,
          (1.0 - (bp.embedding <=> $1::halfvec(768))) AS similarity
        FROM book_passages bp
        WHERE bp.novel_id = $2
          ${versionFilter}
          AND bp.embedding IS NOT NULL
        ORDER BY bp.embedding <=> $1::halfvec(768) ASC
        LIMIT 3
        `,
        queryParams,
      );

      if (res.rows.length === 0) continue;

      const hintedChapterNum = parseHintChapterNumber(item.chapterHint);
      let bestRow = res.rows[0];
      let bestAdjustedScore = Number(bestRow.similarity || 0);

      for (const row of res.rows) {
        const rawSim = Number(row.similarity || 0);
        if (!Number.isFinite(rawSim) || rawSim < minSimilarity) continue;
        const rowChNum =
          typeof row.chapter_number === 'number'
            ? row.chapter_number
            : Number(row.chapter_index) + 1;
        const chapterBonus =
          hintedChapterNum !== null && rowChNum === hintedChapterNum ? 0.025 : 0;
        const adjusted = rawSim + chapterBonus;
        if (adjusted > bestAdjustedScore || Number(bestRow.similarity || 0) < minSimilarity) {
          bestAdjustedScore = adjusted;
          bestRow = row;
        }
      }

      const finalSim = Number(bestRow.similarity || 0);
      if (!Number.isFinite(finalSim) || finalSim < minSimilarity) continue;

      matches[item.id] = {
        chapterIndex: Math.max(0, Number(bestRow.chapter_index) || 0),
        sceneIndex: Math.max(0, Number(bestRow.scene_index) || 0),
        dialogueIndex: Math.max(0, Number(bestRow.dialogue_index) || 0),
        chapterTitle: String(bestRow.chapter_title || `Chapter ${(Number(bestRow.chapter_index) || 0) + 1}`).slice(0, 190),
        sceneTitle: String(bestRow.scene_title || `Scene ${(Number(bestRow.scene_index) || 0) + 1}`).slice(0, 190),
        matchedText: String(bestRow.text || '').trim().slice(0, 1800),
        similarity: Math.round(finalSim * 1000) / 1000,
        version: String(bestRow.version || effectiveVersion || 'unabridged'),
      };
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.warn(`[Embeddings] Semantic quote matching failed for ${novelId}:`, err);
    return {};
  } finally {
    client.release();
  }

  return matches;
}

/**
 * Retrieves top-K stored book passages per quote from Cloud SQL embeddings
 * (`book_passages.embedding`) so a validation/snapping pass can verify quotes
 * directly against the book's actual stored text.
 */
export async function retrieveCandidatePassagesByEmbeddings(params: {
  novelId: string;
  version?: 'abridged' | 'unabridged';
  quotes: Array<{ id: string; quote: string; chapterHint?: string }>;
  topK?: number;
  minSimilarity?: number;
}): Promise<Record<string, SemanticQuoteMatch[]>> {
  const { novelId, version, quotes } = params;
  const topK = Math.min(8, Math.max(1, Math.round(params.topK ?? 4)));
  const minSimilarity = Math.min(0.95, Math.max(0.45, params.minSimilarity ?? 0.56));

  if (
    !isSqlConfigured() ||
    !isGeminiSemanticConfigured() ||
    !novelId ||
    quotes.length === 0
  ) {
    return {};
  }

  const safeQuotes = quotes
    .filter((q) => q && typeof q.id === 'string' && typeof q.quote === 'string' && q.quote.trim().length >= 6)
    .slice(0, 24);
  if (safeQuotes.length === 0) return {};

  let effectiveVersion: string | null = version || null;
  try {
    if (effectiveVersion) {
      const checkRes = await queryWithRetry<{ cnt: number }>(
        `
        SELECT COUNT(*)::int AS cnt
        FROM book_passages
        WHERE novel_id = $1 AND version = $2 AND embedding IS NOT NULL
        `,
        [novelId, effectiveVersion],
      );
      if ((checkRes.rows[0]?.cnt ?? 0) === 0) {
        effectiveVersion = null;
      }
    }

    if (!effectiveVersion) {
      const anyRes = await queryWithRetry<{ cnt: number }>(
        `
        SELECT COUNT(*)::int AS cnt
        FROM book_passages
        WHERE novel_id = $1 AND embedding IS NOT NULL
        `,
        [novelId],
      );
      if ((anyRes.rows[0]?.cnt ?? 0) === 0) {
        return {};
      }
    }
  } catch (err) {
    console.warn(`[Embeddings] Skipping candidate passage pre-check for ${novelId}:`, err);
    return {};
  }

  let vectors: number[][];
  try {
    vectors = await embedTextsBatch(
      safeQuotes.map((q) => q.quote.trim().slice(0, 1800)),
      'RETRIEVAL_QUERY',
    );
  } catch (err) {
    console.warn(`[Embeddings] Failed to embed quotes for candidate retrieval (${novelId}):`, err);
    return {};
  }

  const results: Record<string, SemanticQuoteMatch[]> = {};
  const client = await connectWithRetry();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL hnsw.ef_search = 64');

    for (let i = 0; i < safeQuotes.length; i++) {
      const item = safeQuotes[i];
      const vec = vectors[i];
      if (!vec) continue;

      const vectorLiteral = formatHalfvecLiteral(vec);
      const queryParams: Array<string | number> = effectiveVersion
        ? [vectorLiteral, novelId, effectiveVersion, topK]
        : [vectorLiteral, novelId, topK];
      const versionFilter = effectiveVersion ? 'AND bp.version = $3' : '';
      const limitParam = effectiveVersion ? '$4' : '$3';

      const res = await client.query<{
        version: string;
        chapter_index: number;
        chapter_number: number | null;
        chapter_title: string | null;
        scene_index: number;
        scene_title: string | null;
        dialogue_index: number;
        text: string;
        similarity: number;
      }>(
        `
        SELECT
          bp.version,
          bp.chapter_index,
          bp.chapter_number,
          bp.chapter_title,
          bp.scene_index,
          bp.scene_title,
          bp.dialogue_index,
          bp.text,
          (1.0 - (bp.embedding <=> $1::halfvec(768))) AS similarity
        FROM book_passages bp
        WHERE bp.novel_id = $2
          ${versionFilter}
          AND bp.embedding IS NOT NULL
        ORDER BY bp.embedding <=> $1::halfvec(768) ASC
        LIMIT ${limitParam}
        `,
        queryParams,
      );

      const candidates: SemanticQuoteMatch[] = [];
      for (const row of res.rows) {
        const sim = Number(row.similarity || 0);
        if (!Number.isFinite(sim) || sim < minSimilarity) continue;
        candidates.push({
          chapterIndex: Math.max(0, Number(row.chapter_index) || 0),
          sceneIndex: Math.max(0, Number(row.scene_index) || 0),
          dialogueIndex: Math.max(0, Number(row.dialogue_index) || 0),
          chapterTitle: String(row.chapter_title || `Chapter ${(Number(row.chapter_index) || 0) + 1}`).slice(0, 190),
          sceneTitle: String(row.scene_title || `Scene ${(Number(row.scene_index) || 0) + 1}`).slice(0, 190),
          matchedText: String(row.text || '').trim().slice(0, 1800),
          similarity: Math.round(sim * 1000) / 1000,
          version: String(row.version || effectiveVersion || 'unabridged'),
        });
      }

      if (candidates.length > 0) {
        results[item.id] = candidates;
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.warn(`[Embeddings] Candidate passage retrieval failed for ${novelId}:`, err);
    return {};
  } finally {
    client.release();
  }

  return results;
}


