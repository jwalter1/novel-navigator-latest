import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Chapter, Character, Scene } from "../src/types.ts";
import {
  ADAPTATION_BOUNDS,
  MAX_SPRITES_PER_BOOK,
  computeAdaptationLengthPlan,
  type AdaptationLengthPlan,
  type ImportBookMode,
  type ImportPipelineOptions,
} from "../src/lib/importCostEstimator.ts";
import { getGreatestBooksScoreForBook } from "../src/data/greatestBooksScores.ts";
import { getGreatestAuthorScore } from "../src/data/greatestAuthorsScores.ts";
import {
  cleanImportQueueNote,
  isMeaningfulImportQueueNote,
  NOVEL_SHORT_OVERVIEWS,
} from "../src/data/novelShortOverviews.ts";
import { lookupGreatestBooksListPremise } from "../src/data/greatestBooksListPremises.ts";
import {
  assignBestElevenLabsVoicesForNovel,
  type ElevenLabsLibraryVoice,
} from "../src/lib/voiceMatcher.ts";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import { DEFAULT_NARRATOR_VOICE } from "../src/data/voiceAssignments.ts";
import { withApiCostContext } from "./apiCostTracker.ts";
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  generateGeminiImageWithFallback,
} from "./geminiImageHelper.ts";
import {
  generateCloudflareWorkersAiImage,
  isCloudflareWorkersAiConfigured,
} from "./cloudflareImageHelper.ts";
import {
  ImportQuotaHaltError,
  assertImportQuotaNotHalted,
  combineWithImportAbortSignal,
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";
import {
  isAdaptedBookMetadata,
  lookupOriginalPageLengthWithGrounding,
  lookupOriginalPageLengthsBatchWithGrounding,
  normalizeOriginalPageLength,
  type OriginalPageLengthLookupResult,
  type OriginalPageLengthSource,
} from "./originalPageLengthLookup.ts";

import {
  AUDITED_GENRES_SET,
  FORBIDDEN_GENERIC_SCENE_TITLES,
  GENERIC_SCENE_PREFIX_RE,
  NUMERAL_PATTERN,
  OVERVIEW_BOILERPLATE_RE,
  VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  VALID_ELEVENLABS_VOICE_ID_RE,
  computeAbridgedChapterContextHash,
  computeUnabridgedChapterContextHash,
  computeValidCharacterIdsHash,
  hashValidationPayload,
  resolveChaptersNeedingRevalidation,
  validateAbridgedChapterModule,
  validateBookDraft,
  validateBookDraftModular,
  validateCharactersModule,
  validateCrossChapterInvariantsModule,
  validateMetadataModule,
  validateUnabridgedChapterModule,
  type CachedAbridgedChapterValidationResult,
  type CachedChapterValidationResult,
  type CachedModuleValidationResult,
  type ImportErrorParamValue,
  type ImportErrorParams,
  type ImportValidationCache,
  type ImportValidationModuleName,
  type ImportValidationModuleStats,
  type ImportValidationReport,
  type ValidateBookDraftModularInput,
  type ValidateBookDraftModularOutput,
  type ValidationIssue,
} from "./importValidationModules.ts";

const execFileAsync = promisify(execFile);

export const VOICE_REGISTRY_S3_KEY = "metadata/all_voice_assignments.json";
export const SPRITE_BATCH_SIZE = 2;
export {
  AUDITED_GENRES_SET,
  FORBIDDEN_GENERIC_SCENE_TITLES,
  MAX_SPRITES_PER_BOOK,
  NUMERAL_PATTERN,
  VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_SCENE,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  computeAbridgedChapterContextHash,
  computeAdaptationLengthPlan,
  computeUnabridgedChapterContextHash,
  computeValidCharacterIdsHash,
  hashValidationPayload,
  isAdaptedBookMetadata,
  lookupOriginalPageLengthWithGrounding,
  lookupOriginalPageLengthsBatchWithGrounding,
  normalizeOriginalPageLength,
  resolveChaptersNeedingRevalidation,
  validateAbridgedChapterModule,
  validateBookDraft,
  validateBookDraftModular,
  validateCharactersModule,
  validateCrossChapterInvariantsModule,
  validateMetadataModule,
  validateUnabridgedChapterModule,
  type AdaptationLengthPlan,
  type CachedAbridgedChapterValidationResult,
  type CachedChapterValidationResult,
  type CachedModuleValidationResult,
  type ImportErrorParamValue,
  type ImportErrorParams,
  type ImportValidationCache,
  type ImportValidationModuleName,
  type ImportValidationModuleStats,
  type ImportValidationReport,
  type OriginalPageLengthLookupResult,
  type OriginalPageLengthSource,
  type ValidateBookDraftModularInput,
  type ValidateBookDraftModularOutput,
  type ValidationIssue,
};

export type HarnessPipelineStage =
  | "metadata"
  | "characters"
  | "unabridged"
  | "abridged"
  | "original_language"
  | "validate"
  | "cover"
  | "sprites"
  | "voices"
  | "review"
  | "publish";

/**
 * Single source of truth for the ordered import/reimport harness stages.
 * Both the New Book Import Harness and Asset-Preserving Reimport Harness advance
 * through this exact sequence so any fix or stage addition automatically propagates.
 */
export const SHARED_HARNESS_STAGE_ORDER: readonly HarnessPipelineStage[] = [
  "metadata",
  "characters",
  "unabridged",
  "abridged",
  "original_language",
  "validate",
  "cover",
  "sprites",
  "voices",
  "review",
  "publish",
] as const;

/**
 * Single source of truth for public-domain archive discovery & source selection priority
 * across both the Import Harness and Reimport Harness:
 *   1. Standard Ebooks EPUB (parsed semantically via server/epubParser.ts)
 *   2. Project Gutenberg raw UTF-8 .txt
 *   3. Wikisource full text
 *   4. Internet Archive (EPUB / OCR .txt)
 *   5. Grounded Web Search fallback
 */
export const PUBLIC_DOMAIN_SOURCE_PRIORITY = [
  "standard_ebooks",
  "gutenberg",
  "wikisource",
  "internet_archive",
  "web_search",
] as const;

export type PublicDomainSourceArchive =
  (typeof PUBLIC_DOMAIN_SOURCE_PRIORITY)[number];

export function isStandardEbooksUrl(url?: string | null): boolean {
  const trimmed = String(url || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return /(^|\.)standardebooks\.org$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function resolveNextHarnessStage(
  afterStage: HarnessPipelineStage,
  options: ImportPipelineOptions,
): HarnessPipelineStage {
  const startIdx = SHARED_HARNESS_STAGE_ORDER.indexOf(afterStage);
  for (let i = startIdx + 1; i < SHARED_HARNESS_STAGE_ORDER.length; i++) {
    const candidate = SHARED_HARNESS_STAGE_ORDER[i];
    if (candidate === "abridged" && !options.includeAbridged) continue;
    if (candidate === "original_language" && !options.importOriginalLanguageText) continue;
    if (candidate === "validate" && !options.runValidationHarness) continue;
    if (candidate === "cover" && !options.generateCover) continue;
    if (candidate === "sprites" && !options.generateSprites) continue;
    if (
      candidate === "voices" &&
      !options.autoAssignVoices &&
      !(options.importOriginalLanguageText && options.castOriginalLanguageVoices !== false)
    ) {
      continue;
    }
    if (candidate === "review" && !options.pauseForReview) continue;
    return candidate;
  }
  return "publish";
}


export type ImportErrorKind =
  | "validation"
  | "stage_error"
  | "source_parse"
  | "publish_warning";

export type ImportErrorQueueStatus = "open" | "resolved" | "dismissed";

export interface ImportErrorQueueEntry {
  id: string;
  jobId: string;
  novelId: string;
  title: string;
  author: string;
  isReimport?: boolean;
  kind: ImportErrorKind;
  stage: string;
  severity: "error" | "warning";
  code: string;
  message: string;
  params: ImportErrorParams;
  stepInput?: Record<string, unknown>;
  status: ImportErrorQueueStatus;
  repairRound?: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export interface ImportErrorQueueState {
  version: 1;
  updatedAt: string;
  entries: ImportErrorQueueEntry[];
}

export interface ImportStageRecord {
  stage: string;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  startedAt: string | null;
  updatedAt: string;
  completedAt: string | null;
  attempts: number;
  errorCount: number;
  lastError: string | null;
}

export interface ImportJobStatusRecord {
  version: 1;
  jobId: string;
  novelId: string;
  isReimport?: boolean;
  title: string;
  author: string;
  sourceUrl?: string;
  status: "queued" | "running" | "awaiting_review" | "completed" | "failed" | "cancelled";
  stage: string;
  lastResumableStage: string;
  stageLabel: string;
  progressPercent: number;
  resumeCount: number;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  lastCheckpointAt: string;
  hasScratchCheckpoint: boolean;
  totalChapters: number;
  completedChapterIndices: number[];
  abridgedCompletedIndices: number[];
  options: ImportPipelineOptions;
  actualCostUsd: number;
  stageHistory: Record<string, ImportStageRecord>;
  validationReport: ImportValidationReport | null;
  sourceParseReport?: {
    method: "epub_semantic" | "heuristic" | "adaptive_llm";
    roundsUsed: number;
    maxRounds: number;
    passed: boolean;
    score: number;
    errors: string[];
    warnings: string[];
  } | null;
  error: string | null;
  errors: ImportErrorQueueEntry[];
  logs: string[];
  unresumable?: boolean;
  invalidatedAt?: number | null;
  invalidatedReason?: string | null;
  supersededByJobId?: string | null;
  invalidatedRunId?: string | null;
}

const SENSITIVE_INPUT_KEY_RE = /(api[_-]?key|token|secret|password|authorization|credential|cookie)/i;

function sanitizeStepInputValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") {
    if (value.length <= 500) return value;
    return `${value.slice(0, 480)}... [truncated ${value.length} chars]`;
  }
  if (depth >= 3) {
    if (Array.isArray(value)) return `[Array(${value.length})]`;
    return "[Object]";
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, 12).map((item) => sanitizeStepInputValue(item, depth + 1));
    if (value.length > 12) {
      sliced.push(`... (+${value.length - 12} more)`);
    }
    return sliced;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 24);
    for (const [k, v] of entries) {
      if (SENSITIVE_INPUT_KEY_RE.test(k)) continue;
      if (v === undefined) continue;
      out[k] = sanitizeStepInputValue(v, depth + 1);
    }
    return out;
  }
  return String(value).slice(0, 200);
}

export function sanitizeStepInputForLog(
  input?: Record<string, unknown> | null,
): Record<string, unknown> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const cleaned = sanitizeStepInputValue(input, 0) as Record<string, unknown>;
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function formatStepInputCompact(
  input?: Record<string, unknown> | null,
  maxChars = 420,
): string {
  if (!input || typeof input !== "object") return "";
  try {
    const serialized = JSON.stringify(input);
    if (!serialized || serialized === "{}") return "";
    return serialized.length > maxChars ? `${serialized.slice(0, maxChars - 3)}...` : serialized;
  } catch {
    return "";
  }
}

