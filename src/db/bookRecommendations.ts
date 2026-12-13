import { GoogleGenAI, Type } from '@google/genai';
import { isSqlConfigured, pool, queryWithRetry } from './index.ts';
import {
  embedTextsBatch,
  formatHalfvecLiteral,
  isGeminiSemanticConfigured,
} from './semanticSearch.ts';
import { NOVELS_METADATA } from '../data/novels/metadata.ts';
import { NOVEL_SHORT_OVERVIEWS } from '../data/novelShortOverviews.ts';
import type { NovelMetadata } from '../types.ts';
import {
  instrumentGenAI,
  withApiCostContext,
} from '../../server/apiCostTracker.ts';

const THEMATIC_PROFILE_MODEL = 'gemini-4-hydrogen';

let cachedThematicClient: GoogleGenAI | null = null;
let cachedThematicKey = '';

function getThematicGeminiClient(): GoogleGenAI | null {
  const apiKey = (
    process.env.CUSTOM_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
  if (!apiKey) return null;
  if (!cachedThematicClient || cachedThematicKey !== apiKey) {
    cachedThematicKey = apiKey;
    cachedThematicClient = instrumentGenAI(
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
  return cachedThematicClient;
}

export interface SemanticRelatedCandidate {
  novelId: string;
  thematicSimilarity: number | null;
  profileSimilarity: number | null;
  proseSimilarity: number | null;
  combinedSimilarity: number;
}

export interface BookEmbeddingStats {
  totalBooks: number;
  withPassageCentroid: number;
  withProfileEmbedding: number;
  withThematicEmbedding: number;
  withBoth: number;
  withAllThree: number;
}

export interface BookEmbeddingGenerationResult {
  requested: number;
  centroidsComputed: number;
  profilesEmbedded: number;
  thematicsEmbedded: number;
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
  await pool.query(
    `ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS thematic_profile_text TEXT`,
  );
  await pool.query(
    `ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS thematic_embedding halfvec(768)`,
  );
}

export async function getBookEmbeddingStats(): Promise<BookEmbeddingStats> {
  if (!isSqlConfigured()) {
    return {
      totalBooks: 0,
      withPassageCentroid: 0,
      withProfileEmbedding: 0,
      withThematicEmbedding: 0,
      withBoth: 0,
      withAllThree: 0,
    };
  }
  try {
    const res = await queryWithRetry<{
      total_books: string;
      with_centroid: string;
      with_profile: string;
      with_thematic: string;
      with_both: string;
      with_all_three: string;
    }>(`
      SELECT
        COUNT(*)::text AS total_books,
        COUNT(*) FILTER (WHERE passage_centroid IS NOT NULL)::text AS with_centroid,
        COUNT(*) FILTER (WHERE profile_embedding IS NOT NULL)::text AS with_profile,
        COUNT(*) FILTER (WHERE thematic_embedding IS NOT NULL)::text AS with_thematic,
        COUNT(*) FILTER (WHERE passage_centroid IS NOT NULL AND profile_embedding IS NOT NULL)::text AS with_both,
        COUNT(*) FILTER (
          WHERE passage_centroid IS NOT NULL
            AND profile_embedding IS NOT NULL
            AND thematic_embedding IS NOT NULL
        )::text AS with_all_three
      FROM indexed_books
    `);
    const row = res.rows[0];
    return {
      totalBooks: Number(row?.total_books || 0),
      withPassageCentroid: Number(row?.with_centroid || 0),
      withProfileEmbedding: Number(row?.with_profile || 0),
      withThematicEmbedding: Number(row?.with_thematic || 0),
      withBoth: Number(row?.with_both || 0),
      withAllThree: Number(row?.with_all_three || 0),
    };
  } catch {
    // Fallback if thematic_embedding column hasn't been added yet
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
      withThematicEmbedding: 0,
      withBoth: Number(row?.with_both || 0),
      withAllThree: 0,
    };
  }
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
  thematic_profile_text: string | null;
  chapter_titles: string[];
  character_summaries: string[];
}

function toStringList(value?: string | string[]): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v) => v.trim())
    .filter(Boolean);
}

