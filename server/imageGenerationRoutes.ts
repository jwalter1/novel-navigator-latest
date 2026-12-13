import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type { Express } from "express";
import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import {
  getImportedNovelFromNeon,
  updateImportedNovelCoverInNeon,
} from "../src/db/importStore.ts";
import {
  getServerCatalogNovelById,
  updateNovelCoverInS3Catalog,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  generateGeminiImageWithFallback,
  resolveGeminiImageModel,
} from "./geminiImageHelper.ts";

const execFileAsync = promisify(execFile);

export interface ImageGenerationRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticMediaDir: string;
  withGeminiRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  formatGeminiRouteError: (
    error: any,
    fallbackLabel: string,
  ) => { statusCode: number; error: string; message: string };
  hydrateCoreCatalogTables: (payload: CoreCatalogBundlePayload) => void;
  invalidateS3CoverCache: (keyPrefix: string) => void;
  invalidateServerCatalogManifestCache: () => void;
}

/**
 * Registers image and novel cover generation/update endpoints:
 * - POST /api/generate-image
 * - POST /api/admin/update-novel-cover
 * - POST /api/admin/generate-novel-cover
 *
 * IMPORTANT: Must be registered AFTER `apiCostContextMiddleware` and
 * `requireAdminMiddleware` guards in `server.ts`.
 */
