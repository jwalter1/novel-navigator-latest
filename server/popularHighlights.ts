import type { Express, RequestHandler } from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import crypto from "crypto";
import {
  normalizePlain,
  type PopularHighlight,
  type PopularHighlightMatchType,
} from "../src/lib/popularHighlightsMatcher.ts";
import { validateQuotationsAgainstCanonicalBook } from "./geminiHighlightsDiscovery.ts";
import { blockIfUnauthorizedAdaptation } from "./adaptationAccess.ts";

export interface PopularHighlightsRouteDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  requireAdminMiddleware: RequestHandler;
}

interface StoredPopularHighlightsDoc {
  novelId: string;
  updatedAt: number;
  highlights: PopularHighlight[];
}

export interface DiscoveredPopularQuote {
  quote: string;
  note?: string;
  highlightCount?: number;
  source?: string;
  chapterHint?: string;
  speakerHint?: string;
  chapterIndex?: number;
  sceneIndex?: number;
  dialogueIndex?: number;
}

export interface GroundingSourceItem {
  title: string;
  uri: string;
}

const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;
const MAX_HIGHLIGHTS_PER_BOOK = 500;
const MAX_DISCOVER_COUNT = 40;
const MAX_PASSAGE_DIGEST_CHARS = 120_000;
const CACHE_TTL_MS = 60_000;

const popularHighlightsCache = new Map<
  string,
  { expiresAt: number; doc: StoredPopularHighlightsDoc }
>();

function getS3Key(novelId: string): string {
  return `novels/${novelId}/popular_highlights.json`;
}

function isValidNovelId(novelId: string): boolean {
  return SAFE_NOVEL_ID_RE.test(novelId);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function readStreamToString(body: any): Promise<string> {
  if (!body) return "";
  if (typeof body.transformToString === "function") {
    return await body.transformToString("utf-8");
  }
  return await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    body.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    body.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    body.on("error", reject);
  });
}

function sanitizeVersion(value: unknown): "abridged" | "unabridged" {
  return value === "abridged" ? "abridged" : "unabridged";
}

function sanitizeMatchType(value: unknown): PopularHighlightMatchType {
  if (
    value === "exact" ||
    value === "normalized" ||
    value === "fuzzy" ||
    value === "manual"
  ) {
    return value;
  }
  return "manual";
}

