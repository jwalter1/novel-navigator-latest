import type { Express, Request, RequestHandler, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

export type TextAiModelId =
  | "gemini-helium"
  | "gemini-4-neon"
  | "gemini-3.5-flash-lite"
  | "gpt-6-luna"
  | "gpt-6.1-terra"
  | "gpt-6.2-sol"
  | "muse-wonder-1.0"
  | "muse-spark-1.3"
  | "muse-spark-1.2"
  | "muse-spark-1.1"
  | "muse-ember-1.1"
  | "muse-ember-1.0";

export type ImportPipelineTextModelId = "inherit" | TextAiModelId;

export interface TextAiModelOption {
  id: TextAiModelId;
  provider: "gemini" | "openai" | "meta";
  label: string;
  shortLabel: string;
  priceLabel: string;
  inputPer1M: number;
  outputPer1M: number;
  summary: string;
}

export interface TextAiModelSettings {
  defaultTextModel: TextAiModelId;
  importPipelineTextModel: ImportPipelineTextModelId;
  updatedAt?: string;
  updatedBy?: string;
}

export const TEXT_AI_MODEL_OPTIONS: TextAiModelOption[] = [
  {
    id: "gemini-helium",
    provider: "gemini",
    label: "Gemini Helium ($1.50 / $7.50 per 1M)",
    shortLabel: "Gemini Helium",
    priceLabel: "$1.50 in / $7.50 out",
    inputPer1M: 1.5,
    outputPer1M: 7.5,
    summary:
      "Default Gemini Helium text & literary adaptation model (supersedes Gemini 4 Hydrogen). Highest literary quality, supports Google Search grounding.",
  },
  {
    id: "gemini-4-neon",
    provider: "gemini",
    label: "Gemini 4 Neon ($3.00 / $15.00 per 1M)",
    shortLabel: "Gemini 4 Neon",
    priceLabel: "$3.00 in / $15.00 out",
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    summary:
      "Higher-reasoning Gemini 4 tier via GEMINI_API_KEY (paid tier, 1M context). Deeper reasoning than Helium and separate capacity pool.",
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "gemini",
    label: "Gemini 3.5 Flash-Lite ($0.30 / $2.50 per 1M)",
    shortLabel: "Gemini 3.5 Flash-Lite",
    priceLabel: "$0.30 in / $2.50 out",
    inputPer1M: 0.3,
    outputPer1M: 2.5,
    summary:
      "Fast, low-cost Gemini tier with minimal default thinking. Great for translations, related books, and avoiding Helium 503 spikes.",
  },
  {
    id: "gpt-6-luna",
    provider: "openai",
    label: "OpenAI GPT-6 Luna ($0.10 / $0.50 per 1M)",
    shortLabel: "GPT-6 Luna",
    priceLabel: "$0.10 in / $0.50 out",
    inputPer1M: 0.1,
    outputPer1M: 0.5,
    summary:
      "Ultra-low-cost OpenAI text model via OPENAI_API_KEY. Ideal for high-volume book imports, translations, and avoiding Gemini 503 capacity spikes.",
  },
  {
    id: "gpt-6.1-terra",
    provider: "openai",
    label: "OpenAI GPT-6.1 Terra ($1.00 / $5.00 per 1M)",
    shortLabel: "GPT-6.1 Terra",
    priceLabel: "$1.00 in / $5.00 out",
    inputPer1M: 1.0,
    outputPer1M: 5.0,
    summary:
      "Mid-tier OpenAI reasoning & natural-writing model via OPENAI_API_KEY (1.1M context). Higher literary quality than Luna while staying under Helium cost.",
  },
  {
    id: "gpt-6.2-sol",
    provider: "openai",
    label: "OpenAI GPT-6.2 Sol ($2.00 / $10.00 per 1M)",
    shortLabel: "GPT-6.2 Sol",
    priceLabel: "$2.00 in / $10.00 out",
    inputPer1M: 2.0,
    outputPer1M: 10.0,
    summary:
      "Flagship OpenAI text & reasoning model via OPENAI_API_KEY. Top-tier literary nuance and complex adaptation quality.",
  },
  ...([
    ["muse-wonder-1.0", "Muse Wonder 1.0", 4, 20],
    ["muse-spark-1.3", "Muse Spark 1.3", 1.25, 4.25],
    ["muse-spark-1.2", "Muse Spark 1.2", 1.25, 4.25],
    ["muse-spark-1.1", "Muse Spark 1.1", 1.25, 4.25],
    ["muse-ember-1.1", "Muse Ember 1.1 Max", 0.07, 0.35],
    ["muse-ember-1.0", "Muse Ember 1.0", 0.1, 0.5],
  ] as const).map(([id, name, inputPer1M, outputPer1M]): TextAiModelOption => ({
    id,
    provider: "meta",
    label: `${name} ($${inputPer1M} / $${outputPer1M} per 1M)`,
    shortLabel: name,
    priceLabel: `$${inputPer1M} in / $${outputPer1M} out`,
    inputPer1M,
    outputPer1M,
    summary: id === "muse-ember-1.0"
      ? "Meta Model API text model. Requests over 200K input tokens have higher rates."
      : "Meta Model API text model. Uses META_MUSE_TOKEN or META_API_KEY.",
  })),
];

const VALID_TEXT_MODELS = new Set<TextAiModelId>(TEXT_AI_MODEL_OPTIONS.map((option) => option.id));

const OPENAI_TEXT_MODELS = new Set<TextAiModelId>([
  "gpt-6-luna",
  "gpt-6.1-terra",
  "gpt-6.2-sol",
]);

const S3_SETTINGS_KEY = "_system/text-ai-model-settings.json";
const DEFAULT_OPENAI_TIMEOUT_MS = 180_000;
export const DEFAULT_TEXT_AI_SETTINGS_REFRESH_TTL_MS = 5_000;

let currentSettings: TextAiModelSettings = {
  defaultTextModel: "gemini-helium",
  importPipelineTextModel: "inherit",
};

function migrateLegacyTextModelId<T extends string | undefined | null>(value: T): T {
  if (value === "gemini-4-hydrogen") {
    return "gemini-helium" as T;
  }
  return value;
}

let s3Persistence: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
} | null = null;
let lastSyncedAt = 0;
let lastS3Etag: string | null = null;
let inFlightRefreshPromise: Promise<void> | null = null;

