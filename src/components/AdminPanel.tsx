import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Loader2,
  Sparkles,
  CheckCircle,
  AlertCircle,
  Trash2,
  Image as ImageIcon,
  Eye,
  Plus,
  RefreshCw,
  Upload,
  Terminal,
  Save,
  X,
  Users,
  Mic,
  BookOpen,
  Download,
  Check,
  Layers,
  Volume2,
  Search,
  ChevronDown,
  Pin,
} from "lucide-react";
import {
  generateImage,
  uploadToS3,
  uploadMetadata,
  uploadMetadataWithHistory,
  getS3Metadata,
  checkS3Exists,
  listS3Objects,
  deleteS3Object,
} from "../services/imageService";
import {
  saveNovelPromptConfig,
  loadNovelPromptConfig,
  saveScenePromptConfig,
  loadScenePromptConfig,
} from "../services/promptsService";
import {
  saveAllVoiceAssignments,
  loadAllVoiceAssignments,
} from "../services/voiceService";
import {
  clearVoiceConfigCache,
  generateSpeech,
  playAudio,
} from "../services/ttsService";
import {
  NOVEL_VOICE_ASSIGNMENTS,
  DEFAULT_NARRATOR_VOICE,
} from "../data/voiceAssignments";
import { PreviewAllVoicesModal } from "./PreviewAllVoicesModal";
import { SearchVoiceLibraryPanel, SearchVoiceCharacterInfo } from "./SearchVoiceLibraryPanel";
import { usePinnedElevenLabsVoices } from "../services/pinnedVoicesService";
import { assignBestElevenLabsVoicesForNovel } from "../lib/voiceMatcher";

import { ThematicGalleryTab } from "./ThematicGalleryTab";
import { ModalMaximizeButton } from "./ModalMaximizeButton";
import {
  deleteFromCache,
  saveToCache,
} from "../services/cacheService";
import {
  resolveSceneBackground,
  resolveCoverImage,
  getDeterministicSceneKey,
  getDeterministicPageKey,
  getAssignmentsKey,
  getDeterministicChapterKey,
  mergeAssignmentsForFilter,
  MergedAssignmentOverrides,
} from "../lib/resolutionUtils";

function appendCacheBuster(url: string | null | undefined, version: number | string): string {
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  const cleaned = url
    .replace(/([?&])t=\d+(&?)/g, (_, p1, p2) => (p1 === "?" && p2 ? "?" : p2 ? p1 : ""))
    .replace(/[?&]$/, "");
  const separator = cleaned.includes("?") ? "&" : "?";
  return `${cleaned}${separator}t=${version}`;
}

function cleanS3AssetUrl(url: string): string {
  if (!url || url.startsWith("data:") || url.startsWith("blob:")) return url;
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.delete("t");
    parsed.searchParams.delete("v");
    parsed.searchParams.delete("assetVersion");
    if (url.startsWith("/")) {
      return `${parsed.pathname}${parsed.search}`;
    }
    return parsed.toString();
  } catch {
    return url
      .replace(/([?&])(t|v|assetVersion)=[^&]*(&?)/g, (_, p1, _k, p3) =>
        p1 === "?" && p3 ? "?" : p3 ? p1 : "",
      )
      .replace(/[?&]$/, "");
  }
}
import {
  distillVisualPromptWithAI,
  resolveAssetContextFromKey,
} from "../lib/backgroundPromptUtils";
import { CachedAsset } from "./CachedAsset";
import { NOVEL_THEMES } from "../data/thematicBackgrounds";
import { NOVELS_METADATA } from "../data/bookData";
import { getNovelData } from "../data/bookData";
import { User } from "../firebase";
import { Novel, Scene, NovelMetadata, Chapter } from "../types";

import {
  exportNovelAsEpub,
  EpubDialogueFormat,
  EpubExportResult,
  isRedundantIntroScene,
} from "../services/epubExportService";

export type AdminTab =
  | "generate"
  | "browse"
  | "preview"
  | "prompts"
  | "sprites"
  | "voices"
  | "thematic"
  | "export";

type Tab = AdminTab;

interface AdminPanelProps {
  novels?: NovelMetadata[];
  user: User | null;
  assetVersion: number;
  onUpdateAssetVersion: (v: number) => void;
  activeTab?: AdminTab;
  onActiveTabChange?: (tab: AdminTab) => void;
  // Synced states
  globalPageImageOverrides?: Record<string, string>;
  globalSceneImageOverrides?: Record<string, string>;
  globalChapterImageOverrides?: Record<string, string>;
  globalBackgroundOverrides?: Record<string, string>;
  onSetPageImageOverrides: (
    setter: (prev: Record<string, string>) => Record<string, string>,
  ) => void;
  onSetSceneImageOverrides: (
    setter: (prev: Record<string, string>) => Record<string, string>,
  ) => void;
  onSetChapterImageOverrides: (
    setter: (prev: Record<string, string>) => Record<string, string>,
  ) => void;
  onSetBackgroundOverrides: (
    setter: (prev: Record<string, string>) => Record<string, string>,
  ) => void;
  selectedNovelId: string | null;
  onSelectNovel: (id: string) => void;
  bookVersions: Record<string, "abridged" | "unabridged">;
  onSetBookVersion: (id: string, version: "abridged" | "unabridged") => void;
  onClearVoiceOverrides?: () => void;
  voiceIdOverrides?: Record<string, string>;
  onSetVoiceIdOverrides?: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  availableVoices?: any[];
  onRefreshVoices?: () => Promise<void>;
  isDarkMode?: boolean;
}

interface VoicePickerProps {
  value: string;
  selectedVoiceName?: string;
  onChange: (voiceId: string) => void;
  availableVoices: any[];
  placeholder?: string;
  onPreview: (voiceId: string, voiceName: string) => Promise<void>;
  onRefreshVoices?: () => Promise<void>;
  isTesting?: boolean;
}

