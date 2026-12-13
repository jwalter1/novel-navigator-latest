# Novel Navigator — Architecture Router (Tier-0 JIT Context)

## 1. Abstract

Novel Navigator is a full-stack interactive literary reader and visual-novel adaptation library powered by a **React + Vite + Tailwind** frontend (`src/`) and an **Express + TypeScript** backend (`server.ts`, `server/`). Persistence uses a hybrid architecture: **AWS S3** (or local S3 emulator) stores gzipped catalog bundles, novel JSONs, popular highlights, covers, animated cover MP4s, user settings/prompt configs, and audio; **Neon PostgreSQL (Drizzle + pgvector)** powers full-text/semantic search, user reading state/annotations, and API cost analytics; **Firebase Auth** provides RS256 JWT identity. This document is the compact **Tier-0 Router**—read ONLY this file plus the 1–2 **Tier-1 Domain Cards** (`docs/context/*.md`) matching your task, drill into **Tier-2 Submodule Design Cards** (`docs/context/<domain>/*.md`) only when modifying those subsystems, and always `grep` `CODE_INDEX.md` or large source files (`src/App.tsx`, `server/bookImportPipeline.ts`) for targeted line ranges instead of loading whole files into context.

## 2. Design Patterns, Algorithms & Mechanisms

- **Three-Tier Just-In-Time (JIT) Context Tree**: Keeps `ARCHITECTURE.md` (Tier-0), every Tier-1 domain card (`docs/context/*.md`), and every Tier-2 submodule design card (`docs/context/<domain>/*.md`) ≤ 180 lines (enforced by Vitest) so engineering sessions traverse only the exact branch they need instead of scanning 90k+ lines of code.
- **Middleware-First Security Chain**: `server.ts` mounts `attachAuthUserMiddleware` → `apiCostContextMiddleware` → route-level `requireAdminMiddleware` / `guardS3AccessMiddleware` / `enforceApiQuota` BEFORE mounting any `register*Routes(...)` domain module.
- **Rule of Two → Deterministic Automation**: Repeated manual checks and multi-step procedures are codified into `npm run check` (`tsc --noEmit && vitest run && npm run index:code`), Vitest contract/invariant tests (`tests/architectureInvariants.test.ts`, `tests/routeContracts.test.ts`), and shared pure helpers (`src/lib/`, `server/geminiImageHelper.ts`, `server/geminiRouteUtils.ts`).
- **Local-First Durability & Multi-Tier Caching**: Client state uses IndexedDB/localStorage + debounced keepalive sync outbox (`src/services/syncOutboxService.ts`); media uses RAM LRU → IndexedDB → Service Worker → S3/CDN (`src/components/CachedAsset.tsx`); catalog bundles use ETag + gzip + single-flight write locks (`server/catalogStore.ts`).

## 3. JIT Context Routing Table & Recursive Protocol

Load ONLY the 1–2 card(s) matching your task (`grep` [`CODE_INDEX.md`](./CODE_INDEX.md) for routes/files instead of reading the whole ~58 KB index, and read only targeted line windows on large files):

| Task / Feature Area | Tier-1 JIT Context Card |
| --- | --- |
| Library landing, cards, sorting, filtering, S3 catalog bootstrap | [`docs/context/01-catalog-and-discovery.md`](./docs/context/01-catalog-and-discovery.md) |
| Unified search, PostgreSQL FTS, pgvector semantic search, related books | [`docs/context/02-unified-and-semantic-search.md`](./docs/context/02-unified-and-semantic-search.md) |
| Stacked/Classic reader, pagination, bookmarks, highlights, sync outbox | [`docs/context/03-reader-and-progress-sync.md`](./docs/context/03-reader-and-progress-sync.md) |
| Audio narration, ElevenLabs TTS, Voice Studio, word-level sync | [`docs/context/04-audio-and-tts.md`](./docs/context/04-audio-and-tts.md) |
| Covers, Gemini image generation, animated Veo/Omni covers, `CachedAsset` | [`docs/context/05-visual-assets-and-covers.md`](./docs/context/05-visual-assets-and-covers.md) |
| Book import pipeline, import/reimport queues, headless runner, rectify | [`docs/context/06-book-import-and-queue.md`](./docs/context/06-book-import-and-queue.md) |
| AI Companion, Reader Chat, Vocabulary, Popular Highlights, Quote Cards | [`docs/context/07-ai-companion-and-sharing.md`](./docs/context/07-ai-companion-and-sharing.md) |
| Firebase RS256 auth, S3 namespace guards, quotas, API Cost Dashboard | [`docs/context/08-auth-admin-and-costs.md`](./docs/context/08-auth-admin-and-costs.md) |
| Whole-architecture cost-benefit matrix & long-term refactor triggers | [`docs/context/09-macro-architecture-horizon.md`](./docs/context/09-macro-architecture-horizon.md) |

