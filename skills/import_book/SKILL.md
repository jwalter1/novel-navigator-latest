---
name: import-book
description: >
  End-to-end project skill for importing new books into the Visual Novel Books
  library. Covers all core architectural patterns: on-demand static JSON data,
  source acquisition (public-domain verbatim vs. user-supplied or original
  adaptation), character extraction, scene chunking (max 20 pages per scene),
  numeral-free thematic titles, Shakespeare/verse modernText, ElevenLabs Voice
  Library direct assignment (zero slot consumption) & S3 sync, cover-art-only
  generation (1 image per book; thematic backgrounds deferred to
  generate-thematic-backgrounds), thematic background
  cover-fallback wiring, curated book premises (NOVEL_SHORT_OVERVIEWS), genre
  taxonomy compliance, exact page count calculation, Greatest Books of All Time
  scoring, Cloud SQL unified search & character profile indexing, and automated
  validation.
---

# Project Skill: Importing a Book

Use this skill whenever adding a new book to the library (`data/novels/<book-id>/`, catalog metadata in `src/data/novels/metadata.ts`, curated book premises in `src/data/novelShortOverviews.ts`, thematic background key mapping, canonical dialog counts, Greatest Books & Greatest Authors scores, and ElevenLabs Voice Library assignments).

--------------------------------------------------------------------------------

## Architectural Patterns Overview

Every imported book must conform to these core application patterns so reading, audio playback, animations, and admin tooling work seamlessly without special-case code:

1. **On-Demand Gzipped Novel JSON + AWS S3 Static Asset Offloading (`novel-data/<book-id>/*.json.gz`)**:
   - `src/data/bookData.ts` automatically fetches `/data/novels/<book-id>/{characters,abridged,unabridged}.json` at runtime for any ID registered in `NOVELS_METADATA`.
   - `server.ts` serves `/data/novels/:novelId/:fileName`, `/images/covers/*`, `/images/covers/thumbs/*`, and `/audio/*` from local disk if staged, otherwise transparently from **AWS S3** (`novel-data/<book-id>/*.json.gz`, `covers/<book-id>.jpg`, `covers/thumbs/<book-id>.jpg`, `ambient-audio/*`) with in-memory LRU caching, ETag/304, gzip passthrough, and HTTP Range streaming.
   - **Keep deployable builds well under the 250 MB publishing limit (~60 MB total)**: stage `.json.gz` files in `data/novels/<book-id>/` and covers/thumbs in `static-media/images/covers/` during import, run `validate_book.ts`, and immediately sync them to AWS S3 and clean local copies with `npx tsx skills/import_book/scripts/sync_static_assets.ts --clean` (`POST /internal/s3/sync-static-assets` over `/tmp/novel-navigator-import-ipc.sock`). **Never** commit large novel datasets or media under `public/`, `data/novels/`, or `static-media/` after S3 sync.
   - You do **not** need to edit `src/data/bookData.ts` when adding a new book.
2. **Direct ElevenLabs Voice Library Playback (Zero Custom Slot Consumption)**:
   - ElevenLabs public Voice Library voices (`POST /api/tts/elevenlabs/search-library` → `GET /v1/shared-voices`) synthesize directly via `POST /api/tts/elevenlabs` (`POST /v1/text-to-speech/{voice_id}`) **without** calling `/v1/voices/add/...` and **without** consuming the account's `My Voices` custom-voice slots.
   - Every character (and `'narrator'`) must be assigned a real ElevenLabs `voiceId` (`15+` alphanumeric chars), human-readable `voiceName`, and `voiceProvider: "ElevenLabs"`—**never** legacy placeholders (`alloy`, `echo`, `onyx`, `pro`, `Charon`, `Fenrir`, `Kore`, etc.).
   - Always persist `voiceName` alongside `voiceId` in both `characters.json` and S3 `metadata/all_voice_assignments.json` so `VoicePicker` (`AdminPanel.tsx`) and `CharacterVoiceModal.tsx` render human-readable names even when a public Voice Library voice is not in the account's `GET /v1/voices` list.
   - **Voice Resolution Precedence at Runtime**:
     1. Live session override (`voiceIdOverrides[charId]`) → `character.voiceId` from `characters.json` (`src/App.tsx` playback & preloading)
     2. S3 per-novel override (`novels/<book-id>/assignments.json` → `voices`)
     3. S3 catalog registry (`metadata/all_voice_assignments.json` → `[bookId][charId]`)
     4. Static fallback (`src/data/voiceAssignments.ts`)
     5. Generic male/female fallback (`src/services/ttsService.ts`)
3. **Reader Presentation, Page-Count Formula & Motion Transitions**:
   - `src/data/bookData.ts` automatically prepends **1 intro slide per chapter**. Canonical page counts are always `sum(scene.dialogue.length) + chapters.length`.
   - Both Visual Stage Reader (`src/components/DialoguePageTurn.tsx`) and Stacked Reader (`src/components/StackedReaderView.tsx`) use `motion/react` transitions keyed by `(chapterIndex, sceneIndex, dialogueIndex)`. Keeping scenes balanced (`<= 20` dialogue lines) and dialogue beats concise (`<= ~460` chars) preserves crisp pacing and smooth page-turn/chapter fade-in transitions.
   - Whenever `DialogueLine.modernText` is present, `ShakespeareModernPanel.tsx` and `StackedReaderView.tsx` automatically enable parallel Modern English view.
4. **Cover-Only Import & S3 Media Architecture (Current Gemini Models)**:
   - Every `scene.background` key resolves through `NOVEL_THEMES['<book-id>']` in `src/data/thematicBackgrounds.ts` pointing to S3 (`/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<key>.jpg`) once generated, before any custom S3 scene override is applied.
   - **All covers, thumbnails, and scene backgrounds live in AWS S3** (`covers/<book-id>.jpg`, `covers/thumbs/<book-id>.jpg`, `backgrounds/fallbacks/<book-id>/<key>.jpg`) so deployment bundles stay lean. Stage covers locally in `static-media/images/covers/` during import, validate, then sync and remove local copies via `sync_static_assets.ts --clean`.
   - During import (Step 3), generate **only the book's cover art (1 `generate_image` call, `AspectRatio: "3:4"`)** for every imported book. Note: the 99 bundled Hugo/Nebula winners in `hugo-and-nebula-masters` are auto-recognized in `findMatchingLibraryNovel` (`src/services/importQueueService.ts`). Do **not** generate thematic background plates during import.
   - **Never use cross-book fallback URLs**: map every named `scene.background` key and `default` to that book's own `coverImage` (`'/images/covers/<book-id>.jpg'`) so `skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py` tracks them cleanly for a dedicated `generate-thematic-backgrounds` pass.
   - **Active Gemini Models in App Runtime (`server.ts` / `src/services/`)**: `gemini-4-hydrogen` (basic text/prompting), `gemini-4-neon` (complex reasoning), `gemini-3.1-flash-lite-image` (Nano Banana 2 Lite — general image/cover generation), `gemini-nano-banana-3` (high-quality 1K–4K image generation), and `gemini-omni-1.2-flash` (`v1beta` cover animation). Never reference deprecated `gemini-2.0-*`, `gemini-2.5-flash-image`, or `gemini-3.1-flash-image`.
