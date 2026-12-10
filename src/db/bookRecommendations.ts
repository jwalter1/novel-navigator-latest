import { isSqlConfigured, pool, queryWithRetry } from './index.ts';
import {
  embedTextsBatch,
  formatHalfvecLiteral,
  isGeminiSemanticConfigured,
} from './semanticSearch.ts';
import { NOVELS_METADATA } from '../data/novels/metadata.ts';
import { NOVEL_SHORT_OVERVIEWS } from '../data/novelShortOverviews.ts';
import type { NovelMetadata } from '../types.ts';

export interface SemanticRelatedCandidate {
  novelId: string;
  profileSimilarity: number | null;
  proseSimilarity: number | null;
  combinedSimilarity: number;
}

export interface BookEmbeddingStats {
  totalBooks: number;
  withPassageCentroid: number;
  withProfileEmbedding: number;
  withBoth: number;
}

export interface BookEmbeddingGenerationResult {
  requested: number;
  centroidsComputed: number;
  profilesEmbedded: number;
  stats: BookEmbeddingStats;
}

let metadataByIdCache = new Map<string, NovelMetadata>();
let metadataByIdCacheSize = -1;

function getStaticNovelMeta(novelId: string): NovelMetadata | undefined {
  if (metadataByIdCacheSize !== NOVELS_METADATA.length) {
    metadataByIdCache = new Map<string, NovelMetadata>(
      NOVELS_METADATA.map((meta) => [meta.id, meta]),
    );
    metadataByIdCacheSize = NOVELS_METADATA.length;
  }
  return metadataByIdCache.get(novelId);
}

const RELATED_CACHE_TTL_MS = 15 * 60 * 1000;
const RELATED_CACHE_MAX = 300;
const relatedBooksCache = new Map<
  string,
  { ts: number; matches: SemanticRelatedCandidate[] }
>();

export function invalidateBookRecommendationsCache(novelId?: string): void {
  if (novelId) {
    relatedBooksCache.delete(novelId);
    // Any book's neighbors could now include this updated novel, so clear map cleanly
  }
  relatedBooksCache.clear();
}

export async function ensureBookEmbeddingColumns(): Promise<void> {
  if (!isSqlConfigured()) return;
  await pool.query(
    `ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS passage_centroid halfvec(768)`,
  );
  await pool.query(
    `ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS profile_embedding halfvec(768)`,
  );
}

export async function getBookEmbeddingStats(): Promise<BookEmbeddingStats> {
  if (!isSqlConfigured()) {
    return {
      totalBooks: 0,
      withPassageCentroid: 0,
      withProfileEmbedding: 0,
      withBoth: 0,
    };
  }
  const res = await queryWithRetry<{
    total_books: string;
    with_centroid: string;
    with_profile: string;
    with_both: string;
  }>(`
    SELECT
      COUNT(*)::text AS total_books,
      COUNT(*) FILTER (WHERE passage_centroid IS NOT NULL)::text AS with_centroid,
      COUNT(*) FILTER (WHERE profile_embedding IS NOT NULL)::text AS with_profile,
      COUNT(*) FILTER (WHERE passage_centroid IS NOT NULL AND profile_embedding IS NOT NULL)::text AS with_both
    FROM indexed_books
  `);
  const row = res.rows[0];
  return {
    totalBooks: Number(row?.total_books || 0),
    withPassageCentroid: Number(row?.with_centroid || 0),
    withProfileEmbedding: Number(row?.with_profile || 0),
    withBoth: Number(row?.with_both || 0),
  };
}

/**
 * Part 1: Computes the mean passage vector (passage_centroid) directly in PostgreSQL
 * from existing book_passages.embedding rows ($0 additional API calls).
 */