export function configureTextAiModelSettingsS3(
  config: {
    getS3Client: () => S3Client | null;
    getS3Bucket: () => string | undefined;
  } | null,
): void {
  s3Persistence = config;
  lastSyncedAt = 0;
  lastS3Etag = null;
  inFlightRefreshPromise = null;
}

export function getTextAiModelSettings(): TextAiModelSettings {
  return { ...currentSettings };
}

export function setTextAiModelSettingsInMemory(next: Partial<TextAiModelSettings>): TextAiModelSettings {
  const migratedDefault = migrateLegacyTextModelId(next.defaultTextModel);
  if (migratedDefault && VALID_TEXT_MODELS.has(migratedDefault)) {
    currentSettings.defaultTextModel = migratedDefault;
  }
  const migratedImport = migrateLegacyTextModelId(next.importPipelineTextModel);
  if (
    migratedImport &&
    (migratedImport === "inherit" || VALID_TEXT_MODELS.has(migratedImport))
  ) {
    currentSettings.importPipelineTextModel = migratedImport;
  }
  if (next.updatedAt !== undefined) currentSettings.updatedAt = next.updatedAt;
  if (next.updatedBy !== undefined) currentSettings.updatedBy = next.updatedBy;
  return { ...currentSettings };
}

export function hasOpenAiTextApiKey(): boolean {
  return Boolean(String(process.env.OPENAI_API_KEY || "").trim());
}

export function getMetaApiKey(): string {
  return (
    String(process.env.META_MUSE_TOKEN || "").trim() ||
    String(process.env.META_API_KEY || "").trim() ||
    String(process.env.MODEL_API_KEY || "").trim() ||
    String(process.env.meta_muse_token || "").trim()
  );
}

export function hasGeminiTextApiKey(): boolean {
  return Boolean(
    String(
      process.env.CUSTOM_GEMINI_API_KEY ||
        process.env.GEMINI_API_KEY ||
        process.env.API_KEY ||
        "",
    ).trim(),
  );
}

/**
 * Refreshes Text AI model settings from S3 when the in-memory cache is older
 * than `maxAgeMs` (default 5s) or when `force: true` is passed.
 * Uses conditional ETag (`IfNoneMatch`) so unchanged settings return a fast 304
 * without transferring or re-parsing the JSON body, and deduplicates concurrent
 * refreshes so parallel chapter imports share a single S3 check.
 *
 * This ensures an in-process book import job (including on another Cloud Run
 * container instance or distributed chapter worker) picks up model changes made
 * in Admin -> Prompts -> Text AI Model Settings without waiting for a restart.
 */
