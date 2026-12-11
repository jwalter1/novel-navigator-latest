import zlib from "zlib";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { NovelMetadata } from "../src/types.ts";
import { withApiCostContext } from "./apiCostTracker.ts";

export const MIN_ORIGINAL_PAGE_LENGTH = 15;
export const MAX_ORIGINAL_PAGE_LENGTH = 10_000;
export const DEFAULT_GEMINI_BATCH_SIZE = 10;
export const MAX_GEMINI_BATCH_SIZE = 15;

const CATALOG_USER_AGENT =
  "NovelNavigatorCatalog/1.0 (https://novelnavigator.app; bibliographic-metadata)";

export type OriginalPageLengthSource =
  | "wikipedia_infobox"
  | "wikidata_p1104"
  | "wikipedia_search"
  | "open_library_editions"
  | "open_library_search"
  | "gemini_search_batch"
  | "gemini_search";

export function normalizeOriginalPageLength(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    return rounded >= MIN_ORIGINAL_PAGE_LENGTH && rounded <= MAX_ORIGINAL_PAGE_LENGTH
      ? rounded
      : null;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").trim();
    const match = cleaned.match(/\b(\d{2,5})\b/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (
        Number.isFinite(parsed) &&
        parsed >= MIN_ORIGINAL_PAGE_LENGTH &&
        parsed <= MAX_ORIGINAL_PAGE_LENGTH
      ) {
        return parsed;
      }
    }
  }
  return null;
}

const ADAPTATION_DESCRIPTION_PATTERN =
  /visual-novel adaptation|adapted visual-novel|editorial adaptation|transformative[\s\w-]{0,24}adaptation|original dramatized|visual-novel dramatization|original visual-novel/i;

const PUBLIC_DOMAIN_ARCHIVE_HOST_PATTERN =
  /gutenberg\.org|gutenberg\.pglaf\.org|standardebooks\.org|wikisource\.org|shakespeare\.mit\.edu|sacred-texts\.com|classics\.mit\.edu|perseus\.tufts\.edu/i;

export function isAdaptedBookMetadata(
  novel: Pick<NovelMetadata, "description" | "year" | "homepage">,
  firstLineText?: string,
): boolean {
  if (firstLineText && /Editorial Note:/i.test(firstLineText)) {
    return true;
  }
  const desc = String(novel.description || "");
  if (ADAPTATION_DESCRIPTION_PATTERN.test(desc)) {
    return true;
  }
  return false;
}

function shouldInspectUnabridgedForAdaptation(novel: NovelMetadata): boolean {
  if (isAdaptedBookMetadata(novel)) return false;
  const homepage = String(novel.homepage || "");
  if (PUBLIC_DOMAIN_ARCHIVE_HOST_PATTERN.test(homepage)) {
    return false;
  }
  const yearMatch = String(novel.year || "").match(/\b(1[89]\d{2}|20\d{2})\b/);
  const parsedYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : NaN;
  if (Number.isFinite(parsedYear) && parsedYear >= 1928) {
    return true;
  }
  return !homepage || /wikipedia\.org/i.test(homepage);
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
  const firstBracket = candidate.indexOf("[");
  const lastBracket = candidate.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    return JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
  }
  return JSON.parse(candidate);
}

function extractAuthorLastName(author: string): string {
  const cleaned = String(author || "")
    .replace(/\([^)]*\)/g, "")
    .split(/[,;&]|\band\b/i)[0]
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return (parts[parts.length - 1] || "")
    .toLowerCase()
    .replace(/[^a-z\u00c0-\u024f]/g, "");
}

function normalizeTokenSet(text: string): Set<string> {
  return new Set(
    String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !/^(the|and|for|of|in|on|at|to|by|with|from|an)$/.test(t)),
  );
}