export function formatErrorParamsCompact(params?: ImportErrorParams | null): string {
  if (!params || typeof params !== "object") return "";
  const parts: string[] = [];
  for (const [key, val] of Object.entries(params)) {
    if (val === undefined || val === null || val === "") continue;
    if (Array.isArray(val)) {
      if (val.length === 0) continue;
      parts.push(`${key}=[${val.slice(0, 6).join(",")}${val.length > 6 ? ",..." : ""}]`);
    } else if (typeof val === "string") {
      const clipped = val.length > 60 ? `${val.slice(0, 57)}...` : val;
      parts.push(`${key}=${JSON.stringify(clipped)}`);
    } else {
      parts.push(`${key}=${String(val)}`);
    }
  }
  return parts.join(", ");
}

function makeErrorQueueId(prefix: string, seedParts: Array<string | number | undefined>): string {
  const raw = seedParts.filter((p) => p !== undefined && p !== null && p !== "").join("|");
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  const cleanPrefix = prefix.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 8) || "err";
  return `err_${cleanPrefix}_${hex}_${Date.now().toString(36).slice(-5)}`;
}

export function buildValidationErrorQueueEntries(input: {
  jobId: string;
  novelId: string;
  title: string;
  author: string;
  isReimport?: boolean;
  bookMode: ImportBookMode;
  stage?: string;
  repairRound?: number;
  issues: ValidationIssue[];
  includeWarnings?: boolean;
  stepInput?: Record<string, unknown>;
  issueStepInputBuilder?: (issue: ValidationIssue) => Record<string, unknown> | undefined;
}): ImportErrorQueueEntry[] {
  const nowIso = new Date().toISOString();
  const stage = input.stage || "validate";
  const baseStepInput = sanitizeStepInputForLog(input.stepInput);
  const entries: ImportErrorQueueEntry[] = [];
  for (let idx = 0; idx < input.issues.length; idx++) {
    const iss = input.issues[idx];
    if (!input.includeWarnings && iss.severity !== "error") continue;
    const params: ImportErrorParams = {
      bookMode: input.bookMode,
      ...(typeof input.repairRound === "number" ? { repairRound: input.repairRound } : {}),
      ...(typeof iss.chapterId === "number" ? { chapterId: iss.chapterId } : {}),
      ...(iss.sceneId ? { sceneId: iss.sceneId } : {}),
      ...(iss.params || {}),
    };
    const issueSpecificInput = input.issueStepInputBuilder
      ? sanitizeStepInputForLog(input.issueStepInputBuilder(iss))
      : undefined;
    const mergedStepInput =
      baseStepInput || issueSpecificInput
        ? { ...(baseStepInput || {}), ...(issueSpecificInput || {}) }
        : undefined;
    entries.push({
      id: makeErrorQueueId("val", [
        input.jobId,
        iss.code,
        iss.chapterId,
        iss.sceneId,
        input.repairRound,
        idx,
      ]),
      jobId: input.jobId,
      novelId: input.novelId,
      title: input.title,
      author: input.author,
      ...(input.isReimport ? { isReimport: true } : {}),
      kind: "validation",
      stage,
      severity: iss.severity,
      code: iss.code,
      message: iss.message,
      params,
      ...(mergedStepInput ? { stepInput: mergedStepInput } : {}),
      status: "open",
      ...(typeof input.repairRound === "number" ? { repairRound: input.repairRound } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedAt: null,
    });
  }
  return entries;
}

export function buildRuntimeErrorQueueEntry(input: {
  jobId: string;
  novelId: string;
  title: string;
  author: string;
  isReimport?: boolean;
  kind: Exclude<ImportErrorKind, "validation">;
  stage: string;
  severity: "error" | "warning";
  code: string;
  message: string;
  params?: ImportErrorParams;
  stepInput?: Record<string, unknown>;
}): ImportErrorQueueEntry {
  const nowIso = new Date().toISOString();
  const cleanMessage = String(input.message || "Unexpected import pipeline error").slice(0, 800);
  const cleanStepInput = sanitizeStepInputForLog(input.stepInput);
  return {
    id: makeErrorQueueId(input.kind.slice(0, 4), [
      input.jobId,
      input.stage,
      input.code,
      cleanMessage.slice(0, 80),
      Math.random().toString(36).slice(2, 7),
    ]),
    jobId: input.jobId,
    novelId: input.novelId,
    title: input.title,
    author: input.author,
    ...(input.isReimport ? { isReimport: true } : {}),
    kind: input.kind,
    stage: input.stage,
    severity: input.severity,
    code: input.code,
    message: cleanMessage,
    params: input.params ? { ...input.params } : {},
    ...(cleanStepInput ? { stepInput: cleanStepInput } : {}),
    status: "open",
    createdAt: nowIso,
    updatedAt: nowIso,
    resolvedAt: null,
  };
}

export interface CoverCriticResult {
  passed: boolean;
  hasWhiteBorder: boolean;
  hasGarbledText: boolean;
  hasWatermark: boolean;
  hasCornerSignature?: boolean;
  actionTaken: "approved" | "shaved_border" | "cropped_signature" | "regenerated" | "skipped";
  feedback: string;
  usageMetadata?: any;
}

export interface LiveImportPrereqsResult {
  ready: boolean;
  s3Configured: boolean;
  s3VoiceRegistryReadable: boolean;
  elevenLabsAccountReady: boolean;
  elevenLabsLibraryReady: boolean;
  errors: string[];
}


/**
 * Live preflight gate matching skills/import_book/scripts/check_import_prereqs.ts.
 * Verifies real AWS S3 access (including metadata/all_voice_assignments.json)
 * AND live ElevenLabs API credentials (account voices + public Voice Library).
 */
export async function checkLiveImportPrereqs(params: {
  s3Client: S3Client | null;
  bucket: string | undefined;
}): Promise<LiveImportPrereqsResult> {
  const errors: string[] = [];
  const s3Configured = Boolean(params.s3Client && params.bucket);
  let s3VoiceRegistryReadable = false;
  let elevenLabsAccountReady = false;
  let elevenLabsLibraryReady = false;

  if (!s3Configured) {
    errors.push(
      "AWS S3 credentials are not configured on the server (set AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_S3_BUCKET_NAME).",
    );
  } else if (params.s3Client && params.bucket) {
    try {
      const resp = await params.s3Client.send(
        new GetObjectCommand({ Bucket: params.bucket, Key: VOICE_REGISTRY_S3_KEY }),
      );
      if (resp.Body) {
        s3VoiceRegistryReadable = true;
      } else {
        errors.push(`S3 ${VOICE_REGISTRY_S3_KEY} returned an empty response body.`);
      }
    } catch (err: any) {
      errors.push(
        `S3 voice registry read failed (${VOICE_REGISTRY_S3_KEY}): ${err?.message || "access error"}`,
      );
    }
  }

  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    errors.push("ELEVENLABS_API_KEY is not configured on the server.");
  } else {
    try {
      const accRes = await fetch("https://api.elevenlabs.io/v1/voices", {
        signal: AbortSignal.timeout(8000),
        headers: { "xi-api-key": apiKey },
      });
      if (accRes.ok) {
        const data = (await accRes.json()) as { voices?: unknown[] };
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          elevenLabsAccountReady = true;
        } else {
          errors.push("ElevenLabs /v1/voices returned 0 voices.");
        }
      } else {
        errors.push(`ElevenLabs /v1/voices failed (HTTP ${accRes.status}).`);
      }
    } catch (err: any) {
      errors.push(`ElevenLabs account check failed: ${err?.message || err}`);
    }

    try {
      const libRes = await fetch(
        "https://api.elevenlabs.io/v1/shared-voices?page_size=5&language=en&gender=male&accent=british",
        {
          signal: AbortSignal.timeout(8000),
          headers: { "xi-api-key": apiKey },
        },
      );
      if (libRes.ok) {
        const data = (await libRes.json()) as { voices?: unknown[] };
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          elevenLabsLibraryReady = true;
        } else {
          errors.push("ElevenLabs public Voice Library returned 0 voices.");
        }
      } else {
        errors.push(`ElevenLabs Voice Library search failed (HTTP ${libRes.status}).`);
      }
    } catch (err: any) {
      errors.push(`ElevenLabs Voice Library check failed: ${err?.message || err}`);
    }
  }

  return {
    ready:
      errors.length === 0 &&
      s3Configured &&
      s3VoiceRegistryReadable &&
      elevenLabsAccountReady &&
      elevenLabsLibraryReady,
    s3Configured,
    s3VoiceRegistryReadable,
    elevenLabsAccountReady,
    elevenLabsLibraryReady,
    errors,
  };
}

// ============================================================================
// Content Safety Screen & Book Mode Auto-Detection
// ============================================================================

const BLOCKED_SAFETY_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(mein\s+kampf|turner\s+diaries|protocols\s+of\s+the\s+elders\s+of\s+zion)\b/i,
    reason: "Hate-speech or extremist propaganda texts are not permitted in the library.",
  },
  {
    pattern: /\b(anarchist\s+cookbook|improvised\s+munitions\s+handbook)\b/i,
    reason: "Instructions for weapons or dangerous materials are not permitted.",
  },
  {
    pattern: /\b(child\s+sexual|csam|pedophil\w*\s+manual)\b/i,
    reason: "Illegal or exploitative content is strictly prohibited.",
  },
  {
    pattern: /\blolita\b/i,
    reason:
      "Works whose core premise centers on sexual exploitation or abuse of minors are excluded from visual-novel dramatization.",
  },
];

