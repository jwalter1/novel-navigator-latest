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

const execFileAsync = promisify(execFile);

export const VOICE_REGISTRY_S3_KEY = "metadata/all_voice_assignments.json";
export const SPRITE_BATCH_SIZE = 2;
export const VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE = 100;
export const VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE = 30;
export const VALIDATOR_MAX_DIALOGS_PER_SCENE = VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE;
export {
  MAX_SPRITES_PER_BOOK,
  computeAdaptationLengthPlan,
  isAdaptedBookMetadata,
  lookupOriginalPageLengthWithGrounding,
  lookupOriginalPageLengthsBatchWithGrounding,
  normalizeOriginalPageLength,
  type AdaptationLengthPlan,
  type OriginalPageLengthLookupResult,
  type OriginalPageLengthSource,
};

export type HarnessPipelineStage =
  | "metadata"
  | "characters"
  | "unabridged"
  | "abridged"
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
    if (candidate === "validate" && !options.runValidationHarness) continue;
    if (candidate === "cover" && !options.generateCover) continue;
    if (candidate === "sprites" && !options.generateSprites) continue;
    if (candidate === "voices" && !options.autoAssignVoices) continue;
    if (candidate === "review" && !options.pauseForReview) continue;
    return candidate;
  }
  return "publish";
}

