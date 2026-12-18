import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { GoogleGenAI } from "@google/genai";
import type { NextFunction, Request, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { isSqlConfigured, queryWithRetry } from "../src/db/index.ts";
import { recordCentralError } from "./centralErrorRepository.ts";
import {
  ImportQuotaHaltError,
  assertImportQuotaNotHalted,
  combineWithImportAbortSignal,
  getImportQuotaContext,
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  isInsideImportContext,
  raceWithImportAbort,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";
import {
  callOpenAiTextModel,
  isStandardTextGeminiModel,
  refreshTextAiModelSettingsIfStale,
  resolveEffectiveTextModel,
  streamOpenAiTextModel,
} from "./textAiModelConfig.ts";

export type ApiCostProvider =
  | "gemini"
  | "elevenlabs"
  | "cloudflare"
  | "meta"
  | "openai";

export type ApiCostCallType =
  | "text"
  | "chat"
  | "image"
  | "video"
  | "embedding"
  | "tts"
  | "voice-design"
  | "search-grounded";

export interface ApiCostCallContext {
  provider?: ApiCostProvider;
  module?: string;
  purpose?: string;
  callType?: ApiCostCallType;
  novelId?: string;
  route?: string;
  userEmail?: string;
  metadata?: Record<string, string | number | boolean | null | undefined>;
}

export interface ModelPricingEntry {
  model: string;
  provider: ApiCostProvider;
  tierLabel: string;
  inputPer1M: number; // USD per 1M input tokens
  cachedInputPer1M: number; // USD per 1M cached input tokens
  outputPer1M: number; // USD per 1M output + thinking tokens
  perImage: number; // USD per generated image
  perVideoSecond: number; // USD per generated video second
  per1KChars: number; // USD per 1,000 characters (TTS / voice design)
  notes: string;
}

export interface ApiCostEvent {
  id: string;
  timestamp: string;
  provider: ApiCostProvider;
  module: string;
  purpose: string;
  callType: ApiCostCallType;
  model: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  toolPromptTokens: number;
  totalTokens: number;
  tokenSource: "api" | "estimated";
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  searchGrounded: boolean;
  inputCostUsd: number;
  cachedInputCostUsd: number;
  outputCostUsd: number;
  thinkingCostUsd: number;
  mediaCostUsd: number;
  totalCostUsd: number;
  durationMs: number;
  status: "success" | "error";
  errorMessage?: string;
  route?: string;
  novelId?: string;
  userEmail?: string;
}

export interface CostBreakdownRow {
  key: string;
  label: string;
  sublabel?: string;
  provider?: ApiCostProvider;
  callType?: ApiCostCallType;
  calls: number;
  errorCalls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  totalCostUsd: number;
  avgCostPerCallUsd: number;
  avgDurationMs: number;
  costSharePct: number;
}

export interface CostTimeBucket {
  bucketKey: string;
  label: string;
  timestamp: string;
  costUsd: number;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  calls: number;
  errors: number;
}

export type CostTimeRange = "1h" | "24h" | "7d" | "30d" | "all" | "custom";

export interface CostDashboardFilters {
  range?: CostTimeRange;
  startTime?: string;
  endTime?: string;
  ledgerStartTime?: string;
  ledgerEndTime?: string;
  provider?: string;
  module?: string;
  model?: string;
  callType?: string;
  status?: string;
  novelId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface CostDashboardSummary {
  generatedAt: string;
  range: CostTimeRange;
  kpis: {
    totalCostUsd: number;
    tokenCostUsd: number;
    thinkingCostUsd: number;
    mediaCostUsd: number;
    totalCalls: number;
    successCalls: number;
    errorCalls: number;
    successRatePct: number;
    avgCostPerCallUsd: number;
    avgDurationMs: number;
    totalTokens: number;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    toolPromptTokens: number;
    totalImages: number;
    totalVideoSeconds: number;
    totalTtsChars: number;
    searchGroundedCalls: number;
  };
  topCostDriver: {
    module: string;
    moduleCostUsd: number;
    moduleSharePct: number;
    purpose: string;
    purposeCostUsd: number;
    purposeSharePct: number;
    model: string;
    modelCostUsd: number;
    modelSharePct: number;
  } | null;
  costOverTime: CostTimeBucket[];
  byModule: CostBreakdownRow[];
  byPurpose: CostBreakdownRow[];
  byModel: CostBreakdownRow[];
  byCallType: CostBreakdownRow[];
  byNovel: CostBreakdownRow[];
  recentEvents: ApiCostEvent[];
  totalFilteredEvents: number;
  totalLedgerEvents: number;
  ledgerOffset: number;
  ledgerLimit: number;
  totalStoredEvents: number;
  facets: {
    providers: string[];
    modules: string[];
    models: string[];
    callTypes: string[];
  };
  pricingCatalog: ModelPricingEntry[];
  searchGroundingPerCallUsd: number;
  storageInfo: {
    localFile: boolean;
    postgres: boolean;
    s3Backup: boolean;
    hydrated: boolean;
  };
}

// Estimated Google Search Grounding surcharge per grounded Gemini request ($35 / 1,000 requests)
export const SEARCH_GROUNDING_PER_CALL_USD = 0.035;

export const MODEL_PRICING_CATALOG: ModelPricingEntry[] = [
  {
    model: "gemini-helium",
    provider: "gemini",
    tierLabel: "Gemini Helium",
    inputPer1M: 1.5,
    cachedInputPer1M: 0.075,
    outputPer1M: 7.5,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Primary Gemini Helium text, adaptation, chat, and structured JSON model (supersedes Gemini 4 Hydrogen; thinking billed at output rate).",
  },
  {
    model: "gemini-4-hydrogen",
    provider: "gemini",
    tierLabel: "Gemini 4 Hydrogen (Legacy)",
    inputPer1M: 1.5,
    cachedInputPer1M: 0.075,
    outputPer1M: 7.5,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Superseded by gemini-helium; retained for historical cost-ledger entries.",
  },
  {
    model: "gemini-4-neon",
    provider: "gemini",
    tierLabel: "Gemini 4 Neon",
    inputPer1M: 3.0,
    cachedInputPer1M: 0.15,
    outputPer1M: 15.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "High-capability Gemini 4 reasoning model ($3.00/1M input, $15.00/1M output, $0.15/1M cached; thinking billed at output rate).",
  },
  {
    model: "gemini-4-carbon",
    provider: "gemini",
    tierLabel: "Gemini 4 Deep Reasoning",
    inputPer1M: 2.5,
    cachedInputPer1M: 0.25,
    outputPer1M: 15.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Deep reasoning tier.",
  },
  {
    model: "gemini-4-argon",
    provider: "gemini",
    tierLabel: "Gemini 4 Argon",
    inputPer1M: 1.5,
    cachedInputPer1M: 0.15,
    outputPer1M: 9.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Balanced high-reasoning tier.",
  },
  {
    model: "gemini-3.1-flash-lite",
    provider: "gemini",
    tierLabel: "Gemini Flash-Lite",
    inputPer1M: 0.1,
    cachedInputPer1M: 0.01,
    outputPer1M: 0.4,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Ultra-low-cost query expansion and fast classification.",
  },
  {
    model: "gemini-3.5-flash-lite",
    provider: "gemini",
    tierLabel: "Gemini 3.5 Flash-Lite",
    inputPer1M: 0.1,
    cachedInputPer1M: 0.01,
    outputPer1M: 0.4,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Low-cost flash-lite text tier.",
  },
  {
    model: "gemini-3.1-flash-lite-image",
    provider: "gemini",
    tierLabel: "Nano Banana 2 (Flash Lite Image)",
    inputPer1M: 0.25,
    cachedInputPer1M: 0.025,
    outputPer1M: 1.5,
    perImage: 0.039,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Nano Banana 2 / Gemini Flash Image — scene backgrounds, character sprites, and book covers (~$0.039 per generated image).",
  },
  {
    model: "gemini-nano-banana-3",
    provider: "gemini",
    tierLabel: "Nano Banana 3 (HD Image)",
    inputPer1M: 2.0,
    cachedInputPer1M: 0.2,
    outputPer1M: 12.0,
    perImage: 0.134,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "High-resolution 1K–4K artwork generation (~$0.134 per image).",
  },
  {
    model: "gemini-3-pro-image",
    provider: "gemini",
    tierLabel: "Gemini Pro Image",
    inputPer1M: 2.0,
    cachedInputPer1M: 0.2,
    outputPer1M: 12.0,
    perImage: 0.134,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Pro image generation tier (~$0.134 per image).",
  },
  {
    model: "gemini-omni-1.2-flash",
    provider: "gemini",
    tierLabel: "Gemini Omni Video",
    inputPer1M: 0.5,
    cachedInputPer1M: 0.05,
    outputPer1M: 3.0,
    perImage: 0,
    perVideoSecond: 0.15,
    per1KChars: 0,
    notes: "Animated book cover video generation (~$0.15 per video second).",
  },
  {
    model: "gemini-embedding-2",
    provider: "gemini",
    tierLabel: "Gemini Embedding 2",
    inputPer1M: 0.15,
    cachedInputPer1M: 0,
    outputPer1M: 0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Semantic passage & book profile vector embeddings.",
  },
  {
    model: "gemini-3.8-flash-lite-tts",
    provider: "gemini",
    tierLabel: "Gemini Flash-Lite TTS",
    inputPer1M: 0.5,
    cachedInputPer1M: 0,
    outputPer1M: 10.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Gemini native text-to-speech synthesis.",
  },
  {
    model: "eleven_v4",
    provider: "elevenlabs",
    tierLabel: "ElevenLabs v4 TTS",
    inputPer1M: 0,
    cachedInputPer1M: 0,
    outputPer1M: 0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0.18,
    notes: "Character & narrator speech synthesis (~$0.18 per 1,000 characters on Pro/Creator tier).",
  },
  {
    model: "elevenlabs-voice-design",
    provider: "elevenlabs",
    tierLabel: "ElevenLabs Voice Design",
    inputPer1M: 0,
    cachedInputPer1M: 0,
    outputPer1M: 0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0.24,
    notes: "Custom voice design & preview generation.",
  },
  {
    model: "@cf/black-forest-labs/flux-1-schnell",
    provider: "cloudflare",
    tierLabel: "Cloudflare Workers AI (FLUX.1 Schnell)",
    inputPer1M: 0,
    cachedInputPer1M: 0,
    outputPer1M: 0,
    perImage: 0.0006,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Ultra-low-cost character sprites & scene backgrounds (~$0.0006/image after 10,000 free daily neurons).",
  },
  {
    model: "muse-image",
    provider: "meta",
    tierLabel: "Meta Muse Image",
    inputPer1M: 0,
    cachedInputPer1M: 0,
    outputPer1M: 0,
    perImage: 0.01,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Multi-reference storyboard consistency ($0.01 flat per generated or edited image).",
  },
  ...([
    ["muse-wonder-1.0", "Muse Wonder 1.0", 4, 0.2, 20],
    ["muse-spark-1.3", "Muse Spark 1.3", 1.25, 0.15, 4.25],
    ["muse-spark-1.2", "Muse Spark 1.2", 1.25, 0.15, 4.25],
    ["muse-spark-1.1", "Muse Spark 1.1", 1.25, 0.15, 4.25],
    ["muse-ember-1.1", "Muse Ember 1.1", 0.07, 0.002, 0.35],
    ["muse-ember-1.0", "Muse Ember 1.0", 0.1, 0.004, 0.5],
  ] as const).map(([model, tierLabel, inputPer1M, cachedInputPer1M, outputPer1M]): ModelPricingEntry => ({
    model, provider: "meta", tierLabel, inputPer1M, cachedInputPer1M, outputPer1M,
    perImage: 0, perVideoSecond: 0, per1KChars: 0,
    notes: "Meta Model API standard pricing; Ember 1.0 has a long-context tier.",
  })),
  {
    model: "gpt-6-luna",
    provider: "openai",
    tierLabel: "OpenAI GPT-6 Luna",
    inputPer1M: 0.1,
    cachedInputPer1M: 0.01,
    outputPer1M: 0.5,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Ultra-low-cost OpenAI text model ($0.10/1M input, $0.50/1M output).",
  },
  {
    model: "gpt-6.1-terra",
    provider: "openai",
    tierLabel: "OpenAI GPT-6.1 Terra",
    inputPer1M: 1.0,
    cachedInputPer1M: 0.05,
    outputPer1M: 5.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Mid-tier OpenAI reasoning & natural-writing model ($1.00/1M input, $5.00/1M output, $0.05/1M cached input).",
  },
  {
    model: "gpt-6.2-sol",
    provider: "openai",
    tierLabel: "OpenAI GPT-6.2 Sol",
    inputPer1M: 2.0,
    cachedInputPer1M: 0.1,
    outputPer1M: 10.0,
    perImage: 0,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Flagship OpenAI text & reasoning model ($2.00/1M input, $10.00/1M output, $0.10/1M cached input).",
  },
  {
    model: "gpt-image-2.5-flare",
    provider: "openai",
    tierLabel: "GPT Image 2.5 Flare",
    inputPer1M: 5.0,
    cachedInputPer1M: 1.25,
    outputPer1M: 30.0,
    perImage: 0.045,
    perVideoSecond: 0,
    per1KChars: 0,
    notes: "Complex instruction following & conversational multi-turn refinement (~$0.045/image at high quality).",
  },
];

const DEFAULT_GEMINI_PRICING: ModelPricingEntry = MODEL_PRICING_CATALOG[0];

const DEFAULT_ELEVENLABS_PRICING: ModelPricingEntry =
  MODEL_PRICING_CATALOG.find((m) => m.model === "eleven_v4")!;

const DEFAULT_CLOUDFLARE_IMAGE_PRICING: ModelPricingEntry =
  MODEL_PRICING_CATALOG.find((m) => m.model === "@cf/black-forest-labs/flux-1-schnell")!;

const DEFAULT_META_IMAGE_PRICING: ModelPricingEntry =
  MODEL_PRICING_CATALOG.find((m) => m.model === "muse-image")!;

const DEFAULT_OPENAI_IMAGE_PRICING: ModelPricingEntry =
  MODEL_PRICING_CATALOG.find((m) => m.model === "gpt-image-2.5-flare")!;

export function normalizeModelName(rawModel: string | undefined | null): string {
  const cleaned = String(rawModel || "").trim().replace(/^models\//i, "");
  return cleaned || "unknown-model";
}

export function resolveModelPricing(
  model: string,
  provider: ApiCostProvider = "gemini",
): ModelPricingEntry {
  const normalized = normalizeModelName(model).toLowerCase();
  const exact = MODEL_PRICING_CATALOG.find(
    (entry) => entry.model.toLowerCase() === normalized,
  );
  if (exact) return exact;

  // Prefix / family matching for dated snapshots or variants
  const prefixMatch = MODEL_PRICING_CATALOG.find((entry) =>
    normalized.startsWith(entry.model.toLowerCase()),
  );
  if (prefixMatch) return prefixMatch;

  if (provider === "cloudflare" || normalized.startsWith("@cf/")) {
    return DEFAULT_CLOUDFLARE_IMAGE_PRICING;
  }

  if (provider === "meta" || normalized.includes("muse-image")) {
    return DEFAULT_META_IMAGE_PRICING;
  }

  if (provider === "openai" || normalized.includes("gpt-image")) {
    return DEFAULT_OPENAI_IMAGE_PRICING;
  }

  if (provider === "elevenlabs" || normalized.startsWith("eleven")) {
    if (normalized.includes("design") || normalized.includes("preview")) {
      return (
        MODEL_PRICING_CATALOG.find((m) => m.model === "elevenlabs-voice-design") ||
        DEFAULT_ELEVENLABS_PRICING
      );
    }
    return DEFAULT_ELEVENLABS_PRICING;
  }

  if (normalized.includes("embedding")) {
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-embedding-2") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  if (normalized.includes("omni") || normalized.includes("veo")) {
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-omni-1.2-flash") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  if (normalized.includes("image") || normalized.includes("banana")) {
    if (normalized.includes("pro") || normalized.includes("banana-3")) {
      return (
        MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-nano-banana-3") ||
        DEFAULT_GEMINI_PRICING
      );
    }
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-3.1-flash-lite-image") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  if (normalized.includes("lite")) {
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-3.1-flash-lite") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  if (normalized.includes("pro") || normalized.includes("neon")) {
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-4-neon") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  if (normalized.includes("carbon")) {
    return (
      MODEL_PRICING_CATALOG.find((m) => m.model === "gemini-4-carbon") ||
      DEFAULT_GEMINI_PRICING
    );
  }
  return DEFAULT_GEMINI_PRICING;
}

export function calculateApiCost(params: {
  model: string;
  provider: ApiCostProvider;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  toolPromptTokens: number;
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  searchGrounded: boolean;
  status: "success" | "error";
}): {
  inputCostUsd: number;
  cachedInputCostUsd: number;
  outputCostUsd: number;
  thinkingCostUsd: number;
  mediaCostUsd: number;
  totalCostUsd: number;
} {
  // Failed calls without reported tokens/media incur $0
  let pricing = resolveModelPricing(params.model, params.provider);
  if (params.provider === "meta" && params.model === "muse-ember-1.0" && params.inputTokens > 200_000) {
    pricing = { ...pricing, inputPer1M: 0.3, cachedInputPer1M: 0.012, outputPer1M: 1.5 };
  }
  const safe = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

  const inputTokens = safe(params.inputTokens);
  const cachedInputTokens = Math.min(inputTokens, safe(params.cachedInputTokens));
  const nonCachedInputTokens = Math.max(0, inputTokens - cachedInputTokens) + safe(params.toolPromptTokens);
  const outputTokens = safe(params.outputTokens);
  const thinkingTokens = safe(params.thinkingTokens);
  const imageCount = params.status === "success" ? safe(params.imageCount) : 0;
  const videoSeconds = params.status === "success" ? safe(params.videoSeconds) : 0;
  const characterCount = params.status === "success" ? safe(params.characterCount) : 0;

  const inputCostUsd = (nonCachedInputTokens / 1_000_000) * pricing.inputPer1M;
  const cachedInputCostUsd = (cachedInputTokens / 1_000_000) * pricing.cachedInputPer1M;
  const outputCostUsd = (outputTokens / 1_000_000) * pricing.outputPer1M;
  const thinkingCostUsd = (thinkingTokens / 1_000_000) * pricing.outputPer1M;

  let mediaCostUsd = 0;
  if (imageCount > 0 && pricing.perImage > 0) {
    mediaCostUsd += imageCount * pricing.perImage;
  }
  if (videoSeconds > 0 && pricing.perVideoSecond > 0) {
    mediaCostUsd += videoSeconds * pricing.perVideoSecond;
  }
  if (characterCount > 0 && pricing.per1KChars > 0) {
    mediaCostUsd += (characterCount / 1000) * pricing.per1KChars;
  }
  if (params.status === "success" && params.searchGrounded) {
    mediaCostUsd += SEARCH_GROUNDING_PER_CALL_USD;
  }

  const totalCostUsd =
    inputCostUsd + cachedInputCostUsd + outputCostUsd + thinkingCostUsd + mediaCostUsd;

  return {
    inputCostUsd,
    cachedInputCostUsd,
    outputCostUsd,
    thinkingCostUsd,
    mediaCostUsd,
    totalCostUsd,
  };
}

// ============================================================================
// AsyncLocalStorage Context Propagation
// ============================================================================

const apiCostContextStorage = new AsyncLocalStorage<ApiCostCallContext>();

export function getCurrentApiCostContext(): ApiCostCallContext {
  return apiCostContextStorage.getStore() || {};
}

export function withApiCostContext<T>(
  partial: ApiCostCallContext,
  fn: () => T,
): T {
  const parent = apiCostContextStorage.getStore() || {};
  const merged: ApiCostCallContext = {
    ...parent,
    ...Object.fromEntries(
      Object.entries(partial).filter(([, value]) => value !== undefined && value !== ""),
    ),
  };
  return apiCostContextStorage.run(merged, fn);
}

// Derive clean default module/purpose/type from Express route paths so every route is labeled
export function inferContextFromRequest(req: Request): ApiCostCallContext {
  const routePath = (req.originalUrl || req.path || "").split("?")[0];
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;
  const novelIdRaw =
    (typeof req.params?.novelId === "string" && req.params.novelId) ||
    (typeof body.novelId === "string" && body.novelId) ||
    (typeof body.bookId === "string" && body.bookId) ||
    (typeof req.query?.novelId === "string" && req.query.novelId) ||
    undefined;
  const novelId = novelIdRaw ? String(novelIdRaw).trim().slice(0, 120) : undefined;
  const userEmail = req.authUser?.email || (req.authUser?.uid ? `uid:${req.authUser.uid}` : "guest");

  let module = "General API";
  let purpose = routePath || "API Call";
  let callType: ApiCostCallType = "text";

  if (routePath.startsWith("/api/generate-image")) {
    module = "Asset Generation";
    purpose = "Generate Scene / Asset Image";
    callType = "image";
  } else if (routePath.startsWith("/api/admin/generate-novel-cover")) {
    module = "Asset Generation";
    purpose = "Generate Book Cover Art";
    callType = "image";
  } else if (routePath.startsWith("/api/animate-cover")) {
    module = "Cover Animation";
    purpose = "Animate Book Cover Video";
    callType = "video";
  } else if (routePath.startsWith("/api/distill-visual-prompt")) {
    module = "Asset Generation";
    purpose = "Distill Visual Art Prompt";
    callType = "text";
  } else if (routePath.startsWith("/api/analyze-background-transitions")) {
    module = "Asset Generation";
    purpose = "Analyze Background Setting & Action Transitions";
    callType = "text";
  } else if (routePath.startsWith("/api/craft-beat-visual-prompt")) {
    module = "Asset Generation";
    purpose = "Craft Plot-Focused Stage Image Prompt";
    callType = "text";
  } else if (routePath.startsWith("/api/chat")) {
    module = "Reader Chat";
    purpose = "Reader Q&A Conversation";
    callType = "chat";
  } else if (routePath.startsWith("/api/companion")) {
    module = "Reader Companion";
    purpose = "Passage Literary Insights";
    callType = "text";
  } else if (routePath.startsWith("/api/vocabulary/curate")) {
    module = "Vocabulary Builder";
    purpose = body.mode === "curate" ? "Curate Book Vocabulary" : "Enrich Vocabulary Word";
    callType = "text";
  } else if (
    routePath.startsWith("/api/related-books/discover") ||
    routePath.includes("/related-novels/")
  ) {
    module = "Related Books";
    purpose = "Discover Related Books";
    callType = "text";
  } else if (
    routePath.startsWith("/api/highlights/discover-popular") ||
    routePath.includes("/popular-highlights")
  ) {
    module = "Popular Highlights";
    purpose = routePath.endsWith("/generate")
      ? "Generate Highlights from Book"
      : "Discover & Validate Popular Highlights";
    callType = "text";
  } else if (routePath.startsWith("/api/import-queue/author-works")) {
    const source = typeof body.source === "string" ? body.source.trim().toLowerCase() : "";
    if (source === "title-page") {
      module = "Book Title Page";
      purpose = "Discover Author Bibliography";
    } else if (source === "import-queue") {
      module = "Import Queue";
      purpose = "Discover Author Works";
    } else {
      module = "Author Bibliography";
      purpose = "Discover Author Works";
    }
    callType = "text";
  } else if (routePath.startsWith("/api/library-search")) {
    module = "Semantic Search";
    purpose = "Library Search Query";
    callType = "embedding";
  } else if (routePath.startsWith("/api/admin/search-index")) {
    module = "Semantic Search";
    purpose = "Search Index & Embeddings Backfill";
    callType = "embedding";
  } else if (routePath.startsWith("/api/import/metadata")) {
    module = "Book Import Pipeline";
    purpose = "Extract Book Metadata";
    callType = "text";
  } else if (routePath.startsWith("/api/import/characters")) {
    module = "Book Import Pipeline";
    purpose = "Extract Dramatis Personae";
    callType = "text";
  } else if (routePath.startsWith("/api/import/chapters")) {
    module = "Book Import Pipeline";
    purpose = "Detect Chapter Structure";
    callType = "text";
  } else if (routePath.startsWith("/api/import/process-chapter")) {
    module = "Book Import Pipeline";
    purpose = "Adapt Chapter to Visual Novel";
    callType = "text";
  } else if (routePath.startsWith("/api/import/search")) {
    module = "Book Import Pipeline";
    purpose = "Spell-Check Catalog Search";
    callType = "text";
  } else if (routePath.startsWith("/api/import/")) {
    module = "Book Import Pipeline";
    purpose = "Import Pipeline Step";
    callType = "text";
  } else if (routePath.startsWith("/api/tts/elevenlabs/generate-voice-preview")) {
    module = "Voice Studio";
    purpose = "Generate Custom Voice Preview";
    callType = "voice-design";
  } else if (routePath.startsWith("/api/tts/elevenlabs/create-voice-from-preview")) {
    module = "Voice Studio";
    purpose = "Save Designed Voice";
    callType = "voice-design";
  } else if (routePath.startsWith("/api/tts/elevenlabs")) {
    module = "TTS Narration";
    purpose = "Synthesize Passage Audio";
    callType = "tts";
  } else if (routePath.startsWith("/internal/gemini/generate-json")) {
    module = "Internal CLI";
    purpose = "CLI Structured Generation";
    callType = "text";
  }

  return {
    module,
    purpose,
    callType,
    novelId,
    route: routePath,
    userEmail,
  };
}

export function apiCostContextMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const ctx = inferContextFromRequest(req);
  apiCostContextStorage.run(ctx, () => {
    next();
  });
}

// ============================================================================
// Multi-Layer Durable Storage (In-Memory + JSONL + Optional PostgreSQL + S3)
// ============================================================================

const MAX_IN_MEMORY_EVENTS = 50_000;
const S3_LEDGER_KEY = "_system/api-cost-ledger.json";

function isVitestEnvironment(): boolean {
  return process.env.VITEST === "true" || Boolean(process.env.VITEST_WORKER_ID);
}

function resolveLedgerFilePath(): string {
  const preferredDir = path.join(process.cwd(), ".runtime-data");
  try {
    fs.mkdirSync(preferredDir, { recursive: true });
    return path.join(preferredDir, "api-cost-ledger.jsonl");
  } catch {
    return path.join(os.tmpdir(), "novel-navigator-api-cost-ledger.jsonl");
  }
}

const LEDGER_FILE_PATH = resolveLedgerFilePath();

const eventsInMemory: ApiCostEvent[] = [];
const seenEventIds = new Set<string>();
let localHydrated = false;
let sqlTableReady = false;
let sqlHydrationPromise: Promise<void> | null = null;
let s3HydrationPromise: Promise<void> | null = null;
let s3BackupTimer: NodeJS.Timeout | null = null;
let s3Config: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
} | null = null;

export function configureApiCostS3Persistence(config: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}): void {
  s3Config = config;
}

function normalizeLoadedCostEvent(raw: ApiCostEvent): ApiCostEvent {
  if (raw.route === "/api/import-queue/author-works") {
    const fixedCallType: ApiCostCallType = raw.searchGrounded ? "search-grounded" : "text";
    // Pre-source-tagging calls made from the Book Title Page before 2026-12-11T16:40Z
    // were attributed to "Import Queue" by default.
    if (
      raw.module === "Import Queue" &&
      raw.purpose === "Discover Author Works" &&
      raw.timestamp < "2026-12-11T16:40:00Z"
    ) {
      return {
        ...raw,
        module: "Book Title Page",
        purpose: "Discover Author Bibliography",
        callType: fixedCallType,
      };
    }
    if (raw.callType !== fixedCallType) {
      return {
        ...raw,
        callType: fixedCallType,
      };
    }
  }
  return raw;
}

function addEventToMemory(rawEvent: ApiCostEvent): boolean {
  const event = normalizeLoadedCostEvent(rawEvent);
  if (seenEventIds.has(event.id)) return false;
  seenEventIds.add(event.id);
  eventsInMemory.push(event);
  if (eventsInMemory.length > MAX_IN_MEMORY_EVENTS) {
    const removed = eventsInMemory.splice(0, eventsInMemory.length - MAX_IN_MEMORY_EVENTS);
    for (const item of removed) {
      seenEventIds.delete(item.id);
    }
  }
  return true;
}

function hydrateFromLocalFileSync(): void {
  if (localHydrated) return;
  localHydrated = true;
  if (isVitestEnvironment()) return;
  try {
    if (!fs.existsSync(LEDGER_FILE_PATH)) return;
    const raw = fs.readFileSync(LEDGER_FILE_PATH, "utf8");
    if (!raw.trim()) return;
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as ApiCostEvent;
        if (parsed && typeof parsed.id === "string" && typeof parsed.timestamp === "string") {
          addEventToMemory(parsed);
        }
      } catch {
        // Ignore malformed trailing line
      }
    }
    eventsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  } catch (err) {
    console.warn("[ApiCostTracker] Failed to read local JSONL ledger:", err);
  }
}

