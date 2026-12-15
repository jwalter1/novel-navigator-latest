import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";

export type BackgroundPacingMode = "focused" | "balanced" | "cinematic" | "per_page";

export type BackgroundVisualKind = "environment" | "action_illustration";

export type ProgressiveLayerAction =
  | "establish_base"
  | "add_layer"
  | "replace_layer"
  | "remove_layer"
  | "reuse_stack";

export type ProgressiveLayerKind = "background" | "foreground" | "object" | "text";

export type BackgroundTransitionChangeType =
  | "opening"
  | "location"
  | "action_shift"
  | "time_or_weather"
  | "return_to_location"
  | "hold";

export type BackgroundTransitionDecision = "new" | "reuse" | "hold";

export interface StoryPageInput {
  index: number; // Sequential 0-based index within the analyzed chapter/batch
  chapterIndex: number;
  sceneIndex: number;
  pageIndex: number;
  sceneId: string;
  sceneTitle: string;
  backgroundDescription?: string;
  speaker?: string;
  text: string;
  isIntroScene?: boolean;
}

export interface CharacterVisualGuide {
  id: string;
  name: string;
  description: string;
}

export interface ActiveLayerSummary {
  id: string;
  kind: ProgressiveLayerKind;
  label: string;
}

export interface KnownLocationState {
  settingKey: string;
  locationName: string;
  visualKind?: BackgroundVisualKind;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  visualSummary: string;
  anchorPageKey?: string;
  /** True when this location already has a rendered stage image on S3 eligible for zero-cost recycling. */
  preGenerated?: boolean;
  /** True when this pre-generated location already has a saved Nano Banana 3 Layer 0 / layer stack. */
  hasLayers?: boolean;
}

export interface ActiveVisualState {
  settingKey: string;
  locationName: string;
  visualKind?: BackgroundVisualKind;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  visualSummary: string;
  anchorPageKey?: string;
  activeLayers?: ActiveLayerSummary[];
}

export interface AnalyzedPageDecision {
  index: number;
  decision: BackgroundTransitionDecision;
  changeType: BackgroundTransitionChangeType;
  visualKind: BackgroundVisualKind;
  settingKey: string;
  locationName: string;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  /** Concise 1-sentence summary of the specific plot point / narrative moment represented by this beat. */
  plotPoint?: string;
  /** Comma-separated story-specific visual props, staging cues, or action focal elements grounded in the prose. */
  focalVisuals?: string;
  reason: string;
  /** Only populated when `decision === "new"`. */
  visualPrompt?: string;
  /** Populated when `decision === "reuse"`, pointing to an earlier `settingKey`. */
  reuseSettingKey?: string;
  /** Progressive Nano Banana 3 storyboard action (when progressiveLayering is enabled). */
  layerAction?: ProgressiveLayerAction;
  /** Target layer role for progressive add/replace/remove actions. */
  layerKind?: ProgressiveLayerKind;
  /** Canonical layer slot identifier within the active setting stack (e.g. "foreground", "object_letter"). */
  layerId?: string;
  /** Human-friendly label for the progressive layer. */
  layerLabel?: string;
  /** Isolated layer generation prompt for add_layer / replace_layer (describes ONLY the transparent element). */
  layerPrompt?: string;
  /** Locked Layer 0 base settingKey that a progressive layer builds upon. */
  baseSettingKey?: string;
}

