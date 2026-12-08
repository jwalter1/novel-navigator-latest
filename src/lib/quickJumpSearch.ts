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

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitHighlightSegments(
  text: string,
  rawQuery: string,
): HighlightSegment[] {
  const trimmed = rawQuery.trim();
  if (!trimmed || !text) {
    return [{ text, highlight: false }];
  }

  const tokens = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  ).sort((a, b) => b.length - a.length);

  if (tokens.length === 0) {
    return [{ text, highlight: false }];
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);
  const lowerTokens = tokens.map((t) => t.toLowerCase());

  return parts
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      highlight: lowerTokens.includes(part.toLowerCase()),
    }));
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
