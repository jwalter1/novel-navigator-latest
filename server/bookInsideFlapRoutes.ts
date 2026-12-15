import crypto from "crypto";
import type { Express, Request, Response } from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { readS3BodyBuffer } from "./s3JsonStore.ts";

export interface BookInsideFlapAuthorData {
  name: string;
  bioUrl: string;
  descriptor?: string;
  bioSnippet?: string;
  hasPortrait: boolean;
  portraitUrl?: string;
  /** Internal Wikimedia thumbnail URL (never returned raw to clients). */
  _portraitSourceUrl?: string;
}

export interface BookInsideFlapBookData {
  wikipediaUrl?: string;
  reviewQuote?: {
    text: string;
    attribution?: string;
  };
  accolades: string[];
  interestingFact?: string;
}

export interface BookInsideFlapResponse {
  author: BookInsideFlapAuthorData | null;
  book: BookInsideFlapBookData;
}

interface BookInsideFlapRoutesDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}

const WIKI_USER_AGENT = "NovelNavigator/1.0 (https://novelnavigator.app; literary-catalog)";
const WIKI_FETCH_TIMEOUT_MS = 4_500;
const AUTHOR_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BOOK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_PORTRAIT_MEM_CACHE = 120;

const IGNORED_AUTHORS = new Set([
  "unknown",
  "anonymous",
  "traditional",
  "various",
  "various authors",
  "god",
  "ancient vedic sages",
]);

function normalizeKey(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function makeSlug(raw: string, fallback: string): string {
  const cleaned = normalizeKey(raw).replace(/\s+/g, "-").slice(0, 64);
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 10);
  return `${cleaned || fallback}-${hash}`;
}

export function extractPrimaryAuthorName(rawAuthor: string): string {
  const cleaned = String(rawAuthor || "")
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  // Split co-authors like "Karl Marx & Friedrich Engels" -> "Karl Marx"
  const first = cleaned.split(/\s*(?:&|;|\band\b)\s*/i)[0]?.trim() || cleaned;
  if (IGNORED_AUTHORS.has(normalizeKey(first))) return "";
  return first.slice(0, 120);
}

function isAllowedWikimediaImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "upload.wikimedia.org" || host.endsWith(".wikimedia.org");
  } catch {
    return false;
  }
}

function extractWikiTitleFromUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host !== "en.wikipedia.org" && host !== "en.m.wikipedia.org") return null;
    if (!parsed.pathname.startsWith("/wiki/")) return null;
    const slug = parsed.pathname.slice("/wiki/".length).split("#")[0];
    if (!slug || slug.startsWith("Special:")) return null;
    return decodeURIComponent(slug).replace(/_/g, " ").trim();
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = WIKI_FETCH_TIMEOUT_MS): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": WIKI_USER_AGENT,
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

function cleanBioBlurb(text: string, maxLen = 650): string | undefined {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return undefined;
  if (clean.length <= maxLen) return clean;

  // Keep as many complete sentences as fit cleanly under maxLen (never cut mid-word with "…")
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  let acc = "";
  for (const sentence of sentences) {
    const candidate = acc ? `${acc} ${sentence}` : sentence;
    if (candidate.length > maxLen) break;
    acc = candidate;
  }
  if (acc.length >= 60) return acc;

  // If the very first sentence alone exceeds maxLen, keep the entire first sentence intact
  if (sentences[0]) return sentences[0];
  return clean;
}

function isLikelyPersonSummary(summary: any): boolean {
  if (!summary || typeof summary !== "object") return false;
  if (summary.type === "disambiguation") return false;
  const desc = String(summary.description || "").toLowerCase();
  const extract = String(summary.extract || "").toLowerCase();
  const personHints =
    /\b(writer|author|novelist|poet|playwright|dramatist|philosopher|essayist|journalist|historian|scientist|naturalist|statesman|emperor|translator|composer|theologian|scholar|biographer|critic|economist|mathematician|physician|born|was an?|is an?)\b/i;
  return personHints.test(desc) || personHints.test(extract.slice(0, 260));
}

async function fetchWikipediaSummary(title: string): Promise<any | null> {
  const encoded = encodeURIComponent(title.trim().replace(/\s+/g, "_"));
  return fetchJsonWithTimeout(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}?redirect=true`,
  );
}

async function searchWikipediaTitle(query: string): Promise<string[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=4&namespace=0&format=json`;
  const data = await fetchJsonWithTimeout(url);
  if (Array.isArray(data) && Array.isArray(data[1])) {
    return data[1].filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0);
  }
  return [];
}