export interface AnalyzeChapterBackgroundTransitionsParams {
  gAI: GoogleGenAI;
  novelTitle: string;
  author?: string;
  chapterTitle?: string;
  stylePrompt?: string;
  pacing?: BackgroundPacingMode;
  allowLocationReuse?: boolean;
  illustrateActionScenes?: boolean;
  progressiveLayering?: boolean;
  recyclePreGeneratedAssets?: boolean;
  rewindDirection?: string;
  characterVisualGuides?: CharacterVisualGuide[];
  pages: StoryPageInput[];
  initialActiveState?: ActiveVisualState | null;
  knownLocations?: KnownLocationState[];
  withGeminiRetry: <T>(op: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  signal?: AbortSignal;
  /** Maximum milliseconds to wait for a single Gemini chunk call before falling back cleanly. */
  chunkTimeoutMs?: number;
}

export interface AnalyzeChapterBackgroundTransitionsResult {
  decisions: AnalyzedPageDecision[];
  finalActiveState: ActiveVisualState | null;
  knownLocations: KnownLocationState[];
  usedFallbackHeuristic: boolean;
}

const CHUNK_SIZE = 32;
const PER_PAGE_CHUNK_SIZE = 12;
const DEFAULT_CHUNK_TIMEOUT_MS = 45_000;

function createAbortError(message = "Storyboard analysis aborted"): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Gemini storyboard chunk timed out after ${Math.round(timeoutMs / 1000)}s`);
  err.name = "TimeoutError";
  return err;
}

async function runWithTimeoutAndAbort<T>(
  op: () => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;

  const racePromises: Promise<T>[] = [op()];

  if (timeoutMs > 0) {
    racePromises.push(
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(createTimeoutError(timeoutMs)), timeoutMs);
      }),
    );
  }

  if (signal) {
    racePromises.push(
      new Promise<T>((_, reject) => {
        onAbort = () => reject(createAbortError());
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    );
  }

  try {
    return await Promise.race(racePromises);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

const PACING_GUIDANCE: Record<BackgroundPacingMode, string> = {
  focused:
    "CONSERVATIVE PACING (Focused — Major Settings Only): Prefer HOLDING the current background unless characters physically move to a clearly different room/location/exterior, a major time-of-day/weather jump occurs, or an unmistakable scene-altering spectacle/catastrophe happens. Typical rate: ~1 new background every 8–18 pages.",
  balanced:
    "BALANCED PACING (Default): Generate a NEW background whenever (a) characters move to a new physical room, building, street, or indoor/outdoor environment, (b) time of day, weather, or lighting changes noticeably, or (c) a significant physical action/staging shift visibly transforms the scene (e.g., an arrival of a crowd/ship/carriage, a fight/duel, fire, storm, dramatic reveal, or change in focal vantage point). HOLD during ongoing dialogue, internal reflection, exposition, or minor gestures in the same spot. Typical rate: ~1 new background every 4–9 pages.",
  cinematic:
    "CINEMATIC PACING (Capture Action & Framing Shifts): Generate a NEW background for every setting change, time/weather shift, AND meaningful dramatic action beat or camera vantage shift (e.g., stepping up to a window/doorway, a tense confrontation, a sudden physical event, an intimate close focal prop/tableau, or a vivid flashback/vision). Still HOLD across rapid back-and-forth dialogue lines in the exact same posture/spot. Typical rate: ~1 new background every 2–5 pages.",
  per_page:
    'EVERY-PAGE EXACT STORY MATCH (1:1 Narrowly Tailored Image Per Page): Output decision="new" for EVERY SINGLE PAGE without exception — NEVER output "hold" and NEVER output "reuse". Every single page must receive its own narrowly tailored, bespoke image that depicts EXACTLY what is happening in the story on THAT specific page (the exact gesture, facial expression, speaker action, specific object/prop mentioned in that page\'s lines, micro-camera angle or close-up, and immediate emotional lighting), while keeping architecture, wardrobe, and ambient lighting continuous with the immediately preceding page.',
};

function slugifySettingKey(raw: string, fallback = "setting"): string {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

function normalizeIndoorOutdoor(raw: unknown): "indoor" | "outdoor" | "mixed" {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "indoor" || v === "indoors" || v === "interior") return "indoor";
  if (v === "outdoor" || v === "outdoors" || v === "exterior") return "outdoor";
  return "mixed";
}

function normalizeChangeType(
  raw: unknown,
  decision: BackgroundTransitionDecision,
): BackgroundTransitionChangeType {
  if (decision === "hold") return "hold";
  const v = String(raw || "").trim().toLowerCase();
  if (v === "opening") return "opening";
  if (v === "location") return "location";
  if (v === "action_shift" || v === "action") return "action_shift";
  if (v === "time_or_weather" || v === "time" || v === "weather") return "time_or_weather";
  if (v === "return_to_location" || v === "return" || v === "reuse") return "return_to_location";
  return decision === "reuse" ? "return_to_location" : "location";
}

function normalizeVisualKind(
  raw: unknown,
  changeType: BackgroundTransitionChangeType,
  illustrateActionScenes: boolean,
): BackgroundVisualKind {
  if (!illustrateActionScenes) return "environment";
  const v = String(raw || "").trim().toLowerCase();
  if (
    v === "action_illustration" ||
    v === "action" ||
    v === "action_scene" ||
    v === "illustration"
  ) {
    return "action_illustration";
  }
  if (v === "environment" || v === "backdrop" || v === "setting") {
    return "environment";
  }
  return changeType === "action_shift" ? "action_illustration" : "environment";
}

function slugifyLayerId(raw: string, fallback = "foreground"): string {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 38);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function normalizeProgressiveLayerKind(raw: unknown): ProgressiveLayerKind {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "background" || v === "bg") return "background";
  if (v === "text" || v === "caption" || v === "sign" || v === "title") return "text";
  if (v === "object" || v === "prop" || v === "effect" || v === "atmosphere") return "object";
  return "foreground";
}

function normalizeProgressiveLayerAction(
  raw: unknown,
  decision: BackgroundTransitionDecision,
): ProgressiveLayerAction {
  if (decision === "reuse") return "reuse_stack";
  const v = String(raw || "").trim().toLowerCase();
  if (v === "add_layer" || v === "add" || v === "overlay") return "add_layer";
  if (v === "replace_layer" || v === "replace" || v === "swap_layer" || v === "update_layer") {
    return "replace_layer";
  }
  if (v === "remove_layer" || v === "remove" || v === "hide_layer" || v === "clear_layer") {
    return "remove_layer";
  }
  return "establish_base";
}

/**
 * Deterministic fallback heuristic used if Gemini fails or returns malformed output.
 * Detects scene transitions with distinct background descriptions and strong movement/time/action cues.
 */
export function buildFallbackTransitionDecisions(
  pages: StoryPageInput[],
  stylePrompt: string,
  initialActiveState: ActiveVisualState | null,
  knownLocations: KnownLocationState[],
  pacing: BackgroundPacingMode = "balanced",
  illustrateActionScenes = true,
  progressiveLayering = false,
): AnalyzeChapterBackgroundTransitionsResult {
  const safeStyle = sanitizeVisualPrompt(
    stylePrompt || "Atmospheric classic literary illustration, painterly realism, rich lighting.",
  );
  const decisions: AnalyzedPageDecision[] = [];
  const locationMap = new Map<string, KnownLocationState>(
    knownLocations.map((loc) => [loc.settingKey, { ...loc }]),
  );

  let activeState: ActiveVisualState | null = initialActiveState
    ? { ...initialActiveState }
    : null;
  let lastSceneId = "";
  let lastBgDesc = "";
  let pagesSinceChange = 0;

  const isPerPage = pacing === "per_page";
  const minGapBetweenHeuristicShifts =
    pacing === "focused" ? 6 : pacing === "cinematic" ? 2 : isPerPage ? 0 : 3;

  const locationShiftRegex =
    /\b(entered the|stepped into|walked into|arrived at|reached the|crossed the threshold|went outside|stepped outside|out into the|left the room|left the house|rode toward|sailed into|descended into|climbed up to|down the stairs into|into the street|into the forest|into the garden|into the hall|into the parlor|into the tavern|into the inn|to the harbor|to the castle)\b/i;
  const timeWeatherRegex =
    /\b(the next morning|at dawn|at daybreak|by nightfall|that evening|midnight|hours later|the sun rose|the sun set|storm broke|thunder|lightning|began to snow|pouring rain|thick fog descended)\b/i;
  const actionShiftRegex =
    /\b(burst open|crashed through|drew his sword|fired a shot|flames erupted|set fire|collapsed|stampede|battle began|galloped|charged forward|knocked over|shattered the|crowds surged)\b/i;

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const cleanText = String(p.text || "").trim();
    const bgDesc = String(p.backgroundDescription || "").trim();
    const sceneChanged = Boolean(lastSceneId && p.sceneId !== lastSceneId);
    const bgDescChanged =
      Boolean(bgDesc) &&
      bgDesc.toLowerCase() !== lastBgDesc.toLowerCase();

    let decision: BackgroundTransitionDecision = "hold";
    let changeType: BackgroundTransitionChangeType = "hold";
    let reason = "Continues in the same setting and moment.";

    if (isPerPage) {
      decision = "new";
      const locMatch = cleanText.match(locationShiftRegex);
      const timeMatch = cleanText.match(timeWeatherRegex);
      if (!activeState || (p.isIntroScene && i === 0)) {
        changeType = "opening";
        reason = `Every-page tailored opening moment (${p.sceneTitle || "Chapter opening"}).`;
      } else if (sceneChanged && bgDescChanged) {
        changeType = "location";
        reason = `Every-page tailored image for scene shift to "${p.sceneTitle || "new setting"}".`;
      } else if (locMatch) {
        changeType = "location";
        reason = `Every-page tailored image capturing movement ("${locMatch[0]}").`;
      } else if (timeMatch) {
        changeType = "time_or_weather";
        reason = `Every-page tailored image capturing time/weather shift ("${timeMatch[0]}").`;
      } else {
        changeType = "action_shift";
        reason = `Every-page narrowly tailored story beat for Page ${p.pageIndex + 1}.`;
      }
    } else if (!activeState) {
      decision = "new";
      changeType = "opening";
      reason = `Establishes the opening setting (${p.sceneTitle || "Chapter opening"}).`;
    } else if (p.isIntroScene && i === 0) {
      decision = "new";
      changeType = "opening";
      reason = `Establishes opening setting for ${p.sceneTitle || "chapter"}.`;
    } else if (sceneChanged && bgDescChanged) {
      decision = "new";
      changeType = "location";
      reason = `Scene shifts to "${p.sceneTitle || "new setting"}".`;
    } else if (pagesSinceChange >= minGapBetweenHeuristicShifts) {
      const locMatch = cleanText.match(locationShiftRegex);
      const timeMatch = cleanText.match(timeWeatherRegex);
      const actMatch = cleanText.match(actionShiftRegex);
      if (locMatch) {
        decision = "new";
        changeType = "location";
        reason = `Movement/location shift detected ("${locMatch[0]}").`;
      } else if (actMatch && pacing !== "focused") {
        decision = "new";
        changeType = "action_shift";
        reason = `Dramatic action shift detected ("${actMatch[0]}").`;
      } else if (timeMatch) {
        decision = "new";
        changeType = "time_or_weather";
        reason = `Time or weather change detected ("${timeMatch[0]}").`;
      }
    }

    if (decision === "new") {
      const hasSpeakerOrDialogue = Boolean(
        (p.speaker && p.speaker.trim().toLowerCase() !== "narrator") || /["“”]/.test(cleanText),
      );
      const visualKind: BackgroundVisualKind =
        illustrateActionScenes &&
        (changeType === "action_shift" || (isPerPage && hasSpeakerOrDialogue))
          ? "action_illustration"
          : "environment";
      const locationName = (p.sceneTitle || "Story Setting").slice(0, 80);
      const settingKey = slugifySettingKey(
        `${p.sceneTitle || "scene"}_${p.chapterIndex + 1}_${p.sceneIndex}_${p.pageIndex}`,
      );
      const indoorOutdoor: "indoor" | "outdoor" | "mixed" = /\b(room|parlor|hall|inn|tavern|study|bedroom|kitchen|corridor|cellar|office|church|cabin|cottage)\b/i.test(
        `${bgDesc} ${cleanText}`,
      )
        ? "indoor"
        : /\b(street|road|forest|wood|field|sea|ocean|ship|harbor|garden|mountain|hill|sky|snow|village|courtyard)\b/i.test(
              `${bgDesc} ${cleanText}`,
            )
          ? "outdoor"
          : "mixed";
      const speakerPrefix =
        p.speaker && p.speaker.trim().toLowerCase() !== "narrator"
          ? `${sanitizeVisualPrompt(p.speaker)}: `
          : "";
      const excerpt = sanitizeVisualPrompt(cleanText.slice(0, isPerPage ? 360 : 260));
      const plotSnippet = excerpt
        ? excerpt.split(/(?<=[.!?])\s+/)[0].slice(0, isPerPage ? 190 : 140)
        : p.sceneTitle || "Opening story moment";
      const exactPageDetail = isPerPage ? `${speakerPrefix}${excerpt || plotSnippet}` : plotSnippet;
      const visualPrompt =
        visualKind === "action_illustration"
          ? sanitizeVisualPrompt(
              isPerPage
                ? `Exact story moment in ${locationName}: ${exactPageDetail}. Narrowly tailored 16:9 widescreen Stage View illustration directly depicting this specific moment, character posture, expression, gesture, and focal props${bgDesc ? ` within ${bgDesc}` : ""}. ${safeStyle} Cinematic framing matched to this exact beat with calm lower-third space for stage dialogue, no text overlays, no watermarks.`
                : `Plot moment in ${locationName}: ${plotSnippet}. Dynamic widescreen 16:9 Stage View action scene illustration zeroing in on this exact dramatic turning point with expressive figures in motion${bgDesc ? `, set in ${bgDesc}` : ""}. ${safeStyle} Cinematic framing, focused narrative staging, calm lower-third breathing room for stage dialogue, no text overlays, no watermarks.`,
            ).slice(0, 900)
          : sanitizeVisualPrompt(
              isPerPage
                ? `Exact page view in ${locationName} narrowly tailored to this moment: ${exactPageDetail}.${bgDesc ? ` Setting details: ${bgDesc}.` : ""} ${safeStyle} Widescreen full-bleed scenic composition focusing specifically on the exact vantage point, objects, and mood described in this passage, calm lower-third space for stage dialogue, no foreground characters, no text, no watermarks.`
                : `Story-specific stage view of ${locationName} centering on the exact plot moment: ${plotSnippet}.${bgDesc ? ` Setting details: ${bgDesc}.` : ""} ${safeStyle} Widescreen full-bleed scenic composition with plot-relevant props and atmospheric lighting, calm lower-third space for stage dialogue, no foreground characters, no text, no watermarks.`,
            ).slice(0, 900);

      const isProgressiveActionOverlay =
        progressiveLayering &&
        Boolean(activeState) &&
        !(sceneChanged && bgDescChanged) &&
        changeType === "action_shift" &&
        visualKind === "action_illustration";

      const resolvedBaseKey = isProgressiveActionOverlay
        ? activeState!.settingKey
        : settingKey;

      activeState = {
        settingKey: resolvedBaseKey,
        locationName: isProgressiveActionOverlay ? activeState!.locationName : locationName,
        visualKind,
        indoorOutdoor,
        timeOfDay: "unspecified",
        visualSummary: plotSnippet || bgDesc || locationName,
        activeLayers: isProgressiveActionOverlay
          ? [
              ...(activeState?.activeLayers || [
                { id: "background", kind: "background", label: "Background (Base Set)" },
              ]),
              { id: "foreground", kind: "foreground", label: `${locationName} Action` },
            ]
          : [{ id: "background", kind: "background", label: "Background (Base Set)" }],
      };
      if (!isProgressiveActionOverlay && visualKind === "environment") {
        locationMap.set(settingKey, {
          settingKey,
          locationName,
          visualKind,
          indoorOutdoor,
          timeOfDay: "unspecified",
          visualSummary: bgDesc || locationName,
        });
      }

      decisions.push({
        index: p.index,
        decision: "new",
        changeType,
        visualKind,
        settingKey: resolvedBaseKey,
        locationName,
        indoorOutdoor,
        timeOfDay: "unspecified",
        plotPoint: plotSnippet,
        reason,
        visualPrompt,
        ...(progressiveLayering
          ? isProgressiveActionOverlay
            ? {
                layerAction: "add_layer" as const,
                layerKind: "foreground" as const,
                layerId: "foreground",
                layerLabel: `${locationName} Action`,
                layerPrompt: visualPrompt,
                baseSettingKey: resolvedBaseKey,
              }
            : {
                layerAction: "establish_base" as const,
                layerKind: "background" as const,
                layerId: "background",
                layerLabel: `${locationName} Base Set`,
                baseSettingKey: settingKey,
              }
          : {}),
      });
      pagesSinceChange = 1;
    } else {
      const held = activeState!;
      decisions.push({
        index: p.index,
        decision: "hold",
        changeType: "hold",
        visualKind: held.visualKind || "environment",
        settingKey: held.settingKey,
        locationName: held.locationName,
        indoorOutdoor: held.indoorOutdoor,
        timeOfDay: held.timeOfDay,
        reason,
      });
      pagesSinceChange += 1;
    }

    lastSceneId = p.sceneId;
    if (bgDesc) lastBgDesc = bgDesc;
  }

  return {
    decisions,
    finalActiveState: activeState,
    knownLocations: Array.from(locationMap.values()),
    usedFallbackHeuristic: true,
  };
}

const TRANSITION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    pages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          index: { type: Type.INTEGER },
          decision: {
            type: Type.STRING,
            description: 'One of "new", "reuse", or "hold".',
          },
          changeType: {
            type: Type.STRING,
            description:
              'One of "opening", "location", "action_shift", "time_or_weather", "return_to_location", or "hold".',
          },
          visualKind: {
            type: Type.STRING,
            description:
              'One of "environment" (clean empty setting backdrop for dialogue/stage sprites) or "action_illustration" (full dynamic Stage View action tableau depicting characters/figures performing a vivid physical event).',
          },
          settingKey: {
            type: Type.STRING,
            description:
              "Short snake_case canonical key for this physical setting + lighting state (e.g. bridge_inn_taproom_night).",
          },
          locationName: {
            type: Type.STRING,
            description: "Concise 2-6 word location label (e.g. Bridge Inn Taproom).",
          },
          indoorOutdoor: {
            type: Type.STRING,
            description: 'One of "indoor", "outdoor", or "mixed".',
          },
          timeOfDay: {
            type: Type.STRING,
            description: "Time of day / lighting mood (e.g. snowy dusk, lamplit evening, bright morning).",
          },
          plotPoint: {
            type: Type.STRING,
            description:
              'When decision is "new", a crisp 1-sentence summary (8-24 words) pinpointing the exact plot event, narrative reveal, physical action, or dramatic turning point represented by this beat and its immediately held pages. Empty string when "hold".',
          },
          focalVisuals: {
            type: Type.STRING,
            description:
              'When decision is "new", 2-4 concrete, story-specific visual objects, spatial details, or staging cues directly from the prose that visually represent this exact plot point (e.g. "sealed wax letter on scarred desk, mud-spattered boots by open door, flickering tallow candle"). Empty string when "hold" or "reuse".',
          },
          reason: {
            type: Type.STRING,
            description:
              "Brief 6-18 word explanation of WHY the stage image changes here or stays held.",
          },
          reuseSettingKey: {
            type: Type.STRING,
            description:
              'When decision is "reuse", the exact settingKey from Known Prior Locations to reuse. Otherwise empty string.',
          },
          visualPrompt: {
            type: Type.STRING,
            description:
              'When decision is "new", a bespoke, plot-anchored 2-3 sentence (55-105 word) 16:9 widescreen illustration prompt that zeroes directly in on the plotPoint and focalVisuals rather than a generic room/landscape. Front-load the unmistakable visual centerpiece of THIS specific plot moment in the first sentence, compose with calm lower-third space for Stage View dialogue, harmonize with the book art style, and use NO text, NO borders, NO watermarks, and NO copyrighted proper names. Empty string when decision is "hold" or "reuse".',
          },
        },
        required: [
          "index",
          "decision",
          "changeType",
          "visualKind",
          "settingKey",
          "locationName",
          "indoorOutdoor",
          "timeOfDay",
          "plotPoint",
          "reason",
        ],
      },
    },
  },
  required: ["pages"],
};

const PROGRESSIVE_TRANSITION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    pages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          ...TRANSITION_RESPONSE_SCHEMA.properties.pages.items.properties,
          layerAction: {
            type: Type.STRING,
            description:
              'Progressive Nano Banana 3 storyboard operation: "establish_base" (generate a new locked opaque Layer 0 room/exterior set), "add_layer" (stack a new transparent foreground/object/text layer onto the current or returning base set without regenerating the room), "replace_layer" (swap an existing active layerId in the current set while keeping Layer 0 and other layers locked), "remove_layer" (hide/remove an existing active layerId at ZERO AI cost when a character/prop exits or action calms down), or "reuse_stack" (when decision is "reuse" to return unchanged to a prior setting). Empty string when decision is "hold".',
          },
          layerKind: {
            type: Type.STRING,
            description:
              'For progressive layer actions: "background" (establish_base), "foreground" (characters/figures performing an action), "object" (key story prop, weather/lighting overlay, table item, doorway reveal), or "text" (in-world sign, letter heading, banner, chapter title graphic).',
          },
          layerId: {
            type: Type.STRING,
            description:
              'Short snake_case slot ID for this layer in the active set (e.g. "background", "foreground", "object_letter", "object_lantern", "text_sign"). Reuse the EXACT active layerId when replacing or removing an existing layer.',
          },
          layerLabel: {
            type: Type.STRING,
            description:
              'Concise 2-5 word human label for this layer (e.g. "Tavern Base Set", "Clashing Rivals", "Broken Wax Letter", "Inn Signboard").',
          },
          layerPrompt: {
            type: Type.STRING,
            description:
              'When layerAction is "add_layer" or "replace_layer", a focused 1-2 sentence prompt describing ONLY the isolated foreground figures, prop, atmosphere, or text to render on a 100% transparent RGBA layer aligned to the locked base set (do NOT re-describe the room walls/sky). Empty string for "establish_base", "remove_layer", "reuse_stack", or "hold".',
          },
          baseSettingKey: {
            type: Type.STRING,
            description:
              'The canonical Layer 0 settingKey that this progressive layer builds on (either the currently active base settingKey or a Known Prior Location settingKey when returning to a previous room with a fresh foreground/prop layer).',
          },
        },
        required: [
          ...TRANSITION_RESPONSE_SCHEMA.properties.pages.items.required,
          "layerAction",
          "layerKind",
          "layerId",
          "layerLabel",
        ],
      },
    },
  },
  required: ["pages"],
};

/**
 * Analyzes sequential pages of a chapter with Gemini (`gemini-4-hydrogen`) to detect
 * genuine setting, time/weather, and dramatic action transitions — generating concrete
 * image prompts ONLY at beat transitions while holding steady across unchanged passages.
 */
export async function analyzeChapterBackgroundTransitions(
  params: AnalyzeChapterBackgroundTransitionsParams,
): Promise<AnalyzeChapterBackgroundTransitionsResult> {
  const {
    gAI,
    novelTitle,
    author,
    chapterTitle,
    stylePrompt = "",
    pacing = "balanced",
    allowLocationReuse = true,
    illustrateActionScenes = true,
    progressiveLayering = false,
    recyclePreGeneratedAssets = false,
    rewindDirection = "",
    characterVisualGuides = [],
    pages,
    withGeminiRetry,
    signal,
    chunkTimeoutMs = DEFAULT_CHUNK_TIMEOUT_MS,
  } = params;

  if (!Array.isArray(pages) || pages.length === 0) {
    return {
      decisions: [],
      finalActiveState: params.initialActiveState || null,
      knownLocations: params.knownLocations ? [...params.knownLocations] : [],
      usedFallbackHeuristic: false,
    };
  }

  const safeNovelTitle = sanitizeVisualPrompt(novelTitle || "a literary work");
  const safeAuthor = author ? ` by ${sanitizeVisualPrompt(author)}` : "";
  const safeChapterTitle = sanitizeVisualPrompt(chapterTitle || "Chapter");
  const safeStylePrompt = sanitizeVisualPrompt(
    stylePrompt || "Atmospheric classic literary illustration, painterly realism, rich lighting.",
  );

  const knownMap = new Map<string, KnownLocationState>();
  for (const loc of params.knownLocations || []) {
    if (loc?.settingKey) {
      knownMap.set(loc.settingKey, { ...loc });
    }
  }

  let activeState: ActiveVisualState | null = params.initialActiveState
    ? { ...params.initialActiveState }
    : null;
  const allDecisions: AnalyzedPageDecision[] = [];
  let usedFallbackHeuristic = false;

  const isPerPage = pacing === "per_page";
  const effectiveChunkSize = isPerPage ? PER_PAGE_CHUNK_SIZE : CHUNK_SIZE;

  const actionIllustrationRule = illustrateActionScenes
    ? isPerPage
      ? `EVERY-PAGE NARROWLY TAILORED VISUALS (CHARACTERS & ACTION ENABLED):
- Whenever a page depicts characters speaking, reacting, moving, gesturing, exchanging looks, holding/examining a prop, entering/exiting, or clashing: set visualKind="action_illustration" and depict the exact figures enacting THAT page's exact moment (using concrete physical appearance, period attire, posture, gesture, and facial expression from the Character Visual Guides — NEVER copyrighted proper names), with a camera angle specifically tailored to this single page (e.g., over-the-shoulder exchange, tight two-shot, dramatic reaction framing, close-up on a trembling hand with a letter, or wide reveal).
- Reserve visualKind="environment" ONLY for pages focused purely on scenery, architecture, weather, empty spaces, or isolated story objects without active character focus — and still zero in on the exact detail/vantage described in THAT page's prose.`
      : `STAGE VIEW ACTION SCENE ILLUSTRATIONS (ENABLED):
- Use visualKind="environment" for normal setting, travel-establishing, and dialogue scenes: compose an atmospheric EMPTY physical setting (no foreground characters blocking sprite slots) that STILL visibly tells the exact current plot point through the specific corner/vantage point, telltale props, physical evidence, open doorways/windows, weather, and emotional lighting mentioned in the prose.
- Use visualKind="action_illustration" whenever a beat depicts a vivid, kinetic, or iconic physical ACTION SCENE or unforgettable narrative tableau (e.g., a duel, fight, chase, storm at sea, rescue, sudden escape, crash, fire, crowd tumult, dramatic entrance/arrival, ballroom dance, confrontation, discovery of a crucial object, or tense physical standoff). For "action_illustration" beats, write a full cinematic 16:9 widescreen Stage View illustration prompt that explicitly depicts the figures/characters actively enacting that exact plot point (using purely visual appearance traits from the Character Visual Guides below — age, build, clothing, expression, posture — rather than copyrighted proper names), dynamic camera angle, motion, key props, lighting, and environment, with clean lower-quarter breathing room for stage dialogue.
- When an action sequence concludes and the story settles back into calm dialogue in the surrounding location, transition back to visualKind="environment" (and use decision="reuse" ONLY if returning to an earlier Known Prior Location with the same lighting/state and no new defining plot props).`
    : `STAGE VIEW BACKDROP MODE (ENVIRONMENTS ONLY):
- Always set visualKind="environment" and compose atmospheric environmental settings without foreground characters, using specific plot-relevant props, vantage points, and lighting from the prose to evoke the exact current plot beat.`;

