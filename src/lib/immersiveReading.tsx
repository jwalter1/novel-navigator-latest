import React from "react";
import { cn } from "@/lib/utils";
import { MEMORY_BUDGET } from "./memoryBudget";

export interface ImmersiveToken {
  text: string;
  startChar: number;
  endChar: number;
  isWord: boolean;
  startProgress: number;
  endProgress: number;
}

export interface TextHighlightInterval {
  start: number;
  end: number;
  kind: "saved" | "search" | "activeSelection" | "vocab";
  isJustApplied?: boolean;
  vocabId?: string;
}

export interface ImmersiveHighlightRenderOptions {
  text: string;
  isDarkMode: boolean;
  intervals?: TextHighlightInterval[];
  immersive?: {
    enabled: boolean;
    active: boolean;
    progress: number;
    /** Optional precomputed active word token index (from getActiveImmersiveWordIndex). */
    activeWordIndex?: number;
  };
  keyPrefix?: string;
}

const WORD_OR_SPACE_RE = /(\S+|\s+)/g;
const CJK_OR_KANA_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const OPENING_PUNCT_RE =
  /^[(\[{\u2018\u201C\u00AB\u300C\u300E\u3010\uFF08\u3008\u300A\u2039]+$/;
const MAX_TOKEN_CACHE_ENTRIES = MEMORY_BUDGET.maxImmersiveTokenEntries;
const IMMERSIVE_TOKEN_CACHE = new Map<string, ImmersiveToken[]>();

interface CachedSegmentAlignment {
  origEnds: number[];
  modStarts: number[];
  modEnds: number[];
}

const MAX_ALIGNMENT_CACHE_ENTRIES = MEMORY_BUDGET.maxModernAlignmentEntries;
const MODERN_ALIGNMENT_CACHE = new Map<string, CachedSegmentAlignment | null>();

type IntlSegmenterCtor = new (
  locale?: string,
  options?: { granularity: "grapheme" | "word" | "sentence" },
) => {
  segment: (input: string) => Iterable<{
    segment: string;
    index: number;
    isWordLike?: boolean;
  }>;
};

let jaWordSegmenter: InstanceType<IntlSegmenterCtor> | null | undefined;
let zhWordSegmenter: InstanceType<IntlSegmenterCtor> | null | undefined;

function getCjkWordSegmenter(
  text: string,
): InstanceType<IntlSegmenterCtor> | null {
  const Segmenter = (Intl as unknown as { Segmenter?: IntlSegmenterCtor })
    ?.Segmenter;
  if (typeof Segmenter !== "function") return null;

  const isJapanese = KANA_RE.test(text);
  if (isJapanese) {
    if (jaWordSegmenter === undefined) {
      try {
        jaWordSegmenter = new Segmenter("ja", { granularity: "word" });
      } catch {
        jaWordSegmenter = null;
      }
    }
    return jaWordSegmenter;
  }

  if (zhWordSegmenter === undefined) {
    try {
      zhWordSegmenter = new Segmenter("zh", { granularity: "word" });
    } catch {
      zhWordSegmenter = null;
    }
  }
  return zhWordSegmenter;
}

function estimateTokenWeight(wordText: string, trailingSegment: string): number {
  const cleanWord = wordText.replace(/[^\p{L}\p{N}'’-]/gu, "");
  const isCjkToken = CJK_OR_KANA_RE.test(cleanWord);
  const rawLen = Math.max(1, cleanWord.length);
  const effectiveLen = isCjkToken ? rawLen * 1.85 : rawLen;
  const baseWeight = 1.35 + Math.sqrt(effectiveLen) * 1.15 + effectiveLen * 0.24;

  let pauseWeight = 0;
  if (/[.!?…。！？؟׃।]["'”’)\]」』）】》〉»]*$/.test(wordText)) {
    pauseWeight += 2.6;
  } else if (
    /[;:—–؛：；]["'”’)\]」』）】》〉»]*$/.test(wordText) ||
    wordText.includes("--")
  ) {
    pauseWeight += 1.6;
  } else if (/[,،、，]["'”’)\]」』）】》〉»]*$/.test(wordText)) {
    pauseWeight += 1.05;
  }

  if (trailingSegment.includes("\n")) {
    pauseWeight += 1.25;
  }

  return baseWeight + pauseWeight;
}

function splitRawPartsMultilingual(
  text: string,
): Array<{ text: string; startChar: number; endChar: number; isWord: boolean }> {
  const rawParts: Array<{
    text: string;
    startChar: number;
    endChar: number;
    isWord: boolean;
  }> = [];

  if (CJK_OR_KANA_RE.test(text)) {
    const segmenter = getCjkWordSegmenter(text);
    if (segmenter) {
      let pendingPrefix: { text: string; startChar: number; endChar: number } | null =
        null;

      const flushPendingAsStandalone = () => {
        if (!pendingPrefix) return;
        rawParts.push({
          text: pendingPrefix.text,
          startChar: pendingPrefix.startChar,
          endChar: pendingPrefix.endChar,
          isWord: true,
        });
        pendingPrefix = null;
      };

      for (const seg of segmenter.segment(text)) {
        const part = seg.segment;
        if (!part) continue;
        const startChar = seg.index;
        const endChar = startChar + part.length;

        if (/^\s+$/.test(part)) {
          flushPendingAsStandalone();
          rawParts.push({ text: part, startChar, endChar, isWord: false });
          continue;
        }

        if (seg.isWordLike) {
          if (pendingPrefix) {
            rawParts.push({
              text: pendingPrefix.text + part,
              startChar: pendingPrefix.startChar,
              endChar,
              isWord: true,
            });
            pendingPrefix = null;
          } else {
            rawParts.push({ text: part, startChar, endChar, isWord: true });
          }
          continue;
        }

        // Punctuation / symbols
        if (OPENING_PUNCT_RE.test(part)) {
          if (pendingPrefix) {
            pendingPrefix.text += part;
            pendingPrefix.endChar = endChar;
          } else {
            pendingPrefix = { text: part, startChar, endChar };
          }
        } else if (
          !pendingPrefix &&
          rawParts.length > 0 &&
          rawParts[rawParts.length - 1].isWord
        ) {
          const prev = rawParts[rawParts.length - 1];
          prev.text += part;
          prev.endChar = endChar;
        } else if (pendingPrefix) {
          rawParts.push({
            text: pendingPrefix.text + part,
            startChar: pendingPrefix.startChar,
            endChar,
            isWord: true,
          });
          pendingPrefix = null;
        } else {
          rawParts.push({ text: part, startChar, endChar, isWord: true });
        }
      }

      if (pendingPrefix) {
        if (rawParts.length > 0 && rawParts[rawParts.length - 1].isWord) {
          const prev = rawParts[rawParts.length - 1];
          prev.text += pendingPrefix.text;
          prev.endChar = pendingPrefix.endChar;
        } else {
          flushPendingAsStandalone();
        }
      }

      if (rawParts.length > 0) {
        return rawParts;
      }
    }
  }

  let match: RegExpExecArray | null;
  WORD_OR_SPACE_RE.lastIndex = 0;

  while ((match = WORD_OR_SPACE_RE.exec(text)) !== null) {
    const part = match[0];
    rawParts.push({
      text: part,
      startChar: match.index,
      endChar: match.index + part.length,
      isWord: !/^\s+$/.test(part),
    });
  }

  return rawParts;
}

/**
 * Splits text into character-exact word and whitespace segments with weighted
 * cumulative progress ranges in [0, 1] reflecting natural speech cadence.
 * Supports Latin/diacritics (incl. Pāli), RTL (Arabic, Hebrew, Aramaic), Korean,
 * and CJK (Japanese/Chinese via Intl.Segmenter).
 * Results are LRU-cached so playback progress updates never re-run regexes.
 */
export function tokenizeImmersiveText(text: string): ImmersiveToken[] {
  if (!text) return [];

  const cached = IMMERSIVE_TOKEN_CACHE.get(text);
  if (cached) {
    return cached;
  }

  const rawParts = splitRawPartsMultilingual(text);

  const wordIndices: number[] = [];
  const wordWeights: number[] = [];
  let totalWeight = 0;

  for (let i = 0; i < rawParts.length; i++) {
    if (!rawParts[i].isWord) continue;
    const nextSegment = i + 1 < rawParts.length && !rawParts[i + 1].isWord ? rawParts[i + 1].text : "";
    const w = estimateTokenWeight(rawParts[i].text, nextSegment);
    wordIndices.push(i);
    wordWeights.push(w);
    totalWeight += w;
  }

  let tokens: ImmersiveToken[];
  if (totalWeight <= 0 || wordIndices.length === 0) {
    tokens = rawParts.map((p) => ({
      ...p,
      startProgress: 0,
      endProgress: 1,
    }));
  } else {
    tokens = new Array(rawParts.length);
    let cumulative = 0;

    for (let idx = 0; idx < wordIndices.length; idx++) {
      const rawIdx = wordIndices[idx];
      const startP = cumulative / totalWeight;
      cumulative += wordWeights[idx];
      const endP = idx === wordIndices.length - 1 ? 1 : cumulative / totalWeight;

      tokens[rawIdx] = {
        ...rawParts[rawIdx],
        startProgress: startP,
        endProgress: endP,
      };
    }

    // Assign progress thresholds to whitespace segments so contiguous merging works cleanly
    let lastProgress = 0;
    for (let i = 0; i < rawParts.length; i++) {
      if (tokens[i]) {
        lastProgress = tokens[i].endProgress;
      } else {
        tokens[i] = {
          ...rawParts[i],
          startProgress: lastProgress,
          endProgress: lastProgress,
        };
      }
    }
  }

  if (IMMERSIVE_TOKEN_CACHE.size >= MAX_TOKEN_CACHE_ENTRIES) {
    const oldestKey = IMMERSIVE_TOKEN_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      IMMERSIVE_TOKEN_CACHE.delete(oldestKey);
    }
  }
  IMMERSIVE_TOKEN_CACHE.set(text, tokens);
  return tokens;
}

/**
 * Returns the token index (in `tokenizeImmersiveText(text)`) of the active word
 * at `progress` in [0, 1], shifted forward by `wordOffset` word tokens (clamped
 * to the last word), or -1 if `text` has no words.
 * Uses binary search over cached tokens so subscribers only re-render when the
 * highlighted word actually advances (~4-5 Hz instead of 60 Hz).
 */
export function getActiveImmersiveWordIndex(
  text: string,
  progress: number,
  wordOffset = 0,
): number {
  if (!text) return -1;
  const tokens = tokenizeImmersiveText(text);
  if (tokens.length === 0) return -1;

  const clamped = Number.isFinite(progress)
    ? Math.max(0, Math.min(1, progress))
    : 0;

  let lastWordIdx = -1;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].isWord) {
      lastWordIdx = i;
      break;
    }
  }
  if (lastWordIdx === -1) return -1;

  let baseWordIdx = lastWordIdx;
  if (clamped < tokens[lastWordIdx].startProgress) {
    // Binary search over monotonically non-decreasing endProgress values
    let lo = 0;
    let hi = lastWordIdx;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tokens[mid].endProgress <= clamped) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    // Snap to nearest word token if binary search landed on whitespace
    for (let i = lo; i <= lastWordIdx; i++) {
      if (tokens[i].isWord) {
        baseWordIdx = i;
        break;
      }
    }
  }

  if (wordOffset > 0 && baseWordIdx < lastWordIdx) {
    const wholeWords = Math.floor(wordOffset);
    const fractionalWord = wordOffset - wholeWords;
    let stepsToAdvance = wholeWords;

    if (fractionalWord > 0) {
      const baseToken = tokens[baseWordIdx];
      const tokenSpan = baseToken.endProgress - baseToken.startProgress;
      if (tokenSpan > 0) {
        const localProgress = (clamped - baseToken.startProgress) / tokenSpan;
        if (localProgress >= 1 - fractionalWord) {
          stepsToAdvance += 1;
        }
      }
    }

    if (stepsToAdvance > 0) {
      let remaining = stepsToAdvance;
      let targetIdx = baseWordIdx;
      for (let i = baseWordIdx + 1; i <= lastWordIdx && remaining > 0; i++) {
        if (tokens[i].isWord) {
          targetIdx = i;
          remaining--;
        }
      }
      return targetIdx;
    }
  }

  return baseWordIdx;
}

function getLineWeights(lines: string[]): number[] {
  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return 1;
    const parts = splitRawPartsMultilingual(trimmed).filter((p) => p.isWord);
    if (parts.length === 0) return 1;
    return parts.reduce((acc, p) => acc + estimateTokenWeight(p.text, ""), 0);
  });
}

function buildSegmentAlignment(
  origSegments: string[],
  modSegments: string[],
): CachedSegmentAlignment | null {
  if (origSegments.length < 2 || origSegments.length !== modSegments.length) {
    return null;
  }

  const origWeights = getLineWeights(origSegments);
  const modWeights = getLineWeights(modSegments);
  const origTotal = origWeights.reduce((a, b) => a + b, 0);
  const modTotal = modWeights.reduce((a, b) => a + b, 0);
  if (origTotal <= 0 || modTotal <= 0) return null;

  const origEnds: number[] = new Array(origWeights.length);
  const modStarts: number[] = new Array(origWeights.length);
  const modEnds: number[] = new Array(origWeights.length);

  let origAcc = 0;
  let modAcc = 0;
  for (let i = 0; i < origWeights.length; i++) {
    origAcc += origWeights[i];
    origEnds[i] = i === origWeights.length - 1 ? 1 : origAcc / origTotal;
    modStarts[i] = modAcc / modTotal;
    modAcc += modWeights[i];
    modEnds[i] = i === origWeights.length - 1 ? 1 : modAcc / modTotal;
  }

  return { origEnds, modStarts, modEnds };
}

function getCachedModernAlignment(
  originalText: string,
  modernText: string,
): CachedSegmentAlignment | null {
  const key = `${originalText}\u0000${modernText}`;
  if (MODERN_ALIGNMENT_CACHE.has(key)) {
    return MODERN_ALIGNMENT_CACHE.get(key) ?? null;
  }

  const origLines = originalText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const modLines = modernText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  let alignment = buildSegmentAlignment(origLines, modLines);
  if (!alignment) {
    const origSentences = originalText
      .split(/(?<=[.!?…。！？؟׃।])(?:\s+|$)/)
      .map((s) => s.trim())
      .filter(Boolean);
    const modSentences = modernText
      .split(/(?<=[.!?…。！？؟׃।])(?:\s*|(?=\S))/)
      .map((s) => s.trim())
      .filter(Boolean);
    alignment = buildSegmentAlignment(origSentences, modSentences);
  }

  if (MODERN_ALIGNMENT_CACHE.size >= MAX_ALIGNMENT_CACHE_ENTRIES) {
    const oldestKey = MODERN_ALIGNMENT_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      MODERN_ALIGNMENT_CACHE.delete(oldestKey);
    }
  }
  MODERN_ALIGNMENT_CACHE.set(key, alignment);
  return alignment;
}