5. **Catalog Hygiene & Production Serving Invariants**:
   - Audited 25-genre taxonomy with **zero singleton genres**.
   - Numeral-free, concrete thematic chapter and scene titles (`hideChapterNumbering: true`).
   - Production builds must keep `dist/` included in the deployable container (never add `dist/` to `.dockerignore`); `server.ts` enforces strict MIME handling (404 on missing `/assets/*` or `.js`/`.css`/`.wasm`, `no-cache` on `index.html`/`sw.js`), matched by Workbox `navigateFallbackDenylist` in `vite.config.ts` and `vite:preloadError` recovery in `src/main.tsx`.
6. **Neon PostgreSQL Unified Library Search & Semantic Recommendations (`indexed_books`, `book_sections`, `book_passages`, `book_characters`, `search_vocabulary`)**:
   - The top unified search bar (`GET /api/library-search`) queries Neon PostgreSQL (with Cloud SQL fallback) across chapters, scenes, full text (`text` + `modernText` + semantic `gemini-embedding-2` vectors), character profiles (`name`, `description`, `personality`, `relationships`, `significance`), and spelling vocabulary (`search_vocabulary`), while related-book recommendations (`GET /api/related-novels/:novelId`) blend two-part book embeddings (`passage_centroid` + `profile_embedding`) with metadata signals.
   - After S3 sync, run `npx tsx skills/import_book/scripts/index_book_search.ts <book-id>` so newly imported books immediately appear across character, chapter, scene, full-text, spelling, semantic search, and semantic related-book recommendations (the script automatically falls back to `/tmp/novel-navigator-import-ipc.sock` when secrets are only present in the running dev server).
7. **Shared Import & Reimport Harness Core + Character Portrait Sprites (`server/importHarness.ts` → `server/reimportHarness.ts` → `server/bookImportPipeline.ts`)**:
   - All core harness stages (`SHARED_HARNESS_STAGE_ORDER`: `metadata → characters → unabridged → abridged → validate → cover → sprites → voices → review → publish`), canonical source priority (`PUBLIC_DOMAIN_SOURCE_PRIORITY`: **Standard Ebooks EPUB first** → Project Gutenberg raw `.txt` → Wikisource → Internet Archive → HTML/Web), validators, cover QA, character sprite generation, and ElevenLabs voice casting live in ONE shared core (`server/importHarness.ts`) and are re-exported by `server/reimportHarness.ts`. Any correction or addition made to the Import Harness automatically propagates to the Reimport Harness.
   - **Semantic EPUB 2/3 Parser (`server/epubParser.ts`)**: `parseEpubBuffer()` reads `META-INF/container.xml`, OPF metadata (`dc:title`, `dc:creator`, `dc:description`, `dc:subject`), TOC labels (`toc.xhtml`/`toc.ncx`), and exact spine XHTML chapters using `epub:type` & `role` attributes—automatically excluding front/backmatter (`titlepage`, `imprint`, `colophon`, `uncopyright`, `dedication`, `epigraph`, `endnotes`, empty part dividers) and stripping inline `noteref`/`pagebreak` markup. `fetchSafePublicBookBufferOnce` safely follows Standard Ebooks' `<meta http-equiv="refresh" ... ?download-token=...>` download interstitial.
   - **Character Portrait Sprites (`stage: "sprites"`)**: Generates 3:4 literary character portraits (`gemini-3.1-flash-lite-image`, `$0.039`/sprite, ImageMagick `600×800>` progressive JPEG) in bounded resumable batches (`SPRITE_BATCH_SIZE = 2`) **only for Principal Figures (`isMain: true`)**, prioritized by speaking frequency and capped at `MAX_SPRITES_PER_BOOK = 15`, skipping supporting figures and `'narrator'`. Draft sprites stage in S3 scratch (`import-scratch/<jobId>/sprites/<charId>.jpg` + `.json`), support Review Gate thumbnails & per-character regeneration, and promote atomically on publish to `novels/<book-id>/sprites/<charId>.jpg` + `.json` with `novelId` + `sprites[charId]` merged into `novels/<book-id>/assignments.json`.

## 0. Mandatory Preflight Gate (Live ElevenLabs + S3 Required) & Queue Selection

> **HARD REQUIREMENT — NO OFFLINE IMPORTS**: Book imports are **only allowed** when the local app server (`http://127.0.0.1:3000`) is running with **both live ElevenLabs API credentials** (full public Voice Library access) **and real AWS S3 credentials** (`s3Configured: true`, not the `s3_local` emulator). **Never** fall back to harvesting voice IDs from local `data/novels/*/characters.json.gz` files.

1. Run the preflight credential gate **before** fetching source text or generating cover art:
   ```bash
   npx tsx skills/import_book/scripts/check_import_prereqs.ts
   ```
   If it exits non-zero, **stop immediately** and report that live ElevenLabs and AWS S3 credentials must be running on the server before importing.
2. When the user asks to import the next book in the queue (without naming a specific title), run the queue-reader script to fetch **only** the live Firestore `importQueue` collection (`queued` / `in_progress` docs—never merging deleted seed entries back in), filter out books already present in `src/data/novels/metadata.ts` (and permanently removed IDs), and select from the very top of the queue in the exact order shown in `ImportQueueModal` (**Greatest Books score** descending → canonical rank → `high` → `normal` → `low` priority → newest `createdAt` descending, with **Hugo Award & Nebula Award** books placed at the bottom in **reverse chronological order**):

```bash
npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15
# or for machine-readable output:
npx tsx skills/import_book/scripts/next_queued_book.ts --json --limit 15
```

Because each import uses **1 cover image**, multiple books can be imported within the same image quota window while leaving bespoke thematic backgrounds to `generate-thematic-backgrounds`.

--------------------------------------------------------------------------------

## 1. Determine Source Strategy (Copyright Check)

Before importing text, verify the book's publication status:

