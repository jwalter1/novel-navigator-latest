import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Chapter } from "../types";
import { ReadingMilestoneProgressBar } from "./ReadingMilestoneProgressBar";
import { ReadingSpeedControl } from "./ReadingSpeedControl";

export interface ReaderBottomControlsProps {
  chapters: Chapter[];
  currentChapterIndex: number;
  currentSceneIndex: number;
  currentDialogueIndex: number;
  totalSceneDialogues: number;
  hasNextPassage: boolean;
  hideChapterNumbering?: boolean;
  isDarkMode: boolean;
  isAudioEnabled: boolean;
  isAudioLoading: boolean;
  isAudioPaused: boolean;
  isActivelyReading: boolean;
  isAutoAdvance: boolean;
  readingSpeed: number;
  onPrevDialogue: () => void;
  onNextDialogue: () => void;
  onPrimaryPlayPause: () => void;
  onToggleAudioEnabled: () => void;
  onSetAutoAdvance: (enabled: boolean) => void;
  onSetReadingSpeed: (speed: number) => void;
  onJumpToChapter: (chapterIndex: number) => void;
  onOpenProgressModal: () => void;
  /** Optional supplemental control shown next to the passage counter on the left (e.g., Auto-Scroll in Stacked View). */
  leftSlot?: React.ReactNode;
  /** Stop pointer/touch/click propagation to prevent underlying stage tap handlers from firing. */
  stopPropagation?: boolean;
  className?: string;
}