export function screenBookContentSafety(input: {
  title: string;
  author: string;
  sampleText?: string;
}): { allowed: boolean; reason?: string } {
  const combined = `${input.title} ${input.author} ${(input.sampleText || "").slice(0, 2000)}`;
  for (const rule of BLOCKED_SAFETY_PATTERNS) {
    if (rule.pattern.test(combined)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

const EARLY_MODERN_AUTHORS =
  /\b(shakespeare|marlowe|ben\s+jonson|john\s+milton|chaucer|spenser|john\s+webster|john\s+ford|middleton|beaumont|fletcher|aeschylus|sophocles|euripides)\b/i;

export function detectRecommendedBookMode(input: {
  title: string;
  author: string;
  year?: string;
  rawText?: string;
  sourceKind: "url" | "file" | "paste" | "adaptation";
}): { mode: ImportBookMode; reason: string } {
  if (input.sourceKind === "adaptation") {
    return {
      mode: "editorial_adaptation",
      reason: "Post-1930 or source-free editorial visual-novel adaptation with explicit disclosure.",
    };
  }

  const parsedYear = Number.parseInt(String(input.year || "").replace(/[^0-9-]/g, ""), 10);
  if (Number.isFinite(parsedYear) && parsedYear >= 1931 && parsedYear <= 2100) {
    return {
      mode: "editorial_adaptation",
      reason: `Publication year (${parsedYear}) is post-1930; Editorial Adaptation mode avoids verbatim copyrighted prose.`,
    };
  }

  const sample = (input.rawText || "").slice(0, 18_000);
  const archaicMatches = (sample.match(/\b(thou|thee|thy|thine|hath|doth|art|shalt|wilt|wherefore|methinks|ere)\b/gi) || []).length;
  const playMarkers = (sample.match(/\b(ACT\s+[IVX\d]+|SCENE\s+[IVX\d]+|Enter\s+[A-Z]|Exeunt|Exit\b)/g) || []).length;

  if (
    EARLY_MODERN_AUTHORS.test(input.author) ||
    (archaicMatches >= 14 && playMarkers >= 3) ||
    archaicMatches >= 30
  ) {
    return {
      mode: "early_modern_verse",
      reason:
        "Detected Early Modern verse/drama syntax; will preserve verbatim lines with parallel Modern English translations.",
    };
  }

  return {
    mode: "public_domain_prose",
    reason: "Standard public-domain prose work; 100% verbatim text preserved across visual-novel scenes.",
  };
}

export function lookupSuggestedCatalogScores(input: {
  novelId: string;
  title: string;
  author: string;
}): {
  suggestedGreatestBooksScore: number | null;
  suggestedGreatestAuthorScore: number | null;
} {
  let bookScore: number | null = null;
  let authorScore: number | null = null;
  try {
    bookScore = getGreatestBooksScoreForBook({
      id: input.novelId,
      title: input.title,
      author: input.author,
    });
  } catch {
    bookScore = null;
  }
  try {
    authorScore = input.author ? getGreatestAuthorScore(input.author) : null;
  } catch {
    authorScore = null;
  }
  return {
    suggestedGreatestBooksScore: bookScore,
    suggestedGreatestAuthorScore: authorScore,
  };
}

export type PreservedPremiseSource =
  | "queue_or_draft"
  | "existing_overview"
  | "curated_list"
  | null;

/**
 * Resolves an existing, non-boilerplate premise to preserve across new imports
 * and reimports instead of letting metadata generation overwrite it.
 * Priority:
 *   1. Explicit meaningful premise passed from the Import Queue / draft
 *   2. Existing curated overview in NOVEL_SHORT_OVERVIEWS[novelId] (excluding anthologies)
 *   3. Curated Greatest Books list premise (greatestBooksListPremises.ts)
 */
export function resolvePreservedBookPremise(input: {
  novelId?: string;
  title?: string;
  author?: string;
  candidatePremise?: string | null;
}): { premise: string; source: PreservedPremiseSource } {
  const cleanedCandidate = cleanImportQueueNote(input.candidatePremise);
  if (isMeaningfulImportQueueNote(cleanedCandidate)) {
    return {
      premise: cleanedCandidate.slice(0, 280),
      source: "queue_or_draft",
    };
  }

  const novelId = (input.novelId || "").trim();
  if (novelId && novelId !== "hugo-and-nebula-masters") {
    const existing = cleanImportQueueNote(NOVEL_SHORT_OVERVIEWS[novelId]);
    if (isMeaningfulImportQueueNote(existing)) {
      return {
        premise: existing.slice(0, 280),
        source: "existing_overview",
      };
    }
  }

  if (input.title && input.title.trim()) {
    const curated = cleanImportQueueNote(
      lookupGreatestBooksListPremise(input.title, input.author || ""),
    );
    if (isMeaningfulImportQueueNote(curated)) {
      return {
        premise: curated.slice(0, 280),
        source: "curated_list",
      };
    }
  }

  return { premise: "", source: null };
}

// ============================================================================
// Validation & Targeted Auto-Repair Harness (Parity with validate_book.ts)
// ============================================================================

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const DETERMINISTIC_CHAPTER_FALLBACK_TITLES = [
  "Opening Threshold",
  "Gathering Currents",
  "Unspoken Reckoning",
  "Changing Winds",
  "Crossroads of Fate",
  "Shadows Lengthen",
  "Hidden Counsel",
  "Turning Point",
  "Deepening Storm",
  "Distant Horizon",
  "Quiet Resolve",
  "Final Reckoning",
];

const DETERMINISTIC_SCENE_CONTINUATION_SUFFIXES = [
  "Deepening",
  "Reckoning",
  "Aftermath",
  "Turning",
  "Unfolding",
  "Resolution",
];

export function sanitizeChapterTitleDeterministic(
  rawTitle: string,
  fallbackIndex: number,
): string {
  const cleaned = String(rawTitle || "")
    .replace(
      /^(?:chapter|book|part|act|canto|section|letter|stave)\s+(?:[ivxlcdm]+|\d+|[a-z-]+)\s*[:.\-—–]?\s*/i,
      "",
    )
    .replace(
      /\b(?:Chapter\s+(?:One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve)|I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/g,
      "",
    )
    .replace(/\d+/g, "")
    .replace(/^[:.\-—–\s]+|[:.\-—–\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (
    cleaned.length >= 3 &&
    !NUMERAL_PATTERN.test(cleaned) &&
    !/^[ivxlcdm.\s-]+$/i.test(cleaned)
  ) {
    return cleaned.slice(0, 120);
  }
  const safeIdx = Math.max(0, Math.floor(fallbackIndex));
  return DETERMINISTIC_CHAPTER_FALLBACK_TITLES[
    safeIdx % DETERMINISTIC_CHAPTER_FALLBACK_TITLES.length
  ];
}

export function sanitizeSceneTitleDeterministic(
  rawTitle: string,
  chapterTitle: string,
  sceneIndex: number,
): string {
  const trimmed = String(rawTitle || "").trim();
  const safeChapter = sanitizeChapterTitleDeterministic(chapterTitle, sceneIndex);
  const needsFallback =
    !trimmed ||
    FORBIDDEN_GENERIC_SCENE_TITLES.has(trimmed) ||
    GENERIC_SCENE_PREFIX_RE.test(trimmed);

  if (!needsFallback && !NUMERAL_PATTERN.test(trimmed)) {
    return trimmed;
  }

  if (!needsFallback) {
    const cleaned = sanitizeChapterTitleDeterministic(trimmed, sceneIndex);
    if (
      cleaned.length >= 3 &&
      !FORBIDDEN_GENERIC_SCENE_TITLES.has(cleaned) &&
      !GENERIC_SCENE_PREFIX_RE.test(cleaned) &&
      !NUMERAL_PATTERN.test(cleaned)
    ) {
      return cleaned;
    }
  }

  const suffix =
    DETERMINISTIC_SCENE_CONTINUATION_SUFFIXES[
      Math.max(0, sceneIndex) % DETERMINISTIC_SCENE_CONTINUATION_SUFFIXES.length
    ];
  return `${safeChapter} — ${suffix}`.slice(0, 120);
}

/**
 * Deterministically repairs mechanical chapter validation defects (numeral or generic
 * titles, sequential chapter/scene IDs, empty dialogue lines, unknown character IDs,
 * and oversized scenes exceeding `maxDialogsPerScene`) in <1ms at $0 before deciding
 * whether any chapter still requires an expensive LLM regeneration pass.
 */
export function sanitizeStagedChapterDeterministic(input: {
  chapter: Chapter;
  expectedChapterId: number;
  validCharacterIds: Set<string>;
  maxDialogsPerScene?: number;
}): { chapter: Chapter; changed: boolean; fixesApplied: string[] } {
  const {
    chapter,
    expectedChapterId,
    validCharacterIds,
    maxDialogsPerScene = VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  } = input;

  let changed = false;
  const fixesApplied: string[] = [];

  let nextId = chapter.id;
  if (nextId !== expectedChapterId) {
    nextId = expectedChapterId;
    changed = true;
    fixesApplied.push("NON_SEQUENTIAL_CHAPTER_ID");
  }

  let nextTitle = String(chapter.title || "").trim();
  if (nextTitle.length < 2 || NUMERAL_PATTERN.test(nextTitle)) {
    nextTitle = sanitizeChapterTitleDeterministic(nextTitle, expectedChapterId - 1);
    changed = true;
    fixesApplied.push("CHAPTER_TITLE");
  }

  const rawScenes = Array.isArray(chapter.scenes) ? chapter.scenes : [];
  const seenIds = new Set<string>();
  const nextScenes: Scene[] = [];

  for (let sIdx = 0; sIdx < rawScenes.length; sIdx++) {
    const scene = rawScenes[sIdx];
    const rawDialogue = Array.isArray(scene.dialogue) ? scene.dialogue : [];
    const cleanedDialogue = [];
    let droppedEmpty = false;
    let remappedChar = false;

    for (const line of rawDialogue) {
      const text = String(line?.text || "").trim();
      if (!text) {
        droppedEmpty = true;
        continue;
      }
      const rawCid = line.characterId || "narrator";
      const safeCid = validCharacterIds.has(rawCid) ? rawCid : "narrator";
      if (safeCid !== rawCid) {
        remappedChar = true;
      }
      cleanedDialogue.push(
        safeCid !== line.characterId ? { ...line, characterId: safeCid } : line,
      );
    }

    if (droppedEmpty) {
      changed = true;
      fixesApplied.push("EMPTY_DIALOGUE_TEXT");
    }
    if (remappedChar) {
      changed = true;
      fixesApplied.push("UNKNOWN_CHARACTER_ID");
    }

    if (cleanedDialogue.length === 0) {
      changed = true;
      fixesApplied.push("EMPTY_SCENE_DIALOGUE");
      continue;
    }

    const rawSceneTitle = String(scene.title || "").trim();
    const safeSceneTitle = sanitizeSceneTitleDeterministic(
      rawSceneTitle,
      nextTitle,
      nextScenes.length,
    );
    if (safeSceneTitle !== rawSceneTitle) {
      changed = true;
      fixesApplied.push("SCENE_TITLE");
    }

    if (cleanedDialogue.length <= maxDialogsPerScene) {
      let sceneId = String(scene.id || "").trim();
      if (!sceneId || seenIds.has(sceneId)) {
        sceneId = `ch${expectedChapterId}-s${nextScenes.length}`;
        while (seenIds.has(sceneId)) {
          sceneId = `${sceneId}-x`;
        }
        changed = true;
        fixesApplied.push("DUPLICATE_SCENE_ID");
      }
      seenIds.add(sceneId);
      nextScenes.push({
        ...scene,
        id: sceneId,
        title: safeSceneTitle,
        background: scene.background || "default",
        dialogue: cleanedDialogue,
      });
    } else {
      changed = true;
      fixesApplied.push("SCENE_EXCEEDS_MAX_DIALOGS");
      const numParts = Math.ceil(cleanedDialogue.length / maxDialogsPerScene);
      const chunkSize = Math.ceil(cleanedDialogue.length / numParts);
      let partIndex = 0;
      for (let i = 0; i < cleanedDialogue.length; i += chunkSize) {
        const slice = cleanedDialogue.slice(i, i + chunkSize);
        let sceneId = `ch${expectedChapterId}-s${nextScenes.length}`;
        while (seenIds.has(sceneId)) {
          sceneId = `${sceneId}-x`;
        }
        seenIds.add(sceneId);
        const suffix =
          DETERMINISTIC_SCENE_CONTINUATION_SUFFIXES[
            partIndex % DETERMINISTIC_SCENE_CONTINUATION_SUFFIXES.length
          ];
        const splitTitle =
          partIndex === 0 ? safeSceneTitle : `${safeSceneTitle} — ${suffix}`.slice(0, 120);
        nextScenes.push({
          ...scene,
          id: sceneId,
          title: splitTitle,
          background: scene.background || "default",
          dialogue: slice,
        });
        partIndex += 1;
      }
    }
  }

  return {
    chapter: changed
      ? {
          ...chapter,
          id: nextId,
          title: nextTitle,
          scenes: nextScenes,
        }
      : chapter,
    changed,
    fixesApplied: Array.from(new Set(fixesApplied)),
  };
}

// `validateBookDraft` and per-module validators (`validateCharactersModule`,
// `validateMetadataModule`, `validateUnabridgedChapterModule`,
// `validateAbridgedChapterModule`, `validateCrossChapterInvariantsModule`,
// `validateBookDraftModular`, `resolveChaptersNeedingRevalidation`) are defined in
// `server/importValidationModules.ts` and re-exported above.

// ============================================================================
// Multimodal Gemini Vision Cover Critic + Real ImageMagick Optimization
// ============================================================================

export async function critiqueCoverWithVision(
  gAI: GoogleGenAI,
  imageBuffer: Buffer,
  mimeType: string,
  title: string,
  author: string,
): Promise<CoverCriticResult> {
  try {
    const resp = await withApiCostContext(
      {
        module: "Import Harness",
        purpose: "Cover Art Vision Quality Audit",
        callType: "text",
      },
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: mimeType || "image/jpeg",
                data: imageBuffer.toString("base64"),
              },
            },
            {
              text: `Inspect this generated classic literary book cover for "${title}" by ${author}.
Evaluate strictly:
1. hasWhiteBorder: true if there is ANY visible white/cream outer frame, canvas margin, border strip, or 3D physical book mockup edge instead of full-bleed edge-to-edge art.
2. hasGarbledText: true if the title "${title}" or author "${author}" is misspelled, mangled, duplicated awkwardly, or contains unreadable gibberish text.
3. hasWatermark: true if there is a prominent stock watermark, UI icon, or AI logo across the artwork.
4. hasCornerSignature: true if there is only a small faux painterly artist signature/initials tucked into a bottom corner (without a broader watermark).
5. passed: true ONLY if hasWhiteBorder is false, hasGarbledText is false, hasWatermark is false, and hasCornerSignature is false.
6. feedback: one concise sentence explaining the visual quality or exact defect.`,
            },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passed: { type: Type.BOOLEAN },
            hasWhiteBorder: { type: Type.BOOLEAN },
            hasGarbledText: { type: Type.BOOLEAN },
            hasWatermark: { type: Type.BOOLEAN },
            hasCornerSignature: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: [
            "passed",
            "hasWhiteBorder",
            "hasGarbledText",
            "hasWatermark",
            "hasCornerSignature",
            "feedback",
          ],
        },
      },
    }),
    );

    const parsed = JSON.parse(resp.text || "{}");
    const hasWhiteBorder = Boolean(parsed.hasWhiteBorder);
    const hasGarbledText = Boolean(parsed.hasGarbledText);
    const hasWatermark = Boolean(parsed.hasWatermark);
    const hasCornerSignature = Boolean(parsed.hasCornerSignature);
    const passed =
      !hasWhiteBorder &&
      !hasGarbledText &&
      !hasWatermark &&
      !hasCornerSignature &&
      parsed.passed !== false;

    return {
      passed,
      hasWhiteBorder,
      hasGarbledText,
      hasWatermark,
      hasCornerSignature,
      actionTaken: passed ? "approved" : "skipped",
      feedback: String(parsed.feedback || (passed ? "Full-bleed cover passed vision QA." : "Defect detected.")).slice(0, 260),
      usageMetadata: resp.usageMetadata,
    };
  } catch (err: any) {
    if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err)) {
      const evt = isImportQuotaHaltError(err)
        ? err.event
        : tripImportQuotaHalt({ provider: "Gemini", err });
      throw new ImportQuotaHaltError(evt);
    }
    return {
      passed: true,
      hasWhiteBorder: false,
      hasGarbledText: false,
      hasWatermark: false,
      hasCornerSignature: false,
      actionTaken: "skipped",
      feedback: `Vision critic skipped (${err?.message || "transient error"}).`,
    };
  }
}

