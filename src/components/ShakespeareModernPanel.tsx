import React, { useEffect, useRef, useState } from "react";
import { BookOpenCheck, BookOpenText, ChevronLeft, ChevronRight, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Character, DialogueLine } from "../types";
import {
  mapOriginalToModernProgress,
  renderImmersiveSegmentedText,
} from "../lib/immersiveReading";
import {
  useActiveImmersiveWordIndex,
  useLiveReadProgress,
} from "../lib/audioProgressStore";

const LiveModernProgressBar: React.FC<{
  originalText: string;
  modernText: string;
  isDarkMode: boolean;
  progressSource: "audio" | "silent";
}> = React.memo(({ originalText, modernText, isDarkMode, progressSource }) => {
  const rawProgress = useLiveReadProgress(true, progressSource);
  const mapped = mapOriginalToModernProgress(
    originalText,
    modernText,
    rawProgress,
  );
  const scale = Math.max(0, Math.min(1, mapped));

  return (
    <div
      aria-hidden="true"
      className={cn(
        "absolute bottom-0 left-0 right-0 h-[2px] pointer-events-none overflow-hidden",
        isDarkMode ? "bg-[#2c251e]" : "bg-[#e7dfd1]",
      )}
    >
      <div
        className={cn(
          "h-full w-full origin-left will-change-transform",
          isDarkMode ? "bg-amber-400" : "bg-[#8b5718]",
        )}
        style={{ transform: `scaleX(${scale})` }}
      />
    </div>
  );
});
LiveModernProgressBar.displayName = "LiveModernProgressBar";

const LiveModernImmersiveText: React.FC<{
  text: string;
  originalText: string;
  isDarkMode: boolean;
  enabled: boolean;
  active: boolean;
  progressSource: "audio" | "silent";
  keyPrefix: string;
}> = React.memo(
  ({
    text,
    originalText,
    isDarkMode,
    enabled,
    active,
    progressSource,
    keyPrefix,
  }) => {
    const activeWordIndex = useActiveImmersiveWordIndex(
      active,
      progressSource,
      text,
      originalText,
    );

    return (
      <>
        {renderImmersiveSegmentedText({
          text,
          isDarkMode,
          immersive: {
            enabled,
            active,
            progress: 0,
            activeWordIndex,
          },
          keyPrefix,
        })}
      </>
    );
  },
);
LiveModernImmersiveText.displayName = "LiveModernImmersiveText";

interface ShakespeareModernPanelProps {
  isDarkMode: boolean;
  playTitle: string;
  chapterTitle: string;
  sceneTitle: string;
  sceneId?: string;
  dialogue: DialogueLine[];
  currentDialogueIndex: number;
  characters: Record<string, Character>;
  isCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onSelectDialogueIndex?: (index: number) => void;
  collapsedOffsetTopClass?: string;
  embedded?: boolean;
  originalText?: string;
  isImmersiveEnabled?: boolean;
  isActivelyReading?: boolean;
  progressSource?: "audio" | "silent";
  onToggleImmersiveReader?: () => void;
  readerTypography?: "serif" | "sans";
}

