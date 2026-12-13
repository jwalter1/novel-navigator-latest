import {
  isSqlConfigured,
  queryWithRetry,
  withSinglePooledClient,
  withSqlConnectionRetry,
} from './index.ts';
import type { ImportedCatalogRecord } from '../lib/dynamicCatalog.ts';
import {
  canonicalizeBookTitle,
  extractAuthorSurname,
} from '../lib/bookSearchDedupe.ts';

export interface NeonImportQueueRow {
  id: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  priority: 'high' | 'normal' | 'low';
  status: 'queued' | 'in_progress' | 'reimport' | 'imported' | 'archived';
  sourceUrl?: string;
  notes?: string;
  createdByUid: string;
  importedNovelId?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  pinned?: boolean;
  pinnedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface NeonReimportQueueState {
  version: number;
  updatedAt: string;
  customItems: any[];
  dismissedIds: string[];
  completedIds: Record<string, string>;
}

export interface NeonArchivedBooksState {
  version: 1;
  updatedAt: string;
  archivedIds: string[];
  archivedAt: Record<string, string>;
}

export interface NeonHeadlessBatchControl {
  batchId: string | null;
  pauseRequestedAt: number | null;
  resumeRequestedAt: number | null;
  pauseAllSingleJobsAt?: number | null;
  prunedItemIds?: string[];
  disallowReimportAt?: number | null;
  updatedAt: number;
}

const IMPORT_STORE_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS import_queue_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    year TEXT,
    genre TEXT,
    priority TEXT NOT NULL DEFAULT 'normal',
    status TEXT NOT NULL DEFAULT 'queued',
    source_url TEXT,
    notes TEXT,
    created_by_uid TEXT NOT NULL,
    imported_novel_id TEXT,
    wikidata_id TEXT,
    open_library_work_id TEXT,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    pinned_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS import_queue_items_status_idx ON import_queue_items (status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS import_queue_items_imported_novel_idx ON import_queue_items (imported_novel_id)`,

  `CREATE TABLE IF NOT EXISTS imported_novels (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    storage_mode TEXT NOT NULL DEFAULT 's3',
    data_version TEXT,
    greatest_books_score INTEGER,
    greatest_author_score INTEGER,
    character_count INTEGER,
    chapter_count INTEGER,
    abridged_chapter_count INTEGER,
    word_count INTEGER,
    short_overview TEXT,
    page_counts JSONB,
    metadata JSONB NOT NULL,
    imported_by_uid TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS imported_novels_updated_at_idx ON imported_novels (updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS imported_novels_author_idx ON imported_novels (author)`,

  `CREATE TABLE IF NOT EXISTS archived_books (
    novel_id TEXT PRIMARY KEY,
    archived_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS reimport_queue_state (
    id TEXT PRIMARY KEY,
    custom_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    dismissed_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    completed_ids JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS import_error_queue (
    id TEXT PRIMARY KEY,
    job_id TEXT,
    novel_id TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    kind TEXT NOT NULL,
    code TEXT NOT NULL,
    message TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS import_error_queue_status_updated_idx ON import_error_queue (status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS import_error_queue_job_idx ON import_error_queue (job_id)`,

  `CREATE TABLE IF NOT EXISTS import_jobs (
    job_id TEXT PRIMARY KEY,
    novel_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'queued',
    stage TEXT NOT NULL DEFAULT 'queued',
    is_reimport BOOLEAN NOT NULL DEFAULT FALSE,
    progress_percent INTEGER NOT NULL DEFAULT 0,
    completed_chapters INTEGER NOT NULL DEFAULT 0,
    total_chapters INTEGER NOT NULL DEFAULT 0,
    actual_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    has_scratch_checkpoint BOOLEAN NOT NULL DEFAULT TRUE,
    invalidated_at BIGINT,
    started_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    plan_json JSONB,
    status_json JSONB
  )`,
  `CREATE INDEX IF NOT EXISTS import_jobs_active_updated_idx ON import_jobs (invalidated_at, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS import_jobs_status_updated_idx ON import_jobs (status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS import_jobs_novel_idx ON import_jobs (novel_id)`,

  `CREATE TABLE IF NOT EXISTS headless_batch_state (
    id TEXT PRIMARY KEY,
    batch_id TEXT,
    mode TEXT NOT NULL DEFAULT 'import',
    status TEXT NOT NULL DEFAULT 'idle',
    owner_instance_id TEXT,
    owner_heartbeat_at BIGINT,
    state_json JSONB NOT NULL,
    updated_at BIGINT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS headless_batch_control (
    id TEXT PRIMARY KEY,
    batch_id TEXT,
    pause_requested_at BIGINT,
    resume_requested_at BIGINT,
    pause_all_single_jobs_at BIGINT,
    disallow_reimport_at BIGINT,
    pruned_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at BIGINT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS headless_batch_history (
    batch_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'import',
    status TEXT NOT NULL DEFAULT 'completed',
    started_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    finished_at BIGINT,
    total_items INTEGER NOT NULL DEFAULT 0,
    completed_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    total_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    entry_json JSONB NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS headless_batch_history_started_idx ON headless_batch_history (started_at DESC)`,
];

const IMPORT_STORE_DDL_ENTRIES: Array<{ relation: string; sql: string }> =
  IMPORT_STORE_DDL_STATEMENTS.map((sql) => {
    const match = sql.match(/CREATE\s+(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/i);
    return {
      relation: match ? match[1].toLowerCase() : '',
      sql,
    };
  });

const IMPORT_STORE_REQUIRED_RELATIONS: string[] = Array.from(
  new Set(IMPORT_STORE_DDL_ENTRIES.map((e) => e.relation).filter(Boolean)),
);

let schemaReady = false;
let schemaInitPromise: Promise<boolean> | null = null;

/**
 * Ensures all Neon import/catalog/batch-coordination tables exist.
 * Safe to call repeatedly; uses a fast lock-free pg_class existence check first
 * so already-initialized databases never acquire DDL locks or hit read timeouts.
 */
export async function ensureImportNeonSchema(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  if (schemaReady) return true;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    try {
      await withSqlConnectionRetry(
        () =>
          withSinglePooledClient(async (client) => {
            const existingRes = await client.query<{ relname: string }>(
              `SELECT c.relname
               FROM pg_catalog.pg_class c
               JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public'
                 AND c.relname = ANY($1::text[])`,
              [IMPORT_STORE_REQUIRED_RELATIONS],
            );
            const existing = new Set(
              existingRes.rows.map((r) => String(r.relname || '').toLowerCase()),
            );
            const missingEntries = IMPORT_STORE_DDL_ENTRIES.filter(
              (entry) => !entry.relation || !existing.has(entry.relation),
            );
            if (missingEntries.length === 0) {
              return;
            }
            for (const entry of missingEntries) {
              await client.query(entry.sql);
            }
          }, 2),
        3,
      );
      schemaReady = true;
      return true;
    } catch (err: any) {
      console.error('[NeonImportStore] Failed to ensure schema:', err?.message || err);
      return false;
    } finally {
      if (!schemaReady) {
        schemaInitPromise = null;
      }
    }
  })();

  return schemaInitPromise;
}

export function isImportNeonReady(): boolean {
  return isSqlConfigured();
}

// ============================================================================
// 1. IMPORT QUEUE (replaces Firestore `importQueue`)
// ============================================================================

function mapRowToImportQueueItem(row: any): NeonImportQueueRow {
  const item: NeonImportQueueRow = {
    id: String(row.id),
    title: String(row.title),
    author: String(row.author),
    priority:
      row.priority === 'high' || row.priority === 'low' ? row.priority : 'normal',
    status:
      row.status === 'in_progress' ||
      row.status === 'reimport' ||
      row.status === 'imported' ||
      row.status === 'archived'
        ? row.status
        : 'queued',
    createdByUid: String(row.created_by_uid || 'system'),
    createdAt: Number(row.created_at || Date.now()),
    updatedAt: Number(row.updated_at || row.created_at || Date.now()),
  };
  if (row.year) item.year = String(row.year);
  if (row.genre) item.genre = String(row.genre);
  if (row.source_url) item.sourceUrl = String(row.source_url);
  if (row.notes) item.notes = String(row.notes);
  if (row.imported_novel_id) item.importedNovelId = String(row.imported_novel_id);
  if (row.wikidata_id) item.wikidataId = String(row.wikidata_id);
  if (row.open_library_work_id) item.openLibraryWorkId = String(row.open_library_work_id);
  if (row.pinned) {
    item.pinned = true;
    if (row.pinned_at != null) item.pinnedAt = Number(row.pinned_at);
  }
  return item;
}

export async function listImportQueueItemsFromNeon(limitCount = 2000): Promise<NeonImportQueueRow[]> {
  if (!(await ensureImportNeonSchema())) return [];
  const safeLimit = Math.max(1, Math.min(5000, Math.floor(limitCount)));
  const res = await queryWithRetry(
    `SELECT id, title, author, year, genre, priority, status, source_url, notes,
            created_by_uid, imported_novel_id, wikidata_id, open_library_work_id,
            pinned, pinned_at, created_at, updated_at
     FROM import_queue_items
     ORDER BY
       CASE status WHEN 'in_progress' THEN 0 WHEN 'queued' THEN 1 WHEN 'imported' THEN 2 ELSE 3 END,
       pinned DESC,
       pinned_at DESC NULLS LAST,
       CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
       created_at DESC
     LIMIT $1`,
    [safeLimit],
  );
  return res.rows.map(mapRowToImportQueueItem);
}

export async function getImportQueueItemFromNeon(id: string): Promise<NeonImportQueueRow | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry(
    `SELECT id, title, author, year, genre, priority, status, source_url, notes,
            created_by_uid, imported_novel_id, wikidata_id, open_library_work_id,
            pinned, pinned_at, created_at, updated_at
     FROM import_queue_items
     WHERE id = $1`,
    [id],
  );
  return res.rows[0] ? mapRowToImportQueueItem(res.rows[0]) : null;
}

export async function upsertImportQueueItemInNeon(
  item: NeonImportQueueRow,
): Promise<NeonImportQueueRow> {
  await ensureImportNeonSchema();
  const isTerminal = item.status === 'imported' || item.status === 'archived';
  const pinned = isTerminal ? false : Boolean(item.pinned);
  const pinnedAt = pinned ? (item.pinnedAt ?? item.updatedAt) : null;

  const res = await queryWithRetry(
    `INSERT INTO import_queue_items (
       id, title, author, year, genre, priority, status, source_url, notes,
       created_by_uid, imported_novel_id, wikidata_id, open_library_work_id,
       pinned, pinned_at, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9,
       $10, $11, $12, $13,
       $14, $15, $16, $17
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       author = EXCLUDED.author,
       year = EXCLUDED.year,
       genre = EXCLUDED.genre,
       priority = EXCLUDED.priority,
       status = EXCLUDED.status,
       source_url = EXCLUDED.source_url,
       notes = EXCLUDED.notes,
       imported_novel_id = EXCLUDED.imported_novel_id,
       wikidata_id = EXCLUDED.wikidata_id,
       open_library_work_id = EXCLUDED.open_library_work_id,
       pinned = EXCLUDED.pinned,
       pinned_at = EXCLUDED.pinned_at,
       updated_at = GREATEST(import_queue_items.updated_at, EXCLUDED.updated_at)
     RETURNING *`,
    [
      item.id,
      item.title,
      item.author,
      item.year ?? null,
      item.genre ?? null,
      item.priority,
      item.status,
      item.sourceUrl ?? null,
      item.notes ?? null,
      item.createdByUid,
      item.importedNovelId ?? null,
      item.wikidataId ?? null,
      item.openLibraryWorkId ?? null,
      pinned,
      pinnedAt,
      item.createdAt,
      item.updatedAt,
    ],
  );
  return mapRowToImportQueueItem(res.rows[0]);
}

export async function batchUpsertImportQueueItemsInNeon(
  items: NeonImportQueueRow[],
): Promise<NeonImportQueueRow[]> {
  if (items.length === 0) return [];
  await ensureImportNeonSchema();
  return withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      const saved: NeonImportQueueRow[] = [];
      for (const item of items) {
        const isTerminal = item.status === 'imported' || item.status === 'archived';
        const pinned = isTerminal ? false : Boolean(item.pinned);
        const pinnedAt = pinned ? (item.pinnedAt ?? item.updatedAt) : null;
        const res = await client.query(
          `INSERT INTO import_queue_items (
             id, title, author, year, genre, priority, status, source_url, notes,
             created_by_uid, imported_novel_id, wikidata_id, open_library_work_id,
             pinned, pinned_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9,
             $10, $11, $12, $13,
             $14, $15, $16, $17
           )
           ON CONFLICT (id) DO UPDATE SET
             title = EXCLUDED.title,
             author = EXCLUDED.author,
             year = EXCLUDED.year,
             genre = EXCLUDED.genre,
             priority = EXCLUDED.priority,
             status = EXCLUDED.status,
             source_url = EXCLUDED.source_url,
             notes = EXCLUDED.notes,
             imported_novel_id = EXCLUDED.imported_novel_id,
             wikidata_id = EXCLUDED.wikidata_id,
             open_library_work_id = EXCLUDED.open_library_work_id,
             pinned = EXCLUDED.pinned,
             pinned_at = EXCLUDED.pinned_at,
             updated_at = GREATEST(import_queue_items.updated_at, EXCLUDED.updated_at)
           RETURNING *`,
          [
            item.id,
            item.title,
            item.author,
            item.year ?? null,
            item.genre ?? null,
            item.priority,
            item.status,
            item.sourceUrl ?? null,
            item.notes ?? null,
            item.createdByUid,
            item.importedNovelId ?? null,
            item.wikidataId ?? null,
            item.openLibraryWorkId ?? null,
            pinned,
            pinnedAt,
            item.createdAt,
            item.updatedAt,
          ],
        );
        if (res.rows[0]) saved.push(mapRowToImportQueueItem(res.rows[0]));
      }
      await client.query('COMMIT');
      return saved;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function deleteImportQueueItemFromNeon(id: string): Promise<boolean> {
  if (!(await ensureImportNeonSchema())) return false;
  const res = await queryWithRetry(`DELETE FROM import_queue_items WHERE id = $1`, [id]);
  return (res.rowCount || 0) > 0;
}

export async function batchDeleteImportQueueItemsFromNeon(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  if (!(await ensureImportNeonSchema())) return [];
  const res = await queryWithRetry<{ id: string }>(
    `DELETE FROM import_queue_items WHERE id = ANY($1::text[]) RETURNING id`,
    [ids],
  );
  return res.rows.map((r) => r.id);
}

/**
 * Automatically marks matching queued items in Neon as `in_progress` when an import starts.
 */
export async function markImportQueueMatchingBookInProgressInNeon(params: {
  queueItemId?: string | null;
  title?: string;
  author?: string;
}): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const now = Date.now();
  if (params.queueItemId) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'in_progress',
           updated_at = GREATEST(updated_at, $2)
       WHERE id = $1 AND status IN ('queued', 'reimport')`,
      [params.queueItemId, now],
    );
    if ((res.rowCount || 0) > 0) return res.rowCount || 0;
  }
  if (params.title && params.author) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'in_progress',
           updated_at = GREATEST(updated_at, $3)
       WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))
         AND LOWER(TRIM(author)) = LOWER(TRIM($2))
         AND status IN ('queued', 'reimport')`,
      [params.title, params.author, now],
    );
    return res.rowCount || 0;
  }
  return 0;
}

/**
 * Reverts matching `in_progress` or `reimport` items in Neon back to `queued`.
 */
export async function markImportQueueMatchingBookQueuedInNeon(params: {
  queueItemId?: string | null;
  title?: string;
  author?: string;
}): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const now = Date.now();
  if (params.queueItemId) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'queued',
           updated_at = GREATEST(updated_at, $2)
       WHERE id = $1 AND status IN ('in_progress', 'reimport')`,
      [params.queueItemId, now],
    );
    if ((res.rowCount || 0) > 0) return res.rowCount || 0;
  }
  if (params.title && params.author) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'queued',
           updated_at = GREATEST(updated_at, $3)
       WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))
         AND LOWER(TRIM(author)) = LOWER(TRIM($2))
         AND status IN ('in_progress', 'reimport')`,
      [params.title, params.author, now],
    );
    return res.rowCount || 0;
  }
  return 0;
}

/**
 * Moves matching queued or in_progress items in Neon to `reimport` when moved to Reimport Error category.
 */
export async function markImportQueueMatchingBookReimportInNeon(params: {
  queueItemId?: string | null;
  title?: string;
  author?: string;
}): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const now = Date.now();
  if (params.queueItemId) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'reimport',
           updated_at = GREATEST(updated_at, $2)
       WHERE id = $1 AND status IN ('queued', 'in_progress')`,
      [params.queueItemId, now],
    );
    if ((res.rowCount || 0) > 0) return res.rowCount || 0;
  }
  if (params.title && params.author) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'reimport',
           updated_at = GREATEST(updated_at, $3)
       WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))
         AND LOWER(TRIM(author)) = LOWER(TRIM($2))
         AND status IN ('queued', 'in_progress')`,
      [params.title, params.author, now],
    );
    return res.rowCount || 0;
  }
  return 0;
}

const PLACEHOLDER_IMPORT_AUTHORS = new Set([
  '',
  'unknown',
  'unknown author',
  'anonymous',
  'public domain',
  'wikisource',
  'wikisource public domain',
  'project gutenberg',
  'internet archive',
  'standard ebooks',
]);

function isPlaceholderImportAuthor(author?: string | null): boolean {
  const norm = String(author || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return PLACEHOLDER_IMPORT_AUTHORS.has(norm);
}

/**
 * Automatically marks matching queued/in_progress/reimport items in Neon as `imported` once a book is published.
 */
export async function markImportQueueMatchingBookImportedInNeon(params: {
  queueItemId?: string | null;
  novelId: string;
  title?: string;
  author?: string;
}): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const now = Date.now();
  if (params.queueItemId) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'imported',
           imported_novel_id = $2,
           pinned = FALSE,
           pinned_at = NULL,
           updated_at = GREATEST(updated_at, $3)
       WHERE id = $1 AND status IN ('queued', 'in_progress', 'reimport')`,
      [params.queueItemId, params.novelId, now],
    );
    if ((res.rowCount || 0) > 0) return res.rowCount || 0;
  }
  if (params.title && params.author && !isPlaceholderImportAuthor(params.author)) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'imported',
           imported_novel_id = $3,
           pinned = FALSE,
           pinned_at = NULL,
           updated_at = GREATEST(updated_at, $4)
       WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))
         AND LOWER(TRIM(author)) = LOWER(TRIM($2))
         AND status IN ('queued', 'in_progress', 'reimport')`,
      [params.title, params.author, params.novelId, now],
    );
    if ((res.rowCount || 0) > 0) return res.rowCount || 0;
  }
  if (params.title && params.title.trim()) {
    const candidates = await queryWithRetry<{ id: string }>(
      `SELECT id
       FROM import_queue_items
       WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))
         AND status IN ('queued', 'in_progress', 'reimport')
       LIMIT 3`,
      [params.title],
    );
    if (
      candidates.rows.length === 1 ||
      (candidates.rows.length > 0 && isPlaceholderImportAuthor(params.author))
    ) {
      const targetIds = candidates.rows.map((r) => r.id);
      const res = await queryWithRetry(
        `UPDATE import_queue_items
         SET status = 'imported',
             imported_novel_id = $2,
             pinned = FALSE,
             pinned_at = NULL,
             updated_at = GREATEST(updated_at, $3)
         WHERE id = ANY($1::text[])
           AND status IN ('queued', 'in_progress', 'reimport')`,
        [targetIds, params.novelId, now],
      );
      return res.rowCount || 0;
    }
  }
  return 0;
}

export interface ImportedBookArchiveTarget {
  novelId?: string;
  queueItemId?: string;
  title: string;
  author: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
}

/**
 * Archives lingering non-imported queue records (`queued`, `in_progress`, `reimport`)
 * associated with already-imported books while keeping every active book live in the
 * library and preserved in the Imported (completed) list.
 *
 * If a book has no `imported` queue row yet and `novelId` is known, its primary
 * matching non-imported row is promoted to `imported` (so it stays in Imported and
 * leaves Queued/In Process/Reimport), and any extra duplicate rows are archived.
 */
export async function archiveAssociatedQueueItemsForImportedBooksInNeon(
  books: ImportedBookArchiveTarget[],
): Promise<{ archivedQueueItems: number; promotedQueueItems: number }> {
  if (books.length === 0) return { archivedQueueItems: 0, promotedQueueItems: 0 };
  if (!(await ensureImportNeonSchema())) {
    return { archivedQueueItems: 0, promotedQueueItems: 0 };
  }

  const allRows = await listImportQueueItemsFromNeon(5000);
  const nonArchivedRows = allRows.filter((row) => row.status !== 'archived');

  const doesRowMatchBook = (
    row: NeonImportQueueRow,
    book: ImportedBookArchiveTarget,
  ): boolean => {
    const cleanRowNovelId =
      row.importedNovelId && row.importedNovelId !== 'hugo-and-nebula-masters'
        ? row.importedNovelId
        : undefined;
    if (book.novelId && cleanRowNovelId && book.novelId === cleanRowNovelId) {
      return true;
    }
    if (
      book.queueItemId &&
      !book.queueItemId.startsWith('reimported_') &&
      !book.queueItemId.startsWith('archived_lib_') &&
      !book.queueItemId.startsWith('inproc_') &&
      row.id === book.queueItemId
    ) {
      return true;
    }
    if (book.wikidataId && row.wikidataId && book.wikidataId === row.wikidataId) {
      return true;
    }
    if (
      book.openLibraryWorkId &&
      row.openLibraryWorkId &&
      book.openLibraryWorkId === row.openLibraryWorkId
    ) {
      return true;
    }

    const rowTitleNorm = row.title.trim().toLowerCase().replace(/\s+/g, ' ');
    const bookTitleNorm = book.title.trim().toLowerCase().replace(/\s+/g, ' ');
    const rowAuthorNorm = row.author.trim().toLowerCase().replace(/\s+/g, ' ');
    const bookAuthorNorm = book.author.trim().toLowerCase().replace(/\s+/g, ' ');
    if (rowTitleNorm && bookTitleNorm && rowTitleNorm === bookTitleNorm) {
      if (
        rowAuthorNorm === bookAuthorNorm ||
        isPlaceholderImportAuthor(row.author) ||
        isPlaceholderImportAuthor(book.author)
      ) {
        return true;
      }
      const rowSurname = extractAuthorSurname(row.author);
      const bookSurname = extractAuthorSurname(book.author);
      if (rowSurname && bookSurname && rowSurname === bookSurname) {
        return true;
      }
    }

    const rowCanon = canonicalizeBookTitle(row.title, row.author).key;
    const bookCanon = canonicalizeBookTitle(book.title, book.author).key;
    if (rowCanon && bookCanon && rowCanon === bookCanon) {
      if (
        rowAuthorNorm === bookAuthorNorm ||
        isPlaceholderImportAuthor(row.author) ||
        isPlaceholderImportAuthor(book.author)
      ) {
        return true;
      }
      const rowSurname = extractAuthorSurname(row.author);
      const bookSurname = extractAuthorSurname(book.author);
      if (rowSurname && bookSurname && rowSurname === bookSurname) {
        return true;
      }
    }
    return false;
  };

  const toPromote = new Map<string, string>(); // rowId -> novelId
  const toArchive = new Set<string>();

  for (const book of books) {
    const matching = nonArchivedRows.filter((row) => doesRowMatchBook(row, book));
    if (matching.length === 0) continue;

    const alreadyImported = matching.some((row) => row.status === 'imported');
    const staleRows = matching.filter(
      (row) =>
        row.status === 'queued' ||
        row.status === 'in_progress' ||
        row.status === 'reimport',
    );
    if (staleRows.length === 0) continue;

    let keeperId: string | null = null;
    if (!alreadyImported && book.novelId) {
      const preferred =
        staleRows.find((r) => book.queueItemId && r.id === book.queueItemId) || staleRows[0];
      keeperId = preferred.id;
      toPromote.set(keeperId, book.novelId);
    }

    for (const stale of staleRows) {
      if (stale.id === keeperId) continue;
      if (!toPromote.has(stale.id)) {
        toArchive.add(stale.id);
      }
    }
  }

  const now = Date.now();
  let promotedQueueItems = 0;
  let archivedQueueItems = 0;

  for (const [rowId, novelId] of toPromote.entries()) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'imported',
           imported_novel_id = COALESCE(NULLIF(imported_novel_id, ''), $2),
           pinned = FALSE,
           pinned_at = NULL,
           updated_at = GREATEST(updated_at, $3)
       WHERE id = $1 AND status IN ('queued', 'in_progress', 'reimport')`,
      [rowId, novelId, now],
    );
    promotedQueueItems += res.rowCount || 0;
  }

  const archiveIds = Array.from(toArchive);
  if (archiveIds.length > 0) {
    const res = await queryWithRetry(
      `UPDATE import_queue_items
       SET status = 'archived',
           pinned = FALSE,
           pinned_at = NULL,
           updated_at = GREATEST(updated_at, $2)
       WHERE id = ANY($1::text[])
         AND status IN ('queued', 'in_progress', 'reimport')`,
      [archiveIds, now],
    );
    archivedQueueItems = res.rowCount || 0;
  }

  return { archivedQueueItems, promotedQueueItems };
}