function sanitizeHighlightInput(
  raw: any,
  novelId: string,
  now: number,
): PopularHighlight | null {
  if (!raw || typeof raw !== "object") return null;
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (text.length < 6 || text.length > 2500) return null;

  const chapterIndex = Number.isInteger(Number(raw.chapterIndex))
    ? Math.max(0, Math.min(10000, Number(raw.chapterIndex)))
    : 0;
  const sceneIndex = Number.isInteger(Number(raw.sceneIndex))
    ? Math.max(0, Math.min(10000, Number(raw.sceneIndex)))
    : 0;
  const dialogueIndex = Number.isInteger(Number(raw.dialogueIndex))
    ? Math.max(0, Math.min(100000, Number(raw.dialogueIndex)))
    : 0;

  const id =
    typeof raw.id === "string" && /^[a-zA-Z0-9_-]{4,120}$/.test(raw.id.trim())
      ? raw.id.trim()
      : `ph_${crypto.randomBytes(6).toString("hex")}`;

  const version = sanitizeVersion(raw.version);
  const chapterTitle =
    typeof raw.chapterTitle === "string" && raw.chapterTitle.trim()
      ? raw.chapterTitle.trim().slice(0, 200)
      : `Chapter ${chapterIndex + 1}`;
  const sceneTitle =
    typeof raw.sceneTitle === "string" && raw.sceneTitle.trim()
      ? raw.sceneTitle.trim().slice(0, 200)
      : `Scene ${sceneIndex + 1}`;

  const speakerId =
    typeof raw.speakerId === "string" && raw.speakerId.trim()
      ? raw.speakerId.trim().slice(0, 120)
      : undefined;
  const speakerName =
    typeof raw.speakerName === "string" && raw.speakerName.trim()
      ? raw.speakerName.trim().slice(0, 120)
      : undefined;

  const note =
    typeof raw.note === "string" && raw.note.trim()
      ? raw.note.trim().slice(0, 600)
      : undefined;
  const source =
    typeof raw.source === "string" && raw.source.trim()
      ? raw.source.trim().slice(0, 120)
      : undefined;

  const parsedCount = Number(raw.highlightCount);
  const highlightCount =
    Number.isFinite(parsedCount) && parsedCount > 0
      ? Math.min(50_000_000, Math.round(parsedCount))
      : undefined;

  const parsedScore = Number(raw.matchScore);
  const matchScore =
    Number.isFinite(parsedScore) && parsedScore >= 0 && parsedScore <= 1
      ? Number(parsedScore.toFixed(2))
      : undefined;

  const importedAt =
    Number.isFinite(Number(raw.importedAt)) && Number(raw.importedAt) > 0
      ? Number(raw.importedAt)
      : now;

  return {
    id,
    novelId,
    version,
    chapterIndex,
    sceneIndex,
    dialogueIndex,
    chapterTitle,
    sceneTitle,
    ...(speakerId ? { speakerId } : {}),
    ...(speakerName ? { speakerName } : {}),
    text,
    ...(note ? { note } : {}),
    ...(highlightCount !== undefined ? { highlightCount } : {}),
    ...(source ? { source } : {}),
    matchType: sanitizeMatchType(raw.matchType),
    ...(matchScore !== undefined ? { matchScore } : {}),
    importedAt,
    updatedAt: now,
  };
}

function dedupeHighlights(items: PopularHighlight[]): PopularHighlight[] {
  const seen = new Map<string, PopularHighlight>();
  for (const item of items) {
    const dedupeKey = `${item.version}::${item.chapterIndex}:${item.sceneIndex}:${item.dialogueIndex}::${normalizePlain(item.text).slice(0, 160)}`;
    if (!seen.has(dedupeKey)) {
      seen.set(dedupeKey, item);
    } else {
      // Keep the newer / richer record
      const prev = seen.get(dedupeKey)!;
      seen.set(dedupeKey, {
        ...prev,
        ...item,
        id: prev.id,
        note: item.note || prev.note,
        highlightCount: item.highlightCount ?? prev.highlightCount,
        source: item.source || prev.source,
      });
    }
  }
  return Array.from(seen.values())
    .sort(
      (a, b) =>
        a.chapterIndex - b.chapterIndex ||
        a.sceneIndex - b.sceneIndex ||
        a.dialogueIndex - b.dialogueIndex,
    )
    .slice(0, MAX_HIGHLIGHTS_PER_BOOK);
}

async function loadPopularHighlightsDoc(
  novelId: string,
  deps: PopularHighlightsRouteDeps,
  bypassCache = false,
): Promise<StoredPopularHighlightsDoc> {
  if (!bypassCache) {
    const cached = popularHighlightsCache.get(novelId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.doc;
    }
  }

  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!client || !bucket) {
    return { novelId, updatedAt: 0, highlights: [] };
  }

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: getS3Key(novelId),
      }),
    );
    const raw = await readStreamToString(res.Body);
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const list = Array.isArray(parsed?.highlights)
      ? parsed.highlights
          .map((item: any) => sanitizeHighlightInput(item, novelId, item?.importedAt || now))
          .filter(Boolean) as PopularHighlight[]
      : [];
    const doc: StoredPopularHighlightsDoc = {
      novelId,
      updatedAt: Number(parsed?.updatedAt) || now,
      highlights: list,
    };
    popularHighlightsCache.set(novelId, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      doc,
    });
    return doc;
  } catch (err: any) {
    const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || code === 404 || err?.$metadata?.httpStatusCode === 404) {
      const emptyDoc: StoredPopularHighlightsDoc = {
        novelId,
        updatedAt: 0,
        highlights: [],
      };
      popularHighlightsCache.set(novelId, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        doc: emptyDoc,
      });
      return emptyDoc;
    }
    throw err;
  }
}

