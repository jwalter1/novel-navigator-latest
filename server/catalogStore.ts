import crypto from "crypto";
import zlib from "zlib";
import type { Express, Request, Response } from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { NovelMetadata } from "../src/types.ts";
import type { NovelPageCountInfo } from "../src/data/novelPageCounts.ts";
import type { GreatestBooksCatalogEntry } from "../src/data/greatestBooksCatalog.ts";
import type { GreatestBooksListDefinition } from "../src/data/greatestBooksLists.ts";
import type { UnimportedBookEntry } from "../src/data/unimportedRelatedCatalog.ts";
import type { ReimportCandidateSeed } from "../src/data/reimportQueueSeed.ts";
import { requireAdminMiddleware } from "./authAndQuota.ts";
import {
  createKeyedAsyncWriteLock,
  readS3BodyBuffer,
} from "./s3JsonStore.ts";
import {
  canAccessAdaptations,
  filterCoreCatalogForPublic,
  filterThematicCatalogForPublic,
  invalidateAdaptationNovelIdsCache,
  signAdaptationUrlsInCoreCatalog,
  signAdaptationUrlsInThematicCatalog,
} from "./adaptationAccess.ts";

export type CatalogBundleKind = "core" | "themes" | "auxiliary";

export interface CoreCatalogBundlePayload {
  version: string;
  novelsMetadata: NovelMetadata[];
  novelPageCounts: Record<string, NovelPageCountInfo>;
  novelShortOverviews: Record<string, string>;
  greatestBooksScores: Record<string, number>;
  unimportedGreatestBooksScores: Record<string, number>;
  greatestAuthorsScores: Record<string, number>;
}

export interface ThematicCatalogBundlePayload {
  version: string;
  novelThemes: Record<string, Record<string, string>>;
}

export interface AuxiliaryCatalogBundlePayload {
  version: string;
  greatestBooksMasterCatalog: GreatestBooksCatalogEntry[];
  greatestBooksLists: GreatestBooksListDefinition[];
  greatestBooksListPremises: Record<string, string>;
  unimportedRelatedCatalog: UnimportedBookEntry[];
  hugoNebulaAndRequestedAdditions: GreatestBooksCatalogEntry[];
  removedImportQueueIds: string[];
  curatedImportQueueSeed: GreatestBooksCatalogEntry[];
  requestedImportQueueAdditions: GreatestBooksCatalogEntry[];
  reimportCandidateSeeds: ReimportCandidateSeed[];
}

export interface CatalogBundleMap {
  core: CoreCatalogBundlePayload;
  themes: ThematicCatalogBundlePayload;
  auxiliary: AuxiliaryCatalogBundlePayload;
}

export interface CatalogStoreDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  onCoreCatalogLoaded?: (payload: CoreCatalogBundlePayload) => void;
  onThematicCatalogLoaded?: (payload: ThematicCatalogBundlePayload) => void;
  onAuxiliaryCatalogLoaded?: (payload: AuxiliaryCatalogBundlePayload) => void;
}

interface CachedBundleEntry<T> {
  payload: T;
  jsonBuffer: Buffer;
  gzBuffer: Buffer;
  etag: string;
  loadedAt: number;
}

const CATALOG_S3_KEYS: Record<CatalogBundleKind, string> = {
  core: "catalog-data/core-catalog.json.gz",
  themes: "catalog-data/thematic-backgrounds.json.gz",
  auxiliary: "catalog-data/auxiliary-catalog.json.gz",
};

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;

const bundleCache = new Map<CatalogBundleKind, CachedBundleEntry<unknown>>();
const publicBundleCache = new Map<
  "core" | "themes",
  { sourceEtag: string; entry: CachedBundleEntry<unknown> }
>();
const signedAdminBundleCache = new Map<
  "core" | "themes",
  { sourceEtag: string; createdAt: number; entry: CachedBundleEntry<unknown> }
>();
const SIGNED_ADMIN_CACHE_TTL_MS = 30 * 60 * 1000;
const inFlightLoads = new Map<
  CatalogBundleKind,
  Promise<CachedBundleEntry<unknown>>
>();
const bundleWriteLock = createKeyedAsyncWriteLock<CatalogBundleKind>();

export function withCatalogBundleWriteLock<T>(
  kind: CatalogBundleKind,
  fn: () => Promise<T>,
): Promise<T> {
  return bundleWriteLock.withLock(kind, fn);
}

