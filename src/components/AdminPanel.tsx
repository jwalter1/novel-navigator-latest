import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { shouldAutoFocusDropdownInput } from "../lib/platform";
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
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pin,
  BarChart3,
  FilePenLine,
  Bug,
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
import { DEFAULT_NARRATOR_VOICE } from "../data/voiceAssignments";
import { type SearchVoiceCharacterInfo } from "./SearchVoiceLibraryPanel";
import { assignBestElevenLabsVoicesForNovel } from "../lib/voiceMatcher";

import { ThematicGalleryTab } from "./ThematicGalleryTab";
import { ApiCostDashboard } from "./ApiCostDashboard";
import { CentralErrorRepositoryDashboard } from "./CentralErrorRepositoryDashboard";
import { useModalMaximizeMap } from "./ModalMaximizeButton";
import { appendCacheBuster, cleanS3AssetUrl } from "./admin/adminAssetUtils";
import { AdminVoicesTab } from "./admin/AdminVoicesTab";
import { AdminSpritesTab } from "./admin/AdminSpritesTab";
import { AdminExportTab } from "./admin/AdminExportTab";
import { AdminPromptsTab } from "./admin/AdminPromptsTab";
import { AdminOverlayModals } from "./admin/AdminOverlayModals";
import {
  AdminSearchableSelect,
  type SearchableSelectOption,
} from "./admin/AdminSearchableSelect";
import {
  AdminBookMetadataTab,
  type BookMetadataUpdatePayload,
} from "./admin/AdminBookMetadataTab";
import {
  deleteFromCache,
  saveToCache,
} from "../services/cacheService";
import {
  resolveSceneBackground,
  resolveCoverImage,
  resolveCoverThumbnail,
  applyCoverCacheVersion,
  getDeterministicSceneKey,
  getDeterministicPageKey,
  getAssignmentsKey,
  getDeterministicChapterKey,
  mergeAssignmentsForFilter,
  MergedAssignmentOverrides,
} from "../lib/resolutionUtils";
import {
  distillVisualPromptWithAI,
  resolveAssetContextFromKey,
} from "../lib/backgroundPromptUtils";
import { sanitizeVisualPrompt } from "../lib/visualPromptSanitizer";
import { CachedAsset, invalidateCachedImageUrl } from "./CachedAsset";
import { SmartBackgroundHarnessPanel } from "./SmartBackgroundHarnessPanel";
import { NOVEL_THEMES } from "../data/thematicBackgrounds";
import { loadNovelThemes } from "../lib/thematicBackgroundsLoader";
import { subscribeCatalogHydration } from "../lib/catalogDataLoader";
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
  | "details"
  | "browse"
  | "preview"
  | "prompts"
  | "sprites"
  | "voices"
  | "thematic"
  | "export"
  | "costs"
  | "errors";

type Tab = AdminTab;

interface AdminPanelProps {
  novels?: NovelMetadata[];
  user: User | null;
  assetVersion: number;
  onUpdateAssetVersion: (v: number) => void;
  onCoverUpdated?: (novelId: string, coverUrl: string) => void;
  onMetadataUpdated?: (update: BookMetadataUpdatePayload) => void;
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
  isMaximized?: boolean;
}

