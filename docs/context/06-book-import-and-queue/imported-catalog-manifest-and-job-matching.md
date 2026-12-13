# 06.3 — Imported Catalog Manifest & Book Job Matching

> Parent Tier-1 Card: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents the two pure/low-coupling modules extracted from `server/bookImportPipeline.ts`:
- `server/importedCatalogManifest.ts` — Neon-primary / S3-fallback imported catalog manifest cache, ETag generator, and serialized write-lock layer backing `/api/catalog/imported` and admin backfill patchers.
- `server/importJobMatchingAndChunking.ts` — Deterministic book-job identity matching, union-find deduplication clustering, recoverable scratch-plan ranking, chapter chunk splitting, scene size capping, runtime dialog counting, stage transition mapping, and synopsis outline parsing.

## 2. Design Patterns, Algorithms & Mechanisms

- **Serialized Manifest Write Chain (`withCatalogManifestWriteLock`)**: All 5 manifest mutators (`upsertCatalogManifestRecord`, `removeCatalogManifestRecord`, `patchImportedCatalogManifestTranslators`, `patchImportedCatalogManifestOriginalPageLengths`, `patchImportedCatalogManifestWorkAuthorityIds`) wrap their read-modify-write cycle inside a promise chain lock so concurrent admin backfills and publishes cannot overwrite each other's fields on `metadata/imported_catalog_manifest.json`.
- **Dual-Store Manifest Read with One-Time S3→Neon Backfill**: `loadCatalogManifestFromS3` checks an in-memory 5-minute TTL cache (`CATALOG_MANIFEST_TTL_MS`), queries Neon (`listImportedNovelsFromNeon`) when ready, or reads S3 and performs a one-time backfill to Neon, returning pre-serialized `jsonBuffer` and SHA-1 `etag`.
- **Fuzzy Book Identity Matching & Union-Find Clustering**: `doBookJobsMatch` reconciles `jobId`, `novelId` slugs, subtitle-stripped titles (`stripSubtitleForBookMatch`), and author surname compatibility (transliteration-tolerant `boundedEditDistance <= 2`). `groupBySameBook` runs path-compressed union-find over pairwise matches so transitively linked scratch workspaces collapse into one canonical book group.
- **Deterministic Scratch Recovery Ranking**: `compareRecoverableScratchPlans` prioritizes `(1) actively running (locked or updated within 90s TTL) > (2) awaiting_review > (3) total completed unabridged+abridged chapters > (4) progressPercent > (5) most recent timestamp`, while `doesScratchPlanMatchBook` excludes already `completed` plans.
- **Pure Chapter & Scene Shaping**: `splitChapterIntoChunks` breaks chapters on paragraph boundaries at `MAX_CHAPTER_CHUNK_CHARS` (18,000) with hard slicing for giant paragraphs; `enforceSceneSizeCap` splits oversized scenes into balanced `ch{id}-s{n}` slices and drops empty dialogue entries; `countRuntimeDialogs` computes canonical runtime dialog count, page estimate (250 words/page), and structure hash.

## 3. End-to-End Data Path & Control Sequence

1. **Catalog Publish & Metadata Backfills**: `server/bookImportPipeline.ts` and `server/importQueueRoutes.ts` call `upsertCatalogManifestRecord` / `removeCatalogManifestRecord`, while `server/catalogMetadataRoutes.ts`, `server/searchAndCostRoutes.ts`, and `server/readerAiRoutes.ts` import manifest readers/patchers directly from `server/importedCatalogManifest.ts`.
2. **Serialized Persistence**: Each mutator acquires `withCatalogManifestWriteLock`, refreshes the latest manifest state, skips writes on idempotent no-ops (`changed.length === 0`), persists to Neon or S3, and refreshes the ETag cache entry.
3. **Scratch Deduplication & Recovery**: `server/bookImportPipeline.ts` merges in-process `activeStepLocks` with any caller `activeJobIds` before invoking `isScratchPlanActivelyRunning`, `compareRecoverableScratchPlans`, `pickBestRecoverableScratchPlan`, and `groupBySameBook` during job creation, recovery, and `POST /api/import/rectify-queue`.
4. **Offline Verification**: `tests/importedCatalogManifest.test.ts` verifies TTL/ETag caching, S3 & Neon persistence, no-op write skipping, and concurrent 3-way patch serialization with zero lost updates; `tests/importJobMatchingAndChunking.test.ts` covers matching, union-find, ranking, chunking, scene capping, stage transitions, and outline parsing; `tests/architectureInvariants.test.ts` statically enforces `withCatalogManifestWriteLock(` on all 5 manifest mutators.

## 4. Pitfalls & Gotchas

- **Unlocked Manifest Patches Cause Lost Updates**: Never add a new catalog manifest patcher without wrapping its read-modify-write inside `withCatalogManifestWriteLock` (enforced by `tests/architectureInvariants.test.ts`).
- **Passing In-Process Step Locks**: `server/importJobMatchingAndChunking.ts` is stateless and accepts `activeJobIds?: Set<string>` explicitly—callers in `server/bookImportPipeline.ts` must continue passing merged `activeStepLocks` so active in-flight steps are never invalidated as stale duplicates.
- **Test State Isolation**: Always call `resetCatalogManifestStateForTests()` in `beforeEach` for manifest unit tests so module-level cache, migration flag, and write chain do not leak across test cases.
