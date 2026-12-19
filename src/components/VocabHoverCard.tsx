import React, { useEffect, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { LANGUAGE_META_BY_CODE, type SupportedLanguage } from "../i18n/translations";
import {
  ArrowRight,
  BookA,
  Bookmark,
  CheckCircle2,
  Loader2,
  RotateCw,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { VocabEntry } from "../lib/vocabularyExtractor";
import { SelectionAnchorRect } from "../lib/textSelection";

export interface VocabHoverWindowState {
  requestId: number;
  word: string;
  isLoading: boolean;
  isPreview?: boolean;
  entry?: VocabEntry;
  alreadyExists?: boolean;
  removed?: boolean;
  error?: string;
  anchorRect?: SelectionAnchorRect | null;
  canOpenBuilder?: boolean;
}

interface VocabHoverCardProps {
  state: VocabHoverWindowState;
  isDarkMode: boolean;
  layoutStyle?: React.CSSProperties;
  maxBodyHeightOverride?: number;
  isSelectionEmbedded?: boolean;
  onClose: () => void;
  onRetry?: () => void;
  onAddToVocab?: (entry?: VocabEntry) => Promise<void> | void;
  onRemove?: (entry: VocabEntry) => Promise<void> | void;
  onOpenInVocabBuilder?: (entry: VocabEntry) => void;
}

function computeVocabCardLayout(anchorRect?: SelectionAnchorRect | null): {
  style: React.CSSProperties;
  maxBodyHeight: number;
} {
  if (typeof window === "undefined") {
    return {
      style: { top: 20, right: 20, width: 320 },
      maxBodyHeight: 240,
    };
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const edgePad = 12;
  const cardWidth = Math.min(348, Math.max(250, vw - edgePad * 2));

  if (!anchorRect) {
    if (vw < 640) {
      return {
        style: {
          top: 16,
          left: Math.round((vw - cardWidth) / 2),
          width: cardWidth,
        },
        maxBodyHeight: Math.max(160, Math.min(260, vh - 190)),
      };
    }
    return {
      style: {
        top: 20,
        right: 20,
        width: cardWidth,
      },
      maxBodyHeight: Math.max(180, Math.min(300, vh - 210)),
    };
  }

  const centerX = anchorRect.left + anchorRect.width / 2;
  const left = Math.max(
    edgePad,
    Math.min(vw - cardWidth - edgePad, centerX - cardWidth / 2),
  );

  const spaceAbove = anchorRect.top - 56;
  const spaceBelow = vh - anchorRect.bottom - 18;
  const placeAbove =
    spaceAbove >= 230 || (spaceAbove >= spaceBelow && spaceAbove >= 165);

  if (placeAbove) {
    const bottom = Math.max(14, vh - anchorRect.top + 12);
    const availableHeight = Math.max(180, vh - bottom - 14);
    return {
      style: {
        left,
        bottom,
        width: cardWidth,
        maxHeight: Math.min(380, availableHeight),
      },
      maxBodyHeight: Math.max(110, Math.min(240, availableHeight - 132)),
    };
  }

  const top = Math.max(14, Math.min(anchorRect.bottom + 12, vh - 190));
  const availableHeight = Math.max(180, vh - top - 14);
  return {
    style: {
      left,
      top,
      width: cardWidth,
      maxHeight: Math.min(380, availableHeight),
    },
    maxBodyHeight: Math.max(110, Math.min(240, availableHeight - 132)),
  };
}

export const VocabHoverCard: React.FC<VocabHoverCardProps> = ({
  state,
  isDarkMode,
  layoutStyle,
  maxBodyHeightOverride,
  isSelectionEmbedded = false,
  onClose,
  onRetry,
  onAddToVocab,
  onRemove,
  onOpenInVocabBuilder,
}) => {
  const { t, language } = useLanguage();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  useEffect(() => {
    setIsRemoving(false);
    setIsAdding(false);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [state.requestId]);

  const speakWord = (word: string, entryLanguage?: SupportedLanguage) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(word);
      const targetLang = entryLanguage || entry?.language || language;
      utter.lang = LANGUAGE_META_BY_CODE[targetLang]?.bcp47 || "en-US";
      utter.rate = 0.92;
      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      setIsSpeaking(false);
    }
  };

  const entry = state.entry;
  const displayWord = entry?.word || state.word;
  const computedLayout = computeVocabCardLayout(state.anchorRect);
  const cardStyle = layoutStyle || computedLayout.style;
  const maxBodyHeight =
    maxBodyHeightOverride ??
    (typeof layoutStyle?.maxHeight === "number"
      ? Math.max(96, layoutStyle.maxHeight - 132)
      : computedLayout.maxBodyHeight);
  const hasDefinition = Boolean(entry?.definition?.trim());
  const hasSynonyms = Boolean(entry?.synonyms && entry.synonyms.length > 0);
  const isIncompleteEntry = Boolean(entry && (!hasDefinition || !hasSynonyms));

  const accentBarColor = state.isLoading
    ? "#d97706"
    : state.removed
      ? "#78716c"
      : entry
        ? isIncompleteEntry
          ? "#d97706"
          : state.alreadyExists
            ? "#b45309"
            : state.isPreview
              ? "#d97706"
              : "#059669"
        : "#dc2626";

  const difficultyLabel = entry?.difficulty
    ? entry.difficulty === "Arcane"
      ? t("vocabDiffArcane")
      : entry.difficulty === "Elevated"
        ? t("vocabDiffElevated")
        : t("vocabDiffLiterary")
    : null;
  const firstOcc = entry?.occurrences?.[0];
  const metaParts = [
    difficultyLabel,
    entry?.partOfSpeech,
    entry?.phonetic,
    entry?.frequency
      ? entry.frequency === 1
        ? t("vocabUsesSingular", { count: entry.frequency })
        : t("vocabUsesPlural", { count: entry.frequency })
      : null,
  ].filter(Boolean);

  return (
    <div
      data-vocab-hover-ui="true"
      data-selection-ui={isSelectionEmbedded ? "true" : undefined}
      role="dialog"
      aria-label={`Vocabulary definition for ${displayWord}`}
      style={cardStyle}
      onContextMenu={
        isSelectionEmbedded
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
            }
          : undefined
      }
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (isSelectionEmbedded) e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className={cn(
        "fixed pointer-events-auto border shadow-[0_20px_48px_rgba(0,0,0,0.38)] backdrop-blur-md overflow-hidden rounded-none flex flex-col animate-in fade-in zoom-in-95 duration-150",
        isSelectionEmbedded ? "z-[101]" : "z-[220]",
        isDarkMode
          ? "bg-[#1a1714]/96 border-[#3d342b] text-[#ece6dd]"
          : "bg-[#dcc7a5]/96 border-[#96784e] text-[#21150c]",
      )}
    >
      <div
        aria-hidden="true"
        className="absolute left-0 top-0 bottom-0 w-1"
        style={{ backgroundColor: accentBarColor }}
      />

      <div className="pl-4 pr-3.5 py-3 flex flex-col min-h-0">
        {/* Status + Header */}
        <div
          className={cn(
            "pb-2 border-b shrink-0 flex items-start justify-between gap-2",
            isDarkMode ? "border-[#3d342b]/80" : "border-[#96784e]/60",
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] font-sans font-semibold">
              {state.isLoading ? (
                <>
                  <Loader2
                    className={cn(
                      "w-3 h-3 animate-spin shrink-0",
                      isDarkMode ? "text-amber-300" : "text-amber-700",
                    )}
                  />
                  <span
                    className={cn(
                      "truncate",
                      isDarkMode ? "text-amber-300" : "text-amber-800",
                    )}
                  >
                    {state.isPreview
                      ? t("vocabLookingUp")
                      : t("vocabAddingToBuilder")}
                  </span>
                </>
              ) : state.removed ? (
                <>
                  <Trash2
                    className={cn(
                      "w-3 h-3 shrink-0",
                      isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
                    )}
                  />
                  <span
                    className={cn(
                      "truncate",
                      isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
                    )}
                  >
                    {t("vocabRemovedFromVocab")}
                  </span>
                </>
              ) : entry ? (
                state.alreadyExists ? (
                  <>
                    <Bookmark
                      className={cn(
                        "w-3 h-3 fill-current shrink-0",
                        isDarkMode ? "text-amber-300" : "text-amber-700",
                      )}
                    />
                    <span
                      className={cn(
                        "truncate",
                        isDarkMode ? "text-amber-300" : "text-amber-800",
                      )}
                    >
                      {state.isPreview ? t("vocabInBuilder") : t("vocabAlreadyInBuilder")}
                    </span>
                  </>
                ) : state.isPreview ? (
                  <>
                    <BookA
                      className={cn(
                        "w-3 h-3 shrink-0",
                        isDarkMode ? "text-amber-300" : "text-amber-700",
                      )}
                    />
                    <span
                      className={cn(
                        "truncate",
                        isDarkMode ? "text-amber-300" : "text-amber-800",
                      )}
                    >
                      {t("vocabWordDefinition")}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2
                      className={cn(
                        "w-3 h-3 shrink-0",
                        isDarkMode ? "text-emerald-400" : "text-emerald-700",
                      )}
                    />
                    <span
                      className={cn(
                        "truncate",
                        isDarkMode ? "text-emerald-400" : "text-emerald-800",
                      )}
                    >
                      {t("vocabAddedToBuilder")}
                    </span>
                  </>
                )
              ) : (
                <>
                  <BookA
                    className={cn(
                      "w-3 h-3 shrink-0",
                      isDarkMode ? "text-rose-300" : "text-rose-700",
                    )}
                  />
                  <span
                    className={cn(
                      "truncate",
                      isDarkMode ? "text-rose-300" : "text-rose-700",
                    )}
                  >
                    {t("vocabLookupTitle")}
                  </span>
                </>
              )}
            </div>

            <h4 className="mt-1 font-serif font-bold text-lg sm:text-xl leading-tight truncate">
              {displayWord}
            </h4>

            {metaParts.length > 0 && (
              <p
                className={cn(
                  "mt-0.5 text-[10px] font-sans tracking-[0.06em] truncate",
                  isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
                )}
              >
                {metaParts.join(" · ")}
              </p>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {!state.isLoading && displayWord && (
              <button
                type="button"
                onClick={() => speakWord(displayWord, entry?.language)}
                aria-label={`${t("vocabPronounce")} ${displayWord}`}
                title={t("vocabPronounce")}
                className={cn(
                  "h-6 w-6 flex items-center justify-center transition-colors cursor-pointer",
                  isSpeaking
                    ? isDarkMode
                      ? "text-amber-300"
                      : "text-amber-700"
                    : isDarkMode
                      ? "text-[#b6a48e] hover:bg-white/10 hover:text-white"
                      : "text-[#7a654b] hover:bg-black/5 hover:text-[#2d1f13]",
                )}
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close vocabulary result"
              className={cn(
                "h-6 w-6 flex items-center justify-center transition-colors cursor-pointer",
                isDarkMode
                  ? "text-[#b6a48e] hover:bg-white/10 hover:text-white"
                  : "text-[#7a654b] hover:bg-black/5 hover:text-[#2d1f13]",
              )}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div
          style={{ maxHeight: `${maxBodyHeight}px` }}
          className="pt-2.5 space-y-2.5 overflow-y-auto pr-1 custom-scrollbar min-h-0"
        >
          {state.isLoading ? (
            <p
              className={cn(
                "text-xs leading-relaxed font-serif italic",
                isDarkMode ? "text-[#cfc5b7]" : "text-[#4a3e30]",
              )}
            >
              {t("vocabMatchingContext")}
            </p>
          ) : state.removed ? (
            <p
              className={cn(
                "text-xs leading-relaxed font-sans",
                isDarkMode ? "text-[#cfc5b7]" : "text-[#4a3e30]",
              )}
            >
              {t("vocabRemovedWordNotice", { word: displayWord })}
            </p>
          ) : entry ? (
            <>
              {entry.definition ? (
                <div className="space-y-0.5">
                  <span
                    className={cn(
                      "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                      isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                    )}
                  >
                    {t("vocabDefinition")}
                  </span>
                  <p
                    className={cn(
                      "text-xs sm:text-[13px] leading-relaxed font-serif",
                      isDarkMode ? "text-[#ede6db]" : "text-[#1b1109]",
                    )}
                  >
                    {entry.definition}
                  </p>
                </div>
              ) : (
                firstOcc?.lineText && (
                  <div className="space-y-0.5">
                    <span
                      className={cn(
                        "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                        isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                      )}
                    >
                      {t("vocabPassageContext")}
                    </span>
                    <p
                      className={cn(
                        "text-xs leading-relaxed font-serif italic line-clamp-3",
                        isDarkMode ? "text-[#e5ddd1]" : "text-[#21150c]/90",
                      )}
                    >
                      “{firstOcc.lineText}”
                    </p>
                  </div>
                )
              )}

              {entry.contextualNuance && (
                <div className="space-y-0.5">
                  <span
                    className={cn(
                      "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                      isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                    )}
                  >
                    {t("vocabInThisPassage")}
                  </span>
                  <p
                    className={cn(
                      "text-[11px] leading-snug font-serif italic",
                      isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                    )}
                  >
                    {entry.contextualNuance}
                  </p>
                </div>
              )}

              {entry.synonyms && entry.synonyms.length > 0 ? (
                <div className="space-y-0.5">
                  <span
                    className={cn(
                      "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                      isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                    )}
                  >
                    {t("vocabSynonyms")}
                  </span>
                  <p
                    className={cn(
                      "text-[11px] leading-snug font-sans",
                      isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                    )}
                  >
                    {entry.synonyms.slice(0, 6).join(", ")}
                  </p>
                </div>
              ) : (
                <p
                  className={cn(
                    "text-[11px] leading-snug font-sans italic",
                    isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
                  )}
                >
                  {hasDefinition
                    ? "Synonyms did not load for this entry."
                    : "Definition and synonyms did not load yet."}
                </p>
              )}

              {entry.etymology && (
                <div className="space-y-0.5">
                  <span
                    className={cn(
                      "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                      isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                    )}
                  >
                    {t("vocabOriginEtymology")}
                  </span>
                  <p
                    className={cn(
                      "text-[11px] leading-snug font-serif",
                      isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                    )}
                  >
                    {entry.etymology}
                  </p>
                </div>
              )}

              {entry.exampleSentence && (
                <div className="space-y-0.5">
                  <span
                    className={cn(
                      "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                      isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                    )}
                  >
                    Example Usage
                  </span>
                  <p
                    className={cn(
                      "text-[11px] leading-snug font-serif italic",
                      isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                    )}
                  >
                    {entry.exampleSentence}
                  </p>
                </div>
              )}

              {state.error && (
                <p
                  className={cn(
                    "text-[10px] font-sans",
                    isDarkMode ? "text-amber-300/90" : "text-amber-800",
                  )}
                >
                  Saved passage reference ({state.error}).
                </p>
              )}

              {isIncompleteEntry && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 border text-[10px] uppercase tracking-[0.1em] font-sans font-semibold transition-colors cursor-pointer",
                    isDarkMode
                      ? "border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                      : "border-amber-700/35 bg-[#d5bb90] text-amber-900 hover:bg-amber-100",
                  )}
                >
                  <RotateCw className="w-3 h-3" />
                  <span>{t("vocabRetryLookup")}</span>
                </button>
              )}
            </>
          ) : (
            <div className="space-y-2.5">
              <p
                className={cn(
                  "text-xs leading-relaxed font-sans",
                  isDarkMode ? "text-rose-200/90" : "text-rose-800",
                )}
              >
                {state.error || `Could not add "${displayWord}" to Vocabulary Builder.`}
              </p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 border text-[10px] uppercase tracking-[0.1em] font-sans font-semibold transition-colors cursor-pointer",
                    isDarkMode
                      ? "border-[#54473a] bg-white/5 text-[#ece6dd] hover:bg-white/10"
                      : "border-[#c7b398] bg-[#f4efe7] text-[#21150c] hover:bg-[#ebe3d5]",
                  )}
                >
                  <RotateCw className="w-3 h-3" />
                  <span>{t("vocabRetryLookup")}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {entry &&
          !state.removed &&
          ((state.isPreview && !state.alreadyExists && onAddToVocab) ||
            ((!state.isPreview || state.alreadyExists) && onRemove) ||
            (onOpenInVocabBuilder && state.canOpenBuilder !== false)) && (
            <div
              className={cn(
                "mt-2.5 pt-2 border-t flex items-center justify-between gap-2 shrink-0",
                isDarkMode ? "border-[#3d342b]/70" : "border-[#96784e]/55",
              )}
            >
              <div className="min-w-0 flex items-center gap-2.5">
                {state.isPreview && !state.alreadyExists && onAddToVocab ? (
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={async () => {
                      if (isAdding) return;
                      setIsAdding(true);
                      try {
                        await onAddToVocab(entry);
                      } finally {
                        setIsAdding(false);
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.1em] font-sans font-semibold shrink-0 transition-colors cursor-pointer disabled:opacity-50",
                      isDarkMode
                        ? "text-amber-300 hover:text-amber-200"
                        : "text-amber-800 hover:text-amber-950",
                    )}
                  >
                    <BookA className="w-3 h-3" />
                    <span>{isAdding ? t("vocabAdding") : t("vocabAddToVocab")}</span>
                  </button>
                ) : (
                  (!state.isPreview || state.alreadyExists) &&
                  onRemove && (
                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={async () => {
                        if (isRemoving) return;
                        setIsRemoving(true);
                        try {
                          await onRemove(entry);
                        } finally {
                          setIsRemoving(false);
                        }
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.1em] font-sans font-semibold shrink-0 transition-colors cursor-pointer disabled:opacity-50",
                        isDarkMode
                          ? "text-[#b6a48e] hover:text-rose-300"
                          : "text-[#7a654b] hover:text-rose-700",
                      )}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isRemoving ? t("vocabRemoving") : t("vocabRemove")}</span>
                    </button>
                  )
                )}
                {firstOcc?.chapterTitle && (
                  <span
                    className={cn(
                      "text-[10px] font-sans truncate",
                      isDarkMode ? "text-[#9c8c79]" : "text-[#7a654b]",
                    )}
                  >
                    {firstOcc.chapterTitle}
                  </span>
                )}
              </div>
              {onOpenInVocabBuilder && state.canOpenBuilder !== false && (
                <button
                  type="button"
                  onClick={() => onOpenInVocabBuilder(entry)}
                  className={cn(
                    "inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.1em] font-sans font-semibold shrink-0 transition-colors cursor-pointer",
                    isDarkMode
                      ? "text-amber-300 hover:text-amber-200"
                      : "text-amber-800 hover:text-amber-950",
                  )}
                >
                  <span>{t("vocabOpenBuilder")}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
      </div>
    </div>
  );
};