function computeEtag(gzBuffer: Buffer): string {
  return `"${crypto.createHash("sha1").update(gzBuffer).digest("hex").slice(0, 20)}"`;
}

function buildCachedEntry<T>(
  payload: T,
  precompressed?: Buffer,
): CachedBundleEntry<T> {
  const jsonBuffer = Buffer.from(JSON.stringify(payload), "utf8");
  const gzBuffer =
    precompressed ?? zlib.gzipSync(jsonBuffer, { level: 9 });
  return {
    payload,
    jsonBuffer,
    gzBuffer,
    etag: computeEtag(gzBuffer),
    loadedAt: Date.now(),
  };
}


function isGzipBuffer(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

export async function loadCatalogBundleFromS3<K extends CatalogBundleKind>(
  kind: K,
  deps: CatalogStoreDeps,
  forceRefresh = false,
): Promise<CachedBundleEntry<CatalogBundleMap[K]>> {
  const existing = bundleCache.get(kind) as
    | CachedBundleEntry<CatalogBundleMap[K]>
    | undefined;
  if (
    !forceRefresh &&
    existing &&
    Date.now() - existing.loadedAt < CATALOG_CACHE_TTL_MS
  ) {
    return existing;
  }

  if (!forceRefresh) {
    const pending = inFlightLoads.get(kind) as
      | Promise<CachedBundleEntry<CatalogBundleMap[K]>>
      | undefined;
    if (pending) return pending;
  }

  const task = (async () => {
    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) {
      if (existing) return existing;
      throw new Error("S3 is not configured for catalog storage.");
    }

    const key = CATALOG_S3_KEYS[kind];
    const response = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (!response.Body) {
      throw new Error(`Empty response body for S3 key ${key}`);
    }

    const rawBuf = await readS3BodyBuffer(response.Body);
    const wasGzip = isGzipBuffer(rawBuf);
    const jsonBuf = wasGzip ? zlib.gunzipSync(rawBuf) : rawBuf;
    const parsed = JSON.parse(jsonBuf.toString("utf8")) as CatalogBundleMap[K];
    const entry = buildCachedEntry(parsed, wasGzip ? rawBuf : undefined);
    bundleCache.set(kind, entry);
    if (kind === "core" || kind === "themes") {
      publicBundleCache.delete(kind);
      signedAdminBundleCache.delete(kind);
    }
    if (kind === "core") {
      publicBundleCache.delete("themes");
      signedAdminBundleCache.delete("themes");
      invalidateAdaptationNovelIdsCache();
      deps.onCoreCatalogLoaded?.(parsed as CoreCatalogBundlePayload);
    } else if (kind === "themes") {
      deps.onThematicCatalogLoaded?.(parsed as ThematicCatalogBundlePayload);
    } else if (kind === "auxiliary") {
      deps.onAuxiliaryCatalogLoaded?.(parsed as AuxiliaryCatalogBundlePayload);
    }
    return entry;
  })();

  inFlightLoads.set(kind, task as Promise<CachedBundleEntry<unknown>>);
  try {
    return await task;
  } finally {
    inFlightLoads.delete(kind);
  }
}

export async function writeCatalogBundleToS3<K extends CatalogBundleKind>(
  kind: K,
  payload: CatalogBundleMap[K],
  deps: CatalogStoreDeps,
): Promise<CachedBundleEntry<CatalogBundleMap[K]>> {
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!client || !bucket) {
    throw new Error("S3 is not configured for catalog storage.");
  }

  const entry = buildCachedEntry(payload);
  const key = CATALOG_S3_KEYS[kind];
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: entry.gzBuffer,
      ContentType: "application/json; charset=utf-8",
      ContentEncoding: "gzip",
      CacheControl: "public, max-age=300, stale-while-revalidate=86400",
    }),
  );

  bundleCache.set(kind, entry);
  if (kind === "core" || kind === "themes") {
    publicBundleCache.delete(kind);
    signedAdminBundleCache.delete(kind);
  }
  if (kind === "core") {
    publicBundleCache.delete("themes");
    signedAdminBundleCache.delete("themes");
    invalidateAdaptationNovelIdsCache();
    deps.onCoreCatalogLoaded?.(payload as CoreCatalogBundlePayload);
  } else if (kind === "themes") {
    deps.onThematicCatalogLoaded?.(payload as ThematicCatalogBundlePayload);
  } else if (kind === "auxiliary") {
    deps.onAuxiliaryCatalogLoaded?.(payload as AuxiliaryCatalogBundlePayload);
  }
  return entry;
}

