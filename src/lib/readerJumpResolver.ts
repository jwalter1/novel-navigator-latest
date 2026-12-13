import type { Novel } from "../types";
import {
  matchQuoteToChapters,
  normalizeHighlightText,
} from "./highlightMatcher";

export interface JumpCoordinateTarget {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  matchText?: string;
}

export interface ResolvedJumpCoordinates {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  matchedText: boolean;
}

/**
 * Resolves bookmark/highlight/search coordinates against a loaded novel,
 * falling back cleanly across intro scene offsets and edition shifts.
 */
export function resolveJumpCoordinates(
  novelData: Novel,
  target: JumpCoordinateTarget,
): ResolvedJumpCoordinates {
  const chaptersList = novelData.chapters || [];
  if (chaptersList.length === 0) {
    return {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      matchedText: false,
    };
  }

  const norm = (str?: string) =>
    (str || "").replace(/\s+/g, " ").trim().toLowerCase();

  const rawNeedle = norm(target.matchText)
    .replace(/(?:\.\.\.|…)+$/g, "")
    .trim();
  const looseNeedle = normalizeHighlightText(
    (target.matchText || "").replace(/(?:\.\.\.|…)+$/g, ""),
  );
  const targetChapterTitle = norm(target.chapterTitle);
  const targetSceneTitle = norm(target.sceneTitle);

  const safeChapter = Math.max(
    0,
    Math.min(target.chapterIndex, chaptersList.length - 1),
  );
  const directCh = chaptersList[safeChapter];
  const safeScene = directCh?.scenes?.length
    ? Math.max(0, Math.min(target.sceneIndex, directCh.scenes.length - 1))
    : 0;
  const directSc = directCh?.scenes?.[safeScene];
  const safeDialogue = directSc?.dialogue?.length
    ? Math.max(0, Math.min(target.dialogueIndex, directSc.dialogue.length - 1))
    : 0;
  const directLine = directSc?.dialogue?.[safeDialogue];
  const directNextLine = directSc?.dialogue?.[safeDialogue + 1];

  const doesLineMatch = (lineText?: string, nextLineText?: string) => {
    if (!rawNeedle && !looseNeedle) return false;
    const lineNorm = norm(lineText);
    if (!lineNorm) return false;
    if (rawNeedle && lineNorm.includes(rawNeedle)) return true;
    if (rawNeedle.length >= 20 && rawNeedle.includes(lineNorm)) return true;

    const looseLine = normalizeHighlightText(lineText || "");
    if (looseNeedle.length >= 12 && looseLine.includes(looseNeedle)) return true;
    if (looseLine.length >= 20 && looseNeedle.includes(looseLine)) return true;

    if (nextLineText && looseNeedle.length >= 16) {
      const loosePair = `${looseLine} ${normalizeHighlightText(nextLineText)}`.trim();
      if (loosePair.includes(looseNeedle)) return true;
    }
    return false;
  };

  const isDirectIntro = Boolean(directSc?.id?.endsWith("-intro"));

  // 1. Verify if stored indices already point to the exact matching text (skipping intro cards when matchText is provided)
  if (
    directLine &&
    (!rawNeedle ||
      (!isDirectIntro && doesLineMatch(directLine.text, directNextLine?.text)))
  ) {
    return {
      chapterIndex: safeChapter,
      sceneIndex: safeScene,
      dialogueIndex: safeDialogue,
      matchedText: Boolean(rawNeedle),
    };
  }

  // 2. Search entire novel for matching passage text (handles intro scenes, repagination, punctuation differences, and index shifts)
  if (rawNeedle.length >= 6 || looseNeedle.length >= 6) {
    const needlePrefix = rawNeedle.slice(0, Math.min(40, rawNeedle.length));
    const loosePrefix = looseNeedle.slice(0, Math.min(40, looseNeedle.length));
    let bestMatch: {
      chapterIndex: number;
      sceneIndex: number;
      dialogueIndex: number;
      score: number;
    } | null = null;

    for (let cIdx = 0; cIdx < chaptersList.length; cIdx++) {
      const ch = chaptersList[cIdx];
      const chTitleNorm = norm(ch?.title);
      const chapterBonus =
        targetChapterTitle &&
        (chTitleNorm === targetChapterTitle ||
          chTitleNorm.includes(targetChapterTitle) ||
          targetChapterTitle.includes(chTitleNorm))
          ? 150
          : 0;

      const scenesList = ch?.scenes || [];
      for (let sIdx = 0; sIdx < scenesList.length; sIdx++) {
        const sc = scenesList[sIdx];
        if (sc?.id?.endsWith("-intro")) continue;
        const scTitleNorm = norm(sc?.title);
        const sceneBonus =
          targetSceneTitle &&
          (scTitleNorm === targetSceneTitle ||
            scTitleNorm.includes(targetSceneTitle) ||
            targetSceneTitle.includes(scTitleNorm))
            ? 220
            : 0;

        const dialogueList = sc?.dialogue || [];
        for (let dIdx = 0; dIdx < dialogueList.length; dIdx++) {
          const lineText = dialogueList[dIdx]?.text || "";
          const lineNorm = norm(lineText);
          if (!lineNorm) continue;
          const looseLine = normalizeHighlightText(lineText);

          let textScore = 0;
          if (lineNorm === rawNeedle || lineNorm.startsWith(rawNeedle)) {
            textScore = 1000;
          } else if (rawNeedle && lineNorm.includes(rawNeedle)) {
            textScore = 750;
          } else if (
            looseNeedle.length >= 12 &&
            looseLine.includes(looseNeedle)
          ) {
            textScore = 720;
          } else if (
            lineNorm.length >= 20 &&
            rawNeedle.startsWith(lineNorm)
          ) {
            textScore = 650;
          } else if (
            looseLine.length >= 20 &&
            looseNeedle.includes(looseLine)
          ) {
            textScore = 620;
          } else if (
            needlePrefix.length >= 16 &&
            lineNorm.includes(needlePrefix)
          ) {
            textScore = 450;
          } else if (
            loosePrefix.length >= 16 &&
            looseLine.includes(loosePrefix)
          ) {
            textScore = 430;
          } else if (
            looseNeedle.length >= 20 &&
            dIdx + 1 < dialogueList.length
          ) {
            const nextLoose = normalizeHighlightText(
              dialogueList[dIdx + 1]?.text || "",
            );
            if (nextLoose && `${looseLine} ${nextLoose}`.includes(looseNeedle)) {
              textScore = 700;
            }
          }

          if (textScore > 0) {
            const distancePenalty =
              Math.abs(cIdx - target.chapterIndex) * 5 +
              Math.abs(sIdx - target.sceneIndex) * 2 +
              Math.abs(dIdx - target.dialogueIndex) * 0.1;
            const score =
              textScore + chapterBonus + sceneBonus - distancePenalty;
            if (!bestMatch || score > bestMatch.score) {
              bestMatch = {
                chapterIndex: cIdx,
                sceneIndex: sIdx,
                dialogueIndex: dIdx,
                score,
              };
            }
          }
        }
      }
    }

    if (bestMatch) {
      return {
        chapterIndex: bestMatch.chapterIndex,
        sceneIndex: bestMatch.sceneIndex,
        dialogueIndex: bestMatch.dialogueIndex,
        matchedText: true,
      };
    }

    // 2b. Fuzzy lexical/bigram match for slightly paraphrased or older imported highlights
    if (target.matchText && looseNeedle.length >= 14) {
      const fuzzyMatch = matchQuoteToChapters(
        target.matchText,
        chaptersList,
        target.chapterTitle,
        target.sceneTitle,
      );
      if (fuzzyMatch.matched) {
        return {
          chapterIndex: fuzzyMatch.chapterIndex,
          sceneIndex: fuzzyMatch.sceneIndex,
          dialogueIndex: fuzzyMatch.dialogueIndex,
          matchedText: true,
        };
      }
    }
  }

  // 3. Fallback: match by chapterTitle + sceneTitle if indices shifted (e.g. intro scene added)
  if (targetSceneTitle) {
    let bestSceneMatch: {
      chapterIndex: number;
      sceneIndex: number;
      dialogueIndex: number;
      score: number;
    } | null = null;

    for (let cIdx = 0; cIdx < chaptersList.length; cIdx++) {
      const ch = chaptersList[cIdx];
      const chTitleNorm = norm(ch?.title);
      const chMatches =
        targetChapterTitle &&
        (chTitleNorm === targetChapterTitle ||
          chTitleNorm.includes(targetChapterTitle) ||
          targetChapterTitle.includes(chTitleNorm));
      const scenesList = ch?.scenes || [];
      for (let sIdx = 0; sIdx < scenesList.length; sIdx++) {
        const sc = scenesList[sIdx];
        const scTitleNorm = norm(sc?.title);
        if (
          scTitleNorm === targetSceneTitle ||
          scTitleNorm.includes(targetSceneTitle) ||
          targetSceneTitle.includes(scTitleNorm)
        ) {
          const dLen = sc?.dialogue?.length || 0;
          const clampedD =
            dLen > 0
              ? Math.max(0, Math.min(target.dialogueIndex, dLen - 1))
              : 0;
          const score =
            (chMatches ? 200 : 0) +
            (scTitleNorm === targetSceneTitle ? 100 : 50) -
            (Math.abs(cIdx - target.chapterIndex) * 5 +
              Math.abs(sIdx - target.sceneIndex));
          if (!bestSceneMatch || score > bestSceneMatch.score) {
            bestSceneMatch = {
              chapterIndex: cIdx,
              sceneIndex: sIdx,
              dialogueIndex: clampedD,
              score,
            };
          }
        }
      }
    }

    if (bestSceneMatch) {
      return {
        chapterIndex: bestSceneMatch.chapterIndex,
        sceneIndex: bestSceneMatch.sceneIndex,
        dialogueIndex: bestSceneMatch.dialogueIndex,
        matchedText: false,
      };
    }
  }

  return {
    chapterIndex: safeChapter,
    sceneIndex: safeScene,
    dialogueIndex: safeDialogue,
    matchedText: false,
  };
}
