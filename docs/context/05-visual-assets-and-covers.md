# 05 — Visual Assets & Covers

## 1. Abstract

Governs Gemini scene/sprite/cover image generation, Veo/Omni animated cover video generation, S3 binary asset storage with ImageMagick progressive JPEG optimization, and the client's 4-tier `CachedAsset` pipeline that prevents flicker, broken SPA-HTML blobs, and cover staleness across all views.

## 2. Design Patterns, Algorithms & Mechanisms

- **Shared Gemini Image Normalization (`server/geminiImageHelper.ts`)**: Single helper (`generateGeminiImageWithFallback`) handles multimodal Gemini image calls, inline base64 extraction, MIME validation, safe prompt rewrite fallback (`gemini-4-hydrogen`), and model fallback (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`), used by both `server/imageGenerationRoutes.ts` and `server/bookImportPipeline.ts`.
- **Server-Side Cover LRU & Range Streaming (`server/s3StorageRoutes.ts`)**: `GET /api/s3/get` serves covers through an in-memory LRU cache with `ETag`, `Cache-Control`, and HTTP `Range` support for video/audio, while `POST /api/s3/upload` runs optional ImageMagick progressive JPEG compression.
- **4-Tier Self-Healing Client Cache (`src/components/CachedAsset.tsx`)**:
  - Lookup chain: `MEMORY_BLOB_CACHE` (LRU bounded by `MEMORY_BUDGET.maxMemoryAssetBlobs`) → IndexedDB (`cacheService`) → network (`apiFetch` gated by an 8-slot concurrency semaphore) → `predecodeImageUrl`.
  - **Magic-Byte Validation & Self-Healing**: `isValidAssetBlob` inspects JPEG/PNG/GIF/WebP magic bytes and rejects `text/html` / JSON responses, automatically purging corrupted IndexedDB and Service Worker cache entries and retrying once with `?cb=...`.
  - **Negative 404 Cache**: `MISSING_ASSET_CACHE` remembers 404s for 5 minutes (capped at 1,000 entries) to stop repeated 404 storms; cleared immediately on `evictAssetFromMemoryCache` / `invalidateCachedImageUrl`.
- **Dual-Store Cover Synchronization**: Updating a cover writes the binary to S3, updates `catalog-data/core-catalog.json.gz` under write lock (`updateNovelCoverInS3Catalog`), invalidates client caches (`invalidateCachedImageUrl`), and patches React state (`applyCoverUpdateToMetadataList` + `applyCoverUpdateToNovel` in `src/lib/catalogMergeHelpers.ts`).

## 3. End-to-End Data Path & Control Sequence

1. **Scene/Sprite Generation**: Client calls `POST /api/distill-visual-prompt` (optional prompt distillation) → `POST /api/generate-image` (`server/imageGenerationRoutes.ts`, admin-only) → Gemini generates image → optionally saved via `POST /api/save-image` or `POST /api/s3/upload`.
2. **Book Cover Regeneration**: Admin triggers `POST /api/admin/generate-novel-cover` (or manual `POST /api/admin/update-novel-cover`) → uploads image to S3 (`covers/<novelId>.jpg`) → calls `updateNovelCoverInS3Catalog` → client runs `invalidateCachedImageUrl` + `handleCoverUpdated` (`src/lib/catalogMergeHelpers.ts`).
3. **Animated Cover Video (`server/coverAnimationRoutes.ts`)**:
   - Playback checks `GET /api/cover-video/:novelId` (streams MP4 from S3 with `Range` support).
   - Admin calls `POST /api/animate-cover` → validates `VALID_COVER_NOVEL_ID_RE`, detects cover MIME via `detectImageMimeFromBuffer`, calls Gemini Omni/Veo video generation, uploads MP4 to S3, and logs video-second cost.
4. **Asset Display**: `<CachedAsset src="..." store="backgrounds|sprites" />` synchronously promotes RAM-hot object URLs in `useLayoutEffect` (zero spinner flash), falls back to IndexedDB, then fetches with concurrency throttling.

## 4. Pitfalls & Gotchas

- **Dual Cover Persistence Rule**: Uploading a new image to S3 WITHOUT calling `updateNovelCoverInS3Catalog` and `invalidateCachedImageUrl` leaves stale URLs/blobs in `core-catalog.json.gz`, IndexedDB, and Service Worker caches.
- **Path Traversal Containment (`POST /api/save-image`)**: `server/s3StorageRoutes.ts` resolves and verifies target paths stay strictly inside the allowed local asset directory—never bypass `path.resolve` prefix checks.
- **Object URL Leaks**: Every eviction or overwrite in `MEMORY_BLOB_CACHE` (`CachedAsset.tsx`) MUST call `URL.revokeObjectURL(existing.objectUrl)`.
- **Cache Key Normalization**: `normalizeAssetCacheKey` strips `t`, `v`, and `assetVersion` query params so cache-busted fetches still coalesce in IndexedDB—which is why `forceFresh` / `refreshKey` must explicitly evict before fetching.
- **TypeScript Strict Buffer**: Under TS 5.8 + `@types/node` 22, explicitly type `let buffer: Buffer` when reassigning Buffers from image helpers or compression utilities.
