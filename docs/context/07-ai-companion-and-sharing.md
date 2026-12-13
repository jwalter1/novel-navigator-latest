# 07 — AI Companion, Discovery & Quote Sharing

## 1. Abstract

Covers reader-facing literary intelligence and social sharing features: spoiler-aware Reader Chat, Literary Companion passage analysis, Vocabulary Builder curation/enrichment, Popular Highlights discovery & admin curation, Author Bibliography discovery, and OpenGraph-enabled Quote Share Cards (`/share/quote/:id`).

## 2. Design Patterns, Algorithms & Mechanisms

- **Spoiler-Bounded Prompt Context & Shared Retry (`server/readerAiRoutes.ts`, `server/geminiRouteUtils.ts`)**: `POST /api/chat`, `POST /api/companion`, `POST /api/distill-visual-prompt`, `POST /api/vocabulary/curate`, `POST /api/related-books/discover`, `POST /api/highlights/discover-popular`, and `POST /api/import-queue/author-works` live in `server/readerAiRoutes.ts`. Reader chat/companion receive the current chapter/scene/passage position so Gemini avoids spoilers, while `withGeminiRetry` + `formatGeminiRouteError` (`server/geminiRouteUtils.ts`) fail fast on non-retryable billing/key errors (`400`/`402`/`403`/`404`/spend-cap) and retry transient upstream failures with exponential backoff.
- **Automatic SDK Cost & Grounding Proxy (`server/apiCostTracker.ts`)**: All Gemini calls go through `instrumentGenAI(ai)`, which transparently captures token counts, thinking tokens, cached tokens, and Google Search grounding surcharges (`$0.035/call`) via `AsyncLocalStorage` route tagging.
- **Server-Rendered Social Share Cards (`server/quoteShareCardStore.ts`)**:
  - `POST /api/share-quote-card` stores quote metadata + rendered PNG card image and returns a permanent shareable ID.
  - `GET /share/quote/:id` serves HTML with OpenGraph (`og:image`, `og:title`, `og:description`) and Twitter Card meta tags pointing to `GET /share/quote/:id/image.png` so social crawlers render rich previews without running client JS.
- **Hybrid Curated + AI Popular Highlights (`server/popularHighlights.ts`)**: Persists validated book quotes as S3 JSON (`novels/<novelId>/popular_highlights.json`, NOT PostgreSQL) backed by a 60-second in-memory TTL cache (`GET /api/novels/:novelId/popular-highlights`), supporting AI web-grounded discovery (`POST /api/admin/novels/:novelId/popular-highlights/discover`) and in-text generation (`POST /api/admin/novels/:novelId/popular-highlights/generate`) matched against live passage coordinates.

## 3. End-to-End Data Path & Control Sequence

1. **Reader Chat & Companion**:
   - Reader opens Companion or Chat panel → `POST /api/companion` or `POST /api/chat` (guarded by `enforceApiQuota("ai")`) → Gemini generates literary response → chat threads persist via `GET/PUT/DELETE /api/user/chats` (`server/userAndBookDataRoutes.ts`).
2. **Vocabulary Builder**:
   - Reader selects a word or curates book vocabulary → `POST /api/vocabulary/curate` (quota-guarded `"ai"`) → Gemini defines/enriches word in literary context → saved per user/book via `GET/PUT/DELETE /api/user/vocabulary/:novelId`.
3. **Author Works & Related Book Discovery**:
   - Title Page or Import Queue calls `POST /api/import-queue/author-works` (tagged with `source: "title-page" | "import-queue"` for cost attribution) or `POST /api/related-books/discover` (quota-guarded `"ai"`).
4. **Popular Highlights**:
   - Reader fetches `GET /api/novels/:novelId/popular-highlights` to view community/classic quotes; Admin curates via `POST/PATCH/DELETE /api/admin/novels/:novelId/popular-highlights` or discovery route `POST /api/highlights/discover-popular`.
5. **Quote Share Cards**:
   - Reader taps Share Quote → client renders/posts quote card to `POST /api/share-quote-card` → shares `/share/quote/:id` URL → crawlers fetch OG HTML + `/share/quote/:id/image.png`, human visitors redirect/open into the app.

### Tier-2 Submodule Design Cards
- [`docs/context/07-ai-companion-and-sharing/quote-share-card-renderer.md`](./07-ai-companion-and-sharing/quote-share-card-renderer.md) — HTML5 Canvas presets, editorial palettes, restrained `blur(6px)` cover backdrop + gradient scrim, and CORS taint fallback.

## 4. Pitfalls & Gotchas

- **Cost Attribution Source Tagging**: `POST /api/import-queue/author-works` inspects `body.source` (`"title-page"` vs `"import-queue"`) in `inferContextFromRequest()` (`server/apiCostTracker.ts`)—always pass `source` from callers so cost reports attribute spend accurately.
- **Quota Enforcement Coverage**: Every public reader-facing AI endpoint (`/api/chat`, `/api/companion`, `/api/vocabulary/curate`, `/api/related-books/discover`, `/api/highlights/discover-popular`, `/api/import-queue/author-works`) MUST stay listed in `server.ts`'s `enforceApiQuota("ai")` mounts BEFORE handler registration.
- **OG Crawler Absolute URLs**: `GET /share/quote/:id` must emit absolute `og:image` URLs (`https://.../share/quote/:id/image.png`) and valid PNG bytes; relative URLs break link unfurling on iMessage/Slack/X.
- **No Unbounded Chat Payloads**: Trim/summarize long conversation histories before sending to `POST /api/chat` to control output/thinking token spend.
