import { create } from "zustand";
import type { Dispatch, SetStateAction } from "react";
import type { BookVersion, Novel } from "../types";
import type { VoiceName } from "../services/ttsService";

export interface DialogueCoordinate {
  chapter: number;
  scene: number;
  dialogue: number;
}

function resolveUpdater<T>(prev: T, nextOrUpdater: SetStateAction<T>): T {
  return typeof nextOrUpdater === "function"
    ? (nextOrUpdater as (prevState: T) => T)(prev)
    : nextOrUpdater;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function readBooleanStorage(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? raw === "true" : fallback;
  } catch {
    return fallback;
  }
}

function readNumberStorage(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export interface ReaderStoreState {
  selectedNovelId: string | null;
  novel: Novel | null;
  isNovelLoading: boolean;
  novelLoadError: string | null;
  novelReloadNonce: number;
  bookVersions: Record<string, BookVersion>;

  currentChapterIndex: number;
  currentSceneIndex: number;
  currentDialogueIndex: number;
  readyReaderViewKey: string;
  progressRefreshKey: number;
  jumpRequestNonce: number;
  history: DialogueCoordinate[];
  errorMessage: string | null;

  // Library user shelves
  pinnedNovelIds: string[];
  currentlyReadingNovelIds: string[];
  currentlyReadingDismissedIds: string[];
  currentlyReadingInitialized: boolean;
  wantToReadNovelIds: string[];

  // Audio & Reading Pacing
  isAudioEnabled: boolean;
  isAudioLoading: boolean;
  isAudioStarting: boolean;
  isElevenLabsActive: boolean;
  isCacheActive: boolean;
  isAudioPlaying: boolean;
  isAutoAdvancePending: boolean;
  isAudioPaused: boolean;
  isImmersiveReaderEnabled: boolean;
  isVariableNarrationPacing: boolean;
  readerTypography: "serif" | "sans";
  isVisualSilentPlaying: boolean;
  isScenePaused: boolean;
  isManualPaused: boolean;
  readingSpeed: number;
  isAutoAdvance: boolean;
  autoAdvanceDelay: number;
  voiceIdOverrides: Record<string, string>;
  voiceOverrides: Record<string, VoiceName>;
  elevenLabsVoices: any[];
  isFetchingVoices: boolean;

  // Setters (Dispatch<SetStateAction<T>> compatible)
  setSelectedNovelId: Dispatch<SetStateAction<string | null>>;
  setNovel: Dispatch<SetStateAction<Novel | null>>;
  setIsNovelLoading: Dispatch<SetStateAction<boolean>>;
  setNovelLoadError: Dispatch<SetStateAction<string | null>>;
  setNovelReloadNonce: Dispatch<SetStateAction<number>>;
  setBookVersions: Dispatch<SetStateAction<Record<string, BookVersion>>>;

  setCurrentChapterIndex: Dispatch<SetStateAction<number>>;
  setCurrentSceneIndex: Dispatch<SetStateAction<number>>;
  setCurrentDialogueIndex: Dispatch<SetStateAction<number>>;
  setReadyReaderViewKey: Dispatch<SetStateAction<string>>;
  setProgressRefreshKey: Dispatch<SetStateAction<number>>;
  setJumpRequestNonce: Dispatch<SetStateAction<number>>;
  setHistory: Dispatch<SetStateAction<DialogueCoordinate[]>>;
  setErrorMessage: Dispatch<SetStateAction<string | null>>;

  setPinnedNovelIds: Dispatch<SetStateAction<string[]>>;
  setCurrentlyReadingNovelIds: Dispatch<SetStateAction<string[]>>;
  setCurrentlyReadingDismissedIds: Dispatch<SetStateAction<string[]>>;
  setCurrentlyReadingInitialized: Dispatch<SetStateAction<boolean>>;
  setWantToReadNovelIds: Dispatch<SetStateAction<string[]>>;

  setIsAudioEnabled: Dispatch<SetStateAction<boolean>>;
  setIsAudioLoading: Dispatch<SetStateAction<boolean>>;
  setIsAudioStarting: Dispatch<SetStateAction<boolean>>;
  setIsElevenLabsActive: Dispatch<SetStateAction<boolean>>;
  setIsCacheActive: Dispatch<SetStateAction<boolean>>;
  setIsAudioPlaying: Dispatch<SetStateAction<boolean>>;
  setIsAutoAdvancePending: Dispatch<SetStateAction<boolean>>;
  setIsAudioPaused: Dispatch<SetStateAction<boolean>>;
  setIsImmersiveReaderEnabled: Dispatch<SetStateAction<boolean>>;
  setIsVariableNarrationPacing: Dispatch<SetStateAction<boolean>>;
  setReaderTypography: Dispatch<SetStateAction<"serif" | "sans">>;
  setIsVisualSilentPlaying: Dispatch<SetStateAction<boolean>>;
  setIsScenePaused: Dispatch<SetStateAction<boolean>>;
  setIsManualPaused: Dispatch<SetStateAction<boolean>>;
  setReadingSpeed: Dispatch<SetStateAction<number>>;
  setIsAutoAdvance: Dispatch<SetStateAction<boolean>>;
  setAutoAdvanceDelay: Dispatch<SetStateAction<number>>;
  setVoiceIdOverrides: Dispatch<SetStateAction<Record<string, string>>>;
  setVoiceOverrides: Dispatch<SetStateAction<Record<string, VoiceName>>>;
  setElevenLabsVoices: Dispatch<SetStateAction<any[]>>;
  setIsFetchingVoices: Dispatch<SetStateAction<boolean>>;
}

export const useReaderStore = create<ReaderStoreState>((set) => ({
  selectedNovelId: null,
  novel: null,
  isNovelLoading: false,
  novelLoadError: null,
  novelReloadNonce: 0,
  bookVersions: readJsonStorage<Record<string, BookVersion>>("bookVersions", {}),

  currentChapterIndex: 0,
  currentSceneIndex: 0,
  currentDialogueIndex: 0,
  readyReaderViewKey: "",
  progressRefreshKey: 0,
  jumpRequestNonce: 0,
  history: [],
  errorMessage: null,

  pinnedNovelIds: readJsonStorage<string[]>("pinnedNovelIds", []),
  currentlyReadingNovelIds: readJsonStorage<string[]>("currentlyReadingNovelIds", []),
  currentlyReadingDismissedIds: readJsonStorage<string[]>(
    "currentlyReadingDismissedIds",
    [],
  ),
  currentlyReadingInitialized:
    readBooleanStorage("currentlyReadingInitialized", false) ||
    (() => {
      try {
        return localStorage.getItem("currentlyReadingNovelIds") !== null;
      } catch {
        return false;
      }
    })(),
  wantToReadNovelIds: readJsonStorage<string[]>("wantToReadNovelIds", []),

  isAudioEnabled: readBooleanStorage("isAudioEnabled", true),
  isAudioLoading: false,
  isAudioStarting: false,
  isElevenLabsActive: false,
  isCacheActive: false,
  isAudioPlaying: false,
  isAutoAdvancePending: false,
  isAudioPaused: false,
  isImmersiveReaderEnabled: readBooleanStorage("isImmersiveReaderEnabled", true),
  isVariableNarrationPacing: readBooleanStorage("isVariableNarrationPacing", true),
  readerTypography: (() => {
    try {
      return localStorage.getItem("readerTypography") === "sans" ? "sans" : "serif";
    } catch {
      return "serif";
    }
  })(),
  isVisualSilentPlaying: false,
  isScenePaused: false,
  isManualPaused: false,
  readingSpeed: readNumberStorage("readingSpeed", 1.0),
  isAutoAdvance: readBooleanStorage("isAutoAdvance", false),
  autoAdvanceDelay: readNumberStorage("autoAdvanceDelay", 0),
  voiceIdOverrides: {},
  voiceOverrides: {},
  elevenLabsVoices: [],
  isFetchingVoices: false,

  setSelectedNovelId: (v) =>
    set((s) => ({ selectedNovelId: resolveUpdater(s.selectedNovelId, v) })),
  setNovel: (v) => set((s) => ({ novel: resolveUpdater(s.novel, v) })),
  setIsNovelLoading: (v) =>
    set((s) => ({ isNovelLoading: resolveUpdater(s.isNovelLoading, v) })),
  setNovelLoadError: (v) =>
    set((s) => ({ novelLoadError: resolveUpdater(s.novelLoadError, v) })),
  setNovelReloadNonce: (v) =>
    set((s) => ({ novelReloadNonce: resolveUpdater(s.novelReloadNonce, v) })),
  setBookVersions: (v) =>
    set((s) => ({ bookVersions: resolveUpdater(s.bookVersions, v) })),

  setCurrentChapterIndex: (v) =>
    set((s) => ({ currentChapterIndex: resolveUpdater(s.currentChapterIndex, v) })),
  setCurrentSceneIndex: (v) =>
    set((s) => ({ currentSceneIndex: resolveUpdater(s.currentSceneIndex, v) })),
  setCurrentDialogueIndex: (v) =>
    set((s) => ({ currentDialogueIndex: resolveUpdater(s.currentDialogueIndex, v) })),
  setReadyReaderViewKey: (v) =>
    set((s) => ({ readyReaderViewKey: resolveUpdater(s.readyReaderViewKey, v) })),
  setProgressRefreshKey: (v) =>
    set((s) => ({ progressRefreshKey: resolveUpdater(s.progressRefreshKey, v) })),
  setJumpRequestNonce: (v) =>
    set((s) => ({ jumpRequestNonce: resolveUpdater(s.jumpRequestNonce, v) })),
  setHistory: (v) => set((s) => ({ history: resolveUpdater(s.history, v) })),
  setErrorMessage: (v) =>
    set((s) => ({ errorMessage: resolveUpdater(s.errorMessage, v) })),

  setPinnedNovelIds: (v) =>
    set((s) => ({ pinnedNovelIds: resolveUpdater(s.pinnedNovelIds, v) })),
  setCurrentlyReadingNovelIds: (v) =>
    set((s) => ({
      currentlyReadingNovelIds: resolveUpdater(s.currentlyReadingNovelIds, v),
    })),
  setCurrentlyReadingDismissedIds: (v) =>
    set((s) => ({
      currentlyReadingDismissedIds: resolveUpdater(s.currentlyReadingDismissedIds, v),
    })),
  setCurrentlyReadingInitialized: (v) =>
    set((s) => ({
      currentlyReadingInitialized: resolveUpdater(s.currentlyReadingInitialized, v),
    })),
  setWantToReadNovelIds: (v) =>
    set((s) => ({
      wantToReadNovelIds: resolveUpdater(s.wantToReadNovelIds, v),
    })),

  setIsAudioEnabled: (v) =>
    set((s) => ({ isAudioEnabled: resolveUpdater(s.isAudioEnabled, v) })),
  setIsAudioLoading: (v) =>
    set((s) => ({ isAudioLoading: resolveUpdater(s.isAudioLoading, v) })),
  setIsAudioStarting: (v) =>
    set((s) => ({ isAudioStarting: resolveUpdater(s.isAudioStarting, v) })),
  setIsElevenLabsActive: (v) =>
    set((s) => ({ isElevenLabsActive: resolveUpdater(s.isElevenLabsActive, v) })),
  setIsCacheActive: (v) =>
    set((s) => ({ isCacheActive: resolveUpdater(s.isCacheActive, v) })),
  setIsAudioPlaying: (v) =>
    set((s) => ({ isAudioPlaying: resolveUpdater(s.isAudioPlaying, v) })),
  setIsAutoAdvancePending: (v) =>
    set((s) => ({ isAutoAdvancePending: resolveUpdater(s.isAutoAdvancePending, v) })),
  setIsAudioPaused: (v) =>
    set((s) => ({ isAudioPaused: resolveUpdater(s.isAudioPaused, v) })),
  setIsImmersiveReaderEnabled: (v) =>
    set((s) => ({
      isImmersiveReaderEnabled: resolveUpdater(s.isImmersiveReaderEnabled, v),
    })),
  setIsVariableNarrationPacing: (v) =>
    set((s) => ({
      isVariableNarrationPacing: resolveUpdater(s.isVariableNarrationPacing, v),
    })),
  setReaderTypography: (v) =>
    set((s) => ({ readerTypography: resolveUpdater(s.readerTypography, v) })),
  setIsVisualSilentPlaying: (v) =>
    set((s) => ({ isVisualSilentPlaying: resolveUpdater(s.isVisualSilentPlaying, v) })),
  setIsScenePaused: (v) =>
    set((s) => ({ isScenePaused: resolveUpdater(s.isScenePaused, v) })),
  setIsManualPaused: (v) =>
    set((s) => ({ isManualPaused: resolveUpdater(s.isManualPaused, v) })),
  setReadingSpeed: (v) =>
    set((s) => ({ readingSpeed: resolveUpdater(s.readingSpeed, v) })),
  setIsAutoAdvance: (v) =>
    set((s) => ({ isAutoAdvance: resolveUpdater(s.isAutoAdvance, v) })),
  setAutoAdvanceDelay: (v) =>
    set((s) => ({ autoAdvanceDelay: resolveUpdater(s.autoAdvanceDelay, v) })),
  setVoiceIdOverrides: (v) =>
    set((s) => ({ voiceIdOverrides: resolveUpdater(s.voiceIdOverrides, v) })),
  setVoiceOverrides: (v) =>
    set((s) => ({ voiceOverrides: resolveUpdater(s.voiceOverrides, v) })),
  setElevenLabsVoices: (v) =>
    set((s) => ({ elevenLabsVoices: resolveUpdater(s.elevenLabsVoices, v) })),
  setIsFetchingVoices: (v) =>
    set((s) => ({ isFetchingVoices: resolveUpdater(s.isFetchingVoices, v) })),
}));
