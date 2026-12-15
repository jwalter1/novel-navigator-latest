import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  BookA,
  Bookmark as BookmarkIcon,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  Highlighter,
  Home,
  Image as ImageIcon,
  Languages,
  List,
  LogIn,
  Maximize2,
  MessageSquare,
  Minimize2,
  Search,
  Settings,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { shouldAutoFocusDropdownInput } from "../lib/platform";
import { Chapter, Novel, Scene } from "../types";
import {
  searchChaptersAndScenes,
  splitHighlightSegments,
} from "../lib/quickJumpSearch";
import { ReaderNovelTimer } from "./ReaderNovelTimer";
import { SessionGoalTimerButton } from "./SessionGoalTimer";
import { ReadingSpeedControl } from "./ReadingSpeedControl";
import { AmbientAtmosphereSelector } from "./AmbientAtmosphereSelector";
import { LanguageSelector } from "./LanguageSelector";
import { useLanguage } from "../contexts/LanguageContext";
import { useNovelOutlineTranslation } from "../hooks/useTranslatedTexts";
import { getCachedPassageTranslation } from "../services/translationService";

export type VisualStageNavMenu = "chapter" | "scene" | "passage" | null;

export interface VisualStageHeaderProps {
  novel: Novel;
  selectedNovelId: string | null;
  activeVersion: "unabridged" | "abridged";
  chapters: Chapter[];
  currentChapter: Chapter | undefined;
  currentChapterIndex: number;
  currentScene: Scene | undefined;
  currentSceneIndex: number;
  currentDialogueIndex: number;
  openNavMenu: VisualStageNavMenu;
  setOpenNavMenu: React.Dispatch<React.SetStateAction<VisualStageNavMenu>>;
  isDarkMode: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isAudioEnabled: boolean;
  onToggleAudioEnabled: () => void;
  isImmersiveReaderEnabled: boolean;
  onToggleImmersiveReader: () => void;
  readingSpeed: number;
  onChangeReadingSpeed: (speed: number) => void;
  isReadingPaused: boolean;
  getCurrentNovelSessionSeconds: () => number;
  novelSavedCount: number;
  vocabCount: number;
  bookChatsCount: number;
  user: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  onBackToLibrary: () => void;
  onBackToBookMenu: () => void;
  onSelectChapter: (chapterIndex: number) => void;
  onSelectScene: (sceneIndex: number) => void;
  onSelectDialogue: (dialogueIndex: number) => void;
  onJumpToChapterScene: (chapterIndex: number, sceneIndex: number) => void;
  onOpenQuickJump: () => void;
  onSwitchToStackedView: () => void;
  onOpenSessionLog: () => void;
  onOpenBookmarksModal: (tab?: "highlights" | "bookmarks") => void;
  onSaveBookmark: () => void;
  onOpenVocabularyModal: () => void;
  onOpenChatModal: () => void;
  onOpenBackgroundSelector?: () => void;
  onOpenSettingsModal: () => void;
  onLogin: () => void;
  onLogout: () => void;
  onStopAudio: () => void;
  onOutsideDismiss?: () => void;
}

