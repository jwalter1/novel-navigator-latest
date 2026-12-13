import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  PUBLIC_DOMAIN_SOURCE_PRIORITY,
  lookupSuggestedCatalogScores,
  type PublicDomainSourceArchive,
} from "./importHarness.ts";
import {
  ADAPTATION_BOUNDS,
  computeAdaptationLengthPlan,
  type AdaptationLengthPlan,
} from "../src/lib/importCostEstimator.ts";
import {
  lookupOriginalPageLengthWithGrounding,
  normalizeOriginalPageLength,
} from "./originalPageLengthLookup.ts";
import { withApiCostContext } from "./apiCostTracker.ts";
import {
  ImportQuotaHaltError,
  isCreditOrQuotaError,
  isImportQuotaHaltError,
  tripImportQuotaHalt,
} from "./importQuotaGuard.ts";

export type DiscoverySourceArchive = PublicDomainSourceArchive;

export interface DiscoveredBookSource {
  id: string;
  title: string;
  author: string;
  source: DiscoverySourceArchive;
  sourceLabel: string;
  format: "epub" | "txt" | "html" | "wikisource";
  textUrl: string;
  qualityBadge: string;
  year?: string;
  notes?: string;
}

export interface SourceCleaningOptions {
  stripFrontBackMatter: boolean;
  scrubOcrArtifacts: boolean;
  startMarker?: string;
  endMarker?: string;
}

export interface SourceCleaningReport {
  originalCharCount: number;
  cleanedCharCount: number;
  frontMatterCharsTrimmed: number;
  backMatterCharsTrimmed: number;
  ocrFixesApplied: number;
  illustrationTagsRemoved: number;
  runningHeadersRemoved: number;
  openingSnippet: string;
  closingSnippet: string;
  appliedStartMarker: string | null;
  appliedEndMarker: string | null;
}

export interface AdaptationResearchResult {
  title: string;
  author: string;
  year: string;
  culture: string;
  recommendedChapters: number;
  historicalSetting: string;
  themes: string[];
  keyCharacters: Array<{ name: string; role: string }>;
  chapterOutline: Array<{ title: string; focus: string }>;
  synopsisBrief: string;
  goodreadsRating: number | null;
  goodreadsUrl: string;
  originalPageLength: number | null;
  targetAdaptationPages: number;
  targetAdaptationWords: number;
  adaptationLengthPlan: AdaptationLengthPlan;
  suggestedGreatestBooksScore: number | null;
  suggestedGreatestAuthorScore: number | null;
  groundingSources: Array<{ title: string; url: string }>;
  wikipediaUrl: string | null;
}

const USER_AGENT = "VisualLibraryBookImporter/2.0 (+public-domain-research)";

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// ============================================================================
// 1. Multi-Archive Public-Domain Source Discovery
//    (Standard Ebooks, Project Gutenberg, Internet Archive, Wikisource, Web Search)
// ============================================================================