1. **Public Domain Works** (published before 1930 in the US, or confirmed public-domain translations):
   - **Strictly follow this source priority order** (starting with **Standard Ebooks**, `https://standardebooks.org/`):
     1. **Standard Ebooks EPUB first** (`https://standardebooks.org/ebooks?query=<title+author>` → `/ebooks/<author>/<title>/downloads/<author>_<title>.epub?source=download`, following `<meta http-equiv="refresh" ... ?download-token=...>`). Standard Ebooks editions provide proofread modern typography, zero Gutenberg header/footer noise, and clean EPUB 3 semantic markup (`epub:type="bodymatter"`, `role="doc-chapter"`, `<hgroup>`, `toc.xhtml`, OPF metadata) that `server/epubParser.ts` (`parseEpubBuffer()`) extracts with exact chapter boundaries while automatically skipping front/backmatter (`titlepage`, `imprint`, `colophon`, `uncopyright`, `endnotes`, and empty part dividers).
     2. **Project Gutenberg raw plain-text (`.txt`, UTF-8) second** (e.g. `/cache/epub/<ID>/pg<ID>.txt` or `/files/<ID>/<ID>-0.txt`, falling back to mirror `gutenberg.pglaf.org` on HTTP `503`), or clean public-domain editions from **Wikisource** / **Internet Archive** when Standard Ebooks does not carry the title.
     3. **HTML third** (e.g. MIT Shakespeare `https://shakespeare.mit.edu/<play>/full.html`, Project Gutenberg HTML, or clean online HTML editions) when neither a Standard Ebooks EPUB nor a clean raw `.txt` edition is available, or as a fallback for verse plays / multi-speaker drama where explicit HTML tags clarify speaker cues.
   - **Practical Rule of Thumb**:
     - **Always check Standard Ebooks first** for any public-domain novel, novella, collection, or play (using `searchMultiArchiveSources` or `https://standardebooks.org/ebooks?query=...`).
     - When falling back to Project Gutenberg `.txt`, strip Gutenberg header/footer boilerplate (`*** START OF ... ***` / `*** END OF ... ***`) and unwrap hard-wrapped line breaks within paragraphs, while preserving **100% of the verbatim prose** in the **Unabridged** edition—only split into chapters, scenes, and speaker/narrator turns without omitting paragraphs.
2. **User-Supplied Text / EPUB**:
   - Parse local `.epub` files semantically via `server/epubParser.ts` (`parseEpubBuffer()`) or local `.txt`/`.html` files directly into the exact same verbatim structure.
3. **Copyrighted Works — Maximally Expanded Editorial Adaptation** (post-1930 works without user-supplied text):
   - **Strict Copyright Boundary**: **Never** quote, copy, or paraphrase verbatim copyrighted prose, catchphrases, or dialogue, and never claim an adaptation is verbatim text. Every sentence must be newly authored transformative visual-novel dramatization with an explicit `Editorial Note:` as **line 1 of Chapter 1, Scene 1 in BOTH `unabridged.json.gz` and `abridged.json.gz`**, plus clear disclosure in `metadata.ts` and a verified **`originalPageLength`** (integer print page count of the original published book via Google Search grounding).
   - **Maximally Expanded Within Bounds Target (`ADAPTATION_BOUNDS`)**:
     - **Chapters**: **12–24 chapters** (**default 18** for full-length novels, up to **24** for sprawling epics; **6–10** only for compact novellas/essays).
     - **Cast Depth**: **10–18 distinct characters** (plus `'narrator'`) capturing central leads, antagonists, foils, mentors, and key supporting roles with clear age/vocal cues.
     - **Two-Stage Multi-Scene Depth**: **5–7 distinct scenes per chapter** × **12–18 substantive dialogue/narration lines per scene** (strictly `<= 20` lines/scene; ~35–85 words per line, totaling ~2,400–3,800 words/chapter or ~45k–85k words across 18–24 chapters) — drafted sequentially with a **rolling continuity ledger** so character arcs, promises, revelations, and motifs carry seamlessly across chapters without repetition.
     - **Distinct Abridged Edition**: Condense into a genuinely concise highlights edition (~12–18% of unabridged length, 1 tight 6–12 line highlight scene per chapter) — **never** duplicate unabridged into abridged.
4. **Content Safety Guardrail**:
   - Never author dramatized visual-novel scenes or illustrations depicting sexual exploitation or abuse of minors (e.g., *Lolita*). `next_queued_book.ts` skips such ineligible titles automatically and reports the skipped count so queue runs advance safely to the next eligible classic.

--------------------------------------------------------------------------------

## 2. Create the Novel JSON Directory (`data/novels/<book-id>/`)

Create three compact JSON files (compress with `gzip -9` after voice assignment so `server.ts` serves `.json.gz` directly) using kebab-case `<book-id>` (e.g., `brothers-karamazov`, `island`) matching the types in `src/types.ts`:

### A. `characters.json` (`Record<string, Character>`)
- Include `'narrator'` plus every speaking/featured character.
- **Strict Type Rule**: `gender` must ONLY be `'male'` or `'female'` (or omitted)—never `'neutral'` (`Character['gender']` in `src/types.ts`). (For ethereal/non-human spirits such as Ariel, omit `gender` rather than inventing invalid strings.)
- Include `id`, `name`, `color`, `description`, `personality`, `relationships`, `significance`, and `isMain: true` on **Principal Figures** (typically the top 4–6 central cast members; `isMain: true` also gates which characters receive portrait sprites in the import/reimport harnesses).
- Write rich, accurate `description`, `personality`, `relationships`, and `significance` fields (lead sentence of `description` describes the character themselves rather than an older/younger relative)—`src/lib/voiceMatcher.ts` uses these fields to match age, accent, and vocal archetype, **and** `index_book_search.ts` indexes all four fields into Cloud SQL `book_characters` for global character profile search. When describing youth, prefer `"young"` or `"teenage"` (hyphens act as `\b` regex boundaries, so phrases like `"nineteen-year-old"` can falsely match `old` in naive word-boundary checks; `voiceMatcher.ts` strips `*-year-old`, but clean descriptors keep matching exact).
- Populate real ElevenLabs `voiceId`, `voiceName`, and `voiceProvider: "ElevenLabs"` via Step 6 (`assign_voices.ts`)—do **not** leave `voiceId` blank or use legacy placeholders.

### B. `unabridged.json` (`Chapter[]`) and `abridged.json` (`Chapter[]`)
- Write **top-level JSON arrays** matching `Chapter[]` (`src/types.ts`) — **never** wrap them in `{ "chapters": [...] }`.
- Every chapter must follow:
  - Sequential 1-indexed `id: number` (`1, 2, 3...`).
  - **Numeral-free thematic `title`** — NO digits (`0–9`), NO `"Chapter One"`, NO `"Act I"`, NO standalone Roman numerals (`I`, `II`, `IV`, etc.). **Note**: `NUMERAL_PATTERN` (`\bI\b`) also matches the uppercase English pronoun `"I"`—never use `"I"` or Roman numerals inside chapter or scene titles.
  - `scenes: Scene[]` where every scene has:
    - Globally unique `id` across the edition (e.g., `'<prefix>-scene-1-1-1'`, `'<prefix>-ab-scene-1-1'`).
    - **Numeral-free thematic `title`** describing the concrete action, dialogue, or setting inside that exact scene — **never** use generic structural placeholders like `"Opening Passage"`, `"Closing Passages"`, `"Continuation"`, `"The Whole Adventure"`, `"Further Discourse on the Way"`, or `"Part One"`.
    - Semantic `background` key registered in `NOVEL_THEMES['<book-id>']`.
    - Vivid `backgroundDescription` (`string`) and concise 1-sentence `precedence` summary (`string` — never a number).
    - `dialogue: DialogueLine[]` (**STRICT MAX: `dialogue.length <= 20` per scene**, checked **after** splitting spoken lines from narration; prefer balanced chunking of ~10–17 lines per scene rather than awkward 1-line trailing splits; split long speeches or prose blocks across consecutive `DialogueLine` entries at ~7–10 verse lines / <= ~460 chars on punctuation boundaries). Each `DialogueLine` uses `{ characterId, text, emotion?, modernText? }` — never `speaker` or `expression`.
