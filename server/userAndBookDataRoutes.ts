import fs from "fs";
import path from "path";
import zlib from "zlib";
import type express from "express";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import {
  attachAuthUserMiddleware,
  requireAdminMiddleware,
} from "./authAndQuota.ts";
import { blockIfUnauthorizedAdaptation } from "./adaptationAccess.ts";
import { isSqlConfigured } from "../src/db/index.ts";
import { upsertImportedNovelInNeon } from "../src/db/importStore.ts";
import {
  bulkMigrateUserFirestoreDataToNeon,
  bulkUpsertLegacyUsersInNeon,
  bulkUpsertReadingProgressInNeon,
  deleteAllReadingHistoryInNeon,
  deleteAllReadingProgressInNeon,
  deleteAllReadingSessionsInNeon,
  deleteBookChatInNeon,
  deleteBookmarkInNeon,
  deleteHighlightInNeon,
  deleteReadingHistoryDayInNeon,
  deleteReadingHistoryEntriesInNeon,
  deleteReadingProgressInNeon,
  deleteReadingSessionInNeon,
  deleteReadingSessionsBatchInNeon,
  deleteVocabularyInNeon,
  getAllAnnotationsFromNeon,
  getReadingProgressFromNeon,
  getReadingStatsFromNeon,
  isUserS3ProgressMigratedInNeon,
  listBookChatsFromNeon,
  listBookmarksFromNeon,
  listHighlightsFromNeon,
  listReadingHistoryEntriesFromNeon,
  listReadingProgressFromNeon,
  listReadingSessionsFromNeon,
  listRegisteredUsersFromNeon,
  listVocabularyFromNeon,
  markUserS3ProgressMigratedInNeon,
  purgeAllNeonUserData,
  saveReadingStatsInNeon,
  upsertBookChatInNeon,
  upsertBookmarkInNeon,
  upsertHighlightInNeon,
  upsertReadingHistoryEntriesInNeon,
  upsertReadingProgressInNeon,
  upsertReadingSessionInNeon,
  upsertUserProfileInNeon,
  upsertVocabularyInNeon,
} from "../src/db/userStore.ts";

export interface UserAndBookDataDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  invalidateS3NovelDataCache: (prefix?: string) => void;
}

export interface StoredPromptConfigDocument {
  novelId: string;
  stylePrompt?: string;
  updatedAt: string;
  scenes: Record<
    string,
    {
      sceneId: string;
      promptOverride: string;
      updatedAt: string;
    }
  >;
}

const SAFE_NOVEL_ID_RE = /^[a-z0-9_-]{1,128}$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9:._-]{1,160}$/;
const SAFE_SCENE_ID_RE = /^[a-zA-Z0-9:._-]{1,160}$/;
const SAFE_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_UID_RE = /^[A-Za-z0-9:_-]{4,128}$/;

const PROMPT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_PROMPT_CACHE_ENTRIES = 300;
const promptConfigCache = new Map<
  string,
  { doc: StoredPromptConfigDocument | null; cachedAt: number }
>();

function setPromptCache(novelId: string, doc: StoredPromptConfigDocument | null): void {
  if (promptConfigCache.has(novelId)) {
    promptConfigCache.delete(novelId);
  }
  promptConfigCache.set(novelId, { doc, cachedAt: Date.now() });
  while (promptConfigCache.size > MAX_PROMPT_CACHE_ENTRIES) {
    const oldest = promptConfigCache.keys().next().value;
    if (oldest) promptConfigCache.delete(oldest);
    else break;
  }
}

async function readStreamToString(body: unknown): Promise<string> {
  if (!body) return "";
  if (typeof body === "string") return body;
  if (Buffer.isBuffer(body)) return body.toString("utf8");
  if (body instanceof Uint8Array) return Buffer.from(body).toString("utf8");
  if (
    typeof (body as { transformToString?: () => Promise<string> })
      .transformToString === "function"
  ) {
    return (body as { transformToString: () => Promise<string> }).transformToString();
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function resolveConfinedLocalS3Path(key: string): string | null {
  const baseDir = path.resolve(process.cwd(), "s3_local");
  const normalizedParts = key
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (normalizedParts.some((part) => part === "." || part === ".." || part.includes("\\"))) {
    return null;
  }
  const resolved = path.resolve(baseDir, ...normalizedParts);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

async function readJsonFromS3OrLocal<T>(
  deps: UserAndBookDataDeps,
  s3Key: string,
): Promise<T | null> {
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (client && bucket) {
    try {
      const res = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: s3Key }),
      );
      const raw = await readStreamToString(res.Body);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    } catch (err: any) {
      const code = String(err?.name || err?.Code || "");
      const statusCode = Number(err?.$metadata?.httpStatusCode || 0);
      if (code !== "NoSuchKey" && code !== "NotFound" && statusCode !== 404) {
        console.warn(`[S3JsonStore] Read warning for ${s3Key}:`, err?.message || err);
      }
    }
  }

  const localPath = resolveConfinedLocalS3Path(s3Key);
  if (localPath && fs.existsSync(localPath)) {
    try {
      return JSON.parse(fs.readFileSync(localPath, "utf8")) as T;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeJsonToS3OrLocal(
  deps: UserAndBookDataDeps,
  s3Key: string,
  payload: unknown,
  cacheControl = "no-store",
): Promise<void> {
  const body = JSON.stringify(payload);
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (client && bucket) {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        Body: body,
        ContentType: "application/json; charset=utf-8",
        CacheControl: cacheControl,
      }),
    );
    return;
  }

  const localPath = resolveConfinedLocalS3Path(s3Key);
  if (!localPath) {
    throw new Error("Invalid local storage key");
  }
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, body, "utf8");
}

async function writeGzippedJsonToS3OrLocal(
  deps: UserAndBookDataDeps,
  s3Key: string,
  payload: unknown,
): Promise<void> {
  const gzBody = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), {
    level: 6,
  });
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (client && bucket) {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        Body: gzBody,
        ContentType: "application/json; charset=utf-8",
        ContentEncoding: "gzip",
        CacheControl: "public, max-age=86400, stale-while-revalidate=604800",
      }),
    );
    return;
  }

  const localPath = resolveConfinedLocalS3Path(s3Key);
  if (!localPath) {
    throw new Error("Invalid local storage key");
  }
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, gzBody);
}

async function deleteKeyFromS3OrLocal(
  deps: UserAndBookDataDeps,
  s3Key: string,
): Promise<void> {
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (client && bucket) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: s3Key }));
    } catch {
      // Ignore missing keys
    }
  }
  const localPath = resolveConfinedLocalS3Path(s3Key);
  if (localPath && fs.existsSync(localPath)) {
    try {
      fs.unlinkSync(localPath);
    } catch {
      // Ignore unlink errors
    }
  }
}