// ============================================================================
// 2. IMPORTED NOVELS CATALOG (replaces Firestore `imported_novels` + S3 manifest primary)
// ============================================================================

function mapRowToImportedCatalogRecord(row: any): ImportedCatalogRecord {
  const metadata =
    row.metadata && typeof row.metadata === 'object'
      ? { ...row.metadata, id: String(row.id) }
      : {
          id: String(row.id),
          title: String(row.title || row.id),
          author: String(row.author || 'Unknown Author'),
          year: '',
          description: '',
          coverImage: '',
          accentColor: '#5c4d3c',
        };
  const rec: ImportedCatalogRecord = {
    id: String(row.id),
    metadata,
    storageMode: row.storage_mode === 'firestore' ? 'firestore' : 's3',
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
  if (row.short_overview) rec.shortOverview = String(row.short_overview);
  if (row.page_counts && typeof row.page_counts === 'object') {
    rec.pageCounts = row.page_counts;
  }
  if (row.data_version) rec.dataVersion = String(row.data_version);
  if (typeof row.greatest_books_score === 'number') {
    rec.greatestBooksScore = row.greatest_books_score;
  }
  if (typeof row.greatest_author_score === 'number') {
    rec.greatestAuthorScore = row.greatest_author_score;
  }
  if (typeof row.character_count === 'number') rec.characterCount = row.character_count;
  if (typeof row.chapter_count === 'number') rec.chapterCount = row.chapter_count;
  if (typeof row.abridged_chapter_count === 'number') {
    rec.abridgedChapterCount = row.abridged_chapter_count;
  }
  if (typeof row.word_count === 'number') rec.wordCount = row.word_count;
  if (row.imported_by_uid) rec.importedByUid = String(row.imported_by_uid);
  if (row.created_at) rec.createdAt = String(row.created_at);
  return rec;
}

export async function listImportedNovelsFromNeon(): Promise<ImportedCatalogRecord[]> {
  if (!(await ensureImportNeonSchema())) return [];
  const res = await queryWithRetry(
    `SELECT id, title, author, storage_mode, data_version, greatest_books_score,
            greatest_author_score, character_count, chapter_count, abridged_chapter_count,
            word_count, short_overview, page_counts, metadata, imported_by_uid,
            created_at, updated_at
     FROM imported_novels
     ORDER BY updated_at DESC, id ASC`,
  );
  return res.rows.map(mapRowToImportedCatalogRecord);
}

export async function getImportedNovelFromNeon(
  novelId: string,
): Promise<ImportedCatalogRecord | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const id = String(novelId || '').trim();
  if (!id) return null;
  const res = await queryWithRetry(
    `SELECT id, title, author, storage_mode, data_version, greatest_books_score,
            greatest_author_score, character_count, chapter_count, abridged_chapter_count,
            word_count, short_overview, page_counts, metadata, imported_by_uid,
            created_at, updated_at
     FROM imported_novels
     WHERE id = $1
     LIMIT 1`,
    [id],
  );
  if (!res.rows[0]) return null;
  return mapRowToImportedCatalogRecord(res.rows[0]);
}

