# 04 — Audio & TTS

## 1. Abstract

Covers AI voice narration, ElevenLabs TTS synthesis, S3 audio caching, custom Voice Studio design/library search, and zero-jank live word-level highlighting during both audio playback and silent auto-read mode. Backend routes live in `server/elevenLabsTtsRoutes.ts`; client playback/highlight sync lives in `src/lib/audioProgressStore.ts`, `src/lib/immersiveReading.tsx`, and `src/services/ttsService.ts`.

## 2. Design Patterns, Algorithms & Mechanisms

- **External Store Subscription for Zero-Jank Word Sync (`src/lib/audioProgressStore.ts`)**:
  - `ProgressChannel` quantizes raw playback progress (`0..1`) to `0.002` (0.2% steps) to eliminate sub-pixel jitter.
  - `useActiveImmersiveWordIndex` uses React `useSyncExternalStore` returning an integer word index; React's `Object.is` check suppresses all re-renders between word transitions (~4–5 Hz instead of 60 Hz), preventing audio stutter and main-thread stalls.
  - Audio mode applies a `0.25` word lead offset (`wordLeadOffset`) and maps original-text progress onto modern-text equivalents via `mapOriginalToModernProgress`.
- **Two-Layer S3 + ElevenLabs TTS Proxy (`server/elevenLabsTtsRoutes.ts`)**:
  - Server-side ElevenLabs key stays exclusively in `process.env.ELEVENLABS_API_KEY`.
  - Requests first check S3 cache (`audio/<novelId>/...` when cache key is provided); misses synthesize via ElevenLabs (`eleven_v4` / configured model), stream/return MP3, and write back to S3.
  - **Concurrency Backoff**: `isElevenLabsConcurrencyError()` detects ElevenLabs 429 / concurrent-request saturation and retries with jittered backoff before surfacing errors.
- **Voice Studio Prompt Builder**: `buildVoiceDesignDescription()` constructs deterministic character voice prompts for `POST /api/tts/elevenlabs/generate-voice-preview` and `POST /api/tts/elevenlabs/create-voice-from-preview`.
- **Best-Effort Background Narration**: The reader exposes Media Session play/pause controls and skips visual-only waits while hidden. The iOS app enables background audio and configures a playback audio session. Playback still depends on browser/WebView scheduling; an OS can suspend the app between passages, and Android does not have a foreground playback service.

## 3. End-to-End Data Path & Control Sequence

1. **Passage Narration Request**: Reader calls `ttsService` → checks browser IndexedDB (`audio` store via `cacheService`) → on miss, calls `POST /api/tts/elevenlabs` (protected by `enforceApiQuota("tts", 2)`).
2. **Server Synthesis & Caching (`server/elevenLabsTtsRoutes.ts`)**:
   - Checks S3 audio cache; if missing, calls ElevenLabs TTS API with character's assigned voice ID and voice settings.
   - Records character-count cost (`eleven_v4`, ~$0.18/1K chars) via `recordApiCostEvent` (`server/apiCostTracker.ts`).
   - Uploads generated audio to S3 (best-effort) and returns binary `audio/mpeg` to client.
3. **Playback & Live Word Highlighting**: Audio element timeupdate drives `audioPlaybackProgressStore.set(currentTime / duration)` (silent reader drives `silentPlaybackProgressStore`). Active passage subscribes via `useActiveImmersiveWordIndex`, highlighting only the current word.
4. **Voice Studio (Admin-Only)**:
   - `GET /api/tts/elevenlabs/voices` lists account voices; `GET /api/tts/elevenlabs/subscription` inspects quota.
   - `POST /api/tts/elevenlabs/search-library` + `POST /api/tts/elevenlabs/add-shared-voice` browse/import shared voices.
   - `POST /api/tts/elevenlabs/generate-voice-preview` + `POST /api/tts/elevenlabs/create-voice-from-preview` design and persist custom character voices.
   - `DELETE /api/books/:novelId/voice-config` resets a book's voice assignments.

### Tier-2 Submodule Design Cards
- [`docs/context/04-audio-and-tts/background-narration.md`](./04-audio-and-tts/background-narration.md) — Media Session controls, iOS audio mode, hidden-reader transitions, and platform limitations.

## 4. Pitfalls & Gotchas

- **Never Lift Playback Progress into `App.tsx` React State**: Storing 60Hz `currentTime` in `useState` causes full reader tree re-renders and audio glitches. Always push to `audioPlaybackProgressStore` / `silentPlaybackProgressStore`.
- **Quota vs. Admin Protection**: `POST /api/tts/elevenlabs` is quota-guarded for readers (`enforceApiQuota("tts")`), whereas all Voice Studio management routes (`generate-voice-preview`, `create-voice-from-preview`, `search-library`, `add-shared-voice`, `subscription`) MUST remain `requireAdminMiddleware`-protected in `server.ts`.
- **ElevenLabs Concurrency Limits**: Prefetching too many upcoming dialogue lines simultaneously triggers ElevenLabs 429 concurrency limits; keep client prefetch conservative and preserve `isElevenLabsConcurrencyError` retry logic.
- **Voice Preview Text Length**: ElevenLabs Voice Design requires sample text within strict character bounds (typically 100–1000 chars); always validate/pad preview text before calling the API.
