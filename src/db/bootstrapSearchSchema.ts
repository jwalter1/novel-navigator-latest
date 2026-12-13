import { Pool } from 'pg';
import { isNeonConfigured, isSqlConfigured, pool } from './index.ts';

function getDirectNeonUrl(): string {
  const raw =
    process.env['NEON_DATABASE_URL_UNPOOLED']?.trim() ||
    process.env['DATABASE_URL_UNPOOLED']?.trim() ||
    process.env['NEON_DATABASE_URL']?.trim() ||
    process.env['DATABASE_URL']?.trim() ||
    '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return '';
    }
    return raw;
  } catch {
    return '';
  }
}

async function withAdminClient<T>(
  fn: (query: (sql: string) => Promise<any>) => Promise<T>,
  options?: { statementTimeoutMs?: number },
): Promise<T> {
  const timeoutMs = options?.statementTimeoutMs ?? 120000;
  const directNeonUrl = getDirectNeonUrl();
  if (directNeonUrl) {
    const directPool = new Pool({
      connectionString: directNeonUrl,
      ssl: { rejectUnauthorized: true },
      max: 1,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 15000,
      statement_timeout: timeoutMs,
      query_timeout: timeoutMs,
    });
    try {
      return await fn((sql) => directPool.query(sql));
    } finally {
      await directPool.end().catch(() => {});
    }
  }
  return fn((sql) => pool.query(sql));
}

