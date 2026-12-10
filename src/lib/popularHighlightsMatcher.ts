import type { Novel } from "../types";

export type PopularHighlightMatchType =
  | "exact"
  | "normalized"
  | "fuzzy"
  | "manual";

export interface PopularHighlight {
  id: string;
  novelId: string;
  version: "abridged" | "unabridged";
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  speakerId?: string;
  speakerName?: string;
  /** Exact substring inside the target dialogue line text */
  text: string;
  /** Optional editorial context or explanation of why readers highlight this passage */
  note?: string;
  /** Optional highlight/reader count (e.g., from Kindle/Goodreads/curated sources) */
  highlightCount?: number;
  /** Source label (e.g., "AI Discovery", "Kindle Clippings", "Pasted Quotes") */
  source?: string;
  matchType?: PopularHighlightMatchType;
  matchScore?: number;
  importedAt: number;
  updatedAt?: number;
}

export interface RawPopularQuoteCandidate {
  quote: string;
  note?: string;
  highlightCount?: number;
  source?: string;
  chapterHint?: string;
  speakerHint?: string;
}

export interface MatchedPopularHighlightCandidate {
  tempId: string;
  originalQuote: string;
  matchedText: string;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  speakerId?: string;
  speakerName?: string;
  fullLineText: string;
  matchType: PopularHighlightMatchType;
  matchScore: number;
  note?: string;
  highlightCount?: number;
  source?: string;
  matched: boolean;
}

export interface BookPassageIndexEntry {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  speakerId?: string;
  speakerName: string;
  text: string;
  normalized: string;
  normToOrig: number[];
  tokens: string[];
  tokenSet: Set<string>;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "that",
  "with",
  "for",
  "was",
  "were",
  "are",
  "this",
  "from",
  "have",
  "has",
  "had",
  "not",
  "but",
  "you",
  "your",
  "they",
  "them",
  "their",
  "his",
  "her",
  "she",
  "him",
  "its",
  "all",
  "one",
  "would",
  "could",
  "should",
  "there",
  "what",
  "when",
  "which",
  "who",
  "will",
  "into",
  "more",
  "been",
  "than",
  "then",
  "some",
  "only",
  "very",
  "just",
  "like",
]);

/**
 * Strips leading/trailing quotation marks, ellipses, and attribution tails.
 */
export function cleanQuoteText(raw: string): string {
  let s = raw
    .replace(/\r\n/g, "\n")
    .replace(/\uFEFF/g, "")
    .trim();

  // Remove leading bullet/numbering like "1. " or "- " or "• "
  s = s.replace(/^(?:\d+[.)]\s+|[-*•–—]\s+)/, "").trim();

  // Strip trailing attribution like " — Jane Austen" or " - Pride and Prejudice"
  s = s.replace(/\s+[—–-]{1,2}\s*[A-Z][^"”\n]{2,80}$/, "").trim();

  // Strip surrounding quotes repeatedly if nested
  for (let i = 0; i < 2; i++) {
    if (
      (s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("“") && s.endsWith("”")) ||
      (s.startsWith("'") && s.endsWith("'")) ||
      (s.startsWith("‘") && s.endsWith("’"))
    ) {
      s = s.slice(1, -1).trim();
    }
  }

  // Strip leading/trailing ellipses often added by quote aggregators
  s = s.replace(/^(?:\.{3}|…)+\s*/, "").replace(/\s*(?:\.{3}|…)+$/, "").trim();

  return s.replace(/\s+/g, " ").trim();
}

/**
 * Builds a lowercase alphanumeric + single-space normalized string while keeping
 * a character-by-character index map back to the original string.
 */
export function normalizeWithMap(input: string): {
  normalized: string;
  normToOrig: number[];
} {
  let normalized = "";
  const normToOrig: number[] = [];
  let prevWasSpace = true;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const lower = ch.toLowerCase();
    // Keep ASCII letters/digits and basic Latin accented letters
    if (/[a-z0-9\u00c0-\u024f]/.test(lower)) {
      normalized += lower;
      normToOrig.push(i);
      prevWasSpace = false;
    } else if (
      ch === "'" ||
      ch === "’" ||
      ch === "‘" ||
      ch === "\u2019"
    ) {
      // Collapse apostrophes inside contractions (don't -> dont) rather than splitting words
      continue;
    } else if (!prevWasSpace) {
      normalized += " ";
      normToOrig.push(i);
      prevWasSpace = true;
    }
  }

  // Trim trailing space
  while (normalized.endsWith(" ")) {
    normalized = normalized.slice(0, -1);
    normToOrig.pop();
  }

  return { normalized, normToOrig };
}