export async function countImportedNovelsInNeon(): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const res = await queryWithRetry<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM imported_novels`,
  );
  return Number(res.rows[0]?.cnt || 0);
}

export async function upsertImportedNovelInNeon(
  record: ImportedCatalogRecord,
): Promise<ImportedCatalogRecord> {
  await ensureImportNeonSchema();
  const id = String(record.id || record.metadata?.id || '').trim();
  const nowIso = new Date().toISOString();
  const updatedAt = record.updatedAt || nowIso;
  const createdAt = record.createdAt || updatedAt;
  const title = String(record.metadata?.title || id).slice(0, 240);
  const author = String(record.metadata?.author || 'Unknown Author').slice(0, 180);

  const res = await queryWithRetry(
    `INSERT INTO imported_novels (
       id, title, author, storage_mode, data_version, greatest_books_score,
       greatest_author_score, character_count, chapter_count, abridged_chapter_count,
       word_count, short_overview, page_counts, metadata, imported_by_uid,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10,
       $11, $12, $13::jsonb, $14::jsonb, $15,
       $16, $17
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       author = EXCLUDED.author,
       storage_mode = EXCLUDED.storage_mode,
       data_version = COALESCE(EXCLUDED.data_version, imported_novels.data_version),
       greatest_books_score = COALESCE(EXCLUDED.greatest_books_score, imported_novels.greatest_books_score),
       greatest_author_score = COALESCE(EXCLUDED.greatest_author_score, imported_novels.greatest_author_score),
       character_count = COALESCE(EXCLUDED.character_count, imported_novels.character_count),
       chapter_count = COALESCE(EXCLUDED.chapter_count, imported_novels.chapter_count),
       abridged_chapter_count = COALESCE(EXCLUDED.abridged_chapter_count, imported_novels.abridged_chapter_count),
       word_count = COALESCE(EXCLUDED.word_count, imported_novels.word_count),
       short_overview = COALESCE(EXCLUDED.short_overview, imported_novels.short_overview),
       page_counts = COALESCE(EXCLUDED.page_counts, imported_novels.page_counts),
       metadata = EXCLUDED.metadata,
       imported_by_uid = COALESCE(EXCLUDED.imported_by_uid, imported_novels.imported_by_uid),
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      id,
      title,
      author,
      record.storageMode === 'firestore' ? 'firestore' : 's3',
      record.dataVersion ?? null,
      typeof record.greatestBooksScore === 'number' ? Math.round(record.greatestBooksScore) : null,
      typeof record.greatestAuthorScore === 'number' ? Math.round(record.greatestAuthorScore) : null,
      typeof record.characterCount === 'number' ? Math.round(record.characterCount) : null,
      typeof record.chapterCount === 'number' ? Math.round(record.chapterCount) : null,
      typeof record.abridgedChapterCount === 'number'
        ? Math.round(record.abridgedChapterCount)
        : null,
      typeof record.wordCount === 'number' ? Math.round(record.wordCount) : null,
      record.shortOverview ?? null,
      record.pageCounts ? JSON.stringify(record.pageCounts) : null,
      JSON.stringify({ ...record.metadata, id }),
      record.importedByUid ?? null,
      createdAt,
      updatedAt,
    ],
  );
  return mapRowToImportedCatalogRecord(res.rows[0]);
}

