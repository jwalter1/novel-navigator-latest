import sharp, { type OverlayOptions } from "sharp";
import { Background, GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import {
  NANO_BANANA_3_IMAGE_MODEL,
  type ResolvedGeminiReferenceImage,
} from "./geminiImageHelper.ts";

export type StageLayerKind = "background" | "foreground" | "object" | "text";

export interface ExtractedImagePart {
  base64: string;
  mimeType: string;
}

export interface DecomposedLayerPayload {
  id: string;
  kind: StageLayerKind;
  label: string;
  base64: string;
  mimeType: string;
}

export interface DecomposeLayersResult {
  layers: DecomposedLayerPayload[];
  model: string;
  notes?: string;
}

export interface EditSingleLayerResult {
  base64: string;
  mimeType: string;
  model: string;
  notes?: string;
}

/**
 * Extracts every non-thought inline image part from a Gemini generateContent
 * response in exact returned order (essential for Nano Banana 3 multi-layer outputs).
 */
export function extractAllGeminiImageParts(resp: any): {
  images: ExtractedImagePart[];
  notes?: string;
  finishReason?: string;
  blockReason?: string;
} {
  const candidates = Array.isArray(resp?.candidates) ? resp.candidates : [];
  const images: ExtractedImagePart[] = [];
  let notes = "";

  for (const cand of candidates) {
    const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of parts) {
      if (part?.thought) continue;
      if (part?.inlineData?.data && typeof part.inlineData.data === "string") {
        images.push({
          base64: part.inlineData.data,
          mimeType: part.inlineData.mimeType || "image/png",
        });
      } else if (typeof part?.text === "string" && part.text.trim()) {
        notes = `${notes} ${part.text.trim()}`.trim();
      }
    }
  }

  return {
    images,
    notes: notes.slice(0, 320) || undefined,
    finishReason: candidates[0]?.finishReason,
    blockReason: resp?.promptFeedback?.blockReason,
  };
}

/**
 * Assigns semantic layer roles (background, foreground, optional middle objects, text)
 * to the ordered raster image parts returned by Nano Banana 3 layer decomposition.
 */
export function assignSemanticLayerMetadata(
  images: ExtractedImagePart[],
  includeTextLayer: boolean,
): DecomposedLayerPayload[] {
  if (images.length === 0) return [];

  if (images.length === 1) {
    return [
      {
        id: "background",
        kind: "background",
        label: "Background (Inpainted)",
        base64: images[0].base64,
        mimeType: images[0].mimeType || "image/jpeg",
      },
    ];
  }

  if (images.length === 2) {
    return [
      {
        id: "background",
        kind: "background",
        label: "Background (Inpainted)",
        base64: images[0].base64,
        mimeType: images[0].mimeType || "image/jpeg",
      },
      {
        id: "foreground",
        kind: "foreground",
        label: "Foreground",
        base64: images[1].base64,
        mimeType: images[1].mimeType || "image/png",
      },
    ];
  }

  // 3 to 6 layers: Layer 0 = Background, Layer 1 = Foreground, middle = Objects, last = Text (when requested)
  return images.map((img, idx) => {
    if (idx === 0) {
      return {
        id: "background",
        kind: "background" as const,
        label: "Background (Inpainted)",
        base64: img.base64,
        mimeType: img.mimeType || "image/jpeg",
      };
    }
    if (idx === 1) {
      return {
        id: "foreground",
        kind: "foreground" as const,
        label: "Foreground",
        base64: img.base64,
        mimeType: img.mimeType || "image/png",
      };
    }
    if (includeTextLayer && idx === images.length - 1) {
      return {
        id: "text",
        kind: "text" as const,
        label: "Text Overlay",
        base64: img.base64,
        mimeType: img.mimeType || "image/png",
      };
    }
    const objIndex = idx - 1;
    return {
      id: `object_${objIndex}`,
      kind: "object" as const,
      label: `Foreground Detail ${objIndex}`,
      base64: img.base64,
      mimeType: img.mimeType || "image/png",
    };
  });
}

/**
 * Builds the Nano Banana 3 raster layer decomposition prompt requesting full-canvas
 * layers kept at exact original coordinates and scale.
 */
