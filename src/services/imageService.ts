import { apiFetch as fetch } from '../lib/apiAuthFetch';

async function parseJsonSafely<T = any>(res: Response): Promise<T | null> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    return null;
  }
  if (
    contentType &&
    !contentType.includes('json') &&
    !trimmed.startsWith('{') &&
    !trimmed.startsWith('[')
  ) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export interface ApiHttpError extends Error {
  status?: number;
  code?: string;
}

function createApiError(message: string, status?: number, code?: string): ApiHttpError {
  const err = new Error(message) as ApiHttpError;
  if (typeof status === 'number') err.status = status;
  if (code) err.code = code;
  return err;
}

async function parseRequiredJson<T = any>(res: Response, fallbackMessage: string): Promise<T> {
  const parsed = await parseJsonSafely<T>(res);
  if (parsed === null) {
    throw createApiError(
      `${fallbackMessage} (unexpected non-JSON response, HTTP ${res.status})`,
      res.status,
    );
  }
  return parsed;
}

export interface ImageReferenceSpec {
  role: "style" | "continuity" | "character";
  label: string;
  description?: string;
  s3Key?: string;
  staticCoverPath?: string;
  base64?: string;
  mimeType?: string;
}

export interface GenerateImageOptions {
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
  provider?: "auto" | "cloudflare" | "gemini" | "meta" | "openai";
  model?: string;
  imageSize?: "1K" | "2K" | "4K";
  quality?: "low" | "medium" | "high";
  previousResponseId?: string;
  referenceImages?: ImageReferenceSpec[];
  signal?: AbortSignal;
}

export interface GenerateImageDetailedResult {
  base64: string;
  provider?: string;
  model?: string;
  responseId?: string;
  appliedReferencesCount?: number;
}

export async function generateImageDetailed(
  prompt: string,
  options: GenerateImageOptions = {},
): Promise<GenerateImageDetailedResult> {
  console.log("Generating image with prompt via server:", prompt);

  if (options.signal?.aborted) {
    throw new Error("Image generation aborted");
  }

  const provider = options.provider || "auto";
  const model =
    options.model ||
    (provider === "gemini" || provider === "auto" ? "gemini-3.1-flash-lite-image" : undefined);

  try {
    const res = await fetch('/api/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        aspectRatio: options.aspectRatio || "16:9",
        provider,
        ...(model ? { model } : {}),
        ...(options.imageSize ? { imageSize: options.imageSize } : {}),
        ...(options.quality ? { quality: options.quality } : {}),
        ...(options.previousResponseId ? { previousResponseId: options.previousResponseId } : {}),
        ...(options.referenceImages && options.referenceImages.length > 0
          ? { referenceImages: options.referenceImages }
          : {}),
      }),
      signal: options.signal
    });

    if (!res.ok) {
      const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
        error: `Image generation failed (HTTP ${res.status})`,
      };
      throw createApiError(
        errorData.message || errorData.error || `Failed to generate image via server (HTTP ${res.status}).`,
        res.status,
        errorData.code,
      );
    }

    const data = await parseRequiredJson<{
      base64?: string;
      provider?: string;
      model?: string;
      responseId?: string;
      appliedReferencesCount?: number;
    }>(
      res,
      'Failed to generate image via server',
    );
    if (!data.base64) {
      throw new Error("No image data in server response.");
    }

    return {
      base64: data.base64,
      provider: data.provider,
      model: data.model,
      responseId: data.responseId,
      appliedReferencesCount: data.appliedReferencesCount,
    };
  } catch (error: any) {
    console.error("Error in generateImageDetailed:", error);
    if (error.name === 'AbortError') {
      throw new Error("Image generation aborted");
    }
    throw error;
  }
}

export async function generateImage(
  prompt: string,
  options: GenerateImageOptions = {},
): Promise<string> {
  const result = await generateImageDetailed(prompt, options);
  return result.base64;
}

export type StageLayerKind = "background" | "foreground" | "object" | "text";

