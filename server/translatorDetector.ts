import zlib from "zlib";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { Type, type GoogleGenAI } from "@google/genai";
import type { NovelMetadata } from "../src/types.ts";
import { withApiCostContext } from "./apiCostTracker.ts";

const INITIAL_TOKEN_RE = /^[a-z]$/i;

const KNOWN_HYPHENATED_TRANSLATORS: Record<string, string> = {
  "h-t-lowe-porter": "H. T. Lowe-Porter",
  "c-k-scott-moncrieff": "C. K. Scott Moncrieff",
  "j-m-cohen": "J. M. Cohen",
  "r-f-c-hull": "R. F. C. Hull",
  "e-v-rieu": "E. V. Rieu",
  "d-j-enright": "D. J. Enright",
  "a-s-kline": "A. S. Kline",
};

function titleCaseTranslatorSlug(slug: string): string {
  const cleaned = slug.trim().toLowerCase();
  if (!cleaned) return "";
  if (KNOWN_HYPHENATED_TRANSLATORS[cleaned]) {
    return KNOWN_HYPHENATED_TRANSLATORS[cleaned];
  }
  if (cleaned === "various-translators" || cleaned === "various") {
    return "Various Translators";
  }
  if (cleaned === "anonymous") {
    return "Anonymous";
  }

  // Standard Ebooks separates multiple translators with underscores, e.g. willa-muir_edwin-muir
  const people = cleaned
    .split("_")
    .map((personSlug) => {
      if (KNOWN_HYPHENATED_TRANSLATORS[personSlug]) {
        return KNOWN_HYPHENATED_TRANSLATORS[personSlug];
      }
      const tokens = personSlug.split("-").filter(Boolean);
      const formatted: string[] = [];
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (INITIAL_TOKEN_RE.test(tok)) {
          formatted.push(`${tok.toUpperCase()}.`);
        } else if (
          ["de", "da", "del", "della", "di", "du", "la", "le", "van", "von", "der", "den"].includes(
            tok,
          ) &&
          i > 0 &&
          i < tokens.length - 1
        ) {
          formatted.push(tok);
        } else {
          formatted.push(tok.charAt(0).toUpperCase() + tok.slice(1));
        }
      }
      return formatted.join(" ");
    })
    .filter(Boolean);

  if (people.length === 0) return "";
  if (people.length === 1) return people[0];
  if (people.length === 2) return `${people[0]} & ${people[1]}`;
  return `${people.slice(0, -1).join(", ")} & ${people[people.length - 1]}`;
}

/**
 * Formats "Last, First Middle" (Gutendex / MARC format) into "First Middle Last".
 */
export function formatCatalogPersonName(raw: string): string {
  const cleaned = raw
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s*,\s*\d{4}[-–]\d{0,4}\b/g, "")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";

  const commaIdx = cleaned.indexOf(",");
  if (commaIdx > 0) {
    const last = cleaned.slice(0, commaIdx).trim();
    const rest = cleaned.slice(commaIdx + 1).trim();
    if (rest && last) {
      return `${rest} ${last}`.replace(/\s+/g, " ").trim();
    }
  }
  return cleaned;
}

/**
 * Extracts translator name from a Standard Ebooks URL when present:
 * e.g. https://standardebooks.org/ebooks/leo-tolstoy/anna-karenina/constance-garnett
 */