export function buildNanoBananaLayerDecompositionPrompt(options: {
  locationName?: string;
  visualPrompt?: string;
  includeTextLayer?: boolean;
}): string {
  const { locationName, visualPrompt, includeTextLayer = true } = options;
  const sceneContext = [
    locationName ? `Scene: ${locationName}.` : "",
    visualPrompt ? `Scene description: ${sanitizeVisualPrompt(visualPrompt).slice(0, 500)}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const layerSpec = includeTextLayer
    ? [
        "1. Layer 0 (Background): The complete, clean full-canvas background environment with all foreground characters, hero subjects, and text/graphics cleanly removed and seamlessly inpainted behind them.",
        "2. Layer 1 (Foreground): All primary foreground characters, focal subjects, and key foreground props isolated on a fully transparent RGBA background, kept at their exact original full-canvas coordinates, proportions, lighting, and scale.",
        "3. Layer 2 (Text & Graphic Overlay): Any text, lettering, signage, titles, banners, or graphic callouts isolated on a fully transparent RGBA background at their exact original full-canvas coordinates and scale. If the image contains no text, output a clean transparent RGBA layer at the same full-canvas dimensions.",
      ]
    : [
        "1. Layer 0 (Background): The complete, clean full-canvas background environment with all foreground characters and focal subjects cleanly removed and seamlessly inpainted behind them.",
        "2. Layer 1 (Foreground): All primary foreground characters, focal subjects, and key foreground props isolated on a fully transparent RGBA background, kept at their exact original full-canvas coordinates, proportions, lighting, and scale.",
      ];

  return [
    "Decompose the attached image into separate full-canvas raster layers so each layer can be modified independently in follow-up turns without degrading the rest of the image.",
    sceneContext,
    "Output the following full-canvas layers in this exact order, preserving exact original pixel alignment, camera perspective, and scale across every layer:",
    ...layerSpec,
    "CRITICAL ALIGNMENT RULES:",
    "- Every layer MUST have the exact same full-canvas framing and coordinates as the source image so stacking them in order reproduces the original image seamlessly.",
    "- Layer 0 must be a complete opaque background with occluded areas naturally inpainted.",
    "- Layers 1+ must use true alpha transparency outside their isolated elements with crisp, clean edges and no opaque backdrop fill.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Uses Nano Banana 3 (`gemini-nano-banana-3` on `v1beta` with `ThinkingLevel.HIGH`)
 * to split a flat stage image into separate editable Background, Foreground, and Text layers.
 * Note: omits `imageConfig.background` intentionally so Layer 0 remains an opaque inpainted
 * background while Layers 1..N are returned as transparent RGBA PNGs.
 */
export async function decomposeImageIntoLayersWithNanoBanana3(options: {
  gAIV1Beta: GoogleGenAI;
  sourceBase64: string;
  sourceMimeType?: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
  locationName?: string;
  visualPrompt?: string;
  includeTextLayer?: boolean;
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
}): Promise<DecomposeLayersResult> {
  const {
    gAIV1Beta,
    sourceBase64,
    sourceMimeType = "image/jpeg",
    aspectRatio = "16:9",
    imageSize = "1K",
    locationName,
    visualPrompt,
    includeTextLayer = true,
    runImageCall = (fn) => fn(),
  } = options;

  const prompt = buildNanoBananaLayerDecompositionPrompt({
    locationName,
    visualPrompt,
    includeTextLayer,
  });

  const response = await runImageCall(() =>
    gAIV1Beta.models.generateContent({
      model: NANO_BANANA_3_IMAGE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: sourceMimeType,
              data: sourceBase64,
            },
          },
          {
            text: prompt,
          },
        ],
      },
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.HIGH,
        },
        imageConfig: {
          aspectRatio: aspectRatio as any,
          imageSize,
        },
      },
    }),
  );

  const extracted = extractAllGeminiImageParts(response);
  if (extracted.images.length === 0) {
    const detail = [
      extracted.blockReason ? `blockReason=${extracted.blockReason}` : "",
      extracted.finishReason ? `finishReason=${extracted.finishReason}` : "",
      extracted.notes ? `note="${extracted.notes}"` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `Nano Banana 3 did not return any decomposed layers.${detail ? ` (${detail})` : ""}`,
    );
  }

  const layers = assignSemanticLayerMetadata(extracted.images, includeTextLayer);
  return {
    layers,
    model: NANO_BANANA_3_IMAGE_MODEL,
    notes: extracted.notes,
  };
}

/**
 * Builds multimodal parts for modifying ONLY a single isolated layer (background,
 * foreground, object, or text) in a follow-up turn while keeping sibling layers
 * untouched as read-only lighting/alignment context.
 */
export function buildSingleLayerEditParts(options: {
  layerKind: StageLayerKind;
  layerLabel: string;
  instruction: string;
  currentLayer?: { base64: string; mimeType: string };
  contextLayers?: Array<{ kind: StageLayerKind; label: string; base64: string; mimeType: string }>;
  referenceImages?: ResolvedGeminiReferenceImage[];
  scenePrompt?: string;
}): any[] {
  const {
    layerKind,
    layerLabel,
    instruction,
    currentLayer,
    contextLayers = [],
    referenceImages = [],
    scenePrompt,
  } = options;

  const sanitizedInstruction = sanitizeVisualPrompt(instruction);
  const parts: any[] = [];

  if (currentLayer?.base64) {
    parts.push({
      text: `TARGET LAYER TO MODIFY (${layerLabel} · role=${layerKind}): Modify ONLY this layer according to the follow-up instruction below. Preserve unaffected parts of this layer at their exact full-canvas coordinates and scale.`,
    });
    parts.push({
      inlineData: {
        mimeType: currentLayer.mimeType || (layerKind === "background" ? "image/jpeg" : "image/png"),
        data: currentLayer.base64,
      },
    });
  }

  for (const ctx of contextLayers) {
    if (!ctx?.base64) continue;
    parts.push({
      text: `LOCKED SIBLING LAYER CONTEXT (${ctx.label} · role=${ctx.kind}): READ-ONLY spatial, perspective, and lighting reference. This sibling layer is preserved untouched and will be composited separately — do NOT draw or duplicate elements from this sibling layer into your output.`,
    });
    parts.push({
      inlineData: {
        mimeType: ctx.mimeType || "image/png",
        data: ctx.base64,
      },
    });
  }

  const totalEditStyleRefs = referenceImages.filter((r) => r?.base64 && r.role !== "character").length;
  let editStyleIdx = 0;
  for (const ref of referenceImages) {
    if (!ref?.base64) continue;
    let prefix: string;
    if (ref.role === "character") {
      prefix = `CHARACTER LIKENESS REFERENCE (${ref.label}${ref.description ? ` — ${ref.description}` : ""})`;
    } else {
      editStyleIdx += 1;
      prefix =
        totalEditStyleRefs > 1
          ? `STYLE GUIDE REFERENCE ${editStyleIdx}/${totalEditStyleRefs} (${ref.label})`
          : `STYLE ANCHOR REFERENCE (${ref.label})`;
    }
    parts.push({
      text: `${prefix}: Maintain consistent visual identity and painterly style when updating the target layer.`,
    });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || "image/jpeg",
        data: ref.base64,
      },
    });
  }

  const outputRules =
    layerKind === "background"
      ? [
          "Return ONLY the updated opaque full-canvas BACKGROUND layer.",
          "Do NOT paint foreground characters, hero foreground subjects, or text overlays into this background layer — keep occluded areas cleanly painted so the untouched foreground and text layers composite seamlessly on top.",
          "Preserve overall camera angle, horizon line, and architectural registration unless explicitly instructed to change them.",
        ]
      : layerKind === "text"
        ? [
            "Return ONLY the updated TEXT / GRAPHIC OVERLAY layer on a 100% transparent RGBA background.",
            "Do NOT render any background scenery or foreground characters — ONLY crisp, legible typography, banners, or graphic elements positioned harmoniously relative to the locked context layers.",
            "Maintain exact full-canvas dimensions and alignment.",
          ]
        : [
            `Return ONLY the updated ${layerLabel.toUpperCase()} layer on a 100% transparent RGBA background.`,
            "Do NOT render any background scenery, walls, sky, or text — ONLY the isolated foreground subjects/props with clean alpha edges.",
            "Match lighting direction, perspective, and full-canvas coordinates so this layer composites seamlessly onto the untouched background layer.",
          ];

  const finalPrompt = [
    `FOLLOW-UP LAYER EDIT (${layerKind.toUpperCase()} LAYER ONLY):`,
    sanitizedInstruction,
    scenePrompt ? `Original scene context: ${sanitizeVisualPrompt(scenePrompt).slice(0, 400)}` : "",
    `STRICT ISOLATION RULES:\n- ${outputRules.join("\n- ")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  parts.push({ text: finalPrompt });
  return parts;
}

/**
 * Modifies a single isolated layer via Nano Banana 3 (`v1beta`, `ThinkingLevel.HIGH`):
 * - `background` uses `Background.OPAQUE`
 * - `foreground`, `object`, and `text` use `Background.TRANSPARENT` (RGBA PNG)
 */
export async function editSingleLayerWithNanoBanana3(options: {
  gAIV1Beta: GoogleGenAI;
  layerKind: StageLayerKind;
  layerLabel: string;
  instruction: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
  currentLayer?: { base64: string; mimeType: string };
  contextLayers?: Array<{ kind: StageLayerKind; label: string; base64: string; mimeType: string }>;
  referenceImages?: ResolvedGeminiReferenceImage[];
  scenePrompt?: string;
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
}): Promise<EditSingleLayerResult> {
  const {
    gAIV1Beta,
    layerKind,
    layerLabel,
    instruction,
    aspectRatio = "16:9",
    imageSize = "1K",
    currentLayer,
    contextLayers = [],
    referenceImages = [],
    scenePrompt,
    runImageCall = (fn) => fn(),
  } = options;

  const parts = buildSingleLayerEditParts({
    layerKind,
    layerLabel,
    instruction,
    currentLayer,
    contextLayers,
    referenceImages,
    scenePrompt,
  });

  const backgroundMode =
    layerKind === "background" ? Background.OPAQUE : Background.TRANSPARENT;

  const response = await runImageCall(() =>
    gAIV1Beta.models.generateContent({
      model: NANO_BANANA_3_IMAGE_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.HIGH,
        },
        imageConfig: {
          aspectRatio: aspectRatio as any,
          imageSize,
          background: backgroundMode,
        },
      },
    }),
  );

  const extracted = extractAllGeminiImageParts(response);
  const firstImage = extracted.images[0];
  if (!firstImage?.base64) {
    const detail = [
      extracted.blockReason ? `blockReason=${extracted.blockReason}` : "",
      extracted.finishReason ? `finishReason=${extracted.finishReason}` : "",
      extracted.notes ? `note="${extracted.notes}"` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `Nano Banana 3 did not return an updated ${layerKind} layer.${detail ? ` (${detail})` : ""}`,
    );
  }

  return {
    base64: firstImage.base64,
    mimeType:
      layerKind === "background"
        ? firstImage.mimeType || "image/jpeg"
        : firstImage.mimeType || "image/png",
    model: NANO_BANANA_3_IMAGE_MODEL,
    notes: extracted.notes,
  };
}