  const characterGuidesBlock =
    illustrateActionScenes && characterVisualGuides.length > 0
      ? `CHARACTER VISUAL GUIDES (use their physical traits/attire—NOT proper names—when writing "action_illustration" prompts):
${characterVisualGuides
  .slice(0, 18)
  .map((c) => `- ${sanitizeVisualPrompt(c.name)}: ${sanitizeVisualPrompt(c.description).slice(0, 140)}`)
  .join("\n")}`
      : "";

  const progressiveLayeringRule = progressiveLayering
    ? `\n10. DIRECTOR-ORCHESTRATED PROGRESSIVE LAYERING (NANO BANANA 3 STRAIGHT-THROUGH MODE):
You are directing a persistent layered stage set where Layer 0 (opaque background) stays pixel-locked across consecutive beats in the same setting while transparent RGBA layers (Foreground, Object/Prop, Text) are added, replaced, or removed as the story progresses!
- When entering a NEW physical location, major camera cut, or drastic lighting overhaul (e.g. bright noon to burning firelight): set decision="new", layerAction="establish_base", layerKind="background", layerId="background", visualKind="environment", and write a clean empty-set Layer 0 backdrop in "visualPrompt" (no foreground characters blocking future layers) so subsequent beats can stack onto it cleanly.
- When staying in the SAME physical location and camera angle, and the plot introduces a vivid character action, arrival, decisive story prop, atmospheric effect, or in-world signage/text: set decision="new", layerAction="add_layer", baseSettingKey=<active settingKey>, pick a clear layerKind ("foreground" for characters/action, "object" for props/effects, "text" for legible signs/titles) and snake_case layerId, and write "layerPrompt" describing ONLY that isolated element on a transparent RGBA canvas positioned harmoniously within the locked base set! (Also keep a concise full-scene summary in "visualPrompt" for reference.)
- When an already-active layer in the current set changes state (e.g. sealed letter -> opened letter, duel escalates, character pose shifts): set decision="new", layerAction="replace_layer", reuse the EXACT active "layerId", keep baseSettingKey=<active settingKey>, and write "layerPrompt" for the updated isolated transparent layer.
- When a temporary foreground action concludes, a character exits, or a prop leaves in the same set: set decision="new", layerAction="remove_layer", set "layerId" to the active layer being cleared, keep baseSettingKey=<active settingKey>, and leave "layerPrompt" empty — this re-composites the clean room at ZERO AI cost!
- ${isPerPage ? 'In EVERY-PAGE EXACT STORY MATCH mode, NEVER output decision="reuse" or decision="hold" — every single page MUST emit decision="new" with its own tailored layer update (replace_layer/add_layer) or fresh establish_base camera cut so every page uniquely mirrors its exact prose!' : 'When physically returning to a Known Prior Location: use decision="reuse" + layerAction="reuse_stack" if the room is unchanged, OR use decision="new" + layerAction="add_layer" + baseSettingKey=<known prior settingKey> to stack a new foreground/prop directly onto that saved Layer 0 set without regenerating the room!'}
- Keep active stacks lean (Layer 0 background + at most 2–3 simultaneous overlay layers) so compositions remain crisp and cinematic.`
    : "";

