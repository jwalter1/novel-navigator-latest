import fs from "fs";
import path from "path";
import type { Express } from "express";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import {
  appendAdaptationMediaSigToUrl,
  blockIfUnauthorizedAdaptation,
} from "./adaptationAccess.ts";

export const VALID_COVER_NOVEL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (!buf || buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export interface CoverAnimationRoutesDeps {
  getGenAIV1Beta: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticMediaDir: string;
  formatGeminiRouteError: (
    error: any,
    fallbackLabel: string,
  ) => { statusCode: number; error: string; message: string };
}

/**
 * Registers cover art animation routes:
 * - GET /api/cover-video/:novelId (public lookup of saved S3 animated cover)
 * - POST /api/animate-cover (admin-only generation via gemini-omni-1.2-flash -> S3)
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware` on `/api/animate-cover`.
 */
export function registerCoverAnimationRoutes(
  app: Express,
  deps: CoverAnimationRoutesDeps,
): void {
  const {
    getGenAIV1Beta,
    getS3Client,
    getS3Bucket,
    staticMediaDir,
    formatGeminiRouteError,
  } = deps;

  const inFlightCoverAnimations = new Set<string>();

  async function readS3BufferIfSafe(
    client: S3Client | null,
    bucket: string | undefined,
    rawKey: string,
  ): Promise<Buffer | null> {
    if (!client || !bucket || typeof rawKey !== "string") return null;
    const key = rawKey.trim().replace(/^\/+/, "");
    if (!key || key.includes("\0") || key.includes("\\")) return null;
    if (key.split("/").some((segment) => segment === "..")) return null;
    if (key.toLowerCase().startsWith("users/")) return null;

    try {
      const response = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!response.Body) return null;
      const chunks: Buffer[] = [];
      for await (const chunk of response.Body as any) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }

  async function loadCoverImageForAnimation(
    novelId: string,
    coverUrlHint: unknown,
    client: S3Client | null,
    bucket: string | undefined,
  ): Promise<{ buffer: Buffer; mimeType: string; source: string } | null> {
    const imagesRoot = path.resolve(staticMediaDir, "images");
    const coversRoot = path.resolve(staticMediaDir, "images", "covers");

    const readLocalImageIfSafe = (relAfterImages: string): Buffer | null => {
      if (
        !relAfterImages ||
        relAfterImages.includes("\0") ||
        relAfterImages.includes("\\")
      ) {
        return null;
      }
      const cleaned = relAfterImages.replace(/^\/+/, "");
      if (cleaned.split("/").some((segment) => segment === "..")) return null;
      const resolved = path.resolve(imagesRoot, cleaned);
      if (!resolved.startsWith(imagesRoot + path.sep)) return null;
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
      return fs.readFileSync(resolved);
    };

    // 1. Try the exact displayed cover hint if it points to local /images/ or internal /api/s3/get
    if (
      typeof coverUrlHint === "string" &&
      coverUrlHint.trim().length > 0 &&
      coverUrlHint.length <= 512
    ) {
      const trimmed = coverUrlHint.trim();
      if (trimmed.startsWith("/images/")) {
        const pathWithoutQuery = trimmed.split(/[?#]/)[0];
        let decodedRel = "";
        try {
          decodedRel = decodeURIComponent(
            pathWithoutQuery.slice("/images/".length),
          );
        } catch {
          decodedRel = "";
        }
        const buf = readLocalImageIfSafe(decodedRel);
        const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
        if (buf && mimeType) {
          return { buffer: buf, mimeType, source: `local:${decodedRel}` };
        }
      } else if (trimmed.startsWith("/api/s3/get?")) {
        try {
          const parsed = new URL(trimmed, "http://localhost");
          const s3Key = parsed.searchParams.get("key") || "";
          const buf = await readS3BufferIfSafe(client, bucket, s3Key);
          const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
          if (buf && mimeType) {
            return { buffer: buf, mimeType, source: `s3:${s3Key}` };
          }
        } catch {
          // Fall through to deterministic lookup
        }
      }
    }

    // 2. Try deterministic local cover art files inside static-media/images/covers/
    const exts = ["jpg", "jpeg"];
    for (const ext of exts) {
      const candidate = path.resolve(coversRoot, `${novelId}.${ext}`);
      if (!candidate.startsWith(coversRoot + path.sep)) continue;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const buf = fs.readFileSync(candidate);
        const mimeType = detectImageMimeFromBuffer(buf);
        if (mimeType) {
          return {
            buffer: buf,
            mimeType,
            source: `local:covers/${novelId}.${ext}`,
          };
        }
      }
    }

    // 3. Try deterministic S3 cover keys
    const s3Candidates = [`covers/${novelId}.jpg`, `covers/${novelId}.jpeg`];
    for (const s3Key of s3Candidates) {
      const buf = await readS3BufferIfSafe(client, bucket, s3Key);
      const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
      if (buf && mimeType) {
        return { buffer: buf, mimeType, source: `s3:${s3Key}` };
      }
    }

    return null;
  }

  app.get("/api/cover-video/:novelId", async (req, res) => {
    const novelId =
      typeof req.params.novelId === "string" ? req.params.novelId.trim() : "";
    if (!VALID_COVER_NOVEL_ID_RE.test(novelId)) {
      return res
        .status(400)
        .json({ error: "INVALID_NOVEL_ID", message: "Invalid novel identifier." });
    }

    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      { getS3Client, getS3Bucket },
    );
    if (blocked) return;

    res.setHeader("Cache-Control", "no-store");
    if (isAdaptation) {
      res.setHeader("Vary", "Authorization");
    }

    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      return res.json({ exists: false, url: null });
    }

    const s3Key = `covers/videos/${novelId}.mp4`;
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: s3Key }),
      );
      const versionTs = head.LastModified
        ? head.LastModified.getTime()
        : Date.now();
      const rawUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}&v=${versionTs}`;
      return res.json({
        exists: true,
        key: s3Key,
        url: isAdaptation ? appendAdaptationMediaSigToUrl(rawUrl) : rawUrl,
        updatedAt: head.LastModified ? head.LastModified.toISOString() : null,
        contentLength: head.ContentLength ?? null,
      });
    } catch (error: any) {
      const status = error?.$metadata?.httpStatusCode;
      if (
        error?.name === "NotFound" ||
        error?.name === "NoSuchKey" ||
        status === 404
      ) {
        return res.json({ exists: false, url: null });
      }
      console.error(`[Cover Video Lookup] Failed for ${novelId}:`, error);
      return res.json({ exists: false, url: null });
    }
  });

  app.post("/api/animate-cover", async (req, res) => {
    req.setTimeout(360_000);
    res.setTimeout(360_000);

    const rawNovelId =
      typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
    if (!VALID_COVER_NOVEL_ID_RE.test(rawNovelId)) {
      return res.status(400).json({
        error: "INVALID_NOVEL_ID",
        message: "A valid novelId is required to animate cover art.",
      });
    }

    if (inFlightCoverAnimations.has(rawNovelId)) {
      return res.status(409).json({
        error: "ALREADY_ANIMATING",
        message: "Cover animation is already in progress for this book.",
      });
    }

    const ai = getGenAIV1Beta();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_UNAVAILABLE",
        message: "Gemini API key is not configured on the server.",
      });
    }

    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      return res.status(503).json({
        error: "S3_UNAVAILABLE",
        message: "S3 storage is not configured; cannot save animated cover video.",
      });
    }

    const title =
      typeof req.body?.title === "string"
        ? req.body.title.trim().slice(0, 160)
        : rawNovelId;
    const author =
      typeof req.body?.author === "string"
        ? req.body.author.trim().slice(0, 120)
        : "";
    const stylePrompt =
      typeof req.body?.stylePrompt === "string"
        ? req.body.stylePrompt.trim().slice(0, 320)
        : "";
    const coverUrlHint = req.body?.coverUrl;

    inFlightCoverAnimations.add(rawNovelId);
    try {
      const cover = await loadCoverImageForAnimation(
        rawNovelId,
        coverUrlHint,
        client,
        bucket,
      );
      if (!cover) {
        return res.status(404).json({
          error: "COVER_NOT_FOUND",
          message: `Could not locate source cover art for "${rawNovelId}".`,
        });
      }

      const bookContext = author ? `"${title}" by ${author}` : `"${title}"`;
      const styleClause = stylePrompt ? ` Visual atmosphere: ${stylePrompt}.` : "";
      const motionPrompt = [
        `Subtly bring this painted book cover illustration for ${bookContext} to life with gentle, atmospheric cinematic motion.`,
        `Preserve the exact original composition, color palette, painterly brushwork, and framing of the reference image.`,
        `Animate natural environmental details smoothly and softly—such as drifting light, mist, clouds, shimmering water, flickering candlelight, dust motes, or a gentle breeze stirring foliage or fabric—with a barely perceptible slow camera breath suitable for a seamless looping book cover.`,
        `Do not add any text, titles, letters, borders, logos, watermarks, or abrupt scene cuts.${styleClause}`,
      ].join(" ");

      console.log(
        `[Cover Animate] Generating animated cover for ${rawNovelId} (source=${cover.source}, mime=${cover.mimeType}, bytes=${cover.buffer.length}) using gemini-omni-1.2-flash...`,
      );

      const interaction = await ai.interactions.create(
        {
          model: "gemini-omni-1.2-flash",
          api_version: "v1beta",
          input: [
            {
              type: "image",
              mime_type: cover.mimeType,
              data: cover.buffer.toString("base64"),
            },
            {
              type: "text",
              text: motionPrompt,
            },
          ],
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: "video",
            aspect_ratio: "9:16",
          },
        },
        { timeout: 300_000 },
      );

      const videoPart = interaction.output_video;
      if (!videoPart?.data) {
        throw new Error(
          "Video generation completed without returning video data.",
        );
      }

      const videoBuffer = Buffer.from(videoPart.data, "base64");
      if (!videoBuffer.length) {
        throw new Error("Generated video buffer was empty.");
      }

      const videoMimeType = videoPart.mime_type || "video/mp4";
      const s3Key = `covers/videos/${rawNovelId}.mp4`;

      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: s3Key,
          Body: videoBuffer,
          ContentType: videoMimeType,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );

      const versionTs = Date.now();
      const videoUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}&v=${versionTs}`;
      console.log(
        `[Cover Animate] Saved animated cover for ${rawNovelId} to S3 (${s3Key}, ${videoBuffer.length} bytes, ${videoMimeType})`,
      );

      return res.json({
        success: true,
        key: s3Key,
        url: videoUrl,
        bytes: videoBuffer.length,
        mimeType: videoMimeType,
      });
    } catch (error: any) {
      console.error(`[Cover Animate] Failed for ${rawNovelId}:`, error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to animate cover art",
      );
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    } finally {
      inFlightCoverAnimations.delete(rawNovelId);
    }
  });
}