/**
 * Losslessly composites an ordered stack of visible full-canvas raster layers
 * (opaque background + transparent PNG foreground/object/text overlays) into a
 * single flat stage image in-memory via `sharp`, preserving untouched layers
 * with zero generative re-encoding drift and zero external CLI binary dependencies.
 */
export async function compositeLayerImages(
  layers: Array<{ base64: string; mimeType: string; visible: boolean }>,
): Promise<{ base64: string; mimeType: string }> {
  const visibleLayers = layers.filter(
    (l) => l && l.visible && typeof l.base64 === "string" && l.base64.trim().length > 0,
  );
  if (visibleLayers.length === 0) {
    throw new Error("At least one visible layer is required to composite a stage image.");
  }

  const layerBuffers = visibleLayers.map((layer) => Buffer.from(layer.base64, "base64"));

  let outBuf: Buffer;
  if (layerBuffers.length === 1) {
    outBuf = await sharp(layerBuffers[0])
      .flatten({ background: "#141210" })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
  } else {
    // Read exact base canvas dimensions so every overlay layer scales 1:1 onto the base canvas
    const baseMeta = await sharp(layerBuffers[0]).metadata();
    const baseWidth =
      typeof baseMeta.width === "number" && baseMeta.width > 0 ? baseMeta.width : undefined;
    const baseHeight =
      typeof baseMeta.height === "number" && baseMeta.height > 0 ? baseMeta.height : undefined;

    const overlayInputs: OverlayOptions[] = [];
    for (let i = 1; i < layerBuffers.length; i++) {
      let overlayBuf = layerBuffers[i];
      if (baseWidth && baseHeight) {
        const ovMeta = await sharp(overlayBuf).metadata();
        if (ovMeta.width !== baseWidth || ovMeta.height !== baseHeight) {
          overlayBuf = await sharp(overlayBuf)
            .resize(baseWidth, baseHeight, { fit: "fill" })
            .ensureAlpha()
            .png()
            .toBuffer();
        }
      }
      overlayInputs.push({ input: overlayBuf, gravity: "center" });
    }

    outBuf = await sharp(layerBuffers[0])
      .composite(overlayInputs)
      .flatten({ background: "#141210" })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
  }

  return {
    base64: outBuf.toString("base64"),
    mimeType: "image/jpeg",
  };
}

