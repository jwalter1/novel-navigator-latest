# 06.2 — External Source Fetcher, SSRF Validation & 4-Pass Chapter Splitter

> **Parent Card**: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents `server/importSourceFetcher.ts` (extracted from `server/bookImportPipeline.ts` and re-exported for backwards compatibility), which centralizes SSRF-hardened external public-domain book fetching, Standard Ebooks download interstitials, Project Gutenberg mirror fallback, HTML/Gutenberg text extraction, and deterministic 4-pass chapter splitting, verified offline by `tests/importSourceFetcher.test.ts`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Comprehensive IPv4/IPv6 Network Validation (`isPrivateOrBlockedIp`, `assertSafePublicUrl`)**:
  - Rejects non-HTTP(S) schemes, embedded URL credentials (`user:pass@`), local/internal/metadata hostnames (`.localhost`, `.local`, `.internal`, `.home.arpa`, `metadata.google.internal`), and DNS resolutions returning restricted addresses.
  - Strips IPv6 square brackets (`[::1]` → `::1`) and zone IDs before `net.isIP()` checks, and expands IPv6 addresses into 8 numeric hextets so dotted-quad (`::ffff:127.0.0.1`), WHATWG hex-normalized IPv4-mapped (`::ffff:7f00:1`, `::ffff:a9fe:a9fe`), NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`), ULA (`fc00::/7`), full link-local (`fe80::/10`), and multicast (`ff00::/8`) addresses are blocked deterministically.
- **Redirect-Safe Bounded Fetch (`fetchSafePublicBookBuffer`)**:
  - Uses `redirect: "manual"` with a 25s abort timeout and re-validates every redirect hop through `assertSafePublicUrl()` up to `maxRedirects` (default 3) while capping payloads at `MAX_SOURCE_BYTES` (6 MB).
  - Follows Standard Ebooks `<meta http-equiv="refresh" content="0; url=...?download-token=..." />` HTML interstitials before `.epub` binary downloads.
  - Automatically falls back to `gutenberg.pglaf.org` (`resolveGutenbergMirrorFallbackUrl`) when `gutenberg.org` returns HTTP `5xx` or network/timeout errors.
- **Deterministic 4-Pass Chapter Splitter (`splitBookTextIntoChaptersWithMeta`)**:
  - Pass 1: Explicit headings (`CHAPTER`/`BOOK`/`PART`/`ACT`/`CANTO`/`LETTER`/`STAVE`/`SECTION`) with optional subtitle lines.
  - Pass 2: Standalone uppercase Roman numerals (`I`, `II`, `IV — East Egg`) validated via `parseStrictRomanNumeral()` + `isPlausibleSequentialNumbering()`.
  - Pass 3: Standalone sequential Arabic digits (`1`, `2. Title`) surrounded by blank lines.
  - Pass 4: Synthetic 24,000-character paragraph chunking (`usedSyntheticChunking: true`) with numeral-free literary movement titles (`cleanNumeralFreeHeading`).

## 3. End-to-End Data Path & Control Sequence

1. **Interactive or Managed Fetch**: `GET /api/import/fetch` (`server/importStepRoutes.ts`) or `server/bookImportPipeline.ts` calls `fetchSafePublicBookBuffer(url)`.
2. **Per-Hop Validation**: Each hop validates scheme/host/DNS via `assertSafePublicUrl`, enforces the 6 MB cap, follows HTTP redirects or Standard Ebooks meta-refresh interstitials, and falls back to `gutenberg.pglaf.org` on Gutenberg 5xx/timeouts.
3. **Cleaning & Splitting**: HTML is stripped of `<script>`/`<style>`/`<head>` and EPUB3 `noteref` links (`htmlToPlainText`), Gutenberg banners are removed (`stripGutenbergBoilerplate`), header hints are extracted (`extractGutenbergHeaderHints`), and prose is segmented into `RawSplitChapter[]` (`splitBookTextIntoChaptersWithMeta`).

## 4. Pitfalls & Gotchas

- **Node `URL.hostname` Keeps IPv6 Brackets**: `new URL("http://[::1]/").hostname` returns `"[::1]"` and normalizes `::ffff:127.0.0.1` to `"[::ffff:7f00:1]"`—never call `net.isIP(parsed.hostname)` without stripping brackets and decoding hex IPv4-mapped hextets.
- **Never Call Raw `fetch()` on Untrusted Book URLs**: Always route external book downloads through `fetchSafePublicBookBuffer` (enforced for `server/importStepRoutes.ts` in `tests/architectureInvariants.test.ts`).
- **Keep `fetchImpl` & `lookup` Optional for Offline Tests**: Preserving optional `SafePublicFetchOptions` keeps `tests/importSourceFetcher.test.ts` 100% offline with zero DNS or network calls.
