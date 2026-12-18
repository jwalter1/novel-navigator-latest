import { apiFetch as fetch } from "./apiAuthFetch";
import type { Chapter, Novel } from "../types";
import {
  checkS3Exists,
  compositeStageImageLayers,
  decomposeStageImageLayers,
  deleteS3Object,
  editStageImageLayer,
  executeProgressiveStageLayerStep,
  generateImageDetailed,
  getS3Metadata,
  isArchivedOrInternalKey,
  reviewAndAutoFixStageBeatWithDirector,
  uploadMetadata,
  uploadMetadataWithHistory,
  uploadToS3,
  type ImageReferenceSpec,
  type ProgressiveLayerAction,
  type StageImageLayer,
  type StageLayerKind,
} from "../services/imageService";
import { deleteFromCache } from "../services/cacheService";
import { addErrorBreadcrumb, reportClientError } from "../services/errorRepositoryService";
import { getDeterministicPageKey } from "./resolutionUtils";

export type { ProgressiveLayerAction, StageImageLayer, StageLayerKind };

export type BackgroundPacingMode = "focused" | "balanced" | "cinematic" | "per_page";

export type BackgroundVisualKind = "environment" | "action_illustration";

export type StageImageModelPreset =
  | "cloudflare_flux"
  | "meta_muse_image"
  | "meta_muse_image_2"
  | "gemini_nano_banana_2"
  | "gemini_flash_image"
  | "openai_gpt_image_flare"
  | "gemini_nano_banana_3";

export interface StageImageModelPresetMeta {
  id: StageImageModelPreset;
  label: string;
  shortLabel: string;
  provider: "cloudflare" | "gemini" | "meta" | "openai";
  model: string;
  imageSize?: "1K" | "2K" | "4K";
  quality?: "low" | "medium" | "high";
  costPerImageUsd: number;
  supportsReferenceGrounding: boolean;
  maxStyleRefs: number;
  maxCharacterRefs: number;
  supportsContinuityRef: boolean;
  maxContinuityRefs: number;
  supportsConversationalRefinement?: boolean;
  supportsLayeredOutput?: boolean;
  summary: string;
}

export const STAGE_IMAGE_MODEL_PRESETS: Record<
  StageImageModelPreset,
  StageImageModelPresetMeta
> = {
  cloudflare_flux: {
    id: "cloudflare_flux",
    label: "Cloudflare FLUX.1 Schnell (~$0.0006/img)",
    shortLabel: "Cloudflare FLUX.1",
    provider: "cloudflare",
    model: "@cf/black-forest-labs/flux-1-schnell",
    costPerImageUsd: 0.0006,
    supportsReferenceGrounding: false,
    maxStyleRefs: 0,
    maxCharacterRefs: 0,
    supportsContinuityRef: false,
    maxContinuityRefs: 0,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: false,
    summary: "Fastest & lowest cost. Text-only (no style or character reference images).",
  },
  meta_muse_image: {
    id: "meta_muse_image",
    label: "Meta Muse Image 1 (~$0.01/img · Multi-Ref Storyboard)",
    shortLabel: "Meta Muse Image 1",
    provider: "meta",
    model: "muse-image-1.0",
    costPerImageUsd: 0.01,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 5,
    supportsContinuityRef: true,
    maxContinuityRefs: 2,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: false,
    summary:
      "Multi-reference storyboard consistency at ~$0.01/img: up to 4 style guide assets + up to 2 prior storyboard frames + up to 5 character likeness sprites.",
  },
  meta_muse_image_2: {
    id: "meta_muse_image_2",
    label: "Meta Muse Image 2 (~$0.01/img · Multi-Ref)",
    shortLabel: "Meta Muse Image 2",
    provider: "meta",
    model: "muse-image-2.0",
    costPerImageUsd: 0.01,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 4,
    supportsContinuityRef: true,
    maxContinuityRefs: 2,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: false,
    summary: "Image generation and edits with up to 10 reference images.",
  },
  gemini_nano_banana_2: {
    id: "gemini_nano_banana_2",
    label: "Nano Banana 2 (~$0.039/img · Fast Style + Character Refs)",
    shortLabel: "Nano Banana 2",
    provider: "gemini",
    model: "gemini-3.1-flash-lite-image",
    costPerImageUsd: 0.039,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 3,
    supportsContinuityRef: true,
    maxContinuityRefs: 1,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: false,
    summary:
      "Fast, economical Nano Banana 2 (Flash Lite Image) with multi-asset style guides (up to 4), scene continuity & up to 3 character likeness portraits.",
  },
  gemini_flash_image: {
    id: "gemini_flash_image",
    label: "Gemini Flash Image (~$0.039/img · Style + Character Refs)",
    shortLabel: "Gemini Flash Image",
    provider: "gemini",
    model: "gemini-3.1-flash-lite-image",
    costPerImageUsd: 0.039,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 3,
    supportsContinuityRef: true,
    maxContinuityRefs: 1,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: false,
    summary: "Multimodal style guide (up to 4 assets), scene continuity & up to 3 character likeness portraits.",
  },
  openai_gpt_image_flare: {
    id: "openai_gpt_image_flare",
    label: "GPT Image 2.5 Flare (~$0.045/img · Complex + Iterative Refine)",
    shortLabel: "GPT Image 2.5 Flare",
    provider: "openai",
    model: "gpt-image-2.5-flare",
    quality: "high",
    costPerImageUsd: 0.045,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 3,
    supportsContinuityRef: true,
    maxContinuityRefs: 1,
    supportsConversationalRefinement: true,
    supportsLayeredOutput: false,
    summary:
      "Complex instruction following with multi-asset style guide grounding and multi-turn conversational refinement directly on each beat.",
  },
  gemini_nano_banana_3: {
    id: "gemini_nano_banana_3",
    label: "Nano Banana 3 HD (~$0.134/img · Best Likeness + FG/BG/Text Layers)",
    shortLabel: "Nano Banana 3 HD",
    provider: "gemini",
    model: "gemini-nano-banana-3",
    imageSize: "1K",
    costPerImageUsd: 0.134,
    supportsReferenceGrounding: true,
    maxStyleRefs: 4,
    maxCharacterRefs: 4,
    supportsContinuityRef: true,
    maxContinuityRefs: 1,
    supportsConversationalRefinement: false,
    supportsLayeredOutput: true,
    summary:
      "Highest fidelity 1K HD with multi-asset style guides, multi-character likeness, and native Background / Foreground / Text layer decomposition for zero-degradation follow-up edits.",
  },
};

export interface CharacterSpriteRefInfo {
  id: string;
  name: string;
  description: string;
  s3Key: string;
}

export type StyleGuideAssetCategory =
  | "cover"
  | "chapter"
  | "scene"
  | "page"
  | "background"
  | "other";

export interface StyleAnchorRefInfo {
  label: string;
  s3Key?: string;
  staticCoverPath?: string;
  category?: StyleGuideAssetCategory;
  previewUrl?: string;
  novelId?: string;
  description?: string;
}

export type BackgroundTransitionChangeType =
  | "opening"
  | "location"
  | "action_shift"
  | "time_or_weather"
  | "return_to_location"
  | "hold";

export interface StoryPageDescriptor {
  index: number;
  chapterIndex: number;
  sceneIndex: number;
  pageIndex: number;
  sceneId: string;
  sceneTitle: string;
  chapterTitle: string;
  pageKey: string;
  label: string;
  speaker?: string;
  backgroundDescription?: string;
  text: string;
  textPreview: string;
  isIntroScene: boolean;
}

export interface ServerAnalyzedPageDecision {
  index: number;
  decision: "new" | "reuse" | "hold";
  changeType: BackgroundTransitionChangeType;
  visualKind?: BackgroundVisualKind;
  settingKey: string;
  locationName: string;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  plotPoint?: string;
  focalVisuals?: string;
  reason: string;
  visualPrompt?: string;
  reuseSettingKey?: string;
  layerAction?: ProgressiveLayerAction;
  layerKind?: StageLayerKind;
  layerId?: string;
  layerLabel?: string;
  layerPrompt?: string;
  baseSettingKey?: string;
}

export interface ServerActiveVisualState {
  settingKey: string;
  locationName: string;
  visualKind?: BackgroundVisualKind;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  visualSummary: string;
  anchorPageKey?: string;
  activeLayers?: Array<{ id: string; kind: StageLayerKind; label: string }>;
  preGenerated?: boolean;
  hasLayers?: boolean;
}

export interface PreGeneratedLocationAsset {
  settingKey: string;
  locationName: string;
  visualKind: BackgroundVisualKind;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  visualSummary: string;
  assetUrl: string;
  s3Key: string;
  anchorPageKey?: string;
  sourceLabel: string;
  layers?: StageImageLayer[];
}

export interface BackgroundBeatPlan {
  id: string;
  anchorPage: StoryPageDescriptor;
  coveredPages: StoryPageDescriptor[];
  decision: "new" | "reuse";
  changeType: Exclude<BackgroundTransitionChangeType, "hold">;
  visualKind: BackgroundVisualKind;
  settingKey: string;
  locationName: string;
  indoorOutdoor: "indoor" | "outdoor" | "mixed";
  timeOfDay: string;
  plotPoint?: string;
  focalVisuals?: string;
  reason: string;
  visualPrompt: string;
  reuseSourceBeatId?: string;
  existingAnchorUrl?: string;
  recycledAssetUrl?: string;
  recycledAssetS3Key?: string;
  recycledFromLabel?: string;
  recycledLayers?: StageImageLayer[];
  lockedPrefix?: boolean;
  layerAction?: ProgressiveLayerAction;
  layerKind?: StageLayerKind;
  layerId?: string;
  layerLabel?: string;
  layerPrompt?: string;
  baseSettingKey?: string;
  baseSourceBeatId?: string;
}

export interface BackgroundStoryboardPlan {
  novelId: string;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  pacing: BackgroundPacingMode;
  allowLocationReuse: boolean;
  illustrateActionScenes: boolean;
  progressiveLayering?: boolean;
  recycledAssetsEnabled?: boolean;
  lastRewindFromBeatIndex?: number;
  lastRewindDirection?: string;
  totalPages: number;
  beats: BackgroundBeatPlan[];
  usedFallbackHeuristic: boolean;
  analyzedAt: string;
}

export interface BackgroundStoryboardStats {
  totalPages: number;
  totalBeats: number;
  uniqueNewBeats: number;
  actionIllustrationBeats: number;
  progressiveLayerBeats: number;
  zeroCostCompositeBeats: number;
  imagesToGenerate: number;
  existingAnchorReuses: number;
  returningLocationReuses: number;
  recycledPreGeneratedCount: number;
  heldPagesCount: number;
  savingsPct: number;
  estimatedCloudflareUsd: number;
  estimatedMetaMuseUsd: number;
  estimatedGeminiUsd: number;
  estimatedGptImageFlareUsd: number;
  estimatedNanoBanana3Usd: number;
}

export type HarnessErrorCategory =
  | "fatal_auth_or_config"
  | "fatal_quota_exhausted"
  | "transient_retryable"
  | "beat_content_or_prompt"
  | "dependency_missing"
  | "unknown";

export interface ClassifiedHarnessError {
  category: HarnessErrorCategory;
  retryable: boolean;
  haltImmediately: boolean;
  httpStatus?: number;
  summary: string;
  rawMessage: string;
}

export interface StoryboardRunLogEntry {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "error" | "success";
  phase: "analysis" | "execution" | "retry" | "qa" | "checkpoint" | "halt" | "patch";
  beatId?: string;
  beatLabel?: string;
  locationName?: string;
  layerAction?: ProgressiveLayerAction;
  status?: BeatExecutionProgress["status"];
  httpStatus?: number;
  errorCategory?: HarnessErrorCategory;
  attempt?: number;
  durationMs?: number;
  message: string;
  errorDetail?: string;
}

export type StoryboardRunStatus =
  | "planned"
  | "running"
  | "halted"
  | "completed_with_errors"
  | "completed"
  | "cancelled";

export interface BeatExecutionProgress {
  beatId: string;
  label: string;
  locationName: string;
  coveredCount: number;
  status: "pending" | "generating" | "success" | "reused" | "skipped" | "error";
  message?: string;
  responseId?: string;
  s3Path?: string;
  assetUrl?: string;
  turnCount?: number;
  layers?: StageImageLayer[];
  qaCritique?: string;
  qaAutoFixed?: boolean;
  errorCategory?: HarnessErrorCategory;
  httpStatus?: number;
  attempts?: number;
  durationMs?: number;
  updatedAt?: string;
}

export interface StoryboardRunCheckpoint {
  version: 1;
  savedAt: string;
  novelId: string;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  modelPreset: StageImageModelPreset;
  progressiveLayering: boolean;
  enableDirectorQa: boolean;
  enableReferenceGrounding: boolean;
  selectedStyleAnchors?: StyleAnchorRefInfo[];
  runStatus: StoryboardRunStatus;
  haltReason?: string;
  haltCategory?: HarnessErrorCategory;
  haltedAtBeatId?: string;
  plan: BackgroundStoryboardPlan;
  beatProgressMap: Record<string, BeatExecutionProgress>;
  logs: StoryboardRunLogEntry[];
}

const MAX_CHECKPOINT_LOGS = 250;

export function getStoryboardCheckpointS3Key(
  novelId: string,
  assetFilter: "abridged" | "unabridged",
  chapterFilter: string,
): string {
  const safeChapter = String(chapterFilter || "all").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `novels/${novelId}/storyboards/${assetFilter}_ch_${safeChapter}.checkpoint.json`;
}

function getStoryboardCheckpointStorageKey(
  novelId: string,
  assetFilter: "abridged" | "unabridged",
  chapterFilter: string,
): string {
  return `chronicle_storyboard_checkpoint:${novelId}:${assetFilter}:${chapterFilter || "all"}`;
}

/**
 * Classifies API/generation errors so the harness knows whether to retry with backoff,
 * skip a single problematic prompt, or trip the circuit breaker immediately to prevent wasted calls.
 */
export function classifyHarnessApiError(err: unknown): ClassifiedHarnessError {
  const anyErr = err as any;
  const rawMessage = String(anyErr?.message || err || "Unknown image generation error").trim();
  const statusFromField =
    typeof anyErr?.status === "number"
      ? anyErr.status
      : typeof anyErr?.statusCode === "number"
        ? anyErr.statusCode
        : undefined;
  const statusFromTextMatch = rawMessage.match(/\bHTTP\s+(\d{3})\b|\bstatus(?:\s+code)?[:\s]+(\d{3})\b/i);
  const httpStatus =
    statusFromField ??
    (statusFromTextMatch ? Number(statusFromTextMatch[1] || statusFromTextMatch[2]) : undefined);

  // 1. Fatal auth / missing credential / billing / permission errors -> halt immediately (0 retries)
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    /api[_\s-]*(key|token)\s*(is\s*)?(missing|invalid|not\s*valid|expired|not\s*configured)|unauthorized|forbidden|permission[_\s-]?denied|billing|payment\s*required|account\s*(suspended|disabled)|credentials?\s*(missing|not\s*configured)|admin\s*privileges/i.test(
      rawMessage,
    )
  ) {
    return {
      category: "fatal_auth_or_config",
      retryable: false,
      haltImmediately: true,
      httpStatus,
      summary: "Authentication, billing, or API credential error — halted to avoid wasted calls.",
      rawMessage,
    };
  }

  // 1b. Fatal server runtime / missing binary / broken environment errors -> halt immediately (0 retries)
  if (
    /\bENOENT\b|\bspawn\s+\S+|\bEACCES\b|\bENOSPC\b|\bEROFS\b|command\s+not\s+found|executable\s+not\s+found|cannot\s+find\s+module|module\s+not\s+found|client\s+not\s+initialized|service\s+not\s+configured/i.test(
      rawMessage,
    )
  ) {
    return {
      category: "fatal_auth_or_config",
      retryable: false,
      haltImmediately: true,
      httpStatus,
      summary: "Server runtime or missing dependency error — halted immediately to prevent wasted calls.",
      rawMessage,
    };
  }

  // 2. Rate-limit / quota exhaustion -> retry transient bursts, halt run if quota remains exhausted
  if (
    httpStatus === 429 ||
    /quota|rate\s*limit|too\s*many\s*requests|resource[_\s-]?exhausted|insufficient[_\s-]?quota/i.test(
      rawMessage,
    )
  ) {
    const clearlyHardExhausted = /insufficient[_\s-]?quota|daily\s*quota|monthly\s*quota|spending\s*cap|credit\s*balance/i.test(
      rawMessage,
    );
    return {
      category: "fatal_quota_exhausted",
      retryable: !clearlyHardExhausted,
      haltImmediately: clearlyHardExhausted,
      httpStatus: httpStatus ?? 429,
      summary: clearlyHardExhausted
        ? "API quota or credit cap exhausted — halted immediately."
        : "API rate limit / quota pressure hit — will retry with backoff and halt if exhausted.",
      rawMessage,
    };
  }

  // 3. Transient server / network / timeout errors -> retryable with exponential backoff
  if (
    httpStatus === 408 ||
    httpStatus === 500 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504 ||
    /failed\s*to\s*fetch|network\s*error|timeout|timed?\s*out|econnreset|etimedout|socket\s*hang\s*up|temporarily\s*unavailable|service\s*unavailable|overloaded|internal\s*server\s*error|bad\s*gateway|gateway\s*timeout/i.test(
      rawMessage,
    )
  ) {
    return {
      category: "transient_retryable",
      retryable: true,
      haltImmediately: false,
      httpStatus,
      summary: "Transient server or network interruption — retrying with exponential backoff.",
      rawMessage,
    };
  }

  // 4. Single-beat content / safety / prompt rejection -> do not waste retries on identical prompt
  if (
    httpStatus === 400 ||
    httpStatus === 422 ||
    /safety|blocked|policy|prohibited|harm|filtered|recitation|did\s*not\s*return\s*(an?\s*)?(image|layer|base)|content\s*filter|invalid\s*prompt/i.test(
      rawMessage,
    )
  ) {
    return {
      category: "beat_content_or_prompt",
      retryable: false,
      haltImmediately: false,
      httpStatus,
      summary: "Prompt or output blocked for this beat — skipped retries; edit prompt and retry beat.",
      rawMessage,
    };
  }

  return {
    category: "unknown",
    retryable: true,
    haltImmediately: false,
    httpStatus,
    summary: "Unexpected API error.",
    rawMessage,
  };
}

export function createRunLogEntry(
  input: Omit<StoryboardRunLogEntry, "id" | "timestamp">,
): StoryboardRunLogEntry {
  return {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...input,
  };
}

export async function saveStoryboardCheckpoint(
  checkpoint: StoryboardRunCheckpoint,
): Promise<boolean> {
  const trimmed: StoryboardRunCheckpoint = {
    ...checkpoint,
    savedAt: new Date().toISOString(),
    logs: checkpoint.logs.slice(-MAX_CHECKPOINT_LOGS),
  };

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(
        getStoryboardCheckpointStorageKey(
          trimmed.novelId,
          trimmed.assetFilter,
          trimmed.chapterFilter,
        ),
        JSON.stringify(trimmed),
      );
    }
  } catch {
    // localStorage quota or private mode is non-fatal
  }

  try {
    const s3Key = getStoryboardCheckpointS3Key(
      trimmed.novelId,
      trimmed.assetFilter,
      trimmed.chapterFilter,
    );
    await uploadMetadata(s3Key, trimmed);
    return true;
  } catch (err) {
    console.warn("[BackgroundHarness] Failed to persist storyboard checkpoint to S3:", err);
    return false;
  }
}

export async function loadStoryboardCheckpoint(
  novelId: string,
  assetFilter: "abridged" | "unabridged",
  chapterFilter: string,
): Promise<StoryboardRunCheckpoint | null> {
  let localCandidate: StoryboardRunCheckpoint | null = null;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(
        getStoryboardCheckpointStorageKey(novelId, assetFilter, chapterFilter),
      );
      if (raw) {
        const parsed = JSON.parse(raw) as StoryboardRunCheckpoint;
        if (parsed && parsed.version === 1 && parsed.plan && Array.isArray(parsed.plan.beats)) {
          localCandidate = parsed;
        }
      }
    }
  } catch {
    localCandidate = null;
  }

  let s3Candidate: StoryboardRunCheckpoint | null = null;
  try {
    const s3Key = getStoryboardCheckpointS3Key(novelId, assetFilter, chapterFilter);
    const fetched = await getS3Metadata(s3Key, Date.now());
    if (fetched && fetched.version === 1 && fetched.plan && Array.isArray(fetched.plan.beats)) {
      s3Candidate = fetched as StoryboardRunCheckpoint;
    }
  } catch {
    s3Candidate = null;
  }

  if (s3Candidate && localCandidate) {
    const s3Ts = Date.parse(s3Candidate.savedAt || "") || 0;
    const localTs = Date.parse(localCandidate.savedAt || "") || 0;
    return localTs > s3Ts ? localCandidate : s3Candidate;
  }
  return s3Candidate || localCandidate;
}

