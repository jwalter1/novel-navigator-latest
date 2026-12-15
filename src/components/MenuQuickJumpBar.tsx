import React, { useState, useMemo, useRef, useEffect } from "react";
import { Search, X, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Chapter } from "../types";
import {
  searchChaptersAndScenes,
  splitHighlightSegments,
} from "../lib/quickJumpSearch";
import { useLanguage } from "../contexts/LanguageContext";
import { useNovelOutlineTranslation } from "../hooks/useTranslatedTexts";

interface MenuQuickJumpBarProps {
  chapters: Chapter[];
  currentChapterIndex: number;
  isDarkMode: boolean;
  disabled?: boolean;
  onJumpTo: (chapterIndex: number, sceneIndex: number) => void;
  onOpenModal: (initialQuery: string) => void;
}

export const MenuQuickJumpBar: React.FC<MenuQuickJumpBarProps> = ({
  chapters,
  currentChapterIndex,
  isDarkMode,
  disabled = false,
  onJumpTo,
  onOpenModal,
}) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const tr = useNovelOutlineTranslation({
    chapters,
    currentChapterIndex,
    enabled: !disabled && isOpen && chapters.length > 0,
    includeAllChapters: true,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    if (!query.trim()) return [];
    return searchChaptersAndScenes(chapters, query, {
      filter: "all",
      boostChapterIndex: currentChapterIndex,
    }).slice(0, 12);
  }, [chapters, query, currentChapterIndex]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!query.trim() && e.key === "Enter") {
      e.preventDefault();
      onOpenModal("");
      return;
    }
    if (matches.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = matches[activeIndex] || matches[0];
      if (target) {
        setIsOpen(false);
        setQuery("");
        onJumpTo(target.chapterIndex, target.sceneIndex);
      }
    }
  };

  const renderHighlighted = (text: string) => {
    return splitHighlightSegments(text, query).map((seg, i) =>
      seg.highlight ? (
        <mark
          key={i}
          className={cn(
            "rounded-xs px-0.5 font-semibold",
            isDarkMode
              ? "bg-amber-400/30 text-amber-100"
              : "bg-amber-300/55 text-[#1a140f]",
          )}
        >
          {seg.text}
        </mark>
      ) : (
        <React.Fragment key={i}>{seg.text}</React.Fragment>
      ),
    );
  };

  const showDropdown = isOpen && query.trim().length > 0;

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={cn(
          "flex items-center h-10 w-full border transition-colors",
          disabled && "opacity-50 pointer-events-none",
          isDarkMode
            ? "border-[#4a3f35] bg-[#161310]/80 text-[#ece6dd] focus-within:border-[#bfa580]"
            : "border-[#1a1a1a] bg-[#decaa9] text-[#1b1109] focus-within:ring-1 focus-within:ring-[#1a1a1a]",
        )}
      >
        <Search
          className={cn(
            "w-4 h-4 ml-3 shrink-0 pointer-events-none",
            isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]",
          )}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t("quickJumpMenuPlaceholder")}
          aria-label={t("quickJumpMenuPlaceholder")}
          className={cn(
            "flex-1 min-w-0 h-full px-2.5 bg-transparent text-xs sm:text-sm font-sans outline-none",
            isDarkMode
              ? "text-[#ece6dd] placeholder:text-[#9c8e7e]"
              : "text-[#1b1109] placeholder:text-[#786b59]",
          )}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label={t("clearFilter")}
            className={cn(
              "p-1.5 cursor-pointer transition-colors shrink-0",
              isDarkMode
                ? "text-[#a99b89] hover:text-white"
                : "text-[#6e604f] hover:text-[#241910]",
            )}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setIsOpen(false);
            onOpenModal(query);
          }}
          title={t("openFullQuickJump")}
          className={cn(
            "h-full px-2.5 border-l text-[11px] font-sans font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors",
            isDarkMode
              ? "border-[#4a3f35] text-[#cfc3b3] hover:bg-white/10 hover:text-white"
              : "border-[#96784e] text-[#3d2817] hover:bg-[#bca076] hover:text-[#241910]",
          )}
        >
          {t("browseAll")}
        </button>
      </div>

      {showDropdown && (
        <div
          className={cn(
            "absolute left-0 right-0 top-full mt-1 z-50 border shadow-2xl max-h-64 overflow-y-auto",
            isDarkMode
              ? "bg-[#181512] border-[#4a3f35] text-[#ece6dd] custom-scrollbar-light"
              : "bg-[#decaa9] border-[#1a1a1a] text-[#21150c] custom-scrollbar",
          )}
        >
          {matches.length === 0 ? (
            <div className="px-4 py-4 text-center text-xs font-sans">
              <p className={isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]"}>
                {t("noMatchingChaptersScenes")}
              </p>
            </div>
          ) : (
            <div>
              {matches.map((item, idx) => {
                const isActive = idx === activeIndex;
                const translatedChapterTitle = tr(item.chapterTitle);
                const title =
                  item.kind === "chapter"
                    ? translatedChapterTitle
                    : tr(item.sceneTitle || "");
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      setIsOpen(false);
                      setQuery("");
                      onJumpTo(item.chapterIndex, item.sceneIndex);
                    }}
                    className={cn(
                      "w-full min-h-[46px] px-3.5 py-2 text-left flex items-center justify-between gap-2 border-b last:border-b-0 transition-colors cursor-pointer",
                      isDarkMode
                        ? "border-[#2f2821] text-[#ece6dd] hover:bg-[#28211b] hover:text-white"
                        : "border-[#e8e0d2] text-[#21150c] hover:bg-[#f2eadc] hover:text-[#14110e]",
                      isActive &&
                        (isDarkMode
                          ? "bg-[#28211b] text-white"
                          : "bg-[#f2eadc] text-[#14110e]"),
                    )}
                  >
                    <div className="min-w-0 flex-1 flex flex-col">
                      <span
                        className={cn(
                          "text-[10px] font-sans tabular-nums truncate",
                          isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]",
                        )}
                      >
                        {item.kind === "chapter"
                          ? `${t("chapter")} ${item.chapterNumber}`
                          : `${t("chapter")} ${item.chapterNumber} · ${t("scene")} ${item.sceneIndex} · ${translatedChapterTitle}`}
                      </span>
                      <span className="text-sm font-serif font-medium truncate">
                        {renderHighlighted(title)}
                      </span>
                    </div>
                    <ChevronRight
                      className={cn(
                        "w-3.5 h-3.5 shrink-0",
                        isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]",
                      )}
                    />
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenModal(query);
                }}
                className={cn(
                  "w-full px-3.5 py-2 text-xs font-sans font-medium text-center border-t cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#2f2821] bg-[#141210] text-amber-300 hover:bg-[#221d18] hover:text-amber-200"
                    : "border-[#e8e0d2] bg-[#f7f1e6] text-amber-800 hover:bg-[#ede3d2] hover:text-amber-950",
                )}
              >
                {t("openFullQuickJump")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