function extractWikipediaTitleFromUrl(url?: string): string | null {
  if (!url) return null;
  const m = String(url).match(/https?:\/\/en\.wikipedia\.org\/wiki\/([^#?]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).replace(/_/g, " ").trim() || null;
  } catch {
    return m[1].replace(/_/g, " ").trim() || null;
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 12_000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": CATALOG_USER_AGENT,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parse the `| pages = ...` field from a Wikipedia article's lead section wikitext.
 * Handles citations, templates ({{nowrap}}, {{ubl}}, {{plainlist}}, {{isfdb title}}),
 * Roman-numeral frontmatter ("xii + 328"), comma-grouped counts ("1,168"), and avoids
 * mistaking 4-digit publication years inside parentheses for page counts.
 */
export function parseWikipediaInfoboxPages(
  wikitext: string,
): { originalPageLength: number; editionNote?: string } | null {
  if (!wikitext) return null;

  // Locate `| pages = ...` strictly on the pages line (never cross `\n` when value is empty!)
  // and only include continuation lines that do not begin a new parameter (`|`) or close (`}}`).
  const fieldMatch = wikitext.match(
    /^[ \t]*\|[ \t]*pages[ \t]*=[ \t]*([^\n]*(?:\n(?![ \t]*(?:\||\}{2}))[^\n]*)*)/im,
  );
  if (!fieldMatch) return null;

  let raw = fieldMatch[1] || "";

  // Defense-in-depth: never parse another infobox field if anything leaked
  if (/(?:^|\n)[ \t]*\|[ \t]*(?:isbn|oclc|lccn|dewey|congress|release_date|pub_date|publisher|followed_by|preceded_by)\b/i.test(raw)) {
    return null;
  }

  // Strip HTML comments and <ref> tags (both paired and self-closing)
  raw = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, " ")
    .replace(/<ref\b[^>]*\/>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ; ")
    .replace(/<[^>]+>/g, " ");

  // Strip citation / footnote templates that contain arbitrary numbers (years, IDs)
  for (let pass = 0; pass < 3; pass++) {
    raw = raw.replace(
      /\{\{\s*(?:cite|citation|efn|sfn|harvnb|isfdb|rp|r|cn|citation needed|page needed|mdash|ndash|abbr)[^}]*\}\}/gi,
      " ",
    );
  }

  // Unwrap simple formatting/list templates (converting `|` separators inside ubl/plainlist to `;`)
  raw = raw
    .replace(
      /\{\{\s*(?:nowrap|small|plainlist|unbulleted list|ubl|ublist|hlist|flatlist)\s*\|([^}]*)\}\}/gi,
      (_m, inner: string) => ` ${inner.replace(/\|/g, " ; ")} `,
    )
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/''+/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!raw || /^\s*\|/.test(raw) || /\b(?:isbn|oclc|lccn)\s*=/i.test(raw)) {
    return null;
  }

  const editionNote = raw.slice(0, 120);

  // Remove parenthetical years / edition years like "(1949)" or "(1954–1955)" or "(2003 ed.)"
  // and ISBN strings before extracting the page integer
  const sanitized = raw
    .replace(/ISBN[\s:-]*[\dX-]+/gi, " ")
    .replace(/\(\s*(?:c\.\s*)?(?:1[5-9]\d{2}|20\d{2})(?:\s*[-–—]\s*(?:1[5-9]\d{2}|20\d{2}))?[^)]*\)/gi, " ")
    .replace(/\b(?:1[89]\d{2}|20[0-2]\d)\s+(?:edition|hardcover|paperback|hardback|print|printing|UK|US|U\.S\.|U\.K\.)/gi, " ")
    // Strip explicit volume counts like "3 volumes" or "2 vols." so we don't match them
    .replace(/\b\d+\s+(?:volumes?|vols?\.?|parts?|books?)\b/gi, " ");

  // If multiple segments exist (separated by `;`) and one explicitly names a combined/single-volume total,
  // prefer that segment over individual volume counts (e.g. "361 (vol. 1) ; 420 (vol. 2) ; 755 (1 volume ed.)")
  const segments = sanitized.split(/\s*;\s*/).filter(Boolean);
  const combinedSegment = segments.find((s) =>
    /\b(?:total|combined|single[- ]volume|1[- ]volume|one[- ]volume|complete|omnibus)\b/i.test(s),
  );
  const orderedText = combinedSegment ? `${combinedSegment} ; ${sanitized}` : sanitized;

  // Look for comma-formatted or plain integers in order of appearance (first edition is listed first)
  const matches = Array.from(orderedText.matchAll(/(?<!\d)(\d{1,2},\d{3}|\d{2,4})(?!\d)/g));
  for (const m of matches) {
    const num = Number.parseInt(m[1].replace(/,/g, ""), 10);
    // Reject obvious publication years standing alone if preceded by "in " or "published "
    const prefix = orderedText.slice(Math.max(0, (m.index ?? 0) - 18), m.index ?? 0);
    if (/(?:in|from|since|copyright|published)\s+$/i.test(prefix) && num >= 1800 && num <= 2030) {
      continue;
    }
    const normalized = normalizeOriginalPageLength(num);
    if (normalized !== null) {
      return {
        originalPageLength: normalized,
        editionNote: editionNote ? `Wikipedia: ${editionNote}` : "Wikipedia infobox",
      };
    }
  }

  return null;
}

interface FreeLookupMatch {
  originalPageLength: number;
  editionNote?: string;
  source: OriginalPageLengthSource;
}

/**
 * Free Layer 1: Batch Wikidata `wbgetentities` (50 QIDs per request) -> extract `P1104`
 * and `enwiki` sitelink title, then batch English Wikipedia `prop=revisions` (50 titles per request)
 * to extract canonical `{{Infobox book}}` `| pages =` values.
 */