export function ShakespeareModernPanel({
  isDarkMode,
  playTitle,
  chapterTitle,
  sceneTitle,
  sceneId,
  dialogue,
  currentDialogueIndex,
  characters,
  isCollapsed: controlledCollapsed,
  onCollapsedChange,
  onSelectDialogueIndex,
  collapsedOffsetTopClass = "top-1/2 -translate-y-1/2",
  embedded = false,
  originalText,
  isImmersiveEnabled = false,
  isActivelyReading = false,
  progressSource = "audio",
  onToggleImmersiveReader,
  readerTypography = "serif",
}: ShakespeareModernPanelProps) {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [viewTab, setViewTab] = useState<"focus" | "scene">("focus");
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const isCollapsed = controlledCollapsed ?? internalCollapsed;
  const setCollapsed = (next: boolean) => {
    if (onCollapsedChange) {
      onCollapsedChange(next);
    } else {
      setInternalCollapsed(next);
    }
  };

  useEffect(() => {
    if (viewTab === "scene" && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [currentDialogueIndex, viewTab, sceneId]);

  const stopProp = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const currentLine = dialogue[currentDialogueIndex];
  const isChapterIntro = Boolean(sceneId?.endsWith("-intro"));
  const modernBody = currentLine?.modernText?.trim() || "";
  const isSyncHighlightActive = Boolean(
    isImmersiveEnabled && isActivelyReading && modernBody.length > 0,
  );
  const effectiveOriginalText = originalText ?? currentLine?.text ?? "";

  const getSpeakerLabel = (line?: DialogueLine): string => {
    if (!line) return "";
    if (!line.characterId) {
      return line.style === "italic" ? "Stage Direction" : "Chorus";
    }
    if (line.characterId === "narrator") {
      return line.style === "italic" ? "Stage Direction" : "Stage & Chorus";
    }
    return characters[line.characterId]?.name || line.characterId.replace(/_/g, " ");
  };

  const panelSurfaceClass = isDarkMode
    ? "bg-[#141210] border-[#2e261f] text-[#ece6dd]"
    : "bg-[#fbf9f5] border-[#ded5c6] text-[#2c241a]";

  const headerSurfaceClass = isDarkMode
    ? "bg-[#191512] border-[#2e261f]"
    : "bg-[#f4efe5] border-[#ded5c6]";

  const mutedTextClass = isDarkMode ? "text-[#b6a897]" : "text-[#6b5b49]";
  const subtleBorderClass = isDarkMode ? "border-[#2e261f]" : "border-[#ded5c6]";
  const actionBtnClass = isDarkMode
    ? "text-[#cfc3b3] hover:text-white hover:bg-[#2a231c] dark:hover:bg-[#2a231c] dark:hover:text-white"
    : "text-[#5c4e3e] hover:text-[#1a140f] hover:bg-[#ebe2d3] dark:hover:bg-[#ebe2d3] dark:hover:text-[#1a140f]";

  if (isCollapsed && !embedded) {
    return (
      <button
        type="button"
        data-shakespeare-modern-ui="true"
        onPointerDown={stopProp}
        onPointerUp={stopProp}
        onTouchStart={stopProp}
        onTouchEnd={stopProp}
        onClick={(e) => {
          e.stopPropagation();
          setCollapsed(false);
        }}
        title="Open Modern English translation panel"
        aria-label="Open Modern English translation panel"
        className={cn(
          "fixed right-0 z-[85] flex items-center gap-2 px-2.5 sm:px-3 py-2.5 bg-[#16120e]/92 hover:bg-[#241e18] text-[#ece6dd] hover:text-white border-y border-l border-[#d4c5b0]/30 backdrop-blur-md shadow-xl cursor-pointer transition-colors font-sans whitespace-nowrap",
          collapsedOffsetTopClass,
        )}
      >
        <ChevronLeft className="w-4 h-4 text-[#d4c5b0] shrink-0" />
        <Languages className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        <span className="hidden sm:inline text-xs font-semibold tracking-wide">
          Modern English
        </span>
      </button>
    );
  }

  const prevLine =
    currentDialogueIndex > 0 ? dialogue[currentDialogueIndex - 1] : undefined;
  const nextLine =
    currentDialogueIndex + 1 < dialogue.length
      ? dialogue[currentDialogueIndex + 1]
      : undefined;

  const renderFocusView = () => {
    if (!currentLine) {
      return (
        <p className={cn("text-sm font-serif italic", mutedTextClass)}>
          No dialogue line selected for this scene.
        </p>
      );
    }

    if (isChapterIntro) {
      return (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className={cn("text-[11px] uppercase tracking-[0.16em] font-sans font-semibold", mutedTextClass)}>
              Act Opening
            </p>
            <h3 className="text-lg font-serif font-semibold leading-snug">
              {chapterTitle}
            </h3>
          </div>
          <p className={cn("text-sm font-serif leading-relaxed", mutedTextClass)}>
            Advance to enter the opening dialogue, where every speech, verse stanza, and stage direction is paired line-by-line with modern English.
          </p>
        </div>
      );
    }

    const isStageDirection =
      currentLine.style === "italic" &&
      (!currentLine.characterId || currentLine.characterId === "narrator");

    return (
      <div className="space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-[11px] uppercase tracking-[0.16em] font-sans font-semibold truncate",
                isDarkMode ? "text-amber-300" : "text-[#78350f]",
              )}
            >
              {getSpeakerLabel(currentLine)}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {isSyncHighlightActive && (
                <span
                  className={cn(
                    "text-[10px] uppercase tracking-[0.14em] font-sans font-semibold whitespace-nowrap",
                    isDarkMode ? "text-amber-300" : "text-[#78350f]",
                  )}
                >
                  Synced
                </span>
              )}
              <span
                className={cn(
                  "text-[11px] font-mono tabular-nums shrink-0",
                  mutedTextClass,
                )}
              >
                {currentDialogueIndex + 1} / {dialogue.length}
              </span>
            </div>
          </div>

          {modernBody ? (
            <div
              className={cn(
                readerTypography === "sans"
                  ? "font-reader-sans text-[15px] md:text-[16px] leading-[1.72]"
                  : "font-reader-serif text-[16px] md:text-[17px] leading-[1.78]",
                "whitespace-pre-line break-words",
                isStageDirection && "italic",
                isDarkMode ? "text-[#f2ece1]" : "text-[#1c1917]",
              )}
            >
              <LiveModernImmersiveText
                text={modernBody}
                originalText={effectiveOriginalText}
                isDarkMode={isDarkMode}
                enabled={Boolean(isImmersiveEnabled)}
                active={isSyncHighlightActive}
                progressSource={progressSource}
                keyPrefix={`shk-focus-${sceneId || "s"}-${currentDialogueIndex}`}
              />
            </div>
          ) : (
            <p className={cn("text-sm font-serif italic leading-relaxed", mutedTextClass)}>
              Modern English translation is unavailable for this line.
            </p>
          )}
        </div>

        {(prevLine?.modernText || nextLine?.modernText) && (
          <div className={cn("pt-5 border-t space-y-4", subtleBorderClass)}>
            <p
              className={cn(
                "text-[10px] uppercase tracking-[0.18em] font-sans font-semibold",
                mutedTextClass,
              )}
            >
              Adjacent Scene Beats
            </p>

            {prevLine?.modernText && (
              <button
                type="button"
                onClick={() => onSelectDialogueIndex?.(currentDialogueIndex - 1)}
                className={cn(
                  "w-full text-left p-3 border transition-colors cursor-pointer",
                  subtleBorderClass,
                  isDarkMode
                    ? "bg-[#181512] hover:bg-[#211c17]"
                    : "bg-[#f6f2ea] hover:bg-[#efe8da]",
                )}
              >
                <span
                  className={cn(
                    "block text-[10px] uppercase tracking-[0.14em] font-sans font-semibold mb-1",
                    mutedTextClass,
                  )}
                >
                  Previous · {getSpeakerLabel(prevLine)}
                </span>
                <p
                  className={cn(
                    "text-xs md:text-[13px] font-serif leading-relaxed line-clamp-3",
                    isDarkMode ? "text-[#d5cab9]" : "text-[#44392d]",
                  )}
                >
                  {prevLine.modernText}
                </p>
              </button>
            )}

            {nextLine?.modernText && (
              <button
                type="button"
                onClick={() => onSelectDialogueIndex?.(currentDialogueIndex + 1)}
                className={cn(
                  "w-full text-left p-3 border transition-colors cursor-pointer",
                  subtleBorderClass,
                  isDarkMode
                    ? "bg-[#181512] hover:bg-[#211c17]"
                    : "bg-[#f6f2ea] hover:bg-[#efe8da]",
                )}
              >
                <span
                  className={cn(
                    "block text-[10px] uppercase tracking-[0.14em] font-sans font-semibold mb-1",
                    mutedTextClass,
                  )}
                >
                  Next · {getSpeakerLabel(nextLine)}
                </span>
                <p
                  className={cn(
                    "text-xs md:text-[13px] font-serif leading-relaxed line-clamp-3",
                    isDarkMode ? "text-[#d5cab9]" : "text-[#44392d]",
                  )}
                >
                  {nextLine.modernText}
                </p>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderSceneListView = () => {
    if (isChapterIntro) {
      return renderFocusView();
    }

    return (
      <div className="divide-y divide-[#d4c5b0]/40 dark:divide-[#3d342b]/80">
        {dialogue.map((line, idx) => {
          const isActive = idx === currentDialogueIndex;
          const isStageDirection =
            line.style === "italic" &&
            (!line.characterId || line.characterId === "narrator");
          const speaker = getSpeakerLabel(line);
          const lineModernText = line.modernText?.trim() || line.text;

          return (
            <button
              key={`${sceneId || "scene"}-${idx}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              onClick={() => onSelectDialogueIndex?.(idx)}
              className={cn(
                "w-full text-left py-3.5 px-3 -mx-3 transition-[background-color,opacity,border-color] duration-200 cursor-pointer block",
                isActive
                  ? isDarkMode
                    ? "bg-[#221c16] border border-[#5a4a39]"
                    : "bg-[#f1eadc] border border-[#c6b59d]"
                  : cn(
                      isImmersiveEnabled && isActivelyReading
                        ? "opacity-55 hover:opacity-100"
                        : "opacity-100",
                      isDarkMode ? "hover:bg-[#1b1713]" : "hover:bg-[#f5efe4]",
                    ),
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span
                  className={cn(
                    "text-[10px] uppercase tracking-[0.14em] font-sans font-semibold truncate",
                    isActive
                      ? isDarkMode
                        ? "text-amber-300"
                        : "text-[#78350f]"
                      : mutedTextClass,
                  )}
                >
                  {speaker}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-mono tabular-nums shrink-0",
                    mutedTextClass,
                  )}
                >
                  {idx + 1}
                </span>
              </div>
              <p
                className={cn(
                  readerTypography === "sans"
                    ? "font-reader-sans"
                    : "font-reader-serif",
                  "text-[13px] md:text-sm leading-relaxed whitespace-pre-line break-words",
                  isStageDirection && "italic",
                  isActive
                    ? isDarkMode
                      ? "text-[#f8f3eb]"
                      : "text-[#1c1917]"
                    : isDarkMode
                      ? "text-[#d5cab9]"
                      : "text-[#44392d]",
                )}
              >
                {isActive && isSyncHighlightActive ? (
                  <LiveModernImmersiveText
                    text={lineModernText}
                    originalText={effectiveOriginalText}
                    isDarkMode={isDarkMode}
                    enabled={true}
                    active={true}
                    progressSource={progressSource}
                    keyPrefix={`shk-scene-${sceneId || "s"}-${idx}`}
                  />
                ) : (
                  lineModernText
                )}
              </p>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <aside
      data-shakespeare-modern-ui="true"
      aria-label={`Modern English translation for ${playTitle}`}
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onTouchStart={stopProp}
      onTouchEnd={stopProp}
      onClick={stopProp}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={cn(
        embedded
          ? "w-full flex-1 min-h-0 overflow-hidden flex flex-col border-b transition-colors duration-200"
          : "fixed inset-y-0 right-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0 w-[min(86vw,340px)] sm:relative sm:inset-auto sm:w-[300px] md:w-[340px] lg:w-[380px] xl:w-[410px] h-full max-h-full min-h-0 overflow-hidden flex flex-col shrink-0 border-l z-[80] pointer-events-auto no-touch-callout transition-colors duration-200",
        panelSurfaceClass,
      )}
    >
      <div
        className={cn(
          "relative px-4 sm:px-5 pt-3.5 sm:pt-4 pb-0 border-b shrink-0",
          headerSurfaceClass,
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Languages
                className={cn(
                  "w-4 h-4 shrink-0",
                  isDarkMode ? "text-amber-300" : "text-[#78350f]",
                )}
              />
              <h2 className="text-sm font-serif font-bold tracking-wide truncate">
                Modern English
              </h2>
            </div>
            <p className={cn("text-[11px] font-sans mt-0.5 truncate", mutedTextClass)}>
              {sceneTitle}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onToggleImmersiveReader && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onToggleImmersiveReader}
                title={
                  isImmersiveEnabled
                    ? "Disable Immersive Read-Along Sync"
                    : "Enable Immersive Read-Along Sync"
                }
                aria-pressed={isImmersiveEnabled}
                className={cn(
                  "h-7 px-2 rounded-none border text-[10px] uppercase tracking-[0.12em] font-sans font-semibold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1",
                  isImmersiveEnabled
                    ? isDarkMode
                      ? "border-amber-500/45 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20"
                      : "border-[#9c7336] bg-[#f3e6cf] text-[#5c3d14] hover:bg-[#ecdcc0]"
                    : cn(subtleBorderClass, actionBtnClass),
                )}
              >
                <BookOpenCheck className="w-3 h-3 shrink-0" />
                <span>Sync</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(true)}
              title="Collapse Modern English panel"
              aria-label="Collapse Modern English panel"
              className={cn(
                "h-8 w-8 rounded-none shrink-0 cursor-pointer",
                actionBtnClass,
              )}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-5 mt-3">
          <button
            type="button"
            onClick={() => setViewTab("focus")}
            className={cn(
              "pb-2 text-[11px] uppercase tracking-[0.14em] font-sans font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              viewTab === "focus"
                ? isDarkMode
                  ? "border-amber-300 text-[#f5efe6]"
                  : "border-[#78350f] text-[#1c1917]"
                : cn("border-transparent", mutedTextClass, "hover:text-current"),
            )}
          >
            This Passage
          </button>
          <button
            type="button"
            onClick={() => setViewTab("scene")}
            className={cn(
              "pb-2 text-[11px] uppercase tracking-[0.14em] font-sans font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5",
              viewTab === "scene"
                ? isDarkMode
                  ? "border-amber-300 text-[#f5efe6]"
                  : "border-[#78350f] text-[#1c1917]"
                : cn("border-transparent", mutedTextClass, "hover:text-current"),
            )}
          >
            <BookOpenText className="w-3 h-3 shrink-0" />
            Full Scene
          </button>
        </div>

        {isSyncHighlightActive && (
          <LiveModernProgressBar
            originalText={effectiveOriginalText}
            modernText={modernBody}
            isDarkMode={isDarkMode}
            progressSource={progressSource}
          />
        )}
      </div>

      <div
        className={cn(
          "flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 sm:px-5 py-4 touch-pan-y",
          isDarkMode ? "sidebar-scrollbar-dark" : "sidebar-scrollbar-light",
        )}
      >
        {viewTab === "focus" ? renderFocusView() : renderSceneListView()}
      </div>
    </aside>
  );
}
