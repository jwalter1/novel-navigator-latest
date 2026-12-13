import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Play,
  Pause,
  Volume2,
  VolumeX,
  BookOpen,
  Search,
  X,
  Highlighter,
  MessageSquare,
  Settings,
  Maximize2,
  Minimize2,
  Sparkles,
  Image as ImageIcon,
  RefreshCw,
  Loader2,
  LogIn,
  ArrowDownToLine,
  Filter,
  Home,
  BookOpenCheck,
  Languages,
  BookA,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { shouldAutoFocusDropdownInput } from "../lib/platform";
import { Novel, Chapter, Scene, Character, BookVersion } from "../types";
import { Bookmark, Highlight, saveToCache } from "../services/cacheService";
import {
  SoundscapeType,
} from "../services/soundscapeService";
import { AmbientAtmosphereSelector } from "./AmbientAtmosphereSelector";
import { SelectedCharacterVoiceTarget } from "./CharacterVoiceModal";
import { CachedAsset, preloadCachedAsset, evictAssetFromMemoryCache } from "./CachedAsset";
import {
  StageTextureOverlay,
  StageTextureType,
  DEFAULT_STAGE_TEXTURE_INTENSITY,
} from "./StageTextureOverlay";
import { ReaderNovelTimer } from "./ReaderNovelTimer";
import { SessionGoalTimerButton } from "./SessionGoalTimer";
import { ReadingSpeedControl } from "./ReadingSpeedControl";
import {
  useDialoguePageDirection,
} from "./DialoguePageTurn";
import {
  searchChaptersAndScenes,
  splitHighlightSegments,
} from "../lib/quickJumpSearch";
import {
  CharacterMoodBadgeInfo,
} from "../utils/characterMood";
import { CharacterHoverCard } from "./CharacterHoverCard";
import { User } from "../firebase";
import {
  ReaderVocabLookup,
} from "../lib/vocabularyExtractor";
import { computeSilentReadingTiming } from "../lib/narrationPacing";
import { ReadingMilestoneProgressBar } from "./ReadingMilestoneProgressBar";
import { silentPlaybackProgressStore } from "../lib/audioProgressStore";
import {
  StackedDialogueRow,
  StackedRowHandlers,
  StackedFontSizePreset,
} from "./StackedDialogueRow";
import type { QuoteSharePayload } from "../lib/quoteImageGenerator";

type FontSizePreset = StackedFontSizePreset;

const EMPTY_BOOKMARKS: Bookmark[] = [];
const EMPTY_HIGHLIGHTS: Highlight[] = [];

const FONT_SIZE_LABELS: Record<FontSizePreset, string> = {
  sm: "S",
  base: "M",
  lg: "L",
  xl: "XL",
};

const stripBgCacheKey = (url: string): string => {
  if (!url) return "";
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.delete("t");
    parsed.searchParams.delete("v");
    parsed.searchParams.delete("assetVersion");
    return parsed.toString();
  } catch {
    return url.split("?")[0].split("&")[0];
  }
};

export interface StackedReaderViewProps {
  novel: Novel;
  selectedNovelId: string;
  activeVersion: BookVersion;
  chapters: Chapter[];
  currentChapter: Chapter;
  currentChapterIndex: number;
  currentScene: Scene;
  currentSceneIndex: number;
  currentDialogueIndex: number;
  currentAbsoluteDialogueIndex: number;
  totalBookDialogues: number;
  characters: Record<string, Character>;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onSwitchToVisualStage: () => void;
  onBackToBookMenu: () => void;
  onBackToLibrary: () => void;
  onSelectChapter: (chapterIndex: number) => void;
  onSelectScene: (sceneIndex: number) => void;
  onJumpToChapterScene: (chapterIndex: number, sceneIndex: number) => void;
  onOpenQuickJump: () => void;
  onSelectDialogue: (
    dialogueIndex: number,
    options?: {
      chapterIndex?: number;
      sceneIndex?: number;
      startReadingOneByOne?: boolean;
      forceReplay?: boolean;
    },
  ) => void;
  onNextDialogue: () => void;
  onPrevDialogue: () => void;
  isAudioEnabled: boolean;
  onToggleAudioEnabled: () => void;
  isAudioPlaying: boolean;
  isAudioPaused: boolean;
  isAudioLoading: boolean;
  isAudioStarting?: boolean;
  isAutoAdvancePending?: boolean;
  isAutoAdvance: boolean;
  onSetAutoAdvance: (val: boolean) => void;
  isManualPaused: boolean;
  onSetManualPaused: (val: boolean) => void;
  onTogglePlayPause: () => void;
  onStartOneByOneFromCurrent: () => void;
  onRegenerateAudio?: () => void;
  readingSpeed: number;
  onSetReadingSpeed: (speed: number) => void;
  onCycleReadingSpeed: () => void;
  ambientSoundscape: SoundscapeType;
  ambientVolume: number;
  onCycleSoundscape: () => void;
  cachedBackgroundUrl: string | null;
  stageTexture?: StageTextureType;
  stageTextureIntensity?: number;
  resolveBackground: (
    chapterIdx: number,
    sceneIdx: number,
    dialogueIdx: number,
  ) => string;
  mainImageRefreshKey: number;
  onRefreshBackground: (
    chapterIndex?: number,
    sceneIndex?: number,
    dialogueIndex?: number,
  ) => void;
  resolveCharacterSprite: (charId: string) => string;
  isCurrentCharSpriteGenerating?: boolean;
  assetVersion: number;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  bookChatsCount: number;
  vocabCount?: number;
  onBookmarkDialogue: (
    dialogueIndex: number,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onHighlightDialogue: (
    dialogueIndex: number,
    text: string,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onAnnotateDialogue: (
    dialogueIndex: number,
    text: string,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onAskCompanionDialogue: (
    dialogueIndex: number,
    text: string,
    chapterIndex?: number,
    sceneIndex?: number,
  ) => void;
  onOpenBookmarksModal: (tab?: "bookmarks" | "highlights") => void;
  onOpenVocabularyModal: () => void;
  onOpenChatModal: () => void;
  onOpenProgressModal: () => void;
  onOpenDramatisPersonae: (charId?: string | null) => void;
  onOpenRelationshipMap: (charId?: string | null) => void;
  onOpenVoiceModal: (target: SelectedCharacterVoiceTarget) => void;
  onOpenSettingsModal: () => void;
  onOpenBackgroundSelector?: () => void;
  getCurrentNovelSessionSeconds: () => number;
  onOpenSessionLog: () => void;
  onOpenReadingHistory?: () => void;
  user: User | null;
  onLogin: () => void;
  onLogout: () => void;
  errorMessage: string | null;
  sideNotesSlot?: React.ReactNode;
  isImmersiveReaderEnabled: boolean;
  onToggleImmersiveReader: () => void;
  isVariableNarrationPacing: boolean;
  readerTypography?: "serif" | "sans";
  audioPlaybackProgress?: number;
  isShakespeareWork?: boolean;
  onScrollPassageChange?: (loc: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  }) => void;
  onReadingActivity?: () => void;
  recentlyAppliedHighlight?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    text: string;
    appliedAt: number;
  } | null;
  activeSelectionRange?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    start: number;
    end: number;
  } | null;
  hasActiveSelection?: boolean;
  onClearSelection?: () => void;
  onWordDoubleClick?: (params: {
    element: HTMLElement;
    text: string;
    clientX: number;
    clientY: number;
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  }) => void;
  vocabLookup?: ReaderVocabLookup | null;
  onVocabWordHover?: (targetEl: HTMLElement | null) => void;
  onShareQuote?: (payload: QuoteSharePayload) => void;
  onViewReady?: () => void;
  jumpRequestNonce?: number;
}