export function isValidSafeCoverUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function getServerCatalogNovelById(
  novelId: string,
  deps: CatalogStoreDeps,
): Promise<NovelMetadata | undefined> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) return undefined;
  const entry = await loadCatalogBundleFromS3("core", deps);
  return entry.payload.novelsMetadata.find((n) => n.id === novelId);
}

export async function updateNovelCoverInS3Catalog(
  novelId: string,
  coverUrl: string,
  deps: CatalogStoreDeps,
): Promise<{ updated: boolean; novel?: NovelMetadata }> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) {
    throw new Error("Invalid novelId.");
  }
  if (!isValidSafeCoverUrl(coverUrl)) {
    throw new Error("Invalid coverUrl.");
  }

  return withCatalogBundleWriteLock("core", async () => {
    const entry = await loadCatalogBundleFromS3("core", deps, true);
    const novels = entry.payload.novelsMetadata.map((item) => ({ ...item }));
    const target = novels.find((item) => item.id === novelId);
    if (!target) {
      return { updated: false };
    }

    target.coverImage = coverUrl.trim();
    const nextPayload: CoreCatalogBundlePayload = {
      ...entry.payload,
      version: new Date().toISOString(),
      novelsMetadata: novels,
    };
    await writeCatalogBundleToS3("core", nextPayload, deps);
    return { updated: true, novel: target };
  });
}

export async function updateMultipleNovelCoversInS3Catalog(
  updates: Record<string, string>,
  deps: CatalogStoreDeps,
): Promise<{ updatedCount: number; updatedIds: string[] }> {
  const validEntries = Object.entries(updates).filter(
    ([novelId, coverUrl]) =>
      SAFE_NOVEL_ID_RE.test(novelId) && isValidSafeCoverUrl(coverUrl),
  );
  if (validEntries.length === 0) {
    return { updatedCount: 0, updatedIds: [] };
  }

  return withCatalogBundleWriteLock("core", async () => {
    const entry = await loadCatalogBundleFromS3("core", deps, true);
    const updateMap = new Map(
      validEntries.map(([id, url]) => [id, url.trim()]),
    );
    const updatedIds: string[] = [];
    const novels = entry.payload.novelsMetadata.map((item) => {
      const nextUrl = updateMap.get(item.id);
      if (!nextUrl) return { ...item };
      updatedIds.push(item.id);
      return { ...item, coverImage: nextUrl };
    });

    if (updatedIds.length === 0) {
      return { updatedCount: 0, updatedIds: [] };
    }

    const nextPayload: CoreCatalogBundlePayload = {
      ...entry.payload,
      version: new Date().toISOString(),
      novelsMetadata: novels,
    };
    await writeCatalogBundleToS3("core", nextPayload, deps);
    return { updatedCount: updatedIds.length, updatedIds };
  });
}

const SAFE_THEME_KEY_RE = /^[a-zA-Z0-9_-]{1,120}$/;

export async function updateThematicBackgroundsInS3Catalog(
  novelId: string,
  themeData: Record<string, string>,
  deps: CatalogStoreDeps,
): Promise<{ updated: boolean; keyCount: number }> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) {
    throw new Error("Invalid novelId.");
  }
  if (!themeData || typeof themeData !== "object" || Array.isArray(themeData)) {
    throw new Error("Invalid themeData.");
  }

  const sanitizedTheme: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeData)) {
    if (!SAFE_THEME_KEY_RE.test(key)) continue;
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed === "" || isValidSafeCoverUrl(trimmed)) {
      sanitizedTheme[key] = trimmed;
    }
  }

  return withCatalogBundleWriteLock("themes", async () => {
    const entry = await loadCatalogBundleFromS3("themes", deps, true);
    const nextThemes: Record<string, Record<string, string>> = {
      ...entry.payload.novelThemes,
      [novelId]: {
        ...(entry.payload.novelThemes[novelId] || {}),
        ...sanitizedTheme,
      },
    };
    const nextPayload: ThematicCatalogBundlePayload = {
      ...entry.payload,
      version: new Date().toISOString(),
      novelThemes: nextThemes,
    };
    await writeCatalogBundleToS3("themes", nextPayload, deps);
    return { updated: true, keyCount: Object.keys(sanitizedTheme).length };
  });
}