export async function computePassageCentroids(options?: {
  novelIds?: string[];
  force?: boolean;
}): Promise<number> {
  if (!isSqlConfigured()) return 0;

  let targetIds: string[];
  if (options?.novelIds && options.novelIds.length > 0) {
    targetIds = options.novelIds;
  } else {
    const whereClause = options?.force
      ? `WHERE embedded_passage_count > 0`
      : `WHERE embedded_passage_count > 0 AND passage_centroid IS NULL`;
    const res = await queryWithRetry<{ novel_id: string }>(
      `SELECT novel_id FROM indexed_books ${whereClause} ORDER BY novel_id ASC`,
    );
    targetIds = res.rows.map((r) => r.novel_id);
  }

  if (targetIds.length === 0) return 0;

  let updated = 0;
  // Process in small chunks of 10 books so each SQL aggregate finishes well within statement_timeout
  const CHUNK_SIZE = 10;
  for (let i = 0; i < targetIds.length; i += CHUNK_SIZE) {
    const chunk = targetIds.slice(i, i + CHUNK_SIZE);
    const res = await queryWithRetry<{ novel_id: string }>(
      `
      UPDATE indexed_books ib
      SET passage_centroid = sub.centroid
      FROM (
        SELECT
          novel_id,
          AVG(embedding::vector)::halfvec(768) AS centroid
        FROM book_passages
        WHERE novel_id = ANY($1::text[])
          AND embedding IS NOT NULL
        GROUP BY novel_id
      ) sub
      WHERE ib.novel_id = sub.novel_id
      RETURNING ib.novel_id
      `,
      [chunk],
    );
    updated += res.rowCount || res.rows.length;
  }

  if (updated > 0) {
    invalidateBookRecommendationsCache();
  }
  return updated;
}

interface BookProfileRecord {
  novel_id: string;
  title: string;
  author: string;
  year: string;
  chapter_titles: string[];
  character_summaries: string[];
}

function toStringList(value?: string | string[]): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v) => v.trim())
    .filter(Boolean);
}

function buildBookProfileDossier(
  rec: BookProfileRecord,
  overrideMeta?: Partial<NovelMetadata>,
): string {
  const staticMeta = getStaticNovelMeta(rec.novel_id);
  const title = overrideMeta?.title || staticMeta?.title || rec.title;
  const author = overrideMeta?.author || staticMeta?.author || rec.author;
  const year = overrideMeta?.year || staticMeta?.year || rec.year;
  const genres = toStringList(overrideMeta?.genre ?? staticMeta?.genre);
  const moods = toStringList(overrideMeta?.mood ?? staticMeta?.mood);
  const shortOverview = NOVEL_SHORT_OVERVIEWS[rec.novel_id] || '';
  const description = (overrideMeta?.description || staticMeta?.description || '').trim();

  const lines: string[] = [];
  lines.push(`Title: ${title}`);
  lines.push(`Author: ${author}${year ? ` (${year})` : ''}`);
  if (genres.length > 0) {
    lines.push(`Genres: ${genres.join(', ')}`);
  }
  if (moods.length > 0) {
    lines.push(`Mood & Tone: ${moods.join(', ')}`);
  }
  if (shortOverview) {
    lines.push(`Premise: ${shortOverview}`);
  }
  if (description && description !== shortOverview) {
    lines.push(`Synopsis: ${description.slice(0, 700)}`);
  }
  if (rec.chapter_titles.length > 0) {
    lines.push(`Key Chapters & Arc: ${rec.chapter_titles.slice(0, 18).join(' | ')}`);
  }
  if (rec.character_summaries.length > 0) {
    lines.push(`Principal Characters:\n${rec.character_summaries.slice(0, 8).join('\n')}`);
  }

  return lines.join('\n').slice(0, 3200);
}

/**
 * Part 2: Generates rich book-profile embeddings via gemini-embedding-2 (SEMANTIC_SIMILARITY)
 * combining metadata, synopsis, chapter arc, and main character profiles.
 */