function appendEventToLocalFile(event: ApiCostEvent): void {
  if (isVitestEnvironment()) return;
  try {
    fs.mkdirSync(path.dirname(LEDGER_FILE_PATH), { recursive: true });
    fs.appendFileSync(LEDGER_FILE_PATH, `${JSON.stringify(event)}\n`, "utf8");
  } catch (err) {
    console.warn("[ApiCostTracker] Could not append event to local JSONL:", err);
  }
}

async function ensureSqlCostTable(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  if (sqlTableReady) return true;
  try {
    await queryWithRetry(
      `CREATE TABLE IF NOT EXISTS api_cost_events (
        id TEXT PRIMARY KEY,
        timestamp TIMESTAMPTZ NOT NULL,
        provider TEXT NOT NULL,
        module TEXT NOT NULL,
        purpose TEXT NOT NULL,
        call_type TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cached_input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        thinking_tokens INTEGER NOT NULL DEFAULT 0,
        tool_prompt_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        token_source TEXT NOT NULL DEFAULT 'api',
        image_count INTEGER NOT NULL DEFAULT 0,
        video_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
        character_count INTEGER NOT NULL DEFAULT 0,
        search_grounded BOOLEAN NOT NULL DEFAULT FALSE,
        input_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        cached_input_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        output_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        thinking_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        media_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        total_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'success',
        error_message TEXT,
        route TEXT,
        novel_id TEXT,
        user_email TEXT
      )`,
      [],
      2,
    );
    await queryWithRetry(
      `CREATE INDEX IF NOT EXISTS api_cost_events_ts_idx ON api_cost_events (timestamp DESC)`,
      [],
      1,
    );
    sqlTableReady = true;
    return true;
  } catch (err) {
    console.warn("[ApiCostTracker] Could not bootstrap PostgreSQL table:", (err as Error)?.message || err);
    return false;
  }
}