export function invalidateServerCatalogCache(kind?: CatalogBundleKind): void {
  if (kind) {
    bundleCache.delete(kind);
    if (kind === "core" || kind === "themes") {
      publicBundleCache.delete(kind);
      signedAdminBundleCache.delete(kind);
    }
    if (kind === "core") {
      publicBundleCache.delete("themes");
      signedAdminBundleCache.delete("themes");
      invalidateAdaptationNovelIdsCache();
    }
  } else {
    bundleCache.clear();
    publicBundleCache.clear();
    signedAdminBundleCache.clear();
    invalidateAdaptationNovelIdsCache();
  }
}

let serverHydrationPromise: Promise<void> | null = null;

export function ensureServerCatalogHydrated(
  deps: CatalogStoreDeps,
): Promise<void> {
  if (bundleCache.has("core") && bundleCache.has("auxiliary")) {
    return Promise.resolve();
  }
  if (!serverHydrationPromise) {
    serverHydrationPromise = initServerCatalogStore(deps).finally(() => {
      serverHydrationPromise = null;
    });
  }
  return serverHydrationPromise;
}

export async function initServerCatalogStore(
  deps: CatalogStoreDeps,
): Promise<void> {
  const [coreRes, auxRes] = await Promise.allSettled([
    loadCatalogBundleFromS3("core", deps),
    loadCatalogBundleFromS3("auxiliary", deps),
  ]);

  if (coreRes.status === "fulfilled") {
    const core = coreRes.value;
    console.log(
      `[CatalogStore] Hydrated server core catalog from S3 (${core.payload.novelsMetadata.length} novels, ${(core.gzBuffer.length / 1024).toFixed(1)} KB gz)`,
    );
  } else {
    console.warn("[CatalogStore] Initial S3 core catalog load deferred:", coreRes.reason);
  }

  if (auxRes.status === "fulfilled") {
    const aux = auxRes.value;
    console.log(
      `[CatalogStore] Hydrated server auxiliary catalog from S3 (${aux.payload.reimportCandidateSeeds.length} reimport seeds, ${(aux.gzBuffer.length / 1024).toFixed(1)} KB gz)`,
    );
  } else {
    console.warn("[CatalogStore] Initial S3 auxiliary catalog load deferred:", auxRes.reason);
  }
}

function sendCachedBundleResponse<K extends CatalogBundleKind>(
  req: Request,
  res: Response,
  entry: CachedBundleEntry<CatalogBundleMap[K]>,
  force: boolean,
  isPrivate = false,
): Response {
  res.removeHeader("Pragma");
  res.removeHeader("Expires");
  res.removeHeader("Surrogate-Control");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    force
      ? "no-store"
      : isPrivate
        ? "private, max-age=0, must-revalidate"
        : "public, max-age=0, must-revalidate",
  );
  res.setHeader(
    "Vary",
    isPrivate ? "Accept-Encoding, Authorization" : "Accept-Encoding",
  );
  res.setHeader("ETag", entry.etag);

  if (!force && req.headers["if-none-match"] === entry.etag) {
    return res.status(304).end();
  }

  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (acceptEncoding.includes("gzip")) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Content-Length", String(entry.gzBuffer.length));
    return res.status(200).send(entry.gzBuffer);
  }

  res.setHeader("Content-Length", String(entry.jsonBuffer.length));
  return res.status(200).send(entry.jsonBuffer);
}

