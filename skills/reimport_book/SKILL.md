---
name: reimport-book
description: >
  End-to-end project skill for cleanly reimporting an existing book in the
  Visual Novel Books library while preserving valuable existing assets by
  default: cover art, thumbnails, bespoke S3 thematic background plates,
  character sprites (via preserved characterIds), curated ElevenLabs voice
  assignments, and verified catalog metadata/premises/scores—while rebuilding
  chapter/scene/dialogue structure, merging/enriching characters when needed,
  recalculating dialog counts & structure hashes in the S3 catalog, selectively
  clearing stale scene overrides & cached TTS audio, and re-indexing Neon
  PostgreSQL unified search & semantic embeddings.
---

# Project Skill: Reimporting a Book (Asset-Preserving Workflow)

Use this skill whenever reimporting an **existing** book in the Visual Novel Books library (from the Reimport Queue or on user request) to fix broken structure, truncated text, unchunked scenes, missing speakers, identical abridged editions, legacy formatting, or missing Shakespeare `modernText`—**without needlessly discarding good covers, thematic background plates, character sprites, curated metadata, or ElevenLabs voice assignments**.

> **When to use `reimport-book` vs. `import-book`**:
> - Use **`reimport-book`** whenever `<book-id>` already exists in the live S3 catalog (`catalog-data/core-catalog.json.gz`).
> - Use **`import-book`** for brand-new titles not yet in the library. All core harness stages (`SHARED_HARNESS_STAGE_ORDER`: `metadata → characters → unabridged → abridged → validate → cover → sprites → voices → review → publish`), canonical source priority (`PUBLIC_DOMAIN_SOURCE_PRIORITY`: **Standard Ebooks EPUB first** → Project Gutenberg raw `.txt` → Wikisource → Internet Archive → HTML/Web), validators, cover QA, sprite generation, and voice matching live in ONE shared core (`server/importHarness.ts`, re-exported by `server/reimportHarness.ts`) so any fix or feature added to the Import Harness is automatically inherited by the Reimport Harness.

--------------------------------------------------------------------------------

## Preservation vs. Replacement Matrix (Core Policy)

Always run `audit_existing_book.ts <book-id>` first and apply this exact decision matrix:

