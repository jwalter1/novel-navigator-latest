import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Chapter, Character } from "../src/types.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
} from "../src/lib/workAuthorityId.ts";
import { withApiCostContext } from "./apiCostTracker.ts";

const DISCOVERY_MODEL = "gemini-4-hydrogen";
const VALIDATION_MODEL = "gemini-4-hydrogen";
const S3_CACHE_PREFIX = "highlights-discover-cache";
const CACHE_SCHEMA_VERSION = 4;
const MEMORY_CACHE_TTL_MS = 30 * 60 * 1000;
const MEMORY_CACHE_MAX = 300;

export interface CanonicalBookContext {
  novelId?: string;
  bookTitle: string;
  author?: string;
  translatedBy?: string;
  year?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  description?: string;
}

export interface StoredPassageCandidate {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  speaker?: string;
  matchedText: string;
  similarity?: number;
  version?: string;
  source?: "lexical" | "embedding";
}

export interface GroundingSourceLink {
  title: string;
  uri: string;
}

export interface VerifiedPassageLocation {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  matchedText: string;
  similarity?: number;
  version?: string;
}

export interface DiscoveredHighlightItem {
  id: string;
  quote: string;
  speaker: string;
  chapterHint: string;
  insight: string;
  tags: string[];
  validationConfidence?: "high" | "medium";
  validationNote?: string;
  verifiedPassage?: VerifiedPassageLocation;
  semanticMatch?: any;
}

export interface RejectedQuotationSummary {
  quote: string;
  reason: string;
}

export interface QuotationValidationSummary {
  validatedAt: string;
  model: string;
  totalCandidates: number;
  verifiedCount: number;
  snappedToBookCount: number;
  rejectedCount: number;
  rejectedSample: RejectedQuotationSummary[];
}

export interface CachedHighlightsDiscoveryResult {
  version: number;
  cacheKey: string;
  novelId?: string;
  bookTitle: string;
  author?: string;
  translatedBy?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  editionVersion?: "abridged" | "unabridged";
  promptUsed: string;
  requestedCount: number;
  generatedAt: string;
  model: string;
  groundingSources?: GroundingSourceLink[];
  validation: QuotationValidationSummary;
  highlights: DiscoveredHighlightItem[];
}

export interface DiscoverPopularHighlightsRequest {
  book: CanonicalBookContext;
  editionVersion?: "abridged" | "unabridged";
  customPrompt?: string;
  count: number;
  existingQuotes?: string[];
  regenerate?: boolean;
}

export interface LoadedNovelEditionData {
  version: "abridged" | "unabridged";
  chapters: Chapter[];
  characters: Record<string, Character>;
}

export interface HighlightsDiscoveryDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  withRetry: <T>(fn: () => Promise<T>) => Promise<T>;
  loadNovelEditionData?: (
    novelId: string,
    version?: "abridged" | "unabridged",
  ) => Promise<LoadedNovelEditionData | null>;
  retrieveCandidatePassagesByEmbeddings?: (params: {
    novelId: string;
    version?: "abridged" | "unabridged";
    quotes: Array<{ id: string; quote: string; chapterHint?: string }>;
    topK?: number;
    minSimilarity?: number;
  }) => Promise<Record<string, StoredPassageCandidate[]>>;
  matchQuotesByEmbeddings?: (params: {
    novelId: string;
    version?: "abridged" | "unabridged";
    quotes: Array<{ id: string; quote: string; chapterHint?: string }>;
  }) => Promise<Record<string, any>>;
}

interface EditionAnchors {
  chapterTitles: string[];
  characterNames: string[];
  openingExcerpt: string;
  resolvedVersion: "abridged" | "unabridged";
}

const STOP_WORDS = new Set([
  "the", "and", "that", "this", "with", "from", "have", "were", "been",
  "they", "their", "them", "what", "when", "where", "which", "while",
  "will", "would", "could", "should", "into", "onto", "upon", "about",
  "there", "here", "than", "then", "your", "ours", "ourselves", "just",
  "more", "most", "some", "such", "only", "very", "much", "also", "like",
  "even", "over", "under", "again", "after", "before", "because", "through",
  "shall", "must", "might", "said", "says",
]);

const memoryCache = new Map<
  string,
  { ts: number; data: CachedHighlightsDiscoveryResult }
>();
const inFlightRequests = new Map<
  string,
  Promise<CachedHighlightsDiscoveryResult>
>();

function sanitizeScopeSegment(raw: string): string {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
  return cleaned || "book";
}

