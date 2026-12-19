# Intro Page Voice Narration Setup Guide

## Overview

The intro page video walkthroughs now support optional **Frank Johnson voice narration** from ElevenLabs. This guide explains how to generate, upload, and enable the narration audio.

## Architecture

### Components

1. **[`src/lib/narrationAudio.tsx`](/workspaces/novel-navigator-latest/src/lib/narrationAudio.tsx)** - Core narration audio management
   - `useNarrationAudio()` hook for syncing audio with video playback
   - `NarrationToggleButton` component for UI control
   - `fetchVideoNarrations()` to load manifest from S3

2. **[`src/services/introNarrationService.ts`](/workspaces/novel-navigator-latest/src/services/introNarrationService.ts)** - Backend API integration
   - Calls existing `/api/tts/elevenlabs` endpoint
   - Uploads generated audio to S3
   - Retrieves audio URLs from S3

3. **[`src/components/IntroductionPage.tsx`](/workspaces/novel-navigator-latest/src/components/IntroductionPage.tsx)** - Updated with narration controls
   - Narration toggle button in video controls
   - Synchronized playback with video timeline

4. **[`data/intro-narration-manifest.json`](/workspaces/novel-navigator-latest/data/intro-narration-manifest.json)** - Narration segment metadata
   - Maps segment IDs to timestamps and text
   - Generated automatically from intro page content

### Data Files

```
data/
├── intro-narration-manifest.json      # Segment metadata (generated)
├── intro-narration-segments.json      # Detailed segment list (generated)
└── intro-narration-audio-generated/   # Generated audio files (local)
```

## Setup Process

### 1. Extract Narration Script (Already Done)

The script extracts narration text from the intro page content:

```bash
npx tsx scripts/generate_intro_narration.ts
```

This creates:
- `data/intro-narration-manifest.json` - Used to load narrations in the app
- `data/intro-narration-segments.json` - Reference for all segments

**Current Narration Segments:** 30 segments across 6 video walkthroughs
- **01. Stacked Reading & Audio** - 7 segments
- **02. Flip Covers & Search** - 5 segments
- **03. Visual Stage** - 5 segments
- **04. Modern English & Languages** - 4 segments
- **05. Character Dossier** - 3 segments
- **06. Study & Offline** - 1 segment

### 2. Generate Audio Files

The backend has pre-configured ElevenLabs integration at `/api/tts/elevenlabs`.

**To generate all audio files:**

```bash
# Start the server in one terminal
ELEVENLABS_API_KEY=sk-... npm run dev

# In another terminal, run batch generation
npx tsx scripts/batch_generate_intro_narration.ts
```

This:
1. Reads `data/intro-narration-manifest.json`
2. Calls `/api/tts/elevenlabs` for each segment with text
3. Saves generated audio files locally to `data/intro-narration-audio-generated/`

**Important:** The ElevenLabs API key must be set in:
- Environment variable: `ELEVENLABS_API_KEY`
- Or GitHub Secrets (for CI/CD)

### 3. Upload to S3

Generated audio files need to be uploaded to S3 under `backgrounds/intro-narration/`:

```bash
# Option A: Use existing S3 upload endpoint
aws s3 cp data/intro-narration-audio-generated/ \
  s3://your-bucket/backgrounds/intro-narration/ \
  --recursive

# Option B: Via backend API
curl -X POST \
  -H "Content-Type: application/octet-stream" \
  --data-binary @stacked-continuous-reading-intro.mp3 \
  "http://localhost:5173/api/s3/upload?key=backgrounds/intro-narration/stacked-continuous-reading-intro.mp3"
```

**Local Development:** If using S3 emulator, files are automatically available.

**Production:** Files must be in S3 bucket at `backgrounds/intro-narration/{segmentId}.mp3`

### 4. Enable in App

The narration toggle button appears automatically when:
1. Audio segments are loaded from manifest
2. Audio files are available in S3

Users can:
- Click the **🔊 volume icon** in video controls to enable/disable narration
- Narration syncs automatically with video playback
- Audio pauses when video pauses

## Configuration

### Voice Settings

**Voice:** Frank Johnson - Deep and Calm

**Current Settings:**
- **Model:** `eleven_monolingual_v1`
- **Stability:** 0.5 (balanced)
- **Similarity Boost:** 0.75 (balanced)

To adjust voice settings, edit:
- Backend: `server/elevenLabsTtsRoutes.ts`
- Frontend: `src/lib/narrationAudio.tsx`