/**
 * Aligns reading progress on original text (e.g., Shakespeare's Early Modern verse)
 * to its corresponding Modern English translation by matching line/stanza boundaries first,
 * then sentence boundaries, and falling back to proportional weighted progress.
 */
export function mapOriginalToModernProgress(
  originalText: string,
  modernText: string,
  originalProgress: number,
): number {
  const clamped = Math.max(0, Math.min(1, originalProgress));
  if (!originalText || !modernText) return clamped;

  const alignment = getCachedModernAlignment(originalText, modernText);
  if (!alignment) return clamped;

  const { origEnds, modStarts, modEnds } = alignment;
  let origStart = 0;
  for (let i = 0; i < origEnds.length; i++) {
    const origEnd = origEnds[i];
    if (clamped <= origEnd || i === origEnds.length - 1) {
      const origSpan = Math.max(0.0001, origEnd - origStart);
      const localFraction = Math.max(
        0,
        Math.min(1, (clamped - origStart) / origSpan),
      );
      return modStarts[i] + localFraction * (modEnds[i] - modStarts[i]);
    }
    origStart = origEnd;
  }

  return clamped;
}

export function computeSilentReadingDurationMs(
  text: string,
  readingSpeed: number,
  options?: {
    variablePacing?: boolean;
    characterId?: string;
    nextCharacterId?: string;
    emotion?: string;
  },
): number {
  const wordCount = splitRawPartsMultilingual(text.trim()).filter(
    (p) => p.isWord,
  ).length;
  const punctuationMatches =
    text.match(/[.!?;:,—–。！？、，；：؛؟׃।\n]/g)?.length || 0;
  const safeSpeed = Math.max(0.4, readingSpeed || 1);
  if (options?.variablePacing === false) {
    const staticWords = wordCount + punctuationMatches * 0.2;
    return Math.max(
      2000,
      Math.min(24000, (staticWords / (205 * safeSpeed)) * 60000),
    );
  }
  const effectiveWords = wordCount + punctuationMatches * 0.35;
  return Math.max(
    2200,
    Math.min(24000, (effectiveWords / (205 * safeSpeed)) * 60000),
  );
}

