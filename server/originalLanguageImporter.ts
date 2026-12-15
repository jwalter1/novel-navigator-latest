/**
 * Optional Authoritative Original-Language Verbatim Text Importer.
 *
 * Used by both the New Book Import pipeline and the Asset-Preserving Reimport
 * pipeline when `options.importOriginalLanguageText` is enabled:
 *
 *  1. Detects the work's originally authored language & native title (auto-skips
 *     works originally authored in English unless an explicit source URL is given).
 *  2. Searches authoritative public-domain primary-text repositories in that
 *     language (native Wikisource, Project Gutenberg / Gutendex, Sefaria,
 *     SuttaCentral, Perseus, CText, Aozora Bunko, etc., plus optional Google Search
 *     grounding restricted to scholarly public-domain domains).
 *  3. Fetches and cleans the verbatim original-language text through the
 *     SSRF-hardened fetcher (`assertSafePublicUrl` / `fetchSafePublicBookBuffer`).
 *  4. Aligns exact verbatim passages from the fetched authoritative text onto each
 *     structured `DialogueLine.originalLanguageText` chapter by chapter (never
 *     back-translating from English).
 */
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Chapter } from "../src/types.ts";
import { withApiCostContext } from "./apiCostTracker.ts";
import { parseEpubBuffer } from "./epubParser.ts";
import {
  assertSafePublicUrl,
  countWords,
  fetchSafePublicBookBuffer,
  htmlToPlainText,
  splitBookTextIntoChapters,
  stripGutenbergBoilerplate,
  type RawSplitChapter,
} from "./importSourceFetcher.ts";
import {
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";

const USER_AGENT = "VisualLibraryOriginalTextImporter/1.0 (+public-domain-scholarly)";

export interface OriginalLanguageSpec {
  code: string;
  name: string;
  wikisourceSubdomain?: string;
  gutenbergCode?: string;
}

const KNOWN_ORIGINAL_LANGUAGES: readonly OriginalLanguageSpec[] = [
  { code: "en", name: "English", wikisourceSubdomain: "en", gutenbergCode: "en" },
  { code: "fr", name: "French", wikisourceSubdomain: "fr", gutenbergCode: "fr" },
  { code: "es", name: "Spanish", wikisourceSubdomain: "es", gutenbergCode: "es" },
  { code: "de", name: "German", wikisourceSubdomain: "de", gutenbergCode: "de" },
  { code: "it", name: "Italian", wikisourceSubdomain: "it", gutenbergCode: "it" },
  { code: "pt", name: "Portuguese", wikisourceSubdomain: "pt", gutenbergCode: "pt" },
  { code: "ru", name: "Russian", wikisourceSubdomain: "ru", gutenbergCode: "ru" },
  { code: "uk", name: "Ukrainian", wikisourceSubdomain: "uk", gutenbergCode: "uk" },
  { code: "ja", name: "Japanese", wikisourceSubdomain: "ja", gutenbergCode: "ja" },
  { code: "zh", name: "Chinese", wikisourceSubdomain: "zh", gutenbergCode: "zh" },
  { code: "ko", name: "Korean", wikisourceSubdomain: "ko", gutenbergCode: "ko" },
  { code: "ar", name: "Arabic", wikisourceSubdomain: "ar", gutenbergCode: "ar" },
  { code: "he", name: "Hebrew", wikisourceSubdomain: "he", gutenbergCode: "he" },
  { code: "arc", name: "Aramaic", wikisourceSubdomain: "he" },
  { code: "pi", name: "Pali", wikisourceSubdomain: "sa" },
  { code: "grc", name: "Ancient Greek", wikisourceSubdomain: "el", gutenbergCode: "el" },
  { code: "el", name: "Greek", wikisourceSubdomain: "el", gutenbergCode: "el" },
  { code: "la", name: "Latin", wikisourceSubdomain: "la", gutenbergCode: "la" },
  { code: "sa", name: "Sanskrit", wikisourceSubdomain: "sa", gutenbergCode: "sa" },
  { code: "fa", name: "Persian", wikisourceSubdomain: "fa", gutenbergCode: "fa" },
  { code: "pl", name: "Polish", wikisourceSubdomain: "pl", gutenbergCode: "pl" },
  { code: "nl", name: "Dutch", wikisourceSubdomain: "nl", gutenbergCode: "nl" },
  { code: "sv", name: "Swedish", wikisourceSubdomain: "sv", gutenbergCode: "sv" },
  { code: "no", name: "Norwegian", wikisourceSubdomain: "no", gutenbergCode: "no" },
  { code: "da", name: "Danish", wikisourceSubdomain: "da", gutenbergCode: "da" },
  { code: "cs", name: "Czech", wikisourceSubdomain: "cs", gutenbergCode: "cs" },
  { code: "hu", name: "Hungarian", wikisourceSubdomain: "hu", gutenbergCode: "hu" },
  { code: "tr", name: "Turkish", wikisourceSubdomain: "tr", gutenbergCode: "tr" },
];

const LANGUAGE_ALIASES: Record<string, string> = {
  english: "en",
  "old english": "en",
  "middle english": "en",
  "early modern english": "en",
  french: "fr",
  "old french": "fr",
  spanish: "es",
  castilian: "es",
  german: "de",
  italian: "it",
  portuguese: "pt",
  russian: "ru",
  ukrainian: "uk",
  japanese: "ja",
  "classical japanese": "ja",
  chinese: "zh",
  "classical chinese": "zh",
  "literary chinese": "zh",
  korean: "ko",
  arabic: "ar",
  "classical arabic": "ar",
  hebrew: "he",
  "biblical hebrew": "he",
  "classical hebrew": "he",
  aramaic: "arc",
  "biblical aramaic": "arc",
  "syriac": "arc",
  pali: "pi",
  "pāli": "pi",
  "ancient greek": "grc",
  "attic greek": "grc",
  "koine greek": "grc",
  "homeric greek": "grc",
  greek: "el",
  latin: "la",
  sanskrit: "sa",
  persian: "fa",
  farsi: "fa",
  polish: "pl",
  dutch: "nl",
  swedish: "sv",
  norwegian: "no",
  danish: "da",
  czech: "cs",
  hungarian: "hu",
  turkish: "tr",
};

const AUTHORITATIVE_ORIGINAL_HOSTS: Array<{
  pattern: RegExp;
  label: string;
  tier: "authoritative" | "scholarly" | "archive";
}> = [
  { pattern: /(^|\.)wikisource\.org$/i, label: "Wikisource", tier: "authoritative" },
  { pattern: /(^|\.)gutenberg\.org$/i, label: "Project Gutenberg", tier: "authoritative" },
  { pattern: /(^|\.)sefaria\.org$/i, label: "Sefaria", tier: "authoritative" },
  { pattern: /(^|\.)suttacentral\.net$/i, label: "SuttaCentral", tier: "authoritative" },
  { pattern: /(^|\.)perseus\.tufts\.edu$/i, label: "Perseus Digital Library", tier: "authoritative" },
  { pattern: /(^|\.)scaife\.perseus\.org$/i, label: "Scaife Viewer (Perseus)", tier: "authoritative" },
  { pattern: /(^|\.)ctext\.org$/i, label: "Chinese Text Project", tier: "authoritative" },
  { pattern: /(^|\.)aozora\.gr\.jp$/i, label: "Aozora Bunko", tier: "authoritative" },
  { pattern: /(^|\.)thelatinlibrary\.com$/i, label: "The Latin Library", tier: "scholarly" },
  { pattern: /(^|\.)gallica\.bnf\.fr$/i, label: "Gallica (BnF)", tier: "authoritative" },
  { pattern: /(^|\.)cervantesvirtual\.com$/i, label: "Biblioteca Virtual Miguel de Cervantes", tier: "authoritative" },
  { pattern: /(^|\.)liberliber\.it$/i, label: "Liber Liber", tier: "scholarly" },
  { pattern: /(^|\.)rvb\.ru$/i, label: "Russian Virtual Library (RVB)", tier: "scholarly" },
  { pattern: /(^|\.)ilibrary\.ru$/i, label: "iLibrary.ru", tier: "scholarly" },
  { pattern: /(^|\.)ukrlib\.com\.ua$/i, label: "UkrLib", tier: "scholarly" },
  { pattern: /(^|\.)elib\.nlu\.org\.ua$/i, label: "National Library of Ukraine", tier: "authoritative" },
  { pattern: /(^|\.)projekt-gutenberg\.org$/i, label: "Projekt Gutenberg-DE", tier: "scholarly" },
  { pattern: /(^|\.)sacred-texts\.com$/i, label: "Internet Sacred Text Archive", tier: "scholarly" },
  { pattern: /(^|\.)archive\.org$/i, label: "Internet Archive", tier: "archive" },
];

export interface DetectedOriginalLanguageResult {
  isOriginallyEnglish: boolean;
  languageCode: string;
  languageName: string;
  originalTitle: string;
  nativeAuthorName: string;
  searchQueries: string[];
  confidence: "high" | "medium" | "low";
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

export interface OriginalLanguageSourceCandidate {
  id: string;
  title: string;
  author: string;
  languageCode: string;
  languageName: string;
  sourceLabel: string;
  authorityTier: "authoritative" | "scholarly" | "archive";
  format: "wikisource" | "sefaria" | "txt" | "epub" | "html";
  textUrl: string;
  qualityBadge: string;
  notes?: string;
}

export interface FetchedOriginalLanguageDocument {
  languageCode: string;
  languageName: string;
  sourceUrl: string;
  sourceLabel: string;
  title: string;
  fullText: string;
  wordCount: number;
  charCount: number;
  chapters: RawSplitChapter[];
  fetchedAt: string;
}

export function normalizeOriginalLanguageSpec(
  codeOrName?: string | null,
  fallbackName?: string | null,
): OriginalLanguageSpec {
  const raw = String(codeOrName || "").trim().toLowerCase();
  const mappedCode = LANGUAGE_ALIASES[raw] || raw.split(/[-_]/)[0] || "";
  const matched = KNOWN_ORIGINAL_LANGUAGES.find(
    (s) => s.code === mappedCode || s.name.toLowerCase() === raw,
  );
  if (matched) return matched;

  const fallbackRaw = String(fallbackName || "").trim();
  const byFallback = KNOWN_ORIGINAL_LANGUAGES.find(
    (s) => s.name.toLowerCase() === fallbackRaw.toLowerCase(),
  );
  if (byFallback) return byFallback;

  const cleanCode = mappedCode.replace(/[^a-z]/g, "").slice(0, 6) || "und";
  const cleanName =
    fallbackRaw ||
    (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Original Language");
  return {
    code: cleanCode,
    name: cleanName,
    wikisourceSubdomain: /^[a-z]{2,3}$/.test(cleanCode) ? cleanCode : undefined,
    gutenbergCode: /^[a-z]{2}$/.test(cleanCode) ? cleanCode : undefined,
  };
}

export function classifyAuthoritativeHost(rawUrl: string): {
  label: string;
  tier: "authoritative" | "scholarly" | "archive";
  isRecognized: boolean;
} {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    for (const entry of AUTHORITATIVE_ORIGINAL_HOSTS) {
      if (entry.pattern.test(host)) {
        return { label: entry.label, tier: entry.tier, isRecognized: true };
      }
    }
    return { label: host.replace(/^www\./i, ""), tier: "archive", isRecognized: false };
  } catch {
    return { label: "External Source", tier: "archive", isRecognized: false };
  }
}

export async function detectOriginalAuthoredLanguage(params: {
  title: string;
  author?: string;
  year?: string;
  translatedBy?: string;
  gAI: GoogleGenAI | null;
}): Promise<DetectedOriginalLanguageResult> {
  const { title, author = "", year = "", translatedBy = "", gAI } = params;

  if (!gAI) {
    return {
      isOriginallyEnglish: !translatedBy.trim(),
      languageCode: !translatedBy.trim() ? "en" : "und",
      languageName: !translatedBy.trim() ? "English" : "Unknown",
      originalTitle: title,
      nativeAuthorName: author,
      searchQueries: [title, `${title} ${author}`.trim()].filter(Boolean),
      confidence: "low",
    };
  }

  try {
    const response = await withApiCostContext(
      {
        provider: "gemini",
        module: "original-language-importer",
        purpose: "import_original_language_detect",
        callType: "text",
        metadata: { novelTitle: title },
      },
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Identify the ORIGINAL language in which this literary work was first authored and published.
Title: ${title}
Author: ${author || "Unknown"}
Year: ${year || "Unknown"}
Known English Translator (if any): ${translatedBy || "None specified"}

Rules:
- Return "isOriginallyEnglish": true ONLY if the author originally wrote this work in English (including Old/Middle/Early Modern English).
- If the work was originally written in another language (e.g., Russian, French, Spanish, German, Italian, Portuguese, Japanese, Classical Chinese, Korean, Arabic, Biblical Hebrew, Aramaic, Pali, Ancient Greek, Latin, Sanskrit, Persian, Norwegian, etc.), set "isOriginallyEnglish": false.
- Provide the exact original-language title ("originalTitle") in its authentic native script (e.g., "Преступление и наказание", "Les Misérables", "Don Quijote de la Mancha", "Ἰλιάς", "धम्मपद", "איוב").
- Provide 2-3 concise native-language search queries suitable for searching Wikisource, Project Gutenberg, Perseus, Sefaria, or SuttaCentral.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isOriginallyEnglish: { type: Type.BOOLEAN },
                languageCode: {
                  type: Type.STRING,
                  description:
                    "ISO 639 code (e.g. en, fr, es, de, it, pt, ru, ja, zh, ko, ar, he, arc, pi, grc, la, sa, no, sv, pl)",
                },
                languageName: {
                  type: Type.STRING,
                  description: "English name of the original authored language",
                },
                originalTitle: {
                  type: Type.STRING,
                  description: "Authentic title in the original language and script",
                },
                nativeAuthorName: {
                  type: Type.STRING,
                  description: "Author name in the original language/script",
                },
                searchQueries: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                confidence: {
                  type: Type.STRING,
                  enum: ["high", "medium", "low"],
                },
              },
              required: [
                "isOriginallyEnglish",
                "languageCode",
                "languageName",
                "originalTitle",
                "searchQueries",
                "confidence",
              ],
            },
          },
        }),
    );

    const parsed = JSON.parse(response.text || "{}") as Partial<DetectedOriginalLanguageResult>;
    const spec = normalizeOriginalLanguageSpec(parsed.languageCode, parsed.languageName);
    const isEng = Boolean(parsed.isOriginallyEnglish) || spec.code === "en";
    const queries = Array.isArray(parsed.searchQueries)
      ? parsed.searchQueries.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 4)
      : [];
    if (parsed.originalTitle && !queries.includes(parsed.originalTitle)) {
      queries.unshift(String(parsed.originalTitle).trim());
    }

    return {
      isOriginallyEnglish: isEng,
      languageCode: spec.code,
      languageName: parsed.languageName?.trim() || spec.name,
      originalTitle: parsed.originalTitle?.trim() || title,
      nativeAuthorName: parsed.nativeAuthorName?.trim() || author,
      searchQueries: queries.length > 0 ? queries : [title],
      confidence:
        parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low"
          ? parsed.confidence
          : "medium",
      usageMetadata: response.usageMetadata
        ? {
            promptTokenCount: response.usageMetadata.promptTokenCount,
            candidatesTokenCount: response.usageMetadata.candidatesTokenCount,
            thoughtsTokenCount: response.usageMetadata.thoughtsTokenCount,
          }
        : undefined,
    };
  } catch (err: any) {
    if (isImportQuotaHaltError(err)) throw err;
    if (isCreditOrQuotaError(err)) {
      tripImportQuotaHalt({
        provider: "Gemini",
        err,
        reason: err?.message || "Gemini quota reached",
        title,
      });
    }
    return {
      isOriginallyEnglish: !translatedBy.trim(),
      languageCode: !translatedBy.trim() ? "en" : "und",
      languageName: !translatedBy.trim() ? "English" : "Original Language",
      originalTitle: title,
      nativeAuthorName: author,
      searchQueries: [title],
      confidence: "low",
    };
  }
}