export async function refreshTextAiModelSettingsIfStale(options?: {
  force?: boolean;
  maxAgeMs?: number;
}): Promise<TextAiModelSettings> {
  if (!s3Persistence) return getTextAiModelSettings();
  const force = Boolean(options?.force);
  const maxAgeMs =
    typeof options?.maxAgeMs === "number"
      ? Math.max(0, options.maxAgeMs)
      : DEFAULT_TEXT_AI_SETTINGS_REFRESH_TTL_MS;

  if (!force && lastSyncedAt > 0 && Date.now() - lastSyncedAt < maxAgeMs) {
    return getTextAiModelSettings();
  }

  if (inFlightRefreshPromise) {
    await inFlightRefreshPromise;
    return getTextAiModelSettings();
  }

  const refreshTask = (async () => {
    try {
      const client = s3Persistence?.getS3Client();
      const bucket = s3Persistence?.getS3Bucket();
      if (!client || !bucket) return;
      const resp = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: S3_SETTINGS_KEY,
          ...(lastS3Etag ? { IfNoneMatch: lastS3Etag } : {}),
        }),
      );
      if (resp.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const parsed = JSON.parse(
          Buffer.concat(chunks).toString("utf8"),
        ) as Partial<TextAiModelSettings>;
        setTextAiModelSettingsInMemory(parsed);
      }
      if (resp.ETag) {
        lastS3Etag = String(resp.ETag);
      }
      lastSyncedAt = Date.now();
    } catch (err: any) {
      const httpStatus = err?.$metadata?.httpStatusCode;
      if (err?.name === "NotModified" || httpStatus === 304) {
        lastSyncedAt = Date.now();
        return;
      }
      if (err?.name === "NoSuchKey" || httpStatus === 404) {
        lastS3Etag = null;
        lastSyncedAt = Date.now();
        return;
      }
      console.warn("[TextAiModelConfig] S3 hydration warning:", err?.message || err);
      lastSyncedAt = Date.now();
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  inFlightRefreshPromise = refreshTask;
  await refreshTask;
  return getTextAiModelSettings();
}

export async function ensureTextAiModelSettingsHydrated(): Promise<void> {
  await refreshTextAiModelSettingsIfStale({ force: lastSyncedAt === 0 });
}

async function persistTextAiModelSettingsToS3(settings: TextAiModelSettings): Promise<void> {
  if (!s3Persistence) return;
  const client = s3Persistence.getS3Client();
  const bucket = s3Persistence.getS3Bucket();
  if (!client || !bucket) return;
  const putResp = await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: S3_SETTINGS_KEY,
      Body: Buffer.from(JSON.stringify(settings, null, 2), "utf8"),
      ContentType: "application/json; charset=utf-8",
      CacheControl: "no-cache",
    }),
  );
  lastS3Etag = putResp?.ETag ? String(putResp.ETag) : null;
  lastSyncedAt = Date.now();
}

export function isStandardTextGeminiModel(modelName: string): boolean {
  const lower = String(modelName || "").trim().toLowerCase();
  if (!lower) return false;
  if (
    lower.includes("image") ||
    lower.includes("tts") ||
    lower.includes("embedding") ||
    lower.includes("veo") ||
    lower.includes("omni") ||
    lower.includes("live") ||
    lower.includes("imagen")
  ) {
    return false;
  }
  return lower.startsWith("gemini-");
}

export interface ResolvedTextModelRoute {
  provider: "gemini" | "openai" | "meta";
  model: string;
  overridden: boolean;
}

export function isValidTextAiModelId(value: unknown): value is TextAiModelId {
  return typeof value === "string" && VALID_TEXT_MODELS.has(value as TextAiModelId);
}

/**
 * Resolves the effective text model for a Gemini `generateContent` / `generateContentStream` call.
 * Leaves image, TTS, video, embedding, and Google-Search-grounded calls untouched on Gemini.
 *
 * When `inImport` is true and a job-level `jobTextModelOverride` was selected at import creation
 * (e.g. in the Cost Estimation window), that model is used unless the server-wide Text AI Model
 * Settings were updated more recently than `jobTextModelSetAt` — so mid-import server-wide updates
 * still switch in-process jobs seamlessly.
 */
