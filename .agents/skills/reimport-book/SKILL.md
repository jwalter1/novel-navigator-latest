---
name: reimport-book
description: >
  Antigravity-native asset-preserving workflow for reimporting an existing book
  in the Visual Novel Books library (novel-navigator-v2) using Antigravity's
  built-in LLM & generate_image quota while delegating all deterministic harness
  stages (live prereq check, S3 preservation snapshot, 50% adaptation sizing
  plan, structural validation, ElevenLabs voice casting, principal-only sprite
  promotion, S3 sync, catalog update, stale asset cleanup, and PostgreSQL search
  re-indexing) to a single zero-LLM CLI runner (`reimport_cli.ts`).
---

# Antigravity Skill: Reimport Book (`novel-navigator-v2`)

Use this skill whenever reimporting an **existing** book in the library—especially the **Short Adaptations (`< 20%` of original book length)** or broken/truncated classics in the live Reimport Queue—so **Antigravity's subscription quota** handles all text authoring and any missing image generation while the local CLI handles every deterministic S3, ElevenLabs, catalog, and search-index step with **$0 Gemini API key spend**.

> **When to use `reimport-book` vs. `import-book`**:
> - Use **`reimport-book`** whenever `<book-id>` already exists in S3 `catalog-data/core-catalog.json.gz`.
> - Use **`.agents/skills/import-book/SKILL.md`** for brand-new titles not yet in the library.

--------------------------------------------------------------------------------

## Preservation Policy (Zero-Waste Reimport)

| Asset / Data Layer | Default Action |
|---|---|
| **Cover Art & Thumbnail** (`covers/<id>.jpg`, `covers/thumbs/<id>.jpg`) | **KEEP ($0)** unless `prepare` reports missing/corrupted cover or the user explicitly requests a new cover. |
| **Bespoke S3 Thematic Plates** (`backgrounds/fallbacks/<id>/*.jpg`) | **KEEP & REUSE KEYS** — assign newly built scenes to `preservedBespokeThemeKeys` from `prepare` so existing S3 plates stay wired. |
| **Character Sprites** (`novels/<id>/sprites/<charId>.jpg`) | **KEEP existing at $0; generate missing Principal Figures (`isMain: true`) ONLY** — preserve exact `characterId`s. Never generate sprites for supporting figures or `'narrator'`. |
| **ElevenLabs Voices** (`characters.json.gz` & `metadata/all_voice_assignments.json`) | **KEEP valid ElevenLabs `voiceId`s (15+ chars)** — `finalize` calls `assign_voices.ts` to fill missing/legacy slots only. |
| **Stale Cached Audio & Scene Overrides** (`novels/<id>/audio/*`, `novels/<id>/backgrounds/*`) | **CLEAR automatically** during `finalize` (while strictly preserving `sprites` and `voices` in `assignments.json`). |
| **Original Page Length & 50% Adaptation Target** | For adapted books, `prepare` computes `computeAdaptationLengthPlan(originalPageLength)` targeting **~50% of the original print page length** (at 250 words/page). |

--------------------------------------------------------------------------------

## 4-Step Antigravity Quota Workflow

### Step 1: Pick the Next Book from the Live Reimport Queue

Verify dependencies exist (`test -d node_modules || npm ci`) and ensure the dev server (`http://127.0.0.1:3000`) is running with live AWS S3 + ElevenLabs credentials. Then list pending books:

```bash
# All pending reimports (Critical -> High -> Short Adaptations / Legacy, sorted by Greatest Books score):
npx tsx skills/reimport_book/scripts/reimport_cli.ts queue --limit 20

# Focus exclusively on Short Adaptations (<20% of original page count):
npx tsx skills/reimport_book/scripts/reimport_cli.ts queue --short-only --limit 20
```

### Step 2: Run `prepare` to Snapshot Existing Assets & Compute 50% Target

```bash
npx tsx skills/reimport_book/scripts/reimport_cli.ts prepare <book-id>
# Or machine-readable JSON brief:
npx tsx skills/reimport_book/scripts/reimport_cli.ts prepare <book-id> --json
```

`prepare` automatically runs the live S3 + ElevenLabs preflight gate (`check_import_prereqs.ts`), saves `/tmp/reimport-snapshot-<book-id>.json`, and prints:
- `originalPageLength`, current adapted page count & `%`, and the exact **50% adaptation target plan** (`chapters`, `minScenesPerChapter..maxScenesPerChapter`, `minDialogsPerScene..maxDialogsPerScene`, `minWordsPerEntry..maxWordsPerEntry`, `targetPages`, `targetWords`).
- `coverNeedsRegeneration` (`false` → **0 cover image calls!**).
- `preservedBespokeThemeKeys` (exact `scene.background` keys backed by S3 plates that you must reuse).
- `preservedCharacterIds` (exact `characterId`s to preserve so existing sprites and ElevenLabs voices stay linked).
- `principalSpritePlan.missingPrincipalSpriteIds` (only `isMain: true` characters lacking an S3 portrait).

### Step 3: Author Draft JSON (and Missing Principal Art Only) Using Antigravity Quota

Stage your rebuilt files locally under `data/novels/<book-id>/`:
- `data/novels/<book-id>/characters.json` (`Record<string, Character>`)
- `data/novels/<book-id>/unabridged.json` (`Chapter[]`)
- `data/novels/<book-id>/abridged.json` (`Chapter[]`)