- Only reference `characterId`s that exist in `characters.json` (or omit `characterId` for narrator beats).
- For **Abridged**, condense the full narrative arc cleanly into a tight 15–25 minute reading experience (typically 4–12 chapters, 40–110 total dialogs) using exact matching `characterId`s.

--------------------------------------------------------------------------------

## 2.5 Verse Plays & Shakespeare Conventions (Early Modern English)

When importing Shakespeare or other verse plays:

1. **`modernText` Mandatory on Every Line**:
   - `ShakespeareModernPanel.tsx` and `StackedReaderView.tsx` power the side-by-side Modern English reader whenever `modernText` is present.
   - Provide an accurate, expressive `modernText` rendering on **every single `DialogueLine`** in both `unabridged.json` and `abridged.json`—including `'narrator'` stage directions, songs, and epilogues—preserving poetic line breaks (`\n`) where helpful.
   - Register new plays in `SHAKESPEARE_IDS` inside `skills/import_book/scripts/validate_book.ts` (the validator also auto-enforces `modernText` completeness whenever `author` includes `"Shakespeare"` or any line carries `modernText`).
2. **Stage Directions, Songs, Unison Cues & Epilogues**:
   - Standalone entrances, exits, music/thunder cues, scene-opening locations, and Epilogue headers belong to `characterId: 'narrator'`. Keep short inline directions (e.g., `"Aside. ..."`, `"To FERDINAND. ..."`) at the start of the spoken line.
3. **HTML/Plain-Text Play Parsing Pitfalls**:
   - **Standard Ebooks First & Play Source Fallbacks**: Check **Standard Ebooks EPUB first** (`https://standardebooks.org/ebooks/william-shakespeare/<play>/downloads/william-shakespeare_<play>.epub?source=download`, parsed semantically via `server/epubParser.ts`); if Standard Ebooks does not carry the play, fall back to Project Gutenberg's raw UTF-8 `.txt` edition (or `gutenberg.pglaf.org` mirror) or the matching Globe Edition public-domain HTML from `https://shakespeare.mit.edu/<play>/full.html` when explicit HTML speech tags aid disambiguation.
   - **Untagged Song Speaker Switches**: MIT/Moby play HTML often omits `<A NAME=speech>` headers when a character sings mid-scene (e.g. `<i>ARIEL sings</i>`, `<i>Re-enter ARIEL ... singing</i>`). Explicitly re-attribute sung lines following those cues to the singer rather than the prior speaker.
   - **Unclosed EOF Blockquotes & Unison Speakers**: Ensure parsers handle an unclosed final `</blockquote>` around an Epilogue and consecutive speaker tags sharing one line (e.g. two characters speaking together).
   - **OCR Glitch Scrubbing**: Moby/Globe HTML texts contain rare OCR artifacts (e.g. `fun` for `full`, `bead` for `head`, `lazy out` for `lay out`, `'gaitist` for `'gainst`, `fort` for `for't`, `best` for `be'st`, `I` for `!`). Scan and correct OCR errors before finalizing.

--------------------------------------------------------------------------------

## 3. Generate Cover Art Only (1 Image Per Book)

During book import, generate **only the book's cover art** (1 `generate_image` call, `AspectRatio: "3:4"`). Do **not** generate thematic background images during import—defer bespoke 16:9 thematic backgrounds to the dedicated `generate-thematic-backgrounds` skill.

### Cover Art & Thumbnail (1 call, `AspectRatio: "3:4"`)
- Use ImageMagick `convert` (Python PIL/Pillow is not installed in this container) to optimize **both** required cover assets from the generated image:
  - Full cover (`600x900>`, progressive JPEG quality 78): `static-media/images/covers/<book-id>.jpg` (served at `/images/covers/<book-id>.jpg`)
  - Compact list/modal thumbnail (`200x300>`, progressive JPEG quality 72): `static-media/images/covers/thumbs/<book-id>.jpg` (consumed by `resolveCoverThumbnail` and strictly verified by `validate_book.ts`)
- Prompt requirements: evocative, iconic classic book cover illustration (`An evocative, iconic classic book cover illustration for "<Title>" by <Author>...`) aligned with the app's **Nano Banana 2 Lite / Nano Banana 3** cover style (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`), **with the exact book title and author name elegantly integrated in classic serif book-cover typography** in the upper/lower composition (matching [`/api/admin/generate-novel-cover`](../../server.ts)). Always specify full-bleed edge-to-edge artwork filling 100% of the 3:4 portrait frame with zero outer white margins, zero physical canvas edge, zero picture frames, and zero artist signatures/watermarks.
- Visually inspect `static-media/images/covers/<book-id>.jpg` via `view_file` to confirm **100% exact spelling of the title and author**, well-filled upper/lower composition, and zero outer borders or faux signatures.
- Remove ONLY the temporary generated cover file from `src/assets/images/` via `rm -f` (do not delete `src/assets/images/` wholesale, as stage surface texture JPEGs reside there).
- If a quota/rate-limit error (`RESOURCE_EXHAUSTED`) occurs, stop immediately and do not retry in the same turn.

### Optional Character Portrait Sprites (`novels/<book-id>/sprites/<charId>.jpg`)
- In the Admin Import/Reimport Harness (`BookImporterTab.tsx` / `server/bookImportPipeline.ts`), character portrait sprite generation runs automatically in the resumable `sprites` stage (`generateSprites: true`) **only for Principal Figures (`isMain: true`)**, prioritized by speaking frequency and capped at `MAX_SPRITES_PER_BOOK = 15` (`$0.039`/sprite via `gemini-3.1-flash-lite-image`, optimized to `600×800>` progressive JPEG), skipping supporting figures and `'narrator'`.
- On publish, staged sprites are promoted to `novels/<book-id>/sprites/<charId>.jpg` (+ `.json` prompt metadata), merged with `novelId` into `novels/<book-id>/assignments.json`, and immediately invalidated in the novel assets bundle cache. Thematic 16:9 scene backgrounds remain deferred to `generate-thematic-backgrounds`.

--------------------------------------------------------------------------------

## 4. Register Metadata (`src/data/novels/metadata.ts`)

