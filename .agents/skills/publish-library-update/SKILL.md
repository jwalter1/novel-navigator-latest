---
name: publish-library-update
description: >
  Antigravity-native verification, commit, push, and optional PR publishing
  workflow for novel-navigator-v2 book imports and thematic background updates
  using pre-authenticated git and gh CLI. Runs library asset integrity checks,
  validate_book.ts, TypeScript lint, and Vite production build before committing.
  Don't use for importing new books (use import-book) or generating artwork (use
  generate-thematic-backgrounds).
---

# Antigravity Skill: Publish Library Update (`novel-navigator-v2`)

Use this skill when the user asks to verify, commit, push, or open a pull request for newly imported books, updated novel metadata, or generated thematic backgrounds in `jwalter1/novel-navigator-v2`.

--------------------------------------------------------------------------------

## 1. Inspect Working Tree & Library Asset Hygiene

Run a status and hygiene audit before staging anything:

```bash
git status -s
```

Verify every new/modified book asset obeys repository storage and < 250 MB production-build rules:
1. **Offloaded S3 book data & media (lean local repo)**: All novel datasets (`novel-data/<book-id>/*.json.gz`), covers (`covers/<book-id>.jpg`), thumbnails (`covers/thumbs/<book-id>.jpg`), thematic backgrounds (`backgrounds/fallbacks/<book-id>/<key>.jpg`), and ambient audio (`ambient-audio/*`) live in AWS S3 and are served transparently by `server.ts`. If any staged files remain under `data/novels/`, `static-media/images/covers/`, or `static-media/audio/`, run `npx tsx skills/import_book/scripts/sync_static_assets.ts --clean` to upload, verify HTTP `200` S3 serving, and clean local copies. Confirm zero uncompressed `.json` files or `public/data/novels/` leaks exist.
2. **Clean `src/assets/images/`**: Confirm only `stage_texture_*` JPEGs exist in `src/assets/images/` (no orphaned generated covers or backgrounds).
3. **Verified S3 media paths & lean `static-media/`**: Confirm every `/images/covers/...` path in `src/data/novels/metadata.ts` (and its `/images/covers/thumbs/...` counterpart) resolves with HTTP `200` via S3 fallback (`validate_book.ts` checks this automatically), and that scene backgrounds in `src/data/thematicBackgrounds.ts` either point to the book's own cover (pending `/generate-thematic-backgrounds`) or load from S3 (`/api/s3/get?key=backgrounds%2Ffallbacks%2F...`) with no large background JPEGs left behind in `static-media/images/backgrounds/`.
4. **Production build invariants & no scratch files**: Confirm `dist/` is **not** excluded in `.dockerignore` (so production servers serve prebuilt Vite assets cleanly without MIME fallback errors), and confirm no temporary Python/Node scripts, `.env` files, or `dist/` artifacts are untracked/staged in git.

--------------------------------------------------------------------------------

## 2. Run Targeted Book Validation, Lint & Production Build

For every newly imported or modified `<book-id>` found in `git status`:

```bash
test -d node_modules || npm ci
npx tsx skills/import_book/scripts/validate_book.ts <book-id>
npx tsx skills/import_book/scripts/index_book_search.ts --check <book-id> --allow-unconfigured
npm run lint
npm run build
```

If any book's `.json.gz` files were edited and `validate_book.ts` reports a structure checksum mismatch (`abridgedHash`/`unabridgedHash`), regenerate checksums first with:

```bash
npx tsx skills/import_book/scripts/update_structure_hashes.ts <book-id>
```

If `index_book_search.ts --check` reports the book is missing from Cloud SQL (`indexed_books` or `book_characters`), index it before committing:

```bash
npx tsx skills/import_book/scripts/index_book_search.ts <book-id>
```

Stop and fix any validation, TypeScript, or Vite build failures before committing.

--------------------------------------------------------------------------------

## 3. Commit & Push (or Open PR via `gh`)

1. Check current branch and remote tracking status:
   ```bash
   git branch --show-current && git log -n 5 --oneline
   ```
2. Stage only the intended catalog/code/skill files (`src/data/...`, `src/db/...`, `src/lib/...`, `src/services/...`, `.agents/skills/...`, `skills/...`, `IMPORTING_BOOKS.md`)—never commit offloaded `data/novels/` or `static-media/` blobs back into git.
3. Write a concise Conventional Commit message matching repository history:
   - Book import: `feat: import <Title>` (or `feat: import <Title> and thematic backgrounds`)
   - Background backfill: `feat: add bespoke thematic backgrounds for <Title(s)>`
   - Skill/tooling updates: `chore: update project skills`
4. Push according to the user's request:
   - Before pushing directly to `main`, sync with remote via `git pull --rebase origin main` so pushes stay fast-forward, then run `git push origin main`.
   - If the user asks for a Pull Request, create a feature branch, push it with `git push -u origin <branch>`, create the PR with `gh pr create --fill` (or a clear summary body), and create a user-facing `.url.json` artifact pointing to the PR URL so it surfaces as an actionable review card.
   - If GitHub push fails due to credentials/permissions, leave the branch committed cleanly locally and report the exact `git push` command for the user.
