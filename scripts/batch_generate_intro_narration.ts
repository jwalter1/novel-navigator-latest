/**
 * Batch-generate intro narration audio files via ElevenLabs API
 * 
 * This script:
 * 1. Reads the narration manifest
 * 2. Calls ElevenLabs API directly for each segment
 * 3. Saves MP3 files locally
 * 
 * Usage: 
 *   npx tsx scripts/batch_generate_intro_narration.ts
 *   (uses ELEVENLABS_API_KEY from environment)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import https from "https";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

interface NarrationSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  durationSec: number;
  voiceSpeed?: number;
  elevenlabsVoiceId: string;
}

interface VideoNarrations {
  title: string;
  videoSrc: string;
  audioVersion?: string;
  narrations: NarrationSegment[];
}

function measureMp3DurationSec(data: Buffer): number {
  let pos = 0;
  if (data.subarray(0, 3).toString("ascii") === "ID3") {
    const size =
      ((data[6] & 0x7f) << 21) |
      ((data[7] & 0x7f) << 14) |
      ((data[8] & 0x7f) << 7) |
      (data[9] & 0x7f);
    pos = 10 + size;
  }
  const bitratesV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const sratesV1 = [44100, 48000, 32000, 0];
  let totalSec = 0;
  while (pos + 4 <= data.length) {
    if (data[pos] === 0xff && (data[pos + 1] & 0xe0) === 0xe0) {
      const b1 = data[pos + 1];
      const b2 = data[pos + 2];
      const ver = (b1 >> 3) & 3;
      const layer = (b1 >> 1) & 3;
      const brIdx = (b2 >> 4) & 0xf;
      const srIdx = (b2 >> 2) & 3;
      const pad = (b2 >> 1) & 1;
      if (ver === 3 && layer === 1 && brIdx > 0 && brIdx < 15 && srIdx < 3) {
        const br = bitratesV1L3[brIdx] * 1000;
        const sr = sratesV1[srIdx];
        const flen = Math.floor((144 * br) / sr) + pad;
        totalSec += 1152 / sr;
        pos += flen;
        continue;
      }
    }
    pos += 1;
  }
  return totalSec;
}

const API_KEY = process.env.ELEVENLABS_API_KEY;
const ELEVENLABS_API_URL = "https://api.elevenlabs.io/v1";

if (!API_KEY) {
  console.error("❌ ELEVENLABS_API_KEY environment variable is required");
  process.exit(1);
}

/**
 * Makes an HTTPS request to ElevenLabs API (handles binary data)
 */
function makeRequest(
  method: string,
  url: string,
  body?: object,
  isBinary: boolean = false,
): Promise<{ status: number; data: Buffer | object }> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);

    const requestHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      "xi-api-key": API_KEY,
    };

    const options = {
      method,
      headers: requestHeaders,
    };

    const request = https.request(urlObj, options, (response) => {
      const chunks: Buffer[] = [];

      response.on("data", (chunk) => {
        chunks.push(chunk);
      });

      response.on("end", () => {
        const buffer = Buffer.concat(chunks);

        if (isBinary) {
          resolve({ status: response.statusCode || 200, data: buffer });
        } else {
          try {
            const parsed = buffer.length ? JSON.parse(buffer.toString()) : {};
            resolve({ status: response.statusCode || 200, data: parsed });
          } catch (error) {
            resolve({ status: response.statusCode || 200, data: { raw: buffer.toString() } });
          }
        }
      });
    });

    request.on("error", reject);

    if (body) {
      request.write(JSON.stringify(body));
    }

    request.end();
  });
}

/**
 * Calls ElevenLabs TTS API to generate audio
 */
async function generateAudioViaElevenLabs(
  text: string,
  voiceId: string,
  voiceSpeed: number = 1.0,
): Promise<Buffer | null> {
  try {
    const clampedSpeed = Math.max(0.7, Math.min(1.2, voiceSpeed));
    console.log(`  🎙️  Generating audio (${clampedSpeed}x): "${text.substring(0, 60)}..."`);

    const response = await makeRequest(
      "POST",
      `${ELEVENLABS_API_URL}/text-to-speech/${voiceId}`,
      {
        text,
        model_id: "eleven_flash_v2_5",
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75,
          speed: clampedSpeed,
        },
      },
      true, // isBinary = true for audio response
    );

    if (response.status !== 200) {
      console.error(
        `    ❌ API returned status ${response.status}: ${response.data.toString ? response.data.toString() : response.data}`,
      );
      return null;
    }

    if (response.data instanceof Buffer) {
      const actualSec = measureMp3DurationSec(response.data);
      console.log(`    ✅ Audio generated (${actualSec.toFixed(2)}s, ${response.data.length} bytes)`);
      return response.data;
    }

    console.log(`    ❌ Unexpected response type`);
    return null;
  } catch (error) {
    console.error(`    ❌ Request failed:`, error);
    return null;
  }
}

