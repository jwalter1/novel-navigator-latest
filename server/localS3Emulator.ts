import fs from "fs";
import path from "path";
import type { RequestHandler } from "express";
import type { S3Client } from "@aws-sdk/client-s3";

export interface LocalS3EmulatorDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  s3LocalDir?: string;
}

const SAFE_EMULATOR_NOVEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

export function isValidEmulatorNovelId(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.includes("\0")) return false;
  return SAFE_EMULATOR_NOVEL_ID_RE.test(trimmed);
}

/**
 * Resolves a storage key/segments strictly inside `s3LocalDir` using
 * `path.resolve` + a trailing `path.sep` boundary check so traversal or
 * absolute-path escapes can never read, write, or delete outside the root.
 */
export function resolveSafeLocalS3Path(
  s3LocalDir: string,
  ...rawSegments: string[]
): string | null {
  if (rawSegments.length === 0) return null;
  const cleanedSegments: string[] = [];
  for (const raw of rawSegments) {
    if (typeof raw !== "string") return null;
    if (raw.includes("\0")) return null;
    const normalized = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized) return null;
    if (normalized.split("/").some((part) => part === "..")) return null;
    cleanedSegments.push(normalized);
  }
  const baseDir = path.resolve(s3LocalDir);
  const resolved = path.resolve(baseDir, ...cleanedSegments);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function getLocalFiles(
  s3LocalDir: string,
  prefix: string,
): Array<{ key: string; url: string; lastModified: string; size: number }> {
  const results: Array<{ key: string; url: string; lastModified: string; size: number }> = [];
  if (!fs.existsSync(s3LocalDir)) return results;

  const walk = (dir: string) => {
    const list = fs.readdirSync(dir);
    for (const file of list) {
      const filePath = path.join(dir, file);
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
    }
  };

  walk(s3LocalDir);
  return results;
}

/**
 * Transparent local-filesystem S3 emulator middleware mounted at `/api/s3`
 * when AWS S3 credentials or bucket are not configured.
 *
 * IMPORTANT: Must be mounted STRICTLY AFTER `requireAdminMiddleware` and
 * `guardS3AccessMiddleware` in `server.ts`.
 */
