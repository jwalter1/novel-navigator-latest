import fs from "fs";
import path from "path";
import sharp from "sharp";
import type { Express, RequestHandler } from "express";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import {
  updateThematicBackgroundsInS3Catalog,
  type ThematicCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  archiveLiveAssetVersion,
  createArchiveStorageBackend,
  deleteArchivedAssetVersion,
  isArchivedOrInternalAssetKey,
  listAssetVersions,
  restoreArchivedAssetVersion,
  stripEmbeddedImagesFromJson,
} from "./stageImageArchive.ts";
import {
  canAccessAdaptations,
  extractNovelIdFromS3Key,
  getAdaptationNovelIdsSet,
  isAdminOnlyMetadataS3Key,
} from "./adaptationAccess.ts";

export interface S3CoverCacheEntry {
  buffer: Buffer;
  contentType: string;
  etag: string;
  expiresAt: number;
}

export interface S3StorageRoutesDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  requireAdminMiddleware: RequestHandler;
  invalidateNovelAssetsBundleCache: (novelIdOrKey?: string) => void;
  invalidateS3CoverCache: (key: string) => void;
  getS3ObjectCacheControl: (keyStr: string, hasVersionParam: boolean) => string;
  isValidS3Key: (key: string) => boolean;
  isCacheableS3CoverKey: (key: string) => boolean;
  getCachedS3Cover: (key: string) => S3CoverCacheEntry | null;
  setCachedS3Cover: (key: string, buffer: Buffer, contentType: string) => S3CoverCacheEntry;
  withS3GetSlot: <T>(operation: () => Promise<T>) => Promise<T>;
  sendS3WithRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  isTransientS3NetworkError: (error: any) => boolean;
  hydrateThematicBackgroundsTable: (payload: ThematicCatalogBundlePayload) => void;
}

async function convertImageBufferToOptimizedJpeg(
  rawBuffer: Buffer,
  keyStr: string,
): Promise<Buffer> {
  const isSprite = keyStr.toLowerCase().includes("/sprites/");
  const maxWidth = isSprite ? 600 : 1440;
  const maxHeight = isSprite ? 800 : 900;
  try {
    return await sharp(rawBuffer)
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#141210" })
      .jpeg({
        quality: 82,
        progressive: true,
        chromaSubsampling: "4:2:0",
      })
      .toBuffer();
  } catch (convErr) {
    console.warn(`[S3 Upload] Sharp JPEG optimize fallback for ${keyStr}:`, convErr);
    return rawBuffer;
  }
}

/**
 * Registers S3 asset proxy, upload/optimization, reindex, deletion, copy,
 * local background save, and thematic background catalog routes.
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware`,
 * `guardS3AccessMiddleware`, and the local S3 emulator middleware.
 */
