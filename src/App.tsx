import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useMemo,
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
} from "lucide-react";
import type { QuoteSharePayload } from "./lib/quoteImageGenerator";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ModalMaximizeButton } from "./components/ModalMaximizeButton";
import { cn } from "@/lib/utils";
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
  computeCharacterSelectionOverlayLayout,
} from "./lib/textSelection";
import {
  VisualImmersiveDialogueText,
  VisualImmersiveProgressBar,
} from "./components/VisualImmersiveLeaf";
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
} from "./components/CachedAsset";
import type { AdminTab } from "./components/AdminPanel";
import type { ReadingChatContext } from "./components/ReaderChatModal";
import type { PendingCompanionQuery } from "./components/ReaderSideNotesPanel";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { signOutAccount } from "./lib/nativeAuth";
import {
  isNativeAndroid,
  resolveBackendUrl,
  resolveDirectMediaUrl,
  syncNativeStatusBar,
} from "./lib/platform";
import type { SelectedCharacterVoiceTarget } from "./components/CharacterVoiceModal";
import { ReaderTopDropdowns } from "./components/ReaderTopDropdowns";
import { MenuQuickJumpBar } from "./components/MenuQuickJumpBar";
import type { ReadingSessionSummaryData } from "./components/ReadingSessionSummaryModal";
import type { LibrarySectionBookmarkTarget } from "./components/LibrarySearchModal";
import { VocabHoverCard, VocabHoverWindowState } from "./components/VocabHoverCard";
import { VocabWordTooltip } from "./components/VocabWordTooltip";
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
import { ReaderNovelTimer } from "./components/ReaderNovelTimer";
import {
  SessionGoalTimerButton,
  SessionGoalCompletionBanner,
} from "./components/SessionGoalTimer";
import { NewUserAlertBanner } from "./components/NewUserAlertBanner";
import {
  onSessionGoalComplete,
  pauseSessionGoalForReadingPause,
  resumeSessionGoalFromReadingPause,
} from "./services/sessionGoalTimerService";
import { ReadingMilestoneProgressBar } from "./components/ReadingMilestoneProgressBar";

import { lazyWithRetry } from "./lib/lazyWithRetry";

const ImageGenerator = lazyWithRetry(() =>
  import("./components/ImageGenerator").then((m) => ({ default: m.ImageGenerator })),
);
const RelatedBooksSection = lazyWithRetry(() =>
  import("./components/RelatedBooksSection").then((m) => ({ default: m.RelatedBooksSection })),
);
const AuthorBibliographySection = lazyWithRetry(() =>
  import("./components/AuthorBibliographySection").then((m) => ({
    default: m.AuthorBibliographySection,
  })),
);
const ImportQueueModal = lazyWithRetry(() =>
  import("./components/ImportQueueModal").then((m) => ({ default: m.ImportQueueModal })),
);
const ProgressView = lazyWithRetry(() =>
  import("./components/ProgressView").then((m) => ({ default: m.ProgressView })),
);
const BackgroundSelector = lazyWithRetry(() =>
  import("./components/BackgroundSelector").then((m) => ({ default: m.BackgroundSelector })),
);
const AdminPanel = lazyWithRetry(() =>
  import("./components/AdminPanel").then((m) => ({ default: m.AdminPanel })),
);
const RelationshipMapModal = lazyWithRetry(() =>
  import("./components/RelationshipMapModal").then((m) => ({ default: m.RelationshipMapModal })),
);
const DramatisPersonaeModal = lazyWithRetry(() =>
  import("./components/DramatisPersonaeModal").then((m) => ({ default: m.DramatisPersonaeModal })),
);
const BookmarksHighlightsModal = lazyWithRetry(() =>
  import("./components/BookmarksHighlightsModal").then((m) => ({ default: m.BookmarksHighlightsModal })),
);
const AnnotationDialog = lazyWithRetry(() =>
  import("./components/AnnotationDialog").then((m) => ({ default: m.AnnotationDialog })),
);
const ReaderChatModal = lazyWithRetry(() =>
  import("./components/ReaderChatModal").then((m) => ({ default: m.ReaderChatModal })),
);
const ReaderSideNotesPanel = lazyWithRetry(() =>
  import("./components/ReaderSideNotesPanel").then((m) => ({ default: m.ReaderSideNotesPanel })),
);
const ShakespeareModernPanel = lazyWithRetry(() =>
  import("./components/ShakespeareModernPanel").then((m) => ({ default: m.ShakespeareModernPanel })),
);
const AuthModal = lazyWithRetry(() =>
  import("./components/AuthModal").then((m) => ({ default: m.AuthModal })),
);
const CloudSyncStatusModal = lazyWithRetry(() =>
  import("./components/CloudSyncStatusDashboard").then((m) => ({
    default: m.CloudSyncStatusModal,
  })),
);
const PreviewAllVoicesModal = lazyWithRetry(() =>
  import("./components/PreviewAllVoicesModal").then((m) => ({ default: m.PreviewAllVoicesModal })),
);
const CharacterVoiceModal = lazyWithRetry(() =>
  import("./components/CharacterVoiceModal").then((m) => ({ default: m.CharacterVoiceModal })),
);
const QuickJumpModal = lazyWithRetry(() =>
  import("./components/QuickJumpModal").then((m) => ({ default: m.QuickJumpModal })),
);
const LibrarySearchModal = lazyWithRetry(() =>
  import("./components/LibrarySearchModal").then((m) => ({ default: m.LibrarySearchModal })),
);
const ChapterTreeModal = lazyWithRetry(() =>
  import("./components/ChapterTreeModal").then((m) => ({ default: m.ChapterTreeModal })),
);
const ReadingSessionSummaryModal = lazyWithRetry(() =>
  import("./components/ReadingSessionSummaryModal").then((m) => ({ default: m.ReadingSessionSummaryModal })),
);
const ReadingSessionLogModal = lazyWithRetry(() =>
  import("./components/ReadingSessionLogModal").then((m) => ({ default: m.ReadingSessionLogModal })),
);
const ReadingHistoryModal = lazyWithRetry(() =>
  import("./components/ReadingHistoryModal").then((m) => ({ default: m.ReadingHistoryModal })),
);
const VocabularyBuilderModal = lazyWithRetry(() =>
  import("./components/VocabularyBuilderModal").then((m) => ({ default: m.VocabularyBuilderModal })),
);
const StackedReaderView = lazyWithRetry(() =>
  import("./components/StackedReaderView").then((m) => ({ default: m.StackedReaderView })),
);
const QuoteShareModal = lazyWithRetry(() =>
  import("./components/QuoteShareModal").then((m) => ({ default: m.QuoteShareModal })),
);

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
import {
  ReadingSpeedControl,
  clampReadingSpeed,
  formatReadingSpeed,
} from "./components/ReadingSpeedControl";
import { CharacterHoverCard } from "./components/CharacterHoverCard";
import {
  DialoguePageTurnContainer,
  PageTurnSheen,
  useDialoguePageDirection,
} from "./components/DialoguePageTurn";
import {
  getCachedNovelData,
  getNovelData,
  isWindowUnloading,
  NOVELS_METADATA,
} from "./data/bookData";
import {
  matchQuoteToChapters,
  normalizeHighlightKey,
  normalizeHighlightText,
  resolveDiscoveredHighlightLocation,
  type DiscoveredHighlightCandidate,
  type MatchedHighlightLocation,
} from "./lib/highlightMatcher";
import {
  ensureAuxiliaryCatalogLoaded,
  ensureCoreCatalogLoaded,
  isCoreCatalogHydrated,
  isThemesCatalogHydrated,
  subscribeCatalogHydration,
} from "./lib/catalogDataLoader";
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
import {
  AmbientAtmosphereSelector,
  renderAtmosphereIcon,
} from "./components/AmbientAtmosphereSelector";
import { Novel, BookVersion } from "./types";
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
  recordReadingSession,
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
  isFirestoreQuotaExceeded,
} from "./firebase";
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
  sanitizeAvailableNovelsFilters,
  loadAvailableNovelsFiltersLocal,
  saveAvailableNovelsFiltersLocal,
} from "./services/settingsService";
import {
  uploadMetadata,
} from "./services/imageService";
import {
  saveAllVoiceAssignments,
  loadAllVoiceAssignments,
} from "./services/voiceService";

import {
  fetchCatalogBootstrap,
  listImportedNovels,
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
  mergeAssignmentsForFilter,
} from "./lib/resolutionUtils";
import { generateImage } from "./services/imageService";