async function savePopularHighlightsDoc(
  doc: StoredPopularHighlightsDoc,
  deps: PopularHighlightsRouteDeps,
): Promise<void> {
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (!client || !bucket) {
    throw new Error("S3 storage is not configured on the server.");
  }

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: getS3Key(doc.novelId),
      Body: JSON.stringify(doc, null, 2),
      ContentType: "application/json; charset=utf-8",
      CacheControl: "public, max-age=60",
    }),
  );

  popularHighlightsCache.set(doc.novelId, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    doc,
  });
}

function extractJsonArrayFromText(text: string): any[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Strip fenced markdown block if present
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.highlights)) return parsed.highlights;
    if (parsed && Array.isArray(parsed.quotes)) return parsed.quotes;
  } catch {
    // Try extracting the outermost JSON array
    const firstBracket = candidate.indexOf("[");
    const lastBracket = candidate.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      try {
        const sliced = JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
        if (Array.isArray(sliced)) return sliced;
      } catch {
        // Fall through
      }
    }
  }
  return [];
}

function normalizeDiscoveredQuotes(
  items: any[],
  fallbackSource: string,
  maxCount: number,
): DiscoveredPopularQuote[] {
  const seen = new Set<string>();
  const out: DiscoveredPopularQuote[] = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rawQuote = String(
      item.quote || item.text || item.passage || item.excerpt || "",
    ).trim();
    if (rawQuote.length < 8) continue;

    const norm = normalizePlain(rawQuote);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);

    const parsedCount = Number(
      item.highlightCount ?? item.highlighters ?? item.likes ?? item.count,
    );
    const chapterIndex = Number.isInteger(Number(item.chapterIndex))
      ? Number(item.chapterIndex)
      : undefined;
    const sceneIndex = Number.isInteger(Number(item.sceneIndex))
      ? Number(item.sceneIndex)
      : undefined;
    const dialogueIndex = Number.isInteger(Number(item.dialogueIndex))
      ? Number(item.dialogueIndex)
      : undefined;

    out.push({
      quote: rawQuote.slice(0, 1800),
      note:
        typeof item.note === "string" && item.note.trim()
          ? item.note.trim().slice(0, 500)
          : undefined,
      highlightCount:
        Number.isFinite(parsedCount) && parsedCount > 0
          ? Math.min(50_000_000, Math.round(parsedCount))
          : undefined,
      source:
        typeof item.source === "string" && item.source.trim()
          ? item.source.trim().slice(0, 100)
          : fallbackSource,
      chapterHint:
        typeof item.chapterHint === "string" && item.chapterHint.trim()
          ? item.chapterHint.trim().slice(0, 140)
          : undefined,
      speakerHint:
        typeof item.speakerHint === "string" && item.speakerHint.trim()
          ? item.speakerHint.trim().slice(0, 100)
          : typeof item.speaker === "string" && item.speaker.trim()
            ? item.speaker.trim().slice(0, 100)
            : undefined,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
    });

    if (out.length >= maxCount) break;
  }

  return out;
}

