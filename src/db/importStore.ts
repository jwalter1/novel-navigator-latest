import crypto from 'crypto';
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
  `CREATE TABLE IF NOT EXISTS import_queue_deleted_ids (
    id TEXT PRIMARY KEY,
    deleted_at BIGINT NOT NULL
  )`,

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

  `CREATE TABLE IF NOT EXISTS import_worker_instances (
    instance_id TEXT PRIMARY KEY,
    hostname TEXT NOT NULL DEFAULT '',
    active_slots INTEGER NOT NULL DEFAULT 0,
    max_slots INTEGER NOT NULL DEFAULT 3,
    active_batch_id TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    started_at BIGINT NOT NULL,
    last_heartbeat_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS import_worker_instances_heartbeat_idx ON import_worker_instances (last_heartbeat_at DESC)`,

  `CREATE TABLE IF NOT EXISTS headless_batch_items (
    batch_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    owner_instance_id TEXT,
    lease_expires_at BIGINT,
    job_id TEXT,
    book_lock_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
    entry_json JSONB NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (batch_id, item_id)
  )`,
  `CREATE INDEX IF NOT EXISTS headless_batch_items_claim_idx ON headless_batch_items (batch_id, status, position ASC)`,
  `CREATE INDEX IF NOT EXISTS headless_batch_items_lease_idx ON headless_batch_items (batch_id, lease_expires_at)`,

  `CREATE TABLE IF NOT EXISTS import_distributed_locks (
    lock_key TEXT PRIMARY KEY,
    owner_instance_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    job_id TEXT,
    title TEXT,
    lease_expires_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS import_distributed_locks_owner_idx ON import_distributed_locks (owner_instance_id, owner_id)`,
  `CREATE INDEX IF NOT EXISTS import_distributed_locks_expiry_idx ON import_distributed_locks (lease_expires_at)`,

  `CREATE TABLE IF NOT EXISTS import_analysis_sessions (
    token TEXT PRIMARY KEY,
    payload_json JSONB NOT NULL,
    epub_base64 TEXT,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS import_analysis_sessions_expires_idx ON import_analysis_sessions (expires_at)`,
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

export async function hasAnyImportQueueItemsInNeon(): Promise<boolean> {
  if (!(await ensureImportNeonSchema())) return false;
  const res = await queryWithRetry(`SELECT 1 FROM import_queue_items LIMIT 1`);
  return res.rows.length > 0;
}

export async function isImportQueueIdDeletedInNeon(id: string): Promise<boolean> {
  if (!id || !(await ensureImportNeonSchema())) return false;
  const res = await queryWithRetry(
    `SELECT 1 FROM import_queue_deleted_ids WHERE id = $1 LIMIT 1`,
    [id],
  );
  return res.rows.length > 0;
}

export async function getDeletedImportQueueIdsFromNeon(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0 || !(await ensureImportNeonSchema())) return new Set();
  const res = await queryWithRetry<{ id: string }>(
    `SELECT id FROM import_queue_deleted_ids WHERE id = ANY($1::text[])`,
    [ids],
  );
  return new Set(res.rows.map((r) => r.id));
}

export async function deleteImportQueueItemFromNeon(id: string): Promise<boolean> {
  if (!(await ensureImportNeonSchema())) return false;
  const now = Date.now();
  await queryWithRetry(
    `INSERT INTO import_queue_deleted_ids (id, deleted_at)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET deleted_at = GREATEST(import_queue_deleted_ids.deleted_at, EXCLUDED.deleted_at)`,
    [id, now],
  );
  const res = await queryWithRetry(`DELETE FROM import_queue_items WHERE id = $1`, [id]);
  return (res.rowCount || 0) > 0;
}

