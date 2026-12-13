import express from "express";
import http from "http";
import https from "https";
import dns from "dns";
import path from "path";
import os from "os";
import fs from "fs";
import zlib from "zlib";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import { S3Client, PutObjectCommand, ListObjectsV2Command, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, CopyObjectCommand } from "@aws-sdk/client-s3";
import { config } from "dotenv";

const execFileAsync = promisify(execFile);

import { GoogleGenAI, Type, Modality, ThinkingLevel } from "@google/genai";
import { sanitizeVisualPrompt } from "./src/lib/visualPromptSanitizer.ts";
import { prepareRuntimeChapters } from "./src/lib/progressChecksums.ts";
import {
  sanitizeServerElevenLabsText,
  unwrapBracketsForSpeech,
} from "./src/lib/ttsTextSanitizer.ts";
import {
  attachAuthUserMiddleware,
  requireAdminMiddleware,
  guardS3AccessMiddleware,
  enforceApiQuota,
  handleQuotaStatusRequest,
} from "./server/authAndQuota.ts";
import {
  buildValidatedTtsS3Key,
  writeTtsAudioToS3Cache,
  buildValidatedVocabAiCacheKey,
  lookupServerVocabAiCache,
  mergeServerVocabAiCache,
  readPersistentJsonCache,
  writePersistentJsonCache,
  deletePersistentJsonCache,
  sha256CacheHash,
  sanitizeCacheSlug,
} from "./server/s3AssetCache.ts";
import { renderPrivacyPolicyHtml } from "./server/privacyPolicyHtml.ts";
import { renderSupportPageHtml } from "./server/supportPageHtml.ts";
import { renderMarketingPageHtml } from "./server/marketingPageHtml.ts";
import { registerQuoteShareRoutes } from "./server/quoteShareCardStore.ts";
import { registerFacebookDataDeletionRoutes } from "./server/facebookDataDeletion.ts";
import { registerUserAndBookDataRoutes } from "./server/userAndBookDataRoutes.ts";
import { closeSqlPool, isNeonConfigured, isSqlConfigured, isTooManyConnectionsError } from "./src/db/index.ts";
import {
  bootstrapSearchDatabaseSchema,
  dropPassageEmbeddingHnswIndex,
  hasPassageEmbeddingHnswIndex,
  rebuildPassageEmbeddingHnswIndex,
  rebuildSearchVocabulary,
  refreshSearchVocabularyForNovel,
} from "./src/db/bootstrapSearchSchema.ts";
import {
  getSearchIndexStatus,
  searchLibraryPassages,
  warmLibrarySearchPool,
} from "./src/db/librarySearch.ts";
import {
  getReindexJobSnapshot,
  runCatalogReindex,
} from "./src/db/catalogIndexer.ts";
import {
  ensureEmbeddingHnswIndexIfComplete,
  getEmbeddingCoverage,
  getEmbeddingJobSnapshot,
  isGeminiSemanticConfigured,
  matchQuotesByEmbeddings,
  requestStopEmbeddingJob,
  retrieveCandidatePassagesByEmbeddings,
  runPassageEmbeddingBackfill,
} from "./src/db/semanticSearch.ts";
import {
  generateTwoPartBookEmbeddings,
  getBookEmbeddingStats,
  getSemanticRelatedBooks,
} from "./src/db/bookRecommendations.ts";
import {
  requireAdminSqlAuth,
  type AuthRequest,
} from "./src/middleware/auth.ts";
import { getOrCreateUser } from "./src/db/users.ts";
import {
  bulkUpsertReimportQueueInS3,
  fetchSafePublicBookBuffer,
  getArchivedBookIdsSet,
  loadImportedCatalogNovelsFromS3,
  loadImportedCatalogRecordsFromS3,
  markReimportCompletedInS3,
  patchImportedCatalogManifestOriginalPageLengths,
  patchImportedCatalogManifestTranslators,
  patchImportedCatalogManifestWorkAuthorityIds,
  registerBookImportRoutes,
} from "./server/bookImportPipeline.ts";
import { detectTranslatorsForCatalog } from "./server/translatorDetector.ts";
import { backfillOriginalPageLengthsForCatalog } from "./server/originalPageLengthLookup.ts";
import { resolveWorkAuthorityIdsForCatalog } from "./server/workAuthorityResolver.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "./src/lib/workAuthorityId.ts";
import {
  getOrGenerateRelatedBooks,
  appendDiscoveredRelatedBooksToCache,
} from "./server/geminiRelatedBooks.ts";
import { getOrDiscoverValidatedHighlights } from "./server/geminiHighlightsDiscovery.ts";
import type { NovelMetadata } from "./src/types.ts";
import {
  ensureServerCatalogHydrated,
  getServerCatalogNovelById,
  loadCatalogBundleFromS3,
  registerStaticCatalogRoutes,
  updateNovelCoverInS3Catalog,
  updateThematicBackgroundsInS3Catalog,
  writeCatalogBundleToS3,
  type AuxiliaryCatalogBundlePayload,
  type CoreCatalogBundlePayload,
  type ThematicCatalogBundlePayload,
} from "./server/catalogStore.ts";
import {
  hydrateCoreCatalogTables,
  hydrateThematicBackgroundsTable,
} from "./src/lib/catalogHydration.ts";
import { hydrateReimportQueueSeedData } from "./src/data/reimportQueueSeed.ts";
import {
  apiCostContextMiddleware,
  clearApiCostLedger,
  configureApiCostS3Persistence,
  ensureApiCostLedgerHydrated,
  exportCostEventsCsv,
  getCostDashboardSummary,
  instrumentGenAI,
  recordApiCostEvent,
  withApiCostContext,
  type CostDashboardFilters,
} from "./server/apiCostTracker.ts";

// Load environment variables
config(); // Load .env
config({ path: '.env.local' }); // Overlay .env.local if available

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled Rejection:", reason);
});

// Lazy Gemini Client (refreshes automatically if GEMINI_API_KEY changes)
let genAI: GoogleGenAI | null = null;
let cachedGenAIApiKey: string | undefined;
function getGenAI() {
  const apiKey = (
    process.env.CUSTOM_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    ""
  ).trim();
  if (!apiKey) {
    genAI = null;
    cachedGenAIApiKey = undefined;
    console.warn("GEMINI_API_KEY missing. Gemini AI features will be disabled.");
    return null;
  }
  if (!genAI || cachedGenAIApiKey !== apiKey) {
    cachedGenAIApiKey = apiKey;
    genAI = instrumentGenAI(
      new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    );
  }
  return genAI;
}

// Separate v1beta Gemini client for models/capabilities served on v1beta (e.g. gemini-omni-1.2-flash)
let genAIV1Beta: GoogleGenAI | null = null;
let cachedGenAIV1BetaApiKey: string | undefined;
function getGenAIV1Beta() {
  const apiKey = (
    process.env.CUSTOM_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    ""
  ).trim();
  if (!apiKey) {
    genAIV1Beta = null;
    cachedGenAIV1BetaApiKey = undefined;
    console.warn("GEMINI_API_KEY missing. Gemini AI features will be disabled.");
    return null;
  }
  if (!genAIV1Beta || cachedGenAIV1BetaApiKey !== apiKey) {
    cachedGenAIV1BetaApiKey = apiKey;
    genAIV1Beta = instrumentGenAI(
      new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    );
  }
  return genAIV1Beta;
}

function parseGeminiUpstreamError(error: any): {
  httpStatus: number;
  apiStatus: string;
  rawMessage: string;
} {
  let httpStatus =
    typeof error?.status === "number"
      ? error.status
      : typeof error?.code === "number"
        ? error.code
        : 500;
  let apiStatus =
    typeof error?.status === "string" ? error.status : "";
  let rawMessage =
    typeof error?.message === "string" ? error.message : String(error || "");

  // Google GenAI SDK often embeds serialized JSON inside error.message
  const jsonStart = rawMessage.indexOf("{");
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart));
      const inner = parsed?.error || parsed;
      if (typeof inner?.code === "number") httpStatus = inner.code;
      if (typeof inner?.status === "string") apiStatus = inner.status;
      if (typeof inner?.message === "string" && inner.message.trim()) {
        rawMessage = inner.message.trim();
      }
    } catch {
      // Keep rawMessage when not valid JSON
    }
  }

  return { httpStatus, apiStatus, rawMessage };
}

function formatGeminiRouteError(
  error: any,
  fallbackLabel: string,
): { statusCode: number; error: string; message: string } {
  const { httpStatus, apiStatus, rawMessage } = parseGeminiUpstreamError(error);
  const lower = rawMessage.toLowerCase();

  if (
    httpStatus === 400 &&
    (apiStatus === "INVALID_ARGUMENT" ||
      lower.includes("api_key_invalid") ||
      lower.includes("api key not valid"))
  ) {
    return {
      statusCode: 400,
      error: fallbackLabel,
      message:
        "Invalid Gemini API key. Please verify GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (httpStatus === 403 || apiStatus === "PERMISSION_DENIED") {
    return {
      statusCode: 403,
      error: fallbackLabel,
      message:
        "Gemini API permission denied. Please check your GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (
    httpStatus === 402 ||
    lower.includes("prepayment credits") ||
    lower.includes("credits are depleted")
  ) {
    return {
      statusCode: 402,
      error: fallbackLabel,
      message:
        "Gemini API prepayment credits are depleted. Please add billing credits at ai.studio/projects or select a billing-enabled GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (httpStatus === 429 || apiStatus === "RESOURCE_EXHAUSTED") {
    if (lower.includes("spending cap") || lower.includes("spend cap")) {
      return {
        statusCode: 429,
        error: fallbackLabel,
        message:
          "Project monthly Gemini spending cap exceeded. Increase your spend cap at ai.studio/spend or switch GEMINI_API_KEY in Settings > Secrets.",
      };
    }
    return {
      statusCode: 429,
      error: fallbackLabel,
      message:
        "Gemini API quota or rate limit exceeded. Please wait a moment or select a billing-enabled API key in Settings > Secrets.",
    };
  }

  if (httpStatus === 404 || apiStatus === "NOT_FOUND") {
    return {
      statusCode: 404,
      error: fallbackLabel,
      message:
        "The configured Gemini model could not be found. Please try again.",
    };
  }

  return {
    statusCode: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500,
    error: fallbackLabel,
    message: rawMessage || `${fallbackLabel}. Please try again.`,
  };
}

async function withGeminiRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      const { httpStatus, apiStatus, rawMessage } = parseGeminiUpstreamError(err);
      const lower = rawMessage.toLowerCase();
      const isNonRetryable =
        httpStatus === 400 ||
        httpStatus === 401 ||
        httpStatus === 402 ||
        httpStatus === 403 ||
        httpStatus === 404 ||
        apiStatus === "PERMISSION_DENIED" ||
        apiStatus === "INVALID_ARGUMENT" ||
        apiStatus === "NOT_FOUND" ||
        lower.includes("prepayment") ||
        lower.includes("credits are depleted") ||
        lower.includes("spending cap") ||
        lower.includes("spend cap") ||
        lower.includes("api key not valid");

      if (isNonRetryable || attempt === maxAttempts) {
        throw err;
      }

      const backoffMs = 400 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

// Lazy S3 Client
let s3Client: S3Client | null = null;
function getS3Client() {
  if (!s3Client) {
    const region = process.env.AWS_REGION;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!region || !accessKeyId || !secretAccessKey || !bucket) {
      const missing = [];
      if (!region) missing.push("AWS_REGION");
      if (!accessKeyId) missing.push("AWS_ACCESS_KEY_ID");
      if (!secretAccessKey) missing.push("AWS_SECRET_ACCESS_KEY");
      if (!bucket) missing.push("AWS_S3_BUCKET_NAME");
      
      console.warn(`AWS S3 configuration incomplete. Missing: ${missing.join(", ")}. S3 features will be disabled.`);
      return null;
    }

    s3Client = new S3Client({
      region,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      maxAttempts: 5,
      requestHandler: {
        httpsAgent: s3HttpsAgent,
      },
    });
  }
  return s3Client;
}

// Deduplicated TTL DNS cache with stale-on-error fallback to prevent getaddrinfo EAI_AGAIN bursts
const DNS_CACHE_TTL_MS = 60_000;
const DNS_STALE_MAX_AGE_MS = 10 * 60_000;
interface DnsCacheEntry {
  addresses: dns.LookupAddress[];
  expiresAt: number;
  staleUntil: number;
}
const dnsLookupCache = new Map<string, DnsCacheEntry>();
const dnsInFlightLookups = new Map<string, Promise<dns.LookupAddress[]>>();

function resolveHostnameWithCache(hostname: string): Promise<dns.LookupAddress[]> {
  const now = Date.now();
  const cached = dnsLookupCache.get(hostname);
  if (cached && cached.expiresAt > now && cached.addresses.length > 0) {
    return Promise.resolve(cached.addresses);
  }

  const existing = dnsInFlightLookups.get(hostname);
  if (existing) return existing;

  const lookupPromise = (async () => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const addresses = await dns.promises.lookup(hostname, { all: true });
        if (addresses.length > 0) {
          const updatedAt = Date.now();
          dnsLookupCache.set(hostname, {
            addresses,
            expiresAt: updatedAt + DNS_CACHE_TTL_MS,
            staleUntil: updatedAt + DNS_STALE_MAX_AGE_MS,
          });
          return addresses;
        }
      } catch (err) {
        lastError = err;
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 120 * attempt + Math.floor(Math.random() * 80)));
        }
      }
    }
    const stale = dnsLookupCache.get(hostname);
    if (stale && stale.staleUntil > Date.now() && stale.addresses.length > 0) {
      return stale.addresses;
    }
    throw lastError;
  })().finally(() => {
    dnsInFlightLookups.delete(hostname);
  });

  dnsInFlightLookups.set(hostname, lookupPromise);
  return lookupPromise;
}

const s3CachedDnsLookup: NonNullable<https.AgentOptions["lookup"]> = (hostname, options, callback) => {
  const wantsAll = typeof options === "object" && options !== null && Boolean(options.all);
  const requestedFamily = typeof options === "number" ? options : options?.family;

  resolveHostnameWithCache(hostname)
    .then((addresses) => {
      const filtered =
        requestedFamily === 4 || requestedFamily === 6
          ? addresses.filter((addr) => addr.family === requestedFamily)
          : addresses;
      const list = filtered.length > 0 ? filtered : addresses;
      if (wantsAll) {
        (callback as (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void)(null, list);
      } else {
        (callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
          null,
          list[0].address,
          list[0].family,
        );
      }
    })
    .catch((err) => {
      (callback as (err: NodeJS.ErrnoException | null, address: any, family?: any) => void)(
        err as NodeJS.ErrnoException,
        "",
        4,
      );
    });
};

const s3HttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15_000,
  maxSockets: 64,
  maxFreeSockets: 24,
  lookup: s3CachedDnsLookup,
});

const TRANSIENT_S3_ERROR_CODES = new Set([
  "EAI_AGAIN",
  "ENOTFOUND",
  "EAI_FAIL",
  "ETIMEDOUT",
  "ECONNRESET",
  "EPIPE",
  "ECONNREFUSED",
  "NetworkingError",
  "TimeoutError",
]);

function isTransientS3NetworkError(error: any): boolean {
  if (!error) return false;
  const code = error.code || error.errno || error.cause?.code || error.name;
  if (typeof code === "string" && TRANSIENT_S3_ERROR_CODES.has(code)) {
    return true;
  }
  const msg = String(error.message || "");
  return /EAI_AGAIN|ENOTFOUND|EAI_FAIL|ETIMEDOUT|ECONNRESET|EPIPE|ECONNREFUSED|socket hang up|getaddrinfo/i.test(msg);
}

// Concurrency limiter for S3 GET handshakes to avoid bursting container network/DNS limits
const MAX_CONCURRENT_S3_GETS = 24;
let activeS3Gets = 0;
const s3GetWaitQueue: Array<() => void> = [];

async function withS3GetSlot<T>(operation: () => Promise<T>): Promise<T> {
  if (activeS3Gets >= MAX_CONCURRENT_S3_GETS) {
    await new Promise<void>((resolve) => {
      s3GetWaitQueue.push(resolve);
    });
  }
  activeS3Gets++;
  try {
    return await operation();
  } finally {
    activeS3Gets--;
    const next = s3GetWaitQueue.shift();
    if (next) next();
  }
}

async function sendS3WithRetry<T>(operation: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      if (!isTransientS3NetworkError(error) || attempt === maxAttempts) {
        throw error;
      }
      const backoffMs = 150 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 120);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

// In-memory LRU cache for S3 cover image lookups (speeds up any /api/s3/get?key=covers/* requests)
const S3_COVER_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const S3_COVER_CACHE_TTL_MS = 15 * 60_000;
interface S3CoverCacheEntry {
  buffer: Buffer;
  contentType: string;
  etag: string;
  expiresAt: number;
}
const s3CoverCache = new Map<string, S3CoverCacheEntry>();
let s3CoverCacheBytes = 0;

function isCacheableS3CoverKey(key: string): boolean {
  return (
    key.startsWith("covers/") &&
    !key.startsWith("covers/videos/") &&
    /\.(?:png|jpg|jpeg|webp)$/i.test(key)
  );
}

function getCachedS3Cover(key: string): S3CoverCacheEntry | null {
  const entry = s3CoverCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    s3CoverCache.delete(key);
    s3CoverCacheBytes = Math.max(0, s3CoverCacheBytes - entry.buffer.length);
    return null;
  }
  s3CoverCache.delete(key);
  s3CoverCache.set(key, entry);
  return entry;
}

function setCachedS3Cover(key: string, buffer: Buffer, contentType: string): S3CoverCacheEntry {
  const existing = s3CoverCache.get(key);
  if (existing) {
    s3CoverCacheBytes = Math.max(0, s3CoverCacheBytes - existing.buffer.length);
    s3CoverCache.delete(key);
  }
  const etag = `"${crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 20)}"`;
  const entry: S3CoverCacheEntry = {
    buffer,
    contentType,
    etag,
    expiresAt: Date.now() + S3_COVER_CACHE_TTL_MS,
  };
  if (buffer.length <= 6 * 1024 * 1024) {
    s3CoverCache.set(key, entry);
    s3CoverCacheBytes += buffer.length;
    while (s3CoverCacheBytes > S3_COVER_CACHE_MAX_BYTES && s3CoverCache.size > 0) {
      const oldestKey = s3CoverCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = s3CoverCache.get(oldestKey);
      if (oldest) s3CoverCacheBytes = Math.max(0, s3CoverCacheBytes - oldest.buffer.length);
      s3CoverCache.delete(oldestKey);
    }
  }
  return entry;
}

function invalidateS3CoverCache(keyOrPrefix: string): void {
  for (const k of Array.from(s3CoverCache.keys())) {
    if (k === keyOrPrefix || k.startsWith(keyOrPrefix)) {
      const entry = s3CoverCache.get(k);
      if (entry) s3CoverCacheBytes = Math.max(0, s3CoverCacheBytes - entry.buffer.length);
      s3CoverCache.delete(k);
    }
  }
}

// In-memory LRU cache for S3-backed gzipped novel datasets (/data/novels/*)
const S3_NOVEL_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const S3_NOVEL_CACHE_TTL_MS = 30 * 60_000;
interface S3NovelCacheEntry {
  gzBuffer: Buffer;
  etag: string;
  expiresAt: number;
}
const s3NovelDataCache = new Map<string, S3NovelCacheEntry>();
let s3NovelDataCacheBytes = 0;

function getCachedS3NovelData(key: string): S3NovelCacheEntry | null {
  const entry = s3NovelDataCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    s3NovelDataCache.delete(key);
    s3NovelDataCacheBytes = Math.max(0, s3NovelDataCacheBytes - entry.gzBuffer.length);
    return null;
  }
  s3NovelDataCache.delete(key);
  s3NovelDataCache.set(key, entry);
  return entry;
}

function setCachedS3NovelData(key: string, gzBuffer: Buffer): S3NovelCacheEntry {
  const existing = s3NovelDataCache.get(key);
  if (existing) {
    s3NovelDataCacheBytes = Math.max(0, s3NovelDataCacheBytes - existing.gzBuffer.length);
    s3NovelDataCache.delete(key);
  }
  const etag = `"${crypto.createHash("sha1").update(gzBuffer).digest("hex").slice(0, 20)}"`;
  const entry: S3NovelCacheEntry = {
    gzBuffer,
    etag,
    expiresAt: Date.now() + S3_NOVEL_CACHE_TTL_MS,
  };
  if (gzBuffer.length <= 8 * 1024 * 1024) {
    s3NovelDataCache.set(key, entry);
    s3NovelDataCacheBytes += gzBuffer.length;
    while (s3NovelDataCacheBytes > S3_NOVEL_CACHE_MAX_BYTES && s3NovelDataCache.size > 0) {
      const oldestKey = s3NovelDataCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = s3NovelDataCache.get(oldestKey);
      if (oldest) s3NovelDataCacheBytes = Math.max(0, s3NovelDataCacheBytes - oldest.gzBuffer.length);
      s3NovelDataCache.delete(oldestKey);
    }
  }
  return entry;
}

function invalidateS3NovelDataCache(keyOrPrefix: string): void {
  for (const k of Array.from(s3NovelDataCache.keys())) {
    if (k === keyOrPrefix || k.startsWith(keyOrPrefix)) {
      const entry = s3NovelDataCache.get(k);
      if (entry) {
        s3NovelDataCacheBytes = Math.max(
          0,
          s3NovelDataCacheBytes - entry.gzBuffer.length,
        );
      }
      s3NovelDataCache.delete(k);
    }
  }
}

// In-memory LRU cache for S3-backed ambient audio files (/audio/*)
const S3_AUDIO_CACHE_MAX_BYTES = 8 * 1024 * 1024;
const S3_AUDIO_CACHE_TTL_MS = 60 * 60_000;
const s3AudioCache = new Map<string, S3CoverCacheEntry>();
let s3AudioCacheBytes = 0;

function getCachedS3Audio(key: string): S3CoverCacheEntry | null {
  const entry = s3AudioCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    s3AudioCache.delete(key);
    s3AudioCacheBytes = Math.max(0, s3AudioCacheBytes - entry.buffer.length);
    return null;
  }
  s3AudioCache.delete(key);
  s3AudioCache.set(key, entry);
  return entry;
}

function setCachedS3Audio(key: string, buffer: Buffer, contentType: string): S3CoverCacheEntry {
  const existing = s3AudioCache.get(key);
  if (existing) {
    s3AudioCacheBytes = Math.max(0, s3AudioCacheBytes - existing.buffer.length);
    s3AudioCache.delete(key);
  }
  const etag = `"${crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 20)}"`;
  const entry: S3CoverCacheEntry = {
    buffer,
    contentType,
    etag,
    expiresAt: Date.now() + S3_AUDIO_CACHE_TTL_MS,
  };
  if (buffer.length <= 4 * 1024 * 1024) {
    s3AudioCache.set(key, entry);
    s3AudioCacheBytes += buffer.length;
    while (s3AudioCacheBytes > S3_AUDIO_CACHE_MAX_BYTES && s3AudioCache.size > 0) {
      const oldestKey = s3AudioCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = s3AudioCache.get(oldestKey);
      if (oldest) s3AudioCacheBytes = Math.max(0, s3AudioCacheBytes - oldest.buffer.length);
      s3AudioCache.delete(oldestKey);
    }
  }
  return entry;
}

// In-memory short-TTL cache for bundled per-novel asset metadata (/api/novels/:novelId/assets-bundle)
const NOVEL_ASSETS_BUNDLE_CACHE_TTL_MS = 60_000;
const NOVEL_ASSETS_BUNDLE_CACHE_MAX_ENTRIES = 120;
interface NovelAssetsBundleCacheEntry {
  jsonBuffer: Buffer;
  etag: string;
  expiresAt: number;
}
const novelAssetsBundleCache = new Map<string, NovelAssetsBundleCacheEntry>();

function extractNovelIdFromS3Key(keyOrNovelId?: string | null): string | null {
  if (!keyOrNovelId || typeof keyOrNovelId !== "string") return null;
  const trimmed = keyOrNovelId.trim();
  if (!trimmed) return null;
  const novelMatch = trimmed.match(/^novels\/([a-z0-9-]+)(?:\/|$)/i);
  if (novelMatch) return novelMatch[1];
  const fallbackMatch = trimmed.match(/^backgrounds\/fallbacks\/([a-z0-9-]+)(?:\/|$)/i);
  if (fallbackMatch) return fallbackMatch[1];
  if (/^[a-z0-9-]{1,96}$/i.test(trimmed)) return trimmed;
  return null;
}

function getCachedNovelAssetsBundle(novelId: string): NovelAssetsBundleCacheEntry | null {
  const entry = novelAssetsBundleCache.get(novelId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    novelAssetsBundleCache.delete(novelId);
    return null;
  }
  novelAssetsBundleCache.delete(novelId);
  novelAssetsBundleCache.set(novelId, entry);
  return entry;
}

function setCachedNovelAssetsBundle(
  novelId: string,
  payload: unknown,
): NovelAssetsBundleCacheEntry {
  const jsonBuffer = Buffer.from(JSON.stringify(payload), "utf8");
  const etag = `"${crypto.createHash("sha1").update(jsonBuffer).digest("hex").slice(0, 20)}"`;
  const entry: NovelAssetsBundleCacheEntry = {
    jsonBuffer,
    etag,
    expiresAt: Date.now() + NOVEL_ASSETS_BUNDLE_CACHE_TTL_MS,
  };
  novelAssetsBundleCache.delete(novelId);
  novelAssetsBundleCache.set(novelId, entry);
  while (novelAssetsBundleCache.size > NOVEL_ASSETS_BUNDLE_CACHE_MAX_ENTRIES) {
    const oldestKey = novelAssetsBundleCache.keys().next().value;
    if (!oldestKey) break;
    novelAssetsBundleCache.delete(oldestKey);
  }
  return entry;
}

function invalidateNovelAssetsBundleCache(novelIdOrKey?: string): void {
  if (!novelIdOrKey) {
    novelAssetsBundleCache.clear();
    return;
  }
  const novelId = extractNovelIdFromS3Key(novelIdOrKey);
  if (novelId) {
    novelAssetsBundleCache.delete(novelId);
  }
}

function isValidS3Key(key: string): boolean {
  if (!key || key.length > 1024) return false;
  if (key.startsWith("/") || key.includes("..") || key.includes("\\")) return false;
  if (/[\r\n\0]/.test(key)) return false;
  return true;
}

function getS3ObjectCacheControl(keyStr: string, hasVersionParam: boolean): string {
  const lower = keyStr.toLowerCase();
  // Mutable JSON configs (assignments, history, vocabulary, metadata) must never be cached as immutable.
  if (lower.endsWith(".json")) {
    return "public, max-age=30, stale-while-revalidate=300";
  }
  // Versioned requests (?v= or ?t=) and immutable/content-addressed binary assets can be cached long-term.
  if (
    hasVersionParam ||
    lower.endsWith(".json.gz") ||
    lower.startsWith("covers/") ||
    lower.startsWith("audio/") ||
    lower.startsWith("tts/") ||
    lower.startsWith("backgrounds/fallbacks/") ||
    lower.startsWith("videos/")
  ) {
    return "public, max-age=31536000, immutable";
  }
  // Overwriteable binary media without an explicit version query param (e.g., regenerated sprites/backgrounds).
  return "public, max-age=3600, stale-while-revalidate=86400";
}

