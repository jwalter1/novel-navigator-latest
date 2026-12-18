import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type { Express } from "express";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { GoogleGenAI } from "@google/genai";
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
  type ResolvedGeminiReferenceImage,
  type ResolvedReferenceImageRole,
} from "./geminiImageHelper.ts";
import {
  generateCloudflareWorkersAiImage,
  isCloudflareWorkersAiConfigured,
  shouldUseCloudflareForCovers,
} from "./cloudflareImageHelper.ts";
import {
  DEFAULT_META_MUSE_MODEL,
  DEFAULT_OPENAI_IMAGE_FLARE_MODEL,
  generateMetaMuseImage,
  generateOpenAiGptImageFlare,
} from "./externalImageProviders.ts";
import {
  compositeLayerImages,
  decomposeImageIntoLayersWithNanoBanana3,
  editSingleLayerWithNanoBanana3,
  generateProgressiveBaseLayerWithNanoBanana3,
  reviewCompositeWithGeminiDirector,
  type StageLayerKind,
} from "./nanoBananaLayersHelper.ts";
import { resolveSafeLocalS3Path } from "./localS3Emulator.ts";
import { captureRouteError } from "./centralErrorRepository.ts";
import {
  archiveLiveAssetVersion,
  createArchiveStorageBackend,
  isArchivableStageImageKey,
} from "./stageImageArchive.ts";
import {
  addTitleAndAuthorToNovelCover,
} from "./coverTypographyHelper.ts";
import {
  DEFAULT_COVER_AUDIT_S3_KEY,
  runCoverTitleAuthorAudit,
} from "./coverAuditHelper.ts";
import {
  COVER_REGEN_JOB_S3_KEY,
  getCoverRegenerationJobStatus,
  startCoverRegenerationJob,
  stopCoverRegenerationJob,
} from "./coverRegenerationJob.ts";

const execFileAsync = promisify(execFile);

