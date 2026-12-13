# 06.4 — Reimport, Archive & Publish Concurrency

> Parent Tier-1 Card: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents the concurrency hardening, decoupled queue/catalog routing, and S3 publish batching extracted from `server/bookImportPipeline.ts`:
- `server/reimportAndArchiveStore.ts` — Serialized write-locked persistence for `metadata/reimport_queue.json` and `metadata/archived_books.json` (Neon primary + S3 fallback + 60s TTL cache).
- `server/importQueueRoutes.ts` — Extracted Express handlers for `/api/catalog/imported*`, `/api/import-queue*`, `/api/catalog/bootstrap`, `/api/catalog/archived*`, `/api/import-queue/reimport*`, and `/api/import-queue/book-search`.
- `server/bookImportPipeline.ts` — Bounded parallel S3 chapter reads and portrait sprite promotions in `publishScratchJobAtomically`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Per-Store Serialized Write Locks (`withReimportQueueWriteLock`, `withArchivedBooksWriteLock`)**: Previously, `POST /api/catalog/archived`, `DELETE /api/catalog/archived/:novelId`, `POST /api/import-queue/reimport`, and `DELETE /api/import-queue/reimport/:novelId` performed unlocked read-modify-write sequences. All 8 mutators in `server/reimportAndArchiveStore.ts` (`archiveBookInS3`, `unarchiveBookInS3`, `markReimportCompletedInS3`, `upsertSingleReimportQueueEntry`, `dismissReimportQueueEntry`, `batchRemoveReimportQueueEntries`, `archiveMatchingReimportEntriesInS3`, `bulkUpsertReimportQueueInS3`) serialize updates via promise-chain locks and force fresh reads before writing.
- **Direct Domain Store Coupling (Zero Pipeline Barrel Bottleneck)**: `server.ts`, `server/catalogMetadataRoutes.ts`, `server/searchAndCostRoutes.ts`, and `server/readerAiRoutes.ts` import manifest helpers directly from `server/importedCatalogManifest.ts` and reimport/archive helpers from `server/reimportAndArchiveStore.ts` instead of coupling to `server/bookImportPipeline.ts`.
- **Bounded Parallel S3 Publish Reads & Sprite Promotion (`server/bookImportPipeline.ts`)**: `publishScratchJobAtomically` reads staged unabridged and abridged chapter JSONs in ordered batches of 10 (`S3_PUBLISH_READ_BATCH = 10`, matching Stage 5/6b) and promotes staged character portrait sprites in batches of 8 (`S3_SPRITE_PROMOTE_BATCH = 8`) before merging `s3Keys`, byte counters, and warnings deterministically on the main async flow.

## 3. End-to-End Data Path & Control Sequence

1. **Bootstrap & Public Reads**: `GET /api/catalog/bootstrap` calls `loadCatalogManifestFromS3` and `loadArchivedBooksStateFromS3` concurrently and serves a combined SHA-1 `ETag`; `GET /api/import-queue/reimport` merges `REIMPORT_CANDIDATE_SEEDS` with custom/dismissed/completed state.
2. **Serialized Archive & Reimport Mutations**: Admin routes in `server/importQueueRoutes.ts` (`POST /api/catalog/archived`, `DELETE /api/catalog/archived/:novelId`, `POST /api/import-queue/reimport`, `POST /api/import-queue/reimport/bulk`, `DELETE /api/import-queue/reimport/:novelId`, `POST /api/import-queue/reimport/batch-remove`) validate IDs (`SAFE_NOVEL_ID_RE`), acquire the store's write lock, commit to Neon or S3, and refresh the in-memory TTL cache.
3. **Publish & Associated Cleanup**: `publishScratchJobAtomically` loads staged chapters/sprites in bounded parallel batches, upserts the manifest via `server/importedCatalogManifest.ts`, marks reimport completion via `markReimportCompletedInS3`, and `POST /api/import/imported/archive-associated` delegates reimport matching cleanup to `archiveMatchingReimportEntriesInS3`.
4. **Offline Verification**: `tests/reimportAndArchiveStore.test.ts` exercises concurrent overlapping S3 delays and Express auth/ETag contracts; `tests/architectureInvariants.test.ts` verifies every mutator in `server/reimportAndArchiveStore.ts` acquires its domain lock, `registerImportCatalogAndQueueRoutes` mounts after all `server.ts` security guards, and raw S3 keys stay isolated inside `server/reimportAndArchiveStore.ts`.

## 4. Pitfalls & Gotchas

- **Never Bypass Domain Store Keys**: `metadata/reimport_queue.json` and `metadata/archived_books.json` must only be written via `server/reimportAndArchiveStore.ts` mutators (enforced by `tests/architectureInvariants.test.ts`).
- **Deterministic Post-Batch Accumulation**: When parallelizing S3 reads or puts in `publishScratchJobAtomically`, collect per-item results into pre-sized slots or batch arrays and update `s3Keys`, `plan.actualUsage`, and error records sequentially after `Promise.all` resolves.
- **Test Isolation**: Call `resetReimportAndArchiveStateForTests()` alongside `resetCatalogManifestStateForTests()` in `beforeEach` so TTL caches and write-lock chains do not persist between tests.