async function resolveAuthorFromWikipedia(authorName: string): Promise<BookInsideFlapAuthorData> {
  const fallbackUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(authorName.replace(/\s+/g, "_"))}`;
  let summary = await fetchWikipediaSummary(authorName);

  if (!summary || !isLikelyPersonSummary(summary)) {
    const candidates = await searchWikipediaTitle(`${authorName} writer`);
    const fallbackCandidates = candidates.length > 0 ? candidates : await searchWikipediaTitle(authorName);
    for (const candidate of fallbackCandidates.slice(0, 2)) {
      const next = await fetchWikipediaSummary(candidate);
      if (next && isLikelyPersonSummary(next)) {
        summary = next;
        break;
      }
    }
  }

  if (!summary || summary.type === "disambiguation") {
    return {
      name: authorName,
      bioUrl: fallbackUrl,
      hasPortrait: false,
    };
  }

  const rawThumb =
    typeof summary?.thumbnail?.source === "string" ? summary.thumbnail.source : undefined;
  const safePortraitUrl =
    rawThumb && isAllowedWikimediaImageUrl(rawThumb) ? rawThumb : undefined;

  const bioUrl =
    typeof summary?.content_urls?.desktop?.page === "string"
      ? summary.content_urls.desktop.page
      : fallbackUrl;

  const descriptor =
    typeof summary?.description === "string" && summary.description.trim()
      ? summary.description.trim().slice(0, 90)
      : undefined;

  const bioSnippet = cleanBioBlurb(summary?.extract || "", 650);

  return {
    name: typeof summary?.title === "string" && summary.title.trim() ? summary.title.trim() : authorName,
    bioUrl,
    descriptor,
    bioSnippet,
    hasPortrait: Boolean(safePortraitUrl),
    portraitUrl: safePortraitUrl
      ? `/api/books/author-portrait?author=${encodeURIComponent(authorName)}`
      : undefined,
    _portraitSourceUrl: safePortraitUrl,
  };
}

/**
 * Extracts a clean critical praise quote, accolades, and an interesting historical fact
 * from a book's Wikipedia plain-text extract (zero LLM calls).
 */
export function parseBookExtractForInsideFlap(
  fullExtract: string,
  leadExtract: string,
): {
  reviewQuote?: { text: string; attribution?: string };
  accolades: string[];
  interestingFact?: string;
} {
  const accolades: string[] = [];
  const seenAccolades = new Set<string>();
  const addAccolade = (label: string) => {
    const clean = label.trim();
    const key = clean.toLowerCase();
    if (!clean || seenAccolades.has(key) || accolades.length >= 3) return;
    seenAccolades.add(key);
    accolades.push(clean);
  };

  const combined = `${leadExtract || ""}\n${fullExtract || ""}`;
  if (/\bPulitzer Prize\b/i.test(combined)) addAccolade("Pulitzer Prize");
  if (/\bNobel Prize\b/i.test(combined)) addAccolade("Nobel Laureate Work");
  if (/\bBooker Prize\b/i.test(combined)) addAccolade("Booker Prize");
  if (/\bNational Book Award\b/i.test(combined)) addAccolade("National Book Award");
  if (/\bModern Library\b/i.test(combined)) addAccolade("Modern Library 100");
  if (/\bLe Monde'?s 100 Books\b/i.test(combined)) addAccolade("Le Monde 100 Books");
  if (/\bGreat Books of the Western World\b/i.test(combined)) addAccolade("Great Books of the Western World");
  if (/\bbest[- ]?selling\b|\bbestseller\b/i.test(combined)) addAccolade("Historic Bestseller");
  if (/\bmasterpiece\b|\bgreatest novels? (?:ever written|of all time)\b/i.test(combined)) {
    addAccolade("Widely hailed masterpiece");
  }

  // Locate Reception / Legacy / Critical reception section for real critical quotes
  let reviewQuote: { text: string; attribution?: string } | undefined;
  const receptionMatch = fullExtract.match(
    /==+\s*(?:Critical\s+reception|Reception|Legacy|Influence|Critical\s+response|Acclaim)\s*==+([\s\S]{80,4000}?)(?:\n==+|$)/i,
  );
  if (receptionMatch?.[1]) {
    const section = receptionMatch[1].replace(/\s+/g, " ").trim();
    // Look for a clean quoted critical phrase with an author/critic/journal attribution nearby
    const quotePatterns = [
      /([A-Z][a-z]+(?:\s+[A-Z]\.?\s*)?(?:\s+[A-Z][a-z]+){0,2})\s+(?:called|described|praised|hailed|wrote|termed|declared|noted|remarked|considered)\b[^."“”]{0,80}["“]([^"”]{28,155})["”]/,
      /["“]([^"”]{32,155})["”]\s*(?:—|--|-|,)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/,
    ];
    for (let i = 0; i < quotePatterns.length; i++) {
      const m = section.match(quotePatterns[i]);
      if (m) {
        const rawQuote = (i === 0 ? m[2] : m[1]).trim();
        const rawAttr = (i === 0 ? m[1] : m[2]).trim();
        if (rawQuote.length >= 28 && !/\bISBN|http|doi\b/i.test(rawQuote)) {
          reviewQuote = {
            text: rawQuote.replace(/^[.,;:\s]+/, "").replace(/\s+/g, " "),
            attribution: rawAttr.slice(0, 50),
          };
          break;
        }
      }
    }
  }

  // Extract a crisp interesting historical/literary fact from the lead extract (skipping generic first sentence)
  let interestingFact: string | undefined;
  const leadClean = String(leadExtract || "").replace(/\s+/g, " ").trim();
  const sentences = leadClean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 35 && s.length <= 360);

  const interestingPattern =
    /\b(first published|seriali[sz]ed|written (?:in|while|during)|adapted|banned|censored|translated into|regarded as|considered one of|landmark|inspired|posthumously|originally titled|pseudonym|manuscript|million copies|best-known|classic)\b/i;

  for (let i = 1; i < sentences.length; i++) {
    if (interestingPattern.test(sentences[i])) {
      interestingFact = sentences[i];
      break;
    }
  }
  if (!interestingFact && sentences.length > 1) {
    interestingFact = sentences[1];
  } else if (!interestingFact && sentences.length === 1 && interestingPattern.test(sentences[0])) {
    interestingFact = sentences[0];
  }
  if (interestingFact && interestingFact.length > 360) {
    interestingFact = `${interestingFact.slice(0, 357).trimEnd()}…`;
  }

  return { reviewQuote, accolades, interestingFact };
}

async function resolveBookFromWikipedia(params: {
  title: string;
  author: string;
  wikipediaUrl?: string;
}): Promise<BookInsideFlapBookData> {
  let wikiTitle = extractWikiTitleFromUrl(params.wikipediaUrl);
  let summary: any | null = null;

  if (wikiTitle) {
    summary = await fetchWikipediaSummary(wikiTitle);
  }

  if (!summary || summary.type === "disambiguation") {
    const query = params.author ? `${params.title} ${params.author}` : params.title;
    const candidates = await searchWikipediaTitle(query);
    for (const candidate of candidates.slice(0, 2)) {
      const next = await fetchWikipediaSummary(candidate);
      if (next && next.type !== "disambiguation") {
        summary = next;
        wikiTitle = next.title || candidate;
        break;
      }
    }
  }

  if (!summary || summary.type === "disambiguation") {
    return { accolades: [] };
  }

  const canonicalTitle = String(summary.title || wikiTitle || "").trim();
  const canonicalUrl =
    typeof summary?.content_urls?.desktop?.page === "string"
      ? summary.content_urls.desktop.page
      : params.wikipediaUrl;
  const leadExtract = String(summary.extract || "");

  // Fetch plain-text extract (limited to ~18k chars via exchars) to inspect Reception/Legacy quotes
  let fullExtract = leadExtract;
  if (canonicalTitle) {
    const extractUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=18000&redirects=1&titles=${encodeURIComponent(canonicalTitle)}&format=json`;
    const extractJson = await fetchJsonWithTimeout(extractUrl);
    const pagesObj = extractJson?.query?.pages;
    if (pagesObj && typeof pagesObj === "object") {
      const firstPage = Object.values(pagesObj)[0] as any;
      if (typeof firstPage?.extract === "string" && firstPage.extract.length > leadExtract.length) {
        fullExtract = firstPage.extract;
      }
    }
  }

  const parsed = parseBookExtractForInsideFlap(fullExtract, leadExtract);
  return {
    wikipediaUrl: canonicalUrl,
    reviewQuote: parsed.reviewQuote,
    accolades: parsed.accolades,
    interestingFact: parsed.interestingFact,
  };
}

