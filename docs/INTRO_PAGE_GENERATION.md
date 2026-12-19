# Introduction Page (`/intro`) — Generation & Regeneration Guide

This guide documents how the Novel Navigator Introduction Page (`/intro`) is structured, how its Light and Dark Mode screenshots, walkthrough videos, and voiceover narration are generated, and how to regenerate them automatically whenever the app UI or copy changes.

---

## 1. Architecture & Key Files

| File / Directory | Purpose |
| --- | --- |
| `src/components/IntroductionPage.tsx` | Interactive `/intro` page UI, theme toggle (Light Parchment ↔ Dark Walnut), video walkthrough studio, interactive reader sandbox, feature pillars, and screenshot lightbox. |
| `src/data/introductionPageContent.ts` | Single source of truth for copy, metrics, video walkthrough chapter metadata, step timestamps, interactive samples, feature pillars, and featured editions. |
| `server/introPageSeo.ts` | Injects crawlable SEO HTML & metadata into `index.html` for `/intro`. |
| `src/lib/narrationAudio.ts` | Plays synchronized Frank Johnson voiceover narration segments for each walkthrough video. |
| `static-media/images/intro/` | **Light Mode** screenshots (11 `.jpg` stills) plus theme-agnostic illustrated backdrops (`backdrops/`). |
| `static-media/images/intro/dark/` | **Dark Mode** screenshots (matching filenames to `static-media/images/intro/`). |
| `static-media/videos/intro/` | **Light Mode** H.264 MP4 walkthrough clips (6 `.mp4` + 6 `-poster.jpg`). |
| `static-media/videos/intro/dark/` | **Dark Mode** H.264 MP4 walkthrough clips (matching filenames to `static-media/videos/intro/`). |
| `scripts/regenerate_intro_page.py` | **Master automation runner** (`npm run intro:regenerate` / `npm run intro:verify`). |
| `scripts/record_stacked_reading_walkthrough.py` | Records Clip 01 (`stacked-continuous-reading.mp4` + poster) with animated SVG cursor & theme-matched thought-bubble callouts. |
| `scripts/record_intro_walkthroughs.py` | Records Clips 02–06 (`library-discovery`, `genesis-visual-stage`, `hamlet-modern-english`, `characters-dossier-and-map`, `study-and-offline`) and all 11 screenshots using a deterministic demo catalog. |
| `scripts/batch_generate_intro_narration.ts` | Generates ElevenLabs Frank Johnson narration MP3 segments (only needed if narration copy/timings change). |

---

## 2. Light & Dark Theme Media Convention

`IntroductionPage.tsx` resolves all intro media through `withIntroMediaVersion(src, isDarkMode)`:

- **Light Mode (`isDarkMode === false`)**:
  - Screenshots: `/images/intro/<name>.jpg?v=<INTRO_MEDIA_VERSION>`
  - Videos & posters: `/videos/intro/<name>.mp4?v=<INTRO_MEDIA_VERSION>` and `/videos/intro/<name>-poster.jpg?v=<INTRO_MEDIA_VERSION>`
- **Dark Mode (`isDarkMode === true`)**:
  - Screenshots: `/images/intro/dark/<name>.jpg?v=<INTRO_MEDIA_VERSION>`
  - Videos & posters: `/videos/intro/dark/<name>.mp4?v=<INTRO_MEDIA_VERSION>` and `/videos/intro/dark/<name>-poster.jpg?v=<INTRO_MEDIA_VERSION>`
- **Theme-agnostic assets** (not rewritten for dark mode):
  - `/images/intro/backdrops/*` (illustrated stage art)
  - `/images/covers/*` (book cover art)
- **Seamless playback swap & safety fallback**:
  - Toggling Light ↔ Dark while a walkthrough video is playing or paused preserves the current timestamp and play state across the source swap.
  - If a dark asset is ever missing on disk, images and videos gracefully fall back to the light-mode asset via `onError`.

---

## 3. Prerequisites (One-Time Setup)

Automated media recording requires **Python 3**, **Playwright Chromium**, and **ffmpeg**:

```bash
# 1. Install ffmpeg (Linux / Debian / Codespaces)
sudo apt-get update && sudo apt-get install -y ffmpeg

# 2. Install Playwright for Python + Chromium browser
python3 -m pip install playwright
python3 -m playwright install chromium
python3 -m playwright install-deps chromium
```

> **Note:** Recording narration (`--with-narration`) additionally requires `ELEVENLABS_API_KEY` in `.env` / environment variables.

---

## 4. Automated Regeneration Commands

