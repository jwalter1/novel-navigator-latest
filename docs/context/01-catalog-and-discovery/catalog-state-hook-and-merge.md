# 01.1 — Catalog State Hook & Pure Merge Helpers

> **Parent Card**: [`docs/context/01-catalog-and-discovery.md`](../01-catalog-and-discovery.md)

## 1. Abstract

Encapsulates client-side library catalog state (`src/hooks/useCatalogState.ts`) and pure catalog metadata reconciliation (`src/lib/catalogMergeHelpers.ts`), removing catalog hydration, archive filtering, cover cache busting, and post-import library refresh choreography from `src/App.tsx`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Domain Hook Encapsulation (`src/hooks/useCatalogState.ts`)**:
  - Owns `allMetadata`, `isCatalogLoading`, `archivedNovelIds`, `availableNovelsFilters`, `themesReadyVersion`, `coverRefreshVersion`, `visibleLibraryMetadata`, `activeTitleMetadata`, and `activeTitleGenres`.
  - Subscribes to `subscribeCatalogHydration`, triggers initial `ensureCoreCatalogLoaded()` + `loadNovelThemes()`, and schedules low-priority `ensureAuxiliaryCatalogLoaded()` via `requestIdleCallback`.
  - Exposes `syncAvailableNovelsFiltersForUser` and `applyCloudAvailableNovelsFilters` so auth state changes in `src/App.tsx` never duplicate localStorage sanitization logic.
- **Pure Testable Catalog Helpers (`src/lib/catalogMergeHelpers.ts`)**:
  - Zero-service-import module housing `mergeCatalogMetadata`, `mergeHydratedBaseMetadata`, `filterVisibleLibraryMetadata`, `resolveActiveTitleMetadata`, `extractUniqueGenresFromMetadata`, `applyCoverUpdateToMetadataList`, and `applyCoverUpdateToNovel`.
  - Keeping pure helpers free of `firebase` / `apiAuthFetch` imports prevents module-graph leakage under Vitest `isolate: false` (`tests/catalogAndThemeInvariants.test.ts`).

## 3. End-to-End Data Path & Control Sequence

1. **Mount Hydration**: `useCatalogState` subscribes to `catalogDataLoader` updates, merges hydrated base `NOVELS_METADATA` via `mergeHydratedBaseMetadata`, and sets `isCatalogLoading` false once ready.
2. **Library Refresh**: `handleRefreshLibrary({ forceRefresh })` fetches `ensureCoreCatalogLoaded`, `fetchCatalogBootstrap`, and `loadGlobalSettingsFromCloud` in parallel, reconciles base + imported records via `mergeCatalogMetadata`, updates `archivedNovelIds`, and syncs user progress/annotations when signed in.
3. **Cover & Archive Updates**: `handleCoverUpdated` invalidates cached cover thumbnails and updates both `allMetadata` and active `novel.metadata`; `handleBookArchiveChanged` updates `archivedNovelIds` and closes the active reader if archived.

## 4. Pitfalls & Gotchas

- **Keep `src/lib/catalogMergeHelpers.ts` Pure**: Never import `firebase`, `progressService`, or `apiAuthFetch` into `catalogMergeHelpers.ts`—doing so breaks offline `vi.mock` isolation in `tests/syncOutboxService.test.ts` when Vitest runs with `isolate: false`.
- **In-Place Active Metadata Upgrade**: `useCatalogState` updates `novel.metadata` in place when dynamic catalog metadata hydrates after `loadNovel`, preventing stale titles/covers during fast book opens.
