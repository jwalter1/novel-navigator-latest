import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bookmark as BookmarkIcon,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Chapter } from "../types";
import {
  QuickJumpAnyResult,
  searchChaptersAndScenes,
  searchFullTextInChapters,
  splitHighlightSegments,
} from "../lib/quickJumpSearch";
import { countWords, WORDS_PER_PAGE } from "../services/readingStatsService";
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";
import { useLanguage } from "../contexts/LanguageContext";
import { useNovelOutlineTranslation } from "../hooks/useTranslatedTexts";

function countSceneWords(dialogue?: Array<{ text?: string }>): number {
  if (!Array.isArray(dialogue) || dialogue.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < dialogue.length; i++) {
    total += countWords(dialogue[i]?.text || "");
  }
  return total;
}

function wordsToRoundedPages(words: number): number {
  if (words <= 0) return 0;
  return Math.max(1, Math.round(words / WORDS_PER_PAGE));
}

interface QuickJumpModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapters: Chapter[];
  currentChapterIndex: number;
  currentSceneIndex: number;
  currentDialogueIndex?: number;
  novelTitle?: string;
  characters?: Record<string, { name: string; color?: string }>;
  isDarkMode: boolean;
  initialQuery?: string;
  bookmarkedChapterSceneKeys?: Set<string>;
  onJumpTo: (chapterIndex: number, sceneIndex: number, dialogueIndex?: number) => void;
  onToggleBookmark?: (
    chapterIndex: number,
    sceneIndex: number,
  ) => void | Promise<void>;
}

interface ChapterTreeEntry {
  chapter: Chapter;
  chapterIndex: number;
  chapterNumber: number;
  hasIntro: boolean;
  totalWords: number;
  totalPages: number;
  scenes: Array<{
    id: string;
    title: string;
    sceneIndex: number;
    displaySceneNumber: number;
    pageCount: number;
  }>;
}

interface TreeNavItem {
  kind: "chapter" | "scene";
  chapterIndex: number;
  sceneIndex: number;
  hasScenes?: boolean;
}

const EMPTY_BOOKMARK_KEYS = new Set<string>();