export function extractTranslatorFromStandardEbooksUrl(url?: string): string | null {
  if (!url || !url.includes("standardebooks.org")) return null;
  const match = url.match(
    /standardebooks\.org\/ebooks\/([^/?#]+)\/([^/?#]+)\/([^/?#]+)/i,
  );
  if (!match || !match[3]) return null;
  const slug = match[3].toLowerCase();
  if (slug === "downloads" || slug === "text" || slug === "single-page") {
    return null;
  }
  const formatted = titleCaseTranslatorSlug(slug);
  return formatted || null;
}

/**
 * Extracts Project Gutenberg ebook numeric ID from a homepage URL.
 */
export function extractGutenbergIdFromUrl(url?: string): number | null {
  if (!url || !url.includes("gutenberg.org")) return null;
  const patterns = [
    /gutenberg\.org\/ebooks\/(\d+)/i,
    /gutenberg\.org\/cache\/epub\/(\d+)/i,
    /gutenberg\.org\/files\/(\d+)/i,
    /\/pg(\d+)\.(?:txt|epub|html)/i,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m && m[1]) {
      const id = Number.parseInt(m[1], 10);
      if (Number.isFinite(id) && id > 0) return id;
    }
  }
  return null;
}

/**
 * Extracts translator from raw Gutenberg / EPUB / title-page front matter text.
 */
export function extractTranslatorFromSourceText(rawText?: string): string | null {
  if (!rawText || typeof rawText !== "string") return null;
  const header = rawText.slice(0, 6000);

  // Project Gutenberg header line: "Translator: Constance Garnett"
  const pgLine = header.match(/^\s*Translator\s*:\s*([^\r\n]{2,140})$/im);
  if (pgLine && pgLine[1]) {
    const cleaned = pgLine[1]
      .replace(/\s*\([^)]*\)\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
    if (cleaned.length >= 3) return cleaned;
  }

  // Title page lines: "Translated by ...", "Translated from the Russian by ..."
  const byMatch = header.match(
    /\bTranslated(?:\s+from\s+the\s+[A-Za-z\s-]{2,30})?\s+by\s+([A-Z][A-Za-z.'\-\s,&]{2,90}?)(?:[\r\n.;]|(?:\s+with\s+an?\s+introduction)|(?:\s+and\s+edited))/m,
  );
  if (byMatch && byMatch[1]) {
    const candidate = byMatch[1].replace(/\s+/g, " ").trim();
    if (
      candidate.length >= 3 &&
      candidate.length <= 100 &&
      !/^(?:the|this|a|an|our)\b/i.test(candidate)
    ) {
      return candidate;
    }
  }

  return null;
}

/**
 * Combined deterministic extraction used during live book imports.
 */
export function extractTranslatorFromImportSource(
  sourceUrl?: string,
  rawText?: string,
): string | null {
  return (
    extractTranslatorFromStandardEbooksUrl(sourceUrl) ||
    extractTranslatorFromSourceText(rawText) ||
    null
  );
}

/**
 * Full single-book translator detection used by the import & reimport harnesses:
 *   1. Deterministic URL/front-matter extraction (Standard Ebooks slug, Gutenberg header, "Translated by ...")
 *   2. Gutendex metadata API for Project Gutenberg URLs
 *   3. Gemini identification fallback when a work was originally written in a non-English language
 */
export async function detectTranslatorForImportBook(params: {
  title: string;
  author: string;
  year?: string;
  sourceUrl?: string;
  rawText?: string;
  gAI?: GoogleGenAI | null;
}): Promise<{ translatedBy: string | null; source: "deterministic" | "gutendex" | "gemini" | "none" }> {
  const deterministic = extractTranslatorFromImportSource(params.sourceUrl, params.rawText);
  if (deterministic) {
    return { translatedBy: deterministic.slice(0, 160), source: "deterministic" };
  }

  const pgId = extractGutenbergIdFromUrl(params.sourceUrl);
  if (pgId) {
    try {
      const gutendexMap = await fetchGutendexTranslatorsByIds([pgId]);
      const fromGutendex = gutendexMap.get(pgId);
      if (fromGutendex) {
        return { translatedBy: fromGutendex.slice(0, 160), source: "gutendex" };
      }
    } catch {
      // Non-fatal: fall through to Gemini fallback
    }
  }

  const gAI = params.gAI;
  const excerpt = String(params.rawText || "").replace(/\s+/g, " ").trim().slice(0, 1500);
  if (!gAI || !params.title.trim() || !params.author.trim() || excerpt.length < 80) {
    return { translatedBy: null, source: "none" };
  }

  try {
    const resp = await withApiCostContext(
      {
        module: "Translator Detection",
        purpose: "Detect Book Edition Translator",
        callType: "text",
      },
      () =>
        gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Determine whether this literary work was originally written in a non-English language, and if so identify the English translator of the specific edition shown in opening_excerpt / source_url.

Book: "${params.title}" by ${params.author} (${params.year || "classic"})
source_url: ${params.sourceUrl || "(none)"}
opening_excerpt: ${JSON.stringify(excerpt)}

Rules:
- If the book was originally written in English (including British, American, Irish, Australian, Canadian, or English-language works, or Shakespeare), set isTranslated: false and translator: "".
- If it was originally written in a non-English language AND you can identify the exact English translator of THIS edition from the opening_excerpt or source_url with at least medium confidence (e.g., Constance Garnett, Richard Pevear & Larissa Volokhonsky, C. K. Scott Moncrieff, Louise & Aylmer Maude, Benjamin Jowett, Gregory Rabassa, Stuart Gilbert, Matthew Ward, Donald Keene, Andrew Hurley, etc.), return the full canonical translator name(s) and confidence "high" or "medium".
- If you cannot reliably identify the translator of this specific edition, set translator: "" and confidence: "low".`,
          config: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isTranslated: { type: Type.BOOLEAN },
                translator: { type: Type.STRING },
                confidence: { type: Type.STRING, enum: ["high", "medium", "low"] },
              },
              required: ["isTranslated", "translator", "confidence"],
            },
          },
        }),
    );
    const parsed = JSON.parse(resp.text || "{}") as {
      isTranslated?: boolean;
      translator?: string;
      confidence?: string;
    };
    const candidate = String(parsed.translator || "")
      .replace(/^translated\s+by\s+/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
    if (
      parsed.isTranslated &&
      candidate.length >= 3 &&
      parsed.confidence !== "low" &&
      !/^(?:unknown|none|n\/a|english|original)$/i.test(candidate)
    ) {
      return { translatedBy: candidate, source: "gemini" };
    }
  } catch {
    // Non-fatal: translator detection is best-effort
  }

  return { translatedBy: null, source: "none" };
}

/**
 * Batch-fetches translator names from Gutendex for Project Gutenberg ebook IDs.
 */
export async function fetchGutendexTranslatorsByIds(
  ids: number[],
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0)));
  const CHUNK_SIZE = 32;

  const chunks: number[][] = [];
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    chunks.push(uniqueIds.slice(i, i + CHUNK_SIZE));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const url = `https://gutendex.com/books?ids=${chunk.join(",")}`;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4_500);
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: "application/json", "User-Agent": "NovelNavigator/1.0" },
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const data = (await res.json()) as {
          results?: Array<{
            id?: number;
            translators?: Array<{ name?: string }>;
          }>;
        };
        for (const book of data.results || []) {
          if (!book?.id || !Array.isArray(book.translators) || book.translators.length === 0) {
            continue;
          }
          const names = book.translators
            .map((t) => formatCatalogPersonName(String(t?.name || "")))
            .filter(Boolean);
          if (names.length > 0) {
            const joined =
              names.length === 1
                ? names[0]
                : names.length === 2
                  ? `${names[0]} & ${names[1]}`
                  : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
            result.set(book.id, joined.slice(0, 150));
          }
        }
      } catch {
        // Non-fatal: fall through to S3 text + Gemini identification
      }
    }),
  );

  return result;
}