export function registerS3StorageRoutes(
  app: Express,
  deps: S3StorageRoutesDeps,
): void {
  const {
    getS3Client,
    getS3Bucket,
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
  } = deps;

  // API route to save generated images to local backgrounds directory
  app.post("/api/save-image", (req, res) => {
    const { category, base64Data } = req.body || {};
    if (typeof category !== "string" || !category.trim() || typeof base64Data !== "string" || !base64Data) {
      return res.status(400).json({ error: "Missing category or base64Data" });
    }

    const safeCategory = category.trim();
    if (
      safeCategory.includes("/") ||
      safeCategory.includes("\\") ||
      safeCategory.includes("..") ||
      safeCategory.includes("\0")
    ) {
      return res.status(400).json({ error: "Invalid category" });
    }

    try {
      const buffer = Buffer.from(base64Data, "base64");
      const dir = path.resolve(process.cwd(), "static-media/images/backgrounds");
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const filePath = path.resolve(dir, `${safeCategory}.jpg`);
      if (!filePath.startsWith(dir + path.sep)) {
        return res.status(400).json({ error: "Invalid category path" });
      }
      fs.writeFileSync(filePath, buffer);
      console.log(`Saved image: ${filePath}`);
      res.json({ success: true, path: `/images/backgrounds/${safeCategory}.jpg` });
    } catch (error) {
      console.error("Error saving image:", error);
      res.status(400).json({ error: "Failed to save image" });
    }
  });

  // S3 JSON Upload Route
  app.post("/api/s3/upload-json", async (req, res) => {
    const { key, contentType } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key parameter" });

    const client = getS3Client();
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const payloadToStore = String(key).toLowerCase().endsWith(".json")
        ? stripEmbeddedImagesFromJson(req.body)
        : req.body;
      const buffer = Buffer.from(JSON.stringify(payloadToStore), "utf-8");

      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key as string,
        Body: buffer,
        ContentType: (contentType as string) || "application/json",
        CacheControl: "no-cache",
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

  const archiveBackend = createArchiveStorageBackend({
    getS3Client,
    getS3Bucket,
  });

  // S3 Upload Route (normalizes all uploaded images to optimized progressive JPEG
  // and automatically archives any existing live stage image into /_archive/ before overwriting)
  app.post("/api/s3/upload", async (req, res) => {
    const {
      key: rawKey,
      base64Data,
      contentType,
      skipAutoArchive,
      archiveReason,
    } = req.body;
    const client = getS3Client();
    const bucket = getS3Bucket();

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

      // Automatically archive the existing live image BEFORE overwriting so no stage version is ever lost
      let archivedVersion = undefined;
      if (isImageUpload && !skipAutoArchive) {
        try {
          const archiveRes = await archiveLiveAssetVersion(archiveBackend, {
            liveKey: key,
            reason: typeof archiveReason === "string" && archiveReason.trim()
              ? archiveReason.trim()
              : "overwrite",
            incomingBuffer: buffer,
          });
          if (archiveRes.archived && archiveRes.version) {
            archivedVersion = archiveRes.version;
          }
        } catch (archiveErr) {
          console.warn(`[S3 Upload] Pre-overwrite archival warning for ${key}:`, archiveErr);
        }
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
      res.json({
        success: true,
        url: proxyUrl,
        key,
        ...(archivedVersion ? { archivedVersion } : {}),
      });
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
      const bucket = getS3Bucket();

      if (!client || !bucket) {
        return res.status(400).json({ error: "S3 service not configured", prefix });
      }

      let allItems: any[] = [];
      let isTruncated = true;
      let continuationToken: string | undefined = undefined;

      while (isTruncated) {
        const commandParams: any = {
          Bucket: bucket,
          Prefix: (prefix as string) || "",
          ContinuationToken: continuationToken,
        };
        const command = new ListObjectsV2Command(commandParams);
        const response = await client.send(command);
        const items =
          response.Contents?.map((item) => ({
            key: item.Key,
            url: `/api/s3/get?key=${encodeURIComponent(item.Key || "")}`,
            lastModified: item.LastModified ? item.LastModified.toISOString() : null,
            size: item.Size ?? 0,
          })) || [];

        allItems = allItems.concat(items);
        isTruncated = response.IsTruncated || false;
        continuationToken = response.NextContinuationToken;
      }

      if (!canAccessAdaptations(req)) {
        const adaptationIds = await getAdaptationNovelIdsSet({
          getS3Client,
          getS3Bucket,
        });
        allItems = allItems.filter((item) => {
          const itemKey = String(item?.key || "");
          if (isAdminOnlyMetadataS3Key(itemKey)) return false;
          const novelId = extractNovelIdFromS3Key(itemKey);
          return !(novelId && adaptationIds.has(novelId));
        });
      }

      res.setHeader("Content-Type", "application/json");
      res.setHeader("Vary", "Authorization");
      res.json({ success: true, items: allItems });
    } catch (error: any) {
      console.error("S3 List failed:", error);
      res.status(400).json({
        error: "S3 list failed",
        message: error.message,
        code: error.code || error.name,
      });
    }
  });

  // S3 Check Route (for specific files)
  app.get("/api/s3/exists", async (req, res) => {
    const { key } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const client = getS3Client();
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new HeadObjectCommand({
        Bucket: bucket,
        Key: key as string,
      });
      await client.send(command);
      const proxyUrl = `/api/s3/get?key=${encodeURIComponent(key as string)}`;
      res.json({ exists: true, url: proxyUrl });
    } catch {
      res.json({ exists: false });
    }
  });

  // Ad-block safe POST route for getting objects
  app.post("/api/s3/get-object-post", async (req, res) => {
    const { key } = req.body;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const client = getS3Client();
    const bucket = getS3Bucket();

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
        res.setHeader("Content-Type", response.ContentType);
      }
      if (String(key).replace(/^\/+/, "").startsWith("users/")) {
        res.setHeader("Cache-Control", "no-store");
      } else {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }

      if (response.Body) {
        const stream = response.Body as any;
        stream.on("error", (err: any) => {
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
      if (error.name === "NoSuchKey" || error.$metadata?.httpStatusCode === 404) {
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
        getS3Bucket,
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

  // Server-side reindexing to bypass payload size limits
  app.post("/api/s3/reindex", async (req, res) => {
    const { novelId } = req.body;
    if (!novelId) return res.status(400).json({ error: "Missing novelId" });

    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) return res.status(400).json({ error: "S3 service not configured" });

    try {
      const listS3 = async (prefix: string) => {
        let allItems: any[] = [];
        let isTruncated = true;
        let continuationToken: string | undefined = undefined;
        while (isTruncated) {
          const commandParams: any = {
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          };
          const response = await client.send(new ListObjectsV2Command(commandParams));
          const items =
            response.Contents?.map((item) => ({
              key: item.Key,
              url: `/api/s3/get?key=${encodeURIComponent(item.Key || "")}`,
            })) || [];
          allItems = allItems.concat(items);
          isTruncated = response.IsTruncated || false;
          continuationToken = response.NextContinuationToken;
        }
        return allItems;
      };

      const assignmentsKey = `novels/${novelId}/assignments.json`;
      let existingAssignments: any = {};
      try {
        const getRes = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: assignmentsKey }),
        );
        if (getRes.Body) {
          const streamToString = (stream: any) =>
            new Promise<string>((resolve, reject) => {
              const chunks: any[] = [];
              stream.on("data", (chunk: any) => chunks.push(chunk));
              stream.on("error", reject);
              stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
            });
          const str = await streamToString(getRes.Body);
          existingAssignments = JSON.parse(str);
        }
      } catch {
        // Fresh assignments file
      }

      const prefixes = [
        `novels/${novelId}/sprites/`,
        `novels/${novelId}/scenes/`,
        `novels/${novelId}/pages/`,
        `novels/${novelId}/chapters/`,
        `novels/${novelId}/backgrounds/`,
        `novels/${novelId}/manual/`,
        `novels/${novelId}/fallbacks/`,
      ];

      const results = await Promise.allSettled(prefixes.map((p) => listS3(p)));
      const allItems = results.map((r) => (r.status === "fulfilled" ? r.value : [])).flat();

      const imageExtensions = [".jpg", ".jpeg"];
      const assignments: any = {
        ...existingAssignments,
        sprites: {},
        chapters: {},
        scenes: {},
        pages: {},
        backgrounds: {},
        chapters_abridged: {},
        chapters_unabridged: {},
        scenes_abridged: {},
        scenes_unabridged: {},
        pages_abridged: {},
        pages_unabridged: {},
        ...(existingAssignments.manual ? { manual: existingAssignments.manual } : {}),
        updatedAt: new Date().toISOString(),
        novelId,
      };

      allItems.forEach((item: any) => {
        const key = item.key;
        const filename = key.split("/").pop() || "";
        const lowerKey = key.toLowerCase();
        const isImage = imageExtensions.some((ext) => filename.toLowerCase().endsWith(ext));
        if (!isImage || isArchivedOrInternalAssetKey(key)) return;

        const normalizedName = filename.replace(/\.(jpg|jpeg)$/i, "");
        const isUnabridged = lowerKey.includes("/unabridged/");
        const isAbridged = lowerKey.includes("/abridged/") && !isUnabridged;

        const isChapter = lowerKey.includes("/chapters/") || lowerKey.includes("/chapter/");
        const isScene = lowerKey.includes("/scenes/") || lowerKey.includes("/scene/");
        const isPage = lowerKey.includes("/pages/") || lowerKey.includes("/page/");

        if (
          lowerKey.includes("/sprites/") ||
          lowerKey.includes("/sprite/") ||
          lowerKey.includes("/characters/") ||
          lowerKey.includes("/character/")
        ) {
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
        } else if (
          lowerKey.includes("/backgrounds/") ||
          lowerKey.includes("/background/") ||
          lowerKey.includes("/manual/") ||
          lowerKey.includes("/fallbacks/")
        ) {
          assignments.backgrounds[normalizedName] = item.url;
        }
      });

      const buffer = Buffer.from(JSON.stringify(assignments), "utf-8");
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: assignmentsKey,
          Body: buffer,
          ContentType: "application/json",
          CacheControl: "no-cache",
        }),
      );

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
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const sanitizedData =
        typeof data === "string"
          ? data
          : String(key).toLowerCase().endsWith(".json")
            ? stripEmbeddedImagesFromJson(data)
            : data;
      const buffer = Buffer.from(
        typeof sanitizedData === "string" ? sanitizedData : JSON.stringify(sanitizedData),
        "utf-8",
      );

      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key as string,
        Body: buffer,
        ContentType: contentType || "application/json",
        CacheControl: "no-cache",
      });

      await client.send(command);
      invalidateNovelAssetsBundleCache(String(key));
      res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
    } catch (error) {
      console.error("S3 Upload JSON failed:", error);
      res.status(400).json({ error: "S3 upload failed" });
    }
  });

  // Stage Image Version Archive: list all archived versions for a live asset key
  app.get("/api/s3/versions", async (req, res) => {
    const key = String(req.query.key || "").trim();
    if (!key || !isValidS3Key(key)) {
      return res.status(400).json({ error: "Missing or invalid key" });
    }
    try {
      const result = await listAssetVersions(archiveBackend, key);
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("S3 list versions failed:", error);
      res.status(500).json({ error: "Failed to list archived versions", message: error?.message });
    }
  });

  // Stage Image Version Archive: explicitly archive the current live image before an overwrite
  app.post("/api/s3/archive-version", async (req, res) => {
    const key = String(req.body?.key || req.body?.liveKey || "").trim();
    if (!key || !isValidS3Key(key)) {
      return res.status(400).json({ error: "Missing or invalid key" });
    }
    try {
      const result = await archiveLiveAssetVersion(archiveBackend, {
        liveKey: key,
        reason: typeof req.body?.reason === "string" ? req.body.reason : "manual-archive",
        forceArchive: Boolean(req.body?.forceArchive),
        extraMetadata:
          req.body?.metadata && typeof req.body.metadata === "object"
            ? req.body.metadata
            : undefined,
      });
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("S3 archive version failed:", error);
      res.status(500).json({ error: "Failed to archive image version", message: error?.message });
    }
  });

  // Stage Image Version Archive: safely restore an archived version (archives current live first!)
  app.post("/api/s3/restore-version", async (req, res) => {
    const liveKey = String(req.body?.liveKey || req.body?.key || "").trim();
    const versionId = String(req.body?.versionId || "").trim();
    if (!liveKey || !isValidS3Key(liveKey) || !versionId) {
      return res.status(400).json({ error: "Missing or invalid liveKey or versionId" });
    }
    try {
      const result = await restoreArchivedAssetVersion(archiveBackend, { liveKey, versionId });
      if (liveKey.startsWith("covers/")) {
        invalidateS3CoverCache(liveKey);
      }
      invalidateNovelAssetsBundleCache(liveKey);
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("S3 restore version failed:", error);
      const status = /not found|missing/i.test(String(error?.message || "")) ? 404 : 500;
      res.status(status).json({ error: "Failed to restore archived version", message: error?.message });
    }
  });

  // Stage Image Version Archive: delete a single archived version cleanly
  app.delete("/api/s3/versions", async (req, res) => {
    const liveKey = String(req.body?.liveKey || req.body?.key || "").trim();
    const versionId = String(req.body?.versionId || "").trim();
    if (!liveKey || !isValidS3Key(liveKey) || !versionId) {
      return res.status(400).json({ error: "Missing or invalid liveKey or versionId" });
    }
    try {
      const result = await deleteArchivedAssetVersion(archiveBackend, { liveKey, versionId });
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("S3 delete version failed:", error);
      res.status(500).json({ error: "Failed to delete archived version", message: error?.message });
    }
  });

  // Primary S3 streaming & cover-LRU cached GET proxy
  app.get("/api/s3/get", async (req, res) => {
    const { key } = req.query;
    if (!key) return res.status(400).json({ error: "Missing key" });

    const keyStr = String(key);
    if (!isValidS3Key(keyStr)) {
      return res.status(400).json({ error: "Invalid key" });
    }
    const hasVersionParam = Boolean(req.query.v || req.query.t);
    const isPrivateAdaptationMedia = Boolean(res.locals.isPrivateAdaptationMedia);
    const cacheControlHeader = isPrivateAdaptationMedia
      ? "private, max-age=3600"
      : getS3ObjectCacheControl(keyStr, hasVersionParam);
    const cacheableCover = !req.headers.range && isCacheableS3CoverKey(keyStr);

    if (cacheableCover) {
      const cached = getCachedS3Cover(keyStr);
      if (cached) {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Content-Type", cached.contentType);
        res.setHeader("Content-Length", String(cached.buffer.length));
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("ETag", cached.etag);
        res.setHeader("Cache-Control", cacheControlHeader);
        if (isPrivateAdaptationMedia) {
          res.setHeader("Vary", "Authorization, Cookie");
        }
        if (req.headers["if-none-match"] === cached.etag) {
          return res.status(304).end();
        }
        return res.status(200).send(cached.buffer);
      }
    }

    const client = getS3Client();
    const bucket = getS3Bucket();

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
      } else if (
        !cacheableCover &&
        typeof req.headers["if-none-match"] === "string" &&
        req.headers["if-none-match"].trim()
      ) {
        commandArgs.IfNoneMatch = req.headers["if-none-match"].trim();
      }

      const command = new GetObjectCommand(commandArgs);
      const response = await withS3GetSlot(() => sendS3WithRetry(() => client.send(command)));

      if (cacheableCover && response.Body && response.$metadata?.httpStatusCode === 200) {
        const chunks: Buffer[] = [];
        for await (const chunk of response.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        }
        const buffer = Buffer.concat(chunks);
        const contentType = response.ContentType || "image/jpeg";
        const entry = setCachedS3Cover(keyStr, buffer, contentType);

        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Content-Type", entry.contentType);
        res.setHeader("Content-Length", String(entry.buffer.length));
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("ETag", entry.etag);
        res.setHeader("Cache-Control", cacheControlHeader);
        if (isPrivateAdaptationMedia) {
          res.setHeader("Vary", "Authorization, Cookie");
        }
        if (req.headers["if-none-match"] === entry.etag) {
          return res.status(304).end();
        }
        return res.status(200).send(entry.buffer);
      }

      if (req.headers.range && response.$metadata?.httpStatusCode === 206) {
        res.status(206);
      } else if (response.$metadata?.httpStatusCode === 200) {
        res.status(200);
      }

      if (response.ContentType) res.setHeader("Content-Type", response.ContentType);
      if (response.ContentRange) res.setHeader("Content-Range", response.ContentRange);
      if (response.AcceptRanges) res.setHeader("Accept-Ranges", response.AcceptRanges);
      else res.setHeader("Accept-Ranges", "bytes");

      if (response.ContentLength !== undefined) {
        res.setHeader("Content-Length", response.ContentLength);
      }
      if (response.ETag) res.setHeader("ETag", response.ETag);
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Cache-Control", cacheControlHeader);
      if (isPrivateAdaptationMedia) {
        res.setHeader("Vary", "Authorization, Cookie");
      }

      if (response.Body) {
        const stream = response.Body as any;
        stream.on("error", (err: any) => {
          console.error("S3 Get stream error:", err);
          if (!res.headersSent) {
            res
              .status(isTransientS3NetworkError(err) ? 503 : 400)
              .json({ error: "S3 Get stream failed" });
          }
        });
        stream.pipe(res);
      } else {
        res.status(404).json({ error: "Object body is empty" });
      }
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode === 304 || error.name === "NotModified") {
        res.removeHeader("Pragma");
        res.removeHeader("Expires");
        res.removeHeader("Surrogate-Control");
        res.setHeader("Cache-Control", cacheControlHeader);
        if (typeof req.headers["if-none-match"] === "string") {
          res.setHeader("ETag", req.headers["if-none-match"]);
        }
        return res.status(304).end();
      }
      if (error.name === "NoSuchKey" || error.$metadata?.httpStatusCode === 404) {
        return res.status(404).json({ error: "Object not found" });
      }
      if (isTransientS3NetworkError(error)) {
        console.warn(
          `S3 Get transient network error for key="${String(key)}": ${error.message || error.code}`,
        );
        return res.status(503).json({ error: "S3 temporarily unavailable" });
      }
      console.error("S3 Get failed:", error);
      res
        .status(
          error.$metadata?.httpStatusCode >= 400
            ? 400
            : error.$metadata?.httpStatusCode || 400,
        )
        .json({ error: "S3 get failed" });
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
    const cacheControlHeader = getS3ObjectCacheControl(
      keyStr,
      Boolean(req.query.v || req.query.t),
    );

    const client = getS3Client();
    const bucket = getS3Bucket();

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
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      const buffer = Buffer.concat(chunks);
      const base64 = buffer.toString("base64");

      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      if (response.ETag) res.setHeader("ETag", response.ETag);
      res.setHeader("Cache-Control", cacheControlHeader);
      res.json({
        success: true,
        base64,
        contentType: response.ContentType || "application/octet-stream",
      });
    } catch (error: any) {
      if (error.name === "NoSuchKey" || error.$metadata?.httpStatusCode === 404) {
        return res.status(404).json({ error: "Object not found" });
      }
      if (isTransientS3NetworkError(error)) {
        console.warn(
          `S3 Get Base64 transient network error for key="${String(key)}": ${error.message || error.code}`,
        );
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
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new DeleteObjectCommand({
        Bucket: bucket,
        Key: key as string,
      });

      await client.send(command);
      if (typeof key === "string" && key.startsWith("covers/")) {
        invalidateS3CoverCache(key);
      }
      if (typeof key === "string") {
        invalidateNovelAssetsBundleCache(key);
      }
      res.json({ success: true, message: `Deleted ${key}` });
    } catch (error: any) {
      console.error("S3 Delete failed:", error);
      res
        .status(
          error.$metadata?.httpStatusCode >= 400
            ? 400
            : error.$metadata?.httpStatusCode || 400,
        )
        .json({ error: "S3 delete failed" });
    }
  });

  // S3 Copy Route
  app.post("/api/s3/copy", async (req, res) => {
    const { sourceKey, destinationKey } = req.body;
    if (!sourceKey || !destinationKey) {
      return res.status(400).json({ error: "Missing sourceKey or destinationKey" });
    }

    const client = getS3Client();
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const command = new CopyObjectCommand({
        Bucket: bucket,
        CopySource: `${bucket}/${encodeURIComponent(sourceKey).replace(/%2F/g, "/")}`,
        Key: destinationKey,
      });

      await client.send(command);
      invalidateNovelAssetsBundleCache(String(destinationKey));
      res.json({ success: true, message: `Copied ${sourceKey} to ${destinationKey}` });
    } catch (error: any) {
      console.error("S3 Copy failed:", error);
      res
        .status(
          error.$metadata?.httpStatusCode >= 400
            ? 400
            : error.$metadata?.httpStatusCode || 400,
        )
        .json({ error: "S3 copy failed" });
    }
  });

  // S3 Clear Novel Route
  app.post("/api/s3/clear-novel", async (req, res) => {
    const { novelId } = req.query;
    if (!novelId) return res.status(400).json({ error: "Missing novelId" });

    const client = getS3Client();
    const bucket = getS3Bucket();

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

        const listResponse = (await client.send(listCommand)) as any;
        if (listResponse.Contents) {
          allKeys = allKeys.concat(
            listResponse.Contents.filter((item: any) => item.Key).map((item: any) => ({
              Key: item.Key!,
            })),
          );
        }
        isTruncated = listResponse.IsTruncated || false;
        continuationToken = listResponse.NextContinuationToken;
      }

      let totalDeleted = 0;
      if (allKeys.length > 0) {
        const chunks = [];
        for (let i = 0; i < allKeys.length; i += 1000) {
          chunks.push(allKeys.slice(i, i + 1000));
        }

        for (const chunk of chunks) {
          const deleteCommand = new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: chunk,
              Quiet: true,
            },
          });
          await client.send(deleteCommand);
          totalDeleted += chunk.length;
        }
      }

      invalidateNovelAssetsBundleCache(String(novelId));
      res.json({
        success: true,
        message: `Cleared ${totalDeleted} objects for novel ${novelId} from S3.`,
      });
    } catch (error) {
      console.error("S3 Clear Novel failed:", error);
      res.status(400).json({ error: "S3 clear novel failed" });
    }
  });

  // S3 Clear All Route
  app.post("/api/s3/clear-all", async (_req, res) => {
    const client = getS3Client();
    const bucket = getS3Bucket();

    if (!client || !bucket) {
      return res.status(400).json({ error: "S3 service not configured" });
    }

    try {
      const prefixes = ["backgrounds/", "scenes/", "novels/"];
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

          const listResponse = (await client.send(listCommand)) as any;
          if (listResponse.Contents) {
            allKeys = allKeys.concat(
              listResponse.Contents.filter((item: any) => item.Key).map((item: any) => ({
                Key: item.Key!,
              })),
            );
          }
          isTruncated = listResponse.IsTruncated || false;
          continuationToken = listResponse.NextContinuationToken;
        }

        if (allKeys.length > 0) {
          const chunks = [];
          for (let i = 0; i < allKeys.length; i += 1000) {
            chunks.push(allKeys.slice(i, i + 1000));
          }

          for (const chunk of chunks) {
            const deleteCommand = new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: {
                Objects: chunk,
                Quiet: true,
              },
            });
            await client.send(deleteCommand);
            totalDeletedCount += chunk.length;
          }
        }
      }

      invalidateNovelAssetsBundleCache();
      res.json({
        success: true,
        message: `Cleared ${totalDeletedCount} objects from S3.`,
      });
    } catch (error) {
      console.error("S3 Clear All failed:", error);
      res.status(400).json({ error: "S3 clear all failed" });
    }
  });
}
