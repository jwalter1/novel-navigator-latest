---
name: generate-thematic-backgrounds
description: >
  Project skill for auditing novels missing bespoke thematic backgrounds,
  generating cohesive 16:9 widescreen illustrations via generate_image in
  compliant parallel batches (max 6 per turn), syncing them to S3 under
  backgrounds/fallbacks/<book-id>/, wiring src/data/thematicBackgrounds.ts
  to /api/s3/get?key=..., removing temporary local staging files, and verifying
  compilation and types.
---

# Project Skill: Generating Thematic Backgrounds

Use this skill whenever the user asks to generate, backfill, or continue generating bespoke thematic backgrounds for books in the Visual Novel Books library (stored in S3 under `backgrounds/fallbacks/<book-id>/<key>.jpg`, served at `/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<key>.jpg`, and wired in `src/data/thematicBackgrounds.ts`).

--------------------------------------------------------------------------------

## Core Rules & Rate-Limit Discipline

1. **Strict 6-Image Cap Per User Request**:
   - **Never exceed 6 `generate_image` tool calls per user request** (hard platform rate-limit cap).
   - Emit all selected `generate_image` calls (up to 6) together in **one single parallel batch** in a single turn. Never split image generation across multiple turns within one user request.
   - If a book has **more than 6** missing keys (e.g., 8 keys), prioritize the 6 most frequently used scene keys first (or finish any partially completed book's remaining keys + start the next book in the same 6-call batch!).
   - If any `generate_image` call returns a quota/rate-limit error (`RESOURCE_EXHAUSTED` / `quota exceeded`), **stop immediately**—do not retry in the same turn; wire whatever succeeded and report remaining slots cleanly.
2. **Always Use Full-Bleed 16:9 Widescreen Aspect Ratio**:
   - Set `AspectRatio: "16:9"` on every thematic background call.
   - Always specify **"full-bleed edge-to-edge composition with no white borders, margins, or frames"** in prompts so watercolor/gouache styles fill the entire widescreen reader stage cleanly.
   - Always include **"no people, no text, no watermark"** (or distant silhouettes only when essential to a scene) and keep the lower third gently atmospheric/uncluttered so overlaid reading dialogue and typography remain effortlessly legible.
3. **Never Leave Unfinished Slots Masked**:
   - Keep ungenerated background keys pointing to the book's cover fallback (`"/images/covers/<book-id>.jpg"`) in `src/data/thematicBackgrounds.ts` until their bespoke `.jpg` is verified in S3 under `backgrounds/fallbacks/<book-id>/`.
   - Update `default` to one of the book's generated S3 `/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<key>.jpg` URLs as soon as at least one background exists for that book.

--------------------------------------------------------------------------------

## Step-by-Step Workflow

### Step 1: Audit Missing Thematic Backgrounds

Run the bundled audit script to list all novels whose entries in `src/data/thematicBackgrounds.ts` still point to cover fallbacks (`/images/covers/...` or `/api/s3/get?key=covers...`) rather than bespoke S3 `backgrounds/fallbacks/<book-id>/...` plates, ordered by most recently added/partially completed first:

```bash
python3 skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py
```

The script outputs:
- Partially completed books (finish their remaining keys first!)
- Most recently imported books missing all thematic backgrounds (from bottom of `src/data/thematicBackgrounds.ts` upward, prioritizing books with named thematic keys)
- Exact scene usage counts for each missing key across **both** `abridged` and `unabridged` editions (reading local `data/novels/<book-id>/*.json.gz` when staged, or falling back transparently to the S3-backed local server `http://127.0.0.1:3000/data/novels/<book-id>/{abridged,unabridged}.json`)
- Any orphaned `.jpg`/`.png` files left in `src/assets/images/` from an interrupted or canceled run (excluding `stage_texture_*`) so you can salvage and wire them before spending new `generate_image` slots

### Step 2: Inspect Scene Context & Craft Cohesive Prompts

For the next up-to-6 missing keys:
1. Check `backgroundDescription` and scene titles by fetching `http://127.0.0.1:3000/data/novels/<book-id>/{abridged,unabridged}.json` (served from AWS S3 `novel-data/<book-id>/*.json.gz`, or local `data/novels/<book-id>/*.json.gz` if staged) AND the book's `stylePrompt` in `src/data/novels/metadata.ts` so every prompt reflects the exact literary setting, lighting, era, and mood of that book.
2. **Match Existing Plates on Partial Books**: When finishing a partially completed book, download one of its already-generated S3 plates from `http://127.0.0.1:3000/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<existing_key>.jpg` to `/tmp/ref_plate.jpg` and inspect it with `view_file` first (then remove the `/tmp` file) so the remaining plates match the exact brushwork, lighting warmth, and color palette.
3. Choose **one unified artistic medium & palette** per book so all backgrounds in a novel feel like plates from the same museum-grade edition (for example: *19th-century oil-and-gouache bookplate* for Victorian/Kipling adventure tales; *classic golden-age storybook gouache & ink-wash* for fables; *luminous Romantic watercolor & oil landscape* for devotional/pastoral works).
4. Include these mandatory composition clauses in every prompt:
   - `"full-bleed edge-to-edge widescreen painting with no white border or margin"`
   - `"no people, no text, no letters, no watermark"`
   - For interiors containing chalkboards, whiteboards, bulletin boards, books, or sticky notes, explicitly specify `"blank"` surfaces (e.g., `"clean blank dark slate chalkboard"`, `"blank pastel paper notes"`, `"open blank notebooks"`) so the model never paints garbled lettering.
   - Subtle lighting/depth framing (`"calm uncluttered lower third for visual novel dialogue legibility"`) so overlaid reading dialogue and typography remain effortlessly legible.

### Step 3: Batch Generate (Up to 6 Images in Parallel)

Call `generate_image` for all selected slots (at most 6) simultaneously in **one single turn**:
- `AspectRatio: "16:9"`
- `ImageName`: short snake_case name matching the key (max 3 words, e.g. `open_blue_sea`, `grand_trunk_road`)
- Do not edit source code in the same turn as `generate_image`; wait for the exact returned `/src/assets/images/<name>_<timestamp>.jpg` paths.

### Step 4: Upload to S3, Wire `src/data/thematicBackgrounds.ts`, and Clean Up Local Files

Once `generate_image` returns:
1. Stage each generated file from `src/assets/images/<name>_<timestamp>.jpg` into `static-media/images/backgrounds/<book-id>/<background_key>.jpg` via `run_command` (`mkdir -p` + `mv`, leaving `src/assets/images/` clean with only `stage_texture_*` files). Optimize or shave thin margins with ImageMagick `convert` if needed.
2. Restart the dev server (`restart_dev_server`) so `server.ts`'s startup sync (`migrateLocalBackgroundsToS3`) uploads every staged image to S3 under `backgrounds/fallbacks/<book-id>/<background_key>.jpg` (`ContentType: image/jpeg`, `CacheControl: public, max-age=31536000, immutable`).
3. Verify every uploaded key appears in `GET http://127.0.0.1:3000/api/s3/list?prefix=backgrounds/fallbacks/<book-id>/` and returns HTTP `200` with matching byte size via `GET /api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<background_key>.jpg`.
4. Update `NOVEL_THEMES['<book-id>']` in `/src/data/thematicBackgrounds.ts` with `replace_file_content` / `multi_replace_file_content`:
   - Map each verified S3 key to `"/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<background_key>.jpg"`.
   - Set `default` to the strongest signature S3 background generated for that book.
   - Leave any not-yet-generated keys on their existing cover fallback (`"/images/covers/<book-id>.jpg"`, served from S3 `covers/<book-id>.jpg`) so the audit script continues tracking them accurately.
5. **Only after verifying 100% of files in S3**, delete `static-media/images/backgrounds/<book-id>` via `run_command` (`rm -rf static-media/images/backgrounds/<book-id>`) so `static-media/` stays lean for deployment (well under the 250 MB build limit), and re-run `audit_missing_backgrounds.py` to confirm updated completion counts and zero orphaned files in `src/assets/images/`.

### Step 5: Verify Build & Types

Co-execute `compile_applet` and `lint_applet` in parallel before finishing the turn. Confirm zero TypeScript or Vite build errors, then concisely summarize which book/keys were generated and which keys/books are next in queue.

--------------------------------------------------------------------------------

## Learnings & Gotchas Log

- **Project-local skill discovery**: Always check `/skills/generate_thematic_backgrounds/SKILL.md` and run `audit_missing_backgrounds.py` first before picking a book or invoking `generate_image`, rather than ad-hoc picking from `thematicBackgrounds.ts`.
- **Novel data & covers are offloaded to AWS S3**: Scene JSON lives in S3 (`novel-data/<book-id>/{abridged,unabridged}.json.gz`, served at `http://127.0.0.1:3000/data/novels/<book-id>/{abridged,unabridged}.json`), and cover art lives in S3 (`covers/<book-id>.jpg`, served at `/images/covers/<book-id>.jpg`). `audit_missing_backgrounds.py` automatically falls back to `LOCAL_APP_URL` when local `data/novels/` files are absent. Also guard edition names with `startswith("abridged.")` rather than `"abridged" in name`.
- **Current Gemini Image Models**: Runtime image generation uses `gemini-3.1-flash-lite-image` (Nano Banana 2 Lite) or `gemini-nano-banana-3` (high-quality 1K–4K); never reference deprecated `gemini-2.5-flash-image` or `gemini-3.1-flash-image`.
- **Salvage orphaned assets on interrupted runs**: If a prior turn generated images into `src/assets/images/` before being interrupted, `audit_missing_backgrounds.py` flags them—move and wire them rather than regenerating or leaving them orphaned.
- **Visual continuity on partial books**: Fetching and viewing an existing S3 plate (`backgrounds/fallbacks/<book-id>/<existing_key>.jpg`) before writing prompts for the remaining keys produces dramatically better palette and brushwork consistency across the book.
- **Keep `static-media/` empty of large media in git/deployments**: Scene backgrounds (`backgrounds/fallbacks/<book-id>/`), covers (`covers/`), thumbnails (`covers/thumbs/`), novel datasets (`novel-data/`), and ambient audio (`ambient-audio/`) live in S3 so the deployment bundle stays ~60 MB (well under the 250 MB limit); always verify the S3 upload first, then remove temporary staged files.
- **Text-prone props**: When a scene description calls for chalkboards, whiteboards, bulletin boards, or notebooks, explicitly request `"blank"` surfaces and `"no letters"` to prevent synthetic gibberish text.
- **ImageMagick Border Shaving & Binary Cleanup**: Python PIL/Pillow is not installed—if a generated `16:9` plate shows a thin outer cream/white margin, shave it cleanly with ImageMagick (`convert <src> -shave 48x36 +repage -strip -interlace Plane -quality 82 <dst>`) and inspect with `view_file` rather than burning a replacement `generate_image` slot. Remove temporary binary image files via shell `rm -f` rather than text-oriented file-deletion tools.