/**
 * Generates a locked opaque Layer 0 base environment set using Nano Banana 3 (`v1beta`,
 * `ThinkingLevel.HIGH`, `Background.OPAQUE`), grounded with cover style & prior scene
 * references so subsequent progressive transparent layers composite cleanly on top.
 */
export async function generateProgressiveBaseLayerWithNanoBanana3(options: {
  gAIV1Beta: GoogleGenAI;
  prompt: string;
  locationName?: string;
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K";
  referenceImages?: ResolvedGeminiReferenceImage[];
  runImageCall?: <T>(fn: () => Promise<T>) => Promise<T>;
}): Promise<EditSingleLayerResult> {
  const {
    gAIV1Beta,
    prompt,
    locationName,
    aspectRatio = "16:9",
    imageSize = "1K",
    referenceImages = [],
    runImageCall = (fn) => fn(),
  } = options;

  const parts: any[] = [];
  const totalBaseStyleRefs = referenceImages.filter(
    (r) => r?.base64 && r.role !== "continuity",
  ).length;
  let baseStyleIdx = 0;
  for (const ref of referenceImages) {
    if (!ref?.base64) continue;
    let prefix: string;
    if (ref.role === "continuity") {
      prefix = `PRIOR SCENE CONTINUITY REFERENCE (${ref.label}): Maintain cohesive world palette, brushwork, and architectural period across cuts.`;
    } else {
      baseStyleIdx += 1;
      const styleTitle =
        totalBaseStyleRefs > 1
          ? `BOOK STYLE GUIDE REFERENCE ${baseStyleIdx}/${totalBaseStyleRefs} (${ref.label})`
          : `BOOK STYLE ANCHOR REFERENCE (${ref.label})`;
      prefix = `${styleTitle}: Match this painterly brushwork, color grading, lighting mood, and illustration medium without copying unrelated layouts.`;
    }
    parts.push({ text: prefix });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType || "image/jpeg",
        data: ref.base64,
      },
    });
  }

  const sanitizedPrompt = sanitizeVisualPrompt(prompt);
  const fullPrompt = [
    `ESTABLISH LOCKED LAYER 0 BASE SET${locationName ? ` (${sanitizeVisualPrompt(locationName)})` : ""}:`,
    sanitizedPrompt,
    "PROGRESSIVE STAGE SET RULES:",
    ...(totalBaseStyleRefs > 1
      ? [
          `- Synthesize the unified illustration style, brushwork, palette, and lighting atmosphere across all ${totalBaseStyleRefs} style guide reference images.`,
        ]
      : []),
    "- Render a complete, opaque 16:9 widescreen empty environment set designed to host future transparent foreground character, prop, and text layers.",
    "- Keep foreground clear of characters or text overlays, with stable perspective, rich environmental storytelling, and calm lower-quarter breathing room for stage dialogue.",
  ].join("\n\n");

  parts.push({ text: fullPrompt });

  const response = await runImageCall(() =>
    gAIV1Beta.models.generateContent({
      model: NANO_BANANA_3_IMAGE_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.HIGH,
        },
        imageConfig: {
          aspectRatio: aspectRatio as any,
          imageSize,
          background: Background.OPAQUE,
        },
      },
    }),
  );

  const extracted = extractAllGeminiImageParts(response);
  const firstImage = extracted.images[0];
  if (!firstImage?.base64) {
    const detail = [
      extracted.blockReason ? `blockReason=${extracted.blockReason}` : "",
      extracted.finishReason ? `finishReason=${extracted.finishReason}` : "",
      extracted.notes ? `note="${extracted.notes}"` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `Nano Banana 3 did not return a Layer 0 base set.${detail ? ` (${detail})` : ""}`,
    );
  }

  return {
    base64: firstImage.base64,
    mimeType: firstImage.mimeType || "image/jpeg",
    model: NANO_BANANA_3_IMAGE_MODEL,
    notes: extracted.notes,
  };
}

