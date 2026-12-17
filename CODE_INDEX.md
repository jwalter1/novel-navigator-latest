# Code Index

## 1. Abstract

Auto-generated structural inventory of Novel Navigator covering **291 TypeScript/TSX files** (283,823 lines), **242 Express route handlers**, **9 Tier-1 Domain Cards**, **14 Tier-2 Submodule Design Cards**, and line-anchored landmarks for the largest hotspot files. Companion Tier-0 router: [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## 2. Design Patterns, Algorithms & Mechanisms

- **Deterministic Static AST-Lite Scanning**: Single-pass filesystem walk (`scripts/generate_code_index.ts`) extracts named exports, multi-line/array Express route mounts, and banner/JSX landmarks without launching Vite or connecting to external services.
- **Unified Verification Hook**: Auto-refreshed on every `npm run check` (`npm run lint && npm test && npm run index:code`) so file counts, line numbers, and route maps never drift.
- **JIT Context Budget Visibility**: Surfaces line counts for every `docs/context/*.md` card alongside hotspot file sizes so context bloat and code hotspots stay continuously observable.

## 3. Index Structure & Data Path

`scripts/generate_code_index.ts` → walks `server.ts`, `server/`, `src/`, and `docs/context/` → parses exports/routes/landmarks → overwrites `CODE_INDEX.md` deterministically.

## 4. Pitfalls & Gotchas

- **Never Hand-Edit `CODE_INDEX.md`**: Manual edits are overwritten on the next `npm run index:code` or `npm run check`. Put narrative guidance in `ARCHITECTURE.md` or `docs/context/*.md`.
- **Dynamic Route Templates**: Express routes mounted inside loops (such as `/api/catalog/${kind}`) must be expanded in `expandKnownRouteTemplates()` so route integrity tests stay accurate.
- **Middleware-Only Mounts**: Guard lines like `app.post("/api/save-image", requireAdminMiddleware);` in `server.ts` are filtered out of the handler table to avoid duplicate entries.

## Tier-1 JIT Domain Cards (`docs/context/`)

| Card | Lines | Title |
| --- | ---: | --- |
| `docs/context/01-catalog-and-discovery.md` | 32 | 01 — Catalog & Discovery |
| `docs/context/02-unified-and-semantic-search.md` | 33 | 02 — Unified & Semantic Search |
| `docs/context/03-reader-and-progress-sync.md` | 37 | 03 — Reader & Progress Sync |
| `docs/context/04-audio-and-tts.md` | 43 | 04 — Audio & TTS |
| `docs/context/05-visual-assets-and-covers.md` | 33 | 05 — Visual Assets & Covers |
| `docs/context/06-book-import-and-queue.md` | 39 | 06 — Book Import & Queue |
| `docs/context/07-ai-companion-and-sharing.md` | 38 | 07 — AI Companion, Discovery & Quote Sharing |
| `docs/context/08-auth-admin-and-costs.md` | 39 | 08 — Auth, Security, Admin & Cost Tracking |
| `docs/context/09-macro-architecture-horizon.md` | 33 | 09 — Macro Architecture Horizon & Cost-Benefit Register |

## Tier-2 JIT Submodule Design Cards (`docs/context/<domain>/`)

| Leaf Card | Parent Card | Lines | Title |
| --- | --- | ---: | --- |
| `docs/context/01-catalog-and-discovery/catalog-state-hook-and-merge.md` | `docs/context/01-catalog-and-discovery.md` | 29 | 01.1 — Catalog State Hook & Pure Merge Helpers |
| `docs/context/03-reader-and-progress-sync/app-shell-stores-router-and-hosts.md` | `docs/context/03-reader-and-progress-sync.md` | 39 | 03.2 — App Shell Stores, URL Router & Extracted Reader/Modal Hosts |
| `docs/context/03-reader-and-progress-sync/reader-bottom-controls-and-stage-parity.md` | `docs/context/03-reader-and-progress-sync.md` | 38 | 03.1 — Reader Bottom Controls, Stage Parity & Reader Chrome |
| `docs/context/04-audio-and-tts/background-narration.md` | `docs/context/04-audio-and-tts.md` | 20 | Background Narration |
| `docs/context/06-book-import-and-queue/atomic-publish-stage.md` | `docs/context/06-book-import-and-queue.md` | 29 | 06.6 — Atomic Import Publishing Stage |
| `docs/context/06-book-import-and-queue/error-queue-and-shared-s3-json-store.md` | `docs/context/06-book-import-and-queue.md` | 32 | 06.5 — Write-Locked Import Error Queue & Shared S3 JSON Store |
| `docs/context/06-book-import-and-queue/import-harness-and-validation-pipeline.md` | `docs/context/06-book-import-and-queue.md` | 44 | 06.1 — Import Harness, Deterministic Pre-Repair & Validation Pipeline |
| `docs/context/06-book-import-and-queue/imported-catalog-manifest-and-job-matching.md` | `docs/context/06-book-import-and-queue.md` | 31 | 06.3 — Imported Catalog Manifest & Book Job Matching |
| `docs/context/06-book-import-and-queue/reimport-archive-and-publish-concurrency.md` | `docs/context/06-book-import-and-queue.md` | 30 | 06.4 — Reimport, Archive & Publish Concurrency |
| `docs/context/06-book-import-and-queue/source-fetcher-and-chapter-splitter.md` | `docs/context/06-book-import-and-queue.md` | 35 | 06.2 — External Source Fetcher, SSRF Validation & 4-Pass Chapter Splitter |
| `docs/context/07-ai-companion-and-sharing/quote-share-card-renderer.md` | `docs/context/07-ai-companion-and-sharing.md` | 35 | 07.1 — Quote Share Card Canvas Renderer |
| `docs/context/08-auth-admin-and-costs/persistence-timers-and-test-isolation.md` | `docs/context/08-auth-admin-and-costs.md` | 30 | 08.1 — Background Persistence Timers & Vitest Test Isolation |
| `docs/context/08-auth-admin-and-costs/s3-access-guard-and-local-emulator.md` | `docs/context/08-auth-admin-and-costs.md` | 31 | 08.2 — S3 Access Guard & Local Filesystem S3 Emulator |
| `docs/context/09-macro-architecture-horizon/build-and-test-verification-harness.md` | `docs/context/09-macro-architecture-horizon.md` | 35 | 09.1 — Build, Lint & Offline Test Verification Harness |

## Largest Files

| File | Lines |
| --- | ---: |
| `server/bookImportPipeline.ts` | 11,502 |
| `src/App.tsx` | 10,545 |
| `server/headlessImportWorker.ts` | 6,682 |
| `src/components/AdminPanel.tsx` | 5,721 |
| `src/components/NovelLanding.tsx` | 5,053 |
| `src/components/BookImporterTab.tsx` | 4,850 |
| `src/lib/backgroundHarness.ts` | 4,761 |
| `src/components/StackedReaderView.tsx` | 4,041 |
| `src/components/ImportQueueModal.tsx` | 3,975 |
| `src/components/SmartBackgroundHarnessPanel.tsx` | 3,700 |
| `server.ts` | 3,547 |
| `src/components/ReadingTimeline.tsx` | 3,490 |
| `src/components/LibrarySearchModal.tsx` | 3,489 |
| `src/i18n/translations.ts` | 2,997 |
| `src/components/BookmarksHighlightsModal.tsx` | 2,937 |

## Major Landmarks in Large Files

### `src/App.tsx`
- L8908: Atmospheric Background Cover Blur
- L9054: Left Column: Book Cover Illustration
- L9065: Book cover frame
- L9133: Hover-triggered animated cover layer (mounted lazily on first hover)
- L9153: Animating cover progress overlay (admin only while generating)
- L9173: Publication year badge on cover
- L9658: Reader View Mode Switcher

### `src/components/NovelLanding.tsx`
- L2857: Streamlined Top Header
- L2890: Zone 2: Unified Top Search Bar
- L3007: Anchored Unified Search Results Dropdown
- L4099: View Mode Switcher: Cards vs List vs Covers
- L4878: Footer

### `src/components/AdminPanel.tsx`
- L4046: Tab Navigation
- L4363: Novel Book Cover Card
- L5092: Story Preview Back / Forward Navigation Bar

### `src/components/StackedReaderView.tsx`
- L2226: Full-Bleed Atmospheric Scene Background with Smooth Crossfade
- L2289: Top Two-Row Editorial Navigation & Utility Header
- L2350: Chapter
- L2386: Scene
- L2469: Mobile Tap-Away Backdrop for Chapter / Scene / Passage Dropdown
- L2489: Chapter / Scene / Passage Dropdown Popover
- L2504: Mobile Header Bar with Prominent Close Button
- L3217: Optional In-Scene Search & Character Filter Bar
- L3418: Top Utility Strip & Optional Load Earlier Scene Action
- L3495: Infinite Scroll Window of Scenes
- L3540: Scene / Chapter Editorial Header
- L3599: Stacked Dialogues for this Scene

### `server/bookImportPipeline.ts`
- L696: Durable S3 Scratch Space Helpers (import-scratch/<jobId>/*)
- L2320: Gemini Helpers & Chapter Structuring / Repair / Cover Helpers
- L3087: Resumable Single-Step Executor (Bounded ~5–25s per HTTP request)
- L5186: Atomic Publish: Promote S3 Scratch -> Production S3 + Voice Registry + LRU + Search
- L5209: Reusable Internal Pipeline Operations (Shared by HTTP Routes & Headless Worker)
- L7116: Express Route Registration
- L9431: Admin: Headless Server Background Import Worker Endpoints

## API Route Handlers

| Method | Path | Location |
| --- | --- | --- |
| `GET` | `/favicon.ico` | `server.ts:802` |
| `GET` | `/privacy` | `server.ts:827` |
| `GET` | `/privacy-policy` | `server.ts:827` |
| `GET` | `/support` | `server.ts:831` |
| `GET` | `/help` | `server.ts:831` |
| `GET` | `/marketing` | `server.ts:835` |
| `GET` | `/data/novels/:novelId/:fileName` | `server.ts:861` |
| `GET` | `/api/novels/:novelId/data-bundle` | `server.ts:1008` |
| `GET` | `/api/novels/:novelId/assets-bundle` | `server.ts:1174` |
| `GET` | `/api/health` | `server.ts:1638` |
| `GET` | `/api/quota/status` | `server.ts:1690` |
| `POST` | `/api/auth/admin-media-session` | `server.ts:1721` |
| `DELETE` | `/api/auth/admin-media-session` | `server.ts:1726` |
| `GET` | `/@vite/client` | `server.ts:2013` |
| `GET` | `/dev-sw.js` | `server.ts:2082` |
| `GET` | `*` | `server.ts:3497` |
| `GET` | `/api/import/prereqs` | `server/bookImportPipeline.ts:8298` |
| `GET` | `/api/import/search-sources` | `server/bookImportPipeline.ts:8321` |
| `GET` | `/api/import/search-original-sources` | `server/bookImportPipeline.ts:8352` |
| `POST` | `/api/import/research-adaptation` | `server/bookImportPipeline.ts:8397` |
| `POST` | `/api/import/analyze` | `server/bookImportPipeline.ts:8449` |
| `GET` | `/api/import/reimport-snapshot/:novelId` | `server/bookImportPipeline.ts:8474` |
| `POST` | `/api/import/jobs` | `server/bookImportPipeline.ts:8520` |
| `POST` | `/api/import/jobs/:jobId/step` | `server/bookImportPipeline.ts:8538` |
| `POST` | `/api/import/jobs/:jobId/run-background` | `server/bookImportPipeline.ts:8557` |
| `GET` | `/api/import/jobs` | `server/bookImportPipeline.ts:8585` |
| `GET` | `/api/import/jobs/:jobId` | `server/bookImportPipeline.ts:8680` |
| `GET` | `/api/import/jobs/:jobId/status-record` | `server/bookImportPipeline.ts:8784` |
| `GET` | `/api/import/jobs/:jobId/cover-preview` | `server/bookImportPipeline.ts:8819` |
| `POST` | `/api/import/jobs/:jobId/regenerate-cover` | `server/bookImportPipeline.ts:8850` |
| `GET` | `/api/import/jobs/:jobId/sprite-preview/:charId` | `server/bookImportPipeline.ts:8893` |
| `POST` | `/api/import/jobs/:jobId/regenerate-sprite/:charId` | `server/bookImportPipeline.ts:8935` |
| `POST` | `/api/import/jobs/:jobId/update-review` | `server/bookImportPipeline.ts:9048` |
| `POST` | `/api/import/jobs/:jobId/publish` | `server/bookImportPipeline.ts:9233` |
| `POST` | `/api/import/jobs/:jobId/cancel` | `server/bookImportPipeline.ts:9268` |
| `POST` | `/api/import/jobs/:jobId/stop-unresumable` | `server/bookImportPipeline.ts:9332` |
| `DELETE` | `/api/import/jobs/:jobId` | `server/bookImportPipeline.ts:9362` |
| `DELETE` | `/api/import/books/:novelId` | `server/bookImportPipeline.ts:9397` |
| `GET` | `/api/import/headless/status` | `server/bookImportPipeline.ts:9434` |
| `POST` | `/api/import/internal/warmup` | `server/bookImportPipeline.ts:9505` |
| `POST` | `/api/import/internal/execute-chapter` | `server/bookImportPipeline.ts:9525` |
| `POST` | `/api/import/headless/warmup` | `server/bookImportPipeline.ts:9626` |
| `POST` | `/api/import/headless/activate-instances` | `server/bookImportPipeline.ts:9650` |
| `POST` | `/api/import/headless/start` | `server/bookImportPipeline.ts:9733` |
| `POST` | `/api/import/headless/pause` | `server/bookImportPipeline.ts:9759` |
| `POST` | `/api/import/headless/resume` | `server/bookImportPipeline.ts:9776` |
| `PATCH` | `/api/import/headless/settings` | `server/bookImportPipeline.ts:9798` |
| `POST` | `/api/import/headless/skip` | `server/bookImportPipeline.ts:9821` |
| `POST` | `/api/import/headless/retry-failed` | `server/bookImportPipeline.ts:9840` |
| `POST` | `/api/import/headless/publish-item` | `server/bookImportPipeline.ts:9859` |
| `POST` | `/api/import/headless/mark-synced` | `server/bookImportPipeline.ts:9881` |
| `POST` | `/api/import/headless/clear` | `server/bookImportPipeline.ts:9901` |
| `POST` | `/api/import/headless/prune-imported` | `server/bookImportPipeline.ts:9919` |
| `GET` | `/api/import/headless/history` | `server/bookImportPipeline.ts:9949` |
| `POST` | `/api/import/in-process/batch-pause` | `server/bookImportPipeline.ts:10030` |
| `POST` | `/api/import/in-process/batch-resume` | `server/bookImportPipeline.ts:10058` |
| `POST` | `/api/import/in-process/batch-move-reimport` | `server/bookImportPipeline.ts:10094` |
| `POST` | `/api/import/in-process/batch-return-queued` | `server/bookImportPipeline.ts:10184` |
| `POST` | `/api/import/imported/archive-associated` | `server/bookImportPipeline.ts:10261` |
| `GET` | `/api/import/overview` | `server/bookImportPipeline.ts:10617` |
| `POST` | `/api/import/rectify-queue` | `server/bookImportPipeline.ts:11420` |
| `GET` | `/api/import/rectify-queue/logs` | `server/bookImportPipeline.ts:11438` |
| `POST` | `/api/import/rectify-queue/rollback` | `server/bookImportPipeline.ts:11481` |
| `GET` | `/api/books/inside-flap` | `server/bookInsideFlapRoutes.ts:534` |
| `GET` | `/api/books/author-portrait` | `server/bookInsideFlapRoutes.ts:580` |
| `POST` | `/api/admin/catalog/backfill-translators` | `server/catalogMetadataRoutes.ts:396` |
| `POST` | `/api/admin/catalog/backfill-original-page-length` | `server/catalogMetadataRoutes.ts:520` |
| `POST` | `/api/admin/reimport-queue/enqueue-short-adaptations` | `server/catalogMetadataRoutes.ts:639` |
| `POST` | `/api/admin/catalog/backfill-work-ids` | `server/catalogMetadataRoutes.ts:780` |
| `GET` | `/api/admin/catalog/novels/:novelId/metadata` | `server/catalogMetadataRoutes.ts:850` |
| `PATCH` | `/api/admin/catalog/novels/:novelId/metadata` | `server/catalogMetadataRoutes.ts:907` |
| `GET` | `/api/catalog/core` | `server/catalogStore.ts:496` |
| `GET` | `/api/catalog/themes` | `server/catalogStore.ts:496` |
| `GET` | `/api/catalog/auxiliary` | `server/catalogStore.ts:496` |
| `POST` | `/api/admin/catalog/refresh` | `server/catalogStore.ts:621` |
| `POST` | `/api/error-logs/client` | `server/centralErrorRepository.ts:1807` |
| `GET` | `/api/admin/error-logs` | `server/centralErrorRepository.ts:1904` |
| `GET` | `/api/admin/error-logs/export` | `server/centralErrorRepository.ts:1950` |
| `GET` | `/api/admin/error-logs/:id` | `server/centralErrorRepository.ts:1998` |
| `PATCH` | `/api/admin/error-logs/:id` | `server/centralErrorRepository.ts:2011` |
| `DELETE` | `/api/admin/error-logs` | `server/centralErrorRepository.ts:2038` |
| `GET` | `/api/cover-video/:novelId` | `server/coverAnimationRoutes.ts:197` |
| `POST` | `/api/animate-cover` | `server/coverAnimationRoutes.ts:255` |
| `POST` | `/api/tts/elevenlabs` | `server/elevenLabsTtsRoutes.ts:174` |
| `GET` | `/api/tts/elevenlabs/voices` | `server/elevenLabsTtsRoutes.ts:392` |
| `POST` | `/api/tts/elevenlabs/generate-voice-preview` | `server/elevenLabsTtsRoutes.ts:448` |
| `POST` | `/api/tts/elevenlabs/create-voice-from-preview` | `server/elevenLabsTtsRoutes.ts:615` |
| `POST` | `/api/tts/elevenlabs/search-library` | `server/elevenLabsTtsRoutes.ts:945` |
| `POST` | `/api/tts/elevenlabs/add-shared-voice` | `server/elevenLabsTtsRoutes.ts:948` |
| `GET` | `/api/tts/elevenlabs/subscription` | `server/elevenLabsTtsRoutes.ts:1029` |
| `POST` | `/api/facebook/register-identity` | `server/facebookDataDeletion.ts:1024` |
| `POST` | `/api/facebook/complete-client-deletion` | `server/facebookDataDeletion.ts:1087` |
| `POST` | `/api/facebook/data-deletion` | `server/facebookDataDeletion.ts:1250` |
| `POST` | `/facebook/data-deletion` | `server/facebookDataDeletion.ts:1250` |
| `GET` | `/api/facebook/data-deletion` | `server/facebookDataDeletion.ts:1256` |
| `GET` | `/facebook/data-deletion` | `server/facebookDataDeletion.ts:1256` |
| `GET` | `/api/facebook/data-deletion/status/:code` | `server/facebookDataDeletion.ts:1261` |
| `GET` | `/data-deletion` | `server/facebookDataDeletion.ts:1291` |
| `GET` | `/data-deletion/facebook` | `server/facebookDataDeletion.ts:1291` |
| `GET` | `/data-deletion/facebook/:code` | `server/facebookDataDeletion.ts:1321` |
| `GET` | `/api/admin/facebook-data-deletions` | `server/facebookDataDeletion.ts:1348` |
| `POST` | `/api/generate-image` | `server/imageGenerationRoutes.ts:377` |
| `POST` | `/api/admin/update-novel-cover` | `server/imageGenerationRoutes.ts:619` |
| `POST` | `/api/admin/generate-novel-cover` | `server/imageGenerationRoutes.ts:663` |
| `POST` | `/api/admin/add-cover-title-author` | `server/imageGenerationRoutes.ts:898` |
| `POST` | `/api/admin/audit-cover-typography` | `server/imageGenerationRoutes.ts:949` |
| `GET` | `/api/admin/audit-cover-typography` | `server/imageGenerationRoutes.ts:991` |
| `POST` | `/api/admin/cover-regeneration-job/start` | `server/imageGenerationRoutes.ts:1019` |
| `GET` | `/api/admin/cover-regeneration-job/status` | `server/imageGenerationRoutes.ts:1070` |
| `POST` | `/api/admin/cover-regeneration-job/stop` | `server/imageGenerationRoutes.ts:1097` |
| `POST` | `/api/nano-banana-layers/decompose` | `server/imageGenerationRoutes.ts:1103` |
| `POST` | `/api/nano-banana-layers/edit-layer` | `server/imageGenerationRoutes.ts:1213` |
| `POST` | `/api/nano-banana-layers/composite` | `server/imageGenerationRoutes.ts:1397` |
| `POST` | `/api/nano-banana-layers/progressive-step` | `server/imageGenerationRoutes.ts:1448` |
| `POST` | `/api/nano-banana-layers/director-qa` | `server/imageGenerationRoutes.ts:1766` |
| `GET` | `/api/import/error-queue` | `server/importErrorQueueStore.ts:334` |
| `POST` | `/api/import/error-queue/:errorId/status` | `server/importErrorQueueStore.ts:398` |
| `POST` | `/api/import/error-queue/clear` | `server/importErrorQueueStore.ts:436` |
| `GET` | `/api/catalog/imported` | `server/importQueueRoutes.ts:230` |
| `POST` | `/api/catalog/imported` | `server/importQueueRoutes.ts:268` |
| `POST` | `/api/catalog/imported/migrate` | `server/importQueueRoutes.ts:333` |
| `GET` | `/api/import-queue` | `server/importQueueRoutes.ts:393` |
| `POST` | `/api/import-queue` | `server/importQueueRoutes.ts:409` |
| `POST` | `/api/import-queue/batch` | `server/importQueueRoutes.ts:445` |
| `PATCH` | `/api/import-queue/:id` | `server/importQueueRoutes.ts:479` |
| `DELETE` | `/api/import-queue/:id` | `server/importQueueRoutes.ts:525` |
| `POST` | `/api/import-queue/batch-delete` | `server/importQueueRoutes.ts:559` |
| `POST` | `/api/import-queue/migrate` | `server/importQueueRoutes.ts:607` |
| `GET` | `/api/catalog/bootstrap` | `server/importQueueRoutes.ts:634` |
| `GET` | `/api/catalog/archived` | `server/importQueueRoutes.ts:676` |
| `POST` | `/api/catalog/archived` | `server/importQueueRoutes.ts:708` |
| `DELETE` | `/api/catalog/archived/:novelId` | `server/importQueueRoutes.ts:729` |
| `GET` | `/api/import-queue/reimport` | `server/importQueueRoutes.ts:754` |
| `POST` | `/api/import-queue/reimport` | `server/importQueueRoutes.ts:828` |
| `POST` | `/api/import-queue/reimport/bulk` | `server/importQueueRoutes.ts:850` |
| `DELETE` | `/api/import-queue/reimport/:novelId` | `server/importQueueRoutes.ts:869` |
| `POST` | `/api/import-queue/reimport/batch-remove` | `server/importQueueRoutes.ts:890` |
| `GET` | `/api/import-queue/book-search` | `server/importQueueRoutes.ts:918` |
| `GET` | `/api/import/search` | `server/importSearchRoutes.ts:313` |
| `GET` | `/api/import/fetch` | `server/importStepRoutes.ts:24` |
| `POST` | `/api/import/metadata` | `server/importStepRoutes.ts:41` |
| `POST` | `/api/import/characters` | `server/importStepRoutes.ts:85` |
| `POST` | `/api/import/chapters` | `server/importStepRoutes.ts:160` |
| `POST` | `/api/import/process-chapter` | `server/importStepRoutes.ts:208` |
| `GET` | `/api/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:414` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights/discover` | `server/popularHighlights.ts:460` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights/generate` | `server/popularHighlights.ts:695` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:803` |
| `PATCH` | `/api/admin/novels/:novelId/popular-highlights/:highlightId` | `server/popularHighlights.ts:895` |
| `DELETE` | `/api/admin/novels/:novelId/popular-highlights/:highlightId` | `server/popularHighlights.ts:971` |
| `DELETE` | `/api/admin/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:1005` |
| `POST` | `/api/share-quote-card` | `server/quoteShareCardStore.ts:448` |
| `GET` | `/share/quote/:id/image.png` | `server/quoteShareCardStore.ts:538` |
| `GET` | `/share/quote/:id` | `server/quoteShareCardStore.ts:560` |
| `POST` | `/api/companion` | `server/readerAiRoutes.ts:150` |
| `POST` | `/api/distill-visual-prompt` | `server/readerAiRoutes.ts:230` |
| `POST` | `/api/analyze-background-transitions` | `server/readerAiRoutes.ts:314` |
| `POST` | `/api/craft-beat-visual-prompt` | `server/readerAiRoutes.ts:503` |
| `POST` | `/api/chat` | `server/readerAiRoutes.ts:607` |
| `POST` | `/api/vocabulary/curate` | `server/readerAiRoutes.ts:715` |
| `POST` | `/api/related-books/discover` | `server/readerAiRoutes.ts:933` |
| `POST` | `/api/highlights/discover-popular` | `server/readerAiRoutes.ts:1184` |
| `POST` | `/api/import-queue/author-works` | `server/readerAiRoutes.ts:1493` |
| `POST` | `/api/save-image` | `server/s3StorageRoutes.ts:116` |
| `POST` | `/api/s3/upload-json` | `server/s3StorageRoutes.ts:152` |
| `POST` | `/api/s3/upload` | `server/s3StorageRoutes.ts:194` |
| `GET` | `/api/s3/list` | `server/s3StorageRoutes.ts:273` |
| `GET` | `/api/s3/exists` | `server/s3StorageRoutes.ts:335` |
| `POST` | `/api/s3/get-object-post` | `server/s3StorageRoutes.ts:360` |
| `POST` | `/api/admin/update-thematic-backgrounds` | `server/s3StorageRoutes.ts:409` |
| `POST` | `/api/s3/reindex` | `server/s3StorageRoutes.ts:432` |
| `POST` | `/api/s3/put-object-post` | `server/s3StorageRoutes.ts:581` |
| `GET` | `/api/s3/versions` | `server/s3StorageRoutes.ts:622` |
| `POST` | `/api/s3/archive-version` | `server/s3StorageRoutes.ts:638` |
| `POST` | `/api/s3/restore-version` | `server/s3StorageRoutes.ts:661` |
| `DELETE` | `/api/s3/versions` | `server/s3StorageRoutes.ts:682` |
| `GET` | `/api/s3/get` | `server/s3StorageRoutes.ts:698` |
| `GET` | `/api/s3/get-base64` | `server/s3StorageRoutes.ts:855` |
| `DELETE` | `/api/s3/delete` | `server/s3StorageRoutes.ts:920` |
| `POST` | `/api/s3/copy` | `server/s3StorageRoutes.ts:958` |
| `POST` | `/api/s3/clear-novel` | `server/s3StorageRoutes.ts:994` |
| `POST` | `/api/s3/clear-all` | `server/s3StorageRoutes.ts:1063` |
| `POST` | `/api/library-search/warm` | `server/searchAndCostRoutes.ts:109` |
| `GET` | `/api/library-search` | `server/searchAndCostRoutes.ts:124` |
| `GET` | `/api/related-novels/:novelId` | `server/searchAndCostRoutes.ts:343` |
| `POST` | `/api/related-novels/:novelId/regenerate` | `server/searchAndCostRoutes.ts:427` |
| `GET` | `/api/admin/search-index/status` | `server/searchAndCostRoutes.ts:474` |
| `POST` | `/api/admin/search-index/embed` | `server/searchAndCostRoutes.ts:497` |
| `POST` | `/api/admin/search-index/reindex` | `server/searchAndCostRoutes.ts:559` |
| `GET` | `/api/admin/cost-dashboard/summary` | `server/searchAndCostRoutes.ts:605` |
| `GET` | `/api/admin/cost-dashboard/export.csv` | `server/searchAndCostRoutes.ts:619` |
| `POST` | `/api/admin/cost-dashboard/clear` | `server/searchAndCostRoutes.ts:636` |
| `GET` | `/api/admin/ai-model-settings` | `server/textAiModelConfig.ts:785` |
| `PUT` | `/api/admin/ai-model-settings` | `server/textAiModelConfig.ts:801` |
| `POST` | `/api/admin/ai-model-settings/ping` | `server/textAiModelConfig.ts:852` |
| `POST` | `/api/translate` | `server/translationRoutes.ts:69` |
| `GET` | `/api/books/:novelId/prompt-config` | `server/userAndBookDataRoutes.ts:565` |
| `PUT` | `/api/books/:novelId/prompt-config` | `server/userAndBookDataRoutes.ts:604` |
| `POST` | `/api/books/:novelId/import-json` | `server/userAndBookDataRoutes.ts:663` |
| `DELETE` | `/api/books/:novelId/voice-config` | `server/userAndBookDataRoutes.ts:736` |
| `POST` | `/api/admin/migrate-books-to-s3` | `server/userAndBookDataRoutes.ts:757` |
| `GET` | `/api/user/settings/global` | `server/userAndBookDataRoutes.ts:867` |
| `PUT` | `/api/user/settings/global` | `server/userAndBookDataRoutes.ts:887` |
| `GET` | `/api/user/settings/novel/:novelId` | `server/userAndBookDataRoutes.ts:919` |
| `PUT` | `/api/user/settings/novel/:novelId` | `server/userAndBookDataRoutes.ts:943` |
| `POST` | `/api/user/profile` | `server/userAndBookDataRoutes.ts:977` |
| `GET` | `/api/admin/users` | `server/userAndBookDataRoutes.ts:1009` |
| `POST` | `/api/admin/migrate-users-from-firestore` | `server/userAndBookDataRoutes.ts:1021` |
| `GET` | `/api/user/annotations` | `server/userAndBookDataRoutes.ts:1041` |
| `GET` | `/api/user/bookmarks` | `server/userAndBookDataRoutes.ts:1059` |
| `PUT` | `/api/user/bookmarks/:id` | `server/userAndBookDataRoutes.ts:1080` |
| `DELETE` | `/api/user/bookmarks/:id` | `server/userAndBookDataRoutes.ts:1103` |
| `GET` | `/api/user/highlights` | `server/userAndBookDataRoutes.ts:1124` |
| `PUT` | `/api/user/highlights/:id` | `server/userAndBookDataRoutes.ts:1145` |
| `DELETE` | `/api/user/highlights/:id` | `server/userAndBookDataRoutes.ts:1168` |
| `GET` | `/api/user/chats` | `server/userAndBookDataRoutes.ts:1189` |
| `PUT` | `/api/user/chats/:id` | `server/userAndBookDataRoutes.ts:1210` |
| `DELETE` | `/api/user/chats/:id` | `server/userAndBookDataRoutes.ts:1229` |
| `GET` | `/api/user/vocabulary/:novelId` | `server/userAndBookDataRoutes.ts:1254` |
| `PUT` | `/api/user/vocabulary/:novelId/:wordId` | `server/userAndBookDataRoutes.ts:1276` |
| `DELETE` | `/api/user/vocabulary/:novelId/:wordId` | `server/userAndBookDataRoutes.ts:1299` |
| `GET` | `/api/user/reading-stats` | `server/userAndBookDataRoutes.ts:1325` |
| `PUT` | `/api/user/reading-stats` | `server/userAndBookDataRoutes.ts:1343` |
| `GET` | `/api/user/reading-sessions` | `server/userAndBookDataRoutes.ts:1368` |
| `PUT` | `/api/user/reading-sessions/:id` | `server/userAndBookDataRoutes.ts:1386` |
| `DELETE` | `/api/user/reading-sessions/:id` | `server/userAndBookDataRoutes.ts:1409` |
| `POST` | `/api/user/reading-sessions/batch-delete` | `server/userAndBookDataRoutes.ts:1430` |
| `DELETE` | `/api/user/reading-sessions` | `server/userAndBookDataRoutes.ts:1452` |
| `GET` | `/api/user/reading-history` | `server/userAndBookDataRoutes.ts:1473` |
| `POST` | `/api/user/reading-history/entries` | `server/userAndBookDataRoutes.ts:1491` |
| `POST` | `/api/user/reading-history/delete-entries` | `server/userAndBookDataRoutes.ts:1514` |
| `DELETE` | `/api/user/reading-history/day/:dateKey` | `server/userAndBookDataRoutes.ts:1536` |
| `DELETE` | `/api/user/reading-history` | `server/userAndBookDataRoutes.ts:1557` |
| `GET` | `/api/admin/users/:uid/reading-history` | `server/userAndBookDataRoutes.ts:1574` |
| `GET` | `/api/user/progress` | `server/userAndBookDataRoutes.ts:1598` |
| `GET` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1613` |
| `PUT` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1663` |
| `DELETE` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1714` |
| `DELETE` | `/api/user/progress` | `server/userAndBookDataRoutes.ts:1742` |
| `POST` | `/api/user/sync-batch` | `server/userAndBookDataRoutes.ts:1760` |
| `POST` | `/api/user/migrate-from-firestore` | `server/userAndBookDataRoutes.ts:1904` |
| `DELETE` | `/api/user/account` | `server/userAndBookDataRoutes.ts:1999` |

## React Components (`src/components/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/components/AboutPage.tsx` | 247 | `AboutPage`:18 |
| `src/components/admin/adminAssetUtils.ts` | 37 | `appendCacheBuster`:1, `cleanS3AssetUrl`:16 |
| `src/components/admin/AdminBookMetadataTab.tsx` | 532 | `BookMetadataUpdatePayload`:19, `AdminBookMetadataTabProps`:25, `AdminBookMetadataTab`:64 |
| `src/components/admin/AdminExportTab.tsx` | 543 | `AdminEpubOptions`:21, `AdminEpubSummaryStats`:31, `AdminExportTabProps`:39, `AdminExportTab`:58 |
| `src/components/admin/AdminOverlayModals.tsx` | 1033 | `AdminOverlayModalsProps`:28, `AdminOverlayModals`:119 |
| `src/components/admin/AdminPromptsTab.tsx` | 744 | `AdminPromptsTabProps`:93, `AdminPromptsTab`:111 |
| `src/components/admin/AdminSearchableSelect.tsx` | 351 | `SearchableSelectOption`:7, `AdminSearchableSelectProps`:15, `AdminSearchableSelect`:31 |
| `src/components/admin/AdminSpritesTab.tsx` | 338 | `AdminSpritesTabProps`:20, `AdminSpritesTab`:51 |
| `src/components/admin/AdminVoicesTab.tsx` | 847 | `VoicePickerProps`:23, `VoicePicker`:34, `HoveredVoiceCharacterState`:303, `AdminVoicesTabProps`:316, `AdminVoicesTab`:351 |
| `src/components/admin/NanoBananaLayerStudio.tsx` | 393 | `NanoBananaLayerStudioProps`:18, `NanoBananaLayerStudio`:83 |
| `src/components/admin/StageVersionArchiveDrawer.tsx` | 305 | `StageVersionArchiveDrawer`:68 |
| `src/components/admin/StyleGuideAssetPickerModal.tsx` | 651 | `StyleGuideAssetPickerModal`:71 |
| `src/components/AdminPanel.tsx` | 5721 | `AdminTab`:125, `AdminPanel`:181 |
| `src/components/AmbientAtmosphereSelector.tsx` | 587 | `renderAtmosphereIcon`:30, `AmbientAtmosphereSelector`:70 |
| `src/components/AnchoredDropdownPortal.tsx` | 268 | `AnchoredDropdownAlign`:6, `AnchoredDropdownPortalProps`:8, `AnchoredDropdownPortal`:92 |
| `src/components/AnnotationDialog.tsx` | 421 | `AnnotationDialog`:37 |
| `src/components/ApiCostDashboard.tsx` | 2106 | `ApiCostDashboard`:340 |
| `src/components/AppErrorBoundary.tsx` | 110 | `AppErrorBoundary`:16 |
| `src/components/AppModalsHost.tsx` | 2495 | `InlineModalKey`:195, `AppModalsHostProps`:205, `AppModalsHost`:479 |
| `src/components/AuthModal.tsx` | 1009 | `AuthModal`:91 |
| `src/components/AuthorBibliographySection.tsx` | 1252 | `AuthorBibliographySection`:91 |
| `src/components/AuthorFilterDropdown.tsx` | 373 | `AuthorFilterDropdown`:27 |
| `src/components/BackgroundSelector.tsx` | 1922 | `BackgroundSelector`:74 |
| `src/components/BatchImportRunner.tsx` | 2160 | `BatchItemStatus`:74, `BatchImportRunner`:124 |
| `src/components/BookImporterTab.tsx` | 4850 | `BookImportDraft`:114, `BookImporterTab`:214 |
| `src/components/BookmarksHighlightsModal.tsx` | 2937 | `BookmarksHighlightsModal`:94 |
| `src/components/BookPremiseTooltip.tsx` | 248 | `ResolveBookPremiseInput`:12, `resolveBookPremise`:25, `BookPremiseTooltipProps`:81, `BookPremiseTooltip`:88 |
| `src/components/CachedAsset.tsx` | 689 | `AssetStoreType`:8, `normalizeAssetCacheKey`:113, `getCachedAssetObjectUrl`:222, `evictAssetFromMemoryCache`:264, `invalidateCachedImageUrl`:307, _+2 more_ |
| `src/components/CatalogNovelCards.tsx` | 977 | `LOADED_LANDING_COVER_URLS`:23, `prewarmLandingCoverThumbnail`:29, `LandingCoverImageProps`:36, `LandingCoverImage`:45, `CatalogCardHandlers`:83, _+4 more_ |
| `src/components/CatalogNovelCoverFlipCard.tsx` | 926 | `CatalogNovelCoverFlipCard`:66 |
| `src/components/CentralErrorRepositoryDashboard.tsx` | 1261 | `CentralErrorRepositoryDashboard`:223 |
| `src/components/ChapterTreeModal.tsx` | 960 | `ChapterTreeModal`:69 |
| `src/components/CharacterHoverCard.tsx` | 355 | `CharacterHoverCard`:34 |
| `src/components/CharacterPortraitModals.tsx` | 650 | `RegeneratePortraitModalProps`:13, `RegeneratePortraitModal`:25, `PortraitHistoryModalProps`:172, `PortraitHistoryModal`:188, `CharacterLoreModalProps`:437, _+1 more_ |
| `src/components/CharacterVoiceModal.tsx` | 1440 | `SelectedCharacterVoiceTarget`:39, `CharacterVoiceModal`:68 |
| `src/components/CloudSyncStatusDashboard.tsx` | 528 | `CloudSyncStatusDashboardProps`:35, `CloudSyncStatusDashboard`:58, `CloudSyncStatusModalProps`:402, `CloudSyncStatusModal`:413 |
| `src/components/DialoguePageTurn.tsx` | 233 | `PageTurnDirection`:10, `useDialoguePageDirection`:24, `DialoguePageTurnContainer`:164, `PageTurnSheen`:202 |
| `src/components/DonateOptionsGrid.tsx` | 146 | `DonateOptionsGrid`:24 |
| `src/components/DramatisPersonaeModal.tsx` | 931 | `DramatisPersonaeModal`:106 |
| `src/components/FeaturesPage.tsx` | 741 | `FeaturesPage`:51 |
| `src/components/GoalStreakModal.tsx` | 2399 | `GoalStreakModalTab`:72, `ReadingDisplayMetric`:79, `OverviewChartMode`:81, `GoalStreakModal`:470 |
| `src/components/ImageGenerator.tsx` | 216 | `ImageGenerator`:34 |
| `src/components/import-queue/importQueueTypes.ts` | 151 | `PRIORITY_LABELS`:16, `formatAddedDate`:22, `formatShortDateTime`:33, `formatShortBatchId`:44, `ImportQueueTab`:49, _+9 more_ |
| `src/components/import-queue/QueueAddBookDrawer.tsx` | 277 | `QueueAddBookDrawerProps`:23, `QueueAddBookDrawer`:43 |
| `src/components/import-queue/QueueReimportTab.tsx` | 637 | `QueueReimportTabProps`:25, `QueueReimportTab`:68 |
| `src/components/import-queue/QueueStatusListSection.tsx` | 1602 | `QueueStatusListSectionProps`:54, `QueueStatusListSection`:132 |
| `src/components/ImportJobsOverview.tsx` | 2479 | `ImportJobsOverview`:289 |
| `src/components/ImportPopularHighlightsPanel.tsx` | 783 | `ImportPopularHighlightsPanelProps`:27, `ImportPopularHighlightsPanel`:83 |
| `src/components/ImportQueueAuthorBrowser.tsx` | 1795 | `ImportQueueAuthorBrowser`:609 |
| `src/components/ImportQueueListBrowser.tsx` | 1530 | `ImportQueueListBrowser`:412 |
| `src/components/ImportQueueModal.tsx` | 3975 | `ImportQueueModal`:186 |
| `src/components/IntroductionPage.tsx` | 1294 | `IntroductionPage`:736 |
| `src/components/landing/BookContextMenu.tsx` | 827 | `BookContextMenuState`:36, `BeginReadingSubmenuState`:42, `BookContextMenuProps`:48, `BookContextMenu`:91 |
| `src/components/landing/CurrentlyReadingShelf.tsx` | 849 | `CrDragOverlayMetrics`:28, `CurrentlyReadingShelfProps`:35, `CurrentlyReadingShelf`:84 |
| `src/components/landing/LandingActivityPopovers.tsx` | 1209 | `PopoverAnchorRect`:40, `RecentHighlightTooltipItem`:47, `renderHighlightedContextText`:51, `LandingActivityPopoversProps`:79, `LandingActivityPopovers`:133 |
| `src/components/LanguageSelector.tsx` | 230 | `LanguageSelectorProps`:8, `LanguageSelector`:15 |
| `src/components/LibrarySearchModal.tsx` | 3489 | `LibrarySearchModal`:163 |
| `src/components/MarketingPage.tsx` | 301 | `MarketingPage`:30 |
| `src/components/MenuQuickJumpBar.tsx` | 291 | `MenuQuickJumpBar`:21 |
| `src/components/MiniAccumulationSparkline.tsx` | 118 | `MiniAccumulationSparkline`:16 |
| `src/components/ModalMaximizeButton.tsx` | 225 | `MOBILE_MODAL_MEDIA_QUERY`:4, `isMobileModalViewport`:6, `useModalMaximize`:32, `useModalMaximizeMap`:69, `ModalMaximizeButton`:127, _+1 more_ |
| `src/components/NewUserAlertBanner.tsx` | 208 | `NewUserAlertBannerProps`:7, `NewUserAlertBanner`:34 |
| `src/components/NovelLanding.tsx` | 5053 | `NovelLanding`:208 |
| `src/components/OfflineIndicator.tsx` | 172 | `OfflineIndicatorProps`:10, `OfflineIndicator`:16 |
| `src/components/OfflineLibraryModal.tsx` | 939 | `OfflineLibraryModalProps`:40, `OfflineLibraryModal`:51 |
| `src/components/PreviewAllVoicesModal.tsx` | 931 | `ElevenLabsVoiceOption`:17, `PreviewAllVoicesModal`:61 |
| `src/components/PrivacyPolicyPage.tsx` | 150 | `PrivacyPolicyPage`:24 |
| `src/components/ProgressView.tsx` | 831 | `ProgressView`:29 |
| `src/components/PWAInstallButton.tsx` | 297 | `PWAInstallButton`:13 |
| `src/components/QuickJumpModal.tsx` | 1718 | `QuickJumpModal`:85 |
| `src/components/QuoteShareModal.tsx` | 1072 | `QuoteShareModal`:51 |
| `src/components/ReaderBottomControls.tsx` | 299 | `ReaderBottomControlsProps`:18, `ReaderBottomControls`:48 |
| `src/components/ReaderChatModal.tsx` | 1054 | `ReadingChatContext`:36, `ReaderChatModal`:66 |
| `src/components/ReaderNovelTimer.tsx` | 152 | `formatNovelTimerClock`:19, `ReaderNovelTimer`:34 |
| `src/components/ReaderSideNotesPanel.tsx` | 653 | `PendingCompanionQuery`:29, `ReaderSideNotesPanel`:60 |
| `src/components/ReaderTopDropdowns.tsx` | 993 | `ReaderTopDropdowns`:147 |
| `src/components/ReaderUtilityModals.tsx` | 538 | `VoiceSettingsModalProps`:13, `VoiceSettingsModal`:30, `NavigationModalProps`:408, `NavigationModal`:421 |
| `src/components/ReadingAccumulationChart.tsx` | 546 | `ReadingAccumulationChartProps`:163, `ReadingAccumulationChart`:176 |
| `src/components/ReadingCalendarHeatmap.tsx` | 1585 | `CalendarDisplayMetric`:33, `ReadingCalendarHeatmap`:218 |
| `src/components/ReadingHistoryModal.tsx` | 2718 | `ReadingHistoryJumpTarget`:43, `ReadingHistoryModal`:337 |
| `src/components/ReadingMilestoneProgressBar.tsx` | 1005 | `ChapterSpan`:17, `ReadingMilestoneNode`:28, `ComputedReadingMilestones`:43, `computeReadingMilestones`:131, `ReadingMilestoneProgressBarProps`:393, _+1 more_ |
| `src/components/ReadingSessionLogModal.tsx` | 1580 | `ReadingSessionLogView`:105, `ReadingSessionLogModal`:1318 |
| `src/components/ReadingSessionSummaryModal.tsx` | 493 | `ReadingSessionSummaryData`:28, `ReadingSessionSummaryModal`:52 |
| `src/components/ReadingSpeedControl.tsx` | 419 | `MIN_READING_SPEED`:6, `MAX_READING_SPEED`:7, `READING_SPEED_STEP`:8, `clampReadingSpeed`:12, `formatReadingSpeed`:18, _+2 more_ |
| `src/components/ReadingTimeline.tsx` | 3490 | `ReadingTimelineProps`:55, `hashFallbackColor`:216, `computeDisplayBookColor`:224, `ReadingTimeline`:621, `TodayReadingTimelineProps`:2683, _+1 more_ |
| `src/components/RelatedBooksSection.tsx` | 1860 | `GeminiRelatedImportedItem`:58, `GeminiRelatedUnimportedItem`:63, `GeminiRelatedBooksPayload`:73, `SemanticRelatedCandidate`:81, `RelatedNovelMatch`:89, _+2 more_ |
| `src/components/RelationshipMapModal.tsx` | 2787 | `RelationshipMapModal`:73 |
| `src/components/search/CharacterSearchAvatar.tsx` | 70 | `resolveSearchCharacterSpriteUrl`:7, `CharacterSearchAvatarProps`:24, `CharacterSearchAvatar`:33 |
| `src/components/search/SearchEmptyRecentView.tsx` | 729 | `SearchEmptyRecentViewProps`:43, `SearchEmptyRecentView`:76 |
| `src/components/search/SearchResultsSections.tsx` | 1389 | `SearchResultsSectionsProps`:34, `SearchResultsSections`:95 |
| `src/components/SearchableBookDropdown.tsx` | 567 | `SearchableBookOption`:7, `SearchableBookDropdownProps`:15, `SearchableBookDropdown`:56 |
| `src/components/SearchVoiceLibraryPanel.tsx` | 936 | `SharedLibraryVoice`:23, `SearchVoiceCharacterInfo`:40, `SearchVoiceLibraryPanel`:137 |
| `src/components/SessionGoalTimer.tsx` | 954 | `useSessionGoalTimer`:42, `SessionGoalTimerButtonProps`:50, `SessionGoalTimerButton`:57, `SessionGoalCompletionBannerProps`:844, `SessionGoalCompletionBanner`:848 |
| `src/components/SettingsModal.tsx` | 1744 | `SettingsModalProps`:55, `SettingsModal`:96 |
| `src/components/ShakespeareModernPanel.tsx` | 637 | `ShakespeareModernPanel`:115 |
| `src/components/SmartBackgroundHarnessPanel.tsx` | 3700 | `SmartBackgroundHarnessPanel`:159 |
| `src/components/SocialShareIcons.tsx` | 79 | `XBrandIcon`:7, `ThreadsBrandIcon`:13, `BlueskyBrandIcon`:30, `WhatsAppBrandIcon`:36, `RedditBrandIcon`:52, _+1 more_ |
| `src/components/SourceFilterDropdown.tsx` | 473 | `SourceFacetCounts`:13, `SourceFilterDropdown`:43 |
| `src/components/StackedDialogueRow.tsx` | 1440 | `StackedFontSizePreset`:46, `StackedRowHandlers`:55, `StackedDialogueRowProps`:334, `StackedDialogueRow`:379 |
| `src/components/StackedReaderHost.tsx` | 791 | `StackedReaderHostProps`:37, `StackedReaderHost`:167 |
| `src/components/StackedReaderView.tsx` | 4041 | `StackedReaderViewProps`:108, `StackedReaderView`:268 |
| `src/components/StageTextureOverlay.tsx` | 190 | `StageTextureType`:7, `StageTextureOption`:9, `STAGE_TEXTURE_STORAGE_KEY`:16, `STAGE_TEXTURE_INTENSITY_STORAGE_KEY`:17, `DEFAULT_STAGE_TEXTURE`:18, _+12 more_ |
| `src/components/SupportPage.tsx` | 295 | `SupportPage`:27 |
| `src/components/ThematicGalleryTab.tsx` | 633 | `ThematicBackgroundEntry`:26, `ThematicGalleryTab`:169 |
| `src/components/TruncatedBlurbTooltip.tsx` | 188 | `TruncatedBlurbTooltipProps`:15, `textEndsWithEllipsis`:32, `isElementVisuallyTruncated`:36, `TruncatedBlurbTooltip`:56 |
| `src/components/VisualImmersiveLeaf.tsx` | 215 | `VisualImmersiveProgressBarProps`:18, `VisualImmersiveProgressBar`:28, `VisualImmersiveDialogueTextProps`:55, `VisualImmersiveDialogueText`:82 |
| `src/components/VisualStageHeader.tsx` | 1155 | `VisualStageNavMenu`:42, `VisualStageHeaderProps`:44, `VisualStageHeader`:97 |
| `src/components/VisualStageReaderHost.tsx` | 1896 | `VisualStageReaderHostProps`:61, `VisualStageReaderHost`:160 |
| `src/components/VocabHoverCard.tsx` | 719 | `VocabHoverWindowState`:17, `VocabHoverCard`:118 |
| `src/components/VocabularyBuilderModal.tsx` | 2636 | `VocabularyBuilderModal`:130 |
| `src/components/VocabWordTooltip.tsx` | 183 | `VocabWordTooltip`:13 |
| `src/components/VoiceTagsControl.tsx` | 249 | `VoiceTagsControl`:18 |
| `src/components/WorkerInstanceUtilizationBadge.tsx` | 401 | `buildWorkerUtilizationTooltip`:21, `WorkerInstanceUtilizationBadge`:47, `WorkerInstanceBreakdownStrip`:125 |

## Server Modules (`server.ts`, `server/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `server.ts` | 3547 | `ErrorOverlay`:2018, `createHotContext`:2023, `injectQuery`:2037, `updateStyle`:2051, `removeStyle`:2071 |
| `server/adaptationAccess.ts` | 624 | `AdaptationAccessDeps`:15, `canAccessAdaptations`:50, `isAdaptationMetadata`:54, `invalidateAdaptationNovelIdsCache`:61, `getAdaptationNovelIdsSet`:66, `isAdaptationNovelId`:127, _+19 more_ |
| `server/apiCostTracker.ts` | 2738 | `ApiCostProvider`:31, `ApiCostCallType`:38, `ApiCostCallContext`:48, `ModelPricingEntry`:59, `ApiCostEvent`:72, `CostBreakdownRow`:105, _+21 more_ |
| `server/authAndQuota.ts` | 703 | `ADMIN_EMAIL`:7, `VerifiedAuthUser`:9, `QuotaCategory`:16, `QuotaBucketState`:18, `verifyFirebaseIdToken`:142, `attachAuthUserMiddleware`:240, _+6 more_ |
| `server/backgroundTransitionDirector.ts` | 1514 | `BackgroundPacingMode`:4, `BackgroundVisualKind`:6, `ProgressiveLayerAction`:8, `ProgressiveLayerKind`:15, `BackgroundTransitionChangeType`:17, `BackgroundTransitionDecision`:25, _+13 more_ |
| `server/bookImportPipeline.ts` | 11502 | `normalizeChapterConcurrency`:290, `resolveEffectiveChapterBatchSize`:297, `normalizeImportMaxInstances`:371, `BookImportPipelineDeps`:380, `ImportJobStatus`:415, `ImportReviewCharacterSummary`:423, _+5 more_ |
| `server/bookInsideFlapRoutes.ts` | 695 | `BookInsideFlapAuthorData`:10, `BookInsideFlapBookData`:21, `BookInsideFlapResponse`:31, `extractPrimaryAuthorName`:73, `parseBookExtractForInsideFlap`:237, `registerBookInsideFlapRoutes`:384 |
| `server/catalogMetadataRoutes.ts` | 1044 | `ValidatedBasicBookMetadataPatch`:44, `validateBasicBookMetadataPatch`:48, `CatalogMetadataRoutesDeps`:193, `ShortAdaptationMatch`:201, `ShortAdaptationExcluded`:211, `classifyShortAdaptations`:223, _+1 more_ |
| `server/catalogStore.ts` | 650 | `CatalogBundleKind`:29, `CoreCatalogBundlePayload`:31, `ThematicCatalogBundlePayload`:41, `AuxiliaryCatalogBundlePayload`:46, `CatalogBundleMap`:59, `CatalogStoreDeps`:65, _+12 more_ |
| `server/centralErrorRepository.ts` | 2048 | `CentralErrorSource`:11, `CentralErrorSeverity`:19, `CentralErrorStatus`:21, `ErrorBreadcrumb`:23, `SerializedErrorCause`:31, `CentralErrorRequestSnapshot`:39, _+26 more_ |
| `server/cloudflareImageHelper.ts` | 399 | `DEFAULT_CLOUDFLARE_IMAGE_MODEL`:14, `CloudflareImageConfig`:22, `CloudflareImageGenerationParams`:29, `CloudflareImageGenerationResult`:40, `getCloudflareImageConfig`:76, `isCloudflareWorkersAiConfigured`:97, _+3 more_ |
| `server/coverAnimationRoutes.ts` | 413 | `VALID_COVER_NOVEL_ID_RE`:16, `detectImageMimeFromBuffer`:18, `CoverAnimationRoutesDeps`:46, `registerCoverAnimationRoutes`:64 |
| `server/coverAuditHelper.ts` | 575 | `COVER_AUDIT_MODEL`:11, `DEFAULT_COVER_AUDIT_S3_KEY`:12, `CoverAuditDeps`:14, `CoverAuditItemResult`:23, `CoverAuditSummary`:36, `CoverAuditReport`:47, _+2 more_ |
| `server/coverRegenerationJob.ts` | 1098 | `COVER_REGEN_JOB_S3_KEY`:40, `COVER_ORIGINALS_PREFIX`:41, `COVER_REGEN_MODEL`:42, `CoverRegenJobDeps`:44, `CoverRegenItemStatus`:55, `CoverRegenItemState`:57, _+10 more_ |
| `server/coverTypographyHelper.ts` | 659 | `CoverTypographyDeps`:29, `AddCoverTitleAuthorParams`:40, `AddCoverTitleAuthorResult`:47, `addTitleAndAuthorToNovelCover`:145, `CoverTypographyAuditItem`:365, `CoverTypographyAuditResult`:375, _+1 more_ |
| `server/distributedImportCoordinator.ts` | 187 | `DistributedWorkerInstanceInfo`:33, `HeadlessWarmupResponse`:35, `DistributedImportStoreAdapter`:52, `getWorkerHostname`:151, `createNeonDistributedStoreAdapter`:159 |
| `server/elevenLabsTtsRoutes.ts` | 1048 | `ElevenLabsTtsRoutesDeps`:16, `isElevenLabsConcurrencyError`:26, `buildVoiceDesignDescription`:37, `extractElevenLabsErrorMessage`:88, `registerElevenLabsTtsRoutes`:113 |
| `server/epubParser.ts` | 928 | `ParsedEpubMetadata`:3, `ParsedEpubChapter`:14, `ParsedEpubBook`:25, `ParseEpubOptions`:43, `decodeEpubHtmlEntities`:171, `epubHtmlToPlainText`:203, _+1 more_ |
| `server/externalImageProviders.ts` | 621 | `DEFAULT_META_MUSE_MODEL`:8, `DEFAULT_OPENAI_IMAGE_FLARE_MODEL`:9, `DEFAULT_OPENAI_RESPONSES_MODEL`:10, `isMetaMuseConfigured`:70, `isOpenAiImageConfigured`:74, `mapAspectRatioToOpenAiSize`:78, _+7 more_ |
| `server/facebookDataDeletion.ts` | 1405 | `FacebookDeletionStatus`:21, `FacebookDeletionRecord`:23, `FacebookDataDeletionDeps`:45, `VerifiedFacebookSignedRequest`:341, `verifyFacebookSignedRequest`:350, `registerFacebookDataDeletionRoutes`:1018 |
| `server/geminiHighlightsDiscovery.ts` | 1430 | `CanonicalBookContext`:24, `StoredPassageCandidate`:35, `GroundingSourceLink`:48, `VerifiedPassageLocation`:53, `DiscoveredHighlightItem`:64, `RejectedQuotationSummary`:77, _+7 more_ |
| `server/geminiImageHelper.ts` | 405 | `DEFAULT_GEMINI_IMAGE_MODEL`:4, `NANO_BANANA_2_IMAGE_MODEL`:5, `NANO_BANANA_PRO_IMAGE_MODEL`:6, `NANO_BANANA_3_IMAGE_MODEL`:7, `GEMINI_PROMPT_REWRITE_MODEL`:8, `ResolvedReferenceImageRole`:10, _+10 more_ |
| `server/geminiRelatedBooks.ts` | 881 | `GeminiRelatedImportedBook`:19, `GeminiRelatedUnimportedBook`:24, `CachedRelatedBooksResult`:34, `RelatedBooksDeps`:44, `buildFallbackRelatedBooks`:639, `getOrGenerateRelatedBooks`:730, _+1 more_ |
| `server/geminiRouteUtils.ts` | 171 | `ParsedGeminiError`:6, `FormattedGeminiRouteError`:12, `parseGeminiUpstreamError`:18, `formatGeminiRouteError`:49, `isNonRetryableGeminiError`:125, `withGeminiRetry`:148 |
| `server/headlessImportWorker.ts` | 6682 | `pauseAllActiveImportWorkersForShutdown`:45, `HEADLESS_WORKER_STATE_S3_KEY`:83, `HEADLESS_WORKER_CONTROL_S3_KEY`:84, `HEADLESS_WORKER_BATCH_HISTORY_S3_KEY`:85, `HEADLESS_WORKER_PRUNE_LOGS_PREFIX`:87, `HeadlessWorkerStatus`:108, _+18 more_ |
| `server/imageGenerationRoutes.ts` | 1974 | `ImageGenerationRoutesDeps`:67, `registerImageGenerationRoutes`:92 |
| `server/importedCatalogManifest.ts` | 498 | `CATALOG_MANIFEST_S3_KEY`:25, `CATALOG_MANIFEST_TTL_MS`:26, `ImportedCatalogManifestNeonStore`:28, `ImportedCatalogManifestDeps`:50, `CatalogManifestPayload`:56, `CatalogManifestCache`:62, _+14 more_ |
| `server/importErrorQueueStore.ts` | 474 | `IMPORT_ERROR_QUEUE_S3_KEY`:21, `IMPORT_ERROR_QUEUE_TTL_MS`:22, `IMPORT_ERROR_QUEUE_MAX_ENTRIES`:23, `SAFE_ERROR_ID_RE`:25, `ImportErrorQueueNeonStore`:29, `ImportErrorQueueDeps`:57, _+9 more_ |
| `server/importHarness.ts` | 2685 | `VOICE_REGISTRY_S3_KEY`:100, `SPRITE_BATCH_SIZE`:101, `HarnessPipelineStage`:144, `SHARED_HARNESS_STAGE_ORDER`:162, `PUBLIC_DOMAIN_SOURCE_PRIORITY`:185, `PublicDomainSourceArchive`:193, _+34 more_ |
| `server/importJobMatchingAndChunking.ts` | 454 | `LIVE_SCRATCH_ACTIVITY_TTL_MS`:15, `MAX_CHAPTER_CHUNK_CHARS`:16, `RecoverableScratchMatchCriteria`:18, `BookJobIdentity`:25, `RecoverableScratchPlanLike`:32, `ScratchPipelineStage`:45, _+16 more_ |
| `server/importPublishing.ts` | 1413 | `collectThemeBackgroundKeys`:82, `buildPublishedNovelMetadata`:95, `buildPublishedCatalogRecord`:207, `buildMergedSpriteAssignments`:267, `ImportPublishingContext`:302, `publishScratchJobAtomically`:357 |
| `server/importQueueRoutes.ts` | 1036 | `ImportQueueRoutesDeps`:60, `registerImportCatalogAndQueueRoutes`:196 |
| `server/importQuotaGuard.ts` | 329 | `ImportQuotaContext`:3, `ImportQuotaHaltEvent`:12, `ImportQuotaHaltError`:33, `isImportQuotaHaltError`:48, `isCreditOrQuotaError`:126, `summarizeCreditOrQuotaError`:134, _+12 more_ |
| `server/importSearchRoutes.ts` | 557 | `ImportSearchRoutesDeps`:4, `BookSearchResult`:8, `CLASSIC_BOOK_TITLES`:16, `decodeXmlEntities`:124, `cleanDisplayTitle`:134, `cleanDisplayAuthor`:142, _+8 more_ |
| `server/importSourceFetcher.ts` | 762 | `MAX_SOURCE_BYTES`:5, `RawSplitChapter`:7, `SafePublicFetchOptions`:15, `isPrivateOrBlockedIp`:115, `assertSafePublicUrl`:187, `resolveGutenbergMirrorFallbackUrl`:246, _+14 more_ |
| `server/importStepRoutes.ts` | 285 | `ImportStepRoutesDeps`:5, `registerImportStepRoutes`:17 |
| `server/importValidationModules.ts` | 1462 | `VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE`:8, `VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE`:9, `VALIDATOR_MAX_DIALOGS_PER_SCENE`:10, `NUMERAL_PATTERN`:12, `FORBIDDEN_GENERIC_SCENE_TITLES`:15, `AUDITED_GENRES_SET`:29, _+27 more_ |
| `server/localS3Emulator.ts` | 471 | `LocalS3EmulatorDeps`:15, `isValidEmulatorNovelId`:23, `resolveSafeLocalS3Path`:35, `createLocalS3EmulatorMiddleware`:96 |
| `server/marketingPageHtml.ts` | 792 | `renderMarketingPageHtml`:12 |
| `server/nanoBananaLayersHelper.ts` | 786 | `StageLayerKind`:9, `ExtractedImagePart`:11, `DecomposedLayerPayload`:16, `DecomposeLayersResult`:24, `EditSingleLayerResult`:30, `extractAllGeminiImageParts`:41, _+9 more_ |
| `server/originalLanguageImporter.ts` | 1335 | `OriginalLanguageSpec`:40, `DetectedOriginalLanguageResult`:153, `OriginalLanguageSourceCandidate`:168, `FetchedOriginalLanguageDocument`:182, `normalizeOriginalLanguageSpec`:195, `classifyAuthoritativeHost`:224, _+5 more_ |
| `server/originalPageLengthLookup.ts` | 1133 | `MIN_ORIGINAL_PAGE_LENGTH`:7, `MAX_ORIGINAL_PAGE_LENGTH`:8, `DEFAULT_GEMINI_BATCH_SIZE`:9, `MAX_GEMINI_BATCH_SIZE`:10, `OriginalPageLengthSource`:15, `normalizeOriginalPageLength`:24, _+8 more_ |
| `server/popularHighlights.ts` | 1042 | `PopularHighlightsRouteDeps`:17, `DiscoveredPopularQuote`:30, `GroundingSourceItem`:42, `registerPopularHighlightsRoutes`:409 |
| `server/privacyPolicyHtml.ts` | 375 | `renderPrivacyPolicyHtml`:18 |
| `server/quoteShareCardStore.ts` | 584 | `StoredQuoteShareMetadata`:11, `registerQuoteShareRoutes`:444 |
| `server/readerAiRoutes.ts` | 1793 | `ReaderAiRoutesDeps`:50, `ALLOWED_IMPORT_QUEUE_GENRES`:81, `normalizeAuthorCacheKey`:110, `registerReaderAiRoutes`:132 |
| `server/reimportAndArchiveStore.ts` | 856 | `REIMPORT_QUEUE_S3_KEY`:30, `REIMPORT_QUEUE_TTL_MS`:31, `ARCHIVED_BOOKS_S3_KEY`:32, `ARCHIVED_BOOKS_TTL_MS`:33, `SAFE_NOVEL_ID_RE`:34, `ReimportAndArchiveNeonStore`:36, _+20 more_ |
| `server/reimportHarness.ts` | 1248 | `MAX_SOURCE_PARSE_ROUNDS`:148, `ReimportPreservationOptions`:150, `DEFAULT_REIMPORT_PRESERVATION_OPTIONS`:168, `normalizeReimportPreservationOptions`:180, `ReimportSnapshot`:213, `AdaptiveSplitChapter`:270, _+8 more_ |
| `server/s3AssetCache.ts` | 719 | `ServerVocabAiCacheEntry`:17, `ServerVocabAiCacheFile`:30, `hashAudioText`:42, `buildValidatedTtsS3Key`:56, `writeTtsAudioToS3Cache`:104, `buildValidatedVocabAiCacheKey`:167, _+7 more_ |
| `server/s3JsonStore.ts` | 114 | `AsyncWriteLock`:7, `KeyedAsyncWriteLock`:12, `createAsyncWriteLock`:17, `createKeyedAsyncWriteLock`:31, `isS3NotFoundError`:49, `readS3BodyBuffer`:60, _+3 more_ |
| `server/s3StorageRoutes.ts` | 1130 | `S3CoverCacheEntry`:35, `S3StorageRoutesDeps`:42, `registerS3StorageRoutes`:94 |
| `server/searchAndCostRoutes.ts` | 650 | `parseCostFiltersFromQuery`:49, `SearchAndCostRoutesDeps`:83, `registerSearchAndCostRoutes`:102 |
| `server/sourceDiscoveryAndCleaning.ts` | 1128 | `DiscoverySourceArchive`:25, `DiscoveredBookSource`:27, `SourceCleaningOptions`:40, `SourceCleaningReport`:47, `AdaptationResearchResult`:61, `searchMultiArchiveSources`:451, _+3 more_ |
| `server/stageImageArchive.ts` | 971 | `ArchivedAssetLayerSnapshot`:15, `ArchivedAssetVersion`:29, `AssetVersionManifest`:52, `ArchiveLiveAssetResult`:61, `ListAssetVersionsResult`:69, `RestoreArchivedAssetResult`:76, _+12 more_ |
| `server/supportPageHtml.ts` | 870 | `renderSupportPageHtml`:22 |
| `server/textAiModelConfig.ts` | 1042 | `TextAiModelId`:5, `ImportPipelineTextModelId`:13, `TextAiModelOption`:15, `TextAiModelSettings`:26, `TEXT_AI_MODEL_OPTIONS`:33, `DEFAULT_TEXT_AI_SETTINGS_REFRESH_TTL_MS`:119, _+19 more_ |
| `server/translationRoutes.ts` | 235 | `TranslationRouteDeps`:54, `registerTranslationRoutes`:65 |
| `server/translatorDetector.ts` | 726 | `formatCatalogPersonName`:70, `extractTranslatorFromStandardEbooksUrl`:94, `extractGutenbergIdFromUrl`:111, `extractTranslatorFromSourceText`:132, `extractTranslatorFromImportSource`:168, `detectTranslatorForImportBook`:185, _+3 more_ |
| `server/userAndBookDataRoutes.ts` | 2018 | `UserAndBookDataDeps`:61, `StoredPromptConfigDocument`:67, `registerUserAndBookDataRoutes`:557 |
| `server/workAuthorityResolver.ts` | 1190 | `WorkAuthorityBookInput`:126, `WorkAuthorityResolutionItem`:137, `WorkAuthorityCatalogResolution`:147, `resolveWorkAuthorityIdsForCatalog`:825, `resolveWorkAuthorityIdsForBook`:1172 |

## Services & Database (`src/services/`, `src/db/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/db/bookRecommendations.ts` | 928 | `SemanticRelatedCandidate`:45, `BookEmbeddingStats`:53, `BookEmbeddingGenerationResult`:62, `invalidateBookRecommendationsCache`:90, `ensureBookEmbeddingColumns`:98, `getBookEmbeddingStats`:114, _+5 more_ |
| `src/db/bootstrapSearchSchema.ts` | 342 | `bootstrapSearchDatabaseSchema`:48, `rebuildSearchVocabulary`:206, `refreshSearchVocabularyForNovel`:236, `hasPassageEmbeddingHnswIndex`:284, `dropPassageEmbeddingHnswIndex`:300, `rebuildPassageEmbeddingHnswIndex`:315 |
| `src/db/catalogIndexer.ts` | 349 | `CatalogBookMeta`:15, `ReindexProgressSnapshot`:24, `getReindexJobSnapshot`:51, `indexCatalogBook`:127, `runCatalogReindex`:182, `runCharacterIndexBackfill`:284 |
| `src/db/drizzle.config.ts` | 47 | _(no named exports)_ |
| `src/db/importStore.ts` | 2836 | `NeonImportQueueRow`:14, `NeonReimportQueueState`:34, `NeonArchivedBooksState`:42, `NeonHeadlessBatchControl`:49, `ensureImportNeonSchema`:263, `isImportNeonReady`:311, _+69 more_ |
| `src/db/index.ts` | 226 | `isNeonConfigured`:31, `isSqlConfigured`:35, `isTooManyConnectionsError`:48, `isTransientSqlConnectionError`:84, `withSqlConnectionRetry`:102, `createPool`:133, _+6 more_ |
| `src/db/librarySearch.ts` | 2343 | `LibrarySearchScope`:22, `LibrarySearchMode`:23, `PassageMatchSource`:24, `SearchIndexChapterInput`:26, `SearchIndexCharacterInput`:43, `IndexBookPayload`:54, _+13 more_ |
| `src/db/schema.ts` | 701 | `users`:30, `userBookmarks`:43, `userHighlights`:70, `userBookChats`:100, `userBookChatMessages`:125, `userVocabulary`:148, _+34 more_ |
| `src/db/semanticSearch.ts` | 1405 | `EMBEDDING_MODEL`:13, `QUERY_EXPANSION_MODEL`:14, `EMBEDDING_DIMENSIONS`:15, `ExpandedQueryResult`:17, `EmbeddingJobSnapshot`:25, `isGeminiSemanticConfigured`:67, _+15 more_ |
| `src/db/users.ts` | 20 | `getOrCreateUser`:4 |
| `src/db/userStore.ts` | 2377 | `NeonUserProfileRow`:8, `NeonBookmarkRecord`:19, `NeonHighlightRecord`:36, `NeonBookChatMessage`:56, `NeonBookChatRecord`:64, `NeonVocabularyRecord`:80, _+46 more_ |
| `src/services/adminUsersService.ts` | 180 | `ADMIN_EMAIL`:4, `RegisteredUserProfile`:7, `isAdminUser`:17, `sanitizeAdminSeenUserIds`:27, `loadAdminSeenUserIdsLocal`:46, `saveAdminSeenUserIdsLocal`:57, _+3 more_ |
| `src/services/authorWorksService.ts` | 785 | `AuthorDirectoryEntry`:23, `RemoteAuthorWork`:33, `AuthorBibliographyResponse`:41, `AuthorWorkStatus`:47, `UnifiedAuthorWork`:49, `cleanCanonicalAuthorName`:215, _+5 more_ |
| `src/services/bookInsideFlapService.ts` | 130 | `BookInsideFlapAuthorData`:6, `BookInsideFlapBookData`:15, `BookInsideFlapResponse`:25, `getCachedBookInsideFlap`:69, `fetchBookInsideFlap`:81 |
| `src/services/cacheService.ts` | 1032 | `Bookmark`:51, `Highlight`:68, `normalizeAnnotationNote`:88, `normalizeAnnotationTags`:94, `ChatMessage`:111, `BookChatSession`:119, _+24 more_ |
| `src/services/cloudSyncStatusService.ts` | 465 | `CloudSyncDomain`:1, `CloudSyncDirection`:2, `CloudSyncState`:3, `CloudSyncDomainStatus`:5, `CloudSyncSnapshot`:14, `CloudSyncOperationHandle`:16, _+11 more_ |
| `src/services/epubExportService.ts` | 1260 | `EpubDialogueFormat`:4, `EpubExportOptions`:6, `EpubExportResult`:37, `isRedundantIntroScene`:595, `exportNovelAsEpub`:618 |
| `src/services/errorRepositoryService.ts` | 262 | `ClientErrorSource`:3, `ClientErrorSeverity`:4, `ClientErrorBreadcrumb`:6, `ReportClientErrorParams`:14, `setLastApiRequestId`:60, `getLastApiRequestId`:66, _+4 more_ |
| `src/services/firestoreMigrationService.ts` | 421 | `isUserFirestoreMigrationDoneLocally`:19, `migrateLegacyFirestoreUserDataOnce`:44, `migrateLegacyFirestoreAdminDataOnce`:277 |
| `src/services/imageService.ts` | 867 | `ApiHttpError`:25, `ImageReferenceSpec`:48, `GenerateImageOptions`:58, `GenerateImageDetailedResult`:69, `generateImageDetailed`:77, `generateImage`:152, _+27 more_ |
| `src/services/importQueueService.ts` | 2673 | `ImportQueueStatus`:47, `ImportQueuePriority`:48, `ImportQueueItem`:50, `ImportQueueInput`:72, `ImportQueueUpdatePatch`:88, `subscribeToImportQueue`:136, _+30 more_ |
| `src/services/importQueueSuggestions.ts` | 96 | `getNextGreatestBooksCandidates`:20, `searchCuratedCatalogEntries`:60 |
| `src/services/importService.ts` | 2409 | `BookSearchResult`:14, `BookSearchResponse`:22, `searchBooksByTitle`:27, `QueueBookLookupResult`:48, `searchBooksForImportQueue`:57, `fetchRawBookText`:74, _+123 more_ |
| `src/services/novelService.ts` | 490 | `saveImportedCatalogRecord`:137, `saveImportedNovel`:231, `loadImportedNovel`:252, `CatalogBootstrapBundle`:303, `fetchCatalogBootstrap`:316, `listImportedNovels`:383, _+2 more_ |
| `src/services/offlineBooksService.ts` | 610 | `OfflineBookSource`:9, `OfflineBookRecord`:11, `OfflineBookPayload`:27, `OfflineDownloadProgress`:36, `OfflineStorageEstimate`:45, `buildOfflineBookKey`:59, _+15 more_ |
| `src/services/offlineModeService.ts` | 219 | `OfflineReason`:3, `OfflineModeSnapshot`:5, `ensureOfflineModeListeners`:106, `getOfflineModeSnapshot`:138, `isBrowserOffline`:146, `isManualOfflineMode`:154, _+6 more_ |
| `src/services/paginationService.ts` | 111 | `splitTextIntoWordChunks`:7, `paginateChapters`:72 |
| `src/services/pinnedVoicesService.ts` | 219 | `PinnedElevenLabsVoice`:3, `sanitizePinnedElevenLabsVoice`:31, `sanitizePinnedVoicesList`:81, `getPinnedElevenLabsVoices`:99, `replacePinnedElevenLabsVoices`:120, `isElevenLabsVoicePinned`:128, _+4 more_ |
| `src/services/popularHighlightsService.ts` | 359 | `GroundingSource`:8, `PopularHighlightsDiscoveryResponse`:13, `invalidatePopularHighlightsCache`:34, `onPopularHighlightsUpdated`:49, `fetchPopularHighlights`:64, `buildBookPassageDigestForAI`:101, _+6 more_ |
| `src/services/progressService.ts` | 1521 | `ProgressSummary`:27, `ProgressData`:66, `subscribeToProgress`:80, `getTrackedProgressBookCount`:85, `getProgress`:166, `isValidProgressSummary`:244, _+23 more_ |
| `src/services/promptsService.ts` | 142 | `NovelPromptConfig`:3, `ScenePromptConfig`:9, `saveNovelPromptConfig`:56, `loadNovelPromptConfig`:79, `loadAllNovelPromptConfigs`:89, `saveScenePromptConfig`:102, _+1 more_ |
| `src/services/readingHistoryService.ts` | 668 | `ReadingHistoryEntry`:22, `ReadingHistoryInput`:42, `subscribeToReadingHistory`:96, `getReadingHistoryEntries`:342, `flushPendingReadingHistorySync`:394, `recordReadingHistoryDialogue`:412, _+7 more_ |
| `src/services/readingSessionsService.ts` | 779 | `ReadingSessionRecord`:10, `ReadingSessionInput`:29, `MIN_SAVED_SESSION_SECONDS`:51, `subscribeToReadingSessions`:82, `generateSessionId`:91, `getReadingSessions`:254, _+8 more_ |
| `src/services/readingStatsService.ts` | 1064 | `WORDS_PER_PAGE`:4, `ReadingGoalType`:6, `DailyActivityRecord`:8, `ReadingGoalSettings`:14, `ReadingStatsState`:22, `ReadingGoalSummary`:28, _+23 more_ |
| `src/services/sessionGoalTimerService.ts` | 386 | `SessionGoalStatus`:1, `SessionGoalTimerState`:3, `getSessionGoalTimerSnapshot`:143, `subscribeSessionGoalTimer`:147, `onSessionGoalComplete`:154, `startSessionGoal`:161, _+11 more_ |
| `src/services/settingsService.ts` | 359 | `UserSettings`:13, `NovelStatusFilterOption`:32, `NovelSortOption`:41, `NovelGroupOption`:53, `AvailableNovelsFilters`:63, `DEFAULT_AVAILABLE_NOVELS_FILTERS`:72, _+8 more_ |
| `src/services/soundscapeService.ts` | 2516 | `EnvironmentAtmosphereId`:5, `MusicThemeId`:15, `SoundscapeType`:21, `ConcreteSoundscapeId`:28, `SoundscapeOption`:30, `BookThemeContext`:39, _+16 more_ |
| `src/services/syncOutboxService.ts` | 802 | `OutboxProgressPayload`:16, `buildProgressOutboxKey`:96, `flushSyncOutboxKeepalive`:412, `setActiveSyncOutboxUser`:481, `hasPendingOutboxItems`:500, `getPendingOutboxCount`:506, _+8 more_ |
| `src/services/translationService.ts` | 245 | `subscribeToTranslationCache`:24, `getCachedPassageTranslation`:87, `TranslatePassagesResult`:98, `translatePassagesBatch`:104 |
| `src/services/ttsService.ts` | 1189 | `hashString`:10, `VoiceName`:20, `AVAILABLE_VOICES`:22, `ELEVENLABS_MIN_SPEED`:27, `ELEVENLABS_MAX_SPEED`:28, `clampElevenLabsSpeed`:30, _+12 more_ |
| `src/services/vocabularyService.ts` | 1787 | `StoredVocabCatalog`:22, `UserVocabProgressRecord`:34, `getCachedVocabCatalog`:98, `saveCachedVocabCatalog`:115, `getLocalVocabCountSummary`:132, `syncUserVocabProgressFromCloud`:250, _+11 more_ |
| `src/services/voiceService.ts` | 61 | `VoiceAssignment`:4, `AllVoiceAssignments`:21, `saveAllVoiceAssignments`:25, `loadAllVoiceAssignments`:34, `loadNovelVoiceAssignments`:47 |
| `src/services/voiceTagsService.ts` | 201 | `VoiceTagsMap`:3, `SUGGESTED_VOICE_TAGS`:13, `sanitizeVoiceTag`:28, `sanitizeVoiceTagsList`:37, `sanitizeVoiceTagsMap`:53, `getElevenLabsVoiceTagsMap`:74, _+5 more_ |

## Client Helpers (`src/lib/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/lib/apiAuthFetch.ts` | 587 | `ApiQuotaHeaderSnapshot`:13, `setApiResponseObserver`:29, `getCachedAuthTokenSync`:78, `apiKeepalivePost`:99, `getLastApiQuotaSnapshots`:133, _+3 more_ |
| `src/lib/appRouter.ts` | 173 | `AppRouteView`:3, `ReaderModeParam`:4, `AppRouteState`:6, `isStandaloneUtilityPath`:38, `parseAppRoute`:54, _+2 more_ |
| `src/lib/audioProgressStore.ts` | 100 | `audioPlaybackProgressStore`:38, `silentPlaybackProgressStore`:39, `useLiveReadProgress`:50, `useActiveImmersiveWordIndex`:72 |
| `src/lib/backgroundHarness.ts` | 4761 | `BackgroundPacingMode`:28, `BackgroundVisualKind`:30, `StageImageModelPreset`:32, `StageImageModelPresetMeta`:40, `STAGE_IMAGE_MODEL_PRESETS`:59, _+57 more_ |
| `src/lib/backgroundPromptUtils.ts` | 282 | `ScenePromptParams`:4, `extractSceneNarrativeText`:38, `buildTextGroundedImagePrompt`:121, `distillVisualPromptWithAI`:169, `resolveAssetContextFromKey`:235 |
| `src/lib/batchImportUtils.ts` | 365 | `BatchImportMode`:23, `BatchQueueItem`:25, `isStandardEbooksUrl`:91, `isDirectPublicDomainBookUrl`:106, `parseNumericYear`:131, _+5 more_ |
| `src/lib/bookComparisonKey.ts` | 26 | `normalizeBookComparisonKey`:8 |
| `src/lib/bookSearchDedupe.ts` | 299 | `DedupeableBookCandidate`:1, `isLatinText`:28, `extractAuthorSurname`:32, `CanonicalBookTitleInfo`:65, `canonicalizeBookTitle`:71, _+1 more_ |
| `src/lib/catalogDataLoader.ts` | 328 | `clearCatalogBrowserCache`:30, `ensureCoreCatalogLoaded`:304, `ensureThematicBackgroundsLoaded`:310, `ensureAuxiliaryCatalogLoaded`:316 |
| `src/lib/catalogHydration.ts` | 152 | `CoreCatalogPayload`:16, `ThematicCatalogPayload`:26, `AuxiliaryCatalogPayload`:31, `registerCorePostHydrateHook`:63, `subscribeCatalogHydration`:67, _+7 more_ |
| `src/lib/catalogMergeHelpers.ts` | 171 | `ImportedCatalogItemLike`:4, `mergeCatalogMetadata`:39, `applyCoverUpdateToMetadataList`:81, `applyCoverUpdateToNovel`:95, `mergeHydratedBaseMetadata`:108, _+3 more_ |
| `src/lib/characterEnrichment.ts` | 231 | `enrichNovelCharacters`:134 |
| `src/lib/characterNameMatcher.ts` | 395 | `CharacterWordMatchResult`:4, `extractSingleCharacterWordToken`:144, `findCharactersBySelectedWord`:256 |
| `src/lib/currentlyReadingPreloader.ts` | 784 | `CachedNovelAssetMetadata`:27, `getCachedNovelAssetMetadata`:68, `invalidateNovelAssetMetadata`:80, `fetchNovelAssetMetadata`:93, `getWarmCloudProgressEntry`:276, _+7 more_ |
| `src/lib/dynamicCatalog.ts` | 165 | `ImportedCatalogRecord`:9, `getDynamicCatalogVersion`:55, `registerDynamicCatalogRecord`:110, `registerDynamicCatalogRecords`:118, `unregisterDynamicCatalogRecord`:132, _+4 more_ |
| `src/lib/firebase-admin.ts` | 12 | `adminAuth`:11 |
| `src/lib/formatSessionDuration.ts` | 15 | `formatSessionDuration`:1 |
| `src/lib/highlightMatcher.ts` | 678 | `SemanticHighlightMatch`:3, `DiscoveredHighlightCandidate`:14, `MatchedHighlightLocation`:36, `normalizeHighlightText`:106, `normalizeHighlightKey`:117, _+4 more_ |
| `src/lib/immersiveReading.tsx` | 828 | `ImmersiveToken`:5, `TextHighlightInterval`:14, `ImmersiveHighlightRenderOptions`:22, `tokenizeImmersiveText`:244, `getActiveImmersiveWordIndex`:323, _+3 more_ |
| `src/lib/importCostEstimator.ts` | 897 | `ImportBookMode`:1, `ImportTextModelId`:6, `ImportTextModelOption`:14, `IMPORT_TEXT_MODEL_OPTIONS`:23, `resolveImportTextModelOption`:74, _+16 more_ |
| `src/lib/lazyWithRetry.ts` | 80 | `isDynamicImportFetchError`:7, `isReloadInFlight`:14, `triggerGuardedReloadOnce`:18, `lazyWithRetry`:41 |
| `src/lib/librarySearchHelpers.tsx` | 705 | `UnifiedSearchTab`:7, `SearchModeOption`:17, `ServerSearchScope`:19, `LibraryCharacterResultItem`:21, `LibrarySectionResultItem`:40, _+40 more_ |
| `src/lib/memoryBudget.ts` | 99 | `DeviceMemoryTier`:1, `AdaptiveMemoryBudget`:3, `MEMORY_BUDGET`:96 |
| `src/lib/narrationMediaSession.ts` | 47 | `installNarrationMediaSession`:8, `setNarrationMediaPlaybackState`:42 |
| `src/lib/narrationPacing.ts` | 295 | `PassageCadenceInput`:1, `PassageCadenceKind`:9, `PassageCadenceAnalysis`:14, `SilentReadingTiming`:28, `analyzePassageCadence`:48, _+4 more_ |
| `src/lib/nativeAuth.ts` | 731 | `AuthProviderKind`:30, `PendingAccountLinkInfo`:32, `getPendingAccountLink`:44, `clearPendingAccountLink`:53, `resolvePendingWebRedirectSignIn`:252, _+10 more_ |
| `src/lib/novelLandingHelpers.ts` | 252 | `HEADER_SEARCH_TAB_LABELS`:5, `HEADER_SEARCH_TAB_PLACEHOLDERS`:16, `wrapTooltipTwoLines`:27, `buildCoverPremiseTooltip`:52, `PublicationEraBucket`:68, _+14 more_ |
| `src/lib/novelSource.ts` | 116 | `NovelSourceType`:3, `NovelSourceKey`:5, `PUBLIC_DOMAIN_SOURCE_KEYS`:13, `ALL_NOVEL_SOURCE_KEYS`:21, `VALID_NOVEL_SOURCE_KEYS`:26, _+4 more_ |
| `src/lib/personalLibrarySearch.ts` | 456 | `PersonalSavedMatch`:4, `PersonalChatMatch`:24, `searchPersonalSavedItems`:200, `searchCompanionChats`:353 |
| `src/lib/platform.ts` | 509 | `getCdnBaseUrl`:47, `isCdnEligibleS3Key`:76, `resolveCdnAssetUrl`:126, `resolveDirectMediaUrl`:214, `canUseCdnForFetch`:227, _+13 more_ |
| `src/lib/popularHighlightsMatcher.ts` | 781 | `PopularHighlightMatchType`:3, `PopularHighlight`:9, `RawPopularQuoteCandidate`:34, `MatchedPopularHighlightCandidate`:43, `BookPassageIndexEntry`:63, _+7 more_ |
| `src/lib/predictiveScenePrefetch.ts` | 472 | `PredictedSceneTarget`:8, `predictNextScenesFromHistory`:55, `PredictivePrefetchTaskOptions`:360, `runLowPriorityScenePrefetch`:383 |
| `src/lib/progressChecksums.ts` | 113 | `injectChapterIntros`:17, `prepareRuntimeChapters`:48, `fnv1a64Hex`:56, `computeProgressCoreHash`:69, `computeNovelStructureHash`:91 |
| `src/lib/quickJumpSearch.ts` | 626 | `QuickJumpResult`:3, `QuickJumpTextResult`:16, `QuickJumpAnyResult`:34, `HighlightSegment`:36, `FullTextSearchResponse`:41, _+4 more_ |
| `src/lib/quoteImageGenerator.ts` | 1062 | `QuoteSharePayload`:1, `QuotePlatformId`:10, `QuotePlatformPreset`:17, `QUOTE_PLATFORMS`:29, `QuoteThemeId`:87, _+25 more_ |
| `src/lib/readerJumpResolver.ts` | 299 | `JumpCoordinateTarget`:7, `ResolvedJumpCoordinates`:16, `resolveJumpCoordinates`:27 |
| `src/lib/readingAccumulation.ts` | 259 | `ReadingAccumulationMetric`:19, `ReadingAccumulationRange`:20, `AccumulationDayPoint`:22, `ReadingAccumulationSeries`:38, `computeReadingAccumulationSeries`:61, _+1 more_ |
| `src/lib/recentSearchItems.ts` | 134 | `RecentSearchItemKind`:3, `RecentSearchJumpPayload`:13, `RecentSearchSelection`:24, `RECENT_SEARCH_UPDATED_EVENT`:44, `loadRecentSearchItems`:72, _+3 more_ |
| `src/lib/relationshipGraph.ts` | 1916 | `CharacterNode`:4, `ConnectionType`:14, `RelationshipLink`:16, `TYPE_CONFIG`:28, `CanonicalRelationshipEntry`:39, _+5 more_ |
| `src/lib/resolutionUtils.ts` | 399 | `BackgroundResolutionResult`:6, `sanitizeS3Url`:12, `resolveCoverImage`:26, `resolveCoverThumbnail`:56, `applyCoverCacheVersion`:70, _+8 more_ |
| `src/lib/searchRelevance.ts` | 645 | `SearchCategoryId`:1, `BookRankInput`:10, `CharacterRankInput`:19, `SavedRankInput`:27, `ChatRankInput`:38, _+14 more_ |
| `src/lib/socialShare.ts` | 106 | `truncateSocialText`:1, `formatQuoteForSocial`:6, `formatFittedSocialPost`:13, `buildXShareIntentUrl`:26, `buildThreadsShareIntentUrl`:31, _+8 more_ |
| `src/lib/sourceReferenceUrl.ts` | 29 | `resolveSourceReferenceUrl`:7 |
| `src/lib/textSelection.ts` | 555 | `TextOffsetRange`:1, `SelectionToolbarLayout`:6, `SelectionAnchorRect`:12, `SelectionCharacterOverlayLayout`:21, `SelectionHandleCoords`:42, _+10 more_ |
| `src/lib/thematicBackgroundsLoader.ts` | 36 | `getLoadedNovelThemes`:15, `loadNovelThemes`:24 |
| `src/lib/top100000CommonWords.ts` | 10 | `TOP_100000_COMMON_WORDS`:7 |
| `src/lib/top10000CommonWords.ts` | 157 | `ensureTop10kCommonWordsLoaded`:58, `preloadTop10kCommonWords`:72, `ensureCommonWordsLoaded`:83, `isCommonEnglishWord`:105 |
| `src/lib/top10000CommonWordsData.ts` | 8 | `TOP_10000_COMMON_WORDS`:7 |
| `src/lib/ttsTextSanitizer.ts` | 181 | `hasSpeakableTextOutsideBrackets`:75, `unwrapBracketsForSpeech`:81, `PreparedClientTtsText`:89, `prepareClientTtsText`:103, `SanitizedServerTtsText`:142, _+1 more_ |
| `src/lib/visualPromptSanitizer.ts` | 203 | `sanitizeVisualPrompt`:187 |
| `src/lib/vocabularyExtractor.ts` | 1055 | `VocabDifficulty`:5, `VocabStudyStatus`:6, `VocabContextLine`:8, `VocabOccurrence`:15, `VocabEntry`:32, _+8 more_ |
| `src/lib/voiceMatcher.ts` | 1896 | `ElevenLabsLibraryVoice`:4, `VoiceAccent`:23, `VoiceAge`:38, `VoiceGender`:39, `VoiceTrait`:41, _+5 more_ |
| `src/lib/wikipediaUrl.ts` | 189 | `getDirectWikipediaUrl`:165, `getBookWikipediaUrl`:177 |
| `src/lib/workAuthorityId.ts` | 111 | `WorkAuthorityIds`:1, `WIKIDATA_ID_RE`:6, `OPEN_LIBRARY_WORK_ID_RE`:7, `normalizeWikidataId`:9, `normalizeOpenLibraryWorkId`:24, _+6 more_ |
