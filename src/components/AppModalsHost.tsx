import React, { Suspense, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Loader2,
  Highlighter,
  StickyNote,
  Share2,
  BookA,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { useUIStore } from "../stores/useUIStore";
import { useReaderStore } from "../stores/useReaderStore";
import { useAppDomain } from "../contexts/AppDomainContext";
import { useLanguage } from "../contexts/LanguageContext";
import { ModalCloseButton, ModalMaximizeButton } from "./ModalMaximizeButton";
import { CharacterHoverCard } from "./CharacterHoverCard";
import { VocabHoverCard, type VocabHoverWindowState } from "./VocabHoverCard";
import { VocabWordTooltip } from "./VocabWordTooltip";
import { VoiceSettingsModal, NavigationModal } from "./ReaderUtilityModals";
import { SettingsModal } from "./SettingsModal";
import {
  RegeneratePortraitModal,
  PortraitHistoryModal,
  CharacterLoreModal,
} from "./CharacterPortraitModals";
import { NewUserAlertBanner } from "./NewUserAlertBanner";
import { SessionGoalCompletionBanner } from "./SessionGoalTimer";
import { OfflineIndicator } from "./OfflineIndicator";
import {
  computeCharacterSelectionOverlayLayout,
  type SelectionAnchorRect,
  type SelectionHandleCoords,
  type TextOffsetRange,
} from "../lib/textSelection";
import {
  extractSingleVocabWord,
  type VocabEntry,
} from "../lib/vocabularyExtractor";
import { removeBookVocabWord } from "../services/vocabularyService";
import type { PinnedElevenLabsVoice } from "../services/pinnedVoicesService";
import {
  saveBookmark,
  type Bookmark,
  type Highlight,
  type BookChatSession,
} from "../services/cacheService";
import { resetProgress } from "../services/progressService";
import {
  deleteReadingSession,
  type ReadingSessionRecord,
} from "../services/readingSessionsService";
import { unlockAudio } from "../services/ttsService";
import { soundscapeEngine } from "../services/soundscapeService";
import { NOVELS_METADATA } from "../data/bookData";
import { DEFAULT_NARRATOR_VOICE } from "../data/voiceAssignments";
import type {
  BookVersion,
  Chapter,
  Character,
  DialogueLine,
  Novel,
  Scene,
} from "../types";
import type { QuoteSharePayload } from "../lib/quoteImageGenerator";
import type { ReadingChatContext } from "./ReaderChatModal";
import type {
  DiscoveredHighlightCandidate,
  MatchedHighlightLocation,
} from "../lib/highlightMatcher";
import type { StageTextureType } from "./StageTextureOverlay";

const ImageGenerator = lazyWithRetry(() =>
  import("./ImageGenerator").then((m) => ({ default: m.ImageGenerator })),
);
const ImportQueueModal = lazyWithRetry(() =>
  import("./ImportQueueModal").then((m) => ({ default: m.ImportQueueModal })),
);
const ProgressView = lazyWithRetry(() =>
  import("./ProgressView").then((m) => ({ default: m.ProgressView })),
);
const BackgroundSelector = lazyWithRetry(() =>
  import("./BackgroundSelector").then((m) => ({
    default: m.BackgroundSelector,
  })),
);
const AdminPanel = lazyWithRetry(() =>
  import("./AdminPanel").then((m) => ({ default: m.AdminPanel })),
);
const RelationshipMapModal = lazyWithRetry(() =>
  import("./RelationshipMapModal").then((m) => ({
    default: m.RelationshipMapModal,
  })),
);
const DramatisPersonaeModal = lazyWithRetry(() =>
  import("./DramatisPersonaeModal").then((m) => ({
    default: m.DramatisPersonaeModal,
  })),
);
const BookmarksHighlightsModal = lazyWithRetry(() =>
  import("./BookmarksHighlightsModal").then((m) => ({
    default: m.BookmarksHighlightsModal,
  })),
);
const AnnotationDialog = lazyWithRetry(() =>
  import("./AnnotationDialog").then((m) => ({ default: m.AnnotationDialog })),
);
const ReaderChatModal = lazyWithRetry(() =>
  import("./ReaderChatModal").then((m) => ({ default: m.ReaderChatModal })),
);
const AuthModal = lazyWithRetry(() =>
  import("./AuthModal").then((m) => ({ default: m.AuthModal })),
);
const CloudSyncStatusModal = lazyWithRetry(() =>
  import("./CloudSyncStatusDashboard").then((m) => ({
    default: m.CloudSyncStatusModal,
  })),
);
const PreviewAllVoicesModal = lazyWithRetry(() =>
  import("./PreviewAllVoicesModal").then((m) => ({
    default: m.PreviewAllVoicesModal,
  })),
);
const CharacterVoiceModal = lazyWithRetry(() =>
  import("./CharacterVoiceModal").then((m) => ({
    default: m.CharacterVoiceModal,
  })),
);
const QuickJumpModal = lazyWithRetry(() =>
  import("./QuickJumpModal").then((m) => ({ default: m.QuickJumpModal })),
);
const LibrarySearchModal = lazyWithRetry(() =>
  import("./LibrarySearchModal").then((m) => ({
    default: m.LibrarySearchModal,
  })),
);
const ChapterTreeModal = lazyWithRetry(() =>
  import("./ChapterTreeModal").then((m) => ({ default: m.ChapterTreeModal })),
);
const ReadingSessionSummaryModal = lazyWithRetry(() =>
  import("./ReadingSessionSummaryModal").then((m) => ({
    default: m.ReadingSessionSummaryModal,
  })),
);
const ReadingSessionLogModal = lazyWithRetry(() =>
  import("./ReadingSessionLogModal").then((m) => ({
    default: m.ReadingSessionLogModal,
  })),
);
const ReadingHistoryModal = lazyWithRetry(() =>
  import("./ReadingHistoryModal").then((m) => ({
    default: m.ReadingHistoryModal,
  })),
);
const VocabularyBuilderModal = lazyWithRetry(() =>
  import("./VocabularyBuilderModal").then((m) => ({
    default: m.VocabularyBuilderModal,
  })),
);
const QuoteShareModal = lazyWithRetry(() =>
  import("./QuoteShareModal").then((m) => ({ default: m.QuoteShareModal })),
);
const OfflineLibraryModal = lazyWithRetry(() =>
  import("./OfflineLibraryModal").then((m) => ({
    default: m.OfflineLibraryModal,
  })),
);

const EMPTY_TAGS: string[] = [];

function ModalLoadingFallback({ isDarkMode }: { isDarkMode: boolean }) {
  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/45 backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <div
        className={cn(
          "flex items-center gap-2.5 px-4 py-2.5 rounded-lg border shadow-xl text-xs font-sans",
          isDarkMode
            ? "bg-[#1a1714] border-[#3a3128] text-[#ece6dd]"
            : "bg-[#decaa9] border-[#a4875e] text-[#1b1109]",
        )}
      >
        <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

export type InlineModalKey =
  | "imageGenerator"
  | "voiceSettings"
  | "settings"
  | "regeneratePortrait"
  | "spriteHistory"
  | "charLore"
  | "nav"
  | "admin";

export interface AppModalsHostProps {
  activeBookVersion: BookVersion;
  chapters: Chapter[];
  currentChapter: Chapter | undefined;
  currentScene: Scene | undefined;
  currentDialogue: DialogueLine | undefined;
  currentCharacter: Character | null;
  characters: Record<string, Character>;
  shouldShowSprite: boolean;
  landingModalNovel: Novel | null;
  setLandingModalNovel: React.Dispatch<React.SetStateAction<Novel | null>>;
  setLandingModalSprites: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  resolveLandingCharacterSprite: (charId: string) => string;
  resolveCharacterSprite: (charId: string) => string;

  // Touch & text selection state / refs
  touchSelectionRange: TextOffsetRange | null;
  touchSelectionRangeRef: React.MutableRefObject<TextOffsetRange | null>;
  touchHandleCoords: SelectionHandleCoords | null;
  touchGestureRef: React.MutableRefObject<{
    phase:
      | "idle"
      | "pending"
      | "selecting"
      | "dragging-start"
      | "dragging-end";
    timerId: number | null;
    startX: number;
    startY: number;
    anchorStart: number;
    anchorEnd: number;
    fixedBound: number;
    justFinishedAt: number;
  }>;
  setIsSelectingInProgress: React.Dispatch<React.SetStateAction<boolean>>;
  selectionSweepRects: Array<{
    left: number;
    top: number;
    width: number;
    height: number;
    key: string;
  }>;
  selectedText: string;
  selectionAnchorRect: SelectionAnchorRect | null;
  selectionLocationRef: React.MutableRefObject<{
    chapterIndex?: number;
    sceneIndex?: number;
    dialogueIndex: number;
  } | null>;
  companionPosition: {
    x: number;
    y: number;
    placement: "above" | "below";
  };
  matchedSelectionCharacter: {
    character: Character;
    alternateCharacters: Character[];
  } | null;
  dismissedCharPopupKey: string | null;
  setDismissedCharPopupKey: React.Dispatch<React.SetStateAction<string | null>>;
  dismissedDefPopupKey: string | null;
  setDismissedDefPopupKey: React.Dispatch<React.SetStateAction<string | null>>;
  charOverrideId: string | null;
  setCharOverrideId: React.Dispatch<React.SetStateAction<string | null>>;
  clearAllTextSelection: () => void;

  // Vocab & hover state / refs
  vocabHoverState: VocabHoverWindowState | null;
  setVocabHoverState: React.Dispatch<
    React.SetStateAction<VocabHoverWindowState | null>
  >;
  vocabHoverReqIdRef: React.MutableRefObject<number>;
  vocabHoverRetryRef: React.MutableRefObject<(() => void) | null>;
  vocabHoverTargetRef: React.MutableRefObject<{
    novelId: string;
    version: BookVersion;
  } | null>;
  selectionDefState: (VocabHoverWindowState & { key: string }) | null;
  setSelectionDefState: React.Dispatch<
    React.SetStateAction<(VocabHoverWindowState & { key: string }) | null>
  >;
  selectionDefReqIdRef: React.MutableRefObject<number>;
  selectionDefRetryRef: React.MutableRefObject<(() => void) | null>;
  setVocabSummary: React.Dispatch<
    React.SetStateAction<{
      total: number;
      mastered: number;
      saved: number;
    } | null>
  >;
  setReaderVocabEntries: React.Dispatch<React.SetStateAction<VocabEntry[]>>;
  hoveredVocabTooltip: {
    entry: VocabEntry;
    anchorRect: SelectionAnchorRect;
  } | null;

  // Maximize map for inline modals
  maximizedInlineModals: Record<InlineModalKey, boolean>;
  toggleInlineModalMaximize: (key: InlineModalKey) => void;

  // Assets, sprites, overrides & chat context
  allS3Assets: { key: string; url: string }[];
  assetVersion: number;
  setAssetVersion: React.Dispatch<React.SetStateAction<number>>;
  assetFilter: BookVersion;
  setMainImageRefreshKey: React.Dispatch<React.SetStateAction<number>>;
  globalPageImageOverrides: Record<string, string>;
  setGlobalPageImageOverrides: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  globalSceneImageOverrides: Record<string, string>;
  setGlobalSceneImageOverrides: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  globalChapterImageOverrides: Record<string, string>;
  setGlobalChapterImageOverrides: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  globalBackgroundOverrides: Record<string, string>;
  setGlobalBackgroundOverrides: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  pageBackgroundHistory: Record<string, string[]>;
  setPageBackgroundHistory: React.Dispatch<
    React.SetStateAction<Record<string, string[]>>
  >;
  spriteHistory: Record<string, string[]>;
  generatedSprites: Record<string, string>;
  pinnedElevenLabsVoices: PinnedElevenLabsVoice[];
  bookmarkedChapterSceneKeys: Set<string>;
  allKnownTags: string[];
  copiedHighlightId: string | null;
  readingChatContext: ReadingChatContext | null;
  setProgressRefreshKey: React.Dispatch<React.SetStateAction<number>>;

  // Navigation & jump refs
  pendingJumpRef: React.MutableRefObject<{
    novelId: string;
    version?: BookVersion;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    chapterTitle?: string;
    sceneTitle?: string;
    matchText?: string;
    highlightId?: string;
  } | null>;
  pendingAutoStartRef: React.MutableRefObject<{
    novelId: string;
    version: BookVersion;
  } | null>;
  skipProgressRestoreNovelRef: React.MutableRefObject<string | null>;
  landingScrollYRef: React.MutableRefObject<number>;

  // Handlers
  handleStopAudio: () => void;
  handleSetReadingSpeed: (speed: number) => void;
  handleChangeStageTexture: (texture: StageTextureType) => void;
  handleChangeStageTextureIntensity: (val: number) => void;
  handleQuickJumpTo: (cIdx: number, sIdx: number, dIdx?: number) => void;
  handleToggleChapterBookmark: (
    chapterIndex: number,
    sceneIndex?: number,
  ) => Promise<void>;
  jumpToSavedLocation: (target: {
    novelId: string;
    version?: BookVersion;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    chapterTitle?: string;
    sceneTitle?: string;
    matchText?: string;
    highlightId?: string;
  }) => Promise<void>;
  handleLoadBookmark: (bookmark: Bookmark) => void;
  handleDeleteBookmark: (bookmark: Bookmark) => Promise<void>;
  handleUpdateBookmark: (
    bookmark: Bookmark,
    note?: string,
    tags?: string[],
  ) => Promise<void>;
  handleLoadHighlight: (highlight: Highlight) => void;
  handleDeleteHighlight: (highlight: Highlight) => Promise<void>;
  handleUpdateHighlight: (
    highlight: Highlight,
    note?: string,
    tags?: string[],
  ) => Promise<void>;
  handleImportHighlights: (
    novelId: string,
    items: Array<{
      candidate: DiscoveredHighlightCandidate;
      location?: MatchedHighlightLocation;
    }>,
  ) => Promise<{
    importedCount: number;
    skippedDuplicates: number;
    matchedCount: number;
  }>;
  handleResolveDiscoveredHighlightLocations: (
    novelId: string,
    candidates: DiscoveredHighlightCandidate[],
  ) => Promise<Record<string, MatchedHighlightLocation>>;
  handleCopyHighlight: (highlight: Highlight) => Promise<void>;
  handleAddHighlightToVocab: (
    highlight: Highlight,
  ) => Promise<{ added?: boolean; alreadyExists?: boolean; error?: string }>;
  handleOpenQuoteShare: (payload: QuoteSharePayload) => void;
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
  handleAddWordToVocabularyFromSelection: (
    preloadedEntryOverride?: VocabEntry,
  ) => Promise<void>;
  handleAskCompanion: (
    overrideText?: string,
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => Promise<void> | void;
  loadS3Backgrounds: () => Promise<void>;
  loadS3Sprites: () => Promise<void>;
  updateVoiceMapping: (charId: string, voiceId: string) => void;
  fetchElevenLabsVoices: () => Promise<void>;
  generateSprite: (
    charId: string,
    force?: boolean,
    additionalPrompt?: string,
  ) => Promise<void>;
  persistSpriteAssignment: (charId: string, url: string) => Promise<void>;
  handleDeleteBackground: (
    type: "category" | "scene" | "page" | "all" | "history",
    id: string,
    pageIndex?: number,
    targetUrl?: string,
  ) => Promise<void>;
  handleRefreshAssets: () => Promise<void>;
  handleOpenReadingSessionInReader: (
    session: ReadingSessionRecord,
  ) => Promise<void>;
  handleJumpToVocabPassage: (
    cIdx: number,
    sIdx: number,
    dIdx: number,
  ) => void;
  toggleCurrentlyReading: (novelId: string) => void;
  handleSelectCharacterFromSearch: (
    novelId: string,
    characterId: string,
  ) => void;
  handleSelectHighlightFromSearch: (highlight: Highlight) => void;
  handleSelectBookmarkFromSearch: (bookmark: Bookmark) => void;
  handleSelectChatFromSearch: (session: BookChatSession) => void;
}

export function AppModalsHost({
  activeBookVersion,
  chapters,
  currentChapter,
  currentScene,
  currentDialogue,
  currentCharacter,
  characters,
  shouldShowSprite,
  landingModalNovel,
  setLandingModalNovel,
  setLandingModalSprites,
  resolveLandingCharacterSprite,
  resolveCharacterSprite,
  touchSelectionRange,
  touchSelectionRangeRef,
  touchHandleCoords,
  touchGestureRef,
  setIsSelectingInProgress,
  selectionSweepRects,
  selectedText,
  selectionAnchorRect,
  selectionLocationRef,
  companionPosition,
  matchedSelectionCharacter,
  dismissedCharPopupKey,
  setDismissedCharPopupKey,
  dismissedDefPopupKey,
  setDismissedDefPopupKey,
  charOverrideId,
  setCharOverrideId,
  clearAllTextSelection,
  vocabHoverState,
  setVocabHoverState,
  vocabHoverReqIdRef,
  vocabHoverRetryRef,
  vocabHoverTargetRef,
  selectionDefState,
  setSelectionDefState,
  selectionDefReqIdRef,
  selectionDefRetryRef,
  setVocabSummary,
  setReaderVocabEntries,
  hoveredVocabTooltip,
  maximizedInlineModals,
  toggleInlineModalMaximize,
  allS3Assets,
  assetVersion,
  setAssetVersion,
  assetFilter,
  setMainImageRefreshKey,
  globalPageImageOverrides,
  setGlobalPageImageOverrides,
  globalSceneImageOverrides,
  setGlobalSceneImageOverrides,
  globalChapterImageOverrides,
  setGlobalChapterImageOverrides,
  globalBackgroundOverrides,
  setGlobalBackgroundOverrides,
  pageBackgroundHistory,
  setPageBackgroundHistory,
  spriteHistory,
  generatedSprites,
  pinnedElevenLabsVoices,
  bookmarkedChapterSceneKeys,
  allKnownTags,
  copiedHighlightId,
  readingChatContext,
  setProgressRefreshKey,
  pendingJumpRef,
  pendingAutoStartRef,
  skipProgressRestoreNovelRef,
  landingScrollYRef,
  handleStopAudio,
  handleSetReadingSpeed,
  handleChangeStageTexture,
  handleChangeStageTextureIntensity,
  handleQuickJumpTo,
  handleToggleChapterBookmark,
  jumpToSavedLocation,
  handleLoadBookmark,
  handleDeleteBookmark,
  handleUpdateBookmark,
  handleLoadHighlight,
  handleDeleteHighlight,
  handleUpdateHighlight,
  handleImportHighlights,
  handleResolveDiscoveredHighlightLocations,
  handleCopyHighlight,
  handleAddHighlightToVocab,
  handleOpenQuoteShare,
  handleSaveHighlight,
  handleOpenAnnotateHighlight,
  handleAddWordToVocabularyFromSelection,
  handleAskCompanion,
  loadS3Backgrounds,
  loadS3Sprites,
  updateVoiceMapping,
  fetchElevenLabsVoices,
  generateSprite,
  persistSpriteAssignment,
  handleDeleteBackground,
  handleRefreshAssets,
  handleOpenReadingSessionInReader,
  handleJumpToVocabPassage,
  toggleCurrentlyReading,
  handleSelectCharacterFromSearch,
  handleSelectHighlightFromSearch,
  handleSelectBookmarkFromSearch,
  handleSelectChatFromSearch,
}: AppModalsHostProps) {
  const { language } = useLanguage();
  const {
    isDarkMode,
    setIsDarkMode,
    isMenuOpen,
    setIsMenuOpen,
    isDialogueHidden,
    readerViewMode,
    setReaderViewMode,
    stageTexture,
    stageTextureIntensity,
    isQuickJumpOpen,
    setIsQuickJumpOpen,
    quickJumpInitialQuery,
    isChapterMenuOpen,
    setIsChapterMenuOpen,
    isProgressOpen,
    setIsProgressOpen,
    isBookmarksOpen,
    setIsBookmarksOpen,
    bookmarksAnchorEl,
    setBookmarksAnchorEl,
    activeBookmarkTab,
    setActiveBookmarkTab,
    bookmarksInitialNovelId,
    setBookmarksInitialNovelId,
    initialEditingBookmarkItem,
    setInitialEditingBookmarkItem,
    quoteSharePayload,
    setQuoteSharePayload,
    annotationDialogState,
    setAnnotationDialogState,
    isImageGeneratorOpen,
    setIsImageGeneratorOpen,
    isCharVoiceSelectorOpen,
    setIsCharVoiceSelectorOpen,
    selectedCharForVoice,
    setSelectedCharForVoice,
    isVoiceSettingsOpen,
    setIsVoiceSettingsOpen,
    isPreviewAllVoicesOpen,
    setIsPreviewAllVoicesOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    isOfflineLibraryModalOpen,
    setIsOfflineLibraryModalOpen,
    isRegenerateModalOpen,
    setIsRegenerateModalOpen,
    spritePromptAddition,
    setSpritePromptAddition,
    isSpriteHistoryOpen,
    setIsSpriteHistoryOpen,
    isCharLoreOpen,
    setIsCharLoreOpen,
    isNavOpen,
    setIsNavOpen,
    isAdminOpen,
    setIsAdminOpen,
    adminActiveTab,
    setAdminActiveTab,
    adminNovelId,
    setAdminNovelId,
    isBackgroundSelectorOpen,
    setIsBackgroundSelectorOpen,
    isDramatisPersonaeOpen,
    setIsDramatisPersonaeOpen,
    dramatisPersonaeInitialCharId,
    setDramatisPersonaeInitialCharId,
    isRelationshipMapOpen,
    setIsRelationshipMapOpen,
    relationshipMapInitialCharId,
    setRelationshipMapInitialCharId,
    isChatOpen,
    setIsChatOpen,
    requestedChatId,
    setRequestedChatId,
    completedSessionSummary,
    setCompletedSessionSummary,
    isSessionLogOpen,
    setIsSessionLogOpen,
    sessionLogInitialScope,
    setSessionLogInitialScope,
    isReadingHistoryOpen,
    setIsReadingHistoryOpen,
    readingHistoryAnchorEl,
    setReadingHistoryAnchorEl,
    readingHistoryInitialScope,
    setReadingHistoryInitialScope,
    readingHistoryTargetUid,
    setReadingHistoryTargetUid,
    isVocabularyOpen,
    setIsVocabularyOpen,
    vocabInitialWordId,
    setVocabInitialWordId,
    isImportQueueOpen,
    setIsImportQueueOpen,
    isLibrarySearchOpen,
    setIsLibrarySearchOpen,
    librarySearchInitialQuery,
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalAnchorEl,
    setAuthModalAnchorEl,
    authModalInitialView,
    isCloudSyncModalOpen,
    setIsCloudSyncModalOpen,
  } = useUIStore();

  const {
    novel,
    setNovel,
    selectedNovelId,
    setSelectedNovelId,
    bookVersions,
    setBookVersions,
    currentChapterIndex,
    setCurrentChapterIndex,
    currentSceneIndex,
    setCurrentSceneIndex,
    currentDialogueIndex,
    setCurrentDialogueIndex,
    setHistory,
    currentlyReadingNovelIds,
    isAudioEnabled,
    setIsAudioEnabled,
    isImmersiveReaderEnabled,
    setIsImmersiveReaderEnabled,
    isAutoAdvance,
    setIsAutoAdvance,
    isVariableNarrationPacing,
    setIsVariableNarrationPacing,
    autoAdvanceDelay,
    setAutoAdvanceDelay,
    readingSpeed,
    readerTypography,
    setReaderTypography,
    errorMessage,
    setErrorMessage,
    voiceOverrides,
    setVoiceOverrides,
    voiceIdOverrides,
    setVoiceIdOverrides,
    elevenLabsVoices,
    isFetchingVoices,
  } = useReaderStore();

  const {
    user,
    isAdmin,
    registeredUsers,
    newDetectedUsers,
    allMetadata,
    visibleLibraryMetadata,
    archivedNovelIds,
    handleBookArchiveChanged,
    handleRefreshLibrary,
    handleCoverUpdated,
    handleMetadataUpdated,
    bookmarks,
    setBookmarks,
    highlights,
    bookChats,
    setBookChats,
    ambientSnapshot,
    handleLogin,
    handleManageAccount,
    handleRefreshProgress,
    handleSyncAllCloudData,
    refreshRegisteredUsers,
    handleDismissNewUserAlert,
    handleViewNewUserHistory,
  } = useAppDomain();

  const adminBackdropPointerDownRef = useRef(false);
  const modalNovel = landingModalNovel || novel;
  const modalNovelId =
    landingModalNovel?.metadata?.id || selectedNovelId || null;

  return (
    <>
      {/* Custom Touch Selection Drag Handles (replaces native iPhone handles/menu) */}
      {touchSelectionRange && touchHandleCoords && !annotationDialogState && (
        <>
          <div
            data-selection-ui="true"
            className="fixed z-[99] touch-none no-touch-callout pointer-events-auto"
            style={{
              left: `${touchHandleCoords.start.x}px`,
              top: `${touchHandleCoords.start.y}px`,
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
              if (touchSelectionRangeRef.current) {
                touchGestureRef.current.phase = "dragging-start";
                touchGestureRef.current.fixedBound =
                  touchSelectionRangeRef.current.end;
                setIsSelectingInProgress(true);
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="relative -translate-x-1/2 flex flex-col items-center cursor-ew-resize"
              style={{ width: 44 }}
            >
              <div className="w-4 h-4 -mt-3 rounded-full bg-sky-400 border-2 border-white shadow-md" />
              <div
                className="w-[2.5px] bg-sky-400"
                style={{
                  height: `${Math.max(18, touchHandleCoords.start.height)}px`,
                }}
              />
            </div>
          </div>
          <div
            data-selection-ui="true"
            className="fixed z-[99] touch-none no-touch-callout pointer-events-auto"
            style={{
              left: `${touchHandleCoords.end.x}px`,
              top: `${touchHandleCoords.end.y}px`,
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
              if (touchSelectionRangeRef.current) {
                touchGestureRef.current.phase = "dragging-end";
                touchGestureRef.current.fixedBound =
                  touchSelectionRangeRef.current.start;
                setIsSelectingInProgress(true);
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="relative -translate-x-1/2 flex flex-col items-center cursor-ew-resize"
              style={{ width: 44 }}
            >
              <div
                className="w-[2.5px] bg-sky-400"
                style={{
                  height: `${Math.max(18, touchHandleCoords.end.height)}px`,
                }}
              />
              <div className="w-4 h-4 rounded-full bg-sky-400 border-2 border-white shadow-md" />
            </div>
          </div>
        </>
      )}

      {/* Ephemeral Selection Confirmation Sweep Overlays */}
      {selectionSweepRects.length > 0 && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[95] pointer-events-none"
        >
          {selectionSweepRects.map((rect) => (
            <span
              key={rect.key}
              className={cn(
                "fixed rounded-[2px] pointer-events-none",
                isDarkMode
                  ? "reader-selection-sweep-dark"
                  : "reader-selection-sweep",
              )}
              style={{
                left: `${rect.left}px`,
                top: `${rect.top}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* Floating Vertically Stacked Text Selection Context Menu & Single-Word Character/Definition Popup */}
      {!isMenuOpen &&
        !isDialogueHidden &&
        selectedText &&
        !annotationDialogState &&
        (() => {
          const selectedVocabWord = extractSingleVocabWord(selectedText);
          const activeCharKey = matchedSelectionCharacter
            ? `${matchedSelectionCharacter.character.id}:${selectedText.trim().toLowerCase()}`
            : null;
          const isCharacterPopupVisible = Boolean(
            matchedSelectionCharacter &&
              selectionAnchorRect &&
              activeCharKey !== dismissedCharPopupKey,
          );

          const selCIdx =
            selectionLocationRef.current?.chapterIndex ?? currentChapterIndex;
          const selSIdx =
            selectionLocationRef.current?.sceneIndex ?? currentSceneIndex;
          const selDIdx =
            selectionLocationRef.current?.dialogueIndex ?? currentDialogueIndex;
          const activeDefKey =
            selectedVocabWord && novel
              ? `${novel.metadata.id}:${activeBookVersion}:${selectedVocabWord}:${selCIdx}:${selSIdx}:${selDIdx}`
              : null;
          const isDefinitionPopupVisible = Boolean(
            !matchedSelectionCharacter &&
              !vocabHoverState &&
              selectedVocabWord &&
              selectionAnchorRect &&
              activeDefKey &&
              activeDefKey !== dismissedDefPopupKey &&
              selectionDefState &&
              selectionDefState.key === activeDefKey,
          );

          const resolvedMatchedCharacters = matchedSelectionCharacter
            ? [
                matchedSelectionCharacter.character,
                ...matchedSelectionCharacter.alternateCharacters,
              ]
            : [];
          const displayedCharacter =
            (charOverrideId &&
              resolvedMatchedCharacters.find((c) => c.id === charOverrideId)) ||
            matchedSelectionCharacter?.character ||
            null;
          const alternateSelectionChars = displayedCharacter
            ? resolvedMatchedCharacters.filter(
                (c) => c.id !== displayedCharacter.id,
              )
            : [];

          const overlayLayout =
            (isCharacterPopupVisible || isDefinitionPopupVisible) &&
            selectionAnchorRect
              ? computeCharacterSelectionOverlayLayout(selectionAnchorRect)
              : null;

          const menuStyle: React.CSSProperties = overlayLayout
            ? {
                left: `${overlayLayout.menuStyle.left}px`,
                ...(overlayLayout.menuStyle.top !== undefined
                  ? { top: `${overlayLayout.menuStyle.top}px` }
                  : {}),
                ...(overlayLayout.menuStyle.bottom !== undefined
                  ? { bottom: `${overlayLayout.menuStyle.bottom}px` }
                  : {}),
                transform: `translate(${overlayLayout.menuStyle.transformX}, ${overlayLayout.menuStyle.transformY})`,
              }
            : {
                left: `${companionPosition.x}px`,
                top: `${companionPosition.y}px`,
                transform:
                  companionPosition.placement === "above"
                    ? "translate(-50%, -100%)"
                    : "translate(-50%, 0)",
              };

          const stopSelectionPropagation = {
            onContextMenu: (e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
            },
            onMouseDown: (e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
            },
            onTouchStart: (e: React.TouchEvent) => {
              e.stopPropagation();
            },
            onTouchEnd: (e: React.TouchEvent) => {
              e.stopPropagation();
            },
            onPointerDown: (e: React.PointerEvent) => {
              e.stopPropagation();
            },
            onPointerUp: (e: React.PointerEvent) => {
              e.stopPropagation();
            },
          };

          const overlayCardStyle: React.CSSProperties | undefined =
            overlayLayout
              ? {
                  left: `${overlayLayout.cardStyle.left}px`,
                  width: `${overlayLayout.cardStyle.width}px`,
                  maxHeight: overlayLayout.cardStyle.maxHeight,
                  ...(overlayLayout.cardStyle.top !== undefined
                    ? {
                        top:
                          overlayLayout.mode === "mobile-stack"
                            ? `${overlayLayout.cardStyle.top + 176}px`
                            : `${overlayLayout.cardStyle.top}px`,
                      }
                    : {}),
                  ...(overlayLayout.cardStyle.bottom !== undefined
                    ? {
                        bottom:
                          overlayLayout.mode === "mobile-stack"
                            ? `${overlayLayout.cardStyle.bottom + 176}px`
                            : `${overlayLayout.cardStyle.bottom}px`,
                      }
                    : {}),
                }
              : undefined;

          return (
            <>
              <div
                data-selection-ui="true"
                role="menu"
                aria-label="Selection actions"
                className="fixed z-[100] pointer-events-auto flex flex-col items-stretch gap-0.5 p-1.5 w-[178px] sm:w-[188px] bg-[#2c241a]/95 backdrop-blur-md border border-[#96784e]/40 rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150 no-touch-callout max-w-[calc(100vw-24px)]"
                style={menuStyle}
                {...stopSelectionPropagation}
              >
                <Button
                  size="sm"
                  variant="ghost"
                  className="group w-full justify-start rounded-lg gap-2.5 px-2.5 py-2 text-xs md:text-sm font-medium text-[#fdfbf7] hover:bg-[#d4c5b0] hover:text-[#2d1f13] dark:hover:bg-[#d4c5b0] dark:hover:text-[#2d1f13] transition-colors cursor-pointer h-auto whitespace-nowrap"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleSaveHighlight(selectedText, undefined, "reading");
                  }}
                  title="Highlight selected passage"
                >
                  <Highlighter className="w-3.5 h-3.5 md:w-4 md:h-4 text-amber-300 group-hover:text-amber-800 transition-colors shrink-0" />
                  <span>Highlight</span>
                </Button>
                <div className="h-[1px] w-full bg-[#d4c5b0]/20 my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  className="group w-full justify-start rounded-lg gap-2.5 px-2.5 py-2 text-xs md:text-sm font-medium text-[#fdfbf7] hover:bg-[#d4c5b0] hover:text-[#2d1f13] dark:hover:bg-[#d4c5b0] dark:hover:text-[#2d1f13] transition-colors cursor-pointer h-auto whitespace-nowrap"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleOpenAnnotateHighlight(
                      selectedText,
                      undefined,
                      "reading",
                    );
                  }}
                  title="Highlight passage with custom note and tags"
                >
                  <StickyNote className="w-3.5 h-3.5 md:w-4 md:h-4 text-amber-300 group-hover:text-amber-800 transition-colors shrink-0" />
                  <span>Annotate</span>
                </Button>
                <div className="h-[1px] w-full bg-[#d4c5b0]/20 my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  className="group w-full justify-start rounded-lg gap-2.5 px-2.5 py-2 text-xs md:text-sm font-medium text-[#fdfbf7] hover:bg-[#d4c5b0] hover:text-[#2d1f13] dark:hover:bg-[#d4c5b0] dark:hover:text-[#2d1f13] transition-colors cursor-pointer h-auto whitespace-nowrap"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!novel || !selectedText.trim()) return;
                    const cIdx =
                      selectionLocationRef.current?.chapterIndex ??
                      currentChapterIndex;
                    const sIdx =
                      selectionLocationRef.current?.sceneIndex ??
                      currentSceneIndex;
                    const dIdx =
                      selectionLocationRef.current?.dialogueIndex ??
                      currentDialogueIndex;
                    const targetChap = chapters[cIdx] || currentChapter;
                    const targetLine =
                      targetChap?.scenes?.[sIdx]?.dialogue?.[dIdx];
                    const speakerObj = targetLine?.characterId
                      ? novel.characters?.[targetLine.characterId]
                      : undefined;
                    const textToShare = selectedText.trim();
                    clearAllTextSelection();
                    handleOpenQuoteShare({
                      text: textToShare,
                      bookTitle: novel.metadata.title,
                      author: novel.metadata.author,
                      chapterTitle: targetChap?.title,
                      characterName: speakerObj?.name,
                      coverImage: novel.metadata.coverImage,
                    });
                  }}
                  title="Share quote card"
                >
                  <Share2 className="w-3.5 h-3.5 md:w-4 md:h-4 text-amber-300 group-hover:text-amber-800 transition-colors shrink-0" />
                  <span>Share Quote</span>
                </Button>
                <div className="h-[1px] w-full bg-[#d4c5b0]/20 my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!selectedVocabWord}
                  className={cn(
                    "group w-full justify-start rounded-lg gap-2.5 px-2.5 py-2 text-xs md:text-sm font-medium transition-colors h-auto whitespace-nowrap",
                    selectedVocabWord
                      ? "text-[#fdfbf7] hover:bg-[#d4c5b0] hover:text-[#2d1f13] dark:hover:bg-[#d4c5b0] dark:hover:text-[#2d1f13] cursor-pointer"
                      : "text-[#fdfbf7]/45 cursor-not-allowed",
                  )}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selectedVocabWord) return;
                    void handleAddWordToVocabularyFromSelection();
                  }}
                  title={
                    selectedVocabWord
                      ? "Add selected word to Vocabulary Builder"
                      : "Select a single word to add to Vocabulary Builder"
                  }
                >
                  <BookA
                    className={cn(
                      "w-3.5 h-3.5 md:w-4 md:h-4 transition-colors shrink-0",
                      selectedVocabWord
                        ? "text-amber-300 group-hover:text-amber-800"
                        : "text-amber-300/45",
                    )}
                  />
                  <span>Add to Vocab</span>
                </Button>
                <div className="h-[1px] w-full bg-[#d4c5b0]/20 my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  className="group w-full justify-start rounded-lg gap-2.5 px-2.5 py-2 text-xs md:text-sm font-medium text-[#fdfbf7] hover:bg-[#d4c5b0] hover:text-[#2d1f13] dark:hover:bg-[#d4c5b0] dark:hover:text-[#2d1f13] transition-colors cursor-pointer h-auto whitespace-nowrap"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleAskCompanion();
                  }}
                  title="Ask AI Literary Companion"
                >
                  <Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4 text-purple-300 group-hover:text-purple-800 animate-pulse transition-colors shrink-0" />
                  <span>Ask Companion</span>
                </Button>
              </div>

              {isCharacterPopupVisible &&
                displayedCharacter &&
                overlayCardStyle && (
                  <div
                    data-selection-ui="true"
                    className="fixed z-[101] pointer-events-auto animate-in fade-in zoom-in-95 duration-150 no-touch-callout"
                    style={{
                      left: overlayCardStyle.left,
                      width: overlayCardStyle.width,
                      ...(overlayCardStyle.top !== undefined
                        ? { top: overlayCardStyle.top }
                        : {}),
                      ...(overlayCardStyle.bottom !== undefined
                        ? { bottom: overlayCardStyle.bottom }
                        : {}),
                    }}
                    {...stopSelectionPropagation}
                  >
                    <CharacterHoverCard
                      character={displayedCharacter}
                      isDarkMode={isDarkMode}
                      showFullDescription
                      showSignificance
                      maxHeight={overlayLayout?.cardStyle.maxHeight}
                      onClose={() => setDismissedCharPopupKey(activeCharKey)}
                      alternateCharacters={alternateSelectionChars}
                      onSelectAlternateCharacter={(alt) =>
                        setCharOverrideId(alt.id)
                      }
                    />
                  </div>
                )}

              {isDefinitionPopupVisible &&
                selectionDefState &&
                overlayCardStyle && (
                  <VocabHoverCard
                    state={selectionDefState}
                    isDarkMode={isDarkMode}
                    layoutStyle={overlayCardStyle}
                    maxBodyHeightOverride={
                      overlayLayout
                        ? Math.max(96, overlayLayout.cardStyle.maxHeight - 132)
                        : undefined
                    }
                    isSelectionEmbedded
                    onClose={() => {
                      selectionDefReqIdRef.current += 1;
                      setDismissedDefPopupKey(activeDefKey);
                      setSelectionDefState(null);
                    }}
                    onRetry={() => {
                      selectionDefRetryRef.current?.();
                    }}
                    onAddToVocab={async (entry) => {
                      await handleAddWordToVocabularyFromSelection(entry);
                    }}
                    onRemove={async (entry) => {
                      if (!selectedNovelId) return;
                      const res = await removeBookVocabWord({
                        novelId: selectedNovelId,
                        version: activeBookVersion,
                        entry,
                        uid: user?.uid,
                        language: entry.language || language,
                      });
                      setVocabSummary(res.summary);
                      setReaderVocabEntries((prev) =>
                        prev.filter(
                          (item) =>
                            item.id !== entry.id &&
                            item.word.toLowerCase() !==
                              entry.word.toLowerCase(),
                        ),
                      );
                      setSelectionDefState((prev) =>
                        prev && prev.key === activeDefKey
                          ? {
                              ...prev,
                              alreadyExists: false,
                              canOpenBuilder: false,
                              entry: prev.entry
                                ? { ...prev.entry, isSaved: false }
                                : undefined,
                            }
                          : prev,
                      );
                    }}
                    onOpenInVocabBuilder={(entry) => {
                      clearAllTextSelection();
                      setIsBookmarksOpen(false);
                      setVocabInitialWordId(entry.id);
                      setIsVocabularyOpen(true);
                    }}
                  />
                )}
            </>
          );
        })()}

      {/* Quick Jump Modal */}
      {isQuickJumpOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <QuickJumpModal
            isOpen={isQuickJumpOpen}
            onClose={() => setIsQuickJumpOpen(false)}
            chapters={chapters}
            currentChapterIndex={currentChapterIndex}
            currentSceneIndex={currentSceneIndex}
            currentDialogueIndex={currentDialogueIndex}
            novelTitle={novel?.metadata?.title}
            characters={characters}
            isDarkMode={isDarkMode}
            initialQuery={quickJumpInitialQuery}
            bookmarkedChapterSceneKeys={bookmarkedChapterSceneKeys}
            onJumpTo={handleQuickJumpTo}
            onToggleBookmark={handleToggleChapterBookmark}
          />
        </Suspense>
      )}

      {/* Chapter & Scene Treeview Modal */}
      {isChapterMenuOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ChapterTreeModal
            isOpen={isChapterMenuOpen}
            onClose={() => setIsChapterMenuOpen(false)}
            chapters={chapters}
            currentChapterIndex={currentChapterIndex}
            currentSceneIndex={currentSceneIndex}
            novelTitle={novel?.metadata?.title}
            isDarkMode={isDarkMode}
            bookmarkedChapterSceneKeys={bookmarkedChapterSceneKeys}
            onJumpTo={handleQuickJumpTo}
            onToggleBookmark={handleToggleChapterBookmark}
          />
        </Suspense>
      )}

      {/* Progress Modal */}
      <AnimatePresence>
        {isProgressOpen && modalNovelId && modalNovel && (
          <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
            <ProgressView
              novelId={modalNovelId}
              chapters={modalNovel.chapters}
              version={modalNovel.version || "unabridged"}
              uid={user?.uid}
              isDarkMode={isDarkMode}
              hideChapterNumbering={Boolean(
                modalNovel?.metadata?.hideChapterNumbering,
              )}
              onClose={() => {
                setIsProgressOpen(false);
                if (!selectedNovelId) {
                  setLandingModalNovel(null);
                  setLandingModalSprites({});
                }
              }}
              onJumpTo={(cIdx, sIdx) => {
                const targetId = modalNovelId;
                const targetVersion = modalNovel.version || "unabridged";
                setIsProgressOpen(false);
                setLandingModalNovel(null);
                setLandingModalSprites({});
                if (selectedNovelId === targetId && novel) {
                  handleStopAudio();
                  unlockAudio();
                  soundscapeEngine.resume();
                  setCurrentChapterIndex(cIdx);
                  setCurrentSceneIndex(sIdx);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                  setIsMenuOpen(false);
                } else {
                  unlockAudio();
                  soundscapeEngine.resume();
                  void jumpToSavedLocation({
                    novelId: targetId,
                    version: targetVersion,
                    chapterIndex: cIdx,
                    sceneIndex: sIdx,
                    dialogueIndex: 0,
                  });
                }
              }}
              onReset={() => {
                const currentVersion = modalNovel.version || "unabridged";
                resetProgress(modalNovelId, user?.uid, currentVersion);
                setProgressRefreshKey((prev) => prev + 1);
                if (selectedNovelId === modalNovelId) {
                  setCurrentChapterIndex(0);
                  setCurrentSceneIndex(0);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                }
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Bookmarks & Highlights Modal */}
      <AnimatePresence>
        {isBookmarksOpen && (
          <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
            <BookmarksHighlightsModal
              isOpen={isBookmarksOpen}
              onClose={() => {
                setIsBookmarksOpen(false);
                setBookmarksAnchorEl(null);
                setInitialEditingBookmarkItem(null);
                setBookmarksInitialNovelId(null);
              }}
              activeTab={activeBookmarkTab}
              onTabChange={setActiveBookmarkTab}
              bookmarks={bookmarks}
              highlights={highlights}
              novels={allMetadata}
              currentNovelId={selectedNovelId}
              bookVersions={bookVersions}
              initialBookFilter={bookmarksInitialNovelId}
              isDarkMode={isDarkMode}
              initialEditingItem={initialEditingBookmarkItem}
              onLoadBookmark={handleLoadBookmark}
              onDeleteBookmark={handleDeleteBookmark}
              onUpdateBookmark={handleUpdateBookmark}
              onLoadHighlight={handleLoadHighlight}
              onDeleteHighlight={handleDeleteHighlight}
              onUpdateHighlight={handleUpdateHighlight}
              onImportHighlights={handleImportHighlights}
              onResolveHighlightLocations={
                handleResolveDiscoveredHighlightLocations
              }
              onCopyHighlight={handleCopyHighlight}
              onAddHighlightToVocab={handleAddHighlightToVocab}
              copiedHighlightId={copiedHighlightId}
              onSyncCloud={handleRefreshProgress}
              canSyncCloud={Boolean(user)}
              onShareQuoteImage={handleOpenQuoteShare}
              anchorEl={!selectedNovelId ? bookmarksAnchorEl : null}
              anchorAlign="center"
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Aesthetic Quote Image Share Modal */}
      <AnimatePresence>
        {quoteSharePayload && (
          <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
            <QuoteShareModal
              isOpen={Boolean(quoteSharePayload)}
              onClose={() => setQuoteSharePayload(null)}
              payload={quoteSharePayload}
              isDarkMode={isDarkMode}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Save / Edit Bookmark or Highlight Annotation Dialog */}
      <AnimatePresence>
        {annotationDialogState && (
          <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
            <AnnotationDialog
              isOpen={Boolean(annotationDialogState)}
              mode={annotationDialogState.mode}
              isExisting={Boolean(
                annotationDialogState.existingBookmark ||
                  annotationDialogState.existingHighlight,
              )}
              chapterTitle={annotationDialogState.chapterTitle}
              sceneTitle={annotationDialogState.sceneTitle}
              excerptText={annotationDialogState.excerptText}
              initialNote={
                annotationDialogState.existingBookmark?.note ||
                annotationDialogState.existingHighlight?.note ||
                ""
              }
              initialTags={
                annotationDialogState.existingBookmark?.tags ||
                annotationDialogState.existingHighlight?.tags ||
                EMPTY_TAGS
              }
              suggestedTags={allKnownTags}
              isDarkMode={isDarkMode}
              onClose={() => {
                if (annotationDialogState.mode === "highlight") {
                  clearAllTextSelection();
                }
                setAnnotationDialogState(null);
              }}
              onViewAll={() => {
                setActiveBookmarkTab(
                  annotationDialogState.mode === "bookmark"
                    ? "bookmarks"
                    : "highlights",
                );
                setIsBookmarksOpen(true);
              }}
              onSave={async (note, tags) => {
                if (annotationDialogState.mode === "bookmark") {
                  if (annotationDialogState.existingBookmark) {
                    await handleUpdateBookmark(
                      annotationDialogState.existingBookmark,
                      note,
                      tags,
                    );
                  } else if (
                    selectedNovelId &&
                    currentChapter &&
                    currentScene &&
                    currentDialogue
                  ) {
                    const targetChapIdx =
                      annotationDialogState.targetChapterIndex ??
                      currentChapterIndex;
                    const targetScIdx =
                      annotationDialogState.targetSceneIndex ??
                      currentSceneIndex;
                    const targetIdx =
                      annotationDialogState.targetDialogueIndex ??
                      currentDialogueIndex;
                    const targetChap = chapters[targetChapIdx] || currentChapter;
                    const targetSc =
                      targetChap?.scenes?.[targetScIdx] || currentScene;
                    const newBookmark: Bookmark = {
                      id: crypto.randomUUID(),
                      novelId: selectedNovelId,
                      version:
                        novel?.version ||
                        bookVersions[selectedNovelId] ||
                        "unabridged",
                      chapterIndex: targetChapIdx,
                      sceneIndex: targetScIdx,
                      dialogueIndex: targetIdx,
                      timestamp: Date.now(),
                      chapterTitle: targetChap.title,
                      sceneTitle: targetSc.title,
                      previewText: annotationDialogState.excerptText,
                      note,
                      tags,
                      uid: user?.uid,
                    };
                    const saved = await saveBookmark(newBookmark, user?.uid);
                    setBookmarks((prev) => [saved, ...prev]);
                    setErrorMessage("Bookmark saved!");
                    setTimeout(() => setErrorMessage(null), 2000);
                  }
                } else {
                  if (annotationDialogState.existingHighlight) {
                    await handleUpdateHighlight(
                      annotationDialogState.existingHighlight,
                      note,
                      tags,
                    );
                  } else {
                    await handleSaveHighlight(
                      annotationDialogState.highlightText,
                      annotationDialogState.highlightAiInsight,
                      annotationDialogState.highlightSource || "reading",
                      undefined,
                      note,
                      tags,
                      annotationDialogState.targetDialogueIndex,
                      annotationDialogState.targetChapterIndex,
                      annotationDialogState.targetSceneIndex,
                    );
                  }
                }
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Image Generator Modal */}
      <AnimatePresence>
        {isImageGeneratorOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 bg-black/80 backdrop-blur-sm z-[200] flex items-center justify-center modal-safe-backdrop",
              maximizedInlineModals.imageGenerator &&
                "modal-maximized-backdrop",
            )}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={() => setIsImageGeneratorOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "w-full max-w-4xl max-h-[var(--modal-safe-max-h)] overflow-y-auto",
                maximizedInlineModals.imageGenerator && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative">
                <div className="absolute top-3 right-3 sm:top-4 sm:right-4 flex items-center gap-1.5 z-10">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedInlineModals.imageGenerator)}
                    onToggle={() => toggleInlineModalMaximize("imageGenerator")}
                    className="h-9 w-9 rounded-md text-gray-500 hover:text-black hover:bg-black/5 dark:text-[#bfb3a2] dark:hover:text-white dark:hover:bg-white/10"
                  />
                  <ModalCloseButton
                    onClick={() => setIsImageGeneratorOpen(false)}
                    isDarkMode={isDarkMode}
                    ariaLabel="Close Image Generator"
                  />
                </div>
                <Suspense
                  fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}
                >
                  <ImageGenerator
                    novelId={selectedNovelId || NOVELS_METADATA[0]?.id || ""}
                    onComplete={loadS3Backgrounds}
                  />
                </Suspense>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Character Voice Assignment Modal (Reader View) */}
      {isCharVoiceSelectorOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <CharacterVoiceModal
            isOpen={isCharVoiceSelectorOpen}
            onClose={() => setIsCharVoiceSelectorOpen(false)}
            character={selectedCharForVoice}
            novelId={selectedNovelId}
            defaultVoiceId={
              (selectedCharForVoice &&
                (characters as any)?.[selectedCharForVoice.id]?.voiceId) ||
              DEFAULT_NARRATOR_VOICE.voiceId ||
              ""
            }
            currentVoiceId={
              selectedCharForVoice
                ? voiceIdOverrides[selectedCharForVoice.id] || ""
                : ""
            }
            currentVoiceProvider={
              selectedCharForVoice
                ? voiceOverrides[selectedCharForVoice.id]
                : undefined
            }
            onUpdateVoiceId={updateVoiceMapping}
            onUpdateVoiceProvider={(charId, provider) => {
              setVoiceOverrides((prev) => ({
                ...prev,
                [charId]: provider,
              }));
            }}
            elevenLabsVoices={elevenLabsVoices}
            isFetchingVoices={isFetchingVoices}
            onRefreshVoices={fetchElevenLabsVoices}
            onOpenPreviewAllVoices={() => setIsPreviewAllVoicesOpen(true)}
            readingSpeed={readingSpeed}
            assetFilter={assetFilter}
            isDarkMode={isDarkMode}
          />
        </Suspense>
      )}

      {/* Voice Settings Modal */}
      <VoiceSettingsModal
        isOpen={isVoiceSettingsOpen}
        isDarkMode={isDarkMode}
        isMaximized={Boolean(maximizedInlineModals.voiceSettings)}
        onToggleMaximize={() => toggleInlineModalMaximize("voiceSettings")}
        onClose={() => setIsVoiceSettingsOpen(false)}
        onOpenPreviewAllVoices={() => setIsPreviewAllVoicesOpen(true)}
        selectedNovelId={selectedNovelId}
        characters={characters}
        voiceIdOverrides={voiceIdOverrides}
        elevenLabsVoices={elevenLabsVoices}
        pinnedElevenLabsVoices={pinnedElevenLabsVoices}
        assetFilter={assetFilter}
        readingSpeed={readingSpeed}
        onSelectCharacterVoice={(target) => {
          setSelectedCharForVoice(target);
          setIsCharVoiceSelectorOpen(true);
        }}
      />

      {isPreviewAllVoicesOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <PreviewAllVoicesModal
            isOpen={isPreviewAllVoicesOpen}
            onClose={() => setIsPreviewAllVoicesOpen(false)}
            isDarkMode={isDarkMode}
            readingSpeed={readingSpeed}
            assetFilter={assetFilter}
            elevenLabsVoices={elevenLabsVoices}
            isFetchingVoices={isFetchingVoices}
            onRefreshVoices={fetchElevenLabsVoices}
            assignTargetName={
              isCharVoiceSelectorOpen ? selectedCharForVoice?.name : undefined
            }
            currentVoiceProvider={
              isCharVoiceSelectorOpen && selectedCharForVoice
                ? voiceOverrides[selectedCharForVoice.id] || "ElevenLabs"
                : undefined
            }
            currentVoiceId={
              isCharVoiceSelectorOpen && selectedCharForVoice
                ? voiceIdOverrides[selectedCharForVoice.id] || ""
                : undefined
            }
            onAssignVoice={
              isCharVoiceSelectorOpen && selectedCharForVoice
                ? (provider, voiceId) => {
                    const charId = selectedCharForVoice.id;
                    setVoiceOverrides((prev) => ({
                      ...prev,
                      [charId]: provider,
                    }));
                    if (provider === "ElevenLabs" && voiceId) {
                      updateVoiceMapping(charId, voiceId);
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        isDarkMode={isDarkMode}
        onSetIsDarkMode={setIsDarkMode}
        isMaximized={Boolean(maximizedInlineModals.settings)}
        onToggleMaximize={() => toggleInlineModalMaximize("settings")}
        readerViewMode={readerViewMode}
        onSetReaderViewMode={setReaderViewMode}
        readerTypography={readerTypography}
        onSetReaderTypography={setReaderTypography}
        stageTexture={stageTexture}
        stageTextureIntensity={stageTextureIntensity}
        onChangeStageTexture={handleChangeStageTexture}
        onChangeStageTextureIntensity={handleChangeStageTextureIntensity}
        readingSpeed={readingSpeed}
        onSetReadingSpeed={handleSetReadingSpeed}
        isAudioEnabled={isAudioEnabled}
        onSetIsAudioEnabled={setIsAudioEnabled}
        onStopAudio={handleStopAudio}
        isImmersiveReaderEnabled={isImmersiveReaderEnabled}
        onSetIsImmersiveReaderEnabled={setIsImmersiveReaderEnabled}
        isAutoAdvance={isAutoAdvance}
        onSetIsAutoAdvance={setIsAutoAdvance}
        isVariableNarrationPacing={isVariableNarrationPacing}
        onSetIsVariableNarrationPacing={setIsVariableNarrationPacing}
        autoAdvanceDelay={autoAdvanceDelay}
        onSetAutoAdvanceDelay={setAutoAdvanceDelay}
        currentDialogue={currentDialogue}
        currentScene={currentScene}
        currentDialogueIndex={currentDialogueIndex}
        onOpenVoiceSettings={() => setIsVoiceSettingsOpen(true)}
        ambientSnapshot={ambientSnapshot}
        novelTitle={novel?.metadata?.title}
        user={user}
        onOpenBackgroundSelector={() => setIsBackgroundSelectorOpen(true)}
        onManageAccount={() => handleManageAccount("account")}
        onLogin={handleLogin}
        onOpenOfflineLibrary={() => setIsOfflineLibraryModalOpen(true)}
      />

      {/* Error Message Toast */}
      <AnimatePresence>
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[120]"
          >
            <div className="bg-red-900/90 backdrop-blur-md text-white px-6 py-3 rounded-none border border-red-500/50 shadow-2xl flex items-center gap-3">
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              <span className="text-sm font-medium tracking-wide">
                {errorMessage}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Regenerate Portrait Modal */}
      <RegeneratePortraitModal
        isOpen={isRegenerateModalOpen}
        character={currentCharacter}
        isDarkMode={isDarkMode}
        isMaximized={Boolean(maximizedInlineModals.regeneratePortrait)}
        onToggleMaximize={() => toggleInlineModalMaximize("regeneratePortrait")}
        onClose={() => setIsRegenerateModalOpen(false)}
        promptAddition={spritePromptAddition}
        onPromptAdditionChange={setSpritePromptAddition}
        onRegenerate={(characterId, promptAddition) => {
          void generateSprite(characterId, true, promptAddition);
        }}
      />

      {/* Portrait History Modal */}
      <PortraitHistoryModal
        isOpen={isSpriteHistoryOpen}
        character={currentCharacter}
        selectedNovelId={selectedNovelId}
        isDarkMode={isDarkMode}
        isMaximized={Boolean(maximizedInlineModals.spriteHistory)}
        onToggleMaximize={() => toggleInlineModalMaximize("spriteHistory")}
        onClose={() => setIsSpriteHistoryOpen(false)}
        onOpenRegenerate={() => {
          setIsSpriteHistoryOpen(false);
          setIsRegenerateModalOpen(true);
        }}
        onSyncCloud={() => loadS3Sprites()}
        spriteHistory={spriteHistory}
        generatedSprites={generatedSprites}
        assetVersion={assetVersion}
        persistSpriteAssignment={persistSpriteAssignment}
      />

      {/* Character Lore Overlay (Mobile & No-Portrait Desktop) */}
      <CharacterLoreModal
        isOpen={isCharLoreOpen}
        character={currentCharacter}
        novelMetadata={novel?.metadata}
        shouldShowSprite={shouldShowSprite}
        isDarkMode={isDarkMode}
        isMaximized={Boolean(maximizedInlineModals.charLore)}
        onToggleMaximize={() => toggleInlineModalMaximize("charLore")}
        onClose={() => setIsCharLoreOpen(false)}
        onBrowseFullCast={(characterId) => {
          setIsCharLoreOpen(false);
          setDramatisPersonaeInitialCharId(characterId);
          setIsDramatisPersonaeOpen(true);
        }}
      />

      {/* Navigation Modal */}
      <NavigationModal
        isOpen={isNavOpen}
        isMaximized={Boolean(maximizedInlineModals.nav)}
        onToggleMaximize={() => toggleInlineModalMaximize("nav")}
        onClose={() => setIsNavOpen(false)}
        currentChapter={currentChapter}
        currentScene={currentScene}
        currentSceneIndex={currentSceneIndex}
        currentDialogueIndex={currentDialogueIndex}
        onSelectDialogueIndex={(idx) => {
          handleStopAudio();
          setCurrentDialogueIndex(idx);
        }}
        onSelectSceneIndex={(idx) => {
          handleStopAudio();
          setCurrentSceneIndex(idx);
          setCurrentDialogueIndex(0);
        }}
      />

      <AnimatePresence>
        {isAdminOpen && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className={cn(
              "fixed inset-0 z-[200] overflow-y-auto bg-black/80 backdrop-blur-sm modal-safe-backdrop",
              maximizedInlineModals.admin && "modal-maximized-backdrop",
            )}
            onPointerDown={(e) => {
              adminBackdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && adminBackdropPointerDownRef.current) {
                setIsAdminOpen(false);
              }
              adminBackdropPointerDownRef.current = false;
            }}
          >
            <div
              className={cn(
                "mx-auto relative transition-[max-width] duration-200",
                maximizedInlineModals.admin
                  ? "w-full max-w-none min-h-full m-0 flex flex-col"
                  : adminActiveTab === "costs" || adminActiveTab === "errors"
                    ? "max-w-6xl"
                    : "max-w-4xl",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={cn(
                  "sticky top-0 z-20 flex items-center gap-2",
                  maximizedInlineModals.admin
                    ? "justify-between px-3 sm:px-4 py-1.5 bg-[#c8af89] dark:bg-[#141210] border-b border-[#96784e] dark:border-[#352c23]"
                    : "justify-end py-1.5 sm:py-1 px-2 sm:px-1 bg-black/75 sm:bg-transparent backdrop-blur-sm sm:backdrop-blur-none",
                )}
              >
                {maximizedInlineModals.admin && (
                  <span className="text-xs font-serif font-bold uppercase tracking-widest text-[#21150c] dark:text-[#f5efe6] pl-1">
                    Asset Manager
                  </span>
                )}
                <div className="flex items-center gap-1.5">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedInlineModals.admin)}
                    onToggle={() => toggleInlineModalMaximize("admin")}
                    className={cn(
                      "rounded-full min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px]",
                      maximizedInlineModals.admin
                        ? "text-[#21150c] hover:bg-black/10 dark:text-[#f5efe6] dark:hover:bg-white/15"
                        : "text-white hover:bg-white/20",
                    )}
                    iconClassName="w-5 h-5"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Close asset manager"
                    className={cn(
                      "rounded-full min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px]",
                      maximizedInlineModals.admin
                        ? "text-[#21150c] hover:bg-black/10 dark:text-[#f5efe6] dark:hover:bg-white/15"
                        : "text-white bg-white/15 sm:bg-transparent hover:bg-white/25",
                    )}
                    onClick={() => setIsAdminOpen(false)}
                  >
                    <X className="w-6 h-6" />
                  </Button>
                </div>
              </div>
              {(() => {
                const isAdminManagingActiveReaderNovel = Boolean(
                  selectedNovelId && adminNovelId === selectedNovelId,
                );
                return (
                  <Suspense
                    fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}
                  >
                    <AdminPanel
                      novels={allMetadata}
                      user={user}
                      assetVersion={assetVersion}
                      onUpdateAssetVersion={setAssetVersion}
                      onCoverUpdated={handleCoverUpdated}
                      onMetadataUpdated={handleMetadataUpdated}
                      activeTab={adminActiveTab}
                      onActiveTabChange={setAdminActiveTab}
                      isMaximized={Boolean(maximizedInlineModals.admin)}
                      globalPageImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? globalPageImageOverrides
                          : undefined
                      }
                      globalSceneImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? globalSceneImageOverrides
                          : undefined
                      }
                      globalChapterImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? globalChapterImageOverrides
                          : undefined
                      }
                      globalBackgroundOverrides={
                        isAdminManagingActiveReaderNovel
                          ? globalBackgroundOverrides
                          : undefined
                      }
                      onSetPageImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? setGlobalPageImageOverrides
                          : () => {}
                      }
                      onSetSceneImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? setGlobalSceneImageOverrides
                          : () => {}
                      }
                      onSetChapterImageOverrides={
                        isAdminManagingActiveReaderNovel
                          ? setGlobalChapterImageOverrides
                          : () => {}
                      }
                      onSetBackgroundOverrides={
                        isAdminManagingActiveReaderNovel
                          ? setGlobalBackgroundOverrides
                          : () => {}
                      }
                      selectedNovelId={adminNovelId}
                      onSelectNovel={setAdminNovelId}
                      bookVersions={bookVersions}
                      onSetBookVersion={(id, version) =>
                        setBookVersions((prev) => ({ ...prev, [id]: version }))
                      }
                      onClearVoiceOverrides={
                        isAdminManagingActiveReaderNovel
                          ? () => setVoiceIdOverrides({})
                          : undefined
                      }
                      voiceIdOverrides={
                        isAdminManagingActiveReaderNovel
                          ? voiceIdOverrides
                          : undefined
                      }
                      onSetVoiceIdOverrides={
                        isAdminManagingActiveReaderNovel
                          ? setVoiceIdOverrides
                          : undefined
                      }
                      availableVoices={elevenLabsVoices}
                      onRefreshVoices={fetchElevenLabsVoices}
                      isDarkMode={isDarkMode}
                    />
                  </Suspense>
                );
              })()}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isBackgroundSelectorOpen && !!currentScene && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <BackgroundSelector
            isOpen={true}
            onClose={() => setIsBackgroundSelectorOpen(false)}
            currentSceneId={currentScene?.id || ""}
            currentPageIndex={currentDialogueIndex}
            chapters={chapters}
            globalSceneImageOverrides={globalSceneImageOverrides}
            globalPageImageOverrides={globalPageImageOverrides}
            globalChapterImageOverrides={globalChapterImageOverrides}
            globalBackgroundOverrides={globalBackgroundOverrides}
            allS3Assets={allS3Assets}
            assetVersion={assetVersion}
            assetFilter={assetFilter}
            pageBackgroundHistory={pageBackgroundHistory}
            onGenerate={(sceneId, url) => {
              setGlobalSceneImageOverrides((prev) => ({
                ...prev,
                [sceneId]: url,
              }));
              setMainImageRefreshKey(Date.now());
            }}
            onGeneratePage={(sceneId, pageIndex, url) => {
              const key = sceneId.includes("-c")
                ? `${sceneId}-${pageIndex}`
                : `${sceneId}_${pageIndex}`;

              setGlobalPageImageOverrides((prev) => ({
                ...prev,
                [key]: url,
              }));
              setMainImageRefreshKey(Date.now());
              setPageBackgroundHistory((prev) => {
                const next = { ...prev };
                if (!next[sceneId]) next[sceneId] = [];
                if (!next[sceneId].includes(url)) {
                  next[sceneId] = [url, ...next[sceneId]];
                }
                return next;
              });
            }}
            onReset={(sceneId) => {
              setGlobalSceneImageOverrides((prev) => {
                const next = { ...prev };
                delete next[sceneId];
                return next;
              });
              setMainImageRefreshKey(Date.now());
            }}
            onResetPage={(sceneId, pageIndex) => {
              setGlobalPageImageOverrides((prev) => {
                const next = { ...prev };
                const key = sceneId.includes("-c")
                  ? `${sceneId}-${pageIndex}`
                  : `${sceneId}_${pageIndex}`;
                delete next[key];
                delete next[`${sceneId}_${pageIndex}`];
                return next;
              });
              setMainImageRefreshKey(Date.now());
            }}
            onDelete={handleDeleteBackground}
            onRefresh={handleRefreshAssets}
            novelId={selectedNovelId || "great-gatsby"}
            isDarkMode={isDarkMode}
            stageTexture={stageTexture}
            stageTextureIntensity={stageTextureIntensity}
            onChangeStageTexture={handleChangeStageTexture}
            onChangeStageTextureIntensity={handleChangeStageTextureIntensity}
          />
        </Suspense>
      )}

      {isDramatisPersonaeOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <DramatisPersonaeModal
            isOpen={isDramatisPersonaeOpen}
            onClose={() => {
              setIsDramatisPersonaeOpen(false);
              setDramatisPersonaeInitialCharId(null);
              if (!isRelationshipMapOpen) {
                setLandingModalNovel(null);
                setLandingModalSprites({});
              }
            }}
            novelTitle={modalNovel?.metadata?.title || ""}
            novelAuthor={modalNovel?.metadata?.author}
            novelYear={modalNovel?.metadata?.year}
            characters={modalNovel?.characters || {}}
            isDarkMode={isDarkMode}
            initialCharacterId={dramatisPersonaeInitialCharId}
            resolveCharacterSprite={
              landingModalNovel
                ? resolveLandingCharacterSprite
                : resolveCharacterSprite
            }
            assetVersion={assetVersion}
            onOpenRelationshipMap={(charId) => {
              setRelationshipMapInitialCharId(charId || null);
              setIsRelationshipMapOpen(true);
              setIsDramatisPersonaeOpen(false);
              setDramatisPersonaeInitialCharId(null);
            }}
          />
        </Suspense>
      )}

      {isRelationshipMapOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <RelationshipMapModal
            isOpen={isRelationshipMapOpen}
            onClose={() => {
              setIsRelationshipMapOpen(false);
              setRelationshipMapInitialCharId(null);
              if (!isDramatisPersonaeOpen) {
                setLandingModalNovel(null);
                setLandingModalSprites({});
              }
            }}
            novelId={modalNovel?.metadata?.id}
            novelTitle={modalNovel?.metadata?.title || ""}
            characters={modalNovel?.characters || {}}
            isDarkMode={isDarkMode}
            initialCharacterId={relationshipMapInitialCharId}
            resolveCharacterSprite={
              landingModalNovel
                ? resolveLandingCharacterSprite
                : resolveCharacterSprite
            }
            assetVersion={assetVersion}
            onOpenDramatisPersonae={(charId) => {
              setDramatisPersonaeInitialCharId(charId || null);
              setIsDramatisPersonaeOpen(true);
              setIsRelationshipMapOpen(false);
              setRelationshipMapInitialCharId(null);
            }}
          />
        </Suspense>
      )}

      {isChatOpen && readingChatContext && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ReaderChatModal
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            context={readingChatContext}
            isDarkMode={isDarkMode}
            uid={user?.uid}
            savedChats={bookChats}
            onChatsUpdated={setBookChats}
            onSaveToHighlights={(passageText, aiAnswer) => {
              void handleSaveHighlight(passageText, aiAnswer, "companion");
            }}
            initialChatId={requestedChatId}
            onClearInitialChatId={() => setRequestedChatId(null)}
          />
        </Suspense>
      )}

      {completedSessionSummary && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ReadingSessionSummaryModal
            session={completedSessionSummary}
            onClose={() => setCompletedSessionSummary(null)}
            onDeleteSession={async (sessionToDelete) => {
              if (sessionToDelete.id) {
                await deleteReadingSession(sessionToDelete.id, user?.uid);
              }
              setCompletedSessionSummary(null);
            }}
            canReturnToLibrary={Boolean(selectedNovelId)}
            onOpenSessionLog={() => {
              setCompletedSessionSummary(null);
              setIsSessionLogOpen(true);
            }}
            onReturnToLibrary={() => {
              setCompletedSessionSummary(null);
              handleStopAudio();
              pendingJumpRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setIsMenuOpen(true);
              setSelectedNovelId(null);
            }}
            isDarkMode={isDarkMode}
          />
        </Suspense>
      )}

      {isSessionLogOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ReadingSessionLogModal
            isOpen={isSessionLogOpen}
            onClose={() => {
              setIsSessionLogOpen(false);
              setSessionLogInitialScope("all");
            }}
            uid={user?.uid}
            isDarkMode={isDarkMode}
            novels={allMetadata}
            activeNovelId={selectedNovelId}
            activeNovelTitle={novel?.metadata?.title}
            initialScope={sessionLogInitialScope}
            onSelectNovel={(id) => {
              if (id === selectedNovelId) return;
              handleStopAudio();
              pendingJumpRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setNovel(null);
              setSelectedNovelId(id);
              setIsMenuOpen(true);
            }}
            onSelectSession={(session) => {
              void handleOpenReadingSessionInReader(session);
            }}
          />
        </Suspense>
      )}

      {isReadingHistoryOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ReadingHistoryModal
            isOpen={isReadingHistoryOpen}
            onClose={() => {
              setIsReadingHistoryOpen(false);
              setReadingHistoryAnchorEl(null);
              setReadingHistoryInitialScope("all");
              setReadingHistoryTargetUid(null);
            }}
            uid={user?.uid}
            isDarkMode={isDarkMode}
            novels={allMetadata}
            activeNovelId={selectedNovelId}
            activeNovelTitle={novel?.metadata?.title}
            initialScope={readingHistoryInitialScope}
            isAdmin={isAdmin}
            registeredUsers={registeredUsers}
            newUserIds={newDetectedUsers.map((u) => u.uid)}
            initialTargetUid={readingHistoryTargetUid}
            onRefreshUsers={refreshRegisteredUsers}
            onJumpToDialogue={(target) => {
              void jumpToSavedLocation(target);
            }}
            anchorEl={!selectedNovelId ? readingHistoryAnchorEl : null}
            anchorAlign="right"
          />
        </Suspense>
      )}

      {vocabHoverState && (
        <VocabHoverCard
          state={vocabHoverState}
          isDarkMode={isDarkMode}
          onClose={() => {
            vocabHoverReqIdRef.current += 1;
            vocabHoverRetryRef.current = null;
            vocabHoverTargetRef.current = null;
            setVocabHoverState(null);
          }}
          onRetry={() => {
            vocabHoverRetryRef.current?.();
          }}
          onRemove={async (entry) => {
            const target =
              vocabHoverTargetRef.current ||
              (selectedNovelId
                ? { novelId: selectedNovelId, version: activeBookVersion }
                : null);
            if (!target) return;
            const res = await removeBookVocabWord({
              novelId: target.novelId,
              version: target.version,
              entry,
              uid: user?.uid,
              language: entry.language || language,
            });
            if (
              target.novelId === selectedNovelId &&
              target.version === activeBookVersion
            ) {
              setVocabSummary(res.summary);
              setReaderVocabEntries((prev) =>
                prev.filter(
                  (item) =>
                    item.id !== entry.id &&
                    item.word.toLowerCase() !== entry.word.toLowerCase(),
                ),
              );
            }
            vocabHoverRetryRef.current = null;
            setVocabHoverState((prev) =>
              prev
                ? {
                    requestId: prev.requestId,
                    word: entry.word,
                    isLoading: false,
                    removed: true,
                    anchorRect: prev.anchorRect,
                  }
                : null,
            );
          }}
          onOpenInVocabBuilder={(entry) => {
            vocabHoverReqIdRef.current += 1;
            vocabHoverRetryRef.current = null;
            vocabHoverTargetRef.current = null;
            setVocabHoverState(null);
            setIsBookmarksOpen(false);
            setVocabInitialWordId(entry.id);
            setIsVocabularyOpen(true);
          }}
        />
      )}

      {hoveredVocabTooltip &&
        !vocabHoverState &&
        !selectedText.trim() &&
        !isMenuOpen &&
        !isDialogueHidden &&
        !isVocabularyOpen &&
        !annotationDialogState && (
          <VocabWordTooltip
            entry={hoveredVocabTooltip.entry}
            anchorRect={hoveredVocabTooltip.anchorRect}
            isDarkMode={isDarkMode}
          />
        )}

      {isVocabularyOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <VocabularyBuilderModal
            isOpen={isVocabularyOpen}
            onClose={() => {
              setIsVocabularyOpen(false);
              setVocabInitialWordId(null);
            }}
            novel={modalNovel || novel}
            version={activeBookVersion}
            uid={user?.uid}
            isDarkMode={isDarkMode}
            initialWordId={vocabInitialWordId}
            onJumpToPassage={handleJumpToVocabPassage}
            onCatalogUpdated={setVocabSummary}
            onVocabEntriesUpdated={(
              updatedNovelId,
              updatedVersion,
              entries,
            ) => {
              if (
                updatedNovelId === selectedNovelId &&
                updatedVersion === activeBookVersion
              ) {
                setReaderVocabEntries(entries);
              }
            }}
          />
        </Suspense>
      )}

      {isImportQueueOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <ImportQueueModal
            isOpen={isImportQueueOpen}
            onClose={() => setIsImportQueueOpen(false)}
            user={user}
            onLogin={handleLogin}
            isDarkMode={isDarkMode}
            novels={visibleLibraryMetadata}
            allCatalogNovels={allMetadata}
            archivedNovelIds={archivedNovelIds}
            onBookArchiveChanged={handleBookArchiveChanged}
            onSelectNovel={(id) => {
              setIsImportQueueOpen(false);
              if (id === selectedNovelId) return;
              handleStopAudio();
              pendingJumpRef.current = null;
              pendingAutoStartRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setLandingModalNovel(null);
              setLandingModalSprites({});
              setNovel(null);
              setSelectedNovelId(id);
              setIsMenuOpen(true);
            }}
            onBookImported={async () => {
              await handleRefreshLibrary({ forceRefresh: true });
            }}
            onRefreshLibrary={async () => {
              await handleRefreshLibrary({ forceRefresh: true });
            }}
            onBookDeleted={async (deletedId) => {
              if (selectedNovelId === deletedId) {
                setSelectedNovelId(null);
                setNovel(null);
              }
              await handleRefreshLibrary({ forceRefresh: true });
            }}
          />
        </Suspense>
      )}

      {isLibrarySearchOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <LibrarySearchModal
            isOpen={isLibrarySearchOpen}
            onClose={() => setIsLibrarySearchOpen(false)}
            novels={visibleLibraryMetadata}
            isDarkMode={isDarkMode}
            initialQuery={librarySearchInitialQuery}
            highlights={highlights}
            bookmarks={bookmarks}
            currentlyReadingNovelIds={currentlyReadingNovelIds}
            onToggleCurrentlyReading={toggleCurrentlyReading}
            activeUserId={user?.uid ?? null}
            onSelectBook={(id) => {
              if (!selectedNovelId) {
                landingScrollYRef.current = window.scrollY;
              }
              setIsLibrarySearchOpen(false);
              if (id === selectedNovelId) return;
              handleStopAudio();
              pendingJumpRef.current = null;
              pendingAutoStartRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setLandingModalNovel(null);
              setLandingModalSprites({});
              setNovel(null);
              setSelectedNovelId(id);
              setIsMenuOpen(true);
            }}
            onSelectCharacter={handleSelectCharacterFromSearch}
            onSelectHighlight={handleSelectHighlightFromSearch}
            onSelectBookmark={handleSelectBookmarkFromSearch}
            onSelectChat={handleSelectChatFromSearch}
            onJumpToPassage={(target) => {
              if (!selectedNovelId) {
                landingScrollYRef.current = window.scrollY;
              }
              setIsLibrarySearchOpen(false);
              void jumpToSavedLocation(target);
            }}
          />
        </Suspense>
      )}

      {isAdmin && (
        <NewUserAlertBanner
          newUsers={newDetectedUsers}
          isDarkMode={isDarkMode}
          onViewHistory={handleViewNewUserHistory}
          onDismiss={handleDismissNewUserAlert}
        />
      )}

      <SessionGoalCompletionBanner isDarkMode={isDarkMode} />

      {isAuthModalOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => {
              setIsAuthModalOpen(false);
              setAuthModalAnchorEl(null);
            }}
            user={user}
            isDarkMode={isDarkMode}
            initialView={authModalInitialView}
            bookmarksCount={bookmarks.length}
            highlightsCount={highlights.length}
            onSyncNow={handleSyncAllCloudData}
            anchorEl={!selectedNovelId ? authModalAnchorEl : null}
            anchorAlign="right"
          />
        </Suspense>
      )}

      {isCloudSyncModalOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <CloudSyncStatusModal
            isOpen={isCloudSyncModalOpen}
            onClose={() => setIsCloudSyncModalOpen(false)}
            user={user}
            isDarkMode={isDarkMode}
            bookmarksCount={bookmarks.length}
            highlightsCount={highlights.length}
            onSyncNow={handleSyncAllCloudData}
            onSignIn={handleLogin}
          />
        </Suspense>
      )}

      {isOfflineLibraryModalOpen && (
        <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
          <OfflineLibraryModal
            isOpen={isOfflineLibraryModalOpen}
            onClose={() => setIsOfflineLibraryModalOpen(false)}
            isDarkMode={isDarkMode}
            novels={visibleLibraryMetadata}
            activeUserId={user?.uid ?? null}
            selectedNovelId={selectedNovelId}
            onSelectBook={(id) => {
              if (!selectedNovelId) {
                landingScrollYRef.current = window.scrollY;
              }
              setIsOfflineLibraryModalOpen(false);
              if (id === selectedNovelId) return;
              handleStopAudio();
              pendingJumpRef.current = null;
              pendingAutoStartRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setLandingModalNovel(null);
              setLandingModalSprites({});
              setNovel(null);
              setSelectedNovelId(id);
              setIsMenuOpen(true);
            }}
            onSyncNow={handleSyncAllCloudData}
          />
        </Suspense>
      )}

      <OfflineIndicator
        isDarkMode={isDarkMode}
        activeUserId={user?.uid ?? null}
        onOpenOfflineLibrary={() => setIsOfflineLibraryModalOpen(true)}
      />
    </>
  );
}