// ============================================================================
// Authoritative Primary-Text Archive Discovery
// ============================================================================

async function searchNativeWikisource(
  subdomain: string,
  query: string,
  spec: OriginalLanguageSpec,
  authorHint: string,
): Promise<OriginalLanguageSourceCandidate[]> {
  if (!/^[a-z]{2,3}$/.test(subdomain)) return [];
  try {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query,
      srnamespace: "0",
      srlimit: "6",
      format: "json",
    });
    const res = await fetch(`https://${subdomain}.wikisource.org/w/api.php?${params.toString()}`, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ pageid: number; title: string; snippet?: string }> };
    };
    const hits = data?.query?.search || [];
    const results: OriginalLanguageSourceCandidate[] = [];
    for (const hit of hits) {
      const pageTitle = String(hit.title || "").trim();
      if (!pageTitle) continue;
      // Prefer top-level work pages over isolated footnotes/chapters when possible
      const slashDepth = (pageTitle.match(/\//g) || []).length;
      if (slashDepth >= 2) continue;
      const url = `https://${subdomain}.wikisource.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, "_"))}`;
      const cleanSnippet = String(hit.snippet || "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);
      results.push({
        id: `ws:${subdomain}:${hit.pageid}`,
        title: pageTitle,
        author: authorHint || `Wikisource (${subdomain})`,
        languageCode: spec.code,
        languageName: spec.name,
        sourceLabel: `Wikisource (${subdomain.toUpperCase()})`,
        authorityTier: "authoritative",
        format: "wikisource",
        textUrl: url,
        qualityBadge: `Authoritative · ${spec.name} Wikisource`,
        notes: cleanSnippet || `Full verbatim public-domain text on ${subdomain}.wikisource.org.`,
      });
      if (results.length >= 4) break;
    }
    return results;
  } catch {
    return [];
  }
}

async function searchGutendexByLanguage(
  query: string,
  spec: OriginalLanguageSpec,
): Promise<OriginalLanguageSourceCandidate[]> {
  if (!spec.gutenbergCode || !/^[a-z]{2}$/.test(spec.gutenbergCode)) return [];
  try {
    const params = new URLSearchParams({
      search: query,
      languages: spec.gutenbergCode,
    });
    const res = await fetch(`https://gutendex.com/books/?${params.toString()}`, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id: number;
        title: string;
        authors?: Array<{ name: string }>;
        languages?: string[];
        formats?: Record<string, string>;
      }>;
    };
    const results: OriginalLanguageSourceCandidate[] = [];
    for (const item of (data?.results || []).slice(0, 5)) {
      const formats = item.formats || {};
      const txtUrl =
        formats["text/plain; charset=utf-8"] ||
        formats["text/plain; charset=us-ascii"] ||
        formats["text/plain"] ||
        `https://www.gutenberg.org/ebooks/${item.id}.txt.utf-8`;
      const epubUrl = formats["application/epub+zip"];
      const preferredUrl = txtUrl || epubUrl;
      if (!preferredUrl || !/^https?:\/\//i.test(preferredUrl)) continue;
      results.push({
        id: `pg:${spec.gutenbergCode}:${item.id}`,
        title: item.title || query,
        author: item.authors?.map((a) => a.name).join("; ") || "Project Gutenberg",
        languageCode: spec.code,
        languageName: spec.name,
        sourceLabel: `Project Gutenberg (${spec.gutenbergCode.toUpperCase()})`,
        authorityTier: "authoritative",
        format: txtUrl ? "txt" : "epub",
        textUrl: preferredUrl,
        qualityBadge: `Authoritative · PG #${item.id} (${spec.name})`,
        notes: `Direct UTF-8 verbatim ${spec.name} edition from Project Gutenberg.`,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchSefariaAuthoritative(
  title: string,
  spec: OriginalLanguageSpec,
): Promise<OriginalLanguageSourceCandidate[]> {
  if (spec.code !== "he" && spec.code !== "arc") return [];
  try {
    const res = await fetch(
      `https://www.sefaria.org/api/name/${encodeURIComponent(title)}?limit=5`,
      {
        signal: AbortSignal.timeout(7000),
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      completions?: string[];
      completion_objects?: Array<{ title?: string; key?: string; type?: string }>;
    };
    const candidates: OriginalLanguageSourceCandidate[] = [];
    const seen = new Set<string>();
    const names = [
      ...(data.completion_objects || [])
        .filter((o) => !o.type || o.type === "ref" || o.type === "Book")
        .map((o) => o.key || o.title || ""),
      ...(data.completions || []),
    ];
    for (const rawName of names) {
      const clean = String(rawName || "").trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      const slug = encodeURIComponent(clean.replace(/ /g, "_"));
      candidates.push({
        id: `sefaria:${slug}`,
        title: clean,
        author: "Sefaria Canonical Archive",
        languageCode: spec.code,
        languageName: spec.name,
        sourceLabel: "Sefaria",
        authorityTier: "authoritative",
        format: "sefaria",
        textUrl: `https://www.sefaria.org/${slug}`,
        qualityBadge: `Authoritative · Sefaria (${spec.name})`,
        notes: `Scholarly vocalized/verbatim ${spec.name} primary text from Sefaria.org.`,
      });
      if (candidates.length >= 3) break;
    }
    return candidates;
  } catch {
    return [];
  }
}

async function searchScholarlyArchivesWithGrounding(params: {
  title: string;
  originalTitle: string;
  author: string;
  spec: OriginalLanguageSpec;
  gAI: GoogleGenAI | null;
}): Promise<OriginalLanguageSourceCandidate[]> {
  const { title, originalTitle, author, spec, gAI } = params;
  if (!gAI) return [];

  try {
    const response = await withApiCostContext(
      {
        provider: "gemini",
        module: "original-language-importer",
        purpose: "import_original_language_search",
        callType: "search-grounded",
        metadata: { novelTitle: title, languageCode: spec.code },
      },
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Find 2 to 4 authoritative public-domain full-text URLs for the ORIGINAL VERBATIM ${spec.name} text of "${title}" (original title: "${originalTitle}") by ${author || "Unknown"}.
Prioritize scholarly primary-text archives:
- ${spec.wikisourceSubdomain ? `${spec.wikisourceSubdomain}.wikisource.org` : "wikisource.org"}
- gutenberg.org
- sefaria.org (for Hebrew / Aramaic)
- suttacentral.net (for Pali)
- perseus.tufts.edu / scaife.perseus.org (for Ancient Greek / Latin)
- ctext.org (for Classical Chinese)
- aozora.gr.jp (for Japanese)
- gallica.bnf.fr, cervantesvirtual.com, liberliber.it, rvb.ru, ilibrary.ru, thelatinlibrary.com, archive.org

Return ONLY URLs that actually contain the original ${spec.name} primary text (not English translations, not Wikipedia articles, not book reviews).
Format each line as: TITLE | URL | ARCHIVE_NAME`,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
    );

    const candidates: OriginalLanguageSourceCandidate[] = [];
    const seen = new Set<string>();
    const addCandidate = (rawUrl: string, labelTitle: string, sourceHint?: string) => {
      const cleanUrl = rawUrl.trim().replace(/[),.;]+$/, "");
      if (!/^https?:\/\//i.test(cleanUrl)) return;
      if (/wikipedia\.org/i.test(cleanUrl)) return;
      if (seen.has(cleanUrl)) return;
      const hostInfo = classifyAuthoritativeHost(cleanUrl);
      if (!hostInfo.isRecognized) return;
      seen.add(cleanUrl);

      let format: OriginalLanguageSourceCandidate["format"] = "html";
      if (/wikisource\.org/i.test(cleanUrl)) format = "wikisource";
      else if (/sefaria\.org/i.test(cleanUrl)) format = "sefaria";
      else if (/\.epub(\?|$)/i.test(cleanUrl)) format = "epub";
      else if (/\.txt(\.utf-?8)?(\?|$)/i.test(cleanUrl)) format = "txt";

      candidates.push({
        id: `grounded:${candidates.length}:${cleanUrl.slice(0, 48)}`,
        title: labelTitle || originalTitle || title,
        author: author || hostInfo.label,
        languageCode: spec.code,
        languageName: spec.name,
        sourceLabel: sourceHint || hostInfo.label,
        authorityTier: hostInfo.tier,
        format,
        textUrl: cleanUrl,
        qualityBadge: `${hostInfo.tier === "authoritative" ? "Authoritative" : "Scholarly"} · ${hostInfo.label}`,
        notes: `Verified public-domain ${spec.name} source on ${hostInfo.label}.`,
      });
    };

    const text = response.text || "";
    const lineRe = /([^\n|]{2,140})\|\s*(https?:\/\/[^\s|]+)\s*(?:\|\s*([^\n|]{2,80}))?/g;
    let m: RegExpExecArray | null;
    while ((m = lineRe.exec(text)) !== null) {
      addCandidate(m[2], m[1].replace(/^[-*\d.)\s]+/, "").trim(), m[3]?.trim());
    }

    const groundingChunks =
      (response as any)?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    for (const chunk of groundingChunks) {
      const uri = chunk?.web?.uri;
      const chunkTitle = chunk?.web?.title;
      if (typeof uri === "string") {
        addCandidate(uri, typeof chunkTitle === "string" ? chunkTitle : originalTitle || title);
      }
    }

    return candidates.slice(0, 5);
  } catch {
    return [];
  }
}

export async function searchAuthoritativeOriginalLanguageSources(params: {
  title: string;
  author?: string;
  year?: string;
  translatedBy?: string;
  languageCode?: string;
  languageName?: string;
  originalTitle?: string;
  includeWebSearch?: boolean;
  gAI: GoogleGenAI | null;
}): Promise<{
  detected: DetectedOriginalLanguageResult;
  candidates: OriginalLanguageSourceCandidate[];
}> {
  const {
    title,
    author = "",
    year = "",
    translatedBy = "",
    languageCode,
    languageName,
    originalTitle,
    includeWebSearch = true,
    gAI,
  } = params;

  let detected: DetectedOriginalLanguageResult;
  if (languageCode || languageName) {
    const spec = normalizeOriginalLanguageSpec(languageCode, languageName);
    detected = {
      isOriginallyEnglish: spec.code === "en",
      languageCode: spec.code,
      languageName: languageName?.trim() || spec.name,
      originalTitle: originalTitle?.trim() || title,
      nativeAuthorName: author,
      searchQueries: [originalTitle?.trim() || title, title].filter(Boolean),
      confidence: "high",
    };
    if (gAI && !originalTitle && spec.code !== "en") {
      const aiDetected = await detectOriginalAuthoredLanguage({
        title,
        author,
        year,
        translatedBy,
        gAI,
      });
      if (aiDetected.originalTitle && aiDetected.originalTitle !== title) {
        detected.originalTitle = aiDetected.originalTitle;
        detected.nativeAuthorName = aiDetected.nativeAuthorName || author;
        detected.searchQueries = Array.from(
          new Set([aiDetected.originalTitle, ...aiDetected.searchQueries, title]),
        );
      }
    }
  } else {
    detected = await detectOriginalAuthoredLanguage({
      title,
      author,
      year,
      translatedBy,
      gAI,
    });
  }

  if (detected.isOriginallyEnglish) {
    return { detected, candidates: [] };
  }

  const spec = normalizeOriginalLanguageSpec(detected.languageCode, detected.languageName);
  const primaryQuery = detected.originalTitle || detected.searchQueries[0] || title;
  const secondaryQuery =
    detected.searchQueries.find((q) => q !== primaryQuery) ||
    `${primaryQuery} ${detected.nativeAuthorName || author}`.trim();

  const tasks: Array<Promise<OriginalLanguageSourceCandidate[]>> = [];
  if (spec.wikisourceSubdomain) {
    tasks.push(searchNativeWikisource(spec.wikisourceSubdomain, primaryQuery, spec, detected.nativeAuthorName || author));
    if (secondaryQuery && secondaryQuery !== primaryQuery) {
      tasks.push(searchNativeWikisource(spec.wikisourceSubdomain, secondaryQuery, spec, detected.nativeAuthorName || author));
    }
  }
  if (spec.gutenbergCode) {
    tasks.push(searchGutendexByLanguage(primaryQuery, spec));
    if (title !== primaryQuery) {
      tasks.push(searchGutendexByLanguage(title, spec));
    }
  }
  if (spec.code === "he" || spec.code === "arc") {
    tasks.push(searchSefariaAuthoritative(title, spec));
  }
  if (includeWebSearch && gAI) {
    tasks.push(
      searchScholarlyArchivesWithGrounding({
        title,
        originalTitle: detected.originalTitle,
        author: detected.nativeAuthorName || author,
        spec,
        gAI,
      }),
    );
  }

  const batches = await Promise.all(tasks);
  const deduped: OriginalLanguageSourceCandidate[] = [];
  const seenUrls = new Set<string>();
  const tierRank = { authoritative: 0, scholarly: 1, archive: 2 } as const;

  for (const batch of batches) {
    for (const item of batch) {
      const key = item.textUrl.trim().toLowerCase();
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      deduped.push(item);
    }
  }

  deduped.sort((a, b) => {
    const td = tierRank[a.authorityTier] - tierRank[b.authorityTier];
    if (td !== 0) return td;
    if (a.format === "wikisource" && b.format !== "wikisource") return -1;
    if (b.format === "wikisource" && a.format !== "wikisource") return 1;
    if (a.format === "sefaria" && b.format !== "sefaria") return -1;
    if (b.format === "sefaria" && a.format !== "sefaria") return 1;
    return 0;
  });

  return {
    detected,
    candidates: deduped.slice(0, 12),
  };
}

// ============================================================================
// SSRF-Hardened Authoritative Verbatim Text Fetcher
// ============================================================================

async function fetchAnyWikisourceFullText(parsedUrl: URL): Promise<{
  title: string;
  text: string;
  sourceUrl: string;
}> {
  const hostMatch = parsedUrl.hostname.toLowerCase().match(/^([a-z]{2,3})\.wikisource\.org$/);
  if (!hostMatch) {
    throw new Error("Unsupported Wikisource subdomain.");
  }
  const subdomain = hostMatch[1];
  const pathMatch = parsedUrl.pathname.match(/^\/wiki\/(.+)$/);
  if (!pathMatch) {
    throw new Error("Wikisource URL must point to a /wiki/ page.");
  }

  let pageTitle = pathMatch[1];
  try {
    pageTitle = decodeURIComponent(pageTitle).replace(/_/g, " ").trim();
  } catch {
    pageTitle = pageTitle.replace(/_/g, " ").trim();
  }
  if (!pageTitle || pageTitle.length > 260) {
    throw new Error("Invalid Wikisource page title.");
  }

  const apiBase = `https://${subdomain}.wikisource.org/w/api.php`;
  const fetchExtract = async (title: string): Promise<string> => {
    const params = new URLSearchParams({
      action: "query",
      prop: "extracts",
      explaintext: "1",
      redirects: "1",
      titles: title,
      format: "json",
    });
    const res = await fetch(`${apiBase}?${params.toString()}`, {
      signal: AbortSignal.timeout(12_000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return "";
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = Object.values(json?.query?.pages || {});
    return String(pages[0]?.extract || "").trim();
  };

  let mainText = await fetchExtract(pageTitle);

  // If the main page is a table of contents (< 5,000 chars), assemble chapter subpages
  if (mainText.length < 5000) {
    const subParams = new URLSearchParams({
      action: "query",
      list: "allpages",
      apprefix: `${pageTitle}/`,
      apnamespace: "0",
      aplimit: "45",
      format: "json",
    });
    const subRes = await fetch(`${apiBase}?${subParams.toString()}`, {
      signal: AbortSignal.timeout(12_000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (subRes.ok) {
      const subData = (await subRes.json()) as {
        query?: { allpages?: Array<{ title: string }> };
      };
      const subPages = (subData?.query?.allpages || [])
        .map((p) => p.title)
        .filter((t) => !/\/(Index|Notes|Preface|Introduction|Front matter)$/i.test(t))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .slice(0, 45);

      if (subPages.length >= 2) {
        const chapterTexts: string[] = [];
        let totalChars = 0;
        for (const subTitle of subPages) {
          if (totalChars > 3_500_000) break;
          const chText = await fetchExtract(subTitle);
          if (chText.length >= 80) {
            const shortHeading = subTitle.slice(pageTitle.length + 1).trim();
            const block = `CHAPTER ${chapterTexts.length + 1}: ${shortHeading}\n\n${chText}`;
            chapterTexts.push(block);
            totalChars += block.length;
          }
        }
        if (chapterTexts.length > 0) {
          mainText = chapterTexts.join("\n\n");
        }
      }
    }
  }

  return {
    title: pageTitle,
    text: mainText,
    sourceUrl: `https://${subdomain}.wikisource.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, "_"))}`,
  };
}

function flattenSefariaHebrewText(node: unknown): string[] {
  if (typeof node === "string") {
    const clean = node.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return clean ? [clean] : [];
  }
  if (Array.isArray(node)) {
    const out: string[] = [];
    for (const item of node) {
      out.push(...flattenSefariaHebrewText(item));
    }
    return out;
  }
  return [];
}

async function fetchSefariaVerbatimText(parsedUrl: URL): Promise<{
  title: string;
  text: string;
  sourceUrl: string;
}> {
  const refPath = parsedUrl.pathname.replace(/^\/+|\/+$/g, "");
  if (!refPath || refPath.length > 160 || !/^[A-Za-z0-9_.,:'%-]+$/.test(refPath)) {
    throw new Error("Invalid Sefaria reference URL.");
  }

  let decodedRef = refPath;
  try {
    decodedRef = decodeURIComponent(refPath);
  } catch {
    throw new Error("Invalid percent-encoding in Sefaria reference URL.");
  }

  // Fetch up to 60 chapters if the top-level ref returns a multi-chapter structure
  const res = await fetch(
    `https://www.sefaria.org/api/texts/${encodeURIComponent(decodedRef)}?context=0&pad=0`,
    {
      signal: AbortSignal.timeout(12_000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    },
  );
  if (!res.ok) {
    throw new Error(`Sefaria returned HTTP ${res.status} for ${refPath}.`);
  }
  const data = (await res.json()) as {
    ref?: string;
    heTitle?: string;
    he?: unknown;
    length?: number;
  };

  let chaptersOut: string[] = [];
  if (Array.isArray(data.he) && data.he.length > 0 && Array.isArray(data.he[0])) {
    (data.he as unknown[]).forEach((chNode, idx) => {
      const verses = flattenSefariaHebrewText(chNode);
      if (verses.length > 0) {
        chaptersOut.push(`CHAPTER ${idx + 1}\n\n${verses.join("\n\n")}`);
      }
    });
  } else {
    const verses = flattenSefariaHebrewText(data.he);
    if (verses.length > 0) {
      chaptersOut.push(verses.join("\n\n"));
    }
  }

  // If Sefaria returned only chapter 1 of a multi-chapter book (e.g., Job has 42), pull remaining chapters
  const totalLen = typeof data.length === "number" ? Math.min(data.length, 60) : 0;
  if (chaptersOut.length <= 1 && totalLen > 1 && !/\.\d+$/.test(refPath)) {
    chaptersOut = [];
    for (let ch = 1; ch <= totalLen; ch++) {
      try {
        const chRes = await fetch(
          `https://www.sefaria.org/api/texts/${encodeURIComponent(`${decodedRef}.${ch}`)}?context=0&pad=0`,
          {
            signal: AbortSignal.timeout(8_000),
            headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          },
        );
        if (!chRes.ok) continue;
        const chData = (await chRes.json()) as { he?: unknown };
        const verses = flattenSefariaHebrewText(chData.he);
        if (verses.length > 0) {
          chaptersOut.push(`CHAPTER ${ch}\n\n${verses.join("\n\n")}`);
        }
      } catch {
        break;
      }
    }
  }

  const fullText = chaptersOut.join("\n\n").trim();
  if (fullText.length < 100) {
    throw new Error("Sefaria returned insufficient verbatim original-language text.");
  }
  return {
    title: data.heTitle || data.ref || decodedRef.replace(/_/g, " "),
    text: fullText,
    sourceUrl: `https://www.sefaria.org/${encodeURIComponent(decodedRef)}`,
  };
}

export async function fetchAuthoritativeOriginalLanguageText(params: {
  url: string;
  languageCode: string;
  languageName: string;
  sourceLabel?: string;
}): Promise<FetchedOriginalLanguageDocument> {
  const { url, languageCode, languageName, sourceLabel } = params;
  // SSRF gate: blocks private/loopback/link-local IPs, credentials, non-http(s) schemes
  const parsedUrl = await assertSafePublicUrl(url);
  const hostInfo = classifyAuthoritativeHost(parsedUrl.toString());
  const effectiveLabel = sourceLabel?.trim() || hostInfo.label;

  let rawTitle = "";
  let cleanedText = "";
  let preSplitChapters: RawSplitChapter[] | null = null;
  let finalSourceUrl = parsedUrl.toString();

  if (/^[a-z]{2,3}\.wikisource\.org$/i.test(parsedUrl.hostname)) {
    const ws = await fetchAnyWikisourceFullText(parsedUrl);
    rawTitle = ws.title;
    cleanedText = ws.text;
    finalSourceUrl = ws.sourceUrl;
  } else if (/(^|\.)sefaria\.org$/i.test(parsedUrl.hostname)) {
    const sef = await fetchSefariaVerbatimText(parsedUrl);
    rawTitle = sef.title;
    cleanedText = sef.text;
    finalSourceUrl = sef.sourceUrl;
  } else {
    const fetched = await fetchSafePublicBookBuffer(parsedUrl.toString());
    finalSourceUrl = fetched.finalUrl || parsedUrl.toString();
    const isEpub =
      fetched.contentType.includes("epub") ||
      /\.epub(\?|$)/i.test(finalSourceUrl) ||
      (fetched.buffer.length > 4 &&
        fetched.buffer[0] === 0x50 &&
        fetched.buffer[1] === 0x4b);

    if (isEpub) {
      const epub = await parseEpubBuffer(fetched.buffer);
      rawTitle = epub.metadata?.title || "";
      preSplitChapters = epub.chapters.map((ch, idx) => ({
        index: idx + 1,
        title: ch.title || `Section ${idx + 1}`,
        text: ch.text,
        wordCount: countWords(ch.text),
        charCount: ch.text.length,
      }));
      cleanedText = epub.plainText || epub.fullRawText;
    } else {
      const rawString = fetched.buffer.toString("utf8");
      const isHtml =
        fetched.contentType.includes("html") || /^\s*<(?:!doctype|html)\b/i.test(rawString.slice(0, 500));
      cleanedText = isHtml ? htmlToPlainText(rawString) : stripGutenbergBoilerplate(rawString);
    }
  }

  cleanedText = cleanedText.replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (cleanedText.length < 250) {
    throw new Error(
      `Authoritative original-language source returned too little text (${cleanedText.length} chars).`,
    );
  }

  const chapters =
    preSplitChapters && preSplitChapters.length > 0
      ? preSplitChapters
      : splitBookTextIntoChapters(cleanedText);

  return {
    languageCode,
    languageName,
    sourceUrl: finalSourceUrl,
    sourceLabel: effectiveLabel,
    title: rawTitle,
    fullText: cleanedText,
    wordCount: countWords(cleanedText),
    charCount: cleanedText.length,
    chapters,
    fetchedAt: new Date().toISOString(),
  };
}

// ============================================================================
// Verbatim Passage-to-Dialogue Alignment (Never Translates; Copies Verbatim)
// ============================================================================

function selectVerbatimWindowForChapter(
  doc: FetchedOriginalLanguageDocument,
  chapterIndex: number,
  totalEnglishChapters: number,
): string {
  const MAX_EXCERPT_CHARS = 36_000;
  const origChapters = doc.chapters || [];

  // If chapter counts match closely, pick the corresponding chapter plus small boundary context
  if (
    origChapters.length > 1 &&
    totalEnglishChapters > 1 &&
    Math.abs(origChapters.length - totalEnglishChapters) <= Math.max(2, Math.round(totalEnglishChapters * 0.25))
  ) {
    const mappedIdx = Math.min(
      origChapters.length - 1,
      Math.max(0, Math.round((chapterIndex / Math.max(1, totalEnglishChapters - 1)) * (origChapters.length - 1))),
    );
    const prevTail = mappedIdx > 0 ? origChapters[mappedIdx - 1].text.slice(-1500) : "";
    const cur = origChapters[mappedIdx]?.text || "";
    const nextHead = mappedIdx + 1 < origChapters.length ? origChapters[mappedIdx + 1].text.slice(0, 1500) : "";
    const combined = [prevTail, cur, nextHead].filter(Boolean).join("\n\n");
    if (combined.length <= MAX_EXCERPT_CHARS) return combined;
    return combined.slice(0, MAX_EXCERPT_CHARS);
  }

  // Otherwise take a generous proportional slice of the full verbatim text with +/- 15% overlap
  const totalLen = doc.fullText.length;
  if (totalLen <= MAX_EXCERPT_CHARS) return doc.fullText;

  const chFraction = 1 / Math.max(1, totalEnglishChapters);
  const startRatio = Math.max(0, chapterIndex * chFraction - chFraction * 0.35);
  const endRatio = Math.min(1, (chapterIndex + 1) * chFraction + chFraction * 0.35);
  let start = Math.floor(startRatio * totalLen);
  let end = Math.ceil(endRatio * totalLen);
  if (end - start > MAX_EXCERPT_CHARS) {
    const mid = Math.floor(((chapterIndex + 0.5) * chFraction) * totalLen);
    start = Math.max(0, mid - Math.floor(MAX_EXCERPT_CHARS / 2));
    end = Math.min(totalLen, start + MAX_EXCERPT_CHARS);
  }
  return doc.fullText.slice(start, end);
}

export async function alignVerbatimOriginalLanguageChapter(params: {
  gAI: GoogleGenAI;
  novelTitle: string;
  chapter: Chapter;
  chapterIndex: number;
  totalEnglishChapters: number;
  originalDoc: FetchedOriginalLanguageDocument;
}): Promise<{
  chapter: Chapter;
  alignedCount: number;
  totalCount: number;
  usageMetadata: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    thoughtsTokenCount: number;
  };
}> {
  const { gAI, novelTitle, chapter, chapterIndex, totalEnglishChapters, originalDoc } = params;

  // Flatten all dialogue references in this chapter so we can align in bounded chunks
  const flatRefs: Array<{ sceneIdx: number; lineIdx: number; text: string }> = [];
  for (let s = 0; s < chapter.scenes.length; s++) {
    const dlg = chapter.scenes[s]?.dialogue || [];
    for (let l = 0; l < dlg.length; l++) {
      flatRefs.push({ sceneIdx: s, lineIdx: l, text: dlg[l]?.text || "" });
    }
  }

  const totalUsage = {
    promptTokenCount: 0,
    candidatesTokenCount: 0,
    thoughtsTokenCount: 0,
  };

  if (flatRefs.length === 0) {
    return { chapter, alignedCount: 0, totalCount: 0, usageMetadata: totalUsage };
  }

  const verbatimWindow = selectVerbatimWindowForChapter(
    originalDoc,
    chapterIndex,
    totalEnglishChapters,
  );

  // Clone scenes & dialogue cleanly
  const nextChapter: Chapter = {
    ...chapter,
    scenes: chapter.scenes.map((sc) => ({
      ...sc,
      dialogue: sc.dialogue.map((d) => ({ ...d })),
    })),
  };

  const LINES_PER_CHUNK = 32;
  let alignedCount = 0;

  for (let offset = 0; offset < flatRefs.length; offset += LINES_PER_CHUNK) {
    const chunk = flatRefs.slice(offset, offset + LINES_PER_CHUNK);
    const indexedEnglish = chunk
      .map((item, idx) => `[${offset + idx}] ${item.text}`)
      .join("\n");

    const prompt = `You are a scholarly textual alignment engine.
Book: "${novelTitle}" — Chapter ${chapterIndex + 1}: "${chapter.title}"
Original authored language: ${originalDoc.languageName} (${originalDoc.languageCode})
Authoritative source: ${originalDoc.sourceLabel} (${originalDoc.sourceUrl})

TASK:
For each indexed English dialogue/narration passage below, locate and extract the EXACT VERBATIM corresponding ${originalDoc.languageName} passage from the AUTHORITATIVE VERBATIM SOURCE EXCERPT below.

STRICT SCHOLARLY RULES:
1. COPY VERBATIM from the provided authoritative source text. Preserve the exact original wording, orthography, punctuation, diacritics, and script.
2. NEVER translate from English and NEVER invent or paraphrase original-language text that does not appear in the authoritative source excerpt.
3. Maintain strict chronological order — consecutive English passages correspond to consecutive spans of the original text.
4. If an indexed English passage cannot be matched to verbatim text in the provided excerpt, return "" (empty string) for that index.

=== AUTHORITATIVE VERBATIM ${originalDoc.languageName.toUpperCase()} SOURCE EXCERPT ===
${verbatimWindow}

=== ENGLISH PASSAGES TO ALIGN ===
${indexedEnglish}`;

    try {
      const response = await withApiCostContext(
        {
          provider: "gemini",
          module: "original-language-importer",
          purpose: "import_original_language_align",
          callType: "text",
          metadata: {
            novelTitle,
            chapterIndex,
            languageCode: originalDoc.languageCode,
          },
        },
        () =>
          gAI.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  alignments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        index: { type: Type.INTEGER },
                        verbatimOriginalText: { type: Type.STRING },
                      },
                      required: ["index", "verbatimOriginalText"],
                    },
                  },
                },
                required: ["alignments"],
              },
            },
          }),
      );

      if (response.usageMetadata) {
        totalUsage.promptTokenCount += response.usageMetadata.promptTokenCount || 0;
        totalUsage.candidatesTokenCount += response.usageMetadata.candidatesTokenCount || 0;
        totalUsage.thoughtsTokenCount += response.usageMetadata.thoughtsTokenCount || 0;
      }

      const parsed = JSON.parse(response.text || "{}") as {
        alignments?: Array<{ index: number; verbatimOriginalText?: string }>;
      };

      const byIndex = new Map<number, string>();
      for (const item of parsed.alignments || []) {
        if (typeof item?.index === "number" && typeof item?.verbatimOriginalText === "string") {
          const trimmed = item.verbatimOriginalText.trim();
          if (trimmed.length > 0) {
            byIndex.set(item.index, trimmed);
          }
        }
      }

      for (let i = 0; i < chunk.length; i++) {
        const globalIdx = offset + i;
        const matchedText = byIndex.get(globalIdx);
        if (matchedText) {
          const ref = chunk[i];
          nextChapter.scenes[ref.sceneIdx].dialogue[ref.lineIdx].originalLanguageText = matchedText;
          alignedCount += 1;
        }
      }
    } catch (err: any) {
      if (isImportQuotaHaltError(err)) throw err;
      if (isCreditOrQuotaError(err)) {
        tripImportQuotaHalt({
          provider: "Gemini",
          err,
          reason: err?.message || "Gemini quota reached",
          title: novelTitle,
        });
      }
      // Non-fatal per chunk: log warning and continue remaining chunks so the book still imports cleanly
      console.warn(
        `[OriginalLanguageAlign] Chunk ${offset}-${offset + chunk.length} alignment failed for "${novelTitle}" ch ${chapterIndex + 1}:`,
        err?.message || err,
      );
    }
  }

  return {
    chapter: nextChapter,
    alignedCount,
    totalCount: flatRefs.length,
    usageMetadata: totalUsage,
  };
}

/**
 * Propagates already-aligned verbatim `originalLanguageText` from an unabridged
 * chapter onto matching lines in the corresponding abridged chapter (zero extra LLM cost).
 */
export function propagateOriginalLanguageToAbridgedChapter(
  unabridgedChapter: Chapter,
  abridgedChapter: Chapter,
): Chapter {
  const byNormalizedText = new Map<string, string>();
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  for (const sc of unabridgedChapter.scenes || []) {
    for (const line of sc.dialogue || []) {
      if (line.originalLanguageText?.trim()) {
        const key = normalize(line.text || "");
        if (key.length >= 12 && !byNormalizedText.has(key)) {
          byNormalizedText.set(key, line.originalLanguageText.trim());
        }
      }
    }
  }

  if (byNormalizedText.size === 0) return abridgedChapter;

  return {
    ...abridgedChapter,
    scenes: (abridgedChapter.scenes || []).map((sc) => ({
      ...sc,
      dialogue: (sc.dialogue || []).map((line) => {
        if (line.originalLanguageText?.trim()) return line;
        const hit = byNormalizedText.get(normalize(line.text || ""));
        return hit ? { ...line, originalLanguageText: hit } : line;
      }),
    })),
  };
}