async function resolveFromWikidataAndWikipediaBatch(
  novels: NovelMetadata[],
): Promise<Map<string, FreeLookupMatch>> {
  const results = new Map<string, FreeLookupMatch>();
  const qidToNovels = new Map<string, NovelMetadata[]>();
  const novelToWikiTitle = new Map<string, string>();
  const novelToP1104 = new Map<string, number>();

  for (const novel of novels) {
    const qid = typeof novel.wikidataId === "string" ? novel.wikidataId.trim().toUpperCase() : "";
    if (/^Q\d+$/.test(qid)) {
      const list = qidToNovels.get(qid) || [];
      list.push(novel);
      qidToNovels.set(qid, list);
    }
    const directTitle =
      extractWikipediaTitleFromUrl(novel.wikipediaUrl) ||
      extractWikipediaTitleFromUrl(novel.homepage);
    if (directTitle) {
      novelToWikiTitle.set(novel.id, directTitle);
    }
  }

  // Batch fetch Wikidata entities (50 per request)
  const allQids = Array.from(qidToNovels.keys());
  for (let i = 0; i < allQids.length; i += 50) {
    const chunk = allQids.slice(i, i + 50);
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
      chunk.join("|"),
    )}&props=sitelinks|claims&sitefilter=enwiki&format=json`;
    const data = await fetchJsonWithTimeout(url, 15_000);
    const entities = data?.entities;
    if (!entities || typeof entities !== "object") continue;

    for (const qid of chunk) {
      const ent = entities[qid];
      if (!ent) continue;
      const matchingNovels = qidToNovels.get(qid) || [];
      const enTitle = ent?.sitelinks?.enwiki?.title;
      const p1104Raw = ent?.claims?.P1104?.[0]?.mainsnak?.datavalue?.value?.amount;
      const p1104Num =
        typeof p1104Raw === "string" || typeof p1104Raw === "number"
          ? normalizeOriginalPageLength(Number(String(p1104Raw).replace(/^\+/, "")))
          : null;

      for (const novel of matchingNovels) {
        if (enTitle && !novelToWikiTitle.has(novel.id)) {
          novelToWikiTitle.set(novel.id, String(enTitle));
        }
        if (p1104Num !== null) {
          novelToP1104.set(novel.id, p1104Num);
        }
      }
    }
  }

  // Batch fetch English Wikipedia lead sections (50 titles per request)
  const titleToNovelIds = new Map<string, string[]>();
  for (const [novelId, title] of novelToWikiTitle.entries()) {
    const list = titleToNovelIds.get(title) || [];
    list.push(novelId);
    titleToNovelIds.set(title, list);
  }

  const allTitles = Array.from(titleToNovelIds.keys());
  for (let i = 0; i < allTitles.length; i += 50) {
    const chunk = allTitles.slice(i, i + 50);
    const url = `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvsection=0&rvslots=main&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(
      chunk.join("|"),
    )}`;
    const data = await fetchJsonWithTimeout(url, 15_000);
    if (!data?.query) continue;

    // Map normalized/redirected titles back to our requested title keys
    const aliasMap = new Map<string, string[]>();
    for (const reqTitle of chunk) {
      aliasMap.set(reqTitle, [reqTitle]);
    }
    for (const norm of data.query.normalized || []) {
      const origins = aliasMap.get(norm.from) || [norm.from];
      const existing = aliasMap.get(norm.to) || [];
      aliasMap.set(norm.to, [...existing, ...origins]);
    }
    for (const redir of data.query.redirects || []) {
      const origins = aliasMap.get(redir.from) || [redir.from];
      const existing = aliasMap.get(redir.to) || [];
      aliasMap.set(redir.to, [...existing, ...origins]);
    }

    for (const page of data.query.pages || []) {
      if (page.missing) continue;
      const wikitext = page?.revisions?.[0]?.slots?.main?.content || "";
      const parsed = parseWikipediaInfoboxPages(wikitext);
      if (!parsed) continue;

      const resolvedKeys = aliasMap.get(page.title) || [page.title];
      for (const reqTitle of resolvedKeys) {
        const ids = titleToNovelIds.get(reqTitle) || [];
        for (const id of ids) {
          if (!results.has(id)) {
            results.set(id, {
              originalPageLength: parsed.originalPageLength,
              editionNote: parsed.editionNote,
              source: "wikipedia_infobox",
            });
          }
        }
      }
    }
  }

  // Fallback to Wikidata P1104 for any book that had P1104 but no Wikipedia infobox pages
  for (const [novelId, pages] of novelToP1104.entries()) {
    if (!results.has(novelId)) {
      results.set(novelId, {
        originalPageLength: pages,
        editionNote: "Wikidata P1104",
        source: "wikidata_p1104",
      });
    }
  }

  return results;
}

/**
 * Free Layer 2: Search English Wikipedia for books still unresolved (e.g. missing wikidataId),
 * verify the article is a book/literary work mentioning the author, and parse `| pages =`.
 */
async function resolveSingleFromWikipediaSearch(
  novel: Pick<NovelMetadata, "title" | "author" | "year">,
): Promise<FreeLookupMatch | null> {
  const authorLast = extractAuthorLastName(novel.author);
  const shortTitle = novel.title.split(":")[0].trim() || novel.title;
  const query = authorLast ? `"${shortTitle}" ${authorLast}` : `"${shortTitle}" book`;
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query,
  )}&srlimit=3&format=json&formatversion=2`;
  const searchData = await fetchJsonWithTimeout(searchUrl, 10_000);
  const hits: Array<{ title: string }> = searchData?.query?.search || [];
  if (hits.length === 0) return null;

  const titles = hits.map((h) => h.title).slice(0, 3);
  const pageUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvsection=0&rvslots=main&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(
    titles.join("|"),
  )}`;
  const pageData = await fetchJsonWithTimeout(pageUrl, 10_000);
  const pages = pageData?.query?.pages || [];

  const titleTokens = normalizeTokenSet(shortTitle);

  for (const page of pages) {
    if (page.missing) continue;
    const wikitext: string = page?.revisions?.[0]?.slots?.main?.content || "";
    if (!/\{\{\s*Infobox\s+(?:book|novella|short story|graphic novel|comic|play|literature)/i.test(wikitext)) {
      continue;
    }
    const lowerText = wikitext.toLowerCase();
    if (authorLast && authorLast.length >= 3 && !lowerText.includes(authorLast)) {
      continue;
    }
    const pageTitleTokens = normalizeTokenSet(page.title || "");
    let overlap = 0;
    for (const tok of titleTokens) {
      if (pageTitleTokens.has(tok) || lowerText.includes(tok)) overlap++;
    }
    if (titleTokens.size > 0 && overlap / titleTokens.size < 0.5) {
      continue;
    }

    const parsed = parseWikipediaInfoboxPages(wikitext);
    if (parsed) {
      return {
        originalPageLength: parsed.originalPageLength,
        editionNote: parsed.editionNote || `Wikipedia: ${page.title}`,
        source: "wikipedia_search",
      };
    }
  }

  return null;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Free Layer 3: Open Library Editions API (using existing `openLibraryWorkId`) +
 * Open Library Search API `number_of_pages_median` fallback.
 */
async function resolveSingleFromOpenLibrary(
  novel: Pick<NovelMetadata, "title" | "author" | "year" | "openLibraryWorkId">,
): Promise<FreeLookupMatch | null> {
  const workId =
    typeof novel.openLibraryWorkId === "string" ? novel.openLibraryWorkId.trim().toUpperCase() : "";

  if (/^OL\d+W$/.test(workId)) {
    const edUrl = `https://openlibrary.org/works/${workId}/editions.json?limit=50`;
    const edData = await fetchJsonWithTimeout(edUrl, 12_000);
    const entries: any[] = Array.isArray(edData?.entries) ? edData.entries : [];

    const englishPages: number[] = [];
    const allPages: number[] = [];

    for (const ed of entries) {
      const format = String(ed?.physical_format || "").toLowerCase();
      if (/audio|cd|cassette|mp3|abridged|large print|braille/i.test(format)) {
        continue;
      }
      const p = normalizeOriginalPageLength(ed?.number_of_pages);
      if (p === null) continue;
      allPages.push(p);
      const langs: any[] = Array.isArray(ed?.languages) ? ed.languages : [];
      const isEng =
        langs.length === 0 ||
        langs.some((l) => /\/eng$/i.test(String(l?.key || "")));
      if (isEng) {
        englishPages.push(p);
      }
    }

    const chosenPool = englishPages.length >= 2 ? englishPages : allPages;
    const median = computeMedian(chosenPool);
    if (median !== null) {
      return {
        originalPageLength: median,
        editionNote: `Open Library median (${chosenPool.length} editions)`,
        source: "open_library_editions",
      };
    }
  }

  // Fallback: Open Library search API `number_of_pages_median` (strip subtitle for better recall)
  const shortTitle = novel.title.split(":")[0].trim() || novel.title;
  const authorQuery = String(novel.author || "").split(/[;&]|\band\b/i)[0].trim();
  const searchUrl = `https://openlibrary.org/search.json?title=${encodeURIComponent(
    shortTitle,
  )}&author=${encodeURIComponent(
    authorQuery,
  )}&fields=key,title,author_name,number_of_pages_median&limit=5`;
  const searchData = await fetchJsonWithTimeout(searchUrl, 12_000);
  const docs: any[] = Array.isArray(searchData?.docs) ? searchData.docs : [];
  const authorLast = extractAuthorLastName(novel.author);
  const titleTokens = normalizeTokenSet(shortTitle);

  for (const doc of docs) {
    const median = normalizeOriginalPageLength(doc?.number_of_pages_median);
    if (median === null) continue;
    const docAuthors = Array.isArray(doc?.author_name)
      ? doc.author_name.join(" ").toLowerCase()
      : "";
    if (authorLast && authorLast.length >= 3 && !docAuthors.includes(authorLast)) {
      continue;
    }
    const docTokens = normalizeTokenSet(doc?.title || "");
    let overlap = 0;
    for (const tok of titleTokens) {
      if (docTokens.has(tok)) overlap++;
    }
    if (titleTokens.size > 0 && overlap / titleTokens.size < 0.5) {
      continue;
    }
    return {
      originalPageLength: median,
      editionNote: "Open Library search median",
      source: "open_library_search",
    };
  }

  return null;
}