export interface StageImageLayer {
  id: string;
  kind: StageLayerKind;
  label: string;
  s3Key: string;
  assetUrl: string;
  mimeType: string;
  visible: boolean;
  editCount: number;
  lastEditInstruction?: string;
  updatedAt: string;
}

export async function decomposeStageImageLayers(params: {
  baseS3Key: string;
  sourceS3Key?: string;
  sourceBase64?: string;
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
  imageSize?: "1K" | "2K" | "4K";
  locationName?: string;
  visualPrompt?: string;
  includeTextLayer?: boolean;
  signal?: AbortSignal;
}): Promise<{ layers: StageImageLayer[]; model?: string; notes?: string }> {
  const res = await fetch('/api/nano-banana-layers/decompose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: params.signal,
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
      error: `Failed to split stage image into layers (HTTP ${res.status})`,
    };
    throw createApiError(
      errorData.message || errorData.error || `Failed to split stage image into layers (HTTP ${res.status}).`,
      res.status,
      errorData.code,
    );
  }

  const data = await parseRequiredJson<{
    layers?: StageImageLayer[];
    model?: string;
    notes?: string;
  }>(res, 'Failed to split stage image into layers');

  return {
    layers: Array.isArray(data.layers) ? data.layers : [],
    model: data.model,
    notes: data.notes,
  };
}

export async function editStageImageLayer(params: {
  baseS3Key: string;
  layerId: string;
  layerKind: StageLayerKind;
  layerLabel?: string;
  instruction: string;
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
  imageSize?: "1K" | "2K" | "4K";
  scenePrompt?: string;
  layers: StageImageLayer[];
  referenceImages?: ImageReferenceSpec[];
  signal?: AbortSignal;
}): Promise<{
  updatedLayer: StageImageLayer;
  compositeUrl: string;
  model?: string;
  notes?: string;
}> {
  const res = await fetch('/api/nano-banana-layers/edit-layer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: params.signal,
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
      error: `Failed to edit layer (HTTP ${res.status})`,
    };
    throw createApiError(
      errorData.message || errorData.error || `Failed to modify layer (HTTP ${res.status}).`,
      res.status,
      errorData.code,
    );
  }

  const data = await parseRequiredJson<{
    updatedLayer?: StageImageLayer;
    compositeUrl?: string;
    model?: string;
    notes?: string;
  }>(res, 'Failed to modify layer');

  if (!data.updatedLayer || !data.compositeUrl) {
    throw new Error('Server returned incomplete layer edit response.');
  }

  return {
    updatedLayer: data.updatedLayer,
    compositeUrl: data.compositeUrl,
    model: data.model,
    notes: data.notes,
  };
}

export async function compositeStageImageLayers(params: {
  baseS3Key: string;
  layers: StageImageLayer[];
  signal?: AbortSignal;
}): Promise<{ compositeUrl: string }> {
  const res = await fetch('/api/nano-banana-layers/composite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: params.signal,
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
      error: `Failed to composite layers (HTTP ${res.status})`,
    };
    throw createApiError(
      errorData.message || errorData.error || `Failed to composite layers (HTTP ${res.status}).`,
      res.status,
      errorData.code,
    );
  }

  const data = await parseRequiredJson<{ compositeUrl?: string }>(
    res,
    'Failed to composite layers',
  );
  if (!data.compositeUrl) {
    throw new Error('Missing compositeUrl from layer composite response.');
  }
  return { compositeUrl: data.compositeUrl };
}

export type ProgressiveLayerAction =
  | "establish_base"
  | "add_layer"
  | "replace_layer"
  | "remove_layer"
  | "reuse_stack";

