import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { getFromCache, saveToCache } from "./cacheService";
import { loadAllVoiceAssignments, loadNovelVoiceAssignments } from "./voiceService";
import { NOVEL_VOICE_ASSIGNMENTS, DEFAULT_NARRATOR_VOICE } from "../data/voiceAssignments";
import { auth } from "../firebase";
import { prepareClientTtsText } from "../lib/ttsTextSanitizer";
import { MEMORY_BUDGET } from "../lib/memoryBudget";

// Simple hash function for long text keys
export function hashString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
}

export type VoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' | 'Algieba' | 'Algenib' | 'Dipper' | 'ElevenLabs';

export const AVAILABLE_VOICES: VoiceName[] = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr', 'Algieba', 'Algenib', 'Dipper', 'ElevenLabs'];

export const GOOGLE_FALLBACK_VOICES: VoiceName[] = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr', 'Algieba', 'Algenib', 'Dipper'];

const VOICE_CONFIG_CACHE: Record<string, any> = {};
const IN_FLIGHT_VOICE_CONFIG = new Map<string, Promise<any>>();

export const ELEVENLABS_MIN_SPEED = 0.7;
export const ELEVENLABS_MAX_SPEED = 1.2;

export function clampElevenLabsSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 1.0;
  return (
    Math.round(
      Math.min(ELEVENLABS_MAX_SPEED, Math.max(ELEVENLABS_MIN_SPEED, speed)) * 100,
    ) / 100
  );
}

export function computeResidualPlaybackRate(
  targetSpeed: number,
  appliedApiSpeed: number,
): number {
  const safeTarget =
    Number.isFinite(targetSpeed) && targetSpeed > 0 ? targetSpeed : 1.0;
  const safeApplied =
    Number.isFinite(appliedApiSpeed) && appliedApiSpeed > 0
      ? appliedApiSpeed
      : 1.0;
  if (Math.abs(safeTarget - safeApplied) < 0.005) return 1.0;
  return Math.round((safeTarget / safeApplied) * 1000) / 1000;
}

export interface GeneratedSpeechResult {
  audio: string | null;
  playbackRate: number;
  appliedApiSpeed: number;
  skippedSilent?: boolean;
  predecodedBlobUrl?: string;
}

interface MemoryAudioEntry {
  blob: Blob;
  blobUrl: string;
}

const MAX_MEMORY_AUDIO_ENTRIES = MEMORY_BUDGET.maxMemoryAudioEntries;
const MEMORY_AUDIO_CACHE = new Map<string, MemoryAudioEntry>();
const IN_FLIGHT_TTS = new Map<string, Promise<GeneratedSpeechResult>>();

function isMp3Bytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 3) return false;
  // MPEG frame sync (0xFF 0xE0..0xFF) or ID3 tag ("ID3")
  return (
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) ||
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)
  );
}

function isWavBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  // "RIFF" ... "WAVE"
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  );
}

function isHtmlPayloadBytes(bytes: Uint8Array): boolean {
  let i = 0;
  while (i < bytes.byteLength && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i++;
  }
  if (i >= bytes.byteLength || bytes[i] !== 0x3c) return false; // '<'
  const preview = new TextDecoder().decode(bytes.subarray(i, Math.min(bytes.byteLength, i + 32))).toLowerCase();
  return preview.startsWith('<!doctype') || preview.startsWith('<html') || preview.startsWith('<head') || preview.startsWith('<body');
}

function isHtmlResponseHeader(response: Response): boolean {
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/html') || ct.includes('application/xhtml');
}

function looksLikeHtmlText(text: string): boolean {
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<');
}

interface ParsedTtsResponse {
  response: Response;
  data: any | null;
  isHtml: boolean;
  parseError?: string;
}

const TTS_PROXY_RETRY_DELAYS_MS = [600, 1400];
const TTS_RETRIABLE_STATUSES = new Set([502, 503, 504]);

async function postTtsJsonWithRetry(
  url: string,
  payload: Record<string, unknown>,
): Promise<ParsedTtsResponse> {
  let lastResult: ParsedTtsResponse | null = null;
  for (let attempt = 0; attempt <= TTS_PROXY_RETRY_DELAYS_MS.length; attempt++) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const rawText = await response.text();
    const headerIsHtml = isHtmlResponseHeader(response);
    let data: any | null = null;
    let isHtml = headerIsHtml;
    let parseError: string | undefined;

    if (!headerIsHtml && rawText.trim().length > 0) {
      try {
        data = JSON.parse(rawText);
      } catch (err: any) {
        isHtml = looksLikeHtmlText(rawText);
        parseError = err?.message || 'Invalid JSON response';
      }
    } else if (headerIsHtml) {
      parseError = 'Received HTML instead of JSON from TTS endpoint';
    }

    lastResult = { response, data, isHtml, parseError };

    const shouldRetry =
      attempt < TTS_PROXY_RETRY_DELAYS_MS.length &&
      (isHtml || TTS_RETRIABLE_STATUSES.has(response.status));

    if (!shouldRetry) {
      return lastResult;
    }

    await new Promise<void>((resolve) =>
      setTimeout(resolve, TTS_PROXY_RETRY_DELAYS_MS[attempt]),
    );
  }

  return lastResult!;
}

