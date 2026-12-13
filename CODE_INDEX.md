# Code Index

## 1. Abstract

Auto-generated structural inventory of Novel Navigator covering **247 TypeScript/TSX files** (231,651 lines), **207 Express route handlers**, **9 Tier-1 Domain Cards**, **13 Tier-2 Submodule Design Cards**, and line-anchored landmarks for the largest hotspot files. Companion Tier-0 router: [`ARCHITECTURE.md`](./ARCHITECTURE.md).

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
| `docs/context/04-audio-and-tts.md` | 39 | 04 — Audio & TTS |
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
| `src/App.tsx` | 10,274 |
| `server/bookImportPipeline.ts` | 9,711 |
| `server/headlessImportWorker.ts` | 6,127 |
| `src/components/AdminPanel.tsx` | 5,304 |
| `src/components/NovelLanding.tsx` | 4,681 |
| `src/components/ImportQueueModal.tsx` | 3,940 |
| `src/components/StackedReaderView.tsx` | 3,922 |
| `src/components/BookImporterTab.tsx` | 3,783 |
| `src/components/ReadingTimeline.tsx` | 3,465 |
| `src/components/LibrarySearchModal.tsx` | 3,459 |
| `server.ts` | 3,083 |
| `src/components/BookmarksHighlightsModal.tsx` | 2,937 |
| `src/db/importStore.ts` | 2,801 |
| `src/components/ReadingHistoryModal.tsx` | 2,690 |
| `src/components/RelationshipMapModal.tsx` | 2,673 |

## Major Landmarks in Large Files

### `src/App.tsx`
- L8712: Atmospheric Background Cover Blur
- L8848: Left Column: Book Cover Illustration
- L8859: Book cover frame
- L8925: Hover-triggered animated cover layer (mounted lazily on first hover)
- L8945: Animating cover progress overlay (admin only while generating)
- L8965: Publication year badge on cover
- L9405: Reader View Mode Switcher

### `src/components/NovelLanding.tsx`
- L2668: Streamlined Top Header
- L2701: Zone 2: Unified Top Search Bar
- L2818: Anchored Unified Search Results Dropdown
- L3812: View Mode Switcher: Cards vs Queue-style List
- L4506: Footer

### `src/components/AdminPanel.tsx`
- L3735: Tab Navigation
- L4045: Novel Book Cover Card

### `src/components/StackedReaderView.tsx`
- L2186: Full-Bleed Atmospheric Scene Background with Smooth Crossfade
- L2249: Top Two-Row Editorial Navigation & Utility Header
- L2310: Chapter
- L2346: Scene
- L2429: Mobile Tap-Away Backdrop for Chapter / Scene / Passage Dropdown
- L2449: Chapter / Scene / Passage Dropdown Popover
- L2464: Mobile Header Bar with Prominent Close Button
- L3109: Optional In-Scene Search & Character Filter Bar
- L3310: Top Utility Strip & Optional Load Earlier Scene Action
- L3387: Infinite Scroll Window of Scenes
- L3432: Scene / Chapter Editorial Header
- L3491: Stacked Dialogues for this Scene

