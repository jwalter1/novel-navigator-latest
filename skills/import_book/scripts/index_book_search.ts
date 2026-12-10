/**
 * Indexes one or more imported books into Neon PostgreSQL (or Cloud SQL fallback) for unified library search:
 *   - indexed_books (catalog record + two-part passage_centroid & profile_embedding vectors)
 *   - book_sections (chapters & scenes)
 *   - book_passages (full-text & modernText search vectors)
 *   - book_characters (character profiles, bios, personality, relationships, significance)
 *   - search_vocabulary (incremental spelling dictionary refresh)
 *   - passage vector embeddings (semantic search via gemini-embedding-2, unless --skip-embeddings)
 *
 * Automatically falls back to the running dev server's local Unix IPC socket
 * (/tmp/novel-navigator-import-ipc.sock) when DB/Gemini secrets are only loaded in server.ts.
 *
 * Usage:
 *   npx tsx skills/import_book/scripts/index_book_search.ts <book-id> [<book-id2> ...] [--force] [--skip-embeddings]
 *   npx tsx skills/import_book/scripts/index_book_search.ts --all [--force] [--skip-embeddings]
 *   npx tsx skills/import_book/scripts/index_book_search.ts --check [<book-id> ...] [--allow-unconfigured]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { isNeonConfigured, isSqlConfigured, pool } from '../../../src/db/index.ts';
import {
  rebuildSearchVocabulary,
  refreshSearchVocabularyForNovel,
} from '../../../src/db/bootstrapSearchSchema.ts';
import { runCatalogReindex } from '../../../src/db/catalogIndexer.ts';
import {
  getIndexedCharacterNovelIds,
  getSearchIndexStatus,
} from '../../../src/db/librarySearch.ts';
import {
  isGeminiSemanticConfigured,
  runPassageEmbeddingBackfill,
} from '../../../src/db/semanticSearch.ts';
import { generateTwoPartBookEmbeddings } from '../../../src/db/bookRecommendations.ts';
import { NOVELS_METADATA } from '../../../src/data/novels/metadata.ts';

const IPC_SOCKET_PATH = path.join(os.tmpdir(), 'novel-navigator-import-ipc.sock');

function hasIpcSocket(): boolean {
  try {
    return fs.existsSync(IPC_SOCKET_PATH);
  } catch {
    return false;
  }
}

function requestViaIpcSocket<T = any>(
  method: 'GET' | 'POST',
  endpointPath: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const body = payload ? JSON.stringify(payload) : undefined;
    const req = http.request(
      {
        socketPath: IPC_SOCKET_PATH,
        path: endpointPath,
        method,
        headers: body
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
            }
          : undefined,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed: any = {};
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            reject(new Error(`Non-JSON IPC response (${res.statusCode}): ${raw.slice(0, 200)}`));
            return;
          }
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new Error(parsed?.error || `IPC request failed (${res.statusCode})`));
            return;
          }
          resolve(parsed as T);
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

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

async function runViaIpc(opts: ReturnType<typeof parseArgs>) {
  const statusRes = await requestViaIpcSocket<{
    provider: string;
    status: {
      configured: boolean;
      indexedNovelIds: string[];
      totalPassages: number;
      embeddedPassages: number;
    };
  }>('GET', '/internal/search-index/status');

  if (!statusRes.status?.configured) {
    const msg =
      'Search database (NEON_DATABASE_URL or SQL_* credentials) is not configured in the running server.';
    if (opts.allowUnconfigured) {
      console.warn(`SKIP search index check: ${msg}`);
      return;
    }
    throw new Error(msg);
  }

  if (opts.checkOnly) {
    const targetIds = opts.novelIds.length > 0 ? opts.novelIds : NOVELS_METADATA.map((m) => m.id);
    const indexedBookSet = new Set(statusRes.status.indexedNovelIds || []);
    const missingBooks = targetIds.filter((id) => !indexedBookSet.has(id));
    if (missingBooks.length > 0) {
      console.error(`Search index incomplete (IPC/${statusRes.provider}): missingBooks=${JSON.stringify(missingBooks)}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `OK search-index check via IPC/${statusRes.provider} (${targetIds.length} book${targetIds.length === 1 ? '' : 's'} verified; total passages=${statusRes.status.totalPassages.toLocaleString()})`,
    );
    return;
  }

  const targetIds = opts.all ? undefined : opts.novelIds;
  const effectiveForce = opts.force || Boolean(targetIds && targetIds.length > 0);

  const reindexRes = await requestViaIpcSocket<{
    job: { indexed: number; skipped: number; failed: number; totalRequested: number; recentErrors: string[] };
  }>('POST', '/internal/search-index/reindex', {
    novelIds: targetIds,
    force: effectiveForce,
    await: true,
  });

  if (reindexRes.job.failed > 0) {
    console.error(`Search reindex errors: ${JSON.stringify(reindexRes.job.recentErrors)}`);
    process.exitCode = 1;
    return;
  }

  // Refresh spelling vocabulary (incremental for specific books, full for --all)
  let vocabSummary = 'ok';
  if (targetIds && targetIds.length > 0 && targetIds.length <= 10) {
    let merged = 0;
    for (const id of targetIds) {
      const vRes = await requestViaIpcSocket<{ wordsMerged?: number }>(
        'POST',
        '/internal/search-index/rebuild-vocab',
        { novelId: id },
      );
      merged += vRes.wordsMerged || 0;
    }
    vocabSummary = `merged=${merged}`;
  } else {
    const vRes = await requestViaIpcSocket<{ wordCount?: number }>(
      'POST',
      '/internal/search-index/rebuild-vocab',
      {},
    );
    vocabSummary = `totalWords=${vRes.wordCount || 0}`;
  }

  let embeddedSummary = 'skipped';
  let bookEmbSummary = 'skipped';
  if (!opts.skipEmbeddings) {
    const embedRes = await requestViaIpcSocket<{
      embeddingJob: { passagesEmbedded: number; failedBatches: number; lastError: string | null };
    }>('POST', '/internal/search-index/embed', {
      novelIds: targetIds,
      maxBooks: targetIds ? targetIds.length : 600,
      batchSize: 100,
      deferHnswIndex: !targetIds,
      await: true,
    });
    embeddedSummary = `embedded=${embedRes.embeddingJob.passagesEmbedded} failedBatches=${embedRes.embeddingJob.failedBatches}`;
    if (embedRes.embeddingJob.failedBatches > 0) {
      console.warn(
        `Warning: ${embedRes.embeddingJob.failedBatches} embedding batches failed (${embedRes.embeddingJob.lastError || 'unknown error'})`,
      );
    }

    const bookEmbRes = await requestViaIpcSocket<{
      centroidsComputed: number;
      profilesEmbedded: number;
    }>('POST', '/internal/search-index/book-embeddings', {
      novelIds: targetIds,
      force: effectiveForce,
    });
    bookEmbSummary = `centroids=${bookEmbRes.centroidsComputed} profiles=${bookEmbRes.profilesEmbedded}`;
  }

  const label = targetIds ? targetIds.join(', ') : `all (${reindexRes.job.totalRequested})`;
  console.log(
    `OK search-indexed via IPC/${statusRes.provider} [${label}]: indexed=${reindexRes.job.indexed} skipped=${reindexRes.job.skipped} vocab=(${vocabSummary}) embeddings=(${embeddedSummary}) bookVectors=(${bookEmbSummary})`,
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const catalogIds = new Set(NOVELS_METADATA.map((m) => m.id));
  for (const id of opts.novelIds) {
    if (!catalogIds.has(id)) {
      throw new Error(`Book "${id}" is not registered in src/data/novels/metadata.ts`);
    }
  }

  if (!opts.checkOnly && !opts.all && opts.novelIds.length === 0) {
    throw new Error('Specify one or more <book-id> arguments, or pass --all or --check.');
  }

  // In AI Studio Build shells, secrets (NEON_DATABASE_URL, GEMINI_API_KEY) live inside the
  // running dev server process while legacy Cloud SQL SQL_* vars may still be present in shell env.
  // Always route through the local Unix IPC socket when Neon isn't directly configured in this shell.
  if (!isNeonConfigured() && hasIpcSocket()) {
    await runViaIpc(opts);
    return;
  }
  if (!isSqlConfigured()) {
    const msg =
      'Search database credentials (NEON_DATABASE_URL or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME) are not configured in this environment, and the local dev IPC socket is unavailable.';
    if (opts.allowUnconfigured) {
      console.warn(`SKIP search index check: ${msg}`);
      return;
    }
    throw new Error(msg);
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

  // Refresh spelling vocabulary
  let vocabSummary = 'ok';
  if (targetIds && targetIds.length > 0 && targetIds.length <= 10) {
    let merged = 0;
    for (const id of targetIds) {
      const vRes = await refreshSearchVocabularyForNovel(id);
      merged += vRes.wordsMerged;
    }
    vocabSummary = `merged=${merged}`;
  } else {
    const vRes = await rebuildSearchVocabulary();
    vocabSummary = `totalWords=${vRes.wordCount}`;
  }

  let embeddedSummary = 'skipped';
  let bookEmbSummary = 'skipped';
  if (!opts.skipEmbeddings) {
    if (isGeminiSemanticConfigured()) {
      const embedSnapshot = await runPassageEmbeddingBackfill({
        novelIds: targetIds,
        maxBooks: targetIds ? targetIds.length : 600,
        batchSize: 100,
        deferHnswIndex: !targetIds,
      });
      embeddedSummary = `embedded=${embedSnapshot.passagesEmbedded} failedBatches=${embedSnapshot.failedBatches}`;
      if (embedSnapshot.failedBatches > 0) {
        console.warn(
          `Warning: ${embedSnapshot.failedBatches} embedding batches failed (${embedSnapshot.lastError || 'unknown error'})`,
        );
      }

      const bookEmbRes = await generateTwoPartBookEmbeddings({
        novelIds: targetIds,
        force: effectiveForce,
      });
      bookEmbSummary = `centroids=${bookEmbRes.centroidsComputed} profiles=${bookEmbRes.profilesEmbedded}`;
    } else {
      embeddedSummary = 'skipped (GEMINI_API_KEY not configured)';
    }
  }

  const label = targetIds ? targetIds.join(', ') : `all (${reindexSnapshot.totalRequested})`;
  console.log(
    `OK search-indexed [${label}]: indexed=${reindexSnapshot.indexed} skipped=${reindexSnapshot.skipped} vocab=(${vocabSummary}) embeddings=(${embeddedSummary}) bookVectors=(${bookEmbSummary})`,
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