async function readStreamToBuffer(body: unknown): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Loads the opening ~900 characters of dialogue/narration for a novel from S3
 * so Gemini can identify the exact English translation of the stored edition.
 */
async function readOpeningExcerptFromS3(
  s3Client: S3Client,
  bucket: string,
  novelId: string,
): Promise<string> {
  const candidateKeys = [
    `novel-data/${novelId}/unabridged.json.gz`,
    `novel-data/${novelId}/abridged.json.gz`,
    `novel-data/${novelId}/unabridged.json`,
    `novel-data/${novelId}/abridged.json`,
    `novel-data/${novelId}/chapters.json.gz`,
    `novel-data/${novelId}/chapters.json`,
  ];

  for (const key of candidateKeys) {
    try {
      const resp = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!resp.Body) continue;
      const rawBuf = await readStreamToBuffer(resp.Body);
      const isGz = rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b;
      const jsonBuf = isGz ? zlib.gunzipSync(rawBuf) : rawBuf;
      const parsed = JSON.parse(jsonBuf.toString("utf8"));
      const chapters = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.chapters)
          ? parsed.chapters
          : [];

      const lines: string[] = [];
      let totalChars = 0;
      for (const ch of chapters.slice(0, 3)) {
        if (ch?.title) {
          lines.push(`[${String(ch.title)}]`);
        }
        for (const sc of (ch?.scenes || []).slice(0, 4)) {
          for (const d of (sc?.dialogue || []).slice(0, 14)) {
            const text = typeof d?.text === "string" ? d.text.trim() : "";
            if (!text) continue;
            lines.push(text);
            totalChars += text.length;
            if (totalChars >= 1250) break;
          }
          if (totalChars >= 1250) break;
        }
        if (totalChars >= 1250) break;
      }

      if (lines.length > 0) {
        return lines.join(" ").slice(0, 1450);
      }
    } catch {
      // Try next candidate S3 key
    }
  }

  return "";
}