**Strict Authoring Rules**:
1. **Public-Domain Books (pre-1930 / verified PD translations)**:
   - Follow canonical source priority: **Standard Ebooks EPUB first** (parsed semantically via `server/epubParser.ts`) → Project Gutenberg raw UTF-8 `.txt` (`gutenberg.pglaf.org` fallback on HTTP 503) → Wikisource / Internet Archive → HTML.
   - Preserve **100% verbatim prose/verse** in `unabridged.json`; provide a genuinely condensed highlights edition in `abridged.json`.
   - For Shakespeare / Early Modern verse plays, populate `modernText` on **every** `DialogueLine`.
2. **Copyrighted / Adapted Books (post-1930 editorial adaptations)**:
   - Never fabricate verbatim quotes or claim verbatim text; start **both** `unabridged.json` and `abridged.json` with an explicit `'narrator'` `Editorial Note:` disclosing the original dramatized visual-novel adaptation.
   - **Size `unabridged.json` to the 50% target from `prepare`** (`~50% of originalPageLength` at 250 words/page; at minimum well above 20%!). Write rich, immersive, full-arc dramatic prose and dialogue across the recommended chapter/scene/line budget (`45–75` words per entry on longer works) rather than brief plot summaries.
   - Keep `abridged.json` crisp and distinct (~4–12 chapters, 40–110 dialogs, 10–25 min reading time).
3. **Preserve IDs, Voices & Bespoke Themes**:
   - Copy existing characters from `/tmp/reimport-snapshot-<book-id>.json`, keeping exact `id`s and every valid `voiceId` / `voiceName` / `voiceProvider: "ElevenLabs"`.
   - Enrich any sparse profiles (`description`, `personality`, `relationships`, `significance`, `visualDescription`, `gender: 'male' | 'female'`—never `'neutral'`), and set `isMain: true` **only on Principal Figures** (typically the 4–8 central roles).
   - Reuse `preservedBespokeThemeKeys` for `scene.background` wherever settings fit.
4. **Structural Constraints**:
   - **Numeral-free thematic chapter & scene titles**: zero digits (`0–9`), no `"Chapter One"`, no Roman numerals, no standalone uppercase `"I"`, no generic labels (`Opening Passage`, `Continuation`, `Scene ...`).
   - Scene length: strictly `1 <= scene.dialogue.length <= 20` (prefer 10–18 balanced beats).
   - Every dialogue `characterId` must exist in `characters.json`.
5. **Optional Art Generation (Antigravity `generate_image` — Skip If Already Present)**:
   - **Cover**: Skip completely if `coverNeedsRegeneration === false`. Only generate 1 `3:4` cover if missing/broken and pass `--cover-file <artifact-path>` to `finalize`.
   - **Character Sprites (Principal Figures Only)**: Only if `missingPrincipalSpriteIds` is non-empty (or you added a brand-new `isMain: true` principal figure), generate `3:4` bust portraits matching the book's `stylePrompt` (zero text/borders/frames) and save them to `/tmp/sprites-<book-id>/<characterId>.png` (or `.jpg`), then pass `--sprites-dir /tmp/sprites-<book-id>` to `finalize`. Never generate sprites for supporting figures or `'narrator'`.

### Step 4: Run ONE Zero-LLM Command to Validate, Cast Voices, Publish & Re-Index

```bash
npx tsx skills/reimport_book/scripts/reimport_cli.ts finalize <book-id> --enforce-min-ratio
```

With optional art/metadata flags when applicable:
```bash
npx tsx skills/reimport_book/scripts/reimport_cli.ts finalize <book-id> \
  --enforce-min-ratio \
  --sprites-dir /tmp/sprites-<book-id> \
  --cover-file /path/to/new_cover.jpg \
  --metadata-patch /tmp/meta-patch.json
```

`finalize` deterministically executes all remaining harness stages in order with **$0 Gemini API billing**:
1. Live S3 + ElevenLabs preflight gate (`check_import_prereqs.ts`)
2. Shared harness draft validation (`validateBookDraft` from `server/reimportHarness.ts`, including `--enforce-min-ratio` check against `originalPageLength`)
3. Gzip compression (`characters.json.gz`, `unabridged.json.gz`, `abridged.json.gz`) and removal of raw `.json`
4. ElevenLabs Voice Library casting for missing/invalid slots only (`assign_voices.ts`)
5. Optional cover + thumbnail optimization (`600×900>` / `200×300>`) if `--cover-file` is provided
6. Strict CLI validation (`validate_book.ts`)
7. S3 upload with `--force --clean` (`sync_static_assets.ts`)
8. S3 catalog bundle update (recalculated counts, book pages, estimates, `abridgedHash`/`unabridgedHash`, preserved bespoke plates) + selective stale audio/scene-bg cleanup + marking `<book-id>` done in `metadata/reimport_queue.json` (`finalize_reimport.ts`)
9. Post-cleanup Principal Figure sprite optimization (`600×800>`) & S3 promotion + `assignments.json` merge (`/internal/reimport/upload-sprites`) if `--sprites-dir` is provided
10. Unified PostgreSQL search & embeddings re-indexing (`index_book_search.ts`)
11. Live HTTP `200 OK` smoke check on `http://127.0.0.1:3000/data/novels/<book-id>/*.json`

Clean up temporary files after verification (`rm -f /tmp/reimport-snapshot-<book-id>.json && rm -rf /tmp/sprites-<book-id>`).