async function purgeUserS3Files(
  deps: UserAndBookDataDeps,
  uid: string,
): Promise<number> {
  if (!SAFE_UID_RE.test(uid)) return 0;
  let deleted = 0;

  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (client && bucket) {
    try {
      const prefix = `users/${uid}/`;
      let continuationToken: string | undefined;
      do {
        const listed = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          }),
        );
        const keys = (listed.Contents || [])
          .map((item) => item.Key)
          .filter((key): key is string => Boolean(key && key.startsWith(prefix)));
        if (keys.length > 0) {
          await client.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
            }),
          );
          deleted += keys.length;
        }
        continuationToken = listed.IsTruncated
          ? listed.NextContinuationToken
          : undefined;
      } while (continuationToken);
    } catch (err: any) {
      console.warn("[AccountPurge] S3 user prefix delete warning:", err?.message || err);
    }
  }

  const localUserDir = resolveConfinedLocalS3Path(`users/${uid}`);
  if (localUserDir && fs.existsSync(localUserDir)) {
    try {
      fs.rmSync(localUserDir, { recursive: true, force: true });
      deleted += 1;
    } catch {
      // Ignore local cleanup warning
    }
  }

  return deleted;
}

const inFlightS3ProgressMigrations = new Map<string, Promise<number>>();

function parseLegacyProgressKeyParts(
  prefix: string,
  key: string,
): { novelId: string; version: string } | null {
  if (!key.startsWith(prefix) || !key.endsWith(".json")) return null;
  const stem = key.slice(prefix.length, -".json".length);
  if (!stem || stem.includes("/")) return null;
  let novelId = stem;
  let version = "";
  if (stem.endsWith("_unabridged")) {
    novelId = stem.slice(0, -"_unabridged".length);
    version = "unabridged";
  } else if (stem.endsWith("_abridged")) {
    novelId = stem.slice(0, -"_abridged".length);
    version = "abridged";
  }
  if (!SAFE_NOVEL_ID_RE.test(novelId)) return null;
  return { novelId, version };
}

async function migrateLegacyS3ProgressToNeonOnce(
  deps: UserAndBookDataDeps,
  uid: string,
): Promise<number> {
  if (!SAFE_UID_RE.test(uid)) return 0;
  if (await isUserS3ProgressMigratedInNeon(uid)) return 0;

  const existing = inFlightS3ProgressMigrations.get(uid);
  if (existing) return existing;

  const run = (async () => {
    const prefix = `users/${uid}/progress/`;
    const discoveredKeys = new Set<string>();
    let s3ListSucceeded = true;

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (client && bucket) {
      try {
        let continuationToken: string | undefined;
        do {
          const listed = await client.send(
            new ListObjectsV2Command({
              Bucket: bucket,
              Prefix: prefix,
              ContinuationToken: continuationToken,
            }),
          );
          for (const item of listed.Contents || []) {
            if (typeof item.Key === "string" && item.Key.endsWith(".json")) {
              discoveredKeys.add(item.Key);
            }
          }
          continuationToken = listed.IsTruncated
            ? listed.NextContinuationToken
            : undefined;
        } while (continuationToken);
      } catch (err: any) {
        s3ListSucceeded = false;
        console.warn(
          `[UserProgressMigration] Failed to list S3 progress for ${uid}:`,
          err?.message || err,
        );
      }
    }

    const localDir = resolveConfinedLocalS3Path(`users/${uid}/progress`);
    if (localDir && fs.existsSync(localDir)) {
      try {
        for (const entry of fs.readdirSync(localDir)) {
          if (entry.endsWith(".json")) {
            discoveredKeys.add(`${prefix}${entry}`);
          }
        }
      } catch {
        // Ignore local dir read warnings
      }
    }

    const keysArray = Array.from(discoveredKeys);
    const itemsToImport: Array<{
      novelId: string;
      version: string;
      progress: Record<string, unknown>;
    }> = [];

    const CONCURRENCY = 12;
    for (let i = 0; i < keysArray.length; i += CONCURRENCY) {
      const batch = keysArray.slice(i, i + CONCURRENCY);
      const settled = await Promise.all(
        batch.map(async (key) => {
          const parsedKey = parseLegacyProgressKeyParts(prefix, key);
          if (!parsedKey) return null;
          const doc = await readJsonFromS3OrLocal<Record<string, unknown>>(deps, key);
          if (
            !doc ||
            typeof doc !== "object" ||
            !doc.sceneProgress ||
            typeof doc.sceneProgress !== "object" ||
            Object.keys(doc.sceneProgress as Record<string, unknown>).length === 0
          ) {
            return null;
          }
          return {
            novelId: parsedKey.novelId,
            version: parsedKey.version,
            progress: doc,
          };
        }),
      );
      for (const item of settled) {
        if (item) itemsToImport.push(item);
      }
    }

    let migratedCount = 0;
    if (itemsToImport.length > 0) {
      migratedCount = await bulkUpsertReadingProgressInNeon(uid, itemsToImport, true);
    }

    if (s3ListSucceeded) {
      await markUserS3ProgressMigratedInNeon(uid);
    }

    return migratedCount;
  })();

  inFlightS3ProgressMigrations.set(uid, run);
  try {
    return await run;
  } finally {
    if (inFlightS3ProgressMigrations.get(uid) === run) {
      inFlightS3ProgressMigrations.delete(uid);
    }
  }
}

function sanitizeOverrideMap(
  raw: unknown,
): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const result: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 250) break;
    if (
      typeof value === "string" &&
      value.length > 0 &&
      value.length < 2000 &&
      !value.startsWith("data:")
    ) {
      result[key.slice(0, 128)] = value;
      count += 1;
    }
  }
  return count > 0 ? result : undefined;
}