export async function batchDeleteImportQueueItemsFromNeon(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  if (!(await ensureImportNeonSchema())) return [];
  const now = Date.now();
  await queryWithRetry(
    `INSERT INTO import_queue_deleted_ids (id, deleted_at)
     SELECT UNNEST($1::text[]), $2
     ON CONFLICT (id) DO UPDATE SET deleted_at = GREATEST(import_queue_deleted_ids.deleted_at, EXCLUDED.deleted_at)`,
    [ids, now],
  );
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

// ============================================================================
// Multi-Container Distributed Import Coordination (Neon PostgreSQL)
// ============================================================================

export interface NeonWorkerInstanceRow {
  instanceId: string;
  hostname: string;
  activeSlots: number;
  maxSlots: number;
  activeBatchId: string | null;
  status: 'ready' | 'busy' | 'draining';
  startedAt: number;
  lastHeartbeatAt: number;
}

export interface NeonDistributedLockConflict {
  lockKey: string;
  ownerInstanceId: string;
  ownerId: string;
  jobId: string | null;
  title: string | null;
  leaseExpiresAt: number;
}

export interface NeonDistributedLockAcquireResult {
  acquired: boolean;
  conflict?: NeonDistributedLockConflict;
}

export interface NeonHeadlessBatchItemRecord<T = any> {
  batchId: string;
  itemId: string;
  position: number;
  status: string;
  ownerInstanceId: string | null;
  leaseExpiresAt: number | null;
  jobId: string | null;
  bookLockKeys: string[];
  entry: T;
  updatedAt: number;
}

export interface NeonAnalysisSessionRecord<T = any> {
  token: string;
  payload: T;
  epubBase64: string | null;
  createdAt: number;
  expiresAt: number;
}

/**
 * Exposes the list of DDL relation names for verification and invariant testing.
 */
export function getImportStoreRequiredRelations(): string[] {
  return [...IMPORT_STORE_REQUIRED_RELATIONS];
}

/**
 * Deterministic 2x32-bit FNV-1a hash helper for PostgreSQL lock namespaces.
 */
export function hashDistributedLockKey(lockName: string): [number, number] {
  const input = String(lockName || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i * 31) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return [h1 | 0, h2 | 0];
}

// ---------------------------------------------------------------------------
// 1. Worker Instance Heartbeat Registry (`import_worker_instances`)
// ---------------------------------------------------------------------------

export async function upsertWorkerInstanceHeartbeatInNeon(
  row: NeonWorkerInstanceRow,
): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  const now = Number(row.lastHeartbeatAt || Date.now());
  await queryWithRetry(
    `INSERT INTO import_worker_instances (
       instance_id, hostname, active_slots, max_slots, active_batch_id,
       status, started_at, last_heartbeat_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (instance_id) DO UPDATE SET
       hostname = EXCLUDED.hostname,
       active_slots = EXCLUDED.active_slots,
       max_slots = EXCLUDED.max_slots,
       active_batch_id = EXCLUDED.active_batch_id,
       status = EXCLUDED.status,
       last_heartbeat_at = EXCLUDED.last_heartbeat_at`,
    [
      row.instanceId,
      String(row.hostname || '').slice(0, 200),
      Math.max(0, Math.round(Number(row.activeSlots || 0))),
      Math.max(1, Math.round(Number(row.maxSlots || 1))),
      row.activeBatchId || null,
      row.status || 'ready',
      Number(row.startedAt || now),
      now,
    ],
  );
}

export async function listLiveWorkerInstancesFromNeon(
  staleThresholdMs = 45_000,
): Promise<NeonWorkerInstanceRow[]> {
  if (!(await ensureImportNeonSchema())) return [];
  const cutoff = Date.now() - Math.max(5_000, staleThresholdMs);
  const res = await queryWithRetry<{
    instance_id: string;
    hostname: string;
    active_slots: number;
    max_slots: number;
    active_batch_id: string | null;
    status: string;
    started_at: string | number;
    last_heartbeat_at: string | number;
  }>(
    `SELECT instance_id, hostname, active_slots, max_slots, active_batch_id,
            status, started_at, last_heartbeat_at
     FROM import_worker_instances
     WHERE last_heartbeat_at >= $1
       AND status <> 'draining'
     ORDER BY last_heartbeat_at DESC, instance_id ASC`,
    [cutoff],
  );
  return res.rows.map((r) => ({
    instanceId: r.instance_id,
    hostname: r.hostname || '',
    activeSlots: Number(r.active_slots || 0),
    maxSlots: Math.max(1, Number(r.max_slots || 1)),
    activeBatchId: r.active_batch_id || null,
    status:
      r.status === 'busy' || r.status === 'draining' ? r.status : 'ready',
    startedAt: Number(r.started_at || 0),
    lastHeartbeatAt: Number(r.last_heartbeat_at || 0),
  }));
}

export async function markWorkerInstanceDrainingInNeon(
  instanceId: string,
): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `UPDATE import_worker_instances
     SET status = 'draining', active_slots = 0, last_heartbeat_at = $2
     WHERE instance_id = $1`,
    [instanceId, Date.now()],
  );
}

// ---------------------------------------------------------------------------
// 2. PgBouncer-Safe Distributed Locks & Mutexes (`import_distributed_locks`)
// ---------------------------------------------------------------------------

