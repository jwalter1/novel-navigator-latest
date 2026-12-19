/**
 * Script to generate timed voice narration scripts (ElevenLabs Frank Johnson voice)
 * for all 6 intro page video walkthroughs.
 *
 * Each step segment is crafted to fit cleanly within its video overlay window
 * and capped to the actual MP4 duration so narration never overlaps or gets cut off.
 *
 * Usage: npx tsx scripts/generate_intro_narration.ts
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { INTRODUCTION_PAGE_CONTENT, type VideoWalkthroughChapter } from "../src/data/introductionPageContent.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const FRANK_JOHNSON_VOICE_ID = "VzzQxirNxoUBjt9JX9x1";

interface NarrationSegment {
  videoId: string;
  segmentId: string;
  startSec: number;
  endSec: number;
  text: string;
  durationSec: number;
  voiceSpeed: number;
}

/**
 * Concise spoken scripts sized specifically for each step's effective video window
 * (~2.4 words/sec at 1.0x speed). Falls back to title + explanation if a new step is added.
 */
const TIMED_STEP_SCRIPTS: Record<string, { text: string; voiceSpeed?: number }> = {
  // 01. Stacked Reading & Audio (46.77s)
  "stk-1": {
    text: "Read continuously in Light Mode Stacked View with hands-free Auto-Scroll and Auto-Next.",
    voiceSpeed: 1.05,
  },
  "stk-2": {
    text: "Open any passage menu and click Highlight to save favorite lines in warm gold.",
    voiceSpeed: 1.05,
  },
  "stk-3": {
    text: "Turn any passage into a formatted literary quote card ready to download or share.",
    voiceSpeed: 1.05,
  },
  "stk-4": {
    text: "Open Companion from the toolbar to ask about irony, themes, or historical context—grounded in the exact chapter and passage you are reading.",
    voiceSpeed: 1.0,
  },
  "stk-5": {
    text: "Tap any speaker portrait inline for their full dossier.",
    voiceSpeed: 1.08,
  },
  "stk-6": {
    text: "Switch directly from any character dossier into the interactive Relationship Map to trace how every family, romantic, and social tie in the novel connects.",
    voiceSpeed: 1.0,
  },

  // 02. Library Discovery (24.44s)
  "lib-1": {
    text: "Switch to Visual Covers view.",
    voiceSpeed: 1.12,
  },
  "lib-2": {
    text: "Hover any cover to flip it in 3D and read its inside-flap premise.",
    voiceSpeed: 1.05,
  },
  "lib-3": {
    text: "Search every book, verse, character, and highlight at once.",
    voiceSpeed: 1.08,
  },
  "lib-4": {
    text: "Every Title Page lets you pick Unabridged or Abridged, launch Visual Stage or Stacked Reading View, and inspect Dramatis Personae or Relationship Maps.",
    voiceSpeed: 1.0,
  },

  // 03. Genesis Visual Stage (29.80s)
  "gen-1": {
    text: "Genesis chapter one pairs verbatim Scripture with illustrated scenes.",
    voiceSpeed: 1.08,
  },
  "gen-2": {
    text: "Step verse by verse as artwork transitions seamlessly from Creation into Eden.",
    voiceSpeed: 1.05,
  },
  "gen-3": {
    text: "Switch to Stacked View anytime for smooth, continuous book scrolling.",
    voiceSpeed: 1.08,
  },
  "gen-4": {
    text: "Every passage row in Stacked Reading View keeps inline Read Here narration, highlights, bookmarks, and quick-explain study tools right at your fingertips.",
    voiceSpeed: 1.0,
  },

  // 04. Hamlet Modern English & 16 Languages (11.84s)
  "ham-1": {
    text: "Read Shakespeare’s original First Folio verse at Elsinore.",
    voiceSpeed: 1.08,
  },
  "ham-2": {
    text: "The Modern English companion stays locked in sync for each passage or scene.",
    voiceSpeed: 1.05,
  },
  "ham-3": {
    text: "Translate across sixteen languages.",
    voiceSpeed: 1.15,
  },

  // 05. Character Dossier & Relationship Map (20.17s)
  "char-1": {
    text: "Click any speaker portrait inline to inspect the illustrated cast.",
    voiceSpeed: 1.08,
  },
  "char-2": {
    text: "Select Elizabeth Bennet, Mr. Darcy, or Mrs. Bennet to inspect their painted portrait, temperament, and literary role.",
    voiceSpeed: 1.02,
  },
  "char-3": {
    text: "Switch to the Relationship Map and click any portrait node to spotlight family, romantic, and rival ties.",
    voiceSpeed: 1.02,
  },

  // 06. Study & Offline (17.40s)
  "std-1": {
    text: "Read Jane Austen in warm Regency light.",
    voiceSpeed: 1.1,
  },
  "std-2": {
    text: "Customize typography, themes, pacing, and ambient soundscapes.",
    voiceSpeed: 1.1,
  },
  "std-3": {
    text: "Ask the spoiler-aware Companion about this scene.",
    voiceSpeed: 1.1,
  },
  "std-4": {
    text: "Download entire classics locally so books, bookmarks, and highlights stay ready offline.",
    voiceSpeed: 1.02,
  },
};