  const systemInstruction = isPerPage
    ? `You are a master visual storyboard director and bespoke illustration prompt writer for illustrated interactive literature ("${safeNovelTitle}"${safeAuthor}) rendered in a 16:9 widescreen Stage View.
MODE: EVERY-PAGE EXACT STORY MATCH — Your job is to direct a UNIQUE, NARROWLY TAILORED illustration (decision="new") for EVERY SINGLE PAGE in the chapter so each page's image matches with pinpoint accuracy what is happening on THAT exact page!
- ALWAYS output decision="new" for EVERY page. NEVER output "hold" and NEVER output "reuse".

CRITICAL EVERY-PAGE TAILORING RULES:
1. ${PACING_GUIDANCE[pacing]}
2. ${actionIllustrationRule}
3. HYPER-SPECIFIC SINGLE-PAGE FOCUS (ZERO GENERIC ROOMS): For EVERY single page, read THAT page's exact prose and isolate the precise event, micro-action, emotional reaction, spoken emphasis, or concrete physical detail happening right now ("plotPoint") plus 2–4 unmistakable concrete visual elements pulled directly from that page's lines ("focalVisuals"). Do NOT collapse or generalize across neighboring pages!
4. FRONT-LOAD THIS PAGE'S EXACT MOMENT & VARY FRAMING PAGE-TO-PAGE: Every page MUST have its own distinct "visualPrompt" (55–105 words, 2–3 vivid painterly sentences) whose VERY FIRST sentence depicts the exact subject/action/object happening on THIS page. Even when consecutive pages remain in the same room during a conversation or sequence, vary the camera framing, focal character/reaction, gesture, posture, or close-up prop detail to mirror the exact sentence-level shift on each page while maintaining seamless continuity in architecture, wardrobe, and lighting from the immediately preceding page. Never copy-paste a previous page's prompt or generic "Scene setting note".
5. GROUND MENTIONS VS. PHYSICAL ACTION ACCURATELY: If a character in a parlor recalls a distant memory or speaks of Paris, depict THAT character's exact reaction, posture, or telling prop in the parlor (unless the prose fully shifts into a vivid flashback/vision, in which case illustrate the vision clearly).
6. STRICT INDOOR/OUTDOOR FIDELITY & STAGE FRAMING: Never invent exterior snow/villages when characters are indoors (tavern barroom, parlor, bedroom, kitchen, office, corridor, ship cabin, carriage interior). Keep the focal subject framed in the upper/middle two-thirds with calmer lower-third depth so Stage View dialogue hugging the bottom never covers the key storytelling detail. Harmonize with the Art Style notes without letting style contradict indoor/outdoor reality. Use purely visual descriptions (no copyrighted/trademarked names, no quotes, no speech bubbles, no text overlays unless directing a dedicated "text" layer in Progressive Layering mode, no watermarks, no borders). NEVER leave "visualPrompt" empty!
7. INTRO PAGES: If a page is marked [CHAPTER INTRO], craft a bespoke opening illustration tailored specifically to the intro text/mood, and then craft a distinct tailored image for Page 1's exact action too.
8. COMPLETENESS: Return exactly ONE entry in "pages" for EVERY input page index provided, in ascending order, all with decision="new".${progressiveLayeringRule}`
    : `You are a master visual storyboard director and bespoke illustration prompt writer for illustrated interactive literature ("${safeNovelTitle}"${safeAuthor}) rendered in a 16:9 widescreen Stage View.
Your job is to read sequential pages of a chapter and decide for EVERY page whether:
- "new": Generate a NEW stage image (or in Progressive Layering mode, execute a base establishment, transparent layer add/replace, or zero-cost layer removal) because the physical setting, time/weather/lighting, or dramatic physical action/plot staging has genuinely changed.
- "reuse": The story physically returns to an earlier setting from "Known Prior Locations" with the SAME time of day, weather, and general state (ONLY use "reuse" if location reuse is enabled AND an exact matching settingKey exists in Known Prior Locations).
- "hold": KEEP the exact same image from the immediately preceding page because the characters are still in the same setting and moment (ongoing conversation, reflection, exposition, minor gestures, or merely TALKING ABOUT another place without physically going there).

CRITICAL VISUAL DIRECTION & PLOT-POINT PROMPT RULES:
1. ${PACING_GUIDANCE[pacing]}
2. ${actionIllustrationRule}
3. ZERO IN ON THE EXACT PLOT POINT (NO GENERIC BACKDROPS): Every page with decision="new" MUST first identify the exact "plotPoint" and concrete "focalVisuals" unfolding across this beat (look ahead across the immediately following "hold" pages that belong to this same beat so the image captures the beat's defining story moment, not a generic room!).
4. FRONT-LOAD THE NARRATIVE CENTERPIECE: In every "visualPrompt" (55–105 words, 2–3 vivid sentences), place the unmistakable visual subject of THIS exact plot point in the VERY FIRST sentence — the decisive object, physical confrontation, arrival, discovery, spatial vantage point, or telltale aftermath directly from the prose — rather than opening with generic stock-room boilerplate. Never blindly copy a generic "Scene setting note" when the actual story text gives sharper plot-specific details.
5. DISTINGUISH MENTIONED PLACES FROM ACTUAL SETTING: If a character sitting in a parlor talks about Paris or recalls a battle, the physical setting is STILL the parlor — output "hold" (unless the prose fully enters a sustained flashback scene).
6. SCENE BOUNDARIES ARE NOT AUTOMATIC CUTS: If a new scene continues immediately in the exact same room/location with no major lighting or action shift, output "hold". Conversely, if the setting or dramatic action shifts MID-SCENE, output "new" on the exact page where the shift happens!
7. STRICT INDOOR/OUTDOOR FIDELITY & STAGE FRAMING: Never invent exterior snow/villages when characters are indoors (tavern barroom, parlor, bedroom, kitchen, office, corridor, ship cabin, carriage interior). Keep the focal plot subject framed in the upper/middle two-thirds with calmer lower-third depth so Stage View dialogue hugging the bottom never covers the key storytelling detail. Harmonize with the Art Style notes without letting style contradict indoor/outdoor reality. Use purely visual descriptions (no copyrighted/trademarked names, no quotes, no speech bubbles, no text overlays unless directing a dedicated "text" layer in Progressive Layering mode, no watermarks, no borders). Leave "visualPrompt" empty ("") for "hold" and "reuse" pages.
8. INTRO PAGES: If a page is marked [CHAPTER INTRO], treat it as opening the chapter's first substantive plot beat (look ahead to the next pages' setting and plot moment) so the chapter opens seamlessly without a wasted throwaway image — and then "hold" on the following page if it starts in that same beat.
9. COMPLETENESS: Return exactly ONE entry in "pages" for EVERY input page index provided, in ascending order.${progressiveLayeringRule}`;