export function resolveEffectiveTextModel(params: {
  requestedModel: string;
  inImport: boolean;
  searchGrounded: boolean;
  imageCall: boolean;
  jobTextModelOverride?: string | null;
  jobTextModelSetAt?: number | null;
}): ResolvedTextModelRoute {
  const {
    requestedModel,
    inImport,
    searchGrounded,
    imageCall,
    jobTextModelOverride,
    jobTextModelSetAt,
  } = params;
  if (imageCall || searchGrounded || !isStandardTextGeminiModel(requestedModel)) {
    return { provider: "gemini", model: requestedModel, overridden: false };
  }

  let targetModel: TextAiModelId =
    inImport && currentSettings.importPipelineTextModel !== "inherit"
      ? currentSettings.importPipelineTextModel
      : currentSettings.defaultTextModel;

  const normalizedJobOverride = migrateLegacyTextModelId(jobTextModelOverride);
  if (inImport && isValidTextAiModelId(normalizedJobOverride)) {
    const serverUpdatedAtMs = currentSettings.updatedAt
      ? Date.parse(currentSettings.updatedAt)
      : Number.NaN;
    const serverUpdatedMoreRecently =
      typeof jobTextModelSetAt === "number" &&
      Number.isFinite(jobTextModelSetAt) &&
      Number.isFinite(serverUpdatedAtMs) &&
      serverUpdatedAtMs > jobTextModelSetAt;
    if (!serverUpdatedMoreRecently) {
      targetModel = normalizedJobOverride;
    }
  }

  if (OPENAI_TEXT_MODELS.has(targetModel)) {
    if (!hasOpenAiTextApiKey()) {
      return { provider: "gemini", model: requestedModel, overridden: false };
    }
    return { provider: "openai", model: targetModel, overridden: true };
  }

  if (targetModel.startsWith("muse-")) {
    return { provider: "meta", model: targetModel, overridden: true };
  }

  if (targetModel !== requestedModel) {
    return { provider: "gemini", model: targetModel, overridden: true };
  }

  return { provider: "gemini", model: requestedModel, overridden: false };
}

function extractTextFromGeminiValue(val: unknown): string {
  if (typeof val === "string") return val;
  if (!val) return "";
  if (Array.isArray(val)) {
    return val.map(extractTextFromGeminiValue).filter(Boolean).join("\n");
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    if (Array.isArray(obj.parts)) return extractTextFromGeminiValue(obj.parts);
  }
  return "";
}