export async function updateImportedNovelCoverInNeon(
  novelId: string,
  coverUrl: string,
): Promise<boolean> {
  if (!(await ensureImportNeonSchema())) return false;
  const id = String(novelId || '').trim();
  const url = String(coverUrl || '').trim();
  if (!id || !url) return false;
  const nowIso = new Date().toISOString();
  const res = await queryWithRetry(
    `UPDATE imported_novels
     SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{coverImage}', to_jsonb($2::text), true),
         updated_at = $3
     WHERE id = $1
     RETURNING id`,
    [id, url, nowIso],
  );
  return (res.rowCount ?? res.rows.length) > 0;
}

export async function bulkUpsertImportedNovelsInNeon(
  records: ImportedCatalogRecord[],
): Promise<number> {
  if (records.length === 0) return 0;
  await ensureImportNeonSchema();
  return withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      let count = 0;
      const nowIso = new Date().toISOString();
      for (const record of records) {
        const id = String(record.id || record.metadata?.id || '').trim();
        if (!id || !record.metadata) continue;
        const updatedAt = record.updatedAt || nowIso;
        const createdAt = record.createdAt || updatedAt;
        const title = String(record.metadata.title || id).slice(0, 240);
        const author = String(record.metadata.author || 'Unknown Author').slice(0, 180);
        await client.query(
          `INSERT INTO imported_novels (
             id, title, author, storage_mode, data_version, greatest_books_score,
             greatest_author_score, character_count, chapter_count, abridged_chapter_count,
             word_count, short_overview, page_counts, metadata, imported_by_uid,
             created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13::jsonb, $14::jsonb, $15,
             $16, $17
           )
           ON CONFLICT (id) DO UPDATE SET
             title = CASE WHEN EXCLUDED.updated_at >= imported_novels.updated_at OR (EXCLUDED.storage_mode = 's3' AND imported_novels.storage_mode <> 's3') THEN EXCLUDED.title ELSE imported_novels.title END,
             author = CASE WHEN EXCLUDED.updated_at >= imported_novels.updated_at OR (EXCLUDED.storage_mode = 's3' AND imported_novels.storage_mode <> 's3') THEN EXCLUDED.author ELSE imported_novels.author END,
             storage_mode = CASE WHEN EXCLUDED.storage_mode = 's3' THEN 's3' ELSE imported_novels.storage_mode END,
             data_version = COALESCE(EXCLUDED.data_version, imported_novels.data_version),
             greatest_books_score = COALESCE(EXCLUDED.greatest_books_score, imported_novels.greatest_books_score),
             greatest_author_score = COALESCE(EXCLUDED.greatest_author_score, imported_novels.greatest_author_score),
             character_count = COALESCE(EXCLUDED.character_count, imported_novels.character_count),
             chapter_count = COALESCE(EXCLUDED.chapter_count, imported_novels.chapter_count),
             abridged_chapter_count = COALESCE(EXCLUDED.abridged_chapter_count, imported_novels.abridged_chapter_count),
             word_count = COALESCE(EXCLUDED.word_count, imported_novels.word_count),
             short_overview = COALESCE(EXCLUDED.short_overview, imported_novels.short_overview),
             page_counts = COALESCE(EXCLUDED.page_counts, imported_novels.page_counts),
             metadata = CASE WHEN EXCLUDED.updated_at >= imported_novels.updated_at OR (EXCLUDED.storage_mode = 's3' AND imported_novels.storage_mode <> 's3') THEN EXCLUDED.metadata ELSE imported_novels.metadata END,
             imported_by_uid = COALESCE(EXCLUDED.imported_by_uid, imported_novels.imported_by_uid),
             updated_at = GREATEST(imported_novels.updated_at, EXCLUDED.updated_at)`,
          [
            id,
            title,
            author,
            record.storageMode === 'firestore' ? 'firestore' : 's3',
            record.dataVersion ?? null,
            typeof record.greatestBooksScore === 'number'
              ? Math.round(record.greatestBooksScore)
              : null,
            typeof record.greatestAuthorScore === 'number'
              ? Math.round(record.greatestAuthorScore)
              : null,
            typeof record.characterCount === 'number' ? Math.round(record.characterCount) : null,
            typeof record.chapterCount === 'number' ? Math.round(record.chapterCount) : null,
            typeof record.abridgedChapterCount === 'number'
              ? Math.round(record.abridgedChapterCount)
              : null,
            typeof record.wordCount === 'number' ? Math.round(record.wordCount) : null,
            record.shortOverview ?? null,
            record.pageCounts ? JSON.stringify(record.pageCounts) : null,
            JSON.stringify({ ...record.metadata, id }),
            record.importedByUid ?? null,
            createdAt,
            updatedAt,
          ],
        );
        count += 1;
      }
      await client.query('COMMIT');
      return count;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function deleteImportedNovelFromNeon(novelId: string): Promise<boolean> {
  if (!(await ensureImportNeonSchema())) return false;
  const res = await queryWithRetry(`DELETE FROM imported_novels WHERE id = $1`, [novelId]);
  return (res.rowCount || 0) > 0;
}

// ============================================================================
// 3. ARCHIVED BOOKS
// ============================================================================

export async function loadArchivedBooksStateFromNeon(): Promise<NeonArchivedBooksState | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{ novel_id: string; archived_at: string }>(
    `SELECT novel_id, archived_at FROM archived_books ORDER BY archived_at DESC, novel_id ASC`,
  );
  if (res.rows.length === 0) return null;
  const archivedIds: string[] = [];
  const archivedAt: Record<string, string> = {};
  let latest = '';
  for (const row of res.rows) {
    archivedIds.push(row.novel_id);
    archivedAt[row.novel_id] = row.archived_at;
    if (row.archived_at > latest) latest = row.archived_at;
  }
  return {
    version: 1,
    updatedAt: latest || new Date().toISOString(),
    archivedIds,
    archivedAt,
  };
}

