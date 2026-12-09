---
name: generate-thematic-backgrounds
description: >
  Antigravity-native workflow for auditing novels missing bespoke thematic
  backgrounds in novel-navigator-v2, generating cohesive 16:9 widescreen plates via
  Antigravity's Gemini generate_image tool (gemini-3.1-flash-lite-image /
  gemini-nano-banana-3), optimizing and syncing them to S3 under
  backgrounds/fallbacks/<book-id>/, wiring src/data/thematicBackgrounds.ts
  to /api/s3/get?key=..., removing local staging copies so production builds
  stay under 250 MB, and validating with npm run lint and build.
  Don't use for importing a new book from scratch (use import-book) or solely
  committing/pushing changes (use publish-library-update).
---

# Antigravity Skill: Generate Thematic Backgrounds (`novel-navigator-v2`)

Use this skill whenever backfilling or completing bespoke 16:9 thematic backgrounds (stored in S3 at `backgrounds/fallbacks/<book-id>/<key>.jpg`, served via `/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<key>.jpg`, and wired in `src/data/thematicBackgrounds.ts`).

This skill is tailored to **Google Antigravity** (artifact output paths, Pillow optimization, `view_file` visual continuity inspection, and CLI `npm run lint` / `npm run build`). It reuses `skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py`.

--------------------------------------------------------------------------------

## 1. Audit Missing Thematic Backgrounds

Run the repo audit script first (ensure `node_modules` exists if you will run lint/build afterward: `test -d node_modules || npm ci`):

```bash
python3 skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py
```

Follow strict priority order unless the user names a specific book:
1. **Priority 1 — Partially completed books** (finish all remaining keys first so books hit 100% completion).
2. **Priority 2 — Most recently imported books** with named thematic keys still pointing to cover fallbacks (bottom of `src/data/thematicBackgrounds.ts` upward).
3. Check for any flagged orphaned files in `src/assets/images/` or leftover images in the current conversation's artifact directory before spending new image-generation calls.

--------------------------------------------------------------------------------

## 2. Inspect Scene Context & Visual Continuity

For the target book(s):
1. Extract exact `backgroundDescription`, `precedence`, and scene titles from the S3-backed local server (`http://127.0.0.1:3000/data/novels/<book-id>/unabridged.json` and `abridged.json`, or local `data/novels/<book-id>/*.json.gz` if staged; guard edition names with `startswith("abridged.")` since `"abridged"` is a substring of `"unabridged"`), plus `stylePrompt` from `src/data/novels/metadata.ts`.
2. **Visual Continuity on Partial Books**: If the book already has generated plates in S3 (`backgrounds/fallbacks/<book-id>/`), fetch 1–2 existing plates via `http://127.0.0.1:3000/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<key>.jpg` (or check local staged copies if not yet uploaded) into `/tmp/` and call `view_file` on them first so your prompts match the exact brushwork, lighting warmth, horizon height, and color palette.
3. Choose **one unified artistic medium & palette** per book so all plates belong to the same museum-grade illustrated edition.

--------------------------------------------------------------------------------

## 3. Generate 16:9 Widescreen Plates (Antigravity `generate_image`)

