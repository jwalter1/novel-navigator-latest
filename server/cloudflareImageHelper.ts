import sharp from "sharp";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import {
  getCurrentApiCostContext,
  recordApiCostEvent,
} from "./apiCostTracker.ts";
import {
  assertImportQuotaNotHalted,
  combineWithImportAbortSignal,
  isInsideImportContext,
  raceWithImportAbort,
} from "./importQuotaGuard.ts";

export const DEFAULT_CLOUDFLARE_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const DEFAULT_CLOUDFLARE_STEPS = 4;
const MAX_CLOUDFLARE_PROMPT_CHARS = 2000; // Cloudflare Workers AI FLUX.1 Schnell limit is 2048 chars
const DEFAULT_CLOUDFLARE_TIMEOUT_MS = 45_000;

const ACCOUNT_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const CLOUDFLARE_MODEL_REGEX = /^@cf\/[a-zA-Z0-9._/-]{3,100}$/;

export interface CloudflareImageConfig {
  accountId: string;
  apiToken: string;
  model: string;
  steps: number;
}

export interface CloudflareImageGenerationParams {
  prompt: string;
  aspectRatio?: string;
  steps?: number;
  seed?: number;
  model?: string;
  abortSignal?: AbortSignal;
  skipAspectCrop?: boolean;
  logPrefix?: string;
}

export interface CloudflareImageGenerationResult {
  base64: string;
  mimeType: string;
  model: string;
  usedPrompt: string;
  croppedToAspectRatio: boolean;
}

function clampSteps(raw: unknown): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_CLOUDFLARE_STEPS;
  return Math.min(8, Math.max(1, Math.round(parsed)));
}

function sanitizeCloudflareModel(raw: unknown): string {
  const candidate = typeof raw === "string" ? raw.trim() : "";
  if (
    candidate &&
    CLOUDFLARE_MODEL_REGEX.test(candidate) &&
    !candidate.includes("..") &&
    !candidate.includes("//")
  ) {
    return candidate;
  }
  return DEFAULT_CLOUDFLARE_IMAGE_MODEL;
}

function isCloudflareExplicitlyDisabled(): boolean {
  const raw = String(process.env.CLOUDFLARE_IMAGE_ENABLED ?? "").trim().toLowerCase();
  return raw === "false" || raw === "0" || raw === "off" || raw === "no";
}

/**
 * Reads and validates server-side Cloudflare Workers AI credentials from `process.env`.
 * Returns `null` if unconfigured, disabled, or if `CLOUDFLARE_ACCOUNT_ID` is malformed.
 */
export function getCloudflareImageConfig(): CloudflareImageConfig | null {
  if (isCloudflareExplicitlyDisabled()) return null;

  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  const apiToken = String(process.env.CLOUDFLARE_API_TOKEN ?? "").trim();
  if (!accountId || !apiToken) return null;
  if (!ACCOUNT_ID_REGEX.test(accountId)) {
    console.warn(
      "[Cloudflare Image] Ignoring CLOUDFLARE_ACCOUNT_ID because its format is invalid.",
    );
    return null;
  }

  return {
    accountId,
    apiToken,
    model: sanitizeCloudflareModel(process.env.CLOUDFLARE_WORKERS_AI_IMAGE_MODEL),
    steps: clampSteps(process.env.CLOUDFLARE_WORKERS_AI_STEPS),
  };
}

export function isCloudflareWorkersAiConfigured(): boolean {
  return getCloudflareImageConfig() !== null;
}

export function shouldUseCloudflareForCovers(): boolean {
  const raw = String(process.env.CLOUDFLARE_IMAGE_INCLUDE_COVERS ?? "").trim().toLowerCase();
  return (raw === "true" || raw === "1" || raw === "yes") && isCloudflareWorkersAiConfigured();
}

const ASPECT_RATIO_DIMENSIONS: Record<
  string,
  { width: number; height: number; gravity: "north" | "center" }
> = {
  "16:9": { width: 1024, height: 576, gravity: "center" },
  "3:2": { width: 1024, height: 682, gravity: "center" },
  "4:3": { width: 1024, height: 768, gravity: "center" },
  "3:4": { width: 768, height: 1024, gravity: "north" },
  "2:3": { width: 682, height: 1024, gravity: "north" },
  "9:16": { width: 576, height: 1024, gravity: "center" },
};