export async function executeProgressiveStageLayerStep(params: {
  baseS3Key: string;
  action: Exclude<ProgressiveLayerAction, "reuse_stack">;
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
  imageSize?: "1K" | "2K" | "4K";
  locationName?: string;
  scenePrompt?: string;
  layerId?: string;
  layerKind?: StageLayerKind;
  layerLabel?: string;
  layerPrompt?: string;
  parentLayers?: StageImageLayer[];
  referenceImages?: ImageReferenceSpec[];
  signal?: AbortSignal;
}): Promise<{
  layers: StageImageLayer[];
  compositeUrl: string;
  zeroAiCost?: boolean;
  model?: string;
  notes?: string;
}> {
  const res = await fetch('/api/nano-banana-layers/progressive-step', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: params.signal,
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
      error: `Progressive layer step (${params.action}) failed (HTTP ${res.status})`,
    };
    throw createApiError(
      errorData.message || errorData.error || `Progressive layer step (${params.action}) failed (HTTP ${res.status}).`,
      res.status,
      errorData.code,
    );
  }

  const data = await parseRequiredJson<{
    layers?: StageImageLayer[];
    compositeUrl?: string;
    zeroAiCost?: boolean;
    model?: string;
    notes?: string;
  }>(res, 'Progressive layer step failed');

  if (!data.compositeUrl) {
    throw new Error('Missing compositeUrl from progressive layer step response.');
  }

  return {
    layers: Array.isArray(data.layers) ? data.layers : [],
    compositeUrl: data.compositeUrl,
    zeroAiCost: Boolean(data.zeroAiCost),
    model: data.model,
    notes: data.notes,
  };
}

export async function reviewAndAutoFixStageBeatWithDirector(params: {
  baseS3Key: string;
  locationName: string;
  plotPoint?: string;
  focalVisuals?: string;
  scenePrompt?: string;
  autoFix?: boolean;
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
  imageSize?: "1K" | "2K" | "4K";
  layers: StageImageLayer[];
  referenceImages?: ImageReferenceSpec[];
  signal?: AbortSignal;
}): Promise<{
  passed: boolean;
  critique: string;
  autoFixed: boolean;
  fixedLayerId?: string;
  fixInstruction?: string;
  layers: StageImageLayer[];
  compositeUrl: string;
}> {
  const res = await fetch('/api/nano-banana-layers/director-qa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: params.signal,
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string; code?: string }>(res)) ?? {
      error: `Director Visual QA failed (HTTP ${res.status})`,
    };
    throw createApiError(
      errorData.message || errorData.error || `Director Visual QA failed (HTTP ${res.status}).`,
      res.status,
      errorData.code,
    );
  }

  const data = await parseRequiredJson<{
    passed?: boolean;
    critique?: string;
    autoFixed?: boolean;
    fixedLayerId?: string;
    fixInstruction?: string;
    layers?: StageImageLayer[];
    compositeUrl?: string;
  }>(res, 'Director Visual QA failed');

  return {
    passed: Boolean(data.passed),
    critique: String(data.critique || ''),
    autoFixed: Boolean(data.autoFixed),
    fixedLayerId: data.fixedLayerId,
    fixInstruction: data.fixInstruction,
    layers: Array.isArray(data.layers) ? data.layers : params.layers,
    compositeUrl: data.compositeUrl || `/api/s3/get?key=${encodeURIComponent(params.baseS3Key)}`,
  };
}

export interface ArchivedAssetLayerSnapshot {
  id: string;
  kind: StageLayerKind;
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

export interface ListAssetVersionsResponse {
  liveKey: string;
  archiveDir: string;
  manifestKey: string;
  versions: ArchivedAssetVersion[];
}

export interface RestoreAssetVersionResponse {
  liveKey: string;
  liveUrl: string;
  restoredVersion: ArchivedAssetVersion;
  backupVersion?: ArchivedAssetVersion;
  restoredLayers?: StageImageLayer[];
  versions: ArchivedAssetVersion[];
}

/**
 * Returns true if an S3 key belongs to the dedicated version archive namespace,
 * legacy history backups, or internal layer cutouts (must never be mixed with active live assets).
 */
export function isArchivedOrInternalKey(rawKey: string | undefined | null): boolean {
  const key = String(rawKey || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .toLowerCase();
  if (!key) return true;
  return (
    key.startsWith("_archive/") ||
    key.includes("/_archive/") ||
    key.includes("_hist_") ||
    key.includes("_history") ||
    key.includes("_layers/")
  );
}

export async function uploadToS3(
  key: string,
  base64Data: string,
  contentType: string = 'image/jpeg',
  options?: { archiveReason?: string; skipAutoArchive?: boolean },
): Promise<string> {
  const res = await fetch('/api/s3/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key,
      base64Data,
      contentType,
      ...(options?.archiveReason ? { archiveReason: options.archiveReason } : {}),
      ...(options?.skipAutoArchive ? { skipAutoArchive: true } : {}),
    })
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {
      error: `Failed to upload to S3 (HTTP ${res.status})`,
    };
    throw createApiError(errorData.message || errorData.error || `Failed to upload to S3 (HTTP ${res.status})`, res.status);
  }