  for (let offset = 0; offset < pages.length; offset += effectiveChunkSize) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    const chunk = pages.slice(offset, offset + effectiveChunkSize);

    const activeLayersText =
      progressiveLayering && activeState?.activeLayers && activeState.activeLayers.length > 0
        ? `\n- activeLayers: ${activeState.activeLayers
            .map((l) => `${l.id} (${l.kind}: "${l.label}")`)
            .join(", ")}`
        : "";

    const activeStateBlock = activeState
      ? `ACTIVE STAGE IMAGE CARRYING INTO THIS CHUNK:
- settingKey: ${activeState.settingKey}
- visualKind: ${activeState.visualKind || "environment"}
- locationName: ${activeState.locationName}
- indoorOutdoor: ${activeState.indoorOutdoor}
- timeOfDay: ${activeState.timeOfDay}
- visualSummary: ${activeState.visualSummary}${activeLayersText}`
      : `ACTIVE STAGE IMAGE CARRYING INTO THIS CHUNK: NONE (the first page of this chunk MUST establish the opening visual beat with decision="new"${progressiveLayering ? ', layerAction="establish_base", layerKind="background", layerId="background"' : ""} and changeType="opening"${isPerPage ? "" : ", unless it explicitly matches a Known Prior Location"}).`;

    const knownLocationsList = Array.from(knownMap.values()).slice(-30);
    const hasPreGeneratedKnown = knownLocationsList.some((loc) => loc.preGenerated);
    const effectiveReuseAllowed = isPerPage
      ? false
      : allowLocationReuse || (recyclePreGeneratedAssets && hasPreGeneratedKnown);
    const knownBlock = isPerPage
      ? `EVERY-PAGE EXACT STORY MATCH MODE: Holding and location reuse are DISABLED. Emit decision="new" for EVERY page with a narrowly tailored visualPrompt matching that exact page's story moment (keep lighting, architecture, and wardrobe consistent with the preceding page without reusing its framing).${
          progressiveLayering && knownLocationsList.length > 0
            ? `\nLOCKED BASE SETS AVAILABLE FOR PROGRESSIVE OVERLAYS (use as baseSettingKey when stacking a page-specific foreground/object layer onto the same room):\n${knownLocationsList
                .map(
                  (loc) =>
                    `- ${loc.settingKey}: ${loc.locationName} (${loc.indoorOutdoor}, ${loc.timeOfDay}) — ${loc.visualSummary.slice(0, 120)}`,
                )
                .join("\n")}`
            : ""
        }`
      : effectiveReuseAllowed && knownLocationsList.length > 0
        ? `${
            recyclePreGeneratedAssets && hasPreGeneratedKnown
              ? `KNOWN PRIOR LOCATIONS & PRE-GENERATED ASSET LIBRARY (ACTIVELY RECYCLE whenever a page takes place in the same physical setting & mood: emit decision="reuse" with reuseSettingKey=<settingKey> to recycle an existing rendered image at ZERO AI cost${progressiveLayering ? ', OR emit decision="new" with layerAction="add_layer" + baseSettingKey=<settingKey> to stack a fresh transparent foreground/prop/text layer directly onto a [PRE-GENERATED] Layer 0 set without regenerating the background!' : "!"})`
              : `KNOWN PRIOR LOCATIONS (eligible for decision="reuse"${progressiveLayering ? ' or as baseSettingKey for a progressive add_layer return visit' : ""} ONLY if characters physically return to the exact same environmental setting & lighting/state):`
          }
${knownLocationsList
  .map((loc) => {
    const tag = loc.preGenerated
      ? loc.hasLayers
        ? " [PRE-GENERATED LAYERED SET]"
        : " [PRE-GENERATED ASSET]"
      : "";
    return `- ${loc.settingKey}${tag}: ${loc.locationName} (${loc.indoorOutdoor}, ${loc.timeOfDay}) — ${loc.visualSummary.slice(0, 140)}`;
  })
  .join("\n")}`
        : effectiveReuseAllowed
          ? "KNOWN PRIOR LOCATIONS: None yet."
          : "LOCATION REUSE: Disabled — always use 'new' or 'hold' (never 'reuse').";

