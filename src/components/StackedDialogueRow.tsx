import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  Play,
  Pause,
  Volume2,
  BookOpen,
  Highlighter,
  Bookmark as BookmarkIcon,
  Mic,
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  Loader2,
  StickyNote,
  Share2,
  MoreHorizontal,
  X,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Character, DialogueLine, Scene } from "../types";
import { Bookmark, Highlight } from "../services/cacheService";
import { SelectedCharacterVoiceTarget } from "./CharacterVoiceModal";
import { CachedAsset } from "./CachedAsset";
import { PageTurnSheen } from "./DialoguePageTurn";
import {
  deriveCharacterMood,
  CharacterMoodBadgeInfo,
} from "../utils/characterMood";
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
import { useLanguage } from "../contexts/LanguageContext";

export type StackedFontSizePreset = "sm" | "base" | "lg" | "xl";

const FONT_SIZE_CLASSES: Record<StackedFontSizePreset, string> = {
  sm: "text-[14px] sm:text-[15px] leading-[1.58]",
  base: "text-[15px] sm:text-[17px] leading-[1.62]",
  lg: "text-[17px] sm:text-[19px] leading-[1.64]",
  xl: "text-[19px] sm:text-[21px] leading-[1.68]",
};

export interface StackedRowHandlers {
  registerRowRef: (rowKey: string, el: HTMLElement | null) => void;
  onRowPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onRowClick: (
    e: React.MouseEvent<HTMLElement>,
    cIdx: number,
    sIdx: number,
    dIdx: number,
    isActive: boolean,
  ) => void;
  onOpenDramatisPersonae: (charId?: string | null) => void;
  onPortraitHover: (payload: {
    speaker: Character;
    mood: CharacterMoodBadgeInfo | null;
    spriteUrl: string;
    rect: { left: number; top: number; right: number; bottom: number };
  }) => void;
  onPortraitLeave: (speakerId: string) => void;
  onPlayButtonClick: (
    cIdx: number,
    sIdx: number,
    dIdx: number,
    isActive: boolean,
  ) => void;
  onOpenVoiceModal: (target: SelectedCharacterVoiceTarget) => void;
  onRegenerateAudio?: () => void;
  onBookmarkDialogue: (
    dialogueIndex: number,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onAnnotateDialogue: (
    dialogueIndex: number,
    text: string,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onAskCompanionDialogue: (
    dialogueIndex: number,
    text: string,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onCopyLine: (rowKey: string, text: string, speakerName: string) => void;
  onShareLine?: (
    text: string,
    speakerName: string,
    chapterIndex: number,
  ) => void;
  onAdminEditDialogue?: (
    chapterIndex: number,
    sceneIndex: number,
    dialogueIndex: number,
  ) => void;
  onWordDoubleClick?: (params: {
    element: HTMLElement;
    text: string;
    clientX: number;
    clientY: number;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  }) => void;
  onTouchStartText: (e: React.TouchEvent<HTMLParagraphElement>) => void;
  onTouchEndText: (
    e: React.TouchEvent<HTMLParagraphElement>,
    text: string,
    cIdx: number,
    sIdx: number,
    dIdx: number,
  ) => void;
  onDoubleClickText: (
    e: React.MouseEvent<HTMLParagraphElement>,
    text: string,
    cIdx: number,
    sIdx: number,
    dIdx: number,
  ) => void;
}

interface LiveImmersiveRowTextProps {
  rawText: string;
  cIdx: number;
  sIdx: number;
  dIdx: number;
  isModern?: boolean;
  isTranslated?: boolean;
  originalText?: string;
  rowHighlights: Highlight[];
  searchTerm: string;
  rowSelectionStart: number | null;
  rowSelectionEnd: number | null;
  rowRecentHighlightText: string | null;
  vocabLookup?: ReaderVocabLookup | null;
  isDarkMode: boolean;
  isImmersiveReaderEnabled: boolean;
  rowImmersiveActive: boolean;
  progressSource: "audio" | "silent";
}

/**
 * Tiny leaf component that memoizes static highlight/search/vocab intervals
 * and subscribes to 60fps audio/silent playback progress ONLY when this exact
 * row has immersive word-by-word highlighting active.
 */
const LiveImmersiveRowText: React.FC<LiveImmersiveRowTextProps> = React.memo(
  ({
    rawText,
    cIdx,
    sIdx,
    dIdx,
    isModern = false,
    isTranslated = false,
    originalText,
    rowHighlights,
    searchTerm,
    rowSelectionStart,
    rowSelectionEnd,
    rowRecentHighlightText,
    vocabLookup,
    isDarkMode,
    isImmersiveReaderEnabled,
    rowImmersiveActive,
    progressSource,
  }) => {
    const isSecondaryParallel = isModern || isTranslated;
    const activeWordIndex = useActiveImmersiveWordIndex(
      rowImmersiveActive,
      progressSource,
      rawText,
      isSecondaryParallel ? originalText : undefined,
    );

    const intervals = useMemo<TextHighlightInterval[]>(() => {
      if (!rawText) return [];
      const result: TextHighlightInterval[] = [];

      const isHighlightRecentForRow = Boolean(
        rowRecentHighlightText && rowRecentHighlightText.length > 0,
      );

      if (!isSecondaryParallel && rowHighlights.length > 0) {
        const spans = findSavedHighlightSpansInText(
          rawText,
          rowHighlights.map((h) => h.text),
        );
        for (const span of spans) {
          const isJustApplied = Boolean(
            isHighlightRecentForRow &&
              rowRecentHighlightText &&
              (span.matchedText === rowRecentHighlightText ||
                rowRecentHighlightText.includes(span.matchedText) ||
                span.matchedText.includes(rowRecentHighlightText) ||
                rowHighlights.some((h) => h.text.trim() === rowRecentHighlightText.trim())),
          );
          result.push({
            start: span.start,
            end: span.end,
            kind: "saved",
            isJustApplied,
          });
        }
      }

      if (searchTerm.length > 0) {
        const escapedSearch = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const sRegex = new RegExp(`(${escapedSearch})`, "gi");
        let sm: RegExpExecArray | null;
        while ((sm = sRegex.exec(rawText)) !== null) {
          if (sm[0].length > 0) {
            result.push({
              start: sm.index,
              end: sm.index + sm[0].length,
              kind: "search",
            });
          }
        }
      }

      if (
        !isSecondaryParallel &&
        rowSelectionStart !== null &&
        rowSelectionEnd !== null
      ) {
        const selStart = Math.max(
          0,
          Math.min(rowSelectionStart, rowSelectionEnd),
        );
        const selEnd = Math.min(
          rawText.length,
          Math.max(rowSelectionStart, rowSelectionEnd),
        );
        if (selEnd > selStart) {
          result.push({
            start: selStart,
            end: selEnd,
            kind: "activeSelection",
          });
        }
      }

      if (!isTranslated && vocabLookup && vocabLookup.byForm.size > 0) {
        const vocabMatches = findVocabIntervalsInText(rawText, vocabLookup);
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
      isSecondaryParallel,
      isTranslated,
      rowHighlights,
      searchTerm,
      rowSelectionStart,
      rowSelectionEnd,
      rowRecentHighlightText,
      vocabLookup,
    ]);

    if (!rawText) return null;

    const keyTag = isTranslated ? "tr" : isModern ? "m" : "o";

    return (
      <>
        {renderImmersiveSegmentedText({
          text: rawText,
          isDarkMode,
          intervals,
          immersive: {
            enabled: isImmersiveReaderEnabled,
            active: rowImmersiveActive,
            progress: 0,
            activeWordIndex,
          },
          keyPrefix: `${keyTag}-${cIdx}-${sIdx}-${dIdx}`,
        })}
      </>
    );
  },
);
LiveImmersiveRowText.displayName = "LiveImmersiveRowText";

interface LiveActiveRowProgressBarProps {
  isDarkMode: boolean;
  progressSource: "audio" | "silent";
}

/**
 * Tiny leaf component mounted only on the active passage when audio/silent
 * playback is running. Subscribes directly to the external store and animates
 * via GPU-composited scaleX (zero layout reflow) so sibling rows never re-render.
 */
const LiveActiveRowProgressBar: React.FC<LiveActiveRowProgressBarProps> =
  React.memo(({ isDarkMode, progressSource }) => {
    const progress = useLiveReadProgress(true, progressSource);
    const scale = Math.min(1, Math.max(0, progress));

    return (
      <div
        className={cn(
          "absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden",
          isDarkMode ? "bg-[#2c251e]" : "bg-[#bda178]",
        )}
      >
        <div
          className={cn(
            "h-full w-full origin-left rtl:origin-right will-change-transform",
            isDarkMode ? "bg-amber-400" : "bg-[#8b6328]",
          )}
          style={{ transform: `scaleX(${scale})` }}
        />
      </div>
    );
  });
LiveActiveRowProgressBar.displayName = "LiveActiveRowProgressBar";

export interface StackedDialogueRowProps {
  rowKey: string;
  cIdx: number;
  sIdx: number;
  dIdx: number;
  line: DialogueLine;
  scene: Scene;
  speaker?: Character;
  spriteUrl: string;
  assetVersion: number;
  isActive: boolean;
  isPast: boolean;
  isCopied: boolean;
  rowBookmarks: Bookmark[];
  rowHighlights: Highlight[];
  rowSelectionStart: number | null;
  rowSelectionEnd: number | null;
  rowRecentHighlightText: string | null;
  searchTerm: string;
  vocabLookup?: ReaderVocabLookup | null;
  isDarkMode: boolean;
  isImmersiveReaderEnabled: boolean;
  rowImmersiveActive: boolean;
  showProgressBar: boolean;
  inactiveDimState: "none" | "dim" | "soft";
  playButtonState: "pause" | "resume" | "play" | "fromHere";
  activeStatus: "loading" | "speaking" | "paused" | "reading" | "active" | null;
  canRegenerateAudio: boolean;
  isAudioLoadingForActive: boolean;
  progressSource: "audio" | "silent";
  readerTypography: "serif" | "sans";
  fontSize: StackedFontSizePreset;
  isShakespeareWork: boolean;
  showModernEnglish: boolean;
  translatedText?: string | null;
  translationLanguageLabel?: string;
  translationDir?: "ltr" | "rtl";
  showBilingualOriginal?: boolean;
  prefersReducedMotion: boolean;
  activePageDirection: 1 | -1;
  chapterFadeGen: number;
  chapterTextDelay: number;
  handlersRef: React.RefObject<StackedRowHandlers>;
}

export const StackedDialogueRow: React.FC<StackedDialogueRowProps> = React.memo(
  ({
    rowKey,
    cIdx,
    sIdx,
    dIdx,
    line,
    scene,
    speaker,
    spriteUrl,
    assetVersion,
    isActive,
    isPast,
    isCopied,
    rowBookmarks,
    rowHighlights,
    rowSelectionStart,
    rowSelectionEnd,
    rowRecentHighlightText,
    searchTerm,
    vocabLookup,
    isDarkMode,
    isImmersiveReaderEnabled,
    rowImmersiveActive,
    showProgressBar,
    inactiveDimState,
    playButtonState,
    activeStatus,
    canRegenerateAudio,
    isAudioLoadingForActive,
    progressSource,
    readerTypography,
    fontSize,
    isShakespeareWork,
    showModernEnglish,
    translatedText,
    translationLanguageLabel,
    translationDir,
    showBilingualOriginal,
    prefersReducedMotion,
    activePageDirection,
    chapterFadeGen,
    chapterTextDelay,
    handlersRef,
  }) => {
    const speakerName = speaker?.name || "Narrator";
    const isBookmarked = rowBookmarks.length > 0;
    const shouldFadeChapterText = chapterFadeGen > 0;

    const mood = useMemo(
      () =>
        speaker
          ? deriveCharacterMood({
              dialogue: line,
              scene,
              dialogueIndex: dIdx,
              character: speaker,
            })
          : null,
      [speaker, line, scene, dIdx],
    );

    const [isOptionsOpen, setIsOptionsOpen] = useState(false);

    const handleOpenVoiceTarget = () => {
      if (speaker) {
        handlersRef.current?.onOpenVoiceModal({
          id: speaker.id,
          name: speaker.name,
          gender: speaker.gender,
          description: speaker.description,
          personality: speaker.personality,
        });
      } else {
        handlersRef.current?.onOpenVoiceModal({
          id: "narrator",
          name: "Narrator",
          gender: "male",
          description: "A clear, expressive literary narrator voice.",
        });
      }
    };

    const { t } = useLanguage();

    const hasNotes = useMemo(
      () =>
        rowBookmarks.some((b) => b.note) ||
        rowHighlights.some((h) => h.note || h.aiInsight),
      [rowBookmarks, rowHighlights],
    );

    return (
      <article
        data-row-key={rowKey}
        data-chapter-index={cIdx}
        data-scene-index={sIdx}
        data-dialogue-index={dIdx}
        data-active-dialogue-row={isActive ? "true" : undefined}
        ref={(el) => {
          handlersRef.current?.registerRowRef(rowKey, el);
        }}
        onPointerDown={(e) => {
          handlersRef.current?.onRowPointerDown(e);
        }}
        onClick={(e) => {
          handlersRef.current?.onRowClick(e, cIdx, sIdx, dIdx, isActive);
        }}
        className={cn(
          "group relative w-full min-w-0 max-w-full overflow-hidden touch-pan-y border transition-[background-color,border-color,box-shadow,opacity] duration-300 ease-out motion-reduce:transition-none px-3.5 py-2.5 sm:px-4 sm:py-3 cursor-pointer",
          isActive
            ? isDarkMode
              ? "bg-[#1d1813]/95 border-amber-500/60 shadow-[0_10px_28px_rgba(0,0,0,0.48)] opacity-100"
              : "light-reading-sheet-active opacity-100"
            : cn(
                inactiveDimState === "dim"
                  ? "opacity-48 hover:opacity-100"
                  : inactiveDimState === "soft"
                    ? "opacity-75 hover:opacity-100"
                    : "",
                isPast
                  ? isDarkMode
                    ? "bg-[#14110f]/86 border-[#2b241d] hover:border-[#3e342a] hover:bg-[#191511]/92"
                    : "light-reading-sheet-past"
                  : isDarkMode
                    ? "bg-[#171410]/90 border-[#2d261f] hover:border-[#42382e] hover:bg-[#1b1713]/94"
                    : "light-reading-sheet-idle",
              ),
        )}
      >
        {isActive && (
          <>
            <motion.div
              layoutId="stackedActiveBlockBar"
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      type: "spring",
                      stiffness: 420,
                      damping: 36,
                      mass: 0.75,
                    }
              }
              aria-hidden="true"
              className={cn(
                "absolute left-0 top-0 bottom-0 w-[3px] pointer-events-none",
                isDarkMode
                  ? "bg-amber-400"
                  : "bg-gradient-to-b from-[#b0762c] via-[#8c5517] to-[#6d400e]",
              )}
            />
            <PageTurnSheen
              direction={activePageDirection}
              isDarkMode={isDarkMode}
              reducedMotion={prefersReducedMotion}
            />
          </>
        )}

        {/* Row Top Attribution, Inline Hover Tools & Status Header */}
        <div className="flex items-center justify-between gap-2 mb-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            {speaker ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onPortraitLeave(speaker.id);
                  handlersRef.current?.onOpenDramatisPersonae(speaker.id);
                }}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  handlersRef.current?.onPortraitHover({
                    speaker,
                    mood,
                    spriteUrl,
                    rect: {
                      left: rect.left,
                      top: rect.top,
                      right: rect.right,
                      bottom: rect.bottom,
                    },
                  });
                }}
                onMouseLeave={() =>
                  handlersRef.current?.onPortraitLeave(speaker.id)
                }
                onFocus={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  handlersRef.current?.onPortraitHover({
                    speaker,
                    mood,
                    spriteUrl,
                    rect: {
                      left: rect.left,
                      top: rect.top,
                      right: rect.right,
                      bottom: rect.bottom,
                    },
                  });
                }}
                onBlur={() => handlersRef.current?.onPortraitLeave(speaker.id)}
                aria-label={`View ${speaker.name} in Dramatis Personae`}
                className={cn(
                  "relative w-7 h-7 sm:w-8 sm:h-8 overflow-hidden border shrink-0 transition-transform hover:scale-105 cursor-pointer",
                  isActive
                    ? isDarkMode
                      ? "border-amber-400/70 bg-[#262019]"
                      : "border-[#9c7336] bg-[#c5ac85]"
                    : isDarkMode
                      ? "border-[#342c24] bg-[#211c17]"
                      : "border-[#9b7d53] bg-[#c1a67e]",
                )}
              >
                <span
                  aria-hidden={Boolean(spriteUrl)}
                  className="w-full h-full flex items-center justify-center text-[11px] font-serif font-bold select-none"
                >
                  {speaker.name.charAt(0)}
                </span>
                {spriteUrl ? (
                  <CachedAsset
                    src={spriteUrl}
                    alt={speaker.name}
                    store="sprites"
                    refreshKey={assetVersion}
                    hideSpinner
                    smoothFade
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : null}
              </button>
            ) : null}

            <div className="min-w-0 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              {speaker ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current?.onOpenDramatisPersonae(speaker.id);
                  }}
                  className={cn(
                    "text-[11px] sm:text-xs font-sans font-bold uppercase tracking-[0.12em] hover:underline underline-offset-4 truncate cursor-pointer",
                    isActive
                      ? isDarkMode
                        ? "text-amber-200"
                        : "text-[#21150c]"
                      : isDarkMode
                        ? "text-[#dfd6c9]"
                        : "text-[#3b3126]",
                  )}
                >
                  {speaker.name}
                </button>
              ) : (
                <span
                  className={cn(
                    "text-[10px] sm:text-[11px] font-sans font-semibold uppercase tracking-[0.16em]",
                    isActive
                      ? isDarkMode
                        ? "text-amber-300/90"
                        : "text-[#78592b]"
                      : isDarkMode
                        ? "text-[#9d9080]"
                        : "text-[#716353]",
                  )}
                >
                  {t("narration")}
                </span>
              )}

              {mood && (
                <span
                  className={cn(
                    "text-[10px] font-sans uppercase tracking-[0.12em]",
                    isDarkMode ? "text-[#9b8f7f]" : "text-[#756757]",
                  )}
                >
                  · {mood.label}
                </span>
              )}
            </div>
          </div>

          {/* Right: Status + Bookmark Indicator + Passage Number + Unobtrusive ... Options Toggle */}
          <div className="flex items-center gap-1.5 shrink-0 font-sans">
            {activeStatus && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-widest whitespace-nowrap",
                  isDarkMode ? "text-amber-300" : "text-[#8b6328]",
                )}
              >
                {activeStatus === "loading" ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{t("loadingVoice")}</span>
                  </>
                ) : activeStatus === "speaking" ? (
                  <>
                    <Volume2 className="w-3 h-3" />
                    <span>{t("speaking")}</span>
                  </>
                ) : activeStatus === "paused" ? (
                  <>
                    <Pause className="w-3 h-3" />
                    <span>{t("paused")}</span>
                  </>
                ) : activeStatus === "reading" ? (
                  <>
                    <BookOpen className="w-3 h-3" />
                    <span>{t("reading")}</span>
                  </>
                ) : (
                  <span>{t("active")}</span>
                )}
              </span>
            )}

            {isBookmarked && (
              <BookmarkIcon
                className={cn(
                  "w-3 h-3 fill-current",
                  isDarkMode ? "text-amber-400" : "text-amber-600",
                )}
              />
            )}

            <span
              className={cn(
                "text-[11px] font-mono tabular-nums",
                isActive
                  ? isDarkMode
                    ? "text-amber-200 font-semibold"
                    : "text-[#5c3d14] font-semibold"
                  : isDarkMode
                    ? "text-[#84786a]"
                    : "text-[#807362]",
              )}
            >
              #{String(dIdx + 1).padStart(2, "0")}
            </span>

            {/* Unobtrusive passage options toggle (mobile + desktop) */}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setIsOptionsOpen((prev) => !prev);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && isOptionsOpen) {
                  e.stopPropagation();
                  setIsOptionsOpen(false);
                }
              }}
              title={
                isOptionsOpen ? "Close passage options" : "Passage options"
              }
              aria-label={
                isOptionsOpen ? "Close passage options" : "Passage options"
              }
              aria-expanded={isOptionsOpen}
              className={cn(
                "h-7 w-7 -mr-1 inline-flex items-center justify-center shrink-0 touch-manipulation cursor-pointer bg-transparent border-0 transition-[color,opacity]",
                isOptionsOpen
                  ? cn(
                      "opacity-100",
                      isDarkMode
                        ? "text-amber-300 sm:hover:text-amber-200"
                        : "text-[#5c3d14] sm:hover:text-[#21150c]",
                    )
                  : cn(
                      "sm:opacity-45 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100",
                      isActive
                        ? isDarkMode
                          ? "text-amber-200/85 active:text-amber-200 sm:hover:text-amber-200"
                          : "text-[#6b481b] active:text-[#21150c] sm:hover:text-[#21150c]"
                        : isDarkMode
                          ? "text-[#9a8e7f] active:text-white sm:hover:text-amber-200"
                          : "text-[#7d6c58] active:text-[#21150c] sm:hover:text-[#21150c]",
                    ),
              )}
            >
              {isOptionsOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <MoreHorizontal className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Passage Options Tray — directly below the ... header (Mobile: 4-option grid, Desktop: right-aligned compact row) */}
        {isOptionsOpen && (
          <>
            {/* Mobile-only 4-option tray */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              role="toolbar"
              aria-label="Passage options"
              className={cn(
                "sm:hidden mt-1.5 mb-2.5 pb-2.5 border-b grid gap-1.5 font-sans",
                handlersRef.current?.onShareLine ? "grid-cols-4" : "grid-cols-3",
                isDarkMode ? "border-[#2f2720]" : "border-[#c7ad87]",
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onBookmarkDialogue(dIdx, cIdx, sIdx);
                }}
                className={cn(
                  "min-h-[44px] px-1.5 py-1.5 border flex flex-col items-center justify-center gap-1 text-[10px] font-medium leading-none touch-manipulation cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] active:bg-[#2a231c]"
                    : "light-vellum-btn",
                )}
              >
                <BookmarkIcon
                  className={cn(
                    "w-3.5 h-3.5 shrink-0",
                    isBookmarked && "fill-current text-amber-500",
                  )}
                />
                <span className="truncate max-w-full">
                  {isBookmarked ? t("saved") : t("bookmark")}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onAnnotateDialogue(
                    dIdx,
                    line.text,
                    cIdx,
                    sIdx,
                  );
                }}
                className={cn(
                  "min-h-[44px] px-1.5 py-1.5 border flex flex-col items-center justify-center gap-1 text-[10px] font-medium leading-none touch-manipulation cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] active:bg-[#2a231c]"
                    : "light-vellum-btn",
                )}
              >
                <Highlighter className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">{t("highlight")}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onAskCompanionDialogue(
                    dIdx,
                    line.text,
                    cIdx,
                    sIdx,
                  );
                }}
                className={cn(
                  "min-h-[44px] px-1.5 py-1.5 border flex flex-col items-center justify-center gap-1 text-[10px] font-medium leading-none touch-manipulation cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] active:bg-[#2a231c]"
                    : "light-vellum-btn",
                )}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">{t("explain")}</span>
              </button>

              {handlersRef.current?.onShareLine && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current?.onShareLine?.(
                      line.text,
                      speakerName,
                      cIdx,
                    );
                  }}
                  className={cn(
                    "min-h-[44px] px-1.5 py-1.5 border flex flex-col items-center justify-center gap-1 text-[10px] font-medium leading-none touch-manipulation cursor-pointer transition-colors",
                    isDarkMode
                      ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] active:bg-[#2a231c]"
                      : "light-vellum-btn",
                  )}
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-full">{t("share")}</span>
                </button>
              )}

              {handlersRef.current?.onAdminEditDialogue && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsOptionsOpen(false);
                    handlersRef.current?.onAdminEditDialogue?.(cIdx, sIdx, dIdx);
                  }}
                  className={cn(
                    "min-h-[44px] px-1.5 py-1.5 border flex flex-col items-center justify-center gap-1 text-[10px] font-medium leading-none touch-manipulation cursor-pointer transition-colors",
                    isDarkMode
                      ? "border-amber-500/45 bg-amber-500/12 text-amber-200 active:bg-amber-500/20"
                      : "border-amber-700/45 bg-amber-100/80 text-[#5c3208]",
                  )}
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-full">Edit</span>
                </button>
              )}
            </div>

            {/* Desktop expandable passage options row directly below ... */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setIsOptionsOpen(false);
                }
              }}
              role="toolbar"
              aria-label="Passage options"
              className={cn(
                "hidden sm:flex flex-wrap items-center justify-end gap-1.5 mt-1 mb-2.5 pb-2 border-b font-sans",
                isDarkMode ? "border-[#2f2720]" : "border-[#c7ad87]",
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onPlayButtonClick(
                    cIdx,
                    sIdx,
                    dIdx,
                    isActive,
                  );
                }}
                title={
                  playButtonState === "pause"
                    ? "Pause Reading (Space)"
                    : playButtonState === "resume"
                      ? "Resume Reading (Space)"
                      : playButtonState === "play"
                        ? "Read One-by-One (Space)"
                        : "Read From Here"
                }
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-amber-300 hover:text-amber-200 hover:border-amber-500/50 hover:bg-[#26201a]"
                    : "light-vellum-btn text-[#78531f]",
                )}
              >
                {playButtonState === "pause" ? (
                  <Pause className="w-3 h-3 shrink-0" />
                ) : (
                  <Play className="w-3 h-3 shrink-0" />
                )}
                <span>
                  {playButtonState === "pause"
                    ? t("pause")
                    : playButtonState === "resume"
                      ? t("resume")
                      : playButtonState === "play"
                        ? t("read")
                        : t("readHere")}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenVoiceTarget();
                }}
                title={`Assign or Search Voice for ${speakerName}`}
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                    : "light-vellum-btn",
                )}
              >
                <Mic className="w-3 h-3 shrink-0" />
                <span>{t("voice")}</span>
              </button>

              {canRegenerateAudio && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current?.onRegenerateAudio?.();
                  }}
                  disabled={isAudioLoadingForActive}
                  title={t("regenerate")}
                  className={cn(
                    "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors disabled:opacity-50",
                    isDarkMode
                      ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                      : "light-vellum-btn",
                  )}
                >
                  <RefreshCw className="w-3 h-3 shrink-0" />
                  <span>{t("regenerate")}</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onBookmarkDialogue(dIdx, cIdx, sIdx);
                }}
                title={isBookmarked ? t("saved") : t("bookmark")}
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                    : "light-vellum-btn",
                )}
              >
                <BookmarkIcon
                  className={cn(
                    "w-3 h-3 shrink-0",
                    isBookmarked && "fill-current text-amber-500",
                  )}
                />
                <span>{isBookmarked ? t("saved") : t("bookmark")}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onAnnotateDialogue(
                    dIdx,
                    line.text,
                    cIdx,
                    sIdx,
                  );
                }}
                title={t("highlight")}
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                    : "light-vellum-btn",
                )}
              >
                <Highlighter className="w-3 h-3 shrink-0" />
                <span>{t("highlight")}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onAskCompanionDialogue(
                    dIdx,
                    line.text,
                    cIdx,
                    sIdx,
                  );
                }}
                title={t("explain")}
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                    : "light-vellum-btn",
                )}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>{t("explain")}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlersRef.current?.onCopyLine(
                    rowKey,
                    line.text,
                    speakerName,
                  );
                }}
                title={t("copy")}
                className={cn(
                  "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                    : "light-vellum-btn",
                )}
              >
                {isCopied ? (
                  <Check className="w-3 h-3 shrink-0 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3 shrink-0" />
                )}
                <span>{isCopied ? t("copied") : t("copy")}</span>
              </button>

              {handlersRef.current?.onShareLine && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlersRef.current?.onShareLine?.(
                      line.text,
                      speakerName,
                      cIdx,
                    );
                  }}
                  title={t("share")}
                  className={cn(
                    "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                    isDarkMode
                      ? "border-[#3a3026] bg-[#1e1a15] text-[#d7ccbc] hover:text-white hover:border-[#524436] hover:bg-[#26201a]"
                      : "light-vellum-btn",
                  )}
                >
                  <Share2 className="w-3 h-3 shrink-0" />
                  <span>{t("share")}</span>
                </button>
              )}

              {handlersRef.current?.onAdminEditDialogue && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsOptionsOpen(false);
                    handlersRef.current?.onAdminEditDialogue?.(cIdx, sIdx, dIdx);
                  }}
                  title="Edit text or reassign speaker (Admin)"
                  className={cn(
                    "h-7 px-2.5 border inline-flex items-center gap-1.5 text-[11px] font-medium leading-none cursor-pointer transition-colors",
                    isDarkMode
                      ? "border-amber-500/45 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20 hover:border-amber-400/60"
                      : "border-amber-700/45 bg-amber-100/80 text-[#5c3208] hover:bg-amber-200/80",
                  )}
                >
                  <Pencil className="w-3 h-3 shrink-0" />
                  <span>Edit / Reassign</span>
                </button>
              )}
            </div>
          </>
        )}

        {/* Dialogue / Prose Body */}
        <motion.p
          key={`${rowKey}-chfade-${chapterFadeGen}`}
          initial={
            shouldFadeChapterText
              ? prefersReducedMotion
                ? { opacity: 0.35 }
                : { opacity: 0, y: 5 }
              : false
          }
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: prefersReducedMotion ? 0.16 : 0.38,
            delay: chapterTextDelay,
            ease: [0.22, 1, 0.36, 1],
          }}
          data-reader-selectable="true"
          data-chapter-index={cIdx}
          data-scene-index={sIdx}
          data-dialogue-index={dIdx}
          onDoubleClick={(e) => {
            handlersRef.current?.onDoubleClickText(
              e,
              line.text,
              cIdx,
              sIdx,
              dIdx,
            );
          }}
          onTouchStart={(e) => {
            handlersRef.current?.onTouchStartText(e);
          }}
          onTouchEnd={(e) => {
            handlersRef.current?.onTouchEndText(e, line.text, cIdx, sIdx, dIdx);
          }}
          className={cn(
            readerTypography === "sans"
              ? "font-reader-sans"
              : "font-reader-serif",
            "transition-colors cursor-text select-text break-words [overflow-wrap:anywhere]",
            isShakespeareWork && "whitespace-pre-line",
            FONT_SIZE_CLASSES[fontSize],
            !speaker && "italic",
            line.style === "italic" && "italic",
            isActive
              ? isDarkMode
                ? "text-[#f5efe6] selection:bg-amber-500/35"
                : "text-[#1b1109] selection:bg-amber-300/45"
              : isPast
                ? isDarkMode
                  ? "text-[#bfb4a6] selection:bg-amber-500/30"
                  : "text-[#4a4137] selection:bg-amber-300/40"
                : isDarkMode
                  ? "text-[#e3dacd] selection:bg-amber-500/30"
                  : "text-[#221e1a] selection:bg-amber-300/40",
          )}
        >
          {translatedText ? (
            <span dir={translationDir} className="block">
              <LiveImmersiveRowText
                rawText={translatedText}
                cIdx={cIdx}
                sIdx={sIdx}
                dIdx={dIdx}
                isTranslated
                originalText={line.text}
                rowHighlights={rowHighlights}
                searchTerm={searchTerm}
                rowSelectionStart={null}
                rowSelectionEnd={null}
                rowRecentHighlightText={null}
                vocabLookup={null}
                isDarkMode={isDarkMode}
                isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                rowImmersiveActive={rowImmersiveActive}
                progressSource={progressSource}
              />
            </span>
          ) : (
            <LiveImmersiveRowText
              rawText={line.text}
              cIdx={cIdx}
              sIdx={sIdx}
              dIdx={dIdx}
              rowHighlights={rowHighlights}
              searchTerm={searchTerm}
              rowSelectionStart={rowSelectionStart}
              rowSelectionEnd={rowSelectionEnd}
              rowRecentHighlightText={rowRecentHighlightText}
              vocabLookup={vocabLookup}
              isDarkMode={isDarkMode}
              isImmersiveReaderEnabled={isImmersiveReaderEnabled}
              rowImmersiveActive={rowImmersiveActive}
              progressSource={progressSource}
            />
          )}
        </motion.p>

        {/* Inline Original Passage Block (displayed beneath translated text when bilingual mode is enabled) */}
        {translatedText && showBilingualOriginal && (
          <div
            dir="ltr"
            className={cn(
              "mt-2.5 pt-2.5 ps-3 border-t border-s-2 transition-colors",
              isActive
                ? isDarkMode
                  ? "border-t-[#2e261f] border-s-amber-400/75"
                  : "border-t-[#e6dccb] border-s-[#9c7336]"
                : isDarkMode
                  ? "border-t-[#26201a] border-s-[#3d342b]"
                  : "border-t-[#eae1d2] border-s-[#d4c5b0]",
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span
                className={cn(
                  "text-[10px] font-sans uppercase tracking-[0.16em] font-semibold",
                  isActive
                    ? isDarkMode
                      ? "text-amber-300/90"
                      : "text-[#78531f]"
                    : isDarkMode
                      ? "text-[#9c9080]"
                      : "text-[#6f6150]",
                )}
              >
                {t("inlineOriginal")}
              </span>
              {rowImmersiveActive && isImmersiveReaderEnabled && (
                <span
                  className={cn(
                    "text-[10px] font-sans uppercase tracking-[0.14em] font-semibold",
                    isDarkMode ? "text-amber-300" : "text-[#78350f]",
                  )}
                >
                  {t("synced")}
                </span>
              )}
            </div>
            <p
              data-reader-selectable="true"
              data-chapter-index={cIdx}
              data-scene-index={sIdx}
              data-dialogue-index={dIdx}
              onDoubleClick={(e) => {
                handlersRef.current?.onDoubleClickText(
                  e,
                  line.text,
                  cIdx,
                  sIdx,
                  dIdx,
                );
              }}
              onTouchStart={(e) => {
                handlersRef.current?.onTouchStartText(e);
              }}
              onTouchEnd={(e) => {
                handlersRef.current?.onTouchEndText(
                  e,
                  line.text,
                  cIdx,
                  sIdx,
                  dIdx,
                );
              }}
              className={cn(
                readerTypography === "serif"
                  ? "font-reader-serif"
                  : "font-reader-sans",
                "leading-[1.68] cursor-text select-text break-words [overflow-wrap:anywhere]",
                isShakespeareWork && "whitespace-pre-line",
                isDarkMode ? "text-[#ded4c6]/90" : "text-[#2c2117]/90",
              )}
            >
              <LiveImmersiveRowText
                rawText={line.text}
                cIdx={cIdx}
                sIdx={sIdx}
                dIdx={dIdx}
                rowHighlights={rowHighlights}
                searchTerm={searchTerm}
                rowSelectionStart={rowSelectionStart}
                rowSelectionEnd={rowSelectionEnd}
                rowRecentHighlightText={rowRecentHighlightText}
                vocabLookup={vocabLookup}
                isDarkMode={isDarkMode}
                isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                rowImmersiveActive={rowImmersiveActive}
                progressSource={progressSource}
              />
            </p>
          </div>
        )}

        {/* Parallel Synchronized Modern English Translation (Shakespeare Plays) */}
        {isShakespeareWork && showModernEnglish && line.modernText?.trim() && (
          <div
            className={cn(
              "mt-2.5 pt-2.5 pl-3 border-t border-l-2 transition-colors",
              isActive
                ? isDarkMode
                  ? "border-t-[#2e261f] border-l-amber-400/75"
                  : "border-t-[#e6dccb] border-l-[#9c7336]"
                : isDarkMode
                  ? "border-t-[#26201a] border-l-[#3d342b]"
                  : "border-t-[#eae1d2] border-l-[#d4c5b0]",
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span
                className={cn(
                  "text-[10px] font-sans uppercase tracking-[0.16em] font-semibold",
                  isActive
                    ? isDarkMode
                      ? "text-amber-300/90"
                      : "text-[#78531f]"
                    : isDarkMode
                      ? "text-[#9c9080]"
                      : "text-[#6f6150]",
                )}
              >
                {t("modernEnglishFull")}
              </span>
              {rowImmersiveActive && (
                <span
                  className={cn(
                    "text-[10px] font-sans uppercase tracking-[0.14em] font-semibold",
                    isDarkMode ? "text-amber-300" : "text-[#78350f]",
                  )}
                >
                  {t("syncedReadAlong")}
                </span>
              )}
            </div>
            <motion.p
              key={`${rowKey}-modern-chfade-${chapterFadeGen}`}
              initial={
                shouldFadeChapterText
                  ? prefersReducedMotion
                    ? { opacity: 0.35 }
                    : { opacity: 0, y: 4 }
                  : false
              }
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0.16 : 0.38,
                delay:
                  chapterTextDelay +
                  (shouldFadeChapterText && !prefersReducedMotion ? 0.03 : 0),
                ease: [0.22, 1, 0.36, 1],
              }}
              className={cn(
                readerTypography === "sans"
                  ? "font-reader-sans"
                  : "font-reader-serif",
                "whitespace-pre-line break-words leading-relaxed",
                fontSize === "xl"
                  ? "text-[16px] sm:text-[18px]"
                  : fontSize === "lg"
                    ? "text-[15px] sm:text-[16px]"
                    : "text-[13.5px] sm:text-[14.5px]",
                line.style === "italic" && "italic",
                isActive
                  ? isDarkMode
                    ? "text-[#e9e0d3]"
                    : "text-[#21150c]"
                  : isDarkMode
                    ? "text-[#bdb1a0]"
                    : "text-[#4e4336]",
              )}
            >
              <LiveImmersiveRowText
                rawText={line.modernText.trim()}
                cIdx={cIdx}
                sIdx={sIdx}
                dIdx={dIdx}
                isModern
                originalText={line.text}
                rowHighlights={rowHighlights}
                searchTerm={searchTerm}
                rowSelectionStart={null}
                rowSelectionEnd={null}
                rowRecentHighlightText={null}
                vocabLookup={vocabLookup}
                isDarkMode={isDarkMode}
                isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                rowImmersiveActive={rowImmersiveActive}
                progressSource={progressSource}
              />
            </motion.p>
          </div>
        )}

        {/* Saved Notes / Annotations Summary */}
        {hasNotes && (
          <div
            className={cn(
              "mt-2 pt-1.5 border-t space-y-1 text-xs font-sans",
              isDarkMode
                ? "border-[#2c251e] text-[#b8afa2]"
                : "border-[#ae926a] text-[#3d2817]",
            )}
          >
            {rowBookmarks
              .filter((b) => b.note)
              .map((b) => (
                <div key={b.id} className="flex items-start gap-1.5">
                  <StickyNote className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
                  <span className="line-clamp-2">{b.note}</span>
                </div>
              ))}
            {rowHighlights
              .filter((h) => h.note || h.aiInsight)
              .slice(0, 2)
              .map((h) => (
                <div key={h.id} className="flex items-start gap-1.5">
                  <Sparkles className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
                  <span className="line-clamp-2">
                    {h.note || h.aiInsight}
                  </span>
                </div>
              ))}
          </div>
        )}

        {/* Active Read-Along Hairline Progress Bar (Voice or Silent Paced) */}
        {showProgressBar && (
          <LiveActiveRowProgressBar
            isDarkMode={isDarkMode}
            progressSource={progressSource}
          />
        )}
      </article>
    );
  },
);
StackedDialogueRow.displayName = "StackedDialogueRow";