  const data = await parseRequiredJson<{ url?: string }>(res, 'Failed to upload to S3');
  if (!data.url) {
    throw new Error('Failed to upload to S3 (missing asset URL)');
  }
  return data.url;
}

export async function listAssetVersions(liveKey: string): Promise<ListAssetVersionsResponse> {
  const res = await fetch(`/api/s3/versions?key=${encodeURIComponent(liveKey)}&t=${Date.now()}`);
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {};
    throw createApiError(
      errorData.message || errorData.error || `Failed to list archived versions (HTTP ${res.status})`,
      res.status,
    );
  }
  const data = await parseRequiredJson<Partial<ListAssetVersionsResponse>>(
    res,
    'Failed to list archived versions',
  );
  return {
    liveKey: data.liveKey || liveKey,
    archiveDir: data.archiveDir || '',
    manifestKey: data.manifestKey || '',
    versions: Array.isArray(data.versions) ? data.versions : [],
  };
}

export async function archiveAssetVersion(
  liveKey: string,
  options?: { reason?: string; forceArchive?: boolean; metadata?: Record<string, any> },
): Promise<{ archived: boolean; version?: ArchivedAssetVersion; manifestKey?: string; totalVersions?: number }> {
  const res = await fetch('/api/s3/archive-version', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: liveKey,
      ...(options?.reason ? { reason: options.reason } : {}),
      ...(options?.forceArchive ? { forceArchive: true } : {}),
      ...(options?.metadata ? { metadata: options.metadata } : {}),
    }),
  });
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {};
    throw createApiError(
      errorData.message || errorData.error || `Failed to archive image version (HTTP ${res.status})`,
      res.status,
    );
  }
  const data = await parseRequiredJson<{
    archived?: boolean;
    version?: ArchivedAssetVersion;
    manifestKey?: string;
    totalVersions?: number;
  }>(res, 'Failed to archive image version');
  return {
    archived: Boolean(data.archived),
    version: data.version,
    manifestKey: data.manifestKey,
    totalVersions: data.totalVersions,
  };
}

export async function restoreAssetVersion(
  liveKey: string,
  versionId: string,
): Promise<RestoreAssetVersionResponse> {
  const res = await fetch('/api/s3/restore-version', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveKey, versionId }),
  });
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {};
    throw createApiError(
      errorData.message || errorData.error || `Failed to restore archived version (HTTP ${res.status})`,
      res.status,
    );
  }
  const data = await parseRequiredJson<RestoreAssetVersionResponse>(
    res,
    'Failed to restore archived version',
  );
  return {
    ...data,
    versions: Array.isArray(data.versions) ? data.versions : [],
  };
}

export async function deleteAssetVersion(
  liveKey: string,
  versionId: string,
): Promise<{ deleted: boolean; remainingVersions: ArchivedAssetVersion[] }> {
  const res = await fetch('/api/s3/versions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveKey, versionId }),
  });
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {};
    throw createApiError(
      errorData.message || errorData.error || `Failed to delete archived version (HTTP ${res.status})`,
      res.status,
    );
  }
  const data = await parseRequiredJson<{
    deleted?: boolean;
    remainingVersions?: ArchivedAssetVersion[];
  }>(res, 'Failed to delete archived version');
  return {
    deleted: Boolean(data.deleted),
    remainingVersions: Array.isArray(data.remainingVersions) ? data.remainingVersions : [],
  };
}