async function persistEventToSql(event: ApiCostEvent): Promise<void> {
  if (isVitestEnvironment()) return;
  if (!isSqlConfigured()) return;
  try {
    const ready = await ensureSqlCostTable();
    if (!ready) return;
    await queryWithRetry(
      `INSERT INTO api_cost_events (
        id, timestamp, provider, module, purpose, call_type, model,
        input_tokens, cached_input_tokens, output_tokens, thinking_tokens,
        tool_prompt_tokens, total_tokens, token_source,
        image_count, video_seconds, character_count, search_grounded,
        input_cost_usd, cached_input_cost_usd, output_cost_usd,
        thinking_cost_usd, media_cost_usd, total_cost_usd,
        duration_ms, status, error_message, route, novel_id, user_email
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14,
        $15, $16, $17, $18,
        $19, $20, $21,
        $22, $23, $24,
        $25, $26, $27, $28, $29, $30
      ) ON CONFLICT (id) DO NOTHING`,
      [
        event.id,
        event.timestamp,
        event.provider,
        event.module,
        event.purpose,
        event.callType,
        event.model,
        event.inputTokens,
        event.cachedInputTokens,
        event.outputTokens,
        event.thinkingTokens,
        event.toolPromptTokens,
        event.totalTokens,
        event.tokenSource,
        event.imageCount,
        event.videoSeconds,
        event.characterCount,
        event.searchGrounded,
        event.inputCostUsd,
        event.cachedInputCostUsd,
        event.outputCostUsd,
        event.thinkingCostUsd,
        event.mediaCostUsd,
        event.totalCostUsd,
        event.durationMs,
        event.status,
        event.errorMessage ?? null,
        event.route ?? null,
        event.novelId ?? null,
        event.userEmail ?? null,
      ],
      1,
    );
  } catch (err) {
    console.warn("[ApiCostTracker] SQL write failed (kept in local ledger):", (err as Error)?.message || err);
  }
}

