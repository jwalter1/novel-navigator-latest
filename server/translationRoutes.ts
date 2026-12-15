import type { Express } from "express";
import crypto from "crypto";
import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";

const TARGET_LANGUAGE_NAMES: Record<string, string> = {
  es: "Spanish (Español)",
  fr: "French (Français)",
  de: "German (Deutsch)",
  it: "Italian (Italiano)",
  pt: "Portuguese (Português)",
  ru: "Russian (Русский)",
  uk: "Ukrainian (Українська)",
  el: "Greek (Ελληνικά)",
  ja: "Japanese (日本語)",
  zh: "Simplified Chinese (简体中文)",
  ko: "Korean (한국어)",
  ar: "Arabic (العربية)",
  he: "Hebrew (עברית)",
  arc: "Classical Literary Aramaic written in standard square Hebrew/Aramaic script (ארמית)",
  pi: "Pāli written in standard Romanized IAST script with diacritics (Pāli)",
};

const MAX_PASSAGES_PER_BATCH = 30;
const MAX_PASSAGE_CHARS = 2400;
const MAX_SERVER_CACHE_ENTRIES = 2000;

const serverTranslationCache = new Map<string, string>();

function makeCacheKey(targetLanguage: string, text: string): string {
  const hash = crypto.createHash("sha256").update(text).digest("hex").slice(0, 20);
  return `${targetLanguage}:${hash}`;
}

function setServerCacheEntry(key: string, value: string): void {
  if (serverTranslationCache.size >= MAX_SERVER_CACHE_ENTRIES) {
    const oldestKey = serverTranslationCache.keys().next().value;
    if (oldestKey) serverTranslationCache.delete(oldestKey);
  }
  serverTranslationCache.set(key, value);
}

export interface TranslationRouteDeps {
  getGenAI: () => GoogleGenAI | null;
  withGeminiRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
  formatGeminiRouteError: (
    error: unknown,
    fallbackLabel: string,
  ) => { statusCode: number; error: string; message: string };
}

export function registerTranslationRoutes(
  app: Express,
  deps: TranslationRouteDeps,
): void {
  app.post("/api/translate", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const targetLanguage =
        typeof body.targetLanguage === "string" ? body.targetLanguage.trim().toLowerCase() : "";
      const languageName = TARGET_LANGUAGE_NAMES[targetLanguage];
      if (!languageName) {
        return res.status(400).json({ error: "Unsupported targetLanguage." });
      }

      const rawPassages: unknown[] = Array.isArray(body.passages) ? body.passages : [];
      if (rawPassages.length === 0 || rawPassages.length > MAX_PASSAGES_PER_BATCH) {
        return res.status(400).json({
          error: `passages must be an array of 1 to ${MAX_PASSAGES_PER_BATCH} strings.`,
        });
      }

      const passages = rawPassages.map((item) =>
        typeof item === "string" ? item.trim().slice(0, MAX_PASSAGE_CHARS) : "",
      );
      const novelTitle =
        typeof body.novelTitle === "string" ? body.novelTitle.trim().slice(0, 160) : "";

      const results: string[] = new Array(passages.length).fill("");
      const uncachedIndices: number[] = [];
      let cachedCount = 0;

      for (let i = 0; i < passages.length; i++) {
        const text = passages[i];
        if (!text) {
          results[i] = "";
          continue;
        }
        const key = makeCacheKey(targetLanguage, text);
        const hit = serverTranslationCache.get(key);
        if (hit !== undefined) {
          results[i] = hit;
          cachedCount += 1;
        } else {
          uncachedIndices.push(i);
        }
      }

      if (uncachedIndices.length === 0) {
        return res.json({ translations: results, targetLanguage, cachedCount });
      }

      const gAI = deps.getGenAI();
      if (!gAI) {
        return res.status(503).json({ error: "Translation service is currently unavailable." });
      }

      const numberedInputs = uncachedIndices.map((idx, pos) => ({
        index: pos,
        text: passages[idx],
      }));

      const contextLine = novelTitle
        ? `These excerpts come from the literary work "${novelTitle}".`
        : "These excerpts come from a literary work.";

      const response = await deps.withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: [
            `Translate every entry in the JSON array below into natural, literary ${languageName}.`,
            contextLine,
            `Return a JSON object with a "translations" array of the exact same length (${numberedInputs.length}) in the exact same order, preserving tone, dialogue punctuation, and nuance. Do not omit, merge, or add entries.`,
            "",
            JSON.stringify(numberedInputs.map((item) => item.text)),
          ].join("\n"),
          config: {
            systemInstruction: `You are an expert literary translator translating classic literature passages into ${languageName}. Preserve voice, rhythm, and meaning faithfully without commentary.`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translations: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ["translations"],
            },
          },
        }),
      );

      const rawJson = (response.text ?? "{}").trim();
      let parsed: { translations?: unknown };
      try {
        parsed = JSON.parse(rawJson) as { translations?: unknown };
      } catch {
        return res.status(502).json({ error: "Received malformed translation response." });
      }

      const translatedBatch = Array.isArray(parsed.translations) ? parsed.translations : [];
      if (translatedBatch.length === 0) {
        return res.status(502).json({ error: "Translation response was empty." });
      }

      for (let pos = 0; pos < uncachedIndices.length; pos++) {
        const origIdx = uncachedIndices[pos];
        const translated =
          typeof translatedBatch[pos] === "string" && translatedBatch[pos].trim()
            ? translatedBatch[pos].trim()
            : passages[origIdx];
        results[origIdx] = translated;
        if (translated !== passages[origIdx]) {
          setServerCacheEntry(makeCacheKey(targetLanguage, passages[origIdx]), translated);
        }
      }

      return res.json({ translations: results, targetLanguage, cachedCount });
    } catch (error) {
      const formatted = deps.formatGeminiRouteError(error, "Failed to translate passages");
      return res.status(formatted.statusCode).json({ error: formatted.message });
    }
  });
}
