# Importing New Books Process

This repository includes a project-level book import skill at `skills/import_book/SKILL.md`, a preflight gate at `skills/import_book/scripts/check_import_prereqs.ts`, a queue reader at `skills/import_book/scripts/next_queued_book.ts`, a voice auto-matcher script at `skills/import_book/scripts/assign_voices.ts`, a structure checksum updater at `skills/import_book/scripts/update_structure_hashes.ts`, an automated validator at `skills/import_book/scripts/validate_book.ts`, an S3 static-asset sync/cleanup script at `skills/import_book/scripts/sync_static_assets.ts`, and a Cloud SQL search indexing helper at `skills/import_book/scripts/index_book_search.ts`.

---

## Core Architectural Patterns

1. **On-Demand Gzipped JSON + AWS S3 Static Asset Offloading (`novel-data/<book-id>/*.json.gz`)**:
   `src/data/bookData.ts` automatically fetches `/data/novels/<book-id>/{characters,abridged,unabridged}.json` at runtime for any book registered in `NOVELS_METADATA`. `server.ts` serves `/data/novels/:novelId/:fileName`, `/images/covers/*`, `/images/covers/thumbs/*`, and `/audio/*` from local disk when staged, otherwise transparently from **AWS S3** (`novel-data/*`, `covers/*`, `covers/thumbs/*`, `ambient-audio/*`) with LRU caching, ETag/304, gzip passthrough, and HTTP Range streaming. After validation, run `sync_static_assets.ts --clean` to upload and remove local staged copies so production builds stay well under the 250 MB limit (~60 MB). Do **not** manually edit `bookData.ts` when adding a new book.
2. **Direct ElevenLabs Voice Library Playback (Zero Custom Slot Consumption)**:
   ElevenLabs public Voice Library voices (`POST /api/tts/elevenlabs/search-library`) synthesize directly via `POST /api/tts/elevenlabs` by `voice_id` without calling `add-shared-voice` and without consuming account voice slots. Every character in `characters.json.gz` must carry a real ElevenLabs `voiceId` (15+ alphanumeric chars), a human-readable `voiceName`, and `voiceProvider: "ElevenLabs"`. Runtime playback resolves `voiceIdOverrides[id] || character.voiceId` immediately, backed by S3 `metadata/all_voice_assignments.json`.
3. **Reader Pacing, Intro Slides & Motion Transitions**:
   `bookData.ts` injects 1 intro slide per chapter (`totalDialogs = sum(scene.dialogue.length) + chapters.length`, displayed as **dialogs** in the UI). Visual Stage Reader (`DialoguePageTurn.tsx`) and Stacked Reader (`StackedReaderView.tsx`) animate transitions keyed on `(chapterIndex, sceneIndex, dialogueIndex)`, and render parallel Modern English automatically whenever `DialogueLine.modernText` is present.
4. **Cover-Only Import, S3 Thematic Backgrounds & Active Gemini Models**:
   During import, generate **only the book's cover art** (`static-media/images/covers/<book-id>.jpg` + `static-media/images/covers/thumbs/<book-id>.jpg`) and map every `scene.background` key + `default` inside `NOVEL_THEMES['<book-id>']` (`src/data/thematicBackgrounds.ts`) to `"/images/covers/<book-id>.jpg"`. Bespoke 16:9 S3 thematic background plates (`backgrounds/fallbacks/<book-id>/<key>.jpg`) are generated separately via `generate-thematic-backgrounds`. Runtime Gemini calls use `gemini-4-hydrogen` (text/prompting), `gemini-3.1-flash-lite-image` / `gemini-nano-banana-3` (images), and `gemini-omni-1.2-flash` (`v1beta` cover animation).

---

## 0. Mandatory Preflight Gate & Queue Selection

Book imports require the local server (`http://127.0.0.1:3000`) to be running with **both live ElevenLabs API credentials and real AWS S3 credentials (`s3Configured: true`)**. Never run offline imports.

```bash
npx tsx skills/import_book/scripts/check_import_prereqs.ts
npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15
```

---

## 1. Choose the Source Strategy