export async function generateBookProfileEmbeddings(options?: {
  novelIds?: string[];
  force?: boolean;
  metadataOverrides?: Record<string, Partial<NovelMetadata>>;
}): Promise<number> {
  if (!isSqlConfigured() || !isGeminiSemanticConfigured()) return 0;

  let targetIds: string[];
  if (options?.novelIds && options.novelIds.length > 0) {
    targetIds = options.novelIds;
  } else {
    const whereClause = options?.force ? '' : 'WHERE profile_embedding IS NULL';
    const res = await queryWithRetry<{ novel_id: string }>(
      `SELECT novel_id FROM indexed_books ${whereClause} ORDER BY novel_id ASC`,
    );
    targetIds = res.rows.map((r) => r.novel_id);
  }

  if (targetIds.length === 0) return 0;

  let embeddedCount = 0;
  const BATCH_SIZE = 50;

  for (let i = 0; i < targetIds.length; i += BATCH_SIZE) {
    const batchIds = targetIds.slice(i, i + BATCH_SIZE);

    const [booksRes, chaptersRes, charsRes] = await Promise.all([
      queryWithRetry<{ novel_id: string; title: string; author: string; year: string }>(
        `
        SELECT novel_id, title, author, year
        FROM indexed_books
        WHERE novel_id = ANY($1::text[])
        ORDER BY novel_id ASC
        `,
        [batchIds],
      ),
      queryWithRetry<{ novel_id: string; title: string; chapter_index: number }>(
        `
        SELECT novel_id, title, chapter_index
        FROM (
          SELECT
            novel_id,
            title,
            chapter_index,
            ROW_NUMBER() OVER (PARTITION BY novel_id ORDER BY chapter_index ASC) AS rn
          FROM book_sections
          WHERE novel_id = ANY($1::text[]) AND kind = 'chapter'
        ) ranked
        WHERE rn <= 18
        ORDER BY novel_id ASC, chapter_index ASC
        `,
        [batchIds],
      ),
      queryWithRetry<{
        novel_id: string;
        name: string;
        description: string;
        personality: string;
        significance: string;
      }>(
        `
        SELECT novel_id, name, description, personality, significance
        FROM (
          SELECT
            novel_id,
            name,
            description,
            personality,
            significance,
            ROW_NUMBER() OVER (PARTITION BY novel_id ORDER BY is_main DESC, id ASC) AS rn
          FROM book_characters
          WHERE novel_id = ANY($1::text[])
        ) ranked
        WHERE rn <= 8
        ORDER BY novel_id ASC, rn ASC
        `,
        [batchIds],
      ),
    ]);

    const chaptersByBook = new Map<string, string[]>();
    for (const row of chaptersRes.rows) {
      const list = chaptersByBook.get(row.novel_id) || [];
      if (row.title && row.title.trim()) list.push(row.title.trim());
      chaptersByBook.set(row.novel_id, list);
    }

    const charsByBook = new Map<string, string[]>();
    for (const row of charsRes.rows) {
      const list = charsByBook.get(row.novel_id) || [];
      const parts = [
        row.description?.trim().slice(0, 140),
        row.personality?.trim().slice(0, 80),
        row.significance?.trim().slice(0, 90),
      ].filter(Boolean);
      if (row.name) {
        list.push(`- ${row.name}${parts.length > 0 ? `: ${parts.join(' ')}` : ''}`);
      }
      charsByBook.set(row.novel_id, list);
    }

    const records: BookProfileRecord[] = booksRes.rows.map((b) => ({
      novel_id: b.novel_id,
      title: b.title,
      author: b.author,
      year: b.year,
      chapter_titles: chaptersByBook.get(b.novel_id) || [],
      character_summaries: charsByBook.get(b.novel_id) || [],
    }));

    if (records.length === 0) continue;

    const dossiers = records.map((rec) =>
      buildBookProfileDossier(rec, options?.metadataOverrides?.[rec.novel_id]),
    );
    const vectors = await embedTextsBatch(dossiers, 'SEMANTIC_SIMILARITY');

    const ids: string[] = new Array(records.length);
    const literals: string[] = new Array(records.length);
    for (let j = 0; j < records.length; j++) {
      ids[j] = records[j].novel_id;
      literals[j] = formatHalfvecLiteral(vectors[j]);
    }

    await queryWithRetry(
      `
      UPDATE indexed_books AS ib
      SET profile_embedding = v.emb::halfvec(768)
      FROM (
        SELECT unnest($1::text[]) AS novel_id, unnest($2::text[]) AS emb
      ) AS v
      WHERE ib.novel_id = v.novel_id
      `,
      [ids, literals],
    );

    embeddedCount += records.length;
  }

  if (embeddedCount > 0) {
    invalidateBookRecommendationsCache();
  }
  return embeddedCount;
}

/**
 * Generates BOTH parts of the two-part book fingerprint (passage_centroid + profile_embedding)
 * for one novel or the entire catalog.
 */