export function registerImageGenerationRoutes(
  app: Express,
  deps: ImageGenerationRoutesDeps,
): void {
  const {
    getGenAI,
    getS3Client,
    getS3Bucket,
    staticMediaDir,
    withGeminiRetry,
    formatGeminiRouteError,
    hydrateCoreCatalogTables,
    invalidateS3CoverCache,
    invalidateServerCatalogManifestCache,
  } = deps;

  // Express endpoint to generate images (sprites, backgrounds, etc.) via Gemini Developer API
  app.post("/api/generate-image", async (req, res) => {
    const { prompt: rawPrompt, aspectRatio, model } = req.body;
    if (!rawPrompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }
    const prompt = sanitizeVisualPrompt(rawPrompt);

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const modelToUse = resolveGeminiImageModel(model);
      const effectiveAspectRatio = String(aspectRatio || "16:9");

      console.log(
        `[Server Image Gen] Generating with Gemini Developer API using model ${modelToUse}...`,
      );

      const generated = await generateGeminiImageWithFallback({
        gAI,
        prompt,
        aspectRatio: effectiveAspectRatio,
        model: modelToUse,
        logPrefix: "[Server Image Gen]",
        runImageCall: (fn) => withGeminiRetry(fn),
        runRewriteCall: (fn) => withGeminiRetry(fn),
        buildRewritePrompt: (sanitized) => `Rewrite the following image generation prompt into a safe, original 40-70 word fine-art visual description that preserves the exact subject type (e.g. character portrait/sprite vs. landscape scene), background requirement (e.g. solid neutral background if requested), pose, clothing/appearance, and artistic medium.
CRITICAL RULES:
- Remove ALL book titles, author names, copyrighted/trademarked character names, franchise/studio names, and any violence or sensitive words.
- Replace named characters with purely visual descriptions (e.g., age, period attire, gentle woodland animal traits, expression, posture).
- Keep full-bleed framing, zero text, zero borders, and zero watermarks.
- Output ONLY the rewritten prompt paragraph.

Original prompt:
${sanitized.slice(0, 1200)}`,
        buildFinalFallbackPrompt: (sanitized) => {
          const isPortraitOrSprite =
            /\b(sprite|portrait|character|bust|waist-up|headshot)\b/i.test(sanitized) ||
            effectiveAspectRatio === "3:4" ||
            effectiveAspectRatio === "2:3" ||
            effectiveAspectRatio === "1:1";
          return isPortraitOrSprite
            ? "Classic storybook watercolor and ink character illustration of a gentle whimsical figure in timeless vintage English countryside attire, warm expressive painterly portrait, soft lighting, clean plain solid cream studio background, no text, no watermarks."
            : "Museum-quality classic literary fine-art painting of an atmospheric period landscape with warm golden light, rolling hills, ancient trees, and delicate brushwork, full-bleed edge-to-edge composition, no text, no borders, no watermarks.";
        },
      });

      console.log(
        "[Server Image Gen] Successfully generated image via Gemini Developer API.",
      );
      return res.json({ success: true, base64: generated.base64 });
    } catch (error: any) {
      console.error("[Server Image Gen] Image generation failed:", error);
      const formatted = formatGeminiRouteError(error, "Failed to generate image");
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Admin API to update coverImage in S3 core catalog and Neon imported_novels
  app.post("/api/admin/update-novel-cover", async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const coverUrl = String(req.body?.coverUrl || "").trim();
    if (!novelId || !coverUrl) {
      return res.status(400).json({ error: "Missing novelId or coverUrl" });
    }

    try {
      const [coreResult, neonUpdated] = await Promise.all([
        updateNovelCoverInS3Catalog(novelId, coverUrl, {
          getS3Client,
          getS3Bucket,
          onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
            hydrateCoreCatalogTables(payload);
          },
        }),
        updateImportedNovelCoverInNeon(novelId, coverUrl).catch((err) => {
          console.warn(
            `[Cover Update] Failed to update Neon coverImage for ${novelId}:`,
            err,
          );
          return false;
        }),
      ]);
      if (neonUpdated) {
        invalidateServerCatalogManifestCache();
      }
      if (coreResult.updated || neonUpdated) {
        console.log(`Updated coverImage for ${novelId} to ${coverUrl}`);
        return res.json({ success: true, coverUrl });
      }
      return res
        .status(404)
        .json({ error: `Novel ${novelId} not found in catalog` });
    } catch (error: any) {
      console.error("Error updating novel cover:", error);
      const status = error?.message?.startsWith("Invalid ") ? 400 : 500;
      return res
        .status(status)
        .json({ error: "Failed to update novel cover", message: error.message });
    }
  });

  // Express endpoint to generate and save/upload a cover illustration for a novel
  app.post("/api/admin/generate-novel-cover", async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const customPrompt =
      typeof req.body?.customPrompt === "string" ? req.body.customPrompt : "";
    if (!novelId || !/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
      return res.status(400).json({ error: "Missing or invalid novelId" });
    }

    try {
      const catalogDeps = {
        getS3Client,
        getS3Bucket,
        onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
          hydrateCoreCatalogTables(payload);
        },
      };
      const coreMeta = await getServerCatalogNovelById(novelId, catalogDeps);
      const neonRecord = coreMeta
        ? null
        : await getImportedNovelFromNeon(novelId).catch(() => null);
      const novelMeta = coreMeta || neonRecord?.metadata;

      const title = novelMeta?.title || novelId.replace(/-/g, " ");
      const author = novelMeta?.author || "";
      const year = novelMeta?.year || "";
      const description = novelMeta?.description || "";
      const style =
        novelMeta?.stylePrompt ||
        "masterpiece oil painting style, atmospheric lighting";

      let prompt = customPrompt;
      if (!prompt) {
        if ((novelMeta as any)?.coverPrompt) {
          prompt = String((novelMeta as any).coverPrompt);
        } else {
          prompt = `An evocative, iconic classic book cover illustration for "${title}"${author ? ` by ${author}` : ""}. ${style}. High detail, artistic composition, museum-quality cover art, 3:4 portrait.`;
        }
      }
      prompt = sanitizeVisualPrompt(prompt);

      console.log(
        `[Cover Gen] Generating cover for ${novelId} with prompt: "${prompt}"...`,
      );

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const generated = await generateGeminiImageWithFallback({
        gAI,
        prompt,
        aspectRatio: "3:4",
        model: DEFAULT_GEMINI_IMAGE_MODEL,
        logPrefix: `[Cover Gen:${novelId}]`,
        runImageCall: (fn) => withGeminiRetry(fn),
        runRewriteCall: (fn) => withGeminiRetry(fn),
        buildRewritePrompt: () => `You are an art director for classic public-domain literature. Write ONE concise (45-70 word) fine-art book cover illustration prompt inspired by the setting, mood, and timeless themes of the classic book below.
CRITICAL RULES:
- Do NOT mention the book title, author name, any copyrighted/trademarked character names, studio names, or brand names.
- Describe only original, painterly visual elements: landscape, architecture, nature, everyday objects, lighting, color palette, and classic illustration medium (e.g., vintage watercolor & ink, romantic oil painting, woodcut, pastoral storybook art).
- Specify full-bleed 3:4 portrait composition with NO text, NO letters, NO borders, and NO watermarks.
- Output ONLY the prompt paragraph.

Book: "${title}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}
Style guidance: ${style}
Synopsis: ${description.slice(0, 500) || "Classic literary work."}`,
        buildFinalFallbackPrompt: () =>
          `A museum-quality classic literary fine-art illustration in ${style}, depicting an evocative sunlit countryside landscape, ancient trees, soft atmospheric light, and warm painterly brushwork, full-bleed 3:4 portrait composition, zero text, zero borders, zero watermarks.`,
      });

      prompt = generated.usedPrompt;
      const client = getS3Client();
      const bucket = getS3Bucket();
      const rawBuffer = Buffer.from(generated.base64, "base64");

      // Always write optimized progressive JPEG + compact thumbnail to local static-media for instant loading
      const coversDir = path.join(staticMediaDir, "images", "covers");
      const thumbsDir = path.join(coversDir, "thumbs");
      fs.mkdirSync(thumbsDir, { recursive: true });
      const tmpInPath = path.join(coversDir, `.tmp-${novelId}-${Date.now()}.img`);
      const localJpgPath = path.join(coversDir, `${novelId}.jpg`);
      const localThumbPath = path.join(thumbsDir, `${novelId}.jpg`);
      const coverVersion = Date.now();
      const coverUrl = `/images/covers/${novelId}.jpg?v=${coverVersion}`;

      try {
        fs.writeFileSync(tmpInPath, rawBuffer);
        await execFileAsync("convert", [
          tmpInPath,
          "-resize",
          "440x616>",
          "-strip",
          "-sampling-factor",
          "4:2:0",
          "-interlace",
          "Plane",
          "-quality",
          "78",
          localJpgPath,
        ]);
        await execFileAsync("convert", [
          localJpgPath,
          "-resize",
          "180x270>",
          "-strip",
          "-sampling-factor",
          "4:2:0",
          "-interlace",
          "Plane",
          "-quality",
          "72",
          localThumbPath,
        ]);
      } catch (optErr) {
        console.warn(
          `[Cover Gen] ImageMagick optimize failed for ${novelId}, writing raw JPEG fallback:`,
          optErr,
        );
        fs.writeFileSync(localJpgPath, rawBuffer);
      } finally {
        try {
          if (fs.existsSync(tmpInPath)) fs.unlinkSync(tmpInPath);
        } catch {
          // Ignore cleanup errors
        }
      }

      if (client && bucket) {
        const uploads: Promise<unknown>[] = [];
        if (fs.existsSync(localJpgPath)) {
          uploads.push(
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: `covers/${novelId}.jpg`,
                Body: fs.readFileSync(localJpgPath),
                ContentType: "image/jpeg",
                CacheControl: "public, max-age=2592000",
              }),
            ),
          );
        }
        if (fs.existsSync(localThumbPath)) {
          uploads.push(
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: `covers/thumbs/${novelId}.jpg`,
                Body: fs.readFileSync(localThumbPath),
                ContentType: "image/jpeg",
                CacheControl: "public, max-age=2592000",
              }),
            ),
          );
        }
        await Promise.all(uploads);
        invalidateS3CoverCache(`covers/${novelId}`);
        invalidateS3CoverCache(`covers/thumbs/${novelId}`);
      }

      try {
        const [, neonUpdated] = await Promise.all([
          updateNovelCoverInS3Catalog(novelId, coverUrl, catalogDeps),
          updateImportedNovelCoverInNeon(novelId, coverUrl).catch((neonErr) => {
            console.warn(
              `[Cover Gen] Failed to persist coverUrl in Neon for ${novelId}:`,
              neonErr,
            );
            return false;
          }),
        ]);
        if (neonUpdated) {
          invalidateServerCatalogManifestCache();
        }
      } catch (catalogErr) {
        console.warn(
          `[Cover Gen] Failed to persist coverUrl in S3 catalog for ${novelId}:`,
          catalogErr,
        );
      }

      console.log(
        `[Cover Gen] Successfully generated and saved cover for ${novelId}: ${coverUrl}`,
      );
      res.json({ success: true, coverUrl, prompt });
    } catch (error: any) {
      console.error(`Error generating cover for ${novelId}:`, error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate novel cover",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });
}