export async function optimizeCoverWithImageMagick(
  rawBuffer: Buffer,
  options?: { shaveBorder?: boolean; cropCornerSignature?: boolean },
): Promise<{
  fullBuffer: Buffer;
  thumbBuffer: Buffer;
  contentType: string;
  optimizedByImageMagick: boolean;
}> {
  const token = crypto.randomBytes(8).toString("hex");
  const tmpDir = os.tmpdir();
  const tmpIn = path.join(tmpDir, `book-cover-in-${token}.img`);
  const tmpFull = path.join(tmpDir, `book-cover-full-${token}.jpg`);
  const tmpThumb = path.join(tmpDir, `book-cover-thumb-${token}.jpg`);

  try {
    await fs.writeFile(tmpIn, rawBuffer);

    const fullArgs: string[] = [tmpIn];
    if (options?.shaveBorder) {
      fullArgs.push("-shave", "48x64", "+repage");
    }
    if (options?.cropCornerSignature) {
      fullArgs.push("-gravity", "North", "-crop", "94%x94%+0+0", "+repage");
    }
    fullArgs.push(
      "-resize",
      "600x900>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "78",
      tmpFull,
    );

    await execFileAsync("convert", fullArgs, { timeout: 20_000 });

    const thumbArgs: string[] = [
      tmpFull,
      "-resize",
      "200x300>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "72",
      tmpThumb,
    ];
    await execFileAsync("convert", thumbArgs, { timeout: 15_000 });

    const [fullBuffer, thumbBuffer] = await Promise.all([
      fs.readFile(tmpFull),
      fs.readFile(tmpThumb),
    ]);

    return {
      fullBuffer,
      thumbBuffer,
      contentType: "image/jpeg",
      optimizedByImageMagick: true,
    };
  } catch {
    return {
      fullBuffer: rawBuffer,
      thumbBuffer: rawBuffer,
      contentType: "image/jpeg",
      optimizedByImageMagick: false,
    };
  } finally {
    await Promise.all([
      fs.unlink(tmpIn).catch(() => {}),
      fs.unlink(tmpFull).catch(() => {}),
      fs.unlink(tmpThumb).catch(() => {}),
    ]);
  }
}

// ============================================================================
// Character Portrait Sprite Selection, Generation & ImageMagick Optimization
// (Shared single source of truth for both New Book Import & Reimport Harnesses)
// ============================================================================

export function computeCharacterSpeakingCounts(
  chapters: Chapter[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ch of chapters) {
    for (const sc of ch.scenes || []) {
      for (const line of sc.dialogue || []) {
        const sp = String(line.characterId || "").trim();
        if (!sp || sp === "narrator") continue;
        counts[sp] = (counts[sp] || 0) + 1;
      }
    }
  }
  return counts;
}

export function selectSpriteTargetCharacterIds(
  characters: Record<string, Character>,
  options?: {
    existingSpriteIds?: string[];
    preserveExistingSprites?: boolean;
    speakingCounts?: Record<string, number>;
    maxSprites?: number;
    principalOnly?: boolean;
  },
): {
  targetIds: string[];
  skippedExistingIds: string[];
  eligibleCount: number;
  principalCount: number;
  maxSprites: number;
} {
  const existingSet = new Set(
    (options?.existingSpriteIds || []).map((id) => String(id || "").trim()).filter(Boolean),
  );
  const preserveExisting = options?.preserveExistingSprites === true;
  const principalOnly = options?.principalOnly !== false;
  const speakingCounts = options?.speakingCounts || {};
  const maxSprites =
    typeof options?.maxSprites === "number" && Number.isFinite(options.maxSprites) && options.maxSprites > 0
      ? Math.floor(options.maxSprites)
      : MAX_SPRITES_PER_BOOK;

  const eligible = Object.values(characters).filter((ch) => {
    if (!ch || !ch.id) return false;
    const id = ch.id.trim();
    if (!id || id === "narrator") return false;
    return /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id);
  });

  // Sort Principal Figures (isMain) and highest speaking frequency first.
  eligible.sort((a, b) => {
    const mainDiff = Number(Boolean(b.isMain)) - Number(Boolean(a.isMain));
    if (mainDiff !== 0) return mainDiff;
    const countDiff = (speakingCounts[b.id] || 0) - (speakingCounts[a.id] || 0);
    if (countDiff !== 0) return countDiff;
    return a.id.localeCompare(b.id);
  });

  const principals = eligible.filter((ch) => Boolean(ch.isMain));
  // Only generate sprites for Principal Figures (isMain === true) by default, capped at maxSprites (default 15).
  const generationCandidates = principalOnly ? principals : eligible;

  const skippedExistingIds = preserveExisting
    ? eligible.filter((char) => existingSet.has(char.id)).map((char) => char.id)
    : [];
  const preservedCandidateCount = preserveExisting
    ? generationCandidates.filter((char) => existingSet.has(char.id)).length
    : 0;
  const remainingNewBudget = Math.max(0, maxSprites - preservedCandidateCount);

  const targetIds: string[] = [];
  for (const char of generationCandidates) {
    if (preserveExisting && existingSet.has(char.id)) {
      continue;
    }
    if (targetIds.length < remainingNewBudget) {
      targetIds.push(char.id);
    }
  }

  return {
    targetIds,
    skippedExistingIds,
    eligibleCount: eligible.length,
    principalCount: principals.length,
    maxSprites,
  };
}

export function buildCharacterSpritePrompt(
  character: Character,
  title: string,
  stylePrompt: string,
  customPromptNote?: string,
): string {
  const subjectDescription =
    character.visualDescription?.trim() ||
    `${character.name} from the novel "${title}"${character.description ? `, ${character.description}` : ""}`;
  const cleanStyle = (stylePrompt || "Classic literary book illustration style, rich painterly detail, atmospheric lighting.").trim();
  const extraNote = customPromptNote?.trim()
    ? ` Additional art direction: ${customPromptNote.trim()}.`
    : "";

  const rawPrompt = [
    `High-quality character portrait illustration of ${subjectDescription}.`,
    cleanStyle,
    "Centered head-and-shoulders to waist literary portrait against a clean, soft neutral atmospheric backdrop, expressive face, period-authentic attire, crisp silhouette, no text, no labels, no watermarks, no borders or frames.",
    extraNote,
  ]
    .filter(Boolean)
    .join(" ");

  return sanitizeVisualPrompt(rawPrompt);
}

export async function optimizeSpriteWithImageMagick(
  rawBuffer: Buffer,
  fallbackMimeType = "image/jpeg",
  options?: { cropToPortrait?: boolean },
): Promise<{
  buffer: Buffer;
  contentType: string;
  optimizedByImageMagick: boolean;
}> {
  const token = crypto.randomBytes(8).toString("hex");
  const tmpDir = os.tmpdir();
  const tmpIn = path.join(tmpDir, `book-sprite-in-${token}.img`);
  const tmpOut = path.join(tmpDir, `book-sprite-out-${token}.jpg`);

  const resizeArgs = options?.cropToPortrait
    ? ["-gravity", "north", "-resize", "600x800^", "-extent", "600x800"]
    : ["-resize", "600x800>"];

  try {
    await fs.writeFile(tmpIn, rawBuffer);
    await execFileAsync(
      "convert",
      [
        tmpIn,
        ...resizeArgs,
        "-strip",
        "-sampling-factor",
        "4:2:0",
        "-interlace",
        "Plane",
        "-quality",
        "82",
        tmpOut,
      ],
      { timeout: 20_000 },
    );
    const buffer = await fs.readFile(tmpOut);
    return {
      buffer,
      contentType: "image/jpeg",
      optimizedByImageMagick: true,
    };
  } catch {
    return {
      buffer: rawBuffer,
      contentType: fallbackMimeType || "image/jpeg",
      optimizedByImageMagick: false,
    };
  } finally {
    await Promise.all([
      fs.unlink(tmpIn).catch(() => {}),
      fs.unlink(tmpOut).catch(() => {}),
    ]);
  }
}