function convertPartsToOpenAiContent(parts: any[]): string | Array<Record<string, any>> {
  const hasMedia = parts.some((p) => p && typeof p === "object" && p.inlineData?.data);
  if (!hasMedia) {
    return parts
      .map((p) => {
        if (typeof p === "string") return p;
        if (p && typeof p === "object" && typeof p.text === "string") return p.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  const out: Array<Record<string, any>> = [];
  for (const p of parts) {
    if (typeof p === "string" && p) {
      out.push({ type: "text", text: p });
    } else if (p && typeof p === "object") {
      if (typeof p.text === "string" && p.text) {
        out.push({ type: "text", text: p.text });
      } else if (p.inlineData?.data) {
        const mime = String(p.inlineData.mimeType || "image/jpeg");
        out.push({
          type: "image_url",
          image_url: {
            url: `data:${mime};base64,${p.inlineData.data}`,
          },
        });
      }
    }
  }
  return out;
}

export function expectsTopLevelJsonArray(params: any): boolean {
  const schemaType = String(params?.config?.responseSchema?.type || "").trim().toUpperCase();
  return schemaType === "ARRAY";
}

/**
 * OpenAI's `response_format: { type: "json_object" }` requires a top-level JSON
 * object (`{ "items": [...] }`), whereas Gemini `Type.ARRAY` schemas return a
 * top-level JSON array (`[...]`). Unwrap object-wrapped arrays back to `[...]`
 * so callers doing `Array.isArray(JSON.parse(resp.text))` work seamlessly.
 */
export function unwrapOpenAiTopLevelArrayResponse(rawText: string): string {
  const trimmed = String(rawText || "").trim();
  if (!trimmed || trimmed.startsWith("[")) return rawText;
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return trimmed;
    if (parsed && typeof parsed === "object") {
      if (Array.isArray((parsed as any).items)) {
        return JSON.stringify((parsed as any).items);
      }
      const arrayValues = Object.values(parsed).filter((v) => Array.isArray(v));
      if (arrayValues.length === 1) {
        return JSON.stringify(arrayValues[0]);
      }
      if (arrayValues.length > 1) {
        // Prefer the longest array (e.g., characters/scenes/items)
        arrayValues.sort((a: any, b: any) => b.length - a.length);
        return JSON.stringify(arrayValues[0]);
      }
    }
  } catch {
    // leave raw text intact for caller error handling
  }
  return rawText;
}

/**
 * Translates Gemini `models.generateContent` parameters into an OpenAI Chat Completions payload.
 */
export function convertGeminiParamsToOpenAiPayload(
  params: any,
  openAiModel: string,
  stream = false,
): Record<string, any> {
  const config = params?.config || {};
  const messages: Array<{ role: "system" | "user" | "assistant"; content: any }> = [];

  const systemParts: string[] = [];
  const sysText = extractTextFromGeminiValue(config.systemInstruction).trim();
  if (sysText) {
    systemParts.push(sysText);
  }

  const wantsJson =
    String(config.responseMimeType || "").toLowerCase().includes("application/json") ||
    Boolean(config.responseSchema);
  const wantsTopLevelArray = expectsTopLevelJsonArray(params);

  if (wantsJson) {
    let jsonHint = wantsTopLevelArray
      ? 'Respond with valid JSON only as a JSON object with a single key "items" containing the array (e.g. {"items": [...]}) — no markdown code fences or prose outside JSON.'
      : "Respond with valid JSON only (no markdown code fences or prose outside JSON).";
    if (config.responseSchema) {
      try {
        const schemaStr = JSON.stringify(config.responseSchema);
        if (schemaStr.length <= 6000) {
          jsonHint += wantsTopLevelArray
            ? ` The "items" array must strictly match this JSON schema: ${schemaStr}`
            : ` Match this JSON schema strictly: ${schemaStr}`;
        }
      } catch {
        // ignore non-serializable schema
      }
    }
    systemParts.push(jsonHint);
  }

  if (systemParts.length > 0) {
    messages.push({ role: "system", content: systemParts.join("\n\n") });
  }

  const rawContents = params?.contents;
  if (typeof rawContents === "string") {
    messages.push({ role: "user", content: rawContents });
  } else if (Array.isArray(rawContents)) {
    const looksLikeContentTurns = rawContents.some(
      (item) => item && typeof item === "object" && Array.isArray(item.parts),
    );
    if (looksLikeContentTurns) {
      for (const turn of rawContents) {
        if (!turn || typeof turn !== "object") continue;
        const role: "user" | "assistant" =
          turn.role === "model" || turn.role === "assistant" ? "assistant" : "user";
        const content = convertPartsToOpenAiContent(Array.isArray(turn.parts) ? turn.parts : [turn]);
        if (
          (typeof content === "string" && content.trim()) ||
          (Array.isArray(content) && content.length > 0)
        ) {
          messages.push({ role, content });
        }
      }
    } else {
      const content = convertPartsToOpenAiContent(rawContents);
      messages.push({ role: "user", content });
    }
  } else if (rawContents && typeof rawContents === "object") {
    const parts = Array.isArray(rawContents.parts) ? rawContents.parts : [rawContents];
    const role: "user" | "assistant" =
      rawContents.role === "model" || rawContents.role === "assistant" ? "assistant" : "user";
    messages.push({ role, content: convertPartsToOpenAiContent(parts) });
  }

  if (messages.length === 0) {
    messages.push({ role: "user", content: "" });
  }

  const payload: Record<string, any> = {
    model: openAiModel,
    messages,
  };

  const isReasoningOpenAiModel = /^(?:o[1-9]|gpt-[56](?:[.-]|$))/i.test(openAiModel.trim());
  const supportsCustomTemperature = !isReasoningOpenAiModel;
  if (
    supportsCustomTemperature &&
    typeof config.temperature === "number" &&
    Number.isFinite(config.temperature)
  ) {
    payload.temperature = config.temperature;
  }
  if (isReasoningOpenAiModel) {
    const rawThinkingLevel = String(config.thinkingConfig?.thinkingLevel || "")
      .trim()
      .toUpperCase();
    if (rawThinkingLevel === "MINIMAL" || rawThinkingLevel === "LOW") {
      payload.reasoning_effort = "low";
    } else if (rawThinkingLevel === "MEDIUM") {
      payload.reasoning_effort = "medium";
    } else if (rawThinkingLevel === "HIGH") {
      payload.reasoning_effort = "high";
    }
  }
  if (typeof config.maxOutputTokens === "number" && Number.isFinite(config.maxOutputTokens)) {
    payload.max_completion_tokens = Math.max(1, Math.trunc(config.maxOutputTokens));
  }
  if (wantsJson) {
    payload.response_format = { type: "json_object" };
  }
  if (stream) {
    payload.stream = true;
    payload.stream_options = { include_usage: true };
  }

  return payload;
}

export interface OpenAiTextCallResult {
  response: {
    text: string;
    candidates: Array<{
      content: { role: "model"; parts: Array<{ text: string }> };
      finishReason: string;
    }>;
    usageMetadata: {
      promptTokenCount: number;
      cachedContentTokenCount: number;
      candidatesTokenCount: number;
      thoughtsTokenCount: number;
      totalTokenCount: number;
    };
  };
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export async function callOpenAiTextModel(
  params: any,
  openAiModel: string,
  provider: "openai" | "meta" = "openai",
): Promise<OpenAiTextCallResult> {
  const apiKey = provider === "meta" ? getMetaApiKey() : String(process.env.OPENAI_API_KEY || "").trim();
  const providerName = provider === "meta" ? "Meta" : "OpenAI";
  if (!apiKey) {
    throw new Error(
      `${providerName} model "${openAiModel}" is selected, but ${provider === "meta" ? "META_MUSE_TOKEN or META_API_KEY" : "OPENAI_API_KEY"} is not configured on the server.`,
    );
  }

  const payload = convertGeminiParamsToOpenAiPayload(params, openAiModel, false);
  if (provider === "meta" && openAiModel === "muse-ember-1.1") payload.reasoning_effort = "max";
  const controller = new AbortController();
  const externalSignal: AbortSignal | undefined = params?.config?.abortSignal;
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(
    () => controller.abort(new Error(`OpenAI ${openAiModel} request timed out`)),
    DEFAULT_OPENAI_TIMEOUT_MS,
  );

  try {
    const resp = await fetch(`https://api.${provider === "meta" ? "meta.ai" : "openai.com"}/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
      let detail = errText.slice(0, 320);
      try {
        const parsedErr = JSON.parse(errText);
        if (parsedErr?.error?.message) {
          detail = String(parsedErr.error.message).slice(0, 320);
        }
      } catch {
        // keep raw
      }
      const err: any = new Error(`${providerName} ${openAiModel} failed (HTTP ${resp.status}): ${detail}`);
      err.status = resp.status;
      throw err;
    }

    const json = (await resp.json()) as any;
    const rawContent = String(json?.choices?.[0]?.message?.content ?? "");
    const text = expectsTopLevelJsonArray(params)
      ? unwrapOpenAiTopLevelArrayResponse(rawContent)
      : rawContent;
    const inputTokens = Number(json?.usage?.prompt_tokens || 0);
    const cachedInputTokens = Number(json?.usage?.prompt_tokens_details?.cached_tokens || 0);
    const outputTokens = Number(json?.usage?.completion_tokens || 0);
    const totalTokens = Number(json?.usage?.total_tokens || inputTokens + outputTokens);

    return {
      response: {
        text,
        candidates: [
          {
            content: { role: "model", parts: [{ text }] },
            finishReason: String(json?.choices?.[0]?.finish_reason || "STOP").toUpperCase(),
          },
        ],
        usageMetadata: {
          promptTokenCount: inputTokens,
          cachedContentTokenCount: cachedInputTokens,
          candidatesTokenCount: outputTokens,
          thoughtsTokenCount: 0,
          totalTokenCount: totalTokens,
        },
      },
      inputTokens,
      cachedInputTokens,
      outputTokens,
      totalTokens,
    };
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function* streamOpenAiTextModel(
  params: any,
  openAiModel: string,
  provider: "openai" | "meta" = "openai",
): AsyncGenerator<{
  text: string;
  usageMetadata?: {
    promptTokenCount: number;
    cachedContentTokenCount: number;
    candidatesTokenCount: number;
    thoughtsTokenCount: number;
    totalTokenCount: number;
  };
}> {
  const apiKey = provider === "meta" ? getMetaApiKey() : String(process.env.OPENAI_API_KEY || "").trim();
  const providerName = provider === "meta" ? "Meta" : "OpenAI";
  if (!apiKey) {
    throw new Error(
      `${providerName} model "${openAiModel}" is selected, but ${provider === "meta" ? "META_MUSE_TOKEN or META_API_KEY" : "OPENAI_API_KEY"} is not configured on the server.`,
    );
  }

  const payload = convertGeminiParamsToOpenAiPayload(params, openAiModel, true);
  if (provider === "meta" && openAiModel === "muse-ember-1.1") payload.reasoning_effort = "max";
  const resp = await fetch(`https://api.${provider === "meta" ? "meta.ai" : "openai.com"}/v1/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: params?.config?.abortSignal,
  });

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
    const err: any = new Error(
      `${providerName} ${openAiModel} stream failed (HTTP ${resp.status}): ${errText.slice(0, 320)}`,
    );
    err.status = resp.status;
    throw err;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const parsed = JSON.parse(data);
          const deltaText = String(parsed?.choices?.[0]?.delta?.content ?? "");
          const usage = parsed?.usage;
          if (deltaText || usage) {
            yield {
              text: deltaText,
              ...(usage
                ? {
                    usageMetadata: {
                      promptTokenCount: Number(usage.prompt_tokens || 0),
                      cachedContentTokenCount: Number(
                        usage.prompt_tokens_details?.cached_tokens || 0,
                      ),
                      candidatesTokenCount: Number(usage.completion_tokens || 0),
                      thoughtsTokenCount: 0,
                      totalTokenCount: Number(usage.total_tokens || 0),
                    },
                  }
                : {}),
            };
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function registerTextAiModelSettingsRoutes(
  app: Express,
  deps: { requireAdminMiddleware: RequestHandler },
): void {
  app.get(
    "/api/admin/ai-model-settings",
    deps.requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      await refreshTextAiModelSettingsIfStale({ force: true });
      return res.json({
        settings: getTextAiModelSettings(),
        options: TEXT_AI_MODEL_OPTIONS,
        credentials: {
          hasGeminiApiKey: hasGeminiTextApiKey(),
          hasOpenAiApiKey: hasOpenAiTextApiKey(),
          hasMetaApiKey: Boolean(getMetaApiKey()),
        },
      });
    },
  );

  app.put(
    "/api/admin/ai-model-settings",
    deps.requireAdminMiddleware,
    async (req: Request, res: Response) => {
      await refreshTextAiModelSettingsIfStale({ force: true });
      const body = req.body || {};
      const nextDefault = body.defaultTextModel as TextAiModelId | undefined;
      const nextImport = body.importPipelineTextModel as ImportPipelineTextModelId | undefined;

      if (nextDefault !== undefined && !VALID_TEXT_MODELS.has(nextDefault)) {
        return res.status(400).json({
          error: "Invalid defaultTextModel.",
        });
      }
      if (
        nextImport !== undefined &&
        nextImport !== "inherit" &&
        !VALID_TEXT_MODELS.has(nextImport)
      ) {
        return res.status(400).json({
          error: "Invalid importPipelineTextModel.",
        });
      }

      const authUser = (req as Request & { authUser?: { email?: string } }).authUser;
      const updated = setTextAiModelSettingsInMemory({
        ...(nextDefault ? { defaultTextModel: nextDefault } : {}),
        ...(nextImport ? { importPipelineTextModel: nextImport } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: authUser?.email || "admin",
      });

      try {
        await persistTextAiModelSettingsToS3(updated);
      } catch (err: any) {
        console.warn("[TextAiModelConfig] Failed to persist settings to S3:", err?.message || err);
      }

      return res.json({
        ok: true,
        settings: updated,
        credentials: {
          hasGeminiApiKey: hasGeminiTextApiKey(),
          hasOpenAiApiKey: hasOpenAiTextApiKey(),
          hasMetaApiKey: Boolean(getMetaApiKey()),
        },
      });
    },
  );

  app.post(
    "/api/admin/ai-model-settings/ping",
    deps.requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const requested = Array.isArray(req.body?.models)
        ? (req.body.models as string[]).filter((m): m is TextAiModelId =>
            VALID_TEXT_MODELS.has(m as TextAiModelId),
          )
        : TEXT_AI_MODEL_OPTIONS.map((o) => o.id);
      const targetModels = requested.length > 0 ? requested : TEXT_AI_MODEL_OPTIONS.map((o) => o.id);
      const resultsList = await Promise.all(targetModels.map((m) => pingTextAiModel(m)));
      const results: Record<string, TextAiModelPingResult> = {};
      for (const r of resultsList) {
        results[r.model] = r;
      }
      return res.json({
        ok: true,
        checkedAt: new Date().toISOString(),
        results,
      });
    },
  );
}

export interface TextAiModelPingResult {
  model: TextAiModelId;
  provider: "gemini" | "openai" | "meta";
  status: "ok" | "blocked" | "unconfigured";
  httpStatus?: number;
  latencyMs: number;
  message: string;
}

export async function pingTextAiModel(model: TextAiModelId): Promise<TextAiModelPingResult> {
  const startedAt = Date.now();
  const isOpenAi = OPENAI_TEXT_MODELS.has(model);
  const isMeta = model.startsWith("muse-");
  const provider = isOpenAi ? "openai" : isMeta ? "meta" : "gemini";
  const timeoutMs = 12_000;

  if (isOpenAi || isMeta) {
    const apiKey = isMeta ? getMetaApiKey() : String(process.env.OPENAI_API_KEY || "").trim();
    if (!apiKey) {
      return {
        model,
        provider,
        status: "unconfigured",
        latencyMs: 0,
        message: isMeta ? "META_MUSE_TOKEN or META_API_KEY not configured on server" : "OPENAI_API_KEY not configured on server",
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`https://api.${isMeta ? "meta.ai" : "openai.com"}/v1/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Reply with OK" }],
          max_completion_tokens: 16,
          reasoning_effort: "low",
        }),
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (resp.ok) {
        return {
          model,
          provider,
          status: "ok",
          httpStatus: resp.status,
          latencyMs,
          message: `Accepting requests (${latencyMs}ms)`,
        };
      }
      const rawErr = await resp.text().catch(() => `HTTP ${resp.status}`);
      let detail = rawErr.slice(0, 180);
      try {
        const parsed = JSON.parse(rawErr);
        if (parsed?.error?.message) detail = String(parsed.error.message).slice(0, 180);
      } catch {
        // keep raw
      }
      return {
        model,
        provider,
        status: "blocked",
        httpStatus: resp.status,
        latencyMs,
        message: `HTTP ${resp.status}: ${detail}`,
      };
    } catch (err: any) {
      return {
        model,
        provider,
        status: "blocked",
        latencyMs: Date.now() - startedAt,
        message:
          err?.name === "AbortError"
            ? `Timed out after ${Math.round(timeoutMs / 1000)}s`
            : String(err?.message || "Network error").slice(0, 180),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // Gemini model ping
  const geminiKey = String(
    process.env.CUSTOM_GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.API_KEY ||
      "",
  ).trim();
  if (!geminiKey) {
    return {
      model,
      provider,
      status: "unconfigured",
      latencyMs: 0,
      message: "GEMINI_API_KEY not configured on server",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }],
          generationConfig: {
            maxOutputTokens: 16,
            thinkingConfig: { thinkingLevel: "LOW" },
          },
        }),
        signal: controller.signal,
      },
    );
    const latencyMs = Date.now() - startedAt;
    if (resp.ok) {
      return {
        model,
        provider,
        status: "ok",
        httpStatus: resp.status,
        latencyMs,
        message: `Accepting requests (${latencyMs}ms)`,
      };
    }
    const rawErr = await resp.text().catch(() => `HTTP ${resp.status}`);
    let detail = rawErr.slice(0, 180);
    try {
      const parsed = JSON.parse(rawErr);
      if (parsed?.error?.message) detail = String(parsed.error.message).slice(0, 180);
    } catch {
      // keep raw
    }
    return {
      model,
      provider,
      status: "blocked",
      httpStatus: resp.status,
      latencyMs,
      message: `HTTP ${resp.status}: ${detail}`,
    };
  } catch (err: any) {
    return {
      model,
      provider,
      status: "blocked",
      latencyMs: Date.now() - startedAt,
      message:
        err?.name === "AbortError"
          ? `Timed out after ${Math.round(timeoutMs / 1000)}s`
          : String(err?.message || "Network error").slice(0, 180),
    };
  } finally {
    clearTimeout(timer);
  }
}