export interface OriginalPageLengthLookupResult {
  originalPageLength: number | null;
  editionNote?: string;
  groundingUrls: string[];
  source?: OriginalPageLengthSource;
  error?: string;
  fatalBillingOrAuthError?: boolean;
}

/**
 * Single-book Google Search–grounded lookup (tries free Wikipedia/Open Library first
 * when `preferFreeFirst` is enabled, then falls back to Gemini Google Search grounding).
 */
export async function lookupOriginalPageLengthWithGrounding(params: {
  gAI: GoogleGenAI | null;
  title: string;
  author: string;
  year?: string;
  wikidataId?: string;
  wikipediaUrl?: string;
  openLibraryWorkId?: string;
  preferFreeFirst?: boolean;
}): Promise<OriginalPageLengthLookupResult> {
  const {
    gAI,
    title,
    author,
    year,
    wikidataId,
    wikipediaUrl,
    openLibraryWorkId,
    preferFreeFirst = true,
  } = params;

  if (preferFreeFirst) {
    const syntheticNovel = {
      id: "__single__",
      title,
      author,
      year: year || "",
      description: "",
      wikidataId,
      wikipediaUrl,
      openLibraryWorkId,
    } as NovelMetadata;

    if (wikidataId || wikipediaUrl) {
      const wdMap = await resolveFromWikidataAndWikipediaBatch([syntheticNovel]);
      const wdHit = wdMap.get("__single__");
      if (wdHit) {
        return {
          originalPageLength: wdHit.originalPageLength,
          editionNote: wdHit.editionNote,
          source: wdHit.source,
          groundingUrls: [],
        };
      }
    }

    const wpSearchHit = await resolveSingleFromWikipediaSearch(syntheticNovel);
    if (wpSearchHit) {
      return {
        originalPageLength: wpSearchHit.originalPageLength,
        editionNote: wpSearchHit.editionNote,
        source: wpSearchHit.source,
        groundingUrls: [],
      };
    }

    const olHit = await resolveSingleFromOpenLibrary(syntheticNovel);
    if (olHit) {
      return {
        originalPageLength: olHit.originalPageLength,
        editionNote: olHit.editionNote,
        source: olHit.source,
        groundingUrls: [],
      };
    }
  }

  if (!gAI) {
    return {
      originalPageLength: null,
      groundingUrls: [],
      error: "Gemini API client unavailable.",
    };
  }

  const prompt = `Using Google Search, find the standard published print page count (original page length) of the book "${title}" by ${author}${year ? ` (${year})` : ""}.

Guidelines:
- Prefer the canonical first-edition print page count (e.g., Wikipedia infobox "Pages", WorldCat, or standard widely cited paperback/hardcover edition on Goodreads/publisher records).
- For multi-volume novels published as one work (e.g. "The Lord of the Rings"), give the standard combined single-volume or total original print page count.
- For short-story or essay collections (e.g. "Ficciones"), give the standard published collection print page count.
- Return a single integer in "originalPageLength" (no ranges, no commas). If truly unverifiable, return null.

Return ONLY a valid JSON object (no commentary outside JSON):
{
  "originalPageLength": 328,
  "editionNote": "First edition (1949) / standard paperback"
}`;

  const maxAttempts = 3;
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await withApiCostContext(
        {
          module: "Original Page Lookup",
          purpose: "Verify Single Book Print Page Count",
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

      const groundingUrls: string[] = [];
      const seen = new Set<string>();
      const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const ch of chunks) {
        const uri = ch?.web?.uri;
        if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
          seen.add(uri);
          groundingUrls.push(uri);
        }
        if (groundingUrls.length >= 4) break;
      }

      let parsed: any = {};
      try {
        parsed = extractJsonBlock(resp.text || "{}");
      } catch {
        const fallbackNum = normalizeOriginalPageLength(resp.text || "");
        return {
          originalPageLength: fallbackNum,
          source: fallbackNum !== null ? "gemini_search" : undefined,
          groundingUrls,
        };
      }

      const originalPageLength = normalizeOriginalPageLength(parsed?.originalPageLength);
      const editionNote =
        typeof parsed?.editionNote === "string" && parsed.editionNote.trim()
          ? parsed.editionNote.trim().slice(0, 140)
          : undefined;

      return {
        originalPageLength,
        editionNote,
        source: originalPageLength !== null ? "gemini_search" : undefined,
        groundingUrls,
      };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || "");
      const isFatalBillingOrAuth =
        /\b402\b|prepayment credits are depleted|API_KEY_INVALID|PERMISSION_DENIED|billing/i.test(
          msg,
        );
      if (isFatalBillingOrAuth) {
        console.warn(
          `[OriginalPageLength] Grounded lookup halted (billing/auth) for "${title}" by ${author}:`,
          msg,
        );
        return {
          originalPageLength: null,
          groundingUrls: [],
          error: msg,
          fatalBillingOrAuthError: true,
        };
      }
      const retryable = /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
        msg,
      );
      if (!retryable || attempt === maxAttempts) {
        break;
      }
      const backoffMs = 1200 * attempt + Math.floor(Math.random() * 500);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }

  const errMsg = String((lastErr as any)?.message || lastErr || "Unknown error");
  console.warn(
    `[OriginalPageLength] Grounded lookup failed for "${title}" by ${author}:`,
    errMsg,
  );
  return { originalPageLength: null, groundingUrls: [], error: errMsg };
}

