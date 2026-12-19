import type { Express } from "express";
import fs from "fs";
import path from "path";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";
import { readPersistentJsonCache, writePersistentJsonCache } from "./s3AssetCache.ts";
import { recordApiCostEvent } from "./apiCostTracker.ts";

const DEFAULT_NARRATION_VOICE_ID = "VzzQxirNxoUBjt9JX9x1"; // Frank Johnson

function loadIntroNarrationManifest(): Record<string, any> {
  const manifestPath = path.resolve(process.cwd(), "data", "intro-narration-manifest.json");
  try {
    const raw = fs.readFileSync(manifestPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    console.warn(`[IntroNarration] Could not read manifest at ${manifestPath}:`, err);
    return {};
  }
}

const introNarrationManifest = loadIntroNarrationManifest();

const TARGET_LANGUAGE_NAMES: Record<string, string> = {
  es: "Spanish (Español)",
  fr: "French (Français)",
  de: "German (Deutsch)",
  it: "Italian (Italiano)",
  pt: "Portuguese (Português)",
  ru: "Russian (Русский)",
  uk: "Ukrainian (Українська)",
  el: "Greek (Ελληνικά)",
  ja: "Japanese (日本語)",
  zh: "Simplified Chinese (简体中文)",
  ko: "Korean (한국어)",
  ar: "Arabic (العربية)",
  he: "Hebrew (עברית)",
  arc: "Classical Literary Aramaic written in standard square Hebrew/Aramaic script (ארמית)",
  pi: "Pāli written in standard Romanized IAST script with diacritics (Pāli)",
};

const SUPPORTED_LANG_CODES = new Set<string>(["en", ...Object.keys(TARGET_LANGUAGE_NAMES)]);

interface AllowlistedSegment {
  id: string;
  text: string;
  durationSec: number;
  voiceId: string;
}

const SEGMENT_ALLOWLIST = new Map<string, AllowlistedSegment>();
for (const video of Object.values(introNarrationManifest as Record<string, any>)) {
  if (!Array.isArray(video?.narrations)) continue;
  for (const seg of video.narrations) {
    if (typeof seg?.id === "string" && typeof seg?.text === "string") {
      const durationSec =
        typeof seg.durationSec === "number" && Number.isFinite(seg.durationSec) && seg.durationSec > 0
          ? seg.durationSec
          : typeof seg.endSec === "number" && typeof seg.startSec === "number"
            ? Math.max(1, seg.endSec - seg.startSec)
            : 4;
      SEGMENT_ALLOWLIST.set(seg.id, {
        id: seg.id,
        text: seg.text.trim(),
        durationSec,
        voiceId:
          typeof seg.elevenlabsVoiceId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(seg.elevenlabsVoiceId)
            ? seg.elevenlabsVoiceId
            : DEFAULT_NARRATION_VOICE_ID,
      });
    }
  }
}

function getConfinedS3LocalPath(key: string): string | null {
  const s3LocalDir = path.resolve(process.cwd(), "s3_local");
  const resolved = path.resolve(s3LocalDir, key);
  if (!resolved.startsWith(s3LocalDir + path.sep)) return null;
  return resolved;
}

async function readMp3FromCache(
  s3Client: S3Client | null,
  bucket: string | undefined,
  key: string,
): Promise<Buffer | null> {
  if (s3Client && bucket) {
    try {
      const res = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (res.Body) {
        const bytes = await res.Body.transformToByteArray();
        if (bytes.byteLength > 256) return Buffer.from(bytes);
      }
    } catch (err: any) {
      const code = err?.name || err?.Code || "";
      const status = err?.$metadata?.httpStatusCode;
      if (code !== "NoSuchKey" && code !== "NotFound" && status !== 404) {
        console.warn(`[IntroNarration] S3 read error for ${key}:`, err);
      }
    }
  }

  const localPath = getConfinedS3LocalPath(key);
  if (localPath && fs.existsSync(localPath)) {
    try {
      const buf = fs.readFileSync(localPath);
      if (buf.byteLength > 256) return buf;
    } catch {
      // Ignore local read error
    }
  }
  return null;
}

async function writeMp3ToCache(
  s3Client: S3Client | null,
  bucket: string | undefined,
  key: string,
  buffer: Buffer,
): Promise<void> {
  if (buffer.byteLength <= 256 || buffer.byteLength > 5 * 1024 * 1024) return;

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ContentType: "audio/mpeg",
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
      return;
    } catch (err) {
      console.warn(`[IntroNarration] S3 write error for ${key}:`, err);
    }
  }

  const localPath = getConfinedS3LocalPath(key);
  if (localPath) {
    try {
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      const tmp = `${localPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, localPath);
    } catch (err) {
      console.warn(`[IntroNarration] Local cache write error for ${key}:`, err);
    }
  }
}

export interface IntroNarrationRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  withGeminiRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
}

const inFlightGenerations = new Map<string, Promise<Buffer>>();
const translationMemCache = new Map<string, string>();

/**
 * Registers allowlisted, permanently cached multilingual intro narration audio route.
 * Only serves/synthesizes segments listed in `data/intro-narration-manifest.json`.
 */
export function registerIntroNarrationRoutes(
  app: Express,
  deps: IntroNarrationRoutesDeps,
): void {
  const { getGenAI, getS3Client, getS3Bucket, withGeminiRetry } = deps;

  const translateSegmentForVoiceover = async (
    segment: AllowlistedSegment,
    targetLanguage: string,
  ): Promise<string> => {
    const cacheKey = `${targetLanguage}:${segment.id}`;
    const memHit = translationMemCache.get(cacheKey);
    if (memHit) return memHit;

    const s3Client = getS3Client();
    const s3Bucket = getS3Bucket();
    const s3TransKey = `reference-cache/intro-narration-translations/${targetLanguage}/${segment.id}.json`;

    const cached = await readPersistentJsonCache<{ translated?: string }>({
      s3Client,
      bucket: s3Bucket,
      key: s3TransKey,
    }).catch(() => null);

    if (typeof cached?.translated === "string" && cached.translated.trim()) {
      const hit = cached.translated.trim();
      translationMemCache.set(cacheKey, hit);
      return hit;
    }

    const gAI = getGenAI();
    if (!gAI) {
      throw new Error("Translation service is unavailable.");
    }

    const languageName = TARGET_LANGUAGE_NAMES[targetLanguage];
    const targetWordsHint = Math.max(3, Math.round(segment.durationSec * 2.1));
    const response = await withGeminiRetry(() =>
      gAI.models.generateContent({
        model: "gemini-helium",
        contents: [
          `Translate this short product walkthrough voiceover line into natural, spoken ${languageName}.`,
          `Keep it concise so it reads aloud comfortably in under ${Math.max(1.5, segment.durationSec - 0.5).toFixed(1)} seconds (roughly ${targetWordsHint} words or fewer equivalent), preserving the exact meaning and warm editorial tone.`,
          `Return JSON with a single "translated" string.`,
          "",
          JSON.stringify({ text: segment.text }),
        ].join("\n"),
        config: {
          systemInstruction: `You are an expert voiceover translator localizing Novel Navigator's product walkthrough into ${languageName}. Keep translations crisp, idiomatic, and suitable for natural text-to-speech pacing.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translated: { type: Type.STRING },
            },
            required: ["translated"],
          },
        },
      }),
    );

    const parsed = JSON.parse((response.text ?? "{}").trim()) as { translated?: unknown };
    const translated =
      typeof parsed?.translated === "string" && parsed.translated.trim()
        ? parsed.translated.trim()
        : segment.text;

    translationMemCache.set(cacheKey, translated);
    void writePersistentJsonCache({
      s3Client,
      bucket: s3Bucket,
      key: s3TransKey,
      data: {
        version: 1,
        segmentId: segment.id,
        targetLanguage,
        sourceText: segment.text,
        translated,
        savedAt: new Date().toISOString(),
      },
    }).catch(() => {});

    return translated;
  };

  const synthesizeSegmentMp3 = async (
    text: string,
    voiceId: string,
    targetLanguage: string,
  ): Promise<Buffer> => {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("ElevenLabs API key not configured.");
    }

    const langCode =
      targetLanguage.length === 2 && targetLanguage !== "pi" ? targetLanguage : undefined;

    const callElevenLabs = async (includeLangCode: boolean) => {
      const startedAt = Date.now();
      const body: Record<string, unknown> = {
        text,
        model_id: "eleven_v4",
        voice_settings: {
          stability: 0.55,
          similarity_boost: 0.75,
        },
      };
      if (includeLangCode && langCode) {
        body.language_code = langCode;
      }

      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": apiKey,
          },
          body: JSON.stringify(body),
        },
      );

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        const msg = String(
          (errData as any)?.detail?.message || (errData as any)?.message || `HTTP ${response.status}`,
        );
        recordApiCostEvent({
          provider: "elevenlabs",
          model: "eleven_v4",
          module: "Intro Narration",
          purpose: `Synthesize Intro (${targetLanguage})`,
          callType: "tts",
          characterCount: text.length,
          durationMs: Date.now() - startedAt,
          status: "error",
          errorMessage: msg,
        });
        return { ok: false as const, status: response.status, msg };
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      recordApiCostEvent({
        provider: "elevenlabs",
        model: "eleven_v4",
        module: "Intro Narration",
        purpose: `Synthesize Intro (${targetLanguage})`,
        callType: "tts",
        characterCount: text.length,
        durationMs: Date.now() - startedAt,
        status: "success",
      });
      return { ok: true as const, buffer };
    };

    let result = await callElevenLabs(true);
    if (!result.ok && result.status === 400 && langCode && /language[_\s]?code/i.test(result.msg)) {
      result = await callElevenLabs(false);
    }
    if (!result.ok) {
      throw new Error(`ElevenLabs synthesis failed: ${result.msg}`);
    }
    return result.buffer;
  };

  app.get("/api/intro-narration/audio", async (req, res) => {
    const segmentId =
      typeof req.query.segmentId === "string" ? req.query.segmentId.trim() : "";
    const lang =
      typeof req.query.lang === "string" ? req.query.lang.trim().toLowerCase() : "en";

    const segment = SEGMENT_ALLOWLIST.get(segmentId);
    if (!segment) {
      return res.status(400).json({ error: "Invalid intro narration segmentId." });
    }
    if (!SUPPORTED_LANG_CODES.has(lang)) {
      return res.status(400).json({ error: "Unsupported narration language." });
    }

    const s3Client = getS3Client();
    const s3Bucket = getS3Bucket();

    const sendMp3 = (buf: Buffer, cacheStatus: string) => {
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", String(buf.byteLength));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Intro-Narration-Cache", cacheStatus);
      return res.status(200).send(buf);
    };

    // English segments are pre-generated static assets
    if (lang === "en") {
      const enKey = `backgrounds/intro-narration/${segment.id}.mp3`;
      const enBuf = await readMp3FromCache(s3Client, s3Bucket, enKey);
      if (enBuf) return sendMp3(enBuf, "hit-s3");

      const localFallback = path.resolve(
        process.cwd(),
        "data",
        "intro-narration-audio-generated",
        `${segment.id}.mp3`,
      );
      if (fs.existsSync(localFallback)) {
        const buf = fs.readFileSync(localFallback);
        if (buf.byteLength > 256) return sendMp3(buf, "hit-local");
      }
      return res.status(404).json({ error: "English narration segment not found." });
    }

    const s3Key = `backgrounds/intro-narration/${lang}/${segment.id}.mp3`;
    const cachedBuf = await readMp3FromCache(s3Client, s3Bucket, s3Key);
    if (cachedBuf) return sendMp3(cachedBuf, "hit");

    const flightKey = `${lang}:${segment.id}`;
    let pending = inFlightGenerations.get(flightKey);
    if (!pending) {
      pending = (async () => {
        const translatedText = await translateSegmentForVoiceover(segment, lang);
        const mp3Buffer = await synthesizeSegmentMp3(
          translatedText,
          segment.voiceId,
          lang,
        );
        await writeMp3ToCache(s3Client, s3Bucket, s3Key, mp3Buffer);
        return mp3Buffer;
      })();
      inFlightGenerations.set(flightKey, pending);
      pending.finally(() => {
        inFlightGenerations.delete(flightKey);
      });
    }

    try {
      const mp3Buffer = await pending;
      return sendMp3(mp3Buffer, "generated");
    } catch (err: any) {
      console.warn(`[IntroNarration] Failed to generate ${flightKey}:`, err);
      return res.status(502).json({
        error: "Failed to generate translated narration audio.",
        message: err?.message || "Unknown error",
      });
    }
  });
}