async function searchStandardEbooks(query: string): Promise<DiscoveredBookSource[]> {
  try {
    const res = await fetch(
      `https://standardebooks.org/ebooks?query=${encodeURIComponent(query)}&per-page=12`,
      {
        signal: AbortSignal.timeout(7000),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      },
    );
    if (!res.ok) return [];
    const html = await res.text();
    const results: DiscoveredBookSource[] = [];
    const seen = new Set<string>();

    // Standard Ebooks listing cards link to /ebooks/<author>/<title>[/<translator>]
    const itemRe = /<li[^>]*typeof="schema:Book"[\s\S]*?<\/li>/gi;
    const blocks = html.match(itemRe) || [];

    for (const block of blocks) {
      const hrefMatch = block.match(/href="(\/ebooks\/[a-z0-9_-]+\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)?)"/i);
      if (!hrefMatch) continue;
      const slugPath = hrefMatch[1];
      if (seen.has(slugPath)) continue;
      seen.add(slugPath);

      const titleMatch = block.match(/property="schema:name"[^>]*>([\s\S]*?)<\/span>/i);
      const authorMatch = block.match(/typeof="schema:Person"[\s\S]*?property="schema:name"[^>]*>([\s\S]*?)<\/span>/i);

      const parts = slugPath.replace(/^\/ebooks\//, "").split("/");
      const slugDownloadName = parts.join("_");
      const epubUrl = `https://standardebooks.org${slugPath}/downloads/${slugDownloadName}.epub?source=download`;

      const fallbackTitle = parts[1]
        ? parts[1].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
        : "Standard Ebooks Edition";
      const fallbackAuthor = parts[0]
        ? parts[0].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
        : "Unknown Author";

      results.push({
        id: `se:${slugPath}`,
        title: titleMatch ? stripTags(titleMatch[1]) : fallbackTitle,
        author: authorMatch ? stripTags(authorMatch[1]) : fallbackAuthor,
        source: "standard_ebooks",
        sourceLabel: "Standard Ebooks",
        format: "epub",
        textUrl: epubUrl,
        qualityBadge: "Preferred · Semantic EPUB",
        notes: "Proofread typography, semantic EPUB 3 chapters, zero Gutenberg boilerplate.",
      });
      if (results.length >= 6) break;
    }

    return results;
  } catch {
    return [];
  }
}

async function searchProjectGutenberg(query: string): Promise<DiscoveredBookSource[]> {
  const results: DiscoveredBookSource[] = [];
  const seen = new Set<string>();

  try {
    const opdsRes = await fetch(
      `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(query)}`,
      {
        signal: AbortSignal.timeout(7000),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/atom+xml, application/xml, text/xml",
        },
      },
    );
    if (opdsRes.ok) {
      const xml = await opdsRes.text();
      const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
      for (const entry of entries) {
        const idMatch = entry.match(/\/ebooks\/(\d+)\.opds/);
        if (!idMatch) continue;
        const id = idMatch[1];
        if (seen.has(id)) continue;
        const thumbMatch = entry.match(/image\/thumbnail"[^>]*href="([^"]+)"/i);
        if (thumbMatch && /amarok\.png/i.test(thumbMatch[1])) continue;

        const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/);
        const authorMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);
        const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "Untitled";
        const authorRaw = authorMatch ? decodeEntities(authorMatch[1]).trim() : "";
        const author =
          !authorRaw || /^\d+\s+downloads?$/i.test(authorRaw) ? "Unknown Author" : authorRaw;

        seen.add(id);
        results.push({
          id: `pg:${id}`,
          title,
          author,
          source: "gutenberg",
          sourceLabel: "Project Gutenberg",
          format: "txt",
          textUrl: `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`,
          qualityBadge: `PG #${id} UTF-8`,
          notes: "Direct plain-text edition with automatic header/footer stripping.",
        });
        if (results.length >= 8) break;
      }
    }
  } catch {
    // Fallback below
  }

  if (results.length < 3) {
    try {
      const olRes = await fetch(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&fields=title,author_name,first_publish_year,id_project_gutenberg&limit=15`,
        {
          signal: AbortSignal.timeout(6000),
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        },
      );
      if (olRes.ok) {
        const data = (await olRes.json()) as { docs?: any[] };
        for (const doc of data.docs || []) {
          const pgIds = Array.isArray(doc?.id_project_gutenberg) ? doc.id_project_gutenberg : [];
          const firstId = pgIds.find((v: unknown) => typeof v === "string" && /^\d+$/.test(v));
          if (!firstId || seen.has(firstId)) continue;
          seen.add(firstId);
          results.push({
            id: `pg:${firstId}`,
            title: String(doc.title || "Untitled").trim(),
            author: Array.isArray(doc.author_name) && doc.author_name[0]
              ? String(doc.author_name[0]).trim()
              : "Unknown Author",
            year: doc.first_publish_year ? String(doc.first_publish_year) : undefined,
            source: "gutenberg",
            sourceLabel: "Project Gutenberg",
            format: "txt",
            textUrl: `https://www.gutenberg.org/ebooks/${firstId}.txt.utf-8`,
            qualityBadge: `PG #${firstId} UTF-8`,
            notes: "Matched via Open Library catalog.",
          });
          if (results.length >= 8) break;
        }
      }
    } catch {
      // Ignore fallback errors
    }
  }

  return results;
}