function base64ToPlayableBlob(base64Data: string): Blob {
  const binaryString = window.atob(base64Data);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const isMp3 =
    base64Data.startsWith('//O') ||
    base64Data.startsWith('SUQz') ||
    isMp3Bytes(bytes);
  if (isMp3) {
    return new Blob([bytes], { type: 'audio/mpeg' });
  }
  if (base64Data.startsWith('UklGR') || isWavBytes(bytes)) {
    return new Blob([bytes], { type: 'audio/wav' });
  }
  return createWavBlob(bytes, 24000);
}

function bytesToPlayableBlob(bytes: Uint8Array): Blob {
  if (isMp3Bytes(bytes)) {
    return new Blob([bytes], { type: 'audio/mpeg' });
  }
  if (isWavBytes(bytes)) {
    return new Blob([bytes], { type: 'audio/wav' });
  }
  return createWavBlob(bytes, 24000);
}

function revokeIfNotPlaying(blobUrl?: string) {
  if (!blobUrl || typeof URL === 'undefined') return;
  if (
    (sharedAudioElement && sharedAudioElement.src === blobUrl) ||
    (standbyAudioElement && standbyAudioElement.src === blobUrl)
  ) {
    return;
  }
  try {
    URL.revokeObjectURL(blobUrl);
  } catch {
    // Ignore revoke errors
  }
}

function getMemoryAudioEntry(cacheKey: string): MemoryAudioEntry | null {
  const existing = MEMORY_AUDIO_CACHE.get(cacheKey);
  if (!existing) return null;
  MEMORY_AUDIO_CACHE.delete(cacheKey);
  MEMORY_AUDIO_CACHE.set(cacheKey, existing);
  return existing;
}

function setMemoryAudioBlob(cacheKey: string, blob: Blob): string | undefined {
  if (typeof window === 'undefined' || typeof URL === 'undefined') {
    return undefined;
  }
  const prev = MEMORY_AUDIO_CACHE.get(cacheKey);
  if (prev) {
    MEMORY_AUDIO_CACHE.delete(cacheKey);
    revokeIfNotPlaying(prev.blobUrl);
  }
  const blobUrl = URL.createObjectURL(blob);
  MEMORY_AUDIO_CACHE.set(cacheKey, { blob, blobUrl });

  while (MEMORY_AUDIO_CACHE.size > MAX_MEMORY_AUDIO_ENTRIES) {
    const oldest = MEMORY_AUDIO_CACHE.keys().next().value;
    if (!oldest) break;
    const evicted = MEMORY_AUDIO_CACHE.get(oldest);
    MEMORY_AUDIO_CACHE.delete(oldest);
    if (evicted) {
      revokeIfNotPlaying(evicted.blobUrl);
    }
  }
  return blobUrl;
}

function setMemoryAudioFromBase64(cacheKey: string, base64Data: string): { blob: Blob; blobUrl?: string } {
  const blob = base64ToPlayableBlob(base64Data);
  const blobUrl = setMemoryAudioBlob(cacheKey, blob);
  return { blob, blobUrl };
}

export function clearVoiceConfigCache(novelId?: string) {
  if (novelId) {
    delete VOICE_CONFIG_CACHE[novelId];
    for (const k of Array.from(IN_FLIGHT_VOICE_CONFIG.keys())) {
      if (k.startsWith(`${novelId}-`)) {
        IN_FLIGHT_VOICE_CONFIG.delete(k);
      }
    }
  } else {
    for (const key in VOICE_CONFIG_CACHE) {
      delete VOICE_CONFIG_CACHE[key];
    }
    IN_FLIGHT_VOICE_CONFIG.clear();
  }
}

// Deprecated flat constants (exported for backwards compatibility if needed elsewhere, but empty/unused internally here)
export const ELEVENLABS_VOICES: Record<string, string> = {}; 
export const CHARACTER_VOICES: Record<string, VoiceName> = {}; 