export function registerPopularHighlightsRoutes(
  app: Express,
  deps: PopularHighlightsRouteDeps,
): void {
  // Public read: fetch popular highlights for a book (optionally filtered by edition)
  app.get("/api/novels/:novelId/popular-highlights", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!isValidNovelId(novelId)) {
      return res.status(400).json({ error: "Invalid novelId" });
    }

    const { blocked, isAdaptation } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      { getS3Client: deps.getS3Client, getS3Bucket: deps.getS3Bucket },
    );
    if (blocked) return;

    const versionFilter =
      req.query.version === "abridged" || req.query.version === "unabridged"
        ? req.query.version
        : null;

    try {
      const doc = await loadPopularHighlightsDoc(novelId, deps);
      const highlights = versionFilter
        ? doc.highlights.filter((h) => h.version === versionFilter)
        : doc.highlights;
      res.setHeader(
        "Cache-Control",
        isAdaptation ? "private, no-store" : "public, max-age=30",
      );
      if (isAdaptation) {
        res.setHeader("Vary", "Authorization");
      }
      return res.json({
        novelId,
        updatedAt: doc.updatedAt,
        highlights,
      });
    } catch (error: any) {
      console.error(`[PopularHighlights] Failed to load for ${novelId}:`, error);
      return res
        .status(500)
        .json({ error: "Failed to load popular highlights" });
    }
  });

  // Admin: find popular highlights on the web using Gemini + Google Search grounding,
  // validate quotations against the canonical book in a second Gemini call, and cache in S3 unless regenerated
  app.post(
    "/api/admin/novels/:novelId/popular-highlights/discover",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!isValidNovelId(novelId)) {
        return res.status(400).json({ error: "Invalid novelId" });
      }

      const title = String(req.body?.title || "").trim().slice(0, 200);
      const author = String(req.body?.author || "").trim().slice(0, 160);
      const translatedBy = String(req.body?.translatedBy || "").trim().slice(0, 160);
      const wikidataId = String(req.body?.wikidataId || "").trim().slice(0, 32);
      const openLibraryWorkId = String(req.body?.openLibraryWorkId || "").trim().slice(0, 32);
      const focus = String(req.body?.focus || "").trim().slice(0, 240);
      const regenerate = Boolean(req.body?.regenerate);
      const requestedCount = Number(req.body?.count);
      const count = Number.isFinite(requestedCount)
        ? Math.max(5, Math.min(MAX_DISCOVER_COUNT, Math.round(requestedCount)))
        : 20;

      if (!title) {
        return res.status(400).json({ error: "Missing book title" });
      }

      const discoverHash = crypto
        .createHash("sha256")
        .update(
          JSON.stringify({
            v: 2,
            novelId,
            title: title.toLowerCase(),
            author: author.toLowerCase(),
            translatedBy: translatedBy.toLowerCase(),
            wikidataId,
            openLibraryWorkId,
            focus: focus.toLowerCase(),
            count,
          }),
        )
        .digest("hex")
        .slice(0, 20);
      const s3DiscoverKey = `novels/${novelId}/popular_highlights_web_cache/${discoverHash}.json`;
      const s3Client = deps.getS3Client();
      const s3Bucket = deps.getS3Bucket();

      if (!regenerate && s3Client && s3Bucket) {
        try {
          const cachedRes = await s3Client.send(
            new GetObjectCommand({ Bucket: s3Bucket, Key: s3DiscoverKey }),
          );
          const cachedText = await readStreamToString(cachedRes.Body);
          const cachedPayload = JSON.parse(cachedText);
          if (
            cachedPayload &&
            cachedPayload.version === 2 &&
            Array.isArray(cachedPayload.candidates) &&
            cachedPayload.candidates.length > 0
          ) {
            return res.json({
              success: true,
              mode: "web",
              cached: true,
              generatedAt: cachedPayload.generatedAt,
              validation: cachedPayload.validation,
              candidates: cachedPayload.candidates,
              sources: Array.isArray(cachedPayload.sources) ? cachedPayload.sources : [],
            });
          }
        } catch (err: any) {
          const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
          if (code !== "NoSuchKey" && code !== 404 && err?.$metadata?.httpStatusCode !== 404) {
            console.warn(`[PopularHighlights] S3 web cache read failed for ${novelId}:`, err?.message || err);
          }
        }
      }

      const ai = deps.getGenAI();
      if (!ai) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message: "GEMINI_API_KEY is missing on the server.",
        });
      }

      const prompt = `Search the web (including Goodreads Quotes, Kindle Popular Highlights, Wikiquote, LitCharts, and SparkNotes) for the ${count} most famous, widely highlighted, verbatim quotes from the book "${title}"${author ? ` by ${author}` : ""}${translatedBy ? ` (translated by ${translatedBy})` : ""}.${
        focus ? `\nAdditional editorial focus requested by curator: ${focus}` : ""
      }

CRITICAL RULES:
1. Every "quote" MUST be verbatim original wording from the book (do NOT paraphrase, modernize, or invent wording). Keep each quote 1 to 3 sentences so it matches cleanly inside a single passage.
2. Prefer the genuinely most-highlighted, iconic opening lines, turning points, aphorisms, and memorable dialogue lines from across the entire book.
3. For "highlightCount", include the approximate reader/like/highlighter count ONLY if visibly reported by a web source (otherwise omit or set null — never fabricate huge random numbers).
4. For "note", write a crisp 1-sentence literary note explaining why readers love highlighting this passage.
5. Return ONLY a JSON array (inside a \`\`\`json code block) of objects with fields:
   - "quote": string (verbatim passage from the book)
   - "note": string (brief 1-sentence explanation of its resonance)
   - "speakerHint": string (character name or "Narrator")
   - "chapterHint": string (chapter or act/scene name if known)
   - "source": string (e.g. "Goodreads / Web", "Kindle Popular Highlights", "Wikiquote")
   - "highlightCount": number | null`;

      try {
        const response = await ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const rawText = response.text || "";
        let parsedItems = extractJsonArrayFromText(rawText);

        // Extract safe web grounding sources for transparency in Admin UI
        const groundingChunks =
          (response.candidates?.[0] as any)?.groundingMetadata
            ?.groundingChunks || [];
        const sourcesMap = new Map<string, GroundingSourceItem>();
        for (const chunk of groundingChunks) {
          const uri = String(chunk?.web?.uri || "").trim();
          if (uri && isSafeHttpUrl(uri) && !sourcesMap.has(uri)) {
            sourcesMap.set(uri, {
              uri,
              title: String(chunk?.web?.title || uri).trim().slice(0, 160),
            });
          }
        }

        // If grounded response wasn't valid JSON (rare formatting drift), convert it cleanly to JSON
        if (parsedItems.length === 0 && rawText.trim().length > 20) {
          const repairRes = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: `Extract the verbatim book quotes from the text below into a JSON array matching the schema.\n\n${rawText.slice(0, 24000)}`,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    quote: { type: Type.STRING },
                    note: { type: Type.STRING },
                    speakerHint: { type: Type.STRING },
                    chapterHint: { type: Type.STRING },
                    source: { type: Type.STRING },
                    highlightCount: { type: Type.NUMBER },
                  },
                  required: ["quote"],
                },
              },
            },
          });
          parsedItems = extractJsonArrayFromText(repairRes.text || "");
        }

        const rawCandidates = normalizeDiscoveredQuotes(
          parsedItems,
          "Web Discovery",
          Math.min(MAX_DISCOVER_COUNT, count + 5),
        );

        // Second Gemini call: validate quotations against the canonical book
        const indexedCandidates = rawCandidates.map((c, idx) => ({
          ...c,
          id: `web-hl-${idx}`,
          speaker: c.speakerHint,
        }));
        const validationResult = await validateQuotationsAgainstCanonicalBook({
          ai,
          book: {
            novelId,
            bookTitle: title,
            ...(author ? { author } : {}),
            ...(translatedBy ? { translatedBy } : {}),
            ...(wikidataId ? { wikidataId } : {}),
            ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
          },
          candidates: indexedCandidates,
        });

        const verifiedCandidates: DiscoveredPopularQuote[] = validationResult.verified
          .slice(0, count)
          .map(({ id: _id, speaker: _speaker, validationConfidence: _vc, validationNote: _vn, ...rest }) => rest);
        const sources = Array.from(sourcesMap.values()).slice(0, 12);
        const generatedAt = new Date().toISOString();

        if (s3Client && s3Bucket && verifiedCandidates.length > 0) {
          try {
            await s3Client.send(
              new PutObjectCommand({
                Bucket: s3Bucket,
                Key: s3DiscoverKey,
                Body: JSON.stringify(
                  {
                    version: 2,
                    novelId,
                    generatedAt,
                    validation: validationResult.summary,
                    candidates: verifiedCandidates,
                    sources,
                  },
                  null,
                  2,
                ),
                ContentType: "application/json; charset=utf-8",
                CacheControl: "private, max-age=3600",
              }),
            );
          } catch (cacheErr: any) {
            console.warn(`[PopularHighlights] S3 web cache write failed for ${novelId}:`, cacheErr?.message || cacheErr);
          }
        }

        return res.json({
          success: true,
          mode: "web",
          cached: false,
          generatedAt,
          validation: validationResult.summary,
          candidates: verifiedCandidates,
          sources,
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] Web discovery failed for ${novelId}:`, error);
        return res.status(500).json({
          error: "Failed to find popular highlights on the web",
          message: error?.message || "Unknown Gemini error",
        });
      }
    },
  );

  // Admin: generate curated popular highlights directly from the book's actual passages
  app.post(
    "/api/admin/novels/:novelId/popular-highlights/generate",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!isValidNovelId(novelId)) {
        return res.status(400).json({ error: "Invalid novelId" });
      }

      const title = String(req.body?.title || "").trim().slice(0, 200);
      const author = String(req.body?.author || "").trim().slice(0, 160);
      const focus = String(req.body?.focus || "").trim().slice(0, 240);
      const version = sanitizeVersion(req.body?.version);
      const passageDigest = String(req.body?.passageDigest || "").slice(
        0,
        MAX_PASSAGE_DIGEST_CHARS,
      );
      const requestedCount = Number(req.body?.count);
      const count = Number.isFinite(requestedCount)
        ? Math.max(5, Math.min(MAX_DISCOVER_COUNT, Math.round(requestedCount)))
        : 20;

      if (!title || passageDigest.trim().length < 40) {
        return res.status(400).json({
          error: "Missing book title or passage text to generate highlights from",
        });
      }

      const ai = deps.getGenAI();
      if (!ai) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message: "GEMINI_API_KEY is missing on the server.",
        });
      }

      const prompt = `You are a literary curator selecting the ${count} most highlight-worthy, memorable, and quotable passages from "${title}"${author ? ` by ${author}` : ""} (${version} edition).${
        focus ? `\nCuratorial focus: ${focus}` : ""
      }

Below is a structured excerpt of the book's passages, each tagged with its exact coordinate [chapterIndex:sceneIndex:dialogueIndex] and speaker.

CRITICAL RULES:
1. Every "quote" MUST be copied VERBATIM (exact characters, exact spelling) as a contiguous substring from one of the tagged passages below. Never paraphrase or merge two separate passages.
2. Spread your selections naturally across the arc of the book (opening, key turning points, emotional peaks, philosophical insights, memorable wit, and ending).
3. Keep each highlight punchy and readable (typically 1 to 2 sentences, 40–280 characters).
4. Include the exact integer "chapterIndex", "sceneIndex", and "dialogueIndex" from the passage tag [c:s:d] where you copied the quote.
5. For "note", write a concise 1-sentence literary note explaining why readers resonate with and highlight this passage.

BOOK PASSAGES:
${passageDigest}`;

      try {
        const response = await ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  quote: { type: Type.STRING },
                  note: { type: Type.STRING },
                  speakerHint: { type: Type.STRING },
                  chapterHint: { type: Type.STRING },
                  chapterIndex: { type: Type.INTEGER },
                  sceneIndex: { type: Type.INTEGER },
                  dialogueIndex: { type: Type.INTEGER },
                },
                required: [
                  "quote",
                  "note",
                  "chapterIndex",
                  "sceneIndex",
                  "dialogueIndex",
                ],
              },
            },
          },
        });

        const parsedItems = extractJsonArrayFromText(response.text || "");
        const candidates = normalizeDiscoveredQuotes(
          parsedItems,
          "AI Curated",
          count,
        );

        return res.json({
          success: true,
          mode: "generate",
          candidates,
          sources: [],
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] AI generation failed for ${novelId}:`, error);
        return res.status(500).json({
          error: "Failed to generate popular highlights",
          message: error?.message || "Unknown Gemini error",
        });
      }
    },
  );

  // Admin: import (merge or replace) popular highlights into S3 for a book
  app.post(
    "/api/admin/novels/:novelId/popular-highlights",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!isValidNovelId(novelId)) {
        return res.status(400).json({ error: "Invalid novelId" });
      }

      const mode = req.body?.mode === "replace" ? "replace" : "merge";
      const versionScope =
        req.body?.version === "abridged" || req.body?.version === "unabridged"
          ? (req.body.version as "abridged" | "unabridged")
          : null;
      const incomingRaw = Array.isArray(req.body?.highlights)
        ? req.body.highlights
        : null;

      if (!incomingRaw) {
        return res.status(400).json({ error: "Missing highlights array" });
      }
      if (incomingRaw.length > MAX_HIGHLIGHTS_PER_BOOK) {
        return res.status(400).json({
          error: `Maximum ${MAX_HIGHLIGHTS_PER_BOOK} highlights per import`,
        });
      }

      const now = Date.now();
      const sanitizedIncoming = incomingRaw
        .map((item: any) =>
          sanitizeHighlightInput(
            {
              ...item,
              version: item?.version || versionScope || "unabridged",
            },
            novelId,
            now,
          ),
        )
        .filter(Boolean) as PopularHighlight[];

      if (sanitizedIncoming.length === 0 && mode === "merge") {
        return res.status(400).json({ error: "No valid highlights provided" });
      }

      try {
        const existingDoc = await loadPopularHighlightsDoc(novelId, deps, true);
        let nextList: PopularHighlight[];

        if (mode === "replace") {
          if (versionScope) {
            // Only replace highlights for the target edition; preserve the other edition
            const otherEdition = existingDoc.highlights.filter(
              (h) => h.version !== versionScope,
            );
            nextList = dedupeHighlights([...otherEdition, ...sanitizedIncoming]);
          } else {
            nextList = dedupeHighlights(sanitizedIncoming);
          }
        } else {
          nextList = dedupeHighlights([
            ...existingDoc.highlights,
            ...sanitizedIncoming,
          ]);
        }

        const nextDoc: StoredPopularHighlightsDoc = {
          novelId,
          updatedAt: now,
          highlights: nextList,
        };

        await savePopularHighlightsDoc(nextDoc, deps);

        return res.json({
          success: true,
          importedCount: sanitizedIncoming.length,
          totalCount: nextList.length,
          updatedAt: now,
          highlights: nextList,
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] Failed to save for ${novelId}:`, error);
        return res.status(500).json({
          error: "Failed to save popular highlights",
          message: error?.message || "Unknown storage error",
        });
      }
    },
  );

  // Admin: update a single popular highlight's note, highlightCount, source, or text
  app.patch(
    "/api/admin/novels/:novelId/popular-highlights/:highlightId",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      const highlightId = String(req.params.highlightId || "").trim();
      if (!isValidNovelId(novelId) || !/^[a-zA-Z0-9_-]{4,120}$/.test(highlightId)) {
        return res.status(400).json({ error: "Invalid novelId or highlightId" });
      }

      try {
        const existingDoc = await loadPopularHighlightsDoc(novelId, deps, true);
        const idx = existingDoc.highlights.findIndex((h) => h.id === highlightId);
        if (idx === -1) {
          return res.status(404).json({ error: "Popular highlight not found" });
        }

        const current = existingDoc.highlights[idx];
        const now = Date.now();
        const updated = sanitizeHighlightInput(
          {
            ...current,
            text:
              typeof req.body?.text === "string" && req.body.text.trim()
                ? req.body.text.trim()
                : current.text,
            note:
              req.body?.note !== undefined
                ? typeof req.body.note === "string"
                  ? req.body.note.trim()
                  : ""
                : current.note,
            source:
              req.body?.source !== undefined
                ? typeof req.body.source === "string"
                  ? req.body.source.trim()
                  : ""
                : current.source,
            highlightCount:
              req.body?.highlightCount !== undefined
                ? req.body.highlightCount
                : current.highlightCount,
            id: current.id,
            importedAt: current.importedAt,
          },
          novelId,
          now,
        );

        if (!updated) {
          return res.status(400).json({ error: "Invalid highlight fields" });
        }

        const nextHighlights = [...existingDoc.highlights];
        nextHighlights[idx] = updated;

        const nextDoc: StoredPopularHighlightsDoc = {
          novelId,
          updatedAt: now,
          highlights: nextHighlights,
        };
        await savePopularHighlightsDoc(nextDoc, deps);

        return res.json({
          success: true,
          highlight: updated,
          highlights: nextHighlights,
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] Failed to update ${highlightId}:`, error);
        return res.status(500).json({ error: "Failed to update highlight" });
      }
    },
  );

  // Admin: delete a single popular highlight
  app.delete(
    "/api/admin/novels/:novelId/popular-highlights/:highlightId",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      const highlightId = String(req.params.highlightId || "").trim();
      if (!isValidNovelId(novelId) || !/^[a-zA-Z0-9_-]{4,120}$/.test(highlightId)) {
        return res.status(400).json({ error: "Invalid novelId or highlightId" });
      }

      try {
        const existingDoc = await loadPopularHighlightsDoc(novelId, deps, true);
        const nextHighlights = existingDoc.highlights.filter(
          (h) => h.id !== highlightId,
        );
        const now = Date.now();
        const nextDoc: StoredPopularHighlightsDoc = {
          novelId,
          updatedAt: now,
          highlights: nextHighlights,
        };
        await savePopularHighlightsDoc(nextDoc, deps);
        return res.json({
          success: true,
          highlights: nextHighlights,
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] Failed to delete ${highlightId}:`, error);
        return res.status(500).json({ error: "Failed to delete highlight" });
      }
    },
  );

  // Admin: clear popular highlights (for an edition or entire book)
  app.delete(
    "/api/admin/novels/:novelId/popular-highlights",
    deps.requireAdminMiddleware,
    async (req, res) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!isValidNovelId(novelId)) {
        return res.status(400).json({ error: "Invalid novelId" });
      }

      const versionScope =
        req.query.version === "abridged" || req.query.version === "unabridged"
          ? (req.query.version as "abridged" | "unabridged")
          : null;

      try {
        const existingDoc = await loadPopularHighlightsDoc(novelId, deps, true);
        const nextHighlights = versionScope
          ? existingDoc.highlights.filter((h) => h.version !== versionScope)
          : [];
        const now = Date.now();
        const nextDoc: StoredPopularHighlightsDoc = {
          novelId,
          updatedAt: now,
          highlights: nextHighlights,
        };
        await savePopularHighlightsDoc(nextDoc, deps);
        return res.json({
          success: true,
          highlights: nextHighlights,
        });
      } catch (error: any) {
        console.error(`[PopularHighlights] Failed to clear for ${novelId}:`, error);
        return res.status(500).json({ error: "Failed to clear highlights" });
      }
    },
  );
}
