import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import type { NovelMetadata } from "../src/types.ts";
import { getNovelSourceType } from "../src/lib/novelSource.ts";
import {
  loadCatalogBundleFromS3,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
  type ThematicCatalogBundlePayload,
} from "./catalogStore.ts";
import { loadImportedCatalogNovelsFromS3 } from "./importedCatalogManifest.ts";
import { attachAuthUserMiddleware } from "./authAndQuota.ts";

export interface AdaptationAccessDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticCatalogDeps?: CatalogStoreDeps;
}

const ADAPTATION_IDS_TTL_MS = 60_000;
const ADMIN_MEDIA_COOKIE_NAME = "nn_admin_media";
const ADMIN_MEDIA_TTL_SEC = 12 * 60 * 60; // 12 hours
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

let cachedAdaptationIds: Set<string> | null = null;
let cachedAdaptationIdsExpiresAt = 0;
let inFlightAdaptationIdsLoad: Promise<Set<string>> | null = null;

function getAdaptationSigningKey(): Buffer {
  const seed =
    process.env.ADAPTATION_MEDIA_SECRET?.trim() ||
    process.env.AWS_SECRET_ACCESS_KEY?.trim() ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto
    .createHmac("sha256", "nn-adaptation-media-signing-v1")
    .update(seed)
    .digest();
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

export function canAccessAdaptations(req: Request): boolean {
  return Boolean(req.authUser?.isAdmin);
}

export function isAdaptationMetadata(
  meta: Partial<NovelMetadata> | null | undefined,
): boolean {
  if (!meta) return false;
  return getNovelSourceType(meta as NovelMetadata) === "adaptation";
}

export function invalidateAdaptationNovelIdsCache(): void {
  cachedAdaptationIds = null;
  cachedAdaptationIdsExpiresAt = 0;
}

export async function getAdaptationNovelIdsSet(
  deps: AdaptationAccessDeps,
  forceRefresh = false,
): Promise<Set<string>> {
  const now = Date.now();
  if (!forceRefresh && cachedAdaptationIds && now < cachedAdaptationIdsExpiresAt) {
    return cachedAdaptationIds;
  }
  if (!forceRefresh && inFlightAdaptationIdsLoad) {
    return inFlightAdaptationIdsLoad;
  }

  const catalogDeps: CatalogStoreDeps = deps.staticCatalogDeps ?? {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
  };

  const task = (async () => {
    const [coreEntry, importedNovels] = await Promise.all([
      loadCatalogBundleFromS3("core", catalogDeps).catch(() => null),
      loadImportedCatalogNovelsFromS3(
        { getS3Client: deps.getS3Client, getS3Bucket: deps.getS3Bucket },
        false,
      ).catch(() => [] as NovelMetadata[]),
    ]);

    const mergedById = new Map<string, NovelMetadata>();
    const coreList = coreEntry?.payload?.novelsMetadata || [];
    for (const n of coreList) {
      if (n && n.id) {
        mergedById.set(n.id, n);
      }
    }
    for (const n of importedNovels) {
      if (!n || !n.id) continue;
      const existing = mergedById.get(n.id);
      mergedById.set(n.id, existing ? { ...existing, ...n } : n);
    }

    const adaptationIds = new Set<string>();
    for (const [id, meta] of mergedById.entries()) {
      if (isAdaptationMetadata(meta)) {
        adaptationIds.add(id);
      }
    }

    cachedAdaptationIds = adaptationIds;
    cachedAdaptationIdsExpiresAt = Date.now() + ADAPTATION_IDS_TTL_MS;
    return adaptationIds;
  })();

  inFlightAdaptationIdsLoad = task;
  try {
    return await task;
  } finally {
    if (inFlightAdaptationIdsLoad === task) {
      inFlightAdaptationIdsLoad = null;
    }
  }
}

export async function isAdaptationNovelId(
  novelId: string,
  deps: AdaptationAccessDeps,
): Promise<boolean> {
  const cleanId = String(novelId || "").trim();
  if (!cleanId) return false;
  const set = await getAdaptationNovelIdsSet(deps);
  return set.has(cleanId);
}

export function extractNovelIdFromS3Key(rawKey: string): string | null {
  const key = String(rawKey || "").trim().replace(/^\/+/, "");
  if (!key) return null;

  let m = /^novels\/([a-z0-9-]+)(?:\/|$)/i.exec(key);
  if (m) return m[1];

  m = /^novel-data\/([a-z0-9-]+)(?:\/|$)/i.exec(key);
  if (m) return m[1];

  m = /^backgrounds\/fallbacks\/([a-z0-9-]+)(?:\/|$)/i.exec(key);
  if (m) return m[1];

  m = /^covers\/(?:thumbs|_originals|videos)\/([a-z0-9-]+)\.[a-z0-9]+$/i.exec(key);
  if (m) return m[1];

  m = /^covers\/([a-z0-9-]+)\.[a-z0-9]+$/i.exec(key);
  if (m) return m[1];

  return null;
}

export function isAdminOnlyMetadataS3Key(rawKey: string): boolean {
  const key = String(rawKey || "").trim().replace(/^\/+/, "").toLowerCase();
  if (!key) return false;
  return (
    key.startsWith("catalog-data/") ||
    key.startsWith("metadata/imported_catalog_manifest") ||
    key.startsWith("metadata/cover-")
  );
}

export function isBinaryMediaS3Key(rawKey: string): boolean {
  const key = String(rawKey || "").trim().replace(/^\/+/, "");
  if (!key) return false;
  const lower = key.toLowerCase();
  if (
    lower.startsWith("novel-data/") ||
    lower.startsWith("catalog-data/") ||
    lower.startsWith("metadata/") ||
    lower.startsWith("users/")
  ) {
    return false;
  }
  return /\.(?:jpe?g|png|webp|gif|mp4|webm|mp3)$/i.test(lower);
}

export function signAdaptationMediaKey(rawKey: string): string {
  const key = String(rawKey || "").trim().replace(/^\/+/, "");
  const exp = Math.floor(Date.now() / 1000) + ADMIN_MEDIA_TTL_SEC;
  const mac = crypto
    .createHmac("sha256", getAdaptationSigningKey())
    .update(`key:${key}|exp:${exp}`)
    .digest("hex")
    .slice(0, 32);
  return `${exp}.${mac}`;
}

export function verifyAdaptationMediaKeySig(rawKey: string, sig: string): boolean {
  const key = String(rawKey || "").trim().replace(/^\/+/, "");
  if (!key || !sig || typeof sig !== "string") return false;
  const parts = sig.trim().split(".");
  if (parts.length !== 2) return false;
  const exp = Number.parseInt(parts[0], 10);
  const providedMac = parts[1];
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedMac = crypto
    .createHmac("sha256", getAdaptationSigningKey())
    .update(`key:${key}|exp:${exp}`)
    .digest("hex")
    .slice(0, 32);
  return timingSafeHexEqual(providedMac, expectedMac);
}

export function appendAdaptationMediaSigToUrl(url: string): string {
  if (!url || typeof url !== "string") return url;
  try {
    const isRelative = url.startsWith("/");
    const parsed = new URL(url, "http://localhost");
    if (parsed.pathname === "/api/s3/get") {
      const key = parsed.searchParams.get("key");
      if (!key || !isBinaryMediaS3Key(key)) return url;
      parsed.searchParams.set("asig", signAdaptationMediaKey(key));
      return isRelative ? `${parsed.pathname}${parsed.search}` : parsed.toString();
    }
    if (parsed.pathname.startsWith("/images/covers/")) {
      const key = parsed.pathname.slice("/images/".length);
      if (!isBinaryMediaS3Key(key)) return url;
      parsed.searchParams.set("asig", signAdaptationMediaKey(key));
      return isRelative ? `${parsed.pathname}${parsed.search}` : parsed.toString();
    }
    return url;
  } catch {
    return url;
  }
}

export function signAdaptationUrlIfNeeded(
  url: string,
  adaptationIds: ReadonlySet<string>,
): string {
  if (!url || typeof url !== "string" || !url.includes("/api/s3/get?")) {
    return url;
  }
  try {
    const isRelative = url.startsWith("/");
    const parsed = new URL(url, "http://localhost");
    const key = parsed.searchParams.get("key");
    if (!key || !isBinaryMediaS3Key(key)) return url;
    const novelId = extractNovelIdFromS3Key(key);
    if (!novelId || !adaptationIds.has(novelId)) return url;
    parsed.searchParams.set("asig", signAdaptationMediaKey(key));
    return isRelative ? `${parsed.pathname}${parsed.search}` : parsed.toString();
  } catch {
    return url;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header || typeof header !== "string") return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) {
      out[name] = val;
    }
  }
  return out;
}