export interface ImageGenerationRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getGenAIV1Beta?: () => GoogleGenAI | null;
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
    getGenAIV1Beta,
    getS3Client,
    getS3Bucket,
    staticMediaDir,
    withGeminiRetry,
    formatGeminiRouteError,
    hydrateCoreCatalogTables,
    invalidateS3CoverCache,
    invalidateServerCatalogManifestCache,
  } = deps;

  const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
  const SAFE_STAGE_IMAGE_KEY_RE =
    /^novels\/[a-z0-9._-]+\/pages\/(abridged|unabridged)\/[a-z0-9._-]+\.(jpe?g|png|webp)$/i;
  const SAFE_LAYER_ASSET_KEY_RE =
    /^novels\/[a-z0-9._-]+\/pages\/(abridged|unabridged)\/[a-z0-9._/-]+\.(jpe?g|png|webp)$/i;
  const SAFE_LAYER_ID_RE = /^[a-z0-9_-]{2,40}$/i;

  const readStoredImageObject = async (
    key: string,
  ): Promise<{ base64: string; mimeType: string } | null> => {
    if (!key || key.includes("..") || key.startsWith("/") || !SAFE_LAYER_ASSET_KEY_RE.test(key)) {
      return null;
    }
    const s3 = getS3Client();
    const bucket = getS3Bucket();
    if (s3 && bucket) {
      try {
        const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!resp.Body) return null;
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of resp.Body as any) {
          const buf = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
          total += buf.length;
          if (total > 15 * 1024 * 1024) return null;
          chunks.push(buf);
        }
        if (total === 0) return null;
        const mimeType =
          resp.ContentType && /^image\/(jpeg|jpg|png|webp)$/i.test(resp.ContentType)
            ? resp.ContentType.toLowerCase()
            : inferImageMimeType(key);
        return { base64: Buffer.concat(chunks).toString("base64"), mimeType };
      } catch {
        return null;
      }
    }

    const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
    if (!localPath || !fs.existsSync(localPath)) return null;
    try {
      const buf = await fs.promises.readFile(localPath);
      if (buf.length === 0 || buf.length > 15 * 1024 * 1024) return null;
      return { base64: buf.toString("base64"), mimeType: inferImageMimeType(key) };
    } catch {
      return null;
    }
  };

  const archiveBackend = createArchiveStorageBackend({
    getS3Client,
    getS3Bucket,
    s3LocalDir,
  });

  const archiveStageBeforeOverwrite = async (
    liveKey: string,
    reason: string,
  ): Promise<void> => {
    if (!isArchivableStageImageKey(liveKey)) return;
    try {
      await archiveLiveAssetVersion(archiveBackend, {
        liveKey,
        reason,
      });
    } catch (archiveErr) {
      console.warn(`[Nano Banana 3 Archive] Pre-overwrite archive warning for ${liveKey}:`, archiveErr);
    }
  };

  const writeStoredImageObject = async (
    key: string,
    base64: string,
    mimeType: string,
  ): Promise<string> => {
    if (!key || key.includes("..") || key.startsWith("/") || !SAFE_LAYER_ASSET_KEY_RE.test(key)) {
      throw new Error("Invalid S3 layer asset key.");
    }
    const buf = Buffer.from(base64, "base64");
    const s3 = getS3Client();
    const bucket = getS3Bucket();
    if (s3 && bucket) {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buf,
          ContentType: mimeType,
          CacheControl: "public, max-age=31536000",
        }),
      );
    } else {
      const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
      if (!localPath) throw new Error("Invalid local storage path for layer asset.");
      await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
      await fs.promises.writeFile(localPath, buf);
    }
    return `/api/s3/get?key=${encodeURIComponent(key)}`;
  };

  const MAX_REF_IMAGES = 8;
  const MAX_REF_IMAGE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_REF_EXT_RE = /\.(jpe?g|png|webp)$/i;
  const inferImageMimeType = (keyOrPath: string, fallback = "image/jpeg"): string => {
    const lower = keyOrPath.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    return fallback;
  };

  const resolveReferenceImagesForGemini = async (
    rawRefs: unknown,
    maxRefs: number = MAX_REF_IMAGES,
  ): Promise<ResolvedGeminiReferenceImage[]> => {
    if (!Array.isArray(rawRefs) || rawRefs.length === 0) return [];
    const s3 = getS3Client();
    const bucket = getS3Bucket();
    const resolved: ResolvedGeminiReferenceImage[] = [];
    const seenSources = new Set<string>();

    const candidates = rawRefs.slice(0, Math.max(1, Math.min(10, maxRefs)));
    const loadedList = await Promise.all(
      candidates.map(async (item: any): Promise<ResolvedGeminiReferenceImage | null> => {
        if (!item || typeof item !== "object") return null;
        const rawRole = String(item.role || "").trim().toLowerCase();
        const role: ResolvedReferenceImageRole =
          rawRole === "character"
            ? "character"
            : rawRole === "continuity"
              ? "continuity"
              : "style";
        const label = String(item.label || role).trim().slice(0, 120) || role;
        const description =
          typeof item.description === "string" && item.description.trim()
            ? item.description.trim().slice(0, 240)
            : undefined;

        // 1. Direct inline base64 (e.g., freshly generated in-memory anchor)
        if (typeof item.base64 === "string" && item.base64.trim().length > 64) {
          const cleanB64 = item.base64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
          const estimatedBytes = Math.floor((cleanB64.length * 3) / 4);
          if (estimatedBytes > 0 && estimatedBytes <= MAX_REF_IMAGE_BYTES) {
            const mimeType =
              typeof item.mimeType === "string" && /^image\/(jpeg|jpg|png|webp)$/i.test(item.mimeType)
                ? item.mimeType.toLowerCase()
                : "image/jpeg";
            return { role, label, description, base64: cleanB64, mimeType };
          }
        }

        // 2. Local static cover image (/images/covers/<slug>.jpg)
        const rawStaticPath =
          typeof item.staticCoverPath === "string" ? item.staticCoverPath.trim() : "";
        if (rawStaticPath) {
          const stripped = rawStaticPath.split("?")[0].replace(/^\/+/, "");
          if (
            /^images\/covers\/[a-z0-9._-]+\.(jpe?g|png|webp)$/i.test(stripped) &&
            !stripped.includes("..")
          ) {
            const fullPath = path.resolve(staticMediaDir, stripped);
            if (
              fullPath.startsWith(path.resolve(staticMediaDir) + path.sep) &&
              fs.existsSync(fullPath)
            ) {
              try {
                const stat = await fs.promises.stat(fullPath);
                if (stat.size > 0 && stat.size <= MAX_REF_IMAGE_BYTES) {
                  const buf = await fs.promises.readFile(fullPath);
                  return {
                    role,
                    label,
                    description,
                    base64: buf.toString("base64"),
                    mimeType: inferImageMimeType(fullPath),
                  };
                }
              } catch {
                // Fall through to s3Key if provided
              }
            }
          }
        }

        // 3. Validated S3 or local repository asset key (covers, chapters, scenes, pages, backgrounds, sprites)
        const rawS3Key = typeof item.s3Key === "string" ? item.s3Key.trim() : "";
        const isSafeStoredRefKey =
          Boolean(rawS3Key) &&
          !rawS3Key.includes("..") &&
          !rawS3Key.startsWith("/") &&
          ALLOWED_REF_EXT_RE.test(rawS3Key) &&
          (/^(novels|covers|backgrounds|sprites|scenes)\//i.test(rawS3Key) ||
            /^[a-z0-9-]+\/(scenes|chapters|pages|backgrounds|sprites|cover)/i.test(rawS3Key));

        if (isSafeStoredRefKey) {
          if (s3 && bucket) {
            try {
              const resp = await s3.send(
                new GetObjectCommand({ Bucket: bucket, Key: rawS3Key }),
              );
              if (resp.Body) {
                const chunks: Buffer[] = [];
                let totalBytes = 0;
                for await (const chunk of resp.Body as any) {
                  const buf = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
                  totalBytes += buf.length;
                  if (totalBytes > MAX_REF_IMAGE_BYTES) return null;
                  chunks.push(buf);
                }
                if (totalBytes > 0) {
                  const combined = Buffer.concat(chunks);
                  const mimeType =
                    resp.ContentType && /^image\/(jpeg|jpg|png|webp)$/i.test(resp.ContentType)
                      ? resp.ContentType.toLowerCase()
                      : inferImageMimeType(rawS3Key);
                  return {
                    role,
                    label,
                    description,
                    base64: combined.toString("base64"),
                    mimeType,
                  };
                }
              }
            } catch (refErr: any) {
              console.warn(
                `[Server Image Gen] Skipping unavailable S3 reference "${rawS3Key}":`,
                refErr?.message || refErr,
              );
            }
          }

          const localPath = resolveSafeLocalS3Path(s3LocalDir, rawS3Key);
          if (localPath && fs.existsSync(localPath)) {
            try {
              const stat = await fs.promises.stat(localPath);
              if (stat.size > 0 && stat.size <= MAX_REF_IMAGE_BYTES) {
                const buf = await fs.promises.readFile(localPath);
                return {
                  role,
                  label,
                  description,
                  base64: buf.toString("base64"),
                  mimeType: inferImageMimeType(rawS3Key),
                };
              }
            } catch {
              // Fall through
            }
          }
        }

        return null;
      }),
    );

    for (const ref of loadedList) {
      if (!ref) continue;
      const dedupeKey = `${ref.role}:${ref.label}:${ref.base64.slice(0, 48)}`;
      if (seenSources.has(dedupeKey)) continue;
      seenSources.add(dedupeKey);
      resolved.push(ref);
    }

    return resolved;
  };

  // Express endpoint to generate images (sprites, backgrounds, etc.) via Cloudflare, Meta Muse, OpenAI GPT Image, or Gemini
  app.post("/api/generate-image", async (req, res) => {
    const {
      prompt: rawPrompt,
      aspectRatio,
      imageSize: rawImageSize,
      quality: rawQuality,
      model,
      provider: rawProvider,
      referenceImages: rawReferenceImages,
      previousResponseId: rawPreviousResponseId,
    } = req.body;
    if (!rawPrompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }
    const prompt = sanitizeVisualPrompt(rawPrompt);
    const effectiveAspectRatio = String(aspectRatio || "16:9");
    const effectiveImageSize: "1K" | "2K" | "4K" | undefined =
      rawImageSize === "1K" || rawImageSize === "2K" || rawImageSize === "4K"
        ? rawImageSize
        : undefined;
    const effectiveQuality: "low" | "medium" | "high" | undefined =
      rawQuality === "low" || rawQuality === "medium" || rawQuality === "high"
        ? rawQuality
        : undefined;
    const previousResponseId =
      typeof rawPreviousResponseId === "string" && rawPreviousResponseId.trim()
        ? rawPreviousResponseId.trim()
        : undefined;

    const normalizedProvider =
      typeof rawProvider === "string" ? rawProvider.trim().toLowerCase() : "auto";
    if (
      normalizedProvider !== "auto" &&
      normalizedProvider !== "cloudflare" &&
      normalizedProvider !== "gemini" &&
      normalizedProvider !== "meta" &&
      normalizedProvider !== "openai"
    ) {
      return res.status(400).json({
        error: "Invalid provider",
        message: 'provider must be one of "auto", "cloudflare", "gemini", "meta", or "openai".',
      });
    }

    const useCloudflareFirst =
      normalizedProvider === "cloudflare" ||
      (normalizedProvider === "auto" && isCloudflareWorkersAiConfigured());

    try {
      if (normalizedProvider === "meta") {
        try {
          const resolvedMetaRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 10);
          const metaModel =
            typeof model === "string" && model.trim() ? model.trim() : DEFAULT_META_MUSE_MODEL;
          console.log(
            `[Server Image Gen] Generating with Meta Muse Image (${metaModel}, aspectRatio=${effectiveAspectRatio}, refs=${resolvedMetaRefs.length})...`,
          );
          const metaGenerated = await generateMetaMuseImage({
            prompt,
            aspectRatio: effectiveAspectRatio,
            model: metaModel,
            referenceImages: resolvedMetaRefs,
            previousResponseId,
            logPrefix: "[Server Image Gen]",
          });
          console.log(
            `[Server Image Gen] Successfully generated image via Meta Muse Image (${metaGenerated.model}, appliedRefs=${metaGenerated.appliedReferencesCount}).`,
          );
          return res.json({
            success: true,
            base64: metaGenerated.base64,
            provider: "meta",
            model: metaGenerated.model,
            responseId: metaGenerated.responseId,
            appliedReferencesCount: metaGenerated.appliedReferencesCount,
          });
        } catch (metaError: any) {
          const msg = metaError?.message || "Failed to generate image via Meta Muse Image.";
          const statusCode = /not configured|META_API_KEY/i.test(msg) ? 400 : 502;
          return res.status(statusCode).json({
            error: "Meta Muse Image generation failed",
            message: msg,
          });
        }
      }

      if (normalizedProvider === "openai") {
        try {
          const resolvedOpenAiRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 8);
          const openAiModel =
            typeof model === "string" && model.trim()
              ? model.trim()
              : DEFAULT_OPENAI_IMAGE_FLARE_MODEL;
          console.log(
            `[Server Image Gen] Generating with OpenAI GPT Image (${openAiModel}, aspectRatio=${effectiveAspectRatio}, quality=${effectiveQuality || "high"}, refs=${resolvedOpenAiRefs.length}, chained=${Boolean(previousResponseId)})...`,
          );
          const openAiGenerated = await generateOpenAiGptImageFlare({
            prompt,
            aspectRatio: effectiveAspectRatio,
            model: openAiModel,
            quality: effectiveQuality || "high",
            referenceImages: resolvedOpenAiRefs,
            previousResponseId,
            logPrefix: "[Server Image Gen]",
          });
          console.log(
            `[Server Image Gen] Successfully generated image via OpenAI (${openAiGenerated.model}, appliedRefs=${openAiGenerated.appliedReferencesCount}).`,
          );
          return res.json({
            success: true,
            base64: openAiGenerated.base64,
            provider: "openai",
            model: openAiGenerated.model,
            responseId: openAiGenerated.responseId,
            appliedReferencesCount: openAiGenerated.appliedReferencesCount,
          });
        } catch (openAiError: any) {
          const msg = openAiError?.message || "Failed to generate image via OpenAI GPT Image 2.5 Flare.";
          const statusCode = /not configured|OPENAI_API_KEY/i.test(msg) ? 400 : 502;
          return res.status(statusCode).json({
            error: "OpenAI GPT Image generation failed",
            message: msg,
          });
        }
      }

      if (useCloudflareFirst) {
        try {
          console.log(
            `[Server Image Gen] Generating with Cloudflare Workers AI (aspectRatio=${effectiveAspectRatio})...`,
          );
          const cfGenerated = await generateCloudflareWorkersAiImage({
            prompt,
            aspectRatio: effectiveAspectRatio,
            logPrefix: "[Server Image Gen]",
          });
          console.log(
            `[Server Image Gen] Successfully generated image via Cloudflare Workers AI (${cfGenerated.model}).`,
          );
          return res.json({
            success: true,
            base64: cfGenerated.base64,
            provider: "cloudflare",
            model: cfGenerated.model,
            appliedReferencesCount: 0,
          });
        } catch (cfError: any) {
          if (normalizedProvider === "cloudflare" && !getGenAI()) {
            return res.status(502).json({
              error: "Cloudflare Workers AI image generation failed",
              message: cfError?.message || "Failed to generate image via Cloudflare Workers AI.",
            });
          }
          console.warn(
            "[Server Image Gen] Cloudflare Workers AI failed; falling back to Gemini:",
            cfError?.message || cfError,
          );
        }
      }

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Image generation provider not initialized",
          message:
            "Neither Cloudflare Workers AI (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN) nor GEMINI_API_KEY is available. Please configure credentials in Settings > Secrets.",
        });
      }

      const modelToUse = resolveGeminiImageModel(model);
      const resolvedReferenceImages = await resolveReferenceImagesForGemini(
        rawReferenceImages,
      );

      console.log(
        `[Server Image Gen] Generating with Gemini Developer API using model ${modelToUse} (refs=${resolvedReferenceImages.length})...`,
      );

      const generated = await generateGeminiImageWithFallback({
        gAI,
        prompt,
        aspectRatio: effectiveAspectRatio,
        imageSize: effectiveImageSize,
        model: modelToUse,
        referenceImages: resolvedReferenceImages,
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
        `[Server Image Gen] Successfully generated image via Gemini Developer API (${modelToUse}, appliedRefs=${generated.appliedReferencesCount}).`,
      );
      return res.json({
        success: true,
        base64: generated.base64,
        provider: "gemini",
        model: modelToUse,
        appliedReferencesCount: generated.appliedReferencesCount,
      });
    } catch (error: any) {
      console.error("[Server Image Gen] Image generation failed:", error);
      const formatted = formatGeminiRouteError(error, "Failed to generate image");
      captureRouteError(error, {
        module: "Image Generation",
        httpStatus: formatted.statusCode,
        context: {
          model: req.body?.model,
          aspectRatio: req.body?.aspectRatio,
          imageSize: req.body?.imageSize,
          referenceImagesCount: Array.isArray(req.body?.referenceImages)
            ? req.body.referenceImages.length
            : 0,
        },
      });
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

      let generated: { base64: string; usedPrompt: string } | null = null;
      if (shouldUseCloudflareForCovers()) {
        try {
          const cfCover = await generateCloudflareWorkersAiImage({
            prompt,
            aspectRatio: "3:4",
            logPrefix: `[Cover Gen:${novelId}]`,
          });
          generated = {
            base64: cfCover.base64,
            usedPrompt: cfCover.usedPrompt,
          };
        } catch (cfCoverErr: any) {
          console.warn(
            `[Cover Gen:${novelId}] Cloudflare Workers AI cover generation failed; falling back to Gemini:`,
            cfCoverErr?.message || cfCoverErr,
          );
        }
      }

      if (!generated) {
        const gAI = getGenAI();
        if (!gAI) {
          return res.status(500).json({
            error: "Gemini client not initialized",
            message:
              "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
          });
        }

        const geminiGenerated = await generateGeminiImageWithFallback({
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
        generated = {
          base64: geminiGenerated.base64,
          usedPrompt: geminiGenerated.usedPrompt,
        };
      }

      prompt = generated.usedPrompt;
      const client = getS3Client();
      const bucket = getS3Bucket();
      const rawBuffer = Buffer.from(generated.base64, "base64");

      // Optimize progressive JPEG + compact thumbnail in os.tmpdir() so read-only
      // container mounts (e.g. /app/static-media on Cloud Run) never fail with EACCES.
      const coverVersion = Date.now();
      const coverUrl = `/images/covers/${novelId}.jpg?v=${coverVersion}`;
      const tmpPrefix = path.join(os.tmpdir(), `cover-${novelId}-${coverVersion}`);
      const tmpInPath = `${tmpPrefix}.in.img`;
      const tmpOutJpgPath = `${tmpPrefix}.out.jpg`;
      const tmpOutThumbPath = `${tmpPrefix}.thumb.jpg`;

      let jpgBuffer: Buffer = rawBuffer;
      let thumbBuffer: Buffer | null = null;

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
          tmpOutJpgPath,
        ]);
        if (fs.existsSync(tmpOutJpgPath)) {
          jpgBuffer = fs.readFileSync(tmpOutJpgPath);
        }
        await execFileAsync("convert", [
          tmpOutJpgPath,
          "-resize",
          "180x270>",
          "-strip",
          "-sampling-factor",
          "4:2:0",
          "-interlace",
          "Plane",
          "-quality",
          "72",
          tmpOutThumbPath,
        ]);
        if (fs.existsSync(tmpOutThumbPath)) {
          thumbBuffer = fs.readFileSync(tmpOutThumbPath);
        }
      } catch (optErr) {
        console.warn(
          `[Cover Gen] ImageMagick optimize failed for ${novelId}, using raw JPEG fallback:`,
          optErr,
        );
        jpgBuffer = rawBuffer;
        thumbBuffer = null;
      } finally {
        for (const p of [tmpInPath, tmpOutJpgPath, tmpOutThumbPath]) {
          try {
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch {
            // Ignore cleanup errors
          }
        }
      }

      // Best-effort local static-media mirror (writable in local dev; read-only in Cloud Run container)
      const coversDir = path.join(staticMediaDir, "images", "covers");
      const thumbsDir = path.join(coversDir, "thumbs");
      const localJpgPath = path.join(coversDir, `${novelId}.jpg`);
      const localThumbPath = path.join(thumbsDir, `${novelId}.jpg`);
      let localWriteSucceeded = false;
      try {
        fs.mkdirSync(thumbsDir, { recursive: true });
        fs.writeFileSync(localJpgPath, jpgBuffer);
        fs.writeFileSync(localThumbPath, thumbBuffer ?? jpgBuffer);
        localWriteSucceeded = true;
      } catch (localErr) {
        if (!client || !bucket) {
          throw localErr;
        }
        console.warn(
          `[Cover Gen] Local static-media mirror skipped for ${novelId} (using S3):`,
          localErr instanceof Error ? localErr.message : String(localErr),
        );
      }

      if (client && bucket) {
        const uploads: Promise<unknown>[] = [
          client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: `covers/${novelId}.jpg`,
              Body: jpgBuffer,
              ContentType: "image/jpeg",
              CacheControl: "public, max-age=2592000",
            }),
          ),
          client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: `covers/thumbs/${novelId}.jpg`,
              Body: thumbBuffer ?? jpgBuffer,
              ContentType: "image/jpeg",
              CacheControl: "public, max-age=2592000",
            }),
          ),
        ];
        await Promise.all(uploads);
        invalidateS3CoverCache(`covers/${novelId}`);
        invalidateS3CoverCache(`covers/thumbs/${novelId}`);
      } else if (!localWriteSucceeded) {
        throw new Error("Cover could not be persisted to S3 or local disk.");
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
      captureRouteError(error, {
        module: "Cover Generation",
        httpStatus: formatted.statusCode,
        novelId,
      });
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Admin: Add title and author typography to an existing novel cover via Nano Banana 2
  app.post("/api/admin/add-cover-title-author", async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const titleOverride =
      typeof req.body?.title === "string" && req.body.title.trim()
        ? req.body.title.trim()
        : undefined;
    const authorOverride =
      typeof req.body?.author === "string" ? req.body.author.trim() : undefined;
    const customInstruction =
      typeof req.body?.customInstruction === "string" && req.body.customInstruction.trim()
        ? req.body.customInstruction.trim().slice(0, 1000)
        : undefined;

    if (!novelId || !/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
      return res.status(400).json({ error: "Missing or invalid novelId" });
    }

    try {
      const result = await addTitleAndAuthorToNovelCover(
        { novelId, titleOverride, authorOverride, customInstruction },
        {
          getGenAI,
          getS3Client,
          getS3Bucket,
          staticMediaDir,
          withGeminiRetry,
          hydrateCoreCatalogTables,
          invalidateS3CoverCache,
          invalidateServerCatalogManifestCache,
        },
      );
      return res.json({ success: true, ...result });
    } catch (error: any) {
      console.error(`[Cover Typography] Error updating cover for ${novelId}:`, error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to add title and author to cover",
      );
      captureRouteError(error, {
        module: "Cover Generation",
        httpStatus: formatted.statusCode,
        novelId,
      });
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Admin: Scan library covers via Gemini Flash vision to detect missing titles/authors and save JSON report to S3
  app.post("/api/admin/audit-cover-typography", async (req, res) => {
    req.setTimeout(600_000);
    res.setTimeout(600_000);
    const rawS3Key = typeof req.body?.s3Key === "string" ? req.body.s3Key.trim() : "";
    const s3Key =
      rawS3Key && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawS3Key)
        ? rawS3Key
        : DEFAULT_COVER_AUDIT_S3_KEY;
    const novelIds = Array.isArray(req.body?.novelIds)
      ? req.body.novelIds
          .filter((id: unknown): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,120}$/.test(id.trim()))
          .map((id: string) => id.trim())
      : undefined;
    try {
      const result = await runCoverTitleAuthorAudit(
        {
          getGenAI,
          getS3Client,
          getS3Bucket,
          staticMediaDir,
          withGeminiRetry,
          hydrateCoreCatalogTables,
        },
        {
          s3Key,
          novelIds,
          batchSize: typeof req.body?.batchSize === "number" ? req.body.batchSize : undefined,
          concurrency: typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
        },
      );
      return res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("[Cover Audit] Error auditing cover typography:", error);
      const formatted = formatGeminiRouteError(error, "Failed to audit library covers");
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Admin: Fetch the latest saved Gemini Flash cover title/author audit report from S3
  app.get("/api/admin/audit-cover-typography", async (req, res) => {
    const s3 = getS3Client();
    const bucket = getS3Bucket();
    const rawS3Key = typeof req.query?.s3Key === "string" ? req.query.s3Key.trim() : "";
    const s3Key =
      rawS3Key && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawS3Key)
        ? rawS3Key
        : DEFAULT_COVER_AUDIT_S3_KEY;
    if (!s3 || !bucket) {
      return res.status(503).json({ error: "S3 not configured" });
    }
    try {
      const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key }));
      const chunks: Buffer[] = [];
      for await (const chunk of resp.Body as any) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.send(Buffer.concat(chunks).toString("utf8"));
    } catch (error: any) {
      return res.status(404).json({
        error: "Audit report not found",
        message: error?.message || `No saved report at ${s3Key}`,
      });
    }
  });

  // Admin: Start or resume restartable Nano Banana 2 cover regeneration job (backs up originals & saves S3 progress)
  app.post("/api/admin/cover-regeneration-job/start", async (req, res) => {
    const rawAuditKey = typeof req.body?.auditS3Key === "string" ? req.body.auditS3Key.trim() : "";
    const auditS3Key =
      rawAuditKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawAuditKey)
        ? rawAuditKey
        : DEFAULT_COVER_AUDIT_S3_KEY;
    const rawStateKey = typeof req.body?.stateS3Key === "string" ? req.body.stateS3Key.trim() : "";
    const stateS3Key =
      rawStateKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawStateKey)
        ? rawStateKey
        : COVER_REGEN_JOB_S3_KEY;
    const novelIds = Array.isArray(req.body?.novelIds)
      ? req.body.novelIds
          .filter((id: unknown): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,120}$/.test(id.trim()))
          .map((id: string) => id.trim())
      : undefined;
    try {
      const result = await startCoverRegenerationJob(
        {
          getGenAI,
          getS3Client,
          getS3Bucket,
          staticMediaDir,
          withGeminiRetry,
          hydrateCoreCatalogTables,
          invalidateS3CoverCache,
          invalidateServerCatalogManifestCache,
        },
        {
          auditS3Key,
          stateS3Key,
          concurrency: typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
          reset: Boolean(req.body?.reset),
          retryFailed: req.body?.retryFailed !== false,
          maxCount: typeof req.body?.maxCount === "number" ? req.body.maxCount : undefined,
          novelIds,
          waitForCompletion: Boolean(req.body?.waitForCompletion),
        },
      );
      return res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("[Cover Regen Job] Error starting job:", error);
      const formatted = formatGeminiRouteError(error, "Failed to start cover regeneration job");
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Admin: Inspect live or persisted S3 progress of the cover regeneration job
  app.get("/api/admin/cover-regeneration-job/status", async (req, res) => {
    const rawStateKey = typeof req.query?.stateS3Key === "string" ? req.query.stateS3Key.trim() : "";
    const stateS3Key =
      rawStateKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawStateKey)
        ? rawStateKey
        : COVER_REGEN_JOB_S3_KEY;
    const includeItems = req.query?.includeItems === "1" || req.query?.includeItems === "true";
    try {
      const result = await getCoverRegenerationJobStatus(
        { getS3Client, getS3Bucket },
        stateS3Key,
      );
      return res.json({
        success: true,
        exists: result.exists,
        summary: result.summary,
        ...(includeItems && result.state ? { state: result.state } : {}),
      });
    } catch (error: any) {
      return res.status(500).json({
        error: "Failed to read cover regeneration job status",
        message: error?.message || "Unknown error",
      });
    }
  });

  // Admin: Gracefully pause the running cover regeneration job (resumable from S3 state)
  app.post("/api/admin/cover-regeneration-job/stop", (_req, res) => {
    const result = stopCoverRegenerationJob();
    return res.json({ success: true, ...result });
  });

  // Nano Banana 3: Decompose a flat stage image into separate editable Background, Foreground, and Text layers
  app.post("/api/nano-banana-layers/decompose", async (req, res) => {
    const gAIV1Beta = getGenAIV1Beta ? getGenAIV1Beta() : getGenAI();
    if (!gAIV1Beta) {
      return res.status(500).json({
        error: "Gemini client not initialized",
        message: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
      });
    }

    const baseS3Key = String(req.body?.baseS3Key || "").trim();
    if (!baseS3Key || baseS3Key.includes("..") || !SAFE_STAGE_IMAGE_KEY_RE.test(baseS3Key)) {
      return res.status(400).json({
        error: "Invalid baseS3Key",
        message: "baseS3Key must be a valid novel page stage image path.",
      });
    }

    const sourceS3Key = String(req.body?.sourceS3Key || baseS3Key).trim();
    const rawSourceBase64 =
      typeof req.body?.sourceBase64 === "string" ? req.body.sourceBase64.trim() : "";
    const aspectRatio = String(req.body?.aspectRatio || "16:9").trim();
    const imageSize: "1K" | "2K" | "4K" =
      req.body?.imageSize === "2K" || req.body?.imageSize === "4K" ? req.body.imageSize : "1K";
    const locationName =
      typeof req.body?.locationName === "string" ? req.body.locationName.trim().slice(0, 140) : "";
    const visualPrompt =
      typeof req.body?.visualPrompt === "string" ? req.body.visualPrompt.trim().slice(0, 1600) : "";
    const includeTextLayer = req.body?.includeTextLayer !== false;

    try {
      let sourceBase64 = "";
      let sourceMimeType = "image/jpeg";
      if (rawSourceBase64.length > 64) {
        sourceBase64 = rawSourceBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
      } else {
        const stored = await readStoredImageObject(sourceS3Key);
        if (!stored) {
          return res.status(404).json({
            error: "Source stage image not found",
            message: "Could not load the source stage image from storage to decompose into layers.",
          });
        }
        sourceBase64 = stored.base64;
        sourceMimeType = stored.mimeType;
      }

      console.log(
        `[Nano Banana 3 Layers] Decomposing ${baseS3Key} into Background / Foreground / Text layers...`,
      );
      const decomposed = await decomposeImageIntoLayersWithNanoBanana3({
        gAIV1Beta,
        sourceBase64,
        sourceMimeType,
        aspectRatio,
        imageSize,
        locationName,
        visualPrompt,
        includeTextLayer,
        runImageCall: (fn) => withGeminiRetry(fn),
      });

      const basePrefix = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, "");
      const nowIso = new Date().toISOString();
      const savedLayers = await Promise.all(
        decomposed.layers.map(async (layer) => {
          const isOpaqueBg = layer.kind === "background" && !layer.mimeType.includes("png");
          const ext = isOpaqueBg ? "jpg" : "png";
          const mimeType = isOpaqueBg ? "image/jpeg" : "image/png";
          const layerKey = `${basePrefix}_layers/${layer.id}.${ext}`;
          const assetUrl = await writeStoredImageObject(layerKey, layer.base64, mimeType);
          return {
            id: layer.id,
            kind: layer.kind,
            label: layer.label,
            s3Key: layerKey,
            assetUrl,
            mimeType,
            visible: true,
            editCount: 0,
            updatedAt: nowIso,
          };
        }),
      );

      console.log(
        `[Nano Banana 3 Layers] Saved ${savedLayers.length} layers for ${baseS3Key}: ${savedLayers.map((l) => l.id).join(", ")}`,
      );
      return res.json({
        success: true,
        model: decomposed.model,
        notes: decomposed.notes,
        layers: savedLayers,
      });
    } catch (error: any) {
      console.error("[Nano Banana 3 Layers] Decomposition failed:", error);
      const formatted = formatGeminiRouteError(error, "Failed to split image into layers");
      captureRouteError(error, {
        module: "Nano Banana Layering",
        httpStatus: formatted.statusCode,
        context: { action: "decompose", baseS3Key, aspectRatio, imageSize, locationName },
      });
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Nano Banana 3: Modify ONLY a single targeted layer (background, foreground, object, or text)
  // in a follow-up turn and losslessly re-composite all visible layers without degrading untouched layers
  app.post("/api/nano-banana-layers/edit-layer", async (req, res) => {
    const gAIV1Beta = getGenAIV1Beta ? getGenAIV1Beta() : getGenAI();
    if (!gAIV1Beta) {
      return res.status(500).json({
        error: "Gemini client not initialized",
        message: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
      });
    }

    const baseS3Key = String(req.body?.baseS3Key || "").trim();
    const layerId = String(req.body?.layerId || "").trim();
    const rawLayerKind = String(req.body?.layerKind || "").trim().toLowerCase();
    const instruction = String(req.body?.instruction || "").trim().slice(0, 1600);
    const aspectRatio = String(req.body?.aspectRatio || "16:9").trim();
    const imageSize: "1K" | "2K" | "4K" =
      req.body?.imageSize === "2K" || req.body?.imageSize === "4K" ? req.body.imageSize : "1K";
    const scenePrompt =
      typeof req.body?.scenePrompt === "string" ? req.body.scenePrompt.trim().slice(0, 1000) : "";
    const rawLayers = Array.isArray(req.body?.layers) ? req.body.layers : [];
    const rawReferenceImages = req.body?.referenceImages;

    if (!baseS3Key || baseS3Key.includes("..") || !SAFE_STAGE_IMAGE_KEY_RE.test(baseS3Key)) {
      return res.status(400).json({ error: "Invalid baseS3Key" });
    }
    if (!SAFE_LAYER_ID_RE.test(layerId)) {
      return res.status(400).json({ error: "Invalid layerId" });
    }
    if (
      rawLayerKind !== "background" &&
      rawLayerKind !== "foreground" &&
      rawLayerKind !== "object" &&
      rawLayerKind !== "text"
    ) {
      return res.status(400).json({
        error: "Invalid layerKind",
        message: 'layerKind must be "background", "foreground", "object", or "text".',
      });
    }
    if (!instruction) {
      return res.status(400).json({ error: "Missing edit instruction for target layer." });
    }

    const layerKind = rawLayerKind as StageLayerKind;
    const layerLabel =
      typeof req.body?.layerLabel === "string" && req.body.layerLabel.trim()
        ? req.body.layerLabel.trim().slice(0, 80)
        : layerKind === "background"
          ? "Background (Inpainted)"
          : layerKind === "foreground"
            ? "Foreground"
            : layerKind === "text"
              ? "Text Overlay"
              : "Foreground Detail";

    try {
      // Load existing layers in order from S3 / local storage
      const loadedStack = await Promise.all(
        rawLayers.slice(0, 8).map(async (item: any) => {
          const itemId = String(item?.id || "").trim();
          const itemKey = String(item?.s3Key || "").trim();
          const itemKind: StageLayerKind =
            item?.kind === "background" ||
            item?.kind === "foreground" ||
            item?.kind === "object" ||
            item?.kind === "text"
              ? item.kind
              : "object";
          const stored = itemKey ? await readStoredImageObject(itemKey) : null;
          return {
            id: itemId,
            kind: itemKind,
            label: String(item?.label || itemKind).slice(0, 80),
            s3Key: itemKey,
            visible: item?.visible !== false,
            base64: stored?.base64 || "",
            mimeType: stored?.mimeType || String(item?.mimeType || "image/png"),
          };
        }),
      );

      const targetEntry = loadedStack.find((l) => l.id === layerId);
      const contextLayers = loadedStack
        .filter((l) => l.id !== layerId && l.visible && l.base64)
        .slice(0, 3)
        .map((l) => ({
          kind: l.kind,
          label: l.label,
          base64: l.base64,
          mimeType: l.mimeType,
        }));

      const resolvedRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 6);

      console.log(
        `[Nano Banana 3 Layers] Editing isolated ${layerKind} layer ("${layerId}") for ${baseS3Key} (contextLayers=${contextLayers.length}, refs=${resolvedRefs.length})...`,
      );

      const edited = await editSingleLayerWithNanoBanana3({
        gAIV1Beta,
        layerKind,
        layerLabel,
        instruction,
        aspectRatio,
        imageSize,
        currentLayer: targetEntry?.base64
          ? { base64: targetEntry.base64, mimeType: targetEntry.mimeType }
          : undefined,
        contextLayers,
        referenceImages: resolvedRefs,
        scenePrompt,
        runImageCall: (fn) => withGeminiRetry(fn),
      });

      // Archive current live composite + untouched layer stack BEFORE overwriting
      await archiveStageBeforeOverwrite(baseS3Key, `nano-banana-layer-edit-${layerKind}`);

      const basePrefix = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, "");
      const isOpaqueBg = layerKind === "background" && !edited.mimeType.includes("png");
      const ext = isOpaqueBg ? "jpg" : "png";
      const targetMimeType = isOpaqueBg ? "image/jpeg" : "image/png";
      const targetS3Key = targetEntry?.s3Key || `${basePrefix}_layers/${layerId}.${ext}`;
      const layerAssetUrl = await writeStoredImageObject(targetS3Key, edited.base64, targetMimeType);

      // Build updated ordered stack for lossless pixel-exact compositing
      let replaced = false;
      const stackForComposite = loadedStack.map((item) => {
        if (item.id === layerId) {
          replaced = true;
          return {
            base64: edited.base64,
            mimeType: targetMimeType,
            visible: true,
          };
        }
        return {
          base64: item.base64,
          mimeType: item.mimeType,
          visible: item.visible,
        };
      });
      if (!replaced) {
        stackForComposite.push({
          base64: edited.base64,
          mimeType: targetMimeType,
          visible: true,
        });
      }

      const composite = await compositeLayerImages(stackForComposite);
      const compositeUrl = await writeStoredImageObject(baseS3Key, composite.base64, composite.mimeType);

      const nowIso = new Date().toISOString();
      return res.json({
        success: true,
        model: edited.model,
        notes: edited.notes,
        updatedLayer: {
          id: layerId,
          kind: layerKind,
          label: layerLabel,
          s3Key: targetS3Key,
          assetUrl: layerAssetUrl,
          mimeType: targetMimeType,
          visible: true,
          updatedAt: nowIso,
        },
        compositeUrl,
      });
    } catch (error: any) {
      console.error(`[Nano Banana 3 Layers] Layer edit failed (${layerId}):`, error);
      const formatted = formatGeminiRouteError(error, `Failed to modify ${layerKind} layer`);
      captureRouteError(error, {
        module: "Nano Banana Layering",
        httpStatus: formatted.statusCode,
        context: { action: "edit-layer", baseS3Key, layerId, layerKind, aspectRatio },
      });
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Nano Banana 3: Instant lossless re-composite when toggling layer visibility (zero AI cost)
  app.post("/api/nano-banana-layers/composite", async (req, res) => {
    const baseS3Key = String(req.body?.baseS3Key || "").trim();
    const rawLayers = Array.isArray(req.body?.layers) ? req.body.layers : [];
    if (!baseS3Key || baseS3Key.includes("..") || !SAFE_STAGE_IMAGE_KEY_RE.test(baseS3Key)) {
      return res.status(400).json({ error: "Invalid baseS3Key" });
    }
    if (rawLayers.length === 0) {
      return res.status(400).json({ error: "Missing layers to composite" });
    }

    try {
      const loaded = await Promise.all(
        rawLayers.slice(0, 8).map(async (item: any) => {
          const itemKey = String(item?.s3Key || "").trim();
          const visible = item?.visible !== false;
          if (!visible || !itemKey) {
            return { base64: "", mimeType: "image/png", visible: false };
          }
          const stored = await readStoredImageObject(itemKey);
          return {
            base64: stored?.base64 || "",
            mimeType: stored?.mimeType || String(item?.mimeType || "image/png"),
            visible: Boolean(stored?.base64),
          };
        }),
      );

      const composite = await compositeLayerImages(loaded);
      await archiveStageBeforeOverwrite(baseS3Key, "nano-banana-layer-composite");
      const compositeUrl = await writeStoredImageObject(baseS3Key, composite.base64, composite.mimeType);
      return res.json({
        success: true,
        compositeUrl,
      });
    } catch (error: any) {
      console.error("[Nano Banana 3 Layers] Composite failed:", error);
      captureRouteError(error, {
        module: "Nano Banana Layering",
        httpStatus: 500,
        context: { action: "composite", baseS3Key, layerCount: rawLayers.length },
      });
      return res.status(500).json({
        error: "Failed to composite layers",
        message: error?.message || "Could not composite visible layers.",
      });
    }
  });

  // Nano Banana 3: Straight-Through Progressive Storyboard Step
  // Supports establish_base (opaque Layer 0), add_layer / replace_layer (transparent overlay + lossless composite),
  // and remove_layer (zero-AI-cost lossless re-composite without the removed layer)
  app.post("/api/nano-banana-layers/progressive-step", async (req, res) => {
    const baseS3Key = String(req.body?.baseS3Key || "").trim();
    const action = String(req.body?.action || "establish_base").trim().toLowerCase();
    const aspectRatio = String(req.body?.aspectRatio || "16:9").trim();
    const imageSize: "1K" | "2K" | "4K" =
      req.body?.imageSize === "2K" || req.body?.imageSize === "4K" ? req.body.imageSize : "1K";
    const locationName =
      typeof req.body?.locationName === "string" ? req.body.locationName.trim().slice(0, 140) : "";
    const scenePrompt =
      typeof req.body?.scenePrompt === "string" ? req.body.scenePrompt.trim().slice(0, 1600) : "";
    const layerPrompt =
      typeof req.body?.layerPrompt === "string" ? req.body.layerPrompt.trim().slice(0, 1600) : "";
    const rawParentLayers = Array.isArray(req.body?.parentLayers) ? req.body.parentLayers : [];
    const rawReferenceImages = req.body?.referenceImages;

    if (!baseS3Key || baseS3Key.includes("..") || !SAFE_STAGE_IMAGE_KEY_RE.test(baseS3Key)) {
      return res.status(400).json({ error: "Invalid baseS3Key" });
    }
    if (
      action !== "establish_base" &&
      action !== "add_layer" &&
      action !== "replace_layer" &&
      action !== "remove_layer"
    ) {
      return res.status(400).json({
        error: "Invalid progressive action",
        message: 'action must be "establish_base", "add_layer", "replace_layer", or "remove_layer".',
      });
    }

    const rawLayerId = String(req.body?.layerId || (action === "establish_base" ? "background" : "foreground")).trim();
    const layerId = SAFE_LAYER_ID_RE.test(rawLayerId) ? rawLayerId : "foreground";
    const rawLayerKind = String(req.body?.layerKind || (action === "establish_base" ? "background" : "foreground"))
      .trim()
      .toLowerCase();
    const layerKind: StageLayerKind =
      rawLayerKind === "background" ||
      rawLayerKind === "foreground" ||
      rawLayerKind === "object" ||
      rawLayerKind === "text"
        ? rawLayerKind
        : "foreground";
    const layerLabel =
      typeof req.body?.layerLabel === "string" && req.body.layerLabel.trim()
        ? req.body.layerLabel.trim().slice(0, 80)
        : layerKind === "background"
          ? `${locationName || "Scene"} Base Set`
          : layerKind === "text"
            ? "Text Overlay"
            : layerKind === "object"
              ? "Story Prop Layer"
              : "Foreground Action";

    const basePrefix = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, "");
    const nowIso = new Date().toISOString();

    try {
      // 1. ZERO-AI-COST layer removal: hide/remove target layer from parent stack and losslessly composite
      if (action === "remove_layer") {
        const loadedParent = await Promise.all(
          rawParentLayers.slice(0, 8).map(async (item: any) => {
            const itemId = String(item?.id || "").trim();
            const itemKey = String(item?.s3Key || "").trim();
            const visible = item?.visible !== false && itemId !== layerId;
            const stored = visible && itemKey ? await readStoredImageObject(itemKey) : null;
            return {
              meta: {
                id: itemId,
                kind: (item?.kind || "object") as StageLayerKind,
                label: String(item?.label || itemId).slice(0, 80),
                s3Key: itemKey,
                assetUrl: String(item?.assetUrl || `/api/s3/get?key=${encodeURIComponent(itemKey)}`),
                mimeType: stored?.mimeType || String(item?.mimeType || "image/png"),
                visible,
                editCount: Number(item?.editCount || 0),
                lastEditInstruction: item?.lastEditInstruction,
                updatedAt: String(item?.updatedAt || nowIso),
              },
              base64: stored?.base64 || "",
              mimeType: stored?.mimeType || String(item?.mimeType || "image/png"),
              visible: Boolean(visible && stored?.base64),
            };
          }),
        );

        const composite = await compositeLayerImages(
          loadedParent.map((p) => ({
            base64: p.base64,
            mimeType: p.mimeType,
            visible: p.visible,
          })),
        );
        await archiveStageBeforeOverwrite(baseS3Key, "nano-banana-progressive-remove-layer");
        const compositeUrl = await writeStoredImageObject(baseS3Key, composite.base64, composite.mimeType);
        return res.json({
          success: true,
          zeroAiCost: true,
          compositeUrl,
          layers: loadedParent.map((p) => p.meta),
        });
      }

      const gAIV1Beta = getGenAIV1Beta ? getGenAIV1Beta() : getGenAI();
      if (!gAIV1Beta) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      // 2. ESTABLISH LOCKED LAYER 0 BASE SET
      if (action === "establish_base") {
        const promptToUse = scenePrompt || layerPrompt;
        if (!promptToUse) {
          return res.status(400).json({ error: "Missing scenePrompt for establish_base." });
        }
        const resolvedRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 6);
        console.log(
          `[Nano Banana 3 Progressive] Establishing Layer 0 base set for ${baseS3Key} (refs=${resolvedRefs.length})...`,
        );

        const generated = await generateProgressiveBaseLayerWithNanoBanana3({
          gAIV1Beta,
          prompt: promptToUse,
          locationName,
          aspectRatio,
          imageSize,
          referenceImages: resolvedRefs,
          runImageCall: (fn) => withGeminiRetry(fn),
        });

        const isPng = generated.mimeType.includes("png");
        const bgMime = isPng ? "image/png" : "image/jpeg";
        const bgExt = isPng ? "png" : "jpg";
        const bgLayerKey = `${basePrefix}_layers/background.${bgExt}`;
        await archiveStageBeforeOverwrite(baseS3Key, "nano-banana-progressive-establish-base");
        const [bgLayerUrl, compositeUrl] = await Promise.all([
          writeStoredImageObject(bgLayerKey, generated.base64, bgMime),
          writeStoredImageObject(baseS3Key, generated.base64, bgMime),
        ]);

        const bgLayer = {
          id: "background",
          kind: "background" as const,
          label: layerLabel,
          s3Key: bgLayerKey,
          assetUrl: bgLayerUrl,
          mimeType: bgMime,
          visible: true,
          editCount: 0,
          updatedAt: nowIso,
        };

        return res.json({
          success: true,
          model: generated.model,
          notes: generated.notes,
          compositeUrl,
          layers: [bgLayer],
        });
      }

      // 3. ADD OR REPLACE TRANSPARENT PROGRESSIVE LAYER ON TOP OF PARENT STACK
      const instruction = layerPrompt || scenePrompt;
      if (!instruction) {
        return res.status(400).json({ error: "Missing layerPrompt for progressive layer step." });
      }

      const loadedParent = await Promise.all(
        rawParentLayers.slice(0, 8).map(async (item: any) => {
          const itemId = String(item?.id || "").trim();
          const itemKey = String(item?.s3Key || "").trim();
          const itemKind: StageLayerKind =
            item?.kind === "background" ||
            item?.kind === "foreground" ||
            item?.kind === "object" ||
            item?.kind === "text"
              ? item.kind
              : "object";
          const stored = itemKey ? await readStoredImageObject(itemKey) : null;
          return {
            id: itemId,
            kind: itemKind,
            label: String(item?.label || itemId).slice(0, 80),
            s3Key: itemKey,
            assetUrl: String(item?.assetUrl || `/api/s3/get?key=${encodeURIComponent(itemKey)}`),
            visible: item?.visible !== false,
            editCount: Number(item?.editCount || 0),
            lastEditInstruction: item?.lastEditInstruction,
            updatedAt: String(item?.updatedAt || nowIso),
            base64: stored?.base64 || "",
            mimeType: stored?.mimeType || String(item?.mimeType || "image/png"),
          };
        }),
      );

      const existingTarget = action === "replace_layer" ? loadedParent.find((l) => l.id === layerId) : undefined;
      const contextLayers = loadedParent
        .filter((l) => l.id !== layerId && l.visible && l.base64)
        .slice(0, 3)
        .map((l) => ({
          kind: l.kind,
          label: l.label,
          base64: l.base64,
          mimeType: l.mimeType,
        }));

      const resolvedRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 6);

      console.log(
        `[Nano Banana 3 Progressive] ${action} ("${layerId}", kind=${layerKind}) for ${baseS3Key} (contextLayers=${contextLayers.length}, refs=${resolvedRefs.length})...`,
      );

      const rendered = await editSingleLayerWithNanoBanana3({
        gAIV1Beta,
        layerKind,
        layerLabel,
        instruction,
        aspectRatio,
        imageSize,
        currentLayer: existingTarget?.base64
          ? { base64: existingTarget.base64, mimeType: existingTarget.mimeType }
          : undefined,
        contextLayers,
        referenceImages: resolvedRefs,
        scenePrompt,
        runImageCall: (fn) => withGeminiRetry(fn),
      });

      await archiveStageBeforeOverwrite(baseS3Key, `nano-banana-progressive-${action}`);
      const isOpaqueBg = layerKind === "background" && !rendered.mimeType.includes("png");
      const ext = isOpaqueBg ? "jpg" : "png";
      const targetMimeType = isOpaqueBg ? "image/jpeg" : "image/png";
      const targetS3Key = `${basePrefix}_layers/${layerId}.${ext}`;
      const targetAssetUrl = await writeStoredImageObject(targetS3Key, rendered.base64, targetMimeType);

      const newLayerMeta = {
        id: layerId,
        kind: layerKind,
        label: layerLabel,
        s3Key: targetS3Key,
        assetUrl: targetAssetUrl,
        mimeType: targetMimeType,
        visible: true,
        editCount: existingTarget ? existingTarget.editCount + 1 : 1,
        lastEditInstruction: instruction.slice(0, 240),
        updatedAt: nowIso,
      };

      let replaced = false;
      const updatedLayersMeta = loadedParent.map((item) => {
        if (item.id === layerId) {
          replaced = true;
          return newLayerMeta;
        }
        return {
          id: item.id,
          kind: item.kind,
          label: item.label,
          s3Key: item.s3Key,
          assetUrl: item.assetUrl,
          mimeType: item.mimeType,
          visible: item.visible,
          editCount: item.editCount,
          lastEditInstruction: item.lastEditInstruction,
          updatedAt: item.updatedAt,
        };
      });
      if (!replaced) {
        updatedLayersMeta.push(newLayerMeta);
      }

      const compositeStack = loadedParent.map((item) =>
        item.id === layerId
          ? { base64: rendered.base64, mimeType: targetMimeType, visible: true }
          : { base64: item.base64, mimeType: item.mimeType, visible: Boolean(item.visible && item.base64) },
      );
      if (!replaced) {
        compositeStack.push({ base64: rendered.base64, mimeType: targetMimeType, visible: true });
      }

      const composite = await compositeLayerImages(compositeStack);
      const compositeUrl = await writeStoredImageObject(baseS3Key, composite.base64, composite.mimeType);

      return res.json({
        success: true,
        model: rendered.model,
        notes: rendered.notes,
        compositeUrl,
        layers: updatedLayersMeta,
        updatedLayer: newLayerMeta,
      });
    } catch (error: any) {
      console.error(`[Nano Banana 3 Progressive] ${action} failed:`, error);
      const formatted = formatGeminiRouteError(error, `Progressive layer step (${action}) failed`);
      captureRouteError(error, {
        module: "Nano Banana Layering",
        httpStatus: formatted.statusCode,
        context: {
          action,
          baseS3Key,
          layerId,
          layerKind,
          layerLabel,
          locationName,
          aspectRatio,
          imageSize,
          parentLayersCount: rawParentLayers.length,
        },
      });
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Multimodal Gemini Director Visual QA + Optional Surgical Single-Layer Auto-Fix
  app.post("/api/nano-banana-layers/director-qa", async (req, res) => {
    const gAI = getGenAI();
    const gAIV1Beta = getGenAIV1Beta ? getGenAIV1Beta() : gAI;
    if (!gAI || !gAIV1Beta) {
      return res.status(500).json({
        error: "Gemini client not initialized",
        message: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
      });
    }

    const baseS3Key = String(req.body?.baseS3Key || "").trim();
    if (!baseS3Key || baseS3Key.includes("..") || !SAFE_STAGE_IMAGE_KEY_RE.test(baseS3Key)) {
      return res.status(400).json({ error: "Invalid baseS3Key" });
    }

    const locationName = String(req.body?.locationName || "Story Scene").trim().slice(0, 140);
    const plotPoint =
      typeof req.body?.plotPoint === "string" ? req.body.plotPoint.trim().slice(0, 300) : undefined;
    const focalVisuals =
      typeof req.body?.focalVisuals === "string" ? req.body.focalVisuals.trim().slice(0, 300) : undefined;
    const scenePrompt =
      typeof req.body?.scenePrompt === "string" ? req.body.scenePrompt.trim().slice(0, 1000) : undefined;
    const autoFix = req.body?.autoFix !== false;
    const aspectRatio = String(req.body?.aspectRatio || "16:9").trim();
    const imageSize: "1K" | "2K" | "4K" =
      req.body?.imageSize === "2K" || req.body?.imageSize === "4K" ? req.body.imageSize : "1K";
    const rawLayers = Array.isArray(req.body?.layers) ? req.body.layers : [];
    const rawReferenceImages = req.body?.referenceImages;

    try {
      const compositeStored = await readStoredImageObject(baseS3Key);
      if (!compositeStored) {
        return res.status(404).json({ error: "Composited stage image not found for Director QA." });
      }

      const sanitizedLayers = rawLayers.slice(0, 8).map((item: any) => ({
        id: String(item?.id || "background").trim(),
        kind: (item?.kind === "background" ||
        item?.kind === "foreground" ||
        item?.kind === "object" ||
        item?.kind === "text"
          ? item.kind
          : "object") as StageLayerKind,
        label: String(item?.label || item?.id || "Layer").slice(0, 80),
        s3Key: String(item?.s3Key || "").trim(),
        assetUrl: String(item?.assetUrl || ""),
        mimeType: String(item?.mimeType || "image/png"),
        visible: item?.visible !== false,
        editCount: Number(item?.editCount || 0),
        lastEditInstruction: item?.lastEditInstruction,
        updatedAt: String(item?.updatedAt || new Date().toISOString()),
      }));

      const review = await reviewCompositeWithGeminiDirector({
        gAI,
        compositeBase64: compositeStored.base64,
        compositeMimeType: compositeStored.mimeType,
        locationName,
        plotPoint,
        focalVisuals,
        scenePrompt,
        activeLayers: sanitizedLayers.map((l) => ({
          id: l.id,
          kind: l.kind,
          label: l.label,
          visible: l.visible,
        })),
        withGeminiRetry: (fn) => withGeminiRetry(fn),
      });

      if (review.passed || !autoFix || !review.fixLayerId || !review.fixInstruction) {
        return res.json({
          success: true,
          passed: review.passed,
          critique: review.critique,
          autoFixed: false,
          layers: sanitizedLayers,
          compositeUrl: `/api/s3/get?key=${encodeURIComponent(baseS3Key)}`,
        });
      }

      // Surgical single-layer auto-fix on ONLY the flagged layer
      const loadedStack = await Promise.all(
        sanitizedLayers.map(async (layer) => {
          const stored = layer.s3Key ? await readStoredImageObject(layer.s3Key) : null;
          return {
            ...layer,
            base64: stored?.base64 || "",
            mimeType: stored?.mimeType || layer.mimeType,
          };
        }),
      );

      const targetEntry = loadedStack.find((l) => l.id === review.fixLayerId);
      if (!targetEntry) {
        return res.json({
          success: true,
          passed: false,
          critique: review.critique,
          autoFixed: false,
          layers: sanitizedLayers,
          compositeUrl: `/api/s3/get?key=${encodeURIComponent(baseS3Key)}`,
        });
      }

      const contextLayers = loadedStack
        .filter((l) => l.id !== targetEntry.id && l.visible && l.base64)
        .slice(0, 3)
        .map((l) => ({
          kind: l.kind,
          label: l.label,
          base64: l.base64,
          mimeType: l.mimeType,
        }));
      const resolvedRefs = await resolveReferenceImagesForGemini(rawReferenceImages, 6);

      console.log(
        `[Director QA Auto-Fix] Fixing ONLY layer "${targetEntry.id}" (${targetEntry.kind}) for ${baseS3Key}: ${review.fixInstruction}`,
      );

      const repaired = await editSingleLayerWithNanoBanana3({
        gAIV1Beta,
        layerKind: targetEntry.kind,
        layerLabel: targetEntry.label,
        instruction: review.fixInstruction,
        aspectRatio,
        imageSize,
        currentLayer: targetEntry.base64
          ? { base64: targetEntry.base64, mimeType: targetEntry.mimeType }
          : undefined,
        contextLayers,
        referenceImages: resolvedRefs,
        scenePrompt,
        runImageCall: (fn) => withGeminiRetry(fn),
      });

      await archiveStageBeforeOverwrite(baseS3Key, "nano-banana-director-qa-autofix");
      const basePrefix = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, "");
      const isOpaqueBg = targetEntry.kind === "background" && !repaired.mimeType.includes("png");
      const ext = isOpaqueBg ? "jpg" : "png";
      const targetMimeType = isOpaqueBg ? "image/jpeg" : "image/png";
      const targetS3Key = `${basePrefix}_layers/${targetEntry.id}.${ext}`;
      const targetAssetUrl = await writeStoredImageObject(targetS3Key, repaired.base64, targetMimeType);
      const nowIso = new Date().toISOString();

      const updatedLayers = loadedStack.map((item) =>
        item.id === targetEntry.id
          ? {
              id: item.id,
              kind: item.kind,
              label: item.label,
              s3Key: targetS3Key,
              assetUrl: targetAssetUrl,
              mimeType: targetMimeType,
              visible: true,
              editCount: item.editCount + 1,
              lastEditInstruction: `[Director QA]: ${review.fixInstruction}`.slice(0, 240),
              updatedAt: nowIso,
            }
          : {
              id: item.id,
              kind: item.kind,
              label: item.label,
              s3Key: item.s3Key,
              assetUrl: item.assetUrl,
              mimeType: item.mimeType,
              visible: item.visible,
              editCount: item.editCount,
              lastEditInstruction: item.lastEditInstruction,
              updatedAt: item.updatedAt,
            },
      );

      const composite = await compositeLayerImages(
        loadedStack.map((item) =>
          item.id === targetEntry.id
            ? { base64: repaired.base64, mimeType: targetMimeType, visible: true }
            : { base64: item.base64, mimeType: item.mimeType, visible: Boolean(item.visible && item.base64) },
        ),
      );
      const compositeUrl = await writeStoredImageObject(baseS3Key, composite.base64, composite.mimeType);

      return res.json({
        success: true,
        passed: false,
        critique: review.critique,
        autoFixed: true,
        fixedLayerId: targetEntry.id,
        fixInstruction: review.fixInstruction,
        layers: updatedLayers,
        compositeUrl,
      });
    } catch (error: any) {
      console.error("[Director QA] Visual QA failed:", error);
      const formatted = formatGeminiRouteError(error, "Director Visual QA failed");
      captureRouteError(error, {
        module: "Director Visual QA",
        httpStatus: formatted.statusCode,
        context: { baseS3Key, locationName, autoFix, aspectRatio, imageSize },
      });
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });
}