export function normalizePlain(input: string): string {
  return normalizeWithMap(input).normalized;
}

function tokenizeNormalized(normalized: string): string[] {
  return normalized.split(" ").filter((t) => t.length > 0);
}

/**
 * Parses bulk text pasted or uploaded by an admin into candidate quotes.
 * Supports:
 *  - JSON arrays (of strings or objects with quote/text/highlight/note/highlightCount/count)
 *  - Kindle `My Clippings.txt` (separated by `==========`)
 *  - Numbered/bulleted or line-by-line quote lists (including optional Goodreads counts like "(12,400 highlighters)" or "— 5,200 likes")
 */
export function parseBulkPopularHighlightsInput(
  rawInput: string,
  defaultSource = "Manual Import",
): RawPopularQuoteCandidate[] {
  const trimmed = rawInput.replace(/\uFEFF/g, "").trim();
  if (!trimmed) return [];

  // 1. Try JSON array / object
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.highlights)
          ? parsed.highlights
          : Array.isArray(parsed?.quotes)
            ? parsed.quotes
            : null;
      if (list) {
        const out: RawPopularQuoteCandidate[] = [];
        for (const item of list) {
          if (typeof item === "string") {
            const q = cleanQuoteText(item);
            if (q.length >= 8) {
              out.push({ quote: q, source: defaultSource });
            }
          } else if (item && typeof item === "object") {
            const rawQuote = String(
              item.quote || item.text || item.passage || item.highlight || "",
            );
            const q = cleanQuoteText(rawQuote);
            if (q.length >= 8) {
              const countVal = Number(
                item.highlightCount ??
                  item.count ??
                  item.highlighters ??
                  item.likes,
              );
              out.push({
                quote: q,
                note:
                  typeof item.note === "string" && item.note.trim()
                    ? item.note.trim().slice(0, 500)
                    : undefined,
                highlightCount:
                  Number.isFinite(countVal) && countVal > 0
                    ? Math.round(countVal)
                    : undefined,
                source:
                  typeof item.source === "string" && item.source.trim()
                    ? item.source.trim().slice(0, 80)
                    : defaultSource,
                chapterHint:
                  typeof item.chapterTitle === "string"
                    ? item.chapterTitle.trim()
                    : typeof item.chapter === "string"
                      ? item.chapter.trim()
                      : undefined,
                speakerHint:
                  typeof item.speakerName === "string"
                    ? item.speakerName.trim()
                    : typeof item.speaker === "string"
                      ? item.speaker.trim()
                      : undefined,
              });
            }
          }
        }
        if (out.length > 0) return dedupeRawCandidates(out);
      }
    } catch {
      // Fall through to text parsers
    }
  }

  // 2. Kindle My Clippings.txt format (blocks separated by ==========)
  if (trimmed.includes("==========")) {
    const blocks = trimmed.split(/={5,}/);
    const out: RawPopularQuoteCandidate[] = [];
    for (const block of blocks) {
      const lines = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) continue;

      // Skip bookmark-only or note-only headers without passage body
      const metaIdx = lines.findIndex((l) =>
        /^-\s*Your\s+(Highlight|Note|Bookmark)/i.test(l),
      );
      if (metaIdx !== -1) {
        if (/Your\s+Bookmark/i.test(lines[metaIdx])) continue;
        const body = lines.slice(metaIdx + 1).join(" ").trim();
        const q = cleanQuoteText(body);
        if (q.length >= 8) {
          out.push({ quote: q, source: "Kindle Clippings" });
        }
      } else {
        const body = lines.slice(1).join(" ").trim();
        const q = cleanQuoteText(body);
        if (q.length >= 8) {
          out.push({ quote: q, source: "Kindle Clippings" });
        }
      }
    }
    if (out.length > 0) return dedupeRawCandidates(out);
  }

  // 3. Plain text / Goodreads copy-paste (blocks separated by blank lines OR one quote per line)
  const rawChunks = trimmed.includes("\n\n")
    ? trimmed.split(/\n{2,}/)
    : trimmed.split(/\r?\n/);

  const out: RawPopularQuoteCandidate[] = [];
  for (const chunk of rawChunks) {
    const singleLine = chunk
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !/^tags:/i.test(l) && !/^like$/i.test(l))
      .join(" ")
      .trim();
    if (!singleLine) continue;

    // Extract optional highlight/like count like "12,450 highlighters" or "(4,200 likes)"
    let highlightCount: number | undefined;
    let working = singleLine;
    const countMatch = working.match(
      /(?:\(|\s[-—–|]\s|\s)([\d,]+)\s+(?:highlighters?|highlights?|likes?|readers?)\)?$/i,
    );
    if (countMatch) {
      const parsedCount = parseInt(countMatch[1].replace(/,/g, ""), 10);
      if (Number.isFinite(parsedCount) && parsedCount > 0) {
        highlightCount = parsedCount;
      }
      working = working.slice(0, countMatch.index).trim();
    }

    const q = cleanQuoteText(working);
    if (q.length >= 8) {
      out.push({
        quote: q,
        highlightCount,
        source: defaultSource,
      });
    }
  }

  return dedupeRawCandidates(out);
}

