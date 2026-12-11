---
name: import-book
description: >
  Antigravity-native end-to-end workflow for importing a book into the Visual
  Novel Books library (novel-navigator-v2) from the live Firestore import queue
  or a named title. Requires live ElevenLabs API and real AWS S3 credentials
  (blocks offline imports). Covers preflight credential gating, copyright &
  content-safety guardrails, gzipped JSON authoring, Shakespeare modernText,
  cover-art-only generation (gemini-3.1-flash-lite-image / gemini-nano-banana-3)
  with Pillow/ImageMagick optimization, live ElevenLabs Voice Library casting &
  S3 sync, curated
  NOVEL_SHORT_OVERVIEWS, dialog counts & structure checksums, Greatest Books &
  Greatest Authors scoring, CLI validation, S3 static-asset offloading
  (sync_static_assets.ts --clean) so production builds stay well under 250 MB,
  and Cloud SQL unified search indexing (chapters, scenes, full text, character
  profiles, and semantic embeddings via index_book_search.ts).
  Don't use for generating or backfilling thematic backgrounds (use
  generate-thematic-backgrounds) or committing/pushing changes alone (use
  publish-library-update).
---

# Antigravity Skill: Import Book (`novel-navigator-v2`)

Use this skill whenever adding a new book to the library (staging `data/novels/<book-id>/` and `static-media/images/covers/` before syncing & offloading to AWS S3 via `sync_static_assets.ts --clean`, plus registering `src/data/novels/metadata.ts`, `src/data/novelShortOverviews.ts`, `src/data/thematicBackgrounds.ts`, `src/lib/voiceMatcher.ts`, `src/data/novelPageCounts.ts`, `src/data/greatestBooksScores.ts`, and `src/data/greatestAuthorsScores.ts`).

This skill is tailored to **Google Antigravity** (remote Linux VM or local workstation, `generate_image` artifact output, `view_file` visual QA, Python Pillow / ImageMagick cover optimization, `<artifactDir>/scratch/` for temporary builder scripts, and CLI validation via `npm run lint` / `npm run build`). It reuses the repo's shared scripts under `skills/import_book/scripts/`.

--------------------------------------------------------------------------------

## 0. Mandatory Preflight Gate (Live ElevenLabs + S3 Required) & Queue Selection

> **HARD REQUIREMENT — NO OFFLINE IMPORTS**: Book imports are **only allowed** when the local app server (`http://127.0.0.1:3000`) is running with **both live ElevenLabs API credentials** (full public Voice Library access) **and real AWS S3 credentials** (`s3Configured: true`, not the `s3_local` emulator). **Never** fall back to harvesting voice IDs from local `data/novels/*/characters.json.gz` files.

1. **Ensure dependencies exist** (in a fresh VM, `bun.lock` uses lockfileVersion 2 which may fail on older `bun`; use `npm ci` with `package-lock.json`):
   ```bash
   test -d node_modules || npm ci
   ```
