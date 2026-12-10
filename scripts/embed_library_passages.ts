import { config } from 'dotenv';
config();
config({ path: '.env.local' });

import {
  getEmbeddingCoverage,
  runPassageEmbeddingBackfill,
} from '../src/db/semanticSearch.ts';
import { pool } from '../src/db/index.ts';

async function main() {
  const args = process.argv.slice(2);
  const booksArg = args.find((a) => a.startsWith('--books='));
  const maxBooksArg = args.find((a) => a.startsWith('--max-books='));
  const batchArg = args.find((a) => a.startsWith('--batch='));

  const novelIds = booksArg
    ? booksArg
        .split('=')[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const maxBooks = maxBooksArg ? Number(maxBooksArg.split('=')[1]) : 600;
  const batchSize = batchArg ? Number(batchArg.split('=')[1]) : 50;

  const startedAt = Date.now();
  const snapshot = await runPassageEmbeddingBackfill({
    novelIds,
    maxBooks,
    batchSize,
    onProgress: (p) => {
      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
      console.log(
        `[Embeddings] books=${p.booksProcessed}, passages=${p.passagesEmbedded}, failed=${p.failedBatches}, current=${p.currentNovelId ?? 'done'} [${elapsed}s]`,
      );
    },
  });

  const cov = await getEmbeddingCoverage();
  console.log(
    `[Embeddings] Coverage: ${cov.embeddedPassages}/${cov.totalPassages} passages (${cov.fullyEmbeddedBooks}/${cov.totalBooks} books), failedBatches=${snapshot.failedBatches}`,
  );
}

main()
  .catch((err) => {
    console.error('[Embeddings] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