Append a `NovelMetadata` entry to `NOVELS_METADATA`:

- Set `id: '<book-id>'`, `title`, `author`, `year`, `description`, `coverImage: '/images/covers/<book-id>.jpg'`, `accentColor`, `homepage`, `goodreadsRating`, `goodreadsUrl`, `stylePrompt`, `abridgedEstimate`, `unabridgedEstimate`.
- **Original Page Length for Adapted Books (`originalPageLength`)**: For every post-1930 / editorial adaptation book, populate `originalPageLength` (positive integer `15`–`10000`) with the verified print page count of the original published edition resolved via a **two-stage lookup** (`lookupOriginalPageLengthWithGrounding` / `lookupOriginalPageLengthsBatchWithGrounding` in `server/originalPageLengthLookup.ts`, plus `researchAdaptationMaterial` in `server/sourceDiscoveryAndCleaning.ts`): (1) **Free bibliographic pass** (batch Wikidata `wbgetentities` + English Wikipedia `{{Infobox book}}` `| pages =`, Wikipedia search, and Open Library edition/search medians), followed by (2) **batched Google Search–grounded Gemini fallback** (10 books per call during batch backfill via `POST /internal/catalog/backfill-original-page-length`). Always resolve `originalPageLength` *before* outlining/drafting so `computeAdaptationLengthPlan(originalPageLength)` scales the adaptation to **~50% of the original print length** (`round(originalPageLength * 0.5)` book pages at 250 words/page). Omit `originalPageLength` on verbatim public-domain editions.
- Always set `allowedVersions: ['unabridged', 'abridged']` (unless single-edition) and **`hideChapterNumbering: true`**.
- **Genre Discipline (Zero Singletons)**: Use **only** genres from the audited 25-genre taxonomy below—never invent a one-book genre:
  - `Literary Fiction`, `Philosophical Fiction`, `Drama`, `Philosophy`, `Satire`, `Modernist`, `Tragedy`, `Romance`, `Coming-of-Age`, `Russian Literature`, `Adventure`, `Nonfiction`, `Epic`, `Psychological Fiction`, `Religious`, `Dystopian`, `Mystery`, `Fantasy`, `Historical Fiction`, `Science Fiction`, `Expressionist`, `Folklore`, `Political Science`, `Mythology`, `Gothic Fiction`
