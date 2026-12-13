# 06.6 — Atomic Import Publishing Stage

> **Parent Card**: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents `server/importPublishing.ts`, extracted from `server/bookImportPipeline.ts` per Card 09 recommendations. Isolates Stage 8 atomic publication (promoting staged covers, character sprites, gzipped datasets, voice registry entries, catalog manifest/bundle updates, reimport cleanup, and search/embedding indexing) behind an explicit `ImportPublishingContext` contract and pure builder helpers.

## 2. Design Patterns, Algorithms & Mechanisms

- **Context-Injected Stage Isolation (`ImportPublishingContext`)**: `publishScratchJobAtomically` accepts scratch/lock/log callbacks from `server/bookImportPipeline.ts` rather than importing pipeline internals back, preventing circular runtime dependencies while preserving single-book `activeBookStepLocks` (`409 DUPLICATE_BOOK_ACTIVE`).
- **Pure Publish Builders**: `collectThemeBackgroundKeys`, `buildPublishedNovelMetadata`, `buildPublishedCatalogRecord`, and `buildMergedSpriteAssignments` are pure exported functions tested offline in `tests/importPublishing.test.ts`.
- **Ordered S3 Promotion & Reimport Safety**:
  - Promotes cover/thumbnail first and warms the server cover LRU (`setCachedS3Cover`).
  - Syncs character voices to `metadata/all_voice_assignments.json`, enriches & gzips `characters.json.gz`, `unabridged.json.gz`, and `abridged.json.gz`.
  - Updates `importedCatalogManifest.ts`, `core-catalog.json.gz` (via `withCatalogBundleWriteLock("core", ...)`), and for reimports preserves bespoke thematic plates while running `cleanStaleReimportAssets` BEFORE promoting new portrait sprites into `novels/<id>/assignments.json`.

## 3. End-to-End Data Path & Control Sequence

1. `server/bookImportPipeline.ts` invokes `publishScratchJobAtomically(deps, jobId)` → delegates to `server/importPublishing.ts`.
2. Loads `characters.json` and staged `chapters/*.json` + `abridged/*.json` in bounded 10-chapter S3 batches.
3. Promotes cover, syncs voice registry, uploads production `.json.gz` bundles, resolves authority IDs/translator/original page length, and writes catalog manifest + core/themes bundles.
4. Promotes staged portrait sprites in batches of 8, updates `assignments.json` (stripping `narrator`), indexes Cloud SQL search + embeddings when enabled, marks reimport/import queue complete, and sweeps superseded non-completed scratch jobs.

## 4. Pitfalls & Gotchas

- **Sprite Promotion Must Follow Reimport Cleanup**: `cleanStaleReimportAssets` runs before sprite promotion so newly merged `sprites` bindings in `assignments.json` are never deleted.
- **Keep Offline Tests Isolated from `DATABASE_URL`**: When testing `publishScratchJobAtomically` offline (`tests/importPublishing.test.ts`), clear SQL/Neon env vars in `beforeEach` so `isSqlConfigured()` / `isImportNeonReady()` routes catalog manifest and error queue writes cleanly to the mock S3 client.
