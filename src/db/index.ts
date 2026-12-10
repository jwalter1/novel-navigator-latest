import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import * as schema from './schema.ts';

config();
config({ path: '.env.local' });

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresPoolClosing: Promise<void> | undefined;
}

function getNeonConnectionString(): string {
  const raw =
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

export function isNeonConfigured(): boolean {
  return Boolean(getNeonConnectionString());
}

export function isSqlConfigured(): boolean {
  if (isNeonConfigured()) return true;
  return Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME'],
  );
}

/**
 * Returns true if the error is PostgreSQL 53300 (too_many_connections).
 */
export function isTooManyConnectionsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string; cause?: unknown };
  if (err.code === '53300') return true;
  if (typeof err.message === 'string' && /too many connections/i.test(err.message)) {
    return true;
  }
  if (err.cause && err.cause !== error) {
    return isTooManyConnectionsError(err.cause);
  }
  return false;
}

/**
 * Runs a SQL operation with brief exponential backoff when PostgreSQL transiently
 * reports 53300 (too many connections) during revision rollovers or dev restarts.
 */
export async function withSqlConnectionRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!isTooManyConnectionsError(error) || attempt >= maxRetries) {
        throw error;
      }
      attempt += 1;
      const delayMs = 350 * attempt + Math.floor(Math.random() * 200);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function resolvePoolMax(usingNeon: boolean): number {
  const parsed = Number.parseInt(process.env['SQL_POOL_MAX'] || '', 10);
  const upperBound = usingNeon ? 25 : 10;
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= upperBound) {
    return parsed;
  }
  // Neon routes through managed PgBouncer, so 12 concurrent clients are safe for parallel writes;
  // Cloud SQL Developer edition uses a tight per-process cap (2).
  return usingNeon ? 12 : 2;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const neonConnectionString = getNeonConnectionString();
    if (neonConnectionString) {
      global._postgresPool = new Pool({
        connectionString: neonConnectionString,
        ssl: { rejectUnauthorized: true },
        max: resolvePoolMax(true),
        min: 0,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 15000,
        statement_timeout: 25000,
        query_timeout: 25000,
        allowExitOnIdle: true,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        max: resolvePoolMax(false),
        min: 0,
        idleTimeoutMillis: 1500,
        connectionTimeoutMillis: 15000,
        statement_timeout: 25000,
        query_timeout: 25000,
        allowExitOnIdle: true,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err?.message || err);
    });
  }
  return global._postgresPool;
};

/**
 * Gracefully drains and closes all PostgreSQL connections before process exit
 * so server restarts never orphan open connections on Cloud SQL.
 */
export async function closeSqlPool(): Promise<void> {
  if (!global._postgresPool) return;
  if (!global._postgresPoolClosing) {
    const activePool = global._postgresPool;
    global._postgresPoolClosing = activePool
      .end()
      .catch(() => {})
      .finally(() => {
        global._postgresPool = undefined;
        global._postgresPoolClosing = undefined;
      });
  }
  await global._postgresPoolClosing;
}

export const pool = createPool();
export const db = drizzle(pool, { schema });

export function queryWithRetry<T extends QueryResultRow = QueryResultRow>(
  text: string,
  values?: unknown[],
  maxRetries = 3,
): Promise<QueryResult<T>> {
  return withSqlConnectionRetry(() => pool.query<T>(text, values), maxRetries);
}

export function connectWithRetry(maxRetries = 3): Promise<PoolClient> {
  return withSqlConnectionRetry(() => pool.connect(), maxRetries);
}

/**
 * Checks out a single pooled client with 53300 retry, runs the callback over that
 * one connection, and always releases the client back to the pool.
 */
export async function withSinglePooledClient<T>(
  fn: (client: PoolClient) => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  const client = await connectWithRetry(maxRetries);
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