| Asset / Data Layer | Default Action | When to Regenerate / Clear / Merge Instead |
|---|---|---|
| **Cover Art & Thumbnail** (`covers/<id>.jpg`, `covers/thumbs/<id>.jpg`) | **KEEP** | Only regenerate (1 `generate_image` call, `3:4`) if cover/thumbnail is missing, corrupted, has misspelled typography, or the user explicitly requests new cover art. |
| **Thematic Background Plates** (`backgrounds/fallbacks/<id>/*.jpg` & `novelThemes[<id>]` in S3 `catalog-data/thematic-backgrounds.json.gz`) | **KEEP & REUSE KEYS** | Pass the existing bespoke theme keys from `audit_existing_book.ts` into the reimport scene-parsing step so newly built scenes reuse those exact `scene.background` keys instead of orphaning existing S3 plates. Map any brand-new keys to `"/images/covers/<id>.jpg"`. |
| **Character Sprites** (`novels/<id>/sprites/<charId>.jpg`) | **KEEP existing at $0; GENERATE missing Principal Figures only** | Sprites are keyed by `characterId`. Preserve existing canonical `characterId`s so every existing S3 sprite is skipped at `$0` during the shared `sprites` stage (`selectSpriteTargetCharacterIds`, **`principalOnly: true`**, capped at `MAX_SPRITES_PER_BOOK = 15`), while only newly discovered or previously sprite-less **Principal Figures (`isMain: true`)** automatically receive 3:4 portraits (`gemini-3.1-flash-lite-image`, `600×800>` progressive JPEG) merged with `novelId` into `novels/<id>/assignments.json` after selective cleanup (supporting figures and `'narrator'` are skipped). Only prune orphaned sprites (`--prune-orphan-sprites`) if duplicate/hallucinated character IDs (or `'narrator'`) were intentionally removed; pruning deletes `.jpg`, `.json`, `_history.json`, and removes the binding from `assignments.json`. |
| **Scene / Page Custom Overrides** (`novels/<id>/backgrounds/*`, scene/page keys in `novels/<id>/assignments.json`) | **CLEAR** (while keeping `sprites` & `voices` inside `assignments.json`) | Always clear when chapter/scene boundaries or line counts change so old scene art does not attach to the wrong scene. Pass `--keep-scene-backgrounds` **only** if scene IDs and chapter boundaries did not change. |
| **Cached TTS Audio** (`novels/<id>/audio/*`) | **CLEAR** | Always clear when dialogue text or speaker attribution changes so stale audio is never served or left orphaned. Pass `--keep-audio` **only** for metadata-only/structural-only fixes where spoken text & voices are untouched. |
| **Catalog Metadata & Scores** (`NOVELS_METADATA`, `NOVEL_SHORT_OVERVIEWS`, `GREATEST_BOOKS_SCORES`, `GREATEST_AUTHORS_SCORES` in S3 `core-catalog.json.gz`) | **KEEP curated fields; RECALCULATE computed fields** | Keep `title`, `author`, `year`, `genre`, `description`, `stylePrompt`, `accentColor`, `homepage`, `goodreadsRating`, `goodreadsUrl`, `originalPageLength` (for adapted books; backfill via free Wikidata/Wikipedia/Open Library pass with Google Search–grounded fallback `lookupOriginalPageLengthWithGrounding` if missing, and use `computeAdaptationLengthPlan(originalPageLength)` to size reimported adaptations to **~50% of the original print page length**), curated premise, and scores unless malformed/non-taxonomy/missing. **Always recalculate** `abridgedEstimate`, `unabridgedEstimate`, `novelPageCounts[<id>]` (`abridged`, `unabridged`, `total`, `abridgedBookPages`, `unabridgedBookPages`), and `abridgedHash` / `unabridgedHash`. |
| **Character Cast & ElevenLabs Voices** (`characters.json.gz` & S3 `metadata/all_voice_assignments.json`) | **KEEP IDs & valid voices; MERGE & ENRICH** | Keep every valid canonical `characterId`, valid ElevenLabs `voiceId` (`15+` alphanumeric chars), `voiceName`, and `voiceProvider: "ElevenLabs"`. **Merge in** newly discovered speaking characters (e.g., from previously truncated text), **enrich** sparse profiles missing `personality`, `relationships`, `significance`, or `visualDescription`, **remove** duplicate/hallucinated/non-speaking junk entries, and run `assign_voices.ts` only to fill missing/legacy voice slots (never overwriting valid ElevenLabs assignments). |
| **Neon PostgreSQL Search & Embeddings** (`indexed_books`, `book_sections`, `book_passages`, `book_characters`, `search_vocabulary`) | **RE-INDEX ALWAYS** | Always re-run `skills/import_book/scripts/index_book_search.ts <book-id>` after syncing the new novel JSON to S3 so full-text search, character profiles, spelling vocabulary, passage embeddings, and related-book recommendations reflect the reimported text. |

--------------------------------------------------------------------------------

## 0. Mandatory Preflight Gate & Reimport Queue Selection

> **HARD REQUIREMENT — LIVE S3 + ELEVENLABS REQUIRED**: Never run offline reimports. The local dev server (`http://127.0.0.1:3000`) must be running with live AWS S3 (`s3Configured: true`) and live ElevenLabs credentials.

1. Run the preflight gate:
   ```bash
   npx tsx skills/import_book/scripts/check_import_prereqs.ts
   ```
2. If the user asks to reimport the next book from the Reimport Queue (without naming one), inspect the live prioritized queue:
   ```bash
   npx tsx skills/reimport_book/scripts/audit_existing_book.ts --queue
   ```

--------------------------------------------------------------------------------

## 1. Audit & Snapshot the Existing Book (Before Touching Any Files)

Run the preservation audit script and save a local snapshot to `/tmp/`:

```bash
npx tsx skills/reimport_book/scripts/audit_existing_book.ts <book-id> --save-snapshot /tmp/reimport-snapshot-<book-id>.json
```

Review the audit output before writing parsing/generation code:
- **Cover & Thumbnail status**: Confirm whether `covers/<book-id>.jpg` and `covers/thumbs/<book-id>.jpg` already exist in S3. If both exist and look good, **do not regenerate the cover**.
- **Bespoke S3 Thematic Plates**: Note the exact list of existing `scene.background` keys backed by real S3 plates (`backgrounds/fallbacks/<book-id>/<key>.jpg`). You **must** pass these exact keys into Step 2 so the reimported scenes reuse them!
- **Character Roster, Sprites & Voice Quality**:
  - Note every existing `characterId` that already has a sprite in S3 (`novels/<book-id>/sprites/<charId>.jpg`) and/or a valid ElevenLabs `voiceId` (`15+` alphanumeric chars).
  - Note characters with missing profile fields (`personality`, `relationships`, `significance`, `visualDescription`) or invalid/legacy voices so Step 3 enriches and repairs them.