function normalizePromptForCache(prompt: string): string {
  return String(prompt || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function buildCacheCoordinates(params: {
  book: CanonicalBookContext;
  editionVersion?: "abridged" | "unabridged";
  promptUsed: string;
  count: number;
}): { scope: string; hash: string; cacheKey: string; s3Key: string } {
  const scope = params.book.novelId
    ? sanitizeScopeSegment(params.book.novelId)
    : sanitizeScopeSegment(`${params.book.bookTitle}-${params.book.author || ""}`);

  const fingerprint = JSON.stringify({
    v: CACHE_SCHEMA_VERSION,
    scope,
    title: params.book.bookTitle.trim().toLowerCase(),
    author: (params.book.author || "").trim().toLowerCase(),
    translatedBy: (params.book.translatedBy || "").trim().toLowerCase(),
    wikidataId: normalizeWikidataId(params.book.wikidataId) || "",
    openLibraryWorkId: normalizeOpenLibraryWorkId(params.book.openLibraryWorkId) || "",
    editionVersion: params.editionVersion || "unabridged",
    prompt: normalizePromptForCache(params.promptUsed),
    count: params.count,
  });

  const hash = crypto
    .createHash("sha256")
    .update(fingerprint)
    .digest("hex")
    .slice(0, 20);
  const cacheKey = `${scope}/${hash}`;
  const s3Key = `${S3_CACHE_PREFIX}/${scope}/${hash}.json`;
  return { scope, hash, cacheKey, s3Key };
}

function resolveLocalCachePath(scope: string, hash: string): string {
  const baseDir = path.resolve(process.cwd(), "s3_local", S3_CACHE_PREFIX);
  const target = path.resolve(baseDir, scope, `${hash}.json`);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid highlights discovery cache path.");
  }
  return target;
}

async function readStreamToString(body: any): Promise<string> {
  if (!body) return "";
  if (typeof body.transformToString === "function") {
    return await body.transformToString("utf-8");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Buffer | Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8");
}

function isValidCachedResult(
  raw: any,
): raw is CachedHighlightsDiscoveryResult {
  return Boolean(
    raw &&
      typeof raw === "object" &&
      raw.version === CACHE_SCHEMA_VERSION &&
      typeof raw.bookTitle === "string" &&
      typeof raw.promptUsed === "string" &&
      typeof raw.generatedAt === "string" &&
      Array.isArray(raw.highlights) &&
      raw.highlights.length > 0 &&
      raw.validation &&
      typeof raw.validation.verifiedCount === "number",
  );
}

async function readCachedResult(
  coords: { scope: string; hash: string; cacheKey: string; s3Key: string },
  deps: Pick<HighlightsDiscoveryDeps, "getS3Client" | "getS3Bucket">,
): Promise<CachedHighlightsDiscoveryResult | null> {
  const mem = memoryCache.get(coords.cacheKey);
  if (mem && Date.now() - mem.ts < MEMORY_CACHE_TTL_MS) {
    return mem.data;
  }

  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    try {
      const resp = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: coords.s3Key }),
      );
      const rawText = await readStreamToString(resp.Body);
      const parsed = JSON.parse(rawText);
      if (isValidCachedResult(parsed)) {
        setMemoryCache(coords.cacheKey, parsed);
        return parsed;
      }
    } catch (err: any) {
      const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
      if (code !== "NoSuchKey" && code !== 404 && err?.$metadata?.httpStatusCode !== 404) {
        console.warn(
          `[HighlightsCache] S3 read error for ${coords.s3Key}:`,
          err?.message || err,
        );
      }
    }
    return null;
  }

  try {
    const localPath = resolveLocalCachePath(coords.scope, coords.hash);
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, "utf8"));
      if (isValidCachedResult(parsed)) {
        setMemoryCache(coords.cacheKey, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore local cache read errors
  }
  return null;
}

async function writeCachedResult(
  coords: { scope: string; hash: string; cacheKey: string; s3Key: string },
  payload: CachedHighlightsDiscoveryResult,
  deps: Pick<HighlightsDiscoveryDeps, "getS3Client" | "getS3Bucket">,
): Promise<void> {
  setMemoryCache(coords.cacheKey, payload);
  const serialized = JSON.stringify(payload, null, 2);

  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: coords.s3Key,
          Body: serialized,
          ContentType: "application/json; charset=utf-8",
          CacheControl: "private, max-age=3600",
        }),
      );
      return;
    } catch (err: any) {
      console.warn(
        `[HighlightsCache] S3 write failed for ${coords.s3Key}:`,
        err?.message || err,
      );
    }
  }

  try {
    const localPath = resolveLocalCachePath(coords.scope, coords.hash);
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    fs.writeFileSync(localPath, serialized, "utf8");
  } catch (err: any) {
    console.warn(
      `[HighlightsCache] Local cache write failed for ${coords.cacheKey}:`,
      err?.message || err,
    );
  }
}

function setMemoryCache(
  key: string,
  data: CachedHighlightsDiscoveryResult,
): void {
  if (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, { ts: Date.now(), data });
}

function formatCanonicalBookBlock(book: CanonicalBookContext): string {
  const lines: string[] = [
    `Canonical Title: "${book.bookTitle}"`,
  ];
  if (book.author) lines.push(`Canonical Author: ${book.author}`);
  if (book.year) lines.push(`Original Publication Year: ${book.year}`);
  if (book.translatedBy) lines.push(`Reader Edition Translation: Translated by ${book.translatedBy}`);
  const qid = normalizeWikidataId(book.wikidataId);
  if (qid) lines.push(`Wikidata Canonical Work ID: ${qid} (https://www.wikidata.org/wiki/${qid})`);
  const olId = normalizeOpenLibraryWorkId(book.openLibraryWorkId);
  if (olId) lines.push(`Open Library Canonical Work ID: ${olId} (https://openlibrary.org/works/${olId})`);
  if (book.description) {
    lines.push(`Canonical Work Summary: ${book.description.trim().slice(0, 320)}`);
  }
  return lines.join("\n");
}

function buildEditionAnchors(data: LoadedNovelEditionData): EditionAnchors {
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  const allTitles = chapters.map((ch, idx) => {
    const t = typeof ch?.title === "string" && ch.title.trim() ? ch.title.trim() : `Chapter ${idx + 1}`;
    return `${idx + 1}. ${t.slice(0, 90)}`;
  });

  let chapterTitles: string[];
  if (allTitles.length <= 60) {
    chapterTitles = allTitles;
  } else {
    const first = allTitles.slice(0, 25);
    const last = allTitles.slice(-15);
    const middlePool = allTitles.slice(25, -15);
    const middle: string[] = [];
    const step = Math.max(1, middlePool.length / 20);
    for (let i = 0; i < middlePool.length && middle.length < 20; i += step) {
      middle.push(middlePool[Math.floor(i)]);
    }
    chapterTitles = [...first, "...", ...middle, "...", ...last];
  }

  const charList = Object.values(data.characters || {})
    .filter((c): c is Character => Boolean(c && typeof c.name === "string" && c.name.trim()))
    .sort((a, b) => Number(Boolean(b.isMain)) - Number(Boolean(a.isMain)));
  const characterNames = Array.from(
    new Set(charList.map((c) => c.name.trim().slice(0, 60))),
  ).slice(0, 35);

  const openingLines: string[] = [];
  let charBudget = 0;
  for (let cIdx = 0; cIdx < Math.min(2, chapters.length) && charBudget < 420; cIdx++) {
    const scenes = chapters[cIdx]?.scenes || [];
    for (const sc of scenes) {
      if (sc?.id?.endsWith("-intro")) continue;
      for (const line of sc?.dialogue || []) {
        const text = typeof line?.text === "string" ? line.text.trim() : "";
        if (text.length < 30) continue;
        openingLines.push(text.slice(0, 220));
        charBudget += text.length;
        if (openingLines.length >= 3 || charBudget >= 420) break;
      }
      if (openingLines.length >= 3 || charBudget >= 420) break;
    }
  }

  return {
    chapterTitles,
    characterNames,
    openingExcerpt: openingLines.join(" ").slice(0, 460),
    resolvedVersion: data.version,
  };
}

