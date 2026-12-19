import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { NextFunction, Request, Response } from "express";

export const ADMIN_EMAIL = "jwalter1@gmail.com";
export const ADMIN_SERVICE_EMAIL = "agent-service@novelnavigator.app";
const MIN_ADMIN_SERVICE_TOKEN_LENGTH = 32;

function extractAdminServiceTokenCandidate(req: Request): string | null {
  const headerToken = req.headers["x-admin-service-token"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  return extractBearerToken(req);
}

/**
 * Verifies a dedicated high-entropy admin service token (`ADMIN_SERVICE_TOKEN`)
 * using constant-time SHA-256 digest comparison. Intended exclusively for
 * server-to-server / automation CLI access to admin endpoints.
 */
export function verifyAdminServiceToken(req: Request): VerifiedAuthUser | null {
  const expected = (process.env.ADMIN_SERVICE_TOKEN || "").trim();
  if (expected.length < MIN_ADMIN_SERVICE_TOKEN_LENGTH) return null;
  const candidate = extractAdminServiceTokenCandidate(req);
  if (!candidate) return null;
  const expectedDigest = crypto.createHash("sha256").update(expected).digest();
  const candidateDigest = crypto.createHash("sha256").update(candidate).digest();
  if (!crypto.timingSafeEqual(expectedDigest, candidateDigest)) return null;
  return {
    uid: "service-admin",
    email: ADMIN_SERVICE_EMAIL,
    emailVerified: true,
    isAdmin: true,
  };
}

export interface VerifiedAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  isAdmin: boolean;
}

export type QuotaCategory = "ai" | "tts";

export interface QuotaBucketState {
  used: number;
  limit: number;
  remaining: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedAuthUser | null;
    }
  }
}

interface QuotaStoreFile {
  date: string;
  buckets: Record<string, { ai: number; tts: number; updatedAt: number }>;
}

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedProjectId: string | null = null;
function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;

  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    ""
  ).trim();
  if (envProjectId) {
    cachedProjectId = envProjectId;
    return cachedProjectId;
  }

  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (typeof parsed?.projectId === "string" && parsed.projectId.trim()) {
        cachedProjectId = parsed.projectId.trim();
        return cachedProjectId;
      }
    }
  } catch (err) {
    console.error("[Auth] Failed to read firebase-applet-config.json:", err);
  }

  return "";
}

let cachedCerts: Record<string, string> | null = null;
let certsExpiresAt = 0;
let lastCertRefreshAttemptAt = 0;
let inFlightCertFetch: Promise<Record<string, string>> | null = null;