export async function generateSpeechDetailed(
  text: string, 
  characterId?: string, 
  voiceOverride?: VoiceName, 
  force = false, 
  novelId?: string, 
  gender?: 'male' | 'female', 
  customVoiceId?: string,
  onGenerationStart?: (service: 'ElevenLabs' | 'Gemini' | 'Cache') => void,
  assetFilter: string = 'abridged',
  targetSpeed: number = 1.0,
  audioTag?: string,
  options?: { cacheOnly?: boolean }
): Promise<GeneratedSpeechResult> {
  const safeTargetSpeed =
    Number.isFinite(targetSpeed) && targetSpeed > 0 ? targetSpeed : 1.0;
  const preparedText = prepareClientTtsText(text, audioTag);
  if (!preparedText.speakable) {
    return {
      audio: null,
      appliedApiSpeed: 1.0,
      playbackRate: safeTargetSpeed,
      skippedSilent: true,
    };
  }
  const { cleanTag, taggedText, plainText } = preparedText;

  try {
    const charId = characterId || "narrator";
    
    // Get assignment from our new hierarchical structure
    const novelAssignments = novelId ? NOVEL_VOICE_ASSIGNMENTS[novelId] : undefined;
    const assignment = (novelAssignments && novelAssignments[charId]) || (charId === "narrator" ? DEFAULT_NARRATOR_VOICE : undefined);
    
    const voiceName = voiceOverride || assignment?.voiceProvider || "ElevenLabs";
    const tone = assignment?.tone || "neutral";
    
    let actualVoiceId = customVoiceId || "";
    
    if (voiceName === 'ElevenLabs' && !actualVoiceId) {
      if (novelId) {
        const configCacheKey = `${novelId}-${assetFilter}`;
        if (!VOICE_CONFIG_CACHE[configCacheKey]) {
          let pendingConfig = IN_FLIGHT_VOICE_CONFIG.get(configCacheKey);
          if (!pendingConfig) {
            pendingConfig = (async () => {
              const localAssignments = await loadNovelVoiceAssignments(novelId, assetFilter);
              if (localAssignments) {
                VOICE_CONFIG_CACHE[configCacheKey] = localAssignments;
              } else {
                const allConfigs = await loadAllVoiceAssignments();
                VOICE_CONFIG_CACHE[configCacheKey] = allConfigs ? allConfigs[novelId] : {};
              }
              return VOICE_CONFIG_CACHE[configCacheKey];
            })().finally(() => {
              IN_FLIGHT_VOICE_CONFIG.delete(configCacheKey);
            });
            IN_FLIGHT_VOICE_CONFIG.set(configCacheKey, pendingConfig);
          }
          await pendingConfig;
        }
        actualVoiceId = VOICE_CONFIG_CACHE[configCacheKey]?.[charId]?.voiceId;
      }
      if (!actualVoiceId) {
        actualVoiceId = assignment?.voiceId || (NOVEL_VOICE_ASSIGNMENTS[novelId || ''] || {})[charId]?.voiceId;
      }
      if (!actualVoiceId) {
        if (gender === 'male') {
          actualVoiceId = "VzzQxirNxoUBjt9JX9x1"; // Default Male
        } else if (gender === 'female') {
          actualVoiceId = "5l5f8iK3YPeGga21rQIX"; // Default Female
        } else {
          actualVoiceId = DEFAULT_NARRATOR_VOICE.voiceId || "VzzQxirNxoUBjt9JX9x1";
        }
      }
    }

    const cacheIdentifier = actualVoiceId || voiceName;
    // eleven_v4 renders at 1.0x (voice_settings.speed is not supported on v4);
    // reading speed and narrator boost are applied client-side via HTMLAudioElement.playbackRate.
    const requestedElevenLabsApiSpeed = 1.0;
    const speedSuffix = '';

    const defaultCacheKey = `${novelId || 'global'}:${charId}:${cacheIdentifier}:${taggedText}`;
    const cacheKey = speedSuffix
      ? `${novelId || 'global'}:${charId}:${cacheIdentifier}${speedSuffix}:${taggedText}`
      : defaultCacheKey;
    
    // Fast synchronous in-memory hit for preloaded blocks
    if (!force) {
      const memEntry = getMemoryAudioEntry(cacheKey);
      if (memEntry) {
        if (onGenerationStart) onGenerationStart('Cache');
        return {
          audio: memEntry.blobUrl,
          appliedApiSpeed: requestedElevenLabsApiSpeed,
          playbackRate: computeResidualPlaybackRate(safeTargetSpeed, requestedElevenLabsApiSpeed),
          predecodedBlobUrl: memEntry.blobUrl,
        };
      }
      const inFlight = IN_FLIGHT_TTS.get(cacheKey);
      if (inFlight) {
        const sharedResult = await inFlight;
        if (sharedResult.audio && onGenerationStart) {
          onGenerationStart('Cache');
        }
        return sharedResult;
      }
    }

    const defaultDocId = `${charId}_${cacheIdentifier}_${hashString(taggedText)}`;
    const docId = `${charId}_${cacheIdentifier}${speedSuffix}_${hashString(taggedText)}`;

    const prefix = novelId ? `novels/${novelId}/audio/` : 'audio/';
    const defaultS3Key = `${prefix}${defaultDocId}.pcm`;
    const s3Key = `${prefix}${docId}.pcm`;

    const checkCachedOrS3Audio = async (
      targetCacheKey: string,
      targetS3Key: string,
      targetDocId: string,
    ): Promise<{ blobUrl: string } | null> => {
      // 1. Check local IndexedDB cache (supports both native Blobs and legacy base64 strings)
      const cachedAudio = await getFromCache('audio', targetCacheKey);
      if (cachedAudio) {
        if (cachedAudio instanceof Blob && cachedAudio.size > 0) {
          const blobUrl = setMemoryAudioBlob(targetCacheKey, cachedAudio);
          if (blobUrl) return { blobUrl };
        } else if (typeof cachedAudio === 'string' && cachedAudio.length > 0) {
          const { blob, blobUrl } = setMemoryAudioFromBase64(targetCacheKey, cachedAudio);
          // Opportunistically upgrade legacy base64 IDB record to native Blob
          void saveToCache('audio', targetCacheKey, blob).catch(() => {});
          if (blobUrl) return { blobUrl };
        }
      }

      // 2. Single-roundtrip S3 fetch (stores raw Blob directly — zero base64 encoding!)
      try {
        const audioResponse = await fetch(`/api/s3/get?key=${encodeURIComponent(targetS3Key)}`);
        if (audioResponse.ok && !isHtmlResponseHeader(audioResponse)) {
          const arrayBuffer = await audioResponse.arrayBuffer();
          const bytes = new Uint8Array(arrayBuffer);
          if (bytes.byteLength > 0 && !isHtmlPayloadBytes(bytes)) {
            const blob = bytesToPlayableBlob(bytes);
            const blobUrl = setMemoryAudioBlob(targetCacheKey, blob);
            // Persist native Blob to IndexedDB without blocking playback startup
            void saveToCache('audio', targetCacheKey, blob).catch(() => {});
            if (blobUrl) return { blobUrl };
          }
        } else if (audioResponse.status !== 404 && audioResponse.ok) {
          console.warn(`S3 Proxy Get returned HTML instead of audio for ${targetDocId}`);
        } else if (audioResponse.status !== 404) {
          console.warn(`S3 Proxy Get failed for ${targetDocId}:`, audioResponse.status);
        }
      } catch (e) {
        console.error("Error checking S3 for audio:", e);
      }

      return null;
    };

    const persistAudio = async (
      targetCacheKey: string,
      targetS3Key: string,
      base64Data: string,
      alreadyCachedInS3 = false,
    ): Promise<string | undefined> => {
      const { blob, blobUrl } = setMemoryAudioFromBase64(targetCacheKey, base64Data);
      void saveToCache('audio', targetCacheKey, blob).catch(() => {});

      // Server-side TTS routes persist generated audio directly to S3 (write-once for non-admins).
      // Only fall back to client upload for administrator if server did not already cache it.
      if (alreadyCachedInS3) return blobUrl;
      const isAdmin =
        auth.currentUser?.email?.toLowerCase() === "jwalter1@gmail.com";
      if (!isAdmin) return blobUrl;

      void (async () => {
        try {
          console.log(`[TTS] Uploading generated audio to S3: ${targetS3Key}`);
          const s3Res = await fetch('/api/s3/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              key: targetS3Key,
              base64Data,
              contentType: 'application/octet-stream'
            })
          });
          if (!s3Res.ok) {
            const errorData = await s3Res.json().catch(() => ({ error: 'Unknown error' }));
            console.error(`[TTS] S3 Audio Upload failed: ${s3Res.status}`, errorData);
          } else {
            console.log(`[TTS] S3 Audio Upload successful`);
          }
        } catch (s3Error: any) {
          console.error(`[TTS] Failed to connect to S3 upload endpoint:`, s3Error.message);
        }
      })();
      return blobUrl;
    };

    const executeGeneration = async (): Promise<GeneratedSpeechResult> => {
      if (!force) {
        const cached = await checkCachedOrS3Audio(cacheKey, s3Key, docId);
        if (cached) {
          if (onGenerationStart) onGenerationStart('Cache');
          return {
            audio: cached.blobUrl,
            appliedApiSpeed: requestedElevenLabsApiSpeed,
            playbackRate: computeResidualPlaybackRate(safeTargetSpeed, requestedElevenLabsApiSpeed),
            predecodedBlobUrl: cached.blobUrl,
          };
        }
        if (options?.cacheOnly) {
          return {
            audio: null,
            appliedApiSpeed: requestedElevenLabsApiSpeed,
            playbackRate: computeResidualPlaybackRate(safeTargetSpeed, requestedElevenLabsApiSpeed),
          };
        }
      }

      // Prefix the text with a style instruction for the Gemini TTS fallback
      const geminiDeliveryMap: Record<string, string> = {
        whispers: 'whispering softly',
        shouts: 'shouting forcefully',
        sighs: 'with a weary sigh',
        'soft chuckle': 'with a soft chuckle',
        laughs: 'laughing lightly',
        gasps: 'with a startled gasp',
        dryly: 'in a dry, wry tone',
      };
      const geminiStyle = cleanTag
        ? geminiDeliveryMap[cleanTag.toLowerCase()] || `in a ${cleanTag} tone`
        : `in a ${tone} tone`;
      const styledText = `Say this ${geminiStyle} with an American accent: ${plainText}`;
    
      let base64Audio: string | undefined;
      let voiceToUseForGemini = voiceName === 'ElevenLabs' ? 'Zephyr' : voiceName;

      if (voiceName === 'ElevenLabs') {
        const voiceId = actualVoiceId;
        console.log(`[TTS] Requesting ElevenLabs proxy (eleven_v4) for voiceId: ${voiceId}${cleanTag ? ` [tag: ${cleanTag}]` : ''}`);
        if (onGenerationStart) onGenerationStart('ElevenLabs');
        try {
          const { response, data, isHtml, parseError } = await postTtsJsonWithRetry(
            '/api/tts/elevenlabs',
            {
              text: taggedText,
              voiceId,
              novelId,
              characterId: charId,
              force,
            },
          );

          if (response.ok && data && !isHtml) {
            if (data.skippedSilent) {
              return {
                audio: null,
                appliedApiSpeed: 1.0,
                playbackRate: safeTargetSpeed,
                skippedSilent: true,
              };
            }
            base64Audio = data.base64Data;
            console.log(`[TTS] ElevenLabs proxy successful, received ${base64Audio?.length || 0} bytes`);
            if (base64Audio) {
              const predecodedBlobUrl = await persistAudio(cacheKey, s3Key, base64Audio, Boolean(data.cachedInS3));
              return {
                audio: base64Audio,
                appliedApiSpeed: requestedElevenLabsApiSpeed,
                playbackRate: computeResidualPlaybackRate(safeTargetSpeed, requestedElevenLabsApiSpeed),
                predecodedBlobUrl,
              };
            }
          } else {
            const errorData = data && typeof data === 'object' ? data : {};
            const errorMessage = isHtml
              ? "TTS service temporarily unavailable (server reconnecting)"
              : errorData.message || parseError || "ElevenLabs request failed";

            if (response.status === 429 && errorData?.error === "DAILY_QUOTA_EXCEEDED") {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('tts-warning', {
                  detail: { message: errorMessage }
                }));
              }
              return {
                audio: null,
                appliedApiSpeed: 1.0,
                playbackRate: safeTargetSpeed,
              };
            }

            console.warn(`[TTS] ElevenLabs fallback initiated (status ${response.status}):`, errorMessage);
            
            voiceToUseForGemini = 'Algieba';
            
            let friendlyError = "ElevenLabs fell back to Gemini.";
            if (isHtml) {
              friendlyError = "Audio service is reconnecting. Falling back to Gemini (Algieba).";
            } else if (
              response.status === 401 || 
              (errorData.error && String(errorData.error).toLowerCase().includes("invalid")) ||
              (errorMessage && errorMessage.toLowerCase().includes("key")) ||
              (errorMessage && errorMessage.toLowerCase().includes("invalid"))
            ) {
              friendlyError = "ElevenLabs API key is invalid or unconfigured. Falling back to Gemini (Algieba).";
            } else if (response.status === 429 || 
                       errorMessage.toLowerCase().includes('quota') || 
                       errorMessage.toLowerCase().includes('credit') ||
                       errorMessage.toLowerCase().includes('limit') ||
                       errorMessage.toLowerCase().includes('exhausted')) {
              friendlyError = "ElevenLabs quota exceeded. Falling back to Gemini (Algieba).";
            } else {
              friendlyError = `ElevenLabs error: ${errorMessage}. Falling back to Gemini (Algieba).`;
            }
            
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('tts-warning', { 
                detail: { message: friendlyError }
              }));
            }
          }
        } catch (fetchError: any) {
          const msg = fetchError.message || '';
          console.warn(`[TTS] ElevenLabs connection/fetch failed: ${msg}. Falling back to Gemini with voice Algieba.`);
          voiceToUseForGemini = 'Algieba';
          
          let friendlyError = "ElevenLabs request failed. Falling back to Gemini (Algieba).";
          if (msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('credit') || msg.toLowerCase().includes('limit') || msg.toLowerCase().includes('exhausted')) {
            friendlyError = "ElevenLabs quota exceeded. Falling back to Gemini (Algieba).";
          }
          
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('tts-warning', { 
              detail: { message: friendlyError }
            }));
          }
        }
      }

      // Gemini path (direct Gemini voice or fallback after ElevenLabs error).
      // Gemini renders at 1.0x and caches under defaultCacheKey / defaultS3Key.
      if (!force && defaultCacheKey !== cacheKey) {
        const memDefault = getMemoryAudioEntry(defaultCacheKey);
        if (memDefault) {
          if (onGenerationStart) onGenerationStart('Cache');
          return {
            audio: memDefault.blobUrl,
            appliedApiSpeed: 1.0,
            playbackRate: safeTargetSpeed,
            predecodedBlobUrl: memDefault.blobUrl,
          };
        }
        const cachedDefault = await checkCachedOrS3Audio(defaultCacheKey, defaultS3Key, defaultDocId);
        if (cachedDefault) {
          if (onGenerationStart) onGenerationStart('Cache');
          return {
            audio: cachedDefault.blobUrl,
            appliedApiSpeed: 1.0,
            playbackRate: safeTargetSpeed,
            predecodedBlobUrl: cachedDefault.blobUrl,
          };
        }
      }

      console.log(`[TTS] Generating with Gemini model via backend route using voice: ${voiceToUseForGemini}`);
      if (onGenerationStart) onGenerationStart('Gemini');
      const {
        response: res,
        data,
        isHtml,
        parseError,
      } = await postTtsJsonWithRetry("/api/tts/gemini", {
        text: styledText,
        voice: voiceToUseForGemini,
        novelId,
        characterId: charId,
        cacheText: taggedText,
        isDirectGeminiVoice: voiceName !== 'ElevenLabs',
        force,
      });

      if (isHtml || (!data && parseError)) {
        throw new Error(
          "NETWORK_ERROR: Failed to connect to the TTS service (received an HTML response instead of JSON; the server may be restarting).",
        );
      }

      if (!res.ok) {
        const errData = data && typeof data === "object" ? data : {};
        if (res.status === 429 && errData?.error === "DAILY_QUOTA_EXCEEDED") {
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("tts-warning", {
                detail: {
                  message:
                    errData.message ||
                    "Daily AI narration quota reached. Your quota resets at midnight UTC.",
                },
              }),
            );
          }
          return {
            audio: null,
            appliedApiSpeed: 1.0,
            playbackRate: safeTargetSpeed,
          };
        }
        throw new Error(errData?.message || "Failed to generate fallback Gemini TTS");
      }

      base64Audio = data?.base64Audio;
      console.log(`[TTS] Gemini generation finished, received ${base64Audio?.length || 0} bytes`);

      if (base64Audio) {
        const predecodedBlobUrl = await persistAudio(defaultCacheKey, defaultS3Key, base64Audio, Boolean(data?.cachedInS3));
        return {
          audio: base64Audio,
          appliedApiSpeed: 1.0,
          playbackRate: safeTargetSpeed,
          predecodedBlobUrl,
        };
      }

      return {
        audio: null,
        appliedApiSpeed: 1.0,
        playbackRate: safeTargetSpeed,
      };
    };

    const promise = executeGeneration().finally(() => {
      if (IN_FLIGHT_TTS.get(cacheKey) === promise) {
        IN_FLIGHT_TTS.delete(cacheKey);
      }
    });
    if (!force && !options?.cacheOnly) {
      IN_FLIGHT_TTS.set(cacheKey, promise);
    }
    return await promise;
  } catch (error: any) {
    if (error?.message?.includes('429') || error?.message?.includes('RESOURCE_EXHAUSTED')) {
      throw new Error('QUOTA_EXCEEDED');
    }
    if (error?.message === 'Failed to fetch') {
      console.warn("[TTS] Network error in generateSpeech:", error.message);
      throw new Error('NETWORK_ERROR: Failed to connect to the TTS service. This usually happens if the server is starting or disconnected.');
    }
    if (typeof error?.message === 'string' && error.message.startsWith('NETWORK_ERROR:')) {
      console.warn("[TTS] Transient TTS connection error:", error.message);
      throw error;
    }
    console.error("[TTS] Critical error in generateSpeech:", error);
    throw error;
  }
}

