# 01 — Catalog & Discovery

## 1. Abstract

Governs how Novel Navigator loads, merges, caches, filters, groups, and renders the library catalog from S3-hosted gzipped JSON bundles into `NovelLanding`. Covers initial bootstrap (`core`, `themes`, `auxiliary` bundles + imported/archived overlays), cover/premise tooltips, era/genre/score/status grouping, and instant post-import library refresh.

## 2. Design Patterns, Algorithms & Mechanisms

- **3-Bundle Split-Catalog Architecture (`server/catalogStore.ts`)**: Splits static catalog payload into `core` (novels, page counts, short overviews, Greatest Books scores), `themes` (per-novel background themes), and `auxiliary` (curated lists, unimported recommendations, queue seeds) stored as level-9 gzipped JSON in S3 (`catalog-data/*.json.gz`).
- **In-Flight Deduplication + ETag/304 Negotiation**: `loadCatalogBundleFromS3` coalesces concurrent S3 reads via `inFlightLoads`, caches parsed + pre-compressed buffers for 5 minutes (`CATALOG_CACHE_TTL_MS`), and serves `ETag` + optional `Content-Encoding: gzip`. Core and theme responses are private and revalidated; auxiliary responses are public and revalidated.
- **Per-Kind Serialized Write Lock**: `withCatalogBundleWriteLock(kind, fn)` chains S3 catalog mutations sequentially per bundle kind to prevent read-modify-write races during concurrent cover or theme updates.
- **Pure Client Grouping & Merge Layer**: `src/lib/novelLandingHelpers.ts` handles deterministic era buckets, score buckets, genre extraction, premise tooltip 2-line wrapping, and status grouping; `src/lib/catalogMergeHelpers.ts` performs deduplicated base + imported + archived catalog reconciliation; `src/components/CatalogNovelCards.tsx` isolates grid and list card rendering.

## 3. End-to-End Data Path & Control Sequence

1. **Bootstrap Load**: `src/hooks/useCatalogState.ts` (consumed by `src/App.tsx`) calls `ensureCoreCatalogLoaded()`, `ensureThematicBackgroundsLoaded()`, and `ensureAuxiliaryCatalogLoaded()` (`src/lib/catalogDataLoader.ts`, using browser Cache API `novel-static-catalog-v1` stale-while-revalidate) → fetches `GET /api/catalog/core`, `GET /api/catalog/themes`, `GET /api/catalog/auxiliary` (and `GET /api/catalog/bootstrap` for imported/archived overlays).
2. **Server Hydration**: `server/catalogStore.ts` serves from `bundleCache` (5m TTL) or fetches S3 `catalog-data/*.json.gz`, gunzips, populates in-memory cache, and returns gzipped JSON with `ETag`.
3. **Catalog Reconciliation**: `useCatalogState` merges static base novels with S3-imported books (`GET /api/catalog/imported`) and filters archived IDs (`GET /api/catalog/archived`) via `mergeCatalogMetadata()` (`src/lib/catalogMergeHelpers.ts`).
4. **Landing Render & Discovery**: `src/components/NovelLanding.tsx` passes filtered/grouped novels into `CatalogNovelCard` / `CatalogNovelListItem` (`src/components/CatalogNovelCards.tsx`), computing era/score/status buckets via `src/lib/novelLandingHelpers.ts`.
5. **Post-Import / Admin Refresh**: `handleRefreshLibrary` calls `ensureCoreCatalogLoaded({ forceRefresh: true })` (`?refresh=1` bypasses server TTL + `Cache-Control: no-store`), fetches imported/archived lists, runs `mergeCatalogMetadata()`, and updates UI state immediately.

### Tier-2 Submodule Design Cards
- [`docs/context/01-catalog-and-discovery/catalog-state-hook-and-merge.md`](./01-catalog-and-discovery/catalog-state-hook-and-merge.md) — Extracted `src/hooks/useCatalogState.ts` and pure `src/lib/catalogMergeHelpers.ts`.

## 4. Pitfalls & Gotchas

- **Archived Novels Reappearing**: Always pass `archivedNovelIds` into `mergeCatalogMetadata()`; omitting archived filtering allows soft-deleted books to resurface after a catalog refresh.
- **Stale Browser Cache on `?refresh=1`**: Server sets `Cache-Control: no-store` only when `req.query.refresh === "1"`. Client refreshes after imports/cover edits MUST pass `refresh=1` or call `POST /api/admin/catalog/refresh`.
- **S3 Write Races**: Never write `catalog-data/core-catalog.json.gz` directly with `PutObjectCommand`; always mutate static bundles via `withCatalogBundleWriteLock("core", ...)` in `server/catalogStore.ts`, and mutate imported catalog records/patches via `withCatalogManifestWriteLock(...)` in `server/importedCatalogManifest.ts`.
- **Dual-Theme & Mobile Landing Invariants**: Keep dark + warm parchment light mode styles aligned in `CatalogNovelCards.tsx` and `NovelLanding.tsx`; never restore the History button on mobile landing headers.
- **Unbounded Cover Fetches**: Landing grids mount 135+ covers—always render covers through `LandingCoverImage` / `CachedAsset` (which enforces an 8-slot concurrency semaphore).