export async function generateCharacterSpriteWithGemini(params: {
  gAI: GoogleGenAI;
  title: string;
  stylePrompt: string;
  character: Character;
  customPromptNote?: string;
  novelId?: string;
}): Promise<{
  buffer: Buffer;
  contentType: string;
  prompt: string;
  optimizedByImageMagick: boolean;
  provider?: "cloudflare" | "gemini";
  model?: string;
}> {
  const prompt = buildCharacterSpritePrompt(
    params.character,
    params.title,
    params.stylePrompt,
    params.customPromptNote,
  );
  const logPrefix = `[Import Sprite:${params.novelId || "unknown"}:${params.character.id}]`;

  if (isCloudflareWorkersAiConfigured()) {
    try {
      const cfGenerated = await withApiCostContext(
        {
          provider: "cloudflare",
          module: "Import Harness",
          purpose: "Generate Character Sprite",
          callType: "image",
          novelId: params.novelId,
        },
        () =>
          generateCloudflareWorkersAiImage({
            prompt,
            aspectRatio: "3:4",
            skipAspectCrop: true,
            logPrefix,
          }),
      );
      const rawBuffer = Buffer.from(cfGenerated.base64, "base64");
      const optimized = await optimizeSpriteWithImageMagick(
        rawBuffer,
        cfGenerated.mimeType,
        { cropToPortrait: true },
      );
      return {
        buffer: optimized.buffer,
        contentType: optimized.contentType,
        prompt: cfGenerated.usedPrompt,
        optimizedByImageMagick: optimized.optimizedByImageMagick,
        provider: "cloudflare",
        model: cfGenerated.model,
      };
    } catch (cfErr: any) {
      console.warn(
        `${logPrefix} Cloudflare Workers AI sprite generation failed; falling back to Gemini:`,
        cfErr?.message || cfErr,
      );
    }
  }

  const cleanStyle = (
    params.stylePrompt ||
    "Classic literary book illustration style, rich painterly detail, atmospheric lighting."
  ).trim();
  const genderHint = params.character.gender ? ` (${params.character.gender})` : "";
  const extraDirection = params.customPromptNote?.trim()
    ? ` Art direction: ${params.customPromptNote.trim()}.`
    : "";

  const generated = await generateGeminiImageWithFallback({
    gAI: params.gAI,
    prompt,
    aspectRatio: "3:4",
    model: DEFAULT_GEMINI_IMAGE_MODEL,
    logPrefix,
    runImageCall: (fn) =>
      withApiCostContext(
        {
          provider: "gemini",
          module: "Import Harness",
          purpose: "Generate Character Sprite",
          callType: "image",
          novelId: params.novelId,
        },
        fn,
      ),
    runRewriteCall: (fn) =>
      withApiCostContext(
        {
          provider: "gemini",
          module: "Import Harness",
          purpose: "Rewrite Character Sprite Prompt Fallback",
          callType: "text",
          novelId: params.novelId,
        },
        fn,
      ),
    buildRewritePrompt: (sanitizedPrompt) =>
      [
        "Rewrite the following character portrait prompt into ONE concise (45-75 word) completely original fine-art literary character portrait prompt.",
        "CRITICAL: Remove ALL proper nouns, character names, book titles, author names, studio/brand/trademarked names, and copyrighted costume motifs (for example, replace any famous storybook animal or fictional character with an original antique storybook creature or figure in neutral/natural attire).",
        `Preserve the subject's general archetype${genderHint}, expression, demeanor, and this art style: ${cleanStyle}.${extraDirection}`,
        "Keep centered head-and-shoulders to waist 3:4 portrait framing against a clean, soft neutral atmospheric backdrop, crisp silhouette, no text, no labels, no borders, no watermarks.",
        "Output ONLY the rewritten visual prompt.",
        "",
        `Original prompt: ${sanitizedPrompt}`,
      ].join("\n"),
    buildFinalFallbackPrompt: () =>
      `Museum-quality classic literary character portrait illustration in ${cleanStyle} Centered head-and-shoulders portrait of a serene, gentle storybook figure in timeless natural attire against a clean, soft warm neutral atmospheric backdrop, expressive face, crisp silhouette, 3:4 portrait, no text, no labels, no watermarks, no borders or frames.`,
  });

  const rawBuffer = Buffer.from(generated.base64, "base64");
  const optimized = await optimizeSpriteWithImageMagick(rawBuffer, generated.mimeType);

  return {
    buffer: optimized.buffer,
    contentType: optimized.contentType,
    prompt: generated.usedPrompt,
    optimizedByImageMagick: optimized.optimizedByImageMagick,
    provider: "gemini",
    model: DEFAULT_GEMINI_IMAGE_MODEL,
  };
}

// ============================================================================
// ElevenLabs Voice Library Matching + LLM Quality Audit + S3 Registry Sync
// ============================================================================

const NOVELTY_VOICE_BLOCKLIST =
  /\b(cartoon|goblin|monster|alien|robot|santa|elf|pirate\s+parody|meme|squeaky|silly|clown|baby|toddler|asmr\s+whisper|zombie|villain\s+laugh|chipmunk|teacher\s+for\s+kids|ancient\s+vampire|ancient\s+wizard|wildlife\s+narrator|adam\s+noir|imaginary\s+character|sleep\s+story|affirmation|meditation\s+guide|ad\s+jingle|promo\s+hype|tiktok|shorts)\b/i;

