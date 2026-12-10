/**
 * Indexes one or more imported books into Cloud SQL for unified library search:
 *   - indexed_books (catalog record)
 *   - book_sections (chapters & scenes)
 *   - book_passages (full-text & modernText search vectors)
 *   - book_characters (character profiles, bios, personality, relationships, significance)
 *   - passage vector embeddings (semantic search via gemini-embedding-2, unless --skip-embeddings)
 *
 * Usage:
 *   npx tsx skills/import_book/scripts/index_book_search.ts <book-id> [<book-id2> ...] [--force] [--skip-embeddings]
 *   npx tsx skills/import_book/scripts/index_book_search.ts --all [--force] [--skip-embeddings]
 *   npx tsx skills/import_book/scripts/index_book_search.ts --check [<book-id> ...] [--allow-unconfigured]
 */
import { isSqlConfigured, pool } from '../../../src/db/index.ts';
import { runCatalogReindex } from '../../../src/db/catalogIndexer.ts';
import {
  getIndexedCharacterNovelIds,
  getSearchIndexStatus,
} from '../../../src/db/librarySearch.ts';
import {
  isGeminiSemanticConfigured,
  runPassageEmbeddingBackfill,
} from '../../../src/db/semanticSearch.ts';
import { NOVELS_METADATA } from '../../../src/data/novels/metadata.ts';

function parseArgs(argv: string[]) {
  const novelIds: string[] = [];
  let all = false;
  let force = false;
  let skipEmbeddings = false;
  let checkOnly = false;
  let allowUnconfigured = false;

  for (const arg of argv) {
    if (arg === '--all') {
      all = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--skip-embeddings') {
      skipEmbeddings = true;
    } else if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--allow-unconfigured') {
      allowUnconfigured = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      if (!/^[a-z0-9-]+$/i.test(arg)) {
        throw new Error(`Invalid book ID "${arg}"`);
      }
      novelIds.push(arg);
    }
  }

  return { novelIds, all, force, skipEmbeddings, checkOnly, allowUnconfigured };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!isSqlConfigured()) {
    const msg =
      'Cloud SQL credentials (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) are not configured in this environment.';
    if (opts.allowUnconfigured) {
      console.warn(`SKIP search index check: ${msg}`);
      return;
    }
    throw new Error(msg);
  }

  const catalogIds = new Set(NOVELS_METADATA.map((m) => m.id));
  for (const id of opts.novelIds) {
    if (!catalogIds.has(id)) {
      throw new Error(`Book "${id}" is not registered in src/data/novels/metadata.ts`);
    }
  }

  if (opts.checkOnly) {
    const targetIds = opts.novelIds.length > 0 ? opts.novelIds : NOVELS_METADATA.map((m) => m.id);
    const [status, indexedCharIds] = await Promise.all([
      getSearchIndexStatus(),
      getIndexedCharacterNovelIds(),
    ]);
    const indexedBookSet = new Set(status.indexedNovelIds);

    const missingBooks = targetIds.filter((id) => !indexedBookSet.has(id));
    const missingChars = targetIds.filter((id) => !indexedCharIds.has(id));

    if (missingBooks.length > 0 || missingChars.length > 0) {
      console.error(
        `Search index incomplete: missingBooks=${JSON.stringify(missingBooks)} missingCharacters=${JSON.stringify(missingChars)}`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      `OK search-index check (${targetIds.length} book${targetIds.length === 1 ? '' : 's'} verified in indexed_books + book_characters; total passages=${status.totalPassages.toLocaleString()})`,
    );
    return;
  }

  if (!opts.all && opts.novelIds.length === 0) {
    throw new Error(
      'Specify one or more <book-id> arguments, or pass --all or --check.',
    );
  }

  const targetIds = opts.all ? undefined : opts.novelIds;
  // When targeting specific book IDs, force reindex by default so updated text/characters always refresh cleanly
  const effectiveForce = opts.force || Boolean(targetIds && targetIds.length > 0);

  const reindexSnapshot = await runCatalogReindex({
    novelIds: targetIds,
    force: effectiveForce,
    concurrency: 3,
  });

  if (reindexSnapshot.failed > 0) {
    console.error(
      `Search reindex errors: ${JSON.stringify(reindexSnapshot.recentErrors)}`,
    );
    process.exitCode = 1;
    return;
  }

  let embeddedSummary = 'skipped';
  if (!opts.skipEmbeddings) {
    if (isGeminiSemanticConfigured()) {
      const embedSnapshot = await runPassageEmbeddingBackfill({
        novelIds: targetIds,
        maxBooks: targetIds ? targetIds.length : 600,
        batchSize: 50,
      });
      embeddedSummary = `embedded=${embedSnapshot.embeddedPassages} failed=${embedSnapshot.failedPassages}`;
      if (embedSnapshot.failedPassages > 0) {
        console.warn(
          `Warning: ${embedSnapshot.failedPassages} passages failed semantic embedding (${JSON.stringify(embedSnapshot.recentErrors)})`,
        );
      }
    } else {
      embeddedSummary = 'skipped (GEMINI_API_KEY not configured)';
    }
  }

  const label = targetIds ? targetIds.join(', ') : `all (${reindexSnapshot.totalRequested})`;
  console.log(
    `OK search-indexed [${label}]: indexed=${reindexSnapshot.indexed} skipped=${reindexSnapshot.skipped} embeddings=(${embeddedSummary})`,
  );
}

main()
  .catch((err) => {
    console.error(
      'Search index failed:',
      err instanceof Error ? err.message : err,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
