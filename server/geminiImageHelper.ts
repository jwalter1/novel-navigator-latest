import { GoogleGenAI } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";

export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
export const NANO_BANANA_2_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
export const NANO_BANANA_PRO_IMAGE_MODEL = "gemini-3-pro-image";
export const NANO_BANANA_3_IMAGE_MODEL = "gemini-nano-banana-3";
export const GEMINI_PROMPT_REWRITE_MODEL = "gemini-4-hydrogen";

export type ResolvedReferenceImageRole = "style" | "continuity" | "character";

export interface ResolvedGeminiReferenceImage {
  role: ResolvedReferenceImageRole;
  label: string;
  description?: string;
  base64: string;
  mimeType: string;
}

export interface GeminiImageExtractResult {
  base64?: string;
  mimeType?: string;
  finishReason?: string;
  blockReason?: string;
  refusalText?: string;
}

export interface GeminiImageGenerationResult {
  base64: string;
  mimeType: string;
  usedPrompt: string;
  attempt: "primary" | "rewritten" | "fallback";
  appliedReferencesCount: number;
}

export interface GenerateGeminiImageWithFallbackOptions {
  gAI: GoogleGenAI;
  prompt: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
  model?: string;
  referenceImages?: ResolvedGeminiReferenceImage[];
  logPrefix?: string;
  skipPromptSanitizer?: boolean;
  buildRewritePrompt: (sanitizedPrompt: string) => string;
  buildFinalFallbackPrompt: (sanitizedPrompt: string) => string;
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
  runRewriteCall?: <T>(fn: () => Promise<T>) => Promise<T>;
  onImageSuccess?: (result: { base64: string; mimeType: string }) => void;
}

export interface GenerateGeminiImageSingleAttemptOptions {
  gAI: GoogleGenAI;
  prompt: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
  model?: string;
  referenceImages?: ResolvedGeminiReferenceImage[];
  skipPromptSanitizer?: boolean;
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
  onImageSuccess?: (result: { base64: string; mimeType: string }) => void;
}

/**
 * Normalizes requested image model aliases to active Gemini image models.
 */
export function resolveGeminiImageModel(requestedModel?: string): string {
  const trimmed = typeof requestedModel === "string" ? requestedModel.trim() : "";
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    lower === "gemini-2.5-flash-image" ||
    lower === "nano-banana" ||
    lower === "nano-banana-lite" ||
    lower === "nano-banana-2" ||
    lower === "nano-banana-2-lite" ||
    lower === "gemini-nano-banana-2"
  ) {
    return NANO_BANANA_2_IMAGE_MODEL;
  }
  if (lower === "nano-banana-pro" || lower === "gemini-nano-banana-pro") {
    return NANO_BANANA_PRO_IMAGE_MODEL;
  }
  if (lower === "nano-banana-3" || lower === "gemini-nano-banana-3") {
    return NANO_BANANA_3_IMAGE_MODEL;
  }
  return trimmed;
}

/**
 * Extracts base64 image data from a Gemini generateContent response while
 * skipping internal thought parts and capturing refusal/finish diagnostics.
 */
export function extractGeminiImageResult(resp: any): GeminiImageExtractResult {
  const candidates = Array.isArray(resp?.candidates) ? resp.candidates : [];
  let refusalText = "";

  for (const cand of candidates) {
    const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of parts) {
      if (part?.thought) continue;
      if (part?.inlineData?.data) {
        return {
          base64: part.inlineData.data,
          mimeType: part.inlineData.mimeType || "image/jpeg",
        };
      }
      if (typeof part?.text === "string" && part.text.trim()) {
        refusalText = `${refusalText} ${part.text.trim()}`.trim();
      }
    }
  }

  return {
    finishReason: candidates[0]?.finishReason,
    blockReason: resp?.promptFeedback?.blockReason,
    refusalText: refusalText.slice(0, 240) || undefined,
  };
}

/**
 * Builds multimodal `contents.parts` pairing labeled style, continuity, and
 * character likeness reference images with the target scene prompt.
 */