async function searchInternetArchive(query: string): Promise<DiscoveredBookSource[]> {
  try {
    const safeQ = query.replace(/["\\]/g, " ").trim();
    const iaQuery = `(${safeQ}) AND mediatype:texts AND language:(eng OR English) AND NOT access-restricted-item:true`;
    const params = new URLSearchParams({
      q: iaQuery,
      "fl[]": "identifier,title,creator,year,downloads",
      "sort[]": "downloads desc",
      rows: "8",
      page: "1",
      output: "json",
    });
    const res = await fetch(`https://archive.org/advancedsearch.php?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { response?: { docs?: any[] } };
    const docs = Array.isArray(data?.response?.docs) ? data.response!.docs : [];

    // Resolve actual downloadable .epub or _djvu.txt filename for top 4 candidates
    const topDocs = docs.slice(0, 4);
    const resolved = await Promise.all(
      topDocs.map(async (doc): Promise<DiscoveredBookSource | null> => {
        const identifier = String(doc?.identifier || "").trim();
        if (!identifier || !/^[a-zA-Z0-9._-]+$/.test(identifier)) return null;
        try {
          const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}/files`, {
            signal: AbortSignal.timeout(5000),
            headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          });
          if (!metaRes.ok) return null;
          const metaJson = (await metaRes.json()) as { result?: Array<{ name?: string; format?: string }> };
          const files = Array.isArray(metaJson?.result) ? metaJson.result : [];
          const epubFile = files.find(
            (f) => typeof f.name === "string" && /\.epub$/i.test(f.name) && !f.name.includes("_encrypted"),
          );
          const txtFile = files.find(
            (f) => typeof f.name === "string" && /_djvu\.txt$/i.test(f.name),
          );
          const chosen = epubFile || txtFile;
          if (!chosen?.name) return null;

          const isEpub = /\.epub$/i.test(chosen.name);
          const creator = Array.isArray(doc.creator)
            ? String(doc.creator[0] || "Unknown Author")
            : String(doc.creator || "Unknown Author");
          return {
            id: `ia:${identifier}`,
            title: String(doc.title || identifier).trim().slice(0, 160),
            author: creator.trim().slice(0, 120),
            year: doc.year ? String(doc.year).slice(0, 10) : undefined,
            source: "internet_archive",
            sourceLabel: "Internet Archive",
            format: isEpub ? "epub" : "txt",
            textUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(chosen.name)}`,
            qualityBadge: isEpub ? "Archive EPUB" : "OCR Text (Auto-Scrubbed)",
            notes: isEpub
              ? "Open-access Archive.org EPUB scan."
              : "OCR text from Archive.org; deep OCR & running-header scrubber recommended.",
          };
        } catch {
          return null;
        }
      }),
    );

    return resolved.filter((r): r is DiscoveredBookSource => Boolean(r));
  } catch {
    return [];
  }
}

async function searchWikisource(query: string): Promise<DiscoveredBookSource[]> {
  try {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query,
      srnamespace: "0",
      srlimit: "6",
      format: "json",
    });
    const res = await fetch(`https://en.wikisource.org/w/api.php?${params.toString()}`, {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ pageid: number; title: string; snippet?: string }> };
    };
    const hits = Array.isArray(data?.query?.search) ? data.query!.search : [];
    const filtered = hits.filter(
      (h) =>
        h.title &&
        !h.title.includes("/") && // Prefer top-level work pages rather than single sub-chapter fragments
        !/^(Author|Portal|Index|Page):/i.test(h.title),
    );
    const picked = (filtered.length > 0 ? filtered : hits).slice(0, 4);

    return picked.map((h) => ({
      id: `ws:${h.pageid}`,
      title: h.title,
      author: "Wikisource Public Domain",
      source: "wikisource" as const,
      sourceLabel: "Wikisource",
      format: "wikisource" as const,
      textUrl: `wikisource:${encodeURIComponent(h.title)}`,
      qualityBadge: "Wikisource Full Text",
      notes: h.snippet
        ? stripTags(h.snippet).slice(0, 110)
        : "Community-proofread public-domain text (auto-assembles sub-chapters).",
    }));
  } catch {
    return [];
  }
}

async function searchPublicDomainViaGeminiWebSearch(
  gAI: GoogleGenAI,
  query: string,
): Promise<DiscoveredBookSource[]> {
  try {
    const resp = await withApiCostContext(
      {
        module: "Source Discovery",
        purpose: "Find Public Domain Book URLs",
        callType: "search-grounded",
      },
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Find legitimate free public-domain full-text English editions (plain text, HTML, or EPUB) for "${query}" on reputable archives such as Standard Ebooks, Project Gutenberg, MIT Internet Classics Archive (classics.mit.edu), Perseus Digital Library, Sacred-Texts, Wikisource, or Archive.org. Briefly list the best full-text URLs and note the translator or edition quality.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        }),
    );

    const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const results: DiscoveredBookSource[] = [];
    const seenUrls = new Set<string>();

    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      const title = chunk?.web?.title;
      if (!uri || !/^https?:\/\//i.test(uri) || seenUrls.has(uri)) continue;
      // Only include clean readable archive/text pages (avoid paywalls or login walls)
      if (/amazon\.|goodreads\.|barnesandnoble\.|audible\.|spotify\.|youtube\./i.test(uri)) {
        continue;
      }
      seenUrls.add(uri);
      const isEpub = /\.epub(?:$|\?)/i.test(uri);
      const isTxt = /\.txt(?:\.utf-8)?(?:$|\?)/i.test(uri);
      results.push({
        id: `web:${crypto.createHash("sha256").update(uri).digest("hex").slice(0, 16)}`,
        title: (title || query).trim().slice(0, 140),
        author: new URL(uri).hostname.replace(/^www\./, ""),
        source: "web_search",
        sourceLabel: "Web Discovery",
        format: isEpub ? "epub" : isTxt ? "txt" : "html",
        textUrl: uri,
        qualityBadge: "Grounded Web Result",
        notes: "Discovered via Google Search grounding.",
      });
      if (results.length >= 4) break;
    }

    return results;
  } catch (err: any) {
    if (isImportQuotaHaltError(err) || isCreditOrQuotaError(err)) {
      const evt = isImportQuotaHaltError(err)
        ? err.event
        : tripImportQuotaHalt({ provider: "Gemini", err });
      throw new ImportQuotaHaltError(evt);
    }
    return [];
  }
}

export async function searchMultiArchiveSources(params: {
  query: string;
  includeWebSearch?: boolean;
  gAI?: GoogleGenAI | null;
}): Promise<{
  results: DiscoveredBookSource[];
  archiveCounts: Record<DiscoverySourceArchive, number>;
}> {
  const q = params.query.trim();
  if (!q) {
    return {
      results: [],
      archiveCounts: {
        standard_ebooks: 0,
        gutenberg: 0,
        internet_archive: 0,
        wikisource: 0,
        web_search: 0,
      },
    };
  }

  const [standard, gutenberg, archive, wikisource] = await Promise.all([
    searchStandardEbooks(q),
    searchProjectGutenberg(q),
    searchInternetArchive(q),
    searchWikisource(q),
  ]);

  let web: DiscoveredBookSource[] = [];
  const shouldRunWeb =
    Boolean(params.gAI) &&
    (params.includeWebSearch === true || standard.length + gutenberg.length < 2);
  if (shouldRunWeb && params.gAI) {
    web = await searchPublicDomainViaGeminiWebSearch(params.gAI, q);
  }

  // Strictly follow shared import/reimport harness priority (PUBLIC_DOMAIN_SOURCE_PRIORITY):
  // Standard Ebooks EPUB FIRST (semantic chapter spine) -> Project Gutenberg (.txt) -> Wikisource -> Internet Archive -> Web
  const byArchive: Record<DiscoverySourceArchive, DiscoveredBookSource[]> = {
    standard_ebooks: standard,
    gutenberg,
    wikisource,
    internet_archive: archive,
    web_search: web,
  };
  const combined = PUBLIC_DOMAIN_SOURCE_PRIORITY.flatMap((source) => byArchive[source] || []);

  return {
    results: combined,
    archiveCounts: {
      standard_ebooks: standard.length,
      gutenberg: gutenberg.length,
      internet_archive: archive.length,
      wikisource: wikisource.length,
      web_search: web.length,
    },
  };
}