export async function acquireDistributedLocksInNeon(params: {
  lockKeys: string[];
  ownerInstanceId: string;
  ownerId: string;
  jobId?: string | null;
  title?: string | null;
  leaseMs?: number;
}): Promise<NeonDistributedLockAcquireResult> {
  const uniqueKeys = Array.from(
    new Set(params.lockKeys.map((k) => String(k || '').trim()).filter(Boolean)),
  ).sort();
  if (uniqueKeys.length === 0) return { acquired: true };
  if (!(await ensureImportNeonSchema())) return { acquired: true };

  const now = Date.now();
  const leaseExpiresAt = now + Math.max(5_000, params.leaseMs ?? 120_000);

  return withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      for (const lockKey of uniqueKeys) {
        const res = await client.query<{ lock_key: string }>(
          `INSERT INTO import_distributed_locks (
             lock_key, owner_instance_id, owner_id, job_id, title,
             lease_expires_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (lock_key) DO UPDATE SET
             owner_instance_id = EXCLUDED.owner_instance_id,
             owner_id = EXCLUDED.owner_id,
             job_id = EXCLUDED.job_id,
             title = EXCLUDED.title,
             lease_expires_at = EXCLUDED.lease_expires_at,
             updated_at = EXCLUDED.updated_at
           WHERE import_distributed_locks.lease_expires_at <= $7
              OR (
                import_distributed_locks.owner_instance_id = $2
                AND import_distributed_locks.owner_id = $3
              )
           RETURNING lock_key`,
          [
            lockKey,
            params.ownerInstanceId,
            params.ownerId,
            params.jobId ?? null,
            params.title ?? null,
            leaseExpiresAt,
            now,
          ],
        );

        if (res.rowCount === 0) {
          const conflictRes = await client.query<{
            lock_key: string;
            owner_instance_id: string;
            owner_id: string;
            job_id: string | null;
            title: string | null;
            lease_expires_at: string | number;
          }>(
            `SELECT lock_key, owner_instance_id, owner_id, job_id, title, lease_expires_at
             FROM import_distributed_locks
             WHERE lock_key = $1`,
            [lockKey],
          );
          await client.query('ROLLBACK');
          const c = conflictRes.rows[0];
          return {
            acquired: false,
            conflict: c
              ? {
                  lockKey: c.lock_key,
                  ownerInstanceId: c.owner_instance_id,
                  ownerId: c.owner_id,
                  jobId: c.job_id || null,
                  title: c.title || null,
                  leaseExpiresAt: Number(c.lease_expires_at || 0),
                }
              : {
                  lockKey,
                  ownerInstanceId: 'unknown',
                  ownerId: 'unknown',
                  jobId: null,
                  title: null,
                  leaseExpiresAt: now + 30_000,
                },
          };
        }
      }
      await client.query('COMMIT');
      return { acquired: true };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function renewDistributedLocksByOwnerInNeon(params: {
  ownerInstanceId: string;
  ownerId: string;
  leaseMs?: number;
}): Promise<number> {
  if (!(await ensureImportNeonSchema())) return 0;
  const now = Date.now();
  const leaseExpiresAt = now + Math.max(5_000, params.leaseMs ?? 120_000);
  const res = await queryWithRetry(
    `UPDATE import_distributed_locks
     SET lease_expires_at = $3, updated_at = $4
     WHERE owner_instance_id = $1 AND owner_id = $2`,
    [params.ownerInstanceId, params.ownerId, leaseExpiresAt, now],
  );
  return res.rowCount || 0;
}

export async function releaseDistributedLocksByOwnerInNeon(params: {
  ownerInstanceId: string;
  ownerId: string;
}): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `DELETE FROM import_distributed_locks
     WHERE owner_instance_id = $1 AND owner_id = $2`,
    [params.ownerInstanceId, params.ownerId],
  );
}

export async function hasActiveDistributedLockForJobInNeon(
  jobId: string,
): Promise<boolean> {
  const trimmed = String(jobId || '').trim();
  if (!trimmed) return false;
  if (!(await ensureImportNeonSchema())) return false;
  const now = Date.now();
  const res = await queryWithRetry<{ lock_key: string }>(
    `SELECT lock_key
     FROM import_distributed_locks
     WHERE job_id = $1
       AND lease_expires_at > $2
       AND (lock_key = $3 OR lock_key = $4)
     LIMIT 1`,
    [trimmed, now, `single:${trimmed}`, `step:${trimmed}`],
  );
  return res.rows.length > 0;
}

export async function listActiveDistributedJobIdsInNeon(): Promise<string[]> {
  if (!(await ensureImportNeonSchema())) return [];
  const now = Date.now();
  const res = await queryWithRetry<{ job_id: string }>(
    `SELECT DISTINCT job_id
     FROM import_distributed_locks
     WHERE job_id IS NOT NULL
       AND lease_expires_at > $1
       AND (lock_key LIKE 'single:%' OR lock_key LIKE 'step:%')`,
    [now],
  );
  return res.rows
    .map((r) => String(r.job_id || '').trim())
    .filter(Boolean);
}

