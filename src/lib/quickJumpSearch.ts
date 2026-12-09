import { Chapter } from "../types";

export interface QuickJumpResult {
  id: string;
  kind: "chapter" | "scene";
  chapterIndex: number;
  sceneIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneTitle?: string;
  sceneCount: number;
  dialogueCount: number;
  score: number;
}

export interface QuickJumpTextResult {
  id: string;
  kind: "text";
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneTitle: string;
  sceneCount: number;
  dialogueCount: number;
  snippet: string;
  speakerId?: string;
  speakerName?: string;
  matchedInModern?: boolean;
  score: number;
}

export type QuickJumpAnyResult = QuickJumpResult | QuickJumpTextResult;

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

export interface FullTextSearchResponse {
  results: QuickJumpTextResult[];
  totalMatches: number;
  truncated: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSearchText(str: string): string {
  return str
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

interface ParsedFullTextQuery {
  phrases: string[];
  tokens: string[];
  rawNoQuotes: string;
  effectiveLength: number;
}

function parseFullTextQuery(rawQuery: string): ParsedFullTextQuery {
  const normalized = normalizeSearchText(rawQuery.trim());
  const phrases: string[] = [];
  const remainder = normalized.replace(/"([^"]+)"/g, (_match, phrase: string) => {
    const clean = phrase.trim().replace(/\s+/g, " ");
    if (clean.length > 0) phrases.push(clean);
    return " ";
  });

  const tokens = Array.from(
    new Set(
      remainder
        .replace(/"/g, " ")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  );

  const rawNoQuotes = normalized.replace(/"/g, "").replace(/\s+/g, " ").trim();
  const effectiveLength = Math.max(
    rawNoQuotes.length,
    ...phrases.map((p) => p.length),
    ...tokens.map((t) => t.length),
    0,
  );

  return { phrases, tokens, rawNoQuotes, effectiveLength };
}

export function splitHighlightSegments(
  text: string,
  rawQuery: string,
): HighlightSegment[] {
  const trimmed = rawQuery.trim();
  if (!trimmed || !text) {
    return [{ text, highlight: false }];
  }

  const parsed = parseFullTextQuery(trimmed);
  const terms = Array.from(
    new Set([
      ...parsed.phrases,
      ...parsed.tokens,
      ...(parsed.phrases.length === 0 && parsed.tokens.length === 0 && parsed.rawNoQuotes
        ? [parsed.rawNoQuotes]
        : []),
    ]),
  )
    .filter((t) => t.length > 0)
    .sort((a, b) => b.length - a.length);

  if (terms.length === 0) {
    return [{ text, highlight: false }];
  }

  // Build curly-apostrophe-tolerant regex so typing don't highlights don’t in original text
  const patternParts = terms.map((term) =>
    escapeRegExp(term).replace(/'/g, "['\\u2018\\u2019\\u02BC`]"),
  );
  const regex = new RegExp(patternParts.join("|"), "gi");

  const segments: HighlightSegment[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    if (match.index > lastIdx) {
      segments.push({ text: text.slice(lastIdx, match.index), highlight: false });
    }
    segments.push({ text: match[0], highlight: true });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx), highlight: false });
  }

  return segments.length > 0 ? segments : [{ text, highlight: false }];
}

export function buildAllQuickJumpItems(
  chapters: Chapter[],
  filter: "all" | "chapters" | "scenes" = "all",
): QuickJumpResult[] {
  const items: QuickJumpResult[] = [];

  chapters.forEach((chapter, cIdx) => {
    const chapterNumber = chapter.id || cIdx + 1;
    const totalChapterDialogues = chapter.scenes.reduce(
      (acc, sc) => acc + (sc.dialogue?.length || 0),
      0,
    );

    if (filter === "all" || filter === "chapters") {
      items.push({
        id: `chapter-${cIdx}`,
        kind: "chapter",
        chapterIndex: cIdx,
        sceneIndex: 0,
        chapterNumber,
        chapterTitle: chapter.title,
        sceneCount: chapter.scenes.length,
        dialogueCount: totalChapterDialogues,
        score: 0,
      });
    }

    if (filter === "all" || filter === "scenes") {
      chapter.scenes.forEach((scene, sIdx) => {
        items.push({
          id: `scene-${cIdx}-${sIdx}`,
          kind: "scene",
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          chapterNumber,
          chapterTitle: chapter.title,
          sceneTitle: scene.title,
          sceneCount: chapter.scenes.length,
          dialogueCount: scene.dialogue?.length || 0,
          score: 0,
        });
      });
    }
  });

  return items;
}

export function searchChaptersAndScenes(
  chapters: Chapter[],
  rawQuery: string,
  options?: {
    filter?: "all" | "chapters" | "scenes";
    boostChapterIndex?: number;
  },
): QuickJumpResult[] {
  const filter = options?.filter || "all";
  const trimmed = rawQuery.trim().toLowerCase();

  if (!trimmed) {
    return buildAllQuickJumpItems(chapters, filter);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const mentionsSceneKeyword = tokens.some(
    (t) => t === "scene" || t === "sc" || t.startsWith("scene"),
  );

  const results: QuickJumpResult[] = [];

  chapters.forEach((chapter, cIdx) => {
    const chapterNumber = chapter.id || cIdx + 1;
    const chapterLabel = `chapter ${chapterNumber}`;
    const chapterShortLabel = `ch ${chapterNumber}`;
    const chapterTitleLower = (chapter.title || "").toLowerCase();
    const chapterSearchPool = `${chapterLabel} ${chapterShortLabel} ${chapterTitleLower}`;
    const totalChapterDialogues = chapter.scenes.reduce(
      (acc, sc) => acc + (sc.dialogue?.length || 0),
      0,
    );

    if (filter === "all" || filter === "chapters") {
      const allTokensInChapter = tokens.every((tok) =>
        chapterSearchPool.includes(tok),
      );

      if (allTokensInChapter) {
        let score = 50;
        if (
          chapterTitleLower === trimmed ||
          chapterLabel === trimmed ||
          chapterShortLabel === trimmed
        ) {
          score = 120;
        } else if (
          chapterTitleLower.startsWith(trimmed) ||
          chapterLabel.startsWith(trimmed)
        ) {
          score = 100;
        } else if (chapterTitleLower.includes(trimmed)) {
          score = 85;
        }

        if (options?.boostChapterIndex === cIdx) {
          score += 8;
        }

        results.push({
          id: `chapter-${cIdx}`,
          kind: "chapter",
          chapterIndex: cIdx,
          sceneIndex: 0,
          chapterNumber,
          chapterTitle: chapter.title,
          sceneCount: chapter.scenes.length,
          dialogueCount: totalChapterDialogues,
          score,
        });
      }
    }

    if (filter === "all" || filter === "scenes") {
      chapter.scenes.forEach((scene, sIdx) => {
        const sceneLabel = `scene ${sIdx}`;
        const sceneShortLabel = `sc ${sIdx}`;
        const sceneTitleLower = (scene.title || "").toLowerCase();
        const sceneOwnPool = `${sceneLabel} ${sceneShortLabel} ${sceneTitleLower}`;
        const combinedPool = `${chapterSearchPool} ${sceneOwnPool}`;

        const allTokensMatchCombined = tokens.every((tok) =>
          combinedPool.includes(tok),
        );
        if (!allTokensMatchCombined) return;

        // Avoid flooding every scene of a chapter when the user only typed "Chapter 3"
        const someTokenMatchesSceneItself =
          filter === "scenes" ||
          mentionsSceneKeyword ||
          tokens.some((tok) => sceneOwnPool.includes(tok));

        if (!someTokenMatchesSceneItself) return;

        let score = 45;
        if (sceneTitleLower === trimmed || sceneLabel === trimmed) {
          score = 115;
        } else if (sceneTitleLower.startsWith(trimmed)) {
          score = 95;
        } else if (sceneTitleLower.includes(trimmed)) {
          score = 80;
        } else if (sceneOwnPool.includes(trimmed)) {
          score = 70;
        }

        if (options?.boostChapterIndex === cIdx) {
          score += 15;
        }

        results.push({
          id: `scene-${cIdx}-${sIdx}`,
          kind: "scene",
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          chapterNumber,
          chapterTitle: chapter.title,
          sceneTitle: scene.title,
          sceneCount: chapter.scenes.length,
          dialogueCount: scene.dialogue?.length || 0,
          score,
        });
      });
    }
  });

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.chapterIndex !== b.chapterIndex) {
      return a.chapterIndex - b.chapterIndex;
    }
    if (a.kind !== b.kind) {
      return a.kind === "chapter" ? -1 : 1;
    }
    return a.sceneIndex - b.sceneIndex;
  });

  return results;
}

interface IndexedPassage {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterNumber: number;
  chapterTitle: string;
  sceneTitle: string;
  sceneCount: number;
  dialogueCount: number;
  characterId?: string;
  rawText: string;
  normText: string;
  rawModern?: string;
  normModern?: string;
}

const fullTextIndexCache = new WeakMap<Chapter[], IndexedPassage[]>();

function getIndexedPassages(chapters: Chapter[]): IndexedPassage[] {
  const cached = fullTextIndexCache.get(chapters);
  if (cached) return cached;

  const entries: IndexedPassage[] = [];
  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const chapter = chapters[cIdx];
    const chapterNumber = chapter.id || cIdx + 1;
    const chapterTitle = chapter.title || "";
    const scenes = chapter.scenes || [];
    const sceneCount = scenes.length;

    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const scene = scenes[sIdx];
      const sceneTitle = scene.title || "";
      const dialogue = scene.dialogue || [];
      const dialogueCount = dialogue.length;

      for (let dIdx = 0; dIdx < dialogue.length; dIdx++) {
        const line = dialogue[dIdx];
        const rawText = (line?.text || "").trim();
        const rawModern = line?.modernText?.trim();
        if (!rawText && !rawModern) continue;
        entries.push({
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          dialogueIndex: dIdx,
          chapterNumber,
          chapterTitle,
          sceneTitle,
          sceneCount,
          dialogueCount,
          characterId: line?.characterId,
          rawText,
          normText: normalizeSearchText(rawText),
          rawModern: rawModern || undefined,
          normModern: rawModern ? normalizeSearchText(rawModern) : undefined,
        });
      }
    }
  }

  fullTextIndexCache.set(chapters, entries);
  return entries;
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return !/[a-z0-9]/i.test(ch);
}

function hasWholeWordOccurrence(haystack: string, needle: string): boolean {
  if (!needle) return false;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) return false;
    if (
      isWordBoundaryChar(haystack[idx - 1]) &&
      isWordBoundaryChar(haystack[idx + needle.length])
    ) {
      return true;
    }
    from = idx + 1;
  }
  return false;
}

function buildMatchSnippet(
  rawText: string,
  normText: string,
  parsed: ParsedFullTextQuery,
  maxLength = 190,
): string {
  const clean = rawText.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;

  const normClean =
    clean.length === rawText.length ? normText : normalizeSearchText(clean);

  // Anchor snippet around exact phrase first, else earliest matching token
  let anchorIdx = -1;
  if (parsed.rawNoQuotes.length >= 2) {
    anchorIdx = normClean.indexOf(parsed.rawNoQuotes);
  }
  if (anchorIdx === -1) {
    for (const phrase of parsed.phrases) {
      const idx = normClean.indexOf(phrase);
      if (idx !== -1 && (anchorIdx === -1 || idx < anchorIdx)) {
        anchorIdx = idx;
      }
    }
  }
  if (anchorIdx === -1) {
    for (const tok of parsed.tokens) {
      const idx = normClean.indexOf(tok);
      if (idx !== -1 && (anchorIdx === -1 || idx < anchorIdx)) {
        anchorIdx = idx;
      }
    }
  }
  if (anchorIdx === -1) anchorIdx = 0;

  const beforeContext = 58;
  let start = Math.max(0, anchorIdx - beforeContext);
  let end = Math.min(clean.length, start + maxLength);
  if (end - start < maxLength) {
    start = Math.max(0, end - maxLength);
  }

  // Snap start forward to a clean word boundary if we cut mid-word
  if (start > 0) {
    const nextSpace = clean.indexOf(" ", start);
    if (nextSpace !== -1 && nextSpace < anchorIdx && nextSpace - start <= 18) {
      start = nextSpace + 1;
    }
  }
  // Snap end backward to a clean word boundary if we cut mid-word
  if (end < clean.length) {
    const prevSpace = clean.lastIndexOf(" ", end);
    if (prevSpace > anchorIdx + 12 && end - prevSpace <= 18) {
      end = prevSpace;
    }
  }

  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

export function searchFullTextInChapters(
  chapters: Chapter[],
  rawQuery: string,
  options?: {
    maxResults?: number;
    boostChapterIndex?: number;
    characters?: Record<string, { name: string }>;
    bookmarkedChapterSceneKeys?: Set<string>;
    showBookmarkedOnly?: boolean;
  },
): FullTextSearchResponse {
  const parsed = parseFullTextQuery(rawQuery);
  if (parsed.effectiveLength < 2 || (parsed.phrases.length === 0 && parsed.tokens.length === 0)) {
    return { results: [], totalMatches: 0, truncated: false };
  }

  const maxResults = options?.maxResults ?? 120;
  const boostChapterIndex = options?.boostChapterIndex;
  const characters = options?.characters;
  const bookmarkedOnly = Boolean(options?.showBookmarkedOnly);
  const bookmarkKeys = options?.bookmarkedChapterSceneKeys;
  const passages = getIndexedPassages(chapters);

  const scoredMatches: Array<{
    passage: IndexedPassage;
    score: number;
    matchedInModern: boolean;
  }> = [];
  let totalMatches = 0;

  const testPool = (normPool: string): number => {
    for (let i = 0; i < parsed.phrases.length; i++) {
      if (!normPool.includes(parsed.phrases[i])) return 0;
    }
    for (let i = 0; i < parsed.tokens.length; i++) {
      if (!normPool.includes(parsed.tokens[i])) return 0;
    }

    let score = 40;
    if (parsed.rawNoQuotes.length >= 2 && normPool.includes(parsed.rawNoQuotes)) {
      score += 45;
      if (hasWholeWordOccurrence(normPool, parsed.rawNoQuotes)) {
        score += 22;
      }
    } else if (parsed.phrases.length > 0) {
      score += 35;
    }

    if (parsed.tokens.length > 0) {
      let wholeWordHits = 0;
      for (let i = 0; i < parsed.tokens.length; i++) {
        if (hasWholeWordOccurrence(normPool, parsed.tokens[i])) {
          wholeWordHits += 1;
        }
      }
      if (wholeWordHits === parsed.tokens.length) {
        score += 18;
      } else if (wholeWordHits > 0) {
        score += 8;
      }
    }
    return score;
  };

  for (let i = 0; i < passages.length; i++) {
    const p = passages[i];
    if (
      bookmarkedOnly &&
      bookmarkKeys &&
      !bookmarkKeys.has(`${p.chapterIndex}:${p.sceneIndex}`) &&
      !bookmarkKeys.has(`${p.chapterIndex}:0`)
    ) {
      continue;
    }

    let score = testPool(p.normText);
    let matchedInModern = false;

    if (score === 0 && p.normModern) {
      const modernScore = testPool(p.normModern);
      if (modernScore > 0) {
        score = Math.max(1, modernScore - 6);
        matchedInModern = true;
      }
    }

    if (score === 0) continue;

    totalMatches += 1;

    if (boostChapterIndex === p.chapterIndex) {
      score += 8;
    }

    scoredMatches.push({ passage: p, score, matchedInModern });
  }

  scoredMatches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.passage.chapterIndex !== b.passage.chapterIndex) {
      return a.passage.chapterIndex - b.passage.chapterIndex;
    }
    if (a.passage.sceneIndex !== b.passage.sceneIndex) {
      return a.passage.sceneIndex - b.passage.sceneIndex;
    }
    return a.passage.dialogueIndex - b.passage.dialogueIndex;
  });

  const truncated = scoredMatches.length > maxResults;
  const topSlice = truncated ? scoredMatches.slice(0, maxResults) : scoredMatches;
  const results: QuickJumpTextResult[] = topSlice.map(({ passage: p, score, matchedInModern }) => {
    const rawSource = matchedInModern && p.rawModern ? p.rawModern : p.rawText;
    const normSource = matchedInModern && p.normModern ? p.normModern : p.normText;
    const speakerName =
      p.characterId && characters?.[p.characterId]?.name
        ? characters[p.characterId].name
        : undefined;

    return {
      id: `text-${p.chapterIndex}-${p.sceneIndex}-${p.dialogueIndex}`,
      kind: "text",
      chapterIndex: p.chapterIndex,
      sceneIndex: p.sceneIndex,
      dialogueIndex: p.dialogueIndex,
      chapterNumber: p.chapterNumber,
      chapterTitle: p.chapterTitle,
      sceneTitle: p.sceneTitle,
      sceneCount: p.sceneCount,
      dialogueCount: p.dialogueCount,
      snippet: buildMatchSnippet(rawSource, normSource, parsed),
      speakerId: p.characterId,
      speakerName,
      matchedInModern: matchedInModern || undefined,
      score,
    };
  });

  return {
    results,
    totalMatches,
    truncated,
  };
}