- **Aspect ratio**: Always set `AspectRatio: "16:9"`.
- **ImageName**: short snake_case name matching the key (max 3 words, e.g., `munich_cemetery_chapel`).
- **Batching & Quota Pacing**:
  - Unlike Google AI Studio's hard 6-image-per-request limit, Antigravity allows generating all missing keys for a book (or finishing a partial book + starting the next) across moderate parallel batches (**4–6 calls per turn**).
  - Because `generate_image` (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`) uses a separate rolling plan quota, if any call returns `429` / `RESOURCE_EXHAUSTED`, **stop immediately**—do not retry in the same turn; save and wire whichever plates succeeded and report remaining keys cleanly.
  - Never edit TypeScript files in the same turn as `generate_image`; wait for all returned artifact paths first.
- **Mandatory prompt clauses on every plate**:
  - `"Full-bleed edge-to-edge widescreen painting with no white border or margin, no frame."`
  - `"no people, no figures, no text, no letters, no watermark."`
  - `"Calm uncluttered lower third for visual novel dialogue legibility."`
  - For interiors with chalkboards, whiteboards, bulletin boards, signs, folders, or notebooks, explicitly request `"blank unmarked"` surfaces so no synthetic gibberish text is painted.

--------------------------------------------------------------------------------

## 4. Optimize, Upload to S3 & Wire `src/data/thematicBackgrounds.ts`

Antigravity writes generated images into `<appDataDir>/brain/<conversation-id>/<ImageName>_<timestamp>.jpg`.

1. **Stage optimized progressive JPEGs** into `static-media/images/backgrounds/<book-id>/<background_key>.jpg` using Python Pillow (`quality=88, optimize=True, progressive=True`), creating the directory if needed. Remove any 0-byte leftover files from interrupted calls.
2. **Visually spot-check** generated plates with `view_file` if any prompt had complex interior geometry or text-prone props (chalkboards, books, signage) to confirm zero borders, zero people, and zero gibberish text. If a generated 16:9 plate shows a thin outer cream/white margin, cleanly crop a few percent off the edges with Pillow (or ImageMagick `convert -shave 48x36 +repage`) and re-check with `view_file` rather than burning a replacement `generate_image` call.
3. **Sync to S3 (`backgrounds/fallbacks/<book-id>/<background_key>.jpg`)**:
   - **When S3 credentials or a live S3-configured `server.ts` are available**: upload every staged file to `backgrounds/fallbacks/<book-id>/<background_key>.jpg` (`ContentType: image/jpeg`, `CacheControl: public, max-age=31536000, immutable` — starting/restarting `server.ts` runs `migrateLocalBackgroundsToS3` automatically), verify HTTP `200` via `/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<background_key>.jpg`, and delete `static-media/images/backgrounds/<book-id>/` so deployments stay lean.
   - **In a credential-free `OFFLINE_VM`**: keep the staged JPEGs only until synced to S3, and note in the summary that `server.ts` will auto-upload `static-media/images/backgrounds/<book-id>/` on next boot with AWS credentials (after which local copies should be deleted).
4. **Update `NOVEL_THEMES['<book-id>']`** in `src/data/thematicBackgrounds.ts`:
   - Map each S3-verified key to `"/api/s3/get?key=backgrounds%2Ffallbacks%2F<book-id>%2F<background_key>.jpg"`.
   - Set `default` to the strongest signature generated S3 background as soon as at least one bespoke plate exists.
   - Leave any not-yet-generated keys mapped to that book's own cover fallback (`"/images/covers/<book-id>.jpg"`, served from S3 `covers/<book-id>.jpg`) so `audit_missing_backgrounds.py` keeps tracking them accurately. Never point to another book's backgrounds.

--------------------------------------------------------------------------------

## 5. Verify S3/Local Paths, Audit & Build

Run verification checks via `run_command`:

```bash
python3 -c "
import os, re
txt = open('src/data/thematicBackgrounds.ts').read()
local_paths = sorted(set(re.findall(r'\"(/images/backgrounds/[^\"]+)\"', txt)))
missing = [p for p in local_paths if not os.path.isfile('static-media' + p)]
assert not missing, f'Missing local files on disk: {missing}'
s3_paths = sorted(set(re.findall(r'\"(/api/s3/get\?key=backgrounds%2Ffallbacks%2F[^\"]+)\"', txt)))
print(f'Verified {len(s3_paths)} S3 background URLs and {len(local_paths)} local background paths.')
"
python3 skills/generate_thematic_backgrounds/scripts/audit_missing_backgrounds.py | head -n 30
npm run lint
npm run build
```

When the dev server is running with S3 configured, also confirm every new key appears in `GET http://127.0.0.1:3000/api/s3/list?prefix=backgrounds/fallbacks/<book-id>/` and that `static-media/images/backgrounds/` has been cleaned up. Summarize which book(s)/keys were completed and what is next in queue.