export async function clearStoryboardCheckpoint(
  novelId: string,
  assetFilter: "abridged" | "unabridged",
  chapterFilter: string,
): Promise<void> {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(
        getStoryboardCheckpointStorageKey(novelId, assetFilter, chapterFilter),
      );
    }
  } catch {
    // Ignore storage failures
  }
  try {
    const s3Key = getStoryboardCheckpointS3Key(novelId, assetFilter, chapterFilter);
    await deleteS3Object(s3Key);
  } catch {
    // Checkpoint may not exist on S3 yet
  }
}

export function getMissingOrFailedBeatIds(
  plan: BackgroundStoryboardPlan,
  beatProgressMap: Record<string, BeatExecutionProgress>,
): string[] {
  const missing: string[] = [];
  for (const beat of plan.beats) {
    const prog = beatProgressMap[beat.id];
    const isCompleted =
      prog &&
      (prog.status === "success" || prog.status === "reused" || prog.status === "skipped");
    if (!isCompleted) {
      missing.push(beat.id);
    }
  }
  return missing;
}

export function buildRunDiagnosticsReport(params: {
  novelId: string;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  modelPreset: StageImageModelPreset;
  progressiveLayering: boolean;
  enableDirectorQa: boolean;
  plan: BackgroundStoryboardPlan | null;
  beatProgressMap: Record<string, BeatExecutionProgress>;
  logs: StoryboardRunLogEntry[];
  haltReason?: string;
  haltCategory?: HarnessErrorCategory;
}): Record<string, any> {
  const {
    novelId,
    assetFilter,
    chapterFilter,
    modelPreset,
    progressiveLayering,
    enableDirectorQa,
    plan,
    beatProgressMap,
    logs,
    haltReason,
    haltCategory,
  } = params;

  const errorCountsByCategory: Record<string, number> = {};
  const errorCountsByHttpStatus: Record<string, number> = {};
  for (const entry of logs) {
    if (entry.level === "error" || entry.phase === "retry" || entry.phase === "halt") {
      if (entry.errorCategory) {
        errorCountsByCategory[entry.errorCategory] =
          (errorCountsByCategory[entry.errorCategory] || 0) + 1;
      }
      if (typeof entry.httpStatus === "number") {
        const k = String(entry.httpStatus);
        errorCountsByHttpStatus[k] = (errorCountsByHttpStatus[k] || 0) + 1;
      }
    }
  }

  const beats = (plan?.beats || []).map((beat) => {
    const prog = beatProgressMap[beat.id];
    return {
      beatId: beat.id,
      label: beat.anchorPage.label,
      locationName: beat.locationName,
      decision: beat.decision,
      layerAction: beat.layerAction,
      layerId: beat.layerId,
      layerKind: beat.layerKind,
      status: prog?.status || "pending",
      httpStatus: prog?.httpStatus,
      errorCategory: prog?.errorCategory,
      attempts: prog?.attempts,
      durationMs: prog?.durationMs,
      qaAutoFixed: prog?.qaAutoFixed,
      qaCritique: prog?.qaCritique,
      message: prog?.message,
      s3Path: prog?.s3Path,
    };
  });

  return {
    exportedAt: new Date().toISOString(),
    novelId,
    assetFilter,
    chapterFilter,
    modelPreset,
    progressiveLayering,
    enableDirectorQa,
    haltReason,
    haltCategory,
    totals: {
      totalBeats: beats.length,
      succeeded: beats.filter((b) => b.status === "success").length,
      reused: beats.filter((b) => b.status === "reused").length,
      skipped: beats.filter((b) => b.status === "skipped").length,
      failed: beats.filter((b) => b.status === "error").length,
      pending: beats.filter((b) => b.status === "pending").length,
    },
    errorCountsByCategory,
    errorCountsByHttpStatus,
    beats,
    logs,
  };
}

export function extractChapterStoryPages(
  novelId: string,
  chapter: Chapter,
  chapterIndex: number,
  novelCharacters?: Novel["characters"],
): StoryPageDescriptor[] {
  const pages: StoryPageDescriptor[] = [];
  let seq = 0;

  chapter.scenes.forEach((scene, sceneIndex) => {
    const isIntroScene = scene.id.startsWith("chapter-") && scene.id.endsWith("-intro");
    const dialogueList = Array.isArray(scene.dialogue) ? scene.dialogue : [];

    if (dialogueList.length === 0) {
      const pageKey = getDeterministicPageKey(novelId, chapterIndex, sceneIndex, 0);
      const fallbackText = scene.title || chapter.title || "";
      pages.push({
        index: seq++,
        chapterIndex,
        sceneIndex,
        pageIndex: 0,
        sceneId: scene.id,
        sceneTitle: scene.title || chapter.title || `Scene ${sceneIndex + 1}`,
        chapterTitle: chapter.title || `Chapter ${chapterIndex + 1}`,
        pageKey,
        label: `Ch ${chapterIndex + 1} Sc ${sceneIndex} Pg 0`,
        backgroundDescription: scene.backgroundDescription,
        text: fallbackText,
        textPreview: fallbackText.slice(0, 140),
        isIntroScene,
      });
      return;
    }

    dialogueList.forEach((entry, pageIndex) => {
      const pageKey = getDeterministicPageKey(novelId, chapterIndex, sceneIndex, pageIndex);
      const text = String(entry?.text || "").trim();
      const charId = entry?.characterId;
      const speaker =
        charId && charId !== "narrator"
          ? novelCharacters?.[charId]?.name || charId
          : undefined;
      pages.push({
        index: seq++,
        chapterIndex,
        sceneIndex,
        pageIndex,
        sceneId: scene.id,
        sceneTitle: scene.title || chapter.title || `Scene ${sceneIndex + 1}`,
        chapterTitle: chapter.title || `Chapter ${chapterIndex + 1}`,
        pageKey,
        label: `Ch ${chapterIndex + 1} Sc ${sceneIndex} Pg ${pageIndex}`,
        speaker,
        backgroundDescription: scene.backgroundDescription,
        text,
        textPreview: text.slice(0, 140),
        isIntroScene,
      });
    });
  });

  return pages;
}

/**
 * Compiles flat per-page transition decisions into contiguous visual beats,
 * linking "hold" pages onto the active beat and linking "reuse" beats to the
 * original "new" beat that established that settingKey.
 */
export function compileDecisionsIntoBeats(
  pages: StoryPageDescriptor[],
  decisions: ServerAnalyzedPageDecision[],
  existingBeats: BackgroundBeatPlan[] = [],
  existingAnchorUrlByPageKey?: Map<string, string>,
  recycledAssetsBySettingKey?: Map<string, PreGeneratedLocationAsset>,
): BackgroundBeatPlan[] {
  const beats: BackgroundBeatPlan[] = existingBeats.map((b) => ({
    ...b,
    coveredPages: [...b.coveredPages],
  }));

  const firstNewBeatBySettingKey = new Map<string, BackgroundBeatPlan>();
  for (const beat of beats) {
    if (beat.decision === "new" && !firstNewBeatBySettingKey.has(beat.settingKey)) {
      firstNewBeatBySettingKey.set(beat.settingKey, beat);
    }
  }

  const decisionByIndex = new Map<number, ServerAnalyzedPageDecision>();
  for (const d of decisions) {
    decisionByIndex.set(d.index, d);
  }

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const dec = decisionByIndex.get(page.index) || decisions[i];
    const currentBeat = beats[beats.length - 1] || null;

    if (!dec) {
      if (currentBeat) {
        currentBeat.coveredPages.push(page);
      }
      continue;
    }

    if (dec.decision === "hold" && currentBeat) {
      currentBeat.coveredPages.push(page);
      continue;
    }

    if (dec.decision === "reuse") {
      const targetKey = dec.reuseSettingKey || dec.settingKey;
      const sourceBeat = firstNewBeatBySettingKey.get(targetKey);
      // If returning immediately to the exact same active beat, simply hold it
      if (
        sourceBeat &&
        currentBeat &&
        (currentBeat.id === sourceBeat.id || currentBeat.reuseSourceBeatId === sourceBeat.id)
      ) {
        currentBeat.coveredPages.push(page);
        continue;
      }
      if (sourceBeat) {
        beats.push({
          id: `beat_${page.pageKey}`,
          anchorPage: page,
          coveredPages: [page],
          decision: "reuse",
          changeType: "return_to_location",
          visualKind: sourceBeat.visualKind || "environment",
          settingKey: sourceBeat.settingKey,
          locationName: dec.locationName || sourceBeat.locationName,
          indoorOutdoor: dec.indoorOutdoor || sourceBeat.indoorOutdoor,
          timeOfDay: dec.timeOfDay || sourceBeat.timeOfDay,
          plotPoint: dec.plotPoint || sourceBeat.plotPoint,
          focalVisuals: dec.focalVisuals || sourceBeat.focalVisuals,
          reason: dec.reason || `Returns to ${sourceBeat.locationName}.`,
          visualPrompt: sourceBeat.visualPrompt,
          reuseSourceBeatId: sourceBeat.id,
          existingAnchorUrl: existingAnchorUrlByPageKey?.get(page.pageKey),
          layerAction: dec.layerAction || (sourceBeat.layerAction ? "reuse_stack" : undefined),
          layerKind: dec.layerKind,
          layerId: dec.layerId,
          layerLabel: dec.layerLabel,
          baseSettingKey: dec.baseSettingKey || sourceBeat.settingKey,
          baseSourceBeatId: sourceBeat.id,
        });
        continue;
      }

      const recycledAsset = recycledAssetsBySettingKey?.get(targetKey);
      if (recycledAsset) {
        if (
          currentBeat &&
          currentBeat.recycledAssetS3Key &&
          currentBeat.recycledAssetS3Key === recycledAsset.s3Key
        ) {
          currentBeat.coveredPages.push(page);
          continue;
        }
        beats.push({
          id: `beat_${page.pageKey}`,
          anchorPage: page,
          coveredPages: [page],
          decision: "reuse",
          changeType: "return_to_location",
          visualKind: recycledAsset.visualKind || "environment",
          settingKey: recycledAsset.settingKey,
          locationName: dec.locationName || recycledAsset.locationName,
          indoorOutdoor: dec.indoorOutdoor || recycledAsset.indoorOutdoor,
          timeOfDay: dec.timeOfDay || recycledAsset.timeOfDay,
          plotPoint: dec.plotPoint,
          focalVisuals: dec.focalVisuals,
          reason:
            dec.reason ||
            `Recycles pre-generated "${recycledAsset.locationName}" (${recycledAsset.sourceLabel}).`,
          visualPrompt: recycledAsset.visualSummary,
          existingAnchorUrl: existingAnchorUrlByPageKey?.get(page.pageKey) || recycledAsset.assetUrl,
          recycledAssetUrl: recycledAsset.assetUrl,
          recycledAssetS3Key: recycledAsset.s3Key,
          recycledFromLabel: recycledAsset.sourceLabel,
          recycledLayers: recycledAsset.layers,
          layerAction:
            dec.layerAction || (recycledAsset.layers?.length ? "reuse_stack" : undefined),
          layerKind: dec.layerKind,
          layerId: dec.layerId,
          layerLabel: dec.layerLabel,
          baseSettingKey: dec.baseSettingKey || recycledAsset.settingKey,
        });
        continue;
      }
    }

    // Create a new image-generating (or progressive layer) beat
    const visualKind: BackgroundVisualKind =
      dec.visualKind === "action_illustration" ? "action_illustration" : "environment";
    const resolvedBaseSettingKey = dec.baseSettingKey || dec.settingKey || `setting_${page.pageKey}`;
    const baseSourceBeat =
      dec.layerAction && dec.layerAction !== "establish_base"
        ? firstNewBeatBySettingKey.get(resolvedBaseSettingKey)
        : undefined;
    const recycledBaseAsset =
      dec.layerAction && dec.layerAction !== "establish_base" && !baseSourceBeat
        ? recycledAssetsBySettingKey?.get(resolvedBaseSettingKey)
        : undefined;
    const newBeat: BackgroundBeatPlan = {
      id: `beat_${page.pageKey}`,
      anchorPage: page,
      coveredPages: [page],
      decision: "new",
      changeType: dec.changeType === "hold" ? "location" : dec.changeType,
      visualKind,
      settingKey: dec.settingKey || `setting_${page.pageKey}`,
      locationName: dec.locationName || page.sceneTitle || "Story Setting",
      indoorOutdoor: dec.indoorOutdoor || "mixed",
      timeOfDay: dec.timeOfDay || "unspecified",
      plotPoint: dec.plotPoint,
      focalVisuals: dec.focalVisuals,
      reason: dec.reason || "Setting or action transition.",
      visualPrompt:
        (dec.visualPrompt || "").trim() ||
        `${dec.locationName || page.sceneTitle}. ${page.backgroundDescription || page.textPreview}`,
      existingAnchorUrl: existingAnchorUrlByPageKey?.get(page.pageKey),
      ...(recycledBaseAsset
        ? {
            recycledAssetUrl: recycledBaseAsset.assetUrl,
            recycledAssetS3Key: recycledBaseAsset.s3Key,
            recycledFromLabel: recycledBaseAsset.sourceLabel,
            recycledLayers: recycledBaseAsset.layers,
          }
        : {}),
      layerAction: dec.layerAction,
      layerKind: dec.layerKind,
      layerId: dec.layerId,
      layerLabel: dec.layerLabel,
      layerPrompt: dec.layerPrompt,
      baseSettingKey: dec.layerAction ? resolvedBaseSettingKey : undefined,
      baseSourceBeatId: baseSourceBeat?.id,
    };
    beats.push(newBeat);
    if (
      (newBeat.layerAction === "establish_base" || (!newBeat.layerAction && visualKind === "environment")) &&
      !firstNewBeatBySettingKey.has(newBeat.settingKey)
    ) {
      firstNewBeatBySettingKey.set(newBeat.settingKey, newBeat);
    }
  }

  return beats;
}

/**
 * Merges a beat into the immediately preceding beat so its pages hold the previous background.
 * Safely re-points or promotes any later "reuse" beats that referenced the removed beat.
 */
export function mergeBeatWithPrevious(
  plan: BackgroundStoryboardPlan,
  beatId: string,
): BackgroundStoryboardPlan {
  const idx = plan.beats.findIndex((b) => b.id === beatId);
  if (idx <= 0) return plan;

  const prev = plan.beats[idx - 1];
  const target = plan.beats[idx];
  const mergedPrev: BackgroundBeatPlan = {
    ...prev,
    coveredPages: [...prev.coveredPages, ...target.coveredPages],
  };

  const remaining: BackgroundBeatPlan[] = [];
  let promotedReplacementId: string | null = null;

  for (let i = 0; i < plan.beats.length; i++) {
    if (i === idx - 1) {
      remaining.push(mergedPrev);
      continue;
    }
    if (i === idx) continue;

    const beat = plan.beats[i];
    if (beat.decision === "reuse" && beat.reuseSourceBeatId === target.id) {
      if (!promotedReplacementId) {
        promotedReplacementId = beat.id;
        remaining.push({
          ...beat,
          decision: "new",
          changeType: "location",
          reuseSourceBeatId: undefined,
        });
      } else {
        remaining.push({
          ...beat,
          reuseSourceBeatId: promotedReplacementId,
        });
      }
    } else {
      remaining.push(beat);
    }
  }

  return {
    ...plan,
    beats: remaining,
  };
}

/**
 * Converts a "reuse" beat into a fresh "new" background generation beat.
 */
export function convertReuseBeatToFresh(
  plan: BackgroundStoryboardPlan,
  beatId: string,
): BackgroundStoryboardPlan {
  return {
    ...plan,
    beats: plan.beats.map((b) =>
      b.id === beatId && b.decision === "reuse"
        ? {
            ...b,
            decision: "new",
            changeType: "location",
            reuseSourceBeatId: undefined,
            recycledAssetUrl: undefined,
            recycledAssetS3Key: undefined,
            recycledFromLabel: undefined,
            recycledLayers: undefined,
          }
        : b,
    ),
  };
}

export function updateBeatPromptInPlan(
  plan: BackgroundStoryboardPlan,
  beatId: string,
  nextPrompt: string,
): BackgroundStoryboardPlan {
  return {
    ...plan,
    beats: plan.beats.map((b) =>
      b.id === beatId ? { ...b, visualPrompt: nextPrompt } : b,
    ),
  };
}

/**
 * Applies a newly crafted plot-focused prompt (and its extracted plot point + focal cues)
 * to a specific beat in the storyboard plan, promoting reused beats to fresh generation.
 */
export function applyCraftedBeatPromptToPlan(
  plan: BackgroundStoryboardPlan,
  beatId: string,
  crafted: {
    plotPoint?: string;
    focalVisuals?: string;
    visualPrompt: string;
    visualKind?: BackgroundVisualKind;
  },
): BackgroundStoryboardPlan {
  return {
    ...plan,
    beats: plan.beats.map((b) => {
      if (b.id !== beatId) return b;
      const promotedFromReuse = b.decision === "reuse";
      return {
        ...b,
        decision: "new",
        changeType: promotedFromReuse ? "location" : b.changeType,
        reuseSourceBeatId: undefined,
        recycledAssetUrl: promotedFromReuse ? undefined : b.recycledAssetUrl,
        recycledAssetS3Key: promotedFromReuse ? undefined : b.recycledAssetS3Key,
        recycledFromLabel: promotedFromReuse ? undefined : b.recycledFromLabel,
        recycledLayers: promotedFromReuse ? undefined : b.recycledLayers,
        visualKind: crafted.visualKind || b.visualKind,
        plotPoint: crafted.plotPoint?.trim() || b.plotPoint,
        focalVisuals: crafted.focalVisuals?.trim() || b.focalVisuals,
        visualPrompt: crafted.visualPrompt.trim() || b.visualPrompt,
      };
    }),
  };
}

/**
 * Calls `/api/craft-beat-visual-prompt` to synthesize a bespoke, plot-focused stage image
 * prompt grounded in the exact prose of a single storyboard beat's covered pages.
 */
export async function craftPlotFocusedPromptForBeat(params: {
  novelTitle: string;
  author?: string;
  chapterTitle?: string;
  stylePrompt?: string;
  beat: BackgroundBeatPlan;
  visualKindOverride?: BackgroundVisualKind;
  customDirection?: string;
  precedingSummary?: string;
  characterVisualGuides?: { id: string; name: string; description: string }[];
  signal?: AbortSignal;
}): Promise<{
  plotPoint: string;
  focalVisuals: string;
  visualPrompt: string;
}> {
  const {
    novelTitle,
    author,
    chapterTitle,
    stylePrompt,
    beat,
    visualKindOverride,
    customDirection,
    precedingSummary,
    characterVisualGuides,
    signal,
  } = params;

  const res = await fetch("/api/craft-beat-visual-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      novelTitle,
      author,
      chapterTitle: chapterTitle || beat.anchorPage.chapterTitle,
      stylePrompt,
      locationName: beat.locationName,
      indoorOutdoor: beat.indoorOutdoor,
      timeOfDay: beat.timeOfDay,
      visualKind: visualKindOverride || beat.visualKind,
      currentPlotPoint: beat.plotPoint,
      customDirection: customDirection?.trim() || undefined,
      precedingSummary: precedingSummary?.trim() || undefined,
      characterVisualGuides: characterVisualGuides || [],
      coveredPages: beat.coveredPages.map((p) => ({
        label: p.label,
        sceneTitle: p.sceneTitle,
        backgroundDescription: p.backgroundDescription,
        speaker: p.speaker,
        text: p.text,
      })),
    }),
    signal,
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(
      errJson?.message || errJson?.error || "Failed to craft plot-focused stage image prompt",
    );
  }

  const data = await res.json();
  return {
    plotPoint: String(data?.plotPoint || "").trim(),
    focalVisuals: String(data?.focalVisuals || "").trim(),
    visualPrompt: String(data?.visualPrompt || "").trim(),
  };
}

/**
 * Toggles a beat between "environment" backdrop and "action_illustration" Stage View tableau,
 * nudging the visual prompt framing hints cleanly while keeping the user's core description intact.
 */