export async function checkS3Exists(key: string): Promise<{ exists: boolean, url?: string }> {
  const res = await fetch(`/api/s3/exists?key=${encodeURIComponent(key)}`);
  if (!res.ok) return { exists: false };
  const data = await parseJsonSafely<{ exists?: boolean; url?: string }>(res);
  return data ? { exists: Boolean(data.exists), url: data.url } : { exists: false };
}

export async function listS3Objects(prefix: string): Promise<any[]> {
  const res = await fetch(`/api/s3/list?prefix=${encodeURIComponent(prefix)}`);
  if (!res.ok) throw new Error('Failed to list S3 objects');
  const data = await parseRequiredJson<{ items?: any[] }>(res, 'Failed to list S3 objects');
  return data.items || [];
}

export async function deleteS3Object(key: string): Promise<boolean> {
  const res = await fetch('/api/s3/delete', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key })
  });
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string }>(res)) ?? {};
    throw new Error(errorData.error || 'Failed to delete from S3');
  }
  return true;
}

export async function copyS3Object(sourceKey: string, destinationKey: string): Promise<boolean> {
  const res = await fetch('/api/s3/copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceKey, destinationKey })
  });
  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string }>(res)) ?? {};
    throw new Error(errorData.error || 'Failed to copy S3 object');
  }
  return true;
}

export async function getS3AssetBase64(key: string): Promise<{ base64: string, contentType: string } | null> {
  try {
    const res = await fetch(`/api/s3/get-base64?key=${encodeURIComponent(key)}&t=${Date.now()}`);
    if (!res.ok) return null;
    const data = await parseJsonSafely<{ base64?: string; contentType?: string }>(res);
    if (!data?.base64) return null;
    return { base64: data.base64, contentType: data.contentType || 'application/octet-stream' };
  } catch (error) {
    console.error("Failed to fetch asset base64:", error);
    return null;
  }
}

export async function uploadMetadata(key: string, data: any): Promise<string> {
  const res = await fetch(`/api/s3/put-object-post`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, data, contentType: 'application/json' })
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {
      error: `Failed to upload JSON to S3 (HTTP ${res.status})`,
    };
    throw new Error(errorData.message || errorData.error || 'Failed to upload JSON to S3');
  }

  const result = await parseRequiredJson<{ url?: string }>(
    res,
    'Failed to upload JSON to S3',
  );
  return result.url || `/api/s3/get?key=${encodeURIComponent(key)}`;
}

function sanitizeHistorySummaryEntry(entry: any): Record<string, any> | null {
  if (!entry || typeof entry !== 'object') return null;
  const key = typeof entry.key === 'string' ? entry.key.trim() : '';
  const url = typeof entry.url === 'string' ? entry.url.trim() : '';
  // Never persist raw base64 blobs inside JSON metadata files
  if (!key && (!url || url.startsWith('data:'))) return null;
  return {
    ...(entry.versionId ? { versionId: entry.versionId } : {}),
    ...(typeof entry.versionNumber === 'number' ? { versionNumber: entry.versionNumber } : {}),
    key: key || undefined,
    url: url || (key ? `/api/s3/get?key=${encodeURIComponent(key)}` : undefined),
    timestamp: entry.timestamp || entry.archivedAt || new Date().toISOString(),
    ...(entry.archivedAt ? { archivedAt: entry.archivedAt } : {}),
    ...(entry.reason ? { reason: entry.reason } : {}),
    ...(entry.model ? { model: entry.model } : {}),
    prompt: typeof entry.prompt === 'string' ? entry.prompt.slice(0, 1200) : 'Previous Generation',
  };
}

/**
 * Enhanced metadata upload backed by the dedicated `/_archive/...` versioned
 * image repository. Never embeds base64 image data inside `.json` files and
 * never writes `_hist_` files into active stage asset folders.
 */
