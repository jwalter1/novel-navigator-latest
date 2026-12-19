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
}

/**
 * Concise spoken scripts sized specifically for each step's effective video window
 * at natural `eleven_v4` 1.0x pacing. Falls back to title + explanation if a new step is added.
 */
const TIMED_STEP_SCRIPTS: Record<string, string> = {
  // 01. Stacked Reading & Audio (46.77s)
  "stk-1": "Read continuously in Stacked View with hands-free Auto-Scroll and Auto-Next.",
  "stk-2": "Open any passage menu and click Highlight to save favorite lines in warm gold.",
  "stk-3": "Turn any passage into a formatted literary quote card ready to download or share.",
  "stk-4": "Open Companion from the toolbar to ask about irony, themes, or historical context—grounded in the exact chapter and passage you are reading.",
  "stk-5": "Tap any speaker portrait inline for their full dossier.",
  "stk-6": "Switch directly from any character dossier into the interactive Relationship Map to trace how every family, romantic, and social tie in the novel connects.",

  // 02. Library Discovery (24.44s)
  "lib-1": "Switch to Visual Covers view.",
  "lib-2": "Hover any cover to flip it in 3D and read its inside-flap premise.",
  "lib-3": "Search every book, verse, and character at once.",
  "lib-4": "Every Title Page lets you pick Unabridged or Abridged, launch Visual Stage or Stacked Reading View, and inspect Dramatis Personae or Relationship Maps.",

  // 03. Genesis Visual Stage (29.80s)
  "gen-1": "Genesis pairs Scripture with illustrated scenes.",
  "gen-2": "Step verse by verse as artwork flows from Creation into Eden.",
  "gen-3": "Switch to Stacked View for continuous book scrolling.",
  "gen-4": "Every passage row in Stacked Reading View keeps inline Read Here narration, highlights, bookmarks, and quick-explain study tools right at your fingertips.",

  // 04. Hamlet Modern English & 16 Languages (11.84s)
  "ham-1": "Read Shakespeare’s First Folio verse at Elsinore.",
  "ham-2": "The Modern English companion stays locked in sync for each passage or scene.",
  "ham-3": "Sixteen languages.",

  // 05. Character Dossier & Relationship Map (20.17s)
  "char-1": "Click any speaker portrait inline to inspect the illustrated cast.",
  "char-2": "Select any character to inspect their painted portrait, temperament, and literary role.",
  "char-3": "Switch to the Relationship Map and click any portrait node to spotlight family, romantic, and rival ties.",

  // 06. Study & Offline (17.40s)
  "std-1": "Read Jane Austen in warm light.",
  "std-2": "Tune typography, themes, and soundscapes.",
  "std-3": "Ask the spoiler-aware Companion about this scene.",
  "std-4": "Download entire classics locally so books, bookmarks, and highlights stay ready offline.",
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
      const text = TIMED_STEP_SCRIPTS[overlay.id] ?? `${overlay.title}. ${overlay.explanation}`;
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
      audioVersion: "v4timed1",
      narrations: videoSegments.map((seg) => ({
        id: seg.segmentId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: sanitizeForTts(seg.text),
        durationSec: seg.durationSec,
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
