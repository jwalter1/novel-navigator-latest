import React, { Suspense } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Eye,
  Loader2,
  X,
  RefreshCw,
  Play,
  Pause,
  Sparkles,
  History,
  Mic,
  Share2,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { useUIStore } from "../stores/useUIStore";
import { useReaderStore } from "../stores/useReaderStore";
import { useAppDomain } from "../contexts/AppDomainContext";
import { useLanguage } from "../contexts/LanguageContext";
import { useSceneTranslation } from "../hooks/useSceneTranslation";
import { StageTextureOverlay } from "./StageTextureOverlay";
import { VisualStageHeader } from "./VisualStageHeader";
import { CachedAsset } from "./CachedAsset";
import { CharacterHoverCard } from "./CharacterHoverCard";
import {
  VisualImmersiveDialogueText,
  VisualImmersiveProgressBar,
} from "./VisualImmersiveLeaf";
import { DialoguePageTurnContainer, PageTurnSheen } from "./DialoguePageTurn";
import { ReaderBottomControls } from "./ReaderBottomControls";
import { unlockAudio } from "../services/ttsService";
import {
  deleteBookChat,
  type Bookmark,
  type Highlight,
  type BookChatSession,
} from "../services/cacheService";
import { getLoadedNovelThemes } from "../lib/thematicBackgroundsLoader";
import { resolveCoverImage } from "../lib/resolutionUtils";
import type { Chapter, Character, DialogueLine, Scene } from "../types";
import type { TextOffsetRange } from "../lib/textSelection";
import type { VocabEntry, ReaderVocabLookup } from "../lib/vocabularyExtractor";
import type { QuoteSharePayload } from "../lib/quoteImageGenerator";
import type { PendingCompanionQuery } from "./ReaderSideNotesPanel";
import type { CharacterMoodBadgeInfo } from "../utils/characterMood";

const ShakespeareModernPanel = lazyWithRetry(() =>
  import("./ShakespeareModernPanel").then((m) => ({
    default: m.ShakespeareModernPanel,
  })),
);
const ReaderSideNotesPanel = lazyWithRetry(() =>
  import("./ReaderSideNotesPanel").then((m) => ({
    default: m.ReaderSideNotesPanel,
  })),
);

export interface VisualStageReaderHostProps {
  readerRootRef: React.RefObject<HTMLDivElement | null>;
  prefersReducedMotion: boolean | null;
  displayedStageBg: { key: string; url: string } | null;
  stageBgAspectRatio: number;
  setStageBgAspectRatio: React.Dispatch<React.SetStateAction<number>>;
  allS3Assets: { key: string; url: string }[];
  chapters: Chapter[];
  currentChapter: Chapter | undefined;
  currentScene: Scene | undefined;
  currentDialogue: DialogueLine | undefined;
  currentCharacter: Character | null;
  currentCharacterMood: CharacterMoodBadgeInfo;
  hasMoodShifted: boolean;
  shouldShowSprite: boolean;
  isGenerating: Record<string, boolean>;
  assetVersion: number;
  isShakespeareWork: boolean;
  isReadingPaused: boolean;
  isReadingPausedRef: React.MutableRefObject<boolean>;
  isVisualReadAlongActive: boolean;
  isVisualSilentPlaying: boolean;
  visualProgressSource: "audio" | "silent";
  dialoguePageKey: string;
  pageDirection: 1 | -1;
  isTouchInputMode: boolean;
  currentDialogueHighlights: Highlight[];
  touchSelectionRange: TextOffsetRange | null;
  touchSelectionRangeRef: React.MutableRefObject<TextOffsetRange | null>;
  recentlyAppliedHighlight: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    text: string;
    appliedAt: number;
  } | null;
  readerVocabLookup: ReaderVocabLookup;
  readerVocabEntries: VocabEntry[];
  visualNavDismissedAtRef: React.MutableRefObject<number>;
  setDialogueScrollEl: (el: HTMLDivElement | null) => void;
  setDialogueTextEl: (el: HTMLParagraphElement | null) => void;
  handlePointerDown: (e: React.PointerEvent | React.TouchEvent) => void;
  handlePointerUp: (
    e: React.PointerEvent | React.TouchEvent | React.MouseEvent,
  ) => void;
  toggleCharLore: (e?: React.MouseEvent | React.PointerEvent) => void;
  resolveCharacterSprite: (charId: string) => string;
  handleStopAudio: () => void;
  handlePlayAudio: (forceRegenerate?: boolean) => Promise<void>;
  togglePauseAudio: (e: any) => void;
  toggleAudioPlayback: () => void;
  handleSetReadingSpeed: (speed: number) => void;
  handleSetAutoAdvance: (val: boolean) => void;
  handleQuickJumpTo: (cIdx: number, sIdx: number, dIdx?: number) => void;
  handleSaveBookmark: (
    dialogueIdxOverride?: number,
    chapterIdxOverride?: number,
    sceneIdxOverride?: number,
  ) => void;
  prevDialogue: () => void;
  nextDialogue: (options?: { fromAutoAdvance?: boolean }) => void;
  clearHoveredVocabTooltip: () => void;
  scheduleHoveredVocabTooltip: (el: HTMLElement | null) => void;
  syncTouchSelectionUI: (range: TextOffsetRange | null) => void;
  handleDialogueWordDoubleClick: (
    element: HTMLElement,
    rawText: string,
    clientX: number,
    clientY: number,
    locationOverride?: {
      chapterIndex: number;
      sceneIndex: number;
      dialogueIndex: number;
    },
  ) => void;
  handleOpenQuoteShare: (payload: QuoteSharePayload) => void;
  onAdminEditDialogue?: (
    chapterIndex: number,
    sceneIndex: number,
    dialogueIndex: number,
  ) => void;
  hasSideLoadedNotes: boolean;
  sideLoadedHighlights: Highlight[];
  sideLoadedBookmarks: Bookmark[];
  sideLoadedChats: BookChatSession[];
  activePendingCompanion: PendingCompanionQuery | null;
  copiedHighlightId: string | null;
  setPendingCompanionQuery: React.Dispatch<
    React.SetStateAction<(PendingCompanionQuery & { pageKey: string }) | null>
  >;
  handleAskCompanion: (
    overrideText?: string,
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => Promise<void> | void;
  handleDeleteHighlight: (highlight: Highlight) => Promise<void>;
  handleCopyHighlight: (highlight: Highlight) => Promise<void>;
  handleShareHighlightQuote: (highlight: Highlight) => void;
  handleAddHighlightToVocab: (
    highlight: Highlight,
  ) => Promise<{ added?: boolean; alreadyExists?: boolean; error?: string }>;
}

