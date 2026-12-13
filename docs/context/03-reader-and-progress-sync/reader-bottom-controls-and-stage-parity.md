# 03.1 — Reader Bottom Controls, Stage Parity & Reader Chrome

> **Parent Card**: [`docs/context/03-reader-and-progress-sync.md`](../03-reader-and-progress-sync.md)

## 1. Abstract

Documents the shared reader transport footer (`src/components/ReaderBottomControls.tsx`), milestone progress track (`src/components/ReadingMilestoneProgressBar.tsx`), extracted settings shell (`src/components/SettingsModal.tsx`), and visual/interaction parity between Stacked View (`src/components/StackedReaderView.tsx`) and Classic Stage View (`src/App.tsx` + `src/components/VisualStageHeader.tsx`).

## 2. Design Patterns, Algorithms & Mechanisms

- **Single Shared Transport Bar (`src/components/ReaderBottomControls.tsx`)**:
  - Encapsulates both tiers of the reader footer: top `ReadingMilestoneProgressBar` (`variant="compact"`, theme-aware `isDarkMode`) and bottom 3-zone transport strip (Left: `Passage X of Y · Z%` + optional `leftSlot`; Center: `Prev` / primary `Read One-by-One`–`Pause Reading`–`Resume Reading` / `Next`; Right: `Voice On`/`Muted`, `Auto-Next: On/Off` when audio enabled, and `ReadingSpeedControl` `variant="footer"`).
  - Uses `bg-[#171411]/88 border-[#2e2720]` in dark mode and `light-vellum-footer` / `light-vellum-btn` / `light-walnut-btn` / `light-bronze-btn` in warm parchment light mode, matching `VisualStageHeader.tsx` and `StackedReaderView.tsx`.
  - Preserves subtle, low-contrast hover shifts on the primary Start/Read button (`bg-[#d4c5b0] hover:bg-[#ddd0be]` and `bg-amber-500 hover:bg-amber-500/90` in dark mode) so hovering does not flash harshly.
  - Exposes `stopPropagation` to halt `pointerDown`, `pointerUp`, `touchStart`, `touchEnd`, and `click` events so footer interactions in Stage View never trigger underlying stage tap-to-advance handlers.
- **View-Specific Extensions via Slots & Nameplate Bar**:
  - **Stacked View (`src/components/StackedReaderView.tsx`)** injects the scroll-only `Auto-Scroll: On / Paused / Off` toggle into `leftSlot`, wired to `autoFollow`, `isUserScrollDetached`, and `reattachAndScrollToActive()`.
  - **Stage View (`src/App.tsx`)** mounts `<ReaderBottomControls stopPropagation ... />` at the base of the foreground safe-zone flex column (removing the legacy floating bar and separate `absolute bottom-0` milestone bar) and places the 1-tap `Share Quote` (`Share2`) icon button on the Stage dialogue nameplate toolbar (matching Stacked View's per-passage share action).
- **Word-Weighted Reading Milestones (`src/components/ReadingMilestoneProgressBar.tsx`)**:
  - `computeReadingMilestones()` weights chapter spans by dialogue word counts (falling back to dialogue line counts) and places interactive diamond markers at Start, 25%, Halfway, 75%, optional Final Stretch (when ≥ 5 chapters and final chapter starts at 85–94%), and Finish.
- **Extracted Reader Settings Shell (`src/components/SettingsModal.tsx`)**:
  - Decouples theme, typography, pacing, audio, stage texture, and display preference controls out of `src/App.tsx` behind typed props.

## 3. End-to-End Data Path & Control Sequence

1. **Primary Play/Pause**:
   - In Stacked View, `ReaderBottomControls` invokes `handlePrimaryPlayPause` (`isActivelyReadingOneByOne` reflects active TTS/loading/auto-advance-pending or `isSilentPacedPlaying`).
   - In Stage View, `ReaderBottomControls` invokes `toggleAudioPlayback` (`isActivelyReading` reflects active TTS/loading/auto-advance-pending when audio is enabled, or `isVisualSilentPlaying` when muted), keeping the footer button, Spacebar shortcut, and Stage nameplate Play/Pause button in lockstep.
2. **Chapter Scrubbing & Milestones**: Clicking a milestone diamond or scrubbing the track calls `onJumpToChapter(chapterIdx)` → `onJumpToChapterScene(chapterIdx, 0)` (Stacked, resetting `isUserScrollDetached`) or `handleQuickJumpTo(chapterIdx, 0)` (Stage). Clicking the milestone headline opens `ProgressView` via `onOpenProgressModal`.
3. **Stage Layout Clearance**: Stage's foreground column uses `flex flex-col justify-between` (`VisualStageHeader` → `flex-1 min-h-0` Dialogue Box with `pb-3 md:pb-5` → `ReaderBottomControls`); the `novelnavigator.app` watermark sits at `bottom-[6.75rem] md:bottom-[7.25rem]` so it clears the unified footer.

## 4. Pitfalls & Gotchas

- **Keep `data-play-pause-control="true"`**: Global autoplay retry listeners in `src/App.tsx` inspect `[data-play-pause-control="true"]` to distinguish intentional pause taps from gesture-unlock taps—never drop this attribute from the primary footer button.
- **Always Pass `stopPropagation` in Stage View**: Omitting `stopPropagation` on Stage's `ReaderBottomControls` causes clicks on empty footer padding or buttons to bubble up to the stage tap handler and skip passages unexpectedly.
- **Preserve Subtle Primary Button Hover**: Avoid heavy hover color jumps (e.g., bright amber-to-white swaps) on the Read/Start button; keep the restrained tonal shift documented above in both themes.
- **No Duplicate Milestone Bar in Stage View**: Because `ReaderBottomControls` already embeds `ReadingMilestoneProgressBar` (`variant="compact"`), never re-add a separate `absolute bottom-0` milestone bar in Stage View.
