import type { Chapter } from '../types';

export interface SemanticHighlightMatch {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  matchedText: string;
  similarity: number;
  version?: string;
}

export interface DiscoveredHighlightCandidate {
  id: string;
  quote: string;
  speaker: string;
  chapterHint: string;
  insight: string;
  tags: string[];
  validationConfidence?: 'high' | 'medium';
  validationNote?: string;
  verifiedPassage?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    chapterTitle: string;
    sceneTitle: string;
    matchedText: string;
    similarity?: number;
    version?: string;
  };
  semanticMatch?: SemanticHighlightMatch;
}

export interface MatchedHighlightLocation {
  matched: boolean;
  matchConfidence: 'exact' | 'fuzzy' | 'semantic' | 'chapter-hint' | 'fallback';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  /** Exact text from the matched line when an exact substring or semantic match was found. */
  matchedText?: string;
  /** Cosine similarity (0..1) when resolved via vector embeddings. */
  similarity?: number;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'that',
  'this',
  'with',
  'from',
  'have',
  'were',
  'been',
  'they',
  'their',
  'them',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'would',
  'could',
  'should',
  'into',
  'onto',
  'upon',
  'about',
  'there',
  'here',
  'then',
  'than',
  'your',
  'ours',
  'mine',
  'hers',
  'himself',
  'herself',
  'itself',
  'some',
  'such',
  'only',
  'very',
  'more',
  'most',
  'much',
  'many',
  'each',
  'every',
  'both',
  'does',
  'doing',
  'done',
  'being',
  'also',
  'just',
]);

export function normalizeHighlightText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[—–]/g, ' ')
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHighlightKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 140);
}

function tokenizeContentWords(normalized: string): string[] {
  return normalized
    .split(' ')
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function parseRomanNumeral(roman: string): number | null {
  const upper = roman.toUpperCase().trim();
  if (!/^[IVXLCDM]+$/.test(upper)) return null;
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };
  let total = 0;
  for (let i = 0; i < upper.length; i++) {
    const curr = values[upper[i]] || 0;
    const next = values[upper[i + 1]] || 0;
    total += curr < next ? -curr : curr;
  }
  return total > 0 && total < 500 ? total : null;
}

function parseChapterNumberFromHint(hint?: string): number | null {
  if (!hint) return null;
  const arabic = hint.match(/\b(?:chapter|ch\.?|book|part|letter|act|canto|section)\s*(\d{1,3})\b/i);
  if (arabic) {
    const num = Number.parseInt(arabic[1], 10);
    if (Number.isFinite(num) && num >= 1) return num;
  }
  const roman = hint.match(/\b(?:chapter|ch\.?|book|part|letter|act|canto)\s+([IVXLCDM]{1,8})\b/i);
  if (roman) {
    return parseRomanNumeral(roman[1]);
  }
  return null;
}

/**
 * Extract the exact verbatim substring from `lineText` corresponding to a normalized
 * substring match so inline reader highlighters can mark the passage directly.
 */