export async function saveArchivedBooksStateInNeon(
  state: NeonArchivedBooksState,
): Promise<NeonArchivedBooksState> {
  await ensureImportNeonSchema();
  const nowIso = new Date().toISOString();
  const uniqueIds = Array.from(new Set(state.archivedIds));
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(`DELETE FROM archived_books`);
      for (const novelId of uniqueIds) {
        const ts = state.archivedAt[novelId] || nowIso;
        await client.query(
          `INSERT INTO archived_books (novel_id, archived_at) VALUES ($1, $2)
           ON CONFLICT (novel_id) DO UPDATE SET archived_at = EXCLUDED.archived_at`,
          [novelId, ts],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
  return {
    version: 1,
    updatedAt: nowIso,
    archivedIds: uniqueIds,
    archivedAt: state.archivedAt,
  };
}

// ============================================================================
// 4. REIMPORT QUEUE STATE (replaces S3 `import-scratch/reimport-queue.json`)
// ============================================================================

export async function loadReimportQueueStateFromNeon(): Promise<NeonReimportQueueState | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{
    custom_items: any;
    dismissed_ids: any;
    completed_ids: any;
    updated_at: string;
  }>(
    `SELECT custom_items, dismissed_ids, completed_ids, updated_at
     FROM reimport_queue_state
     WHERE id = 'default'`,
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    version: 1,
    updatedAt: row.updated_at || new Date().toISOString(),
    customItems: Array.isArray(row.custom_items) ? row.custom_items : [],
    dismissedIds: Array.isArray(row.dismissed_ids) ? row.dismissed_ids : [],
    completedIds:
      row.completed_ids && typeof row.completed_ids === 'object' && !Array.isArray(row.completed_ids)
        ? row.completed_ids
        : {},
  };
}

export async function saveReimportQueueStateInNeon(
  state: NeonReimportQueueState,
): Promise<NeonReimportQueueState> {
  await ensureImportNeonSchema();
  const next: NeonReimportQueueState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    customItems: Array.isArray(state.customItems) ? state.customItems : [],
    dismissedIds: Array.isArray(state.dismissedIds) ? state.dismissedIds : [],
    completedIds: state.completedIds || {},
  };
  await queryWithRetry(
    `INSERT INTO reimport_queue_state (id, custom_items, dismissed_ids, completed_ids, updated_at)
     VALUES ('default', $1::jsonb, $2::jsonb, $3::jsonb, $4)
     ON CONFLICT (id) DO UPDATE SET
       custom_items = EXCLUDED.custom_items,
       dismissed_ids = EXCLUDED.dismissed_ids,
       completed_ids = EXCLUDED.completed_ids,
       updated_at = EXCLUDED.updated_at`,
    [
      JSON.stringify(next.customItems),
      JSON.stringify(next.dismissedIds),
      JSON.stringify(next.completedIds),
      next.updatedAt,
    ],
  );
  return next;
}

