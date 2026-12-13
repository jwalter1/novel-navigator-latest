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

async function parseRequiredJson<T = any>(res: Response, fallbackMessage: string): Promise<T> {
  const parsed = await parseJsonSafely<T>(res);
  if (parsed === null) {
    throw new Error(`${fallbackMessage} (unexpected non-JSON response, HTTP ${res.status})`);
  }
  return parsed;
}

export async function generateImage(prompt: string, options: { aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16", signal?: AbortSignal } = {}): Promise<string> {
  console.log("Generating image with prompt via server:", prompt);
  
  if (options.signal?.aborted) {
    throw new Error("Image generation aborted");
  }

  try {
    const res = await fetch('/api/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        aspectRatio: options.aspectRatio || "16:9",
        model: "gemini-3.1-flash-lite-image"
      }),
      signal: options.signal
    });

    if (!res.ok) {
      const errorData = (await parseJsonSafely<{ error?: string; message?: string }>(res)) ?? {
        error: 'Unknown generation error',
      };
      throw new Error(errorData.message || errorData.error || 'Failed to generate image via server.');
    }

    const data = await parseRequiredJson<{ base64?: string }>(
      res,
      'Failed to generate image via server',
    );
    if (!data.base64) {
      throw new Error("No image data in server response.");
    }

    return data.base64;
  } catch (error: any) {
    console.error("Error in generateImage:", error);
    if (error.name === 'AbortError') {
      throw new Error("Image generation aborted");
    }
    throw error;
  }
}

export async function uploadToS3(key: string, base64Data: string, contentType: string = 'image/jpeg'): Promise<string> {
  const res = await fetch('/api/s3/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key,
      base64Data,
      contentType
    })
  });

  if (!res.ok) {
    const errorData = (await parseJsonSafely<{ error?: string }>(res)) ?? { error: 'Unknown error' };
    throw new Error(errorData.error || 'Failed to upload to S3');
  }

  const data = await parseRequiredJson<{ url?: string }>(res, 'Failed to upload to S3');
  if (!data.url) {
    throw new Error('Failed to upload to S3 (missing asset URL)');
  }
  return data.url;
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

/**
 * Enhanced metadata upload that can preserve previous image versions in history
 */
export async function uploadMetadataWithHistory(key: string, newData: any, imageToBackupKey?: string): Promise<string> {
  try {
    // 1. Fetch current metadata
    let currentMetadata = await getS3Metadata(key).catch(() => null);
    if (!currentMetadata || typeof currentMetadata !== 'object') {
      currentMetadata = { history: [] };
    } else if (!currentMetadata.history || !Array.isArray(currentMetadata.history)) {
      currentMetadata.history = [];
    }

    // 2. If an image should be backed up, create a history copy instead of storing base64
    if (imageToBackupKey) {
      try {
        // 1.5. Check if the image to backup actually exists before trying to copy it
        const { exists } = await checkS3Exists(imageToBackupKey);
        if (!exists) {
          console.log(`Skipping backup for ${imageToBackupKey} as it does not exist on S3 yet.`);
          // Merge new data without history since there's nothing to backup
          const finalMetadata = {
            ...newData,
            history: currentMetadata.history
          };
          return await uploadMetadata(key, finalMetadata);
        }

        const timestamp = Date.now();
        const extension = imageToBackupKey.split('.').pop() || 'jpg';
        const historyImageKey = imageToBackupKey.replace(`.${extension}`, `_hist_${timestamp}.${extension}`);
        
        // Use server-side copy to avoid downloading/uploading large base64 data
        await copyS3Object(imageToBackupKey, historyImageKey);
        
        const historyImageUrl = `/api/s3/get?key=${encodeURIComponent(historyImageKey)}`;

        // Only keep the last 10 versions (we can afford more now that they are just URLs)
        const maxHistory = 10;
        const backupEntry = {
          url: historyImageUrl,
          key: historyImageKey,
          timestamp: currentMetadata.timestamp || currentMetadata.generatedAt || new Date().toISOString(),
          prompt: currentMetadata.prompt || 'Previous Generation'
        };
        
        currentMetadata.history = [backupEntry, ...currentMetadata.history].slice(0, maxHistory);
      } catch (backupError) {
        console.warn("Failed to create history backup copy:", backupError);
        // Continue even if backup fails to ensure the main upload proceeds
      }
    }

    // 3. Merge new data with preserved history
    const finalMetadata = {
      ...newData,
      history: currentMetadata.history
    };

    return await uploadMetadata(key, finalMetadata);
  } catch (error) {
    console.warn("Failed to upload metadata with history, falling back to simple upload:", error);
    return await uploadMetadata(key, newData);
  }
}

/**
 * Removes a specific entry from the metadata history array
 */
export async function deleteMetadataHistoryEntry(key: string, historyIndex: number): Promise<void> {
  const metadata = await getS3Metadata(key, Date.now());
  if (!metadata || !metadata.history) {
    throw new Error("No metadata or history found to delete from");
  }

  // Filter out the entry at the given index
  const newHistory = metadata.history.filter((_: any, idx: number) => idx !== historyIndex);
  
  const updatedMetadata = {
    ...metadata,
    history: newHistory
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