export async function generateSpeech(
  text: string, 
  characterId?: string, 
  voiceOverride?: VoiceName, 
  force = false, 
  novelId?: string, 
  gender?: 'male' | 'female', 
  customVoiceId?: string,
  onGenerationStart?: (service: 'ElevenLabs' | 'Gemini' | 'Cache') => void,
  assetFilter: string = 'abridged',
  targetSpeed: number = 1.0,
  audioTag?: string
): Promise<string | null> {
  const result = await generateSpeechDetailed(
    text,
    characterId,
    voiceOverride,
    force,
    novelId,
    gender,
    customVoiceId,
    onGenerationStart,
    assetFilter,
    targetSpeed,
    audioTag,
  );
  return result.audio;
}

let currentSource: AudioBufferSourceNode | null = null;
let audioContext: AudioContext | null = null;
let sharedAudioElement: HTMLAudioElement | null = null;
let standbyAudioElement: HTMLAudioElement | null = null;
let primedStandbyUrl: string | null = null;
let primeLoadTimer: number | null = null;
let progressRafId: number | null = null;
let activeProgressCallback: ((progress: number, currentTime: number, duration: number) => void) | null = null;

function cancelProgressLoop() {
  if (progressRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(progressRafId);
  }
  progressRafId = null;
}

function detachAudioHandlers(el: HTMLAudioElement | null) {
  if (!el) return;
  el.onended = null;
  el.onerror = null;
  el.onpause = null;
  el.onplay = null;
  el.onplaying = null;
  el.ontimeupdate = null;
  el.onloadedmetadata = null;
  el.ondurationchange = null;
}