export function buildGeminiImageContentParts(
  sanitizedPrompt: string,
  referenceImages: ResolvedGeminiReferenceImage[] = [],
): any[] {
  const validRefs = referenceImages.filter(
    (ref) => ref && typeof ref.base64 === "string" && ref.base64.trim().length > 0,
  );
  if (validRefs.length === 0) {
    return [{ text: sanitizedPrompt }];
  }

  const parts: any[] = [];
  const styleRefs = validRefs.filter((r) => r.role === "style");
  const continuityRefs = validRefs.filter((r) => r.role === "continuity");
  const characterRefs = validRefs.filter((r) => r.role === "character");

  styleRefs.forEach((ref, idx) => {
    const header =
      styleRefs.length > 1
        ? `STYLE GUIDE REFERENCE ${idx + 1}/${styleRefs.length} (${ref.label})`
        : `STYLE ANCHOR REFERENCE (${ref.label})`;
    parts.push({
      text: `${header}: Match the painting medium, brushwork, color palette, tonal atmosphere, and artistic illustration style of this reference image. Do NOT copy its exact composition or characters.`,
    });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || "image/jpeg",
        data: ref.base64,
      },
    });
  });

  for (const ref of continuityRefs) {
    parts.push({
      text: `SCENE CONTINUITY REFERENCE (${ref.label}): Maintain visual continuity in architectural style, environmental texture, and painterly rendering with this preceding stage image while depicting the new scene/beat below.`,
    });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || "image/jpeg",
        data: ref.base64,
      },
    });
  }

  for (const ref of characterRefs) {
    const descSuffix = ref.description ? ` — ${ref.description}` : "";
    parts.push({
      text: `CHARACTER LIKENESS REFERENCE (${ref.label}${descSuffix}): When this character appears in the scene below, faithfully preserve their facial features, age, hair, build, and period clothing from this portrait while adapting their pose, expression, and lighting naturally into the action.`,
    });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || "image/jpeg",
        data: ref.base64,
      },
    });
  }

  const groundingRules: string[] = [];
  if (styleRefs.length > 1) {
    groundingRules.push(
      `Synthesize a unified artistic medium, brushwork, color palette, and atmospheric lighting guide across all ${styleRefs.length} style guide reference images.`,
    );
  }
  if (styleRefs.length > 0 || continuityRefs.length > 0) {
    groundingRules.push(
      "Keep the artistic medium, brushwork, and color grading seamlessly unified with the style/continuity reference image(s).",
    );
  }
  if (characterRefs.length > 0) {
    groundingRules.push(
      `Maintain consistent likeness and attire for the referenced character(s): ${characterRefs.map((c) => c.label).join(", ")}.`,
    );
  } else {
    groundingRules.push(
      "Do not copy stray foreground figures from reference images; follow the scene prompt's framing strictly.",
    );
  }

  parts.push({
    text: `GENERATE NEW FULL-BLEED 16:9 STAGE IMAGE:\n${sanitizedPrompt}\n\nVISUAL GROUNDING INSTRUCTIONS:\n- ${groundingRules.join("\n- ")}\n- Zero text, zero typography, zero borders, zero watermarks.`,
  });

  return parts;
}

/**
 * Performs a single Gemini image generation request and extracts the resulting
 * image payload (or diagnostics if none was returned).
 */
export async function generateGeminiImageSingleAttempt(
  options: GenerateGeminiImageSingleAttemptOptions,
): Promise<GeminiImageExtractResult> {
  const {
    gAI,
    prompt,
    aspectRatio = "16:9",
    imageSize,
    model,
    referenceImages = [],
    skipPromptSanitizer = false,
    runImageCall = (fn) => fn(),
    onImageSuccess,
  } = options;

  const modelToUse = resolveGeminiImageModel(model);
  const sanitizedPrompt = skipPromptSanitizer ? prompt : sanitizeVisualPrompt(prompt);
  const parts = buildGeminiImageContentParts(sanitizedPrompt, referenceImages);
  const isHighResSeries =
    modelToUse === NANO_BANANA_3_IMAGE_MODEL || modelToUse === "gemini-3-pro-image";

  const config: Record<string, any> = isHighResSeries
    ? {
        imageConfig: {
          aspectRatio: aspectRatio as any,
          imageSize: imageSize || "1K",
        },
      }
    : {
        responseModalities: ["IMAGE"],
        imageConfig: {
          aspectRatio: aspectRatio as any,
        },
      };

  const response = await runImageCall(() =>
    gAI.models.generateContent({
      model: modelToUse,
      contents: {
        parts,
      },
      config,
    }),
  );

  const extracted = extractGeminiImageResult(response);
  if (extracted.base64) {
    onImageSuccess?.({
      base64: extracted.base64,
      mimeType: extracted.mimeType || "image/jpeg",
    });
  }
  return extracted;
}

/**
 * Generates an image via Gemini with automatic 2-tier safety/trademark fallback:
 * 1) Primary sanitized prompt (with any style/continuity/character reference images).
 * 2) If no image is returned, rewrites into an original fine-art visual description via `gemini-4-hydrogen`
 *    (keeping style references on retry if safe, or dropping references if blocked).
 * 3) If still empty, retries text-only with a guaranteed-safe caller-supplied fallback prompt.
 */