export interface TranslatorBackfillItemResult {
  novelId: string;
  title: string;
  author: string;
  translatedBy: string;
  source: "standardebooks" | "gutendex" | "gemini-text" | "existing";
  confidence: "high" | "medium";
}

/**
 * Identifies all translated books in `novels` and resolves each book's English
 * translator using Standard Ebooks slugs, Gutendex Gutenberg metadata, and
 * Gemini analysis of the book's actual opening text stored in S3.
 */
export async function detectTranslatorsForCatalog(params: {
  novels: NovelMetadata[];
  s3Client: S3Client;
  bucket: string;
  gAI: GoogleGenAI;
  overwriteExisting?: boolean;
}): Promise<{
  updates: Map<string, TranslatorBackfillItemResult>;
  translatedBookCount: number;
  englishOriginalCount: number;
  unresolvedTranslated: Array<{ id: string; title: string; author: string }>;
}> {
  const { novels, s3Client, bucket, gAI, overwriteExisting = false } = params;
  const updates = new Map<string, TranslatorBackfillItemResult>();

  // Step 1: Deterministic Standard Ebooks URL extraction
  const gutIdsByNovel = new Map<string, number>();
  const pendingClassification: NovelMetadata[] = [];

  for (const novel of novels) {
    if (!overwriteExisting && novel.translatedBy && novel.translatedBy.trim()) {
      updates.set(novel.id, {
        novelId: novel.id,
        title: novel.title,
        author: novel.author,
        translatedBy: novel.translatedBy.trim(),
        source: "existing",
        confidence: "high",
      });
      continue;
    }

    const seTranslator = extractTranslatorFromStandardEbooksUrl(novel.homepage);
    if (seTranslator) {
      updates.set(novel.id, {
        novelId: novel.id,
        title: novel.title,
        author: novel.author,
        translatedBy: seTranslator,
        source: "standardebooks",
        confidence: "high",
      });
      continue;
    }

    const gutId = extractGutenbergIdFromUrl(novel.homepage);
    if (gutId) {
      gutIdsByNovel.set(novel.id, gutId);
    }
    pendingClassification.push(novel);
  }

  // Step 2: Deterministic Gutendex lookup for all Gutenberg books
  if (gutIdsByNovel.size > 0) {
    const gutMap = await fetchGutendexTranslatorsByIds(
      Array.from(gutIdsByNovel.values()),
    );
    for (const [novelId, gutId] of gutIdsByNovel.entries()) {
      const translator = gutMap.get(gutId);
      if (translator) {
        const novel = novels.find((n) => n.id === novelId);
        if (novel) {
          updates.set(novelId, {
            novelId,
            title: novel.title,
            author: novel.author,
            translatedBy: translator,
            source: "gutendex",
            confidence: "high",
          });
        }
      }
    }
  }

  // Step 3: Ask Gemini in batches which remaining books were originally written in a non-English language
  const remaining = pendingClassification.filter((n) => !updates.has(n.id));
  const nonEnglishCandidates: Array<{ novel: NovelMetadata; originalLanguage: string }> = [];
  let englishOriginalCount = 0;

  const CLASSIFY_BATCH_SIZE = 75;
  const classifyBatches: NovelMetadata[][] = [];
  for (let i = 0; i < remaining.length; i += CLASSIFY_BATCH_SIZE) {
    classifyBatches.push(remaining.slice(i, i + CLASSIFY_BATCH_SIZE));
  }

  await Promise.all(
    classifyBatches.map(async (batch, batchIdx) => {
      const listText = batch
        .map(
          (b) =>
            `- id: ${b.id} | title: "${b.title}" | author: "${b.author}" | year: "${b.year || ""}"`,
        )
        .join("\n");

      try {
        const resp = await gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Classify whether each book below was originally written in English OR originally written in another language (requiring an English translation).
Important:
- Books originally written in English (British, American, Irish, Canadian, Australian, Indian-English, Middle/Early Modern English like Shakespeare or Chaucer) are NOT translated (isTranslated: false).
- Ancient Greek, Latin, Old English (e.g. Beowulf), French, Russian, German, Spanish, Italian, Japanese, Chinese, Arabic, Persian, Sanskrit, Norwegian, Swedish, Danish, Czech, Polish, Portuguese, Dutch, Hungarian, Hebrew, etc. works read in English ARE translated works (isTranslated: true).

Books:
${listText}`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      isTranslated: { type: Type.BOOLEAN },
                      originalLanguage: { type: Type.STRING },
                    },
                    required: ["id", "isTranslated", "originalLanguage"],
                  },
                },
              },
              required: ["items"],
            },
          },
        });

        const parsed = JSON.parse((resp.text || "{}").trim());
        const byId = new Map<string, { isTranslated: boolean; originalLanguage: string }>();
        for (const item of parsed?.items || []) {
          if (item?.id) {
            byId.set(String(item.id), {
              isTranslated: Boolean(item.isTranslated),
              originalLanguage: String(item.originalLanguage || ""),
            });
          }
        }

        for (const novel of batch) {
          const info = byId.get(novel.id);
          if (info?.isTranslated) {
            nonEnglishCandidates.push({
              novel,
              originalLanguage: info.originalLanguage || "Non-English",
            });
          } else {
            englishOriginalCount += 1;
          }
        }
      } catch (err) {
        console.warn(`[TranslatorBackfill] Classification batch ${batchIdx} failed:`, err);
      }
    }),
  );

  // Step 4: Read actual opening passages from S3 for every remaining translated book,
  // then ask Gemini in small batches to identify the exact English translator of THAT edition.
  const excerptsById = new Map<string, string>();
  const READ_CONCURRENCY = 12;
  let readCursor = 0;
  const readWorker = async () => {
    while (readCursor < nonEnglishCandidates.length) {
      const idx = readCursor++;
      const entry = nonEnglishCandidates[idx];
      const excerpt = await readOpeningExcerptFromS3(s3Client, bucket, entry.novel.id);
      excerptsById.set(entry.novel.id, excerpt);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(READ_CONCURRENCY, Math.max(1, nonEnglishCandidates.length)) },
      () => readWorker(),
    ),
  );

  const unresolvedTranslated: Array<{ id: string; title: string; author: string }> = [];
  const IDENTIFY_BATCH_SIZE = 10;
  const identifyBatches: Array<Array<{ novel: NovelMetadata; originalLanguage: string }>> = [];
  for (let i = 0; i < nonEnglishCandidates.length; i += IDENTIFY_BATCH_SIZE) {
    identifyBatches.push(nonEnglishCandidates.slice(i, i + IDENTIFY_BATCH_SIZE));
  }

  let idCursor = 0;
  const ID_CONCURRENCY = 5;
  const identifyWorker = async () => {
    while (idCursor < identifyBatches.length) {
      const batchIdx = idCursor++;
      const batch = identifyBatches[batchIdx];
      const payloadText = batch
        .map(({ novel, originalLanguage }, idx) => {
          const excerpt = excerptsById.get(novel.id) || "";
          return `${idx + 1}. id: ${novel.id}
   title: "${novel.title}"
   author: "${novel.author}" (${originalLanguage}, ${novel.year || "classic"})
   source_url: ${novel.homepage || "none"}
   opening_excerpt: ${excerpt ? `"${excerpt}"` : "(no excerpt available)"}`;
        })
        .join("\n\n");

      try {
        const resp = await gAI.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Identify the English translator (or named translation edition) of each book below using the actual opening_excerpt and source_url provided.

Rules:
- Match the EXACT English translation shown in opening_excerpt whenever an excerpt is present (for example, Thomas Common vs. Walter Kaufmann for Nietzsche; Constance Garnett vs. Richard Pevear & Larissa Volokhonsky vs. Louise & Aylmer Maude for Russian classics; Tobias Smollett vs. Richard Aldington vs. John Butt for Candide; Samuel Moore & Edward Aveling for Das Kapital; King James Version for Biblical books if KJV phrasing appears; V. S. Vernon Jones or George Fyler Townsend for Aesop; etc.).
- If a book is a modern translated work whose opening_excerpt matches a well-known standard English translation (e.g., Anthony Kerrigan / Andrew Hurley for Borges, Gregory Rabassa for Márquez, Donald Keene for Dazai, Jay Rubin / Philip Gabriel for Murakami, Stuart Gilbert / Matthew Ward for Camus, etc.), provide that translator's full name.
- If a book is a modern anthology or multi-translator edition (like Borges's Ficciones by Kerrigan/Irby/Bonner/etc.), name the primary editor/translators or "Various Translators".
- Use clean full names only (e.g., "Thomas Common", "Constance Garnett", "Louise & Aylmer Maude", "King James Version"). Do NOT include a "Translated by" prefix.
- If the opening_excerpt is an original adaptation/retelling not tied to a recognizable published translation or you genuinely cannot identify the translator with at least medium confidence, set translator to "" and confidence to "low".

Books to identify:
${payloadText}`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                identifications: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      translator: { type: Type.STRING },
                      confidence: { type: Type.STRING },
                    },
                    required: ["id", "translator", "confidence"],
                  },
                },
              },
              required: ["identifications"],
            },
          },
        });

        const parsed = JSON.parse((resp.text || "{}").trim());
        const byId = new Map<string, { translator: string; confidence: string }>();
        for (const item of parsed?.identifications || []) {
          if (item?.id) {
            byId.set(String(item.id), {
              translator: String(item.translator || "")
                .replace(/^translated\s+by\s+/i, "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 150),
              confidence: String(item.confidence || "low").toLowerCase(),
            });
          }
        }

        for (const { novel } of batch) {
          const found = byId.get(novel.id);
          if (
            found &&
            found.translator &&
            found.translator.length >= 3 &&
            (found.confidence === "high" || found.confidence === "medium") &&
            !/^(?:unknown|none|n\/a|english|original)$/i.test(found.translator)
          ) {
            updates.set(novel.id, {
              novelId: novel.id,
              title: novel.title,
              author: novel.author,
              translatedBy: found.translator,
              source: "gemini-text",
              confidence: found.confidence === "high" ? "high" : "medium",
            });
          } else {
            unresolvedTranslated.push({
              id: novel.id,
              title: novel.title,
              author: novel.author,
            });
          }
        }
      } catch (err) {
        console.warn(`[TranslatorBackfill] Identification batch ${batchIdx} failed:`, err);
        for (const { novel } of batch) {
          unresolvedTranslated.push({
            id: novel.id,
            title: novel.title,
            author: novel.author,
          });
        }
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(ID_CONCURRENCY, Math.max(1, identifyBatches.length)) },
      () => identifyWorker(),
    ),
  );

  return {
    updates,
    translatedBookCount: updates.size + unresolvedTranslated.length,
    englishOriginalCount,
    unresolvedTranslated,
  };
}