export function toggleBeatVisualKindInPlan(
  plan: BackgroundStoryboardPlan,
  beatId: string,
): BackgroundStoryboardPlan {
  return {
    ...plan,
    beats: plan.beats.map((b) => {
      if (b.id !== beatId) return b;
      const nextKind: BackgroundVisualKind =
        b.visualKind === "action_illustration" ? "environment" : "action_illustration";
      const basePrompt = b.visualPrompt
        .replace(/\s*Widescreen full-bleed scenic composition with no foreground characters[^.]*\./gi, "")
        .replace(/\s*Dynamic widescreen Stage View action scene illustration[^:]*:\s*/gi, "")
        .trim();
      const updatedPrompt =
        nextKind === "action_illustration"
          ? `Dynamic widescreen Stage View action scene illustration depicting the figures and live physical action: ${basePrompt}`
          : `${basePrompt} Atmospheric empty environmental backdrop with no foreground characters.`;
      return {
        ...b,
        decision: nextKind === "action_illustration" ? "new" : b.decision,
        reuseSourceBeatId: nextKind === "action_illustration" ? undefined : b.reuseSourceBeatId,
        visualKind: nextKind,
        visualPrompt: updatedPrompt,
      };
    }),
  };
}

export function summarizeStoryboardPlan(
  plan: BackgroundStoryboardPlan,
  overwriteExisting: boolean,
): BackgroundStoryboardStats {
  let uniqueNewBeats = 0;
  let actionIllustrationBeats = 0;
  let progressiveLayerBeats = 0;
  let zeroCostCompositeBeats = 0;
  let imagesToGenerate = 0;
  let existingAnchorReuses = 0;
  let returningLocationReuses = 0;
  let recycledPreGeneratedCount = 0;

  for (const beat of plan.beats) {
    if (beat.visualKind === "action_illustration") {
      actionIllustrationBeats += 1;
    }
    if (
      beat.layerAction === "add_layer" ||
      beat.layerAction === "replace_layer" ||
      beat.layerAction === "remove_layer"
    ) {
      progressiveLayerBeats += 1;
    }
    if (beat.recycledAssetUrl) {
      recycledPreGeneratedCount += 1;
    }
    if (beat.decision === "reuse") {
      returningLocationReuses += 1;
    } else if (beat.layerAction === "remove_layer") {
      zeroCostCompositeBeats += 1;
    } else {
      uniqueNewBeats += 1;
      if (!overwriteExisting && beat.existingAnchorUrl) {
        existingAnchorReuses += 1;
      } else {
        imagesToGenerate += 1;
      }
    }
  }

  const heldPagesCount = Math.max(0, plan.totalPages - plan.beats.length);
  const savingsPct =
    plan.totalPages > 0
      ? Math.max(0, Math.round(((plan.totalPages - imagesToGenerate) / plan.totalPages) * 100))
      : 0;

  return {
    totalPages: plan.totalPages,
    totalBeats: plan.beats.length,
    uniqueNewBeats,
    actionIllustrationBeats,
    progressiveLayerBeats,
    zeroCostCompositeBeats,
    imagesToGenerate,
    existingAnchorReuses,
    returningLocationReuses,
    recycledPreGeneratedCount,
    heldPagesCount,
    savingsPct,
    estimatedCloudflareUsd: imagesToGenerate * 0.0006,
    estimatedMetaMuseUsd: imagesToGenerate * 0.01,
    estimatedGeminiUsd: imagesToGenerate * 0.039,
    estimatedGptImageFlareUsd: imagesToGenerate * 0.045,
    estimatedNanoBanana3Usd: imagesToGenerate * 0.134,
  };
}

const CHARACTER_MATCH_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "mrs",
  "mr",
  "miss",
  "ms",
  "dr",
  "sir",
  "lord",
  "lady",
  "old",
  "young",
  "man",
  "woman",
  "boy",
  "girl",
  "count",
  "prince",
  "princess",
  "king",
  "queen",
  "captain",
  "doctor",
  "father",
  "mother",
  "brother",
  "sister",
  "uncle",
  "aunt",
  "narrator",
]);

function normalizeSlugForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts an S3 key from an `/api/s3/get?key=...` asset URL when available.
 */
