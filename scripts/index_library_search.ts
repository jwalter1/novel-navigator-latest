import { config } from 'dotenv';
config();
config({ path: '.env.local' });

import { runCatalogReindex } from '../src/db/catalogIndexer.ts';
import { getSearchIndexStatus } from '../src/db/librarySearch.ts';
import { pool } from '../src/db/index.ts';

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const concurrencyArg = args.find((a) => a.startsWith('--concurrency='));
  const booksArg = args.find((a) => a.startsWith('--books='));

  const concurrency = concurrencyArg ? Number(concurrencyArg.split('=')[1]) : 4;
  let novelIds: string[] | undefined;
  if (booksArg) {
    novelIds = booksArg
      .split('=')[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (limitArg) {
    const limit = Number(limitArg.split('=')[1]);
    if (Number.isFinite(limit) && limit > 0) {
      const { NOVELS_METADATA } = await import('../src/data/novels/metadata.ts');
      novelIds = NOVELS_METADATA.slice(0, limit).map((n) => n.id);
    }
  }

  const startedAt = Date.now();
  let lastLogged = 0;

  const snapshot = await runCatalogReindex({
    novelIds,
    force,
    concurrency,
    onProgress: (p) => {
      const now = Date.now();
      if (p.processed === p.totalRequested || p.processed % 25 === 0 || now - lastLogged > 5000) {
        lastLogged = now;
        const elapsedSec = ((now - startedAt) / 1000).toFixed(1);
        console.log(
          `[SearchIndex] ${p.processed}/${p.totalRequested} (indexed=${p.indexed}, skipped=${p.skipped}, failed=${p.failed}) [${elapsedSec}s]`,
        );
      }
    },
  });

  const status = await getSearchIndexStatus();
  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[SearchIndex] Complete in ${totalSec}s -> books=${status.indexedBookCount}, passages=${status.totalPassages}, words=${status.totalWords}, failed=${snapshot.failed}`,
  );
  if (snapshot.recentErrors.length > 0) {
    console.warn('[SearchIndex] Recent errors:', snapshot.recentErrors.slice(0, 5));
  }
}

main()
  .catch((err) => {
    console.error('[SearchIndex] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