// ============================================================================
// Wikisource Full-Work Fetcher (Handles both Single-Page & Multi-Subpage Works)
// ============================================================================

export async function fetchWikisourceFullText(encodedTitleOrUrl: string): Promise<{
  title: string;
  text: string;
  sourceUrl: string;
}> {
  let pageTitle = encodedTitleOrUrl.replace(/^wikisource:/i, "").trim();
  if (/^https?:\/\/en\.wikisource\.org\/wiki\//i.test(pageTitle)) {
    pageTitle = pageTitle.replace(/^https?:\/\/en\.wikisource\.org\/wiki\//i, "");
  }
  try {
    pageTitle = decodeURIComponent(pageTitle).replace(/_/g, " ").trim();
  } catch {
    pageTitle = pageTitle.replace(/_/g, " ").trim();
  }
  if (!pageTitle || pageTitle.length > 220) {
    throw new Error("Invalid Wikisource page title.");
  }

  const fetchExtract = async (title: string): Promise<string> => {
    const params = new URLSearchParams({
      action: "query",
      prop: "extracts",
      explaintext: "1",
      redirects: "1",
      titles: title,
      format: "json",
    });
    const res = await fetch(`https://en.wikisource.org/w/api.php?${params.toString()}`, {
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!res.ok) return "";
    const json = (await res.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
    const pages = Object.values(json?.query?.pages || {});
    return String(pages[0]?.extract || "").trim();
  };

  let mainText = await fetchExtract(pageTitle);

  // If the main page is mostly a Table of Contents (< 5,000 chars), look up subpages (e.g., "Title/Chapter 1")
  if (mainText.length < 5000) {
    const subParams = new URLSearchParams({
      action: "query",
      list: "allpages",
      apprefix: `${pageTitle}/`,
      apnamespace: "0",
      aplimit: "40",
      format: "json",
    });
    const subRes = await fetch(`https://en.wikisource.org/w/api.php?${subParams.toString()}`, {
      signal: AbortSignal.timeout(10_000),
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
        .slice(0, 35);

      if (subPages.length >= 2) {
        const chapterTexts: string[] = [];
        for (const subTitle of subPages) {
          const chText = await fetchExtract(subTitle);
          if (chText.length >= 120) {
            const shortHeading = subTitle.slice(pageTitle.length + 1).trim();
            chapterTexts.push(`CHAPTER ${chapterTexts.length + 1}: ${shortHeading}\n\n${chText}`);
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
    sourceUrl: `https://en.wikisource.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, "_"))}`,
  };
}

// ============================================================================
// 2. Deep Source Cleaner (OCR Scrubbing + Front/Back Matter Auto-Trimming)
// ============================================================================

const FRONT_MATTER_HEADING_RE =
  /^\s*(?:CONTENTS|TABLE OF CONTENTS|PREFACE|INTRODUCTION|FOREWORD|TRANSLATOR'?S?\s+(?:NOTE|PREFACE|INTRODUCTION)|EDITOR'?S?\s+(?:NOTE|PREFACE)|TRANSCRIBER'?S?\s+NOTE|DEDICATION|BIOGRAPHICAL\s+NOTE|MEMOIR\s+OF|LIST\s+OF\s+ILLUSTRATIONS)\b/i;

const BODY_START_HEADING_RE =
  /^\s*(?:CHAPTER\s+(?:I|1|ONE|FIRST)\b|BOOK\s+(?:I|1|ONE|FIRST)\b|PART\s+(?:I|1|ONE|FIRST)\b|ACT\s+(?:I|1|ONE|FIRST)\b|CANTO\s+(?:I|1|ONE|FIRST)\b|STAVE\s+(?:I|1|ONE|FIRST)\b|LETTER\s+(?:I|1|ONE|FIRST)\b|PROLOGUE\b)/i;

const BACK_MATTER_HEADING_RE =
  /^\s*(?:END\s+OF\s+(?:THE\s+)?(?:PROJECT\s+GUTENBERG|BOOK|NOVEL|TEXT)|THE\s+END\s*\.?$|TRANSCRIBER'?S?\s+NOTES?\b|EXPLANATORY\s+NOTES\b|FOOTNOTES\b|GLOSSARY\b|INDEX\b|APPENDIX\b|PUBLISHER'?S?\s+(?:CATALOGUE|ADVERTISEMENTS|LIST)\b|ALSO\s+BY\s+THE\s+SAME\s+AUTHOR\b|COLOPHON\b)/i;

export function deepCleanBookSource(
  rawInput: string,
  options: SourceCleaningOptions,
): { cleanedText: string; report: SourceCleaningReport } {
  const originalCharCount = rawInput.length;
  let text = rawInput.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Always strip Project Gutenberg START / END wrapper first
  const pgStart = text.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  let frontMatterCharsTrimmed = 0;
  let backMatterCharsTrimmed = 0;

  if (pgStart && pgStart.index !== undefined) {
    const cut = pgStart.index + pgStart[0].length;
    frontMatterCharsTrimmed += cut;
    text = text.slice(cut);
  }
  const pgEnd = text.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (pgEnd && pgEnd.index !== undefined) {
    backMatterCharsTrimmed += text.length - pgEnd.index;
    text = text.slice(0, pgEnd.index);
  }

  let ocrFixesApplied = 0;
  let illustrationTagsRemoved = 0;
  let runningHeadersRemoved = 0;

  if (options.scrubOcrArtifacts) {
    // 1. Remove single- or multi-line [Illustration: ...], [Pg 123], [Footnote ...], ASCII tables
    const tagMatches = text.match(/\[(?:Illustration|Frontispiece|Plate|Pg\.?|Page|Footnote|Transcriber'?s?\s+Note)[\s\S]{0,360}?\]/gi);
    if (tagMatches) illustrationTagsRemoved += tagMatches.length;
    text = text.replace(
      /\[(?:Illustration|Frontispiece|Plate|Pg\.?|Page|Footnote|Transcriber'?s?\s+Note)[\s\S]{0,360}?\]/gi,
      "",
    );
    // Strip ASCII divider tables (+---+---+)
    text = text.replace(/^\s*\+(?:[-=]+\+)+\s*$/gm, "");
    // Strip indented editorial footnote blocks ("    [12] ...") and inline numeric footnote markers [12]
    text = text.replace(/^(?: {4,}|\t)\[\d{1,3}\][^\n]*(?:\n(?: {4,}|\t)[^\n]+)*/gm, "");
    text = text.replace(/(?<=\S)\[\d{1,3}\](?=[.,;:!?\s)"'’”]|$)/g, "");
    // Clean Gutenberg _italics_ underscores and _(stage)_ markers without corrupting snake_case
    text = text.replace(/_(\([^)\n]{1,90}\))_/g, "$1");
    text = text.replace(/(^|[\s([{"'“‘])_([^_\n]{1,240})_(?=[\s)\]}.,;:!?"'”’]|$)/gm, "$1$2");

    // 2. Normalize common OCR ligatures, hair spaces & control characters
    const ligatureBefore = text;
    text = text
      .replace(/\u200a/g, " ")
      .replace(/\uFB01/g, "fi")
      .replace(/\uFB02/g, "fl")
      .replace(/\uFB00/g, "ff")
      .replace(/\uFB03/g, "ffi")
      .replace(/\uFB04/g, "ffl")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    if (text !== ligatureBefore) ocrFixesApplied += 1;

    // 2b. Normalize 18th-century letterspaced headers & salutations ("C H A P.  I", "M r.", "S I R,")
    text = text
      .replace(/^\s*C\s+H\s+A\s+P\.?\s+/gm, "CHAP. ")
      .replace(/\bM\s+r\.\s+/g, "Mr. ")
      .replace(/\bM\s+r\s+s\.\s+/g, "Mrs. ")
      .replace(/\bS\s+I\s+R([.,;!?])/g, "SIR$1");

    // 3. Rejoin OCR hyphenated line wraps (e.g. "extraor-\ndinary" -> "extraordinary")
    const hyphenMatches = text.match(/([A-Za-z]{2,})-\n([a-z]{2,})/g);
    if (hyphenMatches) ocrFixesApplied += hyphenMatches.length;
    text = text.replace(/([A-Za-z]{2,})-\n([a-z]{2,})/g, "$1$2");

    // 4. Detect & remove isolated page numbers and repeated all-caps running headers
    const lines = text.split("\n");
    const shortHeaderCounts = new Map<string, number>();
    for (const line of lines) {
      const t = line.trim();
      if (t.length >= 4 && t.length <= 55 && /^[A-Z0-9\s.'’\-—–]+$/.test(t) && !BODY_START_HEADING_RE.test(t)) {
        shortHeaderCounts.set(t, (shortHeaderCounts.get(t) || 0) + 1);
      }
    }
    const repeatedHeaders = new Set(
      Array.from(shortHeaderCounts.entries())
        .filter(([, count]) => count >= 4)
        .map(([key]) => key),
    );

    const scrubbedLines: string[] = [];
    for (const line of lines) {
      const t = line.trim();
      // Isolated page numbers like "142", "- 42 -", "— 89 —", "Page 12", "[42]"
      if (
        /^(?:[-—–[\](]?\s*\d{1,4}\s*[-—–[\]).]?|Page\s+\d{1,4})$/i.test(t)
      ) {
        runningHeadersRemoved += 1;
        continue;
      }
      if (repeatedHeaders.has(t)) {
        runningHeadersRemoved += 1;
        continue;
      }
      scrubbedLines.push(line);
    }
    text = scrubbedLines.join("\n");
    ocrFixesApplied += runningHeadersRemoved;
  }

  let appliedStartMarker: string | null = null;
  let appliedEndMarker: string | null = null;

  // Custom user-supplied Start / End markers take highest priority
  if (options.startMarker && options.startMarker.trim().length >= 3) {
    const marker = options.startMarker.trim();
    const idx = text.toLowerCase().indexOf(marker.toLowerCase());
    if (idx > 0 && idx < text.length * 0.75) {
      frontMatterCharsTrimmed += idx;
      text = text.slice(idx);
      appliedStartMarker = marker;
    }
  } else if (options.stripFrontBackMatter && text.length > 6000) {
    // Auto-trim front matter (TOC, Prefaces, Introductions, Publisher blurbs) within first 22% of text
    const searchWindow = text.slice(0, Math.min(text.length, Math.max(12_000, Math.floor(text.length * 0.22))));
    const lines = searchWindow.split("\n");
    let sawFrontMatterNoise = false;
    let bodyStartCharOffset = -1;
    let runningOffset = 0;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (FRONT_MATTER_HEADING_RE.test(trimmed)) {
        sawFrontMatterNoise = true;
      }
      if (BODY_START_HEADING_RE.test(trimmed)) {
        // Verify this isn't a Table of Contents line: check that next 600 chars aren't packed with chapter headings
        const lookahead = searchWindow.slice(runningOffset + lines[i].length, runningOffset + lines[i].length + 700);
        const headingBurst = (lookahead.match(/^\s*(?:CHAPTER|BOOK|PART|ACT|CANTO|STAVE|LETTER)\s+/gim) || []).length;
        if (headingBurst <= 1 && runningOffset > 250) {
          bodyStartCharOffset = runningOffset;
          break;
        }
      } else if (sawFrontMatterNoise && /^I\.?$/.test(trimmed)) {
        // Standalone uppercase Roman numeral "I" surrounded by blank lines after a Table of Contents
        const prevBlank = i === 0 || !lines[i - 1].trim();
        const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
        if (prevBlank && nextBlank && runningOffset > 80) {
          const lookahead = searchWindow.slice(runningOffset + lines[i].length, runningOffset + lines[i].length + 500);
          const romanBurst = (lookahead.match(/^\s*(?:II|III|IV|V)\.?\s*$/gm) || []).length;
          if (romanBurst === 0) {
            bodyStartCharOffset = runningOffset;
            break;
          }
        }
      }
      runningOffset += lines[i].length + 1;
    }

    if (bodyStartCharOffset > 0 && (sawFrontMatterNoise || bodyStartCharOffset > 600)) {
      frontMatterCharsTrimmed += bodyStartCharOffset;
      text = text.slice(bodyStartCharOffset);
    }
  }

  if (options.endMarker && options.endMarker.trim().length >= 3) {
    const marker = options.endMarker.trim();
    const idx = text.toLowerCase().lastIndexOf(marker.toLowerCase());
    if (idx > text.length * 0.25) {
      const endCut = idx + marker.length;
      backMatterCharsTrimmed += text.length - endCut;
      text = text.slice(0, endCut);
      appliedEndMarker = marker;
    }
  } else if (options.stripFrontBackMatter && text.length > 8000) {
    // Auto-trim back matter (trailing indented CONTENTS, Indexes, Publisher catalogues, Glossaries, Transcriber notes) in last 18%
    const tailStart = Math.floor(text.length * 0.82);
    const tail = text.slice(tailStart);
    const tailLines = tail.split("\n");
    let tailOffset = 0;
    let cutOffsetInTail = -1;

    for (let i = 0; i < tailLines.length; i++) {
      const trimmed = tailLines[i].trim();
      if (BACK_MATTER_HEADING_RE.test(trimmed) || /^CONTENTS\s*$/i.test(trimmed)) {
        // Keep "THE END" only if nothing major follows; cut right before colophon/notes/glossary/index/trailing TOC
        cutOffsetInTail = tailOffset;
        break;
      }
      tailOffset += tailLines[i].length + 1;
    }

    if (cutOffsetInTail >= 0) {
      const cutIndex = tailStart + cutOffsetInTail;
      if (cutIndex > text.length * 0.65) {
        backMatterCharsTrimmed += text.length - cutIndex;
        text = text.slice(0, cutIndex);
      }
    }
  }

  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const openingSnippet = text.slice(0, 260).replace(/\s+/g, " ").trim();
  const closingSnippet = text.slice(Math.max(0, text.length - 260)).replace(/\s+/g, " ").trim();

  return {
    cleanedText: text,
    report: {
      originalCharCount,
      cleanedCharCount: text.length,
      frontMatterCharsTrimmed,
      backMatterCharsTrimmed,
      ocrFixesApplied,
      illustrationTagsRemoved,
      runningHeadersRemoved,
      openingSnippet,
      closingSnippet,
      appliedStartMarker,
      appliedEndMarker,
    },
  };
}

// ============================================================================
// 3. Grounded Adaptation Research (Wikipedia + Gemini Google Search Grounding)
// ============================================================================

async function fetchWikipediaBookSummary(
  title: string,
  author: string,
): Promise<{ extract: string; url: string | null }> {
  try {
    const searchQ = `${title} ${author} novel OR book OR play`;
    const searchParams = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: searchQ,
      srlimit: "3",
      format: "json",
    });
    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams.toString()}`, {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!searchRes.ok) return { extract: "", url: null };
    const searchJson = (await searchRes.json()) as {
      query?: { search?: Array<{ title: string }> };
    };
    const topTitle = searchJson?.query?.search?.[0]?.title;
    if (!topTitle) return { extract: "", url: null };

    const extractParams = new URLSearchParams({
      action: "query",
      prop: "extracts",
      explaintext: "1",
      exchars: "6500",
      redirects: "1",
      titles: topTitle,
      format: "json",
    });
    const extRes = await fetch(`https://en.wikipedia.org/w/api.php?${extractParams.toString()}`, {
      signal: AbortSignal.timeout(7000),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    if (!extRes.ok) return { extract: "", url: null };
    const extJson = (await extRes.json()) as {
      query?: { pages?: Record<string, { extract?: string; title?: string }> };
    };
    const page = Object.values(extJson?.query?.pages || {})[0];
    const resolvedTitle = page?.title || topTitle;
    return {
      extract: String(page?.extract || "").trim(),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(resolvedTitle.replace(/ /g, "_"))}`,
    };
  } catch {
    return { extract: "", url: null };
  }
}

function extractJsonBlock(rawText: string): any {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(candidate);
}

export async function researchAdaptationMaterial(params: {
  gAI: GoogleGenAI;
  title: string;
  author: string;
  year?: string;
  desiredChapters?: number;
  originalPageLength?: number | null;
  wikidataId?: string;
  wikipediaUrl?: string;
  openLibraryWorkId?: string;
}): Promise<AdaptationResearchResult> {
  const { gAI, title, author, year } = params;

  const [wiki, preLookup] = await Promise.all([
    fetchWikipediaBookSummary(title, author),
    params.originalPageLength != null
      ? Promise.resolve({ originalPageLength: normalizeOriginalPageLength(params.originalPageLength) })
      : lookupOriginalPageLengthWithGrounding({
          gAI: null,
          title,
          author,
          year,
          wikidataId: params.wikidataId,
          wikipediaUrl: params.wikipediaUrl,
          openLibraryWorkId: params.openLibraryWorkId,
          preferFreeFirst: true,
        }).catch(() => ({ originalPageLength: null })),
  ]);

  const preResolvedOriginalPages = normalizeOriginalPageLength(
    params.originalPageLength ?? preLookup.originalPageLength,
  );
  const explicitDesiredChapters =
    typeof params.desiredChapters === "number" &&
    Number.isFinite(params.desiredChapters) &&
    params.desiredChapters > 0
      ? Math.round(params.desiredChapters)
      : null;

  const initialLengthPlan = computeAdaptationLengthPlan(
    preResolvedOriginalPages,
    explicitDesiredChapters,
  );
  const targetChapters = initialLengthPlan.chapters;

  const lengthGuidanceLine = preResolvedOriginalPages
    ? `TARGET ADAPTATION SCALE: The original published book is ${preResolvedOriginalPages} print pages. This adaptation targets ~${initialLengthPlan.targetPages} adapted book pages (~${initialLengthPlan.targetWords.toLocaleString()} words — 50% of the original print length), structured across ${targetChapters} chapters (${initialLengthPlan.minScenesPerChapter}–${initialLengthPlan.maxScenesPerChapter} dramatic scenes per chapter).`
    : `TARGET ADAPTATION SCALE: Determine the original published print page count via Google Search and plan a rich ${targetChapters}-chapter adaptation (${initialLengthPlan.minScenesPerChapter}–${initialLengthPlan.maxScenesPerChapter} dramatic scenes per chapter) calibrated to ~50% of the original book's print length.`;

  const prompt = `Research the literary work "${title}" by ${author}${year ? ` (${year})` : ""} using Google Search and the Wikipedia reference below to build a comprehensive, richly detailed original planning brief for a Maximally Expanded, disclosed visual-novel Editorial Adaptation (${targetChapters} chapters, ${initialLengthPlan.minScenesPerChapter}–${initialLengthPlan.maxScenesPerChapter} dramatic scenes per chapter).

${lengthGuidanceLine}

CRITICAL COPYRIGHT RULE:
- NEVER quote copyrighted passages, catchphrases, or verbatim dialogue from any copyrighted edition. Summarize only high-level historical facts, settings, themes, character arcs, and original movement-by-movement dramatic beats so the visual-novel adaptation is transformative and newly written throughout.

Return ONLY a valid JSON object (no markdown commentary outside JSON) with these exact keys:
{
  "title": "canonical book title",
  "author": "canonical author name",
  "year": "4-digit original publication year",
  "culture": "one of: british, american, russian, french, german, spanish, irish, indian, classical, european",
  "recommendedChapters": ${targetChapters},
  "historicalSetting": "3-4 vivid sentences on era, geography, social milieu, architecture, and visual atmosphere",
  "themes": ["theme 1", "theme 2", "theme 3", "theme 4", "theme 5"],
  "keyCharacters": [{ "name": "Character Name", "role": "1-2 sentences covering age descriptor, temperament, relationships, and full dramatic arc" }],
  "chapterOutline": [{ "title": "numeral-free evocative movement title (no digits, no Chapter prefix, no Roman numerals, no standalone I)", "focus": "3-sentence original dramatic arc beat naming the primary setting, featured characters, escalating conflict, and emotional turn for this chapter" }],
  "goodreadsRating": 4.15,
  "goodreadsUrl": "https://www.goodreads.com/book/show/...",
  "originalPageLength": ${preResolvedOriginalPages ?? 328}
}

Provide ALL ${targetChapters} distinct, non-overlapping entries in "chapterOutline" spanning the complete narrative arc from opening premise through rising crises, midpoint reversal, climax, and denouement, plus 10 to 18 well-differentiated entries in "keyCharacters". Set "originalPageLength" to the verified integer print page count of the original published book (standard/first edition from Wikipedia/WorldCat/Goodreads), or null if unverifiable. If Goodreads rating or URL cannot be verified, set them to null or "".

${wiki.extract ? `Wikipedia Reference:\n${wiki.extract.slice(0, 7000)}` : ""}`;

  const resp = await withApiCostContext(
    {
      module: "Source Discovery",
      purpose: "Research Adaptation Plan",
      callType: "search-grounded",
    },
    () =>
      gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [{ googleSearch: {} }],
        },
      }),
  );

  let parsed: any = {};
  try {
    parsed = extractJsonBlock(resp.text || "{}");
  } catch {
    parsed = {};
  }

  const groundingSources: Array<{ title: string; url: string }> = [];
  const seenUrls = new Set<string>();
  if (wiki.url) {
    seenUrls.add(wiki.url);
    groundingSources.push({ title: `Wikipedia — ${title}`, url: wiki.url });
  }
  const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri;
    const label = ch?.web?.title;
    if (uri && /^https?:\/\//i.test(uri) && !seenUrls.has(uri)) {
      seenUrls.add(uri);
      groundingSources.push({
        title: String(label || new URL(uri).hostname).slice(0, 120),
        url: uri,
      });
    }
    if (groundingSources.length >= 6) break;
  }

  const finalTitle = String(parsed.title || title).trim();
  const finalAuthor = String(parsed.author || author).trim();
  const finalYear = String(parsed.year || year || "").trim();
  const validCultures = new Set([
    "british",
    "american",
    "russian",
    "french",
    "german",
    "spanish",
    "irish",
    "indian",
    "classical",
    "european",
  ]);
  const rawCulture = String(parsed.culture || "american").toLowerCase().trim();
  const culture = validCultures.has(rawCulture) ? rawCulture : "american";

  const keyCharacters = (Array.isArray(parsed.keyCharacters) ? parsed.keyCharacters : [])
    .filter((c: any) => c && typeof c.name === "string")
    .slice(0, 20)
    .map((c: any) => ({
      name: String(c.name).trim(),
      role: String(c.role || "").trim(),
    }));

  const chapterOutline = (Array.isArray(parsed.chapterOutline) ? parsed.chapterOutline : [])
    .filter((c: any) => c && typeof c.title === "string")
    .slice(0, ADAPTATION_BOUNDS.maxChapters)
    .map((c: any) => ({
      title: String(c.title).trim(),
      focus: String(c.focus || "").trim(),
    }));

  const themes = (Array.isArray(parsed.themes) ? parsed.themes : [])
    .filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0)
    .slice(0, 8);

  const historicalSetting = String(parsed.historicalSetting || "").trim();

  // Build a crisp structured synopsis brief ready to feed into Editorial Adaptation generation
  const briefSections: string[] = [];
  if (historicalSetting) briefSections.push(`Setting & Atmosphere: ${historicalSetting}`);
  if (themes.length > 0) briefSections.push(`Core Themes: ${themes.join(", ")}`);
  if (keyCharacters.length > 0) {
    briefSections.push(
      `Key Cast:\n${keyCharacters.map((c) => `- ${c.name}: ${c.role}`).join("\n")}`,
    );
  }
  if (chapterOutline.length > 0) {
    briefSections.push(
      `Chapter Arc:\n${chapterOutline.map((c, idx) => `${idx + 1}. ${c.title} — ${c.focus}`).join("\n")}`,
    );
  }

  const rawGr = Number(parsed.goodreadsRating);
  const goodreadsRating =
    Number.isFinite(rawGr) && rawGr > 0 && rawGr <= 5 ? Number(rawGr.toFixed(2)) : null;
  const rawGrUrl = typeof parsed.goodreadsUrl === "string" ? parsed.goodreadsUrl.trim() : "";
  const goodreadsUrl = /^https?:\/\/(?:www\.)?goodreads\.com\//i.test(rawGrUrl) ? rawGrUrl : "";
  const originalPageLength =
    preResolvedOriginalPages ?? normalizeOriginalPageLength(parsed.originalPageLength);

  const recommendedChapters =
    chapterOutline.length >= ADAPTATION_BOUNDS.minChapters
      ? chapterOutline.length
      : originalPageLength && !explicitDesiredChapters
        ? computeAdaptationLengthPlan(originalPageLength).chapters
        : targetChapters;
  const finalLengthPlan = computeAdaptationLengthPlan(originalPageLength, recommendedChapters);

  const slug = finalTitle
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const scores = lookupSuggestedCatalogScores({
    novelId: slug,
    title: finalTitle,
    author: finalAuthor,
  });

  return {
    title: finalTitle,
    author: finalAuthor,
    year: finalYear,
    culture,
    recommendedChapters,
    historicalSetting,
    themes,
    keyCharacters,
    chapterOutline,
    synopsisBrief: briefSections.join("\n\n").slice(0, ADAPTATION_BOUNDS.maxSynopsisChars),
    goodreadsRating,
    goodreadsUrl,
    originalPageLength,
    targetAdaptationPages: finalLengthPlan.targetPages,
    targetAdaptationWords: finalLengthPlan.targetWords,
    adaptationLengthPlan: finalLengthPlan,
    suggestedGreatestBooksScore: scores.suggestedGreatestBooksScore,
    suggestedGreatestAuthorScore: scores.suggestedGreatestAuthorScore,
    groundingSources,
    wikipediaUrl: wiki.url,
  };
}