// ============================================================================
// 5. IMPORT ERROR QUEUE (replaces S3 `import-scratch/error-queue.json`)
// ============================================================================

export async function loadImportErrorQueueFromNeon<T = any>(
  maxEntries = 300,
): Promise<{ exists: boolean; updatedAt: string; entries: T[] }> {
  if (!(await ensureImportNeonSchema())) {
    return { exists: false, updatedAt: new Date().toISOString(), entries: [] };
  }
  const res = await queryWithRetry<{ payload: T; updated_at: string }>(
    `SELECT payload, updated_at
     FROM import_error_queue
     ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, updated_at DESC
     LIMIT $1`,
    [Math.max(1, Math.min(1000, maxEntries))],
  );
  if (res.rows.length === 0) {
    return { exists: false, updatedAt: new Date().toISOString(), entries: [] };
  }
  const latestMs = Math.max(...res.rows.map((r) => Number(r.updated_at || 0)));
  return {
    exists: true,
    updatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : new Date().toISOString(),
    entries: res.rows.map((r) => r.payload),
  };
}

export async function saveImportErrorQueueInNeon<
  T extends {
    id: string;
    jobId?: string;
    novelId?: string;
    status: string;
    kind: string;
    code: string;
    message: string;
    createdAt?: number;
    updatedAt?: number;
  },