export async function uploadMetadataWithHistory(
  key: string,
  newData: any,
  imageToBackupKey?: string,
  options?: { alreadyArchived?: boolean; archiveReason?: string },
): Promise<string> {
  try {
    // 1. Fetch current metadata and strip any legacy base64 blobs from history entries
    const currentMetadata = (await getS3Metadata(key).catch(() => null)) || {};
    const existingHistory: any[] = Array.isArray(currentMetadata.history)
      ? currentMetadata.history.map(sanitizeHistorySummaryEntry).filter(Boolean)
      : [];

    let archiveManifestKey: string | undefined =
      typeof currentMetadata.archiveManifestKey === 'string'
        ? currentMetadata.archiveManifestKey
        : undefined;
    let nextHistory = existingHistory;

    // 2. Archive previous live image into `/_archive/...` if not already archived on the server
    if (imageToBackupKey) {
      try {
        if (!options?.alreadyArchived) {
          const archiveRes = await archiveAssetVersion(imageToBackupKey, {
            reason: options?.archiveReason || 'metadata-pre-overwrite',
            metadata: {
              prompt: currentMetadata.prompt,
              model: currentMetadata.model,
              provider: currentMetadata.provider,
              imagePreset: currentMetadata.imagePreset,
              locationName: currentMetadata.locationName,
              beatId: currentMetadata.beatId,
            },
          });
          if (archiveRes.manifestKey) {
            archiveManifestKey = archiveRes.manifestKey;
          }
        }

        // Sync lightweight archive summary (keys/URLs/versionIds only — ZERO base64)
        const listing = await listAssetVersions(imageToBackupKey).catch(() => null);
        if (listing) {
          if (listing.manifestKey) archiveManifestKey = listing.manifestKey;
          if (listing.versions.length > 0) {
            nextHistory = listing.versions.slice(0, 25).map((v) => ({
              versionId: v.versionId,
              versionNumber: v.versionNumber,
              url: v.archivedUrl,
              key: v.archivedKey,
              timestamp: v.originalGeneratedAt || v.archivedAt,
              archivedAt: v.archivedAt,
              reason: v.reason,
              ...(v.model ? { model: v.model } : {}),
              prompt: v.prompt || 'Archived Version',
            }));
          }
        }
      } catch (backupError) {
        console.warn("Failed to sync archive version manifest:", backupError);
      }
    }

    // 3. Merge new metadata with lightweight, base64-free archive pointer & summary
    const finalMetadata = {
      ...newData,
      ...(archiveManifestKey ? { archiveManifestKey } : {}),
      versionCount: nextHistory.length,
      history: nextHistory,
    };

    return await uploadMetadata(key, finalMetadata);
  } catch (error) {
    console.warn("Failed to upload metadata with history, falling back to simple upload:", error);
    return await uploadMetadata(key, newData);
  }
}

/**
 * Removes a specific entry from the metadata history array (and deletes its archived image if versioned)
 */
export async function deleteMetadataHistoryEntry(key: string, historyIndex: number): Promise<void> {
  const metadata = await getS3Metadata(key, Date.now());
  if (!metadata || !Array.isArray(metadata.history)) {
    throw new Error("No metadata or history found to delete from");
  }

  const targetEntry = metadata.history[historyIndex];
  const liveImageKey = key.replace(/\.json$/i, '.jpg');
  if (targetEntry?.versionId) {
    await deleteAssetVersion(liveImageKey, targetEntry.versionId).catch((err) => {
      console.warn("Failed to delete version from archive store:", err);
    });
  }

  // Filter out the entry at the given index
  const newHistory = metadata.history
    .filter((_: any, idx: number) => idx !== historyIndex)
    .map(sanitizeHistorySummaryEntry)
    .filter(Boolean);

  const updatedMetadata = {
    ...metadata,
    versionCount: newHistory.length,
    history: newHistory,
  };

  await uploadMetadata(key, updatedMetadata);
}

export async function getS3Metadata(key: string, cacheBuster?: number): Promise<any | null> {
  try {
    const dTime = cacheBuster || Date.now();
    const res = await fetch(`/api/s3/get?key=${encodeURIComponent(key)}&t=${dTime}`);
    if (!res.ok) return null;
    return await parseJsonSafely(res);
  } catch (error: any) {
    if (error && error.message === 'Failed to fetch') {
      // Ignore network errors likely caused by page unloads or cancelled requests
      return null;
    }
    console.error("Failed to fetch metadata:", error);
    return null;
  }
}
