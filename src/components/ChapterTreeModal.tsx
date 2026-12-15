import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bookmark as BookmarkIcon,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Chapter } from "../types";
import {
  searchChaptersAndScenes,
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

interface ChapterTreeModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapters: Chapter[];
  currentChapterIndex: number;
  currentSceneIndex: number;
  novelTitle?: string;
  isDarkMode: boolean;
  bookmarkedChapterSceneKeys: Set<string>;
  onJumpTo: (chapterIndex: number, sceneIndex: number) => void;
  onToggleBookmark: (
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

export const ChapterTreeModal: React.FC<ChapterTreeModalProps> = ({
  isOpen,
  onClose,
  chapters,
  currentChapterIndex,
  currentSceneIndex,
  novelTitle,
  isDarkMode,
  bookmarkedChapterSceneKeys,
  onJumpTo,
  onToggleBookmark,
}) => {
  const { t } = useLanguage();
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [query, setQuery] = useState("");
  const [showBookmarkedOnly, setShowBookmarkedOnly] = useState(false);
  const [expandedChapters, setExpandedChapters] = useState<Set<number>>(
    () => new Set([currentChapterIndex]),
  );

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

  // Reset search/filter and auto-expand the active chapter whenever the modal opens
  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setShowBookmarkedOnly(false);
      setExpandedChapters(new Set([currentChapterIndex]));
    }
  }, [isOpen, currentChapterIndex]);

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

  const searchMatches = useMemo(() => {
    if (!query.trim()) return [];
    const raw = searchChaptersAndScenes(chapters, query, {
      boostChapterIndex: currentChapterIndex,
    });
    // Hide synthetic intro scene duplicates in scene results since chapter rows already cover index 0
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
    query,
    chapters,
    currentChapterIndex,
    chapterEntries,
    showBookmarkedOnly,
    bookmarkedChapterSceneKeys,
  ]);

  const totalBookmarkedCount = bookmarkedChapterSceneKeys.size;

  const renderHighlighted = (text: string) =>
    splitHighlightSegments(text, query).map((seg, i) =>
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

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.16 }}
          className={cn(
            "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <Card
            className={cn(
              "max-w-2xl w-full max-h-[min(86dvh,var(--modal-safe-max-h))] flex flex-col p-3.5 sm:p-6 rounded-none shadow-2xl border overflow-hidden gap-0",
              isDarkMode
                ? "bg-[#181512] border-[#3d342b] text-[#ece6dd]"
                : "bg-[#decaa9] border-[#96784e] text-[#21150c]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 mb-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "-ml-2 rounded-none cursor-pointer shrink-0",
                    isDarkMode
                      ? "text-[#ece6dd] hover:bg-[#2a231c] hover:text-white dark:hover:bg-[#2a231c] dark:hover:text-white"
                      : "text-[#21150c] hover:bg-[#bca076] hover:text-[#241910] dark:hover:bg-gray-100 dark:hover:text-[#241910]",
                  )}
                  onClick={onClose}
                  aria-label="Back"
                >
                  <ChevronLeft className="w-6 h-6" />
                </Button>
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl font-bold font-serif leading-tight truncate">
                    {t("selectChapter")}
                  </h2>
                  {novelTitle && (
                    <p
                      className={cn(
                        "text-xs font-sans truncate mt-0.5",
                        isDarkMode ? "text-[#9c8e7e]" : "text-gray-500",
                      )}
                    >
                      {tr(novelTitle)}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(totalBookmarkedCount > 0 || showBookmarkedOnly) && (
                  <button
                    type="button"
                    onClick={() => setShowBookmarkedOnly((prev) => !prev)}
                    aria-pressed={showBookmarkedOnly}
                    title={t("bookmarkedCount", { count: totalBookmarkedCount })}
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
                      {t("bookmarkedCount", { count: totalBookmarkedCount })}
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
                      : "text-[#3d2817] hover:bg-[#bca076] hover:text-[#241910]",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  ariaLabel="Close Select Chapter"
                />
              </div>
            </div>

            {/* Quick Jump Search Input */}
            <div className="relative flex items-center mb-3 shrink-0">
              <Search
                className={cn(
                  "w-4 h-4 absolute left-3 pointer-events-none",
                  isDarkMode ? "text-[#9c8e7e]" : "text-gray-400",
                )}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    if (query) {
                      setQuery("");
                    } else {
                      onClose();
                    }
                  } else if (e.key === "Enter" && query.trim()) {
                    if (searchMatches.length > 0) {
                      e.preventDefault();
                      onJumpTo(
                        searchMatches[0].chapterIndex,
                        searchMatches[0].sceneIndex,
                      );
                    }
                  }
                }}
                placeholder={t("quickJumpMenuPlaceholder")}
                aria-label={t("quickJumpMenuPlaceholder")}
                className={cn(
                  "w-full h-10 pl-9 pr-8 text-sm font-sans border outline-none transition-colors",
                  isDarkMode
                    ? "bg-[#1f1b17] border-[#3d342b] text-[#f5efe6] placeholder:text-[#887b6c] focus:border-amber-400/70"
                    : "bg-[#dcc7a5] border-[#96784e] text-[#1b1109] placeholder:text-gray-400 focus:border-[#2c241a]",
                )}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={t("clearFilter")}
                  className={cn(
                    "absolute right-2.5 p-1 cursor-pointer",
                    isDarkMode
                      ? "text-[#a99b89] hover:text-white"
                      : "text-gray-400 hover:text-gray-800",
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Book Summary & Tree Controls Bar */}
            <div
              className={cn(
                "flex items-center justify-between gap-2 pb-2.5 mb-2 border-b text-xs font-sans shrink-0",
                isDarkMode
                  ? "border-[#2d261f] text-[#a99b89]"
                  : "border-[#ebe4d8] text-[#6e604f]",
              )}
            >
              <span className="tabular-nums truncate">
                {query.trim()
                  ? `${searchMatches.length}`
                  : `${bookTotals.chapters} ${bookTotals.chapters === 1 ? t("chapter") : t("chapters")} · ${bookTotals.scenes} ${bookTotals.scenes === 1 ? t("scene") : t("scenes")} · ${bookTotals.pages.toLocaleString()} ${bookTotals.pages === 1 ? t("page") : t("pages")}`}
              </span>
              {!query.trim() && expandableChapterIndices.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleExpandAll}
                  className={cn(
                    "text-xs font-sans font-medium cursor-pointer shrink-0 transition-colors",
                    isDarkMode
                      ? "text-[#c9b9a6] hover:text-amber-300"
                      : "text-[#3d2817] hover:text-[#241910]",
                  )}
                >
                  {allExpanded ? t("collapseAll") : t("expandAll")}
                </button>
              )}
            </div>

            {/* Scrollable Treeview or Search Results */}
            <div
              className={cn(
                "flex-1 min-h-0 max-h-[58vh] overflow-y-auto pr-1.5",
                isDarkMode ? "custom-scrollbar-light" : "custom-scrollbar",
              )}
            >
              {query.trim() ? (
                searchMatches.length === 0 ? (
                  <div className="py-12 text-center text-sm font-sans opacity-65">
                    {t("noMatchingChaptersScenes")}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {searchMatches.map((item) => {
                      const entry = chapterEntries[item.chapterIndex];
                      const translatedChapterTitle = tr(item.chapterTitle);
                      const title =
                        item.kind === "chapter"
                          ? translatedChapterTitle
                          : tr(item.sceneTitle || "");
                      const isItemBookmarked = bookmarkedChapterSceneKeys.has(
                        `${item.chapterIndex}:${item.sceneIndex}`,
                      );
                      const sceneDisplayNum =
                        item.kind === "scene"
                          ? entry?.hasIntro
                            ? item.sceneIndex
                            : item.sceneIndex + 1
                          : 0;
                      const matchedScenePageCount =
                        item.kind === "scene"
                          ? entry?.scenes.find((s) => s.sceneIndex === item.sceneIndex)
                              ?.pageCount ??
                            wordsToRoundedPages(
                              countSceneWords(
                                chapters[item.chapterIndex]?.scenes?.[item.sceneIndex]?.dialogue,
                              ),
                            )
                          : entry?.totalPages ?? 0;
                      const metaLabel =
                        item.kind === "chapter"
                          ? `${entry?.scenes.length ?? item.sceneCount} ${(entry?.scenes.length ?? item.sceneCount) === 1 ? t("scene") : t("scenes")} · ${matchedScenePageCount.toLocaleString()} ${matchedScenePageCount === 1 ? t("page") : t("pages")}`
                          : `${matchedScenePageCount.toLocaleString()} ${matchedScenePageCount === 1 ? t("page") : t("pages")}`;

                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "group flex items-center w-full border border-transparent transition-colors",
                            isDarkMode
                              ? "text-[#ece6dd] hover:bg-[#28211b] hover:text-white"
                              : "text-[#21150c] hover:bg-[#c1a67d] hover:text-[#241910]",
                          )}
                        >
                          <button
                            type="button"
                            className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left py-2.5 pl-3 pr-2 cursor-pointer"
                            onClick={() =>
                              onJumpTo(item.chapterIndex, item.sceneIndex)
                            }
                          >
                            <div className="flex flex-col min-w-0 flex-1">
                              <span
                                className={cn(
                                  "text-[11px] font-sans tabular-nums truncate",
                                  isDarkMode
                                    ? "text-[#a99b89]"
                                    : "text-gray-500",
                                )}
                              >
                                {item.kind === "chapter"
                                  ? `${t("chapter")} ${item.chapterNumber}`
                                  : `${t("chapter")} ${item.chapterNumber} · ${t("scene")} ${sceneDisplayNum} · ${translatedChapterTitle}`}
                              </span>
                              <span className="text-sm font-serif font-medium truncate">
                                {renderHighlighted(title)}
                              </span>
                            </div>
                            <span
                              className={cn(
                                "text-[11px] font-sans tabular-nums shrink-0",
                                isDarkMode ? "text-[#9c8e7e]" : "text-gray-500",
                              )}
                            >
                              {metaLabel}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onToggleBookmark(
                                item.chapterIndex,
                                item.sceneIndex,
                              );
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
                              "w-10 h-10 shrink-0 flex items-center justify-center transition-colors cursor-pointer",
                              isItemBookmarked
                                ? isDarkMode
                                  ? "text-amber-400 hover:text-amber-300"
                                  : "text-amber-600 hover:text-amber-700"
                                : isDarkMode
                                  ? "text-[#8e8070] opacity-60 group-hover:opacity-100 hover:text-amber-400"
                                  : "text-gray-400 opacity-70 group-hover:opacity-100 hover:text-amber-600",
                            )}
                          >
                            <BookmarkIcon
                              className={cn(
                                "w-4 h-4",
                                isItemBookmarked && "fill-current",
                              )}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : visibleTreeEntries.length === 0 ? (
                <div className="py-12 text-center flex flex-col items-center gap-2">
                  <BookmarkIcon
                    className={cn(
                      "w-6 h-6 opacity-35",
                      isDarkMode ? "text-[#b6a897]" : "text-gray-400",
                    )}
                  />
                  <p className="text-sm font-sans opacity-70">
                    No bookmarked chapters or scenes in this book yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowBookmarkedOnly(false)}
                    className={cn(
                      "text-xs font-sans underline underline-offset-4 cursor-pointer",
                      isDarkMode
                        ? "text-amber-300 hover:text-amber-200"
                        : "text-amber-700 hover:text-amber-900",
                    )}
                  >
                    Show all chapters
                  </button>
                </div>
              ) : (
                <div role="tree" aria-label="Chapters and scenes" className="space-y-1.5">
                  {visibleTreeEntries.map((entry) => {
                    const hasScenes = entry.visibleScenes.length > 0;
                    const isExpanded =
                      hasScenes &&
                      (expandedChapters.has(entry.chapterIndex) ||
                        (showBookmarkedOnly && entry.bookmarkedSceneCount > 0));
                    const isSelectedChapter =
                      entry.chapterIndex === currentChapterIndex;

                    return (
                      <div
                        key={entry.chapter.id}
                        role="treeitem"
                        aria-expanded={hasScenes ? isExpanded : undefined}
                        className="select-none"
                      >
                        {/* Chapter Row */}
                        <div
                          className={cn(
                            "group flex items-center w-full min-h-[52px] transition-colors",
                            isDarkMode
                              ? "text-[#ece6dd] hover:bg-[#28211b] hover:text-white"
                              : "text-[#21150c] hover:bg-[#c1a67d] hover:text-[#241910]",
                            isSelectedChapter &&
                              (isDarkMode
                                ? "bg-[#26201a] text-white main-chapter-selected"
                                : "bg-[#c5ac85] main-chapter-selected"),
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
                            <span className="w-9 shrink-0" aria-hidden="true" />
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
                                      "text-[10px] font-sans font-semibold px-1.5 py-0.2 shrink-0",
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
                                {entry.scenes.length === 1 ? t("scene") : t("scenes")}{" "}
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
                                "text-sm font-serif truncate mt-0.5",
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
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onToggleBookmark(entry.chapterIndex, 0);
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
                                entry.isChapterBookmarked && "fill-current",
                              )}
                            />
                          </button>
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
                              transition={{ duration: 0.16, ease: "easeOut" }}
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

                                  return (
                                    <div
                                      key={scene.id}
                                      role="treeitem"
                                      className={cn(
                                        "group/scene flex items-center w-full min-h-[40px] transition-colors",
                                        isDarkMode
                                          ? "text-[#d8cfc2] hover:bg-[#241e19] hover:text-white"
                                          : "text-[#3d3225] hover:bg-[#f7f2e9] hover:text-[#241910]",
                                        isCurrentScene &&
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
                                              isCurrentScene && "font-semibold",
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
                                            isSceneBookmarked && "fill-current",
                                          )}
                                        />
                                      </button>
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
              )}
            </div>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