async function hydrateFromSqlOnce(): Promise<void> {
  if (isVitestEnvironment()) return;
  if (!isSqlConfigured()) return;
  if (sqlHydrationPromise) return sqlHydrationPromise;
  sqlHydrationPromise = (async () => {
    try {
      const ready = await ensureSqlCostTable();
      if (!ready) return;
      const result = await queryWithRetry<{
        id: string;
        timestamp: Date | string;
        provider: ApiCostProvider;
        module: string;
        purpose: string;
        call_type: ApiCostCallType;
        model: string;
        input_tokens: number;
        cached_input_tokens: number;
        output_tokens: number;
        thinking_tokens: number;
        tool_prompt_tokens: number;
        total_tokens: number;
        token_source: "api" | "estimated";
        image_count: number;
        video_seconds: number;
        character_count: number;
        search_grounded: boolean;
        input_cost_usd: number;
        cached_input_cost_usd: number;
        output_cost_usd: number;
        thinking_cost_usd: number;
        media_cost_usd: number;
        total_cost_usd: number;
        duration_ms: number;
        status: "success" | "error";
        error_message: string | null;
        route: string | null;
        novel_id: string | null;
        user_email: string | null;
      }>(
        `SELECT * FROM api_cost_events ORDER BY timestamp DESC LIMIT $1`,
        [MAX_IN_MEMORY_EVENTS],
        2,
      );
      let added = 0;
      for (const row of result.rows) {
        const ts =
          row.timestamp instanceof Date
            ? row.timestamp.toISOString()
            : new Date(row.timestamp).toISOString();
        const inserted = addEventToMemory({
          id: row.id,
          timestamp: ts,
          provider: row.provider,
          module: row.module,
          purpose: row.purpose,
          callType: row.call_type,
          model: row.model,
          inputTokens: Number(row.input_tokens) || 0,
          cachedInputTokens: Number(row.cached_input_tokens) || 0,
          outputTokens: Number(row.output_tokens) || 0,
          thinkingTokens: Number(row.thinking_tokens) || 0,
          toolPromptTokens: Number(row.tool_prompt_tokens) || 0,
          totalTokens: Number(row.total_tokens) || 0,
          tokenSource: row.token_source === "estimated" ? "estimated" : "api",
          imageCount: Number(row.image_count) || 0,
          videoSeconds: Number(row.video_seconds) || 0,
          characterCount: Number(row.character_count) || 0,
          searchGrounded: Boolean(row.search_grounded),
          inputCostUsd: Number(row.input_cost_usd) || 0,
          cachedInputCostUsd: Number(row.cached_input_cost_usd) || 0,
          outputCostUsd: Number(row.output_cost_usd) || 0,
          thinkingCostUsd: Number(row.thinking_cost_usd) || 0,
          mediaCostUsd: Number(row.media_cost_usd) || 0,
          totalCostUsd: Number(row.total_cost_usd) || 0,
          durationMs: Number(row.duration_ms) || 0,
          status: row.status === "error" ? "error" : "success",
          errorMessage: row.error_message || undefined,
          route: row.route || undefined,
          novelId: row.novel_id || undefined,
          userEmail: row.user_email || undefined,
        });
        if (inserted) added++;
      }
      if (added > 0) {
        eventsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      }
    } catch (err) {
      console.warn("[ApiCostTracker] SQL hydration skipped:", (err as Error)?.message || err);
    }
  })();
  return sqlHydrationPromise;
}

async function hydrateFromS3Once(): Promise<void> {
  if (isVitestEnvironment()) return;
  if (isSqlConfigured() || !s3Config) return;
  const client = s3Config.getS3Client();
  const bucket = s3Config.getS3Bucket();
  if (!client || !bucket) return;
  if (s3HydrationPromise) return s3HydrationPromise;

  s3HydrationPromise = (async () => {
    try {
      const resp = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: S3_LEDGER_KEY }),
      );
      const bodyStr = await resp.Body?.transformToString("utf8");
      if (!bodyStr) return;
      const parsed = JSON.parse(bodyStr);
      const list = Array.isArray(parsed?.events) ? parsed.events : [];
      let added = 0;
      for (const ev of list) {
        if (ev && typeof ev.id === "string" && typeof ev.timestamp === "string") {
          if (addEventToMemory(ev as ApiCostEvent)) added++;
        }
      }
      if (added > 0) {
        eventsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      }
    } catch {
      // No S3 snapshot yet — normal on first run
    }
  })();
  return s3HydrationPromise;
}

function scheduleS3Backup(): void {
  if (isVitestEnvironment()) return;
  if (isSqlConfigured() || !s3Config) return;
  const client = s3Config.getS3Client();
  const bucket = s3Config.getS3Bucket();
  if (!client || !bucket) return;
  if (s3BackupTimer) return;

  s3BackupTimer = setTimeout(async () => {
    s3BackupTimer = null;
    try {
      const activeClient = s3Config?.getS3Client();
      const activeBucket = s3Config?.getS3Bucket();
      if (!activeClient || !activeBucket) return;
      const snapshot = eventsInMemory.slice(-15_000);
      await activeClient.send(
        new PutObjectCommand({
          Bucket: activeBucket,
          Key: S3_LEDGER_KEY,
          ContentType: "application/json",
          Body: JSON.stringify({
            updatedAt: new Date().toISOString(),
            events: snapshot,
          }),
        }),
      );
    } catch (err) {
      console.warn("[ApiCostTracker] S3 snapshot sync failed:", (err as Error)?.message || err);
    }
  }, 15_000);
  s3BackupTimer.unref?.();
}

export async function ensureApiCostLedgerHydrated(): Promise<void> {
  hydrateFromLocalFileSync();
  await Promise.all([hydrateFromSqlOnce(), hydrateFromS3Once()]);
}

// ============================================================================
// Event Recording API
// ============================================================================

export interface RecordApiCostInput {
  provider: ApiCostProvider;
  model: string;
  module?: string;
  purpose?: string;
  callType?: ApiCostCallType;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  thinkingTokens?: number;
  toolPromptTokens?: number;
  totalTokens?: number;
  tokenSource?: "api" | "estimated";
  imageCount?: number;
  videoSeconds?: number;
  characterCount?: number;
  searchGrounded?: boolean;
  durationMs?: number;
  status?: "success" | "error";
  errorMessage?: string;
  route?: string;
  novelId?: string;
  userEmail?: string;
}

function sanitizeErrorMessage(errMsg: string | undefined): string | undefined {
  if (!errMsg) return undefined;
  return errMsg
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]")
    .replace(/sk_[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function recordApiCostEvent(input: RecordApiCostInput): ApiCostEvent {
  hydrateFromLocalFileSync();

  const ctx = getCurrentApiCostContext();
  const provider = input.provider || ctx.provider || "gemini";
  const model = normalizeModelName(input.model);
  const status: "success" | "error" = input.status === "error" ? "error" : "success";
  const moduleName = (input.module || ctx.module || "General API").trim().slice(0, 80);
  const purposeName = (input.purpose || ctx.purpose || "API Request").trim().slice(0, 120);
  const callType: ApiCostCallType = input.callType || ctx.callType || "text";

  const safeInt = (v: number | undefined) =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
  const safeNum = (v: number | undefined) =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;

  const inputTokens = safeInt(input.inputTokens);
  const cachedInputTokens = Math.min(inputTokens, safeInt(input.cachedInputTokens));
  const outputTokens = safeInt(input.outputTokens);
  const thinkingTokens = safeInt(input.thinkingTokens);
  const toolPromptTokens = safeInt(input.toolPromptTokens);
  const computedTotal = inputTokens + outputTokens + thinkingTokens + toolPromptTokens;
  const totalTokens = Math.max(safeInt(input.totalTokens), computedTotal);
  const imageCount = safeInt(input.imageCount);
  const videoSeconds = safeNum(input.videoSeconds);
  const characterCount = safeInt(input.characterCount);
  const searchGrounded = Boolean(input.searchGrounded);
  const durationMs = safeInt(input.durationMs);

  const costs = calculateApiCost({
    model,
    provider,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    thinkingTokens,
    toolPromptTokens,
    imageCount,
    videoSeconds,
    characterCount,
    searchGrounded,
    status,
  });

  const event: ApiCostEvent = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    provider,
    module: moduleName,
    purpose: purposeName,
    callType,
    model,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    thinkingTokens,
    toolPromptTokens,
    totalTokens,
    tokenSource: input.tokenSource || "api",
    imageCount,
    videoSeconds,
    characterCount,
    searchGrounded,
    inputCostUsd: costs.inputCostUsd,
    cachedInputCostUsd: costs.cachedInputCostUsd,
    outputCostUsd: costs.outputCostUsd,
    thinkingCostUsd: costs.thinkingCostUsd,
    mediaCostUsd: costs.mediaCostUsd,
    totalCostUsd: costs.totalCostUsd,
    durationMs,
    status,
    errorMessage: sanitizeErrorMessage(input.errorMessage),
    route: input.route || ctx.route,
    novelId: input.novelId || ctx.novelId,
    userEmail: input.userEmail || ctx.userEmail,
  };

  addEventToMemory(event);
  appendEventToLocalFile(event);
  void persistEventToSql(event);
  scheduleS3Backup();

  if (status === "error") {
    try {
      recordCentralError({
        source: "api-provider",
        severity: "error",
        module: event.module,
        message:
          event.errorMessage ||
          `${event.provider} (${event.model}) ${event.purpose} failed`,
        novelId: event.novelId,
        userEmail: event.userEmail,
        request: event.route
          ? { route: event.route, durationMs: event.durationMs }
          : undefined,
        context: {
          costEventId: event.id,
          provider: event.provider,
          model: event.model,
          purpose: event.purpose,
          callType: event.callType,
          durationMs: event.durationMs,
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
        },
      });
    } catch {
      // Never block cost recording if error logging fails
    }
  }

  return event;
}

export async function clearApiCostLedger(): Promise<{ cleared: number }> {
  await ensureApiCostLedgerHydrated();
  const cleared = eventsInMemory.length;
  eventsInMemory.length = 0;
  seenEventIds.clear();

  if (isVitestEnvironment()) {
    return { cleared };
  }

  try {
    if (fs.existsSync(LEDGER_FILE_PATH)) {
      fs.writeFileSync(LEDGER_FILE_PATH, "", "utf8");
    }
  } catch (err) {
    console.warn("[ApiCostTracker] Could not truncate local JSONL:", err);
  }

  if (isSqlConfigured()) {
    try {
      const ready = await ensureSqlCostTable();
      if (ready) {
        await queryWithRetry(`DELETE FROM api_cost_events`, [], 2);
      }
    } catch (err) {
      console.warn("[ApiCostTracker] Could not clear PostgreSQL table:", err);
    }
  }

  if (!isSqlConfigured() && s3Config) {
    const client = s3Config.getS3Client();
    const bucket = s3Config.getS3Bucket();
    if (client && bucket) {
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: S3_LEDGER_KEY,
            ContentType: "application/json",
            Body: JSON.stringify({ updatedAt: new Date().toISOString(), events: [] }),
          }),
        );
      } catch (err) {
        console.warn("[ApiCostTracker] Could not clear S3 snapshot:", err);
      }
    }
  }

  return { cleared };
}