function extractVerbatimSpan(lineText: string, quote: string): string | undefined {
  const directIdx = lineText.toLowerCase().indexOf(quote.toLowerCase());
  if (directIdx >= 0) {
    return lineText.slice(directIdx, directIdx + quote.length).trim();
  }
  // Anchor by first 3 and last 3 alphanumeric words of the quote
  const words = quote.match(/[A-Za-z0-9']+/g);
  if (!words || words.length < 4) return undefined;
  const startPattern = words
    .slice(0, Math.min(4, words.length))
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^A-Za-z0-9\']+');
  const endPattern = words
    .slice(-Math.min(4, words.length))
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^A-Za-z0-9\']+');
  try {
    const startMatch = new RegExp(startPattern, 'i').exec(lineText);
    if (!startMatch) return undefined;
    const remainder = lineText.slice(startMatch.index);
    const endMatch = new RegExp(endPattern, 'i').exec(remainder);
    if (!endMatch) return undefined;
    const span = remainder.slice(0, endMatch.index + endMatch[0].length).trim();
    if (span.length >= 8 && span.length <= Math.max(quote.length * 1.4, 300)) {
      return span;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Matches a Gemini-discovered quote against the loaded chapters of a novel so imported
 * highlights resolve to real chapter/scene/dialogue coordinates for "Jump to highlight"
 * and inline page highlighting.
 */
export function matchQuoteToChapters(
  quote: string,
  chapters: Chapter[],
  chapterHint?: string,
  speakerHint?: string,
): MatchedHighlightLocation {
  const safeChapterFallback = (chapterHint || 'Popular Highlights').trim().slice(0, 180);
  const safeSceneFallback = (speakerHint || 'Curated Passage').trim().slice(0, 180);

  if (!chapters || chapters.length === 0) {
    return {
      matched: false,
      matchConfidence: 'fallback',
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      chapterTitle: safeChapterFallback,
      sceneTitle: safeSceneFallback,
    };
  }

  const normQuote = normalizeHighlightText(quote);
  const quoteTokens = tokenizeContentWords(normQuote);
  const uniqueQuoteTokens = new Set(quoteTokens);
  const quoteBigrams = new Set<string>();
  for (let i = 0; i < quoteTokens.length - 1; i++) {
    quoteBigrams.add(`${quoteTokens[i]} ${quoteTokens[i + 1]}`);
  }
  const hintedChapterNum = parseChapterNumberFromHint(chapterHint);

  let bestExact: MatchedHighlightLocation | null = null;
  let bestFuzzy: { score: number; location: MatchedHighlightLocation } | null = null;

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const chapter = chapters[cIdx];
    const scenes = chapter?.scenes || [];
    const chapterTitle = chapter?.title || `Chapter ${cIdx + 1}`;
    const isHintedChapter =
      hintedChapterNum !== null &&
      (cIdx + 1 === hintedChapterNum ||
        parseChapterNumberFromHint(chapterTitle) === hintedChapterNum);

    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const scene = scenes[sIdx];
      if (scene?.id?.endsWith('-intro')) continue;
      const dialogue = scene?.dialogue || [];
      const sceneTitle = scene?.title || `Scene ${sIdx + 1}`;

      for (let dIdx = 0; dIdx < dialogue.length; dIdx++) {
        const rawText = dialogue[dIdx]?.text || '';
        if (!rawText) continue;
        const normLine = normalizeHighlightText(rawText);
        if (!normLine) continue;

        // Pass 1: Direct normalized substring match
        if (normQuote.length >= 16 && normLine.includes(normQuote)) {
          const verbatim = extractVerbatimSpan(rawText, quote);
          bestExact = {
            matched: true,
            matchConfidence: 'exact',
            chapterIndex: cIdx,
            sceneIndex: sIdx,
            dialogueIndex: dIdx,
            chapterTitle,
            sceneTitle,
            matchedText: verbatim,
          };
          // If it also aligns with chapter hint (or no hint), stop immediately
          if (isHintedChapter || hintedChapterNum === null) {
            return bestExact;
          }
        }

        // Pass 1b: Quote spanning a pagination split across two adjacent dialogue lines
        if (!bestExact && normQuote.length >= 24 && dIdx + 1 < dialogue.length) {
          const nextRawText = dialogue[dIdx + 1]?.text || '';
          const normPair = nextRawText
            ? `${normLine} ${normalizeHighlightText(nextRawText)}`.trim()
            : '';
          if (normPair && normPair.includes(normQuote)) {
            bestExact = {
              matched: true,
              matchConfidence: 'exact',
              chapterIndex: cIdx,
              sceneIndex: sIdx,
              dialogueIndex: dIdx,
              chapterTitle,
              sceneTitle,
              matchedText: rawText.trim(),
            };
            if (isHintedChapter || hintedChapterNum === null) {
              return bestExact;
            }
          }
        }

        // Also check when a short dialogue line is contained inside a multi-line quote
        if (
          !bestExact &&
          normLine.length >= 24 &&
          normQuote.length > normLine.length &&
          normQuote.includes(normLine)
        ) {
          bestExact = {
            matched: true,
            matchConfidence: 'exact',
            chapterIndex: cIdx,
            sceneIndex: sIdx,
            dialogueIndex: dIdx,
            chapterTitle,
            sceneTitle,
            matchedText: rawText.trim(),
          };
        }

        // Pass 2: Content-word + bigram similarity for slightly adapted/translated passages
        if (uniqueQuoteTokens.size >= 3) {
          const lineTokens = tokenizeContentWords(normLine);
          if (lineTokens.length === 0) continue;
          const lineTokenSet = new Set(lineTokens);

          let overlap = 0;
          uniqueQuoteTokens.forEach((tok) => {
            if (lineTokenSet.has(tok)) overlap += 1;
          });

          const coverage = overlap / uniqueQuoteTokens.size;
          const lineCoverage = overlap / Math.max(1, lineTokenSet.size);
          if (coverage < 0.42 && lineCoverage < 0.55) continue;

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

          const score =
            coverage * 0.65 +
            bigramScore * 0.25 +
            Math.min(lineCoverage, 1) * 0.1 +
            (isHintedChapter ? 0.08 : 0);

          const meetsThreshold =
            (overlap >= 4 && coverage >= 0.5) ||
            (overlap >= 3 && bigramOverlap >= 1 && coverage >= 0.55) ||
            (overlap >= 5 && lineCoverage >= 0.6);

          if (meetsThreshold && (!bestFuzzy || score > bestFuzzy.score)) {
            bestFuzzy = {
              score,
              location: {
                matched: true,
                matchConfidence: 'fuzzy',
                chapterIndex: cIdx,
                sceneIndex: sIdx,
                dialogueIndex: dIdx,
                chapterTitle,
                sceneTitle,
              },
            };
          }
        }
      }
    }
  }

  if (bestExact) return bestExact;
  if (bestFuzzy) return bestFuzzy.location;

  // Pass 3: Fall back to hinted chapter (if valid in this novel) or chapter 0
  if (hintedChapterNum !== null) {
    const hintedIndex = chapters.findIndex(
      (ch, idx) =>
        idx + 1 === hintedChapterNum ||
        parseChapterNumberFromHint(ch?.title) === hintedChapterNum,
    );
    if (hintedIndex >= 0) {
      const ch = chapters[hintedIndex];
      const sc = ch?.scenes?.[0];
      return {
        matched: false,
        matchConfidence: 'chapter-hint',
        chapterIndex: hintedIndex,
        sceneIndex: 0,
        dialogueIndex: 0,
        chapterTitle: ch?.title || safeChapterFallback,
        sceneTitle: sc?.title || safeSceneFallback,
      };
    }
  }

  const firstChapter = chapters[0];
  return {
    matched: false,
    matchConfidence: 'fallback',
    chapterIndex: 0,
    sceneIndex: 0,
    dialogueIndex: 0,
    chapterTitle: safeChapterFallback || firstChapter?.title || 'Popular Highlights',
    sceneTitle: safeSceneFallback || firstChapter?.scenes?.[0]?.title || 'Curated Passage',
  };
}

function doesStoredLineMatchText(
  lineText: string | undefined,
  nextLineText: string | undefined,
  targetText: string | undefined,
): boolean {
  if (!lineText || !targetText) return false;
  const normLine = normalizeHighlightText(lineText);
  const normTarget = normalizeHighlightText(targetText);
  if (!normLine || normTarget.length < 10) return false;
  if (normLine.includes(normTarget)) return true;
  if (normLine.length >= 20 && normTarget.includes(normLine)) return true;
  if (nextLineText) {
    const normPair = `${normLine} ${normalizeHighlightText(nextLineText)}`.trim();
    if (normPair.includes(normTarget)) return true;
  }
  const targetTokens = tokenizeContentWords(normTarget);
  if (targetTokens.length >= 3) {
    const lineSet = new Set(tokenizeContentWords(normLine));
    let overlap = 0;
    for (const tok of targetTokens) {
      if (lineSet.has(tok)) overlap += 1;
    }
    if (overlap >= 3 && overlap / targetTokens.length >= 0.45) return true;
  }
  return false;
}

/**
 * Resolves a discovered highlight's location using verified server passage coordinates
 * (confirmed against the loaded runtime chapters), exact/fuzzy text matching,
 * and Cloud SQL vector embedding similarity as fallback.
 */
export function resolveDiscoveredHighlightLocation(
  candidate: DiscoveredHighlightCandidate,
  chapters: Chapter[],
): MatchedHighlightLocation {
  // 1. Prefer server-verified passage when its coordinates align with the loaded runtime chapters
  const vp = candidate.verifiedPassage;
  if (vp) {
    const ch = chapters[vp.chapterIndex];
    const sc = ch?.scenes?.[vp.sceneIndex];
    const isIntro = Boolean(sc?.id?.endsWith('-intro'));
    const lineText = sc?.dialogue?.[vp.dialogueIndex]?.text;
    const nextLineText = sc?.dialogue?.[vp.dialogueIndex + 1]?.text;
    const verifiedAtCoord =
      chapters.length === 0 ||
      (!isIntro &&
        Boolean(lineText) &&
        (doesStoredLineMatchText(lineText, nextLineText, candidate.quote) ||
          doesStoredLineMatchText(lineText, nextLineText, vp.matchedText)));

    if (verifiedAtCoord) {
      return {
        matched: true,
        matchConfidence: 'exact',
        chapterIndex: Math.max(0, vp.chapterIndex),
        sceneIndex: Math.max(0, vp.sceneIndex),
        dialogueIndex: Math.max(0, vp.dialogueIndex),
        chapterTitle: ch?.title || vp.chapterTitle || candidate.chapterHint || 'Popular Highlights',
        sceneTitle: sc?.title || vp.sceneTitle || candidate.speaker || 'Curated Passage',
        matchedText: vp.matchedText || candidate.quote,
        similarity: vp.similarity,
      };
    }
  }

  // 2. Direct lexical/fuzzy match against the loaded runtime chapters
  const textMatch = matchQuoteToChapters(
    candidate.quote,
    chapters,
    candidate.chapterHint,
    candidate.speaker,
  );
  if (textMatch.matched) {
    return textMatch;
  }

  if (vp?.matchedText && vp.matchedText !== candidate.quote) {
    const vpTextMatch = matchQuoteToChapters(
      vp.matchedText,
      chapters,
      vp.chapterTitle || candidate.chapterHint,
      candidate.speaker,
    );
    if (vpTextMatch.matched) {
      return vpTextMatch;
    }
  }

  // 3. Fallback to vector embedding similarity
  const sem = candidate.semanticMatch;
  if (sem) {
    const ch = chapters[sem.chapterIndex];
    const sc = ch?.scenes?.[sem.sceneIndex];
    const isIntro = Boolean(sc?.id?.endsWith('-intro'));
    const lineText = sc?.dialogue?.[sem.dialogueIndex]?.text;
    const lineExists =
      chapters.length === 0 || (!isIntro && Boolean(lineText));

    if (lineExists) {
      return {
        matched: true,
        matchConfidence: 'semantic',
        chapterIndex: Math.max(0, sem.chapterIndex),
        sceneIndex: Math.max(0, sem.sceneIndex),
        dialogueIndex: Math.max(0, sem.dialogueIndex),
        chapterTitle: ch?.title || sem.chapterTitle || candidate.chapterHint || 'Popular Highlights',
        sceneTitle: sc?.title || sem.sceneTitle || candidate.speaker || 'Curated Passage',
        matchedText: sem.matchedText,
        similarity: sem.similarity,
      };
    }
  }

  return textMatch;
}

export interface HighlightTextSpan {
  start: number;
  end: number;
  matchedText: string;
}

/**
 * Finds character intervals inside a single dialogue line (`rawText`) for one or more
 * saved highlight strings. Tolerates smart-quote / em-dash / whitespace differences
 * and pagination splits (where a saved highlight spans across adjacent dialogue blocks),
 * and falls back to highlighting the anchored dialogue line if a semantic/paraphrased
 * highlight was matched to this exact dialogue.
 */
export function findSavedHighlightSpansInText(
  rawText: string,
  highlightTexts: string[],
): HighlightTextSpan[] {
  if (!rawText || !highlightTexts || highlightTexts.length === 0) return [];

  const uniqueTexts = Array.from(
    new Set(highlightTexts.map((t) => (t || '').trim()).filter((t) => t.length > 0)),
  ).sort((a, b) => b.length - a.length);

  if (uniqueTexts.length === 0) return [];

  // Build normalized rawText alongside a character-index map back to original rawText offsets
  let normRaw = '';
  const indexMap: number[] = [];
  let prevWasSpace = true;
  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (/[A-Za-z0-9]/.test(ch)) {
      normRaw += ch.toLowerCase();
      indexMap.push(i);
      prevWasSpace = false;
    } else if (ch === "'" || ch === '’' || ch === '‘' || ch === '`' || ch === '´') {
      normRaw += "'";
      indexMap.push(i);
      prevWasSpace = false;
    } else if (!prevWasSpace) {
      normRaw += ' ';
      indexMap.push(i);
      prevWasSpace = true;
    }
  }
  normRaw = normRaw.trimEnd();

  const mapNormSpanToRaw = (normStart: number, normLen: number): HighlightTextSpan | null => {
    if (normStart < 0 || normLen <= 0 || normStart >= indexMap.length) return null;
    const startOrig = indexMap[normStart] ?? 0;
    const endNormIdx = Math.min(indexMap.length - 1, normStart + normLen - 1);
    let endOrig = (indexMap[endNormIdx] ?? rawText.length - 1) + 1;
    while (endOrig < rawText.length && /[.,!?;:'"”’)\]]/.test(rawText[endOrig])) {
      endOrig += 1;
    }
    if (endOrig <= startOrig) return null;
    return {
      start: startOrig,
      end: endOrig,
      matchedText: rawText.slice(startOrig, endOrig),
    };
  };

  const spans: HighlightTextSpan[] = [];
  const lowerRaw = rawText.toLowerCase();

  for (const target of uniqueTexts) {
    // 1. Exact (or case-insensitive) direct substring matches
    const lowerTarget = target.toLowerCase();
    let searchFrom = 0;
    let foundDirect = false;
    while (searchFrom < lowerRaw.length) {
      const idx = lowerRaw.indexOf(lowerTarget, searchFrom);
      if (idx === -1) break;
      spans.push({
        start: idx,
        end: idx + target.length,
        matchedText: rawText.slice(idx, idx + target.length),
      });
      foundDirect = true;
      searchFrom = idx + Math.max(1, target.length);
    }
    if (foundDirect) continue;

    // 2. Normalized index-mapped substring match (handles quotes, dashes, whitespace)
    const normTarget = normalizeHighlightText(target);
    if (normTarget.length >= 6 && normRaw.length > 0) {
      const normIdx = normRaw.indexOf(normTarget);
      if (normIdx !== -1) {
        const mapped = mapNormSpanToRaw(normIdx, normTarget.length);
        if (mapped) {
          spans.push(mapped);
          continue;
        }
      }

      // 3. Pagination-split match: saved highlight spans beyond this single paginated line
      if (normRaw.length >= 16 && normTarget.includes(normRaw)) {
        spans.push({ start: 0, end: rawText.length, matchedText: rawText });
        continue;
      }

      // 3b. Prefix of highlight begins inside this dialogue and continues onto next paginated line
      const words = normTarget.split(' ').filter(Boolean);
      if (words.length >= 4) {
        let matchedPrefix = false;
        for (let len = Math.min(words.length, 10); len >= 4; len--) {
          const prefix = words.slice(0, len).join(' ');
          if (prefix.length < 14) continue;
          const pIdx = normRaw.indexOf(prefix);
          if (pIdx !== -1) {
            const mapped = mapNormSpanToRaw(pIdx, normRaw.length - pIdx);
            if (mapped) {
              spans.push(mapped);
              matchedPrefix = true;
              break;
            }
          }
        }
        if (matchedPrefix) continue;

        // 3c. Suffix of highlight ends inside this dialogue (started on previous paginated line)
        for (let len = Math.min(words.length, 10); len >= 4; len--) {
          const suffix = words.slice(-len).join(' ');
          if (suffix.length < 14) continue;
          const sIdx = normRaw.indexOf(suffix);
          if (sIdx !== -1) {
            const mapped = mapNormSpanToRaw(0, sIdx + suffix.length);
            if (mapped) {
              spans.push(mapped);
              matchedPrefix = true;
              break;
            }
          }
        }
        if (matchedPrefix) continue;
      }
    }

    // 4. Anchored fallback: highlight is bound to this exact dialogue (e.g. semantic/edition variant)
    spans.push({ start: 0, end: rawText.length, matchedText: rawText });
  }

  return spans;
}

