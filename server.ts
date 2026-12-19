import express from "express";
import http from "http";
import https from "https";
import dns from "dns";
import path from "path";
import os from "os";
import fs from "fs";
import zlib from "zlib";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { S3Client, PutObjectCommand, ListObjectsV2Command, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, CopyObjectCommand } from "@aws-sdk/client-s3";
import { config } from "dotenv";

import { GoogleGenAI } from "@google/genai";
import {
  attachAuthUserMiddleware,
  requireAdminMiddleware,
  guardS3AccessMiddleware,
  enforceApiQuota,
  checkAndConsumeApiQuota,
  handleQuotaStatusRequest,
} from "./server/authAndQuota.ts";
import {
  appendAdaptationMediaSigToUrl,
  blockIfUnauthorizedAdaptation,
  clearAdminMediaCookie,
  createAdaptationImagesGuardMiddleware,
  createAdaptationS3GuardMiddleware,
  setAdminMediaCookie,
} from "./server/adaptationAccess.ts";
import { renderPrivacyPolicyHtml } from "./server/privacyPolicyHtml.ts";
import { renderSupportPageHtml } from "./server/supportPageHtml.ts";
import { renderMarketingPageHtml } from "./server/marketingPageHtml.ts";
import { isIntroPagePath, renderIntroPageShell } from "./server/introPageSeo.ts";
import { registerQuoteShareRoutes } from "./server/quoteShareCardStore.ts";
import { registerFacebookDataDeletionRoutes } from "./server/facebookDataDeletion.ts";
import { registerUserAndBookDataRoutes } from "./server/userAndBookDataRoutes.ts";
import { registerAdminDialogueRoutes } from "./server/adminDialogueRoutes.ts";
import { registerImageGenerationRoutes } from "./server/imageGenerationRoutes.ts";
import {
  addTitleAndAuthorToNovelCover,
  auditLibraryCoversTypography,
} from "./server/coverTypographyHelper.ts";
import { pauseAllActiveImportWorkersForShutdown } from "./server/headlessImportWorker.ts";
import {
  DEFAULT_COVER_AUDIT_S3_KEY,
  runCoverTitleAuthorAudit,
} from "./server/coverAuditHelper.ts";
import {
  COVER_REGEN_JOB_S3_KEY,
  getCoverRegenerationJobStatus,
  startCoverRegenerationJob,
  stopCoverRegenerationJob,
} from "./server/coverRegenerationJob.ts";
import { registerCoverAnimationRoutes } from "./server/coverAnimationRoutes.ts";
import { registerElevenLabsTtsRoutes } from "./server/elevenLabsTtsRoutes.ts";
import { registerS3StorageRoutes } from "./server/s3StorageRoutes.ts";
import { createLocalS3EmulatorMiddleware } from "./server/localS3Emulator.ts";
import { registerSearchAndCostRoutes } from "./server/searchAndCostRoutes.ts";
import { registerImportStepRoutes } from "./server/importStepRoutes.ts";
import { registerImportSearchRoutes } from "./server/importSearchRoutes.ts";
import { registerCatalogMetadataRoutes } from "./server/catalogMetadataRoutes.ts";
import { registerBookInsideFlapRoutes } from "./server/bookInsideFlapRoutes.ts";
import { registerReaderAiRoutes } from "./server/readerAiRoutes.ts";
import { registerTranslationRoutes } from "./server/translationRoutes.ts";
import { registerIntroNarrationRoutes } from "./server/introNarrationRoutes.ts";
import { formatGeminiRouteError, withGeminiRetry } from "./server/geminiRouteUtils.ts";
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
  requestStopEmbeddingJob,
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
  registerBookImportRoutes,
  releaseAllActiveStepLocksForShutdown,
} from "./server/bookImportPipeline.ts";
import { invalidateServerCatalogManifestCache } from "./server/importedCatalogManifest.ts";
import { registerImportErrorQueueRoutes } from "./server/importErrorQueueStore.ts";
import { registerImportCatalogAndQueueRoutes } from "./server/importQueueRoutes.ts";
import { markReimportCompletedInS3 } from "./server/reimportAndArchiveStore.ts";
import type { NovelMetadata } from "./src/types.ts";
import {
  ensureServerCatalogHydrated,
  getServerCatalogNovelById,
  loadCatalogBundleFromS3,
  registerStaticCatalogRoutes,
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
  configureApiCostS3Persistence,
  ensureApiCostLedgerHydrated,
  instrumentGenAI,
  recordApiCostEvent,
  withApiCostContext,
} from "./server/apiCostTracker.ts";
import {
  centralErrorExpressErrorHandler,
  centralErrorRequestMiddleware,
  configureCentralErrorS3Persistence,
  ensureCentralErrorRepoHydrated,
  recordCentralError,
  registerCentralErrorRepositoryRoutes,
} from "./server/centralErrorRepository.ts";
import {
  configureTextAiModelSettingsS3,
  ensureTextAiModelSettingsHydrated,
  registerTextAiModelSettingsRoutes,
} from "./server/textAiModelConfig.ts";