// ============================================================================
// Automatic @google/genai SDK Proxy Instrumentation
// ============================================================================

const instrumentedClients = new WeakMap<object, GoogleGenAI>();

function extractTextCharsFromContents(contents: unknown): number {
  if (!contents) return 0;
  if (typeof contents === "string") return contents.length;
  if (Array.isArray(contents)) {
    let total = 0;
    for (const item of contents) {
      total += extractTextCharsFromContents(item);
    }
    return total;
  }
  if (typeof contents === "object") {
    const obj = contents as Record<string, unknown>;
    let total = 0;
    if (typeof obj.text === "string") total += obj.text.length;
    if (Array.isArray(obj.parts)) {
      total += extractTextCharsFromContents(obj.parts);
    }
    if (obj.contents) {
      total += extractTextCharsFromContents(obj.contents);
    }
    if (typeof obj.message === "string") total += obj.message.length;
    return total;
  }
  return 0;
}

function hasSearchGroundingTool(config: any): boolean {
  const tools = config?.tools;
  if (!Array.isArray(tools)) return false;
  return tools.some((t: any) => t && (t.googleSearch !== undefined || t.google_search !== undefined));
}

function countResponseImages(response: any): number {
  let count = 0;
  const candidates = Array.isArray(response?.candidates) ? response.candidates : [];
  for (const cand of candidates) {
    const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of parts) {
      if (
        part?.inlineData?.data &&
        (!part.inlineData.mimeType || String(part.inlineData.mimeType).startsWith("image/"))
      ) {
        count += 1;
      }
    }
  }
  return count;
}

function isImageGenerationCall(model: string, config: any): boolean {
  const lower = normalizeModelName(model).toLowerCase();
  if (lower.includes("image") || lower.includes("banana")) return true;
  if (config?.imageConfig) return true;
  if (
    Array.isArray(config?.responseModalities) &&
    config.responseModalities.some((m: unknown) => String(m).toUpperCase() === "IMAGE")
  ) {
    return true;
  }
  return false;
}

function extractUsageMetadata(response: any): {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  toolPromptTokens: number;
  totalTokens: number;
  hasApiMetadata: boolean;
} {
  const meta =
    response?.usageMetadata ||
    response?.usage_metadata ||
    response?.usage ||
    null;
  if (!meta || typeof meta !== "object") {
    return {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      toolPromptTokens: 0,
      totalTokens: 0,
      hasApiMetadata: false,
    };
  }
  const num = (...keys: string[]) => {
    for (const k of keys) {
      const val = (meta as Record<string, unknown>)[k];
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        return Math.round(val);
      }
    }
    return 0;
  };
  const inputTokens = num("promptTokenCount", "prompt_token_count", "input_tokens", "inputTokens");
  const cachedInputTokens = num("cachedContentTokenCount", "cached_content_token_count", "cached_tokens");
  const outputTokens = num("candidatesTokenCount", "candidates_token_count", "output_tokens", "outputTokens");
  const thinkingTokens = num("thoughtsTokenCount", "thoughts_token_count", "thinking_tokens", "reasoning_tokens");
  const toolPromptTokens = num("toolUsePromptTokenCount", "tool_use_prompt_token_count");
  const totalTokens = num("totalTokenCount", "total_token_count", "total_tokens", "totalTokens");

  const hasApiMetadata =
    inputTokens > 0 || outputTokens > 0 || thinkingTokens > 0 || totalTokens > 0;
  return {
    inputTokens,
    cachedInputTokens,
    outputTokens,
    thinkingTokens,
    toolPromptTokens,
    totalTokens,
    hasApiMetadata,
  };
}

/**
 * Wraps a GoogleGenAI SDK instance in a transparent Proxy that automatically
 * captures exact token counts, thinking tokens, cached tokens, image/video media units,
 * search grounding, latency, and USD cost for every single call.
 */