function filterNonHistoryRecordServer(
  record?: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!record || typeof record !== "object") return result;
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === "string" && !v.includes("_hist_")) {
      result[k] = v;
    }
  }
  return result;
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // CORS middleware for Capacitor iOS/Android native shells and configured web origins
  const configuredCorsOrigins = new Set(
    (process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const capacitorDefaultOrigins = new Set([
    'capacitor://localhost',
    'ionic://localhost',
    'http://localhost',
    'https://localhost',
  ]);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (capacitorDefaultOrigins.has(origin) ||
        configuredCorsOrigins.has(origin) ||
        configuredCorsOrigins.has('*'))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Range, X-Requested-With',
      );
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-API-Quota-Category, X-API-Quota-Limit, X-API-Quota-Remaining, X-API-Quota-Reset, Content-Range, Accept-Ranges, Content-Length',
      );
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Global middleware to disable HTTP caching
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    next();
  });

  // Serve the app favicon for direct /favicon.ico requests
  app.get("/favicon.ico", (_req, res) => {
    const publicFavicon = path.join(process.cwd(), "public", "assets", "aistudio", "image_1f4aafc9.png");
    const distFavicon = path.join(process.cwd(), "dist", "assets", "aistudio", "image_1f4aafc9.png");
    const target = fs.existsSync(publicFavicon) ? publicFavicon : distFavicon;
    if (fs.existsSync(target)) {
      res.type("image/png").sendFile(target);
      return;
    }
    res.status(404).end();
  });

  // Standalone unlinked App Store pages (Privacy Policy, Support URL, Marketing URL)
  const sendStandaloneHtml = (res: express.Response, html: string) => {
    res.removeHeader("Pragma");
    res.removeHeader("Expires");
    res.removeHeader("Surrogate-Control");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.status(200).send(html);
  };

  const cachedPrivacyPolicyHtml = renderPrivacyPolicyHtml();
  const cachedSupportPageHtml = renderSupportPageHtml();
  const cachedMarketingPageHtml = renderMarketingPageHtml();

  app.get(["/privacy", "/privacy-policy"], (_req, res) => {
    sendStandaloneHtml(res, cachedPrivacyPolicyHtml);
  });

  app.get(["/support", "/help"], (_req, res) => {
    sendStandaloneHtml(res, cachedSupportPageHtml);
  });

  app.get(["/marketing", "/about"], (_req, res) => {
    sendStandaloneHtml(res, cachedMarketingPageHtml);
  });

  registerQuoteShareRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });

  registerFacebookDataDeletionRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });

  registerUserAndBookDataRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    invalidateS3NovelDataCache,
  });

  // Serve pre-compressed novel JSON data from local data/novels/ or AWS S3 fallback (novel-data/*)
  app.get("/data/novels/:novelId/:fileName", async (req, res) => {
    const { novelId, fileName } = req.params;
    if (
      !/^[a-z0-9-]+$/i.test(novelId) ||
      !/^[a-z0-9._-]+\.json$/i.test(fileName)
    ) {
      return res.status(404).json({ error: "Novel data not found" });
    }
    const baseDir = path.join(process.cwd(), "data", "novels", novelId);
    const rawPath = path.join(baseDir, fileName);
    const gzPath = `${rawPath}.gz`;

    if (fs.existsSync(rawPath)) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.sendFile(rawPath);
    }
    if (fs.existsSync(gzPath)) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("Vary", "Accept-Encoding");
      const acceptEncoding = String(req.headers["accept-encoding"] || "");
      const readStream = fs.createReadStream(gzPath);
      readStream.on("error", (err) => {
        console.error(`[Novels] Stream error for ${novelId}/${fileName}:`, err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Failed to read novel data" });
        } else {
          res.end();
        }
      });
      if (acceptEncoding.includes("gzip")) {
        try {
          const stat = fs.statSync(gzPath);
          res.setHeader("Content-Length", String(stat.size));
        } catch {
          // Proceed without explicit Content-Length if stat fails
        }
        res.setHeader("Content-Encoding", "gzip");
        return readStream.pipe(res);
      }
      const gunzip = zlib.createGunzip();
      gunzip.on("error", (err) => {
        console.error(`[Novels] Gunzip error for ${novelId}/${fileName}:`, err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Failed to decompress novel data" });
        } else {
          res.end();
        }
      });
      return readStream.pipe(gunzip).pipe(res);
    }

    // S3 fallback for offloaded pre-compressed novel datasets
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (client && bucket) {
      const s3Key = `novel-data/${novelId}/${fileName}.gz`;
      const hasVersionTag = Boolean(req.query.v);
      const cacheControlHeader = hasVersionTag
        ? "public, max-age=31536000, immutable"
        : "public, max-age=86400";
      const sendGzEntry = (entry: S3NovelCacheEntry) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", cacheControlHeader);
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("ETag", entry.etag);
        if (req.headers["if-none-match"] === entry.etag) {
          return res.status(304).end();
        }
        const acceptEncoding = String(req.headers["accept-encoding"] || "");
        if (acceptEncoding.includes("gzip")) {
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Content-Length", String(entry.gzBuffer.length));
          return res.status(200).send(entry.gzBuffer);
        }
        try {
          const plain = zlib.gunzipSync(entry.gzBuffer);
          res.setHeader("Content-Length", String(plain.length));
          return res.status(200).send(plain);
        } catch (err) {
          console.error(`[Novels S3] Gunzip error for ${s3Key}:`, err);
          return res.status(500).json({ error: "Failed to decompress novel data" });
        }
      };

      const cached = getCachedS3NovelData(s3Key);
      if (cached) {
        return sendGzEntry(cached);
      }
      try {
        const response = await withS3GetSlot(() =>
          sendS3WithRetry(() =>
            client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
          ),
        );
        if (response.Body) {
          const chunks: Buffer[] = [];
          for await (const chunk of response.Body as any) {
            chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
          }
          const gzBuf = Buffer.concat(chunks);
          const entry = setCachedS3NovelData(s3Key, gzBuf);
          return sendGzEntry(entry);
        }
      } catch (err: any) {
        if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
          console.warn(`[Novels S3 Fallback] Failed for ${s3Key}:`, err?.message || err);
        }
      }
    }
    return res.status(404).json({ error: "Novel data not found" });
  });

  // Bundled novel text + characters payload: combines characters.json + (abridged|unabridged).json in 1 round trip
  app.get("/api/novels/:novelId/data-bundle", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!/^[a-z0-9-]{1,96}$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novelId" });
    }
    const rawVersion = typeof req.query.version === "string" ? req.query.version.trim() : "unabridged";
    if (rawVersion !== "unabridged" && rawVersion !== "abridged") {
      return res.status(400).json({ error: "Invalid version parameter" });
    }
    const forceRefresh = req.query.refresh === "1";
    const hasVersionTag = Boolean(req.query.v);
    const cacheControlHeader = hasVersionTag
      ? "public, max-age=31536000, immutable"
      : "public, max-age=86400, stale-while-revalidate=604800";
    const bundleCacheKey = `novel-data/${novelId}/__bundle__${rawVersion}.json.gz`;

    const sendBundleEntry = (entry: S3NovelCacheEntry) => {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", cacheControlHeader);
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("ETag", entry.etag);
      if (!forceRefresh && req.headers["if-none-match"] === entry.etag) {
        return res.status(304).end();
      }
      const acceptEncoding = String(req.headers["accept-encoding"] || "");
      if (acceptEncoding.includes("gzip")) {
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Content-Length", String(entry.gzBuffer.length));
        return res.status(200).send(entry.gzBuffer);
      }
      try {
        const plain = zlib.gunzipSync(entry.gzBuffer);
        res.setHeader("Content-Length", String(plain.length));
        return res.status(200).send(plain);
      } catch (err) {
        console.error(`[NovelDataBundle] Gunzip error for ${novelId}/${rawVersion}:`, err);
        return res.status(500).json({ error: "Failed to decompress novel data bundle" });
      }
    };

    if (!forceRefresh) {
      const cachedBundle = getCachedS3NovelData(bundleCacheKey);
      if (cachedBundle) {
        return sendBundleEntry(cachedBundle);
      }
    }

    const novelsRoot = path.resolve(process.cwd(), "data", "novels");
    const novelBaseDir = path.resolve(novelsRoot, novelId);
    if (!novelBaseDir.startsWith(novelsRoot + path.sep)) {
      return res.status(400).json({ error: "Invalid novel path" });
    }

    const loadNovelJsonFile = async (fileName: string): Promise<any | null> => {
      const rawPath = path.resolve(novelBaseDir, fileName);
      const gzPath = `${rawPath}.gz`;
      if (!rawPath.startsWith(novelBaseDir + path.sep)) {
        return null;
      }
      if (fs.existsSync(rawPath)) {
        try {
          return JSON.parse(await fs.promises.readFile(rawPath, "utf8"));
        } catch (err) {
          console.warn(`[NovelDataBundle] Failed parsing local ${novelId}/${fileName}:`, err);
          return null;
        }
      }
      if (fs.existsSync(gzPath)) {
        try {
          const gz = await fs.promises.readFile(gzPath);
          return JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
        } catch (err) {
          console.warn(`[NovelDataBundle] Failed parsing local gz ${novelId}/${fileName}:`, err);
          return null;
        }
      }

      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) return null;

      const s3Key = `novel-data/${novelId}/${fileName}.gz`;
      if (!forceRefresh) {
        const cachedPart = getCachedS3NovelData(s3Key);
        if (cachedPart) {
          try {
            return JSON.parse(zlib.gunzipSync(cachedPart.gzBuffer).toString("utf8"));
          } catch {
            // Fall through to S3 refetch if cached entry is corrupt
          }
        }
      }
      try {
        const response = await withS3GetSlot(() =>
          sendS3WithRetry(() =>
            client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
          ),
        );
        if (!response.Body) return null;
        const chunks: Buffer[] = [];
        for await (const chunk of response.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        }
        const gzBuf = Buffer.concat(chunks);
        setCachedS3NovelData(s3Key, gzBuf);
        return JSON.parse(zlib.gunzipSync(gzBuf).toString("utf8"));
      } catch (err: any) {
        if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
          console.warn(`[NovelDataBundle] S3 read failed for ${s3Key}:`, err?.message || err);
        }
        return null;
      }
    };

    try {
      const [charactersData, primaryChapters] = await Promise.all([
        loadNovelJsonFile("characters.json"),
        loadNovelJsonFile(`${rawVersion}.json`),
      ]);

      let chaptersData = primaryChapters;
      let resolvedVersion: "abridged" | "unabridged" = rawVersion;
      if (!chaptersData && rawVersion === "abridged") {
        chaptersData = await loadNovelJsonFile("unabridged.json");
        resolvedVersion = "unabridged";
      }

      if (!chaptersData) {
        return res.status(404).json({ error: "Novel data not found" });
      }

      const payload = {
        novelId,
        version: resolvedVersion,
        characters:
          charactersData && typeof charactersData === "object"
            ? charactersData
            : {},
        chapters: Array.isArray(chaptersData) ? chaptersData : [],
      };
      const gzBuf = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 6 });
      const entry = setCachedS3NovelData(bundleCacheKey, gzBuf);
      return sendBundleEntry(entry);
    } catch (err: any) {
      console.error(`[NovelDataBundle] Failed for ${novelId}/${rawVersion}:`, err);
      return res.status(500).json({ error: "Failed to build novel data bundle" });
    }
  });

  // Bundled per-novel S3 asset metadata: combines assignments.json + novels/:id/ list + backgrounds/fallbacks/:id/ list in 1 round trip
  app.get("/api/novels/:novelId/assets-bundle", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!/^[a-z0-9-]{1,96}$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novelId" });
    }
    const forceRefresh = req.query.refresh === "1";

    if (!forceRefresh) {
      const cached = getCachedNovelAssetsBundle(novelId);
      if (cached) {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
        res.setHeader("ETag", cached.etag);
        if (req.headers["if-none-match"] === cached.etag) {
          return res.status(304).end();
        }
        return res.status(200).send(cached.jsonBuffer);
      }
    }

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      return res.status(200).json({
        success: true,
        novelId,
        rawAssignments: null,
        assignmentSprites: {},
        voiceIdOverrides: {},
        s3Items: [],
        s3Sprites: {},
        hadTransientError: false,
      });
    }

    let hadTransientError = false;

    const readAssignmentsJson = async (): Promise<Record<string, any> | null> => {
      try {
        const response = await withS3GetSlot(() =>
          sendS3WithRetry(() =>
            client.send(
              new GetObjectCommand({
                Bucket: bucket,
                Key: `novels/${novelId}/assignments.json`,
              }),
            ),
          ),
        );
        if (!response.Body) return null;
        const chunks: Buffer[] = [];
        for await (const chunk of response.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        return parsed && parsed.novelId === novelId ? parsed : null;
      } catch (err: any) {
        if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
          return null;
        }
        hadTransientError = true;
        console.warn(`[AssetsBundle] assignments.json read failed for ${novelId}:`, err?.message || err);
        return null;
      }
    };

    const listPrefixItems = async (prefix: string): Promise<{ key: string; url: string; lastModified: string | null; size: number }[]> => {
      try {
        const allItems: { key: string; url: string; lastModified: string | null; size: number }[] = [];
        let isTruncated = true;
        let continuationToken: string | undefined = undefined;
        while (isTruncated) {
          const response: any = await withS3GetSlot(() =>
            sendS3WithRetry(() =>
              client.send(
                new ListObjectsV2Command({
                  Bucket: bucket,
                  Prefix: prefix,
                  ContinuationToken: continuationToken,
                }),
              ),
            ),
          );
          const items =
            response.Contents?.filter((item: any) => typeof item?.Key === "string").map((item: any) => ({
              key: item.Key as string,
              url: `/api/s3/get?key=${encodeURIComponent(item.Key as string)}`,
              lastModified: item.LastModified ? item.LastModified.toISOString() : null,
              size: item.Size ?? 0,
            })) || [];
          allItems.push(...items);
          isTruncated = Boolean(response.IsTruncated);
          continuationToken = response.NextContinuationToken;
        }
        return allItems;
      } catch (err: any) {
        hadTransientError = true;
        console.warn(`[AssetsBundle] list failed for ${prefix}:`, err?.message || err);
        return [];
      }
    };

    const [rawAssignments, novelItems, fallbackItems] = await Promise.all([
      readAssignmentsJson(),
      listPrefixItems(`novels/${novelId}/`),
      listPrefixItems(`backgrounds/fallbacks/${novelId}/`),
    ]);

    const assignmentSprites = rawAssignments?.sprites
      ? filterNonHistoryRecordServer(rawAssignments.sprites)
      : {};
    delete assignmentSprites.narrator;
    const voiceIdOverrides: Record<string, string> = {};
    if (rawAssignments?.voices && typeof rawAssignments.voices === "object") {
      for (const [charId, cfg] of Object.entries(rawAssignments.voices as Record<string, any>)) {
        if (cfg && typeof cfg.voiceId === "string" && cfg.voiceId) {
          voiceIdOverrides[charId] = cfg.voiceId;
        }
      }
    }

    const filteredItems = [...novelItems, ...fallbackItems].filter(
      (item) => typeof item.key === "string" && !item.key.includes("_hist_"),
    );

    const s3Sprites: Record<string, string> = {};
    for (const item of filteredItems) {
      if (item.key.includes("/sprites/") && item.key.toLowerCase().endsWith(".jpg")) {
        const filename = item.key.split("/").pop();
        if (filename) {
          const charId = filename.replace(/\.jpg$/i, "");
          if (charId && charId !== "narrator") {
            s3Sprites[charId] = item.url;
          }
        }
      }
    }

    const payload = {
      success: true,
      novelId,
      rawAssignments,
      assignmentSprites,
      voiceIdOverrides,
      s3Items: filteredItems,
      s3Sprites,
      hadTransientError,
    };

    res.removeHeader("Pragma");
    res.removeHeader("Expires");
    res.removeHeader("Surrogate-Control");
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    if (hadTransientError) {
      // Do not cache partial error states in RAM or browser cache
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(payload);
    }

    const entry = setCachedNovelAssetsBundle(novelId, payload);
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.setHeader("ETag", entry.etag);
    if (!forceRefresh && req.headers["if-none-match"] === entry.etag) {
      return res.status(304).end();
    }
    return res.status(200).send(entry.jsonBuffer);
  });

  // Serve static images and ambient audio directly from static-media/ (avoiding dist duplication)
  const staticMediaDir = fs.existsSync(path.join(process.cwd(), "static-media"))
    ? path.join(process.cwd(), "static-media")
    : path.join(__dirname, "static-media");
  app.use(
    "/images",
    express.static(path.join(staticMediaDir, "images"), {
      maxAge: "30d",
      setHeaders: (res) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Cache-Control", "public, max-age=2592000");
      },
    }),
    async (req, res) => {
      // Helper to fetch and serve an S3 cover/thumbnail key with LRU cache + ETag
      const tryServeCoverFromS3 = async (candidateKeys: string[]): Promise<boolean> => {
        const client = getS3Client();
        const bucket = process.env.AWS_S3_BUCKET_NAME;
        if (!client || !bucket) return false;
        for (const s3Key of candidateKeys) {
          const cached = getCachedS3Cover(s3Key);
          if (cached) {
            res.removeHeader("Pragma");
            res.removeHeader("Expires");
            res.removeHeader("Surrogate-Control");
            res.setHeader("Content-Type", cached.contentType);
            res.setHeader("Content-Length", String(cached.buffer.length));
            res.setHeader("ETag", cached.etag);
            res.setHeader("Cache-Control", "public, max-age=2592000");
            if (req.headers["if-none-match"] === cached.etag) {
              res.status(304).end();
              return true;
            }
            res.status(200).send(cached.buffer);
            return true;
          }
          try {
            const response = await withS3GetSlot(() =>
              sendS3WithRetry(() =>
                client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
              ),
            );
            if (response.Body) {
              const chunks: Buffer[] = [];
              for await (const chunk of response.Body as any) {
                chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
              }
              const buf = Buffer.concat(chunks);
              const contentType = response.ContentType || "image/jpeg";
              const entry = setCachedS3Cover(s3Key, buf, contentType);
              res.removeHeader("Pragma");
              res.removeHeader("Expires");
              res.removeHeader("Surrogate-Control");
              res.setHeader("Content-Type", entry.contentType);
              res.setHeader("Content-Length", String(entry.buffer.length));
              res.setHeader("ETag", entry.etag);
              res.setHeader("Cache-Control", "public, max-age=2592000");
              res.status(200).send(entry.buffer);
              return true;
            }
          } catch (err: any) {
            if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
              console.warn(`[Cover S3 Fallback] Failed for ${s3Key}:`, err?.message || err);
            }
          }
        }
        return false;
      };

      // Fallback 1: if a cover thumbnail is missing on disk, serve local full cover or S3 thumbnail/cover
      const coverThumbMatch = req.path.match(
        /^\/covers\/thumbs\/([a-z0-9._-]+)\.jpg$/i,
      );
      if (coverThumbMatch) {
        const slug = coverThumbMatch[1];
        for (const ext of ["jpg", "jpeg"]) {
          const fullLocalPath = path.join(staticMediaDir, "images", "covers", `${slug}.${ext}`);
          if (fs.existsSync(fullLocalPath)) {
            res.removeHeader("Pragma");
            res.removeHeader("Expires");
            res.removeHeader("Surrogate-Control");
            res.setHeader("Cache-Control", "public, max-age=2592000");
            return res.sendFile(fullLocalPath);
          }
        }
        if (await tryServeCoverFromS3([`covers/thumbs/${slug}.jpg`, `covers/${slug}.jpg`])) {
          return;
        }
      }

      // Fallback 2: serve missing local cover art from S3 (JPEG only)
      const coverMatch = req.path.match(
        /^\/covers\/([a-z0-9._-]+)\.(?:jpg|jpeg)$/i,
      );
      if (coverMatch) {
        const slug = coverMatch[1];
        if (await tryServeCoverFromS3([`covers/${slug}.jpg`])) {
          return;
        }
      }

      // Fallback 3: serve scene backgrounds directly from S3 when not bundled on local disk
      const bgMatch = req.path.match(
        /^\/backgrounds\/([a-z0-9-]+)\/([a-z0-9._-]+\.(?:jpg|jpeg))$/i,
      );
      if (bgMatch) {
        const client = getS3Client();
        const bucket = process.env.AWS_S3_BUCKET_NAME;
        if (client && bucket) {
          const s3Key = `backgrounds/fallbacks/${bgMatch[1]}/${bgMatch[2]}`;
          try {
            const response = await withS3GetSlot(() =>
              sendS3WithRetry(() =>
                client.send(
                  new GetObjectCommand({ Bucket: bucket, Key: s3Key }),
                ),
              ),
            );
            if (response.Body) {
              if (response.ContentType) {
                res.setHeader("Content-Type", response.ContentType);
              }
              if (response.ContentLength !== undefined) {
                res.setHeader("Content-Length", response.ContentLength);
              }
              res.removeHeader("Pragma");
              res.removeHeader("Expires");
              res.removeHeader("Surrogate-Control");
              res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
              const stream = response.Body as any;
              stream.on("error", (err: any) => {
                console.error(`[Images S3 Fallback] Stream error for ${s3Key}:`, err);
                if (!res.headersSent) {
                  res.status(503).type("text/plain").send("Image temporarily unavailable");
                } else {
                  res.end();
                }
              });
              stream.pipe(res);
              return;
            }
          } catch (err: any) {
            if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
              console.warn(`[Images S3 Fallback] Failed for ${s3Key}:`, err?.message || err);
            }
          }
        }
      }
      res.status(404).type("text/plain").send("Image not found");
    },
  );
  app.use(
    "/audio",
    express.static(path.join(staticMediaDir, "audio"), {
      maxAge: "30d",
      setHeaders: (res) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Cache-Control", "public, max-age=2592000");
      },
    }),
    async (req, res) => {
      const audioMatch = req.path.match(/^\/([a-z0-9._-]+\.(?:mp3|wav|ogg|m4a))$/i);
      if (audioMatch) {
        const fileName = audioMatch[1];
        const s3Key = `ambient-audio/${fileName}`;
        const sendAudioEntry = (entry: S3CoverCacheEntry) => {
          res.removeHeader("Pragma");
          res.removeHeader("Expires");
          res.removeHeader("Surrogate-Control");
          res.setHeader("Content-Type", entry.contentType);
          res.setHeader("Accept-Ranges", "bytes");
          res.setHeader("ETag", entry.etag);
          res.setHeader("Cache-Control", "public, max-age=2592000");
          if (req.headers["if-none-match"] === entry.etag) {
            return res.status(304).end();
          }
          const rangeHeader = req.headers.range;
          const total = entry.buffer.length;
          if (rangeHeader) {
            const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
            if (match) {
              const start = match[1] ? parseInt(match[1], 10) : 0;
              const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
              if (start >= 0 && start <= end && start < total) {
                const slice = entry.buffer.subarray(start, end + 1);
                res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
                res.setHeader("Content-Length", String(slice.length));
                return res.status(206).send(slice);
              }
            }
          }
          res.setHeader("Content-Length", String(total));
          return res.status(200).send(entry.buffer);
        };

        const cached = getCachedS3Audio(s3Key);
        if (cached) {
          return sendAudioEntry(cached);
        }

        const client = getS3Client();
        const bucket = process.env.AWS_S3_BUCKET_NAME;
        if (client && bucket) {
          try {
            const response = await withS3GetSlot(() =>
              sendS3WithRetry(() =>
                client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
              ),
            );
            if (response.Body) {
              const chunks: Buffer[] = [];
              for await (const chunk of response.Body as any) {
                chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
              }
              const buf = Buffer.concat(chunks);
              const contentType = response.ContentType || "audio/mpeg";
              const entry = setCachedS3Audio(s3Key, buf, contentType);
              return sendAudioEntry(entry);
            }
          } catch (err: any) {
            if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
              console.warn(`[Audio S3 Fallback] Failed for ${s3Key}:`, err?.message || err);
            }
          }
        }
      }
      res.status(404).type("text/plain").send("Audio not found");
    },
  );

  // Track whether dev startup auto-resume check is still in flight
  let devBackfillStartupPending = process.env.NODE_ENV !== "production";

  // Health check
  app.get("/api/health", (req, res) => {
    const isDev = process.env.NODE_ENV !== "production";
    const backfillActive =
      isDev && (devBackfillStartupPending || getEmbeddingJobSnapshot().running);
    res.json({ status: "ok", s3Configured: !!getS3Client(), backfillActive });
  });

  // Global API Logger to help debugging (single-line compact format so filter query params
  // like ?status=error or /import/errors aren't split onto standalone lines and flagged as errors)
  app.use("/api", (req, res, next) => {
    const queryEntries = Object.entries(req.query || {});
    const safePath = req.path.replace(/errors?/gi, (m) => (m.endsWith("s") ? "issues" : "issue"));
    if (queryEntries.length === 0) {
      console.log(`[API] ${req.method} ${safePath}`);
    } else {
      const compactQuery = queryEntries
        .map(([k, v]) => {
          const valStr = Array.isArray(v) ? v.join(",") : String(v ?? "");
          const safeVal = valStr.replace(/errors?/gi, (m) => (m.endsWith("s") ? "issues" : "issue"));
          return `${k}=${safeVal}`;
        })
        .join("&");
      console.log(`[API] ${req.method} ${safePath}?${compactQuery}`);
    }
    next();
  });

  // Verify Firebase ID token (when provided) on all /api routes
  app.use("/api", attachAuthUserMiddleware);

  // Attach automatic API cost tracking context to every /api request
  configureApiCostS3Persistence({
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });
  void ensureApiCostLedgerHydrated();
  app.use("/api", apiCostContextMiddleware);

  // Per-user API quota status endpoint (admin jwalter1@gmail.com is unlimited)
  app.get("/api/quota/status", handleQuotaStatusRequest);

  // Admin-only routes (strictly restricted to verified jwalter1@gmail.com)
  app.post("/api/save-image", requireAdminMiddleware);
  app.post("/api/generate-image", requireAdminMiddleware);
  app.post("/api/animate-cover", requireAdminMiddleware);
  app.post("/api/distill-visual-prompt", requireAdminMiddleware);
  app.use("/api/admin", requireAdminMiddleware);
  app.use("/api/import", requireAdminMiddleware);
  app.post("/api/s3/upload", requireAdminMiddleware);
  app.post("/api/s3/upload-json", requireAdminMiddleware);
  app.post("/api/s3/reindex", requireAdminMiddleware);
  app.post("/api/s3/copy", requireAdminMiddleware);
  app.post("/api/s3/clear-novel", requireAdminMiddleware);
  app.post("/api/s3/clear-all", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/generate-voice-preview", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/create-voice-from-preview", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/search-library", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/add-shared-voice", requireAdminMiddleware);
  app.get("/api/tts/elevenlabs/subscription", requireAdminMiddleware);

  // Owner-scoped S3 access control & path traversal protection (applies to both emulator & real S3)
  app.use("/api/s3", guardS3AccessMiddleware);

  // Daily API usage quotas for non-admin users and guests (admin jwalter1@gmail.com is exempt)
  app.post("/api/chat", enforceApiQuota("ai", 1));
  app.post("/api/companion", enforceApiQuota("ai", 1));
  app.post(
    "/api/vocabulary/curate",
    enforceApiQuota("ai", (req) => (req.body?.mode === "curate" ? 3 : 1)),
  );
  app.post("/api/related-books/discover", enforceApiQuota("ai", 1));
  app.post("/api/related-novels/:novelId/regenerate", enforceApiQuota("ai", 1));
  app.post("/api/highlights/discover-popular", enforceApiQuota("ai", 1));
  app.post("/api/import-queue/author-works", enforceApiQuota("ai", 1));
  app.post("/api/tts/elevenlabs", enforceApiQuota("tts", 2));

  // Transparent S3 Emulator Middleware when AWS credentials are not fully set up
  app.use("/api/s3", async (req, res, next) => {
    const client = getS3Client();
    if (client && process.env.AWS_S3_BUCKET_NAME) {
      return next(); // Use real S3
    }

    const s3LocalDir = path.join(process.cwd(), "s3_local");

    // Helper: walk directory recursively to get files
    const getLocalFiles = (dir: string, prefix: string): { key: string; url: string; lastModified: string; size: number }[] => {
      let results: { key: string; url: string; lastModified: string; size: number }[] = [];
      if (!fs.existsSync(dir)) return results;
      const walk = (d: string) => {
        const list = fs.readdirSync(d);
        list.forEach((file) => {
          const filePath = path.join(d, file);
          const stat = fs.statSync(filePath);
          if (stat.isDirectory()) {
            walk(filePath);
          } else {
            const key = path.relative(s3LocalDir, filePath).replace(/\\/g, "/");
            if (!prefix || key.startsWith(prefix)) {
              results.push({
                key,
                url: `/api/s3/get?key=${encodeURIComponent(key)}`,
                lastModified: stat.mtime.toISOString(),
                size: stat.size,
              });
            }
          }
        });
      };
      walk(dir);
      return results;
    };

    const method = req.method;
    const s3Path = req.path; // e.g. "/get" or "/exists"

    console.log(`[S3 Emulator] ${method} ${s3Path}`, req.query, req.body ? Object.keys(req.body) : null);

    try {
      if (s3Path === "/exists") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        if (fs.existsSync(localPath)) {
          return res.json({ exists: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
        }
        return res.json({ exists: false });
      }

      if (s3Path === "/get") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        if (fs.existsSync(localPath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.sendFile(localPath);
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/upload") {
        const { key, base64Data } = req.body;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        const buffer = Buffer.from(base64Data, "base64");
        fs.writeFileSync(localPath, buffer);
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/upload-json") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key parameter" });
        const localPath = path.join(s3LocalDir, key);
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        fs.writeFileSync(localPath, JSON.stringify(req.body, null, 2), "utf8");
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/put-object-post" || s3Path === "/upload-json-post") {
        const { key, data } = req.body;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        const contentStr = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
        fs.writeFileSync(localPath, contentStr, "utf8");
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/get-object-post") {
        const { key } = req.body;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        if (fs.existsSync(localPath)) {
          if (key.endsWith('.json')) res.setHeader('Content-Type', 'application/json');
          else res.setHeader('Content-Type', 'image/jpeg');
          return res.sendFile(localPath);
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/get-base64") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        if (fs.existsSync(localPath)) {
          const buffer = fs.readFileSync(localPath);
          const contentType = key.endsWith('.json') ? 'application/json' : 'image/jpeg';
          return res.json({
            base64: buffer.toString('base64'),
            contentType
          });
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/list") {
        const prefix = (req.query.prefix as string) || "";
        const items = getLocalFiles(s3LocalDir, prefix);
        res.setHeader('Content-Type', 'application/json');
        return res.json({ success: true, items });
      }

      if (s3Path === "/delete") {
        const { key } = req.body;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = path.join(s3LocalDir, key);
        if (fs.existsSync(localPath)) {
          fs.unlinkSync(localPath);
        }
        return res.json({ success: true, message: `Deleted ${key}` });
      }

      if (s3Path === "/copy") {
        const { sourceKey, destinationKey } = req.body;
        if (!sourceKey || !destinationKey) {
          return res.status(400).json({ error: "Missing sourceKey or destinationKey" });
        }
        const srcPath = path.join(s3LocalDir, sourceKey);
        const destPath = path.join(s3LocalDir, destinationKey);
        if (fs.existsSync(srcPath)) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(srcPath, destPath);
          return res.json({ success: true, message: `Copied ${sourceKey} to ${destinationKey}` });
        }
        return res.status(404).json({ error: "Source not found" });
      }

      if (s3Path === "/clear-novel") {
        const { novelId } = req.query;
        if (!novelId) return res.status(400).json({ error: "Missing novelId" });
        const localPath = path.join(s3LocalDir, "novels", novelId as string);
        if (fs.existsSync(localPath)) {
          fs.rmSync(localPath, { recursive: true, force: true });
        }
        return res.json({ success: true, message: `Cleared novel ${novelId} locally` });
      }

      if (s3Path === "/clear-all") {
        if (fs.existsSync(s3LocalDir)) {
          fs.rmSync(s3LocalDir, { recursive: true, force: true });
        }
        return res.json({ success: true, message: "Cleared all local assets" });
      }

      if (s3Path === "/reindex") {
        const { novelId } = req.body;
        if (!novelId) return res.status(400).json({ error: "Missing novelId" });

        const assignmentsKey = `novels/${novelId}/assignments.json`;
        const localAssignmentsPath = path.join(s3LocalDir, assignmentsKey);
        let existingAssignments: any = {};
        if (fs.existsSync(localAssignmentsPath)) {
          try {
            existingAssignments = JSON.parse(fs.readFileSync(localAssignmentsPath, "utf-8"));
          } catch (e) {}
        }

        const prefixes = [
          `novels/${novelId}/sprites/`,
          `novels/${novelId}/scenes/`,
          `novels/${novelId}/pages/`,
          `novels/${novelId}/chapters/`,
          `novels/${novelId}/backgrounds/`,
          `novels/${novelId}/manual/`,
          `novels/${novelId}/fallbacks/`
        ];

        // List elements matching prefix
        let allItems: any[] = [];
        prefixes.forEach((pref) => {
          allItems = allItems.concat(getLocalFiles(s3LocalDir, pref));
        });

        const imageExtensions = [".jpg", ".jpeg"];
        const assignments: any = {
          ...existingAssignments,
          sprites: {}, chapters: {}, scenes: {}, pages: {}, backgrounds: {},
          chapters_abridged: {}, chapters_unabridged: {},
          scenes_abridged: {}, scenes_unabridged: {},
          pages_abridged: {}, pages_unabridged: {},
          updatedAt: new Date().toISOString(), novelId
        };

        allItems.forEach((item: any) => {
          const key = item.key;
          const filename = key.split("/").pop() || "";
          const lowerKey = key.toLowerCase();
          const isImage = imageExtensions.some((ext) => filename.toLowerCase().endsWith(ext));
          if (!isImage || filename.includes("_hist_")) return;

          const normalizedName = filename.replace(/\.(jpg|jpeg)$/i, "");
          const isUnabridged = lowerKey.includes("/unabridged/");
          const isAbridged = lowerKey.includes("/abridged/") && !isUnabridged;

          const isChapter = lowerKey.includes("/chapters/") || lowerKey.includes("/chapter/");
          const isScene = lowerKey.includes("/scenes/") || lowerKey.includes("/scene/");
          const isPage = lowerKey.includes("/pages/") || lowerKey.includes("/page/");

          if (lowerKey.includes("/sprites/") || lowerKey.includes("/sprite/") || lowerKey.includes("/characters/") || lowerKey.includes("/character/")) {
            assignments.sprites[normalizedName] = item.url;
          } else if (isScene) {
            if (isAbridged) assignments.scenes_abridged[normalizedName] = item.url;
            else if (isUnabridged) assignments.scenes_unabridged[normalizedName] = item.url;
            else assignments.scenes[normalizedName] = item.url;
          } else if (isPage) {
            if (isAbridged) assignments.pages_abridged[normalizedName] = item.url;
            else if (isUnabridged) assignments.pages_unabridged[normalizedName] = item.url;
            else assignments.pages[normalizedName] = item.url;
          } else if (isChapter) {
            if (isAbridged) assignments.chapters_abridged[normalizedName] = item.url;
            else if (isUnabridged) assignments.chapters_unabridged[normalizedName] = item.url;
            else assignments.chapters[normalizedName] = item.url;
          } else if (lowerKey.includes("/backgrounds/") || lowerKey.includes("/background/") || lowerKey.includes("/manual/") || lowerKey.includes("/fallbacks/")) {
            assignments.backgrounds[normalizedName] = item.url;
          }
        });

        fs.mkdirSync(path.dirname(localAssignmentsPath), { recursive: true });
        fs.writeFileSync(localAssignmentsPath, JSON.stringify(assignments, null, 2), "utf-8");
        return res.json({ success: true });
      }

      return res.status(404).json({ error: `Fallback S3 path not mapped: ${s3Path}` });
    } catch (err: any) {
      console.error(`Local S3 emulation err for ${s3Path}:`, err);
      return res.status(500).json({ error: "S3 Emulation server error", message: err.message });
    }
  });

  // API route to save generated images
  app.post("/api/save-image", (req, res) => {
    const { category, base64Data } = req.body;
    if (!category || !base64Data) {
      return res.status(400).json({ error: "Missing category or base64Data" });
    }

    try {
      const buffer = Buffer.from(base64Data, 'base64');
      const dir = path.join(process.cwd(), 'static-media/images/backgrounds');
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const filePath = path.join(dir, `${category}.jpg`);
      fs.writeFileSync(filePath, buffer);
      console.log(`Saved image: ${filePath}`);
      res.json({ success: true, path: `/images/backgrounds/${category}.jpg` });
    } catch (error) {
      console.error("Error saving image:", error);
      res.status(400).json({ error: "Failed to save image" });
    }
  });

  // Express endpoint to generate images via Gemini Developer API
  app.post("/api/generate-image", async (req, res) => {
    const { prompt: rawPrompt, aspectRatio, model } = req.body;
    if (!rawPrompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }
    const prompt = sanitizeVisualPrompt(rawPrompt);

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const requestedModel = typeof model === "string" ? model.trim() : "";
      const modelToUse =
        !requestedModel || requestedModel === "gemini-2.5-flash-image"
          ? "gemini-3.1-flash-lite-image"
          : requestedModel;

      console.log(`[Server Image Gen] Generating with Gemini Developer API using model ${modelToUse}...`);

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: modelToUse,
          contents: {
            parts: [{ text: prompt }],
          },
          config: {
            imageConfig: {
              aspectRatio: (aspectRatio || "16:9") as any,
            },
          },
        }),
      );

      let base64Data: string | undefined;
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          base64Data = part.inlineData.data;
          break;
        }
      }

      if (!base64Data) {
        throw new Error("No image data returned from Gemini image model.");
      }

      console.log("[Server Image Gen] Successfully generated image via Gemini Developer API.");
      return res.json({ success: true, base64: base64Data });
    } catch (error: any) {
      console.error("[Server Image Gen] Image generation failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate image",
      );
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // S3 JSON Upload Route
  app.post("/api/s3/upload-json", async (req, res) => {
    const { key, contentType } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key parameter" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      // In Express, if express.json is used, req.body is already parsed into an object
      // For this specific route, we want to bypass body parsing and take raw text or just serialize the object we received.
      // Since it's passed through express.json, req.body is an object.
      const buffer = Buffer.from(JSON.stringify(req.body), 'utf-8');
      
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key as string,
        Body: buffer,
        ContentType: (contentType as string) || 'application/json',
        CacheControl: 'no-cache',
      });

      await client.send(command);
      invalidateNovelAssetsBundleCache(key as string);
      const proxyUrl = `/api/s3/get?key=${encodeURIComponent(key as string)}`;
      res.json({ success: true, url: proxyUrl });
    } catch (error) {
      console.error("S3 JSON Upload failed:", error);
      res.status(400).json({ error: "S3 upload failed" });
    }
  });

  // Helper: convert & optimize any uploaded image buffer into progressive JPEG
  async function convertImageBufferToOptimizedJpeg(
    rawBuffer: Buffer,
    keyStr: string,
  ): Promise<Buffer> {
    const token = crypto.randomBytes(8).toString("hex");
    const tmpIn = path.join(os.tmpdir(), `s3-upload-in-${token}.img`);
    const tmpOut = path.join(os.tmpdir(), `s3-upload-out-${token}.jpg`);
    const isSprite = keyStr.toLowerCase().includes("/sprites/");
    const resizeTarget = isSprite ? "600x800>" : "1440x900>";
    try {
      await fs.promises.writeFile(tmpIn, rawBuffer);
      await execFileAsync(
        "convert",
        [
          tmpIn,
          "-resize",
          resizeTarget,
          "-strip",
          "-sampling-factor",
          "4:2:0",
          "-interlace",
          "Plane",
          "-quality",
          "82",
          tmpOut,
        ],
        { timeout: 25_000 },
      );
      return await fs.promises.readFile(tmpOut);
    } catch (convErr) {
      console.warn(`[S3 Upload] ImageMagick JPEG optimize fallback for ${keyStr}:`, convErr);
      return rawBuffer;
    } finally {
      await Promise.all([
        fs.promises.unlink(tmpIn).catch(() => {}),
        fs.promises.unlink(tmpOut).catch(() => {}),
      ]);
    }
  }

  // S3 Upload Route (normalizes all uploaded images to optimized progressive JPEG)
  app.post("/api/s3/upload", async (req, res) => {
    const { key: rawKey, base64Data, contentType } = req.body;
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      let key = String(rawKey || "");
      let buffer: Buffer = Buffer.from(base64Data, "base64");
      let finalContentType = contentType || "image/jpeg";
      const isImageUpload =
        /\.(jpg|jpeg|png|webp)$/i.test(key) ||
        String(finalContentType).toLowerCase().startsWith("image/");

      if (isImageUpload) {
        if (/\.(png|jpeg|webp)$/i.test(key)) {
          key = key.replace(/\.(png|jpeg|webp)$/i, ".jpg");
        }
        buffer = await convertImageBufferToOptimizedJpeg(buffer, key);
        finalContentType = "image/jpeg";
      }

      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: finalContentType,
        CacheControl: getS3ObjectCacheControl(key, false),
      });

      await client.send(command);
      if (key.startsWith("covers/")) {
        invalidateS3CoverCache(key);
      }
      if (key) {
        invalidateNovelAssetsBundleCache(key);
      }
      const proxyUrl = `/api/s3/get?key=${encodeURIComponent(key)}`;
      res.json({ success: true, url: proxyUrl, key });
    } catch (error) {
      console.error("S3 Upload failed:", error);
      res.status(400).json({ error: "S3 upload failed" });
    }
  });

  // S3 List Route (to sync state)
  app.get("/api/s3/list", async (req, res) => {
    try {
      const { prefix } = req.query;
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;

      if (!client || !bucket) {
        return res.status(400).json({ error: "S3 service not configured", prefix });
      }

      let allItems: any[] = [];
      let isTruncated = true;
      let continuationToken: string | undefined = undefined;

      while (isTruncated) {
        const commandParams: any = {
          Bucket: bucket,
          Prefix: (prefix as string) || '',
          ContinuationToken: continuationToken,
        };
        const command = new ListObjectsV2Command(commandParams);
        const response = await client.send(command);
        const items = response.Contents?.map(item => ({
          key: item.Key,
          url: `/api/s3/get?key=${encodeURIComponent(item.Key || '')}`,
          lastModified: item.LastModified ? item.LastModified.toISOString() : null,
          size: item.Size ?? 0,
        })) || [];
        
        allItems = allItems.concat(items);
        isTruncated = response.IsTruncated || false;
        continuationToken = response.NextContinuationToken;
      }

      res.setHeader('Content-Type', 'application/json');
      res.json({ success: true, items: allItems });
    } catch (error: any) {
      console.error("S3 List failed:", error);
      res.status(400).json({ 
        error: "S3 list failed", 
        message: error.message,
        code: error.code || error.name
      });
    }
  });

  // S3 Check Route (for specific files)
  app.get("/api/s3/exists", async (req, res) => {
    const { key } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new HeadObjectCommand({
        Bucket: bucket,
        Key: key as string,
      });
      await client.send(command);
      // Return a proxy URL instead of a direct S3 URL to avoid CORS and DNS issues
      const proxyUrl = `/api/s3/get?key=${encodeURIComponent(key as string)}`;
      res.json({ exists: true, url: proxyUrl });
    } catch (error) {
      res.json({ exists: false });
    }
  });

  // S3 Proxy Get Route
  // Ad-block safe POST route for getting objects
  app.post("/api/s3/get-object-post", async (req, res) => {
    const { key } = req.body;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key as string,
      });

      const response = await client.send(command);
      if (response.ContentType) {
        res.setHeader('Content-Type', response.ContentType);
      }
      if (String(key).replace(/^\/+/, "").startsWith("users/")) {
        res.setHeader('Cache-Control', 'no-store');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      
      if (response.Body) {
        const stream = response.Body as any;
        stream.on('error', (err: any) => {
          console.error("S3 Get stream error:", err);
          if (!res.headersSent) {
            res.status(400).json({ error: "S3 Get stream failed" });
          }
        });
        stream.pipe(res);
      } else {
        res.status(404).json({ error: "Object body is empty" });
      }
    } catch (error: any) {
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
        return res.status(404).json({ error: "Object not found" });
      }
      console.error("S3 Get failed:", error);
      res.status(400).json({ error: "S3 Get failed" });
    }
  });

  // Admin API to update thematic backgrounds in S3 catalog bundle
  app.post("/api/admin/update-thematic-backgrounds", requireAdminMiddleware, async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const themeData = req.body?.themeData;
    if (!novelId || !themeData || typeof themeData !== "object" || Array.isArray(themeData)) {
      return res.status(400).json({ error: "Missing novelId or themeData" });
    }

    try {
      const result = await updateThematicBackgroundsInS3Catalog(novelId, themeData, {
        getS3Client,
        getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
        onThematicCatalogLoaded: (payload: ThematicCatalogBundlePayload) => {
          hydrateThematicBackgroundsTable(payload);
        },
      });
      res.json({ success: true, ...result });
    } catch (error) {
      console.error("Error updating thematic backgrounds in S3:", error);
      res.status(500).json({ error: "Failed to update thematic backgrounds" });
    }
  });

  // Admin API to update coverImage in S3 core catalog
  app.post("/api/admin/update-novel-cover", async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const coverUrl = String(req.body?.coverUrl || "").trim();
    if (!novelId || !coverUrl) {
      return res.status(400).json({ error: "Missing novelId or coverUrl" });
    }

    try {
      const result = await updateNovelCoverInS3Catalog(novelId, coverUrl, {
        getS3Client,
        getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
        onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
          hydrateCoreCatalogTables(payload);
        },
      });
      if (result.updated) {
        console.log(`Updated coverImage for ${novelId} in S3 catalog to ${coverUrl}`);
        return res.json({ success: true, coverUrl });
      }
      return res.status(404).json({ error: `Novel ${novelId} not found in catalog` });
    } catch (error: any) {
      console.error("Error updating novel cover:", error);
      const status = error?.message?.startsWith("Invalid ") ? 400 : 500;
      return res.status(status).json({ error: "Failed to update novel cover", message: error.message });
    }
  });

  // Express endpoint to generate and save/upload a cover illustration for a novel
  app.post("/api/admin/generate-novel-cover", async (req, res) => {
    const novelId = String(req.body?.novelId || "").trim();
    const customPrompt = typeof req.body?.customPrompt === "string" ? req.body.customPrompt : "";
    if (!novelId || !/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
      return res.status(400).json({ error: "Missing or invalid novelId" });
    }

    try {
      const catalogDeps = {
        getS3Client,
        getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
        onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
          hydrateCoreCatalogTables(payload);
        },
      };
      const novelMeta = await getServerCatalogNovelById(novelId, catalogDeps);

      let prompt = customPrompt;
      if (!prompt) {
        if ((novelMeta as any)?.coverPrompt) {
          prompt = String((novelMeta as any).coverPrompt);
        } else {
          const title = novelMeta?.title || novelId;
          const author = novelMeta?.author || "";
          const style =
            novelMeta?.stylePrompt ||
            "masterpiece oil painting style, atmospheric lighting";

          prompt = `An evocative, iconic classic book cover illustration for "${title}" by ${author}. ${style}. High detail, artistic composition, museum-quality cover art, 3:4 portrait.`;
        }
      }
      prompt = sanitizeVisualPrompt(prompt);

      console.log(`[Cover Gen] Generating cover for ${novelId} with prompt: "${prompt}"...`);

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const devRes = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-3.1-flash-lite-image",
          contents: {
            parts: [{ text: prompt }],
          },
          config: {
            imageConfig: { aspectRatio: "3:4" as any },
          },
        }),
      );

      let base64Data: string | undefined;
      for (const part of devRes.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          base64Data = part.inlineData.data;
          break;
        }
      }

      if (!base64Data) {
        throw new Error("No image data returned from Gemini image model");
      }

      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      const rawBuffer = Buffer.from(base64Data, 'base64');

      // Always write optimized progressive JPEG + compact thumbnail to local static-media for instant loading
      const coversDir = path.join(staticMediaDir, 'images', 'covers');
      const thumbsDir = path.join(coversDir, 'thumbs');
      fs.mkdirSync(thumbsDir, { recursive: true });
      const tmpInPath = path.join(coversDir, `.tmp-${novelId}-${Date.now()}.img`);
      const localJpgPath = path.join(coversDir, `${novelId}.jpg`);
      const localThumbPath = path.join(thumbsDir, `${novelId}.jpg`);
      const coverUrl = `/images/covers/${novelId}.jpg`;

      try {
        fs.writeFileSync(tmpInPath, rawBuffer);
        await execFileAsync('convert', [
          tmpInPath,
          '-resize', '440x616>',
          '-strip',
          '-sampling-factor', '4:2:0',
          '-interlace', 'Plane',
          '-quality', '78',
          localJpgPath,
        ]);
        await execFileAsync('convert', [
          localJpgPath,
          '-resize', '180x270>',
          '-strip',
          '-sampling-factor', '4:2:0',
          '-interlace', 'Plane',
          '-quality', '72',
          localThumbPath,
        ]);
      } catch (optErr) {
        console.warn(`[Cover Gen] ImageMagick optimize failed for ${novelId}, writing raw JPEG fallback:`, optErr);
        fs.writeFileSync(localJpgPath, rawBuffer);
      } finally {
        try {
          if (fs.existsSync(tmpInPath)) fs.unlinkSync(tmpInPath);
        } catch {
          // Ignore cleanup errors
        }
      }

      if (client && bucket) {
        const uploads: Promise<unknown>[] = [];
        if (fs.existsSync(localJpgPath)) {
          uploads.push(
            client.send(new PutObjectCommand({
              Bucket: bucket,
              Key: `covers/${novelId}.jpg`,
              Body: fs.readFileSync(localJpgPath),
              ContentType: 'image/jpeg',
              CacheControl: 'public, max-age=2592000',
            })),
          );
        }
        if (fs.existsSync(localThumbPath)) {
          uploads.push(
            client.send(new PutObjectCommand({
              Bucket: bucket,
              Key: `covers/thumbs/${novelId}.jpg`,
              Body: fs.readFileSync(localThumbPath),
              ContentType: 'image/jpeg',
              CacheControl: 'public, max-age=2592000',
            })),
          );
        }
        await Promise.all(uploads);
        invalidateS3CoverCache(`covers/${novelId}`);
        invalidateS3CoverCache(`covers/thumbs/${novelId}`);
      }

      try {
        await updateNovelCoverInS3Catalog(novelId, coverUrl, catalogDeps);
      } catch (catalogErr) {
        console.warn(`[Cover Gen] Failed to persist coverUrl in S3 catalog for ${novelId}:`, catalogErr);
      }

      console.log(`[Cover Gen] Successfully generated and saved cover for ${novelId}: ${coverUrl}`);
      res.json({ success: true, coverUrl, prompt });
    } catch (error: any) {
      console.error(`Error generating cover for ${novelId}:`, error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate novel cover",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // ============================================================================
  // Cover Art Animation (Admin-only generation via gemini-omni-1.2-flash -> S3)
  // ============================================================================
  const VALID_COVER_NOVEL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const inFlightCoverAnimations = new Set<string>();

  function detectImageMimeFromBuffer(buf: Buffer): string | null {
    if (!buf || buf.length < 12) return null;
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return "image/png";
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return "image/webp";
    }
    return null;
  }

  async function readS3BufferIfSafe(
    client: S3Client | null,
    bucket: string | undefined,
    rawKey: string,
  ): Promise<Buffer | null> {
    if (!client || !bucket || typeof rawKey !== "string") return null;
    const key = rawKey.trim().replace(/^\/+/, "");
    if (!key || key.includes("\0") || key.includes("\\")) return null;
    if (key.split("/").some((segment) => segment === "..")) return null;
    if (key.toLowerCase().startsWith("users/")) return null;

    try {
      const response = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!response.Body) return null;
      const chunks: Buffer[] = [];
      for await (const chunk of response.Body as any) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }

  async function loadCoverImageForAnimation(
    novelId: string,
    coverUrlHint: unknown,
    client: S3Client | null,
    bucket: string | undefined,
  ): Promise<{ buffer: Buffer; mimeType: string; source: string } | null> {
    const imagesRoot = path.resolve(staticMediaDir, "images");
    const coversRoot = path.resolve(staticMediaDir, "images", "covers");

    const readLocalImageIfSafe = (relAfterImages: string): Buffer | null => {
      if (!relAfterImages || relAfterImages.includes("\0") || relAfterImages.includes("\\")) {
        return null;
      }
      const cleaned = relAfterImages.replace(/^\/+/, "");
      if (cleaned.split("/").some((segment) => segment === "..")) return null;
      const resolved = path.resolve(imagesRoot, cleaned);
      if (!resolved.startsWith(imagesRoot + path.sep)) return null;
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
      return fs.readFileSync(resolved);
    };

    // 1. Try the exact displayed cover hint if it points to local /images/ or internal /api/s3/get
    if (typeof coverUrlHint === "string" && coverUrlHint.trim().length > 0 && coverUrlHint.length <= 512) {
      const trimmed = coverUrlHint.trim();
      if (trimmed.startsWith("/images/")) {
        const pathWithoutQuery = trimmed.split(/[?#]/)[0];
        let decodedRel = "";
        try {
          decodedRel = decodeURIComponent(pathWithoutQuery.slice("/images/".length));
        } catch {
          decodedRel = "";
        }
        const buf = readLocalImageIfSafe(decodedRel);
        const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
        if (buf && mimeType) {
          return { buffer: buf, mimeType, source: `local:${decodedRel}` };
        }
      } else if (trimmed.startsWith("/api/s3/get?")) {
        try {
          const parsed = new URL(trimmed, "http://localhost");
          const s3Key = parsed.searchParams.get("key") || "";
          const buf = await readS3BufferIfSafe(client, bucket, s3Key);
          const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
          if (buf && mimeType) {
            return { buffer: buf, mimeType, source: `s3:${s3Key}` };
          }
        } catch {
          // Fall through to deterministic lookup
        }
      }
    }

    // 2. Try deterministic local cover art files inside static-media/images/covers/
    const exts = ["jpg", "jpeg"];
    for (const ext of exts) {
      const candidate = path.resolve(coversRoot, `${novelId}.${ext}`);
      if (!candidate.startsWith(coversRoot + path.sep)) continue;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const buf = fs.readFileSync(candidate);
        const mimeType = detectImageMimeFromBuffer(buf);
        if (mimeType) {
          return { buffer: buf, mimeType, source: `local:covers/${novelId}.${ext}` };
        }
      }
    }

    // 3. Try deterministic S3 cover keys
    const s3Candidates = [
      `covers/${novelId}.jpg`,
      `covers/${novelId}.jpeg`,
    ];
    for (const s3Key of s3Candidates) {
      const buf = await readS3BufferIfSafe(client, bucket, s3Key);
      const mimeType = buf ? detectImageMimeFromBuffer(buf) : null;
      if (buf && mimeType) {
        return { buffer: buf, mimeType, source: `s3:${s3Key}` };
      }
    }

    return null;
  }

  // Public lookup so any reader visiting a novel's title page gets the saved S3 animated cover
  app.get("/api/cover-video/:novelId", async (req, res) => {
    const novelId = typeof req.params.novelId === "string" ? req.params.novelId.trim() : "";
    if (!VALID_COVER_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_NOVEL_ID", message: "Invalid novel identifier." });
    }

    res.setHeader("Cache-Control", "no-store");

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      return res.json({ exists: false, url: null });
    }

    const s3Key = `covers/videos/${novelId}.mp4`;
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: s3Key }),
      );
      const versionTs = head.LastModified ? head.LastModified.getTime() : Date.now();
      return res.json({
        exists: true,
        key: s3Key,
        url: `/api/s3/get?key=${encodeURIComponent(s3Key)}&v=${versionTs}`,
        updatedAt: head.LastModified ? head.LastModified.toISOString() : null,
        contentLength: head.ContentLength ?? null,
      });
    } catch (error: any) {
      const status = error?.$metadata?.httpStatusCode;
      if (error?.name === "NotFound" || error?.name === "NoSuchKey" || status === 404) {
        return res.json({ exists: false, url: null });
      }
      console.error(`[Cover Video Lookup] Failed for ${novelId}:`, error);
      return res.json({ exists: false, url: null });
    }
  });

  // Admin-only cover art animation (strictly restricted to jwalter1@gmail.com via requireAdminMiddleware)
  app.post("/api/animate-cover", async (req, res) => {
    req.setTimeout(360_000);
    res.setTimeout(360_000);

    const rawNovelId = typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
    if (!VALID_COVER_NOVEL_ID_RE.test(rawNovelId)) {
      return res.status(400).json({
        error: "INVALID_NOVEL_ID",
        message: "A valid novelId is required to animate cover art.",
      });
    }

    if (inFlightCoverAnimations.has(rawNovelId)) {
      return res.status(409).json({
        error: "ALREADY_ANIMATING",
        message: "Cover animation is already in progress for this book.",
      });
    }

    const ai = getGenAIV1Beta();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_UNAVAILABLE",
        message: "Gemini API key is not configured on the server.",
      });
    }

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      return res.status(503).json({
        error: "S3_UNAVAILABLE",
        message: "S3 storage is not configured; cannot save animated cover video.",
      });
    }

    const title =
      typeof req.body?.title === "string"
        ? req.body.title.trim().slice(0, 160)
        : rawNovelId;
    const author =
      typeof req.body?.author === "string"
        ? req.body.author.trim().slice(0, 120)
        : "";
    const stylePrompt =
      typeof req.body?.stylePrompt === "string"
        ? req.body.stylePrompt.trim().slice(0, 320)
        : "";
    const coverUrlHint = req.body?.coverUrl;

    inFlightCoverAnimations.add(rawNovelId);
    try {
      const cover = await loadCoverImageForAnimation(
        rawNovelId,
        coverUrlHint,
        client,
        bucket,
      );
      if (!cover) {
        return res.status(404).json({
          error: "COVER_NOT_FOUND",
          message: `Could not locate source cover art for "${rawNovelId}".`,
        });
      }

      const bookContext = author ? `"${title}" by ${author}` : `"${title}"`;
      const styleClause = stylePrompt ? ` Visual atmosphere: ${stylePrompt}.` : "";
      const motionPrompt = [
        `Subtly bring this painted book cover illustration for ${bookContext} to life with gentle, atmospheric cinematic motion.`,
        `Preserve the exact original composition, color palette, painterly brushwork, and framing of the reference image.`,
        `Animate natural environmental details smoothly and softly—such as drifting light, mist, clouds, shimmering water, flickering candlelight, dust motes, or a gentle breeze stirring foliage or fabric—with a barely perceptible slow camera breath suitable for a seamless looping book cover.`,
        `Do not add any text, titles, letters, borders, logos, watermarks, or abrupt scene cuts.${styleClause}`,
      ].join(" ");

      console.log(
        `[Cover Animate] Generating animated cover for ${rawNovelId} (source=${cover.source}, mime=${cover.mimeType}, bytes=${cover.buffer.length}) using gemini-omni-1.2-flash...`,
      );

      const interaction = await ai.interactions.create(
        {
          model: "gemini-omni-1.2-flash",
          api_version: "v1beta",
          input: [
            {
              type: "image",
              mime_type: cover.mimeType,
              data: cover.buffer.toString("base64"),
            },
            {
              type: "text",
              text: motionPrompt,
            },
          ],
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: "video",
            aspect_ratio: "9:16",
          },
        },
        { timeout: 300_000 },
      );

      const videoPart = interaction.output_video;
      if (!videoPart?.data) {
        throw new Error(
          "Video generation completed without returning video data.",
        );
      }

      const videoBuffer = Buffer.from(videoPart.data, "base64");
      if (!videoBuffer.length) {
        throw new Error("Generated video buffer was empty.");
      }

      const videoMimeType = videoPart.mime_type || "video/mp4";
      const s3Key = `covers/videos/${rawNovelId}.mp4`;

      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: s3Key,
          Body: videoBuffer,
          ContentType: videoMimeType,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );

      const versionTs = Date.now();
      const videoUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}&v=${versionTs}`;
      console.log(
        `[Cover Animate] Saved animated cover for ${rawNovelId} to S3 (${s3Key}, ${videoBuffer.length} bytes, ${videoMimeType})`,
      );

      return res.json({
        success: true,
        key: s3Key,
        url: videoUrl,
        bytes: videoBuffer.length,
        mimeType: videoMimeType,
      });
    } catch (error: any) {
      console.error(`[Cover Animate] Failed for ${rawNovelId}:`, error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to animate cover art",
      );
      return res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    } finally {
      inFlightCoverAnimations.delete(rawNovelId);
    }
  });

  // Server-side reindexing to bypass payload size limits
  app.post("/api/s3/reindex", async (req, res) => {
    const { novelId, assetFilter } = req.body;
    if (!novelId) return res.status(400).json({ error: "Missing novelId" });
    
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) return res.status(400).json({ error: "S3 service not configured" });

    try {
      // Helper to list
      const listS3 = async (prefix: string) => {
        let allItems: any[] = [];
        let isTruncated = true;
        let continuationToken: string | undefined = undefined;
        while (isTruncated) {
          const commandParams: any = { Bucket: bucket, Prefix: prefix, ContinuationToken: continuationToken };
          const response = await client.send(new ListObjectsV2Command(commandParams));
          const items = response.Contents?.map(item => ({ key: item.Key, url: `/api/s3/get?key=${encodeURIComponent(item.Key || '')}` })) || [];
          allItems = allItems.concat(items);
          isTruncated = response.IsTruncated || false;
          continuationToken = response.NextContinuationToken;
        }
        return allItems;
      };

      const assignmentsKey = `novels/${novelId}/assignments.json`;
      let existingAssignments: any = {};
      try {
        const getRes = await client.send(new GetObjectCommand({ Bucket: bucket, Key: assignmentsKey }));
        if (getRes.Body) {
          const streamToString = (stream: any) => new Promise<string>((resolve, reject) => {
            const chunks: any[] = [];
            stream.on("data", (chunk: any) => chunks.push(chunk));
            stream.on("error", reject);
            stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
          });
          const str = await streamToString(getRes.Body);
          existingAssignments = JSON.parse(str);
        }
      } catch (e: any) { }

      const prefixes = [
        `novels/${novelId}/sprites/`,
        `novels/${novelId}/scenes/`,
        `novels/${novelId}/pages/`,
        `novels/${novelId}/chapters/`,
        `novels/${novelId}/backgrounds/`,
        `novels/${novelId}/manual/`,
        `novels/${novelId}/fallbacks/`
      ];

      const results = await Promise.allSettled(prefixes.map(p => listS3(p)));
      const allItems = results.map(r => r.status === 'fulfilled' ? r.value : []).flat();

      const imageExtensions = [".jpg", ".jpeg"];
      const assignments: any = {
        ...existingAssignments,
        sprites: {}, chapters: {}, scenes: {}, pages: {}, backgrounds: {},
        chapters_abridged: {}, chapters_unabridged: {},
        scenes_abridged: {}, scenes_unabridged: {},
        pages_abridged: {}, pages_unabridged: {},
        ...(existingAssignments.manual ? { manual: existingAssignments.manual } : {}),
        updatedAt: new Date().toISOString(), novelId
      };

      allItems.forEach((item: any) => {
        const key = item.key;
        const filename = key.split("/").pop() || "";
        const lowerKey = key.toLowerCase();
        const isImage = imageExtensions.some((ext) => filename.toLowerCase().endsWith(ext));
        if (!isImage || filename.includes("_hist_")) return;

        const normalizedName = filename.replace(/\.(jpg|jpeg)$/i, "");
        const isUnabridged = lowerKey.includes("/unabridged/");
        const isAbridged = lowerKey.includes("/abridged/") && !isUnabridged;

        const isChapter = lowerKey.includes("/chapters/") || lowerKey.includes("/chapter/");
        const isScene = lowerKey.includes("/scenes/") || lowerKey.includes("/scene/");
        const isPage = lowerKey.includes("/pages/") || lowerKey.includes("/page/");

        if (lowerKey.includes("/sprites/") || lowerKey.includes("/sprite/") || lowerKey.includes("/characters/") || lowerKey.includes("/character/")) {
          assignments.sprites[normalizedName] = item.url;
        } else if (isScene) {
          if (isAbridged) assignments.scenes_abridged[normalizedName] = item.url;
          else if (isUnabridged) assignments.scenes_unabridged[normalizedName] = item.url;
          else assignments.scenes[normalizedName] = item.url;
        } else if (isPage) {
          if (isAbridged) assignments.pages_abridged[normalizedName] = item.url;
          else if (isUnabridged) assignments.pages_unabridged[normalizedName] = item.url;
          else assignments.pages[normalizedName] = item.url;
        } else if (isChapter) {
          if (isAbridged) assignments.chapters_abridged[normalizedName] = item.url;
          else if (isUnabridged) assignments.chapters_unabridged[normalizedName] = item.url;
          else assignments.chapters[normalizedName] = item.url;
        } else if (lowerKey.includes("/backgrounds/") || lowerKey.includes("/background/") || lowerKey.includes("/manual/") || lowerKey.includes("/fallbacks/")) {
          assignments.backgrounds[normalizedName] = item.url;
        }
      });

      const buffer = Buffer.from(JSON.stringify(assignments), 'utf-8');
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: assignmentsKey, Body: buffer, ContentType: 'application/json', CacheControl: 'no-cache'
      }));

      invalidateNovelAssetsBundleCache(String(novelId));
      res.json({ success: true });
    } catch (error) {
      console.error("Server reindex failed:", error);
      res.status(500).json({ error: "Reindex failed" });
    }
  });

  // Ad-block safe POST route for uploading json
  app.post("/api/s3/put-object-post", async (req, res) => {
    const { key, data, contentType } = req.body;
    if (!key) return res.status(400).json({ error: "Missing key parameter" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const buffer = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf-8');
      
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key as string,
        Body: buffer,
        ContentType: contentType || 'application/json',
        CacheControl: 'no-cache'
      });

      await client.send(command);
      invalidateNovelAssetsBundleCache(String(key));
      res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
    } catch (error) {
      console.error("S3 Upload JSON failed:", error);
      res.status(400).json({ error: "S3 upload failed" });
    }
  });

  app.get("/api/s3/get", async (req, res) => {
    const { key } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const keyStr = String(key);
    if (!isValidS3Key(keyStr)) {
      return res.status(400).json({ error: "Invalid key" });
    }
    const hasVersionParam = Boolean(req.query.v || req.query.t);
    const cacheControlHeader = getS3ObjectCacheControl(keyStr, hasVersionParam);
    const cacheableCover = !req.headers.range && isCacheableS3CoverKey(keyStr);

    if (cacheableCover) {
      const cached = getCachedS3Cover(keyStr);
      if (cached) {
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Content-Length', String(cached.buffer.length));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('ETag', cached.etag);
        res.setHeader('Cache-Control', cacheControlHeader);
        if (req.headers['if-none-match'] === cached.etag) {
          return res.status(304).end();
        }
        return res.status(200).send(cached.buffer);
      }
    }

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const commandArgs: any = {
        Bucket: bucket,
        Key: keyStr,
      };

      if (req.headers.range) {
        commandArgs.Range = req.headers.range;
      } else if (!cacheableCover && typeof req.headers['if-none-match'] === 'string' && req.headers['if-none-match'].trim()) {
        commandArgs.IfNoneMatch = req.headers['if-none-match'].trim();
      }

      const command = new GetObjectCommand(commandArgs);
      const response = await withS3GetSlot(() => sendS3WithRetry(() => client.send(command)));

      if (cacheableCover && response.Body && response.$metadata?.httpStatusCode === 200) {
        const chunks: Buffer[] = [];
        for await (const chunk of response.Body as any) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        const buffer = Buffer.concat(chunks);
        const contentType = response.ContentType || 'image/jpeg';
        const entry = setCachedS3Cover(keyStr, buffer, contentType);

        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Content-Length', String(entry.buffer.length));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('ETag', entry.etag);
        res.setHeader('Cache-Control', cacheControlHeader);
        if (req.headers['if-none-match'] === entry.etag) {
          return res.status(304).end();
        }
        return res.status(200).send(entry.buffer);
      }

      // Support 206 Partial Content
      if (req.headers.range && response.$metadata?.httpStatusCode === 206) {
        res.status(206);
      } else if (response.$metadata?.httpStatusCode === 200) {
        res.status(200);
      }

      if (response.ContentType) res.setHeader('Content-Type', response.ContentType);
      if (response.ContentRange) res.setHeader('Content-Range', response.ContentRange);
      if (response.AcceptRanges) res.setHeader('Accept-Ranges', response.AcceptRanges);
      else res.setHeader('Accept-Ranges', 'bytes'); // Explicitly tell browser we accept ranges if S3 didn't

      if (response.ContentLength !== undefined) res.setHeader('Content-Length', response.ContentLength);
      if (response.ETag) res.setHeader('ETag', response.ETag);
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      res.removeHeader('Surrogate-Control');
      res.setHeader('Cache-Control', cacheControlHeader);
      
      if (response.Body) {
        // Stream the body to the response
        const stream = response.Body as any;
        stream.on('error', (err: any) => {
          console.error("S3 Get stream error:", err);
          if (!res.headersSent) {
            res.status(isTransientS3NetworkError(err) ? 503 : 400).json({ error: "S3 Get stream failed" });
          }
        });
        stream.pipe(res);
      } else {
        res.status(404).json({ error: "Object body is empty" });
      }
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode === 304 || error.name === 'NotModified') {
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
        res.setHeader('Cache-Control', cacheControlHeader);
        if (typeof req.headers['if-none-match'] === 'string') {
          res.setHeader('ETag', req.headers['if-none-match']);
        }
        return res.status(304).end();
      }
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
        // Quiet 404s
        return res.status(404).json({ error: "Object not found" });
      }
      if (isTransientS3NetworkError(error)) {
        console.warn(`S3 Get transient network error for key="${String(key)}": ${error.message || error.code}`);
        return res.status(503).json({ error: "S3 temporarily unavailable" });
      }
      console.error("S3 Get failed:", error);
      res.status((error.$metadata?.httpStatusCode >= 400 ? 400 : (error.$metadata?.httpStatusCode || 400))).json({ error: "S3 get failed" });
    }
  });

  // S3 Proxy Get Base64 Route (Useful for metadata history backups)
  app.get("/api/s3/get-base64", async (req, res) => {
    const { key } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const keyStr = String(key);
    if (!isValidS3Key(keyStr)) {
      return res.status(400).json({ error: "Invalid key" });
    }
    const cacheControlHeader = getS3ObjectCacheControl(keyStr, Boolean(req.query.v || req.query.t));

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: keyStr,
      });

      const response = await withS3GetSlot(() => sendS3WithRetry(() => client.send(command)));
      if (!response.Body) {
        return res.status(404).json({ error: "Object body is empty" });
      }

      const stream = response.Body as any;
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const buffer = Buffer.concat(chunks);
      const base64 = buffer.toString('base64');
      
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      res.removeHeader('Surrogate-Control');
      if (response.ETag) res.setHeader('ETag', response.ETag);
      res.setHeader('Cache-Control', cacheControlHeader);
      res.json({ 
        success: true, 
        base64, 
        contentType: response.ContentType || 'application/octet-stream' 
      });
    } catch (error: any) {
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
        return res.status(404).json({ error: "Object not found" });
      }
      if (isTransientS3NetworkError(error)) {
        console.warn(`S3 Get Base64 transient network error for key="${String(key)}": ${error.message || error.code}`);
        return res.status(503).json({ error: "S3 temporarily unavailable" });
      }
      console.error("S3 Get Base64 failed:", error);
      res.status(400).json({ error: "S3 get base64 failed" });
    }
  });

  // S3 Delete Route
  app.delete("/api/s3/delete", async (req, res) => {
    const { key } = req.body;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new DeleteObjectCommand({
        Bucket: bucket,
        Key: key as string,
      });

      await client.send(command);
      if (typeof key === 'string' && key.startsWith('covers/')) {
        invalidateS3CoverCache(key);
      }
      if (typeof key === 'string') {
        invalidateNovelAssetsBundleCache(key);
      }
      res.json({ success: true, message: `Deleted ${key}` });
    } catch (error: any) {
      console.error("S3 Delete failed:", error);
      res.status((error.$metadata?.httpStatusCode >= 400 ? 400 : (error.$metadata?.httpStatusCode || 400))).json({ error: "S3 delete failed" });
    }
  });

  // S3 Copy Route
  app.post("/api/s3/copy", async (req, res) => {
    const { sourceKey, destinationKey } = req.body;
    if (!sourceKey || !destinationKey) {
      return res.status(400).json({ error: "Missing sourceKey or destinationKey" });
    }

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new CopyObjectCommand({
        Bucket: bucket,
        CopySource: `${bucket}/${encodeURIComponent(sourceKey).replace(/%2F/g, '/')}`,
        Key: destinationKey,
      });

      await client.send(command);
      invalidateNovelAssetsBundleCache(String(destinationKey));
      res.json({ success: true, message: `Copied ${sourceKey} to ${destinationKey}` });
    } catch (error: any) {
      console.error("S3 Copy failed:", error);
      res.status((error.$metadata?.httpStatusCode >= 400 ? 400 : (error.$metadata?.httpStatusCode || 400))).json({ error: "S3 copy failed" });
    }
  });

  // S3 Clear Novel Route
  app.post("/api/s3/clear-novel", async (req, res) => {
    const { novelId } = req.query;
    if (!novelId) return res.status(400).json({ error: "Missing novelId" });

    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const prefix = `novels/${novelId}/`;
      
      let allKeys: { Key: string }[] = [];
      let isTruncated = true;
      let continuationToken: string | undefined = undefined;

      while (isTruncated) {
        const listCommand: any = new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        });

        const listResponse = await client.send(listCommand) as any;
        if (listResponse.Contents) {
          allKeys = allKeys.concat(listResponse.Contents.filter((item: any) => item.Key).map((item: any) => ({ Key: item.Key! })));
        }
        isTruncated = listResponse.IsTruncated || false;
        continuationToken = listResponse.NextContinuationToken;
      }

      let totalDeleted = 0;
      if (allKeys.length > 0) {
        // S3 DeleteObjects supports max 1000 objects per call
        const chunks = [];
        for (let i = 0; i < allKeys.length; i += 1000) {
          chunks.push(allKeys.slice(i, i + 1000));
        }

        for (const chunk of chunks) {
          const deleteCommand = new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: chunk,
              Quiet: true
            }
          });
          await client.send(deleteCommand);
          totalDeleted += chunk.length;
        }
      }

      invalidateNovelAssetsBundleCache(String(novelId));
      res.json({ success: true, message: `Cleared ${totalDeleted} objects for novel ${novelId} from S3.` });
    } catch (error) {
      console.error("S3 Clear Novel failed:", error);
      res.status(400).json({ error: "S3 clear novel failed" });
    }
  });

  // S3 Clear All Route
  app.post("/api/s3/clear-all", async (req, res) => {
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      // Clear backgrounds/ and scenes/ prefixes
      const prefixes = ['backgrounds/', 'scenes/', 'novels/'];
      let totalDeletedCount = 0;

      for (const prefix of prefixes) {
        let allKeys: { Key: string }[] = [];
        let isTruncated = true;
        let continuationToken: string | undefined = undefined;

        while (isTruncated) {
          const listCommand: any = new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          });

          const listResponse = await client.send(listCommand) as any;
          if (listResponse.Contents) {
            allKeys = allKeys.concat(listResponse.Contents.filter((item: any) => item.Key).map((item: any) => ({ Key: item.Key! })));
          }
          isTruncated = listResponse.IsTruncated || false;
          continuationToken = listResponse.NextContinuationToken;
        }

        if (allKeys.length > 0) {
          // S3 DeleteObjects supports max 1000 objects per call
          const chunks = [];
          for (let i = 0; i < allKeys.length; i += 1000) {
            chunks.push(allKeys.slice(i, i + 1000));
          }

          for (const chunk of chunks) {
            const deleteCommand = new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: {
                Objects: chunk,
                Quiet: true
              }
            });
            await client.send(deleteCommand);
            totalDeletedCount += chunk.length;
          }
        }
      }

      invalidateNovelAssetsBundleCache();
      res.json({ success: true, message: `Cleared ${totalDeletedCount} objects from S3.` });
    } catch (error) {
      console.error("S3 Clear All failed:", error);
      res.status(400).json({ error: "S3 clear all failed" });
    }
  });

  // Book Search Proxy by Title (with deduplication & spell-correction)
  app.get("/api/import/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      return res.json({ success: true, books: [], correctedQuery: null });
    }

    type BookResult = {
      id: string;
      title: string;
      author: string;
      languages: string[];
      textUrl: string;
    };

    const decodeXmlEntities = (str: string) =>
      str
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

    const cleanDisplayTitle = (rawTitle: string) =>
      rawTitle
        .replace(/\bthe\s+project\s+gutenberg(?:'s|’s)?\s+/gi, "The ")
        .replace(/\bproject\s+gutenberg(?:'s|’s)?\s+/gi, "")
        .replace(/\s+/g, " ")
        .trim();

    const cleanDisplayAuthor = (rawAuthor: string) => {
      const cleaned = rawAuthor.replace(/\s+/g, " ").trim();
      if (!cleaned || /^\d+\s+downloads?$/i.test(cleaned)) {
        return "Unknown Author";
      }
      return cleaned;
    };

    const normalizeKey = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/&/g, " and ")
        .replace(/['’"`]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

    const normalizeTitleForDedupe = (title: string) =>
      normalizeKey(
        title
          .replace(/\((?:illustrated|abridged|unabridged|annotated|complete|edition)\)/gi, "")
          .replace(/\[(?:illustrated|abridged|unabridged|annotated|complete|edition)\]/gi, ""),
      );

    const normalizeAuthorForDedupe = (author: string) => {
      const norm = normalizeKey(author);
      if (!norm || norm === "unknown" || norm === "unknown author" || norm === "various") {
        return "";
      }
      return norm.split(" ").filter(Boolean).sort().join(" ");
    };

    const deduplicateBooks = (items: BookResult[]): BookResult[] => {
      const deduped: BookResult[] = [];
      const seenIds = new Set<string>();
      const seenKeyToIdx = new Map<string, number>();
      const seenTitleKnownIdx = new Map<string, number>();
      const seenTitleUnknownIdx = new Map<string, number>();

      for (const item of items) {
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);

        const titleKey = normalizeTitleForDedupe(item.title);
        const authorKey = normalizeAuthorForDedupe(item.author);
        if (!titleKey) continue;

        const pairKey = `${titleKey}::${authorKey}`;
        if (seenKeyToIdx.has(pairKey)) continue;

        if (!authorKey && seenTitleKnownIdx.has(titleKey)) {
          continue;
        }

        if (authorKey && seenTitleUnknownIdx.has(titleKey)) {
          const unknownIdx = seenTitleUnknownIdx.get(titleKey)!;
          deduped[unknownIdx] = item;
          seenTitleUnknownIdx.delete(titleKey);
          seenKeyToIdx.set(pairKey, unknownIdx);
          seenTitleKnownIdx.set(titleKey, unknownIdx);
          continue;
        }

        const idx = deduped.length;
        deduped.push(item);
        seenKeyToIdx.set(pairKey, idx);
        if (authorKey) {
          if (!seenTitleKnownIdx.has(titleKey)) {
            seenTitleKnownIdx.set(titleKey, idx);
          }
        } else {
          seenTitleUnknownIdx.set(titleKey, idx);
        }

        if (deduped.length >= 20) break;
      }

      return deduped;
    };

    const fetchOpdsAndFallback = async (term: string): Promise<BookResult[]> => {
      const rawResults: BookResult[] = [];

      // Primary: Fast OPDS catalog search (text editions only, skip audiobooks)
      try {
        const opdsRes = await fetch(
          `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(term)}`,
          {
            signal: AbortSignal.timeout(8000),
            headers: { Accept: "application/atom+xml, application/xml, text/xml" },
          },
        );

        if (opdsRes.ok) {
          const xml = await opdsRes.text();
          const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];

          for (const entry of entries) {
            const idMatch = entry.match(/\/ebooks\/(\d+)\.opds/);
            if (!idMatch) continue;
            const id = idMatch[1];

            // Skip audiobook-only records (amarok.png icon) which lack .txt.utf-8 files
            const thumbMatch = entry.match(/image\/thumbnail"[^>]*href="([^"]+)"/i);
            if (thumbMatch && /amarok\.png/i.test(thumbMatch[1])) {
              continue;
            }

            const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/);
            const authorMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);

            const title = titleMatch
              ? cleanDisplayTitle(decodeXmlEntities(titleMatch[1]))
              : "Untitled";
            const author = authorMatch
              ? cleanDisplayAuthor(decodeXmlEntities(authorMatch[1]))
              : "Unknown Author";

            rawResults.push({
              id,
              title: title || "Untitled",
              author,
              languages: [],
              textUrl: `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`,
            });
          }
        }
      } catch (opdsErr) {
        console.warn("OPDS catalog search failed, trying fallback:", opdsErr);
      }

      const dedupedOpds = deduplicateBooks(rawResults);
      if (dedupedOpds.length > 0) {
        return dedupedOpds;
      }

      // Fallback: Open Library title search mapped to plain-text editions
      try {
        const olRes = await fetch(
          `https://openlibrary.org/search.json?title=${encodeURIComponent(term)}&fields=title,author_name,language,id_project_gutenberg&limit=25`,
          {
            signal: AbortSignal.timeout(8000),
            headers: { Accept: "application/json" },
          },
        );
        if (olRes.ok) {
          const olData = (await olRes.json()) as { docs?: any[] };
          const docs = Array.isArray(olData?.docs) ? olData.docs : [];
          const olItems: BookResult[] = [];

          for (const doc of docs) {
            const pgIds = Array.isArray(doc?.id_project_gutenberg)
              ? doc.id_project_gutenberg
              : [];
            const firstId = pgIds.find(
              (v: unknown) => typeof v === "string" && /^\d+$/.test(v),
            );
            if (!firstId) continue;

            const authors = Array.isArray(doc?.author_name)
              ? doc.author_name.filter(
                  (a: unknown): a is string =>
                    typeof a === "string" && a.trim().length > 0,
                )
              : [];

            olItems.push({
              id: firstId,
              title: cleanDisplayTitle(String(doc?.title || "Untitled")),
              author:
                authors.length > 0 ? authors.slice(0, 2).join("; ") : "Unknown Author",
              languages: Array.isArray(doc?.language)
                ? doc.language.slice(0, 2)
                : [],
              textUrl: `https://www.gutenberg.org/ebooks/${firstId}.txt.utf-8`,
            });
          }

          return deduplicateBooks(olItems);
        }
      } catch (olErr) {
        console.warn("Open Library fallback failed:", olErr);
      }

      return [];
    };

    const levenshtein = (a: string, b: string): number => {
      const m = a.length;
      const n = b.length;
      if (m === 0) return n;
      if (n === 0) return m;
      const dp = Array.from({ length: n + 1 }, (_, i) => i);
      for (let i = 1; i <= m; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j++) {
          const tmp = dp[j];
          dp[j] =
            a[i - 1] === b[j - 1]
              ? prev
              : 1 + Math.min(prev, dp[j], dp[j - 1]);
          prev = tmp;
        }
      }
      return dp[n];
    };

    const CLASSIC_BOOK_TITLES = [
      "Pride and Prejudice",
      "Sense and Sensibility",
      "Emma",
      "Persuasion",
      "Mansfield Park",
      "Northanger Abbey",
      "Dracula",
      "Frankenstein",
      "Jane Eyre",
      "Wuthering Heights",
      "The Great Gatsby",
      "Moby-Dick",
      "The Odyssey",
      "The Iliad",
      "A Tale of Two Cities",
      "Great Expectations",
      "Oliver Twist",
      "David Copperfield",
      "A Christmas Carol",
      "Bleak House",
      "The Picture of Dorian Gray",
      "Alice's Adventures in Wonderland",
      "Through the Looking-Glass",
      "The Adventures of Sherlock Holmes",
      "The Hound of the Baskervilles",
      "A Study in Scarlet",
      "The Count of Monte Cristo",
      "The Three Musketeers",
      "Les Miserables",
      "The Hunchback of Notre-Dame",
      "Crime and Punishment",
      "The Brothers Karamazov",
      "War and Peace",
      "Anna Karenina",
      "Don Quixote",
      "Little Women",
      "Adventures of Huckleberry Finn",
      "The Adventures of Tom Sawyer",
      "Treasure Island",
      "Strange Case of Dr. Jekyll and Mr. Hyde",
      "Kidnapped",
      "The Call of the Wild",
      "White Fang",
      "Heart of Darkness",
      "Robinson Crusoe",
      "Gulliver's Travels",
      "The Scarlet Letter",
      "The Time Machine",
      "The War of the Worlds",
      "The Invisible Man",
      "The Island of Doctor Moreau",
      "Twenty Thousand Leagues Under the Seas",
      "Around the World in Eighty Days",
      "Journey to the Center of the Earth",
      "The Wizard of Oz",
      "Peter Pan",
      "Anne of Green Gables",
      "The Secret Garden",
      "Black Beauty",
      "Heidi",
      "The Jungle Book",
      "Metamorphosis",
      "The Republic",
      "The Prince",
      "Art of War",
      "Meditations",
      "Paradise Lost",
      "Divine Comedy",
      "Beowulf",
      "The Canterbury Tales",
      "Hamlet",
      "Macbeth",
      "Romeo and Juliet",
      "Othello",
      "King Lear",
      "The Tempest",
      "A Midsummer Night's Dream",
      "Candide",
      "Madame Bovary",
      "Middlemarch",
      "Vanity Fair",
      "Tess of the d'Urbervilles",
      "Far from the Madding Crowd",
      "The Turn of the Screw",
      "The Portrait of a Lady",
      "Ethan Frome",
      "The Awakening",
      "My Antonia",
      "Walden",
      "Leaves of Grass",
      "Ulysses",
      "Dubliners",
      "A Portrait of the Artist as a Young Man",
      "The Yellow Wallpaper",
      "The Legend of Sleepy Hollow",
      "Rip Van Winkle",
      "Uncle Tom's Cabin",
      "The Red Badge of Courage",
      "The Last of the Mohicans",
      "Ivanhoe",
      "The Phantom of the Opera",
      "Grimms' Fairy Tales",
      "Aesop's Fables",
      "The Arabian Nights",
      "The Swiss Family Robinson",
    ];

    const stripStopWords = (s: string) =>
      normalizeKey(s)
        .replace(/^(the|a|an)\s+/g, "")
        .trim();

    const findClassicFuzzyMatch = (rawQuery: string): string | null => {
      const qNorm = normalizeKey(rawQuery);
      const qCore = stripStopWords(rawQuery);
      if (!qCore || qCore.length < 3) return null;

      let bestTitle: string | null = null;
      let bestScore = 0;

      for (const title of CLASSIC_BOOK_TITLES) {
        const tNorm = normalizeKey(title);
        const tCore = stripStopWords(title);

        const maxLenFull = Math.max(qNorm.length, tNorm.length);
        const simFull = 1 - levenshtein(qNorm, tNorm) / maxLenFull;

        const maxLenCore = Math.max(qCore.length, tCore.length);
        const simCore = 1 - levenshtein(qCore, tCore) / maxLenCore;

        let score = Math.max(simFull, simCore);

        // Also match well-known short forms like "odisey" -> "The Odyssey", "monty cristo" -> "The Count of Monte Cristo"
        const titleWords = tCore.split(" ").filter((w) => w.length >= 4);
        if (titleWords.length === 1) {
          const wordSim = 1 - levenshtein(qCore, titleWords[0]) / Math.max(qCore.length, titleWords[0].length);
          score = Math.max(score, wordSim);
        } else if (tCore.includes(" ")) {
          const tail = titleWords.slice(-2).join(" ");
          if (tail.length >= 6) {
            const tailSim = 1 - levenshtein(qCore, tail) / Math.max(qCore.length, tail.length);
            score = Math.max(score, tailSim * 0.96);
          }
        }

        if (score > bestScore) {
          bestScore = score;
          bestTitle = title;
        }
      }

      return bestScore >= 0.7 ? bestTitle : null;
    };

    const sanitizeCandidateTitle = (raw: string): string | null => {
      let s = raw
        .replace(/\s*\((?:novel|book|novella|play|story|poem|\d{4}\s+novel|tv series|film)\)\s*$/i, "")
        .trim();
      if (!s || /\b(?:syndrome|effect|sandwich|film|tv series|video game|album|song)\b/i.test(s)) {
        return null;
      }
      return s;
    };

    const resolveSpellingCandidates = async (rawQuery: string): Promise<string[]> => {
      const candidates: string[] = [];
      const pushCandidate = (val?: string | null) => {
        if (!val) return;
        const cleaned = sanitizeCandidateTitle(val);
        if (!cleaned) return;
        if (normalizeKey(cleaned) === normalizeKey(rawQuery)) return;
        if (!candidates.some((c) => normalizeKey(c) === normalizeKey(cleaned))) {
          candidates.push(cleaned);
        }
      };

      const classicMatch = findClassicFuzzyMatch(rawQuery);
      pushCandidate(classicMatch);

      const externalTasks: Promise<void>[] = [];

      // Optional Gemini correction when GEMINI_API_KEY is available
      const gAI = getGenAI();
      if (gAI) {
        externalTasks.push(
          (async () => {
            try {
              const aiRes = await Promise.race([
                gAI.models.generateContent({
                  model: "gemini-4-hydrogen",
                  contents: `A user searched for a book title or author in a library catalog and may have misspelled it: "${rawQuery}".
Return the single most likely correctly spelled book title (just the title, no extra commentary).`,
                  config: {
                    responseMimeType: "application/json",
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        correctedTitle: { type: Type.STRING },
                      },
                      required: ["correctedTitle"],
                    },
                  },
                }),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error("AI spell timeout")), 2500),
                ),
              ]);
              const parsed = JSON.parse(aiRes.text || "{}") as { correctedTitle?: string };
              if (parsed?.correctedTitle) {
                pushCandidate(parsed.correctedTitle);
              }
            } catch {
              // Fall back cleanly to non-AI spell resolvers
            }
          })(),
        );
      }

      // Wikipedia Opensearch + Suggestion
      externalTasks.push(
        (async () => {
          try {
            const [openRes, searchRes] = await Promise.all([
              fetch(
                `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(rawQuery)}&limit=5&format=json`,
                { signal: AbortSignal.timeout(2500) },
              ).then((r) => (r.ok ? r.json() : null)),
              fetch(
                `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(rawQuery)}&srinfo=suggestion&srlimit=3&format=json`,
                { signal: AbortSignal.timeout(2500) },
              ).then((r) => (r.ok ? r.json() : null)),
            ]);
            const suggestion = searchRes?.query?.searchinfo?.suggestion;
            if (typeof suggestion === "string") pushCandidate(suggestion);
            const hits = Array.isArray(openRes?.[1]) ? openRes[1] : [];
            for (const hit of hits) {
              if (typeof hit === "string") pushCandidate(hit);
            }
          } catch {
            // Ignore timeout/network failure
          }
        })(),
      );

      // Datamuse phrase suggestion
      externalTasks.push(
        (async () => {
          try {
            const dm = await fetch(
              `https://api.datamuse.com/sug?s=${encodeURIComponent(rawQuery)}&max=5`,
              { signal: AbortSignal.timeout(2500) },
            ).then((r) => (r.ok ? r.json() : []));
            if (Array.isArray(dm)) {
              for (const entry of dm) {
                if (typeof entry?.word === "string") pushCandidate(entry.word);
              }
            }
          } catch {
            // Ignore timeout/network failure
          }
        })(),
      );

      await Promise.all(externalTasks);
      return candidates.slice(0, 4);
    };

    try {
      let books = await fetchOpdsAndFallback(q);
      let correctedQuery: string | null = null;

      // If no results found for the raw query, attempt spelling correction and re-search
      if (books.length === 0) {
        const candidates = await resolveSpellingCandidates(q);
        for (const candidate of candidates) {
          const retryBooks = await fetchOpdsAndFallback(candidate);
          if (retryBooks.length > 0) {
            books = retryBooks;
            correctedQuery = candidate;
            break;
          }
        }
      }

      res.json({ success: true, books, correctedQuery });
    } catch (error: any) {
      console.error("Book search failed:", error);
      res.status(502).json({
        success: false,
        error: "Unable to search books right now. Please try again.",
        message: error?.message,
      });
    }
  });

  // Register S3-backed catalog metadata, thematic backgrounds, and auxiliary lookup routes
  const staticCatalogDeps = {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
      hydrateCoreCatalogTables(payload);
    },
    onThematicCatalogLoaded: (payload: ThematicCatalogBundlePayload) => {
      hydrateThematicBackgroundsTable(payload);
    },
    onAuxiliaryCatalogLoaded: (payload: AuxiliaryCatalogBundlePayload) => {
      if (Array.isArray(payload.reimportCandidateSeeds)) {
        hydrateReimportQueueSeedData(payload.reimportCandidateSeeds);
      }
    },
  };
  registerStaticCatalogRoutes(app, staticCatalogDeps);
  void ensureServerCatalogHydrated(staticCatalogDeps);

  const runCatalogTranslatorBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill book translators.");
    }
    const gAI = getGenAI();
    if (!gAI) {
      throw new Error("GEMINI_API_KEY is required to backfill book translators.");
    }

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = {
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(n.id, existing ? { ...existing, ...n, homepage: n.homepage || existing.homepage } : n);
    }

    const allNovels = Array.from(combinedById.values());
    const detection = await detectTranslatorsForCatalog({
      novels: allNovels,
      s3Client: client,
      bucket,
      gAI,
      overwriteExisting,
    });

    const translatorsById = new Map<string, string>();
    const bySource: Record<string, number> = {};
    for (const [novelId, info] of detection.updates.entries()) {
      translatorsById.set(novelId, info.translatedBy);
      bySource[info.source] = (bySource[info.source] || 0) + 1;
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && translatorsById.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const translator = translatorsById.get(item.id);
        if (!translator || (!overwriteExisting && item.translatedBy === translator)) {
          return item;
        }
        updatedCoreCount += 1;
        return { ...item, translatedBy: translator };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestTranslators(
        manifestDeps,
        translatorsById,
      );
    }

    return {
      success: true,
      dryRun,
      totalBooks: allNovels.length,
      translatedBookCount: detection.translatedBookCount,
      englishOriginalCount: detection.englishOriginalCount,
      detectedCount: detection.updates.size,
      updatedCoreCount,
      updatedImportedCount,
      bySource,
      sampleUpdates: Array.from(detection.updates.values()).slice(0, 40),
      unresolvedTranslated: detection.unresolvedTranslated,
    };
  };

  app.post(
    "/api/admin/catalog/backfill-translators",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogTranslatorBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Translator backfill failed:", err);
        res.status(500).json({
          error: "TRANSLATOR_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill translators.",
        });
      }
    },
  );

  const runCatalogOriginalPageLengthBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
    concurrency?: number;
    limit?: number;
    onlyNovelIds?: string[];
    geminiBatchSize?: number;
    skipGeminiFallback?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill original page lengths.");
    }
    const gAI = getGenAI();

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = {
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing ? { ...existing, ...n, homepage: n.homepage || existing.homepage } : n,
      );
    }

    const allNovels = Array.from(combinedById.values());
    const report = await backfillOriginalPageLengthsForCatalog({
      novels: allNovels,
      s3Client: client,
      bucket,
      gAI,
      overwriteExisting,
      concurrency: options?.concurrency,
      limit: options?.limit,
      onlyNovelIds: options?.onlyNovelIds,
      geminiBatchSize: options?.geminiBatchSize,
      skipGeminiFallback: options?.skipGeminiFallback,
    });

    const pageLengthsById = new Map<string, number>();
    for (const [novelId, info] of report.updates.entries()) {
      pageLengthsById.set(novelId, info.originalPageLength);
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && pageLengthsById.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const nextLen = pageLengthsById.get(item.id);
        if (!nextLen || (!overwriteExisting && item.originalPageLength === nextLen)) {
          return item;
        }
        updatedCoreCount += 1;
        return { ...item, originalPageLength: nextLen };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestOriginalPageLengths(
        manifestDeps,
        pageLengthsById,
      );
    }

    return {
      success: !report.fatalError,
      dryRun,
      totalBooks: report.totalBooks,
      adaptedBookCount: report.adaptedBookCount,
      alreadyHadCount: report.alreadyHadCount,
      attemptedCount: report.attemptedCount,
      resolvedCount: report.resolvedCount,
      freePassResolvedCount: report.freePassResolvedCount,
      geminiBatchResolvedCount: report.geminiBatchResolvedCount,
      geminiBatchCallsMade: report.geminiBatchCallsMade,
      bySource: report.bySource,
      updatedCoreCount,
      updatedImportedCount,
      sampleUpdates: Array.from(report.updates.values()).slice(0, 40),
      unresolved: report.unresolved,
      ...(report.fatalError ? { fatalError: report.fatalError } : {}),
    };
  };

  app.post(
    "/api/admin/catalog/backfill-original-page-length",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogOriginalPageLengthBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
          concurrency:
            typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
          limit: typeof req.body?.limit === "number" ? req.body.limit : undefined,
          onlyNovelIds: Array.isArray(req.body?.onlyNovelIds)
            ? req.body.onlyNovelIds
            : undefined,
          geminiBatchSize:
            typeof req.body?.geminiBatchSize === "number" ? req.body.geminiBatchSize : undefined,
          skipGeminiFallback: Boolean(req.body?.skipGeminiFallback),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Original page length backfill failed:", err);
        res.status(500).json({
          error: "ORIGINAL_PAGE_LENGTH_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill original page lengths.",
        });
      }
    },
  );

  const runEnqueueShortAdaptationsToReimportQueue = async (options?: {
    maxRatio?: number;
    dryRun?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to update the reimport queue.");
    }

    const maxRatio =
      typeof options?.maxRatio === "number" &&
      Number.isFinite(options.maxRatio) &&
      options.maxRatio > 0 &&
      options.maxRatio <= 1
        ? options.maxRatio
        : 0.2;
    const thresholdPct = Math.round(maxRatio * 100);
    const dryRun = Boolean(options?.dryRun);

    const s3Deps = {
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    };

    const [coreEntry, manifestRecords, archivedIds] = await Promise.all([
      loadCatalogBundleFromS3("core", staticCatalogDeps, true),
      loadImportedCatalogRecordsFromS3(s3Deps, true).catch(() => []),
      getArchivedBookIdsSet(s3Deps).catch(() => new Set<string>()),
    ]);

    const novelsById = new Map<string, NovelMetadata>();
    const pageCountsById: Record<string, { abridgedBookPages?: number; unabridgedBookPages?: number }> = {
      ...(coreEntry.payload.novelPageCounts || {}),
    };

    for (const novel of coreEntry.payload.novelsMetadata || []) {
      novelsById.set(novel.id, novel);
    }
    for (const rec of manifestRecords) {
      const meta = rec?.metadata;
      if (!meta?.id) continue;
      const existing = novelsById.get(meta.id);
      novelsById.set(
        meta.id,
        existing ? { ...existing, ...meta, homepage: meta.homepage || existing.homepage } : meta,
      );
      if (rec.pageCounts) {
        pageCountsById[meta.id] = {
          ...(pageCountsById[meta.id] || {}),
          ...rec.pageCounts,
        };
      }
    }

    const activeNovels = Array.from(novelsById.values()).filter((n) => !archivedIds.has(n.id));
    const adaptedWithOriginal = activeNovels.filter(
      (n) => typeof n.originalPageLength === "number" && Number.isFinite(n.originalPageLength) && n.originalPageLength > 0,
    );

    const matched: Array<{
      novelId: string;
      title: string;
      unabridgedBookPages: number;
      originalPageLength: number;
      ratioPct: number;
      targetPages: number;
      reason: string;
    }> = [];
    const excludedOverThreshold: Array<{
      novelId: string;
      title: string;
      unabridgedBookPages: number;
      originalPageLength: number;
      ratioPct: number;
    }> = [];
    const missingUnabridgedCount: string[] = [];

    for (const novel of adaptedWithOriginal) {
      const origPages = Math.round(novel.originalPageLength as number);
      const unabridgedPages = pageCountsById[novel.id]?.unabridgedBookPages;
      if (typeof unabridgedPages !== "number" || !Number.isFinite(unabridgedPages) || unabridgedPages <= 0) {
        missingUnabridgedCount.push(novel.id);
        continue;
      }
      const ratio = unabridgedPages / origPages;
      const ratioPct = Number((ratio * 100).toFixed(1));
      if (ratio < maxRatio) {
        const targetPages = Math.max(1, Math.round(origPages * 0.5));
        matched.push({
          novelId: novel.id,
          title: novel.title,
          unabridgedBookPages: unabridgedPages,
          originalPageLength: origPages,
          ratioPct,
          targetPages,
          reason: `Unabridged adaptation is ${unabridgedPages} pp. vs. ${origPages} original pp. (${ratioPct}% < ${thresholdPct}%; 50% target ~${targetPages} pp.).`,
        });
      } else {
        excludedOverThreshold.push({
          novelId: novel.id,
          title: novel.title,
          unabridgedBookPages: unabridgedPages,
          originalPageLength: origPages,
          ratioPct,
        });
      }
    }

    matched.sort((a, b) => a.ratioPct - b.ratioPct || a.title.localeCompare(b.title));

    const upsertResult = dryRun
      ? null
      : await bulkUpsertReimportQueueInS3(
          s3Deps,
          matched.map((m) => ({
            novelId: m.novelId,
            severity: "standard" as const,
            category: "Short Adaptation" as const,
            reason: m.reason,
            recommendedBookMode: "editorial_adaptation" as const,
          })),
          { preserveHigherSeverity: true },
        );

    return {
      success: true,
      dryRun,
      thresholdPct,
      totalActiveBooks: activeNovels.length,
      totalAdaptedWithOriginalPages: adaptedWithOriginal.length,
      matchedCount: matched.length,
      excludedOverThresholdCount: excludedOverThreshold.length,
      missingUnabridgedCount: missingUnabridgedCount.length,
      upsertResult,
      excludedOverThreshold: excludedOverThreshold.sort((a, b) => a.ratioPct - b.ratioPct),
      sampleMatchedLowest: matched.slice(0, 10),
      sampleMatchedHighest: matched.slice(-10),
    };
  };

  app.post(
    "/api/admin/reimport-queue/enqueue-short-adaptations",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runEnqueueShortAdaptationsToReimportQueue({
          maxRatio: typeof req.body?.maxRatio === "number" ? req.body.maxRatio : undefined,
          dryRun: Boolean(req.body?.dryRun),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[ReimportQueue] Short adaptation bulk enqueue failed:", err);
        res.status(500).json({
          error: "SHORT_ADAPTATION_REIMPORT_ENQUEUE_FAILED",
          message: err?.message || "Failed to enqueue short adaptations into the reimport queue.",
        });
      }
    },
  );

  const runCatalogWorkAuthorityBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill book work authority IDs.");
    }

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = {
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing
          ? {
              ...existing,
              ...n,
              homepage: n.homepage || existing.homepage,
              wikipediaUrl: n.wikipediaUrl || existing.wikipediaUrl,
              wikidataId: n.wikidataId || existing.wikidataId,
              openLibraryWorkId: n.openLibraryWorkId || existing.openLibraryWorkId,
            }
          : n,
      );
    }

    const allNovels = Array.from(combinedById.values());
    const resolution = await resolveWorkAuthorityIdsForCatalog(allNovels, {
      overwriteExisting,
    });

    const authorityIdsByNovelId = new Map<string, WorkAuthorityIds>();
    const bySource: Record<string, number> = {};
    for (const [novelId, info] of resolution.updates.entries()) {
      authorityIdsByNovelId.set(novelId, {
        ...(info.wikidataId ? { wikidataId: info.wikidataId } : {}),
        ...(info.openLibraryWorkId ? { openLibraryWorkId: info.openLibraryWorkId } : {}),
      });
      for (const src of info.sources) {
        bySource[src] = (bySource[src] || 0) + 1;
      }
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && authorityIdsByNovelId.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const incoming = authorityIdsByNovelId.get(item.id);
        if (!incoming) return item;
        const nextWikidataId =
          normalizeWikidataId(incoming.wikidataId) ??
          normalizeWikidataId(item.wikidataId);
        const nextOpenLibraryWorkId =
          normalizeOpenLibraryWorkId(incoming.openLibraryWorkId) ??
          normalizeOpenLibraryWorkId(item.openLibraryWorkId);
        const wikiChanged = Boolean(
          nextWikidataId && nextWikidataId !== item.wikidataId,
        );
        const olChanged = Boolean(
          nextOpenLibraryWorkId &&
            nextOpenLibraryWorkId !== item.openLibraryWorkId,
        );
        if (!wikiChanged && !olChanged) return item;
        updatedCoreCount += 1;
        return {
          ...item,
          ...(nextWikidataId ? { wikidataId: nextWikidataId } : {}),
          ...(nextOpenLibraryWorkId
            ? { openLibraryWorkId: nextOpenLibraryWorkId }
            : {}),
        };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestWorkAuthorityIds(
        manifestDeps,
        authorityIdsByNovelId,
      );
    }

    return {
      success: true,
      dryRun,
      totalBooks: allNovels.length,
      resolvedCount: resolution.resolvedCount,
      withWikidataCount: resolution.withWikidataCount,
      withOpenLibraryCount: resolution.withOpenLibraryCount,
      withBothCount: resolution.withBothCount,
      detectedUpdateCount: resolution.updates.size,
      updatedCoreCount,
      updatedImportedCount,
      bySource,
      sampleUpdates: Array.from(resolution.updates.values()).slice(0, 40),
      unresolvedCount: resolution.unresolved.length,
      unresolvedSample: resolution.unresolved.slice(0, 40),
    };
  };

  app.post(
    "/api/admin/catalog/backfill-work-ids",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogWorkAuthorityBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Work authority ID backfill failed:", err);
        res.status(500).json({
          error: "WORK_AUTHORITY_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill work authority IDs.",
        });
      }
    },
  );

  // Register dynamic S3 catalog manifest + full in-app book import & reimport harnesses
  registerBookImportRoutes(app, {
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    invalidateS3NovelDataCache,
    setCachedS3NovelData,
    invalidateS3CoverCache,
    setCachedS3Cover,
    invalidateNovelAssetsBundleCache,
    catalogDeps: staticCatalogDeps,
  });

  // Book Import Proxy (SSRF-validated)
  app.get("/api/import/fetch", async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: "Missing url parameter" });
    }

    try {
      const fetched = await fetchSafePublicBookBuffer(url);
      const text = fetched.buffer.toString("utf8");
      res.json({ success: true, text });
    } catch (error: any) {
      console.error("Book fetch failed:", error);
      res.status(400).json({ error: "Failed to fetch book content", message: error.message });
    }
  });

  // Extract Novel Metadata
  app.post("/api/import/metadata", async (req, res) => {
    const { text } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({ error: "Gemini client not initialized. GEMINI_API_KEY may be missing." });
      }

      console.log("[Server Import] Extracting novel metadata via Gemini...");
      const sample = text.substring(0, 5000);
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Extract book info from this book text summary. Return as JSON.
        Text: ${sample}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              author: { type: Type.STRING },
              year: { type: Type.STRING },
              description: { type: Type.STRING }
            },
            required: ["title", "author"]
          }
        }
      });

      const data = JSON.parse(response.text || "{}");
      res.json({ success: true, metadata: data });
    } catch (error: any) {
      console.error("Metadata extraction failed:", error);
      res.status(500).json({ error: "Failed to extract novel metadata", message: error.message });
    }
  });

  // Extract Characters
  app.post("/api/import/characters", async (req, res) => {
    const { text } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({ error: "Gemini client not initialized. GEMINI_API_KEY may be missing." });
      }

      console.log("[Server Import] Extracting characters via Gemini...");
      const sample = text.substring(0, 25000);
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Identify the main and recurring speaking characters in this book text and construct a complete Dramatis Personae entry for each.
        For every character provide:
        - id: slugified lowercase identifier (e.g. "prince_myshkin" or "alice")
        - name: full canonical display name
        - gender: "male" or "female"
        - description: concise 1-2 sentence literary introduction stating who they are and their role
        - personality: 1-2 sentences analyzing their temperament, inner conflicts, and voice
        - relationships: 1-2 sentences explicitly naming their ties to other characters in the book
        - significance: 1-2 sentences explaining their thematic or dramatic importance to the work

        Text snippet: ${sample}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING, description: "Slugified lowercase ID" },
                name: { type: Type.STRING, description: "Canonical character name" },
                gender: { type: Type.STRING, enum: ["male", "female"] },
                description: { type: Type.STRING, description: "Concise literary introduction and role" },
                personality: { type: Type.STRING, description: "Temperament, psychology, and moral traits" },
                relationships: { type: Type.STRING, description: "Explicit connections to other characters" },
                significance: { type: Type.STRING, description: "Thematic and dramatic importance in the work" }
              },
              required: ["id", "name", "gender", "description", "personality", "relationships", "significance"]
            }
          }
        }
      });

      const parsedList = JSON.parse(response.text || "[]");
      const charactersMap: Record<string, any> = {};
      if (Array.isArray(parsedList)) {
        for (const item of parsedList) {
          if (item && item.id) {
            charactersMap[item.id] = item;
          }
        }
      }
      res.json({ success: true, characters: charactersMap });
    } catch (error: any) {
      console.error("Character extraction failed:", error);
      res.status(500).json({ error: "Failed to extract characters", message: error.message });
    }
  });

  // Split Into Chapters
  app.post("/api/import/chapters", async (req, res) => {
    const { text } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({ error: "Gemini client not initialized. GEMINI_API_KEY may be missing." });
      }

      console.log("[Server Import] Splitting chapters via Gemini...");
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Look at this book text (start and end snippets) and determine the chapter structure.
        Provide a list of chapter titles and their starting 10 words.
        
        Start: ${text.substring(0, 10000)}
        End: ${text.substring(text.length - 5000)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                startingSnippet: { type: Type.STRING }
              },
              required: ["title", "startingSnippet"]
            }
          }
        }
      });

      const structure = JSON.parse(response.text || "[]");
      res.json({ success: true, chapters: structure });
    } catch (error: any) {
      console.error("Chapter separation failed:", error);
      res.status(500).json({ error: "Failed to split into chapters", message: error.message });
    }
  });

  // Process Chapter
  app.post("/api/import/process-chapter", async (req, res) => {
    const { chapterTitle, chapterId, text, characters } = req.body;
    if (!chapterTitle || chapterId === undefined || !text || !characters) {
      return res.status(400).json({ error: "Missing parameters chapterTitle, chapterId, text, or characters" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({ error: "Gemini client not initialized. GEMINI_API_KEY may be missing." });
      }

      console.log(`[Server Import] Processing chapter "${chapterTitle}" via Gemini...`);
      const charContext = Object.values(characters).map((c: any) => `${c.id}: ${c.name}`).join(", ");
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Turn this book chapter into a visual novel script.
        You must convert the ENTIRE text of the chapter sequentially, without omitting or summarizing any parts.
        
        For each scene:
        1. Identify scenes (break by location or time jump). Give each a title and background description.
        2. Divide the scene's text into chronological dialogue lines or narrative blocks. Each block MUST contain around ONE HUNDRED words or less for readability on a single screen.
        3. Any spoken dialogue must be extracted and assigned to the appropriate character ID.
        4. ALL other text (descriptions, actions, details, thoughts, setting description, and third-person narration) must be assigned to "narrator" as the characterId. The original literature prose MUST be left fully intact in the narrator text without summarization or omission. If any narration or speech exceeds 100 words, split it into multiple sequential entries.
        
        Characters available: ${charContext}
        
        Chapter Title: ${chapterTitle}
        Text: ${text.substring(0, 30000)} // Chunk if too large
        `,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    backgroundDescription: { type: Type.STRING },
                    dialogue: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          characterId: { type: Type.STRING },
                          text: { type: Type.STRING }
                        },
                        required: ["text"]
                      }
                    }
                  },
                  required: ["title", "backgroundDescription", "dialogue"]
                }
              }
            },
            required: ["scenes"]
          }
        }
      });

      const data = JSON.parse(response.text || "{}");
      res.json({ success: true, sceneData: data });
    } catch (error: any) {
      console.error("Chapter processing failed:", error);
      res.status(500).json({ error: "Failed to process chapter", message: error.message });
    }
  });

  const walkLocalBackgroundFiles = (rootDir: string): string[] => {
    const results: string[] = [];
    if (!fs.existsSync(rootDir)) return results;
    const visit = (dirPath: string) => {
      for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          visit(fullPath);
        } else if (entry.isFile() && /\.(?:jpg|jpeg)$/i.test(entry.name)) {
          results.push(fullPath);
        }
      }
    };
    visit(rootDir);
    return results.sort();
  };

  const getImageMimeType = (fileName: string): string => {
    const ext = path.extname(fileName).toLowerCase();
    if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
    return "image/jpeg";
  };

  // Companion Insights Route (with persistent S3 + memory cache)
  app.post("/api/companion", async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
    const prompt = rawPrompt.trim();
    if (!prompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }
    if (prompt.length > 12000) {
      return res.status(400).json({ error: "Prompt is too long" });
    }

    const rawNovelId =
      typeof req.body?.novelId === "string" ? req.body.novelId.trim().toLowerCase() : "";
    const safeNovelScope = /^[a-z0-9-]{1,100}$/.test(rawNovelId) ? rawNovelId : "general";
    const forceRefresh = Boolean(req.body?.forceRefresh) && Boolean(req.authUser?.isAdmin);

    const normalizedPromptForCache = prompt.replace(/\s+/g, " ").trim();
    const companionCacheKey = `reference-cache/companion/${safeNovelScope}/${sha256CacheHash(normalizedPromptForCache, 32)}.json`;

    try {
      if (!forceRefresh) {
        const cached = await readPersistentJsonCache<{ text?: string }>({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: companionCacheKey,
        });
        if (cached && typeof cached.text === "string" && cached.text.trim()) {
          return res.json({ success: true, text: cached.text, cached: true });
        }
      }

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      console.log("[Server Companion] Generating companion insights...");
      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
        }),
      );

      const text = (response.text || "").trim();
      if (!text) {
        throw new Error("Empty companion response returned from Gemini.");
      }

      void writePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: process.env.AWS_S3_BUCKET_NAME,
        key: companionCacheKey,
        data: {
          version: 1,
          novelId: safeNovelScope,
          text,
        },
      }).catch((err) => {
        console.warn("[Server Companion] Background cache write failed:", err);
      });

      res.json({ success: true, text, cached: false });
    } catch (error: any) {
      console.error("Companion failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate companion insights",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Distill Literary Scene Text into Concrete Visual Image Prompt
  app.post("/api/distill-visual-prompt", async (req, res) => {
    const {
      novelId,
      novelTitle,
      author,
      chapterTitle,
      sceneTitle,
      sceneDescription,
      focusText,
      passageText,
      stylePrompt,
      scope,
    } = req.body || {};

    if (!novelTitle && !passageText && !sceneDescription) {
      return res.status(400).json({ error: "Missing scene context" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const safeNovelTitle = sanitizeVisualPrompt(novelTitle || "a literary work");
      const safeAuthorPhrase = author ? ` by ${sanitizeVisualPrompt(author)}` : "";
      const safeChapterTitle = sanitizeVisualPrompt(chapterTitle || "");
      const safeSceneTitle = sanitizeVisualPrompt(sceneTitle || "");
      const safeSceneDescription = sanitizeVisualPrompt(sceneDescription || "");
      const safeFocusText = sanitizeVisualPrompt(focusText || "");
      const safePassageText = sanitizeVisualPrompt(passageText || "");
      const safeStylePrompt = sanitizeVisualPrompt(stylePrompt || "");

      const instruction = `You are a visual director converting a specific passage from "${safeNovelTitle}"${safeAuthorPhrase} into a concrete background illustration prompt for an image generation model.

CRITICAL RULES:
1. Base the physical setting, room or exterior location, architecture, objects, lighting, time of day, weather, and props STRICTLY on the provided Scene Description and Passage Text below.
2. NEVER default to an exterior village or snowy outdoor landscape if the passage takes place indoors (for example: inside a tavern barroom, a cramped bedroom, a wooden cottage parlor, a steaming bathhouse kitchen, a crowded file-filled office, a cold schoolroom, or a narrow corridor). Only include snow or exteriors if this specific passage takes place outdoors or is seen through a window described in the text.
3. Translate spoken dialogue or abstract narration into what is physically visible in that exact room or environment at that moment.
4. Preserve visual continuity with the Style Aesthetic notes WITHOUT letting the style notes contradict the scene's actual indoor/outdoor location.
5. Output ONLY a vivid, cohesive 2 to 3 sentence visual prompt (under 95 words) using purely descriptive visual terms rather than copyrighted proper names. Do NOT include quotes, markdown, labels, speech bubbles, text overlays, or watermarks.`;

      const userContent = `Scope: ${scope || "scene"}
Chapter: ${safeChapterTitle}
Scene Title: ${safeSceneTitle}
Scene Setting Description: ${safeSceneDescription || "None provided"}
${safeFocusText ? `Primary Passage Focus:\n${safeFocusText}\n` : ""}
Full Scene Excerpt:
${safePassageText || "None provided"}

Art Style & Palette Aesthetic:
${safeStylePrompt || "Atmospheric painterly realism, evocative lighting."}`;

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: userContent,
          config: {
            systemInstruction: instruction,
          },
        }),
      );

      const distilled = sanitizeVisualPrompt((response.text || "").trim());
      if (!distilled) {
        throw new Error("Empty prompt returned from Gemini");
      }

      res.json({ success: true, prompt: distilled });
    } catch (error: any) {
      console.error("[Server VisualPrompt] Failed:", error?.message || error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to distill visual prompt",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Context-Aware Interactive Book Chat Route
  app.post("/api/chat", async (req, res) => {
    const { message, history, context } = req.body;
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Missing message" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const bookTitle = context?.novelTitle || "this book";
      const author = context?.author ? ` by ${context.author}` : "";
      const version = context?.version ? ` (${context.version} edition)` : "";
      const chapterInfo = context?.chapterTitle
        ? `Chapter ${(context.chapterIndex ?? 0) + 1}: ${context.chapterTitle}`
        : "Unknown Chapter";
      const sceneInfo = context?.sceneTitle
        ? `Scene ${(context.sceneIndex ?? 0) + 1}: ${context.sceneTitle}`
        : "Unknown Scene";
      const sceneDesc = context?.sceneDescription
        ? `\nScene Setting: ${context.sceneDescription}`
        : "";
      const speakerInfo = context?.speaker
        ? `\nCurrent Speaker: ${context.speaker}`
        : "";
      const currentLine = context?.currentLine
        ? `\nCurrent Passage Being Read:\n"${context.currentLine}"`
        : "";
      const surroundingLines =
        Array.isArray(context?.surroundingLines) && context.surroundingLines.length > 0
          ? `\n\nRecent Preceding Lines in This Scene:\n${context.surroundingLines
              .map((l: { speaker?: string; text: string }) =>
                l.speaker ? `- ${l.speaker}: ${l.text}` : `- ${l.text}`,
              )
              .join("\n")}`
          : "";
      const charactersSummary = context?.charactersSummary
        ? `\n\nKey Characters Reference:\n${context.charactersSummary}`
        : "";

      const systemInstruction = `You are an insightful, engaging literary companion helping a reader currently reading "${bookTitle}"${author}${version}.

Current Reading Position:
- ${chapterInfo}
- ${sceneInfo}${sceneDesc}${speakerInfo}${currentLine}${surroundingLines}${charactersSummary}

Guidelines:
1. Ground your answers in the exact passage, scene, and reading position provided above, as well as accurate literary knowledge of "${bookTitle}"${author}.
2. Respect the reader's current place in the book: do NOT reveal major plot spoilers from chapters or scenes after their current position unless they explicitly ask for later plot details or a full-book overview.
3. Explain philosophy, symbolism, historical/literary references, character motivations, or archaic phrasing clearly and accessibly.
4. Keep responses focused, well-structured with clean Markdown, and directly helpful to someone actively reading on the page.`;

      const normalizedHistory = Array.isArray(history)
        ? history
            .filter(
              (turn: any) =>
                turn &&
                (turn.role === "user" || turn.role === "model") &&
                typeof turn.text === "string" &&
                turn.text.trim().length > 0,
            )
            .slice(-30)
            .map((turn: { role: "user" | "model"; text: string }) => ({
              role: turn.role,
              parts: [{ text: turn.text }],
            }))
        : [];

      console.log(
        `[Server Chat] Book="${bookTitle}" Pos="${chapterInfo} / ${sceneInfo}" Turns=${normalizedHistory.length}`,
      );

      const chat = gAI.chats.create({
        model: "gemini-4-hydrogen",
        history: normalizedHistory,
        config: {
          systemInstruction,
        },
      });

      const response = await withGeminiRetry(() =>
        chat.sendMessage({ message: message.trim() }),
      );
      const replyText = response.text || "";

      if (!replyText.trim()) {
        throw new Error("Empty response received from Gemini");
      }

      res.json({ success: true, text: replyText });
    } catch (error: any) {
      console.error("[Server Chat] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate chat response",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Curate & Enrich Book Vocabulary Builder Route
  app.post("/api/vocabulary/curate", async (req, res) => {
    const {
      novelId,
      version,
      novelTitle,
      author,
      year,
      candidates,
      mode = "curate",
      targetCount = 24,
    } = req.body || {};

    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ error: "Missing vocabulary candidates" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const safeCandidates = candidates
        .slice(0, 48)
        .filter((c: any) => c && typeof c.word === "string" && c.word.trim())
        .map((c: any) => ({
          word: String(c.word).trim().slice(0, 80),
          passage: String(c.passage || "").trim().slice(0, 500),
          speaker: String(c.speaker || "").trim().slice(0, 80),
          chapterTitle: String(c.chapterTitle || "").trim().slice(0, 140),
          sceneTitle: String(c.sceneTitle || "").trim().slice(0, 140),
          surroundingContext: String(c.surroundingContext || "").trim().slice(0, 600),
        }));

      if (safeCandidates.length === 0) {
        return res.status(400).json({ error: "No valid vocabulary candidates provided" });
      }

      const isLookup = mode === "lookup";
      const isDetails = mode === "details";
      const safeMode: "curate" | "lookup" | "details" = isDetails
        ? "details"
        : isLookup
          ? "lookup"
          : "curate";
      const cappedTarget = Math.min(Math.max(Number(targetCount) || 24, 1), safeCandidates.length);
      const forceRefresh = Boolean(req.body?.forceRefresh) && Boolean(req.authUser?.isAdmin);
      const vocabCacheTarget = buildValidatedVocabAiCacheKey(novelId, version);

      // Check shared persistent S3 vocabulary cache BEFORE invoking Gemini
      if (vocabCacheTarget && !forceRefresh) {
        const cachedLookup = await lookupServerVocabAiCache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: vocabCacheTarget.key,
          candidates: safeCandidates,
          mode: safeMode,
          targetCount: cappedTarget,
        });
        if (cachedLookup.hit && cachedLookup.entries.length > 0) {
          return res.json({
            success: true,
            entries: cachedLookup.entries,
            cached: true,
          });
        }
      }

      const systemInstruction = isDetails
        ? `You are a distinguished literary lexicographer providing origin, etymology, and a modern usage example for a specific word from "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
Provide:
1. "etymology": concise, accurate word origin and root history (1-2 sentences, e.g. Latin/Greek/Old French roots and semantic evolution).
2. "exampleSentence": a clear, natural modern usage example sentence showing how the word is used in contemporary writing or speech today (not a quote from the book).
3. Also provide accurate "definition", "partOfSpeech", "phonetic" (IPA), "difficulty" ("Elevated", "Literary", or "Arcane"), and 3-4 "synonyms" grounded in the passage context.
4. Match "sourceWord" EXACTLY to the input candidate's "word" field.`
        : isLookup
          ? `You are a distinguished literary lexicographer helping a reader understand a specific word from "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
Rules:
1. ALWAYS return exactly 1 entry in "entries" for the requested candidate word — NEVER omit or skip it, even if it is an everyday word, inflected form, dialect/archaic spelling, hyphenated compound, or proper-like term.
2. Match "sourceWord" EXACTLY (character-for-character) to the input candidate's "word" field.
3. ALWAYS provide a clear, non-empty "definition" (1-2 crisp sentences grounded in the passage and scene context), accurate "partOfSpeech", IPA "phonetic", "difficulty" strictly one of "Elevated", "Literary", or "Arcane", and ALWAYS provide 3-4 accurate, non-empty "synonyms" matching this contextual sense (if the word is archaic, dialectal, or proper-adjacent, supply 3-4 closest contextual equivalents or descriptive single-word/short-phrase synonyms).`
          : `You are a distinguished literary lexicographer curating a Vocabulary Builder for "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
From the candidate words extracted verbatim from the book, select up to ${cappedTarget} of the most rewarding, challenging, literary, archaic, philosophical, or evocative words that an educated reader might not immediately know or might want to master.

Selection rules:
1. STRICTLY exclude any word that is among the 100,000 most common English words (including simple inflections and everyday or moderately familiar words) as well as proper nouns (character names, cities, countries, rivers, nationalities).
2. Prefer genuinely rare, advanced, literary, archaic, philosophical, or specialized vocabulary whose meaning deepens comprehension of the scene.
3. Match "sourceWord" EXACTLY (character-for-character, lowercase) to the input candidate's "word" field so results map back reliably.
4. Ground the definition in the exact passage and surrounding scene provided. Keep definitions crisp (1-2 sentences), synonyms to 3-4 accurate words, and difficulty strictly one of: "Elevated", "Literary", or "Arcane".`;

      const promptPayload = safeCandidates
        .map(
          (c, idx) =>
            `${idx + 1}. word: "${c.word}"\n   location: ${c.chapterTitle || "Chapter"} · ${c.sceneTitle || "Scene"}${c.speaker ? ` (${c.speaker})` : ""}\n   passage: "${c.passage}"${c.surroundingContext ? `\n   context: ${c.surroundingContext}` : ""}`,
        )
        .join("\n\n");

      console.log(
        `[Server Vocabulary] Curating (${mode}) for "${novelTitle || "Book"}" from ${safeCandidates.length} candidates...`,
      );

      const entryProperties: Record<string, any> = {
        sourceWord: {
          type: Type.STRING,
          description: "Exact input candidate word string for deterministic matching.",
        },
        headword: {
          type: Type.STRING,
          description: "Canonical dictionary headword/lemma (e.g. lowercase base form).",
        },
        partOfSpeech: {
          type: Type.STRING,
          description: "Grammatical part of speech as used in the passage (e.g. adjective, noun, verb).",
        },
        phonetic: {
          type: Type.STRING,
          description: "Clean IPA pronunciation guide, e.g. /ɪˈfɛm.ər.əl/.",
        },
        difficulty: {
          type: Type.STRING,
          description: "One of: Elevated, Literary, Arcane.",
        },
        definition: {
          type: Type.STRING,
          description: "Clear dictionary definition matching how the word is used in this passage.",
        },
        synonyms: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "3 to 4 accurate synonyms matching this contextual sense.",
        },
      };

      const requiredFields = [
        "sourceWord",
        "headword",
        "partOfSpeech",
        "phonetic",
        "difficulty",
        "definition",
        "synonyms",
      ];

      if (isDetails) {
        entryProperties.etymology = {
          type: Type.STRING,
          description: "Concise word origin / root history.",
        };
        entryProperties.exampleSentence = {
          type: Type.STRING,
          description: "A clear modern-day usage example sentence using the word naturally.",
        };
        requiredFields.push("etymology", "exampleSentence");
      }

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Analyze these candidate words with their exact book context:\n\n${promptPayload}`,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                entries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: entryProperties,
                    required: requiredFields,
                  },
                },
              },
              required: ["entries"],
            },
          },
        }),
      );

      const rawJson = (response.text || "{}").trim();
      const parsed = JSON.parse(rawJson);
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];

      if (vocabCacheTarget && entries.length > 0) {
        void mergeServerVocabAiCache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          novelId: vocabCacheTarget.novelId,
          bookVersion: vocabCacheTarget.bookVersion,
          key: vocabCacheTarget.key,
          entries,
          allowOverwrite: Boolean(req.authUser?.isAdmin),
          recordAsCuratedSet: safeMode === "curate",
        }).catch((err) => {
          console.warn("[Server Vocabulary] Background S3 cache merge failed:", err);
        });
      }

      res.json({ success: true, entries, cached: false });
    } catch (error: any) {
      console.error("[Server Vocabulary] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to curate vocabulary entries",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Discover additional related books not yet imported into the user's library
  app.post("/api/related-books/discover", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const title =
        typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
      if (!title) {
        return res.status(400).json({
          error: "Invalid request",
          message: "Book title is required.",
        });
      }

      const author =
        typeof body.author === "string" ? body.author.trim().slice(0, 160) : "";
      const year =
        typeof body.year === "string" ? body.year.trim().slice(0, 32) : "";
      const description =
        typeof body.description === "string"
          ? body.description.trim().slice(0, 600)
          : "";
      const genres = Array.isArray(body.genres)
        ? body.genres
            .filter((g: unknown): g is string => typeof g === "string" && g.trim().length > 0)
            .slice(0, 10)
            .map((g: string) => g.trim().slice(0, 50))
        : [];
      const moods = Array.isArray(body.moods)
        ? body.moods
            .filter((m: unknown): m is string => typeof m === "string" && m.trim().length > 0)
            .slice(0, 10)
            .map((m: string) => m.trim().slice(0, 50))
        : [];
      const excludeTitles: string[] = Array.isArray(body.excludeTitles)
        ? Array.from(
            new Set<string>(
              body.excludeTitles
                .filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0)
                .map((t: string) => t.trim().slice(0, 140)),
            ),
          ).slice(0, 250)
        : [];
      const rawNovelId =
        typeof body.novelId === "string" ? body.novelId.trim().toLowerCase() : "";
      const safeNovelId = /^[a-z0-9-]{1,100}$/.test(rawNovelId) ? rawNovelId : "";
      const requestedCount = Number(body.count);
      const count = Number.isFinite(requestedCount)
        ? Math.min(8, Math.max(3, Math.round(requestedCount)))
        : 6;
      const forceRefresh = Boolean(body.forceRefresh) && Boolean(req.authUser?.isAdmin);

      // Build deterministic S3 cache key for identical discovery requests
      const discoverScope = safeNovelId || sanitizeCacheSlug(`${title}-${author}`, "book", 60);
      const discoverFingerprint = JSON.stringify({
        novelId: safeNovelId,
        title: title.toLowerCase(),
        author: author.toLowerCase(),
        count,
        exclude: excludeTitles.map((t) => t.toLowerCase()).sort(),
      });
      const discoverCacheKey = `reference-cache/related-discover/${discoverScope}/${sha256CacheHash(discoverFingerprint, 24)}.json`;

      if (!forceRefresh) {
        const cachedDiscovery = await readPersistentJsonCache<{ books?: any[] }>({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: discoverCacheKey,
        });
        if (cachedDiscovery && Array.isArray(cachedDiscovery.books) && cachedDiscovery.books.length > 0) {
          if (safeNovelId) {
            void appendDiscoveredRelatedBooksToCache(
              safeNovelId,
              cachedDiscovery.books,
              relatedBooksDeps,
            );
          }
          return res.json({
            success: true,
            books: cachedDiscovery.books,
            cached: true,
          });
        }
      }

      const gAI = getGenAI();
      const systemInstruction = `You are a literary curator recommending real, notable published books for a reader's import queue.
Rules:
- Recommend ONLY real, published, well-established books (classic or modern). Never invent books, authors, or publication years.
- Every recommendation must have a clear, substantive connection to the source work (same author, direct intellectual/literary lineage, companion work, or shared genre, themes, and mood).
- NEVER recommend the source book itself or any title listed in the Excluded Titles list (including close variants or subtitles of those titles).
- Keep each blurb concise (1-2 crisp sentences, max 180 characters) and each reason short (2-5 words, e.g., "Same Author", "Companion Work · Philosophy", "Gothic · Psychological").`;

      const bookContextLines = [
        `Source Title: ${title}`,
        author ? `Author: ${author}` : null,
        year ? `Year: ${year}` : null,
        genres.length > 0 ? `Genres: ${genres.join(", ")}` : null,
        moods.length > 0 ? `Moods: ${moods.join(", ")}` : null,
        description ? `Description: ${description}` : null,
      ].filter(Boolean);

      const excludeBlock =
        excludeTitles.length > 0
          ? `\n\nExcluded Titles (DO NOT return any of these):\n${excludeTitles.map((t) => `- ${t}`).join("\n")}`
          : "";

      const prompt = `Suggest exactly ${count} additional related books for the following work:\n\n${bookContextLines.join("\n")}${excludeBlock}`;

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                books: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: {
                        type: Type.STRING,
                        description: "Exact published title of the recommended book.",
                      },
                      author: {
                        type: Type.STRING,
                        description: "Author full name.",
                      },
                      year: {
                        type: Type.STRING,
                        description: "Original publication year (e.g. '1880' or 'c. 380 BCE').",
                      },
                      genre: {
                        type: Type.STRING,
                        description: "Primary genre label (e.g. 'Philosophical Fiction', 'History').",
                      },
                      blurb: {
                        type: Type.STRING,
                        description: "Concise 1-2 sentence description of the book.",
                      },
                      reason: {
                        type: Type.STRING,
                        description: "Short connection label (e.g. 'Same Author', 'Companion Work', 'Gothic · Tragedy').",
                      },
                    },
                    required: ["title", "author", "year", "genre", "blurb", "reason"],
                  },
                },
              },
              required: ["books"],
            },
          },
        }),
      );

      const rawJson = (response.text || "{}").trim();
      const parsed = JSON.parse(rawJson);
      const rawBooks = Array.isArray(parsed?.books) ? parsed.books : [];

      const seenKeys = new Set<string>();
      const books = rawBooks
        .map((item: any) => {
          const itemTitle =
            typeof item?.title === "string" ? item.title.trim().slice(0, 180) : "";
          const itemAuthor =
            typeof item?.author === "string" ? item.author.trim().slice(0, 140) : "";
          if (!itemTitle || !itemAuthor) return null;

          const dedupeKey = `${itemTitle.toLowerCase().replace(/[^a-z0-9]+/g, "")}::${itemAuthor.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
          if (seenKeys.has(dedupeKey)) return null;
          seenKeys.add(dedupeKey);

          const itemYear =
            typeof item?.year === "string" ? item.year.trim().slice(0, 32) : "";
          const itemGenre =
            typeof item?.genre === "string" && item.genre.trim()
              ? item.genre.trim().slice(0, 60)
              : genres[0] || "Literature";
          const itemBlurb =
            typeof item?.blurb === "string" && item.blurb.trim()
              ? item.blurb.trim().slice(0, 260)
              : `A notable related work by ${itemAuthor}.`;
          const itemReason =
            typeof item?.reason === "string" && item.reason.trim()
              ? item.reason.trim().slice(0, 60)
              : itemGenre;

          const slug = `${itemTitle}-${itemAuthor}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 64);

          return {
            id: `discovered-${slug || Date.now().toString(36)}`,
            title: itemTitle,
            author: itemAuthor,
            year: itemYear,
            genre: itemGenre,
            blurb: itemBlurb,
            reason: itemReason,
          };
        })
        .filter((b: unknown): b is NonNullable<typeof b> => Boolean(b));

      if (books.length > 0) {
        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: discoverCacheKey,
          data: {
            version: 1,
            novelId: safeNovelId || undefined,
            title,
            author,
            books,
          },
        }).catch((err) => {
          console.warn("[Server Related Books Discover] Cache write failed:", err);
        });

        if (safeNovelId) {
          void appendDiscoveredRelatedBooksToCache(
            safeNovelId,
            books,
            relatedBooksDeps,
          );
        }
      }

      res.json({ success: true, books, cached: false });
    } catch (error: any) {
      console.error("[Server Related Books Discover] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to discover additional related books",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Discover popular or theme-focused highlights from a book via two-stage Gemini pipeline
  // (Call 1: discovery, Call 2: canonical-book quotation validation), cached in S3 unless regenerated
  app.post("/api/highlights/discover-popular", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawNovelId =
        typeof body.novelId === "string" ? body.novelId.trim() : "";
      const novelId = /^[a-z0-9][a-z0-9_-]{0,120}$/i.test(rawNovelId)
        ? rawNovelId
        : "";

      // Resolve canonical metadata from S3 catalog (core + imported) when novelId is provided
      let canonicalMeta: NovelMetadata | undefined;
      if (novelId) {
        canonicalMeta = await getServerCatalogNovelById(novelId, staticCatalogDeps);
        if (!canonicalMeta) {
          const importedList = await loadImportedCatalogNovelsFromS3(
            {
              getS3Client,
              getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
            },
            false,
          ).catch(() => [] as NovelMetadata[]);
          canonicalMeta = importedList.find((n) => n.id === novelId);
        }
      }

      const bookTitle =
        canonicalMeta?.title?.trim().slice(0, 200) ||
        (typeof body.bookTitle === "string"
          ? body.bookTitle.trim().slice(0, 200)
          : "");
      if (!bookTitle) {
        return res.status(400).json({
          error: "Invalid request",
          message: "Book title is required.",
        });
      }

      const author =
        canonicalMeta?.author?.trim().slice(0, 160) ||
        (typeof body.author === "string" ? body.author.trim().slice(0, 160) : "");
      const translatedBy =
        canonicalMeta?.translatedBy?.trim().slice(0, 160) ||
        (typeof body.translatedBy === "string"
          ? body.translatedBy.trim().slice(0, 160)
          : "");
      const year =
        canonicalMeta?.year?.trim().slice(0, 32) ||
        (typeof body.year === "string" ? body.year.trim().slice(0, 32) : "");
      const wikidataId =
        normalizeWikidataId(canonicalMeta?.wikidataId) ||
        normalizeWikidataId(body.wikidataId);
      const openLibraryWorkId =
        normalizeOpenLibraryWorkId(canonicalMeta?.openLibraryWorkId) ||
        normalizeOpenLibraryWorkId(body.openLibraryWorkId);
      const description = canonicalMeta?.description?.trim().slice(0, 360) || "";

      const version: "abridged" | "unabridged" | undefined =
        body.version === "abridged" || body.version === "unabridged"
          ? body.version
          : undefined;
      const rawCustomPrompt =
        typeof body.prompt === "string" ? body.prompt.trim().slice(0, 600) : "";
      const requestedCount = Number(body.count);
      const count = Number.isFinite(requestedCount)
        ? Math.min(15, Math.max(3, Math.round(requestedCount)))
        : 8;
      const regenerate = Boolean(body.regenerate);

      const existingQuotes: string[] = Array.isArray(body.existingQuotes)
        ? Array.from(
            new Set<string>(
              body.existingQuotes
                .filter(
                  (q: unknown): q is string =>
                    typeof q === "string" && q.trim().length > 0,
                )
                .map((q: string) => q.trim().slice(0, 140)),
            ),
          ).slice(0, 40)
        : [];

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const loadNovelEditionData = async (
        targetNovelId: string,
        requestedVersion?: "abridged" | "unabridged",
      ) => {
        if (!/^[a-z0-9][a-z0-9_-]{0,120}$/i.test(targetNovelId)) return null;
        const novelsRoot = path.resolve(process.cwd(), "data", "novels");
        const novelBaseDir = path.resolve(novelsRoot, targetNovelId);
        if (!novelBaseDir.startsWith(novelsRoot + path.sep)) return null;

        const readNovelFile = async (fileName: string): Promise<any | null> => {
          const rawPath = path.resolve(novelBaseDir, fileName);
          const gzPath = `${rawPath}.gz`;
          if (!rawPath.startsWith(novelBaseDir + path.sep)) return null;
          if (fs.existsSync(rawPath)) {
            try {
              return JSON.parse(await fs.promises.readFile(rawPath, "utf8"));
            } catch {
              return null;
            }
          }
          if (fs.existsSync(gzPath)) {
            try {
              const gz = await fs.promises.readFile(gzPath);
              return JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
            } catch {
              return null;
            }
          }
          const s3 = getS3Client();
          const bucket = process.env.AWS_S3_BUCKET_NAME;
          if (!s3 || !bucket) return null;
          const s3Key = `novel-data/${targetNovelId}/${fileName}.gz`;
          const cachedPart = getCachedS3NovelData(s3Key);
          if (cachedPart) {
            try {
              return JSON.parse(zlib.gunzipSync(cachedPart.gzBuffer).toString("utf8"));
            } catch {
              // Fall through to S3 read
            }
          }
          try {
            const response = await withS3GetSlot(() =>
              sendS3WithRetry(() =>
                s3.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
              ),
            );
            if (!response.Body) return null;
            const chunks: Buffer[] = [];
            for await (const chunk of response.Body as any) {
              chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
            }
            const gzBuf = Buffer.concat(chunks);
            setCachedS3NovelData(s3Key, gzBuf);
            return JSON.parse(zlib.gunzipSync(gzBuf).toString("utf8"));
          } catch {
            return null;
          }
        };

        const primaryVersion: "abridged" | "unabridged" =
          requestedVersion === "abridged" ? "abridged" : "unabridged";
        const [metadataRaw, charactersRaw, primaryChaptersRaw] = await Promise.all([
          readNovelFile("metadata.json"),
          readNovelFile("characters.json"),
          readNovelFile(`${primaryVersion}.json`),
        ]);
        let chaptersRaw = primaryChaptersRaw;
        let resolvedVersion: "abridged" | "unabridged" = primaryVersion;
        if (!chaptersRaw && primaryVersion === "abridged") {
          chaptersRaw = await readNovelFile("unabridged.json");
          resolvedVersion = "unabridged";
        }
        if (!Array.isArray(chaptersRaw)) return null;
        const hideChapterNumbering = Boolean(metadataRaw?.hideChapterNumbering);
        return {
          version: resolvedVersion,
          chapters: prepareRuntimeChapters(chaptersRaw, hideChapterNumbering),
          characters:
            charactersRaw && typeof charactersRaw === "object" ? charactersRaw : {},
        };
      };

      const { result, cached } = await getOrDiscoverValidatedHighlights(
        {
          book: {
            ...(novelId ? { novelId } : {}),
            bookTitle,
            ...(author ? { author } : {}),
            ...(translatedBy ? { translatedBy } : {}),
            ...(year ? { year } : {}),
            ...(wikidataId ? { wikidataId } : {}),
            ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
            ...(description ? { description } : {}),
          },
          editionVersion: version,
          customPrompt: rawCustomPrompt || undefined,
          count,
          existingQuotes,
          regenerate,
        },
        {
          getGenAI,
          getS3Client,
          getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
          withRetry: withGeminiRetry,
          loadNovelEditionData,
          retrieveCandidatePassagesByEmbeddings,
          matchQuotesByEmbeddings,
        },
      );

      res.setHeader("Cache-Control", "no-store");
      res.json({
        success: true,
        bookTitle: result.bookTitle,
        promptUsed: result.promptUsed,
        cached,
        regenerated: regenerate,
        generatedAt: result.generatedAt,
        groundingSources: result.groundingSources || [],
        validation: result.validation,
        highlights: result.highlights,
      });
    } catch (error: any) {
      console.error("[Server Highlights Discover] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to discover popular highlights",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Persistent disk + in-memory cache for author bibliography lookups (avoids redundant AI calls)
  interface CachedAuthorWork {
    title: string;
    year: string;
    genre: string;
    notes: string;
    greatestBooksScore?: number;
  }
  interface CachedAuthorEntry {
    canonicalAuthor: string;
    works: CachedAuthorWork[];
    updatedAt: number;
    schemaVersion: number;
  }

  const AUTHOR_WORKS_SCHEMA_VERSION = 2;
  const AUTHOR_WORKS_CACHE_FILE = path.join(
    __dirname,
    "data",
    "author-bibliographies-cache.json",
  );
  const AUTHOR_WORKS_CACHE_MAX_ENTRIES = 500;
  const authorWorksCache = new Map<string, CachedAuthorEntry>();
  let authorWorksDiskLoaded = false;

  function loadAuthorWorksDiskCacheOnce(): void {
    if (authorWorksDiskLoaded) return;
    authorWorksDiskLoaded = true;
    try {
      if (!fs.existsSync(AUTHOR_WORKS_CACHE_FILE)) return;
      const raw = fs.readFileSync(AUTHOR_WORKS_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      for (const [key, value] of Object.entries(parsed as Record<string, any>)) {
        if (
          !value ||
          typeof value !== "object" ||
          typeof value.canonicalAuthor !== "string" ||
          !Array.isArray(value.works)
        ) {
          continue;
        }
        const works: CachedAuthorWork[] = value.works
          .filter(
            (w: any) =>
              w && typeof w.title === "string" && w.title.trim().length > 0,
          )
          .slice(0, 40)
          .map((w: any) => {
            const rawScore = Number(w.greatestBooksScore);
            const score =
              Number.isFinite(rawScore) && rawScore >= 1 && rawScore <= 100
                ? Math.round(rawScore)
                : undefined;
            return {
              title: String(w.title).trim().slice(0, 220),
              year: typeof w.year === "string" ? w.year.trim().slice(0, 40) : "",
              genre:
                typeof w.genre === "string" ? w.genre.trim().slice(0, 80) : "",
              notes:
                typeof w.notes === "string" ? w.notes.trim().slice(0, 260) : "",
              ...(score !== undefined ? { greatestBooksScore: score } : {}),
            };
          });
        authorWorksCache.set(key, {
          canonicalAuthor: value.canonicalAuthor.trim().slice(0, 160),
          works,
          updatedAt:
            typeof value.updatedAt === "number" ? value.updatedAt : Date.now(),
          schemaVersion:
            typeof value.schemaVersion === "number" ? value.schemaVersion : 1,
        });
      }
    } catch (err) {
      console.warn("[Server Author Works Cache] Failed to load disk cache:", err);
    }
  }

  function saveAuthorWorksDiskCache(): void {
    try {
      const dir = path.dirname(AUTHOR_WORKS_CACHE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const serialized: Record<string, CachedAuthorEntry> = {};
      for (const [k, v] of authorWorksCache.entries()) {
        serialized[k] = v;
      }
      const tmpPath = `${AUTHOR_WORKS_CACHE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(serialized), "utf8");
      fs.renameSync(tmpPath, AUTHOR_WORKS_CACHE_FILE);
    } catch (err) {
      console.warn("[Server Author Works Cache] Failed to save disk cache:", err);
    }
  }

  const ALLOWED_IMPORT_QUEUE_GENRES = [
    "Adventure",
    "Coming-of-Age",
    "Drama",
    "Dystopian",
    "Epic",
    "Expressionist",
    "Fantasy",
    "Folklore",
    "Gothic Fiction",
    "Historical Fiction",
    "Literary Fiction",
    "Modernist",
    "Mystery",
    "Mythology",
    "Nonfiction",
    "Philosophical Fiction",
    "Philosophy",
    "Political Science",
    "Psychological Fiction",
    "Religious",
    "Romance",
    "Russian Literature",
    "Satire",
    "Science Fiction",
    "Tragedy",
  ];
  const ALLOWED_IMPORT_QUEUE_GENRE_SET = new Set(ALLOWED_IMPORT_QUEUE_GENRES);

  const inFlightAuthorWorksLookups = new Map<string, Promise<any>>();

  // Look up an author's notable published works (with Greatest Books scores) for the Title Page bibliography or Import Queue browser
  app.post("/api/import-queue/author-works", async (req, res) => {
    try {
      loadAuthorWorksDiskCacheOnce();

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const author =
        typeof body.author === "string" ? body.author.trim().slice(0, 160) : "";
      const forceRefresh = body.forceRefresh === true;
      const sourceRaw = typeof body.source === "string" ? body.source.trim().toLowerCase() : "";
      const requestNovelId =
        typeof body.novelId === "string" && body.novelId.trim()
          ? body.novelId.trim().slice(0, 120)
          : undefined;
      const costModule =
        sourceRaw === "title-page"
          ? "Book Title Page"
          : sourceRaw === "import-queue"
            ? "Import Queue"
            : "Author Bibliography";
      const costPurpose =
        sourceRaw === "title-page"
          ? "Discover Author Bibliography"
          : "Discover Author Works";

      if (!author || author.length < 2) {
        return res.status(400).json({
          error: "Invalid request",
          message: "Please provide an author name.",
        });
      }

      const normalizeAuthorCacheKey = (name: string) =>
        name
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();

      const cacheKey = normalizeAuthorCacheKey(author);
      const authorS3Key = `reference-cache/author-works/${sanitizeCacheSlug(cacheKey, "author", 60)}-${sha256CacheHash(cacheKey, 12)}.json`;

      if (!forceRefresh) {
        const cached = authorWorksCache.get(cacheKey);
        if (cached && cached.schemaVersion >= AUTHOR_WORKS_SCHEMA_VERSION) {
          return res.json({
            success: true,
            canonicalAuthor: cached.canonicalAuthor,
            works: cached.works,
            updatedAt: cached.updatedAt,
            cached: true,
          });
        }

        // Fallback to persistent S3 cache across fresh server deploys/restarts
        const s3Cached = await readPersistentJsonCache<CachedAuthorEntry>({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: authorS3Key,
        });
        if (
          s3Cached &&
          typeof s3Cached.canonicalAuthor === "string" &&
          Array.isArray(s3Cached.works) &&
          Number(s3Cached.schemaVersion) >= AUTHOR_WORKS_SCHEMA_VERSION
        ) {
          const hydrated: CachedAuthorEntry = {
            canonicalAuthor: s3Cached.canonicalAuthor,
            works: s3Cached.works,
            updatedAt:
              typeof s3Cached.updatedAt === "number" ? s3Cached.updatedAt : Date.now(),
            schemaVersion: Number(s3Cached.schemaVersion),
          };
          authorWorksCache.set(cacheKey, hydrated);
          saveAuthorWorksDiskCache();
          return res.json({
            success: true,
            canonicalAuthor: hydrated.canonicalAuthor,
            works: hydrated.works,
            updatedAt: hydrated.updatedAt,
            cached: true,
          });
        }

        const existingFlight = inFlightAuthorWorksLookups.get(cacheKey);
        if (existingFlight) {
          const shared = await existingFlight;
          return res.json({
            success: true,
            canonicalAuthor: shared.canonicalAuthor,
            works: shared.works,
            updatedAt: shared.updatedAt,
            cached: true,
          });
        }
      }

      const gAI = getGenAI();
      const systemInstruction = `You are a meticulous literary bibliographer and literary canon historian helping readers browse an author's body of work.
Rules:
- Return ONLY real, notable published standalone works (novels, novellas, plays, major philosophical/scientific treatises, landmark memoirs, or famous essay/story/poetry collections) written by the requested author.
- NEVER invent books, co-authors, or publication years.
- Use standard canonical English titles (e.g. "Crime and Punishment", "The Brothers Karamazov", "War and Peace").
- Return up to 35 of the author's most notable works ordered from highest literary/historical acclaim to lesser-known works.
- Choose each work's primary genre strictly from this exact list: ${ALLOWED_IMPORT_QUEUE_GENRES.join(", ")}.
- Keep each "notes" entry to one concise sentence (max 150 characters) summarizing the work.
- Provide an integer "greatestBooksScore" (1 to 100) estimating each work's standing on meta-rankings of the Greatest Books of All Time (The Greatest Books, Norwegian Book Club World Library, Modern Library, BBC, Harvard Classics), calibrated as:
  * 95-99: Universal apex masterpieces (e.g., Ulysses 99, Don Quixote 98, War and Peace 97, Crime and Punishment 96, Pride and Prejudice 95)
  * 88-94: Major world classics and foundational intellectual works (e.g., Jane Eyre 92, The Trial 92, Fathers and Sons 91, The Hobbit 90, Treasure Island 89)
  * 80-87: Widely celebrated literary works, acclaimed novels, or major secondary works by canonical authors
  * 70-79: Notable, well-regarded published works
  * 55-69: Minor, early, or niche standalone works`;

      const prompt = `List the notable published works by author: ${author}`;

      const fetchAndCache = async (): Promise<CachedAuthorEntry> => {
        const response = await withApiCostContext(
          {
            module: costModule,
            purpose: costPurpose,
            callType: "text",
            novelId: requestNovelId,
          },
          () =>
            withGeminiRetry(() =>
              gAI.models.generateContent({
                model: "gemini-4-hydrogen",
                contents: prompt,
                config: {
                  systemInstruction,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      canonicalAuthor: {
                        type: Type.STRING,
                        description: "Canonical English full name of the author.",
                      },
                      works: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: {
                              type: Type.STRING,
                              description: "Canonical English title of the published work.",
                            },
                            year: {
                              type: Type.STRING,
                              description: "Original publication or composition year (e.g. '1866' or 'c. 380 BCE').",
                            },
                            genre: {
                              type: Type.STRING,
                              description: "Primary genre chosen strictly from the allowed genre list.",
                            },
                            notes: {
                              type: Type.STRING,
                              description: "Concise one-sentence summary of the work (max 150 characters).",
                            },
                            greatestBooksScore: {
                              type: Type.INTEGER,
                              description: "Estimated Greatest Books of All Time score from 1 to 100.",
                            },
                          },
                          required: ["title", "year", "genre", "notes", "greatestBooksScore"],
                        },
                      },
                    },
                    required: ["canonicalAuthor", "works"],
                  },
                },
              }),
            ),
        );

        const rawJson = (response.text || "{}").trim();
        const parsed = JSON.parse(rawJson);
        const canonicalAuthor =
          typeof parsed?.canonicalAuthor === "string" && parsed.canonicalAuthor.trim()
            ? parsed.canonicalAuthor.trim().slice(0, 160)
            : author;
        const rawWorks = Array.isArray(parsed?.works) ? parsed.works : [];

        const seenTitles = new Set<string>();
        const works: CachedAuthorWork[] = [];

        for (const item of rawWorks) {
          const title =
            typeof item?.title === "string" ? item.title.trim().slice(0, 220) : "";
          if (!title || title.length < 2) continue;

          const normTitle = title
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/^(?:the|a|an)\s+/i, "")
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
          if (!normTitle || seenTitles.has(normTitle)) continue;
          seenTitles.add(normTitle);

          const year =
            typeof item?.year === "string" ? item.year.trim().slice(0, 40) : "";
          const rawGenre =
            typeof item?.genre === "string" ? item.genre.trim().slice(0, 80) : "";
          const genre = ALLOWED_IMPORT_QUEUE_GENRE_SET.has(rawGenre)
            ? rawGenre
            : "Literary Fiction";
          const notes =
            typeof item?.notes === "string" ? item.notes.trim().slice(0, 260) : "";
          const rawScore = Number(item?.greatestBooksScore);
          const greatestBooksScore =
            Number.isFinite(rawScore) && rawScore >= 1 && rawScore <= 100
              ? Math.round(rawScore)
              : undefined;

          works.push({
            title,
            year,
            genre,
            notes,
            ...(greatestBooksScore !== undefined ? { greatestBooksScore } : {}),
          });
          if (works.length >= 40) break;
        }

        const updatedAt = Date.now();
        const entry: CachedAuthorEntry = {
          canonicalAuthor,
          works,
          updatedAt,
          schemaVersion: AUTHOR_WORKS_SCHEMA_VERSION,
        };

        if (authorWorksCache.size >= AUTHOR_WORKS_CACHE_MAX_ENTRIES) {
          const oldestKey = authorWorksCache.keys().next().value;
          if (oldestKey) authorWorksCache.delete(oldestKey);
        }
        authorWorksCache.set(cacheKey, entry);
        const canonicalKey = normalizeAuthorCacheKey(canonicalAuthor);
        if (canonicalKey && canonicalKey !== cacheKey) {
          authorWorksCache.set(canonicalKey, entry);
        }
        saveAuthorWorksDiskCache();

        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: authorS3Key,
          data: entry as unknown as Record<string, unknown>,
        }).catch((err) => {
          console.warn("[Server Author Works Cache] S3 write failed:", err);
        });
        if (canonicalKey && canonicalKey !== cacheKey) {
          const canonicalS3Key = `reference-cache/author-works/${sanitizeCacheSlug(canonicalKey, "author", 60)}-${sha256CacheHash(canonicalKey, 12)}.json`;
          void writePersistentJsonCache({
            s3Client: getS3Client(),
            bucket: process.env.AWS_S3_BUCKET_NAME,
            key: canonicalS3Key,
            data: entry as unknown as Record<string, unknown>,
          }).catch(() => {});
        }

        return entry;
      };

      let entry: CachedAuthorEntry;
      if (forceRefresh) {
        entry = await fetchAndCache();
      } else {
        const lookupPromise = fetchAndCache().finally(() => {
          if (inFlightAuthorWorksLookups.get(cacheKey) === lookupPromise) {
            inFlightAuthorWorksLookups.delete(cacheKey);
          }
        });
        inFlightAuthorWorksLookups.set(cacheKey, lookupPromise);
        entry = await lookupPromise;
      }

      res.json({
        success: true,
        canonicalAuthor: entry.canonicalAuthor,
        works: entry.works,
        updatedAt: entry.updatedAt,
        cached: false,
      });
    } catch (error: any) {
      console.error("[Server Author Works Lookup] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to look up works for this author",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Helper function to validate ElevenLabs API Key presence
  const getValidatedElevenLabsApiKey = (res: express.Response): string | null => {
    const rawApiKey = process.env.ELEVENLABS_API_KEY;
    const apiKey = rawApiKey?.trim();

    if (!apiKey) {
      res.status(400).json({ 
        error: "ElevenLabs API key not configured",
        message: "Please set ELEVENLABS_API_KEY in your environment variables or Secrets panel."
      });
      return null;
    }

    return apiKey;
  };

  const MAX_ELEVENLABS_CONCURRENT_REQUESTS = 5;
  const ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS = [650, 1500];
  let activeElevenLabsRequests = 0;
  const elevenLabsHighPriorityQueue: Array<() => void> = [];
  const elevenLabsLowPriorityQueue: Array<() => void> = [];

  const acquireElevenLabsSlot = (highPriority = true): Promise<void> => {
    if (activeElevenLabsRequests < MAX_ELEVENLABS_CONCURRENT_REQUESTS) {
      activeElevenLabsRequests += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const queue = highPriority ? elevenLabsHighPriorityQueue : elevenLabsLowPriorityQueue;
      queue.push(() => {
        activeElevenLabsRequests += 1;
        resolve();
      });
    });
  };

  const releaseElevenLabsSlot = () => {
    activeElevenLabsRequests = Math.max(0, activeElevenLabsRequests - 1);
    const next =
      elevenLabsHighPriorityQueue.shift() || elevenLabsLowPriorityQueue.shift();
    if (next) {
      next();
    }
  };

  const runWithElevenLabsLimit = async <T,>(
    task: () => Promise<T>,
    options?: { highPriority?: boolean },
  ): Promise<T> => {
    await acquireElevenLabsSlot(options?.highPriority ?? true);
    try {
      return await task();
    } finally {
      releaseElevenLabsSlot();
    }
  };

  const isElevenLabsConcurrencyError = (status: number, errorData: any): boolean => {
    if (status !== 400 && status !== 429) return false;
    const code = String(errorData?.detail?.status || errorData?.detail?.code || "").toLowerCase();
    const msg = String(errorData?.detail?.message || errorData?.message || "").toLowerCase();
    return (
      code.includes("too_many_concurrent") ||
      msg.includes("too many concurrent") ||
      msg.includes("concurrent requests")
    );
  };

  // ElevenLabs TTS Proxy
  app.post("/api/tts/elevenlabs", async (req, res) => {
    const {
      text,
      voiceId,
      stability,
      similarityBoost,
      novelId,
      characterId,
      force,
      priority,
    } = req.body || {};
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (typeof text !== "string" || !text.trim() || text.length > 5000) {
      return res.status(400).json({ error: "Missing or invalid text parameter" });
    }
    if (typeof voiceId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(voiceId.trim())) {
      return res.status(400).json({ error: "Invalid voiceId parameter" });
    }
    const safeVoiceId = voiceId.trim();
    const highPriority = priority !== "low";

    const sanitizedTts = sanitizeServerElevenLabsText(text);
    if (!sanitizedTts.speakable) {
      return res.status(200).json({
        success: true,
        base64Data: null,
        skippedSilent: true,
        cachedInS3: false,
      });
    }

    const voiceSettings: Record<string, number> = {
      stability: typeof stability === 'number' && Number.isFinite(stability) ? stability : 0.5,
      similarity_boost: typeof similarityBoost === 'number' && Number.isFinite(similarityBoost) ? similarityBoost : 0.75,
    };

    interface ElevenLabsCallResult {
      ok: boolean;
      buffer?: Buffer;
      status?: number;
      errorData?: any;
    }

    // Hold the concurrency slot across both fetch and full response body read,
    // since ElevenLabs counts a TTS stream as active until the body finishes transferring.
    const executeElevenLabsTts = async (ttsText: string): Promise<ElevenLabsCallResult> => {
      for (let attempt = 0; attempt <= ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS.length; attempt++) {
        const result = await runWithElevenLabsLimit<ElevenLabsCallResult>(
          async () => {
            const ttsStartedAt = Date.now();
            const response = await fetch(
              `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(safeVoiceId)}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'xi-api-key': apiKey,
                },
                body: JSON.stringify({
                  text: ttsText,
                  model_id: "eleven_v4",
                  voice_settings: voiceSettings,
                }),
              },
            );
            if (!response.ok) {
              const errorData = await response.json().catch(() => ({ message: "Unknown error" }));
              recordApiCostEvent({
                provider: "elevenlabs",
                model: "eleven_v4",
                module: "TTS Narration",
                purpose: "Synthesize Passage Audio",
                callType: "tts",
                characterCount: ttsText.length,
                durationMs: Date.now() - ttsStartedAt,
                status: "error",
                errorMessage: String(errorData?.detail?.message || errorData?.message || `HTTP ${response.status}`),
                novelId: typeof novelId === "string" && novelId.trim() ? novelId.trim() : undefined,
              });
              return { ok: false, status: response.status, errorData };
            }
            const arrayBuffer = await response.arrayBuffer();
            recordApiCostEvent({
              provider: "elevenlabs",
              model: "eleven_v4",
              module: "TTS Narration",
              purpose: "Synthesize Passage Audio",
              callType: "tts",
              characterCount: ttsText.length,
              durationMs: Date.now() - ttsStartedAt,
              status: "success",
              novelId: typeof novelId === "string" && novelId.trim() ? novelId.trim() : undefined,
            });
            return { ok: true, buffer: Buffer.from(arrayBuffer) };
          },
          { highPriority },
        );

        if (
          !result.ok &&
          attempt < ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS.length &&
          isElevenLabsConcurrencyError(result.status ?? 0, result.errorData)
        ) {
          const jitter = Math.floor(Math.random() * 250);
          await new Promise((resolve) =>
            setTimeout(resolve, ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS[attempt] + jitter),
          );
          continue;
        }
        return result;
      }
      return { ok: false, status: 429, errorData: { message: "Too many concurrent requests" } };
    };

    try {
      let result = await executeElevenLabsTts(sanitizedTts.text);

      if (!result.ok) {
        const rawErrMsg = String(result.errorData?.detail?.message || result.errorData?.message || "");

        // Defensive retry if ElevenLabs v4 still considers the text empty after stripping tags/emojis
        if (result.status === 400 && /empty text/i.test(rawErrMsg)) {
          const strippedLeading = sanitizedTts.text.replace(/^\s*\[[^\]]*\]\s*/, "");
          const plainFallback = unwrapBracketsForSpeech(strippedLeading || sanitizedTts.text);
          if (plainFallback && plainFallback !== sanitizedTts.text && /[\p{L}\p{N}]/u.test(plainFallback)) {
            result = await executeElevenLabsTts(plainFallback);
            if (!result.ok) {
              const retryErrMsg = String(result.errorData?.detail?.message || result.errorData?.message || "");
              if (result.status === 400 && /empty text/i.test(retryErrMsg)) {
                return res.status(200).json({
                  success: true,
                  base64Data: null,
                  skippedSilent: true,
                  cachedInS3: false,
                });
              }
            }
          } else {
            return res.status(200).json({
              success: true,
              base64Data: null,
              skippedSilent: true,
              cachedInS3: false,
            });
          }
        }

        if (!result.ok) {
          const status = result.status ?? 400;
          const errorData = result.errorData || {};
          const isInvalidKey = 
            status === 401 || 
            status === 403 ||
            errorData.detail?.type === 'authentication_error' ||
            errorData.detail?.code === 'invalid_api_key' ||
            (errorData.detail?.status && String(errorData.detail.status).includes('invalid_api_key')) ||
            (errorData.detail?.message && errorData.detail.message.toLowerCase().includes('api key'));
          
          const statusCode = (status >= 400) ? 400 : status;
          return res.status(statusCode).json({ 
            error: isInvalidKey ? "Invalid ElevenLabs API Key" : "ElevenLabs API error", 
            message: errorData.detail?.message || errorData.message || (isInvalidKey 
              ? "The provided ElevenLabs API key is invalid. Please check your key in the ElevenLabs dashboard and update it in the Secrets panel."
              : "Unknown ElevenLabs error"),
            details: errorData 
          });
        }
      }

      const buffer = result.buffer!;
      const base64Data = buffer.toString('base64');

      let cachedInS3 = false;
      const s3Key = buildValidatedTtsS3Key({
        novelId,
        characterId,
        voiceIdentifier: safeVoiceId,
        text,
      });
      if (s3Key) {
        const cacheResult = await writeTtsAudioToS3Cache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: s3Key,
          audioBuffer: buffer,
          allowOverwrite: Boolean(req.authUser?.isAdmin && force === true),
        });
        cachedInS3 = cacheResult === "written" || cacheResult === "exists";
      }

      res.json({ success: true, base64Data, cachedInS3 });
    } catch (error) {
      console.warn("[ElevenLabs TTS Proxy]", error);
      res.status(400).json({ error: "ElevenLabs TTS request failed" });
    }
  });

  const ELEVENLABS_VOICES_CACHE_KEY = "reference-cache/elevenlabs/voices.json";
  const ELEVENLABS_VOICES_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

  // ElevenLabs Get Voices Proxy (with persistent S3 + memory cache)
  app.get("/api/tts/elevenlabs/voices", async (req, res) => {
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const forceRefresh =
      (req.query.refresh === "1" || req.query.refresh === "true") &&
      Boolean(req.authUser?.isAdmin);

    try {
      if (!forceRefresh) {
        const cached = await readPersistentJsonCache<{ payload?: any }>({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: ELEVENLABS_VOICES_CACHE_KEY,
          maxAgeMs: ELEVENLABS_VOICES_CACHE_TTL_MS,
        });
        if (cached?.payload && Array.isArray(cached.payload.voices)) {
          return res.json(cached.payload);
        }
      }

      const response = await fetch("https://api.elevenlabs.io/v1/voices", {
        headers: {
          'xi-api-key': apiKey,
        }
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const statusCode = (response.status >= 400) ? 400 : response.status;
        return res.status(statusCode).json({ 
          error: "Failed to fetch voices from ElevenLabs",
          message: errorData.detail?.message || "Unknown error"
        });
      }

      const data = await response.json();
      if (data && Array.isArray(data.voices)) {
        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: process.env.AWS_S3_BUCKET_NAME,
          key: ELEVENLABS_VOICES_CACHE_KEY,
          data: { version: 1, payload: data },
          maxBytes: 4 * 1024 * 1024,
        }).catch((err) => {
          console.warn("[ElevenLabs Voices] Cache write failed:", err);
        });
      }
      res.json(data);
    } catch (error) {
      console.error("ElevenLabs Get Voices failed:", error);
      res.status(400).json({ error: "Failed to connect to ElevenLabs API" });
    }
  });

  const buildVoiceDesignDescription = (
    rawDescription: unknown,
    traits: { gender?: string; age?: string; accent?: string; accentStrength?: number }
  ): string => {
    let base = typeof rawDescription === "string" ? rawDescription.trim() : "";
    if (!base) return "";

    const lower = base.toLowerCase();
    const extraTraits: string[] = [];

    const ageMap: Record<string, string> = {
      young: "young",
      middle_aged: "middle-aged",
      old: "older",
    };
    if (traits.age) {
      const ageLabel = ageMap[traits.age] || traits.age.replace(/_/g, " ");
      if (!lower.includes(ageLabel) && !(traits.age === "old" && lower.includes("elderly"))) {
        extraTraits.push(ageLabel);
      }
    }

    if (traits.gender) {
      const genderLabel = traits.gender.toLowerCase();
      if (!lower.includes(genderLabel)) {
        extraTraits.push(genderLabel);
      }
    }

    if (traits.accent) {
      const accentLabel = traits.accent.toLowerCase();
      if (!lower.includes(accentLabel)) {
        const strength = Number(traits.accentStrength);
        if (Number.isFinite(strength) && strength >= 1.5) {
          extraTraits.push(`strong ${accentLabel} accent`);
        } else if (Number.isFinite(strength) && strength <= 0.6) {
          extraTraits.push(`subtle ${accentLabel} accent`);
        } else {
          extraTraits.push(`${accentLabel} accent`);
        }
      }
    }

    if (extraTraits.length > 0) {
      const cleanedBase = base.replace(/[.;,\s]+$/, "");
      base = `${cleanedBase} (${extraTraits.join(", ")})`;
    }

    return base.slice(0, 1000);
  };

  const extractElevenLabsErrorMessage = (errorData: any, fallbackText: string): string => {
    if (typeof errorData?.detail?.message === "string" && errorData.detail.message.trim()) {
      return errorData.detail.message;
    }
    if (typeof errorData?.detail === "string" && errorData.detail.trim()) {
      return errorData.detail;
    }
    if (Array.isArray(errorData?.detail) && errorData.detail.length > 0) {
      return errorData.detail
        .map((item: any) => item?.msg || JSON.stringify(item))
        .join("; ");
    }
    if (typeof errorData?.message === "string" && errorData.message.trim()) {
      return errorData.message;
    }
    return fallbackText || "Unknown ElevenLabs error";
  };

  // ElevenLabs Generate Voice Design Preview
  app.post("/api/tts/elevenlabs/generate-voice-preview", async (req, res) => {
    const { voiceDescription, text, gender, accent, age, accentStrength } = req.body;
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const enrichedDescription = buildVoiceDesignDescription(voiceDescription, {
      gender,
      age,
      accent,
      accentStrength,
    });

    if (enrichedDescription.length < 20) {
      return res.status(400).json({
        error: "Invalid voice description",
        message: "Voice description must be at least 20 characters.",
      });
    }

    const trimmedText = typeof text === "string" ? text.trim() : "";
    const requestPayload: Record<string, any> = {
      voice_description: enrichedDescription,
      ...(trimmedText.length >= 100
        ? { text: trimmedText.slice(0, 1000), auto_generate_text: false }
        : { auto_generate_text: true }),
    };

    try {
      const endpoints = [
        "https://api.elevenlabs.io/v1/text-to-voice/design",
        "https://api.elevenlabs.io/v1/text-to-voice/create-previews",
      ];

      type PreviewAttemptResult = {
        ok: boolean;
        status: number;
        contentType: string;
        generatedVoiceId: string | null;
        bodyBuffer: Buffer;
        endpoint: string;
      };

      let lastResult: PreviewAttemptResult | null = null;

      const previewStartedAt = Date.now();
      for (const url of endpoints) {
        console.log(`[ElevenLabs] Trying voice preview design. URL: ${url}`);
        const attemptResult = await runWithElevenLabsLimit<PreviewAttemptResult>(async () => {
          const response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'xi-api-key': apiKey,
            },
            body: JSON.stringify(requestPayload),
          });
          const bodyBuffer = Buffer.from(await response.arrayBuffer());
          return {
            ok: response.ok,
            status: response.status,
            contentType: response.headers.get("content-type") || "",
            generatedVoiceId: response.headers.get("generated_voice_id"),
            bodyBuffer,
            endpoint: url,
          };
        });

        lastResult = attemptResult;
        if (attemptResult.ok) break;
        if (attemptResult.status !== 404) break;
      }

      const previewChars = Math.max(
        trimmedText.length,
        enrichedDescription.length,
        300,
      );
      if (!lastResult || !lastResult.ok) {
        recordApiCostEvent({
          provider: "elevenlabs",
          model: "elevenlabs-voice-design",
          module: "Voice Studio",
          purpose: "Generate Custom Voice Preview",
          callType: "voice-design",
          characterCount: previewChars,
          durationMs: Date.now() - previewStartedAt,
          status: "error",
          errorMessage: `HTTP ${lastResult?.status || 500}`,
        });
      } else {
        recordApiCostEvent({
          provider: "elevenlabs",
          model: "elevenlabs-voice-design",
          module: "Voice Studio",
          purpose: "Generate Custom Voice Preview",
          callType: "voice-design",
          characterCount: previewChars * 3,
          durationMs: Date.now() - previewStartedAt,
          status: "success",
        });
      }

      if (!lastResult || !lastResult.ok) {
        const errorText = lastResult ? lastResult.bodyBuffer.toString("utf8") : "No response from ElevenLabs";
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }

        const status = lastResult?.status || 500;
        const lastEndpoint = lastResult?.endpoint || "";
        console.warn(`[ElevenLabs Voice Design] Status ${status} at ${lastEndpoint}:`, errorData);

        let message = extractElevenLabsErrorMessage(errorData, errorText);
        if (status === 404 && message === errorText) {
          message = `Voice Design endpoint not found (404) at ${lastEndpoint}. Verify your ElevenLabs API key and plan permissions.`;
        }

        return res.status(status).json({
          error: "ElevenLabs Voice Design failed",
          message,
          details: errorData,
        });
      }

      const contentType = lastResult.contentType;
      if (contentType.includes("application/json")) {
        const data = JSON.parse(lastResult.bodyBuffer.toString("utf8"));
        const previews = Array.isArray(data?.previews) ? data.previews : [];
        const firstPreview = previews[0];

        if (!firstPreview?.audio_base_64 || !firstPreview?.generated_voice_id) {
          return res.status(502).json({
            error: "ElevenLabs Voice Design failed",
            message: "ElevenLabs returned no playable voice previews.",
          });
        }

        return res.json({
          success: true,
          previewId: firstPreview.generated_voice_id,
          base64Data: firstPreview.audio_base_64,
          previewText: data?.text,
          previews: previews.map((p: any) => ({
            previewId: p.generated_voice_id,
            base64Data: p.audio_base_64,
            mediaType: p.media_type,
            durationSecs: p.duration_secs,
          })),
        });
      }

      // Fallback for legacy binary audio responses
      const previewId = lastResult.generatedVoiceId;
      const base64Data = lastResult.bodyBuffer.toString('base64');

      res.json({ success: true, previewId, base64Data });
    } catch (error: any) {
      console.error("ElevenLabs Voice Design Preview failed:", error);
      res.status(400).json({
        error: "Voice design preview failed",
        message: error?.message || "Voice design preview failed",
      });
    }
  });

  // ElevenLabs Create Voice from Design
  app.post("/api/tts/elevenlabs/create-voice-from-preview", async (req, res) => {
    const { voiceName, voiceDescription, previewId } = req.body;
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (!previewId || typeof previewId !== "string") {
      return res.status(400).json({
        error: "Missing preview ID",
        message: "Please generate a voice preview before saving.",
      });
    }

    const safeName = String(voiceName || "Custom Voice").trim().slice(0, 100) || "Custom Voice";
    let safeDescription = typeof voiceDescription === "string" ? voiceDescription.trim() : "";
    if (safeDescription.length < 20) {
      safeDescription = `${safeDescription ? `${safeDescription} - ` : ""}Custom designed ElevenLabs voice for narration.`.slice(0, 1000);
    } else {
      safeDescription = safeDescription.slice(0, 1000);
    }

    try {
      const endpoints = [
        "https://api.elevenlabs.io/v1/text-to-voice",
      ];

      let lastResponse: globalThis.Response | null = null;
      let lastEndpoint = "";

      for (const url of endpoints) {
        lastEndpoint = url;
        console.log(`[ElevenLabs] Creating voice from design. URL: ${url}`);
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': apiKey,
          },
          body: JSON.stringify({
            voice_name: safeName,
            voice_description: safeDescription,
            generated_voice_id: previewId,
          }),
        });

        lastResponse = response;
        if (response.ok) break;
        if (response.status !== 404) break;
      }

      if (!lastResponse || !lastResponse.ok) {
        const errorText = lastResponse ? await lastResponse.text() : "No response from ElevenLabs";
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }

        const status = lastResponse?.status || 500;
        console.error("ElevenLabs Create Voice API error:", {
          status,
          statusText: lastResponse?.statusText,
          errorData,
          url: lastEndpoint,
          body: { voiceName: safeName, previewId }
        });

        const message = extractElevenLabsErrorMessage(errorData, errorText);

        return res.status(status).json({
          error: "ElevenLabs Create Voice failed",
          message,
          details: errorData,
        });
      }

      const data = await lastResponse.json(); // { voice_id: "..." }
      void deletePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: process.env.AWS_S3_BUCKET_NAME,
        key: ELEVENLABS_VOICES_CACHE_KEY,
      });
      res.json({ success: true, voiceId: data.voice_id });
    } catch (error: any) {
      console.error("ElevenLabs Create Voice failed:", error);
      res.status(400).json({
        error: "Voice creation failed",
        message: error?.message || "Voice creation failed",
      });
    }
  });
 
  // ElevenLabs Search Voice Library (shared voices)
  const handleElevenLabsSearchLibrary: express.RequestHandler = async (req, res) => {
    const {
      description = "",
      search = "",
      gender = "",
      age = "",
      accent = "",
      category = "",
      pageSize = 30,
      page = 0,
    } = req.body || {};

    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const STOP_WORDS = new Set([
      "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
      "has", "have", "he", "her", "his", "in", "into", "is", "it", "its", "of",
      "on", "or", "she", "that", "the", "their", "them", "they", "this", "to",
      "was", "who", "whom", "whose", "with", "very", "quite", "rather", "life",
      "story", "book", "novel", "character", "narrator", "voice", "voices",
      "person", "man", "woman", "one", "two", "more", "most", "about", "after",
      "before", "during", "through", "between", "under", "over", "always",
      "never", "often", "sometimes", "well", "also", "been", "being", "where",
      "when", "while", "what", "which", "will", "would", "could", "should",
    ]);

    const VOCAL_AND_PERSONALITY_TERMS = new Set([
      "warm", "deep", "gravelly", "raspy", "smooth", "soft", "gentle", "calm",
      "commanding", "authoritative", "aristocratic", "noble", "refined", "posh",
      "cynical", "sarcastic", "witty", "playful", "cheerful", "bright", "sweet",
      "innocent", "shy", "timid", "quiet", "melancholic", "brooding", "dark",
      "mysterious", "sinister", "stern", "harsh", "gruff", "bold", "confident",
      "charismatic", "charming", "elegant", "poetic", "dramatic", "theatrical",
      "energetic", "lively", "spirited", "fiery", "passionate", "wise", "patient",
      "kind", "compassionate", "cold", "aloof", "arrogant", "proud", "humble",
      "wealthy", "scholarly", "intellectual", "eccentric", "quirky", "nervous",
      "anxious", "weary", "sad", "tragic", "romantic", "heroic", "noble",
      "military", "soldier", "officer", "king", "queen", "prince", "princess",
      "wizard", "scholar", "detective", "doctor", "priest", "villain", "mentor",
      "storyteller", "narrator", "baritone", "tenor", "alto", "soprano", "husky",
      "crisp", "clear", "resonant", "rich", "velvety", "soothing", "intense",
    ]);

    const tokenize = (input: string): string[] => {
      return (input || "")
        .toLowerCase()
        .replace(/[^a-z\s-]/g, " ")
        .split(/\s+/)
        .map((w) => w.replace(/^-+|-+$/g, ""))
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    };

    const descTokens = Array.from(new Set(tokenize(description)));
    const priorityKeywords = descTokens.filter((w) => VOCAL_AND_PERSONALITY_TERMS.has(w));
    const fallbackKeywords = descTokens.slice(0, 4);
    const derivedSearch =
      typeof search === "string" && search.trim()
        ? search.trim()
        : (priorityKeywords.length > 0 ? priorityKeywords.slice(0, 2) : fallbackKeywords.slice(0, 2)).join(" ");

    const fetchSharedVoices = async (searchTerm: string, overrideAge?: string, overrideAccent?: string) => {
      const params = new URLSearchParams();
      params.set("page_size", String(Math.min(100, Math.max(10, Number(pageSize) || 35))));
      if (Number(page) > 0) params.set("page", String(Number(page)));
      params.set("language", "en");
      params.set("sort", "usage_character_count_1y");

      if (searchTerm.trim()) params.set("search", searchTerm.trim());
      if (gender && gender !== "all") params.set("gender", String(gender));
      const effectiveAge = overrideAge !== undefined ? overrideAge : age;
      if (effectiveAge && effectiveAge !== "all") params.set("age", String(effectiveAge));
      const effectiveAccent = overrideAccent !== undefined ? overrideAccent : accent;
      if (effectiveAccent && effectiveAccent !== "all") params.set("accent", String(effectiveAccent));
      if (category && category !== "all") params.set("category", String(category));

      const url = `https://api.elevenlabs.io/v1/shared-voices?${params.toString()}`;
      const response = await fetch(url, {
        headers: { "xi-api-key": apiKey },
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }
        const message = extractElevenLabsErrorMessage(errorData, errorText);
        throw Object.assign(new Error(message), { status: response.status, details: errorData });
      }

      return await response.json();
    };

    try {
      let data = await fetchSharedVoices(derivedSearch);
      let combinedVoices: any[] = Array.isArray(data?.voices) ? [...data.voices] : [];
      let matchedStrategy = derivedSearch ? `search:${derivedSearch}` : "filters";

      // If strict keyword query returned few results, broaden gracefully while keeping exact hits first
      if (combinedVoices.length < 6 && derivedSearch) {
        const seenIds = new Set(combinedVoices.map((v: any) => v.voice_id));

        const singleTopTerm = derivedSearch.split(/\s+/)[0] || "";
        if (singleTopTerm && singleTopTerm !== derivedSearch) {
          const singleData = await fetchSharedVoices(singleTopTerm).catch(() => null);
          if (Array.isArray(singleData?.voices)) {
            for (const v of singleData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }

        if (combinedVoices.length < 6) {
          const broadData = await fetchSharedVoices("").catch(() => null);
          if (Array.isArray(broadData?.voices)) {
            matchedStrategy = combinedVoices.length > 0 ? `${matchedStrategy}+broadened` : "filters-broadened";
            for (const v of broadData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }

        // If age+accent together were still too narrow, relax accent then age
        if (combinedVoices.length < 4 && (accent || age)) {
          const relaxedData = await fetchSharedVoices(singleTopTerm, age, "").catch(() => null);
          if (Array.isArray(relaxedData?.voices)) {
            for (const v of relaxedData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }
      }

      // Rank candidates against the character description & manual search terms
      const rankingTokens = Array.from(
        new Set([...tokenize(description), ...tokenize(search)])
      );

      const scoredVoices = combinedVoices.map((voice: any, idx: number) => {
        const haystack = [
          voice.name,
          voice.description,
          voice.descriptive,
          voice.use_case,
          voice.accent,
          voice.age,
          voice.gender,
          voice.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        let score = Math.max(0, 20 - idx * 0.25);
        for (const tok of rankingTokens) {
          if (haystack.includes(tok)) {
            score += VOCAL_AND_PERSONALITY_TERMS.has(tok) ? 14 : 7;
          }
        }
        if (voice.use_case === "narrative_story" || voice.use_case === "characters_animation") {
          score += 6;
        }
        if (voice.category === "high_quality" || voice.category === "professional") {
          score += 3;
        }

        return {
          voice_id: voice.voice_id,
          public_owner_id: voice.public_owner_id,
          name: voice.name,
          category: voice.category,
          accent: voice.accent,
          age: voice.age,
          gender: voice.gender,
          language: voice.language,
          locale: voice.locale,
          description: voice.description,
          descriptive: voice.descriptive,
          use_case: voice.use_case,
          preview_url: voice.preview_url,
          is_added_by_user: Boolean(voice.is_added_by_user),
          cloned_by_count: voice.cloned_by_count,
          featured: Boolean(voice.featured),
          relevanceScore: Math.round(score),
        };
      });

      if (rankingTokens.length > 0) {
        scoredVoices.sort((a, b) => b.relevanceScore - a.relevanceScore);
      }

      res.json({
        success: true,
        voices: scoredVoices,
        hasMore: Boolean(data?.has_more),
        totalCount: data?.total_count ?? scoredVoices.length,
        usedSearchTerms: derivedSearch,
        matchedStrategy,
      });
    } catch (error: any) {
      const status = typeof error?.status === "number" ? error.status : 400;
      console.error("ElevenLabs Search Voice Library failed:", error);
      res.status(status).json({
        error: "ElevenLabs Voice Library search failed",
        message: error?.message || "Failed to search ElevenLabs Voice Library",
      });
    }
  };
  app.post("/api/tts/elevenlabs/search-library", handleElevenLabsSearchLibrary);

  // ElevenLabs Add Shared Voice from Voice Library to personal workspace
  app.post("/api/tts/elevenlabs/add-shared-voice", async (req, res) => {
    const { publicOwnerId, voiceId, voiceName } = req.body || {};
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (!voiceId || typeof voiceId !== "string") {
      return res.status(400).json({
        error: "Missing voice ID",
        message: "A valid ElevenLabs voice ID is required.",
      });
    }

    if (!publicOwnerId || typeof publicOwnerId !== "string") {
      return res.status(400).json({
        error: "Missing owner ID",
        message: "Could not add shared voice because publicOwnerId is missing.",
      });
    }

    const safeName =
      String(voiceName || "Character Voice").trim().slice(0, 100) ||
      "Character Voice";

    try {
      const url = `https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(publicOwnerId)}/${encodeURIComponent(voiceId)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          new_name: safeName,
          bookmarked: true,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }
        const message = extractElevenLabsErrorMessage(errorData, errorText);

        // If the voice already exists in the user's personal voice collection, return the voiceId gracefully
        if (
          message.toLowerCase().includes("already") &&
          message.toLowerCase().includes("voice")
        ) {
          return res.json({ success: true, voiceId, alreadyAdded: true });
        }

        return res.status(response.status).json({
          error: "Failed to add voice from Voice Library",
          message,
          details: errorData,
        });
      }

      const data = await response.json();
      void deletePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: process.env.AWS_S3_BUCKET_NAME,
        key: ELEVENLABS_VOICES_CACHE_KEY,
      });
      res.json({
        success: true,
        voiceId: data?.voice_id || voiceId,
      });
    } catch (error: any) {
      console.error("ElevenLabs Add Shared Voice failed:", error);
      res.status(400).json({
        error: "Failed to add voice from Voice Library",
        message: error?.message || "Failed to add shared voice",
      });
    }
  });

  // ElevenLabs Get Subscription
  app.get("/api/tts/elevenlabs/subscription", async (req, res) => {
    const rawApiKey = process.env.ELEVENLABS_API_KEY;
    const apiKey = rawApiKey?.trim();
    if (!apiKey) return res.status(400).json({ error: "No API key" });

    try {
      const response = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
        headers: { "xi-api-key": apiKey }
      });
      if (!response.ok) throw new Error("Failed to fetch subscription");
      const data = await response.json();
      res.json(data);
    } catch (error) {
      res.status(400).json({ error: "Failed to get subscription" });
    }
  });

  // Library-wide PostgreSQL full-text search: explicit user-triggered warm-up ping
  app.post("/api/library-search/warm", async (_req, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({ error: "Library search is not available." });
    }
    try {
      await warmLibrarySearchPool();
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "Search service is waking up. Please retry shortly." });
    }
  });

  // Library-wide PostgreSQL full-text search across all indexed books
  app.get("/api/library-search", async (req, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({ error: "Library search is not available." });
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q.length < 2) {
      return res.status(400).json({ error: "Please enter at least 2 characters to search." });
    }
    if (q.length > 200) {
      return res.status(400).json({ error: "Search query must be 200 characters or fewer." });
    }

    const novelId =
      typeof req.query.novelId === "string" && req.query.novelId.trim()
        ? req.query.novelId.trim()
        : undefined;
    if (novelId && !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid book filter." });
    }

    const author =
      typeof req.query.author === "string" && req.query.author.trim()
        ? req.query.author.trim().slice(0, 120)
        : undefined;

    const rawScope = typeof req.query.scope === "string" ? req.query.scope.trim().toLowerCase() : "all";
    const scope =
      rawScope === "characters" ||
      rawScope === "chapters" ||
      rawScope === "scenes" ||
      rawScope === "text"
        ? rawScope
        : "all";

    const rawMode = typeof req.query.mode === "string" ? req.query.mode.trim().toLowerCase() : "keyword";
    const mode = rawMode === "hybrid" || rawMode === "semantic" ? "hybrid" : "keyword";
    const skipAutoCorrect = req.query.exact === "1" || req.query.exact === "true";

    const rawLimit = typeof req.query.limit === "string" ? Number(req.query.limit) : 24;
    const rawOffset = typeof req.query.offset === "string" ? Number(req.query.offset) : 0;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50) : 24;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

    try {
      const archivedSet = await getArchivedBookIdsSet({
        getS3Client,
        getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
      });
      if (novelId && archivedSet.has(novelId)) {
        res.setHeader("Cache-Control", "private, max-age=30");
        return res.json({
          query: q,
          effectiveQuery: q,
          mode,
          scope,
          didYouMean: null,
          autoCorrectedFrom: null,
          expandedTerms: [],
          semanticUsed: false,
          characters: [],
          totalCharacters: 0,
          hasMoreCharacters: false,
          chapters: [],
          totalChapters: 0,
          hasMoreChapters: false,
          scenes: [],
          totalScenes: 0,
          hasMoreScenes: false,
          matches: [],
          totalMatches: 0,
          totalCapped: false,
          hasMore: false,
          limit,
          offset,
          indexedBookCount: 0,
          durationMs: 0,
        });
      }
      const result = await searchLibraryPassages({
        query: q,
        mode,
        scope,
        novelId,
        author,
        limit,
        offset,
        skipAutoCorrect,
      });
      if (archivedSet.size > 0) {
        const filteredChars = result.characters.filter((c) => !archivedSet.has(c.novelId));
        const filteredChapters = result.chapters.filter((c) => !archivedSet.has(c.novelId));
        const filteredScenes = result.scenes.filter((s) => !archivedSet.has(s.novelId));
        const filteredMatches = result.matches.filter((m) => !archivedSet.has(m.novelId));
        const removedChars = result.characters.length - filteredChars.length;
        const removedChapters = result.chapters.length - filteredChapters.length;
        const removedScenes = result.scenes.length - filteredScenes.length;
        const removedMatches = result.matches.length - filteredMatches.length;
        result.characters = filteredChars;
        result.totalCharacters = Math.max(filteredChars.length, result.totalCharacters - removedChars);
        result.chapters = filteredChapters;
        result.totalChapters = Math.max(filteredChapters.length, result.totalChapters - removedChapters);
        result.scenes = filteredScenes;
        result.totalScenes = Math.max(filteredScenes.length, result.totalScenes - removedScenes);
        result.matches = filteredMatches;
        result.totalMatches = Math.max(filteredMatches.length, result.totalMatches - removedMatches);
      }
      res.setHeader("Cache-Control", "private, max-age=30");
      return res.json(result);
    } catch (err) {
      if (isTooManyConnectionsError(err)) {
        return res
          .status(503)
          .json({ error: "Search service is busy right now. Please try again in a few seconds." });
      }
      return res.status(500).json({ error: "Search failed. Please try again." });
    }
  });

  const loadMergedCatalogNovelsForRelated = async (): Promise<NovelMetadata[]> => {
    const manifestDeps = {
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    };
    const [coreEntry, importedNovels, archivedIds] = await Promise.all([
      loadCatalogBundleFromS3("core", staticCatalogDeps).catch(() => null),
      loadImportedCatalogNovelsFromS3(manifestDeps).catch(() => [] as NovelMetadata[]),
      getArchivedBookIdsSet(manifestDeps).catch(() => new Set<string>()),
    ]);

    const combinedById = new Map<string, NovelMetadata>();
    const coreList = coreEntry?.payload?.novelsMetadata || [];
    for (const n of coreList) {
      if (n && !archivedIds.has(n.id)) {
        combinedById.set(n.id, n);
      }
    }
    for (const n of importedNovels) {
      if (!n || archivedIds.has(n.id)) continue;
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing ? { ...existing, ...n, homepage: n.homepage || existing.homepage } : n,
      );
    }
    return Array.from(combinedById.values());
  };

  const relatedBooksDeps = {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    getGenAI,
    getAllCatalogNovels: loadMergedCatalogNovelsForRelated,
  };

  // Public: Gemini-curated related imported + unimported books, cached in S3 until regenerated
  app.get("/api/related-novels/:novelId", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!novelId || novelId.length > 100 || !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novel ID." });
    }
    try {
      const { result, cached } = await getOrGenerateRelatedBooks(
        novelId,
        relatedBooksDeps,
        { forceRegenerate: false },
      );
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        novelId: result.novelId,
        generatedAt: result.generatedAt,
        cached,
        imported: result.imported,
        unimported: result.unimported,
      });
    } catch (err: any) {
      const message = err?.message || "Failed to load related books.";
      const status = /not found/i.test(message) ? 404 : 502;
      console.error(`[RelatedBooks] GET failed for ${novelId}:`, message);
      return res.status(status).json({ error: message });
    }
  });

  // Regenerate Gemini-curated related imported + unimported books and overwrite the S3 cache
  app.post("/api/related-novels/:novelId/regenerate", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!novelId || novelId.length > 100 || !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novel ID." });
    }
    try {
      const { result } = await getOrGenerateRelatedBooks(
        novelId,
        relatedBooksDeps,
        { forceRegenerate: true },
      );
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        novelId: result.novelId,
        generatedAt: result.generatedAt,
        cached: false,
        regenerated: true,
        imported: result.imported,
        unimported: result.unimported,
      });
    } catch (err: any) {
      const message = err?.message || "Failed to regenerate related books.";
      const status = /not found/i.test(message) ? 404 : 502;
      console.error(`[RelatedBooks] Regenerate failed for ${novelId}:`, message);
      return res.status(status).json({ error: message });
    }
  });

  // Admin: inspect library full-text search index coverage & background job progress
  app.get(
    "/api/admin/search-index/status",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const status = await getSearchIndexStatus();
        return res.json({
          status,
          job: getReindexJobSnapshot(),
          embeddingJob: getEmbeddingJobSnapshot(),
        });
      } catch {
        return res.status(500).json({ error: "Failed to load search index status." });
      }
    },
  );

  // Admin: start or stop resumable full passage-level semantic embedding backfill
  app.post(
    "/api/admin/search-index/embed",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      if (!isSqlConfigured()) {
        return res.status(503).json({ error: "Search database is not configured." });
      }
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const action = (body as { action?: unknown }).action;
        if (action === "stop") {
          requestStopEmbeddingJob();
          return res.json({ stopping: true, embeddingJob: getEmbeddingJobSnapshot() });
        }

        const rawIds = (body as { novelIds?: unknown }).novelIds;
        let novelIds: string[] | undefined;
        if (Array.isArray(rawIds)) {
          novelIds = rawIds
            .filter((v): v is string => typeof v === "string" && /^[a-z0-9-]+$/i.test(v))
            .slice(0, 600);
        }
        const rawMaxBooks = Number((body as { maxBooks?: unknown }).maxBooks);
        const maxBooks = Number.isFinite(rawMaxBooks) && rawMaxBooks > 0 ? Math.min(rawMaxBooks, 600) : 600;

        const currentJob = getEmbeddingJobSnapshot();
        if (!currentJob.running) {
          void runPassageEmbeddingBackfill({ novelIds, maxBooks, batchSize: 100 }).catch((err) => {
            console.error("[Embeddings] Background backfill failed:", err);
          });
        }
        return res.status(202).json({
          started: !currentJob.running,
          embeddingJob: getEmbeddingJobSnapshot(),
        });
      } catch {
        return res.status(500).json({ error: "Failed to start semantic embedding backfill." });
      }
    },
  );

  // Admin: trigger background indexing of missing or specified books into Cloud SQL
  app.post(
    "/api/admin/search-index/reindex",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      if (!isSqlConfigured()) {
        return res.status(503).json({ error: "Search database is not configured." });
      }
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const force = Boolean((body as { force?: unknown }).force);
        const rawIds = (body as { novelIds?: unknown }).novelIds;
        let novelIds: string[] | undefined;
        if (Array.isArray(rawIds)) {
          novelIds = rawIds
            .filter((v): v is string => typeof v === "string" && /^[a-z0-9-]+$/i.test(v))
            .slice(0, 600);
        }

        const currentJob = getReindexJobSnapshot();
        if (!currentJob.running) {
          void ensureServerCatalogHydrated(staticCatalogDeps)
            .catch(() => {})
            .then(() => runCatalogReindex({ novelIds, force, concurrency: 3 }))
            .catch((err) => {
              console.error("[SearchIndex] Background reindex failed:", err);
            });
        }
        return res.status(202).json({
          started: !currentJob.running,
          job: getReindexJobSnapshot(),
        });
      } catch {
        return res.status(500).json({ error: "Failed to start search reindex." });
      }
    },
  );

  // Admin: API Cost & Token Usage Dashboard endpoints (guarded by app.use("/api/admin", requireAdminMiddleware))
  const parseCostFiltersFromQuery = (req: express.Request): CostDashboardFilters => {
    const q = req.query || {};
    const str = (key: string) =>
      typeof q[key] === "string" ? String(q[key]).trim().slice(0, 120) : undefined;
    const rawRange = str("range");
    const range: CostDashboardFilters["range"] =
      rawRange === "1h" ||
      rawRange === "24h" ||
      rawRange === "7d" ||
      rawRange === "30d" ||
      rawRange === "all" ||
      rawRange === "custom"
        ? rawRange
        : "30d";
    const limitVal = Number.parseInt(str("limit") || "25", 10);
    const offsetVal = Number.parseInt(str("offset") || "0", 10);
    return {
      range,
      startTime: str("startTime"),
      endTime: str("endTime"),
      ledgerStartTime: str("ledgerStartTime"),
      ledgerEndTime: str("ledgerEndTime"),
      provider: str("provider"),
      module: str("module"),
      model: str("model"),
      callType: str("callType"),
      status: str("status"),
      novelId: str("novelId"),
      search: str("search"),
      limit: Number.isFinite(limitVal) ? limitVal : 25,
      offset: Number.isFinite(offsetVal) ? offsetVal : 0,
    };
  };

  app.get("/api/admin/cost-dashboard/summary", async (req, res) => {
    try {
      const filters = parseCostFiltersFromQuery(req);
      const summary = await getCostDashboardSummary(filters);
      return res.json(summary);
    } catch (err: any) {
      console.error("[CostDashboard] Failed to compute summary:", err);
      return res.status(500).json({
        error: "Failed to load API cost dashboard summary",
        message: err?.message || "Unexpected error",
      });
    }
  });

  app.get("/api/admin/cost-dashboard/export.csv", async (req, res) => {
    try {
      const filters = parseCostFiltersFromQuery(req);
      const csv = await exportCostEventsCsv(filters);
      const dateSlug = new Date().toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="api-cost-ledger-${dateSlug}.csv"`,
      );
      return res.send(csv);
    } catch (err: any) {
      console.error("[CostDashboard] Failed to export CSV:", err);
      return res.status(500).json({ error: "Failed to export API cost CSV" });
    }
  });

  app.post("/api/admin/cost-dashboard/clear", async (_req, res) => {
    try {
      const result = await clearApiCostLedger();
      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("[CostDashboard] Failed to clear ledger:", err);
      return res.status(500).json({ error: "Failed to clear API cost ledger" });
    }
  });

  // Catch-all for API routes to prevent falling through to Vite/SPA
  app.use("/api", (req, res) => {
    console.warn(`API route not found: ${req.method} ${req.originalUrl}`);
    res.status(404).json({ 
      error: "API route not found", 
      method: req.method, 
      path: req.originalUrl || req.url,
      suggestion: "Check if the route is defined in server.ts and matches the method and path exactly."
    });
  });

  // Global error handler
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("Unhandled server error:", err);
    if (req.path.startsWith('/api')) {
      res.status(400).json({ 
        error: "Internal server error", 
        message: err.message,
        path: req.path
      });
    } else {
      next(err);
    }
  });

  // Vite middleware for development only; published builds with dist/index.html always serve prebuilt dist/
  // even when Cloud Run does not explicitly set NODE_ENV=production.
  const hasBuiltDist =
    fs.existsSync(path.join(process.cwd(), "dist", "index.html")) ||
    fs.existsSync(path.join(__dirname, "dist", "index.html"));
  const isExplicitDev = process.env.NODE_ENV === "development";
  let createViteServer: (typeof import("vite"))["createServer"] | null = null;
  if (isExplicitDev || (!hasBuiltDist && process.env.NODE_ENV !== "production")) {
    try {
      const viteMod = await import("vite");
      createViteServer = viteMod.createServer;
    } catch {
      createViteServer = null;
    }
  }

  const shutdownHooks: Array<() => Promise<void> | void> = [];
  let isShuttingDown = false;
  const runGracefulShutdown = async (signal: NodeJS.Signals) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    const forceExitTimer = setTimeout(() => {
      process.exit(0);
    }, 2500);
    forceExitTimer.unref();
    try {
      await Promise.allSettled([
        ...shutdownHooks.map((hook) => Promise.resolve().then(() => hook())),
        closeSqlPool(),
      ]);
    } catch (err) {
      console.warn(`[Server] Shutdown cleanup warning (${signal}):`, err);
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };
  process.once("SIGINT", () => {
    void runGracefulShutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void runGracefulShutdown("SIGTERM");
  });

  if (createViteServer) {
    const isHmrDisabled = process.env.DISABLE_HMR === "true";
    const httpServer = http.createServer(app);
    shutdownHooks.push(
      () =>
        new Promise<void>((resolve) => {
          httpServer.close(() => resolve());
        }),
    );

    if (isHmrDisabled) {
      app.get("/@vite/client", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(`
const noop = () => {};
export class ErrorOverlay extends HTMLElement {}
const overlayId = "vite-error-overlay";
if (globalThis.customElements && !globalThis.customElements.get(overlayId)) {
  globalThis.customElements.define(overlayId, ErrorOverlay);
}
export function createHotContext() {
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
const cspNonce = "document" in globalThis ? document.querySelector("meta[property=csp-nonce]")?.nonce : undefined;
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) style.setAttribute("nonce", cspNonce);
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
`);
      });
    }

    app.get("/dev-sw.js", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(`
self.addEventListener("install", () => {
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.includes("workbox")).map((k) => caches.delete(k)));
      await self.registration.unregister();
    } catch {}
  })());
});
`);
    });

    // Guarantee /api/* never falls through to Vite's SPA HTML fallback (which causes
    // "Unexpected token '<', <!doctype ... is not valid JSON" in client JSON parsers).
    app.use("/api", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).json({ error: "API endpoint not found." });
    });
    app.use(
      "/api",
      (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        if (res.headersSent) return;
        const message = err instanceof Error ? err.message : "Internal server error.";
        res.setHeader("Cache-Control", "no-store");
        res.status(500).json({ error: message });
      },
    );

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        preTransformRequests: false,
        hmr: isHmrDisabled ? false : { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);

    httpServer.requestTimeout = 360_000;
    httpServer.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://0.0.0.0:${PORT}`);
    });

    // Dev-only local Unix domain socket (chmod 0600, unreachable over TCP/network)
    // allowing same-UID local CLI import scripts to query ElevenLabs Voice Library
    // and sync metadata/all_voice_assignments.json while keeping all HTTP routes
    // strictly protected by Firebase admin authentication.
    const ipcSocketPath = path.join(os.tmpdir(), "novel-navigator-import-ipc.sock");
    try {
      if (fs.existsSync(ipcSocketPath)) {
        fs.unlinkSync(ipcSocketPath);
      }
    } catch {
      // Ignore stale socket cleanup errors
    }

    const internalImportApp = express();
    internalImportApp.use(express.json({ limit: "15mb" }));
    internalImportApp.use(apiCostContextMiddleware);
    internalImportApp.post("/internal/tts/elevenlabs/search-library", handleElevenLabsSearchLibrary);
    internalImportApp.post("/internal/gemini/generate-json", async (req, res) => {
      try {
        const gAI = getGenAI();
        if (!gAI) {
          return res.status(503).json({ error: "GEMINI_API_KEY not configured on dev server" });
        }
        const { model, prompt, responseSchema, temperature, module, purpose, novelId } = req.body || {};
        if (!prompt || typeof prompt !== "string") {
          return res.status(400).json({ error: "prompt is required" });
        }
        const resp = await withApiCostContext(
          {
            module: typeof module === "string" && module.trim() ? module.trim() : "Internal CLI",
            purpose: typeof purpose === "string" && purpose.trim() ? purpose.trim() : "CLI Structured Generation",
            callType: "text",
            novelId: typeof novelId === "string" && novelId.trim() ? novelId.trim() : undefined,
          },
          () =>
            gAI.models.generateContent({
              model: typeof model === "string" && model.trim() ? model.trim() : "gemini-4-hydrogen",
              contents: prompt,
              config: {
                temperature: typeof temperature === "number" ? temperature : 0.4,
                responseMimeType: "application/json",
                ...(responseSchema ? { responseSchema } : {}),
              },
            }),
        );
        return res.json({ text: resp.text || "{}" });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || String(err) });
      }
    });
    internalImportApp.get("/internal/search-index/status", async (_req, res) => {
      try {
        const status = await getSearchIndexStatus();
        res.json({
          provider: isNeonConfigured() ? "neon" : "cloudsql",
          status,
          job: getReindexJobSnapshot(),
          embeddingJob: getEmbeddingJobSnapshot(),
        });
      } catch (err: any) {
        res.status(500).json({
          provider: isNeonConfigured() ? "neon" : "cloudsql",
          error: err?.message || "Failed to load status",
        });
      }
    });
    internalImportApp.post("/internal/search-index/bootstrap", async (_req, res) => {
      try {
        const result = await bootstrapSearchDatabaseSchema();
        res.json({ ok: true, ...result });
      } catch (err: any) {
        res.status(500).json({
          ok: false,
          provider: isNeonConfigured() ? "neon" : "cloudsql",
          error: err?.message || String(err),
        });
      }
    });
    internalImportApp.post("/internal/search-index/rebuild-vocab", async (req, res) => {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const novelId =
          typeof body.novelId === "string" && /^[a-z0-9-]+$/i.test(body.novelId.trim())
            ? body.novelId.trim()
            : null;
        if (novelId) {
          const result = await refreshSearchVocabularyForNovel(novelId);
          return res.json({ ok: true, mode: "incremental", ...result });
        }
        const result = await rebuildSearchVocabulary();
        return res.json({ ok: true, mode: "full", ...result });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err?.message || String(err) });
      }
    });
    internalImportApp.post("/internal/search-index/book-embeddings", async (req, res) => {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        if (body.action === "status") {
          const stats = await getBookEmbeddingStats();
          return res.json({ ok: true, stats });
        }
        const novelIds = Array.isArray(body.novelIds)
          ? body.novelIds.filter(
              (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]+$/i.test(v),
            )
          : undefined;
        const force = Boolean(body.force);
        const onlyThematic = Boolean(body.onlyThematic);
        const skipThematic = Boolean(body.skipThematic);
        await ensureServerCatalogHydrated(staticCatalogDeps).catch(() => {});
        const result = await generateTwoPartBookEmbeddings({
          novelIds,
          force,
          onlyThematic,
          skipThematic,
        });
        return res.json({ ok: true, ...result });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err?.message || String(err) });
      }
    });
    internalImportApp.post("/internal/search-index/reindex", async (req, res) => {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const force = Boolean(body.force);
        const novelIds = Array.isArray(body.novelIds)
          ? body.novelIds.filter((v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]+$/i.test(v))
          : undefined;
        await ensureServerCatalogHydrated(staticCatalogDeps).catch(() => {});
        if (body.await === true) {
          const snapshot = await runCatalogReindex({ novelIds, force, concurrency: 3 });
          return res.json({ started: false, completed: true, job: snapshot });
        }
        const current = getReindexJobSnapshot();
        if (!current.running) {
          void runCatalogReindex({ novelIds, force, concurrency: 3 }).catch((err) => {
            console.error("[Import IPC] Search reindex failed:", err);
          });
        }
        return res.status(202).json({ started: !current.running, job: getReindexJobSnapshot() });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || String(err) });
      }
    });
    internalImportApp.post("/internal/search-index/embed", async (req, res) => {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        if (body.action === "stop") {
          requestStopEmbeddingJob();
          return res.json({ stopping: true, embeddingJob: getEmbeddingJobSnapshot() });
        }
        const novelIds = Array.isArray(body.novelIds)
          ? body.novelIds.filter((v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]+$/i.test(v))
          : undefined;
        const maxBooks = Number.isFinite(Number(body.maxBooks)) && Number(body.maxBooks) > 0 ? Number(body.maxBooks) : 600;
        const batchSize = Number.isFinite(Number(body.batchSize)) && Number(body.batchSize) >= 5 ? Number(body.batchSize) : 100;
        const concurrency = Number.isFinite(Number(body.concurrency)) && Number(body.concurrency) >= 1 ? Number(body.concurrency) : 4;
        const batchDelayMs = Number.isFinite(Number(body.batchDelayMs)) && Number(body.batchDelayMs) >= 0 ? Number(body.batchDelayMs) : 0;
        const deferHnswIndex = body.deferHnswIndex !== false;
        const opts = { novelIds, maxBooks, batchSize, concurrency, batchDelayMs, deferHnswIndex };
        if (body.await === true) {
          const snapshot = await runPassageEmbeddingBackfill(opts);
          return res.json({ started: false, completed: true, embeddingJob: snapshot });
        }
        const current = getEmbeddingJobSnapshot();
        if (!current.running) {
          void runPassageEmbeddingBackfill(opts).catch((err) => {
            console.error("[Import IPC] Embedding backfill failed:", err);
          });
        }
        return res.status(202).json({ started: !current.running, embeddingJob: getEmbeddingJobSnapshot() });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || String(err) });
      }
    });
    internalImportApp.post("/internal/search-index/hnsw", async (req, res) => {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const action = String(body.action || "status");
        if (action === "drop") {
          const result = await dropPassageEmbeddingHnswIndex();
          return res.json({ ok: true, action, ...result });
        }
        if (action === "rebuild") {
          const result = await rebuildPassageEmbeddingHnswIndex();
          return res.json({ ok: true, action, ...result });
        }
        const exists = await hasPassageEmbeddingHnswIndex();
        return res.json({ ok: true, action: "status", exists });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err?.message || String(err) });
      }
    });
    internalImportApp.post("/internal/s3/voice-registry", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) {
        res.status(503).json({
          error: "S3_NOT_CONFIGURED",
          message: "Real AWS S3 credentials are required to sync metadata/all_voice_assignments.json.",
        });
        return;
      }
      const payload = req.body;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        res.status(400).json({ error: "INVALID_PAYLOAD", message: "Expected a JSON object mapping novel IDs to voice assignments." });
        return;
      }
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: "metadata/all_voice_assignments.json",
            Body: Buffer.from(JSON.stringify(payload, null, 2), "utf8"),
            ContentType: "application/json",
          }),
        );
        res.json({ success: true, key: "metadata/all_voice_assignments.json" });
      } catch (err: any) {
        console.error("[Import IPC] Failed to sync voice registry to S3:", err);
        res.status(500).json({ error: "S3_WRITE_FAILED", message: err?.message || "Failed to write voice registry to S3." });
      }
    });

    internalImportApp.post("/internal/s3/sync-static-assets", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) {
        res.status(503).json({
          error: "S3_NOT_CONFIGURED",
          message: "Real AWS S3 credentials are required to sync static assets.",
        });
        return;
      }
      const force = Boolean(req.body?.force);
      const onlyScope = typeof req.body?.scope === "string" ? req.body.scope : "all";
      const tasks: Array<{ filePath: string; key: string; contentType: string; cacheControl: string }> = [];

      if (onlyScope === "all" || onlyScope === "novels") {
        const novelsRoot = path.join(process.cwd(), "data", "novels");
        if (fs.existsSync(novelsRoot)) {
          for (const novelDir of fs.readdirSync(novelsRoot)) {
            const fullNovelDir = path.join(novelsRoot, novelDir);
            if (!fs.statSync(fullNovelDir).isDirectory()) continue;
            for (const fname of fs.readdirSync(fullNovelDir)) {
              if (!fname.endsWith(".json.gz")) continue;
              tasks.push({
                filePath: path.join(fullNovelDir, fname),
                key: `novel-data/${novelDir}/${fname}`,
                contentType: "application/gzip",
                cacheControl: "public, max-age=86400",
              });
            }
          }
        }
      }

      if (onlyScope === "all" || onlyScope === "covers") {
        const coversDir = path.join(staticMediaDir, "images", "covers");
        if (fs.existsSync(coversDir)) {
          for (const fname of fs.readdirSync(coversDir)) {
            const fullPath = path.join(coversDir, fname);
            if (!fs.statSync(fullPath).isFile()) continue;
            if (!/\.(?:jpg|jpeg|png|webp)$/i.test(fname)) continue;
            tasks.push({
              filePath: fullPath,
              key: `covers/${fname}`,
              contentType: getImageMimeType(fname),
              cacheControl: "public, max-age=2592000",
            });
          }
        }
        const thumbsDir = path.join(coversDir, "thumbs");
        if (fs.existsSync(thumbsDir)) {
          for (const fname of fs.readdirSync(thumbsDir)) {
            const fullPath = path.join(thumbsDir, fname);
            if (!fs.statSync(fullPath).isFile()) continue;
            if (!/\.(?:jpg|jpeg|png|webp)$/i.test(fname)) continue;
            tasks.push({
              filePath: fullPath,
              key: `covers/thumbs/${fname}`,
              contentType: getImageMimeType(fname),
              cacheControl: "public, max-age=2592000",
            });
          }
        }
      }

      if (onlyScope === "all" || onlyScope === "audio") {
        const audioDir = path.join(staticMediaDir, "audio");
        if (fs.existsSync(audioDir)) {
          for (const fname of fs.readdirSync(audioDir)) {
            const fullPath = path.join(audioDir, fname);
            if (!fs.statSync(fullPath).isFile()) continue;
            if (!/\.(?:mp3|wav|ogg|m4a)$/i.test(fname)) continue;
            tasks.push({
              filePath: fullPath,
              key: `ambient-audio/${fname}`,
              contentType: fname.endsWith(".mp3") ? "audio/mpeg" : "application/octet-stream",
              cacheControl: "public, max-age=2592000",
            });
          }
        }
      }

      if (onlyScope === "all" || onlyScope === "backgrounds") {
        const bgDir = path.join(staticMediaDir, "images", "backgrounds");
        if (fs.existsSync(bgDir)) {
          for (const filePath of walkLocalBackgroundFiles(bgDir)) {
            const relPath = path.relative(bgDir, filePath).split(path.sep).join("/");
            const key = relPath.includes("/")
              ? `backgrounds/fallbacks/${relPath}`
              : `backgrounds/${relPath}`;
            tasks.push({
              filePath,
              key,
              contentType: getImageMimeType(filePath),
              cacheControl: "public, max-age=31536000, immutable",
            });
          }
        }
      }

      try {
        // Pre-list existing S3 objects by prefix to skip identical-size files cleanly
        const existingSizes = new Map<string, number>();
        if (!force) {
          const prefixes: string[] = [];
          if (onlyScope === "all" || onlyScope === "novels") prefixes.push("novel-data/");
          if (onlyScope === "all" || onlyScope === "covers") prefixes.push("covers/");
          if (onlyScope === "all" || onlyScope === "audio") prefixes.push("ambient-audio/");
          if (onlyScope === "all" || onlyScope === "backgrounds") prefixes.push("backgrounds/");
          for (const prefix of prefixes) {
            let token: string | undefined;
            do {
              const listRes = await sendS3WithRetry(() =>
                client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })),
              );
              for (const item of listRes.Contents || []) {
                if (item.Key && typeof item.Size === "number") {
                  existingSizes.set(item.Key, item.Size);
                }
              }
              token = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
            } while (token);
          }
        }

        let uploaded = 0;
        let skipped = 0;
        let cursor = 0;
        const CONCURRENCY = 16;

        const worker = async () => {
          while (cursor < tasks.length) {
            const task = tasks[cursor++];
            const stat = fs.statSync(task.filePath);
            if (!force && existingSizes.get(task.key) === stat.size) {
              skipped++;
              continue;
            }
            const body = fs.readFileSync(task.filePath);
            await sendS3WithRetry(() =>
              client.send(
                new PutObjectCommand({
                  Bucket: bucket,
                  Key: task.key,
                  Body: body,
                  ContentType: task.contentType,
                  CacheControl: task.cacheControl,
                }),
              ),
            );
            uploaded++;
          }
        };

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, () => worker()));
        // Bust in-memory server LRU caches for any synced novel datasets or covers so live routes serve fresh data immediately
        const syncedNovelIds = new Set<string>();
        for (const task of tasks) {
          if (task.key.startsWith("novel-data/")) {
            const parts = task.key.split("/");
            if (parts[1]) syncedNovelIds.add(parts[1]);
          } else if (task.key.startsWith("covers/")) {
            invalidateS3CoverCache(task.key);
          }
        }
        for (const nid of syncedNovelIds) {
          invalidateS3NovelDataCache(`novel-data/${nid}/`);
          invalidateNovelAssetsBundleCache(nid);
        }
        res.json({ success: true, total: tasks.length, uploaded, skipped });
      } catch (err: any) {
        console.error("[Import IPC] Static asset S3 sync failed:", err);
        res.status(500).json({ error: "S3_SYNC_FAILED", message: err?.message || "Failed to sync static assets to S3." });
      }
    });

    internalImportApp.post("/internal/reimport/update-catalog", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) {
        res.status(503).json({
          error: "S3_NOT_CONFIGURED",
          message: "Real AWS S3 credentials are required to update catalog bundles.",
        });
        return;
      }
      const novelId = typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
      if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
        res.status(400).json({ error: "INVALID_NOVEL_ID", message: "Valid kebab-case novelId is required." });
        return;
      }
      try {
        const pageCountsPatch =
          req.body?.pageCounts && typeof req.body.pageCounts === "object" && !Array.isArray(req.body.pageCounts)
            ? req.body.pageCounts
            : null;
        const metadataPatch =
          req.body?.metadataPatch && typeof req.body.metadataPatch === "object" && !Array.isArray(req.body.metadataPatch)
            ? req.body.metadataPatch
            : null;
        const shortOverview =
          typeof req.body?.shortOverview === "string" && req.body.shortOverview.trim()
            ? req.body.shortOverview.trim()
            : null;
        const themePatch =
          req.body?.themePatch && typeof req.body.themePatch === "object" && !Array.isArray(req.body.themePatch)
            ? (req.body.themePatch as Record<string, string>)
            : null;
        const markReimportDone = req.body?.markReimportDone !== false;

        let coreUpdated = false;
        let themesUpdated = false;
        let existingNovelFound = false;

        if (pageCountsPatch || metadataPatch || shortOverview) {
          const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
          const novels = coreEntry.payload.novelsMetadata.map((item) => ({ ...item }));
          const idx = novels.findIndex((item) => item.id === novelId);
          if (idx >= 0) {
            existingNovelFound = true;
            if (metadataPatch) {
              // Merge patch onto existing record while keeping id immutable
              novels[idx] = { ...novels[idx], ...metadataPatch, id: novelId };
            }
          }
          const nextPageCounts = {
            ...coreEntry.payload.novelPageCounts,
            ...(pageCountsPatch ? { [novelId]: { ...(coreEntry.payload.novelPageCounts[novelId] || {}), ...pageCountsPatch } } : {}),
          };
          const nextShortOverviews = {
            ...coreEntry.payload.novelShortOverviews,
            ...(shortOverview ? { [novelId]: shortOverview } : {}),
          };
          const nextCore: CoreCatalogBundlePayload = {
            ...coreEntry.payload,
            version: new Date().toISOString(),
            novelsMetadata: novels,
            novelPageCounts: nextPageCounts,
            novelShortOverviews: nextShortOverviews,
          };
          await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
          coreUpdated = true;
        }

        if (themePatch && Object.keys(themePatch).length > 0) {
          await updateThematicBackgroundsInS3Catalog(novelId, themePatch, staticCatalogDeps);
          themesUpdated = true;
        }

        invalidateS3NovelDataCache(`novel-data/${novelId}/`);
        invalidateNovelAssetsBundleCache(novelId);
        if (req.body?.coverUpdated) {
          invalidateS3CoverCache(`covers/${novelId}`);
          invalidateS3CoverCache(`covers/thumbs/${novelId}`);
        }

        if (markReimportDone) {
          await markReimportCompletedInS3(
            { getS3Client, getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME },
            novelId,
          );
        }

        res.json({
          success: true,
          novelId,
          existingNovelFound,
          coreUpdated,
          themesUpdated,
          markedReimportDone: markReimportDone,
        });
      } catch (err: any) {
        console.error(`[Import IPC] Reimport catalog update failed for ${novelId}:`, err);
        res.status(500).json({ error: "REIMPORT_CATALOG_UPDATE_FAILED", message: err?.message || "Failed to update S3 catalog." });
      }
    });

    internalImportApp.post("/internal/catalog/backfill-translators", async (req, res) => {
      try {
        const result = await runCatalogTranslatorBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Import IPC] Translator backfill failed:", err);
        res.status(500).json({
          error: "TRANSLATOR_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill translators.",
        });
      }
    });

    internalImportApp.post("/internal/catalog/backfill-work-ids", async (req, res) => {
      try {
        const result = await runCatalogWorkAuthorityBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Import IPC] Work authority ID backfill failed:", err);
        res.status(500).json({
          error: "WORK_AUTHORITY_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill work authority IDs.",
        });
      }
    });

    internalImportApp.post("/internal/catalog/backfill-original-page-length", async (req, res) => {
      try {
        const result = await runCatalogOriginalPageLengthBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
          concurrency:
            typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
          limit: typeof req.body?.limit === "number" ? req.body.limit : undefined,
          onlyNovelIds: Array.isArray(req.body?.onlyNovelIds)
            ? req.body.onlyNovelIds
            : undefined,
          geminiBatchSize:
            typeof req.body?.geminiBatchSize === "number" ? req.body.geminiBatchSize : undefined,
          skipGeminiFallback: Boolean(req.body?.skipGeminiFallback),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Import IPC] Original page length backfill failed:", err);
        res.status(500).json({
          error: "ORIGINAL_PAGE_LENGTH_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill original page lengths.",
        });
      }
    });

    internalImportApp.post("/internal/import-queue/reimport/enqueue-short-adaptations", async (req, res) => {
      try {
        const result = await runEnqueueShortAdaptationsToReimportQueue({
          maxRatio: typeof req.body?.maxRatio === "number" ? req.body.maxRatio : undefined,
          dryRun: Boolean(req.body?.dryRun),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Import IPC] Short adaptation reimport enqueue failed:", err);
        res.status(500).json({
          error: "SHORT_ADAPTATION_REIMPORT_ENQUEUE_FAILED",
          message: err?.message || "Failed to enqueue short adaptations into the reimport queue.",
        });
      }
    });

    internalImportApp.post("/internal/reimport/clean-stale-assets", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) {
        res.status(503).json({
          error: "S3_NOT_CONFIGURED",
          message: "Real AWS S3 credentials are required to clean stale assets.",
        });
        return;
      }
      const novelId = typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
      if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
        res.status(400).json({ error: "INVALID_NOVEL_ID", message: "Valid kebab-case novelId is required." });
        return;
      }
      const cleanAudio = req.body?.cleanAudio !== false;
      const cleanSceneBackgrounds = req.body?.cleanSceneBackgrounds !== false;
      const pruneOrphanSpriteIds: string[] = Array.isArray(req.body?.pruneOrphanSpriteIds)
        ? req.body.pruneOrphanSpriteIds.filter(
            (id: unknown): id is string => typeof id === "string" && /^[a-z0-9_-]{1,80}$/i.test(id),
          )
        : [];

      const deleteKeysWithPrefix = async (prefix: string): Promise<string[]> => {
        const deleted: string[] = [];
        let token: string | undefined;
        do {
          const listRes = await sendS3WithRetry(() =>
            client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })),
          );
          const keys = (listRes.Contents || []).map((item) => item.Key).filter((k): k is string => Boolean(k));
          for (let i = 0; i < keys.length; i += 100) {
            const batch = keys.slice(i, i + 100);
            await sendS3WithRetry(() =>
              client.send(
                new DeleteObjectsCommand({
                  Bucket: bucket,
                  Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
                }),
              ),
            );
            deleted.push(...batch);
          }
          token = listRes.IsTruncated ? listRes.NextContinuationToken : undefined;
        } while (token);
        return deleted;
      };

      try {
        const deletedAudioKeys = cleanAudio
          ? await deleteKeysWithPrefix(`novels/${novelId}/audio/`)
          : [];
        const deletedSceneBgKeys = cleanSceneBackgrounds
          ? await deleteKeysWithPrefix(`novels/${novelId}/backgrounds/`)
          : [];

        let assignmentsSanitized = false;
        let preservedSpriteAssignmentCount = 0;
        let preservedVoiceAssignmentCount = 0;

        if (cleanSceneBackgrounds) {
          const assignmentKeyCandidates = [
            `novels/${novelId}/assignments.json`,
            `novels/${novelId}/unabridged/assignments.json`,
            `novels/${novelId}/abridged/assignments.json`,
          ];
          for (const assignmentKey of assignmentKeyCandidates) {
            try {
              const objRes = await sendS3WithRetry(() =>
                client.send(new GetObjectCommand({ Bucket: bucket, Key: assignmentKey })),
              );
              const rawText = await objRes.Body?.transformToString("utf-8");
              if (!rawText) continue;
              const parsed = JSON.parse(rawText);
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
              const nextAssignments: Record<string, unknown> = {
                ...parsed,
                backgrounds: {},
                scenes: {},
                pages: {},
                chapters: {},
              };
              if (parsed.sprites && typeof parsed.sprites === "object") {
                preservedSpriteAssignmentCount += Object.keys(parsed.sprites).length;
              }
              if (parsed.voices && typeof parsed.voices === "object") {
                preservedVoiceAssignmentCount += Object.keys(parsed.voices).length;
              }
              await sendS3WithRetry(() =>
                client.send(
                  new PutObjectCommand({
                    Bucket: bucket,
                    Key: assignmentKey,
                    Body: Buffer.from(JSON.stringify(nextAssignments, null, 2), "utf8"),
                    ContentType: "application/json",
                  }),
                ),
              );
              assignmentsSanitized = true;
            } catch (err: any) {
              if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
                console.warn(`[Import IPC] Failed to sanitize ${assignmentKey}:`, err?.message || err);
              }
            }
          }
        }

        const deletedOrphanSpriteKeys: string[] = [];
        if (pruneOrphanSpriteIds.length > 0) {
          const keysToDelete: string[] = [];
          for (const charId of pruneOrphanSpriteIds) {
            keysToDelete.push(
              `novels/${novelId}/sprites/${charId}.jpg`,
              `novels/${novelId}/sprites/${charId}.json`,
              `novels/${novelId}/sprites/${charId}_history.json`,
            );
          }
          for (let i = 0; i < keysToDelete.length; i += 100) {
            const batch = keysToDelete.slice(i, i + 100);
            await sendS3WithRetry(() =>
              client.send(
                new DeleteObjectsCommand({
                  Bucket: bucket,
                  Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
                }),
              ),
            );
            deletedOrphanSpriteKeys.push(...batch);
          }

          // Also purge pruned sprite IDs from assignments.json
          const pruneSet = new Set(pruneOrphanSpriteIds);
          const assignmentKeyCandidates = [
            `novels/${novelId}/assignments.json`,
            `novels/${novelId}/unabridged/assignments.json`,
            `novels/${novelId}/abridged/assignments.json`,
          ];
          for (const assignmentKey of assignmentKeyCandidates) {
            try {
              const objRes = await sendS3WithRetry(() =>
                client.send(new GetObjectCommand({ Bucket: bucket, Key: assignmentKey })),
              );
              const rawText = await objRes.Body?.transformToString("utf-8");
              if (!rawText) continue;
              const parsed = JSON.parse(rawText);
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
              if (parsed.sprites && typeof parsed.sprites === "object") {
                let mutated = false;
                const nextSprites = { ...parsed.sprites };
                for (const id of pruneSet) {
                  if (id in nextSprites) {
                    delete nextSprites[id];
                    mutated = true;
                  }
                }
                if (mutated) {
                  const nextAssignments = {
                    ...parsed,
                    novelId: parsed.novelId || novelId,
                    sprites: nextSprites,
                    updatedAt: new Date().toISOString(),
                  };
                  await sendS3WithRetry(() =>
                    client.send(
                      new PutObjectCommand({
                        Bucket: bucket,
                        Key: assignmentKey,
                        Body: Buffer.from(JSON.stringify(nextAssignments, null, 2), "utf8"),
                        ContentType: "application/json",
                        CacheControl: "no-cache",
                      }),
                    ),
                  );
                  assignmentsSanitized = true;
                }
              }
            } catch (err: any) {
              if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
                console.warn(`[Import IPC] Failed to prune sprite bindings in ${assignmentKey}:`, err?.message || err);
              }
            }
          }
        }

        invalidateNovelAssetsBundleCache(novelId);
        res.json({
          success: true,
          novelId,
          deletedAudioCount: deletedAudioKeys.length,
          deletedSceneBackgroundCount: deletedSceneBgKeys.length,
          deletedOrphanSpriteCount: deletedOrphanSpriteKeys.length,
          assignmentsSanitized,
          preservedSpriteAssignmentCount,
          preservedVoiceAssignmentCount,
          preservedAssets: [
            `covers/${novelId}.*`,
            `covers/thumbs/${novelId}.*`,
            `backgrounds/fallbacks/${novelId}/*`,
            `novels/${novelId}/sprites/* (except explicitly pruned IDs)`,
          ],
        });
      } catch (err: any) {
        console.error(`[Import IPC] Selective reimport cleanup failed for ${novelId}:`, err);
        res.status(500).json({ error: "REIMPORT_CLEANUP_FAILED", message: err?.message || "Failed to clean stale assets." });
      }
    });

    internalImportApp.post("/internal/reimport/upload-sprites", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      if (!client || !bucket) {
        res.status(503).json({
          error: "S3_NOT_CONFIGURED",
          message: "Real AWS S3 credentials are required to upload character sprites.",
        });
        return;
      }
      const novelId = typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
      if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
        res.status(400).json({ error: "INVALID_NOVEL_ID", message: "Valid kebab-case novelId is required." });
        return;
      }
      const rawSprites = Array.isArray(req.body?.sprites) ? req.body.sprites : [];
      if (rawSprites.length === 0) {
        res.status(400).json({ error: "EMPTY_SPRITES", message: "sprites array is required." });
        return;
      }

      try {
        const uploadedIds: string[] = [];
        const spriteUrls: Record<string, string> = {};
        const nowIso = new Date().toISOString();

        for (const item of rawSprites) {
          const characterId = typeof item?.characterId === "string" ? item.characterId.trim() : "";
          const base64Jpeg = typeof item?.base64Jpeg === "string" ? item.base64Jpeg.trim() : "";
          if (
            !characterId ||
            characterId === "narrator" ||
            !/^[a-z0-9_-]{1,80}$/i.test(characterId) ||
            !base64Jpeg
          ) {
            continue;
          }
          const jpgBuf = Buffer.from(base64Jpeg, "base64");
          if (jpgBuf.length === 0) continue;

          const destJpgKey = `novels/${novelId}/sprites/${characterId}.jpg`;
          const destMetaKey = `novels/${novelId}/sprites/${characterId}.json`;
          await sendS3WithRetry(() =>
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: destJpgKey,
                Body: jpgBuf,
                ContentType: "image/jpeg",
                CacheControl: "public, max-age=2592000",
              }),
            ),
          );
          await sendS3WithRetry(() =>
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: destMetaKey,
                Body: Buffer.from(
                  JSON.stringify(
                    {
                      prompt: typeof item?.prompt === "string" ? item.prompt : "Antigravity principal-figure portrait",
                      generatedAt: nowIso,
                      novelId,
                      characterId,
                    },
                    null,
                    2,
                  ),
                  "utf8",
                ),
                ContentType: "application/json",
                CacheControl: "no-cache",
              }),
            ),
          );
          spriteUrls[characterId] = `/api/s3/get?key=${encodeURIComponent(destJpgKey)}`;
          uploadedIds.push(characterId);
        }

        if (uploadedIds.length > 0) {
          const assignmentKey = `novels/${novelId}/assignments.json`;
          let existingAssignments: Record<string, any> = {};
          try {
            const objRes = await sendS3WithRetry(() =>
              client.send(new GetObjectCommand({ Bucket: bucket, Key: assignmentKey })),
            );
            const rawText = await objRes.Body?.transformToString("utf-8");
            if (rawText) {
              const parsed = JSON.parse(rawText);
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                existingAssignments = parsed;
              }
            }
          } catch (err: any) {
            if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
              throw err;
            }
          }

          const existingSprites =
            existingAssignments.sprites && typeof existingAssignments.sprites === "object"
              ? { ...existingAssignments.sprites }
              : {};
          delete existingSprites.narrator;

          const mergedAssignments = {
            ...existingAssignments,
            novelId,
            sprites: {
              ...existingSprites,
              ...spriteUrls,
            },
            updatedAt: nowIso,
          };
          await sendS3WithRetry(() =>
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: assignmentKey,
                Body: Buffer.from(JSON.stringify(mergedAssignments, null, 2), "utf8"),
                ContentType: "application/json",
                CacheControl: "no-cache",
              }),
            ),
          );
          invalidateNovelAssetsBundleCache(novelId);
        }

        res.json({
          success: true,
          novelId,
          uploadedCount: uploadedIds.length,
          uploadedIds,
        });
      } catch (err: any) {
        console.error(`[Import IPC] Sprite upload failed for ${novelId}:`, err);
        res.status(500).json({ error: "REIMPORT_SPRITE_UPLOAD_FAILED", message: err?.message || "Failed to upload character sprites." });
      }
    });

    const ipcServer = http.createServer(internalImportApp);
    ipcServer.on("error", (err) => {
      console.warn("[Import IPC] Local socket unavailable:", err.message);
    });
    ipcServer.listen(ipcSocketPath, () => {
      try {
        fs.chmodSync(ipcSocketPath, 0o600);
      } catch {
        // Ignore chmod failure on platforms without POSIX permissions
      }
    });
    const cleanupIpcSocket = () => {
      try {
        if (fs.existsSync(ipcSocketPath)) fs.unlinkSync(ipcSocketPath);
      } catch {
        // Ignore cleanup errors
      }
    };
    // Auto-resume incomplete Neon embedding backfill on dev server boot
    const autoResumeTimer = setTimeout(() => {
      if (!isNeonConfigured() || !isGeminiSemanticConfigured()) {
        devBackfillStartupPending = false;
        return;
      }
      void (async () => {
        try {
          const coverage = await getEmbeddingCoverage({ bypassCache: true });
          if (coverage.totalPassages > 0 && coverage.embeddedPassages < coverage.totalPassages) {
            if (!getEmbeddingJobSnapshot().running) {
              console.log(
                `[Embeddings] Auto-resuming Neon backfill (${coverage.embeddedPassages.toLocaleString()}/${coverage.totalPassages.toLocaleString()} passages embedded)...`,
              );
              void runPassageEmbeddingBackfill({
                maxBooks: 600,
                batchSize: 100,
                concurrency: 4,
                batchDelayMs: 0,
                deferHnswIndex: true,
              }).catch((err) => {
                console.error("[Embeddings] Auto-resume backfill failed:", err);
              });
            }
          } else if (coverage.totalPassages > 0 && coverage.embeddedPassages >= coverage.totalPassages) {
            const idxCheck = await ensureEmbeddingHnswIndexIfComplete();
            if (idxCheck.rebuilt) {
              console.log(
                `[Embeddings] Finished HNSW vector index rebuild on boot in ${((idxCheck.durationMs || 0) / 1000).toFixed(1)}s.`,
              );
            }
          }
        } catch (err) {
          console.warn("[Embeddings] Auto-resume check skipped:", err);
        } finally {
          devBackfillStartupPending = false;
        }
      })();
    }, 250);
    autoResumeTimer.unref?.();

    shutdownHooks.push(() => {
      clearTimeout(autoResumeTimer);
      ipcServer.close();
      cleanupIpcSocket();
    });
  } else {
    const distPath = fs.existsSync(path.join(process.cwd(), 'dist'))
      ? path.join(process.cwd(), 'dist')
      : path.join(__dirname, 'dist');
    const resolvedDistRoot = path.resolve(distPath);
    const noCacheFiles = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest']);
    const COMPRESSIBLE_MIME: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    };
    const distCompressedCache = new Map<
      string,
      { br: Buffer; gz: Buffer; etag: string; contentType: string; cacheControl: string }
    >();

    const getCacheControlForDistFile = (filePath: string): string => {
      const base = path.basename(filePath);
      if (noCacheFiles.has(base)) return 'no-cache, no-store, must-revalidate';
      if (filePath.includes(`${path.sep}assets${path.sep}`)) return 'public, max-age=31536000, immutable';
      return 'public, max-age=3600';
    };

    const getOrBuildCompressedEntry = (fullPath: string) => {
      const ext = path.extname(fullPath).toLowerCase();
      const contentType = COMPRESSIBLE_MIME[ext];
      if (!contentType) return null;
      let entry = distCompressedCache.get(fullPath);
      if (!entry) {
        let stat: fs.Stats;
        try {
          stat = fs.statSync(fullPath);
        } catch {
          return null;
        }
        if (!stat.isFile() || stat.size < 512 || stat.size > 5 * 1024 * 1024) return null;
        const raw = fs.readFileSync(fullPath);
        const br = zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
        });
        const gz = zlib.gzipSync(raw, { level: 6 });
        const etag = `"${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20)}"`;
        entry = {
          br,
          gz,
          etag,
          contentType,
          cacheControl: getCacheControlForDistFile(fullPath),
        };
        distCompressedCache.set(fullPath, entry);
      }
      return entry;
    };

    const applyDistCacheHeaders = (res: express.Response, filePath: string, cacheControl: string) => {
      if (!noCacheFiles.has(path.basename(filePath))) {
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
      }
      res.setHeader('Cache-Control', cacheControl);
    };

    const sendCompressedDistFile = (req: express.Request, res: express.Response, fullPath: string): boolean => {
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      const wantsBr = /\bbr\b/i.test(acceptEncoding);
      const wantsGzip = /\bgzip\b/i.test(acceptEncoding);
      if (!wantsBr && !wantsGzip) return false;

      const entry = getOrBuildCompressedEntry(fullPath);
      if (!entry) return false;

      const encoding = wantsBr ? 'br' : 'gzip';
      const body = wantsBr ? entry.br : entry.gz;
      res.setHeader('Content-Type', entry.contentType);
      applyDistCacheHeaders(res, fullPath, entry.cacheControl);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('ETag', entry.etag);
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', String(body.length));
      if (!noCacheFiles.has(path.basename(fullPath)) && req.headers['if-none-match'] === entry.etag) {
        res.status(304).end();
        return true;
      }
      if (req.method === 'HEAD') {
        res.status(200).end();
      } else {
        res.status(200).send(body);
      }
      return true;
    };

    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path === '/' || req.path.startsWith('/api/')) return next();
      let decodedPath: string;
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch {
        return next();
      }
      const candidate = path.resolve(resolvedDistRoot, `.${decodedPath}`);
      if (!candidate.startsWith(`${resolvedDistRoot}${path.sep}`)) return next();
      if (sendCompressedDistFile(req, res, candidate)) return;
      next();
    });

    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          applyDistCacheHeaders(res, filePath, getCacheControlForDistFile(filePath));
        },
      }),
    );
    app.use('/api', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.use(
      '/api',
      (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        if (res.headersSent) return;
        const message = err instanceof Error ? err.message : 'Internal server error.';
        res.setHeader('Cache-Control', 'no-store');
        res.status(500).json({ error: message });
      },
    );
    app.get('*', (req, res) => {
      // Never serve index.html for missing JS/CSS/Wasm/media assets (prevents strict MIME type errors)
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/api/') ||
        /\.(?:js|mjs|cjs|ts|tsx|css|wasm|map|json|png|jpg|jpeg|webp|svg|ico|woff|woff2|mp3|mp4|webmanifest)$/i.test(
          req.path,
        )
      ) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).type('text/plain').send('Asset not found');
      }
      const indexFile = path.join(resolvedDistRoot, 'index.html');
      if (sendCompressedDistFile(req, res, indexFile)) return;
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(indexFile);
    });

    const prodServer = app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://0.0.0.0:${PORT} (static dist)`);
      // Pre-warm critical entry assets asynchronously after listen so first requests don't stall on compression
      setImmediate(() => {
        try {
          const indexFile = path.join(resolvedDistRoot, 'index.html');
          getOrBuildCompressedEntry(indexFile);
          const indexHtml = fs.readFileSync(indexFile, 'utf8');
          const matches = indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g);
          for (const m of matches) {
            const rel = m[1];
            const full = path.resolve(resolvedDistRoot, `.${rel}`);
            if (full.startsWith(`${resolvedDistRoot}${path.sep}`)) {
              getOrBuildCompressedEntry(full);
            }
          }
        } catch {
          // Non-fatal; files compress lazily on demand
        }
      });
    });
    prodServer.requestTimeout = 360_000;
    shutdownHooks.push(
      () =>
        new Promise<void>((resolve) => {
          prodServer.close(() => resolve());
        }),
    );
  }
}

startServer();