function sanitizeNovelSettingsPayload(
  uid: string,
  novelId: string,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const voiceOverrides = sanitizeOverrideMap(raw.voiceOverrides);
  const voiceIdOverrides = sanitizeOverrideMap(raw.voiceIdOverrides);
  const cleaned: Record<string, unknown> = {
    novelId,
    uid,
    readingSpeed: Number.isFinite(Number(raw.readingSpeed))
      ? Number(raw.readingSpeed)
      : 1,
    isAudioEnabled: Boolean(raw.isAudioEnabled),
    isAutoAdvance: Boolean(raw.isAutoAdvance),
    autoAdvanceDelay: Number.isFinite(Number(raw.autoAdvanceDelay))
      ? Number(raw.autoAdvanceDelay)
      : 1500,
    voiceOverrides: voiceOverrides || {},
    ...(voiceIdOverrides ? { voiceIdOverrides } : {}),
    updatedAt:
      typeof raw.updatedAt === "string" && raw.updatedAt.trim()
        ? raw.updatedAt.trim()
        : new Date().toISOString(),
  };

  if (typeof raw.isImmersiveReaderEnabled === "boolean") {
    cleaned.isImmersiveReaderEnabled = raw.isImmersiveReaderEnabled;
  }
  if (typeof raw.variableNarrationPacing === "boolean") {
    cleaned.variableNarrationPacing = raw.variableNarrationPacing;
  }
  if (raw.typography === "serif" || raw.typography === "sans") {
    cleaned.typography = raw.typography;
  }
  if (typeof raw.isDarkMode === "boolean") {
    cleaned.isDarkMode = raw.isDarkMode;
  }
  if (raw.themePreference === "dark" || raw.themePreference === "light") {
    cleaned.themePreference = raw.themePreference;
  }
  if (typeof raw.soundscape === "string") {
    cleaned.soundscape = raw.soundscape.slice(0, 120);
  }
  if (typeof raw.soundscapeVolume === "number" && Number.isFinite(raw.soundscapeVolume)) {
    cleaned.soundscapeVolume = Math.max(0, Math.min(1, raw.soundscapeVolume));
  }
  return cleaned;
}

function requireSignedIn(
  req: express.Request,
  res: express.Response,
): { uid: string; email: string; isAdmin: boolean } | null {
  if (!req.authUser || !SAFE_UID_RE.test(req.authUser.uid)) {
    res.status(401).json({
      error: "AUTHENTICATION_REQUIRED",
      message: "Sign in to access your synced account data.",
    });
    return null;
  }
  return {
    uid: req.authUser.uid,
    email: req.authUser.email || "",
    isAdmin: Boolean(req.authUser.isAdmin),
  };
}

function requireNeonAvailable(res: express.Response): boolean {
  if (!isSqlConfigured()) {
    res.status(503).json({
      error: "NEON_NOT_CONFIGURED",
      message: "Database is not configured on this server.",
    });
    return false;
  }
  return true;
}

