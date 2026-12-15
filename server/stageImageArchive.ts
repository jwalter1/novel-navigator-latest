import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { resolveSafeLocalS3Path } from "./localS3Emulator.ts";

export interface ArchivedAssetLayerSnapshot {
  id: string;
  kind: "background" | "foreground" | "object" | "text";
  label: string;
  archivedKey: string;
  originalS3Key: string;
  assetUrl: string;
  mimeType: string;
  visible: boolean;
  editCount: number;
  lastEditInstruction?: string;
  updatedAt: string;
}

export interface ArchivedAssetVersion {
  versionId: string;
  versionNumber: number;
  liveKey: string;
  archivedKey: string;
  archivedUrl: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  archivedAt: string;
  originalGeneratedAt?: string;
  reason: string;
  prompt?: string;
  model?: string;
  provider?: string;
  imagePreset?: string;
  locationName?: string;
  beatId?: string;
  turnCount?: number;
  layers?: ArchivedAssetLayerSnapshot[];
  legacy?: boolean;
}

export interface AssetVersionManifest {
  schemaVersion: 1;
  liveKey: string;
  archiveDir: string;
  nextVersionNumber: number;
  updatedAt: string;
  versions: ArchivedAssetVersion[];
}

export interface ArchiveLiveAssetResult {
  archived: boolean;
  skippedReason?: "not_archivable" | "live_not_found" | "identical_content";
  version?: ArchivedAssetVersion;
  manifestKey?: string;
  totalVersions?: number;
}

export interface ListAssetVersionsResult {
  liveKey: string;
  archiveDir: string;
  manifestKey: string;
  versions: ArchivedAssetVersion[];
}

export interface RestoreArchivedAssetResult {
  liveKey: string;
  liveUrl: string;
  restoredVersion: ArchivedAssetVersion;
  backupVersion?: ArchivedAssetVersion;
  restoredLayers?: Array<{
    id: string;
    kind: "background" | "foreground" | "object" | "text";
    label: string;
    s3Key: string;
    assetUrl: string;
    mimeType: string;
    visible: boolean;
    editCount: number;
    lastEditInstruction?: string;
    updatedAt: string;
  }>;
  versions: ArchivedAssetVersion[];
}

export interface ArchiveStorageBackend {
  exists: (key: string) => Promise<boolean>;
  readBuffer: (key: string) => Promise<{ buffer: Buffer; contentType?: string } | null>;
  writeBuffer: (
    key: string,
    buffer: Buffer,
    contentType: string,
    cacheControl?: string,
  ) => Promise<void>;
  copyObject: (sourceKey: string, destinationKey: string) => Promise<void>;
  deleteObject: (key: string) => Promise<void>;
  listKeys: (prefix: string) => Promise<Array<{ key: string; size: number; lastModified?: string }>>;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const SAFE_VERSION_ID_RE = /^[a-zA-Z0-9._-]{3,128}$/;
const MAX_MANIFEST_VERSIONS = 200;

export function normalizeArchiveKey(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
}

/**
 * Returns true if the storage key lives inside the dedicated archive namespace
 * or represents a legacy history backup / internal layer cutout that must NEVER
 * be treated as a live stage asset.
 */
export function isArchivedOrInternalAssetKey(rawKey: string): boolean {
  const key = normalizeArchiveKey(rawKey).toLowerCase();
  if (!key) return true;
  if (key.startsWith("_archive/") || key.includes("/_archive/")) return true;
  if (key.includes("_hist_") || key.includes("_history")) return true;
  if (key.includes("_layers/")) return true;
  return false;
}

/**
 * Returns true when a live storage key is a stage/scene/chapter/page/background/sprite
 * image eligible for automatic archive-before-overwrite versioning.
 */
export function isArchivableStageImageKey(rawKey: string): boolean {
  const key = normalizeArchiveKey(rawKey);
  if (!key || key.includes("..") || key.includes("\0")) return false;
  if (isArchivedOrInternalAssetKey(key)) return false;
  if (!IMAGE_EXT_RE.test(key)) return false;
  const lower = key.toLowerCase();
  return (
    lower.startsWith("novels/") ||
    lower.startsWith("backgrounds/") ||
    lower.startsWith("scenes/") ||
    lower.startsWith("covers/") ||
    lower.startsWith("sprites/")
  );
}

/**
 * Computes the dedicated archive namespace paths for any live asset key.
 *
 * Example:
 *   liveKey:    novels/animal-farm/pages/unabridged/ch1_s0_p0.jpg
 *   archiveDir: novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0
 *   manifest:   novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/versions.json
 *
 * Keeping archived images under `/_archive/` completely separates them from
 * live `/pages/`, `/scenes/`, `/chapters/`, and `/backgrounds/` folders so they
 * can never be confused with active stage assets.
 */
export function getArchivePathsForLiveKey(rawLiveKey: string): {
  liveKey: string;
  archiveDir: string;
  manifestKey: string;
  sidecarMetaKey: string;
  extension: string;
} {
  const liveKey = normalizeArchiveKey(rawLiveKey);
  const extMatch = liveKey.match(/\.(jpe?g|png|webp)$/i);
  const extension = (extMatch?.[1] || "jpg").toLowerCase();
  const withoutExt = liveKey.replace(/\.(jpe?g|png|webp)$/i, "");
  const sidecarMetaKey = `${withoutExt}.json`;

  let archiveDir: string;
  if (withoutExt.startsWith("novels/")) {
    const parts = withoutExt.split("/");
    // novels/<novelId>/<rest...> -> novels/<novelId>/_archive/<rest...>
    if (parts.length >= 3) {
      archiveDir = `${parts[0]}/${parts[1]}/_archive/${parts.slice(2).join("/")}`;
    } else {
      archiveDir = `_archive/${withoutExt}`;
    }
  } else {
    archiveDir = `_archive/${withoutExt}`;
  }

  return {
    liveKey,
    archiveDir,
    manifestKey: `${archiveDir}/versions.json`,
    sidecarMetaKey,
    extension,
  };
}

export function inferImageContentType(key: string, fallback = "image/jpeg"): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return fallback;
}