>(entries: T[]): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  const now = Date.now();
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      const keepIds = entries.map((e) => e.id);
      if (keepIds.length === 0) {
        await client.query(`DELETE FROM import_error_queue`);
      } else {
        await client.query(
          `DELETE FROM import_error_queue WHERE NOT (id = ANY($1::text[]))`,
          [keepIds],
        );
      }
      for (const entry of entries) {
        await client.query(
          `INSERT INTO import_error_queue (
             id, job_id, novel_id, status, kind, code, message, payload, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
           ON CONFLICT (id) DO UPDATE SET
             job_id = EXCLUDED.job_id,
             novel_id = EXCLUDED.novel_id,
             status = EXCLUDED.status,
             kind = EXCLUDED.kind,
             code = EXCLUDED.code,
             message = EXCLUDED.message,
             payload = EXCLUDED.payload,
             updated_at = EXCLUDED.updated_at`,
          [
            entry.id,
            entry.jobId ?? null,
            entry.novelId ?? null,
            entry.status || 'open',
            entry.kind || 'runtime',
            entry.code || 'UNKNOWN',
            entry.message || '',
            JSON.stringify(entry),
            Number(entry.createdAt || now),
            Number(entry.updatedAt || now),
          ],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

// ============================================================================
// 6. IMPORT JOBS (replaces S3 `ListObjectsV2` scans of plan.json & status-archive)
// ============================================================================

export async function saveImportJobInNeon(params: {
  jobId: string;
  novelId?: string;
  title?: string;
  author?: string;
  status?: string;
  stage?: string;
  isReimport?: boolean;
  progressPercent?: number;
  completedChapters?: number;
  totalChapters?: number;
  actualCostUsd?: number;
  hasScratchCheckpoint?: boolean;
  invalidatedAt?: number | null;
  startedAt?: number;
  updatedAt?: number;
  planJson?: unknown;
  statusJson?: unknown;
}): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  const now = Date.now();
  await queryWithRetry(
    `INSERT INTO import_jobs (
       job_id, novel_id, title, author, status, stage, is_reimport,
       progress_percent, completed_chapters, total_chapters, actual_cost_usd,
       has_scratch_checkpoint, invalidated_at, started_at, updated_at,
       plan_json, status_json
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $10, $11,
       $12, $13, $14, $15,
       $16::jsonb, $17::jsonb
     )
     ON CONFLICT (job_id) DO UPDATE SET
       novel_id = COALESCE(NULLIF(EXCLUDED.novel_id, ''), import_jobs.novel_id),
       title = COALESCE(NULLIF(EXCLUDED.title, ''), import_jobs.title),
       author = COALESCE(NULLIF(EXCLUDED.author, ''), import_jobs.author),
       status = EXCLUDED.status,
       stage = EXCLUDED.stage,
       is_reimport = EXCLUDED.is_reimport,
       progress_percent = EXCLUDED.progress_percent,
       completed_chapters = EXCLUDED.completed_chapters,
       total_chapters = EXCLUDED.total_chapters,
       actual_cost_usd = EXCLUDED.actual_cost_usd,
       has_scratch_checkpoint = EXCLUDED.has_scratch_checkpoint,
       invalidated_at = EXCLUDED.invalidated_at,
       updated_at = EXCLUDED.updated_at,
       plan_json = COALESCE(EXCLUDED.plan_json, import_jobs.plan_json),
       status_json = COALESCE(EXCLUDED.status_json, import_jobs.status_json)`,
    [
      params.jobId,
      params.novelId || '',
      params.title || '',
      params.author || '',
      params.status || 'queued',
      params.stage || 'queued',
      Boolean(params.isReimport),
      Math.round(Number(params.progressPercent || 0)),
      Math.round(Number(params.completedChapters || 0)),
      Math.round(Number(params.totalChapters || 0)),
      Number(params.actualCostUsd || 0),
      params.hasScratchCheckpoint !== false,
      params.invalidatedAt ?? null,
      Number(params.startedAt || now),
      Number(params.updatedAt || now),
      params.planJson !== undefined ? JSON.stringify(params.planJson) : null,
      params.statusJson !== undefined ? JSON.stringify(params.statusJson) : null,
    ],
  );
}

export async function loadImportJobPlanFromNeon<T = any>(jobId: string): Promise<T | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{ plan_json: T | null }>(
    `SELECT plan_json FROM import_jobs WHERE job_id = $1`,
    [jobId],
  );
  return res.rows[0]?.plan_json ?? null;
}

export async function loadImportJobStatusFromNeon<T = any>(jobId: string): Promise<T | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{ status_json: T | null }>(
    `SELECT status_json FROM import_jobs WHERE job_id = $1`,
    [jobId],
  );
  return res.rows[0]?.status_json ?? null;
}

export async function listImportJobPlansFromNeon<T = any>(
  maxPlans = 500,
): Promise<{ count: number; plans: T[] }> {
  if (!(await ensureImportNeonSchema())) return { count: 0, plans: [] };
  const safeLimit = Math.max(1, Math.min(1500, maxPlans));
  const [totalRes, rowsRes] = await Promise.all([
    queryWithRetry<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM import_jobs`),
    queryWithRetry<{ plan_json: T }>(
      `SELECT plan_json
       FROM import_jobs
       WHERE invalidated_at IS NULL
         AND has_scratch_checkpoint = TRUE
         AND plan_json IS NOT NULL
       ORDER BY updated_at DESC, job_id DESC
       LIMIT $1`,
      [safeLimit],
    ),
  ]);
  return {
    count: Number(totalRes.rows[0]?.cnt || 0),
    plans: rowsRes.rows.map((r) => r.plan_json),
  };
}

export async function listArchivedJobStatusesFromNeon<T = any>(
  maxRecords = 250,
): Promise<{ count: number; records: T[] }> {
  if (!(await ensureImportNeonSchema())) return { count: 0, records: [] };
  const safeLimit = Math.max(1, Math.min(1000, maxRecords));
  const [totalRes, rowsRes] = await Promise.all([
    queryWithRetry<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM import_jobs`),
    queryWithRetry<{ status_json: T }>(
      `SELECT status_json
       FROM import_jobs
       WHERE invalidated_at IS NULL
         AND status_json IS NOT NULL
       ORDER BY updated_at DESC, job_id DESC
       LIMIT $1`,
      [safeLimit],
    ),
  ]);
  return {
    count: Number(totalRes.rows[0]?.cnt || 0),
    records: rowsRes.rows.map((r) => r.status_json),
  };
}

export async function deleteImportJobFromNeon(jobId: string): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await queryWithRetry(`DELETE FROM import_jobs WHERE job_id = $1`, [jobId]);
}

// ============================================================================
// 7. HEADLESS BATCH COORDINATION (state, control, history)
// ============================================================================

export async function readHeadlessBatchStateFromNeon<T = any>(): Promise<T | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{ state_json: T }>(
    `SELECT state_json FROM headless_batch_state WHERE id = 'active'`,
  );
  return res.rows[0]?.state_json ?? null;
}

export async function writeHeadlessBatchStateInNeon(state: {
  batchId: string | null;
  mode: string;
  status: string;
  ownerInstanceId?: string | null;
  ownerHeartbeatAt?: number | null;
  updatedAt: number;
}): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `INSERT INTO headless_batch_state (
       id, batch_id, mode, status, owner_instance_id, owner_heartbeat_at, state_json, updated_at
     ) VALUES ('active', $1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (id) DO UPDATE SET
       batch_id = EXCLUDED.batch_id,
       mode = EXCLUDED.mode,
       status = EXCLUDED.status,
       owner_instance_id = EXCLUDED.owner_instance_id,
       owner_heartbeat_at = EXCLUDED.owner_heartbeat_at,
       state_json = EXCLUDED.state_json,
       updated_at = EXCLUDED.updated_at`,
    [
      state.batchId ?? null,
      state.mode || 'import',
      state.status || 'idle',
      state.ownerInstanceId ?? null,
      state.ownerHeartbeatAt ?? null,
      JSON.stringify(state),
      Number(state.updatedAt || Date.now()),
    ],
  );
}

