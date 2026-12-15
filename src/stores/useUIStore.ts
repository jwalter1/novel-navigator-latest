import { create } from "zustand";
import type { Dispatch, SetStateAction } from "react";
import type { QuoteSharePayload } from "../lib/quoteImageGenerator";
import type { Bookmark, Highlight } from "../services/cacheService";
import type { VisualStageNavMenu } from "../components/VisualStageHeader";
import type { SelectedCharacterVoiceTarget } from "../components/CharacterVoiceModal";
import type { AdminTab } from "../components/AdminPanel";
import type { ReadingSessionSummaryData } from "../components/ReadingSessionSummaryModal";
import {
  StageTextureType,
  clampStageTextureIntensity,
  loadStoredStageTexture,
  loadStoredStageTextureIntensity,
  saveStoredStageTexture,
  saveStoredStageTextureIntensity,
} from "../components/StageTextureOverlay";

export type ReaderViewMode = "visual" | "stacked";

export interface AnnotationDialogState {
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
}

export interface EditingBookmarkItem {
  type: "bookmark" | "highlight";
  id: string;
}

function resolveUpdater<T>(prev: T, nextOrUpdater: SetStateAction<T>): T {
  return typeof nextOrUpdater === "function"
    ? (nextOrUpdater as (prevState: T) => T)(prev)
    : nextOrUpdater;
}

function readInitialDarkMode(): boolean {
  try {
    const pref = localStorage.getItem("themePreference");
    if (pref === "light") return false;
    if (pref === "dark") return true;
    return true;
  } catch {
    return true;
  }
}

function readInitialReaderViewMode(): ReaderViewMode {
  try {
    return localStorage.getItem("readerViewMode_v2") === "visual"
      ? "visual"
      : "stacked";
  } catch {
    return "stacked";
  }
}

export const ADMIN_SELECTED_NOVEL_STORAGE_KEY = "chronicle_admin_novel_id";
export const ADMIN_ACTIVE_TAB_STORAGE_KEY = "chronicle_admin_active_tab";
export const ADMIN_PANEL_OPEN_STORAGE_KEY = "chronicle_admin_is_open";
export const DEFAULT_ADMIN_NOVEL_ID = "animal-farm";
export const DEFAULT_ADMIN_ACTIVE_TAB: AdminTab = "generate";

const VALID_ADMIN_TAB_MAP: Record<AdminTab, true> = {
  generate: true,
  details: true,
  browse: true,
  preview: true,
  prompts: true,
  sprites: true,
  voices: true,
  thematic: true,
  export: true,
  costs: true,
  errors: true,
};

export function isValidAdminTab(value: unknown): value is AdminTab {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(VALID_ADMIN_TAB_MAP, value)
  );
}

export function readInitialAdminNovelId(): string {
  try {
    const stored = localStorage.getItem(ADMIN_SELECTED_NOVEL_STORAGE_KEY)?.trim();
    return stored ? stored : DEFAULT_ADMIN_NOVEL_ID;
  } catch {
    return DEFAULT_ADMIN_NOVEL_ID;
  }
}

export function readInitialAdminActiveTab(): AdminTab {
  try {
    const stored = localStorage.getItem(ADMIN_ACTIVE_TAB_STORAGE_KEY);
    return isValidAdminTab(stored) ? stored : DEFAULT_ADMIN_ACTIVE_TAB;
  } catch {
    return DEFAULT_ADMIN_ACTIVE_TAB;
  }
}