export interface DirectorQaReviewResult {
  passed: boolean;
  critique: string;
  fixLayerId?: string;
  fixLayerKind?: StageLayerKind;
  fixInstruction?: string;
}

const DIRECTOR_QA_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    passed: {
      type: Type.BOOLEAN,
      description:
        "True if the composited stage frame faithfully depicts the story beat with clean layer alignment, coherent lighting, and no obvious defects. False ONLY if a clear visual error, missing focal prop/character, broken alignment, or lighting mismatch warrants a targeted single-layer fix.",
    },
    critique: {
      type: Type.STRING,
      description:
        "Concise 1-sentence art director review note explaining why the frame passed or what single-layer issue needs correction.",
    },
    fixLayerId: {
      type: Type.STRING,
      description:
        "When passed is false, the EXACT layer id from the Active Layers list to modify without touching other layers. Empty string when passed is true.",
    },
    fixLayerKind: {
      type: Type.STRING,
      description:
        'When passed is false, one of "background", "foreground", "object", or "text" matching fixLayerId. Empty string when passed is true.',
    },
    fixInstruction: {
      type: Type.STRING,
      description:
        "When passed is false, a concrete 1-2 sentence surgical edit instruction for ONLY fixLayerId so Nano Banana 3 can repair it while leaving sibling layers untouched. Empty string when passed is true.",
    },
  },
  required: ["passed", "critique"],
};