    const safeRewindDirection = sanitizeVisualPrompt(String(rewindDirection || "")).trim().slice(0, 500);
    const rewindDirectionBlock = safeRewindDirection
      ? `\nDIRECTOR REWIND / REGENERATION NOTE FROM USER (honor this creative direction closely for this regenerated stretch):\n${safeRewindDirection}\n`
      : "";

    const pagesBlock = chunk
      .map((p) => {
        const introTag = p.isIntroScene ? " [CHAPTER INTRO]" : "";
        const descLine = p.backgroundDescription
          ? `\n  Scene setting note: ${sanitizeVisualPrompt(p.backgroundDescription).slice(0, 260)}`
          : "";
        const speakerLabel = p.speaker ? `${p.speaker}: ` : "";
        const excerpt = sanitizeVisualPrompt(p.text || "").slice(0, 520);
        return `[Page index=${p.index} | Ch ${p.chapterIndex + 1} Sc ${p.sceneIndex} Pg ${p.pageIndex} | Scene: "${sanitizeVisualPrompt(p.sceneTitle || "")}"${introTag}]${descLine}\n  Text: ${speakerLabel}${excerpt}`;
      })
      .join("\n\n");

    const userPrompt = `Chapter: ${safeChapterTitle}
Art Style & Palette Aesthetic: ${safeStylePrompt}
${characterGuidesBlock ? `\n${characterGuidesBlock}\n` : ""}${rewindDirectionBlock}
${activeStateBlock}

${knownBlock}

SEQUENTIAL PAGES TO STORYBOARD (${chunk.length} pages):
${pagesBlock}`;