export function extractS3KeyFromAssetUrl(url?: string): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  const trimmed = url.trim();
  const match = trimmed.match(/[?&]key=([^&]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return undefined;
}

/**
 * Resolves the book's cover image into a server-readable style anchor reference
 * (either an S3 key or a static local `/images/covers/...` path).
 */
export function resolveNovelCoverStyleAnchor(params: {
  novelId: string;
  novelTitle?: string;
  coverImage?: string;
  existingAssets?: { key: string; url: string }[];
}): StyleAnchorRefInfo | null {
  const { novelId, novelTitle, coverImage, existingAssets = [] } = params;
  const label = `${novelTitle || novelId} Cover Style`;

  if (coverImage) {
    const s3KeyFromUrl = extractS3KeyFromAssetUrl(coverImage);
    if (s3KeyFromUrl && /\.(jpe?g|png|webp)$/i.test(s3KeyFromUrl)) {
      return {
        label,
        s3Key: s3KeyFromUrl,
        category: "cover",
        previewUrl: `/api/s3/get?key=${encodeURIComponent(s3KeyFromUrl)}`,
        novelId,
      };
    }
    const cleanPath = coverImage.split("?")[0].trim();
    if (/^\/?images\/covers\/[a-z0-9._-]+\.(jpe?g|png|webp)$/i.test(cleanPath)) {
      const normalized = cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`;
      return {
        label,
        staticCoverPath: normalized,
        category: "cover",
        previewUrl: normalized,
        novelId,
      };
    }
  }

  const coverAsset = existingAssets.find((a) => {
    const lower = a.key.toLowerCase();
    return (
      !lower.includes("_hist_") &&
      /\.(jpe?g|png|webp)$/i.test(lower) &&
      (lower === `novels/${novelId.toLowerCase()}/cover.jpg` ||
        lower === `covers/${novelId.toLowerCase()}.jpg` ||
        lower.endsWith(`/cover.jpg`))
    );
  });
  if (coverAsset) {
    return {
      label,
      s3Key: coverAsset.key,
      category: "cover",
      previewUrl: coverAsset.url || `/api/s3/get?key=${encodeURIComponent(coverAsset.key)}`,
      novelId,
    };
  }

  if (novelId && /^[a-z0-9-]+$/i.test(novelId)) {
    const staticPath = `/images/covers/${novelId}.jpg`;
    return {
      label,
      staticCoverPath: staticPath,
      category: "cover",
      previewUrl: staticPath,
      novelId,
    };
  }

  return null;
}

/**
 * Returns a stable deduplication key for a style guide reference asset.
 */
export function getStyleAnchorKey(anchor: StyleAnchorRefInfo | null | undefined): string {
  if (!anchor) return "";
  if (anchor.s3Key && anchor.s3Key.trim()) return `s3:${anchor.s3Key.trim()}`;
  if (anchor.staticCoverPath && anchor.staticCoverPath.trim()) {
    return `static:${anchor.staticCoverPath.trim()}`;
  }
  return "";
}

/**
 * Resolves a browser-loadable preview URL for a style guide reference asset.
 */
export function resolveStyleAnchorPreviewUrl(
  anchor: StyleAnchorRefInfo | null | undefined,
): string | null {
  if (!anchor) return null;
  if (anchor.previewUrl && anchor.previewUrl.trim()) return anchor.previewUrl.trim();
  if (anchor.s3Key && anchor.s3Key.trim()) {
    return `/api/s3/get?key=${encodeURIComponent(anchor.s3Key.trim())}`;
  }
  if (anchor.staticCoverPath && anchor.staticCoverPath.trim()) {
    return anchor.staticCoverPath.trim();
  }
  return null;
}

function humanizeAssetSlug(raw: string): string {
  return raw
    .replace(/\.(jpe?g|png|webp)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Indexes all eligible stored repository assets for a novel (covers, chapter headers,
 * scene illustrations, stage/page art, and backgrounds) so users can assemble a
 * multi-image visual style guide instead of relying solely on a single cover image.
 */
export function buildStyleGuideAssetCatalog(params: {
  novelId: string;
  novelTitle?: string;
  coverImage?: string;
  novelData?: Novel | null;
  existingAssets?: { key: string; url: string }[];
  assetFilter?: "abridged" | "unabridged";
}): StyleAnchorRefInfo[] {
  const {
    novelId,
    novelTitle,
    coverImage,
    novelData,
    existingAssets = [],
    assetFilter,
  } = params;

  const catalog: StyleAnchorRefInfo[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: StyleAnchorRefInfo | null) => {
    if (!item) return;
    const dedupe = getStyleAnchorKey(item);
    if (!dedupe || seenKeys.has(dedupe)) return;
    seenKeys.add(dedupe);
    catalog.push(item);
  };

  // 1. Default book cover anchor first
  const defaultCover = resolveNovelCoverStyleAnchor({
    novelId,
    novelTitle,
    coverImage,
    existingAssets,
  });
  pushUnique(defaultCover);

  // Build quick lookup maps for human-friendly chapter & scene names
  const chapterTitleBySlug = new Map<string, string>();
  const sceneTitleBySlug = new Map<string, string>();
  if (novelData?.chapters) {
    novelData.chapters.forEach((ch, chIdx) => {
      const chLabel = ch.title ? `Ch ${chIdx + 1}: ${ch.title}` : `Chapter ${chIdx + 1}`;
      chapterTitleBySlug.set(`ch_${chIdx + 1}`, chLabel);
      chapterTitleBySlug.set(`chapter_${chIdx + 1}`, chLabel);
      chapterTitleBySlug.set(`chapter-${chIdx + 1}`, chLabel);
      if (ch.id !== undefined && ch.id !== null) {
        chapterTitleBySlug.set(String(ch.id).toLowerCase(), chLabel);
      }
      ch.scenes.forEach((sc, scIdx) => {
        const scLabel = sc.title
          ? `Ch ${chIdx + 1} · ${sc.title}`
          : `Ch ${chIdx + 1} · Scene ${scIdx + 1}`;
        if (sc.id !== undefined && sc.id !== null) {
          sceneTitleBySlug.set(String(sc.id).toLowerCase(), scLabel);
        }
        sceneTitleBySlug.set(`ch${chIdx + 1}_sc${scIdx + 1}`, scLabel);
        sceneTitleBySlug.set(`ch_${chIdx + 1}_sc_${scIdx + 1}`, scLabel);
      });
    });
  }

  // 2. Categorize all stored repository image assets (excluding sprites, history backups, and internal layer cutouts)
  const categorized: StyleAnchorRefInfo[] = [];
  for (const asset of existingAssets) {
    const key = (asset?.key || "").trim();
    if (!key) continue;
    const lower = key.toLowerCase();
    if (
      !/\.(jpe?g|png|webp)$/i.test(lower) ||
      isArchivedOrInternalKey(key) ||
      lower.includes("/sprites/") ||
      lower.includes("/sprite/") ||
      lower.includes("/characters/")
    ) {
      continue;
    }

    // If an edition filter is set, prioritize matching edition assets while still keeping shared covers/backgrounds
    if (assetFilter === "unabridged" && lower.includes("/abridged/") && !lower.includes("/unabridged/")) {
      continue;
    }
    if (assetFilter === "abridged" && lower.includes("/unabridged/")) {
      continue;
    }

    const fileName = key.split("/").pop() || key;
    const baseName = fileName.replace(/\.(jpe?g|png|webp)$/i, "");
    const baseLower = baseName.toLowerCase();
    const previewUrl = asset.url || `/api/s3/get?key=${encodeURIComponent(key)}`;

    let category: StyleGuideAssetCategory = "background";
    let label = humanizeAssetSlug(baseName);

    if (
      lower.includes("/cover") ||
      lower.startsWith("covers/") ||
      baseLower === "cover" ||
      baseLower.startsWith("cover_") ||
      baseLower.startsWith("cover-")
    ) {
      category = "cover";
      label = baseLower === "cover" ? `${novelTitle || novelId} Cover` : `Cover · ${humanizeAssetSlug(baseName)}`;
    } else if (lower.includes("/chapters/")) {
      category = "chapter";
      const chMatch =
        chapterTitleBySlug.get(baseLower) ||
        (() => {
          const m = baseLower.match(/(?:^|[_-])(?:ch|chapter)[_-]?(\d+)/i);
          if (m?.[1]) {
            const idx = Number.parseInt(m[1], 10);
            return chapterTitleBySlug.get(`ch_${idx}`) || `Chapter ${idx}`;
          }
          return null;
        })();
      label = chMatch ? `${chMatch} (Chapter Art)` : `Chapter · ${humanizeAssetSlug(baseName)}`;
    } else if (lower.includes("/scenes/") || lower.startsWith("scenes/")) {
      category = "scene";
      const scMatch = sceneTitleBySlug.get(baseLower);
      label = scMatch ? `${scMatch} (Scene Art)` : `Scene · ${humanizeAssetSlug(baseName)}`;
    } else if (lower.includes("/pages/")) {
      category = "page";
      const pageNumMatch = baseLower.match(/ch(\d+).*?(?:sc|s)(\d+).*?(?:p|d)(\d+)/i);
      if (pageNumMatch) {
        const chNum = Number.parseInt(pageNumMatch[1], 10);
        const scNum = Number.parseInt(pageNumMatch[2], 10);
        const pgNum = Number.parseInt(pageNumMatch[3], 10);
        label = `Ch ${chNum} · Sc ${scNum} · Page ${pgNum} Stage`;
      } else {
        label = `Stage · ${humanizeAssetSlug(baseName)}`;
      }
    } else if (lower.includes("/fallbacks/") || lower.includes("/manual/") || lower.includes("backgrounds/")) {
      category = "background";
      label = `Background · ${humanizeAssetSlug(baseName)}`;
    } else {
      category = "other";
      label = humanizeAssetSlug(baseName);
    }

    categorized.push({
      label,
      s3Key: key,
      category,
      previewUrl,
      novelId,
    });
  }

  const categoryOrder: Record<StyleGuideAssetCategory, number> = {
    cover: 0,
    chapter: 1,
    scene: 2,
    page: 3,
    background: 4,
    other: 5,
  };
  categorized.sort((a, b) => {
    const orderDiff =
      categoryOrder[a.category || "other"] - categoryOrder[b.category || "other"];
    if (orderDiff !== 0) return orderDiff;
    return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });
  });

  for (const item of categorized) {
    pushUnique(item);
  }

  return catalog;
}

/**
 * Maps each character in `novelData.characters` to its stored S3 portrait sprite key
 * so Gemini image models can ground character likeness across stage illustrations.
 */
export function buildCharacterSpriteIndex(
  novelCharacters: Novel["characters"] | undefined,
  existingAssets: { key: string; url: string }[],
): CharacterSpriteRefInfo[] {
  if (!novelCharacters || existingAssets.length === 0) return [];

  const spriteKeysBySlug = new Map<string, string>();
  const spriteKeysByRawBase = new Map<string, string>();

  for (const asset of existingAssets) {
    const key = asset.key || "";
    const lower = key.toLowerCase();
    if (
      !(/\.(jpe?g|png|webp)$/i.test(lower)) ||
      isArchivedOrInternalKey(key) ||
      (!lower.includes("/sprites/") && !lower.includes("/sprite/") && !lower.includes("/characters/"))
    ) {
      continue;
    }
    const fileName = key.split("/").pop() || "";
    const baseName = fileName.replace(/\.(jpe?g|png|webp)$/i, "");
    const rawLower = baseName.toLowerCase();
    const slug = normalizeSlugForMatch(baseName);
    // Prefer canonical `novels/<id>/sprites/<charId>.jpg` over legacy paths
    const isCanonical = /^novels\/[^/]+\/sprites\//i.test(key);
    if (!spriteKeysByRawBase.has(rawLower) || isCanonical) {
      spriteKeysByRawBase.set(rawLower, key);
    }
    if (slug && (!spriteKeysBySlug.has(slug) || isCanonical)) {
      spriteKeysBySlug.set(slug, key);
    }
  }

  const indexed: CharacterSpriteRefInfo[] = [];
  for (const [id, char] of Object.entries(novelCharacters)) {
    if (id === "narrator" || !char?.name) continue;
    const idLower = id.toLowerCase();
    const idSlug = normalizeSlugForMatch(id);
    const nameSlug = normalizeSlugForMatch(char.name);
    const s3Key =
      spriteKeysByRawBase.get(idLower) ||
      spriteKeysBySlug.get(idSlug) ||
      spriteKeysBySlug.get(nameSlug);
    if (!s3Key) continue;
    indexed.push({
      id,
      name: char.name,
      description: String(char.description || "").trim().slice(0, 200),
      s3Key,
    });
  }

  return indexed;
}

/**
 * Matches characters appearing in a beat's dialogue speakers, plot point, prompt,
 * or covered pages against the novel's available S3 character sprites.
 */
export function matchCharacterSpritesForBeat(
  beat: BackgroundBeatPlan,
  spriteIndex: CharacterSpriteRefInfo[],
  maxCount = 4,
): CharacterSpriteRefInfo[] {
  if (spriteIndex.length === 0 || maxCount <= 0) return [];

  const speakersLower = new Set(
    beat.coveredPages
      .map((p) => String(p.speaker || "").trim().toLowerCase())
      .filter(Boolean),
  );
  const focusText = `${beat.plotPoint || ""} ${beat.visualPrompt || ""}`;
  const pagesText = beat.coveredPages.map((p) => p.text || "").join(" ");

  const scored: { info: CharacterSpriteRefInfo; score: number }[] = [];

  for (const info of spriteIndex) {
    let score = 0;
    const nameLower = info.name.trim().toLowerCase();
    const idLower = info.id.trim().toLowerCase();

    if (speakersLower.has(nameLower) || speakersLower.has(idLower)) {
      score += 8;
    }

    const tokens = Array.from(
      new Set(
        [
          info.name.trim(),
          ...info.name
            .trim()
            .split(/[\s,.-]+/)
            .map((t) => t.trim())
            .filter(
              (t) => t.length >= 3 && !CHARACTER_MATCH_STOPWORDS.has(t.toLowerCase()),
            ),
        ].filter((t) => t.length >= 2),
      ),
    );

    for (const token of tokens) {
      const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(token)}(?![A-Za-z0-9])`, "i");
      if (re.test(focusText)) {
        score += token === info.name.trim() ? 5 : 3;
      } else if (re.test(pagesText)) {
        score += token === info.name.trim() ? 3 : 2;
      }
    }

    if (score > 0) {
      scored.push({ info, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((s) => s.info);
}

/**
 * Builds the exact ordered list of reference images to send to multimodal image providers
 * (Meta Muse Image, Gemini Flash/Nano Banana 3, GPT Image 2.5 Flare), combining continuous
 * style anchor, prior storyboard continuity frames, and matched character likeness portraits.
 */
export function buildBeatReferenceImages(params: {
  beat: BackgroundBeatPlan;
  preset: StageImageModelPresetMeta;
  enableReferenceGrounding: boolean;
  styleAnchor?: StyleAnchorRefInfo | null;
  styleAnchors?: StyleAnchorRefInfo[];
  continuityAnchor: { label: string; s3Key: string } | null;
  extraContinuityAnchors?: { label: string; s3Key: string }[];
  spriteIndex: CharacterSpriteRefInfo[];
}): ImageReferenceSpec[] {
  const {
    beat,
    preset,
    enableReferenceGrounding,
    styleAnchor = null,
    styleAnchors,
    continuityAnchor,
    extraContinuityAnchors = [],
    spriteIndex,
  } = params;

  if (!enableReferenceGrounding || !preset.supportsReferenceGrounding) {
    return [];
  }

  const refs: ImageReferenceSpec[] = [];
  const usedS3Keys = new Set<string>();
  const usedStaticPaths = new Set<string>();

  const maxStyleRefs =
    typeof preset.maxStyleRefs === "number" ? preset.maxStyleRefs : 4;
  const resolvedStyleAnchors: StyleAnchorRefInfo[] =
    Array.isArray(styleAnchors)
      ? styleAnchors
      : styleAnchor
        ? [styleAnchor]
        : [];

  let addedStyle = 0;
  for (const anchor of resolvedStyleAnchors) {
    if (addedStyle >= maxStyleRefs) break;
    if (!anchor || (!anchor.s3Key && !anchor.staticCoverPath)) continue;
    if (anchor.s3Key && usedS3Keys.has(anchor.s3Key)) continue;
    if (anchor.staticCoverPath && usedStaticPaths.has(anchor.staticCoverPath)) continue;
    refs.push({
      role: "style",
      label: anchor.label,
      s3Key: anchor.s3Key,
      staticCoverPath: anchor.staticCoverPath,
    });
    if (anchor.s3Key) usedS3Keys.add(anchor.s3Key);
    if (anchor.staticCoverPath) usedStaticPaths.add(anchor.staticCoverPath);
    addedStyle += 1;
  }

  const maxContinuity =
    typeof preset.maxContinuityRefs === "number"
      ? preset.maxContinuityRefs
      : preset.supportsContinuityRef
        ? 1
        : 0;

  if (preset.supportsContinuityRef && maxContinuity > 0) {
    const continuityCandidates = [
      ...(continuityAnchor ? [continuityAnchor] : []),
      ...extraContinuityAnchors,
    ];
    let addedContinuity = 0;
    for (const candidate of continuityCandidates) {
      if (addedContinuity >= maxContinuity) break;
      if (!candidate?.s3Key || usedS3Keys.has(candidate.s3Key)) continue;
      usedS3Keys.add(candidate.s3Key);
      refs.push({
        role: "continuity",
        label: candidate.label,
        s3Key: candidate.s3Key,
      });
      addedContinuity += 1;
    }
  }

  // Attach character likeness sprites whenever the beat illustrates figures/action
  // (avoid attaching character portraits to explicitly empty character-free backdrops).
  const explicitlyEmptyBackdrop =
    beat.visualKind === "environment" &&
    /\bno\s+(foreground\s+)?characters?\b|\bempty\s+(environmental\s+)?backdrop\b/i.test(
      beat.visualPrompt,
    );

  if (!explicitlyEmptyBackdrop && preset.maxCharacterRefs > 0) {
    const matchedSprites = matchCharacterSpritesForBeat(
      beat,
      spriteIndex,
      preset.maxCharacterRefs,
    );
    for (const sprite of matchedSprites) {
      if (usedS3Keys.has(sprite.s3Key)) continue;
      usedS3Keys.add(sprite.s3Key);
      refs.push({
        role: "character",
        label: sprite.name,
        description: sprite.description || undefined,
        s3Key: sprite.s3Key,
      });
    }
  }

  return refs;
}

function buildExistingAnchorUrlByPageKey(
  novelId: string,
  assetFilter: "abridged" | "unabridged",
  existingAssets: { key: string; url: string }[],
  existingPageOverrides: Record<string, string>,
): Map<string, string> {
  const map = new Map<string, string>();
  const escapedId = novelId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pageRegex = new RegExp(`^novels/${escapedId}/pages/${assetFilter}/([^/]+)\\.jpg$`);
  for (const asset of existingAssets) {
    const match = asset.key.match(pageRegex);
    if (match?.[1]) {
      map.set(match[1], `/api/s3/get?key=${encodeURIComponent(asset.key)}`);
    }
  }
  for (const [key, url] of Object.entries(existingPageOverrides)) {
    if (url && !map.has(key)) {
      if (url.includes(encodeURIComponent(`${key}.jpg`)) || url.includes(`${key}.jpg`)) {
        map.set(key, url);
      }
    }
  }
  return map;
}

function mergeKnownLocationsPreservingPreGenerated(
  previous: ServerActiveVisualState[],
  incoming: ServerActiveVisualState[],
): ServerActiveVisualState[] {
  const byKey = new Map<string, ServerActiveVisualState>();
  for (const loc of previous) {
    if (loc.settingKey) {
      byKey.set(loc.settingKey, loc);
    }
  }
  for (const loc of incoming) {
    if (!loc.settingKey) continue;
    const prev = byKey.get(loc.settingKey);
    byKey.set(loc.settingKey, {
      ...prev,
      ...loc,
      preGenerated: Boolean(loc.preGenerated || prev?.preGenerated),
      hasLayers: Boolean(loc.hasLayers || prev?.hasLayers || (loc.activeLayers && loc.activeLayers.length > 0)),
      activeLayers:
        loc.activeLayers && loc.activeLayers.length > 0 ? loc.activeLayers : prev?.activeLayers,
    });
  }
  return Array.from(byKey.values()).slice(0, 40);
}

/**
 * Harvests pre-generated stage images (and their saved Nano Banana 3 layer manifests) from
 * the current storyboard session and S3 metadata sidecars so Gemini can recycle them during
 * full or partial plan regeneration without paying to regenerate already-great sets.
 */
export async function harvestPreGeneratedLocationAssets(params: {
  novelId: string;
  assetFilter: "abridged" | "unabridged";
  existingAssets: { key: string; url: string }[];
  existingPlan?: BackgroundStoryboardPlan | null;
  existingProgressMap?: Record<string, BeatExecutionProgress>;
  maxS3MetadataReads?: number;
  signal?: AbortSignal;
}): Promise<{
  assetsBySettingKey: Map<string, PreGeneratedLocationAsset>;
  knownLocations: ServerActiveVisualState[];
}> {
  const {
    novelId,
    assetFilter,
    existingAssets,
    existingPlan,
    existingProgressMap,
    maxS3MetadataReads = 24,
    signal,
  } = params;

  const assetsBySettingKey = new Map<string, PreGeneratedLocationAsset>();

  // 1. Harvest completed or already-anchored beats from the current plan first
  if (existingPlan && Array.isArray(existingPlan.beats)) {
    for (const beat of existingPlan.beats) {
      const prog = existingProgressMap?.[beat.id];
      const isCompleted =
        prog &&
        (prog.status === "success" || prog.status === "reused" || prog.status === "skipped");
      const assetUrl =
        (isCompleted ? prog.assetUrl : undefined) ||
        beat.recycledAssetUrl ||
        beat.existingAnchorUrl;
      const s3Key =
        (isCompleted ? prog.s3Path : undefined) ||
        beat.recycledAssetS3Key ||
        extractS3KeyFromAssetUrl(assetUrl);

      if (!assetUrl || !s3Key) continue;
      const key = beat.baseSettingKey || beat.settingKey;
      if (!key) continue;

      const layers =
        (prog?.layers && prog.layers.length > 0 ? prog.layers : undefined) || beat.recycledLayers;
      const existingEntry = assetsBySettingKey.get(key);
      // Prefer an entry with explicit layers or base-set establishment
      if (
        existingEntry &&
        (existingEntry.layers?.length || 0) >= (layers?.length || 0) &&
        beat.layerAction !== "establish_base"
      ) {
        continue;
      }

      assetsBySettingKey.set(key, {
        settingKey: key,
        locationName: beat.locationName,
        visualKind: beat.visualKind || "environment",
        indoorOutdoor: beat.indoorOutdoor || "mixed",
        timeOfDay: beat.timeOfDay || "unspecified",
        visualSummary: beat.visualPrompt.slice(0, 260),
        assetUrl,
        s3Key,
        anchorPageKey: beat.anchorPage.pageKey,
        sourceLabel: `${beat.anchorPage.label}${layers && layers.length > 0 ? ` (${layers.length} layers)` : ""}`,
        layers,
      });
    }
  }

  // 2. Harvest S3 stage page metadata sidecars (`novels/<id>/pages/<filter>/*.json`) that have matching .jpg images
  const escapedId = novelId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const jpgRegex = new RegExp(`^novels/${escapedId}/pages/${assetFilter}/([^/]+)\\.jpg$`);
  const jsonRegex = new RegExp(`^novels/${escapedId}/pages/${assetFilter}/([^/]+)\\.json$`);

  const jpgKeysByPageKey = new Map<string, string>();
  const jsonKeysByPageKey = new Map<string, string>();
  for (const asset of existingAssets) {
    if (!asset?.key || isArchivedOrInternalKey(asset.key)) continue;
    const jpgMatch = asset.key.match(jpgRegex);
    if (jpgMatch?.[1]) {
      jpgKeysByPageKey.set(jpgMatch[1], asset.key);
      continue;
    }
    const jsonMatch = asset.key.match(jsonRegex);
    if (jsonMatch?.[1]) {
      jsonKeysByPageKey.set(jsonMatch[1], asset.key);
    }
  }

  const candidatePairs: Array<{ pageKey: string; jpgKey: string; jsonKey: string }> = [];
  for (const [pageKey, jpgKey] of jpgKeysByPageKey.entries()) {
    const jsonKey = jsonKeysByPageKey.get(pageKey);
    if (jsonKey) {
      candidatePairs.push({ pageKey, jpgKey, jsonKey });
    }
  }

  const toFetch = candidatePairs.slice(0, Math.max(0, maxS3MetadataReads));
  const batchSize = 6;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    if (signal?.aborted) {
      const abortErr = new Error("Storyboard analysis cancelled");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    const slice = toFetch.slice(i, i + batchSize);
    const results = await Promise.all(
      slice.map(async (item) => {
        if (signal?.aborted) return { item, meta: null };
        const meta = await getS3Metadata(item.jsonKey).catch(() => null);
        return { item, meta };
      }),
    );

    for (const { item, meta } of results) {
      if (!meta || typeof meta !== "object") continue;
      const rawSettingKey =
        typeof meta.progressiveBaseSettingKey === "string" && meta.progressiveBaseSettingKey.trim()
          ? meta.progressiveBaseSettingKey.trim()
          : typeof meta.settingKey === "string" && meta.settingKey.trim()
            ? meta.settingKey.trim()
            : typeof meta.locationName === "string" && meta.locationName.trim()
              ? normalizeSlugForMatch(meta.locationName)
              : "";
      if (!rawSettingKey) continue;

      const layers = Array.isArray(meta.layers)
        ? (meta.layers.filter(
            (l: any) => l && typeof l.id === "string" && typeof l.s3Key === "string",
          ) as StageImageLayer[])
        : undefined;

      const existingEntry = assetsBySettingKey.get(rawSettingKey);
      if (existingEntry && (existingEntry.layers?.length || 0) >= (layers?.length || 0)) {
        continue;
      }

      const locationName =
        typeof meta.locationName === "string" && meta.locationName.trim()
          ? meta.locationName.trim()
          : rawSettingKey.replace(/[-_]+/g, " ");
      const assetUrl = `/api/s3/get?key=${encodeURIComponent(item.jpgKey)}`;
      const visualSummary = String(meta.prompt || locationName).trim().slice(0, 260);
      const indoorOutdoor =
        meta.indoorOutdoor === "indoor" ||
        meta.indoorOutdoor === "outdoor" ||
        meta.indoorOutdoor === "mixed"
          ? meta.indoorOutdoor
          : "mixed";

      assetsBySettingKey.set(rawSettingKey, {
        settingKey: rawSettingKey,
        locationName,
        visualKind:
          meta.visualKind === "action_illustration" ? "action_illustration" : "environment",
        indoorOutdoor,
        timeOfDay: typeof meta.timeOfDay === "string" ? meta.timeOfDay : "unspecified",
        visualSummary,
        assetUrl,
        s3Key: item.jpgKey,
        anchorPageKey: item.pageKey,
        sourceLabel: `S3 ${item.pageKey}${layers && layers.length > 0 ? ` (${layers.length} layers)` : ""}`,
        layers: layers && layers.length > 0 ? layers : undefined,
      });
    }
  }

  const knownLocations: ServerActiveVisualState[] = Array.from(assetsBySettingKey.values())
    .slice(0, 35)
    .map((asset) => ({
      settingKey: asset.settingKey,
      locationName: asset.locationName,
      visualKind: asset.visualKind,
      indoorOutdoor: asset.indoorOutdoor,
      timeOfDay: asset.timeOfDay,
      visualSummary: asset.visualSummary,
      anchorPageKey: asset.anchorPageKey,
      preGenerated: true,
      hasLayers: Boolean(asset.layers && asset.layers.length > 0),
      ...(asset.layers && asset.layers.length > 0
        ? {
            activeLayers: asset.layers
              .filter((l) => l.visible !== false)
              .map((l) => ({ id: l.id, kind: l.kind, label: l.label })),
          }
        : {}),
    }));

  return { assetsBySettingKey, knownLocations };
}

export const CLIENT_ANALYSIS_SLICE_SIZE = 32;
export const CLIENT_PER_PAGE_SLICE_SIZE = 12;
const DEFAULT_SLICE_FETCH_TIMEOUT_MS = 75_000;

export function getClientAnalysisSliceSize(pacing: BackgroundPacingMode): number {
  return pacing === "per_page" ? CLIENT_PER_PAGE_SLICE_SIZE : CLIENT_ANALYSIS_SLICE_SIZE;
}

async function fetchWithTimeoutAndAbort(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<Response> {
  if (externalSignal?.aborted) {
    const err = new Error("Storyboard analysis cancelled");
    err.name = "AbortError";
    throw err;
  }

  const controller = new AbortController();
  let abortedByUser = false;
  let timedOut = false;

  const handleExternalAbort = () => {
    abortedByUser = true;
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener("abort", handleExternalAbort, { once: true });
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (abortedByUser || externalSignal?.aborted) {
      const cancelErr = new Error("Storyboard analysis cancelled");
      cancelErr.name = "AbortError";
      throw cancelErr;
    }
    if (timedOut) {
      const timeoutErr = new Error(
        `Slice analysis timed out after ${Math.round(timeoutMs / 1000)}s. Please retry or narrow the chapter filter.`,
      );
      timeoutErr.name = "TimeoutError";
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", handleExternalAbort);
    }
  }
}

/**
 * Analyzes selected chapters of a novel via `/api/analyze-background-transitions`
 * in fast per-slice HTTP requests (1 Gemini chunk per request) and builds an editable
 * Storyboard Plan showing exactly where setting/action changes occur.
 */
export async function analyzeNovelBackgroundStoryboard(params: {
  novelId: string;
  novelTitle: string;
  author?: string;
  novelData: Novel;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  stylePrompt: string;
  pacing: BackgroundPacingMode;
  allowLocationReuse: boolean;
  illustrateActionScenes?: boolean;
  progressiveLayering?: boolean;
  recyclePreGeneratedAssets?: boolean;
  rewindDirection?: string;
  existingPlan?: BackgroundStoryboardPlan | null;
  existingProgressMap?: Record<string, BeatExecutionProgress>;
  existingAssets: { key: string; url: string }[];
  existingPageOverrides: Record<string, string>;
  signal?: AbortSignal;
  sliceTimeoutMs?: number;
  onProgress?: (info: { currentChapter: number; totalChapters: number; chapterTitle: string }) => void;
}): Promise<BackgroundStoryboardPlan> {
  const {
    novelId,
    novelTitle,
    author,
    novelData,
    assetFilter,
    chapterFilter,
    stylePrompt,
    pacing,
    allowLocationReuse,
    illustrateActionScenes = true,
    progressiveLayering = false,
    recyclePreGeneratedAssets = false,
    rewindDirection,
    existingPlan,
    existingProgressMap,
    existingAssets,
    existingPageOverrides,
    signal,
    sliceTimeoutMs = DEFAULT_SLICE_FETCH_TIMEOUT_MS,
    onProgress,
  } = params;

  const characterVisualGuides = Object.entries(novelData.characters || {})
    .filter(([id, char]) => id !== "narrator" && char?.name && char?.description)
    .slice(0, 20)
    .map(([id, char]) => ({
      id,
      name: char.name,
      description: String(char.description || "").slice(0, 200),
    }));

  const existingAnchorUrlByPageKey = buildExistingAnchorUrlByPageKey(
    novelId,
    assetFilter,
    existingAssets,
    existingPageOverrides,
  );

  const isPerPage = pacing === "per_page";
  const effectiveAllowLocationReuse = isPerPage ? false : allowLocationReuse;
  const effectiveRecyclePreGeneratedAssets =
    isPerPage && !progressiveLayering ? false : recyclePreGeneratedAssets;

  const harvested = effectiveRecyclePreGeneratedAssets
    ? await harvestPreGeneratedLocationAssets({
        novelId,
        assetFilter,
        existingAssets,
        existingPlan,
        existingProgressMap,
        signal,
      })
    : null;

  if (signal?.aborted) {
    const cancelErr = new Error("Storyboard analysis cancelled");
    cancelErr.name = "AbortError";
    throw cancelErr;
  }

  const targetChapters = novelData.chapters
    .map((chapter, cIdx) => ({ chapter, cIdx }))
    .filter(
      ({ cIdx }) => chapterFilter === "all" || String(cIdx + 1) === chapterFilter,
    );

  // Split every chapter into fast single-Gemini-chunk page slices so each HTTP request
  // completes quickly, reports smooth live progress, and never exceeds proxy timeouts.
  const sliceSize = getClientAnalysisSliceSize(pacing);
  const analysisSlices: Array<{
    chapterIndex: number;
    chapterTitle: string;
    totalChapterPages: number;
    startPageNumber: number;
    endPageNumber: number;
    pages: StoryPageDescriptor[];
  }> = [];

  let totalPages = 0;
  for (const { chapter, cIdx } of targetChapters) {
    const chapterPages = extractChapterStoryPages(
      novelId,
      chapter,
      cIdx,
      novelData.characters,
    );
    if (chapterPages.length === 0) continue;
    totalPages += chapterPages.length;
    const chapterTitle = chapter.title || `Chapter ${cIdx + 1}`;
    for (let offset = 0; offset < chapterPages.length; offset += sliceSize) {
      const slicePages = chapterPages.slice(offset, offset + sliceSize);
      analysisSlices.push({
        chapterIndex: cIdx,
        chapterTitle,
        totalChapterPages: chapterPages.length,
        startPageNumber: offset + 1,
        endPageNumber: offset + slicePages.length,
        pages: slicePages,
      });
    }
  }

  let activeState: ServerActiveVisualState | null = null;
  let knownLocations: ServerActiveVisualState[] = harvested ? [...harvested.knownLocations] : [];
  let beats: BackgroundBeatPlan[] = [];
  let usedFallbackHeuristic = false;

  for (let i = 0; i < analysisSlices.length; i++) {
    if (signal?.aborted) {
      const cancelErr = new Error("Storyboard analysis cancelled");
      cancelErr.name = "AbortError";
      throw cancelErr;
    }

    const slice = analysisSlices[i];
    const isMultiSliceChapter = slice.totalChapterPages > sliceSize;
    const sliceLabel = isMultiSliceChapter
      ? `${slice.chapterTitle} (Pages ${slice.startPageNumber}–${slice.endPageNumber} of ${slice.totalChapterPages})`
      : slice.chapterTitle;

    onProgress?.({
      currentChapter: i + 1,
      totalChapters: analysisSlices.length,
      chapterTitle: sliceLabel,
    });

    const res = await fetchWithTimeoutAndAbort(
      "/api/analyze-background-transitions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelId,
          novelTitle,
          author,
          chapterTitle: slice.chapterTitle,
          stylePrompt,
          pacing,
          allowLocationReuse: effectiveAllowLocationReuse,
          illustrateActionScenes,
          progressiveLayering,
          recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
          rewindDirection: rewindDirection?.trim() || undefined,
          characterVisualGuides,
          initialActiveState: activeState,
          knownLocations,
          pages: slice.pages.map((p) => ({
            index: p.index,
            chapterIndex: p.chapterIndex,
            sceneIndex: p.sceneIndex,
            pageIndex: p.pageIndex,
            sceneId: p.sceneId,
            sceneTitle: p.sceneTitle,
            backgroundDescription: p.backgroundDescription,
            speaker: p.speaker,
            text: p.text,
            isIntroScene: p.isIntroScene,
          })),
        }),
      },
      sliceTimeoutMs,
      signal,
    );

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(
        errJson?.message || errJson?.error || `Analysis failed for ${sliceLabel}`,
      );
    }

    const data = await res.json();
    const decisions = Array.isArray(data?.decisions)
      ? (data.decisions as ServerAnalyzedPageDecision[])
      : [];

    if (data?.usedFallbackHeuristic) {
      usedFallbackHeuristic = true;
    }

    beats = compileDecisionsIntoBeats(
      slice.pages,
      decisions,
      beats,
      existingAnchorUrlByPageKey,
      harvested?.assetsBySettingKey,
    );

    activeState = data?.finalActiveState || activeState;
    if (Array.isArray(data?.knownLocations)) {
      knownLocations = mergeKnownLocationsPreservingPreGenerated(
        knownLocations,
        data.knownLocations,
      );
    }
  }

  return {
    novelId,
    assetFilter,
    chapterFilter,
    pacing,
    allowLocationReuse: effectiveAllowLocationReuse,
    illustrateActionScenes,
    progressiveLayering,
    recycledAssetsEnabled: effectiveRecyclePreGeneratedAssets,
    ...(rewindDirection?.trim() ? { lastRewindDirection: rewindDirection.trim() } : {}),
    totalPages,
    beats,
    usedFallbackHeuristic,
    analyzedAt: new Date().toISOString(),
  };
}

export interface RewindStoryboardPlanResult {
  plan: BackgroundStoryboardPlan;
  keptPrefixCount: number;
  regeneratedBeatCount: number;
  recycledBeatCount: number;
  recycledCatalogCount: number;
  nextProgressMap: Record<string, BeatExecutionProgress>;
}

/**
 * Rewinds a storyboard plan to any beat index (`0` = full plan regeneration; `N > 0` = partial
 * rewind keeping Beats `0..N-1` locked with their completed images & progressive layers intact),
 * re-directs the remaining pages with Gemini using an optional user creative direction note,
 * and optionally incorporates/recycles pre-generated S3 & prior-pass assets at zero AI cost.
 */
export async function rewindAndRegenerateStoryboardPlan(params: {
  currentPlan: BackgroundStoryboardPlan;
  rewindFromBeatIndex: number;
  novelId: string;
  novelTitle: string;
  author?: string;
  novelData: Novel;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  stylePrompt: string;
  pacing: BackgroundPacingMode;
  allowLocationReuse: boolean;
  illustrateActionScenes: boolean;
  progressiveLayering: boolean;
  recyclePreGeneratedAssets: boolean;
  rewindDirection?: string;
  existingAssets: { key: string; url: string }[];
  existingPageOverrides: Record<string, string>;
  existingProgressMap?: Record<string, BeatExecutionProgress>;
  signal?: AbortSignal;
  onProgress?: (info: { currentChapter: number; totalChapters: number; chapterTitle: string }) => void;
}): Promise<RewindStoryboardPlanResult> {
  const {
    currentPlan,
    rewindFromBeatIndex,
    novelId,
    novelTitle,
    author,
    novelData,
    assetFilter,
    chapterFilter,
    stylePrompt,
    pacing,
    allowLocationReuse,
    illustrateActionScenes,
    progressiveLayering,
    recyclePreGeneratedAssets,
    rewindDirection,
    existingAssets,
    existingPageOverrides,
    existingProgressMap = {},
    signal,
    onProgress,
  } = params;

  const isPerPage = pacing === "per_page";
  const effectiveAllowLocationReuse = isPerPage ? false : allowLocationReuse;
  const effectiveRecyclePreGeneratedAssets =
    isPerPage && !progressiveLayering ? false : recyclePreGeneratedAssets;
  const clampedIdx = Math.max(0, Math.min(rewindFromBeatIndex, currentPlan.beats.length));

  // Full plan regeneration (from Beat #1 / index 0)
  if (clampedIdx === 0) {
    const harvestedPreview = effectiveRecyclePreGeneratedAssets
      ? await harvestPreGeneratedLocationAssets({
          novelId,
          assetFilter,
          existingAssets,
          existingPlan: currentPlan,
          existingProgressMap,
          signal,
        })
      : null;

    const fullPlan = await analyzeNovelBackgroundStoryboard({
      novelId,
      novelTitle,
      author,
      novelData,
      assetFilter,
      chapterFilter,
      stylePrompt,
      pacing,
      allowLocationReuse: effectiveAllowLocationReuse,
      illustrateActionScenes,
      progressiveLayering,
      recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
      rewindDirection,
      existingPlan: currentPlan,
      existingProgressMap,
      existingAssets,
      existingPageOverrides,
      signal,
      onProgress,
    });

    const taggedPlan: BackgroundStoryboardPlan = {
      ...fullPlan,
      recycledAssetsEnabled: effectiveRecyclePreGeneratedAssets,
      lastRewindFromBeatIndex: 0,
      ...(rewindDirection?.trim() ? { lastRewindDirection: rewindDirection.trim() } : {}),
    };

    const nextProgressMap: Record<string, BeatExecutionProgress> = {};
    for (const beat of taggedPlan.beats) {
      const coveredCount = beat.coveredPages.length;
      nextProgressMap[beat.id] = {
        beatId: beat.id,
        label:
          coveredCount > 1
            ? `${beat.anchorPage.label} (+${coveredCount - 1} held)`
            : beat.anchorPage.label,
        locationName: beat.locationName,
        coveredCount,
        status: "pending",
      };
    }

    return {
      plan: taggedPlan,
      keptPrefixCount: 0,
      regeneratedBeatCount: taggedPlan.beats.length,
      recycledBeatCount: taggedPlan.beats.filter((b) => Boolean(b.recycledAssetUrl)).length,
      recycledCatalogCount: harvestedPreview?.assetsBySettingKey.size || 0,
      nextProgressMap,
    };
  }

  // Partial rewind: lock Beats `0..clampedIdx-1` and re-direct only tail pages from Beat `clampedIdx` onward
  const prefixBeats: BackgroundBeatPlan[] = currentPlan.beats
    .slice(0, clampedIdx)
    .map((b) => ({
      ...b,
      coveredPages: [...b.coveredPages],
      lockedPrefix: true,
    }));

  const tailPages: StoryPageDescriptor[] = currentPlan.beats
    .slice(clampedIdx)
    .flatMap((b) => b.coveredPages);

  if (tailPages.length === 0) {
    return {
      plan: currentPlan,
      keptPrefixCount: prefixBeats.length,
      regeneratedBeatCount: 0,
      recycledBeatCount: 0,
      recycledCatalogCount: 0,
      nextProgressMap: { ...existingProgressMap },
    };
  }

  const characterVisualGuides = Object.entries(novelData.characters || {})
    .filter(([id, char]) => id !== "narrator" && char?.name && char?.description)
    .slice(0, 20)
    .map(([id, char]) => ({
      id,
      name: char.name,
      description: String(char.description || "").slice(0, 200),
    }));

  const existingAnchorUrlByPageKey = buildExistingAnchorUrlByPageKey(
    novelId,
    assetFilter,
    existingAssets,
    existingPageOverrides,
  );

  // Harvest pre-generated assets (includes completed beats from BOTH prefix & discarded tail + S3 sidecars)
  const harvested = effectiveRecyclePreGeneratedAssets
    ? await harvestPreGeneratedLocationAssets({
        novelId,
        assetFilter,
        existingAssets,
        existingPlan: currentPlan,
        existingProgressMap,
        signal,
      })
    : null;

  // Build knownLocations from locked prefix beats + harvested pre-generated catalog
  const prefixKnownMap = new Map<string, ServerActiveVisualState>();
  for (const beat of prefixBeats) {
    const key = beat.baseSettingKey || beat.settingKey;
    const prog = existingProgressMap[beat.id];
    const layers =
      (prog?.layers && prog.layers.length > 0 ? prog.layers : undefined) || beat.recycledLayers;
    const hasAsset = Boolean(
      (prog && (prog.status === "success" || prog.status === "reused" || prog.status === "skipped") && prog.assetUrl) ||
        beat.existingAnchorUrl ||
        beat.recycledAssetUrl,
    );
    prefixKnownMap.set(key, {
      settingKey: key,
      locationName: beat.locationName,
      visualKind: beat.visualKind,
      indoorOutdoor: beat.indoorOutdoor,
      timeOfDay: beat.timeOfDay,
      visualSummary: beat.visualPrompt.slice(0, 260),
      anchorPageKey: beat.anchorPage.pageKey,
      preGenerated: hasAsset,
      hasLayers: Boolean(layers && layers.length > 0),
      ...(layers && layers.length > 0
        ? {
            activeLayers: layers
              .filter((l) => l.visible !== false)
              .map((l) => ({ id: l.id, kind: l.kind, label: l.label })),
          }
        : {}),
    });
  }

  let knownLocations = mergeKnownLocationsPreservingPreGenerated(
    harvested ? harvested.knownLocations : [],
    Array.from(prefixKnownMap.values()),
  );

  const lastPrefixBeat = prefixBeats[prefixBeats.length - 1];
  const lastPrefixProg = existingProgressMap[lastPrefixBeat.id];
  const lastPrefixLayers =
    (lastPrefixProg?.layers && lastPrefixProg.layers.length > 0
      ? lastPrefixProg.layers
      : undefined) || lastPrefixBeat.recycledLayers;

  let activeState: ServerActiveVisualState | null = {
    settingKey: lastPrefixBeat.baseSettingKey || lastPrefixBeat.settingKey,
    locationName: lastPrefixBeat.locationName,
    visualKind: lastPrefixBeat.visualKind,
    indoorOutdoor: lastPrefixBeat.indoorOutdoor,
    timeOfDay: lastPrefixBeat.timeOfDay,
    visualSummary: lastPrefixBeat.visualPrompt.slice(0, 260),
    anchorPageKey: lastPrefixBeat.anchorPage.pageKey,
    preGenerated: Boolean(
      lastPrefixProg?.assetUrl || lastPrefixBeat.existingAnchorUrl || lastPrefixBeat.recycledAssetUrl,
    ),
    hasLayers: Boolean(lastPrefixLayers && lastPrefixLayers.length > 0),
    ...(lastPrefixLayers && lastPrefixLayers.length > 0
      ? {
          activeLayers: lastPrefixLayers
            .filter((l) => l.visible !== false)
            .map((l) => ({ id: l.id, kind: l.kind, label: l.label })),
        }
      : {}),
  };

  // Group tail pages into contiguous chapter slices, then split each into fast single-Gemini-chunk sub-slices
  const chapterGroups: Array<{ chapterIndex: number; chapterTitle: string; pages: StoryPageDescriptor[] }> = [];
  for (const page of tailPages) {
    const prevSlice = chapterGroups[chapterGroups.length - 1];
    if (prevSlice && prevSlice.chapterIndex === page.chapterIndex) {
      prevSlice.pages.push(page);
    } else {
      chapterGroups.push({
        chapterIndex: page.chapterIndex,
        chapterTitle: page.chapterTitle || `Chapter ${page.chapterIndex + 1}`,
        pages: [page],
      });
    }
  }

  const rewindSliceSize = getClientAnalysisSliceSize(pacing);
  const chapterSlices: Array<{
    chapterIndex: number;
    chapterTitle: string;
    totalTailPagesInChapter: number;
    startOffset: number;
    endOffset: number;
    pages: StoryPageDescriptor[];
  }> = [];
  for (const group of chapterGroups) {
    for (let offset = 0; offset < group.pages.length; offset += rewindSliceSize) {
      const subPages = group.pages.slice(offset, offset + rewindSliceSize);
      chapterSlices.push({
        chapterIndex: group.chapterIndex,
        chapterTitle: group.chapterTitle,
        totalTailPagesInChapter: group.pages.length,
        startOffset: offset + 1,
        endOffset: offset + subPages.length,
        pages: subPages,
      });
    }
  }

  let mergedBeats: BackgroundBeatPlan[] = prefixBeats;
  let usedFallbackHeuristic = currentPlan.usedFallbackHeuristic;

  for (let i = 0; i < chapterSlices.length; i++) {
    if (signal?.aborted) {
      const cancelErr = new Error("Storyboard rewind cancelled");
      cancelErr.name = "AbortError";
      throw cancelErr;
    }

    const slice = chapterSlices[i];
    const isMultiSlice = slice.totalTailPagesInChapter > rewindSliceSize;
    const progressLabel = isMultiSlice
      ? `${slice.chapterTitle} (Rewind Pages ${slice.startOffset}–${slice.endOffset} of ${slice.totalTailPagesInChapter})`
      : `${slice.chapterTitle} (Rewind Tail)`;

    onProgress?.({
      currentChapter: i + 1,
      totalChapters: chapterSlices.length,
      chapterTitle: progressLabel,
    });

    const res = await fetchWithTimeoutAndAbort(
      "/api/analyze-background-transitions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelId,
          novelTitle,
          author,
          chapterTitle: slice.chapterTitle,
          stylePrompt,
          pacing,
          allowLocationReuse: effectiveAllowLocationReuse,
          illustrateActionScenes,
          progressiveLayering,
          recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
          rewindDirection: rewindDirection?.trim() || undefined,
          characterVisualGuides,
          initialActiveState: activeState,
          knownLocations,
          pages: slice.pages.map((p, localIdx) => ({
            index: localIdx,
            chapterIndex: p.chapterIndex,
            sceneIndex: p.sceneIndex,
            pageIndex: p.pageIndex,
            sceneId: p.sceneId,
            sceneTitle: p.sceneTitle,
            backgroundDescription: p.backgroundDescription,
            speaker: p.speaker,
            text: p.text,
            isIntroScene: p.isIntroScene,
          })),
        }),
      },
      DEFAULT_SLICE_FETCH_TIMEOUT_MS,
      signal,
    );

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(
        errJson?.message || errJson?.error || `Rewind analysis failed for ${slice.chapterTitle}`,
      );
    }

    const data = await res.json();
    const rawDecisions = Array.isArray(data?.decisions)
      ? (data.decisions as ServerAnalyzedPageDecision[])
      : [];

    if (data?.usedFallbackHeuristic) {
      usedFallbackHeuristic = true;
    }

    // Remap local 0-based server indices back to each StoryPageDescriptor's original `.index`
    const remappedDecisions: ServerAnalyzedPageDecision[] = rawDecisions.map((d, idx) => {
      const matchedPage = slice.pages[d.index] || slice.pages[idx];
      return {
        ...d,
        index: matchedPage ? matchedPage.index : d.index,
      };
    });

    // Guard: if the very first tail page came back as "hold" even though the user explicitly rewound from Beat #N,
    // keep the prefix locked cleanly unless Gemini intentionally continued it.
    mergedBeats = compileDecisionsIntoBeats(
      slice.pages,
      remappedDecisions,
      mergedBeats,
      existingAnchorUrlByPageKey,
      harvested?.assetsBySettingKey,
    );

    activeState = data?.finalActiveState || activeState;
    if (Array.isArray(data?.knownLocations)) {
      knownLocations = mergeKnownLocationsPreservingPreGenerated(
        knownLocations,
        data.knownLocations,
      );
    }
  }

  const totalPages = mergedBeats.reduce((sum, b) => sum + b.coveredPages.length, 0);
  const nextPlan: BackgroundStoryboardPlan = {
    novelId,
    assetFilter,
    chapterFilter,
    pacing,
    allowLocationReuse: effectiveAllowLocationReuse,
    illustrateActionScenes,
    progressiveLayering,
    recycledAssetsEnabled: effectiveRecyclePreGeneratedAssets,
    lastRewindFromBeatIndex: clampedIdx,
    ...(rewindDirection?.trim() ? { lastRewindDirection: rewindDirection.trim() } : {}),
    totalPages,
    beats: mergedBeats,
    usedFallbackHeuristic,
    analyzedAt: new Date().toISOString(),
  };

  // Preserve progress for locked prefix beats, reset newly regenerated tail beats to "pending"
  const nextProgressMap: Record<string, BeatExecutionProgress> = {};
  for (let idx = 0; idx < mergedBeats.length; idx++) {
    const beat = mergedBeats[idx];
    const coveredCount = beat.coveredPages.length;
    const rangeLabel =
      coveredCount > 1
        ? `${beat.anchorPage.label} (+${coveredCount - 1} held)`
        : beat.anchorPage.label;
    const prevProg = existingProgressMap[beat.id];
    if (idx < clampedIdx && prevProg) {
      nextProgressMap[beat.id] = {
        ...prevProg,
        label: rangeLabel,
        coveredCount,
      };
    } else {
      nextProgressMap[beat.id] = {
        beatId: beat.id,
        label: rangeLabel,
        locationName: beat.locationName,
        coveredCount,
        status: "pending",
      };
    }
  }

  const tailBeats = mergedBeats.slice(clampedIdx);
  return {
    plan: nextPlan,
    keptPrefixCount: clampedIdx,
    regeneratedBeatCount: tailBeats.length,
    recycledBeatCount: tailBeats.filter((b) => Boolean(b.recycledAssetUrl)).length,
    recycledCatalogCount: harvested?.assetsBySettingKey.size || 0,
    nextProgressMap,
  };
}