/**
 * Multimodal Gemini Director Visual QA pass (`gemini-4-hydrogen`): inspects a composited
 * stage image against the intended story beat and active layer stack, returning either
 * approval (`passed: true`) or a surgical single-layer repair instruction.
 */
export async function reviewCompositeWithGeminiDirector(options: {
  gAI: GoogleGenAI;
  compositeBase64: string;
  compositeMimeType?: string;
  locationName: string;
  plotPoint?: string;
  focalVisuals?: string;
  scenePrompt?: string;
  activeLayers: Array<{ id: string; kind: StageLayerKind; label: string; visible?: boolean }>;
  withGeminiRetry?: <T>(fn: () => Promise<T>) => Promise<T>;
}): Promise<DirectorQaReviewResult> {
  const {
    gAI,
    compositeBase64,
    compositeMimeType = "image/jpeg",
    locationName,
    plotPoint,
    focalVisuals,
    scenePrompt,
    activeLayers,
    withGeminiRetry = (fn) => fn(),
  } = options;

  const visibleLayers = activeLayers.filter((l) => l.visible !== false);
  const layersDesc = visibleLayers
    .map((l) => `- id="${l.id}" (kind=${l.kind}, label="${l.label}")`)
    .join("\n");

  const prompt = [
    `You are the multimodal Visual QA Art Director inspecting a freshly composited 16:9 stage storyboard frame for "${sanitizeVisualPrompt(locationName)}".`,
    plotPoint ? `Expected Plot Point: ${sanitizeVisualPrompt(plotPoint)}` : "",
    focalVisuals ? `Expected Focal Visuals: ${sanitizeVisualPrompt(focalVisuals)}` : "",
    scenePrompt ? `Intended Direction: ${sanitizeVisualPrompt(scenePrompt).slice(0, 500)}` : "",
    `ACTIVE COMPOSITED LAYERS:\n${layersDesc || '- id="background" (kind=background, label="Background")'}`,
    "REVIEW CRITERIA:",
    "- Approve (passed=true) if the image cleanly and evocatively represents the story beat with natural lighting integration and no distracting artifacts.",
    "- Only reject (passed=false) for genuine storytelling or visual integration problems: missing crucial focal prop/character, floating/misaligned overlay edge, wrong indoor/outdoor reality, garbled text on a text layer, or jarring lighting clash.",
    "- When rejecting, pick the SINGLE best layer id from ACTIVE COMPOSITED LAYERS to fix and write a crisp surgical fixInstruction so all other layers remain untouched.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const response = await withGeminiRetry(() =>
    gAI.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: compositeMimeType,
              data: compositeBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: DIRECTOR_QA_RESPONSE_SCHEMA,
      },
    }),
  );

  const rawText = String(response.text || "").trim();
  const parsed = JSON.parse(rawText) as Record<string, any>;
  const passed = Boolean(parsed?.passed);
  const critique = String(parsed?.critique || (passed ? "Frame approved." : "Single-layer refinement recommended."))
    .trim()
    .slice(0, 260);

  if (passed) {
    return { passed: true, critique };
  }

  const reqLayerId = String(parsed?.fixLayerId || "").trim();
  const matchedLayer =
    visibleLayers.find((l) => l.id === reqLayerId) ||
    visibleLayers[visibleLayers.length - 1] ||
    activeLayers[0];
  const fixInstruction = String(parsed?.fixInstruction || "").trim().slice(0, 600);

  if (!matchedLayer || !fixInstruction) {
    return { passed: true, critique };
  }

  return {
    passed: false,
    critique,
    fixLayerId: matchedLayer.id,
    fixLayerKind: matchedLayer.kind,
    fixInstruction,
  };
}