function readMp4DurationSec(videoSrc: string): number | null {
  const diskPath = path.join(PROJECT_ROOT, "static-media", videoSrc.replace(/^\//, ""));
  if (!fs.existsSync(diskPath)) return null;
  const data = fs.readFileSync(diskPath);
  const idx = data.indexOf("mvhd");
  if (idx === -1) return null;
  const ver = data[idx + 4];
  const timescale = ver === 0 ? data.readUInt32BE(idx + 16) : data.readUInt32BE(idx + 24);
  const dur = ver === 0 ? data.readUInt32BE(idx + 20) : Number(data.readBigUInt64BE(idx + 28));
  return timescale > 0 ? dur / timescale : null;
}

/**
 * Extracts timed, non-overlapping narration segments matching each video's overlay beats
 */
function extractNarrationSegments(): NarrationSegment[] {
  const segments: NarrationSegment[] = [];

  INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.forEach((video: VideoWalkthroughChapter) => {
    const mp4Duration = readMp4DurationSec(video.videoSrc);

    video.overlays.forEach((overlay) => {
      const timed = TIMED_STEP_SCRIPTS[overlay.id];
      const text = timed ? timed.text : `${overlay.title}. ${overlay.explanation}`;
      const voiceSpeed = timed?.voiceSpeed ?? 1.0;
      const effectiveEnd =
        mp4Duration !== null ? Math.min(overlay.endSec, Math.round(mp4Duration * 100) / 100) : overlay.endSec;
      const durationSec = Math.max(0.5, Math.round((effectiveEnd - overlay.startSec) * 100) / 100);

      segments.push({
        videoId: video.id,
        segmentId: overlay.id,
        startSec: overlay.startSec,
        endSec: effectiveEnd,
        text,
        durationSec,
        voiceSpeed,
      });
    });
  });

  return segments;
}

/**
 * Formats text for ElevenLabs TTS (removes special characters, cleans up)
 */
function sanitizeForTts(text: string): string {
  return text
    .replace(/[•·]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Generates a narration manifest consumed by the frontend and batch TTS script
 */
function generateNarrationManifest(segments: NarrationSegment[]): object {
  const manifest: Record<string, any> = {};

  INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.forEach((video: VideoWalkthroughChapter) => {
    const videoSegments = segments.filter((seg) => seg.videoId === video.id);

    manifest[video.id] = {
      title: video.title,
      videoSrc: video.videoSrc,
      audioVersion: "timed2",
      narrations: videoSegments.map((seg) => ({
        id: seg.segmentId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: sanitizeForTts(seg.text),
        durationSec: seg.durationSec,
        voiceSpeed: seg.voiceSpeed,
        elevenlabsVoiceId: FRANK_JOHNSON_VOICE_ID,
      })),
    };
  });

  return manifest;
}

async function main() {
  console.log("🎬 Generating intro narration segments...\n");

  const segments = extractNarrationSegments();
  
  console.log(`✅ Extracted ${segments.length} narration segments from ${INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.length} videos\n`);

  // Group by video
  const byVideo: Record<string, NarrationSegment[]> = {};
  segments.forEach((seg) => {
    if (!byVideo[seg.videoId]) byVideo[seg.videoId] = [];
    byVideo[seg.videoId].push(seg);
  });

  // Log summary
  Object.entries(byVideo).forEach(([videoId, videoSegments]) => {
    console.log(`📹 ${videoId}:`);
    videoSegments.forEach((seg) => {
      console.log(`   - [${seg.startSec}s - ${seg.endSec}s] ${seg.text.substring(0, 60)}...`);
    });
    console.log();
  });

  // Generate manifest
  const manifest = generateNarrationManifest(segments);
  const manifestPath = path.join(PROJECT_ROOT, "data", "intro-narration-manifest.json");
  
  // Ensure data directory exists
  const dataDir = path.join(PROJECT_ROOT, "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`✅ Narration manifest saved to: ${manifestPath}\n`);

  // Also save segments for reference
  const segmentsPath = path.join(PROJECT_ROOT, "data", "intro-narration-segments.json");
  fs.writeFileSync(segmentsPath, JSON.stringify(segments, null, 2));
  console.log(`✅ Narration segments saved to: ${segmentsPath}\n`);

  console.log("🎙️ Next steps:");
  console.log("1. Use the manifest to generate audio via ElevenLabs API");
  console.log("2. Store generated audio files to S3 under: backgrounds/intro-narration/");
  console.log("3. Update IntroductionPage component to load and play narration audio");
}

main().catch((err) => {
  console.error("❌ Error:", err);
  process.exit(1);
});