- **Curated Book Premise (`src/data/novelShortOverviews.ts`)**: Add `'<book-id>': '<premise>'` to `NOVEL_SHORT_OVERVIEWS`. **Preserve existing premises first**: reuse a meaningful (non-boilerplate) premise verbatim from the Firestore queue item (`next_queued_book.ts` `premise` / `notes`), an existing `NOVEL_SHORT_OVERVIEWS['<book-id>']` entry (on reimports), or `src/data/greatestBooksListPremises.ts` (trimming or polishing only if needed to meet `validate_book.ts`'s 7–22 word and zero-boilerplate rules). Only author a brand-new ~10–15 word standalone premise (no character names, no author names, no award/edition boilerplate) when none already exists.

--------------------------------------------------------------------------------

## 5. Map Thematic Background Keys (`src/data/thematicBackgrounds.ts`)

Add a `'<book-id>'` entry inside `NOVEL_THEMES`:

- Map **every** named `scene.background` key used across `abridged.json` and `unabridged.json`, plus `default`, to **that book's own `coverImage`** (`'/images/covers/<book-id>.jpg'`).
- This lets `skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py` track all keys cleanly for a follow-up `generate-thematic-backgrounds` pass (which generates and syncs plates to S3 `backgrounds/fallbacks/<book-id>/`).
- **Never** point a book to another book's `backgrounds/fallbacks/<other-book>/...` URLs, and never invent unverified S3 or local paths.

--------------------------------------------------------------------------------

## 6. Assign ElevenLabs Voice Library Voices & Sync S3

Every character in `characters.json` plus `'narrator'` must be matched to a real ElevenLabs voice from the full public Voice Library (`src/lib/voiceMatcher.ts`):

1. **Register Cultural / Accent Region (`src/lib/voiceMatcher.ts`)**:
   - Add `'<book-id>': '<culture>'` to `NOVEL_CULTURE_MAP` using one of the supported cultures:
     `'british'`, `'american'`, `'russian'`, `'french'`, `'german'`, `'spanish'`, `'irish'`, `'indian'`, `'classical'`, or `'european'`.
2. **Run the Automated Voice Library Assignment Script** (requires dev server running on `http://localhost:3000`):
   ```bash
   npx tsx skills/import_book/scripts/assign_voices.ts <book-id>
   ```
   This script automatically:
   - Harvests a diverse multi-accent pool from the live **ElevenLabs public Voice Library** (`/api/tts/elevenlabs/search-library`) plus account voices (`/api/tts/elevenlabs/voices`).
   - Strictly preserves any already-assigned valid ElevenLabs voice IDs (never overwriting existing assignments).
   - Defaults unassigned `'narrator'` to **Frank Johnson - Deep and Calm** (`VzzQxirNxoUBjt9JX9x1` from `DEFAULT_NARRATOR_VOICE`), and scores every other unassigned character by strict gender, cultural accent, age, personality traits, and literary use-case—filtering out ASMR, commercial, social-media, and cartoon/creature voices for human roles—while enforcing both intra-novel and cross-novel voice diversity.
   - Writes `voiceId`, `voiceName`, and `voiceProvider: "ElevenLabs"` into `data/novels/<book-id>/characters.json` (remember to gzip-compress `characters.json`, `unabridged.json`, and `abridged.json` afterward with `gzip -9`).
   - Merges `[book-id]` into S3 `metadata/all_voice_assignments.json` (preserving all other books) without consuming any ElevenLabs custom voice slots.
3. **Never call `/api/tts/elevenlabs/add-shared-voice`** during bulk or UI assignment—public Voice Library IDs synthesize directly via `/api/tts/elevenlabs`.

--------------------------------------------------------------------------------

## 7. Compute & Register Dialog Counts (`src/data/novelPageCounts.ts`)

`src/data/bookData.ts` injects 1 intro slide per chapter when rendering a book. While the UI labels these entries as **dialogs** (and daily reading goals as **dialogs/day**), the internal registry symbol remains `NOVEL_PAGE_COUNTS`. Compute exact canonical totals for each edition:

`totalDialogs = sum(scene.dialogue.length for all scenes) + chapters.length`

Add `'<book-id>': { abridged: <abrTotal>, unabridged: <unabrTotal>, total: <unabrTotal> }` to `NOVEL_PAGE_COUNTS`, then run:

```bash
npx tsx skills/import_book/scripts/update_structure_hashes.ts <book-id>
```

This records `abridgedHash` and `unabridgedHash` structure checksums used to automatically invalidate cached reading-progress summaries if a book is ever re-imported or edited.

--------------------------------------------------------------------------------

## 8. Register Greatest Books & Greatest Authors Scores

1. **Book Score (`src/data/greatestBooksScores.ts`)**:
   - Add `'<book-id>': <score>` (integer `1`–`100`) to `GREATEST_BOOKS_SCORES` (keyed by kebab-case `<book-id>`—note that `GREATEST_BOOKS_TITLE_SCORES` in the same file is only a title lookup for unimported queue items and does not satisfy `validate_book.ts`). This powers the default **Greatest Books Score** sort on the Available Novels shelf.
   - **Scoring Rubric** (grounded in literary & nonfiction meta-rankings such as *The Greatest Books*, Norwegian Book Club World Library, Modern Library, BBC, and Harvard Classics):
     - **99–93**: Apex world classics & foundational sacred/philosophical works (*Ulysses*, *Don Quixote*, *The Great Gatsby*, *War and Peace*, *Madame Bovary*, *The Odyssey*, *The Republic*, *On the Origin of Species*)
     - **92–87**: Enduring literary & intellectual landmarks (*Jane Eyre*, *The Trial*, *Paradise Lost*, *Ficciones*, *The Lord of the Rings*, *Meditations*, *Gödel, Escher, Bach*)
     - **86–78**: Major classics & highly acclaimed modern works (*Persuasion*, *Siddhartha*, *Parable of the Sower*, *Ubik*, *All the Light We Cannot See*, *Sophie's World*)
     - **77–68**: Notable, specialized, contemporary, or regional works
   - **Canonical Tie-Breaking**: Insert the new entry at its canonical rank position inside `GREATEST_BOOKS_SCORES`, because key insertion order determines the tie-breaker (`GREATEST_BOOKS_RANK_ORDER`) when two books share the same integer score.
2. **Author Score (`src/data/greatestAuthorsScores.ts`)**:
   - Check whether the imported book's author already exists in `GREATEST_AUTHORS_SCORES` (normalized lowercase author name). This powers the sortable **Score** column in the Import Queue modal's author dropdown and **Group by Author** sorting when sorted by **Greatest Books Score** on the Available Novels shelf.
   - If the author appears on `https://thegreatestbooks.org/authors/view/condensed` and is missing from `GREATEST_AUTHORS_SCORES`, insert `'normalized author name': <score>` in canonical rank order (and add any spelling/transliteration alias to `AUTHOR_NAME_ALIASES` if needed).

--------------------------------------------------------------------------------

## 9. Validate, Sync to AWS S3, Index Search & Build

Run the project validator script, offload the staged `.json.gz` files + cover + thumbnail to AWS S3 (removing local copies after verifying live S3 fallback), index the book into Neon PostgreSQL unified search (chapters, scenes, full text, character profiles, spelling vocabulary, passage embeddings, and two-part book recommendation vectors), and run standard build/lint checks before finishing:

```bash
npx tsx skills/import_book/scripts/validate_book.ts <book-id>
npx tsx skills/import_book/scripts/sync_static_assets.ts --clean
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>
npm run lint
npm run build
```

(In AI Studio Build, co-execute `compile_applet` and `lint_applet` together for the final verification pass.)

`validate_book.ts` enforces (supporting both locally staged pre-sync files and live S3-offloaded books):
- File presence (`characters.json.gz`, `unabridged.json.gz`, `abridged.json.gz`, no leftover uncompressed `.json` files, cover image, AND cover thumbnail at `static-media/images/covers/thumbs/<book-id>.jpg` or live S3 fallback)
- Strict top-level JSON shapes (`characters.json.gz` as `Record<string, Character>` object; `unabridged.json.gz` / `abridged.json.gz` as `Chapter[]` arrays)
- Sequential chapter IDs, numeral-free thematic chapter/scene titles, no forbidden generic titles
- `1 <= scene.dialogue.length <= 20`, unique scene IDs, mapped `NOVEL_THEMES` backgrounds
- Valid `characterId` references, strict `gender` (`'male' | 'female'` or omitted)
- Valid ElevenLabs `voiceId` (`>= 15` alphanumeric chars), `voiceName`, and `voiceProvider: 'ElevenLabs'` on every character
- Complete `modernText` coverage on Shakespeare / verse plays
- Audited 25-genre taxonomy with zero singletons & `hideChapterNumbering: true`
- Exact `NOVEL_PAGE_COUNTS` match for both abridged and unabridged editions, plus matching `abridgedHash` / `unabridgedHash` structure checksums (`update_structure_hashes.ts`)
- Valid `GREATEST_BOOKS_SCORES['<book-id>']` integer score (`1`–`100`) in `src/data/greatestBooksScores.ts` (and logs the author's score from `src/data/greatestAuthorsScores.ts`)
- Curated ~10–15 word premise in `NOVEL_SHORT_OVERVIEWS['<book-id>']` (`src/data/novelShortOverviews.ts`) free of award/edition boilerplate

`sync_static_assets.ts --clean` calls `POST /internal/s3/sync-static-assets` (`{"scope":"all"}`) on `/tmp/novel-navigator-import-ipc.sock` to upload `novel-data/<book-id>/*.json.gz`, `covers/<book-id>.jpg`, `covers/thumbs/<book-id>.jpg`, and any staged `ambient-audio/*`, deletes the local copies, and verifies HTTP `200` responses from `http://127.0.0.1:3000` S3 fallback so the deployable app stays well under the 250 MB limit.

`index_book_search.ts <book-id>` reads the fresh `NOVELS_METADATA` and S3/local book JSON (automatically routing via `/tmp/novel-navigator-import-ipc.sock` when run from an AI Studio shell), indexes `indexed_books`, `book_sections` (chapters & scenes), `book_passages` (full text + `modernText`), and `book_characters` (character profiles) into Neon PostgreSQL, incrementally refreshes `search_vocabulary`, generates semantic passage embeddings (`gemini-embedding-2`), and computes the two-part book recommendation vectors (`passage_centroid` + `profile_embedding`; pass `--skip-embeddings` only if temporarily without a Gemini API key).

--------------------------------------------------------------------------------

## Learnings & Import Pitfalls

- **Full-Bleed Edge-to-Edge Cover Generation**: Phrases like `"oil painting"` alone often cause image generators to render a physical stretched canvas edge resting on a white wall or table margin. Always specify `"Full-bleed digital literary illustration filling 100% of the 3:4 rectangular frame cleanly edge-to-edge with zero white margins, zero physical canvas edge, zero borders, and zero picture frame"`—and visually inspect the result (re-generating an edge-to-edge crop/extension pass via `ImagePaths` if any canvas border appears) before resizing and saving into `static-media/images/covers/<book-id>.jpg`. Remove only the temporary generated cover image from `src/assets/images/`.
- **Hyphenated Age Keywords in `voiceMatcher.ts`**: Because `\b` treats `-` as a word boundary, lead-sentence descriptors like `"nineteen-year-old"` matched `\bold\b` before young-age cues were evaluated. `inferCharacterAge()` now strips `*-year-old` / `* years old` phrases, and `characters.json` should prefer unambiguous words (`"young"`, `"teenage"`, `"elderly"`) in the opening sentence.
- **Non-Human / Anthropomorphic Literary Casts (`voiceMatcher.ts`)**: For classic fable or dialogue characters that happen to be animals (e.g., *Gödel, Escher, Bach*'s Tortoise, Crab, Anteater, Sloth), describe them using clear human-toned literary/scholarly descriptors (`"elderly gentleman scholar"`, `"contemplative naturalist"`, `"melodious contrapuntal sage"`) with `'male'`/`'female'` genders where appropriate—avoiding cartoonish squeaky-creature voice selection—and audit the chosen names emitted by `assign_voices.ts`.
- **Post-1930 Copyrighted Nonfiction, Anthologies & Maximally Expanded Editorial Adaptations (50% Original-Size Target)**: When importing copyrighted post-1930 works (e.g., *Ficciones*, *Incomplete Nature*, *Gödel, Escher, Bach*, modern novels) without user-supplied source text, never quote or reproduce verbatim copyrighted prose: first resolve `originalPageLength` (free Wikidata/Wikipedia/Open Library pass → Google Search fallback) and size the **Maximally Expanded original dramatized visual-novel adaptation** via `computeAdaptationLengthPlan(originalPageLength)` to **target 50% of the original book's print length** (`round(originalPageLength * 0.5)` adapted book pages at 250 words/page; scaling chapters **3–36**, scenes/chapter **3–7**, dialogue entries/scene **7–22** at **45–75 words/entry**, fallback default **18 chapters** when original length is unknown; **10–18 characters**; rolling chapter continuity) with an explicit `Editorial Note:` as the very first `'narrator'` line in **both** `unabridged.json` and `abridged.json`, a genuinely distinct condensed abridged edition (~12–18% length), plus clear disclosure in `metadata.ts`. For dialogue-heavy or conceptual works, alternate recurring dialogue scenes with analytical seminar scenes, and avoid bare uppercase `"I"` or philosophical acronyms like `"Chapter I"` inside `chapter.title` / `scene.title` (since `NUMERAL_PATTERN` `\bI\b` rejects standalone uppercase `"I"`—phrase `"I"` concepts as `"Conscious Selfhood"` or `"First-Person Loop"`).
- **Cross-Novel Voice Diversity for Same-Author Collections**: S3 `metadata/all_voice_assignments.json` isolates assignments per `[bookId][charId]`, and `assign_voices.ts` penalizes voices already overused across other books (`globalUsageCounts`), so assigning role-specific IDs per work naturally selects fresh voices across collections by the same author.
- **Verify Live Dev Server Before Step 6**: `assign_voices.ts` queries `/api/tts/elevenlabs/voices`, `/api/tts/elevenlabs/search-library`, and `/api/s3/put-object-post` on `http://127.0.0.1:3000`. Confirm port 3000 responds (`200`) before executing Step 6.
- **Source Priority & Standard Ebooks EPUB / Gutenberg Parsing Pitfalls**: Always check **Standard Ebooks EPUB first** (`https://standardebooks.org/ebooks?query=...` → `/downloads/<author>_<title>.epub?source=download`). Note that Standard Ebooks serves a lightweight HTML interstitial with `<meta http-equiv="refresh" content="0; url=...?download-token=...">` before the ZIP bytes—follow that redirect (`fetchSafePublicBookBufferOnce` does this automatically) and parse via `server/epubParser.ts` (`parseEpubBuffer()`), which reads OPF metadata, `toc.xhtml`/`toc.ncx`, and spine `epub:type` / `role` attributes to extract exact chapters while automatically skipping `titlepage`/`imprint`/`colophon`/`uncopyright`/`endnotes`/part dividers and stripping `<a epub:type="noteref">` / `role="doc-noteref"`, `pagebreak`, `<figure>`, `\ufeff`, and `\u200a`. When Standard Ebooks does not carry the title, fall back to **Project Gutenberg raw UTF-8 `.txt`** (`/cache/epub/<ID>/pg<ID>.txt`, or mirror `gutenberg.pglaf.org` if `www.gutenberg.org` returns HTTP `503`), stripping Gutenberg header/footer banners, joining single line wraps inside paragraphs (`\n\s*\n`), removing `[Illustration: ...]` blocks, ASCII tables (`+---+`), inline `[N]` footnote markers + indented editorial footnote blocks, and `_italics_` underscores; fall back to **Wikisource / Internet Archive / HTML** (MIT Shakespeare, Gutenberg HTML) third.
- **Unchaptered Stream-of-Consciousness Prose (e.g., *Mrs. Dalloway*)**: Modernist novels without chapter headings often use sparse asterism dividers (`*       *       *       *       *`) while spanning thousands of continuous lines across shifting perspectives. Preserve 100% of the verbatim prose while dividing the continuous text into natural spatial/temporal movements for chapters, chunking dense multi-sentence paragraphs cleanly on sentence boundaries (protecting honorifics like `Mr.`, `Mrs.`, `Dr.`, `St.`, `Miss` first, and using fixed-width lookbehind alternations `(?:(?<=[.!?])|(?<=[.!?]”))` in Python `re.split`), and keeping consistently indented verse fragments (e.g., song/poetry quotes) line-broken with `\n`.
- **Conservative Speech Attribution & Prepositional Addressee Trap**: When inferring `characterId` in third-person or free-indirect-discourse novels, never rely on ambiguous pronoun verbs (`"he cried"`, `"she implored"`) or bare character names that appear inside indirect clauses (`"for Dr. Holmes had told her..."`). Equally important, exclude prepositional addressees after speech verbs (e.g., `"said he to Emma"` must **not** match `verb ... Emma` and attribute the line to Emma!). Always handle unaccented OCR/translator name variants (e.g., `Mere Lefrancois` vs `Mère Lefrançois`) and audit sample non-`narrator` attributions before finalizing.
- **Strict JSON Shapes (`characters.json` Map, Top-Level `Chapter[]`, `characterId` & String `precedence`)**: `characters.json` **must** be a keyed JSON object (`Record<string, Character>`)—never a JSON array—otherwise `assign_voices.ts` writes numeric keys `"0".."N"` into S3 `metadata/all_voice_assignments.json` and `validate_book.ts` fails. `unabridged.json` and `abridged.json` **must** be top-level `Chapter[]` arrays (never wrapped in `{ "chapters": [...] }`), every chapter's `id` must be a 1-based integer (`1, 2, 3...`, never `'ch-1'`), every scene's `precedence` must be a short string summary, and every `DialogueLine` must use `characterId` + `text` (+ optional `emotion`/`modernText`, never `speaker`). Spell out numbers in titles (`"System One"`, `"Lot Forty-Nine"`, `"Nexus Six"`) so `NUMERAL_PATTERN` never trips.
- **Canonical Queue IDs & Pre-Registration Check**: Cross-check each queued book's canonical ID in `src/data/unimportedRelatedCatalog.ts` before creating files so queue de-duplication and related-book links align seamlessly. Run a quick Node pre-check to verify JSON shapes, zero unknown `characterId`s, exact canonical dialog counts (`chapters.length + sum(scene.dialogue.length)`), and sorted unique `background` keys before editing catalog files.
- **ImageMagick Cover + Thumb Optimization, Border/Signature Shaving & Binary Cleanup**: Python PIL/Pillow is not installed—always use ImageMagick `convert` to produce both `static-media/images/covers/<id>.jpg` (`-resize "600x900>" -strip -interlace Plane -quality 78`) and `static-media/images/covers/thumbs/<id>.jpg` (`-resize "200x300>" -strip -interlace Plane -quality 72`). If a generated cover has a thin outer cream/white margin (`-shave 48x64 +repage`) or a tiny faux painterly artist signature in a bottom corner (`-gravity North -crop 94%x94%+0+0 +repage`), trim it cleanly before resizing and inspect via `view_file` rather than burning another `generate_image` call. Always remove temporary generated JPEGs in `src/assets/images/` via shell `rm -f` (not text-oriented `delete_file`).
- **Sequential Voice Assignment, Mandatory Cast Audit & S3 Sync**: When importing multiple books in one batch, run `assign_voices.ts <book-id>` **sequentially** (never in parallel) to prevent concurrent read-modify-write races on S3 `metadata/all_voice_assignments.json`. Always inspect every emitted `voiceName` and replace novelty/mismatched picks (e.g., sleep/affirmation voices, holiday/monster/cartoon/ad-jingle names, overly young voices on elderly characters, or adult corporate voices on child roles) by querying live public Voice Library candidates over the Unix IPC socket `/tmp/novel-navigator-import-ipc.sock` (`POST /internal/tts/elevenlabs/search-library`, **not** `/api/tts/elevenlabs/search-library`), then updating **both** local `characters.json` and S3 (`POST /internal/s3/voice-registry` on the IPC socket—because `assign_voices.ts` preserves existing S3 entries over local edits). Compress `characters.json`, `unabridged.json`, and `abridged.json` with `gzip -9 -f` afterward so only `.json.gz` files remain in `data/novels/<book-id>/`.
- **Gutenberg Verse-Play Parsing Pitfalls (`_(stage)_`, Multi-Line `[Illustration:]`, Endnote Digits & Masque Cameos)**: Illustrated Project Gutenberg plays (e.g., Bayard Taylor's *Faust*) often wrap inline stage directions with underscores outside parentheses (`FAUST _(unlocking)_`) as well as inside (`(_aside_)`), span `_italics_` across multi-line songs, embed multi-line `[Illustration: ...]` captions inside speeches, and leave stray superscript endnote digits at line ends (`CHORUS OF ANGELS.32`). Accept optional underscores around parentheticals (`_?\([^)]+\)_?`), strip `_` across full blocks and multi-line `[Illustration...]` spans, audit the parsed output for embedded ALL-CAPS speaker headers and stray digits before finalizing, and consolidate dozens of single-speech crowd/intermezzo cameos into gender-matched ensemble roles (preserving `[Role Name]` prefixes) rather than minting 50+ one-line characters.
- **Translator Transliteration Variants & Per-Character Speaker Count Audits**: Public-domain translations (especially Russian/European editions such as Hogarth's *Dead Souls*, PG `#1081`) frequently transliterate names differently from modern spellings (`Korobotchka`/`Sobakevitch`/`Plushkin`/`Kostanzhoglo` vs. `Korobochka`/`Sobakevich`/`Pliushkin`). Always inspect actual name spellings in the raw source text and print per-character `speaker_counts` across both editions before finalizing so no cast member silently ends up with zero attributed lines.
- **IPC Voice Library Search Filters & Exact S3 Registry Read/Write Endpoints**: When replacing novelty/mismatched picks (e.g., `"Teacher for Kids"`, `"Ancient Vampire Lord"`, `"Ancient Wizard"`, `"Wildlife Narrator"`, `"Adam Noir"`, `"Friendly Imaginary Character"`, or mismatched accents/tones) via `/tmp/novel-navigator-import-ipc.sock`, send a JSON **`POST`** (not `GET`) to `/internal/tts/elevenlabs/search-library` omitting `category` filters (query with `gender`, `accent`, `age`, `language`, `search`, `page_size`). Before writing overrides, fetch the current full registry via **`GET http://127.0.0.1:3000/api/s3/get?key=metadata%2Fall_voice_assignments.json`** (there is no `GET /internal/s3/voice-registry` route on the IPC socket), verify zero duplicate `voiceId`s within the book, and **`POST`** the full merged registry object to `/internal/s3/voice-registry` on `/tmp/novel-navigator-import-ipc.sock`.
- **Trailing Indented Tables of Contents, Footnoted Chapter Headers & First/Last-Line Audits**: Some Project Gutenberg editions (e.g., *The Red and the Black*, PG `#44747`) place an indented `CONTENTS` block *after* `THE END.` at the bottom of the file and attach footnote markers to final untitled chapter headers (`CHAPTER LXXII[1]`..`LXXV`). Strip trailing `(?m)^\s*CONTENTS\s*\n+` before chapter splitting, allow optional `(?:\[\d+\])?` on chapter header regexes, and always print the **first and last dialogue lines** of every parsed edition before recording page counts so trailing TOCs or colophons never leak into the closing chapter.
- **18th-Century Letterspaced Headers & Micro-Chapter Grouping**: Older Gutenberg editions (e.g., *Tristram Shandy*, PG `#1079`) use letterspaced typography (`C H A P.   I`, `M r.   P I T T.`, `S I R,`, `T H E   A U T H O R.`) and hundreds of micro-chapters (including intentional one-line joke chapters). Match `C\s*H\s*A\s*P\.?`, normalize letterspaced salutations so TTS reads words naturally instead of spelling out letters, and group micro-chapters into balanced thematic chapters while preserving 100% of verbatim text.
- **Batch Structure Checksum Updates**: `skills/import_book/scripts/update_structure_hashes.ts` accepts one or multiple `<book-id>` positional arguments (or `--all`) and updates all specified entries in `src/data/novelPageCounts.ts` in one pass.
- **Dynamic Queue Scoring Parity (`authorBibliographies`)**: `skills/import_book/scripts/next_queued_book.ts` hydrates dynamic Greatest Books scores from Firestore `authorBibliographies/{authorSlug}` via per-author REST `GET` requests (matching `firestore.rules`, which permits `get` and denies `list`) and registers them via `registerPersistedGreatestBooksScores(...)` before sorting—keeping CLI queue selection 100% aligned with `ImportQueueModal`.