export function registerBookInsideFlapRoutes(
  app: Express,
  deps: BookInsideFlapRoutesDeps,
): void {
  const authorMemCache = new Map<string, { data: BookInsideFlapAuthorData; expiresAt: number }>();
  const bookMemCache = new Map<string, { data: BookInsideFlapBookData; expiresAt: number }>();
  const portraitMemCache = new Map<
    string,
    { buffer: Buffer; contentType: string; expiresAt: number }
  >();
  const inflightAuthors = new Map<string, Promise<BookInsideFlapAuthorData>>();
  const inflightBooks = new Map<string, Promise<BookInsideFlapBookData>>();

  async function readS3Json<T>(key: string): Promise<T | null> {
    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return null;
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const buf = await readS3BodyBuffer(res.Body);
      if (!buf) return null;
      return JSON.parse(buf.toString("utf8")) as T;
    } catch {
      return null;
    }
  }

  async function writeS3Json(key: string, payload: unknown): Promise<void> {
    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (!client || !bucket) return;
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: Buffer.from(JSON.stringify(payload), "utf8"),
          ContentType: "application/json",
        }),
      );
    } catch {
      // Non-fatal cache write failure
    }
  }

  async function getAuthorData(rawAuthor: string): Promise<BookInsideFlapAuthorData | null> {
    const primaryAuthor = extractPrimaryAuthorName(rawAuthor);
    if (!primaryAuthor) return null;
    const cacheKey = normalizeKey(primaryAuthor);
    const now = Date.now();

    const cached = authorMemCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const existing = inflightAuthors.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
      const s3Key = `reference-cache/inside-flap/authors/${makeSlug(cacheKey, "author")}.json`;
      const s3Cached = await readS3Json<{
        schemaVersion?: number;
        data?: BookInsideFlapAuthorData;
        savedAt?: number;
      }>(s3Key);
      if (
        s3Cached?.schemaVersion === 2 &&
        s3Cached?.data &&
        s3Cached.savedAt &&
        now - s3Cached.savedAt < AUTHOR_CACHE_TTL_MS
      ) {
        authorMemCache.set(cacheKey, {
          data: s3Cached.data,
          expiresAt: s3Cached.savedAt + AUTHOR_CACHE_TTL_MS,
        });
        return s3Cached.data;
      }

      const fresh = await resolveAuthorFromWikipedia(primaryAuthor);
      const ttl = fresh.hasPortrait || fresh.descriptor ? AUTHOR_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS;
      authorMemCache.set(cacheKey, { data: fresh, expiresAt: now + ttl });
      if (fresh.hasPortrait || fresh.descriptor) {
        void writeS3Json(s3Key, { schemaVersion: 2, data: fresh, savedAt: now });
      }
      return fresh;
    })().finally(() => {
      inflightAuthors.delete(cacheKey);
    });

    inflightAuthors.set(cacheKey, promise);
    return promise;
  }

  async function getBookData(params: {
    novelId: string;
    title: string;
    author: string;
    wikipediaUrl?: string;
  }): Promise<BookInsideFlapBookData> {
    const cacheKey = params.novelId || normalizeKey(`${params.title} ${params.author}`);
    const now = Date.now();

    const cached = bookMemCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const existing = inflightBooks.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
      const s3Key = `reference-cache/inside-flap/books/${makeSlug(cacheKey, "book")}.json`;
      const s3Cached = await readS3Json<{
        schemaVersion?: number;
        data?: BookInsideFlapBookData;
        savedAt?: number;
      }>(s3Key);
      if (
        s3Cached?.schemaVersion === 2 &&
        s3Cached?.data &&
        s3Cached.savedAt &&
        now - s3Cached.savedAt < BOOK_CACHE_TTL_MS
      ) {
        bookMemCache.set(cacheKey, {
          data: s3Cached.data,
          expiresAt: s3Cached.savedAt + BOOK_CACHE_TTL_MS,
        });
        return s3Cached.data;
      }

      const fresh = await resolveBookFromWikipedia(params);
      const hasContent = Boolean(
        fresh.reviewQuote || fresh.interestingFact || fresh.accolades.length > 0,
      );
      const ttl = hasContent ? BOOK_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS;
      bookMemCache.set(cacheKey, { data: fresh, expiresAt: now + ttl });
      if (hasContent) {
        void writeS3Json(s3Key, { schemaVersion: 2, data: fresh, savedAt: now });
      }
      return fresh;
    })().finally(() => {
      inflightBooks.delete(cacheKey);
    });

    inflightBooks.set(cacheKey, promise);
    return promise;
  }

  // Public catalog inside-flap metadata endpoint (real public-domain Wikipedia + Wikimedia data)
  app.get("/api/books/inside-flap", async (req: Request, res: Response) => {
    const novelId = String(req.query.novelId || "").trim().slice(0, 120);
    const title = String(req.query.title || "").trim().slice(0, 200);
    const author = String(req.query.author || "").trim().slice(0, 160);
    const wikipediaUrl =
      typeof req.query.wikipediaUrl === "string" ? req.query.wikipediaUrl.trim().slice(0, 320) : undefined;

    if (!title && !author) {
      res.status(400).json({ error: "Missing title or author query parameter." });
      return;
    }

    try {
      const [authorData, bookData] = await Promise.all([
        author ? getAuthorData(author) : Promise.resolve(null),
        title
          ? getBookData({ novelId, title, author, wikipediaUrl })
          : Promise.resolve({ accolades: [] } as BookInsideFlapBookData),
      ]);

      const safeAuthor: BookInsideFlapAuthorData | null = authorData
        ? {
            name: authorData.name,
            bioUrl: authorData.bioUrl,
            descriptor: authorData.descriptor,
            bioSnippet: authorData.bioSnippet,
            hasPortrait: authorData.hasPortrait,
            portraitUrl: authorData.portraitUrl,
          }
        : null;

      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      res.json({
        author: safeAuthor,
        book: bookData,
      } satisfies BookInsideFlapResponse);
    } catch (err: any) {
      console.warn("[InsideFlap] Lookup failed:", err?.message || err);
      res.status(200).json({
        author: null,
        book: { accolades: [] },
      } satisfies BookInsideFlapResponse);
    }
  });

  // Proxies and caches public-domain author portraits from Wikimedia Commons
  app.get("/api/books/author-portrait", async (req: Request, res: Response) => {
    const rawAuthor = String(req.query.author || "").trim().slice(0, 160);
    const primaryAuthor = extractPrimaryAuthorName(rawAuthor);
    if (!primaryAuthor) {
      res.status(404).end();
      return;
    }

    const cacheKey = normalizeKey(primaryAuthor);
    const now = Date.now();
    const memHit = portraitMemCache.get(cacheKey);
    if (memHit && memHit.expiresAt > now) {
      res.setHeader("Content-Type", memHit.contentType);
      res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      res.status(200).send(memHit.buffer);
      return;
    }

    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    const s3Key = `reference-cache/author-portraits/${makeSlug(cacheKey, "author")}.jpg`;
    if (client && bucket) {
      try {
        const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key }));
        const buf = await readS3BodyBuffer(obj.Body);
        if (buf && buf.length > 0) {
          const contentType = obj.ContentType || "image/jpeg";
          if (portraitMemCache.size >= MAX_PORTRAIT_MEM_CACHE) {
            const firstKey = portraitMemCache.keys().next().value;
            if (firstKey) portraitMemCache.delete(firstKey);
          }
          portraitMemCache.set(cacheKey, {
            buffer: buf,
            contentType,
            expiresAt: now + AUTHOR_CACHE_TTL_MS,
          });
          res.setHeader("Content-Type", contentType);
          res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
          res.status(200).send(buf);
          return;
        }
      } catch {
        // Cache miss in S3 -> resolve via Wikimedia
      }
    }

    try {
      const authorData = await getAuthorData(primaryAuthor);
      const sourceUrl = authorData?._portraitSourceUrl;
      if (!sourceUrl || !isAllowedWikimediaImageUrl(sourceUrl)) {
        res.status(404).end();
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WIKI_FETCH_TIMEOUT_MS);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(sourceUrl, {
          headers: { "User-Agent": WIKI_USER_AGENT },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!upstream.ok) {
        res.status(404).end();
        return;
      }

      const contentType = upstream.headers.get("content-type") || "image/jpeg";
      if (!contentType.startsWith("image/")) {
        res.status(404).end();
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length === 0 || buf.length > 3 * 1024 * 1024) {
        res.status(404).end();
        return;
      }

      if (portraitMemCache.size >= MAX_PORTRAIT_MEM_CACHE) {
        const firstKey = portraitMemCache.keys().next().value;
        if (firstKey) portraitMemCache.delete(firstKey);
      }
      portraitMemCache.set(cacheKey, {
        buffer: buf,
        contentType,
        expiresAt: now + AUTHOR_CACHE_TTL_MS,
      });

      if (client && bucket) {
        void client
          .send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: s3Key,
              Body: buf,
              ContentType: contentType,
            }),
          )
          .catch(() => {});
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      res.status(200).send(buf);
    } catch {
      res.status(404).end();
    }
  });
}
