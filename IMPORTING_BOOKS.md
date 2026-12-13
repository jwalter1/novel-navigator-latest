# Importing New Books Process

> For full import pipeline architecture, state machines, and API routes, see [`docs/context/06-book-import-and-queue.md`](./docs/context/06-book-import-and-queue.md).

Novel Navigator supports two book import workflows:
1. **Admin UI & Headless Pipeline (Primary)**: Use the in-app **Import Queue** modal (`src/components/ImportQueueModal.tsx`) backed by `server/bookImportPipeline.ts` (resumable staged jobs, single-book import, reimport, and headless batch processing) which writes directly to AWS S3 (`novel-data/*`, `covers/*`, `metadata/imported_catalog_manifest.json`) and Neon PostgreSQL (`imported_novels`, unified/semantic search tables).
2. **CLI / Skill-Assisted Import Scripts**: Project-local scripts under `skills/import_book/scripts/` and `skills/reimport_book/scripts/` (`npm run reimport:cli`) for scripted validation, voice matching, S3 offloading, structure checksums, and Neon search indexing.

---

## Core Architectural Patterns

1. **S3-Hosted Split Catalog & On-Demand Gzipped Novel Data**:
   - Static catalog bundles live in AWS S3 (`catalog-data/{core-catalog,thematic-backgrounds,auxiliary-catalog}.json.gz`) and are hydrated dynamically via `server/catalogStore.ts` (`/api/catalog/core`, `/api/catalog/themes`, `/api/catalog/auxiliary`). Files like `src/data/novels/metadata.ts`, `src/data/thematicBackgrounds.ts`, and `src/data/novelPageCounts.ts` are runtime-hydrated shells—do **not** hand-paste static book metadata into them.
   - Imported books are registered through `server/importedCatalogManifest.ts` (`GET /api/catalog/imported`, backed by Neon PostgreSQL with S3 fallback) and merged on the client via `mergeCatalogMetadata()`.
   - Novel chapter/character payloads live in AWS S3 (`novel-data/<book-id>/{characters,abridged,unabridged}.json.gz`), served transparently via `/data/novels/:novelId/:fileName` with LRU caching, ETag/304, and gzip passthrough. After CLI staging, run `sync_static_assets.ts --clean` to upload, verify HTTP `200` serving, and remove local copies.
2. **Direct ElevenLabs Voice Library Playback (Zero Custom Slot Consumption)**:
   - Public Voice Library voices (`POST /api/tts/elevenlabs/search-library`) synthesize directly via `POST /api/tts/elevenlabs` by `voice_id` without consuming custom account slots.
   - Every character in `characters.json.gz` should carry a real ElevenLabs `voiceId` (15+ alphanumeric chars), `voiceName`, and `voiceProvider: "ElevenLabs"`, backed by S3 `metadata/all_voice_assignments.json`.
3. **Reader Pacing, Intro Slides & Parallel Modern English**:
   - `prepareRuntimeChapters()` (`src/lib/progressChecksums.ts`) injects 1 intro slide per chapter (`totalDialogs = sum(scene.dialogue.length) + chapters.length`).
   - Visual Stage and Stacked readers automatically render parallel Modern English whenever `DialogueLine.modernText` is present (required for Shakespeare and early-modern verse plays).
4. **Cover-Only Import & On-Demand Thematic Backgrounds**:
   - Import generates the book's cover (`covers/<book-id>.jpg`, `600x900>` progressive JPEG) and thumbnail (`covers/thumbs/<book-id>.jpg`, `200x300>`), mapping initial scene `background` keys to the cover. Bespoke 16:9 S3 thematic background plates (`backgrounds/fallbacks/<book-id>/<key>.jpg`) are generated separately via `skills/generate_thematic_backgrounds/SKILL.md`.

---

## Source Priority & Adaptation Rules

- **Public-Domain Books & Plays**: Prioritize **Standard Ebooks EPUB** first (parsed semantically via `server/epubParser.ts`), **Project Gutenberg raw UTF-8 `.txt`** second (with `gutenberg.pglaf.org` mirror fallback via `server/importSourceFetcher.ts`), and **Wikisource / Internet Archive / HTML** third. Preserve verbatim prose/verse across Unabridged chapters without skipping paragraphs, songs, or epilogues.
- **Post-1930 Copyrighted Works**: Never quote or reproduce copyrighted prose verbatim. Author an original, transformative dramatized adaptation (`ADAPTATION_BOUNDS`: 6–24 chapters, default 18) with an explicit `Editorial Note:` as line 1 of both editions and a distinct condensed Abridged edition.
- **Content Safety**: Exclude works centered on sexual exploitation or abuse of minors from dramatized adaptation.

---

## Novel Data Schema Requirements (`novel-data/<book-id>/`)

1. **`characters.json.gz`** (`Record<string, Character>`): Keyed JSON object containing `'narrator'` plus every speaking character, `gender` (`'male'` | `'female'` or omitted), concise `description`/`personality` with age descriptors, and verified ElevenLabs `voiceId`/`voiceName`/`voiceProvider`.
2. **`unabridged.json.gz` & `abridged.json.gz`** (`Chapter[]`):
   - Top-level JSON arrays with sequential 1-indexed integer chapter `id`s.
   - **Numeral-free thematic titles** on all chapters and scenes (no digits `0–9`, `"Chapter One"`, `"Act I"`, Roman numerals, or generic placeholders like `"Opening Passage"`).
   - Every scene has a unique `id`, `backgroundDescription`, `precedence`, a valid `background` key, valid `characterId`s, and bounded dialogue length (`server/importHarness.ts` pre-repair sanitizer enforces structural invariants).
   - **Canonical Metadata**: Assign genres strictly from the audited 25-genre taxonomy; record `translatedBy` for translated works; preserve/resolve `wikidataId`, `openLibraryWorkId`, and `wikipediaUrl` via `server/workAuthorityResolver.ts`.

---

## CLI Workflow (`skills/import_book/scripts/`)

Ensure the local server (`http://127.0.0.1:3000`) is running with live AWS S3, ElevenLabs, and Neon PostgreSQL (`DATABASE_URL`) credentials configured:

```bash
# 1. Preflight check & inspect next queued books
npx tsx skills/import_book/scripts/check_import_prereqs.ts
npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15

# 2. Match ElevenLabs voices & update structure checksums
npx tsx skills/import_book/scripts/assign_voices.ts <book-id>
npx tsx skills/import_book/scripts/update_structure_hashes.ts <book-id>

# 3. Validate, offload gzipped assets + covers to S3, and index into Neon search
npx tsx skills/import_book/scripts/validate_book.ts <book-id>
npx tsx skills/import_book/scripts/sync_static_assets.ts --clean
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>

# 4. Run full type-check, offline Vitest suite, and code index refresh
npm run check
npm run build
```

For reimporting an existing title while preserving covers, sprites, and voice assignments, use the reimport CLI (`npm run reimport:cli -- queue --limit 20`, `prepare <book-id>`, `finalize <book-id>`) or the Admin Reimport Queue UI.
