# 08.1 — Background Persistence Timers & Vitest Test Isolation

> **Parent Card**: [`docs/context/08-auth-admin-and-costs.md`](../08-auth-admin-and-costs.md)

## 1. Abstract

Documents how `server/authAndQuota.ts` and `server/apiCostTracker.ts` manage debounced disk, SQL, and S3 persistence timers cleanly in production while isolating automated Vitest runs (`process.env.VITEST === "true"`) from live Cloud SQL proxies, S3 buckets, and open event-loop handles that previously caused test hangs.

## 2. Design Patterns, Algorithms & Mechanisms

- **Non-Blocking Debounced Timers (`.unref?.()`)**:
  - `server/authAndQuota.ts`: `scheduleQuotaPersist()` batches daily quota bucket writes to `.runtime-data/api-usage-quota.json` via a debounced `persistTimer` and calls `persistTimer.unref?.()` so a pending flush never pins the Node.js event loop open during graceful shutdown or test exit.
  - `server/apiCostTracker.ts`: `scheduleS3Backup()` batches ledger snapshots to `_system/api-cost-ledger.json` via `s3BackupTimer` and calls `s3BackupTimer.unref?.()`.
- **Strict Test-Environment Side-Effect Guard (`process.env.VITEST === "true"`)**:
  - Container environments often inherit live `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, and `cloud_sql_proxy` credentials. Without a test guard, importing `authAndQuota.ts` or `apiCostTracker.ts` inside offline Vitest contract tests would open real PostgreSQL connections or schedule background disk/S3 writes.
  - `scheduleQuotaPersist()` (`server/authAndQuota.ts`), `persistEventToSql()` (`server/apiCostTracker.ts`), and `scheduleS3Backup()` (`server/apiCostTracker.ts`) short-circuit immediately when `process.env.VITEST === "true"`, keeping all quota/cost tests 100% in-memory and deterministic.
- **Atomic Quota File Writes**:
  - Production quota persistence writes to a temporary `.tmp` file and renames into place, catching read-only filesystem errors cleanly without failing API requests.

## 3. End-to-End Data Path & Control Sequence

1. **Production Request**: Express middleware (`enforceApiQuota` / `instrumentGenAI` / `recordApiCostEvent`) mutates in-memory quota/cost structures immediately (zero request latency overhead) → triggers `scheduleQuotaPersist()` / `persistEventToSql()` / `scheduleS3Backup()`.
2. **Test Execution (`npm test`)**: Vitest sets `process.env.VITEST = "true"` → `tests/authAndQuota.test.ts`, `tests/routeContracts.test.ts`, and `tests/importSearchAndMetadata.test.ts` exercise real Express auth, RBAC, S3 guard, and quota logic in-memory with zero external DB/S3 I/O and immediate process exit.

## 4. Pitfalls & Gotchas

- **Never Schedule Un-`unref()`'d Module-Level Timers**: Any `setTimeout` or `setInterval` created at module scope or inside Express middleware without `.unref?.()` will hang `vitest run` until `teardownTimeout` kills the worker.
- **Assume Container Env Has Live DB Credentials**: Never rely on `process.env.DATABASE_URL` or `SQL_HOST` being absent during tests—explicitly check `process.env.VITEST === "true"` before opening background SQL/S3 clients from side-effect hooks.
- **Keep Quota & Cost Accounting Purely In-Memory First**: Both `enforceApiQuota` and `recordApiCostEvent` must succeed synchronously in RAM even when background disk/SQL/S3 persistence is skipped or temporarily unavailable.