export const NUMERAL_PATTERN =
  /\d|\b(Chapter\s+(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve)|I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/;

export const FORBIDDEN_GENERIC_SCENE_TITLES = new Set([
  "Opening Passage",
  "Closing Passages",
  "Further Discourse on the Way",
  "The Adventure Deepens",
  "Parley & Rejoinder",
  "Fresh Misfortune & Jest",
  "Quiet Reflection",
  "Turning of the Tide",
  "Evening Counsel",
  "The Whole Adventure",
  "Continuation",
]);

export type ImportErrorParamValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[];

export type ImportErrorParams = Record<string, ImportErrorParamValue>;

export interface ValidationIssue {
  severity: "error" | "warning";
  chapterId?: number;
  sceneId?: string;
  code: string;
  message: string;
  params?: ImportErrorParams;
}

export interface ImportValidationReport {
  passed: boolean;
  checkedAt: string;
  totalErrors: number;
  totalWarnings: number;
  failingChapterIds: number[];
  repairedChapterIds: number[];
  repairRoundsUsed: number;
  issues: ValidationIssue[];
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

export const AUDITED_GENRES_SET = new Set([
  "Literary Fiction",
  "Philosophical Fiction",
  "Drama",
  "Philosophy",
  "Satire",
  "Modernist",
  "Tragedy",
  "Romance",
  "Coming-of-Age",
  "Russian Literature",
  "Adventure",
  "Nonfiction",
  "Epic",
  "Psychological Fiction",
  "Religious",
  "Dystopian",
  "Mystery",
  "Fantasy",
  "Historical Fiction",
  "Science Fiction",
  "Expressionist",
  "Folklore",
  "Political Science",
  "Mythology",
  "Gothic Fiction",
]);

const GENERIC_SCENE_PREFIX_RE = /^(Scene|Passage|Section|Part)\b/i;
const OVERVIEW_BOILERPLATE_RE =
  /\b(pulitzer|nobel|hugo|nebula|adaptation|gutenberg|verbatim|unabridged)\b/i;
const VALID_ELEVENLABS_VOICE_ID_RE = /^[A-Za-z0-9]{15,}$/;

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

export function validateBookDraft(input: {
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  chapters: Chapter[];
  abridgedChapters?: Chapter[];
  rawChapters?: Array<{ index: number; wordCount: number }>;
  shortOverview?: string;
  genre?: string[];
  greatestBooksScore?: number | null;
  originalPageLength?: number | null;
  requireAssignedVoices?: boolean;
  previousRepairedChapterIds?: number[];
  repairRoundsUsed?: number;
}): ImportValidationReport {
  const issues: ValidationIssue[] = [];
  const failingChapters = new Set<number>();
  const validCharIds = new Set(Object.keys(input.characters));
  const seenSceneIds = new Set<string>();
  const speakerCounts = new Map<string, number>();

  if (!Array.isArray(input.chapters) || input.chapters.length === 0) {
    issues.push({
      severity: "error",
      code: "NO_CHAPTERS",
      message: "Book has zero chapters.",
      params: {
        chapterCount: Array.isArray(input.chapters) ? input.chapters.length : 0,
        bookMode: input.bookMode,
      },
    });
  }

  // Character schema & vocal cue audit (parity with validate_book.ts & SKILL.md)
  for (const [key, ch] of Object.entries(input.characters || {})) {
    if (ch.gender && ch.gender !== "male" && ch.gender !== "female") {
      issues.push({
        severity: "error",
        code: "INVALID_CHARACTER_GENDER",
        message: `Character "${key}" has invalid gender "${String(ch.gender)}" (must be "male" or "female").`,
        params: {
          characterId: key,
          characterName: ch.name || key,
          actualGender: String(ch.gender),
          allowedGenders: ["male", "female"],
        },
      });
    }
    const leadDesc = ((ch.description || "").split(/(?<=[.!?])\s+/)[0] || "");
    if (/\b(?:\w+|\d+)-years?-old\b/i.test(leadDesc)) {
      issues.push({
        severity: "warning",
        code: "HYPHENATED_AGE_DESCRIPTOR",
        message: `Character "${key}" uses a hyphenated age phrase in description ("${leadDesc.slice(0, 80)}"); prefer "young", "teenage", or "elderly" for exact voice matching.`,
        params: {
          characterId: key,
          characterName: ch.name || key,
          leadDescription: leadDesc.slice(0, 120),
        },
      });
    }
    if (input.requireAssignedVoices) {
      if (!ch.voiceId || !VALID_ELEVENLABS_VOICE_ID_RE.test(ch.voiceId)) {
        issues.push({
          severity: "error",
          code: "MISSING_VOICE_ID",
          message: `Character "${key}" is missing a valid ElevenLabs voiceId.`,
          params: {
            characterId: key,
            characterName: ch.name || key,
            actualVoiceId: ch.voiceId || null,
          },
        });
      }
      if (!ch.voiceName || !ch.voiceName.trim()) {
        issues.push({
          severity: "error",
          code: "MISSING_VOICE_NAME",
          message: `Character "${key}" is missing human-readable voiceName.`,
          params: {
            characterId: key,
            characterName: ch.name || key,
            voiceId: ch.voiceId || null,
          },
        });
      }
    }
  }

  // Metadata / Short Overview / Audited Genre validation (parity with validate_book.ts)
  if (typeof input.shortOverview === "string" && input.shortOverview.trim()) {
    const trimmedOverview = input.shortOverview.trim();
    const overviewWords = countWordsSimple(trimmedOverview);
    if (overviewWords < 7 || overviewWords > 22) {
      issues.push({
        severity: "warning",
        code: "OVERVIEW_WORD_COUNT",
        message: `Short overview has ${overviewWords} words (recommended 7–22 words): "${trimmedOverview}".`,
        params: {
          wordCount: overviewWords,
          minWords: 7,
          maxWords: 22,
          shortOverview: trimmedOverview.slice(0, 140),
        },
      });
    }
    if (OVERVIEW_BOILERPLATE_RE.test(trimmedOverview)) {
      issues.push({
        severity: "warning",
        code: "OVERVIEW_BOILERPLATE",
        message: `Short overview contains award/edition boilerplate — write a pure high-concept premise.`,
        params: {
          shortOverview: trimmedOverview.slice(0, 140),
        },
      });
    }
  }
  if (Array.isArray(input.genre) && input.genre.length > 0) {
    for (const g of input.genre) {
      if (!AUDITED_GENRES_SET.has(g)) {
        issues.push({
          severity: "error",
          code: "UNAUDITED_GENRE",
          message: `Genre "${g}" is not in the audited 25-genre taxonomy.`,
          params: {
            genre: g,
            providedGenres: input.genre,
          },
        });
      }
    }
  }

  input.chapters.forEach((chapter, idx) => {
    const expectedId = idx + 1;
    if (chapter.id !== expectedId) {
      issues.push({
        severity: "error",
        chapterId: chapter.id,
        code: "NON_SEQUENTIAL_CHAPTER_ID",
        message: `Chapter ${idx + 1} has id=${chapter.id} (expected ${expectedId}).`,
        params: {
          chapterIndex: idx + 1,
          actualChapterId: chapter.id,
          expectedChapterId: expectedId,
          chapterTitle: chapter.title || "",
        },
      });
      failingChapters.add(expectedId);
    }

    if (!chapter.title || chapter.title.trim().length < 2) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "EMPTY_CHAPTER_TITLE",
        message: `Chapter ${expectedId} has an empty title.`,
        params: {
          chapterId: expectedId,
          actualTitle: chapter.title || "",
        },
      });
      failingChapters.add(expectedId);
    } else if (NUMERAL_PATTERN.test(chapter.title)) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "NUMERAL_CHAPTER_TITLE",
        message: `Chapter ${expectedId} title "${chapter.title}" contains numerals or "Chapter" prefix.`,
        params: {
          chapterId: expectedId,
          chapterTitle: chapter.title,
        },
      });
      failingChapters.add(expectedId);
    }

    const scenes = Array.isArray(chapter.scenes) ? chapter.scenes : [];
    if (scenes.length === 0) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "EMPTY_CHAPTER_SCENES",
        message: `Chapter ${expectedId} ("${chapter.title}") has no scenes.`,
        params: {
          chapterId: expectedId,
          chapterTitle: chapter.title || "",
          sceneCount: 0,
        },
      });
      failingChapters.add(expectedId);
    }

    let chapterWordCount = 0;
    let missingModernCount = 0;
    let totalDialogueLines = 0;

    for (const scene of scenes) {
      if (seenSceneIds.has(scene.id)) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "DUPLICATE_SCENE_ID",
          message: `Duplicate scene id "${scene.id}".`,
          params: {
            chapterId: expectedId,
            sceneId: scene.id,
            sceneTitle: String(scene.title || ""),
          },
        });
        failingChapters.add(expectedId);
      }
      seenSceneIds.add(scene.id);

      const sceneTitle = String(scene.title || "").trim();
      if (!sceneTitle) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "EMPTY_SCENE_TITLE",
          message: `Scene ${scene.id} is missing a title.`,
          params: {
            chapterId: expectedId,
            sceneId: scene.id,
          },
        });
        failingChapters.add(expectedId);
      } else {
        if (NUMERAL_PATTERN.test(sceneTitle)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "NUMERAL_SCENE_TITLE",
            message: `Scene ${scene.id} title "${sceneTitle}" contains numerals.`,
            params: {
              chapterId: expectedId,
              sceneId: scene.id,
              sceneTitle,
            },
          });
          failingChapters.add(expectedId);
        }
        if (FORBIDDEN_GENERIC_SCENE_TITLES.has(sceneTitle) || GENERIC_SCENE_PREFIX_RE.test(sceneTitle)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "GENERIC_SCENE_TITLE",
            message: `Scene ${scene.id} uses forbidden generic title "${sceneTitle}".`,
            params: {
              chapterId: expectedId,
              sceneId: scene.id,
              sceneTitle,
            },
          });
          failingChapters.add(expectedId);
        }
      }

      const dialogue = Array.isArray(scene.dialogue) ? scene.dialogue : [];
      if (dialogue.length === 0) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "EMPTY_SCENE_DIALOGUE",
          message: `Scene ${scene.id} has 0 dialogue entries.`,
          params: {
            chapterId: expectedId,
            sceneId: scene.id,
            dialogueCount: 0,
          },
        });
        failingChapters.add(expectedId);
      } else if (dialogue.length > VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "SCENE_EXCEEDS_MAX_DIALOGS",
          message: `Scene ${scene.id} has ${dialogue.length} dialogs (max ${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE}).`,
          params: {
            chapterId: expectedId,
            sceneId: scene.id,
            dialogueCount: dialogue.length,
            maxDialogs: VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
          },
        });
        failingChapters.add(expectedId);
      }

      for (let lineIdx = 0; lineIdx < dialogue.length; lineIdx++) {
        const line = dialogue[lineIdx];
        totalDialogueLines += 1;
        const text = String(line.text || "").trim();
        chapterWordCount += countWordsSimple(text);
        if (!text) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "EMPTY_DIALOGUE_TEXT",
            message: `Scene ${scene.id} contains an empty dialogue line.`,
            params: {
              chapterId: expectedId,
              sceneId: scene.id,
              lineIndex: lineIdx,
              characterId: line.characterId || "narrator",
            },
          });
          failingChapters.add(expectedId);
        }
        const cid = line.characterId || "narrator";
        speakerCounts.set(cid, (speakerCounts.get(cid) || 0) + 1);
        if (!validCharIds.has(cid)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "UNKNOWN_CHARACTER_ID",
            message: `Scene ${scene.id} references unknown characterId "${cid}".`,
            params: {
              chapterId: expectedId,
              sceneId: scene.id,
              lineIndex: lineIdx,
              characterId: cid,
              validCharacterCount: validCharIds.size,
            },
          });
          failingChapters.add(expectedId);
        }
        if (input.bookMode === "early_modern_verse") {
          if (!line.modernText || !line.modernText.trim()) {
            missingModernCount += 1;
          }
        }
      }
    }

    if (input.bookMode === "early_modern_verse" && missingModernCount > 0) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "MISSING_MODERN_TEXT",
        message: `Chapter ${expectedId} is missing modernText on ${missingModernCount}/${totalDialogueLines} lines.`,
        params: {
          chapterId: expectedId,
          missingModernCount,
          totalDialogueLines,
        },
      });
      failingChapters.add(expectedId);
    }

    // Verbatim prose word-retention check for non-adaptation modes
    if (input.bookMode !== "editorial_adaptation" && input.rawChapters) {
      const rawCh = input.rawChapters[idx];
      if (rawCh && rawCh.wordCount >= 120) {
        const ratio = chapterWordCount / rawCh.wordCount;
        const retentionPercent = Math.round(ratio * 100);
        if (ratio < 0.72) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            code: "LOW_PROSE_RETENTION",
            message: `Chapter ${expectedId} retained only ${retentionPercent}% of source words (${chapterWordCount}/${rawCh.wordCount}).`,
            params: {
              chapterId: expectedId,
              chapterWordCount,
              rawWordCount: rawCh.wordCount,
              retentionPercent,
              minRetentionPercent: 72,
            },
          });
          failingChapters.add(expectedId);
        } else if (ratio < 0.85) {
          issues.push({
            severity: "warning",
            chapterId: expectedId,
            code: "MODERATE_PROSE_RETENTION",
            message: `Chapter ${expectedId} retained ${retentionPercent}% of source words (${chapterWordCount}/${rawCh.wordCount}).`,
            params: {
              chapterId: expectedId,
              chapterWordCount,
              rawWordCount: rawCh.wordCount,
              retentionPercent,
              recommendedRetentionPercent: 85,
            },
          });
        }
      }
    }

    // Expanded Editorial Adaptation depth check (scaled to 50% of originalPageLength when known)
    if (input.bookMode === "editorial_adaptation") {
      const lengthPlan = computeAdaptationLengthPlan(
        input.originalPageLength ?? null,
        input.chapters.length,
      );
      const minScenes = Math.max(2, lengthPlan.minScenesPerChapter - 1);
      const minLines = Math.max(16, minScenes * Math.max(6, lengthPlan.minDialogsPerScene - 2));
      const minRecommendedWords = Math.max(650, Math.round(lengthPlan.targetWordsPerChapter * 0.52));
      if (scenes.length < minScenes || totalDialogueLines < minLines) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          code: "ADAPTATION_UNDER_EXPANDED",
          message: `Chapter ${expectedId} has only ${scenes.length} scenes / ${totalDialogueLines} lines (adaptation target: ${lengthPlan.minScenesPerChapter}–${lengthPlan.maxScenesPerChapter} scenes, >=${minLines} lines${lengthPlan.originalPageLength ? ` for 50% of ${lengthPlan.originalPageLength}-page original` : ""}).`,
          params: {
            chapterId: expectedId,
            sceneCount: scenes.length,
            minScenes,
            totalDialogueLines,
            minLines,
            chapterWordCount,
            targetWordsPerChapter: lengthPlan.targetWordsPerChapter,
          },
        });
        failingChapters.add(expectedId);
      } else if (chapterWordCount < minRecommendedWords) {
        issues.push({
          severity: "warning",
          chapterId: expectedId,
          code: "ADAPTATION_THIN_PROSE",
          message: `Chapter ${expectedId} has ${chapterWordCount} words (target ~${lengthPlan.targetWordsPerChapter.toLocaleString()} words/chapter${lengthPlan.originalPageLength ? ` toward ~${lengthPlan.targetPages} adapted pages, 50% of ${lengthPlan.originalPageLength} pp. original` : ""}).`,
          params: {
            chapterId: expectedId,
            chapterWordCount,
            minRecommendedWords,
            targetWordsPerChapter: lengthPlan.targetWordsPerChapter,
          },
        });
      }
    }
  });

  // Per-character speaker count audit (flags silent cast members)
  const silentCast = Object.keys(input.characters || {}).filter(
    (cid) => cid !== "narrator" && (speakerCounts.get(cid) || 0) === 0,
  );
  if (silentCast.length > 0) {
    issues.push({
      severity: "warning",
      code: "SILENT_CAST_MEMBERS",
      message: `${silentCast.length} cast character(s) have 0 attributed dialogue lines: ${silentCast.slice(0, 6).join(", ")}.`,
      params: {
        silentCount: silentCast.length,
        silentCharacterIds: silentCast.slice(0, 12),
      },
    });
  }

  // Full abridged edition validation (parity with validate_book.ts)
  if (Array.isArray(input.abridgedChapters) && input.abridgedChapters.length > 0) {
    const seenAbridgedSceneIds = new Set<string>();
    input.abridgedChapters.forEach((chapter, idx) => {
      const expectedId = idx + 1;
      if (chapter.id !== expectedId) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          code: "ABRIDGED_NON_SEQUENTIAL_CHAPTER_ID",
          message: `Abridged Chapter ${idx + 1} has id=${chapter.id} (expected ${expectedId}).`,
          params: {
            edition: "abridged",
            chapterIndex: idx + 1,
            actualChapterId: chapter.id,
            expectedChapterId: expectedId,
          },
        });
      }
      if (NUMERAL_PATTERN.test(String(chapter.title || ""))) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          code: "ABRIDGED_NUMERAL_CHAPTER_TITLE",
          message: `Abridged Chapter ${expectedId} title "${chapter.title}" contains numerals.`,
          params: {
            edition: "abridged",
            chapterId: expectedId,
            chapterTitle: String(chapter.title || ""),
          },
        });
      }
      for (const scene of chapter.scenes || []) {
        if (seenAbridgedSceneIds.has(scene.id)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "ABRIDGED_DUPLICATE_SCENE_ID",
            message: `Abridged duplicate scene id "${scene.id}".`,
            params: {
              edition: "abridged",
              chapterId: expectedId,
              sceneId: scene.id,
            },
          });
        }
        seenAbridgedSceneIds.add(scene.id);
        const st = String(scene.title || "").trim();
        if (NUMERAL_PATTERN.test(st)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "ABRIDGED_NUMERAL_SCENE_TITLE",
            message: `Abridged scene ${scene.id} title "${st}" contains numerals.`,
            params: {
              edition: "abridged",
              chapterId: expectedId,
              sceneId: scene.id,
              sceneTitle: st,
            },
          });
        }
        if (FORBIDDEN_GENERIC_SCENE_TITLES.has(st) || GENERIC_SCENE_PREFIX_RE.test(st)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "ABRIDGED_GENERIC_SCENE_TITLE",
            message: `Abridged scene ${scene.id} uses generic title "${st}".`,
            params: {
              edition: "abridged",
              chapterId: expectedId,
              sceneId: scene.id,
              sceneTitle: st,
            },
          });
        }
        const dlg = Array.isArray(scene.dialogue) ? scene.dialogue : [];
        if (dlg.length === 0 || dlg.length > VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "ABRIDGED_SCENE_DIALOG_BOUNDS",
            message: `Abridged scene ${scene.id} has ${dlg.length} dialogs (must be 1..${VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE}).`,
            params: {
              edition: "abridged",
              chapterId: expectedId,
              sceneId: scene.id,
              dialogueCount: dlg.length,
              minDialogs: 1,
              maxDialogs: VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
            },
          });
        }
        for (let lineIdx = 0; lineIdx < dlg.length; lineIdx++) {
          const line = dlg[lineIdx];
          const cid = line.characterId || "narrator";
          if (!validCharIds.has(cid)) {
            issues.push({
              severity: "error",
              chapterId: expectedId,
              sceneId: scene.id,
              code: "ABRIDGED_UNKNOWN_CHARACTER_ID",
              message: `Abridged scene ${scene.id} references unknown characterId "${cid}".`,
              params: {
                edition: "abridged",
                chapterId: expectedId,
                sceneId: scene.id,
                lineIndex: lineIdx,
                characterId: cid,
              },
            });
          }
          if (input.bookMode === "early_modern_verse" && (!line.modernText || !line.modernText.trim())) {
            issues.push({
              severity: "error",
              chapterId: expectedId,
              sceneId: scene.id,
              code: "ABRIDGED_MISSING_MODERN_TEXT",
              message: `Abridged scene ${scene.id} is missing modernText on a verse line.`,
              params: {
                edition: "abridged",
                chapterId: expectedId,
                sceneId: scene.id,
                lineIndex: lineIdx,
                characterId: cid,
              },
            });
          }
        }
      }
    });
  }

  // Editorial adaptation disclosure & abridged distinctness checks
  if (input.bookMode === "editorial_adaptation" && input.chapters.length > 0) {
    const firstLine = input.chapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || "";
    if (!/Editorial Note:/i.test(firstLine)) {
      issues.push({
        severity: "error",
        chapterId: 1,
        code: "MISSING_EDITORIAL_NOTE",
        message: 'Chapter 1, Scene 1, Line 1 must begin with an explicit "Editorial Note:" disclosure.',
        params: {
          edition: "unabridged",
          chapterId: 1,
          firstLinePreview: firstLine.slice(0, 80),
        },
      });
      failingChapters.add(1);
    }

    if (Array.isArray(input.abridgedChapters) && input.abridgedChapters.length > 0) {
      const abridgedFirstLine =
        input.abridgedChapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || "";
      if (!/Editorial Note:/i.test(abridgedFirstLine)) {
        issues.push({
          severity: "error",
          chapterId: 1,
          code: "MISSING_ABRIDGED_EDITORIAL_NOTE",
          message:
            'Abridged Chapter 1, Scene 1, Line 1 must begin with an explicit "Editorial Note:" disclosure.',
          params: {
            edition: "abridged",
            chapterId: 1,
            firstLinePreview: abridgedFirstLine.slice(0, 80),
          },
        });
      }
      const unabLineCount = input.chapters.reduce(
        (sum, c) => sum + (c.scenes || []).reduce((s, sc) => s + (sc.dialogue || []).length, 0),
        0,
      );
      const abrLineCount = input.abridgedChapters.reduce(
        (sum, c) => sum + (c.scenes || []).reduce((s, sc) => s + (sc.dialogue || []).length, 0),
        0,
      );
      if (input.chapters.length > 1 && unabLineCount > 0 && abrLineCount >= unabLineCount) {
        issues.push({
          severity: "error",
          chapterId: 1,
          code: "ABRIDGED_NOT_CONDENSED",
          message: `Abridged edition (${abrLineCount} lines) is not condensed relative to Unabridged (${unabLineCount} lines).`,
          params: {
            edition: "abridged",
            abridgedLines: abrLineCount,
            unabridgedLines: unabLineCount,
            ratioPercent: Math.round((abrLineCount / unabLineCount) * 100),
          },
        });
      } else if (unabLineCount > 0 && abrLineCount >= Math.round(unabLineCount * 0.85)) {
        issues.push({
          severity: "warning",
          chapterId: 1,
          code: "ABRIDGED_NOT_CONDENSED",
          message: `Abridged edition (${abrLineCount} lines) is too close in length to Unabridged (${unabLineCount} lines).`,
          params: {
            edition: "abridged",
            abridgedLines: abrLineCount,
            unabridgedLines: unabLineCount,
            ratioPercent: Math.round((abrLineCount / unabLineCount) * 100),
          },
        });
      }
    }
  }

  const totalErrors = issues.filter((i) => i.severity === "error").length;
  const totalWarnings = issues.filter((i) => i.severity === "warning").length;

  return {
    passed: totalErrors === 0,
    checkedAt: new Date().toISOString(),
    totalErrors,
    totalWarnings,
    failingChapterIds: Array.from(failingChapters).sort((a, b) => a - b),
    repairedChapterIds: Array.from(new Set(input.previousRepairedChapterIds || [])).sort(
      (a, b) => a - b,
    ),
    repairRoundsUsed: input.repairRoundsUsed || 0,
    issues: issues.slice(0, 250),
  };
}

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
): Promise<{
  buffer: Buffer;
  contentType: string;
  optimizedByImageMagick: boolean;
}> {
  const token = crypto.randomBytes(8).toString("hex");
  const tmpDir = os.tmpdir();
  const tmpIn = path.join(tmpDir, `book-sprite-in-${token}.img`);
  const tmpOut = path.join(tmpDir, `book-sprite-out-${token}.jpg`);

  try {
    await fs.writeFile(tmpIn, rawBuffer);
    await execFileAsync(
      "convert",
      [
        tmpIn,
        "-resize",
        "600x800>",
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
}> {
  const prompt = buildCharacterSpritePrompt(
    params.character,
    params.title,
    params.stylePrompt,
    params.customPromptNote,
  );

  const response: any = await withApiCostContext(
    {
      module: "Import Harness",
      purpose: "Generate Character Sprite",
      callType: "image",
      novelId: params.novelId,
    },
    () =>
      params.gAI.models.generateContent({
        model: "gemini-3.1-flash-lite-image",
        contents: { parts: [{ text: prompt }] },
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: { aspectRatio: "3:4" },
        } as any,
      }),
  );

  const parts: any[] = response?.candidates?.[0]?.content?.parts || [];
  let base64Image = "";
  let rawMimeType = "image/jpeg";
  for (const part of parts) {
    if (part?.thought) continue;
    if (part?.inlineData?.data) {
      base64Image = part.inlineData.data;
      if (typeof part.inlineData.mimeType === "string" && part.inlineData.mimeType) {
        rawMimeType = part.inlineData.mimeType;
      }
      break;
    }
  }

  if (!base64Image) {
    throw new Error(
      `Gemini returned no image bytes for character sprite "${params.character.id}".`,
    );
  }

  const rawBuffer = Buffer.from(base64Image, "base64");
  const optimized = await optimizeSpriteWithImageMagick(rawBuffer, rawMimeType);

  return {
    buffer: optimized.buffer,
    contentType: optimized.contentType,
    prompt,
    optimizedByImageMagick: optimized.optimizedByImageMagick,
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

export async function syncVoiceAssignmentsToS3Registry(
  s3Client: S3Client,
  bucket: string,
  novelId: string,
  characters: Record<string, Character>,
): Promise<number> {
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(novelId)) {
    throw new Error("Invalid novelId for voice registry sync.");
  }

  const bookEntries: Record<
    string,
    { voiceId: string; voiceName: string; updatedAt: string }
  > = {};
  const nowIso = new Date().toISOString();
  for (const char of Object.values(characters)) {
    if (char.voiceId && char.voiceId.trim().length >= 8) {
      bookEntries[char.id] = {
        voiceId: char.voiceId.trim(),
        voiceName: (char.voiceName || char.name || "Voice").trim(),
        updatedAt: nowIso,
      };
    }
  }

  const count = Object.keys(bookEntries).length;
  if (count === 0) return 0;

  let registry: Record<string, Record<string, { voiceId: string; voiceName: string; updatedAt: string }>> = {};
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