/**
 * Batched Google Search–grounded Gemini lookup for up to ~10-15 books in ONE call.
 */
export async function lookupOriginalPageLengthsBatchWithGrounding(params: {
  gAI: GoogleGenAI;
  books: Array<{ novelId: string; title: string; author: string; year?: string }>;
}): Promise<{
  resolved: Map<string, { originalPageLength: number; editionNote?: string }>;
  error?: string;
  fatalBillingOrAuthError?: boolean;
}> {
  const { gAI, books } = params;
  const resolved = new Map<string, { originalPageLength: number; editionNote?: string }>();
  if (books.length === 0) return { resolved };

  const bookListText = books
    .map(
      (b, idx) =>
        `${idx + 1}. id="${b.novelId}" | title="${b.title}" | author="${b.author}"${b.year ? ` | year="${b.year}"` : ""}`,
    )
    .join("\n");

  const prompt = `Using Google Search, find the canonical published print page count (original page length) for EACH of the following ${books.length} books:

${bookListText}

Guidelines:
- Verify each book via Google Search (Wikipedia infobox "Pages", WorldCat, Goodreads, or publisher first-edition records).
- Prefer the canonical first-edition print page count (or standard widely cited paperback/hardcover edition).
- For multi-volume novels published as one work, return the combined single-volume or total original print page count.
- For short-story or essay collections, return the standard published collection print page count.
- Return a single integer in "originalPageLength" (no ranges, no commas). If a book is truly unverifiable, set "originalPageLength" to null.
- Include an entry for EVERY book id listed above.

Return ONLY valid JSON (no commentary outside JSON):
{
  "results": [
    { "novelId": "example-id", "originalPageLength": 328, "editionNote": "First edition (1949)" }
  ]
}`;

  const maxAttempts = 3;
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await withApiCostContext(
        {
          module: "Original Page Lookup",
          purpose: "Lookup Original Print Page Counts (Batch)",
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

      const parsed = extractJsonBlock(resp.text || "{}");
      const rows: any[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.results)
          ? parsed.results
          : [];

      const validIds = new Set(books.map((b) => b.novelId));
      for (const row of rows) {
        const id = typeof row?.novelId === "string" ? row.novelId.trim() : "";
        if (!id || !validIds.has(id)) continue;
        const pageLen = normalizeOriginalPageLength(row?.originalPageLength);
        if (pageLen === null) continue;
        const editionNote =
          typeof row?.editionNote === "string" && row.editionNote.trim()
            ? row.editionNote.trim().slice(0, 140)
            : undefined;
        resolved.set(id, { originalPageLength: pageLen, editionNote });
      }

      return { resolved };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || "");
      const isFatalBillingOrAuth =
        /\b402\b|prepayment credits are depleted|API_KEY_INVALID|PERMISSION_DENIED|billing/i.test(
          msg,
        );
      if (isFatalBillingOrAuth) {
        console.warn("[OriginalPageLength] Batched grounded lookup halted (billing/auth):", msg);
        return { resolved, error: msg, fatalBillingOrAuthError: true };
      }
      const retryable = /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
        msg,
      );
      if (!retryable || attempt === maxAttempts) {
        break;
      }
      const backoffMs = 1200 * attempt + Math.floor(Math.random() * 500);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }

  const errMsg = String((lastErr as any)?.message || lastErr || "Unknown batch lookup error");
  console.warn("[OriginalPageLength] Batched grounded lookup failed:", errMsg);
  return { resolved, error: errMsg };
}

