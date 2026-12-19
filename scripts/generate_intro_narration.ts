/**
 * Script to generate and embed voice narration from ElevenLabs Frank Johnson voice
 * for all 6 intro page video walkthroughs.
 * 
 * Usage: tsx scripts/generate_intro_narration.ts
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { INTRODUCTION_PAGE_CONTENT, type VideoWalkthroughChapter } from "../src/data/introductionPageContent.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

interface NarrationSegment {
  videoId: string;
  segmentId: string;
  startSec: number;
  endSec: number;
  text: string;
  durationSec: number;
}

/**
 * Extracts narration text from all video walkthroughs
 */
function extractNarrationSegments(): NarrationSegment[] {
  const segments: NarrationSegment[] = [];

  INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.forEach((video: VideoWalkthroughChapter) => {
    // Add title and subtitle as introduction
    const introText = `${video.title}. ${video.subtitle}`;
    segments.push({
      videoId: video.id,
      segmentId: `${video.id}-intro`,
      startSec: 0,
      endSec: 5,
      text: introText,
      durationSec: 5,
    });

    // Add each overlay's title and explanation as narration
    video.overlays.forEach((overlay) => {
      const overlayText = `${overlay.title}. ${overlay.explanation}`;
      const durationSec = overlay.endSec - overlay.startSec;
      
      segments.push({
        videoId: video.id,
        segmentId: overlay.id,
        startSec: overlay.startSec,
        endSec: overlay.endSec,
        text: overlayText,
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
    .replace(/[•·]/g, "-") // Replace bullet points with dashes
    .replace(/\s+/g, " ") // Normalize whitespace
    .trim();
}

/**
 * Generates a narration manifest that can be used by video processing
 */
function generateNarrationManifest(segments: NarrationSegment[]): object {
  const manifest: Record<string, any> = {};

  INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.forEach((video: VideoWalkthroughChapter) => {
    const videoSegments = segments.filter((seg) => seg.videoId === video.id);
    
    manifest[video.id] = {
      title: video.title,
      videoSrc: video.videoSrc,
      narrations: videoSegments.map((seg) => ({
        id: seg.segmentId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: sanitizeForTts(seg.text),
        durationSec: seg.durationSec,
        elevenlabsVoiceId: "Frank Johnson - Deep and Calm", // Will be resolved to actual voice ID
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
