import { config } from 'dotenv';
config();
config({ path: '.env.local' });

import { pool } from '../src/db/index.ts';

async function main() {
  const startedAt = Date.now();
  const client = await pool.connect();
  try {
    await client.query('SET statement_timeout = 0');
    await client.query('DELETE FROM search_vocabulary');

    const { rows: rangeRows } = await client.query<{ min_id: number; max_id: number }>(
      `SELECT COALESCE(MIN(id), 0)::int AS min_id, COALESCE(MAX(id), 0)::int AS max_id FROM book_passages`,
    );
    const minId = rangeRows[0]?.min_id || 0;
    const maxId = rangeRows[0]?.max_id || 0;
    const step = 75_000;

    console.log(`[Vocab] Scanning book_passages id=${minId}..${maxId} in chunks of ${step}...`);
    for (let start = minId; start <= maxId; start += step) {
      const end = Math.min(start + step - 1, maxId);
      await client.query(`
        INSERT INTO search_vocabulary (word, doc_freq)
        SELECT word, ndoc
        FROM ts_stat('SELECT to_tsvector(''simple'', unaccent(text)) FROM book_passages WHERE id BETWEEN ${start} AND ${end}')
        WHERE word ~ '^[a-z]{3,28}$' AND ndoc >= 2
        ON CONFLICT (word) DO UPDATE
          SET doc_freq = search_vocabulary.doc_freq + EXCLUDED.doc_freq
      `);
      console.log(`[Vocab] Chunk ${start}..${end} done (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
    }

    await client.query(`
      INSERT INTO search_vocabulary (word, doc_freq)
      SELECT word, ndoc + 50
      FROM ts_stat('SELECT to_tsvector(''simple'', unaccent(title || '' '' || author)) FROM indexed_books')
      WHERE word ~ '^[a-z]{3,28}$'
      ON CONFLICT (word) DO UPDATE
        SET doc_freq = search_vocabulary.doc_freq + EXCLUDED.doc_freq
    `);

    await client.query(`
      INSERT INTO search_vocabulary (word, doc_freq)
      SELECT word, ndoc + 15
      FROM ts_stat('SELECT to_tsvector(''simple'', unaccent(title)) FROM book_sections')
      WHERE word ~ '^[a-z]{3,28}$'
      ON CONFLICT (word) DO UPDATE
        SET doc_freq = search_vocabulary.doc_freq + EXCLUDED.doc_freq
    `);

    const { rows: countRows } = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM search_vocabulary`,
    );
    console.log(
      `[Vocab] Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s -> ${countRows[0]?.cnt || 0} unique words indexed.`,
    );
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[Vocab] Fatal error:', err);
  process.exitCode = 1;
});