async function readFirstLineFromS3Unabridged(
  s3Client: S3Client,
  bucket: string,
  novelId: string,
): Promise<string> {
  const keys = [
    `novel-data/${novelId}/unabridged.json.gz`,
    `novels/${novelId}/unabridged.json.gz`,
  ];
  for (const Key of keys) {
    try {
      const obj = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key }));
      if (!obj.Body) continue;
      const bytes = await obj.Body.transformToByteArray();
      const rawBuf = Buffer.from(bytes);
      const isGzip = rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b;
      const jsonText = isGzip ? zlib.gunzipSync(rawBuf).toString("utf8") : rawBuf.toString("utf8");
      const parsed = JSON.parse(jsonText);
      const chapters = Array.isArray(parsed) ? parsed : parsed?.chapters;
      const firstLine = chapters?.[0]?.scenes?.[0]?.dialogue?.[0]?.text;
      if (typeof firstLine === "string") {
        return firstLine;
      }
    } catch {
      // Try next candidate key
    }
  }
  return "";
}

export interface OriginalPageLengthBackfillItemResult {
  novelId: string;
  title: string;
  author: string;
  year: string;
  originalPageLength: number;
  editionNote?: string;
  detectedBy: "description" | "editorial_note";
  source: OriginalPageLengthSource;
}