export async function releaseDistributedLockKeyInNeon(
  lockKey: string,
  ownerId?: string,
): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  if (ownerId) {
    await queryWithRetry(
      `DELETE FROM import_distributed_locks WHERE lock_key = $1 AND owner_id = $2`,
      [lockKey, ownerId],
    );
  } else {
    await queryWithRetry(
      `DELETE FROM import_distributed_locks WHERE lock_key = $1`,
      [lockKey],
    );
  }
}

export async function requestDistributedJobCancelInNeon(
  jobId: string,
  ownerInstanceId = 'admin',
  ttlMs = 30 * 60_000,
): Promise<void> {
  if (!jobId || !(await ensureImportNeonSchema())) return;
  const now = Date.now();
  const lockKey = `cancel:${jobId}`;
  await queryWithRetry(
    `INSERT INTO import_distributed_locks (
       lock_key, owner_instance_id, owner_id, job_id, title, lease_expires_at, updated_at
     ) VALUES ($1, $2, 'cancel', $3, 'cancel_requested', $4, $5)
     ON CONFLICT (lock_key) DO UPDATE SET
       owner_instance_id = EXCLUDED.owner_instance_id,
       lease_expires_at = EXCLUDED.lease_expires_at,
       updated_at = EXCLUDED.updated_at`,
    [lockKey, ownerInstanceId, jobId, now + Math.max(60_000, ttlMs), now],
  );
}

export async function isDistributedJobCancelRequestedInNeon(
  jobId: string,
  sinceMs?: number,
): Promise<boolean> {
  if (!jobId || !(await ensureImportNeonSchema())) return false;
  const now = Date.now();
  const res = await queryWithRetry<{ updated_at: string | number }>(
    `SELECT updated_at
     FROM import_distributed_locks
     WHERE lock_key = $1 AND lease_expires_at > $2`,
    [`cancel:${jobId}`, now],
  );
  const row = res.rows[0];
  if (!row) return false;
  if (typeof sinceMs === 'number' && Number(row.updated_at || 0) < sinceMs) {
    return false;
  }
  return true;
}