export const StackedReaderView: React.FC<StackedReaderViewProps> = React.memo(({
  novel,
  selectedNovelId,
  activeVersion,
  chapters,
  currentChapter,
  currentChapterIndex,
  currentScene,
  currentSceneIndex,
  currentDialogueIndex,
  currentAbsoluteDialogueIndex,
  totalBookDialogues,
  characters,
  isDarkMode,
  onToggleDarkMode,
  isFullscreen,
  onToggleFullscreen,
  onSwitchToVisualStage,
  onBackToBookMenu,
  onBackToLibrary,
  onSelectChapter,
  onSelectScene,
  onJumpToChapterScene,
  onOpenQuickJump,
  onSelectDialogue,
  onNextDialogue,
  onPrevDialogue,
  isAudioEnabled,
  onToggleAudioEnabled,
  isAudioPlaying,
  isAudioPaused,
  isAudioLoading,
  isAudioStarting = false,
  isAutoAdvancePending = false,
  isAutoAdvance,
  onSetAutoAdvance,
  isManualPaused,
  onSetManualPaused,
  onTogglePlayPause,
  onStartOneByOneFromCurrent,
  onRegenerateAudio,
  readingSpeed,
  onSetReadingSpeed,
  onCycleReadingSpeed: _onCycleReadingSpeed,
  ambientSoundscape,
  ambientVolume,
  onCycleSoundscape,
  cachedBackgroundUrl,
  stageTexture = "none",
  stageTextureIntensity = DEFAULT_STAGE_TEXTURE_INTENSITY,
  resolveBackground,
  mainImageRefreshKey,
  onRefreshBackground,
  resolveCharacterSprite,
  isCurrentCharSpriteGenerating = false,
  assetVersion,
  bookmarks,
  highlights,
  bookChatsCount,
  vocabCount = 0,
  onBookmarkDialogue,
  onHighlightDialogue,
  onAnnotateDialogue,
  onAskCompanionDialogue,
  onOpenBookmarksModal,
  onOpenVocabularyModal,
  onOpenChatModal,
  onOpenProgressModal,
  onOpenDramatisPersonae,
  onOpenRelationshipMap,
  onOpenVoiceModal,
  onOpenSettingsModal,
  onOpenBackgroundSelector,
  getCurrentNovelSessionSeconds,
  onOpenSessionLog,
  onOpenReadingHistory,
  user,
  onLogin,
  onLogout,
  errorMessage,
  sideNotesSlot,
  isImmersiveReaderEnabled,
  onToggleImmersiveReader,
  isVariableNarrationPacing,
  readerTypography = "serif",
  isShakespeareWork = false,
  onScrollPassageChange,
  onReadingActivity,
  recentlyAppliedHighlight = null,
  activeSelectionRange = null,
  hasActiveSelection = false,
  onClearSelection,
  onWordDoubleClick,
  vocabLookup = null,
  onVocabWordHover,
  onShareQuote,
  onViewReady,
  jumpRequestNonce = 0,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const clickSelectTimerRef = useRef<number | null>(null);
  const touchTapStateRef = useRef<{
    startX: number;
    startY: number;
    lastTapX: number;
    lastTapY: number;
    lastTapAt: number;
  }>({
    startX: 0,
    startY: 0,
    lastTapX: 0,
    lastTapY: 0,
    lastTapAt: 0,
  });

  useEffect(() => {
    return () => {
      if (clickSelectTimerRef.current !== null) {
        window.clearTimeout(clickSelectTimerRef.current);
      }
    };
  }, []);
  const pageDirection = useDialoguePageDirection({
    novelId: selectedNovelId,
    chapterIndex: currentChapterIndex,
    sceneIndex: currentSceneIndex,
    dialogueIndex: currentDialogueIndex,
  });

  const chapterTransitionStateRef = useRef<{
    novelId: string | null;
    version: BookVersion;
    chapterIndex: number;
    genByChapter: Record<number, number>;
  }>({
    novelId: selectedNovelId,
    version: activeVersion,
    chapterIndex: currentChapterIndex,
    genByChapter: {},
  });

  if (
    chapterTransitionStateRef.current.novelId !== selectedNovelId ||
    chapterTransitionStateRef.current.version !== activeVersion
  ) {
    chapterTransitionStateRef.current = {
      novelId: selectedNovelId,
      version: activeVersion,
      chapterIndex: currentChapterIndex,
      genByChapter: {},
    };
  } else if (
    chapterTransitionStateRef.current.chapterIndex !== currentChapterIndex
  ) {
    const prevCount =
      chapterTransitionStateRef.current.genByChapter[currentChapterIndex] || 0;
    chapterTransitionStateRef.current.genByChapter = {
      ...chapterTransitionStateRef.current.genByChapter,
      [currentChapterIndex]: prevCount + 1,
    };
    chapterTransitionStateRef.current.chapterIndex = currentChapterIndex;
  }

  const chapterFadeGenerations = chapterTransitionStateRef.current.genByChapter;

  const [fontSize, setFontSize] = useState<FontSizePreset>(() => {
    try {
      const saved = localStorage.getItem("stackedReaderFontSize");
      if (saved === "sm" || saved === "base" || saved === "lg" || saved === "xl") {
        return saved;
      }
    } catch {}
    return "lg";
  });

  const [showSceneArt, setShowSceneArt] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("stackedReaderShowArt");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });

  const [autoFollow, setAutoFollow] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("stackedReaderAutoFollow");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });

  const [hoveredPortraitCard, setHoveredPortraitCard] = useState<{
    speaker: Character;
    mood: CharacterMoodBadgeInfo | null;
    spriteUrl: string;
    rect: { left: number; top: number; right: number; bottom: number };
  } | null>(null);

  const [showModernEnglish, setShowModernEnglish] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("stackedReaderShowModernEnglish");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });

  // Silent paced one-by-one reading state (used when voice narration is muted)
  const [isSilentPacedPlaying, setIsSilentPacedPlaying] = useState(
    () => !isAudioEnabled,
  );
  const isCurrentCharSpriteGeneratingRef = useRef(isCurrentCharSpriteGenerating);
  isCurrentCharSpriteGeneratingRef.current = isCurrentCharSpriteGenerating;
  const waitingForSpriteSilentAdvanceRef = useRef<{
    chapter: number;
    scene: number;
    dialogue: number;
  } | null>(null);

  // Dropdown & filter states
  const [openNavMenu, setOpenNavMenu] = useState<"chapter" | "scene" | "passage" | null>(null);
  const [navSearchQuery, setNavSearchQuery] = useState("");
  const [isFilterBarOpen, setIsFilterBarOpen] = useState(false);
  const [sceneTextFilter, setSceneTextFilter] = useState("");
  const [speakerFilter, setSpeakerFilter] = useState<string>("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isActiveOffscreen, setIsActiveOffscreen] = useState(false);

  // Flattened scene directory for continuous bi-directional infinite scroll
  const flatScenes = useMemo(() => {
    const list: Array<{
      flatIndex: number;
      chapterIndex: number;
      sceneIndex: number;
      chapter: Chapter;
      scene: Scene;
      key: string;
    }> = [];
    chapters.forEach((chap, cIdx) => {
      (chap.scenes || []).forEach((sc, sIdx) => {
        list.push({
          flatIndex: list.length,
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          chapter: chap,
          scene: sc,
          key: `${cIdx}-${sIdx}`,
        });
      });
    });
    return list;
  }, [chapters]);

  const flatIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of flatScenes) {
      map.set(item.key, item.flatIndex);
    }
    return map;
  }, [flatScenes]);

  const activeFlatIndex =
    flatIndexByKey.get(`${currentChapterIndex}-${currentSceneIndex}`) ?? 0;

  // Render window [start, end] across flatScenes for infinite scrolling (pre-mount 2 scenes ahead)
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>(
    () => ({
      start: Math.max(0, activeFlatIndex),
      end: Math.min(Math.max(0, flatScenes.length - 1), activeFlatIndex + 2),
    }),
  );

  // Scroll-driven focal coordinate (separate from active playback coordinates so scrolling doesn't trigger TTS)
  const [isScrollFocusing, setIsScrollFocusing] = useState(false);
  const [scrollFocalLocation, setScrollFocalLocation] = useState<{
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  } | null>(null);
  const [isUserScrollDetached, setIsUserScrollDetached] = useState(false);
  const isUserScrollDetachedRef = useRef(false);

  // Smooth crossfading background state (never blanks out between scene transitions)
  const [displayedBg, setDisplayedBg] = useState<{
    key: string;
    url: string;
    alt: string;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});
  const navDropdownRef = useRef<HTMLDivElement | null>(null);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const smoothScrollRafRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const pendingPrependRef = useRef<{
    prevScrollHeight: number;
    prevScrollTop: number;
  } | null>(null);
  const lastExpandAtRef = useRef(0);
  const bgUrlCacheRef = useRef<Map<string, string>>(new Map());
  const decodedBgImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const lastBgRefreshKeyRef = useRef(mainImageRefreshKey);
  const onViewReadyRef = useRef(onViewReady);
  onViewReadyRef.current = onViewReady;
  const viewSessionKey = selectedNovelId ? `${selectedNovelId}:${activeVersion}` : "";
  const lastWindowSessionKeyRef = useRef(viewSessionKey);
  const [bgSettledSessionKey, setBgSettledSessionKey] = useState<string>("");
  const notifiedViewReadyKeyRef = useRef<string>("");

  useEffect(() => {
    try {
      localStorage.setItem("stackedReaderFontSize", fontSize);
    } catch {}
  }, [fontSize]);

  useEffect(() => {
    try {
      localStorage.setItem("stackedReaderShowArt", String(showSceneArt));
    } catch {}
  }, [showSceneArt]);

  useEffect(() => {
    try {
      localStorage.setItem("stackedReaderAutoFollow", String(autoFollow));
    } catch {}
  }, [autoFollow]);

  useEffect(() => {
    try {
      localStorage.setItem("stackedReaderShowModernEnglish", String(showModernEnglish));
    } catch {}
  }, [showModernEnglish]);

  const lastHandledJumpNonceRef = useRef<number>(jumpRequestNonce);
  const pendingForceScrollRef = useRef<boolean>(
    jumpRequestNonce > 0 || currentDialogueIndex > 0,
  );
  const pendingJumpUsedWindowResetRef = useRef<boolean>(false);

  // Re-center infinite scroll window when edition or chapter/scene jumps outside rendered range
  useEffect(() => {
    const sessionChanged = lastWindowSessionKeyRef.current !== viewSessionKey;
    const isExplicitJump = jumpRequestNonce !== lastHandledJumpNonceRef.current;

    if (sessionChanged) {
      lastWindowSessionKeyRef.current = viewSessionKey;
      isUserScrollDetachedRef.current = false;
      setIsUserScrollDetached(false);
    }

    if (isExplicitJump) {
      lastHandledJumpNonceRef.current = jumpRequestNonce;
      pendingForceScrollRef.current = true;
      isUserScrollDetachedRef.current = false;
      setIsUserScrollDetached(false);
      setIsScrollFocusing(false);
      setScrollFocalLocation(null);
      setSceneTextFilter("");
      setSpeakerFilter("all");
    }

    const detached = !sessionChanged && !isExplicitJump && isUserScrollDetachedRef.current;

    setWindowRange((prev) => {
      if (flatScenes.length === 0) return { start: 0, end: 0 };
      const maxIdx = flatScenes.length - 1;
      const clampedActive = Math.max(0, Math.min(maxIdx, activeFlatIndex));
      if (clampedActive >= prev.start && clampedActive <= prev.end) {
        pendingJumpUsedWindowResetRef.current = false;
        // Keep at least two lookahead scenes mounted below the active scene for instant transitions
        const desiredEnd = Math.min(maxIdx, Math.max(prev.end, clampedActive + 2));
        if (desiredEnd === prev.end && prev.end <= maxIdx) return prev;
        return { start: Math.min(prev.start, clampedActive), end: desiredEnd };
      }
      if (detached) {
        // User manually repositioned scroll; keep their current scene window intact until they jump back
        return {
          start: Math.max(0, Math.min(maxIdx, prev.start)),
          end: Math.max(0, Math.min(maxIdx, prev.end)),
        };
      }
      pendingJumpUsedWindowResetRef.current = true;
      return {
        start: clampedActive,
        end: Math.min(maxIdx, clampedActive + 2),
      };
    });
    if (!detached) {
      setIsScrollFocusing(false);
      setScrollFocalLocation(null);
    }
  }, [activeFlatIndex, flatScenes.length, selectedNovelId, activeVersion, viewSessionKey, jumpRequestNonce]);

  // Keep focal location synced to playback whenever active passage steps forward/backward
  // (unless the user manually repositioned the scroll)
  useEffect(() => {
    if (isUserScrollDetachedRef.current) {
      const raf = requestAnimationFrame(() => {
        const c = scrollContainerRef.current;
        if (!c) return;
        const cRect = c.getBoundingClientRect();
        const activeKey = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
        const activeEl = rowRefs.current[activeKey];
        if (activeEl && activeEl.isConnected) {
          const rRect = activeEl.getBoundingClientRect();
          const outOfView =
            rRect.bottom < cRect.top + 48 || rRect.top > cRect.bottom - 64;
          setIsActiveOffscreen(outOfView);
        } else {
          setIsActiveOffscreen(true);
        }
      });
      return () => cancelAnimationFrame(raf);
    }
    setIsScrollFocusing(false);
    setScrollFocalLocation(null);
  }, [currentChapterIndex, currentSceneIndex, currentDialogueIndex]);

  // Preserve visual scroll offset seamlessly when prepending earlier scenes above viewport
  useLayoutEffect(() => {
    const pending = pendingPrependRef.current;
    const container = scrollContainerRef.current;
    if (!pending || !container) return;
    const heightDelta = container.scrollHeight - pending.prevScrollHeight;
    if (heightDelta > 0) {
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      isProgrammaticScrollRef.current = true;
      container.scrollTop = pending.prevScrollTop + heightDelta;
      lastScrollTopRef.current = container.scrollTop;
      programmaticScrollTimerRef.current = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
        programmaticScrollTimerRef.current = null;
      }, 120);
    }
    pendingPrependRef.current = null;
  }, [windowRange.start]);

  // Cleanup any created background blob URLs, decoded bitmaps, and scroll animations on unmount
  useEffect(() => {
    const cache = bgUrlCacheRef.current;
    const decoded = decodedBgImagesRef.current;
    return () => {
      if (smoothScrollRafRef.current !== null) {
        cancelAnimationFrame(smoothScrollRafRef.current);
        smoothScrollRafRef.current = null;
      }
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      for (const val of cache.values()) {
        if (val.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(val);
          } catch {}
        }
      }
      cache.clear();
      decoded.clear();
    };
  }, []);

  // Close chapter/scene dropdown on outside click
  useEffect(() => {
    if (!openNavMenu) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target instanceof Element &&
        target.closest("[data-nav-dropdown-backdrop='true']")
      ) {
        return;
      }
      if (
        navDropdownRef.current &&
        target &&
        !navDropdownRef.current.contains(target)
      ) {
        setOpenNavMenu(null);
        setNavSearchQuery("");
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenNavMenu(null);
        setNavSearchQuery("");
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleEscape, true);
    };
  }, [openNavMenu]);

  // Stop silent paced mode if audio gets enabled
  useEffect(() => {
    if (isAudioEnabled && isSilentPacedPlaying) {
      setIsSilentPacedPlaying(false);
      silentPlaybackProgressStore.reset();
    }
  }, [isAudioEnabled, isSilentPacedPlaying]);

  const activeDialogue = currentScene?.dialogue?.[currentDialogueIndex];

  // Visual focal location drives the ambient full-bleed background and header chapter/scene indicator
  const visualLocation = useMemo(() => {
    if (isScrollFocusing && scrollFocalLocation) {
      return scrollFocalLocation;
    }
    return {
      chapterIndex: currentChapterIndex,
      sceneIndex: currentSceneIndex,
      dialogueIndex: currentDialogueIndex,
    };
  }, [
    isScrollFocusing,
    scrollFocalLocation,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  const lastReportedScrollFocalKeyRef = useRef<string>(
    `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`,
  );
  useEffect(() => {
    lastReportedScrollFocalKeyRef.current = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
  }, [currentChapterIndex, currentSceneIndex, currentDialogueIndex]);

  useEffect(() => {
    if (!isScrollFocusing || !scrollFocalLocation || !onScrollPassageChange) return;
    const key = `${scrollFocalLocation.chapterIndex}-${scrollFocalLocation.sceneIndex}-${scrollFocalLocation.dialogueIndex}`;
    if (key === lastReportedScrollFocalKeyRef.current) return;
    lastReportedScrollFocalKeyRef.current = key;
    onScrollPassageChange(scrollFocalLocation);
  }, [isScrollFocusing, scrollFocalLocation, onScrollPassageChange]);

  const visualChapter = chapters[visualLocation.chapterIndex] || currentChapter;
  const visualScene =
    visualChapter?.scenes?.[visualLocation.sceneIndex] || currentScene;

  // Resolve target background URL for current visual focus
  const targetRawBgUrl = useMemo(() => {
    return resolveBackground(
      visualLocation.chapterIndex,
      visualLocation.sceneIndex,
      visualLocation.dialogueIndex,
    );
  }, [
    resolveBackground,
    visualLocation.chapterIndex,
    visualLocation.sceneIndex,
    visualLocation.dialogueIndex,
  ]);

  // Decode & crossfade full-bleed background without ever clearing current background mid-transition
  useEffect(() => {
    let active = true;

    const isFreshRequest = mainImageRefreshKey !== lastBgRefreshKeyRef.current;
    if (isFreshRequest) {
      lastBgRefreshKeyRef.current = mainImageRefreshKey;
      evictAssetFromMemoryCache("backgrounds");
      decodedBgImagesRef.current.clear();
      // Purge memory URL cache on explicit refresh
      for (const [k, v] of bgUrlCacheRef.current.entries()) {
        if (v.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(v);
          } catch {}
        }
        bgUrlCacheRef.current.delete(k);
      }
    }

    if (!targetRawBgUrl) {
      if (viewSessionKey) {
        setBgSettledSessionKey(viewSessionKey);
      }
      return () => {
        active = false;
      };
    }

    const cacheKey = stripBgCacheKey(targetRawBgUrl);
    const sceneTitle = visualScene?.title || currentScene?.title || "Scene backdrop";

    const commitDecodedImage = async (resolvedSrc: string, bgKey: string) => {
      try {
        if (!decodedBgImagesRef.current.has(bgKey) || isFreshRequest) {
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
          decodedBgImagesRef.current.set(bgKey, probe);
        }
      } catch {}

      if (!active) return;
      const fullBgKey = `${bgKey}#${mainImageRefreshKey}`;
      setDisplayedBg((prev) => {
        if (prev?.key === fullBgKey && prev?.url === resolvedSrc && !isFreshRequest) {
          return prev;
        }
        return {
          key: fullBgKey,
          url: resolvedSrc,
          alt: sceneTitle,
        };
      });
      if (viewSessionKey) {
        setBgSettledSessionKey(viewSessionKey);
      }
    };

    const loadBackgroundSmoothly = async () => {
      try {
        if (!isFreshRequest && bgUrlCacheRef.current.has(cacheKey)) {
          const cachedMemUrl = bgUrlCacheRef.current.get(cacheKey)!;
          await commitDecodedImage(cachedMemUrl, cacheKey);
          return;
        }

        const cachedBlob = isFreshRequest
          ? null
          : await preloadCachedAsset(targetRawBgUrl, "backgrounds");
        if (cachedBlob && active) {
          const objUrl = URL.createObjectURL(cachedBlob);
          bgUrlCacheRef.current.set(cacheKey, objUrl);
          if (bgUrlCacheRef.current.size > 28) {
            const oldestKey = bgUrlCacheRef.current.keys().next().value;
            if (oldestKey && oldestKey !== cacheKey) {
              const oldVal = bgUrlCacheRef.current.get(oldestKey);
              if (oldVal?.startsWith("blob:")) {
                try {
                  URL.revokeObjectURL(oldVal);
                } catch {}
              }
              bgUrlCacheRef.current.delete(oldestKey);
              decodedBgImagesRef.current.delete(oldestKey);
            }
          }
          await commitDecodedImage(objUrl, cacheKey);
          return;
        }

        const freshUrl = `${targetRawBgUrl}${targetRawBgUrl.includes("?") ? "&" : "?"}t=${mainImageRefreshKey}`;
        const response = await fetch(freshUrl);
        if (response.ok && active) {
          const blob = await response.blob();
          await saveToCache("backgrounds", cacheKey, blob);
          const objUrl = URL.createObjectURL(blob);
          bgUrlCacheRef.current.set(cacheKey, objUrl);
          await commitDecodedImage(objUrl, cacheKey);
          return;
        }

        if (active) {
          await commitDecodedImage(targetRawBgUrl, cacheKey);
        }
      } catch {
        if (active) {
          await commitDecodedImage(targetRawBgUrl, cacheKey);
        }
      }
    };

    void loadBackgroundSmoothly();

    return () => {
      active = false;
    };
  }, [targetRawBgUrl, mainImageRefreshKey, visualScene?.title, currentScene?.title, viewSessionKey]);

  // Signal parent once StackedReaderView has mounted, settled its initial backdrop, and painted
  const isInitialBgReady =
    !showSceneArt ||
    !targetRawBgUrl ||
    bgSettledSessionKey === viewSessionKey;

  useEffect(() => {
    if (!viewSessionKey || isInitialBgReady) return;
    const fallbackTimer = window.setTimeout(() => {
      setBgSettledSessionKey(viewSessionKey);
    }, 1200);
    return () => {
      window.clearTimeout(fallbackTimer);
    };
  }, [viewSessionKey, isInitialBgReady]);

  useEffect(() => {
    if (
      !viewSessionKey ||
      !currentChapter ||
      !currentScene ||
      !isInitialBgReady ||
      notifiedViewReadyKeyRef.current === viewSessionKey
    ) {
      return;
    }

    let cancelled = false;
    let raf2: number | null = null;
    const raf1 = requestAnimationFrame(() => {
      if (cancelled) return;
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        notifiedViewReadyKeyRef.current = viewSessionKey;
        onViewReadyRef.current?.();
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      if (raf2 !== null) {
        cancelAnimationFrame(raf2);
      }
    };
  }, [viewSessionKey, currentChapter, currentScene, isInitialBgReady]);

  // Fallback seed from parent cachedBackgroundUrl if initial scene resolves fast
  useEffect(() => {
    if (!displayedBg && cachedBackgroundUrl) {
      setDisplayedBg({
        key: `seed-${currentChapterIndex}-${currentSceneIndex}`,
        url: cachedBackgroundUrl,
        alt: currentScene?.title || "Scene backdrop",
      });
    }
  }, [displayedBg, cachedBackgroundUrl, currentChapterIndex, currentSceneIndex, currentScene?.title]);

  // Multi-block lookahead prefetch: warms & decodes backgrounds and character sprites several blocks ahead
  useEffect(() => {
    let cancelled = false;
    const LOOKAHEAD_BLOCKS = 8;

    const collectUpcomingBlocks = (
      startC: number,
      startS: number,
      startD: number,
      count: number,
    ) => {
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
    };

    const upcomingActive = collectUpcomingBlocks(
      currentChapterIndex,
      currentSceneIndex,
      currentDialogueIndex,
      LOOKAHEAD_BLOCKS,
    );

    const upcomingFocal =
      isScrollFocusing &&
      scrollFocalLocation &&
      (scrollFocalLocation.chapterIndex !== currentChapterIndex ||
        scrollFocalLocation.sceneIndex !== currentSceneIndex ||
        scrollFocalLocation.dialogueIndex !== currentDialogueIndex)
        ? collectUpcomingBlocks(
            scrollFocalLocation.chapterIndex,
            scrollFocalLocation.sceneIndex,
            scrollFocalLocation.dialogueIndex,
            6,
          )
        : [];

    const visualFlatIdx =
      flatIndexByKey.get(`${visualLocation.chapterIndex}-${visualLocation.sceneIndex}`) ??
      activeFlatIndex;

    const adjacentSceneIndices = [
      visualFlatIdx + 1,
      visualFlatIdx + 2,
      visualFlatIdx - 1,
    ].filter((i) => i >= 0 && i < flatScenes.length);

    // Deduplicate background URLs and sprite URLs across upcoming blocks (in priority order)
    const bgUrlsToWarm: string[] = [];
    const seenBgKeys = new Set<string>();
    const spriteUrlsToWarm: string[] = [];
    const seenSprites = new Set<string>();

    const registerBlockAssets = (c: number, s: number, d: number) => {
      const bgUrl = resolveBackground(c, s, d);
      if (bgUrl) {
        const bgKey = stripBgCacheKey(bgUrl);
        if (bgKey && !seenBgKeys.has(bgKey)) {
          seenBgKeys.add(bgKey);
          bgUrlsToWarm.push(bgUrl);
        }
      }
      const line = chapters[c]?.scenes?.[s]?.dialogue?.[d];
      if (line?.characterId) {
        const spUrl = resolveCharacterSprite(line.characterId);
        if (spUrl && !seenSprites.has(spUrl)) {
          seenSprites.add(spUrl);
          spriteUrlsToWarm.push(spUrl);
        }
      }
    };

    for (const coord of upcomingActive) {
      registerBlockAssets(coord.c, coord.s, coord.d);
    }
    for (const coord of upcomingFocal) {
      registerBlockAssets(coord.c, coord.s, coord.d);
    }
    for (const flatIdx of adjacentSceneIndices) {
      const entry = flatScenes[flatIdx];
      const bgUrl = resolveBackground(entry.chapterIndex, entry.sceneIndex, 0);
      if (bgUrl) {
        const bgKey = stripBgCacheKey(bgUrl);
        if (bgKey && !seenBgKeys.has(bgKey)) {
          seenBgKeys.add(bgKey);
          bgUrlsToWarm.push(bgUrl);
        }
      }
    }

    const warmBackground = async (rawUrl: string) => {
      if (cancelled) return;
      const key = stripBgCacheKey(rawUrl);
      if (!key) return;
      try {
        let objUrl = bgUrlCacheRef.current.get(key);
        if (!objUrl) {
          const blob = await preloadCachedAsset(rawUrl, "backgrounds");
          if (!blob || cancelled) return;
          if (!bgUrlCacheRef.current.has(key)) {
            objUrl = URL.createObjectURL(blob);
            bgUrlCacheRef.current.set(key, objUrl);
            while (bgUrlCacheRef.current.size > 28) {
              const oldestKey = bgUrlCacheRef.current.keys().next().value;
              if (!oldestKey || oldestKey === key) break;
              const oldVal = bgUrlCacheRef.current.get(oldestKey);
              if (oldVal?.startsWith("blob:")) {
                try {
                  URL.revokeObjectURL(oldVal);
                } catch {}
              }
              bgUrlCacheRef.current.delete(oldestKey);
              decodedBgImagesRef.current.delete(oldestKey);
            }
          } else {
            objUrl = bgUrlCacheRef.current.get(key)!;
          }
        }
        if (objUrl && !decodedBgImagesRef.current.has(key) && !cancelled) {
          const probe = new Image();
          probe.referrerPolicy = "no-referrer";
          probe.src = objUrl;
          if (typeof probe.decode === "function") {
            await probe.decode().catch(() => {});
          }
          if (!cancelled) {
            decodedBgImagesRef.current.set(key, probe);
            while (decodedBgImagesRef.current.size > 24) {
              const oldest = decodedBgImagesRef.current.keys().next().value;
              if (!oldest || oldest === key) break;
              decodedBgImagesRef.current.delete(oldest);
            }
          }
        }
      } catch {}
    };

    const warmSprite = async (spUrl: string) => {
      if (cancelled) return;
      try {
        const blob = await preloadCachedAsset(spUrl, "sprites");
        if (blob && !cancelled) {
          const tmpUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.referrerPolicy = "no-referrer";
          img.src = tmpUrl;
          if (typeof img.decode === "function") {
            await img.decode().catch(() => {});
          }
          URL.revokeObjectURL(tmpUrl);
        }
      } catch {}
    };

    const runPrefetch = async () => {
      // Phase 1: warm immediate sprites + next backgrounds in parallel (concurrency 4)
      const bgQueue = [...bgUrlsToWarm];
      const spriteQueue = [...spriteUrlsToWarm];

      const bgWorkers = Array.from({ length: Math.min(4, bgQueue.length) }, async () => {
        while (bgQueue.length > 0 && !cancelled) {
          const nextUrl = bgQueue.shift();
          if (nextUrl) await warmBackground(nextUrl);
        }
      });

      const spriteWorkers = Array.from({ length: Math.min(4, spriteQueue.length) }, async () => {
        while (spriteQueue.length > 0 && !cancelled) {
          const nextSprite = spriteQueue.shift();
          if (nextSprite) await warmSprite(nextSprite);
        }
      });

      await Promise.all([...bgWorkers, ...spriteWorkers]);
    };

    void runPrefetch();

    return () => {
      cancelled = true;
    };
  }, [
    chapters,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    isScrollFocusing,
    scrollFocalLocation,
    visualLocation.chapterIndex,
    visualLocation.sceneIndex,
    activeFlatIndex,
    flatScenes,
    flatIndexByKey,
    resolveBackground,
    resolveCharacterSprite,
  ]);

  // Resume deferred silent advance once sprite generation finishes
  useEffect(() => {
    const waiting = waitingForSpriteSilentAdvanceRef.current;
    if (!waiting) return;
    if (
      waiting.chapter !== currentChapterIndex ||
      waiting.scene !== currentSceneIndex ||
      waiting.dialogue !== currentDialogueIndex ||
      isAudioEnabled ||
      !isSilentPacedPlaying
    ) {
      waitingForSpriteSilentAdvanceRef.current = null;
      return;
    }
    if (isCurrentCharSpriteGenerating) return;

    const timer = window.setTimeout(() => {
      if (waitingForSpriteSilentAdvanceRef.current) {
        waitingForSpriteSilentAdvanceRef.current = null;
        onNextDialogue();
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    isCurrentCharSpriteGenerating,
    isAudioEnabled,
    isSilentPacedPlaying,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    onNextDialogue,
  ]);

  const readingSpeedRef = useRef(readingSpeed);
  readingSpeedRef.current = readingSpeed;

  // Silent paced one-by-one reading loop (when Voice is Off)
  useEffect(() => {
    if (isAudioEnabled || !isSilentPacedPlaying || !activeDialogue) {
      waitingForSpriteSilentAdvanceRef.current = null;
      silentPlaybackProgressStore.reset();
      return;
    }

    onReadingActivity?.();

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
      text: activeDialogue.text,
      characterId: activeDialogue.characterId,
      nextCharacterId: nextDialogueInScene?.characterId,
      emotion: activeDialogue.emotion,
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
          text: activeDialogue.text,
          characterId: activeDialogue.characterId,
          nextCharacterId: nextDialogueInScene?.characterId,
          emotion: activeDialogue.emotion,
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
        silentPlaybackProgressStore.set(readProgress);
      }

      if (readProgress >= 1 && pauseProgress >= 1 && !advanced) {
        advanced = true;
        const isLastInBook =
          currentChapterIndex === chapters.length - 1 &&
          currentSceneIndex === currentChapter.scenes.length - 1 &&
          currentDialogueIndex === currentScene.dialogue.length - 1;

        if (isLastInBook) {
          setIsSilentPacedPlaying(false);
          silentPlaybackProgressStore.reset();
        } else if (isCurrentCharSpriteGeneratingRef.current) {
          silentPlaybackProgressStore.set(1);
          waitingForSpriteSilentAdvanceRef.current = {
            chapter: currentChapterIndex,
            scene: currentSceneIndex,
            dialogue: currentDialogueIndex,
          };
          return;
        } else {
          onNextDialogue();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isAudioEnabled,
    isSilentPacedPlaying,
    activeDialogue,
    isVariableNarrationPacing,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    chapters.length,
    currentChapter?.scenes?.length,
    currentScene?.dialogue,
    onNextDialogue,
  ]);

  const cancelSmoothScroll = useCallback(() => {
    if (smoothScrollRafRef.current !== null) {
      cancelAnimationFrame(smoothScrollRafRef.current);
      smoothScrollRafRef.current = null;
    }
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
    isProgrammaticScrollRef.current = false;
  }, []);

  const scrollToActiveRow = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      const activeKey = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
      const rowEl = rowRefs.current[activeKey];
      const container = scrollContainerRef.current;
      if (!rowEl || !container) return;

      cancelSmoothScroll();

      const containerRect = container.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      const rawTarget =
        container.scrollTop +
        (rowRect.top - containerRect.top) -
        Math.max(88, containerRect.height * 0.28);
      const targetScrollTop = Math.max(0, Math.min(maxScrollTop, rawTarget));
      const startScrollTop = container.scrollTop;
      const delta = targetScrollTop - startScrollTop;

      setIsActiveOffscreen(false);
      setIsScrollFocusing(false);

      if (Math.abs(delta) < 3 || behavior === "auto") {
        if (Math.abs(delta) >= 0.5) {
          isProgrammaticScrollRef.current = true;
          container.scrollTop = targetScrollTop;
          lastScrollTopRef.current = targetScrollTop;
          programmaticScrollTimerRef.current = window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
            programmaticScrollTimerRef.current = null;
          }, 180);
        } else {
          lastScrollTopRef.current = container.scrollTop;
        }
        return;
      }

      isProgrammaticScrollRef.current = true;
      const durationMs = Math.min(460, Math.max(200, Math.abs(delta) * 0.55));
      const startTime = performance.now();

      const stepGlide = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        // Smooth cubic ease-out for responsive start and cushioned settle
        const eased = 1 - Math.pow(1 - progress, 3);
        const nextTop = startScrollTop + delta * eased;
        container.scrollTop = nextTop;
        lastScrollTopRef.current = nextTop;

        if (progress < 1) {
          smoothScrollRafRef.current = requestAnimationFrame(stepGlide);
        } else {
          smoothScrollRafRef.current = null;
          programmaticScrollTimerRef.current = window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
            programmaticScrollTimerRef.current = null;
          }, 180);
        }
      };

      smoothScrollRafRef.current = requestAnimationFrame(stepGlide);
    },
    [currentChapterIndex, currentSceneIndex, currentDialogueIndex, cancelSmoothScroll],
  );

  const reattachAndScrollToActive = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    isUserScrollDetachedRef.current = false;
    setIsUserScrollDetached(false);
    setAutoFollow(true);
    setIsScrollFocusing(false);
    setScrollFocalLocation(null);
    setWindowRange((prev) => {
      if (flatScenes.length === 0) return prev;
      if (activeFlatIndex >= prev.start && activeFlatIndex <= prev.end) {
        return prev;
      }
      return {
        start: activeFlatIndex,
        end: Math.min(Math.max(0, flatScenes.length - 1), activeFlatIndex + 2),
      };
    });
    const activeKey = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
    if (rowRefs.current[activeKey]) {
      scrollToActiveRow("smooth");
    } else {
      window.setTimeout(() => scrollToActiveRow("smooth"), 60);
    }
  }, [
    activeFlatIndex,
    flatScenes.length,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    scrollToActiveRow,
  ]);

  // Smoothly scroll active dialogue into view as playback progresses across scenes,
  // and always force-scroll on explicit jumps (highlights, bookmarks, search, quick jump)
  // even if scroll was detached, autoFollow is off, or the target scene just mounted.
  useEffect(() => {
    const isForcedJump = pendingForceScrollRef.current;
    if (!isForcedJump && (!autoFollow || isUserScrollDetachedRef.current)) return;

    const activeKey = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
    let rafId: number | null = null;
    let settleTimer: number | null = null;
    let cancelled = false;
    let attempts = 0;

    const tryScroll = () => {
      if (cancelled) return;
      if (!isForcedJump && isUserScrollDetachedRef.current) return;

      const rowEl = rowRefs.current[activeKey];
      if (rowEl && rowEl.isConnected) {
        const useInstant = isForcedJump && pendingJumpUsedWindowResetRef.current;
        if (isForcedJump) {
          pendingForceScrollRef.current = false;
          pendingJumpUsedWindowResetRef.current = false;
        }
        scrollToActiveRow(useInstant ? "auto" : "smooth");
        if (isForcedJump) {
          // Re-align once after any scene artwork or font layout settles
          settleTimer = window.setTimeout(() => {
            if (!cancelled && !isUserScrollDetachedRef.current) {
              scrollToActiveRow("auto");
            }
          }, 160);
        }
        return;
      }

      if (attempts < 8) {
        attempts += 1;
        rafId = requestAnimationFrame(tryScroll);
      }
    };

    rafId = requestAnimationFrame(tryScroll);
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    windowRange.start,
    windowRange.end,
    jumpRequestNonce,
    autoFollow,
    scrollToActiveRow,
  ]);

  const expandNextScene = useCallback(() => {
    const now = performance.now();
    if (now - lastExpandAtRef.current < 140) return;
    lastExpandAtRef.current = now;
    setWindowRange((prev) => {
      const maxIdx = Math.max(0, flatScenes.length - 1);
      if (prev.end >= maxIdx) return prev;
      return { ...prev, end: Math.min(maxIdx, prev.end + 1) };
    });
  }, [flatScenes.length]);

  const expandPreviousScene = useCallback(() => {
    const now = performance.now();
    if (now - lastExpandAtRef.current < 160) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    setWindowRange((prev) => {
      if (prev.start <= 0) return prev;
      lastExpandAtRef.current = now;
      pendingPrependRef.current = {
        prevScrollHeight: container.scrollHeight,
        prevScrollTop: container.scrollTop,
      };
      return { ...prev, start: Math.max(0, prev.start - 1) };
    });
  }, []);

  // Bottom intersection sentinel for seamless infinite downward scrolling
  useEffect(() => {
    const sentinel = bottomSentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || !root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          expandNextScene();
        }
      },
      { root, rootMargin: "520px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [expandNextScene, windowRange.end]);

  // Track offscreen active row, infinite scroll edges, and viewport focal passage for smooth background transitions
  const handleContainerScroll = useCallback(() => {
    setHoveredPortraitCard(null);
    onVocabWordHover?.(null);
    // Avoid forced synchronous layout reads (scrollHeight / getBoundingClientRect)
    // during programmatic smooth scroll glides; scrollToActiveRow already resets
    // offscreen/scroll-focus states and IntersectionObserver handles bottom expansion.
    if (isProgrammaticScrollRef.current || pendingForceScrollRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const currentScrollTop = container.scrollTop;
    const scrollDelta = Math.abs(currentScrollTop - lastScrollTopRef.current);
    const isScrollingUp = currentScrollTop < lastScrollTopRef.current;
    const isScrollingDown = currentScrollTop > lastScrollTopRef.current;
    lastScrollTopRef.current = currentScrollTop;

    // User manually repositioned scroll: detach auto-follow so reader advances won't yank them back
    if (scrollDelta >= 2 && !isUserScrollDetachedRef.current) {
      isUserScrollDetachedRef.current = true;
      setIsUserScrollDetached(true);
    }

    // Infinite scroll edges
    const distanceFromBottom =
      container.scrollHeight - currentScrollTop - container.clientHeight;
    if (
      (isScrollingDown || distanceFromBottom < 420) &&
      distanceFromBottom < 950 &&
      windowRange.end < flatScenes.length - 1
    ) {
      expandNextScene();
    } else if (
      isScrollingUp &&
      currentScrollTop < 260 &&
      windowRange.start > 0
    ) {
      expandPreviousScene();
    }

    if (scrollRafRef.current) {
      cancelAnimationFrame(scrollRafRef.current);
    }

    scrollRafRef.current = requestAnimationFrame(() => {
      if (isProgrammaticScrollRef.current || pendingForceScrollRef.current) return;
      const c = scrollContainerRef.current;
      if (!c) return;
      const cRect = c.getBoundingClientRect();

      const activeKey = `${currentChapterIndex}-${currentSceneIndex}-${currentDialogueIndex}`;
      const activeEl = rowRefs.current[activeKey];
      if (activeEl) {
        const rRect = activeEl.getBoundingClientRect();
        const outOfView =
          rRect.bottom < cRect.top + 48 || rRect.top > cRect.bottom - 64;
        setIsActiveOffscreen(outOfView);
      } else {
        setIsActiveOffscreen(true);
      }

      {
        const focalY = cRect.top + cRect.height * 0.3;
        let bestLoc: {
          chapterIndex: number;
          sceneIndex: number;
          dialogueIndex: number;
        } | null = null;
        let bestDist = Number.POSITIVE_INFINITY;

        for (const el of Object.values(rowRefs.current)) {
          if (!el || !el.isConnected) continue;
          const rect = el.getBoundingClientRect();
          if (rect.bottom < cRect.top || rect.top > cRect.bottom) continue;
          const dist =
            focalY >= rect.top && focalY <= rect.bottom
              ? 0
              : Math.min(Math.abs(rect.top - focalY), Math.abs(rect.bottom - focalY));
          if (dist < bestDist) {
            const cAttr = Number(el.dataset.chapterIndex);
            const sAttr = Number(el.dataset.sceneIndex);
            const dAttr = Number(el.dataset.dialogueIndex);
            if (
              Number.isFinite(cAttr) &&
              Number.isFinite(sAttr) &&
              Number.isFinite(dAttr)
            ) {
              bestDist = dist;
              bestLoc = {
                chapterIndex: cAttr,
                sceneIndex: sAttr,
                dialogueIndex: dAttr,
              };
            }
          }
        }

        if (bestLoc) {
          setIsScrollFocusing(true);
          setScrollFocalLocation((prev) => {
            if (
              prev &&
              prev.chapterIndex === bestLoc!.chapterIndex &&
              prev.sceneIndex === bestLoc!.sceneIndex &&
              prev.dialogueIndex === bestLoc!.dialogueIndex
            ) {
              return prev;
            }
            return bestLoc;
          });
        }
      }
    });
  }, [
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    windowRange.start,
    windowRange.end,
    flatScenes.length,
    expandNextScene,
    expandPreviousScene,
    onVocabWordHover,
  ]);

  // Multi-scene Bookmarks & Highlights lookup keyed by `${chapterIndex}-${sceneIndex}-${dialogueIndex}`
  const bookmarksByCoord = useMemo(() => {
    const map = new Map<string, Bookmark[]>();
    for (const b of bookmarks) {
      if (
        b.novelId === selectedNovelId &&
        (!b.version || b.version === activeVersion)
      ) {
        const key = `${b.chapterIndex}-${b.sceneIndex}-${b.dialogueIndex}`;
        const list = map.get(key) || [];
        list.push(b);
        map.set(key, list);
      }
    }
    return map;
  }, [bookmarks, selectedNovelId, activeVersion]);

  const highlightsByCoord = useMemo(() => {
    const map = new Map<string, Highlight[]>();
    for (const h of highlights) {
      if (
        h.novelId === selectedNovelId &&
        (!h.version || h.version === activeVersion)
      ) {
        const key = `${h.chapterIndex}-${h.sceneIndex}-${h.dialogueIndex}`;
        const list = map.get(key) || [];
        list.push(h);
        map.set(key, list);
      }
    }
    return map;
  }, [highlights, selectedNovelId, activeVersion]);

  const visibleFlatScenes = useMemo(() => {
    if (flatScenes.length === 0) return [];
    const safeStart = Math.max(0, Math.min(windowRange.start, flatScenes.length - 1));
    const safeEnd = Math.max(safeStart, Math.min(windowRange.end, flatScenes.length - 1));
    return flatScenes.slice(safeStart, safeEnd + 1);
  }, [flatScenes, windowRange.start, windowRange.end]);

  // Speakers appearing across currently visible/focused scene
  const sceneSpeakers = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string }> = [];
    let hasNarrator = false;
    const targetScene = visualScene || currentScene;
    for (const line of targetScene?.dialogue || []) {
      if (!line.characterId) {
        hasNarrator = true;
      } else if (!seen.has(line.characterId)) {
        seen.add(line.characterId);
        const c = characters[line.characterId];
        if (c) list.push({ id: c.id, name: c.name });
      }
    }
    return { hasNarrator, characters: list };
  }, [visualScene, currentScene, characters]);

  const navSearchMatches = useMemo(() => {
    if (!navSearchQuery.trim()) return [];
    return searchChaptersAndScenes(chapters, navSearchQuery, {
      filter: "all",
      boostChapterIndex: visualLocation.chapterIndex,
    });
  }, [chapters, navSearchQuery, visualLocation.chapterIndex]);

  const visualPassageMatches = useMemo(() => {
    const list = (visualScene?.dialogue || []).map((line, dIdx) => ({
      line,
      dIdx,
      speakerName: line.characterId
        ? characters[line.characterId]?.name || "Character"
        : "Narration",
    }));
    const q = navSearchQuery.trim().toLowerCase().replace(/^#/, "");
    if (!q) return list;
    return list.filter(
      (item) =>
        String(item.dIdx + 1) === q ||
        String(item.dIdx + 1).padStart(2, "0").includes(q) ||
        item.speakerName.toLowerCase().includes(q) ||
        item.line.text.toLowerCase().includes(q),
    );
  }, [visualScene, characters, navSearchQuery]);

  const pinnedPositionLabels = useMemo(() => {
    const chapterNum = visualChapter?.id || visualLocation.chapterIndex + 1;
    const chapterTitleRaw = visualChapter?.title?.trim() || `Chapter ${chapterNum}`;
    const hasChapterPrefix = !/^chapter\b/i.test(chapterTitleRaw);
    const chapterPrefix = hasChapterPrefix ? `Ch. ${chapterNum}` : null;
    const chapterLabel = hasChapterPrefix
      ? `${chapterPrefix} · ${chapterTitleRaw}`
      : chapterTitleRaw;

    const sceneNum = visualLocation.sceneIndex + 1;
    const sceneTitleRaw = visualScene?.title?.trim() || `Scene ${sceneNum}`;
    const hasScenePrefix = !/^scene\b/i.test(sceneTitleRaw);
    const scenePrefix = hasScenePrefix ? `Sc. ${sceneNum}` : null;
    const sceneLabel = hasScenePrefix
      ? `${scenePrefix} · ${sceneTitleRaw}`
      : sceneTitleRaw;

    const sceneTotal = visualScene?.dialogue?.length || 0;
    const passageNum =
      sceneTotal > 0 ? Math.min(sceneTotal, visualLocation.dialogueIndex + 1) : 0;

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
  }, [visualChapter, visualScene, visualLocation]);

  const isImmersiveHighlightingActive = Boolean(
    isImmersiveReaderEnabled &&
      (isAudioEnabled
        ? isAudioPlaying || isAudioPaused || isAutoAdvancePending
        : isSilentPacedPlaying),
  );

  // Unified One-by-One Play / Pause trigger
  const isActivelyReadingOneByOne = isAudioEnabled
    ? (isAudioPlaying || isAudioLoading || isAudioStarting || isAutoAdvancePending) &&
      !isAudioPaused &&
      !isManualPaused
    : isSilentPacedPlaying;

  // Stop silent paced playback if reading is paused externally (e.g. session goal finished)
  useEffect(() => {
    if (isManualPaused) {
      setIsSilentPacedPlaying(false);
    }
  }, [isManualPaused]);

  const handlePrimaryPlayPause = useCallback(() => {
    if (isAudioEnabled) {
      if (
        (isAudioPlaying || isAudioLoading || isAudioStarting || isAutoAdvancePending) &&
        !isAudioPaused
      ) {
        onTogglePlayPause();
      } else if (isAudioPaused) {
        onSetAutoAdvance(true);
        onSetManualPaused(false);
        onTogglePlayPause();
      } else {
        onStartOneByOneFromCurrent();
      }
    } else {
      setIsSilentPacedPlaying((prev) => {
        const next = !prev;
        onSetManualPaused(!next);
        return next;
      });
    }
  }, [
    isAudioEnabled,
    isAudioPlaying,
    isAudioLoading,
    isAudioStarting,
    isAutoAdvancePending,
    isAudioPaused,
    onTogglePlayPause,
    onSetAutoAdvance,
    onSetManualPaused,
    onStartOneByOneFromCurrent,
  ]);

  // Keyboard support for silent paced mode Spacebar when audio is muted
  useEffect(() => {
    if (isAudioEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if ((e.key === " " || e.code === "Space") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.repeat) return;
        e.preventDefault();
        setIsSilentPacedPlaying((prev) => {
          const next = !prev;
          onSetManualPaused(!next);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAudioEnabled, onSetManualPaused]);

  const handleCopyLine = async (rowKey: string, text: string, speakerName: string) => {
    try {
      const attribution =
        speakerName === "Narrator"
          ? `“${text}” — ${novel.metadata.title}`
          : `“${text}” — ${speakerName}, ${novel.metadata.title}`;
      await navigator.clipboard.writeText(attribution);
      setCopiedKey(rowKey);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === rowKey ? null : curr));
      }, 1800);
    } catch {}
  };

  // Stable handler ref passed to memoized StackedDialogueRow so inline closures
  // never bust React.memo across sibling rows during dialog transitions.
  const rowHandlersRef = useRef<StackedRowHandlers>(null as unknown as StackedRowHandlers);
  rowHandlersRef.current = {
    registerRowRef: (rowKey, el) => {
      if (el) {
        rowRefs.current[rowKey] = el;
      } else {
        delete rowRefs.current[rowKey];
      }
    },
    onRowPointerDown: (e) => {
      if (
        clickSelectTimerRef.current !== null &&
        (e.target as HTMLElement).closest("[data-reader-selectable='true']")
      ) {
        window.clearTimeout(clickSelectTimerRef.current);
        clickSelectTimerRef.current = null;
      }
    },
    onRowClick: (e, cIdx, sIdx, dIdx, isActive) => {
      if (
        (e.target as HTMLElement).closest("button") ||
        (e.target as HTMLElement).closest("[data-selection-ui='true']") ||
        (e.target as HTMLElement).closest("[data-vocab-hover-ui='true']")
      ) {
        return;
      }
      if (e.detail >= 2) {
        if (clickSelectTimerRef.current !== null) {
          window.clearTimeout(clickSelectTimerRef.current);
          clickSelectTimerRef.current = null;
        }
        return;
      }
      if (window.getSelection()?.toString()?.trim()) {
        if (clickSelectTimerRef.current !== null) {
          window.clearTimeout(clickSelectTimerRef.current);
          clickSelectTimerRef.current = null;
        }
        return;
      }
      if (hasActiveSelection) {
        if (clickSelectTimerRef.current !== null) {
          window.clearTimeout(clickSelectTimerRef.current);
          clickSelectTimerRef.current = null;
        }
        onClearSelection?.();
        return;
      }
      const triggerPassageSelection = () => {
        if (!isActive) {
          onSelectDialogue(dIdx, {
            chapterIndex: cIdx,
            sceneIndex: sIdx,
          });
        } else {
          handlePrimaryPlayPause();
        }
      };

      const clickedSelectableText = Boolean(
        (e.target as HTMLElement).closest("[data-reader-selectable='true']"),
      );
      if (clickedSelectableText) {
        if (clickSelectTimerRef.current !== null) {
          window.clearTimeout(clickSelectTimerRef.current);
        }
        clickSelectTimerRef.current = window.setTimeout(() => {
          clickSelectTimerRef.current = null;
          if (window.getSelection()?.toString()?.trim()) {
            return;
          }
          triggerPassageSelection();
        }, 250);
      } else {
        triggerPassageSelection();
      }
    },
    onOpenDramatisPersonae,
    onPortraitHover: (payload) => {
      setHoveredPortraitCard(payload);
    },
    onPortraitLeave: (speakerId) => {
      setHoveredPortraitCard((prev) =>
        prev?.speaker.id === speakerId ? null : prev,
      );
    },
    onPlayButtonClick: (cIdx, sIdx, dIdx, isActive) => {
      if (isActive) {
        handlePrimaryPlayPause();
      } else if (!isAudioEnabled) {
        onSelectDialogue(dIdx, {
          chapterIndex: cIdx,
          sceneIndex: sIdx,
        });
        setIsSilentPacedPlaying(true);
      } else {
        onSelectDialogue(dIdx, {
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          startReadingOneByOne: true,
          forceReplay: true,
        });
      }
    },
    onOpenVoiceModal,
    onRegenerateAudio,
    onBookmarkDialogue,
    onAnnotateDialogue,
    onAskCompanionDialogue,
    onCopyLine: (rowKey, text, speakerName) => {
      void handleCopyLine(rowKey, text, speakerName);
    },
    onShareLine: onShareQuote
      ? (text, speakerName, chapterIndex) => {
          const chapterObj = chapters[chapterIndex];
          onShareQuote({
            text,
            bookTitle: novel.metadata.title,
            author: novel.metadata.author,
            chapterTitle: chapterObj?.title,
            characterName: speakerName !== "Narrator" ? speakerName : undefined,
            coverImage: novel.metadata.coverImage,
          });
        }
      : undefined,
    onWordDoubleClick,
    onDoubleClickText: (e, text, cIdx, sIdx, dIdx) => {
      if (clickSelectTimerRef.current !== null) {
        window.clearTimeout(clickSelectTimerRef.current);
        clickSelectTimerRef.current = null;
      }
      e.stopPropagation();
      onWordDoubleClick?.({
        element: e.currentTarget,
        text,
        clientX: e.clientX,
        clientY: e.clientY,
        chapterIndex: cIdx,
        sceneIndex: sIdx,
        dialogueIndex: dIdx,
      });
    },
    onTouchStartText: (e) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchTapStateRef.current.startX = t.clientX;
      touchTapStateRef.current.startY = t.clientY;
    },
    onTouchEndText: (e, text, cIdx, sIdx, dIdx) => {
      const t = e.changedTouches?.[0];
      if (!t) return;
      const movedDist = Math.hypot(
        t.clientX - touchTapStateRef.current.startX,
        t.clientY - touchTapStateRef.current.startY,
      );
      if (movedDist > 12) return;
      const now = Date.now();
      if (
        now - touchTapStateRef.current.lastTapAt <= 320 &&
        Math.hypot(
          t.clientX - touchTapStateRef.current.lastTapX,
          t.clientY - touchTapStateRef.current.lastTapY,
        ) <= 28
      ) {
        touchTapStateRef.current.lastTapAt = 0;
        if (clickSelectTimerRef.current !== null) {
          window.clearTimeout(clickSelectTimerRef.current);
          clickSelectTimerRef.current = null;
        }
        e.preventDefault();
        e.stopPropagation();
        onWordDoubleClick?.({
          element: e.currentTarget,
          text,
          clientX: t.clientX,
          clientY: t.clientY,
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          dialogueIndex: dIdx,
        });
        return;
      }
      touchTapStateRef.current.lastTapX = t.clientX;
      touchTapStateRef.current.lastTapY = t.clientY;
      touchTapStateRef.current.lastTapAt = now;
    },
  };

  const cycleFontSize = () => {
    const order: FontSizePreset[] = ["sm", "base", "lg", "xl"];
    const next = order[(order.indexOf(fontSize) + 1) % order.length];
    setFontSize(next);
  };

  const nextSceneInfo = useMemo(() => {
    if (currentSceneIndex < currentChapter.scenes.length - 1) {
      return {
        chapterIndex: currentChapterIndex,
        sceneIndex: currentSceneIndex + 1,
        label: currentChapter.scenes[currentSceneIndex + 1]?.title || "Next Scene",
        kicker: `Chapter ${currentChapter?.id || currentChapterIndex + 1} · Scene ${currentSceneIndex + 1}`,
      };
    }
    if (currentChapterIndex < chapters.length - 1) {
      const nextChap = chapters[currentChapterIndex + 1];
      return {
        chapterIndex: currentChapterIndex + 1,
        sceneIndex: 0,
        label: nextChap?.scenes?.[0]?.title || nextChap?.title || "Next Chapter",
        kicker: `Chapter ${nextChap?.id || currentChapterIndex + 2} · ${nextChap?.title || ""}`,
      };
    }
    return null;
  }, [currentChapterIndex, currentSceneIndex, currentChapter, chapters]);

  const totalSceneDialogues = currentScene?.dialogue?.length || 0;
  const sceneProgressPct =
    totalSceneDialogues > 0
      ? Math.round(((currentDialogueIndex + 1) / totalSceneDialogues) * 100)
      : 0;
  const bookProgressPct =
    totalBookDialogues > 0
      ? ((currentAbsoluteDialogueIndex + 1) / totalBookDialogues) * 100
      : 0;

  const novelSavedCount = useMemo(() => {
    const bCount = bookmarks.filter((b) => b.novelId === selectedNovelId).length;
    const hCount = highlights.filter((h) => h.novelId === selectedNovelId).length;
    return bCount + hCount;
  }, [bookmarks, highlights, selectedNovelId]);

  return (
    <div
      className={cn(
        "relative flex flex-col h-screen supports-[height:100dvh]:h-[100dvh] w-full max-w-full overflow-hidden overscroll-none transition-colors duration-300",
        isDarkMode
          ? "bg-[#110f0d] text-[#ece6dd]"
          : "light-paper-bg text-[#1b1109]",
      )}
    >
      {/* Full-Screen Material Surface Texture — all the way in the background */}
      <StageTextureOverlay
        texture={stageTexture}
        intensity={stageTextureIntensity}
        isDarkMode={isDarkMode}
        variant="backdrop"
        className="z-0"
      />

      {/* Full-Bleed Atmospheric Scene Background with Smooth Crossfade */}
      {showSceneArt && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[1] pointer-events-none select-none overflow-hidden"
        >
          <AnimatePresence mode="sync" initial={false}>
            {displayedBg?.url && (
              <motion.img
                key={displayedBg.key}
                src={displayedBg.url}
                alt={displayedBg.alt}
                referrerPolicy="no-referrer"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 1.04 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: stageTexture !== "none" ? 0.32 : 1 }
                    : { opacity: stageTexture !== "none" ? 0.32 : 1, scale: 1 }
                }
                exit={{
                  opacity: 0,
                  transition: prefersReducedMotion
                    ? { duration: 0.2 }
                    : { duration: 0.9, delay: 0.12, ease: [0.4, 0, 0.2, 1] },
                }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.2 }
                    : { duration: 0.9, ease: [0.22, 1, 0.36, 1] }
                }
                className={cn(
                  "absolute inset-0 w-full h-full object-cover object-center will-change-[opacity,transform]",
                  stageTexture !== "none" && !isDarkMode && "mix-blend-multiply",
                )}
              />
            )}
          </AnimatePresence>
          {/* Calibrated editorial scrim so backdrop atmosphere reads cleanly without lowering text contrast */}
          <div
            className={cn(
              "absolute inset-0 transition-colors duration-500 backdrop-blur-[2px]",
              stageTexture !== "none"
                ? isDarkMode
                  ? "bg-gradient-to-b from-[#0e0c0a]/55 via-[#110e0b]/42 to-[#0c0a08]/62"
                  : "bg-gradient-to-b from-[#d5c09e]/45 via-[#d0ba97]/32 to-[#c5ab83]/50"
                : isDarkMode
                  ? "bg-gradient-to-b from-[#0e0c0a]/80 via-[#110e0b]/70 to-[#0c0a08]/86"
                  : "bg-gradient-to-b from-[#d5c09e]/82 via-[#d0ba97]/72 to-[#c5ab83]/84",
            )}
          />
          {!isDarkMode && stageTexture === "none" && (
            <div
              aria-hidden="true"
              className="absolute inset-0 light-paper-texture-layer mix-blend-multiply opacity-55"
            />
          )}
        </div>
      )}

      {/* Top Two-Row Editorial Navigation & Utility Header */}
      <header
        className={cn(
          "relative shrink-0 border-b backdrop-blur-md transition-colors pt-[env(safe-area-inset-top)]",
          openNavMenu ? "z-[45]" : "z-40",
          isDarkMode
            ? "bg-[#171411]/88 border-[#2e2720]"
            : "light-vellum-header",
        )}
      >
        {/* Row 1: Primary Navigation, Pinned Position (Book / Chapter / Scene / Passage), View Mode & Account */}
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-11 flex items-center justify-between gap-2">
          {/* Left: Back + Pinned Current Position (Book, Chapter, Scene, Passage) + Quick Jump */}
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
              <span className="hidden xl:inline">Landing Page</span>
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
                title={`Book: ${novel.metadata.title} (${activeVersion === "abridged" ? "Abridged" : "Unabridged"}) — Open Book Cover Menu`}
                className={cn(
                  "hidden min-[480px]:flex items-center gap-1.5 px-2.5 h-full min-w-0 max-w-[95px] sm:max-w-[140px] md:max-w-[180px] lg:max-w-[220px] text-left transition-colors cursor-pointer shrink-0",
                  isDarkMode
                    ? "text-[#e5dccf] hover:bg-[#25201b]"
                    : "text-[#21150c] hover:bg-[#c1a67d]",
                )}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-70" />
                <span className="truncate text-xs font-serif font-semibold">
                  {novel.metadata.title}
                </span>
              </button>

              {/* Chapter */}
              <button
                type="button"
                onClick={() => {
                  setOpenNavMenu((prev) => (prev === "chapter" ? null : "chapter"));
                  setNavSearchQuery("");
                }}
                title={`${pinnedPositionLabels.chapterLabel} — Select Chapter (Quick Jump: Ctrl/Cmd+K)`}
                className={cn(
                  "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full min-w-0 flex-1 sm:flex-initial sm:max-w-[175px] md:max-w-[215px] lg:max-w-[245px] text-left text-xs transition-colors cursor-pointer",
                  isDarkMode
                    ? "text-[#ece6dd] hover:bg-[#25201b]"
                    : "text-[#1b1109] hover:bg-[#c1a67d]",
                  openNavMenu === "chapter" &&
                    (isDarkMode ? "bg-[#2a231c] text-amber-200" : "bg-[#d2b688] text-[#5c3d14]"),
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
                onClick={() => {
                  setOpenNavMenu((prev) => (prev === "scene" ? null : "scene"));
                  setNavSearchQuery("");
                }}
                title={`${pinnedPositionLabels.sceneLabel} — Select Scene (Quick Jump: Ctrl/Cmd+K)`}
                className={cn(
                  "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full min-w-0 flex-1 max-w-[155px] sm:max-w-[210px] md:max-w-[250px] lg:max-w-[290px] text-left text-xs transition-colors cursor-pointer",
                  isDarkMode
                    ? "text-[#ece6dd] hover:bg-[#25201b]"
                    : "text-[#1b1109] hover:bg-[#c1a67d]",
                  openNavMenu === "scene" &&
                    (isDarkMode ? "bg-[#2a231c] text-amber-200" : "bg-[#d2b688] text-[#5c3d14]"),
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
                onClick={() => {
                  setOpenNavMenu((prev) => (prev === "passage" ? null : "passage"));
                  setNavSearchQuery("");
                }}
                title={`Passage ${pinnedPositionLabels.passageNum} of ${pinnedPositionLabels.sceneTotal} — Jump to Passage`}
                className={cn(
                  "flex items-center justify-between gap-1 px-2 sm:px-2.5 h-full shrink-0 text-xs tabular-nums whitespace-nowrap transition-colors cursor-pointer",
                  isDarkMode
                    ? "text-amber-200/95 hover:bg-[#25201b]"
                    : "text-[#5c3d14] hover:bg-[#c1a67d]",
                  openNavMenu === "passage" &&
                    (isDarkMode ? "bg-[#2a231c] text-amber-200" : "bg-[#d2b688] text-[#432c0d]"),
                )}
              >
                <span className="hidden lg:inline text-[11px] opacity-75">Passage</span>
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
              onClick={onOpenQuickJump}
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
                  data-nav-dropdown-backdrop="true"
                  aria-hidden="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpenNavMenu(null);
                    setNavSearchQuery("");
                  }}
                  className="sm:hidden fixed inset-0 z-[42] bg-black/30 backdrop-blur-[1px]"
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
                    "absolute top-full left-0 mt-2 w-[min(92vw,480px)] border shadow-2xl z-50 overflow-hidden font-sans",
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
                        ? "Select Chapter"
                        : openNavMenu === "scene"
                          ? "Select Scene"
                          : "Jump to Passage"}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenNavMenu(null);
                        setNavSearchQuery("");
                      }}
                      aria-label="Close dropdown"
                      className={cn(
                        "h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold border touch-manipulation cursor-pointer transition-colors",
                        isDarkMode
                          ? "border-[#3a3128] bg-[#2a231c] text-[#ece6dd] active:bg-[#383027]"
                          : "border-[#9b7d53] bg-[#e6d5b9] text-[#1b1109] active:bg-[#c8af89]",
                      )}
                    >
                      <span>Close</span>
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
                          ? "Filter passages by #, speaker, or text..."
                          : "Quick jump to chapter or scene..."
                      }
                      autoFocus={shouldAutoFocusDropdownInput()}
                      className={cn(
                        "flex-1 bg-transparent text-xs outline-none",
                        isDarkMode
                          ? "text-[#ece6dd] placeholder:text-[#85796b]"
                          : "text-[#1b1109] placeholder:text-[#8a7d6d]",
                      )}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") {
                          setOpenNavMenu(null);
                          setNavSearchQuery("");
                        } else if (e.key === "Enter" && navSearchQuery.trim()) {
                          if (openNavMenu === "passage" && visualPassageMatches.length > 0) {
                            e.preventDefault();
                            const firstMatch = visualPassageMatches[0];
                            isUserScrollDetachedRef.current = false;
                            setIsUserScrollDetached(false);
                            onSelectDialogue(firstMatch.dIdx, {
                              chapterIndex: visualLocation.chapterIndex,
                              sceneIndex: visualLocation.sceneIndex,
                            });
                            window.setTimeout(() => scrollToActiveRow("smooth"), 60);
                            setOpenNavMenu(null);
                            setNavSearchQuery("");
                          } else if (openNavMenu !== "passage" && navSearchMatches.length > 0) {
                            e.preventDefault();
                            isUserScrollDetachedRef.current = false;
                            setIsUserScrollDetached(false);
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

                  <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                    {openNavMenu === "passage" ? (
                      <>
                        {(isScrollFocusing ||
                          isUserScrollDetached ||
                          visualLocation.chapterIndex !== currentChapterIndex ||
                          visualLocation.sceneIndex !== currentSceneIndex ||
                          visualLocation.dialogueIndex !== currentDialogueIndex) && (
                          <button
                            type="button"
                            onClick={() => {
                              reattachAndScrollToActive();
                              setOpenNavMenu(null);
                              setNavSearchQuery("");
                            }}
                            className={cn(
                              "w-full text-left px-3 py-2 mb-1 border text-xs font-medium flex items-center justify-between cursor-pointer transition-colors",
                              isDarkMode
                                ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                                : "border-[#b88946] bg-[#d6bc91] text-[#5c3d14] hover:bg-[#c6a674]",
                            )}
                          >
                            <span>Jump to Active Passage (#{currentDialogueIndex + 1})</span>
                            <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        )}
                        {visualPassageMatches.length === 0 ? (
                          <div className="py-8 text-center text-xs opacity-60">
                            No matching passages in this scene
                          </div>
                        ) : (
                          visualPassageMatches.map(({ line, dIdx, speakerName }) => {
                            const isActiveRow =
                              visualLocation.chapterIndex === currentChapterIndex &&
                              visualLocation.sceneIndex === currentSceneIndex &&
                              dIdx === currentDialogueIndex;
                            const isFocusedRow = dIdx === visualLocation.dialogueIndex;
                            return (
                              <button
                                key={dIdx}
                                type="button"
                                onClick={() => {
                                  isUserScrollDetachedRef.current = false;
                                  setIsUserScrollDetached(false);
                                  onSelectDialogue(dIdx, {
                                    chapterIndex: visualLocation.chapterIndex,
                                    sceneIndex: visualLocation.sceneIndex,
                                  });
                                  window.setTimeout(() => scrollToActiveRow("smooth"), 60);
                                  setOpenNavMenu(null);
                                  setNavSearchQuery("");
                                }}
                                className={cn(
                                  "w-full text-left px-3 py-2.5 md:py-2 transition-colors flex flex-col gap-0.5 cursor-pointer",
                                  isActiveRow || isFocusedRow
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
                                    Passage #{String(dIdx + 1).padStart(2, "0")} · {speakerName}
                                  </span>
                                  {isActiveRow && (
                                    <span className={isDarkMode ? "text-amber-300" : "text-[#78531f]"}>
                                      Active
                                    </span>
                                  )}
                                </span>
                                <span className="text-[14px] leading-snug md:text-xs md:leading-normal font-serif line-clamp-2 md:truncate font-normal opacity-95">
                                  {line.text}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </>
                    ) : navSearchQuery.trim() ? (
                      navSearchMatches.length === 0 ? (
                        <div className="py-8 text-center text-xs opacity-60">
                          No matching chapters or scenes
                        </div>
                      ) : (
                        navSearchMatches.map((m) => {
                          const label =
                            m.kind === "chapter"
                              ? m.chapterTitle
                              : m.sceneTitle || "";
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                isUserScrollDetachedRef.current = false;
                                setIsUserScrollDetached(false);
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
                                  ? `Chapter ${m.chapterNumber}`
                                  : `Chapter ${m.chapterNumber} · Scene ${m.sceneIndex + 1}`}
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
                        const isSelected = idx === visualLocation.chapterIndex;
                        return (
                          <button
                            key={chap.id}
                            type="button"
                            onClick={() => {
                              isUserScrollDetachedRef.current = false;
                              setIsUserScrollDetached(false);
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
                              Chapter {chap.id || idx + 1} · {chap.scenes.length}{" "}
                              {chap.scenes.length === 1 ? "Scene" : "Scenes"}
                            </span>
                            <span className="text-[15px] leading-snug md:text-xs md:leading-normal font-serif font-medium md:font-normal line-clamp-2 md:truncate">
                              {chap.title}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      visualChapter?.scenes?.map((sc, idx) => {
                        const isSelected = idx === visualLocation.sceneIndex;
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => {
                              isUserScrollDetachedRef.current = false;
                              setIsUserScrollDetached(false);
                              if (visualLocation.chapterIndex !== currentChapterIndex) {
                                onJumpToChapterScene(visualLocation.chapterIndex, idx);
                              } else {
                                onSelectScene(idx);
                              }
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
                              Scene {idx + 1} · {sc.dialogue.length} Passages
                            </span>
                            <span className="text-[15px] leading-snug md:text-xs md:leading-normal font-serif font-medium md:font-normal line-clamp-2 md:truncate">
                              {sc.title}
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

          {/* Row 1 Right: Switch to Visual Stage & Account */}
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSwitchToVisualStage}
              title="Switch to Visual Stage Reader"
              className={cn(
                "h-8 px-2.5 md:px-3 rounded-none border text-xs font-sans font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                isDarkMode
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100"
                  : "border-[#b8925a] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471] hover:text-[#3b260a]",
              )}
            >
              <ImageIcon className="w-3.5 h-3.5 md:mr-1.5 shrink-0" />
              <span className="hidden md:inline">Stage View</span>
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
                title="Sign In"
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
            {/* Left group: Study, Filter, & Reference */}
            <div className="reader-toolbar-left">
              <ReaderNovelTimer
                novelId={selectedNovelId}
                novelTitle={novel?.metadata?.title}
                uid={user?.uid}
                isPaused={isAudioPaused || isManualPaused}
                getCurrentSessionSeconds={getCurrentNovelSessionSeconds}
                onOpenSessionLog={onOpenSessionLog}
              />

              <SessionGoalTimerButton
                isDarkMode={isDarkMode}
                variant="toolbar"
              />

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={cycleFontSize}
                title="Cycle Text Size (S / M / L / XL)"
                className={cn(
                  "h-7 px-2 rounded-none border text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer tabular-nums",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#d6cdc0] hover:bg-[#28221c] hover:text-white"
                    : "light-vellum-btn",
                )}
              >
                <span>Aa · {FONT_SIZE_LABELS[fontSize]}</span>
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
                <span className="hidden sm:inline">Immersive</span>
              </Button>

              {isShakespeareWork && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowModernEnglish((prev) => !prev)}
                  aria-pressed={showModernEnglish}
                  title={
                    showModernEnglish
                      ? "Hide inline Modern English translation"
                      : "Show synchronized Modern English translation"
                  }
                  className={cn(
                    "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                    showModernEnglish
                      ? isDarkMode
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                        : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                      : isDarkMode
                        ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                        : "light-vellum-btn",
                  )}
                >
                  <Languages className="w-3 h-3 shrink-0" />
                  <span className="hidden sm:inline">Modern</span>
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsFilterBarOpen((prev) => !prev)}
                title="Filter or Search Within Scene"
                className={cn(
                  "h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1",
                  isFilterBarOpen || sceneTextFilter || speakerFilter !== "all"
                    ? isDarkMode
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                      : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
                    : isDarkMode
                      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                      : "light-vellum-btn",
                )}
              >
                <Filter className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">Filter</span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenBookmarksModal("highlights")}
                title="Highlights & Bookmarks"
                className={cn(
                  "relative h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 tabular-nums",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
                )}
              >
                <Highlighter className="w-3 h-3 shrink-0" />
                <span className="hidden md:inline">Saved</span>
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
                onClick={onOpenVocabularyModal}
                title="Vocabulary Builder"
                aria-label="Open Vocabulary Builder"
                className={cn(
                  "relative h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 tabular-nums",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
                )}
              >
                <BookA className="w-3 h-3 shrink-0" />
                <span className="hidden md:inline">Vocab</span>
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
                className={cn(
                  "relative h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 tabular-nums",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
                )}
              >
                <MessageSquare className="w-3 h-3 shrink-0" />
                <span className="hidden md:inline">Companion</span>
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

            {/* Right group: Ambient Atmosphere, Fullscreen, Settings */}
            <div className="reader-toolbar-right">
              <AmbientAtmosphereSelector variant="stacked" isDarkMode={isDarkMode} />

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onToggleFullscreen}
                title={isFullscreen ? "Exit Fullscreen" : "Toggle Fullscreen"}
                className={cn(
                  "h-7 w-7 rounded-none border shrink-0 cursor-pointer",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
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
                  title="Select Scene Background"
                  className={cn(
                    "h-7 w-7 rounded-none border shrink-0 cursor-pointer",
                    isDarkMode
                      ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                      : "light-vellum-btn",
                  )}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onOpenSettingsModal}
                title="Reader Settings"
                className={cn(
                  "h-7 w-7 rounded-none border shrink-0 cursor-pointer",
                  isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                    : "light-vellum-btn",
                )}
              >
                <Settings className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Optional In-Scene Search & Character Filter Bar */}
        <AnimatePresence>
          {isFilterBarOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className={cn(
                "overflow-hidden border-t font-sans",
                isDarkMode
                  ? "bg-[#15120f] border-[#2a241d]"
                  : "bg-[#c7ae87] border-[#a78a61]",
              )}
            >
              <div className="max-w-4xl mx-auto px-3 sm:px-5 py-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <div
                    className={cn(
                      "relative flex items-center flex-1 min-w-0 border px-2.5 h-9 sm:h-8",
                      isDarkMode
                        ? "bg-[#1c1814] border-[#332b23]"
                        : "bg-[#decaa9] border-[#9b7d53]",
                    )}
                  >
                    <Search className="w-3.5 h-3.5 opacity-55 mr-2 shrink-0" />
                    <input
                      type="text"
                      value={sceneTextFilter}
                      onChange={(e) => setSceneTextFilter(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") {
                          e.preventDefault();
                          if (sceneTextFilter) {
                            setSceneTextFilter("");
                          } else {
                            setIsFilterBarOpen(false);
                          }
                        }
                      }}
                      placeholder="Filter dialogues in this scene..."
                      className="flex-1 bg-transparent text-xs outline-none min-w-0"
                    />
                    {sceneTextFilter && (
                      <button
                        type="button"
                        onClick={() => setSceneTextFilter("")}
                        aria-label="Clear scene search"
                        className="h-7 w-7 inline-flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer touch-manipulation"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsFilterBarOpen(false)}
                    aria-label="Close scene search"
                    className={cn(
                      "h-9 sm:h-8 px-2.5 border text-xs font-medium inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer touch-manipulation",
                      isDarkMode
                        ? "border-[#332b23] bg-[#1e1a15] text-[#ece6dd] active:bg-[#2a231c]"
                        : "border-[#9b7d53] bg-[#e5d3b5] text-[#21150c] active:bg-[#d8c19c]",
                    )}
                  >
                    <X className="w-3.5 h-3.5 shrink-0" />
                    <span>Close</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setSpeakerFilter("all")}
                    className={cn(
                      "h-8 px-2.5 text-xs border whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                      speakerFilter === "all"
                        ? isDarkMode
                          ? "bg-[#d4c5b0] text-[#141210] border-transparent font-semibold"
                          : "bg-[#2c241a] text-white border-transparent font-semibold"
                        : isDarkMode
                          ? "border-[#332b23] text-[#b8afa2] hover:text-white"
                          : "border-[#9b7d53] bg-[#decaa9] text-[#3d2817] hover:text-black",
                    )}
                  >
                    All Speakers ({totalSceneDialogues})
                  </button>
                  {sceneSpeakers.hasNarrator && (
                    <button
                      type="button"
                      onClick={() =>
                        setSpeakerFilter((prev) =>
                          prev === "narrator" ? "all" : "narrator",
                        )
                      }
                      className={cn(
                        "h-8 px-2.5 text-xs border whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                        speakerFilter === "narrator"
                          ? isDarkMode
                            ? "bg-[#d4c5b0] text-[#141210] border-transparent font-semibold"
                            : "bg-[#2c241a] text-white border-transparent font-semibold"
                          : isDarkMode
                            ? "border-[#332b23] text-[#b8afa2] hover:text-white"
                            : "border-[#9b7d53] bg-[#decaa9] text-[#3d2817] hover:text-black",
                      )}
                    >
                      Narrator
                    </button>
                  )}
                  {sceneSpeakers.characters.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        setSpeakerFilter((prev) => (prev === sp.id ? "all" : sp.id))
                      }
                      className={cn(
                        "h-8 px-2.5 text-xs border whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                        speakerFilter === sp.id
                          ? isDarkMode
                            ? "bg-[#d4c5b0] text-[#141210] border-transparent font-semibold"
                            : "bg-[#2c241a] text-white border-transparent font-semibold"
                          : isDarkMode
                            ? "border-[#332b23] text-[#b8afa2] hover:text-white"
                            : "border-[#9b7d53] bg-[#decaa9] text-[#3d2817] hover:text-black",
                      )}
                    >
                      {sp.name}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Continuous Book Progress Hairline */}
        <div
          className={cn(
            "w-full h-[2px]",
            isDarkMode ? "bg-[#241f1a]" : "bg-[#e7dfd1]",
          )}
        >
          <div
            className={cn(
              "h-full transition-all duration-300",
              isDarkMode ? "bg-amber-500/80" : "bg-[#8b6b3e]",
            )}
            style={{ width: `${Math.min(100, Math.max(0, bookProgressPct))}%` }}
          />
        </div>
      </header>

      {/* Inline Toast / Status Banner */}
      <AnimatePresence>
        {errorMessage && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={cn(
              "z-30 px-4 py-2 text-xs font-sans text-center border-b",
              isDarkMode
                ? "bg-[#241d16] border-amber-500/30 text-amber-200"
                : "bg-[#fbf3e4] border-[#dfcfa8] text-[#5c3d14]",
            )}
          >
            {errorMessage}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Workspace: Continuous Infinite Scroll Stacked Stream + Optional Side Notes Dock */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-full flex overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={handleContainerScroll}
          onWheel={cancelSmoothScroll}
          onTouchStart={cancelSmoothScroll}
          onPointerDown={(e) => {
            onVocabWordHover?.(null);
            if (e.target === scrollContainerRef.current) {
              cancelSmoothScroll();
            }
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse" || !onVocabWordHover) return;
            const vocabEl = (e.target as HTMLElement | null)?.closest?.(
              "[data-vocab-id]",
            ) as HTMLElement | null;
            onVocabWordHover(vocabEl);
          }}
          onPointerLeave={() => {
            onVocabWordHover?.(null);
          }}
          className={cn(
            "flex-1 min-h-0 w-full min-w-0 max-w-full overflow-y-auto overflow-x-hidden overscroll-y-contain overscroll-x-none touch-pan-y px-3 sm:px-6 md:px-10 py-4 sm:py-6",
            isDarkMode ? "sidebar-scrollbar-dark" : "sidebar-scrollbar-light",
          )}
        >
          <div className="w-full min-w-0 max-w-3xl mx-auto overflow-x-hidden">
            {/* Top Utility Strip & Optional Load Earlier Scene Action */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 text-xs font-sans min-w-0 max-w-full">
              <div className="flex items-center gap-2 min-w-0 max-w-full">
                {windowRange.start > 0 ? (
                  <button
                    type="button"
                    onClick={expandPreviousScene}
                    className={cn(
                      "px-3 py-1 border inline-flex items-center gap-1.5 backdrop-blur-md transition-colors max-w-full overflow-hidden cursor-pointer",
                      isDarkMode
                        ? "bg-[#1a1612]/80 border-[#362e25] text-[#dcd3c6] hover:bg-[#241e19] hover:text-white"
                        : "bg-[#decaa9]/80 border-[#d6c9b4] text-[#3b3126] hover:bg-white hover:text-black",
                    )}
                  >
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Load Earlier: {flatScenes[windowRange.start - 1]?.scene.title || "Previous Scene"}
                    </span>
                  </button>
                ) : (
                  <span
                    className={cn(
                      "text-[11px] uppercase tracking-[0.18em] font-medium truncate max-w-full block",
                      isDarkMode ? "text-[#b6aa9a]" : "text-[#5e5142]",
                    )}
                  >
                    {novel.metadata.title}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowSceneArt((prev) => !prev)}
                  className={cn(
                    "underline-offset-4 hover:underline whitespace-nowrap shrink-0 cursor-pointer",
                    isDarkMode ? "text-[#cfc4b4] hover:text-white" : "text-[#4c3f31] hover:text-black",
                  )}
                >
                  {showSceneArt ? "Hide Backdrop" : "Show Backdrop"}
                </button>

                {showSceneArt && (
                  <button
                    type="button"
                    onClick={() =>
                      onRefreshBackground(
                        visualLocation.chapterIndex,
                        visualLocation.sceneIndex,
                        visualLocation.dialogueIndex,
                      )
                    }
                    title="Refresh current scene background image"
                    className={cn(
                      "inline-flex items-center gap-1 underline-offset-4 hover:underline whitespace-nowrap shrink-0 cursor-pointer",
                      isDarkMode ? "text-[#cfc4b4] hover:text-white" : "text-[#4c3f31] hover:text-black",
                    )}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Refresh Art</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onBackToLibrary}
                  className={cn(
                    "underline-offset-4 hover:underline whitespace-nowrap shrink-0 cursor-pointer",
                    isDarkMode ? "text-[#cfc4b4] hover:text-white" : "text-[#4c3f31] hover:text-black",
                  )}
                >
                  Landing Page
                </button>
              </div>
            </div>

            {/* Infinite Scroll Window of Scenes */}
            <div className="space-y-8 w-full min-w-0">
              {visibleFlatScenes.map((entry, idxInWindow) => {
                const {
                  chapterIndex: cIdx,
                  sceneIndex: sIdx,
                  chapter: scChapter,
                  scene: scScene,
                } = entry;

                const q = sceneTextFilter.trim().toLowerCase();
                const sceneDialogues = (scScene.dialogue || []).map((line, dIdx) => ({
                  line,
                  dIdx,
                }));
                const filteredRows = sceneDialogues.filter(({ line }) => {
                  if (speakerFilter === "narrator" && line.characterId) return false;
                  if (
                    speakerFilter !== "all" &&
                    speakerFilter !== "narrator" &&
                    line.characterId !== speakerFilter
                  ) {
                    return false;
                  }
                  if (q) {
                    const sName = line.characterId
                      ? characters[line.characterId]?.name?.toLowerCase() || ""
                      : "narrator";
                    if (!line.text.toLowerCase().includes(q) && !sName.includes(q)) {
                      return false;
                    }
                  }
                  return true;
                });

                const isVisualFocusScene =
                  visualLocation.chapterIndex === cIdx &&
                  visualLocation.sceneIndex === sIdx;

                return (
                  <section
                    key={entry.key}
                    data-scene-section={entry.key}
                    className="relative w-full min-w-0 max-w-full"
                  >
                    {/* Scene / Chapter Editorial Header */}
                    <div
                      className={cn(
                        "pb-3 mb-3.5 border-b transition-colors",
                        idxInWindow > 0 && "pt-3",
                        isDarkMode ? "border-[#382f25]" : "border-[#cfc3ae]",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div
                          className={cn(
                            "text-[11px] font-sans uppercase tracking-[0.18em] tabular-nums",
                            isVisualFocusScene
                              ? isDarkMode
                                ? "text-amber-300"
                                : "text-[#78531f]"
                              : isDarkMode
                                ? "text-[#b8ac9c]"
                                : "text-[#5f5243]",
                          )}
                        >
                          Chapter {scChapter?.id || cIdx + 1} · Scene {sIdx + 1} ·{" "}
                          {scScene.dialogue.length} Passages
                        </div>

                        {idxInWindow > 0 && (
                          <span
                            className={cn(
                              "text-[10px] font-sans uppercase tracking-[0.16em]",
                              isDarkMode ? "text-[#9c9080]" : "text-[#756756]",
                            )}
                          >
                            Continuous Reading
                          </span>
                        )}
                      </div>

                      <h2
                        className={cn(
                          "text-xl sm:text-2xl md:text-3xl font-serif font-bold tracking-tight leading-tight",
                          isDarkMode ? "text-[#f7f1e8]" : "text-[#1b1109]",
                        )}
                      >
                        {scScene?.title || scChapter?.title}
                      </h2>
                      {scChapter?.title &&
                        scScene?.title &&
                        scChapter.title !== scScene.title && (
                          <p
                            className={cn(
                              "mt-0.5 text-xs sm:text-sm font-serif italic",
                              isDarkMode ? "text-[#c4b7a7]" : "text-[#574a3c]",
                            )}
                          >
                            {scChapter.title}
                          </p>
                        )}
                    </div>

                    {/* Stacked Dialogues for this Scene */}
                    {filteredRows.length === 0 ? (
                      <div
                        className={cn(
                          "py-12 px-6 text-center border font-sans backdrop-blur-md",
                          isDarkMode
                            ? "bg-[#171411]/85 border-[#2c251e] text-[#a89b8b]"
                            : "bg-[#decaa9]/80 border-[#dfd6c7] text-[#6b5e4f]",
                        )}
                      >
                        <p className="text-sm">
                          No passages in this scene match your current filter.
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setSceneTextFilter("");
                            setSpeakerFilter("all");
                          }}
                          className="mt-3 rounded-none border border-current/25 text-xs"
                        >
                          Clear Filter
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1.5 sm:space-y-2 w-full min-w-0">
                        {filteredRows.map(({ line, dIdx }) => {
                          const rowKey = `${cIdx}-${sIdx}-${dIdx}`;
                          const isActive =
                            cIdx === currentChapterIndex &&
                            sIdx === currentSceneIndex &&
                            dIdx === currentDialogueIndex;
                          const isPast =
                            cIdx < currentChapterIndex ||
                            (cIdx === currentChapterIndex &&
                              (sIdx < currentSceneIndex ||
                                (sIdx === currentSceneIndex &&
                                  dIdx < currentDialogueIndex)));

                          const speaker = line.characterId
                            ? characters[line.characterId]
                            : undefined;
                          const rowBookmarks =
                            bookmarksByCoord.get(rowKey) ?? EMPTY_BOOKMARKS;
                          const rowHighlights =
                            highlightsByCoord.get(rowKey) ?? EMPTY_HIGHLIGHTS;
                          const spriteUrl = speaker
                            ? resolveCharacterSprite(speaker.id)
                            : "";
                          const chapterFadeGen =
                            chapterFadeGenerations[cIdx] || 0;
                          const shouldFadeChapterText = chapterFadeGen > 0;
                          const chapterTextDelay =
                            shouldFadeChapterText && !prefersReducedMotion
                              ? Math.min(
                                  Math.max(
                                    0,
                                    dIdx -
                                      (cIdx === currentChapterIndex
                                        ? currentDialogueIndex
                                        : 0),
                                  ),
                                  6,
                                ) * 0.02
                              : 0;

                          const rowSelectionMatches = Boolean(
                            activeSelectionRange &&
                              activeSelectionRange.chapterIndex === cIdx &&
                              activeSelectionRange.sceneIndex === sIdx &&
                              activeSelectionRange.dialogueIndex === dIdx,
                          );
                          const rowRecentHighlightText =
                            recentlyAppliedHighlight &&
                            recentlyAppliedHighlight.chapterIndex === cIdx &&
                            recentlyAppliedHighlight.sceneIndex === sIdx &&
                            recentlyAppliedHighlight.dialogueIndex === dIdx &&
                            recentlyAppliedHighlight.text.length > 0
                              ? recentlyAppliedHighlight.text
                              : null;

                          const rowImmersiveActive = Boolean(
                            isActive && isImmersiveHighlightingActive,
                          );
                          const showProgressBar = Boolean(
                            isActive &&
                              (isImmersiveHighlightingActive ||
                                (!isAudioEnabled && isSilentPacedPlaying)),
                          );
                          const inactiveDimState: "none" | "dim" | "soft" =
                            !isActive && isImmersiveReaderEnabled
                              ? isActivelyReadingOneByOne
                                ? "dim"
                                : "soft"
                              : "none";
                          const playButtonState:
                            | "pause"
                            | "resume"
                            | "play"
                            | "fromHere" = isActive
                            ? isActivelyReadingOneByOne
                              ? "pause"
                              : isAudioPaused
                                ? "resume"
                                : "play"
                            : "fromHere";
                          const activeStatus:
                            | "loading"
                            | "speaking"
                            | "paused"
                            | "reading"
                            | "active"
                            | null = isActive
                            ? isAudioLoading
                              ? "loading"
                              : (isAudioPlaying || isAutoAdvancePending) &&
                                  !isAudioPaused
                                ? "speaking"
                                : isAudioPaused
                                  ? "paused"
                                  : isSilentPacedPlaying
                                    ? "reading"
                                    : "active"
                            : null;

                          return (
                            <StackedDialogueRow
                              key={rowKey}
                              rowKey={rowKey}
                              cIdx={cIdx}
                              sIdx={sIdx}
                              dIdx={dIdx}
                              line={line}
                              scene={scScene}
                              speaker={speaker}
                              spriteUrl={spriteUrl}
                              assetVersion={assetVersion}
                              isActive={isActive}
                              isPast={isPast}
                              isCopied={copiedKey === rowKey}
                              rowBookmarks={rowBookmarks}
                              rowHighlights={rowHighlights}
                              rowSelectionStart={
                                rowSelectionMatches
                                  ? activeSelectionRange!.start
                                  : null
                              }
                              rowSelectionEnd={
                                rowSelectionMatches
                                  ? activeSelectionRange!.end
                                  : null
                              }
                              rowRecentHighlightText={rowRecentHighlightText}
                              searchTerm={sceneTextFilter.trim()}
                              vocabLookup={vocabLookup}
                              isDarkMode={isDarkMode}
                              isImmersiveReaderEnabled={isImmersiveReaderEnabled}
                              rowImmersiveActive={rowImmersiveActive}
                              showProgressBar={showProgressBar}
                              inactiveDimState={inactiveDimState}
                              playButtonState={playButtonState}
                              activeStatus={activeStatus}
                              canRegenerateAudio={Boolean(
                                isActive &&
                                  isAudioEnabled &&
                                  user?.email === "jwalter1@gmail.com" &&
                                  onRegenerateAudio,
                              )}
                              isAudioLoadingForActive={Boolean(
                                isActive && isAudioLoading,
                              )}
                              progressSource={
                                isAudioEnabled ? "audio" : "silent"
                              }
                              readerTypography={readerTypography}
                              fontSize={fontSize}
                              isShakespeareWork={isShakespeareWork}
                              showModernEnglish={showModernEnglish}
                              prefersReducedMotion={!!prefersReducedMotion}
                              activePageDirection={isActive ? pageDirection : 1}
                              chapterFadeGen={chapterFadeGen}
                              chapterTextDelay={chapterTextDelay}
                              handlersRef={rowHandlersRef}
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            {/* Bottom Infinite Scroll Sentinel / End-of-Edition Card */}
            <div ref={bottomSentinelRef} className="mt-10 mb-14">
              {windowRange.end < flatScenes.length - 1 ? (
                <div
                  className={cn(
                    "py-6 px-5 border backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 w-full min-w-0 max-w-full font-sans",
                    isDarkMode
                      ? "bg-[#171411]/80 border-[#2d261f] text-[#bfb3a2]"
                      : "bg-[#decaa9]/85 border-[#ddd3c2] text-[#4e4234]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-[0.2em] opacity-70">
                      Continuing Scroll · Chapter{" "}
                      {flatScenes[windowRange.end + 1]?.chapter.id ||
                        flatScenes[windowRange.end + 1]?.chapterIndex + 1}
                    </div>
                    <div className="mt-0.5 text-base font-serif font-semibold truncate">
                      {flatScenes[windowRange.end + 1]?.scene.title || "Next Scene"}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={expandNextScene}
                    className={cn(
                      "h-9 px-4 rounded-none font-sans text-xs font-semibold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e4d7c5]"
                        : "bg-[#1c1917] text-white hover:bg-[#332e2a]",
                    )}
                  >
                    <span>Load Next Scene</span>
                    <ChevronRight className="w-3.5 h-3.5 ml-1" />
                  </Button>
                </div>
              ) : (
                <div
                  className={cn(
                    "p-6 sm:p-8 border backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4",
                    isDarkMode
                      ? "bg-[#171411]/88 border-[#2d261f]"
                      : "bg-[#decaa9]/90 border-[#ddd3c2]",
                  )}
                >
                  <div>
                    <div
                      className={cn(
                        "text-[10px] font-sans uppercase tracking-[0.2em]",
                        isDarkMode ? "text-amber-400/90" : "text-[#8b6328]",
                      )}
                    >
                      End of Edition
                    </div>
                    <div className="mt-1 text-lg sm:text-xl font-serif font-bold">
                      You have reached the final scene of {novel.metadata.title}
                    </div>
                  </div>
                  <Button
                    type="button"
                    onClick={onOpenProgressModal}
                    className={cn(
                      "h-10 px-5 rounded-none font-sans text-xs font-semibold uppercase tracking-widest whitespace-nowrap shrink-0 cursor-pointer",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e4d7c5]"
                        : "bg-[#1c1917] text-white hover:bg-[#332e2a]",
                    )}
                  >
                    <span>View Reading Progress</span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Docked Side Notes / Companion Insights Slot */}
        {sideNotesSlot}

        {/* Floating "Jump to Active" Button when user scrolls away */}
        <AnimatePresence>
          {(isActiveOffscreen || (autoFollow && isUserScrollDetached)) && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="absolute bottom-4 right-4 sm:right-8 z-30"
            >
              <Button
                type="button"
                size="sm"
                onClick={reattachAndScrollToActive}
                className={cn(
                  "h-9 px-3.5 rounded-none border shadow-lg text-xs font-sans font-semibold whitespace-nowrap shrink-0 cursor-pointer",
                  isDarkMode
                    ? "bg-[#221c16]/95 border-amber-500/50 text-amber-200 hover:bg-[#2c241c]"
                    : "bg-[#decaa9]/95 border-[#9c7336] text-[#3d290d] hover:bg-[#f7efe2]",
                )}
              >
                <ArrowDownToLine className="w-3.5 h-3.5 mr-1.5" />
                <span>Jump to Active (#{currentDialogueIndex + 1})</span>
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom One-by-One Reading Transport Bar */}
      <footer
        className={cn(
          "relative z-40 shrink-0 border-t backdrop-blur-md px-3 sm:px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-[max(0.625rem,env(safe-area-inset-bottom))] font-sans transition-colors",
          isDarkMode
            ? "bg-[#171411]/88 border-[#2e2720]"
            : "light-vellum-footer",
        )}
      >
        <div
          className={cn(
            "max-w-6xl mx-auto mb-2 pb-1 sm:pb-1.5 border-b",
            isDarkMode ? "border-[#2a231c]" : "border-[#8f6d43]/35",
          )}
        >
          <ReadingMilestoneProgressBar
            chapters={chapters}
            currentChapterIndex={currentChapterIndex}
            currentSceneIndex={currentSceneIndex}
            currentDialogueIndex={currentDialogueIndex}
            hideChapterNumbering={Boolean(novel?.metadata?.hideChapterNumbering)}
            isDarkMode={isDarkMode}
            variant="compact"
            onJumpToChapter={(chapterIdx) => {
              isUserScrollDetachedRef.current = false;
              setIsUserScrollDetached(false);
              onJumpToChapterScene(chapterIdx, 0);
            }}
            onOpenProgress={onOpenProgressModal}
          />
        </div>
        <div className="max-w-6xl mx-auto flex flex-nowrap sm:flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          {/* Left: Position & Auto-Follow */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
            <span
              className={cn(
                "text-xs tabular-nums whitespace-nowrap",
                isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
              )}
            >
              <span className="hidden sm:inline">Passage </span>
              <strong className={isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]"}>
                {currentDialogueIndex + 1}
              </strong>
              <span className="sm:hidden"> / {totalSceneDialogues}</span>
              <span className="hidden sm:inline">
                {" "}
                of {totalSceneDialogues} · {sceneProgressPct}%
              </span>
            </span>

            <button
              type="button"
              onClick={() => {
                if (autoFollow && isUserScrollDetached) {
                  reattachAndScrollToActive();
                  return;
                }
                const next = !autoFollow;
                setAutoFollow(next);
                if (next) {
                  reattachAndScrollToActive();
                } else {
                  isUserScrollDetachedRef.current = false;
                  setIsUserScrollDetached(false);
                }
              }}
              title={
                autoFollow && isUserScrollDetached
                  ? "Auto-Scroll paused after manual scroll — click to jump back and resume"
                  : "Automatically scroll to follow active dialogue"
              }
              className={cn(
                "h-7 px-2.5 border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all hidden sm:inline-flex items-center gap-1",
                autoFollow && !isUserScrollDetached
                  ? isDarkMode
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                    : "light-reading-sheet-active text-[#5c360c]"
                  : isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#9c9081] hover:text-white"
                    : "light-vellum-btn",
              )}
            >
              <span>
                Auto-Scroll:{" "}
                {autoFollow ? (isUserScrollDetached ? "Paused" : "On") : "Off"}
              </span>
            </button>
          </div>

          {/* Center: Previous / Read One-by-One (Play/Pause) / Next */}
          <div className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onPrevDialogue}
              disabled={
                currentChapterIndex === 0 &&
                currentSceneIndex === 0 &&
                currentDialogueIndex === 0
              }
              title="Previous Passage (←, ↑, or Backspace)"
              className={cn(
                "hidden sm:inline-flex h-9 px-2.5 sm:px-3 rounded-none border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all",
                isDarkMode
                  ? "border-[#332b23] bg-[#1e1a16] text-[#e0d7ca] hover:bg-[#2a241e] hover:text-white"
                  : "light-vellum-btn",
              )}
            >
              <ChevronLeft className="w-4 h-4 sm:mr-1" />
              <span className="hidden sm:inline">Prev</span>
            </Button>

            <button
              type="button"
              data-play-pause-control="true"
              aria-pressed={isActivelyReadingOneByOne}
              onClick={handlePrimaryPlayPause}
              title={
                isActivelyReadingOneByOne
                  ? "Pause Reading (Space)"
                  : isAudioPaused
                    ? "Resume Reading (Space)"
                    : "Read Passages One-by-One (Space)"
              }
              className={cn(
                "inline-flex items-center justify-center gap-1 h-8 sm:h-9 w-full sm:w-auto px-3 sm:px-5 rounded-none text-[11px] sm:text-xs font-semibold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer border outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 touch-manipulation select-none transition-colors",
                isActivelyReadingOneByOne
                  ? isDarkMode
                    ? "bg-amber-500 border-transparent text-[#141210] hover:bg-amber-500/90 hover:text-[#141210] shadow-sm"
                    : "light-bronze-btn"
                  : isDarkMode
                    ? "bg-[#d4c5b0] border-transparent text-[#141210] hover:bg-[#ddd0be] hover:text-[#141210] shadow-sm"
                    : "light-walnut-btn",
              )}
            >
              {isAudioLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin shrink-0" />
                  <span className="sm:hidden">Loading</span>
                  <span className="hidden sm:inline">Loading...</span>
                </>
              ) : isActivelyReadingOneByOne ? (
                <>
                  <Pause className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                  <span className="sm:hidden">Pause</span>
                  <span className="hidden sm:inline">Pause Reading</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                  <span className="sm:hidden">
                    {isAudioPaused ? "Resume" : "Read"}
                  </span>
                  <span className="hidden sm:inline">
                    {isAudioPaused ? "Resume Reading" : "Read One-by-One"}
                  </span>
                </>
              )}
            </button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onNextDialogue}
              disabled={
                !nextSceneInfo &&
                currentDialogueIndex >= totalSceneDialogues - 1
              }
              title="Next Passage (→, ↓, or Enter)"
              className={cn(
                "hidden sm:inline-flex h-9 px-2.5 sm:px-3 rounded-none border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all",
                isDarkMode
                  ? "border-[#332b23] bg-[#1e1a16] text-[#e0d7ca] hover:bg-[#2a241e] hover:text-white"
                  : "light-vellum-btn",
              )}
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-4 h-4 sm:ml-1" />
            </Button>
          </div>

          {/* Right: Voice Toggle, Continuous Auto-Step, & Tempo */}
          <div className="flex items-center gap-2 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleAudioEnabled}
              title={
                isAudioEnabled
                  ? "Voice Narration On (Click for Silent Reading)"
                  : "Voice Muted (Click to Enable Character Voices)"
              }
              className={cn(
                "h-8 w-8 px-0 sm:w-auto sm:px-2.5 border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                isAudioEnabled
                  ? isDarkMode
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                    : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471]"
                  : isDarkMode
                    ? "border-[#332b23] bg-[#1b1714] text-[#9c9081] hover:text-white"
                    : "border-[#a4875e] bg-[#decaa9] text-[#6e6050] hover:text-black",
              )}
            >
              {isAudioEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">
                {isAudioEnabled ? "Voice On" : "Muted"}
              </span>
            </button>

            {isAudioEnabled && (
              <button
                type="button"
                onClick={() => onSetAutoAdvance(!isAutoAdvance)}
                title="Automatically advance to the next dialogue when narration finishes"
                className={cn(
                  "h-8 px-2.5 border text-xs font-medium hidden sm:inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
                  isAutoAdvance
                    ? isDarkMode
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                      : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#c4a471]"
                    : isDarkMode
                      ? "border-[#332b23] bg-[#1b1714] text-[#9c9081] hover:text-white"
                      : "border-[#a4875e] bg-[#decaa9] text-[#6e6050] hover:text-black",
                )}
              >
                <span>Auto-Next: {isAutoAdvance ? "On" : "Off"}</span>
              </button>
            )}

            <ReadingSpeedControl
              readingSpeed={readingSpeed}
              onChangeSpeed={onSetReadingSpeed}
              isAudioEnabled={isAudioEnabled}
              isDarkMode={isDarkMode}
              variant="footer"
              className="px-2 sm:px-2.5 text-[11px] sm:text-xs gap-1 sm:gap-1.5"
            />
          </div>
        </div>
      </footer>

      {typeof document !== "undefined" &&
        hoveredPortraitCard &&
        createPortal(
          (() => {
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            const hasPortrait = Boolean(hoveredPortraitCard.spriteUrl);
            const cardWidth = Math.min(
              hasPortrait ? 440 : 300,
              viewportWidth - 24,
            );
            const left = Math.max(
              12,
              Math.min(
                hoveredPortraitCard.rect.left,
                viewportWidth - cardWidth - 12,
              ),
            );
            const showBelow =
              hoveredPortraitCard.rect.bottom + (hasPortrait ? 260 : 240) <=
              viewportHeight;
            const positionStyle: React.CSSProperties = showBelow
              ? {
                  left,
                  top: hoveredPortraitCard.rect.bottom + 8,
                  width: cardWidth,
                }
              : {
                  left,
                  bottom: Math.max(
                    12,
                    viewportHeight - hoveredPortraitCard.rect.top + 8,
                  ),
                  width: cardWidth,
                };

            return (
              <div
                style={positionStyle}
                className="fixed z-[120] pointer-events-none animate-in fade-in duration-150"
              >
                <CharacterHoverCard
                  character={hoveredPortraitCard.speaker}
                  mood={hoveredPortraitCard.mood}
                  isDarkMode={isDarkMode}
                  actionHint="Click for cast"
                  portraitUrl={hoveredPortraitCard.spriteUrl || undefined}
                  portraitRefreshKey={assetVersion}
                />
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
});
StackedReaderView.displayName = "StackedReaderView";