export function readStoredAdminPanelOpen(): boolean {
  try {
    return localStorage.getItem(ADMIN_PANEL_OPEN_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveAdminNovelId(id: string): void {
  try {
    const trimmed = id.trim();
    if (trimmed) {
      localStorage.setItem(ADMIN_SELECTED_NOVEL_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

function saveAdminActiveTab(tab: AdminTab): void {
  try {
    if (isValidAdminTab(tab)) {
      localStorage.setItem(ADMIN_ACTIVE_TAB_STORAGE_KEY, tab);
    }
  } catch {
    // ignore storage errors
  }
}

function saveAdminPanelOpen(isOpen: boolean): void {
  try {
    if (isOpen) {
      localStorage.setItem(ADMIN_PANEL_OPEN_STORAGE_KEY, "true");
    } else {
      localStorage.removeItem(ADMIN_PANEL_OPEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export interface UIStoreState {
  isMenuOpen: boolean;
  isDialogueHidden: boolean;
  isFullscreen: boolean;
  isSideNotesCollapsed: boolean;
  isShakespearePanelCollapsed: boolean;
  readerViewMode: ReaderViewMode;
  isDarkMode: boolean;
  stageTexture: StageTextureType;
  stageTextureIntensity: number;

  // Navigation & Search modals
  isChapterMenuOpen: boolean;
  isQuickJumpOpen: boolean;
  quickJumpInitialQuery: string;
  isLibrarySearchOpen: boolean;
  librarySearchInitialQuery: string;
  openVisualNavMenu: VisualStageNavMenu;
  isNavOpen: boolean;

  // Bookmarks, Highlights & Sharing modals
  isBookmarksOpen: boolean;
  bookmarksAnchorEl: HTMLElement | null;
  quoteSharePayload: QuoteSharePayload | null;
  bookmarksInitialNovelId: string | null;
  activeBookmarkTab: "bookmarks" | "highlights";
  initialEditingBookmarkItem: EditingBookmarkItem | null;
  annotationDialogState: AnnotationDialogState | null;

  // Companion, Vocab, Progress & Character modals
  isChatOpen: boolean;
  requestedChatId: string | null;
  isSettingsOpen: boolean;
  isAuthModalOpen: boolean;
  authModalAnchorEl: HTMLElement | null;
  isCloudSyncModalOpen: boolean;
  isOfflineLibraryModalOpen: boolean;
  authModalInitialView: "signin" | "account" | "delete";
  isVoiceSettingsOpen: boolean;
  isPreviewAllVoicesOpen: boolean;
  isCharVoiceSelectorOpen: boolean;
  selectedCharForVoice: SelectedCharacterVoiceTarget | null;
  isProgressOpen: boolean;
  isRelationshipMapOpen: boolean;
  relationshipMapInitialCharId: string | null;
  isDramatisPersonaeOpen: boolean;
  dramatisPersonaeInitialCharId: string | null;
  completedSessionSummary: ReadingSessionSummaryData | null;
  isSessionLogOpen: boolean;
  sessionLogInitialScope: "all" | "current";
  isReadingHistoryOpen: boolean;
  readingHistoryAnchorEl: HTMLElement | null;
  readingHistoryInitialScope: "all" | "current";
  readingHistoryTargetUid: string | null;
  isVocabularyOpen: boolean;
  isImportQueueOpen: boolean;
  vocabInitialWordId: string | null;
  isBackgroundSelectorOpen: boolean;
  isRegenerateModalOpen: boolean;
  spritePromptAddition: string;
  isSpriteHistoryOpen: boolean;
  isImageGeneratorOpen: boolean;
  isCharLoreOpen: boolean;
  isAdminOpen: boolean;
  adminActiveTab: AdminTab;
  adminNovelId: string;

  // Actions (Dispatch<SetStateAction<T>> compatible)
  setIsMenuOpen: Dispatch<SetStateAction<boolean>>;
  setIsDialogueHidden: Dispatch<SetStateAction<boolean>>;
  setIsFullscreen: Dispatch<SetStateAction<boolean>>;
  setIsSideNotesCollapsed: Dispatch<SetStateAction<boolean>>;
  setIsShakespearePanelCollapsed: Dispatch<SetStateAction<boolean>>;
  setReaderViewMode: Dispatch<SetStateAction<ReaderViewMode>>;
  setIsDarkMode: Dispatch<SetStateAction<boolean>>;
  toggleDarkMode: () => void;
  setStageTexture: Dispatch<SetStateAction<StageTextureType>>;
  setStageTextureIntensity: Dispatch<SetStateAction<number>>;
  changeStageTexture: (nextTexture: StageTextureType) => void;
  changeStageTextureIntensity: (nextIntensity: number) => void;

  setIsChapterMenuOpen: Dispatch<SetStateAction<boolean>>;
  setIsQuickJumpOpen: Dispatch<SetStateAction<boolean>>;
  setQuickJumpInitialQuery: Dispatch<SetStateAction<string>>;
  setIsLibrarySearchOpen: Dispatch<SetStateAction<boolean>>;
  setLibrarySearchInitialQuery: Dispatch<SetStateAction<string>>;
  setOpenVisualNavMenu: Dispatch<SetStateAction<VisualStageNavMenu>>;
  setIsNavOpen: Dispatch<SetStateAction<boolean>>;

  setIsBookmarksOpen: Dispatch<SetStateAction<boolean>>;
  setBookmarksAnchorEl: Dispatch<SetStateAction<HTMLElement | null>>;
  setQuoteSharePayload: Dispatch<SetStateAction<QuoteSharePayload | null>>;
  setBookmarksInitialNovelId: Dispatch<SetStateAction<string | null>>;
  setActiveBookmarkTab: Dispatch<SetStateAction<"bookmarks" | "highlights">>;
  setInitialEditingBookmarkItem: Dispatch<SetStateAction<EditingBookmarkItem | null>>;
  setAnnotationDialogState: Dispatch<SetStateAction<AnnotationDialogState | null>>;

  setIsChatOpen: Dispatch<SetStateAction<boolean>>;
  setRequestedChatId: Dispatch<SetStateAction<string | null>>;
  setIsSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setIsAuthModalOpen: Dispatch<SetStateAction<boolean>>;
  setAuthModalAnchorEl: Dispatch<SetStateAction<HTMLElement | null>>;
  setIsCloudSyncModalOpen: Dispatch<SetStateAction<boolean>>;
  setIsOfflineLibraryModalOpen: Dispatch<SetStateAction<boolean>>;
  setAuthModalInitialView: Dispatch<SetStateAction<"signin" | "account" | "delete">>;
  setIsVoiceSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setIsPreviewAllVoicesOpen: Dispatch<SetStateAction<boolean>>;
  setIsCharVoiceSelectorOpen: Dispatch<SetStateAction<boolean>>;
  setSelectedCharForVoice: Dispatch<SetStateAction<SelectedCharacterVoiceTarget | null>>;
  setIsProgressOpen: Dispatch<SetStateAction<boolean>>;
  setIsRelationshipMapOpen: Dispatch<SetStateAction<boolean>>;
  setRelationshipMapInitialCharId: Dispatch<SetStateAction<string | null>>;
  setIsDramatisPersonaeOpen: Dispatch<SetStateAction<boolean>>;
  setDramatisPersonaeInitialCharId: Dispatch<SetStateAction<string | null>>;
  setCompletedSessionSummary: Dispatch<SetStateAction<ReadingSessionSummaryData | null>>;
  setIsSessionLogOpen: Dispatch<SetStateAction<boolean>>;
  setSessionLogInitialScope: Dispatch<SetStateAction<"all" | "current">>;
  setIsReadingHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setReadingHistoryAnchorEl: Dispatch<SetStateAction<HTMLElement | null>>;
  setReadingHistoryInitialScope: Dispatch<SetStateAction<"all" | "current">>;
  setReadingHistoryTargetUid: Dispatch<SetStateAction<string | null>>;
  setIsVocabularyOpen: Dispatch<SetStateAction<boolean>>;
  setIsImportQueueOpen: Dispatch<SetStateAction<boolean>>;
  setVocabInitialWordId: Dispatch<SetStateAction<string | null>>;
  setIsBackgroundSelectorOpen: Dispatch<SetStateAction<boolean>>;
  setIsRegenerateModalOpen: Dispatch<SetStateAction<boolean>>;
  setSpritePromptAddition: Dispatch<SetStateAction<string>>;
  setIsSpriteHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setIsImageGeneratorOpen: Dispatch<SetStateAction<boolean>>;
  setIsCharLoreOpen: Dispatch<SetStateAction<boolean>>;
  setIsAdminOpen: Dispatch<SetStateAction<boolean>>;
  setAdminActiveTab: Dispatch<SetStateAction<AdminTab>>;
  setAdminNovelId: Dispatch<SetStateAction<string>>;
}

export const useUIStore = create<UIStoreState>((set) => ({
  isMenuOpen: true,
  isDialogueHidden: false,
  isFullscreen: false,
  isSideNotesCollapsed: false,
  isShakespearePanelCollapsed:
    typeof window !== "undefined" ? window.innerWidth < 640 : false,
  readerViewMode: readInitialReaderViewMode(),
  isDarkMode: readInitialDarkMode(),
  stageTexture: loadStoredStageTexture(),
  stageTextureIntensity: loadStoredStageTextureIntensity(),

  isChapterMenuOpen: false,
  isQuickJumpOpen: false,
  quickJumpInitialQuery: "",
  isLibrarySearchOpen: false,
  librarySearchInitialQuery: "",
  openVisualNavMenu: null,
  isNavOpen: false,

  isBookmarksOpen: false,
  bookmarksAnchorEl: null,
  quoteSharePayload: null,
  bookmarksInitialNovelId: null,
  activeBookmarkTab: "highlights",
  initialEditingBookmarkItem: null,
  annotationDialogState: null,

  isChatOpen: false,
  requestedChatId: null,
  isSettingsOpen: false,
  isAuthModalOpen: false,
  authModalAnchorEl: null,
  isCloudSyncModalOpen: false,
  isOfflineLibraryModalOpen: false,
  authModalInitialView: "signin",
  isVoiceSettingsOpen: false,
  isPreviewAllVoicesOpen: false,
  isCharVoiceSelectorOpen: false,
  selectedCharForVoice: null,
  isProgressOpen: false,
  isRelationshipMapOpen: false,
  relationshipMapInitialCharId: null,
  isDramatisPersonaeOpen: false,
  dramatisPersonaeInitialCharId: null,
  completedSessionSummary: null,
  isSessionLogOpen: false,
  sessionLogInitialScope: "all",
  isReadingHistoryOpen: false,
  readingHistoryAnchorEl: null,
  readingHistoryInitialScope: "all",
  readingHistoryTargetUid: null,
  isVocabularyOpen: false,
  isImportQueueOpen: false,
  vocabInitialWordId: null,
  isBackgroundSelectorOpen: false,
  isRegenerateModalOpen: false,
  spritePromptAddition: "",
  isSpriteHistoryOpen: false,
  isImageGeneratorOpen: false,
  isCharLoreOpen: false,
  isAdminOpen: false,
  adminActiveTab: readInitialAdminActiveTab(),
  adminNovelId: readInitialAdminNovelId(),

  setIsMenuOpen: (v) => set((s) => ({ isMenuOpen: resolveUpdater(s.isMenuOpen, v) })),
  setIsDialogueHidden: (v) =>
    set((s) => ({ isDialogueHidden: resolveUpdater(s.isDialogueHidden, v) })),
  setIsFullscreen: (v) => set((s) => ({ isFullscreen: resolveUpdater(s.isFullscreen, v) })),
  setIsSideNotesCollapsed: (v) =>
    set((s) => ({ isSideNotesCollapsed: resolveUpdater(s.isSideNotesCollapsed, v) })),
  setIsShakespearePanelCollapsed: (v) =>
    set((s) => ({
      isShakespearePanelCollapsed: resolveUpdater(s.isShakespearePanelCollapsed, v),
    })),
  setReaderViewMode: (v) =>
    set((s) => ({ readerViewMode: resolveUpdater(s.readerViewMode, v) })),
  setIsDarkMode: (v) => set((s) => ({ isDarkMode: resolveUpdater(s.isDarkMode, v) })),
  toggleDarkMode: () => set((s) => ({ isDarkMode: !s.isDarkMode })),
  setStageTexture: (v) => set((s) => ({ stageTexture: resolveUpdater(s.stageTexture, v) })),
  setStageTextureIntensity: (v) =>
    set((s) => ({
      stageTextureIntensity: resolveUpdater(s.stageTextureIntensity, v),
    })),
  changeStageTexture: (nextTexture) => {
    set({ stageTexture: nextTexture });
    saveStoredStageTexture(nextTexture);
  },
  changeStageTextureIntensity: (nextIntensity) => {
    const clamped = clampStageTextureIntensity(nextIntensity);
    set({ stageTextureIntensity: clamped });
    saveStoredStageTextureIntensity(clamped);
  },

  setIsChapterMenuOpen: (v) =>
    set((s) => ({ isChapterMenuOpen: resolveUpdater(s.isChapterMenuOpen, v) })),
  setIsQuickJumpOpen: (v) =>
    set((s) => ({ isQuickJumpOpen: resolveUpdater(s.isQuickJumpOpen, v) })),
  setQuickJumpInitialQuery: (v) =>
    set((s) => ({ quickJumpInitialQuery: resolveUpdater(s.quickJumpInitialQuery, v) })),
  setIsLibrarySearchOpen: (v) =>
    set((s) => ({ isLibrarySearchOpen: resolveUpdater(s.isLibrarySearchOpen, v) })),
  setLibrarySearchInitialQuery: (v) =>
    set((s) => ({
      librarySearchInitialQuery: resolveUpdater(s.librarySearchInitialQuery, v),
    })),
  setOpenVisualNavMenu: (v) =>
    set((s) => ({ openVisualNavMenu: resolveUpdater(s.openVisualNavMenu, v) })),
  setIsNavOpen: (v) => set((s) => ({ isNavOpen: resolveUpdater(s.isNavOpen, v) })),

  setIsBookmarksOpen: (v) =>
    set((s) => ({ isBookmarksOpen: resolveUpdater(s.isBookmarksOpen, v) })),
  setBookmarksAnchorEl: (v) =>
    set((s) => ({ bookmarksAnchorEl: resolveUpdater(s.bookmarksAnchorEl, v) })),
  setQuoteSharePayload: (v) =>
    set((s) => ({ quoteSharePayload: resolveUpdater(s.quoteSharePayload, v) })),
  setBookmarksInitialNovelId: (v) =>
    set((s) => ({
      bookmarksInitialNovelId: resolveUpdater(s.bookmarksInitialNovelId, v),
    })),
  setActiveBookmarkTab: (v) =>
    set((s) => ({ activeBookmarkTab: resolveUpdater(s.activeBookmarkTab, v) })),
  setInitialEditingBookmarkItem: (v) =>
    set((s) => ({
      initialEditingBookmarkItem: resolveUpdater(s.initialEditingBookmarkItem, v),
    })),
  setAnnotationDialogState: (v) =>
    set((s) => ({
      annotationDialogState: resolveUpdater(s.annotationDialogState, v),
    })),

  setIsChatOpen: (v) => set((s) => ({ isChatOpen: resolveUpdater(s.isChatOpen, v) })),
  setRequestedChatId: (v) =>
    set((s) => ({ requestedChatId: resolveUpdater(s.requestedChatId, v) })),
  setIsSettingsOpen: (v) =>
    set((s) => ({ isSettingsOpen: resolveUpdater(s.isSettingsOpen, v) })),
  setIsAuthModalOpen: (v) =>
    set((s) => ({ isAuthModalOpen: resolveUpdater(s.isAuthModalOpen, v) })),
  setAuthModalAnchorEl: (v) =>
    set((s) => ({ authModalAnchorEl: resolveUpdater(s.authModalAnchorEl, v) })),
  setIsCloudSyncModalOpen: (v) =>
    set((s) => ({ isCloudSyncModalOpen: resolveUpdater(s.isCloudSyncModalOpen, v) })),
  setIsOfflineLibraryModalOpen: (v) =>
    set((s) => ({
      isOfflineLibraryModalOpen: resolveUpdater(s.isOfflineLibraryModalOpen, v),
    })),
  setAuthModalInitialView: (v) =>
    set((s) => ({ authModalInitialView: resolveUpdater(s.authModalInitialView, v) })),
  setIsVoiceSettingsOpen: (v) =>
    set((s) => ({ isVoiceSettingsOpen: resolveUpdater(s.isVoiceSettingsOpen, v) })),
  setIsPreviewAllVoicesOpen: (v) =>
    set((s) => ({
      isPreviewAllVoicesOpen: resolveUpdater(s.isPreviewAllVoicesOpen, v),
    })),
  setIsCharVoiceSelectorOpen: (v) =>
    set((s) => ({
      isCharVoiceSelectorOpen: resolveUpdater(s.isCharVoiceSelectorOpen, v),
    })),
  setSelectedCharForVoice: (v) =>
    set((s) => ({ selectedCharForVoice: resolveUpdater(s.selectedCharForVoice, v) })),
  setIsProgressOpen: (v) =>
    set((s) => ({ isProgressOpen: resolveUpdater(s.isProgressOpen, v) })),
  setIsRelationshipMapOpen: (v) =>
    set((s) => ({ isRelationshipMapOpen: resolveUpdater(s.isRelationshipMapOpen, v) })),
  setRelationshipMapInitialCharId: (v) =>
    set((s) => ({
      relationshipMapInitialCharId: resolveUpdater(s.relationshipMapInitialCharId, v),
    })),
  setIsDramatisPersonaeOpen: (v) =>
    set((s) => ({ isDramatisPersonaeOpen: resolveUpdater(s.isDramatisPersonaeOpen, v) })),
  setDramatisPersonaeInitialCharId: (v) =>
    set((s) => ({
      dramatisPersonaeInitialCharId: resolveUpdater(s.dramatisPersonaeInitialCharId, v),
    })),
  setCompletedSessionSummary: (v) =>
    set((s) => ({
      completedSessionSummary: resolveUpdater(s.completedSessionSummary, v),
    })),
  setIsSessionLogOpen: (v) =>
    set((s) => ({ isSessionLogOpen: resolveUpdater(s.isSessionLogOpen, v) })),
  setSessionLogInitialScope: (v) =>
    set((s) => ({
      sessionLogInitialScope: resolveUpdater(s.sessionLogInitialScope, v),
    })),
  setIsReadingHistoryOpen: (v) =>
    set((s) => ({ isReadingHistoryOpen: resolveUpdater(s.isReadingHistoryOpen, v) })),
  setReadingHistoryAnchorEl: (v) =>
    set((s) => ({
      readingHistoryAnchorEl: resolveUpdater(s.readingHistoryAnchorEl, v),
    })),
  setReadingHistoryInitialScope: (v) =>
    set((s) => ({
      readingHistoryInitialScope: resolveUpdater(s.readingHistoryInitialScope, v),
    })),
  setReadingHistoryTargetUid: (v) =>
    set((s) => ({
      readingHistoryTargetUid: resolveUpdater(s.readingHistoryTargetUid, v),
    })),
  setIsVocabularyOpen: (v) =>
    set((s) => ({ isVocabularyOpen: resolveUpdater(s.isVocabularyOpen, v) })),
  setIsImportQueueOpen: (v) =>
    set((s) => ({ isImportQueueOpen: resolveUpdater(s.isImportQueueOpen, v) })),
  setVocabInitialWordId: (v) =>
    set((s) => ({ vocabInitialWordId: resolveUpdater(s.vocabInitialWordId, v) })),
  setIsBackgroundSelectorOpen: (v) =>
    set((s) => ({
      isBackgroundSelectorOpen: resolveUpdater(s.isBackgroundSelectorOpen, v),
    })),
  setIsRegenerateModalOpen: (v) =>
    set((s) => ({ isRegenerateModalOpen: resolveUpdater(s.isRegenerateModalOpen, v) })),
  setSpritePromptAddition: (v) =>
    set((s) => ({ spritePromptAddition: resolveUpdater(s.spritePromptAddition, v) })),
  setIsSpriteHistoryOpen: (v) =>
    set((s) => ({ isSpriteHistoryOpen: resolveUpdater(s.isSpriteHistoryOpen, v) })),
  setIsImageGeneratorOpen: (v) =>
    set((s) => ({ isImageGeneratorOpen: resolveUpdater(s.isImageGeneratorOpen, v) })),
  setIsCharLoreOpen: (v) =>
    set((s) => ({ isCharLoreOpen: resolveUpdater(s.isCharLoreOpen, v) })),
  setIsAdminOpen: (v) =>
    set((s) => {
      const next = resolveUpdater(s.isAdminOpen, v);
      saveAdminPanelOpen(next);
      return { isAdminOpen: next };
    }),
  setAdminActiveTab: (v) =>
    set((s) => {
      const resolved = resolveUpdater(s.adminActiveTab, v);
      const next = isValidAdminTab(resolved)
        ? resolved
        : DEFAULT_ADMIN_ACTIVE_TAB;
      saveAdminActiveTab(next);
      return { adminActiveTab: next };
    }),
  setAdminNovelId: (v) =>
    set((s) => {
      const resolved = resolveUpdater(s.adminNovelId, v);
      const next =
        typeof resolved === "string" && resolved.trim()
          ? resolved.trim()
          : DEFAULT_ADMIN_NOVEL_ID;
      saveAdminNovelId(next);
      return { adminNovelId: next };
    }),
}));