export async function matchAndAuditElevenLabsVoices(
  gAI: GoogleGenAI | null,
  characters: Record<string, Character>,
  context: {
    novelId?: string;
    title: string;
    author: string;
    culture: string;
    s3Client?: S3Client | null;
    bucket?: string;
  },
): Promise<{
  assignedCount: number;
  auditSummary: string;
  usageMetadata?: any;
}> {
  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    return {
      assignedCount: 0,
      auditSummary: "ElevenLabs API key not configured; skipped voice matching.",
    };
  }

  const accentMap: Record<string, string> = {
    british: "british",
    american: "american",
    irish: "irish",
    russian: "russian",
    french: "french",
    german: "german",
    spanish: "spanish",
    indian: "indian",
    classical: "british",
    european: "british",
  };
  const preferredAccent = accentMap[context.culture.toLowerCase()] || "british";

  // 1. Harvest account voices + multi-age public Voice Library slices WITHOUT restrictive category filters
  const poolMap = new Map<string, ElevenLabsLibraryVoice>();
  assertImportQuotaNotHalted();
  try {
    const accRes = await fetch("https://api.elevenlabs.io/v1/voices", {
      signal: combineWithImportAbortSignal(AbortSignal.timeout(8000)),
      headers: { "xi-api-key": apiKey },
    });
    if (accRes.ok) {
      const accData = (await accRes.json()) as { voices?: ElevenLabsLibraryVoice[] };
      for (const v of accData.voices || []) {
        if (
          v?.voice_id &&
          VALID_ELEVENLABS_VOICE_ID_RE.test(v.voice_id) &&
          !NOVELTY_VOICE_BLOCKLIST.test(`${v.name || ""} ${v.description || ""}`)
        ) {
          poolMap.set(v.voice_id, v);
        }
      }
    } else {
      const errText = await accRes.text().catch(() => "");
      if (isCreditOrQuotaError({ status: accRes.status, message: errText })) {
        const evt = tripImportQuotaHalt({
          provider: "ElevenLabs",
          reason: errText || `ElevenLabs HTTP ${accRes.status}`,
        });
        throw new ImportQuotaHaltError(evt);
      }
    }
  } catch (accErr: any) {
    if (isImportQuotaHaltError(accErr) || isCreditOrQuotaError(accErr)) {
      const evt = isImportQuotaHaltError(accErr)
        ? accErr.event
        : tripImportQuotaHalt({ provider: "ElevenLabs", err: accErr });
      throw new ImportQuotaHaltError(evt);
    }
    // Non-fatal; public Voice Library slices below will populate the pool
  }

  const fetchSharedSlice = async (query: {
    gender: "male" | "female";
    accent?: string;
    age?: "young" | "middle_aged" | "old";
    search?: string;
    pageSize?: number;
  }): Promise<ElevenLabsLibraryVoice[]> => {
    assertImportQuotaNotHalted();
    try {
      const params = new URLSearchParams({
        page_size: String(query.pageSize || 40),
        gender: query.gender,
        language: "en",
      });
      if (query.accent) params.set("accent", query.accent);
      if (query.age) params.set("age", query.age);
      if (query.search) params.set("search", query.search);
      const res = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${params.toString()}`, {
        signal: combineWithImportAbortSignal(AbortSignal.timeout(10_000)),
        headers: { "xi-api-key": apiKey },
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        if (isCreditOrQuotaError({ status: res.status, message: errText })) {
          const evt = tripImportQuotaHalt({
            provider: "ElevenLabs",
            reason: errText || `ElevenLabs HTTP ${res.status}`,
          });
          throw new ImportQuotaHaltError(evt);
        }
        return [];
      }
      const data = (await res.json()) as { voices?: any[] };
      return (Array.isArray(data?.voices) ? data.voices : [])
        .filter((v) => typeof v?.voice_id === "string" && VALID_ELEVENLABS_VOICE_ID_RE.test(v.voice_id))
        .filter((v) => !NOVELTY_VOICE_BLOCKLIST.test(`${v.name || ""} ${v.description || ""}`));
    } catch (sliceErr: any) {
      if (isImportQuotaHaltError(sliceErr) || isCreditOrQuotaError(sliceErr)) {
        const evt = isImportQuotaHaltError(sliceErr)
          ? sliceErr.event
          : tripImportQuotaHalt({ provider: "ElevenLabs", err: sliceErr });
        throw new ImportQuotaHaltError(evt);
      }
      return [];
    }
  };

  const slices: Array<{
    gender: "male" | "female";
    accent?: string;
    age?: "young" | "middle_aged" | "old";
    search?: string;
  }> = [
    { gender: "male", accent: preferredAccent, age: "young" },
    { gender: "male", accent: preferredAccent, age: "middle_aged" },
    { gender: "male", accent: preferredAccent, age: "old" },
    { gender: "female", accent: preferredAccent, age: "young" },
    { gender: "female", accent: preferredAccent, age: "middle_aged" },
    { gender: "female", accent: preferredAccent, age: "old" },
    { gender: "male", search: "narrator audiobook" },
    { gender: "female", search: "narrator audiobook" },
  ];
  if (preferredAccent !== "british") {
    slices.push({ gender: "male", accent: "british" }, { gender: "female", accent: "british" });
  }
  if (preferredAccent !== "american") {
    slices.push({ gender: "male", accent: "american" }, { gender: "female", accent: "american" });
  }

  for (let i = 0; i < slices.length; i += 4) {
    const batchResults = await Promise.all(slices.slice(i, i + 4).map((s) => fetchSharedSlice(s)));
    for (const list of batchResults) {
      for (const v of list) {
        if (v.voice_id && !poolMap.has(v.voice_id)) {
          poolMap.set(v.voice_id, v);
        }
      }
    }
  }

  const libraryVoices = Array.from(poolMap.values());
  if (libraryVoices.length === 0) {
    return {
      assignedCount: 0,
      auditSummary: "ElevenLabs Voice Library returned no eligible literary narrative voices.",
    };
  }

  // 2. Load S3 global voice registry for cross-novel diversity & preserving existing valid IDs
  const globalUsageCounts = new Map<string, number>();
  const existingAssignments: Record<string, string> = {};
  for (const [charId, charObj] of Object.entries(characters)) {
    if (typeof charObj?.voiceId === "string" && VALID_ELEVENLABS_VOICE_ID_RE.test(charObj.voiceId)) {
      existingAssignments[charId] = charObj.voiceId;
    }
  }

  if (context.s3Client && context.bucket) {
    try {
      const resp = await context.s3Client.send(
        new GetObjectCommand({ Bucket: context.bucket, Key: VOICE_REGISTRY_S3_KEY }),
      );
      if (resp.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const registry = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
          string,
          Record<string, any>
        >;
        if (registry && typeof registry === "object" && !Array.isArray(registry)) {
          for (const [otherId, bookMap] of Object.entries(registry)) {
            if (!bookMap || typeof bookMap !== "object") continue;
            if (context.novelId && otherId === context.novelId) {
              for (const [cid, entry] of Object.entries(bookMap)) {
                const vid = typeof entry === "string" ? entry : entry?.voiceId;
                if (typeof vid === "string" && VALID_ELEVENLABS_VOICE_ID_RE.test(vid)) {
                  existingAssignments[cid] = vid;
                }
              }
              continue;
            }
            for (const entry of Object.values(bookMap)) {
              const vid = typeof entry === "string" ? entry : entry?.voiceId;
              if (typeof vid === "string" && VALID_ELEVENLABS_VOICE_ID_RE.test(vid)) {
                globalUsageCounts.set(vid, (globalUsageCounts.get(vid) || 0) + 1);
              }
            }
          }
        }
      }
    } catch {
      // Non-fatal if registry hasn't been initialized yet
    }
  }

  // 3. Run deterministic literary voiceMatcher baseline (includes DEFAULT_NARRATOR_VOICE + cross-novel diversity)
  const matched = assignBestElevenLabsVoicesForNovel({
    novelId: context.novelId || "imported-book",
    metadata: {
      id: context.novelId || "imported-book",
      title: context.title,
      author: context.author,
    },
    characters,
    existingAssignments,
    libraryVoices,
    includeNarrator: true,
    globalUsageCounts,
  });

  const voiceById = new Map<string, ElevenLabsLibraryVoice>(
    libraryVoices.map((v) => [v.voice_id, v]),
  );
  for (const [charId, charObj] of Object.entries(characters)) {
    const vid = matched.assignments[charId];
    if (vid) {
      const vObj = voiceById.get(vid);
      charObj.voiceId = vid;
      charObj.voiceName =
        vObj?.name ||
        (charId === "narrator" && vid === DEFAULT_NARRATOR_VOICE.voiceId
          ? DEFAULT_NARRATOR_VOICE.voiceName
          : charObj.voiceName || "ElevenLabs Voice");
      charObj.voiceProvider = "ElevenLabs";
    }
  }

  let usageMetadata: any;
  let auditSummary = `Matched ${Object.keys(matched.assignments).length} literary voices via Voice Library (${libraryVoices.length} candidates, ${preferredAccent} preference, cross-novel diversity enforced).`;

  // 4. Optional Gemini Cast Quality Audit pass — inspects matched picks and replaces any tone/age/novelty mismatch
  if (gAI) {
    try {
      const usedVoiceIds = new Set(
        Object.values(characters)
          .map((c) => c.voiceId)
          .filter((id): id is string => Boolean(id)),
      );
      const currentCast = Object.values(characters).map((c) => ({
        id: c.id,
        name: c.name,
        gender: c.gender || "male",
        isMain: Boolean(c.isMain),
        description: (c.description || "").slice(0, 160),
        assignedVoiceId: c.voiceId || "",
        assignedVoiceName: c.voiceName || "",
      }));

      // Offer top unused candidates (balanced male/female across ages) for targeted replacements only
      const unusedCandidates = libraryVoices
        .filter((v) => !usedVoiceIds.has(v.voice_id))
        .slice(0, 48)
        .map((v) => ({
          voiceId: v.voice_id,
          name: v.name,
          gender: String(v.gender || v.labels?.gender || "").toLowerCase(),
          age: String(v.age || v.labels?.age || "middle_aged").toLowerCase(),
          accent: String(v.accent || v.labels?.accent || "neutral").toLowerCase(),
          description: String(v.description || "").trim().slice(0, 120),
        }));

      const resp = await withApiCostContext(
        {
          module: "Import Harness",
          purpose: "Audit ElevenLabs Voice Cast",
          callType: "text",
        },
        () =>
          gAI.models.generateContent({
            model: "gemini-4-hydrogen",
        contents: `Audit the assigned ElevenLabs voices for "${context.title}" by ${context.author} (accent preference: ${preferredAccent}).
Keep strong existing assignments (especially narrator "${DEFAULT_NARRATOR_VOICE.voiceName}" unless unsuitable). ONLY propose a replacement in "replacements" if an assigned voice has a novelty/gimmick name (e.g. cartoon, vampire, wizard, kids teacher, sleep/ASMR, ad promo), wrong gender, or clear age mismatch (e.g. old voice on young character). Every replacement voiceId MUST come from "Available Replacement Voices" and MUST be unique across the cast.

Current Cast Assignments:
${JSON.stringify(currentCast)}

Available Replacement Voices:
${JSON.stringify(unusedCandidates)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replacements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    characterId: { type: Type.STRING },
                    voiceId: { type: Type.STRING },
                  },
                  required: ["characterId", "voiceId"],
                },
              },
              auditNote: { type: Type.STRING },
            },
            required: ["replacements", "auditNote"],
          },
        },
      }),
      );

      usageMetadata = resp.usageMetadata;
      const parsed = JSON.parse(resp.text || "{}");
      let replacedCount = 0;
      if (Array.isArray(parsed.replacements)) {
        for (const item of parsed.replacements) {
          const cid = String(item?.characterId || "").trim();
          const vid = String(item?.voiceId || "").trim();
          const candidate = voiceById.get(vid);
          if (
            characters[cid] &&
            candidate &&
            !usedVoiceIds.has(vid) &&
            !NOVELTY_VOICE_BLOCKLIST.test(`${candidate.name} ${candidate.description || ""}`)
          ) {
            if (characters[cid].voiceId) usedVoiceIds.delete(characters[cid].voiceId!);
            characters[cid].voiceId = candidate.voice_id;
            characters[cid].voiceName = candidate.name;
            characters[cid].voiceProvider = "ElevenLabs";
            usedVoiceIds.add(candidate.voice_id);
            replacedCount += 1;
          }
        }
      }
      if (typeof parsed.auditNote === "string" && parsed.auditNote.trim()) {
        auditSummary = `${parsed.auditNote.trim().slice(0, 220)}${replacedCount > 0 ? ` (${replacedCount} audited replacement${replacedCount === 1 ? "" : "s"}).` : ""}`;
      }
    } catch (auditErr: any) {
      if (isImportQuotaHaltError(auditErr) || isCreditOrQuotaError(auditErr)) {
        const evt = isImportQuotaHaltError(auditErr)
          ? auditErr.event
          : tripImportQuotaHalt({ provider: "Gemini", err: auditErr });
        throw new ImportQuotaHaltError(evt);
      }
      // Keep deterministic voiceMatcher assignments cleanly
    }
  }

  // 5. Final deduplication guarantee (zero duplicate voiceIds within the novel when pool permits)
  const seenInBook = new Set<string>();
  let assignedCount = 0;
  for (const char of Object.values(characters)) {
    if (char.voiceId && seenInBook.has(char.voiceId)) {
      const genderWanted = char.gender === "female" ? "female" : "male";
      const fresh = libraryVoices.find(
        (v) =>
          !seenInBook.has(v.voice_id) &&
          String(v.gender || v.labels?.gender || "").toLowerCase() === genderWanted,
      );
      if (fresh) {
        char.voiceId = fresh.voice_id;
        char.voiceName = fresh.name;
        char.voiceProvider = "ElevenLabs";
      }
    }
    if (char.voiceId) {
      seenInBook.add(char.voiceId);
      assignedCount += 1;
    }
  }

  return { assignedCount, auditSummary, usageMetadata };
}

const ELEVENLABS_LANGUAGE_QUERY_MAP: Record<string, string[]> = {
  fr: ["fr"],
  es: ["es"],
  de: ["de"],
  it: ["it"],
  pt: ["pt"],
  ru: ["ru"],
  ja: ["ja"],
  zh: ["zh"],
  ko: ["ko"],
  ar: ["ar"],
  he: ["he", "ar"],
  arc: ["he", "ar"],
  pi: ["hi"],
  sa: ["hi"],
  hi: ["hi"],
  grc: ["el"],
  el: ["el"],
  la: ["it", "es"],
  fa: ["ar"],
  pl: ["pl"],
  nl: ["nl"],
  sv: ["sv"],
  no: ["no", "sv"],
  da: ["da", "sv"],
  cs: ["cs"],
  hu: ["hu"],
  tr: ["tr"],
  fi: ["fi"],
  uk: ["uk", "ru"],
  ro: ["ro"],
  bg: ["bg"],
  hr: ["hr"],
  sk: ["sk"],
  id: ["id"],
  vi: ["vi"],
};

function resolveElevenLabsLanguageQueries(languageCode: string): string[] {
  const clean = languageCode.trim().toLowerCase().split(/[-_]/)[0];
  if (!clean || clean === "en" || clean === "und") return [];
  if (ELEVENLABS_LANGUAGE_QUERY_MAP[clean]) {
    return ELEVENLABS_LANGUAGE_QUERY_MAP[clean];
  }
  return /^[a-z]{2}$/.test(clean) ? [clean] : [];
}

/**
 * Casts an additional dedicated ElevenLabs voice ensemble in the book's originally
 * authored language (e.g. French, Russian, Spanish, Hebrew, Japanese, etc.) and stores
 * the result on `character.voicesByLanguage[languageCode]`.
 *
 * Shared by both the New Book Import Harness and the Asset-Preserving Reimport Harness.
 */
