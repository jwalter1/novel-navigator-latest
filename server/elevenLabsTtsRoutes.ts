import type { Express, RequestHandler, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  sanitizeServerElevenLabsText,
  unwrapBracketsForSpeech,
} from "../src/lib/ttsTextSanitizer.ts";
import {
  buildValidatedTtsS3Key,
  writeTtsAudioToS3Cache,
  readPersistentJsonCache,
  writePersistentJsonCache,
  deletePersistentJsonCache,
} from "./s3AssetCache.ts";
import { recordApiCostEvent } from "./apiCostTracker.ts";

export interface ElevenLabsTtsRoutesDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}

const ELEVENLABS_VOICES_CACHE_KEY = "reference-cache/elevenlabs/voices.json";
const ELEVENLABS_VOICES_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_ELEVENLABS_CONCURRENT_REQUESTS = 5;
const ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS = [650, 1500];

export function isElevenLabsConcurrencyError(status: number, errorData: any): boolean {
  if (status !== 400 && status !== 429) return false;
  const code = String(errorData?.detail?.status || errorData?.detail?.code || "").toLowerCase();
  const msg = String(errorData?.detail?.message || errorData?.message || "").toLowerCase();
  return (
    code.includes("too_many_concurrent") ||
    msg.includes("too many concurrent") ||
    msg.includes("concurrent requests")
  );
}

export function buildVoiceDesignDescription(
  rawDescription: unknown,
  traits: { gender?: string; age?: string; accent?: string; accentStrength?: number },
): string {
  let base = typeof rawDescription === "string" ? rawDescription.trim() : "";
  if (!base) return "";

  const lower = base.toLowerCase();
  const extraTraits: string[] = [];

  const ageMap: Record<string, string> = {
    young: "young",
    middle_aged: "middle-aged",
    old: "older",
  };
  if (traits.age) {
    const ageLabel = ageMap[traits.age] || traits.age.replace(/_/g, " ");
    if (!lower.includes(ageLabel) && !(traits.age === "old" && lower.includes("elderly"))) {
      extraTraits.push(ageLabel);
    }
  }

  if (traits.gender) {
    const genderLabel = traits.gender.toLowerCase();
    if (!lower.includes(genderLabel)) {
      extraTraits.push(genderLabel);
    }
  }

  if (traits.accent) {
    const accentLabel = traits.accent.toLowerCase();
    if (!lower.includes(accentLabel)) {
      const strength = Number(traits.accentStrength);
      if (Number.isFinite(strength) && strength >= 1.5) {
        extraTraits.push(`strong ${accentLabel} accent`);
      } else if (Number.isFinite(strength) && strength <= 0.6) {
        extraTraits.push(`subtle ${accentLabel} accent`);
      } else {
        extraTraits.push(`${accentLabel} accent`);
      }
    }
  }

  if (extraTraits.length > 0) {
    const cleanedBase = base.replace(/[.;,\s]+$/, "");
    base = `${cleanedBase} (${extraTraits.join(", ")})`;
  }

  return base.slice(0, 1000);
}

export function extractElevenLabsErrorMessage(errorData: any, fallbackText: string): string {
  if (typeof errorData?.detail?.message === "string" && errorData.detail.message.trim()) {
    return errorData.detail.message;
  }
  if (typeof errorData?.detail === "string" && errorData.detail.trim()) {
    return errorData.detail;
  }
  if (Array.isArray(errorData?.detail) && errorData.detail.length > 0) {
    return errorData.detail
      .map((item: any) => item?.msg || JSON.stringify(item))
      .join("; ");
  }
  if (typeof errorData?.message === "string" && errorData.message.trim()) {
    return errorData.message;
  }
  return fallbackText || "Unknown ElevenLabs error";
}

/**
 * Registers ElevenLabs TTS proxy, voice catalog cache, voice design preview,
 * voice creation, shared library search, shared voice import, and subscription routes.
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware` on admin TTS routes
 * and `enforceApiQuota("tts", 2)` on `POST /api/tts/elevenlabs`.
 */