export async function readHeadlessBatchControlFromNeon(): Promise<NeonHeadlessBatchControl | null> {
  if (!(await ensureImportNeonSchema())) return null;
  const res = await queryWithRetry<{
    batch_id: string | null;
    pause_requested_at: string | null;
    resume_requested_at: string | null;
    pause_all_single_jobs_at: string | null;
    disallow_reimport_at: string | null;
    pruned_item_ids: any;
    updated_at: string;
  }>(
    `SELECT batch_id, pause_requested_at, resume_requested_at, pause_all_single_jobs_at,
            disallow_reimport_at, pruned_item_ids, updated_at
     FROM headless_batch_control
     WHERE id = 'active'`,
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    batchId: row.batch_id ?? null,
    pauseRequestedAt: row.pause_requested_at != null ? Number(row.pause_requested_at) : null,
    resumeRequestedAt: row.resume_requested_at != null ? Number(row.resume_requested_at) : null,
    pauseAllSingleJobsAt:
      row.pause_all_single_jobs_at != null ? Number(row.pause_all_single_jobs_at) : null,
    disallowReimportAt:
      row.disallow_reimport_at != null ? Number(row.disallow_reimport_at) : null,
    prunedItemIds: Array.isArray(row.pruned_item_ids)
      ? row.pruned_item_ids.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      : [],
    updatedAt: Number(row.updated_at || 0),
  };
}

export async function writeHeadlessBatchControlInNeon(
  signal: NeonHeadlessBatchControl,
): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `INSERT INTO headless_batch_control (
       id, batch_id, pause_requested_at, resume_requested_at, pause_all_single_jobs_at,
       disallow_reimport_at, pruned_item_ids, updated_at
     ) VALUES ('active', $1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (id) DO UPDATE SET
       batch_id = EXCLUDED.batch_id,
       pause_requested_at = EXCLUDED.pause_requested_at,
       resume_requested_at = EXCLUDED.resume_requested_at,
       pause_all_single_jobs_at = EXCLUDED.pause_all_single_jobs_at,
       disallow_reimport_at = EXCLUDED.disallow_reimport_at,
       pruned_item_ids = EXCLUDED.pruned_item_ids,
       updated_at = EXCLUDED.updated_at`,
    [
      signal.batchId ?? null,
      signal.pauseRequestedAt ?? null,
      signal.resumeRequestedAt ?? null,
      signal.pauseAllSingleJobsAt ?? null,
      signal.disallowReimportAt ?? null,
      JSON.stringify(signal.prunedItemIds || []),
      Number(signal.updatedAt || Date.now()),
    ],
  );
}

export async function readHeadlessBatchHistoryFromNeon<T = any>(
  maxEntries = 30,
): Promise<T[]> {
  if (!(await ensureImportNeonSchema())) return [];
  const res = await queryWithRetry<{ entry_json: T }>(
    `SELECT entry_json
     FROM headless_batch_history
     ORDER BY started_at DESC, updated_at DESC
     LIMIT $1`,
    [Math.max(1, Math.min(200, maxEntries))],
  );
  return res.rows.map((r) => r.entry_json);
}

export async function upsertHeadlessBatchHistoryInNeon<
  T extends {
    batchId: string;
    mode: string;
    status: string;
    startedAt: number;
    updatedAt: number;
    finishedAt: number | null;
    totalItems: number;
    completedCount: number;
    failedCount: number;
    totalCostUsd: number;
  },
>(entry: T, maxEntries = 30): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(
        `INSERT INTO headless_batch_history (
           batch_id, mode, status, started_at, updated_at, finished_at,
           total_items, completed_count, failed_count, total_cost_usd, entry_json
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
         ON CONFLICT (batch_id) DO UPDATE SET
           mode = EXCLUDED.mode,
           status = EXCLUDED.status,
           started_at = EXCLUDED.started_at,
           updated_at = EXCLUDED.updated_at,
           finished_at = EXCLUDED.finished_at,
           total_items = EXCLUDED.total_items,
           completed_count = EXCLUDED.completed_count,
           failed_count = EXCLUDED.failed_count,
           total_cost_usd = EXCLUDED.total_cost_usd,
           entry_json = EXCLUDED.entry_json`,
        [
          entry.batchId,
          entry.mode || 'import',
          entry.status || 'completed',
          Number(entry.startedAt || entry.updatedAt || Date.now()),
          Number(entry.updatedAt || Date.now()),
          entry.finishedAt ?? null,
          Math.round(Number(entry.totalItems || 0)),
          Math.round(Number(entry.completedCount || 0)),
          Math.round(Number(entry.failedCount || 0)),
          Number(entry.totalCostUsd || 0),
          JSON.stringify(entry),
        ],
      );
      await client.query(
        `DELETE FROM headless_batch_history
         WHERE batch_id NOT IN (
           SELECT batch_id FROM headless_batch_history
           ORDER BY started_at DESC, updated_at DESC
           LIMIT $1
         )`,
        [Math.max(1, Math.min(200, maxEntries))],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function replaceHeadlessBatchHistoryInNeon<
  T extends {
    batchId: string;
    mode: string;
    status: string;
    startedAt: number;
    updatedAt: number;
    finishedAt: number | null;
    totalItems: number;
    completedCount: number;
    failedCount: number;
    totalCostUsd: number;
  },
>(entries: T[]): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(`DELETE FROM headless_batch_history`);
      for (const entry of entries) {
        await client.query(
          `INSERT INTO headless_batch_history (
             batch_id, mode, status, started_at, updated_at, finished_at,
             total_items, completed_count, failed_count, total_cost_usd, entry_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
           ON CONFLICT (batch_id) DO UPDATE SET
             mode = EXCLUDED.mode,
             status = EXCLUDED.status,
             started_at = EXCLUDED.started_at,
             updated_at = EXCLUDED.updated_at,
             finished_at = EXCLUDED.finished_at,
             total_items = EXCLUDED.total_items,
             completed_count = EXCLUDED.completed_count,
             failed_count = EXCLUDED.failed_count,
             total_cost_usd = EXCLUDED.total_cost_usd,
             entry_json = EXCLUDED.entry_json`,
          [
            entry.batchId,
            entry.mode || 'import',
            entry.status || 'completed',
            Number(entry.startedAt || entry.updatedAt || Date.now()),
            Number(entry.updatedAt || Date.now()),
            entry.finishedAt ?? null,
            Math.round(Number(entry.totalItems || 0)),
            Math.round(Number(entry.completedCount || 0)),
            Math.round(Number(entry.failedCount || 0)),
            Number(entry.totalCostUsd || 0),
            JSON.stringify(entry),
          ],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}
