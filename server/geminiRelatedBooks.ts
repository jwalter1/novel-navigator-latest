import fs from "fs";
import path from "path";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { NovelMetadata } from "../src/types.ts";

const RELATED_BOOKS_MODEL = "gemini-4-hydrogen";
const S3_CACHE_PREFIX = "related-books-cache";
const CACHE_SCHEMA_VERSION = 1;
const MEMORY_CACHE_TTL_MS = 30 * 60 * 1000;
const MEMORY_CACHE_MAX = 300;
const TARGET_IMPORTED_COUNT = 12;
const TARGET_UNIMPORTED_COUNT = 8;

export interface GeminiRelatedImportedBook {
  novelId: string;
  reason: string;
}

export interface GeminiRelatedUnimportedBook {
  id: string;
  title: string;
  author: string;
  year: string;
  genre: string;
  blurb: string;
  reason: string;
}

export interface CachedRelatedBooksResult {
  version: number;
  novelId: string;
  generatedAt: string;
  model: string;
  catalogCount: number;
  imported: GeminiRelatedImportedBook[];
  unimported: GeminiRelatedUnimportedBook[];
}

export interface RelatedBooksDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  getGenAI: () => GoogleGenAI | null;
  getAllCatalogNovels: () => Promise<NovelMetadata[]>;
}

const memoryCache = new Map<
  string,
  { ts: number; data: CachedRelatedBooksResult }
>();
const inFlightRequests = new Map<string, Promise<CachedRelatedBooksResult>>();

function validateNovelId(raw: string): string {
  const clean = String(raw || "").trim();
  if (!clean || clean.length > 100 || !/^[a-z0-9-]+$/i.test(clean)) {
    throw new Error("Invalid novel ID.");
  }
  return clean;
}

function buildS3CacheKey(cleanNovelId: string): string {
  return `${S3_CACHE_PREFIX}/${cleanNovelId}.json`;
}

function resolveLocalCachePath(cleanNovelId: string): string {
  const baseDir = path.resolve(process.cwd(), "s3_local", S3_CACHE_PREFIX);
  const target = path.resolve(baseDir, `${cleanNovelId}.json`);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid cache path.");
  }
  return target;
}