- **Metadata & Curated Premise**: Note whether `genre` conforms to the 25-genre taxonomy, `hideChapterNumbering: true` is set, and `stylePrompt` / `shortOverview` are healthy.
- **Stale S3 Assets**: Note counts of existing `novels/<book-id>/backgrounds/*`, `novels/<book-id>/audio/*`, and `novels/<book-id>/assignments.json` so you know what Step 5 will selectively clean.

--------------------------------------------------------------------------------

## 2. Rebuild Novel Text (`data/novels/<book-id>/`) Using Preserved IDs & Theme Keys

Follow the same source acquisition and structural quality rules in `skills/import_book/SKILL.md` Sections 1–2.5 (**Standard Ebooks EPUB first** via `server/epubParser.ts` → Project Gutenberg raw `.txt` second → Wikisource / Internet Archive / `.html` fallback; verbatim 100% prose in Unabridged; genuinely distinct condensed Abridged highlights edition; `<= 20` dialogue lines per scene; numeral-free concrete chapter & scene titles; mandatory `modernText` on every line for Shakespeare/verse plays; strict copyright boundaries for post-1930 works), **with two mandatory reimport constraints**:

1. **Bind Dialogue Attribution to Preserved `characterId`s**:
   - Feed the preserved `characters` roster (IDs, names, aliases) from `/tmp/reimport-snapshot-<book-id>.json` into your text parser / speaker attribution step.
   - Attribute dialogue to the **exact existing `characterId`s** whenever a character already exists (e.g., keep `mr_darcy` rather than renaming to `darcy`, or `snowball` rather than `pig_snowball`) so existing character sprites in S3 (`novels/<book-id>/sprites/<charId>.jpg`) and ElevenLabs voice assignments stay connected automatically.
   - Introduce new snake_case `characterId`s **only** for genuinely new speaking characters that were missing from the previous import (e.g., when fixing a truncated edition or missing speaker attribution).
2. **Reuse Existing Bespoke Thematic Background Keys**:
   - Feed the `bespokeThemeKeys` list from `/tmp/reimport-snapshot-<book-id>.json` into your scene-building step and assign each scene's `background` to the best-matching existing key whenever the setting fits.
   - Only introduce a new snake_case `scene.background` key for a genuinely distinct setting that none of the existing bespoke plates cover. (New keys are automatically wired to `"/images/covers/<book-id>.jpg"` in Step 5 so `generate-thematic-backgrounds` can backfill them later.)

Stage the rebuilt files locally in `data/novels/<book-id>/`:
- `data/novels/<book-id>/characters.json`
- `data/novels/<book-id>/unabridged.json`
- `data/novels/<book-id>/abridged.json`

--------------------------------------------------------------------------------

## 3. Merge & Enrich `characters.json` + Repair Missing Voices Only

1. **Merge Existing + Newly Discovered Characters**:
   - Start from the preserved characters in `/tmp/reimport-snapshot-<book-id>.json`.
   - Keep `voiceId`, `voiceName`, and `voiceProvider: "ElevenLabs"` intact for every character whose existing `voiceId` is a valid ElevenLabs ID (`15+` alphanumeric chars).
   - Keep `id` identical for every character that has an existing sprite or valid voice.
   - Enrich any sparse profiles so every character has high-quality `name`, `color`, `gender` (`'male'` or `'female'`, or omitted—never `'neutral'`), `description`, `personality`, `relationships`, `significance`, `visualDescription`, and `isMain`.
   - Add newly discovered speaking characters, and drop only genuinely duplicate/hallucinated/unreferenced junk IDs (double-checking whether any dropped ID had an S3 sprite).
2. **Assign Voices Only to Missing or Invalid Slots**:
   - Run `assign_voices.ts`, which preserves all valid existing ElevenLabs `voiceId`s and fills only unassigned/legacy characters (and syncs `metadata/all_voice_assignments.json` in S3 without consuming custom voice slots):
     ```bash
     npx tsx skills/import_book/scripts/assign_voices.ts <book-id>
     ```
3. **Compress All Three Novel JSON Files**:
   ```bash
   gzip -9 -f data/novels/<book-id>/characters.json data/novels/<book-id>/unabridged.json data/novels/<book-id>/abridged.json
   ```