export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  isOpen,
  onClose,
  chapters,
  currentChapterIndex,
  currentSceneIndex,
  currentDialogueIndex = 0,
  novelTitle,
  characters,
  isDarkMode,
  initialQuery = "",
  bookmarkedChapterSceneKeys = EMPTY_BOOKMARK_KEYS,
  onJumpTo,
  onToggleBookmark,
}) => {
  const { t } = useLanguage();
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const outlineMeta = useMemo(
    () => (novelTitle ? { id: "", title: novelTitle, author: "" } : null),
    [novelTitle],
  );
  const tr = useNovelOutlineTranslation({
    metadata: outlineMeta,
    chapters,
    currentChapterIndex,
    enabled: isOpen,
    includeAllChapters: true,
  });
  const [filter, setFilter] = useState<"all" | "chapters" | "scenes" | "text">("all");
  const [textResultLimit, setTextResultLimit] = useState(120);
  const [showBookmarkedOnly, setShowBookmarkedOnly] = useState(false);
  const [expandedChapters, setExpandedChapters] = useState<Set<number>>(
    () => new Set([currentChapterIndex]),
  );
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery(initialQuery);
      setFilter("all");
      setTextResultLimit(120);
      setShowBookmarkedOnly(false);
      setExpandedChapters(new Set([currentChapterIndex]));
      setActiveIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, initialQuery, currentChapterIndex]);

  useEffect(() => {
    setTextResultLimit(120);
  }, [deferredQuery, filter]);

  const chapterEntries = useMemo<ChapterTreeEntry[]>(() => {
    return chapters.map((chapter, chapterIndex) => {
      const chapterNumber = chapter.id || chapterIndex + 1;
      const introId = `chapter-${chapter.id}-intro`;
      const hasIntro =
        chapter.scenes.length > 0 && chapter.scenes[0].id === introId;

      const totalWords = chapter.scenes.reduce(
        (sum, sc) => sum + countSceneWords(sc.dialogue),
        0,
      );
      const totalPages = wordsToRoundedPages(totalWords);

      const scenes = chapter.scenes
        .map((sc, sceneIndex) => ({
          id: sc.id || `${chapterIndex}-${sceneIndex}`,
          title: sc.title,
          sceneIndex,
          displaySceneNumber: hasIntro ? sceneIndex : sceneIndex + 1,
          pageCount: wordsToRoundedPages(countSceneWords(sc.dialogue)),
          isIntro: hasIntro && sceneIndex === 0,
        }))
        .filter((s) => !s.isIntro)
        .map(({ isIntro: _isIntro, ...rest }) => rest);

      return {
        chapter,
        chapterIndex,
        chapterNumber,
        hasIntro,
        totalWords,
        totalPages,
        scenes,
      };
    });
  }, [chapters]);

  const bookTotals = useMemo(() => {
    let totalScenes = 0;
    let totalWords = 0;
    for (const entry of chapterEntries) {
      totalScenes += entry.scenes.length;
      totalWords += entry.totalWords;
    }
    return {
      chapters: chapterEntries.length,
      scenes: totalScenes,
      pages: wordsToRoundedPages(totalWords),
    };
  }, [chapterEntries]);

  const expandableChapterIndices = useMemo(
    () =>
      chapterEntries
        .filter((entry) => entry.scenes.length > 0)
        .map((entry) => entry.chapterIndex),
    [chapterEntries],
  );

  const allExpanded =
    expandableChapterIndices.length > 0 &&
    expandableChapterIndices.every((idx) => expandedChapters.has(idx));

  const toggleChapterExpanded = (chapterIndex: number) => {
    setExpandedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(chapterIndex)) {
        next.delete(chapterIndex);
      } else {
        next.add(chapterIndex);
      }
      return next;
    });
  };

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedChapters(new Set());
    } else {
      setExpandedChapters(new Set(expandableChapterIndices));
    }
  };

  const isTreeMode = !query.trim() && filter === "all";

  const visibleTreeEntries = useMemo(() => {
    return chapterEntries
      .map((entry) => {
        const isChapterBookmarked = bookmarkedChapterSceneKeys.has(
          `${entry.chapterIndex}:0`,
        );
        const bookmarkedScenes = entry.scenes.filter((s) =>
          bookmarkedChapterSceneKeys.has(`${entry.chapterIndex}:${s.sceneIndex}`),
        );
        return {
          ...entry,
          isChapterBookmarked,
          bookmarkedSceneCount: bookmarkedScenes.length,
          visibleScenes:
            showBookmarkedOnly && bookmarkedScenes.length > 0
              ? bookmarkedScenes
              : entry.scenes,
        };
      })
      .filter(
        (entry) =>
          !showBookmarkedOnly ||
          entry.isChapterBookmarked ||
          entry.bookmarkedSceneCount > 0,
      );
  }, [chapterEntries, bookmarkedChapterSceneKeys, showBookmarkedOnly]);

  // Flat list of navigable rows in tree mode (chapters + currently expanded scenes)
  const treeNavItems = useMemo<TreeNavItem[]>(() => {
    if (!isTreeMode) return [];
    const items: TreeNavItem[] = [];
    for (const entry of visibleTreeEntries) {
      const hasScenes = entry.visibleScenes.length > 0;
      const isExpanded =
        hasScenes &&
        (expandedChapters.has(entry.chapterIndex) ||
          (showBookmarkedOnly && entry.bookmarkedSceneCount > 0));
      items.push({
        kind: "chapter",
        chapterIndex: entry.chapterIndex,
        sceneIndex: 0,
        hasScenes,
      });
      if (isExpanded) {
        for (const scene of entry.visibleScenes) {
          items.push({
            kind: "scene",
            chapterIndex: entry.chapterIndex,
            sceneIndex: scene.sceneIndex,
          });
        }
      }
    }
    return items;
  }, [isTreeMode, visibleTreeEntries, expandedChapters, showBookmarkedOnly]);

  // Lookup map from "chapter:scene" / "chapter:ch" to flat nav index in tree mode
  const treeNavIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    treeNavItems.forEach((item, idx) => {
      const key =
        item.kind === "chapter"
          ? `ch:${item.chapterIndex}`
          : `sc:${item.chapterIndex}:${item.sceneIndex}`;
      map.set(key, idx);
    });
    return map;
  }, [treeNavItems]);

  const trimmedDeferredQuery = deferredQuery.trim();
  const hasFullTextQuery = trimmedDeferredQuery.replace(/"/g, "").trim().length >= 2;

  const titleResults = useMemo(() => {
    if (isTreeMode || filter === "text") return [];
    const raw = searchChaptersAndScenes(chapters, deferredQuery, {
      filter,
      boostChapterIndex: currentChapterIndex,
    });
    // Hide synthetic intro scene duplicates since chapter rows already cover scene index 0
    const deduped = raw.filter((item) => {
      if (item.kind !== "scene") return true;
      const entry = chapterEntries[item.chapterIndex];
      return !(entry?.hasIntro && item.sceneIndex === 0);
    });
    if (!showBookmarkedOnly) return deduped;
    return deduped.filter(
      (item) =>
        bookmarkedChapterSceneKeys.has(
          `${item.chapterIndex}:${item.sceneIndex}`,
        ) ||
        (item.kind === "chapter" &&
          chapterEntries[item.chapterIndex]?.scenes.some((s) =>
            bookmarkedChapterSceneKeys.has(
              `${item.chapterIndex}:${s.sceneIndex}`,
            ),
          )),
    );
  }, [
    isTreeMode,
    chapters,
    deferredQuery,
    filter,
    currentChapterIndex,
    chapterEntries,
    showBookmarkedOnly,
    bookmarkedChapterSceneKeys,
  ]);

  const textSearchResponse = useMemo(() => {
    if (isTreeMode || !hasFullTextQuery || (filter !== "all" && filter !== "text")) {
      return { results: [], totalMatches: 0, truncated: false };
    }
    return searchFullTextInChapters(chapters, deferredQuery, {
      maxResults: filter === "text" ? textResultLimit : 50,
      boostChapterIndex: currentChapterIndex,
      characters,
      bookmarkedChapterSceneKeys,
      showBookmarkedOnly,
    });
  }, [
    isTreeMode,
    hasFullTextQuery,
    filter,
    chapters,
    deferredQuery,
    textResultLimit,
    currentChapterIndex,
    characters,
    bookmarkedChapterSceneKeys,
    showBookmarkedOnly,
  ]);

  const flatResults = useMemo<QuickJumpAnyResult[]>(() => {
    if (isTreeMode) return [];
    if (filter === "text") return textSearchResponse.results;
    if (filter === "all" && textSearchResponse.results.length > 0) {
      return [...titleResults, ...textSearchResponse.results];
    }
    return titleResults;
  }, [isTreeMode, filter, titleResults, textSearchResponse.results]);

  const navCount = isTreeMode ? treeNavItems.length : flatResults.length;
  const totalBookmarkedCount = bookmarkedChapterSceneKeys.size;

  // Keep activeIndex in bounds when tree expands/collapses
  useEffect(() => {
    if (navCount === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= navCount) {
      setActiveIndex(navCount - 1);
    }
  }, [navCount, activeIndex]);

  // When opened or switched to empty query, pre-select and scroll to user's current position
  useEffect(() => {
    if (!isOpen) return;
    if (!query.trim()) {
      let targetIdx = -1;
      if (isTreeMode) {
        const sceneIdx = treeNavIndexMap.get(
          `sc:${currentChapterIndex}:${currentSceneIndex}`,
        );
        const chIdx = treeNavIndexMap.get(`ch:${currentChapterIndex}`);
        targetIdx =
          sceneIdx !== undefined ? sceneIdx : chIdx !== undefined ? chIdx : -1;
      } else {
        const currentSceneMatchIdx = flatResults.findIndex(
          (r) =>
            r.kind === "scene" &&
            r.chapterIndex === currentChapterIndex &&
            r.sceneIndex === currentSceneIndex,
        );
        const currentChapterMatchIdx = flatResults.findIndex(
          (r) => r.kind === "chapter" && r.chapterIndex === currentChapterIndex,
        );
        targetIdx =
          filter === "chapters"
            ? currentChapterMatchIdx
            : currentSceneMatchIdx >= 0
              ? currentSceneMatchIdx
              : currentChapterMatchIdx;
      }

      if (targetIdx >= 0) {
        setActiveIndex(targetIdx);
        window.setTimeout(() => {
          const el = listRef.current?.querySelector(
            `[data-quick-jump-idx="${targetIdx}"]`,
          ) as HTMLElement | null;
          el?.scrollIntoView({ block: "center" });
        }, 70);
        return;
      }
    }
    setActiveIndex(0);
  }, [
    isOpen,
    query,
    filter,
    showBookmarkedOnly,
    isTreeMode,
    currentChapterIndex,
    currentSceneIndex,
  ]);

  const scrollActiveIntoView = (nextIdx: number) => {
    window.requestAnimationFrame(() => {
      const el = listRef.current?.querySelector(
        `[data-quick-jump-idx="${nextIdx}"]`,
      ) as HTMLElement | null;
      el?.scrollIntoView({ block: "nearest" });
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (navCount === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = (activeIndex + 1) % navCount;
      setActiveIndex(next);
      scrollActiveIntoView(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = (activeIndex - 1 + navCount) % navCount;
      setActiveIndex(next);
      scrollActiveIntoView(next);
    } else if (
      isTreeMode &&
      !query.trim() &&
      (e.key === "ArrowRight" || e.key === "ArrowLeft")
    ) {
      const current = treeNavItems[activeIndex];
      if (current?.kind === "chapter" && current.hasScenes) {
        const isCurrentlyExpanded = expandedChapters.has(current.chapterIndex);
        if (e.key === "ArrowRight" && !isCurrentlyExpanded) {
          e.preventDefault();
          toggleChapterExpanded(current.chapterIndex);
        } else if (e.key === "ArrowLeft" && isCurrentlyExpanded) {
          e.preventDefault();
          toggleChapterExpanded(current.chapterIndex);
        }
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isTreeMode) {
        const chosen = treeNavItems[activeIndex] || treeNavItems[0];
        if (chosen) {
          onJumpTo(chosen.chapterIndex, chosen.sceneIndex);
        }
      } else {
        const chosen = flatResults[activeIndex] || flatResults[0];
        if (chosen) {
          onJumpTo(
            chosen.chapterIndex,
            chosen.sceneIndex,
            chosen.kind === "text" ? chosen.dialogueIndex : 0,
          );
        }
      }
    }
  };

  const renderHighlighted = (text: string) => {
    const segments = splitHighlightSegments(text, query);
    return segments.map((seg, i) =>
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

  const renderFlatRow = (item: QuickJumpAnyResult, idx: number) => {
    const isActive = idx === activeIndex;
    const entry = chapterEntries[item.chapterIndex];
    const isCurrentLocation =
      item.kind === "text"
        ? item.chapterIndex === currentChapterIndex &&
          item.sceneIndex === currentSceneIndex &&
          item.dialogueIndex === currentDialogueIndex
        : item.kind === "chapter"
          ? item.chapterIndex === currentChapterIndex && currentSceneIndex === 0
          : item.chapterIndex === currentChapterIndex &&
            item.sceneIndex === currentSceneIndex;
    const isItemBookmarked = bookmarkedChapterSceneKeys.has(
      `${item.chapterIndex}:${item.sceneIndex}`,
    );

    const sceneDisplayNum =
      item.kind !== "chapter"
        ? entry?.hasIntro
          ? item.sceneIndex
          : item.sceneIndex + 1
        : 0;

    if (item.kind === "text") {
      return (
        <div
          key={item.id}
          data-quick-jump-idx={idx}
          onMouseEnter={() => setActiveIndex(idx)}
          className={cn(
            "group w-full min-h-[64px] flex items-center border-b last:border-b-0 transition-colors",
            isDarkMode
              ? "border-[#2f2821] text-[#ece6dd] hover:bg-[#26201a] hover:text-white"
              : "border-[#ebe4d8] text-[#21150c] hover:bg-[#c1a67d] hover:text-[#14110e]",
            isActive &&
              (isDarkMode
                ? "bg-[#26201a] text-white"
                : "bg-[#f5efe4] text-[#14110e]"),
          )}
        >
          <button
            type="button"
            onClick={() =>
              onJumpTo(item.chapterIndex, item.sceneIndex, item.dialogueIndex)
            }
            className="flex-1 min-w-0 px-4 py-2.5 text-left flex flex-col gap-1 cursor-pointer"
          >
            <div
              className={cn(
                "flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] font-sans tabular-nums min-w-0",
                isDarkMode ? "text-[#b6a897]" : "text-[#6e604f]",
              )}
            >
              <span className="shrink-0 font-medium">
                Chapter {item.chapterNumber}
              </span>
              {!(entry?.hasIntro && item.sceneIndex === 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-medium">
                    Scene {sceneDisplayNum}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="shrink-0 opacity-85">
                Line {item.dialogueIndex + 1}
              </span>
              {item.speakerName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold",
                      isDarkMode ? "text-[#d4c5b0]" : "text-[#4a3b2c]",
                    )}
                  >
                    {item.speakerName}
                  </span>
                </>
              )}
              {item.matchedInModern && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={cn(
                      "shrink-0 font-medium",
                      isDarkMode ? "text-sky-300/90" : "text-sky-700",
                    )}
                  >
                    Modern
                  </span>
                </>
              )}
              {item.sceneTitle && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden sm:inline truncate opacity-75">
                    {tr(item.sceneTitle)}
                  </span>
                </>
              )}
              {isCurrentLocation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={cn(
                      "font-semibold shrink-0",
                      isDarkMode ? "text-amber-300" : "text-amber-700",
                    )}
                  >
                    {t("currentBadge")}
                  </span>
                </>
              )}
            </div>

            <p
              className={cn(
                "font-serif text-[15px] sm:text-base leading-relaxed line-clamp-3",
                isDarkMode ? "text-[#f2ece3]" : "text-[#1e1812]",
              )}
            >
              {renderHighlighted(item.snippet)}
            </p>
          </button>

          {onToggleBookmark && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onToggleBookmark(item.chapterIndex, item.sceneIndex);
              }}
              aria-label={
                isItemBookmarked
                  ? `Remove bookmark for Chapter ${item.chapterNumber}, Scene ${sceneDisplayNum}`
                  : `Bookmark Chapter ${item.chapterNumber}, Scene ${sceneDisplayNum}`
              }
              aria-pressed={isItemBookmarked}
              title={isItemBookmarked ? "Remove bookmark" : "Bookmark scene"}
              className={cn(
                "w-11 self-stretch shrink-0 flex items-center justify-center transition-colors cursor-pointer",
                isItemBookmarked
                  ? isDarkMode
                    ? "text-amber-400 hover:text-amber-300"
                    : "text-amber-600 hover:text-amber-700"
                  : isDarkMode
                    ? "text-[#8e8070] opacity-55 group-hover:opacity-100 hover:text-amber-400"
                    : "text-gray-400 opacity-65 group-hover:opacity-100 hover:text-amber-600",
              )}
            >
              <BookmarkIcon
                className={cn("w-4 h-4", isItemBookmarked && "fill-current")}
              />
            </button>
          )}
        </div>
      );
    }

    const translatedChapterTitle = tr(item.chapterTitle);
    const primaryTitle =
      item.kind === "chapter"
        ? translatedChapterTitle
        : tr(item.sceneTitle || "");

    const sceneCount = entry?.scenes.length ?? item.sceneCount;
    const pageCount =
      item.kind === "chapter"
        ? entry?.totalPages ?? 0
        : entry?.scenes.find((s) => s.sceneIndex === item.sceneIndex)
            ?.pageCount ??
          wordsToRoundedPages(
            countSceneWords(
              chapters[item.chapterIndex]?.scenes?.[item.sceneIndex]?.dialogue,
            ),
          );

    const metaLabel =
      item.kind === "chapter"
        ? `${sceneCount} ${sceneCount === 1 ? t("scene") : t("scenes")} · ${pageCount.toLocaleString()} ${pageCount === 1 ? t("page") : t("pages")}`
        : `${pageCount.toLocaleString()} ${pageCount === 1 ? t("page") : t("pages")}`;

    return (
      <div
        key={item.id}
        data-quick-jump-idx={idx}
        onMouseEnter={() => setActiveIndex(idx)}
        className={cn(
          "group w-full min-h-[54px] flex items-center border-b last:border-b-0 transition-colors",
          isDarkMode
            ? "border-[#2f2821] text-[#ece6dd] hover:bg-[#26201a] hover:text-white"
            : "border-[#ebe4d8] text-[#21150c] hover:bg-[#c1a67d] hover:text-[#14110e]",
          isActive &&
            (isDarkMode
              ? "bg-[#26201a] text-white"
              : "bg-[#f5efe4] text-[#14110e]"),
        )}
      >
        <button
          type="button"
          onClick={() => onJumpTo(item.chapterIndex, item.sceneIndex, 0)}
          className="flex-1 min-w-0 px-4 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div
              className={cn(
                "flex items-center gap-1.5 text-[11px] font-sans tabular-nums min-w-0",
                isDarkMode ? "text-[#b6a897]" : "text-[#6e604f]",
              )}
            >
              <span className="shrink-0 font-medium">
                {t("chapter")} {item.chapterNumber}
              </span>
              {item.kind === "scene" && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-medium">
                    {t("scene")} {sceneDisplayNum}
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden sm:inline truncate opacity-80">
                    {renderHighlighted(translatedChapterTitle)}
                  </span>
                </>
              )}
              {isCurrentLocation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={cn(
                      "font-semibold shrink-0",
                      isDarkMode ? "text-amber-300" : "text-amber-700",
                    )}
                  >
                    {t("currentBadge")}
                  </span>
                </>
              )}
            </div>

            <div
              className={cn(
                "font-serif text-base sm:text-[17px] leading-snug truncate",
                item.kind === "chapter" ? "font-semibold" : "font-normal",
              )}
            >
              {renderHighlighted(primaryTitle)}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 font-sans text-xs tabular-nums">
            <span className={isDarkMode ? "text-[#9c8e7e]" : "text-[#7a6b58]"}>
              {metaLabel}
            </span>
            {!onToggleBookmark && (
              <ChevronRight
                className={cn(
                  "w-4 h-4 transition-transform",
                  isActive && "translate-x-0.5",
                  isDarkMode ? "text-[#b6a897]" : "text-[#7a6b58]",
                )}
              />
            )}
          </div>
        </button>

        {onToggleBookmark && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void onToggleBookmark(item.chapterIndex, item.sceneIndex);
            }}
            aria-label={
              isItemBookmarked
                ? `Remove bookmark for ${item.kind === "chapter" ? `Chapter ${item.chapterNumber}` : item.sceneTitle || `Scene ${sceneDisplayNum}`}`
                : `Bookmark ${item.kind === "chapter" ? `Chapter ${item.chapterNumber}` : item.sceneTitle || `Scene ${sceneDisplayNum}`}`
            }
            aria-pressed={isItemBookmarked}
            title={
              isItemBookmarked
                ? "Remove bookmark"
                : item.kind === "chapter"
                  ? "Bookmark chapter"
                  : "Bookmark scene"
            }
            className={cn(
              "w-11 self-stretch shrink-0 flex items-center justify-center transition-colors cursor-pointer",
              isItemBookmarked
                ? isDarkMode
                  ? "text-amber-400 hover:text-amber-300"
                  : "text-amber-600 hover:text-amber-700"
                : isDarkMode
                  ? "text-[#8e8070] opacity-55 group-hover:opacity-100 hover:text-amber-400"
                  : "text-gray-400 opacity-65 group-hover:opacity-100 hover:text-amber-600",
            )}
          >
            <BookmarkIcon
              className={cn("w-4 h-4", isItemBookmarked && "fill-current")}
            />
          </button>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className={cn(
            "fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-start sm:items-center justify-center modal-safe-backdrop",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) onClose();
          }}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleKeyDown}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ duration: 0.16 }}
            className={cn(
              "w-full max-w-2xl",
              isMaximized && "modal-maximized-panel",
            )}
          >
            <Card
              className={cn(
                "w-full max-h-[min(86dvh,var(--modal-safe-max-h))] rounded-none border shadow-2xl flex flex-col overflow-hidden p-0 gap-0",
                isDarkMode
                  ? "bg-[#181512] border-[#3d342b] text-[#ece6dd]"
                  : "bg-[#decaa9] border-[#96784e] text-[#21150c]",
                isMaximized && "modal-maximized-panel",
              )}
            >
              {/* Header with upper-left Back button */}
              <div
                className={cn(
                  "px-4 pt-3.5 pb-3 border-b flex flex-col gap-3 shrink-0",
                  isDarkMode
                    ? "border-[#2f2821] bg-[#141210]"
                    : "border-[#e6dec8] bg-[#f8f3ea]",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        inputRef.current?.blur();
                        onClose();
                      }}
                      title="Close Quick Jump (Esc)"
                      aria-label="Back"
                      className={cn(
                        "h-10 w-10 sm:h-8 sm:w-8 -ml-1 rounded-none shrink-0 cursor-pointer touch-manipulation",
                        isDarkMode
                          ? "text-[#ece6dd] hover:bg-[#2a231c] hover:text-white dark:hover:bg-[#2a231c] dark:hover:text-white"
                          : "text-[#21150c] hover:bg-[#eae0d0] hover:text-[#14110e] dark:hover:bg-[#eae0d0] dark:hover:text-[#14110e]",
                      )}
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </Button>
                    <div className="min-w-0">
                      <h2 className="font-serif text-lg sm:text-xl font-bold leading-tight truncate">
                        {t("quickJump")}
                      </h2>
                      {novelTitle && (
                        <p
                          className={cn(
                            "text-xs font-sans truncate",
                            isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]",
                          )}
                        >
                          {tr(novelTitle)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onToggleBookmark &&
                      (totalBookmarkedCount > 0 || showBookmarkedOnly) && (
                        <button
                          type="button"
                          onClick={() => setShowBookmarkedOnly((prev) => !prev)}
                          aria-pressed={showBookmarkedOnly}
                          title={
                            showBookmarkedOnly
                              ? "Show all chapters and scenes"
                              : "Show bookmarked chapters and scenes only"
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-sans border transition-colors cursor-pointer shrink-0 whitespace-nowrap",
                            showBookmarkedOnly
                              ? isDarkMode
                                ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                                : "bg-[#d5bb90] border-amber-500 text-amber-800"
                              : isDarkMode
                                ? "border-[#3d342b] text-[#b6a897] hover:bg-[#28211b] hover:text-white"
                                : "border-[#96784e] text-[#3d2817] hover:bg-[#c1a67d] hover:text-[#241910]",
                          )}
                        >
                          <BookmarkIcon
                            className={cn(
                              "w-3.5 h-3.5",
                              showBookmarkedOnly && "fill-current",
                            )}
                          />
                          <span className="tabular-nums hidden sm:inline">
                            Bookmarked ({totalBookmarkedCount})
                          </span>
                          <span className="tabular-nums sm:hidden">
                            {totalBookmarkedCount}
                          </span>
                        </button>
                      )}
                    <ModalMaximizeButton
                      isMaximized={isMaximized}
                      onToggle={toggleMaximize}
                      className={cn(
                        "h-8 w-8 rounded-none",
                        isDarkMode
                          ? "text-[#b6a897] hover:bg-[#2a231c] hover:text-white"
                          : "text-[#3d2817] hover:bg-[#eae0d0] hover:text-[#14110e]",
                      )}
                    />
                    <ModalCloseButton
                      onClick={onClose}
                      isDarkMode={isDarkMode}
                      shape="square"
                      ariaLabel="Close Quick Jump"
                    />
                  </div>
                </div>

                {/* Search Input */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0 flex items-center">
                    <Search
                      className={cn(
                        "w-4 h-4 absolute left-3.5 pointer-events-none",
                        isDarkMode ? "text-[#9c8e7e]" : "text-[#7a6b58]",
                      )}
                    />
                    <input
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={
                        filter === "text"
                          ? 'Search book text (e.g. a word, character, or "exact phrase")...'
                          : 'Search chapters, scenes, or book text ("exact phrase")...'
                      }
                      aria-label="Search chapters, scenes, and book text"
                      className={cn(
                        "w-full h-11 pl-10 pr-9 text-sm font-sans border outline-none transition-colors",
                        isDarkMode
                          ? "bg-[#1f1b17] border-[#3d342b] text-[#f5efe6] placeholder:text-[#887b6c] focus:border-amber-400/70"
                          : "bg-[#decaa9] border-[#96784e] text-[#1a140f] placeholder:text-[#6f573a] focus:border-[#2c241a]",
                      )}
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          inputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className={cn(
                          "absolute right-1.5 h-8 w-8 inline-flex items-center justify-center cursor-pointer transition-colors touch-manipulation",
                          isDarkMode
                            ? "text-[#a99b89] hover:text-white"
                            : "text-[#5c4429] hover:text-[#14110e]",
                        )}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      inputRef.current?.blur();
                      onClose();
                    }}
                    className={cn(
                      "sm:hidden h-11 px-3 border text-sm font-sans font-medium shrink-0 transition-colors cursor-pointer touch-manipulation",
                      isDarkMode
                        ? "border-[#3d342b] bg-[#211c17] text-amber-300 active:bg-[#2d261f]"
                        : "border-[#96784e] bg-[#d4bc95] text-[#21150c] active:bg-[#c7ac82]",
                    )}
                  >
                    Cancel
                  </button>
                </div>

                {/* Filter Controls, Book Totals & Tree Expand/Collapse */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className={cn(
                      "inline-flex p-0.5 border",
                      isDarkMode
                        ? "bg-[#1f1b17] border-[#3d342b]"
                        : "bg-[#c1a67e] border-[#d8cbb8]",
                    )}
                  >
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "chapters", label: "Chapters" },
                        { id: "scenes", label: "Scenes" },
                        { id: "text", label: "Text" },
                      ] as const
                    ).map((tab) => {
                      const active = filter === tab.id;
                      const textBadgeCount =
                        tab.id === "text" && hasFullTextQuery
                          ? textSearchResponse.totalMatches
                          : null;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFilter(tab.id)}
                          className={cn(
                            "px-3 py-1 text-xs font-sans font-medium transition-colors cursor-pointer whitespace-nowrap",
                            active
                              ? isDarkMode
                                ? "bg-[#d4c5b0] text-[#141210]"
                                : "bg-[#2c241a] text-white"
                              : isDarkMode
                                ? "text-[#b6a897] hover:text-white"
                                : "text-[#3d2817] hover:text-[#14110e]",
                          )}
                        >
                          {tab.label}
                          {textBadgeCount !== null && textBadgeCount > 0 && (
                            <span className="ml-1 opacity-75 tabular-nums">
                              ({textBadgeCount.toLocaleString()})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3 text-xs font-sans min-w-0">
                    <span
                      className={cn(
                        "tabular-nums truncate",
                        isDarkMode ? "text-[#a99b89]" : "text-[#6e604f]",
                      )}
                    >
                      {filter === "text"
                        ? !hasFullTextQuery
                          ? "Type 2+ chars to search text"
                          : textSearchResponse.truncated
                            ? `Showing ${textSearchResponse.results.length.toLocaleString()} of ${textSearchResponse.totalMatches.toLocaleString()} passages`
                            : `${textSearchResponse.totalMatches.toLocaleString()} ${textSearchResponse.totalMatches === 1 ? "passage" : "passages"}`
                        : trimmedDeferredQuery
                          ? filter === "all" && textSearchResponse.totalMatches > 0
                            ? `${titleResults.length} ${titleResults.length === 1 ? "title" : "titles"} · ${textSearchResponse.totalMatches.toLocaleString()} ${textSearchResponse.totalMatches === 1 ? "passage" : "passages"}`
                            : `${flatResults.length} ${flatResults.length === 1 ? "match" : "matches"}`
                          : `${bookTotals.chapters} ${bookTotals.chapters === 1 ? "ch" : "chs"} · ${bookTotals.scenes} ${bookTotals.scenes === 1 ? "scene" : "scenes"} · ${bookTotals.pages.toLocaleString()} ${bookTotals.pages === 1 ? "page" : "pages"}`}
                    </span>

                    {isTreeMode && expandableChapterIndices.length > 0 && (
                      <button
                        type="button"
                        onClick={handleToggleExpandAll}
                        className={cn(
                          "text-xs font-sans font-medium cursor-pointer shrink-0 transition-colors whitespace-nowrap",
                          isDarkMode
                            ? "text-[#d4c5b0] hover:text-amber-300"
                            : "text-[#3d2817] hover:text-[#241910]",
                        )}
                      >
                        {allExpanded ? "Collapse all" : "Expand all"}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Scrollable Chapter Treeview or Flat / Search Results */}
              <div
                ref={listRef}
                className={cn(
                  "flex-1 min-h-0 overflow-y-auto",
                  isDarkMode ? "custom-scrollbar-light" : "custom-scrollbar",
                )}
              >
                {isTreeMode ? (
                  visibleTreeEntries.length === 0 ? (
                    <div className="py-14 px-6 text-center flex flex-col items-center gap-2">
                      <BookmarkIcon
                        className={cn(
                          "w-7 h-7 opacity-35",
                          isDarkMode ? "text-[#b6a897]" : "text-gray-400",
                        )}
                      />
                      <p className="font-serif text-base">
                        No bookmarked chapters or scenes in this book yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowBookmarkedOnly(false)}
                        className={cn(
                          "text-xs font-sans underline underline-offset-4 cursor-pointer mt-1",
                          isDarkMode
                            ? "text-amber-300 hover:text-amber-200"
                            : "text-amber-800 hover:text-amber-950",
                        )}
                      >
                        Show all chapters
                      </button>
                    </div>
                  ) : (
                    <div
                      role="tree"
                      aria-label="Chapters and scenes"
                      className="py-1.5 px-2 space-y-1"
                    >
                      {visibleTreeEntries.map((entry) => {
                        const hasScenes = entry.visibleScenes.length > 0;
                        const isExpanded =
                          hasScenes &&
                          (expandedChapters.has(entry.chapterIndex) ||
                            (showBookmarkedOnly &&
                              entry.bookmarkedSceneCount > 0));
                        const isSelectedChapter =
                          entry.chapterIndex === currentChapterIndex;
                        const chapterNavIdx =
                          treeNavIndexMap.get(`ch:${entry.chapterIndex}`) ?? -1;
                        const isChapterActive =
                          chapterNavIdx >= 0 && chapterNavIdx === activeIndex;

                        return (
                          <div
                            key={entry.chapter.id}
                            role="treeitem"
                            aria-expanded={hasScenes ? isExpanded : undefined}
                            className="select-none"
                          >
                            {/* Chapter Row */}
                            <div
                              data-quick-jump-idx={
                                chapterNavIdx >= 0 ? chapterNavIdx : undefined
                              }
                              onMouseEnter={() => {
                                if (chapterNavIdx >= 0) {
                                  setActiveIndex(chapterNavIdx);
                                }
                              }}
                              className={cn(
                                "group flex items-center w-full min-h-[52px] transition-colors",
                                isDarkMode
                                  ? "text-[#ece6dd] hover:bg-[#28211b] hover:text-white"
                                  : "text-[#21150c] hover:bg-[#c1a67d] hover:text-[#241910]",
                                (isSelectedChapter || isChapterActive) &&
                                  (isDarkMode
                                    ? "bg-[#26201a] text-white"
                                    : "bg-[#c5ac85] text-[#14110e]"),
                              )}
                            >
                              {/* Expand / Collapse Toggle */}
                              {hasScenes ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleChapterExpanded(entry.chapterIndex);
                                  }}
                                  aria-label={
                                    isExpanded
                                      ? `Collapse Chapter ${entry.chapterNumber} scenes`
                                      : `Expand Chapter ${entry.chapterNumber} scenes`
                                  }
                                  aria-expanded={isExpanded}
                                  className={cn(
                                    "w-9 self-stretch shrink-0 flex items-center justify-center cursor-pointer transition-colors",
                                    isDarkMode
                                      ? "text-[#a99b89] hover:text-white"
                                      : "text-[#6e604f] hover:text-[#241910]",
                                  )}
                                >
                                  <ChevronRight
                                    className={cn(
                                      "w-4 h-4 transition-transform duration-150",
                                      isExpanded && "rotate-90",
                                    )}
                                  />
                                </button>
                              ) : (
                                <span
                                  className="w-9 shrink-0"
                                  aria-hidden="true"
                                />
                              )}

                              {/* Chapter Jump Target */}
                              <button
                                type="button"
                                className="flex-1 min-w-0 py-2 pr-2 flex flex-col text-left cursor-pointer"
                                onClick={() => onJumpTo(entry.chapterIndex, 0)}
                              >
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={cn(
                                        "text-xs font-sans font-bold uppercase tracking-wide shrink-0",
                                        isSelectedChapter
                                          ? isDarkMode
                                            ? "text-amber-300"
                                            : "text-amber-800"
                                          : isDarkMode
                                            ? "text-[#d4c5b0]"
                                            : "text-[#3d3225]",
                                      )}
                                    >
                                      {t("chapter")} {entry.chapterNumber}
                                    </span>
                                    {isSelectedChapter && (
                                      <span
                                        className={cn(
                                          "text-[10px] font-sans font-semibold px-1.5 py-0.5 shrink-0",
                                          isDarkMode
                                            ? "bg-amber-500/20 text-amber-300"
                                            : "bg-amber-100 text-amber-800",
                                        )}
                                      >
                                        {t("currentBadge")}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={cn(
                                      "text-[11px] font-sans tabular-nums shrink-0",
                                      isDarkMode
                                        ? "text-[#9c8e7e]"
                                        : "text-[#6e604f]",
                                    )}
                                  >
                                    {entry.scenes.length}{" "}
                                    {entry.scenes.length === 1
                                      ? t("scene")
                                      : t("scenes")}{" "}
                                    · {entry.totalPages.toLocaleString()}{" "}
                                    {entry.totalPages === 1 ? t("page") : t("pages")}
                                    {!isExpanded &&
                                      entry.bookmarkedSceneCount > 0 && (
                                        <span
                                          className={cn(
                                            "ml-1.5 font-medium",
                                            isDarkMode
                                              ? "text-amber-400"
                                              : "text-amber-700",
                                          )}
                                        >
                                          · {entry.bookmarkedSceneCount} {t("saved")}
                                        </span>
                                      )}
                                  </span>
                                </div>
                                <span
                                  className={cn(
                                    "text-sm sm:text-[15px] font-serif truncate mt-0.5",
                                    isSelectedChapter
                                      ? "font-semibold"
                                      : "font-medium",
                                    isDarkMode
                                      ? "text-[#ece6dd]"
                                      : "text-[#21150c]",
                                  )}
                                >
                                  {tr(entry.chapter.title)}
                                </span>
                              </button>

                              {/* Chapter Bookmark Toggle */}
                              {onToggleBookmark && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void onToggleBookmark(
                                      entry.chapterIndex,
                                      0,
                                    );
                                  }}
                                  aria-label={
                                    entry.isChapterBookmarked
                                      ? `Remove bookmark for Chapter ${entry.chapterNumber}`
                                      : `Bookmark Chapter ${entry.chapterNumber}`
                                  }
                                  aria-pressed={entry.isChapterBookmarked}
                                  title={
                                    entry.isChapterBookmarked
                                      ? "Remove chapter bookmark"
                                      : "Bookmark chapter"
                                  }
                                  className={cn(
                                    "w-10 self-stretch shrink-0 flex items-center justify-center transition-colors cursor-pointer",
                                    entry.isChapterBookmarked
                                      ? isDarkMode
                                        ? "text-amber-400 hover:text-amber-300"
                                        : "text-amber-600 hover:text-amber-700"
                                      : isDarkMode
                                        ? "text-[#8e8070] opacity-55 group-hover:opacity-100 hover:text-amber-400"
                                        : "text-gray-400 opacity-65 group-hover:opacity-100 hover:text-amber-600",
                                  )}
                                >
                                  <BookmarkIcon
                                    className={cn(
                                      "w-4 h-4",
                                      entry.isChapterBookmarked &&
                                        "fill-current",
                                    )}
                                  />
                                </button>
                              )}
                            </div>

                            {/* Expandable Child Scenes List */}
                            <AnimatePresence initial={false}>
                              {isExpanded && (
                                <motion.div
                                  role="group"
                                  aria-label={`Chapter ${entry.chapterNumber} scenes`}
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: "auto", opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{
                                    duration: 0.16,
                                    ease: "easeOut",
                                  }}
                                  className="overflow-hidden"
                                >
                                  <div
                                    className={cn(
                                      "ml-4 pl-3 py-1 space-y-0.5 border-l",
                                      isDarkMode
                                        ? "border-[#352d25]"
                                        : "border-[#dfd4c2]",
                                    )}
                                  >
                                    {entry.visibleScenes.map((scene) => {
                                      const isSceneBookmarked =
                                        bookmarkedChapterSceneKeys.has(
                                          `${entry.chapterIndex}:${scene.sceneIndex}`,
                                        );
                                      const isCurrentScene =
                                        isSelectedChapter &&
                                        scene.sceneIndex === currentSceneIndex;
                                      const sceneNavIdx =
                                        treeNavIndexMap.get(
                                          `sc:${entry.chapterIndex}:${scene.sceneIndex}`,
                                        ) ?? -1;
                                      const isSceneActive =
                                        sceneNavIdx >= 0 &&
                                        sceneNavIdx === activeIndex;

                                      return (
                                        <div
                                          key={scene.id}
                                          role="treeitem"
                                          data-quick-jump-idx={
                                            sceneNavIdx >= 0
                                              ? sceneNavIdx
                                              : undefined
                                          }
                                          onMouseEnter={() => {
                                            if (sceneNavIdx >= 0) {
                                              setActiveIndex(sceneNavIdx);
                                            }
                                          }}
                                          className={cn(
                                            "group/scene flex items-center w-full min-h-[40px] transition-colors",
                                            isDarkMode
                                              ? "text-[#d8cfc2] hover:bg-[#241e19] hover:text-white"
                                              : "text-[#3d3225] hover:bg-[#f7f2e9] hover:text-[#241910]",
                                            (isCurrentScene || isSceneActive) &&
                                              (isDarkMode
                                                ? "bg-[#2a221b] text-white"
                                                : "bg-[#c9b18b] text-[#1a140f]"),
                                          )}
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onJumpTo(
                                                entry.chapterIndex,
                                                scene.sceneIndex,
                                              )
                                            }
                                            className="flex-1 min-w-0 py-1.5 pl-2.5 pr-2 flex items-center justify-between gap-2.5 text-left cursor-pointer"
                                          >
                                            <div className="min-w-0 flex items-center gap-2">
                                              <span
                                                className={cn(
                                                  "text-[11px] font-sans tabular-nums shrink-0",
                                                  isCurrentScene
                                                    ? isDarkMode
                                                      ? "text-amber-300 font-semibold"
                                                      : "text-amber-800 font-semibold"
                                                    : isDarkMode
                                                      ? "text-[#9c8e7e]"
                                                      : "text-[#7a6b58]",
                                                )}
                                              >
                                                {t("scene")} {scene.displaySceneNumber}
                                              </span>
                                              <span
                                                className={cn(
                                                  "text-sm font-serif truncate",
                                                  isCurrentScene &&
                                                    "font-semibold",
                                                )}
                                              >
                                                {tr(scene.title)}
                                              </span>
                                            </div>

                                            <span
                                              className={cn(
                                                "text-[11px] font-sans tabular-nums shrink-0",
                                                isDarkMode
                                                  ? "text-[#8c7f70]"
                                                  : "text-[#7a6b58]",
                                              )}
                                            >
                                              {scene.pageCount.toLocaleString()}{" "}
                                              {scene.pageCount === 1
                                                ? t("page")
                                                : t("pages")}
                                            </span>
                                          </button>

                                          {onToggleBookmark && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void onToggleBookmark(
                                                  entry.chapterIndex,
                                                  scene.sceneIndex,
                                                );
                                              }}
                                              aria-label={
                                                isSceneBookmarked
                                                  ? `Remove bookmark for Scene ${scene.displaySceneNumber}: ${scene.title}`
                                                  : `Bookmark Scene ${scene.displaySceneNumber}: ${scene.title}`
                                              }
                                              aria-pressed={isSceneBookmarked}
                                              title={
                                                isSceneBookmarked
                                                  ? "Remove scene bookmark"
                                                  : "Bookmark scene"
                                              }
                                              className={cn(
                                                "w-9 h-9 shrink-0 flex items-center justify-center transition-colors cursor-pointer",
                                                isSceneBookmarked
                                                  ? isDarkMode
                                                    ? "text-amber-400 hover:text-amber-300"
                                                    : "text-amber-600 hover:text-amber-700"
                                                  : isDarkMode
                                                    ? "text-[#8e8070] opacity-45 group-hover/scene:opacity-100 hover:text-amber-400"
                                                    : "text-gray-400 opacity-55 group-hover/scene:opacity-100 hover:text-amber-600",
                                              )}
                                            >
                                              <BookmarkIcon
                                                className={cn(
                                                  "w-3.5 h-3.5",
                                                  isSceneBookmarked &&
                                                    "fill-current",
                                                )}
                                              />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : flatResults.length === 0 ? (
                  <div className="py-14 px-6 text-center flex flex-col items-center gap-2">
                    {filter === "text" && !hasFullTextQuery ? (
                      <>
                        <FileText
                          className={cn(
                            "w-8 h-8 opacity-30",
                            isDarkMode ? "text-[#b6a897]" : "text-[#6e604f]",
                          )}
                        />
                        <p className="font-serif text-base">
                          Search every passage and line of dialogue in this book.
                        </p>
                        <p
                          className={cn(
                            "text-xs font-sans max-w-sm",
                            isDarkMode ? "text-[#9c8e7e]" : "text-[#7a6b58]",
                          )}
                        >
                          Type at least 2 characters, or wrap words in quotes for an exact phrase.
                        </p>
                      </>
                    ) : (
                      <>
                        <Search
                          className={cn(
                            "w-8 h-8 opacity-30",
                            isDarkMode ? "text-[#b6a897]" : "text-[#6e604f]",
                          )}
                        />
                        <p className="font-serif text-base">
                          {query.trim()
                            ? `No ${showBookmarkedOnly ? "bookmarked " : ""}${filter === "text" ? "passages" : "chapters, scenes, or passages"} match "${query}"`
                            : showBookmarkedOnly
                              ? "No bookmarked chapters or scenes match this filter."
                              : "No chapters or scenes found."}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setQuery("");
                            setFilter("all");
                            setShowBookmarkedOnly(false);
                            inputRef.current?.focus();
                          }}
                          className={cn(
                            "text-xs font-sans underline underline-offset-4 cursor-pointer mt-1",
                            isDarkMode
                              ? "text-amber-300 hover:text-amber-200"
                              : "text-amber-800 hover:text-amber-950",
                          )}
                        >
                          Reset filters
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <div>
                    {flatResults.map((item, idx) => {
                      const showPassagesDivider =
                        filter === "all" &&
                        item.kind === "text" &&
                        idx > 0 &&
                        flatResults[idx - 1]?.kind !== "text";
                      return (
                        <React.Fragment key={item.id}>
                          {showPassagesDivider && (
                            <div
                              className={cn(
                                "px-4 py-1.5 text-[11px] font-sans font-semibold uppercase tracking-wider border-y flex items-center justify-between",
                                isDarkMode
                                  ? "bg-[#141210] border-[#2f2821] text-[#a99b89]"
                                  : "bg-[#f8f3ea] border-[#e6dec8] text-[#6e604f]",
                              )}
                            >
                              <span>Book Text Matches</span>
                              <span className="tabular-nums font-normal normal-case tracking-normal">
                                {textSearchResponse.totalMatches.toLocaleString()}{" "}
                                {textSearchResponse.totalMatches === 1
                                  ? "passage"
                                  : "passages"}
                              </span>
                            </div>
                          )}
                          {renderFlatRow(item, idx)}
                        </React.Fragment>
                      );
                    })}

                    {textSearchResponse.truncated && (
                      <div
                        className={cn(
                          "px-4 py-3 border-t flex items-center justify-center",
                          isDarkMode ? "border-[#2f2821]" : "border-[#ebe4d8]",
                        )}
                      >
                        {filter === "all" ? (
                          <button
                            type="button"
                            onClick={() => setFilter("text")}
                            className={cn(
                              "text-xs font-sans font-medium px-3 py-1.5 border transition-colors cursor-pointer",
                              isDarkMode
                                ? "border-[#3d342b] text-[#d4c5b0] hover:bg-[#26201a] hover:text-white"
                                : "border-[#96784e] text-[#4a3b2c] hover:bg-[#c1a67d] hover:text-[#14110e]",
                            )}
                          >
                            View all {textSearchResponse.totalMatches.toLocaleString()} text matches
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setTextResultLimit((n) => n + 120)}
                            className={cn(
                              "text-xs font-sans font-medium px-3 py-1.5 border transition-colors cursor-pointer",
                              isDarkMode
                                ? "border-[#3d342b] text-[#d4c5b0] hover:bg-[#26201a] hover:text-white"
                                : "border-[#96784e] text-[#4a3b2c] hover:bg-[#c1a67d] hover:text-[#14110e]",
                            )}
                          >
                            Show more matches ({textSearchResponse.results.length.toLocaleString()} of{" "}
                            {textSearchResponse.totalMatches.toLocaleString()})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Subtle Keyboard Shortcut Footer */}
              <div
                className={cn(
                  "hidden sm:flex items-center justify-between gap-2 px-4 py-2 border-t text-[11px] font-sans shrink-0",
                  isDarkMode
                    ? "border-[#2f2821] bg-[#141210] text-[#9c8e7e]"
                    : "border-[#e6dec8] bg-[#f8f3ea] text-[#7a6b58]",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <CornerDownLeft className="w-3 h-3" />
                  <span>
                    Enter to jump · Arrows to navigate
                    {isTreeMode ? " · Left/Right to fold" : ""} · Esc to close
                  </span>
                </div>
                {onToggleBookmark && (
                  <span>Click bookmark icon to save a chapter or scene</span>
                )}
              </div>
              {/* Thumb-friendly Close Footer (Mobile) */}
              <div
                className={cn(
                  "sm:hidden px-3 py-2 border-t shrink-0",
                  isDarkMode
                    ? "border-[#2f2821] bg-[#141210]"
                    : "border-[#b99d73] bg-[#d4be98]",
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    inputRef.current?.blur();
                    onClose();
                  }}
                  className={cn(
                    "w-full h-10 border text-sm font-sans font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation",
                    isDarkMode
                      ? "border-[#3d342b] bg-[#1e1a15] text-[#ece6dd] active:bg-[#2a231c]"
                      : "border-[#96784e] bg-[#e5d3b5] text-[#21150c] active:bg-[#d8c19c]",
                  )}
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span>Close</span>
                </button>
              </div>
            </Card>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