async function fetchFirebasePublicCerts(
  forceRefresh = false,
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < certsExpiresAt) {
    return cachedCerts;
  }
  if (forceRefresh && now - lastCertRefreshAttemptAt < 10_000 && cachedCerts) {
    return cachedCerts;
  }
  if (inFlightCertFetch) {
    return inFlightCertFetch;
  }

  lastCertRefreshAttemptAt = now;
  inFlightCertFetch = (async () => {
    try {
      const response = await fetch(GOOGLE_CERTS_URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching Firebase public certs`);
      }
      const certs = (await response.json()) as Record<string, string>;
      const cacheControl = response.headers.get("cache-control") || "";
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
      const maxAgeSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 3600;
      cachedCerts = certs;
      certsExpiresAt = Date.now() + maxAgeSec * 1000;
      return certs;
    } finally {
      inFlightCertFetch = null;
    }
  })();

  return inFlightCertFetch;
}

function decodeBase64UrlJson<T = Record<string, unknown>>(segment: string): T | null {
  try {
    const padded = segment
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(segment.length / 4) * 4, "=");
    const jsonStr = Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function decodeBase64UrlBuffer(segment: string): Buffer | null {
  try {
    const padded = segment
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(segment.length / 4) * 4, "=");
    return Buffer.from(padded, "base64");
  } catch {
    return null;
  }
}

/**
 * Verifies a Firebase Auth ID token (RS256 JWT) using Google's official public
 * X.509 certificates and validates all required Firebase claims without needing IAM.
 */
export async function verifyFirebaseIdToken(
  token: string,
): Promise<VerifiedAuthUser | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadSeg);
  const signature = decodeBase64UrlBuffer(sigSeg);

  if (!header || !payload || !signature) return null;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return null;
  }

  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec - 30) return null;
  if (typeof payload.iat !== "number" || payload.iat > nowSec + clockSkewSec) return null;
  if (
    typeof payload.auth_time === "number" &&
    payload.auth_time > nowSec + clockSkewSec
  ) {
    return null;
  }

  let certs: Record<string, string>;
  try {
    certs = await fetchFirebasePublicCerts(false);
    if (!certs[header.kid]) {
      certs = await fetchFirebasePublicCerts(true);
    }
  } catch (err) {
    console.error("[Auth] Failed to fetch Firebase verification certs:", err);
    return null;
  }

  const certPem = certs[header.kid];
  if (!certPem) return null;

  const signingInput = `${headerSeg}.${payloadSeg}`;
  let validSig = false;
  try {
    validSig = crypto.verify(
      "RSA-SHA256",
      Buffer.from(signingInput, "utf8"),
      certPem,
      signature,
    );
  } catch {
    validSig = false;
  }
  if (!validSig) return null;

  const email =
    typeof payload.email === "string" && payload.email.trim()
      ? payload.email.trim().toLowerCase()
      : null;
  const emailVerified = payload.email_verified === true;
  const isAdmin = email === ADMIN_EMAIL && emailVerified;

  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin,
  };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

/**
 * Resolves and caches the verified Firebase user on req.authUser (null if guest/invalid).
 */
export async function attachAuthUserMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.authUser !== undefined) {
    next();
    return;
  }
  const token = extractBearerToken(req);
  const serviceAdmin = verifyAdminServiceToken(req);
  if (serviceAdmin) {
    req.authUser = serviceAdmin;
    next();
    return;
  }
  if (!token) {
    req.authUser = null;
    next();
    return;
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
  } catch {
    req.authUser = null;
  }
  next();
}

/**
 * Strictly restricts a route to the verified administrator account (jwalter1@gmail.com).
 */
export async function requireAdminMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.authUser === undefined) {
    const serviceAdmin = verifyAdminServiceToken(req);
    if (serviceAdmin) {
      req.authUser = serviceAdmin;
    } else {
      const token = extractBearerToken(req);
      req.authUser = token ? await verifyFirebaseIdToken(token).catch(() => null) : null;
    }
  }

  if (!req.authUser) {
    res.status(401).json({
      error: "AUTHENTICATION_REQUIRED",
      message: "Sign in as the site administrator to perform this action.",
    });
    return;
  }

  if (!req.authUser.isAdmin) {
    res.status(403).json({
      error: "ADMIN_REQUIRED",
      message: `This action is restricted to administrator account ${ADMIN_EMAIL}.`,
    });
    return;
  }

  next();
}

/**
 * Requires any signed-in Firebase user with a verified email address.
 */
export async function requireVerifiedAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.authUser === undefined) {
    const serviceAdmin = verifyAdminServiceToken(req);
    if (serviceAdmin) {
      req.authUser = serviceAdmin;
    } else {
      const token = extractBearerToken(req);
      req.authUser = token ? await verifyFirebaseIdToken(token).catch(() => null) : null;
    }
  }

  if (!req.authUser) {
    res.status(401).json({
      error: "AUTHENTICATION_REQUIRED",
      message: "Sign in to perform this action.",
    });
    return;
  }

  if (!req.authUser.emailVerified) {
    res.status(403).json({
      error: "EMAIL_VERIFICATION_REQUIRED",
      message: "A verified email address is required to perform this action.",
    });
    return;
  }

  next();
}

function normalizeS3ObjectKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^\/+/, "");
}

function hasUnsafePathSegments(key: string): boolean {
  if (!key) return false;
  if (key.includes("\0")) return true;
  const normalized = key.replace(/\\/g, "/");
  return normalized.split("/").some((segment) => segment === "..");
}

/**
 * Protects S3 routes so:
 * - Path traversal segments (`..`) and null bytes are always blocked across
 *   `key`, `prefix`, `sourceKey`, `destinationKey`, and `novelId`.
 * - Writes/deletes via `/api/s3/put-object-post`, `/api/s3/upload-json-post`,
 *   and `/api/s3/delete` are allowed for admin (`jwalter1@gmail.com`) on any
 *   key, or for signed-in users ONLY within their own `users/<uid>/` namespace.
 * - Reads/listings/copies targeting `users/...` require either admin or the
 *   matching `uid`.
 */
export async function guardS3AccessMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.authUser === undefined) {
    const serviceAdmin = verifyAdminServiceToken(req);
    if (serviceAdmin) {
      req.authUser = serviceAdmin;
    } else {
      const token = extractBearerToken(req);
      req.authUser = token ? await verifyFirebaseIdToken(token).catch(() => null) : null;
    }
  }

  const fullPath = `${req.baseUrl || ""}${req.path}`.replace(/\/+$/, "");
  const method = req.method.toUpperCase();
  const bodyObj = req.body && typeof req.body === "object" ? req.body : undefined;
  const key = normalizeS3ObjectKey(bodyObj?.key ?? req.query.key);
  const liveKey = normalizeS3ObjectKey(bodyObj?.liveKey ?? req.query.liveKey);
  const rawVersionId = bodyObj?.versionId ?? req.query.versionId;
  const versionId = typeof rawVersionId === "string" ? rawVersionId.trim() : "";
  const prefix = normalizeS3ObjectKey(bodyObj?.prefix ?? req.query.prefix);
  const sourceKey = normalizeS3ObjectKey(bodyObj?.sourceKey ?? req.query.sourceKey);
  const destinationKey = normalizeS3ObjectKey(
    bodyObj?.destinationKey ?? req.query.destinationKey,
  );
  const rawNovelId = bodyObj?.novelId ?? req.query.novelId;
  const novelId = typeof rawNovelId === "string" ? rawNovelId.trim() : "";

  const hasInvalidNovelId =
    Boolean(novelId) &&
    (hasUnsafePathSegments(novelId) || novelId.includes("/") || novelId.includes("\\"));
  const hasInvalidVersionId =
    Boolean(versionId) &&
    (hasUnsafePathSegments(versionId) || versionId.includes("/") || versionId.includes("\\"));

  if (
    hasUnsafePathSegments(key) ||
    hasUnsafePathSegments(liveKey) ||
    hasInvalidVersionId ||
    hasUnsafePathSegments(prefix) ||
    hasUnsafePathSegments(sourceKey) ||
    hasUnsafePathSegments(destinationKey) ||
    hasInvalidNovelId
  ) {
    res.status(400).json({
      error: "INVALID_KEY",
      message: "Invalid storage key path.",
    });
    return;
  }

  const isUserScopedMutation =
    (method === "POST" &&
      (fullPath === "/api/s3/put-object-post" || fullPath === "/api/s3/upload-json-post")) ||
    (method === "DELETE" && fullPath === "/api/s3/delete");

  if (isUserScopedMutation) {
    if (!req.authUser) {
      res.status(401).json({
        error: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required to modify stored data.",
      });
      return;
    }
    if (!req.authUser.isAdmin) {
      const ownPrefix = `users/${req.authUser.uid}/`;
      if (!key.startsWith(ownPrefix)) {
        res.status(403).json({
          error: "FORBIDDEN_STORAGE_KEY",
          message: "You may only modify your own user storage records.",
        });
        return;
      }
    }
    next();
    return;
  }

  if (method === "GET" && fullPath === "/api/s3/list" && !req.authUser?.isAdmin) {
    const lowerPrefix = prefix.toLowerCase();
    const couldListUsersNamespace =
      !lowerPrefix || "users/".startsWith(lowerPrefix);
    if (couldListUsersNamespace) {
      res.status(403).json({
        error: "FORBIDDEN_STORAGE_KEY",
        message: "Listing root or user namespaces is restricted.",
      });
      return;
    }
  }

  const targets = [key, prefix, sourceKey, destinationKey].filter(Boolean);
  for (const target of targets) {
    if (target.toLowerCase().startsWith("users/")) {
      if (!req.authUser) {
        res.status(401).json({
          error: "AUTHENTICATION_REQUIRED",
          message: "Sign in to access user storage records.",
        });
        return;
      }
      if (!req.authUser.isAdmin) {
        const ownPrefix = `users/${req.authUser.uid}/`;
        if (!target.startsWith(ownPrefix)) {
          res.status(403).json({
            error: "FORBIDDEN_STORAGE_KEY",
            message: "You may only access your own user storage records.",
          });
          return;
        }
      }
    }
  }

  next();
}

// ============================================================================
// Per-User Daily API Usage Quotas (Admin jwalter1@gmail.com is Exempt)
// ============================================================================

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

export function getQuotaLimits(authenticated: boolean): Record<QuotaCategory, number> {
  if (authenticated) {
    return {
      ai: parsePositiveIntEnv("NON_ADMIN_DAILY_AI_QUOTA", 300),
      tts: parsePositiveIntEnv("NON_ADMIN_DAILY_TTS_QUOTA", 600),
    };
  }
  return {
    ai: parsePositiveIntEnv("GUEST_DAILY_AI_QUOTA", 50),
    tts: parsePositiveIntEnv("GUEST_DAILY_TTS_QUOTA", 150),
  };
}

function getUtcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(now: Date = new Date()): string {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0),
  );
  return next.toISOString();
}

function resolveQuotaStorePath(): string {
  const preferredDir = path.join(process.cwd(), ".runtime-data");
  try {
    fs.mkdirSync(preferredDir, { recursive: true });
    return path.join(preferredDir, "api-usage-quota.json");
  } catch {
    return path.join(os.tmpdir(), "novel-navigator-api-usage-quota.json");
  }
}

const QUOTA_STORE_PATH = resolveQuotaStorePath();
let quotaStore: QuotaStoreFile | null = null;
let persistTimer: NodeJS.Timeout | null = null;

function loadQuotaStore(): QuotaStoreFile {
  const today = getUtcDateKey();
  if (quotaStore && quotaStore.date === today) {
    return quotaStore;
  }

  if (!quotaStore) {
    try {
      if (fs.existsSync(QUOTA_STORE_PATH)) {
        const parsed = JSON.parse(
          fs.readFileSync(QUOTA_STORE_PATH, "utf8"),
        ) as Partial<QuotaStoreFile>;
        if (parsed?.date === today && parsed.buckets && typeof parsed.buckets === "object") {
          quotaStore = {
            date: today,
            buckets: parsed.buckets,
          };
          return quotaStore;
        }
      }
    } catch {
      // Fall through to fresh store
    }
  }

  quotaStore = { date: today, buckets: {} };
  scheduleQuotaPersist();
  return quotaStore;
}

function scheduleQuotaPersist(): void {
  if (process.env.VITEST === "true") return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (!quotaStore) return;
    try {
      const dir = path.dirname(QUOTA_STORE_PATH);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${QUOTA_STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(quotaStore), "utf8");
      fs.renameSync(tmpPath, QUOTA_STORE_PATH);
    } catch (err) {
      console.warn("[Quota] Could not persist quota file:", err);
    }
  }, 500);
  persistTimer.unref?.();
}

function getNormalizedClientIp(req: Request): string {
  const raw = req.ip || req.socket?.remoteAddress || "unknown";
  return raw.replace(/^::ffff:/, "").slice(0, 80);
}

function getQuotaSubjectKey(req: Request): {
  key: string;
  authenticated: boolean;
} {
  if (req.authUser?.uid) {
    return { key: `uid:${req.authUser.uid}`, authenticated: true };
  }
  return { key: `ip:${getNormalizedClientIp(req)}`, authenticated: false };
}

export function enforceApiQuota(
  category: QuotaCategory,
  costResolver: number | ((req: Request) => number) = 1,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const cost = typeof costResolver === "function" ? costResolver(req) : costResolver;
    const allowed = await checkAndConsumeApiQuota(req, res, category, cost);
    if (allowed) next();
  };
}

/**
 * Checks and consumes API quota inline (e.g. only after a cache miss).
 * Returns true when allowed; when false, a 429 response has already been sent.
 */
export async function checkAndConsumeApiQuota(
  req: Request,
  res: Response,
  category: QuotaCategory,
  costInput: number = 1,
): Promise<boolean> {
  {
    if (req.authUser === undefined) {
      const token = extractBearerToken(req);
      req.authUser = token ? await verifyFirebaseIdToken(token).catch(() => null) : null;
    }

    const resetAt = getNextUtcMidnightIso();

    // Admin (jwalter1@gmail.com) is completely exempt from API quotas
    if (req.authUser?.isAdmin) {
      res.setHeader("X-API-Quota-Category", category);
      res.setHeader("X-API-Quota-Limit", "unlimited");
      res.setHeader("X-API-Quota-Remaining", "unlimited");
      res.setHeader("X-API-Quota-Reset", resetAt);
      return true;
    }

    const cost = Math.max(1, Math.floor(costInput));
    const { key, authenticated } = getQuotaSubjectKey(req);
    const limits = getQuotaLimits(authenticated);
    const limit = limits[category];

    const store = loadQuotaStore();
    const entry = store.buckets[key] || { ai: 0, tts: 0, updatedAt: Date.now() };
    const currentUsed = entry[category] || 0;

    if (currentUsed + cost > limit) {
      const remaining = Math.max(0, limit - currentUsed);
      res.setHeader("X-API-Quota-Category", category);
      res.setHeader("X-API-Quota-Limit", String(limit));
      res.setHeader("X-API-Quota-Remaining", String(remaining));
      res.setHeader("X-API-Quota-Reset", resetAt);
      const label = category === "ai" ? "AI study & chat" : "AI narration";
      const hint = authenticated
        ? "Your daily quota resets at midnight UTC."
        : "Sign in for a higher daily allowance, or wait until midnight UTC for your quota to reset.";
      res.status(429).json({
        error: "DAILY_QUOTA_EXCEEDED",
        message: `Daily ${label} quota reached (${currentUsed}/${limit}). ${hint}`,
        category,
        limit,
        used: currentUsed,
        remaining,
        resetAt,
      });
      return false;
    }

    entry[category] = currentUsed + cost;
    entry.updatedAt = Date.now();
    store.buckets[key] = entry;
    scheduleQuotaPersist();

    const remaining = Math.max(0, limit - entry[category]);
    res.setHeader("X-API-Quota-Category", category);
    res.setHeader("X-API-Quota-Limit", String(limit));
    res.setHeader("X-API-Quota-Remaining", String(remaining));
    res.setHeader("X-API-Quota-Reset", resetAt);
    return true;
  }
}

export async function handleQuotaStatusRequest(
  req: Request,
  res: Response,
): Promise<void> {
  if (req.authUser === undefined) {
    const serviceAdmin = verifyAdminServiceToken(req);
    if (serviceAdmin) {
      req.authUser = serviceAdmin;
    } else {
      const token = extractBearerToken(req);
      req.authUser = token ? await verifyFirebaseIdToken(token).catch(() => null) : null;
    }
  }

  const now = new Date();
  const date = getUtcDateKey(now);
  const resetAt = getNextUtcMidnightIso(now);

  if (req.authUser?.isAdmin) {
    res.json({
      authenticated: true,
      isAdmin: true,
      unlimited: true,
      date,
      resetAt,
      quotas: {
        ai: { used: 0, limit: null, remaining: null },
        tts: { used: 0, limit: null, remaining: null },
      },
    });
    return;
  }

  const { key, authenticated } = getQuotaSubjectKey(req);
  const limits = getQuotaLimits(authenticated);
  const store = loadQuotaStore();
  const entry = store.buckets[key] || { ai: 0, tts: 0, updatedAt: Date.now() };

  const aiUsed = entry.ai || 0;
  const ttsUsed = entry.tts || 0;

  res.json({
    authenticated,
    isAdmin: false,
    unlimited: false,
    date,
    resetAt,
    quotas: {
      ai: {
        used: aiUsed,
        limit: limits.ai,
        remaining: Math.max(0, limits.ai - aiUsed),
      },
      tts: {
        used: ttsUsed,
        limit: limits.tts,
        remaining: Math.max(0, limits.tts - ttsUsed),
      },
    },
  });
}