- **Public-Domain Books & Plays**: Strictly prioritize **Standard Ebooks EPUB first** (`https://standardebooks.org/ebooks?query=...` → `/downloads/<author>_<title>.epub?source=download`, following `<meta http-equiv="refresh" ... ?download-token=...>` and parsing semantically via `server/epubParser.ts`), **Project Gutenberg raw UTF-8 `.txt` second** (`/cache/epub/<ID>/pg<ID>.txt` or official mirror `gutenberg.pglaf.org`), and **Wikisource / Internet Archive / HTML third** (e.g. MIT Shakespeare `shakespeare.mit.edu`). Preserve **100% of the verbatim prose or verse** in the Unabridged edition—splitting into chapters, scenes, and speaker/narrator lines without skipping paragraphs, songs, or epilogues.
- **User-Supplied Books**: Parse local `.epub` semantically via `server/epubParser.ts` or local `.txt`/`.html` directly.
- **Post-1930 Copyrighted Works (Maximally Expanded Editorial Adaptation)**: Never quote or reproduce verbatim copyrighted prose. Author a maximally expanded, transformative original dramatized visual-novel adaptation (`ADAPTATION_BOUNDS`: **6–24 chapters**, default **18**; **5–7 scenes/chapter** × **12–18 lines/scene**; **10–18 characters**; two-stage scene blueprints with rolling chapter continuity) with an explicit `Editorial Note:` as line 1 of **both** `unabridged.json.gz` and `abridged.json.gz`, a genuinely distinct condensed abridged edition (~12–18% length), plus clear disclosure in `metadata.ts`.
- **Content Safety Guardrail**: Skip titles whose central plot involves sexual exploitation or abuse of minors (e.g., *Lolita*) from dramatized visual-novel adaptation; `next_queued_book.ts` automatically excludes them and advances to the next eligible queued book.

---

## 2. Build `data/novels/<book-id>/`

Create three compact JSON files using kebab-case `<book-id>` conforming to `src/types.ts`, then compress all three with `gzip -9 -f` after Step 6 so only `.json.gz` files remain:

1. **`characters.json.gz`** (`Record<string, Character>`)
   - Keyed JSON object (never an array); always include `'narrator'` plus every speaking character.
   - `gender` must be strictly `'male'` or `'female'` (or omitted, e.g., for ethereal/non-human spirits).
   - Provide concise, character-focused `description` and `personality` fields with clean age descriptors (`"young"`, `"middle-aged"`, `"elderly"`) so `src/lib/voiceMatcher.ts` accurately infers age and archetype.
   - Populate real ElevenLabs `voiceId`, `voiceName`, and `voiceProvider: "ElevenLabs"` via Step 6 (never legacy placeholders like `alloy`, `onyx`, or `pro`).
2. **`unabridged.json.gz`** & **`abridged.json.gz`** (`Chapter[]`)
   - Top-level JSON arrays conforming to `Chapter[]` (never wrapped in `{ "chapters": [...] }`).
   - Sequential 1-indexed integer chapter `id`s (`1, 2, 3...`).
   - **Numeral-free thematic titles** on all chapters and scenes (no digits `0–9`, no `"Chapter One"`, no `"Act I"`, no Roman numerals, and avoid standalone `"I"` which matches `NUMERAL_PATTERN`). Every scene title must reflect the specific concrete event, dialogue, or setting of that scene—never use generic placeholders such as `"Opening Passage"`, `"Closing Passages"`, `"Continuation"`, or `"The Whole Adventure"`.
   - **Scene cap & Speech chunking**: Every scene must have a unique `id`, a vivid `backgroundDescription` string, a concise `precedence` string, and `1` to `20` dialogue entries (`dialogue.length <= 20`) *after* separating spoken dialogue from narrative/stage directions (prefer balanced chunks of ~10–17 entries). Each `DialogueLine` uses `{ characterId, text, emotion?, modernText? }`.
   - **Verse Plays & `modernText`**: For Shakespeare and early-modern verse plays, provide a faithful `modernText` translation on **every** `DialogueLine` (including `'narrator'` stage directions, songs, and epilogues) in both editions and add the play ID to `SHAKESPEARE_IDS` in `skills/import_book/scripts/validate_book.ts`.
   - Every `scene.background` key must exist in `NOVEL_THEMES['<book-id>']`, and every `dialogue[i].characterId` must exist in `characters.json.gz`.

---

## 3. Cover Illustration & Thumbnail (1 Image Per Book)