const EMPTY_ARRAY: any[] = [];
const EMPTY_OBJECT: any = {};

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  const [currentChapterIndex, setCurrentChapterIndex] = useState(0);
  const [currentSceneIndex, setCurrentSceneIndex] = useState(0);
  const [currentDialogueIndex, setCurrentDialogueIndex] = useState(0);
  const [isMenuOpen, setIsMenuOpen] = useState(true);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoPreloading, setIsVideoPreloading] = useState(false);
  const [videoPreloadPercent, setVideoPreloadPercent] = useState(0);
  const [preloadedVideoUrl, setPreloadedVideoUrl] = useState<string | null>(
    null,
  );
  const [isDialogueHidden, setIsDialogueHidden] = useState(false);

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
  const [isSideNotesCollapsed, setIsSideNotesCollapsed] = useState(false);
  const [isShakespearePanelCollapsed, setIsShakespearePanelCollapsed] =
    useState(() =>
      typeof window !== "undefined" ? window.innerWidth < 640 : false,
    );
  const highlightsRef = useRef<Highlight[]>([]);

  const [progressRefreshKey, setProgressRefreshKey] = useState(0);
  const [isChapterMenuOpen, setIsChapterMenuOpen] = useState(false);
  const pendingChapterBookmarkKeysRef = useRef<Set<string>>(new Set());
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState(false);
  const [quickJumpInitialQuery, setQuickJumpInitialQuery] = useState("");
  const [isLibrarySearchOpen, setIsLibrarySearchOpen] = useState(false);
  const [librarySearchInitialQuery, setLibrarySearchInitialQuery] = useState("");
  const [isTopChapterMenuOpen, setIsTopChapterMenuOpen] = useState(false);
  const [isTopSceneMenuOpen, setIsTopSceneMenuOpen] = useState(false);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false);
  const [bookmarksAnchorEl, setBookmarksAnchorEl] = useState<HTMLElement | null>(null);
  const [quoteSharePayload, setQuoteSharePayload] = useState<QuoteSharePayload | null>(null);
  const [bookmarksInitialNovelId, setBookmarksInitialNovelId] = useState<string | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [requestedChatId, setRequestedChatId] = useState<string | null>(null);
  const [activeBookmarkTab, setActiveBookmarkTab] = useState<"bookmarks" | "highlights">("highlights");
  const [initialEditingBookmarkItem, setInitialEditingBookmarkItem] = useState<{
    type: "bookmark" | "highlight";
    id: string;
  } | null>(null);
  const [annotationDialogState, setAnnotationDialogState] = useState<{
    mode: "bookmark" | "highlight";
    existingBookmark?: Bookmark;
    existingHighlight?: Highlight;
    highlightText?: string;
    highlightAiInsight?: string;
    highlightSource?: "reading" | "companion";
    targetChapterIndex?: number;
    targetSceneIndex?: number;
    targetDialogueIndex?: number;
    chapterTitle: string;
    sceneTitle: string;
    excerptText: string;
  } | null>(null);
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
  const [jumpRequestNonce, setJumpRequestNonce] = useState(0);
  const skipProgressRestoreNovelRef = useRef<string | null>(null);
  const pendingAutoStartRef = useRef<{
    novelId: string;
    version: BookVersion;
  } | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalAnchorEl, setAuthModalAnchorEl] = useState<HTMLElement | null>(null);
  const [isCloudSyncModalOpen, setIsCloudSyncModalOpen] = useState(false);
  const [authModalInitialView, setAuthModalInitialView] = useState<
    "signin" | "account" | "delete"
  >("signin");
  const [readerViewMode, setReaderViewMode] = useState<"visual" | "stacked">(
    () => {
      try {
        return localStorage.getItem("readerViewMode_v2") === "visual"
          ? "visual"
          : "stacked";
      } catch {
        return "stacked";
      }
    },
  );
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
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const pref = localStorage.getItem("themePreference");
      if (pref === "light") return false;
      if (pref === "dark") return true;
      return true;
    } catch {
      return true;
    }
  });

  const [isFullscreen, setIsFullscreen] = useState(false);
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
  const [isVoiceSettingsOpen, setIsVoiceSettingsOpen] = useState(false);
  const [isPreviewAllVoicesOpen, setIsPreviewAllVoicesOpen] = useState(false);
  const [isCharVoiceSelectorOpen, setIsCharVoiceSelectorOpen] = useState(false);
  const [selectedCharForVoice, setSelectedCharForVoice] =
    useState<SelectedCharacterVoiceTarget | null>(null);
  const [voiceIdOverrides, setVoiceIdOverrides] = useState<
    Record<string, string>
  >({});
  const [voiceOverrides, setVoiceOverrides] = useState<
    Record<string, VoiceName>
  >({});
  const [elevenLabsVoices, setElevenLabsVoices] = useState<any[]>([]);
  const [isFetchingVoices, setIsFetchingVoices] = useState(false);
  const [isProgressOpen, setIsProgressOpen] = useState(false);
  const [isRelationshipMapOpen, setIsRelationshipMapOpen] = useState(false);
  const [relationshipMapInitialCharId, setRelationshipMapInitialCharId] =
    useState<string | null>(null);
  const [isDramatisPersonaeOpen, setIsDramatisPersonaeOpen] = useState(false);
  const [dramatisPersonaeInitialCharId, setDramatisPersonaeInitialCharId] =
    useState<string | null>(null);
  const [landingModalNovel, setLandingModalNovel] = useState<Novel | null>(null);
  const [landingModalSprites, setLandingModalSprites] = useState<
    Record<string, string>
  >({});
  const [completedSessionSummary, setCompletedSessionSummary] =
    useState<ReadingSessionSummaryData | null>(null);
  const [isSessionLogOpen, setIsSessionLogOpen] = useState(false);
  const [sessionLogInitialScope, setSessionLogInitialScope] = useState<
    "all" | "current"
  >("all");
  const [isReadingHistoryOpen, setIsReadingHistoryOpen] = useState(false);
  const [readingHistoryAnchorEl, setReadingHistoryAnchorEl] = useState<HTMLElement | null>(null);
  const [readingHistoryInitialScope, setReadingHistoryInitialScope] = useState<
    "all" | "current"
  >("all");
  const [readingHistoryTargetUid, setReadingHistoryTargetUid] = useState<
    string | null
  >(null);
  const [registeredUsers, setRegisteredUsers] = useState<
    RegisteredUserProfile[]
  >([]);
  const [adminSeenUserIds, setAdminSeenUserIds] = useState<string[]>([]);
  const profileSyncedUidRef = useRef<string | null>(null);
  const lastCacheUidRef = useRef<string | null>(null);
  const lastAdminUsersFetchAtRef = useRef<number>(0);
  const [isVocabularyOpen, setIsVocabularyOpen] = useState(false);
  const [isImportQueueOpen, setIsImportQueueOpen] = useState(false);
  const [vocabInitialWordId, setVocabInitialWordId] = useState<string | null>(
    null,
  );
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
  const activeSessionRef = useRef<{
    novelId: string;
    novelTitle: string;
    novelAuthor?: string;
    version: BookVersion;
    startedAtMs: number;
    accumulatedActiveMs: number;
    lastActiveTickMs: number | null;
    lastLocationKey: string;
    visitedKeys: Set<string>;
    wordsRead: number;
    passagesRead: number;
    chapterTitle?: string;
    sceneTitle?: string;
  } | null>(null);
  const isAudioNarratingRef = useRef(false);
  const isReadingPausedRef = useRef(false);
  const lastStatsTickMsRef = useRef<number | null>(null);
  const statsRemainderMsRef = useRef(0);
  const pageAdvanceDeadlineMsRef = useRef<number | null>(null);
  const sessionTimedOutRef = useRef(false);
  const sessionTimeoutIdRef = useRef<number | null>(null);
  const prevIsAudioNarratingRef = useRef(false);
  const currentLocationMetaRef = useRef<{
    locationKey: string;
    text?: string;
    chapterTitle?: string;
    sceneTitle?: string;
  } | null>(null);
  const [isBackgroundSelectorOpen, setIsBackgroundSelectorOpen] =
    useState(false);
  const [stageTexture, setStageTexture] = useState<StageTextureType>(() =>
    loadStoredStageTexture(),
  );
  const [stageTextureIntensity, setStageTextureIntensity] = useState<number>(
    () => loadStoredStageTextureIntensity(),
  );
  const handleChangeStageTexture = useCallback(
    (nextTexture: StageTextureType) => {
      setStageTexture(nextTexture);
      saveStoredStageTexture(nextTexture);
    },
    [],
  );
  const handleChangeStageTextureIntensity = useCallback(
    (nextIntensity: number) => {
      const clamped = clampStageTextureIntensity(nextIntensity);
      setStageTextureIntensity(clamped);
      saveStoredStageTextureIntensity(clamped);
    },
    [],
  );
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [adminActiveTab, setAdminActiveTab] = useState<AdminTab>("generate");
  const [adminNovelId, setAdminNovelId] = useState<string>("animal-farm");
  const [isCharLoreOpen, setIsCharLoreOpen] = useState(false);
  const [maximizedInlineModals, setMaximizedInlineModals] = useState<Record<string, boolean>>({});
  const toggleInlineModalMaximize = useCallback((modalKey: string) => {
    setMaximizedInlineModals((prev) => ({
      ...prev,
      [modalKey]: !prev[modalKey],
    }));
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const [isNovelLoading, setIsNovelLoading] = useState(false);
  const [novelLoadError, setNovelLoadError] = useState<string | null>(null);
  const [novelReloadNonce, setNovelReloadNonce] = useState(0);
  const [isGlobalSettingsLoaded, setIsGlobalSettingsLoaded] = useState(false);
  const [selectedNovelId, setSelectedNovelId] = useState<string | null>(null);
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
  const [themesReadyVersion, setThemesReadyVersion] = useState(0);
  const [stageBgAspectRatio, setStageBgAspectRatio] = useState<number>(16 / 9);
  const cachedBackgroundUrl = displayedStageBg?.url || "";
  const stageBgUrlCacheRef = useRef<Map<string, string>>(new Map());
  const ownedStageBgUrlsRef = useRef<Set<string>>(new Set());
  const decodedStageBgRef = useRef<Set<string>>(new Set());
  const lastStageBgNovelIdRef = useRef<string | null>(null);
  const revokeTimersRef = useRef<number[]>([]);
  const landingScrollYRef = useRef<number>(0);
  const [bookVersions, setBookVersions] = useState<Record<string, BookVersion>>(
    () => {
      const saved = localStorage.getItem("bookVersions");
      return saved ? JSON.parse(saved) : {};
    },
  );
  const [novel, setNovel] = useState<Novel | null>(null);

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
  const [readyReaderViewKey, setReadyReaderViewKey] = useState<string>("");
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
  }, []);

  useEffect(() => {
    if (!readerViewSessionKey) {
      setReadyReaderViewKey("");
    }
  }, [readerViewSessionKey]);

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

  const { readPages, totalPages: novelTotalPages, completionPercent } = useMemo(() => {
    if (!selectedNovelId || !isMenuOpen) {
      return { readPages: 0, totalPages: 0, completionPercent: 0 };
    }
    const isCurrentNovelLoaded = Boolean(
      novel && novel.metadata?.id === selectedNovelId,
    );
    const metaForVersion =
      (isCurrentNovelLoaded ? novel?.metadata : undefined) ||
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
      if (
        progress.summary &&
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
        typeof progress.summary?.percent === "number"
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
  }, [selectedNovelId, novel, bookVersions, isMenuOpen, progressRefreshKey]);

  const [pinnedNovelIds, setPinnedNovelIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("pinnedNovelIds");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currentlyReadingNovelIds, setCurrentlyReadingNovelIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("currentlyReadingNovelIds");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const currentlyReadingNovelIdsRef = useRef<string[]>(currentlyReadingNovelIds);
  currentlyReadingNovelIdsRef.current = currentlyReadingNovelIds;

  const [currentlyReadingDismissedIds, setCurrentlyReadingDismissedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("currentlyReadingDismissedIds");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currentlyReadingInitialized, setCurrentlyReadingInitialized] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem("currentlyReadingInitialized") === "true" ||
        localStorage.getItem("currentlyReadingNovelIds") !== null
      );
    } catch {
      return false;
    }
  });

  const { pinnedVoices: pinnedElevenLabsVoices } = usePinnedElevenLabsVoices();
  const { voiceTagsMap: elevenLabsVoiceTags } = useElevenLabsVoiceTags();

  const [availableNovelsFilters, setAvailableNovelsFilters] =
    useState<AvailableNovelsFilters>(() => loadAvailableNovelsFiltersLocal(null));
  const activeFilterUidRef = useRef<string | null>(null);

  const handleChangeAvailableNovelsFilters = useCallback(
    (
      updater:
        | AvailableNovelsFilters
        | ((prev: AvailableNovelsFilters) => AvailableNovelsFilters),
    ) => {
      setAvailableNovelsFilters((prev) => {
        const nextRaw = typeof updater === "function" ? updater(prev) : updater;
        const next = sanitizeAvailableNovelsFilters(nextRaw);
        saveAvailableNovelsFiltersLocal(next, user?.uid ?? null);
        return next;
      });
    },
    [user?.uid],
  );

  const [allMetadata, setAllMetadata] = useState(() => [...NOVELS_METADATA]);
  const [isCatalogLoading, setIsCatalogLoading] = useState(
    () => !isCoreCatalogHydrated() && NOVELS_METADATA.length === 0,
  );
  const [archivedNovelIds, setArchivedNovelIds] = useState<string[]>([]);
  const archivedNovelIdSet = useMemo(
    () => new Set(archivedNovelIds),
    [archivedNovelIds],
  );
  const visibleLibraryMetadata = useMemo(
    () =>
      archivedNovelIdSet.size === 0
        ? allMetadata
        : allMetadata.filter((m) => !archivedNovelIdSet.has(m.id)),
    [allMetadata, archivedNovelIdSet],
  );

  useEffect(() => {
    let active = true;
    let lastThemesHydrated = isThemesCatalogHydrated();
    const syncHydratedMetadata = () => {
      if (!active) return;
      const nowThemesHydrated = isThemesCatalogHydrated();
      if (nowThemesHydrated && !lastThemesHydrated) {
        lastThemesHydrated = true;
        setThemesReadyVersion((v) => v + 1);
      }
      if (NOVELS_METADATA.length === 0) return;
      setIsCatalogLoading(false);
      setAllMetadata((prev) => {
        const base = [...NOVELS_METADATA];
        if (prev.length === 0) return base;
        const baseIds = new Set(base.map((m) => m.id));
        const extras = prev.filter((m) => !baseIds.has(m.id));
        return extras.length > 0 ? [...base, ...extras] : base;
      });
    };

    if (NOVELS_METADATA.length > 0) {
      syncHydratedMetadata();
    }
    const unsub = subscribeCatalogHydration(syncHydratedMetadata);

    let idleHandle: number | null = null;
    const scheduleAuxiliaryPrefetch = () => {
      if (!active) return;
      const win = typeof window !== "undefined" ? window : null;
      if (win && "requestIdleCallback" in win) {
        idleHandle = (
          win as unknown as {
            requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
          }
        ).requestIdleCallback(
          () => {
            if (active) void ensureAuxiliaryCatalogLoaded().catch(() => {});
          },
          { timeout: 2500 },
        );
      } else {
        idleHandle = globalThis.setTimeout(() => {
          if (active) void ensureAuxiliaryCatalogLoaded().catch(() => {});
        }, 1500) as unknown as number;
      }
    };

    void ensureCoreCatalogLoaded()
      .then(() => {
        syncHydratedMetadata();
        if (active) {
          void loadNovelThemes().catch(() => {});
        }
        scheduleAuxiliaryPrefetch();
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsCatalogLoading(false);
      });

    return () => {
      active = false;
      unsub();
      if (idleHandle !== null) {
        const win = typeof window !== "undefined" ? window : null;
        if (win && "cancelIdleCallback" in win) {
          (
            win as unknown as { cancelIdleCallback: (id: number) => void }
          ).cancelIdleCallback(idleHandle);
        } else {
          globalThis.clearTimeout(idleHandle);
        }
      }
    };
  }, []);

  const handleBookArchiveChanged = useCallback(
    (novelId: string, archived: boolean) => {
      setArchivedNovelIds((prev) => {
        if (archived) {
          return prev.includes(novelId) ? prev : [...prev, novelId];
        }
        return prev.filter((id) => id !== novelId);
      });
      if (archived && selectedNovelId === novelId) {
        setSelectedNovelId(null);
        setNovel(null);
      }
    },
    [selectedNovelId],
  );

  useEffect(() => {
    if (selectedNovelId && archivedNovelIdSet.has(selectedNovelId)) {
      setSelectedNovelId(null);
      setNovel(null);
    }
  }, [selectedNovelId, archivedNovelIdSet]);

  const activeTitleMetadata = useMemo(() => {
    if (!selectedNovelId) return novel?.metadata ?? null;
    if (novel?.metadata?.id === selectedNovelId) return novel.metadata;
    return (
      allMetadata.find((m) => m.id === selectedNovelId) ||
      NOVELS_METADATA.find((m) => m.id === selectedNovelId) ||
      null
    );
  }, [selectedNovelId, novel, allMetadata]);

  const activeTitleGenres = useMemo(() => {
    const raw = activeTitleMetadata?.genre;
    if (!raw) return [] as string[];
    const items = Array.isArray(raw) ? raw : [raw];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of items) {
      if (typeof item !== "string") continue;
      for (const part of item.split(/\s*[,;·•|/]\s*/)) {
        const cleaned = part.trim();
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(cleaned);
      }
    }
    return result;
  }, [activeTitleMetadata?.genre]);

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

  const handleRefreshLibrary = useCallback(async () => {
    try {
      const [, bootstrap, globalSettings] = await Promise.all([
        ensureCoreCatalogLoaded().catch((e) => {
          console.error("Failed to load core catalog during refresh:", e);
        }),
        fetchCatalogBootstrap(),
        user
          ? loadGlobalSettingsFromCloud(user.uid).catch((e) => {
              console.error("Failed to load global settings during refresh:", e);
              return null;
            })
          : Promise.resolve(null),
      ]);
      const importedList = await listImportedNovels({
        preloadedManifestRecords: bootstrap.records,
      });
      setArchivedNovelIds(bootstrap.archivedIds);

      // Merge with NOVELS_METADATA: reimported records override static metadata by ID, new books append
      const combined = [...NOVELS_METADATA];
      importedList.forEach((item) => {
        const id = item?.metadata?.id || "";
        const title = item?.metadata?.title || "";
        if (!id) return;

        const existingByIdIdx = combined.findIndex((c) => c.id === id);
        if (existingByIdIdx !== -1) {
          const prev = combined[existingByIdIdx];
          combined[existingByIdIdx] = {
            ...prev,
            ...item.metadata,
            coverImage: item.metadata.coverImage || prev.coverImage,
            translatedBy: item.metadata.translatedBy || prev.translatedBy,
            originalPageLength: item.metadata.originalPageLength ?? prev.originalPageLength,
            wikidataId: item.metadata.wikidataId || prev.wikidataId,
            openLibraryWorkId: item.metadata.openLibraryWorkId || prev.openLibraryWorkId,
            wikipediaUrl: item.metadata.wikipediaUrl || prev.wikipediaUrl,
            goodreadsRating: item.metadata.goodreadsRating ?? prev.goodreadsRating,
            goodreadsUrl: item.metadata.goodreadsUrl || prev.goodreadsUrl,
          };
          return;
        }

        const isDuplicateTitle = combined.some(
          (c) => c.title.toLowerCase() === title.toLowerCase(),
        );
        if (!isDuplicateTitle) {
          combined.push(item.metadata);
        }
      });
      setAllMetadata(combined);

      if (user) {
        try {
          let priorityNovelIds = Array.from(
            new Set(currentlyReadingNovelIdsRef.current),
          );
          if (globalSettings?.pinnedNovelIds)
            setPinnedNovelIds(globalSettings.pinnedNovelIds);
          if (Array.isArray(globalSettings?.currentlyReadingNovelIds)) {
            setCurrentlyReadingNovelIds(globalSettings.currentlyReadingNovelIds);
            setCurrentlyReadingInitialized(true);
            priorityNovelIds = Array.from(
              new Set([
                ...globalSettings.currentlyReadingNovelIds,
                ...priorityNovelIds,
              ]),
            );
          } else if (globalSettings?.currentlyReadingInitialized) {
            setCurrentlyReadingInitialized(true);
          }
          if (Array.isArray(globalSettings?.currentlyReadingDismissedIds)) {
            setCurrentlyReadingDismissedIds(globalSettings.currentlyReadingDismissedIds);
          }
          if (Array.isArray(globalSettings?.pinnedElevenLabsVoices)) {
            replacePinnedElevenLabsVoices(globalSettings.pinnedElevenLabsVoices);
          }
          if (
            globalSettings?.elevenLabsVoiceTags &&
            typeof globalSettings.elevenLabsVoiceTags === "object"
          ) {
            replaceElevenLabsVoiceTags(globalSettings.elevenLabsVoiceTags);
          }
          if (globalSettings?.availableNovelsFilters) {
            const sanitizedFilters = sanitizeAvailableNovelsFilters(
              globalSettings.availableNovelsFilters,
            );
            setAvailableNovelsFilters(sanitizedFilters);
            saveAvailableNovelsFiltersLocal(sanitizedFilters, user.uid);
          }

          // Sync currently reading books first, then remaining library books
          await syncAllProgressFromCloud(user.uid, combined, {
            priorityNovelIds,
          });

          // Sync cloud bookmarks & highlights for novels that have progress or local saved items
          const activeNovelIds = combined
            .filter((m) => {
              const abridged = getProgress(m.id, "abridged");
              const unabridged = getProgress(m.id, "unabridged");
              return (
                Object.keys(abridged.sceneProgress).length > 0 ||
                Object.keys(unabridged.sceneProgress).length > 0
              );
            })
            .map((m) => m.id);
          const { bookmarks: syncedAllBookmarks, highlights: syncedAllHighlights } =
            await syncAllBookmarksAndHighlightsFromCloud(user.uid, activeNovelIds);
          setBookmarks(syncedAllBookmarks);
          setHighlights(syncedAllHighlights);
        } catch (e) {
          console.error("Failed to load global settings during refresh:", e);
        }
        try {
          await syncReadingStatsFromCloud(user.uid);
        } catch (e) {
          console.warn("Failed to sync reading stats during refresh:", e);
        }
        try {
          await syncReadingSessionsFromCloud(user.uid);
        } catch (e) {
          console.warn("Failed to sync reading sessions during refresh:", e);
        }
      }
    } catch (error) {
      console.error("Failed to refresh library:", error);
    }
  }, [user]);

  // Fetch imported novels
  useEffect(() => {
    handleRefreshLibrary();
  }, [handleRefreshLibrary]);

  const handleRefreshProgress = useCallback(async () => {
    if (!user) return;
    try {
      if (!selectedNovelId) {
        const [localB, localH] = await Promise.all([
          getBookmarks(),
          getHighlights(),
        ]);
        const candidateIds = Array.from(
          new Set([
            ...localB.map((b) => b.novelId),
            ...localH.map((h) => h.novelId),
            ...currentlyReadingNovelIds,
            ...allMetadata
              .filter((m) => {
                const abridged = getProgress(m.id, "abridged");
                const unabridged = getProgress(m.id, "unabridged");
                return (
                  Object.keys(abridged.sceneProgress).length > 0 ||
                  Object.keys(unabridged.sceneProgress).length > 0
                );
              })
              .map((m) => m.id),
            ...pinnedNovelIds,
          ]),
        );
        if (candidateIds.length === 0) {
          setBookmarks(localB);
          setHighlights(localH);
          return;
        }
        const { bookmarks: allB, highlights: allH } =
          await syncAllBookmarksAndHighlightsFromCloud(user.uid, candidateIds);
        setBookmarks(allB);
        setHighlights(allH);
        return;
      }

      // Load progress
      const currentVersion =
        novel?.version || bookVersions[selectedNovelId] || "unabridged";
      const cloudProgress = await loadProgressFromCloud(
        user.uid,
        selectedNovelId,
        currentVersion,
      );
      if (
        cloudProgress?.lastPosition &&
        skipProgressRestoreNovelRef.current !== selectedNovelId &&
        pendingJumpRef.current?.novelId !== selectedNovelId
      ) {
        setCurrentChapterIndex(cloudProgress.lastPosition.chapterIndex);
        setCurrentSceneIndex(cloudProgress.lastPosition.sceneIndex);
        setCurrentDialogueIndex(cloudProgress.lastPosition.dialogueIndex);
      }

      // Sync bookmarks and highlights
      await syncBookmarksFromCloud(user.uid, selectedNovelId);
      setBookmarks(await getBookmarks());

      await syncHighlightsFromCloud(user.uid, selectedNovelId);
      setHighlights(await getHighlights());

      const syncedChats = await syncBookChatsFromCloud(
        user.uid,
        selectedNovelId,
      );
      setBookChats(syncedChats);
    } catch (e) {
      console.error("Failed to refresh progress:", e);
    }
  }, [user, selectedNovelId, novel, bookVersions, allMetadata, currentlyReadingNovelIds, pinnedNovelIds]);

  const handleSyncAllCloudData = useCallback(async () => {
    if (!user) return;
    try {
      const priorityIds = Array.from(
        new Set(
          [selectedNovelId, ...currentlyReadingNovelIds, ...pinnedNovelIds].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      );
      const [localB, localH] = await Promise.all([
        getBookmarks(),
        getHighlights(),
      ]);
      const candidateIds = Array.from(
        new Set([
          ...(selectedNovelId ? [selectedNovelId] : []),
          ...localB.map((b) => b.novelId),
          ...localH.map((h) => h.novelId),
          ...currentlyReadingNovelIds,
          ...pinnedNovelIds,
          ...allMetadata
            .filter((m) => {
              const abridged = getProgress(m.id, "abridged");
              const unabridged = getProgress(m.id, "unabridged");
              return (
                Object.keys(abridged.sceneProgress).length > 0 ||
                Object.keys(unabridged.sceneProgress).length > 0
              );
            })
            .map((m) => m.id),
        ]),
      );

      const [, annotationsResult] = await Promise.allSettled([
        syncAllProgressFromCloud(user.uid, allMetadata, {
          priorityNovelIds: priorityIds,
        }),
        syncAllBookmarksAndHighlightsFromCloud(user.uid, candidateIds),
      ]);

      if (annotationsResult.status === "fulfilled") {
        setBookmarks(annotationsResult.value.bookmarks);
        setHighlights(annotationsResult.value.highlights);
      }
    } catch (e) {
      console.error("Failed to sync cloud data:", e);
    }
  }, [user, selectedNovelId, allMetadata, currentlyReadingNovelIds, pinnedNovelIds]);

  const resolveJumpCoordinates = useCallback(
    (
      novelData: Novel,
      target: {
        chapterIndex: number;
        sceneIndex: number;
        dialogueIndex: number;
        chapterTitle?: string;
        sceneTitle?: string;
        matchText?: string;
      },
    ): {
      chapterIndex: number;
      sceneIndex: number;
      dialogueIndex: number;
      matchedText: boolean;
    } => {
      const chaptersList = novelData.chapters || [];
      if (chaptersList.length === 0) {
        return { chapterIndex: 0, sceneIndex: 0, dialogueIndex: 0, matchedText: false };
      }

      const norm = (str?: string) =>
        (str || "").replace(/\s+/g, " ").trim().toLowerCase();

      const rawNeedle = norm(target.matchText).replace(/(?:\.\.\.|…)+$/g, "").trim();
      const looseNeedle = normalizeHighlightText(
        (target.matchText || "").replace(/(?:\.\.\.|…)+$/g, ""),
      );
      const targetChapterTitle = norm(target.chapterTitle);
      const targetSceneTitle = norm(target.sceneTitle);

      const safeChapter = Math.max(
        0,
        Math.min(target.chapterIndex, chaptersList.length - 1),
      );
      const directCh = chaptersList[safeChapter];
      const safeScene = directCh?.scenes?.length
        ? Math.max(0, Math.min(target.sceneIndex, directCh.scenes.length - 1))
        : 0;
      const directSc = directCh?.scenes?.[safeScene];
      const safeDialogue = directSc?.dialogue?.length
        ? Math.max(0, Math.min(target.dialogueIndex, directSc.dialogue.length - 1))
        : 0;
      const directLine = directSc?.dialogue?.[safeDialogue];
      const directNextLine = directSc?.dialogue?.[safeDialogue + 1];

      const doesLineMatch = (lineText?: string, nextLineText?: string) => {
        if (!rawNeedle && !looseNeedle) return false;
        const lineNorm = norm(lineText);
        if (!lineNorm) return false;
        if (rawNeedle && lineNorm.includes(rawNeedle)) return true;
        if (rawNeedle.length >= 20 && rawNeedle.includes(lineNorm)) return true;

        const looseLine = normalizeHighlightText(lineText || "");
        if (looseNeedle.length >= 12 && looseLine.includes(looseNeedle)) return true;
        if (looseLine.length >= 20 && looseNeedle.includes(looseLine)) return true;

        if (nextLineText && looseNeedle.length >= 16) {
          const loosePair = `${looseLine} ${normalizeHighlightText(nextLineText)}`.trim();
          if (loosePair.includes(looseNeedle)) return true;
        }
        return false;
      };

      const isDirectIntro = Boolean(directSc?.id?.endsWith("-intro"));

      // 1. Verify if stored indices already point to the exact matching text (skipping intro cards when matchText is provided)
      if (
        directLine &&
        (!rawNeedle || (!isDirectIntro && doesLineMatch(directLine.text, directNextLine?.text)))
      ) {
        return {
          chapterIndex: safeChapter,
          sceneIndex: safeScene,
          dialogueIndex: safeDialogue,
          matchedText: Boolean(rawNeedle),
        };
      }

      // 2. Search entire novel for matching passage text (handles intro scenes, repagination, punctuation differences, and index shifts)
      if (rawNeedle.length >= 6 || looseNeedle.length >= 6) {
        const needlePrefix = rawNeedle.slice(0, Math.min(40, rawNeedle.length));
        const loosePrefix = looseNeedle.slice(0, Math.min(40, looseNeedle.length));
        let bestMatch: {
          chapterIndex: number;
          sceneIndex: number;
          dialogueIndex: number;
          score: number;
        } | null = null;

        for (let cIdx = 0; cIdx < chaptersList.length; cIdx++) {
          const ch = chaptersList[cIdx];
          const chTitleNorm = norm(ch?.title);
          const chapterBonus =
            targetChapterTitle &&
            (chTitleNorm === targetChapterTitle ||
              chTitleNorm.includes(targetChapterTitle) ||
              targetChapterTitle.includes(chTitleNorm))
              ? 150
              : 0;

          const scenesList = ch?.scenes || [];
          for (let sIdx = 0; sIdx < scenesList.length; sIdx++) {
            const sc = scenesList[sIdx];
            if (sc?.id?.endsWith("-intro")) continue;
            const scTitleNorm = norm(sc?.title);
            const sceneBonus =
              targetSceneTitle &&
              (scTitleNorm === targetSceneTitle ||
                scTitleNorm.includes(targetSceneTitle) ||
                targetSceneTitle.includes(scTitleNorm))
                ? 220
                : 0;

            const dialogueList = sc?.dialogue || [];
            for (let dIdx = 0; dIdx < dialogueList.length; dIdx++) {
              const lineText = dialogueList[dIdx]?.text || "";
              const lineNorm = norm(lineText);
              if (!lineNorm) continue;
              const looseLine = normalizeHighlightText(lineText);

              let textScore = 0;
              if (lineNorm === rawNeedle || lineNorm.startsWith(rawNeedle)) {
                textScore = 1000;
              } else if (rawNeedle && lineNorm.includes(rawNeedle)) {
                textScore = 750;
              } else if (looseNeedle.length >= 12 && looseLine.includes(looseNeedle)) {
                textScore = 720;
              } else if (lineNorm.length >= 20 && rawNeedle.startsWith(lineNorm)) {
                textScore = 650;
              } else if (looseLine.length >= 20 && looseNeedle.includes(looseLine)) {
                textScore = 620;
              } else if (needlePrefix.length >= 16 && lineNorm.includes(needlePrefix)) {
                textScore = 450;
              } else if (loosePrefix.length >= 16 && looseLine.includes(loosePrefix)) {
                textScore = 430;
              } else if (looseNeedle.length >= 20 && dIdx + 1 < dialogueList.length) {
                const nextLoose = normalizeHighlightText(dialogueList[dIdx + 1]?.text || "");
                if (nextLoose && `${looseLine} ${nextLoose}`.includes(looseNeedle)) {
                  textScore = 700;
                }
              }

              if (textScore > 0) {
                const distancePenalty =
                  Math.abs(cIdx - target.chapterIndex) * 5 +
                  Math.abs(sIdx - target.sceneIndex) * 2 +
                  Math.abs(dIdx - target.dialogueIndex) * 0.1;
                const score = textScore + chapterBonus + sceneBonus - distancePenalty;
                if (!bestMatch || score > bestMatch.score) {
                  bestMatch = {
                    chapterIndex: cIdx,
                    sceneIndex: sIdx,
                    dialogueIndex: dIdx,
                    score,
                  };
                }
              }
            }
          }
        }

        if (bestMatch) {
          return {
            chapterIndex: bestMatch.chapterIndex,
            sceneIndex: bestMatch.sceneIndex,
            dialogueIndex: bestMatch.dialogueIndex,
            matchedText: true,
          };
        }

        // 2b. Fuzzy lexical/bigram match for slightly paraphrased or older imported highlights
        if (target.matchText && looseNeedle.length >= 14) {
          const fuzzyMatch = matchQuoteToChapters(
            target.matchText,
            chaptersList,
            target.chapterTitle,
            target.sceneTitle,
          );
          if (fuzzyMatch.matched) {
            return {
              chapterIndex: fuzzyMatch.chapterIndex,
              sceneIndex: fuzzyMatch.sceneIndex,
              dialogueIndex: fuzzyMatch.dialogueIndex,
              matchedText: true,
            };
          }
        }
      }

      // 3. Fallback: match by chapterTitle + sceneTitle if indices shifted (e.g. intro scene added)
      if (targetSceneTitle) {
        let bestSceneMatch: {
          chapterIndex: number;
          sceneIndex: number;
          dialogueIndex: number;
          score: number;
        } | null = null;

        for (let cIdx = 0; cIdx < chaptersList.length; cIdx++) {
          const ch = chaptersList[cIdx];
          const chTitleNorm = norm(ch?.title);
          const chMatches =
            targetChapterTitle &&
            (chTitleNorm === targetChapterTitle ||
              chTitleNorm.includes(targetChapterTitle) ||
              targetChapterTitle.includes(chTitleNorm));
          const scenesList = ch?.scenes || [];
          for (let sIdx = 0; sIdx < scenesList.length; sIdx++) {
            const sc = scenesList[sIdx];
            const scTitleNorm = norm(sc?.title);
            if (
              scTitleNorm === targetSceneTitle ||
              scTitleNorm.includes(targetSceneTitle) ||
              targetSceneTitle.includes(scTitleNorm)
            ) {
              const dLen = sc?.dialogue?.length || 0;
              const clampedD =
                dLen > 0 ? Math.max(0, Math.min(target.dialogueIndex, dLen - 1)) : 0;
              const score =
                (chMatches ? 200 : 0) +
                (scTitleNorm === targetSceneTitle ? 100 : 50) -
                (Math.abs(cIdx - target.chapterIndex) * 5 +
                  Math.abs(sIdx - target.sceneIndex));
              if (!bestSceneMatch || score > bestSceneMatch.score) {
                bestSceneMatch = {
                  chapterIndex: cIdx,
                  sceneIndex: sIdx,
                  dialogueIndex: clampedD,
                  score,
                };
              }
            }
          }
        }

        if (bestSceneMatch) {
          return {
            chapterIndex: bestSceneMatch.chapterIndex,
            sceneIndex: bestSceneMatch.sceneIndex,
            dialogueIndex: bestSceneMatch.dialogueIndex,
            matchedText: false,
          };
        }
      }

      return {
        chapterIndex: safeChapter,
        sceneIndex: safeScene,
        dialogueIndex: safeDialogue,
        matchedText: false,
      };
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
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const nextUid = currentUser?.uid ?? null;
      const prevUid = lastCacheUidRef.current;
      setUser(currentUser);
      setActiveUserCacheScope(nextUid);
      setActiveReadingStatsUser(nextUid);
      setActiveReadingSessionsUser(nextUid);
      setActiveReadingHistoryUser(nextUid);
      setActiveImportQueueUser(currentUser ?? null);
      if (prevUid !== nextUid) {
        lastCacheUidRef.current = nextUid;
        if (prevUid) {
          await clearSignedInUserCache(prevUid);
          clearRecentSearchItems(prevUid);
        }
        const [scopedBookmarks, scopedHighlights, scopedChats] = await Promise.all([
          getBookmarks(undefined, nextUid),
          getHighlights(undefined, nextUid),
          getBookChats(selectedNovelId || undefined, nextUid),
        ]);
        setBookmarks(scopedBookmarks);
        setHighlights(scopedHighlights);
        setBookChats(scopedChats);
      }
      void syncImportQueueFromCloud().catch((e) => {
        console.warn("Failed to sync import queue on auth change:", e);
      });
      if (currentUser) {
        // Ensure every signed-in user is registered in `users/{uid}` immediately on sign-in
        if (profileSyncedUidRef.current !== currentUser.uid) {
          profileSyncedUidRef.current = currentUser.uid;
          void upsertCurrentUserProfile(currentUser);
        }

        if (isAdminUser(currentUser)) {
          const localSeen = loadAdminSeenUserIdsLocal(currentUser.uid);
          if (localSeen.length > 0) {
            setAdminSeenUserIds((prev) =>
              sanitizeAdminSeenUserIds([...prev, ...localSeen]),
            );
          }
        } else {
          setRegisteredUsers([]);
          setAdminSeenUserIds([]);
        }

        // Hydrate daily reading goals, 30-day activity, reading session log, and 30-day reading history immediately in parallel on auth resolution
        void syncReadingStatsFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading stats on auth change:", e);
        });
        void syncReadingSessionsFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading sessions on auth change:", e);
        });
        void syncReadingHistoryFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading history on auth change:", e);
        });

        if (activeFilterUidRef.current !== currentUser.uid) {
          activeFilterUidRef.current = currentUser.uid;
          setAvailableNovelsFilters(loadAvailableNovelsFiltersLocal(currentUser.uid));
        }

        if (selectedNovelId) {
          // Load progress (unless user explicitly jumped directly to a bookmark/highlight in this novel)
          const currentVersion =
            novel?.version || bookVersions[selectedNovelId] || "unabridged";
          const cloudProgress = await loadProgressFromCloud(
            currentUser.uid,
            selectedNovelId,
            currentVersion,
          );
          if (
            skipProgressRestoreNovelRef.current !== selectedNovelId &&
            pendingJumpRef.current?.novelId !== selectedNovelId
          ) {
            if (cloudProgress?.lastPosition) {
              setCurrentChapterIndex(cloudProgress.lastPosition.chapterIndex);
              setCurrentSceneIndex(cloudProgress.lastPosition.sceneIndex);
              setCurrentDialogueIndex(cloudProgress.lastPosition.dialogueIndex);
            } else {
              // Check local progress if cloud failed or is empty
              const localProgress = getProgress(selectedNovelId, currentVersion);
              if (localProgress?.lastPosition) {
                setCurrentChapterIndex(localProgress.lastPosition.chapterIndex);
                setCurrentSceneIndex(localProgress.lastPosition.sceneIndex);
                setCurrentDialogueIndex(localProgress.lastPosition.dialogueIndex);
              } else {
                // No progress at all, start at the beginning
                setCurrentChapterIndex(0);
                setCurrentSceneIndex(0);
                setCurrentDialogueIndex(0);
              }
            }
          }

          // Sync bookmarks and highlights
          await syncBookmarksFromCloud(currentUser.uid, selectedNovelId);
          setBookmarks(await getBookmarks(undefined, currentUser.uid));

          await syncHighlightsFromCloud(currentUser.uid, selectedNovelId);
          setHighlights(await getHighlights(undefined, currentUser.uid));

          const syncedChats = await syncBookChatsFromCloud(
            currentUser.uid,
            selectedNovelId,
          );
          setBookChats(syncedChats);

          // Load global settings
          let resolvedCloudThemePref: "dark" | "light" | undefined;
          try {
            const globalSettings = await loadGlobalSettingsFromCloud(
              currentUser.uid,
            );
            if (globalSettings) {
              if (globalSettings.pinnedNovelIds)
                setPinnedNovelIds(globalSettings.pinnedNovelIds);
              if (Array.isArray(globalSettings.currentlyReadingNovelIds)) {
                setCurrentlyReadingNovelIds(globalSettings.currentlyReadingNovelIds);
                setCurrentlyReadingInitialized(true);
              } else if (globalSettings.currentlyReadingInitialized) {
                setCurrentlyReadingInitialized(true);
              }
              if (Array.isArray(globalSettings.currentlyReadingDismissedIds)) {
                setCurrentlyReadingDismissedIds(globalSettings.currentlyReadingDismissedIds);
              }
              if (Array.isArray(globalSettings.pinnedElevenLabsVoices)) {
                replacePinnedElevenLabsVoices(globalSettings.pinnedElevenLabsVoices);
              }
              if (
                globalSettings.elevenLabsVoiceTags &&
                typeof globalSettings.elevenLabsVoiceTags === "object"
              ) {
                replaceElevenLabsVoiceTags(globalSettings.elevenLabsVoiceTags);
              }
              if (
                globalSettings.themePreference === "dark" ||
                globalSettings.themePreference === "light"
              ) {
                resolvedCloudThemePref = globalSettings.themePreference;
                setIsDarkMode(globalSettings.themePreference === "dark");
              } else if (globalSettings.isDarkMode === true) {
                setIsDarkMode(true);
              }
              if (
                globalSettings.typography === "serif" ||
                globalSettings.typography === "sans"
              ) {
                setReaderTypography(globalSettings.typography);
              }
              if (globalSettings.soundscape)
                soundscapeEngine.setSoundscape(globalSettings.soundscape as SoundscapeType);
              if (globalSettings.soundscapeVolume !== undefined)
                soundscapeEngine.setVolume(globalSettings.soundscapeVolume);
              if (globalSettings.availableNovelsFilters) {
                const sanitizedFilters = sanitizeAvailableNovelsFilters(
                  globalSettings.availableNovelsFilters,
                );
                setAvailableNovelsFilters(sanitizedFilters);
                saveAvailableNovelsFiltersLocal(sanitizedFilters, currentUser.uid);
              }
              if (
                isAdminUser(currentUser) &&
                Array.isArray(globalSettings.adminSeenUserIds)
              ) {
                const mergedSeen = sanitizeAdminSeenUserIds([
                  ...loadAdminSeenUserIdsLocal(currentUser.uid),
                  ...globalSettings.adminSeenUserIds,
                ]);
                setAdminSeenUserIds(mergedSeen);
                saveAdminSeenUserIdsLocal(currentUser.uid, mergedSeen);
              }
            }
          } catch (e) {
            console.error("Failed to load global settings:", e);
          } finally {
            setIsGlobalSettingsLoaded(true);
          }

          // Load settings
          const cloudSettings = await loadSettingsFromCloud(
            currentUser.uid,
            selectedNovelId,
          );
          if (cloudSettings) {
            if (cloudSettings.readingSpeed !== undefined)
              setReadingSpeed(cloudSettings.readingSpeed);
            if (cloudSettings.isAudioEnabled !== undefined)
              setIsAudioEnabled(cloudSettings.isAudioEnabled);
            if (cloudSettings.isAutoAdvance !== undefined)
              setIsAutoAdvance(cloudSettings.isAutoAdvance);
            if (cloudSettings.autoAdvanceDelay !== undefined)
              setAutoAdvanceDelay(cloudSettings.autoAdvanceDelay);
            if (cloudSettings.isImmersiveReaderEnabled !== undefined)
              setIsImmersiveReaderEnabled(cloudSettings.isImmersiveReaderEnabled);
            if (cloudSettings.variableNarrationPacing !== undefined)
              setIsVariableNarrationPacing(
                cloudSettings.variableNarrationPacing,
              );
            if (
              resolvedCloudThemePref === undefined &&
              (cloudSettings.themePreference === "dark" ||
                cloudSettings.themePreference === "light")
            ) {
              setIsDarkMode(cloudSettings.themePreference === "dark");
            }
            if (
              cloudSettings.typography === "serif" ||
              cloudSettings.typography === "sans"
            ) {
              setReaderTypography(cloudSettings.typography);
            }
            if (cloudSettings.soundscape)
              soundscapeEngine.setSoundscape(cloudSettings.soundscape as SoundscapeType);
            if (cloudSettings.soundscapeVolume !== undefined)
              soundscapeEngine.setVolume(cloudSettings.soundscapeVolume);
            if (cloudSettings.voiceOverrides !== undefined)
              setVoiceOverrides(
                cloudSettings.voiceOverrides as Record<string, VoiceName>,
              );
            if (cloudSettings.voiceIdOverrides !== undefined)
              setVoiceIdOverrides(cloudSettings.voiceIdOverrides);
          }
        } else {
          // No novel selected, but still logged in - still load global settings
          try {
            const globalSettings = await loadGlobalSettingsFromCloud(
              currentUser.uid,
            );
            if (globalSettings) {
              if (globalSettings.pinnedNovelIds)
                setPinnedNovelIds(globalSettings.pinnedNovelIds);
              if (Array.isArray(globalSettings.currentlyReadingNovelIds)) {
                setCurrentlyReadingNovelIds(globalSettings.currentlyReadingNovelIds);
                setCurrentlyReadingInitialized(true);
              } else if (globalSettings.currentlyReadingInitialized) {
                setCurrentlyReadingInitialized(true);
              }
              if (Array.isArray(globalSettings.currentlyReadingDismissedIds)) {
                setCurrentlyReadingDismissedIds(globalSettings.currentlyReadingDismissedIds);
              }
              if (Array.isArray(globalSettings.pinnedElevenLabsVoices)) {
                replacePinnedElevenLabsVoices(globalSettings.pinnedElevenLabsVoices);
              }
              if (
                globalSettings.elevenLabsVoiceTags &&
                typeof globalSettings.elevenLabsVoiceTags === "object"
              ) {
                replaceElevenLabsVoiceTags(globalSettings.elevenLabsVoiceTags);
              }
              if (
                globalSettings.themePreference === "dark" ||
                globalSettings.themePreference === "light"
              ) {
                setIsDarkMode(globalSettings.themePreference === "dark");
              } else if (globalSettings.isDarkMode === true) {
                setIsDarkMode(true);
              }
              if (
                globalSettings.typography === "serif" ||
                globalSettings.typography === "sans"
              ) {
                setReaderTypography(globalSettings.typography);
              }
              if (globalSettings.soundscape)
                soundscapeEngine.setSoundscape(globalSettings.soundscape as SoundscapeType);
              if (globalSettings.soundscapeVolume !== undefined)
                soundscapeEngine.setVolume(globalSettings.soundscapeVolume);
              if (globalSettings.availableNovelsFilters) {
                const sanitizedFilters = sanitizeAvailableNovelsFilters(
                  globalSettings.availableNovelsFilters,
                );
                setAvailableNovelsFilters(sanitizedFilters);
                saveAvailableNovelsFiltersLocal(sanitizedFilters, currentUser.uid);
              }
              if (
                isAdminUser(currentUser) &&
                Array.isArray(globalSettings.adminSeenUserIds)
              ) {
                const mergedSeen = sanitizeAdminSeenUserIds([
                  ...loadAdminSeenUserIdsLocal(currentUser.uid),
                  ...globalSettings.adminSeenUserIds,
                ]);
                setAdminSeenUserIds(mergedSeen);
                saveAdminSeenUserIdsLocal(currentUser.uid, mergedSeen);
              }
            }
          } catch (e) {
            console.error("Failed to load global settings:", e);
          } finally {
            setIsGlobalSettingsLoaded(true);
          }
        }
      } else {
        setIsGlobalSettingsLoaded(false);
        profileSyncedUidRef.current = null;
        setRegisteredUsers([]);
        setAdminSeenUserIds([]);
        setReadingHistoryTargetUid(null);
        if (activeFilterUidRef.current !== null) {
          activeFilterUidRef.current = null;
          setAvailableNovelsFilters(loadAvailableNovelsFiltersLocal(null));
        }
      }
    });
    return () => unsubscribe();
  }, [selectedNovelId, novel?.version]);

  useEffect(() => {
    void syncNativeStatusBar(isDarkMode);
  }, [isDarkMode]);

  const handleLogin = (anchorEl?: HTMLElement | null) => {
    const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
    if (resolvedAnchor && isAuthModalOpen && authModalAnchorEl === resolvedAnchor) {
      setIsAuthModalOpen(false);
      setAuthModalAnchorEl(null);
      return;
    }
    setAuthModalAnchorEl(resolvedAnchor);
    setAuthModalInitialView("signin");
    setIsAuthModalOpen(true);
  };

  const handleManageAccount = (
    view: "account" | "delete" = "account",
    anchorEl?: HTMLElement | null,
  ) => {
    const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
    if (resolvedAnchor && isAuthModalOpen && authModalAnchorEl === resolvedAnchor) {
      setIsAuthModalOpen(false);
      setAuthModalAnchorEl(null);
      return;
    }
    setAuthModalAnchorEl(resolvedAnchor);
    setAuthModalInitialView(view);
    setIsAuthModalOpen(true);
  };

  useEffect(() => {
    if (selectedNovelId) {
      setBookmarksAnchorEl(null);
      setReadingHistoryAnchorEl(null);
      setAuthModalAnchorEl(null);
    }
  }, [selectedNovelId]);

  const handleLogout = async () => {
    try {
      const previousUid = user?.uid ?? lastCacheUidRef.current;
      lastCacheUidRef.current = null;
      setActiveUserCacheScope(null);
      setBookmarks([]);
      setHighlights([]);
      setBookChats([]);
      await clearSignedInUserCache(previousUid || undefined);
      if (previousUid) {
        clearRecentSearchItems(previousUid);
      }
      await signOutAccount();
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  useEffect(() => {
    if (novel) {
      document.title = `${novel.metadata.title} - A visual novel experience`;
    } else {
      document.title = "Visual Library - Classic Literature Reader";
    }
  }, [novel]);

  useEffect(() => {
    // Only update progress once the reading view has actually opened (!isMenuOpen)
    // and the loaded novel matches the current selection to prevent title-page views
    // or transitions from bumping a book into Most Recent.
    if (
      !isMenuOpen &&
      selectedNovelId &&
      novel &&
      novel.metadata.id === selectedNovelId
    ) {
      const currentVersion =
        novel.version || bookVersions[selectedNovelId] || "unabridged";

      // Safety check: ensure indices are valid for the current novel structure
      const chapter = novel.chapters[currentChapterIndex];
      if (chapter) {
        const scene = chapter.scenes[currentSceneIndex];
        if (scene) {
          updateProgress(
            selectedNovelId,
            currentChapterIndex,
            currentSceneIndex,
            currentDialogueIndex,
            user?.uid || undefined,
            currentVersion,
            novel.chapters,
          );
        }
      }
    }
  }, [
    isMenuOpen,
    selectedNovelId,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    user,
    novel, // Changed from novel?.version to full novel for better stability during switches
    bookVersions,
  ]);

  const notifyReadingSessionLifecycle = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("reading-session-lifecycle"));
    }
  }, []);

  const clearSessionTimeout = useCallback(() => {
    if (sessionTimeoutIdRef.current !== null) {
      window.clearTimeout(sessionTimeoutIdRef.current);
      sessionTimeoutIdRef.current = null;
    }
  }, []);

  const commitActiveReadingTime = useCallback(
    (allowAudioBackgroundCap?: boolean) => {
      const now = Date.now();
      const isVisible =
        typeof document === "undefined" ||
        document.visibilityState === "visible";
      const isNarrating = isAudioNarratingRef.current;
      const isPaused = isReadingPausedRef.current;
      const deadline = pageAdvanceDeadlineMsRef.current;
      const hasAdvancingWindow =
        deadline !== null && (now <= deadline || isNarrating);
      const shouldBeTicking =
        Boolean(selectedNovelId) &&
        Boolean(novel) &&
        !isMenuOpen &&
        !isPaused &&
        (isVisible || isNarrating) &&
        hasAdvancingWindow;
      const maxDeltaMs =
        (allowAudioBackgroundCap ?? isNarrating) ? 3_600_000 : 120_000;

      const session = activeSessionRef.current;
      if (session) {
        if (session.lastActiveTickMs !== null && deadline !== null) {
          const cappedNow = isNarrating ? now : Math.min(now, deadline);
          const deltaMs = Math.min(
            maxDeltaMs,
            Math.max(0, cappedNow - session.lastActiveTickMs),
          );
          session.accumulatedActiveMs += deltaMs;
        }
        session.lastActiveTickMs = shouldBeTicking ? now : null;
      }

      if (lastStatsTickMsRef.current !== null && deadline !== null) {
        const cappedNow = isNarrating ? now : Math.min(now, deadline);
        const statsDeltaMs = Math.min(
          maxDeltaMs,
          Math.max(0, cappedNow - lastStatsTickMsRef.current),
        );
        statsRemainderMsRef.current += statsDeltaMs;
        const wholeSec = Math.floor(statsRemainderMsRef.current / 1000);
        if (wholeSec > 0) {
          statsRemainderMsRef.current -= wholeSec * 1000;
          recordReadingSeconds(wholeSec, user?.uid);
        }
      }
      lastStatsTickMsRef.current = shouldBeTicking ? now : null;
    },
    [selectedNovelId, novel, isMenuOpen, user?.uid],
  );

  const getCurrentNovelSessionSeconds = useCallback(() => {
    const session = activeSessionRef.current;
    if (!session || !selectedNovelId || session.novelId !== selectedNovelId) {
      return 0;
    }
    const now = Date.now();
    const isVisible =
      typeof document === "undefined" ||
      document.visibilityState === "visible";
    const isNarrating = isAudioNarratingRef.current;
    const isPaused = isReadingPausedRef.current;
    const deadline = pageAdvanceDeadlineMsRef.current;
    let activeDeltaMs = 0;
    if (
      !isPaused &&
      session.lastActiveTickMs !== null &&
      (isVisible || isNarrating) &&
      deadline !== null
    ) {
      const cappedNow = isNarrating ? now : Math.min(now, deadline);
      if (cappedNow > session.lastActiveTickMs) {
        activeDeltaMs = Math.min(
          isNarrating ? 3_600_000 : 120_000,
          cappedNow - session.lastActiveTickMs,
        );
      }
    }
    return Math.max(
      0,
      Math.floor((session.accumulatedActiveMs + activeDeltaMs) / 1000),
    );
  }, [selectedNovelId]);

  const finalizeActiveReadingSession = useCallback(
    (
      showPopup: boolean = true,
      options?: { endedAtOverride?: number; timedOut?: boolean },
    ) => {
      const session = activeSessionRef.current;
      if (!session) return;
      commitActiveReadingTime();
      clearSessionTimeout();
      activeSessionRef.current = null;
      lastStatsTickMsRef.current = null;
      statsRemainderMsRef.current = 0;
      pageAdvanceDeadlineMsRef.current = null;
      sessionTimedOutRef.current = Boolean(options?.timedOut);

      const durationSeconds = Math.max(
        0,
        Math.floor(session.accumulatedActiveMs / 1000),
      );

      if (durationSeconds > MIN_SAVED_SESSION_SECONDS) {
        const now = Date.now();
        const endedAt = Math.max(
          session.startedAtMs,
          options?.endedAtOverride !== undefined
            ? Math.min(now, options.endedAtOverride)
            : now,
        );
        const recorded = recordReadingSession(
          {
            novelId: session.novelId,
            novelTitle: session.novelTitle,
            novelAuthor: session.novelAuthor,
            version: session.version,
            wordsRead: session.wordsRead,
            passagesRead: session.passagesRead,
            durationSeconds,
            startedAt: session.startedAtMs,
            endedAt,
            chapterTitle: session.chapterTitle,
            sceneTitle: session.sceneTitle,
          },
          user?.uid,
        );

        if (recorded && showPopup) {
          setCompletedSessionSummary({
            id: recorded.id,
            novelId: session.novelId,
            novelTitle: session.novelTitle,
            novelAuthor: session.novelAuthor,
            version: session.version,
            wordsRead: session.wordsRead,
            passagesRead: session.passagesRead,
            durationSeconds,
            endedAt,
          });
        }
      }

      notifyReadingSessionLifecycle();
    },
    [
      clearSessionTimeout,
      commitActiveReadingTime,
      notifyReadingSessionLifecycle,
      user?.uid,
    ],
  );

  const scheduleSessionTimeout = useCallback(() => {
    clearSessionTimeout();
    const deadline = pageAdvanceDeadlineMsRef.current;
    if (
      !activeSessionRef.current ||
      deadline === null ||
      isMenuOpen ||
      !selectedNovelId ||
      !novel ||
      isAudioNarratingRef.current
    ) {
      return;
    }
    const delayMs = Math.max(50, deadline - Date.now() + 50);
    sessionTimeoutIdRef.current = window.setTimeout(() => {
      sessionTimeoutIdRef.current = null;
      const activeDeadline = pageAdvanceDeadlineMsRef.current;
      if (
        activeSessionRef.current &&
        activeDeadline !== null &&
        Date.now() >= activeDeadline &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: activeDeadline,
          timedOut: true,
        });
      }
    }, delayMs);
  }, [
    clearSessionTimeout,
    finalizeActiveReadingSession,
    isMenuOpen,
    novel,
    selectedNovelId,
  ]);

  const flushActiveReadingTime = useCallback(
    (allowAudioBackgroundCap?: boolean) => {
      const deadline = pageAdvanceDeadlineMsRef.current;
      const effectiveNarrating =
        allowAudioBackgroundCap ?? isAudioNarratingRef.current;
      if (
        activeSessionRef.current &&
        deadline !== null &&
        Date.now() > deadline &&
        !effectiveNarrating
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: deadline,
          timedOut: true,
        });
        return;
      }
      commitActiveReadingTime(allowAudioBackgroundCap);
    },
    [commitActiveReadingTime, finalizeActiveReadingSession],
  );

  // Persist any active reading session to the session log if the tab/window closes
  useEffect(() => {
    const handlePageHide = () => {
      if (activeSessionRef.current) {
        finalizeActiveReadingSession(false);
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [finalizeActiveReadingSession]);

  // Finalize the active reading session when exiting the reader or switching novels
  useEffect(() => {
    if (isMenuOpen || !selectedNovelId) {
      sessionTimedOutRef.current = false;
    }
    const session = activeSessionRef.current;
    if (!session) return;
    if (
      isMenuOpen ||
      !selectedNovelId ||
      session.novelId !== selectedNovelId
    ) {
      finalizeActiveReadingSession(false);
    }
  }, [isMenuOpen, selectedNovelId, finalizeActiveReadingSession]);

  const computePageAdvanceGraceMs = useCallback((text?: string) => {
    const words = text ? countWords(text) : 0;
    return Math.min(120_000, Math.max(45_000, words * 500));
  }, []);

  const markReadingPageAdvanced = useCallback(
    (
      locationKey: string,
      text?: string,
      locationMeta?: {
        chapterTitle?: string;
        sceneTitle?: string;
        forceStart?: boolean;
      },
    ) => {
      if (
        isMenuOpen ||
        !selectedNovelId ||
        !novel ||
        novel.metadata.id !== selectedNovelId
      ) {
        return;
      }

      const now = Date.now();
      const expiredDeadline = pageAdvanceDeadlineMsRef.current;
      if (
        activeSessionRef.current &&
        expiredDeadline !== null &&
        now > expiredDeadline &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: expiredDeadline,
          timedOut: true,
        });
      }

      let session = activeSessionRef.current;
      if (!session) {
        const currentVersion =
          novel.version || bookVersions[selectedNovelId] || "unabridged";
        setCompletedSessionSummary(null);
        sessionTimedOutRef.current = false;
        session = {
          novelId: selectedNovelId,
          novelTitle: novel.metadata.title,
          novelAuthor: novel.metadata.author,
          version: currentVersion,
          startedAtMs: now,
          accumulatedActiveMs: 0,
          lastActiveTickMs: null,
          lastLocationKey: locationKey,
          visitedKeys: new Set<string>(),
          wordsRead: 0,
          passagesRead: 0,
          chapterTitle: locationMeta?.chapterTitle,
          sceneTitle: locationMeta?.sceneTitle,
        };
        activeSessionRef.current = session;
      } else {
        if (
          !locationMeta?.forceStart &&
          session.lastLocationKey === locationKey &&
          pageAdvanceDeadlineMsRef.current !== null
        ) {
          return;
        }
        commitActiveReadingTime();
        session.lastLocationKey = locationKey;
        if (locationMeta?.chapterTitle) {
          session.chapterTitle = locationMeta.chapterTitle;
        }
        if (locationMeta?.sceneTitle) {
          session.sceneTitle = locationMeta.sceneTitle;
        }
      }

      if (text && !session.visitedKeys.has(locationKey)) {
        session.visitedKeys.add(locationKey);
        const passageWords = countWords(text);
        session.wordsRead += passageWords;
        if (passageWords > 0) {
          session.passagesRead += 1;
        }
      }

      pageAdvanceDeadlineMsRef.current =
        now + computePageAdvanceGraceMs(text);

      const isVisible =
        typeof document === "undefined" ||
        document.visibilityState === "visible";
      if (!isReadingPausedRef.current && (isVisible || isAudioNarratingRef.current)) {
        session.lastActiveTickMs = now;
        lastStatsTickMsRef.current = now;
      }
      if (!isReadingPausedRef.current) {
        scheduleSessionTimeout();
      }
      notifyReadingSessionLifecycle();
    },
    [
      bookVersions,
      commitActiveReadingTime,
      computePageAdvanceGraceMs,
      finalizeActiveReadingSession,
      isMenuOpen,
      notifyReadingSessionLifecycle,
      novel,
      scheduleSessionTimeout,
      selectedNovelId,
    ],
  );

  // Record daily dialogues and words read (plus per-session metrics) when actively reading a dialogue
  useEffect(() => {
    if (
      !isMenuOpen &&
      selectedNovelId &&
      novel &&
      novel.metadata.id === selectedNovelId
    ) {
      const currentVersion =
        novel.version || bookVersions[selectedNovelId] || "unabridged";
      const chapter = novel.chapters[currentChapterIndex];
      const scene = chapter?.scenes[currentSceneIndex];
      const dialogue = scene?.dialogue?.[currentDialogueIndex];
      const sessionVisitKey = `${selectedNovelId}:${currentVersion}:${currentChapterIndex}:${currentSceneIndex}:${currentDialogueIndex}`;

      if (
        activeSessionRef.current &&
        activeSessionRef.current.novelId !== selectedNovelId
      ) {
        finalizeActiveReadingSession(false);
        sessionTimedOutRef.current = false;
      } else if (
        activeSessionRef.current &&
        pageAdvanceDeadlineMsRef.current !== null &&
        Date.now() > pageAdvanceDeadlineMsRef.current &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: pageAdvanceDeadlineMsRef.current,
          timedOut: true,
        });
      }

      if (!activeSessionRef.current) {
        if (sessionTimedOutRef.current) {
          markReadingPageAdvanced(sessionVisitKey, dialogue?.text, {
            chapterTitle: chapter?.title,
            sceneTitle: scene?.title,
            forceStart: true,
          });
        } else {
          setCompletedSessionSummary(null);
          const now = Date.now();
          clearSessionTimeout();
          pageAdvanceDeadlineMsRef.current = null;
          lastStatsTickMsRef.current = null;
          activeSessionRef.current = {
            novelId: selectedNovelId,
            novelTitle: novel.metadata.title,
            novelAuthor: novel.metadata.author,
            version: currentVersion,
            startedAtMs: now,
            accumulatedActiveMs: 0,
            lastActiveTickMs: null,
            lastLocationKey: sessionVisitKey,
            visitedKeys: new Set<string>(),
            wordsRead: 0,
            passagesRead: 0,
            chapterTitle: chapter?.title,
            sceneTitle: scene?.title,
          };
        }
      } else if (activeSessionRef.current.lastLocationKey !== sessionVisitKey) {
        markReadingPageAdvanced(sessionVisitKey, dialogue?.text, {
          chapterTitle: chapter?.title,
          sceneTitle: scene?.title,
        });
      } else {
        activeSessionRef.current.novelTitle = novel.metadata.title;
        activeSessionRef.current.novelAuthor = novel.metadata.author;
        activeSessionRef.current.version = currentVersion;
        if (chapter?.title) {
          activeSessionRef.current.chapterTitle = chapter.title;
        }
        if (scene?.title) {
          activeSessionRef.current.sceneTitle = scene.title;
        }
      }

      if (dialogue?.text) {
        recordDialogueRead({
          novelId: selectedNovelId,
          version: currentVersion,
          chapterIndex: currentChapterIndex,
          sceneIndex: currentSceneIndex,
          dialogueIndex: currentDialogueIndex,
          text: dialogue.text,
          uid: user?.uid || undefined,
        });
        const speakerName = dialogue.characterId
          ? novel.characters?.[dialogue.characterId]?.name
          : undefined;
        recordReadingHistoryDialogue({
          novelId: selectedNovelId,
          novelTitle: novel.metadata.title,
          novelAuthor: novel.metadata.author,
          version: currentVersion,
          chapterIndex: currentChapterIndex,
          sceneIndex: currentSceneIndex,
          dialogueIndex: currentDialogueIndex,
          chapterTitle: chapter?.title,
          sceneTitle: scene?.title,
          characterId: dialogue.characterId,
          speakerName,
          text: dialogue.text,
          uid: user?.uid || undefined,
        });

        if (
          activeSessionRef.current &&
          !activeSessionRef.current.visitedKeys.has(sessionVisitKey)
        ) {
          activeSessionRef.current.visitedKeys.add(sessionVisitKey);
          const passageWords = countWords(dialogue.text);
          activeSessionRef.current.wordsRead += passageWords;
          if (passageWords > 0) {
            activeSessionRef.current.passagesRead += 1;
          }
        }
      }
    }
  }, [
    isMenuOpen,
    selectedNovelId,
    novel,
    bookVersions,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    user?.uid,
    clearSessionTimeout,
    finalizeActiveReadingSession,
    markReadingPageAdvanced,
  ]);

  // Active reading time tracking (handles both visible reading and background audio narration) is initialized below once audio state is declared.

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

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const currentNovelHighlightsAndBookmarksCount = useMemo(() => {
    if (!selectedNovelId) return 0;
    return (
      highlights.filter((h) => h.novelId === selectedNovelId).length +
      bookmarks.filter((b) => b.novelId === selectedNovelId).length
    );
  }, [highlights, bookmarks, selectedNovelId]);
  const [bookChats, setBookChats] = useState<BookChatSession[]>([]);
  const [copiedHighlightId, setCopiedHighlightId] = useState<string | null>(null);
  const [isAudioEnabled, setIsAudioEnabled] = useState(() => {
    const saved = localStorage.getItem("isAudioEnabled");
    return saved !== null ? saved === "true" : true;
  });
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [isElevenLabsActive, setIsElevenLabsActive] = useState(false);
  const [isCacheActive, setIsCacheActive] = useState(false);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isAutoAdvancePending, setIsAutoAdvancePending] = useState(false);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const [isAudioPaused, setIsAudioPaused] = useState(false);
  const readerViewModeRef = useRef<"visual" | "stacked">("stacked");
  const scrollAudioPrefetchTimerRef = useRef<number | null>(null);
  const [isImmersiveReaderEnabled, setIsImmersiveReaderEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("isImmersiveReaderEnabled");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });
  const [isVariableNarrationPacing, setIsVariableNarrationPacing] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("isVariableNarrationPacing");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });
  const [readerTypography, setReaderTypography] = useState<"serif" | "sans">(() => {
    try {
      const saved = localStorage.getItem("readerTypography");
      return saved === "sans" ? "sans" : "serif";
    } catch {
      return "serif";
    }
  });
  const [isVisualSilentPlaying, setIsVisualSilentPlaying] = useState(false);
  const [isScenePaused, setIsScenePaused] = useState(false);
  const [isManualPaused, setIsManualPaused] = useState(false);
  const isReadingPaused = Boolean(
    isAudioPaused || isManualPaused || isScenePaused,
  );
  isReadingPausedRef.current = isReadingPaused;
  const isAudioNarrating =
    !isMenuOpen &&
    Boolean(selectedNovelId) &&
    Boolean(novel) &&
    (isAudioPlaying || isAutoAdvancePending) &&
    !isAudioPaused &&
    !isReadingPaused;

  // Pause and resume the one-time session goal countdown whenever reading is paused/resumed
  useEffect(() => {
    if (isReadingPaused) {
      pauseSessionGoalForReadingPause();
    } else {
      resumeSessionGoalFromReadingPause();
    }
  }, [isReadingPaused]);

  // Track active reading time (seconds) only while reading is unpaused and active (visible or narrating)
  useEffect(() => {
    const wasNarrating = prevIsAudioNarratingRef.current;
    prevIsAudioNarratingRef.current = isAudioNarrating;
    isAudioNarratingRef.current = isAudioNarrating;
    isReadingPausedRef.current = isReadingPaused;

    if (!selectedNovelId || !novel || isMenuOpen) {
      lastStatsTickMsRef.current = null;
      clearSessionTimeout();
      return;
    }

    if (isReadingPaused) {
      // Immediately freeze active reading timers when reading is paused
      flushActiveReadingTime();
      clearSessionTimeout();
      notifyReadingSessionLifecycle();
      return;
    }

    const isReaderActive = () =>
      document.visibilityState === "visible" || isAudioNarratingRef.current;

    const now = Date.now();
    const meta = currentLocationMetaRef.current;

    if (isAudioNarrating || isVisualSilentPlaying) {
      if (
        !activeSessionRef.current ||
        pageAdvanceDeadlineMsRef.current === null ||
        (now > pageAdvanceDeadlineMsRef.current && !wasNarrating)
      ) {
        if (meta) {
          markReadingPageAdvanced(meta.locationKey, meta.text, {
            chapterTitle: meta.chapterTitle,
            sceneTitle: meta.sceneTitle,
            forceStart: true,
          });
        }
      }
      if (isAudioNarrating) {
        clearSessionTimeout();
      }
    } else if (wasNarrating && activeSessionRef.current) {
      pageAdvanceDeadlineMsRef.current =
        now + computePageAdvanceGraceMs(currentDialogueTextRef.current);
      scheduleSessionTimeout();
    } else if (
      activeSessionRef.current &&
      pageAdvanceDeadlineMsRef.current !== null &&
      now > pageAdvanceDeadlineMsRef.current
    ) {
      // If resuming from a pause whose deadline elapsed while paused, refresh the window cleanly
      pageAdvanceDeadlineMsRef.current =
        now + computePageAdvanceGraceMs(currentDialogueTextRef.current);
    }

    const deadline = pageAdvanceDeadlineMsRef.current;
    const hasAdvancingWindow =
      deadline !== null && (now <= deadline || isAudioNarratingRef.current);

    if (isReaderActive() && hasAdvancingWindow) {
      if (
        activeSessionRef.current &&
        activeSessionRef.current.lastActiveTickMs === null
      ) {
        activeSessionRef.current.lastActiveTickMs = now;
      }
      if (lastStatsTickMsRef.current === null) {
        lastStatsTickMsRef.current = now;
      }
      notifyReadingSessionLifecycle();
    } else {
      flushActiveReadingTime();
    }

    if (!isAudioNarrating) {
      scheduleSessionTimeout();
    }

    const handleVisibilityOrFocus = () => {
      flushActiveReadingTime();
      if (!isAudioNarratingRef.current && !isReadingPausedRef.current) {
        scheduleSessionTimeout();
      }
    };

    const intervalId = setInterval(() => {
      if (pageAdvanceDeadlineMsRef.current !== null && !isReadingPausedRef.current) {
        flushActiveReadingTime();
      }
    }, 5000);

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    return () => {
      flushActiveReadingTime(isAudioNarrating);
      clearSessionTimeout();
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [
    selectedNovelId,
    novel,
    isMenuOpen,
    isReadingPaused,
    isAudioNarrating,
    isVisualSilentPlaying,
    user?.uid,
    clearSessionTimeout,
    computePageAdvanceGraceMs,
    finalizeActiveReadingSession,
    flushActiveReadingTime,
    markReadingPageAdvanced,
    notifyReadingSessionLifecycle,
    scheduleSessionTimeout,
  ]);
  const [readingSpeed, setReadingSpeed] = useState(() => {
    const saved = localStorage.getItem("readingSpeed");
    return saved ? parseFloat(saved) : 1.0;
  });

  const [isRegenerateModalOpen, setIsRegenerateModalOpen] = useState(false);
  const [spritePromptAddition, setSpritePromptAddition] = useState("");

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
  const [isAutoAdvance, setIsAutoAdvance] = useState(() => {
    const saved = localStorage.getItem("isAutoAdvance");
    return saved !== null ? saved === "true" : false;
  });
  const [autoAdvanceDelay, setAutoAdvanceDelay] = useState(() => {
    const saved = localStorage.getItem("autoAdvanceDelay");
    const parsed = saved !== null ? parseFloat(saved) : NaN;
    return !Number.isNaN(parsed) ? parsed : 0;
  });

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<
    { chapter: number; scene: number; dialogue: number }[]
  >([]);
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
    const meta =
      (novel?.metadata?.id === id ? novel.metadata : undefined) ||
      allMetadata.find((m) => m.id === id) ||
      NOVELS_METADATA.find((m) => m.id === id);
    return meta ? resolveCoverImage(meta, id) : "";
  }, [novel, selectedNovelId, allMetadata, globalChapterImageOverrides]);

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

  const isAdmin = useMemo(() => isAdminUser(user), [user]);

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

  const applyRegisteredUsersIfChanged = useCallback(
    (list: Awaited<ReturnType<typeof listRegisteredUsers>>) => {
      setRegisteredUsers((prev) => {
        if (prev.length === list.length && JSON.stringify(prev) === JSON.stringify(list)) {
          return prev;
        }
        return list;
      });
    },
    [],
  );

  const refreshRegisteredUsers = useCallback(async () => {
    if (!isAdminUser(user)) return;
    lastAdminUsersFetchAtRef.current = Date.now();
    const list = await listRegisteredUsers();
    applyRegisteredUsersIfChanged(list);
  }, [user, applyRegisteredUsersIfChanged]);

  // Admin-only polling for registered users (uses getDocs, never onSnapshot)
  useEffect(() => {
    if (!isAdmin || !user || !isGlobalSettingsLoaded) return;

    let cancelled = false;
    const runFetch = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      lastAdminUsersFetchAtRef.current = Date.now();
      const list = await listRegisteredUsers();
      if (!cancelled) {
        applyRegisteredUsersIfChanged(list);
      }
    };

    void runFetch();
    const intervalId = window.setInterval(() => {
      void runFetch();
    }, 45_000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        if (Date.now() - lastAdminUsersFetchAtRef.current >= 15_000) {
          void runFetch();
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [isAdmin, user, isGlobalSettingsLoaded]);

  const newDetectedUsers = useMemo(() => {
    if (!isAdmin || !user || !isGlobalSettingsLoaded) return [];
    const seenSet = new Set(adminSeenUserIds);
    return registeredUsers.filter(
      (u) => u.uid !== user.uid && !seenSet.has(u.uid),
    );
  }, [isAdmin, user, isGlobalSettingsLoaded, registeredUsers, adminSeenUserIds]);

  const acknowledgeAdminUsers = useCallback(
    (uidsToAck: string[]) => {
      if (!user || !isAdmin || uidsToAck.length === 0) return;
      setAdminSeenUserIds((prev) => {
        const merged = sanitizeAdminSeenUserIds([...prev, ...uidsToAck]);
        saveAdminSeenUserIdsLocal(user.uid, merged);
        return merged;
      });
    },
    [user, isAdmin],
  );

  const handleDismissNewUserAlert = useCallback(() => {
    acknowledgeAdminUsers(newDetectedUsers.map((u) => u.uid));
  }, [acknowledgeAdminUsers, newDetectedUsers]);

  const handleViewNewUserHistory = useCallback(
    (targetUid: string) => {
      acknowledgeAdminUsers([targetUid]);
      setReadingHistoryTargetUid(targetUid);
      setReadingHistoryInitialScope("all");
      setIsReadingHistoryOpen(true);
    },
    [acknowledgeAdminUsers],
  );

  useEffect(() => {
    if (user && isGlobalSettingsLoaded) {
      syncGlobalSettingsToCloud(user.uid, {
        pinnedNovelIds,
        currentlyReadingNovelIds: currentlyReadingNovelIds.slice(0, 50),
        currentlyReadingDismissedIds: currentlyReadingDismissedIds.slice(0, 50),
        currentlyReadingInitialized,
        pinnedElevenLabsVoices: pinnedElevenLabsVoices.slice(0, 50),
        elevenLabsVoiceTags,
        typography: readerTypography,
        isDarkMode,
        themePreference: isDarkMode ? "dark" : "light",
        soundscape: ambientSoundscape,
        soundscapeVolume: ambientVolume,
        availableNovelsFilters,
        ...(isAdmin ? { adminSeenUserIds } : {}),
      });
    }
  }, [
    user,
    isAdmin,
    pinnedNovelIds,
    currentlyReadingNovelIds,
    currentlyReadingDismissedIds,
    currentlyReadingInitialized,
    pinnedElevenLabsVoices,
    elevenLabsVoiceTags,
    readerTypography,
    isDarkMode,
    isGlobalSettingsLoaded,
    ambientSoundscape,
    ambientVolume,
    availableNovelsFilters,
    adminSeenUserIds,
  ]);

  // Debounced settings sync to prevent Firestore quota exhaustion
  useEffect(() => {
    if (!user || !selectedNovelId) return;

    const timeoutId = setTimeout(() => {
      const settings: UserSettings = {
        novelId: selectedNovelId,
        readingSpeed,
        isAudioEnabled,
        isAutoAdvance,
        autoAdvanceDelay,
        isImmersiveReaderEnabled,
        variableNarrationPacing: isVariableNarrationPacing,
        typography: readerTypography,
        isDarkMode,
        themePreference: isDarkMode ? "dark" : "light",
        soundscape: ambientSoundscape,
        soundscapeVolume: ambientVolume,
        voiceOverrides,
        voiceIdOverrides,
      };

      if (!isFirestoreQuotaExceeded) {
        syncSettingsToCloud(user.uid, selectedNovelId, settings);
      }
    }, 2000); // 2 second debounce

    return () => clearTimeout(timeoutId);
  }, [
    user,
    readingSpeed,
    isAudioEnabled,
    isAutoAdvance,
    autoAdvanceDelay,
    isImmersiveReaderEnabled,
    isVariableNarrationPacing,
    readerTypography,
    isDarkMode,
    ambientSoundscape,
    ambientVolume,
    voiceOverrides,
    voiceIdOverrides,
    selectedNovelId,
  ]);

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
  const [isSpriteHistoryOpen, setIsSpriteHistoryOpen] = useState(false);
  const [isImageGeneratorOpen, setIsImageGeneratorOpen] = useState(false);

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
                  if (typeof v === "string" && !v.includes("_hist_")) {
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
                if (!filename.includes("_hist_")) {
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
  const currentDialogueTextRef = useRef<string>("");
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
  currentLocationMetaRef.current =
    selectedNovelId && novel
      ? {
          locationKey: `${selectedNovelId}:${novel.version || bookVersions[selectedNovelId] || "unabridged"}:${currentChapterIndex}:${currentSceneIndex}:${currentDialogueIndex}`,
          text: currentDialogue?.text,
          chapterTitle: currentChapter?.title,
          sceneTitle: currentScene?.title,
        }
      : null;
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
    setIsManualPaused(false);
    setCurrentChapterIndex(cIdx);
    setCurrentSceneIndex(sIdx);
    setCurrentDialogueIndex(dIdx);
    setJumpRequestNonce((n) => n + 1);
    setHistory([]);
    setIsQuickJumpOpen(false);
    setIsChapterMenuOpen(false);
    setIsTopChapterMenuOpen(false);
    setIsTopSceneMenuOpen(false);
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

  const handleToggleSearchSectionBookmark = async (
    target: LibrarySectionBookmarkTarget,
  ) => {
    const bookmarkSceneIndex = target.kind === "chapter" ? 0 : target.sceneIndex;
    const lockKey = `${target.novelId}:${target.version}:${target.chapterIndex}:${bookmarkSceneIndex}`;
    if (pendingChapterBookmarkKeysRef.current.has(lockKey)) return;
    pendingChapterBookmarkKeysRef.current.add(lockKey);

    try {
      const existing = bookmarks.find(
        (b) =>
          b.novelId === target.novelId &&
          (!b.version || b.version === target.version) &&
          b.chapterIndex === target.chapterIndex &&
          b.sceneIndex === bookmarkSceneIndex &&
          b.dialogueIndex === 0,
      );

      if (existing) {
        await handleDeleteBookmark(existing);
        setErrorMessage(
          target.kind === "chapter"
            ? "Chapter bookmark removed"
            : "Scene bookmark removed",
        );
        setTimeout(() => setErrorMessage(null), 2000);
        return;
      }

      const activeLoadedVersion: BookVersion | null =
        selectedNovelId === target.novelId && novel
          ? novel.version || bookVersions[selectedNovelId] || "unabridged"
          : null;
      const loadedNovel =
        activeLoadedVersion === target.version && novel
          ? novel
          : getCachedNovelData(target.novelId, target.version);

      const targetChap = loadedNovel?.chapters?.[target.chapterIndex];
      const targetSc = targetChap?.scenes?.[bookmarkSceneIndex];
      const targetLine = targetSc?.dialogue?.[0];

      const chapterTitle = (
        targetChap?.title ||
        target.chapterTitle ||
        `Chapter ${target.chapterNumber}`
      ).trim();
      const sceneTitle = (
        targetSc?.title ||
        (target.kind === "scene" ? target.sceneTitle : chapterTitle)
      ).trim();

      const rawLineText = targetLine?.text?.trim() || "";
      let preview = "";
      if (rawLineText) {
        preview =
          rawLineText.length > 140
            ? rawLineText.substring(0, 140) + "..."
            : rawLineText;
      } else if (target.kind === "chapter") {
        preview = /^chapter\b/i.test(chapterTitle)
          ? chapterTitle
          : `Chapter ${target.chapterNumber}: ${chapterTitle}`;
      } else {
        preview = sceneTitle || chapterTitle;
      }

      const newBookmark: Bookmark = {
        id: crypto.randomUUID(),
        novelId: target.novelId,
        version: target.version,
        chapterIndex: target.chapterIndex,
        sceneIndex: bookmarkSceneIndex,
        dialogueIndex: 0,
        timestamp: Date.now(),
        chapterTitle,
        sceneTitle,
        previewText: preview,
        uid: user?.uid,
      };
      const saved = await saveBookmark(newBookmark, user?.uid);
      setBookmarks((prev) => [saved, ...prev]);
      setErrorMessage(
        target.kind === "chapter" ? "Chapter bookmarked!" : "Scene bookmarked!",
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

  const handleLoadBookmark = (bookmark: Bookmark) => {
    lastActionTime.current = Date.now();
    const trimmedPreview = (bookmark.previewText || "").trim();
    const chapterTitleTrimmed = (bookmark.chapterTitle || "").trim();
    const sceneTitleTrimmed = (bookmark.sceneTitle || "").trim();
    const isSectionTitlePreview =
      bookmark.dialogueIndex === 0 &&
      Boolean(trimmedPreview) &&
      (trimmedPreview === chapterTitleTrimmed ||
        trimmedPreview === sceneTitleTrimmed ||
        (Boolean(chapterTitleTrimmed) &&
          /^chapter\s+\d+:\s+/i.test(trimmedPreview) &&
          trimmedPreview.replace(/^chapter\s+\d+:\s+/i, "") === chapterTitleTrimmed));
    void jumpToSavedLocation({
      novelId: bookmark.novelId,
      version: bookmark.version,
      chapterIndex: bookmark.chapterIndex,
      sceneIndex: bookmark.sceneIndex,
      dialogueIndex: bookmark.dialogueIndex,
      chapterTitle: bookmark.chapterTitle,
      sceneTitle: bookmark.sceneTitle,
      matchText: isSectionTitlePreview ? undefined : bookmark.previewText,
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
    void getLocalVocabCountSummary(selectedNovelId, activeBookVersion)
      .then((summary) => {
        if (!cancelled) {
          setVocabSummary(summary);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedNovelId, activeBookVersion, isMenuOpen]);

  useEffect(() => {
    if (!novel || !selectedNovelId) {
      setReaderVocabEntries([]);
      return;
    }
    let cancelled = false;
    void loadReaderVocabEntries(novel, activeBookVersion, user?.uid)
      .then((entries) => {
        if (!cancelled) {
          setReaderVocabEntries(entries);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novel, selectedNovelId, activeBookVersion, user?.uid]);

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

        await uploadMetadata(assignmentsKey, data);
        console.log(
          `[AssetManager] Persisted sprite assignment for ${charId} to assignments.json`,
        );
      } catch (err) {
        console.warn("Failed to persist sprite assignment:", err);
      }

      // Bump version to force global UI refresh
      setAssetVersion(Date.now());
    },
    [selectedNovelId, assetFilter],
  );

  const generateSprite = async (
    charId: string,
    force = false,
    additionalPrompt = "",
  ) => {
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
          if (s3Res.ok) {
            const s3Data = await s3Res.json();
            finalUrl = s3Data.url;
          }
        } catch (s3Error) {
          console.error("Failed to save sprite to S3:", s3Error);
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

        // Save history to S3
        try {
          await uploadMetadata(
            `novels/${selectedNovelId}/sprites/${charId}_history.json`,
            newHistory,
          );
        } catch (historyS3Error) {
          console.error("Failed to save history to S3:", historyS3Error);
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

      // If local history is empty, try S3
      if (history.length === 0) {
        try {
          console.log(
            `Checking S3 history for ${charId} in novel ${effectNovelId}`,
          );
          const res = await fetch(
            `/api/s3/exists?key=novels/${effectNovelId}/sprites/${charId}_history.json`,
          );
          const data = await res.json();
          if (data.exists) {
            const historyRes = await fetch(data.url);
            if (historyRes.ok) {
              const s3History = await historyRes.json();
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
          console.error("Failed to load history from S3:", e);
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

        // 3. Check S3 (shared/persistent)
        try {
          console.log(
            `Checking S3 for sprite: ${charId} (Novel: ${effectNovelId})`,
          );
          const response = await fetch(
            `/api/s3/exists?key=novels/${effectNovelId}/sprites/${charId}.jpg`,
          );
          if (cancelled || selectedNovelIdRef.current !== effectNovelId) return;

          const data = await response.json();
          if (data.exists) {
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

        if (cancelled || selectedNovelIdRef.current !== effectNovelId) return;

        // 4. Generate if not found anywhere
        if (!generatedSpritesRef.current[charId] && !isGeneratingRef.current[charId]) {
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
  }, [currentCharacter?.id, selectedNovelId]);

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
    setIsAudioPlaying(false);
    setIsAudioPaused(false);
    setErrorMessage(null);
    try {
      const voiceOverride = currentCharacter?.id
        ? voiceOverrides[currentCharacter.id]
        : voiceOverrides["narrator"];
      const customVoiceId = currentCharacter?.id
        ? voiceIdOverrides[currentCharacter.id] || currentCharacter.voiceId
        : voiceIdOverrides["narrator"];
      const nextDialogueInScene =
        currentScene?.dialogue?.[currentDialogueIndex + 1];
      const passageCadenceInput = {
        text: currentDialogue.text,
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
        currentDialogue.text,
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
        return;
      }

      if (speechResult.audio) {
        setIsAudioLoading(false);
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
        setIsAutoAdvancePending(false);
      }
    } catch (error: any) {
      clearLoadingTimer();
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
        setIsElevenLabsActive(false);
        setIsCacheActive(false);
      }
    }
  };

  const pendingAutoplayRetryRef = useRef(false);
  const handlePlayAudioRef = useRef(handlePlayAudio);
  handlePlayAudioRef.current = handlePlayAudio;

  useEffect(() => {
    const retryIfBlocked = () => {
      if (!pendingAutoplayRetryRef.current) return;
      pendingAutoplayRetryRef.current = false;
      void unlockAudio();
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

  const toggleAudioPlayback = useCallback(() => {
    if (!isAudioEnabled) {
      if (readerViewMode === "visual" && currentDialogue) {
        setIsVisualSilentPlaying((prev) => {
          const next = !prev;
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
      setIsManualPaused(false);
      if (!resumed) {
        // Paused during an inter-dialogue beat after the previous track finished:
        // seamlessly continue to the next passage (or replay if not auto-advancing).
        if (isAutoAdvanceRef.current) {
          nextDialogueRef.current({ fromAutoAdvance: true });
        } else if (currentDialogue && !isAudioLoading) {
          void handlePlayAudioRef.current();
        }
      }
    } else if (isAudioPlaying || isAutoAdvancePending || isAudioLoading) {
      clearPendingAutoAdvance();
      if (isAudioLoading && !isAudioPlaying && !isAutoAdvancePending) {
        audioRequestIdRef.current += 1;
        setIsAudioLoading(false);
        setIsAudioPaused(false);
        setIsManualPaused(true);
      } else {
        if (isAudioLoading) {
          audioRequestIdRef.current += 1;
          setIsAudioLoading(false);
        }
        if (isAudioPlaying) {
          pauseAudio();
        }
        setIsAudioPaused(true);
        setIsManualPaused(true);
      }
    } else if (currentDialogue && !isAudioLoading) {
      unlockAudio();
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
    clearPendingAutoAdvance,
  ]);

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
        const voiceKey = charObj?.id || "narrator";
        const voiceOverride = voiceOverrides[voiceKey];
        const customVoiceId = voiceIdOverrides[voiceKey] || charObj?.voiceId;
        const effectiveSpeed = computeEffectiveNarrationSpeed({
          text: dialogue.text,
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
          dialogue.text,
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
          options,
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

        if (readerViewMode !== "stacked") {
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

  const returnToLandingPage = () => {
    handleStopAudio();
    pendingJumpRef.current = null;
    skipProgressRestoreNovelRef.current = null;
    setIsMenuOpen(true);
    setSelectedNovelId(null);
  };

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
    if (isTopChapterMenuOpen || isTopSceneMenuOpen) {
      setIsTopChapterMenuOpen(false);
      setIsTopSceneMenuOpen(false);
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
        if (isTopChapterMenuOpen || isTopSceneMenuOpen) {
          e.preventDefault();
          setIsTopChapterMenuOpen(false);
          setIsTopSceneMenuOpen(false);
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
    isTopChapterMenuOpen,
    isTopSceneMenuOpen,
    isCharLoreOpen,
    selectedText,
    clearAllTextSelection,
    novel,
  ]);

  // Auto-scroll to selected items when menus open
  useEffect(() => {
    if (isTopChapterMenuOpen) {
      setTimeout(() => {
        const selected = document.querySelector(".top-chapter-selected");
        // Prevent scrolling the main window by using scroll offset logic
        if (selected && selected.parentElement) {
          const container = selected.parentElement.parentElement; // The overflow-y-auto div
          if (container) {
            container.scrollTop =
              (selected as HTMLElement).offsetTop -
              container.clientHeight / 2 +
              (selected as HTMLElement).clientHeight / 2;
          }
        }
      }, 150);
    }
  }, [isTopChapterMenuOpen]);

  useEffect(() => {
    if (isTopSceneMenuOpen) {
      setTimeout(() => {
        const selected = document.querySelector(".top-scene-selected");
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
  }, [isTopSceneMenuOpen]);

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
            Skip Intro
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
                handleStopAudio();
                pendingJumpRef.current = null;
                skipProgressRestoreNovelRef.current = null;
                setSelectedNovelId(null);
              }}
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>Back to Library</span>
            </Button>

            {selectedNovelId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => toggleCurrentlyReading(selectedNovelId)}
                className={cn(
                  "h-8 px-3 text-[11px] font-sans font-semibold rounded-full flex items-center gap-1.5 transition-all cursor-pointer shrink-0",
                  currentlyReadingNovelIds.includes(selectedNovelId)
                    ? isDarkMode
                      ? "bg-amber-500/20 border-amber-400/50 text-amber-300 hover:bg-amber-500/30"
                      : "light-bronze-btn"
                    : isDarkMode
                      ? "bg-[#211c18] border-[#383027] text-[#cfc7bc] hover:bg-[#2c251f] hover:text-white"
                      : "light-vellum-btn",
                )}
                title={
                  currentlyReadingNovelIds.includes(selectedNovelId)
                    ? "Remove from Currently Reading shelf"
                    : "Add to Currently Reading shelf"
                }
              >
                {currentlyReadingNovelIds.includes(selectedNovelId) ? (
                  <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {currentlyReadingNovelIds.includes(selectedNovelId)
                    ? "Currently Reading"
                    : "Mark Currently Reading"}
                </span>
              </Button>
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
                Loading Novel Data...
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
                {novelLoadError || "Unable to load this book right now. Please try again."}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNovelReloadNonce((n) => n + 1)}
                className="rounded-none uppercase tracking-widest text-xs cursor-pointer"
              >
                Retry Loading Book
              </Button>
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
                      getQuickBookOverview(
                        activeTitleMetadata.id,
                        activeTitleMetadata.description,
                      ) || activeTitleMetadata.title,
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
                          />
                        )}
                        <img
                          src={resolveDirectMediaUrl(titleCoverUrl)}
                          alt={activeTitleMetadata.title}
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
                        <span className="text-[10px] uppercase tracking-widest opacity-60">Visual Novel</span>
                        <p className="mt-2 text-base font-bold line-clamp-3">{activeTitleMetadata.title}</p>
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
                          ? "Animated Cover"
                          : "Hover to Animate"
                        : "Cover Illustration"}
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
                    {activeTitleMetadata.title}
                  </h1>
                  <p
                    className={cn(
                      "text-base sm:text-lg italic",
                      activeTitleGenres.length > 0 ? "mb-2.5" : "mb-2",
                      isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
                    )}
                  >
                    By {activeTitleMetadata.author}
                    {activeTitleMetadata.translatedBy && (
                      <span
                        className={cn(
                          "not-italic text-xs sm:text-sm font-sans ml-2",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6e6254]",
                        )}
                      >
                        · Translated by {activeTitleMetadata.translatedBy}
                      </span>
                    )}
                  </p>

                  {activeTitleGenres.length > 0 && (
                    <div
                      aria-label={activeTitleGenres.length > 1 ? "Genres" : "Genre"}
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
                        {activeTitleGenres.length > 1 ? "Genres:" : "Genre:"}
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
                            {genre}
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
                      {activeTitleMetadata.description}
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
                            <span>Read Original Source Reference</span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                          </a>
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
                            title={`Search YouTube for "${activeTitleMetadata.title}"`}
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
                            <span>Search on YouTube</span>
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                          <a
                            href={getBookWikipediaUrl(activeTitleMetadata)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open Wikipedia entry for "${activeTitleMetadata.title}"`}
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
                          Unabridged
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
                          Abridged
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
                        <span>Total Pages:</span>
                        <span
                          className={cn(
                            "font-bold tabular-nums",
                            isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                          )}
                        >
                          {novelTotalPages.toLocaleString()}{" "}
                          {novelTotalPages === 1 ? "page" : "pages"}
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
                            title="Published print page count of the original book"
                          >
                            <span>Original Book:</span>
                            <span
                              className={cn(
                                "font-bold",
                                isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                              )}
                            >
                              {activeTitleMetadata.originalPageLength.toLocaleString()}{" "}
                              {activeTitleMetadata.originalPageLength === 1 ? "page" : "pages"}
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
                        <span>Est. Reading Time:</span>
                        <span
                          className={isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]"}
                        >
                          {activeBookVersion === "abridged"
                            ? activeTitleMetadata.abridgedEstimate
                            : activeTitleMetadata.unabridgedEstimate}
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
                              ? `${readPages.toLocaleString()}/${novelTotalPages.toLocaleString()} ${novelTotalPages === 1 ? "page" : "pages"}`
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
                      Reader View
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
                        <span>Stacked List</span>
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
                        <span>Visual Stage</span>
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
                      Session Goal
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
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setNovelReloadNonce((n) => n + 1)}
                        className="h-7 px-2.5 text-[11px] rounded-none shrink-0 cursor-pointer"
                      >
                        Retry
                      </Button>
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
                        {`Preloading Video (${videoPreloadPercent}%)...`}
                      </>
                    ) : !isActiveNovelLoaded && novelLoadError ? (
                      "Retry Loading Book"
                    ) : !isActiveNovelLoaded ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Preparing Book...</span>
                      </>
                    ) : readerViewMode === "stacked" ? (
                      <>
                        <List className="w-4 h-4" />
                        <span>Begin Reading (Stacked View)</span>
                      </>
                    ) : (
                      "Begin Reading"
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
                      <span className="truncate">Chapters</span>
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
                      <span className="truncate">Highlights & Bookmarks</span>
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
                      <span className="truncate">Progress</span>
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
                      <span className="truncate">Start From Beginning</span>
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
                      <span className="truncate">Dramatis Personae</span>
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
                      <span className="truncate">Relationship Map</span>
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
                      <span className="truncate">Reading History</span>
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
                      <span className="truncate">Session Log</span>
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
                      <span className="truncate">Vocabulary</span>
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
                      <span className="truncate">Settings</span>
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

        {/* Modals are now handled at the end of the main return block to ensure they are always on top */}
        {renderModals()}
      </div>
    );
  }

  if (readerViewMode === "stacked" && currentChapter && currentScene) {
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
                isDarkMode ? "bg-[#0f0d0b] text-[#b8afa2]" : "light-paper-bg text-[#4a331f]",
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
              if (
                (!activeSessionRef.current ||
                  pageAdvanceDeadlineMsRef.current === null ||
                  Date.now() > pageAdvanceDeadlineMsRef.current) &&
                currentLocationMetaRef.current
              ) {
                const meta = currentLocationMetaRef.current;
                markReadingPageAdvanced(meta.locationKey, meta.text, {
                  chapterTitle: meta.chapterTitle,
                  sceneTitle: meta.sceneTitle,
                  forceStart: true,
                });
              }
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
          isAutoAdvancePending={isAutoAdvancePending}
          isAutoAdvance={isAutoAdvance}
          onSetAutoAdvance={setIsAutoAdvance}
          isManualPaused={isManualPaused}
          onSetManualPaused={setIsManualPaused}
          onTogglePlayPause={toggleAudioPlayback}
          onStartOneByOneFromCurrent={() => {
            unlockAudio();
            markReaderViewReady();
            setIsAutoAdvance(true);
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
          ambientSoundscape={ambientSoundscape}
          ambientVolume={ambientVolume}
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
            handleOpenAnnotateHighlight(text, undefined, "reading", idx, cIdx, sIdx);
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
            if (
              (!activeSessionRef.current ||
                pageAdvanceDeadlineMsRef.current === null ||
                Date.now() > pageAdvanceDeadlineMsRef.current) &&
              currentLocationMetaRef.current
            ) {
              const meta = currentLocationMetaRef.current;
              markReadingPageAdvanced(meta.locationKey, meta.text, {
                chapterTitle: meta.chapterTitle,
                sceneTitle: meta.sceneTitle,
                forceStart: true,
              });
            }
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
                onDismissPendingCompanion={() => setPendingCompanionQuery(null)}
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
                  setBookChats((prev) => prev.filter((c) => c.id !== chat.id));
                }}
              />
              </Suspense>
            ) : null
          }
        />
        </Suspense>
        {renderModals()}
        {isFirestoreQuotaExceeded && (
          <div className="fixed bottom-0 left-0 right-0 z-[1000] bg-red-600 text-white text-[10px] font-bold uppercase tracking-widest py-1.5 px-4 text-center shadow-lg animate-pulse">
            Firestore Quota Exceeded — Progress syncing and bookmarks are
            temporarily disabled.
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={readerRootRef}
      className={cn(
        "relative flex h-screen supports-[height:100dvh]:h-[100dvh] w-screen overflow-hidden no-touch-callout transition-colors duration-300",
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
          isDialogueHidden ? "bottom-0" : "bottom-[155px] md:bottom-[175px]",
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
                alt="Background"
                className="object-cover select-none"
                style={{
                  aspectRatio: `${stageBgAspectRatio}`,
                  width: `min(100%, calc(100cqh * ${stageBgAspectRatio}))`,
                  height: "auto",
                  maxHeight: "100%",
                  opacity: stageTexture !== "none" ? 0.94 : 1,
                  WebkitMaskImage: isDialogueHidden
                    ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 10%, black 90%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 6%, black 92%, transparent 100%)"
                    : "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 11%, black 89%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.6) 3%, black 9%, black 75%, rgba(0,0,0,0.42) 90%, transparent 100%)",
                  maskImage: isDialogueHidden
                    ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 10%, black 90%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 6%, black 92%, transparent 100%)"
                    : "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 4%, black 11%, black 89%, rgba(0,0,0,0.45) 96%, transparent 100%), linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.6) 3%, black 9%, black 75%, rgba(0,0,0,0.42) 90%, transparent 100%)",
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
                      )?.url || getLoadedNovelThemes()?.[selectedNovelId]?.["default"]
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
        <button
          className="absolute top-4 right-4 bg-[#16120e]/60 backdrop-blur-md border border-[#96784e]/20 text-[#ece6dd]/80 p-2 rounded-none hover:bg-[#241e18]/85 hover:text-white hover:border-[#bfa580]/40 transition-colors z-50"
          onClick={async () => {
            const rawUrl = resolveBackground(
              currentChapterIndex,
              currentSceneIndex,
              currentDialogueIndex,
            );
            if (rawUrl) {
              await deleteFromCache("backgrounds", rawUrl);
            }
            setMainImageRefreshKey(Date.now());
          }}
          title="Refresh Background"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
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
      {/* Top Bar */}
      <AnimatePresence>
        {!isDialogueHidden && !isScenePaused && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="relative shrink-0 w-full p-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] sm:p-4 sm:pt-[max(1rem,env(safe-area-inset-top))] md:p-6 flex flex-col gap-2.5 md:gap-4 z-[70] pointer-events-auto"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center w-full gap-4">
              <ReaderTopDropdowns
                chapters={chapters}
                currentChapter={currentChapter}
                currentChapterIndex={currentChapterIndex}
                currentScene={currentScene}
                currentSceneIndex={currentSceneIndex}
                isTopChapterMenuOpen={isTopChapterMenuOpen}
                setIsTopChapterMenuOpen={setIsTopChapterMenuOpen}
                isTopSceneMenuOpen={isTopSceneMenuOpen}
                setIsTopSceneMenuOpen={setIsTopSceneMenuOpen}
                onStopAudio={handleStopAudio}
                onSelectChapter={(index) => {
                  handleStopAudio();
                  setCurrentChapterIndex(index);
                  setCurrentSceneIndex(0);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                  setIsTopChapterMenuOpen(false);
                }}
                onSelectScene={(index) => {
                  handleStopAudio();
                  setCurrentSceneIndex(index);
                  setCurrentDialogueIndex(0);
                  setHistory([]);
                  setIsTopSceneMenuOpen(false);
                }}
                onJumpTo={handleQuickJumpTo}
              />

              <div className="hidden md:flex gap-2 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "transition-colors bg-[#1a1a1a]/40 backdrop-blur-md rounded-none hover:bg-white/20 hover:text-white dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex",
                    isAudioEnabled ? "text-white" : "text-white/40",
                  )}
                  onClick={() => {
                    if (isAudioEnabled) handleStopAudio();
                    setIsAudioEnabled(!isAudioEnabled);
                  }}
                  title={
                    isAudioEnabled ? "Disable Auto-Audio" : "Enable Auto-Audio"
                  }
                >
                  {isAudioEnabled ? (
                    <Volume2 className="w-4 h-4 md:w-5 md:h-5" />
                  ) : (
                    <VolumeX className="w-4 h-4 md:w-5 md:h-5" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/70 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex transition-colors",
                    isFullscreen && "text-amber-300 hover:text-amber-200 dark:hover:text-amber-200 bg-white/10",
                  )}
                  onClick={toggleFullscreen}
                  title={isFullscreen ? "Exit Fullscreen" : "Toggle Fullscreen"}
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4 md:w-5 md:h-5" />
                  ) : (
                    <Maximize2 className="w-4 h-4 md:w-5 md:h-5" />
                  )}
                </Button>
                {user?.email === "jwalter1@gmail.com" && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/70 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex"
                    onClick={() => {
                      handleStopAudio();
                      setIsBackgroundSelectorOpen(true);
                    }}
                    title="Select Background"
                  >
                    <ImageIcon className="w-4 h-4 md:w-5 md:h-5" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/80 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex relative",
                    isChatOpen && "text-amber-300 bg-white/20",
                  )}
                  onClick={() => {
                    handleStopAudio();
                    setIsChatOpen(true);
                  }}
                  title="Ask Gemini About This Book"
                >
                  <MessageSquare className="w-4 h-4 md:w-5 md:h-5" />
                  {bookChats.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-[9px] font-bold text-black flex items-center justify-center">
                      {bookChats.length}
                    </span>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/80 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex relative",
                    isVocabularyOpen && "text-amber-300 bg-white/20",
                  )}
                  onClick={() => {
                    handleStopAudio();
                    clearHoveredVocabTooltip();
                    setVocabInitialWordId(null);
                    setIsVocabularyOpen(true);
                  }}
                  title="Vocabulary Builder"
                  aria-label="Open Vocabulary Builder"
                >
                  <BookA className="w-4 h-4 md:w-5 md:h-5" />
                  {readerVocabEntries.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-[9px] font-bold text-black flex items-center justify-center tabular-nums">
                      {readerVocabEntries.length}
                    </span>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/70 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex"
                  onClick={() => {
                    handleStopAudio();
                    setIsProgressOpen(true);
                  }}
                  title="Reading Progress"
                >
                  <History className="w-4 h-4 md:w-5 md:h-5" />
                </Button>
                {/* Ambient Atmosphere & Background Music Selector */}
                <AmbientAtmosphereSelector
                  variant="stage-desktop"
                  isDarkMode={isDarkMode}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/70 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex"
                  onClick={() => {
                    handleStopAudio();
                    setIsSettingsOpen(true);
                  }}
                  title="Settings"
                >
                  <Settings className="w-4 h-4 md:w-5 md:h-5" />
                </Button>

                {user ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="bg-[#1a1a1a]/40 backdrop-blur-md rounded-none p-0 overflow-hidden w-8 h-8 md:w-10 md:h-10 hidden md:flex hover:ring-1 hover:ring-white/30"
                    onClick={() => {
                      handleStopAudio();
                      handleLogout();
                    }}
                    title={`Logout (${user.displayName})`}
                  >
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || ""}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#3d3126] flex items-center justify-center text-white/40">
                        {user.displayName?.charAt(0) || "U"}
                      </div>
                    )}
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/70 hover:text-white hover:bg-white/20 dark:hover:bg-white/20 dark:hover:text-white w-8 h-8 md:w-10 md:h-10 hidden md:flex"
                    onClick={() => {
                      handleStopAudio();
                      handleLogin();
                    }}
                    title="PLEASE LOG IN"
                  >
                    <LogIn className="w-4 h-4 md:w-5 md:h-5" />
                  </Button>
                )}
              </div>
            </div>

            {/* Row 2: Quick Controls */}
            <div className="flex gap-2 w-full md:w-auto overflow-x-auto no-scrollbar pb-1">
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-2.5 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                onClick={returnToLandingPage}
                aria-label="Back to Landing Page"
                title="Back to Landing Page (Esc)"
              >
                <Home className="w-3 h-3 text-[#d4c5b0]" />
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                onClick={() => {
                  handleStopAudio();
                  setIsMenuOpen(true);
                }}
                title="Back to Book Menu"
              >
                <Menu className="w-3 h-3 text-[#d4c5b0]" /> Back
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-amber-200 border border-amber-300/30 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-amber-300/50 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  unlockAudio();
                  setReaderViewMode("stacked");
                }}
                title="Switch to Stacked Dialogue List View"
              >
                <List className="w-3 h-3 text-amber-300" /> Stacked View
              </Button>

              <Button
                variant="ghost"
                size="sm"
                aria-pressed={isImmersiveReaderEnabled}
                className={cn(
                  "backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer",
                  isImmersiveReaderEnabled
                    ? "bg-[#261d12]/90 text-amber-200 border-amber-400/50 hover:bg-[#342718] hover:text-white"
                    : "bg-[#16120e]/70 text-[#ece6dd]/90 border-[#96784e]/25 hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45",
                )}
                onClick={() => setIsImmersiveReaderEnabled((prev) => !prev)}
                title={
                  isImmersiveReaderEnabled
                    ? "Immersive Reader On — live read-along highlighting & Modern English sync"
                    : "Enable Immersive Reader — live read-along highlighting"
                }
              >
                <BookOpenCheck
                  className={cn(
                    "w-3 h-3 shrink-0",
                    isImmersiveReaderEnabled ? "text-amber-300" : "text-[#d4c5b0]",
                  )}
                />
                <span>Immersive</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                onClick={() => {
                  handleStopAudio();
                  setReadingHistoryInitialScope("current");
                  setIsReadingHistoryOpen(true);
                }}
                title="Reading History"
              >
                <Clock className="w-3 h-3 text-[#d4c5b0] shrink-0" />
                <span>History</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors",
                  isFullscreen && "text-amber-300 border-amber-300/40 bg-[#241e18]/90",
                )}
                onClick={toggleFullscreen}
                title={isFullscreen ? "Exit Fullscreen" : "Toggle Fullscreen"}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3 h-3" />
                ) : (
                  <Maximize2 className="w-3 h-3" />
                )}
                {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              </Button>

              <ReadingSpeedControl
                readingSpeed={readingSpeed}
                onChangeSpeed={handleSetReadingSpeed}
                isAudioEnabled={isAudioEnabled}
                isDarkMode={true}
                variant="stage"
              />

              {selectedNovelId && (
                <ReaderNovelTimer
                  novelId={selectedNovelId}
                  novelTitle={novel?.metadata?.title}
                  uid={user?.uid}
                  isPaused={isReadingPaused}
                  getCurrentSessionSeconds={getCurrentNovelSessionSeconds}
                  onOpenSessionLog={() => {
                    handleStopAudio();
                    setSessionLogInitialScope("current");
                    setIsSessionLogOpen(true);
                  }}
                />
              )}

              <SessionGoalTimerButton isDarkMode={true} variant="stage" />

              {/* Mobile Only Buttons moved from Row 1 */}
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  if (isAudioEnabled) handleStopAudio();
                  setIsAudioEnabled(!isAudioEnabled);
                }}
              >
                {isAudioEnabled ? (
                  <Volume2 className="w-3 h-3 text-[#d4c5b0]" />
                ) : (
                  <VolumeX className="w-3 h-3 text-[#d4c5b0]/70" />
                )}
                Sound
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  handleStopAudio();
                  setIsMenuOpen(true);
                }}
              >
                <Home className="w-3 h-3 text-[#d4c5b0]" /> Home
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  handleStopAudio();
                  setActiveBookmarkTab("highlights");
                  setIsBookmarksOpen(true);
                }}
              >
                <Highlighter className="w-3 h-3 text-amber-300" /> Highlights
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  handleStopAudio();
                  clearHoveredVocabTooltip();
                  setVocabInitialWordId(null);
                  setIsVocabularyOpen(true);
                }}
                title="Open Vocabulary Builder"
              >
                <BookA className="w-3 h-3 text-amber-300" /> Vocab
              </Button>

              <AmbientAtmosphereSelector
                variant="stage-mobile"
                isDarkMode={isDarkMode}
              />
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={() => {
                  handleStopAudio();
                  setIsSettingsOpen(true);
                }}
              >
                <Settings className="w-3 h-3 text-[#d4c5b0]" /> Settings
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-amber-200 border border-amber-300/30 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white flex md:hidden items-center gap-1.5 shrink-0 transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  handleStopAudio();
                  setIsChatOpen(true);
                }}
                title="Ask Gemini About This Book"
              >
                <MessageSquare className="w-3 h-3" /> Ask Gemini
                {bookChats.length > 0 && (
                  <span className="ml-0.5 text-[9px] opacity-80">
                    ({bookChats.length})
                  </span>
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-1.5 shrink-0 transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  handleStopAudio();
                  handleSaveBookmark();
                }}
              >
                <BookmarkIcon className="w-3 h-3 text-[#d4c5b0]" /> Save
              </Button>
            </div>
          </motion.div>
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
            className="relative flex-1 min-h-0 w-full px-4 pt-2 pb-1 md:px-8 md:pt-6 md:pb-2 z-50 flex flex-col justify-end pointer-events-none"
          >
            <div className="max-w-6xl mx-auto w-full flex-1 min-h-0 relative flex flex-col justify-end">
              <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col justify-end md:flex-row md:items-end gap-4 md:gap-0">
                {/* Character Portrait — smooth width/opacity transition avoids violent card width snaps between narrator & speaker */}
                <div
                  className={cn(
                    "hidden md:flex shrink-0 z-20 md:mb-4 items-end justify-center relative transition-[width,margin,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                    shouldShowSprite
                      ? "md:w-[220px] xl:w-[240px] md:mr-8 opacity-100 overflow-visible"
                      : "md:w-0 md:mr-0 opacity-0 overflow-hidden pointer-events-none",
                  )}
                >
                <div className="relative w-[220px] xl:w-[240px] aspect-[3/4] shrink-0">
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
                              isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]",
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
                              src={resolveCharacterSprite(currentCharacter.id)}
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
                                      : { opacity: 0, scale: 0.92, y: 3 }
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
                                      : { opacity: 0, scale: 0.96, y: -2 }
                                  }
                                  transition={{
                                    duration: prefersReducedMotion ? 0.16 : 0.36,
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
                                      initial={{ opacity: 0.65, scale: 0.96 }}
                                      animate={{ opacity: 0, scale: 1.14 }}
                                      transition={{ duration: 0.52, ease: "easeOut" }}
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
                                      {currentCharacter.gender === "female"
                                        ? "Dramatis Personae · Female"
                                        : "Dramatis Personae · Male"}
                                      {` · ${currentCharacterMood.label}`}
                                    </p>
                                  </div>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setIsCharLoreOpen(false)}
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
                    className="mb-1.5 flex items-center gap-1.5 sm:gap-2 w-full min-w-0 shrink-0 pointer-events-auto"
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onTouchEnd={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {currentCharacter ? (
                      <>
                        <div
                          className="px-3 sm:px-6 py-1 text-xs sm:text-sm font-bold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-white border-l-4 cursor-pointer group transition-colors duration-250 truncate min-w-0 overflow-hidden"
                          style={{
                            backgroundColor: "#1a140f",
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
                              transition={{ duration: 0.14, ease: "easeOut" }}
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
                              transition={{ duration: 0.48, ease: "easeOut" }}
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
                                handlePlayAudio(true);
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
                          className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={togglePauseAudio}
                          title={
                            isAudioEnabled
                              ? isAudioPaused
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
                                (!isAudioPlaying && !isAutoAdvancePending)
                              : !isVisualSilentPlaying
                          ) ? (
                            <Play className="w-4 h-4" />
                          ) : (
                            <Pause className="w-4 h-4" />
                          )}
                        </Button>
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
                          className="px-3 sm:px-6 py-1 text-xs sm:text-sm font-bold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-white border-l-4 shrink-0"
                          style={{
                            backgroundColor: "#1a140f",
                            borderLeftColor: "#8b7355",
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onTouchEnd={(e) => e.stopPropagation()}
                        >
                          Narrator
                        </div>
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
                                handlePlayAudio(true);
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
                            className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
                            onPointerDown={(e) => e.stopPropagation()}
                            onPointerUp={(e) => e.stopPropagation()}
                            onClick={togglePauseAudio}
                            title={
                              isAudioPaused
                                ? "Resume Audio (Space)"
                                : "Pause Audio (Space)"
                            }
                          >
                            {isAudioPaused ? (
                              <Play className="w-4 h-4" />
                            ) : (
                              <Pause className="w-4 h-4" />
                            )}
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0 bg-[#1a140f]/85 backdrop-blur-md border border-[#96784e]/25 text-[#d4c5b0]/85 hover:text-[#f5efe6] hover:bg-[#2a2119] hover:border-[#bfa580]/50 dark:hover:text-[#f5efe6] dark:hover:bg-[#2a2119] transition-colors rounded-none"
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
                                description: "A clear, expressive literary narrator voice.",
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
                  </div>

                  <Card
                    data-stage-text-area="true"
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    className={cn(
                      "pointer-events-auto cursor-pointer w-full shrink backdrop-blur-xl p-5 sm:p-6 md:p-12 flex flex-col group shadow-[0_20px_50px_rgba(0,0,0,0.3)] relative overflow-hidden transition-colors duration-300 no-touch-callout min-h-[144px] sm:min-h-[176px] md:min-h-[224px] max-h-[42dvh] md:max-h-[66vh] lg:max-h-[min(calc(100%-2.375rem),640px)] border",
                      isDarkMode
                        ? "bg-[#141210]/94 border-[#3d342b] text-[#ece6dd] shadow-[0_20px_50px_rgba(0,0,0,0.75)]"
                        : "bg-[#decaa9]/92 border-[#96784e] text-[#21150c]",
                      !shouldShowSprite &&
                        (isDarkMode
                          ? "italic text-[#d8cfc2] text-center"
                          : "italic text-gray-700 text-center"),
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
                            syncTouchSelectionUI(touchSelectionRangeRef.current);
                          }
                        }}
                        className="flex-1 min-h-0 overflow-y-auto pr-2 md:pr-4 relative z-10 w-full h-full custom-scrollbar touch-pan-y flex flex-col"
                      >
                        <p
                          ref={setDialogueTextEl}
                          data-page-key={dialoguePageKey}
                          data-touch-input={isTouchInputMode ? "true" : "false"}
                          onPointerMove={(e) => {
                            if (e.pointerType !== "mouse") return;
                            const vocabEl = (
                              e.target as HTMLElement | null
                            )?.closest?.("[data-vocab-id]") as HTMLElement | null;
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
                            "reader-dialogue-text pb-4 transition-colors duration-300",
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
                            <VisualImmersiveDialogueText
                              rawText={currentDialogue.text}
                              chapterIndex={currentChapterIndex}
                              sceneIndex={currentSceneIndex}
                              dialogueIndex={currentDialogueIndex}
                              currentDialogueHighlights={currentDialogueHighlights}
                              touchSelectionRange={touchSelectionRange}
                              recentlyAppliedHighlight={recentlyAppliedHighlight}
                              readerVocabLookup={readerVocabLookup}
                              isDarkMode={isDarkMode}
                              isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                              isVisualReadAlongActive={isVisualReadAlongActive}
                              progressSource={visualProgressSource}
                            />
                          ) : null}
                        </p>
                      </div>
                    </DialoguePageTurnContainer>
                  </Card>
              </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Controls - Always at the bottom */}
      <AnimatePresence>
        {!isDialogueHidden && !isScenePaused && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="relative shrink-0 w-full px-4 pt-2 pb-5 md:p-8 z-[60] pointer-events-none"
          >
            <div
              className="max-w-4xl mx-auto flex justify-between items-center gap-2 px-0 md:px-2 pointer-events-auto"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              {isAutoAdvance && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-white/60 hover:text-white hover:bg-white/10 dark:hover:bg-white/10 dark:hover:text-white flex items-center gap-2 px-3 sm:px-4 border border-white/10 hover:border-white/30 backdrop-blur-sm shrink-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isAudioPlaying || isAudioPaused || isAutoAdvancePending) {
                      togglePauseAudio(e);
                    } else {
                      setIsManualPaused(!isManualPaused);
                    }
                  }}
                  title={
                    isAudioPlaying || isAudioPaused || isAutoAdvancePending
                      ? isManualPaused
                        ? "Resume auto-forwarding (Space)"
                        : "Pause auto-forwarding (Space)"
                      : isManualPaused
                        ? "Resume auto-forwarding"
                        : "Pause auto-forwarding"
                  }
                >
                  {isManualPaused ? (
                    <Play className="w-4 h-4" />
                  ) : (
                    <Pause className="w-4 h-4" />
                  )}
                  <span className="uppercase tracking-[0.2em] text-[10px] font-bold">
                    {isManualPaused ? "Resume" : "Pause"}
                  </span>
                </Button>
              )}

              <div className="hidden md:flex gap-1">
                {currentScene.dialogue.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStopAudio();
                      setCurrentDialogueIndex(idx);
                    }}
                    className={cn(
                      "w-1 h-1 rounded-full transition-all duration-300 hover:bg-white/80 cursor-pointer",
                      idx === currentDialogueIndex
                        ? "bg-white w-4"
                        : "bg-white/40",
                    )}
                    title={`Jump to Dialog ${idx + 1}`}
                  />
                ))}
              </div>

              <div className="flex gap-1.5 sm:gap-2 shrink-0">
                {currentDialogue?.text && novel && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs sm:text-sm text-white/60 hover:text-white hover:bg-white/10 dark:hover:bg-white/10 dark:hover:text-white px-2.5 sm:px-3 whitespace-nowrap"
                    onClick={(e) => {
                      e.stopPropagation();
                      const speakerObj = currentDialogue.characterId
                        ? novel.characters?.[currentDialogue.characterId]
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
                    title="Share Quote Image (Instagram, X, Pinterest)"
                  >
                    <Share2 className="w-4 h-4 sm:mr-1.5 text-amber-300 shrink-0" />
                    <span className="hidden sm:inline">Share Quote</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs sm:text-sm text-white/60 hover:text-white hover:bg-white/10 dark:hover:bg-white/10 dark:hover:text-white px-2.5 sm:px-3 whitespace-nowrap"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStopAudio();
                    setActiveBookmarkTab("highlights");
                    setIsBookmarksOpen(true);
                  }}
                  title="View Highlights & Bookmarks"
                >
                  <Highlighter className="w-4 h-4 mr-1.5 sm:mr-2 text-amber-300 shrink-0" />
                  Highlights & Bookmarks
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Reading Milestones Progress Bar */}
      <AnimatePresence>
        {!isDialogueHidden && !isScenePaused && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2 }}
            className="absolute bottom-0 left-0 w-full z-[60] pb-[env(safe-area-inset-bottom)]"
          >
            <ReadingMilestoneProgressBar
              chapters={chapters}
              currentChapterIndex={currentChapterIndex}
              currentSceneIndex={currentSceneIndex}
              currentDialogueIndex={currentDialogueIndex}
              hideChapterNumbering={Boolean(
                novel?.metadata?.hideChapterNumbering,
              )}
              isDarkMode={true}
              variant="stage"
              onJumpToChapter={(chapterIdx) => handleQuickJumpTo(chapterIdx, 0)}
              onOpenProgress={() => setIsProgressOpen(true)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!isDialogueHidden && !isScenePaused && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute bottom-12 md:bottom-14 right-4 md:right-6 z-[40] pointer-events-none select-none"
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
            isDarkMode ? "border-[#2e261f] bg-[#141210]" : "border-[#ded5c6] bg-[#dcc7a5]",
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

      {renderModals()}
      {isFirestoreQuotaExceeded && (
        <div className="fixed bottom-0 left-0 right-0 z-[1000] bg-red-600 text-white text-[10px] font-bold uppercase tracking-widest py-1.5 px-4 text-center shadow-lg animate-pulse">
          Firestore Quota Exceeded — Progress syncing and bookmarks are
          temporarily disabled.
        </div>
      )}
    </div>
    );
  };

  return (
    <>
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
            availableNovelsFilters={availableNovelsFilters}
            onChangeAvailableNovelsFilters={handleChangeAvailableNovelsFilters}
            user={user}
            onLogin={(anchorEl) => handleLogin(anchorEl ?? null)}
            onLogout={handleLogout}
            onManageAccount={(anchorEl) => handleManageAccount("account", anchorEl ?? null)}
            onOpenAdmin={() => setIsAdminOpen(true)}
            onOpenAdminForNovel={(id) => {
              setAdminNovelId(id);
              setIsAdminOpen(true);
            }}
            onOpenCostDashboard={() => {
              setAdminActiveTab("costs");
              setIsAdminOpen(true);
            }}
            onBookImported={async () => {
              await handleRefreshLibrary();
            }}
            onBookDeleted={async (deletedId) => {
              if (selectedNovelId === deletedId) {
                setSelectedNovelId(null);
                setNovel(null);
              }
              await handleRefreshLibrary();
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
            onSelectCharacterFromSearch={handleSelectCharacterFromSearch}
            onSelectHighlightFromSearch={handleSelectHighlightFromSearch}
            onSelectBookmarkFromSearch={handleSelectBookmarkFromSearch}
            onSelectChatFromSearch={handleSelectChatFromSearch}
            onToggleSectionBookmark={handleToggleSearchSectionBookmark}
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
      {isLandingVisible && renderModals()}
    </>
  );

  function renderModals() {
    const modalNovel = landingModalNovel || novel;
    const modalNovelId = landingModalNovel?.metadata?.id || selectedNovelId || null;
    return (
      <>
        {/* Custom Touch Selection Drag Handles (replaces native iPhone handles/menu) */}
        {touchSelectionRange &&
          touchHandleCoords &&
          !annotationDialogState && (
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
                    style={{ height: `${Math.max(18, touchHandleCoords.start.height)}px` }}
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
                    style={{ height: `${Math.max(18, touchHandleCoords.end.height)}px` }}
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
        {!isMenuOpen && !isDialogueHidden && selectedText && !annotationDialogState && (() => {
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
            ? resolvedMatchedCharacters.filter((c) => c.id !== displayedCharacter.id)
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

          const overlayCardStyle: React.CSSProperties | undefined = overlayLayout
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
                    handleSaveHighlight(selectedText, undefined, "reading");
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
                    handleOpenAnnotateHighlight(selectedText, undefined, "reading");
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
                  title="Share quote image on Instagram, X, or Pinterest"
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
                    handleAskCompanion();
                  }}
                  title="Ask AI Literary Companion"
                >
                  <Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4 text-purple-300 group-hover:text-purple-800 animate-pulse transition-colors shrink-0" />
                  <span>Ask Companion</span>
                </Button>
              </div>

              {isCharacterPopupVisible && displayedCharacter && overlayCardStyle && (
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
                    onSelectAlternateCharacter={(alt) => setCharOverrideId(alt.id)}
                  />
                </div>
              )}

              {isDefinitionPopupVisible && selectionDefState && overlayCardStyle && (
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
                    });
                    setVocabSummary(res.summary);
                    setReaderVocabEntries((prev) =>
                      prev.filter(
                        (item) =>
                          item.id !== entry.id &&
                          item.word.toLowerCase() !== entry.word.toLowerCase(),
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
                onResolveHighlightLocations={handleResolveDiscoveredHighlightLocations}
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
                  EMPTY_ARRAY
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
                        version: novel?.version || bookVersions[selectedNovelId] || "unabridged",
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
                maximizedInlineModals.imageGenerator && "modal-maximized-backdrop",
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
                  <div className="absolute top-4 right-4 flex items-center gap-1 z-10">
                    <ModalMaximizeButton
                      isMaximized={Boolean(maximizedInlineModals.imageGenerator)}
                      onToggle={() => toggleInlineModalMaximize("imageGenerator")}
                      className="h-9 w-9 rounded-md text-gray-500 hover:text-black hover:bg-black/5 dark:text-[#bfb3a2] dark:hover:text-white dark:hover:bg-white/10"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-gray-500 hover:text-black"
                      onClick={() => setIsImageGeneratorOpen(false)}
                    >
                      <ChevronDown className="w-6 h-6 rotate-180" />
                    </Button>
                  </div>
                  <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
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
        <AnimatePresence>
          {isVoiceSettingsOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={cn(
                "fixed inset-0 z-[200] flex items-center justify-center modal-safe-backdrop bg-black/70 backdrop-blur-sm",
                maximizedInlineModals.voiceSettings && "modal-maximized-backdrop",
              )}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onClick={() => setIsVoiceSettingsOpen(false)}
            >
              <motion.div
                initial={{ scale: 0.96, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.96, opacity: 0 }}
                className={cn(
                  "w-full max-w-2xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col shadow-2xl rounded-xl border overflow-hidden transition-colors duration-300",
                  isDarkMode
                    ? "bg-[#191613] text-[#ece6dd] border-[#3d342b]"
                    : "bg-[#decaa9] text-[#21150c] border-[#96784e]",
                  maximizedInlineModals.voiceSettings && "modal-maximized-panel",
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className={cn(
                    "px-5 py-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0",
                    isDarkMode
                      ? "bg-[#1f1a16] border-[#352c23]"
                      : "bg-[#d4bc97] border-[#a78a61]",
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Volume2 className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <h2 className="text-lg sm:text-xl font-bold font-serif truncate">
                      Voice Settings
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsPreviewAllVoicesOpen(true)}
                      className={cn(
                        "rounded-lg h-8 px-3 whitespace-nowrap gap-1.5 text-xs font-sans font-semibold cursor-pointer",
                        isDarkMode
                          ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                          : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#f1e9dd]",
                      )}
                    >
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span>Preview All</span>
                    </Button>
                    <ModalMaximizeButton
                      isMaximized={Boolean(maximizedInlineModals.voiceSettings)}
                      onToggle={() => toggleInlineModalMaximize("voiceSettings")}
                      className={cn(
                        "h-8 w-8 rounded-lg",
                        isDarkMode
                          ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                      )}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsVoiceSettingsOpen(false)}
                      title="Close Voice Settings (Esc)"
                      aria-label="Close voice settings"
                      className={cn(
                        "h-8 w-8 rounded-lg cursor-pointer shrink-0",
                        isDarkMode
                          ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                      )}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                <div
                  className={cn(
                    "flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-5 py-5 sm:px-6 touch-pan-y",
                    isDarkMode
                      ? "sidebar-scrollbar-dark"
                      : "sidebar-scrollbar-light",
                  )}
                >
                  <div className="space-y-6">
                    {(() => {
                      const resolveElevenLabsName = (voiceId?: string) => {
                        if (!voiceId) return "ElevenLabs Studio";
                        const fromLibrary = elevenLabsVoices.find(
                          (v) => v.voice_id === voiceId,
                        );
                        if (fromLibrary?.name) return fromLibrary.name;
                        const fromPinned = pinnedElevenLabsVoices.find(
                          (v) => v.voice_id === voiceId,
                        );
                        if (fromPinned?.name) return fromPinned.name;
                        return `ElevenLabs (${voiceId.slice(0, 8)}...)`;
                      };

                      const narratorVoiceId =
                        voiceIdOverrides["narrator"] ||
                        (characters as any)?.["narrator"]?.voiceId ||
                        DEFAULT_NARRATOR_VOICE.voiceId ||
                        "";
                      const narratorVoiceLabel =
                        resolveElevenLabsName(narratorVoiceId);

                      const characterEntries = Object.entries(characters) as [
                        string,
                        any,
                      ][];

                      return (
                        <>
                          {/* Global Narrator Voice (ElevenLabs Primary) */}
                          <div className="space-y-2.5">
                            <h3 className="text-sm font-sans font-semibold flex items-center gap-2">
                              <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                              <span>Narrator Voice</span>
                            </h3>
                            <div
                              className={cn(
                                "p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                                isDarkMode
                                  ? "bg-[#211c18] border-[#352c23]"
                                  : "bg-[#decaa9]/80 border-[#a78a61]",
                              )}
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="font-serif font-bold text-sm">
                                  Narrator
                                </div>
                                <div
                                  className={cn(
                                    "flex flex-wrap items-center gap-1.5 text-xs font-sans",
                                    isDarkMode
                                      ? "text-[#bfb3a2]"
                                      : "text-[#3d2817]",
                                  )}
                                >
                                  <span className="font-medium text-amber-600 dark:text-amber-400">
                                    ElevenLabs
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">
                                    {narratorVoiceLabel}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-wrap shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className={cn(
                                    "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                    isDarkMode
                                      ? "border-[#3d342b] bg-[#191613] text-[#ece6dd] hover:bg-[#2c251f]"
                                      : "border-[#dcd0bf] bg-[#d9c3a0] text-[#21150c] hover:bg-[#f1e9dd]",
                                  )}
                                  onClick={async () => {
                                    const speechResult =
                                      await generateSpeechDetailed(
                                        "In the quiet of the evening, every voice carries its own story.",
                                        "narrator",
                                        "ElevenLabs",
                                        false,
                                        selectedNovelId || undefined,
                                        "male",
                                        narratorVoiceId || undefined,
                                        undefined,
                                        assetFilter,
                                        readingSpeed * 1.15,
                                      );
                                    if (speechResult.audio)
                                      playAudio(
                                        speechResult.audio,
                                        speechResult.playbackRate,
                                      );
                                  }}
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>Preview</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  className={cn(
                                    "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                    isDarkMode
                                      ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                                      : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                                  )}
                                  onClick={() => {
                                    setSelectedCharForVoice({
                                      id: "narrator",
                                      name: "Narrator",
                                      gender: "male",
                                      description:
                                        "A clear, expressive literary narrator voice.",
                                    });
                                    setIsCharVoiceSelectorOpen(true);
                                  }}
                                >
                                  <Mic className="w-3.5 h-3.5" />
                                  <span>Change Voice</span>
                                </Button>
                              </div>
                            </div>
                          </div>

                          {/* Character Specific Voices (ElevenLabs Primary) */}
                          <div className="space-y-2.5">
                            <h3 className="text-sm font-sans font-semibold flex items-center gap-2">
                              <UserIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                              <span>Character Voices</span>
                            </h3>
                            <div className="space-y-2.5">
                              {characterEntries.map(([id, char]) => {
                                const charVoiceId =
                                  voiceIdOverrides[id] ||
                                  char?.voiceId ||
                                  "";
                                const charVoiceLabel =
                                  resolveElevenLabsName(charVoiceId);

                                return (
                                  <div
                                    key={id}
                                    className={cn(
                                      "p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                                      isDarkMode
                                        ? "bg-[#211c18] border-[#352c23]"
                                        : "bg-[#decaa9]/80 border-[#a78a61]",
                                    )}
                                  >
                                    <div className="min-w-0 space-y-1">
                                      <div
                                        className="font-serif font-bold text-sm truncate"
                                        style={{ color: char.color }}
                                      >
                                        {char.name}
                                      </div>
                                      <div
                                        className={cn(
                                          "flex flex-wrap items-center gap-1.5 text-xs font-sans",
                                          isDarkMode
                                            ? "text-[#bfb3a2]"
                                            : "text-[#3d2817]",
                                        )}
                                      >
                                        <span className="font-medium text-amber-600 dark:text-amber-400">
                                          ElevenLabs
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span className="truncate">
                                          {charVoiceLabel}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className={cn(
                                          "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                          isDarkMode
                                            ? "border-[#3d342b] bg-[#191613] text-[#ece6dd] hover:bg-[#2c251f]"
                                            : "border-[#dcd0bf] bg-[#d9c3a0] text-[#21150c] hover:bg-[#f1e9dd]",
                                        )}
                                        onClick={async () => {
                                          const speechResult =
                                            await generateSpeechDetailed(
                                              "Hello, I am " + char.name + ".",
                                              id,
                                              "ElevenLabs",
                                              false,
                                              selectedNovelId || undefined,
                                              char.gender,
                                              charVoiceId || undefined,
                                              undefined,
                                              assetFilter,
                                              readingSpeed,
                                            );
                                          if (speechResult.audio)
                                            playAudio(
                                              speechResult.audio,
                                              speechResult.playbackRate,
                                            );
                                        }}
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                        <span>Preview</span>
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        className={cn(
                                          "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                          isDarkMode
                                            ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                                            : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                                        )}
                                        onClick={() => {
                                          setSelectedCharForVoice({
                                            id,
                                            name: char.name,
                                            gender: char.gender,
                                            description: char.description,
                                            personality: char.personality,
                                          });
                                          setIsCharVoiceSelectorOpen(true);
                                        }}
                                      >
                                        <Mic className="w-3.5 h-3.5" />
                                        <span>Change Voice</span>
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div
                  className={cn(
                    "px-5 py-3.5 sm:px-6 border-t flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0",
                    isDarkMode
                      ? "bg-[#1f1a16] border-[#352c23]"
                      : "bg-[#d4bc97] border-[#a78a61]",
                  )}
                >
                  <div className="hidden sm:block" />

                  <Button
                    type="button"
                    onClick={() => setIsVoiceSettingsOpen(false)}
                    title="Save & Close (Esc)"
                    className={cn(
                      "rounded-lg h-9 px-5 font-sans font-semibold text-xs cursor-pointer shrink-0",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                        : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                    )}
                  >
                    Save & Close
                  </Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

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
        <AnimatePresence>
          {isSettingsOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={cn(
                "fixed inset-0 z-[110] flex items-center justify-center modal-safe-backdrop bg-black/60 backdrop-blur-sm",
                maximizedInlineModals.settings && "modal-maximized-backdrop",
              )}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onClick={() => setIsSettingsOpen(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="settings-modal-title"
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  "max-w-xl w-full max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col rounded-xl border shadow-2xl overflow-hidden transition-colors duration-300",
                  isDarkMode
                    ? "bg-[#191613] text-[#ece6dd] border-[#3d342b]"
                    : "bg-[#decaa9] text-[#21150c] border-[#96784e]",
                  maximizedInlineModals.settings && "modal-maximized-panel",
                )}
              >
                {/* Header */}
                <div
                  className={cn(
                    "px-5 py-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0",
                    isDarkMode
                      ? "bg-[#1f1a16] border-[#352c23]"
                      : "bg-[#d4bc97] border-[#a78a61]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Settings className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <h2
                        id="settings-modal-title"
                        className="text-xl sm:text-2xl font-bold font-serif tracking-tight truncate"
                      >
                        Settings
                      </h2>
                    </div>
                    <p
                      className={cn(
                        "text-xs font-sans mt-0.5 truncate",
                        isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                      )}
                    >
                      Appearance, narration pace, voices, and soundscapes
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <ModalMaximizeButton
                      isMaximized={Boolean(maximizedInlineModals.settings)}
                      onToggle={() => toggleInlineModalMaximize("settings")}
                      className={cn(
                        "h-8 w-8 rounded-lg",
                        isDarkMode
                          ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                      )}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsSettingsOpen(false)}
                      title="Close Settings (Esc)"
                      aria-label="Close settings"
                      className={cn(
                        "h-8 w-8 rounded-lg shrink-0 cursor-pointer",
                        isDarkMode
                          ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                          : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                      )}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {/* Scrollable Body */}
                <div
                  className={cn(
                    "flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-5 py-5 sm:px-6 touch-pan-y",
                    isDarkMode
                      ? "sidebar-scrollbar-dark"
                      : "sidebar-scrollbar-light",
                  )}
                >
                  <div className="space-y-6 font-sans">
                    {/* Appearance */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">Theme</div>
                        <p
                          className={cn(
                            "text-xs mt-0.5",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          Switch between warm paper and dark reading mode
                        </p>
                      </div>
                      <div
                        className={cn(
                          "inline-flex items-center p-1 rounded-lg border shrink-0",
                          isDarkMode
                            ? "bg-[#141210] border-[#352c23]"
                            : "bg-[#f1e9dd] border-[#dfd4c5]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setIsDarkMode(false)}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                            !isDarkMode
                              ? "bg-white text-[#21150c] shadow-sm"
                              : "text-[#b6a897] hover:text-white",
                          )}
                        >
                          <Sun className="w-3.5 h-3.5 text-amber-600" />
                          <span>Light</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsDarkMode(true)}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                            isDarkMode
                              ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          <Moon className="w-3.5 h-3.5 text-amber-500" />
                          <span>Dark</span>
                        </button>
                      </div>
                    </div>

                    {/* Reader View Mode */}
                    <div
                      className={cn(
                        "flex items-center justify-between gap-4 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">Reader View</div>
                        <p
                          className={cn(
                            "text-xs mt-0.5",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          Switch between illustrated stage view and stacked
                          one-by-one dialogue list
                        </p>
                      </div>
                      <div
                        className={cn(
                          "inline-flex items-center p-1 rounded-lg border shrink-0",
                          isDarkMode
                            ? "bg-[#141210] border-[#352c23]"
                            : "bg-[#f1e9dd] border-[#dfd4c5]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setReaderViewMode("visual")}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                            readerViewMode === "visual"
                              ? isDarkMode
                                ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                                : "bg-[#decaa9] text-[#21150c] shadow-sm"
                              : isDarkMode
                                ? "text-[#b6a897] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Stage</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudio();
                            setReaderViewMode("stacked");
                          }}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                            readerViewMode === "stacked"
                              ? isDarkMode
                                ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                                : "bg-[#decaa9] text-[#21150c] shadow-sm"
                              : isDarkMode
                                ? "text-[#b6a897] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          <List className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Stacked</span>
                        </button>
                      </div>
                    </div>

                    {/* Typography */}
                    <div
                      className={cn(
                        "flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">Typography</div>
                        <p
                          className={cn(
                            "text-xs mt-0.5",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          {readerTypography === "serif"
                            ? "Cormorant Garamond · Classic literary serif"
                            : "Inter · Clean sans-serif for crisp readability"}
                        </p>
                      </div>
                      <div
                        role="group"
                        aria-label="Reader typography"
                        className={cn(
                          "inline-flex items-center p-1 rounded-lg border shrink-0 self-start sm:self-auto",
                          isDarkMode
                            ? "bg-[#141210] border-[#352c23]"
                            : "bg-[#f1e9dd] border-[#dfd4c5]",
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={readerTypography === "serif"}
                          onClick={() => setReaderTypography("serif")}
                          className={cn(
                            "px-3 py-1.5 rounded-md font-reader-serif text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap",
                            readerTypography === "serif"
                              ? isDarkMode
                                ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                                : "bg-[#decaa9] text-[#21150c] shadow-sm"
                              : isDarkMode
                                ? "text-[#b6a897] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          Cormorant Garamond
                        </button>
                        <button
                          type="button"
                          aria-pressed={readerTypography === "sans"}
                          onClick={() => setReaderTypography("sans")}
                          className={cn(
                            "px-3 py-1.5 rounded-md font-reader-sans text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                            readerTypography === "sans"
                              ? isDarkMode
                                ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                                : "bg-[#decaa9] text-[#21150c] shadow-sm"
                              : isDarkMode
                                ? "text-[#b6a897] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          Inter
                        </button>
                      </div>
                    </div>

                    {/* Stage Surface Texture */}
                    <div
                      className={cn(
                        "space-y-3 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">
                            Stage Surface Texture
                          </div>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Apply a subtle paper, canvas, or parchment finish to
                            stage artwork
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 pt-0.5">
                          {stageTexture !== "none" && (() => {
                            const activeOpt = STAGE_TEXTURE_OPTIONS.find(
                              (o) => o.id === stageTexture,
                            );
                            const defaultVal =
                              activeOpt?.defaultIntensity ||
                              DEFAULT_STAGE_TEXTURE_INTENSITY;
                            return Math.abs(stageTextureIntensity - defaultVal) >
                              0.015 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleChangeStageTextureIntensity(defaultVal)
                                }
                                className={cn(
                                  "text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer",
                                  isDarkMode
                                    ? "text-amber-300"
                                    : "text-amber-700",
                                )}
                              >
                                Reset
                              </button>
                            ) : null;
                          })()}
                          <span
                            className={cn(
                              "text-xs font-mono tabular-nums whitespace-nowrap",
                              isDarkMode ? "text-[#c4a77d]" : "text-[#6b5b49]",
                            )}
                          >
                            {(() => {
                              const activeOpt = STAGE_TEXTURE_OPTIONS.find(
                                (o) => o.id === stageTexture,
                              );
                              if (!activeOpt || activeOpt.id === "none") {
                                return "Off";
                              }
                              return `${Math.round(stageTextureIntensity * 100)}%`;
                            })()}
                          </span>
                        </div>
                      </div>

                      <div
                        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                        role="radiogroup"
                        aria-label="Stage surface texture"
                      >
                        {STAGE_TEXTURE_OPTIONS.map((option) => {
                          const isActive = stageTexture === option.id;
                          const swatchIntensity = isActive
                            ? stageTextureIntensity
                            : option.defaultIntensity;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={isActive}
                              onClick={() => handleChangeStageTexture(option.id)}
                              className={cn(
                                "group text-left rounded-lg border overflow-hidden transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                                isActive
                                  ? isDarkMode
                                    ? "border-[#c4a77d] bg-[#241e19]"
                                    : "border-[#8b7355] bg-[#decaa9] shadow-xs"
                                  : isDarkMode
                                    ? "border-[#352c23] bg-[#141210] hover:border-[#5a4a3a]"
                                    : "border-[#dfd4c5] bg-[#decaa9]/75 hover:border-[#b9a68f]",
                              )}
                            >
                              <div
                                className={cn(
                                  "relative h-14 w-full overflow-hidden",
                                  option.id === "none"
                                    ? isDarkMode
                                      ? "bg-gradient-to-br from-[#1f1b17] to-[#0f0d0b]"
                                      : "bg-gradient-to-br from-[#f2ece0] to-[#dfd5c4]"
                                    : "bg-[#d6c9b4]",
                                )}
                              >
                                {option.id !== "none" && (
                                  <StageTextureOverlay
                                    texture={option.id}
                                    intensity={swatchIntensity}
                                    variant="swatch"
                                  />
                                )}
                                {isActive && (
                                  <div className="absolute top-1.5 right-1.5 rounded bg-[#8b7355] text-white p-0.5 shadow-sm">
                                    <Check className="w-2.5 h-2.5" />
                                  </div>
                                )}
                              </div>
                              <div className="px-2.5 py-2">
                                <div
                                  className={cn(
                                    "text-xs font-medium truncate",
                                    isDarkMode
                                      ? "text-[#ece6dd]"
                                      : "text-[#21150c]",
                                  )}
                                >
                                  {option.label}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {stageTexture !== "none" && (
                        <div className="space-y-1.5 pt-1">
                          <input
                            id="settings-stage-texture-intensity"
                            type="range"
                            min={Math.round(MIN_STAGE_TEXTURE_INTENSITY * 100)}
                            max={Math.round(MAX_STAGE_TEXTURE_INTENSITY * 100)}
                            step={1}
                            value={Math.round(stageTextureIntensity * 100)}
                            onChange={(e) =>
                              handleChangeStageTextureIntensity(
                                Number(e.target.value) / 100,
                              )
                            }
                            aria-label="Stage surface texture intensity"
                            className={cn(
                              "w-full h-2 rounded-lg appearance-none cursor-pointer",
                              isDarkMode
                                ? "bg-[#2e2822] accent-[#d4c5b0]"
                                : "bg-[#e2d8cb] accent-[#2c241a]",
                            )}
                          />
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span
                              className={cn(
                                isDarkMode
                                  ? "text-[#9c9284]"
                                  : "text-[#7a6b59]",
                              )}
                            >
                              {Math.round(MIN_STAGE_TEXTURE_INTENSITY * 100)}% Subtle
                            </span>
                            <span
                              className={cn(
                                isDarkMode
                                  ? "text-[#9c9284]"
                                  : "text-[#7a6b59]",
                              )}
                            >
                              {Math.round(MAX_STAGE_TEXTURE_INTENSITY * 100)}% Full
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Reading Speed */}
                    <div
                      className={cn(
                        "space-y-3 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <label
                            htmlFor="settings-reading-speed"
                            className="text-sm font-semibold block"
                          >
                            Reading Speed
                          </label>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Adjust voice narration &amp; Read One-by-One tempo
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {Math.abs(readingSpeed - 1.0) > 0.02 && (
                            <button
                              type="button"
                              onClick={() => handleSetReadingSpeed(1.0)}
                              className={cn(
                                "text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer",
                                isDarkMode
                                  ? "text-amber-300"
                                  : "text-amber-700",
                              )}
                            >
                              Reset
                            </button>
                          )}
                          <span
                            className={cn(
                              "font-mono text-sm font-semibold tabular-nums px-2.5 py-1 rounded-md border",
                              isDarkMode
                                ? "bg-[#211c18] border-[#383027] text-[#ece6dd]"
                                : "bg-[#decaa9] border-[#dfd4c5] text-[#21150c]",
                            )}
                          >
                            {formatReadingSpeed(readingSpeed)}
                          </span>
                        </div>
                      </div>

                      <input
                        id="settings-reading-speed"
                        type="range"
                        min="0.5"
                        max="2.5"
                        step="0.05"
                        value={clampReadingSpeed(readingSpeed)}
                        onChange={(e) =>
                          handleSetReadingSpeed(parseFloat(e.target.value))
                        }
                        className={cn(
                          "w-full h-2 rounded-lg appearance-none cursor-pointer",
                          isDarkMode
                            ? "bg-[#2e2822] accent-[#d4c5b0]"
                            : "bg-[#e2d8cb] accent-[#2c241a]",
                        )}
                      />

                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "text-[11px] tabular-nums",
                            isDarkMode ? "text-[#9c9284]" : "text-[#7a6b59]",
                          )}
                        >
                          0.5x Slower
                        </span>
                        <div className="flex items-center gap-1.5">
                          {[0.75, 1.0, 1.25, 1.5, 2.0].map((preset) => {
                            const isActive =
                              Math.abs(readingSpeed - preset) < 0.025;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => handleSetReadingSpeed(preset)}
                                className={cn(
                                  "px-2 py-0.5 rounded text-[11px] font-mono tabular-nums border transition-colors cursor-pointer",
                                  isActive
                                    ? isDarkMode
                                      ? "bg-[#d4c5b0] text-[#181512] border-transparent font-semibold"
                                      : "bg-[#2c241a] text-white border-transparent font-semibold"
                                    : isDarkMode
                                      ? "bg-[#211c18] border-[#352c23] text-[#b8afa2] hover:border-[#524538]"
                                      : "bg-[#decaa9] border-[#dfd4c5] text-[#3d2817] hover:border-[#b9a68f]",
                                )}
                              >
                                {formatReadingSpeed(preset)}
                              </button>
                            );
                          })}
                        </div>
                        <span
                          className={cn(
                            "text-[11px] tabular-nums",
                            isDarkMode ? "text-[#9c9284]" : "text-[#7a6b59]",
                          )}
                        >
                          2.5x Faster
                        </span>
                      </div>
                    </div>

                    {/* Narration & Auto-Advance */}
                    <div
                      className={cn(
                        "space-y-4 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">
                            Voice Narration
                          </div>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Read passages aloud using character voices
                          </p>
                        </div>
                        <div
                          className={cn(
                            "inline-flex items-center p-1 rounded-lg border shrink-0",
                            isDarkMode
                              ? "bg-[#141210] border-[#352c23]"
                              : "bg-[#f1e9dd] border-[#dfd4c5]",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!isAudioEnabled) setIsAudioEnabled(true);
                            }}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              isAudioEnabled
                                ? isDarkMode
                                  ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                                  : "bg-[#2c241a] text-white font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            On
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isAudioEnabled) {
                                handleStopAudio();
                                setIsAudioEnabled(false);
                              }
                            }}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              !isAudioEnabled
                                ? isDarkMode
                                  ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                                  : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            Off
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">
                            Immersive Reader
                          </div>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Highlight text word-by-word as it is read and sync
                            Shakespeare&apos;s Modern English translation
                          </p>
                        </div>
                        <div
                          className={cn(
                            "inline-flex items-center p-1 rounded-lg border shrink-0",
                            isDarkMode
                              ? "bg-[#141210] border-[#352c23]"
                              : "bg-[#f1e9dd] border-[#dfd4c5]",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setIsImmersiveReaderEnabled(true)}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              isImmersiveReaderEnabled
                                ? isDarkMode
                                  ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                                  : "bg-[#2c241a] text-white font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            On
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsImmersiveReaderEnabled(false)}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              !isImmersiveReaderEnabled
                                ? isDarkMode
                                  ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                                  : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            Off
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">
                            Auto-Advance
                          </div>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Automatically move to the next passage after audio
                            finishes
                          </p>
                        </div>
                        <div
                          className={cn(
                            "inline-flex items-center p-1 rounded-lg border shrink-0",
                            isDarkMode
                              ? "bg-[#141210] border-[#352c23]"
                              : "bg-[#f1e9dd] border-[#dfd4c5]",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setIsAutoAdvance(true)}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              isAutoAdvance
                                ? isDarkMode
                                  ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                                  : "bg-[#2c241a] text-white font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            On
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsAutoAdvance(false)}
                            className={cn(
                              "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                              !isAutoAdvance
                                ? isDarkMode
                                  ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                                  : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                                : isDarkMode
                                  ? "text-[#a89b8b] hover:text-white"
                                  : "text-[#6b5b49] hover:text-[#2d1f13]",
                            )}
                          >
                            Off
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold">
                              Variable Narration Pacing
                            </div>
                            <p
                              className={cn(
                                "text-xs mt-0.5",
                                isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                              )}
                            >
                              {isVariableNarrationPacing
                                ? "Dynamic cadence pauses longer after dialogue-heavy passages for a natural visual novel rhythm"
                                : "Static speed keeps a uniform delivery tempo and fixed transition delay on every passage"}
                            </p>
                          </div>
                          <div
                            className={cn(
                              "inline-flex items-center p-1 rounded-lg border shrink-0",
                              isDarkMode
                                ? "bg-[#141210] border-[#352c23]"
                                : "bg-[#f1e9dd] border-[#dfd4c5]",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => setIsVariableNarrationPacing(true)}
                              className={cn(
                                "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                                isVariableNarrationPacing
                                  ? isDarkMode
                                    ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                                    : "bg-[#2c241a] text-white font-semibold"
                                  : isDarkMode
                                    ? "text-[#a89b8b] hover:text-white"
                                    : "text-[#6b5b49] hover:text-[#2d1f13]",
                              )}
                            >
                              Dynamic
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsVariableNarrationPacing(false)}
                              className={cn(
                                "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                                !isVariableNarrationPacing
                                  ? isDarkMode
                                    ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                                    : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                                  : isDarkMode
                                    ? "text-[#a89b8b] hover:text-white"
                                    : "text-[#6b5b49] hover:text-[#2d1f13]",
                              )}
                            >
                              Static
                            </button>
                          </div>
                        </div>

                        {currentDialogue && (() => {
                          const nextCharId =
                            currentScene?.dialogue?.[currentDialogueIndex + 1]
                              ?.characterId;
                          const analysis = analyzePassageCadence({
                            text: currentDialogue.text,
                            characterId: currentDialogue.characterId,
                            nextCharacterId: nextCharId,
                            emotion: currentDialogue.emotion,
                          });
                          const previewPauseMs = computePostNarrationPauseMs({
                            text: currentDialogue.text,
                            characterId: currentDialogue.characterId,
                            nextCharacterId: nextCharId,
                            emotion: currentDialogue.emotion,
                            baseDelaySeconds: autoAdvanceDelay,
                            variablePacing: isVariableNarrationPacing,
                            readingSpeed,
                          });
                          const kindLabel =
                            analysis.cadenceKind === "dialogue-heavy"
                              ? "Dialogue-heavy passage"
                              : analysis.cadenceKind === "conversational"
                                ? "Conversational passage"
                                : "Narrative passage";
                          return (
                            <div
                              className={cn(
                                "px-3 py-2 rounded-lg border text-[11px] flex items-center justify-between gap-3",
                                isDarkMode
                                  ? "bg-[#211c18]/70 border-[#352c23] text-[#c7bba9]"
                                  : "bg-[#d4bc97] border-[#a78a61] text-[#3d2817]",
                              )}
                            >
                              <span>
                                Current: <strong className="font-semibold">{kindLabel}</strong>
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                {(previewPauseMs / 1000).toFixed(2)}s pause
                              </span>
                            </div>
                          );
                        })()}
                      </div>

                      {isAutoAdvance && (
                        <div
                          className={cn(
                            "p-3.5 rounded-lg border space-y-2.5",
                            isDarkMode
                              ? "bg-[#211c18] border-[#352c23]"
                              : "bg-[#decaa9]/80 border-[#a78a61]",
                          )}
                        >
                          <div className="flex justify-between items-center gap-2">
                            <label
                              htmlFor="settings-auto-advance-delay"
                              className="text-xs font-semibold"
                            >
                              {isVariableNarrationPacing
                                ? "Base Delay After Audio"
                                : "Delay After Audio"}
                            </label>
                            <span className="font-mono text-xs font-semibold tabular-nums">
                              {autoAdvanceDelay.toFixed(1)}s
                              {isVariableNarrationPacing ? " + dynamic" : ""}
                            </span>
                          </div>
                          <input
                            id="settings-auto-advance-delay"
                            type="range"
                            min="0"
                            max="5.0"
                            step="0.5"
                            value={autoAdvanceDelay}
                            onChange={(e) =>
                              setAutoAdvanceDelay(parseFloat(e.target.value))
                            }
                            className={cn(
                              "w-full h-1.5 rounded-lg appearance-none cursor-pointer",
                              isDarkMode
                                ? "bg-[#2e2822] accent-[#d4c5b0]"
                                : "bg-[#e2d8cb] accent-[#2c241a]",
                            )}
                          />
                        </div>
                      )}

                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "w-full rounded-lg flex items-center justify-between px-4 h-10 text-xs font-semibold cursor-pointer",
                          isDarkMode
                            ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                            : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                        )}
                        onClick={() => {
                          setIsSettingsOpen(false);
                          setIsVoiceSettingsOpen(true);
                        }}
                      >
                        <span className="flex items-center gap-2">
                          <Volume2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Character Voice Settings</span>
                        </span>
                        <ChevronRight className="w-4 h-4 opacity-60" />
                      </Button>
                    </div>

                    {/* Ambient Soundscapes & Light Thematic Music */}
                    <div
                      className={cn(
                        "space-y-3.5 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <Waves className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span className="text-sm font-semibold">
                              Ambient Atmosphere & Music
                            </span>
                          </div>
                          <p
                            className={cn(
                              "text-xs mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            Crossfades atmospheres across scenes &amp; mood metadata, or plays generated music
                          </p>
                        </div>
                        {ambientSoundscape !== "none" && (
                          <span
                            className={cn(
                              "text-[11px] font-medium tabular-nums shrink-0",
                              isDarkMode ? "text-amber-300" : "text-amber-700",
                            )}
                          >
                            {ambientSoundscape === "ambient-auto" && ambientSnapshot.resolvedAtmosphere
                              ? `Auto (${ambientSnapshot.resolvedAtmosphere.shortLabel})`
                              : getSoundscapeShortLabel(ambientSoundscape)}{" "}
                            · {Math.round(ambientVolume * 100)}%
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={cn(
                              "text-[11px] uppercase tracking-wider font-semibold",
                              isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                            )}
                          >
                            Ambient Atmosphere
                          </div>
                          {ambientSnapshot.bookMoods.length > 0 && (
                            <span
                              className={cn(
                                "text-[11px] truncate",
                                isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                              )}
                            >
                              Mood: {ambientSnapshot.bookMoods.join(" · ")}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {SOUNDSCAPE_OPTIONS.filter(
                            (o) =>
                              o.category === "auto" ||
                              o.category === "environment" ||
                              o.category === "none",
                          ).map((opt) => {
                            const isSelected = ambientSoundscape === opt.id;
                            const isAuto = opt.id === "ambient-auto";
                            const resolvedAtmo = isAuto
                              ? ambientSnapshot.resolvedAtmosphere
                              : null;

                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  soundscapeEngine.setSoundscape(opt.id);
                                }}
                                className={cn(
                                  "flex flex-col items-start p-3 text-left border rounded-lg transition-colors cursor-pointer",
                                  isAuto && "col-span-2",
                                  isSelected
                                    ? isDarkMode
                                      ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                                      : "bg-[#f8f1e4] border-amber-700/50 text-[#21150c]"
                                    : isDarkMode
                                      ? "border-[#352c23] bg-[#211c18] text-[#b8afa2] hover:bg-[#2a231c]"
                                      : "border-[#a78a61] bg-[#decaa9] text-[#3d2817] hover:bg-[#f6f1e7]",
                                )}
                              >
                                <div className="flex items-center justify-between w-full mb-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {renderAtmosphereIcon(
                                      opt.id,
                                      cn(
                                        "w-4 h-4 shrink-0",
                                        isSelected
                                          ? "text-amber-600 dark:text-amber-400"
                                          : isDarkMode
                                            ? "text-[#8c8275]"
                                            : "text-[#8c7b68]",
                                      ),
                                    )}
                                    <span className="text-xs font-semibold truncate">
                                      {opt.label}
                                    </span>
                                    {isAuto && resolvedAtmo && (
                                      <span
                                        className={cn(
                                          "text-[10px] font-medium px-1.5 py-0.5 rounded truncate",
                                          ambientSnapshot.isCrossfading
                                            ? "bg-amber-500/25 text-amber-300 animate-pulse"
                                            : isDarkMode
                                              ? "bg-amber-500/15 text-amber-300"
                                              : "bg-amber-100 text-amber-800",
                                        )}
                                      >
                                        {resolvedAtmo.label}
                                      </span>
                                    )}
                                  </div>
                                  {isSelected && (
                                    <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                </div>
                                <span
                                  className={cn(
                                    "text-[11px] line-clamp-2 leading-snug",
                                    isDarkMode
                                      ? "text-[#9c9284]"
                                      : "text-[#6b5b49]",
                                  )}
                                >
                                  {isAuto && resolvedAtmo
                                    ? `Matched: ${resolvedAtmo.reason}`
                                    : opt.description}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={cn(
                              "text-[11px] uppercase tracking-wider font-semibold",
                              isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                            )}
                          >
                            Light Thematic Music
                          </div>
                          {novel?.metadata?.title && (
                            <span
                              className={cn(
                                "text-[11px] truncate",
                                isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                              )}
                            >
                              Auto match: {soundscapeEngine.getMatchedThemeInfo().themeLabel}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {SOUNDSCAPE_OPTIONS.filter((o) => o.category === "music").map((opt) => {
                            const isSelected = ambientSoundscape === opt.id;
                            const isAuto = opt.id === "music-auto";
                            const matchedInfo = isAuto
                              ? soundscapeEngine.getMatchedThemeInfo()
                              : null;

                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  soundscapeEngine.setSoundscape(opt.id);
                                }}
                                className={cn(
                                  "flex flex-col items-start p-3 text-left border rounded-lg transition-colors cursor-pointer",
                                  isAuto && "col-span-2",
                                  isSelected
                                    ? isDarkMode
                                      ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                                      : "bg-[#f8f1e4] border-amber-700/50 text-[#21150c]"
                                    : isDarkMode
                                      ? "border-[#352c23] bg-[#211c18] text-[#b8afa2] hover:bg-[#2a231c]"
                                      : "border-[#a78a61] bg-[#decaa9] text-[#3d2817] hover:bg-[#f6f1e7]",
                                )}
                              >
                                <div className="flex items-center justify-between w-full mb-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {isAuto ? (
                                      <Sparkles
                                        className={cn(
                                          "w-4 h-4 shrink-0",
                                          isSelected
                                            ? "text-amber-600 dark:text-amber-400"
                                            : isDarkMode
                                              ? "text-[#8c8275]"
                                              : "text-[#8c7b68]",
                                        )}
                                      />
                                    ) : (
                                      <Music
                                        className={cn(
                                          "w-4 h-4 shrink-0",
                                          isSelected
                                            ? "text-amber-600 dark:text-amber-400"
                                            : isDarkMode
                                              ? "text-[#8c8275]"
                                              : "text-[#8c7b68]",
                                        )}
                                      />
                                    )}
                                    <span className="text-xs font-semibold truncate">
                                      {opt.label}
                                    </span>
                                    {isAuto && matchedInfo && (
                                      <span
                                        className={cn(
                                          "text-[10px] font-medium px-1.5 py-0.5 rounded truncate",
                                          isDarkMode
                                            ? "bg-amber-500/15 text-amber-300"
                                            : "bg-amber-100 text-amber-800",
                                        )}
                                      >
                                        {matchedInfo.themeLabel}
                                      </span>
                                    )}
                                  </div>
                                  {isSelected && (
                                    <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                </div>
                                <span
                                  className={cn(
                                    "text-[11px] line-clamp-2 leading-snug",
                                    isDarkMode
                                      ? "text-[#9c9284]"
                                      : "text-[#6b5b49]",
                                  )}
                                >
                                  {opt.description}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {ambientSoundscape !== "none" && (
                        <div
                          className={cn(
                            "p-3.5 rounded-lg border space-y-2",
                            isDarkMode
                              ? "bg-[#211c18] border-[#352c23]"
                              : "bg-[#decaa9]/80 border-[#a78a61]",
                          )}
                        >
                          <div className="flex justify-between items-center">
                            <label
                              htmlFor="settings-soundscape-volume"
                              className="text-xs font-semibold"
                            >
                              {isMusicSoundscape(ambientSoundscape)
                                ? "Background Music Volume"
                                : "Soundscape Volume"}
                            </label>
                            <span className="font-mono text-xs font-semibold tabular-nums">
                              {Math.round(ambientVolume * 100)}%
                            </span>
                          </div>
                          <input
                            id="settings-soundscape-volume"
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={ambientVolume}
                            onChange={(e) => {
                              soundscapeEngine.setVolume(
                                parseFloat(e.target.value),
                              );
                            }}
                            className={cn(
                              "w-full h-1.5 rounded-lg appearance-none cursor-pointer",
                              isDarkMode
                                ? "bg-[#2e2822] accent-amber-500"
                                : "bg-[#e2d8cb] accent-amber-600",
                            )}
                          />
                        </div>
                      )}
                    </div>

                    {/* Visuals & Cloud Sync */}
                    <div
                      className={cn(
                        "space-y-3 pt-5 border-t",
                        isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                      )}
                    >
                      <div className="text-sm font-semibold">
                        Visuals & Storage
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {user?.email === "jwalter1@gmail.com" && currentScene && (
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              "rounded-lg flex items-center justify-center gap-2 h-10 text-xs font-semibold cursor-pointer",
                              isDarkMode
                                ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                                : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                            )}
                            onClick={() => {
                              setIsSettingsOpen(false);
                              setIsBackgroundSelectorOpen(true);
                            }}
                          >
                            <ImageIcon className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span>Scene Background</span>
                          </Button>
                        )}

                      </div>

                      <div className="pt-1 space-y-2">
                        {user ? (
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              "w-full h-10 rounded-lg text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors",
                              isDarkMode
                                ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                                : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                            )}
                            onClick={() => {
                              setIsSettingsOpen(false);
                              handleManageAccount("account");
                            }}
                          >
                            <span>Account Settings &amp; Data Deletion</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              "w-full h-10 rounded-lg text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors",
                              isDarkMode
                                ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                                : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                            )}
                            onClick={() => {
                              setIsSettingsOpen(false);
                              handleLogin();
                            }}
                          >
                            <LogIn className="w-4 h-4 shrink-0" />
                            <span>Sign In (Apple / Google)</span>
                          </Button>
                        )}
                        <PWAInstallButton variant="settings" isDarkMode={isDarkMode} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div
                  className={cn(
                    "px-5 py-3.5 sm:px-6 border-t flex items-center justify-end shrink-0",
                    isDarkMode
                      ? "bg-[#1f1a16] border-[#352c23]"
                      : "bg-[#d4bc97] border-[#a78a61]",
                  )}
                >
                  <Button
                    type="button"
                    className={cn(
                      "h-9 px-6 rounded-lg text-xs font-sans font-semibold cursor-pointer transition-colors",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                        : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                    )}
                    onClick={() => setIsSettingsOpen(false)}
                    title="Close Settings (Esc)"
                  >
                    Done
                  </Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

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
        <AnimatePresence>
          {isRegenerateModalOpen && currentCharacter && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={cn(
                "fixed inset-0 z-[110] flex items-center justify-center modal-safe-backdrop bg-black/60 backdrop-blur-md",
                maximizedInlineModals.regeneratePortrait && "modal-maximized-backdrop",
              )}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
            >
              <Card
                className={cn(
                  "max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 rounded-none shadow-2xl border flex flex-col",
                  isDarkMode
                    ? "bg-[#191613] border-[#3d342b] text-[#ece6dd]"
                    : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
                  maximizedInlineModals.regeneratePortrait && "modal-maximized-panel",
                )}
              >
                <div className="flex items-start justify-between gap-3 mb-6 shrink-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "-ml-2 mt-0.5 h-9 w-9 rounded-none shrink-0 transition-colors",
                        isDarkMode
                          ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd] dark:hover:bg-[#26201b] dark:hover:text-[#ece6dd]"
                          : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                      )}
                      onClick={() => setIsRegenerateModalOpen(false)}
                      aria-label="Back"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </Button>
                    <div>
                      <h2 className="text-2xl font-serif font-bold">
                        Regenerate Portrait
                      </h2>
                      <p className="text-xs font-sans text-[#8b7355] uppercase tracking-widest mt-0.5">
                        {currentCharacter.name}
                      </p>
                    </div>
                  </div>
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedInlineModals.regeneratePortrait)}
                    onToggle={() => toggleInlineModalMaximize("regeneratePortrait")}
                    className={cn(
                      "h-9 w-9 rounded-none",
                      isDarkMode
                        ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]"
                        : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]",
                    )}
                  />
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <label className="text-xs font-sans font-semibold uppercase tracking-widest text-[#8b7355]">
                      Additional Instructions
                    </label>
                    <textarea
                      className={cn(
                        "w-full h-32 p-4 border rounded-none focus:outline-none transition-colors resize-none font-sans text-sm",
                        isDarkMode
                          ? "bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]"
                          : "bg-[#decaa9] border-[#9b7d53] text-[#21150c] placeholder:text-[#8c7d6b] focus:border-[#8b7355]",
                      )}
                      placeholder="e.g. 'Wearing a hat', 'Looking angry', 'In the rain'..."
                      value={spritePromptAddition}
                      onChange={(e) => setSpritePromptAddition(e.target.value)}
                    />
                    <p
                      className={cn(
                        "text-[11px] font-serif italic",
                        isDarkMode ? "text-[#9e8f7c]" : "text-[#6e5f4d]",
                      )}
                    >
                      These instructions will be appended to the base artistic
                      prompt.
                    </p>
                  </div>
                </div>

                <div className="mt-8 flex gap-4">
                  <Button
                    variant="outline"
                    className={cn(
                      "flex-1 rounded-none",
                      isDarkMode
                        ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#26201b] hover:text-white"
                        : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                    )}
                    onClick={() => {
                      setIsRegenerateModalOpen(false);
                      setSpritePromptAddition("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    className={cn(
                      "flex-1 rounded-none flex items-center justify-center gap-2",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                        : "bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]",
                    )}
                    onClick={() => {
                      generateSprite(
                        currentCharacter.id,
                        true,
                        spritePromptAddition,
                      );
                      setIsRegenerateModalOpen(false);
                      setSpritePromptAddition("");
                    }}
                  >
                    <Sparkles className="w-4 h-4" />
                    Regenerate
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Portrait History Modal */}
        <AnimatePresence>
          {isSpriteHistoryOpen && currentCharacter && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={cn(
                "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm",
                maximizedInlineModals.spriteHistory && "modal-maximized-backdrop",
              )}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
            >
              <Card
                className={cn(
                  "max-w-4xl w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 rounded-none shadow-2xl border flex flex-col",
                  isDarkMode
                    ? "bg-[#191613] border-[#3d342b] text-[#ece6dd]"
                    : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
                  maximizedInlineModals.spriteHistory && "modal-maximized-panel",
                )}
              >
                <div className="flex justify-between items-center mb-6 gap-3 shrink-0">
                  <div className="flex items-start gap-3">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "-ml-2 mt-0.5 h-9 w-9 rounded-none shrink-0 transition-colors",
                        isDarkMode
                          ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd] dark:hover:bg-[#26201b] dark:hover:text-[#ece6dd]"
                          : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                      )}
                      onClick={() => setIsSpriteHistoryOpen(false)}
                      aria-label="Back"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </Button>
                    <div>
                      <h2 className="text-2xl font-serif font-bold">
                        Portrait History
                      </h2>
                      <p className="text-xs font-sans text-[#8b7355] uppercase tracking-widest mt-0.5">
                        {currentCharacter.name}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "text-[10px] font-sans font-semibold uppercase tracking-widest rounded-none h-8 whitespace-nowrap shrink-0",
                        isDarkMode
                          ? "border-[#3d342b] bg-transparent text-[#d4c5b0] hover:bg-[#26201b] hover:text-white dark:bg-transparent dark:hover:bg-[#26201b] dark:hover:text-white"
                          : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-[#1a140f] dark:bg-[#decaa9] dark:hover:bg-[#dac7a8] dark:hover:text-[#1a140f]",
                      )}
                      onClick={() => loadS3Sprites()}
                    >
                      <RefreshCw className="w-3 h-3 mr-1" />
                      Sync Cloud
                    </Button>
                    <ModalMaximizeButton
                      isMaximized={Boolean(maximizedInlineModals.spriteHistory)}
                      onToggle={() => toggleInlineModalMaximize("spriteHistory")}
                      className={cn(
                        "h-8 w-8 rounded-none",
                        isDarkMode
                          ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]"
                          : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]",
                      )}
                    />
                  </div>
                </div>

                <div
                  className={cn(
                    "overflow-y-auto custom-scrollbar pr-4",
                    maximizedInlineModals.spriteHistory
                      ? "flex-1 min-h-0"
                      : "max-h-[70vh]",
                  )}
                >
                  {(() => {
                    const currentHistory =
                      spriteHistory[currentCharacter.id] || [];
                    const activeSprite = generatedSprites[currentCharacter.id];
                    const defaultSprite = currentCharacter.image;

                    // Combine them ensuring uniqueness, putting current active at the start
                    let displayList = [];
                    if (activeSprite) displayList.push(activeSprite);
                    displayList.push(...currentHistory);
                    if (defaultSprite) displayList.push(defaultSprite);

                    // Remove duplicates
                    displayList = Array.from(new Set(displayList));

                    if (displayList.length === 0) {
                      return (
                        <div className="flex flex-col items-center justify-center h-full text-[#8b7355]/70 space-y-4 py-20">
                          <History className="w-12 h-12 opacity-30" />
                          <p className="font-serif">
                            No previous portraits found.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                        {displayList.map((img, idx) => {
                          const isActive =
                            activeSprite === img ||
                            (!activeSprite && currentCharacter.image === img);
                          return (
                            <div
                              key={idx}
                              className={cn(
                                "relative aspect-[3/4] cursor-pointer group border-2 transition-colors duration-200 overflow-hidden",
                                isActive
                                  ? "border-[#c4a77d]"
                                  : isDarkMode
                                    ? "border-[#2e2822] hover:border-[#8b7355]"
                                    : "border-[#e2dacb] hover:border-[#8b7355]",
                              )}
                              onClick={async () => {
                                // Fast update
                                await persistSpriteAssignment(
                                  currentCharacter.id,
                                  img,
                                );

                                // Process upload if it's base64, then update with real URL
                                let finalUrl = img;
                                try {
                                  if (img.startsWith("data:")) {
                                    const base64Data = img.split(",")[1];
                                    const s3Res = await fetch(
                                      "/api/s3/upload",
                                      {
                                        method: "POST",
                                        headers: {
                                          "Content-Type": "application/json",
                                        },
                                        body: JSON.stringify({
                                          key: `novels/${selectedNovelId}/sprites/${currentCharacter.id}.jpg`,
                                          base64Data,
                                          contentType: "image/jpeg",
                                        }),
                                      },
                                    );
                                    if (s3Res.ok) {
                                      const s3Data = await s3Res.json();
                                      finalUrl = s3Data.url;
                                      // Sync to assignments.json now that we have a real URL
                                      await persistSpriteAssignment(
                                        currentCharacter.id,
                                        finalUrl,
                                      );
                                    }
                                  }
                                } catch (e) {
                                  console.error(
                                    "Failed to update active sprite in S3:",
                                    e,
                                  );
                                }

                                await saveToCache(
                                  "sprites",
                                  currentCharacter.id,
                                  finalUrl,
                                );

                                setIsSpriteHistoryOpen(false);
                              }}
                            >
                              <CachedAsset
                                src={img || ""}
                                alt={`${currentCharacter.name} portrait ${idx + 1}`}
                                className="w-full h-full object-cover grayscale-[0.05] sepia-[0.05]"
                                refreshKey={assetVersion}
                                store="sprites"
                              />
                              {img === currentCharacter.image && (
                                <div className="absolute top-2 left-2 px-2 py-0.5 bg-[#16120e]/85 backdrop-blur-md text-[9px] font-sans font-semibold uppercase tracking-widest text-[#e6dfd3] border border-[#96784e]/40 z-20">
                                  Default
                                </div>
                              )}
                              {isActive && (
                                <div className="absolute top-2 right-2 bg-[#16120e]/90 backdrop-blur-md text-amber-200 p-1 border border-amber-400/50 shadow-md z-20">
                                  <Check className="w-3 h-3" />
                                </div>
                              )}
                              <div className="absolute inset-0 bg-[#16120e]/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-10">
                                <span className="text-[#f5efe6] text-[10px] font-sans font-semibold uppercase tracking-widest">
                                  Select Portrait
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                <div className="mt-8 flex gap-4">
                  <Button
                    variant="outline"
                    className={cn(
                      "flex-1 rounded-none",
                      isDarkMode
                        ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#26201b] hover:text-white"
                        : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                    )}
                    onClick={() => setIsSpriteHistoryOpen(false)}
                  >
                    Close
                  </Button>
                  <Button
                    className={cn(
                      "flex-1 rounded-none",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                        : "bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]",
                    )}
                    onClick={() => {
                      setIsSpriteHistoryOpen(false);
                      setIsRegenerateModalOpen(true);
                    }}
                  >
                    Generate New
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Character Lore Overlay (Mobile & No-Portrait Desktop) */}
        <AnimatePresence>
          {isCharLoreOpen &&
            currentCharacter &&
            currentCharacter.id !== "narrator" && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={cn(
                  "fixed inset-0 z-[150] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm pointer-events-auto",
                  shouldShowSprite && "lg:hidden",
                  maximizedInlineModals.charLore && "modal-maximized-backdrop",
                )}
                onClick={() => setIsCharLoreOpen(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 12 }}
                  transition={{ duration: 0.18 }}
                  className={cn(
                    "max-w-lg w-full max-h-[var(--modal-safe-max-h)] flex flex-col pointer-events-auto",
                    maximizedInlineModals.charLore && "modal-maximized-panel",
                  )}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Card
                    className={cn(
                      "p-6 max-h-[var(--modal-safe-max-h)] overflow-y-auto shadow-2xl relative border rounded-none flex flex-col",
                      isDarkMode
                        ? "bg-[#181512] border-[#332a22] text-[#ece6dd]"
                        : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
                      maximizedInlineModals.charLore && "modal-maximized-panel",
                    )}
                  >
                    <div
                      className={cn(
                        "space-y-5",
                        maximizedInlineModals.charLore && "flex-1 flex flex-col min-h-0",
                      )}
                    >
                      <div className="flex justify-between items-start gap-3 pb-3 border-b border-[#96784e]/30 shrink-0">
                        <div className="min-w-0">
                          <h3 className="text-2xl font-serif font-bold leading-tight">
                            {currentCharacter.name}
                          </h3>
                          <p className="text-[11px] uppercase tracking-widest font-sans text-[#8b7355] mt-1">
                            {currentCharacter.gender === "female"
                              ? "Dramatis Personae · Female"
                              : "Dramatis Personae · Male"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <ModalMaximizeButton
                            isMaximized={Boolean(maximizedInlineModals.charLore)}
                            onToggle={() => toggleInlineModalMaximize("charLore")}
                            className={cn(
                              "h-9 w-9 rounded-none",
                              isDarkMode
                                ? "text-[#c9beae] hover:bg-white/10 hover:text-white"
                                : "text-[#8b7355] hover:bg-[#d4c5b0]/20 hover:text-[#2d1f13]",
                            )}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setIsCharLoreOpen(false)}
                            aria-label="Close character dossier"
                            className={cn(
                              "rounded-none shrink-0",
                              isDarkMode
                                ? "text-[#c9beae] hover:bg-white/10 hover:text-white"
                                : "text-[#8b7355] hover:bg-[#d4c5b0]/20 hover:text-[#2d1f13]",
                            )}
                          >
                            <X className="w-5 h-5" />
                          </Button>
                        </div>
                      </div>

                      <div
                        className={cn(
                          "space-y-5 overflow-y-auto pr-2 custom-scrollbar",
                          maximizedInlineModals.charLore
                            ? "flex-1 min-h-0"
                            : "max-h-[60vh]",
                        )}
                      >
                        {currentCharacter.description && (
                          <div>
                            <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                              01. Introduction
                            </h4>
                            <p
                              className={cn(
                                "text-sm leading-relaxed italic font-serif",
                                isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]",
                              )}
                            >
                              “{currentCharacter.description}”
                            </p>
                          </div>
                        )}

                        {currentCharacter.personality && (
                          <div className="pt-4 border-t border-[#96784e]/20">
                            <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                              02. Personality & Temperament
                            </h4>
                            <p
                              className={cn(
                                "text-sm leading-relaxed font-serif",
                                isDarkMode
                                  ? "text-[#dfd7ca]"
                                  : "text-[#21150c]/90",
                              )}
                            >
                              {currentCharacter.personality}
                            </p>
                          </div>
                        )}

                        {currentCharacter.relationships && (
                          <div className="pt-4 border-t border-[#96784e]/20">
                            <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                              03. Social Context
                            </h4>
                            <p
                              className={cn(
                                "text-sm leading-relaxed font-serif",
                                isDarkMode
                                  ? "text-[#dfd7ca]"
                                  : "text-[#21150c]/90",
                              )}
                            >
                              {currentCharacter.relationships}
                            </p>
                          </div>
                        )}

                        {currentCharacter.significance && (
                          <div className="pt-4 border-t border-[#96784e]/20">
                            <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                              04. Literary Significance
                            </h4>
                            <p
                              className={cn(
                                "text-sm leading-relaxed font-serif",
                                isDarkMode
                                  ? "text-[#dfd7ca]"
                                  : "text-[#21150c]/90",
                              )}
                            >
                              {currentCharacter.significance}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[#96784e]/30 flex justify-between items-center gap-3">
                      <div className="text-[10px] uppercase tracking-widest font-sans text-[#8b7355] truncate">
                        <span>
                          {novel?.metadata.author
                            ? `${novel.metadata.author} Archives`
                            : "Literary Archives"}
                        </span>
                        {novel?.metadata.translatedBy && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>Translated by {novel.metadata.translatedBy}</span>
                          </>
                        )}
                        {novel?.metadata.year && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{novel.metadata.year} Edition</span>
                          </>
                        )}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setIsCharLoreOpen(false);
                          setDramatisPersonaeInitialCharId(currentCharacter.id);
                          setIsDramatisPersonaeOpen(true);
                        }}
                        className={cn(
                          "h-8 px-3 text-xs rounded-none whitespace-nowrap shrink-0",
                          isDarkMode
                            ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white"
                            : "border-[#c9beae] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                        )}
                      >
                        Browse Full Cast
                      </Button>
                    </div>
                  </Card>
                </motion.div>
              </motion.div>
            )}
        </AnimatePresence>

        {/* Navigation Modal */}
        <AnimatePresence>
          {isNavOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={cn(
                "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/40 backdrop-blur-sm",
                maximizedInlineModals.nav && "modal-maximized-backdrop",
              )}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
            >
              <Card
                className={cn(
                  "max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 bg-[#decaa9] rounded-none shadow-2xl",
                  maximizedInlineModals.nav && "modal-maximized-panel",
                )}
              >
                <div className="flex items-center justify-between gap-3 mb-6">
                  <div className="flex items-center gap-3">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-ml-2 text-[#1b1109] hover:bg-[#bca076] hover:text-[#241910] dark:hover:bg-gray-100 dark:hover:text-[#241910]"
                      onClick={() => setIsNavOpen(false)}
                      aria-label="Back"
                    >
                      <ChevronLeft className="w-6 h-6" />
                    </Button>
                    <h2 className="text-2xl font-bold">Jump to Dialog</h2>
                  </div>
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedInlineModals.nav)}
                    onToggle={() => toggleInlineModalMaximize("nav")}
                    className="h-9 w-9 rounded-none text-[#1b1109] hover:bg-[#bca076]"
                  />
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-gray-500 uppercase tracking-widest">
                      Dialogue Step
                    </label>
                    <div className="flex items-center gap-4">
                      <input
                        type="range"
                        min="0"
                        max={currentScene.dialogue.length - 1}
                        value={currentDialogueIndex}
                        onChange={(e) => {
                          handleStopAudio();
                          setCurrentDialogueIndex(parseInt(e.target.value));
                        }}
                        className="flex-1 h-2 bg-[#b79a70] rounded-lg appearance-none cursor-pointer accent-[#1a1a1a]"
                      />
                      <span className="font-mono text-lg w-12 text-center">
                        {currentDialogueIndex} / {currentScene.dialogue.length}
                      </span>
                    </div>
                  </div>

                  {currentChapter.scenes.length > 1 && (
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-gray-500 uppercase tracking-widest">
                        Scene
                      </label>
                      <div className="grid grid-cols-1 gap-2">
                        {currentChapter.scenes.map((scene, idx) => (
                          <Button
                            key={idx}
                            variant={
                              idx === currentSceneIndex ? "default" : "outline"
                            }
                            className="justify-start rounded-none"
                            onClick={() => {
                              handleStopAudio();
                              setCurrentSceneIndex(idx);
                              setCurrentDialogueIndex(0);
                            }}
                          >
                            {scene.title}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  className="w-full mt-8 bg-[#1a1a1a] text-white rounded-none"
                  onClick={() => setIsNavOpen(false)}
                >
                  Close
                </Button>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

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
              onClick={() => setIsAdminOpen(false)}
            >
              <div
                className={cn(
                  "mx-auto relative transition-[max-width] duration-200",
                  adminActiveTab === "costs" ? "max-w-6xl" : "max-w-4xl",
                  maximizedInlineModals.admin && "max-w-none w-full min-h-full",
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-end sm:justify-between gap-2 mb-1.5 sm:mb-1 px-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Close asset manager"
                    className="text-white hover:bg-white/20 rounded-full min-h-[44px] min-w-[44px]"
                    onClick={() => setIsAdminOpen(false)}
                  >
                    <X className="w-6 h-6" />
                  </Button>
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedInlineModals.admin)}
                    onToggle={() => toggleInlineModalMaximize("admin")}
                    className="text-white hover:bg-white/20 rounded-full min-h-[44px] min-w-[44px]"
                    iconClassName="w-5 h-5"
                  />
                </div>
                {(() => {
                  const isAdminManagingActiveReaderNovel = Boolean(
                    selectedNovelId && adminNovelId === selectedNovelId,
                  );
                  return (
                    <Suspense fallback={<ModalLoadingFallback isDarkMode={isDarkMode} />}>
                      <AdminPanel
                        novels={allMetadata}
                        user={user}
                        assetVersion={assetVersion}
                        onUpdateAssetVersion={setAssetVersion}
                        activeTab={adminActiveTab}
                        onActiveTabChange={setAdminActiveTab}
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
                landingModalNovel ? resolveLandingCharacterSprite : resolveCharacterSprite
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
                landingModalNovel ? resolveLandingCharacterSprite : resolveCharacterSprite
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
                handleSaveHighlight(passageText, aiAnswer, "companion");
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
              const target = vocabHoverTargetRef.current || (
                selectedNovelId
                  ? { novelId: selectedNovelId, version: activeBookVersion }
                  : null
              );
              if (!target) return;
              const res = await removeBookVocabWord({
                novelId: target.novelId,
                version: target.version,
                entry,
                uid: user?.uid,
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
              onVocabEntriesUpdated={(updatedNovelId, updatedVersion, entries) => {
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
                await handleRefreshLibrary();
              }}
              onBookDeleted={async (deletedId) => {
                if (selectedNovelId === deletedId) {
                  setSelectedNovelId(null);
                  setNovel(null);
                }
                await handleRefreshLibrary();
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
              onToggleSectionBookmark={handleToggleSearchSectionBookmark}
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
        <OfflineIndicator />
      </>
    );
  }
}