export const ReaderBottomControls: React.FC<ReaderBottomControlsProps> = ({
  chapters,
  currentChapterIndex,
  currentSceneIndex,
  currentDialogueIndex,
  totalSceneDialogues,
  hasNextPassage,
  hideChapterNumbering = false,
  isDarkMode,
  isAudioEnabled,
  isAudioLoading,
  isAudioPaused,
  isActivelyReading,
  isAutoAdvance,
  readingSpeed,
  onPrevDialogue,
  onNextDialogue,
  onPrimaryPlayPause,
  onToggleAudioEnabled,
  onSetAutoAdvance,
  onSetReadingSpeed,
  onJumpToChapter,
  onOpenProgressModal,
  leftSlot,
  stopPropagation = false,
  className,
}) => {
  const sceneProgressPct =
    totalSceneDialogues > 0
      ? Math.round(((currentDialogueIndex + 1) / totalSceneDialogues) * 100)
      : 0;

  const isAtStart =
    currentChapterIndex === 0 &&
    currentSceneIndex === 0 &&
    currentDialogueIndex === 0;

  const propagationHandlers = stopPropagation
    ? {
        onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
        onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
        onTouchStart: (e: React.TouchEvent) => e.stopPropagation(),
        onTouchEnd: (e: React.TouchEvent) => e.stopPropagation(),
        onClick: (e: React.MouseEvent) => e.stopPropagation(),
      }
    : undefined;

  return (
    <footer
      {...propagationHandlers}
      className={cn(
        "relative z-40 shrink-0 border-t backdrop-blur-md px-3 sm:px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-[max(0.625rem,env(safe-area-inset-bottom))] font-sans transition-colors pointer-events-auto",
        isDarkMode
          ? "bg-[#171411]/88 border-[#2e2720]"
          : "light-vellum-footer",
        className,
      )}
    >
      <div
        className={cn(
          "max-w-6xl mx-auto mb-2 pb-1 sm:pb-1.5 border-b",
          isDarkMode ? "border-[#2a231c]" : "border-[#8f6d43]/35",
        )}
      >
        <ReadingMilestoneProgressBar
          chapters={chapters}
          currentChapterIndex={currentChapterIndex}
          currentSceneIndex={currentSceneIndex}
          currentDialogueIndex={currentDialogueIndex}
          hideChapterNumbering={hideChapterNumbering}
          isDarkMode={isDarkMode}
          variant="compact"
          onJumpToChapter={onJumpToChapter}
          onOpenProgress={onOpenProgressModal}
        />
      </div>

      <div className="max-w-6xl mx-auto flex flex-nowrap sm:flex-wrap items-center justify-between gap-2.5 sm:gap-4">
        {/* Left: Position & optional view-specific control */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
          <span
            className={cn(
              "text-xs tabular-nums whitespace-nowrap",
              isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
            )}
          >
            <span className="hidden sm:inline">Passage </span>
            <strong className={isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]"}>
              {currentDialogueIndex + 1}
            </strong>
            <span className="sm:hidden"> / {totalSceneDialogues}</span>
            <span className="hidden sm:inline">
              {" "}
              of {totalSceneDialogues} · {sceneProgressPct}%
            </span>
          </span>

          {leftSlot}
        </div>

        {/* Center: Previous / Read One-by-One (Play/Pause) / Next */}
        <div className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onPrevDialogue}
            disabled={isAtStart}
            title="Previous Passage (←, ↑, or Backspace)"
            className={cn(
              "hidden sm:inline-flex h-9 px-2.5 sm:px-3 rounded-none border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all",
              isDarkMode
                ? "border-[#332b23] bg-[#1e1a16] text-[#e0d7ca] hover:bg-[#2a241e] hover:text-white"
                : "light-vellum-btn",
            )}
          >
            <ChevronLeft className="w-4 h-4 sm:mr-1" />
            <span className="hidden sm:inline">Prev</span>
          </Button>

          <button
            type="button"
            data-play-pause-control="true"
            aria-pressed={isActivelyReading}
            onClick={onPrimaryPlayPause}
            title={
              isActivelyReading
                ? "Pause Reading (Space)"
                : isAudioPaused
                  ? "Resume Reading (Space)"
                  : "Read Passages One-by-One (Space)"
            }
            className={cn(
              "inline-flex items-center justify-center gap-1 h-8 sm:h-9 w-full sm:w-auto px-3 sm:px-5 rounded-none text-[11px] sm:text-xs font-semibold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer border outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 touch-manipulation select-none transition-colors",
              isActivelyReading
                ? isDarkMode
                  ? "bg-amber-500 border-transparent text-[#141210] hover:bg-amber-500/90 hover:text-[#141210] shadow-sm"
                  : "light-bronze-btn"
                : isDarkMode
                  ? "bg-[#d4c5b0] border-transparent text-[#141210] hover:bg-[#ddd0be] hover:text-[#141210] shadow-sm"
                  : "light-walnut-btn",
            )}
          >
            {isAudioLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin shrink-0" />
                <span className="sm:hidden">Loading</span>
                <span className="hidden sm:inline">Loading...</span>
              </>
            ) : isActivelyReading ? (
              <>
                <Pause className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                <span className="sm:hidden">Pause</span>
                <span className="hidden sm:inline">Pause Reading</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                <span className="sm:hidden">
                  {isAudioPaused ? "Resume" : "Read"}
                </span>
                <span className="hidden sm:inline">
                  {isAudioPaused ? "Resume Reading" : "Read One-by-One"}
                </span>
              </>
            )}
          </button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onNextDialogue}
            disabled={!hasNextPassage}
            title="Next Passage (→, ↓, or Enter)"
            className={cn(
              "hidden sm:inline-flex h-9 px-2.5 sm:px-3 rounded-none border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all",
              isDarkMode
                ? "border-[#332b23] bg-[#1e1a16] text-[#e0d7ca] hover:bg-[#2a241e] hover:text-white"
                : "light-vellum-btn",
            )}
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="w-4 h-4 sm:ml-1" />
          </Button>
        </div>

        {/* Right: Voice Toggle, Continuous Auto-Step, & Tempo */}
        <div className="flex items-center gap-2 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAudioEnabled}
            title={
              isAudioEnabled
                ? "Voice Narration On (Click for Silent Reading)"
                : "Voice Muted (Click to Enable Character Voices)"
            }
            className={cn(
              "h-8 w-8 px-0 sm:w-auto sm:px-2.5 border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
              isAudioEnabled
                ? isDarkMode
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                  : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471]"
                : isDarkMode
                  ? "border-[#332b23] bg-[#1b1714] text-[#9c9081] hover:text-white"
                  : "border-[#a4875e] bg-[#decaa9] text-[#6e6050] hover:text-black",
            )}
          >
            {isAudioEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {isAudioEnabled ? "Voice On" : "Muted"}
            </span>
          </button>

          {isAudioEnabled && (
            <button
              type="button"
              onClick={() => onSetAutoAdvance(!isAutoAdvance)}
              title="Automatically advance to the next dialogue when narration finishes"
              className={cn(
                "h-8 px-2.5 border text-xs font-medium hidden sm:inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                isAutoAdvance
                  ? isDarkMode
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                    : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471]"
                  : isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#9c9081] hover:text-white"
                    : "border-[#a4875e] bg-[#decaa9] text-[#6e6050] hover:text-black",
              )}
            >
              <span>Auto-Next: {isAutoAdvance ? "On" : "Off"}</span>
            </button>
          )}

          <ReadingSpeedControl
            readingSpeed={readingSpeed}
            onChangeSpeed={onSetReadingSpeed}
            isAudioEnabled={isAudioEnabled}
            isDarkMode={isDarkMode}
            variant="footer"
            className="px-2 sm:px-2.5 text-[11px] sm:text-xs gap-1 sm:gap-1.5"
          />
        </div>
      </div>
    </footer>
  );
};