export async function generateTwoPartBookEmbeddings(options?: {
  novelIds?: string[];
  force?: boolean;
  metadataOverrides?: Record<string, Partial<NovelMetadata>>;
}): Promise<BookEmbeddingGenerationResult> {
  await ensureBookEmbeddingColumns();
  const centroidsComputed = await computePassageCentroids({
    novelIds: options?.novelIds,
    force: options?.force,
  });
  const profilesEmbedded = await generateBookProfileEmbeddings({
    novelIds: options?.novelIds,
    force: options?.force,
    metadataOverrides: options?.metadataOverrides,
  });
  const stats = await getBookEmbeddingStats();
  return {
    requested: options?.novelIds?.length ?? stats.totalBooks,
    centroidsComputed,
    profilesEmbedded,
    stats,
  };
}

/**
 * Queries Neon for top semantic book neighbors using the blended two-part fingerprint:
 *   - 60% profile_embedding similarity (plot, themes, archetypes, literary movement)
 *   - 40% passage_centroid similarity (actual prose voice, imagery, dialogue rhythm)
 */
export async function getSemanticRelatedBooks(
  novelId: string,
  limit = 24,
): Promise<SemanticRelatedCandidate[]> {
  if (!isSqlConfigured()) return [];
  const cleanId = novelId.trim();
  if (!/^[a-z0-9-]+$/i.test(cleanId)) return [];

  const cappedLimit = Math.min(Math.max(Number(limit) || 24, 1), 60);
  const cacheKey = `${cleanId}::${cappedLimit}`;
  const cached = relatedBooksCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < RELATED_CACHE_TTL_MS) {
    return cached.matches;
  }

  try {
    const res = await queryWithRetry<{
      novel_id: string;
      profile_sim: number | null;
      prose_sim: number | null;
      combined_sim: number;
    }>(
      `
      WITH target AS (
        SELECT novel_id, profile_embedding, passage_centroid
        FROM indexed_books
        WHERE novel_id = $1
          AND (profile_embedding IS NOT NULL OR passage_centroid IS NOT NULL)
      ),
      scored AS (
        SELECT
          ib.novel_id,
          CASE
            WHEN t.profile_embedding IS NOT NULL AND ib.profile_embedding IS NOT NULL
            THEN (1.0 - (ib.profile_embedding <=> t.profile_embedding))
            ELSE NULL
          END AS profile_sim,
          CASE
            WHEN t.passage_centroid IS NOT NULL AND ib.passage_centroid IS NOT NULL
            THEN (1.0 - (ib.passage_centroid <=> t.passage_centroid))
            ELSE NULL
          END AS prose_sim
        FROM indexed_books ib
        CROSS JOIN target t
        WHERE ib.novel_id <> t.novel_id
          AND (
            (t.profile_embedding IS NOT NULL AND ib.profile_embedding IS NOT NULL)
            OR (t.passage_centroid IS NOT NULL AND ib.passage_centroid IS NOT NULL)
          )
      )
      SELECT
        novel_id,
        profile_sim,
        prose_sim,
        CASE
          WHEN profile_sim IS NOT NULL AND prose_sim IS NOT NULL
            THEN (profile_sim * 0.60 + prose_sim * 0.40)
          WHEN profile_sim IS NOT NULL
            THEN profile_sim
          ELSE prose_sim
        END AS combined_sim
      FROM scored
      ORDER BY combined_sim DESC
      LIMIT $2
      `,
      [cleanId, cappedLimit],
    );

    const matches: SemanticRelatedCandidate[] = res.rows.map((r) => ({
      novelId: String(r.novel_id),
      profileSimilarity:
        r.profile_sim !== null && Number.isFinite(Number(r.profile_sim))
          ? Number(Number(r.profile_sim).toFixed(4))
          : null,
      proseSimilarity:
        r.prose_sim !== null && Number.isFinite(Number(r.prose_sim))
          ? Number(Number(r.prose_sim).toFixed(4))
          : null,
      combinedSimilarity: Number(Number(r.combined_sim || 0).toFixed(4)),
    }));

    relatedBooksCache.set(cacheKey, { ts: Date.now(), matches });
    if (relatedBooksCache.size > RELATED_CACHE_MAX) {
      const oldest = relatedBooksCache.keys().next().value;
      if (oldest !== undefined) relatedBooksCache.delete(oldest);
    }

    return matches;
  } catch (err) {
    // Gracefully return empty if columns haven't been bootstrapped yet
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('passage_centroid') && !msg.includes('profile_embedding')) {
      console.warn(`[BookRecommendations] Semantic lookup failed for ${cleanId}:`, msg);
    }
    return [];
  }
}