    try {
      const response = await withGeminiRetry(
        () =>
          runWithTimeoutAndAbort(
            () =>
              gAI.models.generateContent({
                model: "gemini-4-hydrogen",
                contents: userPrompt,
                config: {
                  systemInstruction,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: "application/json",
                  responseSchema: progressiveLayering
                    ? PROGRESSIVE_TRANSITION_RESPONSE_SCHEMA
                    : TRANSITION_RESPONSE_SCHEMA,
                },
              }),
            chunkTimeoutMs,
            signal,
          ),
        2,
      );

      const rawText = String(response.text || "").trim();
      const parsed = JSON.parse(rawText) as { pages?: Array<Record<string, any>> };
      const returnedPages = Array.isArray(parsed?.pages) ? parsed.pages : [];
      if (returnedPages.length === 0) {
        throw new Error("Empty storyboard response from Gemini");
      }

      const byIndex = new Map<number, Record<string, any>>();
      for (const item of returnedPages) {
        const idx = Number(item?.index);
        if (Number.isInteger(idx)) {
          byIndex.set(idx, item);
        }
      }

      for (let j = 0; j < chunk.length; j++) {
        const inputPage = chunk[j];
        const raw = byIndex.get(inputPage.index) || returnedPages[j] || {};

        let rawDecision = String(raw.decision || (isPerPage ? "new" : "hold"))
          .trim()
          .toLowerCase();
        let decision: BackgroundTransitionDecision = isPerPage
          ? "new"
          : rawDecision === "new"
            ? "new"
            : rawDecision === "reuse" && effectiveReuseAllowed
              ? "reuse"
              : "hold";

        // Validate "reuse": must reference an actual prior known location (not the currently active one, which should just be "hold")
        let reuseSettingKey: string | undefined;
        if (decision === "reuse") {
          const requestedKey = slugifySettingKey(
            String(raw.reuseSettingKey || raw.settingKey || ""),
            "",
          );
          if (requestedKey && activeState && requestedKey === activeState.settingKey) {
            decision = "hold";
          } else if (requestedKey && knownMap.has(requestedKey)) {
            reuseSettingKey = requestedKey;
          } else {
            // Couldn't match a real prior location — generate a clean new beat instead of breaking
            decision = "new";
          }
        }

        // First page overall with no active state cannot "hold"
        if (decision === "hold" && !activeState) {
          decision = "new";
        }

        const rawChangeType =
          isPerPage && (!raw.changeType || String(raw.changeType).trim().toLowerCase() === "hold" || String(raw.changeType).trim().toLowerCase() === "return_to_location")
            ? !activeState
              ? "opening"
              : "action_shift"
            : raw.changeType;
        const changeType = normalizeChangeType(rawChangeType, decision);
        const visualKind = normalizeVisualKind(
          raw.visualKind,
          changeType,
          illustrateActionScenes,
        );
        const indoorOutdoor = normalizeIndoorOutdoor(raw.indoorOutdoor);
        const timeOfDay = String(raw.timeOfDay || activeState?.timeOfDay || "unspecified")
          .trim()
          .slice(0, 60);
        const locationName = String(
          raw.locationName ||
            (decision === "hold" ? activeState?.locationName : inputPage.sceneTitle) ||
            "Story Setting",
        )
          .trim()
          .slice(0, 90);
        const reason = String(
          raw.reason ||
            (decision === "hold"
              ? "Continues in the same setting and moment."
              : decision === "reuse"
                ? `Returns to ${locationName}.`
                : visualKind === "action_illustration"
                  ? `Action scene tableau in ${locationName}.`
                  : `Setting transitions to ${locationName}.`),
        )
          .trim()
          .slice(0, 200);

        if (decision === "hold" && activeState) {
          allDecisions.push({
            index: inputPage.index,
            decision: "hold",
            changeType: "hold",
            visualKind: activeState.visualKind || "environment",
            settingKey: activeState.settingKey,
            locationName: activeState.locationName,
            indoorOutdoor: activeState.indoorOutdoor,
            timeOfDay: activeState.timeOfDay,
            reason,
          });
        } else if (decision === "reuse" && reuseSettingKey) {
          const prior = knownMap.get(reuseSettingKey)!;
          activeState = {
            settingKey: prior.settingKey,
            locationName: prior.locationName,
            visualKind: prior.visualKind || "environment",
            indoorOutdoor: prior.indoorOutdoor,
            timeOfDay: prior.timeOfDay,
            visualSummary: prior.visualSummary,
            anchorPageKey: prior.anchorPageKey,
            ...(progressiveLayering
              ? {
                  activeLayers: [
                    { id: "background", kind: "background", label: `${prior.locationName} Base Set` },
                  ],
                }
              : {}),
          };
          allDecisions.push({
            index: inputPage.index,
            decision: "reuse",
            changeType: "return_to_location",
            visualKind: prior.visualKind || "environment",
            settingKey: prior.settingKey,
            locationName: prior.locationName,
            indoorOutdoor: prior.indoorOutdoor,
            timeOfDay: prior.timeOfDay,
            reason,
            reuseSettingKey: prior.settingKey,
            ...(progressiveLayering
              ? {
                  layerAction: "reuse_stack" as const,
                  layerKind: "background" as const,
                  layerId: "background",
                  layerLabel: `${prior.locationName} Base Set`,
                  baseSettingKey: prior.settingKey,
                }
              : {}),
          });
        } else {
          const requestedLayerAction = progressiveLayering
            ? normalizeProgressiveLayerAction(raw.layerAction, "new")
            : undefined;
          const requestedBaseKey = progressiveLayering
            ? slugifySettingKey(String(raw.baseSettingKey || raw.settingKey || ""), "")
            : "";

          // Determine if this progressive beat builds upon an existing locked Layer 0 base
          let resolvedBaseSettingKey: string | undefined;
          let resolvedLayerAction: ProgressiveLayerAction | undefined = requestedLayerAction;
          if (progressiveLayering) {
            const isOverlayOp =
              requestedLayerAction === "add_layer" ||
              requestedLayerAction === "replace_layer" ||
              requestedLayerAction === "remove_layer";
            if (isOverlayOp) {
              if (requestedBaseKey && activeState && requestedBaseKey === activeState.settingKey) {
                resolvedBaseSettingKey = activeState.settingKey;
              } else if (requestedBaseKey && knownMap.has(requestedBaseKey)) {
                resolvedBaseSettingKey = requestedBaseKey;
              } else if (activeState?.settingKey) {
                resolvedBaseSettingKey = activeState.settingKey;
              } else {
                // No base set exists yet -> promote to establish_base
                resolvedLayerAction = "establish_base";
              }
            }
          }

          let settingKey =
            progressiveLayering &&
            resolvedBaseSettingKey &&
            resolvedLayerAction &&
            resolvedLayerAction !== "establish_base"
              ? resolvedBaseSettingKey
              : slugifySettingKey(
                  String(raw.settingKey || locationName),
                  `beat_${inputPage.chapterIndex + 1}_${inputPage.sceneIndex}_${inputPage.pageIndex}`,
                );
          // Avoid colliding with an older location key when establishing a distinct NEW base set
          if (
            (!progressiveLayering || resolvedLayerAction === "establish_base") &&
            knownMap.has(settingKey)
          ) {
            settingKey = `${settingKey}_${inputPage.chapterIndex + 1}_${inputPage.pageIndex}`;
          }

          const plotPoint = sanitizeVisualPrompt(String(raw.plotPoint || "")).trim().slice(0, 220);
          const focalVisuals = sanitizeVisualPrompt(String(raw.focalVisuals || "")).trim().slice(0, 260);
          let visualPrompt = sanitizeVisualPrompt(String(raw.visualPrompt || "")).trim();
          let layerKind: ProgressiveLayerKind | undefined;
          let layerId: string | undefined;
          let layerLabel: string | undefined;
          let layerPrompt: string | undefined;

          if (progressiveLayering && resolvedLayerAction) {
            const prevLayers =
              activeState && activeState.settingKey === settingKey && Array.isArray(activeState.activeLayers)
                ? [...activeState.activeLayers]
                : [{ id: "background", kind: "background" as const, label: `${locationName} Base Set` }];

            if (resolvedLayerAction === "establish_base") {
              layerKind = "background";
              layerId = "background";
              layerLabel =
                sanitizeVisualPrompt(String(raw.layerLabel || "")).trim().slice(0, 60) ||
                `${locationName} Base Set`;
              resolvedBaseSettingKey = settingKey;
            } else if (resolvedLayerAction === "remove_layer") {
              const nonBgLayers = prevLayers.filter((l) => l.id !== "background");
              const reqId = slugifyLayerId(String(raw.layerId || ""), "");
              const matched =
                nonBgLayers.find((l) => l.id === reqId) ||
                nonBgLayers[nonBgLayers.length - 1];
              if (!matched) {
                // Nothing to remove -> treat as a clean reuse/establish fallback
                resolvedLayerAction = "establish_base";
                layerKind = "background";
                layerId = "background";
                layerLabel = `${locationName} Base Set`;
                resolvedBaseSettingKey = settingKey;
              } else {
                layerKind = matched.kind;
                layerId = matched.id;
                layerLabel = matched.label;
                layerPrompt = "";
              }
            } else {
              // add_layer or replace_layer
              layerKind = normalizeProgressiveLayerKind(raw.layerKind);
              if (layerKind === "background") {
                // Keep Layer 0 locked when adding overlays unless explicitly replacing background
                layerKind =
                  resolvedLayerAction === "replace_layer"
                    ? "background"
                    : visualKind === "action_illustration"
                      ? "foreground"
                      : "object";
              }
              const defaultId =
                layerKind === "foreground"
                  ? "foreground"
                  : layerKind === "text"
                    ? "text"
                    : slugifyLayerId(String(raw.layerLabel || focalVisuals || "object_1"), "object_1");
              layerId = slugifyLayerId(String(raw.layerId || ""), defaultId);
              layerLabel =
                sanitizeVisualPrompt(String(raw.layerLabel || "")).trim().slice(0, 60) ||
                (layerKind === "foreground"
                  ? "Foreground Action"
                  : layerKind === "text"
                    ? "Text Overlay"
                    : "Story Prop Overlay");
              layerPrompt =
                sanitizeVisualPrompt(String(raw.layerPrompt || "")).trim().slice(0, 800) ||
                sanitizeVisualPrompt(
                  `${plotPoint || focalVisuals || locationName}. Isolated ${layerKind} element aligned to ${locationName}.`,
                ).slice(0, 600);
            }

            if (!visualPrompt) {
              const excerpt = sanitizeVisualPrompt(inputPage.text || "").slice(0, 240);
              const plotAnchor = plotPoint || excerpt || locationName;
              visualPrompt =
                resolvedLayerAction === "establish_base"
                  ? sanitizeVisualPrompt(
                      `Empty locked base stage set of ${locationName}: ${plotAnchor}.${focalVisuals ? ` Key environmental details: ${focalVisuals}.` : ""}${inputPage.backgroundDescription ? ` Setting: ${inputPage.backgroundDescription}.` : ""} ${safeStylePrompt} Widescreen 16:9 empty backdrop framed for progressive foreground overlays, calm lower-third space, no foreground characters, no text, no watermarks.`,
                    )
                  : layerPrompt ||
                    sanitizeVisualPrompt(
                      `Progressive ${layerKind || "foreground"} beat in ${locationName}: ${plotAnchor}.`,
                    );
            }

            let nextActiveLayers: ActiveLayerSummary[] = prevLayers;
            if (resolvedLayerAction === "establish_base") {
              nextActiveLayers = [
                { id: "background", kind: "background", label: layerLabel || `${locationName} Base Set` },
              ];
            } else if (resolvedLayerAction === "remove_layer" && layerId) {
              nextActiveLayers = prevLayers.filter((l) => l.id !== layerId);
            } else if (layerId && layerKind) {
              const existingIdx = prevLayers.findIndex((l) => l.id === layerId);
              const entry: ActiveLayerSummary = {
                id: layerId,
                kind: layerKind,
                label: layerLabel || layerId,
              };
              if (existingIdx >= 0) {
                nextActiveLayers = prevLayers.map((l, idx) => (idx === existingIdx ? entry : l));
              } else {
                nextActiveLayers = [...prevLayers.slice(0, 4), entry];
              }
            }

            activeState = {
              settingKey,
              locationName,
              visualKind:
                resolvedLayerAction === "establish_base"
                  ? "environment"
                  : layerKind === "foreground"
                    ? "action_illustration"
                    : visualKind,
              indoorOutdoor,
              timeOfDay,
              visualSummary: (plotPoint ? `${plotPoint} — ${visualPrompt}` : visualPrompt).slice(0, 180),
              activeLayers: nextActiveLayers,
            };

            if (resolvedLayerAction === "establish_base") {
              knownMap.set(settingKey, {
                settingKey,
                locationName,
                visualKind: "environment",
                indoorOutdoor,
                timeOfDay,
                visualSummary: visualPrompt.slice(0, 180),
              });
            }
          } else {
            if (!visualPrompt) {
              const speakerPrefix =
                inputPage.speaker && inputPage.speaker.trim().toLowerCase() !== "narrator"
                  ? `${sanitizeVisualPrompt(inputPage.speaker)}: `
                  : "";
              const excerpt = sanitizeVisualPrompt(inputPage.text || "").slice(
                0,
                isPerPage ? 340 : 240,
              );
              const plotAnchor = isPerPage
                ? `${speakerPrefix}${excerpt || plotPoint || locationName}`
                : plotPoint || excerpt || locationName;
              visualPrompt =
                visualKind === "action_illustration"
                  ? sanitizeVisualPrompt(
                      `${isPerPage ? "Exact story moment" : "Plot moment"} in ${locationName}: ${plotAnchor}.${focalVisuals ? ` Key visual elements: ${focalVisuals}.` : ""} ${isPerPage ? "Narrowly tailored" : "Dynamic"} widescreen 16:9 Stage View action illustration depicting the figures, expressions, gestures, and dramatic action unfolding${inputPage.backgroundDescription ? `, set in ${inputPage.backgroundDescription}` : ""}. ${safeStylePrompt} Cinematic framing with calm lower-third space for stage dialogue, no text, no watermarks.`,
                    )
                  : sanitizeVisualPrompt(
                      `${isPerPage ? "Exact page" : "Story-specific"} stage view of ${locationName} zeroing in on: ${plotAnchor}.${focalVisuals ? ` Key plot details: ${focalVisuals}.` : ""}${inputPage.backgroundDescription ? ` Setting: ${inputPage.backgroundDescription}.` : ""} ${safeStylePrompt} Widescreen empty environmental backdrop with calm lower-third space for stage dialogue, no foreground characters, no text, no watermarks.`,
                    );
            }

            activeState = {
              settingKey,
              locationName,
              visualKind,
              indoorOutdoor,
              timeOfDay,
              visualSummary: (plotPoint ? `${plotPoint} — ${visualPrompt}` : visualPrompt).slice(0, 180),
            };
            // Register reusable environmental settings in knownLocations (keep one-off action tableaux distinct)
            if (visualKind === "environment") {
              knownMap.set(settingKey, {
                settingKey,
                locationName,
                visualKind,
                indoorOutdoor,
                timeOfDay,
                visualSummary: visualPrompt.slice(0, 180),
              });
            }
          }

          allDecisions.push({
            index: inputPage.index,
            decision: "new",
            changeType: changeType === "hold" ? "location" : changeType,
            visualKind:
              progressiveLayering && resolvedLayerAction === "establish_base"
                ? "environment"
                : visualKind,
            settingKey,
            locationName,
            indoorOutdoor,
            timeOfDay,
            plotPoint: plotPoint || undefined,
            focalVisuals: focalVisuals || undefined,
            reason,
            visualPrompt,
            ...(progressiveLayering && resolvedLayerAction
              ? {
                  layerAction: resolvedLayerAction,
                  layerKind,
                  layerId,
                  layerLabel,
                  layerPrompt: layerPrompt || undefined,
                  baseSettingKey: resolvedBaseSettingKey || settingKey,
                }
              : {}),
          });
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || signal?.aborted) {
        throw createAbortError();
      }
      console.warn(
        `[BackgroundDirector] Gemini chunk analysis failed for ${safeChapterTitle} (offset ${offset}), using deterministic fallback:`,
        err?.message || err,
      );
      usedFallbackHeuristic = true;
      const fallback = buildFallbackTransitionDecisions(
        chunk,
        safeStylePrompt,
        activeState,
        Array.from(knownMap.values()),
        pacing,
        illustrateActionScenes,
        progressiveLayering,
      );
      allDecisions.push(...fallback.decisions);
      activeState = fallback.finalActiveState;
      for (const loc of fallback.knownLocations) {
        if (!knownMap.has(loc.settingKey)) {
          knownMap.set(loc.settingKey, loc);
        }
      }
    }
  }