export function instrumentGenAI(ai: GoogleGenAI): GoogleGenAI {
  if (!ai || typeof ai !== "object") return ai;
  const existing = instrumentedClients.get(ai as object);
  if (existing) return existing;

  const wrapModels = (modelsTarget: any) =>
    new Proxy(modelsTarget, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);

        if (prop === "generateContent" && typeof value === "function") {
          return async function instrumentedGenerateContent(params: any, ...rest: any[]) {
            const inImport = isInsideImportContext();
            if (inImport) {
              assertImportQuotaNotHalted();
            }
            const startedAt = Date.now();
            const requestedModel = normalizeModelName(params?.model);
            const config = params?.config;
            const searchGrounded = hasSearchGroundingTool(config);
            const imageCall = isImageGenerationCall(requestedModel, config);
            if (!imageCall && !searchGrounded && isStandardTextGeminiModel(requestedModel)) {
              await refreshTextAiModelSettingsIfStale();
            }
            const importCtx = inImport ? getImportQuotaContext() : undefined;
            const resolvedRoute = resolveEffectiveTextModel({
              requestedModel,
              inImport,
              searchGrounded,
              imageCall,
              jobTextModelOverride: importCtx?.textModelOverride,
              jobTextModelSetAt: importCtx?.textModelSetAt,
            });
            const model = resolvedRoute.model;
            const ctx = getCurrentApiCostContext();
            const callType: ApiCostCallType = imageCall
              ? "image"
              : searchGrounded
                ? "search-grounded"
                : ctx.callType || "text";

            const effectiveParams =
              params && typeof params === "object"
                ? {
                    ...params,
                    ...(resolvedRoute.overridden && resolvedRoute.provider === "gemini"
                      ? { model }
                      : {}),
                    ...(inImport
                      ? {
                          config: {
                            ...(params.config || {}),
                            abortSignal: combineWithImportAbortSignal(params.config?.abortSignal),
                          },
                        }
                      : {}),
                  }
                : params;

            if (resolvedRoute.provider === "openai" || resolvedRoute.provider === "meta") {
              try {
                const rawPromise = callOpenAiTextModel(effectiveParams, model, resolvedRoute.provider);
                const openAiResult = inImport
                  ? await raceWithImportAbort(rawPromise)
                  : await rawPromise;
                const durationMs = Date.now() - startedAt;
                recordApiCostEvent({
                  provider: resolvedRoute.provider,
                  model,
                  callType,
                  inputTokens: openAiResult.inputTokens,
                  cachedInputTokens: openAiResult.cachedInputTokens,
                  outputTokens: openAiResult.outputTokens,
                  thinkingTokens: 0,
                  totalTokens: openAiResult.totalTokens,
                  tokenSource: openAiResult.totalTokens > 0 ? "api" : "estimated",
                  searchGrounded: false,
                  durationMs,
                  status: "success",
                });
                return openAiResult.response;
              } catch (err: any) {
                if (!isImportQuotaHaltError(err)) {
                  recordApiCostEvent({
                    provider: resolvedRoute.provider,
                    model,
                    callType,
                    searchGrounded: false,
                    durationMs: Date.now() - startedAt,
                    status: "error",
                    errorMessage: err?.message || String(err),
                  });
                  if (inImport && isCreditOrQuotaError(err)) {
                    const evt = tripImportQuotaHalt({ provider: resolvedRoute.provider === "meta" ? "Meta" : "OpenAI", err });
                    throw new ImportQuotaHaltError(evt);
                  }
                }
                throw err;
              }
            }

            try {
              const rawPromise = value.call(target, effectiveParams, ...rest);
              const response = inImport
                ? await raceWithImportAbort(rawPromise)
                : await rawPromise;
              const durationMs = Date.now() - startedAt;
              const usage = extractUsageMetadata(response);
              const detectedImages = countResponseImages(response);
              const imageCount = imageCall ? Math.max(1, detectedImages) : detectedImages;

              let inputTokens = usage.inputTokens;
              let outputTokens = usage.outputTokens;
              let tokenSource: "api" | "estimated" = usage.hasApiMetadata ? "api" : "estimated";

              if (!usage.hasApiMetadata) {
                const promptChars =
                  extractTextCharsFromContents(params?.contents) +
                  extractTextCharsFromContents(config?.systemInstruction);
                inputTokens = Math.max(1, Math.ceil(promptChars / 4));
                const respText = typeof response?.text === "string" ? response.text : "";
                outputTokens = respText ? Math.ceil(respText.length / 4) : 0;
              }

              recordApiCostEvent({
                provider: "gemini",
                model,
                callType,
                inputTokens,
                cachedInputTokens: usage.cachedInputTokens,
                outputTokens,
                thinkingTokens: usage.thinkingTokens,
                toolPromptTokens: usage.toolPromptTokens,
                totalTokens: usage.totalTokens,
                tokenSource,
                imageCount,
                searchGrounded,
                durationMs,
                status: "success",
              });

              return response;
            } catch (err: any) {
              if (!isImportQuotaHaltError(err)) {
                recordApiCostEvent({
                  provider: "gemini",
                  model,
                  callType,
                  searchGrounded,
                  durationMs: Date.now() - startedAt,
                  status: "error",
                  errorMessage: err?.message || String(err),
                });
                if (inImport && isCreditOrQuotaError(err)) {
                  const evt = tripImportQuotaHalt({ provider: "Gemini", err });
                  throw new ImportQuotaHaltError(evt);
                }
              }
              throw err;
            }
          };
        }

        if (prop === "generateContentStream" && typeof value === "function") {
          return async function instrumentedGenerateContentStream(params: any, ...rest: any[]) {
            const inImport = isInsideImportContext();
            if (inImport) {
              assertImportQuotaNotHalted();
            }
            const startedAt = Date.now();
            const requestedModel = normalizeModelName(params?.model);
            const config = params?.config;
            const searchGrounded = hasSearchGroundingTool(config);
            if (!searchGrounded && isStandardTextGeminiModel(requestedModel)) {
              await refreshTextAiModelSettingsIfStale();
            }
            const importCtx = inImport ? getImportQuotaContext() : undefined;
            const resolvedRoute = resolveEffectiveTextModel({
              requestedModel,
              inImport,
              searchGrounded,
              imageCall: false,
              jobTextModelOverride: importCtx?.textModelOverride,
              jobTextModelSetAt: importCtx?.textModelSetAt,
            });
            const model = resolvedRoute.model;
            const activeProvider: ApiCostProvider = resolvedRoute.provider;
            const ctx = getCurrentApiCostContext();
            const callType: ApiCostCallType = searchGrounded
              ? "search-grounded"
              : ctx.callType || "text";
            const capturedCtx = { ...ctx };

            const effectiveParams =
              params && typeof params === "object"
                ? {
                    ...params,
                    ...(resolvedRoute.overridden && resolvedRoute.provider === "gemini"
                      ? { model }
                      : {}),
                    ...(inImport
                      ? {
                          config: {
                            ...(params.config || {}),
                            abortSignal: combineWithImportAbortSignal(params.config?.abortSignal),
                          },
                        }
                      : {}),
                  }
                : params;

            try {
              const stream =
                activeProvider === "openai" || activeProvider === "meta"
                  ? streamOpenAiTextModel(effectiveParams, model, activeProvider)
                  : await (inImport
                      ? raceWithImportAbort(value.call(target, effectiveParams, ...rest))
                      : value.call(target, effectiveParams, ...rest));
              const wrappedStream = {
                async *[Symbol.asyncIterator]() {
                  let lastUsage = extractUsageMetadata(null);
                  let streamedTextLen = 0;
                  try {
                    for await (const chunk of stream) {
                      if (inImport) {
                        assertImportQuotaNotHalted();
                      }
                      const chunkUsage = extractUsageMetadata(chunk);
                      if (chunkUsage.hasApiMetadata) {
                        lastUsage = chunkUsage;
                      }
                      if (typeof (chunk as any)?.text === "string") {
                        streamedTextLen += (chunk as any).text.length;
                      }
                      yield chunk;
                    }
                    const durationMs = Date.now() - startedAt;
                    let inputTokens = lastUsage.inputTokens;
                    let outputTokens = lastUsage.outputTokens;
                    const tokenSource: "api" | "estimated" = lastUsage.hasApiMetadata
                      ? "api"
                      : "estimated";
                    if (!lastUsage.hasApiMetadata) {
                      const promptChars =
                        extractTextCharsFromContents(params?.contents) +
                        extractTextCharsFromContents(config?.systemInstruction);
                      inputTokens = Math.max(1, Math.ceil(promptChars / 4));
                      outputTokens = Math.ceil(streamedTextLen / 4);
                    }
                    recordApiCostEvent({
                      ...capturedCtx,
                      provider: activeProvider,
                      model,
                      callType,
                      inputTokens,
                      cachedInputTokens: lastUsage.cachedInputTokens,
                      outputTokens,
                      thinkingTokens: lastUsage.thinkingTokens,
                      toolPromptTokens: lastUsage.toolPromptTokens,
                      totalTokens: lastUsage.totalTokens,
                      tokenSource,
                      searchGrounded,
                      durationMs,
                      status: "success",
                    });
                  } catch (streamErr: any) {
                    if (!isImportQuotaHaltError(streamErr)) {
                      recordApiCostEvent({
                        ...capturedCtx,
                        provider: activeProvider,
                        model,
                        callType,
                        searchGrounded,
                        durationMs: Date.now() - startedAt,
                        status: "error",
                        errorMessage: streamErr?.message || String(streamErr),
                      });
                      if (inImport && isCreditOrQuotaError(streamErr)) {
                        const evt = tripImportQuotaHalt({
                          provider: activeProvider === "openai" ? "OpenAI" : activeProvider === "meta" ? "Meta" : "Gemini",
                          err: streamErr,
                        });
                        throw new ImportQuotaHaltError(evt);
                      }
                    }
                    throw streamErr;
                  }
                },
              };
              return wrappedStream;
            } catch (err: any) {
              if (!isImportQuotaHaltError(err)) {
                recordApiCostEvent({
                  ...capturedCtx,
                  provider: "gemini",
                  model,
                  callType,
                  searchGrounded,
                  durationMs: Date.now() - startedAt,
                  status: "error",
                  errorMessage: err?.message || String(err),
                });
                if (inImport && isCreditOrQuotaError(err)) {
                  const evt = tripImportQuotaHalt({ provider: "Gemini", err });
                  throw new ImportQuotaHaltError(evt);
                }
              }
              throw err;
            }
          };
        }

        if (prop === "embedContent" && typeof value === "function") {
          return async function instrumentedEmbedContent(params: any, ...rest: any[]) {
            const inImport = isInsideImportContext();
            if (inImport) {
              assertImportQuotaNotHalted();
            }
            const startedAt = Date.now();
            const model = normalizeModelName(params?.model || "gemini-embedding-2");
            const inputChars = extractTextCharsFromContents(params?.contents);
            const effectiveParams =
              inImport && params && typeof params === "object"
                ? {
                    ...params,
                    config: {
                      ...(params.config || {}),
                      abortSignal: combineWithImportAbortSignal(params.config?.abortSignal),
                    },
                  }
                : params;
            try {
              const rawPromise = value.call(target, effectiveParams, ...rest);
              const response = inImport
                ? await raceWithImportAbort(rawPromise)
                : await rawPromise;
              const durationMs = Date.now() - startedAt;
              const usage = extractUsageMetadata(response);
              const inputTokens = usage.hasApiMetadata
                ? usage.inputTokens || usage.totalTokens
                : Math.max(1, Math.ceil(inputChars / 4));
              recordApiCostEvent({
                provider: "gemini",
                model,
                callType: "embedding",
                inputTokens,
                totalTokens: inputTokens,
                tokenSource: usage.hasApiMetadata ? "api" : "estimated",
                durationMs,
                status: "success",
              });
              return response;
            } catch (err: any) {
              if (!isImportQuotaHaltError(err)) {
                recordApiCostEvent({
                  provider: "gemini",
                  model,
                  callType: "embedding",
                  durationMs: Date.now() - startedAt,
                  status: "error",
                  errorMessage: err?.message || String(err),
                });
                if (inImport && isCreditOrQuotaError(err)) {
                  const evt = tripImportQuotaHalt({ provider: "Gemini", err });
                  throw new ImportQuotaHaltError(evt);
                }
              }
              throw err;
            }
          };
        }

        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  const wrapChats = (chatsTarget: any) =>
    new Proxy(chatsTarget, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === "create" && typeof value === "function") {
          return function instrumentedCreateChat(createParams: any, ...rest: any[]) {
            const chat = value.call(target, createParams, ...rest);
            const chatModel = normalizeModelName(createParams?.model);
            const searchGrounded = hasSearchGroundingTool(createParams?.config);

            return new Proxy(chat, {
              get(chatTarget, chatProp, chatReceiver) {
                const chatVal = Reflect.get(chatTarget, chatProp, chatReceiver);
                if (chatProp === "sendMessage" && typeof chatVal === "function") {
                  return async function instrumentedSendMessage(msgParams: any, ...mRest: any[]) {
                    const startedAt = Date.now();
                    try {
                      const response = await chatVal.call(chatTarget, msgParams, ...mRest);
                      const durationMs = Date.now() - startedAt;
                      const usage = extractUsageMetadata(response);
                      let inputTokens = usage.inputTokens;
                      let outputTokens = usage.outputTokens;
                      const tokenSource: "api" | "estimated" = usage.hasApiMetadata
                        ? "api"
                        : "estimated";
                      if (!usage.hasApiMetadata) {
                        const promptChars =
                          extractTextCharsFromContents(msgParams) +
                          extractTextCharsFromContents(createParams?.config?.systemInstruction) +
                          extractTextCharsFromContents(createParams?.history);
                        inputTokens = Math.max(1, Math.ceil(promptChars / 4));
                        const respText = typeof response?.text === "string" ? response.text : "";
                        outputTokens = respText ? Math.ceil(respText.length / 4) : 0;
                      }
                      recordApiCostEvent({
                        provider: "gemini",
                        model: chatModel,
                        callType: "chat",
                        inputTokens,
                        cachedInputTokens: usage.cachedInputTokens,
                        outputTokens,
                        thinkingTokens: usage.thinkingTokens,
                        toolPromptTokens: usage.toolPromptTokens,
                        totalTokens: usage.totalTokens,
                        tokenSource,
                        searchGrounded,
                        durationMs,
                        status: "success",
                      });
                      return response;
                    } catch (err: any) {
                      recordApiCostEvent({
                        provider: "gemini",
                        model: chatModel,
                        callType: "chat",
                        searchGrounded,
                        durationMs: Date.now() - startedAt,
                        status: "error",
                        errorMessage: err?.message || String(err),
                      });
                      throw err;
                    }
                  };
                }
                return typeof chatVal === "function" ? chatVal.bind(chatTarget) : chatVal;
              },
            });
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  const wrapInteractions = (interactionsTarget: any) =>
    new Proxy(interactionsTarget, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === "create" && typeof value === "function") {
          return async function instrumentedCreateInteraction(params: any, ...rest: any[]) {
            const startedAt = Date.now();
            const model = normalizeModelName(params?.model || "gemini-omni-1.2-flash");
            const isVideo =
              model.toLowerCase().includes("omni") ||
              (Array.isArray(params?.response_modalities) &&
                params.response_modalities.some((m: unknown) =>
                  String(m).toLowerCase().includes("video"),
                ));
            const callType: ApiCostCallType = isVideo ? "video" : "text";
            try {
              const response = await value.call(target, params, ...rest);
              const durationMs = Date.now() - startedAt;
              const usage = extractUsageMetadata(response);
              // Default 6 seconds for Omni cover animations if duration isn't explicitly returned
              const requestedDurationSec =
                typeof params?.generation_config?.duration_seconds === "number"
                  ? params.generation_config.duration_seconds
                  : isVideo
                    ? 6
                    : 0;
              const inputTokens = usage.hasApiMetadata
                ? usage.inputTokens
                : Math.max(1, Math.ceil(extractTextCharsFromContents(params?.input) / 4));
              recordApiCostEvent({
                provider: "gemini",
                model,
                callType,
                inputTokens,
                cachedInputTokens: usage.cachedInputTokens,
                outputTokens: usage.outputTokens,
                thinkingTokens: usage.thinkingTokens,
                totalTokens: usage.totalTokens || inputTokens + usage.outputTokens,
                tokenSource: usage.hasApiMetadata ? "api" : "estimated",
                videoSeconds: requestedDurationSec,
                durationMs,
                status: "success",
              });
              return response;
            } catch (err: any) {
              recordApiCostEvent({
                provider: "gemini",
                model,
                callType,
                durationMs: Date.now() - startedAt,
                status: "error",
                errorMessage: err?.message || String(err),
              });
              throw err;
            }
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  let cachedModelsProxy: any = null;
  let cachedChatsProxy: any = null;
  let cachedInteractionsProxy: any = null;

  const proxy = new Proxy(ai as any, {
    get(target, prop, receiver) {
      if (prop === "models" && target.models) {
        if (!cachedModelsProxy) cachedModelsProxy = wrapModels(target.models);
        return cachedModelsProxy;
      }
      if (prop === "chats" && target.chats) {
        if (!cachedChatsProxy) cachedChatsProxy = wrapChats(target.chats);
        return cachedChatsProxy;
      }
      if (prop === "interactions" && target.interactions) {
        if (!cachedInteractionsProxy) {
          cachedInteractionsProxy = wrapInteractions(target.interactions);
        }
        return cachedInteractionsProxy;
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as GoogleGenAI;

  instrumentedClients.set(ai as object, proxy);
  instrumentedClients.set(proxy as object, proxy);
  return proxy;
}

// ============================================================================
// Dashboard Aggregation & Filtering Engine
// ============================================================================

function getRangeCutoffMs(range: CostTimeRange, nowMs: number): number {
  switch (range) {
    case "1h":
      return nowMs - 60 * 60 * 1000;
    case "24h":
      return nowMs - 24 * 60 * 60 * 1000;
    case "7d":
      return nowMs - 7 * 24 * 60 * 60 * 1000;
    case "30d":
      return nowMs - 30 * 24 * 60 * 60 * 1000;
    case "custom":
    case "all":
    default:
      return 0;
  }
}

function parseTimestampBoundMs(iso?: string): number | null {
  if (!iso || typeof iso !== "string") return null;
  const parsed = Date.parse(iso.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function matchesDimensionFilters(
  ev: ApiCostEvent,
  dims: {
    providerFilter: string;
    moduleFilter: string;
    modelFilter: string;
    callTypeFilter: string;
    statusFilter: string;
    novelFilter: string;
    searchFilter: string;
  },
): boolean {
  if (
    dims.providerFilter &&
    dims.providerFilter !== "all" &&
    ev.provider.toLowerCase() !== dims.providerFilter
  ) {
    return false;
  }
  if (
    dims.moduleFilter &&
    dims.moduleFilter !== "all" &&
    ev.module.toLowerCase() !== dims.moduleFilter
  ) {
    return false;
  }
  if (
    dims.modelFilter &&
    dims.modelFilter !== "all" &&
    ev.model.toLowerCase() !== dims.modelFilter
  ) {
    return false;
  }
  if (
    dims.callTypeFilter &&
    dims.callTypeFilter !== "all" &&
    ev.callType.toLowerCase() !== dims.callTypeFilter
  ) {
    return false;
  }
  if (
    dims.statusFilter &&
    dims.statusFilter !== "all" &&
    ev.status.toLowerCase() !== dims.statusFilter
  ) {
    return false;
  }
  if (dims.novelFilter && (ev.novelId || "").toLowerCase() !== dims.novelFilter) {
    return false;
  }
  if (dims.searchFilter) {
    const haystack = `${ev.module} ${ev.purpose} ${ev.model} ${ev.callType} ${ev.provider} ${ev.novelId || ""} ${ev.route || ""} ${ev.errorMessage || ""}`.toLowerCase();
    if (!haystack.includes(dims.searchFilter)) return false;
  }
  return true;
}

function filterEvents(
  allEvents: ApiCostEvent[],
  filters: CostDashboardFilters,
  nowMs: number,
): {
  rangeEvents: ApiCostEvent[];
  filtered: ApiCostEvent[];
  ledgerFiltered: ApiCostEvent[];
  range: CostTimeRange;
  effectiveStartMs: number | null;
  effectiveEndMs: number | null;
} {
  const range: CostTimeRange =
    filters.range === "1h" ||
    filters.range === "24h" ||
    filters.range === "7d" ||
    filters.range === "30d" ||
    filters.range === "all" ||
    filters.range === "custom"
      ? filters.range
      : "30d";

  const customStartMs = parseTimestampBoundMs(filters.startTime);
  const customEndMs = parseTimestampBoundMs(filters.endTime);
  const cutoffMs = getRangeCutoffMs(range, nowMs);
  const effectiveStartMs =
    range === "custom"
      ? customStartMs
      : cutoffMs > 0
        ? customStartMs !== null
          ? Math.max(cutoffMs, customStartMs)
          : cutoffMs
        : customStartMs;
  const effectiveEndMs = customEndMs;

  const rangeEvents =
    effectiveStartMs !== null || effectiveEndMs !== null
      ? allEvents.filter((ev) => {
          const ts = Date.parse(ev.timestamp);
          if (!Number.isFinite(ts)) return false;
          if (effectiveStartMs !== null && ts < effectiveStartMs) return false;
          if (effectiveEndMs !== null && ts > effectiveEndMs) return false;
          return true;
        })
      : allEvents;

  const dims = {
    providerFilter: (filters.provider || "").trim().toLowerCase(),
    moduleFilter: (filters.module || "").trim().toLowerCase(),
    modelFilter: (filters.model || "").trim().toLowerCase(),
    callTypeFilter: (filters.callType || "").trim().toLowerCase(),
    statusFilter: (filters.status || "").trim().toLowerCase(),
    novelFilter: (filters.novelId || "").trim().toLowerCase(),
    searchFilter: (filters.search || "").trim().toLowerCase(),
  };

  const filtered = rangeEvents.filter((ev) => matchesDimensionFilters(ev, dims));

  const ledgerStartMs = parseTimestampBoundMs(filters.ledgerStartTime);
  const ledgerEndMs = parseTimestampBoundMs(filters.ledgerEndTime);
  const hasLedgerTimeFilter = ledgerStartMs !== null || ledgerEndMs !== null;

  const ledgerFiltered = hasLedgerTimeFilter
    ? allEvents.filter((ev) => {
        const ts = Date.parse(ev.timestamp);
        if (!Number.isFinite(ts)) return false;
        if (ledgerStartMs !== null && ts < ledgerStartMs) return false;
        if (ledgerEndMs !== null && ts > ledgerEndMs) return false;
        return matchesDimensionFilters(ev, dims);
      })
    : filtered;

  return {
    rangeEvents,
    filtered,
    ledgerFiltered,
    range,
    effectiveStartMs,
    effectiveEndMs,
  };
}

function buildBreakdown(
  events: ApiCostEvent[],
  totalSpendUsd: number,
  keyExtractor: (ev: ApiCostEvent) => {
    key: string;
    label: string;
    sublabel?: string;
    provider?: ApiCostProvider;
    callType?: ApiCostCallType;
  } | null,
): CostBreakdownRow[] {
  const map = new Map<
    string,
    CostBreakdownRow & { durationSum: number }
  >();

  for (const ev of events) {
    const info = keyExtractor(ev);
    if (!info) continue;
    let row = map.get(info.key);
    if (!row) {
      row = {
        key: info.key,
        label: info.label,
        sublabel: info.sublabel,
        provider: info.provider,
        callType: info.callType,
        calls: 0,
        errorCalls: 0,
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        totalTokens: 0,
        imageCount: 0,
        videoSeconds: 0,
        characterCount: 0,
        totalCostUsd: 0,
        avgCostPerCallUsd: 0,
        avgDurationMs: 0,
        costSharePct: 0,
        durationSum: 0,
      };
      map.set(info.key, row);
    }
    row.calls += 1;
    if (ev.status === "error") row.errorCalls += 1;
    row.inputTokens += ev.inputTokens;
    row.cachedInputTokens += ev.cachedInputTokens;
    row.outputTokens += ev.outputTokens;
    row.thinkingTokens += ev.thinkingTokens;
    row.totalTokens += ev.totalTokens;
    row.imageCount += ev.imageCount;
    row.videoSeconds += ev.videoSeconds;
    row.characterCount += ev.characterCount;
    row.totalCostUsd += ev.totalCostUsd;
    row.durationSum += ev.durationMs;
  }

  return Array.from(map.values())
    .map(({ durationSum, ...row }) => ({
      ...row,
      avgCostPerCallUsd: row.calls > 0 ? row.totalCostUsd / row.calls : 0,
      avgDurationMs: row.calls > 0 ? Math.round(durationSum / row.calls) : 0,
      costSharePct: totalSpendUsd > 0 ? (row.totalCostUsd / totalSpendUsd) * 100 : 0,
    }))
    .sort((a, b) => b.totalCostUsd - a.totalCostUsd || b.totalTokens - a.totalTokens || b.calls - a.calls);
}

function buildTimeSeries(
  events: ApiCostEvent[],
  range: CostTimeRange,
  nowMs: number,
  effectiveStartMs: number | null,
  effectiveEndMs: number | null,
): CostTimeBucket[] {
  const customSpanMs =
    range === "custom" && effectiveStartMs !== null
      ? Math.max(0, (effectiveEndMs ?? nowMs) - effectiveStartMs)
      : null;

  const fiveMin = range === "1h" || (customSpanMs !== null && customSpanMs <= 2 * 60 * 60 * 1000);
  const hourly =
    !fiveMin &&
    (range === "24h" || (customSpanMs !== null && customSpanMs <= 48 * 60 * 60 * 1000));
  const buckets = new Map<string, CostTimeBucket>();

  const formatMinuteLabel = (d: Date) =>
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  const formatHourLabel = (d: Date) =>
    d.toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
  const formatDayLabel = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const fiveMinBucketKey = (d: Date) => {
    const rounded = new Date(Math.floor(d.getTime() / (5 * 60 * 1000)) * (5 * 60 * 1000));
    return rounded.toISOString().slice(0, 16);
  };

  if (fiveMin) {
    const stepMs = 5 * 60 * 1000;
    const endSlot = Math.floor((effectiveEndMs ?? nowMs) / stepMs) * stepMs;
    const startSlot =
      range === "custom" && effectiveStartMs !== null
        ? Math.floor(effectiveStartMs / stepMs) * stepMs
        : endSlot - 11 * stepMs;
    const totalSlots = Math.min(48, Math.max(1, Math.round((endSlot - startSlot) / stepMs) + 1));
    for (let i = 0; i < totalSlots; i++) {
      const d = new Date(startSlot + i * stepMs);
      const key = fiveMinBucketKey(d);
      buckets.set(key, {
        bucketKey: key,
        label: formatMinuteLabel(d),
        timestamp: d.toISOString(),
        costUsd: 0,
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        calls: 0,
        errors: 0,
      });
    }
  } else if (hourly) {
    const endHour = new Date(effectiveEndMs ?? nowMs);
    endHour.setMinutes(0, 0, 0);
    const hoursCount =
      range === "custom" && effectiveStartMs !== null
        ? Math.min(48, Math.max(1, Math.ceil((endHour.getTime() - effectiveStartMs) / 3600_000) + 1))
        : 24;
    for (let i = hoursCount - 1; i >= 0; i--) {
      const d = new Date(endHour.getTime() - i * 3600 * 1000);
      const key = d.toISOString().slice(0, 13);
      buckets.set(key, {
        bucketKey: key,
        label: formatHourLabel(d),
        timestamp: d.toISOString(),
        costUsd: 0,
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        calls: 0,
        errors: 0,
      });
    }
  } else if (range === "7d" || range === "30d") {
    const days = range === "7d" ? 7 : 30;
    const endDay = new Date(nowMs);
    endDay.setUTCHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(endDay.getTime() - i * 86400 * 1000);
      const key = d.toISOString().slice(0, 10);
      buckets.set(key, {
        bucketKey: key,
        label: formatDayLabel(d),
        timestamp: d.toISOString(),
        costUsd: 0,
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        calls: 0,
        errors: 0,
      });
    }
  }

  for (const ev of events) {
    const d = new Date(ev.timestamp);
    if (Number.isNaN(d.getTime())) continue;
    const key = fiveMin
      ? fiveMinBucketKey(d)
      : hourly
        ? d.toISOString().slice(0, 13)
        : d.toISOString().slice(0, 10);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        bucketKey: key,
        label: fiveMin
          ? formatMinuteLabel(d)
          : hourly
            ? formatHourLabel(d)
            : formatDayLabel(d),
        timestamp: d.toISOString(),
        costUsd: 0,
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        calls: 0,
        errors: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.costUsd += ev.totalCostUsd;
    bucket.tokens += ev.totalTokens;
    bucket.inputTokens += ev.inputTokens;
    bucket.outputTokens += ev.outputTokens;
    bucket.thinkingTokens += ev.thinkingTokens;
    bucket.calls += 1;
    if (ev.status === "error") bucket.errors += 1;
  }

  return Array.from(buckets.values()).sort((a, b) =>
    a.bucketKey.localeCompare(b.bucketKey),
  );
}

const CALL_TYPE_LABELS: Record<ApiCostCallType, string> = {
  text: "Text Generation",
  chat: "Multi-Turn Chat",
  image: "Image Generation",
  video: "Video Animation",
  embedding: "Vector Embedding",
  tts: "Speech Synthesis (TTS)",
  "voice-design": "Voice Design",
  "search-grounded": "Search-Grounded Text",
};

export async function getCostDashboardSummary(
  filters: CostDashboardFilters = {},
): Promise<CostDashboardSummary> {
  await ensureApiCostLedgerHydrated();

  const nowMs = Date.now();
  const {
    rangeEvents,
    filtered,
    ledgerFiltered,
    range,
    effectiveStartMs,
    effectiveEndMs,
  } = filterEvents(eventsInMemory, filters, nowMs);

  let totalCostUsd = 0;
  let tokenCostUsd = 0;
  let thinkingCostUsd = 0;
  let mediaCostUsd = 0;
  let successCalls = 0;
  let errorCalls = 0;
  let durationSum = 0;
  let totalTokens = 0;
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let toolPromptTokens = 0;
  let totalImages = 0;
  let totalVideoSeconds = 0;
  let totalTtsChars = 0;
  let searchGroundedCalls = 0;

  for (const ev of filtered) {
    totalCostUsd += ev.totalCostUsd;
    tokenCostUsd += ev.inputCostUsd + ev.cachedInputCostUsd + ev.outputCostUsd + ev.thinkingCostUsd;
    thinkingCostUsd += ev.thinkingCostUsd;
    mediaCostUsd += ev.mediaCostUsd;
    if (ev.status === "error") errorCalls += 1;
    else successCalls += 1;
    durationSum += ev.durationMs;
    totalTokens += ev.totalTokens;
    inputTokens += ev.inputTokens;
    cachedInputTokens += ev.cachedInputTokens;
    outputTokens += ev.outputTokens;
    thinkingTokens += ev.thinkingTokens;
    toolPromptTokens += ev.toolPromptTokens;
    totalImages += ev.imageCount;
    totalVideoSeconds += ev.videoSeconds;
    totalTtsChars += ev.characterCount;
    if (ev.searchGrounded) searchGroundedCalls += 1;
  }

  const totalCalls = filtered.length;
  const byModule = buildBreakdown(filtered, totalCostUsd, (ev) => ({
    key: ev.module,
    label: ev.module,
    provider: ev.provider,
  }));
  const byPurpose = buildBreakdown(filtered, totalCostUsd, (ev) => ({
    key: `${ev.module}::${ev.purpose}`,
    label: ev.purpose,
    sublabel: ev.module,
    provider: ev.provider,
    callType: ev.callType,
  }));
  const byModel = buildBreakdown(filtered, totalCostUsd, (ev) => ({
    key: ev.model,
    label: ev.model,
    sublabel: resolveModelPricing(ev.model, ev.provider).tierLabel,
    provider: ev.provider,
  }));
  const byCallType = buildBreakdown(filtered, totalCostUsd, (ev) => ({
    key: ev.callType,
    label: CALL_TYPE_LABELS[ev.callType] || ev.callType,
    callType: ev.callType,
  }));
  const byNovel = buildBreakdown(filtered, totalCostUsd, (ev) =>
    ev.novelId
      ? {
          key: ev.novelId,
          label: ev.novelId,
        }
      : null,
  ).slice(0, 30);

  const topCostDriver =
    byModule.length > 0 && byModel.length > 0 && byPurpose.length > 0
      ? {
          module: byModule[0].label,
          moduleCostUsd: byModule[0].totalCostUsd,
          moduleSharePct: byModule[0].costSharePct,
          purpose: byPurpose[0].label,
          purposeCostUsd: byPurpose[0].totalCostUsd,
          purposeSharePct: byPurpose[0].costSharePct,
          model: byModel[0].label,
          modelCostUsd: byModel[0].totalCostUsd,
          modelSharePct: byModel[0].costSharePct,
        }
      : null;

  const limit = Math.min(250, Math.max(10, Number(filters.limit) || 25));
  const rawOffset = Math.max(0, Number(filters.offset) || 0);
  const totalLedgerEvents = ledgerFiltered.length;
  const maxValidOffset =
    totalLedgerEvents > 0
      ? Math.floor((totalLedgerEvents - 1) / limit) * limit
      : 0;
  const offset = rawOffset >= totalLedgerEvents ? maxValidOffset : rawOffset;
  // Most recent first
  const reversed = [...ledgerFiltered].reverse();
  const recentEvents = reversed.slice(offset, offset + limit);

  const providersSet = new Set<string>();
  const modulesSet = new Set<string>();
  const modelsSet = new Set<string>();
  const typesSet = new Set<string>();
  for (const ev of rangeEvents) {
    providersSet.add(ev.provider);
    modulesSet.add(ev.module);
    modelsSet.add(ev.model);
    typesSet.add(ev.callType);
  }

  return {
    generatedAt: new Date().toISOString(),
    range,
    kpis: {
      totalCostUsd,
      tokenCostUsd,
      thinkingCostUsd,
      mediaCostUsd,
      totalCalls,
      successCalls,
      errorCalls,
      successRatePct: totalCalls > 0 ? (successCalls / totalCalls) * 100 : 100,
      avgCostPerCallUsd: totalCalls > 0 ? totalCostUsd / totalCalls : 0,
      avgDurationMs: totalCalls > 0 ? Math.round(durationSum / totalCalls) : 0,
      totalTokens,
      inputTokens,
      cachedInputTokens,
      outputTokens,
      thinkingTokens,
      toolPromptTokens,
      totalImages,
      totalVideoSeconds,
      totalTtsChars,
      searchGroundedCalls,
    },
    topCostDriver,
    costOverTime: buildTimeSeries(filtered, range, nowMs, effectiveStartMs, effectiveEndMs),
    byModule,
    byPurpose,
    byModel,
    byCallType,
    byNovel,
    recentEvents,
    totalFilteredEvents: filtered.length,
    totalLedgerEvents,
    ledgerOffset: offset,
    ledgerLimit: limit,
    totalStoredEvents: eventsInMemory.length,
    facets: {
      providers: Array.from(providersSet).sort(),
      modules: Array.from(modulesSet).sort(),
      models: Array.from(modelsSet).sort(),
      callTypes: Array.from(typesSet).sort(),
    },
    pricingCatalog: MODEL_PRICING_CATALOG,
    searchGroundingPerCallUsd: SEARCH_GROUNDING_PER_CALL_USD,
    storageInfo: {
      localFile: true,
      postgres: isSqlConfigured(),
      s3Backup: Boolean(!isSqlConfigured() && s3Config?.getS3Client() && s3Config?.getS3Bucket()),
      hydrated: localHydrated,
    },
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Neutralize spreadsheet formula prefixes
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function exportCostEventsCsv(
  filters: CostDashboardFilters = {},
): Promise<string> {
  await ensureApiCostLedgerHydrated();
  const { ledgerFiltered } = filterEvents(eventsInMemory, filters, Date.now());
  const headers = [
    "timestamp",
    "provider",
    "module",
    "purpose",
    "call_type",
    "model",
    "status",
    "input_tokens",
    "cached_input_tokens",
    "output_tokens",
    "thinking_tokens",
    "tool_prompt_tokens",
    "total_tokens",
    "token_source",
    "image_count",
    "video_seconds",
    "character_count",
    "search_grounded",
    "input_cost_usd",
    "cached_input_cost_usd",
    "output_cost_usd",
    "thinking_cost_usd",
    "media_cost_usd",
    "total_cost_usd",
    "duration_ms",
    "novel_id",
    "route",
    "user_email",
    "error_message",
  ];
  const rows = [headers.join(",")];
  for (const ev of [...ledgerFiltered].reverse()) {
    rows.push(
      [
        ev.timestamp,
        ev.provider,
        ev.module,
        ev.purpose,
        ev.callType,
        ev.model,
        ev.status,
        ev.inputTokens,
        ev.cachedInputTokens,
        ev.outputTokens,
        ev.thinkingTokens,
        ev.toolPromptTokens,
        ev.totalTokens,
        ev.tokenSource,
        ev.imageCount,
        ev.videoSeconds,
        ev.characterCount,
        ev.searchGrounded,
        ev.inputCostUsd.toFixed(6),
        ev.cachedInputCostUsd.toFixed(6),
        ev.outputCostUsd.toFixed(6),
        ev.thinkingCostUsd.toFixed(6),
        ev.mediaCostUsd.toFixed(6),
        ev.totalCostUsd.toFixed(6),
        ev.durationMs,
        ev.novelId || "",
        ev.route || "",
        ev.userEmail || "",
        ev.errorMessage || "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return rows.join("\n");
}