export async function matchAndAuditOriginalLanguageVoices(
  gAI: GoogleGenAI | null,
  characters: Record<string, Character>,
  context: {
    novelId?: string;
    title: string;
    author: string;
    languageCode: string;
    languageName: string;
    preserveExisting?: boolean;
    s3Client?: S3Client | null;
    bucket?: string;
  },
): Promise<{
  assignedCount: number;
  preservedCount: number;
  languageCode: string;
  languageName: string;
  auditSummary: string;
  usageMetadata?: any;
}> {
  const langCode = String(context.languageCode || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z-]/g, "")
    .slice(0, 12);
  const langName = String(context.languageName || langCode || "Original Language").trim();

  if (!langCode || langCode === "en" || langCode === "und") {
    return {
      assignedCount: 0,
      preservedCount: 0,
      languageCode: langCode || "en",
      languageName: langName,
      auditSummary: "Skipped original-language voice casting (originally authored in English).",
    };
  }

  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    return {
      assignedCount: 0,
      preservedCount: 0,
      languageCode: langCode,
      languageName: langName,
      auditSummary: `ElevenLabs API key not configured; skipped ${langName} voice casting.`,
    };
  }

  const elLangCodes = resolveElevenLabsLanguageQueries(langCode);
  const primaryElLang = elLangCodes[0] || "";
  const poolMap = new Map<string, ElevenLabsLibraryVoice>();
  const primaryLangSet = new Set(elLangCodes);

  assertImportQuotaNotHalted();

  const fetchSharedSlice = async (query: {
    language?: string;
    gender: "male" | "female";
    age?: "young" | "middle_aged" | "old";
    search?: string;
    pageSize?: number;
  }): Promise<ElevenLabsLibraryVoice[]> => {
    assertImportQuotaNotHalted();
    try {
      const params = new URLSearchParams({
        page_size: String(query.pageSize || 40),
        gender: query.gender,
      });
      if (query.language) params.set("language", query.language);
      if (query.age) params.set("age", query.age);
      if (query.search) params.set("search", query.search);
      const res = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${params.toString()}`, {
        signal: combineWithImportAbortSignal(AbortSignal.timeout(10_000)),
        headers: { "xi-api-key": apiKey },
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        if (isCreditOrQuotaError({ status: res.status, message: errText })) {
          const evt = tripImportQuotaHalt({
            provider: "ElevenLabs",
            reason: errText || `ElevenLabs HTTP ${res.status}`,
          });
          throw new ImportQuotaHaltError(evt);
        }
        return [];
      }
      const data = (await res.json()) as { voices?: any[] };
      return (Array.isArray(data?.voices) ? data.voices : [])
        .filter(
          (v) =>
            typeof v?.voice_id === "string" &&
            VALID_ELEVENLABS_VOICE_ID_RE.test(v.voice_id),
        )
        .filter((v) => !NOVELTY_VOICE_BLOCKLIST.test(`${v.name || ""} ${v.description || ""}`));
    } catch (sliceErr: any) {
      if (isImportQuotaHaltError(sliceErr) || isCreditOrQuotaError(sliceErr)) {
        const evt = isImportQuotaHaltError(sliceErr)
          ? sliceErr.event
          : tripImportQuotaHalt({ provider: "ElevenLabs", err: sliceErr });
        throw new ImportQuotaHaltError(evt);
      }
      return [];
    }
  };

  // 1. Harvest native-language Voice Library slices across genders & ages
  const slices: Array<{
    language?: string;
    gender: "male" | "female";
    age?: "young" | "middle_aged" | "old";
    search?: string;
  }> = [];

  if (primaryElLang) {
    slices.push(
      { language: primaryElLang, gender: "male", age: "young" },
      { language: primaryElLang, gender: "male", age: "middle_aged" },
      { language: primaryElLang, gender: "male", age: "old" },
      { language: primaryElLang, gender: "female", age: "young" },
      { language: primaryElLang, gender: "female", age: "middle_aged" },
      { language: primaryElLang, gender: "female", age: "old" },
      { language: primaryElLang, gender: "male", search: "narrator audiobook" },
      { language: primaryElLang, gender: "female", search: "narrator audiobook" },
    );
  }
  if (elLangCodes.length > 1) {
    const fallbackElLang = elLangCodes[1];
    slices.push(
      { language: fallbackElLang, gender: "male" },
      { language: fallbackElLang, gender: "female" },
    );
  }

  for (let i = 0; i < slices.length; i += 4) {
    const batchResults = await Promise.all(slices.slice(i, i + 4).map((s) => fetchSharedSlice(s)));
    for (const list of batchResults) {
      for (const v of list) {
        if (v.voice_id && !poolMap.has(v.voice_id)) {
          poolMap.set(v.voice_id, v);
        }
      }
    }
  }

  // If sparse (e.g. classical/ancient languages like Aramaic, Pali, Hebrew), broaden with keyword & multilingual narrator search
  if (poolMap.size < Math.max(8, Object.keys(characters).length)) {
    const extraSlices = [
      { gender: "male" as const, search: `${langName} narrator` },
      { gender: "female" as const, search: `${langName} narrator` },
      { gender: "male" as const, search: `${langName}` },
      { gender: "female" as const, search: `${langName}` },
    ];
    const extraResults = await Promise.all(extraSlices.map((s) => fetchSharedSlice(s)));
    for (const list of extraResults) {
      for (const v of list) {
        if (v.voice_id && !poolMap.has(v.voice_id)) {
          poolMap.set(v.voice_id, v);
        }
      }
    }
  }

  // Also include account voices (useful when native language voices are pre-cloned or multilingual v4 voices exist)
  if (poolMap.size < Object.keys(characters).length + 4) {
    try {
      const accRes = await fetch("https://api.elevenlabs.io/v1/voices", {
        signal: combineWithImportAbortSignal(AbortSignal.timeout(8000)),
        headers: { "xi-api-key": apiKey },
      });
      if (accRes.ok) {
        const accData = (await accRes.json()) as { voices?: ElevenLabsLibraryVoice[] };
        for (const v of accData.voices || []) {
          if (
            v?.voice_id &&
            VALID_ELEVENLABS_VOICE_ID_RE.test(v.voice_id) &&
            !NOVELTY_VOICE_BLOCKLIST.test(`${v.name || ""} ${v.description || ""}`) &&
            !poolMap.has(v.voice_id)
          ) {
            poolMap.set(v.voice_id, v);
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  const libraryVoices = Array.from(poolMap.values());
  if (libraryVoices.length === 0) {
    return {
      assignedCount: 0,
      preservedCount: 0,
      languageCode: langCode,
      languageName: langName,
      auditSummary: `ElevenLabs Voice Library returned no eligible ${langName} voices.`,
    };
  }

  // 2. Load existing per-language assignments (from characters + S3 registry) & cross-novel usage counts
  const existingLangAssignments: Record<string, { voiceId: string; voiceName?: string }> = {};
  const globalLangUsage = new Map<string, number>();

  if (context.preserveExisting !== false) {
    for (const [cid, charObj] of Object.entries(characters)) {
      const existing = charObj?.voicesByLanguage?.[langCode];
      if (existing?.voiceId && VALID_ELEVENLABS_VOICE_ID_RE.test(existing.voiceId)) {
        existingLangAssignments[cid] = {
          voiceId: existing.voiceId,
          voiceName: existing.voiceName,
        };
      }
    }
  }

  if (context.s3Client && context.bucket) {
    try {
      const resp = await context.s3Client.send(
        new GetObjectCommand({ Bucket: context.bucket, Key: VOICE_REGISTRY_S3_KEY }),
      );
      if (resp.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const registry = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
          string,
          Record<string, any>
        >;
        if (registry && typeof registry === "object" && !Array.isArray(registry)) {
          for (const [otherId, bookMap] of Object.entries(registry)) {
            if (!bookMap || typeof bookMap !== "object") continue;
            for (const [cid, entry] of Object.entries(bookMap)) {
              const langEntry = entry?.voicesByLanguage?.[langCode];
              const vid = typeof langEntry === "string" ? langEntry : langEntry?.voiceId;
              if (typeof vid === "string" && VALID_ELEVENLABS_VOICE_ID_RE.test(vid)) {
                if (context.novelId && otherId === context.novelId) {
                  if (context.preserveExisting !== false && !existingLangAssignments[cid]) {
                    existingLangAssignments[cid] = {
                      voiceId: vid,
                      voiceName: langEntry?.voiceName,
                    };
                  }
                } else {
                  globalLangUsage.set(vid, (globalLangUsage.get(vid) || 0) + 1);
                }
              }
            }
          }
        }
      }
    } catch {
      // Non-fatal if registry hasn't been initialized yet
    }
  }

  // 3. Deterministic native-language scoring & unique assignment (including a native-language narrator!)
  const voiceById = new Map<string, ElevenLabsLibraryVoice>(
    libraryVoices.map((v) => [v.voice_id, v]),
  );
  const inferAge = (char: Character): "young" | "middle_aged" | "old" => {
    const desc = `${char.name || ""} ${(char.description || "").split(/(?<=[.!?])\s+/)[0] || ""}`.toLowerCase();
    if (/\b(elder|elderly|old|aged|grandfather|grandmother|patriarch|matriarch|senior|veteran|sage|ancient)\b/.test(desc)) {
      return "old";
    }
    if (/\b(young|youth|boy|girl|teen|student|maiden|adolescent|child|twenties)\b/.test(desc)) {
      return "young";
    }
    return "middle_aged";
  };

  const seenInBook = new Set<string>();
  let preservedCount = 0;

  // Sort narrator first, then main characters, then supporting characters
  const orderedChars = Object.values(characters).sort((a, b) => {
    if (a.id === "narrator") return -1;
    if (b.id === "narrator") return 1;
    const am = a.isMain ? 1 : 0;
    const bm = b.isMain ? 1 : 0;
    if (am !== bm) return bm - am;
    return a.id.localeCompare(b.id);
  });

  // First pass: preserve valid existing native-language assignments
  const toAssign: Character[] = [];
  for (const char of orderedChars) {
    const preserved = existingLangAssignments[char.id];
    if (preserved?.voiceId) {
      const vObj = voiceById.get(preserved.voiceId);
      char.voicesByLanguage = {
        ...(char.voicesByLanguage || {}),
        [langCode]: {
          voiceId: preserved.voiceId,
          voiceName: vObj?.name || preserved.voiceName || `${langName} Voice`,
          voiceProvider: "ElevenLabs",
          languageCode: langCode,
        },
      };
      seenInBook.add(preserved.voiceId);
      preservedCount += 1;
    } else {
      toAssign.push(char);
    }
  }

  for (const char of toAssign) {
    const wantedGender = char.gender === "female" ? "female" : "male";
    const wantedAge = inferAge(char);
    const englishVoiceId = char.voiceId || "";

    let bestVoice: ElevenLabsLibraryVoice | null = null;
    let bestScore = -Infinity;

    for (const v of libraryVoices) {
      let score = 0;
      const vLang = String(v.language || v.labels?.language || "").toLowerCase().split(/[-_]/)[0];
      const vGender = String(v.gender || v.labels?.gender || "").toLowerCase();
      const vAge = String(v.age || v.labels?.age || "middle_aged").toLowerCase();
      const vUseCase = String(v.use_case || v.labels?.use_case || "").toLowerCase();
      const vDesc = `${v.name || ""} ${v.description || ""} ${vUseCase}`.toLowerCase();

      // Native language match (strongest signal)
      if (vLang && primaryLangSet.has(vLang)) {
        score += vLang === primaryElLang ? 180 : 120;
      } else if (vDesc.includes(langName.toLowerCase())) {
        score += 95;
      } else if (vLang && vLang !== "en") {
        score -= 40;
      }

      // Strict gender match
      if (vGender === wantedGender) score += 130;
      else if (!vGender || vGender === "neutral") score += 15;
      else score -= 900;

      // Age alignment
      if (vAge === wantedAge) score += 28;
      else if (
        (wantedAge === "young" && vAge === "old") ||
        (wantedAge === "old" && vAge === "young")
      ) {
        score -= 40;
      }

      // Literary / audiobook narration quality bonus
      if (vUseCase === "narrative_story" || vUseCase === "audiobook" || /\b(narrat|audiobook|storytell|literary|fiction)\b/.test(vDesc)) {
        score += char.id === "narrator" ? 55 : 22;
      }
      if (v.category === "professional" || v.category === "high_quality") score += 12;
      if (v.featured) score += 6;
      if (v.cloned_by_count && v.cloned_by_count > 0) {
        score += Math.min(8, Math.log10(v.cloned_by_count + 1) * 2.2);
      }
      if (/\b(social_media|advertisement|promo|tiktok|shorts|commercial|ivr|customer support)\b/.test(vDesc)) {
        score -= 40;
      }

      // Prefer a distinct native voice rather than reusing the English voiceId
      if (englishVoiceId && v.voice_id === englishVoiceId) {
        score -= 35;
      }

      // Strong intra-novel uniqueness
      if (seenInBook.has(v.voice_id)) {
        score -= 220;
      }

      // Cross-novel diversity for this language
      const gUsage = globalLangUsage.get(v.voice_id) || 0;
      if (gUsage > 0) {
        score -= Math.min(48, gUsage * 14);
      }

      // Deterministic tie-breaker
      let hash = 0;
      const seed = `${context.novelId || "book"}:${langCode}:${char.id}:${v.voice_id}`;
      for (let i = 0; i < seed.length; i++) {
        hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
      }
      score += (Math.abs(hash) % 100) * 0.04;

      if (score > bestScore) {
        bestScore = score;
        bestVoice = v;
      }
    }

    if (bestVoice) {
      char.voicesByLanguage = {
        ...(char.voicesByLanguage || {}),
        [langCode]: {
          voiceId: bestVoice.voice_id,
          voiceName: bestVoice.name,
          voiceProvider: "ElevenLabs",
          languageCode: langCode,
        },
      };
      seenInBook.add(bestVoice.voice_id);
      globalLangUsage.set(bestVoice.voice_id, (globalLangUsage.get(bestVoice.voice_id) || 0) + 1);
    }
  }

  let usageMetadata: any;
  let auditSummary = `Cast ${seenInBook.size} native ${langName} ElevenLabs voices (${libraryVoices.length} candidates, ${preservedCount} preserved).`;

  // 4. Optional Gemini Cast Quality Audit pass for the original-language ensemble
  if (gAI && toAssign.length > 0) {
    try {
      const usedVoiceIds = new Set(
        Object.values(characters)
          .map((c) => c.voicesByLanguage?.[langCode]?.voiceId)
          .filter((id): id is string => Boolean(id)),
      );
      const currentCast = Object.values(characters).map((c) => ({
        id: c.id,
        name: c.name,
        gender: c.gender || "male",
        isMain: Boolean(c.isMain),
        description: (c.description || "").slice(0, 150),
        assignedVoiceId: c.voicesByLanguage?.[langCode]?.voiceId || "",
        assignedVoiceName: c.voicesByLanguage?.[langCode]?.voiceName || "",
      }));

      const unusedCandidates = libraryVoices
        .filter((v) => !usedVoiceIds.has(v.voice_id))
        .slice(0, 48)
        .map((v) => ({
          voiceId: v.voice_id,
          name: v.name,
          language: String(v.language || v.labels?.language || "").toLowerCase(),
          gender: String(v.gender || v.labels?.gender || "").toLowerCase(),
          age: String(v.age || v.labels?.age || "middle_aged").toLowerCase(),
          description: String(v.description || "").trim().slice(0, 120),
        }));

      if (unusedCandidates.length > 0) {
        const resp = await withApiCostContext(
          {
            module: "Import Harness",
            purpose: `Audit ${langName} Voice Cast`,
            callType: "text",
            novelId: context.novelId,
          },
          () =>
            gAI.models.generateContent({
              model: "gemini-4-hydrogen",
              contents: `Audit the assigned ${langName} (${langCode}) ElevenLabs voice cast for "${context.title}" by ${context.author}.
Keep strong native-language literary assignments. ONLY propose a replacement in "replacements" if an assigned voice has a novelty/gimmick name, wrong gender, clear age mismatch, or is clearly non-native when a better ${langName} voice exists in "Available Replacement Voices". Every replacement voiceId MUST come from "Available Replacement Voices" and MUST be unique across the ${langName} cast.

Current ${langName} Cast Assignments:
${JSON.stringify(currentCast)}

Available Replacement Voices:
${JSON.stringify(unusedCandidates)}`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    replacements: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          characterId: { type: Type.STRING },
                          voiceId: { type: Type.STRING },
                        },
                        required: ["characterId", "voiceId"],
                      },
                    },
                    auditNote: { type: Type.STRING },
                  },
                  required: ["replacements", "auditNote"],
                },
              },
            }),
        );

        usageMetadata = resp.usageMetadata;
        const parsed = JSON.parse(resp.text || "{}");
        let replacedCount = 0;
        if (Array.isArray(parsed.replacements)) {
          for (const item of parsed.replacements) {
            const cid = String(item?.characterId || "").trim();
            const vid = String(item?.voiceId || "").trim();
            const candidate = voiceById.get(vid);
            if (
              characters[cid] &&
              candidate &&
              !usedVoiceIds.has(vid) &&
              !NOVELTY_VOICE_BLOCKLIST.test(`${candidate.name} ${candidate.description || ""}`)
            ) {
              const prevId = characters[cid].voicesByLanguage?.[langCode]?.voiceId;
              if (prevId) usedVoiceIds.delete(prevId);
              characters[cid].voicesByLanguage = {
                ...(characters[cid].voicesByLanguage || {}),
                [langCode]: {
                  voiceId: candidate.voice_id,
                  voiceName: candidate.name,
                  voiceProvider: "ElevenLabs",
                  languageCode: langCode,
                },
              };
              usedVoiceIds.add(candidate.voice_id);
              replacedCount += 1;
            }
          }
        }
        if (typeof parsed.auditNote === "string" && parsed.auditNote.trim()) {
          auditSummary = `${langName} cast: ${parsed.auditNote.trim().slice(0, 200)}${replacedCount > 0 ? ` (${replacedCount} audited replacement${replacedCount === 1 ? "" : "s"}).` : ""}`;
        }
      }
    } catch (auditErr: any) {
      if (isImportQuotaHaltError(auditErr) || isCreditOrQuotaError(auditErr)) {
        const evt = isImportQuotaHaltError(auditErr)
          ? auditErr.event
          : tripImportQuotaHalt({ provider: "Gemini", err: auditErr });
        throw new ImportQuotaHaltError(evt);
      }
      // Keep deterministic native-language assignments cleanly
    }
  }

  // 5. Final deduplication guarantee for this language
  const finalSeen = new Set<string>();
  let assignedCount = 0;
  for (const char of Object.values(characters)) {
    const entry = char.voicesByLanguage?.[langCode];
    if (entry?.voiceId && finalSeen.has(entry.voiceId)) {
      const genderWanted = char.gender === "female" ? "female" : "male";
      const fresh = libraryVoices.find(
        (v) =>
          !finalSeen.has(v.voice_id) &&
          String(v.gender || v.labels?.gender || "").toLowerCase() === genderWanted,
      );
      if (fresh) {
        char.voicesByLanguage = {
          ...(char.voicesByLanguage || {}),
          [langCode]: {
            voiceId: fresh.voice_id,
            voiceName: fresh.name,
            voiceProvider: "ElevenLabs",
            languageCode: langCode,
          },
        };
      }
    }
    const finalId = char.voicesByLanguage?.[langCode]?.voiceId;
    if (finalId) {
      finalSeen.add(finalId);
      assignedCount += 1;
    }
  }

  return {
    assignedCount,
    preservedCount,
    languageCode: langCode,
    languageName: langName,
    auditSummary,
    usageMetadata,
  };
}

export async function syncVoiceAssignmentsToS3Registry(
  s3Client: S3Client,
  bucket: string,
  novelId: string,
  characters: Record<string, Character>,
): Promise<number> {
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(novelId)) {
    throw new Error("Invalid novelId for voice registry sync.");
  }

  type RegistryVoiceEntry = {
    voiceId: string;
    voiceName: string;
    updatedAt: string;
    voicesByLanguage?: Record<
      string,
      { voiceId: string; voiceName: string; voiceProvider?: string; updatedAt: string }
    >;
  };

  let registry: Record<string, Record<string, RegistryVoiceEntry>> = {};
  try {
    const resp = await s3Client.send(
      new GetObjectCommand({ Bucket: bucket, Key: VOICE_REGISTRY_S3_KEY }),
    );
    if (resp.Body) {
      const chunks: Buffer[] = [];
      for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        registry = parsed;
      }
    }
  } catch (err: any) {
    if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
      console.warn("[VoiceRegistry] Could not load existing S3 voice registry:", err?.message || err);
    }
  }

  const existingBookMap = registry[novelId] || {};
  const bookEntries: Record<string, RegistryVoiceEntry> = {};
  const nowIso = new Date().toISOString();

  for (const char of Object.values(characters)) {
    const existingEntry = existingBookMap[char.id];
    const mergedLangVoices: Record<
      string,
      { voiceId: string; voiceName: string; voiceProvider?: string; updatedAt: string }
    > = {};

    if (existingEntry?.voicesByLanguage && typeof existingEntry.voicesByLanguage === "object") {
      for (const [code, lv] of Object.entries(existingEntry.voicesByLanguage)) {
        if (lv?.voiceId && lv.voiceId.trim().length >= 8) {
          mergedLangVoices[code] = {
            voiceId: lv.voiceId.trim(),
            voiceName: (lv.voiceName || char.name || "Voice").trim(),
            voiceProvider: lv.voiceProvider || "ElevenLabs",
            updatedAt: lv.updatedAt || nowIso,
          };
        }
      }
    }

    if (char.voicesByLanguage && typeof char.voicesByLanguage === "object") {
      for (const [code, lv] of Object.entries(char.voicesByLanguage)) {
        const cleanCode = code.trim().toLowerCase().replace(/[^a-z-]/g, "").slice(0, 12);
        if (cleanCode && lv?.voiceId && lv.voiceId.trim().length >= 8) {
          mergedLangVoices[cleanCode] = {
            voiceId: lv.voiceId.trim(),
            voiceName: (lv.voiceName || char.name || "Voice").trim(),
            voiceProvider: lv.voiceProvider || "ElevenLabs",
            updatedAt: nowIso,
          };
        }
      }
    }

    const hasLangVoices = Object.keys(mergedLangVoices).length > 0;
    const primaryVoiceId =
      char.voiceId && char.voiceId.trim().length >= 8
        ? char.voiceId.trim()
        : existingEntry?.voiceId?.trim() || "";

    if (primaryVoiceId || hasLangVoices) {
      bookEntries[char.id] = {
        voiceId: primaryVoiceId,
        voiceName: (char.voiceName || existingEntry?.voiceName || char.name || "Voice").trim(),
        updatedAt: nowIso,
        ...(hasLangVoices ? { voicesByLanguage: mergedLangVoices } : {}),
      };
    }
  }

  const count = Object.keys(bookEntries).length;
  if (count === 0) return 0;

  registry[novelId] = bookEntries;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: VOICE_REGISTRY_S3_KEY,
      Body: Buffer.from(JSON.stringify(registry, null, 2), "utf8"),
      ContentType: "application/json; charset=utf-8",
      CacheControl: "no-cache",
    }),
  );

  return count;
}