/**
 * Recursively strips any embedded base64 / data-URI image blobs from JSON
 * metadata payloads so image binaries are NEVER stored inside `.json` files.
 */
export function stripEmbeddedImagesFromJson<T>(value: T): T {
  const isBase64Blob = (str: string): boolean => {
    if (str.length < 180) return false;
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(str)) return true;
    // Detect raw base64 blobs (>512 chars with no spaces and base64 alphabet)
    if (str.length >= 512 && /^[A-Za-z0-9+/=\r\n]+$/.test(str)) return true;
    return false;
  };

  const walk = (node: any, depth: number): any => {
    if (depth > 12 || node === null || node === undefined) return node;
    if (typeof node === "string") {
      return isBase64Blob(node) ? undefined : node;
    }
    if (Array.isArray(node)) {
      return node
        .map((item) => walk(item, depth + 1))
        .filter((item) => item !== undefined);
    }
    if (typeof node === "object") {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        const lowerKey = k.toLowerCase();
        if (
          (lowerKey === "base64" ||
            lowerKey === "base64data" ||
            lowerKey === "imagebase64" ||
            lowerKey === "sourcebase64") &&
          typeof v === "string" &&
          v.length > 64
        ) {
          continue;
        }
        const cleaned = walk(v, depth + 1);
        if (cleaned !== undefined) {
          out[k] = cleaned;
        }
      }
      return out;
    }
    return node;
  };

  return walk(value, 0) as T;
}