function applyPlaybackRateAndPitch(el: HTMLAudioElement, playbackRate: number) {
  el.playbackRate = Math.max(0.5, Math.min(2.5, playbackRate));
  if ('preservesPitch' in el) {
    el.preservesPitch = true;
  } else if ('webkitPreservesPitch' in el) {
    (el as any).webkitPreservesPitch = true;
  } else if ('mozPreservesPitch' in el) {
    (el as any).mozPreservesPitch = true;
  }
}

if (typeof window !== 'undefined') {
  sharedAudioElement = new Audio();
  standbyAudioElement = new Audio();
  standbyAudioElement.preload = 'auto';
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

function createWavBlob(pcmData: Uint8Array, sampleRate: number): Blob {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);

  // RIFF identifier
  writeString(view, 0, 'RIFF');
  // file length
  view.setUint32(4, 36 + pcmData.length, true);
  // RIFF type
  writeString(view, 8, 'WAVE');
  // format chunk identifier
  writeString(view, 12, 'fmt ');
  // format chunk length
  view.setUint32(16, 16, true);
  // sample format (1 = PCM)
  view.setUint16(20, 1, true);
  // channel count
  view.setUint16(22, 1, true);
  // sample rate
  view.setUint32(24, sampleRate, true);
  // byte rate (sample rate * block align)
  view.setUint32(28, sampleRate * 2, true);
  // block align (channel count * bytes per sample)
  view.setUint16(32, 2, true);
  // bits per sample
  view.setUint16(34, 16, true);
  // data chunk identifier
  writeString(view, 36, 'data');
  // data chunk length
  view.setUint32(40, pcmData.length, true);

  return new Blob([header, pcmData], { type: 'audio/wav' });
}