export const VisualStageHeader: React.FC<VisualStageHeaderProps> = ({
  novel,
  selectedNovelId,
  activeVersion,
  chapters,
  currentChapter,
  currentChapterIndex,
  currentScene,
  currentSceneIndex,
  currentDialogueIndex,
  openNavMenu,
  setOpenNavMenu,
  isDarkMode,
  isFullscreen,
  onToggleFullscreen,
  isAudioEnabled,
  onToggleAudioEnabled,
  isImmersiveReaderEnabled,
  onToggleImmersiveReader,
  readingSpeed,
  onChangeReadingSpeed,
  isReadingPaused,
  getCurrentNovelSessionSeconds,
  novelSavedCount,
  vocabCount,
  bookChatsCount,
  user,
  onBackToLibrary,
  onBackToBookMenu,
  onSelectChapter,
  onSelectScene,
  onSelectDialogue,
  onJumpToChapterScene,
  onOpenQuickJump,
  onSwitchToStackedView,
  onOpenSessionLog,
  onOpenBookmarksModal,
  onSaveBookmark,
  onOpenVocabularyModal,
  onOpenChatModal,
  onOpenBackgroundSelector,
  onOpenSettingsModal,
  onLogin,
  onLogout,
  onStopAudio,
  onOutsideDismiss,
}) => {
  const navDropdownRef = useRef<HTMLDivElement | null>(null);
  const dropdownListRef = useRef<HTMLDivElement | null>(null);
  const [navSearchQuery, setNavSearchQuery] = useState("");
  const {
    language,
    languageMeta,
    isNonEnglish,
    translateBookText,
    setTranslateBookText,
    bilingualTranslation,
    setBilingualTranslation,
    t,
  } = useLanguage();

  const tr = useNovelOutlineTranslation({
    metadata: novel.metadata,
    chapters,
    currentChapterIndex,
    enabled: true,
    includeAllChapters: true,
  });

  // Close Chapter / Scene / Passage dropdown when clicking outside
  useEffect(() => {
    if (!openNavMenu) return;
    const handlePointerDown = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target instanceof Element &&
        target.closest("[data-visual-nav-backdrop='true']")
      ) {
        return;
      }
      if (navDropdownRef.current && target && !navDropdownRef.current.contains(target)) {
        onOutsideDismiss?.();
        setOpenNavMenu(null);
        setNavSearchQuery("");
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onOutsideDismiss?.();
        setOpenNavMenu(null);
        setNavSearchQuery("");
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape, true);
    };
  }, [openNavMenu, setOpenNavMenu, onOutsideDismiss]);

  // Auto-scroll active item into view when opening Chapter / Scene / Passage dropdown
  useEffect(() => {
    if (!openNavMenu) return;
    const timer = window.setTimeout(() => {
      const container = dropdownListRef.current;
      if (!container) return;
      const selected = container.querySelector<HTMLElement>("[data-nav-selected='true']");
      if (selected) {
        container.scrollTop =
          selected.offsetTop - container.clientHeight / 2 + selected.clientHeight / 2;
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [openNavMenu]);

  const pinnedPositionLabels = useMemo(() => {
    const chapterNum = currentChapter?.id || currentChapterIndex + 1;
    const chapterTitleRaw = currentChapter?.title?.trim()
      ? tr(currentChapter.title)
      : `${t("chapter")} ${chapterNum}`;
    const hasChapterPrefix = !/^chapter\b/i.test(currentChapter?.title?.trim() || "");
    const chapterPrefix = hasChapterPrefix ? `${t("chapter")} ${chapterNum}` : null;
    const chapterLabel = hasChapterPrefix
      ? `${chapterPrefix} · ${chapterTitleRaw}`
      : chapterTitleRaw;

    const sceneNum = currentSceneIndex + 1;
    const sceneTitleRaw = currentScene?.title?.trim()
      ? tr(currentScene.title)
      : `${t("scene")} ${sceneNum}`;
    const hasScenePrefix = !/^scene\b/i.test(currentScene?.title?.trim() || "");
    const scenePrefix = hasScenePrefix ? `${t("scene")} ${sceneNum}` : null;
    const sceneLabel = hasScenePrefix
      ? `${scenePrefix} · ${sceneTitleRaw}`
      : sceneTitleRaw;

    const sceneTotal = currentScene?.dialogue?.length || 0;
    const passageNum =
      sceneTotal > 0 ? Math.min(sceneTotal, currentDialogueIndex + 1) : 0;

    return {
      chapterPrefix,
      chapterName: chapterTitleRaw,
      chapterLabel,
      scenePrefix,
      sceneName: sceneTitleRaw,
      sceneLabel,
      passageNum,
      sceneTotal,
    };
  }, [currentChapter, currentChapterIndex, currentScene, currentSceneIndex, currentDialogueIndex, tr, t]);

  const navSearchMatches = useMemo(() => {
    if (!navSearchQuery.trim() || openNavMenu === "passage") return [];
    return searchChaptersAndScenes(chapters, navSearchQuery, {
      filter: "all",
      boostChapterIndex: currentChapterIndex,
    });
  }, [chapters, navSearchQuery, openNavMenu, currentChapterIndex]);

  const passageMatches = useMemo(() => {
    const list = (currentScene?.dialogue || []).map((line, dIdx) => {
      const speakerName = line.characterId
        ? novel.characters?.[line.characterId]?.name || line.characterId
        : "Narrator";
      return { line, dIdx, speakerName };
    });
    const q = navSearchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        String(item.dIdx + 1) === q ||
        String(item.dIdx + 1).padStart(2, "0").includes(q) ||
        item.speakerName.toLowerCase().includes(q) ||
        item.line.text.toLowerCase().includes(q),
    );
  }, [currentScene, novel.characters, navSearchQuery]);

  const toggleMenu = (target: Exclude<VisualStageNavMenu, null>) => {
    if (openNavMenu !== target) {
      onStopAudio();
    }
    setOpenNavMenu((prev) => (prev === target ? null : target));
    setNavSearchQuery("");
  };

  const row2BtnClass = cn(
    "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
    isDarkMode
      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
      : "light-vellum-btn",
  );

  const row2IconBtnClass = cn(
    "h-7 w-7 rounded-none border shrink-0 cursor-pointer transition-colors",
    isDarkMode
      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
      : "light-vellum-btn",
  );

  return (
    <motion.header
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ duration: 0.2 }}
      className={cn(
        "relative z-[70] shrink-0 w-full border-b backdrop-blur-md transition-colors pt-[env(safe-area-inset-top)] pointer-events-auto",
        isDarkMode
          ? "bg-[#171411]/88 border-[#2e2720]"
          : "light-vellum-header",
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Row 1: Primary Navigation, Pinned Position (Book / Chapter / Scene / Passage), View Mode & Account */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-11 flex items-center justify-between gap-2">
        {/* Left: Landing Page + Pinned Current Position Bar + Quick Jump */}
        <div
          ref={navDropdownRef}
          className="relative flex items-center gap-1.5 min-w-0 flex-1"
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBackToLibrary}
            title="Back to Landing Page (Esc)"
            className={cn(
              "h-8 px-2 xl:px-2.5 rounded-none border text-xs font-sans font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all",
              isDarkMode
                ? "border-[#332b23] bg-[#1e1a16] text-[#dcd3c6] hover:bg-[#2a241e] hover:text-white"
                : "light-vellum-btn",
            )}
          >
            <Home className="w-3.5 h-3.5 xl:mr-1.5 shrink-0" />
            <span className="hidden xl:inline">{t("landingPage")}</span>
          </Button>

          {/* Pinned Current Position Bar: Book · Chapter · Scene · Passage */}
          <div
            className={cn(
              "flex items-center min-w-0 flex-1 h-8 border divide-x font-sans overflow-hidden",
              isDarkMode
                ? "border-[#332b23] bg-[#1b1714] divide-[#2f2720]"
                : "light-vellum-btn divide-[#8e6d42]/35",
            )}
          >
            {/* Book */}
            <button
              type="button"
              onClick={onBackToBookMenu}
              title={`${tr(novel.metadata.title)} (${activeVersion === "abridged" ? t("abridged") : t("unabridged")}) — ${t("bookMenu")}`}
              className={cn(
                "flex items-center gap-1.5 px-2 min-[480px]:px-2.5 h-full min-w-0 max-w-[95px] sm:max-w-[140px] md:max-w-[180px] lg:max-w-[220px] text-left transition-colors cursor-pointer shrink-0",
                isDarkMode
                  ? "text-[#e5dccf] hover:bg-[#25201b]"
                  : "text-[#21150c] hover:bg-[#c1a67d]",
              )}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-70" />
              <span className="hidden min-[480px]:inline truncate text-xs font-serif font-semibold">
                {tr(novel.metadata.title)}
              </span>
            </button>

            {/* Chapter */}
            <button
              type="button"
              onClick={() => toggleMenu("chapter")}
              title={`${pinnedPositionLabels.chapterLabel} — Select Chapter (Quick Jump: Ctrl/Cmd+K)`}
              className={cn(
                "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full min-w-0 flex-1 sm:flex-initial sm:max-w-[175px] md:max-w-[215px] lg:max-w-[245px] text-left text-xs transition-colors cursor-pointer",
                isDarkMode
                  ? "text-[#ece6dd] hover:bg-[#25201b]"
                  : "text-[#1b1109] hover:bg-[#c1a67d]",
                openNavMenu === "chapter" &&
                  (isDarkMode
                    ? "bg-[#2a231c] text-amber-200"
                    : "bg-[#d2b688] text-[#5c3d14]"),
              )}
            >
              <span className="min-w-0 flex items-baseline gap-1 truncate">
                {pinnedPositionLabels.chapterPrefix && (
                  <span className="text-[10px] md:text-xs opacity-65 tabular-nums shrink-0 font-sans">
                    {pinnedPositionLabels.chapterPrefix}
                    <span className="hidden md:inline"> ·</span>
                  </span>
                )}
                <span className="truncate text-[13px] md:text-xs font-serif md:font-sans font-medium">
                  {pinnedPositionLabels.chapterName}
                </span>
              </span>
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 shrink-0 opacity-65 transition-transform",
                  openNavMenu === "chapter" && "rotate-180",
                )}
              />
            </button>

            {/* Scene */}
            <button
              type="button"
              onClick={() => toggleMenu("scene")}
              title={`${pinnedPositionLabels.sceneLabel} — Select Scene (Quick Jump: Ctrl/Cmd+K)`}
              className={cn(
                "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full min-w-0 flex-1 max-w-[155px] sm:max-w-[210px] md:max-w-[250px] lg:max-w-[290px] text-left text-xs transition-colors cursor-pointer",
                isDarkMode
                  ? "text-[#ece6dd] hover:bg-[#25201b]"
                  : "text-[#1b1109] hover:bg-[#c1a67d]",
                openNavMenu === "scene" &&
                  (isDarkMode
                    ? "bg-[#2a231c] text-amber-200"
                    : "bg-[#d2b688] text-[#5c3d14]"),
              )}
            >
              <span className="min-w-0 flex items-baseline gap-1 truncate">
                {pinnedPositionLabels.scenePrefix && (
                  <span className="text-[10px] md:text-xs opacity-65 tabular-nums shrink-0 font-sans">
                    {pinnedPositionLabels.scenePrefix}
                    <span className="hidden md:inline"> ·</span>
                  </span>
                )}
                <span className="truncate text-[13px] md:text-xs font-serif md:font-sans font-medium md:font-normal">
                  {pinnedPositionLabels.sceneName}
                </span>
              </span>
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 shrink-0 opacity-65 transition-transform",
                  openNavMenu === "scene" && "rotate-180",
                )}
              />
            </button>

            {/* Passage */}
            <button
              type="button"
              onClick={() => toggleMenu("passage")}
              title={`Passage ${pinnedPositionLabels.passageNum} of ${pinnedPositionLabels.sceneTotal} — Jump to Passage`}
              className={cn(
                "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full shrink-0 text-xs tabular-nums whitespace-nowrap transition-colors cursor-pointer",
                isDarkMode
                  ? "text-amber-200/95 hover:bg-[#25201b]"
                  : "text-[#5c3d14] hover:bg-[#c1a67d]",
                openNavMenu === "passage" &&
                  (isDarkMode
                    ? "bg-[#2a231c] text-amber-200"
                    : "bg-[#d2b688] text-[#432c0d]"),
              )}
            >
              <span className="hidden lg:inline text-[11px] opacity-75">
                {t("passage")}
              </span>
              <span className="font-mono font-semibold">
                <span className="lg:hidden">P.</span>
                {pinnedPositionLabels.passageNum}/{pinnedPositionLabels.sceneTotal}
              </span>
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 shrink-0 opacity-65 transition-transform",
                  openNavMenu === "passage" && "rotate-180",
                )}
              />
            </button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setOpenNavMenu(null);
              onOpenQuickJump();
            }}
            title="Quick Jump Chapters & Scenes (Ctrl/Cmd+K)"
            className={cn(
              "h-8 w-8 rounded-none border shrink-0 cursor-pointer",
              isDarkMode
                ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#2a241e]"
                : "border-[#a4875e] bg-[#decaa9] text-[#3d2817] hover:text-black hover:bg-[#bca076]",
            )}
          >
            <Search className="w-3.5 h-3.5" />
          </Button>

          {/* Mobile Tap-Away Backdrop for Chapter / Scene / Passage Dropdown */}
          {openNavMenu &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                data-visual-nav-backdrop="true"
                aria-hidden="true"
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOutsideDismiss?.();
                  setOpenNavMenu(null);
                  setNavSearchQuery("");
                }}
                className="sm:hidden fixed inset-0 z-[65] bg-black/30 backdrop-blur-[1px]"
              />,
              document.body,
            )}

          {/* Chapter / Scene / Passage Dropdown Popover */}
          <AnimatePresence>
            {openNavMenu && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.14 }}
                className={cn(
                  "absolute top-full left-0 mt-2 w-[min(92vw,480px)] border shadow-2xl z-[100] overflow-hidden font-sans",
                  isDarkMode
                    ? "bg-[#191613] border-[#383027] text-[#ece6dd]"
                    : "bg-[#decaa9] border-[#9b7d53] text-[#1b1109]",
                )}
              >
                {/* Mobile Header Bar with Prominent Close Button */}
                <div
                  className={cn(
                    "sm:hidden flex items-center justify-between px-3 py-2 border-b",
                    isDarkMode
                      ? "bg-[#1e1a16] border-[#2f2720]"
                      : "bg-[#d2ba95] border-[#ab8e65]",
                  )}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-widest opacity-85">
                    {openNavMenu === "chapter"
                      ? t("selectChapter")
                      : openNavMenu === "scene"
                        ? t("selectScene")
                        : t("jumpToPassage")}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenNavMenu(null);
                      setNavSearchQuery("");
                    }}
                    aria-label={t("close")}
                    className={cn(
                      "h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold border touch-manipulation cursor-pointer transition-colors",
                      isDarkMode
                        ? "border-[#3a3128] bg-[#2a231c] text-[#ece6dd] active:bg-[#383027]"
                        : "border-[#9b7d53] bg-[#e6d5b9] text-[#1b1109] active:bg-[#c8af89]",
                    )}
                  >
                    <span>{t("close")}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div
                  className={cn(
                    "p-2.5 border-b flex items-center gap-2",
                    isDarkMode
                      ? "bg-[#14110f] border-[#2c251e]"
                      : "bg-[#c8af89] border-[#ab8e65]",
                  )}
                >
                  <Search className="w-3.5 h-3.5 opacity-55 shrink-0 ml-1" />
                  <input
                    type="text"
                    value={navSearchQuery}
                    onChange={(e) => setNavSearchQuery(e.target.value)}
                    placeholder={
                      openNavMenu === "passage"
                        ? t("filterPassagesPlaceholder")
                        : t("quickJumpPlaceholder")
                    }
                    autoFocus={shouldAutoFocusDropdownInput()}
                    className={cn(
                      "flex-1 bg-transparent text-xs outline-none",
                      isDarkMode
                        ? "text-[#ece6dd] placeholder:text-[#85796b]"
                        : "text-[#1b1109] placeholder:text-[#6e5f4d]",
                    )}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Escape") {
                        if (navSearchQuery) {
                          setNavSearchQuery("");
                        } else {
                          setOpenNavMenu(null);
                        }
                      } else if (e.key === "Enter" && navSearchQuery.trim()) {
                        if (openNavMenu === "passage" && passageMatches.length > 0) {
                          e.preventDefault();
                          onSelectDialogue(passageMatches[0].dIdx);
                          setOpenNavMenu(null);
                          setNavSearchQuery("");
                        } else if (
                          openNavMenu !== "passage" &&
                          navSearchMatches.length > 0
                        ) {
                          e.preventDefault();
                          onJumpToChapterScene(
                            navSearchMatches[0].chapterIndex,
                            navSearchMatches[0].sceneIndex,
                          );
                          setOpenNavMenu(null);
                          setNavSearchQuery("");
                        }
                      }
                    }}
                  />
                  {navSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setNavSearchQuery("")}
                      className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div
                  ref={dropdownListRef}
                  className="max-h-72 overflow-y-auto p-1.5 space-y-0.5"
                >
                  {openNavMenu === "passage" ? (
                    passageMatches.length === 0 ? (
                      <div className="py-8 text-center text-xs opacity-60">
                        {t("noMatchingPassages")}
                      </div>
                    ) : (
                      passageMatches.map(({ line, dIdx, speakerName }) => {
                        const isActiveRow = dIdx === currentDialogueIndex;
                        return (
                          <button
                            key={dIdx}
                            type="button"
                            data-nav-selected={isActiveRow ? "true" : undefined}
                            onClick={() => {
                              onSelectDialogue(dIdx);
                              setOpenNavMenu(null);
                              setNavSearchQuery("");
                            }}
                            className={cn(
                              "w-full text-left px-3 py-2.5 md:py-2 transition-colors flex flex-col gap-0.5 cursor-pointer",
                              isActiveRow
                                ? isDarkMode
                                  ? "bg-[#2a231c] text-amber-200 font-semibold"
                                  : "bg-[#ba9d73] text-[#1b1109] font-semibold"
                                : isDarkMode
                                  ? "hover:bg-[#231e19]"
                                  : "hover:bg-[#bca076]",
                            )}
                          >
                            <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-65 tabular-nums leading-tight flex items-center justify-between gap-2">
                              <span>
                                {t("passage")} #{String(dIdx + 1).padStart(2, "0")} ·{" "}
                                {speakerName}
                              </span>
                              {isActiveRow && (
                                <span
                                  className={
                                    isDarkMode
                                      ? "text-amber-300"
                                      : "text-[#78531f]"
                                  }
                                >
                                  {t("active")}
                                </span>
                              )}
                            </span>
                            <span className="text-[14px] leading-snug md:text-xs md:leading-normal font-serif line-clamp-2 md:truncate font-normal opacity-95">
                              {(isNonEnglish && translateBookText && getCachedPassageTranslation(language, line.text)) || line.text}
                            </span>
                          </button>
                        );
                      })
                    )
                  ) : navSearchQuery.trim() ? (
                    navSearchMatches.length === 0 ? (
                      <div className="py-8 text-center text-xs opacity-60">
                        {t("noMatchingChaptersScenes")}
                      </div>
                    ) : (
                      navSearchMatches.map((m) => {
                        const label =
                          m.kind === "chapter"
                            ? tr(m.chapterTitle)
                            : tr(m.sceneTitle || "");
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              onJumpToChapterScene(m.chapterIndex, m.sceneIndex);
                              setOpenNavMenu(null);
                              setNavSearchQuery("");
                            }}
                            className={cn(
                              "w-full text-left px-3 py-2.5 md:py-2 transition-colors flex flex-col gap-0.5 cursor-pointer",
                              isDarkMode
                                ? "hover:bg-[#26201b]"
                                : "hover:bg-[#b99d73]",
                            )}
                          >
                            <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-60 tabular-nums leading-tight">
                              {m.kind === "chapter"
                                ? `${t("chapter")} ${m.chapterNumber}`
                                : `${t("chapter")} ${m.chapterNumber} · ${t("scene")} ${m.sceneIndex + 1}`}
                            </span>
                            <span className="text-[15px] leading-snug md:text-xs md:leading-normal font-serif font-medium line-clamp-2 md:truncate">
                              {splitHighlightSegments(label, navSearchQuery).map(
                                (seg, idx) =>
                                  seg.highlight ? (
                                    <mark
                                      key={idx}
                                      className="bg-amber-400/35 text-inherit px-0.5"
                                    >
                                      {seg.text}
                                    </mark>
                                  ) : (
                                    <React.Fragment key={idx}>
                                      {seg.text}
                                    </React.Fragment>
                                  ),
                              )}
                            </span>
                          </button>
                        );
                      })
                    )
                  ) : openNavMenu === "chapter" ? (
                    chapters.map((chap, idx) => {
                      const isSelected = idx === currentChapterIndex;
                      return (
                        <button
                          key={chap.id}
                          type="button"
                          data-nav-selected={isSelected ? "true" : undefined}
                          onClick={() => {
                            onSelectChapter(idx);
                            setOpenNavMenu(null);
                          }}
                          className={cn(
                            "w-full text-left px-3 py-2.5 md:py-2 transition-colors flex flex-col gap-0.5 cursor-pointer",
                            isSelected
                              ? isDarkMode
                                ? "bg-[#2a231c] text-amber-200 font-semibold"
                                : "bg-[#ba9d73] text-[#1b1109] font-semibold"
                              : isDarkMode
                                ? "hover:bg-[#231e19]"
                                : "hover:bg-[#bca076]",
                          )}
                        >
                          <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-60 tabular-nums leading-tight">
                            {t("chapter")} {chap.id || idx + 1} · {chap.scenes.length}{" "}
                            {chap.scenes.length === 1 ? t("scene") : t("scenes")}
                          </span>
                          <span className="text-[15px] leading-snug md:text-xs md:leading-normal font-serif font-medium md:font-normal line-clamp-2 md:truncate">
                            {tr(chap.title)}
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    currentChapter?.scenes?.map((sc, idx) => {
                      const isSelected = idx === currentSceneIndex;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          data-nav-selected={isSelected ? "true" : undefined}
                          onClick={() => {
                            onSelectScene(idx);
                            setOpenNavMenu(null);
                          }}
                          className={cn(
                            "w-full text-left px-3 py-2.5 md:py-2 transition-colors flex flex-col gap-0.5 cursor-pointer",
                            isSelected
                              ? isDarkMode
                                ? "bg-[#2a231c] text-amber-200 font-semibold"
                                : "bg-[#ba9d73] text-[#1b1109] font-semibold"
                              : isDarkMode
                                ? "hover:bg-[#231e19]"
                                : "hover:bg-[#bca076]",
                          )}
                        >
                          <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-60 tabular-nums leading-tight">
                            {t("scene")} {idx + 1} · {sc.dialogue.length} {t("passages")}
                          </span>
                          <span className="text-[15px] leading-snug md:text-xs md:leading-normal font-serif font-medium md:font-normal line-clamp-2 md:truncate">
                            {tr(sc.title)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Row 1 Right: Switch to Stacked View & Account */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSwitchToStackedView}
            title="Switch to Stacked Dialogue List View"
            className={cn(
              "h-8 px-2.5 md:px-3 rounded-none border text-xs font-sans font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors",
              isDarkMode
                ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100"
                : "border-[#b8925a] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471] hover:text-[#3b260a]",
            )}
          >
            <List className="w-3.5 h-3.5 md:mr-1.5 shrink-0" />
            <span className="hidden md:inline">{t("stackedView")}</span>
          </Button>

          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.displayName || user.email || "Reader"} (Click to sign out)`}
              className={cn(
                "h-8 w-8 border overflow-hidden shrink-0 cursor-pointer",
                isDarkMode ? "border-[#332b23]" : "border-[#a4875e]",
              )}
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || ""}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="w-full h-full flex items-center justify-center text-xs font-sans font-bold">
                  {user.displayName?.charAt(0) || "U"}
                </span>
              )}
            </button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onLogin}
              title={t("signIn")}
              className={cn(
                "h-8 w-8 rounded-none border shrink-0 cursor-pointer",
                isDarkMode
                  ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                  : "light-vellum-btn",
              )}
            >
              <LogIn className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Row 2: Reading Tools, Study Actions, & Display Controls */}
      <div
        className={cn(
          "border-t",
          isDarkMode ? "border-[#27211a]" : "light-vellum-strip",
        )}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 reader-toolbar-row no-scrollbar font-sans">
          {/* Left group: Timers, Pacing, Audio, Immersive, & Study Tools */}
          <div className="reader-toolbar-left">
            {selectedNovelId && (
              <ReaderNovelTimer
                novelId={selectedNovelId}
                novelTitle={novel.metadata.title}
                uid={user?.uid}
                isPaused={isReadingPaused}
                getCurrentSessionSeconds={getCurrentNovelSessionSeconds}
                onOpenSessionLog={onOpenSessionLog}
              />
            )}

            <SessionGoalTimerButton isDarkMode={isDarkMode} variant="toolbar" />

            <ReadingSpeedControl
              readingSpeed={readingSpeed}
              onChangeSpeed={onChangeReadingSpeed}
              isAudioEnabled={isAudioEnabled}
              isDarkMode={isDarkMode}
              variant="toolbar"
            />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleAudioEnabled}
              aria-pressed={isAudioEnabled}
              title={isAudioEnabled ? "Disable Auto-Audio" : "Enable Auto-Audio"}
              className={cn(
                "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                isAudioEnabled
                  ? isDarkMode
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                  : isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
              )}
            >
              {isAudioEnabled ? (
                <Volume2 className="w-3 h-3 shrink-0" />
              ) : (
                <VolumeX className="w-3 h-3 shrink-0" />
              )}
              <span className="hidden sm:inline">{t("audio")}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleImmersiveReader}
              aria-pressed={isImmersiveReaderEnabled}
              title={
                isImmersiveReaderEnabled
                  ? "Immersive Reader On — live read-along highlighting & passage spotlight"
                  : "Enable Immersive Reader — live read-along highlighting & passage spotlight"
              }
              className={cn(
                "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                isImmersiveReaderEnabled
                  ? isDarkMode
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                  : isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
              )}
            >
              <BookOpenCheck className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">{t("immersive")}</span>
            </Button>

            {isNonEnglish && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTranslateBookText(!translateBookText)}
                aria-pressed={translateBookText}
                title={
                  translateBookText
                    ? t("hideTranslationTitle")
                    : t("toggleTranslationTitle", {
                        language: languageMeta.nativeName,
                      })
                }
                className={cn(
                  "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                  translateBookText
                    ? isDarkMode
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                      : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                    : isDarkMode
                      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                      : "light-vellum-btn",
                )}
              >
                <Languages className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">
                  {translateBookText ? languageMeta.shortLabel : t("translate")}
                </span>
              </Button>
            )}

            {isNonEnglish && translateBookText && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setBilingualTranslation(!bilingualTranslation)}
                aria-pressed={bilingualTranslation}
                title={
                  bilingualTranslation
                    ? t("hideInlineOriginalTitle")
                    : t("showInlineOriginalTitle")
                }
                className={cn(
                  "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                  bilingualTranslation
                    ? isDarkMode
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                      : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                    : isDarkMode
                      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                      : "light-vellum-btn",
                )}
              >
                <BookOpen className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">{t("inlineOriginal")}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenBookmarksModal("highlights")}
              title={t("highlights")}
              className={cn(row2BtnClass, "relative tabular-nums")}
            >
              <Highlighter className="w-3 h-3 shrink-0" />
              <span className="hidden md:inline">{t("saved")}</span>
              {novelSavedCount > 0 && (
                <span
                  className={cn(
                    "px-1 py-px text-[9px] font-bold leading-none",
                    isDarkMode
                      ? "bg-amber-500 text-[#141210]"
                      : "bg-[#2c241a] text-white",
                  )}
                >
                  {novelSavedCount}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSaveBookmark}
              title={t("bookmark")}
              className={row2BtnClass}
            >
              <BookmarkIcon className="w-3 h-3 shrink-0" />
              <span className="hidden xl:inline">{t("bookmark")}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenVocabularyModal}
              title={t("vocabulary")}
              aria-label={t("vocabulary")}
              className={cn(row2BtnClass, "relative tabular-nums")}
            >
              <BookA className="w-3 h-3 shrink-0" />
              <span className="hidden md:inline">{t("vocab")}</span>
              {vocabCount > 0 && (
                <span
                  className={cn(
                    "px-1 py-px text-[9px] font-bold leading-none",
                    isDarkMode
                      ? "bg-amber-500 text-[#141210]"
                      : "bg-[#2c241a] text-white",
                  )}
                >
                  {vocabCount}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenChatModal}
              title="Ask Literary Companion"
              className={cn(row2BtnClass, "relative tabular-nums")}
            >
              <MessageSquare className="w-3 h-3 shrink-0" />
              <span className="hidden md:inline">{t("companion")}</span>
              {bookChatsCount > 0 && (
                <span
                  className={cn(
                    "px-1 py-px text-[9px] font-bold leading-none",
                    isDarkMode
                      ? "bg-amber-500 text-[#141210]"
                      : "bg-[#2c241a] text-white",
                  )}
                >
                  {bookChatsCount}
                </span>
              )}
            </Button>
          </div>

          {/* Right group: Language, Ambient Atmosphere, Fullscreen, Settings */}
          <div className="reader-toolbar-right">
            <LanguageSelector isDarkMode={isDarkMode} variant="toolbar" />
            <AmbientAtmosphereSelector variant="stacked" isDarkMode={isDarkMode} />

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggleFullscreen}
              title={isFullscreen ? t("exitFullscreen") : t("fullscreen")}
              className={cn(
                row2IconBtnClass,
                isFullscreen &&
                  (isDarkMode
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"),
              )}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </Button>

            {user?.email === "jwalter1@gmail.com" && onOpenBackgroundSelector && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onOpenBackgroundSelector}
                title="Select Stage Image"
                className={row2IconBtnClass}
              >
                <ImageIcon className="w-3.5 h-3.5" />
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onOpenSettingsModal}
              title={t("settings")}
              className={row2IconBtnClass}
            >
              <Settings className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </motion.header>
  );
};
