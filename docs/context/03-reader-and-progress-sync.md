# 03 — Reader & Progress Sync

## 1. Abstract

Describes the dual reading experience (Stacked Dialogue Reader and Classic Visual-Novel Stage Reader), chapter loading/pagination, reader annotations (bookmarks, highlights, notes), and the local-first cloud synchronization outbox that persists reading progress, sessions, and reading history to Neon PostgreSQL without losing data on tab close or offline transitions.

## 2. Design Patterns, Algorithms & Mechanisms

- **Dual Reader Engines & Extracted Shell Hosts**: `src/components/StackedReaderHost.tsx` (`StackedReaderView.tsx` + `StackedDialogueRow.tsx`) renders a scrollable literary script with inline speaker portraits and compact passage actions; `src/components/VisualStageReaderHost.tsx` (`VisualStageHeader.tsx` + `VisualImmersiveLeaf.tsx`) renders full-bleed scene backgrounds with character sprites and dialogue overlays; both share `src/components/ReaderBottomControls.tsx` for unified bottom transport & reading milestone controls. `src/components/AppModalsHost.tsx` mounts all lazy modals/overlays once unconditionally, backed by `src/stores/useUIStore.ts`, `src/stores/useReaderStore.ts`, `src/contexts/AppDomainContext.tsx`, and `src/contexts/AppRouterContext.tsx`.
- **Deterministic Pagination & Progress Checksums**: `src/services/paginationService.ts` and `src/lib/progressChecksums.ts` inject chapter title/intro cards and split long passages into deterministic ≤100-word blocks so coordinates remain stable across devices and match the PostgreSQL search index.
- **Local-First Durable Sync Outbox (`src/services/syncOutboxService.ts`)**:
  - Persists dirty `progress` (`novelId::version`), `sessions`, and `history` entries in `localStorage` (`visual_library_sync_outbox_v1:<uid>`) with monotonic sequence numbers (`seq`).
  - **Debounced Batching**: Progress flushes after `250ms`; reading history after `1800ms`; sessions flush immediately (`0ms`) in bounded slices (30 progress / 50 sessions / 200 history per `POST /api/user/sync-batch`).
  - **Unload-Safe Keepalive Flush**: Registers `pagehide`, `beforeunload`, `visibilitychange` (`hidden`), and `online` listeners to dispatch `fetch(..., { keepalive: true })` payloads capped at `52,000` UTF-8 bytes with `400ms` signature deduplication.
  - **Sequence-Checked Ack Clearing**: `clearConfirmedItems` only deletes an outbox entry if its `seq` still matches the flushed snapshot—newer edits made mid-flight are never clobbered.
  - **Exponential Backoff**: Retries failed flushes at `[2s, 5s, 15s, 30s, 60s]`; pauses cleanly on `401/403` without discarding queued data.

## 3. End-to-End Data Path & Control Sequence

1. **Book Data Hydration**: Opening a novel fetches `GET /api/novels/:novelId/data-bundle` (chapters + characters + metadata, S3/local bundled) and `GET /api/novels/:novelId/assets-bundle` (visual/audio manifest).
2. **Reading State Update**: Advancing passages updates local React state + `localStorage` immediately, then calls `enqueueProgressSync` / `enqueueReadingSessionSync` / `enqueueReadingHistorySync`.
3. **Cloud Flush**: `syncOutboxService.ts` sends `POST /api/user/sync-batch` (`server/userAndBookDataRoutes.ts`) with Bearer Firebase token; server upserts `user_progress`, `user_reading_sessions`, and `user_reading_history` in Neon PostgreSQL (`src/db/userStore.ts`) and returns `savedProgressKeys`, `savedSessionIds`, `savedHistoryIds`.
4. **Annotations, Settings & Prompt Config**: Bookmarks (`/api/user/bookmarks`), highlights (`/api/user/highlights`), chats (`/api/user/chats`), vocabulary (`/api/user/vocabulary/:novelId`), and reading stats (`/api/user/reading-stats`) persist in Neon PostgreSQL (`src/db/userStore.ts`), whereas user global/novel settings (`/api/user/settings/global`, `/api/user/settings/novel/:novelId`) and per-book prompt configs (`/api/books/:novelId/prompt-config`) persist as S3/local JSON with a 5-minute in-memory LRU cache in `server/userAndBookDataRoutes.ts`.
5. **Cross-Device Restore**: Signing in calls `GET /api/user/progress`, `GET /api/user/annotations`, `GET /api/user/reading-sessions`, and `GET /api/user/reading-history`, reconciling timestamps with local state.

### Tier-2 Submodule Design Cards
- [`docs/context/03-reader-and-progress-sync/reader-bottom-controls-and-stage-parity.md`](./03-reader-and-progress-sync/reader-bottom-controls-and-stage-parity.md) — Shared `ReaderBottomControls`, Stacked vs. Stage parity, `ReadingMilestoneProgressBar`, and `SettingsModal`.
- [`docs/context/03-reader-and-progress-sync/app-shell-stores-router-and-hosts.md`](./03-reader-and-progress-sync/app-shell-stores-router-and-hosts.md) — Zustand UI/Reader stores, `AppRouterContext`, `AppDomainContext`, extracted domain hooks, and `StackedReaderHost`/`VisualStageReaderHost`/`AppModalsHost`.

## 4. Pitfalls & Gotchas

- **Passage Action Menu UX Invariants (`StackedDialogueRow.tsx`)**: Borderless `…` button; desktop renders a compact right-aligned dropdown directly below `…`; mobile renders the 4-option grid closing strictly via `×` (do NOT auto-close mobile menu when an option is tapped).
- **Keepalive 64 KB Browser Limit**: `buildKeepaliveBatch` caps payloads at `52_000` bytes; never bypass it with unbounded payloads on `pagehide`/`beforeunload` or browsers silently drop the request.
- **Version-Scoped Progress Keys**: Progress keys are `novelId::abridged` or `novelId::unabridged` (or `novelId::` when unspecified). Changing key normalization breaks outbox deduplication and cloud merges.
- **Never Clear Unconfirmed Outbox Entries**: Clearing before server confirmation—or ignoring `seq` comparison—causes silent progress loss when the user advances pages during a slow network request.
- **401/403 Handling**: Outbox must retain queued entries on auth expiry so they flush automatically once Firebase refreshes the ID token.
