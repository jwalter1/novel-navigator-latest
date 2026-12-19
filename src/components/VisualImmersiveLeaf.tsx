import React, { useMemo } from "react";
import { cn } from "@/lib/utils";
import { Highlight } from "../services/cacheService";
import {
  renderImmersiveSegmentedText,
  TextHighlightInterval,
} from "../lib/immersiveReading";
import {
  findVocabIntervalsInText,
  ReaderVocabLookup,
} from "../lib/vocabularyExtractor";
import {
  useActiveImmersiveWordIndex,
  useLiveReadProgress,
} from "../lib/audioProgressStore";
import { findSavedHighlightSpansInText } from "../lib/highlightMatcher";

export interface VisualImmersiveProgressBarProps {
  isDarkMode: boolean;
  progressSource: "audio" | "silent";
}

/**
 * Isolated leaf progress hairline for Visual View. Subscribes directly to the
 * external playback progress store and animates with GPU-composited scaleX so
 * neither App.tsx nor browser layout ever runs on playback frames.
 */
export const VisualImmersiveProgressBar: React.FC<VisualImmersiveProgressBarProps> =
  React.memo(({ isDarkMode, progressSource }) => {
    const progress = useLiveReadProgress(true, progressSource);
    const clampedScale = Math.max(0, Math.min(1, progress));

    return (
      <div
        aria-hidden="true"
        className={cn(
          "absolute top-0 left-0 right-0 h-[2px] z-20 pointer-events-none overflow-hidden",
          isDarkMode ? "bg-[#2c251e]" : "bg-[#e7dfd1]",
        )}
      >
        <div
          className={cn(
            "h-full w-full origin-left rtl:origin-right will-change-transform",
            isDarkMode ? "bg-amber-400" : "bg-[#8b5718]",
          )}
          style={{
            transform: `scaleX(${clampedScale})`,
          }}
        />
      </div>
    );
  });
VisualImmersiveProgressBar.displayName = "VisualImmersiveProgressBar";

export interface VisualImmersiveDialogueTextProps {
  rawText: string;
  alignedOriginalText?: string;
  isTranslatedText?: boolean;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  currentDialogueHighlights: Highlight[];
  touchSelectionRange: { start: number; end: number } | null;
  recentlyAppliedHighlight: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    text: string;
  } | null;
  readerVocabLookup: ReaderVocabLookup;
  isDarkMode: boolean;
  isImmersiveReaderEnabled: boolean;
  isVisualReadAlongActive: boolean;
  progressSource: "audio" | "silent";
}

/**
 * Isolated leaf text renderer for Visual View. Memoizes highlights/selection/vocab
 * intervals and subscribes ONLY to integer word-index changes (~4-5 Hz instead of
 * 60 Hz), completely eliminating App.tsx re-renders during playback.
 */
export const VisualImmersiveDialogueText: React.FC<VisualImmersiveDialogueTextProps> =
  React.memo(
    ({
      rawText,
      alignedOriginalText,
      isTranslatedText = false,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
      currentDialogueHighlights,
      touchSelectionRange,
      recentlyAppliedHighlight,
      readerVocabLookup,
      isDarkMode,
      isImmersiveReaderEnabled,
      isVisualReadAlongActive,
      progressSource,
    }) => {
      const activeWordIndex = useActiveImmersiveWordIndex(
        isVisualReadAlongActive,
        progressSource,
        rawText,
        isTranslatedText ? alignedOriginalText : undefined,
      );

      const intervals = useMemo<TextHighlightInterval[]>(() => {
        if (!rawText) return [];
        const result: TextHighlightInterval[] = [];

        const activeStart = touchSelectionRange
          ? Math.max(
              0,
              Math.min(touchSelectionRange.start, touchSelectionRange.end),
            )
          : -1;
        const activeEnd = touchSelectionRange
          ? Math.min(
              rawText.length,
              Math.max(touchSelectionRange.start, touchSelectionRange.end),
            )
          : -1;
        const hasActiveSelection = activeStart >= 0 && activeEnd > activeStart;

        const isHighlightRecentHere = Boolean(
          recentlyAppliedHighlight &&
            recentlyAppliedHighlight.chapterIndex === chapterIndex &&
            recentlyAppliedHighlight.sceneIndex === sceneIndex &&
            recentlyAppliedHighlight.dialogueIndex === dialogueIndex &&
            recentlyAppliedHighlight.text.length > 0,
        );

        if (!isTranslatedText && currentDialogueHighlights.length > 0) {
          const spans = findSavedHighlightSpansInText(
            rawText,
            currentDialogueHighlights.map((h) => h.text),
          );
          for (const span of spans) {
            const isJustApplied = Boolean(
              isHighlightRecentHere &&
                recentlyAppliedHighlight &&
                (span.matchedText === recentlyAppliedHighlight.text ||
                  recentlyAppliedHighlight.text.includes(span.matchedText) ||
                  span.matchedText.includes(recentlyAppliedHighlight.text) ||
                  currentDialogueHighlights.some(
                    (h) => h.text.trim() === recentlyAppliedHighlight.text.trim(),
                  )),
            );
            result.push({
              start: span.start,
              end: span.end,
              kind: "saved",
              isJustApplied,
            });
          }
        }

        if (hasActiveSelection) {
          result.push({
            start: activeStart,
            end: activeEnd,
            kind: "activeSelection",
          });
        }

        if (readerVocabLookup.byForm.size > 0) {
          const vocabMatches = findVocabIntervalsInText(
            rawText,
            readerVocabLookup,
          );
          for (const vm of vocabMatches) {
            result.push({
              start: vm.start,
              end: vm.end,
              kind: "vocab",
              vocabId: vm.vocabId,
            });
          }
        }

        return result;
      }, [
        rawText,
        isTranslatedText,
        chapterIndex,
        sceneIndex,
        dialogueIndex,
        currentDialogueHighlights,
        touchSelectionRange,
        recentlyAppliedHighlight,
        readerVocabLookup,
      ]);

      if (!rawText) return null;

      return (
        <>
          {renderImmersiveSegmentedText({
            text: rawText,
            isDarkMode,
            intervals,
            immersive: {
              enabled: isImmersiveReaderEnabled,
              active: isVisualReadAlongActive,
              progress: 0,
              activeWordIndex,
            },
            keyPrefix: `${isTranslatedText ? "vis-tr" : "vis"}-${chapterIndex}-${sceneIndex}-${dialogueIndex}`,
          })}
        </>
      );
    },
  );
VisualImmersiveDialogueText.displayName = "VisualImmersiveDialogueText";