2. **Verify live ElevenLabs + S3 credentials BEFORE acquiring text or generating cover art**:
   - If the server is not yet listening on `http://127.0.0.1:3000` and credentials are configured in `.env` or the shell environment (`ELEVENLABS_API_KEY`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_BUCKET_NAME`), start it first via `run_command` (`npm run dev`, `IsDaemon: true`).
   - Run the preflight gate script:
     ```bash
     npx tsx skills/import_book/scripts/check_import_prereqs.ts
     ```
   - **If `check_import_prereqs.ts` exits non-zero, STOP IMMEDIATELY.** Do not fetch text, generate cover art, or edit catalog files. Report the missing ElevenLabs/S3 prerequisites and instruct the user to run the import on a machine where live ElevenLabs and AWS S3 credentials are active.
3. **If no specific title was named**, query the live Firestore `importQueue` (fetches **only** live `queued` / `in_progress` docs—never merging deleted seed entries back in—hydrates dynamic scores from Firestore `authorBibliographies/{authorSlug}`, filters out books already in `NOVELS_METADATA` and content-safety ineligible titles, and orders by `in_progress` → `queued`, Greatest Books score descending, `high` → `normal` → `low` priority, then oldest `createdAt`):
   ```bash
   npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15
   # or for machine-readable output:
   npx tsx skills/import_book/scripts/next_queued_book.ts --json --limit 15
   ```
4. Check whether `<book-id>` already appears in `src/data/unimportedRelatedCatalog.ts` so your kebab-case `<book-id>` matches it for automatic related-book deduplication.

--------------------------------------------------------------------------------

## 1. Copyright Verification, Content Safety & Source Acquisition

1. **Public Domain Works** (published before 1930 in the US, or verified public-domain translations):
   - Follow strict source priority starting with **Standard Ebooks** (`https://standardebooks.org/`):
     1. **Standard Ebooks EPUB first** (`https://standardebooks.org/ebooks?query=<title+author>` → `/ebooks/<author>/<title>/downloads/<author>_<title>.epub?source=download`, following `<meta http-equiv="refresh" ... ?download-token=...>`) — proofread modern typography, zero Gutenberg header/footer boilerplate, and clean EPUB 3 semantic tags (`epub:type="bodymatter"`, `role="doc-chapter"`, `<hgroup>`, `toc.xhtml`, OPF metadata) parsed accurately via `server/epubParser.ts` (`parseEpubBuffer()`, stripping `noteref`/`pagebreak`/`<figure>`, `\ufeff`, `\u200a`).
     2. **Project Gutenberg raw UTF-8 `.txt` second** (`/cache/epub/<ID>/pg<ID>.txt` or `/files/<ID>/<ID>-0.txt`, falling back to mirror `gutenberg.pglaf.org` on HTTP `503`), or clean public-domain editions from **Wikisource** / **Internet Archive** when Standard Ebooks does not carry the title.
     3. **HTML third** (MIT Shakespeare `https://shakespeare.mit.edu/<play>/full.html`, Gutenberg HTML) when neither Standard Ebooks EPUB nor clean `.txt` is available, or as a fallback for verse plays / multi-speaker drama where explicit HTML tags clarify speakers.
   - When falling back to Project Gutenberg `.txt`, strip Gutenberg header/footer banners, `[Illustration: ...]` blocks, ASCII tables, inline `[N]` footnote markers + indented editorial footnote blocks, and `_italics_` markers while preserving **100% verbatim prose/verse** in `unabridged.json.gz`.
   - **Gutenberg Fallback Guardrails**:
     - `www.gutenberg.org` frequently returns HTTP `503` in cloud VMs—fall back directly to `https://gutenberg.pglaf.org/cache/epub/<ID>/pg<ID>.txt`.
     - Match chapter/part headings with explicit newline boundaries (e.g., `\nChapter I\n`, allowing optional footnote markers `(?:\[\d+\])?`) rather than bare substrings like `find("Chapter I")`, strip trailing indented `CONTENTS` blocks placed after `THE END.`, and always print/verify the **first and last dialogue lines** of every parsed edition against the source text.
2. **User-Supplied Local Text / EPUB**:
   - Check `/home/antigravity/upload/` or workspace files; parse `.epub` semantically via `server/epubParser.ts` or `.txt`/`.html` directly.
3. **Copyrighted Post-1930 Works (without user-supplied text)**:
   - **Never** fabricate verbatim quotes or claim an adaptation is verbatim text.
   - Author an **original dramatized visual-novel adaptation** with an explicit `Editorial Note:` as the very first `'narrator'` line in **both** `unabridged.json.gz` and `abridged.json.gz`, clear disclosure in `src/data/novels/metadata.ts`, and a verified **`originalPageLength`** integer (standard published print page count of the original work via Google Search grounding).
4. **Content Safety Guardrail**:
   - Never author dramatized visual-novel scenes or illustrations depicting sexual exploitation or abuse of minors (e.g., *Lolita*). `next_queued_book.ts` skips such ineligible titles automatically.

--------------------------------------------------------------------------------

## 2. Build Compact Novel JSON (`data/novels/<book-id>/*.json.gz` → AWS S3)

Store scratch builder scripts in `<artifactDir>/scratch/` (never leave temporary build scripts in the repo). Stage `.json.gz` files locally under `data/novels/<book-id>/` during import so `assign_voices.ts`, `update_structure_hashes.ts`, and `validate_book.ts` can process them, then offload them to AWS S3 (`novel-data/<book-id>/*.json.gz`) and remove the local copies in Step 8 via `sync_static_assets.ts --clean` so production builds stay well under 250 MB. Never place book data under `public/` or `src/`—`server.ts` serves `/data/novels/:novelId/:fileName` from local disk if staged or transparently from S3 with LRU caching and gzip passthrough, and `src/data/bookData.ts` loads any ID registered in `NOVELS_METADATA` automatically.

### A. `characters.json.gz` (`Record<string, Character>`)
- Must be a **keyed JSON object** (`Record<string, Character>`)—never a JSON array.
- Include `'narrator'` plus every speaking character (audit per-character `speaker_counts` across both editions so no cast member silently has zero lines, especially with translator transliteration variants).
- `gender` must strictly be `'male'` or `'female'` (or omitted for non-human spirits)—never `'neutral'`.
- Include `id`, `name`, `color`, `description`, `personality`, `relationships`, `significance`, and `isMain: true` on **Principal Figures** (typically the top 4–6 central roles; `isMain: true` also determines which characters receive portrait sprites in the import/reimport harnesses).
- Lead sentence of `description` should describe the character themselves with clean age words (`"young"`, `"teenage"`, `"middle-aged"`, `"elderly"`) rather than hyphenated `*-year-old` forms; keep `description`, `personality`, `relationships`, and `significance` rich and accurate because `index_book_search.ts` indexes all four fields into Cloud SQL `book_characters` for global character profile search.
- Every character must have a real 15+ alphanumeric ElevenLabs `voiceId`, human-readable `voiceName`, and `voiceProvider: "ElevenLabs"` (see Step 6).

### B. `unabridged.json.gz` & `abridged.json.gz` (`Chapter[]`)
- Must be **top-level JSON arrays** matching `Chapter[]`—never wrapped in `{ "chapters": [...] }`.
- Sequential 1-indexed numeric `chapter.id` (`1, 2, 3...`).
- **Numeral-free thematic titles** on all chapters and scenes:
  - No digits (`0–9`), no `"Chapter One"`, no Roman numerals (`I`, `II`, `IV`...), and **no standalone uppercase `"I"`** (matches validator `\bI\b`).
  - No generic placeholders (`Opening Passage`, `Closing Passages`, `Continuation`, `Scene ...`, `Passage ...`, `Section ...`, `Part ...`).
- Globally unique `scene.id` across each edition (e.g., `<prefix>-scene-1-1`, `<prefix>-ab-scene-1-1`).
- **Scene length**: strictly `1 <= scene.dialogue.length <= 20` (prefer 10–17 balanced beats, `<= ~460` chars per beat for smooth Visual Stage & Stacked Reader pacing). Each `DialogueLine` uses `{ characterId, text, emotion?, modernText? }`—never `speaker` or `expression`.
- Every `scene.background` must be a semantic snake_case key registered in `NOVEL_THEMES['<book-id>']`, paired with vivid `backgroundDescription` and concise string `precedence`.
- **Abridged edition**: crisp condensed arc (~4–12 chapters, 40–110 total dialogs, 10–25 min reading time) using matching `characterId`s.
- **Shakespeare / Early Modern Verse Plays**:
  - Provide accurate `modernText` on **every single `DialogueLine`** (including `'narrator'` stage directions, songs, and epilogues) in both editions.
  - Add `<book-id>` to `SHAKESPEARE_IDS` in `skills/import_book/scripts/validate_book.ts`.
  - Scrub Moby/Globe OCR glitches, handle `_(stage)_` / multi-line `[Illustration:]` / endnote digits, fix untagged `<i>... sings</i>` speaker changes, handle unison lines and unclosed EOF blockquotes.

Compress all three files with `gzip -9 -f` (`characters.json.gz`, `unabridged.json.gz`, `abridged.json.gz`) after voice assignment and ensure no uncompressed `.json` duplicates remain (`validate_book.ts` rejects leftover `.json` files).

--------------------------------------------------------------------------------

## 3. Generate Cover Art Only (Antigravity `generate_image`)

Antigravity's `generate_image` tool uses current Gemini image generation (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`) and saves outputs to the **artifact directory** (`<appDataDir>/brain/<conversation-id>/<ImageName>_<timestamp>.jpg`), **not** `src/assets/images/`.

- **Cover Art Only (No Backgrounds During Import)**: Generate **only the book's 3:4 cover art** (1 `generate_image` call per book). Do **not** generate 16:9 thematic background plates during import—this conserves image-generation quota while deferring bespoke background generation to `generate-thematic-backgrounds`.
- If a call returns `429` / `RESOURCE_EXHAUSTED`, **stop immediately without retrying** (a cover image is required by `validate_book.ts` for every book).
- If a tool call is interrupted mid-write, inspect the artifact directory and remove any 0-byte leftover files before continuing.
- **Never edit source files in the same turn as `generate_image`**—wait for the returned artifact path first.

### Cover Art & Thumbnail (`AspectRatio: "3:4"`)
- `ImageName`: max 3 words, snake_case (e.g., `the_stranger_cover`).
- Mandatory prompt clauses:
  - Classic book cover art (`An evocative, iconic classic book cover illustration for "<Title>" by <Author>...`) aligned with the app's **Nano Banana 2 Lite / Nano Banana 3** cover style (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`), **with the exact book title and author name elegantly displayed in classic serif book-cover typography** integrated harmoniously into the upper/lower composition (matching `server.ts` `/api/admin/generate-novel-cover`).
  - `"Full-bleed digital literary illustration filling 100% of the 3:4 rectangular frame cleanly edge-to-edge with zero outer white margins, zero physical canvas edge, zero borders, zero picture frame, and zero artist signatures/watermarks."`
- Optimize with **Python Pillow (`PIL.Image`)** (or ImageMagick `convert` if Pillow is unavailable) into **both** the full cover (`static-media/images/covers/<book-id>.jpg`) and the compact list/modal thumbnail (`static-media/images/covers/thumbs/<book-id>.jpg`, consumed by `resolveCoverThumbnail` and strictly verified by `validate_book.ts` before S3 sync):
  ```python
  from PIL import Image
  im = Image.open(src).convert("RGB")
  # Optional: if a thin outer border or corner signature appears, crop cleanly first
  # w, h = im.size; im = im.crop((int(w * 0.03), int(h * 0.03), int(w * 0.97), int(h * 0.97)))
  full = im.copy()
  full.thumbnail((600, 900), Image.Resampling.LANCZOS)
  full.save(f"static-media/images/covers/{book_id}.jpg", "JPEG", quality=78, optimize=True, progressive=True)

  thumb = im.copy()
  thumb.thumbnail((200, 300), Image.Resampling.LANCZOS)
  thumb.save(f"static-media/images/covers/thumbs/{book_id}.jpg", "JPEG", quality=72, optimize=True, progressive=True)
  ```
- Call `view_file` on `static-media/images/covers/<book-id>.jpg` to visually verify **100% exact spelling of the title and author**, well-filled upper/lower composition, full-bleed framing, and zero outer borders or faux signatures (crop and re-save if a thin edge margin or corner signature appears).
- **Character Portrait Sprites (Harness Policy)**: When character portrait sprites (`novels/<book-id>/sprites/<charId>.jpg`) are generated via the shared import/reimport harnesses (`selectSpriteTargetCharacterIds`), portraits are generated **only for Principal Figures (`isMain: true`)**, prioritized by speaking frequency and capped at `MAX_SPRITES_PER_BOOK = 15`, skipping supporting figures and `'narrator'` (while preserving existing S3 sprites at `$0` on reimports).

--------------------------------------------------------------------------------

## 4. Register Metadata & Short Overview (`src/data/novels/metadata.ts`, `src/data/novelShortOverviews.ts`)

1. Append a `NovelMetadata` entry to `NOVELS_METADATA`:
   - Required fields: `id`, `title`, `author`, `year`, `description`, `coverImage: '/images/covers/<book-id>.jpg'`, `accentColor`, `homepage`, `wikipediaUrl`, `wikidataId`, `openLibraryWorkId`, `goodreadsRating`, `goodreadsUrl`, `stylePrompt`, `abridgedEstimate`, `unabridgedEstimate`, `genre`, `mood`, `allowedVersions: ['unabridged', 'abridged']`, `hideChapterNumbering: true`, `importedAt`.
   - **Translator (`translatedBy`)**: Whenever the edition is an English translation of a non-English work, populate `translatedBy` with the verified translator's canonical name (extracted from Standard Ebooks URL slugs, Gutenberg headers/Gutendex, front matter, or verified against the opening text; omit for works originally written in English).
   - **Original Page Length (`originalPageLength`) & 50% Adaptation Sizing**: For every adapted / editorial-adaptation book, resolve `originalPageLength` (integer `15`–`10000`) *before* outlining via the **two-stage lookup** (`lookupOriginalPageLengthWithGrounding` / `lookupOriginalPageLengthsBatchWithGrounding` / `researchAdaptationMaterial`): free Wikidata + English Wikipedia Infobox + Open Library median first pass, followed by batched Google Search–grounded Gemini fallback (10 books/call in batch backfill via `POST /internal/catalog/backfill-original-page-length`). Use `computeAdaptationLengthPlan(originalPageLength)` to scale chapters (`3–36`), scenes/chapter (`3–7`), and lines/scene (`7–22` at `45–75` words/entry) so the full adaptation targets **50% of the original book's print page length** (at 250 words/page). Omit `originalPageLength` on verbatim public-domain editions.
   - **Canonical Work Authority IDs (`wikidataId`, `openLibraryWorkId`) & `wikipediaUrl`**: Always preserve any `wikidataId` (`Q...`) and `openLibraryWorkId` (`OL...W`) already attached to the queue item or existing book, and resolve missing values via `server/workAuthorityResolver.ts` (Wikidata/Open Library/Wikipedia — never invent or guess IDs). Verify `goodreadsRating` and `goodreadsUrl` via `google_search` rather than guessing; keep `homepage` pointing to the canonical source edition URL (Standard Ebooks / Gutenberg / Wikisource) and `wikipediaUrl` pointing to the English Wikipedia article.
   - **Genre Discipline (Zero Singletons)**: Use **only** genres from the audited 25-genre taxonomy:
     `Literary Fiction`, `Philosophical Fiction`, `Drama`, `Philosophy`, `Satire`, `Modernist`, `Tragedy`, `Romance`, `Coming-of-Age`, `Russian Literature`, `Adventure`, `Nonfiction`, `Epic`, `Psychological Fiction`, `Religious`, `Dystopian`, `Mystery`, `Fantasy`, `Historical Fiction`, `Science Fiction`, `Expressionist`, `Folklore`, `Political Science`, `Mythology`, `Gothic Fiction`.
2. **Curated Book Premise (`src/data/novelShortOverviews.ts`)**:
   - Add `'<book-id>': '<premise>'` to `NOVEL_SHORT_OVERVIEWS`. **Preserve existing premises first**: reuse a meaningful (non-boilerplate) premise verbatim from the Firestore queue item (`next_queued_book.ts` `premise` / `notes`), an existing `NOVEL_SHORT_OVERVIEWS['<book-id>']` entry (on reimports), or `src/data/greatestBooksListPremises.ts` (adjusting only if needed to satisfy `validate_book.ts`'s 7–22 word and zero-boilerplate rules). Only author a new ~10–15 word standalone premise (no character names, no author names, no award/edition boilerplate) when no meaningful premise already exists.

--------------------------------------------------------------------------------

## 5. Wire Thematic Background Keys (`src/data/thematicBackgrounds.ts`)

Add `'<book-id>'` inside `NOVEL_THEMES`:
- Map **every** semantic `scene.background` key used in `abridged.json.gz` / `unabridged.json.gz` **and** `default` strictly to that book's own cover (`"/images/covers/<book-id>.jpg"`).
- This ensures `skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py` tracks all named keys cleanly for a dedicated `generate-thematic-backgrounds` pass (which generates and syncs plates to S3 `backgrounds/fallbacks/<book-id>/`).
- **Never** reuse another book's S3 or local background URLs.

--------------------------------------------------------------------------------

## 6. Assign ElevenLabs Voice Library Voices & Sync S3 (Live Required)

1. **Register culture in `src/lib/voiceMatcher.ts`**: Add `'<book-id>': '<culture>'` to `NOVEL_CULTURE_MAP` (`'british'`, `'american'`, `'russian'`, `'french'`, `'german'`, `'spanish'`, `'irish'`, `'indian'`, `'classical'`, or `'european'`).
2. **Run the live Voice Library assignment and S3 sync script** (with the local server running on `http://127.0.0.1:3000` and verified by `check_import_prereqs.ts`; run **sequentially** when importing multiple books to prevent concurrent read-modify-write races on S3):
   ```bash
   npx tsx skills/import_book/scripts/assign_voices.ts <book-id>
   ```
   - `assign_voices.ts` verifies `s3Configured: true`, harvests the full live ElevenLabs public Voice Library pool (~2,000–3,000+ voices), accounts for cross-novel usage from S3 `metadata/all_voice_assignments.json`, writes `voiceId` / `voiceName` / `voiceProvider: "ElevenLabs"` to `characters.json.gz`, and syncs the updated registry back to S3.
   - **Never** fall back to local offline voice harvesting if `assign_voices.ts` fails; fix the live ElevenLabs/S3 connection or abort the import.
   - **Never** call `/api/tts/elevenlabs/add-shared-voice`—Voice Library IDs synthesize directly without consuming custom slots.
3. **Mandatory Cast Audit & IPC Override Pattern**:
   - Inspect every emitted `voiceName` and replace novelty/mismatched picks (sleep/affirmation/holiday/monster/cartoon/ad-jingle/gamer names or age mismatches) by sending a JSON `POST` to `/internal/tts/elevenlabs/search-library` on `/tmp/novel-navigator-import-ipc.sock` (omitting `category`; query with `gender`, `accent`, `age`, `language`, `search`, `page_size`).
   - Update **both** local `characters.json.gz` and S3: first fetch the full registry via `GET http://127.0.0.1:3000/api/s3/get?key=metadata%2Fall_voice_assignments.json`, verify zero duplicate `voiceId`s within the book, and `POST` the merged registry to `/internal/s3/voice-registry` on `/tmp/novel-navigator-import-ipc.sock`.

--------------------------------------------------------------------------------

## 7. Register Dialog Counts, Structure Checksums & Greatest Books / Authors Scores

1. **Dialog Counts & Structure Checksums (`src/data/novelPageCounts.ts`)**:
   - The UI labels entries as **dialogs** (while the internal symbol remains `NOVEL_PAGE_COUNTS`). Compute exact canonical totals (`sum(scene.dialogue.length) + chapters.length` for each edition, accounting for `bookData.ts` chapter intro slides) and add:
     ```ts
     '<book-id>': { abridged: <abrTotal>, unabridged: <unabrTotal>, total: <unabrTotal> }
     ```
   - **Mandatory**: Run the structure checksum updater (accepts one or more `<book-id>`s or `--all`) to record `abridgedHash`, `unabridgedHash`, `abridgedBookPages`, and `unabridgedBookPages`—`validate_book.ts` enforces exact checksum parity and the client uses those hashes/versions to bust browser caches cleanly on reimports:
     ```bash
     npx tsx skills/import_book/scripts/update_structure_hashes.ts <book-id>
     ```
2. **Book Score (`src/data/greatestBooksScores.ts`)**:
   - Insert `'<book-id>': <score>` (integer `1`–`100`) at its canonical rank position inside `GREATEST_BOOKS_SCORES` (key order is the tie-breaker; `GREATEST_BOOKS_TITLE_SCORES` does not satisfy `validate_book.ts`):
     - **99–93**: Apex world classics & foundational sacred/philosophical works
     - **92–87**: Enduring literary & intellectual landmarks
     - **86–78**: Major classics & acclaimed modern works
     - **77–68**: Notable, specialized, contemporary, or regional works
3. **Author Score (`src/data/greatestAuthorsScores.ts`)**:
   - Check whether the author (normalized lowercase name) exists in `GREATEST_AUTHORS_SCORES`. If they appear on `https://thegreatestbooks.org/authors/view/condensed` and are missing, insert `'normalized author name': <score>` in canonical rank order (and add any spelling/transliteration alias to `AUTHOR_NAME_ALIASES` if needed).

--------------------------------------------------------------------------------

## 8. Validate, Sync to AWS S3, Index Search, Build & Verify Queue Progression

Run all checks via `run_command` and confirm exit code `0`:

```bash
npx tsx skills/import_book/scripts/validate_book.ts <book-id>
npx tsx skills/import_book/scripts/sync_static_assets.ts --clean
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>
npm run lint
npm run build
python3 skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py | head -n 30
npx tsx skills/import_book/scripts/next_queued_book.ts --limit 15
```

Confirm:
- `validate_book.ts <book-id>` prints `OK "<book-id>": ... bookScore=... authorScore=...` (verifying `.json.gz` shapes, zero leftover `.json`, full cover + `thumbs/` JPEG, numeral-free titles, `<= 20` dialogs/scene, valid ElevenLabs voices, `modernText` on Shakespeare/verse plays, 25-genre zero-singleton taxonomy, exact `NOVEL_PAGE_COUNTS` + `abridgedHash`/`unabridgedHash` checksums, `NOVEL_SHORT_OVERVIEWS` premise, and `GREATEST_BOOKS_SCORES`)
- `sync_static_assets.ts --clean` uploads `novel-data/<book-id>/*.json.gz`, `covers/<book-id>.jpg`, and `covers/thumbs/<book-id>.jpg` to S3, deletes the local staged copies so production deployments stay well under 250 MB, and verifies live HTTP `200` S3 serving on `http://127.0.0.1:3000`
- `index_book_search.ts <book-id>` indexes `indexed_books`, `book_sections` (chapters & scenes), `book_passages` (full text + `modernText`), `book_characters` (character profiles), and semantic passage embeddings (`gemini-embedding-2`) into Cloud SQL so the new book is immediately searchable in the top unified search bar (if running in a workstation/VM without `SQL_*` env vars, note that Cloud SQL indexing should be run from an environment with Cloud SQL access via `npx tsx skills/import_book/scripts/index_book_search.ts <book-id>`)
- Zero TypeScript (`tsc --noEmit`) and Vite production build errors (keep `dist/` excluded from `.dockerignore`)
- Zero orphaned files in `src/assets/images/` (only `stage_texture_*` files remain)
- `next_queued_book.ts` advances past `<book-id>` to the next pending title

--------------------------------------------------------------------------------

## Key Parsing & Cast Pitfalls

- **Conservative Speech Attribution**: Never rely on ambiguous pronoun verbs (`"he cried"`) or prepositional addressees (`"said he to Emma"` must not attribute to Emma). Handle unaccented/transliterated translator name variants and audit `speaker_counts` before finalizing.
- **Unchaptered Stream-of-Consciousness Prose**: Preserve 100% verbatim prose while splitting into natural spatial/temporal chapters, protecting honorifics (`Mr.`, `Mrs.`, `Dr.`, `St.`, `Miss`) before sentence splitting.
- **18th-Century Letterspaced Headers & Micro-Chapters**: Match `C\s*H\s*A\s*P\.?`, normalize letterspaced salutations (`S I R,`, `T H E   A U T H O R.`) so TTS reads words naturally, and group micro-chapters into balanced thematic chapters while keeping verbatim text intact.
- **Illustrated Gutenberg Plays**: Strip underscores around parenthetical stage directions (`_?\([^)]+\)_?`), multi-line `[Illustration: ...]` blocks, and stray superscript endnote digits; consolidate one-line crowd/masque cameos into gender-matched ensemble roles rather than minting 50+ single-line characters.