### Full Regeneration (Light + Dark, All 6 Videos & 11 Screenshots)
```bash
npm run intro:regenerate
```
What this does automatically:
1. Checks that `ffmpeg` and `playwright` are installed.
2. Starts a temporary local dev server (`npm run dev` on `http://localhost:3000`) if nothing is already listening, and shuts it down cleanly when finished.
3. Records Clip 01 (`stacked-continuous-reading`) in both Light and Dark themes.
4. Records Clips 02–06 and all 11 screenshots in both Light and Dark themes.
5. Verifies that every asset referenced in `introductionPageContent.ts` and `IntroductionPage.tsx` exists on disk and is non-empty for both themes.

### Common Targeted Runs
```bash
# Regenerate ONLY Dark Mode assets (useful after dark-theme styling changes)
python3 scripts/regenerate_intro_page.py --theme dark

# Regenerate ONLY Light Mode assets
python3 scripts/regenerate_intro_page.py --theme light

# Regenerate a single clip in both themes and bump INTRO_MEDIA_VERSION for cache busting
python3 scripts/regenerate_intro_page.py --only library-discovery --theme both --bump-version

# Record against an already-running local or staging server
python3 scripts/regenerate_intro_page.py --base-url http://localhost:3000 --theme both

# Full regeneration including ElevenLabs narration MP3s + cache-bust version bump
python3 scripts/regenerate_intro_page.py --theme both --with-narration --bump-version

# Verify asset completeness only (zero recording, fast CI/pre-commit check)
npm run intro:verify
```

---

## 5. Clip & Screenshot Inventory

### Walkthrough Videos (6 clips × 2 themes = 12 MP4s + 12 posters)
1. `stacked-continuous-reading.mp4` — Continuous Stacked View, Highlight, Quote Share Card, AI Companion, Cast Dossier, Relationship Map (recorded by `record_stacked_reading_walkthrough.py`).
2. `library-discovery.mp4` — Library Landing, 3D Flip Covers, Universal Search, Genesis Title Page.
3. `genesis-visual-stage.mp4` — Genesis Visual Stage & Stacked Reading View.
4. `hamlet-modern-english.mp4` — Hamlet Visual Stage, Side-by-Side Modern English, 16 Languages.
5. `characters-dossier-and-map.mp4` — Dramatis Personae Character Dossiers & Interactive Relationship Map.
6. `study-and-offline.mp4` — Pride & Prejudice Stage, Settings, Companion, Offline Library.

### Screenshots (11 stills × 2 themes = 22 JPGs)
- `progress-tracking.jpg` — Library shelves & reading progress overview
- `library-gallery.jpg` — Covers view with hovered 3D flip card
- `library-search.jpg` — Universal Library Search modal (`"Genesis"`)
- `genesis-book-menu.jpg` — Genesis Book Title Page
- `genesis-visual-light.jpg` — Genesis Visual Stage ("Let There Be Light")
- `genesis-visual-eden.jpg` — Genesis Visual Stage (Garden Eastward in Eden)
- `stacked-reading-view.jpg` — Continuous Stacked Reading View
- `hamlet-stage.jpg` — Hamlet Visual Stage + Modern English panel
- `character-dossier.jpg` — Dramatis Personae character dossier (Prince Hamlet)
- `relationship-map.jpg` — Interactive Character Relationship Map
- `pride-prejudice-stage.jpg` — Pride & Prejudice Visual Stage (Pemberley)

---

## 6. Updating Copy, Timestamps, or Adding a New Clip

1. **Edit metadata & copy** in `src/data/introductionPageContent.ts`.
   - Keep `videoSrc`, `posterSrc`, `fallbackImageSrc`, and `screenshotSrc` pointing to the **Light Mode** path (`/videos/intro/...` or `/images/intro/...`); `IntroductionPage.tsx` automatically derives the `/dark/` path when Dark Mode is active.
2. **Update or add recording steps** in `scripts/record_intro_walkthroughs.py` (or `scripts/record_stacked_reading_walkthrough.py` for Clip 01).
   - Both scripts automatically suppress the cold splash screen and signed-out guest walkthrough tour (`novel_navigator_guest_tour_dismissed_v1 = '1'`).
3. **Regenerate assets & bump cache version**:
   ```bash
   python3 scripts/regenerate_intro_page.py --theme both --bump-version
   ```
4. **If step timestamps changed for Clip 01**, update the `overlays[].startSec` / `endSec` in `src/data/introductionPageContent.ts` using the `TIMESTAMPS_JSON` printed at the end of `record_stacked_reading_walkthrough.py`, and re-run with `--with-narration` if voiceover lines changed.
5. **Verify before committing**:
   ```bash
   npm run intro:verify
   npm run lint
   npm run build
   ```
   Remember that `Dockerfile` copies `static-media/` directly into the production Cloud Run image, so newly generated files under `static-media/images/intro/dark/` and `static-media/videos/intro/dark/` are served automatically after deploying.
