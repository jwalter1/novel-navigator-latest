import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { VocabEntry } from "../lib/vocabularyExtractor";
import { SelectionAnchorRect } from "../lib/textSelection";
import { useLanguage } from "../contexts/LanguageContext";

interface VocabWordTooltipProps {
  entry: VocabEntry;
  anchorRect: SelectionAnchorRect;
  isDarkMode: boolean;
}

export const VocabWordTooltip: React.FC<VocabWordTooltipProps> = ({
  entry,
  anchorRect,
  isDarkMode,
}) => {
  const { t } = useLanguage();
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    placement: "above" | "below";
    ready: boolean;
  }>(() => {
    if (typeof window === "undefined") {
      return { left: 16, top: 16, placement: "above", ready: false };
    }
    const vw = window.innerWidth;
    const estWidth = Math.min(272, vw - 24);
    const centerX = anchorRect.left + anchorRect.width / 2;
    const left = Math.max(12, Math.min(vw - estWidth - 12, centerX - estWidth / 2));
    const placeAbove = anchorRect.top > 160;
    return {
      left,
      top: placeAbove ? Math.max(12, anchorRect.top - 108) : anchorRect.bottom + 8,
      placement: placeAbove ? "above" : "below",
      ready: false,
    };
  });

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el || typeof window === "undefined") return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const edgePad = 12;
    const gap = 8;
    const rect = el.getBoundingClientRect();

    const centerX = anchorRect.left + anchorRect.width / 2;
    const left = Math.max(
      edgePad,
      Math.min(vw - rect.width - edgePad, centerX - rect.width / 2),
    );

    const spaceAbove = anchorRect.top - edgePad;
    const spaceBelow = vh - anchorRect.bottom - edgePad;
    const canPlaceAbove = spaceAbove >= rect.height + gap;
    const canPlaceBelow = spaceBelow >= rect.height + gap;
    const placeAbove =
      canPlaceAbove || (!canPlaceBelow && spaceAbove >= spaceBelow);

    const top = placeAbove
      ? Math.max(edgePad, anchorRect.top - rect.height - gap)
      : Math.min(vh - rect.height - edgePad, anchorRect.bottom + gap);

    const placement: "above" | "below" = placeAbove ? "above" : "below";
    setCoords((prev) =>
      prev.left === left &&
      prev.top === top &&
      prev.placement === placement &&
      prev.ready
        ? prev
        : {
            left,
            top,
            placement,
            ready: true,
          },
    );
  }, [
    anchorRect.left,
    anchorRect.top,
    anchorRect.bottom,
    anchorRect.width,
    entry.id,
    entry.definition,
  ]);

  if (typeof document === "undefined") return null;

  const metaParts = [entry.partOfSpeech?.trim(), entry.phonetic?.trim()].filter(
    Boolean,
  );
  const definition = entry.definition?.trim();
  const synonyms = Array.isArray(entry.synonyms)
    ? entry.synonyms.map((s) => s.trim()).filter(Boolean).slice(0, 6)
    : [];

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      data-vocab-word-tooltip="true"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        opacity: coords.ready ? 1 : 0,
      }}
      className={cn(
        "fixed z-[215] pointer-events-none max-w-[276px] min-w-[188px] border px-3 py-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.24)] backdrop-blur-md transition-opacity duration-150",
        isDarkMode
          ? "bg-[#1a1714]/96 border-[#3d342b] text-[#ece6dd]"
          : "bg-[#dcc7a5]/98 border-[#96784e] text-[#21150c]",
      )}
    >
      <div
        className={cn(
          "pb-1.5 mb-1.5 border-b flex items-baseline justify-between gap-2",
          isDarkMode ? "border-[#3d342b]/80" : "border-[#96784e]/65",
        )}
      >
        <span className="font-serif font-bold text-[15px] leading-tight truncate">
          {entry.word}
        </span>
        {metaParts.length > 0 && (
          <span
            className={cn(
              "text-[11px] font-sans shrink-0 truncate max-w-[140px]",
              isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
            )}
          >
            {metaParts.join(" · ")}
          </span>
        )}
      </div>

      {definition ? (
        <p
          className={cn(
            "text-[12.5px] leading-snug font-serif line-clamp-4",
            isDarkMode ? "text-[#ede6db]" : "text-[#1b1109]",
          )}
        >
          {definition}
        </p>
      ) : (
        <p
          className={cn(
            "text-[11.5px] leading-snug font-serif italic",
            isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
          )}
        >
          {t("vocabNoDefinitionYet")}
        </p>
      )}

      <p
        className={cn(
          "mt-1.5 text-[11.5px] leading-snug font-sans line-clamp-2",
          isDarkMode ? "text-[#cfc5b7]" : "text-[#4a3e30]",
        )}
      >
        <span
          className={cn(
            "font-medium mr-1",
            isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
          )}
        >
          {t("vocabSynonyms")}:
        </span>
        {synonyms.length > 0 ? (
          <span>{synonyms.join(", ")}</span>
        ) : (
          <span className="italic opacity-80">{t("vocabNoneListed")}</span>
        )}
      </p>
    </div>,
    document.body,
  );
};
