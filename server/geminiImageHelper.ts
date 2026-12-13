import type { GoogleGenAI } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";

export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
export const GEMINI_PROMPT_REWRITE_MODEL = "gemini-4-hydrogen";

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
}

export interface GenerateGeminiImageWithFallbackOptions {
  gAI: GoogleGenAI;
  prompt: string;
  aspectRatio?: string;
  model?: string;
  logPrefix?: string;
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
  model?: string;
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
  onImageSuccess?: (result: { base64: string; mimeType: string }) => void;
}

/**
 * Normalizes requested image model aliases to the active Gemini image model.
 */
export function resolveGeminiImageModel(requestedModel?: string): string {
  const trimmed = typeof requestedModel === "string" ? requestedModel.trim() : "";
  if (!trimmed || trimmed === "gemini-2.5-flash-image") {
    return DEFAULT_GEMINI_IMAGE_MODEL;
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
 * Performs a single Gemini image generation request with `responseModalities: ["IMAGE"]`
 * and extracts the resulting image payload (or diagnostics if none was returned).
 */
export async function generateGeminiImageSingleAttempt(
  options: GenerateGeminiImageSingleAttemptOptions,
): Promise<GeminiImageExtractResult> {
  const {
    gAI,
    prompt,
    aspectRatio = "16:9",
    model,
    runImageCall = (fn) => fn(),
    onImageSuccess,
  } = options;

  const modelToUse = resolveGeminiImageModel(model);
  const sanitizedPrompt = sanitizeVisualPrompt(prompt);

  const response = await runImageCall(() =>
    gAI.models.generateContent({
      model: modelToUse,
      contents: {
        parts: [{ text: sanitizedPrompt }],
      },
      config: {
        responseModalities: ["IMAGE"],
        imageConfig: {
          aspectRatio: aspectRatio as any,
        },
      },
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
 * 1) Primary sanitized prompt.
 * 2) If no image is returned (e.g., trademarked titles/character names or sensitive phrasing),
 *    rewrites into an original fine-art visual description via `gemini-4-hydrogen`.
 * 3) If still empty, retries with a guaranteed-safe caller-supplied fallback prompt.
 */
export async function generateGeminiImageWithFallback(
  options: GenerateGeminiImageWithFallbackOptions,
): Promise<GeminiImageGenerationResult> {
  const {
    gAI,
    prompt: rawPrompt,
    aspectRatio = "16:9",
    model,
    logPrefix = "[Gemini Image]",
    buildRewritePrompt,
    buildFinalFallbackPrompt,
    runImageCall = (fn) => fn(),
    runRewriteCall = (fn) => fn(),
    onImageSuccess,
  } = options;

  const sanitizedPrompt = sanitizeVisualPrompt(rawPrompt);
  const modelToUse = resolveGeminiImageModel(model);

  let usedPrompt = sanitizedPrompt;
  let attempt: "primary" | "rewritten" | "fallback" = "primary";

  let result = await generateGeminiImageSingleAttempt({
    gAI,
    prompt: sanitizedPrompt,
    aspectRatio,
    model: modelToUse,
    runImageCall,
    onImageSuccess,
  });

  // Fallback 1: Safe visual rewrite without proper nouns, titles, or sensitive terms
  if (!result.base64) {
    console.warn(
      `${logPrefix} Primary attempt returned no image (finishReason=${result.finishReason || "none"}, blockReason=${result.blockReason || "none"}). Retrying with safe visual rewrite...`,
    );
    try {
      const rewriteResp = await runRewriteCall(() =>
        gAI.models.generateContent({
          model: GEMINI_PROMPT_REWRITE_MODEL,
          contents: buildRewritePrompt(sanitizedPrompt),
        }),
      );
      const rewritten = sanitizeVisualPrompt(String(rewriteResp.text || "").trim());
      if (rewritten.length >= 20) {
        usedPrompt = rewritten;
        attempt = "rewritten";
        console.log(
          `${logPrefix} Retrying with rewritten visual prompt: "${rewritten.slice(0, 180)}${rewritten.length > 180 ? "..." : ""}"`,
        );
        result = await generateGeminiImageSingleAttempt({
          gAI,
          prompt: rewritten,
          aspectRatio,
          model: modelToUse,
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

  // Fallback 2: Guaranteed-safe generic fine-art fallback matching framing
  if (!result.base64) {
    const fallbackPrompt = sanitizeVisualPrompt(
      buildFinalFallbackPrompt(sanitizedPrompt),
    );
    usedPrompt = fallbackPrompt;
    attempt = "fallback";
    console.warn(
      `${logPrefix} Second attempt returned no image (finishReason=${result.finishReason || "none"}). Trying safe literary fallback...`,
    );
    result = await generateGeminiImageSingleAttempt({
      gAI,
      prompt: fallbackPrompt,
      aspectRatio,
      model: modelToUse,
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
  };
}
