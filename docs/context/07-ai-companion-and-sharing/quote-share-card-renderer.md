# 07.1 — Quote Share Card Canvas Renderer

> **Parent Card**: [`docs/context/07-ai-companion-and-sharing.md`](../07-ai-companion-and-sharing.md)

## 1. Abstract

Documents the client-side HTML5 Canvas renderer (`src/lib/quoteImageGenerator.ts`) that composes high-resolution editorial quote cards across 5 social aspect ratios and 5 archival themes—including the crisp, softly blurred book-cover backdrop pipeline, CORS taint fallback, and integration with `server/quoteShareCardStore.ts` (`POST /api/share-quote-card`).

## 2. Design Patterns, Algorithms & Mechanisms

- **Multi-Platform & Editorial Theme Presets (`QUOTE_PLATFORMS`, `QUOTE_THEMES`)**:
  - 5 output canvases: Instagram Post (`1080×1350`, 4:5), Instagram Story (`1080×1920`, 9:16), X Post (`1600×900`, 16:9), Facebook Post (`1200×630`, 1.91:1), and Pinterest Pin (`1000×1500`, 2:3).
  - 5 curated editorial palettes: `archival-paper` (Archival Linen), `obsidian-ink` (Obsidian Ink), `gallery-white` (Gallery Folio), `sepia-parchment` (Warm Parchment), and `midnight-library` (Midnight Slate).
- **Recognizable Book-Cover Backdrop + Museum Scrim (`renderQuoteCardToCanvas`)**:
  - When `options.useCoverBackdrop && payload.coverImage` is active, loads the cover via `loadSafeCoverImage()` (cached in `coverImageCache`) and scales to fill (`* 1.04` bleed to hide edge blur falloff).
  - Applies a restrained `ctx.filter = "blur(6px) saturate(0.95)"` so the book cover artwork remains clearly recognizable rather than washed out into an indistinct smear.
  - Overlays a 3-stop vertical dark gradient scrim (`rgba(14,12,10,0.68)` → `0.58` → `rgba(12,10,8,0.78)`) and switches typography to a luminous alabaster palette (`#F7F2E8`) for strong contrast over diverse artwork.
- **CORS Taint Self-Healing**:
  - Immediately probes `ctx.getImageData(0, 0, 1, 1)` after drawing the cover image. If a cross-origin cover taints the canvas (which would later break `canvas.toBlob` / `toDataURL`), the `catch` block resets transform/filter and falls back cleanly to `drawEditorialBase()`.
- **Procedural Paper Grain Cache**:
  - Generates a reusable `128×128` offscreen noise tile (`cachedGrainCanvas`) once per session so theme switches and platform previews re-render instantaneously without reallocating pixel buffers.

## 3. End-to-End Data Path & Control Sequence

1. **Trigger**: Reader invokes Share Quote from a Stacked dialogue row (`StackedDialogueRow.tsx`), Stage dialogue nameplate bar (`src/App.tsx`), or saved Highlights panel → `handleOpenQuoteShare(QuoteSharePayload)`.
2. **Live Preview & Export**: Quote Share modal calls `renderQuoteCardToCanvas()` on preview canvas or offscreen export canvas using `Cormorant Garamond` serif quote typography and `Geist Variable` metadata accents.
3. **Permanent Share Link**: Posting the rendered PNG + metadata to `POST /api/share-quote-card` (`server/quoteShareCardStore.ts`) mints `/share/quote/:id` with absolute `og:image` tags pointing to `/share/quote/:id/image.png`.

## 4. Pitfalls & Gotchas

- **Keep Cover Backdrop Blur Restrained (`blur(6px)`)**: Increasing the canvas blur radius (e.g., `18px–28px`) destroys cover recognizability; rely on the vertical museum gradient scrim (`0.58–0.78` alpha) for text contrast instead of heavier blur.
- **Always Keep the `1.04` Bleed Scale**: With `ctx.filter = "blur(6px)"`, drawing at `1.0` scale leaks dark/transparent edge fringes around canvas borders.
- **Always Probe `getImageData` Before Committing Cover Mode**: Skipping the taint check leaves the preview looking fine while silently breaking PNG download and `POST /api/share-quote-card` upload.
- **Reset `ctx.filter` via `ctx.save()/ctx.restore()`**: Leaking `blur(...)` onto subsequent text draws blurs the quote typography across the entire card.