--------------------------------------------------------------------------------

## 4. Cover Art Check (Skip Unless Missing or Explicitly Requested)

- **If `audit_existing_book.ts` confirmed valid cover + thumbnail in S3**: **Skip cover generation completely** (0 `generate_image` calls!).
- **Only if cover or thumbnail is missing, broken, or explicitly requested to be replaced**:
  - Generate 1 cover (`AspectRatio: "3:4"`) following `skills/import_book/SKILL.md` Section 3, stage `static-media/images/covers/<book-id>.jpg` (`600x900>`) and `static-media/images/covers/thumbs/<book-id>.jpg` (`200x300>`), inspect with `view_file`, and remove the temp file from `src/assets/images/`.

--------------------------------------------------------------------------------

## 5. Validate, Sync to S3 (`--force --clean`), Update S3 Catalog & Selectively Clean Stale Assets

1. **Validate Structural Integrity**:
   Verify every rule (max 20 lines/scene, numeral-free titles, valid character references, valid ElevenLabs voices, `modernText` if applicable, distinct abridged vs. unabridged) before uploading:
   ```bash
   npx tsx skills/import_book/scripts/validate_book.ts <book-id>
   ```
   *(Note: Since catalog metadata & themes are S3-hosted, ensure any metadata/theme repairs are applied in Step 5.3 below and re-check if needed.)*

2. **Upload Rebuilt Novel Datasets (and New Cover Only If Staged) to S3 with `--force --clean`**:
   **CRITICAL**: Always pass `--force` on reimports so `sync_static_assets.ts` overwrites existing `novel-data/<book-id>/*.json.gz` objects in S3 even if a file happens to have an identical byte size, and busts the server's in-memory `novel-data` LRU cache immediately:
   ```bash
   npx tsx skills/import_book/scripts/sync_static_assets.ts --scope novels --force --clean
   # If you also regenerated the cover:
   # npx tsx skills/import_book/scripts/sync_static_assets.ts --scope covers --force --clean
   ```

3. **Update S3 Catalog Bundles (`core-catalog.json.gz` & `thematic-backgrounds.json.gz`) + Selectively Clean Stale Assets**:
   Run `finalize_reimport.ts` to:
   - Compute exact canonical dialog counts (`sum(scene.dialogue.length) + chapters.length`), book page counts (`words / 250`), reading-time estimates (`abridgedEstimate`, `unabridgedEstimate`), and structure checksums (`abridgedHash`, `unabridgedHash`) so client reading-progress caches auto-invalidate cleanly.
   - Preserve all existing curated metadata, premise, scores, and **all existing bespoke S3 thematic background plates**, while adding any newly used `scene.background` keys mapped to `"/images/covers/<book-id>.jpg"`.
   - Selectively clear stale `novels/<book-id>/audio/*`, stale `novels/<book-id>/backgrounds/*`, and stale scene/page keys in `novels/<book-id>/assignments.json`—**strictly preserving** `covers/<book-id>.*`, `covers/thumbs/<book-id>.*`, `backgrounds/fallbacks/<book-id>/*`, `novels/<book-id>/sprites/*`, and `sprites`/`voices` inside `assignments.json`.
   - Mark `<book-id>` completed in S3 `metadata/reimport_queue.json`.

   ```bash
   npx tsx skills/reimport_book/scripts/finalize_reimport.ts <book-id>
   ```
   Optional flags:
   - `--keep-audio` — keep `novels/<book-id>/audio/*` (only when dialogue text & voices did not change)
   - `--keep-scene-backgrounds` — keep `novels/<book-id>/backgrounds/*` and scene entries in `assignments.json` (only when scene IDs & boundaries did not change)
   - `--prune-orphan-sprites` — delete S3 sprite files ONLY for `characterId`s that no longer exist in the new `characters.json`
   - `--metadata-patch /tmp/meta-patch.json` — merge explicit repairs (e.g., fixed `genre`, `stylePrompt`, `hideChapterNumbering: true`) onto the preserved metadata record
   - `--short-overview "..."` — replace the curated premise only if the existing one was boilerplate/broken
   - `--no-mark-done` — do not mark the book completed in `metadata/reimport_queue.json` yet

--------------------------------------------------------------------------------

## 6. Re-Index Neon PostgreSQL Unified Search & Semantic Embeddings

Always re-index after S3 sync & catalog update so chapters, scenes, full text (`text` + `modernText`), character profiles, spelling vocabulary, passage embeddings, and two-part book recommendation vectors match the reimported edition:

