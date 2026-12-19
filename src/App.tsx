import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useMemo,
  useTransition,
  lazy,
  Suspense,
} from "react";
import { apiFetch as fetch } from "./lib/apiAuthFetch";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Clock,
  User as UserIcon,
  Settings,
  Volume2,
  Sparkles,
  Loader2,
  Home,
  VolumeX,
  ChevronDown,
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  BookmarkCheck,
  History,
  Image as ImageIcon,
  RefreshCw,
  Pause,
  Play,
  Menu,
  X,
  Eye,
  Check,
  Mic,
  ExternalLink,
  Network,
  Maximize2,
  Minimize2,
  Waves,
  Highlighter,
  MessageSquare,
  Star,
  StickyNote,
  Search,
  Users,
  Sun,
  Moon,
  List,
  BookOpenCheck,
  BookA,
  Music,
  Film,
  Share2,
  Languages,
} from "lucide-react";
import type { QuoteSharePayload } from "./lib/quoteImageGenerator";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useModalMaximizeMap } from "./components/ModalMaximizeButton";
import { cn } from "@/lib/utils";
import { useLanguage } from "./contexts/LanguageContext";
import { useNovelOutlineTranslation } from "./hooks/useTranslatedTexts";
import {
  TextOffsetRange,
  SelectionHandleCoords,
  SelectionAnchorRect,
  getOffsetFromPoint,
  getWordBoundsAtOffset,
  resolveWordSelectionAtPoint,
  getRangeForOffsets,
  getHandleCoordsForRange,
  computeSelectionToolbarLayout,
} from "./lib/textSelection";
import {
  analyzePassageCadence,
  computeEffectiveNarrationSpeed,
  computePostNarrationPauseMs,
  computeSilentReadingTiming,
} from "./lib/narrationPacing";
import {
  generateSpeechDetailed,
  GeneratedSpeechResult,
  playAudio,
  primeNextAudio,
  stopAudio,
  unlockAudio,
  hashString,
  pauseAudio,
  resumeAudio,
  setActiveAudioPlaybackRate,
} from "./services/ttsService";
import {
  audioPlaybackProgressStore,
  silentPlaybackProgressStore,
} from "./lib/audioProgressStore";
import {
  installNarrationMediaSession,
  setNarrationMediaPlaybackState,
} from "./lib/narrationMediaSession";
import { getBookWikipediaUrl } from "./lib/wikipediaUrl";
import {
  getQuickBookOverview,
  wrapTooltipTwoLines,
} from "./data/novelShortOverviews";
import { DEFAULT_NARRATOR_VOICE } from "./data/voiceAssignments";
import {
  getFromCache,
  saveToCache,
  deleteFromCache,
  getBookmarks,
  saveBookmark,
  deleteBookmark,
  Bookmark,
  getHighlights,
  saveHighlight,
  deleteHighlight,
  syncHighlightsFromCloud,
  syncAllBookmarksAndHighlightsFromCloud,
  Highlight,
  getSpriteHistory,
  saveSpriteHistory,
  getAllFromStore,
  syncBookmarksFromCloud,
  getBookChats,
  syncBookChatsFromCloud,
  deleteBookChat,
  BookChatSession,
  setActiveUserCacheScope,
  clearSignedInUserCache,
} from "./services/cacheService";
import { clearRecentSearchItems } from "./lib/recentSearchItems";
import { recordBookInterest } from "./services/bookInterestService";
import {
  getCachedPassageTranslation,
  translatePassagesBatch,
} from "./services/translationService";
import { getPromptOnExitReading } from "./services/shelfService";
import { ExitReadingShelfModal } from "./components/ExitReadingShelfModal";
import {
  AdminEditDialogueModal,
  type AdminEditDialogueSavePayload,
  type AdminEditDialogueTarget,
} from "./components/AdminEditDialogueModal";
import {
  AdminPendingEditsBar,
  type PendingAdminDialogueEdit,
} from "./components/AdminPendingEditsBar";
import { TitlePageMoveToShelfMenu } from "./components/TitlePageMoveToShelfMenu";
import { NovelLanding } from "./components/NovelLanding";
import {
  StageTextureOverlay,
  StageTextureType,
  STAGE_TEXTURE_OPTIONS,
  DEFAULT_STAGE_TEXTURE_INTENSITY,
  MIN_STAGE_TEXTURE_INTENSITY,
  MAX_STAGE_TEXTURE_INTENSITY,
  clampStageTextureIntensity,
  loadStoredStageTexture,
  loadStoredStageTextureIntensity,
  saveStoredStageTexture,
  saveStoredStageTextureIntensity,
} from "./components/StageTextureOverlay";
import {
  CachedAsset,
  preloadCachedAsset,
  getCachedAssetObjectUrl,
  invalidateCachedImageUrl,
} from "./components/CachedAsset";
import type { ReadingChatContext } from "./components/ReaderChatModal";
import type { PendingCompanionQuery } from "./components/ReaderSideNotesPanel";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { signOutAccount } from "./lib/nativeAuth";
import {
  isNativeAndroid,
  resolveBackendUrl,
  resolveDirectMediaUrl,
  syncNativeStatusBar,
} from "./lib/platform";
import { MenuQuickJumpBar } from "./components/MenuQuickJumpBar";
import type { VocabHoverWindowState } from "./components/VocabHoverCard";
import {
  getLocalVocabCountSummary,
  loadReaderVocabEntries,
  lookupWordDefinitionPreview,
  addHighlightedWordToVocabulary,
  removeBookVocabWord,
} from "./services/vocabularyService";
import {
  buildReaderVocabLookup,
  extractSingleVocabWord,
  findVocabIntervalsInText,
  VocabEntry,
} from "./lib/vocabularyExtractor";
import { findCharactersBySelectedWord } from "./lib/characterNameMatcher";
import { resolveSourceReferenceUrl } from "./lib/sourceReferenceUrl";
import { preloadTop10kCommonWords } from "./lib/top10000CommonWords";
import { SessionGoalTimerButton } from "./components/SessionGoalTimer";
import {
  onSessionGoalComplete,
  pauseSessionGoalForReadingPause,
  resumeSessionGoalFromReadingPause,
} from "./services/sessionGoalTimerService";
import { ReadingMilestoneProgressBar } from "./components/ReadingMilestoneProgressBar";

import { lazyWithRetry } from "./lib/lazyWithRetry";
import { StackedReaderHost } from "./components/StackedReaderHost";
import { VisualStageReaderHost } from "./components/VisualStageReaderHost";
import { AppModalsHost } from "./components/AppModalsHost";

const RelatedBooksSection = lazyWithRetry(() =>
  import("./components/RelatedBooksSection").then((m) => ({ default: m.RelatedBooksSection })),
);
const AuthorBibliographySection = lazyWithRetry(() =>
  import("./components/AuthorBibliographySection").then((m) => ({
    default: m.AuthorBibliographySection,
  })),
);
import {
  clampReadingSpeed,
  formatReadingSpeed,
} from "./components/ReadingSpeedControl";
import { useDialoguePageDirection } from "./components/DialoguePageTurn";
import {
  getCachedNovelData,
  getNovelData,
  invalidateClientNovelCache,
  isWindowUnloading,
  NOVELS_METADATA,
  OfflineBookUnavailableError,
} from "./data/bookData";
import { isAppOffline } from "./services/offlineModeService";
import {
  matchQuoteToChapters,
  normalizeHighlightKey,
  normalizeHighlightText,
  resolveDiscoveredHighlightLocation,
  type DiscoveredHighlightCandidate,
  type MatchedHighlightLocation,
} from "./lib/highlightMatcher";
import { useCatalogState } from "./hooks/useCatalogState";
import { useAuthAndCloudSync } from "./hooks/useAuthAndCloudSync";
import { useReadingSessionTracker } from "./hooks/useReadingSessionTracker";
import { useAppRouter } from "./contexts/AppRouterContext";
import {
  AppDomainProvider,
  type AppDomainContextValue,
} from "./contexts/AppDomainContext";
import {
  useUIStore,
  readStoredAdminPanelOpen,
  DEFAULT_ADMIN_NOVEL_ID,
} from "./stores/useUIStore";
import { useReaderStore } from "./stores/useReaderStore";
import { resolveJumpCoordinates } from "./lib/readerJumpResolver";
import {
  getNovelBookPageCount,
  getNovelDefaultTotalPages,
} from "./data/novelPageCounts";
import {
  soundscapeEngine,
  SoundscapeType,
  SoundscapeSnapshot,
  SOUNDSCAPE_OPTIONS,
  SOUNDSCAPE_ORDER,
  isMusicSoundscape,
  getSoundscapeShortLabel,
} from "./services/soundscapeService";
import { renderAtmosphereIcon } from "./components/AmbientAtmosphereSelector";
import { Novel, NovelMetadata, BookVersion, DialogueLine } from "./types";
import {
  usePinnedElevenLabsVoices,
  replacePinnedElevenLabsVoices,
} from "./services/pinnedVoicesService";
import {
  useElevenLabsVoiceTags,
  replaceElevenLabsVoiceTags,
} from "./services/voiceTagsService";


import {
  updateProgress,
  loadProgressFromCloud,
  resetProgress,
  getProgress,
  syncAllProgressFromCloud,
  subscribeToProgress,
  getBookCompletion,
  isValidProgressSummary,
} from "./services/progressService";
import {
  countWords,
  recordDialogueRead,
  recordReadingSeconds,
  setActiveReadingStatsUser,
  syncReadingStatsFromCloud,
  WORDS_PER_PAGE,
} from "./services/readingStatsService";
import {
  deleteReadingSession,
  MIN_SAVED_SESSION_SECONDS,
  ReadingSessionRecord,
  recordReadingSession,
  resolveSessionReadingLocation,
  setActiveReadingSessionsUser,
  syncReadingSessionsFromCloud,
} from "./services/readingSessionsService";
import {
  setActiveImportQueueUser,
  syncImportQueueFromCloud,
} from "./services/importQueueService";
import {
  getReadingHistoryEntries,
  recordReadingHistoryDialogue,
  setActiveReadingHistoryUser,
  syncReadingHistoryFromCloud,
} from "./services/readingHistoryService";
import {
  flushSyncOutboxKeepalive,
  setActiveSyncOutboxUser,
} from "./services/syncOutboxService";
import {
  predictNextScenesFromHistory,
  runLowPriorityScenePrefetch,
} from "./lib/predictiveScenePrefetch";
import {
  fetchNovelAssetMetadata,
  getCachedNovelAssetMetadata,
  getWarmCloudProgressEntry,
  invalidateNovelAssetMetadata,
  predecodeStageTextureAsset,
  preloadCurrentlyReadingBook,
  resolveTopCurrentlyReadingTargets,
} from "./lib/currentlyReadingPreloader";
import { MEMORY_BUDGET } from "./lib/memoryBudget";
import {
  deriveCharacterMood,
  getDialogueAudioTag,
} from "./utils/characterMood";
import { VoiceName } from "./services/ttsService";
import {
  auth,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  googleProvider,
  User,
} from "./firebase";
import {
  migrateLegacyFirestoreAdminDataOnce,
  migrateLegacyFirestoreUserDataOnce,
} from "./services/firestoreMigrationService";
import {
  isAdminUser,
  upsertCurrentUserProfile,
  listRegisteredUsers,
  loadAdminSeenUserIdsLocal,
  saveAdminSeenUserIdsLocal,
  sanitizeAdminSeenUserIds,
  type RegisteredUserProfile,
} from "./services/adminUsersService";
import { LogIn } from "lucide-react";
import {
  syncSettingsToCloud,
  loadSettingsFromCloud,
  UserSettings,
  syncGlobalSettingsToCloud,
  loadGlobalSettingsFromCloud,
  AvailableNovelsFilters,
} from "./services/settingsService";
import {
  uploadMetadata,
} from "./services/imageService";
import {
  saveAllVoiceAssignments,
  loadAllVoiceAssignments,
} from "./services/voiceService";

import {
  deleteImportedNovel,
} from "./services/novelService";

import {
  getLoadedNovelThemes,
  loadNovelThemes,
} from "./lib/thematicBackgroundsLoader";
import {
  resolveSceneBackground,
  sanitizeS3Url,
  getAssignmentsKey,
  resolveCoverImage,
  resolveCoverThumbnail,
  applyCoverCacheVersion,
  mergeAssignmentsForFilter,
} from "./lib/resolutionUtils";
import { generateImage } from "./services/imageService";

const EMPTY_ARRAY: any[] = [];
const EMPTY_OBJECT: any = {};

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  const appRouter = useAppRouter();
  const {
    isMenuOpen,
    setIsMenuOpen,
    isDialogueHidden,
    setIsDialogueHidden,
    isFullscreen,
    setIsFullscreen,
    isSideNotesCollapsed,
    setIsSideNotesCollapsed,
    isShakespearePanelCollapsed,
    setIsShakespearePanelCollapsed,
    readerViewMode,
    setReaderViewMode,
    isDarkMode,
    setIsDarkMode,
    stageTexture,
    stageTextureIntensity,
    changeStageTexture: handleChangeStageTexture,
    changeStageTextureIntensity: handleChangeStageTextureIntensity,
    isChapterMenuOpen,
    setIsChapterMenuOpen,
    isQuickJumpOpen,
    setIsQuickJumpOpen,
    quickJumpInitialQuery,
    setQuickJumpInitialQuery,
    isLibrarySearchOpen,
    setIsLibrarySearchOpen,
    librarySearchInitialQuery,
    setLibrarySearchInitialQuery,
    openVisualNavMenu,
    setOpenVisualNavMenu,
    isNavOpen,
    setIsNavOpen,
    isBookmarksOpen,
    setIsBookmarksOpen,
    bookmarksAnchorEl,
    setBookmarksAnchorEl,
    quoteSharePayload,
    setQuoteSharePayload,
    bookmarksInitialNovelId,
    setBookmarksInitialNovelId,
    activeBookmarkTab,
    setActiveBookmarkTab,
    initialEditingBookmarkItem,
    setInitialEditingBookmarkItem,
    annotationDialogState,
    setAnnotationDialogState,
    isChatOpen,
    setIsChatOpen,
    requestedChatId,
    setRequestedChatId,
    isSettingsOpen,
    setIsSettingsOpen,
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalAnchorEl,
    setAuthModalAnchorEl,
    isCloudSyncModalOpen,
    setIsCloudSyncModalOpen,
    authModalInitialView,
    setAuthModalInitialView,
    isVoiceSettingsOpen,
    setIsVoiceSettingsOpen,
    isPreviewAllVoicesOpen,
    setIsPreviewAllVoicesOpen,
    isCharVoiceSelectorOpen,
    setIsCharVoiceSelectorOpen,
    selectedCharForVoice,
    setSelectedCharForVoice,
    isProgressOpen,
    setIsProgressOpen,
    isRelationshipMapOpen,
    setIsRelationshipMapOpen,
    relationshipMapInitialCharId,
    setRelationshipMapInitialCharId,
    isDramatisPersonaeOpen,
    setIsDramatisPersonaeOpen,
    dramatisPersonaeInitialCharId,
    setDramatisPersonaeInitialCharId,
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
    isImportQueueOpen,
    setIsImportQueueOpen,
    vocabInitialWordId,
    setVocabInitialWordId,
    isBackgroundSelectorOpen,
    setIsBackgroundSelectorOpen,
    isRegenerateModalOpen,
    setIsRegenerateModalOpen,
    spritePromptAddition,
    setSpritePromptAddition,
    isSpriteHistoryOpen,
    setIsSpriteHistoryOpen,
    isImageGeneratorOpen,
    setIsImageGeneratorOpen,
    isCharLoreOpen,
    setIsCharLoreOpen,
    isAdminOpen,
    setIsAdminOpen,
    adminActiveTab,
    setAdminActiveTab,
    adminNovelId,
    setAdminNovelId,
    setIsOfflineLibraryModalOpen,
  } = useUIStore();

  const {
    selectedNovelId,
    setSelectedNovelId,
    novel,
    setNovel,
    isNovelLoading,
    setIsNovelLoading,
    novelLoadError,
    setNovelLoadError,
    novelReloadNonce,
    setNovelReloadNonce,
    bookVersions,
    setBookVersions,
    currentChapterIndex,
    setCurrentChapterIndex,
    currentSceneIndex,
    setCurrentSceneIndex,
    currentDialogueIndex,
    setCurrentDialogueIndex,
    readyReaderViewKey,
    setReadyReaderViewKey,
    progressRefreshKey,
    setProgressRefreshKey,
    jumpRequestNonce,
    setJumpRequestNonce,
    history,
    setHistory,
    errorMessage,
    setErrorMessage,
    pinnedNovelIds,
    setPinnedNovelIds,
    currentlyReadingNovelIds,
    setCurrentlyReadingNovelIds,
    currentlyReadingDismissedIds,
    setCurrentlyReadingDismissedIds,
    currentlyReadingInitialized,
    setCurrentlyReadingInitialized,
    wantToReadNovelIds,
    setWantToReadNovelIds,
    isAudioEnabled,
    setIsAudioEnabled,
    isAudioLoading,
    setIsAudioLoading,
    isAudioStarting,
    setIsAudioStarting,
    isElevenLabsActive,
    setIsElevenLabsActive,
    isCacheActive,
    setIsCacheActive,
    isAudioPlaying,
    setIsAudioPlaying,
    isAutoAdvancePending,
    setIsAutoAdvancePending,
    isAudioPaused,
    setIsAudioPaused,
    isImmersiveReaderEnabled,
    setIsImmersiveReaderEnabled,
    isVariableNarrationPacing,
    setIsVariableNarrationPacing,
    readerTypography,
    setReaderTypography,
    isVisualSilentPlaying,
    setIsVisualSilentPlaying,
    isScenePaused,
    setIsScenePaused,
    isManualPaused,
    setIsManualPaused,
    readingSpeed,
    setReadingSpeed,
    isAutoAdvance,
    setIsAutoAdvance,
    autoAdvanceDelay,
    setAutoAdvanceDelay,
    voiceIdOverrides,
    setVoiceIdOverrides,
    voiceOverrides,
    setVoiceOverrides,
    elevenLabsVoices,
    setElevenLabsVoices,
    isFetchingVoices,
    setIsFetchingVoices,
  } = useReaderStore();

  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoPreloading, setIsVideoPreloading] = useState(false);
  const [videoPreloadPercent, setVideoPreloadPercent] = useState(0);
  const [preloadedVideoUrl, setPreloadedVideoUrl] = useState<string | null>(
    null,
  );

  const [selectedText, setSelectedText] = useState("");
  const [selectionAnchorRect, setSelectionAnchorRect] =
    useState<SelectionAnchorRect | null>(null);
  const [selectionPrecedingText, setSelectionPrecedingText] = useState("");
  const [dismissedCharPopupKey, setDismissedCharPopupKey] = useState<
    string | null
  >(null);
  const [dismissedDefPopupKey, setDismissedDefPopupKey] = useState<
    string | null
  >(null);
  const [isSelectingInProgress, setIsSelectingInProgress] = useState(false);
  const isMouseSelectingRef = useRef(false);
  const [charOverrideId, setCharOverrideId] = useState<string | null>(null);
  const [companionPosition, setCompanionPosition] = useState<{
    x: number;
    y: number;
    placement: "above" | "below";
  }>({ x: 0, y: 0, placement: "above" });
  const [touchSelectionRange, setTouchSelectionRange] =
    useState<TextOffsetRange | null>(null);
  const [stackedActiveSelection, setStackedActiveSelection] = useState<{
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    start: number;
    end: number;
  } | null>(null);
  const stackedActiveSelectionRef = useRef(stackedActiveSelection);
  stackedActiveSelectionRef.current = stackedActiveSelection;
  const [touchHandleCoords, setTouchHandleCoords] =
    useState<SelectionHandleCoords | null>(null);
  const [isTouchInputMode, setIsTouchInputMode] = useState(false);
  const [recentlyAppliedHighlight, setRecentlyAppliedHighlight] = useState<{
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    text: string;
    appliedAt: number;
  } | null>(null);
  const recentlyAppliedTimerRef = useRef<number | null>(null);
  const [selectionSweepRects, setSelectionSweepRects] = useState<
    Array<{
      left: number;
      top: number;
      width: number;
      height: number;
      key: string;
    }>
  >([]);
  const selectionSweepTimerRef = useRef<number | null>(null);
  const lastSelectionSweepRef = useRef<{ sig: string; at: number }>({
    sig: "",
    at: 0,
  });
  const dialogueAdvanceTimerRef = useRef<number | null>(null);
  const lastTouchTapRef = useRef<{ x: number; y: number; at: number } | null>(
    null,
  );
  const [pendingCompanionQuery, setPendingCompanionQuery] = useState<
    (PendingCompanionQuery & { pageKey: string }) | null
  >(null);
  const highlightsRef = useRef<Highlight[]>([]);
  const pendingChapterBookmarkKeysRef = useRef<Set<string>>(new Set());
  const visualNavDismissedAtRef = useRef<number>(0);
  const pendingJumpRef = useRef<{
    novelId: string;
    version?: BookVersion;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    chapterTitle?: string;
    sceneTitle?: string;
    matchText?: string;
    highlightId?: string;
  } | null>(null);
  const skipProgressRestoreNovelRef = useRef<string | null>(null);
  const pendingAutoStartRef = useRef<{
    novelId: string;
    version: BookVersion;
  } | null>(null);

  useLayoutEffect(() => {
    (window as Window & { __dismissColdSplash?: () => void }).__dismissColdSplash?.();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("readerViewMode_v2", readerViewMode);
    } catch {}
  }, [readerViewMode]);
  const selectionLocationRef = useRef<{
    chapterIndex?: number;
    sceneIndex?: number;
    dialogueIndex: number;
  } | null>(null);
  const [ambientSnapshot, setAmbientSnapshot] = useState<SoundscapeSnapshot>(() =>
    soundscapeEngine.getSnapshot(),
  );
  const ambientSoundscape = ambientSnapshot.type;
  const ambientVolume = ambientSnapshot.volume;

  useEffect(() => {
    return soundscapeEngine.subscribeSnapshot((next) => {
      setAmbientSnapshot(next);
    });
  }, []);

  const cycleSoundscape = useCallback(() => {
    const idx = SOUNDSCAPE_ORDER.indexOf(ambientSoundscape);
    const next = SOUNDSCAPE_ORDER[(idx + 1) % SOUNDSCAPE_ORDER.length];
    soundscapeEngine.setSoundscape(next);
  }, [ambientSoundscape]);


  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const root = document.documentElement as HTMLElement & {
          webkitRequestFullscreen?: () => Promise<void>;
          msRequestFullscreen?: () => Promise<void>;
        };
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        } else if (root.msRequestFullscreen) {
          await root.msRequestFullscreen();
        }
      } else {
        const doc = document as Document & {
          webkitExitFullscreen?: () => Promise<void>;
          msExitFullscreen?: () => Promise<void>;
        };
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (doc.msExitFullscreen) {
          await doc.msExitFullscreen();
        }
      }
    } catch (err) {
      console.warn("Fullscreen toggle failed or not permitted:", err);
    }
  }, []);
  const [landingModalNovel, setLandingModalNovel] = useState<Novel | null>(null);
  const [landingModalSprites, setLandingModalSprites] = useState<
    Record<string, string>
  >({});
  const [vocabHoverState, setVocabHoverState] =
    useState<VocabHoverWindowState | null>(null);
  const vocabHoverReqIdRef = useRef(0);
  const vocabHoverDismissedAtRef = useRef(0);
  const vocabHoverRetryRef = useRef<(() => void) | null>(null);
  const vocabHoverTargetRef = useRef<{
    novelId: string;
    version: BookVersion;
  } | null>(null);
  const [selectionDefState, setSelectionDefState] = useState<
    (VocabHoverWindowState & { key: string }) | null
  >(null);
  const selectionDefStateRef = useRef(selectionDefState);
  selectionDefStateRef.current = selectionDefState;
  const selectionDefReqIdRef = useRef(0);
  const selectionDefRetryRef = useRef<(() => void) | null>(null);
  const [vocabSummary, setVocabSummary] = useState<{
    total: number;
    mastered: number;
    saved: number;
  } | null>(null);
  const [readerVocabEntries, setReaderVocabEntries] = useState<VocabEntry[]>([]);
  const [hoveredVocabTooltip, setHoveredVocabTooltip] = useState<{
    entry: VocabEntry;
    anchorRect: SelectionAnchorRect;
  } | null>(null);
  const hoverVocabTimerRef = useRef<number | null>(null);
  const hoveredVocabElementRef = useRef<HTMLElement | null>(null);
  const currentDialogueTextRef = useRef<string>("");
  const {
    maximizedMap: maximizedInlineModals,
    toggleMaximize: toggleInlineModalMaximize,
  } = useModalMaximizeMap([
    "imageGenerator",
    "voiceSettings",
    "settings",
    "regeneratePortrait",
    "spriteHistory",
    "charLore",
    "nav",
    "admin",
  ] as const);
  const [user, setUser] = useState<User | null>(null);
  const [allS3Assets, setAllS3Assets] = useState<
    { key: string; url: string }[]
  >([]);
  const [assetVersion, setAssetVersion] = useState(Date.now());
  const [mainImageRefreshKey, setMainImageRefreshKey] = useState(Date.now());
  const lastMainRefreshKeyRef = useRef(mainImageRefreshKey);
  const [displayedStageBg, setDisplayedStageBg] = useState<{
    key: string;
    url: string;
  } | null>(null);
  const [stageBgAspectRatio, setStageBgAspectRatio] = useState<number>(16 / 9);
  const cachedBackgroundUrl = displayedStageBg?.url || "";
  const stageBgUrlCacheRef = useRef<Map<string, string>>(new Map());
  const ownedStageBgUrlsRef = useRef<Set<string>>(new Set());
  const decodedStageBgRef = useRef<Set<string>>(new Set());
  const lastStageBgNovelIdRef = useRef<string | null>(null);
  const revokeTimersRef = useRef<number[]>([]);
  const landingScrollYRef = useRef<number>(0);

  const activeReaderVersion: BookVersion =
    (selectedNovelId && bookVersions[selectedNovelId]) ||
    novel?.version ||
    "unabridged";

  const hasActiveReaderScene = Boolean(
    selectedNovelId &&
      novel &&
      novel.metadata?.id === selectedNovelId &&
      !isNovelLoading &&
      !isMenuOpen &&
      !isVideoPlaying &&
      !isVideoPreloading &&
      !isAdminOpen &&
      novel.chapters?.[currentChapterIndex]?.scenes?.[currentSceneIndex],
  );

  const readerViewSessionKey = hasActiveReaderScene
    ? `${selectedNovelId}:${activeReaderVersion}:${readerViewMode}`
    : "";
  const readerViewSessionKeyRef = useRef<string>(readerViewSessionKey);
  readerViewSessionKeyRef.current = readerViewSessionKey;

  const isReaderViewReady = Boolean(
    readerViewSessionKey && readyReaderViewKey === readerViewSessionKey,
  );
  const isReaderViewReadyRef = useRef<boolean>(isReaderViewReady);
  isReaderViewReadyRef.current = isReaderViewReady;

  const markReaderViewReady = useCallback(() => {
    const key = readerViewSessionKeyRef.current;
    if (!key) return;
    isReaderViewReadyRef.current = true;
    setReadyReaderViewKey((prev) => (prev === key ? prev : key));
  }, [setReadyReaderViewKey]);

  useEffect(() => {
    if (!readerViewSessionKey) {
      setReadyReaderViewKey("");
    }
  }, [readerViewSessionKey, setReadyReaderViewKey]);

  const isReaderActive = Boolean(hasActiveReaderScene && isReaderViewReady);

  useEffect(() => {
    soundscapeEngine.setBookContext(novel?.metadata ?? null);
  }, [novel?.metadata]);

  useEffect(() => {
    soundscapeEngine.setPlaybackAllowed(isReaderActive);
    if (isReaderActive) {
      preloadTop10kCommonWords();
    }
  }, [isReaderActive]);

  useEffect(() => {
    return () => {
      soundscapeEngine.setPlaybackAllowed(false);
    };
  }, []);

  const currentlyReadingNovelIdsRef = useRef<string[]>(currentlyReadingNovelIds);
  currentlyReadingNovelIdsRef.current = currentlyReadingNovelIds;

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [bookChats, setBookChats] = useState<BookChatSession[]>([]);

  const {
    allMetadata,
    setAllMetadata,
    isCatalogLoading,
    hasLoadedFullCatalog,
    archivedNovelIds,
    visibleLibraryMetadata,
    availableNovelsFilters,
    handleChangeAvailableNovelsFilters,
    syncAvailableNovelsFiltersForUser,
    applyCloudAvailableNovelsFilters,
    themesReadyVersion,
    setThemesReadyVersion,
    coverRefreshVersion,
    activeTitleMetadata,
    activeTitleGenres,
    handleBookArchiveChanged,
    handleRefreshLibrary,
    handleCoverUpdated,
    handleMetadataUpdated,
  } = useCatalogState({
    user,
    selectedNovelId,
    setSelectedNovelId,
    novel,
    setNovel,
    currentlyReadingNovelIdsRef,
    setPinnedNovelIds,
    setCurrentlyReadingNovelIds,
    setCurrentlyReadingInitialized,
    setCurrentlyReadingDismissedIds,
    setWantToReadNovelIds,
    setBookmarks,
    setHighlights,
    setProgressRefreshKey,
    setAssetVersion,
  });

  const {
    userRef,
    isAdmin,
    isAuthResolved,
    isGlobalSettingsLoaded,
    registeredUsers,
    newDetectedUsers,
    pinnedElevenLabsVoices,
    elevenLabsVoiceTags,
    refreshRegisteredUsers,
    handleLogin,
    handleManageAccount,
    handleLogout,
    handleRefreshProgress,
    handleSyncAllCloudData,
    handleDismissNewUserAlert,
    handleViewNewUserHistory,
  } = useAuthAndCloudSync({
    user,
    setUser,
    allMetadata,
    availableNovelsFilters,
    syncAvailableNovelsFiltersForUser,
    applyCloudAvailableNovelsFilters,
    bookmarks,
    setBookmarks,
    highlights,
    setHighlights,
    bookChats,
    setBookChats,
    pendingJumpRef,
    skipProgressRestoreNovelRef,
    ambientSoundscape,
    ambientVolume,
  });

  const shouldRestoreAdminPanelRef = useRef<boolean>(readStoredAdminPanelOpen());
  const hasRestoredAdminPanelRef = useRef<boolean>(false);
  const wasAdminRef = useRef<boolean>(false);

  useEffect(() => {
    if (isAdmin) {
      wasAdminRef.current = true;
      if (
        shouldRestoreAdminPanelRef.current &&
        !hasRestoredAdminPanelRef.current
      ) {
        hasRestoredAdminPanelRef.current = true;
        setIsAdminOpen(true);
      }
    } else if (wasAdminRef.current) {
      wasAdminRef.current = false;
      setIsAdminOpen(false);
    }
  }, [isAdmin, setIsAdminOpen]);

  useEffect(() => {
    if (!hasLoadedFullCatalog || allMetadata.length === 0) return;
    if (!allMetadata.some((m) => m.id === adminNovelId)) {
      setAdminNovelId(allMetadata[0].id);
    }
  }, [hasLoadedFullCatalog, allMetadata, adminNovelId, setAdminNovelId]);

  const {
    isReadingPaused,
    isAudioNarrating,
    isAudioNarratingRef,
    isReadingPausedRef,
    getCurrentNovelSessionSeconds,
    finalizeActiveReadingSession,
    markReadingPageAdvanced,
    ensureActiveReadingSession,
    notifyReadingSessionLifecycle,
  } = useReadingSessionTracker({
    user,
    currentDialogueTextRef,
  });

  const [exitReadingShelfNovel, setExitReadingShelfNovel] = useState<NovelMetadata | null>(null);
  const [adminEditDialogueTarget, setAdminEditDialogueTarget] =
    useState<AdminEditDialogueTarget | null>(null);
  const [pendingAdminEditsByScope, setPendingAdminEditsByScope] = useState<
    Record<string, Record<string, PendingAdminDialogueEdit>>
  >({});
  const [isCommittingAdminEdits, setIsCommittingAdminEdits] = useState(false);
  const [adminCommitError, setAdminCommitError] = useState<string | null>(null);
  const [adminCommitSuccessMsg, setAdminCommitSuccessMsg] = useState<string | null>(
    null,
  );
  const pendingAfterExitShelfRef = useRef<(() => void) | null>(null);
  const suppressNextExitShelfPromptRef = useRef(false);
  const [isNavigatingToLanding, setIsNavigatingToLanding] = useState(false);
  const [isLandingTransitionPending, startLandingTransition] = useTransition();
  const landingNavRafRef = useRef<number | null>(null);
  const prevReadingStateRef = useRef<{ novelId: string | null; inReader: boolean }>({
    novelId: null,
    inReader: false,
  });

  useEffect(() => {
    return () => {
      if (landingNavRafRef.current !== null) {
        cancelAnimationFrame(landingNavRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const nowInReader = Boolean(selectedNovelId && !isMenuOpen);
    const prev = prevReadingStateRef.current;
    if (prev.inReader && prev.novelId && (!nowInReader || prev.novelId !== selectedNovelId)) {
      if (suppressNextExitShelfPromptRef.current) {
        suppressNextExitShelfPromptRef.current = false;
      } else if (getPromptOnExitReading()) {
        const exitedNovel =
          allMetadata.find((m) => m.id === prev.novelId) ||
          (novel?.metadata?.id === prev.novelId ? novel.metadata : null);
        if (exitedNovel) {
          setExitReadingShelfNovel(exitedNovel);
        }
      }
    }
    prevReadingStateRef.current = { novelId: selectedNovelId, inReader: nowInReader };
  }, [selectedNovelId, isMenuOpen, allMetadata, novel]);

  useEffect(() => {
    if (!selectedNovelId) return;
    recordBookInterest(selectedNovelId, isMenuOpen ? "title-open" : "reading-open");
  }, [selectedNovelId, isMenuOpen]);

  const { readPages, totalPages: novelTotalPages, completionPercent } = useMemo(() => {
    if (!selectedNovelId || !isMenuOpen) {
      return { readPages: 0, totalPages: 0, completionPercent: 0 };
    }
    const isCurrentNovelLoaded = Boolean(
      novel && novel.metadata?.id === selectedNovelId,
    );
    const metaForVersion =
      (isCurrentNovelLoaded ? novel?.metadata : undefined) ||
      allMetadata.find((m) => m.id === selectedNovelId) ||
      NOVELS_METADATA.find((m) => m.id === selectedNovelId);
    const rawVersion: BookVersion =
      bookVersions[selectedNovelId] ||
      (isCurrentNovelLoaded ? novel?.version : undefined) ||
      "unabridged";
    const version: BookVersion =
      metaForVersion?.allowedVersions &&
      !metaForVersion.allowedVersions.includes(rawVersion)
        ? metaForVersion.allowedVersions[0]
        : rawVersion;

    const defaultSegmentTotal = getNovelDefaultTotalPages(selectedNovelId, version);
    const catalogBookPages = getNovelBookPageCount(selectedNovelId, version);
    const progress = getProgress(selectedNovelId, version);

    if (!isCurrentNovelLoaded || !novel) {
      const hasValidSummary = isValidProgressSummary(
        progress.summary,
        progress,
        selectedNovelId,
        version,
      );
      if (
        hasValidSummary &&
        typeof progress.summary.totalBookPages === "number" &&
        progress.summary.totalBookPages > 0
      ) {
        return {
          readPages: progress.summary.readBookPages ?? 0,
          totalPages: progress.summary.totalBookPages,
          completionPercent: progress.summary.percent,
        };
      }
      let localRead = 0;
      for (const maxReached of Object.values(progress.sceneProgress || {})) {
        if (typeof maxReached === "number" && maxReached >= 0) {
          localRead += maxReached + 1;
        }
      }
      const clampedSegmentRead =
        defaultSegmentTotal > 0 ? Math.min(defaultSegmentTotal, localRead) : localRead;
      const pct =
        hasValidSummary && typeof progress.summary.percent === "number"
          ? progress.summary.percent
          : defaultSegmentTotal > 0
            ? Math.min(100, Math.round((clampedSegmentRead / defaultSegmentTotal) * 100))
            : 0;
      const estimatedReadPages =
        catalogBookPages > 0 && defaultSegmentTotal > 0
          ? pct >= 100
            ? catalogBookPages
            : Math.min(
                catalogBookPages,
                Math.round((clampedSegmentRead / defaultSegmentTotal) * catalogBookPages),
              )
          : 0;
      return {
        readPages: estimatedReadPages,
        totalPages: catalogBookPages,
        completionPercent: pct,
      };
    }

    let totalSegments = 0;
    let readSegments = 0;
    let totalWords = 0;
    let readWords = 0;

    novel.chapters?.forEach((chapter, chIdx) => {
      chapter.scenes?.forEach((scene: any, scIdx: number) => {
        const dialogue = Array.isArray(scene?.dialogue) ? scene.dialogue : [];
        const sceneLen = dialogue.length;
        totalSegments += sceneLen;
        let sceneWords = 0;
        for (let dIdx = 0; dIdx < sceneLen; dIdx++) {
          sceneWords += countWords(dialogue[dIdx]?.text || "");
        }
        totalWords += sceneWords;
        const key = `${chIdx}:${scIdx}`;
        const maxReached = progress.sceneProgress[key];
        if (maxReached !== undefined) {
          const reachedCount = Math.min(sceneLen, maxReached + 1);
          readSegments += reachedCount;
          if (reachedCount >= sceneLen) {
            readWords += sceneWords;
          } else {
            for (let dIdx = 0; dIdx < reachedCount; dIdx++) {
              readWords += countWords(dialogue[dIdx]?.text || "");
            }
          }
        }
      });
    });

    const isFullyRead = totalSegments > 0 && readSegments >= totalSegments;
    const resolvedTotalBookPages =
      totalWords > 0
        ? Math.max(1, Math.round(totalWords / WORDS_PER_PAGE))
        : catalogBookPages;
    const resolvedReadBookPages = isFullyRead
      ? resolvedTotalBookPages
      : Math.min(
          resolvedTotalBookPages,
          Math.max(0, Math.round(readWords / WORDS_PER_PAGE)),
        );
    const pct = isFullyRead
      ? 100
      : totalWords > 0
        ? Math.min(100, Math.round((readWords / totalWords) * 100))
        : getBookCompletion(selectedNovelId, novel.chapters, version);

    return {
      readPages: resolvedReadBookPages,
      totalPages: resolvedTotalBookPages,
      completionPercent: pct,
    };
  }, [selectedNovelId, novel, allMetadata, bookVersions, isMenuOpen, progressRefreshKey]);

  const isActiveNovelLoaded = Boolean(
    selectedNovelId &&
      novel &&
      novel.metadata?.id === selectedNovelId &&
      !isNovelLoading,
  );

  const activeCloudSyncRef = useRef<{
    key: string;
    promise: Promise<Awaited<ReturnType<typeof loadProgressFromCloud>>>;
    settled: boolean;
    result: Awaited<ReturnType<typeof loadProgressFromCloud>>;
  } | null>(null);

  const assetFilter = selectedNovelId
    ? bookVersions[selectedNovelId] || "unabridged"
    : "unabridged";

  const reindexAssignments = useCallback(
    async (novelId: string) => {
      if (!novelId) return;
      if (!isAdminUser(userRef.current || auth.currentUser)) return;
      try {
        console.log(`[AssetManager] Reindexing assignments for ${novelId}...`);

        const res = await fetch(`/api/s3/reindex`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelId, assetFilter }),
        });
        if (res.status === 401 || res.status === 403) return;
        if (!res.ok) {
          console.warn(
            `[AssetManager] Reindexing returned HTTP ${res.status} for ${novelId}`,
          );
          return;
        }

        console.log(
          `[AssetManager] Assignments reindexed successfully for ${novelId}`,
        );
      } catch (err) {
        console.warn("[AssetManager] Reindexing skipped:", err);
      }
    },
    [assetFilter],
  );

  const chapters = useMemo(() => novel?.chapters || EMPTY_ARRAY, [novel]);
  const { t, language, translateBookText } = useLanguage();
  const trNovel = useNovelOutlineTranslation({
    metadata: activeTitleMetadata,
    chapters: isActiveNovelLoaded ? chapters : undefined,
    currentChapterIndex,
    enabled: Boolean(selectedNovelId),
    includeAllChapters: false,
  });
  const { totalBookDialogues, currentAbsoluteDialogueIndex } = useMemo(() => {
    if (!chapters || chapters.length === 0)
      return { totalBookDialogues: 0, currentAbsoluteDialogueIndex: 0 };

    let total = 0;
    let currentAbs = 0;

    for (let chIdx = 0; chIdx < chapters.length; chIdx++) {
      const ch = chapters[chIdx];
      for (let scIdx = 0; scIdx < ch.scenes.length; scIdx++) {
        const sc = ch.scenes[scIdx];
        const dialogueCount = sc.dialogue.length;

        if (chIdx < currentChapterIndex) {
          currentAbs += dialogueCount;
        } else if (chIdx === currentChapterIndex) {
          if (scIdx < currentSceneIndex) {
            currentAbs += dialogueCount;
          } else if (scIdx === currentSceneIndex) {
            currentAbs += currentDialogueIndex;
          }
        }
        total += dialogueCount;
      }
    }

    return {
      totalBookDialogues: total,
      currentAbsoluteDialogueIndex: currentAbs,
    };
  }, [chapters, currentChapterIndex, currentSceneIndex, currentDialogueIndex]);
  const characters = useMemo(() => novel?.characters || EMPTY_OBJECT, [novel]);

  const toggleCharLore = useCallback(
    (e?: React.MouseEvent | React.PointerEvent) => {
      if (e) e.stopPropagation();
      setIsCharLoreOpen((prev) => !prev);
    },
    [],
  );


  const lastLoadedNovelIdRef = useRef<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    const loadNovel = async () => {
      if (selectedNovelId) {
        if (!getLoadedNovelThemes()) {
          void loadNovelThemes().then(() => {
            setThemesReadyVersion((v) => v + 1);
          });
        }
        const isSwitchingVersion =
          lastLoadedNovelIdRef.current === selectedNovelId;

        setNovelLoadError(null);
        localStorage.setItem("selectedNovelId", selectedNovelId);
        const metadata = allMetadata.find((m) => m.id === selectedNovelId);
        const pendingForAllowed = pendingJumpRef.current;
        const pendingAutoStart = pendingAutoStartRef.current;
        let version =
          (pendingForAllowed?.novelId === selectedNovelId && pendingForAllowed.version) ||
          (pendingAutoStart?.novelId === selectedNovelId && pendingAutoStart.version) ||
          bookVersions[selectedNovelId] ||
          "unabridged";

        // Respect allowedVersions if defined
        if (
          metadata?.allowedVersions &&
          !metadata.allowedVersions.includes(version as BookVersion)
        ) {
          const newVersion = metadata.allowedVersions[0];
          setBookVersions((prev) => ({
            ...prev,
            [selectedNovelId]: newVersion,
          }));
          return; // Let the effect re-run with the new version
        }

        const cachedNovel = getCachedNovelData(
          selectedNovelId,
          version as BookVersion,
        );
        const cachedAssetMeta = getCachedNovelAssetMetadata(selectedNovelId);

        if (!isSwitchingVersion && !cachedNovel) {
          setIsNovelLoading(true);
        }

        // Hydrate warm preloaded asset metadata synchronously when available so opening
        // a preloaded book avoids a flash of unstyled/fallback visuals before loadAssets runs.
        if (!isSwitchingVersion) {
          if (cachedAssetMeta) {
            const merged = cachedAssetMeta.rawAssignments
              ? mergeAssignmentsForFilter(
                  cachedAssetMeta.rawAssignments,
                  version as BookVersion,
                )
              : { pages: {}, scenes: {}, chapters: {}, backgrounds: {} };
            setGlobalBackgroundOverrides(merged.backgrounds);
            setGlobalSceneImageOverrides(merged.scenes);
            setGlobalPageImageOverrides(merged.pages);
            setGlobalChapterImageOverrides(merged.chapters);
            setPageBackgroundHistory({});
            setAllS3Assets(cachedAssetMeta.s3Items);
            setGeneratedSprites({
              ...cachedAssetMeta.assignmentSprites,
              ...cachedAssetMeta.s3Sprites,
            });
            setSpriteHistory({});
            setVoiceIdOverrides(cachedAssetMeta.voiceIdOverrides);
          } else {
            setGlobalSceneImageOverrides({});
            setGlobalChapterImageOverrides({});
            setGlobalPageImageOverrides({});
            setGlobalBackgroundOverrides({});
            setPageBackgroundHistory({});
            setGeneratedSprites({});
            setSpriteHistory({});
            setVoiceIdOverrides({});
          }
        }

        try {
          const pendingJumpBeforeLoad = pendingJumpRef.current;
          const isJumpingBeforeLoad = Boolean(
            pendingJumpBeforeLoad &&
              pendingJumpBeforeLoad.novelId === selectedNovelId,
          );
          const effectiveUid = userRef.current?.uid || auth.currentUser?.uid;

          // Reuse warm cloud progress sync from library preloader when fresh,
          // otherwise kick off cloud sync in the background without blocking novel open.
          let cloudSyncEntry: {
            key: string;
            promise: Promise<Awaited<ReturnType<typeof loadProgressFromCloud>>>;
            settled: boolean;
            result: Awaited<ReturnType<typeof loadProgressFromCloud>>;
          } | null = null;

          if (!isJumpingBeforeLoad && effectiveUid) {
            const syncKey = `${effectiveUid}:${selectedNovelId}:${version}`;
            const warmEntry = getWarmCloudProgressEntry(
              effectiveUid,
              selectedNovelId,
              version as BookVersion,
            );
            if (warmEntry) {
              cloudSyncEntry = warmEntry;
              activeCloudSyncRef.current = warmEntry;
            } else {
              const promise = loadProgressFromCloud(
                effectiveUid,
                selectedNovelId,
                version,
                { timeoutMs: 4000 },
              ).catch(() => null);
              cloudSyncEntry = {
                key: syncKey,
                promise,
                settled: false,
                result: null,
              };
              activeCloudSyncRef.current = cloudSyncEntry;
              void promise.then((synced) => {
                if (cloudSyncEntry) {
                  cloudSyncEntry.settled = true;
                  cloudSyncEntry.result = synced;
                }
              });
            }
          } else {
            activeCloudSyncRef.current = null;
          }

          const data =
            cachedNovel ||
            (await getNovelData(selectedNovelId, version as BookVersion));
          if (isCancelled || !data) return;

          lastLoadedNovelIdRef.current = selectedNovelId;

          // Force a reload of visual assets only when loading a new novel
          if (!isSwitchingVersion) {
            setAssetVersion(Date.now());
          }

          const applySafePosition = (
            rawPos: { chapterIndex: number; sceneIndex: number; dialogueIndex: number } | undefined,
          ) => {
            if (rawPos && data.chapters.length > 0) {
              const safeCh = Math.max(
                0,
                Math.min(rawPos.chapterIndex, data.chapters.length - 1),
              );
              const scenes = data.chapters[safeCh]?.scenes || [];
              const safeSc =
                scenes.length > 0
                  ? Math.max(0, Math.min(rawPos.sceneIndex, scenes.length - 1))
                  : 0;
              const dialogues = scenes[safeSc]?.dialogue || [];
              const safeDlg =
                dialogues.length > 0
                  ? Math.max(
                      0,
                      Math.min(rawPos.dialogueIndex, dialogues.length - 1),
                    )
                  : 0;
              setCurrentChapterIndex(safeCh);
              setCurrentSceneIndex(safeSc);
              setCurrentDialogueIndex(safeDlg);
            } else {
              setCurrentChapterIndex(0);
              setCurrentSceneIndex(0);
              setCurrentDialogueIndex(0);
            }
          };

          const pendingJump = pendingJumpRef.current;
          const isJumpingHere = Boolean(pendingJump && pendingJump.novelId === selectedNovelId);
          const alreadySyncedCloudProgress = cloudSyncEntry?.settled
            ? cloudSyncEntry.result
            : null;

          if (isJumpingHere && pendingJump) {
            const resolved = resolveJumpCoordinates(data, pendingJump);

            // For older bookmarks/highlights saved without `version`, if the passage wasn't found
            // in the active edition, check if the alternate edition contains the exact passage.
            if (!resolved.matchedText && pendingJump.matchText && !pendingJump.version) {
              const altVersion: BookVersion =
                version === "abridged" ? "unabridged" : "abridged";
              const isAltAllowed =
                !metadata?.allowedVersions ||
                metadata.allowedVersions.includes(altVersion);
              if (isAltAllowed) {
                const altData = await getNovelData(selectedNovelId, altVersion);
                if (isCancelled) return;
                if (altData) {
                  const altResolved = resolveJumpCoordinates(altData, pendingJump);
                  if (altResolved.matchedText) {
                    pendingJumpRef.current = {
                      ...pendingJump,
                      version: altVersion,
                    };
                    setBookVersions((prev) => ({
                      ...prev,
                      [selectedNovelId]: altVersion,
                    }));
                    return; // Effect will re-run cleanly for altVersion
                  }
                }
              }
            }

            setCurrentChapterIndex(resolved.chapterIndex);
            setCurrentSceneIndex(resolved.sceneIndex);
            setCurrentDialogueIndex(resolved.dialogueIndex);
            setJumpRequestNonce((n) => n + 1);
            if (pendingJump.highlightId) {
              const targetHl = highlightsRef.current.find(
                (h) => h.id === pendingJump.highlightId,
              );
              if (targetHl) {
                const resolvedCh = data.chapters?.[resolved.chapterIndex];
                const resolvedSc = resolvedCh?.scenes?.[resolved.sceneIndex];
                const needsHeal =
                  targetHl.chapterIndex !== resolved.chapterIndex ||
                  targetHl.sceneIndex !== resolved.sceneIndex ||
                  targetHl.dialogueIndex !== resolved.dialogueIndex ||
                  (targetHl.version && targetHl.version !== version);
                if (needsHeal) {
                  const healed: Highlight = {
                    ...targetHl,
                    version,
                    chapterIndex: resolved.chapterIndex,
                    sceneIndex: resolved.sceneIndex,
                    dialogueIndex: resolved.dialogueIndex,
                    chapterTitle: resolvedCh?.title || targetHl.chapterTitle,
                    sceneTitle: resolvedSc?.title || targetHl.sceneTitle,
                  };
                  setHighlights((prev) =>
                    prev.map((h) => (h.id === healed.id ? healed : h)),
                  );
                  void saveHighlight(healed, user?.uid).catch(() => {});
                }
                if (
                  targetHl.aiInsight?.trim() ||
                  targetHl.source === "companion" ||
                  targetHl.note?.trim() ||
                  (targetHl.tags && targetHl.tags.length > 0)
                ) {
                  setIsSideNotesCollapsed(false);
                }
                triggerAppliedHighlightAnimation(
                  resolved.chapterIndex,
                  resolved.sceneIndex,
                  resolved.dialogueIndex,
                  targetHl.text,
                );
              }
            }
            pendingJumpRef.current = null;
          } else {
            // Set indices immediately from synced cloud (if already resolved) or local progress
            const resolvedProgress =
              alreadySyncedCloudProgress || getProgress(selectedNovelId, version);
            applySafePosition(resolvedProgress?.lastPosition);

            // If cloud sync is still in flight, reconcile smoothly when it completes
            // without blocking the title page or interrupting active reading.
            if (cloudSyncEntry && !cloudSyncEntry.settled) {
              void cloudSyncEntry.promise.then((syncedCloudProgress) => {
                if (isCancelled || !syncedCloudProgress) return;
                setProgressRefreshKey((prev) => prev + 1);
                if (
                  isMenuOpenRef.current &&
                  lastLoadedNovelIdRef.current === selectedNovelId &&
                  syncedCloudProgress.lastPosition
                ) {
                  applySafePosition(syncedCloudProgress.lastPosition);
                }
              });
            }
          }

          setNovel(data);

          const isAutoStartingHere = Boolean(
            pendingAutoStartRef.current &&
              pendingAutoStartRef.current.novelId === selectedNovelId,
          );
          if (isAutoStartingHere) {
            pendingAutoStartRef.current = null;
            const autoProgress =
              alreadySyncedCloudProgress || getProgress(selectedNovelId, version);
            const atVeryBeginning =
              !autoProgress?.lastPosition ||
              (autoProgress.lastPosition.chapterIndex === 0 &&
                autoProgress.lastPosition.sceneIndex === 0 &&
                autoProgress.lastPosition.dialogueIndex === 0);

            if (data.metadata?.videoIntro && atVeryBeginning) {
              const videoUrl = data.metadata.videoIntro;
              const cachedVideo = await getFromCache("videos", videoUrl).catch(
                () => null,
              );
              if (isCancelled) return;
              if (cachedVideo) {
                setPreloadedVideoUrl(URL.createObjectURL(cachedVideo));
              } else {
                setPreloadedVideoUrl(null);
              }
              setIsVideoPlaying(true);
              setIsMenuOpen(true);
            } else {
              setIsMenuOpen(false);
            }
          } else {
            setIsMenuOpen(!isJumpingHere); // Keep reader open directly when jumping to bookmark/highlight
          }
        } catch (error) {
          if (isCancelled || isWindowUnloading()) {
            return;
          }
          if (error instanceof OfflineBookUnavailableError) {
            setNovelLoadError(error.message);
          } else {
            const isTransientNetworkError =
              error instanceof TypeError ||
              (error instanceof Error && /Failed to fetch|Load failed|NetworkError/i.test(error.message));
            if (isTransientNetworkError) {
              console.warn("Temporary network interruption while loading novel:", error);
              setNovelLoadError("Connection interrupted while loading this book. Please try again.");
            } else {
              console.error("Failed to load novel:", error);
              setNovelLoadError("Unable to load this book right now. Please try again.");
            }
          }
        } finally {
          if (!isCancelled) {
            setIsNovelLoading(false);
          }
        }
      } else {
        lastLoadedNovelIdRef.current = null;
        localStorage.removeItem("selectedNovelId");
        setNovelLoadError(null);
        setNovel(null);
      }
    };
    loadNovel();

    return () => {
      isCancelled = true;
    };
  }, [selectedNovelId, bookVersions, resolveJumpCoordinates, novelReloadNonce]);

  useEffect(() => {
    localStorage.setItem("bookVersions", JSON.stringify(bookVersions));
  }, [bookVersions]);

  useEffect(() => {
    localStorage.setItem("pinnedNovelIds", JSON.stringify(pinnedNovelIds));
  }, [pinnedNovelIds]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "currentlyReadingNovelIds",
        JSON.stringify(currentlyReadingNovelIds),
      );
    } catch {
      // Ignore storage write errors
    }
  }, [currentlyReadingNovelIds]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "currentlyReadingDismissedIds",
        JSON.stringify(currentlyReadingDismissedIds),
      );
    } catch {
      // Ignore storage write errors
    }
  }, [currentlyReadingDismissedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "currentlyReadingInitialized",
        String(currentlyReadingInitialized),
      );
    } catch {
      // Ignore storage write errors
    }
  }, [currentlyReadingInitialized]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "wantToReadNovelIds",
        JSON.stringify(wantToReadNovelIds),
      );
    } catch {
      // Ignore storage write errors
    }
  }, [wantToReadNovelIds]);

  useEffect(() => {
    if (novel) {
      document.title = `${novel.metadata.title} - Novel Navigator`;
    } else {
      document.title = "Novel Navigator — Classic Literature and More";
    }
  }, [novel]);

  const triggerSelectionSweepFromRange = useCallback(
    (range: Range | null, sigText?: string) => {
      if (!range || prefersReducedMotion || typeof window === "undefined") {
        return;
      }
      const rects = Array.from(range.getClientRects())
        .filter(
          (r) =>
            r.width > 2 &&
            r.height > 2 &&
            r.bottom >= 0 &&
            r.top <= window.innerHeight,
        )
        .slice(0, 24);
      if (rects.length === 0) return;

      const sig = `${(sigText || "").trim()}:${Math.round(rects[0].left)}:${Math.round(rects[0].top)}:${rects.length}`;
      const now = Date.now();
      if (
        lastSelectionSweepRef.current.sig === sig &&
        now - lastSelectionSweepRef.current.at < 260
      ) {
        return;
      }
      lastSelectionSweepRef.current = { sig, at: now };

      if (selectionSweepTimerRef.current !== null) {
        window.clearTimeout(selectionSweepTimerRef.current);
      }
      const stamp = now;
      setSelectionSweepRects(
        rects.map((r, idx) => ({
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          key: `${stamp}-${idx}`,
        })),
      );
      selectionSweepTimerRef.current = window.setTimeout(() => {
        setSelectionSweepRects([]);
        selectionSweepTimerRef.current = null;
      }, 420);
    },
    [prefersReducedMotion],
  );

  const triggerAppliedHighlightAnimation = useCallback(
    (
      chapterIndex: number,
      sceneIndex: number,
      dialogueIndex: number,
      text: string,
    ) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (recentlyAppliedTimerRef.current !== null) {
        window.clearTimeout(recentlyAppliedTimerRef.current);
      }
      setRecentlyAppliedHighlight({
        chapterIndex,
        sceneIndex,
        dialogueIndex,
        text: trimmed,
        appliedAt: Date.now(),
      });
      recentlyAppliedTimerRef.current = window.setTimeout(() => {
        setRecentlyAppliedHighlight(null);
        recentlyAppliedTimerRef.current = null;
      }, 900);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (selectionSweepTimerRef.current !== null) {
        window.clearTimeout(selectionSweepTimerRef.current);
      }
      if (recentlyAppliedTimerRef.current !== null) {
        window.clearTimeout(recentlyAppliedTimerRef.current);
      }
      if (dialogueAdvanceTimerRef.current !== null) {
        window.clearTimeout(dialogueAdvanceTimerRef.current);
      }
    };
  }, []);

  // Handle text selection for Highlights & Gemini Companion, and suppress native browser/iPhone selection menus
  useEffect(() => {
    const handleSelection = (ev?: Event) => {
      // Custom touch selection owns mobile/touch highlights so iOS edit callouts never appear
      if (
        touchSelectionRangeRef.current ||
        touchGestureRef.current.phase !== "idle"
      ) {
        try {
          const nativeSel = window.getSelection();
          if (nativeSel && nativeSel.rangeCount > 0) {
            nativeSel.removeAllRanges();
          }
        } catch {}
        return;
      }

      const selection = window.getSelection();
      const container = dialogueTextRef.current;
      if (
        selection &&
        selection.rangeCount > 0 &&
        selection.toString().trim().length > 0
      ) {
        const range = selection.getRangeAt(0);
        const ancestorEl =
          range.commonAncestorContainer instanceof Element
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement;
        const selectableRow = ancestorEl?.closest?.(
          "[data-reader-selectable='true']",
        ) as HTMLElement | null;
        const insideDialogue = Boolean(
          selectableRow ||
            (container &&
              (container.contains(range.commonAncestorContainer) ||
                (selection.anchorNode
                  ? container.contains(selection.anchorNode)
                  : false))),
        );
        if (!insideDialogue) {
          return;
        }

        if (selectableRow && selectableRow.dataset.dialogueIndex !== undefined) {
          const parsedD = Number(selectableRow.dataset.dialogueIndex);
          const parsedC =
            selectableRow.dataset.chapterIndex !== undefined
              ? Number(selectableRow.dataset.chapterIndex)
              : undefined;
          const parsedS =
            selectableRow.dataset.sceneIndex !== undefined
              ? Number(selectableRow.dataset.sceneIndex)
              : undefined;
          selectionLocationRef.current = Number.isFinite(parsedD)
            ? {
                dialogueIndex: parsedD,
                chapterIndex:
                  parsedC !== undefined && Number.isFinite(parsedC)
                    ? parsedC
                    : undefined,
                sceneIndex:
                  parsedS !== undefined && Number.isFinite(parsedS)
                    ? parsedS
                    : undefined,
              }
            : null;
        } else {
          selectionLocationRef.current = null;
        }

        const text = selection.toString().trim();
        const rect = range.getBoundingClientRect();
        const anchorRoot = selectableRow || container;
        let preceding = "";
        if (anchorRoot) {
          try {
            const preRange = document.createRange();
            preRange.selectNodeContents(anchorRoot);
            preRange.setEnd(range.startContainer, range.startOffset);
            preceding = preRange.toString().slice(-40);
          } catch {}
        }

        const anchorRect: SelectionAnchorRect = {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };

        // If a touch interaction triggered native selection on iOS/iPadOS, convert it to custom selection or clear native range
        if (isTouchInputMode) {
          setSelectedText(text);
          setSelectionAnchorRect(anchorRect);
          setSelectionPrecedingText(preceding);
          setCompanionPosition(computeSelectionToolbarLayout(rect));
          if (ev?.type === "touchend" || ev?.type === "mouseup") {
            triggerSelectionSweepFromRange(range, text);
          }
          try {
            selection.removeAllRanges();
          } catch {}
          return;
        }

        setSelectedText(text);
        setSelectionAnchorRect(anchorRect);
        setSelectionPrecedingText(preceding);
        setCompanionPosition(computeSelectionToolbarLayout(rect));
        if (ev?.type === "mouseup") {
          triggerSelectionSweepFromRange(range, text);
        }
      } else {
        // Delay hiding slightly to allow clicking the button without it vanishing
        setTimeout(() => {
          if (
            !touchSelectionRangeRef.current &&
            !stackedActiveSelectionRef.current &&
            !window.getSelection()?.toString().trim()
          ) {
            setSelectedText("");
            setSelectionAnchorRect(null);
            setSelectionPrecedingText("");
            setDismissedCharPopupKey(null);
            setCharOverrideId(null);
            selectionLocationRef.current = null;
          }
        }, 150);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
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
      const inDialogue = Boolean(
        dialogueTextRef.current && target && dialogueTextRef.current.contains(target),
      );
      const inReader = Boolean(
        readerRootRef.current && target && readerRootRef.current.contains(target),
      );
      if (
        inDialogue ||
        inReader ||
        touchSelectionRangeRef.current ||
        Boolean(window.getSelection()?.toString().trim())
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest("[data-selection-ui='true']") ||
        target.closest("[data-vocab-hover-ui='true']") ||
        target.closest("button")
      ) {
        return;
      }
      const inReaderText = Boolean(
        target.closest("[data-reader-selectable='true']") ||
          (dialogueTextRef.current && dialogueTextRef.current.contains(target)),
      );
      if (inReaderText && e.button === 0) {
        isMouseSelectingRef.current = true;
        setIsSelectingInProgress(true);
      }
    };

    const handleMouseEnd = () => {
      if (isMouseSelectingRef.current) {
        isMouseSelectingRef.current = false;
        setIsSelectingInProgress(false);
      }
    };

    document.addEventListener("mousedown", handleMouseDown, { capture: true });
    document.addEventListener("mouseup", handleSelection);
    window.addEventListener("mouseup", handleMouseEnd);
    window.addEventListener("pointercancel", handleMouseEnd);
    window.addEventListener("blur", handleMouseEnd);
    document.addEventListener("touchend", handleSelection);
    document.addEventListener("selectionchange", handleSelection);
    document.addEventListener("contextmenu", handleContextMenu, {
      capture: true,
    });
    return () => {
      document.removeEventListener("mousedown", handleMouseDown, { capture: true });
      document.removeEventListener("mouseup", handleSelection);
      window.removeEventListener("mouseup", handleMouseEnd);
      window.removeEventListener("pointercancel", handleMouseEnd);
      window.removeEventListener("blur", handleMouseEnd);
      document.removeEventListener("touchend", handleSelection);
      document.removeEventListener("selectionchange", handleSelection);
      document.removeEventListener("contextmenu", handleContextMenu, {
        capture: true,
      });
    };
  }, [isTouchInputMode, triggerSelectionSweepFromRange]);

  const handleAskCompanion = async (
    overrideText?: string,
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => {
    const passageToAsk = (overrideText ?? selectedText).trim();
    const reqNovelId = selectedNovelId;
    if (!passageToAsk || !reqNovelId) return;

    const reqVersion: BookVersion =
      novel?.version || (reqNovelId ? bookVersions[reqNovelId] : undefined) || "unabridged";
    const reqChapterIdx =
      targetChapterIdx ??
      selectionLocationRef.current?.chapterIndex ??
      currentChapterIndex;
    const reqSceneIdx =
      targetSceneIdx ??
      selectionLocationRef.current?.sceneIndex ??
      currentSceneIndex;
    const resolvedDialogueIdx =
      targetDialogueIdx ??
      selectionLocationRef.current?.dialogueIndex ??
      currentDialogueIndex;
    const reqDialogueIdx = resolvedDialogueIdx;
    if (reqChapterIdx !== currentChapterIndex) {
      setCurrentChapterIndex(reqChapterIdx);
    }
    if (reqSceneIdx !== currentSceneIndex) {
      setCurrentSceneIndex(reqSceneIdx);
    }
    if (reqDialogueIdx !== currentDialogueIndex) {
      setCurrentDialogueIndex(reqDialogueIdx);
    }
    const reqPageKey = `${reqNovelId}:${reqVersion}:${reqChapterIdx}:${reqSceneIdx}:${reqDialogueIdx}`;

    setIsSideNotesCollapsed(false);
    setPendingCompanionQuery({
      pageKey: reqPageKey,
      text: passageToAsk,
      isLoading: true,
    });

    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    setTouchSelectionRange(null);
    setStackedActiveSelection(null);
    setTouchHandleCoords(null);
    setSelectedText("");
    setSelectionAnchorRect(null);
    setSelectionPrecedingText("");
    setDismissedCharPopupKey(null);
    setCharOverrideId(null);
    selectionLocationRef.current = null;

    const reqUid = user?.uid;
    const thisChapter = novel?.chapters[reqChapterIdx];
    const thisScene = thisChapter?.scenes[reqSceneIdx];

    try {
      const prompt = `You are a helpful AI literary companion reading "${novel?.metadata?.title || "a novel"}".
The user has highlighted the following passage:
"${passageToAsk}"

Context: this is in Chapter ${reqChapterIdx + 1}: ${thisChapter?.title || "Unknown"}, Scene: ${thisScene?.title || "Unknown"}.

Please provide:
1. A brief, simple paraphrase of the highlighted text (in modern, easy-to-understand language).
2. A short explanation of how this passage fits into the plot or its significance to the characters.

Keep the response concise and formatted with markdown.`;

      const res = await fetch("/api/companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, novelId: reqNovelId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.message ||
            data?.error ||
            "Failed to generate companion insights. Please try again.",
        );
      }

      if (data.text) {
        const existing = highlightsRef.current.find(
          (h) =>
            h.novelId === reqNovelId &&
            (!h.version || h.version === reqVersion) &&
            h.chapterIndex === reqChapterIdx &&
            h.sceneIndex === reqSceneIdx &&
            h.dialogueIndex === reqDialogueIdx &&
            h.text === passageToAsk &&
            h.source === "companion",
        );

        const highlightToSave: Highlight = existing
          ? {
              ...existing,
              aiInsight: data.text,
              updatedAt: Date.now(),
            }
          : {
              id: crypto.randomUUID(),
              novelId: reqNovelId,
              version: reqVersion,
              chapterIndex: reqChapterIdx,
              sceneIndex: reqSceneIdx,
              dialogueIndex: reqDialogueIdx,
              timestamp: Date.now(),
              chapterTitle: thisChapter?.title || "",
              sceneTitle: thisScene?.title || "",
              text: passageToAsk,
              aiInsight: data.text,
              source: "companion",
              color: "#fef08a",
              uid: reqUid,
            };

        const saved = await saveHighlight(highlightToSave, reqUid);
        setHighlights((prev) =>
          existing
            ? prev.map((h) => (h.id === saved.id ? saved : h))
            : [saved, ...prev.filter((h) => h.id !== saved.id)],
        );

        setPendingCompanionQuery((prev) =>
          prev?.pageKey === reqPageKey && prev?.text === passageToAsk
            ? null
            : prev,
        );
      } else {
        throw new Error("Empty companion response");
      }
    } catch (e: any) {
      console.error(e);
      const errorMessage =
        e instanceof Error && e.message.trim()
          ? e.message.trim()
          : "Failed to generate companion insights. Please try again.";
      setPendingCompanionQuery((prev) =>
        prev?.pageKey === reqPageKey && prev?.text === passageToAsk
          ? {
              pageKey: reqPageKey,
              text: passageToAsk,
              isLoading: false,
              error: errorMessage,
            }
          : prev,
      );
    }
  };

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen || !selectedNovelId) return;
    return subscribeToProgress(() => {
      setProgressRefreshKey((prev) => prev + 1);
    });
  }, [isMenuOpen, selectedNovelId]);


  const currentNovelHighlightsAndBookmarksCount = useMemo(() => {
    if (!selectedNovelId) return 0;
    return (
      highlights.filter((h) => h.novelId === selectedNovelId).length +
      bookmarks.filter((b) => b.novelId === selectedNovelId).length
    );
  }, [highlights, bookmarks, selectedNovelId]);
  const [copiedHighlightId, setCopiedHighlightId] = useState<string | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const readerViewModeRef = useRef<"visual" | "stacked">("stacked");
  const scrollAudioPrefetchTimerRef = useRef<number | null>(null);

  const updateVoiceMapping = useCallback(
    async (charId: string, voiceId: string | null) => {
      if (!selectedNovelId) return;

      // Update local state
      setVoiceIdOverrides((prev) => {
        const next = { ...prev };
        if (voiceId) next[charId] = voiceId;
        else delete next[charId];
        return next;
      });

      // Persist to novel-specific assignments.json as the single source of truth
      try {
        const assignmentsKey = getAssignmentsKey(selectedNovelId, assetFilter);
        let assignments: any = { novelId: selectedNovelId, voices: {} };

        try {
          const res = await fetch(
            `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
          );
          if (res.ok) {
            assignments = await res.json();
          }
        } catch (e) {
          console.warn(
            "Could not load existing assignments.json for voice update, starting fresh:",
            e,
          );
        }

        if (!assignments.voices) assignments.voices = {};

        if (voiceId) {
          assignments.voices[charId] = {
            voiceId,
            voiceProvider: "ElevenLabs",
            tone: "neutral",
            updatedAt: new Date().toISOString(),
          };
        } else {
          delete assignments.voices[charId];
        }

        assignments.updatedAt = new Date().toISOString();
        await uploadMetadata(assignmentsKey, assignments);
        console.log(
          `[VoiceMapping] Saved voice assignment for ${charId} to assignments.json`,
        );

        // Also sync to global for backward compatibility if needed, but the novel one is the truth
        const allAssignments = (await loadAllVoiceAssignments()) || {};
        const updatedGlobal = {
          ...allAssignments,
          [selectedNovelId]: assignments.voices,
        };
        await saveAllVoiceAssignments(updatedGlobal);
      } catch (e) {
        console.error("Failed to persist voice mapping to S3:", e);
      }
    },
    [selectedNovelId, assetFilter],
  );

  const activePlaybackSpeedRef = useRef<{
    baseReadingSpeed: number;
    initialPlaybackRate: number;
  } | null>(null);

  const handleSetReadingSpeed = useCallback((nextSpeed: number) => {
    setReadingSpeed(clampReadingSpeed(nextSpeed));
  }, []);

  useEffect(() => {
    localStorage.setItem("readingSpeed", readingSpeed.toString());
    // Apply speed changes immediately to currently playing narration audio
    const active = activePlaybackSpeedRef.current;
    if (active && active.baseReadingSpeed > 0) {
      const scaledRate =
        active.initialPlaybackRate * (readingSpeed / active.baseReadingSpeed);
      setActiveAudioPlaybackRate(scaledRate);
    }
  }, [readingSpeed]);

  // Keyboard shortcuts [ (slower) and ] (faster) to adjust Read One-by-One speed live
  useEffect(() => {
    if (!selectedNovelId || isMenuOpen || isSettingsOpen || isAdminOpen) return;
    const handleSpeedKeys = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "[") {
        e.preventDefault();
        setReadingSpeed((prev) => clampReadingSpeed(prev - 0.1));
      } else if (e.key === "]") {
        e.preventDefault();
        setReadingSpeed((prev) => clampReadingSpeed(prev + 0.1));
      }
    };
    window.addEventListener("keydown", handleSpeedKeys);
    return () => window.removeEventListener("keydown", handleSpeedKeys);
  }, [selectedNovelId, isMenuOpen, isSettingsOpen, isAdminOpen]);

  useEffect(() => {
    localStorage.setItem("isAudioEnabled", isAudioEnabled.toString());
  }, [isAudioEnabled]);

  const cycleReadingSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const currentIndex = speeds.findIndex(
      (s) => Math.abs(s - readingSpeed) < 0.03,
    );
    const nextIndex = (currentIndex + 1) % speeds.length;
    setReadingSpeed(speeds[nextIndex]);
  };
  useEffect(() => {
    localStorage.setItem("isAutoAdvance", isAutoAdvance.toString());
    if (!isAutoAdvance) {
      setIsManualPaused(false);
    }
  }, [isAutoAdvance]);

  useEffect(() => {
    localStorage.setItem("autoAdvanceDelay", autoAdvanceDelay.toString());
  }, [autoAdvanceDelay]);

  useEffect(() => {
    try {
      localStorage.setItem("isImmersiveReaderEnabled", String(isImmersiveReaderEnabled));
    } catch {}
  }, [isImmersiveReaderEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "isVariableNarrationPacing",
        String(isVariableNarrationPacing),
      );
    } catch {}
  }, [isVariableNarrationPacing]);

  useEffect(() => {
    try {
      localStorage.setItem("readerTypography", readerTypography);
    } catch {}
  }, [readerTypography]);
  const [pageBackgroundHistory, setPageBackgroundHistory] = useState<
    Record<string, string[]>
  >({});

  // States for global S3 discovery (Indexed via assignments.json or listed)
  const [globalSceneImageOverrides, setGlobalSceneImageOverrides] = useState<
    Record<string, string>
  >({});
  const [globalChapterImageOverrides, setGlobalChapterImageOverrides] =
    useState<Record<string, string>>({});
  const [globalPageImageOverrides, setGlobalPageImageOverrides] = useState<
    Record<string, string>
  >({});
  const [globalBackgroundOverrides, setGlobalBackgroundOverrides] = useState<
    Record<string, string>
  >({});

  const titleCoverUrl = useMemo(() => {
    const id = selectedNovelId || novel?.metadata?.id;
    if (!id) return "";
    if (globalChapterImageOverrides[`${id}-ch1`]) {
      return sanitizeS3Url(globalChapterImageOverrides[`${id}-ch1`]);
    }
    const catalogMeta =
      allMetadata.find((m) => m.id === id) ||
      NOVELS_METADATA.find((m) => m.id === id);
    const meta =
      catalogMeta || (novel?.metadata?.id === id ? novel.metadata : undefined);
    const resolved = meta ? resolveCoverImage(meta, id) : "";
    const baseUrl = resolved || `/images/covers/${id}.jpg`;
    return applyCoverCacheVersion(baseUrl, coverRefreshVersion);
  }, [novel, selectedNovelId, allMetadata, globalChapterImageOverrides, coverRefreshVersion]);

  const titleCoverThumbUrl = useMemo(
    () => (titleCoverUrl ? resolveCoverThumbnail(titleCoverUrl) : ""),
    [titleCoverUrl],
  );

  // Sync settings when novel or user changes
  useEffect(() => {
    const loadLocalSettings = () => {
      if (!selectedNovelId) return;

      const vo = localStorage.getItem(`voiceOverrides_${selectedNovelId}`);
      if (vo) setVoiceOverrides(JSON.parse(vo));
      else setVoiceOverrides({});

      const vio = localStorage.getItem(`voiceIdOverrides_${selectedNovelId}`);
      if (vio) setVoiceIdOverrides(JSON.parse(vio));
      else setVoiceIdOverrides({});
    };

    loadLocalSettings();
  }, [selectedNovelId]);

  // Removed redundant background/sprite local storage sync effects as we now use assignments.json exclusively.

  // Removed auto-migrate as we now use assignments.json exclusively.

  useEffect(() => {
    if (selectedNovelId) {
      localStorage.setItem(
        `voiceOverrides_${selectedNovelId}`,
        JSON.stringify(voiceOverrides),
      );
    }
  }, [voiceOverrides, selectedNovelId]);

  useEffect(() => {
    if (selectedNovelId) {
      localStorage.setItem(
        `voiceIdOverrides_${selectedNovelId}`,
        JSON.stringify(voiceIdOverrides),
      );
    }
  }, [voiceIdOverrides, selectedNovelId]);

  useEffect(() => {
    try {
      localStorage.setItem("themePreference", isDarkMode ? "dark" : "light");
      localStorage.setItem("isDarkMode", String(isDarkMode));
    } catch {
      // Ignore storage errors
    }
    document.documentElement.classList.toggle("dark", isDarkMode);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", isDarkMode ? "#0f0d0b" : "#d0ba97");
    }
  }, [isDarkMode]);

  // Title-page animated cover state (persisted in S3 at covers/videos/<novelId>.mp4)
  const coverVideoUrlCacheRef = useRef<Record<string, string | null>>({});
  const titleCoverVideoRef = useRef<HTMLVideoElement | null>(null);
  const [titleCoverVideoUrl, setTitleCoverVideoUrl] = useState<string | null>(null);
  const [isAnimatingCover, setIsAnimatingCover] = useState(false);
  const [animateCoverError, setAnimateCoverError] = useState<string | null>(null);
  const [titleCoverVideoFailed, setTitleCoverVideoFailed] = useState(false);
  const [isHoveringTitleCover, setIsHoveringTitleCover] = useState(false);
  const [hasHoveredTitleCover, setHasHoveredTitleCover] = useState(false);

  const activeTitleNovelId = selectedNovelId || novel?.metadata?.id || null;

  useEffect(() => {
    setAnimateCoverError(null);
    setTitleCoverVideoFailed(false);
    setIsHoveringTitleCover(false);
    setHasHoveredTitleCover(false);

    if (!isMenuOpen || !activeTitleNovelId) {
      setTitleCoverVideoUrl(null);
      return;
    }

    const cached = coverVideoUrlCacheRef.current[activeTitleNovelId];
    if (cached !== undefined) {
      setTitleCoverVideoUrl(cached);
    } else {
      setTitleCoverVideoUrl(null);
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/cover-video/${encodeURIComponent(activeTitleNovelId)}`,
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const resolvedUrl =
          data?.exists && typeof data?.url === "string"
            ? resolveDirectMediaUrl(data.url)
            : null;
        coverVideoUrlCacheRef.current[activeTitleNovelId] = resolvedUrl;
        setTitleCoverVideoUrl(resolvedUrl);
        if (resolvedUrl) {
          setTitleCoverVideoFailed(false);
        }
      } catch {
        // Non-fatal: keep static cover illustration
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isMenuOpen, activeTitleNovelId]);

  useEffect(() => {
    if (!hasHoveredTitleCover || !titleCoverVideoUrl || titleCoverVideoFailed) return;
    const videoEl = titleCoverVideoRef.current;
    if (!videoEl) return;
    if (isHoveringTitleCover) {
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [hasHoveredTitleCover, isHoveringTitleCover, titleCoverVideoUrl, titleCoverVideoFailed]);

  const handleTitleCoverHoverStart = useCallback(() => {
    if (!titleCoverVideoUrl || titleCoverVideoFailed) return;
    setHasHoveredTitleCover(true);
    setIsHoveringTitleCover(true);
    const videoEl = titleCoverVideoRef.current;
    if (videoEl) {
      videoEl.play().catch(() => {});
    }
  }, [titleCoverVideoUrl, titleCoverVideoFailed]);

  const handleTitleCoverHoverEnd = useCallback(() => {
    setIsHoveringTitleCover(false);
    const videoEl = titleCoverVideoRef.current;
    if (videoEl) {
      videoEl.pause();
    }
  }, []);

  const handleAnimateCover = useCallback(async () => {
    if (!isAdmin || !activeTitleNovelId || isAnimatingCover) return;

    setIsAnimatingCover(true);
    setAnimateCoverError(null);
    try {
      const res = await fetch("/api/animate-cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelId: activeTitleNovelId,
          title: novel?.metadata?.title || activeTitleNovelId,
          author: novel?.metadata?.author || "",
          stylePrompt: novel?.metadata?.stylePrompt || "",
          coverUrl: titleCoverUrl || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        throw new Error(
          data?.message || data?.error || "Failed to animate cover art.",
        );
      }

      coverVideoUrlCacheRef.current[activeTitleNovelId] = data.url;
      setTitleCoverVideoUrl(data.url);
      setTitleCoverVideoFailed(false);
      setIsHoveringTitleCover(false);
    } catch (err: any) {
      setAnimateCoverError(
        err?.message || "Failed to animate cover art. Please try again.",
      );
    } finally {
      setIsAnimatingCover(false);
    }
  }, [isAdmin, activeTitleNovelId, isAnimatingCover, novel, titleCoverUrl]);

  // State for AI generated sprites
  const [generatedSprites, setGeneratedSprites] = useState<
    Record<string, string>
  >({});
  const [spriteHistory, setSpriteHistory] = useState<Record<string, string[]>>(
    {},
  );
  const [isGenerating, setIsGenerating] = useState<Record<string, boolean>>({});
  const [isCheckingSprite, setIsCheckingSprite] = useState<Record<string, boolean>>({});
  const generatedSpritesRef = useRef<Record<string, string>>(generatedSprites);
  generatedSpritesRef.current = generatedSprites;
  const isGeneratingRef = useRef<Record<string, boolean>>(isGenerating);
  isGeneratingRef.current = isGenerating;
  const isCheckingSpriteRef = useRef<Record<string, boolean>>(isCheckingSprite);
  isCheckingSpriteRef.current = isCheckingSprite;
  const selectedNovelIdRef = useRef<string | null>(selectedNovelId);
  selectedNovelIdRef.current = selectedNovelId;
  const pendingAutoAdvanceCoordRef = useRef<{
    chapter: number;
    scene: number;
    dialogue: number;
    charId: string;
  } | null>(null);

  const preloadSpriteToCache = useCallback(async (src: string) => {
    if (typeof src !== "string" || !src || src.startsWith("blob:") || src.startsWith("data:")) return;
    try {
      await preloadCachedAsset(sanitizeS3Url(src), "sprites");
    } catch (err) {
      console.error(`Failed to preload sprite: ${src}`, err);
    }
  }, []);

  const preloadBackgroundToCache = useCallback(async (src: string) => {
    if (typeof src !== "string" || !src || src.startsWith("blob:") || src.startsWith("data:")) return;
    try {
      await preloadCachedAsset(sanitizeS3Url(src), "backgrounds");
    } catch (err) {
      console.error(`Failed to preload background: ${src}`, err);
    }
  }, []);

  const loadS3Backgrounds = useCallback(
    async (novelId?: string) => {
      const id = novelId || selectedNovelId;
      if (!id) return;

      try {
        // ONLY use assignments.json for background determination (ETag + short SWR cache)
        const assignmentsKey = getAssignmentsKey(id, assetFilter);
        const assignmentsResponse = await fetch(
          `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}`,
        );

        if (assignmentsResponse.ok) {
          const assignments = await assignmentsResponse.json();
          if (assignments && assignments.novelId === id) {
            console.log(`Using assignments.json for ${id}`);

            if (id === selectedNovelId) {
              const merged = mergeAssignmentsForFilter(assignments, assetFilter);
              setGlobalBackgroundOverrides(merged.backgrounds);
              setGlobalChapterImageOverrides(merged.chapters);
              setGlobalSceneImageOverrides(merged.scenes);
              setGlobalPageImageOverrides(merged.pages);
              if (assignments.sprites) {
                const validSprites: Record<string, string> = {};
                Object.entries(assignments.sprites).forEach(([k, v]) => {
                  if (typeof v === "string" && !v.includes("_hist_") && !v.toLowerCase().includes("/_archive/")) {
                    validSprites[k] = v;
                  }
                });
                setGeneratedSprites((prev) => ({
                  ...prev,
                  ...validSprites,
                }));
              }
            }
          }
        }
      } catch (e) {
        console.warn("Unable to load assignments.json (using local assets):", e);
      }
    },
    [
      selectedNovelId,
      assetFilter,
    ],
  );

  const loadS3Sprites = useCallback(
    async (novelId?: string) => {
      const id = novelId || selectedNovelId;
      if (!id) return;

      try {
        console.log(`Syncing character sprites from S3 for ${id}...`);
        const prefix = `novels/${id}/sprites/`;
        const spriteResponse = await fetch(
          `/api/s3/list?prefix=${encodeURIComponent(prefix)}${assetVersion ? `&v=${assetVersion}` : ""}`,
        );
        if (spriteResponse.ok) {
          const contentType = spriteResponse.headers.get("content-type");
          if (!contentType || !contentType.includes("application/json")) {
            const text = await spriteResponse.text();
            console.error(
              "Non-JSON response from S3 list (sprites):",
              text.slice(0, 200),
            );
            return;
          }
          const data = await spriteResponse.json();
          if (data.success) {
            const s3Sprites: Record<string, string> = {};
            const s3Histories: Record<string, string[]> = {};

            for (const item of data.items) {
              const filename = item.key.split("/").pop();
              if (!filename) continue;

              if (filename.toLowerCase().endsWith(".jpg")) {
                if (
                  !filename.includes("_hist_") &&
                  !String(item.key || "").toLowerCase().includes("/_archive/")
                ) {
                  const charId = filename.replace(/\.jpg$/i, "");
                  if (charId && charId !== "narrator") {
                    s3Sprites[charId] = item.url;
                  }
                }
              } else if (filename.endsWith("_history.json")) {
                // Just record that history exists, don't fetch content eagerly
                const charId = filename.replace("_history.json", "");
                if (!s3Histories[charId]) s3Histories[charId] = [];
              }
            }

            if (id === selectedNovelId) {
              setGeneratedSprites((prev) => ({ ...prev, ...s3Sprites }));

              // We only merge histories if we actually have data,
              // but for now let's just keep the ones we found as 'available'
              setSpriteHistory((prev) => {
                const next = { ...prev };
                Object.keys(s3Histories).forEach((cid) => {
                  if (!next[cid]) next[cid] = [];
                });
                return next;
              });
            }
          } else if (id === selectedNovelId) {
            setGeneratedSprites({});
            setSpriteHistory({});
          }
        } else if (id === selectedNovelId) {
          setGeneratedSprites({});
          setSpriteHistory({});
        }
      } catch (e) {
        console.error("Error loading S3 sprites:", e);
      }
    },
    [selectedNovelId, assetVersion],
  );

  const handleDeleteBackground = async (
    type: "category" | "scene" | "page" | "all" | "history",
    id: string,
    pageIndex?: number,
    targetUrl?: string,
  ) => {
    console.log(`handleDeleteBackground called with type: ${type}, id: ${id}`);
    const novelId = selectedNovelId || novel?.metadata.id;
    if (!novelId) {
      console.error("Cannot delete background: selectedNovelId is missing");
      return;
    }

    if (type === "all") {
      console.log(`Clearing background overrides for ${novelId}...`);

      setGlobalSceneImageOverrides({});
      setGlobalPageImageOverrides({});
      setGlobalBackgroundOverrides({});

      // Cleared global overrides above.

      try {
        const response = await fetch(`/api/s3/clear-novel?novelId=${novelId}`, {
          method: "POST",
        });
        if (!response.ok) {
          throw new Error(`Server responded with ${response.status}`);
        }
        const data = await response.json();
        console.log("S3 clear-novel response:", data);
        setErrorMessage(`Custom backgrounds for ${novelId} cleared!`);
        setTimeout(() => setErrorMessage(null), 3000);
      } catch (e) {
        console.error("Failed to clear S3 backgrounds:", e);
        setErrorMessage("Cloud cleanup failed.");
        setTimeout(() => setErrorMessage(null), 3000);
      }
      return;
    }

    let urlToDelete = "";
    if (type === "scene") {
      urlToDelete = targetUrl || globalSceneImageOverrides[id];
      setGlobalSceneImageOverrides((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      // Patch assignments.json
      if (novelId) {
        try {
          const assignmentsKey = getAssignmentsKey(novelId, assetFilter);
          const res = await fetch(
            `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data) {
              let changed = false;
              if (data.scenes && data.scenes[id]) {
                delete data.scenes[id];
                changed = true;
              }
              if (data.scenes_abridged && data.scenes_abridged[id]) {
                delete data.scenes_abridged[id];
                changed = true;
              }
              if (data.scenes_unabridged && data.scenes_unabridged[id]) {
                delete data.scenes_unabridged[id];
                changed = true;
              }
              if (changed) {
                await uploadMetadata(assignmentsKey, data);
              }
            }
          }
        } catch (e) {
          console.error("Failed to patch assignments.json", e);
        }
      }
    } else if (type === "page" && pageIndex !== undefined) {
      const key = `${id}-${pageIndex}`;
      urlToDelete = targetUrl || globalPageImageOverrides[key];
      setGlobalPageImageOverrides((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      // Patch assignments.json
      if (novelId) {
        try {
          const assignmentsKey = getAssignmentsKey(novelId, assetFilter);
          const res = await fetch(
            `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data) {
              let changed = false;
              const delPage = (mapMap: any, lookupKey: string) => {
                if (mapMap && mapMap[lookupKey]) {
                  delete mapMap[lookupKey];
                  return true;
                }
                return false;
              };
              if (delPage(data.pages, key)) changed = true;
              if (delPage(data.pages_abridged, key)) changed = true;
              if (delPage(data.pages_unabridged, key)) changed = true;

              if (changed) {
                await uploadMetadata(assignmentsKey, data);
              }
            }
          }
        } catch (e) {
          console.error("Failed to patch assignments.json", e);
        }
      }
    } else if (type === "history" && targetUrl) {
      urlToDelete = targetUrl;
      setPageBackgroundHistory((prev) => {
        const next = { ...prev };
        if (next[id]) {
          next[id] = next[id].filter((url) => url !== targetUrl);
          if (next[id].length === 0) delete next[id];
        }
        return next;
      });
      // We should ALSO scrub this url from being an active page override just in case!
      setGlobalPageImageOverrides((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((key) => {
          if (next[key] === targetUrl) {
            delete next[key];
          }
        });
        return next;
      });
    } else {
      urlToDelete = globalBackgroundOverrides[id];
      setGlobalBackgroundOverrides((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }

    if (urlToDelete) {
      await deleteFromCache("backgrounds", urlToDelete);
    }

    if (urlToDelete && urlToDelete.includes("/api/s3/get?key=")) {
      // Correctly extract the key and strip any trailing query parameters like &t=...
      const rawKey = urlToDelete.split("key=")[1];
      const key = decodeURIComponent(rawKey.split("&")[0]);

      try {
        await fetch("/api/s3/delete", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key }),
        });

        // Also delete the JSON metadata file to be safe
        const metaKey = key.replace(/\.(png|jpg|jpeg|webp)$/i, ".json");
        await fetch("/api/s3/delete", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: metaKey }),
        });

        setAllS3Assets((prev) => prev.filter((a) => a.key !== key));
        if (selectedNovelId) {
          invalidateNovelAssetMetadata(selectedNovelId);
        }
      } catch (e) {
        console.error("Failed to delete from S3:", e);
      }
    }
  };

  const isLoadingAssetsRef = useRef(false);
  const lastLoadedAssetKey = useRef<string>("");
  const pendingAssetReloadRef = useRef(false);
  const [assetsLoadedNovelId, setAssetsLoadedNovelId] = useState<string | null>(
    null,
  );

  const loadAssets = useCallback(async () => {
    if (!selectedNovelId) return;

    const currentKey = `${selectedNovelId}-${assetVersion}-${assetFilter}`;
    if (isLoadingAssetsRef.current) {
      pendingAssetReloadRef.current = true;
      return;
    }
    if (lastLoadedAssetKey.current === currentKey) return;

    isLoadingAssetsRef.current = true;
    lastLoadedAssetKey.current = currentKey;

    try {
      const cachedMeta = getCachedNovelAssetMetadata(selectedNovelId);
      let assetMeta = cachedMeta;

      if (!assetMeta) {
        // Reindex (admin-only) so latest manual/uploaded assets are reflected in assignments.json
        await reindexAssignments(selectedNovelId);
        assetMeta = await fetchNovelAssetMetadata(selectedNovelId);
      }

      if (assetMeta.rawAssignments) {
        const merged = mergeAssignmentsForFilter(
          assetMeta.rawAssignments,
          assetFilter,
        );
        setGlobalBackgroundOverrides(merged.backgrounds);
        setGlobalSceneImageOverrides(merged.scenes);
        setGlobalPageImageOverrides(merged.pages);
        setGlobalChapterImageOverrides(merged.chapters);

        if (Object.keys(assetMeta.assignmentSprites).length > 0) {
          setGeneratedSprites((prev) => ({
            ...prev,
            ...assetMeta.assignmentSprites,
          }));
        }
        if (Object.keys(assetMeta.voiceIdOverrides).length > 0) {
          setVoiceIdOverrides(assetMeta.voiceIdOverrides);
        }
      }

      if (assetMeta.s3Items.length > 0) {
        setAllS3Assets(assetMeta.s3Items);
        if (Object.keys(assetMeta.s3Sprites).length > 0) {
          setGeneratedSprites((prev) => ({
            ...prev,
            ...assetMeta.s3Sprites,
          }));
        }
      } else {
        setAllS3Assets([]);
      }

      if (assetMeta.hadTransientError) {
        lastLoadedAssetKey.current = "";
      }
      if (selectedNovelIdRef.current === selectedNovelId) {
        setAssetsLoadedNovelId(selectedNovelId);
      }
    } catch (err) {
      console.error("Asset metadata loading failed:", err);
      lastLoadedAssetKey.current = "";
    } finally {
      isLoadingAssetsRef.current = false;
      if (pendingAssetReloadRef.current) {
        pendingAssetReloadRef.current = false;
        loadAssets();
      }
    }
  }, [
    selectedNovelId,
    assetVersion,
    reindexAssignments,
    assetFilter,
  ]);

  const handleRefreshAssets = useCallback(async () => {
    if (!selectedNovelId) return;
    invalidateNovelAssetMetadata(selectedNovelId);
    setAssetVersion(Date.now());
    // The assetVersion effect will catch this change and call loadAssets()
  }, [selectedNovelId]);

  const prevIsBackgroundSelectorOpen = useRef(false);
  useEffect(() => {
    if (
      isBackgroundSelectorOpen &&
      !prevIsBackgroundSelectorOpen.current &&
      selectedNovelId
    ) {
      handleRefreshAssets();
    }
    prevIsBackgroundSelectorOpen.current = isBackgroundSelectorOpen;
  }, [isBackgroundSelectorOpen, selectedNovelId, handleRefreshAssets]);

  useEffect(() => {
    if (selectedNovelId) {
      loadAssets();
    }
  }, [selectedNovelId, assetVersion, loadAssets]);

  const readerRootRef = useRef<HTMLDivElement>(null);
  const dialogueScrollRef = useRef<HTMLDivElement>(null);
  const dialogueTextRef = useRef<HTMLParagraphElement>(null);
  const touchSelectionRangeRef = useRef<TextOffsetRange | null>(null);
  touchSelectionRangeRef.current = touchSelectionRange;
  const touchGestureRef = useRef<{
    phase: "idle" | "pending" | "selecting" | "dragging-start" | "dragging-end";
    timerId: number | null;
    startX: number;
    startY: number;
    anchorStart: number;
    anchorEnd: number;
    fixedBound: number;
    justFinishedAt: number;
  }>({
    phase: "idle",
    timerId: null,
    startX: 0,
    startY: 0,
    anchorStart: 0,
    anchorEnd: 0,
    fixedBound: 0,
    justFinishedAt: 0,
  });
  const currentDialogueRef = useRef({ chapter: 0, scene: 0, dialogue: 0 });
  const audioRequestIdRef = useRef(0);
  const pointerStart = useRef({ x: 0, y: 0 });
  const lastActionTime = useRef(0);
  const DEBOUNCE_DELAY = readerViewMode === "stacked" ? 100 : 300; // ms

  const clearDialogueAdvanceTimer = useCallback(() => {
    if (dialogueAdvanceTimerRef.current !== null) {
      window.clearTimeout(dialogueAdvanceTimerRef.current);
      dialogueAdvanceTimerRef.current = null;
    }
  }, []);

  const clearAllTextSelection = useCallback(() => {
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    setTouchSelectionRange(null);
    setStackedActiveSelection(null);
    setTouchHandleCoords(null);
    setSelectedText("");
    setSelectionAnchorRect(null);
    setSelectionPrecedingText("");
    setDismissedCharPopupKey(null);
    setDismissedDefPopupKey(null);
    setSelectionDefState(null);
    setIsSelectingInProgress(false);
    isMouseSelectingRef.current = false;
    setCharOverrideId(null);
    setSelectionSweepRects([]);
    selectionLocationRef.current = null;
  }, []);

  const syncTouchSelectionUI = useCallback(
    (rangeOffsets: TextOffsetRange | null) => {
      const container = dialogueTextRef.current;
      if (!container || !rangeOffsets) {
        setTouchHandleCoords(null);
        return;
      }
      const domRange = getRangeForOffsets(
        container,
        rangeOffsets.start,
        rangeOffsets.end,
      );
      if (!domRange) {
        setTouchHandleCoords(null);
        return;
      }
      setTouchHandleCoords(getHandleCoordsForRange(domRange));
      const rect = domRange.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        setSelectionAnchorRect({
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        });
        setCompanionPosition(computeSelectionToolbarLayout(rect));
      }
    },
    [],
  );

  const handleDialogueWordDoubleClick = useCallback(
    (
      element: HTMLElement | null,
      rawText: string,
      clientX: number,
      clientY: number,
      loc?: {
        chapterIndex: number;
        sceneIndex: number;
        dialogueIndex: number;
      },
    ) => {
      clearDialogueAdvanceTimer();
      if (!element) return;

      const sourceText = rawText || element.textContent || "";
      const resolved = resolveWordSelectionAtPoint(
        element,
        sourceText,
        clientX,
        clientY,
      );
      if (!resolved) return;

      const isVisualContainer =
        !loc && Boolean(dialogueTextRef.current && dialogueTextRef.current === element);

      setDismissedCharPopupKey(null);
      setDismissedDefPopupKey(null);
      setIsSelectingInProgress(false);
      isMouseSelectingRef.current = false;
      setCharOverrideId(null);
      const preceding = sourceText.slice(
        Math.max(0, resolved.start - 40),
        resolved.start,
      );

      if (isTouchInputMode && isVisualContainer) {
        try {
          window.getSelection()?.removeAllRanges();
        } catch {}
        selectionLocationRef.current = null;
        setStackedActiveSelection(null);
        setTouchSelectionRange({ start: resolved.start, end: resolved.end });
        setSelectedText(resolved.word);
        setSelectionPrecedingText(preceding);
        syncTouchSelectionUI({ start: resolved.start, end: resolved.end });
        touchGestureRef.current.justFinishedAt = Date.now();
        triggerSelectionSweepFromRange(resolved.range, resolved.word);
        return;
      }

      selectionLocationRef.current = loc ?? null;
      setTouchSelectionRange(null);
      setTouchHandleCoords(null);

      if (isTouchInputMode && loc) {
        try {
          window.getSelection()?.removeAllRanges();
        } catch {}
        setStackedActiveSelection({
          chapterIndex: loc.chapterIndex,
          sceneIndex: loc.sceneIndex,
          dialogueIndex: loc.dialogueIndex,
          start: resolved.start,
          end: resolved.end,
        });
        touchGestureRef.current.justFinishedAt = Date.now();
      } else {
        setStackedActiveSelection(null);
        try {
          const sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(resolved.range);
          }
        } catch {}
      }

      setSelectedText(resolved.word);
      setSelectionAnchorRect(resolved.rect);
      setSelectionPrecedingText(preceding);
      setCompanionPosition(computeSelectionToolbarLayout(resolved.rect));
      triggerSelectionSweepFromRange(resolved.range, resolved.word);
    },
    [
      clearDialogueAdvanceTimer,
      isTouchInputMode,
      syncTouchSelectionUI,
      triggerSelectionSweepFromRange,
    ],
  );

  const handleDialogueWordDoubleClickRef = useRef(handleDialogueWordDoubleClick);
  handleDialogueWordDoubleClickRef.current = handleDialogueWordDoubleClick;

  // Keep touch selection handle & toolbar positions in sync with selected range and viewport resize
  useEffect(() => {
    syncTouchSelectionUI(touchSelectionRange);
    if (!touchSelectionRange) return;
    const handleResize = () => syncTouchSelectionUI(touchSelectionRangeRef.current);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [touchSelectionRange, syncTouchSelectionUI]);

  // Reset active selection when navigating between pages, scenes, chapters, or menus
  useEffect(() => {
    clearAllTextSelection();
  }, [
    selectedNovelId,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    isMenuOpen,
    isDialogueHidden,
    clearAllTextSelection,
  ]);

  // Custom non-passive touch text selection on dialogue text (completely avoids iPhone Copy/Look Up popup)
  useEffect(() => {
    const el = dialogueTextRef.current;
    if (!el || isMenuOpen || isDialogueHidden) return;

    const clearPendingTimer = () => {
      if (touchGestureRef.current.timerId !== null) {
        window.clearTimeout(touchGestureRef.current.timerId);
        touchGestureRef.current.timerId = null;
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      setIsTouchInputMode(true);
      if (e.touches.length !== 1) {
        clearPendingTimer();
        touchGestureRef.current.phase = "idle";
        return;
      }

      const touch = e.touches[0];
      clearPendingTimer();
      touchGestureRef.current.phase = "pending";
      touchGestureRef.current.startX = touch.clientX;
      touchGestureRef.current.startY = touch.clientY;

      touchGestureRef.current.timerId = window.setTimeout(() => {
        touchGestureRef.current.timerId = null;
        if (touchGestureRef.current.phase !== "pending") return;

        const rawText = currentDialogueTextRef.current;
        const offset = getOffsetFromPoint(
          el,
          touchGestureRef.current.startX,
          touchGestureRef.current.startY,
        );
        if (offset === null || !rawText) {
          touchGestureRef.current.phase = "idle";
          return;
        }

        const word = getWordBoundsAtOffset(rawText, offset);
        const wordText = rawText.slice(word.start, word.end).trim();
        if (!wordText) {
          touchGestureRef.current.phase = "idle";
          return;
        }

        try {
          window.getSelection()?.removeAllRanges();
        } catch {}

        touchGestureRef.current.phase = "selecting";
        touchGestureRef.current.anchorStart = word.start;
        touchGestureRef.current.anchorEnd = word.end;
        setIsSelectingInProgress(true);
        setTouchSelectionRange({ start: word.start, end: word.end });
        setSelectionPrecedingText(
          rawText.slice(Math.max(0, word.start - 40), word.start),
        );
        setSelectedText(wordText);
        try {
          navigator.vibrate?.(10);
        } catch {}
      }, 240);
    };

    const onTouchMove = (e: TouchEvent) => {
      const gesture = touchGestureRef.current;
      if (gesture.phase === "pending") {
        const touch = e.touches[0];
        if (!touch) return;
        const dist = Math.hypot(
          touch.clientX - gesture.startX,
          touch.clientY - gesture.startY,
        );
        if (dist > 10) {
          clearPendingTimer();
          gesture.phase = "idle";
        }
        return;
      }

      if (gesture.phase === "selecting") {
        e.preventDefault();
        e.stopPropagation();
        const touch = e.touches[0];
        if (!touch) return;
        const rawText = currentDialogueTextRef.current;
        const offset = getOffsetFromPoint(el, touch.clientX, touch.clientY);
        if (offset === null || !rawText) return;

        const currWord = getWordBoundsAtOffset(rawText, offset);
        const nextStart = Math.min(gesture.anchorStart, currWord.start);
        const nextEnd = Math.max(gesture.anchorEnd, currWord.end);
        const nextText = rawText.slice(nextStart, nextEnd).trim();
        if (nextText.length > 0) {
          setTouchSelectionRange({ start: nextStart, end: nextEnd });
          setSelectionPrecedingText(
            rawText.slice(Math.max(0, nextStart - 40), nextStart),
          );
          setSelectedText(nextText);
        }
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      clearPendingTimer();
      if (touchGestureRef.current.phase === "selecting") {
        e.preventDefault();
        e.stopPropagation();
        touchGestureRef.current.phase = "idle";
        touchGestureRef.current.justFinishedAt = Date.now();
        setIsSelectingInProgress(false);
        syncTouchSelectionUI(touchSelectionRangeRef.current);
        const rOffsets = touchSelectionRangeRef.current;
        if (rOffsets && el) {
          const domRange = getRangeForOffsets(el, rOffsets.start, rOffsets.end);
          triggerSelectionSweepFromRange(
            domRange,
            `${rOffsets.start}-${rOffsets.end}`,
          );
        }
      } else if (touchGestureRef.current.phase === "pending") {
        touchGestureRef.current.phase = "idle";
        const touch = e.changedTouches?.[0];
        if (touch && e.type === "touchend") {
          const movedDist = Math.hypot(
            touch.clientX - touchGestureRef.current.startX,
            touch.clientY - touchGestureRef.current.startY,
          );
          if (movedDist <= 12) {
            const now = Date.now();
            const prevTap = lastTouchTapRef.current;
            if (
              prevTap &&
              now - prevTap.at <= 320 &&
              Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y) <= 28
            ) {
              lastTouchTapRef.current = null;
              e.preventDefault();
              e.stopPropagation();
              clearDialogueAdvanceTimer();
              handleDialogueWordDoubleClickRef.current(
                el,
                currentDialogueTextRef.current,
                touch.clientX,
                touch.clientY,
              );
              return;
            }
            lastTouchTapRef.current = {
              x: touch.clientX,
              y: touch.clientY,
              at: now,
            };
          }
        }
      }
    };

    const onWindowHandleMove = (e: TouchEvent) => {
      const gesture = touchGestureRef.current;
      if (
        gesture.phase !== "dragging-start" &&
        gesture.phase !== "dragging-end"
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const touch = e.touches[0];
      if (!touch) return;
      const rawText = currentDialogueTextRef.current;
      // Sample slightly above the teardrop handle knob so the user's thumb doesn't cover the line
      const offset = getOffsetFromPoint(el, touch.clientX, touch.clientY - 22);
      if (offset === null || !rawText) return;

      let nextStart: number;
      let nextEnd: number;
      if (gesture.phase === "dragging-start") {
        if (offset < gesture.fixedBound) {
          nextStart = offset;
          nextEnd = gesture.fixedBound;
        } else {
          nextStart = Math.max(0, gesture.fixedBound - 1);
          nextEnd = Math.max(nextStart + 1, Math.min(rawText.length, offset));
        }
      } else {
        if (offset > gesture.fixedBound) {
          nextStart = gesture.fixedBound;
          nextEnd = offset;
        } else {
          nextStart = Math.max(0, offset);
          nextEnd = Math.max(
            nextStart + 1,
            Math.min(rawText.length, gesture.fixedBound + 1),
          );
        }
      }

      const nextText = rawText.slice(nextStart, nextEnd).trim();
      if (nextText.length > 0) {
        setTouchSelectionRange({ start: nextStart, end: nextEnd });
        setSelectionPrecedingText(
          rawText.slice(Math.max(0, nextStart - 40), nextStart),
        );
        setSelectedText(nextText);
      }
    };

    const onWindowHandleEnd = () => {
      const gesture = touchGestureRef.current;
      if (
        gesture.phase === "dragging-start" ||
        gesture.phase === "dragging-end"
      ) {
        gesture.phase = "idle";
        gesture.justFinishedAt = Date.now();
        setIsSelectingInProgress(false);
        syncTouchSelectionUI(touchSelectionRangeRef.current);
        const rOffsets = touchSelectionRangeRef.current;
        if (rOffsets && el) {
          const domRange = getRangeForOffsets(el, rOffsets.start, rOffsets.end);
          triggerSelectionSweepFromRange(
            domRange,
            `${rOffsets.start}-${rOffsets.end}`,
          );
        }
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEndOrCancel, { passive: false });
    el.addEventListener("touchcancel", onTouchEndOrCancel, { passive: true });
    window.addEventListener("touchmove", onWindowHandleMove, { passive: false });
    window.addEventListener("touchend", onWindowHandleEnd, { passive: true });
    window.addEventListener("touchcancel", onWindowHandleEnd, { passive: true });

    return () => {
      clearPendingTimer();
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEndOrCancel);
      el.removeEventListener("touchcancel", onTouchEndOrCancel);
      window.removeEventListener("touchmove", onWindowHandleMove);
      window.removeEventListener("touchend", onWindowHandleEnd);
      window.removeEventListener("touchcancel", onWindowHandleEnd);
    };
  }, [
    novel,
    isMenuOpen,
    isDialogueHidden,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    syncTouchSelectionUI,
    triggerSelectionSweepFromRange,
  ]);

  // Update the ref synchronously and on effect whenever the dialogue changes
  currentDialogueRef.current = {
    chapter: currentChapterIndex,
    scene: currentSceneIndex,
    dialogue: currentDialogueIndex,
  };
  useEffect(() => {
    currentDialogueRef.current = {
      chapter: currentChapterIndex,
      scene: currentSceneIndex,
      dialogue: currentDialogueIndex,
    };
  }, [currentChapterIndex, currentSceneIndex, currentDialogueIndex]);

  // Load all bookmarks and highlights across books on mount, novel change, and auth change
  useEffect(() => {
    const uidScope = user?.uid ?? null;
    setActiveUserCacheScope(uidScope);
    const loadSavedData = async () => {
      const savedBookmarks = await getBookmarks(undefined, uidScope);
      setBookmarks(savedBookmarks);
      const savedHighlights = await getHighlights(undefined, uidScope);
      setHighlights(savedHighlights);
      const savedChats = await getBookChats(selectedNovelId || undefined, uidScope);
      setBookChats(savedChats);
    };
    loadSavedData();
  }, [selectedNovelId, user?.uid]);

  const currentChapter = novel
    ? chapters[currentChapterIndex] || chapters[0]
    : null;
  const currentScene = currentChapter
    ? currentChapter.scenes[currentSceneIndex] || currentChapter.scenes[0]
    : null;
  const currentDialogue = currentScene
    ? currentScene.dialogue[currentDialogueIndex] || currentScene.dialogue[0]
    : null;

  useEffect(() => {
    if (!novel || !currentChapter || !currentScene) {
      soundscapeEngine.setSceneContext(null);
      return;
    }
    soundscapeEngine.setSceneContext({
      chapterIndex: currentChapterIndex,
      chapterTitle: currentChapter.title,
      chapterMood: currentChapter.mood,
      sceneIndex: currentSceneIndex,
      sceneTitle: currentScene.title,
      sceneBackground: currentScene.background,
      sceneBackgroundDescription: currentScene.backgroundDescription,
      scenePrecedence: currentScene.precedence,
      sceneMood: currentScene.mood,
      dialogueEmotion: currentDialogue?.emotion,
    });
  }, [
    novel,
    currentChapterIndex,
    currentChapter,
    currentSceneIndex,
    currentScene,
    currentDialogue?.emotion,
  ]);

  currentDialogueTextRef.current = currentDialogue?.text || "";
  const currentCharacter = currentDialogue?.characterId
    ? (characters as any)[currentDialogue.characterId]
    : null;
  const currentCharacterIdRef = useRef<string | undefined>(currentCharacter?.id);
  currentCharacterIdRef.current = currentCharacter?.id;
  const isCurrentCharSpriteBusy = Boolean(
    currentCharacter?.id &&
      currentCharacter.id !== "narrator" &&
      (isGenerating[currentCharacter.id] || isCheckingSprite[currentCharacter.id]),
  );

  const readingChatContext = useMemo<ReadingChatContext | null>(() => {
    if (!novel || !selectedNovelId || !currentChapter || !currentScene || !currentDialogue) {
      return null;
    }
    const startIdx = Math.max(0, currentDialogueIndex - 8);
    const surroundingLines = currentScene.dialogue
      .slice(startIdx, currentDialogueIndex)
      .map((d) => ({
        speaker: d.characterId
          ? (characters as any)[d.characterId]?.name || d.characterId
          : "Narrator",
        text: d.text,
      }));
    const charactersSummary = Object.values(characters || {})
      .filter((c: any) => c && c.id !== "narrator" && c.name)
      .slice(0, 12)
      .map((c: any) => `- ${c.name}: ${c.description || ""}`)
      .join("\n");

    return {
      novelId: selectedNovelId,
      novelTitle: novel.metadata?.title || selectedNovelId,
      author: novel.metadata?.author,
      version: novel.version,
      chapterIndex: currentChapterIndex,
      chapterTitle: currentChapter.title,
      sceneIndex: currentSceneIndex,
      sceneTitle: currentScene.title,
      sceneDescription: currentScene.backgroundDescription,
      dialogueIndex: currentDialogueIndex,
      speaker: currentCharacter?.name || "Narrator",
      currentLine: currentDialogue.text,
      surroundingLines,
      charactersSummary,
    };
  }, [
    novel,
    selectedNovelId,
    currentChapter,
    currentChapterIndex,
    currentScene,
    currentSceneIndex,
    currentDialogue,
    currentDialogueIndex,
    currentCharacter,
    characters,
  ]);

  const shouldShowSprite = useMemo(() => {
    return !!(
      currentCharacter &&
      currentCharacter.id !== "narrator" &&
      (generatedSprites[currentCharacter.id] ||
        currentCharacter.image ||
        isGenerating[currentCharacter.id])
    );
  }, [currentCharacter, generatedSprites, isGenerating]);

  const dialoguePageKey = `${selectedNovelId || "book"}-${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
  const pageDirection = useDialoguePageDirection({
    novelId: selectedNovelId,
    chapterIndex: currentChapterIndex,
    sceneIndex: currentSceneIndex,
    dialogueIndex: currentDialogueIndex,
  });

  const setDialogueScrollEl = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) {
        dialogueScrollRef.current = el;
      } else if (
        dialogueScrollRef.current?.dataset.pageKey === dialoguePageKey
      ) {
        dialogueScrollRef.current = null;
      }
    },
    [dialoguePageKey],
  );

  const setDialogueTextEl = useCallback(
    (el: HTMLParagraphElement | null) => {
      if (el) {
        dialogueTextRef.current = el;
      } else if (
        dialogueTextRef.current?.dataset.pageKey === dialoguePageKey
      ) {
        dialogueTextRef.current = null;
      }
    },
    [dialoguePageKey],
  );

  const currentCharacterMood = useMemo(
    () =>
      deriveCharacterMood({
        dialogue: currentDialogue,
        scene: currentScene,
        dialogueIndex: currentDialogueIndex,
        character: currentCharacter,
      }),
    [currentDialogue, currentScene, currentDialogueIndex, currentCharacter],
  );

  useEffect(() => {
    setDismissedCharPopupKey(null);
    setDismissedDefPopupKey(null);
    setCharOverrideId(null);
  }, [selectedText]);

  const matchedSelectionCharacter = useMemo(() => {
    if (!selectedText || !novel?.characters) return null;
    const loc = selectionLocationRef.current;
    const targetChapterIdx = loc?.chapterIndex ?? currentChapterIndex;
    const targetSceneIdx = loc?.sceneIndex ?? currentSceneIndex;
    const targetDialogueIdx = loc?.dialogueIndex ?? currentDialogueIndex;
    const targetScene =
      chapters[targetChapterIdx]?.scenes?.[targetSceneIdx] ?? currentScene;
    const targetDialogue =
      targetScene?.dialogue?.[targetDialogueIdx] ?? currentDialogue;

    return findCharactersBySelectedWord({
      selectedText,
      characters: novel.characters,
      precedingText: selectionPrecedingText,
      activeSpeakerId: targetDialogue?.characterId,
      sceneDialogue: targetScene?.dialogue,
    });
  }, [
    selectedText,
    novel?.characters,
    selectionPrecedingText,
    chapters,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    currentScene,
    currentDialogue,
  ]);

  const hasMoodShifted = useMemo(() => {
    if (!currentCharacter || !currentScene?.dialogue || currentDialogueIndex <= 0) {
      return true;
    }
    for (let i = currentDialogueIndex - 1; i >= 0; i--) {
      const prevDialogue = currentScene.dialogue[i];
      if (!prevDialogue?.characterId || prevDialogue.characterId === "narrator") {
        continue;
      }
      const prevChar = (characters as any)[prevDialogue.characterId];
      if (!prevChar) continue;
      const prevMood = deriveCharacterMood({
        dialogue: prevDialogue,
        scene: currentScene,
        dialogueIndex: i,
        character: prevChar,
      });
      return (
        prevDialogue.characterId !== currentCharacter.id ||
        prevMood.id !== currentCharacterMood.id
      );
    }
    return true;
  }, [
    currentCharacter,
    currentScene,
    currentDialogueIndex,
    currentCharacterMood.id,
    characters,
  ]);

  const resolveBackground = useCallback(
    (chapterIdx: number, sceneIdx: number, dialogueIdx: number) => {
      if (!novel || !selectedNovelId) return "";
      const chapter = chapters[chapterIdx];
      if (!chapter) return "";
      const scene = chapter.scenes[sceneIdx];
      if (!scene) return "";

      const result = resolveSceneBackground(scene, dialogueIdx, {
        novelId: selectedNovelId,
        assetVersion,
        assetFilter,
        chapterIndex: chapterIdx,
        sceneIndex: sceneIdx,
        assets: allS3Assets,
        overrides: {
          globalPageImageOverrides,
          globalSceneImageOverrides,
          globalChapterImageOverrides,
          globalBackgroundOverrides,
        },
      });

      return result.url || "";
    },
    [
      novel,
      selectedNovelId,
      allS3Assets,
      globalPageImageOverrides,
      globalSceneImageOverrides,
      globalChapterImageOverrides,
      globalBackgroundOverrides,
      assetVersion,
      assetFilter,
      themesReadyVersion,
    ],
  );

  const resolveCharacterSprite = useCallback(
    (charId: string) => {
      if (!charId || charId === "narrator") return "";
      const char = (characters as any)[charId];
      if (!char) return "";
      const rawUrl = generatedSprites[charId] || char.image || "";
      if (typeof rawUrl !== "string" || !rawUrl) return "";
      if (rawUrl.startsWith("blob:") || rawUrl.startsWith("data:")) return rawUrl;
      const sanitized = sanitizeS3Url(rawUrl);
      if (!sanitized) return "";
      const separator = sanitized.includes("?") ? "&" : "?";
      return `${sanitized}${separator}v=${assetVersion}`;
    },
    [characters, generatedSprites, assetVersion],
  );

  const resolveLandingCharacterSprite = useCallback(
    (charId: string) => {
      if (!charId || charId === "narrator") return "";
      const char = landingModalNovel?.characters?.[charId];
      if (!char) return "";
      const rawUrl = landingModalSprites[charId] || char.image || "";
      if (typeof rawUrl !== "string" || !rawUrl) return "";
      if (rawUrl.startsWith("blob:") || rawUrl.startsWith("data:")) return rawUrl;
      const sanitized = sanitizeS3Url(rawUrl);
      if (!sanitized) return "";
      const separator = sanitized.includes("?") ? "&" : "?";
      return `${sanitized}${separator}v=${assetVersion}`;
    },
    [landingModalNovel, landingModalSprites, assetVersion],
  );

  const loadNovelForLandingModal = useCallback(
    async (novelId: string, fetchSprites: boolean = false) => {
      const metadata = allMetadata.find((m) => m.id === novelId);
      const allowed = metadata?.allowedVersions || ["unabridged", "abridged"];
      const preferredDefault: BookVersion = allowed.includes("unabridged")
        ? "unabridged"
        : allowed[0] || "abridged";
      let targetVersion: BookVersion = bookVersions[novelId] || preferredDefault;
      if (!allowed.includes(targetVersion)) {
        targetVersion = preferredDefault;
      } else if (!bookVersions[novelId]) {
        const unabridgedProg = getProgress(novelId, "unabridged");
        const abridgedProg = getProgress(novelId, "abridged");
        if (
          allowed.includes("abridged") &&
          abridgedProg &&
          Object.keys(abridgedProg.sceneProgress || {}).length >
            Object.keys(unabridgedProg?.sceneProgress || {}).length
        ) {
          targetVersion = "abridged";
        }
      }

      const data = await getNovelData(novelId, targetVersion);
      if (!data) return null;
      setLandingModalNovel(data);

      if (fetchSprites) {
        setLandingModalSprites({});
        void (async () => {
          try {
            const bundle = await fetchNovelAssetMetadata(novelId);
            setLandingModalSprites({
              ...bundle.assignmentSprites,
              ...bundle.s3Sprites,
            });
          } catch (err) {
            console.warn("Failed to load landing modal sprites:", err);
          }
        })();
      }

      return data;
    },
    [allMetadata, bookVersions],
  );

  const currentRawBackgroundUrl = resolveBackground(
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  );

  // Cleanup cached stage background blob URLs and pending revoke timers on unmount
  useEffect(() => {
    const cache = stageBgUrlCacheRef.current;
    const owned = ownedStageBgUrlsRef.current;
    const timers = revokeTimersRef.current;
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.length = 0;
      for (const val of owned) {
        if (val.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(val);
          } catch {}
        }
      }
      owned.clear();
      cache.clear();
      decodedStageBgRef.current.clear();
    };
  }, []);

  // Pre-decode & crossfade stage background smoothly without blanking out between scene transitions
  useEffect(() => {
    let active = true;

    const isFreshRequest = mainImageRefreshKey !== lastMainRefreshKeyRef.current;
    if (isFreshRequest) {
      lastMainRefreshKeyRef.current = mainImageRefreshKey;
      decodedStageBgRef.current.clear();
      for (const [k, v] of stageBgUrlCacheRef.current.entries()) {
        if (v.startsWith("blob:") && ownedStageBgUrlsRef.current.has(v)) {
          ownedStageBgUrlsRef.current.delete(v);
          const timerId = window.setTimeout(() => {
            try {
              URL.revokeObjectURL(v);
            } catch {}
          }, 1200);
          revokeTimersRef.current.push(timerId);
        }
        stageBgUrlCacheRef.current.delete(k);
      }
    }

    const switchedNovel = selectedNovelId !== lastStageBgNovelIdRef.current;
    if (switchedNovel) {
      lastStageBgNovelIdRef.current = selectedNovelId;
      setDisplayedStageBg(null);
    }

    if (isMenuOpen || !currentRawBackgroundUrl || isScenePaused) {
      if (!currentRawBackgroundUrl || isScenePaused) {
        setDisplayedStageBg(null);
      }
      return () => {
        active = false;
      };
    }

    const sanitizedBgUrl = sanitizeS3Url(currentRawBackgroundUrl);
    const cacheKey = sanitizedBgUrl;
    const fullBgKey = `${selectedNovelId || "novel"}:${cacheKey}#${mainImageRefreshKey}`;

    const commitDecodedBackground = async (resolvedSrc: string) => {
      try {
        if (!decodedStageBgRef.current.has(fullBgKey) || isFreshRequest) {
          const probe = new Image();
          probe.referrerPolicy = "no-referrer";
          probe.src = resolvedSrc;
          if (typeof probe.decode === "function") {
            await probe.decode().catch(() => {});
          } else {
            await new Promise<void>((resolve) => {
              probe.onload = () => resolve();
              probe.onerror = () => resolve();
            });
          }
          decodedStageBgRef.current.add(fullBgKey);
        }
      } catch {}

      if (!active) return;
      setDisplayedStageBg((prev) => {
        if (
          prev &&
          prev.key === fullBgKey &&
          prev.url === resolvedSrc &&
          !isFreshRequest
        ) {
          return prev;
        }
        return { key: fullBgKey, url: resolvedSrc };
      });
    };

    const storeStageBgUrl = (key: string, url: string) => {
      stageBgUrlCacheRef.current.delete(key);
      stageBgUrlCacheRef.current.set(key, url);
      while (stageBgUrlCacheRef.current.size > MEMORY_BUDGET.maxStageBgUrls) {
        const oldestKey = stageBgUrlCacheRef.current.keys().next().value;
        if (!oldestKey || oldestKey === key) break;
        const oldVal = stageBgUrlCacheRef.current.get(oldestKey);
        stageBgUrlCacheRef.current.delete(oldestKey);
        if (oldVal?.startsWith("blob:") && ownedStageBgUrlsRef.current.has(oldVal)) {
          ownedStageBgUrlsRef.current.delete(oldVal);
          const timerId = window.setTimeout(() => {
            try {
              URL.revokeObjectURL(oldVal);
            } catch {}
          }, 1200);
          revokeTimersRef.current.push(timerId);
        }
      }
    };

    const loadAndCache = async () => {
      try {
        if (!isFreshRequest && stageBgUrlCacheRef.current.has(cacheKey)) {
          const memUrl = stageBgUrlCacheRef.current.get(cacheKey)!;
          storeStageBgUrl(cacheKey, memUrl);
          await commitDecodedBackground(memUrl);
          return;
        }

        if (!isFreshRequest) {
          const sharedCachedUrl = getCachedAssetObjectUrl(
            sanitizedBgUrl,
            "backgrounds",
          );
          if (sharedCachedUrl) {
            storeStageBgUrl(cacheKey, sharedCachedUrl);
            await commitDecodedBackground(sharedCachedUrl);
            return;
          }
        }

        const cachedBlob = await preloadCachedAsset(
          sanitizedBgUrl,
          "backgrounds",
          isFreshRequest,
        );
        if (cachedBlob && active) {
          const sharedUrl = getCachedAssetObjectUrl(
            sanitizedBgUrl,
            "backgrounds",
          );
          let objectUrl: string;
          if (sharedUrl) {
            objectUrl = sharedUrl;
          } else {
            objectUrl = URL.createObjectURL(cachedBlob);
            ownedStageBgUrlsRef.current.add(objectUrl);
          }
          storeStageBgUrl(cacheKey, objectUrl);
          await commitDecodedBackground(objectUrl);
          return;
        }

        if (active) {
          await commitDecodedBackground(resolveBackendUrl(sanitizedBgUrl));
        }
      } catch (e) {
        if (!String(e).includes("Failed to fetch")) {
          console.error("Background cache error:", e);
        }
        if (active) {
          await commitDecodedBackground(resolveBackendUrl(sanitizedBgUrl));
        }
      }
    };

    void loadAndCache();

    return () => {
      active = false;
    };
  }, [
    selectedNovelId,
    isMenuOpen,
    currentRawBackgroundUrl,
    currentChapterIndex,
    currentSceneIndex,
    mainImageRefreshKey,
    isScenePaused,
  ]);

  // Mark Visual Stage view ready once mounted, its initial scene backdrop has settled, and painted
  useEffect(() => {
    if (
      !readerViewSessionKey ||
      readerViewMode !== "visual" ||
      readyReaderViewKey === readerViewSessionKey
    ) {
      return;
    }

    const isStageBgReady =
      !currentRawBackgroundUrl ||
      Boolean(
        selectedNovelId &&
          displayedStageBg?.key?.startsWith(`${selectedNovelId}:`),
      );

    let cancelled = false;
    let raf1: number | null = null;
    let raf2: number | null = null;
    let fallbackTimer: number | null = null;

    const notifyPaintedReady = () => {
      raf1 = requestAnimationFrame(() => {
        if (cancelled) return;
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          setReadyReaderViewKey((prev) =>
            prev === readerViewSessionKey ? prev : readerViewSessionKey,
          );
        });
      });
    };

    if (isStageBgReady) {
      notifyPaintedReady();
    } else {
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        if (!cancelled) {
          notifyPaintedReady();
        }
      }, 1200);
    }

    return () => {
      cancelled = true;
      if (raf1 !== null) cancelAnimationFrame(raf1);
      if (raf2 !== null) cancelAnimationFrame(raf2);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [
    readerViewSessionKey,
    readerViewMode,
    readyReaderViewKey,
    currentRawBackgroundUrl,
    displayedStageBg?.key,
    selectedNovelId,
  ]);

  const clearPendingAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    pendingAutoAdvanceCoordRef.current = null;
    setIsAutoAdvancePending(false);
  }, []);

  const handleStopAudio = (options?: {
    preserveSilentPlay?: boolean;
    preserveAutoAdvancePending?: boolean;
  }) => {
    audioRequestIdRef.current += 1;
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    if (!options?.preserveAutoAdvancePending) {
      pendingAutoAdvanceCoordRef.current = null;
      setIsAutoAdvancePending(false);
    }
    stopAudio();
    setIsAudioLoading(false);
    setIsAudioStarting(false);
    setIsAudioPlaying(false);
    setIsAudioPaused(false);
    audioPlaybackProgressStore.reset();
    if (!options?.preserveSilentPlay) {
      setIsVisualSilentPlaying(false);
    }
    silentPlaybackProgressStore.reset();
  };

  const handleQuickJumpTo = (cIdx: number, sIdx: number, dIdx = 0) => {
    handleStopAudio();
    unlockAudio();
    soundscapeEngine.resume();
    setIsScenePaused(false);
    isManualPausedRef.current = false;
    setIsManualPaused(false);
    setCurrentChapterIndex(cIdx);
    setCurrentSceneIndex(sIdx);
    setCurrentDialogueIndex(dIdx);
    setJumpRequestNonce((n) => n + 1);
    setHistory([]);
    setIsQuickJumpOpen(false);
    setIsChapterMenuOpen(false);
    setOpenVisualNavMenu(null);
    setIsMenuOpen(false);
  };

  const handleJumpToVocabPassage = (
    cIdx: number,
    sIdx: number,
    dIdx: number,
  ) => {
    handleStopAudio();
    unlockAudio();
    soundscapeEngine.resume();
    setIsScenePaused(false);
    isManualPausedRef.current = false;
    setIsManualPaused(false);
    setCurrentChapterIndex(cIdx);
    setCurrentSceneIndex(sIdx);
    setCurrentDialogueIndex(dIdx);
    setJumpRequestNonce((n) => n + 1);
    setHistory([]);
    setIsVocabularyOpen(false);
    setIsMenuOpen(false);
  };

  const allKnownTags = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    const collect = (tags?: string[]) => {
      if (!tags) return;
      for (const t of tags) {
        const key = t.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: t, count: 1 });
        }
      }
    };
    bookmarks.forEach((b) => collect(b.tags));
    highlights.forEach((h) => collect(h.tags));
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((item) => item.label);
  }, [bookmarks, highlights]);

  const handleSaveBookmark = (
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => {
    const cIdx =
      typeof targetChapterIdx === "number"
        ? targetChapterIdx
        : currentChapterIndex;
    const sIdx =
      typeof targetSceneIdx === "number" ? targetSceneIdx : currentSceneIndex;
    const dIdx =
      typeof targetDialogueIdx === "number"
        ? targetDialogueIdx
        : currentDialogueIndex;
    const targetChap = chapters[cIdx];
    const targetSc = targetChap?.scenes?.[sIdx];
    const targetLine = targetSc?.dialogue?.[dIdx];
    if (!novel || !selectedNovelId || !targetChap || !targetSc || !targetLine) return;
    const now = Date.now();
    if (now - lastActionTime.current < DEBOUNCE_DELAY) return;
    lastActionTime.current = now;

    const activeVersion: BookVersion =
      novel.version || bookVersions[selectedNovelId] || "unabridged";

    const existing = bookmarks.find(
      (b) =>
        b.novelId === selectedNovelId &&
        (!b.version || b.version === activeVersion) &&
        b.chapterIndex === cIdx &&
        b.sceneIndex === sIdx &&
        b.dialogueIndex === dIdx,
    );

    const preview =
      targetLine.text.length > 140
        ? targetLine.text.substring(0, 140) + "..."
        : targetLine.text;

    setAnnotationDialogState({
      mode: "bookmark",
      existingBookmark: existing,
      targetChapterIndex: cIdx,
      targetSceneIndex: sIdx,
      targetDialogueIndex: dIdx,
      chapterTitle: targetChap.title,
      sceneTitle: targetSc.title,
      excerptText: existing?.previewText || preview,
    });
  };

  const handleUpdateBookmark = async (
    bookmark: Bookmark,
    note?: string,
    tags?: string[],
  ) => {
    const updated = await saveBookmark(
      {
        ...bookmark,
        note,
        tags,
        updatedAt: Date.now(),
      },
      user?.uid,
    );
    setBookmarks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    setErrorMessage("Bookmark updated!");
    setTimeout(() => setErrorMessage(null), 2000);
  };

  const handleDeleteBookmark = async (bookmark: Bookmark) => {
    await deleteBookmark(bookmark.id, bookmark.novelId, user?.uid);
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmark.id));
  };

  const bookmarkedChapterSceneKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!selectedNovelId) return keys;
    const activeVersion: BookVersion =
      novel?.version || bookVersions[selectedNovelId] || "unabridged";
    for (const b of bookmarks) {
      if (b.novelId !== selectedNovelId) continue;
      if (b.version && b.version !== activeVersion) continue;
      if (b.dialogueIndex !== 0) continue;
      keys.add(`${b.chapterIndex}:${b.sceneIndex}`);
    }
    return keys;
  }, [bookmarks, selectedNovelId, novel?.version, bookVersions]);

  const novelBookmarkCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const b of bookmarks) {
      counts[b.novelId] = (counts[b.novelId] || 0) + 1;
    }
    return counts;
  }, [bookmarks]);

  const novelHighlightCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const h of highlights) {
      counts[h.novelId] = (counts[h.novelId] || 0) + 1;
    }
    return counts;
  }, [highlights]);

  const handleToggleChapterBookmark = async (
    chapterIndex: number,
    sceneIndex: number = 0,
  ) => {
    const targetChap = chapters[chapterIndex];
    const targetSc = targetChap?.scenes?.[sceneIndex];
    const targetLine = targetSc?.dialogue?.[0];
    if (!novel || !selectedNovelId || !targetChap || !targetSc || !targetLine) {
      return;
    }

    const activeVersion: BookVersion =
      novel.version || bookVersions[selectedNovelId] || "unabridged";
    const lockKey = `${selectedNovelId}:${activeVersion}:${chapterIndex}:${sceneIndex}`;
    if (pendingChapterBookmarkKeysRef.current.has(lockKey)) return;
    pendingChapterBookmarkKeysRef.current.add(lockKey);

    try {
      const existing = bookmarks.find(
        (b) =>
          b.novelId === selectedNovelId &&
          (!b.version || b.version === activeVersion) &&
          b.chapterIndex === chapterIndex &&
          b.sceneIndex === sceneIndex &&
          b.dialogueIndex === 0,
      );

      if (existing) {
        await handleDeleteBookmark(existing);
        setErrorMessage(
          sceneIndex === 0
            ? "Chapter bookmark removed"
            : "Scene bookmark removed",
        );
        setTimeout(() => setErrorMessage(null), 2000);
        return;
      }

      const rawPreview = targetLine.text.trim();
      const preview =
        rawPreview.length > 140
          ? rawPreview.substring(0, 140) + "..."
          : rawPreview;

      const newBookmark: Bookmark = {
        id: crypto.randomUUID(),
        novelId: selectedNovelId,
        version: activeVersion,
        chapterIndex,
        sceneIndex,
        dialogueIndex: 0,
        timestamp: Date.now(),
        chapterTitle: targetChap.title,
        sceneTitle: targetSc.title,
        previewText: preview,
        uid: user?.uid,
      };
      const saved = await saveBookmark(newBookmark, user?.uid);
      setBookmarks((prev) => [saved, ...prev]);
      setErrorMessage(
        sceneIndex === 0 ? "Chapter bookmarked!" : "Scene bookmarked!",
      );
      setTimeout(() => setErrorMessage(null), 2000);
    } finally {
      pendingChapterBookmarkKeysRef.current.delete(lockKey);
    }
  };

  const jumpToSavedLocation = async (target: {
    novelId: string;
    version?: BookVersion;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    chapterTitle?: string;
    sceneTitle?: string;
    matchText?: string;
    highlightId?: string;
  }) => {
    handleStopAudio();
    unlockAudio();
    soundscapeEngine.resume();
    setIsScenePaused(false);
    setIsManualPaused(false);
    setHistory([]);
    setIsBookmarksOpen(false);
    setIsReadingHistoryOpen(false);
    skipProgressRestoreNovelRef.current = target.novelId;

    const metadata = allMetadata.find((m) => m.id === target.novelId);
    const activeVersion: BookVersion =
      (target.novelId === selectedNovelId && novel?.version) ||
      bookVersions[target.novelId] ||
      "unabridged";
    const desiredVersion: BookVersion =
      target.version &&
      (!metadata?.allowedVersions || metadata.allowedVersions.includes(target.version))
        ? target.version
        : activeVersion;

    if (target.novelId === selectedNovelId && novel && activeVersion === desiredVersion) {
      const resolved = resolveJumpCoordinates(novel, target);

      // If an older bookmark/highlight lacks `version` and didn't match text in the current edition,
      // check the alternate edition before settling on clamped coordinates.
      if (!resolved.matchedText && target.matchText && !target.version) {
        const altVersion: BookVersion =
          activeVersion === "abridged" ? "unabridged" : "abridged";
        const isAltAllowed =
          !metadata?.allowedVersions || metadata.allowedVersions.includes(altVersion);
        if (isAltAllowed) {
          try {
            const altData = await getNovelData(target.novelId, altVersion);
            if (altData) {
              const altResolved = resolveJumpCoordinates(altData, target);
              if (altResolved.matchedText) {
                pendingJumpRef.current = {
                  ...target,
                  version: altVersion,
                };
                setBookVersions((prev) => ({
                  ...prev,
                  [target.novelId]: altVersion,
                }));
                setNovel(null);
                setIsMenuOpen(false);
                return;
              }
            }
          } catch (e) {
            console.warn("Alternate edition lookup failed:", e);
          }
        }
      }

      if (target.highlightId) {
        const targetHl = highlightsRef.current.find(
          (h) => h.id === target.highlightId,
        );
        if (targetHl) {
          const resolvedCh = novel.chapters?.[resolved.chapterIndex];
          const resolvedSc = resolvedCh?.scenes?.[resolved.sceneIndex];
          const needsHeal =
            targetHl.chapterIndex !== resolved.chapterIndex ||
            targetHl.sceneIndex !== resolved.sceneIndex ||
            targetHl.dialogueIndex !== resolved.dialogueIndex ||
            (targetHl.version && targetHl.version !== activeVersion);
          if (needsHeal) {
            const healed: Highlight = {
              ...targetHl,
              version: activeVersion,
              chapterIndex: resolved.chapterIndex,
              sceneIndex: resolved.sceneIndex,
              dialogueIndex: resolved.dialogueIndex,
              chapterTitle: resolvedCh?.title || targetHl.chapterTitle,
              sceneTitle: resolvedSc?.title || targetHl.sceneTitle,
            };
            setHighlights((prev) =>
              prev.map((h) => (h.id === healed.id ? healed : h)),
            );
            void saveHighlight(healed, user?.uid).catch(() => {});
          }
          if (
            targetHl.aiInsight?.trim() ||
            targetHl.source === "companion" ||
            targetHl.note?.trim() ||
            (targetHl.tags && targetHl.tags.length > 0)
          ) {
            setIsSideNotesCollapsed(false);
          }
          triggerAppliedHighlightAnimation(
            resolved.chapterIndex,
            resolved.sceneIndex,
            resolved.dialogueIndex,
            targetHl.text,
          );
        }
      }

      pendingJumpRef.current = null;
      setCurrentChapterIndex(resolved.chapterIndex);
      setCurrentSceneIndex(resolved.sceneIndex);
      setCurrentDialogueIndex(resolved.dialogueIndex);
      setJumpRequestNonce((n) => n + 1);
      setIsMenuOpen(false);
    } else {
      pendingJumpRef.current = {
        novelId: target.novelId,
        version: target.version,
        chapterIndex: target.chapterIndex,
        sceneIndex: target.sceneIndex,
        dialogueIndex: target.dialogueIndex,
        chapterTitle: target.chapterTitle,
        sceneTitle: target.sceneTitle,
        matchText: target.matchText,
        highlightId: target.highlightId,
      };
      if (desiredVersion !== (bookVersions[target.novelId] || "unabridged")) {
        setBookVersions((prev) => ({
          ...prev,
          [target.novelId]: desiredVersion,
        }));
      }
      if (target.novelId !== selectedNovelId || novel !== null) {
        setNovel(null);
      }
      setSelectedNovelId(target.novelId);
    }
  };

  const handleOpenReadingSessionInReader = async (
    session: ReadingSessionRecord,
  ) => {
    if (!session?.novelId) return;
    if (!selectedNovelId) {
      landingScrollYRef.current = window.scrollY;
    }
    setIsSessionLogOpen(false);

    const resolved = resolveSessionReadingLocation(session, user?.uid);
    if (resolved) {
      await jumpToSavedLocation(resolved);
      return;
    }

    const metadata = allMetadata.find((m) => m.id === session.novelId);
    const desiredVersion: BookVersion =
      session.version &&
      (!metadata?.allowedVersions || metadata.allowedVersions.includes(session.version))
        ? session.version
        : bookVersions[session.novelId] || "unabridged";

    const progress = getProgress(session.novelId, desiredVersion);
    let chapterIndex = progress.lastPosition?.chapterIndex ?? 0;
    let sceneIndex = progress.lastPosition?.sceneIndex ?? 0;
    let dialogueIndex = progress.lastPosition?.dialogueIndex ?? 0;

    if (session.chapterTitle || session.sceneTitle) {
      try {
        const targetNovel =
          novel &&
          novel.metadata.id === session.novelId &&
          (novel.version || "unabridged") === desiredVersion
            ? novel
            : await getNovelData(session.novelId, desiredVersion);
        const chapters = targetNovel?.chapters || [];
        if (chapters.length > 0) {
          const normTitle = (s?: string) =>
            (s || "").replace(/\s+/g, " ").trim().toLowerCase();
          const wantCh = normTitle(session.chapterTitle);
          const wantSc = normTitle(session.sceneTitle);

          let matchedCh = -1;
          if (wantCh) {
            matchedCh = chapters.findIndex((c) => normTitle(c.title) === wantCh);
            if (matchedCh < 0) {
              matchedCh = chapters.findIndex(
                (c) =>
                  normTitle(c.title).includes(wantCh) ||
                  wantCh.includes(normTitle(c.title)),
              );
            }
          }

          let matchedSc = -1;
          if (matchedCh >= 0 && wantSc) {
            const scenes = chapters[matchedCh]?.scenes || [];
            matchedSc = scenes.findIndex((s) => normTitle(s.title) === wantSc);
            if (matchedSc < 0) {
              matchedSc = scenes.findIndex(
                (s) =>
                  normTitle(s.title).includes(wantSc) ||
                  wantSc.includes(normTitle(s.title)),
              );
            }
          } else if (matchedCh < 0 && wantSc) {
            for (let ci = 0; ci < chapters.length; ci++) {
              const scenes = chapters[ci]?.scenes || [];
              const si = scenes.findIndex((s) => normTitle(s.title) === wantSc);
              if (si >= 0) {
                matchedCh = ci;
                matchedSc = si;
                break;
              }
            }
          }

          if (matchedCh >= 0) {
            chapterIndex = matchedCh;
            sceneIndex = matchedSc >= 0 ? matchedSc : 0;
            const recordedSceneDialogue =
              progress.sceneProgress[`${chapterIndex}:${sceneIndex}`];
            if (
              typeof recordedSceneDialogue === "number" &&
              Number.isFinite(recordedSceneDialogue) &&
              recordedSceneDialogue >= 0
            ) {
              dialogueIndex = recordedSceneDialogue;
            } else {
              dialogueIndex = 0;
            }
          }
        }
      } catch {
        // Fall back to saved book progress below
      }
    }

    await jumpToSavedLocation({
      novelId: session.novelId,
      version: desiredVersion,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
      chapterTitle: session.chapterTitle,
      sceneTitle: session.sceneTitle,
    });
  };

  const handleLoadBookmark = (bookmark: Bookmark) => {
    lastActionTime.current = Date.now();
    void jumpToSavedLocation({
      novelId: bookmark.novelId,
      version: bookmark.version,
      chapterIndex: bookmark.chapterIndex,
      sceneIndex: bookmark.sceneIndex,
      dialogueIndex: bookmark.dialogueIndex,
      chapterTitle: bookmark.chapterTitle,
      sceneTitle: bookmark.sceneTitle,
      matchText: bookmark.previewText,
    });
  };

  const handleSaveHighlight = async (
    textToSave?: string,
    aiInsight?: string,
    source: "reading" | "companion" = "reading",
    color?: string,
    note?: string,
    tags?: string[],
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ): Promise<Highlight | null> => {
    const text = (textToSave || selectedText || "").trim();
    const cIdx =
      targetChapterIdx ??
      selectionLocationRef.current?.chapterIndex ??
      currentChapterIndex;
    const sIdx =
      targetSceneIdx ??
      selectionLocationRef.current?.sceneIndex ??
      currentSceneIndex;
    const dIdx =
      targetDialogueIdx ??
      selectionLocationRef.current?.dialogueIndex ??
      currentDialogueIndex;
    const targetChap = chapters[cIdx];
    const targetSc = targetChap?.scenes?.[sIdx];
    const targetLine = targetSc?.dialogue?.[dIdx];
    if (!text || !novel || !selectedNovelId || !targetChap || !targetSc || !targetLine) {
      return null;
    }

    const existing = highlights.find(
      (h) =>
        h.novelId === selectedNovelId &&
        h.chapterIndex === cIdx &&
        h.sceneIndex === sIdx &&
        h.dialogueIndex === dIdx &&
        h.text === text &&
        h.source === source,
    );

    if (existing) {
      if (note !== undefined || tags !== undefined) {
        const updated = await saveHighlight(
          {
            ...existing,
            note,
            tags,
            updatedAt: Date.now(),
          },
          user?.uid,
        );
        setHighlights((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
        triggerAppliedHighlightAnimation(cIdx, sIdx, dIdx, text);
        setErrorMessage("Highlight note & tags updated!");
        setTimeout(() => setErrorMessage(null), 2000);
        return updated;
      }
      triggerAppliedHighlightAnimation(cIdx, sIdx, dIdx, text);
      clearAllTextSelection();
      setErrorMessage("Already saved to Highlights!");
      setTimeout(() => setErrorMessage(null), 2000);
      return existing;
    }

    const newHighlight: Highlight = {
      id: crypto.randomUUID(),
      novelId: selectedNovelId,
      version: novel.version || bookVersions[selectedNovelId] || "unabridged",
      chapterIndex: cIdx,
      sceneIndex: sIdx,
      dialogueIndex: dIdx,
      timestamp: Date.now(),
      chapterTitle: targetChap.title,
      sceneTitle: targetSc.title,
      text,
      aiInsight,
      source,
      color: color || "#fef08a",
      note,
      tags,
      uid: user?.uid,
    };

    const saved = await saveHighlight(newHighlight, user?.uid);
    setHighlights((prev) => [saved, ...prev]);
    triggerAppliedHighlightAnimation(cIdx, sIdx, dIdx, text);
    setErrorMessage(
      source === "companion"
        ? "AI Companion insight saved to Highlights!"
        : "Passage saved to Highlights!",
    );
    setTimeout(() => setErrorMessage(null), 2500);

    // Clear selection
    clearAllTextSelection();
    return saved;
  };

  const handleOpenAnnotateHighlight = (
    textToSave?: string,
    aiInsight?: string,
    source: "reading" | "companion" = "reading",
    targetDialogueIdx?: number,
    targetChapterIdx?: number,
    targetSceneIdx?: number,
  ) => {
    const text = (textToSave || selectedText || "").trim();
    const cIdx =
      targetChapterIdx ??
      selectionLocationRef.current?.chapterIndex ??
      currentChapterIndex;
    const sIdx =
      targetSceneIdx ??
      selectionLocationRef.current?.sceneIndex ??
      currentSceneIndex;
    const dIdx =
      targetDialogueIdx ??
      selectionLocationRef.current?.dialogueIndex ??
      currentDialogueIndex;
    const targetChap = chapters[cIdx];
    const targetSc = targetChap?.scenes?.[sIdx];
    const targetLine = targetSc?.dialogue?.[dIdx];
    if (!text || !novel || !selectedNovelId || !targetChap || !targetSc || !targetLine) {
      return;
    }

    const existing = highlights.find(
      (h) =>
        h.novelId === selectedNovelId &&
        h.chapterIndex === cIdx &&
        h.sceneIndex === sIdx &&
        h.dialogueIndex === dIdx &&
        h.text === text &&
        h.source === source,
    );

    setAnnotationDialogState({
      mode: "highlight",
      existingHighlight: existing,
      highlightText: text,
      highlightAiInsight: aiInsight,
      highlightSource: source,
      targetChapterIndex: cIdx,
      targetSceneIndex: sIdx,
      targetDialogueIndex: dIdx,
      chapterTitle: targetChap.title,
      sceneTitle: targetSc.title,
      excerptText: text,
    });
  };

  const handleUpdateHighlight = async (
    highlight: Highlight,
    note?: string,
    tags?: string[],
  ) => {
    const updated = await saveHighlight(
      {
        ...highlight,
        note,
        tags,
        updatedAt: Date.now(),
      },
      user?.uid,
    );
    setHighlights((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
    triggerAppliedHighlightAnimation(
      updated.chapterIndex,
      updated.sceneIndex,
      updated.dialogueIndex,
      updated.text,
    );
    setErrorMessage("Highlight updated!");
    setTimeout(() => setErrorMessage(null), 2000);
  };

  const handleDeleteHighlight = async (highlight: Highlight) => {
    await deleteHighlight(highlight.id, highlight.novelId, user?.uid);
    setHighlights((prev) => prev.filter((h) => h.id !== highlight.id));
  };

  const resolveEffectiveBookVersion = (novelId: string): BookVersion => {
    const meta = allMetadata.find((m) => m.id === novelId);
    const requested: BookVersion =
      bookVersions[novelId] ||
      (novel && novel.metadata.id === novelId ? novel.version : undefined) ||
      "unabridged";
    if (meta?.allowedVersions && !meta.allowedVersions.includes(requested)) {
      return meta.allowedVersions[0];
    }
    return requested;
  };

  const handleResolveDiscoveredHighlightLocations = async (
    novelId: string,
    candidates: DiscoveredHighlightCandidate[],
  ): Promise<Record<string, MatchedHighlightLocation>> => {
    const targetVersion: BookVersion = resolveEffectiveBookVersion(novelId);
    let targetChapters =
      novel &&
      novel.metadata.id === novelId &&
      (novel.version || "unabridged") === targetVersion
        ? novel.chapters || []
        : [];

    if (targetChapters.length === 0) {
      try {
        const loaded = await getNovelData(novelId, targetVersion);
        targetChapters = loaded?.chapters || [];
      } catch {
        targetChapters = [];
      }
    }

    const resolved: Record<string, MatchedHighlightLocation> = {};
    for (const candidate of candidates) {
      resolved[candidate.id] = resolveDiscoveredHighlightLocation(
        candidate,
        targetChapters,
      );
    }
    return resolved;
  };

  const handleImportHighlights = async (
    novelId: string,
    items: Array<{
      candidate: DiscoveredHighlightCandidate;
      location?: MatchedHighlightLocation;
    }>,
  ): Promise<{
    importedCount: number;
    skippedDuplicates: number;
    matchedCount: number;
  }> => {
    if (!novelId || items.length === 0) {
      return { importedCount: 0, skippedDuplicates: 0, matchedCount: 0 };
    }

    const targetVersion: BookVersion = resolveEffectiveBookVersion(novelId);
    const needsLookup = items.some((item) => !item.location);
    let targetChapters =
      novel &&
      novel.metadata.id === novelId &&
      (novel.version || "unabridged") === targetVersion
        ? novel.chapters || []
        : [];

    if (needsLookup && targetChapters.length === 0) {
      try {
        const loaded = await getNovelData(novelId, targetVersion);
        targetChapters = loaded?.chapters || [];
      } catch {
        targetChapters = [];
      }
    }

    const existingKeys = new Set(
      highlights
        .filter((h) => h.novelId === novelId)
        .map((h) => normalizeHighlightKey(h.text)),
    );

    const savedHighlights: Highlight[] = [];
    let skippedDuplicates = 0;
    let matchedCount = 0;
    const baseTime = Date.now();

    for (let idx = 0; idx < items.length; idx++) {
      const { candidate } = items[idx];
      const loc =
        items[idx].location ||
        resolveDiscoveredHighlightLocation(candidate, targetChapters);

      const useVerbatim =
        loc.matchConfidence === "exact" &&
        loc.matchedText &&
        loc.matchedText.length >= Math.floor(candidate.quote.length * 0.72);
      const passageText = (useVerbatim ? loc.matchedText! : candidate.quote)
        .trim()
        .slice(0, 4800);
      const key = normalizeHighlightKey(passageText);
      const altKey = normalizeHighlightKey(candidate.quote);

      if (!key || existingKeys.has(key) || (altKey && existingKeys.has(altKey))) {
        skippedDuplicates += 1;
        continue;
      }

      existingKeys.add(key);
      if (altKey) existingKeys.add(altKey);
      if (loc.matched) matchedCount += 1;

      const insightLines: string[] = [];
      if (candidate.speaker && candidate.speaker.toLowerCase() !== "narrator") {
        insightLines.push(`**Speaker:** ${candidate.speaker}`);
      }
      if (candidate.insight) {
        insightLines.push(candidate.insight);
      }
      if (!loc.matched && candidate.chapterHint) {
        insightLines.push(`*Suggested location:* ${candidate.chapterHint}`);
      }

      const normalizedTags = Array.from(
        new Set(
          [...(candidate.tags || []), "popular"]
            .map((t) => t.trim().replace(/^#+/, "").slice(0, 40))
            .filter(Boolean),
        ),
      ).slice(0, 6);

      const newHighlight: Highlight = {
        id: `hl-ai-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        novelId,
        version: targetVersion,
        chapterIndex: Math.max(0, loc.chapterIndex),
        sceneIndex: Math.max(0, loc.sceneIndex),
        dialogueIndex: Math.max(0, loc.dialogueIndex),
        timestamp: baseTime - idx,
        chapterTitle: (
          loc.chapterTitle ||
          candidate.chapterHint ||
          "Popular Highlights"
        ).slice(0, 190),
        sceneTitle: (
          loc.sceneTitle ||
          candidate.speaker ||
          "Curated Passage"
        ).slice(0, 190),
        text: passageText,
        aiInsight: insightLines.join("\n\n").slice(0, 9000) || undefined,
        source: "companion",
        color: "#fde68a",
        tags: normalizedTags,
        uid: user?.uid,
      };

      const saved = await saveHighlight(newHighlight, user?.uid);
      savedHighlights.push(saved);
    }

    if (savedHighlights.length > 0) {
      setHighlights((prev) => [...savedHighlights, ...prev]);
      setErrorMessage(
        `Imported ${savedHighlights.length} ${
          savedHighlights.length === 1 ? "highlight" : "highlights"
        }!`,
      );
      setTimeout(() => setErrorMessage(null), 2800);
    }

    return {
      importedCount: savedHighlights.length,
      skippedDuplicates,
      matchedCount,
    };
  };

  const handleCopyHighlight = async (highlight: Highlight) => {
    try {
      const parts = [`"${highlight.text}" — ${highlight.chapterTitle}`];
      if (highlight.note) {
        parts.push(`Note: ${highlight.note}`);
      }
      if (highlight.tags && highlight.tags.length > 0) {
        parts.push(`Tags: ${highlight.tags.map((t) => `#${t}`).join(" ")}`);
      }
      if (highlight.aiInsight) {
        parts.push(`AI Companion Insight:\n${highlight.aiInsight}`);
      }
      await navigator.clipboard.writeText(parts.join("\n\n"));
      setCopiedHighlightId(highlight.id);
      setTimeout(() => setCopiedHighlightId(null), 2000);
    } catch (e) {
      console.error("Failed to copy highlight:", e);
    }
  };

  const handleOpenQuoteShare = useCallback((payload: QuoteSharePayload) => {
    handleStopAudio();
    setQuoteSharePayload(payload);
  }, []);

  const handleShareHighlightQuote = useCallback(
    (highlight: Highlight) => {
      const meta = allMetadata.find((m) => m.id === highlight.novelId);
      handleOpenQuoteShare({
        text: highlight.text,
        bookTitle: meta?.title || novel?.metadata?.title || highlight.novelId,
        author: meta?.author || novel?.metadata?.author || "",
        chapterTitle: highlight.chapterTitle,
        coverImage: meta?.coverImage || novel?.metadata?.coverImage,
      });
    },
    [allMetadata, novel, handleOpenQuoteShare],
  );

  const handleLoadHighlight = (highlight: Highlight) => {
    lastActionTime.current = Date.now();
    if (
      highlight.aiInsight?.trim() ||
      highlight.source === "companion" ||
      highlight.note?.trim() ||
      (highlight.tags && highlight.tags.length > 0)
    ) {
      setIsSideNotesCollapsed(false);
    }
    void jumpToSavedLocation({
      novelId: highlight.novelId,
      version: highlight.version,
      chapterIndex: highlight.chapterIndex,
      sceneIndex: highlight.sceneIndex,
      dialogueIndex: highlight.dialogueIndex,
      chapterTitle: highlight.chapterTitle,
      sceneTitle: highlight.sceneTitle,
      matchText: highlight.text,
      highlightId: highlight.id,
    });
  };

  const handleSelectCharacterFromSearch = (novelId: string, characterId: string) => {
    setIsLibrarySearchOpen(false);
    if (selectedNovelId === novelId && novel) {
      setLandingModalNovel(null);
      setLandingModalSprites({});
      setDramatisPersonaeInitialCharId(characterId);
      setIsDramatisPersonaeOpen(true);
      return;
    }
    void loadNovelForLandingModal(novelId, true).then((loaded) => {
      if (loaded) {
        setDramatisPersonaeInitialCharId(characterId);
        setIsDramatisPersonaeOpen(true);
      }
    });
  };

  const handleSelectHighlightFromSearch = (highlight: Highlight) => {
    if (!selectedNovelId) {
      landingScrollYRef.current = window.scrollY;
    }
    setIsLibrarySearchOpen(false);
    handleLoadHighlight(highlight);
  };

  const handleSelectBookmarkFromSearch = (bookmark: Bookmark) => {
    if (!selectedNovelId) {
      landingScrollYRef.current = window.scrollY;
    }
    setIsLibrarySearchOpen(false);
    handleLoadBookmark(bookmark);
  };

  const handleSelectChatFromSearch = (session: BookChatSession) => {
    setIsLibrarySearchOpen(false);
    setBookChats((prev) =>
      prev.some((c) => c.id === session.id) ? prev : [session, ...prev],
    );
    if (selectedNovelId === session.novelId && novel) {
      setRequestedChatId(session.id);
      setIsChatOpen(true);
      return;
    }
    if (!selectedNovelId) {
      landingScrollYRef.current = window.scrollY;
    }
    setRequestedChatId(session.id);
    setIsChatOpen(true);
    void jumpToSavedLocation({
      novelId: session.novelId,
      chapterIndex: session.chapterIndex ?? 0,
      sceneIndex: session.sceneIndex ?? 0,
      dialogueIndex: session.dialogueIndex ?? 0,
      chapterTitle: session.chapterTitle || "",
      sceneTitle: session.sceneTitle || "",
    });
  };

  const handleAddHighlightToVocab = async (
    highlight: Highlight,
  ): Promise<{ added?: boolean; alreadyExists?: boolean; error?: string }> => {
    const word = extractSingleVocabWord(highlight.text);
    if (!word) {
      setErrorMessage("Highlight a single word to add it to Vocabulary Builder.");
      setTimeout(() => setErrorMessage(null), 2500);
      return { error: "Highlight a single word to add it to Vocabulary Builder." };
    }

    const targetVersion: BookVersion =
      highlight.version || bookVersions[highlight.novelId] || "unabridged";
    const targetNovel =
      novel &&
      novel.metadata.id === highlight.novelId &&
      (novel.version || "unabridged") === targetVersion
        ? novel
        : await getNovelData(highlight.novelId, targetVersion);

    if (!targetNovel) {
      setErrorMessage("Unable to load book data for this highlight.");
      setTimeout(() => setErrorMessage(null), 2500);
      return { error: "Unable to load book data for this highlight." };
    }

    const runHighlightVocabLookup = async () => {
      const reqId = ++vocabHoverReqIdRef.current;
      vocabHoverTargetRef.current = {
        novelId: highlight.novelId,
        version: targetVersion,
      };
      vocabHoverRetryRef.current = () => {
        void runHighlightVocabLookup();
      };
      setVocabHoverState({
        requestId: reqId,
        word,
        isLoading: true,
        anchorRect: null,
        canOpenBuilder: Boolean(novel && highlight.novelId === selectedNovelId),
      });

      const res = await addHighlightedWordToVocabulary({
        novel: targetNovel,
        version: targetVersion,
        rawWord: word,
        preferredLocation: {
          chapterIndex: highlight.chapterIndex,
          sceneIndex: highlight.sceneIndex,
          dialogueIndex: highlight.dialogueIndex,
        },
        uid: user?.uid,
        language,
      });

      if (
        res.summary &&
        highlight.novelId === selectedNovelId &&
        targetVersion === activeBookVersion
      ) {
        setVocabSummary(res.summary);
      }

      if (
        res.entry &&
        highlight.novelId === selectedNovelId &&
        targetVersion === activeBookVersion
      ) {
        const syncedEntry = res.entry;
        setReaderVocabEntries((prev) => {
          const exists = prev.some((e) => e.id === syncedEntry.id);
          return exists
            ? prev.map((e) => (e.id === syncedEntry.id ? syncedEntry : e))
            : [syncedEntry, ...prev];
        });
      }

      if (vocabHoverReqIdRef.current === reqId) {
        setVocabHoverState({
          requestId: reqId,
          word: res.entry?.word || word,
          isLoading: false,
          entry: res.entry,
          alreadyExists: res.alreadyExists,
          error: res.error,
          anchorRect: null,
          canOpenBuilder: Boolean(
            novel && highlight.novelId === selectedNovelId && res.entry,
          ),
        });
      }

      return res;
    };

    const res = await runHighlightVocabLookup();

    return {
      added: Boolean(res.entry && !res.alreadyExists),
      alreadyExists: res.alreadyExists,
      error: res.entry ? undefined : res.error,
    };
  };

  const handleAddWordToVocabularyFromSelection = async (
    preloadedEntryOverride?: VocabEntry,
  ) => {
    const word = extractSingleVocabWord(selectedText);
    if (!word || !novel) return;

    const cIdx =
      selectionLocationRef.current?.chapterIndex ?? currentChapterIndex;
    const sIdx =
      selectionLocationRef.current?.sceneIndex ?? currentSceneIndex;
    const dIdx =
      selectionLocationRef.current?.dialogueIndex ?? currentDialogueIndex;
    const anchorRect = selectionAnchorRect;
    const targetNovel = novel;
    const targetVersion = activeBookVersion;
    const activePreviewEntry =
      preloadedEntryOverride ||
      (selectionDefState?.entry &&
      (selectionDefState.word.toLowerCase() === word ||
        selectionDefState.entry.word.toLowerCase() === word ||
        selectionDefState.entry.occurrences?.some(
          (o) => o.matchedForm.toLowerCase() === word,
        ))
        ? selectionDefState.entry
        : undefined);

    clearAllTextSelection();

    const runSelectionVocabLookup = async () => {
      const reqId = ++vocabHoverReqIdRef.current;
      vocabHoverTargetRef.current = {
        novelId: targetNovel.metadata.id,
        version: targetVersion,
      };
      vocabHoverRetryRef.current = () => {
        void runSelectionVocabLookup();
      };
      setVocabHoverState({
        requestId: reqId,
        word: activePreviewEntry?.word || word,
        isLoading: true,
        entry: activePreviewEntry,
        anchorRect,
        canOpenBuilder: true,
      });

      const res = await addHighlightedWordToVocabulary({
        novel: targetNovel,
        version: targetVersion,
        rawWord: word,
        preferredLocation: {
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          dialogueIndex: dIdx,
        },
        preloadedEntry: activePreviewEntry,
        uid: user?.uid,
        language,
      });

      if (res.summary) {
        setVocabSummary(res.summary);
      }

      if (
        res.entry &&
        targetNovel.metadata.id === selectedNovelId &&
        targetVersion === activeBookVersion
      ) {
        const syncedEntry = res.entry;
        setReaderVocabEntries((prev) => {
          const exists = prev.some((e) => e.id === syncedEntry.id);
          return exists
            ? prev.map((e) => (e.id === syncedEntry.id ? syncedEntry : e))
            : [syncedEntry, ...prev];
        });
      }

      if (vocabHoverReqIdRef.current === reqId) {
        setVocabHoverState({
          requestId: reqId,
          word: res.entry?.word || word,
          isLoading: false,
          entry: res.entry,
          alreadyExists: res.alreadyExists,
          error: res.error,
          anchorRect,
          canOpenBuilder: Boolean(res.entry),
        });
      }
    };

    await runSelectionVocabLookup();
  };

  const activeBookVersion: BookVersion = (() => {
    const requested: BookVersion =
      (selectedNovelId ? bookVersions[selectedNovelId] : undefined) ||
      (selectedNovelId && novel?.metadata?.id === selectedNovelId
        ? novel.version
        : undefined) ||
      "unabridged";
    if (
      activeTitleMetadata?.allowedVersions &&
      !activeTitleMetadata.allowedVersions.includes(requested)
    ) {
      return activeTitleMetadata.allowedVersions[0];
    }
    return requested;
  })();

  useEffect(() => {
    if (!selectedNovelId || !isMenuOpen) {
      if (!selectedNovelId) setVocabSummary(null);
      return;
    }
    let cancelled = false;
    void getLocalVocabCountSummary(selectedNovelId, activeBookVersion, language)
      .then((summary) => {
        if (!cancelled) {
          setVocabSummary(summary);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedNovelId, activeBookVersion, isMenuOpen, language]);

  useEffect(() => {
    if (!novel || !selectedNovelId) {
      setReaderVocabEntries([]);
      return;
    }
    let cancelled = false;
    void loadReaderVocabEntries(novel, activeBookVersion, user?.uid, language)
      .then((entries) => {
        if (!cancelled) {
          setReaderVocabEntries(entries);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novel, selectedNovelId, activeBookVersion, user?.uid, language]);

  const readerVocabLookup = useMemo(
    () => buildReaderVocabLookup(readerVocabEntries),
    [readerVocabEntries],
  );

  // Automatically open definition popup when highlighting a single word that is not a character name
  useEffect(() => {
    if (
      isMenuOpen ||
      isDialogueHidden ||
      Boolean(annotationDialogState) ||
      Boolean(vocabHoverState) ||
      isVocabularyOpen ||
      isSelectingInProgress ||
      !selectedText ||
      !selectionAnchorRect ||
      !novel
    ) {
      if (!selectedText || Boolean(vocabHoverState) || isMenuOpen || isDialogueHidden) {
        setSelectionDefState(null);
      }
      return;
    }

    const cleanWord = extractSingleVocabWord(selectedText);
    if (!cleanWord || matchedSelectionCharacter) {
      setSelectionDefState(null);
      return;
    }

    const cIdx =
      selectionLocationRef.current?.chapterIndex ?? currentChapterIndex;
    const sIdx =
      selectionLocationRef.current?.sceneIndex ?? currentSceneIndex;
    const dIdx =
      selectionLocationRef.current?.dialogueIndex ?? currentDialogueIndex;
    const defKey = `${novel.metadata.id}:${activeBookVersion}:${cleanWord}:${cIdx}:${sIdx}:${dIdx}`;

    if (dismissedDefPopupKey === defKey) {
      setSelectionDefState(null);
      return;
    }

    const existingLocal = readerVocabLookup.byForm.get(cleanWord);
    const currentDef = selectionDefStateRef.current;
    if (
      currentDef &&
      currentDef.key === defKey &&
      !currentDef.isLoading &&
      currentDef.entry?.definition?.trim()
    ) {
      if (existingLocal && currentDef.alreadyExists !== Boolean(existingLocal.isSaved)) {
        setSelectionDefState((prev) =>
          prev && prev.key === defKey
            ? {
                ...prev,
                entry: existingLocal,
                alreadyExists: Boolean(existingLocal.isSaved),
                canOpenBuilder: true,
              }
            : prev,
        );
      }
      return;
    }

    const controller = new AbortController();
    const targetNovel = novel;
    const targetVersion = activeBookVersion;

    const runPreviewLookup = async () => {
      const reqId = ++selectionDefReqIdRef.current;
      selectionDefRetryRef.current = () => {
        void runPreviewLookup();
      };

      if (existingLocal && existingLocal.definition?.trim()) {
        setSelectionDefState({
          requestId: reqId,
          key: defKey,
          word: existingLocal.word || cleanWord,
          isLoading: false,
          isPreview: true,
          entry: existingLocal,
          alreadyExists: Boolean(existingLocal.isSaved),
          anchorRect: selectionAnchorRect,
          canOpenBuilder: true,
        });
        return;
      }

      setSelectionDefState({
        requestId: reqId,
        key: defKey,
        word: cleanWord,
        isLoading: true,
        isPreview: true,
        anchorRect: selectionAnchorRect,
        canOpenBuilder: false,
      });

      const res = await lookupWordDefinitionPreview({
        novel: targetNovel,
        version: targetVersion,
        rawWord: cleanWord,
        existingEntries: readerVocabEntries,
        preferredLocation: {
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          dialogueIndex: dIdx,
        },
        signal: controller.signal,
        language,
      });

      if (
        res.aborted ||
        controller.signal.aborted ||
        selectionDefReqIdRef.current !== reqId
      ) {
        return;
      }

      setSelectionDefState({
        requestId: reqId,
        key: defKey,
        word: res.entry?.word || cleanWord,
        isLoading: false,
        isPreview: true,
        entry: res.entry,
        alreadyExists: Boolean(res.alreadyInVocab),
        error: res.entry?.definition?.trim() ? undefined : res.error,
        anchorRect: selectionAnchorRect,
        canOpenBuilder: Boolean(res.isCatalogEntry || res.alreadyInVocab),
      });
    };

    const delayMs = existingLocal?.definition?.trim() ? 20 : 90;
    const timer = window.setTimeout(() => {
      void runPreviewLookup();
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isMenuOpen,
    isDialogueHidden,
    annotationDialogState,
    vocabHoverState,
    isVocabularyOpen,
    isSelectingInProgress,
    selectedText,
    selectionAnchorRect,
    novel,
    activeBookVersion,
    matchedSelectionCharacter,
    dismissedDefPopupKey,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    readerVocabLookup,
    readerVocabEntries,
  ]);

  const clearHoveredVocabTooltip = useCallback(() => {
    if (hoverVocabTimerRef.current !== null) {
      window.clearTimeout(hoverVocabTimerRef.current);
      hoverVocabTimerRef.current = null;
    }
    hoveredVocabElementRef.current = null;
    setHoveredVocabTooltip(null);
  }, []);

  const scheduleHoveredVocabTooltip = useCallback(
    (targetEl: HTMLElement | null) => {
      if (
        !targetEl ||
        selectedText.trim().length > 0 ||
        Boolean(vocabHoverState) ||
        isMenuOpen ||
        isVocabularyOpen ||
        Boolean(annotationDialogState)
      ) {
        clearHoveredVocabTooltip();
        return;
      }

      const vocabId = targetEl.dataset.vocabId;
      const entry = vocabId ? readerVocabLookup.byId.get(vocabId) : undefined;
      if (!entry) {
        clearHoveredVocabTooltip();
        return;
      }

      if (hoveredVocabElementRef.current === targetEl) {
        return;
      }

      hoveredVocabElementRef.current = targetEl;
      if (hoverVocabTimerRef.current !== null) {
        window.clearTimeout(hoverVocabTimerRef.current);
      }

      const delay = hoveredVocabTooltip ? 55 : 130;
      hoverVocabTimerRef.current = window.setTimeout(() => {
        hoverVocabTimerRef.current = null;
        if (!targetEl.isConnected) return;
        const rect = targetEl.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) return;
        setHoveredVocabTooltip({
          entry,
          anchorRect: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
      }, delay);
    },
    [
      selectedText,
      vocabHoverState,
      isMenuOpen,
      isVocabularyOpen,
      annotationDialogState,
      readerVocabLookup,
      hoveredVocabTooltip,
      clearHoveredVocabTooltip,
    ],
  );

  useEffect(() => {
    return () => {
      if (hoverVocabTimerRef.current !== null) {
        window.clearTimeout(hoverVocabTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    clearHoveredVocabTooltip();
  }, [
    selectedNovelId,
    activeBookVersion,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    readerViewMode,
    isMenuOpen,
    isDialogueHidden,
    isVocabularyOpen,
    selectedText,
    vocabHoverState,
    annotationDialogState,
    clearHoveredVocabTooltip,
  ]);

  const isVocabHoverOpen = Boolean(vocabHoverState);

  useEffect(() => {
    if (!isVocabHoverOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        vocabHoverReqIdRef.current += 1;
        setVocabHoverState(null);
      }
    };
    const handlePointerDownOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-vocab-hover-ui='true']")) return;
      vocabHoverDismissedAtRef.current = Date.now();
      vocabHoverReqIdRef.current += 1;
      setVocabHoverState(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDownOutside, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDownOutside, true);
    };
  }, [isVocabHoverOpen]);

  useEffect(() => {
    if (!vocabHoverState) return;
    vocabHoverReqIdRef.current += 1;
    setVocabHoverState(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedNovelId,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  const currentPageKey = selectedNovelId
    ? `${selectedNovelId}:${activeBookVersion}:${currentChapterIndex}:${currentSceneIndex}:${currentDialogueIndex}`
    : "";

  const currentDialogueHighlights = useMemo(() => {
    if (!selectedNovelId) return [];
    return highlights.filter(
      (h) =>
        h.novelId === selectedNovelId &&
        (!h.version || h.version === activeBookVersion) &&
        h.chapterIndex === currentChapterIndex &&
        h.sceneIndex === currentSceneIndex &&
        h.dialogueIndex === currentDialogueIndex,
    );
  }, [
    highlights,
    selectedNovelId,
    activeBookVersion,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  const sideLoadedHighlights = useMemo(() => {
    return currentDialogueHighlights.filter((h) =>
      Boolean(
        h.aiInsight?.trim() ||
          h.source === "companion" ||
          h.note?.trim() ||
          (h.tags && h.tags.length > 0),
      ),
    );
  }, [currentDialogueHighlights]);

  const sideLoadedBookmarks = useMemo(() => {
    if (!selectedNovelId) return [];
    return bookmarks.filter(
      (b) =>
        b.novelId === selectedNovelId &&
        (!b.version || b.version === activeBookVersion) &&
        b.chapterIndex === currentChapterIndex &&
        b.sceneIndex === currentSceneIndex &&
        b.dialogueIndex === currentDialogueIndex &&
        Boolean(b.note?.trim() || (b.tags && b.tags.length > 0)),
    );
  }, [
    bookmarks,
    selectedNovelId,
    activeBookVersion,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  const sideLoadedChats = useMemo(() => {
    if (!selectedNovelId) return [];
    return bookChats.filter(
      (c) =>
        c.novelId === selectedNovelId &&
        c.chapterIndex === currentChapterIndex &&
        c.sceneIndex === currentSceneIndex &&
        c.dialogueIndex === currentDialogueIndex &&
        c.messages?.some((m) => m.role === "model" && m.text.trim().length > 0),
    );
  }, [
    bookChats,
    selectedNovelId,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  highlightsRef.current = highlights;

  const activePendingCompanion: PendingCompanionQuery | null = useMemo(() => {
    if (!currentPageKey || !pendingCompanionQuery) return null;
    if (pendingCompanionQuery.pageKey !== currentPageKey) return null;
    return {
      text: pendingCompanionQuery.text,
      isLoading: pendingCompanionQuery.isLoading,
      error: pendingCompanionQuery.error,
    };
  }, [currentPageKey, pendingCompanionQuery]);

  const sideLoadedTotalCount =
    (activePendingCompanion ? 1 : 0) +
    sideLoadedHighlights.length +
    sideLoadedBookmarks.length +
    sideLoadedChats.length;

  const hasSideLoadedNotes = sideLoadedTotalCount > 0;
  const isShakespeareWork = Boolean(
    novel?.metadata?.author?.toLowerCase().includes("shakespeare"),
  );

  readerViewModeRef.current = readerViewMode;

  const isVisualReadAlongActive = Boolean(
    isImmersiveReaderEnabled &&
      readerViewMode === "visual" &&
      (isAudioEnabled
        ? isAudioPlaying || isAudioPaused || isAutoAdvancePending
        : isVisualSilentPlaying),
  );
  const visualProgressSource: "audio" | "silent" = isAudioEnabled
    ? "audio"
    : "silent";

  const handlePointerDown = (e: React.PointerEvent | React.TouchEvent) => {
    unlockAudio();
    if ("pointerType" in e) {
      setIsTouchInputMode(e.pointerType !== "mouse");
    } else if ("touches" in e) {
      setIsTouchInputMode(true);
    }
    if (
      dialogueAdvanceTimerRef.current !== null &&
      (e.target as HTMLElement | null)?.closest?.(
        ".reader-dialogue-text, [data-reader-selectable='true']",
      )
    ) {
      clearDialogueAdvanceTimer();
    }
    if ("touches" in e) {
      pointerStart.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    } else {
      pointerStart.current = {
        x: (e as React.PointerEvent).clientX,
        y: (e as React.PointerEvent).clientY,
      };
    }
  };

  const handlePointerUp = (
    e: React.PointerEvent | React.TouchEvent | React.MouseEvent,
  ) => {
    const clickDetail = "detail" in e ? (e as React.MouseEvent).detail : 0;
    if (clickDetail >= 2) {
      clearDialogueAdvanceTimer();
      return;
    }

    // Prevent advancing if text is selected or touch selection just completed
    if (window.getSelection()?.toString()) return;
    if (
      touchGestureRef.current.phase !== "idle" ||
      Date.now() - touchGestureRef.current.justFinishedAt < 350
    ) {
      return;
    }

    // If the click happened on an interactive element (buttons, etc), ignore it
    // but still allow the pointer gesture to unlock audio
    unlockAudio();
    if (
      (e.target as HTMLElement).closest("button") ||
      (e.target as HTMLElement).closest('[role="button"]') ||
      (e.target as HTMLElement).closest("[data-selection-ui='true']") ||
      (e.target as HTMLElement).closest("[data-vocab-hover-ui='true']") ||
      (e.target as HTMLElement).closest("[data-side-notes-ui='true']")
    )
      return;

    // Tapping outside an open top nav dropdown dismisses it without turning the page
    if (
      openVisualNavMenu ||
      Date.now() - visualNavDismissedAtRef.current < 350
    ) {
      if (openVisualNavMenu) {
        visualNavDismissedAtRef.current = Date.now();
        setOpenVisualNavMenu(null);
      }
      return;
    }

    // Tapping outside an active highlight selection or vocabulary hover window dismisses without turning the page
    if (
      vocabHoverState ||
      Date.now() - vocabHoverDismissedAtRef.current < 400
    ) {
      if (vocabHoverState) {
        vocabHoverReqIdRef.current += 1;
        setVocabHoverState(null);
      }
      return;
    }

    if (touchSelectionRangeRef.current || selectedText.trim().length > 0) {
      clearDialogueAdvanceTimer();
      clearAllTextSelection();
      return;
    }

    let endX, endY;
    if ("changedTouches" in e) {
      endX = (e as React.TouchEvent).changedTouches[0].clientX;
      endY = (e as React.TouchEvent).changedTouches[0].clientY;
    } else {
      endX = (e as React.MouseEvent).clientX;
      endY = (e as React.MouseEvent).clientY;
    }

    const deltaX = endX - pointerStart.current.x;
    const deltaY = endY - pointerStart.current.y;
    const dist = Math.sqrt(Math.pow(deltaX, 2) + Math.pow(deltaY, 2));

    if (isDialogueHidden) {
      if (dist < 10) {
        setIsDialogueHidden(false);
      }
      return;
    }

    // If the pointer moved more than 10px, it's likely a scroll/swipe, not a click
    if (dist < 10 && e.type !== "touchend") {
      // Only process clicks on non-touch events here to avoid double firing
      const targetEl = e.target as HTMLElement | null;
      const clickedTextArea = Boolean(
        targetEl?.closest?.(
          "[data-stage-text-area='true'], .reader-dialogue-text, [data-reader-selectable='true']",
        ),
      );
      if (clickedTextArea) {
        clearDialogueAdvanceTimer();
        dialogueAdvanceTimerRef.current = window.setTimeout(() => {
          dialogueAdvanceTimerRef.current = null;
          if (
            touchSelectionRangeRef.current ||
            window.getSelection()?.toString()?.trim()
          ) {
            return;
          }
          nextDialogueRef.current();
        }, 250);
      }
    } else if (Math.abs(deltaX) > 60 && Math.abs(deltaY) < 40) {
      // Horizontal swipe detected
      if (deltaX < 0) {
        nextDialogue(); // Swipe left (finger moves left) -> forward
      } else if (
        currentDialogueIndex > 0 ||
        currentSceneIndex > 0 ||
        currentChapterIndex > 0
      ) {
        prevDialogue(); // Swipe right (finger moves right) -> back
      }
    }
  };

  const persistSpriteAssignment = useCallback(
    async (charId: string, url: string) => {
      if (!selectedNovelId || !url) return;

      // Update local state with a cache buster if it's an S3 URL
      const finalUrl =
        url.includes("amazonaws.com") || url.includes("/api/s3/")
          ? url.includes("?")
            ? `${url}&t=${Date.now()}`
            : `${url}?t=${Date.now()}`
          : url;

      setGeneratedSprites((prev) => ({ ...prev, [charId]: finalUrl }));

      // Patch assignments.json (bootstraps valid skeleton with novelId if 404)
      try {
        const assignmentsKey = getAssignmentsKey(selectedNovelId, assetFilter);
        let data: any = {
          novelId: selectedNovelId,
          sprites: {},
          chapters: {},
          scenes: {},
          pages: {},
          backgrounds: {},
          chapters_abridged: {},
          chapters_unabridged: {},
          scenes_abridged: {},
          scenes_unabridged: {},
          pages_abridged: {},
          pages_unabridged: {},
        };
        const res = await fetch(
          `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
        );
        if (res.ok) {
          const parsed = await res.json();
          if (parsed && typeof parsed === "object") {
            data = { ...data, ...parsed };
          }
        }
        data.novelId = selectedNovelId;
        if (!data.sprites || typeof data.sprites !== "object") {
          data.sprites = {};
        }

        // Preserve ?key=... on /api/s3/get URLs while stripping only cache-busting params
        let cleanUrl = url;
        if (!url.startsWith("data:") && !url.startsWith("blob:")) {
          try {
            const parsedUrl = new URL(url, window.location.origin);
            parsedUrl.searchParams.delete("t");
            parsedUrl.searchParams.delete("v");
            parsedUrl.searchParams.delete("assetVersion");
            cleanUrl = url.startsWith("/")
              ? `${parsedUrl.pathname}${parsedUrl.search}`
              : parsedUrl.toString();
          } catch {
            cleanUrl = url
              .replace(/([?&])(t|v|assetVersion)=[^&]*(&?)/g, (_, p1, _k, p3) =>
                p1 === "?" && p3 ? "?" : p3 ? p1 : "",
              )
              .replace(/[?&]$/, "");
          }
        }
        if (charId && charId !== "narrator") {
          data.sprites[charId] = cleanUrl;
        }
        data.updatedAt = new Date().toISOString();

        if (
          (isAdmin || isAdminUser(userRef.current || auth.currentUser)) &&
          !isAppOffline()
        ) {
          await uploadMetadata(assignmentsKey, data);
          console.log(
            `[AssetManager] Persisted sprite assignment for ${charId} to assignments.json`,
          );
        }
      } catch (err) {
        console.warn("Failed to persist sprite assignment:", err);
      }

      // Bump version to force global UI refresh
      setAssetVersion(Date.now());
    },
    [selectedNovelId, assetFilter, isAdmin],
  );

  const generateSprite = async (
    charId: string,
    force = false,
    additionalPrompt = "",
  ) => {
    if (
      !isAdmin &&
      !isAdminUser(userRef.current || auth.currentUser)
    ) {
      return;
    }
    if (isAppOffline()) {
      return;
    }
    if (
      !novel ||
      !charId ||
      charId === "narrator" ||
      isGeneratingRef.current[charId] ||
      (generatedSpritesRef.current[charId] && !force)
    ) {
      return;
    }

    const char = (characters as any)[charId];
    if (!char) return;

    isGeneratingRef.current = { ...isGeneratingRef.current, [charId]: true };
    setIsGenerating((prev) => ({ ...prev, [charId]: true }));
    try {
      if (!force) {
        // Check cache first
        const cachedSprite = await getFromCache("sprites", charId);
        const history = await getSpriteHistory(charId);
        const cachedSpriteUrl =
          cachedSprite instanceof Blob
            ? URL.createObjectURL(cachedSprite)
            : typeof cachedSprite === "string"
              ? cachedSprite
              : "";
        if (cachedSpriteUrl) {
          setGeneratedSprites((prev) => ({ ...prev, [charId]: cachedSpriteUrl }));
          setSpriteHistory((prev) => ({ ...prev, [charId]: history }));
          return;
        }
      }

      const bookStyle =
        novel?.metadata?.stylePrompt ||
        "Detailed line art style, period-accurate clothing, neutral background.";

      const subjectDescription = char.visualDescription
        ? char.visualDescription
        : `${char.name} from the novel "${novel.metadata.title}", ${char.description || ""}`;
      let prompt = `A high-quality character portrait illustration of ${subjectDescription}. ${bookStyle} Clean neutral background, no text, no watermarks.`;
      if (additionalPrompt) {
        prompt += ` Character details: ${additionalPrompt}`;
      }

      const base64EncodeString = await generateImage(prompt, { aspectRatio: "3:4" });

      if (base64EncodeString) {
        const localImageUrl = `data:image/jpeg;base64,${base64EncodeString}`;

        // Fast feedback with local URL
        setGeneratedSprites((prev) => ({ ...prev, [charId]: localImageUrl }));

        let finalUrl = localImageUrl;
        // Save to S3
        try {
          const s3Res = await fetch("/api/s3/upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              key: `novels/${selectedNovelId}/sprites/${charId}.jpg`,
              base64Data: base64EncodeString,
              contentType: "image/jpeg",
            }),
          });
          if (s3Res.ok && (s3Res.headers.get("content-type") || "").includes("json")) {
            const s3Data = await s3Res.json().catch(() => null);
            if (s3Data?.url) {
              finalUrl = s3Data.url;
            }
          }
        } catch (s3Error) {
          console.warn("Failed to save sprite to S3:", s3Error);
        }

        const cleanUrl = finalUrl.split("?")[0];

        // Prepare blob for local cache to bypass network propagation delays
        let spriteBlob: Blob | null = null;
        try {
          spriteBlob = await fetch(localImageUrl).then((r) => r.blob());
        } catch (e) {
          console.error("Failed to convert base64 to blob", e);
        }

        // Clear current blob cache for this character ID if it exists (for components using charId as key)
        await deleteFromCache("sprites", charId);
        // Also clear the blob cache for the actual URL to force re-download
        await deleteFromCache("sprites", cleanUrl);

        if (spriteBlob) {
          await saveToCache("sprites", charId, spriteBlob);
          await saveToCache("sprites", cleanUrl, spriteBlob);
        }

        // Update assignments and version using helper
        await persistSpriteAssignment(charId, finalUrl);

        // Update history
        const currentHistory =
          spriteHistory[charId] || (await getSpriteHistory(charId));
        const newHistory = [
          finalUrl,
          ...currentHistory.filter((img) => img !== finalUrl),
        ].slice(0, 10);
        setSpriteHistory((prev) => ({ ...prev, [charId]: newHistory }));

        await saveSpriteHistory(charId, newHistory);

        // Save persistent (non-inline) history URLs to S3
        const persistentHistory = newHistory.filter(
          (img) =>
            typeof img === "string" &&
            !img.startsWith("data:") &&
            !img.startsWith("blob:"),
        );
        if (persistentHistory.length > 0) {
          try {
            await uploadMetadata(
              `novels/${selectedNovelId}/sprites/${charId}_history.json`,
              persistentHistory,
            );
          } catch (historyS3Error) {
            console.warn("Failed to save sprite history to S3:", historyS3Error);
          }
        }
      }
    } catch (error: any) {
      console.error("Failed to generate sprite:", error);
      if (
        error?.status === 429 ||
        error?.code === 429 ||
        (error?.message && error.message.includes("429")) ||
        (error?.message && error.message.includes("RESOURCE_EXHAUSTED"))
      ) {
        setErrorMessage(
          "Image generation quota exceeded. Please try again in a few minutes.",
        );
        setTimeout(() => setErrorMessage(null), 5000);
      }
    } finally {
      isGeneratingRef.current = { ...isGeneratingRef.current, [charId]: false };
      setIsGenerating((prev) => ({ ...prev, [charId]: false }));
    }
  };

  // Automatically generate sprites for characters as they appear
  useEffect(() => {
    if (!currentCharacter?.id || currentCharacter.id === "narrator" || !selectedNovelId) {
      return;
    }

    let cancelled = false;
    const charId = currentCharacter.id;
    const effectNovelId = selectedNovelId;

    const loadHistory = async () => {
      let history = await getSpriteHistory(charId);

      // If local history is empty, try S3 when online
      if (history.length === 0 && !isAppOffline()) {
        try {
          console.log(
            `Checking S3 history for ${charId} in novel ${effectNovelId}`,
          );
          const res = await fetch(
            `/api/s3/exists?key=novels/${effectNovelId}/sprites/${charId}_history.json`,
          );
          const data =
            res.ok && (res.headers.get("content-type") || "").includes("json")
              ? await res.json().catch(() => null)
              : null;
          if (data?.exists && data.url) {
            const historyRes = await fetch(data.url);
            if (
              historyRes.ok &&
              (historyRes.headers.get("content-type") || "").includes("json")
            ) {
              const s3History = await historyRes.json().catch(() => null);
              if (Array.isArray(s3History)) {
                console.log(
                  `Successfully loaded history for ${charId} from S3`,
                );
                history = s3History;
                await saveSpriteHistory(charId, history);
              }
            }
          }
        } catch (e) {
          console.warn("Failed to load sprite history from S3:", e);
        }
      }

      if (!cancelled && selectedNovelIdRef.current === effectNovelId) {
        setSpriteHistory((prev) => ({ ...prev, [charId]: history }));
      }
    };
    void loadHistory();

    const initSprite = async () => {
      // 1. Check if already in state or currently generating
      if (generatedSpritesRef.current[charId] || isGeneratingRef.current[charId]) {
        return;
      }

      isCheckingSpriteRef.current = { ...isCheckingSpriteRef.current, [charId]: true };
      setIsCheckingSprite((prev) => ({ ...prev, [charId]: true }));

      try {
        // 2. Check local cache first (fastest)
        const cached = await getFromCache("sprites", charId);
        if (cancelled || selectedNovelIdRef.current !== effectNovelId) return;

        const cachedUrl =
          cached instanceof Blob
            ? URL.createObjectURL(cached)
            : typeof cached === "string"
              ? cached
              : "";
        if (cachedUrl) {
          console.log(`Loading sprite for ${charId} from local cache`);
          setGeneratedSprites((prev) => ({ ...prev, [charId]: cachedUrl }));

          // Ensure persistent URLs are recorded in history (skip transient blob: URLs)
          if (!cachedUrl.startsWith("blob:")) {
            setSpriteHistory((prev) => {
              const current = prev[charId] || [];
              if (current.includes(cachedUrl)) return prev;
              const newHistory = [cachedUrl, ...current].slice(0, 10);
              saveSpriteHistory(charId, newHistory);
              return { ...prev, [charId]: newHistory };
            });
          }
          return;
        }

        // 3. Check S3 (shared/persistent) when online
        if (!isAppOffline()) {
          try {
            console.log(
              `Checking S3 for sprite: ${charId} (Novel: ${effectNovelId})`,
            );
            const response = await fetch(
              `/api/s3/exists?key=novels/${effectNovelId}/sprites/${charId}.jpg`,
            );
            if (cancelled || selectedNovelIdRef.current !== effectNovelId) return;

            const data =
              response.ok &&
              (response.headers.get("content-type") || "").includes("json")
                ? await response.json().catch(() => null)
                : null;
            if (data?.exists && data.url) {
              console.log(`Found sprite for ${charId} in S3: ${data.url}`);
              setGeneratedSprites((prev) => ({ ...prev, [charId]: data.url }));
              // Also save to local cache for next time
              await saveToCache("sprites", charId, data.url);

              // Ensure it's in history
              setSpriteHistory((prev) => {
                const current = prev[charId] || [];
                if (current.includes(data.url)) return prev;
                const newHistory = [data.url, ...current].slice(0, 10);
                saveSpriteHistory(charId, newHistory);
                return { ...prev, [charId]: newHistory };
              });
              return;
            }
          } catch (e) {
            console.error("Error checking S3 for sprite:", e);
          }
        }

        if (cancelled || selectedNovelIdRef.current !== effectNovelId) return;

        // 4. Auto-generate missing sprites only for the authenticated site admin while online
        if (
          isAdmin &&
          !isAppOffline() &&
          !generatedSpritesRef.current[charId] &&
          !isGeneratingRef.current[charId]
        ) {
          console.log(
            `Sprite for ${charId} not found in cache or S3, generating new one...`,
          );
          void generateSprite(charId);
        }
      } finally {
        isCheckingSpriteRef.current = { ...isCheckingSpriteRef.current, [charId]: false };
        setIsCheckingSprite((prev) => ({ ...prev, [charId]: false }));
      }
    };

    void initSprite();

    return () => {
      cancelled = true;
    };
  }, [currentCharacter?.id, selectedNovelId, isAdmin]);

  // Background-load and warm all character sprites for the active novel without blocking view load or audio
  const bgPreloadedSpriteKeysRef = useRef<Set<string>>(new Set());
  const lastBgSpriteScopeRef = useRef<string>("");
  const spriteManifestSignature = useMemo(() => {
    const entries = Object.entries(generatedSprites)
      .filter(
        ([charId, url]) =>
          Boolean(charId) &&
          charId !== "narrator" &&
          typeof url === "string" &&
          url.length > 0 &&
          !url.startsWith("blob:") &&
          !url.startsWith("data:"),
      )
      .sort(([a], [b]) => a.localeCompare(b));
    return entries.map(([k, v]) => `${k}=${v}`).join("|");
  }, [generatedSprites]);

  useEffect(() => {
    if (!selectedNovelId || !novel || novel.metadata?.id !== selectedNovelId) {
      return;
    }

    const scopeKey = `${selectedNovelId}:${assetVersion}`;
    if (lastBgSpriteScopeRef.current !== scopeKey) {
      lastBgSpriteScopeRef.current = scopeKey;
      bgPreloadedSpriteKeysRef.current.clear();
    }

    const allCharEntries = Object.entries(novel.characters || {}).filter(
      ([charId]) => Boolean(charId) && charId !== "narrator",
    );
    if (allCharEntries.length === 0) return;

    // Prioritize current scene speakers -> upcoming speakers in reading order -> rest of cast
    const orderedCharIds: string[] = [];
    const seenCharIds = new Set<string>();
    const enqueueChar = (charId?: string) => {
      if (
        !charId ||
        charId === "narrator" ||
        seenCharIds.has(charId) ||
        !(novel.characters as Record<string, any>)?.[charId]
      ) {
        return;
      }
      seenCharIds.add(charId);
      orderedCharIds.push(charId);
    };

    const { chapter: startChap, scene: startScene, dialogue: startDial } =
      currentDialogueRef.current;
    const novelChapters = novel.chapters || [];
    const activeSceneDialogues =
      novelChapters[startChap]?.scenes?.[startScene]?.dialogue || [];
    for (let d = Math.max(0, startDial); d < activeSceneDialogues.length; d++) {
      enqueueChar(activeSceneDialogues[d]?.characterId);
    }
    for (let d = 0; d < Math.min(startDial, activeSceneDialogues.length); d++) {
      enqueueChar(activeSceneDialogues[d]?.characterId);
    }

    for (let c = startChap; c < novelChapters.length; c++) {
      const chapScenes = novelChapters[c]?.scenes || [];
      const firstS = c === startChap ? startScene + 1 : 0;
      for (let s = firstS; s < chapScenes.length; s++) {
        const lines = chapScenes[s]?.dialogue || [];
        for (let d = 0; d < lines.length; d++) {
          enqueueChar(lines[d]?.characterId);
        }
      }
    }
    for (let c = 0; c <= Math.min(startChap, novelChapters.length - 1); c++) {
      const chapScenes = novelChapters[c]?.scenes || [];
      const lastS = c === startChap ? startScene : chapScenes.length;
      for (let s = 0; s < lastS; s++) {
        const lines = chapScenes[s]?.dialogue || [];
        for (let d = 0; d < lines.length; d++) {
          enqueueChar(lines[d]?.characterId);
        }
      }
    }
    for (const [charId] of allCharEntries) {
      enqueueChar(charId);
    }

    let cancelled = false;
    const effectNovelId = selectedNovelId;
    let idleHandle: number | null = null;
    let startTimer: number | null = null;

    const runBackgroundSpritePreload = async () => {
      const queue = [...orderedCharIds];
      const hydratedSprites: Record<string, string> = {};
      const CONCURRENCY = 3;

      const worker = async () => {
        while (
          queue.length > 0 &&
          !cancelled &&
          selectedNovelIdRef.current === effectNovelId
        ) {
          const charId = queue.shift();
          if (!charId) break;

          const char = (novel.characters as Record<string, any>)[charId];
          if (!char) continue;

          let rawUrl = generatedSpritesRef.current[charId] || char.image || "";

          // Hydrate locally cached sprite from IndexedDB if not yet in state
          if (!rawUrl) {
            try {
              const cached = await getFromCache("sprites", charId);
              if (cancelled || selectedNovelIdRef.current !== effectNovelId) {
                return;
              }
              if (cached instanceof Blob && cached.size > 0) {
                const objUrl = URL.createObjectURL(cached);
                hydratedSprites[charId] = objUrl;
                rawUrl = objUrl;
              } else if (typeof cached === "string" && cached) {
                hydratedSprites[charId] = cached;
                rawUrl = cached;
              }
            } catch {
              // Ignore local cache lookup errors in background preloader
            }
          }

          if (
            typeof rawUrl === "string" &&
            rawUrl &&
            !rawUrl.startsWith("blob:") &&
            !rawUrl.startsWith("data:")
          ) {
            const sanitized = sanitizeS3Url(rawUrl);
            if (sanitized) {
              const dedupeKey = `${effectNovelId}:${assetVersion}:${charId}:${sanitized}`;
              if (!bgPreloadedSpriteKeysRef.current.has(dedupeKey)) {
                bgPreloadedSpriteKeysRef.current.add(dedupeKey);
                try {
                  await preloadCachedAsset(sanitized, "sprites");
                } catch {
                  bgPreloadedSpriteKeysRef.current.delete(dedupeKey);
                }
              }
            }
          }

          if (!cancelled) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 12));
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(CONCURRENCY, queue.length) },
          () => worker(),
        ),
      );

      if (
        !cancelled &&
        selectedNovelIdRef.current === effectNovelId &&
        Object.keys(hydratedSprites).length > 0
      ) {
        setGeneratedSprites((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const [charId, url] of Object.entries(hydratedSprites)) {
            if (!next[charId]) {
              next[charId] = url;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }
    };

    const scheduleStart = () => {
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        idleHandle = (window as any).requestIdleCallback(
          () => {
            idleHandle = null;
            if (!cancelled) {
              void runBackgroundSpritePreload();
            }
          },
          { timeout: 350 },
        );
      } else {
        startTimer = globalThis.setTimeout(() => {
          startTimer = null;
          if (!cancelled) {
            void runBackgroundSpritePreload();
          }
        }, 180) as unknown as number;
      }
    };

    scheduleStart();

    return () => {
      cancelled = true;
      if (
        idleHandle !== null &&
        typeof window !== "undefined" &&
        "cancelIdleCallback" in window
      ) {
        (window as any).cancelIdleCallback(idleHandle);
      }
      if (startTimer !== null) {
        window.clearTimeout(startTimer);
      }
    };
  }, [
    selectedNovelId,
    novel,
    assetVersion,
    assetsLoadedNovelId,
    spriteManifestSignature,
  ]);

  useEffect(() => {
    const handleTtsWarning = (event: Event) => {
      const customEvent = event as CustomEvent;
      const warningMessage = customEvent.detail?.message;
      if (warningMessage) {
        setErrorMessage(warningMessage);
        // Clear after 6 seconds if it hasn't been changed by something else
        setTimeout(() => {
          setErrorMessage((curr) => (curr === warningMessage ? null : curr));
        }, 6000);
      }
    };
    window.addEventListener("tts-warning", handleTtsWarning);
    return () => {
      window.removeEventListener("tts-warning", handleTtsWarning);
    };
  }, []);

  useEffect(() => {
    if (
      (isCharVoiceSelectorOpen ||
        isAdminOpen ||
        isVoiceSettingsOpen ||
        isPreviewAllVoicesOpen) &&
      elevenLabsVoices.length === 0
    ) {
      fetchElevenLabsVoices();
    }
  }, [
    isCharVoiceSelectorOpen,
    isAdminOpen,
    isVoiceSettingsOpen,
    isPreviewAllVoicesOpen,
  ]);

  const fetchElevenLabsVoices = async () => {
    setIsFetchingVoices(true);
    try {
      const res = await fetch("/api/tts/elevenlabs/voices");
      if (res.ok) {
        const data = await res.json();
        setElevenLabsVoices(data.voices || []);
      }
    } catch (e) {
      console.error("Failed to fetch voices:", e);
    } finally {
      setIsFetchingVoices(false);
    }
  };

  const handlePlayAudio = async (force = false) => {
    if (!currentDialogue || !isReaderViewReadyRef.current) return;

    // Capture request ID and coordinates so rapid transitions supersede previous in-flight loads cleanly
    const requestId = ++audioRequestIdRef.current;
    const startIndices = {
      chapter: currentChapterIndex,
      scene: currentSceneIndex,
      dialogue: currentDialogueIndex,
    };
    const isLastDialogueInNovel =
      currentChapterIndex >= chapters.length - 1 &&
      currentSceneIndex >= (currentChapter?.scenes?.length || 1) - 1 &&
      currentDialogueIndex >= (currentScene?.dialogue?.length || 1) - 1;
    const isSceneTransition =
      !isLastDialogueInNovel &&
      currentDialogueIndex >= (currentScene?.dialogue?.length || 1) - 1;

    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    // Only show the loading spinner if fetching/generating takes longer than an
    // instant RAM/IndexedDB cache hit, preventing button flicker on prefetched lines.
    let loadingTimer: number | null = window.setTimeout(() => {
      loadingTimer = null;
      if (audioRequestIdRef.current === requestId) {
        setIsAudioLoading(true);
      }
    }, 140);
    const clearLoadingTimer = () => {
      if (loadingTimer !== null) {
        window.clearTimeout(loadingTimer);
        loadingTimer = null;
      }
    };

    setIsElevenLabsActive(false);
    setIsCacheActive(false);
    setIsAudioStarting(true);
    setIsAudioPlaying(false);
    setIsAudioPaused(false);
    setErrorMessage(null);
    try {
      const normalizedLang = language.toLowerCase();
      const isNonEnglishTts = normalizedLang !== "en";
      const activeOrigLangCode =
        isNonEnglishTts &&
        activeTitleMetadata?.originalLanguageCode &&
        activeTitleMetadata.originalLanguageCode.toLowerCase() === normalizedLang
          ? activeTitleMetadata.originalLanguageCode.toLowerCase()
          : "";
      let spokenText = currentDialogue.text;
      if (activeOrigLangCode && currentDialogue.originalLanguageText?.trim()) {
        spokenText = currentDialogue.originalLanguageText.trim();
      } else if (isNonEnglishTts) {
        const cachedTranslation = getCachedPassageTranslation(
          language,
          currentDialogue.text,
        );
        if (cachedTranslation && cachedTranslation.trim()) {
          spokenText = cachedTranslation.trim();
        } else {
          const batchRes = await translatePassagesBatch({
            targetLanguage: language,
            passages: [{ index: 0, text: currentDialogue.text }],
            novelTitle: activeTitleMetadata?.title,
          });
          if (batchRes.translations[0]?.trim()) {
            spokenText = batchRes.translations[0].trim();
          }
        }
      }
      const targetVoiceChar = currentCharacter || (characters as any)?.narrator;
      const localizedVoiceId = isNonEnglishTts
        ? targetVoiceChar?.voicesByLanguage?.[normalizedLang]?.voiceId
        : undefined;
      const voiceOverride = currentCharacter?.id
        ? voiceOverrides[currentCharacter.id]
        : voiceOverrides["narrator"];
      const customVoiceId = isNonEnglishTts
        ? localizedVoiceId ||
          (activeOrigLangCode && activeTitleMetadata?.hasOriginalLanguageVoices
            ? undefined
            : currentCharacter?.id
              ? voiceIdOverrides[currentCharacter.id] || currentCharacter.voiceId
              : voiceIdOverrides["narrator"])
        : currentCharacter?.id
          ? voiceIdOverrides[currentCharacter.id] || currentCharacter.voiceId
          : voiceIdOverrides["narrator"];
      const nextDialogueInScene =
        currentScene?.dialogue?.[currentDialogueIndex + 1];
      const passageCadenceInput = {
        text: spokenText,
        characterId: currentDialogue.characterId,
        nextCharacterId: nextDialogueInScene?.characterId,
        emotion: currentDialogue.emotion,
      };
      const effectiveSpeed = computeEffectiveNarrationSpeed({
        ...passageCadenceInput,
        readingSpeed,
        variablePacing: isVariableNarrationPacing,
      });
      const dialogueAudioTag = getDialogueAudioTag({
        dialogue: currentDialogue,
        scene: currentScene,
        dialogueIndex: currentDialogueIndex,
        character: currentCharacter,
      });
      const speechResult = await generateSpeechDetailed(
        spokenText,
        currentDialogue.characterId,
        voiceOverride,
        force,
        selectedNovelId || undefined,
        currentCharacter?.gender,
        customVoiceId,
        (service) => {
          if (audioRequestIdRef.current !== requestId) return;
          if (service === "ElevenLabs") {
            setIsElevenLabsActive(true);
          } else if (service === "Cache") {
            setIsCacheActive(true);
          }
        },
        assetFilter,
        effectiveSpeed,
        dialogueAudioTag,
        isNonEnglishTts ? { languageCode: normalizedLang } : undefined,
      );
      clearLoadingTimer();

      // Check if this request was superseded, paused, view is no longer ready, or user already moved to another dialogue
      if (
        isManualPausedRef.current ||
        !isReaderViewReadyRef.current ||
        audioRequestIdRef.current !== requestId ||
        currentDialogueRef.current.chapter !== startIndices.chapter ||
        currentDialogueRef.current.scene !== startIndices.scene ||
        currentDialogueRef.current.dialogue !== startIndices.dialogue
      ) {
        setIsAudioLoading(false);
        setIsAudioStarting(false);
        return;
      }

      if (speechResult.audio) {
        setIsAudioLoading(false);
        setIsAudioStarting(false);
        setIsAudioPlaying(true);
        setIsAutoAdvancePending(false);
        audioPlaybackProgressStore.reset();
        const initialSpeedForAudio = readingSpeedRef.current || readingSpeed || 1.0;
        activePlaybackSpeedRef.current = {
          baseReadingSpeed: initialSpeedForAudio,
          initialPlaybackRate: speechResult.playbackRate,
        };
        const started = await playAudio(
          speechResult.audio,
          speechResult.playbackRate,
          () => {
            activePlaybackSpeedRef.current = null;
            const willAutoAdvance =
              !isLastDialogueInNovel &&
              isAutoAdvanceRef.current &&
              !isMenuOpenRef.current &&
              !isSettingsOpenRef.current &&
              !isManualPausedRef.current;

            setIsAudioPlaying(false);
            setIsAudioPaused(false);
            if (willAutoAdvance) {
              // Keep the active reading state & 100% progress steady across the
              // brief post-narration breath so the Play/Pause button never flickers.
              setIsAutoAdvancePending(true);
              audioPlaybackProgressStore.set(1);
              const postNarrationPauseMs = computePostNarrationPauseMs({
                ...passageCadenceInput,
                baseDelaySeconds: autoAdvanceDelayRef.current,
                variablePacing: isVariableNarrationPacingRef.current,
                readingSpeed: readingSpeedRef.current,
                isSceneTransition,
              });
              if (autoAdvanceTimerRef.current !== null) {
                window.clearTimeout(autoAdvanceTimerRef.current);
              }
              autoAdvanceTimerRef.current = window.setTimeout(() => {
                autoAdvanceTimerRef.current = null;
                // Re-check indices before advancing
                if (
                  isAutoAdvanceRef.current &&
                  !isManualPausedRef.current &&
                  !isMenuOpenRef.current &&
                  !isSettingsOpenRef.current &&
                  currentDialogueRef.current.chapter === startIndices.chapter &&
                  currentDialogueRef.current.scene === startIndices.scene &&
                  currentDialogueRef.current.dialogue === startIndices.dialogue
                ) {
                  const activeCharId = currentCharacterIdRef.current;
                  if (
                    document.visibilityState !== "hidden" &&
                    activeCharId &&
                    activeCharId !== "narrator" &&
                    (isGeneratingRef.current[activeCharId] ||
                      isCheckingSpriteRef.current[activeCharId])
                  ) {
                    // Hold auto-advance while the character portrait is still checking or generating
                    pendingAutoAdvanceCoordRef.current = {
                      chapter: startIndices.chapter,
                      scene: startIndices.scene,
                      dialogue: startIndices.dialogue,
                      charId: activeCharId,
                    };
                    return;
                  }
                  nextDialogueRef.current({ fromAutoAdvance: true });
                } else {
                  setIsAutoAdvancePending(false);
                }
              }, postNarrationPauseMs);
            } else {
              setIsAutoAdvancePending(false);
              audioPlaybackProgressStore.reset();
            }
          },
          {
            onError: () => {
              setIsAudioPlaying(false);
              setIsAudioPaused(false);
              setIsAutoAdvancePending(false);
              audioPlaybackProgressStore.reset();
            },
            onPause: () => {
              setIsAudioPaused(true);
            },
            onPlay: () => {
              setIsAudioPlaying(true);
              setIsAudioPaused(false);
              setIsAutoAdvancePending(false);
            },
            onProgress: (progress) => {
              if (
                audioRequestIdRef.current === requestId &&
                currentDialogueRef.current.chapter === startIndices.chapter &&
                currentDialogueRef.current.scene === startIndices.scene &&
                currentDialogueRef.current.dialogue === startIndices.dialogue
              ) {
                audioPlaybackProgressStore.set(progress);
              }
            },
          },
          speechResult.predecodedBlobUrl,
        );
        if (started) {
          pendingAutoplayRetryRef.current = false;
        } else {
          setIsAudioPlaying(false);
          setIsAudioPaused(false);
          setIsAutoAdvancePending(false);
          audioPlaybackProgressStore.reset();
          pendingAutoplayRetryRef.current = true;
        }
      } else if (speechResult.skippedSilent) {
        setIsAudioStarting(false);
        setIsAudioPlaying(false);
        setIsAudioPaused(false);
        audioPlaybackProgressStore.reset();
        const willAutoAdvance =
          !isLastDialogueInNovel &&
          isAutoAdvanceRef.current &&
          !isMenuOpenRef.current &&
          !isSettingsOpenRef.current &&
          !isManualPausedRef.current;
        if (willAutoAdvance) {
          setIsAutoAdvancePending(true);
          const postNarrationPauseMs = computePostNarrationPauseMs({
            ...passageCadenceInput,
            baseDelaySeconds: autoAdvanceDelayRef.current,
            variablePacing: isVariableNarrationPacingRef.current,
            readingSpeed: readingSpeedRef.current,
            isSceneTransition,
          });
          if (autoAdvanceTimerRef.current !== null) {
            window.clearTimeout(autoAdvanceTimerRef.current);
          }
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            autoAdvanceTimerRef.current = null;
            if (
              isAutoAdvanceRef.current &&
              !isManualPausedRef.current &&
              !isMenuOpenRef.current &&
              !isSettingsOpenRef.current &&
              currentDialogueRef.current.chapter === startIndices.chapter &&
              currentDialogueRef.current.scene === startIndices.scene &&
              currentDialogueRef.current.dialogue === startIndices.dialogue
            ) {
              nextDialogueRef.current({ fromAutoAdvance: true });
            } else {
              setIsAutoAdvancePending(false);
            }
          }, postNarrationPauseMs);
        } else {
          setIsAutoAdvancePending(false);
        }
      } else {
        setIsAudioStarting(false);
        setIsAutoAdvancePending(false);
      }
    } catch (error: any) {
      clearLoadingTimer();
      setIsAudioStarting(false);
      setIsAutoAdvancePending(false);
      if (
        error?.status === 429 ||
        error?.code === 429 ||
        error.message === "QUOTA_EXCEEDED" ||
        error.message?.includes("429") ||
        error.message?.includes("RESOURCE_EXHAUSTED")
      ) {
        setErrorMessage(
          "Gemini API quota exceeded. Please try again in a few minutes.",
        );
        setTimeout(() => setErrorMessage(null), 5000);
      } else if (error.message?.startsWith("ELEVENLABS_AUTH_ERROR")) {
        setErrorMessage(
          "ElevenLabs Authentication Error. Please check your API key in the Secrets panel.",
        );
        setTimeout(() => setErrorMessage(null), 8000);
      } else if (error.message?.startsWith("ELEVENLABS_QUOTA_ERROR")) {
        setErrorMessage(
          "ElevenLabs quota exceeded. Using Gemini fallback if available.",
        );
        setTimeout(() => setErrorMessage(null), 8000);
      } else if (error.message?.startsWith("NETWORK_ERROR")) {
        setErrorMessage(
          "Network error: Failed to connect to the audio service. Please refresh or try again later.",
        );
        setTimeout(() => setErrorMessage(null), 8000);
      } else if (error.message === "Failed to fetch") {
        setErrorMessage(
          "Could not reach the server. Please check your connection.",
        );
        setTimeout(() => setErrorMessage(null), 5000);
      } else {
        console.error("Audio playback error:", error);
        setErrorMessage(
          "An error occurred during audio generation or playback.",
        );
        setTimeout(() => setErrorMessage(null), 5000);
      }
    } finally {
      clearLoadingTimer();
      if (audioRequestIdRef.current === requestId) {
        setIsAudioLoading(false);
        setIsAudioStarting(false);
        setIsElevenLabsActive(false);
        setIsCacheActive(false);
      }
    }
  };

  const pendingAutoplayRetryRef = useRef(false);
  const handlePlayAudioRef = useRef(handlePlayAudio);
  handlePlayAudioRef.current = handlePlayAudio;

  // When the user switches the language selector while reading, immediately switch TTS to the new language
  const prevTtsLanguageRef = useRef(language);
  useEffect(() => {
    if (prevTtsLanguageRef.current === language) return;
    prevTtsLanguageRef.current = language;
    const wasActivelyNarrating =
      isAudioPlaying || isAudioLoading || isAudioStarting;
    handleStopAudio();
    if (
      wasActivelyNarrating &&
      isAudioEnabled &&
      selectedNovelId &&
      !isMenuOpen &&
      !isManualPausedRef.current
    ) {
      const raf = window.requestAnimationFrame(() => {
        void handlePlayAudioRef.current(false);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [
    language,
    isAudioEnabled,
    isAudioPlaying,
    isAudioLoading,
    isAudioStarting,
    selectedNovelId,
    isMenuOpen,
    handleStopAudio,
  ]);

  useEffect(() => {
    const retryIfBlocked = (event: Event) => {
      if (!pendingAutoplayRetryRef.current) return;
      pendingAutoplayRetryRef.current = false;
      void unlockAudio();

      // Never auto-start in capture phase when the user is tapping a play/pause
      // control, interactive button, active dialogue row, or pressing Space —
      // otherwise pointerdown starts audio and the following click immediately pauses it.
      if (
        event instanceof KeyboardEvent &&
        (event.key === " " || event.code === "Space")
      ) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest(
          '[data-play-pause-control="true"], button, [role="button"], a, input, select, textarea, [data-active-dialogue-row="true"]',
        )
      ) {
        return;
      }

      if (
        isAudioEnabled &&
        isReaderViewReadyRef.current &&
        !isMenuOpenRef.current &&
        !isScenePaused &&
        !isManualPausedRef.current
      ) {
        void handlePlayAudioRef.current();
      }
    };
    window.addEventListener("pointerdown", retryIfBlocked, true);
    window.addEventListener("keydown", retryIfBlocked, true);
    return () => {
      window.removeEventListener("pointerdown", retryIfBlocked, true);
      window.removeEventListener("keydown", retryIfBlocked, true);
    };
  }, [isAudioEnabled, isScenePaused]);

  const handleSetAutoAdvance = useCallback((val: boolean) => {
    isAutoAdvanceRef.current = val;
    setIsAutoAdvance(val);
  }, []);

  const handleSetManualPaused = useCallback((val: boolean) => {
    isManualPausedRef.current = val;
    setIsManualPaused(val);
  }, []);

  const toggleAudioPlayback = useCallback(() => {
    if (!isAudioEnabled) {
      if (readerViewMode === "visual" && currentDialogue) {
        setIsVisualSilentPlaying((prev) => {
          const next = !prev;
          isManualPausedRef.current = !next;
          setIsManualPaused(!next);
          return next;
        });
      }
      return;
    }
    if (isAudioPaused) {
      unlockAudio();
      const resumed = resumeAudio();
      setIsAudioPaused(false);
      isManualPausedRef.current = false;
      setIsManualPaused(false);
      if (!resumed) {
        // Paused during an inter-dialogue beat after the previous track finished:
        // seamlessly continue to the next passage (or replay if not auto-advancing).
        if (isAutoAdvanceRef.current) {
          nextDialogueRef.current({ fromAutoAdvance: true });
        } else if (currentDialogue && !isAudioLoading && !isAudioStarting) {
          void handlePlayAudioRef.current();
        }
      }
    } else if (
      isAudioPlaying ||
      isAutoAdvancePending ||
      isAudioLoading ||
      isAudioStarting
    ) {
      clearPendingAutoAdvance();
      if (
        (isAudioLoading || isAudioStarting) &&
        !isAudioPlaying &&
        !isAutoAdvancePending
      ) {
        audioRequestIdRef.current += 1;
        setIsAudioLoading(false);
        setIsAudioStarting(false);
        setIsAudioPaused(false);
        isManualPausedRef.current = true;
        setIsManualPaused(true);
      } else {
        if (isAudioLoading || isAudioStarting) {
          audioRequestIdRef.current += 1;
          setIsAudioLoading(false);
          setIsAudioStarting(false);
        }
        if (isAudioPlaying) {
          pauseAudio();
        }
        setIsAudioPaused(true);
        isManualPausedRef.current = true;
        setIsManualPaused(true);
      }
    } else if (currentDialogue && !isAudioLoading && !isAudioStarting) {
      unlockAudio();
      isManualPausedRef.current = false;
      setIsManualPaused(false);
      void handlePlayAudioRef.current();
    }
  }, [
    readerViewMode,
    isAudioPaused,
    isAudioPlaying,
    isAutoAdvancePending,
    isAudioEnabled,
    currentDialogue,
    isAudioLoading,
    isAudioStarting,
    clearPendingAutoAdvance,
  ]);

  const mediaControlsRef = useRef({
    toggle: toggleAudioPlayback,
    isAudioPaused,
    isAudioPlaying,
    isAutoAdvancePending,
    isAudioLoading,
    isAudioStarting,
  });
  mediaControlsRef.current = {
    toggle: toggleAudioPlayback,
    isAudioPaused,
    isAudioPlaying,
    isAutoAdvancePending,
    isAudioLoading,
    isAudioStarting,
  };

  useEffect(() => {
    if (!isReaderActive || !isAudioEnabled) return;
    return installNarrationMediaSession({
      title: novel?.metadata?.title || "Novel Navigator",
      artist: novel?.metadata?.author,
      onPlay: () => {
        const state = mediaControlsRef.current;
        if (state.isAudioPaused || !(state.isAudioPlaying || state.isAutoAdvancePending || state.isAudioLoading || state.isAudioStarting)) {
          state.toggle();
        }
      },
      onPause: () => {
        const state = mediaControlsRef.current;
        if (!state.isAudioPaused && (state.isAudioPlaying || state.isAutoAdvancePending || state.isAudioLoading || state.isAudioStarting)) {
          state.toggle();
        }
      },
    });
  }, [isReaderActive, isAudioEnabled, novel?.metadata?.title, novel?.metadata?.author]);

  useEffect(() => {
    if (!isReaderActive || !isAudioEnabled) return;
    setNarrationMediaPlaybackState(
      isAudioPaused ? "paused" : isAudioPlaying || isAutoAdvancePending ? "playing" : "none",
    );
  }, [isReaderActive, isAudioEnabled, isAudioPaused, isAudioPlaying, isAutoAdvancePending]);

  const togglePauseAudio = (e: any) => {
    e.stopPropagation();
    toggleAudioPlayback();
  };

  useEffect(() => {
    return onSessionGoalComplete((completedGoal) => {
      if (completedGoal.pauseAudioOnFinish) {
        pauseAudio();
        setIsAudioPaused(true);
        setIsManualPaused(true);
        setIsVisualSilentPlaying(false);
        setIsAutoAdvance(false);
      }
    });
  }, []);

  const getUpcomingDialogueCoordinates = useCallback(
    (
      startC: number,
      startS: number,
      startD: number,
      count: number,
    ): Array<{ c: number; s: number; d: number }> => {
      const coords: Array<{ c: number; s: number; d: number }> = [];
      let c = startC;
      let s = startS;
      let d = startD;
      for (let step = 0; step < count; step++) {
        d += 1;
        while (c < chapters.length) {
          const scenes = chapters[c]?.scenes || [];
          if (s >= scenes.length) {
            c += 1;
            s = 0;
            d = 0;
            continue;
          }
          const lines = scenes[s]?.dialogue || [];
          if (d >= lines.length) {
            s += 1;
            d = 0;
            continue;
          }
          break;
        }
        if (c >= chapters.length) break;
        coords.push({ c, s, d });
      }
      return coords;
    },
    [chapters],
  );

  const preloadAudioAssetForBlock = useCallback(
    async (
      chapterIdx: number,
      sceneIdx: number,
      dialogueIdx: number,
      options?: { cacheOnly?: boolean },
    ): Promise<GeneratedSpeechResult | null> => {
      if (!isAudioEnabled) return null;
      try {
        const scene = chapters[chapterIdx]?.scenes?.[sceneIdx];
        const dialogue = scene?.dialogue?.[dialogueIdx];
        if (!dialogue) return null;

        const charObj = dialogue.characterId
          ? (characters as any)[dialogue.characterId]
          : undefined;
        const normalizedLang = language.toLowerCase();
        const isNonEnglishTts = normalizedLang !== "en";
        const activeOrigLangCode =
          isNonEnglishTts &&
          activeTitleMetadata?.originalLanguageCode &&
          activeTitleMetadata.originalLanguageCode.toLowerCase() === normalizedLang
            ? activeTitleMetadata.originalLanguageCode.toLowerCase()
            : "";
        let spokenText = dialogue.text;
        if (activeOrigLangCode && dialogue.originalLanguageText?.trim()) {
          spokenText = dialogue.originalLanguageText.trim();
        } else if (isNonEnglishTts) {
          const cachedTranslation = getCachedPassageTranslation(
            language,
            dialogue.text,
          );
          if (cachedTranslation && cachedTranslation.trim()) {
            spokenText = cachedTranslation.trim();
          } else if (!options?.cacheOnly) {
            const batchRes = await translatePassagesBatch({
              targetLanguage: language,
              passages: [{ index: 0, text: dialogue.text }],
              novelTitle: activeTitleMetadata?.title,
            });
            if (batchRes.translations[0]?.trim()) {
              spokenText = batchRes.translations[0].trim();
            }
          }
        }
        const voiceKey = charObj?.id || "narrator";
        const targetVoiceChar = charObj || (characters as any)?.narrator;
        const localizedVoiceId = isNonEnglishTts
          ? targetVoiceChar?.voicesByLanguage?.[normalizedLang]?.voiceId
          : undefined;
        const voiceOverride = voiceOverrides[voiceKey];
        const customVoiceId = isNonEnglishTts
          ? localizedVoiceId ||
            (activeOrigLangCode && activeTitleMetadata?.hasOriginalLanguageVoices
              ? undefined
              : voiceIdOverrides[voiceKey] || charObj?.voiceId)
          : voiceIdOverrides[voiceKey] || charObj?.voiceId;
        const effectiveSpeed = computeEffectiveNarrationSpeed({
          text: spokenText,
          characterId: dialogue.characterId,
          nextCharacterId: scene?.dialogue?.[dialogueIdx + 1]?.characterId,
          emotion: dialogue.emotion,
          readingSpeed,
          variablePacing: isVariableNarrationPacing,
        });
        const dialogueAudioTag = getDialogueAudioTag({
          dialogue,
          scene,
          dialogueIndex: dialogueIdx,
          character: charObj,
        });

        return await generateSpeechDetailed(
          spokenText,
          dialogue.characterId,
          voiceOverride,
          false,
          selectedNovelId || undefined,
          charObj?.gender,
          customVoiceId,
          undefined,
          assetFilter,
          effectiveSpeed,
          dialogueAudioTag,
          isNonEnglishTts
            ? { ...options, languageCode: normalizedLang }
            : options,
        );
      } catch {
        // Silent fail for audio preloading
        return null;
      }
    },
    [
      isAudioEnabled,
      chapters,
      characters,
      voiceOverrides,
      voiceIdOverrides,
      selectedNovelId,
      assetFilter,
      readingSpeed,
      isVariableNarrationPacing,
      language,
      translateBookText,
      activeTitleMetadata?.originalLanguageCode,
      activeTitleMetadata?.hasOriginalLanguageVoices,
    ],
  );

  // Progressively load upcoming visual & audio assets while reading (no bulk preloading on the book home page)
  useEffect(() => {
    if (isMenuOpen || !currentScene) return;

    let cancelled = false;
    const isStacked = readerViewMode === "stacked";
    const visualLookaheadCount = isStacked ? 8 : 6;
    const audioLookaheadCount = isStacked ? 6 : 3;

    const upcomingCoords = getUpcomingDialogueCoordinates(
      currentChapterIndex,
      currentSceneIndex,
      currentDialogueIndex,
      visualLookaheadCount,
    );

    // In stacked view, StackedReaderView runs its own decode-aware visual lookahead prefetcher;
    // avoid duplicate background/sprite fetches and decode contention on every dialogue step.
    if (!isStacked) {
      const seenBgUrls = new Set<string>();
      const seenSpriteUrls = new Set<string>();
      const visualTasks: Array<() => Promise<unknown>> = [];

      const currentBg = resolveBackground(
        currentChapterIndex,
        currentSceneIndex,
        currentDialogueIndex,
      );
      if (currentBg) {
        seenBgUrls.add(sanitizeS3Url(currentBg));
      }

      const enqueueVisualCoord = (c: number, s: number, d: number) => {
        const dialogue = chapters[c]?.scenes?.[s]?.dialogue?.[d];
        if (!dialogue) return;

        const bgUrl = resolveBackground(c, s, d);
        if (bgUrl) {
          const key = sanitizeS3Url(bgUrl);
          if (!seenBgUrls.has(key)) {
            seenBgUrls.add(key);
            visualTasks.push(() => preloadBackgroundToCache(bgUrl));
          }
        }

        if (dialogue.characterId) {
          const spriteUrl = resolveCharacterSprite(dialogue.characterId);
          if (spriteUrl) {
            const key = sanitizeS3Url(spriteUrl);
            if (!seenSpriteUrls.has(key)) {
              seenSpriteUrls.add(key);
              visualTasks.push(() => preloadSpriteToCache(spriteUrl));
            }
          }
        }
      };

      for (const coord of upcomingCoords) {
        enqueueVisualCoord(coord.c, coord.s, coord.d);
      }

      // Also queue the next 2 distinct upcoming scene backdrops so scene transitions stay seamless
      let nextSceneC = currentChapterIndex;
      let nextSceneS = currentSceneIndex;
      let queuedAheadScenes = 0;
      while (queuedAheadScenes < 2 && nextSceneC < chapters.length) {
        nextSceneS += 1;
        const scenes = chapters[nextSceneC]?.scenes || [];
        if (nextSceneS >= scenes.length) {
          nextSceneC += 1;
          nextSceneS = -1;
          continue;
        }
        enqueueVisualCoord(nextSceneC, nextSceneS, 0);
        queuedAheadScenes += 1;
      }

      const runProgressiveVisualPrefetch = async () => {
        // Load progressively in small batches of 2 so current-scene rendering always wins bandwidth
        for (let i = 0; i < visualTasks.length; i += 2) {
          if (cancelled) return;
          const batch = visualTasks.slice(i, i + 2);
          await Promise.allSettled(batch.map((task) => task()));
        }
      };
      void runProgressiveVisualPrefetch();
    }

    if (isAudioEnabled && upcomingCoords.length > 0) {
      const audioCoords = upcomingCoords.slice(0, audioLookaheadCount);
      const preloadAudioSequence = async () => {
        // Prioritize the very next block first and immediately prime it into the
        // standby <audio> element so the next transition starts in <5ms.
        const [first, ...rest] = audioCoords;
        if (first && !cancelled) {
          const firstResult = await preloadAudioAssetForBlock(
            first.c,
            first.s,
            first.d,
          );
          if (!cancelled && firstResult?.predecodedBlobUrl) {
            primeNextAudio(
              firstResult.predecodedBlobUrl,
              firstResult.playbackRate,
            );
          }
        }
        // Warm remaining upcoming blocks in batches of 2 so rapid Next taps also hit warm audio
        for (let i = 0; i < rest.length; i += 2) {
          if (cancelled) return;
          const batch = rest.slice(i, i + 2);
          await Promise.all(
            batch.map((coord) =>
              preloadAudioAssetForBlock(coord.c, coord.s, coord.d),
            ),
          );
        }
      };
      void preloadAudioSequence();
    }

    return () => {
      cancelled = true;
    };
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    isAudioEnabled,
    isMenuOpen,
    currentScene,
    chapters,
    readerViewMode,
    getUpcomingDialogueCoordinates,
    resolveBackground,
    resolveCharacterSprite,
    preloadBackgroundToCache,
    preloadSpriteToCache,
    preloadAudioAssetForBlock,
  ]);

  // Background preloader on the Library screen: automatically preloads and preprocesses
  // the user's top currently reading books (up to MEMORY_BUDGET.maxPreloadCurrentlyReadingBooks)
  // in priority order (JSON pagination, S3 asset metadata, cloud progress sync, cover/resume
  // backdrops, opening portraits, stage texture, and cached opening audio) so opening a book
  // and clicking Start/Resume are near-instant.
  useEffect(() => {
    if (selectedNovelId) return;

    const targets = resolveTopCurrentlyReadingTargets({
      currentlyReadingNovelIds,
      allMetadata,
      bookVersions,
      uid: user?.uid || null,
      maxCount: MEMORY_BUDGET.maxPreloadCurrentlyReadingBooks,
    });
    if (targets.length === 0) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      void (async () => {
        for (const target of targets) {
          if (controller.signal.aborted) break;
          await preloadCurrentlyReadingBook({
            target,
            uid: user?.uid || null,
            stageTexture,
            isAudioEnabled,
            readingSpeed,
            isVariableNarrationPacing,
            voiceOverrides,
            signal: controller.signal,
          });
        }
      })();
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    selectedNovelId,
    currentlyReadingNovelIds,
    allMetadata,
    bookVersions,
    user?.uid,
    stageTexture,
    isAudioEnabled,
    readingSpeed,
    isVariableNarrationPacing,
    voiceOverrides,
  ]);

  // Fast book-entry warm-up: while viewing a book's home/menu screen,
  // pre-warm the entry backdrop, stage texture, opening portraits, vocabulary
  // text intervals, and opening audio (with the first clip primed into the
  // standby <audio> element) so clicking Start / Resume begins instantaneously.
  useEffect(() => {
    if (!isMenuOpen || !selectedNovelId || !currentScene) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      predecodeStageTextureAsset(stageTexture);

      const entryBg = resolveBackground(
        currentChapterIndex,
        currentSceneIndex,
        currentDialogueIndex,
      );
      if (entryBg) {
        void preloadBackgroundToCache(entryBg);
      }

      const upcomingEntryCoords = getUpcomingDialogueCoordinates(
        currentChapterIndex,
        currentSceneIndex,
        currentDialogueIndex,
        7,
      );
      const entryAndUpcoming = [
        {
          c: currentChapterIndex,
          s: currentSceneIndex,
          d: currentDialogueIndex,
        },
        ...upcomingEntryCoords,
      ];

      // Pre-warm opening speaker portraits (first 3 lines) + vocabulary interval cache (first 8 lines)
      const seenEntrySprites = new Set<string>();
      for (let i = 0; i < entryAndUpcoming.length; i++) {
        const coord = entryAndUpcoming[i];
        const line = chapters[coord.c]?.scenes?.[coord.s]?.dialogue?.[coord.d];
        if (!line) continue;
        if (i < 3 && line.characterId) {
          const spriteUrl = resolveCharacterSprite(line.characterId);
          if (spriteUrl && !seenEntrySprites.has(spriteUrl)) {
            seenEntrySprites.add(spriteUrl);
            void preloadSpriteToCache(spriteUrl);
          }
        }
        if (readerVocabLookup.byForm.size > 0 && line.text) {
          findVocabIntervalsInText(line.text, readerVocabLookup);
        }
      }

      if (!isAudioEnabled) return;
      const audioTargets = entryAndUpcoming.slice(0, 3);
      void (async () => {
        const [first, ...rest] = audioTargets;
        if (first && !cancelled) {
          const entryResult = await preloadAudioAssetForBlock(
            first.c,
            first.s,
            first.d,
          );
          if (!cancelled && entryResult?.predecodedBlobUrl) {
            primeNextAudio(
              entryResult.predecodedBlobUrl,
              entryResult.playbackRate,
            );
          }
        }
        for (const coord of rest) {
          if (cancelled) break;
          await preloadAudioAssetForBlock(coord.c, coord.s, coord.d);
        }
      })();
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isMenuOpen,
    selectedNovelId,
    currentScene,
    chapters,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    stageTexture,
    isAudioEnabled,
    readerVocabLookup,
    resolveBackground,
    resolveCharacterSprite,
    preloadBackgroundToCache,
    preloadSpriteToCache,
    getUpcomingDialogueCoordinates,
    preloadAudioAssetForBlock,
  ]);

  // Predictive low-priority background prefetcher: analyzes the user's local
  // reading history to predict the next 3 likely scenes and warms their
  // background textures, scene backdrops, opening portraits, and cached audio
  // snippets during browser idle slots without invoking live TTS generation.
  useEffect(() => {
    if (isMenuOpen || !selectedNovelId || !novel || !currentScene) return;

    const controller = new AbortController();
    const activeBookVersion = (novel.version ||
      bookVersions[selectedNovelId] ||
      "unabridged") as BookVersion;

    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      const historyEntries = getReadingHistoryEntries(user?.uid || null);
      const predictedScenes = predictNextScenesFromHistory({
        novelId: selectedNovelId,
        version: activeBookVersion,
        chapters,
        currentChapterIndex,
        currentSceneIndex,
        historyEntries,
        maxPredictions: 3,
      });

      if (predictedScenes.length === 0) return;

      void runLowPriorityScenePrefetch({
        predictedScenes,
        chapters,
        stageTexture,
        isAudioEnabled,
        audioSnippetsPerScene: 2,
        resolveBackground,
        resolveCharacterSprite,
        preloadBackground: preloadBackgroundToCache,
        preloadSprite: preloadSpriteToCache,
        preloadCachedAudioSnippet: (c, s, d) =>
          preloadAudioAssetForBlock(c, s, d, { cacheOnly: true }),
        signal: controller.signal,
      });
    }, 750);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isMenuOpen,
    selectedNovelId,
    novel,
    bookVersions,
    currentScene,
    chapters,
    currentChapterIndex,
    currentSceneIndex,
    stageTexture,
    isAudioEnabled,
    user?.uid,
    resolveBackground,
    resolveCharacterSprite,
    preloadBackgroundToCache,
    preloadSpriteToCache,
    preloadAudioAssetForBlock,
  ]);

  useEffect(() => {
    if (
      isAudioEnabled &&
      !isMenuOpen &&
      isReaderViewReady &&
      currentDialogue &&
      !isScenePaused
    ) {
      handlePlayAudio();
    }
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    isAudioEnabled,
    isMenuOpen,
    isReaderViewReady,
    currentDialogue,
    isScenePaused,
  ]);

  const wasStackedReaderActiveRef = useRef(false);
  const prevReaderReadyForStackedRef = useRef(isReaderViewReady);
  useEffect(() => {
    const prevReaderReady = prevReaderReadyForStackedRef.current;
    prevReaderReadyForStackedRef.current = isReaderViewReady;

    const isStackedOpen =
      readerViewMode === "stacked" &&
      !isMenuOpen &&
      isReaderViewReady &&
      Boolean(currentChapter && currentScene);

    if (isStackedOpen && !wasStackedReaderActiveRef.current) {
      wasStackedReaderActiveRef.current = true;
      setIsAutoAdvance(true);
      setIsManualPaused(false);
      if (isAudioEnabled) {
        if (isAudioPaused) {
          resumeAudio();
          setIsAudioPaused(false);
        } else if (
          prevReaderReady &&
          !isAudioPlaying &&
          !isAudioLoading &&
          currentDialogue &&
          !isScenePaused
        ) {
          void handlePlayAudioRef.current();
        }
      }
    } else if (!isStackedOpen) {
      wasStackedReaderActiveRef.current = false;
    }
  }, [
    readerViewMode,
    isMenuOpen,
    isReaderViewReady,
    currentChapter,
    currentScene,
    isAudioEnabled,
    isAudioPaused,
    isAudioPlaying,
    isAudioLoading,
    currentDialogue,
    isScenePaused,
  ]);

  const nextDialogue = useCallback((options?: { fromAutoAdvance?: boolean }) => {
    clearDialogueAdvanceTimer();
    if (!currentScene || !novel || isScenePaused) return;
    const now = Date.now();
    if (!options?.fromAutoAdvance && now - lastActionTime.current < DEBOUNCE_DELAY) return;
    lastActionTime.current = now;

    const isEndOfScene =
      currentDialogueIndex === currentScene.dialogue.length - 1;
    const isEndOfChapter =
      currentSceneIndex === currentChapter.scenes.length - 1;
    const isEndOfNovel =
      isEndOfScene &&
      isEndOfChapter &&
      currentChapterIndex === chapters.length - 1;

    pendingAutoAdvanceCoordRef.current = null;
    handleStopAudio({
      preserveSilentPlay: true,
      preserveAutoAdvancePending: Boolean(
        options?.fromAutoAdvance && !isEndOfNovel,
      ),
    });
    unlockAudio();

    if (isEndOfScene) {
      if (!isEndOfNovel) {
        setHistory((prev) => [
          ...prev,
          {
            chapter: currentChapterIndex,
            scene: currentSceneIndex,
            dialogue: currentDialogueIndex,
          },
        ]);

        if (currentSceneIndex < currentChapter.scenes.length - 1) {
          setCurrentSceneIndex((prev) => prev + 1);
          setCurrentDialogueIndex(0);
        } else if (currentChapterIndex < chapters.length - 1) {
          setCurrentChapterIndex((prev) => prev + 1);
          setCurrentSceneIndex(0);
          setCurrentDialogueIndex(0);
        }

        if (readerViewMode !== "stacked" && document.visibilityState !== "hidden") {
          setIsScenePaused(true);
          setTimeout(() => {
            setIsScenePaused(false);
          }, 3000);
        }
        return;
      }
    }

    if (currentDialogueIndex < currentScene.dialogue.length - 1) {
      setHistory((prev) => [
        ...prev,
        {
          chapter: currentChapterIndex,
          scene: currentSceneIndex,
          dialogue: currentDialogueIndex,
        },
      ]);
      setCurrentDialogueIndex((prev) => prev + 1);
    }
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    currentChapter?.scenes?.length,
    currentScene?.dialogue?.length,
    novel,
    isScenePaused,
    chapters,
    readerViewMode,
  ]);

  const isAutoAdvanceRef = useRef(isAutoAdvance);
  isAutoAdvanceRef.current = isAutoAdvance;
  const isManualPausedRef = useRef(isManualPaused);
  isManualPausedRef.current = isManualPaused;
  const isMenuOpenRef = useRef(isMenuOpen);
  isMenuOpenRef.current = isMenuOpen;
  const isSettingsOpenRef = useRef(isSettingsOpen);
  isSettingsOpenRef.current = isSettingsOpen;
  const autoAdvanceDelayRef = useRef(autoAdvanceDelay);
  autoAdvanceDelayRef.current = autoAdvanceDelay;
  const isVariableNarrationPacingRef = useRef(isVariableNarrationPacing);
  isVariableNarrationPacingRef.current = isVariableNarrationPacing;
  const readingSpeedRef = useRef(readingSpeed);
  readingSpeedRef.current = readingSpeed;
  const nextDialogueRef = useRef(nextDialogue);
  nextDialogueRef.current = nextDialogue;

  useEffect(() => {
    const advancePastHiddenVisualWait = () => {
      const pending = pendingAutoAdvanceCoordRef.current;
      if (
        document.visibilityState !== "hidden" ||
        !pending ||
        !isAudioEnabled ||
        isAudioPaused ||
        isScenePaused ||
        !isAutoAdvanceRef.current ||
        isManualPausedRef.current ||
        isMenuOpenRef.current ||
        isSettingsOpenRef.current ||
        pending.chapter !== currentDialogueRef.current.chapter ||
        pending.scene !== currentDialogueRef.current.scene ||
        pending.dialogue !== currentDialogueRef.current.dialogue
      ) return;
      pendingAutoAdvanceCoordRef.current = null;
      nextDialogueRef.current({ fromAutoAdvance: true });
    };
    document.addEventListener("visibilitychange", advancePastHiddenVisualWait);
    return () => document.removeEventListener("visibilitychange", advancePastHiddenVisualWait);
  }, [isAudioEnabled, isAudioPaused, isScenePaused]);

  // Resume deferred auto-advance once automatic character sprite generation completes
  useEffect(() => {
    const pending = pendingAutoAdvanceCoordRef.current;
    if (!pending) return;

    const samePosition =
      pending.chapter === currentChapterIndex &&
      pending.scene === currentSceneIndex &&
      pending.dialogue === currentDialogueIndex;

    const autoModeActive = isAutoAdvance || isVisualSilentPlaying;

    if (!samePosition || !autoModeActive || isManualPaused) {
      pendingAutoAdvanceCoordRef.current = null;
      setIsAutoAdvancePending(false);
      return;
    }

    if (isMenuOpen || isSettingsOpen || isScenePaused) {
      return;
    }

    if (isGenerating[pending.charId] || isCheckingSprite[pending.charId]) {
      return;
    }

    const revealTimer = setTimeout(() => {
      const stillPending = pendingAutoAdvanceCoordRef.current;
      if (
        stillPending &&
        stillPending.chapter === currentDialogueRef.current.chapter &&
        stillPending.scene === currentDialogueRef.current.scene &&
        stillPending.dialogue === currentDialogueRef.current.dialogue &&
        !isManualPausedRef.current &&
        !isMenuOpenRef.current &&
        !isSettingsOpenRef.current &&
        (isAutoAdvanceRef.current || isVisualSilentPlaying)
      ) {
        pendingAutoAdvanceCoordRef.current = null;
        nextDialogueRef.current({ fromAutoAdvance: true });
      }
    }, 650);

    return () => clearTimeout(revealTimer);
  }, [
    isGenerating,
    isCheckingSprite,
    isAutoAdvance,
    isVisualSilentPlaying,
    isManualPaused,
    isMenuOpen,
    isSettingsOpen,
    isScenePaused,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  // Visual Stage silent paced read-along progress (when Voice Narration is Off)
  useEffect(() => {
    if (
      isAudioEnabled ||
      readerViewMode !== "visual" ||
      isMenuOpen ||
      isScenePaused ||
      !isVisualSilentPlaying ||
      !currentDialogue
    ) {
      if (isAudioEnabled || readerViewMode !== "visual" || isMenuOpen) {
        setIsVisualSilentPlaying(false);
      }
      silentPlaybackProgressStore.reset();
      return;
    }

    const isLastInBook =
      currentChapterIndex === chapters.length - 1 &&
      currentSceneIndex === currentChapter.scenes.length - 1 &&
      currentDialogueIndex === currentScene.dialogue.length - 1;
    const isSceneTransition =
      !isLastInBook &&
      currentDialogueIndex >= (currentScene?.dialogue?.length || 1) - 1;
    const nextDialogueInScene =
      currentScene?.dialogue?.[currentDialogueIndex + 1];
    let lastFrameTime = performance.now();
    let lastPublishTime = 0;
    let readProgress = 0;
    let pauseProgress = 0;
    let rafId = 0;
    let advanced = false;
    let cachedSpeed = readingSpeedRef.current;
    let cachedTiming = computeSilentReadingTiming({
      text: currentDialogue.text,
      characterId: currentDialogue.characterId,
      nextCharacterId: nextDialogueInScene?.characterId,
      emotion: currentDialogue.emotion,
      readingSpeed: cachedSpeed,
      variablePacing: isVariableNarrationPacing,
      isSceneTransition,
    });
    silentPlaybackProgressStore.reset();

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(120, now - lastFrameTime));
      lastFrameTime = now;

      if (readingSpeedRef.current !== cachedSpeed) {
        cachedSpeed = readingSpeedRef.current;
        cachedTiming = computeSilentReadingTiming({
          text: currentDialogue.text,
          characterId: currentDialogue.characterId,
          nextCharacterId: nextDialogueInScene?.characterId,
          emotion: currentDialogue.emotion,
          readingSpeed: cachedSpeed,
          variablePacing: isVariableNarrationPacing,
          isSceneTransition,
        });
      }

      if (readProgress < 1) {
        readProgress = Math.min(
          1,
          readProgress + dt / Math.max(1, cachedTiming.readDurationMs),
        );
      } else {
        const postPauseMs = Math.max(
          1,
          cachedTiming.totalDurationMs - cachedTiming.readDurationMs,
        );
        pauseProgress = Math.min(1, pauseProgress + dt / postPauseMs);
      }

      if (now - lastPublishTime >= 30 || readProgress >= 1) {
        lastPublishTime = now;
        silentPlaybackProgressStore.set(Math.max(0, Math.min(1, readProgress)));
      }

      if (readProgress >= 1 && pauseProgress >= 1 && !advanced) {
        advanced = true;
        const isLastInBook =
          currentChapterIndex === chapters.length - 1 &&
          currentSceneIndex === currentChapter.scenes.length - 1 &&
          currentDialogueIndex === currentScene.dialogue.length - 1;

        if (isLastInBook) {
          setIsVisualSilentPlaying(false);
          silentPlaybackProgressStore.reset();
        } else {
          const activeCharId = currentCharacterIdRef.current;
          if (
            activeCharId &&
            activeCharId !== "narrator" &&
            (isGeneratingRef.current[activeCharId] ||
              isCheckingSpriteRef.current[activeCharId])
          ) {
            silentPlaybackProgressStore.set(1);
            pendingAutoAdvanceCoordRef.current = {
              chapter: currentChapterIndex,
              scene: currentSceneIndex,
              dialogue: currentDialogueIndex,
              charId: activeCharId,
            };
            return;
          }
          nextDialogueRef.current();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isAudioEnabled,
    readerViewMode,
    isMenuOpen,
    isScenePaused,
    isVisualSilentPlaying,
    currentDialogue,
    isVariableNarrationPacing,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    chapters.length,
    currentChapter?.scenes?.length,
    currentScene?.dialogue,
  ]);

  const prevDialogue = useCallback(() => {
    clearDialogueAdvanceTimer();
    if (!currentChapter || !novel) return;
    const now = Date.now();
    if (now - lastActionTime.current < DEBOUNCE_DELAY) return;
    lastActionTime.current = now;

    pendingAutoAdvanceCoordRef.current = null;
    handleStopAudio();
    unlockAudio();

    // Linear back logic: go to the previous page regardless of how we got here
    if (currentDialogueIndex > 0) {
      setCurrentDialogueIndex((prev) => prev - 1);
    } else if (currentSceneIndex > 0) {
      const prevScene = currentChapter.scenes[currentSceneIndex - 1];
      setCurrentSceneIndex((prev) => prev - 1);
      setCurrentDialogueIndex(prevScene.dialogue.length - 1);
    } else if (currentChapterIndex > 0) {
      const prevChapter = chapters[currentChapterIndex - 1];
      const lastSceneIdx = prevChapter.scenes.length - 1;
      const lastScene = prevChapter.scenes[lastSceneIdx];
      setCurrentChapterIndex((prev) => prev - 1);
      setCurrentSceneIndex(lastSceneIdx);
      setCurrentDialogueIndex(lastScene.dialogue.length - 1);
    }

    // Maintain history for consistency if nextDialogue uses it
    if (history.length > 0) {
      setHistory((prev) => prev.slice(0, -1));
    }
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    currentChapter?.scenes,
    chapters,
    history,
    novel,
  ]);

  const performReturnToLandingPage = useCallback(() => {
    handleStopAudio();
    pendingJumpRef.current = null;
    pendingAutoStartRef.current = null;
    skipProgressRestoreNovelRef.current = null;
    setIsNavigatingToLanding(true);
    if (landingNavRafRef.current !== null) {
      cancelAnimationFrame(landingNavRafRef.current);
    }
    landingNavRafRef.current = requestAnimationFrame(() => {
      landingNavRafRef.current = null;
      startLandingTransition(() => {
        setIsMenuOpen(true);
        setSelectedNovelId(null);
      });
    });
  }, [handleStopAudio, setIsMenuOpen, setSelectedNovelId]);

  const returnToLandingPage = useCallback(() => {
    const currentlyInReader = Boolean(selectedNovelId && !isMenuOpen);
    if (currentlyInReader && getPromptOnExitReading()) {
      const exitedNovel =
        allMetadata.find((m) => m.id === selectedNovelId) ||
        (novel?.metadata?.id === selectedNovelId ? novel.metadata : null);
      if (exitedNovel) {
        handleStopAudio();
        pendingAfterExitShelfRef.current = performReturnToLandingPage;
        setExitReadingShelfNovel(exitedNovel);
        return;
      }
    }
    performReturnToLandingPage();
  }, [
    selectedNovelId,
    isMenuOpen,
    allMetadata,
    novel,
    handleStopAudio,
    performReturnToLandingPage,
  ]);

  // Hydrate initial SPA URL deep-link (/book/:novelId or /read/:novelId/:chapter/:scene/:dialogue)
  const pendingInitialRouteNovelRef = useRef<string | null>(
    appRouter.initialRoute.view !== "landing" && appRouter.initialRoute.novelId
      ? appRouter.initialRoute.novelId
      : null,
  );
  const hasHydratedInitialRouteRef = useRef(false);

  useEffect(() => {
    if (hasHydratedInitialRouteRef.current) return;
    hasHydratedInitialRouteRef.current = true;
    const init = appRouter.initialRoute;
    if (init.view === "landing" || !init.novelId) return;
    if (init.version) {
      setBookVersions((prev) =>
        prev[init.novelId!] === init.version
          ? prev
          : { ...prev, [init.novelId!]: init.version! },
      );
    }
    if (init.view === "book") {
      setSelectedNovelId(init.novelId);
      setIsMenuOpen(true);
      return;
    }
    if (init.view === "read") {
      if (init.mode) {
        setReaderViewMode(init.mode);
      }
      if (
        typeof init.chapter === "number" &&
        typeof init.scene === "number" &&
        typeof init.dialogue === "number"
      ) {
        pendingJumpRef.current = {
          novelId: init.novelId,
          version: init.version,
          chapterIndex: init.chapter,
          sceneIndex: init.scene,
          dialogueIndex: init.dialogue,
        };
      } else {
        pendingAutoStartRef.current = {
          novelId: init.novelId,
          version:
            init.version ||
            useReaderStore.getState().bookVersions[init.novelId] ||
            "unabridged",
        };
      }
      setSelectedNovelId(init.novelId);
    }
  }, [appRouter.initialRoute, setBookVersions, setIsMenuOpen, setReaderViewMode, setSelectedNovelId]);

  // Sync browser Back / Forward navigation (popstate) back into reader/book/landing state
  useEffect(() => {
    return appRouter.subscribePopState((nextRoute) => {
      pendingInitialRouteNovelRef.current = null;
      handleStopAudio();
      if (nextRoute.view === "landing" || !nextRoute.novelId) {
        pendingJumpRef.current = null;
        pendingAutoStartRef.current = null;
        skipProgressRestoreNovelRef.current = null;
        setIsMenuOpen(true);
        setSelectedNovelId(null);
        return;
      }
      if (nextRoute.version) {
        setBookVersions((prev) =>
          prev[nextRoute.novelId!] === nextRoute.version
            ? prev
            : { ...prev, [nextRoute.novelId!]: nextRoute.version! },
        );
      }
      if (nextRoute.view === "book") {
        pendingJumpRef.current = null;
        pendingAutoStartRef.current = null;
        setSelectedNovelId(nextRoute.novelId);
        setIsMenuOpen(true);
        return;
      }
      if (nextRoute.mode) {
        setReaderViewMode(nextRoute.mode);
      }
      const readerState = useReaderStore.getState();
      const sameLoadedNovel =
        readerState.selectedNovelId === nextRoute.novelId &&
        readerState.novel?.metadata?.id === nextRoute.novelId &&
        (!nextRoute.version || readerState.novel?.version === nextRoute.version);
      if (sameLoadedNovel) {
        if (
          typeof nextRoute.chapter === "number" &&
          typeof nextRoute.scene === "number" &&
          typeof nextRoute.dialogue === "number"
        ) {
          setCurrentChapterIndex(nextRoute.chapter);
          setCurrentSceneIndex(nextRoute.scene);
          setCurrentDialogueIndex(nextRoute.dialogue);
          setJumpRequestNonce((n) => n + 1);
        }
        setIsMenuOpen(false);
        return;
      }
      if (
        typeof nextRoute.chapter === "number" &&
        typeof nextRoute.scene === "number" &&
        typeof nextRoute.dialogue === "number"
      ) {
        pendingJumpRef.current = {
          novelId: nextRoute.novelId,
          version: nextRoute.version,
          chapterIndex: nextRoute.chapter,
          sceneIndex: nextRoute.scene,
          dialogueIndex: nextRoute.dialogue,
        };
      } else {
        pendingAutoStartRef.current = {
          novelId: nextRoute.novelId,
          version:
            nextRoute.version ||
            readerState.bookVersions[nextRoute.novelId] ||
            "unabridged",
        };
      }
      setSelectedNovelId(nextRoute.novelId);
    });
  }, [
    appRouter,
    handleStopAudio,
    setBookVersions,
    setCurrentChapterIndex,
    setCurrentDialogueIndex,
    setCurrentSceneIndex,
    setIsMenuOpen,
    setJumpRequestNonce,
    setReaderViewMode,
    setSelectedNovelId,
  ]);

  // Keep browser URL in sync with Landing / Book Menu / Active Reader state
  useEffect(() => {
    if (!hasHydratedInitialRouteRef.current) return;
    if (pendingInitialRouteNovelRef.current) {
      if (
        selectedNovelId === pendingInitialRouteNovelRef.current &&
        novel?.metadata?.id === selectedNovelId
      ) {
        pendingInitialRouteNovelRef.current = null;
      } else {
        return;
      }
    }
    if (!selectedNovelId) {
      appRouter.syncRouteState({ view: "landing" });
      return;
    }
    if (isNovelLoading || !novel || novel.metadata?.id !== selectedNovelId) {
      return;
    }
    if (isMenuOpen) {
      appRouter.syncRouteState({
        view: "book",
        novelId: selectedNovelId,
        version: activeReaderVersion,
      });
      return;
    }
    appRouter.syncRouteState({
      view: "read",
      novelId: selectedNovelId,
      chapter: currentChapterIndex,
      scene: currentSceneIndex,
      dialogue: currentDialogueIndex,
      version: activeReaderVersion,
      mode: readerViewMode,
    });
  }, [
    appRouter,
    selectedNovelId,
    isNovelLoading,
    novel,
    isMenuOpen,
    activeReaderVersion,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    readerViewMode,
  ]);

  const androidBackHandlerRef = useRef<() => void>(() => {});
  androidBackHandlerRef.current = () => {
    if (isAuthModalOpen) {
      setIsAuthModalOpen(false);
      return;
    }
    if (isCloudSyncModalOpen) {
      setIsCloudSyncModalOpen(false);
      return;
    }
    if (isVoiceSettingsOpen) {
      setIsVoiceSettingsOpen(false);
      return;
    }
    if (isSettingsOpen) {
      setIsSettingsOpen(false);
      return;
    }
    if (isPreviewAllVoicesOpen) {
      setIsPreviewAllVoicesOpen(false);
      return;
    }
    if (isCharVoiceSelectorOpen) {
      setIsCharVoiceSelectorOpen(false);
      return;
    }
    if (isSpriteHistoryOpen) {
      setIsSpriteHistoryOpen(false);
      return;
    }
    if (isRegenerateModalOpen) {
      setIsRegenerateModalOpen(false);
      return;
    }
    if (isRelationshipMapOpen) {
      setIsRelationshipMapOpen(false);
      return;
    }
    if (isDramatisPersonaeOpen) {
      setIsDramatisPersonaeOpen(false);
      return;
    }
    if (isBackgroundSelectorOpen) {
      setIsBackgroundSelectorOpen(false);
      return;
    }
    if (isImageGeneratorOpen) {
      setIsImageGeneratorOpen(false);
      return;
    }
    if (isProgressOpen) {
      setIsProgressOpen(false);
      return;
    }
    if (isChatOpen) {
      setIsChatOpen(false);
      return;
    }
    if (annotationDialogState) {
      setAnnotationDialogState(null);
      return;
    }
    if (isVocabularyOpen) {
      setIsVocabularyOpen(false);
      return;
    }
    if (quoteSharePayload) {
      setQuoteSharePayload(null);
      return;
    }
    if (isBookmarksOpen) {
      setIsBookmarksOpen(false);
      return;
    }
    if (isQuickJumpOpen) {
      setIsQuickJumpOpen(false);
      return;
    }
    if (isChapterMenuOpen) {
      setIsChapterMenuOpen(false);
      return;
    }
    if (isReadingHistoryOpen) {
      setIsReadingHistoryOpen(false);
      return;
    }
    if (isSessionLogOpen) {
      setIsSessionLogOpen(false);
      return;
    }
    if (isImportQueueOpen) {
      setIsImportQueueOpen(false);
      return;
    }
    if (completedSessionSummary) {
      setCompletedSessionSummary(null);
      return;
    }
    if (isAdminOpen) {
      setIsAdminOpen(false);
      return;
    }
    if (isCharLoreOpen) {
      setIsCharLoreOpen(false);
      return;
    }
    if (openVisualNavMenu) {
      setOpenVisualNavMenu(null);
      return;
    }
    if (isNavOpen) {
      setIsNavOpen(false);
      return;
    }
    if (vocabHoverState) {
      vocabHoverReqIdRef.current += 1;
      setVocabHoverState(null);
      return;
    }
    if (selectedText.trim()) {
      clearAllTextSelection();
      return;
    }
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return;
    }
    if (selectedNovelId) {
      if (!isMenuOpen) {
        handleStopAudio();
        setIsMenuOpen(true);
      } else {
        returnToLandingPage();
      }
      return;
    }
    void import("@capacitor/app")
      .then(({ App: CapApp }) => CapApp.minimizeApp().catch(() => CapApp.exitApp()))
      .catch(() => {});
  };

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let disposed = false;
    let listenerHandle: { remove: () => Promise<void> } | null = null;

    void import("@capacitor/app")
      .then(({ App: CapApp }) =>
        CapApp.addListener("backButton", () => {
          androidBackHandlerRef.current();
        }),
      )
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          listenerHandle = handle;
        }
      })
      .catch(() => {
        // @capacitor/app plugin unavailable
      });

    return () => {
      disposed = true;
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, []);

  // In dev mode, quietly keep the dev container warm while an active embedding backfill runs
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let cancelled = false;
    let timerId: number | null = null;
    let inactiveChecks = 0;

    const ping = async () => {
      if (cancelled) return;
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) timerId = window.setTimeout(ping, 15_000);
          return;
        }
        const data = (await res.json()) as { backfillActive?: boolean };
        if (cancelled) return;
        if (data.backfillActive) {
          inactiveChecks = 0;
          timerId = window.setTimeout(ping, 20_000);
        } else {
          inactiveChecks += 1;
          if (inactiveChecks < 2) {
            timerId = window.setTimeout(ping, 10_000);
          }
        }
      } catch {
        // Retry after a brief pause if the dev server is restarting
        if (!cancelled) {
          timerId = window.setTimeout(ping, 15_000);
        }
      }
    };

    timerId = window.setTimeout(ping, 2_000);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && novel) {
        e.preventDefault();
        handleStopAudio();
        setQuickJumpInitialQuery("");
        setIsQuickJumpOpen((prev) => !prev);
        return;
      }

      if (e.key === "Escape") {
        if (isVoiceSettingsOpen) {
          e.preventDefault();
          setIsVoiceSettingsOpen(false);
          return;
        }
        if (isSettingsOpen) {
          e.preventDefault();
          setIsSettingsOpen(false);
          return;
        }
      }

      // Don't trigger if user is typing in an input, textarea, or select
      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === "INPUT" ||
        activeTag === "TEXTAREA" ||
        activeTag === "SELECT" ||
        (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }

      if (
        isMenuOpen ||
        Boolean(completedSessionSummary) ||
        isSessionLogOpen ||
        isReadingHistoryOpen ||
        isChapterMenuOpen ||
        isQuickJumpOpen ||
        isBookmarksOpen ||
        Boolean(quoteSharePayload) ||
        isVocabularyOpen ||
        Boolean(annotationDialogState) ||
        isChatOpen ||
        isSettingsOpen ||
        isVoiceSettingsOpen ||
        isPreviewAllVoicesOpen ||
        isProgressOpen ||
        isBackgroundSelectorOpen ||
        isImageGeneratorOpen ||
        isAdminOpen ||
        isDramatisPersonaeOpen ||
        isRelationshipMapOpen ||
        isRegenerateModalOpen ||
        isSpriteHistoryOpen ||
        isCharVoiceSelectorOpen ||
        !novel
      )
        return;

      if (
        (e.key === " " || e.code === "Space") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        if (e.repeat) return;
        if (readerViewMode === "stacked" && !isAudioEnabled) {
          // Handled inside StackedReaderView for silent paced reading
          return;
        }
        e.preventDefault();
        if (
          readerViewMode === "stacked" &&
          !isAudioPlaying &&
          !isAudioPaused &&
          !isAudioLoading
        ) {
          setIsAutoAdvance(true);
          setIsManualPaused(false);
        }
        toggleAudioPlayback();
      } else if (
        e.key === "ArrowRight" ||
        e.key === "Enter" ||
        (readerViewMode === "stacked" && e.key === "ArrowDown")
      ) {
        if (e.key === "ArrowDown") e.preventDefault();
        if (isDialogueHidden) {
          setIsDialogueHidden(false);
        } else {
          nextDialogue();
        }
      } else if (
        e.key === "ArrowLeft" ||
        e.key === "Backspace" ||
        (readerViewMode === "stacked" && e.key === "ArrowUp")
      ) {
        if (e.key === "ArrowUp") e.preventDefault();
        prevDialogue();
      } else if (e.key.toLowerCase() === "h" && readerViewMode === "visual") {
        setIsDialogueHidden((prev) => !prev);
      } else if (
        e.key === "Escape" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
          return;
        }
        if (isVocabHoverOpen) {
          return;
        }
        if (openVisualNavMenu) {
          e.preventDefault();
          setOpenVisualNavMenu(null);
          return;
        }
        if (isCharLoreOpen) {
          e.preventDefault();
          setIsCharLoreOpen(false);
          return;
        }
        if (selectedText.trim()) {
          e.preventDefault();
          clearAllTextSelection();
          return;
        }
        e.preventDefault();
        returnToLandingPage();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (readerViewMode === "stacked") return;
      if ((e.target as HTMLElement | null)?.closest?.("[data-side-notes-ui='true']")) {
        return;
      }

      // Don't trigger if target is scrollable (e.g. over a long text that needs actual scrolling)
      let target = e.target as HTMLElement;
      let isScrollable = false;
      while (target && target !== document.body) {
        const style = window.getComputedStyle(target);
        if (
          target.scrollHeight > target.clientHeight &&
          (style.overflowY === "auto" || style.overflowY === "scroll")
        ) {
          isScrollable = true;
          break;
        }
        target = target.parentElement as HTMLElement;
      }

      if (isScrollable) return;

      if (
        isMenuOpen ||
        Boolean(completedSessionSummary) ||
        isSessionLogOpen ||
        isReadingHistoryOpen ||
        isChapterMenuOpen ||
        isQuickJumpOpen ||
        isBookmarksOpen ||
        Boolean(quoteSharePayload) ||
        Boolean(annotationDialogState) ||
        isChatOpen ||
        isSettingsOpen ||
        isVoiceSettingsOpen ||
        isPreviewAllVoicesOpen ||
        isProgressOpen ||
        isBackgroundSelectorOpen ||
        isImageGeneratorOpen ||
        !novel
      )
        return;

      if (e.deltaY > 10) {
        if (isDialogueHidden) {
          setIsDialogueHidden(false);
        } else {
          nextDialogue();
        }
      } else if (e.deltaY < -10) {
        prevDialogue();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("wheel", handleWheel, { passive: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("wheel", handleWheel);
    };
  }, [
    nextDialogue,
    prevDialogue,
    toggleAudioPlayback,
    readerViewMode,
    isAudioEnabled,
    isAudioPlaying,
    isAudioPaused,
    isAudioLoading,
    isMenuOpen,
    completedSessionSummary,
    isSessionLogOpen,
    isReadingHistoryOpen,
    isChapterMenuOpen,
    isQuickJumpOpen,
    isBookmarksOpen,
    quoteSharePayload,
    annotationDialogState,
    isChatOpen,
    isSettingsOpen,
    isVoiceSettingsOpen,
    isPreviewAllVoicesOpen,
    isProgressOpen,
    isBackgroundSelectorOpen,
    isImageGeneratorOpen,
    isAdminOpen,
    isDramatisPersonaeOpen,
    isRelationshipMapOpen,
    isRegenerateModalOpen,
    isSpriteHistoryOpen,
    isCharVoiceSelectorOpen,
    isDialogueHidden,
    isVocabHoverOpen,
    openVisualNavMenu,
    isCharLoreOpen,
    selectedText,
    clearAllTextSelection,
    novel,
  ]);

  useEffect(() => {
    if (isChapterMenuOpen) {
      setTimeout(() => {
        const selected = document.querySelector(".main-chapter-selected");
        if (selected && selected.parentElement) {
          const container = selected.parentElement.parentElement;
          if (container) {
            container.scrollTop =
              (selected as HTMLElement).offsetTop -
              container.clientHeight / 2 +
              (selected as HTMLElement).clientHeight / 2;
          }
        }
      }, 150);
    }
  }, [isChapterMenuOpen]);

  const handleStartReading = async (
    forceStartFromBeginning: boolean = false,
  ) => {
    handleStopAudio();
    unlockAudio();
    soundscapeEngine.resume();
    let startC = currentChapterIndex;

    let startS = currentSceneIndex;
    let startD = currentDialogueIndex;

    if (forceStartFromBeginning) {
      if (selectedNovelId) {
        const currentVersion = novel?.version || "unabridged";
        resetProgress(selectedNovelId, user?.uid, currentVersion);
        setProgressRefreshKey((prev) => prev + 1);
      }
      startC = 0;
      startS = 0;
      startD = 0;
      setCurrentChapterIndex(0);
      setCurrentSceneIndex(0);
      setCurrentDialogueIndex(0);
      setHistory([]);
    } else if (selectedNovelId && novel) {
      const effectiveUid = userRef.current?.uid || auth.currentUser?.uid;
      if (effectiveUid) {
        const currentVersion =
          novel.version || bookVersions[selectedNovelId] || "unabridged";
        const syncKey = `${effectiveUid}:${selectedNovelId}:${currentVersion}`;
        const existingSync = activeCloudSyncRef.current;
        let synced: Awaited<ReturnType<typeof loadProgressFromCloud>> = null;

        if (existingSync && existingSync.key === syncKey) {
          synced = existingSync.settled
            ? existingSync.result
            : await Promise.race([
                existingSync.promise,
                new Promise<null>((resolve) =>
                  window.setTimeout(() => resolve(null), 600),
                ),
              ]);
        } else {
          synced = await loadProgressFromCloud(
            effectiveUid,
            selectedNovelId,
            currentVersion,
            { timeoutMs: 1500 },
          );
        }

        if (synced?.lastPosition && novel.chapters.length > 0) {
          const safeCh = Math.max(
            0,
            Math.min(synced.lastPosition.chapterIndex, novel.chapters.length - 1),
          );
          const scenes = novel.chapters[safeCh]?.scenes || [];
          const safeSc =
            scenes.length > 0
              ? Math.max(0, Math.min(synced.lastPosition.sceneIndex, scenes.length - 1))
              : 0;
          const dialogues = scenes[safeSc]?.dialogue || [];
          const safeDlg =
            dialogues.length > 0
              ? Math.max(0, Math.min(synced.lastPosition.dialogueIndex, dialogues.length - 1))
              : 0;
          startC = safeCh;
          startS = safeSc;
          startD = safeDlg;
          setCurrentChapterIndex(safeCh);
          setCurrentSceneIndex(safeSc);
          setCurrentDialogueIndex(safeDlg);
        }
      }
    }

    if (
      novel?.metadata?.videoIntro &&
      startC === 0 &&
      startS === 0 &&
      startD === 0
    ) {
      setIsVideoPreloading(true);
      setVideoPreloadPercent(0);
      try {
        const url = novel.metadata.videoIntro;

        // Check cache first
        const cachedVideo = await getFromCache("videos", url);
        if (cachedVideo) {
          console.log("Using cached video:", url);
          setPreloadedVideoUrl(URL.createObjectURL(cachedVideo));
          setIsVideoPlaying(true);
          setIsVideoPreloading(false);
          return;
        }

        // Send a 1-byte range request to determine total size and if Range is supported
        const initRes = await fetch(url, { headers: { Range: "bytes=0-0" } });
        if (!initRes.ok)
          throw new Error("Range fetch failed: " + initRes.status);

        const contentRange = initRes.headers.get("content-range");
        if (!contentRange) {
          // Fallback if Range is not supported
          const fallbackRes = await fetch(url);
          if (!fallbackRes.ok)
            throw new Error("Fallback fetch failed: " + fallbackRes.status);
          const blob = await fallbackRes.blob();
          await saveToCache("videos", url, blob);
          setPreloadedVideoUrl(URL.createObjectURL(blob));
          setIsVideoPlaying(true);
          return;
        }

        const totalSize = parseInt(contentRange.split("/")[1]);
        let downloadedSize = 0;
        const chunkSize = 2 * 1024 * 1024; // 2MB chunks
        const chunks: Blob[] = [];

        while (downloadedSize < totalSize) {
          const end = Math.min(downloadedSize + chunkSize - 1, totalSize - 1);
          const res = await fetch(url, {
            headers: { Range: `bytes=${downloadedSize}-${end}` },
          });
          if (!res.ok) throw new Error("Chunk fetch failed: " + res.status);

          chunks.push(await res.blob());
          downloadedSize = end + 1;
          setVideoPreloadPercent(
            Math.round((downloadedSize / totalSize) * 100),
          );
        }

        const finalBlob = new Blob(chunks, { type: "video/mp4" });
        await saveToCache("videos", url, finalBlob);
        setPreloadedVideoUrl(URL.createObjectURL(finalBlob));
        setIsVideoPlaying(true);
      } catch (err) {
        console.error("Video preload error:", err);
        // fallback
        setIsVideoPlaying(true);
      } finally {
        setIsVideoPreloading(false);
        setVideoPreloadPercent(0);
      }
    } else {
      startGame({ skipAudioReset: true });
    }
  };

  const toggleCurrentlyReading = (id: string) => {
    setCurrentlyReadingInitialized(true);
    setCurrentlyReadingNovelIds((prev) => {
      const exists = prev.includes(id);
      if (exists) {
        setCurrentlyReadingDismissedIds((d) =>
          d.includes(id) ? d : [...d, id].slice(-50),
        );
        return prev.filter((item) => item !== id);
      } else {
        setCurrentlyReadingDismissedIds((d) => d.filter((item) => item !== id));
        return [id, ...prev.filter((item) => item !== id)].slice(0, 50);
      }
    });
  };

  const removeFromCurrentlyReading = (id: string) => {
    setCurrentlyReadingInitialized(true);
    setCurrentlyReadingNovelIds((prev) => prev.filter((item) => item !== id));
    setCurrentlyReadingDismissedIds((d) =>
      d.includes(id) ? d : [...d, id].slice(-50),
    );
  };

  const clearCurrentlyReading = useCallback(() => {
    const currentIds = currentlyReadingNovelIdsRef.current;
    setCurrentlyReadingInitialized(true);
    setCurrentlyReadingNovelIds([]);
    if (currentIds.length > 0) {
      setCurrentlyReadingDismissedIds((d) =>
        Array.from(new Set([...d, ...currentIds])).slice(-50),
      );
    }
  }, []);

  const reorderCurrentlyReading = useCallback((orderedIds: string[]) => {
    setCurrentlyReadingInitialized(true);
    setCurrentlyReadingNovelIds((prev) => {
      const unique = Array.from(new Set(orderedIds));
      const remaining = prev.filter((id) => !unique.includes(id));
      const next = [...unique, ...remaining].slice(0, 50);
      if (next.length === prev.length && next.every((id, i) => id === prev[i])) {
        return prev;
      }
      return next;
    });
  }, []);

  const toggleWantToRead = useCallback((id: string) => {
    setWantToReadNovelIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [id, ...prev.filter((item) => item !== id)].slice(0, 100),
    );
  }, []);

  const removeFromWantToRead = useCallback((id: string) => {
    setWantToReadNovelIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const clearWantToRead = useCallback(() => {
    setWantToReadNovelIds([]);
  }, []);

  const reorderWantToRead = useCallback((orderedIds: string[]) => {
    setWantToReadNovelIds((prev) => {
      const unique = Array.from(new Set(orderedIds));
      const remaining = prev.filter((id) => !unique.includes(id));
      const next = [...unique, ...remaining].slice(0, 100);
      if (next.length === prev.length && next.every((id, i) => id === prev[i])) {
        return prev;
      }
      return next;
    });
  }, []);

  const startGame = (options?: { skipAudioReset?: boolean }) => {
    if (!options?.skipAudioReset) {
      handleStopAudio();
      unlockAudio();
    }
    soundscapeEngine.unlockContext();
    setIsMenuOpen(false);
  };

  const togglePin = (id: string) => {
    setPinnedNovelIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  const isLandingVisible = !selectedNovelId || !novel;
  const shouldKeepLandingMounted = MEMORY_BUDGET.keepLandingMounted;

  useEffect(() => {
    if (!isNavigatingToLanding) return;
    if (isLandingVisible && !isLandingTransitionPending) {
      const raf = requestAnimationFrame(() => {
        setIsNavigatingToLanding(false);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isNavigatingToLanding, isLandingVisible, isLandingTransitionPending]);

  useLayoutEffect(() => {
    const isBookHomepageOpen = Boolean(selectedNovelId && novel && isMenuOpen);
    const isLibraryHomepageOpen = isLandingVisible;
    if (!isBookHomepageOpen && !isLibraryHomepageOpen) return;

    const targetScrollY =
      isLibraryHomepageOpen && shouldKeepLandingMounted
        ? landingScrollYRef.current
        : 0;

    const applyScroll = () => {
      window.scrollTo({ top: targetScrollY, left: 0, behavior: "auto" });
      document.documentElement.scrollTop = targetScrollY;
      document.body.scrollTop = targetScrollY;
    };

    applyScroll();
    const rafId = window.requestAnimationFrame(applyScroll);
    return () => window.cancelAnimationFrame(rafId);
  }, [selectedNovelId, isMenuOpen, isLandingVisible, shouldKeepLandingMounted]);

  const activeAdminEditScopeKey = selectedNovelId
    ? `${selectedNovelId}:${activeBookVersion}`
    : "";

  const activePendingAdminEdits = useMemo<PendingAdminDialogueEdit[]>(() => {
    if (!activeAdminEditScopeKey) return [];
    const bucket = pendingAdminEditsByScope[activeAdminEditScopeKey];
    if (!bucket) return [];
    return Object.values(bucket).sort(
      (a, b) =>
        a.chapterIndex - b.chapterIndex ||
        a.sceneIndex - b.sceneIndex ||
        a.dialogueIndex - b.dialogueIndex,
    );
  }, [activeAdminEditScopeKey, pendingAdminEditsByScope]);

  const totalPendingAdminEditCount = useMemo(
    () =>
      Object.values(pendingAdminEditsByScope).reduce(
        (sum, bucket) => sum + Object.keys(bucket).length,
        0,
      ),
    [pendingAdminEditsByScope],
  );

  useEffect(() => {
    if (!isAdmin || totalPendingAdminEditCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isAdmin, totalPendingAdminEditCount]);

  useEffect(() => {
    if (!adminCommitSuccessMsg) return;
    const timer = window.setTimeout(() => setAdminCommitSuccessMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [adminCommitSuccessMsg]);

  const handleOpenAdminEditDialogue = useCallback(
    (chapterIndex: number, sceneIndex: number, dialogueIndex: number) => {
      if (!isAdmin || !novel) return;
      const targetChapter = novel.chapters?.[chapterIndex];
      const targetScene = targetChapter?.scenes?.[sceneIndex];
      const targetDialogue = targetScene?.dialogue?.[dialogueIndex];
      if (!targetDialogue) return;
      handleStopAudio();
      setAdminCommitError(null);
      setAdminEditDialogueTarget({
        chapterIndex,
        sceneIndex,
        dialogueIndex,
        chapterTitle: targetChapter?.title,
        sceneTitle: targetScene?.title,
        dialogue: targetDialogue,
      });
    },
    [isAdmin, novel, handleStopAudio],
  );

  const handleStageAdminDialogueEdit = useCallback(
    (payload: AdminEditDialogueSavePayload) => {
      if (!isAdmin || !selectedNovelId || !novel) return;
      const ch = novel.chapters?.[payload.chapterIndex];
      const sc = ch?.scenes?.[payload.sceneIndex];
      const currentLine = sc?.dialogue?.[payload.dialogueIndex];
      if (!ch || !sc || !currentLine) return;

      const updatedLine: DialogueLine = { ...currentLine, text: payload.text.trim() };
      if (payload.characterId && payload.characterId.toLowerCase() !== "narrator") {
        updatedLine.characterId = payload.characterId;
      } else {
        delete updatedLine.characterId;
      }
      if (payload.emotion && payload.emotion.trim()) {
        updatedLine.emotion = payload.emotion.trim();
      } else {
        delete updatedLine.emotion;
      }
      if (payload.modernText !== undefined) {
        if (payload.modernText && payload.modernText.trim()) {
          updatedLine.modernText = payload.modernText.trim();
        } else {
          delete updatedLine.modernText;
        }
      }

      const scopeKey = `${selectedNovelId}:${activeBookVersion}`;
      const blockKey = `${payload.chapterIndex}:${payload.sceneIndex}:${payload.dialogueIndex}`;

      // Immediately update the live reader view
      setNovel((prev) => {
        if (!prev || prev.metadata?.id !== selectedNovelId) return prev;
        const prevCh = prev.chapters?.[payload.chapterIndex];
        const prevSc = prevCh?.scenes?.[payload.sceneIndex];
        if (!prevCh || !prevSc || !prevSc.dialogue?.[payload.dialogueIndex]) return prev;
        const nextDialogue = prevSc.dialogue.slice();
        nextDialogue[payload.dialogueIndex] = updatedLine;
        const nextScenes = prevCh.scenes.slice();
        nextScenes[payload.sceneIndex] = { ...prevSc, dialogue: nextDialogue };
        const nextChapters = prev.chapters.slice();
        nextChapters[payload.chapterIndex] = { ...prevCh, scenes: nextScenes };
        return { ...prev, chapters: nextChapters };
      });

      // Stage in pending edits map, preserving the true pre-edit originalLine
      setPendingAdminEditsByScope((prev) => {
        const existingBucket = prev[scopeKey] || {};
        const existingEntry = existingBucket[blockKey];
        const trueOriginal = existingEntry ? existingEntry.originalLine : currentLine;

        const isBackToOriginal =
          (trueOriginal.characterId ?? null) === (updatedLine.characterId ?? null) &&
          trueOriginal.text === updatedLine.text &&
          (trueOriginal.emotion ?? null) === (updatedLine.emotion ?? null) &&
          (trueOriginal.modernText ?? null) === (updatedLine.modernText ?? null);

        const nextBucket = { ...existingBucket };
        if (isBackToOriginal) {
          delete nextBucket[blockKey];
        } else {
          nextBucket[blockKey] = {
            key: blockKey,
            chapterIndex: payload.chapterIndex,
            sceneIndex: payload.sceneIndex,
            dialogueIndex: payload.dialogueIndex,
            chapterTitle: ch.title,
            sceneTitle: sc.title,
            originalLine: trueOriginal,
            updatedLine,
          };
        }

        const nextAll = { ...prev };
        if (Object.keys(nextBucket).length === 0) {
          delete nextAll[scopeKey];
        } else {
          nextAll[scopeKey] = nextBucket;
        }
        return nextAll;
      });

      setAdminCommitError(null);
      setAdminCommitSuccessMsg(null);
      handleStopAudio();
    },
    [isAdmin, selectedNovelId, novel, activeBookVersion, setNovel, handleStopAudio],
  );

  const handleRevertAdminDialogueEdit = useCallback(
    (blockKey: string) => {
      if (!selectedNovelId || !activeAdminEditScopeKey) return;
      const entry = pendingAdminEditsByScope[activeAdminEditScopeKey]?.[blockKey];
      if (!entry) return;

      setNovel((prev) => {
        if (!prev || prev.metadata?.id !== selectedNovelId) return prev;
        const ch = prev.chapters?.[entry.chapterIndex];
        const sc = ch?.scenes?.[entry.sceneIndex];
        if (!ch || !sc || !sc.dialogue?.[entry.dialogueIndex]) return prev;
        const nextDialogue = sc.dialogue.slice();
        nextDialogue[entry.dialogueIndex] = entry.originalLine;
        const nextScenes = ch.scenes.slice();
        nextScenes[entry.sceneIndex] = { ...sc, dialogue: nextDialogue };
        const nextChapters = prev.chapters.slice();
        nextChapters[entry.chapterIndex] = { ...ch, scenes: nextScenes };
        return { ...prev, chapters: nextChapters };
      });

      setPendingAdminEditsByScope((prev) => {
        const bucket = prev[activeAdminEditScopeKey];
        if (!bucket || !bucket[blockKey]) return prev;
        const nextBucket = { ...bucket };
        delete nextBucket[blockKey];
        const nextAll = { ...prev };
        if (Object.keys(nextBucket).length === 0) {
          delete nextAll[activeAdminEditScopeKey];
        } else {
          nextAll[activeAdminEditScopeKey] = nextBucket;
        }
        return nextAll;
      });
      setAdminCommitError(null);
      handleStopAudio();
    },
    [selectedNovelId, activeAdminEditScopeKey, pendingAdminEditsByScope, setNovel, handleStopAudio],
  );

  const handleDiscardAllAdminDialogueEdits = useCallback(() => {
    if (!selectedNovelId || !activeAdminEditScopeKey) return;
    const bucket = pendingAdminEditsByScope[activeAdminEditScopeKey];
    if (!bucket) return;
    const entries = Object.values(bucket);
    if (entries.length === 0) return;

    setNovel((prev) => {
      if (!prev || prev.metadata?.id !== selectedNovelId) return prev;
      const nextChapters = prev.chapters.slice();
      for (const entry of entries) {
        const ch = nextChapters[entry.chapterIndex];
        const sc = ch?.scenes?.[entry.sceneIndex];
        if (!ch || !sc || !sc.dialogue?.[entry.dialogueIndex]) continue;
        const nextDialogue = sc.dialogue.slice();
        nextDialogue[entry.dialogueIndex] = entry.originalLine;
        const nextScenes = ch.scenes.slice();
        nextScenes[entry.sceneIndex] = { ...sc, dialogue: nextDialogue };
        nextChapters[entry.chapterIndex] = { ...ch, scenes: nextScenes };
      }
      return { ...prev, chapters: nextChapters };
    });

    setPendingAdminEditsByScope((prev) => {
      const nextAll = { ...prev };
      delete nextAll[activeAdminEditScopeKey];
      return nextAll;
    });
    setAdminCommitError(null);
    handleStopAudio();
  }, [selectedNovelId, activeAdminEditScopeKey, pendingAdminEditsByScope, setNovel, handleStopAudio]);

  const handleCommitAdminDialogueEdits = useCallback(async () => {
    if (
      !isAdmin ||
      !selectedNovelId ||
      !activeAdminEditScopeKey ||
      activePendingAdminEdits.length === 0 ||
      isCommittingAdminEdits
    ) {
      return;
    }

    setIsCommittingAdminEdits(true);
    setAdminCommitError(null);
    try {
      const res = await fetch(
        `/api/admin/novels/${encodeURIComponent(selectedNovelId)}/dialogue`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: activeBookVersion,
            edits: activePendingAdminEdits.map((item) => ({
              chapterIndex: item.chapterIndex,
              sceneIndex: item.sceneIndex,
              dialogueIndex: item.dialogueIndex,
              characterId: item.updatedLine.characterId ?? null,
              text: item.updatedLine.text,
              emotion: item.updatedLine.emotion ?? null,
              ...(item.updatedLine.modernText !== undefined ||
              item.originalLine.modernText !== undefined
                ? { modernText: item.updatedLine.modernText ?? null }
                : {}),
            })),
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.message || data?.error || `Commit failed (HTTP ${res.status}).`,
        );
      }

      const appliedCount =
        typeof data.appliedCount === "number"
          ? data.appliedCount
          : activePendingAdminEdits.length;

      setPendingAdminEditsByScope((prev) => {
        const nextAll = { ...prev };
        delete nextAll[activeAdminEditScopeKey];
        return nextAll;
      });
      invalidateClientNovelCache(selectedNovelId);
      setAdminCommitSuccessMsg(
        `Committed ${appliedCount} ${appliedCount === 1 ? "edit" : "edits"} to ${activeBookVersion} edition.`,
      );
    } catch (err: any) {
      setAdminCommitError(err?.message || "Failed to commit dialogue changes.");
    } finally {
      setIsCommittingAdminEdits(false);
    }
  }, [
    isAdmin,
    selectedNovelId,
    activeAdminEditScopeKey,
    activePendingAdminEdits,
    isCommittingAdminEdits,
    activeBookVersion,
  ]);

  const renderActiveBookView = () => {
    if (!selectedNovelId || !novel) return null;

    if (isMenuOpen) {
    if (isVideoPlaying && novel?.metadata?.videoIntro) {
      return (
        <div className="fixed inset-0 bg-black z-[9999] flex flex-col items-center justify-center">
          <video
            src={preloadedVideoUrl || resolveDirectMediaUrl(novel.metadata.videoIntro)}
            className="w-full h-full object-contain"
            autoPlay
            controls
            playsInline
            onEnded={() => {
              setIsVideoPlaying(false);
              if (preloadedVideoUrl) URL.revokeObjectURL(preloadedVideoUrl);
              startGame();
            }}
          />
          <Button
            className="absolute bottom-8 right-8 bg-white/20 hover:bg-white/40 backdrop-blur-md text-white rounded-none border border-white/30 uppercase tracking-widest px-6"
            onClick={() => {
              setIsVideoPlaying(false);
              if (preloadedVideoUrl) URL.revokeObjectURL(preloadedVideoUrl);
              startGame();
            }}
          >
            {t("skipIntro")}
          </Button>
        </div>
      );
    }

    return (
      <div
        className={cn(
          "min-h-screen flex items-center justify-center p-4 font-serif relative overflow-hidden transition-colors duration-300",
          isDarkMode ? "bg-[#0f0d0b] text-[#ece6dd]" : "light-paper-bg text-[#1b1109]",
        )}
      >
        {/* Atmospheric Background Cover Blur */}
        {titleCoverUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
            <img
              src={resolveDirectMediaUrl(titleCoverThumbUrl || titleCoverUrl)}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover scale-125 filter blur-3xl opacity-15 dark:opacity-25 transition-opacity duration-500"
              onError={(e) => {
                const full = resolveBackendUrl(titleCoverUrl);
                if (e.currentTarget.src !== full) {
                  e.currentTarget.src = full;
                }
              }}
            />
            <div
              className={cn(
                "absolute inset-0",
                isDarkMode
                  ? "bg-gradient-to-t from-[#0f0d0b] via-[#0f0d0b]/80 to-[#0f0d0b]/90"
                  : "bg-gradient-to-t from-[#d0ba97]/92 via-[#d0ba97]/76 to-[#d0ba97]/84",
              )}
            />
            {!isDarkMode && (
              <div
                aria-hidden="true"
                className="absolute inset-0 light-paper-texture-layer mix-blend-multiply opacity-55"
              />
            )}
          </div>
        )}

        {/* Background Decoration */}
        <div className="absolute inset-0 opacity-5 pointer-events-none">
          <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-[#1a1a1a] blur-[120px]" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-[#1a1a1a] blur-[120px]" />
        </div>

        <Card
          className={cn(
            "max-w-4xl w-full p-6 sm:p-8 md:p-10 border relative z-10 min-h-[440px] transition-colors duration-300",
            isDarkMode
              ? "bg-[#1a1714]/90 backdrop-blur-md border-white/5 shadow-xl text-[#ece6dd]"
              : "light-folio-plaque text-[#1b1109]",
          )}
        >
          <div className="flex items-center justify-between gap-2 mb-4 md:mb-6">
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-8 px-2.5 -ml-2 text-xs uppercase tracking-widest rounded-none flex items-center gap-1.5 transition-all duration-200 cursor-pointer",
                isDarkMode
                  ? "text-[#b8afa2] hover:bg-white/10 hover:text-[#ece6dd] dark:hover:bg-white/10 dark:hover:text-[#ece6dd]"
                  : "text-[#3d2817] hover:bg-[#8c5a2b]/12 hover:text-[#1b1109]",
              )}
              onClick={() => {
                performReturnToLandingPage();
              }}
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>{t("backToLibraryFull")}</span>
            </Button>

            {selectedNovelId && (
              <TitlePageMoveToShelfMenu
                novelId={selectedNovelId}
                isDarkMode={isDarkMode}
                currentlyReadingNovelIds={currentlyReadingNovelIds}
                wantToReadNovelIds={wantToReadNovelIds}
                onToggleCurrentlyReading={toggleCurrentlyReading}
                onToggleWantToRead={toggleWantToRead}
              />
            )}
          </div>
          {!activeTitleMetadata && isNovelLoading ? (
            <div className="flex flex-col items-center justify-center space-y-4 py-16">
              <Loader2 className="w-10 h-10 animate-spin text-gray-400" />
              <p
                className={cn(
                  "text-sm font-serif italic uppercase tracking-widest",
                  isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                )}
              >
                {t("loadingNovelData")}
              </p>
            </div>
          ) : !activeTitleMetadata ? (
            <div className="flex flex-col items-center justify-center space-y-4 py-16 text-center">
              <p
                className={cn(
                  "text-sm font-serif max-w-md",
                  isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                )}
              >
                {novelLoadError || t("unableToLoadBook")}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setNovelReloadNonce((n) => n + 1)}
                  className="rounded-none uppercase tracking-widest text-xs cursor-pointer"
                >
                  {t("retryLoadingBook")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsOfflineLibraryModalOpen(true)}
                  className="rounded-none uppercase tracking-widest text-xs cursor-pointer"
                >
                  {t("offlineLibrary")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col md:flex-row items-center md:items-start gap-8 md:gap-10">
              {/* Left Column: Book Cover Illustration */}
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.6 }}
                className="shrink-0 flex flex-col items-center"
              >
                <div className="relative group">
                  {/* Subtle ambient glow behind book */}
                  <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-amber-500/20 to-orange-600/20 blur-xl opacity-60 group-hover:opacity-80 transition duration-500 pointer-events-none" />

                  {/* Book cover frame */}
                  <div
                    onMouseEnter={handleTitleCoverHoverStart}
                    onMouseLeave={handleTitleCoverHoverEnd}
                    title={wrapTooltipTwoLines(
                      trNovel(
                        getQuickBookOverview(
                          activeTitleMetadata.id,
                          activeTitleMetadata.description,
                        ) || activeTitleMetadata.title,
                      ),
                    )}
                    className="relative w-48 sm:w-56 md:w-64 aspect-[2/3] rounded-lg overflow-hidden shadow-2xl shadow-black/40 ring-1 ring-black/10 dark:ring-white/10 bg-black/10 dark:bg-black/40 flex items-center justify-center"
                  >
                    {titleCoverUrl ? (
                      <>
                        {titleCoverThumbUrl && titleCoverThumbUrl !== titleCoverUrl && (
                          <img
                            src={resolveDirectMediaUrl(titleCoverThumbUrl)}
                            alt=""
                            aria-hidden="true"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className={cn(
                              "absolute inset-0 w-full h-full object-cover transition-transform duration-700 pointer-events-none",
                              !(titleCoverVideoUrl && !titleCoverVideoFailed) && "group-hover:scale-105",
                            )}
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                        <img
                          src={resolveDirectMediaUrl(titleCoverUrl)}
                          alt={trNovel(activeTitleMetadata.title)}
                          fetchPriority="high"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className={cn(
                            "relative w-full h-full object-cover transition-transform duration-700",
                            !(titleCoverVideoUrl && !titleCoverVideoFailed) && "group-hover:scale-105",
                          )}
                          onError={(e) => {
                            const proxyCover = resolveBackendUrl(titleCoverUrl);
                            if (
                              proxyCover &&
                              !e.currentTarget.dataset.proxyTried &&
                              e.currentTarget.src !== proxyCover
                            ) {
                              e.currentTarget.dataset.proxyTried = "1";
                              e.currentTarget.src = proxyCover;
                              return;
                            }
                            const fallback = `https://picsum.photos/seed/${activeTitleMetadata.id}/600/900?sepia`;
                            if (e.currentTarget.src !== fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                        />
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#2c251f] to-[#141210] text-[#f5efe6]">
                        <span className="text-[10px] uppercase tracking-widest opacity-60">{t("visualMode")}</span>
                        <p className="mt-2 text-base font-bold line-clamp-3">{trNovel(activeTitleMetadata.title)}</p>
                        <p className="mt-1 text-xs italic opacity-80">{activeTitleMetadata.author}</p>
                      </div>
                    )}

                    {/* Hover-triggered animated cover layer (mounted lazily on first hover) */}
                    {titleCoverVideoUrl && !titleCoverVideoFailed && hasHoveredTitleCover && (
                      <video
                        ref={titleCoverVideoRef}
                        key={titleCoverVideoUrl}
                        src={titleCoverVideoUrl}
                        poster={titleCoverUrl ? resolveDirectMediaUrl(titleCoverUrl) : undefined}
                        autoPlay
                        loop
                        muted
                        playsInline
                        preload="none"
                        className={cn(
                          "absolute inset-0 w-full h-full object-cover transition-opacity duration-300 pointer-events-none",
                          isHoveringTitleCover ? "opacity-100" : "opacity-0",
                        )}
                        onError={() => setTitleCoverVideoFailed(true)}
                      />
                    )}

                    {/* Animating cover progress overlay (admin only while generating) */}
                    {isAnimatingCover && (
                      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center text-[#f5efe6] z-10">
                        <Loader2 className="w-7 h-7 animate-spin text-amber-300 mb-2.5" />
                        <p className="text-xs font-sans font-semibold tracking-wide uppercase">
                          Animating Cover
                        </p>
                        <p className="mt-1 text-[11px] font-sans opacity-80 leading-snug">
                          Generating video & saving to S3...
                        </p>
                      </div>
                    )}

                    {/* Book Spine 3D Lighting Effect */}
                    <div className="absolute inset-y-0 left-0 w-4 sm:w-5 bg-gradient-to-r from-black/50 via-white/20 to-transparent pointer-events-none" />
                    <div className="absolute inset-y-0 left-1 w-px bg-white/20 pointer-events-none" />

                    {/* Vignette */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />

                    {/* Publication year badge on cover */}
                    {activeTitleMetadata.year && (
                      <div className="absolute top-2.5 left-2.5 pointer-events-none">
                        <span className="px-2 py-0.5 text-[9px] font-sans font-semibold uppercase tracking-wider bg-black/60 backdrop-blur-md text-amber-200 rounded shadow">
                          {activeTitleMetadata.year}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-col items-center gap-2 w-48 sm:w-56 md:w-64">
                  <div className="flex items-center justify-center gap-2">
                    <span
                      className={cn(
                        "text-[10px] uppercase tracking-[0.2em] font-sans opacity-75",
                        isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                      )}
                    >
                      {titleCoverVideoUrl && !titleCoverVideoFailed
                        ? isHoveringTitleCover
                          ? t("animatedCover")
                          : t("hoverToAnimate")
                        : t("coverIllustration")}
                    </span>
                  </div>

                  {isAdmin && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isAnimatingCover || !activeTitleNovelId}
                      onClick={handleAnimateCover}
                      className={cn(
                        "h-8 px-3.5 text-[11px] font-sans font-semibold rounded-md flex items-center gap-1.5 transition-all cursor-pointer",
                        isDarkMode
                          ? "bg-[#211c18] border-amber-400/40 text-amber-200 hover:bg-[#2c251f] hover:border-amber-400/70"
                          : "light-vellum-btn",
                      )}
                      title="Animate this cover illustration using default settings and save to S3"
                    >
                      {isAnimatingCover ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Animating Cover...</span>
                        </>
                      ) : (
                        <>
                          <Film className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {titleCoverVideoUrl ? "Re-animate Cover" : "Animate Cover"}
                          </span>
                        </>
                      )}
                    </Button>
                  )}

                  {isAdmin && animateCoverError && (
                    <p
                      role="alert"
                      className={cn(
                        "text-[11px] font-sans text-center leading-snug",
                        isDarkMode ? "text-red-300" : "text-red-700",
                      )}
                    >
                      {animateCoverError}
                    </p>
                  )}
                </div>
              </motion.div>

              {/* Right Column: Book Details & Actions */}
              <div className="flex-1 flex flex-col items-center md:items-start text-center md:text-left min-w-0">
                <motion.div
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 0.1 }}
                  className="w-full"
                >
                  <h1
                    className={cn(
                      "text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-1 leading-tight",
                      isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                    )}
                  >
                    {trNovel(activeTitleMetadata.title)}
                  </h1>
                  <p
                    className={cn(
                      "text-base sm:text-lg italic",
                      activeTitleGenres.length > 0 ? "mb-2.5" : "mb-2",
                      isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
                    )}
                  >
                    {t("byAuthor", { author: activeTitleMetadata.author })}
                    {activeTitleMetadata.translatedBy && (
                      <span
                        className={cn(
                          "not-italic text-xs sm:text-sm font-sans ml-2",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6e6254]",
                        )}
                      >
                        · {t("translatedBy", { translator: activeTitleMetadata.translatedBy })}
                      </span>
                    )}
                  </p>

                  {activeTitleGenres.length > 0 && (
                    <div
                      aria-label={activeTitleGenres.length > 1 ? t("genresLabel") : t("genreLabel")}
                      className={cn(
                        "mb-3.5 pb-3 border-b flex flex-wrap items-baseline justify-center md:justify-start gap-x-2 gap-y-1 max-w-xl",
                        isDarkMode ? "border-white/10" : "border-[#8c5a2b]/20",
                      )}
                    >
                      <span
                        className={cn(
                          "text-[11px] font-sans font-semibold tracking-wide shrink-0",
                          isDarkMode ? "text-[#9c9081]" : "text-[#6b4d32]",
                        )}
                      >
                        {activeTitleGenres.length > 1 ? t("genresLabel") : t("genreLabel")}
                      </span>
                      {activeTitleGenres.map((genre, idx) => (
                        <span
                          key={genre}
                          className="inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <span
                            className={cn(
                              "text-xs sm:text-[13px] font-sans font-medium leading-snug",
                              isDarkMode ? "text-amber-200/95" : "text-[#4a2e16]",
                            )}
                          >
                            {trNovel(genre)}
                          </span>
                          {idx < activeTitleGenres.length - 1 && (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "select-none text-xs",
                                isDarkMode ? "text-amber-300/45" : "text-[#8c5a2b]/55",
                              )}
                            >
                              ·
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {activeTitleMetadata.description && (
                    <p
                      className={cn(
                        "text-xs sm:text-sm font-sans leading-relaxed mb-3.5 max-w-xl",
                        isDarkMode ? "text-[#cfc7bc]/90" : "text-[#332112]",
                      )}
                    >
                      {trNovel(activeTitleMetadata.description)}
                    </p>
                  )}

                  {(activeTitleMetadata.homepage ||
                    activeTitleMetadata.goodreadsRating !== undefined ||
                    Boolean(activeTitleMetadata.title)) && (
                    <div className="mb-4 flex flex-wrap items-center justify-center md:justify-start gap-x-4 gap-y-1.5">
                      {(() => {
                        const sourceReferenceHref = resolveSourceReferenceUrl(
                          activeTitleMetadata.homepage,
                        );
                        if (!sourceReferenceHref) return null;
                        return (
                          <a
                            href={sourceReferenceHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-sans font-medium hover:underline transition-colors whitespace-nowrap",
                              isDarkMode
                                ? "text-amber-300/90 hover:text-amber-200"
                                : "text-amber-700 hover:text-amber-900",
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span>{t("readOriginalSource")}</span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                          </a>
                        );
                      })()}
                      {activeTitleMetadata.hasOriginalLanguageText &&
                        activeTitleMetadata.originalLanguage &&
                        (() => {
                          const rawOrigUrl = activeTitleMetadata.originalLanguageSourceUrl?.trim() || "";
                          const safeOrigUrl = /^https?:\/\//i.test(rawOrigUrl) ? rawOrigUrl : null;
                          const label = `${trNovel(activeTitleMetadata.originalLanguage)}${
                            activeTitleMetadata.originalLanguageSourceLabel
                              ? ` · ${activeTitleMetadata.originalLanguageSourceLabel}`
                              : ""
                          }${
                            activeTitleMetadata.hasOriginalLanguageVoices
                              ? ` · ${t("nativeVoices")}`
                              : ""
                          }`;
                          return safeOrigUrl ? (
                            <a
                              href={safeOrigUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cn(
                                "inline-flex items-center gap-1.5 text-xs font-sans font-medium hover:underline transition-colors whitespace-nowrap",
                                isDarkMode
                                  ? "text-emerald-300/90 hover:text-emerald-200"
                                  : "text-emerald-800 hover:text-emerald-950",
                              )}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Languages className="w-3.5 h-3.5 opacity-80 shrink-0" />
                              <span>{label}</span>
                              <ExternalLink className="w-3 h-3 opacity-80" />
                            </a>
                          ) : (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 text-xs font-sans font-medium whitespace-nowrap",
                                isDarkMode ? "text-emerald-300/90" : "text-emerald-800",
                              )}
                            >
                              <Languages className="w-3.5 h-3.5 opacity-80 shrink-0" />
                              <span>{label}</span>
                            </span>
                          );
                        })()}
                      {activeTitleMetadata.goodreadsRating !== undefined && (
                        <a
                          href={
                            activeTitleMetadata.goodreadsUrl ||
                            `https://www.goodreads.com/search?q=${encodeURIComponent(
                              `${activeTitleMetadata.title} ${activeTitleMetadata.author}`,
                            )}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(
                            "inline-flex items-center gap-1.5 text-xs font-sans font-medium hover:underline transition-colors tabular-nums whitespace-nowrap",
                            isDarkMode
                              ? "text-amber-300/90 hover:text-amber-200"
                              : "text-amber-700 hover:text-amber-900",
                          )}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                          <span>
                            Goodreads: {activeTitleMetadata.goodreadsRating.toFixed(2)} / 5
                          </span>
                          <ExternalLink className="w-3 h-3 opacity-80" />
                        </a>
                      )}
                      {activeTitleMetadata.title && (
                        <>
                          <a
                            href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                              activeTitleMetadata.title,
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`${t("searchOnYouTube")}: "${trNovel(activeTitleMetadata.title)}"`}
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-sans font-medium hover:underline transition-colors whitespace-nowrap",
                              isDarkMode
                                ? "text-amber-300/90 hover:text-amber-200"
                                : "text-amber-700 hover:text-amber-900",
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                              className="w-3.5 h-3.5 shrink-0 text-red-500"
                              fill="currentColor"
                            >
                              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                            </svg>
                            <span>{t("searchOnYouTube")}</span>
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                          <a
                            href={getBookWikipediaUrl(activeTitleMetadata)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t("openWikipediaEntryFor", {
                              title: trNovel(activeTitleMetadata.title),
                            })}
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-sans font-medium hover:underline transition-colors whitespace-nowrap",
                              isDarkMode
                                ? "text-amber-300/90 hover:text-amber-200"
                                : "text-amber-700 hover:text-amber-900",
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span
                              aria-hidden="true"
                              className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] text-[10px] leading-none font-serif font-bold shrink-0 border border-current/40"
                            >
                              W
                            </span>
                            <span>Wikipedia</span>
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                        </>
                      )}
                    </div>
                  )}

                  {(!activeTitleMetadata.allowedVersions ||
                    activeTitleMetadata.allowedVersions.length > 1) && (
                    <div
                      className={cn(
                        "flex w-fit mx-auto md:mx-0 p-1 rounded-md mb-3 border",
                        isDarkMode
                          ? "bg-white/10 border-transparent"
                          : "light-vellum-inset",
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(!activeTitleMetadata.allowedVersions ||
                        activeTitleMetadata.allowedVersions.includes(
                          "unabridged",
                        )) && (
                        <button
                          onClick={() => {
                            if (activeBookVersion === "unabridged") return;
                            setBookVersions((prev) => ({
                              ...prev,
                              [selectedNovelId]: "unabridged",
                            }));
                          }}
                          className={cn(
                            "px-4 py-1.5 text-[10px] uppercase tracking-[0.2em] rounded transition-all font-bold cursor-pointer",
                            activeBookVersion === "unabridged"
                              ? isDarkMode
                                ? "bg-[#2c251f] shadow-md text-[#f5efe6]"
                                : "bg-[#f8efe0] shadow-xs text-[#1b1109]"
                              : isDarkMode
                                ? "text-[#9c9284] hover:text-[#ece6dd]"
                                : "text-[#4a331f] hover:text-[#1b1109]",
                          )}
                        >
                          {t("unabridged")}
                        </button>
                      )}
                      {(!activeTitleMetadata.allowedVersions ||
                        activeTitleMetadata.allowedVersions.includes("abridged")) && (
                        <button
                          onClick={() => {
                            if (activeBookVersion === "abridged") return;
                            setBookVersions((prev) => ({
                              ...prev,
                              [selectedNovelId]: "abridged",
                            }));
                          }}
                          className={cn(
                            "px-4 py-1.5 text-[10px] uppercase tracking-[0.2em] rounded transition-all font-bold cursor-pointer",
                            activeBookVersion === "abridged"
                              ? isDarkMode
                                ? "bg-[#2c251f] shadow-md text-[#f5efe6]"
                                : "bg-[#f8efe0] shadow-xs text-[#1b1109]"
                              : isDarkMode
                                ? "text-[#9c9284] hover:text-[#ece6dd]"
                                : "text-[#4a331f] hover:text-[#1b1109]",
                          )}
                        >
                          {t("abridged")}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col items-center md:items-start gap-2.5 mb-4">
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-4 gap-y-2 text-[10px] uppercase tracking-widest font-bold">
                      {/* Total Pages */}
                      <div
                        className={cn(
                          "flex items-center gap-1.5",
                          isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                        )}
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[#8c5319] dark:text-amber-500 shrink-0" />
                        <span>{t("totalPagesLabel")}</span>
                        <span
                          className={cn(
                            "font-bold tabular-nums",
                            isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                          )}
                        >
                          {novelTotalPages.toLocaleString()}{" "}
                          {novelTotalPages === 1 ? t("page") : t("pages")}
                        </span>
                      </div>

                      {/* Original Published Book Page Count (adapted books) */}
                      {typeof activeTitleMetadata.originalPageLength === "number" &&
                        activeTitleMetadata.originalPageLength > 0 && (
                          <div
                            className={cn(
                              "flex items-center gap-1.5 tabular-nums",
                              isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                            )}
                            title={t("originalBookLabel")}
                          >
                            <span>{t("originalBookLabel")}</span>
                            <span
                              className={cn(
                                "font-bold",
                                isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                              )}
                            >
                              {activeTitleMetadata.originalPageLength.toLocaleString()}{" "}
                              {activeTitleMetadata.originalPageLength === 1 ? t("page") : t("pages")}
                            </span>
                          </div>
                        )}

                      {/* Est. Reading Time */}
                      <div
                        className={cn(
                          "flex items-center gap-1.5",
                          isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
                        )}
                      >
                        <Clock className="w-3.5 h-3.5 text-[#8c5319] dark:text-amber-500 shrink-0" />
                        <span>{t("estReadingTimeLabel")}</span>
                        <span
                          className={isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]"}
                        >
                          {trNovel(
                            activeBookVersion === "abridged"
                              ? activeTitleMetadata.abridgedEstimate
                              : activeTitleMetadata.unabridgedEstimate,
                          )}
                        </span>
                      </div>
                    </div>

                    {completionPercent !== undefined && (
                      <div className="w-full max-w-sm">
                        <ReadingMilestoneProgressBar
                          chapters={isActiveNovelLoaded ? chapters : []}
                          currentChapterIndex={currentChapterIndex}
                          currentSceneIndex={currentSceneIndex}
                          currentDialogueIndex={currentDialogueIndex}
                          overridePercent={completionPercent}
                          preferPercentChapter={true}
                          hideChapterNumbering={Boolean(
                            activeTitleMetadata.hideChapterNumbering,
                          )}
                          metaLabel={
                            novelTotalPages > 0
                              ? `${readPages.toLocaleString()}/${novelTotalPages.toLocaleString()} ${novelTotalPages === 1 ? t("page") : t("pages")}`
                              : undefined
                          }
                          isDarkMode={isDarkMode}
                          variant="compact"
                          onJumpToChapter={(chapterIdx) => {
                            if (!isActiveNovelLoaded) return;
                            handleQuickJumpTo(chapterIdx, 0);
                          }}
                          onOpenProgress={() => {
                            if (!isActiveNovelLoaded) return;
                            setIsProgressOpen(true);
                          }}
                        />
                      </div>
                    )}
                  </div>
                </motion.div>

                <div
                  className={cn(
                    "w-full h-px my-2",
                    isDarkMode ? "bg-[#3d342b]" : "bg-[#b09267]",
                  )}
                />

                <div className="flex flex-col gap-2.5 w-full max-w-md pt-1">
                  {/* Reader View Mode Switcher */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "text-[10px] uppercase tracking-[0.18em] font-sans font-semibold",
                        isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
                      )}
                    >
                      {t("readerView")}
                    </span>
                    <div
                      className={cn(
                        "inline-flex p-0.5 border font-sans rounded-sm",
                        isDarkMode
                          ? "bg-[#141210] border-[#3a3128]"
                          : "light-vellum-inset",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          unlockAudio();
                          setReaderViewMode("stacked");
                        }}
                        className={cn(
                          "px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all rounded-[2px]",
                          readerViewMode === "stacked"
                            ? isDarkMode
                              ? "bg-[#2c251f] text-[#f5efe6]"
                              : "bg-[#f8efe0] text-[#1b1109] shadow-xs"
                            : isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd]"
                              : "text-[#4a331f] hover:text-[#1b1109]",
                        )}
                      >
                        <List className="w-3 h-3" />
                        <span>{t("stackedView")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReaderViewMode("visual")}
                        className={cn(
                          "px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all rounded-[2px]",
                          readerViewMode === "visual"
                            ? isDarkMode
                              ? "bg-[#2c251f] text-[#f5efe6]"
                              : "bg-[#f8efe0] text-[#1b1109] shadow-xs"
                            : isDarkMode
                              ? "text-[#9c9284] hover:text-[#ece6dd]"
                              : "text-[#4a331f] hover:text-[#1b1109]",
                        )}
                      >
                        <ImageIcon className="w-3 h-3" />
                        <span>{t("visualMode")}</span>
                      </button>
                    </div>
                  </div>

                  {/* One-Time Session Goal Countdown */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "text-[10px] uppercase tracking-[0.18em] font-sans font-semibold",
                        isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
                      )}
                    >
                      {t("sessionGoal")}
                    </span>
                    <SessionGoalTimerButton
                      isDarkMode={isDarkMode}
                      variant="menu"
                    />
                  </div>

                  {novelLoadError && !isActiveNovelLoaded && (
                    <div
                      role="alert"
                      className={cn(
                        "flex items-center justify-between gap-3 px-3 py-2 border text-xs font-sans text-left",
                        isDarkMode
                          ? "bg-red-950/30 border-red-900/50 text-red-200"
                          : "bg-red-50 border-red-200 text-red-800",
                      )}
                    >
                      <span>{novelLoadError}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setIsOfflineLibraryModalOpen(true)}
                          className="h-7 px-2.5 text-[11px] rounded-none shrink-0 cursor-pointer"
                        >
                          {t("offlineLibrary")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setNovelReloadNonce((n) => n + 1)}
                          className="h-7 px-2.5 text-[11px] rounded-none shrink-0 cursor-pointer"
                        >
                          {t("retry")}
                        </Button>
                      </div>
                    </div>
                  )}

                  <Button
                    onClick={() => {
                      if (novelLoadError && !isActiveNovelLoaded) {
                        setNovelReloadNonce((n) => n + 1);
                        return;
                      }
                      handleStartReading(false);
                    }}
                    disabled={isVideoPreloading || (!isActiveNovelLoaded && !novelLoadError)}
                    className={cn(
                      "w-full h-11 text-base rounded-none transition-all duration-300 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 border cursor-pointer",
                      isDarkMode
                        ? "bg-[#d4c5b0] hover:bg-[#e5d8c5] border-transparent text-[#141210] shadow-sm"
                        : "light-walnut-btn",
                    )}
                  >
                    {isVideoPreloading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {`${t("loading")} (${videoPreloadPercent}%)…`}
                      </>
                    ) : !isActiveNovelLoaded && novelLoadError ? (
                      t("retryLoadingBook")
                    ) : !isActiveNovelLoaded ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t("preparingBook")}</span>
                      </>
                    ) : readerViewMode === "stacked" ? (
                      <>
                        <List className="w-4 h-4" />
                        <span>{t("beginReadingStacked")}</span>
                      </>
                    ) : (
                      t("beginReading")
                    )}
                  </Button>
                  <MenuQuickJumpBar
                    chapters={isActiveNovelLoaded ? chapters : []}
                    currentChapterIndex={currentChapterIndex}
                    isDarkMode={isDarkMode}
                    disabled={isVideoPreloading || !isActiveNovelLoaded}
                    onJumpTo={handleQuickJumpTo}
                    onOpenModal={(initialQ) => {
                      setQuickJumpInitialQuery(initialQ);
                      setIsQuickJumpOpen(true);
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <Button
                      variant="outline"
                      disabled={!isActiveNovelLoaded}
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => {
                        setIsChapterMenuOpen(true);
                      }}
                    >
                      <span className="truncate">{t("chapters")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => {
                        setActiveBookmarkTab("highlights");
                        setIsBookmarksOpen(true);
                      }}
                    >
                      <span className="truncate">{t("highlightsAndBookmarks")}</span>
                      <span className="shrink-0 tabular-nums">
                        ({currentNovelHighlightsAndBookmarksCount})
                      </span>
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!isActiveNovelLoaded}
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => setIsProgressOpen(true)}
                    >
                      <span className="truncate">{t("progress")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => handleStartReading(true)}
                      disabled={isVideoPreloading || !isActiveNovelLoaded}
                    >
                      <span className="truncate">{t("startFromBeginning")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!isActiveNovelLoaded}
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => {
                        setDramatisPersonaeInitialCharId(null);
                        setIsDramatisPersonaeOpen(true);
                      }}
                    >
                      <Users className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
                      <span className="truncate">{t("dramatisPersonae")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!isActiveNovelLoaded}
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => {
                        setRelationshipMapInitialCharId(null);
                        setIsRelationshipMapOpen(true);
                      }}
                    >
                      <Network className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-500" />
                      <span className="truncate">{t("relationshipMap")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => {
                        setReadingHistoryInitialScope("current");
                        setIsReadingHistoryOpen(true);
                      }}
                    >
                      <Clock className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
                      <span className="truncate">{t("readingHistory")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => setIsSessionLogOpen(true)}
                    >
                      <History className="w-4 h-4 shrink-0 text-[#8b7355] dark:text-[#c4a77d]" />
                      <span className="truncate">{t("sessionLog")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => setIsVocabularyOpen(true)}
                    >
                      <BookA className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
                      <span className="truncate">{t("vocabulary")}</span>
                      {vocabSummary && vocabSummary.total > 0 && (
                        <span
                          className={cn(
                            "text-[11px] font-sans tabular-nums shrink-0",
                            isDarkMode ? "text-[#b8afa2]" : "text-[#665c50]",
                          )}
                        >
                          · {vocabSummary.total}
                        </span>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full min-w-0 h-10 px-2 sm:px-3 text-xs sm:text-sm rounded-none transition-all duration-300 flex items-center justify-center gap-1.5",
                        isDarkMode
                          ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          : "light-vellum-btn",
                      )}
                      onClick={() => setIsSettingsOpen(true)}
                    >
                      <span className="truncate">{t("settings")}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {activeTitleMetadata && (
            <Suspense fallback={null}>
              <RelatedBooksSection
                key={selectedNovelId || activeTitleMetadata.id}
                currentMetadata={activeTitleMetadata}
                allNovels={visibleLibraryMetadata}
                isDarkMode={isDarkMode}
                onOpenImportQueue={() => setIsImportQueueOpen(true)}
                onSelectNovel={(id) => {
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
              />
              <AuthorBibliographySection
                key={`bib-${selectedNovelId || activeTitleMetadata.id}`}
                currentMetadata={activeTitleMetadata}
                allNovels={visibleLibraryMetadata}
                isDarkMode={isDarkMode}
                onOpenImportQueue={() => setIsImportQueueOpen(true)}
                onSelectNovel={(id) => {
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
              />
            </Suspense>
          )}
        </Card>
      </div>
    );
  }

  if (readerViewMode === "stacked" && currentChapter && currentScene) {
    return (
      <StackedReaderHost
        readerRootRef={readerRootRef}
        activeBookVersion={activeBookVersion}
        chapters={chapters}
        currentChapter={currentChapter}
        currentScene={currentScene}
        currentAbsoluteDialogueIndex={currentAbsoluteDialogueIndex}
        totalBookDialogues={totalBookDialogues}
        characters={characters}
        isShakespeareWork={isShakespeareWork}
        cachedBackgroundUrl={cachedBackgroundUrl}
        mainImageRefreshKey={mainImageRefreshKey}
        setMainImageRefreshKey={setMainImageRefreshKey}
        assetVersion={assetVersion}
        isCurrentCharSpriteBusy={isCurrentCharSpriteBusy}
        isReadingPausedRef={isReadingPausedRef}
        isAutoAdvanceRef={isAutoAdvanceRef}
        isManualPausedRef={isManualPausedRef}
        nextDialogueRef={nextDialogueRef}
        scrollAudioPrefetchTimerRef={scrollAudioPrefetchTimerRef}
        markReaderViewReady={markReaderViewReady}
        handleStopAudio={handleStopAudio}
        handleQuickJumpTo={handleQuickJumpTo}
        handlePlayAudio={handlePlayAudio}
        nextDialogue={nextDialogue}
        prevDialogue={prevDialogue}
        handleSetAutoAdvance={handleSetAutoAdvance}
        handleSetManualPaused={handleSetManualPaused}
        toggleAudioPlayback={toggleAudioPlayback}
        handleSetReadingSpeed={handleSetReadingSpeed}
        cycleReadingSpeed={cycleReadingSpeed}
        resolveBackground={resolveBackground}
        resolveCharacterSprite={resolveCharacterSprite}
        handleSaveBookmark={handleSaveBookmark}
        handleSaveHighlight={handleSaveHighlight}
        handleOpenAnnotateHighlight={handleOpenAnnotateHighlight}
        recentlyAppliedHighlight={recentlyAppliedHighlight}
        stackedActiveSelection={stackedActiveSelection}
        selectedText={selectedText}
        clearAllTextSelection={clearAllTextSelection}
        handleDialogueWordDoubleClick={handleDialogueWordDoubleClick}
        readerVocabLookup={readerVocabLookup}
        readerVocabEntries={readerVocabEntries}
        scheduleHoveredVocabTooltip={scheduleHoveredVocabTooltip}
        clearHoveredVocabTooltip={clearHoveredVocabTooltip}
        handleAskCompanion={handleAskCompanion}
        getUpcomingDialogueCoordinates={getUpcomingDialogueCoordinates}
        preloadAudioAssetForBlock={preloadAudioAssetForBlock}
        handleOpenQuoteShare={handleOpenQuoteShare}
        hasSideLoadedNotes={hasSideLoadedNotes}
        sideLoadedHighlights={sideLoadedHighlights}
        sideLoadedBookmarks={sideLoadedBookmarks}
        sideLoadedChats={sideLoadedChats}
        activePendingCompanion={activePendingCompanion}
        copiedHighlightId={copiedHighlightId}
        setPendingCompanionQuery={setPendingCompanionQuery}
        handleDeleteHighlight={handleDeleteHighlight}
        handleCopyHighlight={handleCopyHighlight}
        handleShareHighlightQuote={handleShareHighlightQuote}
        handleAddHighlightToVocab={handleAddHighlightToVocab}
        onAdminEditDialogue={isAdmin ? handleOpenAdminEditDialogue : undefined}
      />
    );
  }

  return (
    <VisualStageReaderHost
      readerRootRef={readerRootRef}
      prefersReducedMotion={prefersReducedMotion}
      displayedStageBg={displayedStageBg}
      stageBgAspectRatio={stageBgAspectRatio}
      setStageBgAspectRatio={setStageBgAspectRatio}
      allS3Assets={allS3Assets}
      chapters={chapters}
      currentChapter={currentChapter}
      currentScene={currentScene}
      currentDialogue={currentDialogue}
      currentCharacter={currentCharacter}
      currentCharacterMood={currentCharacterMood}
      hasMoodShifted={hasMoodShifted}
      shouldShowSprite={shouldShowSprite}
      isGenerating={isGenerating}
      assetVersion={assetVersion}
      isShakespeareWork={isShakespeareWork}
      isReadingPaused={isReadingPaused}
      isReadingPausedRef={isReadingPausedRef}
      isVisualReadAlongActive={isVisualReadAlongActive}
      isVisualSilentPlaying={isVisualSilentPlaying}
      visualProgressSource={visualProgressSource}
      dialoguePageKey={dialoguePageKey}
      pageDirection={pageDirection}
      isTouchInputMode={isTouchInputMode}
      currentDialogueHighlights={currentDialogueHighlights}
      touchSelectionRange={touchSelectionRange}
      touchSelectionRangeRef={touchSelectionRangeRef}
      recentlyAppliedHighlight={recentlyAppliedHighlight}
      readerVocabLookup={readerVocabLookup}
      readerVocabEntries={readerVocabEntries}
      visualNavDismissedAtRef={visualNavDismissedAtRef}
      setDialogueScrollEl={setDialogueScrollEl}
      setDialogueTextEl={setDialogueTextEl}
      handlePointerDown={handlePointerDown}
      handlePointerUp={handlePointerUp}
      toggleCharLore={toggleCharLore}
      resolveCharacterSprite={resolveCharacterSprite}
      handleStopAudio={handleStopAudio}
      handlePlayAudio={handlePlayAudio}
      togglePauseAudio={togglePauseAudio}
      toggleAudioPlayback={toggleAudioPlayback}
      handleSetReadingSpeed={handleSetReadingSpeed}
      handleSetAutoAdvance={handleSetAutoAdvance}
      handleQuickJumpTo={handleQuickJumpTo}
      handleSaveBookmark={handleSaveBookmark}
      prevDialogue={prevDialogue}
      nextDialogue={nextDialogue}
      clearHoveredVocabTooltip={clearHoveredVocabTooltip}
      scheduleHoveredVocabTooltip={scheduleHoveredVocabTooltip}
      syncTouchSelectionUI={syncTouchSelectionUI}
      handleDialogueWordDoubleClick={handleDialogueWordDoubleClick}
      handleOpenQuoteShare={handleOpenQuoteShare}
      hasSideLoadedNotes={hasSideLoadedNotes}
      sideLoadedHighlights={sideLoadedHighlights}
      sideLoadedBookmarks={sideLoadedBookmarks}
      sideLoadedChats={sideLoadedChats}
      activePendingCompanion={activePendingCompanion}
      copiedHighlightId={copiedHighlightId}
      setPendingCompanionQuery={setPendingCompanionQuery}
      handleAskCompanion={handleAskCompanion}
      handleDeleteHighlight={handleDeleteHighlight}
      handleCopyHighlight={handleCopyHighlight}
      handleShareHighlightQuote={handleShareHighlightQuote}
      handleAddHighlightToVocab={handleAddHighlightToVocab}
      onAdminEditDialogue={isAdmin ? handleOpenAdminEditDialogue : undefined}
    />
  );
  };

  const appDomainValue = useMemo<AppDomainContextValue>(
    () => ({
      user,
      isAdmin,
      isGlobalSettingsLoaded,
      registeredUsers,
      newDetectedUsers,
      allMetadata,
      visibleLibraryMetadata,
      archivedNovelIds,
      isCatalogLoading,
      availableNovelsFilters,
      handleChangeAvailableNovelsFilters,
      handleBookArchiveChanged,
      handleRefreshLibrary,
      handleCoverUpdated,
      handleMetadataUpdated,
      coverRefreshVersion,
      bookmarks,
      setBookmarks,
      highlights,
      setHighlights,
      bookChats,
      setBookChats,
      ambientSnapshot,
      cycleSoundscape,
      toggleFullscreen,
      returnToLandingPage,
      handleLogin,
      handleManageAccount,
      handleLogout,
      handleRefreshProgress,
      handleSyncAllCloudData,
      refreshRegisteredUsers,
      handleDismissNewUserAlert,
      handleViewNewUserHistory,
      getCurrentNovelSessionSeconds,
      finalizeActiveReadingSession,
      markReadingPageAdvanced,
      ensureActiveReadingSession,
    }),
    [
      user,
      isAdmin,
      isGlobalSettingsLoaded,
      registeredUsers,
      newDetectedUsers,
      allMetadata,
      visibleLibraryMetadata,
      archivedNovelIds,
      isCatalogLoading,
      availableNovelsFilters,
      handleChangeAvailableNovelsFilters,
      handleBookArchiveChanged,
      handleRefreshLibrary,
      handleCoverUpdated,
      handleMetadataUpdated,
      coverRefreshVersion,
      bookmarks,
      highlights,
      bookChats,
      ambientSnapshot,
      cycleSoundscape,
      toggleFullscreen,
      returnToLandingPage,
      handleLogin,
      handleManageAccount,
      handleLogout,
      handleRefreshProgress,
      handleSyncAllCloudData,
      refreshRegisteredUsers,
      handleDismissNewUserAlert,
      handleViewNewUserHistory,
      getCurrentNovelSessionSeconds,
      finalizeActiveReadingSession,
      markReadingPageAdvanced,
      ensureActiveReadingSession,
    ],
  );

  return (
    <AppDomainProvider value={appDomainValue}>
      {(isLandingVisible || shouldKeepLandingMounted) && (
        <div
          hidden={!isLandingVisible}
          aria-hidden={!isLandingVisible}
          className={isLandingVisible ? undefined : "hidden"}
        >
          <NovelLanding
            isActive={isLandingVisible}
            isCatalogLoading={isCatalogLoading && visibleLibraryMetadata.length === 0}
            novels={visibleLibraryMetadata}
            allCatalogNovels={allMetadata}
            archivedNovelIds={archivedNovelIds}
            onBookArchiveChanged={handleBookArchiveChanged}
            onSelect={(id) => {
              landingScrollYRef.current = window.scrollY;
              pendingJumpRef.current = null;
              pendingAutoStartRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              setLandingModalNovel(null);
              setLandingModalSprites({});
              setNovel(null);
              setSelectedNovelId(id);
              setIsMenuOpen(true);
            }}
            pinnedNovelIds={pinnedNovelIds}
            onTogglePin={togglePin}
            currentlyReadingNovelIds={currentlyReadingNovelIds}
            onToggleCurrentlyReading={toggleCurrentlyReading}
            onRemoveCurrentlyReading={removeFromCurrentlyReading}
            onClearCurrentlyReading={clearCurrentlyReading}
            onReorderCurrentlyReading={reorderCurrentlyReading}
            wantToReadNovelIds={wantToReadNovelIds}
            onToggleWantToRead={toggleWantToRead}
            onRemoveWantToRead={removeFromWantToRead}
            onClearWantToRead={clearWantToRead}
            onReorderWantToRead={reorderWantToRead}
            availableNovelsFilters={availableNovelsFilters}
            onChangeAvailableNovelsFilters={handleChangeAvailableNovelsFilters}
            user={user}
            isAuthResolved={isAuthResolved}
            onLogin={(anchorEl) => handleLogin(anchorEl ?? null)}
            onLogout={handleLogout}
            onManageAccount={(anchorEl) => handleManageAccount("account", anchorEl ?? null)}
            onOpenAdmin={() => setIsAdminOpen(true)}
            onOpenAdminForNovel={(id, tab) => {
              setAdminNovelId(id);
              if (tab) {
                setAdminActiveTab(tab);
              }
              setIsAdminOpen(true);
            }}
            onOpenCostDashboard={() => {
              setAdminActiveTab("costs");
              setIsAdminOpen(true);
            }}
            onOpenOfflineLibrary={() => setIsOfflineLibraryModalOpen(true)}
            onBookImported={async () => {
              await handleRefreshLibrary({ forceRefresh: true });
            }}
            onRefreshLibrary={async () => {
              await handleRefreshLibrary({ forceRefresh: true });
            }}
            coverRefreshVersion={coverRefreshVersion}
            onBookDeleted={async (deletedId) => {
              if (selectedNovelId === deletedId) {
                setSelectedNovelId(null);
                setNovel(null);
              }
              if (adminNovelId === deletedId) {
                const fallbackNovel = allMetadata.find(
                  (m) => m.id !== deletedId,
                );
                setAdminNovelId(fallbackNovel?.id || DEFAULT_ADMIN_NOVEL_ID);
              }
              await handleRefreshLibrary({ forceRefresh: true });
            }}
            onBeginReading={(id, version, viewMode) => {
              landingScrollYRef.current = window.scrollY;
              handleStopAudio();
              unlockAudio();
              soundscapeEngine.resume();
              if (viewMode) {
                setReaderViewMode(viewMode);
              }
              setIsScenePaused(false);
              setIsManualPaused(false);
              setHistory([]);
              setLandingModalNovel(null);
              setLandingModalSprites({});
              pendingJumpRef.current = null;
              skipProgressRestoreNovelRef.current = null;
              pendingAutoStartRef.current = { novelId: id, version };
              setBookVersions((prev) => ({
                ...prev,
                [id]: version,
              }));
              setNovel(null);
              setSelectedNovelId(id);
            }}
            onOpenProgress={(id) => {
              void loadNovelForLandingModal(id, false).then((loaded) => {
                if (loaded) setIsProgressOpen(true);
              });
            }}
            onOpenDramatisPersonae={(id) => {
              void loadNovelForLandingModal(id, true).then((loaded) => {
                if (loaded) {
                  setDramatisPersonaeInitialCharId(null);
                  setIsDramatisPersonaeOpen(true);
                }
              });
            }}
            onOpenRelationshipMap={(id) => {
              void loadNovelForLandingModal(id, true).then((loaded) => {
                if (loaded) {
                  setRelationshipMapInitialCharId(null);
                  setIsRelationshipMapOpen(true);
                }
              });
            }}
            isDarkMode={isDarkMode}
            readerViewMode={readerViewMode}
            onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
            onOpenBookmarks={(anchorEl) => {
              const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
              if (resolvedAnchor && isBookmarksOpen && bookmarksAnchorEl === resolvedAnchor) {
                setIsBookmarksOpen(false);
                setBookmarksAnchorEl(null);
                setInitialEditingBookmarkItem(null);
                setBookmarksInitialNovelId(null);
                return;
              }
              setBookmarksAnchorEl(resolvedAnchor);
              setInitialEditingBookmarkItem(null);
              setBookmarksInitialNovelId(null);
              setActiveBookmarkTab("highlights");
              setIsBookmarksOpen(true);
            }}
            onOpenBookmarksForNovel={(novelId, tab) => {
              setBookmarksAnchorEl(null);
              setInitialEditingBookmarkItem(null);
              setBookmarksInitialNovelId(novelId);
              setActiveBookmarkTab(tab);
              setIsBookmarksOpen(true);
            }}
            onOpenSessionLog={() => setIsSessionLogOpen(true)}
            onOpenReadingHistory={(anchorEl) => {
              const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
              if (resolvedAnchor && isReadingHistoryOpen && readingHistoryAnchorEl === resolvedAnchor) {
                setIsReadingHistoryOpen(false);
                setReadingHistoryAnchorEl(null);
                setReadingHistoryInitialScope("all");
                setReadingHistoryTargetUid(null);
                return;
              }
              setReadingHistoryAnchorEl(resolvedAnchor);
              setReadingHistoryInitialScope("all");
              setIsReadingHistoryOpen(true);
            }}
            onOpenLibrarySearch={(initialQuery) => {
              setLibrarySearchInitialQuery(initialQuery || "");
              setIsLibrarySearchOpen(true);
            }}
            onJumpToPassage={(target) => {
              if (!selectedNovelId) {
                landingScrollYRef.current = window.scrollY;
              }
              void jumpToSavedLocation(target);
            }}
            onSelectSession={(session) => {
              void handleOpenReadingSessionInReader(session);
            }}
            onSelectCharacterFromSearch={handleSelectCharacterFromSearch}
            onSelectHighlightFromSearch={handleSelectHighlightFromSearch}
            onSelectBookmarkFromSearch={handleSelectBookmarkFromSearch}
            onSelectChatFromSearch={handleSelectChatFromSearch}
            onShareQuoteImage={handleOpenQuoteShare}
            highlights={highlights}
            bookmarks={bookmarks}
            isBookmarksOpen={isBookmarksOpen && Boolean(bookmarksAnchorEl)}
            isReadingHistoryOpen={isReadingHistoryOpen && Boolean(readingHistoryAnchorEl)}
            isAuthModalOpen={isAuthModalOpen && Boolean(authModalAnchorEl)}
            bookmarksCount={bookmarks.length}
            highlightsCount={highlights.length}
            novelBookmarkCounts={novelBookmarkCounts}
            novelHighlightCounts={novelHighlightCounts}
          />
        </div>
      )}
      {!isLandingVisible && renderActiveBookView()}
      <AppModalsHost
        activeBookVersion={activeBookVersion}
        chapters={chapters}
        currentChapter={currentChapter}
        currentScene={currentScene}
        currentDialogue={currentDialogue}
        currentCharacter={currentCharacter}
        characters={characters}
        shouldShowSprite={shouldShowSprite}
        landingModalNovel={landingModalNovel}
        setLandingModalNovel={setLandingModalNovel}
        setLandingModalSprites={setLandingModalSprites}
        resolveLandingCharacterSprite={resolveLandingCharacterSprite}
        resolveCharacterSprite={resolveCharacterSprite}
        touchSelectionRange={touchSelectionRange}
        touchSelectionRangeRef={touchSelectionRangeRef}
        touchHandleCoords={touchHandleCoords}
        touchGestureRef={touchGestureRef}
        setIsSelectingInProgress={setIsSelectingInProgress}
        selectionSweepRects={selectionSweepRects}
        selectedText={selectedText}
        selectionAnchorRect={selectionAnchorRect}
        selectionLocationRef={selectionLocationRef}
        companionPosition={companionPosition}
        matchedSelectionCharacter={matchedSelectionCharacter}
        dismissedCharPopupKey={dismissedCharPopupKey}
        setDismissedCharPopupKey={setDismissedCharPopupKey}
        dismissedDefPopupKey={dismissedDefPopupKey}
        setDismissedDefPopupKey={setDismissedDefPopupKey}
        charOverrideId={charOverrideId}
        setCharOverrideId={setCharOverrideId}
        clearAllTextSelection={clearAllTextSelection}
        vocabHoverState={vocabHoverState}
        setVocabHoverState={setVocabHoverState}
        vocabHoverReqIdRef={vocabHoverReqIdRef}
        vocabHoverRetryRef={vocabHoverRetryRef}
        vocabHoverTargetRef={vocabHoverTargetRef}
        selectionDefState={selectionDefState}
        setSelectionDefState={setSelectionDefState}
        selectionDefReqIdRef={selectionDefReqIdRef}
        selectionDefRetryRef={selectionDefRetryRef}
        setVocabSummary={setVocabSummary}
        setReaderVocabEntries={setReaderVocabEntries}
        hoveredVocabTooltip={hoveredVocabTooltip}
        maximizedInlineModals={maximizedInlineModals}
        toggleInlineModalMaximize={toggleInlineModalMaximize}
        allS3Assets={allS3Assets}
        assetVersion={assetVersion}
        setAssetVersion={setAssetVersion}
        assetFilter={assetFilter}
        setMainImageRefreshKey={setMainImageRefreshKey}
        globalPageImageOverrides={globalPageImageOverrides}
        setGlobalPageImageOverrides={setGlobalPageImageOverrides}
        globalSceneImageOverrides={globalSceneImageOverrides}
        setGlobalSceneImageOverrides={setGlobalSceneImageOverrides}
        globalChapterImageOverrides={globalChapterImageOverrides}
        setGlobalChapterImageOverrides={setGlobalChapterImageOverrides}
        globalBackgroundOverrides={globalBackgroundOverrides}
        setGlobalBackgroundOverrides={setGlobalBackgroundOverrides}
        pageBackgroundHistory={pageBackgroundHistory}
        setPageBackgroundHistory={setPageBackgroundHistory}
        spriteHistory={spriteHistory}
        generatedSprites={generatedSprites}
        pinnedElevenLabsVoices={pinnedElevenLabsVoices}
        bookmarkedChapterSceneKeys={bookmarkedChapterSceneKeys}
        allKnownTags={allKnownTags}
        copiedHighlightId={copiedHighlightId}
        readingChatContext={readingChatContext}
        setProgressRefreshKey={setProgressRefreshKey}
        pendingJumpRef={pendingJumpRef}
        pendingAutoStartRef={pendingAutoStartRef}
        skipProgressRestoreNovelRef={skipProgressRestoreNovelRef}
        landingScrollYRef={landingScrollYRef}
        handleStopAudio={handleStopAudio}
        handleSetReadingSpeed={handleSetReadingSpeed}
        handleChangeStageTexture={handleChangeStageTexture}
        handleChangeStageTextureIntensity={handleChangeStageTextureIntensity}
        handleQuickJumpTo={handleQuickJumpTo}
        handleToggleChapterBookmark={handleToggleChapterBookmark}
        jumpToSavedLocation={jumpToSavedLocation}
        handleLoadBookmark={handleLoadBookmark}
        handleDeleteBookmark={handleDeleteBookmark}
        handleUpdateBookmark={handleUpdateBookmark}
        handleLoadHighlight={handleLoadHighlight}
        handleDeleteHighlight={handleDeleteHighlight}
        handleUpdateHighlight={handleUpdateHighlight}
        handleImportHighlights={handleImportHighlights}
        handleResolveDiscoveredHighlightLocations={
          handleResolveDiscoveredHighlightLocations
        }
        handleCopyHighlight={handleCopyHighlight}
        handleAddHighlightToVocab={handleAddHighlightToVocab}
        handleOpenQuoteShare={handleOpenQuoteShare}
        handleSaveHighlight={handleSaveHighlight}
        handleOpenAnnotateHighlight={handleOpenAnnotateHighlight}
        handleAddWordToVocabularyFromSelection={
          handleAddWordToVocabularyFromSelection
        }
        handleAskCompanion={handleAskCompanion}
        loadS3Backgrounds={loadS3Backgrounds}
        loadS3Sprites={loadS3Sprites}
        updateVoiceMapping={updateVoiceMapping}
        fetchElevenLabsVoices={fetchElevenLabsVoices}
        generateSprite={generateSprite}
        persistSpriteAssignment={persistSpriteAssignment}
        handleDeleteBackground={handleDeleteBackground}
        handleRefreshAssets={handleRefreshAssets}
        handleOpenReadingSessionInReader={handleOpenReadingSessionInReader}
        handleJumpToVocabPassage={handleJumpToVocabPassage}
        toggleCurrentlyReading={toggleCurrentlyReading}
        handleSelectCharacterFromSearch={handleSelectCharacterFromSearch}
        handleSelectHighlightFromSearch={handleSelectHighlightFromSearch}
        handleSelectBookmarkFromSearch={handleSelectBookmarkFromSearch}
        handleSelectChatFromSearch={handleSelectChatFromSearch}
      />
      {(isNavigatingToLanding || isLandingTransitionPending) && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "fixed inset-0 z-[220] flex flex-col items-center justify-center gap-3 backdrop-blur-sm transition-opacity",
            isDarkMode
              ? "bg-[#0f0d0b]/85 text-[#ece6dd]"
              : "bg-[#f3e6cf]/85 text-[#1b1109]",
          )}
        >
          <Loader2 className="w-9 h-9 animate-spin text-amber-500" />
          <p
            className={cn(
              "text-xs font-serif italic uppercase tracking-widest",
              isDarkMode ? "text-[#b8afa2]" : "text-[#4e3621]",
            )}
          >
            {t("backToLibraryFull")}…
          </p>
        </div>
      )}
      <ExitReadingShelfModal
        novel={exitReadingShelfNovel}
        isDarkMode={isDarkMode}
        currentlyReadingNovelIds={currentlyReadingNovelIds}
        wantToReadNovelIds={wantToReadNovelIds}
        onToggleCurrentlyReading={toggleCurrentlyReading}
        onToggleWantToRead={toggleWantToRead}
        onClose={() => {
          setExitReadingShelfNovel(null);
          const pendingAction = pendingAfterExitShelfRef.current;
          pendingAfterExitShelfRef.current = null;
          if (pendingAction) {
            suppressNextExitShelfPromptRef.current = true;
            pendingAction();
          }
        }}
      />
      {isAdmin && (
        <>
          <AdminEditDialogueModal
            target={adminEditDialogueTarget}
            version={activeBookVersion}
            characters={characters}
            hasModernEnglish={Boolean(
              novel?.metadata?.hasModernEnglish || isShakespeareWork,
            )}
            isDarkMode={isDarkMode}
            hasStagedEdit={Boolean(
              adminEditDialogueTarget &&
                activeAdminEditScopeKey &&
                pendingAdminEditsByScope[activeAdminEditScopeKey]?.[
                  `${adminEditDialogueTarget.chapterIndex}:${adminEditDialogueTarget.sceneIndex}:${adminEditDialogueTarget.dialogueIndex}`
                ],
            )}
            onRevertBlock={
              adminEditDialogueTarget
                ? () =>
                    handleRevertAdminDialogueEdit(
                      `${adminEditDialogueTarget.chapterIndex}:${adminEditDialogueTarget.sceneIndex}:${adminEditDialogueTarget.dialogueIndex}`,
                    )
                : undefined
            }
            onClose={() => setAdminEditDialogueTarget(null)}
            onSave={handleStageAdminDialogueEdit}
          />
          {!isLandingVisible && !isMenuOpen && (
            <AdminPendingEditsBar
              edits={activePendingAdminEdits}
              version={activeBookVersion}
              characters={characters}
              isDarkMode={isDarkMode}
              isCommitting={isCommittingAdminEdits}
              commitError={adminCommitError}
              commitSuccessMessage={adminCommitSuccessMsg}
              onJumpAndEdit={(cIdx, sIdx, dIdx) => {
                handleQuickJumpTo(cIdx, sIdx, dIdx);
                handleOpenAdminEditDialogue(cIdx, sIdx, dIdx);
              }}
              onRevertEdit={handleRevertAdminDialogueEdit}
              onDiscardAll={handleDiscardAllAdminDialogueEdits}
              onCommitAll={() => void handleCommitAdminDialogueEdits()}
              onDismissNotice={() => setAdminCommitSuccessMsg(null)}
            />
          )}
        </>
      )}
    </AppDomainProvider>
  );
}
