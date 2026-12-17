# Background Narration

> Parent Tier-1 Card: [`docs/context/04-audio-and-tts.md`](../04-audio-and-tts.md)

## 1. Abstract

The reader uses `src/lib/narrationMediaSession.ts` to expose play/pause controls and book metadata when narration is enabled. `src/App.tsx` maps these actions to the reader's existing playback controls and clears the session when the reader closes.

## 2. Design Patterns, Algorithms & Mechanisms

When the page is hidden, audio auto-advance does not wait for character art or the visual scene transition. Existing user pause, auto-advance, settings, and reader-position checks still apply. The existing TTS lookahead remains responsible for preparing upcoming audio.

## 3. End-to-End Data Path & Control Sequence

The iOS application configures `AVAudioSession` for playback and declares the `audio` background mode. Media Session actions call the same reader controls as on-screen actions.

## 4. Pitfalls & Gotchas

Browser and WebView scheduling is platform-dependent, so audio can still stop between passages when the OS suspends the app. Android has no native foreground playback service, and neither platform has a native narration queue. Device testing is required for lock-screen and app-switch behavior.