export interface StoryboardExecutionSummary {
  generatedCount: number;
  progressiveLayerCount: number;
  zeroCostCompositeCount: number;
  qaAutoFixedCount: number;
  reusedBeatCount: number;
  skippedExistingCount: number;
  failedCount: number;
  boundPagesCount: number;
  remainingPendingCount: number;
  halted: boolean;
  haltReason?: string;
  haltCategory?: HarnessErrorCategory;
  haltedAtBeatId?: string;
  logs: StoryboardRunLogEntry[];
}

/**
 * Executes an approved Storyboard Plan with production fault-tolerance:
 * - Classifies API errors (fatal auth/config, quota exhaustion, transient retryable, single-beat content block)
 * - Trips a circuit breaker immediately on fatal errors or after consecutive failures to stop wasted API calls
 * - Protects progressive stacks by refusing to fire broken overlays when their Layer 0 base failed
 * - Persists resumable S3 + localStorage checkpoints & structured diagnostic logs after every beat
 * - Supports targeted patching/resuming (`targetBeatIds` / `onlyMissingOrFailed`) while hydrating prior Layer 0 & overlay stacks from S3
 */
export async function executeBackgroundStoryboardPlan(params: {
  plan: BackgroundStoryboardPlan;
  overwriteExisting: boolean;
  modelPreset?: StageImageModelPreset;
  enableReferenceGrounding?: boolean;
  autoDecomposeLayers?: boolean;
  progressiveLayering?: boolean;
  enableDirectorQa?: boolean;
  initialStyleAnchor?: StyleAnchorRefInfo | null;
  styleAnchors?: StyleAnchorRefInfo[];
  characterSprites?: CharacterSpriteRefInfo[];
  targetBeatIds?: string[];
  onlyMissingOrFailed?: boolean;
  existingProgressMap?: Record<string, BeatExecutionProgress>;
  maxConsecutiveFailures?: number;
  haltOnFatalError?: boolean;
  persistCheckpoint?: boolean;
  retryBaseDelayMs?: number;
  interBeatDelayMs?: number;
  initialLogs?: StoryboardRunLogEntry[];
  signal?: AbortSignal;
  onBeatProgress: (progress: BeatExecutionProgress) => void;
  onApplyPageBindings: (bindings: Record<string, string>) => Promise<void>;
  onLogEntry?: (entry: StoryboardRunLogEntry) => void;
  onCheckpointSaved?: (checkpoint: StoryboardRunCheckpoint) => void;
}): Promise<StoryboardExecutionSummary> {
  const {
    plan,
    overwriteExisting,
    modelPreset = "cloudflare_flux",
    enableReferenceGrounding = true,
    autoDecomposeLayers = false,
    progressiveLayering = false,
    enableDirectorQa = false,
    initialStyleAnchor = null,
    styleAnchors,
    characterSprites = [],
    targetBeatIds,
    onlyMissingOrFailed = false,
    existingProgressMap,
    maxConsecutiveFailures = 2,
    haltOnFatalError = true,
    persistCheckpoint = true,
    retryBaseDelayMs = 2000,
    interBeatDelayMs = 500,
    initialLogs = [],
    signal,
    onBeatProgress,
    onApplyPageBindings,
    onLogEntry,
    onCheckpointSaved,
  } = params;

  const presetMeta =
    STAGE_IMAGE_MODEL_PRESETS[modelPreset] || STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux;
  const useProgressiveLayers = Boolean(
    presetMeta.supportsLayeredOutput && (progressiveLayering || plan.progressiveLayering),
  );
  const targetBeatIdSet =
    Array.isArray(targetBeatIds) && targetBeatIds.length > 0 ? new Set(targetBeatIds) : null;

  const beatUrlById = new Map<string, string>();
  const beatS3KeyById = new Map<string, string>();
  const settingBaseLayerByKey = new Map<string, StageImageLayer>();
  const activeStackBySettingKey = new Map<string, StageImageLayer[]>();
  const failedBaseSettingKeys = new Set<string>();

  const hasExplicitStyleAnchors = Array.isArray(styleAnchors);
  const pinnedStyleAnchors: StyleAnchorRefInfo[] = hasExplicitStyleAnchors
    ? styleAnchors.filter((a) => Boolean(a && (a.s3Key || a.staticCoverPath)))
    : [];
  let lockedStyleAnchor: StyleAnchorRefInfo | null = initialStyleAnchor;
  let lastGeneratedBeatAnchor: { label: string; s3Key: string; visualKind: BackgroundVisualKind } | null =
    null;
  let lastEnvironmentBeatAnchor: { label: string; s3Key: string } | null = null;
  const recentStoryboardAnchors: { label: string; s3Key: string }[] = [];

  const pushRecentStoryboardAnchor = (anchor: { label: string; s3Key: string }) => {
    const filtered = recentStoryboardAnchors.filter((a) => a.s3Key !== anchor.s3Key);
    recentStoryboardAnchors.length = 0;
    recentStoryboardAnchors.push(anchor, ...filtered.slice(0, 3));
  };

  // Seed live progress map so checkpoints always hold the complete beat state
  const liveProgressMap: Record<string, BeatExecutionProgress> = {};
  for (const beat of plan.beats) {
    const existing = existingProgressMap?.[beat.id];
    const coveredCount = beat.coveredPages.length;
    const rangeLabel =
      coveredCount > 1
        ? `${beat.anchorPage.label} (+${coveredCount - 1} held)`
        : beat.anchorPage.label;
    liveProgressMap[beat.id] = existing
      ? { ...existing }
      : {
          beatId: beat.id,
          label: rangeLabel,
          locationName: beat.locationName,
          coveredCount,
          status: "pending",
        };
  }

  const runLogs: StoryboardRunLogEntry[] = [...initialLogs.slice(-MAX_CHECKPOINT_LOGS)];
  const emitLog = (entryInput: Omit<StoryboardRunLogEntry, "id" | "timestamp">) => {
    const entry = createRunLogEntry(entryInput);
    runLogs.push(entry);
    if (runLogs.length > MAX_CHECKPOINT_LOGS) {
      runLogs.splice(0, runLogs.length - MAX_CHECKPOINT_LOGS);
    }
    onLogEntry?.(entry);
    return entry;
  };

  const emitBeatProgress = (progress: BeatExecutionProgress) => {
    const stamped: BeatExecutionProgress = {
      ...progress,
      updatedAt: new Date().toISOString(),
    };
    liveProgressMap[progress.beatId] = stamped;
    onBeatProgress(stamped);
  };

  const persistCurrentCheckpoint = async (
    runStatus: StoryboardRunStatus,
    haltMeta?: { reason?: string; category?: HarnessErrorCategory; beatId?: string },
  ) => {
    if (!persistCheckpoint) return;
    const checkpoint: StoryboardRunCheckpoint = {
      version: 1,
      savedAt: new Date().toISOString(),
      novelId: plan.novelId,
      assetFilter: plan.assetFilter,
      chapterFilter: plan.chapterFilter,
      modelPreset,
      progressiveLayering: useProgressiveLayers,
      enableDirectorQa: Boolean(useProgressiveLayers && enableDirectorQa),
      enableReferenceGrounding,
      ...(hasExplicitStyleAnchors ? { selectedStyleAnchors: pinnedStyleAnchors } : {}),
      runStatus,
      ...(haltMeta?.reason ? { haltReason: haltMeta.reason } : {}),
      ...(haltMeta?.category ? { haltCategory: haltMeta.category } : {}),
      ...(haltMeta?.beatId ? { haltedAtBeatId: haltMeta.beatId } : {}),
      plan,
      beatProgressMap: { ...liveProgressMap },
      logs: [...runLogs],
    };
    await saveStoryboardCheckpoint(checkpoint);
    onCheckpointSaved?.(checkpoint);
  };

  // Hydrate style anchor, continuity anchor, and progressive layer stacks from an already-completed beat
  const hydrateStateFromCompletedBeat = async (
    beat: BackgroundBeatPlan,
    assetUrl: string,
    s3Key?: string,
    knownLayers?: StageImageLayer[],
  ) => {
    beatUrlById.set(beat.id, assetUrl);
    const resolvedKey = s3Key || extractS3KeyFromAssetUrl(assetUrl);
    if (!resolvedKey) return knownLayers;
    beatS3KeyById.set(beat.id, resolvedKey);

    if (!hasExplicitStyleAnchors && (!lockedStyleAnchor || lockedStyleAnchor === initialStyleAnchor)) {
      lockedStyleAnchor = {
        label: `${beat.locationName} Style Anchor`,
        s3Key: resolvedKey,
      };
    }
    lastGeneratedBeatAnchor = {
      label: beat.locationName,
      s3Key: resolvedKey,
      visualKind: beat.visualKind,
    };
    pushRecentStoryboardAnchor({ label: beat.locationName, s3Key: resolvedKey });
    if (beat.visualKind === "environment" || beat.layerAction === "establish_base") {
      lastEnvironmentBeatAnchor = { label: beat.locationName, s3Key: resolvedKey };
    }

    if (!useProgressiveLayers) return knownLayers;

    const baseKey = beat.baseSettingKey || beat.settingKey;
    let resolvedLayers = knownLayers && knownLayers.length > 0 ? knownLayers : undefined;
    if (!resolvedLayers) {
      const saved = await loadSavedBeatLayers(resolvedKey).catch(() => []);
      if (saved.length > 0) {
        resolvedLayers = saved;
      }
    }

    if (resolvedLayers && resolvedLayers.length > 0) {
      const bgLayer = resolvedLayers.find((l) => l.kind === "background") || resolvedLayers[0];
      if (bgLayer && (beat.layerAction === "establish_base" || !settingBaseLayerByKey.has(baseKey))) {
        settingBaseLayerByKey.set(baseKey, bgLayer);
      }
      activeStackBySettingKey.set(baseKey, resolvedLayers);
      failedBaseSettingKeys.delete(baseKey);
      return resolvedLayers;
    }

    const fallbackBaseLayer: StageImageLayer = {
      id: "background",
      kind: "background",
      label: `${beat.locationName} Base Set`,
      s3Key: resolvedKey,
      assetUrl,
      mimeType: "image/jpeg",
      visible: true,
      editCount: 0,
      updatedAt: new Date().toISOString(),
    };
    if (!settingBaseLayerByKey.has(baseKey)) {
      settingBaseLayerByKey.set(baseKey, fallbackBaseLayer);
    }
    activeStackBySettingKey.set(baseKey, [fallbackBaseLayer]);
    failedBaseSettingKeys.delete(baseKey);
    return undefined;
  };

  let generatedCount = 0;
  let progressiveLayerCount = 0;
  let zeroCostCompositeCount = 0;
  let qaAutoFixedCount = 0;
  let reusedBeatCount = 0;
  let skippedExistingCount = 0;
  let failedCount = 0;
  let boundPagesCount = 0;
  let consecutiveFailures = 0;
  let consecutivePromptFailures = 0;
  let halted = false;
  let haltReason: string | undefined;
  let haltCategory: HarnessErrorCategory | undefined;
  let haltedAtBeatId: string | undefined;

  emitLog({
    level: "info",
    phase: targetBeatIdSet || onlyMissingOrFailed ? "patch" : "execution",
    message: targetBeatIdSet
      ? `Starting targeted patch for ${targetBeatIdSet.size} ${targetBeatIdSet.size === 1 ? "beat" : "beats"} using ${presetMeta.shortLabel}${useProgressiveLayers ? " (Progressive Layering)" : ""}.`
      : onlyMissingOrFailed
        ? `Resuming checkpoint & patching missing beats using ${presetMeta.shortLabel}${useProgressiveLayers ? " (Progressive Layering)" : ""}.`
        : `Starting storyboard execution (${plan.beats.length} beats) using ${presetMeta.shortLabel}${useProgressiveLayers ? " (Progressive Layering)" : ""}.`,
  });
  await persistCurrentCheckpoint("running");

  for (const beat of plan.beats) {
    if (signal?.aborted) {
      emitLog({
        level: "warn",
        phase: "halt",
        beatId: beat.id,
        locationName: beat.locationName,
        message: "Run stopped by user. Completed beats and checkpoint remain saved.",
      });
      break;
    }

    const anchorKey = beat.anchorPage.pageKey;
    const s3Path = `novels/${plan.novelId}/pages/${plan.assetFilter}/${anchorKey}.jpg`;
    const coveredCount = beat.coveredPages.length;
    const rangeLabel =
      coveredCount > 1
        ? `${beat.anchorPage.label} (+${coveredCount - 1} held)`
        : beat.anchorPage.label;
    const existingProg = liveProgressMap[beat.id];

    // 0. If running a targeted patch/resume, hydrate already-finished or out-of-scope beats without calling any AI API
    const isAlreadyDoneInCheckpoint =
      existingProg &&
      (existingProg.status === "success" ||
        existingProg.status === "reused" ||
        existingProg.status === "skipped");

    if ((targetBeatIdSet && !targetBeatIdSet.has(beat.id)) || (onlyMissingOrFailed && isAlreadyDoneInCheckpoint)) {
      const candidateUrl =
        existingProg?.assetUrl ||
        beat.existingAnchorUrl ||
        (isAlreadyDoneInCheckpoint ? `/api/s3/get?key=${encodeURIComponent(s3Path)}` : undefined);
      const candidateKey =
        existingProg?.s3Path || extractS3KeyFromAssetUrl(candidateUrl) || (isAlreadyDoneInCheckpoint ? s3Path : undefined);

      if (candidateUrl) {
        await hydrateStateFromCompletedBeat(beat, candidateUrl, candidateKey, existingProg?.layers);
      } else if (onlyMissingOrFailed && !targetBeatIdSet) {
        // Verify on S3 in case asset exists from an earlier interrupted run
        const check = await checkS3Exists(s3Path).catch(() => ({ exists: false as const }));
        if (check.exists) {
          const recoveredUrl = check.url || `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          const recoveredLayers = await hydrateStateFromCompletedBeat(beat, recoveredUrl, s3Path);
          const bindings: Record<string, string> = {};
          for (const p of beat.coveredPages) {
            bindings[p.pageKey] = recoveredUrl;
          }
          await onApplyPageBindings(bindings);
          skippedExistingCount += 1;
          boundPagesCount += coveredCount;
          emitBeatProgress({
            beatId: beat.id,
            label: rangeLabel,
            locationName: beat.locationName,
            coveredCount,
            status: "skipped",
            s3Path,
            assetUrl: recoveredUrl,
            layers: recoveredLayers,
            message: `Recovered saved S3 asset across ${coveredCount} ${coveredCount === 1 ? "page" : "pages"}`,
          });
          emitLog({
            level: "info",
            phase: "patch",
            beatId: beat.id,
            beatLabel: rangeLabel,
            locationName: beat.locationName,
            status: "skipped",
            message: `Recovered existing S3 asset for "${beat.locationName}" without regenerating.`,
          });
          await persistCurrentCheckpoint("running");
          continue;
        }
      }

      if (onlyMissingOrFailed && isAlreadyDoneInCheckpoint) {
        skippedExistingCount += 1;
      }
      continue;
    }

    // 1. Returning-location or recycled pre-generated asset reuse beat -> bind directly at 0 AI cost!
    if (beat.decision === "reuse" && (beat.reuseSourceBeatId || beat.recycledAssetUrl)) {
      let sourceUrl = beat.reuseSourceBeatId ? beatUrlById.get(beat.reuseSourceBeatId) : undefined;
      if (!sourceUrl && beat.reuseSourceBeatId) {
        const sourceProg = liveProgressMap[beat.reuseSourceBeatId];
        if (sourceProg?.assetUrl) {
          sourceUrl = sourceProg.assetUrl;
        }
      }
      const usingRecycledPreGen = !sourceUrl && Boolean(beat.recycledAssetUrl);
      if (!sourceUrl && beat.recycledAssetUrl) {
        sourceUrl = beat.recycledAssetUrl;
      }

      if (sourceUrl) {
        const bindings: Record<string, string> = {};
        for (const p of beat.coveredPages) {
          bindings[p.pageKey] = sourceUrl;
        }
        await onApplyPageBindings(bindings);
        const sourceS3Key =
          (beat.reuseSourceBeatId ? beatS3KeyById.get(beat.reuseSourceBeatId) : undefined) ||
          beat.recycledAssetS3Key ||
          extractS3KeyFromAssetUrl(sourceUrl);
        const hydratedLayers = await hydrateStateFromCompletedBeat(
          beat,
          sourceUrl,
          sourceS3Key,
          beat.recycledLayers,
        );
        const baseKeyForReuse = beat.baseSettingKey || beat.settingKey;
        const reusedBaseLayer = settingBaseLayerByKey.get(baseKeyForReuse);
        if (reusedBaseLayer && !activeStackBySettingKey.has(baseKeyForReuse)) {
          activeStackBySettingKey.set(baseKeyForReuse, [reusedBaseLayer]);
        }
        reusedBeatCount += 1;
        boundPagesCount += beat.coveredPages.length;
        consecutiveFailures = 0;
        consecutivePromptFailures = 0;
        const reuseDesc = usingRecycledPreGen
          ? `Recycled pre-generated "${beat.locationName}"${beat.recycledFromLabel ? ` (${beat.recycledFromLabel})` : ""} across ${coveredCount} ${coveredCount === 1 ? "page" : "pages"}`
          : `Reused earlier "${beat.locationName}" stage image across ${coveredCount} ${coveredCount === 1 ? "page" : "pages"}`;
        emitBeatProgress({
          beatId: beat.id,
          label: rangeLabel,
          locationName: beat.locationName,
          coveredCount,
          status: "reused",
          s3Path: sourceS3Key,
          assetUrl: sourceUrl,
          layers: hydratedLayers || (reusedBaseLayer ? [reusedBaseLayer] : undefined),
          message: reuseDesc,
        });
        emitLog({
          level: "success",
          phase: "execution",
          beatId: beat.id,
          beatLabel: rangeLabel,
          locationName: beat.locationName,
          layerAction: beat.layerAction,
          status: "reused",
          message: `${reuseDesc} (0 AI calls).`,
        });
        await persistCurrentCheckpoint("running");
        continue;
      }
      // If source beat failed earlier, fall through and generate cleanly for this beat
    }

    // 2. Existing anchor image reuse when overwriteExisting is false (unless explicitly targeted for single-beat retry)
    const forceBeatGeneration = Boolean(targetBeatIdSet && targetBeatIdSet.has(beat.id));
    if (!overwriteExisting && !forceBeatGeneration && beat.existingAnchorUrl) {
      const bindings: Record<string, string> = {};
      for (const p of beat.coveredPages) {
        bindings[p.pageKey] = beat.existingAnchorUrl;
      }
      await onApplyPageBindings(bindings);
      const existingS3Key = extractS3KeyFromAssetUrl(beat.existingAnchorUrl);
      const loadedLayers = await hydrateStateFromCompletedBeat(
        beat,
        beat.existingAnchorUrl,
        existingS3Key,
      );
      skippedExistingCount += 1;
      boundPagesCount += beat.coveredPages.length;
      consecutiveFailures = 0;
      consecutivePromptFailures = 0;
      emitBeatProgress({
        beatId: beat.id,
        label: rangeLabel,
        locationName: beat.locationName,
        coveredCount,
        status: "skipped",
        s3Path: existingS3Key,
        assetUrl: beat.existingAnchorUrl,
        layers: loadedLayers,
        message: `Kept existing anchor image across ${coveredCount} ${coveredCount === 1 ? "page" : "pages"}`,
      });
      emitLog({
        level: "info",
        phase: "execution",
        beatId: beat.id,
        beatLabel: rangeLabel,
        locationName: beat.locationName,
        status: "skipped",
        message: `Kept existing S3 anchor for "${beat.locationName}" (${coveredCount} pages).`,
      });
      await persistCurrentCheckpoint("running");
      continue;
    }

    // 3. Determine Progressive Layering action & guard against missing/failed Layer 0 base dependency
    const progressiveAction = useProgressiveLayers
      ? beat.layerAction === "add_layer" ||
        beat.layerAction === "replace_layer" ||
        beat.layerAction === "remove_layer" ||
        beat.layerAction === "establish_base"
        ? beat.layerAction
        : "establish_base"
      : null;

    const baseKey = beat.baseSettingKey || beat.settingKey;
    let resolvedParentStack: StageImageLayer[] = [];
    if (progressiveAction && progressiveAction !== "establish_base") {
      const currentStack = activeStackBySettingKey.get(baseKey);
      const lockedBase = settingBaseLayerByKey.get(baseKey);
      if (currentStack && currentStack.length > 0) {
        resolvedParentStack = currentStack;
      } else if (lockedBase) {
        resolvedParentStack = [lockedBase];
      } else if (beat.recycledAssetUrl || beat.recycledAssetS3Key) {
        // Hydrate Layer 0 base stack directly from a recycled pre-generated S3 asset!
        const recycledKey =
          beat.recycledAssetS3Key || extractS3KeyFromAssetUrl(beat.recycledAssetUrl);
        let recycledStack =
          beat.recycledLayers && beat.recycledLayers.length > 0 ? beat.recycledLayers : undefined;
        if (!recycledStack && recycledKey) {
          const loaded = await loadSavedBeatLayers(recycledKey).catch(() => []);
          if (loaded.length > 0) {
            recycledStack = loaded;
          }
        }
        if (recycledStack && recycledStack.length > 0) {
          const bgLayer = recycledStack.find((l) => l.kind === "background") || recycledStack[0];
          settingBaseLayerByKey.set(baseKey, bgLayer);
          activeStackBySettingKey.set(baseKey, recycledStack);
          resolvedParentStack = recycledStack;
        } else if (recycledKey && beat.recycledAssetUrl) {
          const recycledBaseLayer: StageImageLayer = {
            id: "background",
            kind: "background",
            label: `${beat.locationName} Recycled Base Set`,
            s3Key: recycledKey,
            assetUrl: beat.recycledAssetUrl,
            mimeType: "image/jpeg",
            visible: true,
            editCount: 0,
            updatedAt: new Date().toISOString(),
          };
          settingBaseLayerByKey.set(baseKey, recycledBaseLayer);
          activeStackBySettingKey.set(baseKey, [recycledBaseLayer]);
          resolvedParentStack = [recycledBaseLayer];
        }
      }
    }

    // If the Layer 0 base for this exact setting FAILED earlier in this run, do NOT waste an API call
    // promoting an overlay beat into a standalone base — mark dependency_missing so user can patch the base first!
    if (
      progressiveAction &&
      progressiveAction !== "establish_base" &&
      resolvedParentStack.length === 0 &&
      failedBaseSettingKeys.has(baseKey)
    ) {
      const depMsg = `Skipped: Layer 0 base set for "${beat.locationName}" failed earlier — patch the base beat first to restore this overlay cleanly.`;
      failedCount += 1;
      emitBeatProgress({
        beatId: beat.id,
        label: rangeLabel,
        locationName: beat.locationName,
        coveredCount,
        status: "error",
        errorCategory: "dependency_missing",
        message: depMsg,
      });
      emitLog({
        level: "warn",
        phase: "execution",
        beatId: beat.id,
        beatLabel: rangeLabel,
        locationName: beat.locationName,
        layerAction: progressiveAction,
        status: "error",
        errorCategory: "dependency_missing",
        message: depMsg,
      });
      await persistCurrentCheckpoint("running");
      continue;
    }

    // If an overlay/remove step simply had no prior base beat in the plan at all, safely promote to establish_base
    const effectiveProgressiveAction =
      progressiveAction && progressiveAction !== "establish_base" && resolvedParentStack.length === 0
        ? "establish_base"
        : progressiveAction;

    // 4. Assemble style, storyboard continuity, and character likeness references
    const continuityCandidate =
      beat.visualKind === "environment"
        ? lastEnvironmentBeatAnchor
        : lastGeneratedBeatAnchor
          ? { label: lastGeneratedBeatAnchor.label, s3Key: lastGeneratedBeatAnchor.s3Key }
          : null;

    const referenceImages = buildBeatReferenceImages({
      beat,
      preset: presetMeta,
      enableReferenceGrounding,
      styleAnchor: hasExplicitStyleAnchors ? null : lockedStyleAnchor,
      styleAnchors: hasExplicitStyleAnchors ? pinnedStyleAnchors : undefined,
      continuityAnchor: continuityCandidate,
      extraContinuityAnchors: recentStoryboardAnchors,
      spriteIndex: characterSprites,
    });

    const refSummaryParts: string[] = [];
    const continuityCount = referenceImages.filter((r) => r.role === "continuity").length;
    const styleCount = referenceImages.filter((r) => r.role === "style").length;
    const charRefNames = referenceImages
      .filter((r) => r.role === "character")
      .map((r) => r.label);
    if (styleCount > 0 || continuityCount > 0) {
      const styleLabel =
        styleCount > 1
          ? `${styleCount} style guide refs`
          : styleCount === 1
            ? "style anchor"
            : "";
      const continuityLabel =
        continuityCount > 1
          ? `${continuityCount} storyboard frames`
          : continuityCount === 1
            ? "prior frame"
            : "";
      refSummaryParts.push([styleLabel, continuityLabel].filter(Boolean).join(" + "));
    }
    if (charRefNames.length > 0) {
      refSummaryParts.push(
        `${charRefNames.length} character ${charRefNames.length === 1 ? "ref" : "refs"} (${charRefNames.join(", ")})`,
      );
    }
    const groundingLabel =
      refSummaryParts.length > 0 ? ` · grounded with ${refSummaryParts.join(" + ")}` : "";

    const progressIntro =
      effectiveProgressiveAction === "establish_base"
        ? `Establishing locked Layer 0 set "${beat.locationName}"${groundingLabel}...`
        : effectiveProgressiveAction === "add_layer"
          ? `Stacking transparent ${beat.layerKind || "foreground"} layer "${beat.layerLabel || beat.layerId || "Overlay"}" onto "${beat.locationName}"...`
          : effectiveProgressiveAction === "replace_layer"
            ? `Updating ${beat.layerKind || "foreground"} layer "${beat.layerLabel || beat.layerId || "Overlay"}" (base & siblings locked)...`
            : effectiveProgressiveAction === "remove_layer"
              ? `Hiding "${beat.layerLabel || beat.layerId || "layer"}" & losslessly re-compositing (zero AI cost)...`
              : `Generating "${beat.locationName}" with ${presetMeta.shortLabel}${groundingLabel}...`;

    emitBeatProgress({
      beatId: beat.id,
      label: rangeLabel,
      locationName: beat.locationName,
      coveredCount,
      status: "generating",
      message: progressIntro,
    });

    const maxAttempts = 3;
    let attempt = 0;
    let delay = retryBaseDelayMs;
    let succeeded = false;
    let lastClassified: ClassifiedHarnessError | null = null;
    const beatStartedAt = Date.now();

    while (attempt < maxAttempts && !succeeded && !signal?.aborted) {
      attempt += 1;
      try {
        let assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
        let responseId: string | undefined;
        let finalLayers: StageImageLayer[] | undefined;
        let zeroAiCostStep = false;
        let qaCritique: string | undefined;
        let qaAutoFixed = false;

        if (effectiveProgressiveAction) {
          const layerRefs: ImageReferenceSpec[] =
            effectiveProgressiveAction === "establish_base"
              ? referenceImages.filter((r) => r.role !== "character")
              : referenceImages;

          const stepRes = await executeProgressiveStageLayerStep({
            baseS3Key: s3Path,
            action: effectiveProgressiveAction,
            aspectRatio: "16:9",
            imageSize: presetMeta.imageSize || "1K",
            locationName: beat.locationName,
            scenePrompt: beat.visualPrompt,
            layerId: beat.layerId,
            layerKind: beat.layerKind,
            layerLabel: beat.layerLabel,
            layerPrompt: beat.layerPrompt || beat.visualPrompt,
            parentLayers: resolvedParentStack,
            referenceImages: layerRefs,
            signal,
          });

          assetUrl = stepRes.compositeUrl;
          finalLayers = stepRes.layers;
          zeroAiCostStep = Boolean(stepRes.zeroAiCost);
          await deleteFromCache("backgrounds", assetUrl);

          // Optional Multimodal Gemini Director Visual QA + Surgical Single-Layer Auto-Fix
          if (
            enableDirectorQa &&
            !zeroAiCostStep &&
            finalLayers &&
            finalLayers.length > 0 &&
            !signal?.aborted
          ) {
            emitBeatProgress({
              beatId: beat.id,
              label: rangeLabel,
              locationName: beat.locationName,
              coveredCount,
              status: "generating",
              message: `Director QA inspecting "${beat.locationName}" composite...`,
            });
            try {
              const qaRes = await reviewAndAutoFixStageBeatWithDirector({
                baseS3Key: s3Path,
                locationName: beat.locationName,
                plotPoint: beat.plotPoint,
                focalVisuals: beat.focalVisuals,
                scenePrompt: beat.visualPrompt,
                autoFix: true,
                aspectRatio: "16:9",
                imageSize: presetMeta.imageSize || "1K",
                layers: finalLayers,
                referenceImages: layerRefs,
                signal,
              });
              qaCritique = qaRes.critique;
              qaAutoFixed = qaRes.autoFixed;
              if (qaRes.autoFixed) {
                finalLayers = qaRes.layers;
                assetUrl = qaRes.compositeUrl;
                qaAutoFixedCount += 1;
                await deleteFromCache("backgrounds", assetUrl);
                emitLog({
                  level: "info",
                  phase: "qa",
                  beatId: beat.id,
                  beatLabel: rangeLabel,
                  locationName: beat.locationName,
                  message: `Director QA auto-fixed layer "${qaRes.fixedLayerId || "layer"}": ${qaRes.critique}`,
                });
              } else {
                emitLog({
                  level: "info",
                  phase: "qa",
                  beatId: beat.id,
                  beatLabel: rangeLabel,
                  locationName: beat.locationName,
                  message: `Director QA passed: ${qaRes.critique}`,
                });
              }
            } catch (qaErr: any) {
              const qaClass = classifyHarnessApiError(qaErr);
              emitLog({
                level: "warn",
                phase: "qa",
                beatId: beat.id,
                beatLabel: rangeLabel,
                locationName: beat.locationName,
                httpStatus: qaClass.httpStatus,
                errorCategory: qaClass.category,
                message: `Director QA skipped non-fatally for "${beat.locationName}".`,
                errorDetail: qaClass.rawMessage,
              });
            }
          }

          if (finalLayers && finalLayers.length > 0) {
            const bgLayer = finalLayers.find((l) => l.kind === "background") || finalLayers[0];
            if (effectiveProgressiveAction === "establish_base" || !settingBaseLayerByKey.has(baseKey)) {
              settingBaseLayerByKey.set(baseKey, bgLayer);
            }
            activeStackBySettingKey.set(baseKey, finalLayers);
            failedBaseSettingKeys.delete(baseKey);
          }
        } else {
          const generated = await generateImageDetailed(beat.visualPrompt, {
            aspectRatio: "16:9",
            provider: presetMeta.provider,
            model: presetMeta.model,
            imageSize: presetMeta.imageSize,
            quality: presetMeta.quality,
            referenceImages,
            signal,
          });
          responseId = generated.responseId;
          await uploadToS3(s3Path, generated.base64, "image/jpeg", {
            archiveReason: `harness-${presetMeta.id}`,
          });

          assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache("backgrounds", assetUrl);

          if (presetMeta.supportsLayeredOutput && autoDecomposeLayers && !signal?.aborted) {
            emitBeatProgress({
              beatId: beat.id,
              label: rangeLabel,
              locationName: beat.locationName,
              coveredCount,
              status: "generating",
              message: `Splitting "${beat.locationName}" into Background / Foreground / Text layers...`,
            });
            try {
              const split = await decomposeStageImageLayers({
                baseS3Key: s3Path,
                sourceBase64: generated.base64,
                aspectRatio: "16:9",
                imageSize: presetMeta.imageSize || "1K",
                locationName: beat.locationName,
                visualPrompt: beat.visualPrompt,
                includeTextLayer: true,
                signal,
              });
              if (split.layers.length > 0) {
                finalLayers = split.layers;
              }
            } catch (layerErr: any) {
              const layerClass = classifyHarnessApiError(layerErr);
              emitLog({
                level: "warn",
                phase: "execution",
                beatId: beat.id,
                beatLabel: rangeLabel,
                locationName: beat.locationName,
                httpStatus: layerClass.httpStatus,
                errorCategory: layerClass.category,
                message: `Auto layer decomposition skipped for "${beat.locationName}".`,
                errorDetail: layerClass.rawMessage,
              });
            }
          }
        }

        try {
          const metaKey = s3Path.replace(/\.jpg$/i, ".json");
          await uploadMetadataWithHistory(
            metaKey,
            {
              prompt: beat.visualPrompt,
              generatedAt: new Date().toISOString(),
              novelId: plan.novelId,
              sceneId: beat.anchorPage.sceneId,
              pageIndex: beat.anchorPage.pageIndex,
              type: "story-beat",
              beatId: beat.id,
              changeType: beat.changeType,
              visualKind: beat.visualKind,
              settingKey: beat.settingKey,
              locationName: beat.locationName,
              indoorOutdoor: beat.indoorOutdoor,
              timeOfDay: beat.timeOfDay,
              plotPoint: beat.plotPoint,
              focalVisuals: beat.focalVisuals,
              reason: beat.reason,
              imagePreset: presetMeta.id,
              provider: presetMeta.provider,
              model: presetMeta.model,
              ...(responseId ? { responseId } : {}),
              turnCount: qaAutoFixed ? 2 : 1,
              ...(effectiveProgressiveAction
                ? {
                    progressiveLayerAction: effectiveProgressiveAction,
                    progressiveLayerId: beat.layerId,
                    progressiveLayerKind: beat.layerKind,
                    progressiveBaseSettingKey: baseKey,
                  }
                : {}),
              ...(qaCritique ? { directorQaCritique: qaCritique, directorQaAutoFixed: qaAutoFixed } : {}),
              ...(finalLayers && finalLayers.length > 0 ? { layers: finalLayers } : {}),
              referenceAssets: referenceImages.map((r) => ({
                role: r.role,
                label: r.label,
                ...(r.s3Key ? { s3Key: r.s3Key } : {}),
                ...(r.staticCoverPath ? { staticCoverPath: r.staticCoverPath } : {}),
              })),
              coveredPageKeys: beat.coveredPages.map((p) => p.pageKey),
            },
            s3Path,
            { alreadyArchived: true },
          );
        } catch (metaErr: any) {
          emitLog({
            level: "warn",
            phase: "checkpoint",
            beatId: beat.id,
            beatLabel: rangeLabel,
            locationName: beat.locationName,
            message: `Metadata history upload warning for "${beat.locationName}".`,
            errorDetail: String(metaErr?.message || metaErr),
          });
        }

        const bindings: Record<string, string> = {};
        for (const p of beat.coveredPages) {
          bindings[p.pageKey] = assetUrl;
        }
        await onApplyPageBindings(bindings);
        beatUrlById.set(beat.id, assetUrl);
        beatS3KeyById.set(beat.id, s3Path);

        if (!hasExplicitStyleAnchors && (!lockedStyleAnchor || lockedStyleAnchor === initialStyleAnchor)) {
          lockedStyleAnchor = {
            label: `${beat.locationName} Opening Stage Anchor`,
            s3Key: s3Path,
          };
        }
        lastGeneratedBeatAnchor = {
          label: beat.locationName,
          s3Key: s3Path,
          visualKind: beat.visualKind,
        };
        pushRecentStoryboardAnchor({ label: beat.locationName, s3Key: s3Path });
        if (beat.visualKind === "environment" || effectiveProgressiveAction === "establish_base") {
          lastEnvironmentBeatAnchor = { label: beat.locationName, s3Key: s3Path };
        }

        if (zeroAiCostStep) {
          zeroCostCompositeCount += 1;
        } else {
          generatedCount += 1;
          if (
            effectiveProgressiveAction === "add_layer" ||
            effectiveProgressiveAction === "replace_layer"
          ) {
            progressiveLayerCount += 1;
          }
        }
        boundPagesCount += beat.coveredPages.length;
        consecutiveFailures = 0;
        consecutivePromptFailures = 0;
        succeeded = true;

        const durationMs = Date.now() - beatStartedAt;
        const qaSuffix = qaAutoFixed
          ? " · QA auto-fixed 1 layer"
          : qaCritique
            ? " · QA passed"
            : "";
        const actionSummary =
          effectiveProgressiveAction === "establish_base"
            ? `Established locked Layer 0 set${groundingLabel}${qaSuffix}`
            : effectiveProgressiveAction === "add_layer"
              ? `Added transparent ${beat.layerKind || "foreground"} layer ("${beat.layerLabel || beat.layerId}")${qaSuffix}`
              : effectiveProgressiveAction === "replace_layer"
                ? `Swapped ${beat.layerKind || "foreground"} layer ("${beat.layerLabel || beat.layerId}")${qaSuffix}`
                : effectiveProgressiveAction === "remove_layer"
                  ? `Hid "${beat.layerLabel || beat.layerId}" & re-composited (zero AI cost)`
                  : `Generated via ${presetMeta.shortLabel}${groundingLabel}${
                      finalLayers && finalLayers.length > 0
                        ? ` · split into ${finalLayers.length} editable layers`
                        : ""
                    }`;

        emitBeatProgress({
          beatId: beat.id,
          label: rangeLabel,
          locationName: beat.locationName,
          coveredCount,
          status: "success",
          responseId,
          s3Path,
          assetUrl,
          turnCount: qaAutoFixed ? 2 : 1,
          layers: finalLayers,
          qaCritique,
          qaAutoFixed,
          attempts: attempt,
          durationMs,
          message: `${actionSummary} & bound to ${coveredCount} ${coveredCount === 1 ? "page" : "pages"}`,
        });

        emitLog({
          level: "success",
          phase: targetBeatIdSet ? "patch" : "execution",
          beatId: beat.id,
          beatLabel: rangeLabel,
          locationName: beat.locationName,
          layerAction: effectiveProgressiveAction || undefined,
          status: "success",
          attempt,
          durationMs,
          message: `${actionSummary} (${(durationMs / 1000).toFixed(1)}s).`,
        });
      } catch (err: any) {
        if (signal?.aborted || err?.name === "AbortError" || /aborted/i.test(String(err?.message || ""))) {
          break;
        }
        const classified = classifyHarnessApiError(err);
        lastClassified = classified;

        if (classified.haltImmediately || !classified.retryable || attempt >= maxAttempts) {
          emitLog({
            level: "error",
            phase: "execution",
            beatId: beat.id,
            beatLabel: rangeLabel,
            locationName: beat.locationName,
            layerAction: effectiveProgressiveAction || undefined,
            status: "error",
            httpStatus: classified.httpStatus,
            errorCategory: classified.category,
            attempt,
            durationMs: Date.now() - beatStartedAt,
            message: `${classified.summary} (attempt ${attempt}/${maxAttempts})`,
            errorDetail: classified.rawMessage,
          });
          break;
        }

        const waitSec = Math.max(1, Math.round(delay / 1000));
        emitBeatProgress({
          beatId: beat.id,
          label: rangeLabel,
          locationName: beat.locationName,
          coveredCount,
          status: "generating",
          httpStatus: classified.httpStatus,
          errorCategory: classified.category,
          attempts: attempt,
          message: `${classified.category === "fatal_quota_exhausted" ? "Rate limit hit" : "Transient API error"} (${classified.httpStatus ? `HTTP ${classified.httpStatus}` : "network"}) — retry ${attempt + 1}/${maxAttempts} in ${waitSec}s...`,
        });
        emitLog({
          level: "warn",
          phase: "retry",
          beatId: beat.id,
          beatLabel: rangeLabel,
          locationName: beat.locationName,
          layerAction: effectiveProgressiveAction || undefined,
          httpStatus: classified.httpStatus,
          errorCategory: classified.category,
          attempt,
          message: `Attempt ${attempt}/${maxAttempts} failed (${classified.category}) — retrying in ${waitSec}s.`,
          errorDetail: classified.rawMessage,
        });
        if (delay > 0) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        delay *= 2;
      }
    }

    if (!succeeded && !signal?.aborted) {
      failedCount += 1;
      const errCategory = lastClassified?.category || "unknown";
      const errMsg = lastClassified?.rawMessage || "Failed to generate beat stage image";

      if (effectiveProgressiveAction === "establish_base") {
        failedBaseSettingKeys.add(baseKey);
      }

      emitBeatProgress({
        beatId: beat.id,
        label: rangeLabel,
        locationName: beat.locationName,
        coveredCount,
        status: "error",
        errorCategory: errCategory,
        httpStatus: lastClassified?.httpStatus,
        attempts: attempt,
        durationMs: Date.now() - beatStartedAt,
        message: errMsg,
      });

      if (errCategory === "beat_content_or_prompt") {
        consecutivePromptFailures += 1;
      } else {
        consecutiveFailures += 1;
      }

      addErrorBreadcrumb({
        type: "harness",
        level: "error",
        message: `Beat failed: ${beat.locationName} (${errCategory}${lastClassified?.httpStatus ? ` · HTTP ${lastClassified.httpStatus}` : ""})`,
        data: { beatId: beat.id, attempt, maxAttempts, layerAction: effectiveProgressiveAction },
      });

      const exhaustedTransientRetries =
        (errCategory === "transient_retryable" || errCategory === "unknown") &&
        maxAttempts >= 2 &&
        attempt >= maxAttempts;

      const shouldTripImmediately =
        haltOnFatalError &&
        (lastClassified?.haltImmediately ||
          errCategory === "fatal_quota_exhausted" ||
          exhaustedTransientRetries);
      const shouldTripConsecutive =
        maxConsecutiveFailures > 0 &&
        (consecutiveFailures >= maxConsecutiveFailures ||
          consecutivePromptFailures >= Math.max(maxConsecutiveFailures + 1, 3));

      const willHalt = shouldTripImmediately || shouldTripConsecutive;
      const computedHaltReason = willHalt
        ? shouldTripImmediately
          ? exhaustedTransientRetries
            ? `Circuit breaker halted run at "${beat.locationName}" after exhausting ${attempt}/${maxAttempts} retry attempts (${errCategory}${lastClassified?.httpStatus ? ` · HTTP ${lastClassified.httpStatus}` : ""}): ${errMsg}`
            : `Circuit breaker halted run at "${beat.locationName}" (${errCategory}${lastClassified?.httpStatus ? ` · HTTP ${lastClassified.httpStatus}` : ""}): ${errMsg}`
          : `Circuit breaker halted run after ${Math.max(consecutiveFailures, consecutivePromptFailures)} consecutive failures (last at "${beat.locationName}"): ${errMsg}`
        : undefined;

      void reportClientError({
        source: "storyboard-harness",
        severity: willHalt ? "fatal" : "error",
        category: errCategory,
        module: "Storyboard Harness",
        message: computedHaltReason || errMsg,
        httpStatus: lastClassified?.httpStatus,
        novelId: plan.novelId,
        context: {
          assetFilter: plan.assetFilter,
          chapterFilter: plan.chapterFilter,
          modelPreset,
          progressiveLayering: useProgressiveLayers,
          enableDirectorQa,
          beatId: beat.id,
          beatLabel: rangeLabel,
          locationName: beat.locationName,
          visualKind: beat.visualKind,
          layerAction: effectiveProgressiveAction,
          baseSettingKey: baseKey,
          baseSourceBeatId: beat.baseSourceBeatId,
          layerId: beat.layerId,
          visualPrompt: beat.visualPrompt,
          attempt,
          maxAttempts,
          haltedRun: willHalt,
          exhaustedTransientRetries,
          generatedCountSoFar: generatedCount,
          failedCountSoFar: failedCount,
          recentRunLogs: runLogs.slice(-12),
        },
      });

      if (willHalt) {
        halted = true;
        haltCategory = errCategory;
        haltedAtBeatId = beat.id;
        haltReason = computedHaltReason;

        emitLog({
          level: "error",
          phase: "halt",
          beatId: beat.id,
          beatLabel: rangeLabel,
          locationName: beat.locationName,
          httpStatus: lastClassified?.httpStatus,
          errorCategory: errCategory,
          message: haltReason,
          errorDetail: errMsg,
        });
        await persistCurrentCheckpoint("halted", {
          reason: haltReason,
          category: haltCategory,
          beatId: haltedAtBeatId,
        });
        break;
      }
    }

    await persistCurrentCheckpoint("running");

    // Gentle pacing gap between image generation calls
    if (!signal?.aborted && interBeatDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, interBeatDelayMs));
    }
  }

  const remainingPendingCount = plan.beats.filter(
    (b) => liveProgressMap[b.id]?.status === "pending",
  ).length;
  const totalFailedInPlan = plan.beats.filter(
    (b) => liveProgressMap[b.id]?.status === "error",
  ).length;

  const finalRunStatus: StoryboardRunStatus = halted
    ? "halted"
    : signal?.aborted
      ? "cancelled"
      : totalFailedInPlan > 0 || remainingPendingCount > 0
        ? "completed_with_errors"
        : "completed";

  emitLog({
    level: halted || totalFailedInPlan > 0 ? "warn" : "success",
    phase: "checkpoint",
    message: `Run ended (${finalRunStatus}): ${generatedCount} generated, ${reusedBeatCount} reused, ${skippedExistingCount} kept, ${failedCount} failed, ${remainingPendingCount} pending.`,
  });

  await persistCurrentCheckpoint(finalRunStatus, {
    reason: haltReason,
    category: haltCategory,
    beatId: haltedAtBeatId,
  });

  return {
    generatedCount,
    progressiveLayerCount,
    zeroCostCompositeCount,
    qaAutoFixedCount,
    reusedBeatCount,
    skippedExistingCount,
    failedCount,
    boundPagesCount,
    remainingPendingCount,
    halted,
    haltReason,
    haltCategory,
    haltedAtBeatId,
    logs: runLogs,
  };
}

/**
 * Hands-free Straight-Through Storyboard Pipeline:
 * 1. Directs the chapter/novel storyboard with Gemini (`gemini-4-hydrogen`),
 *    optionally orchestrating progressive Nano Banana 3 Layer 0 + transparent overlays.
 * 2. Immediately persists the directed plan as a resumable checkpoint.
 * 3. Executes the directed storyboard end-to-end with circuit-breaker protection,
 *    structured status/error logging, and automatic S3 checkpointing after each beat.
 */
export async function runStraightThroughStoryboard(params: {
  novelId: string;
  novelTitle: string;
  author?: string;
  coverImage?: string;
  novelData: Novel;
  assetFilter: "abridged" | "unabridged";
  chapterFilter: string;
  stylePrompt: string;
  pacing: BackgroundPacingMode;
  allowLocationReuse: boolean;
  illustrateActionScenes: boolean;
  overwriteExisting: boolean;
  modelPreset: StageImageModelPreset;
  enableReferenceGrounding: boolean;
  autoDecomposeLayers: boolean;
  progressiveLayering: boolean;
  enableDirectorQa: boolean;
  recyclePreGeneratedAssets?: boolean;
  styleAnchors?: StyleAnchorRefInfo[];
  existingAssets: { key: string; url: string }[];
  existingPageOverrides: Record<string, string>;
  maxConsecutiveFailures?: number;
  haltOnFatalError?: boolean;
  persistCheckpoint?: boolean;
  signal?: AbortSignal;
  onAnalysisProgress?: (info: { currentChapter: number; totalChapters: number; chapterTitle: string }) => void;
  onPlanReady?: (plan: BackgroundStoryboardPlan) => void;
  onBeatProgress: (progress: BeatExecutionProgress) => void;
  onApplyPageBindings: (bindings: Record<string, string>) => Promise<void>;
  onLogEntry?: (entry: StoryboardRunLogEntry) => void;
  onCheckpointSaved?: (checkpoint: StoryboardRunCheckpoint) => void;
}): Promise<{
  plan: BackgroundStoryboardPlan;
  summary: StoryboardExecutionSummary;
}> {
  const {
    novelId,
    novelTitle,
    author,
    coverImage,
    novelData,
    assetFilter,
    chapterFilter,
    stylePrompt,
    pacing,
    allowLocationReuse,
    illustrateActionScenes,
    overwriteExisting,
    modelPreset,
    enableReferenceGrounding,
    autoDecomposeLayers,
    progressiveLayering,
    enableDirectorQa,
    recyclePreGeneratedAssets = false,
    styleAnchors,
    existingAssets,
    existingPageOverrides,
    maxConsecutiveFailures = 2,
    haltOnFatalError = true,
    persistCheckpoint = true,
    signal,
    onAnalysisProgress,
    onPlanReady,
    onBeatProgress,
    onApplyPageBindings,
    onLogEntry,
    onCheckpointSaved,
  } = params;

  const presetMeta =
    STAGE_IMAGE_MODEL_PRESETS[modelPreset] || STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux;
  const effectiveProgressive = Boolean(presetMeta.supportsLayeredOutput && progressiveLayering);

  const initialLogs: StoryboardRunLogEntry[] = [];
  const pushAnalysisLog = (input: Omit<StoryboardRunLogEntry, "id" | "timestamp">) => {
    const entry = createRunLogEntry(input);
    initialLogs.push(entry);
    onLogEntry?.(entry);
  };

  const isPerPage = pacing === "per_page";
  const effectiveAllowLocationReuse = isPerPage ? false : allowLocationReuse;
  const effectiveRecyclePreGeneratedAssets =
    isPerPage && !effectiveProgressive ? false : recyclePreGeneratedAssets;

  pushAnalysisLog({
    level: "info",
    phase: "analysis",
    message: `Starting Gemini storyboard direction for ${novelTitle} (chapter=${chapterFilter}, pacing=${pacing}, mode=${effectiveProgressive ? "progressive_layered" : "standard"}${effectiveRecyclePreGeneratedAssets ? ", recycle_assets=on" : ""}).`,
  });

  const analysisStartedAt = Date.now();
  let plan: BackgroundStoryboardPlan;
  try {
    plan = await analyzeNovelBackgroundStoryboard({
      novelId,
      novelTitle,
      author,
      novelData,
      assetFilter,
      chapterFilter,
      stylePrompt,
      pacing,
      allowLocationReuse: effectiveAllowLocationReuse,
      illustrateActionScenes,
      progressiveLayering: effectiveProgressive,
      recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
      existingAssets,
      existingPageOverrides,
      signal,
      onProgress: onAnalysisProgress,
    });
  } catch (err: any) {
    const classified = classifyHarnessApiError(err);
    pushAnalysisLog({
      level: "error",
      phase: "analysis",
      httpStatus: classified.httpStatus,
      errorCategory: classified.category,
      durationMs: Date.now() - analysisStartedAt,
      message: `Storyboard analysis failed: ${classified.summary}`,
      errorDetail: classified.rawMessage,
    });
    throw err;
  }

  pushAnalysisLog({
    level: "success",
    phase: "analysis",
    durationMs: Date.now() - analysisStartedAt,
    message: `Director planned ${plan.beats.length} beats across ${plan.totalPages} pages${plan.usedFallbackHeuristic ? " (fallback heuristic used)" : ""}.`,
  });

  onPlanReady?.(plan);

  if (persistCheckpoint && plan.beats.length > 0) {
    const initialMap: Record<string, BeatExecutionProgress> = {};
    for (const b of plan.beats) {
      const coveredCount = b.coveredPages.length;
      initialMap[b.id] = {
        beatId: b.id,
        label:
          coveredCount > 1
            ? `${b.anchorPage.label} (+${coveredCount - 1} held)`
            : b.anchorPage.label,
        locationName: b.locationName,
        coveredCount,
        status: "pending",
      };
    }
    const plannedCheckpoint: StoryboardRunCheckpoint = {
      version: 1,
      savedAt: new Date().toISOString(),
      novelId,
      assetFilter,
      chapterFilter,
      modelPreset,
      progressiveLayering: effectiveProgressive,
      enableDirectorQa: Boolean(effectiveProgressive && enableDirectorQa),
      enableReferenceGrounding,
      ...(Array.isArray(styleAnchors) ? { selectedStyleAnchors: styleAnchors } : {}),
      runStatus: "planned",
      plan,
      beatProgressMap: initialMap,
      logs: [...initialLogs],
    };
    await saveStoryboardCheckpoint(plannedCheckpoint);
    onCheckpointSaved?.(plannedCheckpoint);
  }

  if (signal?.aborted || plan.beats.length === 0) {
    return {
      plan,
      summary: {
        generatedCount: 0,
        progressiveLayerCount: 0,
        zeroCostCompositeCount: 0,
        qaAutoFixedCount: 0,
        reusedBeatCount: 0,
        skippedExistingCount: 0,
        failedCount: 0,
        boundPagesCount: 0,
        remainingPendingCount: plan.beats.length,
        halted: false,
        logs: initialLogs,
      },
    };
  }

  const characterSprites = buildCharacterSpriteIndex(novelData.characters, existingAssets);
  const initialStyleAnchor = resolveNovelCoverStyleAnchor({
    novelId,
    novelTitle,
    coverImage,
    existingAssets,
  });

  const summary = await executeBackgroundStoryboardPlan({
    plan,
    overwriteExisting,
    modelPreset,
    enableReferenceGrounding,
    autoDecomposeLayers: Boolean(
      presetMeta.supportsLayeredOutput && !effectiveProgressive && autoDecomposeLayers,
    ),
    progressiveLayering: effectiveProgressive,
    enableDirectorQa: Boolean(presetMeta.supportsLayeredOutput && enableDirectorQa),
    initialStyleAnchor,
    styleAnchors,
    characterSprites,
    maxConsecutiveFailures,
    haltOnFatalError,
    persistCheckpoint,
    initialLogs,
    signal,
    onBeatProgress,
    onApplyPageBindings,
    onLogEntry,
    onCheckpointSaved,
  });

  return { plan, summary };
}

/**
 * Iteratively refines an already-generated beat stage image via GPT Image 2.5 Flare
 * across multiple conversational turns (`previous_response_id` chaining when available,
 * or grounding on the existing S3 stage image + style/character anchors on the first refine turn).
 */
export async function refineBeatImageConversationally(params: {
  plan: BackgroundStoryboardPlan;
  beat: BackgroundBeatPlan;
  refinementInstruction: string;
  previousResponseId?: string;
  currentBeatS3Key?: string;
  styleAnchor?: StyleAnchorRefInfo | null;
  styleAnchors?: StyleAnchorRefInfo[];
  characterSprites?: CharacterSpriteRefInfo[];
  enableReferenceGrounding?: boolean;
  turnCount?: number;
  signal?: AbortSignal;
  onApplyPageBindings: (bindings: Record<string, string>) => Promise<void>;
}): Promise<{
  responseId?: string;
  assetUrl: string;
  s3Path: string;
  appliedReferencesCount: number;
  turnCount: number;
}> {
  const {
    plan,
    beat,
    refinementInstruction,
    previousResponseId,
    currentBeatS3Key,
    styleAnchor = null,
    styleAnchors,
    characterSprites = [],
    enableReferenceGrounding = true,
    turnCount = 1,
    signal,
    onApplyPageBindings,
  } = params;

  const trimmedInstruction = refinementInstruction.trim();
  if (!trimmedInstruction) {
    throw new Error("Please enter a refinement instruction.");
  }

  const presetMeta = STAGE_IMAGE_MODEL_PRESETS.openai_gpt_image_flare;
  const s3Path =
    currentBeatS3Key ||
    `novels/${plan.novelId}/pages/${plan.assetFilter}/${beat.anchorPage.pageKey}.jpg`;

  // When chaining onto an active Responses API thread, OpenAI already holds the image & context.
  // When starting refinement from an existing S3 stage image (no prior responseId yet), attach
  // the current stage image as the primary continuity frame alongside style & character sprites.
  const referenceImages: ImageReferenceSpec[] = previousResponseId
    ? []
    : buildBeatReferenceImages({
        beat,
        preset: presetMeta,
        enableReferenceGrounding,
        styleAnchor,
        styleAnchors,
        continuityAnchor: {
          label: `${beat.locationName} Current Stage Image`,
          s3Key: s3Path,
        },
        spriteIndex: characterSprites,
      });

  const promptToSend = previousResponseId
    ? trimmedInstruction
    : `Refine the attached current stage image for "${beat.locationName}" using these exact edits: ${trimmedInstruction}\n\nKeep the existing scene's overall lighting, painterly style, and unaffected composition consistent with the original beat: ${beat.visualPrompt}`;

  const generated = await generateImageDetailed(promptToSend, {
    aspectRatio: "16:9",
    provider: "openai",
    model: presetMeta.model,
    quality: presetMeta.quality || "high",
    previousResponseId,
    referenceImages,
    signal,
  });

  await uploadToS3(s3Path, generated.base64, "image/jpeg", {
    archiveReason: "harness-conversational-refine",
  });

  const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
  await deleteFromCache("backgrounds", assetUrl);

  const nextTurnCount = turnCount + 1;
  try {
    const metaKey = s3Path.replace(/\.jpg$/i, ".json");
    await uploadMetadataWithHistory(
      metaKey,
      {
        prompt: `${beat.visualPrompt}\n[Refinement Turn ${nextTurnCount}]: ${trimmedInstruction}`,
        refinementInstruction: trimmedInstruction,
        generatedAt: new Date().toISOString(),
        novelId: plan.novelId,
        sceneId: beat.anchorPage.sceneId,
        pageIndex: beat.anchorPage.pageIndex,
        type: "story-beat",
        beatId: beat.id,
        changeType: beat.changeType,
        visualKind: beat.visualKind,
        settingKey: beat.settingKey,
        locationName: beat.locationName,
        indoorOutdoor: beat.indoorOutdoor,
        timeOfDay: beat.timeOfDay,
        plotPoint: beat.plotPoint,
        focalVisuals: beat.focalVisuals,
        reason: beat.reason,
        imagePreset: presetMeta.id,
        provider: "openai",
        model: presetMeta.model,
        ...(generated.responseId ? { responseId: generated.responseId } : {}),
        turnCount: nextTurnCount,
        coveredPageKeys: beat.coveredPages.map((p) => p.pageKey),
      },
      s3Path,
      { alreadyArchived: true },
    );
  } catch (metaErr) {
    console.warn("[BackgroundHarness] Failed to save refined beat metadata:", metaErr);
  }

  const bindings: Record<string, string> = {};
  for (const p of beat.coveredPages) {
    bindings[p.pageKey] = assetUrl;
  }
  await onApplyPageBindings(bindings);

  return {
    responseId: generated.responseId,
    assetUrl,
    s3Path,
    appliedReferencesCount: generated.appliedReferencesCount || referenceImages.length,
    turnCount: nextTurnCount,
  };
}

/**
 * Loads any previously saved Nano Banana 3 separated layers from a beat's S3 metadata JSON.
 */
export async function loadSavedBeatLayers(baseS3Key: string): Promise<StageImageLayer[]> {
  if (!baseS3Key) return [];
  const metaKey = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, ".json");
  const meta = await getS3Metadata(metaKey, Date.now()).catch(() => null);
  if (!meta || !Array.isArray(meta.layers)) return [];
  return meta.layers.filter(
    (l: any) => l && typeof l.id === "string" && typeof l.s3Key === "string",
  ) as StageImageLayer[];
}

/**
 * Splits a beat's flat stage image into separate editable Background, Foreground, and Text
 * raster layers using Nano Banana 3 and persists the layer manifest in S3 metadata.
 */
export async function decomposeBeatIntoEditableLayers(params: {
  plan: BackgroundStoryboardPlan;
  beat: BackgroundBeatPlan;
  currentBeatS3Key?: string;
  includeTextLayer?: boolean;
  signal?: AbortSignal;
}): Promise<{
  s3Path: string;
  layers: StageImageLayer[];
  notes?: string;
}> {
  const { plan, beat, currentBeatS3Key, includeTextLayer = true, signal } = params;
  const s3Path =
    currentBeatS3Key ||
    `novels/${plan.novelId}/pages/${plan.assetFilter}/${beat.anchorPage.pageKey}.jpg`;

  const result = await decomposeStageImageLayers({
    baseS3Key: s3Path,
    sourceS3Key: s3Path,
    aspectRatio: "16:9",
    imageSize: "1K",
    locationName: beat.locationName,
    visualPrompt: beat.visualPrompt,
    includeTextLayer,
    signal,
  });

  try {
    const metaKey = s3Path.replace(/\.(jpe?g|png|webp)$/i, ".json");
    const existingMeta = (await getS3Metadata(metaKey, Date.now()).catch(() => null)) || {};
    await uploadMetadataWithHistory(metaKey, {
      ...existingMeta,
      prompt: existingMeta.prompt || beat.visualPrompt,
      novelId: plan.novelId,
      beatId: beat.id,
      locationName: beat.locationName,
      layers: result.layers,
      layersUpdatedAt: new Date().toISOString(),
    });
  } catch (metaErr) {
    console.warn("[BackgroundHarness] Failed to persist decomposed layers metadata:", metaErr);
  }

  return {
    s3Path,
    layers: result.layers,
    notes: result.notes,
  };
}

/**
 * Modifies ONLY a single targeted layer (Background, Foreground, Object, or Text) via
 * Nano Banana 3, then losslessly re-composites all visible layers into the beat's stage
 * image so untouched layers suffer zero degradation across follow-up turns.
 */
export async function editBeatLayerWithoutDegradingOthers(params: {
  plan: BackgroundStoryboardPlan;
  beat: BackgroundBeatPlan;
  baseS3Key: string;
  layers: StageImageLayer[];
  targetLayerId: string;
  targetLayerKind: StageLayerKind;
  targetLayerLabel?: string;
  instruction: string;
  styleAnchor?: StyleAnchorRefInfo | null;
  styleAnchors?: StyleAnchorRefInfo[];
  characterSprites?: CharacterSpriteRefInfo[];
  enableReferenceGrounding?: boolean;
  signal?: AbortSignal;
  onApplyPageBindings: (bindings: Record<string, string>) => Promise<void>;
}): Promise<{
  updatedLayers: StageImageLayer[];
  compositeUrl: string;
  s3Path: string;
  notes?: string;
}> {
  const {
    plan,
    beat,
    baseS3Key,
    layers,
    targetLayerId,
    targetLayerKind,
    targetLayerLabel,
    instruction,
    styleAnchor = null,
    styleAnchors,
    characterSprites = [],
    enableReferenceGrounding = true,
    signal,
    onApplyPageBindings,
  } = params;

  const trimmed = instruction.trim();
  if (!trimmed) {
    throw new Error("Please enter a modification instruction for the selected layer.");
  }

  // Attach style guide anchors and (for foreground/object layers) matched character sprites
  const referenceImages: ImageReferenceSpec[] = [];
  if (enableReferenceGrounding) {
    const resolvedStyleAnchors = Array.isArray(styleAnchors)
      ? styleAnchors
      : styleAnchor
        ? [styleAnchor]
        : [];
    const seenStyle = new Set<string>();
    for (const anchor of resolvedStyleAnchors) {
      if (referenceImages.length >= 4) break;
      if (!anchor || (!anchor.s3Key && !anchor.staticCoverPath)) continue;
      const dedupe = getStyleAnchorKey(anchor);
      if (dedupe && seenStyle.has(dedupe)) continue;
      if (dedupe) seenStyle.add(dedupe);
      referenceImages.push({
        role: "style",
        label: anchor.label,
        s3Key: anchor.s3Key,
        staticCoverPath: anchor.staticCoverPath,
      });
    }
    if (targetLayerKind === "foreground" || targetLayerKind === "object") {
      const matched = matchCharacterSpritesForBeat(beat, characterSprites, 3);
      for (const sprite of matched) {
        referenceImages.push({
          role: "character",
          label: sprite.name,
          description: sprite.description || undefined,
          s3Key: sprite.s3Key,
        });
      }
    }
  }

  // Back up the previous composite before overwriting so history stays recoverable
  const metaKey = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, ".json");
  const existingMeta = (await getS3Metadata(metaKey, Date.now()).catch(() => null)) || {};

  const editRes = await editStageImageLayer({
    baseS3Key,
    layerId: targetLayerId,
    layerKind: targetLayerKind,
    layerLabel: targetLayerLabel,
    instruction: trimmed,
    aspectRatio: "16:9",
    imageSize: "1K",
    scenePrompt: beat.visualPrompt,
    layers,
    referenceImages,
    signal,
  });

  let found = false;
  const updatedLayers: StageImageLayer[] = layers.map((layer) => {
    if (layer.id !== targetLayerId) return layer;
    found = true;
    return {
      ...layer,
      ...editRes.updatedLayer,
      visible: true,
      editCount: (layer.editCount || 0) + 1,
      lastEditInstruction: trimmed,
    };
  });
  if (!found) {
    updatedLayers.push({
      ...editRes.updatedLayer,
      visible: true,
      editCount: 1,
      lastEditInstruction: trimmed,
    });
  }

  await deleteFromCache("backgrounds", editRes.compositeUrl);

  try {
    await uploadMetadataWithHistory(
      metaKey,
      {
        ...existingMeta,
        prompt: `${existingMeta.prompt || beat.visualPrompt}\n[Layer Edit · ${targetLayerKind}]: ${trimmed}`,
        generatedAt: new Date().toISOString(),
        novelId: plan.novelId,
        beatId: beat.id,
        locationName: beat.locationName,
        imagePreset: "gemini_nano_banana_3",
        provider: "gemini",
        model: "gemini-nano-banana-3",
        layers: updatedLayers,
        layersUpdatedAt: new Date().toISOString(),
        coveredPageKeys: beat.coveredPages.map((p) => p.pageKey),
      },
      baseS3Key,
      { alreadyArchived: true },
    );
  } catch (metaErr) {
    console.warn("[BackgroundHarness] Failed to save layer edit metadata:", metaErr);
  }

  const bindings: Record<string, string> = {};
  for (const p of beat.coveredPages) {
    bindings[p.pageKey] = editRes.compositeUrl;
  }
  await onApplyPageBindings(bindings);

  return {
    updatedLayers,
    compositeUrl: editRes.compositeUrl,
    s3Path: baseS3Key,
    notes: editRes.notes,
  };
}

/**
 * Losslessly re-composites ONLY the visible layers for a beat (zero AI generation cost)
 * when toggling Foreground, Object, or Text visibility on/off.
 */
export async function applyBeatLayerVisibilityComposite(params: {
  plan: BackgroundStoryboardPlan;
  beat: BackgroundBeatPlan;
  baseS3Key: string;
  layers: StageImageLayer[];
  signal?: AbortSignal;
  onApplyPageBindings: (bindings: Record<string, string>) => Promise<void>;
}): Promise<{ compositeUrl: string }> {
  const { plan, beat, baseS3Key, layers, signal, onApplyPageBindings } = params;

  const { compositeUrl } = await compositeStageImageLayers({
    baseS3Key,
    layers,
    signal,
  });

  await deleteFromCache("backgrounds", compositeUrl);

  try {
    const metaKey = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, ".json");
    const existingMeta = (await getS3Metadata(metaKey, Date.now()).catch(() => null)) || {};
    await uploadMetadataWithHistory(metaKey, {
      ...existingMeta,
      novelId: plan.novelId,
      beatId: beat.id,
      locationName: beat.locationName,
      layers,
      layersUpdatedAt: new Date().toISOString(),
    });
  } catch (metaErr) {
    console.warn("[BackgroundHarness] Failed to save layer visibility metadata:", metaErr);
  }

  const bindings: Record<string, string> = {};
  for (const p of beat.coveredPages) {
    bindings[p.pageKey] = compositeUrl;
  }
  await onApplyPageBindings(bindings);

  return { compositeUrl };
}