/**
 * Crops a square Cloudflare FLUX.1 Schnell output cleanly to the requested aspect ratio
 * in-memory via `sharp` (no external CLI dependencies). Falls back to the original buffer
 * if `aspectRatio` is `1:1`/unrecognized or if image decoding fails.
 */
export async function cropImageToAspectRatioWithImageMagick(
  rawBuffer: Buffer,
  aspectRatio?: string,
  fallbackMimeType = "image/jpeg",
): Promise<{ buffer: Buffer; mimeType: string; cropped: boolean }> {
  const normalizedRatio = String(aspectRatio || "").trim();
  if (!normalizedRatio || normalizedRatio === "1:1") {
    return { buffer: rawBuffer, mimeType: fallbackMimeType, cropped: false };
  }

  const target = ASPECT_RATIO_DIMENSIONS[normalizedRatio];
  if (!target) {
    return { buffer: rawBuffer, mimeType: fallbackMimeType, cropped: false };
  }

  try {
    const croppedBuffer = await sharp(rawBuffer)
      .resize(target.width, target.height, {
        fit: "cover",
        position: target.gravity === "north" ? "north" : "center",
      })
      .flatten({ background: "#141210" })
      .jpeg({
        quality: 84,
        progressive: true,
        chromaSubsampling: "4:2:0",
      })
      .toBuffer();
    return {
      buffer: croppedBuffer,
      mimeType: "image/jpeg",
      cropped: true,
    };
  } catch {
    return {
      buffer: rawBuffer,
      mimeType: fallbackMimeType,
      cropped: false,
    };
  }
}

function buildClampedPrompt(rawPrompt: string): string {
  const sanitized = sanitizeVisualPrompt(rawPrompt).trim();
  if (sanitized.length <= MAX_CLOUDFLARE_PROMPT_CHARS) {
    return sanitized;
  }
  return sanitized.slice(0, MAX_CLOUDFLARE_PROMPT_CHARS).trim();
}