async function loadBookProfileRecords(batchIds: string[]): Promise<BookProfileRecord[]> {
  const [booksRes, chaptersRes, charsRes] = await Promise.all([
    queryWithRetry<{
      novel_id: string;
      title: string;
      author: string;
      year: string;
      thematic_profile_text: string | null;
    }>(
      `
      SELECT novel_id, title, author, year, thematic_profile_text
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

  return booksRes.rows.map((b) => ({
    novel_id: b.novel_id,
    title: b.title,
    author: b.author,
    year: b.year,
    thematic_profile_text: b.thematic_profile_text ?? null,
    chapter_titles: chaptersByBook.get(b.novel_id) || [],
    character_summaries: charsByBook.get(b.novel_id) || [],
  }));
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
    const records = await loadBookProfileRecords(batchIds);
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

const THEMATIC_PROFILE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    profiles: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          profile: { type: Type.STRING },
        },
        required: ['id', 'profile'],
      },
    },
  },
  required: ['profiles'],
};

function buildThematicPromptInput(
  rec: BookProfileRecord,
  overrideMeta?: Partial<NovelMetadata>,
): string {
  const staticMeta = getStaticNovelMeta(rec.novel_id);
  const title = overrideMeta?.title || staticMeta?.title || rec.title;
  const author = overrideMeta?.author || staticMeta?.author || rec.author;
  const genres = toStringList(overrideMeta?.genre ?? staticMeta?.genre);
  const moods = toStringList(overrideMeta?.mood ?? staticMeta?.mood);
  const shortOverview = NOVEL_SHORT_OVERVIEWS[rec.novel_id] || '';
  const description = (overrideMeta?.description || staticMeta?.description || '').trim();
  const charLines = rec.character_summaries.slice(0, 5).join(' ; ');

  const parts: string[] = [`ID: ${rec.novel_id}`, `Work: "${title}" by ${author}`];
  if (genres.length > 0) parts.push(`Genres: ${genres.join(', ')}`);
  if (moods.length > 0) parts.push(`Moods: ${moods.join(', ')}`);
  if (shortOverview) parts.push(`Premise: ${shortOverview}`);
  if (description && description !== shortOverview) {
    parts.push(`Synopsis: ${description.slice(0, 420)}`);
  }
  if (charLines) parts.push(`Characters: ${charLines.slice(0, 480)}`);
  return parts.join('\n');
}

async function synthesizeThematicProfilesBatch(
  records: BookProfileRecord[],
  metadataOverrides?: Record<string, Partial<NovelMetadata>>,
): Promise<Map<string, string>> {
  const client = getThematicGeminiClient();
  const results = new Map<string, string>();
  if (!client || records.length === 0) return results;

  const bookEntries = records
    .map((rec, idx) => `--- BOOK ${idx + 1} ---\n${buildThematicPromptInput(rec, metadataOverrides?.[rec.novel_id])}`)
    .join('\n\n');

  const prompt = `You are a comparative literature scholar creating culturally neutral thematic profiles for cross-cultural book recommendations.

For EACH book below, write a dense, insightful 85-115 word thematic and psychological profile paragraph.

STRICT ANONYMIZATION RULES (CRITICAL — NEVER VIOLATE):
1. NEVER include the book title, series name, author name, or translator name.
2. NEVER include character proper names — replace them with abstract roles (e.g., "an indecisive nobleman", "a pragmatic childhood friend", "an idealistic outsider", "a guilt-ridden student").
3. NEVER include nationalities, demonyms, ethnicities, or languages (FORBIDDEN: Russian, French, English, British, American, German, Japanese, Irish, Spanish, Italian, Greek, Victorian, Soviet, etc.).
4. NEVER include countries, cities, regions, rivers, landmarks, or named wars/movements (FORBIDDEN: Moscow, St. Petersburg, London, Paris, New England, Europe, India, 19th-century, World War, Industrial Revolution, Enlightenment, etc.).
5. NEVER include specific years, decades, or centuries.

REQUIRED CONTENT FOR EACH PROFILE:
- Core philosophical, existential, or moral questions explored (e.g., paralysis of will vs. restless ambition, alienation, self-deception, social conformity, obsession, grief, freedom, justice, power, disillusionment).
- The protagonist's psychological archetype, inner conflict, and emotional arc.
- Key interpersonal or social dynamics (e.g., dreamer contrasted with a disciplined pragmatist, romantic awakening thwarted by fear of change, class hypocrisy, institutional control).
- Literary mode and emotional tone (e.g., tender tragicomic satire, austere psychological realism, philosophical allegory, brooding gothic tension, lyrical coming-of-age).

Return valid JSON matching the schema with one entry per book, preserving the exact "id" value.

${bookEntries}`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await withApiCostContext(
        {
          module: 'Related Books',
          purpose: 'Generate Thematic Book Profiles',
          callType: 'text',
        },
        () =>
          client.models.generateContent({
            model: THEMATIC_PROFILE_MODEL,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: THEMATIC_PROFILE_RESPONSE_SCHEMA,
            },
          }),
      );
      const rawText = (response.text || '').trim();
      if (!rawText) throw new Error('Empty thematic profile response');
      const parsed = JSON.parse(rawText) as {
        profiles?: Array<{ id?: unknown; profile?: unknown }>;
      };
      const items = Array.isArray(parsed?.profiles) ? parsed.profiles : [];
      for (const item of items) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        const profile =
          typeof item?.profile === 'string'
            ? item.profile.replace(/\s+/g, ' ').trim()
            : '';
        if (id && profile.length >= 40) {
          results.set(id, profile.slice(0, 1400));
        }
      }
      if (results.size > 0) {
        return results;
      }
      throw new Error('Parsed zero valid thematic profiles');
    } catch (err) {
      lastErr = err;
      const delayMs = 1200 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  console.warn(
    `[BookRecommendations] Thematic profile batch failed after retries (${records.map((r) => r.novel_id).join(', ')}):`,
    lastErr instanceof Error ? lastErr.message : String(lastErr),
  );
  return results;
}

/**
 * Part 3: Generates culturally neutral, de-localized thematic & psychological profiles
 * (stripping origin, era, nationality, author, and proper names) and embeds them via
 * gemini-embedding-2 (SEMANTIC_SIMILARITY) so recommendations prioritize topic and
 * inner conflict across eras and cultures.
 */
export async function generateThematicBookEmbeddings(options?: {
  novelIds?: string[];
  force?: boolean;
  metadataOverrides?: Record<string, Partial<NovelMetadata>>;
}): Promise<number> {
  if (!isSqlConfigured() || !isGeminiSemanticConfigured()) return 0;

  let targetIds: string[];
  if (options?.novelIds && options.novelIds.length > 0) {
    targetIds = options.novelIds;
  } else {
    const whereClause = options?.force ? '' : 'WHERE thematic_embedding IS NULL';
    const res = await queryWithRetry<{ novel_id: string }>(
      `SELECT novel_id FROM indexed_books ${whereClause} ORDER BY novel_id ASC`,
    );
    targetIds = res.rows.map((r) => r.novel_id);
  }

  if (targetIds.length === 0) return 0;

  let embeddedCount = 0;
  const WAVE_SIZE = 72; // 6 parallel Gemini calls of 12 books per wave, then 1–2 embedding batches
  const LLM_BATCH_SIZE = 12;
  const EMBED_BATCH_SIZE = 48;

  for (let i = 0; i < targetIds.length; i += WAVE_SIZE) {
    const waveIds = targetIds.slice(i, i + WAVE_SIZE);
    const records = await loadBookProfileRecords(waveIds);
    if (records.length === 0) continue;

    const profileById = new Map<string, string>();
    const needSynthesis: BookProfileRecord[] = [];

    for (const rec of records) {
      const existing = rec.thematic_profile_text?.trim();
      if (!options?.force && existing && existing.length >= 40) {
        profileById.set(rec.novel_id, existing);
      } else {
        needSynthesis.push(rec);
      }
    }

    if (needSynthesis.length > 0) {
      const chunks: BookProfileRecord[][] = [];
      for (let c = 0; c < needSynthesis.length; c += LLM_BATCH_SIZE) {
        chunks.push(needSynthesis.slice(c, c + LLM_BATCH_SIZE));
      }
      const waveMaps = await Promise.all(
        chunks.map((chunk) =>
          synthesizeThematicProfilesBatch(chunk, options?.metadataOverrides),
        ),
      );
      for (const m of waveMaps) {
        for (const [id, text] of m.entries()) {
          profileById.set(id, text);
        }
      }

      // Single retry pass for any omitted items in this wave
      const stillMissing = needSynthesis.filter((r) => !profileById.has(r.novel_id));
      if (stillMissing.length > 0) {
        const retryMap = await synthesizeThematicProfilesBatch(
          stillMissing,
          options?.metadataOverrides,
        );
        for (const [id, text] of retryMap.entries()) {
          profileById.set(id, text);
        }
      }
    }

    const readyItems: Array<{ id: string; text: string }> = [];
    for (const rec of records) {
      const text = profileById.get(rec.novel_id);
      if (text) {
        readyItems.push({ id: rec.novel_id, text });
      }
    }

    for (let e = 0; e < readyItems.length; e += EMBED_BATCH_SIZE) {
      const slice = readyItems.slice(e, e + EMBED_BATCH_SIZE);
      const vectors = await embedTextsBatch(
        slice.map((item) => item.text),
        'SEMANTIC_SIMILARITY',
      );
      const ids: string[] = new Array(slice.length);
      const texts: string[] = new Array(slice.length);
      const literals: string[] = new Array(slice.length);
      for (let j = 0; j < slice.length; j++) {
        ids[j] = slice[j].id;
        texts[j] = slice[j].text;
        literals[j] = formatHalfvecLiteral(vectors[j]);
      }

      await queryWithRetry(
        `
        UPDATE indexed_books AS ib
        SET
          thematic_profile_text = v.profile_text,
          thematic_embedding = v.emb::halfvec(768)
        FROM (
          SELECT
            unnest($1::text[]) AS novel_id,
            unnest($2::text[]) AS profile_text,
            unnest($3::text[]) AS emb
        ) AS v
        WHERE ib.novel_id = v.novel_id
        `,
        [ids, texts, literals],
      );

      embeddedCount += slice.length;
    }

    console.log(
      `[BookRecommendations] Thematic embeddings progress: ${embeddedCount}/${targetIds.length}`,
    );
  }

  if (embeddedCount > 0) {
    invalidateBookRecommendationsCache();
  }
  return embeddedCount;
}

/**
 * Generates book recommendation fingerprints (passage_centroid + profile_embedding +
 * de-localized thematic_embedding) for one novel or the entire catalog.
 */
export async function generateTwoPartBookEmbeddings(options?: {
  novelIds?: string[];
  force?: boolean;
  onlyThematic?: boolean;
  skipThematic?: boolean;
  metadataOverrides?: Record<string, Partial<NovelMetadata>>;
}): Promise<BookEmbeddingGenerationResult> {
  await ensureBookEmbeddingColumns();
  const centroidsComputed = options?.onlyThematic
    ? 0
    : await computePassageCentroids({
        novelIds: options?.novelIds,
        force: options?.force,
      });
  const profilesEmbedded = options?.onlyThematic
    ? 0
    : await generateBookProfileEmbeddings({
        novelIds: options?.novelIds,
        force: options?.force,
        metadataOverrides: options?.metadataOverrides,
      });
  const thematicsEmbedded = options?.skipThematic
    ? 0
    : await generateThematicBookEmbeddings({
        novelIds: options?.novelIds,
        force: options?.force,
        metadataOverrides: options?.metadataOverrides,
      });
  const stats = await getBookEmbeddingStats();
  return {
    requested: options?.novelIds?.length ?? stats.totalBooks,
    centroidsComputed,
    profilesEmbedded,
    thematicsEmbedded,
    stats,
  };
}

function normalizeAuthorKey(author: string | null | undefined): string {
  const cleaned = String(author || '')
    .toLowerCase()
    .split(/\s*(?:&|,|\band\b)\s*/i)[0]
    ?.replace(/\./g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === 'various' || cleaned === 'anonymous' || cleaned === 'unknown') {
    return '';
  }
  return cleaned;
}

/**
 * Queries Cloud SQL for top semantic book neighbors using the topic-first three-part fingerprint:
 *   - 70% thematic_embedding similarity (de-localized themes, inner conflict, psychological archetypes)
 *   - 18% profile_embedding similarity (plot structure, genre/mood metadata)
 *   - 12% passage_centroid similarity (prose voice, imagery, dialogue rhythm)
 * Applies author diversity capping (max 2 books per author) so one author never monopolizes results.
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

  // Over-fetch so per-author diversity capping has a deep pool to draw from
  const fetchLimit = Math.min(120, cappedLimit * 3);

  try {
    const res = await queryWithRetry<{
      novel_id: string;
      author: string | null;
      thematic_sim: number | null;
      profile_sim: number | null;
      prose_sim: number | null;
      combined_sim: number;
    }>(
      `
      WITH target AS (
        SELECT novel_id, thematic_embedding, profile_embedding, passage_centroid
        FROM indexed_books
        WHERE novel_id = $1
          AND (
            thematic_embedding IS NOT NULL
            OR profile_embedding IS NOT NULL
            OR passage_centroid IS NOT NULL
          )
      ),
      scored AS (
        SELECT
          ib.novel_id,
          ib.author,
          CASE
            WHEN t.thematic_embedding IS NOT NULL AND ib.thematic_embedding IS NOT NULL
            THEN (1.0 - (ib.thematic_embedding <=> t.thematic_embedding))
            ELSE NULL
          END AS thematic_sim,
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
            (t.thematic_embedding IS NOT NULL AND ib.thematic_embedding IS NOT NULL)
            OR (t.profile_embedding IS NOT NULL AND ib.profile_embedding IS NOT NULL)
            OR (t.passage_centroid IS NOT NULL AND ib.passage_centroid IS NOT NULL)
          )
      )
      SELECT
        novel_id,
        author,
        thematic_sim,
        profile_sim,
        prose_sim,
        CASE
          WHEN thematic_sim IS NOT NULL AND profile_sim IS NOT NULL AND prose_sim IS NOT NULL
            THEN (thematic_sim * 0.70 + profile_sim * 0.18 + prose_sim * 0.12)
          WHEN thematic_sim IS NOT NULL AND profile_sim IS NOT NULL
            THEN (thematic_sim * 0.78 + profile_sim * 0.22)
          WHEN thematic_sim IS NOT NULL AND prose_sim IS NOT NULL
            THEN (thematic_sim * 0.84 + prose_sim * 0.16)
          WHEN thematic_sim IS NOT NULL
            THEN thematic_sim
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
      [cleanId, fetchLimit],
    );

    const MAX_PER_AUTHOR = 2;
    const authorCounts = new Map<string, number>();
    const primary: SemanticRelatedCandidate[] = [];
    const deferred: SemanticRelatedCandidate[] = [];

    for (const r of res.rows) {
      const candidate: SemanticRelatedCandidate = {
        novelId: String(r.novel_id),
        thematicSimilarity:
          r.thematic_sim !== null && Number.isFinite(Number(r.thematic_sim))
            ? Number(Number(r.thematic_sim).toFixed(4))
            : null,
        profileSimilarity:
          r.profile_sim !== null && Number.isFinite(Number(r.profile_sim))
            ? Number(Number(r.profile_sim).toFixed(4))
            : null,
        proseSimilarity:
          r.prose_sim !== null && Number.isFinite(Number(r.prose_sim))
            ? Number(Number(r.prose_sim).toFixed(4))
            : null,
        combinedSimilarity: Number(Number(r.combined_sim || 0).toFixed(4)),
      };

      const authorKey = normalizeAuthorKey(r.author);
      const count = authorKey ? authorCounts.get(authorKey) || 0 : 0;
      if (!authorKey || count < MAX_PER_AUTHOR) {
        if (authorKey) authorCounts.set(authorKey, count + 1);
        primary.push(candidate);
      } else {
        deferred.push(candidate);
      }
      if (primary.length >= cappedLimit) break;
    }

    const matches =
      primary.length >= cappedLimit
        ? primary.slice(0, cappedLimit)
        : [...primary, ...deferred].slice(0, cappedLimit);

    relatedBooksCache.set(cacheKey, { ts: Date.now(), matches });
    if (relatedBooksCache.size > RELATED_CACHE_MAX) {
      const oldest = relatedBooksCache.keys().next().value;
      if (oldest !== undefined) relatedBooksCache.delete(oldest);
    }

    return matches;
  } catch (err) {
    // Gracefully return empty if columns haven't been bootstrapped yet
    const msg = err instanceof Error ? err.message : String(err);
    if (
      !msg.includes('passage_centroid') &&
      !msg.includes('profile_embedding') &&
      !msg.includes('thematic_embedding')
    ) {
      console.warn(`[BookRecommendations] Semantic lookup failed for ${cleanId}:`, msg);
    }
    return [];
  }
}