function normalizeBookKey(title: string, author: string): string {
  const normTitle = title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const normAuthor = author
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${normTitle}::${normAuthor}`;
}

function normalizeTitleOnly(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^(?:the|a|an)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeAuthorKey(author: string | undefined): string {
  const cleaned = String(author || "")
    .toLowerCase()
    .split(/\s*(?:&|,|\band\b)\s*/i)[0]
    ?.replace(/\./g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    !cleaned ||
    cleaned === "various" ||
    cleaned === "anonymous" ||
    cleaned === "unknown"
  ) {
    return "";
  }
  return cleaned;
}

function toStringList(value?: string | string[]): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v) => v.trim())
    .filter(Boolean);
}

function slugifyIdPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function setMemoryCache(novelId: string, data: CachedRelatedBooksResult): void {
  memoryCache.set(novelId, { ts: Date.now(), data });
  if (memoryCache.size > MEMORY_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
}

function parseCachedPayload(raw: string): CachedRelatedBooksResult | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.novelId !== "string" || !parsed.novelId) return null;
    const imported = Array.isArray(parsed.imported)
      ? parsed.imported
          .filter(
            (item: any) =>
              item &&
              typeof item.novelId === "string" &&
              /^[a-z0-9-]+$/i.test(item.novelId) &&
              typeof item.reason === "string",
          )
          .map((item: any) => ({
            novelId: item.novelId.trim(),
            reason: item.reason.trim().slice(0, 60) || "Shared Themes",
          }))
      : [];
    const unimported = Array.isArray(parsed.unimported)
      ? parsed.unimported
          .filter(
            (item: any) =>
              item &&
              typeof item.title === "string" &&
              item.title.trim() &&
              typeof item.author === "string" &&
              item.author.trim(),
          )
          .map((item: any, idx: number) => ({
            id:
              typeof item.id === "string" && item.id.trim()
                ? item.id.trim().slice(0, 100)
                : `ai-${parsed.novelId}-${idx}-${slugifyIdPart(item.title)}`,
            title: item.title.trim().slice(0, 180),
            author: item.author.trim().slice(0, 140),
            year:
              typeof item.year === "string" ? item.year.trim().slice(0, 32) : "",
            genre:
              typeof item.genre === "string" && item.genre.trim()
                ? item.genre.trim().slice(0, 60)
                : "Literature",
            blurb:
              typeof item.blurb === "string" && item.blurb.trim()
                ? item.blurb.trim().slice(0, 260)
                : `A related work by ${item.author.trim()}.`,
            reason:
              typeof item.reason === "string" && item.reason.trim()
                ? item.reason.trim().slice(0, 60)
                : "Shared Themes",
          }))
      : [];
    if (imported.length === 0 && unimported.length === 0) return null;
    return {
      version: Number(parsed.version) || CACHE_SCHEMA_VERSION,
      novelId: parsed.novelId,
      generatedAt:
        typeof parsed.generatedAt === "string"
          ? parsed.generatedAt
          : new Date().toISOString(),
      model:
        typeof parsed.model === "string" ? parsed.model : RELATED_BOOKS_MODEL,
      catalogCount: Number(parsed.catalogCount) || 0,
      imported,
      unimported,
    };
  } catch {
    return null;
  }
}

async function readCacheFromS3(
  cleanNovelId: string,
  deps: RelatedBooksDeps,
): Promise<CachedRelatedBooksResult | null> {
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (client && bucket) {
    try {
      const res = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: buildS3CacheKey(cleanNovelId),
        }),
      );
      const bodyStr = await res.Body?.transformToString();
      if (!bodyStr) return null;
      return parseCachedPayload(bodyStr);
    } catch (err: any) {
      const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
      if (code === "NoSuchKey" || code === "NotFound" || code === 404) {
        return null;
      }
      console.warn(
        `[RelatedBooks] S3 cache read warning for ${cleanNovelId}:`,
        err?.message || String(err),
      );
      return null;
    }
  }

  // Local fallback when S3 credentials are absent
  try {
    const localPath = resolveLocalCachePath(cleanNovelId);
    if (!fs.existsSync(localPath)) return null;
    const raw = fs.readFileSync(localPath, "utf-8");
    return parseCachedPayload(raw);
  } catch {
    return null;
  }
}

async function writeCacheToS3(
  cleanNovelId: string,
  data: CachedRelatedBooksResult,
  deps: RelatedBooksDeps,
): Promise<void> {
  const payload = JSON.stringify(data, null, 2);
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (client && bucket) {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: buildS3CacheKey(cleanNovelId),
        Body: payload,
        ContentType: "application/json",
        CacheControl: "no-cache",
      }),
    );
    return;
  }

  // Local fallback when S3 credentials are absent
  const localPath = resolveLocalCachePath(cleanNovelId);
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, payload, "utf-8");
}

function sanitizeResultAgainstCatalog(
  result: CachedRelatedBooksResult,
  allNovels: NovelMetadata[],
): CachedRelatedBooksResult {
  const novelById = new Map<string, NovelMetadata>();
  const existingKeys = new Set<string>();
  const existingTitleKeys = new Set<string>();

  for (const n of allNovels) {
    if (!n || n.available === false) continue;
    novelById.set(n.id, n);
    existingKeys.add(normalizeBookKey(n.title, n.author || ""));
    existingTitleKeys.add(normalizeTitleOnly(n.title));
  }

  // Filter imported matches to valid, currently available catalog IDs
  const seenImportedIds = new Set<string>([result.novelId]);
  const validImported: GeminiRelatedImportedBook[] = [];
  for (const item of result.imported) {
    if (seenImportedIds.has(item.novelId)) continue;
    if (!novelById.has(item.novelId)) continue;
    seenImportedIds.add(item.novelId);
    validImported.push(item);
  }

  // Filter out unimported books that have since been imported into the library
  const seenUnimportedKeys = new Set<string>();
  const validUnimported: GeminiRelatedUnimportedBook[] = [];
  for (const item of result.unimported) {
    const key = normalizeBookKey(item.title, item.author);
    if (existingKeys.has(key) || seenUnimportedKeys.has(key)) continue;
    // Also filter exact title match by same author surname
    const titleNorm = normalizeTitleOnly(item.title);
    if (existingTitleKeys.has(titleNorm)) {
      const surname = normalizeAuthorKey(item.author).split(" ").pop() || "";
      const duplicateInLib = allNovels.some(
        (n) =>
          n.available !== false &&
          normalizeTitleOnly(n.title) === titleNorm &&
          (!surname ||
            normalizeAuthorKey(n.author).includes(surname)),
      );
      if (duplicateInLib) continue;
    }
    seenUnimportedKeys.add(key);
    validUnimported.push(item);
  }

  return {
    ...result,
    imported: validImported,
    unimported: validUnimported,
  };
}

const RELATED_BOOKS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    imported: {
      type: Type.ARRAY,
      description:
        "Exactly 12 most closely related books selected STRICTLY from the provided Imported Catalog list, ordered from strongest to weakest thematic kinship.",
      items: {
        type: Type.OBJECT,
        properties: {
          novelId: {
            type: Type.STRING,
            description:
              "Exact ID string from the provided Imported Catalog list.",
          },
          reason: {
            type: Type.STRING,
            description:
              "Crisp 2-4 word thematic or literary connection label (e.g. 'Paralysis of Will', 'Drifting Romantic', 'Declining Aristocracy', 'Moral Alienation').",
          },
        },
        required: ["novelId", "reason"],
      },
    },
    unimported: {
      type: Type.ARRAY,
      description:
        "Exactly 8 real, notable published books NOT present in the Imported Catalog list that are deeply related to the source book.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Exact published title of the recommended book.",
          },
          author: {
            type: Type.STRING,
            description: "Author full name.",
          },
          year: {
            type: Type.STRING,
            description:
              "Original publication year (e.g. '1880' or 'c. 380 BCE').",
          },
          genre: {
            type: Type.STRING,
            description:
              "Primary genre label (e.g. 'Psychological Fiction', 'Satire').",
          },
          blurb: {
            type: Type.STRING,
            description:
              "Concise 1-2 sentence description highlighting why readers of the source book will connect with it (max 190 chars).",
          },
          reason: {
            type: Type.STRING,
            description:
              "Short 2-5 word connection label (e.g. 'Existential Drift', 'Same Author', 'Social Satire').",
          },
        },
        required: ["title", "author", "year", "genre", "blurb", "reason"],
      },
    },
  },
  required: ["imported", "unimported"],
};

const GET_GENERATION_TIMEOUT_MS = 12_000;
const REGENERATE_TIMEOUT_MS = 25_000;

async function withGenerationTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Gemini related-books request timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateRelatedBooksWithGemini(
  cleanNovelId: string,
  allNovels: NovelMetadata[],
  deps: RelatedBooksDeps,
  options?: { forceRegenerate?: boolean },
): Promise<CachedRelatedBooksResult> {
  const currentNovel = allNovels.find((n) => n.id === cleanNovelId);
  if (!currentNovel) {
    throw new Error(`Novel "${cleanNovelId}" not found in catalog.`);
  }

  const availableOthers = allNovels.filter(
    (n) => n && n.available !== false && n.id !== cleanNovelId,
  );
  const novelById = new Map<string, NovelMetadata>(
    availableOthers.map((n) => [n.id, n]),
  );

  // Compact one-line catalog listing so Gemini can inspect the entire library in one call
  const catalogLines = availableOthers.map((n) => {
    const genres = toStringList(n.genre).slice(0, 2).join(", ");
    const yr = n.year ? ` (${n.year})` : "";
    return `${n.id} | ${n.title} — ${n.author}${yr}${genres ? ` [${genres}]` : ""}`;
  });

  const currentGenres = toStringList(currentNovel.genre);
  const currentMoods = toStringList(currentNovel.mood);
  const sourceBlock = [
    `Title: ${currentNovel.title}`,
    `Author: ${currentNovel.author || "Unknown"}`,
    currentNovel.year ? `Year: ${currentNovel.year}` : null,
    currentGenres.length > 0 ? `Genres: ${currentGenres.join(", ")}` : null,
    currentMoods.length > 0 ? `Moods: ${currentMoods.join(", ")}` : null,
    currentNovel.description
      ? `Synopsis: ${currentNovel.description.trim().slice(0, 600)}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const systemInstruction = `You are a discerning comparative literature curator recommending deeply related books for readers.

CORE SELECTION PRINCIPLES:
1. Prioritize DEEP THEMATIC, PSYCHOLOGICAL, PHILOSOPHICAL, AND EMOTIONAL KINSHIP (shared inner conflicts, character archetypes, human dilemmas, existential questions, literary sensibility, and tone) — NEVER cluster lazily by shared nationality, country, or language alone!
2. Actively seek rich CROSS-CULTURAL and CROSS-ERA thematic pairings alongside the strongest classic peers (for example, pairing a novel about paralysis of will and social drift across French, English, German, Russian, Japanese, and American traditions rather than picking books only from one country).
3. Author diversity: include at most 1 book by any single author in the top 6 imported picks, and at most 2 books by any single author across all 12 imported picks (except direct multi-volume series continuations).
4. For the "imported" list: pick EXACTLY ${TARGET_IMPORTED_COUNT} books STRICTLY from the provided Imported Catalog list, copying each "novelId" verbatim from the left side of the "|" delimiter. Never invent IDs and never pick the source book itself.
5. For the "unimported" list: recommend EXACTLY ${TARGET_UNIMPORTED_COUNT} real, notable, published books (classic or acclaimed modern works) that are NOT in the Imported Catalog list and NOT the source book itself. Never invent titles or authors.
6. Give every recommendation a vivid, specific 2-4 word "reason" describing the actual thematic or literary link (avoid vague labels like "Classic Novel" or "Great Book").`;

  const prompt = `SOURCE BOOK:
${sourceBlock}

IMPORTED CATALOG (${availableOthers.length} available books — format: novelId | Title — Author (Year) [Genres]):
${catalogLines.join("\n")}

Return JSON with:
1. "imported": the ${TARGET_IMPORTED_COUNT} most deeply related books from the IMPORTED CATALOG above (ranked best first).
2. "unimported": ${TARGET_UNIMPORTED_COUNT} deeply related real published books that are NOT in the IMPORTED CATALOG above.`;

  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("Gemini API key is not configured.");
  }
  let lastErr: unknown = null;
  let parsed: any = null;

  const isForceRegenerate = Boolean(options?.forceRegenerate);
  const maxAttempts = isForceRegenerate ? 2 : 1;
  const timeoutMs = isForceRegenerate
    ? REGENERATE_TIMEOUT_MS
    : GET_GENERATION_TIMEOUT_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await withGenerationTimeout(
        gAI.models.generateContent({
          model: RELATED_BOOKS_MODEL,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: RELATED_BOOKS_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        timeoutMs,
      );
      const rawText = (response.text || "").trim();
      if (!rawText) throw new Error("Empty response from Gemini.");
      parsed = JSON.parse(rawText);
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        !/timed out/i.test(msg) &&
        /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|fetch failed/i.test(
          msg,
        );
      if (!isRetryable || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
  }

  if (!parsed || typeof parsed !== "object") {
    throw lastErr instanceof Error
      ? lastErr
      : new Error("Failed to parse Gemini related-books response.");
  }

  // Validate imported selections + enforce author diversity cap cleanly
  const rawImported = Array.isArray(parsed.imported) ? parsed.imported : [];
  const seenIds = new Set<string>([cleanNovelId]);
  const authorCounts = new Map<string, number>();
  const primaryImported: GeminiRelatedImportedBook[] = [];
  const deferredImported: GeminiRelatedImportedBook[] = [];

  for (const item of rawImported) {
    const id = typeof item?.novelId === "string" ? item.novelId.trim() : "";
    if (!id || seenIds.has(id)) continue;
    const target = novelById.get(id);
    if (!target) continue;
    seenIds.add(id);

    const reason =
      typeof item?.reason === "string" && item.reason.trim()
        ? item.reason.trim().slice(0, 60)
        : "Shared Themes";

    const authorKey = normalizeAuthorKey(target.author);
    const count = authorKey ? authorCounts.get(authorKey) || 0 : 0;
    const isSeries =
      cleanNovelId.startsWith("harry-potter-") && id.startsWith("harry-potter-");
    const maxForSlot = primaryImported.length < 6 ? 1 : 2;

    if (isSeries || !authorKey || count < maxForSlot) {
      primaryImported.push({ novelId: id, reason });
      if (authorKey) authorCounts.set(authorKey, count + 1);
    } else {
      deferredImported.push({ novelId: id, reason });
    }
  }

  const finalImported = [...primaryImported, ...deferredImported].slice(
    0,
    TARGET_IMPORTED_COUNT,
  );

  // Validate unimported selections
  const rawUnimported = Array.isArray(parsed.unimported)
    ? parsed.unimported
    : [];
  const rawUnimportedClean: GeminiRelatedUnimportedBook[] = [];
  for (let i = 0; i < rawUnimported.length; i++) {
    const item = rawUnimported[i];
    const title =
      typeof item?.title === "string" ? item.title.trim().slice(0, 180) : "";
    const author =
      typeof item?.author === "string" ? item.author.trim().slice(0, 140) : "";
    if (!title || !author) continue;

    const year =
      typeof item?.year === "string" ? item.year.trim().slice(0, 32) : "";
    const genre =
      typeof item?.genre === "string" && item.genre.trim()
        ? item.genre.trim().slice(0, 60)
        : "Literature";
    const blurb =
      typeof item?.blurb === "string" && item.blurb.trim()
        ? item.blurb.trim().slice(0, 260)
        : `A related work by ${author}.`;
    const reason =
      typeof item?.reason === "string" && item.reason.trim()
        ? item.reason.trim().slice(0, 60)
        : genre;

    rawUnimportedClean.push({
      id: `ai-${cleanNovelId}-${slugifyIdPart(title)}-${slugifyIdPart(author) || i}`,
      title,
      author,
      year,
      genre,
      blurb,
      reason,
    });
  }

  const unsanitized: CachedRelatedBooksResult = {
    version: CACHE_SCHEMA_VERSION,
    novelId: cleanNovelId,
    generatedAt: new Date().toISOString(),
    model: RELATED_BOOKS_MODEL,
    catalogCount: availableOthers.length,
    imported: finalImported,
    unimported: rawUnimportedClean,
  };

  const sanitized = sanitizeResultAgainstCatalog(unsanitized, allNovels);
  sanitized.unimported = sanitized.unimported.slice(0, TARGET_UNIMPORTED_COUNT);

  if (sanitized.imported.length === 0 && sanitized.unimported.length === 0) {
    throw new Error("Gemini returned no valid related books for this title.");
  }

  return sanitized;
}

/**
 * Deterministic catalog-based fallback used when S3 cache misses and Gemini is
 * unavailable or fails, so public title-page loads never fail with HTTP 502.
 */
export function buildFallbackRelatedBooks(
  rawNovelId: string,
  allNovels: NovelMetadata[],
): CachedRelatedBooksResult {
  const cleanNovelId = validateNovelId(rawNovelId);
  const currentNovel = allNovels.find((n) => n.id === cleanNovelId);
  if (!currentNovel) {
    throw new Error(`Novel "${cleanNovelId}" not found.`);
  }

  const currentAuthor = normalizeAuthorKey(currentNovel.author);
  const currentGenres = new Set(
    toStringList(currentNovel.genre).map((g) => g.toLowerCase()),
  );
  const currentMoods = new Set(
    toStringList(currentNovel.mood).map((m) => m.toLowerCase()),
  );
  const currentYear = Number.parseInt(String(currentNovel.year || ""), 10);

  const scored = allNovels
    .filter((n) => n && n.available !== false && n.id !== cleanNovelId)
    .map((candidate) => {
      let score = 0;
      let reason = "Literary Peer";

      const candAuthor = normalizeAuthorKey(candidate.author);
      const sameAuthor = Boolean(currentAuthor && candAuthor && currentAuthor === candAuthor);
      if (sameAuthor) {
        score += 5;
        reason = "Same Author";
      }

      const candGenres = toStringList(candidate.genre);
      const sharedGenres = candGenres.filter((g) => currentGenres.has(g.toLowerCase()));
      if (sharedGenres.length > 0) {
        score += sharedGenres.length * 4;
        if (!sameAuthor) {
          reason = sharedGenres[0].slice(0, 40);
        }
      }

      const candMoods = toStringList(candidate.mood);
      const sharedMoods = candMoods.filter((m) => currentMoods.has(m.toLowerCase()));
      if (sharedMoods.length > 0) {
        score += sharedMoods.length * 2;
        if (!sameAuthor && sharedGenres.length === 0) {
          reason = "Similar Mood";
        }
      }

      const candYear = Number.parseInt(String(candidate.year || ""), 10);
      if (Number.isFinite(currentYear) && Number.isFinite(candYear)) {
        const diff = Math.abs(currentYear - candYear);
        if (diff <= 30) score += 2;
        else if (diff <= 75) score += 1;
      }

      return { novel: candidate, score, reason };
    })
    .sort((a, b) => b.score - a.score || a.novel.title.localeCompare(b.novel.title));

  const authorCounts = new Map<string, number>();
  const primary: GeminiRelatedImportedBook[] = [];
  const deferred: GeminiRelatedImportedBook[] = [];
  for (const item of scored) {
    const aKey = normalizeAuthorKey(item.novel.author);
    const count = aKey ? authorCounts.get(aKey) || 0 : 0;
    const maxForSlot = primary.length < 6 ? 1 : 2;
    if (!aKey || count < maxForSlot) {
      primary.push({ novelId: item.novel.id, reason: item.reason });
      if (aKey) authorCounts.set(aKey, count + 1);
    } else {
      deferred.push({ novelId: item.novel.id, reason: item.reason });
    }
  }

  return {
    version: CACHE_SCHEMA_VERSION,
    novelId: cleanNovelId,
    generatedAt: new Date().toISOString(),
    model: "catalog-fallback",
    catalogCount: scored.length,
    imported: [...primary, ...deferred].slice(0, TARGET_IMPORTED_COUNT),
    unimported: [],
  };
}

/**
 * Returns S3-cached Gemini related books (both imported & unimported) for a novel.
 * Generates via Gemini and saves to S3 automatically on cache miss, or when `forceRegenerate` is true.
 */
export async function getOrGenerateRelatedBooks(
  rawNovelId: string,
  deps: RelatedBooksDeps,
  options?: { forceRegenerate?: boolean },
): Promise<{ result: CachedRelatedBooksResult; cached: boolean }> {
  const cleanNovelId = validateNovelId(rawNovelId);
  const force = Boolean(options?.forceRegenerate);

  const allNovels = await deps.getAllCatalogNovels();
  const existsInCatalog = allNovels.some((n) => n.id === cleanNovelId);
  if (!existsInCatalog) {
    throw new Error(`Novel "${cleanNovelId}" not found.`);
  }

  if (!force) {
    const mem = memoryCache.get(cleanNovelId);
    if (mem && Date.now() - mem.ts < MEMORY_CACHE_TTL_MS) {
      return {
        result: sanitizeResultAgainstCatalog(mem.data, allNovels),
        cached: true,
      };
    }

    const fromS3 = await readCacheFromS3(cleanNovelId, deps);
    if (fromS3) {
      const sanitized = sanitizeResultAgainstCatalog(fromS3, allNovels);
      setMemoryCache(cleanNovelId, sanitized);
      return { result: sanitized, cached: true };
    }
  }

  // Deduplicate concurrent generation calls for the same book (unless explicit regenerate)
  const inflightKey = force ? `${cleanNovelId}::regen` : cleanNovelId;
  const existingFlight = inFlightRequests.get(inflightKey);
  if (existingFlight) {
    const result = await existingFlight;
    return { result, cached: false };
  }

  const job = (async () => {
    const generated = await generateRelatedBooksWithGemini(
      cleanNovelId,
      allNovels,
      deps,
      { forceRegenerate: force },
    );
    try {
      await writeCacheToS3(cleanNovelId, generated, deps);
    } catch (err) {
      console.warn(
        `[RelatedBooks] Failed to write S3 cache for ${cleanNovelId}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
    setMemoryCache(cleanNovelId, generated);
    return generated;
  })();

  inFlightRequests.set(inflightKey, job);
  try {
    const result = await job;
    return { result, cached: false };
  } finally {
    inFlightRequests.delete(inflightKey);
  }
}

const MAX_CACHED_UNIMPORTED_PER_NOVEL = 60;

/**
 * Merges newly discovered unimported related books (from "Load More") into a novel's
 * persistent S3 + memory related-books cache so subsequent page loads and other users
 * immediately receive them without re-calling Gemini.
 */
export async function appendDiscoveredRelatedBooksToCache(
  rawNovelId: string,
  newBooks: GeminiRelatedUnimportedBook[],
  deps: RelatedBooksDeps,
): Promise<boolean> {
  if (!rawNovelId || !Array.isArray(newBooks) || newBooks.length === 0) {
    return false;
  }
  let cleanNovelId: string;
  try {
    cleanNovelId = validateNovelId(rawNovelId);
  } catch {
    return false;
  }

  try {
    const existing =
      memoryCache.get(cleanNovelId)?.data ||
      (await readCacheFromS3(cleanNovelId, deps));

    const base: CachedRelatedBooksResult = existing
      ? {
          ...existing,
          imported: [...existing.imported],
          unimported: [...existing.unimported],
        }
      : {
          version: CACHE_SCHEMA_VERSION,
          novelId: cleanNovelId,
          generatedAt: new Date().toISOString(),
          model: RELATED_BOOKS_MODEL,
          catalogCount: 0,
          imported: [],
          unimported: [],
        };

    const seenKeys = new Set<string>(
      base.unimported.map((b) => normalizeBookKey(b.title, b.author)),
    );
    const seenTitles = new Set<string>(
      base.unimported.map((b) => normalizeTitleOnly(b.title)),
    );

    let added = 0;
    for (const item of newBooks) {
      if (!item?.title || !item?.author) continue;
      if (base.unimported.length >= MAX_CACHED_UNIMPORTED_PER_NOVEL) break;
      const key = normalizeBookKey(item.title, item.author);
      const titleKey = normalizeTitleOnly(item.title);
      if (seenKeys.has(key) || (titleKey && seenTitles.has(titleKey))) continue;
      seenKeys.add(key);
      if (titleKey) seenTitles.add(titleKey);
      base.unimported.push({
        id: item.id,
        title: item.title,
        author: item.author,
        year: item.year || "",
        genre: item.genre || "Literature",
        blurb: item.blurb || `A related work by ${item.author}.`,
        reason: item.reason || item.genre || "Shared Themes",
      });
      added += 1;
    }

    if (added === 0) return false;

    await writeCacheToS3(cleanNovelId, base, deps);
    setMemoryCache(cleanNovelId, base);
    return true;
  } catch (err) {
    console.warn(
      `[RelatedBooks] Failed to merge discovered books into S3 cache for ${cleanNovelId}:`,
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}