function dedupeRawCandidates(
  items: RawPopularQuoteCandidate[],
): RawPopularQuoteCandidate[] {
  const seen = new Set<string>();
  const result: RawPopularQuoteCandidate[] = [];
  for (const item of items) {
    const key = normalizePlain(item.quote);
    if (!key || key.length < 6 || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Builds a fast search index over every dialogue line in a loaded Novel.
 */
export function buildBookPassageIndex(novel: Novel): BookPassageIndexEntry[] {
  const entries: BookPassageIndexEntry[] = [];
  const chapters = novel.chapters || [];
  const characters = novel.characters || {};

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const ch = chapters[cIdx];
    const scenes = ch.scenes || [];
    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const sc = scenes[sIdx];
      const dialogue = sc.dialogue || [];
      for (let dIdx = 0; dIdx < dialogue.length; dIdx++) {
        const line = dialogue[dIdx];
        const text = typeof line?.text === "string" ? line.text : "";
        if (!text.trim()) continue;
        const { normalized, normToOrig } = normalizeWithMap(text);
        if (!normalized) continue;
        const tokens = tokenizeNormalized(normalized);
        const speaker = line.characterId ? characters[line.characterId] : undefined;
        entries.push({
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          dialogueIndex: dIdx,
          chapterTitle: ch.title || `Chapter ${cIdx + 1}`,
          sceneTitle: sc.title || `Scene ${sIdx + 1}`,
          speakerId: line.characterId,
          speakerName: speaker?.name || "Narrator",
          text,
          normalized,
          normToOrig,
          tokens,
          tokenSet: new Set(tokens),
        });
      }
    }
  }

  return entries;
}

function expandToCleanBoundary(
  fullText: string,
  startIdx: number,
  endIdx: number,
): string {
  let s = Math.max(0, startIdx);
  let e = Math.min(fullText.length, endIdx);

  // Include immediately trailing punctuation (e.g., period, exclamation, closing quote)
  while (e < fullText.length && /[.,!?;:'"”’)]/.test(fullText[e])) {
    e++;
  }
  // Avoid leaving an unclosed leading quote off if right before start
  if (s > 0 && /["“]/.test(fullText[s - 1]) && /["”]/.test(fullText[e - 1] || "")) {
    s--;
  }

  return fullText.slice(s, e).trim();
}

/**
 * Attempts to locate the best matching span of a fuzzy quote inside a line
 * by sliding a window over normalized tokens and mapping back to exact original text.
 */
function extractBestFuzzySpan(
  entry: BookPassageIndexEntry,
  quoteTokens: string[],
): { text: string; score: number } {
  const qSet = new Set(quoteTokens);
  const qDistinct = Array.from(qSet);
  const lineTokens = entry.tokens;

  if (lineTokens.length === 0 || qDistinct.length === 0) {
    return { text: entry.text, score: 0 };
  }

  // If the quote is almost as long as the whole line, score against the full line
  if (lineTokens.length <= quoteTokens.length + 5) {
    let hits = 0;
    let contentHits = 0;
    let contentTotal = 0;
    for (const qt of qDistinct) {
      const isContent = qt.length >= 4 && !STOP_WORDS.has(qt);
      if (isContent) contentTotal++;
      if (entry.tokenSet.has(qt)) {
        hits++;
        if (isContent) contentHits++;
      }
    }
    const recall = hits / qDistinct.length;
    const contentRecall = contentTotal > 0 ? contentHits / contentTotal : recall;
    const precision = hits / Math.max(1, entry.tokenSet.size);
    const score = recall * 0.55 + contentRecall * 0.3 + precision * 0.15;
    return { text: entry.text.trim(), score };
  }

  // Compute start/end positions in entry.normalized for each token
  const tokenCharStarts: number[] = [];
  const tokenCharEnds: number[] = [];
  let cursor = 0;
  for (let i = 0; i < lineTokens.length; i++) {
    const idx = entry.normalized.indexOf(lineTokens[i], cursor);
    const startPos = idx >= 0 ? idx : cursor;
    const endPos = startPos + lineTokens[i].length;
    tokenCharStarts.push(startPos);
    tokenCharEnds.push(endPos);
    cursor = endPos + 1;
  }

  const winLen = Math.min(
    lineTokens.length,
    Math.max(quoteTokens.length, Math.round(quoteTokens.length * 1.15)),
  );
  let bestScore = 0;
  let bestStartTok = 0;
  let bestEndTok = winLen - 1;

  for (let start = 0; start <= lineTokens.length - winLen; start++) {
    const end = start + winLen - 1;
    const winSet = new Set<string>();
    for (let k = start; k <= end; k++) {
      winSet.add(lineTokens[k]);
    }
    let hits = 0;
    let contentHits = 0;
    let contentTotal = 0;
    for (const qt of qDistinct) {
      const isContent = qt.length >= 4 && !STOP_WORDS.has(qt);
      if (isContent) contentTotal++;
      if (winSet.has(qt)) {
        hits++;
        if (isContent) contentHits++;
      }
    }
    const recall = hits / qDistinct.length;
    const contentRecall = contentTotal > 0 ? contentHits / contentTotal : recall;
    // Bonus for matching ordered bigrams
    let bigramHits = 0;
    const totalBigrams = Math.max(1, quoteTokens.length - 1);
    const winSlice = lineTokens.slice(start, end + 1);
    for (let b = 0; b < quoteTokens.length - 1; b++) {
      const first = quoteTokens[b];
      const second = quoteTokens[b + 1];
      for (let w = 0; w < winSlice.length - 1; w++) {
        if (winSlice[w] === first && winSlice[w + 1] === second) {
          bigramHits++;
          break;
        }
      }
    }
    const bigramRatio = bigramHits / totalBigrams;
    const score = recall * 0.45 + contentRecall * 0.25 + bigramRatio * 0.3;
    if (score > bestScore) {
      bestScore = score;
      bestStartTok = start;
      bestEndTok = end;
    }
  }

  // Trim window edges to first & last token that actually appear in quote
  while (bestStartTok < bestEndTok && !qSet.has(lineTokens[bestStartTok])) {
    bestStartTok++;
  }
  while (bestEndTok > bestStartTok && !qSet.has(lineTokens[bestEndTok])) {
    bestEndTok--;
  }

  const origStart = entry.normToOrig[tokenCharStarts[bestStartTok]] ?? 0;
  const origEndNormIdx = Math.min(
    entry.normToOrig.length - 1,
    Math.max(0, tokenCharEnds[bestEndTok] - 1),
  );
  const origEnd = (entry.normToOrig[origEndNormIdx] ?? entry.text.length - 1) + 1;

  return {
    text: expandToCleanBoundary(entry.text, origStart, origEnd),
    score: bestScore,
  };
}

/**
 * Matches a list of raw quote candidates against the book's actual passages.
 * Returns both matched candidates (with exact substring + coordinates) and unmatched ones
 * so the admin can review, edit, or manually map any passage.
 */
export function matchPopularQuotesToNovel(
  candidates: RawPopularQuoteCandidate[],
  novel: Novel,
): MatchedPopularHighlightCandidate[] {
  const index = buildBookPassageIndex(novel);

  return candidates.map((cand, idx) => {
    const cleaned = cleanQuoteText(cand.quote);
    const normQuote = normalizePlain(cleaned);
    const quoteTokens = tokenizeNormalized(normQuote);
    const tempId = `cand-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

    if (!cleaned || normQuote.length < 6 || index.length === 0) {
      return {
        tempId,
        originalQuote: cleaned || cand.quote,
        matchedText: cleaned || cand.quote,
        chapterIndex: 0,
        sceneIndex: 0,
        dialogueIndex: 0,
        chapterTitle: "",
        sceneTitle: "",
        fullLineText: "",
        matchType: "fuzzy" as const,
        matchScore: 0,
        note: cand.note,
        highlightCount: cand.highlightCount,
        source: cand.source,
        matched: false,
      };
    }

    // 1. Exact case-sensitive or case-insensitive substring match
    const cleanedLower = cleaned.toLowerCase();
    for (const entry of index) {
      const pos = entry.text.toLowerCase().indexOf(cleanedLower);
      if (pos !== -1) {
        const exactSlice = entry.text.slice(pos, pos + cleaned.length);
        return {
          tempId,
          originalQuote: cleaned,
          matchedText: exactSlice,
          chapterIndex: entry.chapterIndex,
          sceneIndex: entry.sceneIndex,
          dialogueIndex: entry.dialogueIndex,
          chapterTitle: entry.chapterTitle,
          sceneTitle: entry.sceneTitle,
          speakerId: entry.speakerId,
          speakerName: entry.speakerName,
          fullLineText: entry.text,
          matchType: "exact",
          matchScore: 1,
          note: cand.note,
          highlightCount: cand.highlightCount,
          source: cand.source,
          matched: true,
        };
      }
    }

    // 2. Normalized substring match (handles curly quotes, em-dashes, punctuation, line breaks)
    for (const entry of index) {
      const normPos = entry.normalized.indexOf(normQuote);
      if (normPos !== -1) {
        const origStart = entry.normToOrig[normPos] ?? 0;
        const normEndIdx = Math.min(
          entry.normToOrig.length - 1,
          normPos + normQuote.length - 1,
        );
        const origEnd = (entry.normToOrig[normEndIdx] ?? entry.text.length - 1) + 1;
        const matchedText = expandToCleanBoundary(entry.text, origStart, origEnd);
        return {
          tempId,
          originalQuote: cleaned,
          matchedText: matchedText || entry.text,
          chapterIndex: entry.chapterIndex,
          sceneIndex: entry.sceneIndex,
          dialogueIndex: entry.dialogueIndex,
          chapterTitle: entry.chapterTitle,
          sceneTitle: entry.sceneTitle,
          speakerId: entry.speakerId,
          speakerName: entry.speakerName,
          fullLineText: entry.text,
          matchType: "normalized",
          matchScore: 0.96,
          note: cand.note,
          highlightCount: cand.highlightCount,
          source: cand.source,
          matched: true,
        };
      }
    }

    // 3. Fuzzy token + bigram overlap match (handles slight translation/edition/punctuation drift)
    if (quoteTokens.length >= 3) {
      const distinctQuoteTokens = Array.from(new Set(quoteTokens));
      let bestEntry: BookPassageIndexEntry | null = null;
      let bestPreScore = 0;

      // Fast pre-filter across all passages
      const topCandidates: Array<{ entry: BookPassageIndexEntry; pre: number }> = [];
      for (const entry of index) {
        let overlap = 0;
        for (const qt of distinctQuoteTokens) {
          if (entry.tokenSet.has(qt)) overlap++;
        }
        const pre = overlap / distinctQuoteTokens.length;
        if (pre >= 0.45) {
          topCandidates.push({ entry, pre });
          if (pre > bestPreScore) {
            bestPreScore = pre;
            bestEntry = entry;
          }
        }
      }

      topCandidates.sort((a, b) => b.pre - a.pre);
      const shortlist = topCandidates.slice(0, 12);

      let bestMatch: {
        entry: BookPassageIndexEntry;
        text: string;
        score: number;
      } | null = null;

      for (const item of shortlist) {
        const span = extractBestFuzzySpan(item.entry, quoteTokens);
        if (!bestMatch || span.score > bestMatch.score) {
          bestMatch = {
            entry: item.entry,
            text: span.text,
            score: span.score,
          };
        }
      }

      // Require >= 0.62 composite score so we never false-match unrelated lines
      if (bestMatch && bestMatch.score >= 0.62 && bestEntry) {
        return {
          tempId,
          originalQuote: cleaned,
          matchedText: bestMatch.text,
          chapterIndex: bestMatch.entry.chapterIndex,
          sceneIndex: bestMatch.entry.sceneIndex,
          dialogueIndex: bestMatch.entry.dialogueIndex,
          chapterTitle: bestMatch.entry.chapterTitle,
          sceneTitle: bestMatch.entry.sceneTitle,
          speakerId: bestMatch.entry.speakerId,
          speakerName: bestMatch.entry.speakerName,
          fullLineText: bestMatch.entry.text,
          matchType: "fuzzy",
          matchScore: Number(Math.min(0.94, bestMatch.score).toFixed(2)),
          note: cand.note,
          highlightCount: cand.highlightCount,
          source: cand.source,
          matched: true,
        };
      }
    }

    return {
      tempId,
      originalQuote: cleaned,
      matchedText: cleaned,
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      chapterTitle: "",
      sceneTitle: "",
      fullLineText: "",
      matchType: "fuzzy",
      matchScore: 0,
      note: cand.note,
      highlightCount: cand.highlightCount,
      source: cand.source,
      matched: false,
    };
  });
}

/**
 * Searches passages in a book so an admin can manually locate and bind a quote.
 */
export function searchBookPassages(
  index: BookPassageIndexEntry[],
  query: string,
  limit = 15,
): BookPassageIndexEntry[] {
  const normQ = normalizePlain(query);
  if (!normQ) return index.slice(0, limit);
  const qTokens = tokenizeNormalized(normQ);

  const scored: Array<{ entry: BookPassageIndexEntry; score: number }> = [];
  for (const entry of index) {
    if (entry.normalized.includes(normQ)) {
      scored.push({ entry, score: 100 });
      continue;
    }
    let hits = 0;
    for (const qt of qTokens) {
      if (entry.normalized.includes(qt)) hits++;
    }
    if (hits > 0) {
      scored.push({ entry, score: (hits / qTokens.length) * 80 });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.entry);
}