export function registerStaticCatalogRoutes(
  app: Express,
  deps: CatalogStoreDeps,
): void {
  const kinds: CatalogBundleKind[] = ["core", "themes", "auxiliary"];

  for (const kind of kinds) {
    app.get(`/api/catalog/${kind}`, async (req: Request, res: Response) => {
      try {
        const force = req.query.refresh === "1";
        const isAdmin = canAccessAdaptations(req);
        const entry = await loadCatalogBundleFromS3(kind, deps, force);

        if (kind === "core") {
          const coreEntry = entry as CachedBundleEntry<CoreCatalogBundlePayload>;
          if (isAdmin) {
            const cachedSigned = signedAdminBundleCache.get("core");
            if (
              !force &&
              cachedSigned &&
              cachedSigned.sourceEtag === coreEntry.etag &&
              Date.now() - cachedSigned.createdAt < SIGNED_ADMIN_CACHE_TTL_MS
            ) {
              return sendCachedBundleResponse(
                req,
                res,
                cachedSigned.entry as CachedBundleEntry<CoreCatalogBundlePayload>,
                force,
                true,
              );
            }
            const signedPayload = signAdaptationUrlsInCoreCatalog(coreEntry.payload);
            const signedEntry = buildCachedEntry(signedPayload);
            signedAdminBundleCache.set("core", {
              sourceEtag: coreEntry.etag,
              createdAt: Date.now(),
              entry: signedEntry,
            });
            return sendCachedBundleResponse(req, res, signedEntry, force, true);
          }

          const cachedPub = publicBundleCache.get("core");
          if (!force && cachedPub && cachedPub.sourceEtag === coreEntry.etag) {
            return sendCachedBundleResponse(
              req,
              res,
              cachedPub.entry as CachedBundleEntry<CoreCatalogBundlePayload>,
              force,
              true,
            );
          }
          const { payload: publicPayload } = filterCoreCatalogForPublic(coreEntry.payload);
          const publicEntry = buildCachedEntry(publicPayload);
          publicBundleCache.set("core", {
            sourceEtag: coreEntry.etag,
            entry: publicEntry,
          });
          return sendCachedBundleResponse(req, res, publicEntry, force, true);
        }

        if (kind === "themes") {
          const themesEntry = entry as CachedBundleEntry<ThematicCatalogBundlePayload>;
          const coreEntry = await loadCatalogBundleFromS3("core", deps, false).catch(
            () => null,
          );
          const adaptationIds = coreEntry
            ? filterCoreCatalogForPublic(coreEntry.payload).adaptationIds
            : new Set<string>();
          const combinedEtag = `${themesEntry.etag}|${coreEntry?.etag || "none"}`;

          if (isAdmin) {
            const cachedSigned = signedAdminBundleCache.get("themes");
            if (
              !force &&
              cachedSigned &&
              cachedSigned.sourceEtag === combinedEtag &&
              Date.now() - cachedSigned.createdAt < SIGNED_ADMIN_CACHE_TTL_MS
            ) {
              return sendCachedBundleResponse(
                req,
                res,
                cachedSigned.entry as CachedBundleEntry<ThematicCatalogBundlePayload>,
                force,
                true,
              );
            }
            const signedPayload = signAdaptationUrlsInThematicCatalog(
              themesEntry.payload,
              adaptationIds,
            );
            const signedEntry = buildCachedEntry(signedPayload);
            signedAdminBundleCache.set("themes", {
              sourceEtag: combinedEtag,
              createdAt: Date.now(),
              entry: signedEntry,
            });
            return sendCachedBundleResponse(req, res, signedEntry, force, true);
          }

          const cachedPub = publicBundleCache.get("themes");
          if (!force && cachedPub && cachedPub.sourceEtag === combinedEtag) {
            return sendCachedBundleResponse(
              req,
              res,
              cachedPub.entry as CachedBundleEntry<ThematicCatalogBundlePayload>,
              force,
              true,
            );
          }
          const publicPayload = filterThematicCatalogForPublic(
            themesEntry.payload,
            adaptationIds,
          );
          const publicEntry = buildCachedEntry(publicPayload);
          publicBundleCache.set("themes", {
            sourceEtag: combinedEtag,
            entry: publicEntry,
          });
          return sendCachedBundleResponse(req, res, publicEntry, force, true);
        }

        return sendCachedBundleResponse(req, res, entry, force, false);
      } catch (err: any) {
        console.error(`[CatalogStore] Failed to serve /api/catalog/${kind}:`, err);
        return res.status(500).json({
          success: false,
          error: `Failed to load ${kind} catalog.`,
        });
      }
    });
  }

  app.post(
    "/api/admin/catalog/refresh",
    requireAdminMiddleware,
    async (_req: Request, res: Response) => {
      try {
        invalidateServerCatalogCache();
        const [core, themes, auxiliary] = await Promise.all([
          loadCatalogBundleFromS3("core", deps, true),
          loadCatalogBundleFromS3("themes", deps, true),
          loadCatalogBundleFromS3("auxiliary", deps, true),
        ]);
        return res.json({
          success: true,
          counts: {
            novelsMetadata: core.payload.novelsMetadata.length,
            novelThemes: Object.keys(themes.payload.novelThemes).length,
            greatestBooksLists: auxiliary.payload.greatestBooksLists.length,
          },
        });
      } catch (err: any) {
        console.error("[CatalogStore] Admin catalog refresh failed:", err);
        return res.status(500).json({
          success: false,
          error: "Failed to refresh catalog from storage.",
        });
      }
    },
  );
}