export function stopAudio(allowResetSilentUnlock = false, preserveSrc = false) {
  cancelProgressLoop();
  activeProgressCallback = null;
  if (sharedAudioElement) {
    detachAudioHandlers(sharedAudioElement);
    const isSilentUnlockSrc = sharedAudioElement.src === SILENT_AUDIO_OR_WAV;
    if (!isSilentUnlockSrc || allowResetSilentUnlock) {
      sharedAudioElement.pause();
      if (!preserveSrc) {
        sharedAudioElement.removeAttribute('src');
        try {
          sharedAudioElement.load();
        } catch {
          // Ignore reset load errors
        }
      }
    }
  }
  if (currentSource) {
    try {
      currentSource.stop();
    } catch (e) {
      // Ignore errors if already stopped
    }
    currentSource = null;
  }
}

export function pauseAudio() {
  if (sharedAudioElement) {
    sharedAudioElement.pause();
  }
}

export function resumeAudio(): boolean {
  if (
    sharedAudioElement &&
    sharedAudioElement.src &&
    sharedAudioElement.src !== window.location.href &&
    !sharedAudioElement.ended
  ) {
    sharedAudioElement.play().catch(err => {
      // Ignore "The element has no supported sources." if we intended to just ignore it
      if (err.name !== 'NotSupportedError' && !err.message?.includes('no supported sources')) {
        console.error("Failed to resume audio:", err);
      }
    });
    return true;
  }
  return false;
}