/**
 * Uploads audio blob to S3 via backend
 */
async function uploadToS3(
  audioBuffer: Buffer,
  s3Key: string,
): Promise<boolean> {
  try {
    console.log(`  📤 Uploading to S3: ${s3Key}`);

    // For now, just save locally for testing
    // In production, this would go to S3
    const audioDir = path.join(PROJECT_ROOT, "data", "intro-narration-audio-generated");
    if (!fs.existsSync(audioDir)) {
      fs.mkdirSync(audioDir, { recursive: true });
    }

    const filename = s3Key.split("/").pop() || "audio.mp3";
    const filepath = path.join(audioDir, filename);
    fs.writeFileSync(filepath, audioBuffer);

    console.log(`    ✅ Saved to: ${filepath}`);
    return true;
  } catch (error) {
    console.error(`    ❌ Upload failed:`, error);
    return false;
  }
}

/**
 * Main batch generation function
 */
async function generateAllNarrations() {
  console.log("🎬 Starting batch intro narration generation...\n");

  const manifestPath = path.join(PROJECT_ROOT, "data", "intro-narration-manifest.json");

  if (!fs.existsSync(manifestPath)) {
    console.error("❌ Manifest not found at:", manifestPath);
    console.error("Run: npx tsx scripts/generate_intro_narration.ts first");
    process.exit(1);
  }

  const manifest: Record<string, VideoNarrations> = JSON.parse(
    fs.readFileSync(manifestPath, "utf-8"),
  );

  const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
  const onlyIds = onlyArg
    ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean))
    : null;

  let totalGenerated = 0;
  let totalFailed = 0;

  for (const [videoId, videoData] of Object.entries(manifest)) {
    console.log(`\n📹 ${videoId}`);
    console.log(`   ${videoData.title}\n`);

    for (const segment of videoData.narrations) {
      if (onlyIds && !onlyIds.has(segment.id)) continue;
      try {
        const audioBuffer = await generateAudioViaElevenLabs(
          segment.text,
          segment.elevenlabsVoiceId,
          segment.voiceSpeed ?? 1.0,
        );

        if (audioBuffer) {
          const actualSec = measureMp3DurationSec(audioBuffer);
          const fitMark = actualSec <= segment.durationSec ? "✅ fits" : `⚠️ +${(actualSec - segment.durationSec).toFixed(2)}s over`;
          const s3Key = `backgrounds/intro-narration/${segment.id}.mp3`;
          const uploaded = await uploadToS3(audioBuffer, s3Key);

          if (uploaded) {
            totalGenerated++;
            console.log(`    └─ ${segment.id}: ${actualSec.toFixed(2)}s / ${segment.durationSec.toFixed(2)}s (${fitMark})`);
          } else {
            totalFailed++;
            console.log(`    └─ ${segment.id}: ⚠️ (upload failed)`);
          }
        } else {
          totalFailed++;
          console.log(`    └─ ${segment.id}: ❌`);
        }

        // Rate limiting - small delay between requests
        await new Promise((resolve) => setTimeout(resolve, 300));
      } catch (error) {
        totalFailed++;
        console.error(`    └─ ${segment.id}: ❌ Exception:`, error);
      }
    }
  }

  console.log(`\n${"=".repeat(60)}`);
  console.log(
    `✅ Generated: ${totalGenerated} | ❌ Failed: ${totalFailed} | Total: ${totalGenerated + totalFailed}`,
  );
  console.log(`${"=".repeat(60)}\n`);

  if (totalFailed > 0) {
    console.warn(
      "⚠️  Some narrations failed to generate. Check the logs above.\n",
    );
  }

  console.log("📋 Next steps:");
  console.log("1. Generated audio files are in: data/intro-narration-audio-generated/");
  console.log("2. If using local S3 emulator, files are ready for playback");
  console.log("3. For production, upload to actual S3 bucket under: backgrounds/intro-narration/");
  console.log("4. Update IntroductionPage component to load narration audio\n");
}

generateAllNarrations().catch((error) => {
  console.error("❌ Fatal error:", error);
  process.exit(1);
});