export function VisualStageReaderHost({
  readerRootRef,
  prefersReducedMotion,
  displayedStageBg,
  stageBgAspectRatio,
  setStageBgAspectRatio,
  allS3Assets,
  chapters,
  currentChapter,
  currentScene,
  currentDialogue,
  currentCharacter,
  currentCharacterMood,
  hasMoodShifted,
  shouldShowSprite,
  isGenerating,
  assetVersion,
  isShakespeareWork,
  isReadingPaused,
  isReadingPausedRef,
  isVisualReadAlongActive,
  isVisualSilentPlaying,
  visualProgressSource,
  dialoguePageKey,
  pageDirection,
  isTouchInputMode,
  currentDialogueHighlights,
  touchSelectionRange,
  touchSelectionRangeRef,
  recentlyAppliedHighlight,
  readerVocabLookup,
  readerVocabEntries,
  visualNavDismissedAtRef,
  setDialogueScrollEl,
  setDialogueTextEl,
  handlePointerDown,
  handlePointerUp,
  toggleCharLore,
  resolveCharacterSprite,
  handleStopAudio,
  handlePlayAudio,
  togglePauseAudio,
  toggleAudioPlayback,
  handleSetReadingSpeed,
  handleSetAutoAdvance,
  handleQuickJumpTo,
  handleSaveBookmark,
  prevDialogue,
  nextDialogue,
  clearHoveredVocabTooltip,
  scheduleHoveredVocabTooltip,
  syncTouchSelectionUI,
  handleDialogueWordDoubleClick,
  handleOpenQuoteShare,
  onAdminEditDialogue,
  hasSideLoadedNotes,
  sideLoadedHighlights,
  sideLoadedBookmarks,
  sideLoadedChats,
  activePendingCompanion,
  copiedHighlightId,
  setPendingCompanionQuery,
  handleAskCompanion,
  handleDeleteHighlight,
  handleCopyHighlight,
  handleShareHighlightQuote,
  handleAddHighlightToVocab,
}: VisualStageReaderHostProps) {
  const {
    isDarkMode,
    isFullscreen,
    stageTexture,
    stageTextureIntensity,
    isDialogueHidden,
    setIsDialogueHidden,
    openVisualNavMenu,
    setOpenVisualNavMenu,
    setIsMenuOpen,
    setQuickJumpInitialQuery,
    setIsQuickJumpOpen,
    setReaderViewMode,
    setSessionLogInitialScope,
    setIsSessionLogOpen,
    setActiveBookmarkTab,
    setIsBookmarksOpen,
    setVocabInitialWordId,
    setIsVocabularyOpen,
    setIsChatOpen,
    setRequestedChatId,
    setIsBackgroundSelectorOpen,
    setIsSettingsOpen,
    isCharLoreOpen,
    setIsCharLoreOpen,
    setDramatisPersonaeInitialCharId,
    setIsDramatisPersonaeOpen,
    setIsRegenerateModalOpen,
    setIsSpriteHistoryOpen,
    setSelectedCharForVoice,
    setIsCharVoiceSelectorOpen,
    setIsProgressOpen,
    isShakespearePanelCollapsed,
    setIsShakespearePanelCollapsed,
    isSideNotesCollapsed,
    setIsSideNotesCollapsed,
    setAnnotationDialogState,
  } = useUIStore();

  const {
    languageMeta,
    bilingualTranslation,
    t,
  } = useLanguage();

  const {
    novel,
    selectedNovelId,
    bookVersions,
    currentChapterIndex,
    setCurrentChapterIndex,
    currentSceneIndex,
    setCurrentSceneIndex,
    currentDialogueIndex,
    setCurrentDialogueIndex,
    setHistory,
    isScenePaused,
    setIsScenePaused,
    isManualPaused,
    setIsManualPaused,
    isAudioEnabled,
    setIsAudioEnabled,
    isAudioLoading,
    isAudioPlaying,
    isAudioPaused,
    isAudioStarting,
    isAutoAdvance,
    isAutoAdvancePending,
    isElevenLabsActive,
    isCacheActive,
    readingSpeed,
    isImmersiveReaderEnabled,
    setIsImmersiveReaderEnabled,
    readerTypography,
  } = useReaderStore();

  const {
    isTranslationActive,
    translatedByIndex,
  } = useSceneTranslation({
    dialogue: currentScene?.dialogue,
    novelTitle: novel?.metadata?.title,
    originalLanguageCode: novel?.metadata?.originalLanguageCode,
    focusIndex: currentDialogueIndex,
  });
  const activeTranslatedText = isTranslationActive
    ? translatedByIndex[currentDialogueIndex] ?? null
    : null;

  const {
    user,
    isAdmin,
    bookmarks,
    highlights,
    bookChats,
    setBookChats,
    toggleFullscreen,
    returnToLandingPage,
    handleLogin,
    handleLogout,
    getCurrentNovelSessionSeconds,
  } = useAppDomain();

  return (
    <div
      ref={readerRootRef}
      className={cn(
        "relative flex h-screen supports-[height:100dvh]:h-[100dvh] w-full max-w-full overflow-hidden no-touch-callout transition-colors duration-300",
        stageTexture === "none"
          ? "bg-black"
          : isDarkMode
            ? "bg-[#120f0c]"
            : "bg-[#c9b18b]",
        readerTypography === "sans" ? "font-reader-sans" : "font-reader-serif",
      )}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {/* Full-Screen Material Texture Backdrop — all the way in the background across the entire viewport */}
      <StageTextureOverlay
        texture={stageTexture}
        intensity={stageTextureIntensity}
        isDarkMode={isDarkMode}
        variant="stage"
        className="z-0"
      />

      {/* Main Reader Stage */}
      <div
        className="relative z-[1] flex-1 h-full min-w-0 overflow-hidden"
        onPointerDown={handlePointerDown}
        onClick={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchEnd={handlePointerUp}
      >
        {/* Background Layer */}
        <div
          className={cn(
            "absolute inset-x-0 top-0 overflow-hidden",
            isDialogueHidden ? "bottom-0" : "bottom-[52px] md:bottom-[60px]",
          )}
        >
          <AnimatePresence mode="sync" initial={false}>
            {displayedStageBg?.url && (
              <motion.div
                key={displayedStageBg.key}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 1.05 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, scale: isDialogueHidden ? 1 : 1.02 }
                }
                exit={{
                  opacity: 0,
                  transition: prefersReducedMotion
                    ? { duration: 0.2 }
                    : { duration: 0.85, delay: 0.12, ease: [0.4, 0, 0.2, 1] },
                }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.2 }
                    : { duration: 0.85, ease: [0.22, 1, 0.36, 1] }
                }
                className="absolute inset-0 flex items-center justify-center pointer-events-none will-change-[opacity,transform] [container-type:size]"
              >
                <img
                  src={displayedStageBg.url}
                  alt="Stage Image"
                  className="object-cover select-none"
                  style={{
                    aspectRatio: `${stageBgAspectRatio}`,
                    width: `min(100%, calc(100cqh * ${stageBgAspectRatio}))`,
                    height: "auto",
                    maxHeight: "100%",
                    opacity: stageTexture !== "none" ? 0.94 : 1,
                    WebkitMaskImage: isDialogueHidden
                      ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 10%, black 90%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 6%, black 92%, transparent 100%)"
                      : "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 11%, black 89%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.65) 3%, black 8%, black 84%, rgba(0,0,0,0.52) 94%, transparent 100%)",
                    maskImage: isDialogueHidden
                      ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 10%, black 90%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 6%, black 92%, transparent 100%)"
                      : "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 11%, black 89%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.65) 3%, black 8%, black 84%, rgba(0,0,0,0.52) 94%, transparent 100%)",
                    WebkitMaskComposite: "source-in",
                    maskComposite: "intersect",
                  }}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      const nextRatio = img.naturalWidth / img.naturalHeight;
                      if (Math.abs(nextRatio - stageBgAspectRatio) > 0.01) {
                        setStageBgAspectRatio(nextRatio);
                      }
                    }
                  }}
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    const defaultThemedUrl = selectedNovelId
                      ? allS3Assets.find(
                          (a) =>
                            a.key ===
                            `backgrounds/fallbacks/${selectedNovelId}/default.jpg`,
                        )?.url ||
                        getLoadedNovelThemes()?.[selectedNovelId]?.["default"]
                      : null;
                    const coverFallbackUrl = novel?.metadata
                      ? resolveCoverImage(
                          novel.metadata,
                          selectedNovelId || novel.metadata.id,
                        )
                      : "";

                    if (target.src.includes("picsum.photos")) return;
                    if (
                      defaultThemedUrl &&
                      !target.src.includes(defaultThemedUrl)
                    ) {
                      target.src = defaultThemedUrl;
                      return;
                    }
                    if (
                      coverFallbackUrl &&
                      !target.src.includes(coverFallbackUrl)
                    ) {
                      target.src = coverFallbackUrl;
                      return;
                    }
                    target.src = `https://picsum.photos/seed/${currentScene?.id || "default"}/1920/1080?blur=10`;
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Immersive Reader Backdrop Spotlight Scrim */}
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-0 pointer-events-none transition-opacity duration-300 motion-reduce:transition-none z-[15]",
            isImmersiveReaderEnabled && !isDialogueHidden && !isScenePaused
              ? isVisualReadAlongActive
                ? "opacity-100 bg-black/38"
                : "opacity-100 bg-black/18"
              : "opacity-0",
          )}
        />

        <AnimatePresence>
          {isDialogueHidden && (
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="absolute bottom-6 right-6 z-[100]"
            >
              <Button
                onClick={() => setIsDialogueHidden(false)}
                className="rounded-full w-12 h-12 bg-black/40 backdrop-blur-md border border-white/20 text-white hover:bg-black/60 shadow-2xl"
                title="Show Interface (H)"
              >
                <Eye className="w-6 h-6" />
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isScenePaused && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1 }}
              className="absolute inset-0 bg-black z-[80] flex flex-col items-center justify-center pointer-events-none"
            >
              <motion.div
                key={`pause-overlay-${currentChapter?.id || "none"}-${currentScene?.id || "none"}`}
                initial={{ scale: 0.95, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 1.05, opacity: 0, y: -10 }}
                className="flex flex-col items-center gap-6"
              >
                <div className="w-16 h-px bg-white/20" />
                <div className="flex flex-col items-center gap-2">
                  <div className="text-white/20 text-[8px] uppercase tracking-[0.4em] font-serif font-bold">
                    {currentChapter?.title}
                  </div>
                  <div className="text-white/60 text-lg md:text-2xl font-serif text-center px-4">
                    {currentScene?.title}
                  </div>
                </div>
                <div className="w-16 h-px bg-white/20" />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Foreground Safe-Zone Column: Top Bar + Dialogue Region + Bottom Controls */}
        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
          {/* Top Two-Row Editorial Navigation & Utility Header (mirrors Stacked View) */}
          <AnimatePresence>
            {!isDialogueHidden && !isScenePaused && novel && (
              <VisualStageHeader
                novel={novel}
                selectedNovelId={selectedNovelId}
                activeVersion={
                  novel.version ||
                  (selectedNovelId
                    ? bookVersions[selectedNovelId]
                    : undefined) ||
                  "unabridged"
                }
                chapters={chapters}
                currentChapter={currentChapter}
                currentChapterIndex={currentChapterIndex}
                currentScene={currentScene}
                currentSceneIndex={currentSceneIndex}
                currentDialogueIndex={currentDialogueIndex}
                openNavMenu={openVisualNavMenu}
                setOpenNavMenu={setOpenVisualNavMenu}
                isDarkMode={isDarkMode}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isAudioEnabled={isAudioEnabled}
                onToggleAudioEnabled={() => {
                  if (isAudioEnabled) handleStopAudio();
                  setIsAudioEnabled((prev) => !prev);
                }}
                isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                onToggleImmersiveReader={() =>
                  setIsImmersiveReaderEnabled((prev) => !prev)
                }
                readingSpeed={readingSpeed}
                onChangeReadingSpeed={handleSetReadingSpeed}
                isReadingPaused={isReadingPaused}
                getCurrentNovelSessionSeconds={getCurrentNovelSessionSeconds}
                novelSavedCount={
                  bookmarks.filter((b) => b.novelId === selectedNovelId)
                    .length +
                  highlights.filter((h) => h.novelId === selectedNovelId).length
                }
                vocabCount={readerVocabEntries.length}
                bookChatsCount={bookChats.length}
                user={user}
                onBackToLibrary={returnToLandingPage}
                onBackToBookMenu={() => {
                  handleStopAudio();
                  setIsMenuOpen(true);
                }}
                onSelectChapter={(index) => {
                  handleStopAudio();
                  setCurrentChapterIndex(index);
                  setCurrentSceneIndex(0);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                }}
                onSelectScene={(index) => {
                  handleStopAudio();
                  setCurrentSceneIndex(index);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                }}
                onSelectDialogue={(idx) => {
                  handleStopAudio();
                  setCurrentDialogueIndex(idx);
                }}
                onJumpToChapterScene={handleQuickJumpTo}
                onOpenQuickJump={() => {
                  handleStopAudio();
                  setQuickJumpInitialQuery("");
                  setIsQuickJumpOpen(true);
                }}
                onSwitchToStackedView={() => {
                  unlockAudio();
                  setReaderViewMode("stacked");
                }}
                onOpenSessionLog={() => {
                  handleStopAudio();
                  setSessionLogInitialScope("current");
                  setIsSessionLogOpen(true);
                }}
                onOpenBookmarksModal={(tab = "highlights") => {
                  handleStopAudio();
                  setActiveBookmarkTab(tab);
                  setIsBookmarksOpen(true);
                }}
                onSaveBookmark={() => {
                  handleStopAudio();
                  handleSaveBookmark();
                }}
                onOpenVocabularyModal={() => {
                  handleStopAudio();
                  clearHoveredVocabTooltip();
                  setVocabInitialWordId(null);
                  setIsVocabularyOpen(true);
                }}
                onOpenChatModal={() => {
                  handleStopAudio();
                  setIsChatOpen(true);
                }}
                onOpenBackgroundSelector={
                  user?.email === "jwalter1@gmail.com"
                    ? () => {
                        handleStopAudio();
                        setIsBackgroundSelectorOpen(true);
                      }
                    : undefined
                }
                onOpenSettingsModal={() => {
                  handleStopAudio();
                  setIsSettingsOpen(true);
                }}
                onLogin={() => {
                  handleStopAudio();
                  handleLogin();
                }}
                onLogout={() => {
                  handleStopAudio();
                  handleLogout();
                }}
                onStopAudio={handleStopAudio}
                onOutsideDismiss={() => {
                  visualNavDismissedAtRef.current = Date.now();
                }}
              />
            )}
          </AnimatePresence>

          {/* Dialogue Box */}
          <AnimatePresence>
            {!isDialogueHidden && !isScenePaused && (
              <motion.div
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 30 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="relative flex-1 min-h-0 w-full px-3 pt-2 pb-1 sm:px-4 md:px-6 md:pt-4 md:pb-1.5 z-50 flex flex-col justify-end pointer-events-none"
              >
                <div className="max-w-6xl mx-auto w-full flex-1 min-h-0 relative flex flex-col justify-end">
                  <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col justify-end md:flex-row md:items-end gap-3 md:gap-0">
                    {/* Character Portrait — smooth width/opacity transition avoids violent card width snaps between narrator & speaker */}
                    <div
                      className={cn(
                        "hidden md:flex shrink-0 z-20 md:mb-0.5 items-end justify-center relative transition-[width,margin,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                        shouldShowSprite
                          ? "md:w-[175px] xl:w-[195px] md:mr-6 opacity-100 overflow-visible"
                          : "md:w-0 md:mr-0 opacity-0 overflow-hidden pointer-events-none",
                      )}
                    >
                      <div className="relative w-[175px] xl:w-[195px] aspect-[3/4] shrink-0">
                        <AnimatePresence mode="sync" initial={false}>
                          {shouldShowSprite && currentCharacter && (
                            <motion.div
                              key={currentCharacter.id}
                              initial={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, scale: 0.97, y: 4 }
                              }
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, scale: 0.98 }
                              }
                              transition={{
                                duration: prefersReducedMotion ? 0.14 : 0.26,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              tabIndex={0}
                              role="button"
                              aria-label={`View ${currentCharacter.name} dossier`}
                              aria-expanded={isCharLoreOpen}
                              className="absolute inset-0 pointer-events-auto flex justify-center group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c59a6d]"
                              onClick={toggleCharLore}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  toggleCharLore();
                                }
                              }}
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onTouchEnd={(e) => e.stopPropagation()}
                            >
                              <div
                                className={cn(
                                  "relative w-full aspect-[3/4] p-2 md:p-3 shadow-2xl border-4 md:border-8 md:-rotate-2 rotate-0 flex items-center justify-center overflow-hidden cursor-pointer transition-transform group-hover:scale-[1.02]",
                                  isDarkMode
                                    ? "bg-[#1a1714] border-[#3d342b]"
                                    : "bg-[#decaa9] border-[#96784e]",
                                )}
                              >
                                {isGenerating[currentCharacter.id] ? (
                                  <div
                                    className={cn(
                                      "flex flex-col items-center justify-center space-y-2 md:space-y-4",
                                      isDarkMode
                                        ? "text-[#ece6dd]"
                                        : "text-[#21150c]",
                                    )}
                                  >
                                    <Loader2 className="w-8 h-8 md:w-12 md:h-12 animate-spin opacity-40" />
                                    <p className="text-[10px] md:text-xs uppercase tracking-widest opacity-60 text-center">
                                      Sketching...
                                    </p>
                                  </div>
                                ) : (
                                  <>
                                    <CachedAsset
                                      src={resolveCharacterSprite(
                                        currentCharacter.id,
                                      )}
                                      alt={currentCharacter.name}
                                      className="w-full h-full object-cover grayscale-[0.1] sepia-[0.2]"
                                      refreshKey={assetVersion}
                                      store="sprites"
                                      onError={(e) => {
                                        (e.target as HTMLImageElement).src =
                                          `https://picsum.photos/seed/${currentCharacter.id}/600/800?grayscale`;
                                      }}
                                    />
                                    <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none" />
                                    <div className="absolute inset-x-2 bottom-2 z-10 flex justify-center pointer-events-none">
                                      <AnimatePresence mode="wait">
                                        <motion.div
                                          key={currentCharacterMood.id}
                                          initial={
                                            prefersReducedMotion
                                              ? { opacity: 0 }
                                              : {
                                                  opacity: 0,
                                                  scale: 0.92,
                                                  y: 3,
                                                }
                                          }
                                          animate={
                                            prefersReducedMotion
                                              ? { opacity: 1 }
                                              : {
                                                  opacity: 1,
                                                  scale: [0.92, 1.06, 1],
                                                  y: 0,
                                                }
                                          }
                                          exit={
                                            prefersReducedMotion
                                              ? { opacity: 0 }
                                              : {
                                                  opacity: 0,
                                                  scale: 0.96,
                                                  y: -2,
                                                }
                                          }
                                          transition={{
                                            duration: prefersReducedMotion
                                              ? 0.16
                                              : 0.36,
                                            ease: [0.16, 1, 0.3, 1],
                                            scale: {
                                              duration: 0.38,
                                              times: [0, 0.55, 1],
                                              ease: "easeOut",
                                            },
                                          }}
                                          title={currentCharacterMood.summary}
                                          aria-label={`Character mood: ${currentCharacterMood.label}`}
                                          className={cn(
                                            "relative px-2.5 py-0.5 bg-[#16120e]/90 backdrop-blur-md border shadow-md whitespace-nowrap transition-colors duration-200",
                                            currentCharacterMood.plaqueAccentClass,
                                          )}
                                        >
                                          {!prefersReducedMotion && (
                                            <motion.span
                                              aria-hidden="true"
                                              initial={{
                                                opacity: 0.65,
                                                scale: 0.96,
                                              }}
                                              animate={{
                                                opacity: 0,
                                                scale: 1.14,
                                              }}
                                              transition={{
                                                duration: 0.52,
                                                ease: "easeOut",
                                              }}
                                              className={cn(
                                                "absolute inset-0 border pointer-events-none",
                                                currentCharacterMood.plaqueAccentClass,
                                              )}
                                            />
                                          )}
                                          <span
                                            className={cn(
                                              "block text-[10px] md:text-[11px] font-sans font-semibold tracking-[0.12em] uppercase leading-tight whitespace-nowrap",
                                              currentCharacterMood.labelAccentClass,
                                            )}
                                          >
                                            {currentCharacterMood.label}
                                          </span>
                                        </motion.div>
                                      </AnimatePresence>
                                    </div>
                                  </>
                                )}
                                <div className="absolute inset-0 border border-black/10 pointer-events-none" />
                              </div>

                              {!isCharLoreOpen &&
                                !isGenerating[currentCharacter.id] &&
                                currentCharacter &&
                                currentCharacter.id !== "narrator" && (
                                  <div
                                    aria-hidden="true"
                                    className={cn(
                                      "absolute left-[calc(100%+1rem)] bottom-2 z-40 w-72 lg:w-80 hidden md:block pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-all duration-150",
                                      !prefersReducedMotion &&
                                        "translate-x-2.5 scale-[0.97] group-hover:translate-x-0 group-hover:scale-100 group-focus-visible:translate-x-0 group-focus-visible:scale-100",
                                    )}
                                  >
                                    <CharacterHoverCard
                                      character={currentCharacter}
                                      mood={currentCharacterMood}
                                      isDarkMode={isDarkMode}
                                      actionHint="Click for dossier"
                                    />
                                  </div>
                                )}

                              <AnimatePresence>
                                {isCharLoreOpen &&
                                  currentCharacter &&
                                  currentCharacter.id !== "narrator" && (
                                    <motion.div
                                      initial={{
                                        opacity: 0,
                                        x: 16,
                                        scale: 0.96,
                                      }}
                                      animate={{ opacity: 1, x: 0, scale: 1 }}
                                      exit={{ opacity: 0, x: 16, scale: 0.96 }}
                                      transition={{ duration: 0.18 }}
                                      className="absolute left-[calc(100%+1.5rem)] bottom-0 z-50 w-96 hidden lg:block pointer-events-auto cursor-default"
                                      onClick={(e) => e.stopPropagation()}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onPointerUp={(e) => e.stopPropagation()}
                                    >
                                      <Card
                                        className={cn(
                                          "p-5 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.35)] overflow-hidden relative border rounded-none",
                                          isDarkMode
                                            ? "bg-[#1a1714]/95 border-[#3d342b] text-[#ece6dd]"
                                            : "bg-[#dcc7a5]/95 border-[#96784e] text-[#21150c]",
                                        )}
                                      >
                                        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#96784e]/30">
                                          <div className="min-w-0">
                                            <h3 className="text-lg font-serif font-bold leading-snug truncate">
                                              {currentCharacter.name}
                                            </h3>
                                            <p className="text-[10px] uppercase tracking-widest font-sans text-[#8b7355] mt-0.5 truncate">
                                              {currentCharacter.gender ===
                                              "female"
                                                ? "Dramatis Personae · Female"
                                                : "Dramatis Personae · Male"}
                                              {` · ${currentCharacterMood.label}`}
                                            </p>
                                          </div>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() =>
                                              setIsCharLoreOpen(false)
                                            }
                                            aria-label="Close character dossier"
                                            className={cn(
                                              "h-7 w-7 rounded-none shrink-0",
                                              isDarkMode
                                                ? "text-[#c9beae] hover:bg-white/10 hover:text-white"
                                                : "text-[#6e5f4d] hover:bg-black/5 hover:text-black",
                                            )}
                                          >
                                            <X className="w-4 h-4" />
                                          </Button>
                                        </div>

                                        <div className="space-y-4 mt-3.5 max-h-[52vh] overflow-y-auto pr-1 custom-scrollbar">
                                          {currentCharacter.description && (
                                            <div>
                                              <h4 className="text-[10px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1">
                                                01. Introduction
                                              </h4>
                                              <p
                                                className={cn(
                                                  "text-sm leading-relaxed italic font-serif",
                                                  isDarkMode
                                                    ? "text-[#ece6dd]"
                                                    : "text-[#21150c]",
                                                )}
                                              >
                                                “{currentCharacter.description}”
                                              </p>
                                            </div>
                                          )}

                                          {currentCharacter.personality && (
                                            <div className="pt-3 border-t border-[#96784e]/20">
                                              <h4 className="text-[10px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1">
                                                02. Personality & Temperament
                                              </h4>
                                              <p
                                                className={cn(
                                                  "text-xs leading-relaxed font-serif",
                                                  isDarkMode
                                                    ? "text-[#d8cfc2]"
                                                    : "text-[#21150c]/90",
                                                )}
                                              >
                                                {currentCharacter.personality}
                                              </p>
                                            </div>
                                          )}

                                          {currentCharacter.relationships && (
                                            <div className="pt-3 border-t border-[#96784e]/20">
                                              <h4 className="text-[10px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1">
                                                03. Social Context
                                              </h4>
                                              <p
                                                className={cn(
                                                  "text-xs leading-relaxed font-serif",
                                                  isDarkMode
                                                    ? "text-[#d8cfc2]"
                                                    : "text-[#21150c]/90",
                                                )}
                                              >
                                                {currentCharacter.relationships}
                                              </p>
                                            </div>
                                          )}

                                          {currentCharacter.significance && (
                                            <div className="pt-3 border-t border-[#96784e]/20">
                                              <h4 className="text-[10px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1">
                                                04. Significance
                                              </h4>
                                              <p
                                                className={cn(
                                                  "text-xs leading-relaxed font-serif",
                                                  isDarkMode
                                                    ? "text-[#d8cfc2]"
                                                    : "text-[#21150c]/90",
                                                )}
                                              >
                                                {currentCharacter.significance}
                                              </p>
                                            </div>
                                          )}
                                        </div>

                                        <div className="mt-4 pt-3 border-t border-[#96784e]/30 flex justify-between items-center gap-2">
                                          <span className="text-[10px] uppercase tracking-widest font-sans text-[#8b7355] truncate">
                                            {novel?.metadata.author
                                              ? `${novel.metadata.author} Archives`
                                              : "Literary Archives"}
                                            {novel?.metadata.translatedBy
                                              ? ` · Tr. ${novel.metadata.translatedBy}`
                                              : ""}
                                            {novel?.metadata.year
                                              ? ` · ${novel.metadata.year}`
                                              : ""}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setIsCharLoreOpen(false);
                                              setDramatisPersonaeInitialCharId(
                                                currentCharacter.id,
                                              );
                                              setIsDramatisPersonaeOpen(true);
                                            }}
                                            className={cn(
                                              "text-[11px] font-sans font-semibold underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors",
                                              isDarkMode
                                                ? "text-[#d4c5b0] hover:text-white"
                                                : "text-[#5c4d3c] hover:text-black",
                                            )}
                                          >
                                            Full Cast
                                          </button>
                                        </div>
                                      </Card>
                                    </motion.div>
                                  )}
                              </AnimatePresence>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    <div className="relative flex-1 min-h-0 min-w-0 w-full md:h-full flex flex-col justify-end z-10">
                      <div
                        className="mb-1 flex items-center gap-1.5 sm:gap-2 w-full min-w-0 shrink-0 pointer-events-auto"
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {currentCharacter ? (
                          <>
                            <div
                              className="px-3 sm:px-5 py-1 text-xs sm:text-sm font-bold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-white border-l-4 bg-[#1a140f]/82 backdrop-blur-md cursor-pointer group transition-colors duration-250 truncate min-w-0 overflow-hidden"
                              style={{
                                borderLeftColor:
                                  currentCharacter.color || "#8b7355",
                              }}
                              onClick={toggleCharLore}
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onTouchEnd={(e) => e.stopPropagation()}
                            >
                              <AnimatePresence mode="wait" initial={false}>
                                <motion.span
                                  key={currentCharacter.id}
                                  initial={
                                    prefersReducedMotion
                                      ? { opacity: 0 }
                                      : { opacity: 0, y: 3 }
                                  }
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={
                                    prefersReducedMotion
                                      ? { opacity: 0 }
                                      : { opacity: 0, y: -3 }
                                  }
                                  transition={{
                                    duration: 0.14,
                                    ease: "easeOut",
                                  }}
                                  className="block truncate"
                                >
                                  {currentCharacter.name}
                                </motion.span>
                              </AnimatePresence>
                            </div>
                            <motion.div
                              initial={
                                hasMoodShifted
                                  ? prefersReducedMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, scale: 0.92 }
                                  : false
                              }
                              animate={
                                hasMoodShifted && !prefersReducedMotion
                                  ? { opacity: 1, scale: [0.92, 1.06, 1] }
                                  : { opacity: 1, scale: 1 }
                              }
                              transition={{
                                duration: prefersReducedMotion ? 0.16 : 0.34,
                                ease: [0.16, 1, 0.3, 1],
                                scale: {
                                  duration: 0.36,
                                  times: [0, 0.55, 1],
                                  ease: "easeOut",
                                },
                              }}
                              title={currentCharacterMood.summary}
                              aria-label={`Character mood: ${currentCharacterMood.label}`}
                              className={cn(
                                "md:hidden relative px-2 py-1 bg-[#16120e]/90 backdrop-blur-sm border text-[10px] font-sans font-semibold tracking-[0.1em] uppercase whitespace-nowrap shrink-0",
                                currentCharacterMood.plaqueAccentClass,
                                currentCharacterMood.labelAccentClass,
                              )}
                            >
                              {hasMoodShifted && !prefersReducedMotion && (
                                <motion.span
                                  aria-hidden="true"
                                  initial={{ opacity: 0.6, scale: 0.96 }}
                                  animate={{ opacity: 0, scale: 1.14 }}
                                  transition={{
                                    duration: 0.48,
                                    ease: "easeOut",
                                  }}
                                  className={cn(
                                    "absolute inset-0 border pointer-events-none",
                                    currentCharacterMood.plaqueAccentClass,
                                  )}
                                />
                              )}
                              {currentCharacterMood.label}
                            </motion.div>
                            {isAudioEnabled &&
                              user?.email === "jwalter1@gmail.com" && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onPointerUp={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    unlockAudio();
                                    void handlePlayAudio(true);
                                  }}
                                  disabled={isAudioLoading}
                                  title="Play/Regenerate Dialogue Audio"
                                >
                                  {isElevenLabsActive ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <RefreshCw className="w-4 h-4" />
                                  )}
                                </Button>
                              )}
                            <Button
                              variant="ghost"
                              size="icon"
                              data-play-pause-control="true"
                              className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none touch-manipulation"
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onClick={togglePauseAudio}
                              title={
                                isAudioEnabled
                                  ? isAudioPaused ||
                                    (!isAudioPlaying &&
                                      !isAutoAdvancePending &&
                                      !isAudioLoading &&
                                      !isAudioStarting)
                                    ? "Resume Audio (Space)"
                                    : "Pause Audio (Space)"
                                  : isVisualSilentPlaying
                                    ? "Pause Read-Along (Space)"
                                    : "Start Read-Along Highlighting (Space)"
                              }
                            >
                              {(
                                isAudioEnabled
                                  ? isAudioPaused ||
                                    (!isAudioPlaying &&
                                      !isAutoAdvancePending &&
                                      !isAudioLoading &&
                                      !isAudioStarting)
                                  : !isVisualSilentPlaying
                              ) ? (
                                <Play className="w-4 h-4" />
                              ) : (
                                <Pause className="w-4 h-4" />
                              )}
                            </Button>
                            {isAdmin && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onPointerUp={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsRegenerateModalOpen(true);
                                  }}
                                  title="Regenerate AI Portrait"
                                >
                                  <Sparkles className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onPointerUp={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsSpriteHistoryOpen(true);
                                  }}
                                  title="Portrait History"
                                >
                                  <History className="w-4 h-4" />
                                </Button>
                                {onAdminEditDialogue && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-amber-500/40 text-amber-200 hover:text-white hover:bg-[#2a2119] hover:border-amber-400/70 transition-colors rounded-none"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onPointerUp={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onAdminEditDialogue(
                                        currentChapterIndex,
                                        currentSceneIndex,
                                        currentDialogueIndex,
                                      );
                                    }}
                                    title="Edit Dialogue / Reassign Character (Admin)"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </Button>
                                )}
                              </>
                            )}
                            {isAudioEnabled && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerUp={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCharForVoice({
                                    id: currentCharacter.id,
                                    name: currentCharacter.name,
                                    gender: currentCharacter.gender,
                                    description: currentCharacter.description,
                                    personality: currentCharacter.personality,
                                  });
                                  setIsCharVoiceSelectorOpen(true);
                                }}
                                title="Update Voice ID"
                              >
                                <Mic className="w-4 h-4" />
                              </Button>
                            )}
                          </>
                        ) : (
                          <>
                            <div
                              className="px-3 sm:px-5 py-1 text-xs sm:text-sm font-bold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-white border-l-4 bg-[#1a140f]/82 backdrop-blur-md shrink-0"
                              style={{
                                borderLeftColor: "#8b7355",
                              }}
                              onClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              onPointerUp={(e) => e.stopPropagation()}
                              onTouchEnd={(e) => e.stopPropagation()}
                            >
                              Narrator
                            </div>
                            {isAdmin && onAdminEditDialogue && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-amber-500/40 text-amber-200 hover:text-white hover:bg-[#2a2119] hover:border-amber-400/70 transition-colors rounded-none"
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerUp={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAdminEditDialogue(
                                    currentChapterIndex,
                                    currentSceneIndex,
                                    currentDialogueIndex,
                                  );
                                }}
                                title="Edit Dialogue / Reassign Character (Admin)"
                              >
                                <Pencil className="w-4 h-4" />
                              </Button>
                            )}
                            {isAudioEnabled &&
                              user?.email === "jwalter1@gmail.com" && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onPointerUp={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    unlockAudio();
                                    void handlePlayAudio(true);
                                  }}
                                  disabled={isAudioLoading}
                                  title="Regenerate Narrator Audio"
                                >
                                  {isElevenLabsActive || isCacheActive ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <RefreshCw className="w-4 h-4" />
                                  )}
                                </Button>
                              )}
                            {isAudioEnabled ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                data-play-pause-control="true"
                                className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none touch-manipulation"
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerUp={(e) => e.stopPropagation()}
                                onClick={togglePauseAudio}
                                title={
                                  isAudioPaused ||
                                  (!isAudioPlaying &&
                                    !isAutoAdvancePending &&
                                    !isAudioLoading &&
                                    !isAudioStarting)
                                    ? "Resume Audio (Space)"
                                    : "Pause Audio (Space)"
                                }
                              >
                                {isAudioPaused ||
                                (!isAudioPlaying &&
                                  !isAutoAdvancePending &&
                                  !isAudioLoading &&
                                  !isAudioStarting) ? (
                                  <Play className="w-4 h-4" />
                                ) : (
                                  <Pause className="w-4 h-4" />
                                )}
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="icon"
                                data-play-pause-control="true"
                                className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none touch-manipulation"
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerUp={(e) => e.stopPropagation()}
                                onClick={togglePauseAudio}
                                title={
                                  isVisualSilentPlaying
                                    ? "Pause Read-Along (Space)"
                                    : "Start Read-Along Highlighting (Space)"
                                }
                              >
                                {isVisualSilentPlaying ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4" />
                                )}
                              </Button>
                            )}
                            {isAudioEnabled && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerUp={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCharForVoice({
                                    id: "narrator",
                                    name: "Narrator",
                                    gender: "male",
                                    description:
                                      "A clear, expressive literary narrator voice.",
                                  });
                                  setIsCharVoiceSelectorOpen(true);
                                }}
                                title="Update Narrator Voice ID"
                              >
                                <Mic className="w-4 h-4" />
                              </Button>
                            )}
                          </>
                        )}
                        {currentDialogue?.text && novel && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                            onPointerDown={(e) => e.stopPropagation()}
                            onPointerUp={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const speakerObj = currentDialogue.characterId
                                ? novel.characters?.[
                                    currentDialogue.characterId
                                  ]
                                : undefined;
                              handleOpenQuoteShare({
                                text: currentDialogue.text,
                                bookTitle: novel.metadata.title,
                                author: novel.metadata.author,
                                chapterTitle: currentChapter?.title,
                                characterName: speakerObj?.name,
                                coverImage: novel.metadata.coverImage,
                              });
                            }}
                            title="Share quote card"
                          >
                            <Share2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>

                      <Card
                        data-stage-text-area="true"
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        className={cn(
                          "pointer-events-auto cursor-pointer w-full shrink backdrop-blur-md px-4 py-3.5 sm:px-6 sm:py-4 md:px-8 md:py-5 flex flex-col group relative overflow-hidden transition-colors duration-300 no-touch-callout min-h-[96px] sm:min-h-[112px] md:min-h-[128px] max-h-[30dvh] sm:max-h-[32dvh] md:max-h-[34dvh] lg:max-h-[36dvh] border",
                          isDarkMode
                            ? "bg-[#141210]/74 border-[#4d4135]/70 text-[#f5efe6] shadow-[0_12px_36px_rgba(0,0,0,0.6)]"
                            : "bg-[#e6d5b8]/76 border-[#8b6f47]/70 text-[#1d120a] shadow-[0_12px_36px_rgba(24,14,4,0.28)]",
                          !shouldShowSprite &&
                            (isDarkMode
                              ? "italic text-[#e8dfd2] text-center"
                              : "italic text-[#2b1c10] text-center"),
                        )}
                      >
                        {/* Read-Along Progress Hairline */}
                        {isVisualReadAlongActive && (
                          <VisualImmersiveProgressBar
                            isDarkMode={isDarkMode}
                            progressSource={visualProgressSource}
                          />
                        )}

                        {/* Page-Turn Sheen Overlay */}
                        <PageTurnSheen
                          key={`sheen-${dialoguePageKey}`}
                          direction={pageDirection}
                          isDarkMode={isDarkMode}
                          reducedMotion={!!prefersReducedMotion}
                        />

                        <DialoguePageTurnContainer
                          pageKey={dialoguePageKey}
                          direction={pageDirection}
                          reducedMotion={!!prefersReducedMotion}
                        >
                          <div
                            ref={setDialogueScrollEl}
                            data-page-key={dialoguePageKey}
                            onScroll={() => {
                              clearHoveredVocabTooltip();
                              if (touchSelectionRangeRef.current) {
                                syncTouchSelectionUI(
                                  touchSelectionRangeRef.current,
                                );
                              }
                            }}
                            className="flex-1 min-h-0 overflow-y-auto pr-2 md:pr-4 relative z-10 w-full h-full custom-scrollbar touch-pan-y flex flex-col"
                          >
                            <p
                              ref={setDialogueTextEl}
                              data-page-key={dialoguePageKey}
                              data-touch-input={
                                isTouchInputMode ? "true" : "false"
                              }
                              onPointerMove={(e) => {
                                if (e.pointerType !== "mouse") return;
                                const vocabEl = (
                                  e.target as HTMLElement | null
                                )?.closest?.(
                                  "[data-vocab-id]",
                                ) as HTMLElement | null;
                                scheduleHoveredVocabTooltip(vocabEl);
                              }}
                              onPointerLeave={() => {
                                clearHoveredVocabTooltip();
                              }}
                              onPointerDown={() => {
                                clearHoveredVocabTooltip();
                              }}
                              onDoubleClick={(e) => {
                                clearHoveredVocabTooltip();
                                e.stopPropagation();
                                handleDialogueWordDoubleClick(
                                  e.currentTarget,
                                  currentDialogue?.text || "",
                                  e.clientX,
                                  e.clientY,
                                );
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              className={cn(
                                "reader-dialogue-text pb-1 transition-colors duration-300",
                                readerTypography === "sans"
                                  ? "font-reader-sans leading-[1.68]"
                                  : "font-reader-serif leading-relaxed",
                                isShakespeareWork && "whitespace-pre-line",
                                isDarkMode
                                  ? "text-[#f2ece1] selection:bg-[#8b7355]/40"
                                  : "text-[#21150c] selection:bg-[#d4c5b0]/30",
                                !shouldShowSprite
                                  ? readerTypography === "sans"
                                    ? "text-[18px] md:text-[22px] font-normal text-center my-auto"
                                    : "text-xl md:text-2xl font-light text-center my-auto"
                                  : readerTypography === "sans"
                                    ? "text-[18px] md:text-[21px] font-normal"
                                    : "text-xl md:text-2xl font-medium",
                                currentDialogue?.style === "italic" && "italic",
                              )}
                            >
                              {currentDialogue?.text ? (
                                activeTranslatedText ? (
                                  <span dir={languageMeta.dir} className="block">
                                    <VisualImmersiveDialogueText
                                      rawText={activeTranslatedText}
                                      alignedOriginalText={currentDialogue.text}
                                      isTranslatedText
                                      chapterIndex={currentChapterIndex}
                                      sceneIndex={currentSceneIndex}
                                      dialogueIndex={currentDialogueIndex}
                                      currentDialogueHighlights={
                                        currentDialogueHighlights
                                      }
                                      touchSelectionRange={null}
                                      recentlyAppliedHighlight={null}
                                      readerVocabLookup={readerVocabLookup}
                                      isDarkMode={isDarkMode}
                                      isImmersiveReaderEnabled={
                                        isImmersiveReaderEnabled
                                      }
                                      isVisualReadAlongActive={
                                        isVisualReadAlongActive
                                      }
                                      progressSource={visualProgressSource}
                                    />
                                  </span>
                                ) : (
                                  <VisualImmersiveDialogueText
                                    rawText={currentDialogue.text}
                                    chapterIndex={currentChapterIndex}
                                    sceneIndex={currentSceneIndex}
                                    dialogueIndex={currentDialogueIndex}
                                    currentDialogueHighlights={
                                      currentDialogueHighlights
                                    }
                                    touchSelectionRange={touchSelectionRange}
                                    recentlyAppliedHighlight={
                                      recentlyAppliedHighlight
                                    }
                                    readerVocabLookup={readerVocabLookup}
                                    isDarkMode={isDarkMode}
                                    isImmersiveReaderEnabled={
                                      isImmersiveReaderEnabled
                                    }
                                    isVisualReadAlongActive={
                                      isVisualReadAlongActive
                                    }
                                    progressSource={visualProgressSource}
                                  />
                                )
                              ) : null}
                            </p>
                            {currentDialogue?.text && activeTranslatedText && bilingualTranslation && (
                              <div
                                dir="ltr"
                                data-reader-selectable="true"
                                data-chapter-index={currentChapterIndex}
                                data-scene-index={currentSceneIndex}
                                data-dialogue-index={currentDialogueIndex}
                                className={cn(
                                  "mt-2 pt-2 border-t text-sm md:text-base leading-relaxed select-text cursor-text",
                                  readerTypography === "sans"
                                    ? "font-reader-sans"
                                    : "font-reader-serif",
                                  isDarkMode
                                    ? "border-[#383027] text-amber-200/85"
                                    : "border-[#c4a87e] text-[#4a2f12]",
                                )}
                              >
                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                  <span className="text-[10px] font-sans uppercase tracking-[0.16em] opacity-75">
                                    {t("inlineOriginal")}
                                  </span>
                                  {isVisualReadAlongActive && isImmersiveReaderEnabled && (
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
                                <VisualImmersiveDialogueText
                                  rawText={currentDialogue.text}
                                  chapterIndex={currentChapterIndex}
                                  sceneIndex={currentSceneIndex}
                                  dialogueIndex={currentDialogueIndex}
                                  currentDialogueHighlights={
                                    currentDialogueHighlights
                                  }
                                  touchSelectionRange={touchSelectionRange}
                                  recentlyAppliedHighlight={
                                    recentlyAppliedHighlight
                                  }
                                  readerVocabLookup={readerVocabLookup}
                                  isDarkMode={isDarkMode}
                                  isImmersiveReaderEnabled={
                                    isImmersiveReaderEnabled
                                  }
                                  isVisualReadAlongActive={
                                    isVisualReadAlongActive
                                  }
                                  progressSource={visualProgressSource}
                                />
                              </div>
                            )}
                          </div>
                        </DialoguePageTurnContainer>
                      </Card>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Controls — unified transport & reading milestone bar matching Stacked View */}
          <AnimatePresence>
            {!isDialogueHidden && !isScenePaused && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                transition={{ duration: 0.2 }}
                className="relative shrink-0 w-full z-[60]"
              >
                <ReaderBottomControls
                  chapters={chapters}
                  currentChapterIndex={currentChapterIndex}
                  currentSceneIndex={currentSceneIndex}
                  currentDialogueIndex={currentDialogueIndex}
                  totalSceneDialogues={currentScene?.dialogue?.length || 0}
                  hasNextPassage={
                    currentSceneIndex <
                      (currentChapter?.scenes?.length || 0) - 1 ||
                    currentChapterIndex < chapters.length - 1 ||
                    currentDialogueIndex <
                      (currentScene?.dialogue?.length || 0) - 1
                  }
                  hideChapterNumbering={Boolean(
                    novel?.metadata?.hideChapterNumbering,
                  )}
                  isDarkMode={isDarkMode}
                  isAudioEnabled={isAudioEnabled}
                  isAudioLoading={isAudioLoading}
                  isAudioPaused={isAudioPaused}
                  isActivelyReading={
                    isAudioEnabled
                      ? (isAudioPlaying ||
                          isAudioLoading ||
                          isAudioStarting ||
                          isAutoAdvancePending) &&
                        !isAudioPaused &&
                        !isManualPaused
                      : isVisualSilentPlaying
                  }
                  isAutoAdvance={isAutoAdvance}
                  readingSpeed={readingSpeed}
                  onPrevDialogue={prevDialogue}
                  onNextDialogue={() => nextDialogue()}
                  onPrimaryPlayPause={toggleAudioPlayback}
                  onToggleAudioEnabled={() => {
                    if (isAudioEnabled) handleStopAudio();
                    setIsAudioEnabled((prev) => !prev);
                  }}
                  onSetAutoAdvance={handleSetAutoAdvance}
                  onSetReadingSpeed={handleSetReadingSpeed}
                  onJumpToChapter={(chapterIdx) =>
                    handleQuickJumpTo(chapterIdx, 0)
                  }
                  onOpenProgressModal={() => setIsProgressOpen(true)}
                  stopPropagation
                  className="z-[60]"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {!isDialogueHidden && !isScenePaused && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute bottom-[6.75rem] md:bottom-[7.25rem] right-4 md:right-6 z-[40] pointer-events-none select-none"
            >
              <span className="text-[11px] sm:text-sm md:text-[24px] text-white/30 font-bold tracking-[0.2em] uppercase">
                novelnavigator.app
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Docked Right-Side Modern English Panel (Shakespeare Only) & Companion/Notes Panel */}
      {!isDialogueHidden &&
      !isScenePaused &&
      isShakespeareWork &&
      hasSideLoadedNotes &&
      !isShakespearePanelCollapsed &&
      !isSideNotesCollapsed ? (
        <div
          className={cn(
            "fixed inset-y-0 right-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0 w-[min(86vw,340px)] sm:relative sm:inset-auto sm:w-[300px] md:w-[340px] lg:w-[380px] xl:w-[410px] h-full max-h-full min-h-0 overflow-hidden flex flex-col shrink-0 border-l z-[80] pointer-events-auto",
            isDarkMode
              ? "border-[#2e261f] bg-[#141210]"
              : "border-[#ded5c6] bg-[#dcc7a5]",
          )}
        >
          <Suspense fallback={null}>
            <ShakespeareModernPanel
              embedded
              isDarkMode={isDarkMode}
              playTitle={novel?.metadata?.title || ""}
              chapterTitle={currentChapter?.title || ""}
              sceneTitle={currentScene?.title || ""}
              sceneId={currentScene?.id}
              dialogue={currentScene?.dialogue || []}
              currentDialogueIndex={currentDialogueIndex}
              characters={novel?.characters || {}}
              isCollapsed={isShakespearePanelCollapsed}
              onCollapsedChange={setIsShakespearePanelCollapsed}
              originalText={currentDialogue?.text}
              isImmersiveEnabled={isImmersiveReaderEnabled}
              isActivelyReading={isVisualReadAlongActive}
              progressSource={visualProgressSource}
              readerTypography={readerTypography}
              onToggleImmersiveReader={() =>
                setIsImmersiveReaderEnabled((prev) => !prev)
              }
              onSelectDialogueIndex={(idx) => {
                handleStopAudio();
                isReadingPausedRef.current = false;
                setIsManualPaused(false);
                setIsScenePaused(false);
                setCurrentDialogueIndex(idx);
              }}
            />
            <ReaderSideNotesPanel
              embedded
              isDarkMode={isDarkMode}
              highlights={sideLoadedHighlights}
              bookmarks={sideLoadedBookmarks}
              chats={sideLoadedChats}
              pendingQuery={activePendingCompanion}
              copiedHighlightId={copiedHighlightId}
              isCollapsed={isSideNotesCollapsed}
              onCollapsedChange={setIsSideNotesCollapsed}
              onRetryPendingCompanion={
                activePendingCompanion
                  ? () => handleAskCompanion(activePendingCompanion.text)
                  : undefined
              }
              onDismissPendingCompanion={() => setPendingCompanionQuery(null)}
              onEditHighlightNote={(highlight) => {
                setAnnotationDialogState({
                  mode: "highlight",
                  existingHighlight: highlight,
                  highlightText: highlight.text,
                  highlightAiInsight: highlight.aiInsight,
                  highlightSource: highlight.source,
                  chapterTitle:
                    highlight.chapterTitle || currentChapter?.title || "",
                  sceneTitle:
                    highlight.sceneTitle || currentScene?.title || "",
                  excerptText: highlight.text,
                });
              }}
              onDeleteHighlight={handleDeleteHighlight}
              onCopyHighlight={handleCopyHighlight}
              onShareHighlight={handleShareHighlightQuote}
              onAddHighlightToVocab={handleAddHighlightToVocab}
              onEditBookmarkNote={(bookmark) => {
                setAnnotationDialogState({
                  mode: "bookmark",
                  existingBookmark: bookmark,
                  chapterTitle:
                    bookmark.chapterTitle || currentChapter?.title || "",
                  sceneTitle: bookmark.sceneTitle || currentScene?.title || "",
                  excerptText: bookmark.previewText,
                });
              }}
              onOpenChat={(chatId) => {
                handleStopAudio();
                setRequestedChatId(chatId);
                setIsChatOpen(true);
              }}
              onDeleteChat={async (chat) => {
                await deleteBookChat(chat.id, chat.novelId, user?.uid);
                setBookChats((prev) => prev.filter((c) => c.id !== chat.id));
              }}
            />
          </Suspense>
        </div>
      ) : (
        <>
          {!isDialogueHidden && !isScenePaused && isShakespeareWork && (
            <Suspense fallback={null}>
              <ShakespeareModernPanel
                isDarkMode={isDarkMode}
                playTitle={novel?.metadata?.title || ""}
                chapterTitle={currentChapter?.title || ""}
                sceneTitle={currentScene?.title || ""}
                sceneId={currentScene?.id}
                dialogue={currentScene?.dialogue || []}
                currentDialogueIndex={currentDialogueIndex}
                characters={novel?.characters || {}}
                isCollapsed={isShakespearePanelCollapsed}
                onCollapsedChange={setIsShakespearePanelCollapsed}
                originalText={currentDialogue?.text}
                isImmersiveEnabled={isImmersiveReaderEnabled}
                isActivelyReading={isVisualReadAlongActive}
                progressSource={visualProgressSource}
                readerTypography={readerTypography}
                onToggleImmersiveReader={() =>
                  setIsImmersiveReaderEnabled((prev) => !prev)
                }
                collapsedOffsetTopClass="top-1/2 -translate-y-1/2"
                onSelectDialogueIndex={(idx) => {
                  handleStopAudio();
                  isReadingPausedRef.current = false;
                  setIsManualPaused(false);
                  setIsScenePaused(false);
                  setCurrentDialogueIndex(idx);
                }}
              />
            </Suspense>
          )}

          {!isDialogueHidden && !isScenePaused && hasSideLoadedNotes && (
            <Suspense fallback={null}>
              <ReaderSideNotesPanel
                isDarkMode={isDarkMode}
                highlights={sideLoadedHighlights}
                bookmarks={sideLoadedBookmarks}
                chats={sideLoadedChats}
                pendingQuery={activePendingCompanion}
                copiedHighlightId={copiedHighlightId}
                isCollapsed={isSideNotesCollapsed}
                onCollapsedChange={setIsSideNotesCollapsed}
                onRetryPendingCompanion={
                  activePendingCompanion
                    ? () => handleAskCompanion(activePendingCompanion.text)
                    : undefined
                }
                onDismissPendingCompanion={() => setPendingCompanionQuery(null)}
                onEditHighlightNote={(highlight) => {
                  setAnnotationDialogState({
                    mode: "highlight",
                    existingHighlight: highlight,
                    highlightText: highlight.text,
                    highlightAiInsight: highlight.aiInsight,
                    highlightSource: highlight.source,
                    chapterTitle:
                      highlight.chapterTitle || currentChapter?.title || "",
                    sceneTitle:
                      highlight.sceneTitle || currentScene?.title || "",
                    excerptText: highlight.text,
                  });
                }}
                onDeleteHighlight={handleDeleteHighlight}
                onCopyHighlight={handleCopyHighlight}
                onShareHighlight={handleShareHighlightQuote}
                onAddHighlightToVocab={handleAddHighlightToVocab}
                onEditBookmarkNote={(bookmark) => {
                  setAnnotationDialogState({
                    mode: "bookmark",
                    existingBookmark: bookmark,
                    chapterTitle:
                      bookmark.chapterTitle || currentChapter?.title || "",
                    sceneTitle:
                      bookmark.sceneTitle || currentScene?.title || "",
                    excerptText: bookmark.previewText,
                  });
                }}
                onOpenChat={(chatId) => {
                  handleStopAudio();
                  setRequestedChatId(chatId);
                  setIsChatOpen(true);
                }}
                onDeleteChat={async (chat) => {
                  await deleteBookChat(chat.id, chat.novelId, user?.uid);
                  setBookChats((prev) => prev.filter((c) => c.id !== chat.id));
                }}
              />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
