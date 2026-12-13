# 06.5 — Write-Locked Import Error Queue & Shared S3 JSON Store

> **Parent Card**: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents the extraction and concurrency hardening of two repeated infrastructure patterns: `server/s3JsonStore.ts` (shared FIFO async write-lock primitives and S3 Buffer/JSON read/write utilities reused across four state stores) and `server/importErrorQueueStore.ts` (write-locked error-queue persistence and admin triage endpoints `/api/import/error-queue*`, previously exposed to concurrent read-modify-write overwrites inside `server/bookImportPipeline.ts`).

## 2. Design Patterns, Algorithms & Mechanisms

- **Shared Async Lock & S3 JSON Transport (`server/s3JsonStore.ts`)**:
  - `createAsyncWriteLock()` and `createKeyedAsyncWriteLock<K>()` chain mutations via `.catch(() => {}).then(fn)` so rejected writes propagate to their caller without poisoning subsequent lock holders, and expose `resetForTests()` for deterministic offline test isolation.
  - `isS3NotFoundError()`, `readS3BodyBuffer()`, `readS3BufferObject()`, `readS3JsonObject<T>()`, and `writeS3JsonObject()` eliminate hand-rolled `NoSuchKey`/`404` checks, stream chunk assembly, and `PutObjectCommand` serialization across `server/importedCatalogManifest.ts`, `server/reimportAndArchiveStore.ts`, `server/importErrorQueueStore.ts`, `server/catalogStore.ts`, and `server/bookImportPipeline.ts`.
- **Serialized Error-Queue State & Priority Trimming (`server/importErrorQueueStore.ts`)**:
  - Manages `metadata/import_error_queue.json` (15s TTL cache, 600-entry cap) with transparent PostgreSQL (`loadImportErrorQueueFromNeon`, `saveImportErrorQueueInNeon`) dual-mode migration and fallback.
  - Wraps every read-modify-write mutator (`enqueueImportErrorsToS3`, `resolveJobErrorsInS3`, `updateImportErrorStatusInS3`, `clearImportErrorQueueInS3`) inside `withImportErrorQueueWriteLock` with `forceRefresh = true` reads so parallel background stages, headless retries, and admin resolve/clear actions never drop updates.
  - `saveImportErrorQueueToS3` retains open errors before resolved/dismissed history when capping to `IMPORT_ERROR_QUEUE_MAX_ENTRIES` (600).
- **Storage-Agnostic Availability Checks on Error-Queue Routes**:
  - `GET /api/import/error-queue`, `POST /api/import/error-queue/:errorId/status`, and `POST /api/import/error-queue/clear` mount via `registerImportErrorQueueRoutes` in `server.ts` strictly after the `/api/import/*` `requireAdminMiddleware` guard, returning `503` only when neither Neon nor S3 is configured.

## 3. End-to-End Data Path & Control Sequence

1. **Error Recording**: `recordPlanErrorAndEnqueue` and `recordValidationReportErrors` in `server/bookImportPipeline.ts` construct normalized entries via `server/importHarness.ts` and delegate persistence to `enqueueImportErrorsToS3(...)`.
2. **Stage Auto-Resolution**: Publishing or invalidating stale jobs invokes `resolveJobErrorsInS3(...)`, acquiring `withImportErrorQueueWriteLock` to flip matching `"open"` entries to `"resolved"`.
3. **Admin Triage & Verification**: Admin UI calls `GET /api/import/error-queue`, `POST /api/import/error-queue/:errorId/status`, or `POST /api/import/error-queue/clear`. `tests/importErrorQueueStore.test.ts` validates lock error recovery and concurrent write serialization offline, while `tests/architectureInvariants.test.ts` statically enforces write-lock wrapping and S3 key isolation.

## 4. Pitfalls & Gotchas

- **Never Bypass `server/importErrorQueueStore.ts`**: Accessing `metadata/import_error_queue.json` directly or mutating `import_error_queue` outside `withImportErrorQueueWriteLock` reintroduces lost updates and fails `tests/architectureInvariants.test.ts`.
- **Never Duplicate `NoSuchKey` / Promise-Chain Boilerplate**: New S3 JSON state stores must compose `createAsyncWriteLock()`, `readS3JsonObject()`, and `writeS3JsonObject()` from `server/s3JsonStore.ts`.
- **Route Ordering in `server.ts`**: `registerImportErrorQueueRoutes` must remain registered strictly after the `/api/import/*` `requireAdminMiddleware` guard.