export function createLocalS3EmulatorMiddleware(
  deps: LocalS3EmulatorDeps,
): RequestHandler {
  const { getS3Client, getS3Bucket } = deps;
  const s3LocalDir = path.resolve(deps.s3LocalDir || path.join(process.cwd(), "s3_local"));

  return async (req, res, next) => {
    const client = getS3Client();
    if (client && getS3Bucket()) {
      return next(); // Use real S3
    }

    const method = req.method;
    const s3Path = req.path; // e.g. "/get" or "/exists"

    console.log(
      `[S3 Emulator] ${method} ${s3Path}`,
      req.query,
      req.body ? Object.keys(req.body) : null,
    );

    try {
      if (s3Path === "/exists") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        if (fs.existsSync(localPath)) {
          return res.json({ exists: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
        }
        return res.json({ exists: false });
      }

      if (s3Path === "/get") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        if (fs.existsSync(localPath)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          return res.sendFile(localPath);
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/upload") {
        const { key, base64Data } = req.body || {};
        if (!key || typeof base64Data !== "string") {
          return res.status(400).json({ error: "Missing key or base64Data" });
        }
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        const buffer = Buffer.from(base64Data, "base64");
        fs.writeFileSync(localPath, buffer);
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/upload-json") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key parameter" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        fs.writeFileSync(localPath, JSON.stringify(req.body, null, 2), "utf8");
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/put-object-post" || s3Path === "/upload-json-post") {
        const { key, data } = req.body || {};
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        fs.mkdirSync(path.dirname(localPath), { recursive: true });
        const contentStr = typeof data === "string" ? data : JSON.stringify(data, null, 2);
        fs.writeFileSync(localPath, contentStr, "utf8");
        return res.json({ success: true, url: `/api/s3/get?key=${encodeURIComponent(key)}` });
      }

      if (s3Path === "/get-object-post") {
        const { key } = req.body || {};
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        if (fs.existsSync(localPath)) {
          if (String(key).endsWith(".json")) res.setHeader("Content-Type", "application/json");
          else res.setHeader("Content-Type", "image/jpeg");
          return res.sendFile(localPath);
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/get-base64") {
        const key = req.query.key as string;
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        if (fs.existsSync(localPath)) {
          const buffer = fs.readFileSync(localPath);
          const contentType = key.endsWith(".json") ? "application/json" : "image/jpeg";
          return res.json({
            base64: buffer.toString("base64"),
            contentType,
          });
        }
        return res.status(404).json({ error: "Object not found" });
      }

      if (s3Path === "/list") {
        const prefix = (req.query.prefix as string) || "";
        const items = getLocalFiles(s3LocalDir, prefix);
        res.setHeader("Content-Type", "application/json");
        return res.json({ success: true, items });
      }

      if (s3Path === "/delete") {
        const { key } = req.body || {};
        if (!key) return res.status(400).json({ error: "Missing key" });
        const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
        if (!localPath) return res.status(400).json({ error: "Invalid key" });
        if (fs.existsSync(localPath)) {
          fs.unlinkSync(localPath);
        }
        return res.json({ success: true, message: `Deleted ${key}` });
      }

      if (s3Path === "/copy") {
        const { sourceKey, destinationKey } = req.body || {};
        if (!sourceKey || !destinationKey) {
          return res.status(400).json({ error: "Missing sourceKey or destinationKey" });
        }
        const srcPath = resolveSafeLocalS3Path(s3LocalDir, sourceKey);
        const destPath = resolveSafeLocalS3Path(s3LocalDir, destinationKey);
        if (!srcPath || !destPath) {
          return res.status(400).json({ error: "Invalid sourceKey or destinationKey" });
        }
        if (fs.existsSync(srcPath)) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(srcPath, destPath);
          return res.json({ success: true, message: `Copied ${sourceKey} to ${destinationKey}` });
        }
        return res.status(404).json({ error: "Source not found" });
      }

      if (s3Path === "/clear-novel") {
        const novelId = req.query.novelId;
        if (!isValidEmulatorNovelId(novelId)) {
          return res.status(400).json({ error: "Missing or invalid novelId" });
        }
        const localPath = resolveSafeLocalS3Path(s3LocalDir, "novels", novelId);
        if (!localPath) return res.status(400).json({ error: "Invalid novelId" });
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
        const novelId = req.body?.novelId;
        if (!isValidEmulatorNovelId(novelId)) {
          return res.status(400).json({ error: "Missing or invalid novelId" });
        }

        const assignmentsKey = `novels/${novelId}/assignments.json`;
        const localAssignmentsPath = resolveSafeLocalS3Path(s3LocalDir, assignmentsKey);
        if (!localAssignmentsPath) return res.status(400).json({ error: "Invalid novelId" });

        let existingAssignments: any = {};
        if (fs.existsSync(localAssignmentsPath)) {
          try {
            existingAssignments = JSON.parse(fs.readFileSync(localAssignmentsPath, "utf-8"));
          } catch {
            existingAssignments = {};
          }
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

        let allItems: Array<{ key: string; url: string; lastModified: string; size: number }> = [];
        for (const pref of prefixes) {
          allItems = allItems.concat(getLocalFiles(s3LocalDir, pref));
        }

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
          updatedAt: new Date().toISOString(),
          novelId,
        };

        for (const item of allItems) {
          const key = item.key;
          const filename = key.split("/").pop() || "";
          const lowerKey = key.toLowerCase();
          const isImage = imageExtensions.some((ext) => filename.toLowerCase().endsWith(ext));
          if (!isImage || filename.includes("_hist_")) continue;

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
        }

        fs.mkdirSync(path.dirname(localAssignmentsPath), { recursive: true });
        fs.writeFileSync(localAssignmentsPath, JSON.stringify(assignments, null, 2), "utf-8");
        return res.json({ success: true });
      }

      return res.status(404).json({ error: `Fallback S3 path not mapped: ${s3Path}` });
    } catch (err: any) {
      console.error(`Local S3 emulation err for ${s3Path}:`, err);
      return res.status(500).json({ error: "S3 Emulation server error", message: err.message });
    }
  };
}