export async function bootstrapSearchDatabaseSchema(): Promise<{
  provider: 'neon' | 'cloudsql';
  extensions: string[];
  tables: string[];
}> {
  if (!isSqlConfigured()) {
    throw new Error('SQL database is not configured.');
  }

  const provider: 'neon' | 'cloudsql' = isNeonConfigured() ? 'neon' : 'cloudsql';

  return withAdminClient(async (run) => {
    await run(`CREATE EXTENSION IF NOT EXISTS unaccent`);
    await run(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await run(`CREATE EXTENSION IF NOT EXISTS vector`);

    await run(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        uid TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS indexed_books (
        novel_id TEXT PRIMARY KEY,
        version TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        year TEXT NOT NULL DEFAULT '',
        passage_count INTEGER NOT NULL DEFAULT 0,
        embedded_passage_count INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        source_key TEXT NOT NULL DEFAULT '',
        indexed_at TIMESTAMP NOT NULL DEFAULT NOW(),
        passage_centroid halfvec(768),
        profile_embedding halfvec(768)
      )
    `);
    await run(`ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS passage_centroid halfvec(768)`);
    await run(`ALTER TABLE indexed_books ADD COLUMN IF NOT EXISTS profile_embedding halfvec(768)`);
    await run(`CREATE INDEX IF NOT EXISTS indexed_books_author_idx ON indexed_books (author)`);

    await run(`
      CREATE TABLE IF NOT EXISTS book_passages (
        id SERIAL PRIMARY KEY,
        novel_id TEXT NOT NULL REFERENCES indexed_books(novel_id) ON DELETE CASCADE,
        version TEXT NOT NULL,
        chapter_index INTEGER NOT NULL,
        chapter_number INTEGER NOT NULL,
        chapter_title TEXT NOT NULL,
        scene_index INTEGER NOT NULL,
        scene_title TEXT NOT NULL,
        dialogue_index INTEGER NOT NULL,
        speaker_id TEXT,
        speaker_name TEXT,
        text TEXT NOT NULL,
        modern_text TEXT,
        search_vector TSVECTOR GENERATED ALWAYS AS (
          setweight(to_tsvector('english', coalesce(speaker_name, '')), 'B') ||
          setweight(to_tsvector('english', coalesce(text, '')), 'A') ||
          setweight(to_tsvector('english', coalesce(modern_text, '')), 'B')
        ) STORED,
        embedding halfvec(768)
      )
    `);
    await run(`CREATE INDEX IF NOT EXISTS book_passages_search_idx ON book_passages USING GIN (search_vector)`);
    await run(`
      CREATE INDEX IF NOT EXISTS book_passages_novel_loc_idx
      ON book_passages (novel_id, chapter_index, scene_index, dialogue_index)
    `);
    await run(`
      CREATE INDEX IF NOT EXISTS book_passages_embedding_hnsw_idx
      ON book_passages USING hnsw (embedding halfvec_cosine_ops)
      WITH (m = 16, ef_construction = 64)
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS book_sections (
        id SERIAL PRIMARY KEY,
        novel_id TEXT NOT NULL REFERENCES indexed_books(novel_id) ON DELETE CASCADE,
        version TEXT NOT NULL,
        kind TEXT NOT NULL,
        chapter_index INTEGER NOT NULL,
        chapter_number INTEGER NOT NULL,
        chapter_title TEXT NOT NULL,
        scene_index INTEGER NOT NULL,
        scene_title TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        search_vector TSVECTOR GENERATED ALWAYS AS (
          setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
          setweight(to_tsvector('english', coalesce(chapter_title, '')), 'B')
        ) STORED
      )
    `);
    await run(`CREATE INDEX IF NOT EXISTS book_sections_search_idx ON book_sections USING GIN (search_vector)`);
    await run(`CREATE INDEX IF NOT EXISTS book_sections_title_trgm_idx ON book_sections USING GIN (title gin_trgm_ops)`);
    await run(`
      CREATE INDEX IF NOT EXISTS book_sections_novel_kind_idx
      ON book_sections (novel_id, kind, chapter_index, scene_index)
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS book_characters (
        id SERIAL PRIMARY KEY,
        novel_id TEXT NOT NULL REFERENCES indexed_books(novel_id) ON DELETE CASCADE,
        character_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#d4a052',
        description TEXT NOT NULL DEFAULT '',
        personality TEXT NOT NULL DEFAULT '',
        relationships TEXT NOT NULL DEFAULT '',
        significance TEXT NOT NULL DEFAULT '',
        is_main BOOLEAN NOT NULL DEFAULT FALSE,
        search_vector TSVECTOR GENERATED ALWAYS AS (
          setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
          setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
          setweight(to_tsvector('english', coalesce(personality, '')), 'B') ||
          setweight(to_tsvector('english', coalesce(relationships, '')), 'C') ||
          setweight(to_tsvector('english', coalesce(significance, '')), 'C')
        ) STORED
      )
    `);
    await run(`CREATE INDEX IF NOT EXISTS book_characters_search_idx ON book_characters USING GIN (search_vector)`);
    await run(`CREATE INDEX IF NOT EXISTS book_characters_name_trgm_idx ON book_characters USING GIN (name gin_trgm_ops)`);
    await run(`CREATE INDEX IF NOT EXISTS book_characters_novel_idx ON book_characters (novel_id, character_id)`);

    await run(`
      CREATE TABLE IF NOT EXISTS search_vocabulary (
        word TEXT PRIMARY KEY,
        doc_freq INTEGER NOT NULL DEFAULT 1
      )
    `);
    await run(`CREATE INDEX IF NOT EXISTS search_vocabulary_trgm_idx ON search_vocabulary USING GIN (word gin_trgm_ops)`);

    const { ensureImportNeonSchema } = await import('./importStore.ts');
    await ensureImportNeonSchema();

    const { ensureUserNeonSchema } = await import('./userStore.ts');
    await ensureUserNeonSchema();

    const extRes = await run(
      `SELECT extname FROM pg_extension WHERE extname IN ('unaccent', 'pg_trgm', 'vector') ORDER BY extname`,
    );
    const tblRes = await run(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'user_bookmarks', 'user_highlights', 'user_book_chats', 'user_book_chat_messages', 'user_vocabulary', 'user_reading_goals', 'user_daily_reading_activity', 'user_reading_sessions', 'user_reading_history_entries', 'indexed_books', 'book_passages', 'book_sections', 'book_characters', 'search_vocabulary', 'import_queue_items', 'imported_novels', 'archived_books', 'reimport_queue_state', 'import_error_queue', 'import_jobs', 'headless_batch_state', 'headless_batch_control', 'headless_batch_history') ORDER BY table_name`,
    );

    return {
      provider,
      extensions: extRes.rows.map((r: { extname: string }) => r.extname),
      tables: tblRes.rows.map((r: { table_name: string }) => r.table_name),
    };
  });
}

export async function rebuildSearchVocabulary(): Promise<{ wordCount: number }> {
  if (!isSqlConfigured()) {
    throw new Error('SQL database is not configured.');
  }

  return withAdminClient(async (run) => {
    await run(`
      INSERT INTO search_vocabulary (word, doc_freq)
      SELECT word, SUM(ndoc)::int AS doc_freq
      FROM (
        SELECT word, ndoc FROM ts_stat('SELECT search_vector FROM book_passages')
        UNION ALL
        SELECT word, ndoc FROM ts_stat('SELECT search_vector FROM book_characters')
        UNION ALL
        SELECT word, ndoc FROM ts_stat('SELECT search_vector FROM book_sections')
      ) combined
      WHERE length(word) >= 3 AND word ~ '^[a-z]+$'
      GROUP BY word
      ON CONFLICT (word) DO UPDATE SET doc_freq = EXCLUDED.doc_freq
    `);

    const countRes = await run(`SELECT COUNT(*)::int AS cnt FROM search_vocabulary`);
    return { wordCount: Number(countRes.rows[0]?.cnt || 0) };
  });
}

/**
 * Incrementally merges vocabulary words from a single newly imported or updated novel
 * into search_vocabulary without scanning the entire 500+ book corpus.
 */
export async function refreshSearchVocabularyForNovel(novelId: string): Promise<{
  novelId: string;
  wordsMerged: number;
}> {
  if (!isSqlConfigured()) {
    throw new Error('SQL database is not configured.');
  }
  const cleanId = novelId.trim();
  if (!/^[a-z0-9-]+$/i.test(cleanId)) {
    throw new Error(`Invalid novelId: ${novelId}`);
  }
  const res = await pool.query<{ word_count: number }>(
    `
    WITH per_novel_words AS (
      SELECT lexeme AS word, COUNT(*)::int AS ndoc
      FROM (
        SELECT unnest(tsvector_to_array(search_vector)) AS lexeme
        FROM book_passages
        WHERE novel_id = $1
        UNION ALL
        SELECT unnest(tsvector_to_array(search_vector)) AS lexeme
        FROM book_characters
        WHERE novel_id = $1
        UNION ALL
        SELECT unnest(tsvector_to_array(search_vector)) AS lexeme
        FROM book_sections
        WHERE novel_id = $1
      ) raw_words
      WHERE length(lexeme) >= 3 AND lexeme ~ '^[a-z]+$'
      GROUP BY lexeme
    ),
    upserted AS (
      INSERT INTO search_vocabulary (word, doc_freq)
      SELECT word, ndoc FROM per_novel_words
      ON CONFLICT (word) DO UPDATE
        SET doc_freq = GREATEST(search_vocabulary.doc_freq, EXCLUDED.doc_freq)
      RETURNING 1
    )
    SELECT COUNT(*)::int AS word_count FROM upserted
    `,
    [cleanId],
  );
  return {
    novelId: cleanId,
    wordsMerged: Number(res.rows[0]?.word_count || 0),
  };
}

export async function hasPassageEmbeddingHnswIndex(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  const res = await pool.query<{ exists: boolean }>(
    `
    SELECT EXISTS (
      SELECT 1
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'book_passages'
        AND indexname = 'book_passages_embedding_hnsw_idx'
    ) AS exists
    `,
  );
  return Boolean(res.rows[0]?.exists);
}

export async function dropPassageEmbeddingHnswIndex(): Promise<{ dropped: boolean }> {
  if (!isSqlConfigured()) {
    throw new Error('SQL database is not configured.');
  }
  const existed = await hasPassageEmbeddingHnswIndex();
  if (!existed) return { dropped: false };
  await withAdminClient(
    async (run) => {
      await run(`DROP INDEX IF EXISTS book_passages_embedding_hnsw_idx`);
    },
    { statementTimeoutMs: 0 },
  );
  return { dropped: true };
}

export async function rebuildPassageEmbeddingHnswIndex(): Promise<{
  rebuilt: boolean;
  durationMs: number;
}> {
  if (!isSqlConfigured()) {
    throw new Error('SQL database is not configured.');
  }
  const start = Date.now();
  await withAdminClient(
    async (run) => {
      try {
        await run(`SET maintenance_work_mem = '512MB'`);
      } catch {
        // Ignore if database role or plan caps maintenance_work_mem lower
      }
      await run(`
        CREATE INDEX IF NOT EXISTS book_passages_embedding_hnsw_idx
        ON book_passages USING hnsw (embedding halfvec_cosine_ops)
        WITH (m = 16, ef_construction = 64)
      `);
      await run(`ANALYZE book_passages`);
    },
    { statementTimeoutMs: 0 },
  );
  return { rebuilt: true, durationMs: Date.now() - start };
}