```bash
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>
```

--------------------------------------------------------------------------------

## 7. Final Verification & Cleanup

1. Remove temporary snapshot files (`rm -f /tmp/reimport-snapshot-<book-id>.json`).
2. Re-run `audit_existing_book.ts <book-id>` to verify:
   - Cover & thumbnail preserved (`200`)
   - Bespoke S3 thematic plates preserved & actively referenced by the new scenes
   - Character sprites preserved & matched to active `characterId`s
   - Valid ElevenLabs voices on 100% of characters
   - Updated dialog counts, book pages, and fresh `abridgedHash`/`unabridgedHash` live in `/api/catalog/core`
3. Spot-check live HTTP endpoints:
   - `GET http://127.0.0.1:3000/data/novels/<book-id>/characters.json` → `200`
   - `GET http://127.0.0.1:3000/data/novels/<book-id>/unabridged.json` → `200`
   - `GET http://127.0.0.1:3000/data/novels/<book-id>/abridged.json` → `200`
4. If any code files were modified during the session, co-execute `compile_applet` and `lint_applet` together.

--------------------------------------------------------------------------------

## Learnings & Gotchas Log

- **S3-Hosted Catalog Bundles (No Local Static TS Edits Needed)**: All catalog metadata (`novelsMetadata`, `novelPageCounts`, `novelShortOverviews`, scores) and thematic background maps (`novelThemes`) are served from S3 (`catalog-data/core-catalog.json.gz`, `catalog-data/thematic-backgrounds.json.gz`, `catalog-data/auxiliary-catalog.json.gz`). Always update them via `finalize_reimport.ts` (`/internal/reimport/update-catalog`), not by editing empty hydration stubs in `src/data/`.
- **Why `--force` Matters on Reimport Sync**: `sync_static_assets.ts` skips S3 uploads when local byte size matches S3 size unless `--force` is passed. Always pass `--force` when overwriting an existing book's `.json.gz` files, which also automatically invalidates the server's in-memory `novel-data/<book-id>/` LRU cache.
- **Avoid Orphaning Bespoke Thematic Plates**: The biggest hidden cost of naive reimports is inventing brand-new `scene.background` keys (e.g., `stormy_moor` instead of existing `yorkshire_moor`), which leaves expensive existing S3 plates unused while every scene falls back to the cover image. Feeding `bespokeThemeKeys` from `audit_existing_book.ts` into scene parsing prevents this completely.
- **Avoid Orphaning Character Sprites**: Character portraits live at `novels/<book-id>/sprites/<characterId>.jpg`. Renaming `characterId`s breaks every existing portrait silently. Always preserve canonical `characterId`s from the audit snapshot and only prune truly removed duplicate/junk IDs with `--prune-orphan-sprites`.
- **Preserve `sprites` and `voices` Inside `assignments.json`**: Never blindly delete `novels/<book-id>/` wholesale when reimporting. `/internal/reimport/clean-stale-assets` specifically clears `audio/`, `backgrounds/`, and scene/page keys inside `assignments.json` while keeping `sprites/` and `voices` intact. In the web Reimport Harness, newly generated sprites are promoted and merged into `assignments.json` *after* selective cleanup so existing and newly generated sprites coexist cleanly.
- **Single-Source-of-Truth Harness Synchronization**: Never duplicate stage logic, source-priority rules (`PUBLIC_DOMAIN_SOURCE_PRIORITY`), validators, cover QA, sprite generation, or voice casting inside `server/reimportHarness.ts`. Keep all shared core primitives in `server/importHarness.ts` and re-export them from `server/reimportHarness.ts` so every Import Harness correction is automatically pushed to the Reimport Harness.
- **Prefer Standard Ebooks EPUB on Public-Domain Reimports**: Even if the original book was imported from a Project Gutenberg `.txt` file, always check Standard Ebooks first (`searchMultiArchiveSources` / `https://standardebooks.org/ebooks?query=...`). Parsing a Standard Ebooks EPUB via `server/epubParser.ts` reads semantic `epub:type` chapter spine tags directly, eliminating missed Roman-numeral chapters, Table of Contents false splits, and Gutenberg boilerplate.
- **Structure Hashes Auto-Heal Reader Progress**: Updating `abridgedHash` and `unabridgedHash` in `novelPageCounts[<book-id>]` ensures clients automatically recompute reading progress summaries against the new chapter/scene structure without manual progress resets.