### Standing UI/UX Rules (Preserve Across All Edits)
- **Dual Theme Parity**: Always style for BOTH dark mode (`dark:*`) AND warm parchment light mode (`#faf7f2`, `#f4efe6`, `#2d241c`, `#5c4d3c`). Never assume dark-only surfaces.
- **Stacked Reader Passage Options (`src/components/StackedDialogueRow.tsx`)**: Borderless `…` button; desktop opens a compact right-aligned dropdown menu directly below `…`; mobile opens the 4-option grid closing via `×` (never auto-close on mobile selection).
- **Mobile Landing Header**: Keep the History button omitted on mobile landing; keep iPhone/mobile search modals trivially dismissible via tap-outside or explicit close button.
- **Queue Completion Refresh**: Completed items in `ImportQueueModal` must trigger `handleRefreshLibrary` via `mergeCatalogMetadata` so newly published books appear immediately.

### Recursive Self-Improvement Loop (Run Only on Major / Structural Passes)
Skip doc updates on small localized bug fixes, copy edits, or single-file tweaks; run this loop only when making structural changes or fixing recurring defects:
1. **Bottom-Up Hotspot Spot-Checks (Triggered by Serial Bug Fixes)**: Whenever a specific module experiences serial bug fixes (recurring or consecutive defects in the same file/subsystem), trigger a bottom-up spot-check on that module—read its relevant implementation slice before trusting docs, trace structural root causes, and fix any drift in its Tier-1 (`docs/context/*.md`) and Tier-2 (`docs/context/<domain>/*.md`) cards.
2. **Rule of Two → Deterministic Automation**: When a manual check or coding pattern repeats twice, solidify it into a pure helper, CLI check, or Vitest invariant (`tests/architectureInvariants.test.ts`).
3. **Progressive JIT Context Tree Offloading**: Keep Tier-0, every Tier-1 card, and every Tier-2 leaf ≤ 180 lines; on **major or structural changes** (new modules, extracted stages/hooks, or changed data paths—not small fixes), record or update the focused Tier-2 design leaf under `docs/context/<parent-domain>/` and link it from its parent Tier-1 card.
4. **Macro Architecture Cost-Benefit Check**: Re-evaluate `docs/context/09-macro-architecture-horizon.md` triggers only when a spotted hotspot continues accumulating serial defects or slows down feature work (do not proactively load Card 09 on routine feature/bug tasks).

## 4. Pitfalls & Gotchas

- **Middleware Ordering Is Security-Critical**: Never register a `register*Routes(app, ...)` call above `attachAuthUserMiddleware`, `apiCostContextMiddleware`, `requireAdminMiddleware`, `guardS3AccessMiddleware`, or `enforceApiQuota` in `server.ts` (enforced by `tests/architectureInvariants.test.ts`).
- **Dual Cover Persistence**: Updating a book cover requires BOTH S3 object upload (`covers/<id>.jpg`) AND updating `core-catalog.json.gz` via `updateNovelCoverInS3Catalog` + client `invalidateCachedImageUrl`—otherwise old covers reappear after refresh.
- **Always Run `npm run check`**: Runs TypeScript check (`npm run lint`), full Vitest suite (`npm test`), and regenerates `CODE_INDEX.md` (`npm run index:code`) in one pass.
- **Dev Server Port & HMR**: Dev server runs on port 3000 via Express + Vite middlewares (`npm run dev`). Never spawn long-lived servers inside shell scripts; let the platform restart it.