export async function generateGeminiImageWithFallback(
  options: GenerateGeminiImageWithFallbackOptions,
): Promise<GeminiImageGenerationResult> {
  const {
    gAI,
    prompt: rawPrompt,
    aspectRatio = "16:9",
    imageSize,
    model,
    referenceImages = [],
    logPrefix = "[Gemini Image]",
    skipPromptSanitizer = false,
    buildRewritePrompt,
    buildFinalFallbackPrompt,
    runImageCall = (fn) => fn(),
    runRewriteCall = (fn) => fn(),
    onImageSuccess,
  } = options;

  const sanitizedPrompt = skipPromptSanitizer ? rawPrompt : sanitizeVisualPrompt(rawPrompt);
  const modelToUse = resolveGeminiImageModel(model);
  const validRefs = referenceImages.filter((r) => Boolean(r?.base64));

  let usedPrompt = sanitizedPrompt;
  let attempt: "primary" | "rewritten" | "fallback" = "primary";
  let appliedReferencesCount = validRefs.length;

  let result = await generateGeminiImageSingleAttempt({
    gAI,
    prompt: sanitizedPrompt,
    aspectRatio,
    imageSize,
    model: modelToUse,
    referenceImages: validRefs,
    skipPromptSanitizer,
    runImageCall,
    onImageSuccess,
  });

  // Fallback 1: Safe visual rewrite without proper nouns, titles, or sensitive terms
  if (!result.base64) {
    console.warn(
      `${logPrefix} Primary attempt returned no image (finishReason=${result.finishReason || "none"}, blockReason=${result.blockReason || "none"}, refs=${validRefs.length}). Retrying with safe visual rewrite...`,
    );
    try {
      const rewriteResp = await runRewriteCall(() =>
        gAI.models.generateContent({
          model: GEMINI_PROMPT_REWRITE_MODEL,
          contents: buildRewritePrompt(sanitizedPrompt),
        }),
      );
      const rawRewritten = String(rewriteResp.text || "").trim();
      const rewritten = skipPromptSanitizer ? rawRewritten : sanitizeVisualPrompt(rawRewritten);
      if (rewritten.length >= 20) {
        usedPrompt = rewritten;
        attempt = "rewritten";
        // Keep only style anchor on rewrite if original had many refs, or drop if safety-blocked
        const retryRefs =
          result.blockReason || /SAFETY|IMAGE_SAFETY/i.test(String(result.finishReason || ""))
            ? []
            : validRefs.filter((r) => r.role === "style").slice(0, 1);
        appliedReferencesCount = retryRefs.length;
        console.log(
          `${logPrefix} Retrying with rewritten visual prompt (refs=${retryRefs.length}): "${rewritten.slice(0, 180)}${rewritten.length > 180 ? "..." : ""}"`,
        );
        result = await generateGeminiImageSingleAttempt({
          gAI,
          prompt: rewritten,
          aspectRatio,
          imageSize,
          model: modelToUse,
          referenceImages: retryRefs,
          skipPromptSanitizer,
          runImageCall,
          onImageSuccess,
        });
      }
    } catch (rewriteErr: any) {
      console.warn(
        `${logPrefix} Safe prompt rewrite failed:`,
        rewriteErr?.message || rewriteErr,
      );
    }
  }

  // Fallback 2: Guaranteed-safe generic fine-art fallback matching framing (text-only)
  if (!result.base64) {
    const rawFallback = buildFinalFallbackPrompt(sanitizedPrompt);
    const fallbackPrompt = skipPromptSanitizer ? rawFallback : sanitizeVisualPrompt(rawFallback);
    usedPrompt = fallbackPrompt;
    attempt = "fallback";
    appliedReferencesCount = 0;
    console.warn(
      `${logPrefix} Second attempt returned no image (finishReason=${result.finishReason || "none"}). Trying safe literary fallback...`,
    );
    result = await generateGeminiImageSingleAttempt({
      gAI,
      prompt: fallbackPrompt,
      aspectRatio,
      imageSize,
      model: modelToUse,
      referenceImages: [],
      skipPromptSanitizer,
      runImageCall,
      onImageSuccess,
    });
  }

  if (!result.base64) {
    const detail = [
      result.blockReason ? `blockReason=${result.blockReason}` : "",
      result.finishReason ? `finishReason=${result.finishReason}` : "",
      result.refusalText ? `note="${result.refusalText}"` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `No image data returned from Gemini image model.${detail ? ` (${detail})` : ""}`,
    );
  }

  return {
    base64: result.base64,
    mimeType: result.mimeType || "image/jpeg",
    usedPrompt,
    attempt,
    appliedReferencesCount,
  };
}