### `server/bookImportPipeline.ts`
- L547: Durable S3 Scratch Space Helpers (import-scratch/<jobId>/*)
- L2092: Gemini Helpers & Chapter Structuring / Repair / Cover Helpers
- L2817: Resumable Single-Step Executor (Bounded ~5–25s per HTTP request)
- L4468: Atomic Publish: Promote S3 Scratch -> Production S3 + Voice Registry + LRU + Search
- L4491: Reusable Internal Pipeline Operations (Shared by HTTP Routes & Headless Worker)
- L5764: Express Route Registration
- L7901: Admin: Headless Server Background Import Worker Endpoints

## API Route Handlers

| Method | Path | Location |
| --- | --- | --- |
| `GET` | `/favicon.ico` | `server.ts:722` |
| `GET` | `/privacy` | `server.ts:747` |
| `GET` | `/privacy-policy` | `server.ts:747` |
| `GET` | `/support` | `server.ts:751` |
| `GET` | `/help` | `server.ts:751` |
| `GET` | `/marketing` | `server.ts:755` |
| `GET` | `/about` | `server.ts:755` |
| `GET` | `/data/novels/:novelId/:fileName` | `server.ts:776` |
| `GET` | `/api/novels/:novelId/data-bundle` | `server.ts:900` |
| `GET` | `/api/novels/:novelId/assets-bundle` | `server.ts:1053` |
| `GET` | `/api/health` | `server.ts:1467` |
| `GET` | `/api/quota/status` | `server.ts:1506` |
| `GET` | `/@vite/client` | `server.ts:1795` |
| `GET` | `/dev-sw.js` | `server.ts:1864` |
| `GET` | `*` | `server.ts:3033` |
| `GET` | `/api/import/prereqs` | `server/bookImportPipeline.ts:6939` |
| `GET` | `/api/import/search-sources` | `server/bookImportPipeline.ts:6962` |
| `POST` | `/api/import/research-adaptation` | `server/bookImportPipeline.ts:6992` |
| `POST` | `/api/import/analyze` | `server/bookImportPipeline.ts:7044` |
| `GET` | `/api/import/reimport-snapshot/:novelId` | `server/bookImportPipeline.ts:7069` |
| `POST` | `/api/import/jobs` | `server/bookImportPipeline.ts:7115` |
| `POST` | `/api/import/jobs/:jobId/step` | `server/bookImportPipeline.ts:7133` |
| `POST` | `/api/import/jobs/:jobId/run-background` | `server/bookImportPipeline.ts:7152` |
| `GET` | `/api/import/jobs` | `server/bookImportPipeline.ts:7180` |
| `GET` | `/api/import/jobs/:jobId` | `server/bookImportPipeline.ts:7275` |
| `GET` | `/api/import/jobs/:jobId/status-record` | `server/bookImportPipeline.ts:7369` |
| `GET` | `/api/import/jobs/:jobId/cover-preview` | `server/bookImportPipeline.ts:7404` |
| `POST` | `/api/import/jobs/:jobId/regenerate-cover` | `server/bookImportPipeline.ts:7435` |
| `GET` | `/api/import/jobs/:jobId/sprite-preview/:charId` | `server/bookImportPipeline.ts:7478` |
| `POST` | `/api/import/jobs/:jobId/regenerate-sprite/:charId` | `server/bookImportPipeline.ts:7520` |
| `POST` | `/api/import/jobs/:jobId/update-review` | `server/bookImportPipeline.ts:7633` |
| `POST` | `/api/import/jobs/:jobId/publish` | `server/bookImportPipeline.ts:7778` |
| `POST` | `/api/import/jobs/:jobId/cancel` | `server/bookImportPipeline.ts:7812` |
| `DELETE` | `/api/import/jobs/:jobId` | `server/bookImportPipeline.ts:7832` |
| `DELETE` | `/api/import/books/:novelId` | `server/bookImportPipeline.ts:7867` |
| `GET` | `/api/import/headless/status` | `server/bookImportPipeline.ts:7904` |
| `POST` | `/api/import/headless/warmup` | `server/bookImportPipeline.ts:7920` |
| `POST` | `/api/import/headless/start` | `server/bookImportPipeline.ts:7949` |
| `POST` | `/api/import/headless/pause` | `server/bookImportPipeline.ts:7974` |
| `POST` | `/api/import/headless/resume` | `server/bookImportPipeline.ts:7991` |
| `PATCH` | `/api/import/headless/settings` | `server/bookImportPipeline.ts:8013` |
| `POST` | `/api/import/headless/skip` | `server/bookImportPipeline.ts:8036` |
| `POST` | `/api/import/headless/retry-failed` | `server/bookImportPipeline.ts:8055` |
| `POST` | `/api/import/headless/publish-item` | `server/bookImportPipeline.ts:8074` |
| `POST` | `/api/import/headless/mark-synced` | `server/bookImportPipeline.ts:8096` |
| `POST` | `/api/import/headless/clear` | `server/bookImportPipeline.ts:8116` |
| `POST` | `/api/import/headless/prune-imported` | `server/bookImportPipeline.ts:8134` |
| `GET` | `/api/import/headless/history` | `server/bookImportPipeline.ts:8164` |
| `POST` | `/api/import/in-process/batch-pause` | `server/bookImportPipeline.ts:8245` |
| `POST` | `/api/import/in-process/batch-resume` | `server/bookImportPipeline.ts:8273` |
| `POST` | `/api/import/in-process/batch-move-reimport` | `server/bookImportPipeline.ts:8309` |
| `POST` | `/api/import/in-process/batch-return-queued` | `server/bookImportPipeline.ts:8399` |
| `POST` | `/api/import/imported/archive-associated` | `server/bookImportPipeline.ts:8476` |
| `GET` | `/api/import/overview` | `server/bookImportPipeline.ts:8832` |
| `POST` | `/api/import/rectify-queue` | `server/bookImportPipeline.ts:9629` |
| `GET` | `/api/import/rectify-queue/logs` | `server/bookImportPipeline.ts:9647` |
| `POST` | `/api/import/rectify-queue/rollback` | `server/bookImportPipeline.ts:9690` |
| `POST` | `/api/admin/catalog/backfill-translators` | `server/catalogMetadataRoutes.ts:396` |
| `POST` | `/api/admin/catalog/backfill-original-page-length` | `server/catalogMetadataRoutes.ts:520` |
| `POST` | `/api/admin/reimport-queue/enqueue-short-adaptations` | `server/catalogMetadataRoutes.ts:639` |
| `POST` | `/api/admin/catalog/backfill-work-ids` | `server/catalogMetadataRoutes.ts:780` |
| `GET` | `/api/admin/catalog/novels/:novelId/metadata` | `server/catalogMetadataRoutes.ts:850` |
| `PATCH` | `/api/admin/catalog/novels/:novelId/metadata` | `server/catalogMetadataRoutes.ts:907` |
| `GET` | `/api/catalog/core` | `server/catalogStore.ts:406` |
| `GET` | `/api/catalog/themes` | `server/catalogStore.ts:406` |
| `GET` | `/api/catalog/auxiliary` | `server/catalogStore.ts:406` |
| `POST` | `/api/admin/catalog/refresh` | `server/catalogStore.ts:421` |
| `GET` | `/api/cover-video/:novelId` | `server/coverAnimationRoutes.ts:193` |
| `POST` | `/api/animate-cover` | `server/coverAnimationRoutes.ts:239` |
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
| `POST` | `/api/generate-image` | `server/imageGenerationRoutes.ts:67` |
| `POST` | `/api/admin/update-novel-cover` | `server/imageGenerationRoutes.ts:135` |
| `POST` | `/api/admin/generate-novel-cover` | `server/imageGenerationRoutes.ts:179` |
| `GET` | `/api/import/error-queue` | `server/importErrorQueueStore.ts:334` |
| `POST` | `/api/import/error-queue/:errorId/status` | `server/importErrorQueueStore.ts:398` |
| `POST` | `/api/import/error-queue/clear` | `server/importErrorQueueStore.ts:436` |
| `GET` | `/api/catalog/imported` | `server/importQueueRoutes.ts:201` |
| `POST` | `/api/catalog/imported` | `server/importQueueRoutes.ts:227` |
| `POST` | `/api/catalog/imported/migrate` | `server/importQueueRoutes.ts:291` |
| `GET` | `/api/import-queue` | `server/importQueueRoutes.ts:351` |
| `POST` | `/api/import-queue` | `server/importQueueRoutes.ts:366` |
| `POST` | `/api/import-queue/batch` | `server/importQueueRoutes.ts:402` |
| `PATCH` | `/api/import-queue/:id` | `server/importQueueRoutes.ts:436` |
| `DELETE` | `/api/import-queue/:id` | `server/importQueueRoutes.ts:482` |
| `POST` | `/api/import-queue/batch-delete` | `server/importQueueRoutes.ts:516` |
| `POST` | `/api/import-queue/migrate` | `server/importQueueRoutes.ts:564` |
| `GET` | `/api/catalog/bootstrap` | `server/importQueueRoutes.ts:591` |
| `GET` | `/api/catalog/archived` | `server/importQueueRoutes.ts:630` |
| `POST` | `/api/catalog/archived` | `server/importQueueRoutes.ts:662` |
| `DELETE` | `/api/catalog/archived/:novelId` | `server/importQueueRoutes.ts:683` |
| `GET` | `/api/import-queue/reimport` | `server/importQueueRoutes.ts:708` |
| `POST` | `/api/import-queue/reimport` | `server/importQueueRoutes.ts:782` |
| `POST` | `/api/import-queue/reimport/bulk` | `server/importQueueRoutes.ts:804` |
| `DELETE` | `/api/import-queue/reimport/:novelId` | `server/importQueueRoutes.ts:823` |
| `POST` | `/api/import-queue/reimport/batch-remove` | `server/importQueueRoutes.ts:844` |
| `GET` | `/api/import-queue/book-search` | `server/importQueueRoutes.ts:872` |
| `GET` | `/api/import/search` | `server/importSearchRoutes.ts:313` |
| `GET` | `/api/import/fetch` | `server/importStepRoutes.ts:24` |
| `POST` | `/api/import/metadata` | `server/importStepRoutes.ts:41` |
| `POST` | `/api/import/characters` | `server/importStepRoutes.ts:85` |
| `POST` | `/api/import/chapters` | `server/importStepRoutes.ts:160` |
| `POST` | `/api/import/process-chapter` | `server/importStepRoutes.ts:208` |
| `GET` | `/api/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:413` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights/discover` | `server/popularHighlights.ts:445` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights/generate` | `server/popularHighlights.ts:680` |
| `POST` | `/api/admin/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:788` |
| `PATCH` | `/api/admin/novels/:novelId/popular-highlights/:highlightId` | `server/popularHighlights.ts:880` |
| `DELETE` | `/api/admin/novels/:novelId/popular-highlights/:highlightId` | `server/popularHighlights.ts:956` |
| `DELETE` | `/api/admin/novels/:novelId/popular-highlights` | `server/popularHighlights.ts:990` |
| `POST` | `/api/share-quote-card` | `server/quoteShareCardStore.ts:448` |
| `GET` | `/share/quote/:id/image.png` | `server/quoteShareCardStore.ts:538` |
| `GET` | `/share/quote/:id` | `server/quoteShareCardStore.ts:560` |
| `POST` | `/api/companion` | `server/readerAiRoutes.ts:140` |
| `POST` | `/api/distill-visual-prompt` | `server/readerAiRoutes.ts:220` |
| `POST` | `/api/chat` | `server/readerAiRoutes.ts:304` |
| `POST` | `/api/vocabulary/curate` | `server/readerAiRoutes.ts:412` |
| `POST` | `/api/related-books/discover` | `server/readerAiRoutes.ts:630` |
| `POST` | `/api/highlights/discover-popular` | `server/readerAiRoutes.ts:881` |
| `POST` | `/api/import-queue/author-works` | `server/readerAiRoutes.ts:1190` |
| `POST` | `/api/save-image` | `server/s3StorageRoutes.ts:118` |
| `POST` | `/api/s3/upload-json` | `server/s3StorageRoutes.ts:154` |
| `POST` | `/api/s3/upload` | `server/s3StorageRoutes.ts:187` |
| `GET` | `/api/s3/list` | `server/s3StorageRoutes.ts:236` |
| `GET` | `/api/s3/exists` | `server/s3StorageRoutes.ts:284` |
| `POST` | `/api/s3/get-object-post` | `server/s3StorageRoutes.ts:309` |
| `POST` | `/api/admin/update-thematic-backgrounds` | `server/s3StorageRoutes.ts:358` |
| `POST` | `/api/s3/reindex` | `server/s3StorageRoutes.ts:381` |
| `POST` | `/api/s3/put-object-post` | `server/s3StorageRoutes.ts:530` |
| `GET` | `/api/s3/get` | `server/s3StorageRoutes.ts:565` |
| `GET` | `/api/s3/get-base64` | `server/s3StorageRoutes.ts:710` |
| `DELETE` | `/api/s3/delete` | `server/s3StorageRoutes.ts:775` |
| `POST` | `/api/s3/copy` | `server/s3StorageRoutes.ts:813` |
| `POST` | `/api/s3/clear-novel` | `server/s3StorageRoutes.ts:849` |
| `POST` | `/api/s3/clear-all` | `server/s3StorageRoutes.ts:918` |
| `POST` | `/api/library-search/warm` | `server/searchAndCostRoutes.ts:101` |
| `GET` | `/api/library-search` | `server/searchAndCostRoutes.ts:116` |
| `GET` | `/api/related-novels/:novelId` | `server/searchAndCostRoutes.ts:320` |
| `POST` | `/api/related-novels/:novelId/regenerate` | `server/searchAndCostRoutes.ts:348` |
| `GET` | `/api/admin/search-index/status` | `server/searchAndCostRoutes.ts:377` |
| `POST` | `/api/admin/search-index/embed` | `server/searchAndCostRoutes.ts:400` |
| `POST` | `/api/admin/search-index/reindex` | `server/searchAndCostRoutes.ts:462` |
| `GET` | `/api/admin/cost-dashboard/summary` | `server/searchAndCostRoutes.ts:508` |
| `GET` | `/api/admin/cost-dashboard/export.csv` | `server/searchAndCostRoutes.ts:522` |
| `POST` | `/api/admin/cost-dashboard/clear` | `server/searchAndCostRoutes.ts:539` |
| `GET` | `/api/books/:novelId/prompt-config` | `server/userAndBookDataRoutes.ts:564` |
| `PUT` | `/api/books/:novelId/prompt-config` | `server/userAndBookDataRoutes.ts:589` |
| `POST` | `/api/books/:novelId/import-json` | `server/userAndBookDataRoutes.ts:648` |
| `DELETE` | `/api/books/:novelId/voice-config` | `server/userAndBookDataRoutes.ts:721` |
| `POST` | `/api/admin/migrate-books-to-s3` | `server/userAndBookDataRoutes.ts:742` |
| `GET` | `/api/user/settings/global` | `server/userAndBookDataRoutes.ts:852` |
| `PUT` | `/api/user/settings/global` | `server/userAndBookDataRoutes.ts:872` |
| `GET` | `/api/user/settings/novel/:novelId` | `server/userAndBookDataRoutes.ts:904` |
| `PUT` | `/api/user/settings/novel/:novelId` | `server/userAndBookDataRoutes.ts:928` |
| `POST` | `/api/user/profile` | `server/userAndBookDataRoutes.ts:962` |
| `GET` | `/api/admin/users` | `server/userAndBookDataRoutes.ts:994` |
| `POST` | `/api/admin/migrate-users-from-firestore` | `server/userAndBookDataRoutes.ts:1006` |
| `GET` | `/api/user/annotations` | `server/userAndBookDataRoutes.ts:1026` |
| `GET` | `/api/user/bookmarks` | `server/userAndBookDataRoutes.ts:1044` |
| `PUT` | `/api/user/bookmarks/:id` | `server/userAndBookDataRoutes.ts:1065` |
| `DELETE` | `/api/user/bookmarks/:id` | `server/userAndBookDataRoutes.ts:1088` |
| `GET` | `/api/user/highlights` | `server/userAndBookDataRoutes.ts:1109` |
| `PUT` | `/api/user/highlights/:id` | `server/userAndBookDataRoutes.ts:1130` |
| `DELETE` | `/api/user/highlights/:id` | `server/userAndBookDataRoutes.ts:1153` |
| `GET` | `/api/user/chats` | `server/userAndBookDataRoutes.ts:1174` |
| `PUT` | `/api/user/chats/:id` | `server/userAndBookDataRoutes.ts:1195` |
| `DELETE` | `/api/user/chats/:id` | `server/userAndBookDataRoutes.ts:1214` |
| `GET` | `/api/user/vocabulary/:novelId` | `server/userAndBookDataRoutes.ts:1239` |
| `PUT` | `/api/user/vocabulary/:novelId/:wordId` | `server/userAndBookDataRoutes.ts:1261` |
| `DELETE` | `/api/user/vocabulary/:novelId/:wordId` | `server/userAndBookDataRoutes.ts:1284` |
| `GET` | `/api/user/reading-stats` | `server/userAndBookDataRoutes.ts:1310` |
| `PUT` | `/api/user/reading-stats` | `server/userAndBookDataRoutes.ts:1328` |
| `GET` | `/api/user/reading-sessions` | `server/userAndBookDataRoutes.ts:1353` |
| `PUT` | `/api/user/reading-sessions/:id` | `server/userAndBookDataRoutes.ts:1371` |
| `DELETE` | `/api/user/reading-sessions/:id` | `server/userAndBookDataRoutes.ts:1394` |
| `POST` | `/api/user/reading-sessions/batch-delete` | `server/userAndBookDataRoutes.ts:1415` |
| `DELETE` | `/api/user/reading-sessions` | `server/userAndBookDataRoutes.ts:1437` |
| `GET` | `/api/user/reading-history` | `server/userAndBookDataRoutes.ts:1458` |
| `POST` | `/api/user/reading-history/entries` | `server/userAndBookDataRoutes.ts:1476` |
| `POST` | `/api/user/reading-history/delete-entries` | `server/userAndBookDataRoutes.ts:1499` |
| `DELETE` | `/api/user/reading-history/day/:dateKey` | `server/userAndBookDataRoutes.ts:1521` |
| `DELETE` | `/api/user/reading-history` | `server/userAndBookDataRoutes.ts:1542` |
| `GET` | `/api/admin/users/:uid/reading-history` | `server/userAndBookDataRoutes.ts:1559` |
| `GET` | `/api/user/progress` | `server/userAndBookDataRoutes.ts:1583` |
| `GET` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1598` |
| `PUT` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1648` |
| `DELETE` | `/api/user/progress/:novelId` | `server/userAndBookDataRoutes.ts:1699` |
| `DELETE` | `/api/user/progress` | `server/userAndBookDataRoutes.ts:1727` |
| `POST` | `/api/user/sync-batch` | `server/userAndBookDataRoutes.ts:1745` |
| `POST` | `/api/user/migrate-from-firestore` | `server/userAndBookDataRoutes.ts:1889` |
| `DELETE` | `/api/user/account` | `server/userAndBookDataRoutes.ts:1984` |

## React Components (`src/components/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/components/admin/adminAssetUtils.ts` | 37 | `appendCacheBuster`:1, `cleanS3AssetUrl`:16 |
| `src/components/admin/AdminBookMetadataTab.tsx` | 532 | `BookMetadataUpdatePayload`:19, `AdminBookMetadataTabProps`:25, `AdminBookMetadataTab`:64 |
| `src/components/admin/AdminExportTab.tsx` | 543 | `AdminEpubOptions`:21, `AdminEpubSummaryStats`:31, `AdminExportTabProps`:39, `AdminExportTab`:58 |
| `src/components/admin/AdminOverlayModals.tsx` | 1033 | `AdminOverlayModalsProps`:28, `AdminOverlayModals`:119 |
| `src/components/admin/AdminPromptsTab.tsx` | 280 | `AdminPromptsTabProps`:15, `AdminPromptsTab`:33 |
| `src/components/admin/AdminSpritesTab.tsx` | 313 | `AdminSpritesTabProps`:18, `AdminSpritesTab`:49 |
| `src/components/admin/AdminVoicesTab.tsx` | 847 | `VoicePickerProps`:23, `VoicePicker`:34, `HoveredVoiceCharacterState`:303, `AdminVoicesTabProps`:316, `AdminVoicesTab`:351 |
| `src/components/AdminPanel.tsx` | 5304 | `AdminTab`:115, `AdminPanel`:169 |
| `src/components/AmbientAtmosphereSelector.tsx` | 587 | `renderAtmosphereIcon`:30, `AmbientAtmosphereSelector`:70 |
| `src/components/AnchoredDropdownPortal.tsx` | 268 | `AnchoredDropdownAlign`:6, `AnchoredDropdownPortalProps`:8, `AnchoredDropdownPortal`:92 |
| `src/components/AnnotationDialog.tsx` | 421 | `AnnotationDialog`:37 |
| `src/components/ApiCostDashboard.tsx` | 2098 | `ApiCostDashboard`:340 |
| `src/components/AppModalsHost.tsx` | 2416 | `InlineModalKey`:190, `AppModalsHostProps`:200, `AppModalsHost`:474 |
| `src/components/AuthModal.tsx` | 825 | `AuthModal`:88 |
| `src/components/AuthorBibliographySection.tsx` | 1213 | `AuthorBibliographySection`:90 |
| `src/components/AuthorFilterDropdown.tsx` | 371 | `AuthorFilterDropdown`:26 |
| `src/components/BackgroundSelector.tsx` | 1882 | `BackgroundSelector`:71 |
| `src/components/BatchImportRunner.tsx` | 1912 | `BatchItemStatus`:68, `BatchImportRunner`:113 |
| `src/components/BookImporterTab.tsx` | 3783 | `BookImportDraft`:104, `BookImporterTab`:204 |
| `src/components/BookmarksHighlightsModal.tsx` | 2937 | `BookmarksHighlightsModal`:94 |
| `src/components/BookPremiseTooltip.tsx` | 248 | `ResolveBookPremiseInput`:12, `resolveBookPremise`:25, `BookPremiseTooltipProps`:81, `BookPremiseTooltip`:88 |
| `src/components/CachedAsset.tsx` | 689 | `AssetStoreType`:8, `normalizeAssetCacheKey`:113, `getCachedAssetObjectUrl`:222, `evictAssetFromMemoryCache`:264, `invalidateCachedImageUrl`:307, _+2 more_ |
| `src/components/CatalogNovelCards.tsx` | 896 | `LOADED_LANDING_COVER_URLS`:21, `LandingCoverImageProps`:23, `LandingCoverImage`:32, `CatalogCardHandlers`:128, `CatalogNovelCardProps`:143, _+2 more_ |
| `src/components/ChapterTreeModal.tsx` | 949 | `ChapterTreeModal`:67 |
| `src/components/CharacterHoverCard.tsx` | 355 | `CharacterHoverCard`:34 |
| `src/components/CharacterPortraitModals.tsx` | 650 | `RegeneratePortraitModalProps`:13, `RegeneratePortraitModal`:25, `PortraitHistoryModalProps`:172, `PortraitHistoryModal`:188, `CharacterLoreModalProps`:437, _+1 more_ |
| `src/components/CharacterVoiceModal.tsx` | 1440 | `SelectedCharacterVoiceTarget`:39, `CharacterVoiceModal`:68 |
| `src/components/CloudSyncStatusDashboard.tsx` | 540 | `CloudSyncStatusDashboardProps`:34, `CloudSyncStatusDashboard`:57, `CloudSyncStatusModalProps`:414, `CloudSyncStatusModal`:425 |
| `src/components/DialoguePageTurn.tsx` | 233 | `PageTurnDirection`:10, `useDialoguePageDirection`:24, `DialoguePageTurnContainer`:164, `PageTurnSheen`:202 |
| `src/components/DramatisPersonaeModal.tsx` | 931 | `DramatisPersonaeModal`:106 |
| `src/components/GoalStreakModal.tsx` | 2398 | `GoalStreakModalTab`:72, `ReadingDisplayMetric`:79, `OverviewChartMode`:81, `GoalStreakModal`:470 |
| `src/components/ImageGenerator.tsx` | 216 | `ImageGenerator`:34 |
| `src/components/import-queue/importQueueTypes.ts` | 151 | `PRIORITY_LABELS`:16, `formatAddedDate`:22, `formatShortDateTime`:33, `formatShortBatchId`:44, `ImportQueueTab`:49, _+9 more_ |
| `src/components/import-queue/QueueAddBookDrawer.tsx` | 277 | `QueueAddBookDrawerProps`:23, `QueueAddBookDrawer`:43 |
| `src/components/import-queue/QueueReimportTab.tsx` | 637 | `QueueReimportTabProps`:25, `QueueReimportTab`:68 |
| `src/components/import-queue/QueueStatusListSection.tsx` | 1602 | `QueueStatusListSectionProps`:54, `QueueStatusListSection`:132 |
| `src/components/ImportJobsOverview.tsx` | 2027 | `ImportJobsOverview`:247 |
| `src/components/ImportPopularHighlightsPanel.tsx` | 783 | `ImportPopularHighlightsPanelProps`:27, `ImportPopularHighlightsPanel`:83 |
| `src/components/ImportQueueAuthorBrowser.tsx` | 1795 | `ImportQueueAuthorBrowser`:609 |
| `src/components/ImportQueueListBrowser.tsx` | 1530 | `ImportQueueListBrowser`:412 |
| `src/components/ImportQueueModal.tsx` | 3940 | `ImportQueueModal`:181 |
| `src/components/landing/BookContextMenu.tsx` | 738 | `BookContextMenuState`:27, `BeginReadingSubmenuState`:33, `BookContextMenuProps`:39, `BookContextMenu`:82 |
| `src/components/landing/CurrentlyReadingShelf.tsx` | 833 | `CrDragOverlayMetrics`:26, `CurrentlyReadingShelfProps`:33, `CurrentlyReadingShelf`:80 |
| `src/components/landing/LandingActivityPopovers.tsx` | 1209 | `PopoverAnchorRect`:40, `RecentHighlightTooltipItem`:47, `renderHighlightedContextText`:51, `LandingActivityPopoversProps`:79, `LandingActivityPopovers`:133 |
| `src/components/LibrarySearchModal.tsx` | 3459 | `LibrarySearchModal`:162 |
| `src/components/MarketingPage.tsx` | 298 | `MarketingPage`:30 |
| `src/components/MenuQuickJumpBar.tsx` | 280 | `MenuQuickJumpBar`:19 |
| `src/components/MiniAccumulationSparkline.tsx` | 118 | `MiniAccumulationSparkline`:16 |
| `src/components/ModalMaximizeButton.tsx` | 225 | `MOBILE_MODAL_MEDIA_QUERY`:4, `isMobileModalViewport`:6, `useModalMaximize`:32, `useModalMaximizeMap`:69, `ModalMaximizeButton`:127, _+1 more_ |
| `src/components/NewUserAlertBanner.tsx` | 208 | `NewUserAlertBannerProps`:7, `NewUserAlertBanner`:34 |
| `src/components/NovelLanding.tsx` | 4681 | `NovelLanding`:200 |
| `src/components/OfflineIndicator.tsx` | 20 | `OfflineIndicator`:4 |
| `src/components/PreviewAllVoicesModal.tsx` | 931 | `ElevenLabsVoiceOption`:17, `PreviewAllVoicesModal`:61 |
| `src/components/PrivacyPolicyPage.tsx` | 150 | `PrivacyPolicyPage`:24 |
| `src/components/ProgressView.tsx` | 823 | `ProgressView`:27 |
| `src/components/PWAInstallButton.tsx` | 297 | `PWAInstallButton`:13 |
| `src/components/QuickJumpModal.tsx` | 1701 | `QuickJumpModal`:83 |
| `src/components/QuoteShareModal.tsx` | 1072 | `QuoteShareModal`:51 |
| `src/components/ReaderBottomControls.tsx` | 298 | `ReaderBottomControlsProps`:17, `ReaderBottomControls`:47 |
| `src/components/ReaderChatModal.tsx` | 1024 | `ReadingChatContext`:34, `ReaderChatModal`:64 |
| `src/components/ReaderNovelTimer.tsx` | 152 | `formatNovelTimerClock`:19, `ReaderNovelTimer`:34 |
| `src/components/ReaderSideNotesPanel.tsx` | 653 | `PendingCompanionQuery`:29, `ReaderSideNotesPanel`:60 |
| `src/components/ReaderTopDropdowns.tsx` | 993 | `ReaderTopDropdowns`:147 |
| `src/components/ReaderUtilityModals.tsx` | 538 | `VoiceSettingsModalProps`:13, `VoiceSettingsModal`:30, `NavigationModalProps`:408, `NavigationModal`:421 |
| `src/components/ReadingAccumulationChart.tsx` | 546 | `ReadingAccumulationChartProps`:163, `ReadingAccumulationChart`:176 |
| `src/components/ReadingCalendarHeatmap.tsx` | 1585 | `CalendarDisplayMetric`:33, `ReadingCalendarHeatmap`:218 |
| `src/components/ReadingHistoryModal.tsx` | 2690 | `ReadingHistoryJumpTarget`:41, `ReadingHistoryModal`:335 |
| `src/components/ReadingMilestoneProgressBar.tsx` | 1005 | `ChapterSpan`:17, `ReadingMilestoneNode`:28, `ComputedReadingMilestones`:43, `computeReadingMilestones`:131, `ReadingMilestoneProgressBarProps`:393, _+1 more_ |
| `src/components/ReadingSessionLogModal.tsx` | 1550 | `ReadingSessionLogView`:102, `ReadingSessionLogModal`:1289 |
| `src/components/ReadingSessionSummaryModal.tsx` | 493 | `ReadingSessionSummaryData`:28, `ReadingSessionSummaryModal`:52 |
| `src/components/ReadingSpeedControl.tsx` | 419 | `MIN_READING_SPEED`:6, `MAX_READING_SPEED`:7, `READING_SPEED_STEP`:8, `clampReadingSpeed`:12, `formatReadingSpeed`:18, _+2 more_ |
| `src/components/ReadingTimeline.tsx` | 3465 | `ReadingTimelineProps`:54, `hashFallbackColor`:215, `computeDisplayBookColor`:223, `ReadingTimeline`:620, `TodayReadingTimelineProps`:2670, _+1 more_ |
| `src/components/RelatedBooksSection.tsx` | 1784 | `GeminiRelatedImportedItem`:56, `GeminiRelatedUnimportedItem`:61, `GeminiRelatedBooksPayload`:71, `SemanticRelatedCandidate`:79, `RelatedNovelMatch`:87, _+2 more_ |
| `src/components/RelationshipMapModal.tsx` | 2673 | `RelationshipMapModal`:73 |
| `src/components/search/CharacterSearchAvatar.tsx` | 70 | `resolveSearchCharacterSpriteUrl`:7, `CharacterSearchAvatarProps`:24, `CharacterSearchAvatar`:33 |
| `src/components/search/SearchEmptyRecentView.tsx` | 729 | `SearchEmptyRecentViewProps`:43, `SearchEmptyRecentView`:76 |
| `src/components/search/SearchResultsSections.tsx` | 1389 | `SearchResultsSectionsProps`:34, `SearchResultsSections`:95 |
| `src/components/SearchableBookDropdown.tsx` | 567 | `SearchableBookOption`:7, `SearchableBookDropdownProps`:15, `SearchableBookDropdown`:56 |
| `src/components/SearchVoiceLibraryPanel.tsx` | 936 | `SharedLibraryVoice`:23, `SearchVoiceCharacterInfo`:40, `SearchVoiceLibraryPanel`:137 |
| `src/components/SessionGoalTimer.tsx` | 951 | `useSessionGoalTimer`:41, `SessionGoalTimerButtonProps`:49, `SessionGoalTimerButton`:56, `SessionGoalCompletionBannerProps`:842, `SessionGoalCompletionBanner`:846 |
| `src/components/SettingsModal.tsx` | 1463 | `SettingsModalProps`:49, `SettingsModal`:89 |
| `src/components/ShakespeareModernPanel.tsx` | 637 | `ShakespeareModernPanel`:115 |
| `src/components/SocialShareIcons.tsx` | 79 | `XBrandIcon`:7, `ThreadsBrandIcon`:13, `BlueskyBrandIcon`:30, `WhatsAppBrandIcon`:36, `RedditBrandIcon`:52, _+1 more_ |
| `src/components/SourceFilterDropdown.tsx` | 456 | `SourceFacetCounts`:12, `SourceFilterDropdown`:41 |
| `src/components/StackedDialogueRow.tsx` | 1304 | `StackedFontSizePreset`:45, `StackedRowHandlers`:54, `StackedDialogueRowProps`:327, `StackedDialogueRow`:368 |
| `src/components/StackedReaderHost.tsx` | 791 | `StackedReaderHostProps`:37, `StackedReaderHost`:167 |
| `src/components/StackedReaderView.tsx` | 3922 | `StackedReaderViewProps`:103, `StackedReaderView`:263 |
| `src/components/StageTextureOverlay.tsx` | 190 | `StageTextureType`:7, `StageTextureOption`:9, `STAGE_TEXTURE_STORAGE_KEY`:16, `STAGE_TEXTURE_INTENSITY_STORAGE_KEY`:17, `DEFAULT_STAGE_TEXTURE`:18, _+12 more_ |
| `src/components/SupportPage.tsx` | 268 | `SupportPage`:25 |
| `src/components/ThematicGalleryTab.tsx` | 633 | `ThematicBackgroundEntry`:26, `ThematicGalleryTab`:169 |
| `src/components/VisualImmersiveLeaf.tsx` | 209 | `VisualImmersiveProgressBarProps`:18, `VisualImmersiveProgressBar`:28, `VisualImmersiveDialogueTextProps`:55, `VisualImmersiveDialogueText`:80 |
| `src/components/VisualStageHeader.tsx` | 1067 | `VisualStageNavMenu`:37, `VisualStageHeaderProps`:39, `VisualStageHeader`:92 |
| `src/components/VisualStageReaderHost.tsx` | 1789 | `VisualStageReaderHostProps`:59, `VisualStageReaderHost`:158 |
| `src/components/VocabHoverCard.tsx` | 719 | `VocabHoverWindowState`:17, `VocabHoverCard`:118 |
| `src/components/VocabularyBuilderModal.tsx` | 2636 | `VocabularyBuilderModal`:130 |
| `src/components/VocabWordTooltip.tsx` | 183 | `VocabWordTooltip`:13 |
| `src/components/VoiceTagsControl.tsx` | 249 | `VoiceTagsControl`:18 |

## Server Modules (`server.ts`, `server/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `server.ts` | 3083 | `ErrorOverlay`:1800, `createHotContext`:1805, `injectQuery`:1819, `updateStyle`:1833, `removeStyle`:1853 |
| `server/apiCostTracker.ts` | 2493 | `ApiCostProvider`:22, `ApiCostCallType`:24, `ApiCostCallContext`:34, `ModelPricingEntry`:45, `ApiCostEvent`:58, `CostBreakdownRow`:91, _+21 more_ |
| `server/authAndQuota.ts` | 695 | `ADMIN_EMAIL`:7, `VerifiedAuthUser`:9, `QuotaCategory`:16, `QuotaBucketState`:18, `verifyFirebaseIdToken`:142, `attachAuthUserMiddleware`:240, _+6 more_ |
| `server/bookImportPipeline.ts` | 9711 | `BookImportPipelineDeps`:275, `ImportJobStatus`:310, `ImportReviewCharacterSummary`:318, `ImportReviewDraft`:329, `ImportJobSnapshot`:361, `ScratchPlanState`:407, _+2 more_ |
| `server/catalogMetadataRoutes.ts` | 1044 | `ValidatedBasicBookMetadataPatch`:44, `validateBasicBookMetadataPatch`:48, `CatalogMetadataRoutesDeps`:193, `ShortAdaptationMatch`:201, `ShortAdaptationExcluded`:211, `classifyShortAdaptations`:223, _+1 more_ |
| `server/catalogStore.ts` | 450 | `CatalogBundleKind`:21, `CoreCatalogBundlePayload`:23, `ThematicCatalogBundlePayload`:33, `AuxiliaryCatalogBundlePayload`:38, `CatalogBundleMap`:51, `CatalogStoreDeps`:57, _+11 more_ |
| `server/coverAnimationRoutes.ts` | 397 | `VALID_COVER_NOVEL_ID_RE`:12, `detectImageMimeFromBuffer`:14, `CoverAnimationRoutesDeps`:42, `registerCoverAnimationRoutes`:60 |
| `server/distributedImportCoordinator.ts` | 187 | `DistributedWorkerInstanceInfo`:33, `HeadlessWarmupResponse`:35, `DistributedImportStoreAdapter`:52, `getWorkerHostname`:151, `createNeonDistributedStoreAdapter`:159 |
| `server/elevenLabsTtsRoutes.ts` | 1048 | `ElevenLabsTtsRoutesDeps`:16, `isElevenLabsConcurrencyError`:26, `buildVoiceDesignDescription`:37, `extractElevenLabsErrorMessage`:88, `registerElevenLabsTtsRoutes`:113 |
| `server/epubParser.ts` | 928 | `ParsedEpubMetadata`:3, `ParsedEpubChapter`:14, `ParsedEpubBook`:25, `ParseEpubOptions`:43, `decodeEpubHtmlEntities`:171, `epubHtmlToPlainText`:203, _+1 more_ |
| `server/facebookDataDeletion.ts` | 1405 | `FacebookDeletionStatus`:21, `FacebookDeletionRecord`:23, `FacebookDataDeletionDeps`:45, `VerifiedFacebookSignedRequest`:341, `verifyFacebookSignedRequest`:350, `registerFacebookDataDeletionRoutes`:1018 |
| `server/geminiHighlightsDiscovery.ts` | 1430 | `CanonicalBookContext`:24, `StoredPassageCandidate`:35, `GroundingSourceLink`:48, `VerifiedPassageLocation`:53, `DiscoveredHighlightItem`:64, `RejectedQuotationSummary`:77, _+7 more_ |
| `server/geminiImageHelper.ts` | 244 | `DEFAULT_GEMINI_IMAGE_MODEL`:4, `GEMINI_PROMPT_REWRITE_MODEL`:5, `GeminiImageExtractResult`:7, `GeminiImageGenerationResult`:15, `GenerateGeminiImageWithFallbackOptions`:22, `GenerateGeminiImageSingleAttemptOptions`:35, _+4 more_ |
| `server/geminiRelatedBooks.ts` | 753 | `GeminiRelatedImportedBook`:19, `GeminiRelatedUnimportedBook`:24, `CachedRelatedBooksResult`:34, `RelatedBooksDeps`:44, `getOrGenerateRelatedBooks`:603, `appendDiscoveredRelatedBooksToCache`:676 |
| `server/geminiRouteUtils.ts` | 168 | `ParsedGeminiError`:6, `FormattedGeminiRouteError`:12, `parseGeminiUpstreamError`:18, `formatGeminiRouteError`:49, `isNonRetryableGeminiError`:125, `withGeminiRetry`:145 |
| `server/headlessImportWorker.ts` | 6127 | `HEADLESS_WORKER_STATE_S3_KEY`:71, `HEADLESS_WORKER_CONTROL_S3_KEY`:72, `HEADLESS_WORKER_BATCH_HISTORY_S3_KEY`:73, `HEADLESS_WORKER_PRUNE_LOGS_PREFIX`:75, `HeadlessWorkerStatus`:96, `HeadlessBatchItemStatus`:104, _+17 more_ |
| `server/imageGenerationRoutes.ts` | 382 | `ImageGenerationRoutesDeps`:26, `registerImageGenerationRoutes`:50 |
| `server/importedCatalogManifest.ts` | 498 | `CATALOG_MANIFEST_S3_KEY`:25, `CATALOG_MANIFEST_TTL_MS`:26, `ImportedCatalogManifestNeonStore`:28, `ImportedCatalogManifestDeps`:50, `CatalogManifestPayload`:56, `CatalogManifestCache`:62, _+14 more_ |
| `server/importErrorQueueStore.ts` | 474 | `IMPORT_ERROR_QUEUE_S3_KEY`:21, `IMPORT_ERROR_QUEUE_TTL_MS`:22, `IMPORT_ERROR_QUEUE_MAX_ENTRIES`:23, `SAFE_ERROR_ID_RE`:25, `ImportErrorQueueNeonStore`:29, `ImportErrorQueueDeps`:57, _+9 more_ |
| `server/importHarness.ts` | 1936 | `VOICE_REGISTRY_S3_KEY`:92, `SPRITE_BATCH_SIZE`:93, `HarnessPipelineStage`:136, `SHARED_HARNESS_STAGE_ORDER`:153, `PUBLIC_DOMAIN_SOURCE_PRIORITY`:175, `PublicDomainSourceArchive`:183, _+33 more_ |
| `server/importJobMatchingAndChunking.ts` | 443 | `LIVE_SCRATCH_ACTIVITY_TTL_MS`:15, `MAX_CHAPTER_CHUNK_CHARS`:16, `RecoverableScratchMatchCriteria`:18, `BookJobIdentity`:25, `RecoverableScratchPlanLike`:32, `ScratchPipelineStage`:45, _+16 more_ |
| `server/importPublishing.ts` | 1267 | `collectThemeBackgroundKeys`:82, `buildPublishedNovelMetadata`:95, `buildPublishedCatalogRecord`:182, `buildMergedSpriteAssignments`:242, `ImportPublishingContext`:277, `publishScratchJobAtomically`:332 |
| `server/importQueueRoutes.ts` | 990 | `ImportQueueRoutesDeps`:54, `registerImportCatalogAndQueueRoutes`:190 |
| `server/importQuotaGuard.ts` | 325 | `ImportQuotaContext`:3, `ImportQuotaHaltEvent`:10, `ImportQuotaHaltError`:31, `isImportQuotaHaltError`:46, `isCreditOrQuotaError`:124, `summarizeCreditOrQuotaError`:132, _+12 more_ |
| `server/importSearchRoutes.ts` | 557 | `ImportSearchRoutesDeps`:4, `BookSearchResult`:8, `CLASSIC_BOOK_TITLES`:16, `decodeXmlEntities`:124, `cleanDisplayTitle`:134, `cleanDisplayAuthor`:142, _+8 more_ |
| `server/importSourceFetcher.ts` | 762 | `MAX_SOURCE_BYTES`:5, `RawSplitChapter`:7, `SafePublicFetchOptions`:15, `isPrivateOrBlockedIp`:115, `assertSafePublicUrl`:187, `resolveGutenbergMirrorFallbackUrl`:246, _+14 more_ |
| `server/importStepRoutes.ts` | 285 | `ImportStepRoutesDeps`:5, `registerImportStepRoutes`:17 |
| `server/importValidationModules.ts` | 1462 | `VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE`:8, `VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE`:9, `VALIDATOR_MAX_DIALOGS_PER_SCENE`:10, `NUMERAL_PATTERN`:12, `FORBIDDEN_GENERIC_SCENE_TITLES`:15, `AUDITED_GENRES_SET`:29, _+27 more_ |
| `server/localS3Emulator.ts` | 359 | `LocalS3EmulatorDeps`:6, `isValidEmulatorNovelId`:14, `resolveSafeLocalS3Path`:26, `createLocalS3EmulatorMiddleware`:87 |
| `server/marketingPageHtml.ts` | 792 | `renderMarketingPageHtml`:12 |
| `server/originalPageLengthLookup.ts` | 1133 | `MIN_ORIGINAL_PAGE_LENGTH`:7, `MAX_ORIGINAL_PAGE_LENGTH`:8, `DEFAULT_GEMINI_BATCH_SIZE`:9, `MAX_GEMINI_BATCH_SIZE`:10, `OriginalPageLengthSource`:15, `normalizeOriginalPageLength`:24, _+8 more_ |
| `server/popularHighlights.ts` | 1027 | `PopularHighlightsRouteDeps`:16, `DiscoveredPopularQuote`:29, `GroundingSourceItem`:41, `registerPopularHighlightsRoutes`:408 |
| `server/privacyPolicyHtml.ts` | 375 | `renderPrivacyPolicyHtml`:18 |
| `server/quoteShareCardStore.ts` | 584 | `StoredQuoteShareMetadata`:11, `registerQuoteShareRoutes`:444 |
| `server/readerAiRoutes.ts` | 1490 | `ReaderAiRoutesDeps`:40, `ALLOWED_IMPORT_QUEUE_GENRES`:71, `normalizeAuthorCacheKey`:100, `registerReaderAiRoutes`:122 |
| `server/reimportAndArchiveStore.ts` | 856 | `REIMPORT_QUEUE_S3_KEY`:30, `REIMPORT_QUEUE_TTL_MS`:31, `ARCHIVED_BOOKS_S3_KEY`:32, `ARCHIVED_BOOKS_TTL_MS`:33, `SAFE_NOVEL_ID_RE`:34, `ReimportAndArchiveNeonStore`:36, _+20 more_ |
| `server/reimportHarness.ts` | 1204 | `MAX_SOURCE_PARSE_ROUNDS`:146, `ReimportPreservationOptions`:148, `DEFAULT_REIMPORT_PRESERVATION_OPTIONS`:159, `normalizeReimportPreservationOptions`:170, `ReimportSnapshot`:188, `AdaptiveSplitChapter`:240, _+8 more_ |
| `server/s3AssetCache.ts` | 719 | `ServerVocabAiCacheEntry`:17, `ServerVocabAiCacheFile`:30, `hashAudioText`:42, `buildValidatedTtsS3Key`:56, `writeTtsAudioToS3Cache`:104, `buildValidatedVocabAiCacheKey`:167, _+7 more_ |
| `server/s3JsonStore.ts` | 114 | `AsyncWriteLock`:7, `KeyedAsyncWriteLock`:12, `createAsyncWriteLock`:17, `createKeyedAsyncWriteLock`:31, `isS3NotFoundError`:49, `readS3BodyBuffer`:60, _+3 more_ |
| `server/s3StorageRoutes.ts` | 985 | `S3CoverCacheEntry`:25, `S3StorageRoutesDeps`:32, `registerS3StorageRoutes`:96 |
| `server/searchAndCostRoutes.ts` | 553 | `parseCostFiltersFromQuery`:41, `SearchAndCostRoutesDeps`:75, `registerSearchAndCostRoutes`:94 |
| `server/sourceDiscoveryAndCleaning.ts` | 1128 | `DiscoverySourceArchive`:25, `DiscoveredBookSource`:27, `SourceCleaningOptions`:40, `SourceCleaningReport`:47, `AdaptationResearchResult`:61, `searchMultiArchiveSources`:451, _+3 more_ |
| `server/supportPageHtml.ts` | 603 | `renderSupportPageHtml`:18 |
| `server/translatorDetector.ts` | 726 | `formatCatalogPersonName`:70, `extractTranslatorFromStandardEbooksUrl`:94, `extractGutenbergIdFromUrl`:111, `extractTranslatorFromSourceText`:132, `extractTranslatorFromImportSource`:168, `detectTranslatorForImportBook`:185, _+3 more_ |
| `server/userAndBookDataRoutes.ts` | 2003 | `UserAndBookDataDeps`:60, `StoredPromptConfigDocument`:66, `registerUserAndBookDataRoutes`:556 |
| `server/workAuthorityResolver.ts` | 1190 | `WorkAuthorityBookInput`:126, `WorkAuthorityResolutionItem`:137, `WorkAuthorityCatalogResolution`:147, `resolveWorkAuthorityIdsForCatalog`:825, `resolveWorkAuthorityIdsForBook`:1172 |

## Services & Database (`src/services/`, `src/db/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/db/bookRecommendations.ts` | 928 | `SemanticRelatedCandidate`:45, `BookEmbeddingStats`:53, `BookEmbeddingGenerationResult`:62, `invalidateBookRecommendationsCache`:90, `ensureBookEmbeddingColumns`:98, `getBookEmbeddingStats`:114, _+5 more_ |
| `src/db/bootstrapSearchSchema.ts` | 342 | `bootstrapSearchDatabaseSchema`:48, `rebuildSearchVocabulary`:206, `refreshSearchVocabularyForNovel`:236, `hasPassageEmbeddingHnswIndex`:284, `dropPassageEmbeddingHnswIndex`:300, `rebuildPassageEmbeddingHnswIndex`:315 |
| `src/db/catalogIndexer.ts` | 349 | `CatalogBookMeta`:15, `ReindexProgressSnapshot`:24, `getReindexJobSnapshot`:51, `indexCatalogBook`:127, `runCatalogReindex`:182, `runCharacterIndexBackfill`:284 |
| `src/db/drizzle.config.ts` | 47 | _(no named exports)_ |
| `src/db/importStore.ts` | 2801 | `NeonImportQueueRow`:14, `NeonReimportQueueState`:34, `NeonArchivedBooksState`:42, `NeonHeadlessBatchControl`:49, `ensureImportNeonSchema`:263, `isImportNeonReady`:311, _+67 more_ |
| `src/db/index.ts` | 226 | `isNeonConfigured`:31, `isSqlConfigured`:35, `isTooManyConnectionsError`:48, `isTransientSqlConnectionError`:84, `withSqlConnectionRetry`:102, `createPool`:133, _+6 more_ |
| `src/db/librarySearch.ts` | 2343 | `LibrarySearchScope`:22, `LibrarySearchMode`:23, `PassageMatchSource`:24, `SearchIndexChapterInput`:26, `SearchIndexCharacterInput`:43, `IndexBookPayload`:54, _+13 more_ |
| `src/db/schema.ts` | 701 | `users`:30, `userBookmarks`:43, `userHighlights`:70, `userBookChats`:100, `userBookChatMessages`:125, `userVocabulary`:148, _+34 more_ |
| `src/db/semanticSearch.ts` | 1405 | `EMBEDDING_MODEL`:13, `QUERY_EXPANSION_MODEL`:14, `EMBEDDING_DIMENSIONS`:15, `ExpandedQueryResult`:17, `EmbeddingJobSnapshot`:25, `isGeminiSemanticConfigured`:67, _+15 more_ |
| `src/db/users.ts` | 20 | `getOrCreateUser`:4 |
| `src/db/userStore.ts` | 2377 | `NeonUserProfileRow`:8, `NeonBookmarkRecord`:19, `NeonHighlightRecord`:36, `NeonBookChatMessage`:56, `NeonBookChatRecord`:64, `NeonVocabularyRecord`:80, _+46 more_ |
| `src/services/adminUsersService.ts` | 180 | `ADMIN_EMAIL`:4, `RegisteredUserProfile`:7, `isAdminUser`:17, `sanitizeAdminSeenUserIds`:27, `loadAdminSeenUserIdsLocal`:46, `saveAdminSeenUserIdsLocal`:57, _+3 more_ |
| `src/services/authorWorksService.ts` | 785 | `AuthorDirectoryEntry`:23, `RemoteAuthorWork`:33, `AuthorBibliographyResponse`:41, `AuthorWorkStatus`:47, `UnifiedAuthorWork`:49, `cleanCanonicalAuthorName`:215, _+5 more_ |
| `src/services/cacheService.ts` | 1031 | `Bookmark`:50, `Highlight`:67, `normalizeAnnotationNote`:87, `normalizeAnnotationTags`:93, `ChatMessage`:110, `BookChatSession`:118, _+24 more_ |
| `src/services/cloudSyncStatusService.ts` | 465 | `CloudSyncDomain`:1, `CloudSyncDirection`:2, `CloudSyncState`:3, `CloudSyncDomainStatus`:5, `CloudSyncSnapshot`:14, `CloudSyncOperationHandle`:16, _+11 more_ |
| `src/services/epubExportService.ts` | 1260 | `EpubDialogueFormat`:4, `EpubExportOptions`:6, `EpubExportResult`:37, `isRedundantIntroScene`:595, `exportNovelAsEpub`:618 |
| `src/services/firestoreMigrationService.ts` | 421 | `isUserFirestoreMigrationDoneLocally`:19, `migrateLegacyFirestoreUserDataOnce`:44, `migrateLegacyFirestoreAdminDataOnce`:277 |
| `src/services/imageService.ts` | 275 | `generateImage`:33, `uploadToS3`:77, `checkS3Exists`:100, `listS3Objects`:107, `deleteS3Object`:114, `copyS3Object`:127, _+5 more_ |
| `src/services/importQueueService.ts` | 2645 | `ImportQueueStatus`:47, `ImportQueuePriority`:48, `ImportQueueItem`:50, `ImportQueueInput`:72, `ImportQueueUpdatePatch`:88, `subscribeToImportQueue`:136, _+30 more_ |
| `src/services/importQueueSuggestions.ts` | 96 | `getNextGreatestBooksCandidates`:20, `searchCuratedCatalogEntries`:60 |
| `src/services/importService.ts` | 2155 | `BookSearchResult`:14, `BookSearchResponse`:22, `searchBooksByTitle`:27, `QueueBookLookupResult`:48, `searchBooksForImportQueue`:57, `fetchRawBookText`:74, _+113 more_ |
| `src/services/novelService.ts` | 490 | `saveImportedCatalogRecord`:137, `saveImportedNovel`:231, `loadImportedNovel`:252, `CatalogBootstrapBundle`:303, `fetchCatalogBootstrap`:316, `listImportedNovels`:383, _+2 more_ |
| `src/services/paginationService.ts` | 111 | `splitTextIntoWordChunks`:7, `paginateChapters`:72 |
| `src/services/pinnedVoicesService.ts` | 219 | `PinnedElevenLabsVoice`:3, `sanitizePinnedElevenLabsVoice`:31, `sanitizePinnedVoicesList`:81, `getPinnedElevenLabsVoices`:99, `replacePinnedElevenLabsVoices`:120, `isElevenLabsVoicePinned`:128, _+4 more_ |
| `src/services/popularHighlightsService.ts` | 359 | `GroundingSource`:8, `PopularHighlightsDiscoveryResponse`:13, `invalidatePopularHighlightsCache`:34, `onPopularHighlightsUpdated`:49, `fetchPopularHighlights`:64, `buildBookPassageDigestForAI`:101, _+6 more_ |
| `src/services/progressService.ts` | 1521 | `ProgressSummary`:27, `ProgressData`:66, `subscribeToProgress`:80, `getTrackedProgressBookCount`:85, `getProgress`:166, `isValidProgressSummary`:244, _+23 more_ |
| `src/services/promptsService.ts` | 142 | `NovelPromptConfig`:3, `ScenePromptConfig`:9, `saveNovelPromptConfig`:56, `loadNovelPromptConfig`:79, `loadAllNovelPromptConfigs`:89, `saveScenePromptConfig`:102, _+1 more_ |
| `src/services/readingHistoryService.ts` | 668 | `ReadingHistoryEntry`:22, `ReadingHistoryInput`:42, `subscribeToReadingHistory`:96, `getReadingHistoryEntries`:342, `flushPendingReadingHistorySync`:394, `recordReadingHistoryDialogue`:412, _+7 more_ |
| `src/services/readingSessionsService.ts` | 779 | `ReadingSessionRecord`:10, `ReadingSessionInput`:29, `MIN_SAVED_SESSION_SECONDS`:51, `subscribeToReadingSessions`:82, `generateSessionId`:91, `getReadingSessions`:254, _+8 more_ |
| `src/services/readingStatsService.ts` | 1064 | `WORDS_PER_PAGE`:4, `ReadingGoalType`:6, `DailyActivityRecord`:8, `ReadingGoalSettings`:14, `ReadingStatsState`:22, `ReadingGoalSummary`:28, _+23 more_ |
| `src/services/sessionGoalTimerService.ts` | 386 | `SessionGoalStatus`:1, `SessionGoalTimerState`:3, `getSessionGoalTimerSnapshot`:143, `subscribeSessionGoalTimer`:147, `onSessionGoalComplete`:154, `startSessionGoal`:161, _+11 more_ |
| `src/services/settingsService.ts` | 356 | `UserSettings`:12, `NovelStatusFilterOption`:31, `NovelSortOption`:39, `NovelGroupOption`:51, `AvailableNovelsFilters`:61, `DEFAULT_AVAILABLE_NOVELS_FILTERS`:70, _+8 more_ |
| `src/services/soundscapeService.ts` | 2516 | `EnvironmentAtmosphereId`:5, `MusicThemeId`:15, `SoundscapeType`:21, `ConcreteSoundscapeId`:28, `SoundscapeOption`:30, `BookThemeContext`:39, _+16 more_ |
| `src/services/syncOutboxService.ts` | 770 | `OutboxProgressPayload`:15, `buildProgressOutboxKey`:84, `flushSyncOutboxKeepalive`:399, `setActiveSyncOutboxUser`:468, `hasPendingOutboxItems`:486, `enqueueProgressSync`:492, _+6 more_ |
| `src/services/ttsService.ts` | 1181 | `hashString`:10, `VoiceName`:20, `AVAILABLE_VOICES`:22, `ELEVENLABS_MIN_SPEED`:27, `ELEVENLABS_MAX_SPEED`:28, `clampElevenLabsSpeed`:30, _+12 more_ |
| `src/services/vocabularyService.ts` | 1787 | `StoredVocabCatalog`:22, `UserVocabProgressRecord`:34, `getCachedVocabCatalog`:98, `saveCachedVocabCatalog`:115, `getLocalVocabCountSummary`:132, `syncUserVocabProgressFromCloud`:250, _+11 more_ |
| `src/services/voiceService.ts` | 52 | `VoiceAssignment`:4, `AllVoiceAssignments`:12, `saveAllVoiceAssignments`:16, `loadAllVoiceAssignments`:25, `loadNovelVoiceAssignments`:38 |
| `src/services/voiceTagsService.ts` | 201 | `VoiceTagsMap`:3, `SUGGESTED_VOICE_TAGS`:13, `sanitizeVoiceTag`:28, `sanitizeVoiceTagsList`:37, `sanitizeVoiceTagsMap`:53, `getElevenLabsVoiceTagsMap`:74, _+5 more_ |

## Client Helpers (`src/lib/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/lib/apiAuthFetch.ts` | 555 | `ApiQuotaHeaderSnapshot`:11, `getCachedAuthTokenSync`:65, `apiKeepalivePost`:86, `getLastApiQuotaSnapshots`:119, `subscribeToApiQuotaUpdates`:125, _+2 more_ |
| `src/lib/appRouter.ts` | 171 | `AppRouteView`:3, `ReaderModeParam`:4, `AppRouteState`:6, `isStandaloneUtilityPath`:38, `parseAppRoute`:52, _+2 more_ |
| `src/lib/audioProgressStore.ts` | 100 | `audioPlaybackProgressStore`:38, `silentPlaybackProgressStore`:39, `useLiveReadProgress`:50, `useActiveImmersiveWordIndex`:72 |
| `src/lib/backgroundPromptUtils.ts` | 282 | `ScenePromptParams`:4, `extractSceneNarrativeText`:38, `buildTextGroundedImagePrompt`:121, `distillVisualPromptWithAI`:169, `resolveAssetContextFromKey`:235 |
| `src/lib/batchImportUtils.ts` | 365 | `BatchImportMode`:23, `BatchQueueItem`:25, `isStandardEbooksUrl`:91, `isDirectPublicDomainBookUrl`:106, `parseNumericYear`:131, _+5 more_ |
| `src/lib/bookComparisonKey.ts` | 26 | `normalizeBookComparisonKey`:8 |
| `src/lib/bookSearchDedupe.ts` | 299 | `DedupeableBookCandidate`:1, `isLatinText`:28, `extractAuthorSurname`:32, `CanonicalBookTitleInfo`:65, `canonicalizeBookTitle`:71, _+1 more_ |
| `src/lib/catalogDataLoader.ts` | 273 | `ensureCoreCatalogLoaded`:249, `ensureThematicBackgroundsLoaded`:255, `ensureAuxiliaryCatalogLoaded`:261 |
| `src/lib/catalogHydration.ts` | 152 | `CoreCatalogPayload`:16, `ThematicCatalogPayload`:26, `AuxiliaryCatalogPayload`:31, `registerCorePostHydrateHook`:63, `subscribeCatalogHydration`:67, _+7 more_ |
| `src/lib/catalogMergeHelpers.ts` | 139 | `ImportedCatalogItemLike`:3, `mergeCatalogMetadata`:13, `applyCoverUpdateToMetadataList`:55, `applyCoverUpdateToNovel`:69, `mergeHydratedBaseMetadata`:82, _+3 more_ |
| `src/lib/characterEnrichment.ts` | 231 | `enrichNovelCharacters`:134 |
| `src/lib/characterNameMatcher.ts` | 395 | `CharacterWordMatchResult`:4, `extractSingleCharacterWordToken`:144, `findCharactersBySelectedWord`:256 |
| `src/lib/currentlyReadingPreloader.ts` | 784 | `CachedNovelAssetMetadata`:27, `getCachedNovelAssetMetadata`:68, `invalidateNovelAssetMetadata`:80, `fetchNovelAssetMetadata`:93, `getWarmCloudProgressEntry`:276, _+7 more_ |
| `src/lib/dynamicCatalog.ts` | 165 | `ImportedCatalogRecord`:9, `getDynamicCatalogVersion`:55, `registerDynamicCatalogRecord`:110, `registerDynamicCatalogRecords`:118, `unregisterDynamicCatalogRecord`:132, _+4 more_ |
| `src/lib/firebase-admin.ts` | 12 | `adminAuth`:11 |
| `src/lib/formatSessionDuration.ts` | 15 | `formatSessionDuration`:1 |
| `src/lib/highlightMatcher.ts` | 678 | `SemanticHighlightMatch`:3, `DiscoveredHighlightCandidate`:14, `MatchedHighlightLocation`:36, `normalizeHighlightText`:106, `normalizeHighlightKey`:117, _+4 more_ |
| `src/lib/immersiveReading.tsx` | 668 | `ImmersiveToken`:5, `TextHighlightInterval`:14, `ImmersiveHighlightRenderOptions`:22, `tokenizeImmersiveText`:75, `getActiveImmersiveWordIndex`:166, _+3 more_ |
| `src/lib/importCostEstimator.ts` | 709 | `ImportBookMode`:1, `ADAPTATION_BOUNDS`:11, `AdaptationLengthPlan`:33, `computeAdaptationLengthPlan`:57, `MAX_SPRITES_PER_BOOK`:177, _+12 more_ |
| `src/lib/lazyWithRetry.ts` | 63 | `isDynamicImportFetchError`:6, `triggerGuardedReloadOnce`:13, `lazyWithRetry`:34 |
| `src/lib/librarySearchHelpers.tsx` | 705 | `UnifiedSearchTab`:7, `SearchModeOption`:17, `ServerSearchScope`:19, `LibraryCharacterResultItem`:21, `LibrarySectionResultItem`:40, _+40 more_ |
| `src/lib/memoryBudget.ts` | 99 | `DeviceMemoryTier`:1, `AdaptiveMemoryBudget`:3, `MEMORY_BUDGET`:96 |
| `src/lib/narrationPacing.ts` | 295 | `PassageCadenceInput`:1, `PassageCadenceKind`:9, `PassageCadenceAnalysis`:14, `SilentReadingTiming`:28, `analyzePassageCadence`:48, _+4 more_ |
| `src/lib/nativeAuth.ts` | 575 | `AuthProviderKind`:24, `PendingAccountLinkInfo`:26, `getPendingAccountLink`:38, `clearPendingAccountLink`:47, `signInWithGoogleAccount`:215, _+6 more_ |
| `src/lib/novelLandingHelpers.ts` | 252 | `HEADER_SEARCH_TAB_LABELS`:5, `HEADER_SEARCH_TAB_PLACEHOLDERS`:16, `wrapTooltipTwoLines`:27, `buildCoverPremiseTooltip`:52, `PublicationEraBucket`:68, _+14 more_ |
| `src/lib/novelSource.ts` | 116 | `NovelSourceType`:3, `NovelSourceKey`:5, `PUBLIC_DOMAIN_SOURCE_KEYS`:13, `ALL_NOVEL_SOURCE_KEYS`:21, `VALID_NOVEL_SOURCE_KEYS`:26, _+4 more_ |
| `src/lib/personalLibrarySearch.ts` | 456 | `PersonalSavedMatch`:4, `PersonalChatMatch`:24, `searchPersonalSavedItems`:200, `searchCompanionChats`:353 |
| `src/lib/platform.ts` | 473 | `getCdnBaseUrl`:44, `isCdnEligibleS3Key`:73, `resolveCdnAssetUrl`:123, `resolveDirectMediaUrl`:197, `canUseCdnForFetch`:207, _+12 more_ |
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