export function AdminPanel({
  novels = NOVELS_METADATA,
  user,
  assetVersion,
  onUpdateAssetVersion,
  onCoverUpdated,
  onMetadataUpdated,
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
  isMaximized = false,
}: AdminPanelProps) {
  const isDarkMode =
    controlledDarkMode ??
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"));
  const novelId = selectedNovelId || "animal-farm";
  const setNovelId = (id: string) => onSelectNovel(id);

  const novelTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const n of novels) {
      if (n?.id && n?.title) {
        map[n.id] = n.title;
      }
    }
    return map;
  }, [novels]);

  const isAdmin = user?.email === "jwalter1@gmail.com";

  const [internalActiveTab, setInternalActiveTab] = useState<Tab>("generate");
  const {
    maximizedMap: maximizedSubModals,
    toggleMaximize: toggleSubModalMaximize,
  } = useModalMaximizeMap([
    "assignBg",
    "s3Preview",
    "voiceDesign",
    "searchVoice",
  ] as const);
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

  // Pagination for stored assets & collapsible panels
  const [assetsPage, setAssetsPage] = useState(1);
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [generateChapterFilter, setGenerateChapterFilter] =
    useState<string>("all");
  const [isGenerationLogCollapsed, setIsGenerationLogCollapsed] =
    useState(false);
  const [isStoredAssetsCollapsed, setIsStoredAssetsCollapsed] = useState(false);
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
  const hasSelectedBookInCatalog = useMemo(
    () => novels.some((n) => n.id === novelId),
    [novels, novelId],
  );
  const loadedNovelDataKeyRef = useRef<string | null>(null);
  const lastVoicesNovelHydratedKeyRef = useRef<string | null>(null);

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
    const raf = shouldAutoFocusDropdownInput()
      ? requestAnimationFrame(() => {
          bookSearchInputRef.current?.focus();
        })
      : null;
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      if (raf !== null) cancelAnimationFrame(raf);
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

  const generationLogSummary = useMemo(() => {
    let pending = 0;
    let success = 0;
    let error = 0;
    let skipped = 0;
    for (const r of results) {
      if (r.status === "pending") pending++;
      else if (r.status === "success") success++;
      else if (r.status === "error") error++;
      else if (r.status === "skipped") skipped++;
    }
    return { pending, success, error, skipped };
  }, [results]);

  const storedAssetsChapterOptions = useMemo<SearchableSelectOption[]>(() => {
    const chapters = novelData?.chapters || [];
    return [
      {
        value: "all",
        label: "All Chapters",
        searchText: "all chapters full book entire novel",
      },
      ...chapters.map((ch, idx) => ({
        value: String(idx + 1),
        label: `Chapter ${idx + 1}${ch.title ? ` — ${ch.title}` : ""}`,
        searchText: `ch ${idx + 1} chapter ${idx + 1} ${ch.title || ""} ${ch.id}`,
      })),
    ];
  }, [novelData]);

  const previewChapterOptions = useMemo<SearchableSelectOption[]>(() => {
    const chapters = novelData?.chapters || [];
    return chapters.map((ch, idx) => ({
      value: String(idx),
      label: `CH ${ch.id}: ${ch.title}`,
      searchText: `ch ${ch.id} chapter ${idx + 1} ${ch.title || ""} ${ch.id}`,
    }));
  }, [novelData]);

  const previewSceneOptions = useMemo<SearchableSelectOption[]>(() => {
    const scenes = novelData?.chapters?.[selectedChapterIdx]?.scenes || [];
    return [
      {
        value: "-1",
        label: "Show all scenes in chapter",
        searchText: "all scenes chapter overview",
      },
      ...scenes.map((s, idx) => ({
        value: String(idx),
        label: s.title,
        group: "Specific Scene",
        searchText: `scene ${idx + 1} ${s.title || ""} ${s.id}`,
      })),
    ];
  }, [novelData, selectedChapterIdx]);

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
    const s3Path = `novels/${novelId}/pages/${assetFilter}/${pageKey}.jpg`;

    setIsGenerating(true);
    setRegeneratingKeys((prev) => ({ ...prev, [pageKey]: true }));

    try {
      const base64 = await generateImage(prompt, {});
      await uploadToS3(s3Path, base64, "image/jpeg", { archiveReason: "admin-page-generate" });

      const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
      await deleteFromCache("backgrounds", assetUrl);

      try {
        const metaKey = s3Path.replace(/\.jpg$/i, ".json");
        await uploadMetadataWithHistory(
          metaKey,
          { prompt, generatedAt: new Date().toISOString(), novelId },
          s3Path,
          { alreadyArchived: true },
        );
      } catch (e) {
        console.warn("Failed to save prompt metadata:", e);
      }

      setPanelAssignments((prev) => {
        if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) return prev;
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            pages: { ...prev.overrides.pages, [pageKey]: assetUrl },
          },
        };
      });
      onSetPageImageOverrides((prev) => ({ ...prev, [pageKey]: assetUrl }));
      try {
        await patchNovelAssignmentsJson((data) => {
          const pagesField = `pages_${assetFilter}`;
          if (!data[pagesField] || typeof data[pagesField] !== "object") data[pagesField] = {};
          data[pagesField][pageKey] = assetUrl;
        });
      } catch (ae) {
        console.warn("Failed to persist regenerated page background to assignments.json:", ae);
      }
      onUpdateAssetVersion(Date.now());
    } catch (e: any) {
      alert(
        "Failed to regenerate stage image: " + (e?.message || "Unknown error"),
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
      let data: any = {
        novelId,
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
      try {
        const res = await fetch(
          `/api/s3/get?key=${encodeURIComponent(assignmentsKey)}&t=${Date.now()}`,
        );
        if (res.ok) {
          const parsed = await res.json();
          if (parsed && typeof parsed === "object") {
            data = { ...data, ...parsed };
          }
        }
      } catch (e) {
        console.warn("Could not read existing assignments.json:", e);
      }
      data.novelId = novelId;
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

  type PreviewNavTarget = {
    chapterIdx: number;
    sceneIdx: number;
    pageIdx: number;
    sceneId: string;
  };

  const previewNavState = useMemo(() => {
    const chapters = novelData?.chapters || [];
    if (chapters.length === 0) {
      return {
        prevTarget: null as PreviewNavTarget | null,
        nextTarget: null as PreviewNavTarget | null,
        positionLabel: "",
        modeUnit: "Page" as "Page" | "Scene" | "Chapter",
      };
    }

    const curChIdx = Math.min(Math.max(selectedChapterIdx, 0), chapters.length - 1);
    const curChapter = chapters[curChIdx];
    const curScenes = curChapter?.scenes || [];

    // Chapter overview mode (all scenes in chapter)
    if (selectedSceneIdx === -1) {
      const prevCh = curChIdx > 0 ? chapters[curChIdx - 1] : null;
      const nextCh = curChIdx + 1 < chapters.length ? chapters[curChIdx + 1] : null;
      return {
        prevTarget: prevCh
          ? {
              chapterIdx: curChIdx - 1,
              sceneIdx: -1,
              pageIdx: -1,
              sceneId: prevCh.scenes?.[0]?.id || "",
            }
          : null,
        nextTarget: nextCh
          ? {
              chapterIdx: curChIdx + 1,
              sceneIdx: -1,
              pageIdx: -1,
              sceneId: nextCh.scenes?.[0]?.id || "",
            }
          : null,
        positionLabel: `Chapter ${curChIdx + 1} of ${chapters.length}`,
        modeUnit: "Chapter" as const,
      };
    }

    const curScIdx = Math.min(Math.max(selectedSceneIdx, 0), Math.max(0, curScenes.length - 1));
    const curScene = curScenes[curScIdx];

    const findAdjacentScene = (dir: -1 | 1): { chapterIdx: number; sceneIdx: number; scene: Scene } | null => {
      let c = curChIdx;
      let s = curScIdx + dir;
      while (c >= 0 && c < chapters.length) {
        const scenes = chapters[c]?.scenes || [];
        if (s >= 0 && s < scenes.length) {
          return { chapterIdx: c, sceneIdx: s, scene: scenes[s] };
        }
        c += dir;
        if (c >= 0 && c < chapters.length) {
          const nextScenes = chapters[c]?.scenes || [];
          s = dir === 1 ? 0 : nextScenes.length - 1;
        }
      }
      return null;
    };

    // Scene overview mode (all pages in scene)
    if (selectedPageIdx === -1) {
      const prevSceneInfo = findAdjacentScene(-1);
      const nextSceneInfo = findAdjacentScene(1);
      return {
        prevTarget: prevSceneInfo
          ? {
              chapterIdx: prevSceneInfo.chapterIdx,
              sceneIdx: prevSceneInfo.sceneIdx,
              pageIdx: -1,
              sceneId: prevSceneInfo.scene.id,
            }
          : null,
        nextTarget: nextSceneInfo
          ? {
              chapterIdx: nextSceneInfo.chapterIdx,
              sceneIdx: nextSceneInfo.sceneIdx,
              pageIdx: -1,
              sceneId: nextSceneInfo.scene.id,
            }
          : null,
        positionLabel: `Ch ${curChIdx + 1} · Scene ${curScIdx + 1} of ${curScenes.length}`,
        modeUnit: "Scene" as const,
      };
    }

    // Single dialogue page mode
    const dialogueLen = curScene?.dialogue?.length || 0;
    const curPgIdx = Math.min(Math.max(selectedPageIdx, 0), Math.max(0, dialogueLen - 1));

    let prevTarget: PreviewNavTarget | null = null;
    if (curPgIdx > 0 && curScene) {
      prevTarget = {
        chapterIdx: curChIdx,
        sceneIdx: curScIdx,
        pageIdx: curPgIdx - 1,
        sceneId: curScene.id,
      };
    } else {
      const prevSceneInfo = findAdjacentScene(-1);
      if (prevSceneInfo) {
        prevTarget = {
          chapterIdx: prevSceneInfo.chapterIdx,
          sceneIdx: prevSceneInfo.sceneIdx,
          pageIdx: Math.max(0, (prevSceneInfo.scene.dialogue?.length || 1) - 1),
          sceneId: prevSceneInfo.scene.id,
        };
      }
    }

    let nextTarget: PreviewNavTarget | null = null;
    if (curPgIdx + 1 < dialogueLen && curScene) {
      nextTarget = {
        chapterIdx: curChIdx,
        sceneIdx: curScIdx,
        pageIdx: curPgIdx + 1,
        sceneId: curScene.id,
      };
    } else {
      const nextSceneInfo = findAdjacentScene(1);
      if (nextSceneInfo) {
        nextTarget = {
          chapterIdx: nextSceneInfo.chapterIdx,
          sceneIdx: nextSceneInfo.sceneIdx,
          pageIdx: 0,
          sceneId: nextSceneInfo.scene.id,
        };
      }
    }

    return {
      prevTarget,
      nextTarget,
      positionLabel: `Ch ${curChIdx + 1} · Sc ${curScIdx + 1}/${curScenes.length} · Page ${curPgIdx + 1} of ${Math.max(1, dialogueLen)}`,
      modeUnit: "Page" as const,
    };
  }, [novelData, selectedChapterIdx, selectedSceneIdx, selectedPageIdx]);

  const applyPreviewNavTarget = useCallback((target: PreviewNavTarget | null) => {
    if (!target) return;
    setSelectedChapterIdx(target.chapterIdx);
    setSelectedSceneIdx(target.sceneIdx);
    setSelectedPageIdx(target.pageIdx);
    if (target.sceneId) {
      setSelectedSceneId(target.sceneId);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "preview" || lightboxImage || assigningTo) return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (e.key === "ArrowLeft" && previewNavState.prevTarget) {
        e.preventDefault();
        applyPreviewNavTarget(previewNavState.prevTarget);
      } else if (e.key === "ArrowRight" && previewNavState.nextTarget) {
        e.preventDefault();
        applyPreviewNavTarget(previewNavState.nextTarget);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab,
    lightboxImage,
    assigningTo,
    previewNavState.prevTarget,
    previewNavState.nextTarget,
    applyPreviewNavTarget,
  ]);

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
        const filename = key.split("/").pop()?.replace(/\.(jpg|jpeg)$/i, "") || "";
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
    // Match "cX" preceded by a boundary (start, slash, dash, underscore) and followed by one (dash, dot, underscore).
    // This allows c1.jpg, chapters/abridged/c1.jpg, novel-c1-s0-0.jpg, etc.
    const regex = new RegExp(`(^|[-_/])c${chapterFilter}([-._])`);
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

      // Filter only JPEG images and exclude archive namespace, history backups, and internal layer cutouts
      const filteredItems = items.filter(
        (item) =>
          item.key.toLowerCase().endsWith(".jpg") &&
          (item.key.toLowerCase().includes("/sprites/") ||
            item.key.toLowerCase().includes("/sprite/") ||
            item.key.toLowerCase().includes("/characters/")) &&
          !item.key.toLowerCase().includes("/_archive/") &&
          !item.key.toLowerCase().startsWith("_archive/") &&
          !item.key.includes("_layers/") &&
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

      // Filter out non-image assets, archived versions, layer cutouts, and sprites (which have their own tab)
      const imageExtensions = [".jpg", ".jpeg"];
      let filteredItems = allItems.filter(
        (item) =>
          imageExtensions.some((ext) => item.key.toLowerCase().endsWith(ext)) &&
          !item.key.toLowerCase().includes("/sprites/") &&
          !item.key.toLowerCase().includes("/characters/") &&
          !item.key.toLowerCase().includes("/_archive/") &&
          !item.key.toLowerCase().startsWith("_archive/") &&
          !item.key.includes("_layers/") &&
          !item.key.includes("_history") &&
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

  const [themesHydrationVersion, setThemesHydrationVersion] = useState(0);

  useEffect(() => {
    const unsub = subscribeCatalogHydration(() => {
      setThemesHydrationVersion((v) => v + 1);
    });
    void loadNovelThemes().catch(() => {});
    return unsub;
  }, []);

  const themeFallbackKeys = useMemo(() => {
    const theme = NOVEL_THEMES[novelId];
    return theme ? Object.keys(theme) : ["default"];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novelId, themesHydrationVersion]);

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
        (key) => !existingKeys.has(`backgrounds/fallbacks/${novelId}/${key}.jpg`),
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
    const requestKey = `${novelId}:${assetFilter}`;
    if (
      loadedNovelDataKeyRef.current === requestKey &&
      hasSelectedBookInCatalog
    ) {
      return;
    }
    let active = true;
    const loadData = async () => {
      setNovelData(null);
      setChapterFilter("all");
      setGenerateChapterFilter("all");
      const data = await getNovelData(novelId, assetFilter);
      if (!active) return;
      setNovelData(data);
      if (data) {
        loadedNovelDataKeyRef.current = requestKey;
      } else {
        loadedNovelDataKeyRef.current = null;
      }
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
  }, [novelId, assetFilter, hasSelectedBookInCatalog]);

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
        // Fill any unassigned voices from characters.json
        Object.keys(novelData.characters).forEach((charId) => {
          if (!mergedMappings[charId]) {
            const fallbackId = novelData.characters[charId]?.voiceId;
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

  useEffect(() => {
    if (activeTab !== "voices" || !novelData) return;
    const hydratedKey = `${novelId}:${assetVersion}`;
    if (lastVoicesNovelHydratedKeyRef.current === hydratedKey) return;
    lastVoicesNovelHydratedKeyRef.current = hydratedKey;
    void fetchVoices();
  }, [activeTab, novelData, novelId, assetVersion, fetchVoices]);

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
    const defaultVoiceId =
      charId === "narrator"
        ? DEFAULT_NARRATOR_VOICE.voiceId
        : novelData?.characters?.[charId]?.voiceId;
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

      const isSpriteKey =
        assetKey.toLowerCase().includes("/sprites/") ||
        assetKey.toLowerCase().includes("/sprite/");

      let prompt = "";

      if (isSpriteKey) {
        const charId =
          assetKey
            .split("/")
            .pop()
            ?.replace(/\.(png|jpg|jpeg|webp)$/i, "") || "";
        const char = novelData?.characters?.[charId];
        const subjectDescription =
          char?.visualDescription?.trim() ||
          `${char?.name || charId.replace(/_/g, " ")} from the novel "${novelTitle}"${char?.description ? `, ${char.description}` : ""}`;
        prompt = sanitizeVisualPrompt(
          `High-quality character portrait illustration of ${subjectDescription}. ${stylePrompt} Centered head-and-shoulders to waist literary portrait against a clean, soft neutral atmospheric backdrop, expressive face, period-authentic attire, crisp silhouette, no text, no labels, no watermarks, no borders or frames.`,
        );
      } else if (resolvedContext?.scene) {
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
          .replace(/\.(jpg|jpeg)$/i, "")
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
            ?.replace(/\.(jpg|jpeg)$/i, "")
            .replace(/_/g, " ") || "a background scene";
        prompt = `From "${novelTitle}": ${filename}. ${stylePrompt}`;
      }

      console.log(`Regenerating ${assetKey} with prompt:`, prompt);
      const base64 = await generateImage(
        prompt,
        isSpriteKey ? { aspectRatio: "3:4" } : undefined,
      );
      await uploadToS3(assetKey, base64);
      const s3Url = `/api/s3/get?key=${encodeURIComponent(assetKey)}`;

      // Patch assignments.json to ensure persistence (bootstraps with novelId if missing)
      try {
        await patchNovelAssignmentsJson((data) => {
          const filename = assetKey.split("/").pop() || "";
          const charId = filename.replace(/\.(jpg|jpeg)$/i, "");
          const lowerKey = assetKey.toLowerCase();

          if (lowerKey.includes("/sprites/")) {
            if (!data.sprites || typeof data.sprites !== "object") data.sprites = {};
            if (charId && charId !== "narrator") {
              data.sprites[charId] = s3Url;
            }
          } else if (lowerKey.includes("/chapters/")) {
            if (!data.chapters || typeof data.chapters !== "object") data.chapters = {};
            const chKey = filename.replace(/\.(jpg|jpeg)$/i, "");
            data.chapters[chKey] = s3Url;
          } else if (
            lowerKey.includes("/backgrounds/") ||
            lowerKey.includes("/scenes/")
          ) {
            if (!data.backgrounds || typeof data.backgrounds !== "object") data.backgrounds = {};
            const bgKey = filename.replace(/\.(jpg|jpeg)$/i, "");
            data.backgrounds[bgKey] = s3Url;
          }
        });
        console.log(
          `[AssetManager] Patched assignments.json for ${assetKey}`,
        );
      } catch (ae) {
        console.warn("Failed to patch assignments during regeneration:", ae);
      }

      // Clear IndexedDB cache for this asset
      const storeName = isSpriteKey ? "sprites" : "backgrounds";
      const assetUrl = `/api/s3/get?key=${encodeURIComponent(assetKey)}`;
      await deleteFromCache(storeName as any, assetUrl);

      if (isSpriteKey) {
        const charIdMatch = assetKey.split("/").pop()?.replace(/\.(jpg|jpeg)$/i, "");
        if (charIdMatch) await deleteFromCache("sprites", charIdMatch);
      }

      // Save prompt metadata
      try {
        const metaKey = assetKey.replace(/\.(jpg|jpeg)$/i, ".json");
        await uploadMetadataWithHistory(
          metaKey,
          {
            prompt,
            generatedAt: new Date().toISOString(),
            novelId,
            ...(isSpriteKey
              ? { charId: assetKey.split("/").pop()?.replace(/\.(jpg|jpeg)$/i, "") }
              : {}),
          },
          assetKey,
          { alreadyArchived: true }, // uploadToS3 already archived the overridden live image beforehand
        );
      } catch (e) {
        console.warn("Failed to save prompt metadata:", e);
      }

      // Force refresh the image in the UI by appending a cache buster or re-fetching
      onUpdateAssetVersion(Date.now());
      if (isSpriteKey) {
        await Promise.all([fetchSprites(), loadPanelAssignments()]);
      } else {
        await Promise.all([fetchAssets(), loadPanelAssignments()]);
      }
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
        const versionStamp = Date.now();
        const versionedCoverUrl = applyCoverCacheVersion(data.coverUrl, versionStamp);
        void invalidateCachedImageUrl(versionedCoverUrl);
        void invalidateCachedImageUrl(resolveCoverThumbnail(versionedCoverUrl));
        const meta = novels.find((n) => n.id === id);
        if (onCoverUpdated) {
          onCoverUpdated(id, versionedCoverUrl);
        } else {
          if (meta) meta.coverImage = versionedCoverUrl;
          onUpdateAssetVersion(versionStamp);
        }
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
            const versionedCoverUrl = applyCoverCacheVersion(d.coverUrl, Date.now());
            void invalidateCachedImageUrl(versionedCoverUrl);
            void invalidateCachedImageUrl(resolveCoverThumbnail(versionedCoverUrl));
            if (onCoverUpdated) {
              onCoverUpdated(n.id, versionedCoverUrl);
            } else {
              n.coverImage = versionedCoverUrl;
            }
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

      try {
        const { exists: jpgExists } = await checkS3Exists(jpgPath);
        if (jpgExists) {
          confirmedPaths.set(key, jpgPath);
          setResults((prev) =>
            prev.map((r) => (r.key === key ? { ...r, status: "skipped" } : r)),
          );
          continue;
        }
      } catch (error) {
        console.warn(`Existence check failed for ${key}`);
      }

      const s3Path = jpgPath;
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
            const metaKey = s3Path.replace(/\.jpg$/i, ".json");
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
        const s3Path = `novels/${novelId}/chapters/${assetFilter}/${deterministicChapterKey}.jpg`;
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

        const s3Path = `novels/${novelId}/chapters/${assetFilter}/${key}.jpg`;
        const base64 = await generateImage(prompt, { signal });
        await uploadToS3(s3Path, base64, "image/jpeg", { archiveReason: "admin-chapter-generate" });

        const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;

        try {
          const metaKey = s3Path.replace(/\.jpg$/i, ".json");
          await uploadMetadataWithHistory(
            metaKey,
            { prompt, generatedAt: new Date().toISOString(), novelId },
            s3Path,
            { alreadyArchived: true },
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
        const hasSceneSpecificImage =
          currentRes.source === "S3_ASSET_MATCH" &&
          currentRes.key === deterministicSceneKey;

        // If it was discovered via S3 match but isn't in resolvedSceneOverrides, mark it for indexing
        if (
          hasSceneSpecificImage &&
          !resolvedSceneOverrides[deterministicSceneKey]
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
      const s3Path = `novels/${novelId}/scenes/${assetFilter}/${sceneKey}.jpg`;

      while (retries > 0 && !success && !signal.aborted) {
        try {
          const base64 = await generateImage(prompt, { signal });
          await uploadToS3(s3Path, base64, "image/jpeg", { archiveReason: "admin-scene-generate" });

          // Clear cache
          const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache("backgrounds", assetUrl);

          try {
            const metaKey = s3Path.replace(/\.jpg$/i, ".json");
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
              { alreadyArchived: true },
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
      const s3Path = `novels/${novelId}/pages/${assetFilter}/${pageKey}.jpg`;

      while (retries > 0 && !success && !signal.aborted) {
        try {
          const base64 = await generateImage(prompt, { signal });
          await uploadToS3(s3Path, base64, "image/jpeg", { archiveReason: "admin-batch-page-generate" });

          // Clear cache
          const store = s3Path.includes("/sprites/")
            ? "sprites"
            : "backgrounds";
          const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
          await deleteFromCache(store, assetUrl);

          try {
            const metaKey = s3Path.replace(/\.jpg$/i, ".json");
            await uploadMetadataWithHistory(
              metaKey,
              {
                prompt,
                generatedAt: new Date().toISOString(),
                novelId,
              },
              s3Path,
              { alreadyArchived: true },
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


  const handleAssignBackground = async (assetUrl: string) => {
    if (!assigningTo || !novelId) return;
    const cleanUrl = cleanS3AssetUrl(assetUrl);

    try {
      if (
        assigningTo.type === "page" &&
        assigningTo.chapterIdx !== undefined &&
        assigningTo.sceneIdx !== undefined &&
        assigningTo.pIdx !== undefined
      ) {
        const primaryKey = getDeterministicPageKey(
          novelId,
          assigningTo.chapterIdx,
          assigningTo.sceneIdx,
          assigningTo.pIdx,
        );

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          return {
            ...prev,
            overrides: {
              ...prev.overrides,
              pages: { ...prev.overrides.pages, [primaryKey]: cleanUrl },
            },
          };
        });

        onSetPageImageOverrides((prev) => ({ ...prev, [primaryKey]: cleanUrl }));

        await patchNovelAssignmentsJson((data) => {
          const pagesField = `pages_${assetFilter}`;
          if (!data[pagesField] || typeof data[pagesField] !== "object") {
            data[pagesField] = {};
          }
          data[pagesField][primaryKey] = cleanUrl;
        });
      } else if (
        assigningTo.type === "scene" &&
        assigningTo.chapterIdx !== undefined &&
        assigningTo.sceneIdx !== undefined
      ) {
        const primaryKey = getDeterministicSceneKey(
          novelId,
          assigningTo.chapterIdx,
          assigningTo.sceneIdx,
        );

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          return {
            ...prev,
            overrides: {
              ...prev.overrides,
              scenes: { ...prev.overrides.scenes, [primaryKey]: cleanUrl },
            },
          };
        });

        onSetSceneImageOverrides((prev) => ({ ...prev, [primaryKey]: cleanUrl }));

        await patchNovelAssignmentsJson((data) => {
          const scenesField = `scenes_${assetFilter}`;
          if (!data[scenesField] || typeof data[scenesField] !== "object") {
            data[scenesField] = {};
          }
          data[scenesField][primaryKey] = cleanUrl;
        });
      } else if (
        assigningTo.type === "chapter" &&
        assigningTo.chapterIdx !== undefined
      ) {
        const chapterKey = getDeterministicChapterKey(
          novelId,
          assigningTo.chapterIdx,
        );

        setPanelAssignments((prev) => {
          if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
            return prev;
          }
          return {
            ...prev,
            overrides: {
              ...prev.overrides,
              chapters: { ...prev.overrides.chapters, [chapterKey]: cleanUrl },
            },
          };
        });

        onSetChapterImageOverrides((prev) => ({ ...prev, [chapterKey]: cleanUrl }));

        await patchNovelAssignmentsJson((data) => {
          const chaptersField = `chapters_${assetFilter}`;
          if (!data[chaptersField] || typeof data[chaptersField] !== "object") {
            data[chaptersField] = {};
          }
          data[chaptersField][chapterKey] = cleanUrl;
        });
      } else if (assigningTo.type === "category" && assigningTo.category) {
        const categoryKey =
          assigningTo.category
            .split("/")
            .pop()
            ?.replace(/\.(jpg|jpeg)$/i, "") || assigningTo.category;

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
        });
      }

      await deleteFromCache("backgrounds", cleanUrl);
      onUpdateAssetVersion(Date.now());
      setAssigningTo(null);
    } catch (error: any) {
      console.error("Failed to assign background:", error);
      alert(
        `Failed to save stage image assignment: ${error?.message || "Unknown error"}`,
      );
    }
  };

  const handleClearAssignment = async (
    _scene: Scene,
    pIdx: number,
    chapterIdx?: number,
    sceneIdx?: number,
  ) => {
    if (!novelId || chapterIdx === undefined || sceneIdx === undefined) return;
    const deterministicPageKey = getDeterministicPageKey(
      novelId,
      chapterIdx,
      sceneIdx,
      pIdx,
    );

    const existingUrl = resolvedPageOverrides[deterministicPageKey];

    setPanelAssignments((prev) => {
      if (prev.novelId !== novelId || prev.assetFilter !== assetFilter) {
        return prev;
      }
      const nextPages = { ...prev.overrides.pages };
      delete nextPages[deterministicPageKey];
      return {
        ...prev,
        overrides: { ...prev.overrides, pages: nextPages },
      };
    });

    onSetPageImageOverrides((prev) => {
      const next = { ...prev };
      delete next[deterministicPageKey];
      return next;
    });

    try {
      await patchNovelAssignmentsJson((data) => {
        const pagesField = `pages_${assetFilter}`;
        if (data.pages && typeof data.pages === "object") {
          delete data.pages[deterministicPageKey];
        }
        if (data[pagesField] && typeof data[pagesField] === "object") {
          delete data[pagesField][deterministicPageKey];
        }
      });

      if (existingUrl) {
        await deleteFromCache("backgrounds", cleanS3AssetUrl(existingUrl));
      }
      onUpdateAssetVersion(Date.now());
    } catch (error: any) {
      console.error("Failed to clear page assignment:", error);
      alert(
        `Failed to clear stage image assignment: ${error?.message || "Unknown error"}`,
      );
    }
  };

  const handleDeleteAsset = async (key: string) => {
    if (!confirm(`Are you sure you want to delete this asset?`)) return;
    try {
      console.log(`Deleting asset and associated metadata: ${key}`);
      await deleteS3Object(key);

      // Also attempt to delete metadata if it's a JPEG image
      if (/\.(jpg|jpeg)$/i.test(key)) {
        const metaKey = key.replace(/\.(jpg|jpeg)$/i, ".json");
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
        const charIdMatch = key.split("/").pop()?.replace(/\.(jpg|jpeg)$/i, "");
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
              sprites: stripDeletedUrl(prev.sprites),
            }
          : prev,
      );

      onSetPageImageOverrides(stripDeletedUrl);
      onSetSceneImageOverrides(stripDeletedUrl);
      onSetChapterImageOverrides(stripDeletedUrl);
      onSetBackgroundOverrides(stripDeletedUrl);

      try {
        const deletedSpriteCharId = isSprite
          ? key.split("/").pop()?.replace(/\.(jpg|jpeg)$/i, "") || ""
          : "";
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
          purge(data.sprites);
          if (deletedSpriteCharId && data.sprites && typeof data.sprites === "object") {
            delete data.sprites[deletedSpriteCharId];
          }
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
    const metaKey = assetKey.replace(/\.(jpg|jpeg)$/i, ".json");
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

    const characters = Object.entries(novelData.characters).filter(
      ([id]) => id && id !== "narrator",
    );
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
        ([charId]) => !existingSet.has(`novels/${novelId}/sprites/${charId}.jpg`),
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

    const characters = Object.entries(novelData.characters).filter(
      ([id]) => id && id !== "narrator",
    );
    console.log(
      `Starting batch generation for ${characters.length} non-narrator characters`,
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
        const s3Path = `novels/${novelId}/sprites/${charId}.jpg`;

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
        const prompt = sanitizeVisualPrompt(
          `High-quality character portrait illustration of ${subjectDescription}. ${bookStyle} Centered head-and-shoulders to waist literary portrait against a clean, soft neutral atmospheric backdrop, expressive face, period-authentic attire, crisp silhouette, no text, no labels, no watermarks, no borders or frames.`,
        );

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

            // Patch assignments.json in batch (bootstraps valid assignments.json with novelId if 404)
            try {
              await patchNovelAssignmentsJson((data) => {
                if (!data.sprites || typeof data.sprites !== "object") {
                  data.sprites = {};
                }
                data.sprites[charId] = s3Url;
                delete data.sprites.narrator;
              });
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
              const localImageUrl = `data:image/jpeg;base64,${base64}`;
              const spriteBlob = await fetch(localImageUrl).then((r) =>
                r.blob(),
              );
              await saveToCache("sprites", assetUrl, spriteBlob);
              await saveToCache("sprites", charId, spriteBlob);
            } catch (e) {
              console.error("Failed to caching base64 blob:", e);
            }

            try {
              const metaKey = s3Path.replace(/\.jpg$/i, ".json");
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

      await Promise.all([fetchSprites(), loadPanelAssignments()]);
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
          const safeBase = file.name
            .replace(/\.[^/.]+$/, "")
            .replace(/[^a-zA-Z0-9_-]/g, "_");
          s3Path = `novels/${novelId}/manual/${Date.now()}_${safeBase}.jpg`;
        } else {
          // For sprites, try to identify character name from filename if possible, or use a manual prefix
          const charName = file.name
            .split(".")[0]
            .replace(/[^a-zA-Z0-9]/g, "_")
            .toLowerCase();
          s3Path = `novels/${novelId}/sprites/${charName}.jpg`;
        }
        await uploadToS3(s3Path, base64);

        // Clear cache & bind uploaded sprite in assignments.json
        const assetUrl = `/api/s3/get?key=${encodeURIComponent(s3Path)}`;
        const store = type === "sprite" ? "sprites" : "backgrounds";
        await deleteFromCache(store, assetUrl);
        if (type === "sprite") {
          const charName = s3Path.split("/").pop()?.replace(/\.jpg$/i, "");
          if (charName) {
            await deleteFromCache("sprites", charName);
            if (charName !== "narrator") {
              try {
                await patchNovelAssignmentsJson((data) => {
                  if (!data.sprites || typeof data.sprites !== "object") {
                    data.sprites = {};
                  }
                  data.sprites[charName] = assetUrl;
                });
              } catch (ae) {
                console.warn(`Failed to patch assignments for uploaded sprite ${charName}:`, ae);
              }
            }
          }
        }

        if (type === "background") await fetchAssets();
        else await Promise.all([fetchSprites(), loadPanelAssignments()]);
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
      <Card
        className={cn(
          "bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] border-[#96784e] dark:border-[#352c23] flex flex-col items-center justify-center p-6 sm:p-12 text-center",
          isMaximized
            ? "w-full max-w-none mx-0 my-0 rounded-none border-0 shadow-none flex-1 min-h-0"
            : "shadow-2xl max-w-4xl mx-auto my-2 sm:my-10 min-h-[320px] sm:min-h-[400px]",
        )}
      >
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
    <Card
      className={cn(
        "bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] border-[#96784e] dark:border-[#352c23] flex flex-col overflow-hidden transition-[max-width] duration-200",
        isMaximized
          ? "w-full max-w-none mx-0 my-0 rounded-none border-0 shadow-none flex-1 min-h-0"
          : cn(
              "shadow-2xl mx-auto my-1 sm:my-6 md:my-10 min-h-[calc(100dvh-5.5rem)] sm:min-h-[600px]",
              activeTab === "costs" || activeTab === "errors" ? "max-w-6xl" : "max-w-4xl",
            ),
      )}
    >
      {/* Tab Navigation */}
      <div className="flex border-b border-[#96784e] dark:border-[#352c23] bg-[#c8af89] dark:bg-[#141210] overflow-x-auto custom-scrollbar">
        {[
          { id: "generate", label: "Assets", icon: Sparkles },
          { id: "details", label: "Book Details", icon: FilePenLine },
          { id: "browse", label: "Stage Images", icon: ImageIcon },
          { id: "preview", label: "Preview", icon: Eye },
          { id: "sprites", label: "Sprites", icon: Users },
          { id: "voices", label: "Voices", icon: Mic },
          { id: "thematic", label: "Thematic", icon: Layers },
          { id: "export", label: "Export EPUB", icon: Download },
          { id: "prompts", label: "Prompts", icon: Terminal },
          { id: "costs", label: "API Costs", icon: BarChart3 },
          { id: "errors", label: "Error Log", icon: Bug },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id as Tab)}
            className={cn(
              "flex-1 min-w-[82px] sm:min-w-[100px] px-2.5 py-3 sm:p-4 font-serif text-[10px] font-bold tracking-widest uppercase transition-colors flex flex-col items-center justify-center gap-1 whitespace-nowrap shrink-0",
              activeTab === item.id
                ? "bg-white dark:bg-[#191613] border-b-2 border-[#8b7355] dark:border-[#a88b67] text-[#21150c] dark:text-[#f5efe6]"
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
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6 sm:mb-8 pb-4 sm:pb-6 border-b border-[#b39770] dark:border-[#2e261f]">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold font-serif text-[#21150c] dark:text-[#f5efe6] flex items-center gap-2">
              {activeTab === "generate" ? (
                <Sparkles className="w-6 h-6 text-amber-500" />
              ) : activeTab === "details" ? (
                <FilePenLine className="w-6 h-6 text-[#8b7355] dark:text-[#d4b88c]" />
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
              ) : activeTab === "costs" ? (
                <BarChart3 className="w-6 h-6 text-amber-600 dark:text-[#d4b88c]" />
              ) : activeTab === "errors" ? (
                <Bug className="w-6 h-6 text-rose-600 dark:text-rose-400" />
              ) : (
                <Terminal className="w-6 h-6 text-purple-500" />
              )}
              {activeTab === "generate"
                ? "Asset Generation"
                : activeTab === "details"
                  ? "Book Details"
                  : activeTab === "browse"
                    ? "Stage Images"
                    : activeTab === "preview"
                      ? "Story Preview"
                      : activeTab === "sprites"
                        ? "Character Sprites"
                        : activeTab === "voices"
                          ? "Voice assignments"
                          : activeTab === "thematic"
                            ? "Thematic Stage Images"
                            : activeTab === "export"
                              ? "Export EPUB Book"
                              : activeTab === "costs"
                                ? "API Cost & Token Dashboard"
                                : activeTab === "errors"
                                  ? "Central Error Repository"
                                  : "AI Prompt Settings"}
            </h2>
            <p className="text-sm text-gray-500 dark:text-[#a89b8b] mt-1">
              {activeTab === "details"
                ? "Edit title, author, publication date, description, and catalog premise"
                : activeTab === "thematic"
                  ? "Browse all thematic fallback stage images ordered by latest first"
                  : activeTab === "export"
                    ? "Package chapters, artwork, and character dossiers into an EPUB e-book"
                    : activeTab === "costs"
                      ? "Track token usage, model spend, and highest-cost modules across Gemini & ElevenLabs"
                      : activeTab === "errors"
                        ? "Full-context server, AI provider, storyboard harness, and client error diagnostics for bugfixes"
                        : `Configuring assets for novel`}
            </p>
          </div>

          {activeTab !== "costs" && activeTab !== "errors" && (
          <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5 sm:gap-3">
            {activeTab !== "details" && (
              <div className="flex bg-[#e8dec9] dark:bg-[#141210] p-0.5 rounded-sm shrink-0">
                <button
                  onClick={() => setAssetFilter("abridged")}
                  className={cn(
                    "px-3 py-2 sm:py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors whitespace-nowrap shrink-0",
                    assetFilter === "abridged"
                      ? "bg-white dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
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
                      ? "bg-white dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                      : "text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-white/50 dark:hover:bg-white/10",
                  )}
                >
                  Unabridged
                </button>
              </div>
            )}
            <div ref={bookDropdownRef} className="relative flex-1 min-w-[180px] sm:flex-initial">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isBookDropdownOpen}
                aria-label="Select book"
                onClick={() => setIsBookDropdownOpen((prev) => !prev)}
                className="w-full sm:w-auto h-10 sm:h-9 sm:min-w-[220px] sm:max-w-[300px] px-3 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] text-sm font-bold outline-none hover:border-[#8b7355] focus-visible:ring-2 focus-visible:ring-[#8b7355] cursor-pointer flex items-center justify-between gap-2 transition-colors"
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
                  className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-full sm:w-80 min-w-[240px] max-w-[calc(100vw-2rem)] bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded-lg shadow-xl z-50 overflow-hidden"
                >
                  <div className="p-2 border-b border-[#ece5d8] dark:border-[#2e261f] bg-[#decaa9] dark:bg-[#211c18]">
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
                        className="w-full h-8 pl-8 pr-7 text-xs bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] placeholder:text-gray-400 dark:placeholder:text-[#786b59] border border-[#96784e] dark:border-[#352c23] rounded outline-none focus:border-[#8b7355] focus:ring-1 focus:ring-[#8b7355]"
                      />
                      {bookSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setBookSearchQuery("");
                            bookSearchInputRef.current?.focus();
                          }}
                          className="absolute right-2 text-gray-400 dark:text-[#8c7f70] hover:text-[#2d1f13] dark:hover:text-white cursor-pointer"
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
                          className="text-xs font-medium text-[#8b7355] dark:text-[#d4b88c] hover:text-[#2d1f13] dark:hover:text-white underline cursor-pointer"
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
                                ? "bg-[#f5efe4] dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6]"
                                : isHighlighted
                                  ? "bg-[#faf6ee] dark:bg-[#26211c] text-[#21150c] dark:text-[#f5efe6]"
                                  : "bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] hover:bg-[#faf6ee] dark:hover:bg-[#26211c]",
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

                  <div className="px-3 py-1.5 border-t border-[#ece5d8] dark:border-[#2e261f] bg-[#decaa9] dark:bg-[#211c18] flex items-center justify-between text-[11px] text-[#7a6b59] dark:text-[#a89b8b] tabular-nums">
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
                className="h-10 w-10 sm:h-9 sm:w-9 border-[#96784e] dark:border-[#352c23] shrink-0"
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
          )}
        </div>


        {activeTab === "generate" ? (
          <div className="space-y-6">
            {/* Novel Book Cover Card */}
            {(() => {
              const currentNovel = novels.find((n) => n.id === novelId);
              const isCustomCover = currentNovel?.coverImage?.includes("covers%2F") || currentNovel?.coverImage?.includes("/covers/");
              return (
                <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#f5e8d3] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col md:flex-row items-center gap-4 sm:gap-6 shadow-sm">
                  <div className="relative w-28 sm:w-32 aspect-[2/3] rounded-md overflow-hidden shadow-lg border border-[#96784e] dark:border-[#352c23] bg-black/10 shrink-0">
                    {currentNovel ? (
                      <CachedAsset
                        src={resolveCoverImage(currentNovel, novelId)}
                        alt={currentNovel.title}
                        refreshKey={assetVersion}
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
                      <h3 className="text-lg font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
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
                        className="w-full sm:w-auto h-11 sm:h-10 px-4 border-[#96784e] dark:border-[#352c23] text-[#21150c] dark:text-[#f5efe6] hover:bg-[#e3d4bb] dark:hover:bg-[#2a231d] font-bold tracking-widest uppercase text-xs flex items-center justify-center gap-2"
                      >
                        <Download className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                        <span>Export EPUB</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#f5e8d3] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
              <h3 className="text-lg font-serif font-bold mb-2">
                Populate Fallback Assets
              </h3>
              <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
                This process will generate AI-driven thematic stage image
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
              <div
                className={cn(
                  "overflow-hidden flex flex-col bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded-none",
                  isGenerationLogCollapsed ? "shrink-0" : "flex-1",
                )}
              >
                <button
                  type="button"
                  onClick={() => setIsGenerationLogCollapsed((prev) => !prev)}
                  aria-expanded={!isGenerationLogCollapsed}
                  className={cn(
                    "w-full px-4 py-2.5 bg-[#c8af89] dark:bg-[#141210] flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#bfa37b] dark:hover:bg-[#1b1714] transition-colors",
                    !isGenerationLogCollapsed &&
                      "border-b border-[#96784e] dark:border-[#352c23]",
                  )}
                >
                  <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#2a1c0e] dark:text-[#f5efe6]">
                    {isGenerationLogCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    )}
                    Generation Status Log ({results.length})
                  </span>
                  <div className="flex items-center gap-2 text-[10px] font-mono">
                    {generationLogSummary.pending > 0 && (
                      <span className="text-blue-700 dark:text-blue-400 font-semibold animate-pulse">
                        {generationLogSummary.pending} running
                      </span>
                    )}
                    {generationLogSummary.success > 0 && (
                      <span className="text-green-800 dark:text-emerald-400 font-semibold">
                        {generationLogSummary.success} done
                      </span>
                    )}
                    {generationLogSummary.skipped > 0 && (
                      <span className="text-[#5c4327] dark:text-[#d4b88c]">
                        {generationLogSummary.skipped} skipped
                      </span>
                    )}
                    {generationLogSummary.error > 0 && (
                      <span className="text-red-700 dark:text-red-400 font-semibold">
                        {generationLogSummary.error} error
                      </span>
                    )}
                    <span className="text-[#4a3928] dark:text-[#b5a795] uppercase tracking-wider font-sans font-bold">
                      {isGenerationLogCollapsed ? "Expand" : "Collapse"}
                    </span>
                  </div>
                </button>
                {!isGenerationLogCollapsed && (
                  <div className="p-4 space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar font-mono text-[11px]">
                    {results.map((res) => (
                      <div
                        key={res.key}
                        className="flex items-center justify-between py-1 border-b border-[#b89d76] dark:border-[#26201a] last:border-0"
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
                )}
              </div>
            )}
          </div>
        ) : activeTab === "browse" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-y-auto custom-scrollbar min-h-0">
            <SmartBackgroundHarnessPanel
              novelId={novelId}
              novelMetadata={novels.find((n) => n.id === novelId)}
              allNovels={novels}
              novelData={novelData}
              assetFilter={assetFilter}
              generateChapterFilter={generateChapterFilter}
              onChangeGenerateChapterFilter={(val) => {
                setGenerateChapterFilter(val);
                setChapterFilter(val);
                setAssetsPage(1);
                setConfirmBatchData(null);
                if (!isGenerating) {
                  setResults([]);
                }
              }}
              overwriteBatchExisting={overwriteBatchExisting}
              onChangeOverwriteBatchExisting={(val) => {
                setOverwriteBatchExisting(val);
                setConfirmBatchData(null);
              }}
              isParentGenerating={isGenerating}
              onParentCancelGeneration={handleCancelGeneration}
              getAllNovelAssets={getAllNovelAssets}
              resolvedPageOverrides={resolvedPageOverrides}
              onPersistPageBindings={async (bindings) => {
                if (!bindings || Object.keys(bindings).length === 0) return;
                setPanelAssignments((prev) =>
                  prev.novelId === novelId && prev.assetFilter === assetFilter
                    ? {
                        ...prev,
                        overrides: {
                          ...prev.overrides,
                          pages: {
                            ...prev.overrides.pages,
                            ...bindings,
                          },
                        },
                      }
                    : prev,
                );
                onSetPageImageOverrides((prev) => ({ ...prev, ...bindings }));
                const filterKey =
                  assetFilter === "unabridged"
                    ? "pages_unabridged"
                    : "pages_abridged";
                await patchNovelAssignmentsJson((data) => {
                  data.pages = { ...(data.pages || {}), ...bindings };
                  data[filterKey] = { ...(data[filterKey] || {}), ...bindings };
                });
              }}
              onCompleteGeneration={async () => {
                onUpdateAssetVersion(Date.now());
                await fetchAssets();
                await loadPanelAssignments();
              }}
              confirmBatchData={confirmBatchData}
              onGenerateAllChapters={handleGenerateAllChapters}
              onGenerateAllScenes={handleGenerateAllScenes}
              onGenerateAllPages={handleGenerateAllPages}
            />

            {results.length > 0 && (
              <div
                className={cn(
                  "overflow-hidden flex flex-col bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded-none shrink-0",
                  !isGenerationLogCollapsed && "max-h-[300px]",
                )}
              >
                <button
                  type="button"
                  onClick={() => setIsGenerationLogCollapsed((prev) => !prev)}
                  aria-expanded={!isGenerationLogCollapsed}
                  className={cn(
                    "w-full px-4 py-2.5 bg-[#c8af89] dark:bg-[#141210] flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#bfa37b] dark:hover:bg-[#1b1714] transition-colors",
                    !isGenerationLogCollapsed &&
                      "border-b border-[#96784e] dark:border-[#352c23]",
                  )}
                >
                  <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#2a1c0e] dark:text-[#f5efe6]">
                    {isGenerationLogCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    )}
                    Generation Status Log ({results.length})
                  </span>
                  <div className="flex items-center gap-2 text-[10px] font-mono">
                    {generationLogSummary.pending > 0 && (
                      <span className="text-blue-700 dark:text-blue-400 font-semibold animate-pulse">
                        {generationLogSummary.pending} running
                      </span>
                    )}
                    {generationLogSummary.success > 0 && (
                      <span className="text-green-800 dark:text-emerald-400 font-semibold">
                        {generationLogSummary.success} done
                      </span>
                    )}
                    {generationLogSummary.skipped > 0 && (
                      <span className="text-[#5c4327] dark:text-[#d4b88c]">
                        {generationLogSummary.skipped} skipped
                      </span>
                    )}
                    {generationLogSummary.error > 0 && (
                      <span className="text-red-700 dark:text-red-400 font-semibold">
                        {generationLogSummary.error} error
                      </span>
                    )}
                    <span className="text-[#4a3928] dark:text-[#b5a795] uppercase tracking-wider font-sans font-bold">
                      {isGenerationLogCollapsed ? "Expand" : "Collapse"}
                    </span>
                  </div>
                </button>
                {!isGenerationLogCollapsed && (
                  <div className="p-4 space-y-2 max-h-[260px] overflow-y-auto custom-scrollbar font-mono text-[11px]">
                    {results.map((res) => (
                      <div
                        key={res.key}
                        className="flex items-center justify-between py-1 border-b border-[#b89d76] dark:border-[#26201a] last:border-0"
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
                )}
              </div>
            )}

            <div
              className={cn(
                "bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] overflow-hidden flex flex-col",
                isStoredAssetsCollapsed ? "shrink-0" : "flex-1 min-h-[280px]",
              )}
            >
              <div
                className={cn(
                  "px-3 sm:px-4 py-3 bg-[#c8af89] dark:bg-[#141210] flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3",
                  !isStoredAssetsCollapsed &&
                    "border-b border-[#96784e] dark:border-[#352c23]",
                )}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsStoredAssetsCollapsed((prev) => !prev)}
                    aria-expanded={!isStoredAssetsCollapsed}
                    className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#2a1c0e] dark:text-[#f5efe6] hover:text-black dark:hover:text-white cursor-pointer transition-colors"
                  >
                    {isStoredAssetsCollapsed ? (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      Stored Assets (
                      {displayedAssets.length === assets.length
                        ? assets.length
                        : `${displayedAssets.length}/${assets.length}`}
                      )
                    </span>
                  </button>
                  <div className="flex items-center gap-2 bg-[#f6efe2] dark:bg-[#241e19] border border-[#8b7355]/60 dark:border-[#524536] px-2.5 py-1">
                    <label
                      htmlFor="stored-assets-chapter-filter"
                      className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] shrink-0"
                    >
                      Chapter:
                    </label>
                    <AdminSearchableSelect
                      id="stored-assets-chapter-filter"
                      value={chapterFilter}
                      options={storedAssetsChapterOptions}
                      onChange={(val) => {
                        setChapterFilter(val);
                        if (!isGenerating) {
                          setGenerateChapterFilter(val);
                          setConfirmBatchData(null);
                        }
                        setAssetsPage(1);
                      }}
                      searchPlaceholder="Search chapters..."
                      ariaLabel="Filter stored assets by chapter"
                      emptyText="No matching chapters."
                      className="w-[180px] sm:w-[220px]"
                      menuMinWidth={260}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex bg-[#f6efe2] dark:bg-[#241e19] border border-[#8b7355]/50 dark:border-[#524536] px-2.5 py-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] self-center">
                      Viewing:{" "}
                      {assetFilter === "abridged" ? "Abridged" : "Unabridged"}
                    </span>
                  </div>
                  <Button
                    onClick={handleRefreshTab}
                    disabled={isFetching}
                    variant="outline"
                    size="sm"
                    aria-label="Refresh stored assets"
                    className="bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#3a2714] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white rounded-none h-8 w-8 p-0"
                  >
                    <RefreshCw
                      className={cn(
                        "w-3.5 h-3.5",
                        isFetching && "animate-spin",
                      )}
                    />
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setIsStoredAssetsCollapsed((prev) => !prev)}
                    variant="outline"
                    size="sm"
                    aria-label={
                      isStoredAssetsCollapsed
                        ? "Expand stored assets"
                        : "Collapse stored assets"
                    }
                    className="bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#3a2714] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white rounded-none h-8 px-2.5 text-[10px] font-bold uppercase tracking-wider"
                  >
                    {isStoredAssetsCollapsed ? "Expand" : "Collapse"}
                  </Button>
                </div>
              </div>

              {!isStoredAssetsCollapsed && (
              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                {isFetching ? (
                  <div className="h-full flex flex-col items-center justify-center text-[#4a3928] dark:text-[#b5a795] gap-2">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="text-sm italic">Loading cloud assets...</p>
                  </div>
                ) : displayedAssets.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-[#4a3928] dark:text-[#b5a795]">
                    <ImageIcon className="w-12 h-12 mb-2 opacity-75" />
                    <p className="text-sm italic">
                      No custom assets found for this criteria.
                    </p>
                  </div>
                ) : (
                  <>
                    <div
                      className={cn(
                        "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 mb-4",
                        isMaximized && "lg:grid-cols-4 xl:grid-cols-5",
                      )}
                    >
                      {displayedAssets
                        .slice(
                          (assetsPage - 1) * ASSETS_PER_PAGE,
                          assetsPage * ASSETS_PER_PAGE,
                        )
                        .map((asset) => (
                          <div
                            key={asset.key}
                            className="group relative aspect-video bg-[#c8af89] dark:bg-[#2a231d] border border-[#96784e] dark:border-[#352c23] overflow-hidden cursor-pointer"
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
                      <div className="flex items-center justify-between mt-4 py-2 border-t border-[#96784e] dark:border-[#352c23]">
                        <Button
                          onClick={() =>
                            setAssetsPage((p) => Math.max(1, p - 1))
                          }
                          disabled={assetsPage === 1}
                          variant="outline"
                          size="sm"
                          className="bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#3a2714] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white rounded-none disabled:opacity-50"
                        >
                          Previous
                        </Button>
                        <span className="text-xs text-[#3a2714] dark:text-[#f0dfc6] font-bold">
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
                          className="bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#3a2714] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white rounded-none disabled:opacity-50"
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
              )}
            </div>
          </div>
        ) : activeTab === "preview" ? (
          <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
            {/* Story Context Selectors */}
            <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4">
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
                  <AdminSearchableSelect
                    value={String(selectedChapterIdx)}
                    options={previewChapterOptions}
                    onChange={(val) => {
                      const idx = parseInt(val, 10);
                      setSelectedChapterIdx(idx);
                      setSelectedSceneIdx(0);
                      setSelectedPageIdx(0);
                      const firstScene = novelData?.chapters?.[idx]?.scenes?.[0];
                      setSelectedSceneId(firstScene?.id || "");
                    }}
                    placeholder="Select chapter..."
                    searchPlaceholder="Search chapters..."
                    ariaLabel="Select preview chapter"
                    emptyText="No matching chapters."
                    triggerClassName="p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613]"
                    menuMinWidth={260}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block">
                    Scene
                  </label>
                  <AdminSearchableSelect
                    value={String(selectedSceneIdx)}
                    options={previewSceneOptions}
                    onChange={(val) => {
                      const idx = parseInt(val, 10);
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
                    placeholder="Select scene..."
                    searchPlaceholder="Search scenes..."
                    ariaLabel="Select preview scene"
                    emptyText="No matching scenes."
                    triggerClassName="p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613]"
                    menuMinWidth={260}
                  />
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
                    className="w-full p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-bold outline-none ring-[#8b7355] focus:ring-1 disabled:opacity-50"
                  >
                    <option value="-1" className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]">Show all pages in scene</option>
                    <optgroup label="Specific Dialogue Page" className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]">
                      {selectedSceneIdx !== -1 &&
                        novelData?.chapters?.[selectedChapterIdx]?.scenes?.[
                          selectedSceneIdx
                        ]?.dialogue.map((d, idx) => (
                          <option key={idx} value={idx} className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]">
                            Page {idx}: {d.text.substring(0, 30)}...
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              {/* Story Preview Back / Forward Navigation Bar */}
              <div className="mt-3 pt-3 border-t border-[#96784e]/50 dark:border-[#352c23] flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!previewNavState.prevTarget}
                  onClick={() => applyPreviewNavTarget(previewNavState.prevTarget)}
                  title={`Previous ${previewNavState.modeUnit} (Left Arrow)`}
                  className="rounded-none cursor-pointer h-8 px-3 bg-[#f6efe2] dark:bg-[#191613] border-[#96784e] dark:border-[#524536] text-[#21150c] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white text-[11px] font-bold uppercase tracking-wider disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                  Back
                </Button>

                <div className="text-[11px] font-mono font-bold text-[#4a341c] dark:text-[#e6d7c3] text-center truncate">
                  {previewNavState.positionLabel}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!previewNavState.nextTarget}
                  onClick={() => applyPreviewNavTarget(previewNavState.nextTarget)}
                  title={`Next ${previewNavState.modeUnit} (Right Arrow)`}
                  className="rounded-none cursor-pointer h-8 px-3 bg-[#f6efe2] dark:bg-[#191613] border-[#96784e] dark:border-[#524536] text-[#21150c] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white text-[11px] font-bold uppercase tracking-wider disabled:opacity-40"
                >
                  Forward
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>

            {novelData &&
            (selectedPageIdx === -1 || selectedSceneIdx === -1) ? (
              <div className="flex-1 overflow-y-auto bg-[#decaa9] dark:bg-[#211c18] p-3 sm:p-6 custom-scrollbar border border-[#96784e] dark:border-[#352c23]">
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
                            <h4 className="text-sm font-serif font-bold uppercase tracking-widest text-[#21150c] dark:text-[#f5efe6] min-w-0">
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
                                  className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-2.5 sm:p-2 flex flex-col sm:flex-row gap-3 sm:gap-4 sm:items-center hover:bg-[#fffcf7] dark:hover:bg-[#26211c] transition-colors shadow-sm"
                                >
                                  <div
                                    className="w-full sm:w-24 aspect-video bg-[#c8af89] dark:bg-[#2a231d] rounded border border-[#96784e] dark:border-[#352c23] shrink-0 overflow-hidden relative cursor-pointer group"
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
                                        alt="Stage Image"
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
                                      <span className="text-[9px] font-bold text-[#8b7355] dark:text-[#d4b88c] border border-[#96784e] dark:border-[#352c23] px-1.5 py-0.5 rounded uppercase">
                                        Page {pIdx}
                                      </span>
                                      <div className="text-[9px] uppercase tracking-widest flex items-center gap-1.5 flex-wrap min-w-0">
                                        <span className="opacity-40 font-bold">
                                          Source:
                                        </span>
                                        {pageBgResult.key && (
                                          <span className="font-mono text-[#8b7355] dark:text-[#d4b88c] bg-[#d4bc97] dark:bg-[#211c18] px-1.5 py-0.5 rounded border border-[#e8dfd0] dark:border-[#352c23] normal-case break-all">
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
                                        <span className="text-[10px] font-bold text-[#21150c] dark:text-[#f5efe6] shrink-0 font-serif border-r border-[#96784e] dark:border-[#352c23] pr-2">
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
                const detSceneKey = getDeterministicSceneKey(
                  novelId,
                  selectedChapterIdx,
                  selectedSceneIdx,
                );
                const detChapterKey = getDeterministicChapterKey(
                  novelId,
                  selectedChapterIdx,
                );
                const hasSinglePageOverride = Boolean(
                  resolvedPageOverrides[detPageKey],
                );
                const isPageMatchActive =
                  activeBackgroundResult.key === detPageKey;
                const isSceneMatchActive =
                  !isPageMatchActive &&
                  activeBackgroundResult.key === detSceneKey;
                const isChapterMatchActive =
                  !isPageMatchActive &&
                  !isSceneMatchActive &&
                  activeBackgroundResult.key === detChapterKey;
                const isFallbackActive =
                  !isPageMatchActive &&
                  !isSceneMatchActive &&
                  !isChapterMatchActive &&
                  Boolean(activeBackgroundUrl);

                return (
                <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-4 flex flex-col md:flex-row gap-6">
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
                              className="text-[10px] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest flex items-center gap-1 hover:underline shadow-sm px-2 py-1 bg-[#decaa9] dark:bg-[#191613] border border-[#a4875e] dark:border-[#352c23] rounded"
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
                      className="aspect-video bg-[#c8af89] dark:bg-[#2a231d] border border-dashed border-[#96784e] dark:border-[#352c23] flex items-center justify-center overflow-hidden relative cursor-pointer group"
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
                      <div className="p-3 bg-[#d7c09c] dark:bg-[#211c18] border border-[#b39770] dark:border-[#2e261f] italic text-sm text-gray-600 dark:text-[#cfc3b3] leading-relaxed min-h-[60px]">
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
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isPageMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-[#d7c09c] dark:bg-[#211c18] border-[#b39770] dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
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
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isSceneMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-[#d7c09c] dark:bg-[#211c18] border-[#b39770] dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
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
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isChapterMatchActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-[#d7c09c] dark:bg-[#211c18] border-[#b39770] dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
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
                          className={`flex items-center justify-between gap-2 p-2 rounded border ${isFallbackActive ? "bg-green-50 dark:bg-emerald-950/40 border-green-200 dark:border-emerald-800/50 text-green-800 dark:text-emerald-300" : "bg-[#d7c09c] dark:bg-[#211c18] border-[#b39770] dark:border-[#2e261f] text-gray-400 dark:text-[#8c7f70]"}`}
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
          <AdminVoicesTab
            novelId={novelId}
            novelData={novelData}
            assetVersion={assetVersion}
            availableVoices={availableVoices}
            isFetchingVoices={isFetchingVoices}
            voiceSearchQuery={voiceSearchQuery}
            setVoiceSearchQuery={setVoiceSearchQuery}
            voiceMappings={voiceMappings}
            setVoiceMappings={setVoiceMappings}
            voiceNameMappings={voiceNameMappings}
            isTestingVoice={isTestingVoice}
            brokenAvatarKeys={brokenAvatarKeys}
            setBrokenAvatarKeys={setBrokenAvatarKeys}
            hoveredVoiceCharacter={hoveredVoiceCharacter}
            setHoveredVoiceCharacter={setHoveredVoiceCharacter}
            voiceMessage={voiceMessage}
            isSavingVoices={isSavingVoices}
            isFetchingPreview={isFetchingPreview}
            onRefreshVoices={onRefreshVoices}
            setIsPreviewAllVoicesOpen={setIsPreviewAllVoicesOpen}
            resolveCharacterAvatarUrl={resolveCharacterAvatarUrl}
            handleAutoMatchUnassignedVoices={handleAutoMatchUnassignedVoices}
            handleOpenVoiceSearch={handleOpenVoiceSearch}
            handleOpenVoiceDesign={handleOpenVoiceDesign}
            handleTestVoice={handleTestVoice}
            handlePreviewVoice={handlePreviewVoice}
            handleSaveVoices={handleSaveVoices}
            handlePreviewS3Assignments={handlePreviewS3Assignments}
          />
        ) : activeTab === "sprites" ? (
          <AdminSpritesTab
            novelData={novelData}
            isGeneratingSprites={isGeneratingSprites}
            isPreparingSpriteBatch={isPreparingSpriteBatch}
            isUploading={isUploading}
            isFetchingSprites={isFetchingSprites}
            confirmBatchData={confirmBatchData}
            spriteResults={spriteResults}
            sprites={sprites}
            assetVersion={assetVersion}
            regeneratingKeys={regeneratingKeys}
            handleCancelGeneration={handleCancelGeneration}
            handlePrepareBatchGenerateSprites={handlePrepareBatchGenerateSprites}
            handleFileUpload={handleFileUpload}
            setLightboxImage={setLightboxImage}
            handleRegenerateAsset={handleRegenerateAsset}
            handleViewMetadata={handleViewMetadata}
            handleDeleteAsset={handleDeleteAsset}
          />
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
        ) : activeTab === "details" ? (
          <AdminBookMetadataTab
            novels={novels}
            novelId={novelId}
            onMetadataUpdated={onMetadataUpdated}
          />
        ) : activeTab === "costs" ? (
          <ApiCostDashboard
            isDarkMode={isDarkMode}
            novelTitleMap={novelTitleMap}
          />
        ) : activeTab === "errors" ? (
          <CentralErrorRepositoryDashboard
            isDarkMode={isDarkMode}
            novelTitleMap={novelTitleMap}
          />
        ) : activeTab === "export" ? (
          <AdminExportTab
            novels={novels}
            novelId={novelId}
            novelData={novelData}
            assetFilter={assetFilter}
            assetsCount={assets.length}
            spritesCount={sprites.length}
            epubSummaryStats={epubSummaryStats}
            epubOptions={epubOptions}
            setEpubOptions={setEpubOptions}
            isExportingEpub={isExportingEpub}
            epubProgress={epubProgress}
            epubError={epubError}
            lastEpubExport={lastEpubExport}
            handleExportEpub={handleExportEpub}
            handleCancelEpubExport={handleCancelEpubExport}
            triggerEpubDownload={triggerEpubDownload}
          />
        ) : (
          <AdminPromptsTab
            novelData={novelData}
            promptScope={promptScope}
            setPromptScope={setPromptScope}
            selectedSceneId={selectedSceneId}
            setSelectedSceneId={setSelectedSceneId}
            selectedSceneData={selectedSceneData}
            promptBackgroundUrl={promptBackgroundUrl}
            assetVersion={assetVersion}
            setLightboxImage={setLightboxImage}
            isFetchingPrompt={isFetchingPrompt}
            currentPrompt={currentPrompt}
            setCurrentPrompt={setCurrentPrompt}
            promptMessage={promptMessage}
            isSavingPrompt={isSavingPrompt}
            handleSavePrompt={handleSavePrompt}
          />
        )}
      </div>

      <AdminOverlayModals
        isDarkMode={isDarkMode}
        assetFilter={assetFilter}
        assetVersion={assetVersion}
        assets={assets}
        availableVoices={availableVoices}
        isFetchingVoices={isFetchingVoices}
        onRefreshVoices={onRefreshVoices}
        maximizedSubModals={maximizedSubModals}
        toggleSubModalMaximize={toggleSubModalMaximize}
        assigningTo={assigningTo}
        setAssigningTo={setAssigningTo}
        handleAssignBackground={handleAssignBackground}
        spriteBatchConfirm={spriteBatchConfirm}
        setSpriteBatchConfirm={setSpriteBatchConfirm}
        handleBatchGenerateSprites={handleBatchGenerateSprites}
        metadataViewKey={metadataViewKey}
        setMetadataViewKey={setMetadataViewKey}
        selectedAssetMetadata={selectedAssetMetadata}
        setSelectedAssetMetadata={setSelectedAssetMetadata}
        isFetchingMetadata={isFetchingMetadata}
        lightboxImage={lightboxImage}
        setLightboxImage={setLightboxImage}
        isS3PreviewOpen={isS3PreviewOpen}
        setIsS3PreviewOpen={setIsS3PreviewOpen}
        s3PreviewContent={s3PreviewContent}
        isVoiceDesignOpen={isVoiceDesignOpen}
        setIsVoiceDesignOpen={setIsVoiceDesignOpen}
        voiceDesignChar={voiceDesignChar}
        userSubscription={userSubscription}
        voiceDesignParams={voiceDesignParams}
        setVoiceDesignParams={setVoiceDesignParams}
        voiceDesignError={voiceDesignError}
        voicePreviewUrl={voicePreviewUrl}
        setVoicePreviewUrl={setVoicePreviewUrl}
        voicePreviewOptions={voicePreviewOptions}
        lastPreviewId={lastPreviewId}
        setLastPreviewId={setLastPreviewId}
        isGeneratingVoicePreview={isGeneratingVoicePreview}
        isCreatingVoice={isCreatingVoice}
        handleGenerateVoiceDesignPreview={handleGenerateVoiceDesignPreview}
        handleSaveVoiceDesign={handleSaveVoiceDesign}
        isSearchVoiceOpen={isSearchVoiceOpen}
        setIsSearchVoiceOpen={setIsSearchVoiceOpen}
        searchVoiceChar={searchVoiceChar}
        voiceMappings={voiceMappings}
        setVoiceMappings={setVoiceMappings}
        setVoiceNameMappings={setVoiceNameMappings}
        setVoiceMessage={setVoiceMessage}
        isPreviewAllVoicesOpen={isPreviewAllVoicesOpen}
        setIsPreviewAllVoicesOpen={setIsPreviewAllVoicesOpen}
      />
    </Card>
  );
}
