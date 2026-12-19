import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";
import { recordApiCostEvent } from "./apiCostTracker.ts";

const SUPPORTED_NON_ENGLISH_LANGS: Record<string, string> = {
  es: "Spanish",
  fr: "French",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  ru: "Russian",
  uk: "Ukrainian",
  el: "Greek",
  ja: "Japanese",
  zh: "Chinese",
  ko: "Korean",
  ar: "Arabic",
  he: "Hebrew",
  arc: "Aramaic",
  pi: "Pali",
};

const NON_LATIN_SCRIPT_RE =
  /[\u0370-\u03FF\u0400-\u052F\u0590-\u06FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;

const HAS_LETTER_RE = /\p{L}/u;

const MAX_CACHE_ENTRIES = 2000;
const queryTranslationCache = new Map<string, string | null>();
const inFlightTranslations = new Map<string, Promise<string | null>>();

function setCacheEntry(key: string, value: string | null): void {
  if (queryTranslationCache.has(key)) {
    queryTranslationCache.delete(key);
  }
  while (queryTranslationCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = queryTranslationCache.keys().next().value;
    if (oldest !== undefined) queryTranslationCache.delete(oldest);
    else break;
  }
  queryTranslationCache.set(key, value);
}

export function hasNonLatinScript(text: string): boolean {
  return NON_LATIN_SCRIPT_RE.test(text);
}

export function shouldAttemptQueryTranslation(
  query: string,
  lang?: string,
): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 2 || trimmed.length > 200) return false;
  if (!HAS_LETTER_RE.test(trimmed)) return false;

  const normalizedLang = (lang || "").trim().toLowerCase();
  if (normalizedLang && normalizedLang !== "en" && normalizedLang in SUPPORTED_NON_ENGLISH_LANGS) {
    return true;
  }
  return hasNonLatinScript(trimmed);
}

export function normalizeTranslatedSearchQuery(
  rawTranslated: unknown,
  originalQuery: string,
): string | null {
  if (typeof rawTranslated !== "string") return null;
  const cleaned = rawTranslated
    .trim()
    .replace(/^["'«»“”`]+|["'«»“”`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 200) return null;
  if (cleaned.toLowerCase() === originalQuery.trim().toLowerCase()) {
    return null;
  }
  return cleaned;
}

export interface TranslateSearchQueryParams {
  query: string;
  lang?: string;
  getGenAI: () => GoogleGenAI | null;
}

/**
 * Translates a non-English library search query into concise English search terms
 * (preserving canonical English classic book titles & character names) with
 * in-memory LRU caching and in-flight deduplication.
 */
export async function translateSearchQueryToEnglish(
  params: TranslateSearchQueryParams,
): Promise<string | null> {
  const trimmed = params.query.trim();
  const normalizedLang = (params.lang || "").trim().toLowerCase();
  if (!shouldAttemptQueryTranslation(trimmed, normalizedLang)) {
    return null;
  }

  const cacheKey = `${normalizedLang || "auto"}:${trimmed.toLowerCase()}`;
  if (queryTranslationCache.has(cacheKey)) {
    return queryTranslationCache.get(cacheKey) ?? null;
  }

  const existingInFlight = inFlightTranslations.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const gAI = params.getGenAI();
  if (!gAI) {
    return null;
  }

  const langHint =
    normalizedLang && SUPPORTED_NON_ENGLISH_LANGS[normalizedLang]
      ? `The user's interface language is ${SUPPORTED_NON_ENGLISH_LANGS[normalizedLang]}.`
      : "Detect the source language automatically.";

  const runPromise = (async (): Promise<string | null> => {
    const startedAt = Date.now();
    try {
      const response = await gAI.models.generateContent({
        model: "gemini-helium",
        contents: [
          "Convert the following library search query into concise English search keywords for searching an English classic-literature and Scripture library.",
          langHint,
          "Rules:",
          "- If the query is already standard English (including English book titles or character names), set isAlreadyEnglish to true and return the original query unchanged.",
          "- If the query is a translated classic book title, author name, biblical book, or character name, use its standard canonical English title/name (e.g. 'Orgullo y prejuicio' -> 'Pride and Prejudice', '白鯨' -> 'Moby-Dick', 'Guerre et Paix' -> 'War and Peace', 'בראשית' -> 'Genesis').",
          "- Keep the output short and clean (no explanation, no extra quotes).",
          "",
          `Query: ${trimmed}`,
        ].join("\n"),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isAlreadyEnglish: { type: Type.BOOLEAN },
              englishQuery: { type: Type.STRING },
            },
            required: ["isAlreadyEnglish", "englishQuery"],
          },
        },
      });

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson) as {
        isAlreadyEnglish?: boolean;
        englishQuery?: string;
      };

      const usage = response.usageMetadata;
      recordApiCostEvent({
        provider: "gemini",
        model: "gemini-helium",
        module: "Library Search",
        purpose: "Multilingual Search Query Translation",
        callType: "text",
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        cachedInputTokens: usage?.cachedContentTokenCount ?? 0,
        durationMs: Date.now() - startedAt,
        status: "success",
      });

      if (parsed.isAlreadyEnglish) {
        setCacheEntry(cacheKey, null);
        return null;
      }

      const normalized = normalizeTranslatedSearchQuery(
        parsed.englishQuery,
        trimmed,
      );
      setCacheEntry(cacheKey, normalized);
      return normalized;
    } catch (err: any) {
      recordApiCostEvent({
        provider: "gemini",
        model: "gemini-helium",
        module: "Library Search",
        purpose: "Multilingual Search Query Translation",
        callType: "text",
        durationMs: Date.now() - startedAt,
        status: "error",
        errorMessage: err?.message || "Query translation failed",
      });
      return null;
    } finally {
      inFlightTranslations.delete(cacheKey);
    }
  })();

  inFlightTranslations.set(cacheKey, runPromise);
  return runPromise;
}