/**
 * Renders passage text cleanly while preserving exact character offsets for native selection
 * and saved highlights, layering live spoken/read-along highlighting when active.
 */
export function renderImmersiveSegmentedText({
  text,
  isDarkMode,
  intervals = [],
  immersive,
  keyPrefix = "imm",
}: ImmersiveHighlightRenderOptions): React.ReactNode {
  if (!text) return text;

  const isImmersiveActive = Boolean(immersive?.enabled && immersive?.active);
  if (!isImmersiveActive && intervals.length === 0) {
    return text;
  }

  const clampedProgress = Math.max(0, Math.min(1, immersive?.progress ?? 0));
  const tokens = isImmersiveActive ? tokenizeImmersiveText(text) : [];
  const activeWordIndex = isImmersiveActive
    ? typeof immersive?.activeWordIndex === "number"
      ? immersive.activeWordIndex
      : getActiveImmersiveWordIndex(text, clampedProgress)
    : -1;

  let sortedPoints: number[];
  if (intervals.length === 0 && tokens.length > 0) {
    // Fast path: tokens are already contiguous, sorted, and cover [0, text.length]
    sortedPoints = new Array(tokens.length + 1);
    sortedPoints[0] = 0;
    for (let i = 0; i < tokens.length; i++) {
      sortedPoints[i + 1] = tokens[i].endChar;
    }
  } else {
    const boundaries = new Set<number>([0, text.length]);
    for (const iv of intervals) {
      const start = Math.max(0, Math.min(text.length, iv.start));
      const end = Math.max(start, Math.min(text.length, iv.end));
      boundaries.add(start);
      boundaries.add(end);
    }
    for (const tok of tokens) {
      boundaries.add(tok.startChar);
      boundaries.add(tok.endChar);
    }
    sortedPoints = Array.from(boundaries).sort((a, b) => a - b);
  }

  const hasIntervals = intervals.length > 0;
  const nodes: React.ReactNode[] = [];
  let tokCursor = 0;

  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const s = sortedPoints[i];
    const e = sortedPoints[i + 1];
    if (e <= s) continue;

    const slice = text.slice(s, e);

    let isActiveSelection = false;
    let isSearch = false;
    let isSaved = false;
    let isJustAppliedSaved = false;
    let vocabId: string | undefined;

    if (hasIntervals) {
      for (let j = 0; j < intervals.length; j++) {
        const iv = intervals[j];
        if (s < iv.start || e > iv.end) continue;
        if (iv.kind === "activeSelection") isActiveSelection = true;
        else if (iv.kind === "search") isSearch = true;
        else if (iv.kind === "saved") {
          isSaved = true;
          if (iv.isJustApplied) isJustAppliedSaved = true;
        } else if (iv.kind === "vocab" && !vocabId) {
          vocabId = iv.vocabId;
        }
      }
    }

    let readState: "none" | "current" | "spoken" | "upcoming" | "space-spoken" = "none";

    if (isImmersiveActive && tokens.length > 0 && activeWordIndex >= 0) {
      while (tokCursor < tokens.length && tokens[tokCursor].endChar <= s) {
        tokCursor++;
      }
      const tok = tokens[tokCursor];
      if (tok && s >= tok.startChar && e <= tok.endChar) {
        if (tok.isWord) {
          if (tokCursor === activeWordIndex) {
            readState = "current";
          } else if (tokCursor < activeWordIndex) {
            readState = "spoken";
          } else {
            readState = "upcoming";
          }
        } else if (tokCursor < activeWordIndex) {
          readState = "space-spoken";
        }
      }
    }

    const sliceKey = `${keyPrefix}-seg-${s}-${e}`;

    if (isActiveSelection) {
      nodes.push(
        <mark
          key={`${keyPrefix}-sel-${s}-${e}`}
          data-active-selection="true"
          data-vocab-id={vocabId}
          className={cn(
            "rounded-[2px] px-0 py-0 reader-selection-active",
            isDarkMode ? "bg-sky-400/35 text-white" : "bg-sky-500/25 text-[#21150c]",
            isSaved && "border-b-2 border-amber-400",
          )}
        >
          {slice}
        </mark>,
      );
      continue;
    }

    if (isSearch) {
      nodes.push(
        <mark
          key={`${keyPrefix}-srch-${s}-${e}`}
          data-vocab-id={vocabId}
          className={cn(
            "rounded-xs px-0.5",
            isDarkMode ? "bg-sky-400/35 text-sky-100" : "bg-sky-200/80 text-[#1b1109]",
            readState === "current" &&
              (isDarkMode ? "ring-1 ring-amber-300" : "ring-1 ring-[#8b5718]"),
          )}
        >
          {slice}
        </mark>,
      );
      continue;
    }

    if (isSaved && readState === "none") {
      nodes.push(
        <mark
          key={`${keyPrefix}-hl-${s}-${e}`}
          data-vocab-id={vocabId}
          data-just-highlighted={isJustAppliedSaved ? "true" : undefined}
          className={cn(
            "rounded-xs px-0.5 py-0.5 border-b transition-colors",
            isDarkMode
              ? "bg-amber-400/25 text-amber-200 border-amber-400/45"
              : "bg-amber-200/65 text-[#1b1109] border-amber-500/50",
            vocabId &&
              (isDarkMode
                ? "underline decoration-dotted underline-offset-[5px] decoration-amber-300/70"
                : "underline decoration-dotted underline-offset-[5px] decoration-amber-700/60"),
            isJustAppliedSaved &&
              (isDarkMode
                ? "reader-highlight-applied-dark"
                : "reader-highlight-applied"),
          )}
        >
          {slice}
        </mark>,
      );
      continue;
    }

    if (readState === "current") {
      nodes.push(
        <span
          key={sliceKey}
          data-immersive-word="current"
          data-vocab-id={vocabId}
          className={cn(
            "rounded-[2px] border-b-2",
            isDarkMode
              ? "bg-amber-400/32 text-[#fffdf9] border-amber-300"
              : "bg-[#dfa74e]/35 text-[#18120c] border-[#8b5718]",
            isSaved && "underline decoration-amber-500/80 underline-offset-4",
            vocabId && !isSaved && "underline decoration-dotted underline-offset-[5px]",
            isSaved &&
              isJustAppliedSaved &&
              (isDarkMode
                ? "reader-highlight-applied-dark"
                : "reader-highlight-applied"),
          )}
        >
          {slice}
        </span>,
      );
    } else if (readState === "spoken") {
      nodes.push(
        <span
          key={sliceKey}
          data-immersive-word="spoken"
          data-vocab-id={vocabId}
          className={cn(
            isSaved
              ? isDarkMode
                ? "bg-amber-400/28 text-amber-100 border-b border-amber-400/55"
                : "bg-amber-300/65 text-[#1b1109] border-b border-amber-600/50"
              : isDarkMode
                ? "bg-amber-400/12 text-[#f6efe3]"
                : "bg-[#e8d5b3]/45 text-[#1b1109]",
            vocabId &&
              (isDarkMode
                ? "underline decoration-dotted underline-offset-[5px] decoration-amber-400/55"
                : "underline decoration-dotted underline-offset-[5px] decoration-amber-700/50"),
            isSaved &&
              isJustAppliedSaved &&
              (isDarkMode
                ? "reader-highlight-applied-dark"
                : "reader-highlight-applied"),
          )}
        >
          {slice}
        </span>,
      );
    } else if (readState === "space-spoken") {
      nodes.push(
        <span
          key={sliceKey}
          className={cn(
            isDarkMode ? "bg-amber-400/10" : "bg-[#e8d5b3]/38",
          )}
        >
          {slice}
        </span>,
      );
    } else if (readState === "upcoming") {
      nodes.push(
        <span
          key={sliceKey}
          data-immersive-word="upcoming"
          data-vocab-id={vocabId}
          className={cn(
            isSaved
              ? isDarkMode
                ? "bg-amber-400/20 text-amber-200/80 border-b border-amber-400/40"
                : "bg-amber-200/50 text-[#21150c]/85 border-b border-amber-500/40"
              : isDarkMode
                ? "text-[#e9e0d2]/68"
                : "text-[#21150c]/68",
            vocabId &&
              (isDarkMode
                ? "underline decoration-dotted underline-offset-[5px] decoration-amber-400/45"
                : "underline decoration-dotted underline-offset-[5px] decoration-amber-700/40"),
            isSaved &&
              isJustAppliedSaved &&
              (isDarkMode
                ? "reader-highlight-applied-dark"
                : "reader-highlight-applied"),
          )}
        >
          {slice}
        </span>,
      );
    } else if (vocabId) {
      nodes.push(
        <span
          key={sliceKey}
          data-vocab-id={vocabId}
          className={cn(
            "underline decoration-dotted underline-offset-[5px] transition-colors rounded-[2px]",
            isDarkMode
              ? "decoration-amber-400/55 hover:bg-amber-400/14"
              : "decoration-amber-700/50 hover:bg-amber-500/12",
          )}
        >
          {slice}
        </span>,
      );
    } else {
      nodes.push(
        <span key={sliceKey}>{slice}</span>,
      );
    }
  }

  return nodes;
}