export async function clearDistributedJobCancelInNeon(
  jobId: string,
): Promise<void> {
  if (!jobId || !(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `DELETE FROM import_distributed_locks WHERE lock_key = $1`,
    [`cancel:${jobId}`],
  );
}

/**
 * Executes `fn` inside a crash-safe, Neon PgBouncer-compatible distributed mutex
 * backed by `import_distributed_locks`. Falls back cleanly to running `fn()`
 * directly when Neon is not configured.
 */
export async function withPostgresDistributedLock<T>(
  lockName: string,
  fn: () => Promise<T>,
  opts?: {
    ownerInstanceId?: string;
    leaseMs?: number;
    waitTimeoutMs?: number;
    pollMs?: number;
  },
): Promise<T> {
  if (!(await ensureImportNeonSchema())) {
    return fn();
  }
  const ownerInstanceId = opts?.ownerInstanceId || `proc_${process.pid}`;
  const ownerId = `mutex:${crypto.randomUUID()}`;
  const lockKey = `mutex:${lockName}`;
  const leaseMs = Math.max(10_000, opts?.leaseMs ?? 45_000);
  const waitTimeoutMs = Math.max(1_000, opts?.waitTimeoutMs ?? 25_000);
  const pollMs = Math.max(25, opts?.pollMs ?? 80);
  const deadline = Date.now() + waitTimeoutMs;

  let acquired = false;
  while (Date.now() < deadline) {
    const res = await acquireDistributedLocksInNeon({
      lockKeys: [lockKey],
      ownerInstanceId,
      ownerId,
      title: lockName,
      leaseMs,
    });
    if (res.acquired) {
      acquired = true;
      break;
    }
    const jitter = Math.floor(Math.random() * 40);
    await new Promise((resolve) => setTimeout(resolve, pollMs + jitter));
  }

  if (!acquired) {
    throw new Error(`Timed out waiting for distributed lock "${lockName}".`);
  }

  const renewInterval = setInterval(() => {
    void renewDistributedLocksByOwnerInNeon({
      ownerInstanceId,
      ownerId,
      leaseMs,
    }).catch(() => {});
  }, Math.max(4_000, Math.floor(leaseMs / 2)));
  renewInterval.unref?.();

  try {
    return await fn();
  } finally {
    clearInterval(renewInterval);
    await releaseDistributedLocksByOwnerInNeon({
      ownerInstanceId,
      ownerId,
    }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 3. Distributed Batch Work Queue (`headless_batch_items`)
// ---------------------------------------------------------------------------

export async function seedHeadlessBatchItemsInNeon<
  T extends {
    item: { id: string; novelId?: string; title: string; author: string };
    status: string;
    jobId?: string;
    ownerInstanceId?: string | null;
    updatedAt?: number;
  },
>(params: {
  batchId: string;
  items: Array<{ entry: T; bookLockKeys: string[]; position: number }>;
  replaceOtherBatches?: boolean;
}): Promise<void> {
  if (!params.batchId || !(await ensureImportNeonSchema())) return;
  const now = Date.now();
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      if (params.replaceOtherBatches !== false) {
        await client.query(
          `DELETE FROM headless_batch_items WHERE batch_id <> $1`,
          [params.batchId],
        );
      }
      await client.query(
        `DELETE FROM headless_batch_items WHERE batch_id = $1`,
        [params.batchId],
      );
      for (const row of params.items) {
        await client.query(
          `INSERT INTO headless_batch_items (
             batch_id, item_id, position, status, owner_instance_id,
             lease_expires_at, job_id, book_lock_keys, entry_json, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)`,
          [
            params.batchId,
            row.entry.item.id,
            Math.max(0, Math.round(row.position)),
            row.entry.status || 'pending',
            row.entry.ownerInstanceId ?? null,
            null,
            row.entry.jobId ?? null,
            JSON.stringify(row.bookLockKeys || []),
            JSON.stringify(row.entry),
            Number(row.entry.updatedAt || now),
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

export async function upsertHeadlessBatchItemsInNeon<
  T extends {
    item: { id: string };
    status: string;
    jobId?: string;
    ownerInstanceId?: string | null;
    updatedAt?: number;
  },
>(params: {
  batchId: string;
  items: Array<{ entry: T; bookLockKeys: string[]; position: number }>;
  onlyWhenUnleased?: boolean;
}): Promise<void> {
  if (!params.batchId || params.items.length === 0 || !(await ensureImportNeonSchema())) {
    return;
  }
  const now = Date.now();
  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      for (const row of params.items) {
        if (params.onlyWhenUnleased) {
          await client.query(
            `INSERT INTO headless_batch_items (
               batch_id, item_id, position, status, owner_instance_id,
               lease_expires_at, job_id, book_lock_keys, entry_json, updated_at
             ) VALUES ($1, $2, $3, $4, NULL, NULL, $5, $6::jsonb, $7::jsonb, $8)
             ON CONFLICT (batch_id, item_id) DO UPDATE SET
               position = EXCLUDED.position,
               status = EXCLUDED.status,
               job_id = COALESCE(EXCLUDED.job_id, headless_batch_items.job_id),
               book_lock_keys = EXCLUDED.book_lock_keys,
               entry_json = EXCLUDED.entry_json,
               updated_at = EXCLUDED.updated_at
             WHERE headless_batch_items.owner_instance_id IS NULL
                OR headless_batch_items.lease_expires_at IS NULL
                OR headless_batch_items.lease_expires_at <= $8`,
            [
              params.batchId,
              row.entry.item.id,
              Math.max(0, Math.round(row.position)),
              row.entry.status || 'pending',
              row.entry.jobId ?? null,
              JSON.stringify(row.bookLockKeys || []),
              JSON.stringify(row.entry),
              Number(row.entry.updatedAt || now),
            ],
          );
        } else {
          await client.query(
            `INSERT INTO headless_batch_items (
               batch_id, item_id, position, status, owner_instance_id,
               lease_expires_at, job_id, book_lock_keys, entry_json, updated_at
             ) VALUES ($1, $2, $3, $4, $5, NULL, $6, $7::jsonb, $8::jsonb, $9)
             ON CONFLICT (batch_id, item_id) DO UPDATE SET
               position = EXCLUDED.position,
               status = EXCLUDED.status,
               owner_instance_id = EXCLUDED.owner_instance_id,
               lease_expires_at = NULL,
               job_id = EXCLUDED.job_id,
               book_lock_keys = EXCLUDED.book_lock_keys,
               entry_json = EXCLUDED.entry_json,
               updated_at = EXCLUDED.updated_at`,
            [
              params.batchId,
              row.entry.item.id,
              Math.max(0, Math.round(row.position)),
              row.entry.status || 'pending',
              row.entry.ownerInstanceId ?? null,
              row.entry.jobId ?? null,
              JSON.stringify(row.bookLockKeys || []),
              JSON.stringify(row.entry),
              Number(row.entry.updatedAt || now),
            ],
          );
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function reclaimStaleHeadlessBatchItemsInNeon(
  batchId: string,
  nowMs?: number,
): Promise<number> {
  if (!batchId || !(await ensureImportNeonSchema())) return 0;
  const now = Number(nowMs || Date.now());
  const res = await queryWithRetry(
    `UPDATE headless_batch_items
     SET status = CASE WHEN job_id IS NOT NULL THEN 'paused' ELSE 'pending' END,
         owner_instance_id = NULL,
         lease_expires_at = NULL,
         entry_json = jsonb_set(
           jsonb_set(
             jsonb_set(
               entry_json,
               '{status}',
               to_jsonb(CASE WHEN job_id IS NOT NULL THEN 'paused'::text ELSE 'pending'::text END),
               true
             ),
             '{ownerInstanceId}',
             'null'::jsonb,
             true
           ),
           '{statusMessage}',
           to_jsonb('Recovered after worker lease expired — queued for reassignment'::text),
           true
         ),
         updated_at = $2
     WHERE batch_id = $1
       AND status IN ('running', 'resolving')
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at <= $2`,
    [batchId, now],
  );
  return res.rowCount || 0;
}

/**
 * Atomically claims the next available pending/paused item in a running batch
 * using PostgreSQL `FOR UPDATE SKIP LOCKED` and acquires its book-level locks
 * in `import_distributed_locks` inside the same transaction.
 */
export async function claimNextHeadlessBatchItemInNeon<T = any>(params: {
  batchId: string;
  ownerInstanceId: string;
  leaseMs: number;
  excludeItemIds?: string[];
}): Promise<NeonHeadlessBatchItemRecord<T> | null> {
  if (!params.batchId || !(await ensureImportNeonSchema())) return null;
  const now = Date.now();
  const leaseExpiresAt = now + Math.max(15_000, params.leaseMs || 90_000);
  const excludeIds = Array.from(
    new Set((params.excludeItemIds || []).filter(Boolean)),
  );

  return withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      // 1. Reclaim any items whose container died and let its lease expire
      await client.query(
        `UPDATE headless_batch_items
         SET status = CASE WHEN job_id IS NOT NULL THEN 'paused' ELSE 'pending' END,
             owner_instance_id = NULL,
             lease_expires_at = NULL,
             entry_json = jsonb_set(
               jsonb_set(
                 jsonb_set(
                   entry_json,
                   '{status}',
                   to_jsonb(CASE WHEN job_id IS NOT NULL THEN 'paused'::text ELSE 'pending'::text END),
                   true
                 ),
                 '{ownerInstanceId}',
                 'null'::jsonb,
                 true
               ),
               '{statusMessage}',
               to_jsonb('Recovered after worker lease expired — queued for reassignment'::text),
               true
             ),
             updated_at = $2
         WHERE batch_id = $1
           AND status IN ('running', 'resolving')
           AND lease_expires_at IS NOT NULL
           AND lease_expires_at <= $2`,
        [params.batchId, now],
      );

      // 2. Lock a small window of claimable candidates without blocking other containers
      const candidates = await client.query<{
        batch_id: string;
        item_id: string;
        position: number;
        status: string;
        job_id: string | null;
        book_lock_keys: string[] | null;
        entry_json: T;
      }>(
        `SELECT batch_id, item_id, position, status, job_id, book_lock_keys, entry_json
         FROM headless_batch_items
         WHERE batch_id = $1
           AND status IN ('pending', 'paused')
           AND (array_length($2::text[], 1) IS NULL OR NOT (item_id = ANY($2::text[])))
         ORDER BY CASE WHEN status = 'paused' THEN 0 ELSE 1 END, position ASC
         LIMIT 12
         FOR UPDATE SKIP LOCKED`,
        [params.batchId, excludeIds],
      );

      for (const row of candidates.rows) {
        const lockKeys = Array.from(
          new Set(
            (Array.isArray(row.book_lock_keys) ? row.book_lock_keys : [])
              .map((k) => String(k || '').trim())
              .filter(Boolean),
          ),
        ).sort();
        const ownerId = `batch:${row.item_id}`;
        const entryObj = (row.entry_json || {}) as any;
        const title = String(entryObj?.item?.title || '');

        // Attempt to acquire all book-level distributed locks for this candidate
        // using a savepoint so a lock conflict cleanly skips to the next candidate.
        await client.query('SAVEPOINT claim_book_locks');
        let locksAcquired = true;
        for (const lockKey of lockKeys) {
          const lockRes = await client.query<{ lock_key: string }>(
            `INSERT INTO import_distributed_locks (
               lock_key, owner_instance_id, owner_id, job_id, title,
               lease_expires_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (lock_key) DO UPDATE SET
               owner_instance_id = EXCLUDED.owner_instance_id,
               owner_id = EXCLUDED.owner_id,
               job_id = EXCLUDED.job_id,
               title = EXCLUDED.title,
               lease_expires_at = EXCLUDED.lease_expires_at,
               updated_at = EXCLUDED.updated_at
             WHERE import_distributed_locks.lease_expires_at <= $7
                OR (
                  import_distributed_locks.owner_instance_id = $2
                  AND import_distributed_locks.owner_id = $3
                )
             RETURNING lock_key`,
            [
              lockKey,
              params.ownerInstanceId,
              ownerId,
              row.job_id ?? null,
              title,
              leaseExpiresAt,
              now,
            ],
          );
          if (lockRes.rowCount === 0) {
            locksAcquired = false;
            break;
          }
        }

        if (!locksAcquired) {
          await client.query('ROLLBACK TO SAVEPOINT claim_book_locks');
          await client.query('RELEASE SAVEPOINT claim_book_locks');
          continue;
        }
        await client.query('RELEASE SAVEPOINT claim_book_locks');

        const nextStatus = row.job_id ? 'running' : 'resolving';
        const updatedEntry = {
          ...entryObj,
          status: nextStatus,
          ownerInstanceId: params.ownerInstanceId,
          updatedAt: now,
        } as T;

        await client.query(
          `UPDATE headless_batch_items
           SET status = $3,
               owner_instance_id = $4,
               lease_expires_at = $5,
               entry_json = $6::jsonb,
               updated_at = $7
           WHERE batch_id = $1 AND item_id = $2`,
          [
            params.batchId,
            row.item_id,
            nextStatus,
            params.ownerInstanceId,
            leaseExpiresAt,
            JSON.stringify(updatedEntry),
            now,
          ],
        );

        await client.query('COMMIT');
        return {
          batchId: row.batch_id,
          itemId: row.item_id,
          position: Number(row.position || 0),
          status: nextStatus,
          ownerInstanceId: params.ownerInstanceId,
          leaseExpiresAt,
          jobId: row.job_id || null,
          bookLockKeys: lockKeys,
          entry: updatedEntry,
          updatedAt: now,
        };
      }

      await client.query('COMMIT');
      return null;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

/**
 * Fenced heartbeat + progress update for an actively claimed batch item.
 * Returns false if another container took over the item after lease expiration.
 */
export async function renewHeadlessBatchItemLeaseInNeon<
  T extends { status: string; jobId?: string; updatedAt?: number },
>(params: {
  batchId: string;
  itemId: string;
  ownerInstanceId: string;
  leaseMs: number;
  entry: T;
  bookLockKeys?: string[];
}): Promise<boolean> {
  if (!params.batchId || !params.itemId || !(await ensureImportNeonSchema())) {
    return true;
  }
  const now = Date.now();
  const leaseExpiresAt = now + Math.max(15_000, params.leaseMs || 90_000);
  const fencedEntry = {
    ...params.entry,
    ownerInstanceId: params.ownerInstanceId,
    updatedAt: now,
  };

  return withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      const res = await client.query(
        `UPDATE headless_batch_items
         SET status = $4,
             lease_expires_at = $5,
             job_id = COALESCE($6, job_id),
             book_lock_keys = COALESCE($7::jsonb, book_lock_keys),
             entry_json = $8::jsonb,
             updated_at = $9
         WHERE batch_id = $1
           AND item_id = $2
           AND owner_instance_id = $3`,
        [
          params.batchId,
          params.itemId,
          params.ownerInstanceId,
          params.entry.status || 'running',
          leaseExpiresAt,
          params.entry.jobId ?? null,
          params.bookLockKeys ? JSON.stringify(params.bookLockKeys) : null,
          JSON.stringify(fencedEntry),
          now,
        ],
      );
      if ((res.rowCount || 0) === 0) {
        await client.query('ROLLBACK');
        return false;
      }

      await client.query(
        `UPDATE import_distributed_locks
         SET lease_expires_at = $3,
             job_id = COALESCE($4, job_id),
             updated_at = $5
         WHERE owner_instance_id = $1 AND owner_id = $2`,
        [
          params.ownerInstanceId,
          `batch:${params.itemId}`,
          leaseExpiresAt,
          params.entry.jobId ?? null,
          now,
        ],
      );

      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

/**
 * Releases an item's lease and writes its terminal or paused state atomically,
 * clearing its book locks in `import_distributed_locks`.
 */
export async function releaseHeadlessBatchItemInNeon<
  T extends { status: string; jobId?: string; updatedAt?: number },
>(params: {
  batchId: string;
  itemId: string;
  ownerInstanceId: string;
  entry: T;
}): Promise<void> {
  if (!params.batchId || !params.itemId || !(await ensureImportNeonSchema())) {
    return;
  }
  const now = Date.now();
  const releasedEntry = {
    ...params.entry,
    ownerInstanceId: null,
    updatedAt: now,
  };

  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(
        `UPDATE headless_batch_items
         SET status = $4,
             owner_instance_id = NULL,
             lease_expires_at = NULL,
             job_id = COALESCE($5, job_id),
             entry_json = $6::jsonb,
             updated_at = $7
         WHERE batch_id = $1
           AND item_id = $2
           AND (owner_instance_id = $3 OR owner_instance_id IS NULL)`,
        [
          params.batchId,
          params.itemId,
          params.ownerInstanceId,
          params.entry.status || 'paused',
          params.entry.jobId ?? null,
          JSON.stringify(releasedEntry),
          now,
        ],
      );
      await client.query(
        `DELETE FROM import_distributed_locks
         WHERE owner_instance_id = $1 AND owner_id = $2`,
        [params.ownerInstanceId, `batch:${params.itemId}`],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  });
}

export async function listHeadlessBatchItemsFromNeon<T = any>(
  batchId: string,
): Promise<NeonHeadlessBatchItemRecord<T>[]> {
  if (!batchId || !(await ensureImportNeonSchema())) return [];
  const res = await queryWithRetry<{
    batch_id: string;
    item_id: string;
    position: number;
    status: string;
    owner_instance_id: string | null;
    lease_expires_at: string | number | null;
    job_id: string | null;
    book_lock_keys: string[] | null;
    entry_json: T;
    updated_at: string | number;
  }>(
    `SELECT batch_id, item_id, position, status, owner_instance_id,
            lease_expires_at, job_id, book_lock_keys, entry_json, updated_at
     FROM headless_batch_items
     WHERE batch_id = $1
     ORDER BY position ASC, item_id ASC`,
    [batchId],
  );
  return res.rows.map((r) => ({
    batchId: r.batch_id,
    itemId: r.item_id,
    position: Number(r.position || 0),
    status: r.status,
    ownerInstanceId: r.owner_instance_id || null,
    leaseExpiresAt: r.lease_expires_at != null ? Number(r.lease_expires_at) : null,
    jobId: r.job_id || null,
    bookLockKeys: Array.isArray(r.book_lock_keys) ? r.book_lock_keys : [],
    entry: r.entry_json,
    updatedAt: Number(r.updated_at || 0),
  }));
}

export async function deleteHeadlessBatchItemsInNeon(
  batchId?: string | null,
  itemIds?: string[],
): Promise<void> {
  if (!(await ensureImportNeonSchema())) return;
  if (batchId && Array.isArray(itemIds) && itemIds.length > 0) {
    await queryWithRetry(
      `DELETE FROM headless_batch_items
       WHERE batch_id = $1 AND item_id = ANY($2::text[])`,
      [batchId, itemIds],
    );
  } else if (batchId) {
    await queryWithRetry(
      `DELETE FROM headless_batch_items WHERE batch_id = $1`,
      [batchId],
    );
  } else {
    await queryWithRetry(`DELETE FROM headless_batch_items`);
  }
}

// ---------------------------------------------------------------------------
// 4. Cross-Container Analysis Session Cache (`import_analysis_sessions`)
// ---------------------------------------------------------------------------

export async function saveAnalysisSessionInNeon(params: {
  token: string;
  payload: Record<string, unknown>;
  epubBase64?: string | null;
  ttlMs?: number;
}): Promise<void> {
  if (!params.token || !(await ensureImportNeonSchema())) return;
  const now = Date.now();
  const expiresAt = now + Math.max(60_000, params.ttlMs ?? 30 * 60_000);
  await queryWithRetry(
    `INSERT INTO import_analysis_sessions (
       token, payload_json, epub_base64, created_at, expires_at
     ) VALUES ($1, $2::jsonb, $3, $4, $5)
     ON CONFLICT (token) DO UPDATE SET
       payload_json = EXCLUDED.payload_json,
       epub_base64 = EXCLUDED.epub_base64,
       expires_at = EXCLUDED.expires_at`,
    [
      params.token,
      JSON.stringify(params.payload || {}),
      params.epubBase64 ?? null,
      now,
      expiresAt,
    ],
  );
  // Opportunistic expired-row cleanup (non-blocking)
  void queryWithRetry(
    `DELETE FROM import_analysis_sessions WHERE expires_at <= $1`,
    [now],
  ).catch(() => {});
}

export async function getAnalysisSessionFromNeon<T = Record<string, unknown>>(
  token: string,
): Promise<NeonAnalysisSessionRecord<T> | null> {
  if (!token || !(await ensureImportNeonSchema())) return null;
  const now = Date.now();
  const res = await queryWithRetry<{
    token: string;
    payload_json: T;
    epub_base64: string | null;
    created_at: string | number;
    expires_at: string | number;
  }>(
    `SELECT token, payload_json, epub_base64, created_at, expires_at
     FROM import_analysis_sessions
     WHERE token = $1 AND expires_at > $2`,
    [token, now],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    token: row.token,
    payload: row.payload_json,
    epubBase64: row.epub_base64 ?? null,
    createdAt: Number(row.created_at || 0),
    expiresAt: Number(row.expires_at || 0),
  };
}

export async function deleteAnalysisSessionFromNeon(
  token: string,
): Promise<void> {
  if (!token || !(await ensureImportNeonSchema())) return;
  await queryWithRetry(
    `DELETE FROM import_analysis_sessions WHERE token = $1`,
    [token],
  );
}