Generate a single 3:4 full-bleed classic book cover illustration (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3` style, with the exact book title and author elegantly integrated in classic serif book-cover typography, zero white margins, zero physical canvas edges, and zero watermarks), optimize it into **both** files, and visually verify via `view_file`:

```text
static-media/images/covers/<book-id>.jpg         (600x900>, progressive JPEG q78)
static-media/images/covers/thumbs/<book-id>.jpg  (200x300>, progressive JPEG q72)
```

Remove ONLY the temporary generated cover file from `src/assets/images/` via `rm -f` (never delete `stage_texture_*` files).

---

## 4. Register Catalog Metadata & Short Overview (`src/data/novels/metadata.ts`, `src/data/novelShortOverviews.ts`)

Append a `NovelMetadata` object to `NOVELS_METADATA`:

- Include `id`, `title`, `author`, `year`, `description`, `coverImage: '/images/covers/<book-id>.jpg'`, `accentColor`, `homepage`, `wikipediaUrl`, `wikidataId`, `openLibraryWorkId`, `goodreadsRating`, `goodreadsUrl`, `stylePrompt`, `abridgedEstimate`, `unabridgedEstimate`, `genre`, `mood`, `allowedVersions: ['unabridged', 'abridged']`, **`hideChapterNumbering: true`**, and `importedAt`.
- **Translator (`translatedBy`)**: For translated non-English works, record the verified English translator (`translatedBy`) from Standard Ebooks URL metadata, Gutenberg/Gutendex headers, front matter, or edition verification (omit for original English-language works).
- **Canonical Work Authority IDs (`wikidataId`, `openLibraryWorkId`) & `wikipediaUrl`**: Preserve any existing/queued IDs and resolve missing `wikidataId` (`Q...`), `openLibraryWorkId` (`OL...W`), and `wikipediaUrl` via `server/workAuthorityResolver.ts` (never invent IDs).
- Assign genres strictly from the existing audited 25-genre taxonomy (zero singleton genres):
  `Literary Fiction`, `Philosophical Fiction`, `Drama`, `Philosophy`, `Satire`, `Modernist`, `Tragedy`, `Romance`, `Coming-of-Age`, `Russian Literature`, `Adventure`, `Nonfiction`, `Epic`, `Psychological Fiction`, `Religious`, `Dystopian`, `Mystery`, `Fantasy`, `Historical Fiction`, `Science Fiction`, `Expressionist`, `Folklore`, `Political Science`, `Mythology`, `Gothic Fiction`.
- Add `'<book-id>': '<premise>'` to `NOVEL_SHORT_OVERVIEWS` in `src/data/novelShortOverviews.ts`, **preserving** any meaningful (non-boilerplate) premise already on the import queue item (`next_queued_book.ts`), in `src/data/greatestBooksListPremises.ts`, or in `NOVEL_SHORT_OVERVIEWS` (for reimports); only author a new ~10–15 word standalone premise when none exists.

---

## 5. Wire Thematic Backgrounds (`src/data/thematicBackgrounds.ts`)

Add a `'<book-id>'` dictionary inside `NOVEL_THEMES` mapping every scene `background` key—and `default`—to that book's own cover (`"/images/covers/<book-id>.jpg"`). Never point a book to another book's S3 background URLs.

---

## 6. Assign ElevenLabs Voice Library Voices & Sync S3

1. Add `'<book-id>': '<culture>'` to `NOVEL_CULTURE_MAP` in `src/lib/voiceMatcher.ts` (`'british'`, `'american'`, `'russian'`, `'french'`, `'german'`, `'spanish'`, `'irish'`, `'indian'`, `'classical'`, or `'european'`).
2. With the dev server running on port 3000 (verified by `check_import_prereqs.ts`), run sequentially:

```bash
npx tsx skills/import_book/scripts/assign_voices.ts <book-id>
```

3. Audit every emitted `voiceName` (replace any novelty/gimmick/age-mismatched picks via the IPC socket `/tmp/novel-navigator-import-ipc.sock` and sync `metadata/all_voice_assignments.json`), then compress `characters.json`, `unabridged.json`, and `abridged.json` with `gzip -9 -f`.

---

## 7. Record Exact Dialog Counts (`src/data/novelPageCounts.ts`)

`bookData.ts` prepends 1 intro slide per chapter when rendering. Compute exact canonical dialog counts using:

```text
editionTotal = sum(scene.dialogue.length) + chapters.length
```

Add `'<book-id>': { abridged, unabridged, total: unabridged }` to `NOVEL_PAGE_COUNTS`, then compute and write structure checksums (`abridgedHash`, `unabridgedHash`, `abridgedBookPages`, and `unabridgedBookPages` — also used to append deterministic cache-busting version tags on bundle requests):

```bash
npx tsx skills/import_book/scripts/update_structure_hashes.ts <book-id>
```

---

## 8. Register Greatest Books & Greatest Authors Scores

1. **`src/data/greatestBooksScores.ts`**: Add `'<book-id>': <score>` (integer `1`–`100`) to `GREATEST_BOOKS_SCORES` at its canonical rank position (key insertion order is the tie-breaker for equal scores).
2. **`src/data/greatestAuthorsScores.ts`**: Verify the author is present in `GREATEST_AUTHORS_SCORES` (used for Import Queue author dropdown Score sorting and Available Novels Group-by-Author score sorting); add canonical entries from `https://thegreatestbooks.org/authors/view/condensed` if missing.

---

## 9. Validate, Sync to AWS S3, Index Search & Build

Run the automated import validator, sync and offload staged `.json.gz` + cover + thumbnail files to AWS S3 (`--clean` verifies live HTTP `200` S3 serving before removing local copies), index the book into Cloud SQL unified search (chapters, scenes, full text, character profiles, and semantic embeddings), then run TypeScript lint, Vite build, and queue verification:

```bash
npx tsx skills/import_book/scripts/validate_book.ts <book-id>
npx tsx skills/import_book/scripts/sync_static_assets.ts --clean
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>
npm run lint
npm run build
npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15
```