  return {
    decisions: allDecisions,
    finalActiveState: activeState,
    knownLocations: Array.from(knownMap.values()),
    usedFallbackHeuristic,
  };
}

export interface CraftPlotFocusedBeatPromptParams {
  gAI: GoogleGenAI;
  novelTitle: string;
  author?: string;
  chapterTitle?: string;
  stylePrompt?: string;
  locationName: string;
  indoorOutdoor?: "indoor" | "outdoor" | "mixed";
  timeOfDay?: string;
  visualKind: BackgroundVisualKind;
  currentPlotPoint?: string;
  customDirection?: string;
  precedingSummary?: string;
  characterVisualGuides?: CharacterVisualGuide[];
  coveredPages: Array<{
    label?: string;
    sceneTitle?: string;
    backgroundDescription?: string;
    speaker?: string;
    text: string;
  }>;
  withGeminiRetry: <T>(op: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CraftPlotFocusedBeatPromptResult {
  plotPoint: string;
  focalVisuals: string;
  visualPrompt: string;
}

const BEAT_PROMPT_CRAFT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    plotPoint: {
      type: Type.STRING,
      description:
        "Crisp 1-sentence summary (8-24 words) of the exact plot point, turning point, or dramatic moment represented by these pages.",
    },
    focalVisuals: {
      type: Type.STRING,
      description:
        "2-4 concrete, story-specific props, gestures, spatial elements, or environmental cues pulled directly from the prose.",
    },
    visualPrompt: {
      type: Type.STRING,
      description:
        "Bespoke 2-3 sentence (60-110 word) 16:9 widescreen illustration prompt zeroing directly in on this exact plot point. Front-load the defining narrative focal subject in the first sentence, harmonize with the art style, keep lower-quarter calm for stage dialogue, and include NO text, NO borders, NO watermarks, and NO copyrighted proper names.",
    },
  },
  required: ["plotPoint", "focalVisuals", "visualPrompt"],
};

/**
 * Crafts a bespoke, plot-point-focused Stage View image prompt from the full prose of a single beat.
 */
export async function craftPlotFocusedBeatPrompt(
  params: CraftPlotFocusedBeatPromptParams,
): Promise<CraftPlotFocusedBeatPromptResult> {
  const {
    gAI,
    novelTitle,
    author,
    chapterTitle,
    stylePrompt = "",
    locationName,
    indoorOutdoor = "mixed",
    timeOfDay = "unspecified",
    visualKind,
    currentPlotPoint,
    customDirection,
    precedingSummary,
    characterVisualGuides = [],
    coveredPages,
    withGeminiRetry,
    signal,
    timeoutMs = DEFAULT_CHUNK_TIMEOUT_MS,
  } = params;

  const safeNovelTitle = sanitizeVisualPrompt(novelTitle || "a literary work");
  const safeAuthor = author ? ` by ${sanitizeVisualPrompt(author)}` : "";
  const safeChapterTitle = sanitizeVisualPrompt(chapterTitle || "Chapter");
  const safeLocation = sanitizeVisualPrompt(locationName || "Story Setting");
  const safeStyle = sanitizeVisualPrompt(
    stylePrompt || "Atmospheric classic literary illustration, painterly realism, rich lighting.",
  );

  const characterGuidesBlock =
    visualKind === "action_illustration" && characterVisualGuides.length > 0
      ? `\nCHARACTER VISUAL GUIDES (describe figures purely by visual appearance/attire, NEVER by copyrighted proper names):\n${characterVisualGuides
          .slice(0, 18)
          .map(
            (c) =>
              `- ${sanitizeVisualPrompt(c.name)}: ${sanitizeVisualPrompt(c.description).slice(0, 140)}`,
          )
          .join("\n")}\n`
      : "";

  const proseBlock = coveredPages
    .slice(0, 18)
    .map((p, idx) => {
      const header = [p.label || `Page ${idx + 1}`, p.sceneTitle ? `Scene: "${sanitizeVisualPrompt(p.sceneTitle)}"` : ""]
        .filter(Boolean)
        .join(" | ");
      const speakerPrefix = p.speaker ? `${sanitizeVisualPrompt(p.speaker)}: ` : "";
      const text = sanitizeVisualPrompt(p.text || "").slice(0, 600);
      return `[${header}]\n${speakerPrefix}${text}`;
    })
    .join("\n\n");

  const modeRule =
    visualKind === "action_illustration"
      ? `VISUAL MODE: STAGE VIEW ACTION ILLUSTRATION — Depict the live figures/characters actively enacting this exact plot point in cinematic 16:9 widescreen framing (describe characters by concrete visual traits, period clothing, posture, and expression rather than proper names), showing the decisive action, key props, spatial energy, and environment.`
      : `VISUAL MODE: STORY-CHARGED ENVIRONMENT BACKDROP — Compose an atmospheric 16:9 widescreen setting with NO foreground character portraits blocking sprite slots, yet ZERO IN unmistakably on THIS exact plot point using the specific corner/vantage point, telltale props/evidence/objects, doorway/window framing, weather, and dramatic lighting directly described in the prose.`;

  const systemInstruction = `You are an expert literary art director crafting a single bespoke 16:9 widescreen illustration prompt for "${safeNovelTitle}"${safeAuthor}.
Your single priority is PLOT-POINT SPECIFICITY: the resulting image must unmistakably represent the exact story beat happening in these pages — NEVER a generic room, generic street, or stock landscape.

RULES:
1. ${modeRule}
2. Read ALL pages in this beat together and isolate the single strongest visual turning point or story moment ("plotPoint") and its concrete story-specific cues ("focalVisuals").
3. Front-load that exact plot centerpiece in the VERY FIRST sentence of "visualPrompt" (60–110 words total, 2–3 concrete painterly sentences) so diffusion models (FLUX / Gemini Image) lock onto the story moment immediately.
4. Respect indoor/outdoor truth strictly (${indoorOutdoor}) and time/lighting (${timeOfDay}). Do not invent exterior vistas if indoors.
5. Frame the focal plot subject in the upper/middle two-thirds with calmer depth in the bottom quarter so Stage View dialogue hugging the bottom never obscures it.
6. Harmonize with the book's Art Style without letting style notes contradict the scene's physical reality. Zero text, zero speech bubbles, zero watermarks, zero borders, zero copyrighted proper names.`;

  const userPrompt = `Chapter: ${safeChapterTitle}
Location: ${safeLocation} (${indoorOutdoor}, ${timeOfDay})
Art Style: ${safeStyle}
${currentPlotPoint ? `Current Plot Point Summary: ${sanitizeVisualPrompt(currentPlotPoint)}` : ""}
${precedingSummary ? `Immediately Preceding Story Context: ${sanitizeVisualPrompt(precedingSummary).slice(0, 320)}` : ""}
${customDirection ? `Art Director Note (prioritize this): ${sanitizeVisualPrompt(customDirection).slice(0, 320)}` : ""}
${characterGuidesBlock}
EXACT PROSE COVERED BY THIS BEAT (${coveredPages.length} ${coveredPages.length === 1 ? "page" : "pages"}):
${proseBlock}`;

  const response = await withGeminiRetry(
    () =>
      runWithTimeoutAndAbort(
        () =>
          gAI.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: userPrompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: BEAT_PROMPT_CRAFT_SCHEMA,
            },
          }),
        timeoutMs,
        signal,
      ),
    2,
  );

  const rawText = String(response.text || "").trim();
  const parsed = JSON.parse(rawText) as {
    plotPoint?: string;
    focalVisuals?: string;
    visualPrompt?: string;
  };

  const plotPoint = sanitizeVisualPrompt(String(parsed?.plotPoint || currentPlotPoint || safeLocation))
    .trim()
    .slice(0, 220);
  const focalVisuals = sanitizeVisualPrompt(String(parsed?.focalVisuals || ""))
    .trim()
    .slice(0, 260);
  const visualPrompt = sanitizeVisualPrompt(String(parsed?.visualPrompt || "")).trim();

  if (!visualPrompt) {
    throw new Error("Gemini returned an empty plot-focused prompt.");
  }

  return {
    plotPoint,
    focalVisuals,
    visualPrompt,
  };
}