// Valid 48-byte silent PCM WAV (44-byte header matching 4 bytes of silence)
const SILENT_AUDIO_OR_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFRm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAAAA";

let isSharedAudioUnlocked = false;
let isStandbyAudioUnlocked = false;

export async function unlockAudio() {
  if (typeof window === 'undefined') return;

  // Unlock BOTH HTMLAudioElements synchronously inside the user gesture BEFORE any await,
  // so ping-pong double-buffered playback retains autoplay permission on iOS Safari & Chrome.
  if (!sharedAudioElement) {
    sharedAudioElement = new Audio();
  }
  if (!standbyAudioElement) {
    standbyAudioElement = new Audio();
    standbyAudioElement.preload = 'auto';
  }

  const unlockPromises: Promise<void>[] = [];
  const tryUnlockElement = (
    el: HTMLAudioElement | null,
    isUnlocked: boolean,
    markUnlocked: () => void,
  ) => {
    if (!el || isUnlocked) return;
    try {
      const isSilentOrEmpty =
        !el.src ||
        el.src === '' ||
        el.src === window.location.href ||
        el.src.startsWith('data:');

      if (isSilentOrEmpty) {
        el.src = SILENT_AUDIO_OR_WAV;
        unlockPromises.push(
          el
            .play()
            .then(() => {
              markUnlocked();
            })
            .catch(() => {}),
        );
      }
    } catch {
      // Silent fail
    }
  };

  tryUnlockElement(sharedAudioElement, isSharedAudioUnlocked, () => {
    isSharedAudioUnlocked = true;
  });
  tryUnlockElement(standbyAudioElement, isStandbyAudioUnlocked, () => {
    isStandbyAudioUnlocked = true;
  });

  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }

    const playSilentCtxBuffer = () => {
      if (!audioContext) return;
      try {
        const buffer = audioContext.createBuffer(1, 1, 24000);
        const source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContext.destination);
        source.start(0);
      } catch (e) {
        console.warn("Failed to play silent buffer:", e);
      }
    };

    if (audioContext.state === 'suspended') {
      // Never block callers indefinitely on resume() if called outside a user gesture
      void audioContext
        .resume()
        .then(playSilentCtxBuffer)
        .catch((e) => {
          console.warn("Failed to resume audioContext:", e);
        });
    } else {
      playSilentCtxBuffer();
    }
  } catch (e) {
    console.warn("Failed to initialize audioContext:", e);
  }

  if (unlockPromises.length > 0) {
    await Promise.all(unlockPromises);
  }
}

/**
 * Pre-buffers the next dialogue's ready Blob URL in the standby HTMLAudioElement
 * while the current passage is still speaking, so the browser demuxes headers and
 * buffers initial frames ahead of time for near-instant (<5ms) playback handoff.
 */
export function primeNextAudio(blobUrl?: string | null, playbackRate: number = 1.0) {
  if (typeof window === 'undefined' || !blobUrl) return;
  if (primedStandbyUrl === blobUrl) {
    if (standbyAudioElement) {
      applyPlaybackRateAndPitch(standbyAudioElement, playbackRate);
    }
    return;
  }
  if (sharedAudioElement && sharedAudioElement.src === blobUrl) {
    return;
  }
  if (!standbyAudioElement) {
    standbyAudioElement = new Audio();
  }
  if (!standbyAudioElement.paused && !standbyAudioElement.ended) {
    return;
  }
  if (primeLoadTimer !== null) {
    window.clearTimeout(primeLoadTimer);
    primeLoadTimer = null;
  }
  detachAudioHandlers(standbyAudioElement);
  standbyAudioElement.preload = 'auto';
  standbyAudioElement.src = blobUrl;
  applyPlaybackRateAndPitch(standbyAudioElement, playbackRate);
  primedStandbyUrl = blobUrl;

  const triggerStandbyLoad = () => {
    primeLoadTimer = null;
    if (!standbyAudioElement || primedStandbyUrl !== blobUrl) return;
    try {
      standbyAudioElement.load();
    } catch {
      // Ignore preload load errors
    }
  };

  // Defer standby demux slightly while active narration is starting/playing
  // so background pre-buffering never contends with the active audio pipeline.
  const isActivelySpeaking = Boolean(
    sharedAudioElement && !sharedAudioElement.paused && !sharedAudioElement.ended,
  );
  if (isActivelySpeaking) {
    primeLoadTimer = window.setTimeout(triggerStandbyLoad, 180);
  } else {
    triggerStandbyLoad();
  }
}

export function setActiveAudioPlaybackRate(playbackRate: number) {
  if (!sharedAudioElement || !Number.isFinite(playbackRate)) return;
  const clamped = Math.max(0.5, Math.min(2.5, playbackRate));
  sharedAudioElement.playbackRate = clamped;
}