### Audio URL Pattern

```
/api/s3/get?key=backgrounds/intro-narration/{segmentId}.mp3
```

Where `{segmentId}` matches the segment ID in the manifest:
- `stacked-continuous-reading-intro`
- `stk-1`, `stk-2`, ..., `stk-6`
- `library-discovery-intro`
- `lib-1`, `lib-2`, etc.

## Troubleshooting

### No narration button appears
- Check that narration segments were loaded from manifest
- Verify `data/intro-narration-manifest.json` exists
- Check browser console for fetch errors

### Audio doesn't play
- Verify audio files exist in S3: `backgrounds/intro-narration/`
- Check browser console for network errors
- Confirm `/api/s3/get` endpoint is working

### Audio out of sync
- Check `useNarrationAudio()` hook's `syncNarration()` function
- Verify video duration is set correctly
- May need to adjust segment timing if video was edited

### Generation fails
- Verify `ELEVENLABS_API_KEY` is set
- Check API quota at https://elevenlabs.io/app/subscription
- Confirm backend server is running
- Review `batch_generate_intro_narration.ts` output

## Testing

### Local Testing

1. **Generate segments:**
   ```bash
   npx tsx scripts/generate_intro_narration.ts
   ```

2. **Start dev server:**
   ```bash
   npm run dev
   ```

3. **Generate audio (with mock/test key):**
   ```bash
   ELEVENLABS_API_KEY=test npx tsx scripts/batch_generate_intro_narration.ts
   ```

4. **Visit:** http://localhost:5173/

5. **Look for narration toggle button** (🔊 icon) in video controls

### Manual Testing Steps

1. Play intro video walkthrough
2. Click **🔊 narration button** to enable
3. Listen for Frank Johnson narration
4. Pause video - audio should pause
5. Resume - audio should resume from same point
6. Skip to new segment - audio should switch
7. Click to disable - audio stops

## Files Generated

After running `generate_intro_narration.ts`:

**Manifest Format:**
```json
{
  "stacked-continuous-reading": {
    "title": "Continuous Stacked Reading with Audio...",
    "videoSrc": "/videos/intro/stacked-continuous-reading.mp4",
    "narrations": [
      {
        "id": "stacked-continuous-reading-intro",
        "startSec": 0,
        "endSec": 5,
        "text": "Continuous Stacked Reading with Audio...",
        "durationSec": 5,
        "elevenlabsVoiceId": "Frank Johnson - Deep and Calm"
      },
      {
        "id": "stk-1",
        "startSec": 0,
        "endSec": 5.6,
        "text": "Smooth Continuous Reading...",
        ...
      }
    ]
  }
}
```

## Next Steps

1. ✅ Narration extraction scripts created
2. ✅ Manifest generated
3. ✅ Audio generation script ready
4. ⏳ Generate audio files using `batch_generate_intro_narration.ts`
5. ⏳ Upload to S3
6. ✅ UI integrated with toggle button
7. ✅ Video sync logic implemented

## API Endpoints Used

### Backend TTS Generation
```
POST /api/tts/elevenlabs
Content-Type: application/json

{
  "text": "Narration text here",
  "voiceName": "Frank Johnson - Deep and Calm",
  "modelId": "eleven_monolingual_v1",
  "voiceSettings": {
    "stability": 0.5,
    "similarity_boost": 0.75
  }
}

Response: Audio blob (audio/mpeg)
```

### S3 Storage
```
GET /api/s3/get?key=backgrounds/intro-narration/{segmentId}.mp3
POST /api/s3/upload?key=backgrounds/intro-narration/{segmentId}.mp3
```

## References

- ElevenLabs Documentation: https://elevenlabs.io/docs
- Backend TTS Routes: [`server/elevenLabsTtsRoutes.ts`](/workspaces/novel-navigator-latest/server/elevenLabsTtsRoutes.ts)
- S3 Routes: [`server/s3StorageRoutes.ts`](/workspaces/novel-navigator-latest/server/s3StorageRoutes.ts)
- Intro Page Component: [`src/components/IntroductionPage.tsx`](/workspaces/novel-navigator-latest/src/components/IntroductionPage.tsx)

---

**Voice:** Frank Johnson - Deep and Calm
**Status:** Integration Complete ✅ | Audio Generation Ready ⏳ | S3 Upload Required ⏳
