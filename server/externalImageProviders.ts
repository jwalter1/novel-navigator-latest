import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import {
  getCurrentApiCostContext,
  recordApiCostEvent,
} from "./apiCostTracker.ts";
import type { ResolvedGeminiReferenceImage } from "./geminiImageHelper.ts";
import { getMetaApiKey } from "./textAiModelConfig.ts";

export const DEFAULT_META_MUSE_MODEL = "muse-image-1.0";
export const DEFAULT_OPENAI_IMAGE_FLARE_MODEL = "gpt-image-2.5-flare";
export const DEFAULT_OPENAI_RESPONSES_MODEL = "gpt-4o";

const DEFAULT_EXTERNAL_IMAGE_TIMEOUT_MS = 120_000;
const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024;

// Strict host allowlist when an external provider returns a signed HTTPS image URL instead of b64_json
const ALLOWED_IMAGE_DOWNLOAD_HOST_SUFFIXES = [
  ".meta.ai",
  ".fbcdn.net",
  ".openai.com",
  ".oaiusercontent.com",
  ".blob.core.windows.net",
];

function isAllowedImageDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_IMAGE_DOWNLOAD_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

async function downloadAllowedImageAsBase64(
  url: string,
  signal?: AbortSignal,
): Promise<{ base64: string; mimeType: string }> {
  if (!isAllowedImageDownloadUrl(url)) {
    throw new Error("Refused to download image from untrusted host.");
  }
  const resp = await fetch(url, { method: "GET", signal });
  if (!resp.ok) {
    throw new Error(`Failed to fetch generated image payload (HTTP ${resp.status}).`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_DOWNLOAD_BYTES) {
    throw new Error("Generated image payload was empty or exceeded maximum size.");
  }
  const ct = String(resp.headers.get("content-type") || "image/png").split(";")[0].trim();
  return {
    base64: buf.toString("base64"),
    mimeType: /^image\/(png|jpeg|jpg|webp)$/i.test(ct) ? ct : "image/png",
  };
}

export function isMetaMuseConfigured(): boolean {
  return Boolean(getMetaApiKey());
}

export function isOpenAiImageConfigured(): boolean {
  return Boolean(String(process.env.OPENAI_API_KEY || "").trim());
}

export function mapAspectRatioToOpenAiSize(aspectRatio?: string): string {
  switch (String(aspectRatio || "16:9").trim()) {
    case "1:1":
      return "1024x1024";
    case "3:4":
    case "2:3":
    case "9:16":
      return "1024x1536";
    case "4:3":
    case "3:2":
    case "16:9":
    case "21:9":
    default:
      return "1536x1024";
  }
}

export function sanitizePreviousResponseId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^[a-zA-Z0-9_-]{4,160}$/.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Builds structured multimodal input blocks (text + `input_image` data URIs) for
 * Responses-API-compatible image generation (Meta Muse Image & OpenAI GPT Image 2.5 Flare).
 */
export function buildResponsesMultimodalInput(params: {
  prompt: string;
  referenceImages?: ResolvedGeminiReferenceImage[];
  isIterativeRefinement?: boolean;
  providerLabel: string;
}): Array<{ role: "user"; content: Array<Record<string, any>> }> {
  const {
    prompt,
    referenceImages = [],
    isIterativeRefinement = false,
    providerLabel,
  } = params;
  const sanitized = sanitizeVisualPrompt(prompt);
  const validRefs = referenceImages.filter(
    (r) => r && typeof r.base64 === "string" && r.base64.trim().length > 0,
  );

  const content: Array<Record<string, any>> = [];
  const totalStyleRefs = validRefs.filter((r) => r.role === "style").length;
  let styleRefIndex = 0;

  for (const ref of validRefs) {
    const dataUrl = `data:${ref.mimeType || "image/jpeg"};base64,${ref.base64}`;
    if (ref.role === "style") {
      styleRefIndex += 1;
      const styleHeader =
        totalStyleRefs > 1
          ? `STYLE GUIDE REFERENCE ${styleRefIndex}/${totalStyleRefs} (${ref.label})`
          : `STYLE ANCHOR REFERENCE (${ref.label})`;
      content.push({
        type: "input_text",
        text: `${styleHeader}: Match the illustration medium, brushwork, lighting atmosphere, and color palette of this reference. Do not copy unrelated characters or layouts.`,
      });
    } else if (ref.role === "continuity") {
      content.push({
        type: "input_text",
        text: `STORYBOARD CONTINUITY REFERENCE (${ref.label}): Maintain consistent architectural details, environment palette, and artistic rendering with this earlier storyboard frame.`,
      });
    } else {
      const descSuffix = ref.description ? ` — ${ref.description}` : "";
      content.push({
        type: "input_text",
        text: `CHARACTER LIKENESS REFERENCE (${ref.label}${descSuffix}): Faithfully preserve this character's face, hair, age, build, and period clothing while integrating them naturally into the scene action.`,
      });
    }
    content.push({
      type: "input_image",
      image_url: dataUrl,
    });
  }

  const charNames = validRefs
    .filter((r) => r.role === "character")
    .map((r) => r.label);
  const groundingLines: string[] = [];
  if (totalStyleRefs > 1) {
    groundingLines.push(
      `Synthesize the shared brushwork, color grading, lighting mood, and painterly aesthetic across all ${totalStyleRefs} style guide reference images.`,
    );
  }
  if (validRefs.some((r) => r.role === "style" || r.role === "continuity")) {
    groundingLines.push(
      "Maintain unified painterly style, lighting mood, and storyboard continuity with the provided style/continuity reference image(s).",
    );
  }
  if (charNames.length > 0) {
    groundingLines.push(
      `Preserve accurate likeness and costume for referenced character(s): ${charNames.join(", ")}.`,
    );
  } else if (!isIterativeRefinement && validRefs.length > 0) {
    groundingLines.push(
      "Do not inject stray foreground characters from reference images into empty environmental backdrops.",
    );
  }

  const directivePrefix = isIterativeRefinement
    ? `ITERATIVE CONVERSATIONAL REFINEMENT (${providerLabel}): Refine the previously generated stage image according to the exact instructions below while preserving unaffected composition, art style, and character likeness.`
    : `GENERATE FULL-BLEED WIDESCREEN STAGE IMAGE (${providerLabel}):`;

  const finalInstruction = [
    directivePrefix,
    sanitized,
    groundingLines.length > 0 ? `GROUNDING RULES:\n- ${groundingLines.join("\n- ")}` : "",
    "Render edge-to-edge full-bleed artwork with zero text, zero captions, zero borders, and zero watermarks.",
  ]
    .filter(Boolean)
    .join("\n\n");

  content.push({
    type: "input_text",
    text: finalInstruction,
  });

  return [{ role: "user", content }];
}

function extractImageFromResponsesPayload(
  payload: any,
): { base64?: string; imageUrl?: string; responseId?: string } {
  const responseId = typeof payload?.id === "string" ? payload.id : undefined;

  // Standard Responses API: `output` array containing `image_generation_call` items
  const outputItems = Array.isArray(payload?.output) ? payload.output : [];
  for (const item of outputItems) {
    if (
      item?.type === "image_generation_call" &&
      typeof item?.result === "string" &&
      item.result.trim().length > 64
    ) {
      return { base64: item.result.trim(), responseId };
    }
    if (typeof item?.b64_json === "string" && item.b64_json.trim().length > 64) {
      return { base64: item.b64_json.trim(), responseId };
    }
    const contentList = Array.isArray(item?.content) ? item.content : [];
    for (const part of contentList) {
      if (typeof part?.b64_json === "string" && part.b64_json.trim().length > 64) {
        return { base64: part.b64_json.trim(), responseId };
      }
      if (typeof part?.image_base64 === "string" && part.image_base64.trim().length > 64) {
        return { base64: part.image_base64.trim(), responseId };
      }
      if (typeof part?.image_url === "string" && part.image_url.startsWith("data:image/")) {
        const b64 = part.image_url.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
        if (b64.length > 64) return { base64: b64, responseId };
      }
      if (typeof part?.image_url === "string" && part.image_url.startsWith("https://")) {
        return { imageUrl: part.image_url, responseId };
      }
    }
  }

  // OpenAI Images API fallback shape: `{ data: [{ b64_json | url }] }`
  const dataItems = Array.isArray(payload?.data) ? payload.data : [];
  for (const d of dataItems) {
    if (typeof d?.b64_json === "string" && d.b64_json.trim().length > 64) {
      return { base64: d.b64_json.trim(), responseId };
    }
    if (typeof d?.url === "string" && d.url.startsWith("https://")) {
      return { imageUrl: d.url, responseId };
    }
  }

  return { responseId };
}

export interface MetaMuseImageParams {
  prompt: string;
  aspectRatio?: string;
  model?: string;
  referenceImages?: ResolvedGeminiReferenceImage[];
  previousResponseId?: string;
  logPrefix?: string;
}

export interface ExternalImageGenerationResult {
  base64: string;
  mimeType: string;
  provider: "meta" | "openai";
  model: string;
  responseId?: string;
  appliedReferencesCount: number;
}

/**
 * Generates a multi-reference storyboard-consistent image via Meta's Muse Image API
 * (`muse-image`, flat ~$0.01/image). Uses `POST https://api.meta.ai/v1/responses`
 * with multimodal `input_image` references, falling back cleanly to
 * `/v1/images/edits` (multipart) or `/v1/images/generations`.
 */
export async function generateMetaMuseImage(
  params: MetaMuseImageParams,
): Promise<ExternalImageGenerationResult> {
  const apiKey = getMetaApiKey();
  if (!apiKey) {
    throw new Error(
      "Meta Muse Image is not configured. Add META_MUSE_TOKEN or META_API_KEY to use Meta Muse Image.",
    );
  }

  const model =
    typeof params.model === "string" && /^[a-z0-9._-]{3,80}$/i.test(params.model.trim())
      ? params.model.trim()
      : DEFAULT_META_MUSE_MODEL;
  const aspectRatio = String(params.aspectRatio || "16:9").trim();
  const validRefs = (params.referenceImages || []).filter((r) => Boolean(r?.base64)).slice(0, 10);
  const previousResponseId = sanitizePreviousResponseId(params.previousResponseId);
  const startedAt = Date.now();
  const costCtx = getCurrentApiCostContext();

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(new Error("Meta Muse Image request timed out")),
    DEFAULT_EXTERNAL_IMAGE_TIMEOUT_MS,
  );

  try {
    let extracted: { base64?: string; imageUrl?: string; responseId?: string } = {};
    let lastErrorText = "";

    if (model === "muse-image-2.0" || (model === "muse-image-1.0" && !previousResponseId)) {
      if (model === "muse-image-2.0" && previousResponseId) {
        throw new Error("Muse Image 2 does not support previous response IDs; provide the previous image as a reference instead.");
      }
      const size = ({
        "1:1": "1024x1024",
        "3:4": "960x1280",
        "2:3": "1024x1536",
        "9:16": "720x1280",
        "4:3": "1280x960",
        "3:2": "1536x1024",
        "16:9": "1280x720",
        "21:9": "1680x720",
      } as Record<string, string>)[aspectRatio] || "1280x720";
      const body: Record<string, unknown> = {
        model,
        prompt: [
          sanitizeVisualPrompt(params.prompt),
          ...validRefs.map((ref, index) =>
            model === "muse-image-2.0"
              ? `@Image${index + 1} is a ${ref.role} reference${ref.label ? ` for ${ref.label}` : ""}${ref.description ? `: ${ref.description}` : "."}`
              : `Reference image ${index + 1} is a ${ref.role} reference${ref.label ? ` for ${ref.label}` : ""}${ref.description ? `: ${ref.description}` : "."}`,
          ),
        ].join("\n"),
        size,
        output_format: "jpeg",
        n: 1,
      };
      if (model === "muse-image-1.0") {
        body.tool_enablement = {
          enable_web_search: false,
          enable_image_search: false,
          enable_shell: false,
        };
      }
      if (validRefs.length) {
        body.images = validRefs.map((ref) => ({
          image_url: `data:${ref.mimeType || "image/jpeg"};base64,${ref.base64}`,
        }));
      }
      const endpoint = validRefs.length ? "edits" : "generations";
      const resp = await fetch(`https://api.meta.ai/v1/images/${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const detail = await resp.text();
        throw new Error(`Meta Muse Image failed (HTTP ${resp.status}): ${detail.slice(0, 260)}`);
      }
      extracted = extractImageFromResponsesPayload(await resp.json());
    } else {
      // Primary path: Meta Model API Responses endpoint (natively supports multi-reference data URIs + turn chaining)
      const responsesBody: Record<string, any> = {
        model,
        input: buildResponsesMultimodalInput({
          prompt: params.prompt,
          referenceImages: validRefs,
          isIterativeRefinement: Boolean(previousResponseId),
          providerLabel: "Meta Muse Image",
        }),
        size: aspectRatio,
        output_format: "jpeg",
        n: 1,
      };
      if (previousResponseId) {
        responsesBody.previous_response_id = previousResponseId;
      }
      if (model === "muse-image-1.0") {
        responsesBody.tools = [{
          type: "image_generation",
          enable_web_search: false,
          enable_image_search: false,
          enable_shell: false,
        }];
      }

      const resp = await fetch("https://api.meta.ai/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(responsesBody),
        signal: controller.signal,
      });

      if (resp.ok) {
        const json = await resp.json();
        extracted = extractImageFromResponsesPayload(json);
      } else {
        lastErrorText = await resp.text().catch(() => `HTTP ${resp.status}`);
        // Fallback to OpenAI-compatible `/v1/images/edits` (when refs present) or `/v1/images/generations`
        if (!previousResponseId && (resp.status === 404 || resp.status === 405 || resp.status === 400)) {
          if (validRefs.length > 0) {
            const form = new FormData();
            form.append("model", model);
            form.append(
              "prompt",
              `${sanitizeVisualPrompt(params.prompt)}\nMaintain consistent art style, storyboard continuity, and character likeness from the attached reference images. Zero text or borders.`,
            );
            form.append("size", aspectRatio);
            form.append("n", "1");
            validRefs.forEach((ref, idx) => {
              const bytes = Buffer.from(ref.base64, "base64");
              const ext = ref.mimeType.includes("png") ? "png" : "jpg";
              form.append(
                "image[]",
                new Blob([bytes], { type: ref.mimeType || "image/jpeg" }),
                `ref_${idx}_${ref.role}.${ext}`,
              );
            });
            const editResp = await fetch("https://api.meta.ai/v1/images/edits", {
              method: "POST",
              headers: { Authorization: `Bearer ${apiKey}` },
              body: form,
              signal: controller.signal,
            });
            if (!editResp.ok) {
              const editErr = await editResp.text().catch(() => `HTTP ${editResp.status}`);
              throw new Error(
                `Meta Muse Image failed (HTTP ${editResp.status}): ${editErr.slice(0, 260)}`,
              );
            }
            extracted = extractImageFromResponsesPayload(await editResp.json());
          } else {
            const genResp = await fetch("https://api.meta.ai/v1/images/generations", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model,
                prompt: sanitizeVisualPrompt(params.prompt),
                size: aspectRatio,
                n: 1,
              }),
              signal: controller.signal,
            });
            if (!genResp.ok) {
              const genErr = await genResp.text().catch(() => `HTTP ${genResp.status}`);
              throw new Error(
                `Meta Muse Image failed (HTTP ${genResp.status}): ${genErr.slice(0, 260)}`,
              );
            }
            extracted = extractImageFromResponsesPayload(await genResp.json());
          }
        } else {
          throw new Error(
            `Meta Muse Image failed (HTTP ${resp.status}): ${lastErrorText.slice(0, 260)}`,
          );
        }
      }

    }

    let base64 = extracted.base64;
    let mimeType = "image/jpeg";
    if (!base64 && extracted.imageUrl) {
      const downloaded = await downloadAllowedImageAsBase64(
        extracted.imageUrl,
        controller.signal,
      );
      base64 = downloaded.base64;
      mimeType = downloaded.mimeType;
    }

    if (!base64) {
      throw new Error("Meta Muse Image returned no image data.");
    }

    recordApiCostEvent({
      provider: "meta",
      module: costCtx?.module || "Asset Generation",
      purpose: costCtx?.purpose || "Generate Stage Image (Meta Muse)",
      callType: "image",
      model,
      novelId: costCtx?.novelId,
      route: costCtx?.route || "/api/generate-image",
      userEmail: costCtx?.userEmail,
      imageCount: 1,
      durationMs: Date.now() - startedAt,
      status: "success",
    });

    return {
      base64,
      mimeType,
      provider: "meta",
      model,
      responseId: extracted.responseId,
      appliedReferencesCount: validRefs.length,
    };
  } catch (error: any) {
    recordApiCostEvent({
      provider: "meta",
      module: costCtx?.module || "Asset Generation",
      purpose: costCtx?.purpose || "Generate Stage Image (Meta Muse)",
      callType: "image",
      model,
      novelId: costCtx?.novelId,
      route: costCtx?.route || "/api/generate-image",
      userEmail: costCtx?.userEmail,
      imageCount: 0,
      durationMs: Date.now() - startedAt,
      status: "error",
      errorMessage: String(error?.message || error).slice(0, 240),
    });
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface OpenAiGptImageFlareParams {
  prompt: string;
  aspectRatio?: string;
  model?: string;
  quality?: "low" | "medium" | "high";
  referenceImages?: ResolvedGeminiReferenceImage[];
  previousResponseId?: string;
  logPrefix?: string;
}

/**
 * Generates or iteratively refines a stage image using OpenAI's Responses API
 * with the `gpt-image-2.5-flare` image generation tool. Supports complex
 * instruction following, multimodal reference grounding, and multi-turn
 * conversational refinement via `previous_response_id`.
 */
export async function generateOpenAiGptImageFlare(
  params: OpenAiGptImageFlareParams,
): Promise<ExternalImageGenerationResult> {
  const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error(
      "GPT Image 2.5 Flare is not configured. Add OPENAI_API_KEY in Settings > Secrets to use OpenAI GPT Image 2.5 Flare.",
    );
  }

  const toolModel =
    typeof params.model === "string" && /^[a-z0-9._-]{3,80}$/i.test(params.model.trim())
      ? params.model.trim()
      : DEFAULT_OPENAI_IMAGE_FLARE_MODEL;
  const coordinatorModel = String(
    process.env.OPENAI_RESPONSES_MODEL || DEFAULT_OPENAI_RESPONSES_MODEL,
  ).trim();
  const quality: "low" | "medium" | "high" =
    params.quality === "low" || params.quality === "medium" ? params.quality : "high";
  const size = mapAspectRatioToOpenAiSize(params.aspectRatio);
  const validRefs = (params.referenceImages || []).filter((r) => Boolean(r?.base64)).slice(0, 8);
  const previousResponseId = sanitizePreviousResponseId(params.previousResponseId);
  const startedAt = Date.now();
  const costCtx = getCurrentApiCostContext();

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(new Error("OpenAI GPT Image 2.5 Flare request timed out")),
    DEFAULT_EXTERNAL_IMAGE_TIMEOUT_MS,
  );

  try {
    const requestBody: Record<string, any> = {
      model: coordinatorModel,
      tools: [
        {
          type: "image_generation",
          model: toolModel,
          quality,
          size,
        },
      ],
      tool_choice: { type: "image_generation" },
      input: buildResponsesMultimodalInput({
        prompt: params.prompt,
        referenceImages: validRefs,
        isIterativeRefinement: Boolean(previousResponseId),
        providerLabel: "GPT Image 2.5 Flare",
      }),
    };

    if (previousResponseId) {
      requestBody.previous_response_id = previousResponseId;
    }

    const resp = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
      let detail = errText.slice(0, 280);
      try {
        const parsedErr = JSON.parse(errText);
        if (parsedErr?.error?.message) {
          detail = String(parsedErr.error.message).slice(0, 280);
        }
      } catch {
        // raw text fallback
      }
      throw new Error(`GPT Image 2.5 Flare failed (HTTP ${resp.status}): ${detail}`);
    }

    const json = await resp.json();
    const extracted = extractImageFromResponsesPayload(json);

    let base64 = extracted.base64;
    let mimeType = "image/png";
    if (!base64 && extracted.imageUrl) {
      const downloaded = await downloadAllowedImageAsBase64(
        extracted.imageUrl,
        controller.signal,
      );
      base64 = downloaded.base64;
      mimeType = downloaded.mimeType;
    }

    if (!base64) {
      throw new Error("GPT Image 2.5 Flare returned no generated image.");
    }

    const usage = json?.usage || {};
    recordApiCostEvent({
      provider: "openai",
      module: costCtx?.module || "Asset Generation",
      purpose: previousResponseId
        ? "Conversational Refine Stage Image (GPT Image 2.5 Flare)"
        : costCtx?.purpose || "Generate Stage Image (GPT Image 2.5 Flare)",
      callType: "image",
      model: toolModel,
      novelId: costCtx?.novelId,
      route: costCtx?.route || "/api/generate-image",
      userEmail: costCtx?.userEmail,
      inputTokens: Number(usage.input_tokens || 0),
      cachedInputTokens: Number(usage.input_tokens_details?.cached_tokens || 0),
      outputTokens: Number(usage.output_tokens || 0),
      imageCount: 1,
      durationMs: Date.now() - startedAt,
      status: "success",
    });

    return {
      base64,
      mimeType,
      provider: "openai",
      model: toolModel,
      responseId: extracted.responseId,
      appliedReferencesCount: validRefs.length,
    };
  } catch (error: any) {
    recordApiCostEvent({
      provider: "openai",
      module: costCtx?.module || "Asset Generation",
      purpose: costCtx?.purpose || "Generate Stage Image (GPT Image 2.5 Flare)",
      callType: "image",
      model: toolModel,
      novelId: costCtx?.novelId,
      route: costCtx?.route || "/api/generate-image",
      userEmail: costCtx?.userEmail,
      imageCount: 0,
      durationMs: Date.now() - startedAt,
      status: "error",
      errorMessage: String(error?.message || error).slice(0, 240),
    });
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