export function registerUserAndBookDataRoutes(
  app: express.Express,
  deps: UserAndBookDataDeps,
): void {
  // ==========================================================================
  // A. BOOK JSON IN S3 (Prompt Configs, Legacy Book Upload, Voice Config Cleanup)
  // ==========================================================================

  app.get("/api/books/:novelId/prompt-config", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_NOVEL_ID" });
    }

    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      { getS3Client: deps.getS3Client, getS3Bucket: deps.getS3Bucket },
    );
    if (blocked) return;

    const cacheHeader = isAdaptation
      ? "private, no-store"
      : "public, max-age=60, stale-while-revalidate=300";

    const forceRefresh = req.query.refresh === "1";
    const cached = !forceRefresh ? promptConfigCache.get(novelId) : undefined;
    if (cached && Date.now() - cached.cachedAt < PROMPT_CACHE_TTL_MS) {
      res.setHeader("Cache-Control", cacheHeader);
      if (isAdaptation) res.setHeader("Vary", "Authorization");
      return res.status(200).json({ exists: Boolean(cached.doc), config: cached.doc });
    }

    try {
      const s3Key = `novel-data/${novelId}/prompt-config.json`;
      const doc = await readJsonFromS3OrLocal<StoredPromptConfigDocument>(deps, s3Key);
      setPromptCache(novelId, doc);
      res.setHeader("Cache-Control", cacheHeader);
      if (isAdaptation) res.setHeader("Vary", "Authorization");
      return res.status(200).json({ exists: Boolean(doc), config: doc });
    } catch (err: any) {
      console.error(`[BookPromptConfig] GET error for ${novelId}:`, err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LOAD_PROMPT_CONFIG" });
    }
  });

  app.put(
    "/api/books/:novelId/prompt-config",
    requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const nowIso = new Date().toISOString();
      const s3Key = `novel-data/${novelId}/prompt-config.json`;

      try {
        const existing =
          (await readJsonFromS3OrLocal<StoredPromptConfigDocument>(deps, s3Key)) || {
            novelId,
            updatedAt: nowIso,
            scenes: {},
          };

        const nextDoc: StoredPromptConfigDocument = {
          novelId,
          stylePrompt: existing.stylePrompt,
          updatedAt: nowIso,
          scenes: { ...(existing.scenes || {}) },
        };

        if (typeof body.stylePrompt === "string") {
          nextDoc.stylePrompt = body.stylePrompt.slice(0, 8000);
        }

        if (typeof body.sceneId === "string" && typeof body.promptOverride === "string") {
          const sceneId = body.sceneId.trim();
          if (!SAFE_SCENE_ID_RE.test(sceneId)) {
            return res.status(400).json({ error: "INVALID_SCENE_ID" });
          }
          nextDoc.scenes[sceneId] = {
            sceneId,
            promptOverride: body.promptOverride.slice(0, 8000),
            updatedAt: nowIso,
          };
        }

        await writeJsonToS3OrLocal(
          deps,
          s3Key,
          nextDoc,
          "public, max-age=60, stale-while-revalidate=300",
        );
        setPromptCache(novelId, nextDoc);
        return res.status(200).json({ ok: true, config: nextDoc });
      } catch (err: any) {
        console.error(`[BookPromptConfig] PUT error for ${novelId}:`, err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_PROMPT_CONFIG" });
      }
    },
  );

  app.post(
    "/api/books/:novelId/import-json",
    requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const metadata = body.metadata;
      const characters = body.characters;
      const chapters = body.chapters;
      if (
        !metadata ||
        typeof metadata !== "object" ||
        !characters ||
        typeof characters !== "object" ||
        !Array.isArray(chapters) ||
        chapters.length === 0
      ) {
        return res.status(400).json({
          error: "INVALID_NOVEL_PAYLOAD",
          message: "metadata, characters, and non-empty chapters are required.",
        });
      }

      try {
        await Promise.all([
          writeGzippedJsonToS3OrLocal(
            deps,
            `novel-data/${novelId}/characters.json.gz`,
            characters,
          ),
          writeGzippedJsonToS3OrLocal(
            deps,
            `novel-data/${novelId}/unabridged.json.gz`,
            chapters,
          ),
        ]);
        deps.invalidateS3NovelDataCache(`novel-data/${novelId}/`);

        const nowIso = new Date().toISOString();
        if (isSqlConfigured()) {
          await upsertImportedNovelInNeon({
            id: novelId,
            metadata: {
              ...metadata,
              id: novelId,
              title: String(metadata.title || novelId),
              author: String(metadata.author || "Unknown Author"),
              year: String(metadata.year || ""),
              description: String(metadata.description || ""),
              coverImage: String(metadata.coverImage || ""),
              accentColor: String(metadata.accentColor || "#5c4d3c"),
              available: metadata.available !== false,
            },
            storageMode: "s3",
            characterCount: Object.keys(characters).length,
            chapterCount: chapters.length,
            importedByUid: req.authUser?.uid,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        return res.status(200).json({ ok: true, novelId, storageMode: "s3" });
      } catch (err: any) {
        console.error(`[BookJsonImport] Failed for ${novelId}:`, err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_BOOK_JSON_TO_S3" });
      }
    },
  );

  app.delete(
    "/api/books/:novelId/voice-config",
    requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      try {
        await Promise.all([
          deleteKeyFromS3OrLocal(deps, `novel-data/${novelId}/voice-config.json`),
          deleteKeyFromS3OrLocal(deps, `novels/${novelId}/voice-config.json`),
        ]);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.warn(`[BookVoiceConfig] Cleanup warning for ${novelId}:`, err?.message || err);
        return res.status(200).json({ ok: true });
      }
    },
  );

  app.post(
    "/api/admin/migrate-books-to-s3",
    requireAdminMiddleware,
    async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const promptConfigs = Array.isArray(body.promptConfigs) ? body.promptConfigs : [];
      const legacyBooks = Array.isArray(body.legacyBooks) ? body.legacyBooks : [];

      let migratedPromptConfigs = 0;
      let migratedBooks = 0;

      try {
        for (const cfg of promptConfigs) {
          if (!cfg || typeof cfg !== "object") continue;
          const novelId = String(cfg.novelId || "").trim();
          if (!SAFE_NOVEL_ID_RE.test(novelId)) continue;
          const s3Key = `novel-data/${novelId}/prompt-config.json`;
          const existing = await readJsonFromS3OrLocal<StoredPromptConfigDocument>(
            deps,
            s3Key,
          );
          const nowIso = new Date().toISOString();
          const mergedScenes: StoredPromptConfigDocument["scenes"] = {
            ...(cfg.scenes && typeof cfg.scenes === "object" ? cfg.scenes : {}),
            ...(existing?.scenes || {}),
          };
          const merged: StoredPromptConfigDocument = {
            novelId,
            stylePrompt:
              existing?.stylePrompt ??
              (typeof cfg.stylePrompt === "string" ? cfg.stylePrompt.slice(0, 8000) : undefined),
            updatedAt: existing?.updatedAt || cfg.updatedAt || nowIso,
            scenes: mergedScenes,
          };
          await writeJsonToS3OrLocal(
            deps,
            s3Key,
            merged,
            "public, max-age=60, stale-while-revalidate=300",
          );
          setPromptCache(novelId, merged);
          migratedPromptConfigs += 1;
        }

        for (const book of legacyBooks) {
          if (!book || typeof book !== "object") continue;
          const novelId = String(book.id || book.metadata?.id || "").trim();
          if (!SAFE_NOVEL_ID_RE.test(novelId)) continue;
          if (
            !book.characters ||
            typeof book.characters !== "object" ||
            !Array.isArray(book.chapters) ||
            book.chapters.length === 0
          ) {
            continue;
          }
          await Promise.all([
            writeGzippedJsonToS3OrLocal(
              deps,
              `novel-data/${novelId}/characters.json.gz`,
              book.characters,
            ),
            writeGzippedJsonToS3OrLocal(
              deps,
              `novel-data/${novelId}/unabridged.json.gz`,
              book.chapters,
            ),
          ]);
          deps.invalidateS3NovelDataCache(`novel-data/${novelId}/`);
          if (isSqlConfigured() && book.metadata && typeof book.metadata === "object") {
            const nowIso = new Date().toISOString();
            await upsertImportedNovelInNeon({
              id: novelId,
              metadata: {
                ...book.metadata,
                id: novelId,
                title: String(book.metadata.title || novelId),
                author: String(book.metadata.author || "Unknown Author"),
                year: String(book.metadata.year || ""),
                description: String(book.metadata.description || ""),
                coverImage: String(book.metadata.coverImage || ""),
                accentColor: String(book.metadata.accentColor || "#5c4d3c"),
                available: book.metadata.available !== false,
              },
              storageMode: "s3",
              characterCount: Object.keys(book.characters).length,
              chapterCount: book.chapters.length,
              createdAt: typeof book.createdAt === "string" ? book.createdAt : nowIso,
              updatedAt: typeof book.updatedAt === "string" ? book.updatedAt : nowIso,
            });
          }
          migratedBooks += 1;
        }

        return res.status(200).json({
          ok: true,
          migratedPromptConfigs,
          migratedBooks,
        });
      } catch (err: any) {
        console.error("[AdminMigrateBooksToS3] Failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_MIGRATE_BOOKS_TO_S3" });
      }
    },
  );

  // ==========================================================================
  // B. USER SETTINGS IN S3 (users/${uid}/settings/global.json & novels/*.json)
  // ==========================================================================

  app.get(
    "/api/user/settings/global",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      try {
        const settings = await readJsonFromS3OrLocal<Record<string, unknown>>(
          deps,
          `users/${user.uid}/settings/global.json`,
        );
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ settings: settings || null });
      } catch (err: any) {
        console.error("[UserSettings] GET global failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_GLOBAL_SETTINGS" });
      }
    },
  );

  app.put(
    "/api/user/settings/global",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      const incoming =
        req.body && typeof req.body === "object" && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null;
      if (!incoming) {
        return res.status(400).json({ error: "INVALID_SETTINGS_PAYLOAD" });
      }

      const s3Key = `users/${user.uid}/settings/global.json`;
      try {
        const existing =
          (await readJsonFromS3OrLocal<Record<string, unknown>>(deps, s3Key)) || {};
        const merged: Record<string, unknown> = {
          ...existing,
          ...incoming,
          updatedAt: new Date().toISOString(),
        };
        await writeJsonToS3OrLocal(deps, s3Key, merged, "no-store");
        return res.status(200).json({ ok: true, settings: merged });
      } catch (err: any) {
        console.error("[UserSettings] PUT global failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_GLOBAL_SETTINGS" });
      }
    },
  );

  app.get(
    "/api/user/settings/novel/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      try {
        const settings = await readJsonFromS3OrLocal<Record<string, unknown>>(
          deps,
          `users/${user.uid}/settings/novels/${novelId}.json`,
        );
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ settings: settings || null });
      } catch (err: any) {
        console.error(`[UserSettings] GET novel ${novelId} failed:`, err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_NOVEL_SETTINGS" });
      }
    },
  );

  app.put(
    "/api/user/settings/novel/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      const incoming =
        req.body && typeof req.body === "object" && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null;
      if (!incoming) {
        return res.status(400).json({ error: "INVALID_SETTINGS_PAYLOAD" });
      }

      const s3Key = `users/${user.uid}/settings/novels/${novelId}.json`;
      try {
        const cleaned = sanitizeNovelSettingsPayload(user.uid, novelId, incoming);
        await writeJsonToS3OrLocal(deps, s3Key, cleaned, "no-store");
        return res.status(200).json({ ok: true, settings: cleaned });
      } catch (err: any) {
        console.error(`[UserSettings] PUT novel ${novelId} failed:`, err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_NOVEL_SETTINGS" });
      }
    },
  );

  // ==========================================================================
  // C. USER PROFILE & ADMIN USER DIRECTORY (NEON)
  // ==========================================================================

  app.post("/api/user/profile", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email = user.email || String(body.email || "").trim().slice(0, 320);
    if (!email) {
      return res.status(400).json({ error: "MISSING_EMAIL" });
    }

    try {
      const result = await upsertUserProfileInNeon({
        uid: user.uid,
        email,
        displayName:
          typeof body.displayName === "string" ? body.displayName : undefined,
        photoURL: typeof body.photoURL === "string" ? body.photoURL : undefined,
        isAdmin: user.isAdmin,
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({
        ok: true,
        user: result.user,
        firestoreMigrated: result.firestoreMigrated,
      });
    } catch (err: any) {
      console.error("[UserProfile] Upsert failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_UPSERT_PROFILE" });
    }
  });

  app.get("/api/admin/users", requireAdminMiddleware, async (_req, res) => {
    if (!requireNeonAvailable(res)) return;
    try {
      const users = await listRegisteredUsersFromNeon();
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ users });
    } catch (err: any) {
      console.error("[AdminUsers] List failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LIST_USERS" });
    }
  });

  app.post(
    "/api/admin/migrate-users-from-firestore",
    requireAdminMiddleware,
    async (req, res) => {
      if (!requireNeonAvailable(res)) return;
      const legacyUsers = Array.isArray(req.body?.users) ? req.body.users : [];
      try {
        const migratedCount = await bulkUpsertLegacyUsersInNeon(legacyUsers);
        return res.status(200).json({ ok: true, migratedCount });
      } catch (err: any) {
        console.error("[AdminUsers] Migrate failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_MIGRATE_USERS" });
      }
    },
  );

  // ==========================================================================
  // D. BOOKMARKS, HIGHLIGHTS & BOOK CHATS (NORMALIZED NEON)
  // ==========================================================================

  app.get(
    "/api/user/annotations",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const data = await getAllAnnotationsFromNeon(user.uid);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json(data);
      } catch (err: any) {
        console.error("[UserAnnotations] GET all failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_ANNOTATIONS" });
      }
    },
  );

  app.get("/api/user/bookmarks", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    const novelId =
      typeof req.query.novelId === "string" && req.query.novelId.trim()
        ? req.query.novelId.trim()
        : undefined;
    if (novelId && !SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_NOVEL_ID" });
    }
    try {
      const bookmarks = await listBookmarksFromNeon(user.uid, novelId);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ bookmarks });
    } catch (err: any) {
      console.error("[UserBookmarks] GET failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LIST_BOOKMARKS" });
    }
  });

  app.put(
    "/api/user/bookmarks/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const novelId = String(body.novelId || "").trim();
      if (!SAFE_ID_RE.test(id) || !SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_BOOKMARK_ID" });
      }
      try {
        await upsertBookmarkInNeon(user.uid, { ...body, id, novelId });
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserBookmarks] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_BOOKMARK" });
      }
    },
  );

  app.delete(
    "/api/user/bookmarks/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      if (!SAFE_ID_RE.test(id)) {
        return res.status(400).json({ error: "INVALID_BOOKMARK_ID" });
      }
      try {
        await deleteBookmarkInNeon(user.uid, id);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserBookmarks] DELETE failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_BOOKMARK" });
      }
    },
  );

  app.get("/api/user/highlights", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    const novelId =
      typeof req.query.novelId === "string" && req.query.novelId.trim()
        ? req.query.novelId.trim()
        : undefined;
    if (novelId && !SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_NOVEL_ID" });
    }
    try {
      const highlights = await listHighlightsFromNeon(user.uid, novelId);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ highlights });
    } catch (err: any) {
      console.error("[UserHighlights] GET failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LIST_HIGHLIGHTS" });
    }
  });

  app.put(
    "/api/user/highlights/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const novelId = String(body.novelId || "").trim();
      if (!SAFE_ID_RE.test(id) || !SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_HIGHLIGHT_ID" });
      }
      try {
        await upsertHighlightInNeon(user.uid, { ...body, id, novelId });
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserHighlights] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_HIGHLIGHT" });
      }
    },
  );

  app.delete(
    "/api/user/highlights/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      if (!SAFE_ID_RE.test(id)) {
        return res.status(400).json({ error: "INVALID_HIGHLIGHT_ID" });
      }
      try {
        await deleteHighlightInNeon(user.uid, id);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserHighlights] DELETE failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_HIGHLIGHT" });
      }
    },
  );

  app.get("/api/user/chats", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    const novelId =
      typeof req.query.novelId === "string" && req.query.novelId.trim()
        ? req.query.novelId.trim()
        : undefined;
    if (novelId && !SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_NOVEL_ID" });
    }
    try {
      const chats = await listBookChatsFromNeon(user.uid, novelId);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ chats });
    } catch (err: any) {
      console.error("[UserChats] GET failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LIST_CHATS" });
    }
  });

  app.put("/api/user/chats/:id", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    const id = String(req.params.id || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const novelId = String(body.novelId || "").trim();
    if (!SAFE_ID_RE.test(id) || !SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({ error: "INVALID_CHAT_ID" });
    }
    try {
      await upsertBookChatInNeon(user.uid, { ...body, id, novelId });
      return res.status(200).json({ ok: true });
    } catch (err: any) {
      console.error("[UserChats] PUT failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_SAVE_CHAT" });
    }
  });

  app.delete(
    "/api/user/chats/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      if (!SAFE_ID_RE.test(id)) {
        return res.status(400).json({ error: "INVALID_CHAT_ID" });
      }
      try {
        await deleteBookChatInNeon(user.uid, id);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserChats] DELETE failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_CHAT" });
      }
    },
  );

  // ==========================================================================
  // E. VOCABULARY (NORMALIZED NEON)
  // ==========================================================================

  app.get(
    "/api/user/vocabulary/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      const rawLanguage =
        typeof req.query.language === "string" ? req.query.language.trim().toLowerCase() : "";
      const safeLanguage = /^[a-z]{2,4}$/.test(rawLanguage) ? rawLanguage : undefined;
      try {
        const entries = await listVocabularyFromNeon(user.uid, novelId, safeLanguage);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ entries });
      } catch (err: any) {
        console.error("[UserVocab] GET failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LIST_VOCABULARY" });
      }
    },
  );

  app.put(
    "/api/user/vocabulary/:novelId/:wordId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      const wordId = String(req.params.wordId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId) || !SAFE_ID_RE.test(wordId)) {
        return res.status(400).json({ error: "INVALID_VOCAB_KEY" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      try {
        await upsertVocabularyInNeon(user.uid, novelId, wordId, body);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserVocab] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_VOCABULARY" });
      }
    },
  );

  app.delete(
    "/api/user/vocabulary/:novelId/:wordId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      const wordId = String(req.params.wordId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId) || !SAFE_ID_RE.test(wordId)) {
        return res.status(400).json({ error: "INVALID_VOCAB_KEY" });
      }
      try {
        await deleteVocabularyInNeon(user.uid, novelId, wordId);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserVocab] DELETE failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_VOCABULARY" });
      }
    },
  );

  // ==========================================================================
  // F. READING GOALS & DAILY ACTIVITY (NORMALIZED NEON)
  // ==========================================================================

  app.get(
    "/api/user/reading-stats",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const stats = await getReadingStatsFromNeon(user.uid);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ stats });
      } catch (err: any) {
        console.error("[UserReadingStats] GET failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_READING_STATS" });
      }
    },
  );

  app.put(
    "/api/user/reading-stats",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const body = req.body && typeof req.body === "object" ? req.body : null;
      if (!body) {
        return res.status(400).json({ error: "INVALID_STATS_PAYLOAD" });
      }
      try {
        await saveReadingStatsInNeon(user.uid, body);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserReadingStats] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_READING_STATS" });
      }
    },
  );

  // ==========================================================================
  // G. READING SESSIONS (NORMALIZED NEON)
  // ==========================================================================

  app.get(
    "/api/user/reading-sessions",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const sessions = await listReadingSessionsFromNeon(user.uid);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ sessions });
      } catch (err: any) {
        console.error("[UserReadingSessions] GET failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LIST_READING_SESSIONS" });
      }
    },
  );

  app.put(
    "/api/user/reading-sessions/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const novelId = String(body.novelId || "").trim();
      if (!SAFE_ID_RE.test(id) || !SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_SESSION_ID" });
      }
      try {
        await upsertReadingSessionInNeon(user.uid, { ...body, id, novelId });
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserReadingSessions] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_READING_SESSION" });
      }
    },
  );

  app.delete(
    "/api/user/reading-sessions/:id",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const id = String(req.params.id || "").trim();
      if (!SAFE_ID_RE.test(id)) {
        return res.status(400).json({ error: "INVALID_SESSION_ID" });
      }
      try {
        await deleteReadingSessionInNeon(user.uid, id);
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserReadingSessions] DELETE failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_READING_SESSION" });
      }
    },
  );

  app.post(
    "/api/user/reading-sessions/batch-delete",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = rawIds
        .filter((v: unknown): v is string => typeof v === "string" && SAFE_ID_RE.test(v.trim()))
        .map((v: string) => v.trim())
        .slice(0, 1000);
      try {
        const deletedCount = await deleteReadingSessionsBatchInNeon(user.uid, ids);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err: any) {
        console.error("[UserReadingSessions] Batch delete failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_READING_SESSIONS" });
      }
    },
  );

  app.delete(
    "/api/user/reading-sessions",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const deletedCount = await deleteAllReadingSessionsInNeon(user.uid);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err: any) {
        console.error("[UserReadingSessions] Clear all failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_CLEAR_READING_SESSIONS" });
      }
    },
  );

  // ==========================================================================
  // H. READING HISTORY ENTRIES (NORMALIZED 1-ROW-PER-ENTRY IN NEON)
  // ==========================================================================

  app.get(
    "/api/user/reading-history",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const entries = await listReadingHistoryEntriesFromNeon(user.uid);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ entries });
      } catch (err: any) {
        console.error("[UserReadingHistory] GET failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_READING_HISTORY" });
      }
    },
  );

  app.post(
    "/api/user/reading-history/entries",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const entries = Array.isArray(req.body?.entries)
        ? req.body.entries.slice(0, 500)
        : [];
      if (entries.length === 0) {
        return res.status(200).json({ ok: true, savedCount: 0 });
      }
      try {
        const savedCount = await upsertReadingHistoryEntriesInNeon(user.uid, entries);
        return res.status(200).json({ ok: true, savedCount });
      } catch (err: any) {
        console.error("[UserReadingHistory] Upsert entries failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_READING_HISTORY" });
      }
    },
  );

  app.post(
    "/api/user/reading-history/delete-entries",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = rawIds
        .filter((v: unknown): v is string => typeof v === "string" && SAFE_ID_RE.test(v.trim()))
        .map((v: string) => v.trim())
        .slice(0, 2000);
      try {
        const deletedCount = await deleteReadingHistoryEntriesInNeon(user.uid, ids);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err: any) {
        console.error("[UserReadingHistory] Delete entries failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_READING_HISTORY" });
      }
    },
  );

  app.delete(
    "/api/user/reading-history/day/:dateKey",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const dateKey = String(req.params.dateKey || "").trim();
      if (!SAFE_DATE_KEY_RE.test(dateKey)) {
        return res.status(400).json({ error: "INVALID_DATE_KEY" });
      }
      try {
        const deletedCount = await deleteReadingHistoryDayInNeon(user.uid, dateKey);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err: any) {
        console.error("[UserReadingHistory] Delete day failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_READING_HISTORY_DAY" });
      }
    },
  );

  app.delete(
    "/api/user/reading-history",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      try {
        const deletedCount = await deleteAllReadingHistoryInNeon(user.uid);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err: any) {
        console.error("[UserReadingHistory] Clear all failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_CLEAR_READING_HISTORY" });
      }
    },
  );

  app.get(
    "/api/admin/users/:uid/reading-history",
    requireAdminMiddleware,
    async (req, res) => {
      if (!requireNeonAvailable(res)) return;
      const targetUid = String(req.params.uid || "").trim();
      if (!SAFE_UID_RE.test(targetUid)) {
        return res.status(400).json({ error: "INVALID_UID" });
      }
      try {
        const entries = await listReadingHistoryEntriesFromNeon(targetUid);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ entries });
      } catch (err: any) {
        console.error("[AdminReadingHistory] GET failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_USER_READING_HISTORY" });
      }
    },
  );

  // ==========================================================================
  // H2. USER READING PROGRESS (NORMALIZED NEON + ONE-TIME S3 BACKFILL)
  // ==========================================================================

  app.get("/api/user/progress", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    try {
      const migratedFromS3 = await migrateLegacyS3ProgressToNeonOnce(deps, user.uid);
      const items = await listReadingProgressFromNeon(user.uid);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ items, migratedFromS3 });
    } catch (err: any) {
      console.error("[UserProgress] List failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_LOAD_PROGRESS" });
    }
  });

  app.get(
    "/api/user/progress/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      const rawVersion = typeof req.query.version === "string" ? req.query.version.trim() : "";
      const version =
        rawVersion === "abridged" || rawVersion === "unabridged" ? rawVersion : "";
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      try {
        let progress = await getReadingProgressFromNeon(user.uid, novelId, version);
        if (!progress && !(await isUserS3ProgressMigratedInNeon(user.uid))) {
          const legacyKey = `users/${user.uid}/progress/${novelId}${version ? `_${version}` : ""}.json`;
          const legacyDoc = await readJsonFromS3OrLocal<Record<string, unknown>>(
            deps,
            legacyKey,
          );
          if (
            legacyDoc &&
            typeof legacyDoc === "object" &&
            legacyDoc.sceneProgress &&
            typeof legacyDoc.sceneProgress === "object" &&
            Object.keys(legacyDoc.sceneProgress as Record<string, unknown>).length > 0
          ) {
            progress = await upsertReadingProgressInNeon(
              user.uid,
              novelId,
              version,
              legacyDoc,
              true,
            );
          }
        }
        res.setHeader("Cache-Control", "no-store");
        if (!progress) {
          return res.status(404).json({ error: "PROGRESS_NOT_FOUND", progress: null });
        }
        return res.status(200).json({ progress });
      } catch (err: any) {
        console.error("[UserProgress] GET single failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_LOAD_PROGRESS" });
      }
    },
  );

  app.put(
    "/api/user/progress/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawVersion =
        typeof body.version === "string"
          ? body.version.trim()
          : typeof req.query.version === "string"
            ? req.query.version.trim()
            : "";
      const version =
        rawVersion === "abridged" || rawVersion === "unabridged" ? rawVersion : "";

      const sceneProgress =
        body.sceneProgress && typeof body.sceneProgress === "object"
          ? (body.sceneProgress as Record<string, unknown>)
          : {};

      try {
        if (Object.keys(sceneProgress).length === 0) {
          await deleteReadingProgressInNeon(user.uid, novelId, version);
          if (!(await isUserS3ProgressMigratedInNeon(user.uid))) {
            const legacyKey = `users/${user.uid}/progress/${novelId}${version ? `_${version}` : ""}.json`;
            await deleteKeyFromS3OrLocal(deps, legacyKey);
          }
          return res.status(200).json({ ok: true, deleted: true });
        }

        const saved = await upsertReadingProgressInNeon(
          user.uid,
          novelId,
          version,
          body,
          false,
        );
        return res.status(200).json({ ok: true, progress: saved });
      } catch (err: any) {
        console.error("[UserProgress] PUT failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_SAVE_PROGRESS" });
      }
    },
  );

  app.delete(
    "/api/user/progress/:novelId",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;
      const novelId = String(req.params.novelId || "").trim();
      const rawVersion = typeof req.query.version === "string" ? req.query.version.trim() : "";
      const version =
        rawVersion === "abridged" || rawVersion === "unabridged" ? rawVersion : "";
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ error: "INVALID_NOVEL_ID" });
      }
      try {
        await deleteReadingProgressInNeon(user.uid, novelId, version);
        if (!(await isUserS3ProgressMigratedInNeon(user.uid))) {
          const legacyKey = `users/${user.uid}/progress/${novelId}${version ? `_${version}` : ""}.json`;
          await deleteKeyFromS3OrLocal(deps, legacyKey);
        }
        return res.status(200).json({ ok: true });
      } catch (err: any) {
        console.error("[UserProgress] DELETE single failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_DELETE_PROGRESS" });
      }
    },
  );

  app.delete("/api/user/progress", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;
    try {
      const deletedCount = await deleteAllReadingProgressInNeon(user.uid);
      await markUserS3ProgressMigratedInNeon(user.uid);
      return res.status(200).json({ ok: true, deletedCount });
    } catch (err: any) {
      console.error("[UserProgress] Clear all failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_CLEAR_PROGRESS" });
    }
  });

  // ==========================================================================
  // H3. UNIFIED BATCH SYNC (PROGRESS + SESSIONS + HISTORY FOR FAST / KEEPALIVE FLUSH)
  // ==========================================================================

  app.post("/api/user/sync-batch", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    if (!requireNeonAvailable(res)) return;

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawProgress = Array.isArray(body.progress) ? body.progress.slice(0, 40) : [];
    const rawSessions = Array.isArray(body.sessions) ? body.sessions.slice(0, 60) : [];
    const rawHistory = Array.isArray(body.historyEntries)
      ? body.historyEntries.slice(0, 250)
      : [];

    const savedProgressKeys: string[] = [];
    const savedSessionIds: string[] = [];
    const savedHistoryIds: string[] = [];
    let hadError = false;

    const progressTask = (async () => {
      if (rawProgress.length === 0) return;
      let s3MigratedChecked: boolean | null = null;
      for (const rawItem of rawProgress) {
        if (!rawItem || typeof rawItem !== "object") continue;
        const item = rawItem as Record<string, unknown>;
        const novelId = String(item.novelId || "").trim();
        if (!SAFE_NOVEL_ID_RE.test(novelId)) continue;
        const rawVersion = typeof item.version === "string" ? item.version.trim() : "";
        const version =
          rawVersion === "abridged" || rawVersion === "unabridged" ? rawVersion : "";
        const progressKey = `${novelId}::${version}`;
        const sceneProgress =
          item.sceneProgress && typeof item.sceneProgress === "object"
            ? (item.sceneProgress as Record<string, unknown>)
            : {};
        const shouldDelete =
          item.deleted === true || Object.keys(sceneProgress).length === 0;

        try {
          if (shouldDelete) {
            await deleteReadingProgressInNeon(user.uid, novelId, version);
            if (s3MigratedChecked === null) {
              s3MigratedChecked = await isUserS3ProgressMigratedInNeon(user.uid);
            }
            if (!s3MigratedChecked) {
              const legacyKey = `users/${user.uid}/progress/${novelId}${version ? `_${version}` : ""}.json`;
              await deleteKeyFromS3OrLocal(deps, legacyKey);
            }
          } else {
            const onlyIfNewer = item.overwrite !== true;
            await upsertReadingProgressInNeon(
              user.uid,
              novelId,
              version,
              {
                version,
                sceneProgress,
                ...(item.lastPosition && typeof item.lastPosition === "object"
                  ? { lastPosition: item.lastPosition }
                  : {}),
                ...(typeof item.updatedAt === "string" ? { updatedAt: item.updatedAt } : {}),
                ...(item.summary && typeof item.summary === "object"
                  ? { summary: item.summary }
                  : {}),
              },
              onlyIfNewer,
            );
          }
          savedProgressKeys.push(progressKey);
        } catch (err: any) {
          hadError = true;
          console.error(
            `[UserSyncBatch] Progress upsert failed (${progressKey}):`,
            err?.message || err,
          );
        }
      }
    })();

    const sessionsTask = (async () => {
      if (rawSessions.length === 0) return;
      for (const rawSession of rawSessions) {
        if (!rawSession || typeof rawSession !== "object") continue;
        const session = rawSession as Record<string, unknown>;
        const id = String(session.id || "").trim();
        const novelId = String(session.novelId || "").trim();
        if (!SAFE_ID_RE.test(id) || !SAFE_NOVEL_ID_RE.test(novelId)) continue;
        try {
          await upsertReadingSessionInNeon(user.uid, { ...session, id, novelId });
          savedSessionIds.push(id);
        } catch (err: any) {
          hadError = true;
          console.error(
            `[UserSyncBatch] Session upsert failed (${id}):`,
            err?.message || err,
          );
        }
      }
    })();

    const historyTask = (async () => {
      if (rawHistory.length === 0) return;
      const validEntries: Record<string, unknown>[] = [];
      const candidateIds: string[] = [];
      for (const rawEntry of rawHistory) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const entry = rawEntry as Record<string, unknown>;
        const id = String(entry.id || "").trim();
        if (!SAFE_ID_RE.test(id)) continue;
        validEntries.push(entry);
        candidateIds.push(id);
      }
      if (validEntries.length === 0) return;
      try {
        await upsertReadingHistoryEntriesInNeon(user.uid, validEntries);
        savedHistoryIds.push(...candidateIds);
      } catch (err: any) {
        hadError = true;
        console.error("[UserSyncBatch] History upsert failed:", err?.message || err);
      }
    })();

    await Promise.all([progressTask, sessionsTask, historyTask]);

    res.setHeader("Cache-Control", "no-store");
    if (hadError) {
      return res.status(500).json({
        ok: false,
        error: "SYNC_BATCH_PARTIAL_FAILURE",
        savedProgressKeys,
        savedSessionIds,
        savedHistoryIds,
      });
    }
    return res.status(200).json({
      ok: true,
      savedProgressKeys,
      savedSessionIds,
      savedHistoryIds,
    });
  });

  // ==========================================================================
  // I. ONE-TIME USER MIGRATION (FIRESTORE -> S3 SETTINGS + NORMALIZED NEON)
  // ==========================================================================

  app.post(
    "/api/user/migrate-from-firestore",
    attachAuthUserMiddleware,
    async (req, res) => {
      const user = requireSignedIn(req, res);
      if (!user) return;
      if (!requireNeonAvailable(res)) return;

      const body = req.body && typeof req.body === "object" ? req.body : {};
      let migratedGlobalSettings = 0;
      let migratedNovelSettings = 0;

      try {
        // 1. Migrate settings to S3 without clobbering newer S3 settings
        if (body.globalSettings && typeof body.globalSettings === "object") {
          const globalKey = `users/${user.uid}/settings/global.json`;
          const existingGlobal = await readJsonFromS3OrLocal<Record<string, unknown>>(
            deps,
            globalKey,
          );
          const mergedGlobal = {
            ...(body.globalSettings as Record<string, unknown>),
            ...(existingGlobal || {}),
          };
          await writeJsonToS3OrLocal(deps, globalKey, mergedGlobal, "no-store");
          migratedGlobalSettings = 1;
        }

        if (body.novelSettings && typeof body.novelSettings === "object") {
          for (const [novelId, rawSettings] of Object.entries(
            body.novelSettings as Record<string, unknown>,
          )) {
            if (
              !SAFE_NOVEL_ID_RE.test(novelId) ||
              !rawSettings ||
              typeof rawSettings !== "object"
            ) {
              continue;
            }
            const novelKey = `users/${user.uid}/settings/novels/${novelId}.json`;
            const existingNovel = await readJsonFromS3OrLocal<Record<string, unknown>>(
              deps,
              novelKey,
            );
            if (!existingNovel) {
              const cleaned = sanitizeNovelSettingsPayload(
                user.uid,
                novelId,
                rawSettings as Record<string, unknown>,
              );
              await writeJsonToS3OrLocal(deps, novelKey, cleaned, "no-store");
              migratedNovelSettings += 1;
            }
          }
        }

        // 2. Migrate all structured user data into normalized Neon tables
        const neonResult = await bulkMigrateUserFirestoreDataToNeon(
          user.uid,
          user.email,
          {
            profile: body.profile || null,
            bookmarks: Array.isArray(body.bookmarks) ? body.bookmarks : [],
            highlights: Array.isArray(body.highlights) ? body.highlights : [],
            chats: Array.isArray(body.chats) ? body.chats : [],
            vocabulary: Array.isArray(body.vocabulary) ? body.vocabulary : [],
            readingStats: body.readingStats || null,
            readingSessions: Array.isArray(body.readingSessions)
              ? body.readingSessions
              : [],
            readingHistoryEntries: Array.isArray(body.readingHistoryEntries)
              ? body.readingHistoryEntries
              : [],
          },
        );

        return res.status(200).json({
          ok: true,
          migratedCounts: {
            ...neonResult.migratedCounts,
            globalSettings: migratedGlobalSettings,
            novelSettings: migratedNovelSettings,
          },
        });
      } catch (err: any) {
        console.error("[UserMigration] Failed:", err?.message || err);
        return res.status(500).json({ error: "FAILED_TO_MIGRATE_USER_DATA" });
      }
    },
  );

  // ==========================================================================
  // J. FULL ACCOUNT DATA PURGE (S3 + ALL NORMALIZED NEON TABLES)
  // ==========================================================================

  app.delete("/api/user/account", attachAuthUserMiddleware, async (req, res) => {
    const user = requireSignedIn(req, res);
    if (!user) return;
    try {
      const [s3ObjectsDeleted, sqlRecordsDeleted] = await Promise.all([
        purgeUserS3Files(deps, user.uid),
        purgeAllNeonUserData(user.uid),
      ]);
      return res.status(200).json({
        ok: true,
        s3ObjectsDeleted,
        sqlRecordsDeleted,
      });
    } catch (err: any) {
      console.error("[UserAccountPurge] Failed:", err?.message || err);
      return res.status(500).json({ error: "FAILED_TO_PURGE_USER_DATA" });
    }
  });
}
