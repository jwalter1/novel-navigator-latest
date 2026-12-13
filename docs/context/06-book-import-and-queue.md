# 06 — Book Import & Queue

## 1. Abstract

Covers the end-to-end public-domain book ingestion and adaptation system: source discovery (Gutenberg/Standard Ebooks/etc.), import/reimport queue management, multi-stage AI adaptation jobs (metadata → characters → chapters → chapter dialogue → cover/sprites → publish), headless batch runner, quota circuit-breaker, error queue, and queue rectification with rollback. Centered in `server/bookImportPipeline.ts`, `server/importQuotaGuard.ts`, and `src/components/ImportQueueModal.tsx`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Resumable State-Machine Job Pipeline (`server/bookImportPipeline.ts`)**: Each import job persists step checkpoints (`metadata`, `characters`, `chapters`, `process-chapter`, `assets`, `review`, `publish`) so interrupted runs resume cleanly via `POST /api/import/jobs/:jobId/step` or `POST /api/import/jobs/:jobId/run-background`.
- **Import Quota Circuit Breaker (`server/importQuotaGuard.ts`)**: Wraps all Gemini calls inside an import async context (`isInsideImportContext`, `combineWithImportAbortSignal`, `raceWithImportAbort`). On credit/quota exhaustion (`isCreditOrQuotaError`), `tripImportQuotaHalt()` immediately aborts in-flight calls and pauses the headless runner to stop runaway error cascades.
- **Headless Queue Orchestrator**: Processes queued books serially/in-background with pause/resume/skip/retry controls (`POST /api/import/headless/start|pause|resume|skip|retry-failed`), persisting queue & history state in S3/PostgreSQL.
- **Auditable Queue Rectification & Rollback**: `POST /api/import/rectify-queue` repairs duplicate/misaligned queue items while logging snapshots retrievable via `GET /api/import/rectify-queue/logs` and reversible via `POST /api/import/rectify-queue/rollback`.
- **Deterministic Pre-Repair Validation & Bounded Timeouts (`server/importHarness.ts`)**: Before Stage 5 (`validate`) invokes LLM regeneration, `sanitizeStagedChapterDeterministic()` fixes mechanical defects at $0 (chapter IDs, numeral/empty chapter & scene titles, empty dialogue lines, unknown character IDs → `"narrator"`, oversized scenes, duplicate scene IDs). S3 staged chapter reads in `validate` and `sprites` run in bounded parallel batches (10 at a time), and `callGeminiWithRetry` enforces a 120s per-call timeout so stalled requests fail fast instead of hanging background jobs.
- **Dual-Path Adaptation & Catalog Backfills**: Supports single-step interactive endpoints in `server/importStepRoutes.ts` (`/api/import/fetch`, `/api/import/metadata`, `/api/import/characters`, `/api/import/chapters`, `/api/import/process-chapter`), public-domain OPDS/Open-Library/fuzzy/AI search in `server/importSearchRoutes.ts` (`/api/import/search`), catalog translator/page-length/work-ID backfills & short-adaptation reimport enqueuing in `server/catalogMetadataRoutes.ts` (`/api/admin/catalog/backfill-translators`, `/api/admin/catalog/backfill-original-page-length`, `/api/admin/catalog/backfill-work-ids`, `/api/admin/reimport-queue/enqueue-short-adaptations`), and full managed job orchestration in `server/bookImportPipeline.ts`.

## 3. End-to-End Data Path & Control Sequence

1. **Queue Management**: Admin views queue (`GET /api/import/overview`, `GET /api/import-queue`, `GET /api/import-queue/reimport`) and adds/searches books (`GET /api/import-queue/book-search`, `POST /api/import-queue`, `POST /api/import-queue/batch`, `POST /api/import-queue/reimport`).
2. **Job Creation & Research**: `POST /api/import/research-adaptation` & `POST /api/import/analyze` inspect source text; `POST /api/import/jobs` initializes a job record (or loads `GET /api/import/reimport-snapshot/:novelId` for reimports).
3. **Stage Execution**: `POST /api/import/jobs/:jobId/run-background` (or headless runner `POST /api/import/headless/start`) executes metadata extraction, dramatis personae, chapter segmentation, per-chapter visual-novel adaptation, cover generation (`GET /api/import/jobs/:jobId/cover-preview`, `POST /api/import/jobs/:jobId/regenerate-cover`), and sprite generation (`GET /api/import/jobs/:jobId/sprite-preview/:charId`, `POST /api/import/jobs/:jobId/regenerate-sprite/:charId`).
4. **Review & Publish**: Admin edits review metadata (`POST /api/import/jobs/:jobId/update-review`) and publishes (`POST /api/import/jobs/:jobId/publish` or `POST /api/import/headless/publish-item`) → writes novel JSON + assets to S3, registers entry in `/api/catalog/imported`, and triggers search indexing.
5. **Client Refresh**: `ImportQueueModal` invokes `onLibraryRefresh` → `App.tsx` calls `handleRefreshLibrary` → `mergeCatalogMetadata()` makes the newly published book immediately visible in `NovelLanding`.

## 4. Pitfalls & Gotchas

- **Abort Signal Propagation**: Every new Gemini call added inside `bookImportPipeline.ts` MUST run inside the import context (and use `instrumentGenAI`) so `tripImportQuotaHalt()` aborts it cleanly on credit exhaustion.
- **Completed Queue Refresh Wiring**: Publishing a book does NOT automatically push to open browser tabs—`ImportQueueModal` completed actions must call `handleRefreshLibrary` (`?refresh=1`) so the landing catalog reflects the new book.
- **Reimport vs. Archive Safety**: Reimporting a book must preserve its existing `novelId` and snapshot (`GET /api/import/reimport-snapshot/:novelId`); archiving uses `POST /api/catalog/archived` rather than hard-deleting user progress.
- **Monolith Risk (`server/bookImportPipeline.ts` ~13.5k lines)**: Keep helper additions modular (prefer extracting pure stage helpers into sibling `server/` files rather than growing `bookImportPipeline.ts` further—see Card 09).
- **Error Queue Triage**: Failed jobs land in `GET /api/import/error-queue`; use `POST /api/import/error-queue/:errorId/status` or `POST /api/import/headless/retry-failed` rather than deleting job state manually.