// Load environment variables
config(); // Load .env
config({ path: '.env.local', override: true }); // Overlay .env.local if available

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught Exception:", err);
  try {
    recordCentralError({
      source: "process",
      severity: "fatal",
      category: "uncaught_exception",
      module: "Node Process",
      error: err,
    });
  } catch {
    // Never throw inside uncaughtException handler
  }
});

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled Rejection:", reason);
  try {
    recordCentralError({
      source: "process",
      severity: "fatal",
      category: "unhandled_rejection",
      module: "Node Process",
      error: reason,
    });
  } catch {
    // Never throw inside unhandledRejection handler
  }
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
          timeout: 300_000,
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    );
  }
  return genAIV1Beta;
}

// Shared Gemini error parsing, formatting & retry helpers live in ./server/geminiRouteUtils.ts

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
  const parseCliArg = (names: string[]): string | undefined => {
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];
      for (const name of names) {
        if (arg === name && argv[i + 1]) return argv[i + 1];
        if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
      }
    }
    return undefined;
  };
  const cliPort = Number(parseCliArg(["--port", "-p"]));
  const envPort = Number(process.env.PORT);
  const PORT =
    Number.isFinite(cliPort) && cliPort > 0
      ? cliPort
      : Number.isFinite(envPort) && envPort > 0
        ? envPort
        : 3000;
  const HOST = parseCliArg(["--host"]) || "0.0.0.0";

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
        'X-Request-Id, X-API-Quota-Category, X-API-Quota-Limit, X-API-Quota-Remaining, X-API-Quota-Reset, Content-Range, Accept-Ranges, Content-Length',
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

  app.get("/marketing", (_req, res) => {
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

  const adaptationAccessDeps = {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  };

  // Serve pre-compressed novel JSON data from local data/novels/ or AWS S3 fallback (novel-data/*)
  app.get("/data/novels/:novelId/:fileName", async (req, res) => {
    const { novelId, fileName } = req.params;
    if (
      !/^[a-z0-9-]+$/i.test(novelId) ||
      !/^[a-z0-9._-]+\.json$/i.test(fileName)
    ) {
      return res.status(404).json({ error: "Novel data not found" });
    }
    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      adaptationAccessDeps,
    );
    if (blocked) return;

    const baseDir = path.join(process.cwd(), "data", "novels", novelId);
    const rawPath = path.join(baseDir, fileName);
    const gzPath = `${rawPath}.gz`;

    if (fs.existsSync(rawPath)) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        isAdaptation ? "private, no-store" : "public, max-age=86400",
      );
      if (isAdaptation) res.setHeader("Vary", "Authorization");
      return res.sendFile(rawPath);
    }
    if (fs.existsSync(gzPath)) {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        isAdaptation ? "private, no-store" : "public, max-age=86400",
      );
      res.setHeader(
        "Vary",
        isAdaptation ? "Accept-Encoding, Authorization" : "Accept-Encoding",
      );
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
      const cacheControlHeader = isAdaptation
        ? "private, no-store"
        : hasVersionTag
          ? "public, max-age=31536000, immutable"
          : "public, max-age=86400";
      const sendGzEntry = (entry: S3NovelCacheEntry) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", cacheControlHeader);
        res.setHeader(
          "Vary",
          isAdaptation ? "Accept-Encoding, Authorization" : "Accept-Encoding",
        );
        res.setHeader("ETag", entry.etag);
        if (!isAdaptation && req.headers["if-none-match"] === entry.etag) {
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
    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      adaptationAccessDeps,
    );
    if (blocked) return;

    const rawVersion = typeof req.query.version === "string" ? req.query.version.trim() : "unabridged";
    if (rawVersion !== "unabridged" && rawVersion !== "abridged") {
      return res.status(400).json({ error: "Invalid version parameter" });
    }
    const forceRefresh = req.query.refresh === "1";
    const hasVersionTag = Boolean(req.query.v);
    const cacheControlHeader = isAdaptation
      ? "private, no-store"
      : hasVersionTag
        ? "public, max-age=31536000, immutable"
        : "public, max-age=86400, stale-while-revalidate=604800";
    const bundleCacheKey = `novel-data/${novelId}/__bundle__${rawVersion}.json.gz`;

    const sendBundleEntry = (entry: S3NovelCacheEntry) => {
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", cacheControlHeader);
      res.setHeader(
        "Vary",
        isAdaptation ? "Accept-Encoding, Authorization" : "Accept-Encoding",
      );
      res.setHeader("ETag", entry.etag);
      if (!forceRefresh && !isAdaptation && req.headers["if-none-match"] === entry.etag) {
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
    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      adaptationAccessDeps,
    );
    if (blocked) return;

    const forceRefresh = req.query.refresh === "1";

    if (!forceRefresh && !isAdaptation) {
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

    const signedFilteredItems = isAdaptation
      ? filteredItems.map((item) => ({
          ...item,
          url: appendAdaptationMediaSigToUrl(item.url),
        }))
      : filteredItems;

    const signedAssignmentSprites: Record<string, string> = {};
    for (const [charId, spriteUrl] of Object.entries(assignmentSprites)) {
      signedAssignmentSprites[charId] =
        isAdaptation && typeof spriteUrl === "string"
          ? appendAdaptationMediaSigToUrl(spriteUrl)
          : spriteUrl;
    }

    const s3Sprites: Record<string, string> = {};
    for (const item of signedFilteredItems) {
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
      assignmentSprites: signedAssignmentSprites,
      voiceIdOverrides,
      s3Items: signedFilteredItems,
      s3Sprites,
      hadTransientError,
    };

    res.removeHeader("Pragma");
    res.removeHeader("Expires");
    res.removeHeader("Surrogate-Control");
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    if (hadTransientError || isAdaptation) {
      // Do not cache partial error states or private signed adaptation asset URLs in shared caches
      res.setHeader("Cache-Control", isAdaptation ? "private, no-store" : "no-store");
      if (isAdaptation) res.setHeader("Vary", "Authorization");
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
    createAdaptationImagesGuardMiddleware(adaptationAccessDeps),
    express.static(path.join(staticMediaDir, "images"), {
      maxAge: "30d",
      setHeaders: (res) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        if (res.locals.isPrivateAdaptationMedia) {
          res.setHeader("Cache-Control", "private, max-age=3600");
          res.setHeader("Vary", "Authorization, Cookie");
        } else {
          res.setHeader("Cache-Control", "public, max-age=2592000");
        }
      },
    }),
    async (req, res) => {
      const isPrivateMedia = Boolean(res.locals.isPrivateAdaptationMedia);
      const imageCacheControl = isPrivateMedia
        ? "private, max-age=3600"
        : "public, max-age=2592000";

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
            res.setHeader("Cache-Control", imageCacheControl);
            if (isPrivateMedia) res.setHeader("Vary", "Authorization, Cookie");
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
              res.setHeader("Cache-Control", imageCacheControl);
              if (isPrivateMedia) res.setHeader("Vary", "Authorization, Cookie");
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
            res.setHeader("Cache-Control", imageCacheControl);
            if (isPrivateMedia) res.setHeader("Vary", "Authorization, Cookie");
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
    "/videos",
    express.static(path.join(staticMediaDir, "videos"), {
      maxAge: "30d",
      setHeaders: (res) => {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Cache-Control", "public, max-age=2592000");
      },
    }),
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

  // Attach automatic API cost tracking context & Central Error Repository capture to every /api request
  configureApiCostS3Persistence({
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });
  void ensureApiCostLedgerHydrated();
  app.use("/api", apiCostContextMiddleware);

  configureCentralErrorS3Persistence({
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });
  void ensureCentralErrorRepoHydrated();
  app.use("/api", centralErrorRequestMiddleware);

  configureTextAiModelSettingsS3({
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });
  void ensureTextAiModelSettingsHydrated();

  // Per-user API quota status endpoint (admin jwalter1@gmail.com is unlimited)
  app.get("/api/quota/status", handleQuotaStatusRequest);

  // Admin-only routes (strictly restricted to verified jwalter1@gmail.com)
  app.post("/api/save-image", requireAdminMiddleware);
  app.post("/api/generate-image", requireAdminMiddleware);
  app.post("/api/animate-cover", requireAdminMiddleware);
  app.post("/api/distill-visual-prompt", requireAdminMiddleware);
  app.post("/api/analyze-background-transitions", requireAdminMiddleware);
  app.post("/api/craft-beat-visual-prompt", requireAdminMiddleware);
  app.use("/api/nano-banana-layers", requireAdminMiddleware);
  app.use("/api/admin", requireAdminMiddleware);
  registerCentralErrorRepositoryRoutes(app);
  registerTextAiModelSettingsRoutes(app, { requireAdminMiddleware });
  app.use("/api/import", requireAdminMiddleware);
  app.post("/api/s3/upload", requireAdminMiddleware);
  app.post("/api/s3/upload-json", requireAdminMiddleware);
  app.post("/api/s3/reindex", requireAdminMiddleware);
  app.post("/api/s3/copy", requireAdminMiddleware);
  app.post("/api/s3/archive-version", requireAdminMiddleware);
  app.post("/api/s3/restore-version", requireAdminMiddleware);
  app.delete("/api/s3/versions", requireAdminMiddleware);
  app.post("/api/s3/clear-novel", requireAdminMiddleware);
  app.post("/api/s3/clear-all", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/generate-voice-preview", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/create-voice-from-preview", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/search-library", requireAdminMiddleware);
  app.post("/api/tts/elevenlabs/add-shared-voice", requireAdminMiddleware);
  app.get("/api/tts/elevenlabs/subscription", requireAdminMiddleware);

  // Admin-only HttpOnly media session cookie so <img>/<video> tags for private adaptation
  // covers, sprites, and backgrounds authenticate seamlessly for jwalter1@gmail.com
  app.post("/api/auth/admin-media-session", requireAdminMiddleware, (req, res) => {
    setAdminMediaCookie(req, res, req.authUser!.uid);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true });
  });
  app.delete("/api/auth/admin-media-session", (req, res) => {
    clearAdminMediaCookie(req, res);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true });
  });

  // Owner-scoped S3 access control, path traversal protection, and adaptation access guard
  // (applies to both emulator & real S3)
  app.use("/api/s3", guardS3AccessMiddleware);
  app.use("/api/s3", createAdaptationS3GuardMiddleware(adaptationAccessDeps));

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
  // (mounted strictly after requireAdminMiddleware and guardS3AccessMiddleware)
  app.use(
    "/api/s3",
    createLocalS3EmulatorMiddleware({
      getS3Client,
      getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    }),
  );

  // Image generation & admin cover routes (registered after requireAdminMiddleware guards)
  registerImageGenerationRoutes(app, {
    getGenAI,
    getGenAIV1Beta,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    staticMediaDir,
    withGeminiRetry,
    formatGeminiRouteError,
    hydrateCoreCatalogTables,
    invalidateS3CoverCache,
    invalidateServerCatalogManifestCache,
  });

  // S3 storage proxy, upload/optimization, reindex, deletion, copy & thematic background routes
  // (registered after requireAdminMiddleware, guardS3AccessMiddleware & S3 emulator middleware)
  registerS3StorageRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    requireAdminMiddleware,
    invalidateNovelAssetsBundleCache,
    invalidateS3CoverCache,
    getS3ObjectCacheControl,
    isValidS3Key,
    isCacheableS3CoverKey,
    getCachedS3Cover,
    setCachedS3Cover,
    withS3GetSlot,
    sendS3WithRetry,
    isTransientS3NetworkError,
    hydrateThematicBackgroundsTable,
  });

  // Cover art animation routes (registered after requireAdminMiddleware on /api/animate-cover)
  registerCoverAnimationRoutes(app, {
    getGenAIV1Beta,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    staticMediaDir,
    formatGeminiRouteError,
  });

  // Public-domain book search proxy with fuzzy/AI spell correction (/api/import/search)
  // (registered after /api/import requireAdminMiddleware)
  registerImportSearchRoutes(app, { getGenAI });

  // Live multilingual literary passage translation (/api/translate)
  registerTranslationRoutes(app, {
    checkQuota: (req, res) => checkAndConsumeApiQuota(req, res, "ai", 1),
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    withGeminiRetry,
    formatGeminiRouteError,
  });

  // Allowlisted, permanently S3-cached multilingual intro walkthrough narration audio
  registerIntroNarrationRoutes(app, {
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    withGeminiRetry,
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

  // Library search, related novels, search-index jobs & API cost dashboard routes
  // (registered after requireAdminMiddleware on /api/admin & enforceApiQuota on /api/related-novels/:novelId/regenerate)
  const { relatedBooksDeps } = registerSearchAndCostRoutes(app, {
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    staticCatalogDeps,
  });

  // Admin catalog metadata backfill & short-adaptation reimport queue routes
  // (registered after /api/admin requireAdminMiddleware)
  const {
    runCatalogTranslatorBackfill,
    runCatalogOriginalPageLengthBackfill,
    runEnqueueShortAdaptationsToReimportQueue,
    runCatalogWorkAuthorityBackfill,
  } = registerCatalogMetadataRoutes(app, {
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    staticCatalogDeps,
  });

  // Register dynamic S3 catalog manifest, import queue, archived books & reimport queue routes
  registerImportCatalogAndQueueRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });

  // Public dust-jacket inside-flap metadata & cached public-domain author portrait proxy
  registerBookInsideFlapRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });

  // Register write-locked import error queue routes
  registerImportErrorQueueRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
  });

  // Register full in-app book import & reimport harnesses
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

  // Admin single-dialogue correction & character reassignment route
  // (registered after /api/admin requireAdminMiddleware)
  registerAdminDialogueRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    invalidateS3NovelDataCache,
    catalogDeps: staticCatalogDeps,
  });

  // Interactive step-by-step book import routes (/api/import/fetch, metadata, characters, chapters, process-chapter)
  // (registered after /api/import requireAdminMiddleware)
  registerImportStepRoutes(app, { getGenAI });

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

  // Reader AI & Discovery routes (/api/companion, /api/distill-visual-prompt, /api/chat,
  // /api/vocabulary/curate, /api/related-books/discover, /api/highlights/discover-popular,
  // /api/import-queue/author-works) — registered after auth, admin & quota middleware
  registerReaderAiRoutes(app, {
    getGenAI,
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
    rootDir: __dirname,
    staticCatalogDeps,
    relatedBooksDeps,
    getCachedS3NovelData,
    setCachedS3NovelData,
    withS3GetSlot,
    sendS3WithRetry,
  });

  // ElevenLabs TTS proxy, voice catalog, voice design, library search & subscription routes
  // (registered after requireAdminMiddleware & enforceApiQuota("tts", 2))
  const { handleElevenLabsSearchLibrary } = registerElevenLabsTtsRoutes(app, {
    getS3Client,
    getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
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
  const shouldUseViteDev =
    isExplicitDev || (!hasBuiltDist && process.env.NODE_ENV !== "production");

  const shutdownHooks: Array<() => Promise<void> | void> = [];
  let isShuttingDown = false;
  const runGracefulShutdown = async (signal: NodeJS.Signals) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    const forceExitTimer = setTimeout(() => {
      process.exit(0);
    }, 4500);
    forceExitTimer.unref();
    try {
      await Promise.allSettled([
        pauseAllActiveImportWorkersForShutdown(signal),
        releaseAllActiveStepLocksForShutdown(),
      ]);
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

  app.get(/^\/introduction\/?$/i, (req, res) => {
    const queryIndex = req.originalUrl.indexOf("?");
    const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
    const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    const target =
      rawHost === "novelnavigator.app" || rawHost === "www.novelnavigator.app"
        ? `https://www.novelnavigator.app/intro${query}`
        : `/intro${query}`;
    res.redirect(301, target);
  });

  if (shouldUseViteDev) {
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
    app.use("/api", centralErrorExpressErrorHandler);

    // Bind port 3000 immediately so dev startup/health checks succeed right away while
    // Vite initializes in the background; incoming page requests wait smoothly until Vite is ready.
    let viteServer: Awaited<ReturnType<(typeof import("vite"))["createServer"]>> | null = null;
    const viteInitPromise = import("vite")
      .then(({ createServer }) =>
        createServer({
          server: {
            middlewareMode: true,
            preTransformRequests: false,
            ...(isHmrDisabled ? { ws: false, hmr: false } : { hmr: { server: httpServer } }),
          },
          appType: "spa",
        }),
      )
      .then((v) => {
        viteServer = v;
        return v;
      });
    viteInitPromise.catch((err) => {
      console.error("[Server] Failed to initialize Vite dev middleware:", err);
    });
    shutdownHooks.push(async () => {
      if (viteServer) {
        await viteServer.close();
      }
    });

    app.use((req, res, next) => {
      if (viteServer) {
        viteServer.middlewares(req, res, next);
        return;
      }
      viteInitPromise
        .then((v) => v.middlewares(req, res, next))
        .catch(next);
    });

    httpServer.requestTimeout = 360_000;
    httpServer.on("error", (err) => {
      console.error(`[Server] HTTP listen error on ${HOST}:${PORT}:`, err);
    });
    httpServer.listen(PORT, HOST, () => {
      console.log(`Server running on http://${HOST}:${PORT}`);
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
    internalImportApp.use(express.json({ limit: "30mb" }));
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
              model: typeof model === "string" && model.trim() ? model.trim() : "gemini-helium",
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

    internalImportApp.post("/internal/covers/add-title-author", async (req, res) => {
      const novelId = typeof req.body?.novelId === "string" ? req.body.novelId.trim() : "";
      const titleOverride =
        typeof req.body?.title === "string" && req.body.title.trim()
          ? req.body.title.trim()
          : undefined;
      const authorOverride =
        typeof req.body?.author === "string" ? req.body.author.trim() : undefined;
      const customInstruction =
        typeof req.body?.customInstruction === "string" && req.body.customInstruction.trim()
          ? req.body.customInstruction.trim().slice(0, 1000)
          : undefined;

      if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
        res.status(400).json({ error: "INVALID_NOVEL_ID", message: "Valid kebab-case novelId is required." });
        return;
      }

      try {
        const result = await addTitleAndAuthorToNovelCover(
          { novelId, titleOverride, authorOverride, customInstruction },
          {
            getGenAI,
            getS3Client,
            getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
            staticMediaDir,
            withGeminiRetry,
            hydrateCoreCatalogTables,
            invalidateS3CoverCache,
            invalidateServerCatalogManifestCache,
          },
        );
        res.json({ success: true, ...result });
      } catch (err: any) {
        console.error(`[Import IPC] Cover typography edit failed for ${novelId}:`, err);
        res.status(500).json({
          error: "COVER_TYPOGRAPHY_FAILED",
          message: err?.message || "Failed to add title and author to book cover.",
        });
      }
    });

    internalImportApp.post("/internal/covers/audit-typography", async (req, res) => {
      const rawLimit = Number(req.body?.limit);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : undefined;
      try {
        const result = await auditLibraryCoversTypography(
          {
            getGenAI,
            getS3Client,
            getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
            staticMediaDir,
            withGeminiRetry,
            hydrateCoreCatalogTables,
            invalidateS3CoverCache,
            invalidateServerCatalogManifestCache,
          },
          { limit },
        );
        res.json({ success: true, ...result });
      } catch (err: any) {
        console.error("[Import IPC] Cover typography audit failed:", err);
        res.status(500).json({
          error: "COVER_AUDIT_FAILED",
          message: err?.message || "Failed to audit book cover typography.",
        });
      }
    });

    internalImportApp.post("/internal/covers/audit-title-author", async (req, res) => {
      req.setTimeout(600_000);
      res.setTimeout(600_000);
      const rawS3Key = typeof req.body?.s3Key === "string" ? req.body.s3Key.trim() : "";
      const s3Key =
        rawS3Key && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawS3Key)
          ? rawS3Key
          : DEFAULT_COVER_AUDIT_S3_KEY;
      const novelIds = Array.isArray(req.body?.novelIds)
        ? req.body.novelIds
            .filter((id: unknown): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,120}$/.test(id.trim()))
            .map((id: string) => id.trim())
        : undefined;
      try {
        const result = await runCoverTitleAuthorAudit(
          {
            getGenAI,
            getS3Client,
            getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
            staticMediaDir,
            withGeminiRetry,
            hydrateCoreCatalogTables,
          },
          {
            s3Key,
            novelIds,
            batchSize: typeof req.body?.batchSize === "number" ? req.body.batchSize : undefined,
            concurrency: typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
          },
        );
        res.json({
          success: true,
          s3Bucket: process.env.AWS_S3_BUCKET_NAME || null,
          ...result,
        });
      } catch (err: any) {
        console.error("[Import IPC] Gemini Flash cover title/author audit failed:", err);
        res.status(500).json({
          error: "COVER_TITLE_AUTHOR_AUDIT_FAILED",
          message: err?.message || "Failed to audit book covers with Gemini Flash.",
        });
      }
    });

    internalImportApp.get("/internal/covers/audit-title-author", async (req, res) => {
      const client = getS3Client();
      const bucket = process.env.AWS_S3_BUCKET_NAME;
      const rawS3Key = typeof req.query?.s3Key === "string" ? req.query.s3Key.trim() : "";
      const s3Key =
        rawS3Key && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawS3Key)
          ? rawS3Key
          : DEFAULT_COVER_AUDIT_S3_KEY;
      if (!client || !bucket) {
        res.status(503).json({ error: "S3_NOT_CONFIGURED" });
        return;
      }
      try {
        const resp = await client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key }));
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const raw = Buffer.concat(chunks).toString("utf8");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.send(raw);
      } catch (err: any) {
        res.status(404).json({
          error: "AUDIT_REPORT_NOT_FOUND",
          message: err?.message || `Could not read s3://${bucket}/${s3Key}`,
        });
      }
    });

    internalImportApp.post("/internal/covers/regen-job/start", async (req, res) => {
      req.setTimeout(600_000);
      res.setTimeout(600_000);
      const rawAuditKey = typeof req.body?.auditS3Key === "string" ? req.body.auditS3Key.trim() : "";
      const auditS3Key =
        rawAuditKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawAuditKey)
          ? rawAuditKey
          : DEFAULT_COVER_AUDIT_S3_KEY;
      const rawStateKey = typeof req.body?.stateS3Key === "string" ? req.body.stateS3Key.trim() : "";
      const stateS3Key =
        rawStateKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawStateKey)
          ? rawStateKey
          : COVER_REGEN_JOB_S3_KEY;
      const novelIds = Array.isArray(req.body?.novelIds)
        ? req.body.novelIds
            .filter((id: unknown): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,120}$/.test(id.trim()))
            .map((id: string) => id.trim())
        : undefined;
      try {
        const result = await startCoverRegenerationJob(
          {
            getGenAI,
            getS3Client,
            getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
            staticMediaDir,
            withGeminiRetry,
            hydrateCoreCatalogTables,
            invalidateS3CoverCache,
            invalidateServerCatalogManifestCache,
          },
          {
            auditS3Key,
            stateS3Key,
            concurrency: typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
            reset: Boolean(req.body?.reset),
            retryFailed: req.body?.retryFailed !== false,
            maxCount: typeof req.body?.maxCount === "number" ? req.body.maxCount : undefined,
            novelIds,
            waitForCompletion: Boolean(req.body?.waitForCompletion),
          },
        );
        res.json({
          success: true,
          s3Bucket: process.env.AWS_S3_BUCKET_NAME || null,
          ...result,
        });
      } catch (err: any) {
        console.error("[Import IPC] Cover regeneration job start failed:", err);
        res.status(500).json({
          error: "COVER_REGEN_JOB_START_FAILED",
          message: err?.message || "Failed to start cover regeneration job.",
        });
      }
    });

    internalImportApp.get("/internal/covers/regen-job/status", async (req, res) => {
      const rawStateKey = typeof req.query?.stateS3Key === "string" ? req.query.stateS3Key.trim() : "";
      const stateS3Key =
        rawStateKey && /^metadata\/[a-z0-9][a-z0-9._-]{0,120}\.json$/i.test(rawStateKey)
          ? rawStateKey
          : COVER_REGEN_JOB_S3_KEY;
      const includeItems = req.query?.includeItems === "1" || req.query?.includeItems === "true";
      try {
        const result = await getCoverRegenerationJobStatus(
          {
            getS3Client,
            getS3Bucket: () => process.env.AWS_S3_BUCKET_NAME,
          },
          stateS3Key,
        );
        res.json({
          success: true,
          s3Bucket: process.env.AWS_S3_BUCKET_NAME || null,
          exists: result.exists,
          summary: result.summary,
          ...(includeItems && result.state ? { state: result.state } : {}),
        });
      } catch (err: any) {
        res.status(500).json({
          error: "COVER_REGEN_JOB_STATUS_FAILED",
          message: err?.message || "Failed to read cover regeneration job status.",
        });
      }
    });

    internalImportApp.post("/internal/covers/regen-job/stop", (_req, res) => {
      const result = stopCoverRegenerationJob();
      res.json({ success: true, ...result });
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
    }, 15_000);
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
    app.use("/api", centralErrorExpressErrorHandler);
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
      if (isIntroPagePath(req.path)) {
        try {
          const html = renderIntroPageShell(fs.readFileSync(indexFile, 'utf8'));
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          return res.status(200).send(html);
        } catch {
          // Fall through to the plain SPA shell
        }
      }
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