export function registerElevenLabsTtsRoutes(
  app: Express,
  deps: ElevenLabsTtsRoutesDeps,
) {
  const { getS3Client, getS3Bucket } = deps;

  const getValidatedElevenLabsApiKey = (res: Response): string | null => {
    const rawApiKey = process.env.ELEVENLABS_API_KEY;
    const apiKey = rawApiKey?.trim();

    if (!apiKey) {
      res.status(400).json({
        error: "ElevenLabs API key not configured",
        message: "Please set ELEVENLABS_API_KEY in your environment variables or Secrets panel.",
      });
      return null;
    }

    return apiKey;
  };

  let activeElevenLabsRequests = 0;
  const elevenLabsHighPriorityQueue: Array<() => void> = [];
  const elevenLabsLowPriorityQueue: Array<() => void> = [];

  const acquireElevenLabsSlot = (highPriority = true): Promise<void> => {
    if (activeElevenLabsRequests < MAX_ELEVENLABS_CONCURRENT_REQUESTS) {
      activeElevenLabsRequests += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const queue = highPriority ? elevenLabsHighPriorityQueue : elevenLabsLowPriorityQueue;
      queue.push(() => {
        activeElevenLabsRequests += 1;
        resolve();
      });
    });
  };

  const releaseElevenLabsSlot = () => {
    activeElevenLabsRequests = Math.max(0, activeElevenLabsRequests - 1);
    const next =
      elevenLabsHighPriorityQueue.shift() || elevenLabsLowPriorityQueue.shift();
    if (next) {
      next();
    }
  };

  const runWithElevenLabsLimit = async <T,>(
    task: () => Promise<T>,
    options?: { highPriority?: boolean },
  ): Promise<T> => {
    await acquireElevenLabsSlot(options?.highPriority ?? true);
    try {
      return await task();
    } finally {
      releaseElevenLabsSlot();
    }
  };

  // ElevenLabs TTS Proxy
  app.post("/api/tts/elevenlabs", async (req, res) => {
    const {
      text,
      voiceId,
      stability,
      similarityBoost,
      novelId,
      characterId,
      languageCode,
      force,
      priority,
    } = req.body || {};
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (typeof text !== "string" || !text.trim() || text.length > 5000) {
      return res.status(400).json({ error: "Missing or invalid text parameter" });
    }
    if (typeof voiceId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(voiceId.trim())) {
      return res.status(400).json({ error: "Invalid voiceId parameter" });
    }
    const safeVoiceId = voiceId.trim();
    const normalizedLangCode =
      typeof languageCode === "string" && /^[a-z]{2,3}$/i.test(languageCode.trim())
        ? languageCode.trim().toLowerCase()
        : undefined;
    // ElevenLabs language_code accepts 2-letter ISO 639-1 codes; omit for 3-letter ancient codes like 'arc'
    const elevenLabsLanguageCode =
      normalizedLangCode && normalizedLangCode.length === 2 && normalizedLangCode !== "pi"
        ? normalizedLangCode
        : undefined;
    const highPriority = priority !== "low";

    const sanitizedTts = sanitizeServerElevenLabsText(text);
    if (!sanitizedTts.speakable) {
      return res.status(200).json({
        success: true,
        base64Data: null,
        skippedSilent: true,
        cachedInS3: false,
      });
    }

    const voiceSettings: Record<string, number> = {
      stability: typeof stability === "number" && Number.isFinite(stability) ? stability : 0.5,
      similarity_boost:
        typeof similarityBoost === "number" && Number.isFinite(similarityBoost)
          ? similarityBoost
          : 0.75,
    };

    interface ElevenLabsCallResult {
      ok: boolean;
      buffer?: Buffer;
      status?: number;
      errorData?: any;
    }

    // Hold the concurrency slot across both fetch and full response body read,
    // since ElevenLabs counts a TTS stream as active until the body finishes transferring.
    const executeElevenLabsTts = async (
      ttsText: string,
      langCodeOverride: string | undefined = elevenLabsLanguageCode,
    ): Promise<ElevenLabsCallResult> => {
      for (let attempt = 0; attempt <= ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS.length; attempt++) {
        const result = await runWithElevenLabsLimit<ElevenLabsCallResult>(
          async () => {
            const ttsStartedAt = Date.now();
            const requestBody: Record<string, unknown> = {
              text: ttsText,
              model_id: "eleven_v4",
              voice_settings: voiceSettings,
            };
            if (langCodeOverride) {
              requestBody.language_code = langCodeOverride;
            }
            const response = await fetch(
              `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(safeVoiceId)}`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "xi-api-key": apiKey,
                },
                body: JSON.stringify(requestBody),
              },
            );
            if (!response.ok) {
              const errorData = await response.json().catch(() => ({ message: "Unknown error" }));
              recordApiCostEvent({
                provider: "elevenlabs",
                model: "eleven_v4",
                module: "TTS Narration",
                purpose: "Synthesize Passage Audio",
                callType: "tts",
                characterCount: ttsText.length,
                durationMs: Date.now() - ttsStartedAt,
                status: "error",
                errorMessage: String(
                  errorData?.detail?.message || errorData?.message || `HTTP ${response.status}`,
                ),
                novelId: typeof novelId === "string" && novelId.trim() ? novelId.trim() : undefined,
              });
              return { ok: false, status: response.status, errorData };
            }
            const arrayBuffer = await response.arrayBuffer();
            recordApiCostEvent({
              provider: "elevenlabs",
              model: "eleven_v4",
              module: "TTS Narration",
              purpose: "Synthesize Passage Audio",
              callType: "tts",
              characterCount: ttsText.length,
              durationMs: Date.now() - ttsStartedAt,
              status: "success",
              novelId: typeof novelId === "string" && novelId.trim() ? novelId.trim() : undefined,
            });
            return { ok: true, buffer: Buffer.from(arrayBuffer) };
          },
          { highPriority },
        );

        if (
          !result.ok &&
          attempt < ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS.length &&
          isElevenLabsConcurrencyError(result.status ?? 0, result.errorData)
        ) {
          const jitter = Math.floor(Math.random() * 250);
          await new Promise((resolve) =>
            setTimeout(resolve, ELEVENLABS_CONCURRENT_RETRY_DELAYS_MS[attempt] + jitter),
          );
          continue;
        }
        return result;
      }
      return { ok: false, status: 429, errorData: { message: "Too many concurrent requests" } };
    };

    try {
      let result = await executeElevenLabsTts(sanitizedTts.text);

      // Defensive fallback if ElevenLabs rejects a specific language_code parameter
      if (
        !result.ok &&
        result.status === 400 &&
        elevenLabsLanguageCode &&
        /language[_\s]?code/i.test(
          String(result.errorData?.detail?.message || result.errorData?.message || ""),
        )
      ) {
        result = await executeElevenLabsTts(sanitizedTts.text, undefined);
      }

      if (!result.ok) {
        const rawErrMsg = String(
          result.errorData?.detail?.message || result.errorData?.message || "",
        );

        // Defensive retry if ElevenLabs v4 still considers the text empty after stripping tags/emojis
        if (result.status === 400 && /empty text/i.test(rawErrMsg)) {
          const strippedLeading = sanitizedTts.text.replace(/^\s*\[[^\]]*\]\s*/, "");
          const plainFallback = unwrapBracketsForSpeech(strippedLeading || sanitizedTts.text);
          if (
            plainFallback &&
            plainFallback !== sanitizedTts.text &&
            /[\p{L}\p{N}]/u.test(plainFallback)
          ) {
            result = await executeElevenLabsTts(plainFallback);
            if (!result.ok) {
              const retryErrMsg = String(
                result.errorData?.detail?.message || result.errorData?.message || "",
              );
              if (result.status === 400 && /empty text/i.test(retryErrMsg)) {
                return res.status(200).json({
                  success: true,
                  base64Data: null,
                  skippedSilent: true,
                  cachedInS3: false,
                });
              }
            }
          } else {
            return res.status(200).json({
              success: true,
              base64Data: null,
              skippedSilent: true,
              cachedInS3: false,
            });
          }
        }

        if (!result.ok) {
          const status = result.status ?? 400;
          const errorData = result.errorData || {};
          const isInvalidKey =
            status === 401 ||
            status === 403 ||
            errorData.detail?.type === "authentication_error" ||
            errorData.detail?.code === "invalid_api_key" ||
            (errorData.detail?.status &&
              String(errorData.detail.status).includes("invalid_api_key")) ||
            (errorData.detail?.message &&
              errorData.detail.message.toLowerCase().includes("api key"));

          const statusCode = status >= 400 ? 400 : status;
          return res.status(statusCode).json({
            error: isInvalidKey ? "Invalid ElevenLabs API Key" : "ElevenLabs API error",
            message:
              errorData.detail?.message ||
              errorData.message ||
              (isInvalidKey
                ? "The provided ElevenLabs API key is invalid. Please check your key in the ElevenLabs dashboard and update it in the Secrets panel."
                : "Unknown ElevenLabs error"),
            details: errorData,
          });
        }
      }

      const buffer = result.buffer!;
      const base64Data = buffer.toString("base64");

      let cachedInS3 = false;
      const s3Key = buildValidatedTtsS3Key({
        novelId,
        characterId,
        voiceIdentifier: safeVoiceId,
        text,
        languageCode: normalizedLangCode,
      });
      if (s3Key) {
        const cacheResult = await writeTtsAudioToS3Cache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: s3Key,
          audioBuffer: buffer,
          allowOverwrite: Boolean(req.authUser?.isAdmin && force === true),
        });
        cachedInS3 = cacheResult === "written" || cacheResult === "exists";
      }

      res.json({ success: true, base64Data, cachedInS3 });
    } catch (error) {
      console.warn("[ElevenLabs TTS Proxy]", error);
      res.status(400).json({ error: "ElevenLabs TTS request failed" });
    }
  });

  // ElevenLabs Get Voices Proxy (with persistent S3 + memory cache)
  app.get("/api/tts/elevenlabs/voices", async (req, res) => {
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const forceRefresh =
      (req.query.refresh === "1" || req.query.refresh === "true") &&
      Boolean(req.authUser?.isAdmin);

    try {
      if (!forceRefresh) {
        const cached = await readPersistentJsonCache<{ payload?: any }>({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: ELEVENLABS_VOICES_CACHE_KEY,
          maxAgeMs: ELEVENLABS_VOICES_CACHE_TTL_MS,
        });
        if (cached?.payload && Array.isArray(cached.payload.voices)) {
          return res.json(cached.payload);
        }
      }

      const response = await fetch("https://api.elevenlabs.io/v1/voices", {
        headers: {
          "xi-api-key": apiKey,
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const statusCode = response.status >= 400 ? 400 : response.status;
        return res.status(statusCode).json({
          error: "Failed to fetch voices from ElevenLabs",
          message: errorData.detail?.message || "Unknown error",
        });
      }

      const data = await response.json();
      if (data && Array.isArray(data.voices)) {
        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: ELEVENLABS_VOICES_CACHE_KEY,
          data: { version: 1, payload: data },
          maxBytes: 4 * 1024 * 1024,
        }).catch((err) => {
          console.warn("[ElevenLabs Voices] Cache write failed:", err);
        });
      }
      res.json(data);
    } catch (error) {
      console.error("ElevenLabs Get Voices failed:", error);
      res.status(400).json({ error: "Failed to connect to ElevenLabs API" });
    }
  });

  // ElevenLabs Generate Voice Design Preview
  app.post("/api/tts/elevenlabs/generate-voice-preview", async (req, res) => {
    const { voiceDescription, text, gender, accent, age, accentStrength } = req.body;
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const enrichedDescription = buildVoiceDesignDescription(voiceDescription, {
      gender,
      age,
      accent,
      accentStrength,
    });

    if (enrichedDescription.length < 20) {
      return res.status(400).json({
        error: "Invalid voice description",
        message: "Voice description must be at least 20 characters.",
      });
    }

    const trimmedText = typeof text === "string" ? text.trim() : "";
    const requestPayload: Record<string, any> = {
      voice_description: enrichedDescription,
      ...(trimmedText.length >= 100
        ? { text: trimmedText.slice(0, 1000), auto_generate_text: false }
        : { auto_generate_text: true }),
    };

    try {
      const endpoints = [
        "https://api.elevenlabs.io/v1/text-to-voice/design",
        "https://api.elevenlabs.io/v1/text-to-voice/create-previews",
      ];

      type PreviewAttemptResult = {
        ok: boolean;
        status: number;
        contentType: string;
        generatedVoiceId: string | null;
        bodyBuffer: Buffer;
        endpoint: string;
      };

      let lastResult: PreviewAttemptResult | null = null;

      const previewStartedAt = Date.now();
      for (const url of endpoints) {
        console.log(`[ElevenLabs] Trying voice preview design. URL: ${url}`);
        const attemptResult = await runWithElevenLabsLimit<PreviewAttemptResult>(async () => {
          const response = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "xi-api-key": apiKey,
            },
            body: JSON.stringify(requestPayload),
          });
          const bodyBuffer = Buffer.from(await response.arrayBuffer());
          return {
            ok: response.ok,
            status: response.status,
            contentType: response.headers.get("content-type") || "",
            generatedVoiceId: response.headers.get("generated_voice_id"),
            bodyBuffer,
            endpoint: url,
          };
        });

        lastResult = attemptResult;
        if (attemptResult.ok) break;
        if (attemptResult.status !== 404) break;
      }

      const previewChars = Math.max(trimmedText.length, enrichedDescription.length, 300);
      if (!lastResult || !lastResult.ok) {
        recordApiCostEvent({
          provider: "elevenlabs",
          model: "elevenlabs-voice-design",
          module: "Voice Studio",
          purpose: "Generate Custom Voice Preview",
          callType: "voice-design",
          characterCount: previewChars,
          durationMs: Date.now() - previewStartedAt,
          status: "error",
          errorMessage: `HTTP ${lastResult?.status || 500}`,
        });
      } else {
        recordApiCostEvent({
          provider: "elevenlabs",
          model: "elevenlabs-voice-design",
          module: "Voice Studio",
          purpose: "Generate Custom Voice Preview",
          callType: "voice-design",
          characterCount: previewChars * 3,
          durationMs: Date.now() - previewStartedAt,
          status: "success",
        });
      }

      if (!lastResult || !lastResult.ok) {
        const errorText = lastResult
          ? lastResult.bodyBuffer.toString("utf8")
          : "No response from ElevenLabs";
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }

        const status = lastResult?.status || 500;
        const lastEndpoint = lastResult?.endpoint || "";
        console.warn(`[ElevenLabs Voice Design] Status ${status} at ${lastEndpoint}:`, errorData);

        let message = extractElevenLabsErrorMessage(errorData, errorText);
        if (status === 404 && message === errorText) {
          message = `Voice Design endpoint not found (404) at ${lastEndpoint}. Verify your ElevenLabs API key and plan permissions.`;
        }

        return res.status(status).json({
          error: "ElevenLabs Voice Design failed",
          message,
          details: errorData,
        });
      }

      const contentType = lastResult.contentType;
      if (contentType.includes("application/json")) {
        const data = JSON.parse(lastResult.bodyBuffer.toString("utf8"));
        const previews = Array.isArray(data?.previews) ? data.previews : [];
        const firstPreview = previews[0];

        if (!firstPreview?.audio_base_64 || !firstPreview?.generated_voice_id) {
          return res.status(502).json({
            error: "ElevenLabs Voice Design failed",
            message: "ElevenLabs returned no playable voice previews.",
          });
        }

        return res.json({
          success: true,
          previewId: firstPreview.generated_voice_id,
          base64Data: firstPreview.audio_base_64,
          previewText: data?.text,
          previews: previews.map((p: any) => ({
            previewId: p.generated_voice_id,
            base64Data: p.audio_base_64,
            mediaType: p.media_type,
            durationSecs: p.duration_secs,
          })),
        });
      }

      // Fallback for legacy binary audio responses
      const previewId = lastResult.generatedVoiceId;
      const base64Data = lastResult.bodyBuffer.toString("base64");

      res.json({ success: true, previewId, base64Data });
    } catch (error: any) {
      console.error("ElevenLabs Voice Design Preview failed:", error);
      res.status(400).json({
        error: "Voice design preview failed",
        message: error?.message || "Voice design preview failed",
      });
    }
  });

  // ElevenLabs Create Voice from Design
  app.post("/api/tts/elevenlabs/create-voice-from-preview", async (req, res) => {
    const { voiceName, voiceDescription, previewId } = req.body;
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (!previewId || typeof previewId !== "string") {
      return res.status(400).json({
        error: "Missing preview ID",
        message: "Please generate a voice preview before saving.",
      });
    }

    const safeName =
      String(voiceName || "Custom Voice").trim().slice(0, 100) || "Custom Voice";
    let safeDescription =
      typeof voiceDescription === "string" ? voiceDescription.trim() : "";
    if (safeDescription.length < 20) {
      safeDescription = `${safeDescription ? `${safeDescription} - ` : ""}Custom designed ElevenLabs voice for narration.`.slice(
        0,
        1000,
      );
    } else {
      safeDescription = safeDescription.slice(0, 1000);
    }

    try {
      const endpoints = ["https://api.elevenlabs.io/v1/text-to-voice"];

      let lastResponse: globalThis.Response | null = null;
      let lastEndpoint = "";

      for (const url of endpoints) {
        lastEndpoint = url;
        console.log(`[ElevenLabs] Creating voice from design. URL: ${url}`);
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": apiKey,
          },
          body: JSON.stringify({
            voice_name: safeName,
            voice_description: safeDescription,
            generated_voice_id: previewId,
          }),
        });

        lastResponse = response;
        if (response.ok) break;
        if (response.status !== 404) break;
      }

      if (!lastResponse || !lastResponse.ok) {
        const errorText = lastResponse
          ? await lastResponse.text()
          : "No response from ElevenLabs";
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }

        const status = lastResponse?.status || 500;
        console.error("ElevenLabs Create Voice API error:", {
          status,
          statusText: lastResponse?.statusText,
          errorData,
          url: lastEndpoint,
          body: { voiceName: safeName, previewId },
        });

        const message = extractElevenLabsErrorMessage(errorData, errorText);

        return res.status(status).json({
          error: "ElevenLabs Create Voice failed",
          message,
          details: errorData,
        });
      }

      const data = await lastResponse.json();
      void deletePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: getS3Bucket(),
        key: ELEVENLABS_VOICES_CACHE_KEY,
      });
      res.json({ success: true, voiceId: data.voice_id });
    } catch (error: any) {
      console.error("ElevenLabs Create Voice failed:", error);
      res.status(400).json({
        error: "Voice creation failed",
        message: error?.message || "Voice creation failed",
      });
    }
  });

  // ElevenLabs Search Voice Library (shared voices)
  const handleElevenLabsSearchLibrary: RequestHandler = async (req, res) => {
    const {
      description = "",
      search = "",
      gender = "",
      age = "",
      accent = "",
      category = "",
      pageSize = 30,
      page = 0,
    } = req.body || {};

    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    const STOP_WORDS = new Set([
      "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
      "has", "have", "he", "her", "his", "in", "into", "is", "it", "its", "of",
      "on", "or", "she", "that", "the", "their", "them", "they", "this", "to",
      "was", "who", "whom", "whose", "with", "very", "quite", "rather", "life",
      "story", "book", "novel", "character", "narrator", "voice", "voices",
      "person", "man", "woman", "one", "two", "more", "most", "about", "after",
      "before", "during", "through", "between", "under", "over", "always",
      "never", "often", "sometimes", "well", "also", "been", "being", "where",
      "when", "while", "what", "which", "will", "would", "could", "should",
    ]);

    const VOCAL_AND_PERSONALITY_TERMS = new Set([
      "warm", "deep", "gravelly", "raspy", "smooth", "soft", "gentle", "calm",
      "commanding", "authoritative", "aristocratic", "noble", "refined", "posh",
      "cynical", "sarcastic", "witty", "playful", "cheerful", "bright", "sweet",
      "innocent", "shy", "timid", "quiet", "melancholic", "brooding", "dark",
      "mysterious", "sinister", "stern", "harsh", "gruff", "bold", "confident",
      "charismatic", "charming", "elegant", "poetic", "dramatic", "theatrical",
      "energetic", "lively", "spirited", "fiery", "passionate", "wise", "patient",
      "kind", "compassionate", "cold", "aloof", "arrogant", "proud", "humble",
      "wealthy", "scholarly", "intellectual", "eccentric", "quirky", "nervous",
      "anxious", "weary", "sad", "tragic", "romantic", "heroic", "noble",
      "military", "soldier", "officer", "king", "queen", "prince", "princess",
      "wizard", "scholar", "detective", "doctor", "priest", "villain", "mentor",
      "storyteller", "narrator", "baritone", "tenor", "alto", "soprano", "husky",
      "crisp", "clear", "resonant", "rich", "velvety", "soothing", "intense",
    ]);

    const tokenize = (input: string): string[] => {
      return (input || "")
        .toLowerCase()
        .replace(/[^a-z\s-]/g, " ")
        .split(/\s+/)
        .map((w) => w.replace(/^-+|-+$/g, ""))
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    };

    const descTokens = Array.from(new Set(tokenize(description)));
    const priorityKeywords = descTokens.filter((w) => VOCAL_AND_PERSONALITY_TERMS.has(w));
    const fallbackKeywords = descTokens.slice(0, 4);
    const derivedSearch =
      typeof search === "string" && search.trim()
        ? search.trim()
        : (
            priorityKeywords.length > 0
              ? priorityKeywords.slice(0, 2)
              : fallbackKeywords.slice(0, 2)
          ).join(" ");

    const fetchSharedVoices = async (
      searchTerm: string,
      overrideAge?: string,
      overrideAccent?: string,
    ) => {
      const params = new URLSearchParams();
      params.set("page_size", String(Math.min(100, Math.max(10, Number(pageSize) || 35))));
      if (Number(page) > 0) params.set("page", String(Number(page)));
      params.set("language", "en");
      params.set("sort", "usage_character_count_1y");

      if (searchTerm.trim()) params.set("search", searchTerm.trim());
      if (gender && gender !== "all") params.set("gender", String(gender));
      const effectiveAge = overrideAge !== undefined ? overrideAge : age;
      if (effectiveAge && effectiveAge !== "all") params.set("age", String(effectiveAge));
      const effectiveAccent = overrideAccent !== undefined ? overrideAccent : accent;
      if (effectiveAccent && effectiveAccent !== "all")
        params.set("accent", String(effectiveAccent));
      if (category && category !== "all") params.set("category", String(category));

      const url = `https://api.elevenlabs.io/v1/shared-voices?${params.toString()}`;
      const response = await fetch(url, {
        headers: { "xi-api-key": apiKey },
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }
        const message = extractElevenLabsErrorMessage(errorData, errorText);
        throw Object.assign(new Error(message), { status: response.status, details: errorData });
      }

      return await response.json();
    };

    try {
      const data = await fetchSharedVoices(derivedSearch);
      const combinedVoices: any[] = Array.isArray(data?.voices) ? [...data.voices] : [];
      let matchedStrategy = derivedSearch ? `search:${derivedSearch}` : "filters";

      if (combinedVoices.length < 6 && derivedSearch) {
        const seenIds = new Set(combinedVoices.map((v: any) => v.voice_id));

        const singleTopTerm = derivedSearch.split(/\s+/)[0] || "";
        if (singleTopTerm && singleTopTerm !== derivedSearch) {
          const singleData = await fetchSharedVoices(singleTopTerm).catch(() => null);
          if (Array.isArray(singleData?.voices)) {
            for (const v of singleData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }

        if (combinedVoices.length < 6) {
          const broadData = await fetchSharedVoices("").catch(() => null);
          if (Array.isArray(broadData?.voices)) {
            matchedStrategy =
              combinedVoices.length > 0
                ? `${matchedStrategy}+broadened`
                : "filters-broadened";
            for (const v of broadData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }

        if (combinedVoices.length < 4 && (accent || age)) {
          const relaxedData = await fetchSharedVoices(singleTopTerm, age, "").catch(() => null);
          if (Array.isArray(relaxedData?.voices)) {
            for (const v of relaxedData.voices) {
              if (v?.voice_id && !seenIds.has(v.voice_id)) {
                seenIds.add(v.voice_id);
                combinedVoices.push(v);
              }
            }
          }
        }
      }

      const rankingTokens = Array.from(
        new Set([...tokenize(description), ...tokenize(search)]),
      );

      const scoredVoices = combinedVoices.map((voice: any, idx: number) => {
        const haystack = [
          voice.name,
          voice.description,
          voice.descriptive,
          voice.use_case,
          voice.accent,
          voice.age,
          voice.gender,
          voice.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        let score = Math.max(0, 20 - idx * 0.25);
        for (const tok of rankingTokens) {
          if (haystack.includes(tok)) {
            score += VOCAL_AND_PERSONALITY_TERMS.has(tok) ? 14 : 7;
          }
        }
        if (
          voice.use_case === "narrative_story" ||
          voice.use_case === "characters_animation"
        ) {
          score += 6;
        }
        if (voice.category === "high_quality" || voice.category === "professional") {
          score += 3;
        }

        return {
          voice_id: voice.voice_id,
          public_owner_id: voice.public_owner_id,
          name: voice.name,
          category: voice.category,
          accent: voice.accent,
          age: voice.age,
          gender: voice.gender,
          language: voice.language,
          locale: voice.locale,
          description: voice.description,
          descriptive: voice.descriptive,
          use_case: voice.use_case,
          preview_url: voice.preview_url,
          is_added_by_user: Boolean(voice.is_added_by_user),
          cloned_by_count: voice.cloned_by_count,
          featured: Boolean(voice.featured),
          relevanceScore: Math.round(score),
        };
      });

      if (rankingTokens.length > 0) {
        scoredVoices.sort((a, b) => b.relevanceScore - a.relevanceScore);
      }

      res.json({
        success: true,
        voices: scoredVoices,
        hasMore: Boolean(data?.has_more),
        totalCount: data?.total_count ?? scoredVoices.length,
        usedSearchTerms: derivedSearch,
        matchedStrategy,
      });
    } catch (error: any) {
      const status = typeof error?.status === "number" ? error.status : 400;
      console.error("ElevenLabs Search Voice Library failed:", error);
      res.status(status).json({
        error: "ElevenLabs Voice Library search failed",
        message: error?.message || "Failed to search ElevenLabs Voice Library",
      });
    }
  };
  app.post("/api/tts/elevenlabs/search-library", handleElevenLabsSearchLibrary);

  // ElevenLabs Add Shared Voice from Voice Library to personal workspace
  app.post("/api/tts/elevenlabs/add-shared-voice", async (req, res) => {
    const { publicOwnerId, voiceId, voiceName } = req.body || {};
    const apiKey = getValidatedElevenLabsApiKey(res);
    if (!apiKey) return;

    if (!voiceId || typeof voiceId !== "string") {
      return res.status(400).json({
        error: "Missing voice ID",
        message: "A valid ElevenLabs voice ID is required.",
      });
    }

    if (!publicOwnerId || typeof publicOwnerId !== "string") {
      return res.status(400).json({
        error: "Missing owner ID",
        message: "Could not add shared voice because publicOwnerId is missing.",
      });
    }

    const safeName =
      String(voiceName || "Character Voice").trim().slice(0, 100) ||
      "Character Voice";

    try {
      const url = `https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(publicOwnerId)}/${encodeURIComponent(voiceId)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          new_name: safeName,
          bookmarked: true,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { detail: { message: errorText } };
        }
        const message = extractElevenLabsErrorMessage(errorData, errorText);

        if (
          message.toLowerCase().includes("already") &&
          message.toLowerCase().includes("voice")
        ) {
          return res.json({ success: true, voiceId, alreadyAdded: true });
        }

        return res.status(response.status).json({
          error: "Failed to add voice from Voice Library",
          message,
          details: errorData,
        });
      }

      const data = await response.json();
      void deletePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: getS3Bucket(),
        key: ELEVENLABS_VOICES_CACHE_KEY,
      });
      res.json({
        success: true,
        voiceId: data?.voice_id || voiceId,
      });
    } catch (error: any) {
      console.error("ElevenLabs Add Shared Voice failed:", error);
      res.status(400).json({
        error: "Failed to add voice from Voice Library",
        message: error?.message || "Failed to add shared voice",
      });
    }
  });

  // ElevenLabs Get Subscription
  app.get("/api/tts/elevenlabs/subscription", async (_req, res) => {
    const rawApiKey = process.env.ELEVENLABS_API_KEY;
    const apiKey = rawApiKey?.trim();
    if (!apiKey) return res.status(400).json({ error: "No API key" });

    try {
      const response = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
        headers: { "xi-api-key": apiKey },
      });
      if (!response.ok) throw new Error("Failed to fetch subscription");
      const data = await response.json();
      res.json(data);
    } catch {
      res.status(400).json({ error: "Failed to get subscription" });
    }
  });

  return { handleElevenLabsSearchLibrary };
}