function VoicePicker({
  value,
  selectedVoiceName,
  onChange,
  availableVoices,
  placeholder = "Select a voice...",
  onPreview,
  onRefreshVoices,
  isTesting,
}: VoicePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [addingVoiceId] = useState<string | null>(null);
  const { pinnedVoices, pinnedVoiceIdSet, togglePinVoice } =
    usePinnedElevenLabsVoices();

  const availableIdSet = useMemo(
    () => new Set(availableVoices.map((v) => v.voice_id)),
    [availableVoices],
  );

  const selectedVoice =
    availableVoices.find((v) => v.voice_id === value) ||
    pinnedVoices.find((v) => v.voice_id === value) ||
    (value
      ? {
          voice_id: value,
          name: selectedVoiceName || `Voice Library (${value.slice(0, 8)}…)`,
          category: "voice library",
        }
      : undefined);

  const groupedVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery = (v: any) =>
      !q ||
      v.name?.toLowerCase().includes(q) ||
      v.category?.toLowerCase().includes(q) ||
      v.description?.toLowerCase().includes(q) ||
      (v.labels &&
        Object.values(v.labels).some(
          (l) => typeof l === "string" && l.toLowerCase().includes(q),
        ));

    const availableMap = new Map(availableVoices.map((v) => [v.voice_id, v]));
    const pinnedGroup = pinnedVoices
      .map((pv) => {
        const match = availableMap.get(pv.voice_id);
        if (match) {
          return {
            ...match,
            public_owner_id: pv.public_owner_id,
            preview_url: match.preview_url || pv.preview_url,
          };
        }
        const labels: Record<string, string> = {};
        if (pv.gender) labels.gender = pv.gender;
        if (pv.age) labels.age = pv.age.replace(/_/g, " ");
        if (pv.accent) labels.accent = pv.accent;
        return {
          voice_id: pv.voice_id,
          name: pv.name,
          category: pv.category || "voice library",
          description: pv.description,
          preview_url: pv.preview_url,
          public_owner_id: pv.public_owner_id,
          labels: Object.keys(labels).length > 0 ? labels : undefined,
        };
      })
      .filter(matchesQuery);

    const filtered = availableVoices.filter(matchesQuery);
    const groups = filtered.reduce((acc: Record<string, any[]>, voice: any) => {
      const cat = voice.category || "Other";
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(voice);
      return acc;
    }, {});
    const sorted = Object.entries(groups).sort();
    if (pinnedGroup.length > 0) {
      return [["Pinned Voices", pinnedGroup], ...sorted] as Array<[string, any[]]>;
    }
    return sorted;
  }, [availableVoices, pinnedVoices, searchQuery]);

  const handleSelectVoice = (voice: any) => {
    // ElevenLabs Voice Library voices synthesize directly by voice_id without consuming custom voice slots
    onChange(voice.voice_id);
    setIsOpen(false);
  };

  return (
    <div className="relative w-full">
      <div
        className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-sm flex items-center justify-between cursor-pointer hover:border-[#8b7355] transition-colors"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="truncate flex-1">
          {selectedVoice ? (
            <div className="flex items-center gap-2">
              <span className="font-medium">{selectedVoice.name}</span>
              <span className="text-[10px] text-gray-400 dark:text-[#8c7f70] capitalize bg-gray-50 dark:bg-[#211c18] px-1 rounded">
                {selectedVoice.category}
              </span>
            </div>
          ) : (
            <span className="text-gray-400 dark:text-[#8c7f70]">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-gray-400 dark:text-[#8c7f70] transition-transform",
            isOpen && "rotate-180",
          )}
        />
      </div>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] shadow-xl rounded overflow-hidden flex flex-col max-h-80">
            <div className="p-2 border-b border-gray-100 dark:border-[#2e261f] flex items-center gap-2 bg-gray-50 dark:bg-[#211c18]">
              <Search className="w-3.5 h-3.5 text-gray-400 dark:text-[#8c7f70]" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voices..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400 dark:placeholder:text-[#786b59]"
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            <div className="overflow-y-auto flex-1 custom-scrollbar min-h-0">
              {groupedVoices.length === 0 ? (
                <div className="p-4 text-center text-xs text-gray-400 dark:text-[#8c7f70]">
                  No voices found
                </div>
              ) : (
                groupedVoices.map(([category, voices]) => (
                  <div key={category}>
                    <div className="bg-[#f5f0e5] dark:bg-[#141210] px-2 py-1 sticky top-0 z-10 flex items-center justify-between">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] inline-flex items-center gap-1">
                        {category === "Pinned Voices" && (
                          <Pin className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                        )}
                        {category}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-50 dark:divide-[#26201a]">
                      {(voices as any[]).map((voice: any) => {
                        const isPinned = pinnedVoiceIdSet.has(voice.voice_id);
                        const isAdding = addingVoiceId === voice.voice_id;
                        return (
                          <div
                            key={`${category}:${voice.voice_id}`}
                            className={cn(
                              "p-2 hover:bg-[#fcfaf7] dark:hover:bg-[#26211c] cursor-pointer flex items-center justify-between group",
                              value === voice.voice_id && "bg-[#fcfaf7] dark:bg-[#211c18]",
                            )}
                            onClick={() => void handleSelectVoice(voice)}
                          >
                            <div className="flex flex-col min-w-0">
                              <span
                                className={cn(
                                  "text-sm transition-colors",
                                  value === voice.voice_id
                                    ? "text-[#8b7355] dark:text-[#d4b88c] font-bold"
                                    : "text-[#2c241a] dark:text-[#f5efe6]",
                                )}
                              >
                                {voice.name}
                              </span>
                              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                {voice.labels &&
                                  Object.entries(voice.labels).map(([k, v]) => (
                                    <span
                                      key={k}
                                      className="text-[8px] px-1 bg-white dark:bg-[#191613] border border-gray-100 dark:border-[#2e261f] text-gray-500 dark:text-[#a89b8b] rounded-sm font-mono whitespace-nowrap"
                                    >
                                      {v as string}
                                    </span>
                                  ))}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 ml-2 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className={cn(
                                  "w-8 h-8 sm:w-7 sm:h-7 transition-opacity",
                                  isPinned
                                    ? "text-amber-500 hover:text-amber-400 opacity-100"
                                    : "text-gray-400 hover:text-amber-600 dark:hover:text-amber-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100",
                                )}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  togglePinVoice({
                                    voice_id: voice.voice_id,
                                    public_owner_id: voice.public_owner_id,
                                    name: voice.name,
                                    category: voice.category,
                                    description: voice.description,
                                    preview_url: voice.preview_url,
                                    labels: voice.labels,
                                    is_added_by_user: availableIdSet.has(voice.voice_id),
                                  });
                                }}
                                title={
                                  isPinned
                                    ? `Unpin ${voice.name}`
                                    : `Pin ${voice.name}`
                                }
                              >
                                <Pin
                                  className={cn(
                                    "w-3.5 h-3.5",
                                    isPinned && "fill-current",
                                  )}
                                />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="w-8 h-8 sm:w-7 sm:h-7 hover:bg-[#ebe5d9] dark:hover:bg-[#2a231d] hover:text-[#8b7355] dark:hover:text-[#d4b88c] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (
                                    voice.preview_url &&
                                    !availableIdSet.has(voice.voice_id)
                                  ) {
                                    const audio = new Audio(voice.preview_url);
                                    void audio.play().catch(console.warn);
                                    return;
                                  }
                                  await onPreview(voice.voice_id, voice.name);
                                }}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </Button>
                              {isAdding ? (
                                <Loader2 className="w-4 h-4 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                              ) : (
                                value === voice.voice_id && (
                                  <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                                )
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function AdminPanel({
  novels = NOVELS_METADATA,
  user,
  assetVersion,
  onUpdateAssetVersion,
  activeTab: controlledActiveTab,
  onActiveTabChange,
  globalPageImageOverrides = {},
  globalSceneImageOverrides = {},
  globalChapterImageOverrides = {},
  globalBackgroundOverrides = {},
  onSetPageImageOverrides,
  onSetSceneImageOverrides,
  onSetChapterImageOverrides,
  onSetBackgroundOverrides,
  selectedNovelId,
  onSelectNovel,
  bookVersions,
  onSetBookVersion,
  onClearVoiceOverrides,
  voiceIdOverrides,
  onSetVoiceIdOverrides,
  availableVoices = [],
  onRefreshVoices,
  isDarkMode: controlledDarkMode,
}: AdminPanelProps) {
  const isDarkMode =
    controlledDarkMode ??
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"));
  const novelId = selectedNovelId || "animal-farm";
  const setNovelId = (id: string) => onSelectNovel(id);

  const isAdmin = user?.email === "jwalter1@gmail.com";

  const [internalActiveTab, setInternalActiveTab] = useState<Tab>("generate");
  const [maximizedSubModals, setMaximizedSubModals] = useState<Record<string, boolean>>({});
  const toggleSubModalMaximize = useCallback((key: string) => {
    setMaximizedSubModals((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const setActiveTab = onActiveTabChange ?? setInternalActiveTab;
  const [isGenerating, setIsGenerating] = useState(false);
  const [results, setResults] = useState<
    {
      key: string;
      status: "pending" | "success" | "error" | "skipped";
      message?: string;
    }[]
  >([]);
  const [missingFallbackCount, setMissingFallbackCount] = useState<
    number | null
  >(null);
  const [isCheckingFallbacks, setIsCheckingFallbacks] = useState(false);
  const fallbackCountReqRef = useRef(0);

  const [assets, setAssets] = useState<{ key: string; url: string }[]>([]);
  const [sprites, setSprites] = useState<{ key: string; url: string }[]>([]);
  const [isFetching, setIsFetching] = useState(false);
  const [isFetchingSprites, setIsFetchingSprites] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);
  const [isBatchGeneratingCovers, setIsBatchGeneratingCovers] = useState(false);
  const [regeneratingKeys, setRegeneratingKeys] = useState<
    Record<string, boolean>
  >({});
  const [isGeneratingSprites, setIsGeneratingSprites] = useState(false);
  const [spriteResults, setSpriteResults] = useState<
    {
      key: string;
      status: "pending" | "success" | "error" | "skipped";
      message?: string;
    }[]
  >([]);

  // Pagination for stored assets
  const [assetsPage, setAssetsPage] = useState(1);
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [generateChapterFilter, setGenerateChapterFilter] =
    useState<string>("all");
  const assetFilter = bookVersions[novelId] || "abridged";
  const setAssetFilter = (v: "abridged" | "unabridged") =>
    onSetBookVersion(novelId, v);
  const ASSETS_PER_PAGE = 12;

  // Prompt Management
  const [promptScope, setPromptScope] = useState<"global" | "scene">("global");
  const [selectedSceneId, setSelectedSceneId] = useState("");
  const [novelData, setNovelData] = useState<Novel | null>(null);
  const [panelAssignments, setPanelAssignments] = useState<{
    novelId: string;
    assetFilter: "abridged" | "unabridged";
    overrides: MergedAssignmentOverrides;
    sprites: Record<string, string>;
  }>({
    novelId: "",
    assetFilter: "abridged",
    overrides: { pages: {}, scenes: {}, chapters: {}, backgrounds: {} },
    sprites: {},
  });
  const [brokenAvatarKeys, setBrokenAvatarKeys] = useState<Record<string, boolean>>({});
  const [hoveredVoiceCharacter, setHoveredVoiceCharacter] = useState<{
    id: string;
    char: any;
    portraitUrl: string | null;
    rect: { top: number; bottom: number; left: number; right: number; width: number };
  } | null>(null);

  // Voice Management
  const [internalVoiceMappings, setInternalVoiceMappings] = useState<
    Record<string, string>
  >({});
  const [voiceNameMappings, setVoiceNameMappings] = useState<
    Record<string, string>
  >({});

  const voiceMappings = voiceIdOverrides || internalVoiceMappings;
  const setVoiceMappings = onSetVoiceIdOverrides || setInternalVoiceMappings;

  const [isSavingVoices, setIsSavingVoices] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isFetchingVoices, setIsFetchingVoices] = useState(false);
  const [isTestingVoice, setIsTestingVoice] = useState<Record<string, boolean>>(
    {},
  );
  const [voiceSearchQuery, setVoiceSearchQuery] = useState("");

  // Voice Design Modal State
  const [isVoiceDesignOpen, setIsVoiceDesignOpen] = useState(false);
  const [voiceDesignChar, setVoiceDesignChar] = useState<{
    id: string;
    name: string;
    description?: string;
    gender?: "male" | "female";
  } | null>(null);
  const [voiceDesignParams, setVoiceDesignParams] = useState({
    description: "",
    gender: "female" as "male" | "female",
    age: "young" as "young" | "middle_aged" | "old",
    accent: "american",
    accentStrength: 1.0,
  });
  const [isGeneratingVoicePreview, setIsGeneratingVoicePreview] =
    useState(false);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState<string | null>(null);
  const [lastPreviewId, setLastPreviewId] = useState<string | null>(null);
  const [voicePreviewOptions, setVoicePreviewOptions] = useState<
    Array<{ previewId: string; base64Data: string }>
  >([]);
  const [voiceDesignError, setVoiceDesignError] = useState<string | null>(null);
  const [isCreatingVoice, setIsCreatingVoice] = useState(false);
  const [isSearchVoiceOpen, setIsSearchVoiceOpen] = useState(false);
  const [searchVoiceChar, setSearchVoiceChar] =
    useState<SearchVoiceCharacterInfo | null>(null);
  const [isPreviewAllVoicesOpen, setIsPreviewAllVoicesOpen] = useState(false);

  // EPUB Export State
  const [epubOptions, setEpubOptions] = useState<{
    includeCover: boolean;
    includeTitlePage: boolean;
    includeDramatisPersonae: boolean;
    includeSceneImages: boolean;
    includePageImages: boolean;
    includeCharacterPortraits: boolean;
    dialogueFormat: EpubDialogueFormat;
  }>({
    includeCover: true,
    includeTitlePage: true,
    includeDramatisPersonae: true,
    includeSceneImages: true,
    includePageImages: false,
    includeCharacterPortraits: true,
    dialogueFormat: "editorial",
  });
  const [isExportingEpub, setIsExportingEpub] = useState(false);
  const [epubProgress, setEpubProgress] = useState<{
    phase: string;
    detail?: string;
    percent: number;
  } | null>(null);
  const [epubError, setEpubError] = useState<string | null>(null);
  const [lastEpubExport, setLastEpubExport] = useState<{
    url: string;
    result: EpubExportResult;
  } | null>(null);
  const epubAbortControllerRef = useRef<AbortController | null>(null);
  const lastEpubUrlRef = useRef<string | null>(null);

  // Searchable alphabetical book selector state
  const [isBookDropdownOpen, setIsBookDropdownOpen] = useState(false);
  const [bookSearchQuery, setBookSearchQuery] = useState("");
  const [bookHighlightIndex, setBookHighlightIndex] = useState(0);
  const bookDropdownRef = useRef<HTMLDivElement | null>(null);
  const bookSearchInputRef = useRef<HTMLInputElement | null>(null);

  const sortedNovels = useMemo(
    () =>
      [...novels].sort((a, b) =>
        (a.title || "").localeCompare(b.title || "", undefined, {
          sensitivity: "base",
        }),
      ),
    [novels],
  );

  const filteredSortedNovels = useMemo(() => {
    const q = bookSearchQuery.trim().toLowerCase();
    if (!q) return sortedNovels;
    return sortedNovels.filter(
      (n) =>
        (n.title || "").toLowerCase().includes(q) ||
        (n.author || "").toLowerCase().includes(q) ||
        (n.id || "").toLowerCase().includes(q),
    );
  }, [sortedNovels, bookSearchQuery]);

  const selectedBookMeta = useMemo(
    () => novels.find((n) => n.id === novelId) || sortedNovels[0],
    [novels, sortedNovels, novelId],
  );

  useEffect(() => {
    if (!isBookDropdownOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        bookDropdownRef.current &&
        !bookDropdownRef.current.contains(event.target as Node)
      ) {
        setIsBookDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsBookDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    const raf = requestAnimationFrame(() => {
      bookSearchInputRef.current?.focus();
    });
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      cancelAnimationFrame(raf);
    };
  }, [isBookDropdownOpen]);

  useEffect(() => {
    if (!isBookDropdownOpen) {
      setBookSearchQuery("");
      setBookHighlightIndex(0);
      return;
    }
    const idx = filteredSortedNovels.findIndex((n) => n.id === novelId);
    setBookHighlightIndex(idx >= 0 ? idx : 0);
  }, [isBookDropdownOpen, filteredSortedNovels, novelId]);

  // Metadata view
  const [selectedAssetMetadata, setSelectedAssetMetadata] = useState<
    any | null
  >(null);
  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [isPreparingSpriteBatch, setIsPreparingSpriteBatch] = useState(false);
  const [spriteBatchConfirm, setSpriteBatchConfirm] = useState<{
    overwrite: boolean;
    count: number;
    total: number;
    targetNames: string[];
  } | null>(null);
  const [metadataViewKey, setMetadataViewKey] = useState<string | null>(null);
  const [confirmBatchData, setConfirmBatchData] = useState<{
    active: boolean;
    count: number;
    type: "pages" | "scenes" | "chapters" | "sprites";
  } | null>(null);
  const [overwriteBatchExisting, setOverwriteBatchExisting] = useState(false);

  const [isS3PreviewOpen, setIsS3PreviewOpen] = useState(false);
  const [s3PreviewContent, setS3PreviewContent] = useState<string>("");
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);

  const [selectedChapterIdx, setSelectedChapterIdx] = useState(0);
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [selectedPageIdx, setSelectedPageIdx] = useState(-1);
  const [assigningTo, setAssigningTo] = useState<{
    type: "page" | "chapter" | "scene" | "category";
    scene?: Scene;
    pIdx?: number;
    chapterIdx?: number;
    sceneIdx?: number;
    category?: string;
  } | null>(null);

  const [currentPrompt, setCurrentPrompt] = useState("");
  const [isSavingPrompt, setIsSavingPrompt] = useState(false);
  const [isFetchingPrompt, setIsFetchingPrompt] = useState(false);

  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const handleRegenerateCurrentBackground = async () => {
    if (!novelId || !novelData || selectedPageIdx === -1) return;

    const scene =
      novelData.chapters[selectedChapterIdx].scenes[selectedSceneIdx];
    const page = scene.dialogue[selectedPageIdx];
    const metadata = novels.find((n) => n.id === novelId);

    const globalConfig = await loadNovelPromptConfig(novelId);
    const globalStylePrompt =
      globalConfig?.stylePrompt ||
      metadata?.stylePrompt ||
      "High quality, detailed, cinematic lighting.";

    const sceneConfig = await loadScenePromptConfig(novelId, scene.id);
    const stylePrompt = sceneConfig?.promptOverride || globalStylePrompt;

    const chapter = novelData.chapters[selectedChapterIdx];
    const prompt = await distillVisualPromptWithAI({
      novelId,
      novelTitle: metadata?.title || "Novel",
      author: metadata?.author,
      chapterTitle: chapter?.title,
      chapter,
      scene,
      scope: "page",
      pageIndex: selectedPageIdx,
      stylePrompt,
    });

    const pageKey = getDeterministicPageKey(
      novelId,
      selectedChapterIdx,
      selectedSceneIdx,
      selectedPageIdx,
    );
    const s3Path = `novels/${novelId}/pages/${assetFilter}/${pageKey}.png`;

    setIsGenerating(true);
    setRegeneratingKeys((prev) => ({ ...prev, [pageKey]: true }));

    try {
      const base64 = await generateImage(prompt, {});
      await uploadToS3(s3Path, base64);

      const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
      await deleteFromCache("backgrounds", assetUrl);

      try {
        const metaKey = s3Path.replace(".png", ".json");
        await uploadMetadataWithHistory(
          metaKey,
          { prompt, generatedAt: new Date().toISOString(), novelId },
          s3Path,
        );
      } catch (e) {
        console.warn("Failed to save prompt metadata:", e);
      }

      const legacyPageKey = `${scene.id}_${selectedPageIdx}`;
      setPanelAssignments((prev) => {
        if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) return prev;
        const nextPages = { ...prev.overrides.pages, [pageKey]: assetUrl };
        if (legacyPageKey !== pageKey) delete nextPages[legacyPageKey];
        return {
          ...prev,
          overrides: { ...prev.overrides, pages: nextPages },
        };
      });
      onSetPageImageOverrides((prev) => {
        const next = { ...prev, [pageKey]: assetUrl };
        if (legacyPageKey !== pageKey) delete next[legacyPageKey];
        return next;
      });
      try {
        await patchNovelAssignmentsJson((data) => {
          const pagesField = `pages_${assetFilter}`;
          if (!data[pagesField] || typeof data[pagesField] !== "object") data[pagesField] = {};
          data[pagesField][pageKey] = assetUrl;
          if (!data.manual || typeof data.manual !== "object") data.manual = {};
          if (!data.manual[pagesField] || typeof data.manual[pagesField] !== "object") {
            data.manual[pagesField] = {};
          }
          data.manual[pagesField][pageKey] = assetUrl;
          if (legacyPageKey !== pageKey) {
            delete data.pages?.[legacyPageKey];
            delete data[pagesField]?.[legacyPageKey];
            delete data.manual?.pages?.[legacyPageKey];
            delete data.manual?.[pagesField]?.[legacyPageKey];
          }
        });
      } catch (ae) {
        console.warn("Failed to persist regenerated page background to assignments.json:", ae);
      }
      onUpdateAssetVersion(Date.now());
    } catch (e: any) {
      alert(
        "Failed to regenerate background: " + (e?.message || "Unknown error"),
      );
    } finally {
      setIsGenerating(false);
      setRegeneratingKeys((prev) => ({ ...prev, [pageKey]: false }));
    }
  };

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
    setIsGeneratingSprites(false);
  };

  const loadPanelAssignments = useCallback(async () => {
    if (!novelId) return;
    const targetNovelId = novelId;
    const targetFilter = assetFilter;
    try {
      const assignmentsKey = getAssignmentsKey(targetNovelId, targetFilter);
      const res = await fetch(
        `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
      );
      if (!res.ok) {
        setPanelAssignments({
          novelId: targetNovelId,
          assetFilter: targetFilter,
          overrides: { pages: {}, scenes: {}, chapters: {}, backgrounds: {} },
          sprites: {},
        });
        return;
      }
      const assignments = await res.json();
      const merged = mergeAssignmentsForFilter(assignments, targetFilter);
      const spriteMap: Record<string, string> = {};
      if (assignments?.sprites && typeof assignments.sprites === "object") {
        Object.entries(assignments.sprites).forEach(([k, v]) => {
          if (typeof v === "string" && v.trim() && !v.includes("_hist_")) {
            spriteMap[k] = v;
          }
        });
      }
      setPanelAssignments({
        novelId: targetNovelId,
        assetFilter: targetFilter,
        overrides: merged,
        sprites: spriteMap,
      });
    } catch (e) {
      console.warn("Failed to load assignments.json in AdminPanel:", e);
    }
  }, [novelId, assetFilter]);

  const patchNovelAssignmentsJson = useCallback(
    async (mutator: (data: any) => void) => {
      if (!novelId) return;
      const assignmentsKey = getAssignmentsKey(novelId, assetFilter);
      let data: any = {};
      try {
        const res = await fetch(
          `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
        );
        if (res.ok) {
          const parsed = await res.json();
          if (parsed && typeof parsed === "object") {
            data = parsed;
          }
        }
      } catch (e) {
        console.warn("Could not read existing assignments.json:", e);
      }
      mutator(data);
      data.updatedAt = new Date().toISOString();
      await uploadMetadata(assignmentsKey, data);
    },
    [novelId, assetFilter],
  );

  const hasMatchingPanelAssignments =
    panelAssignments.novelId === novelId &&
    panelAssignments.assetFilter === assetFilter;
  const shouldMergeParentOverrides = selectedNovelId === novelId;

  const resolvedPageOverrides = useMemo(
    () => ({
      ...(hasMatchingPanelAssignments ? panelAssignments.overrides.pages : {}),
      ...(shouldMergeParentOverrides ? globalPageImageOverrides : {}),
    }),
    [
      hasMatchingPanelAssignments,
      panelAssignments.overrides.pages,
      shouldMergeParentOverrides,
      globalPageImageOverrides,
    ],
  );

  const resolvedSceneOverrides = useMemo(
    () => ({
      ...(hasMatchingPanelAssignments ? panelAssignments.overrides.scenes : {}),
      ...(shouldMergeParentOverrides ? globalSceneImageOverrides : {}),
    }),
    [
      hasMatchingPanelAssignments,
      panelAssignments.overrides.scenes,
      shouldMergeParentOverrides,
      globalSceneImageOverrides,
    ],
  );

  const resolvedChapterOverrides = useMemo(
    () => ({
      ...(hasMatchingPanelAssignments ? panelAssignments.overrides.chapters : {}),
      ...(shouldMergeParentOverrides ? globalChapterImageOverrides : {}),
    }),
    [
      hasMatchingPanelAssignments,
      panelAssignments.overrides.chapters,
      shouldMergeParentOverrides,
      globalChapterImageOverrides,
    ],
  );

  const resolvedBackgroundOverrides = useMemo(
    () => ({
      ...(hasMatchingPanelAssignments
        ? panelAssignments.overrides.backgrounds
        : {}),
      ...(shouldMergeParentOverrides ? globalBackgroundOverrides : {}),
    }),
    [
      hasMatchingPanelAssignments,
      panelAssignments.overrides.backgrounds,
      shouldMergeParentOverrides,
      globalBackgroundOverrides,
    ],
  );

  const selectedSceneContext = useMemo(() => {
    if (!novelData) return null;
    for (let cIdx = 0; cIdx < novelData.chapters.length; cIdx++) {
      const chapter = novelData.chapters[cIdx];
      const sIdx = chapter.scenes.findIndex((s) => s.id === selectedSceneId);
      if (sIdx !== -1) {
        return {
          scene: { ...chapter.scenes[sIdx], chapterTitle: chapter.title },
          cIdx,
          sIdx,
        };
      }
    }
    const chapter = novelData.chapters?.[selectedChapterIdx];
    const safeSceneIdx = selectedSceneIdx >= 0 ? selectedSceneIdx : 0;
    const sceneFromIdx = chapter?.scenes?.[safeSceneIdx];
    if (sceneFromIdx) {
      return {
        scene: { ...sceneFromIdx, chapterTitle: chapter?.title },
        cIdx: selectedChapterIdx,
        sIdx: safeSceneIdx,
      };
    }
    return null;
  }, [novelData, selectedSceneId, selectedChapterIdx, selectedSceneIdx]);

  const selectedSceneData = selectedSceneContext?.scene || null;

  const previewSceneData = useMemo(() => {
    if (!novelData) return null;
    const chapter = novelData.chapters?.[selectedChapterIdx];
    const safeSceneIdx = selectedSceneIdx >= 0 ? selectedSceneIdx : 0;
    const scene = chapter?.scenes?.[safeSceneIdx];
    if (!scene) return null;
    return { ...scene, chapterTitle: chapter.title };
  }, [novelData, selectedChapterIdx, selectedSceneIdx]);

  const getSceneActiveBackground = useCallback(
    (
      scene: Scene,
      dialogueIdxOverride?: number | null,
      cIdx?: number,
      sIdx?: number,
    ) => {
      if (!scene) return { url: null, source: "UNKNOWN" as const };

      const dialogueIdx =
        dialogueIdxOverride !== undefined
          ? dialogueIdxOverride
          : selectedPageIdx === -1
            ? null
            : selectedPageIdx;

      return resolveSceneBackground(scene, dialogueIdx, {
        novelId,
        assetVersion,
        assetFilter,
        chapterIndex:
          cIdx ?? (selectedSceneIdx !== -1 ? selectedChapterIdx : undefined),
        sceneIndex:
          sIdx ?? (selectedSceneIdx !== -1 ? selectedSceneIdx : undefined),
        assets,
        overrides: {
          globalPageImageOverrides: resolvedPageOverrides,
          globalSceneImageOverrides: resolvedSceneOverrides,
          globalChapterImageOverrides: resolvedChapterOverrides,
          globalBackgroundOverrides: resolvedBackgroundOverrides,
        },
      });
    },
    [
      assets,
      novelId,
      assetVersion,
      selectedPageIdx,
      selectedChapterIdx,
      selectedSceneIdx,
      resolvedPageOverrides,
      resolvedSceneOverrides,
      resolvedChapterOverrides,
      resolvedBackgroundOverrides,
      assetFilter,
    ],
  );

  const getBackgroundSourceLabel = useCallback((source: string) => {
    switch (source) {
      case "USER_ASSIGNED_IMAGE":
        return (
          <span className="text-blue-600 dark:text-blue-400 font-bold">MANUAL ASSIGNMENT</span>
        );
      case "S3_CHAPTER_OVERRIDE":
        return (
          <span className="text-purple-600 dark:text-purple-400 font-bold">
            CHAPTER DEFAULT (S3)
          </span>
        );
      case "S3_ASSET_MATCH":
        return <span className="text-cyan-600 font-bold">ASSIGNED (S3)</span>;
      case "THEMATIC_FALLBACK":
        return (
          <span className="text-amber-600 dark:text-amber-400 font-bold">THEMATIC FALLBACK</span>
        );
      case "LOCAL_FALLBACK":
        return <span className="text-gray-500 dark:text-[#a89b8b] font-bold">LOCAL FALLBACK</span>;
      default:
        return <span className="text-gray-400 dark:text-[#8c7f70] font-bold">{source}</span>;
    }
  }, []);

  const activeBackgroundResult = useMemo(() => {
    if (!previewSceneData) return getSceneActiveBackground(null as any);
    return getSceneActiveBackground(
      previewSceneData,
      selectedPageIdx,
      selectedChapterIdx,
      selectedSceneIdx,
    );
  }, [
    previewSceneData,
    selectedPageIdx,
    selectedChapterIdx,
    selectedSceneIdx,
    getSceneActiveBackground,
  ]);

  const activeBackgroundUrl = activeBackgroundResult.url;

  const promptBackgroundResult = useMemo(() => {
    if (!selectedSceneContext) return getSceneActiveBackground(null as any);
    return getSceneActiveBackground(
      selectedSceneContext.scene,
      null,
      selectedSceneContext.cIdx,
      selectedSceneContext.sIdx,
    );
  }, [selectedSceneContext, getSceneActiveBackground]);

  const promptBackgroundUrl = promptBackgroundResult.url;

  const getAssetLabel = useCallback(
    (key: string) => {
      if (key.includes("/scenes/")) {
        const sceneId = key.split("/").pop()?.split("_")[0];
        if (sceneId && novelData) {
          for (const chapter of novelData.chapters) {
            const scene = chapter.scenes.find((s) => s.id === sceneId);
            if (scene) return scene.title;
          }
        }
      }

      if (key.includes("/fallbacks/")) {
        const filename = key.split("/").pop()?.replace(".png", "") || "";
        return filename
          .replace(/_/g, " ")
          .split(" ")
          .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ");
      }

      if (key.includes("/chapters/")) {
        const parts = key.split("/").pop()?.split("-c");
        if (parts && parts.length > 1) {
          const chNum = parts[1].split(".")[0];
          return `Chapter ${chNum} Default`;
        }
      }

      if (key.includes("/manual/")) {
        return "Manual Upload";
      }

      return key.split("/").pop() || "Asset";
    },
    [novelData],
  );

  const displayedAssets = useMemo(() => {
    if (chapterFilter === "all") return assets;
    // Match "cX" preceded by a boundary (start, dash, underscore) and followed by one (dash, dot, underscore).
    // This allows c1.png, novel-c1.png, etc.
    const regex = new RegExp(`(^|[-_])c${chapterFilter}([-._])`);
    return assets.filter((asset) => regex.test(asset.key.toLowerCase()));
  }, [assets, chapterFilter]);

  const fetchSprites = useCallback(async () => {
    setIsFetchingSprites(true);
    try {
      const prefixes = [
        `novels/${novelId}/sprites/`,
        `${novelId}/sprites/`,
        `novels/${novelId}/`,
        `${novelId}/`,
        `sprites/${novelId}/`,
      ];

      const uniquePrefixes = Array.from(new Set(prefixes));
      const results = await Promise.all(
        uniquePrefixes.map((p) => listS3Objects(p)),
      );
      const items = results.flat();

      // Filter only PNG images and exclude history JSONs and history PNGs
      const filteredItems = items.filter(
        (item) =>
          item.key.toLowerCase().endsWith(".png") &&
          (item.key.toLowerCase().includes("/sprites/") ||
            item.key.toLowerCase().includes("/sprite/") ||
            item.key.toLowerCase().includes("/characters/")) &&
          !item.key.includes("_history") &&
          !item.key.includes("_hist_"),
      );

      // Deduplicate items with the same key
      const uniqueItemsMap: Record<string, typeof filteredItems[0]> = {};
      filteredItems.forEach((item) => {
        uniqueItemsMap[item.key] = item;
      });
      const uniqueSpritesList = Object.values(uniqueItemsMap);

      setSprites(uniqueSpritesList);
    } catch (error) {
      console.error("Failed to fetch sprites:", error);
    } finally {
      setIsFetchingSprites(false);
    }
  }, [novelId]);

  const getAllNovelAssets = useCallback(async () => {
    const prefixes = [
      `novels/${novelId}/`,
      `${novelId}/`,
      `backgrounds/fallbacks/${novelId}/`,
      `backgrounds/manual/${novelId}/`,
      `backgrounds/scenes/${novelId}/`,
      `backgrounds/pages/${novelId}/`,
      `backgrounds/sprites/${novelId}/`,
      `novels/${novelId}/scenes/${assetFilter}/`,
      `novels/${novelId}/scenes/abridged/`,
      `novels/${novelId}/chapters/${assetFilter}/`,
      `novels/${novelId}/chapters/abridged/`,
      `novels/${novelId}/pages/${assetFilter}/`,
      `novels/${novelId}/pages/abridged/`,
      `novels/${novelId}/sprites/`,
      `scenes/${novelId}/`,
      `sprites/${novelId}/`,
    ];
    const uniquePrefixes = Array.from(new Set(prefixes));
    const results = await Promise.all(
      uniquePrefixes.map((p) => listS3Objects(p)),
    );
    let allItems = results.flat();

    // Deduplicate by key
    const uniqueMap = new Map();
    allItems.forEach((item) => uniqueMap.set(item.key, item));
    allItems = Array.from(uniqueMap.values());

    // Sort to show newest first for easier management (optional but good practice)
    allItems.sort((a, b) => b.key.localeCompare(a.key));
    return allItems;
  }, [novelId, assetFilter]);

  const fetchAssets = useCallback(async () => {
    setIsFetching(true);
    setAssetsPage(1); // Reset to page 1 on fetch
    try {
      const allItems = await getAllNovelAssets();

      // Filter out non-image assets, history backups, and exclude sprites (which have their own tab)
      const imageExtensions = [".png", ".jpg", ".jpeg", ".webp"];
      let filteredItems = allItems.filter(
        (item) =>
          imageExtensions.some((ext) => item.key.toLowerCase().endsWith(ext)) &&
          !item.key.toLowerCase().includes("/sprites/") &&
          !item.key.toLowerCase().includes("/characters/") &&
          !item.key.includes("_hist_"),
      );

      // Filter based on abridged vs unabridged
      if (assetFilter === "unabridged") {
        filteredItems = filteredItems.filter(
          (item) =>
            !item.key.includes("/abridged/") ||
            item.key.includes("/unabridged/"),
        );
      } else {
        // Abridged case: include anything that doesn't belong strictly to unabridged
        filteredItems = filteredItems.filter(
          (item) => !item.key.includes("/unabridged/"),
        );
      }

      setAssets(filteredItems);
    } catch (error) {
      console.error("Failed to fetch assets:", error);
    } finally {
      setIsFetching(false);
    }
  }, [novelId, assetFilter, getAllNovelAssets]);

  const themeFallbackKeys = useMemo(() => {
    const theme = NOVEL_THEMES[novelId];
    return theme ? Object.keys(theme) : ["default"];
  }, [novelId]);

  const fetchFallbackGenerationCount = useCallback(async () => {
    const reqId = ++fallbackCountReqRef.current;
    setMissingFallbackCount(null);
    setIsCheckingFallbacks(true);
    try {
      const existingItems = await listS3Objects(
        `backgrounds/fallbacks/${novelId}/`,
      );
      if (reqId !== fallbackCountReqRef.current) return;
      const existingKeys = new Set(existingItems.map((item) => item.key));
      const missing = themeFallbackKeys.filter(
        (key) =>
          !existingKeys.has(`backgrounds/fallbacks/${novelId}/${key}.png`) &&
          !existingKeys.has(`backgrounds/fallbacks/${novelId}/${key}.jpg`),
      ).length;
      setMissingFallbackCount(missing);
    } catch (error) {
      if (reqId !== fallbackCountReqRef.current) return;
      console.warn("Failed to check existing fallback assets:", error);
      setMissingFallbackCount(null);
    } finally {
      if (reqId === fallbackCountReqRef.current) {
        setIsCheckingFallbacks(false);
      }
    }
  }, [novelId, themeFallbackKeys]);

  useEffect(() => {
    if (activeTab === "generate") {
      fetchFallbackGenerationCount();
    }
    if (
      activeTab === "browse" ||
      activeTab === "preview" ||
      activeTab === "export"
    ) {
      fetchAssets();
    }
    if (
      activeTab === "browse" ||
      activeTab === "preview" ||
      activeTab === "prompts" ||
      activeTab === "export" ||
      activeTab === "voices"
    ) {
      loadPanelAssignments();
    }
    if (
      activeTab === "sprites" ||
      activeTab === "export" ||
      activeTab === "voices"
    ) {
      fetchSprites();
    }
    if (activeTab === "prompts") {
      fetchPrompt();
    }
    if (activeTab === "voices") {
      fetchVoices();
    }
  }, [
    activeTab,
    fetchFallbackGenerationCount,
    fetchAssets,
    fetchSprites,
    loadPanelAssignments,
    novelId,
    promptScope,
    selectedSceneId,
    assetVersion,
  ]);

  useEffect(() => {
    setBrokenAvatarKeys({});
    setHoveredVoiceCharacter(null);
  }, [novelId, assetVersion]);

  const resolveCharacterAvatarUrl = useCallback(
    (charId: string, char?: any): string | null => {
      const idLower = charId.toLowerCase();
      const assignedSprite =
        hasMatchingPanelAssignments &&
        (panelAssignments.sprites[charId] ||
          Object.entries(panelAssignments.sprites).find(
            ([k]) => k.toLowerCase() === idLower,
          )?.[1]);
      if (assignedSprite) return assignedSprite;

      const exactMatch = sprites.find((s) => {
        const base =
          s.key
            .split("/")
            .pop()
            ?.toLowerCase()
            .replace(/\.[a-z0-9]+$/, "") || "";
        return (
          base === idLower || base === `${novelId.toLowerCase()}_${idLower}`
        );
      });
      if (exactMatch?.url) return exactMatch.url;

      const pathMatch = sprites.find((s) =>
        s.key.toLowerCase().includes(`/${idLower}.`),
      );
      if (pathMatch?.url) return pathMatch.url;

      const looseMatch = sprites.find((s) =>
        s.key.toLowerCase().includes(idLower),
      );
      if (looseMatch?.url) return looseMatch.url;

      return char?.image || char?.avatarUrl || null;
    },
    [hasMatchingPanelAssignments, panelAssignments.sprites, sprites, novelId],
  );

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setNovelData(null);
      setChapterFilter("all");
      setGenerateChapterFilter("all");
      const data = await getNovelData(novelId, assetFilter);
      if (!active) return;
      setNovelData(data);
      if (data?.chapters?.[0]?.scenes?.[0]) {
        setSelectedSceneId(data.chapters[0].scenes[0].id);
        setSelectedChapterIdx(0);
        setSelectedSceneIdx(0);
        setSelectedPageIdx(0);
      } else {
        setSelectedSceneId("");
        setSelectedChapterIdx(0);
        setSelectedSceneIdx(0);
        setSelectedPageIdx(-1);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, [novelId, assetFilter]);

  const fetchPrompt = useCallback(async () => {
    setIsFetchingPrompt(true);
    try {
      if (promptScope === "global") {
        const config = await loadNovelPromptConfig(novelId);
        if (config) {
          setCurrentPrompt(config.stylePrompt);
        } else {
          const metadata = novels.find((n) => n.id === novelId);
          setCurrentPrompt(metadata?.stylePrompt || "");
        }
      } else {
        if (selectedSceneId) {
          const config = await loadScenePromptConfig(novelId, selectedSceneId);
          setCurrentPrompt(config?.promptOverride || "");
        }
      }
    } catch (error) {
      console.error("Failed to fetch prompt:", error);
    } finally {
      setIsFetchingPrompt(false);
    }
  }, [novelId, promptScope, selectedSceneId, novels]);

  const fetchVoices = useCallback(async () => {
    setIsFetchingVoices(true);
    console.log(`[Admin] Fetching voices for ${novelId}...`);
    try {
      const allConfigs = (await loadAllVoiceAssignments()) || {};
      const config = allConfigs[novelId];

      const savedMappings: Record<string, string> = {};
      const savedNames: Record<string, string> = {};
      if (config) {
        Object.entries(config).forEach(([charId, assignment]) => {
          if (assignment.voiceId) {
            savedMappings[charId] = assignment.voiceId;
          }
          if (assignment.voiceName) {
            savedNames[charId] = assignment.voiceName;
          }
        });
      }

      // Merge: S3 first, then current session mappings (drafts) take precedence
      let mergedMappings = { ...savedMappings, ...voiceMappings };
      const mergedNames: Record<string, string> = { ...savedNames };

      if (novelData) {
        // Fallback to static assignments and characters.json voiceId
        const novelAssignments = NOVEL_VOICE_ASSIGNMENTS[novelId];
        Object.keys(novelData.characters).forEach((charId) => {
          if (!mergedMappings[charId]) {
            const fallbackId =
              novelAssignments?.[charId]?.voiceId ||
              novelData.characters[charId]?.voiceId;
            if (fallbackId) {
              mergedMappings[charId] = fallbackId;
            }
          }
          if (!mergedNames[charId] && novelData.characters[charId]?.voiceName) {
            mergedNames[charId] = novelData.characters[charId].voiceName!;
          }
        });
        if (!mergedMappings["narrator"] && DEFAULT_NARRATOR_VOICE.voiceId) {
          mergedMappings["narrator"] = DEFAULT_NARRATOR_VOICE.voiceId;
          if (!mergedNames["narrator"] && DEFAULT_NARRATOR_VOICE.voiceName) {
            mergedNames["narrator"] = DEFAULT_NARRATOR_VOICE.voiceName;
          }
        }

        // CRITICAL: Only keep characters that actually belong to this novel (plus narrator)
        const allowedCharIds = new Set(Object.keys(novelData.characters));
        allowedCharIds.add("narrator");

        const filteredMappings: Record<string, string> = {};
        Object.entries(mergedMappings).forEach(([charId, voiceId]) => {
          if (allowedCharIds.has(charId) && typeof voiceId === "string") {
            filteredMappings[charId] = voiceId;
          }
        });
        mergedMappings = filteredMappings;
      }

      console.log(`[Admin] Voices fetched and merged for ${novelId}`);
      setVoiceMappings(mergedMappings);
      setVoiceNameMappings((prev) => ({ ...mergedNames, ...prev }));
    } catch (error) {
      console.error("Failed to fetch voices:", error);
    } finally {
      setIsFetchingVoices(false);
    }
  }, [novelId, voiceMappings, setVoiceMappings, novelData]);

  const handleRefreshTab = useCallback(async () => {
    switch (activeTab) {
      case "browse":
        await fetchAssets();
        break;
      case "sprites":
        await fetchSprites();
        break;
      case "prompts":
        await fetchPrompt();
        break;
      case "voices":
        await fetchVoices();
        break;
      case "export":
        await Promise.all([
          fetchAssets(),
          loadPanelAssignments(),
          fetchSprites(),
        ]);
        break;
      case "generate":
        const [data] = await Promise.all([
          getNovelData(novelId, assetFilter),
          fetchFallbackGenerationCount(),
        ]);
        setNovelData(data);
        break;
    }
  }, [
    activeTab,
    assetFilter,
    fetchFallbackGenerationCount,
    fetchAssets,
    fetchSprites,
    fetchPrompt,
    fetchVoices,
    loadPanelAssignments,
    novelId,
  ]);

  const handleSaveVoices = async () => {
    setIsSavingVoices(true);
    setVoiceMessage(null);
    console.log(
      `[Admin] Saving voice mappings for ${novelId}...`,
      voiceMappings,
    );
    try {
      if (!novelData) {
        throw new Error("Novel data not loaded. Cannot validate characters.");
      }
      const allAssignments = (await loadAllVoiceAssignments()) || {};

      const newNovelAssignments: Record<string, any> = {};
      const allowedCharIds = new Set(Object.keys(novelData.characters));
      allowedCharIds.add("narrator");

      Object.entries(voiceMappings).forEach(([charId, voiceId]) => {
        if (allowedCharIds.has(charId)) {
          const matchedVoice = availableVoices.find((v: any) => v.voice_id === voiceId);
          const resolvedName =
            matchedVoice?.name ||
            voiceNameMappings[charId] ||
            novelData.characters[charId]?.voiceName;
          newNovelAssignments[charId] = {
            voiceId: voiceId,
            ...(resolvedName ? { voiceName: resolvedName } : {}),
            voiceProvider: "ElevenLabs",
            tone: "neutral",
          };
        } else {
          console.log(
            `[Admin] Skipping character ID "${charId}" as it doesn't belong to novel "${novelId}"`,
          );
        }
      });

      const updatedAssignments = {
        ...allAssignments,
        [novelId]: newNovelAssignments,
      };

      await saveAllVoiceAssignments(updatedAssignments);

      console.log(`[Admin] Voice mappings saved successfully for ${novelId}`);
      clearVoiceConfigCache(novelId);

      // Refresh internal mappings from S3
      await fetchVoices();

      setVoiceMessage({
        type: "success",
        text: "Voice mappings saved successfully",
      });
      setTimeout(() => setVoiceMessage(null), 3000);
    } catch (error: any) {
      console.error("[Admin] Failed to save voices:", error);
      setVoiceMessage({
        type: "error",
        text: `Failed to save: ${error.message || "Unknown error"}`,
      });
    } finally {
      setIsSavingVoices(false);
    }
  };

  const handleAutoMatchUnassignedVoices = () => {
    if (!novelData) return;
    if (!availableVoices || availableVoices.length === 0) {
      setVoiceMessage({
        type: "error",
        text: "ElevenLabs voice library is still loading. Try again in a moment.",
      });
      setTimeout(() => setVoiceMessage(null), 4000);
      return;
    }

    const result = assignBestElevenLabsVoicesForNovel({
      novelId,
      metadata: novelData.metadata,
      characters: novelData.characters,
      existingAssignments: voiceMappings,
      libraryVoices: availableVoices,
      includeNarrator: true,
    });

    if (result.assignedCount === 0) {
      setVoiceMessage({
        type: "success",
        text: "All characters already have valid ElevenLabs voices assigned.",
      });
      setTimeout(() => setVoiceMessage(null), 3500);
      return;
    }

    setVoiceMappings((prev) => ({
      ...prev,
      ...result.assignments,
    }));
    setVoiceNameMappings((prev) => {
      const next = { ...prev };
      for (const [cId, info] of Object.entries(result.newlyAssigned)) {
        if (info.voiceName) next[cId] = info.voiceName;
      }
      return next;
    });

    setVoiceMessage({
      type: "success",
      text: `Auto-matched ${result.assignedCount} unassigned ${
        result.assignedCount === 1 ? "voice" : "voices"
      } (preserved ${result.preservedCount} existing). Save to persist.`,
    });
    setTimeout(() => setVoiceMessage(null), 5000);
  };

  const handlePreviewS3Assignments = async () => {
    setIsFetchingPreview(true);
    try {
      const allConfigs = (await loadAllVoiceAssignments()) || {};
      setS3PreviewContent(JSON.stringify(allConfigs, null, 2));
      setIsS3PreviewOpen(true);
    } catch (error: any) {
      setVoiceMessage({
        type: "error",
        text: `Failed to load preview: ${error.message}`,
      });
      setTimeout(() => setVoiceMessage(null), 3000);
    } finally {
      setIsFetchingPreview(false);
    }
  };

  const handleTestVoice = async (
    charId: string,
    charName: string,
    gender?: "male" | "female",
  ) => {
    const novelAssignments = NOVEL_VOICE_ASSIGNMENTS[novelId];
    const defaultVoiceId =
      charId === "narrator"
        ? DEFAULT_NARRATOR_VOICE.voiceId
        : novelAssignments?.[charId]?.voiceId;
    const voiceId = voiceMappings[charId] || defaultVoiceId;
    if (!voiceId) {
      alert("No voice ID assigned yet. Please assign one first.");
      return;
    }

    setIsTestingVoice((prev) => ({ ...prev, [charId]: true }));
    try {
      const sampleText = `Hello, I am ${charName}. This is a test of my assigned voice ID.`;

      // We need to bypass the cache to ensure we're testing the NEW voice ID if it changed
      // But generateSpeech uses the cache.
      // Actually, we can use the voiceOverride to bypass the character mapping if we want
      // But here we WANT to test the character mapping.
      // So we clear the cache for this novel first if we're feeling aggressive
      clearVoiceConfigCache(novelId);

      const base64 = await generateSpeech(
        sampleText,
        charId,
        "ElevenLabs",
        true,
        novelId,
        gender,
        voiceId,
        undefined,
        assetFilter,
      );
      if (base64) {
        await playAudio(base64);
      } else {
        alert("Failed to generate test audio. Check console for errors.");
      }
    } catch (error: any) {
      console.error("Voice test failed:", error);
      if (error.message?.includes("ELEVENLABS_AUTH_ERROR")) {
        alert(
          `ElevenLabs Authentication Failed:\n\n${error.message.split(": ")[1]}\n\nPlease update your API key in the Secrets panel.`,
        );
      } else if (error.message?.includes("ELEVENLABS_QUOTA_ERROR")) {
        alert(
          `ElevenLabs Quota Exceeded:\n\n${error.message.split(": ")[1]}\n\nPlease check your ElevenLabs subscription or try again later.`,
        );
      } else {
        alert("Voice test failed. Check console for details.");
      }
    } finally {
      setIsTestingVoice((prev) => ({ ...prev, [charId]: false }));
    }
  };

  const handlePreviewVoice = async (voiceId: string, voiceName: string) => {
    try {
      const text = `Hello, this is ${voiceName}. How do I sound?`;
      const base64 = await generateSpeech(
        text,
        "preview",
        "ElevenLabs",
        false,
        undefined,
        undefined,
        voiceId,
        undefined,
        assetFilter,
      );
      if (base64) {
        await playAudio(base64);
      }
    } catch (error) {
      console.error("Preview voice failed:", error);
    }
  };

  const handleOpenVoiceDesign = (char: any) => {
    setVoiceDesignChar(char);
    setVoiceDesignParams({
      description: char.description || "",
      gender:
        char.gender === "male" || char.gender === "female"
          ? char.gender
          : "female",
      age: "young",
      accent: "american",
      accentStrength: 1.0,
    });
    setVoicePreviewUrl(null);
    setLastPreviewId(null);
    setVoicePreviewOptions([]);
    setVoiceDesignError(null);
    setIsVoiceDesignOpen(true);
  };

  const handleOpenVoiceSearch = (char: any, fallbackId?: string) => {
    setSearchVoiceChar({
      id: char?.id || fallbackId || "",
      name: char?.name || fallbackId || "Character",
      gender: char?.gender,
      description: char?.description,
      personality: char?.personality,
    });
    setIsSearchVoiceOpen(true);
  };

  const [userSubscription, setUserSubscription] = useState<any>(null);

  const fetchSubscription = async () => {
    try {
      const response = await fetch("/api/tts/elevenlabs/subscription");
      if (response.ok) {
        const data = await response.json();
        setUserSubscription(data);
      }
    } catch (error) {
      console.error("Failed to fetch ElevenLabs subscription:", error);
    }
  };

  useEffect(() => {
    if (isVoiceDesignOpen && !userSubscription) {
      fetchSubscription();
    }
  }, [isVoiceDesignOpen]);

  const handleGenerateVoiceDesignPreview = async () => {
    setVoiceDesignError(null);
    const trimmedDesc = voiceDesignParams.description.trim();
    if (!trimmedDesc || trimmedDesc.length < 20) {
      setVoiceDesignError(
        "Please provide a voice description with at least 20 characters for better results.",
      );
      return;
    }

    setIsGeneratingVoicePreview(true);
    setVoicePreviewUrl(null);
    setVoicePreviewOptions([]);
    try {
      const response = await fetch(
        "/api/tts/elevenlabs/generate-voice-preview",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceDescription: trimmedDesc,
            gender: voiceDesignParams.gender,
            age: voiceDesignParams.age,
            accent: voiceDesignParams.accent,
            accentStrength: voiceDesignParams.accentStrength,
          }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message ||
            errorData.error ||
            "Failed to generate voice preview",
        );
      }

      const data = await response.json();
      const options: Array<{ previewId: string; base64Data: string }> =
        Array.isArray(data.previews) && data.previews.length > 0
          ? data.previews.map((p: any) => ({
              previewId: p.previewId,
              base64Data: p.base64Data,
            }))
          : data.previewId && data.base64Data
            ? [{ previewId: data.previewId, base64Data: data.base64Data }]
            : [];

      setVoicePreviewOptions(options);
      setLastPreviewId(options[0]?.previewId || data.previewId);
      setVoicePreviewUrl(options[0]?.base64Data || data.base64Data);

      // Auto-play first preview
      await playAudio(options[0]?.base64Data || data.base64Data);
    } catch (error: any) {
      console.error("Voice design preview failed:", error);
      setVoiceDesignError(error?.message || "Failed to generate voice preview.");
    } finally {
      setIsGeneratingVoicePreview(false);
    }
  };

  const handleSaveVoiceDesign = async () => {
    if (!lastPreviewId || !voiceDesignChar) return;

    setVoiceDesignError(null);
    setIsCreatingVoice(true);
    try {
      const response = await fetch(
        "/api/tts/elevenlabs/create-voice-from-preview",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceName: `${voiceDesignChar.name} (Custom)`,
            voiceDescription: voiceDesignParams.description.trim(),
            previewId: lastPreviewId,
          }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || errorData.error || "Failed to create voice",
        );
      }

      const data = await response.json();
      const newVoiceId = data.voiceId;

      // Update mappings
      setVoiceMappings((prev) => ({
        ...prev,
        [voiceDesignChar.id]: newVoiceId,
      }));

      setVoiceMessage({
        type: "success",
        text: `Created and assigned new voice for ${voiceDesignChar.name}!`,
      });

      setIsVoiceDesignOpen(false);

      // Refresh voices list in App
      if (onRefreshVoices) {
        await onRefreshVoices();
      }
    } catch (error: any) {
      console.error("Voice creation failed:", error);
      setVoiceDesignError(error?.message || "Failed to create voice.");
    } finally {
      setIsCreatingVoice(false);
    }
  };

  const [promptMessage, setPromptMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSavePrompt = async () => {
    setIsSavingPrompt(true);
    setPromptMessage(null);
    try {
      if (promptScope === "global") {
        await saveNovelPromptConfig({
          novelId,
          stylePrompt: currentPrompt,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await saveScenePromptConfig(novelId, {
          sceneId: selectedSceneId,
          promptOverride: currentPrompt,
          updatedAt: new Date().toISOString(),
        });
      }
      setPromptMessage({ type: "success", text: "Prompt saved successfully" });
      setTimeout(() => setPromptMessage(null), 3000);
    } catch (error) {
      setPromptMessage({ type: "error", text: "Failed to save prompt" });
    } finally {
      setIsSavingPrompt(false);
    }
  };

  const handleRegenerateAsset = async (assetKey: string) => {
    setRegeneratingKeys((prev) => ({ ...prev, [assetKey]: true }));
    try {
      const metadata = novels.find((n) => n.id === novelId);

      // Attempt to identify scene ID from key if it's a scene override
      let stylePrompt = "";
      let identifiedSceneId = "";

      if (assetKey.includes("/scenes/")) {
        identifiedSceneId = assetKey.split("/").pop()?.split("_")[0] || "";
      }

      const resolvedContext = resolveAssetContextFromKey(assetKey, novelData);
      const sceneConfig = resolvedContext?.scene
        ? await loadScenePromptConfig(novelId, resolvedContext.scene.id)
        : identifiedSceneId
          ? await loadScenePromptConfig(novelId, identifiedSceneId)
          : null;
      const novelConfig = await loadNovelPromptConfig(novelId);

      stylePrompt =
        sceneConfig?.promptOverride ||
        novelConfig?.stylePrompt ||
        metadata?.stylePrompt ||
        "High quality, detailed, cinematic lighting.";

      const novelTitle = metadata?.title || "Novel";

      let prompt = "";

      if (resolvedContext?.scene) {
        prompt = await distillVisualPromptWithAI({
          novelId,
          novelTitle,
          author: metadata?.author,
          chapterTitle: resolvedContext.chapter?.title,
          chapter: resolvedContext.chapter,
          scene: resolvedContext.scene,
          scope: resolvedContext.scope,
          pageIndex: resolvedContext.pageIndex,
          stylePrompt,
        });
      } else if (assetKey.includes("/fallbacks/")) {
        const parts = assetKey.split("/");
        const filename = parts[parts.length - 1]
          .replace(".png", "")
          .replace(/_/g, " ");
        prompt = `Atmospheric scene setting: ${filename} from "${novelTitle}". ${stylePrompt}`;
      } else {
        // For custom/manual ones, use filename as hint
        const filename =
          assetKey
            .split("/")
            .pop()
            ?.split("_")
            .pop()
            ?.replace(".png", "")
            .replace(/_/g, " ") || "a background scene";
        prompt = `From "${novelTitle}": ${filename}. ${stylePrompt}`;
      }

      console.log(`Regenerating ${assetKey} with prompt:`, prompt);
      const base64 = await generateImage(prompt);
      await uploadToS3(assetKey, base64);
      const s3Url = `/api/s3/get?key=${encodeURIComponent(assetKey)}`;

      // Patch assignments.json to ensure persistence
      try {
        const assignmentsKey = getAssignmentsKey(
          novelId,
          bookVersions[novelId] || "abridged",
        );
        const res = await fetch(
          `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
        );
        if (res.ok) {
          const data = await res.json();
          if (data) {
            let changed = false;
            const filename = assetKey.split("/").pop() || "";
            const charId = filename.replace(".png", "");
            const lowerKey = assetKey.toLowerCase();

            if (lowerKey.includes("/sprites/")) {
              if (!data.sprites) data.sprites = {};
              data.sprites[charId] = s3Url;
              changed = true;
            } else if (lowerKey.includes("/chapters/")) {
              if (!data.chapters) data.chapters = {};
              const chKey = filename.replace(/\.(png|jpg|jpeg|webp)$/i, "");
              data.chapters[chKey] = s3Url;
              changed = true;
            } else if (
              lowerKey.includes("/backgrounds/") ||
              lowerKey.includes("/scenes/")
            ) {
              if (!data.backgrounds) data.backgrounds = {};
              const bgKey = filename.replace(/\.(png|jpg|jpeg|webp)$/i, "");
              data.backgrounds[bgKey] = s3Url;
              changed = true;
            }

            if (changed) {
              data.updatedAt = new Date().toISOString();
              await uploadMetadata(assignmentsKey, data);
              console.log(
                `[AssetManager] Patched assignments.json for ${assetKey}`,
              );
            }
          }
        }
      } catch (ae) {
        console.warn("Failed to patch assignments during regeneration:", ae);
      }

      // Clear IndexedDB cache for this asset
      const isSpriteKey =
        assetKey.toLowerCase().includes("/sprites/") ||
        assetKey.toLowerCase().includes("/sprite/");
      const storeName = isSpriteKey ? "sprites" : "backgrounds";
      const assetUrl = `/api/s3/get?key=${encodeURIComponent(assetKey)}`;
      await deleteFromCache(storeName as any, assetUrl);

      if (isSpriteKey) {
        const charIdMatch = assetKey.split("/").pop()?.replace(".png", "");
        if (charIdMatch) await deleteFromCache("sprites", charIdMatch);
      }

      // Save prompt metadata
      try {
        const metaKey = assetKey.replace(".png", ".json");
        await uploadMetadataWithHistory(
          metaKey,
          {
            prompt,
            generatedAt: new Date().toISOString(),
            novelId,
          },
          assetKey, // backup the PREVIOUS image
        );
      } catch (e) {
        console.warn("Failed to save prompt metadata:", e);
      }

      // Force refresh the image in the UI by appending a cache buster or re-fetching
      onUpdateAssetVersion(Date.now());
      await fetchAssets();
    } catch (error: any) {
      console.error("Regeneration failed:", error);
      alert(
        `Failed to regenerate asset. ${error?.message || "Please try again."}`,
      );
    } finally {
      setRegeneratingKeys((prev) => ({ ...prev, [assetKey]: false }));
    }
  };

  const handleGenerateNovelCover = async (targetNovelId?: string) => {
    const id = targetNovelId || novelId;
    if (!id || isGeneratingCover) return;
    setIsGeneratingCover(true);
    try {
      const res = await fetch("/api/admin/generate-novel-cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.coverUrl) {
        onUpdateAssetVersion(Date.now());
        const meta = novels.find((n) => n.id === id);
        const sep = data.coverUrl.includes("?") ? "&" : "?";
        if (meta) meta.coverImage = `${data.coverUrl}${sep}v=${Date.now()}`;
        alert(`Successfully generated book cover for ${meta?.title || id}!`);
      } else {
        alert("Failed to generate cover: " + (data.message || data.error || `HTTP ${res.status}`));
      }
    } catch (err: any) {
      console.error("Cover generation error:", err);
      alert("Error generating cover: " + err.message);
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const handleBatchGenerateAllMissingCovers = async () => {
    if (isBatchGeneratingCovers) return;
    setIsBatchGeneratingCovers(true);
    try {
      const missing = novels.filter((n) => !n.coverImage?.includes("covers%2F") && !n.coverImage?.includes("/covers/"));
      if (missing.length === 0) {
        alert("All novels already have bespoke cover illustrations!");
        return;
      }
      let successCount = 0;
      let stoppedReason: string | null = null;
      for (let i = 0; i < missing.length; i++) {
        const n = missing[i];
        try {
          const res = await fetch("/api/admin/generate-novel-cover", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ novelId: n.id }),
          });
          const d = await res.json().catch(() => ({}));
          if (res.ok && d.success && d.coverUrl) {
            successCount++;
            const sep = d.coverUrl.includes("?") ? "&" : "?";
            n.coverImage = `${d.coverUrl}${sep}v=${Date.now()}`;
          } else if (res.status === 402 || res.status === 403 || res.status === 429) {
            stoppedReason = d.message || d.error || `HTTP ${res.status}`;
            break;
          }
        } catch (e) {
          console.error(`Failed to generate cover for ${n.id}:`, e);
        }
      }
      onUpdateAssetVersion(Date.now());
      if (stoppedReason) {
        alert(`Stopped after generating ${successCount} cover(s): ${stoppedReason}`);
      } else {
        alert(`Completed! Generated ${successCount} new book covers.`);
      }
    } catch (err: any) {
      alert("Batch generation failed: " + err.message);
    } finally {
      setIsBatchGeneratingCovers(false);
    }
  };

  const handleGenerateFallbacks = async () => {
    let theme = NOVEL_THEMES[novelId];
    if (!theme) {
      theme = { default: "" }; // Minumum set if missing
    }

    const keys = Object.keys(theme);
    const metadata = novels.find((n) => n.id === novelId);

    // Fallbacks use the Novel Global prompt
    const config = await loadNovelPromptConfig(novelId);
    const stylePrompt =
      config?.stylePrompt ||
      metadata?.stylePrompt ||
      "High quality, detailed, cinematic lighting.";

    const novelTitle = metadata?.title || "Novel";

    setIsGenerating(true);

    // Set up AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    const initialResults = keys.map((k) => ({
      key: k,
      status: "pending" as const,
    }));
    setResults(initialResults);

    const confirmedPaths = new Map<string, string>();

    for (let i = 0; i < keys.length; i++) {
      if (signal.aborted) {
        console.log("Fallback generation halted by user.");
        break;
      }
      const key = keys[i];
      const jpgPath = `backgrounds/fallbacks/${novelId}/${key}.jpg`;
      const pngPath = `backgrounds/fallbacks/${novelId}/${key}.png`;

      try {
        const [{ exists: jpgExists }, { exists: pngExists }] = await Promise.all([
          checkS3Exists(jpgPath),
          checkS3Exists(pngPath),
        ]);
        if (jpgExists || pngExists) {
          confirmedPaths.set(key, jpgExists ? jpgPath : pngPath);
          setResults((prev) =>
            prev.map((r) => (r.key === key ? { ...r, status: "skipped" } : r)),
          );
          continue;
        }
      } catch (error) {
        console.warn(`Existence check failed for ${key}`);
      }

      const s3Path = pngPath;
      let retries = 3;
      let delay = 2000;
      let success = false;

      while (retries > 0 && !success && !signal.aborted) {
        try {
          const prompt = `From ${novelTitle}: ${key.replace(/_/g, " ")}. ${stylePrompt}`;
          const base64 = await generateImage(prompt, { signal });
          await uploadToS3(s3Path, base64);

          // Clear cache
          const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache("backgrounds", assetUrl);

          // Save prompt metadata
          try {
            const metaKey = s3Path.replace(/\.(png|jpg)$/i, ".json");
            await uploadMetadata(metaKey, {
              prompt,
              generatedAt: new Date().toISOString(),
              novelId,
            });
          } catch (e) {
            console.warn("Failed to save fallback prompt metadata:", e);
          }

          confirmedPaths.set(key, s3Path);
          setResults((prev) =>
            prev.map((r) => (r.key === key ? { ...r, status: "success" } : r)),
          );
          success = true;
        } catch (error: any) {
          if (error.status === 429 || error.message?.includes("quota")) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            delay *= 2;
            retries--;
          } else {
            setResults((prev) =>
              prev.map((r) =>
                r.key === key
                  ? { ...r, status: "error", message: error.message }
                  : r,
              ),
            );
            break;
          }
        }
      }

      if (!success && retries === 0) {
        setResults((prev) =>
          prev.map((r) =>
            r.key === key
              ? {
                  ...r,
                  status: "error",
                  message: "Maximum retries exceeded (Quota)",
                }
              : r,
          ),
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    setIsGenerating(false);

    // Update thematicBackgrounds in-memory + source file for every key confirmed in S3
    if (confirmedPaths.size > 0) {
      try {
        const version = Date.now();
        const updatedTheme: Record<string, string> = { ...theme };
        confirmedPaths.forEach((s3Path, k) => {
          updatedTheme[k] =
            `/api/s3/get?key=${encodeURIComponent(s3Path)}&v=${version}`;
        });

        if (!NOVEL_THEMES[novelId]) {
          NOVEL_THEMES[novelId] = {};
        }
        Object.assign(NOVEL_THEMES[novelId], updatedTheme);

        const updateRes = await fetch("/api/admin/update-thematic-backgrounds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelId, themeData: updatedTheme }),
        });
        if (!updateRes.ok) {
          console.warn(
            "Failed to persist thematicBackgrounds.ts on server:",
            updateRes.status,
          );
        } else {
          console.log("Updated thematic backgrounds metadata");
        }
      } catch (error) {
        console.error("Failed to update thematic backgrounds metadata:", error);
      }
    }

    // Invalidate caches and reload assets
    onUpdateAssetVersion(Date.now());
    await Promise.all([fetchAssets(), fetchFallbackGenerationCount()]);
  };

  const handleGenerateAllChapters = async () => {
    if (!novelId || !novelData) {
      alert("Please ensure the novel is loaded first.");
      return;
    }

    const metadata = novels.find((n) => n.id === novelId);
    const globalConfig = await loadNovelPromptConfig(novelId);
    const globalStylePrompt =
      globalConfig?.stylePrompt ||
      metadata?.stylePrompt ||
      "High quality, detailed, cinematic lighting.";
    const novelTitle = metadata?.title || "Novel";

    // Fetch full asset list
    const allAssets = await getAllNovelAssets();

    // Chapters to generate
    const chaptersToGenerate: {
      chapter: Chapter;
      key: string;
      label: string;
      cIdx: number;
    }[] = [];

    let newlyIndexedCount = 0;
    const newChapterOverrides = { ...resolvedChapterOverrides };

    novelData.chapters.forEach((chapter, cIdx) => {
      if (
        generateChapterFilter !== "all" &&
        (cIdx + 1).toString() !== generateChapterFilter
      )
        return;

      const deterministicChapterKey = getDeterministicChapterKey(novelId, cIdx);

      // Check if assignment exists
      const hasAssignment =
        !!resolvedChapterOverrides[deterministicChapterKey];

      if (overwriteBatchExisting || !hasAssignment) {
        const s3Path = `novels/${novelId}/chapters/${assetFilter}/${deterministicChapterKey}.png`;
        const exists = allAssets.some((a) => a.key === s3Path);
        if (exists && !overwriteBatchExisting) {
          newChapterOverrides[deterministicChapterKey] =
            `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          newlyIndexedCount++;
        } else {
          chaptersToGenerate.push({
            chapter,
            key: deterministicChapterKey,
            label: `Ch ${cIdx + 1}`,
            cIdx,
          });
        }
      }
    });

    if (newlyIndexedCount > 0) {
      setPanelAssignments((prev) =>
        prev.novelId === novelId && prev.assetFilter === assetFilter
          ? {
              ...prev,
              overrides: {
                ...prev.overrides,
                chapters: {
                  ...prev.overrides.chapters,
                  ...newChapterOverrides,
                },
              },
            }
          : prev,
      );
      onSetChapterImageOverrides((prev) => ({
        ...prev,
        ...newChapterOverrides,
      }));
    }

    if (chaptersToGenerate.length === 0) {
      setResults([
        {
          key: "Status",
          status: "success",
          message:
            newlyIndexedCount > 0
              ? `Indexed ${newlyIndexedCount} existing chapter assets! All others assigned.`
              : "All chapters already have assignments!",
        },
      ]);
      return;
    }

    if (
      !confirmBatchData ||
      !confirmBatchData.active ||
      confirmBatchData.type !== "chapters" ||
      confirmBatchData.count !== chaptersToGenerate.length
    ) {
      setConfirmBatchData({
        active: true,
        count: chaptersToGenerate.length,
        type: "chapters",
      });
      setTimeout(() => setConfirmBatchData(null), 5000);
      return;
    }

    setConfirmBatchData(null);
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    setResults(
      chaptersToGenerate.map((c) => ({ key: c.label, status: "pending" })),
    );

    for (let i = 0; i < chaptersToGenerate.length; i++) {
      if (signal.aborted) break;
      const { chapter, key, label } = chaptersToGenerate[i];

      try {
        const firstRealScene =
          chapter.scenes.find((s) => !s.id.endsWith("-intro")) ||
          chapter.scenes[0];
        const prompt = firstRealScene
          ? await distillVisualPromptWithAI({
              novelId,
              novelTitle,
              author: metadata?.author,
              chapterTitle: chapter.title,
              chapter,
              scene: firstRealScene,
              scope: "chapter",
              stylePrompt: globalStylePrompt,
              signal,
            })
          : `From ${novelTitle}, ${chapter.title}. ${globalStylePrompt}`;

        const s3Path = `novels/${novelId}/chapters/${assetFilter}/${key}.png`;
        const base64 = await generateImage(prompt, { signal });
        await uploadToS3(s3Path, base64);

        const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;

        try {
          const metaKey = s3Path.replace(".png", ".json");
          await uploadMetadataWithHistory(
            metaKey,
            { prompt, generatedAt: new Date().toISOString(), novelId },
            s3Path,
          );
        } catch (e) {}

        onSetChapterImageOverrides((prev) => ({ ...prev, [key]: assetUrl }));
        setResults((prev) =>
          prev.map((r) => (r.key === label ? { ...r, status: "success" } : r)),
        );
      } catch (error: any) {
        setResults((prev) =>
          prev.map((r) =>
            r.key === label
              ? { ...r, status: "error", message: error?.message }
              : r,
          ),
        );
      }
    }

    setIsGenerating(false);
    onUpdateAssetVersion(Date.now());
    if (activeTab === "browse") fetchAssets();
  };

  const handleGenerateAllScenes = async () => {
    if (!novelId || !novelData) {
      alert("Please ensure the novel is loaded first.");
      return;
    }

    const metadata = novels.find((n) => n.id === novelId);
    const globalConfig = await loadNovelPromptConfig(novelId);
    const globalStylePrompt =
      globalConfig?.stylePrompt ||
      metadata?.stylePrompt ||
      "High quality, detailed, cinematic lighting.";
    const novelTitle = metadata?.title || "Novel";

    // Fetch full asset list to ensure we detect already generated images correctly regardless of current filter
    const allAssets = await getAllNovelAssets();

    // Flatten scenes to check
    const scenesToGenerate: {
      scene: Scene;
      key: string;
      label: string;
      cIdx: number;
      sIdx: number;
    }[] = [];

    let newlyIndexedCount = 0;
    const newSceneOverrides = { ...resolvedSceneOverrides };

    novelData.chapters.forEach((chapter, cIdx) => {
      if (
        generateChapterFilter !== "all" &&
        (cIdx + 1).toString() !== generateChapterFilter
      )
        return;
      chapter.scenes.forEach((scene, sIdx) => {
        const sceneKey = scene.id;
        const deterministicSceneKey = getDeterministicSceneKey(
          novelId,
          cIdx,
          sIdx,
        );
        const legacySceneKey = `${novelId}-scene-${sIdx}`;

        // Use a temporary state object to call resolution with full assets
        const resolutionState = {
          novelId,
          assetVersion,
          assetFilter,
          chapterIndex: cIdx,
          sceneIndex: sIdx,
          assets: allAssets,
          overrides: {
            globalPageImageOverrides: resolvedPageOverrides,
            globalSceneImageOverrides: resolvedSceneOverrides,
            globalChapterImageOverrides: resolvedChapterOverrides,
            globalBackgroundOverrides: resolvedBackgroundOverrides,
          },
        };
        const currentRes = resolveSceneBackground(scene, null, resolutionState);

        // Skip if scene already has a specific image assignment (not falling back to category)
        const isSceneMatch =
          currentRes.key === deterministicSceneKey ||
          currentRes.key === legacySceneKey ||
          currentRes.key === sceneKey;
        const hasSceneSpecificImage =
          currentRes.source === "S3_ASSET_MATCH" && isSceneMatch;

        // If it was discovered via S3 match but isn't in resolvedSceneOverrides, mark it for indexing
        if (
          hasSceneSpecificImage &&
          !resolvedSceneOverrides[deterministicSceneKey] &&
          !resolvedSceneOverrides[legacySceneKey]
        ) {
          if (currentRes.url) {
            newSceneOverrides[deterministicSceneKey] = currentRes.url;
            newlyIndexedCount++;
          }
        }

        if (overwriteBatchExisting || !hasSceneSpecificImage) {
          scenesToGenerate.push({
            scene,
            key: sceneKey,
            label: `Ch ${cIdx + 1} Sc ${sIdx}`,
            cIdx,
            sIdx,
          });
        }
      });
    });

    // If we found orphan assets, sync them to assignments.json first
    if (newlyIndexedCount > 0) {
      console.log(
        `Indexing ${newlyIndexedCount} existing S3 assets into assignments.json...`,
      );
      onSetSceneImageOverrides((prev) => ({ ...prev, ...newSceneOverrides }));
    }

    if (scenesToGenerate.length === 0) {
      setResults([
        {
          key: "Status",
          status: "success",
          message:
            newlyIndexedCount > 0
              ? `Indexed ${newlyIndexedCount} existing assets! All other scenes already have assignments.`
              : "All scenes already have a custom image assigned!",
        },
      ]);
      return;
    }

    if (
      !confirmBatchData ||
      !confirmBatchData.active ||
      confirmBatchData.type !== "scenes" ||
      confirmBatchData.count !== scenesToGenerate.length
    ) {
      setConfirmBatchData({
        active: true,
        count: scenesToGenerate.length,
        type: "scenes",
      });
      setTimeout(() => setConfirmBatchData(null), 5000);
      return;
    }

    setConfirmBatchData(null);
    setIsGenerating(true);

    // Set up AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    setResults(
      scenesToGenerate.map((s) => ({
        key: s.label,
        status: "pending" as const,
      })),
    );

    let successCount = 0;

    for (const item of scenesToGenerate) {
      if (signal.aborted) {
        console.log("Generation halted by user.");
        break;
      }

      let retries = 3;
      let delay = 2000;
      let success = false;

      const sceneConfig = await loadScenePromptConfig(novelId, item.scene.id);
      const stylePrompt = sceneConfig?.promptOverride || globalStylePrompt;
      const chapter = novelData.chapters[item.cIdx];

      const prompt = await distillVisualPromptWithAI({
        novelId,
        novelTitle,
        author: metadata?.author,
        chapterTitle: chapter?.title,
        chapter,
        scene: item.scene,
        scope: "scene",
        stylePrompt,
        signal,
      });

      // Deterministic key for the scene
      const sceneKey = getDeterministicSceneKey(novelId, item.cIdx, item.sIdx);
      const s3Path = `novels/${novelId}/scenes/${assetFilter}/${sceneKey}.png`;

      while (retries > 0 && !success && !signal.aborted) {
        try {
          const base64 = await generateImage(prompt, { signal });
          await uploadToS3(s3Path, base64);

          // Clear cache
          const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache("backgrounds", assetUrl);

          try {
            const metaKey = s3Path.replace(".png", ".json");
            await uploadMetadataWithHistory(
              metaKey,
              {
                prompt,
                generatedAt: new Date().toISOString(),
                novelId,
                sceneId: item.scene.id,
                type: "scene",
              },
              s3Path,
            );
          } catch (e) {
            console.warn("Failed to save scene metadata:", e);
          }

          onSetSceneImageOverrides((prev) => ({
            ...prev,
            [sceneKey]: assetUrl,
          }));

          setResults((prev) =>
            prev.map((r) =>
              r.key === item.label ? { ...r, status: "success" } : r,
            ),
          );
          success = true;
          successCount++;
        } catch (error: any) {
          console.error(`Error generating image for ${item.label}:`, error);
          if (
            error.status === 429 ||
            error.message?.includes("quota") ||
            error.message?.includes("resource-exhausted")
          ) {
            setResults((prev) =>
              prev.map((r) =>
                r.key === item.label
                  ? {
                      ...r,
                      status: "pending",
                      message: `Quota hit, retrying in ${delay / 1000}s... (${retries} left)`,
                    }
                  : r,
              ),
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
            delay *= 2;
            retries--;
          } else {
            setResults((prev) =>
              prev.map((r) =>
                r.key === item.label
                  ? { ...r, status: "error", message: error.message }
                  : r,
              ),
            );
            break;
          }
        }
      }

      if (!success && retries === 0) {
        setResults((prev) =>
          prev.map((r) =>
            r.key === item.label
              ? { ...r, status: "error", message: "Maximum retries exceeded" }
              : r,
          ),
        );
      }

      // Small break between requests
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    setIsGenerating(false);
    onUpdateAssetVersion(Date.now());
    if (activeTab === "browse") fetchAssets();
  };

  const handleGenerateAllPages = async () => {
    if (!novelId || !novelData) {
      alert("Please ensure the novel is loaded first.");
      return;
    }

    const metadata = novels.find((n) => n.id === novelId);
    const globalConfig = await loadNovelPromptConfig(novelId);
    const globalStylePrompt =
      globalConfig?.stylePrompt ||
      metadata?.stylePrompt ||
      "High quality, detailed, cinematic lighting.";
    const novelTitle = metadata?.title || "Novel";

    // Fetch full asset list to ensure we detect already generated images correctly regardless of current filter
    const allAssets = await getAllNovelAssets();

    // Flatten pages to check
    const pagesToGenerate: {
      scene: Scene;
      pIdx: number;
      key: string;
      label: string;
      cIdx: number;
      sIdx: number;
    }[] = [];

    // Create a shadow update for assignments if we discover existing assets
    let newlyIndexedCount = 0;
    const newPageOverrides = { ...resolvedPageOverrides };

    novelData.chapters.forEach((chapter, cIdx) => {
      if (
        generateChapterFilter !== "all" &&
        (cIdx + 1).toString() !== generateChapterFilter
      )
        return;
      chapter.scenes.forEach((scene, sIdx) => {
        scene.dialogue.forEach((dialogue, pIdx) => {
          const pageKey = `${scene.id}_${pIdx}`;
          const deterministicPageKey = getDeterministicPageKey(
            novelId,
            cIdx,
            sIdx,
            pIdx,
          );

          // Use a temporary state object to call resolution with full assets
          const resolutionState = {
            novelId,
            assetVersion,
            assetFilter,
            chapterIndex: cIdx,
            sceneIndex: sIdx,
            assets: allAssets,
            overrides: {
              globalPageImageOverrides: resolvedPageOverrides,
              globalSceneImageOverrides: resolvedSceneOverrides,
              globalChapterImageOverrides: resolvedChapterOverrides,
              globalBackgroundOverrides: resolvedBackgroundOverrides,
            },
          };
          const currentRes = resolveSceneBackground(
            scene,
            pIdx,
            resolutionState,
          );

          // Skip if page already has a specific image assignment (not falling back to scene/category)
          const isPageMatch =
            currentRes.key === deterministicPageKey ||
            currentRes.key === pageKey;
          const hasPageSpecificImage =
            currentRes.source === "S3_ASSET_MATCH" && isPageMatch;

          // If it was discovered via S3 match but isn't in resolvedPageOverrides, mark it for indexing
          if (
            hasPageSpecificImage &&
            !resolvedPageOverrides[deterministicPageKey] &&
            !resolvedPageOverrides[pageKey]
          ) {
            if (currentRes.url) {
              newPageOverrides[deterministicPageKey] = currentRes.url;
              newlyIndexedCount++;
            }
          }

          if (overwriteBatchExisting || !hasPageSpecificImage) {
            pagesToGenerate.push({
              scene,
              pIdx,
              key: pageKey,
              label: `Ch ${cIdx + 1} Sc ${sIdx} Pg ${pIdx}`,
              cIdx,
              sIdx,
            });
          }
        });
      });
    });

    // If we found orphan assets, sync them to assignments.json first
    if (newlyIndexedCount > 0) {
      console.log(
        `Indexing ${newlyIndexedCount} existing S3 assets into assignments.json...`,
      );
      onSetPageImageOverrides((prev) => ({ ...prev, ...newPageOverrides }));
      // Wait a bit for the effect to propagate or better yet, we just know it happened.
      // The saveAssignments button can be used after, or we can trigger it.
    }

    if (pagesToGenerate.length === 0) {
      setResults([
        {
          key: "Status",
          status: "success",
          message:
            newlyIndexedCount > 0
              ? `Indexed ${newlyIndexedCount} existing assets! All other pages already have assignments.`
              : "All pages already have a custom image assigned!",
        },
      ]);
      return;
    }

    if (
      !confirmBatchData ||
      !confirmBatchData.active ||
      confirmBatchData.type !== "pages" ||
      confirmBatchData.count !== pagesToGenerate.length
    ) {
      setConfirmBatchData({
        active: true,
        count: pagesToGenerate.length,
        type: "pages",
      });
      setTimeout(() => setConfirmBatchData(null), 5000);
      return;
    }

    setConfirmBatchData(null);
    setIsGenerating(true);

    // Set up AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    setResults(
      pagesToGenerate.map((p) => ({
        key: p.label,
        status: "pending" as const,
      })),
    );

    let successCount = 0;

    for (const page of pagesToGenerate) {
      if (signal.aborted) {
        console.log("Generation halted by user.");
        break;
      }

      let retries = 3;
      let delay = 2000;
      let success = false;

      const sceneConfig = await loadScenePromptConfig(novelId, page.scene.id);
      const stylePrompt = sceneConfig?.promptOverride || globalStylePrompt;
      const chapter = novelData.chapters[page.cIdx];

      const prompt = await distillVisualPromptWithAI({
        novelId,
        novelTitle,
        author: metadata?.author,
        chapterTitle: chapter?.title,
        chapter,
        scene: page.scene,
        scope: "page",
        pageIndex: page.pIdx,
        stylePrompt,
        signal,
      });

      // Deterministic key for the page
      const pageKey = getDeterministicPageKey(
        novelId,
        page.cIdx,
        page.sIdx,
        page.pIdx,
      );
      const s3Path = `novels/${novelId}/pages/${assetFilter}/${pageKey}.png`;

      while (retries > 0 && !success && !signal.aborted) {
        try {
          const base64 = await generateImage(prompt, { signal });
          await uploadToS3(s3Path, base64);

          // Clear cache
          const store = s3Path.includes("/sprites/")
            ? "sprites"
            : "backgrounds";
          const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache(store, assetUrl);

          try {
            const metaKey = s3Path.replace(".png", ".json");
            await uploadMetadataWithHistory(
              metaKey,
              {
                prompt,
                generatedAt: new Date().toISOString(),
                novelId,
              },
              s3Path, // backup the PREVIOUS image if it exists
            );
          } catch (e) {
            console.warn("Failed to save prompt metadata:", e);
          }

          onSetPageImageOverrides((prev) => ({
            ...prev,
            [pageKey]: assetUrl,
          }));

          setResults((prev) =>
            prev.map((r) =>
              r.key === page.label ? { ...r, status: "success" } : r,
            ),
          );
          success = true;
          successCount++;
        } catch (error: any) {
          if (error.status === 429 || error.message?.includes("quota")) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            delay *= 2;
            retries--;
          } else {
            setResults((prev) =>
              prev.map((r) =>
                r.key === page.label
                  ? { ...r, status: "error", message: error.message }
                  : r,
              ),
            );
            break;
          }
        }
      }
    }

    setIsGenerating(false);
    onUpdateAssetVersion(Date.now());
    await fetchAssets();
    alert(
      `Finished generating pages. Successfully generated ${successCount} out of ${pagesToGenerate.length}.`,
    );
  };

  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState({
    total: 0,
    current: 0,
    label: "",
  });

  const handleMigrateFilenames = async () => {
    if (!novelId || !novelData) return;
    setIsMigrating(true);
    setMigrationStatus({
      total: 0,
      current: 0,
      label: "Scanning cloud assets...",
    });

    try {
      // 1. List all assets in pages and scenes folders
      const pagesPrefix = `novels/${novelId}/pages/`;
      const scenesPrefix = `novels/${novelId}/scenes/`;

      const [allPageItems, allSceneItems] = await Promise.all([
        listS3Objects(pagesPrefix),
        listS3Objects(scenesPrefix),
      ]);

      const candidates: { sourceKey: string; destKey: string }[] = [];

      // Process Page candidates
      allPageItems.forEach((item) => {
        const filename = item.key.split("/").pop() || "";
        if (item.key.includes(`/${assetFilter}/`)) return;
        const isNewFormat =
          /^(.*)-c(\d+)-s(\d+)-(\d+)\.(png|jpg|jpeg|webp)$/i.test(filename);
        if (isNewFormat) return;

        if (
          filename.includes("_") &&
          /\.(png|jpg|jpeg|webp)$/i.test(filename)
        ) {
          const parts = filename.split("_");
          if (parts.length >= 2) {
            const sceneId = parts[0];
            const pageIndex = parts[1].replace(/\.(png|jpg|jpeg|webp)$/i, "");
            const match = sceneId.match(/ch(\d+)-s(\d+)/i);
            if (match) {
              const chNum = match[1];
              const scNum = match[2];
              const newFilename = `${novelId}-c${chNum}-s${scNum}-${pageIndex}.png`;
              candidates.push({
                sourceKey: item.key,
                destKey: `novels/${novelId}/pages/${assetFilter}/${newFilename}`,
              });
            }
          }
        }
      });

      // Process Scene candidates
      allSceneItems.forEach((item) => {
        const filename = item.key.split("/").pop() || "";
        if (item.key.includes(`/${assetFilter}/`)) return;

        // Scene format: chX-sY_timestamp.png or novelId-cX-sY.png
        const isNewFormat = /^(.*)-c(\d+)-s(\d+)\.(png|jpg|jpeg|webp)$/i.test(
          filename,
        );
        if (isNewFormat) return;

        if (/\.(png|jpg|jpeg|webp)$/i.test(filename)) {
          const match = filename.match(/ch(\d+)-s(\d+)/i);
          if (match) {
            const chNum = match[1];
            const scNum = match[2];
            const newFilename = `${novelId}-c${chNum}-s${scNum}.png`;
            candidates.push({
              sourceKey: item.key,
              destKey: `novels/${novelId}/scenes/${assetFilter}/${newFilename}`,
            });
          }
        }
      });

      if (candidates.length === 0) {
        alert(
          "No assets found matching the old naming convention for migration.",
        );
        setIsMigrating(false);
        return;
      }

      setMigrationStatus({
        total: candidates.length,
        current: 0,
        label: "Starting migration...",
      });

      let successfullyMigratedCount = 0;
      let totalProcessed = 0;

      for (const item of candidates) {
        totalProcessed++;
        const filename = item.sourceKey.split("/").pop() || "";
        const destFilename = item.destKey.split("/").pop() || "";

        setMigrationStatus((prev) => ({
          ...prev,
          label: `Copying: ${filename} -> ${destFilename}`,
        }));

        try {
          // Copy the main image
          const res = await fetch("/api/s3/copy", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sourceKey: item.sourceKey,
              destinationKey: item.destKey,
            }),
          });

          if (res.ok) {
            successfullyMigratedCount++;

            // Also try to copy metadata if it exists
            const sourceMetaKey = item.sourceKey.replace(
              /\.(png|jpg|jpeg|webp)$/i,
              ".json",
            );
            const destMetaKey = item.destKey.replace(".png", ".json");

            await fetch("/api/s3/copy", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                sourceKey: sourceMetaKey,
                destinationKey: destMetaKey,
              }),
            }).catch(() => {});
          }
        } catch (copyErr) {
          console.error(`Failed to copy ${item.sourceKey}:`, copyErr);
        }

        setMigrationStatus((prev) => ({ ...prev, current: totalProcessed }));
      }

      alert(
        `Migration complete! Successfully copied ${successfullyMigratedCount} assets to the new deterministic naming format.`,
      );
      await fetchAssets();
    } catch (err) {
      console.error("Migration failed:", err);
      alert("An error occurred during filename migration.");
    } finally {
      setIsMigrating(false);
      setMigrationStatus({ total: 0, current: 0, label: "" });
    }
  };


  const handleAssignBackground = async (assetUrl: string) => {
    if (!assigningTo || !novelId) return;
    const cleanUrl = cleanS3AssetUrl(assetUrl);

    try {
      if (
        assigningTo.type === "page" &&
        assigningTo.scene &&
        assigningTo.pIdx !== undefined
      ) {
        const legacyPageKey = `${assigningTo.scene.id}_${assigningTo.pIdx}`;
        const deterministicPageKey =
          assigningTo.chapterIdx !== undefined &&
          assigningTo.sceneIdx !== undefined
            ? getDeterministicPageKey(
                novelId,
                assigningTo.chapterIdx,
                assigningTo.sceneIdx,
                assigningTo.pIdx,
              )
            : null;
        const primaryKey = deterministicPageKey || legacyPageKey;

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          const nextPages = { ...prev.overrides.pages, [primaryKey]: cleanUrl };
          if (deterministicPageKey && legacyPageKey !== deterministicPageKey) {
            delete nextPages[legacyPageKey];
          }
          return {
            ...prev,
            overrides: { ...prev.overrides, pages: nextPages },
          };
        });

        onSetPageImageOverrides((prev) => {
          const next = { ...prev, [primaryKey]: cleanUrl };
          if (deterministicPageKey && legacyPageKey !== deterministicPageKey) {
            delete next[legacyPageKey];
          }
          return next;
        });

        await patchNovelAssignmentsJson((data) => {
          const pagesField = `pages_${assetFilter}`;
          if (!data[pagesField] || typeof data[pagesField] !== "object") {
            data[pagesField] = {};
          }
          data[pagesField][primaryKey] = cleanUrl;
          if (!data.manual || typeof data.manual !== "object") data.manual = {};
          if (
            !data.manual[pagesField] ||
            typeof data.manual[pagesField] !== "object"
          ) {
            data.manual[pagesField] = {};
          }
          data.manual[pagesField][primaryKey] = cleanUrl;
          if (deterministicPageKey && legacyPageKey !== deterministicPageKey) {
            delete data.pages?.[legacyPageKey];
            delete data[pagesField]?.[legacyPageKey];
            delete data.manual?.pages?.[legacyPageKey];
            delete data.manual?.[pagesField]?.[legacyPageKey];
          }
        });
      } else if (assigningTo.type === "scene" && assigningTo.scene) {
        const legacySceneKey = assigningTo.scene.id;
        const deterministicSceneKey =
          assigningTo.chapterIdx !== undefined &&
          assigningTo.sceneIdx !== undefined
            ? getDeterministicSceneKey(
                novelId,
                assigningTo.chapterIdx,
                assigningTo.sceneIdx,
              )
            : null;
        const primaryKey = deterministicSceneKey || legacySceneKey;

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          const nextScenes = { ...prev.overrides.scenes, [primaryKey]: cleanUrl };
          if (deterministicSceneKey && legacySceneKey !== deterministicSceneKey) {
            delete nextScenes[legacySceneKey];
          }
          return {
            ...prev,
            overrides: { ...prev.overrides, scenes: nextScenes },
          };
        });

        onSetSceneImageOverrides((prev) => {
          const next = { ...prev, [primaryKey]: cleanUrl };
          if (deterministicSceneKey && legacySceneKey !== deterministicSceneKey) {
            delete next[legacySceneKey];
          }
          return next;
        });

        await patchNovelAssignmentsJson((data) => {
          const scenesField = `scenes_${assetFilter}`;
          if (!data[scenesField] || typeof data[scenesField] !== "object") {
            data[scenesField] = {};
          }
          data[scenesField][primaryKey] = cleanUrl;
          if (!data.manual || typeof data.manual !== "object") data.manual = {};
          if (
            !data.manual[scenesField] ||
            typeof data.manual[scenesField] !== "object"
          ) {
            data.manual[scenesField] = {};
          }
          data.manual[scenesField][primaryKey] = cleanUrl;
          if (deterministicSceneKey && legacySceneKey !== deterministicSceneKey) {
            delete data.scenes?.[legacySceneKey];
            delete data[scenesField]?.[legacySceneKey];
            delete data.manual?.scenes?.[legacySceneKey];
            delete data.manual?.[scenesField]?.[legacySceneKey];
          }
        });
      } else if (
        assigningTo.type === "chapter" &&
        assigningTo.chapterIdx !== undefined
      ) {
        const chapterKey = getDeterministicChapterKey(
          novelId,
          assigningTo.chapterIdx,
        );
        const altChapterKey = `${novelId}-ch${assigningTo.chapterIdx + 1}`;

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          const nextChapters = { ...prev.overrides.chapters, [chapterKey]: cleanUrl };
          delete nextChapters[altChapterKey];
          return {
            ...prev,
            overrides: { ...prev.overrides, chapters: nextChapters },
          };
        });

        onSetChapterImageOverrides((prev) => {
          const next = { ...prev, [chapterKey]: cleanUrl };
          delete next[altChapterKey];
          return next;
        });

        await patchNovelAssignmentsJson((data) => {
          const chaptersField = `chapters_${assetFilter}`;
          if (!data[chaptersField] || typeof data[chaptersField] !== "object") {
            data[chaptersField] = {};
          }
          data[chaptersField][chapterKey] = cleanUrl;
          if (!data.manual || typeof data.manual !== "object") data.manual = {};
          if (
            !data.manual[chaptersField] ||
            typeof data.manual[chaptersField] !== "object"
          ) {
            data.manual[chaptersField] = {};
          }
          data.manual[chaptersField][chapterKey] = cleanUrl;
          delete data.chapters?.[altChapterKey];
          delete data[chaptersField]?.[altChapterKey];
          delete data.manual?.chapters?.[altChapterKey];
          delete data.manual?.[chaptersField]?.[altChapterKey];
        });
      } else if (assigningTo.type === "category" && assigningTo.category) {
        const categoryKey =
          assigningTo.category
            .split("/")
            .pop()
            ?.replace(/\.(png|jpg|jpeg|webp)$/i, "") || assigningTo.category;

        setPanelAssignments((prev) =>
          prev.novelId === novelId && prev.assetFilter === assetFilter
            ? {
                ...prev,
                overrides: {
                  ...prev.overrides,
                  backgrounds: {
                    ...prev.overrides.backgrounds,
                    [categoryKey]: cleanUrl,
                  },
                },
              }
            : prev,
        );

        onSetBackgroundOverrides((prev) => ({
          ...prev,
          [categoryKey]: cleanUrl,
        }));

        await patchNovelAssignmentsJson((data) => {
          if (!data.backgrounds || typeof data.backgrounds !== "object") {
            data.backgrounds = {};
          }
          data.backgrounds[categoryKey] = cleanUrl;
          if (!data.manual || typeof data.manual !== "object") data.manual = {};
          if (
            !data.manual.backgrounds ||
            typeof data.manual.backgrounds !== "object"
          ) {
            data.manual.backgrounds = {};
          }
          data.manual.backgrounds[categoryKey] = cleanUrl;
        });
      }

      await deleteFromCache("backgrounds", cleanUrl);
      onUpdateAssetVersion(Date.now());
      setAssigningTo(null);
    } catch (error: any) {
      console.error("Failed to assign background:", error);
      alert(
        `Failed to save background assignment: ${error?.message || "Unknown error"}`,
      );
    }
  };

  const handleClearAssignment = async (
    scene: Scene,
    pIdx: number,
    chapterIdx?: number,
    sceneIdx?: number,
  ) => {
    if (!novelId) return;
    const legacyPageKey = `${scene.id}_${pIdx}`;
    const deterministicPageKey =
      chapterIdx !== undefined && sceneIdx !== undefined
        ? getDeterministicPageKey(novelId, chapterIdx, sceneIdx, pIdx)
        : null;

    const urlsToInvalidate = [
      deterministicPageKey ? resolvedPageOverrides[deterministicPageKey] : undefined,
      resolvedPageOverrides[legacyPageKey],
    ].filter((u): u is string => Boolean(u));

    setPanelAssignments((prev) => {
      if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
        return prev;
      }
      const nextPages = { ...prev.overrides.pages };
      delete nextPages[legacyPageKey];
      if (deterministicPageKey) delete nextPages[deterministicPageKey];
      return {
        ...prev,
        overrides: { ...prev.overrides, pages: nextPages },
      };
    });

    onSetPageImageOverrides((prev) => {
      const next = { ...prev };
      delete next[legacyPageKey];
      if (deterministicPageKey) delete next[deterministicPageKey];
      return next;
    });

    try {
      await patchNovelAssignmentsJson((data) => {
        const removeFromMap = (map: any) => {
          if (!map || typeof map !== "object") return;
          delete map[legacyPageKey];
          if (deterministicPageKey) delete map[deterministicPageKey];
        };
        const pagesField = `pages_${assetFilter}`;
        removeFromMap(data.pages);
        removeFromMap(data[pagesField]);
        removeFromMap(data.manual?.pages);
        removeFromMap(data.manual?.[pagesField]);
      });

      await Promise.all(
        urlsToInvalidate.map((u) => deleteFromCache("backgrounds", cleanS3AssetUrl(u))),
      );
      onUpdateAssetVersion(Date.now());
    } catch (error: any) {
      console.error("Failed to clear page assignment:", error);
      alert(
        `Failed to clear background assignment: ${error?.message || "Unknown error"}`,
      );
    }
  };

  const handleDeleteAsset = async (key: string) => {
    if (!confirm(`Are you sure you want to delete this asset?`)) return;
    try {
      console.log(`Deleting asset and associated metadata: ${key}`);
      await deleteS3Object(key);

      // Also attempt to delete metadata if it's a PNG
      if (key.endsWith(".png")) {
        const metaKey = key.replace(".png", ".json");
        try {
          await deleteS3Object(metaKey);
        } catch (e) {
          // Metadata might not exist, ignore
        }
      }

      setAssets((prev) => prev.filter((a) => a.key !== key));
      setSprites((prev) => prev.filter((a) => a.key !== key));

      // Cleanup orphaned assignments/overrides that might point to this deleted asset
      const assetUrl = `/api/s3/get?key=${encodeURIComponent(key)}`;

      // Clear IndexedDB cache for this asset
      const isSprite =
        key.toLowerCase().includes("/sprites/") ||
        key.toLowerCase().includes("/sprite/");
      const store = isSprite ? "sprites" : "backgrounds";

      await deleteFromCache(store as any, assetUrl);

      // If it's a sprite, also try to delete by its character ID key if we can derive it
      if (isSprite) {
        const charIdMatch = key.split("/").pop()?.replace(".png", "");
        if (charIdMatch) {
          await deleteFromCache("sprites", charIdMatch);
        }
      }

      const stripDeletedUrl = (map: Record<string, string>) => {
        const next = { ...map };
        let changed = false;
        Object.keys(next).forEach((k) => {
          if (cleanS3AssetUrl(next[k]) === assetUrl || next[k] === assetUrl) {
            delete next[k];
            changed = true;
          }
        });
        return changed ? next : map;
      };

      setPanelAssignments((prev) =>
        prev.novelId === novelId && prev.assetFilter === assetFilter
          ? {
              ...prev,
              overrides: {
                pages: stripDeletedUrl(prev.overrides.pages),
                scenes: stripDeletedUrl(prev.overrides.scenes),
                chapters: stripDeletedUrl(prev.overrides.chapters),
                backgrounds: stripDeletedUrl(prev.overrides.backgrounds),
              },
            }
          : prev,
      );

      onSetPageImageOverrides(stripDeletedUrl);
      onSetSceneImageOverrides(stripDeletedUrl);
      onSetChapterImageOverrides(stripDeletedUrl);
      onSetBackgroundOverrides(stripDeletedUrl);

      try {
        await patchNovelAssignmentsJson((data) => {
          const purge = (obj: any) => {
            if (!obj || typeof obj !== "object") return;
            Object.keys(obj).forEach((k) => {
              if (
                typeof obj[k] === "string" &&
                (cleanS3AssetUrl(obj[k]) === assetUrl || obj[k] === assetUrl)
              ) {
                delete obj[k];
              }
            });
          };
          purge(data.pages);
          purge(data.pages_abridged);
          purge(data.pages_unabridged);
          purge(data.scenes);
          purge(data.scenes_abridged);
          purge(data.scenes_unabridged);
          purge(data.chapters);
          purge(data.chapters_abridged);
          purge(data.chapters_unabridged);
          purge(data.backgrounds);
          if (data.manual) {
            purge(data.manual.pages);
            purge(data.manual.pages_abridged);
            purge(data.manual.pages_unabridged);
            purge(data.manual.scenes);
            purge(data.manual.scenes_abridged);
            purge(data.manual.scenes_unabridged);
            purge(data.manual.chapters);
            purge(data.manual.chapters_abridged);
            purge(data.manual.chapters_unabridged);
            purge(data.manual.backgrounds);
          }
        });
      } catch (ae) {
        console.warn("Failed to purge deleted asset from assignments.json:", ae);
      }

      // Refresh version to clear caches
      onUpdateAssetVersion(Date.now());
    } catch (error: any) {
      console.error("Failed to delete asset:", error);
      alert(`Failed to delete asset: ${error.message || "Unknown error"}`);
    }
  };

  const handleViewMetadata = async (assetKey: string) => {
    const metaKey = assetKey.replace(".png", ".json");
    setIsFetchingMetadata(true);
    setMetadataViewKey(assetKey);
    try {
      const data = await getS3Metadata(metaKey);
      setSelectedAssetMetadata(data);
    } catch (error) {
      console.warn("No metadata found for this asset");
      setSelectedAssetMetadata(null);
    } finally {
      setIsFetchingMetadata(false);
    }
  };


  const handlePrepareBatchGenerateSprites = async (
    overwrite: boolean = false,
  ) => {
    if (!novelData) {
      alert("Novel data is not loaded yet. Please wait or refresh.");
      return;
    }

    const characters = Object.entries(novelData.characters);
    if (overwrite) {
      setSpriteBatchConfirm({
        overwrite: true,
        count: characters.length,
        total: characters.length,
        targetNames: characters.map(([id, char]: [string, any]) => char?.name || id),
      });
      return;
    }

    if (confirmBatchData?.active && confirmBatchData.type === "sprites") {
      setConfirmBatchData(null);
      handleBatchGenerateSprites(false);
      return;
    }

    setIsPreparingSpriteBatch(true);
    try {
      let existingSet: Set<string>;
      try {
        const existingObjects = await listS3Objects(`novels/${novelId}/sprites/`);
        existingSet = new Set(existingObjects.map((item) => item.key));
      } catch (error) {
        console.warn("Failed to verify existing portraits, using cached list:", error);
        existingSet = new Set(sprites.map((s) => s.key));
      }

      const missingCharacters = characters.filter(
        ([charId]) => !existingSet.has(`novels/${novelId}/sprites/${charId}.png`),
      );

      if (missingCharacters.length === 0) {
        setSpriteResults([
          {
            key: "Status",
            status: "success",
            message: "All character portraits already exist!",
          },
        ]);
        return;
      }

      setConfirmBatchData({
        active: true,
        count: missingCharacters.length,
        type: "sprites",
      });
      setTimeout(
        () =>
          setConfirmBatchData((prev) =>
            prev?.type === "sprites" ? null : prev,
          ),
        5000,
      );
    } finally {
      setIsPreparingSpriteBatch(false);
    }
  };

  const handleBatchGenerateSprites = async (overwrite: boolean = false) => {
    console.log("handleBatchGenerateSprites called", {
      overwrite,
      hasNovelData: !!novelData,
      novelId,
    });
    if (!novelData) {
      console.warn("Cannot start generation: novelData is null");
      alert("Novel data is not loaded yet. Please wait or refresh.");
      return;
    }

    const metadata = novels.find((n) => n.id === novelId);
    if (!metadata) {
      console.error("Critical: Metadata not found for novelId", novelId);
      return;
    }

    const config = await loadNovelPromptConfig(novelId);
    const bookStyle =
      config?.stylePrompt ||
      metadata?.stylePrompt ||
      "Detailed line art style, period-accurate clothing, neutral background.";

    const characters = Object.entries(novelData.characters);
    console.log(
      `Starting batch generation for ${characters.length} characters`,
    );

    setIsGeneratingSprites(true);

    // Set up AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    const initialResults = characters.map(([id, char]) => ({
      key: id,
      status: "pending" as const,
    }));
    setSpriteResults(initialResults);

    try {
      for (let i = 0; i < characters.length; i++) {
        if (signal.aborted) {
          console.log("Sprite generation halted by user.");
          break;
        }

        const [charId, char]: [string, any] = characters[i];
        const s3Path = `novels/${novelId}/sprites/${charId}.png`;

        if (!overwrite) {
          try {
            const { exists } = await checkS3Exists(s3Path);
            if (exists) {
              setSpriteResults((prev) =>
                prev.map((r) =>
                  r.key === charId ? { ...r, status: "skipped" } : r,
                ),
              );
              continue;
            }
          } catch (error) {
            console.warn(`Existence check failed for ${charId}`, error);
          }
        }

        console.log(`Generating sprite for ${charId}...`);
        const subjectDescription = char.visualDescription
          ? char.visualDescription
          : `${char.name} from the novel "${novelData.metadata.title}", ${char.description || ""}`;
        const prompt = `A high-quality character portrait illustration of ${subjectDescription}. ${bookStyle} Clean neutral background, no text, no watermarks.`;

        let retries = 3;
        let delay = 2000;
        let success = false;

        while (retries > 0 && !success && !signal.aborted) {
          try {
            const base64 = await generateImage(prompt, {
              aspectRatio: "3:4",
              signal,
            });
            await uploadToS3(s3Path, base64);
            const s3Url = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;

            // Patch assignments.json in batch
            try {
              const assignmentsKey = getAssignmentsKey(
                novelId,
                bookVersions[novelId] || "abridged",
              );
              const res = await fetch(
                `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
              );
              if (res.ok) {
                const data = await res.json();
                if (data) {
                  if (!data.sprites) data.sprites = {};
                  data.sprites[charId] = s3Url;
                  data.updatedAt = new Date().toISOString();
                  await uploadMetadata(assignmentsKey, data);
                }
              }
            } catch (ae) {
              console.warn(
                `Failed to patch assignments for batch sprite ${charId}:`,
                ae,
              );
            }

            // Clear cache
            const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
            await deleteFromCache("sprites", assetUrl);
            await deleteFromCache("sprites", charId);

            try {
              const localImageUrl = `data:image/png;base64,${base64}`;
              const spriteBlob = await fetch(localImageUrl).then((r) =>
                r.blob(),
              );
              await saveToCache("sprites", assetUrl, spriteBlob);
              await saveToCache("sprites", charId, spriteBlob);
            } catch (e) {
              console.error("Failed to caching base64 blob:", e);
            }

            try {
              const metaKey = s3Path.replace(".png", ".json");
              await uploadMetadata(metaKey, {
                prompt,
                generatedAt: new Date().toISOString(),
                novelId,
                charId,
              });
            } catch (e) {
              console.warn("Failed to save sprite prompt metadata:", e);
            }

            setSpriteResults((prev) =>
              prev.map((r) =>
                r.key === charId ? { ...r, status: "success" } : r,
              ),
            );
            success = true;
          } catch (error: any) {
            console.error(`Error generating sprite for ${charId}:`, error);
            if (error.status === 429 || error.message?.includes("quota")) {
              console.log(`Quota hit, retrying in ${delay}ms...`);
              await new Promise((resolve) => setTimeout(resolve, delay));
              delay *= 2;
              retries--;
            } else {
              setSpriteResults((prev) =>
                prev.map((r) =>
                  r.key === charId
                    ? { ...r, status: "error", message: error.message }
                    : r,
                ),
              );
              break;
            }
          }
        }

        if (!success && retries === 0) {
          setSpriteResults((prev) =>
            prev.map((r) =>
              r.key === charId
                ? {
                    ...r,
                    status: "error",
                    message: "Maximum retries exceeded (Quota)",
                  }
                : r,
            ),
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    } catch (err) {
      console.error("Critical error in batch generation loop:", err);
    } finally {
      setIsGeneratingSprites(false);
      // Invalidate all related caches
      onUpdateAssetVersion(Date.now());
      clearVoiceConfigCache(novelId);

      fetchSprites();
      console.log("Batch generation complete, caches cleared");
    }
  };

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: "background" | "sprite" = "background",
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64 = (event.target?.result as string).split(",")[1];
        let s3Path = "";
        if (type === "background") {
          s3Path = `novels/${novelId}/manual/${Date.now()}_${file.name}`;
        } else {
          // For sprites, try to identify character name from filename if possible, or use a manual prefix
          const charName = file.name
            .split(".")[0]
            .replace(/[^a-zA-Z0-9]/g, "_")
            .toLowerCase();
          s3Path = `novels/${novelId}/sprites/${charName}.png`;
        }
        await uploadToS3(s3Path, base64);

        // Clear cache
        const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
        const store = type === "sprite" ? "sprites" : "backgrounds";
        await deleteFromCache(store, assetUrl);
        if (type === "sprite") {
          const charName = s3Path.split("/").pop()?.replace(".png", "");
          if (charName) await deleteFromCache("sprites", charName);
        }

        if (type === "background") await fetchAssets();
        else await fetchSprites();
        onUpdateAssetVersion(Date.now());
      };
      reader.readAsDataURL(file);
    } catch (error) {
      alert("Failed to upload file");
    } finally {
      setIsUploading(false);
    }
  };

  useEffect(() => {
    if (epubAbortControllerRef.current) {
      epubAbortControllerRef.current.abort();
      epubAbortControllerRef.current = null;
    }
    setIsExportingEpub(false);
    setEpubProgress(null);
    setEpubError(null);
    if (lastEpubUrlRef.current) {
      URL.revokeObjectURL(lastEpubUrlRef.current);
      lastEpubUrlRef.current = null;
    }
    setLastEpubExport(null);
  }, [novelId, assetFilter]);

  useEffect(() => {
    return () => {
      if (epubAbortControllerRef.current) {
        epubAbortControllerRef.current.abort();
      }
      if (lastEpubUrlRef.current) {
        URL.revokeObjectURL(lastEpubUrlRef.current);
        lastEpubUrlRef.current = null;
      }
    };
  }, []);

  const epubSummaryStats = useMemo(() => {
    if (!novelData) {
      return {
        chaptersCount: 0,
        scenesCount: 0,
        passagesCount: 0,
        charactersCount: 0,
        wordCount: 0,
      };
    }
    const chapters = novelData.chapters || [];
    let scenesCount = 0;
    let passagesCount = 0;
    let wordCount = 0;

    for (const ch of chapters) {
      const scenes = ch.scenes || [];
      scenes.forEach((sc, sIdx) => {
        if (isRedundantIntroScene(sc, sIdx, ch)) return;
        scenesCount += 1;
        const lines = sc.dialogue || [];
        passagesCount += lines.length;
        for (const line of lines) {
          if (line.text) {
            const trimmed = line.text.trim();
            if (trimmed) {
              wordCount += trimmed.split(/\s+/).length;
            }
          }
        }
      });
    }

    return {
      chaptersCount: chapters.length,
      scenesCount,
      passagesCount,
      charactersCount: Object.keys(novelData.characters || {}).length,
      wordCount,
    };
  }, [novelData]);

  const triggerEpubDownload = useCallback((url: string, filename: string) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }, []);

  const handleCancelEpubExport = useCallback(() => {
    if (epubAbortControllerRef.current) {
      epubAbortControllerRef.current.abort();
      epubAbortControllerRef.current = null;
    }
    setIsExportingEpub(false);
    setEpubProgress(null);
  }, []);

  const handleExportEpub = useCallback(async () => {
    if (!novelData || isExportingEpub) return;

    if (epubAbortControllerRef.current) {
      epubAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    epubAbortControllerRef.current = controller;

    if (lastEpubUrlRef.current) {
      URL.revokeObjectURL(lastEpubUrlRef.current);
      lastEpubUrlRef.current = null;
    }
    setLastEpubExport(null);
    setEpubError(null);
    setIsExportingEpub(true);
    setEpubProgress({
      phase: "Starting export",
      detail: novelData.metadata.title,
      percent: 1,
    });

    try {
      const currentNovelMeta =
        novels.find((n) => n.id === novelId) || novelData.metadata;
      const coverUrl = resolveCoverImage(currentNovelMeta, novelId);

      const result = await exportNovelAsEpub({
        novel: novelData,
        edition: assetFilter,
        coverImageUrl: coverUrl,
        includeCover: epubOptions.includeCover,
        includeTitlePage: epubOptions.includeTitlePage,
        includeDramatisPersonae: epubOptions.includeDramatisPersonae,
        includeSceneImages: epubOptions.includeSceneImages,
        includePageImages:
          epubOptions.includeSceneImages && epubOptions.includePageImages,
        includeCharacterPortraits:
          epubOptions.includeDramatisPersonae &&
          epubOptions.includeCharacterPortraits,
        dialogueFormat: epubOptions.dialogueFormat,
        resolveSceneImageUrl: (sc, cIdx, sIdx) =>
          getSceneActiveBackground(sc, null, cIdx, sIdx).url,
        resolvePageImageUrl: (sc, cIdx, sIdx, dIdx) =>
          getSceneActiveBackground(sc, dIdx, cIdx, sIdx).url,
        resolveCharacterPortraitUrl: (char) => {
          const idLower = char.id.toLowerCase();
          const exactMatch = sprites.find((s) => {
            const base =
              s.key
                .split("/")
                .pop()
                ?.toLowerCase()
                .replace(/\.[a-z0-9]+$/, "") || "";
            return (
              base === idLower || base === `${novelId.toLowerCase()}_${idLower}`
            );
          });
          if (exactMatch?.url) return exactMatch.url;
          const pathMatch = sprites.find((s) =>
            s.key.toLowerCase().includes(`/${idLower}.`),
          );
          if (pathMatch?.url) return pathMatch.url;
          return char.image || char.avatarUrl || null;
        },
        onProgress: (progress) => {
          setEpubProgress(progress);
        },
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const objectUrl = URL.createObjectURL(result.blob);
      lastEpubUrlRef.current = objectUrl;
      setLastEpubExport({ url: objectUrl, result });
      triggerEpubDownload(objectUrl, result.filename);
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
      console.error("Failed to export EPUB:", err);
      setEpubError(
        err?.message || "Unexpected error while building EPUB archive.",
      );
    } finally {
      if (epubAbortControllerRef.current === controller) {
        epubAbortControllerRef.current = null;
      }
      setIsExportingEpub(false);
    }
  }, [
    novelData,
    isExportingEpub,
    novels,
    novelId,
    assetFilter,
    epubOptions,
    getSceneActiveBackground,
    sprites,
    triggerEpubDownload,
  ]);

  if (!isAdmin) {
    return (
      <Card className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] border-[#d4c5b0] dark:border-[#352c23] shadow-2xl max-w-4xl mx-auto my-2 sm:my-10 min-h-[320px] sm:min-h-[400px] flex flex-col items-center justify-center p-6 sm:p-12 text-center">
        <div className="w-16 h-16 bg-red-50 dark:bg-red-950/40 text-red-500 dark:text-red-400 rounded-full flex items-center justify-center mb-6">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-serif font-bold mb-4">
          Unauthorized Access
        </h2>
        <p className="text-gray-600 dark:text-[#cfc3b3] mb-8 max-w-md">
          You do not have permission to access the Asset Generation Admin panel.
          Please log in as an administrator to manage novel assets, characters,
          and settings.
        </p>
        <Button
          variant="outline"
          className="rounded-full px-8 h-10 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white"
          onClick={() => window.location.reload()}
        >
          Return to Library
        </Button>
      </Card>
    );
  }

  return (
    <Card className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] border-[#d4c5b0] dark:border-[#352c23] shadow-2xl max-w-4xl mx-auto my-1 sm:my-6 md:my-10 min-h-[calc(100dvh-5.5rem)] sm:min-h-[600px] flex flex-col overflow-hidden">
      {/* Tab Navigation */}
      <div className="flex border-b border-[#d4c5b0] dark:border-[#352c23] bg-[#f5f0e5] dark:bg-[#141210] overflow-x-auto custom-scrollbar">
        {[
          { id: "generate", label: "Assets", icon: Sparkles },
          { id: "browse", label: "Backgrounds", icon: ImageIcon },
          { id: "preview", label: "Preview", icon: Eye },
          { id: "sprites", label: "Sprites", icon: Users },
          { id: "voices", label: "Voices", icon: Mic },
          { id: "thematic", label: "Thematic", icon: Layers },
          { id: "export", label: "Export EPUB", icon: Download },
          { id: "prompts", label: "Prompts", icon: Terminal },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id as Tab)}
            className={cn(
              "flex-1 min-w-[82px] sm:min-w-[100px] px-2.5 py-3 sm:p-4 font-serif text-[10px] font-bold tracking-widest uppercase transition-colors flex flex-col items-center justify-center gap-1 whitespace-nowrap shrink-0",
              activeTab === item.id
                ? "bg-white dark:bg-[#191613] border-b-2 border-[#8b7355] dark:border-[#a88b67] text-[#2c241a] dark:text-[#f5efe6]"
                : "text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#ebe5d9] dark:hover:bg-[#2a231d]",
            )}
          >
            <item.icon className="w-4 h-4" />
            {item.label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-6 md:p-8 flex-1 flex flex-col min-w-0">
        {/* novel selector shared */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6 sm:mb-8 pb-4 sm:pb-6 border-b border-gray-100 dark:border-[#2e261f]">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold font-serif text-[#2c241a] dark:text-[#f5efe6] flex items-center gap-2">
              {activeTab === "generate" ? (
                <Sparkles className="w-6 h-6 text-amber-500" />
              ) : activeTab === "browse" ? (
                <ImageIcon className="w-6 h-6 text-blue-500" />
              ) : activeTab === "preview" ? (
                <Eye className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              ) : activeTab === "sprites" ? (
                <Users className="w-6 h-6 text-green-600 dark:text-emerald-400" />
              ) : activeTab === "voices" ? (
                <Mic className="w-6 h-6 text-red-500 dark:text-red-400" />
              ) : activeTab === "thematic" ? (
                <Layers className="w-6 h-6 text-[#8b7355] dark:text-[#d4b88c]" />
              ) : activeTab === "export" ? (
                <Download className="w-6 h-6 text-[#8b7355] dark:text-[#d4b88c]" />
              ) : (
                <Terminal className="w-6 h-6 text-purple-500" />
              )}
              {activeTab === "generate"
                ? "Asset Generation"
                : activeTab === "browse"
                  ? "Background Assets"
                  : activeTab === "preview"
                    ? "Story Preview"
                    : activeTab === "sprites"
                      ? "Character Sprites"
                      : activeTab === "voices"
                        ? "Voice assignments"
                        : activeTab === "thematic"
                          ? "Thematic Backgrounds"
                          : activeTab === "export"
                            ? "Export EPUB Book"
                            : "AI Prompt Settings"}
            </h2>
            <p className="text-sm text-gray-500 dark:text-[#a89b8b] mt-1">
              {activeTab === "thematic"
                ? "Browse all thematic fallback backgrounds ordered by latest first"
                : activeTab === "export"
                  ? "Package chapters, artwork, and character dossiers into an EPUB e-book"
                  : `Configuring assets for novel`}
            </p>
          </div>

          <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5 sm:gap-3">
            <div className="flex bg-[#e8dec9] dark:bg-[#141210] p-0.5 rounded-sm shrink-0">
              <button
                onClick={() => setAssetFilter("abridged")}
                className={cn(
                  "px-3 py-2 sm:py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors whitespace-nowrap shrink-0",
                  assetFilter === "abridged"
                    ? "bg-white dark:bg-[#2a231d] text-[#2c241a] dark:text-[#f5efe6] shadow-sm"
                    : "text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-white/50 dark:hover:bg-white/10",
                )}
              >
                Abridged
              </button>
              <button
                onClick={() => setAssetFilter("unabridged")}
                className={cn(
                  "px-3 py-2 sm:py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors whitespace-nowrap shrink-0",
                  assetFilter === "unabridged"
                    ? "bg-white dark:bg-[#2a231d] text-[#2c241a] dark:text-[#f5efe6] shadow-sm"
                    : "text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-white/50 dark:hover:bg-white/10",
                )}
              >
                Unabridged
              </button>
            </div>
            <div ref={bookDropdownRef} className="relative flex-1 min-w-[180px] sm:flex-initial">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isBookDropdownOpen}
                aria-label="Select book"
                onClick={() => setIsBookDropdownOpen((prev) => !prev)}
                className="w-full sm:w-auto h-10 sm:h-9 sm:min-w-[220px] sm:max-w-[300px] px-3 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] text-sm font-bold outline-none hover:border-[#8b7355] focus-visible:ring-2 focus-visible:ring-[#8b7355] cursor-pointer flex items-center justify-between gap-2 transition-colors"
              >
                <span className="truncate">
                  {selectedBookMeta?.title || novelId}
                </span>
                <ChevronDown
                  className={cn(
                    "w-4 h-4 text-[#8b7355] dark:text-[#d4b88c] shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                    isBookDropdownOpen && "rotate-180",
                  )}
                />
              </button>

              {isBookDropdownOpen && (
                <div
                  className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-full sm:w-80 min-w-[240px] max-w-[calc(100vw-2rem)] bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded-lg shadow-xl z-50 overflow-hidden"
                >
                  <div className="p-2 border-b border-[#ece5d8] dark:border-[#2e261f] bg-[#fdfbf7] dark:bg-[#211c18]">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c] absolute left-2.5 pointer-events-none" />
                      <input
                        ref={bookSearchInputRef}
                        type="text"
                        value={bookSearchQuery}
                        onChange={(e) => {
                          setBookSearchQuery(e.target.value);
                          setBookHighlightIndex(0);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setBookHighlightIndex((prev) =>
                              filteredSortedNovels.length === 0
                                ? 0
                                : (prev + 1) % filteredSortedNovels.length,
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setBookHighlightIndex((prev) =>
                              filteredSortedNovels.length === 0
                                ? 0
                                : (prev - 1 + filteredSortedNovels.length) %
                                  filteredSortedNovels.length,
                            );
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const target =
                              filteredSortedNovels[bookHighlightIndex] ||
                              filteredSortedNovels[0];
                            if (target) {
                              setNovelId(target.id);
                              setIsBookDropdownOpen(false);
                            }
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setIsBookDropdownOpen(false);
                          }
                        }}
                        placeholder="Search books by title or author..."
                        aria-label="Search books"
                        className="w-full h-8 pl-8 pr-7 text-xs bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] placeholder:text-gray-400 dark:placeholder:text-[#786b59] border border-[#d4c5b0] dark:border-[#352c23] rounded outline-none focus:border-[#8b7355] focus:ring-1 focus:ring-[#8b7355]"
                      />
                      {bookSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setBookSearchQuery("");
                            bookSearchInputRef.current?.focus();
                          }}
                          className="absolute right-2 text-gray-400 dark:text-[#8c7f70] hover:text-[#2c241a] dark:hover:text-white cursor-pointer"
                          aria-label="Clear book search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    role="listbox"
                    aria-label="Books"
                    className="max-h-72 overflow-y-auto sidebar-scrollbar-light dark:sidebar-scrollbar-dark divide-y divide-[#f5efe4] dark:divide-[#2e261f]"
                  >
                    {filteredSortedNovels.length === 0 ? (
                      <div className="px-4 py-6 text-center space-y-2">
                        <p className="text-xs text-gray-500 dark:text-[#a89b8b]">
                          No books match &ldquo;{bookSearchQuery}&rdquo;.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setBookSearchQuery("");
                            bookSearchInputRef.current?.focus();
                          }}
                          className="text-xs font-medium text-[#8b7355] dark:text-[#d4b88c] hover:text-[#2c241a] dark:hover:text-white underline cursor-pointer"
                        >
                          Clear search
                        </button>
                      </div>
                    ) : (
                      filteredSortedNovels.map((n, idx) => {
                        const isSelected = n.id === novelId;
                        const isHighlighted = idx === bookHighlightIndex;
                        return (
                          <button
                            key={n.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseEnter={() => setBookHighlightIndex(idx)}
                            onClick={() => {
                              setNovelId(n.id);
                              setIsBookDropdownOpen(false);
                            }}
                            className={cn(
                              "w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer",
                              isSelected
                                ? "bg-[#f5efe4] dark:bg-[#2a231d] text-[#2c241a] dark:text-[#f5efe6]"
                                : isHighlighted
                                  ? "bg-[#faf6ee] dark:bg-[#26211c] text-[#2c241a] dark:text-[#f5efe6]"
                                  : "bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] hover:bg-[#faf6ee] dark:hover:bg-[#26211c]",
                            )}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium truncate">
                                {n.title}
                              </div>
                              {n.author && (
                                <div className="text-[11px] text-[#7a6b59] dark:text-[#a89b8b] truncate">
                                  {n.author}
                                </div>
                              )}
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c] shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  <div className="px-3 py-1.5 border-t border-[#ece5d8] dark:border-[#2e261f] bg-[#fdfbf7] dark:bg-[#211c18] flex items-center justify-between text-[11px] text-[#7a6b59] dark:text-[#a89b8b] tabular-nums">
                    <span>
                      {bookSearchQuery.trim()
                        ? `${filteredSortedNovels.length} of ${sortedNovels.length} books`
                        : `${sortedNovels.length} books (A–Z)`}
                    </span>
                    <span className="text-[10px] text-[#9b8b76] dark:text-[#8c7f70]">
                      Esc to close
                    </span>
                  </div>
                </div>
              )}
            </div>
            {(activeTab === "browse" ||
              activeTab === "sprites" ||
              activeTab === "prompts" ||
              activeTab === "voices" ||
              activeTab === "export") && (
              <Button
                onClick={handleRefreshTab}
                variant="outline"
                size="icon"
                className="h-10 w-10 sm:h-9 sm:w-9 border-[#d4c5b0] dark:border-[#352c23] shrink-0"
                title="Refresh from remote"
              >
                <RefreshCw
                  className={cn(
                    "w-4 h-4",
                    (isFetching ||
                      isFetchingSprites ||
                      isFetchingPrompt ||
                      isFetchingVoices) &&
                      "animate-spin",
                  )}
                />
              </Button>
            )}
          </div>
        </div>


        {activeTab === "generate" ? (
          <div className="space-y-6">
            {/* Novel Book Cover Card */}
            {(() => {
              const currentNovel = novels.find((n) => n.id === novelId);
              const isCustomCover = currentNovel?.coverImage?.includes("covers%2F") || currentNovel?.coverImage?.includes("/covers/");
              return (
                <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#f5e8d3] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col md:flex-row items-center gap-4 sm:gap-6 shadow-sm">
                  <div className="relative w-28 sm:w-32 aspect-[2/3] rounded-md overflow-hidden shadow-lg border border-[#d4c5b0] dark:border-[#352c23] bg-black/10 shrink-0">
                    {currentNovel ? (
                      <CachedAsset
                        src={resolveCoverImage(currentNovel, novelId)}
                        alt={currentNovel.title}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = `https://picsum.photos/seed/${novelId}/400/600?sepia`;
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-gray-400 dark:text-[#8c7f70]">
                        No Cover
                      </div>
                    )}
                    <div className="absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/40 via-white/20 to-transparent pointer-events-none" />
                  </div>

                  <div className="flex-1 flex flex-col w-full text-center md:text-left">
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-1.5">
                      <h3 className="text-lg font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                        Book Cover Illustration
                      </h3>
                      {isCustomCover ? (
                        <span className="px-2 py-0.5 text-[9px] font-sans font-bold uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 rounded">
                          Generated (S3)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[9px] font-sans font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 rounded">
                          Default / Fallback
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-600 dark:text-[#cfc3b3] mb-4 leading-relaxed font-sans">
                      Generate a bespoke, high-resolution portrait cover illustration for <span className="font-semibold text-gray-800 dark:text-[#f5efe6]">{currentNovel?.title || novelId}</span> using Imagen 3. The generated cover will be stored in S3 and linked permanently to this novel.
                    </p>
                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center md:justify-start gap-2.5 sm:gap-3">
                      <Button
                        onClick={() => handleGenerateNovelCover(novelId)}
                        disabled={isGeneratingCover}
                        className="w-full sm:w-auto h-11 sm:h-10 px-5 bg-amber-600 hover:bg-amber-700 text-white font-bold tracking-widest uppercase text-xs flex items-center justify-center gap-2 shadow"
                      >
                        {isGeneratingCover ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Generating Cover...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>{isCustomCover ? "Regenerate Cover" : "Generate Cover"}</span>
                          </>
                        )}
                      </Button>

                      <Button
                        onClick={handleBatchGenerateAllMissingCovers}
                        disabled={isBatchGeneratingCovers || isGeneratingCover}
                        variant="outline"
                        className="w-full sm:w-auto h-11 sm:h-10 px-4 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355]/10 font-bold tracking-widest uppercase text-xs flex items-center justify-center gap-2"
                      >
                        {isBatchGeneratingCovers ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Batch Generating...</span>
                          </>
                        ) : (
                          <>
                            <BookOpen className="w-4 h-4" />
                            <span>Generate All Missing Covers</span>
                          </>
                        )}
                      </Button>

                      <Button
                        onClick={() => setActiveTab("export")}
                        variant="outline"
                        className="w-full sm:w-auto h-11 sm:h-10 px-4 border-[#d4c5b0] dark:border-[#352c23] text-[#2c241a] dark:text-[#f5efe6] hover:bg-[#f5f0e5] dark:hover:bg-[#2a231d] font-bold tracking-widest uppercase text-xs flex items-center justify-center gap-2"
                      >
                        <Download className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                        <span>Export EPUB</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#f5e8d3] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
              <h3 className="text-lg font-serif font-bold mb-2">
                Populate Fallback Assets
              </h3>
              <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
                This process will generate AI-driven thematic background
                fallbacks for every scene key defined in the novel's theme.
                Existing assets will be skipped to conserve quota.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <Button
                  onClick={handleGenerateFallbacks}
                  disabled={isGenerating}
                  className="w-full sm:flex-1 h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs"
                >
                  {isGenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {missingFallbackCount !== null
                    ? `Run Batch Generation (${missingFallbackCount} ${missingFallbackCount === 1 ? "Asset" : "Assets"})`
                    : isCheckingFallbacks
                      ? "Run Batch Generation (...)"
                      : "Run Batch Generation"}
                </Button>
                {isGenerating && (
                  <Button
                    onClick={handleCancelGeneration}
                    variant="destructive"
                    className="w-full sm:w-auto h-12 px-6 font-bold tracking-widest uppercase text-xs"
                  >
                    Halt
                  </Button>
                )}
              </div>
            </div>

            {results.length > 0 && (
              <div className="flex-1 overflow-hidden flex flex-col bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded-none">
                <div className="px-4 py-2 bg-[#f5f0e5] dark:bg-[#141210] border-b border-[#d4c5b0] dark:border-[#352c23] text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Generation Status Log
                </div>
                <div className="p-4 space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar font-mono text-[11px]">
                  {results.map((res) => (
                    <div
                      key={res.key}
                      className="flex items-center justify-between py-1 border-b border-gray-50 dark:border-[#26201a] last:border-0"
                    >
                      <span className="text-gray-600 dark:text-[#cfc3b3] truncate mr-4">
                        {res.key}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {res.status === "pending" && (
                          <span className="text-blue-500 animate-pulse">
                            GENERATING...
                          </span>
                        )}
                        {res.status === "success" && (
                          <span className="text-green-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" /> UPLOADED
                          </span>
                        )}
                        {res.status === "skipped" && (
                          <span className="text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-1 opacity-60">
                            <ImageIcon className="w-3 h-3" /> SKIPPED (EXISTS)
                          </span>
                        )}
                        {res.status === "error" && (
                          <span className="text-red-500 dark:text-red-400" title={res.message}>
                            ERROR: {res.message?.substring(0, 20)}...
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : activeTab === "browse" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-4">
              <div className="flex flex-col">
                <span className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Manage Assets
                </span>
                <span className="text-sm text-gray-500 dark:text-[#a89b8b] italic">
                  Generate or manually add backgrounds
                </span>
              </div>
              <div className="flex flex-col items-stretch md:items-end gap-2 w-full md:w-auto shrink-0">
                {isGenerating ? (
                  <Button
                    onClick={handleCancelGeneration}
                    variant="destructive"
                    className="w-full rounded-none cursor-pointer h-10 px-6 font-bold tracking-widest uppercase text-xs"
                  >
                    Halt Generation
                  </Button>
                ) : (
                  <div className="flex flex-col gap-2 w-full md:min-w-[320px]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="flex items-center gap-1 border border-[#8b7355]/30 px-3 h-10 bg-white/50 dark:bg-[#211c18]/70">
                        <span className="text-[9px] font-bold uppercase text-[#8b7355] dark:text-[#d4b88c] opacity-60">
                          Target:
                        </span>
                        <select
                          value={generateChapterFilter}
                          onChange={(e) =>
                            setGenerateChapterFilter(e.target.value)
                          }
                          className="bg-transparent border-none text-[10px] font-bold text-[#8b7355] dark:text-[#d4b88c] [color-scheme:light] dark:[color-scheme:dark] focus:ring-0 cursor-pointer outline-none flex-1"
                        >
                          <option value="all" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">All</option>
                          {novelData?.chapters.map((ch, idx) => (
                            <option key={ch.id} value={idx + 1} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                              Ch {idx + 1}
                            </option>
                          ))}
                        </select>
                      </div>

                    <Button
                      onClick={handleGenerateAllChapters}
                      disabled={isGenerating || !novelData}
                      variant={
                        confirmBatchData?.active &&
                        confirmBatchData.type === "chapters"
                          ? "destructive"
                          : "outline"
                      }
                      className={cn(
                        "rounded-none cursor-pointer h-10 px-4 transition-colors justify-start",
                        confirmBatchData?.active &&
                          confirmBatchData.type === "chapters"
                          ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                          : "border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white",
                      )}
                    >
                      {isGenerating ? (
                        <Loader2 className="w-3 h-3 animate-spin mr-2" />
                      ) : (
                        <BookOpen className="w-4 h-4 mr-2" />
                      )}
                      <span className="text-[10px] uppercase font-bold tracking-widest">
                        {confirmBatchData?.active &&
                        confirmBatchData.type === "chapters"
                          ? `Confirm (${confirmBatchData.count})`
                          : "All Chapters"}
                      </span>
                    </Button>

                    <Button
                      onClick={handleGenerateAllScenes}
                      disabled={isGenerating || !novelData}
                      variant={
                        confirmBatchData?.active &&
                        confirmBatchData.type === "scenes"
                          ? "destructive"
                          : "outline"
                      }
                      className={cn(
                        "rounded-none cursor-pointer h-10 px-4 transition-colors justify-start",
                        confirmBatchData?.active &&
                          confirmBatchData.type === "scenes"
                          ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                          : "border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white",
                      )}
                    >
                      {isGenerating ? (
                        <Loader2 className="w-3 h-3 animate-spin mr-2" />
                      ) : (
                        <Layers className="w-4 h-4 mr-2" />
                      )}
                      <span className="text-[10px] uppercase font-bold tracking-widest">
                        {confirmBatchData?.active &&
                        confirmBatchData.type === "scenes"
                          ? `Confirm (${confirmBatchData.count})`
                          : "All Scenes"}
                      </span>
                    </Button>

                    <Button
                      onClick={handleGenerateAllPages}
                      disabled={isGenerating || !novelData}
                      variant={
                        confirmBatchData?.active &&
                        confirmBatchData.type === "pages"
                          ? "destructive"
                          : "outline"
                      }
                      className={cn(
                        "rounded-none cursor-pointer h-10 px-4 transition-colors justify-start",
                        confirmBatchData?.active &&
                          confirmBatchData.type === "pages"
                          ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                          : "border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white",
                      )}
                    >
                      {isGenerating ? (
                        <Loader2 className="w-3 h-3 animate-spin mr-2" />
                      ) : (
                        <Sparkles className="w-4 h-4 mr-2" />
                      )}
                      <span className="text-[10px] uppercase font-bold tracking-widest">
                        {confirmBatchData?.active &&
                        confirmBatchData.type === "pages"
                          ? `Confirm (${confirmBatchData.count})`
                          : "All Pages"}
                      </span>
                    </Button>
                    </div>
                    <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#5c4d3c] dark:text-[#cfc3b3] cursor-pointer select-none px-1">
                      <input
                        type="checkbox"
                        checked={overwriteBatchExisting}
                        onChange={(e) => {
                          setOverwriteBatchExisting(e.target.checked);
                          setConfirmBatchData(null);
                        }}
                        className="accent-[#8b7355] cursor-pointer"
                      />
                      Overwrite existing generated backgrounds
                    </label>
                  </div>
                )}
              </div>
            </div>

            {results.length > 0 && (
              <div className="flex-1 overflow-hidden flex flex-col bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded-none max-h-[300px]">
                <div className="px-4 py-2 bg-[#f5f0e5] dark:bg-[#141210] border-b border-[#d4c5b0] dark:border-[#352c23] text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Generation Status Log
                </div>
                <div className="p-4 space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar font-mono text-[11px]">
                  {results.map((res) => (
                    <div
                      key={res.key}
                      className="flex items-center justify-between py-1 border-b border-gray-50 dark:border-[#26201a] last:border-0"
                    >
                      <span className="text-gray-600 dark:text-[#cfc3b3] truncate mr-4">
                        {res.key}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {res.status === "pending" && (
                          <span className="text-blue-500 animate-pulse">
                            GENERATING...
                          </span>
                        )}
                        {res.status === "success" && (
                          <span className="text-green-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" /> UPLOADED
                          </span>
                        )}
                        {res.status === "error" && (
                          <span className="text-red-500 dark:text-red-400" title={res.message}>
                            ERROR: {res.message?.substring(0, 20)}...
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] overflow-hidden flex flex-col min-h-0">
              <div className="px-3 sm:px-4 py-3 bg-[#f5f0e5] dark:bg-[#141210] border-b border-[#d4c5b0] dark:border-[#352c23] flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                    Stored Assets (
                    {displayedAssets.length === assets.length
                      ? assets.length
                      : `${displayedAssets.length}/${assets.length}`}
                    )
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-bold uppercase text-[#8b7355] dark:text-[#d4b88c] opacity-60">
                      Chapter:
                    </span>
                    <select
                      value={chapterFilter}
                      onChange={(e) => {
                        setChapterFilter(e.target.value);
                        setAssetsPage(1);
                      }}
                      className="bg-transparent border-none text-[10px] font-bold text-[#8b7355] dark:text-[#d4b88c] [color-scheme:light] dark:[color-scheme:dark] focus:ring-0 cursor-pointer outline-none"
                    >
                      <option value="all" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">All Chapters</option>
                      {novelData?.chapters.map((ch, idx) => (
                        <option key={ch.id} value={idx + 1} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                          Chapter {idx + 1}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex bg-[#e8dec9] dark:bg-[#141210] p-0.5 rounded-sm">
                    <span className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c] opacity-60 self-center">
                      Viewing:{" "}
                      {assetFilter === "abridged" ? "Abridged" : "Unabridged"}
                    </span>
                  </div>
                  <Button
                    onClick={handleMigrateFilenames}
                    disabled={isMigrating || isFetching}
                    variant="outline"
                    size="sm"
                    className="border-amber-600 text-amber-600 dark:text-amber-400 rounded-none h-8 px-3 text-[10px] uppercase tracking-widest font-bold hover:bg-amber-50 dark:hover:bg-amber-950/40"
                  >
                    {isMigrating ? (
                      <Loader2 className="w-3 h-3 animate-spin mr-1" />
                    ) : (
                      <RefreshCw className="w-3 h-3 mr-1" />
                    )}
                    Migrate Filenames
                  </Button>
                  <Button
                    onClick={handleRefreshTab}
                    disabled={isFetching}
                    variant="outline"
                    size="sm"
                    className="border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] rounded-none h-8 w-8 p-0"
                  >
                    <RefreshCw
                      className={cn(
                        "w-3.5 h-3.5",
                        isFetching && "animate-spin",
                      )}
                    />
                  </Button>
                </div>
              </div>

              {isMigrating && (
                <div className="mx-4 mt-4 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-sm">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-tight">
                      {migrationStatus.label}
                    </span>
                    <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                      {migrationStatus.current} / {migrationStatus.total}
                    </span>
                  </div>
                  <div className="h-1 w-full bg-amber-100 dark:bg-amber-950/60 overflow-hidden">
                    <motion.div
                      className="h-full bg-amber-500"
                      initial={{ width: 0 }}
                      animate={{
                        width: `${(migrationStatus.current / (migrationStatus.total || 1)) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                {isFetching ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] gap-2">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="text-sm italic">Loading cloud assets...</p>
                  </div>
                ) : displayedAssets.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] opacity-60">
                    <ImageIcon className="w-12 h-12 mb-2" />
                    <p className="text-sm italic">
                      No custom assets found for this criteria.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 mb-4">
                      {displayedAssets
                        .slice(
                          (assetsPage - 1) * ASSETS_PER_PAGE,
                          assetsPage * ASSETS_PER_PAGE,
                        )
                        .map((asset) => (
                          <div
                            key={asset.key}
                            className="group relative aspect-video bg-gray-100 dark:bg-[#2a231d] border border-[#d4c5b0] dark:border-[#352c23] overflow-hidden cursor-pointer"
                            onClick={() =>
                              setLightboxImage(appendCacheBuster(asset.url, assetVersion))
                            }
                          >
                            <CachedAsset
                              src={appendCacheBuster(asset.url, assetVersion)}
                              alt={asset.key}
                              className="w-full h-full object-cover"
                              refreshKey={assetVersion}
                              store="backgrounds"
                            />
                            <div className="absolute bottom-0 left-0 right-0 bg-black/60 backdrop-blur-sm p-2 group-hover:bg-black/80 transition-colors pointer-events-none">
                              <p
                                className="text-[10px] text-white font-mono truncate"
                                title={decodeURIComponent(
                                  asset.key.split("/").pop() || "",
                                )}
                              >
                                {decodeURIComponent(
                                  asset.key.split("/").pop() || "",
                                ).replace(/\.(png|jpg|jpeg|webp)$/i, "")}
                              </p>
                            </div>
                            <div className="absolute top-2 left-2 flex flex-col gap-1 items-start">
                              {(asset.key.includes("fallbacks") && (
                                <div className="px-1.5 py-0.5 bg-[#8b7355] text-white text-[8px] font-bold uppercase tracking-tighter">
                                  Fallback
                                </div>
                              )) || (
                                <div className="px-1.5 py-0.5 bg-blue-600 text-white text-[8px] font-bold uppercase tracking-tighter">
                                  Custom
                                </div>
                              )}
                              <div className="px-1.5 py-0.5 bg-black/60 text-white text-[8px] font-bold uppercase tracking-widest max-w-[120px] truncate">
                                {getAssetLabel(asset.key)}
                              </div>
                            </div>
                            <div className="absolute bottom-2 right-2 flex items-center gap-2 opacity-100 translate-y-0 sm:opacity-0 sm:translate-y-2 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all transform">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleViewMetadata(asset.key);
                                }}
                                className="bg-blue-500 text-white p-2 sm:p-1.5 hover:bg-blue-600 shadow-lg"
                                title="View AI Prompt"
                              >
                                <Terminal className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRegenerateAsset(asset.key);
                                }}
                                disabled={regeneratingKeys[asset.key]}
                                className="bg-[#8b7355] text-white p-2 sm:p-1.5 hover:bg-[#7a654a] shadow-lg disabled:opacity-50"
                                title="Regenerate"
                              >
                                <RefreshCw
                                  className={cn(
                                    "w-3.5 h-3.5",
                                    regeneratingKeys[asset.key] &&
                                      "animate-spin",
                                  )}
                                />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteAsset(asset.key);
                                }}
                                className="bg-red-600 text-white p-2 sm:p-1.5 hover:bg-red-700 shadow-lg"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                    {displayedAssets.length > ASSETS_PER_PAGE && (
                      <div className="flex items-center justify-between mt-4 py-2 border-t border-[#d4c5b0] dark:border-[#352c23]">
                        <Button
                          onClick={() =>
                            setAssetsPage((p) => Math.max(1, p - 1))
                          }
                          disabled={assetsPage === 1}
                          variant="outline"
                          size="sm"
                          className="border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] rounded-none disabled:opacity-50"
                        >
                          Previous
                        </Button>
                        <span className="text-xs text-[#8b7355] dark:text-[#d4b88c] font-bold">
                          Page {assetsPage} of{" "}
                          {Math.ceil(displayedAssets.length / ASSETS_PER_PAGE)}
                        </span>
                        <Button
                          onClick={() =>
                            setAssetsPage((p) =>
                              Math.min(
                                Math.ceil(
                                  displayedAssets.length / ASSETS_PER_PAGE,
                                ),
                                p + 1,
                              ),
                            )
                          }
                          disabled={
                            assetsPage ===
                            Math.ceil(displayedAssets.length / ASSETS_PER_PAGE)
                          }
                          variant="outline"
                          size="sm"
                          className="border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] rounded-none disabled:opacity-50"
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === "preview" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            {/* Story Context Selectors */}
            <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                      Chapter
                    </label>
                    <button
                      onClick={() =>
                        setAssigningTo({
                          type: "chapter",
                          chapterIdx: selectedChapterIdx,
                        })
                      }
                      className="text-[9px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Set Chapter Default
                    </button>
                  </div>
                  <select
                    value={selectedChapterIdx}
                    onChange={(e) => {
                      const idx = parseInt(e.target.value);
                      setSelectedChapterIdx(idx);
                      setSelectedSceneIdx(0);
                      setSelectedPageIdx(0);
                      const firstScene = novelData?.chapters?.[idx]?.scenes?.[0];
                      setSelectedSceneId(firstScene?.id || "");
                    }}
                    className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-bold outline-none ring-[#8b7355] focus:ring-1"
                  >
                    {novelData?.chapters.map((ch, idx) => (
                      <option key={ch.id} value={idx} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                        CH {ch.id}: {ch.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block">
                    Scene
                  </label>
                  <select
                    value={selectedSceneIdx}
                    onChange={(e) => {
                      const idx = parseInt(e.target.value);
                      setSelectedSceneIdx(idx);
                      if (idx === -1) {
                        setSelectedPageIdx(-1);
                      } else {
                        setSelectedPageIdx(0);
                        const scene =
                          novelData?.chapters[selectedChapterIdx]?.scenes[idx];
                        if (scene) setSelectedSceneId(scene.id);
                      }
                    }}
                    className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-bold outline-none ring-[#8b7355] focus:ring-1 disabled:opacity-50"
                  >
                    <option value="-1" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Show all scenes in chapter</option>
                    <optgroup label="Specific Scene" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                      {novelData?.chapters?.[selectedChapterIdx]?.scenes.map(
                        (s, idx) => (
                          <option key={s.id} value={idx} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                            {s.title}
                          </option>
                        ),
                      )}
                    </optgroup>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block">
                    View Mode
                  </label>
                  <select
                    value={selectedPageIdx}
                    disabled={selectedSceneIdx === -1}
                    onChange={(e) =>
                      setSelectedPageIdx(parseInt(e.target.value))
                    }
                    className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-bold outline-none ring-[#8b7355] focus:ring-1 disabled:opacity-50"
                  >
                    <option value="-1" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Show all pages in scene</option>
                    <optgroup label="Specific Dialogue Page" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                      {selectedSceneIdx !== -1 &&
                        novelData?.chapters?.[selectedChapterIdx]?.scenes?.[
                          selectedSceneIdx
                        ]?.dialogue.map((d, idx) => (
                          <option key={idx} value={idx} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                            Page {idx}: {d.text.substring(0, 30)}...
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>
              </div>
            </div>

            {novelData &&
            (selectedPageIdx === -1 || selectedSceneIdx === -1) ? (
              <div className="flex-1 overflow-y-auto bg-[#fdfbf7] dark:bg-[#211c18] p-3 sm:p-6 custom-scrollbar border border-[#d4c5b0] dark:border-[#352c23]">
                <div className="max-w-4xl mx-auto space-y-8 sm:space-y-12">
                  {novelData.chapters[selectedChapterIdx]?.scenes
                    .filter(
                      (scene, sIdx) =>
                        selectedSceneIdx === -1 || sIdx === selectedSceneIdx,
                    )
                    .map((scene) => {
                      const trueSceneIdx =
                        novelData.chapters[selectedChapterIdx].scenes.indexOf(
                          scene,
                        );
                      return (
                        <div key={scene.id} className="space-y-4">
                          <div className="flex flex-wrap items-center gap-2 sm:gap-4 pb-2 border-b-2 border-[#8b7355] dark:border-[#a88b67]">
                            <div className="h-4 w-4 bg-[#8b7355] rotate-45 shrink-0" />
                            <h4 className="text-sm font-serif font-bold uppercase tracking-widest text-[#2c241a] dark:text-[#f5efe6] min-w-0">
                              Scene: {scene.title}
                            </h4>
                            <span className="text-[10px] font-mono opacity-40 uppercase sm:ml-auto break-all">
                              ID: {scene.id}
                            </span>
                            <button
                              onClick={() =>
                                setAssigningTo({
                                  type: "scene",
                                  scene,
                                  chapterIdx: selectedChapterIdx,
                                  sceneIdx: trueSceneIdx,
                                })
                              }
                              className="text-[9px] font-bold text-blue-600 dark:text-blue-400 hover:underline px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50 rounded"
                            >
                              Assign Scene
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-2">
                            {scene.dialogue.map((page, pIdx) => {
                              const pageBgResult = getSceneActiveBackground(
                                scene,
                                pIdx,
                                selectedChapterIdx,
                                trueSceneIdx,
                              );
                              const detPageKey = getDeterministicPageKey(
                                novelId,
                                selectedChapterIdx,
                                trueSceneIdx,
                                pIdx,
                              );
                              const legPageKey = `${scene.id}_${pIdx}`;
                              const hasPageOverride = Boolean(
                                resolvedPageOverrides[detPageKey] ||
                                  resolvedPageOverrides[legPageKey],
                              );
                              return (
                                <div
                                  key={pIdx}
                                  className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-2.5 sm:p-2 flex flex-col sm:flex-row gap-3 sm:gap-4 sm:items-center hover:bg-[#fffcf7] dark:hover:bg-[#26211c] transition-colors shadow-sm"
                                >
                                  <div
                                    className="w-full sm:w-24 aspect-video bg-gray-100 dark:bg-[#2a231d] rounded border border-[#d4c5b0] dark:border-[#352c23] shrink-0 overflow-hidden relative cursor-pointer group"
                                    onClick={() =>
                                      pageBgResult.url &&
                                      setLightboxImage(
                                        appendCacheBuster(
                                          pageBgResult.url,
                                          assetVersion,
                                        ),
                                      )
                                    }
                                  >
                                    {pageBgResult.url ? (
                                      <CachedAsset
                                        key={`${scene.id}-${pIdx}-${pageBgResult.url}-${assetVersion}`}
                                        src={appendCacheBuster(
                                          pageBgResult.url,
                                          assetVersion,
                                        )}
                                        alt="Background"
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        refreshKey={assetVersion}
                                        store="backgrounds"
                                        onError={(e) => {
                                          console.warn(
                                            "Preview image failed to load:",
                                            pageBgResult.url,
                                          );
                                          const target =
                                            e.target as HTMLImageElement;
                                          if (
                                            target.src.includes("picsum.photos")
                                          )
                                            return;
                                          target.src = `https://picsum.photos/seed/${scene.id}_${pIdx}/1920/1080?blur=5`;
                                        }}
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-gray-300">
                                        <ImageIcon className="w-4 h-4" />
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 mb-1.5 sm:mb-1">
                                      <span className="text-[9px] font-bold text-[#8b7355] dark:text-[#d4b88c] border border-[#d4c5b0] dark:border-[#352c23] px-1.5 py-0.5 rounded uppercase">
                                        Page {pIdx}
                                      </span>
                                      <div className="text-[9px] uppercase tracking-widest flex items-center gap-1.5 flex-wrap min-w-0">
                                        <span className="opacity-40 font-bold">
                                          Source:
                                        </span>
                                        {pageBgResult.key && (
                                          <span className="font-mono text-[#8b7355] dark:text-[#d4b88c] bg-[#f8f3eb] dark:bg-[#211c18] px-1.5 py-0.5 rounded border border-[#e8dfd0] dark:border-[#352c23] normal-case break-all">
                                            {pageBgResult.key}
                                          </span>
                                        )}
                                        <span className="opacity-60 flex items-center gap-1">
                                          (
                                          {getBackgroundSourceLabel(
                                            pageBgResult.source,
                                          )}
                                          )
                                        </span>
                                        {hasPageOverride && (
                                          <button
                                            onClick={() =>
                                              handleClearAssignment(
                                                scene,
                                                pIdx,
                                                selectedChapterIdx,
                                                trueSceneIdx,
                                              )
                                            }
                                            className="flex items-center gap-0.5 text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-bold ml-1 px-1.5 py-0.5 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 rounded"
                                            title="Clear Assignment"
                                          >
                                            <X className="w-2.5 h-2.5" /> Clear
                                          </button>
                                        )}
                                        <button
                                          onClick={() =>
                                            setAssigningTo({
                                              type: "page",
                                              scene,
                                              pIdx,
                                              chapterIdx: selectedChapterIdx,
                                              sceneIdx: trueSceneIdx,
                                            })
                                          }
                                          className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 font-bold ml-1 px-1.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50 rounded"
                                        >
                                          <Plus className="w-2.5 h-2.5" />{" "}
                                          Assign
                                        </button>
                                      </div>
                                      <span className="text-[10px] font-mono opacity-40 uppercase ml-auto">
                                        {scene.background.split("/").pop()}
                                      </span>
                                    </div>
                                    <div className="flex gap-2 items-start">
                                      {page.characterId && (
                                        <span className="text-[10px] font-bold text-[#2c241a] dark:text-[#f5efe6] shrink-0 font-serif border-r border-[#d4c5b0] dark:border-[#352c23] pr-2">
                                          {novelData.characters[
                                            page.characterId
                                          ]?.name || page.characterId}
                                          :
                                        </span>
                                      )}
                                      <p className="text-[11px] text-gray-600 dark:text-[#cfc3b3] line-clamp-1 italic">
                                        "{page.text}"
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            ) : (
              novelData && (() => {
                const currentSceneObj =
                  previewSceneData ||
                  novelData.chapters?.[selectedChapterIdx]?.scenes?.[
                    selectedSceneIdx
                  ];
                const detPageKey = getDeterministicPageKey(
                  novelId,
                  selectedChapterIdx,
                  selectedSceneIdx,
                  selectedPageIdx,
                );
                const legPageKey = currentSceneObj
                  ? `${currentSceneObj.id}_${selectedPageIdx}`
                  : "";
                const detSceneKey = getDeterministicSceneKey(
                  novelId,
                  selectedChapterIdx,
                  selectedSceneIdx,
                );
                const detChapterKey = getDeterministicChapterKey(
                  novelId,
                  selectedChapterIdx,
                );
                const altChapterKey = `${novelId}-ch${selectedChapterIdx + 1}`;
                const hasSinglePageOverride = Boolean(
                  resolvedPageOverrides[detPageKey] ||
                    (legPageKey && resolvedPageOverrides[legPageKey]),
                );
                const isPageMatchActive =
                  activeBackgroundResult.key === detPageKey ||
                  (Boolean(legPageKey) && activeBackgroundResult.key === legPageKey);
                const isSceneMatchActive =
                  !isPageMatchActive &&
                  (activeBackgroundResult.key === detSceneKey ||
                    (Boolean(currentSceneObj) &&
                      activeBackgroundResult.key === currentSceneObj.id));
                const isChapterMatchActive =
                  !isPageMatchActive &&
                  !isSceneMatchActive &&
                  (activeBackgroundResult.key === detChapterKey ||
                    activeBackgroundResult.key === altChapterKey);
                const isFallbackActive =
                  !isPageMatchActive &&
                  !isSceneMatchActive &&
                  !isChapterMatchActive &&
                  Boolean(activeBackgroundUrl);

                return (
                <div className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-4 flex flex-col md:flex-row gap-6">
                  <div className="md:w-1/2 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                        Active Background
                      </span>
                      <div className="flex items-center gap-2 flex-wrap">
                        {currentSceneObj && (
                          <>
                            {hasSinglePageOverride && (
                              <button
                                onClick={() =>
                                  handleClearAssignment(
                                    currentSceneObj,
                                    selectedPageIdx,
                                    selectedChapterIdx,
                                    selectedSceneIdx,
                                  )
                                }
                                className="text-[10px] text-red-600 dark:text-red-400 font-bold uppercase tracking-widest flex items-center gap-1 hover:underline"
                              >
                                <X className="w-3 h-3" /> Clear Manual
                              </button>
                            )}
                            <button
                              onClick={() =>
                                setAssigningTo({
                                  type: "page",
                                  scene: currentSceneObj,
                                  pIdx: selectedPageIdx,
                                  chapterIdx: selectedChapterIdx,
                                  sceneIdx: selectedSceneIdx,
                                })
                              }
                              className="text-[10px] text-blue-600 dark:text-blue-400 font-bold uppercase tracking-widest flex items-center gap-1 hover:underline shadow-sm px-2 py-1 bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50 rounded"
                            >
                              <Plus className="w-3 h-3" /> Assign
                            </button>
                            <button
                              onClick={() => onUpdateAssetVersion(Date.now())}
                              className="text-[10px] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest flex items-center gap-1 hover:underline shadow-sm px-2 py-1 bg-white dark:bg-[#191613] border border-gray-200 dark:border-[#352c23] rounded"
                              title="Force reload image from server"
                            >
                              <RefreshCw className="w-3 h-3" /> Refresh
                            </button>
                            <button
                              onClick={handleRegenerateCurrentBackground}
                              disabled={isGenerating}
                              className="text-[10px] text-blue-600 dark:text-blue-400 font-bold uppercase tracking-widest flex items-center gap-1 hover:underline shadow-sm px-2 py-1 bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50 rounded disabled:opacity-50"
                            >
                              {isGenerating && regeneratingKeys[detPageKey] ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />{" "}
                                  Generating
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3" /> Regenerate
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div
                      className="aspect-video bg-gray-100 dark:bg-[#2a231d] border border-dashed border-[#d4c5b0] dark:border-[#352c23] flex items-center justify-center overflow-hidden relative cursor-pointer group"
                      onClick={() =>
                        activeBackgroundUrl &&
                        setLightboxImage(
                          appendCacheBuster(activeBackgroundUrl, assetVersion),
                        )
                      }
                    >
                      {activeBackgroundUrl ? (
                        <CachedAsset
                          key={`${currentSceneObj?.id || "none"}-${selectedPageIdx}-${activeBackgroundUrl}-${assetVersion}`}
                          src={appendCacheBuster(
                            activeBackgroundUrl,
                            assetVersion,
                          )}
                          alt="Preview"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          refreshKey={assetVersion}
                          store="backgrounds"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-gray-400 dark:text-[#8c7f70]">
                          <ImageIcon className="w-8 h-8" />
                          <span className="text-xs italic">
                            No resolved background
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 space-y-4">
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-[#8c7f70]">
                        Dialogue Preview
                      </span>
                      <div className="p-3 bg-gray-50 dark:bg-[#211c18] border border-gray-100 dark:border-[#2e261f] italic text-sm text-gray-600 dark:text-[#cfc3b3] leading-relaxed min-h-[60px]">
                        "
                        {
                          novelData.chapters?.[selectedChapterIdx]?.scenes?.[
                            selectedSceneIdx
                          ]?.dialogue?.[selectedPageIdx]?.text
                        }
                        "
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-[#8c7f70]">
                        Assignment Logic (Priority Order)
                      </span>
                      <div className="flex flex-col gap-1.5 mt-2">
                        {/* 1. Page Specific */}
                        <div
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isPageMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-gray-50 dark:bg-[#211c18] border-gray-100 dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] font-bold uppercase opacity-60">
                              1. Page PNG
                            </span>
                            <code className="text-[11px] font-bold break-all">
                              {isPageMatchActive && activeBackgroundResult.key
                                ? activeBackgroundResult.key
                                : detPageKey}
                            </code>
                          </div>
                          {isPageMatchActive && <Check className="w-4 h-4 shrink-0" />}
                        </div>

                        {/* 2. Scene Specific */}
                        <div
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isSceneMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-gray-50 dark:bg-[#211c18] border-gray-100 dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] font-bold uppercase opacity-60">
                              2. Scene PNG
                            </span>
                            <code className="text-[11px] font-bold break-all">
                              {isSceneMatchActive && activeBackgroundResult.key
                                ? activeBackgroundResult.key
                                : detSceneKey}
                            </code>
                          </div>
                          {isSceneMatchActive && <Check className="w-4 h-4 shrink-0" />}
                        </div>

                        {/* 3. Chapter Specific */}
                        <div
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isChapterMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-gray-50 dark:bg-[#211c18] border-gray-100 dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] font-bold uppercase opacity-60">
                              3. Chapter Default PNG
                            </span>
                            <code className="text-[11px] font-bold break-all">
                              {isChapterMatchActive && activeBackgroundResult.key
                                ? activeBackgroundResult.key
                                : detChapterKey}
                            </code>
                          </div>
                          {isChapterMatchActive && (
                            <Check className="w-4 h-4 shrink-0" />
                          )}
                        </div>

                        {/* 4. Fallback */}
                        <div
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isFallbackActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-gray-50 dark:bg-[#211c18] border-gray-100 dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] font-bold uppercase opacity-60">
                              4. Fallback Asset
                            </span>
                            <code className="text-[11px] font-bold break-all">
                              {currentSceneObj?.background
                                .split("/")
                                .pop()
                                ?.replace(/\.(png|jpg|jpeg|webp)$/i, "") ||
                                "default"}
                            </code>
                          </div>
                          {isFallbackActive && <Check className="w-4 h-4 shrink-0" />}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                );
              })()
            )}
          </div>
        ) : activeTab === "voices" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            <div
              className={`bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex-1 flex flex-col min-h-0`}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                <h3 className="text-lg font-serif font-bold">
                  Character Voice Assignments
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAutoMatchUnassignedVoices}
                    disabled={!availableVoices || availableVoices.length === 0 || isFetchingVoices}
                    className="h-8 px-3 border-[#d4c5b0] dark:border-[#352c23] bg-white dark:bg-[#191613] hover:bg-[#f5f0e5] dark:hover:bg-[#2a231d] text-[#2c241a] dark:text-[#f5efe6] text-xs whitespace-nowrap gap-1.5"
                    title="Assign the best-matching ElevenLabs library voice to any unassigned characters while preserving existing assignments"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c]" />
                    Auto-Match Unassigned
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsPreviewAllVoicesOpen(true)}
                    className="h-8 px-3 border-[#d4c5b0] dark:border-[#352c23] bg-white dark:bg-[#191613] hover:bg-[#f5f0e5] dark:hover:bg-[#2a231d] text-[#2c241a] dark:text-[#f5efe6] text-xs whitespace-nowrap gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c]" />
                    Preview All Voices
                  </Button>
                  <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase font-mono bg-gray-100 dark:bg-[#2a231d] px-2 py-1 rounded">
                    Novel ID: {novelId}
                  </p>
                </div>
              </div>

              <div className="mb-4">
                <input
                  type="text"
                  value={voiceSearchQuery}
                  onChange={(e) => setVoiceSearchQuery(e.target.value)}
                  placeholder="Search characters by name..."
                  className="w-full p-2 pl-3 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-sm outline-none focus:ring-1 focus:ring-[#8b7355] placeholder:text-gray-400 dark:placeholder:text-[#786b59]"
                />
              </div>

              <div
                className="flex-1 overflow-y-auto pr-2 custom-scrollbar"
                onScroll={() => {
                  if (hoveredVoiceCharacter) setHoveredVoiceCharacter(null);
                }}
              >
                {isFetchingVoices ? (
                  <div className="flex items-center justify-center p-12">
                    <Loader2 className="w-8 h-8 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4">
                      {/* Narrator is special */}
                      {(voiceSearchQuery.toLowerCase() === "" ||
                        "narrator".includes(
                          voiceSearchQuery.toLowerCase(),
                        )) && (
                        <div className="p-4 bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded flex flex-col md:flex-row md:items-center gap-4">
                          <div className="flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                              <label className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-1">
                                Narrator
                              </label>
                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 sm:h-6 px-2 text-[10px] text-[#8b7355] dark:text-[#d4b88c] hover:text-[#6d5940] dark:hover:text-[#e6cfa8]"
                                  onClick={() =>
                                    handleOpenVoiceSearch(
                                      {
                                        id: "narrator",
                                        name: "Narrator",
                                        description:
                                          "A clear, expressive literary narrator voice.",
                                      },
                                      "narrator",
                                    )
                                  }
                                >
                                  <Search className="w-3 h-3 mr-1" />
                                  Search Voice
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                                  onClick={() =>
                                    handleTestVoice("narrator", "the Narrator")
                                  }
                                  disabled={isTestingVoice["narrator"]}
                                >
                                  {isTestingVoice["narrator"] ? (
                                    <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                  ) : (
                                    <Mic className="w-3 h-3 mr-1" />
                                  )}
                                  Test Voice
                                </Button>
                              </div>
                            </div>
                            <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] mb-2">
                              The default voice for non-dialogue text
                            </p>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <VoicePicker
                                value={voiceMappings["narrator"] || ""}
                                selectedVoiceName={voiceNameMappings["narrator"]}
                                availableVoices={availableVoices}
                                onChange={(voiceId) =>
                                  setVoiceMappings((prev) => ({
                                    ...prev,
                                    narrator: voiceId,
                                  }))
                                }
                                onPreview={handlePreviewVoice}
                                onRefreshVoices={onRefreshVoices}
                                placeholder="Choose narrator voice..."
                              />
                              <input
                                type="text"
                                value={voiceMappings["narrator"] || ""}
                                onChange={(e) =>
                                  setVoiceMappings((prev) => ({
                                    ...prev,
                                    narrator: e.target.value,
                                  }))
                                }
                                placeholder="ID"
                                className="w-full sm:w-24 p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] font-mono text-[10px] outline-none focus:ring-1 focus:ring-[#8b7355]"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Character List */}
                      {novelData &&
                        Object.entries(novelData.characters)
                          .filter(
                            ([id, char]: [string, any]) =>
                              char.name
                                .toLowerCase()
                                .includes(voiceSearchQuery.toLowerCase()) ||
                              id
                                .toLowerCase()
                                .includes(voiceSearchQuery.toLowerCase()),
                          )
                          .map(([id, char]: [string, any]) => {
                            const rawPortraitUrl = resolveCharacterAvatarUrl(id, char);
                            const portraitSrc =
                              rawPortraitUrl && !brokenAvatarKeys[id]
                                ? appendCacheBuster(rawPortraitUrl, assetVersion)
                                : null;
                            const hasHoverInfo = Boolean(
                              char.description ||
                                char.visualDescription ||
                                char.personality ||
                                char.relationships ||
                                char.significance ||
                                char.tone,
                            );

                            const showCharHoverCard = (
                              targetEl: HTMLElement | null,
                            ) => {
                              if (!hasHoverInfo || !targetEl) return;
                              const rect = targetEl.getBoundingClientRect();
                              setHoveredVoiceCharacter({
                                id,
                                char,
                                portraitUrl: portraitSrc,
                                rect: {
                                  top: rect.top,
                                  bottom: rect.bottom,
                                  left: rect.left,
                                  right: rect.right,
                                  width: rect.width,
                                },
                              });
                            };

                            const hideCharHoverCard = () => {
                              setHoveredVoiceCharacter((prev) =>
                                prev?.id === id ? null : prev,
                              );
                            };

                            return (
                              <div
                                key={id}
                                className="p-4 bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded flex flex-col md:flex-row md:items-center gap-4"
                              >
                                <div
                                  tabIndex={hasHoverInfo ? 0 : undefined}
                                  onMouseEnter={(e) =>
                                    showCharHoverCard(e.currentTarget)
                                  }
                                  onMouseLeave={hideCharHoverCard}
                                  onFocus={(e) =>
                                    showCharHoverCard(e.currentTarget)
                                  }
                                  onBlur={hideCharHoverCard}
                                  className={cn(
                                    "w-12 h-12 rounded-full overflow-hidden bg-gray-100 dark:bg-[#2a231d] flex-shrink-0 border border-[#d4c5b0] dark:border-[#352c23] transition-all outline-none",
                                    hasHoverInfo &&
                                      "cursor-help hover:border-[#8b7355] hover:ring-2 hover:ring-[#8b7355]/25 focus-visible:ring-2 focus-visible:ring-[#8b7355]",
                                  )}
                                >
                                  {portraitSrc ? (
                                    <CachedAsset
                                      src={portraitSrc}
                                      alt={char.name}
                                      store="sprites"
                                      refreshKey={assetVersion}
                                      className="w-full h-full object-cover object-top"
                                      onError={() =>
                                        setBrokenAvatarKeys((prev) => ({
                                          ...prev,
                                          [id]: true,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-xs font-bold text-gray-400 dark:text-[#8c7f70] capitalize bg-[#f5f0e5] dark:bg-[#141210]">
                                      {char.name.charAt(0)}
                                    </div>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                                    <label
                                      tabIndex={hasHoverInfo ? 0 : undefined}
                                      onMouseEnter={(e) =>
                                        showCharHoverCard(e.currentTarget)
                                      }
                                      onMouseLeave={hideCharHoverCard}
                                      onFocus={(e) =>
                                        showCharHoverCard(e.currentTarget)
                                      }
                                      onBlur={hideCharHoverCard}
                                      className={cn(
                                        "text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] inline-flex items-center gap-1.5 w-fit rounded outline-none",
                                        hasHoverInfo &&
                                          "cursor-help underline decoration-dotted decoration-[#8b7355]/45 underline-offset-4 hover:decoration-[#8b7355]",
                                      )}
                                    >
                                      {char.name}
                                    </label>
                                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 sm:h-6 px-2 text-[10px] text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300"
                                        onClick={() =>
                                          handleOpenVoiceDesign(char)
                                        }
                                      >
                                        <Sparkles className="w-3 h-3 mr-1" />
                                        Create Voice
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 sm:h-6 px-2 text-[10px] text-[#8b7355] dark:text-[#d4b88c] hover:text-[#6d5940] dark:hover:text-[#e6cfa8]"
                                        onClick={() =>
                                          handleOpenVoiceSearch(char, id)
                                        }
                                      >
                                        <Search className="w-3 h-3 mr-1" />
                                        Search Voice
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 sm:h-6 px-2 text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                                        onClick={() =>
                                          handleTestVoice(
                                            id,
                                            char.name,
                                            char.gender,
                                          )
                                        }
                                        disabled={isTestingVoice[id]}
                                      >
                                        {isTestingVoice[id] ? (
                                          <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                        ) : (
                                          <Mic className="w-3 h-3 mr-1" />
                                        )}
                                        Test Voice
                                      </Button>
                                      <span className="text-[9px] font-mono text-gray-400 dark:text-[#8c7f70] uppercase">
                                        {id}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex flex-col sm:flex-row gap-2">
                                    <VoicePicker
                                      value={voiceMappings[id] || ""}
                                      selectedVoiceName={voiceNameMappings[id] || char.voiceName}
                                      availableVoices={availableVoices}
                                      onChange={(voiceId) =>
                                        setVoiceMappings((prev) => ({
                                          ...prev,
                                          [id]: voiceId,
                                        }))
                                      }
                                      onPreview={handlePreviewVoice}
                                      onRefreshVoices={onRefreshVoices}
                                      placeholder={`Choose voice for ${char.name}...`}
                                    />
                                    <input
                                      type="text"
                                      value={voiceMappings[id] || ""}
                                      onChange={(e) =>
                                        setVoiceMappings((prev) => ({
                                          ...prev,
                                          [id]: e.target.value,
                                        }))
                                      }
                                      placeholder="ID"
                                      className="w-full sm:w-24 p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] font-mono text-[10px] outline-none focus:ring-1 focus:ring-[#8b7355]"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                    </div>
                  </>
                )}
              </div>

              {hoveredVoiceCharacter &&
                typeof document !== "undefined" &&
                createPortal(
                  (() => {
                    const { char, portraitUrl, rect } = hoveredVoiceCharacter;
                    const cardWidth = 320;
                    const margin = 12;
                    const viewportW =
                      typeof window !== "undefined" ? window.innerWidth : 1024;
                    const viewportH =
                      typeof window !== "undefined" ? window.innerHeight : 768;
                    const left = Math.min(
                      Math.max(margin, rect.left),
                      Math.max(margin, viewportW - cardWidth - margin),
                    );
                    const spaceBelow = viewportH - rect.bottom;
                    const openAbove = spaceBelow < 220 && rect.top > 220;

                    return (
                      <div
                        role="tooltip"
                        style={{
                          position: "fixed",
                          left,
                          ...(openAbove
                            ? { bottom: Math.max(margin, viewportH - rect.top + 8) }
                            : { top: Math.min(viewportH - 120, rect.bottom + 8) }),
                          width: Math.min(cardWidth, viewportW - margin * 2),
                          zIndex: 450,
                        }}
                        className="pointer-events-none bg-[#fdfbf7] dark:bg-[#1b1713] text-[#2c241a] dark:text-[#ece6dd] border border-[#d4c5b0] dark:border-[#3d342b] shadow-2xl p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          {portraitUrl && (
                            <div className="w-12 h-14 overflow-hidden border border-[#d4c5b0] dark:border-[#3d342b] bg-[#f5f0e5] dark:bg-[#141210] shrink-0">
                              <CachedAsset
                                src={portraitUrl}
                                alt={char.name}
                                store="sprites"
                                refreshKey={assetVersion}
                                className="w-full h-full object-cover object-top"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="font-serif font-bold text-sm truncate">
                                {char.name}
                              </h4>
                              {char.gender && (
                                <span className="text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 border border-[#d4c5b0] dark:border-[#3d342b] text-[#8b7355] dark:text-[#d4b88c] shrink-0">
                                  {char.gender}
                                </span>
                              )}
                            </div>
                            {(char.relationships || char.relationship) && (
                              <p className="text-[11px] text-[#7a6345] dark:text-[#c4a77d] mt-0.5 line-clamp-2">
                                {char.relationships || char.relationship}
                              </p>
                            )}
                          </div>
                        </div>

                        {(char.description || char.visualDescription) && (
                          <p className="text-xs leading-relaxed text-[#3a3024] dark:text-[#d8cfc2]">
                            {char.description || char.visualDescription}
                          </p>
                        )}

                        {char.personality && (
                          <div className="pt-1.5 border-t border-[#e8dfd1] dark:border-[#2e261f] text-[11px] text-[#5c5042] dark:text-[#b5aa99]">
                            <span className="font-bold uppercase tracking-wider text-[9px] text-[#8b7355] dark:text-[#d4b88c] mr-1.5">
                              Personality:
                            </span>
                            {char.personality}
                          </div>
                        )}

                        {!char.personality && char.significance && (
                          <div className="pt-1.5 border-t border-[#e8dfd1] dark:border-[#2e261f] text-[11px] text-[#5c5042] dark:text-[#b5aa99]">
                            <span className="font-bold uppercase tracking-wider text-[9px] text-[#8b7355] dark:text-[#d4b88c] mr-1.5">
                              Role:
                            </span>
                            {char.significance}
                          </div>
                        )}
                      </div>
                    );
                  })(),
                  document.body,
                )}

              <div className="pt-6 mt-6 border-t border-gray-100 dark:border-[#2e261f] space-y-4">
                {voiceMessage && (
                  <div
                    className={cn(
                      "p-3 rounded text-sm text-center font-bold tracking-wider uppercase",
                      voiceMessage.type === "success"
                        ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300"
                        : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
                    )}
                  >
                    {voiceMessage.text}
                  </div>
                )}
                <Button
                  onClick={handleSaveVoices}
                  disabled={isSavingVoices || isFetchingVoices}
                  className="w-full h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs"
                >
                  {isSavingVoices ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Save Voice Assignments
                </Button>
                <Button
                  onClick={handlePreviewS3Assignments}
                  disabled={
                    isSavingVoices || isFetchingVoices || isFetchingPreview
                  }
                  variant="outline"
                  className="w-full h-12 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#fdfbf7] dark:hover:bg-[#26211c] font-bold tracking-widest uppercase text-xs"
                >
                  {isFetchingPreview ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Eye className="w-4 h-4 mr-2" />
                  )}
                  Preview S3 Assignments
                </Button>
              </div>
            </div>
          </div>
        ) : activeTab === "sprites" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
                <h3 className="text-lg font-serif font-bold mb-2">
                  Automated Generation
                </h3>
                <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
                  Generate missing character portraits using AI. This uses the
                  book's global style prompt and character descriptions.
                </p>
                <div className="flex flex-col gap-2">
                  {isGeneratingSprites ? (
                    <Button
                      onClick={handleCancelGeneration}
                      variant="destructive"
                      className="w-full h-10 font-bold tracking-widest uppercase text-xs"
                    >
                      Halt Sprite Generation
                    </Button>
                  ) : (
                    <>
                      <Button
                        onClick={() => handlePrepareBatchGenerateSprites(false)}
                        disabled={
                          isGeneratingSprites ||
                          isPreparingSpriteBatch ||
                          !novelData
                        }
                        variant={
                          confirmBatchData?.active &&
                          confirmBatchData.type === "sprites"
                            ? "destructive"
                            : "default"
                        }
                        className={cn(
                          "w-full h-10 font-bold tracking-widest uppercase text-xs transition-colors",
                          confirmBatchData?.active &&
                            confirmBatchData.type === "sprites"
                            ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                            : "bg-[#8b7355] hover:bg-[#7a654a] text-white",
                        )}
                      >
                        {isPreparingSpriteBatch ? (
                          <Loader2 className="w-4 h-4 animate-spin mr-2" />
                        ) : (
                          <Sparkles className="w-4 h-4 mr-2" />
                        )}
                        {isPreparingSpriteBatch
                          ? "Checking Portraits..."
                          : confirmBatchData?.active &&
                              confirmBatchData.type === "sprites"
                            ? `Confirm (${confirmBatchData.count})`
                            : "Generate Missing"}
                      </Button>
                      <Button
                        onClick={() => handlePrepareBatchGenerateSprites(true)}
                        disabled={
                          isGeneratingSprites ||
                          isPreparingSpriteBatch ||
                          !novelData
                        }
                        variant="outline"
                        className="w-full h-10 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#f5f0e5] dark:hover:bg-[#2a231d] font-bold tracking-widest uppercase text-xs"
                      >
                        <RefreshCw className="w-4 h-4 mr-2" />
                        Generate All (Overwrite)
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
                <h3 className="text-lg font-serif font-bold mb-2">
                  Manual Upload
                </h3>
                <p className="text-sm text-gray-500 dark:text-[#a89b8b] mb-6 italic">
                  Add manual character portraits from files
                </p>
                <input
                  type="file"
                  id="sprite-upload"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, "sprite")}
                  accept="image/png"
                />
                <label
                  htmlFor="sprite-upload"
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "w-full border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white rounded-none cursor-pointer h-10 px-6",
                    isUploading && "opacity-50 pointer-events-none",
                  )}
                >
                  {isUploading ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Upload className="w-4 h-4 mr-2" />
                  )}
                  Upload Sprite
                </label>
              </div>
            </div>

            {spriteResults.length > 0 && (
              <div className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23]">
                <div className="px-4 py-2 bg-[#f5f0e5] dark:bg-[#141210] border-b border-[#d4c5b0] dark:border-[#352c23] text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Sprite Generation Logs
                </div>
                <div className="p-4 space-y-1 max-h-[200px] overflow-y-auto font-mono text-[10px]">
                  {spriteResults.map((res) => (
                    <div
                      key={res.key}
                      className="flex items-center justify-between py-0.5 border-b border-gray-50 dark:border-[#26201a] last:border-0"
                    >
                      <span className="text-gray-600 dark:text-[#cfc3b3] truncate mr-4">
                        {res.key}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {res.status === "pending" && (
                          <span className="text-blue-500 animate-pulse">
                            GENERATING...
                          </span>
                        )}
                        {res.status === "success" && (
                          <span className="text-green-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" />{" "}
                            {res.message || "SUCCESS"}
                          </span>
                        )}
                        {res.status === "skipped" && (
                          <span className="text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-1 opacity-60">
                            EXISTS
                          </span>
                        )}
                        {res.status === "error" && (
                          <span className="text-red-500 dark:text-red-400">ERROR</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] overflow-hidden flex flex-col min-h-0">
              <div className="px-4 py-3 bg-[#f5f0e5] dark:bg-[#141210] border-b border-[#d4c5b0] dark:border-[#352c23]">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Character Portfolios ({sprites.length})
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                {isFetchingSprites ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] gap-2">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="text-sm italic">
                      Scanning character vault...
                    </p>
                  </div>
                ) : sprites.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] opacity-60">
                    <Users className="w-12 h-12 mb-2" />
                    <p className="text-sm italic">
                      No character sprites found.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {sprites.map((sprite) => {
                      const charId =
                        sprite.key.split("/").pop()?.replace(".png", "") || "";
                      const charName =
                        novelData?.characters[charId]?.name ||
                        charId.charAt(0).toUpperCase() + charId.slice(1);

                      return (
                        <div
                          key={sprite.key}
                          className="group relative aspect-[3/4] bg-gray-100 dark:bg-[#2a231d] border border-[#d4c5b0] dark:border-[#352c23] overflow-hidden cursor-pointer"
                          onClick={() =>
                            setLightboxImage(appendCacheBuster(sprite.url, assetVersion))
                          }
                        >
                          <CachedAsset
                            src={appendCacheBuster(sprite.url, assetVersion)}
                            alt={charName}
                            className="w-full h-full object-contain p-2 hover:scale-105 transition-transform duration-500"
                            refreshKey={assetVersion}
                            store="sprites"
                          />
                          <div className="absolute inset-0 bg-black/20 sm:bg-black/40 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex flex-col items-end justify-start p-2 gap-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleViewMetadata(sprite.key);
                              }}
                              className="bg-blue-500 text-white p-2 sm:p-1.5 hover:bg-blue-600 shadow-lg"
                              title="View AI Prompt"
                            >
                              <Terminal className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAsset(sprite.key);
                              }}
                              className="bg-red-600 text-white p-2 sm:p-1.5 hover:bg-red-700 shadow-lg"
                              title="Delete Sprite"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white p-2">
                            <p className="text-[10px] font-bold uppercase tracking-widest truncate">
                              {charName}
                            </p>
                            <p className="text-[8px] opacity-60 font-mono truncate">
                              {charId}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === "thematic" ? (
          <ThematicGalleryTab
            novels={novels}
            currentNovelId={novelId}
            assetVersion={assetVersion}
            onSelectNovel={(targetNovelId) => {
              setNovelId(targetNovelId);
              setActiveTab("browse");
            }}
          />
        ) : activeTab === "export" ? (
          <div className="flex-1 flex flex-col space-y-6">
            {/* Book Summary Banner */}
            {(() => {
              const currentNovelMeta =
                novels.find((n) => n.id === novelId) || novelData?.metadata;
              const resolvedCover = currentNovelMeta
                ? resolveCoverImage(currentNovelMeta, novelId)
                : "";
              const genreText = Array.isArray(currentNovelMeta?.genre)
                ? currentNovelMeta?.genre.join(" · ")
                : currentNovelMeta?.genre || "";

              return (
                <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col md:flex-row gap-4 sm:gap-6 shadow-sm">
                  <div className="relative w-24 sm:w-28 aspect-[2/3] rounded overflow-hidden shadow-md border border-[#d4c5b0] dark:border-[#352c23] bg-black/10 shrink-0 mx-auto md:mx-0">
                    {resolvedCover ? (
                      <CachedAsset
                        src={resolvedCover}
                        alt={currentNovelMeta?.title || novelId}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = `https://picsum.photos/seed/${novelId}/400/600?sepia`;
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-gray-400 dark:text-[#8c7f70]">
                        No Cover
                      </div>
                    )}
                    <div className="absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/35 via-white/15 to-transparent pointer-events-none" />
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="px-2 py-0.5 text-[10px] font-sans font-bold uppercase tracking-wider bg-[#e8dec9] dark:bg-[#141210] text-[#5c4d3c] dark:text-[#cfc3b3] rounded">
                          {assetFilter === "unabridged"
                            ? "Unabridged Edition"
                            : "Abridged Edition"}
                        </span>
                        {currentNovelMeta?.year && (
                          <span className="text-xs text-gray-500 dark:text-[#a89b8b] font-sans">
                            {currentNovelMeta.year}
                          </span>
                        )}
                        {genreText && (
                          <span className="text-xs text-gray-500 dark:text-[#a89b8b] font-sans truncate">
                            · {genreText}
                          </span>
                        )}
                      </div>
                      <h3 className="text-xl font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                        {currentNovelMeta?.title || novelId}
                      </h3>
                      {currentNovelMeta?.author && (
                        <p className="text-sm text-[#6b5d4e] dark:text-[#b8aa99] italic font-serif mt-0.5">
                          by {currentNovelMeta.author}
                        </p>
                      )}
                      {currentNovelMeta?.description && (
                        <p className="text-xs text-gray-600 dark:text-[#cfc3b3] mt-2.5 line-clamp-2 leading-relaxed">
                          {currentNovelMeta.description}
                        </p>
                      )}
                    </div>

                    {novelData ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#ece5d8] dark:border-[#2e261f]">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                            Chapters
                          </div>
                          <div className="text-base font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                            {epubSummaryStats.chaptersCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                            Scenes
                          </div>
                          <div className="text-base font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                            {epubSummaryStats.scenesCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                            Passages
                          </div>
                          <div className="text-base font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                            {epubSummaryStats.passagesCount.toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                            Words
                          </div>
                          <div className="text-base font-serif font-bold text-[#2c241a] dark:text-[#f5efe6]">
                            ~{epubSummaryStats.wordCount.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 pt-4 border-t border-[#ece5d8] dark:border-[#2e261f] flex items-center gap-2 text-xs text-gray-500 dark:text-[#a89b8b]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                        Loading edition manuscript...
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* EPUB Configuration Options */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Book Matter & Artwork
                </h4>

                <div className="space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={epubOptions.includeCover}
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includeCover: e.target.checked,
                        }))
                      }
                      disabled={isExportingEpub}
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Embed Cover Image
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Include the novel cover art as EPUB cover metadata and opening page.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={epubOptions.includeTitlePage}
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includeTitlePage: e.target.checked,
                        }))
                      }
                      disabled={isExportingEpub}
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Include Title Page & Synopsis
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Opening front-matter page with edition badge, author, and book summary.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={epubOptions.includeDramatisPersonae}
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includeDramatisPersonae: e.target.checked,
                        }))
                      }
                      disabled={isExportingEpub}
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Include Dramatis Personae ({epubSummaryStats.charactersCount} characters)
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Dedicated cast chapter listing character descriptions, roles, and relationships.
                      </div>
                    </div>
                  </label>

                  <label
                    className={cn(
                      "flex items-start gap-3 pl-6 select-none",
                      epubOptions.includeDramatisPersonae
                        ? "cursor-pointer"
                        : "opacity-50 cursor-not-allowed",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={
                        epubOptions.includeDramatisPersonae &&
                        epubOptions.includeCharacterPortraits
                      }
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includeCharacterPortraits: e.target.checked,
                        }))
                      }
                      disabled={
                        isExportingEpub || !epubOptions.includeDramatisPersonae
                      }
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Embed Character Portraits
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Attach generated character sprites next to each character entry.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={epubOptions.includeSceneImages}
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includeSceneImages: e.target.checked,
                        }))
                      }
                      disabled={isExportingEpub}
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Embed Scene Illustrations
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Include resolved S3 and fallback artwork at the opening of each scene.
                      </div>
                    </div>
                  </label>

                  <label
                    className={cn(
                      "flex items-start gap-3 pl-6 select-none",
                      epubOptions.includeSceneImages
                        ? "cursor-pointer"
                        : "opacity-50 cursor-not-allowed",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={
                        epubOptions.includeSceneImages &&
                        epubOptions.includePageImages
                      }
                      onChange={(e) =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          includePageImages: e.target.checked,
                        }))
                      }
                      disabled={
                        isExportingEpub || !epubOptions.includeSceneImages
                      }
                      className="mt-0.5 rounded border-[#d4c5b0] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#2c241a] dark:text-[#f5efe6]">
                        Include Per-Passage Illustrations
                      </div>
                      <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                        Embed unique passage-level images where assigned (increases EPUB file size).
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              <div className="bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
                    <Layers className="w-4 h-4" />
                    Typography & Dialogue Style
                  </h4>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={isExportingEpub}
                      onClick={() =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          dialogueFormat: "editorial",
                        }))
                      }
                      className={cn(
                        "w-full p-3.5 text-left rounded border transition-colors",
                        epubOptions.dialogueFormat === "editorial"
                          ? "bg-[#fdfbf7] dark:bg-[#211c18] border-[#8b7355] dark:border-[#a88b67] ring-1 ring-[#8b7355]"
                          : "bg-white dark:bg-[#191613] border-[#e6dfd3] dark:border-[#352c23] hover:bg-[#faf6ef] dark:hover:bg-[#26211c]",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#2c241a] dark:text-[#f5efe6]">
                          Editorial Script Layout
                        </span>
                        {epubOptions.dialogueFormat === "editorial" && (
                          <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-[#a89b8b] mt-1 leading-relaxed">
                        Center-aligns scenes, artwork, uppercase speaker headings, spoken lines, and italicized narrative blocks—ideal for dialogue-rich adaptations.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isExportingEpub}
                      onClick={() =>
                        setEpubOptions((prev) => ({
                          ...prev,
                          dialogueFormat: "prose",
                        }))
                      }
                      className={cn(
                        "w-full p-3.5 text-left rounded border transition-colors",
                        epubOptions.dialogueFormat === "prose"
                          ? "bg-[#fdfbf7] dark:bg-[#211c18] border-[#8b7355] dark:border-[#a88b67] ring-1 ring-[#8b7355]"
                          : "bg-white dark:bg-[#191613] border-[#e6dfd3] dark:border-[#352c23] hover:bg-[#faf6ef] dark:hover:bg-[#26211c]",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#2c241a] dark:text-[#f5efe6]">
                          Classic Book Prose
                        </span>
                        {epubOptions.dialogueFormat === "prose" && (
                          <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-[#a89b8b] mt-1 leading-relaxed">
                        Formats passages with traditional indented book paragraphs and inline speaker prefixes for Kindle & Apple Books flow.
                      </p>
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t border-[#ece5d8] dark:border-[#2e261f] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-[#a89b8b]">
                    <span>Loaded background assets: {assets.length}</span>
                    <span>Character sprites: {sprites.length}</span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <Button
                      onClick={handleExportEpub}
                      disabled={
                        !novelData ||
                        isExportingEpub ||
                        epubSummaryStats.chaptersCount === 0
                      }
                      className="w-full sm:flex-1 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs h-11 flex items-center justify-center gap-2"
                    >
                      {isExportingEpub ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Building EPUB...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>Export EPUB ({assetFilter})</span>
                        </>
                      )}
                    </Button>

                    {isExportingEpub && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleCancelEpubExport}
                        className="w-full sm:w-auto h-11 px-4 border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 font-bold tracking-widest uppercase text-xs"
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Export Progress Bar */}
            {isExportingEpub && epubProgress && (
              <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-5 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  <span>
                    {epubProgress.phase}
                    {epubProgress.detail ? ` — ${epubProgress.detail}` : ""}
                  </span>
                  <span>{epubProgress.percent}%</span>
                </div>
                <div className="w-full h-2 bg-[#ebe5d9] dark:bg-[#2a231d] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#8b7355] transition-all duration-300"
                    style={{ width: `${epubProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Export Error Banner */}
            {epubError && (
              <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 p-4 rounded-lg flex items-start gap-3 text-red-800 dark:text-red-300">
                <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <div className="font-bold">EPUB Export Failed</div>
                  <div className="text-xs text-red-700 dark:text-red-300 mt-0.5">{epubError}</div>
                </div>
              </div>
            )}

            {/* Export Success & Download Card */}
            {lastEpubExport && !isExportingEpub && (
              <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 p-5 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-950/60 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
                    <CheckCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-serif font-bold text-emerald-900 dark:text-emerald-200">
                      EPUB Ready: {lastEpubExport.result.filename}
                    </h4>
                    <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
                      {(lastEpubExport.result.sizeBytes / (1024 * 1024)).toFixed(2)} MB ·{" "}
                      {lastEpubExport.result.chaptersCount} chapters ·{" "}
                      {lastEpubExport.result.scenesCount} scenes ·{" "}
                      {lastEpubExport.result.passagesCount.toLocaleString()} passages ·{" "}
                      {lastEpubExport.result.embeddedImagesCount} embedded images
                      {lastEpubExport.result.skippedImagesCount > 0
                        ? ` (${lastEpubExport.result.skippedImagesCount} unavailable images skipped)`
                        : ""}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={() =>
                    triggerEpubDownload(
                      lastEpubExport.url,
                      lastEpubExport.result.filename,
                    )
                  }
                  className="w-full sm:w-auto bg-emerald-700 hover:bg-emerald-800 text-white font-bold tracking-widest uppercase text-xs h-10 px-5 shrink-0 flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download Again
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            {/* Prompt Scope Switch */}
            <div className="flex border-b border-gray-100 dark:border-[#2e261f] overflow-x-auto">
              <button
                onClick={() => setPromptScope("global")}
                className={cn(
                  "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
                  promptScope === "global"
                    ? "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
                    : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
                )}
              >
                Global Style (Novel-Wide)
              </button>
              <button
                onClick={() => setPromptScope("scene")}
                className={cn(
                  "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
                  promptScope === "scene"
                    ? "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
                    : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
                )}
              >
                Scene Specific Overrides
              </button>
            </div>

            <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex-1 flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <h3 className="text-lg font-serif font-bold">
                  {promptScope === "global"
                    ? "Style Prompt Override"
                    : "Scene Prompt Override"}
                </h3>
                {promptScope === "scene" && novelData && (
                  <select
                    value={selectedSceneId}
                    onChange={(e) => setSelectedSceneId(e.target.value)}
                    className="w-full sm:w-auto p-2 sm:p-1.5 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-bold outline-none ring-[#8b7355] focus:ring-1 sm:max-w-[200px]"
                  >
                    {novelData.chapters.map((ch) => (
                      <optgroup key={ch.id} label={ch.title} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                        {ch.scenes.map((s) => (
                          <option key={s.id} value={s.id} className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">
                            {s.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
              </div>

              <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
                {promptScope === "global"
                  ? "Define the global visual style for this novel. This prompt will be appended to every scene generation to maintain aesthetic consistency."
                  : "Define a specific prompt override for this scene. If set, this will be used INSTEAD of the global style prompt for this specific scene."}
              </p>

              {promptScope === "scene" && selectedSceneData && (
                <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-white dark:bg-[#191613] border border-[#d4c5b0] dark:border-[#352c23] rounded">
                  <div className="space-y-4">
                    <div
                      className="aspect-video bg-gray-100 dark:bg-[#2a231d] border border-[#d4c5b0] dark:border-[#352c23] overflow-hidden relative cursor-pointer group"
                      onClick={() =>
                        promptBackgroundUrl &&
                        setLightboxImage(
                          appendCacheBuster(promptBackgroundUrl, assetVersion),
                        )
                      }
                    >
                      {promptBackgroundUrl ? (
                        <CachedAsset
                          key={`${selectedSceneData.id}-${promptBackgroundUrl}-${assetVersion}`}
                          src={appendCacheBuster(
                            promptBackgroundUrl,
                            assetVersion,
                          )}
                          alt="Current Background"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          refreshKey={assetVersion}
                          store="backgrounds"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-400 dark:text-[#8c7f70]">
                          <ImageIcon className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                        <Plus className="w-8 h-8 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                      <div className="absolute top-2 left-2 px-2 py-1 bg-black/60 text-white text-[10px] font-bold uppercase tracking-widest">
                        Current Background
                      </div>
                    </div>

                    <div className="space-y-1">
                      <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                        Scene Context
                      </h4>
                      <p className="text-xs text-gray-600 dark:text-[#cfc3b3] italic line-clamp-3">
                        "
                        {selectedSceneData.dialogue[0]?.text ||
                          "No dialogue description available."}
                        "
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
                        <AlertCircle className="w-3 h-3" />
                        Prompt Precedence
                      </h4>
                      <div className="space-y-2 text-[11px] font-mono">
                        <div
                          className={cn(
                            "flex items-center gap-2 p-1.5 rounded",
                            currentPrompt
                              ? "bg-green-50 dark:bg-emerald-950/40 text-green-800 dark:text-emerald-300 border border-green-100 dark:border-emerald-900/50"
                              : "bg-gray-50 dark:bg-[#211c18] text-gray-400 dark:text-[#8c7f70]",
                          )}
                        >
                          <div
                            className={cn(
                              "w-2 h-2 rounded-full",
                              currentPrompt ? "bg-green-500" : "bg-gray-300 dark:bg-[#3a3128]",
                            )}
                          />
                          <span>
                            Scene Specific Override{" "}
                            {currentPrompt ? "(ACTIVE)" : "(EMPTY)"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 p-1.5 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-100 dark:border-blue-900/50 rounded">
                          <div className="w-2 h-2 rounded-full bg-blue-500" />
                          <span>Global Style Prompt (FALLBACK)</span>
                        </div>
                        <div className="flex items-center gap-2 p-1.5 bg-gray-50 dark:bg-[#211c18] text-gray-600 dark:text-[#cfc3b3] border border-gray-100 dark:border-[#2e261f] rounded">
                          <div className="w-2 h-2 rounded-full bg-gray-400 dark:bg-[#52463a]" />
                          <span>Novel Default Metadata (LAST RESORT)</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-50 dark:border-[#26201a]">
                      <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                        Location:{" "}
                        {(selectedSceneData.background.includes("/api/s3/")
                          ? selectedSceneData.background
                              .split("%2F")
                              .pop()
                              ?.replace(".png", "")
                          : selectedSceneData.background
                        )?.replace(/_/g, " ")}
                      </p>
                      <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                        Chapter: {selectedSceneData.chapterTitle}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex-1 flex flex-col gap-4">
                <div className="relative flex-1">
                  {isFetchingPrompt && (
                    <div className="absolute inset-0 bg-white/50 dark:bg-[#211c18]/70 z-10 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                    </div>
                  )}
                  <textarea
                    value={currentPrompt}
                    onChange={(e) => setCurrentPrompt(e.target.value)}
                    placeholder="Enter style instructions (e.g. realistic, watercolor, cinematic lighting...)"
                    className="w-full h-full min-h-[180px] sm:min-h-[220px] p-4 border border-[#d4c5b0] dark:border-[#352c23] rounded bg-white dark:bg-[#191613] font-mono text-sm resize-none focus:ring-1 focus:ring-[#8b7355] outline-none transition-all"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  {promptMessage && (
                    <div
                      className={cn(
                        "p-3 rounded text-sm text-center font-bold tracking-wider uppercase",
                        promptMessage.type === "success"
                          ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300"
                          : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
                      )}
                    >
                      {promptMessage.text}
                    </div>
                  )}
                  <Button
                    onClick={handleSavePrompt}
                    disabled={
                      isSavingPrompt ||
                      isFetchingPrompt ||
                      (promptScope === "scene" && !selectedSceneId)
                    }
                    className="bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs h-12"
                  >
                    {isSavingPrompt ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <Save className="w-4 h-4 mr-2" />
                    )}
                    Save {promptScope === "global" ? "Global" : "Scene"} Prompt
                  </Button>
                </div>
              </div>

              <div className="mt-6 p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/50 rounded text-xs text-amber-800 dark:text-amber-300 leading-relaxed italic">
                <strong>Note:</strong>{" "}
                {promptScope === "global"
                  ? "Changes to the style prompt will affect all future 'Regenerate' and 'Batch Generation' actions for this novel."
                  : "Scene overrides take high precedence. They are useful for scenes that require a drastically different visual mood than the rest of the book."}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Background Assignment Modal */}
      <AnimatePresence>
        {assigningTo && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={cn(
                "fixed inset-0 z-[300] flex items-center justify-center modal-safe-backdrop bg-black/80 backdrop-blur-sm",
                maximizedSubModals.assignBg && "modal-maximized-backdrop",
              )}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={cn(
                  "bg-white dark:bg-[#191613] w-full max-w-4xl max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(85vh,var(--modal-safe-max-h))] flex flex-col shadow-2xl overflow-hidden rounded-lg border border-[#d4c5b0] dark:border-[#352c23]",
                  maximizedSubModals.assignBg && "modal-maximized-panel",
                )}
              >
                <div className="p-3 sm:p-4 border-b border-[#d4c5b0] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#fdfbf7] dark:bg-[#211c18]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 bg-[#8b7355] text-white flex items-center justify-center rounded shrink-0">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-lg sm:text-xl font-serif font-bold text-[#2c241a] dark:text-[#f5efe6] truncate">
                        Assign Background Asset
                      </h2>
                      <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold truncate">
                        Target:{" "}
                        {assigningTo.type === "page"
                          ? `${assigningTo.scene?.title} / Page ${assigningTo.pIdx}`
                          : assigningTo.type === "scene"
                            ? `Scene: ${assigningTo.scene?.title}`
                            : assigningTo.type === "chapter"
                              ? `Chapter ${(assigningTo.chapterIdx || 0) + 1} Default`
                              : assigningTo.type === "category"
                                ? `Category: ${assigningTo.category}`
                                : "General"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <ModalMaximizeButton
                      isMaximized={Boolean(maximizedSubModals.assignBg)}
                      onToggle={() => toggleSubModalMaximize("assignBg")}
                      className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                    />
                    <button
                      onClick={() => setAssigningTo(null)}
                      className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 sm:p-6 custom-scrollbar bg-[#faf7f2] dark:bg-[#211c18]">
                  {assets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center p-12 sm:p-24 text-gray-400 dark:text-[#8c7f70] text-center">
                      <ImageIcon className="w-16 h-16 mb-4 opacity-20" />
                      <p className="italic text-sm">
                        No custom assets found. Upload or generate some in the
                        "Backgrounds" tab first.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-6">
                      {assets.map((asset) => (
                        <div
                          key={asset.key}
                          className="group relative aspect-video bg-gray-100 dark:bg-[#2a231d] border-2 border-transparent hover:border-[#8b7355] overflow-hidden cursor-pointer transition-all shadow-md hover:shadow-xl"
                          onClick={() => handleAssignBackground(asset.url)}
                        >
                          <img
                            src={appendCacheBuster(asset.url, assetVersion)}
                            alt={asset.key}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-[#8b7355]/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <div className="bg-white dark:bg-[#191613] text-[#8b7355] dark:text-[#d4b88c] px-4 py-2 text-[10px] font-bold uppercase tracking-widest shadow-2xl transform translate-y-2 group-hover:translate-y-0 transition-transform">
                              Select This Asset
                            </div>
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 bg-black/60 backdrop-blur-sm p-2 group-hover:bg-black/80 transition-colors">
                            <p
                              className="text-[10px] text-white truncate font-mono tracking-tighter"
                              title={decodeURIComponent(
                                asset.key.split("/").pop() || "",
                              )}
                            >
                              {decodeURIComponent(
                                asset.key.split("/").pop() || "",
                              ).replace(/\.(png|jpg|jpeg|webp)$/i, "")}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-3 sm:p-4 border-t border-[#d4c5b0] dark:border-[#352c23] flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2.5 bg-white dark:bg-[#191613]">
                  <span className="text-[11px] text-gray-500 dark:text-[#a89b8b] italic">
                    Showing {assets.length} available assets for this novel.
                  </span>
                  <Button
                    onClick={() => setAssigningTo(null)}
                    variant="outline"
                    className="w-full sm:w-auto border-[#d4c5b0] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px] h-10 px-8"
                  >
                    Cancel
                  </Button>
                </div>
              </motion.div>
            </motion.div>
        )}
      </AnimatePresence>

      {/* Batch Portrait Generation Confirmation Modal */}
      <AnimatePresence>
        {spriteBatchConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSpriteBatchConfirm(null)}
            className="fixed inset-0 z-[400] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-5 sm:p-8"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={cn(
                  "w-12 h-12 rounded-full flex items-center justify-center mb-6",
                  spriteBatchConfirm.overwrite
                    ? "bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400"
                    : spriteBatchConfirm.count === 0
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400"
                      : "bg-[#f5f0e5] dark:bg-[#141210] text-[#8b7355] dark:text-[#d4b88c]",
                )}
              >
                {spriteBatchConfirm.count === 0 ? (
                  <CheckCircle className="w-6 h-6" />
                ) : spriteBatchConfirm.overwrite ? (
                  <AlertCircle className="w-6 h-6" />
                ) : (
                  <Sparkles className="w-6 h-6" />
                )}
              </div>

              <h3 className="text-xl font-serif font-bold text-[#2c241a] dark:text-[#f5efe6] mb-2">
                {spriteBatchConfirm.overwrite
                  ? "Regenerate All Portraits"
                  : spriteBatchConfirm.count === 0
                    ? "All Portraits Exist"
                    : "Confirm Portrait Generation"}
              </h3>

              <p className="text-base font-semibold text-[#2c241a] dark:text-[#f5efe6] mb-3 tabular-nums">
                {spriteBatchConfirm.count === 0
                  ? `0 portraits will be generated.`
                  : `${spriteBatchConfirm.count} ${spriteBatchConfirm.count === 1 ? "portrait" : "portraits"} will be generated${spriteBatchConfirm.total > 0 ? ` (${spriteBatchConfirm.total} total characters)` : ""}.`}
              </p>

              <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-4 leading-relaxed">
                {spriteBatchConfirm.overwrite
                  ? "All existing character portraits for this novel will be regenerated and overwritten using your current style prompt. This cannot be undone."
                  : spriteBatchConfirm.count === 0
                    ? `All ${spriteBatchConfirm.total} character portraits for this novel are already generated.`
                    : "Only missing character portraits will be generated using your current style prompt."}
              </p>

              {spriteBatchConfirm.targetNames.length > 0 && (
                <div className="mb-6 bg-[#fdfbf7] dark:bg-[#211c18] border border-[#e6dfd3] dark:border-[#352c23] p-3 text-xs text-[#5c4d3c] dark:text-[#cfc3b3] leading-relaxed">
                  <span className="font-semibold text-[#2c241a] dark:text-[#f5efe6]">
                    Characters:{" "}
                  </span>
                  {spriteBatchConfirm.targetNames.slice(0, 8).join(", ")}
                  {spriteBatchConfirm.targetNames.length > 8 &&
                    `, and ${spriteBatchConfirm.targetNames.length - 8} more`}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:gap-3">
                <Button
                  onClick={() => setSpriteBatchConfirm(null)}
                  variant="outline"
                  className="w-full sm:flex-1 h-11 sm:h-12 border-[#d4c5b0] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px]"
                >
                  {spriteBatchConfirm.count === 0 ? "Close" : "Cancel"}
                </Button>
                {spriteBatchConfirm.count > 0 && (
                  <Button
                    onClick={() => {
                      const shouldOverwrite = spriteBatchConfirm.overwrite;
                      setSpriteBatchConfirm(null);
                      handleBatchGenerateSprites(shouldOverwrite);
                    }}
                    className="w-full sm:flex-1 h-11 sm:h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold uppercase tracking-widest text-[10px] tabular-nums"
                  >
                    {spriteBatchConfirm.overwrite
                      ? `Confirm & Overwrite (${spriteBatchConfirm.count})`
                      : `Start Generation (${spriteBatchConfirm.count})`}
                  </Button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Metadata Detail Overlay */}
      <AnimatePresence>
        {metadataViewKey && (
          <motion.div
            initial={{ opacity: 0, y: 100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 100 }}
            className="fixed bottom-0 left-0 right-0 z-[200] bg-white dark:bg-[#191613] border-t border-[#d4c5b0] dark:border-[#352c23] shadow-[0_-10px_30px_rgba(0,0,0,0.1)] p-4 sm:p-6 max-h-[85dvh] overflow-y-auto"
          >
            <div className="max-w-4xl mx-auto flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded flex items-center justify-center shrink-0">
                    <Terminal className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                      AI Generation Metadata
                    </h4>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] font-mono break-all sm:truncate sm:max-w-[400px]">
                      {metadataViewKey}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setMetadataViewKey(null);
                    setSelectedAssetMetadata(null);
                  }}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-[#fdfbf7] dark:bg-[#211c18] border border-[#d4c5b0] dark:border-[#352c23] p-4 rounded min-h-[100px] relative">
                {isFetchingMetadata ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-[#191613]/75">
                    <Loader2 className="w-6 h-6 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                  </div>
                ) : selectedAssetMetadata ? (
                  <div className="space-y-4">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                        AI Prompt
                      </span>
                      <p className="text-sm font-serif leading-relaxed text-[#4a3f35] dark:text-[#dfd5c6] italic">
                        "{selectedAssetMetadata.prompt}"
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-4 sm:gap-10">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                          Generated At
                        </span>
                        <span className="text-xs font-mono">
                          {new Date(
                            selectedAssetMetadata.generatedAt,
                          ).toLocaleString()}
                        </span>
                      </div>
                      {selectedAssetMetadata.charId && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                            Character ID
                          </span>
                          <span className="text-xs font-mono">
                            {selectedAssetMetadata.charId}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-4 text-gray-400 dark:text-[#8c7f70] italic">
                    <AlertCircle className="w-8 h-8 mb-2 opacity-20" />
                    <p className="text-sm">
                      No recorded metadata found for this asset.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Lightbox */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/95 flex items-center justify-center modal-safe-backdrop cursor-zoom-out"
            onClick={() => setLightboxImage(null)}
          >
            <motion.button
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="absolute top-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))] right-[max(0.75rem,calc(env(safe-area-inset-right)+0.5rem))] sm:top-[max(1.5rem,calc(env(safe-area-inset-top)+0.5rem))] sm:right-[max(1.5rem,calc(env(safe-area-inset-right)+0.5rem))] z-10 text-white bg-white/10 hover:bg-white/20 p-2 rounded-full transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              onClick={() => setLightboxImage(null)}
            >
              <X className="w-6 h-6" />
            </motion.button>
            <CachedAsset
              src={lightboxImage}
              alt="Full Preview"
              className="max-w-full max-h-full object-contain shadow-2xl"
              refreshKey={assetVersion}
              onClick={(e) => e.stopPropagation()}
              store={
                lightboxImage?.includes("/sprites/") ? "sprites" : "backgrounds"
              }
            />
          </motion.div>
        )}

        {isS3PreviewOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[400] bg-black/60 flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.s3Preview && "modal-maximized-backdrop",
            )}
            onClick={() => setIsS3PreviewOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={cn(
                "bg-white dark:bg-[#191613] rounded-lg shadow-2xl w-full max-w-4xl max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(80vh,var(--modal-safe-max-h))] flex flex-col overflow-hidden",
                maximizedSubModals.s3Preview && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b flex items-center justify-between bg-gray-50 dark:bg-[#211c18]">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="w-5 h-5 text-[#8b7355] dark:text-[#d4b88c] shrink-0" />
                  <h3 className="font-bold text-[#8b7355] dark:text-[#d4b88c] uppercase tracking-wider text-xs sm:text-sm truncate">
                    S3 Voice Assignments JSON
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.s3Preview)}
                    onToggle={() => toggleSubModalMaximize("s3Preview")}
                    className="rounded-full min-h-[44px] min-w-[44px] hover:bg-gray-200/70 dark:hover:bg-white/10 text-gray-600 dark:text-[#bfb3a2]"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsS3PreviewOpen(false)}
                    className="rounded-full min-h-[44px] min-w-[44px]"
                  >
                    <X className="w-5 h-5" />
                  </Button>
                </div>
              </div>
              <div className="flex-1 overflow-auto p-3 sm:p-6 bg-slate-900">
                <pre className="text-emerald-400 font-mono text-xs whitespace-pre-wrap break-words">
                  {s3PreviewContent}
                </pre>
              </div>
              <div className="p-3 sm:p-4 border-t bg-gray-50 dark:bg-[#211c18] flex flex-col sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob([s3PreviewContent], {
                      type: "application/json",
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "voice_assignments.json";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="w-full sm:w-auto h-10 sm:h-9 text-xs font-bold uppercase tracking-widest border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c]"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download JSON
                </Button>
                <Button
                  size="sm"
                  onClick={() => setIsS3PreviewOpen(false)}
                  className="w-full sm:w-auto h-10 sm:h-9 bg-[#8b7355] hover:bg-[#725e46] text-xs font-bold uppercase tracking-widest"
                >
                  Close
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Voice Design Modal */}
        {isVoiceDesignOpen && voiceDesignChar && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.voiceDesign && "modal-maximized-backdrop",
            )}
            onClick={() => setIsVoiceDesignOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className={cn(
                "bg-white dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-2xl w-full flex flex-col max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(90vh,var(--modal-safe-max-h))] overflow-hidden",
                maximizedSubModals.voiceDesign && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b border-[#d4c5b0] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#fdfbf7] dark:bg-[#211c18]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-purple-600 text-white flex items-center justify-center rounded shrink-0">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-serif font-bold text-[#2c241a] dark:text-[#f5efe6] truncate">
                      Create Voice for {voiceDesignChar.name}
                    </h2>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold">
                      ElevenLabs Voice Design
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.voiceDesign)}
                    onToggle={() => toggleSubModalMaximize("voiceDesign")}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                  />
                  <button
                    onClick={() => setIsVoiceDesignOpen(false)}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar bg-white dark:bg-[#191613]">
                <div className="space-y-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                      Voice Description
                    </label>
                    <textarea
                      value={voiceDesignParams.description}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          description: e.target.value,
                        }))
                      }
                      placeholder="Describe how the voice should sound... (e.g. A deep, dramatic narrator with a gravelly British accent. At least 20 characters.)"
                      className="w-full h-32 p-3 text-sm border border-[#d4c5b0] dark:border-[#352c23] rounded focus:ring-1 focus:ring-[#8b7355] outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Gender
                      </label>
                      <select
                        value={voiceDesignParams.gender}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            gender: e.target.value as any,
                          }))
                        }
                        className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded text-sm outline-none bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option value="male" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Male</option>
                        <option value="female" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Female</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Age
                      </label>
                      <select
                        value={voiceDesignParams.age}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            age: e.target.value as any,
                          }))
                        }
                        className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded text-sm outline-none bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option value="young" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Young</option>
                        <option value="middle_aged" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Middle Aged</option>
                        <option value="old" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Old</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Accent
                      </label>
                      <select
                        value={voiceDesignParams.accent}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            accent: e.target.value,
                          }))
                        }
                        className="w-full p-2 border border-[#d4c5b0] dark:border-[#352c23] rounded text-sm outline-none bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option value="american" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">American</option>
                        <option value="british" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">British</option>
                        <option value="african" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">African</option>
                        <option value="australian" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Australian</option>
                        <option value="indian" className="bg-white dark:bg-[#191613] text-[#2c241a] dark:text-[#f5efe6]">Indian</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Accent Strength (
                        {voiceDesignParams.accentStrength.toFixed(1)})
                      </label>
                      <input
                        type="range"
                        min="0.3"
                        max="2.0"
                        step="0.1"
                        value={voiceDesignParams.accentStrength}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            accentStrength: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#8b7355]"
                      />
                    </div>
                  </div>
                </div>

                {voiceDesignError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 rounded-lg text-xs text-red-700 dark:text-red-300 font-medium">
                    {voiceDesignError}
                  </div>
                )}

                {voicePreviewUrl && (
                  <div className="p-4 bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900/50 rounded-lg space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-purple-600 text-white rounded-full flex items-center justify-center">
                          <Volume2 className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-bold text-purple-700 dark:text-purple-300 uppercase tracking-wider">
                          Preview Ready
                        </span>
                      </div>
                      <Button
                        onClick={() => playAudio(voicePreviewUrl)}
                        variant="ghost"
                        size="sm"
                        className="text-purple-600 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-950/60"
                      >
                        Play Again
                      </Button>
                    </div>
                    {voicePreviewOptions.length > 1 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {voicePreviewOptions.map((opt, idx) => {
                          const isSelected = lastPreviewId === opt.previewId;
                          return (
                            <Button
                              key={opt.previewId}
                              type="button"
                              size="sm"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() => {
                                setLastPreviewId(opt.previewId);
                                setVoicePreviewUrl(opt.base64Data);
                                void playAudio(opt.base64Data);
                              }}
                              className={
                                isSelected
                                  ? "h-7 px-2.5 text-xs bg-purple-600 hover:bg-purple-700 text-white"
                                  : "h-7 px-2.5 text-xs border-purple-200 dark:border-purple-800/50 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-950/60"
                              }
                            >
                              Option {idx + 1}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 sm:p-6 border-t border-[#d4c5b0] dark:border-[#352c23] bg-[#fdfbf7] dark:bg-[#211c18] flex flex-col gap-3">
                <Button
                  onClick={handleGenerateVoiceDesignPreview}
                  disabled={
                    isGeneratingVoicePreview ||
                    isCreatingVoice ||
                    !voiceDesignParams.description
                  }
                  className="w-full h-12 bg-purple-600 hover:bg-purple-700 text-white font-bold tracking-widest uppercase text-xs"
                >
                  {isGeneratingVoicePreview ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {voicePreviewUrl ? "Regenerate Preview" : "Generate Preview"}
                </Button>

                <div className="flex gap-3">
                  <Button
                    onClick={() => setIsVoiceDesignOpen(false)}
                    variant="outline"
                    className="flex-1 h-12 border-[#d4c5b0] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleSaveVoiceDesign}
                    disabled={!lastPreviewId || isCreatingVoice}
                    className="flex-1 h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold uppercase tracking-widest text-[10px]"
                  >
                    {isCreatingVoice ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <CheckCircle className="w-4 h-4 mr-2" />
                    )}
                    Use This Voice
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Search ElevenLabs Voice Library Modal */}
        {isSearchVoiceOpen && searchVoiceChar && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.searchVoice && "modal-maximized-backdrop",
            )}
            onClick={() => setIsSearchVoiceOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className={cn(
                "bg-white dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-2xl w-full flex flex-col max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(90vh,var(--modal-safe-max-h))] overflow-hidden",
                maximizedSubModals.searchVoice && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b border-[#d4c5b0] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#fdfbf7] dark:bg-[#211c18]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-[#8b7355] text-white flex items-center justify-center rounded shrink-0">
                    <Search className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-serif font-bold text-[#2c241a] dark:text-[#f5efe6] truncate">
                      Search Voice for {searchVoiceChar.name}
                    </h2>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold">
                      ElevenLabs Voice Library
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.searchVoice)}
                    onToggle={() => toggleSubModalMaximize("searchVoice")}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                  />
                  <button
                    onClick={() => setIsSearchVoiceOpen(false)}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-[#2e2620] rounded-full transition-colors cursor-pointer shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                  </button>
                </div>
              </div>

              <SearchVoiceLibraryPanel
                character={searchVoiceChar}
                currentVoiceId={voiceMappings[searchVoiceChar.id] || ""}
                existingVoiceIds={
                  new Set(availableVoices.map((v: any) => v.voice_id))
                }
                isDarkMode={isDarkMode}
                onRefreshVoices={onRefreshVoices}
                onAssignVoice={(newVoiceId, voiceName) => {
                  setVoiceMappings((prev) => ({
                    ...prev,
                    [searchVoiceChar.id]: newVoiceId,
                  }));
                  setVoiceNameMappings((prev) => ({
                    ...prev,
                    [searchVoiceChar.id]: voiceName,
                  }));
                  setVoiceMessage({
                    type: "success",
                    text: `Assigned "${voiceName}" from Voice Library to ${searchVoiceChar.name}!`,
                  });
                  setIsSearchVoiceOpen(false);
                }}
                onCancel={() => setIsSearchVoiceOpen(false)}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <PreviewAllVoicesModal
        isOpen={isPreviewAllVoicesOpen}
        onClose={() => setIsPreviewAllVoicesOpen(false)}
        assetFilter={assetFilter}
        elevenLabsVoices={availableVoices}
        isFetchingVoices={isFetchingVoices}
        onRefreshVoices={onRefreshVoices}
        isDarkMode={isDarkMode}
      />
    </Card>
  );
}