export function createAdminMediaCookieValue(uid: string): string {
  const cleanUid = String(uid || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const exp = Math.floor(Date.now() / 1000) + ADMIN_MEDIA_TTL_SEC;
  const mac = crypto
    .createHmac("sha256", getAdaptationSigningKey())
    .update(`cookie:${cleanUid}|exp:${exp}`)
    .digest("hex")
    .slice(0, 32);
  return `${exp}.${cleanUid}.${mac}`;
}

export function hasValidAdminMediaCookie(req: Request): boolean {
  const cookies = parseCookies(req);
  const raw = cookies[ADMIN_MEDIA_COOKIE_NAME];
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const exp = Number.parseInt(parts[0], 10);
  const uid = parts[1];
  const providedMac = parts[2];
  if (!uid || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedMac = crypto
    .createHmac("sha256", getAdaptationSigningKey())
    .update(`cookie:${uid}|exp:${exp}`)
    .digest("hex")
    .slice(0, 32);
  return timingSafeHexEqual(providedMac, expectedMac);
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  return Boolean(req.secure || proto.split(",")[0]?.trim() === "https");
}

export function setAdminMediaCookie(
  req: Request,
  res: Response,
  uid: string,
): void {
  const value = createAdminMediaCookieValue(uid);
  const secure = isSecureRequest(req);
  const attrs = [
    `${ADMIN_MEDIA_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${ADMIN_MEDIA_TTL_SEC}`,
    secure ? "SameSite=None" : "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearAdminMediaCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const attrs = [
    `${ADMIN_MEDIA_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
    secure ? "SameSite=None" : "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function filterCoreCatalogForPublic(payload: CoreCatalogBundlePayload): {
  payload: CoreCatalogBundlePayload;
  adaptationIds: Set<string>;
} {
  const adaptationIds = new Set<string>();
  const filteredNovels: NovelMetadata[] = [];
  for (const novel of payload.novelsMetadata || []) {
    if (isAdaptationMetadata(novel)) {
      if (novel?.id) adaptationIds.add(novel.id);
    } else {
      filteredNovels.push(novel);
    }
  }

  const filterRecord = <T>(
    record: Record<string, T> | undefined,
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    if (!record) return out;
    for (const [k, v] of Object.entries(record)) {
      if (!adaptationIds.has(k)) {
        out[k] = v;
      }
    }
    return out;
  };

  return {
    adaptationIds,
    payload: {
      ...payload,
      novelsMetadata: filteredNovels,
      novelPageCounts: filterRecord(payload.novelPageCounts),
      novelShortOverviews: filterRecord(payload.novelShortOverviews),
      greatestBooksScores: filterRecord(payload.greatestBooksScores),
    },
  };
}

export function filterThematicCatalogForPublic(
  payload: ThematicCatalogBundlePayload,
  adaptationIds: ReadonlySet<string>,
): ThematicCatalogBundlePayload {
  const filteredThemes: Record<string, Record<string, string>> = {};
  for (const [novelId, themes] of Object.entries(payload.novelThemes || {})) {
    if (!adaptationIds.has(novelId)) {
      filteredThemes[novelId] = themes;
    }
  }
  return {
    ...payload,
    novelThemes: filteredThemes,
  };
}

export function signAdaptationUrlsInCoreCatalog(
  payload: CoreCatalogBundlePayload,
): CoreCatalogBundlePayload {
  return {
    ...payload,
    novelsMetadata: (payload.novelsMetadata || []).map((novel) => {
      if (!isAdaptationMetadata(novel) || !novel.coverImage) {
        return novel;
      }
      const signed = appendAdaptationMediaSigToUrl(novel.coverImage);
      return signed === novel.coverImage
        ? novel
        : { ...novel, coverImage: signed };
    }),
  };
}

export function signAdaptationUrlsInThematicCatalog(
  payload: ThematicCatalogBundlePayload,
  adaptationIds: ReadonlySet<string>,
): ThematicCatalogBundlePayload {
  const nextThemes: Record<string, Record<string, string>> = {};
  for (const [novelId, themes] of Object.entries(payload.novelThemes || {})) {
    if (!adaptationIds.has(novelId)) {
      nextThemes[novelId] = themes;
      continue;
    }
    const signedMap: Record<string, string> = {};
    for (const [themeKey, url] of Object.entries(themes || {})) {
      signedMap[themeKey] = appendAdaptationMediaSigToUrl(url);
    }
    nextThemes[novelId] = signedMap;
  }
  return {
    ...payload,
    novelThemes: nextThemes,
  };
}

export function ensureAuthUserResolved(
  req: Request,
  res: Response,
): Promise<void> {
  if (req.authUser !== undefined) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    void attachAuthUserMiddleware(req, res, () => resolve());
  });
}

export async function blockIfUnauthorizedAdaptation(
  req: Request,
  res: Response,
  novelId: string,
  deps: AdaptationAccessDeps,
): Promise<{ blocked: boolean; isAdaptation: boolean }> {
  await ensureAuthUserResolved(req, res);
  const adaptation = await isAdaptationNovelId(novelId, deps);
  if (adaptation && !canAccessAdaptations(req)) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Authorization");
    res.status(404).json({ error: "Novel not found" });
    return { blocked: true, isAdaptation: true };
  }
  return { blocked: false, isAdaptation: adaptation };
}

function normalizeS3Param(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^\/+/, "");
}

/**
 * Mount right after `guardS3AccessMiddleware` on `/api/s3`.
 * Prevents non-admin callers from accessing S3 objects belonging to adaptation
 * books or raw catalog metadata bundles, while allowing admin `<img>`/`<video>`
 * binary media loads via HttpOnly admin cookie or short-lived HMAC `asig`.
 */
export function createAdaptationS3GuardMiddleware(deps: AdaptationAccessDeps) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    await ensureAuthUserResolved(req, res);

    const fullPath = `${req.baseUrl || ""}${req.path}`.replace(/\/+$/, "");
    const method = req.method.toUpperCase();
    const bodyObj =
      req.body && typeof req.body === "object" ? req.body : undefined;
    const key = normalizeS3Param(bodyObj?.key ?? req.query.key);
    const liveKey = normalizeS3Param(bodyObj?.liveKey ?? req.query.liveKey);
    const prefix = normalizeS3Param(bodyObj?.prefix ?? req.query.prefix);
    const sourceKey = normalizeS3Param(bodyObj?.sourceKey ?? req.query.sourceKey);
    const destinationKey = normalizeS3Param(
      bodyObj?.destinationKey ?? req.query.destinationKey,
    );
    const rawNovelId = bodyObj?.novelId ?? req.query.novelId;
    const explicitNovelId =
      typeof rawNovelId === "string" ? rawNovelId.trim() : "";

    const targets = [key, liveKey, prefix, sourceKey, destinationKey].filter(
      Boolean,
    );

    if (canAccessAdaptations(req)) {
      // Admin Bearer token: allow, but flag adaptation keys as private cache
      if (key) {
        const candidateId = extractNovelIdFromS3Key(key);
        if (candidateId && (await isAdaptationNovelId(candidateId, deps))) {
          res.locals.isPrivateAdaptationMedia = true;
        }
      }
      next();
      return;
    }

    // Block raw catalog/manifest S3 reads for non-admins (prevents bypassing filtered /api/catalog/*)
    for (const target of targets) {
      if (isAdminOnlyMetadataS3Key(target)) {
        res.status(403).json({
          error: "FORBIDDEN_STORAGE_KEY",
          message: "Access to catalog storage objects is restricted.",
        });
        return;
      }
    }

    const adaptationIds = await getAdaptationNovelIdsSet(deps);

    if (explicitNovelId && adaptationIds.has(explicitNovelId)) {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).json({ error: "Object not found" });
      return;
    }

    for (const target of targets) {
      const candidateId = extractNovelIdFromS3Key(target);
      if (!candidateId || !adaptationIds.has(candidateId)) {
        continue;
      }

      // Allow binary media assets on GET /api/s3/get ONLY with a verified
      // admin media cookie or short-lived HMAC `asig` token issued to admin.
      const isGetMedia =
        method === "GET" &&
        fullPath === "/api/s3/get" &&
        target === key &&
        isBinaryMediaS3Key(key);
      if (isGetMedia) {
        const asig =
          typeof req.query.asig === "string" ? req.query.asig.trim() : "";
        if (
          hasValidAdminMediaCookie(req) ||
          verifyAdaptationMediaKeySig(key, asig)
        ) {
          res.locals.isPrivateAdaptationMedia = true;
          next();
          return;
        }
      }

      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Vary", "Authorization, Cookie");
      res.status(404).json({ error: "Object not found" });
      return;
    }

    next();
  };
}

/**
 * Mount right before `express.static` on `/images`.
 * Blocks unauthenticated access to `/images/covers/<adaptationId>.jpg` and
 * `/images/covers/thumbs/<adaptationId>.jpg` while allowing admin access via
 * Bearer token, HttpOnly admin cookie, or signed `asig`.
 */
export function createAdaptationImagesGuardMiddleware(
  deps: AdaptationAccessDeps,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const cleanPath = String(req.path || "").replace(/^\/+/, "");
    if (!cleanPath.startsWith("covers/")) {
      next();
      return;
    }
    const candidateId = extractNovelIdFromS3Key(cleanPath);
    if (!candidateId) {
      next();
      return;
    }
    const adaptationIds = await getAdaptationNovelIdsSet(deps);
    if (!adaptationIds.has(candidateId)) {
      next();
      return;
    }

    await ensureAuthUserResolved(req, res);
    const asig =
      typeof req.query.asig === "string" ? req.query.asig.trim() : "";
    const hasSignedFullOrThumb =
      verifyAdaptationMediaKeySig(cleanPath, asig) ||
      (cleanPath.startsWith("covers/thumbs/") &&
        verifyAdaptationMediaKeySig(
          `covers/${cleanPath.slice("covers/thumbs/".length)}`,
          asig,
        ));

    if (
      canAccessAdaptations(req) ||
      hasValidAdminMediaCookie(req) ||
      hasSignedFullOrThumb
    ) {
      res.locals.isPrivateAdaptationMedia = true;
      next();
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Authorization, Cookie");
    res.status(404).end();
  };
}
