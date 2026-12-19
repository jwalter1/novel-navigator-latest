import React, { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { useUIStore } from "../stores/useUIStore";
import { useReaderStore } from "../stores/useReaderStore";
import { useAppDomain } from "../contexts/AppDomainContext";
import { soundscapeEngine } from "../services/soundscapeService";
import {
  deleteFromCache,
  deleteBookChat,
  type Bookmark,
  type Highlight,
  type BookChatSession,
} from "../services/cacheService";
import {
  unlockAudio,
  resumeAudio,
  primeNextAudio,
} from "../services/ttsService";
import { recordDialogueRead } from "../services/readingStatsService";
import { recordReadingHistoryDialogue } from "../services/readingHistoryService";
import type { BookVersion, Chapter, Character, Scene } from "../types";
import type { QuoteSharePayload } from "../lib/quoteImageGenerator";
import type { PendingCompanionQuery } from "./ReaderSideNotesPanel";
import type { VocabEntry, ReaderVocabLookup } from "../lib/vocabularyExtractor";

const StackedReaderView = lazyWithRetry(() =>
  import("./StackedReaderView").then((m) => ({ default: m.StackedReaderView })),
);
const ReaderSideNotesPanel = lazyWithRetry(() =>
  import("./ReaderSideNotesPanel").then((m) => ({
    default: m.ReaderSideNotesPanel,
  })),
);

export interface StackedReaderHostProps {
  readerRootRef: React.RefObject<HTMLDivElement | null>;
  activeBookVersion: BookVersion;
  chapters: Chapter[];
  currentChapter: Chapter;
  currentScene: Scene;
  currentAbsoluteDialogueIndex: number;
  totalBookDialogues: number;
  characters: Record<string, Character>;
  isShakespeareWork: boolean;
  cachedBackgroundUrl: string;
  mainImageRefreshKey: number;
  setMainImageRefreshKey: React.Dispatch<React.SetStateAction<number>>;
  assetVersion: number;
  isCurrentCharSpriteBusy: boolean;
  isReadingPausedRef: React.MutableRefObject<boolean>;
  isAutoAdvanceRef: React.MutableRefObject<boolean>;
  isManualPausedRef: React.MutableRefObject<boolean>;
  nextDialogueRef: React.MutableRefObject<
    (options?: { fromAutoAdvance?: boolean }) => void
  >;
  scrollAudioPrefetchTimerRef: React.MutableRefObject<number | null>;
  markReaderViewReady: () => void;
  handleStopAudio: () => void;
  handleQuickJumpTo: (cIdx: number, sIdx: number, dIdx?: number) => void;
  handlePlayAudio: (forceRegenerate?: boolean) => Promise<void>;
  nextDialogue: (options?: { fromAutoAdvance?: boolean }) => void;
  prevDialogue: () => void;
  handleSetAutoAdvance: (val: boolean) => void;
  handleSetManualPaused: (val: boolean) => void;
  toggleAudioPlayback: () => void;
  handleSetReadingSpeed: (speed: number) => void;
  cycleReadingSpeed: () => void;
  resolveBackground: (
    cIdx?: number,
    sIdx?: number,
    dIdx?: number,
  ) => string;
  resolveCharacterSprite: (charId: string) => string;
  handleSaveBookmark: (
    dialogueIdxOverride?: number,
    chapterIdxOverride?: number,
    sceneIdxOverride?: number,
  ) => void;
  handleSaveHighlight: (
    textToSave?: string,
    aiInsight?: string,
    source?: "reading" | "companion",
    color?: string,
    note?: string,
    tags?: string[],
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => Promise<Highlight | null | void>;
  handleOpenAnnotateHighlight: (
    textToSave?: string,
    aiInsight?: string,
    source?: "reading" | "companion",
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => void;
  recentlyAppliedHighlight: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    text: string;
    appliedAt: number;
  } | null;
  stackedActiveSelection: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    start: number;
    end: number;
  } | null;
  selectedText: string;
  clearAllTextSelection: () => void;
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
  readerVocabLookup: ReaderVocabLookup;
  readerVocabEntries: VocabEntry[];
  scheduleHoveredVocabTooltip: (el: HTMLElement | null) => void;
  clearHoveredVocabTooltip: () => void;
  handleAskCompanion: (
    overrideText?: string,
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => Promise<void> | void;
  getUpcomingDialogueCoordinates: (
    startC: number,
    startS: number,
    startD: number,
    count: number,
  ) => Array<{ c: number; s: number; d: number }>;
  preloadAudioAssetForBlock: (
    chapterIdx: number,
    sceneIdx: number,
    dialogueIdx: number,
    options?: { cacheOnly?: boolean },
  ) => Promise<{ predecodedBlobUrl?: string; playbackRate?: number } | null>;
  handleOpenQuoteShare: (payload: QuoteSharePayload) => void;
  hasSideLoadedNotes: boolean;
  sideLoadedHighlights: Highlight[];
  sideLoadedBookmarks: Bookmark[];
  sideLoadedChats: BookChatSession[];
  activePendingCompanion: PendingCompanionQuery | null;
  copiedHighlightId: string | null;
  setPendingCompanionQuery: React.Dispatch<
    React.SetStateAction<(PendingCompanionQuery & { pageKey: string }) | null>
  >;
  handleDeleteHighlight: (highlight: Highlight) => Promise<void>;
  handleCopyHighlight: (highlight: Highlight) => Promise<void>;
  handleShareHighlightQuote: (highlight: Highlight) => void;
  handleAddHighlightToVocab: (
    highlight: Highlight,
  ) => Promise<{ added?: boolean; alreadyExists?: boolean; error?: string }>;
  onAdminEditDialogue?: (
    chapterIndex: number,
    sceneIndex: number,
    dialogueIndex: number,
  ) => void;
}

export function StackedReaderHost({
  readerRootRef,
  activeBookVersion,
  chapters,
  currentChapter,
  currentScene,
  currentAbsoluteDialogueIndex,
  totalBookDialogues,
  characters,
  isShakespeareWork,
  cachedBackgroundUrl,
  mainImageRefreshKey,
  setMainImageRefreshKey,
  assetVersion,
  isCurrentCharSpriteBusy,
  isReadingPausedRef,
  isAutoAdvanceRef,
  isManualPausedRef,
  nextDialogueRef,
  scrollAudioPrefetchTimerRef,
  markReaderViewReady,
  handleStopAudio,
  handleQuickJumpTo,
  handlePlayAudio,
  nextDialogue,
  prevDialogue,
  handleSetAutoAdvance,
  handleSetManualPaused,
  toggleAudioPlayback,
  handleSetReadingSpeed,
  cycleReadingSpeed,
  resolveBackground,
  resolveCharacterSprite,
  handleSaveBookmark,
  handleSaveHighlight,
  handleOpenAnnotateHighlight,
  recentlyAppliedHighlight,
  stackedActiveSelection,
  selectedText,
  clearAllTextSelection,
  handleDialogueWordDoubleClick,
  readerVocabLookup,
  readerVocabEntries,
  scheduleHoveredVocabTooltip,
  clearHoveredVocabTooltip,
  handleAskCompanion,
  getUpcomingDialogueCoordinates,
  preloadAudioAssetForBlock,
  handleOpenQuoteShare,
  hasSideLoadedNotes,
  sideLoadedHighlights,
  sideLoadedBookmarks,
  sideLoadedChats,
  activePendingCompanion,
  copiedHighlightId,
  setPendingCompanionQuery,
  handleDeleteHighlight,
  handleCopyHighlight,
  handleShareHighlightQuote,
  handleAddHighlightToVocab,
  onAdminEditDialogue,
}: StackedReaderHostProps) {
  const {
    isDarkMode,
    setIsDarkMode,
    isFullscreen,
    setReaderViewMode,
    setIsMenuOpen,
    setQuickJumpInitialQuery,
    setIsQuickJumpOpen,
    setActiveBookmarkTab,
    setIsBookmarksOpen,
    setVocabInitialWordId,
    setIsVocabularyOpen,
    setIsChatOpen,
    setRequestedChatId,
    setIsProgressOpen,
    setDramatisPersonaeInitialCharId,
    setIsDramatisPersonaeOpen,
    setRelationshipMapInitialCharId,
    setIsRelationshipMapOpen,
    setSelectedCharForVoice,
    setIsCharVoiceSelectorOpen,
    setIsSettingsOpen,
    setIsBackgroundSelectorOpen,
    stageTexture,
    stageTextureIntensity,
    setSessionLogInitialScope,
    setIsSessionLogOpen,
    setReadingHistoryInitialScope,
    setIsReadingHistoryOpen,
    isSideNotesCollapsed,
    setIsSideNotesCollapsed,
    setAnnotationDialogState,
  } = useUIStore();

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
    jumpRequestNonce,
    setHistory,
    setIsManualPaused,
    setIsScenePaused,
    isAudioEnabled,
    setIsAudioEnabled,
    isAudioPlaying,
    isAudioPaused,
    setIsAudioPaused,
    isAudioLoading,
    isAudioStarting,
    isAutoAdvancePending,
    isAutoAdvance,
    setIsAutoAdvance,
    isManualPaused,
    readingSpeed,
    isImmersiveReaderEnabled,
    setIsImmersiveReaderEnabled,
    isVariableNarrationPacing,
    readerTypography,
    errorMessage,
  } = useReaderStore();

  const {
    user,
    bookmarks,
    highlights,
    bookChats,
    setBookChats,
    ambientSnapshot,
    cycleSoundscape,
    toggleFullscreen,
    returnToLandingPage,
    handleLogin,
    handleLogout,
    getCurrentNovelSessionSeconds,
    markReadingPageAdvanced,
    ensureActiveReadingSession,
  } = useAppDomain();

  if (!novel) return null;

  return (
    <div
      ref={readerRootRef}
      className="relative flex h-screen supports-[height:100dvh]:h-[100dvh] w-full max-w-full overflow-hidden overscroll-none"
    >
      <Suspense
        fallback={
          <div
            className={cn(
              "flex-1 flex items-center justify-center",
              isDarkMode
                ? "bg-[#0f0d0b] text-[#b8afa2]"
                : "light-paper-bg text-[#4a331f]",
            )}
          >
            <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
          </div>
        }
      >
        <StackedReaderView
          novel={novel}
          selectedNovelId={selectedNovelId}
          activeVersion={activeBookVersion}
          onViewReady={markReaderViewReady}
          chapters={chapters}
          currentChapter={currentChapter}
          currentChapterIndex={currentChapterIndex}
          currentScene={currentScene}
          currentSceneIndex={currentSceneIndex}
          currentDialogueIndex={currentDialogueIndex}
          jumpRequestNonce={jumpRequestNonce}
          currentAbsoluteDialogueIndex={currentAbsoluteDialogueIndex}
          totalBookDialogues={totalBookDialogues}
          characters={characters}
          isDarkMode={isDarkMode}
          onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onSwitchToVisualStage={() => setReaderViewMode("visual")}
          onBackToBookMenu={() => {
            handleStopAudio();
            setIsMenuOpen(true);
          }}
          onBackToLibrary={returnToLandingPage}
          onSelectChapter={(index) => {
            handleStopAudio();
            isReadingPausedRef.current = false;
            setIsManualPaused(false);
            setIsScenePaused(false);
            setCurrentChapterIndex(index);
            setCurrentSceneIndex(0);
            setCurrentDialogueIndex(0);
            setHistory([]);
          }}
          onSelectScene={(index) => {
            handleStopAudio();
            isReadingPausedRef.current = false;
            setIsManualPaused(false);
            setIsScenePaused(false);
            setCurrentSceneIndex(index);
            setCurrentDialogueIndex(0);
            setHistory([]);
          }}
          onJumpToChapterScene={handleQuickJumpTo}
          onOpenQuickJump={() => {
            handleStopAudio();
            setQuickJumpInitialQuery("");
            setIsQuickJumpOpen(true);
          }}
          onSelectDialogue={(idx, options) => {
            handleStopAudio();
            unlockAudio();
            // Selecting a passage automatically resumes reading and starts/resumes timers
            isReadingPausedRef.current = false;
            setIsManualPaused(false);
            setIsScenePaused(false);
            setIsAudioPaused(false);
            const targetChapIdx = options?.chapterIndex ?? currentChapterIndex;
            const targetScIdx = options?.sceneIndex ?? currentSceneIndex;
            const sceneChanged =
              targetChapIdx !== currentChapterIndex ||
              targetScIdx !== currentSceneIndex;
            if (options?.startReadingOneByOne) {
              setIsAutoAdvance(true);
            }
            if (targetChapIdx !== currentChapterIndex) {
              setCurrentChapterIndex(targetChapIdx);
            }
            if (targetScIdx !== currentSceneIndex) {
              setCurrentSceneIndex(targetScIdx);
            }
            if (sceneChanged) {
              setHistory([]);
            }
            if (idx !== currentDialogueIndex || sceneChanged) {
              setCurrentDialogueIndex(idx);
            } else {
              ensureActiveReadingSession();
              if (options?.forceReplay && isAudioEnabled) {
                markReaderViewReady();
                void handlePlayAudio();
              }
            }
          }}
          onNextDialogue={nextDialogue}
          onPrevDialogue={prevDialogue}
          isAudioEnabled={isAudioEnabled}
          onToggleAudioEnabled={() => {
            if (isAudioEnabled) handleStopAudio();
            setIsAudioEnabled((prev) => !prev);
          }}
          isAudioPlaying={isAudioPlaying}
          isAudioPaused={isAudioPaused}
          isAudioLoading={isAudioLoading}
          isAudioStarting={isAudioStarting}
          isAutoAdvancePending={isAutoAdvancePending}
          isAutoAdvance={isAutoAdvance}
          onSetAutoAdvance={handleSetAutoAdvance}
          isManualPaused={isManualPaused}
          onSetManualPaused={handleSetManualPaused}
          onTogglePlayPause={toggleAudioPlayback}
          onStartOneByOneFromCurrent={() => {
            unlockAudio();
            markReaderViewReady();
            isAutoAdvanceRef.current = true;
            setIsAutoAdvance(true);
            isManualPausedRef.current = false;
            setIsManualPaused(false);
            if (isAudioPaused) {
              const resumed = resumeAudio();
              setIsAudioPaused(false);
              if (!resumed) {
                nextDialogueRef.current({ fromAutoAdvance: true });
              }
            } else if (
              !isAudioPlaying &&
              !isAudioLoading &&
              !isAudioStarting &&
              !isAutoAdvancePending
            ) {
              void handlePlayAudio();
            }
          }}
          onRegenerateAudio={() => {
            unlockAudio();
            markReaderViewReady();
            void handlePlayAudio(true);
          }}
          readingSpeed={readingSpeed}
          onSetReadingSpeed={handleSetReadingSpeed}
          onCycleReadingSpeed={cycleReadingSpeed}
          ambientSoundscape={ambientSnapshot.type}
          ambientVolume={ambientSnapshot.volume}
          onCycleSoundscape={cycleSoundscape}
          cachedBackgroundUrl={cachedBackgroundUrl}
          resolveBackground={resolveBackground}
          mainImageRefreshKey={mainImageRefreshKey}
          onRefreshBackground={async (cIdx, sIdx, dIdx) => {
            const rawUrl = resolveBackground(
              cIdx ?? currentChapterIndex,
              sIdx ?? currentSceneIndex,
              dIdx ?? currentDialogueIndex,
            );
            if (rawUrl) {
              await deleteFromCache("backgrounds", rawUrl);
            }
            setMainImageRefreshKey(Date.now());
          }}
          resolveCharacterSprite={resolveCharacterSprite}
          isCurrentCharSpriteGenerating={isCurrentCharSpriteBusy}
          assetVersion={assetVersion}
          bookmarks={bookmarks}
          highlights={highlights}
          bookChatsCount={bookChats.length}
          onBookmarkDialogue={(idx, cIdx, sIdx) => {
            handleStopAudio();
            handleSaveBookmark(idx, cIdx, sIdx);
          }}
          onHighlightDialogue={(idx, text, cIdx, sIdx) => {
            void handleSaveHighlight(
              text,
              undefined,
              "reading",
              undefined,
              undefined,
              undefined,
              idx,
              cIdx,
              sIdx,
            );
          }}
          onAnnotateDialogue={(idx, text, cIdx, sIdx) => {
            handleStopAudio();
            handleOpenAnnotateHighlight(
              text,
              undefined,
              "reading",
              idx,
              cIdx,
              sIdx,
            );
          }}
          recentlyAppliedHighlight={recentlyAppliedHighlight}
          activeSelectionRange={stackedActiveSelection}
          hasActiveSelection={Boolean(selectedText.trim())}
          onClearSelection={clearAllTextSelection}
          onWordDoubleClick={({
            element,
            text,
            clientX,
            clientY,
            chapterIndex,
            sceneIndex,
            dialogueIndex,
          }) => {
            handleDialogueWordDoubleClick(element, text, clientX, clientY, {
              chapterIndex,
              sceneIndex,
              dialogueIndex,
            });
          }}
          vocabLookup={readerVocabLookup}
          onVocabWordHover={scheduleHoveredVocabTooltip}
          onAskCompanionDialogue={(idx, text, cIdx, sIdx) => {
            void handleAskCompanion(text, idx, cIdx, sIdx);
          }}
          onAdminEditDialogue={onAdminEditDialogue}
          vocabCount={readerVocabEntries.length}
          onOpenBookmarksModal={(tab = "highlights") => {
            handleStopAudio();
            setActiveBookmarkTab(tab);
            setIsBookmarksOpen(true);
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
          onOpenProgressModal={() => {
            handleStopAudio();
            setIsProgressOpen(true);
          }}
          onOpenDramatisPersonae={(charId = null) => {
            handleStopAudio();
            setDramatisPersonaeInitialCharId(charId);
            setIsDramatisPersonaeOpen(true);
          }}
          onOpenRelationshipMap={(charId = null) => {
            handleStopAudio();
            setRelationshipMapInitialCharId(charId);
            setIsRelationshipMapOpen(true);
          }}
          onOpenVoiceModal={(target) => {
            handleStopAudio();
            setSelectedCharForVoice(target);
            setIsCharVoiceSelectorOpen(true);
          }}
          onOpenSettingsModal={() => {
            handleStopAudio();
            setIsSettingsOpen(true);
          }}
          onOpenBackgroundSelector={
            user?.email === "jwalter1@gmail.com"
              ? () => {
                  handleStopAudio();
                  setIsBackgroundSelectorOpen(true);
                }
              : undefined
          }
          stageTexture={stageTexture}
          stageTextureIntensity={stageTextureIntensity}
          getCurrentNovelSessionSeconds={getCurrentNovelSessionSeconds}
          onOpenSessionLog={() => {
            handleStopAudio();
            setSessionLogInitialScope("current");
            setIsSessionLogOpen(true);
          }}
          onOpenReadingHistory={() => {
            handleStopAudio();
            setReadingHistoryInitialScope("current");
            setIsReadingHistoryOpen(true);
          }}
          user={user}
          onLogin={() => {
            handleStopAudio();
            handleLogin();
          }}
          onLogout={() => {
            handleStopAudio();
            handleLogout();
          }}
          errorMessage={errorMessage}
          isImmersiveReaderEnabled={isImmersiveReaderEnabled}
          onToggleImmersiveReader={() =>
            setIsImmersiveReaderEnabled((prev) => !prev)
          }
          isVariableNarrationPacing={isVariableNarrationPacing}
          readerTypography={readerTypography}
          isShakespeareWork={isShakespeareWork}
          onScrollPassageChange={(loc) => {
            if (!selectedNovelId || !novel) return;
            const currentVersion =
              novel.version || bookVersions[selectedNovelId] || "unabridged";
            const scrolledChapter = novel.chapters?.[loc.chapterIndex];
            const scrolledScene = scrolledChapter?.scenes?.[loc.sceneIndex];
            const scrolledDialogue =
              scrolledScene?.dialogue?.[loc.dialogueIndex];
            if (scrolledChapter && scrolledScene) {
              soundscapeEngine.setSceneContext({
                chapterIndex: loc.chapterIndex,
                chapterTitle: scrolledChapter.title,
                chapterMood: scrolledChapter.mood,
                sceneIndex: loc.sceneIndex,
                sceneTitle: scrolledScene.title,
                sceneBackground: scrolledScene.background,
                sceneBackgroundDescription: scrolledScene.backgroundDescription,
                scenePrecedence: scrolledScene.precedence,
                sceneMood: scrolledScene.mood,
                dialogueEmotion: scrolledDialogue?.emotion,
              });
            }
            const key = `${selectedNovelId}:${currentVersion}:${loc.chapterIndex}:${loc.sceneIndex}:${loc.dialogueIndex}`;
            markReadingPageAdvanced(key, scrolledDialogue?.text, {
              chapterTitle: scrolledChapter?.title,
              sceneTitle: scrolledScene?.title,
            });
            if (scrolledDialogue?.text) {
              recordDialogueRead({
                novelId: selectedNovelId,
                version: currentVersion,
                chapterIndex: loc.chapterIndex,
                sceneIndex: loc.sceneIndex,
                dialogueIndex: loc.dialogueIndex,
                text: scrolledDialogue.text,
                uid: user?.uid || undefined,
              });
              const speakerName = scrolledDialogue.characterId
                ? novel.characters?.[scrolledDialogue.characterId]?.name
                : undefined;
              recordReadingHistoryDialogue({
                novelId: selectedNovelId,
                novelTitle: novel.metadata.title,
                novelAuthor: novel.metadata.author,
                version: currentVersion,
                chapterIndex: loc.chapterIndex,
                sceneIndex: loc.sceneIndex,
                dialogueIndex: loc.dialogueIndex,
                chapterTitle: scrolledChapter?.title,
                sceneTitle: scrolledScene?.title,
                characterId: scrolledDialogue.characterId,
                speakerName,
                text: scrolledDialogue.text,
                uid: user?.uid || undefined,
              });
            }
            // Debounced scroll-focus audio prefetch: warm the scrolled-to passage + next 2 lines
            // so clicking ahead after scrolling starts playback without waiting on S3/TTS.
            if (isAudioEnabled) {
              if (scrollAudioPrefetchTimerRef.current !== null) {
                window.clearTimeout(scrollAudioPrefetchTimerRef.current);
              }
              scrollAudioPrefetchTimerRef.current = window.setTimeout(() => {
                scrollAudioPrefetchTimerRef.current = null;
                const focalTargets = [
                  {
                    c: loc.chapterIndex,
                    s: loc.sceneIndex,
                    d: loc.dialogueIndex,
                  },
                  ...getUpcomingDialogueCoordinates(
                    loc.chapterIndex,
                    loc.sceneIndex,
                    loc.dialogueIndex,
                    2,
                  ),
                ];
                void (async () => {
                  for (let idx = 0; idx < focalTargets.length; idx++) {
                    const coord = focalTargets[idx];
                    const res = await preloadAudioAssetForBlock(
                      coord.c,
                      coord.s,
                      coord.d,
                    );
                    if (
                      idx === 0 &&
                      res?.predecodedBlobUrl &&
                      !isAudioPlaying &&
                      !isAutoAdvancePending
                    ) {
                      primeNextAudio(res.predecodedBlobUrl, res.playbackRate);
                    }
                  }
                })();
              }, 220);
            }
          }}
          onReadingActivity={() => {
            ensureActiveReadingSession();
          }}
          onShareQuote={handleOpenQuoteShare}
          sideNotesSlot={
            hasSideLoadedNotes ? (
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
                  collapsedPositionClass="absolute right-0 top-0 z-30 border-b border-l"
                  onRetryPendingCompanion={
                    activePendingCompanion
                      ? () => handleAskCompanion(activePendingCompanion.text)
                      : undefined
                  }
                  onDismissPendingCompanion={() =>
                    setPendingCompanionQuery(null)
                  }
                  onEditHighlightNote={(highlight) => {
                    setAnnotationDialogState({
                      mode: "highlight",
                      existingHighlight: highlight,
                      highlightText: highlight.text,
                      highlightAiInsight: highlight.aiInsight,
                      highlightSource: highlight.source,
                      targetDialogueIndex: highlight.dialogueIndex,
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
                      targetDialogueIndex: bookmark.dialogueIndex,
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
                    setBookChats((prev) =>
                      prev.filter((c) => c.id !== chat.id),
                    );
                  }}
                />
              </Suspense>
            ) : null
          }
        />
      </Suspense>
    </div>
  );
}