function formatEditionAnchorsBlock(anchors: EditionAnchors): string {
  const parts: string[] = [
    `STORED READER EDITION ANCHORS (${anchors.resolvedVersion} edition):`,
  ];
  if (anchors.characterNames.length > 0) {
    parts.push(
      `Exact Character Names / Transliterations in this edition: ${anchors.characterNames.join(", ")}`,
    );
  }
  if (anchors.openingExcerpt) {
    parts.push(
      `Opening Prose Sample (mirror this exact translation voice, spelling, and punctuation): "${anchors.openingExcerpt}"`,
    );
  }
  if (anchors.chapterTitles.length > 0) {
    parts.push(
      `Exact Chapter Titles in this edition (choose "chapterHint" from these when applicable):\n${anchors.chapterTitles.join(" | ")}`,
    );
  }
  return parts.join("\n");
}

function cleanQuoteText(raw: string): string {
  return raw
    .trim()
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
}

function normalizeForLexicalMatch(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, " ")
    .replace(/[^a-z0-9'\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeContentWords(normText: string): string[] {
  return normText
    .split(" ")
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function extractVerbatimSpanFromPassage(
  passageText: string,
  targetQuote: string,
): string {
  const cleanPassage = passageText.trim();
  const cleanTarget = cleanQuoteText(targetQuote);
  if (!cleanTarget) return cleanPassage;

  // Direct case-insensitive substring check first
  const lowerPassage = cleanPassage.toLowerCase();
  const lowerTarget = cleanTarget.toLowerCase();
  const directIdx = lowerPassage.indexOf(lowerTarget);
  if (directIdx !== -1) {
    return cleanPassage.slice(directIdx, directIdx + cleanTarget.length).trim();
  }

  // Normalized index mapping back to original passage characters
  const indexMap: number[] = [];
  let normPassage = "";
  let prevSpace = true;
  for (let i = 0; i < cleanPassage.length; i++) {
    const ch = cleanPassage[i].toLowerCase();
    const mapped =
      ch === "’" || ch === "‘" || ch === "`" || ch === "´"
        ? "'"
        : /[a-z0-9']/.test(ch)
          ? ch
          : " ";
    if (mapped === " ") {
      if (!prevSpace) {
        normPassage += " ";
        indexMap.push(i);
        prevSpace = true;
      }
    } else {
      normPassage += mapped;
      indexMap.push(i);
      prevSpace = false;
    }
  }
  normPassage = normPassage.trimEnd();

  const normTarget = normalizeForLexicalMatch(cleanTarget);
  if (normTarget.length >= 12) {
    const normIdx = normPassage.indexOf(normTarget);
    if (normIdx !== -1) {
      const startOrig = indexMap[normIdx] ?? 0;
      const endNormIdx = Math.min(indexMap.length - 1, normIdx + normTarget.length - 1);
      let endOrig = (indexMap[endNormIdx] ?? cleanPassage.length - 1) + 1;
      while (endOrig < cleanPassage.length && /[.,!?;:'"”’)\]]/.test(cleanPassage[endOrig])) {
        endOrig += 1;
      }
      const extracted = cleanPassage.slice(startOrig, endOrig).trim();
      if (extracted.length >= 8) return extracted;
    }
  }

  return cleanPassage.length <= 500 ? cleanPassage : cleanTarget;
}

/**
 * Fast in-memory lexical + bigram search over the loaded chapters to find top
 * candidate stored passages for a quote (handles exact matches and works even
 * when vector embeddings are unavailable for an edition).
 */
function findLexicalCandidatePassages(
  edition: LoadedNovelEditionData,
  quote: string,
  chapterHint?: string,
  topK = 3,
): StoredPassageCandidate[] {
  const normQuote = normalizeForLexicalMatch(quote);
  if (normQuote.length < 8) return [];

  const quoteTokens = tokenizeContentWords(normQuote);
  const uniqueQuoteTokens = new Set(quoteTokens);
  const quoteBigrams = new Set<string>();
  for (let i = 0; i < quoteTokens.length - 1; i++) {
    quoteBigrams.add(`${quoteTokens[i]} ${quoteTokens[i + 1]}`);
  }

  const hintNorm = normalizeForLexicalMatch(chapterHint || "");
  const scored: Array<{ score: number; candidate: StoredPassageCandidate }> = [];

  for (let cIdx = 0; cIdx < edition.chapters.length; cIdx++) {
    const ch = edition.chapters[cIdx];
    const chapterTitle = ch?.title || `Chapter ${cIdx + 1}`;
    const chapterMatchesHint =
      hintNorm.length >= 3 &&
      normalizeForLexicalMatch(chapterTitle).includes(hintNorm);

    const scenes = ch?.scenes || [];
    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const sc = scenes[sIdx];
      if (sc?.id?.endsWith("-intro")) continue;
      const sceneTitle = sc?.title || `Scene ${sIdx + 1}`;
      const dialogue = sc?.dialogue || [];

      for (let dIdx = 0; dIdx < dialogue.length; dIdx++) {
        const line = dialogue[dIdx];
        const rawText = typeof line?.text === "string" ? line.text.trim() : "";
        if (rawText.length < 15) continue;

        const normLine = normalizeForLexicalMatch(rawText);
        if (!normLine) continue;

        let score = 0;
        if (normQuote.length >= 14 && normLine.includes(normQuote)) {
          score = 1.0 + (chapterMatchesHint ? 0.05 : 0);
        } else if (
          normLine.length >= 24 &&
          normQuote.length > normLine.length &&
          normQuote.includes(normLine)
        ) {
          score = 0.94 + (chapterMatchesHint ? 0.03 : 0);
        } else if (uniqueQuoteTokens.size >= 2) {
          const lineTokens = tokenizeContentWords(normLine);
          if (lineTokens.length === 0) continue;
          const lineSet = new Set(lineTokens);
          let overlap = 0;
          uniqueQuoteTokens.forEach((tok) => {
            if (lineSet.has(tok)) overlap += 1;
          });
          if (overlap < 2) continue;

          const coverage = overlap / uniqueQuoteTokens.size;
          const lineCoverage = overlap / Math.max(1, lineSet.size);
          if (coverage < 0.3 && lineCoverage < 0.45) continue;

          let bigramOverlap = 0;
          if (quoteBigrams.size > 0 && lineTokens.length >= 2) {
            for (let i = 0; i < lineTokens.length - 1; i++) {
              if (quoteBigrams.has(`${lineTokens[i]} ${lineTokens[i + 1]}`)) {
                bigramOverlap += 1;
              }
            }
          }
          const bigramScore =
            quoteBigrams.size > 0 ? bigramOverlap / quoteBigrams.size : 0;

          score =
            coverage * 0.58 +
            bigramScore * 0.28 +
            Math.min(1, lineCoverage) * 0.14 +
            (chapterMatchesHint ? 0.04 : 0);
          if (score < 0.34) continue;
        }

        if (score > 0) {
          const speaker = line.characterId
            ? edition.characters[line.characterId]?.name || line.characterId
            : "Narrator";
          scored.push({
            score,
            candidate: {
              chapterIndex: cIdx,
              sceneIndex: sIdx,
              dialogueIndex: dIdx,
              chapterTitle: chapterTitle.slice(0, 190),
              sceneTitle: sceneTitle.slice(0, 190),
              speaker: String(speaker).slice(0, 80),
              matchedText: rawText.slice(0, 1400),
              similarity: Math.min(1, Math.round(score * 1000) / 1000),
              version: edition.version,
              source: "lexical",
            },
          });
        }
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((s) => s.candidate);
}

function mergeStoredCandidates(
  lexical: StoredPassageCandidate[],
  embedded: StoredPassageCandidate[],
  maxTotal = 5,
): StoredPassageCandidate[] {
  const seen = new Set<string>();
  const merged: StoredPassageCandidate[] = [];

  for (const item of [...lexical, ...embedded]) {
    const key = `${item.chapterIndex}:${item.sceneIndex}:${item.dialogueIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= maxTotal) break;
  }
  return merged;
}

function extractHighlightsArrayFromText(rawText: string): any[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const tryParse = (input: string): any[] | null => {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.highlights)) return parsed.highlights;
      if (parsed && Array.isArray(parsed.quotes)) return parsed.quotes;
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(candidate);
  if (direct) return direct;

  const firstObj = candidate.indexOf("{");
  const lastObj = candidate.lastIndexOf("}");
  if (firstObj !== -1 && lastObj > firstObj) {
    const objParsed = tryParse(candidate.slice(firstObj, lastObj + 1));
    if (objParsed) return objParsed;
  }

  const firstArr = candidate.indexOf("[");
  const lastArr = candidate.lastIndexOf("]");
  if (firstArr !== -1 && lastArr > firstArr) {
    const arrParsed = tryParse(candidate.slice(firstArr, lastArr + 1));
    if (arrParsed) return arrParsed;
  }

  return [];
}

function extractGroundingSources(response: any): GroundingSourceLink[] {
  const chunks =
    response?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = new Map<string, GroundingSourceLink>();
  for (const chunk of chunks) {
    const uri = String(chunk?.web?.uri || "").trim();
    if (uri && isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.set(uri, {
        uri,
        title: String(chunk?.web?.title || uri).trim().slice(0, 160),
      });
    }
  }
  return Array.from(seen.values()).slice(0, 10);
}

/**
 * Second Gemini API call: strictly validates that each candidate quotation
 * genuinely belongs to the specified canonical book AND, when stored candidate
 * passages from the reader's edition are supplied, snaps each verified quote
 * directly to the exact verbatim wording and location in the stored book text.
 */
export async function validateQuotationsAgainstCanonicalBook<
  T extends { id: string; quote: string; speaker?: string; chapterHint?: string },
>(params: {
  ai: GoogleGenAI;
  withRetry?: <R>(fn: () => Promise<R>) => Promise<R>;
  book: CanonicalBookContext;
  candidates: T[];
  storedPassagesById?: Record<string, StoredPassageCandidate[]>;
}): Promise<{
  verified: Array<
    T & {
      validationConfidence: "high" | "medium";
      validationNote?: string;
      verifiedPassage?: VerifiedPassageLocation;
    }
  >;
  rejected: RejectedQuotationSummary[];
  summary: QuotationValidationSummary;
}> {
  const { ai, book, candidates, storedPassagesById } = params;
  const runWithRetry = params.withRetry ?? (<R>(fn: () => Promise<R>) => fn());
  const validatedAt = new Date().toISOString();

  if (candidates.length === 0) {
    return {
      verified: [],
      rejected: [],
      summary: {
        validatedAt,
        model: VALIDATION_MODEL,
        totalCandidates: 0,
        verifiedCount: 0,
        snappedToBookCount: 0,
        rejectedCount: 0,
        rejectedSample: [],
      },
    };
  }

  const canonicalBlock = formatCanonicalBookBlock(book);
  const candidatePayload = candidates.map((c, idx) => {
    const stored = (storedPassagesById?.[c.id] || []).slice(0, 5);
    return {
      index: idx,
      id: c.id,
      quote: c.quote,
      speaker: c.speaker || "",
      chapterHint: c.chapterHint || "",
      storedPassages: stored.map((p, pIdx) => ({
        passageIndex: pIdx,
        chapterTitle: p.chapterTitle,
        sceneTitle: p.sceneTitle,
        ...(p.speaker ? { speaker: p.speaker } : {}),
        text: p.matchedText.slice(0, 900),
      })),
    };
  });

  const hasStoredPassages = candidatePayload.some(
    (c) => c.storedPassages.length > 0,
  );

  const validatorSystemInstruction = `You are a strict literary fact-checker, bibliographic verifier, and edition text aligner.
Your job is to audit every candidate quotation against the EXACT canonical literary work below${hasStoredPassages ? " and align it to the actual stored text passages from the reader's edition when present" : ""}.

${canonicalBlock}

VERIFICATION & SNAPPING RULES (BE STRICT):
1. Set "isFromCanonicalBook": true ONLY if the quotation authentically originates from this exact canonical work by this exact author (allowing translation phrasing variation between editions).
2. Set "isFromCanonicalBook": false if ANY of the following apply:
   - The quote actually comes from a DIFFERENT book by the same author (e.g., quoting "The Brothers Karamazov" when the canonical book is "Crime and Punishment").
   - The quote is from a different author, a sequel/prequel, a film/TV adaptation-only line, or a misattributed internet/Goodreads quote.
   - The quote is a fabricated/hallucinated summary or generic aphorism invented by an AI rather than an actual passage from the work.
   - You are unsure whether the quote actually appears in this canonical book.
3. Inspect each candidate's "storedPassages" array (actual verbatim excerpts retrieved from the reader's stored edition of this book):
   - If one of the storedPassages IS the same passage (either verbatim OR the same passage rendered in this edition's translation/abridgement), set "matchedPassageIndex" to its integer "passageIndex" (0..N-1) and set "snappedQuote" to the EXACT VERBATIM contiguous substring copied directly from that stored passage's "text" field (1 to 4 sentences, no outer quotation marks).
   - If NONE of the storedPassages actually matches this quote (e.g., only loosely similar topic, or that passage isn't in those snippets), set "matchedPassageIndex" to -1 and "snappedQuote" to "".
   - NEVER force a false passage match! Only set "matchedPassageIndex" >= 0 when the stored passage genuinely contains the same line/quote.
4. Set "confidence" to "high" (confirmed directly in storedPassages OR unmistakably from this canonical work), "medium" (genuinely from this work with minor memory/translation wording variation), or "low" (uncertain or likely misattributed/invented).
5. If "isFromCanonicalBook" is true and "matchedPassageIndex" is -1, optionally put a cleaner verbatim canonical wording${book.translatedBy ? ` (matching the ${book.translatedBy} translation)` : ""} in "correctedQuote", else "".
6. Provide a concise 1-sentence "reason" for each verdict.`;

  const validatorPrompt = `Validate every candidate quotation below against the canonical book "${book.bookTitle}"${book.author ? ` by ${book.author}` : ""} and snap matching quotes to their exact verbatim wording in "storedPassages" when present. Return a verdict for every single candidate ID.

CANDIDATES:
${JSON.stringify(candidatePayload, null, 2)}`;

  const response = await runWithRetry(() =>
    withApiCostContext(
      {
        module: "Popular Highlights",
        purpose: "Validate Highlight Quote Matches",
        callType: "text",
        novelId: book.novelId,
      },
      () =>
        ai.models.generateContent({
          model: VALIDATION_MODEL,
      contents: validatorPrompt,
      config: {
        systemInstruction: validatorSystemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verdicts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  isFromCanonicalBook: { type: Type.BOOLEAN },
                  confidence: {
                    type: Type.STRING,
                    description: "One of: high, medium, low",
                  },
                  reason: { type: Type.STRING },
                  matchedPassageIndex: {
                    type: Type.INTEGER,
                    description:
                      "0-based passageIndex into storedPassages if matched, or -1 if none match.",
                  },
                  snappedQuote: {
                    type: Type.STRING,
                    description:
                      "Exact verbatim substring copied from storedPassages[matchedPassageIndex].text when matched, else empty string.",
                  },
                  correctedQuote: {
                    type: Type.STRING,
                    description:
                      "Optional cleaner canonical wording when matchedPassageIndex is -1.",
                  },
                },
                required: [
                  "id",
                  "isFromCanonicalBook",
                  "confidence",
                  "reason",
                  "matchedPassageIndex",
                ],
              },
            },
          },
          required: ["verdicts"],
        },
      },
    }),
    ),
  );

  const rawText = (response.text || "{}").trim();
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Gemini quotation validation returned unreadable JSON.");
  }

  const verdicts = Array.isArray(parsed?.verdicts) ? parsed.verdicts : [];
  const verdictById = new Map<string, any>();
  for (const v of verdicts) {
    if (v && typeof v.id === "string" && v.id.trim()) {
      verdictById.set(v.id.trim(), v);
    }
  }

  const verified: Array<
    T & {
      validationConfidence: "high" | "medium";
      validationNote?: string;
      verifiedPassage?: VerifiedPassageLocation;
    }
  > = [];
  const rejected: RejectedQuotationSummary[] = [];
  const seenVerifiedQuotes = new Set<string>();
  let snappedToBookCount = 0;

  for (const candidate of candidates) {
    const verdict = verdictById.get(candidate.id);
    const isFromBook = verdict?.isFromCanonicalBook === true;
    const rawConf =
      typeof verdict?.confidence === "string"
        ? verdict.confidence.trim().toLowerCase()
        : "low";
    let confidence: "high" | "medium" | "low" =
      rawConf === "high" || rawConf === "medium" ? rawConf : "low";
    const reason =
      typeof verdict?.reason === "string" && verdict.reason.trim()
        ? verdict.reason.trim().slice(0, 320)
        : isFromBook
          ? "Verified as an authentic passage from this work."
          : "Could not confirm this quotation belongs to the canonical book.";

    const storedList = storedPassagesById?.[candidate.id] || [];
    const rawIdx = Number(verdict?.matchedPassageIndex);
    const matchedStored =
      Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < storedList.length
        ? storedList[rawIdx]
        : null;

    if (!isFromBook || (confidence === "low" && !matchedStored)) {
      rejected.push({
        quote: candidate.quote.slice(0, 240),
        reason,
      });
      continue;
    }

    let finalQuote = candidate.quote;
    let finalChapterHint = candidate.chapterHint;
    let verifiedPassage: VerifiedPassageLocation | undefined;

    if (matchedStored) {
      const snappedRaw =
        typeof verdict?.snappedQuote === "string"
          ? cleanQuoteText(verdict.snappedQuote)
          : "";
      const verbatimFromStored = extractVerbatimSpanFromPassage(
        matchedStored.matchedText,
        snappedRaw.length >= 8 ? snappedRaw : candidate.quote,
      );

      // Verify the snapped text actually exists in the stored passage (normalized check)
      const normStored = normalizeForLexicalMatch(matchedStored.matchedText);
      const normSpan = normalizeForLexicalMatch(verbatimFromStored);
      if (normSpan.length >= 8 && normStored.includes(normSpan)) {
        finalQuote = verbatimFromStored.slice(0, 1800);
      } else {
        finalQuote = matchedStored.matchedText.trim().slice(0, 1800);
      }
      finalChapterHint = matchedStored.chapterTitle;
      confidence = "high";
      snappedToBookCount += 1;
      verifiedPassage = {
        chapterIndex: matchedStored.chapterIndex,
        sceneIndex: matchedStored.sceneIndex,
        dialogueIndex: matchedStored.dialogueIndex,
        chapterTitle: matchedStored.chapterTitle,
        sceneTitle: matchedStored.sceneTitle,
        matchedText: finalQuote,
        ...(matchedStored.similarity !== undefined
          ? { similarity: matchedStored.similarity }
          : {}),
        ...(matchedStored.version ? { version: matchedStored.version } : {}),
      };
    } else {
      const corrected =
        typeof verdict?.correctedQuote === "string"
          ? cleanQuoteText(verdict.correctedQuote)
          : "";
      if (corrected.length >= 8 && corrected.length <= 1800) {
        finalQuote = corrected;
      }
    }

    const dedupeKey = finalQuote
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 120);
    if (!dedupeKey || seenVerifiedQuotes.has(dedupeKey)) {
      continue;
    }
    seenVerifiedQuotes.add(dedupeKey);

    verified.push({
      ...candidate,
      quote: finalQuote,
      ...(finalChapterHint ? { chapterHint: finalChapterHint } : {}),
      validationConfidence: confidence === "low" ? "medium" : confidence,
      validationNote: reason,
      ...(verifiedPassage ? { verifiedPassage } : {}),
    });
  }

  return {
    verified,
    rejected,
    summary: {
      validatedAt,
      model: VALIDATION_MODEL,
      totalCandidates: candidates.length,
      verifiedCount: verified.length,
      snappedToBookCount,
      rejectedCount: rejected.length,
      rejectedSample: rejected.slice(0, 10),
    },
  };
}

/**
 * Discovers popular highlights for a canonical book using an upgraded 2-call pipeline:
 * 1. Load edition anchors (chapter titles, character spellings, opening prose) from the stored book.
 * 2. Call #1: Gemini + Google Search grounding to discover genuinely popular quotes anchored to the edition.
 * 3. Retrieve top candidate passages from the stored book (lexical + vector embeddings).
 * 4. Call #2: Gemini fact-checks every quote against the canonical book AND snaps matches to exact verbatim
 *    stored text & coordinates.
 * 5. Cache complete verified results in S3 until explicitly regenerated.
 */
export async function getOrDiscoverValidatedHighlights(
  req: DiscoverPopularHighlightsRequest,
  deps: HighlightsDiscoveryDeps,
): Promise<{ result: CachedHighlightsDiscoveryResult; cached: boolean }> {
  const { book, editionVersion, count, regenerate = false } = req;
  const defaultPrompt = `What are the most popular highlights in the book "${book.bookTitle}"${book.author ? ` by ${book.author}` : ""}${book.translatedBy ? ` (translated by ${book.translatedBy})` : ""}?`;
  const promptUsed = req.customPrompt?.trim() || defaultPrompt;

  const coords = buildCacheCoordinates({
    book,
    editionVersion,
    promptUsed,
    count,
  });

  if (!regenerate) {
    const cached = await readCachedResult(coords, deps);
    if (cached) {
      return { result: cached, cached: true };
    }
  }

  const flightKey = `${coords.cacheKey}:${regenerate ? "regen" : "std"}`;
  const existingFlight = inFlightRequests.get(flightKey);
  if (existingFlight) {
    const result = await existingFlight;
    return { result, cached: false };
  }

  const task = (async (): Promise<CachedHighlightsDiscoveryResult> => {
    const ai = deps.getGenAI();
    if (!ai) {
      throw new Error(
        "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
      );
    }

    // Step 1: Load edition anchors (chapter titles, character spellings, opening excerpt)
    let loadedEdition: LoadedNovelEditionData | null = null;
    let editionAnchors: EditionAnchors | null = null;
    if (book.novelId && deps.loadNovelEditionData) {
      try {
        loadedEdition = await deps.loadNovelEditionData(
          book.novelId,
          editionVersion,
        );
        if (loadedEdition) {
          editionAnchors = buildEditionAnchors(loadedEdition);
        }
      } catch (err) {
        console.warn(
          `[HighlightsDiscover] Failed loading edition anchors for ${book.novelId}:`,
          err,
        );
      }
    }

    // Request a small buffer of extra candidates so strict Call #2 validation
    // still yields up to the user's requested count.
    const candidateTarget = Math.min(20, count + 3);
    const canonicalBlock = formatCanonicalBookBlock(book);
    const anchorsBlock = editionAnchors
      ? `\n\n${formatEditionAnchorsBlock(editionAnchors)}`
      : "";
    const translationRule = book.translatedBy
      ? `- CRITICAL TRANSLATION REQUIREMENT: The reader's edition is specifically the English translation by ${book.translatedBy}. Quote every passage using the exact wording, phrasing, and character transliterations of the ${book.translatedBy} translation (1 to 4 sentences long, with no surrounding quotation marks)—do NOT substitute wording from a different translation.`
      : `- Prefer exact, verbatim (or closest canonical English translation) wording matching the stored edition sample, 1 to 4 sentences long, with no surrounding quotation marks.`;

    const systemInstruction = `You are a literary scholar and avid reader curating the most celebrated, frequently highlighted passages from the exact canonical book below.

${canonicalBlock}${anchorsBlock}

Rules:
- Use Google Search to check Goodreads Quotes, Kindle Popular Highlights, Wikiquote, and literary guides for the most widely highlighted quotes from "${book.bookTitle}"${book.author ? ` by ${book.author}` : ""}.
- Return ONLY authentic, recognizable quotes or passages that genuinely appear inside "${book.bookTitle}"${book.author ? ` by ${book.author}` : ""}. Never fabricate quotes, never paraphrase summaries as quotes, and never pull quotes from a different book by the same author.
${translationRule}
- Use the exact character names and chapter titles from the Stored Reader Edition Anchors above whenever applicable.
- Cover a rich range across the book rather than repeating the same scene or idea.
- Return ONLY a valid JSON object inside a \`\`\`json code block with the exact shape:
  {
    "highlights": [
      {
        "quote": "verbatim passage without outer quotation marks",
        "speaker": "Character Name or Narrator",
        "chapterHint": "matching chapter title from the edition list",
        "insight": "crisp 1-2 sentence explanation of why readers highlight this passage",
        "tags": ["tag1", "tag2"]
      }
    ]
  }`;

    const existingQuotes =
      regenerate && Array.isArray(req.existingQuotes)
        ? req.existingQuotes.slice(0, 35)
        : [];
    const excludeBlock =
      existingQuotes.length > 0
        ? `\n\nPassages the reader has ALREADY saved (prioritize other authentic passages from the canonical book when available):\n${existingQuotes.map((q) => `- "${q}"`).join("\n")}`
        : "";

    const userPrompt = `${canonicalBlock}
Reader Request: ${promptUsed}
Number of highlights to return: ${candidateTarget}${excludeBlock}

Search for the most widely highlighted authentic quotes from this canonical book and return the JSON object with ${candidateTarget} highlights${book.translatedBy ? `, matching the exact wording of the ${book.translatedBy} translation` : ""}.`;

    console.log(
      `[HighlightsDiscover] Call 1 (Search-Grounded Generate) Book="${book.bookTitle}"${book.wikidataId ? ` QID=${book.wikidataId}` : ""}${book.translatedBy ? ` Translator="${book.translatedBy}"` : ""} Anchors=${Boolean(editionAnchors)} Target=${candidateTarget} Regen=${regenerate}`,
    );

    const genResponse = await deps.withRetry(() =>
      withApiCostContext(
        {
          module: "Popular Highlights",
          purpose: "Discover Popular Highlights (Search)",
          callType: "search-grounded",
          novelId: book.novelId,
        },
        () =>
          ai.models.generateContent({
            model: DISCOVERY_MODEL,
            contents: userPrompt,
            config: {
              systemInstruction,
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
      ),
    );

    const groundingSources = extractGroundingSources(genResponse);
    const rawText = (genResponse.text || "").trim();
    let rawHighlights = extractHighlightsArrayFromText(rawText);

    // Repair fallback if the grounded response drifted out of strict JSON formatting
    if (rawHighlights.length === 0 && rawText.length > 20) {
      const repairResponse = await deps.withRetry(() =>
        withApiCostContext(
          {
            module: "Popular Highlights",
            purpose: "Repair Highlights JSON",
            callType: "text",
            novelId: book.novelId,
          },
          () =>
            ai.models.generateContent({
              model: DISCOVERY_MODEL,
              contents: `Extract the book highlight quotes from the text below into the required JSON object.\n\n${rawText.slice(0, 24000)}`,
              config: {
                responseMimeType: "application/json",
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    highlights: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          quote: { type: Type.STRING },
                          speaker: { type: Type.STRING },
                          chapterHint: { type: Type.STRING },
                          insight: { type: Type.STRING },
                          tags: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                        },
                        required: ["quote", "speaker", "chapterHint", "insight", "tags"],
                      },
                    },
                  },
                  required: ["highlights"],
                },
              },
            }),
        ),
      );
      rawHighlights = extractHighlightsArrayFromText(repairResponse.text || "");
    }

    const seenKeys = new Set<string>();
    const candidates: DiscoveredHighlightItem[] = [];

    for (let idx = 0; idx < rawHighlights.length; idx++) {
      const item = rawHighlights[idx];
      const rawQuote = typeof item?.quote === "string" ? item.quote : "";
      const quote = cleanQuoteText(rawQuote);
      if (quote.length < 6) continue;

      const dedupeKey = quote
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 120);
      if (!dedupeKey || seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const speaker =
        typeof item?.speaker === "string" && item.speaker.trim()
          ? item.speaker.trim().slice(0, 80)
          : "Narrator";
      const chapterHint =
        typeof item?.chapterHint === "string" && item.chapterHint.trim()
          ? item.chapterHint.trim().slice(0, 140)
          : "Popular Highlights";
      const insight =
        typeof item?.insight === "string" && item.insight.trim()
          ? item.insight.trim().slice(0, 1200)
          : "";
      const tags: string[] = Array.isArray(item?.tags)
        ? Array.from(
            new Set<string>(
              item.tags
                .filter((t: unknown): t is string => typeof t === "string")
                .map((t: string) =>
                  t
                    .trim()
                    .replace(/^#+/, "")
                    .replace(/\s+/g, " ")
                    .toLowerCase()
                    .slice(0, 36),
                )
                .filter(Boolean),
            ),
          ).slice(0, 4)
        : [];

      candidates.push({
        id: `ai-hl-${idx}-${dedupeKey.slice(0, 12)}`,
        quote,
        speaker,
        chapterHint,
        insight,
        tags,
      });
    }

    // Step 3: Retrieve top stored book candidate passages (lexical + vector embeddings)
    // so Call #2 can verify directly against the stored book text and snap verbatim!
    const storedPassagesById: Record<string, StoredPassageCandidate[]> = {};
    let embeddingCandidatesById: Record<string, StoredPassageCandidate[]> = {};

    if (
      book.novelId &&
      candidates.length > 0 &&
      deps.retrieveCandidatePassagesByEmbeddings
    ) {
      try {
        embeddingCandidatesById = await deps.retrieveCandidatePassagesByEmbeddings({
          novelId: book.novelId,
          version: loadedEdition?.version ?? editionVersion,
          quotes: candidates.map((c) => ({
            id: c.id,
            quote: c.quote,
            chapterHint: c.chapterHint,
          })),
          topK: 4,
          minSimilarity: 0.56,
        });
      } catch (embedErr) {
        console.warn(
          `[HighlightsDiscover] Embedding candidate retrieval skipped for ${book.novelId}:`,
          embedErr,
        );
      }
    }

    for (const c of candidates) {
      const lexical = loadedEdition
        ? findLexicalCandidatePassages(loadedEdition, c.quote, c.chapterHint, 3)
        : [];
      const embedded = (embeddingCandidatesById[c.id] || []).map((e) => ({
        ...e,
        source: "embedding" as const,
      }));
      const merged = mergeStoredCandidates(lexical, embedded, 5);
      if (merged.length > 0) {
        storedPassagesById[c.id] = merged;
      }
    }

    // Step 4: Call #2 — Validate every quotation against the canonical book AND
    // snap matching quotes to exact verbatim text from storedPassages
    console.log(
      `[HighlightsDiscover] Call 2 (Validate + Snap) Book="${book.bookTitle}" Candidates=${candidates.length} WithStoredSnippets=${Object.keys(storedPassagesById).length}`,
    );
    const validationResult = await validateQuotationsAgainstCanonicalBook({
      ai,
      withRetry: deps.withRetry,
      book,
      candidates,
      storedPassagesById,
    });
    console.log(
      `[HighlightsDiscover] Validation complete for "${book.bookTitle}": ${validationResult.summary.verifiedCount}/${validationResult.summary.totalCandidates} verified, ${validationResult.summary.snappedToBookCount} snapped verbatim to stored text (${validationResult.summary.rejectedCount} rejected)`,
    );

    const verifiedHighlights: DiscoveredHighlightItem[] =
      validationResult.verified.slice(0, count);

    // Fallback semantic match only for any verified highlights that weren't already snapped verbatim
    const unsnapped = verifiedHighlights.filter((h) => !h.verifiedPassage);
    let fallbackSemanticMatches: Record<string, any> = {};
    if (book.novelId && unsnapped.length > 0 && deps.matchQuotesByEmbeddings) {
      try {
        fallbackSemanticMatches = await deps.matchQuotesByEmbeddings({
          novelId: book.novelId,
          version: loadedEdition?.version ?? editionVersion,
          quotes: unsnapped.map((h) => ({
            id: h.id,
            quote: h.quote,
            chapterHint: h.chapterHint,
          })),
        });
      } catch (embedErr) {
        console.warn(
          `[HighlightsDiscover] Fallback embedding match skipped for ${book.novelId}:`,
          embedErr,
        );
      }
    }

    const enrichedHighlights = verifiedHighlights.map((h) => {
      if (h.verifiedPassage) {
        return {
          ...h,
          semanticMatch: {
            chapterIndex: h.verifiedPassage.chapterIndex,
            sceneIndex: h.verifiedPassage.sceneIndex,
            dialogueIndex: h.verifiedPassage.dialogueIndex,
            chapterTitle: h.verifiedPassage.chapterTitle,
            sceneTitle: h.verifiedPassage.sceneTitle,
            matchedText: h.verifiedPassage.matchedText,
            similarity: h.verifiedPassage.similarity ?? 1,
            version: h.verifiedPassage.version,
          },
        };
      }
      const sem = fallbackSemanticMatches[h.id];
      return sem ? { ...h, semanticMatch: sem } : h;
    });

    const result: CachedHighlightsDiscoveryResult = {
      version: CACHE_SCHEMA_VERSION,
      cacheKey: coords.cacheKey,
      ...(book.novelId ? { novelId: book.novelId } : {}),
      bookTitle: book.bookTitle,
      ...(book.author ? { author: book.author } : {}),
      ...(book.translatedBy ? { translatedBy: book.translatedBy } : {}),
      ...(normalizeWikidataId(book.wikidataId)
        ? { wikidataId: normalizeWikidataId(book.wikidataId) }
        : {}),
      ...(normalizeOpenLibraryWorkId(book.openLibraryWorkId)
        ? { openLibraryWorkId: normalizeOpenLibraryWorkId(book.openLibraryWorkId) }
        : {}),
      ...(loadedEdition?.version ?? editionVersion
        ? { editionVersion: loadedEdition?.version ?? editionVersion }
        : {}),
      promptUsed,
      requestedCount: count,
      generatedAt: new Date().toISOString(),
      model: DISCOVERY_MODEL,
      ...(groundingSources.length > 0 ? { groundingSources } : {}),
      validation: validationResult.summary,
      highlights: enrichedHighlights,
    };

    if (enrichedHighlights.length > 0) {
      await writeCachedResult(coords, result, deps);
    }

    return result;
  })();

  inFlightRequests.set(flightKey, task);
  try {
    const result = await task;
    return { result, cached: false };
  } finally {
    inFlightRequests.delete(flightKey);
  }
}
