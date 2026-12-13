# 02 — Unified & Semantic Search

## 1. Abstract

Covers full-library discovery across characters, chapters, scenes, and dialogue passages using PostgreSQL full-text search (FTS) blended with pgvector semantic embeddings and Gemini query expansion, plus cross-book "Related Novels" recommendations. Managed by `server/searchAndCostRoutes.ts`, `src/db/librarySearch.ts`, `src/db/semanticSearch.ts`, and `src/components/LibrarySearchModal.tsx`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Hybrid Lexical + Semantic Retrieval (`src/db/librarySearch.ts`)**: Combines PostgreSQL `tsvector`/`tsquery` exact ranking (`book_passages`, `book_sections`, `book_characters`) with pgvector cosine similarity (`gemini-embedding-2`) and `gemini-3.1-flash-lite` literary query expansion (`expandLiteraryQuery`), labeling results as `exact`, `hybrid`, `semantic`, or `expanded`.
- **1:1 Runtime Coordinate Parity**: `prepareRuntimeChaptersForIndex()` in `src/db/librarySearch.ts` mirrors `injectChapterIntros` (`src/lib/progressChecksums.ts`) and `paginateChapters` (`src/services/paginationService.ts`) so indexed `(chapterIndex, sceneIndex, dialogueIndex)` coordinates jump directly to the live reader passage.
- **Server-Side LRU Response Cache**: `server/searchAndCostRoutes.ts` caches `GET /api/library-search` responses in a bounded Map (`SEARCH_CACHE_MAX = 150`, TTL 10m) and invalidates the cache on reindex (`POST /api/admin/search-index/reindex`).
- **Resilient Connection & Retry Pooling (`src/db/index.ts`)**: Uses `queryWithRetry`, `connectWithRetry`, and `withSinglePooledClient` to absorb Neon serverless cold starts (`POST /api/library-search/warm` pre-warms the pool).
- **Capped Count Queries**: Caps total match counts at `MAX_COUNT_CAP = 2500` (`totalCapped: true`) to prevent slow full-table scans on common stopwords.

## 3. End-to-End Data Path & Control Sequence

1. **Pool Warmup**: Opening search triggers `POST /api/library-search/warm` → wakes Neon PostgreSQL connection pool before the user finishes typing.
2. **Search Request**: `LibrarySearchModal` / Landing header search calls `GET /api/library-search?q=...&mode=hybrid|keyword&scope=all|characters|chapters|scenes|text&novelId=...&limit=...&offset=...`.
3. **Query Execution (`server/searchAndCostRoutes.ts` → `src/db/librarySearch.ts`)**:
   - Checks in-memory search LRU cache; on miss, runs scoped SQL FTS queries + optional spell-correction (`didYouMean` / `autoCorrectedFrom`).
   - In `hybrid` mode with Gemini configured, runs `embedSearchQuery` + `expandLiteraryQuery` in parallel and blends semantic candidates with lexical matches.
4. **Navigation Jump**: Selecting a match passes `(novelId, chapterIndex, sceneIndex, dialogueIndex)` to `src/App.tsx`, which opens the target book/version and scrolls directly to the passage.
5. **Related Novels**: `GET /api/related-novels/:novelId` computes/returns cached similar books via book-profile vectors; `POST /api/related-novels/:novelId/regenerate` (quota-guarded) recomputes them.
6. **Admin Indexing & Backfill**: `GET /api/admin/search-index/status`, `POST /api/admin/search-index/reindex`, and `POST /api/admin/search-index/embed` manage background indexing and pgvector embedding backfills.

## 4. Pitfalls & Gotchas

- **Coordinate Drift Breaks Jump-to-Passage**: Any change to chapter intro injection or pagination word-chunking (`maxWords = 100`) MUST be mirrored in `prepareRuntimeChaptersForIndex()` (`src/db/librarySearch.ts`), followed by a catalog reindex.
- **Neon Cold-Start Timeouts**: Always use `queryWithRetry` / `withSqlConnectionRetry` instead of raw `pool.query`, and keep `/api/library-search/warm` fire-and-forget on modal open.
- **Deferred HNSW Index Awareness**: When bulk-embedding passages (`POST /api/admin/search-index/embed`), HNSW index creation may be deferred (`isEmbeddingHnswDeferred`); check status before assuming vector scans are indexed.
- **Mobile Search Dismissal**: iPhone/mobile search overlays must remain trivially dismissible (tap outside or close button) without trapping scroll focus.
- **Search Cache Invalidation**: Any route that modifies indexed books must clear `searchResponseCache` so deleted/reimported passages do not linger in search results for 10 minutes.