export async function playAudio(
  base64Data: string,
  playbackRate: number = 1.0,
  onEnded?: () => void,
  callbacks?: {
    onError?: () => void;
    onPause?: () => void;
    onPlay?: () => void;
    onProgress?: (progress: number, currentTime: number, duration: number) => void;
  },
  predecodedBlobUrl?: string,
): Promise<boolean> {
  // Detach and pause the currently active element WITHOUT firing an empty-src abort
  stopAudio(true, true);

  if (primeLoadTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(primeLoadTimer);
    primeLoadTimer = null;
  }

  if (!sharedAudioElement) {
    sharedAudioElement = new Audio();
  }

  let url: string;
  let ownsObjectUrl = false;
  if (predecodedBlobUrl) {
    url = predecodedBlobUrl;
  } else if (base64Data.startsWith('blob:')) {
    url = base64Data;
  } else {
    const blob = base64ToPlayableBlob(base64Data);
    url = URL.createObjectURL(blob);
    ownsObjectUrl = true;
  }

  // Double-buffered hot swap: if standbyAudioElement already demuxed & buffered
  // this exact Blob URL cleanly, promote it to activeAudioElement with zero src reload!
  const canHotSwapStandby = Boolean(
    standbyAudioElement &&
      !standbyAudioElement.error &&
      primedStandbyUrl === url &&
      standbyAudioElement.src === url,
  );

  if (canHotSwapStandby && standbyAudioElement) {
    const oldActive = sharedAudioElement;
    sharedAudioElement = standbyAudioElement;
    standbyAudioElement = oldActive;
    primedStandbyUrl = null;
    if (sharedAudioElement.currentTime > 0) {
      try {
        sharedAudioElement.currentTime = 0;
      } catch {
        // Ignore seek reset if metadata not ready yet
      }
    }
  } else {
    sharedAudioElement.src = url;
  }

  // Set playback rate and enable pitch preservation
  applyPlaybackRateAndPitch(sharedAudioElement, playbackRate);

  let isCompletedOrStopped = false;
  let lastEmittedTime = -1;
  let lastTickTimestamp = 0;
  activeProgressCallback = callbacks?.onProgress ?? null;

  const emitProgressSnapshot = (force = false) => {
    if (isCompletedOrStopped || !sharedAudioElement || !activeProgressCallback) return;
    const duration = sharedAudioElement.duration;
    const currentTime = sharedAudioElement.currentTime;
    if (Number.isFinite(duration) && duration > 0) {
      if (!force && Math.abs(currentTime - lastEmittedTime) < 0.008) {
        return;
      }
      lastEmittedTime = currentTime;
      const progress = Math.max(0, Math.min(1, currentTime / duration));
      activeProgressCallback(progress, currentTime, duration);
    }
  };

  const startProgressLoop = () => {
    cancelProgressLoop();
    if (!activeProgressCallback || typeof requestAnimationFrame !== 'function') return;
    const tick = (now: number) => {
      if (isCompletedOrStopped || !sharedAudioElement || sharedAudioElement.paused || sharedAudioElement.ended) {
        progressRafId = null;
        return;
      }
      // ~30Hz progress cadence keeps hairline bars smooth while halving main-thread wakeups
      if (now - lastTickTimestamp >= 30) {
        lastTickTimestamp = now;
        emitProgressSnapshot(false);
      }
      progressRafId = requestAnimationFrame(tick);
    };
    progressRafId = requestAnimationFrame(tick);
  };

  sharedAudioElement.onloadedmetadata = () => {
    emitProgressSnapshot(true);
  };

  sharedAudioElement.ondurationchange = () => {
    emitProgressSnapshot(true);
  };

  sharedAudioElement.ontimeupdate = () => {
    emitProgressSnapshot(false);
  };

  sharedAudioElement.onended = () => {
    isCompletedOrStopped = true;
    cancelProgressLoop();
    activeProgressCallback = null;
    detachAudioHandlers(sharedAudioElement);
    callbacks?.onProgress?.(1, sharedAudioElement?.duration || 0, sharedAudioElement?.duration || 0);
    if (ownsObjectUrl) {
      URL.revokeObjectURL(url);
    }
    if (onEnded) onEnded();
  };

  sharedAudioElement.onerror = (e) => {
    isCompletedOrStopped = true;
    cancelProgressLoop();
    activeProgressCallback = null;
    detachAudioHandlers(sharedAudioElement);
    console.error("Audio playback error:", e);
    if (ownsObjectUrl) {
      URL.revokeObjectURL(url);
    }
    callbacks?.onError?.();
  };

  sharedAudioElement.onpause = () => {
    cancelProgressLoop();
    emitProgressSnapshot(true);
    if (
      !isCompletedOrStopped &&
      sharedAudioElement &&
      !sharedAudioElement.ended &&
      !(
        Number.isFinite(sharedAudioElement.duration) &&
        sharedAudioElement.duration > 0 &&
        sharedAudioElement.currentTime >= sharedAudioElement.duration - 0.05
      )
    ) {
      callbacks?.onPause?.();
    }
  };

  sharedAudioElement.onplay = () => {
    if (!isCompletedOrStopped) {
      callbacks?.onPlay?.();
      startProgressLoop();
    }
  };

  sharedAudioElement.onplaying = () => {
    if (!isCompletedOrStopped) {
      emitProgressSnapshot(true);
      if (progressRafId === null) {
        startProgressLoop();
      }
    }
  };

  try {
    await sharedAudioElement.play();
    isSharedAudioUnlocked = true;
    emitProgressSnapshot(true);
    startProgressLoop();
    return true;
  } catch (err) {
    isCompletedOrStopped = true;
    cancelProgressLoop();
    activeProgressCallback = null;
    detachAudioHandlers(sharedAudioElement);
    // Some browsers block auto-play even if unlocked, handle gracefully
    console.warn("Audio play() failed (likely auto-play restriction):", err);
    if (ownsObjectUrl) {
      URL.revokeObjectURL(url);
    }
    callbacks?.onError?.();
    return false;
  }
}