export function createArchiveStorageBackend(deps: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  s3LocalDir?: string;
}): ArchiveStorageBackend {
  const s3LocalDir = path.resolve(deps.s3LocalDir || path.join(process.cwd(), "s3_local"));

  return {
    async exists(rawKey: string): Promise<boolean> {
      const key = normalizeArchiveKey(rawKey);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        try {
          await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
          return true;
        } catch {
          return false;
        }
      }
      const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
      return Boolean(localPath && fs.existsSync(localPath));
    },

    async readBuffer(rawKey: string): Promise<{ buffer: Buffer; contentType?: string } | null> {
      const key = normalizeArchiveKey(rawKey);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        try {
          const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
          if (!resp.Body) return null;
          const chunks: Buffer[] = [];
          for await (const chunk of resp.Body as any) {
            chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
          }
          return {
            buffer: Buffer.concat(chunks),
            contentType: resp.ContentType,
          };
        } catch {
          return null;
        }
      }
      const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
      if (!localPath || !fs.existsSync(localPath)) return null;
      try {
        const buffer = await fs.promises.readFile(localPath);
        const contentType = key.toLowerCase().endsWith(".json")
          ? "application/json"
          : inferImageContentType(key);
        return { buffer, contentType };
      } catch {
        return null;
      }
    },

    async writeBuffer(
      rawKey: string,
      buffer: Buffer,
      contentType: string,
      cacheControl = "no-cache",
    ): Promise<void> {
      const key = normalizeArchiveKey(rawKey);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: buffer,
            ContentType: contentType,
            CacheControl: cacheControl,
          }),
        );
        return;
      }
      const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
      if (!localPath) throw new Error(`Invalid local archive storage key: ${key}`);
      await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
      await fs.promises.writeFile(localPath, buffer);
    },

    async copyObject(rawSourceKey: string, rawDestKey: string): Promise<void> {
      const sourceKey = normalizeArchiveKey(rawSourceKey);
      const destinationKey = normalizeArchiveKey(rawDestKey);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        await s3.send(
          new CopyObjectCommand({
            Bucket: bucket,
            CopySource: `${bucket}/${encodeURIComponent(sourceKey).replace(/%2F/g, "/")}`,
            Key: destinationKey,
          }),
        );
        return;
      }
      const srcPath = resolveSafeLocalS3Path(s3LocalDir, sourceKey);
      const destPath = resolveSafeLocalS3Path(s3LocalDir, destinationKey);
      if (!srcPath || !destPath) {
        throw new Error(`Invalid local archive copy path: ${sourceKey} -> ${destinationKey}`);
      }
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Source object not found for archival copy: ${sourceKey}`);
      }
      await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
      await fs.promises.copyFile(srcPath, destPath);
    },

    async deleteObject(rawKey: string): Promise<void> {
      const key = normalizeArchiveKey(rawKey);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
        return;
      }
      const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
      if (localPath && fs.existsSync(localPath)) {
        await fs.promises.unlink(localPath);
      }
    },

    async listKeys(
      rawPrefix: string,
    ): Promise<Array<{ key: string; size: number; lastModified?: string }>> {
      const prefix = normalizeArchiveKey(rawPrefix);
      const s3 = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3 && bucket) {
        const items: Array<{ key: string; size: number; lastModified?: string }> = [];
        let isTruncated = true;
        let continuationToken: string | undefined;
        while (isTruncated) {
          const resp = await s3.send(
            new ListObjectsV2Command({
              Bucket: bucket,
              Prefix: prefix,
              ContinuationToken: continuationToken,
            }),
          );
          for (const obj of resp.Contents || []) {
            if (!obj.Key) continue;
            items.push({
              key: obj.Key,
              size: obj.Size ?? 0,
              lastModified: obj.LastModified ? obj.LastModified.toISOString() : undefined,
            });
          }
          isTruncated = Boolean(resp.IsTruncated);
          continuationToken = resp.NextContinuationToken;
        }
        return items;
      }

      const items: Array<{ key: string; size: number; lastModified?: string }> = [];
      if (!fs.existsSync(s3LocalDir)) return items;
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir)) {
          const fullPath = path.join(dir, entry);
          const stat = fs.statSync(fullPath);
          if (stat.isDirectory()) {
            walk(fullPath);
          } else {
            const rel = path.relative(s3LocalDir, fullPath).replace(/\\/g, "/");
            if (!prefix || rel.startsWith(prefix)) {
              items.push({
                key: rel,
                size: stat.size,
                lastModified: stat.mtime.toISOString(),
              });
            }
          }
        }
      };
      const startDir = resolveSafeLocalS3Path(s3LocalDir, prefix);
      if (startDir && fs.existsSync(startDir) && fs.statSync(startDir).isDirectory()) {
        walk(startDir);
      } else {
        walk(s3LocalDir);
      }
      return items;
    },
  };
}

async function readJsonSafe(
  backend: ArchiveStorageBackend,
  key: string,
): Promise<Record<string, any> | null> {
  const res = await backend.readBuffer(key);
  if (!res) return null;
  try {
    const parsed = JSON.parse(res.buffer.toString("utf-8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function readOrInitManifest(
  backend: ArchiveStorageBackend,
  liveKey: string,
): Promise<AssetVersionManifest> {
  const paths = getArchivePathsForLiveKey(liveKey);
  const existing = await readJsonSafe(backend, paths.manifestKey);
  if (existing && Array.isArray(existing.versions)) {
    const validVersions: ArchivedAssetVersion[] = existing.versions
      .filter(
        (v: any) =>
          v &&
          typeof v.versionId === "string" &&
          typeof v.archivedKey === "string" &&
          v.archivedKey.length > 0,
      )
      .map((v: any) => stripEmbeddedImagesFromJson(v));
    const maxVersionNum = validVersions.reduce(
      (max, v) => Math.max(max, Number(v.versionNumber) || 0),
      0,
    );
    return {
      schemaVersion: 1,
      liveKey: paths.liveKey,
      archiveDir: paths.archiveDir,
      nextVersionNumber: Math.max(Number(existing.nextVersionNumber) || 1, maxVersionNum + 1),
      updatedAt: String(existing.updatedAt || new Date().toISOString()),
      versions: validVersions,
    };
  }
  return {
    schemaVersion: 1,
    liveKey: paths.liveKey,
    archiveDir: paths.archiveDir,
    nextVersionNumber: 1,
    updatedAt: new Date().toISOString(),
    versions: [],
  };
}

async function writeManifest(
  backend: ArchiveStorageBackend,
  manifestKey: string,
  manifest: AssetVersionManifest,
): Promise<void> {
  const sanitized = stripEmbeddedImagesFromJson(manifest);
  await backend.writeBuffer(
    manifestKey,
    Buffer.from(JSON.stringify(sanitized, null, 2), "utf-8"),
    "application/json",
    "no-cache",
  );
}

/**
 * Archives the CURRENT live image object into the dedicated `/_archive/...`
 * namespace BEFORE it is overwritten, preserving both the image binary and any
 * attached Nano Banana 3 layer files + lightweight metadata manifest (with zero
 * embedded base64 blobs).
 */
export async function archiveLiveAssetVersion(
  backend: ArchiveStorageBackend,
  options: {
    liveKey: string;
    reason?: string;
    incomingBuffer?: Buffer;
    forceArchive?: boolean;
    extraMetadata?: Partial<
      Pick<
        ArchivedAssetVersion,
        "prompt" | "model" | "provider" | "imagePreset" | "locationName" | "beatId" | "turnCount"
      >
    >;
  },
): Promise<ArchiveLiveAssetResult> {
  const normalizedLiveKey = normalizeArchiveKey(options.liveKey);
  if (!isArchivableStageImageKey(normalizedLiveKey)) {
    return { archived: false, skippedReason: "not_archivable" };
  }

  const currentLive = await backend.readBuffer(normalizedLiveKey);
  if (!currentLive || currentLive.buffer.length === 0) {
    return { archived: false, skippedReason: "live_not_found" };
  }

  const currentSha256 = crypto.createHash("sha256").update(currentLive.buffer).digest("hex");
  if (options.incomingBuffer && !options.forceArchive) {
    const incomingSha256 = crypto
      .createHash("sha256")
      .update(options.incomingBuffer)
      .digest("hex");
    if (incomingSha256 === currentSha256) {
      return { archived: false, skippedReason: "identical_content" };
    }
  }

  const paths = getArchivePathsForLiveKey(normalizedLiveKey);
  const manifest = await readOrInitManifest(backend, normalizedLiveKey);
  const sidecarMeta = await readJsonSafe(backend, paths.sidecarMetaKey);

  const versionNumber = Math.max(
    manifest.nextVersionNumber,
    manifest.versions.reduce((max, v) => Math.max(max, Number(v.versionNumber) || 0), 0) + 1,
  );
  const timestampMs = Date.now();
  const randToken = crypto.randomBytes(2).toString("hex");
  const versionTag = `v${String(versionNumber).padStart(4, "0")}`;
  const versionId = `${versionTag}_${timestampMs}_${randToken}`;
  const archivedKey = `${paths.archiveDir}/${versionId}.${paths.extension}`;

  // Copy existing live image directly in storage (lossless, no JSON base64!)
  await backend.copyObject(normalizedLiveKey, archivedKey);

  // If the overridden stage image had Nano Banana 3 separated layers, snapshot each layer too
  let archivedLayers: ArchivedAssetLayerSnapshot[] | undefined;
  if (sidecarMeta && Array.isArray(sidecarMeta.layers) && sidecarMeta.layers.length > 0) {
    const layerSnapshots: ArchivedAssetLayerSnapshot[] = [];
    for (const rawLayer of sidecarMeta.layers.slice(0, 10)) {
      const layerS3Key = normalizeArchiveKey(String(rawLayer?.s3Key || ""));
      const layerId = String(rawLayer?.id || "").trim();
      if (!layerS3Key || !layerId) continue;
      try {
        if (!(await backend.exists(layerS3Key))) continue;
        const layerExtMatch = layerS3Key.match(/\.(jpe?g|png|webp)$/i);
        const layerExt = (layerExtMatch?.[1] || "png").toLowerCase();
        const archivedLayerKey = `${paths.archiveDir}/${versionId}_layers/${layerId}.${layerExt}`;
        await backend.copyObject(layerS3Key, archivedLayerKey);
        layerSnapshots.push({
          id: layerId,
          kind:
            rawLayer.kind === "background" ||
            rawLayer.kind === "foreground" ||
            rawLayer.kind === "object" ||
            rawLayer.kind === "text"
              ? rawLayer.kind
              : "object",
          label: String(rawLayer.label || layerId).slice(0, 80),
          archivedKey: archivedLayerKey,
          originalS3Key: layerS3Key,
          assetUrl: `/api/s3/get?key=${encodeURIComponent(archivedLayerKey)}`,
          mimeType: String(rawLayer.mimeType || inferImageContentType(archivedLayerKey, "image/png")),
          visible: rawLayer.visible !== false,
          editCount: Number(rawLayer.editCount) || 0,
          ...(typeof rawLayer.lastEditInstruction === "string" && rawLayer.lastEditInstruction
            ? { lastEditInstruction: rawLayer.lastEditInstruction.slice(0, 400) }
            : {}),
          updatedAt: String(rawLayer.updatedAt || new Date().toISOString()),
        });
      } catch (layerArchiveErr) {
        console.warn(
          `[StageImageArchive] Failed to snapshot layer ${layerS3Key} for ${versionId}:`,
          layerArchiveErr,
        );
      }
    }
    if (layerSnapshots.length > 0) {
      archivedLayers = layerSnapshots;
    }
  }

  const nowIso = new Date().toISOString();
  const promptText =
    typeof sidecarMeta?.prompt === "string" && sidecarMeta.prompt.trim()
      ? sidecarMeta.prompt.trim().slice(0, 2000)
      : options.extraMetadata?.prompt?.slice(0, 2000);

  const version: ArchivedAssetVersion = {
    versionId,
    versionNumber,
    liveKey: normalizedLiveKey,
    archivedKey,
    archivedUrl: `/api/s3/get?key=${encodeURIComponent(archivedKey)}`,
    contentType: currentLive.contentType || inferImageContentType(archivedKey),
    sizeBytes: currentLive.buffer.length,
    sha256: currentSha256,
    archivedAt: nowIso,
    originalGeneratedAt:
      typeof sidecarMeta?.generatedAt === "string"
        ? sidecarMeta.generatedAt
        : typeof sidecarMeta?.timestamp === "string"
          ? sidecarMeta.timestamp
          : undefined,
    reason: String(options.reason || "overwrite").slice(0, 80),
    ...(promptText ? { prompt: promptText } : {}),
    ...(typeof sidecarMeta?.model === "string"
      ? { model: sidecarMeta.model }
      : options.extraMetadata?.model
        ? { model: options.extraMetadata.model }
        : {}),
    ...(typeof sidecarMeta?.provider === "string"
      ? { provider: sidecarMeta.provider }
      : options.extraMetadata?.provider
        ? { provider: options.extraMetadata.provider }
        : {}),
    ...(typeof sidecarMeta?.imagePreset === "string"
      ? { imagePreset: sidecarMeta.imagePreset }
      : options.extraMetadata?.imagePreset
        ? { imagePreset: options.extraMetadata.imagePreset }
        : {}),
    ...(typeof sidecarMeta?.locationName === "string"
      ? { locationName: sidecarMeta.locationName }
      : options.extraMetadata?.locationName
        ? { locationName: options.extraMetadata.locationName }
        : {}),
    ...(typeof sidecarMeta?.beatId === "string"
      ? { beatId: sidecarMeta.beatId }
      : options.extraMetadata?.beatId
        ? { beatId: options.extraMetadata.beatId }
        : {}),
    ...(typeof sidecarMeta?.turnCount === "number"
      ? { turnCount: sidecarMeta.turnCount }
      : typeof options.extraMetadata?.turnCount === "number"
        ? { turnCount: options.extraMetadata.turnCount }
        : {}),
    ...(archivedLayers ? { layers: archivedLayers } : {}),
  };

  manifest.versions = [version, ...manifest.versions].slice(0, MAX_MANIFEST_VERSIONS);
  manifest.nextVersionNumber = versionNumber + 1;
  manifest.updatedAt = nowIso;
  await writeManifest(backend, paths.manifestKey, manifest);

  return {
    archived: true,
    version,
    manifestKey: paths.manifestKey,
    totalVersions: manifest.versions.length,
  };
}

/**
 * Lists all archived versions for a live asset key (newest first), combining:
 * 1. Canonical `versions.json` entries under `/_archive/...`
 * 2. Any unindexed image files present in `/_archive/...` (crash-recovery safeguard)
 * 3. Any legacy `_hist_` S3 keys referenced by the sidecar `.json` (without ever
 *    exposing raw base64 blobs from legacy JSONs).
 */
export async function listAssetVersions(
  backend: ArchiveStorageBackend,
  rawLiveKey: string,
): Promise<ListAssetVersionsResult> {
  const paths = getArchivePathsForLiveKey(rawLiveKey);
  const manifest = await readOrInitManifest(backend, paths.liveKey);
  const versionsByKey = new Map<string, ArchivedAssetVersion>();
  const versions: ArchivedAssetVersion[] = [];

  for (const v of manifest.versions) {
    const normArchKey = normalizeArchiveKey(v.archivedKey);
    if (!normArchKey || versionsByKey.has(normArchKey)) continue;
    const normalizedEntry: ArchivedAssetVersion = {
      ...v,
      liveKey: paths.liveKey,
      archivedKey: normArchKey,
      archivedUrl: `/api/s3/get?key=${encodeURIComponent(normArchKey)}`,
    };
    versionsByKey.set(normArchKey, normalizedEntry);
    versions.push(normalizedEntry);
  }

  // Crash-recovery scan: include any archived image files inside archiveDir not yet in manifest
  try {
    const listed = await backend.listKeys(`${paths.archiveDir}/`);
    for (const item of listed) {
      const k = normalizeArchiveKey(item.key);
      if (!IMAGE_EXT_RE.test(k)) continue;
      if (k.includes("_layers/")) continue;
      if (versionsByKey.has(k)) continue;
      const filename = k.split("/").pop() || "";
      const stem = filename.replace(IMAGE_EXT_RE, "");
      const numMatch = stem.match(/^v(\d+)/i);
      const versionNumber = numMatch ? parseInt(numMatch[1], 10) : 0;
      const recovered: ArchivedAssetVersion = {
        versionId: stem || `recovered_${versions.length + 1}`,
        versionNumber,
        liveKey: paths.liveKey,
        archivedKey: k,
        archivedUrl: `/api/s3/get?key=${encodeURIComponent(k)}`,
        contentType: inferImageContentType(k),
        sizeBytes: item.size || 0,
        sha256: "",
        archivedAt: item.lastModified || new Date().toISOString(),
        reason: "recovered-archive-file",
      };
      versionsByKey.set(k, recovered);
      versions.push(recovered);
    }
  } catch {
    // Non-fatal if listing fails
  }

  // Backward-compatibility read: surface any legacy `_hist_` S3 keys from sidecar JSON
  const sidecarMeta = await readJsonSafe(backend, paths.sidecarMetaKey);
  if (sidecarMeta && Array.isArray(sidecarMeta.history)) {
    let legacyIdx = 0;
    for (const h of sidecarMeta.history) {
      legacyIdx += 1;
      const legacyKey = normalizeArchiveKey(String(h?.key || ""));
      if (!legacyKey || !IMAGE_EXT_RE.test(legacyKey)) continue;
      if (versionsByKey.has(legacyKey)) continue;
      const exists = await backend.exists(legacyKey);
      if (!exists) continue;
      const stem = (legacyKey.split("/").pop() || `legacy_${legacyIdx}`).replace(IMAGE_EXT_RE, "");
      const legacyEntry: ArchivedAssetVersion = {
        versionId: `legacy_${stem}`,
        versionNumber: 0,
        liveKey: paths.liveKey,
        archivedKey: legacyKey,
        archivedUrl: `/api/s3/get?key=${encodeURIComponent(legacyKey)}`,
        contentType: inferImageContentType(legacyKey),
        sizeBytes: 0,
        sha256: "",
        archivedAt: String(h?.timestamp || new Date().toISOString()),
        originalGeneratedAt: typeof h?.timestamp === "string" ? h.timestamp : undefined,
        reason: "legacy-history",
        ...(typeof h?.prompt === "string" && h.prompt.trim()
          ? { prompt: h.prompt.trim().slice(0, 2000) }
          : {}),
        legacy: true,
      };
      versionsByKey.set(legacyKey, legacyEntry);
      versions.push(legacyEntry);
    }
  }

  versions.sort((a, b) => {
    if (b.versionNumber !== a.versionNumber) return b.versionNumber - a.versionNumber;
    return String(b.archivedAt || "").localeCompare(String(a.archivedAt || ""));
  });

  return {
    liveKey: paths.liveKey,
    archiveDir: paths.archiveDir,
    manifestKey: paths.manifestKey,
    versions,
  };
}

/**
 * Safely restores an archived version back to the live asset key:
 * 1. Archives the current live image first (`reason: "restore-backup"`) so the
 *    replaced live version is NEVER lost.
 * 2. Copies the target archived image (and any archived layers) back to live keys.
 * 3. Updates the live sidecar `.json` with clean metadata (zero base64 blobs).
 */
export async function restoreArchivedAssetVersion(
  backend: ArchiveStorageBackend,
  options: { liveKey: string; versionId: string },
): Promise<RestoreArchivedAssetResult> {
  const paths = getArchivePathsForLiveKey(options.liveKey);
  const versionId = String(options.versionId || "").trim();
  if (!SAFE_VERSION_ID_RE.test(versionId)) {
    throw new Error("Invalid versionId.");
  }

  const listing = await listAssetVersions(backend, paths.liveKey);
  const target = listing.versions.find((v) => v.versionId === versionId);
  if (!target) {
    throw new Error(`Archived version "${versionId}" not found for ${paths.liveKey}.`);
  }

  const archivedExists = await backend.exists(target.archivedKey);
  if (!archivedExists) {
    throw new Error(`Archived image binary is missing in storage (${target.archivedKey}).`);
  }

  // Step 1: Archive the current live version first so nothing is ever lost
  const backupRes = await archiveLiveAssetVersion(backend, {
    liveKey: paths.liveKey,
    reason: `restore-backup-before-${target.versionId}`,
    forceArchive: true,
  });

  // Step 2: Copy archived version back to live key
  await backend.copyObject(target.archivedKey, paths.liveKey);

  // Step 3: Restore any archived layer snapshots back to their live layer keys
  let restoredLayers: RestoreArchivedAssetResult["restoredLayers"];
  if (Array.isArray(target.layers) && target.layers.length > 0) {
    const layersOut: NonNullable<RestoreArchivedAssetResult["restoredLayers"]> = [];
    for (const snap of target.layers) {
      if (!snap.archivedKey || !snap.originalS3Key) continue;
      if (!(await backend.exists(snap.archivedKey))) continue;
      await backend.copyObject(snap.archivedKey, snap.originalS3Key);
      layersOut.push({
        id: snap.id,
        kind: snap.kind,
        label: snap.label,
        s3Key: snap.originalS3Key,
        assetUrl: `/api/s3/get?key=${encodeURIComponent(snap.originalS3Key)}`,
        mimeType: snap.mimeType,
        visible: snap.visible,
        editCount: snap.editCount,
        ...(snap.lastEditInstruction ? { lastEditInstruction: snap.lastEditInstruction } : {}),
        updatedAt: new Date().toISOString(),
      });
    }
    if (layersOut.length > 0) {
      restoredLayers = layersOut;
    }
  }

  // Step 4: Refresh live sidecar metadata cleanly (strictly no base64!)
  const existingSidecar = (await readJsonSafe(backend, paths.sidecarMetaKey)) || {};
  const updatedListing = await listAssetVersions(backend, paths.liveKey);
  const lightweightHistory = updatedListing.versions.slice(0, 25).map((v) => ({
    versionId: v.versionId,
    versionNumber: v.versionNumber,
    url: v.archivedUrl,
    key: v.archivedKey,
    timestamp: v.originalGeneratedAt || v.archivedAt,
    archivedAt: v.archivedAt,
    reason: v.reason,
    ...(v.model ? { model: v.model } : {}),
    prompt: v.prompt || "Archived Version",
  }));

  const nextSidecar = stripEmbeddedImagesFromJson({
    ...existingSidecar,
    prompt: target.prompt || existingSidecar.prompt || "Restored Version",
    generatedAt: target.originalGeneratedAt || existingSidecar.generatedAt || new Date().toISOString(),
    restoredAt: new Date().toISOString(),
    restoredFromVersionId: target.versionId,
    restoredFromVersionNumber: target.versionNumber,
    ...(target.model ? { model: target.model } : {}),
    ...(target.provider ? { provider: target.provider } : {}),
    ...(target.imagePreset ? { imagePreset: target.imagePreset } : {}),
    ...(target.locationName ? { locationName: target.locationName } : {}),
    ...(target.beatId ? { beatId: target.beatId } : {}),
    ...(restoredLayers ? { layers: restoredLayers } : {}),
    archiveManifestKey: paths.manifestKey,
    versionCount: updatedListing.versions.length,
    history: lightweightHistory,
  });

  await backend.writeBuffer(
    paths.sidecarMetaKey,
    Buffer.from(JSON.stringify(nextSidecar, null, 2), "utf-8"),
    "application/json",
    "no-cache",
  );

  return {
    liveKey: paths.liveKey,
    liveUrl: `/api/s3/get?key=${encodeURIComponent(paths.liveKey)}`,
    restoredVersion: target,
    backupVersion: backupRes.version,
    restoredLayers,
    versions: updatedListing.versions,
  };
}

/**
 * Deletes an archived version's stored image file (and any archived layer files)
 * and removes its entry from `versions.json` and the live sidecar's summary list.
 */
export async function deleteArchivedAssetVersion(
  backend: ArchiveStorageBackend,
  options: { liveKey: string; versionId: string },
): Promise<{ deleted: boolean; remainingVersions: ArchivedAssetVersion[] }> {
  const paths = getArchivePathsForLiveKey(options.liveKey);
  const versionId = String(options.versionId || "").trim();
  if (!SAFE_VERSION_ID_RE.test(versionId)) {
    throw new Error("Invalid versionId.");
  }

  const listing = await listAssetVersions(backend, paths.liveKey);
  const target = listing.versions.find((v) => v.versionId === versionId);
  if (!target) {
    return { deleted: false, remainingVersions: listing.versions };
  }

  // Delete archived image binary + any archived layer binaries
  await backend.deleteObject(target.archivedKey).catch(() => {});
  if (Array.isArray(target.layers)) {
    for (const snap of target.layers) {
      if (snap.archivedKey) {
        await backend.deleteObject(snap.archivedKey).catch(() => {});
      }
    }
  }

  // Update canonical manifest
  const manifest = await readOrInitManifest(backend, paths.liveKey);
  manifest.versions = manifest.versions.filter(
    (v) => v.versionId !== versionId && v.archivedKey !== target.archivedKey,
  );
  manifest.updatedAt = new Date().toISOString();
  await writeManifest(backend, paths.manifestKey, manifest);

  // Also prune from live sidecar's lightweight history summary if present
  const sidecar = await readJsonSafe(backend, paths.sidecarMetaKey);
  if (sidecar && Array.isArray(sidecar.history)) {
    const nextHistory = sidecar.history.filter(
      (h: any) => h?.versionId !== versionId && normalizeArchiveKey(String(h?.key || "")) !== target.archivedKey,
    );
    const cleanedSidecar = stripEmbeddedImagesFromJson({
      ...sidecar,
      history: nextHistory,
      versionCount: manifest.versions.length,
    });
    await backend.writeBuffer(
      paths.sidecarMetaKey,
      Buffer.from(JSON.stringify(cleanedSidecar, null, 2), "utf-8"),
      "application/json",
      "no-cache",
    );
  }

  const updated = await listAssetVersions(backend, paths.liveKey);
  return { deleted: true, remainingVersions: updated.versions };
}