function sanitizeCloudflareErrorText(
  message: string,
  accountId: string,
  apiToken: string,
): string {
  let cleaned = String(message || "Cloudflare Workers AI request failed");
  if (apiToken) {
    cleaned = cleaned.split(apiToken).join("[REDACTED_TOKEN]");
  }
  if (accountId) {
    cleaned = cleaned.split(accountId).join("[REDACTED_ACCOUNT]");
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Generates an image using Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell` by default).
 * Automatically records API cost telemetry under `provider: "cloudflare"`.
 */
export async function generateCloudflareWorkersAiImage(
  params: CloudflareImageGenerationParams,
): Promise<CloudflareImageGenerationResult> {
  const config = getCloudflareImageConfig();
  if (!config) {
    throw new Error(
      "Cloudflare Workers AI is not configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings > Secrets.",
    );
  }

  const inImport = isInsideImportContext();
  if (inImport) {
    assertImportQuotaNotHalted();
  }

  const model = params.model ? sanitizeCloudflareModel(params.model) : config.model;
  const steps = params.steps !== undefined ? clampSteps(params.steps) : config.steps;
  const prompt = buildClampedPrompt(params.prompt);
  if (!prompt) {
    throw new Error("Image prompt cannot be empty.");
  }

  // Pinned Cloudflare Workers AI host; accountId and model are strictly allowlist-validated above.
  const endpointUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/ai/run/${model}`;

  const payload: Record<string, unknown> = {
    prompt,
    steps,
  };
  if (typeof params.seed === "number" && Number.isFinite(params.seed)) {
    payload.seed = Math.max(0, Math.floor(params.seed));
  }

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => {
    timeoutController.abort(new Error("Cloudflare Workers AI request timed out"));
  }, DEFAULT_CLOUDFLARE_TIMEOUT_MS);

  const combinedCallerSignal = inImport
    ? combineWithImportAbortSignal(params.abortSignal)
    : params.abortSignal;

  const onCallerAbort = () => {
    timeoutController.abort(combinedCallerSignal?.reason || new Error("Request aborted"));
  };
  if (combinedCallerSignal) {
    if (combinedCallerSignal.aborted) {
      onCallerAbort();
    } else {
      combinedCallerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const startedAt = Date.now();
  const costCtx = getCurrentApiCostContext();

  try {
    const fetchPromise = fetch(endpointUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: timeoutController.signal,
    });

    const response = inImport
      ? await raceWithImportAbort(fetchPromise)
      : await fetchPromise;

    const contentType = String(response.headers.get("content-type") || "").toLowerCase();

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errText = await response.text();
        if (errText) {
          try {
            const parsed = JSON.parse(errText);
            const firstErr = Array.isArray(parsed?.errors) ? parsed.errors[0] : null;
            if (firstErr?.message) {
              detail = `HTTP ${response.status}: ${firstErr.message}`;
            } else {
              detail = `HTTP ${response.status}: ${errText.slice(0, 200)}`;
            }
          } catch {
            detail = `HTTP ${response.status}: ${errText.slice(0, 200)}`;
          }
        }
      } catch {
        // Ignore error body read failure
      }
      throw new Error(
        sanitizeCloudflareErrorText(
          `Cloudflare Workers AI image error (${detail})`,
          config.accountId,
          config.apiToken,
        ),
      );
    }

    let rawBuffer: Buffer;
    let mimeType = "image/jpeg";

    if (contentType.startsWith("image/")) {
      const arrayBuf = await response.arrayBuffer();
      rawBuffer = Buffer.from(arrayBuf);
      mimeType = contentType.split(";")[0].trim() || "image/png";
    } else {
      const json = (await response.json()) as {
        success?: boolean;
        errors?: Array<{ message?: string; code?: number }>;
        result?: { image?: string };
      };
      if (json?.success === false) {
        const msg =
          json.errors?.map((e) => e?.message).filter(Boolean).join("; ") ||
          "Cloudflare Workers AI returned success=false";
        throw new Error(
          sanitizeCloudflareErrorText(msg, config.accountId, config.apiToken),
        );
      }
      const b64 = typeof json?.result?.image === "string" ? json.result.image.trim() : "";
      if (!b64) {
        throw new Error("Cloudflare Workers AI returned no image bytes.");
      }
      rawBuffer = Buffer.from(b64, "base64");
      mimeType = "image/jpeg";
    }

    if (rawBuffer.length === 0) {
      throw new Error("Cloudflare Workers AI returned an empty image buffer.");
    }

    let finalBuffer = rawBuffer;
    let finalMimeType = mimeType;
    let croppedToAspectRatio = false;

    if (!params.skipAspectCrop && params.aspectRatio && params.aspectRatio !== "1:1") {
      const cropped = await cropImageToAspectRatioWithImageMagick(
        rawBuffer,
        params.aspectRatio,
        mimeType,
      );
      finalBuffer = cropped.buffer;
      finalMimeType = cropped.mimeType;
      croppedToAspectRatio = cropped.cropped;
    }

    const durationMs = Date.now() - startedAt;
    recordApiCostEvent({
      provider: "cloudflare",
      model,
      module: costCtx.module || "Asset Generation",
      purpose: costCtx.purpose || "Generate Image (Cloudflare Workers AI)",
      callType: "image",
      imageCount: 1,
      durationMs,
      status: "success",
      route: costCtx.route,
      novelId: costCtx.novelId,
      userEmail: costCtx.userEmail,
    });

    return {
      base64: finalBuffer.toString("base64"),
      mimeType: finalMimeType,
      model,
      usedPrompt: prompt,
      croppedToAspectRatio,
    };
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    const safeMessage = sanitizeCloudflareErrorText(
      err?.message || String(err),
      config.accountId,
      config.apiToken,
    );

    recordApiCostEvent({
      provider: "cloudflare",
      model,
      module: costCtx.module || "Asset Generation",
      purpose: costCtx.purpose || "Generate Image (Cloudflare Workers AI)",
      callType: "image",
      imageCount: 0,
      durationMs,
      status: "error",
      errorMessage: safeMessage,
      route: costCtx.route,
      novelId: costCtx.novelId,
      userEmail: costCtx.userEmail,
    });

    if (params.logPrefix) {
      console.warn(`${params.logPrefix} Cloudflare Workers AI failed: ${safeMessage}`);
    }

    throw new Error(safeMessage);
  } finally {
    clearTimeout(timeoutId);
    if (combinedCallerSignal) {
      combinedCallerSignal.removeEventListener("abort", onCallerAbort);
    }
  }
}