export interface CatalogOriginalPageLengthBackfillReport {
  totalBooks: number;
  adaptedBookCount: number;
  alreadyHadCount: number;
  attemptedCount: number;
  resolvedCount: number;
  freePassResolvedCount: number;
  geminiBatchResolvedCount: number;
  geminiBatchCallsMade: number;
  bySource: Record<string, number>;
  updates: Map<string, OriginalPageLengthBackfillItemResult>;
  unresolved: Array<{ novelId: string; title: string; author: string }>;
  fatalError?: string;
}

/**
 * Two-stage cost-optimized catalog backfill for adapted books:
 *  Stage 1 (Free): Batch Wikidata `wbgetentities` + Batch English Wikipedia Infoboxes,
 *                  followed by Wikipedia search + Open Library Editions/Search medians.
 *  Stage 2 (Fallback): Batched Google Search–grounded Gemini calls (default 10 books/call)
 *                      ONLY for books still missing a page length after Stage 1.
 */
export async function backfillOriginalPageLengthsForCatalog(params: {
  novels: NovelMetadata[];
  s3Client: S3Client;
  bucket: string;
  gAI: GoogleGenAI | null;
  overwriteExisting?: boolean;
  concurrency?: number;
  limit?: number;
  onlyNovelIds?: string[];
  geminiBatchSize?: number;
  skipGeminiFallback?: boolean;
}): Promise<CatalogOriginalPageLengthBackfillReport> {
  const {
    novels,
    s3Client,
    bucket,
    gAI,
    overwriteExisting = false,
    limit,
    onlyNovelIds,
    skipGeminiFallback = false,
  } = params;
  const concurrency = Math.max(1, Math.min(10, Math.floor(params.concurrency || 6)));
  const geminiBatchSize = Math.max(
    1,
    Math.min(MAX_GEMINI_BATCH_SIZE, Math.floor(params.geminiBatchSize || DEFAULT_GEMINI_BATCH_SIZE)),
  );
  const filterSet =
    Array.isArray(onlyNovelIds) && onlyNovelIds.length > 0
      ? new Set(onlyNovelIds.map((id) => id.trim()).filter(Boolean))
      : null;

  const scopedNovels = filterSet ? novels.filter((n) => filterSet.has(n.id)) : novels;

  const adaptedEntries: Array<{
    novel: NovelMetadata;
    detectedBy: "description" | "editorial_note";
  }> = [];
  const toInspectInS3: NovelMetadata[] = [];

  for (const novel of scopedNovels) {
    if (isAdaptedBookMetadata(novel)) {
      adaptedEntries.push({ novel, detectedBy: "description" });
    } else if (shouldInspectUnabridgedForAdaptation(novel)) {
      toInspectInS3.push(novel);
    }
  }

  // Inspect remaining post-1927 / non-archive books in S3 for "Editorial Note:" on Ch 1 Line 1
  if (toInspectInS3.length > 0) {
    let idx = 0;
    const inspectConcurrency = Math.min(12, toInspectInS3.length);
    await Promise.all(
      Array.from({ length: inspectConcurrency }, async () => {
        while (true) {
          const cur = idx++;
          if (cur >= toInspectInS3.length) break;
          const novel = toInspectInS3[cur];
          const line1 = await readFirstLineFromS3Unabridged(s3Client, bucket, novel.id);
          if (isAdaptedBookMetadata(novel, line1)) {
            adaptedEntries.push({ novel, detectedBy: "editorial_note" });
          }
        }
      }),
    );
  }

  let alreadyHadCount = 0;
  const targets: Array<{
    novel: NovelMetadata;
    detectedBy: "description" | "editorial_note";
  }> = [];

  for (const entry of adaptedEntries) {
    const existing = normalizeOriginalPageLength(entry.novel.originalPageLength);
    if (!overwriteExisting && existing !== null) {
      alreadyHadCount += 1;
    } else {
      targets.push(entry);
    }
  }

  const effectiveTargets =
    typeof limit === "number" && limit > 0 ? targets.slice(0, Math.floor(limit)) : targets;

  const updates = new Map<string, OriginalPageLengthBackfillItemResult>();
  const bySource: Record<string, number> = {};
  const recordUpdate = (
    entry: { novel: NovelMetadata; detectedBy: "description" | "editorial_note" },
    originalPageLength: number,
    source: OriginalPageLengthSource,
    editionNote?: string,
  ) => {
    updates.set(entry.novel.id, {
      novelId: entry.novel.id,
      title: entry.novel.title,
      author: entry.novel.author,
      year: entry.novel.year || "",
      originalPageLength,
      editionNote,
      detectedBy: entry.detectedBy,
      source,
    });
    bySource[source] = (bySource[source] || 0) + 1;
  };

  // --- STAGE 1 (FREE): Layer 1A — Batch Wikidata + English Wikipedia Infoboxes ---
  const wdWpMatches = await resolveFromWikidataAndWikipediaBatch(
    effectiveTargets.map((e) => e.novel),
  );
  for (const entry of effectiveTargets) {
    const match = wdWpMatches.get(entry.novel.id);
    if (match) {
      recordUpdate(entry, match.originalPageLength, match.source, match.editionNote);
    }
  }

  // --- STAGE 1 (FREE): Layer 1B & 1C — Wikipedia Search + Open Library for remaining ---
  const remainingAfterBatchWp = effectiveTargets.filter((e) => !updates.has(e.novel.id));
  if (remainingAfterBatchWp.length > 0) {
    let cursor = 0;
    const freeWorkerCount = Math.min(concurrency, remainingAfterBatchWp.length);
    await Promise.all(
      Array.from({ length: freeWorkerCount }, async () => {
        while (true) {
          const cur = cursor++;
          if (cur >= remainingAfterBatchWp.length) break;
          const entry = remainingAfterBatchWp[cur];

          const wpHit = await resolveSingleFromWikipediaSearch(entry.novel);
          if (wpHit) {
            recordUpdate(entry, wpHit.originalPageLength, wpHit.source, wpHit.editionNote);
            continue;
          }

          const olHit = await resolveSingleFromOpenLibrary(entry.novel);
          if (olHit) {
            recordUpdate(entry, olHit.originalPageLength, olHit.source, olHit.editionNote);
          }
        }
      }),
    );
  }

  const freePassResolvedCount = updates.size;

  // --- STAGE 2 (FALLBACK): Batched Google Search–grounded Gemini (default 10 books/call) ---
  const remainingForGemini = effectiveTargets.filter((e) => !updates.has(e.novel.id));
  let geminiBatchCallsMade = 0;
  let geminiBatchResolvedCount = 0;
  let fatalError: string | undefined;

  if (!skipGeminiFallback && gAI && remainingForGemini.length > 0) {
    const batches: Array<typeof remainingForGemini> = [];
    for (let i = 0; i < remainingForGemini.length; i += geminiBatchSize) {
      batches.push(remainingForGemini.slice(i, i + geminiBatchSize));
    }

    let batchCursor = 0;
    const batchWorkerCount = Math.min(Math.min(concurrency, 4), batches.length);
    await Promise.all(
      Array.from({ length: batchWorkerCount }, async () => {
        while (true) {
          if (fatalError) break;
          const cur = batchCursor++;
          if (cur >= batches.length) break;
          const batchEntries = batches[cur];
          geminiBatchCallsMade += 1;
          const res = await lookupOriginalPageLengthsBatchWithGrounding({
            gAI,
            books: batchEntries.map((e) => ({
              novelId: e.novel.id,
              title: e.novel.title,
              author: e.novel.author,
              year: e.novel.year,
            })),
          });
          for (const entry of batchEntries) {
            const found = res.resolved.get(entry.novel.id);
            if (found) {
              recordUpdate(
                entry,
                found.originalPageLength,
                "gemini_search_batch",
                found.editionNote,
              );
              geminiBatchResolvedCount += 1;
            }
          }
          if (res.fatalBillingOrAuthError && !fatalError) {
            fatalError = res.error || "Gemini API billing or auth error.";
            break;
          }
        }
      }),
    );
  }

  const unresolved = effectiveTargets
    .filter((e) => !updates.has(e.novel.id))
    .map((e) => ({
      novelId: e.novel.id,
      title: e.novel.title,
      author: e.novel.author,
    }));

  return {
    totalBooks: scopedNovels.length,
    adaptedBookCount: adaptedEntries.length,
    alreadyHadCount,
    attemptedCount: effectiveTargets.length,
    resolvedCount: updates.size,
    freePassResolvedCount,
    geminiBatchResolvedCount,
    geminiBatchCallsMade,
    bySource,
    updates,
    unresolved,
    ...(fatalError ? { fatalError } : {}),
  };
}
