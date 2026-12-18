import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  Archive,
  BookOpen,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  FileText,
  Film,
  Flame,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Merge,
  MessageSquare,
  Palette,
  Play,
  Recycle,
  RefreshCw,
  Rewind,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trash2,
  Users,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import type { Novel, NovelMetadata } from "../types";
import { loadNovelPromptConfig } from "../services/promptsService";
import { deleteFromCache } from "../services/cacheService";
import {
  AdminSearchableSelect,
  type SearchableSelectOption,
} from "./admin/AdminSearchableSelect";
import { StageVersionArchiveDrawer } from "./admin/StageVersionArchiveDrawer";
import {
  STAGE_IMAGE_MODEL_PRESETS,
  analyzeNovelBackgroundStoryboard,
  applyBeatLayerVisibilityComposite,
  applyCraftedBeatPromptToPlan,
  buildCharacterSpriteIndex,
  buildRunDiagnosticsReport,
  buildStyleGuideAssetCatalog,
  clearStoryboardCheckpoint,
  convertReuseBeatToFresh,
  craftPlotFocusedPromptForBeat,
  createRunLogEntry,
  decomposeBeatIntoEditableLayers,
  editBeatLayerWithoutDegradingOthers,
  executeBackgroundStoryboardPlan,
  extractS3KeyFromAssetUrl,
  getMissingOrFailedBeatIds,
  getStyleAnchorKey,
  loadSavedBeatLayers,
  loadStoryboardCheckpoint,
  matchCharacterSpritesForBeat,
  mergeBeatWithPrevious,
  refineBeatImageConversationally,
  resolveNovelCoverStyleAnchor,
  resolveStyleAnchorPreviewUrl,
  rewindAndRegenerateStoryboardPlan,
  runStraightThroughStoryboard,
  saveStoryboardCheckpoint,
  summarizeStoryboardPlan,
  toggleBeatVisualKindInPlan,
  updateBeatPromptInPlan,
  type BackgroundBeatPlan,
  type BackgroundPacingMode,
  type BackgroundStoryboardPlan,
  type BackgroundVisualKind,
  type BeatExecutionProgress,
  type CharacterSpriteRefInfo,
  type HarnessErrorCategory,
  type StageImageLayer,
  type StageImageModelPreset,
  type StoryboardExecutionSummary,
  type StoryboardRunCheckpoint,
  type StoryboardRunLogEntry,
  type StyleAnchorRefInfo,
} from "../lib/backgroundHarness";
import { NanoBananaLayerStudio } from "./admin/NanoBananaLayerStudio";
import { StyleGuideAssetPickerModal } from "./admin/StyleGuideAssetPickerModal";

interface SmartBackgroundHarnessPanelProps {
  novelId: string;
  novelMetadata?: NovelMetadata;
  allNovels?: NovelMetadata[];
  novelData: Novel | null;
  assetFilter: "abridged" | "unabridged";
  generateChapterFilter: string;
  onChangeGenerateChapterFilter: (val: string) => void;
  overwriteBatchExisting: boolean;
  onChangeOverwriteBatchExisting: (val: boolean) => void;
  isParentGenerating: boolean;
  onParentCancelGeneration: () => void;
  getAllNovelAssets: () => Promise<{ key: string; url: string }[]>;
  resolvedPageOverrides: Record<string, string>;
  onPersistPageBindings: (bindings: Record<string, string>) => Promise<void>;
  onCompleteGeneration: () => Promise<void>;
  // Legacy batch actions preserved inside expandable disclosure
  confirmBatchData: {
    active: boolean;
    count: number;
    type: "chapters" | "scenes" | "pages" | "sprites";
  } | null;
  onGenerateAllChapters: () => void;
  onGenerateAllScenes: () => void;
  onGenerateAllPages: () => void;
}

const CHANGE_TYPE_META: Record<
  BackgroundBeatPlan["changeType"],
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  opening: {
    label: "Opening",
    badgeClass:
      "bg-[#8b7355]/20 text-[#5c4327] dark:bg-[#d4b88c]/15 dark:text-[#e6cfb0] border-[#8b7355]/40",
    Icon: BookOpen,
  },
  location: {
    label: "Setting Shift",
    badgeClass:
      "bg-sky-500/15 text-sky-900 dark:text-sky-300 border-sky-500/35",
    Icon: MapPin,
  },
  action_shift: {
    label: "Action Shift",
    badgeClass:
      "bg-amber-500/20 text-amber-950 dark:text-amber-300 border-amber-500/45",
    Icon: Flame,
  },
  time_or_weather: {
    label: "Time / Weather",
    badgeClass:
      "bg-violet-500/15 text-violet-900 dark:text-violet-300 border-violet-500/35",
    Icon: Sun,
  },
  return_to_location: {
    label: "Return (Reuse)",
    badgeClass:
      "bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/35",
    Icon: RotateCcw,
  },
};

export function SmartBackgroundHarnessPanel({
  novelId,
  novelMetadata,
  allNovels = [],
  novelData,
  assetFilter,
  generateChapterFilter,
  onChangeGenerateChapterFilter,
  overwriteBatchExisting,
  onChangeOverwriteBatchExisting,
  isParentGenerating,
  onParentCancelGeneration,
  getAllNovelAssets,
  resolvedPageOverrides,
  onPersistPageBindings,
  onCompleteGeneration,
  confirmBatchData,
  onGenerateAllChapters,
  onGenerateAllScenes,
  onGenerateAllPages,
}: SmartBackgroundHarnessPanelProps) {
  const [pacing, setPacing] = useState<BackgroundPacingMode>("balanced");
  const lastMultiPagePacingRef = useRef<Exclude<BackgroundPacingMode, "per_page">>("balanced");
  const [modelPreset, setModelPreset] = useState<StageImageModelPreset>(() => {
    try {
      const saved = window.localStorage.getItem("stage_harness_model_preset");
      if (
        saved === "cloudflare_flux" ||
        saved === "meta_muse_image" ||
        saved === "meta_muse_image_2" ||
        saved === "gemini_nano_banana_2" ||
        saved === "gemini_flash_image" ||
        saved === "openai_gpt_image_flare" ||
        saved === "gemini_nano_banana_3"
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return "cloudflare_flux";
  });
  const [enableReferenceGrounding, setEnableReferenceGrounding] = useState(true);
  const [progressiveLayering, setProgressiveLayering] = useState(true);
  const [enableDirectorQa, setEnableDirectorQa] = useState(true);
  const [autoDecomposeLayers, setAutoDecomposeLayers] = useState(true);
  const [characterSprites, setCharacterSprites] = useState<CharacterSpriteRefInfo[]>([]);
  const [initialStyleAnchor, setInitialStyleAnchor] = useState<StyleAnchorRefInfo | null>(
    null,
  );
  const [styleGuideCatalog, setStyleGuideCatalog] = useState<StyleAnchorRefInfo[]>([]);
  const [customStyleAnchors, setCustomStyleAnchors] = useState<StyleAnchorRefInfo[] | null>(
    null,
  );
  const [isStylePickerOpen, setIsStylePickerOpen] = useState(false);
  const [isRefreshingStyleCatalog, setIsRefreshingStyleCatalog] = useState(false);
  const [allowLocationReuse, setAllowLocationReuse] = useState(true);
  const [recyclePreGeneratedAssets, setRecyclePreGeneratedAssets] = useState(true);
  const [illustrateActionScenes, setIllustrateActionScenes] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRewinding, setIsRewinding] = useState(false);
  const [rewindTargetBeatIndex, setRewindTargetBeatIndex] = useState<number | null>(null);
  const [rewindDirectionNote, setRewindDirectionNote] = useState("");
  const [rewindSummary, setRewindSummary] = useState<string | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<{
    currentChapter: number;
    totalChapters: number;
    chapterTitle: string;
  } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [plan, setPlan] = useState<BackgroundStoryboardPlan | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [beatProgressMap, setBeatProgressMap] = useState<
    Record<string, BeatExecutionProgress>
  >({});
  const [executionSummary, setExecutionSummary] = useState<string | null>(null);
  const [expandedPromptBeatIds, setExpandedPromptBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedRefineBeatIds, setExpandedRefineBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [beatRefineSessions, setBeatRefineSessions] = useState<
    Record<
      string,
      {
        responseId?: string;
        turnCount: number;
        s3Path: string;
        assetUrl: string;
        version: number;
        lastInstruction?: string;
      }
    >
  >({});
  const [beatRefineInputs, setBeatRefineInputs] = useState<Record<string, string>>({});
  const [refiningBeatIds, setRefiningBeatIds] = useState<Record<string, boolean>>({});
  const [beatRefineErrors, setBeatRefineErrors] = useState<Record<string, string>>({});
  const [expandedLayerBeatIds, setExpandedLayerBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedArchiveBeatIds, setExpandedArchiveBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [beatArchiveRefreshMap, setBeatArchiveRefreshMap] = useState<Record<string, number>>({});
  const [beatLayersMap, setBeatLayersMap] = useState<Record<string, StageImageLayer[]>>({});
  const [beatLayerVersionMap, setBeatLayerVersionMap] = useState<Record<string, number>>({});
  const [beatSelectedLayerId, setBeatSelectedLayerId] = useState<Record<string, string>>({});
  const [beatLayerEditInputs, setBeatLayerEditInputs] = useState<Record<string, string>>({});
  const [loadingSavedLayerBeatIds, setLoadingSavedLayerBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [splittingLayerBeatIds, setSplittingLayerBeatIds] = useState<Record<string, boolean>>({});
  const [editingLayerBeatIds, setEditingLayerBeatIds] = useState<Record<string, boolean>>({});
  const [compositingLayerBeatIds, setCompositingLayerBeatIds] = useState<
    Record<string, boolean>
  >({});
  const [beatLayerErrors, setBeatLayerErrors] = useState<Record<string, string>>({});
  const [beatLayerNotes, setBeatLayerNotes] = useState<Record<string, string>>({});
  const [resolvedStylePrompt, setResolvedStylePrompt] = useState<string>("");
  const [craftingBeatIds, setCraftingBeatIds] = useState<Record<string, boolean>>({});
  const [beatDirectionNotes, setBeatDirectionNotes] = useState<Record<string, string>>({});
  const [beatCraftErrors, setBeatCraftErrors] = useState<Record<string, string>>({});
  const [showTimeline, setShowTimeline] = useState(true);
  const [showLegacyControls, setShowLegacyControls] = useState(false);
  const [timelinePage, setTimelinePage] = useState(1);
  const [savedCheckpoint, setSavedCheckpoint] = useState<StoryboardRunCheckpoint | null>(null);
  const [runLogs, setRunLogs] = useState<StoryboardRunLogEntry[]>([]);
  const [showRunLogs, setShowRunLogs] = useState(false);
  const [logFilter, setLogFilter] = useState<"all" | "errors">("all");
  const [haltBanner, setHaltBanner] = useState<{
    reason: string;
    category?: HarnessErrorCategory;
  } | null>(null);
  const [retryingBeatId, setRetryingBeatId] = useState<string | null>(null);
  const [analysisElapsedSec, setAnalysisElapsedSec] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const BEATS_PER_PAGE = 15;

  useEffect(() => {
    if (!isAnalyzing && !isRewinding) {
      setAnalysisElapsedSec(0);
      return;
    }
    setAnalysisElapsedSec(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setAnalysisElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnalyzing, isRewinding]);

  const selectedPresetMeta =
    STAGE_IMAGE_MODEL_PRESETS[modelPreset] || STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux;

  useEffect(() => {
    try {
      window.localStorage.setItem("stage_harness_model_preset", modelPreset);
    } catch {
      // ignore storage errors
    }
  }, [modelPreset]);

  const maxStyleGuideRefs = selectedPresetMeta.maxStyleRefs || 4;

  // Load persisted custom style guide anchors for the active book
  useEffect(() => {
    if (!novelId) {
      setCustomStyleAnchors(null);
      return;
    }
    try {
      const raw = window.localStorage.getItem(`stage_harness_style_anchors_${novelId}`);
      if (!raw) {
        setCustomStyleAnchors(null);
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned: StyleAnchorRefInfo[] = parsed
          .filter(
            (item: any) =>
              item &&
              typeof item === "object" &&
              typeof item.label === "string" &&
              (typeof item.s3Key === "string" || typeof item.staticCoverPath === "string"),
          )
          .slice(0, 4);
        setCustomStyleAnchors(cleaned);
      } else {
        setCustomStyleAnchors(null);
      }
    } catch {
      setCustomStyleAnchors(null);
    }
  }, [novelId]);

  const persistCustomStyleAnchors = (next: StyleAnchorRefInfo[] | null) => {
    setCustomStyleAnchors(next);
    if (!novelId) return;
    try {
      const storageKey = `stage_harness_style_anchors_${novelId}`;
      if (next === null) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(next.slice(0, 4)));
      }
    } catch {
      // ignore storage errors
    }
  };

  const refreshRepositoryStyleCatalog = async () => {
    if (!novelId || !novelData) return;
    setIsRefreshingStyleCatalog(true);
    try {
      const assets = await getAllNovelAssets();
      setCharacterSprites(buildCharacterSpriteIndex(novelData.characters, assets));
      setInitialStyleAnchor(
        resolveNovelCoverStyleAnchor({
          novelId,
          novelTitle: novelMetadata?.title,
          coverImage: novelMetadata?.coverImage,
          existingAssets: assets,
        }),
      );
      setStyleGuideCatalog(
        buildStyleGuideAssetCatalog({
          novelId,
          novelTitle: novelMetadata?.title,
          coverImage: novelMetadata?.coverImage,
          novelData,
          existingAssets: assets,
          assetFilter,
        }),
      );
    } catch {
      // Non-fatal
    } finally {
      setIsRefreshingStyleCatalog(false);
    }
  };

  // Pre-index available S3 character sprites, cover style anchor, and repository style guide assets
  useEffect(() => {
    let cancelled = false;
    if (!novelId || !novelData) {
      setCharacterSprites([]);
      setInitialStyleAnchor(null);
      setStyleGuideCatalog([]);
      return;
    }

    const fallbackCover = resolveNovelCoverStyleAnchor({
      novelId,
      novelTitle: novelMetadata?.title,
      coverImage: novelMetadata?.coverImage,
    });
    setInitialStyleAnchor(fallbackCover);
    setStyleGuideCatalog(fallbackCover ? [fallbackCover] : []);

    getAllNovelAssets()
      .then((assets) => {
        if (cancelled) return;
        setCharacterSprites(buildCharacterSpriteIndex(novelData.characters, assets));
        setInitialStyleAnchor(
          resolveNovelCoverStyleAnchor({
            novelId,
            novelTitle: novelMetadata?.title,
            coverImage: novelMetadata?.coverImage,
            existingAssets: assets,
          }),
        );
        setStyleGuideCatalog(
          buildStyleGuideAssetCatalog({
            novelId,
            novelTitle: novelMetadata?.title,
            coverImage: novelMetadata?.coverImage,
            novelData,
            existingAssets: assets,
            assetFilter,
          }),
        );
      })
      .catch(() => {
        // Non-fatal; handleAnalyze / handleExecutePlan will refresh
      });

    return () => {
      cancelled = true;
    };
  }, [
    novelId,
    novelData,
    novelMetadata?.title,
    novelMetadata?.coverImage,
    assetFilter,
    getAllNovelAssets,
  ]);

  const effectiveStyleAnchors: StyleAnchorRefInfo[] = useMemo(() => {
    if (customStyleAnchors !== null) {
      return customStyleAnchors.slice(0, maxStyleGuideRefs);
    }
    return initialStyleAnchor ? [initialStyleAnchor] : [];
  }, [customStyleAnchors, initialStyleAnchor, maxStyleGuideRefs]);

  const isUsingCustomStyleGuide = useMemo(() => {
    if (customStyleAnchors === null) return false;
    if (!initialStyleAnchor) return customStyleAnchors.length > 0;
    if (customStyleAnchors.length !== 1) return true;
    return getStyleAnchorKey(customStyleAnchors[0]) !== getStyleAnchorKey(initialStyleAnchor);
  }, [customStyleAnchors, initialStyleAnchor]);

  const effectiveProgressiveLayering = Boolean(
    selectedPresetMeta.supportsLayeredOutput && progressiveLayering,
  );
  const isPerPageMode = pacing === "per_page";
  const effectiveAllowLocationReuse = isPerPageMode ? false : allowLocationReuse;
  const effectiveRecyclePreGeneratedAssets =
    isPerPageMode && !effectiveProgressiveLayering ? false : recyclePreGeneratedAssets;

  const handlePacingChange = (nextPacing: BackgroundPacingMode) => {
    if (nextPacing !== "per_page") {
      lastMultiPagePacingRef.current = nextPacing;
    }
    setPacing(nextPacing);
  };

  const handleTogglePerPageMode = (enabled: boolean) => {
    if (enabled) {
      if (pacing !== "per_page") {
        lastMultiPagePacingRef.current = pacing;
      }
      setPacing("per_page");
    } else {
      setPacing(lastMultiPagePacingRef.current || "balanced");
    }
  };

  const [analyzedSettingsKey, setAnalyzedSettingsKey] = useState<string | null>(
    null,
  );
  const currentSettingsKey = `${generateChapterFilter}|${pacing}|${effectiveAllowLocationReuse}|${illustrateActionScenes}|${effectiveProgressiveLayering}`;

  // Clear stale plan when switching books, edition, or target chapter, and check for a saved resumable checkpoint
  useEffect(() => {
    let cancelled = false;
    setPlan(null);
    setAnalyzedSettingsKey(null);
    setBeatProgressMap({});
    setExecutionSummary(null);
    setRewindSummary(null);
    setRewindTargetBeatIndex(null);
    setRewindDirectionNote("");
    setAnalysisError(null);
    setHaltBanner(null);
    setRunLogs([]);
    setSavedCheckpoint(null);
    setExpandedPromptBeatIds({});
    setExpandedRefineBeatIds({});
    setBeatRefineSessions({});
    setBeatRefineInputs({});
    setRefiningBeatIds({});
    setBeatRefineErrors({});
    setExpandedLayerBeatIds({});
    setBeatLayersMap({});
    setBeatLayerVersionMap({});
    setBeatSelectedLayerId({});
    setBeatLayerEditInputs({});
    setLoadingSavedLayerBeatIds({});
    setSplittingLayerBeatIds({});
    setEditingLayerBeatIds({});
    setCompositingLayerBeatIds({});
    setBeatLayerErrors({});
    setBeatLayerNotes({});
    setCraftingBeatIds({});
    setBeatDirectionNotes({});
    setBeatCraftErrors({});
    setTimelinePage(1);

    if (novelId) {
      loadStoryboardCheckpoint(novelId, assetFilter, generateChapterFilter)
        .then((cp) => {
          if (!cancelled && cp && cp.plan && cp.plan.beats.length > 0) {
            setSavedCheckpoint(cp);
          }
        })
        .catch(() => {
          // Non-fatal
        });
    }

    return () => {
      cancelled = true;
    };
  }, [novelId, assetFilter, generateChapterFilter]);

  const targetScopeInfo = useMemo(() => {
    if (!novelData) {
      return {
        label: "Loading novel…",
        shortLabel: "Story",
        chaptersCount: 0,
        scenesCount: 0,
        pagesCount: 0,
      };
    }
    const chapters = novelData.chapters || [];
    const targetChapters =
      generateChapterFilter === "all"
        ? chapters
        : chapters.filter((_, idx) => String(idx + 1) === generateChapterFilter);

    let scenesCount = 0;
    let pagesCount = 0;
    for (const ch of targetChapters) {
      const scenes = ch.scenes || [];
      scenesCount += scenes.length;
      for (const sc of scenes) {
        pagesCount += (sc.dialogue || []).length;
      }
    }

    if (generateChapterFilter === "all") {
      return {
        label: `All Chapters (${chapters.length})`,
        shortLabel: "Story",
        chaptersCount: targetChapters.length,
        scenesCount,
        pagesCount,
      };
    }

    const chNum = Number(generateChapterFilter);
    const ch = targetChapters[0];
    const titleSuffix = ch?.title ? ` — ${ch.title}` : "";
    return {
      label: `Chapter ${chNum}${titleSuffix}`,
      shortLabel: `Ch ${chNum}`,
      chaptersCount: targetChapters.length,
      scenesCount,
      pagesCount,
    };
  }, [novelData, generateChapterFilter]);

  const targetChapterOptions = useMemo<SearchableSelectOption[]>(() => {
    const chapters = novelData?.chapters || [];
    return [
      {
        value: "all",
        label: `All Chapters (${chapters.length})`,
        searchText: "all chapters full book entire novel",
      },
      ...chapters.map((ch, idx) => ({
        value: String(idx + 1),
        label: `Chapter ${idx + 1}${ch.title ? ` — ${ch.title}` : ""}`,
        searchText: `ch ${idx + 1} chapter ${idx + 1} ${ch.title || ""} ${ch.id}`,
      })),
    ];
  }, [novelData]);

  const isPlanOutdatedForSettings = Boolean(
    plan && analyzedSettingsKey && analyzedSettingsKey !== currentSettingsKey,
  );

  const stats = useMemo(
    () => (plan ? summarizeStoryboardPlan(plan, overwriteBatchExisting) : null),
    [plan, overwriteBatchExisting],
  );

  const isBusy = isAnalyzing || isRewinding || isExecuting || isParentGenerating;

  const handleHalt = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (isParentGenerating) {
      onParentCancelGeneration();
    }
  };

  const handleAnalyze = async () => {
    if (!novelId || !novelData || isBusy) return;
    setAnalysisError(null);
    setExecutionSummary(null);
    setRewindSummary(null);
    setRewindTargetBeatIndex(null);
    setBeatProgressMap({});
    setIsAnalyzing(true);
    setAnalysisProgress(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const [globalConfig, existingAssets] = await Promise.all([
        loadNovelPromptConfig(novelId).catch(() => null),
        getAllNovelAssets(),
      ]);
      if (controller.signal.aborted) return;
      setCharacterSprites(buildCharacterSpriteIndex(novelData.characters, existingAssets));
      setInitialStyleAnchor(
        resolveNovelCoverStyleAnchor({
          novelId,
          novelTitle: novelMetadata?.title,
          coverImage: novelMetadata?.coverImage,
          existingAssets,
        }),
      );
      const stylePrompt =
        globalConfig?.stylePrompt ||
        novelMetadata?.stylePrompt ||
        "Atmospheric classic literary illustration, painterly realism, rich lighting.";
      setResolvedStylePrompt(stylePrompt);

      const nextPlan = await analyzeNovelBackgroundStoryboard({
        novelId,
        novelTitle: novelMetadata?.title || novelId,
        author: novelMetadata?.author,
        novelData,
        assetFilter,
        chapterFilter: generateChapterFilter,
        stylePrompt,
        pacing,
        allowLocationReuse: effectiveAllowLocationReuse,
        illustrateActionScenes,
        progressiveLayering: effectiveProgressiveLayering,
        recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
        existingPlan: plan,
        existingProgressMap: beatProgressMap,
        existingAssets,
        existingPageOverrides: resolvedPageOverrides,
        signal: controller.signal,
        onProgress: (info) => setAnalysisProgress(info),
      });

      setPlan(nextPlan);
      setAnalyzedSettingsKey(currentSettingsKey);
      setShowTimeline(true);
      setTimelinePage(1);
      setHaltBanner(null);

      // Persist directed plan immediately so a refresh never loses Gemini's storyboard
      const initialMap: Record<string, BeatExecutionProgress> = {};
      for (const b of nextPlan.beats) {
        const coveredCount = b.coveredPages.length;
        initialMap[b.id] = {
          beatId: b.id,
          label:
            coveredCount > 1
              ? `${b.anchorPage.label} (+${coveredCount - 1} held)`
              : b.anchorPage.label,
          locationName: b.locationName,
          coveredCount,
          status: "pending",
        };
      }
      const plannedCheckpoint: StoryboardRunCheckpoint = {
        version: 1,
        savedAt: new Date().toISOString(),
        novelId,
        assetFilter,
        chapterFilter: generateChapterFilter,
        modelPreset,
        progressiveLayering: effectiveProgressiveLayering,
        enableDirectorQa: Boolean(effectiveProgressiveLayering && enableDirectorQa),
        enableReferenceGrounding,
        runStatus: "planned",
        plan: nextPlan,
        beatProgressMap: initialMap,
        logs: [],
      };
      await saveStoryboardCheckpoint(plannedCheckpoint).catch(() => {});
      setSavedCheckpoint(plannedCheckpoint);
    } catch (err: any) {
      if (err?.name !== "AbortError" && !String(err?.message || "").includes("cancelled")) {
        setAnalysisError(err?.message || "Failed to analyze story transitions.");
      }
    } finally {
      abortRef.current = null;
      setIsAnalyzing(false);
      setAnalysisProgress(null);
    }
  };

  const appendRunLog = (entry: StoryboardRunLogEntry) => {
    setRunLogs((prev) => {
      const next = [...prev, entry];
      return next.length > 250 ? next.slice(-250) : next;
    });
  };

  const missingOrFailedBeatIds = useMemo(
    () => (plan ? getMissingOrFailedBeatIds(plan, beatProgressMap) : []),
    [plan, beatProgressMap],
  );

  const hasExecutionHistoryInPlan = useMemo(
    () =>
      Object.values(beatProgressMap).some(
        (p) => p.status !== "pending",
      ),
    [beatProgressMap],
  );

  const runLogErrorCount = useMemo(
    () => runLogs.filter((l) => l.level === "error" || l.level === "warn").length,
    [runLogs],
  );

  const formatExecutionSummaryText = (summary: StoryboardExecutionSummary): string => {
    const parts: string[] = [];
    if (summary.generatedCount > 0) {
      parts.push(
        `generated ${summary.generatedCount} ${summary.generatedCount === 1 ? "image" : "images"}`,
      );
    }
    if (summary.progressiveLayerCount > 0) {
      parts.push(
        `${summary.progressiveLayerCount} progressive ${summary.progressiveLayerCount === 1 ? "layer" : "layers"}`,
      );
    }
    if (summary.zeroCostCompositeCount > 0) {
      parts.push(`${summary.zeroCostCompositeCount} zero-cost layer hides`);
    }
    if (summary.qaAutoFixedCount > 0) {
      parts.push(`${summary.qaAutoFixedCount} QA auto-fixed`);
    }
    if (summary.reusedBeatCount > 0) {
      parts.push(`reused ${summary.reusedBeatCount} returning-location beats`);
    }
    if (summary.skippedExistingCount > 0) {
      parts.push(`kept ${summary.skippedExistingCount} existing anchors`);
    }
    if (summary.failedCount > 0) {
      parts.push(`${summary.failedCount} failed`);
    }
    if (summary.remainingPendingCount > 0) {
      parts.push(`${summary.remainingPendingCount} pending`);
    }
    const prefix = summary.halted ? "Halted safely" : "Finished";
    return `${prefix}: ${parts.join(", ") || "no changes needed"} — bound ${summary.boundPagesCount} ${summary.boundPagesCount === 1 ? "page" : "pages"} in assignments.json.`;
  };

  const applyBeatProgressUpdate = (progress: BeatExecutionProgress) => {
    setBeatProgressMap((prev) => ({ ...prev, [progress.beatId]: progress }));
    if (progress.status === "success" && progress.s3Path && progress.assetUrl) {
      setBeatRefineSessions((prev) => ({
        ...prev,
        [progress.beatId]: {
          responseId: progress.responseId,
          turnCount: progress.turnCount || 1,
          s3Path: progress.s3Path!,
          assetUrl: progress.assetUrl!,
          version: Date.now(),
        },
      }));
    }
    if (progress.layers && progress.layers.length > 0) {
      setBeatLayersMap((prev) => ({ ...prev, [progress.beatId]: progress.layers! }));
      setBeatLayerVersionMap((prev) => ({ ...prev, [progress.beatId]: Date.now() }));
      setBeatSelectedLayerId((prev) =>
        prev[progress.beatId]
          ? prev
          : {
              ...prev,
              [progress.beatId]:
                progress.layers!.find((l) => l.kind === "foreground")?.id ||
                progress.layers![progress.layers!.length - 1]?.id ||
                progress.layers![0].id,
            },
      );
    }
  };

  const handleStraightThroughRun = async () => {
    if (!novelId || !novelData || isBusy) return;
    setAnalysisError(null);
    setExecutionSummary(null);
    setHaltBanner(null);
    setRunLogs([]);
    setBeatProgressMap({});
    setIsAnalyzing(true);
    setAnalysisProgress(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const [globalConfig, existingAssets] = await Promise.all([
        loadNovelPromptConfig(novelId).catch(() => null),
        getAllNovelAssets(),
      ]);
      if (controller.signal.aborted) return;
      const freshSprites = buildCharacterSpriteIndex(novelData.characters, existingAssets);
      const freshStyleAnchor = resolveNovelCoverStyleAnchor({
        novelId,
        novelTitle: novelMetadata?.title,
        coverImage: novelMetadata?.coverImage,
        existingAssets,
      });
      setCharacterSprites(freshSprites);
      setInitialStyleAnchor(freshStyleAnchor);

      const stylePrompt =
        globalConfig?.stylePrompt ||
        novelMetadata?.stylePrompt ||
        "Atmospheric classic literary illustration, painterly realism, rich lighting.";
      setResolvedStylePrompt(stylePrompt);

      const { summary } = await runStraightThroughStoryboard({
        novelId,
        novelTitle: novelMetadata?.title || novelId,
        author: novelMetadata?.author,
        coverImage: novelMetadata?.coverImage,
        novelData,
        assetFilter,
        chapterFilter: generateChapterFilter,
        stylePrompt,
        pacing,
        allowLocationReuse: effectiveAllowLocationReuse,
        illustrateActionScenes,
        overwriteExisting: overwriteBatchExisting,
        modelPreset,
        enableReferenceGrounding,
        autoDecomposeLayers: Boolean(
          selectedPresetMeta.supportsLayeredOutput && !effectiveProgressiveLayering && autoDecomposeLayers,
        ),
        progressiveLayering: effectiveProgressiveLayering,
        enableDirectorQa: Boolean(effectiveProgressiveLayering && enableDirectorQa),
        recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
        styleAnchors: customStyleAnchors !== null ? customStyleAnchors : undefined,
        existingAssets,
        existingPageOverrides: resolvedPageOverrides,
        maxConsecutiveFailures: 2,
        haltOnFatalError: true,
        persistCheckpoint: true,
        signal: controller.signal,
        onAnalysisProgress: (info) => setAnalysisProgress(info),
        onPlanReady: (nextPlan) => {
          setPlan(nextPlan);
          setAnalyzedSettingsKey(currentSettingsKey);
          setShowTimeline(true);
          setTimelinePage(1);
          setIsAnalyzing(false);
          setAnalysisProgress(null);
          setIsExecuting(true);
          const initialMap: Record<string, BeatExecutionProgress> = {};
          for (const b of nextPlan.beats) {
            const coveredCount = b.coveredPages.length;
            initialMap[b.id] = {
              beatId: b.id,
              label:
                coveredCount > 1
                  ? `${b.anchorPage.label} (+${coveredCount - 1} held)`
                  : b.anchorPage.label,
              locationName: b.locationName,
              coveredCount,
              status: "pending",
            };
          }
          setBeatProgressMap(initialMap);
        },
        onBeatProgress: applyBeatProgressUpdate,
        onApplyPageBindings: onPersistPageBindings,
        onLogEntry: appendRunLog,
        onCheckpointSaved: (cp) => setSavedCheckpoint(cp),
      });

      setExecutionSummary(formatExecutionSummaryText(summary));
      if (summary.halted && summary.haltReason) {
        setHaltBanner({ reason: summary.haltReason, category: summary.haltCategory });
        setShowRunLogs(true);
      } else if (summary.failedCount > 0) {
        setShowRunLogs(true);
      }
      await onCompleteGeneration();
    } catch (err: any) {
      if (err?.name !== "AbortError" && !String(err?.message || "").includes("cancelled")) {
        setAnalysisError(err?.message || "Straight-through storyboard processing failed.");
        setShowRunLogs(true);
      }
    } finally {
      abortRef.current = null;
      setIsAnalyzing(false);
      setIsExecuting(false);
      setAnalysisProgress(null);
    }
  };

  const handleCraftBeatPrompt = async (
    beat: BackgroundBeatPlan,
    globalIdx: number,
    overrideVisualKind?: BackgroundVisualKind,
  ) => {
    if (!plan || isBusy || craftingBeatIds[beat.id]) return;

    setCraftingBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    setBeatCraftErrors((prev) => {
      if (!prev[beat.id]) return prev;
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });

    try {
      const characterVisualGuides = Object.entries(novelData?.characters || {})
        .filter(([id, char]) => id !== "narrator" && char?.name && char?.description)
        .slice(0, 20)
        .map(([id, char]) => ({
          id,
          name: char.name,
          description: String(char.description || "").slice(0, 200),
        }));

      const prevBeat = globalIdx > 0 ? plan.beats[globalIdx - 1] : undefined;
      const precedingSummary = prevBeat
        ? `${prevBeat.locationName}: ${prevBeat.plotPoint || prevBeat.reason}`
        : undefined;

      const crafted = await craftPlotFocusedPromptForBeat({
        novelTitle: novelMetadata?.title || novelId,
        author: novelMetadata?.author,
        chapterTitle: beat.anchorPage.chapterTitle,
        stylePrompt:
          resolvedStylePrompt ||
          novelMetadata?.stylePrompt ||
          "Atmospheric classic literary illustration, painterly realism, rich lighting.",
        beat,
        visualKindOverride: overrideVisualKind,
        customDirection: beatDirectionNotes[beat.id],
        precedingSummary,
        characterVisualGuides,
      });

      setPlan((prev) =>
        prev
          ? applyCraftedBeatPromptToPlan(prev, beat.id, {
              ...crafted,
              visualKind: overrideVisualKind || beat.visualKind,
            })
          : prev,
      );
      setExpandedPromptBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    } catch (err: any) {
      setBeatCraftErrors((prev) => ({
        ...prev,
        [beat.id]: err?.message || "Failed to re-craft prompt for this plot point.",
      }));
      setExpandedPromptBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    } finally {
      setCraftingBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const handleExecutePlan = async (options?: {
    onlyMissingOrFailed?: boolean;
    targetBeatIds?: string[];
    overridePlan?: BackgroundStoryboardPlan;
    overrideProgressMap?: Record<string, BeatExecutionProgress>;
    overrideLogs?: StoryboardRunLogEntry[];
    overrideModelPreset?: StageImageModelPreset;
    overrideProgressive?: boolean;
    overrideDirectorQa?: boolean;
    overrideStyleAnchors?: StyleAnchorRefInfo[] | null;
    bypassBusyCheck?: boolean;
  }) => {
    const activePlan = options?.overridePlan || plan;
    if (!activePlan || (!options?.bypassBusyCheck && isBusy)) return;

    const isTargetedPatch = Boolean(options?.onlyMissingOrFailed || options?.targetBeatIds?.length);
    const activePreset = options?.overrideModelPreset || modelPreset;
    const activePresetMeta =
      STAGE_IMAGE_MODEL_PRESETS[activePreset] || STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux;
    const activeProgressive = Boolean(
      activePresetMeta.supportsLayeredOutput &&
        (options?.overrideProgressive ?? (progressiveLayering || activePlan.progressiveLayering)),
    );
    const activeDirectorQa = Boolean(
      activeProgressive && (options?.overrideDirectorQa ?? enableDirectorQa),
    );

    setIsExecuting(true);
    setExecutionSummary(null);
    setAnalysisError(null);
    setHaltBanner(null);

    const baseProgressMap: Record<string, BeatExecutionProgress> = {};
    const seedMap = options?.overrideProgressMap || (isTargetedPatch ? beatProgressMap : undefined);
    for (const b of activePlan.beats) {
      const coveredCount = b.coveredPages.length;
      const prevProg = seedMap?.[b.id];
      if (isTargetedPatch && prevProg) {
        baseProgressMap[b.id] = { ...prevProg };
      } else {
        baseProgressMap[b.id] = {
          beatId: b.id,
          label:
            coveredCount > 1
              ? `${b.anchorPage.label} (+${coveredCount - 1} held)`
              : b.anchorPage.label,
          locationName: b.locationName,
          coveredCount,
          status: "pending",
        };
      }
    }
    setBeatProgressMap(baseProgressMap);
    const seedLogs = options?.overrideLogs || (isTargetedPatch ? runLogs : []);
    if (!isTargetedPatch) {
      setRunLogs([]);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let runSprites = characterSprites;
      let runStyleAnchor = initialStyleAnchor;
      if (activePresetMeta.supportsReferenceGrounding && enableReferenceGrounding) {
        try {
          const freshAssets = await getAllNovelAssets();
          runSprites = buildCharacterSpriteIndex(novelData?.characters, freshAssets);
          runStyleAnchor = resolveNovelCoverStyleAnchor({
            novelId,
            novelTitle: novelMetadata?.title,
            coverImage: novelMetadata?.coverImage,
            existingAssets: freshAssets,
          });
          setCharacterSprites(runSprites);
          setInitialStyleAnchor(runStyleAnchor);
        } catch {
          // Keep pre-indexed references on transient list failure
        }
      }

      const resolvedRunStyleAnchors =
        options?.overrideStyleAnchors !== undefined
          ? options.overrideStyleAnchors
          : customStyleAnchors;

      const summary = await executeBackgroundStoryboardPlan({
        plan: activePlan,
        overwriteExisting: isTargetedPatch ? false : overwriteBatchExisting,
        modelPreset: activePreset,
        enableReferenceGrounding,
        autoDecomposeLayers: Boolean(
          activePresetMeta.supportsLayeredOutput && !activeProgressive && autoDecomposeLayers,
        ),
        progressiveLayering: activeProgressive,
        enableDirectorQa: activeDirectorQa,
        initialStyleAnchor: runStyleAnchor,
        styleAnchors: resolvedRunStyleAnchors !== null ? resolvedRunStyleAnchors : undefined,
        characterSprites: runSprites,
        onlyMissingOrFailed: Boolean(options?.onlyMissingOrFailed),
        targetBeatIds: options?.targetBeatIds,
        existingProgressMap: baseProgressMap,
        initialLogs: seedLogs,
        maxConsecutiveFailures: 2,
        haltOnFatalError: true,
        persistCheckpoint: true,
        signal: controller.signal,
        onBeatProgress: applyBeatProgressUpdate,
        onApplyPageBindings: onPersistPageBindings,
        onLogEntry: appendRunLog,
        onCheckpointSaved: (cp) => setSavedCheckpoint(cp),
      });

      setExecutionSummary(formatExecutionSummaryText(summary));
      if (summary.halted && summary.haltReason) {
        setHaltBanner({ reason: summary.haltReason, category: summary.haltCategory });
        setShowRunLogs(true);
      } else if (summary.failedCount > 0) {
        setShowRunLogs(true);
      }
      await onCompleteGeneration();
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        setAnalysisError(err?.message || "Stage image generation failed.");
        setShowRunLogs(true);
      }
    } finally {
      abortRef.current = null;
      setIsExecuting(false);
      setRetryingBeatId(null);
    }
  };

  const handleRestoreCheckpoint = async (
    checkpoint: StoryboardRunCheckpoint,
    autoPatchMissing: boolean,
  ) => {
    if (isBusy) return;
    setModelPreset(checkpoint.modelPreset);
    setProgressiveLayering(checkpoint.progressiveLayering);
    setEnableDirectorQa(checkpoint.enableDirectorQa);
    setEnableReferenceGrounding(checkpoint.enableReferenceGrounding);
    if (checkpoint.plan.pacing) {
      if (checkpoint.plan.pacing !== "per_page") {
        lastMultiPagePacingRef.current = checkpoint.plan.pacing;
      }
      setPacing(checkpoint.plan.pacing);
    }
    setAllowLocationReuse(Boolean(checkpoint.plan.allowLocationReuse));
    setIllustrateActionScenes(Boolean(checkpoint.plan.illustrateActionScenes));
    if (Array.isArray(checkpoint.selectedStyleAnchors)) {
      persistCustomStyleAnchors(checkpoint.selectedStyleAnchors);
    }
    setPlan(checkpoint.plan);
    setAnalyzedSettingsKey(
      `${checkpoint.chapterFilter}|${checkpoint.plan.pacing}|${checkpoint.plan.pacing === "per_page" ? false : checkpoint.plan.allowLocationReuse}|${checkpoint.plan.illustrateActionScenes}|${checkpoint.progressiveLayering}`,
    );
    setBeatProgressMap(checkpoint.beatProgressMap || {});
    setRunLogs(checkpoint.logs || []);
    setShowTimeline(true);
    setTimelinePage(1);
    setAnalysisError(null);
    setExecutionSummary(null);
    setHaltBanner(
      checkpoint.runStatus === "halted" && checkpoint.haltReason
        ? { reason: checkpoint.haltReason, category: checkpoint.haltCategory }
        : null,
    );

    // Hydrate saved layers & refine sessions into card UI state
    const restoredLayers: Record<string, StageImageLayer[]> = {};
    const restoredSessions: typeof beatRefineSessions = {};
    for (const [beatId, prog] of Object.entries(checkpoint.beatProgressMap || {})) {
      if (prog.layers && prog.layers.length > 0) {
        restoredLayers[beatId] = prog.layers;
      }
      if (prog.status === "success" && prog.s3Path && prog.assetUrl) {
        restoredSessions[beatId] = {
          responseId: prog.responseId,
          turnCount: prog.turnCount || 1,
          s3Path: prog.s3Path,
          assetUrl: prog.assetUrl,
          version: Date.now(),
        };
      }
    }
    setBeatLayersMap(restoredLayers);
    setBeatRefineSessions(restoredSessions);

    if (autoPatchMissing) {
      await handleExecutePlan({
        onlyMissingOrFailed: true,
        overridePlan: checkpoint.plan,
        overrideProgressMap: checkpoint.beatProgressMap,
        overrideLogs: checkpoint.logs,
        overrideModelPreset: checkpoint.modelPreset,
        overrideProgressive: checkpoint.progressiveLayering,
        overrideDirectorQa: checkpoint.enableDirectorQa,
        overrideStyleAnchors: Array.isArray(checkpoint.selectedStyleAnchors)
          ? checkpoint.selectedStyleAnchors
          : undefined,
      });
    }
  };

  const handleClearSavedCheckpoint = async () => {
    if (!novelId || isBusy) return;
    await clearStoryboardCheckpoint(novelId, assetFilter, generateChapterFilter);
    setSavedCheckpoint(null);
  };

  const handleRetrySingleBeat = async (beat: BackgroundBeatPlan) => {
    if (!plan || isBusy) return;
    setRetryingBeatId(beat.id);
    await handleExecutePlan({
      targetBeatIds: [beat.id],
    });
  };

  const handleRewindAndRegenerate = async (
    targetBeatIndex: number,
    autoExecuteTail: boolean,
  ) => {
    if (!plan || !novelId || !novelData || isBusy) return;
    setAnalysisError(null);
    setExecutionSummary(null);
    setRewindSummary(null);
    setHaltBanner(null);
    setIsRewinding(true);
    setAnalysisProgress(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const [globalConfig, existingAssets] = await Promise.all([
        loadNovelPromptConfig(novelId).catch(() => null),
        getAllNovelAssets(),
      ]);
      if (controller.signal.aborted) return;
      const freshSprites = buildCharacterSpriteIndex(novelData.characters, existingAssets);
      const freshStyleAnchor = resolveNovelCoverStyleAnchor({
        novelId,
        novelTitle: novelMetadata?.title,
        coverImage: novelMetadata?.coverImage,
        existingAssets,
      });
      setCharacterSprites(freshSprites);
      setInitialStyleAnchor(freshStyleAnchor);

      const stylePrompt =
        globalConfig?.stylePrompt ||
        resolvedStylePrompt ||
        novelMetadata?.stylePrompt ||
        "Atmospheric classic literary illustration, painterly realism, rich lighting.";
      setResolvedStylePrompt(stylePrompt);

      const result = await rewindAndRegenerateStoryboardPlan({
        currentPlan: plan,
        rewindFromBeatIndex: targetBeatIndex,
        novelId,
        novelTitle: novelMetadata?.title || novelId,
        author: novelMetadata?.author,
        novelData,
        assetFilter,
        chapterFilter: generateChapterFilter,
        stylePrompt,
        pacing,
        allowLocationReuse: effectiveAllowLocationReuse,
        illustrateActionScenes,
        progressiveLayering: effectiveProgressiveLayering,
        recyclePreGeneratedAssets: effectiveRecyclePreGeneratedAssets,
        rewindDirection: rewindDirectionNote,
        existingAssets,
        existingPageOverrides: resolvedPageOverrides,
        existingProgressMap: beatProgressMap,
        signal: controller.signal,
        onProgress: (info) => setAnalysisProgress(info),
      });

      const isPartial = result.keptPrefixCount > 0;
      const summaryLine = isPartial
        ? `Partial rewind from Beat #${result.keptPrefixCount + 1}: locked ${result.keptPrefixCount} prefix ${result.keptPrefixCount === 1 ? "beat" : "beats"}, re-directed ${result.regeneratedBeatCount} tail ${result.regeneratedBeatCount === 1 ? "beat" : "beats"}${recyclePreGeneratedAssets ? ` · recycled ${result.recycledBeatCount} pre-generated ${result.recycledBeatCount === 1 ? "asset" : "assets"} (${result.recycledCatalogCount} available)` : ""}.`
        : `Full plan re-directed: ${result.regeneratedBeatCount} ${result.regeneratedBeatCount === 1 ? "beat" : "beats"} planned${recyclePreGeneratedAssets ? ` · recycled ${result.recycledBeatCount} pre-generated ${result.recycledBeatCount === 1 ? "asset" : "assets"} (${result.recycledCatalogCount} available)` : ""}.`;

      const rewindLog = createRunLogEntry({
        level: "info",
        phase: "analysis",
        message: `${summaryLine}${rewindDirectionNote.trim() ? ` Direction: "${rewindDirectionNote.trim()}"` : ""}`,
      });
      const nextLogs = [...runLogs, rewindLog].slice(-250);

      setPlan(result.plan);
      setAnalyzedSettingsKey(currentSettingsKey);
      setBeatProgressMap(result.nextProgressMap);
      setRunLogs(nextLogs);
      setRewindSummary(summaryLine);
      setRewindTargetBeatIndex(null);
      setRewindDirectionNote("");
      setShowTimeline(true);

      // Jump timeline page so the rewind boundary beat is visible
      const targetPage = Math.max(
        1,
        Math.floor(result.keptPrefixCount / BEATS_PER_PAGE) + 1,
      );
      setTimelinePage(targetPage);

      const updatedCheckpoint: StoryboardRunCheckpoint = {
        version: 1,
        savedAt: new Date().toISOString(),
        novelId,
        assetFilter,
        chapterFilter: generateChapterFilter,
        modelPreset,
        progressiveLayering: effectiveProgressiveLayering,
        enableDirectorQa: Boolean(effectiveProgressiveLayering && enableDirectorQa),
        enableReferenceGrounding,
        runStatus: "planned",
        plan: result.plan,
        beatProgressMap: result.nextProgressMap,
        logs: nextLogs,
      };
      await saveStoryboardCheckpoint(updatedCheckpoint);
      setSavedCheckpoint(updatedCheckpoint);

      setIsRewinding(false);
      setAnalysisProgress(null);
      abortRef.current = null;

      if (autoExecuteTail && result.plan.beats.length > 0) {
        await handleExecutePlan({
          onlyMissingOrFailed: isPartial,
          overridePlan: result.plan,
          overrideProgressMap: result.nextProgressMap,
          overrideLogs: nextLogs,
          bypassBusyCheck: true,
        });
      }
    } catch (err: any) {
      if (err?.name !== "AbortError" && !String(err?.message || "").includes("cancelled")) {
        setAnalysisError(err?.message || "Failed to rewind and regenerate storyboard plan.");
      }
    } finally {
      abortRef.current = null;
      setIsRewinding(false);
      setAnalysisProgress(null);
    }
  };

  const handleExportDiagnosticsLog = () => {
    const report = buildRunDiagnosticsReport({
      novelId,
      assetFilter,
      chapterFilter: generateChapterFilter,
      modelPreset,
      progressiveLayering: effectiveProgressiveLayering,
      enableDirectorQa: Boolean(effectiveProgressiveLayering && enableDirectorQa),
      plan,
      beatProgressMap,
      logs: runLogs,
      haltReason: haltBanner?.reason,
      haltCategory: haltBanner?.category,
    });
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `storyboard-run-log-${novelId}-${assetFilter}-ch${generateChapterFilter}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getBeatStageS3Key = (beat: BackgroundBeatPlan): string => {
    const sessionKey = beatRefineSessions[beat.id]?.s3Path;
    if (sessionKey) return sessionKey;
    const progressKey = beatProgressMap[beat.id]?.s3Path;
    if (progressKey) return progressKey;
    const existingKey = extractS3KeyFromAssetUrl(beat.existingAnchorUrl);
    if (existingKey) return existingKey;
    return `novels/${plan?.novelId || novelId}/pages/${plan?.assetFilter || assetFilter}/${beat.anchorPage.pageKey}.jpg`;
  };

  const handleToggleLayerStudio = async (beat: BackgroundBeatPlan) => {
    const nextOpen = !expandedLayerBeatIds[beat.id];
    setExpandedLayerBeatIds((prev) => ({ ...prev, [beat.id]: nextOpen }));
    if (!nextOpen || (beatLayersMap[beat.id] && beatLayersMap[beat.id].length > 0)) {
      return;
    }

    const baseS3Key = getBeatStageS3Key(beat);
    setLoadingSavedLayerBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    try {
      const saved = await loadSavedBeatLayers(baseS3Key);
      if (saved.length > 0) {
        setBeatLayersMap((prev) => ({ ...prev, [beat.id]: saved }));
        setBeatLayerVersionMap((prev) => ({ ...prev, [beat.id]: Date.now() }));
        setBeatSelectedLayerId((prev) => ({
          ...prev,
          [beat.id]: saved.find((l) => l.kind === "foreground")?.id || saved[0].id,
        }));
      }
    } catch {
      // Non-fatal; user can split on demand
    } finally {
      setLoadingSavedLayerBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const handleSplitBeatLayers = async (beat: BackgroundBeatPlan) => {
    if (!plan || isBusy || splittingLayerBeatIds[beat.id]) return;
    const baseS3Key = getBeatStageS3Key(beat);

    setSplittingLayerBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    setBeatLayerErrors((prev) => {
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });
    setBeatLayerNotes((prev) => {
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });

    try {
      const split = await decomposeBeatIntoEditableLayers({
        plan,
        beat,
        currentBeatS3Key: baseS3Key,
        includeTextLayer: true,
      });
      setBeatLayersMap((prev) => ({ ...prev, [beat.id]: split.layers }));
      setBeatLayerVersionMap((prev) => ({ ...prev, [beat.id]: Date.now() }));
      setBeatSelectedLayerId((prev) => ({
        ...prev,
        [beat.id]:
          split.layers.find((l) => l.kind === "foreground")?.id ||
          split.layers[0]?.id ||
          "background",
      }));
      setBeatLayerNotes((prev) => ({
        ...prev,
        [beat.id]: `Split into ${split.layers.length} independent layers (${split.layers.map((l) => l.label).join(", ")}). Select any layer to modify it without degrading the rest.`,
      }));
      await onCompleteGeneration();
    } catch (err: any) {
      setBeatLayerErrors((prev) => ({
        ...prev,
        [beat.id]: err?.message || "Failed to split stage image into editable layers.",
      }));
    } finally {
      setSplittingLayerBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const handleAddTextLayerSlot = (beat: BackgroundBeatPlan) => {
    const baseS3Key = getBeatStageS3Key(beat);
    const basePrefix = baseS3Key.replace(/\.(jpe?g|png|webp)$/i, "");
    const existing = beatLayersMap[beat.id] || [];
    if (existing.some((l) => l.kind === "text")) {
      const textLayer = existing.find((l) => l.kind === "text");
      if (textLayer) {
        setBeatSelectedLayerId((prev) => ({ ...prev, [beat.id]: textLayer.id }));
      }
      return;
    }
    const newTextLayer: StageImageLayer = {
      id: "text",
      kind: "text",
      label: "Text Overlay",
      s3Key: `${basePrefix}_layers/text.png`,
      assetUrl: "",
      mimeType: "image/png",
      visible: true,
      editCount: 0,
      updatedAt: new Date().toISOString(),
    };
    setBeatLayersMap((prev) => ({ ...prev, [beat.id]: [...existing, newTextLayer] }));
    setBeatSelectedLayerId((prev) => ({ ...prev, [beat.id]: "text" }));
    setBeatLayerNotes((prev) => ({
      ...prev,
      [beat.id]:
        "Text Overlay layer selected — describe the title, sign, or quote to render onto a transparent layer while keeping Background & Foreground untouched.",
    }));
  };

  const handleEditBeatLayer = async (beat: BackgroundBeatPlan) => {
    if (!plan || isBusy || editingLayerBeatIds[beat.id]) return;
    const layers = beatLayersMap[beat.id] || [];
    if (layers.length === 0) return;

    const targetLayer =
      layers.find((l) => l.id === beatSelectedLayerId[beat.id]) ||
      layers.find((l) => l.kind === "foreground") ||
      layers[0];
    if (!targetLayer) return;

    const instruction = (beatLayerEditInputs[beat.id] || "").trim();
    if (!instruction) return;

    const baseS3Key = getBeatStageS3Key(beat);
    setEditingLayerBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    setBeatLayerErrors((prev) => {
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });

    try {
      const result = await editBeatLayerWithoutDegradingOthers({
        plan,
        beat,
        baseS3Key,
        layers,
        targetLayerId: targetLayer.id,
        targetLayerKind: targetLayer.kind,
        targetLayerLabel: targetLayer.label,
        instruction,
        styleAnchor: initialStyleAnchor,
        styleAnchors: customStyleAnchors !== null ? customStyleAnchors : undefined,
        characterSprites,
        enableReferenceGrounding,
        onApplyPageBindings: onPersistPageBindings,
      });

      const versionNow = Date.now();
      setBeatLayersMap((prev) => ({ ...prev, [beat.id]: result.updatedLayers }));
      setBeatLayerVersionMap((prev) => ({ ...prev, [beat.id]: versionNow }));
      setBeatLayerEditInputs((prev) => ({ ...prev, [beat.id]: "" }));
      setBeatRefineSessions((prev) => ({
        ...prev,
        [beat.id]: {
          ...(prev[beat.id] || { turnCount: 1 }),
          s3Path: result.s3Path,
          assetUrl: result.compositeUrl,
          version: versionNow,
          turnCount: (prev[beat.id]?.turnCount || 1) + 1,
        },
      }));
      setBeatLayerNotes((prev) => ({
        ...prev,
        [beat.id]: `Updated ONLY "${targetLayer.label}" and losslessly re-composited the stage image — all other layers stayed 100% untouched.`,
      }));
      setBeatProgressMap((prev) => ({
        ...prev,
        [beat.id]: {
          beatId: beat.id,
          label: beat.anchorPage.label,
          locationName: beat.locationName,
          coveredCount: beat.coveredPages.length,
          status: "success",
          s3Path: result.s3Path,
          assetUrl: result.compositeUrl,
          layers: result.updatedLayers,
          message: `Updated ${targetLayer.kind} layer (other layers untouched)`,
        },
      }));
      await onCompleteGeneration();
    } catch (err: any) {
      setBeatLayerErrors((prev) => ({
        ...prev,
        [beat.id]: err?.message || `Failed to modify ${targetLayer.label}.`,
      }));
    } finally {
      setEditingLayerBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const handleToggleLayerVisibility = async (beat: BackgroundBeatPlan, layerId: string) => {
    if (!plan || isBusy || compositingLayerBeatIds[beat.id]) return;
    const current = beatLayersMap[beat.id] || [];
    const nextLayers = current.map((l) =>
      l.id === layerId ? { ...l, visible: !l.visible } : l,
    );
    if (!nextLayers.some((l) => l.visible && l.assetUrl)) {
      return;
    }

    const baseS3Key = getBeatStageS3Key(beat);
    setBeatLayersMap((prev) => ({ ...prev, [beat.id]: nextLayers }));
    setCompositingLayerBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    setBeatLayerErrors((prev) => {
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });

    try {
      const { compositeUrl } = await applyBeatLayerVisibilityComposite({
        plan,
        beat,
        baseS3Key,
        layers: nextLayers,
        onApplyPageBindings: onPersistPageBindings,
      });
      const versionNow = Date.now();
      setBeatLayerVersionMap((prev) => ({ ...prev, [beat.id]: versionNow }));
      setBeatRefineSessions((prev) => ({
        ...prev,
        [beat.id]: {
          ...(prev[beat.id] || { turnCount: 1 }),
          s3Path: baseS3Key,
          assetUrl: compositeUrl,
          version: versionNow,
        },
      }));
      const hiddenNames = nextLayers.filter((l) => !l.visible).map((l) => l.label);
      setBeatLayerNotes((prev) => ({
        ...prev,
        [beat.id]:
          hiddenNames.length > 0
            ? `Re-composited losslessly with ${hiddenNames.join(", ")} hidden (zero AI cost).`
            : "Re-composited losslessly with all layers visible (zero AI cost).",
      }));
      await onCompleteGeneration();
    } catch (err: any) {
      setBeatLayersMap((prev) => ({ ...prev, [beat.id]: current }));
      setBeatLayerErrors((prev) => ({
        ...prev,
        [beat.id]: err?.message || "Failed to re-composite layers.",
      }));
    } finally {
      setCompositingLayerBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const handleRefineBeat = async (beat: BackgroundBeatPlan) => {
    if (!plan || isBusy || refiningBeatIds[beat.id]) return;
    const instruction = (beatRefineInputs[beat.id] || "").trim();
    if (!instruction) return;

    const existingSession = beatRefineSessions[beat.id];
    const currentS3Key =
      existingSession?.s3Path ||
      extractS3KeyFromAssetUrl(beat.existingAnchorUrl) ||
      `novels/${plan.novelId}/pages/${plan.assetFilter}/${beat.anchorPage.pageKey}.jpg`;

    setRefiningBeatIds((prev) => ({ ...prev, [beat.id]: true }));
    setBeatRefineErrors((prev) => {
      if (!prev[beat.id]) return prev;
      const next = { ...prev };
      delete next[beat.id];
      return next;
    });

    try {
      const refined = await refineBeatImageConversationally({
        plan,
        beat,
        refinementInstruction: instruction,
        previousResponseId: existingSession?.responseId,
        currentBeatS3Key: currentS3Key,
        styleAnchor: initialStyleAnchor,
        styleAnchors: customStyleAnchors !== null ? customStyleAnchors : undefined,
        characterSprites,
        enableReferenceGrounding,
        turnCount: existingSession?.turnCount || 1,
        onApplyPageBindings: onPersistPageBindings,
      });

      setBeatRefineSessions((prev) => ({
        ...prev,
        [beat.id]: {
          responseId: refined.responseId,
          turnCount: refined.turnCount,
          s3Path: refined.s3Path,
          assetUrl: refined.assetUrl,
          version: Date.now(),
          lastInstruction: instruction,
        },
      }));
      setBeatRefineInputs((prev) => ({ ...prev, [beat.id]: "" }));
      setBeatProgressMap((prev) => ({
        ...prev,
        [beat.id]: {
          beatId: beat.id,
          label: beat.anchorPage.label,
          locationName: beat.locationName,
          coveredCount: beat.coveredPages.length,
          status: "success",
          responseId: refined.responseId,
          s3Path: refined.s3Path,
          assetUrl: refined.assetUrl,
          turnCount: refined.turnCount,
          message: `Refined via GPT Image 2.5 Flare (Turn ${refined.turnCount})`,
        },
      }));
      await onCompleteGeneration();
    } catch (err: any) {
      setBeatRefineErrors((prev) => ({
        ...prev,
        [beat.id]: err?.message || "Failed to refine stage image.",
      }));
    } finally {
      setRefiningBeatIds((prev) => {
        const next = { ...prev };
        delete next[beat.id];
        return next;
      });
    }
  };

  const totalTimelinePages = plan
    ? Math.max(1, Math.ceil(plan.beats.length / BEATS_PER_PAGE))
    : 1;
  const safeTimelinePage = Math.min(timelinePage, totalTimelinePages);
  const visibleBeats = useMemo(() => {
    if (!plan) return [];
    const start = (safeTimelinePage - 1) * BEATS_PER_PAGE;
    return plan.beats.slice(start, start + BEATS_PER_PAGE);
  }, [plan, safeTimelinePage]);

  const formatBeatRange = (beat: BackgroundBeatPlan) => {
    const first = beat.coveredPages[0];
    const last = beat.coveredPages[beat.coveredPages.length - 1];
    if (!first || !last || first.pageKey === last.pageKey) {
      return beat.anchorPage.label;
    }
    if (
      first.chapterIndex === last.chapterIndex &&
      first.sceneIndex === last.sceneIndex
    ) {
      return `Ch ${first.chapterIndex + 1} Sc ${first.sceneIndex} Pg ${first.pageIndex}–${last.pageIndex}`;
    }
    return `${first.label} → ${last.label}`;
  };

  return (
    <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-4 space-y-4">
      {/* Header + Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Clapperboard className="w-4 h-4 text-[#4a341c] dark:text-[#f0dfc6]" />
            <span className="text-xs font-bold uppercase tracking-widest text-[#3a2714] dark:text-[#f0dfc6]">
              Story-Aware Stage Image &amp; Action Harness
            </span>
          </div>
          <p className="text-xs text-[#3a2a1a] dark:text-[#d9ccba] leading-relaxed">
            Reads the narrative to detect setting, time/weather, and dramatic action shifts — crafting custom stage image &amp; Stage View action prompts zeroed in on the exact plot point unfolding in each beat, while holding images steady across continuous pages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isBusy ? (
            <Button
              onClick={handleHalt}
              variant="destructive"
              className="rounded-none cursor-pointer h-10 px-5 font-bold tracking-widest uppercase text-xs"
            >
              Halt
            </Button>
          ) : (
            <>
              <Button
                onClick={handleStraightThroughRun}
                disabled={!novelData}
                title={
                  effectiveProgressiveLayering
                    ? "Hands-free straight-through pipeline: Gemini directs progressive Layer 0 + transparent overlays, Nano Banana 3 renders and composites each beat, optional Director QA fixes any issues, and all pages are bound automatically."
                    : "Hands-free straight-through pipeline: Analyze story shifts, generate stage images, and bind all pages automatically in one pass."
                }
                className="rounded-none cursor-pointer h-10 px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-bold tracking-widest uppercase text-[11px]"
              >
                <Play className="w-3.5 h-3.5 mr-2" />
                {effectiveProgressiveLayering
                  ? `Straight-Through Layered ${targetScopeInfo.shortLabel}`
                  : `Straight-Through ${targetScopeInfo.shortLabel}`}
              </Button>
              <Button
                onClick={handleAnalyze}
                disabled={!novelData}
                className="rounded-none cursor-pointer h-10 px-4 bg-[#6f583c] hover:bg-[#5c4830] text-white font-bold tracking-widest uppercase text-[11px]"
              >
                <Wand2 className="w-3.5 h-3.5 mr-2" />
                {plan
                  ? `Re-Analyze ${targetScopeInfo.shortLabel} Shifts`
                  : `Preview Plan First`}
              </Button>
              {plan && stats && (
                <Button
                  onClick={() => handleExecutePlan()}
                  disabled={plan.beats.length === 0}
                  className="rounded-none cursor-pointer h-10 px-4 bg-[#2e5a44] hover:bg-[#224433] text-white font-bold tracking-widest uppercase text-[11px]"
                >
                  <Sparkles className="w-3.5 h-3.5 mr-2" />
                  {stats.imagesToGenerate > 0
                    ? `Run Plan (${stats.imagesToGenerate} Renders · ${stats.totalPages} Pages)`
                    : `Apply Bindings (${stats.totalPages} Pages)`}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Harness Configuration Controls */}
      <div className="space-y-2.5 pt-1">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
          <div className="flex items-center gap-2.5 border border-[#8b7355]/60 dark:border-[#524536] px-3 py-2 min-h-[40px] bg-[#f6efe2] dark:bg-[#241e19]">
            <label
              htmlFor="bg-harness-target"
              className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] shrink-0"
            >
              Target:
            </label>
            <AdminSearchableSelect
              id="bg-harness-target"
              value={generateChapterFilter}
              options={targetChapterOptions}
              onChange={onChangeGenerateChapterFilter}
              disabled={isBusy}
              searchPlaceholder="Search chapters..."
              ariaLabel="Select target chapter"
              emptyText="No matching chapters."
              className="flex-1 min-w-0"
              menuMinWidth={260}
            />
          </div>

          <div className="flex items-center gap-2.5 border border-[#8b7355]/60 dark:border-[#524536] px-3 py-2 min-h-[40px] bg-[#f6efe2] dark:bg-[#241e19]">
            <label
              htmlFor="bg-harness-pacing"
              className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] shrink-0"
            >
              Pacing:
            </label>
            <select
              id="bg-harness-pacing"
              value={pacing}
              onChange={(e) => handlePacingChange(e.target.value as BackgroundPacingMode)}
              disabled={isBusy}
              className="bg-transparent border-none text-xs font-semibold text-[#1a1109] dark:text-[#faf4ec] [color-scheme:light] dark:[color-scheme:dark] focus:ring-0 cursor-pointer outline-none flex-1 min-w-0"
            >
              <option
                value="focused"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Focused (Major Settings)
              </option>
              <option
                value="balanced"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Balanced (Setting + Action)
              </option>
              <option
                value="cinematic"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Cinematic (Frequent Cuts)
              </option>
              <option
                value="per_page"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Every Page (Exact Story Match)
              </option>
            </select>
          </div>

          <div className="flex items-center gap-2.5 border border-[#8b7355]/60 dark:border-[#524536] px-3 py-2 min-h-[40px] bg-[#f6efe2] dark:bg-[#241e19]">
            <label
              htmlFor="bg-harness-model"
              className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] shrink-0"
            >
              Model:
            </label>
            <select
              id="bg-harness-model"
              value={modelPreset}
              onChange={(e) => setModelPreset(e.target.value as StageImageModelPreset)}
              disabled={isBusy}
              title={selectedPresetMeta.summary}
              className="bg-transparent border-none text-xs font-semibold text-[#1a1109] dark:text-[#faf4ec] [color-scheme:light] dark:[color-scheme:dark] focus:ring-0 cursor-pointer outline-none flex-1 min-w-0"
            >
              <option
                value="cloudflare_flux"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Cloudflare FLUX.1 (~$0.0006/img)
              </option>
              <option
                value="meta_muse_image"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Meta Muse Image 1 (~$0.01/img · Multi-Ref Storyboard)
              </option>
              <option
                value="meta_muse_image_2"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Meta Muse Image 2 (~$0.01/img · Multi-Ref)
              </option>
              <option
                value="gemini_nano_banana_2"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Nano Banana 2 (~$0.039/img · Fast Style + Character Refs)
              </option>
              <option
                value="gemini_flash_image"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Gemini Flash Image (~$0.039/img · Style + Refs)
              </option>
              <option
                value="openai_gpt_image_flare"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                GPT Image 2.5 Flare (~$0.045/img · Complex + Iterative)
              </option>
              <option
                value="gemini_nano_banana_3"
                className="bg-[#f6efe2] dark:bg-[#1e1915] text-[#1a1109] dark:text-[#faf4ec]"
              >
                Nano Banana 3 HD (~$0.134/img · Best Likeness + FG/BG/Text Layers)
              </option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            className={cn(
              "inline-flex items-center gap-2 border px-3 py-2 min-h-[38px] text-xs font-semibold select-none transition-colors",
              selectedPresetMeta.supportsReferenceGrounding
                ? "border-[#8b5a2b]/70 dark:border-[#c99d5e]/55 bg-[#f3e6cf] dark:bg-[#2a2117] text-[#1a1109] dark:text-[#faf4ec] hover:border-[#6e461f] cursor-pointer"
                : "border-[#8b7355]/35 dark:border-[#3c332a] bg-[#efe5d3]/60 dark:bg-[#1d1814] text-[#6b5a47] dark:text-[#8f8273] cursor-not-allowed opacity-75",
            )}
            title={
              selectedPresetMeta.supportsReferenceGrounding
                ? selectedPresetMeta.summary
                : "Select Meta Muse Image, Nano Banana 2, Gemini Flash Image, GPT Image 2.5 Flare, or Nano Banana 3 HD to unlock continuous style & character likeness grounding."
            }
          >
            <input
              type="checkbox"
              checked={selectedPresetMeta.supportsReferenceGrounding && enableReferenceGrounding}
              onChange={(e) => setEnableReferenceGrounding(e.target.checked)}
              disabled={isBusy || !selectedPresetMeta.supportsReferenceGrounding}
              className="w-3.5 h-3.5 accent-[#6f583c] cursor-pointer shrink-0 disabled:cursor-not-allowed"
            />
            <Users className="w-3.5 h-3.5 text-[#8b5a2b] dark:text-[#e2b675] shrink-0" />
            <span>
              Ground Style &amp; Character Likeness
              {selectedPresetMeta.supportsReferenceGrounding ? (
                <span className="ml-1.5 text-[10px] font-bold text-[#5c3d1e] dark:text-[#e2b675]">
                  (
                  {effectiveStyleAnchors.length > 1
                    ? `${effectiveStyleAnchors.length} Style Guide Assets`
                    : effectiveStyleAnchors.length === 1
                      ? isUsingCustomStyleGuide
                        ? "Custom Style Anchor"
                        : "Cover Anchor"
                      : "Style Chain"}{" "}
                  · {characterSprites.length}{" "}
                  {characterSprites.length === 1 ? "Sprite" : "Sprites"}
                  {selectedPresetMeta.maxContinuityRefs > 1
                    ? ` · ${selectedPresetMeta.maxContinuityRefs} Storyboard Frames`
                    : ""}
                  {selectedPresetMeta.supportsConversationalRefinement
                    ? " · Multi-Turn Refine"
                    : ""}
                  {selectedPresetMeta.supportsLayeredOutput
                    ? " · Editable FG/BG/Text Layers"
                    : ""}
                  )
                </span>
              ) : (
                <span className="ml-1.5 text-[10px] font-normal">
                  (Select Meta Muse, Gemini, or GPT Image)
                </span>
              )}
            </span>
          </label>

          {selectedPresetMeta.supportsLayeredOutput && (
            <>
              <label
                className="inline-flex items-center gap-2 border border-amber-700/70 dark:border-amber-500/55 px-3 py-2 min-h-[38px] bg-amber-500/20 dark:bg-amber-950/35 text-xs font-semibold text-[#2a1806] dark:text-amber-100 hover:border-amber-700 cursor-pointer select-none transition-colors"
                title="Gemini directs a persistent layered storyboard: locks Layer 0 base sets per location, stacks transparent Foreground/Prop/Text overlays as story beats evolve, and hides departed layers at zero AI cost."
              >
                <input
                  type="checkbox"
                  checked={progressiveLayering}
                  onChange={(e) => setProgressiveLayering(e.target.checked)}
                  disabled={isBusy}
                  className="w-3.5 h-3.5 accent-amber-700 cursor-pointer shrink-0"
                />
                <Layers className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>Progressive Story Layering</span>
              </label>

              {progressiveLayering ? (
                <label
                  className="inline-flex items-center gap-2 border border-emerald-700/65 dark:border-emerald-500/50 px-3 py-2 min-h-[38px] bg-emerald-500/15 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-950 dark:text-emerald-100 hover:border-emerald-700 cursor-pointer select-none transition-colors"
                  title="After compositing each beat, Gemini visually inspects the frame and automatically executes a surgical single-layer repair if alignment, props, or lighting need fixing—without touching good layers."
                >
                  <input
                    type="checkbox"
                    checked={enableDirectorQa}
                    onChange={(e) => setEnableDirectorQa(e.target.checked)}
                    disabled={isBusy}
                    className="w-3.5 h-3.5 accent-emerald-700 cursor-pointer shrink-0"
                  />
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Director Visual QA Auto-Fix</span>
                </label>
              ) : (
                <label
                  className="inline-flex items-center gap-2 border border-amber-700/65 dark:border-amber-500/50 px-3 py-2 min-h-[38px] bg-amber-500/15 dark:bg-amber-950/30 text-xs font-semibold text-[#2a1806] dark:text-amber-100 hover:border-amber-700 cursor-pointer select-none transition-colors"
                  title="Automatically splits each newly generated Nano Banana 3 stage image into separate Background, Foreground, and Text layers so you can modify individual layers in follow-up turns without degrading the rest of the image."
                >
                  <input
                    type="checkbox"
                    checked={autoDecomposeLayers}
                    onChange={(e) => setAutoDecomposeLayers(e.target.checked)}
                    disabled={isBusy}
                    className="w-3.5 h-3.5 accent-amber-700 cursor-pointer shrink-0"
                  />
                  <Layers className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span>Auto-Split FG / BG / Text Layers</span>
                </label>
              )}
            </>
          )}

          <label
            className={cn(
              "inline-flex items-center gap-2 border px-3 py-2 min-h-[38px] text-xs font-semibold cursor-pointer select-none transition-colors",
              isPerPageMode
                ? "border-indigo-700/75 dark:border-indigo-400/70 bg-indigo-500/18 dark:bg-indigo-950/45 text-indigo-950 dark:text-indigo-100 hover:border-indigo-800"
                : "border-[#8b7355]/55 dark:border-[#524536] bg-[#f6efe2] dark:bg-[#241e19] text-[#1a1109] dark:text-[#faf4ec] hover:border-[#6e5539] dark:hover:border-[#8b7355]",
            )}
            title="Give every single page its own narrowly tailored image directly matching the exact story action, gesture, expression, props, and mood happening on that page (zero held or reused backdrops)."
          >
            <input
              type="checkbox"
              checked={isPerPageMode}
              onChange={(e) => handleTogglePerPageMode(e.target.checked)}
              disabled={isBusy}
              className="w-3.5 h-3.5 accent-indigo-700 cursor-pointer shrink-0"
            />
            <Target className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400 shrink-0" />
            <span>
              Narrowly Tailored Image Per Page
              {isPerPageMode && (
                <span className="ml-1.5 text-[10px] font-bold text-indigo-800 dark:text-indigo-300">
                  (1:1 Exact Story Match)
                </span>
              )}
            </span>
          </label>

          <label className="inline-flex items-center gap-2 border border-[#8b7355]/55 dark:border-[#524536] px-3 py-2 min-h-[38px] bg-[#f6efe2] dark:bg-[#241e19] text-xs font-semibold text-[#1a1109] dark:text-[#faf4ec] hover:border-[#6e5539] dark:hover:border-[#8b7355] cursor-pointer select-none transition-colors">
            <input
              type="checkbox"
              checked={illustrateActionScenes}
              onChange={(e) => setIllustrateActionScenes(e.target.checked)}
              disabled={isBusy}
              className="w-3.5 h-3.5 accent-[#6f583c] cursor-pointer shrink-0"
            />
            <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Illustrate Stage Action Scenes</span>
          </label>

          <label
            className={cn(
              "inline-flex items-center gap-2 border px-3 py-2 min-h-[38px] text-xs font-semibold select-none transition-colors",
              isPerPageMode
                ? "border-[#8b7355]/35 dark:border-[#3c332a] bg-[#efe5d3]/60 dark:bg-[#1d1814] text-[#6b5a47] dark:text-[#8f8273] cursor-not-allowed opacity-70"
                : "border-[#8b7355]/55 dark:border-[#524536] bg-[#f6efe2] dark:bg-[#241e19] text-[#1a1109] dark:text-[#faf4ec] hover:border-[#6e5539] dark:hover:border-[#8b7355] cursor-pointer",
            )}
            title={
              isPerPageMode
                ? "Automatically bypassed in Narrowly Tailored Per-Page mode so every page gets its own unique image."
                : "Reuse an earlier generated backdrop when the story returns to the exact same setting and lighting."
            }
          >
            <input
              type="checkbox"
              checked={effectiveAllowLocationReuse}
              onChange={(e) => setAllowLocationReuse(e.target.checked)}
              disabled={isBusy || isPerPageMode}
              className="w-3.5 h-3.5 accent-[#6f583c] cursor-pointer shrink-0 disabled:cursor-not-allowed"
            />
            <RotateCcw className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>
              Reuse Returning Locations
              {isPerPageMode && (
                <span className="ml-1 text-[10px] font-normal">(Off in Per-Page)</span>
              )}
            </span>
          </label>

          <label
            className={cn(
              "inline-flex items-center gap-2 border px-3 py-2 min-h-[38px] text-xs font-semibold select-none transition-colors",
              isPerPageMode && !effectiveProgressiveLayering
                ? "border-[#8b7355]/35 dark:border-[#3c332a] bg-[#efe5d3]/60 dark:bg-[#1d1814] text-[#6b5a47] dark:text-[#8f8273] cursor-not-allowed opacity-70"
                : "border-teal-700/60 dark:border-teal-500/50 bg-teal-500/12 dark:bg-teal-950/30 text-[#122620] dark:text-teal-100 hover:border-teal-700 cursor-pointer",
            )}
            title={
              isPerPageMode && !effectiveProgressiveLayering
                ? "Disabled in standard Per-Page mode so every page receives a freshly tailored illustration. Enable Progressive Story Layering (Nano Banana 3) to stack per-page overlays onto locked Layer 0 sets."
                : "Harvest already-generated stage images and Nano Banana 3 layer sets from S3 & the current plan so Gemini can incorporate and recycle them during full or partial plan regeneration at zero base-generation cost."
            }
          >
            <input
              type="checkbox"
              checked={effectiveRecyclePreGeneratedAssets}
              onChange={(e) => setRecyclePreGeneratedAssets(e.target.checked)}
              disabled={isBusy || (isPerPageMode && !effectiveProgressiveLayering)}
              className="w-3.5 h-3.5 accent-teal-700 cursor-pointer shrink-0 disabled:cursor-not-allowed"
            />
            <Recycle className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Recycle Pre-Generated Assets</span>
          </label>

          <label className="inline-flex items-center gap-2 border border-[#8b7355]/55 dark:border-[#524536] px-3 py-2 min-h-[38px] bg-[#f6efe2] dark:bg-[#241e19] text-xs font-semibold text-[#1a1109] dark:text-[#faf4ec] hover:border-[#6e5539] dark:hover:border-[#8b7355] cursor-pointer select-none transition-colors">
            <input
              type="checkbox"
              checked={overwriteBatchExisting}
              onChange={(e) => onChangeOverwriteBatchExisting(e.target.checked)}
              disabled={isBusy}
              className="w-3.5 h-3.5 accent-[#6f583c] cursor-pointer shrink-0"
            />
            <span>Overwrite Existing Generated Stage Images</span>
          </label>
        </div>

        {/* Multi-Asset Style Guide Grounding Strip */}
        {selectedPresetMeta.supportsReferenceGrounding && enableReferenceGrounding && (
          <div className="border border-[#8b5a2b]/50 dark:border-[#c99d5e]/40 bg-[#f8f1e4] dark:bg-[#221c16] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Palette className="w-3.5 h-3.5 text-[#8b5a2b] dark:text-[#e2b675] shrink-0" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6]">
                  Style Guide Grounding Inputs ({effectiveStyleAnchors.length} / {maxStyleGuideRefs})
                </span>
                <span className="text-[10px] text-[#5c4732] dark:text-[#b5a48e]">
                  {styleGuideCatalog.length > 1
                    ? `${styleGuideCatalog.length} stored assets available (covers, chapters, scenes & stage art)`
                    : "Mix cover art with existing chapter or scene assets"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isUsingCustomStyleGuide && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => persistCustomStyleAnchors(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-[#8b7355]/55 dark:border-[#524536] bg-[#f2e6d0] dark:bg-[#2a221a] text-[#3a2714] dark:text-[#e8dcc8] hover:bg-[#e6d5b8] dark:hover:bg-[#352b21] disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset to Cover
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setIsStylePickerOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold border border-[#6e461f] dark:border-[#c99d5e] bg-[#5c3d1e] hover:bg-[#492f16] dark:bg-[#c99d5e] dark:hover:bg-[#d8b074] text-[#faf4ec] dark:text-[#1a1109] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Select Repository Assets</span>
                </button>
              </div>
            </div>

            {effectiveStyleAnchors.length === 0 ? (
              <div className="text-[11px] italic text-[#5c4732] dark:text-[#a89883]">
                No style guide image locked — click &ldquo;Select Repository Assets&rdquo; to pick cover, chapter, or scene art as grounding references.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {effectiveStyleAnchors.map((anchor, idx) => {
                  const preview = resolveStyleAnchorPreviewUrl(anchor);
                  const cat = anchor.category || "other";
                  const anchorKey = getStyleAnchorKey(anchor) || `${anchor.label}-${idx}`;
                  return (
                    <div
                      key={anchorKey}
                      className="flex items-center gap-2 pl-1.5 pr-1.5 py-1 border border-[#8b7355]/55 dark:border-[#524536] bg-[#fdfaf3] dark:bg-[#191511] max-w-[260px]"
                    >
                      <div className="relative w-12 h-7 shrink-0 bg-[#1a1511] overflow-hidden border border-[#8b7355]/40">
                        {preview ? (
                          <img
                            src={preview}
                            alt={anchor.label}
                            className={cn(
                              "w-full h-full",
                              cat === "cover" ? "object-contain" : "object-cover",
                            )}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <ImageIcon className="w-3.5 h-3.5 text-[#8b7355]" />
                          </div>
                        )}
                        <span className="absolute top-0 left-0 px-1 text-[9px] font-bold bg-[#1a1109]/85 text-amber-200 leading-tight">
                          #{idx + 1}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[11px] font-semibold text-[#1a1109] dark:text-[#faf4ec] truncate"
                          title={anchor.label}
                        >
                          {anchor.label}
                        </div>
                        <div className="text-[9px] uppercase tracking-wider text-[#6a5237] dark:text-[#b8a58c]">
                          {cat === "cover"
                            ? isUsingCustomStyleGuide
                              ? "Cover"
                              : "Default Cover"
                            : cat === "chapter"
                              ? "Chapter Art"
                              : cat === "scene"
                                ? "Scene Art"
                                : cat === "page"
                                  ? "Stage Art"
                                  : "Background"}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          const remaining = effectiveStyleAnchors.filter((_, i) => i !== idx);
                          persistCustomStyleAnchors(remaining);
                        }}
                        aria-label={`Remove ${anchor.label} from style guide`}
                        className="p-0.5 text-[#6a5237] dark:text-[#b5a48e] hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Target Scope & Legacy Brute-Force Toggle Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#2a1c0e] dark:text-[#e6d7c3]">
          <span className="font-bold uppercase tracking-wider text-[11px] text-[#4a341c] dark:text-[#f0dfc6]">
            Active Scope:
          </span>
          <span className="font-semibold">{targetScopeInfo.label}</span>
          {novelData && (
            <span className="text-[#4a3928] dark:text-[#cfc3b3]">
              · {targetScopeInfo.scenesCount}{" "}
              {targetScopeInfo.scenesCount === 1 ? "scene" : "scenes"} ·{" "}
              {targetScopeInfo.pagesCount}{" "}
              {targetScopeInfo.pagesCount === 1 ? "page" : "pages"}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowLegacyControls((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6] hover:underline cursor-pointer"
        >
          {showLegacyControls ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
          Manual Fixed-Interval Generators (Chapter / Scene / Every Page)
        </button>
      </div>

      {isPlanOutdatedForSettings && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-500/15 border border-amber-600/45 text-xs text-amber-950 dark:text-amber-200">
          <span>
            Harness settings changed since the last analysis — click{" "}
            <strong>Re-Analyze {targetScopeInfo.shortLabel} Shifts</strong> to
            refresh the storyboard plan.
          </span>
        </div>
      )}

      {showLegacyControls && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#96784e]/40 dark:border-[#352c23]">
          <Button
            onClick={onGenerateAllChapters}
            disabled={isBusy || !novelData}
            variant={
              confirmBatchData?.active && confirmBatchData.type === "chapters"
                ? "destructive"
                : "outline"
            }
            className={cn(
              "rounded-none cursor-pointer h-9 px-3 justify-start",
              confirmBatchData?.active && confirmBatchData.type === "chapters"
                ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                : "bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white",
            )}
          >
            <BookOpen className="w-3.5 h-3.5 mr-2" />
            <span className="text-[11px] uppercase font-bold tracking-wider">
              {confirmBatchData?.active && confirmBatchData.type === "chapters"
                ? `Confirm (${confirmBatchData.count})`
                : "All Chapters"}
            </span>
          </Button>

          <Button
            onClick={onGenerateAllScenes}
            disabled={isBusy || !novelData}
            variant={
              confirmBatchData?.active && confirmBatchData.type === "scenes"
                ? "destructive"
                : "outline"
            }
            className={cn(
              "rounded-none cursor-pointer h-9 px-3 justify-start",
              confirmBatchData?.active && confirmBatchData.type === "scenes"
                ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                : "bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white",
            )}
          >
            <Layers className="w-3.5 h-3.5 mr-2" />
            <span className="text-[11px] uppercase font-bold tracking-wider">
              {confirmBatchData?.active && confirmBatchData.type === "scenes"
                ? `Confirm (${confirmBatchData.count})`
                : "All Scenes"}
            </span>
          </Button>

          <Button
            onClick={onGenerateAllPages}
            disabled={isBusy || !novelData}
            variant={
              confirmBatchData?.active && confirmBatchData.type === "pages"
                ? "destructive"
                : "outline"
            }
            className={cn(
              "rounded-none cursor-pointer h-9 px-3 justify-start",
              confirmBatchData?.active && confirmBatchData.type === "pages"
                ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                : "bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] dark:border-[#a88b67] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white",
            )}
          >
            <Sparkles className="w-3.5 h-3.5 mr-2" />
            <span className="text-[11px] uppercase font-bold tracking-wider">
              {confirmBatchData?.active && confirmBatchData.type === "pages"
                ? `Confirm (${confirmBatchData.count})`
                : "Every Page (Brute Force)"}
            </span>
          </Button>
        </div>
      )}

      {/* Saved Checkpoint Auto-Recovery Banner (survives page refreshes / halted runs) */}
      {savedCheckpoint && !plan && !isBusy && (() => {
        const cpMissing = getMissingOrFailedBeatIds(
          savedCheckpoint.plan,
          savedCheckpoint.beatProgressMap || {},
        );
        const cpDone = savedCheckpoint.plan.beats.length - cpMissing.length;
        const cpErrors = Object.values(savedCheckpoint.beatProgressMap || {}).filter(
          (p) => p.status === "error",
        ).length;
        return (
          <div className="p-3 bg-amber-500/15 dark:bg-amber-950/35 border border-amber-700/55 dark:border-amber-500/45 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-amber-950 dark:text-amber-100">
                  <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span>
                    Saved Checkpoint Found ({savedCheckpoint.runStatus.replace(/_/g, " ")}) ·{" "}
                    {cpDone}/{savedCheckpoint.plan.beats.length} beats completed
                    {cpErrors > 0 ? ` · ${cpErrors} failed` : ""}
                  </span>
                </div>
                <p className="text-[11px] text-[#4a341c] dark:text-amber-200/85">
                  Saved {new Date(savedCheckpoint.savedAt).toLocaleString()} ·{" "}
                  {STAGE_IMAGE_MODEL_PRESETS[savedCheckpoint.modelPreset]?.shortLabel || savedCheckpoint.modelPreset}
                  {savedCheckpoint.progressiveLayering ? " · Progressive Layering" : ""}
                </p>
                {savedCheckpoint.haltReason && (
                  <p className="text-[11px] text-red-900 dark:text-red-300 font-medium">
                    Last halt: {savedCheckpoint.haltReason}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {cpMissing.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleRestoreCheckpoint(savedCheckpoint, true)}
                    className="h-8 px-3 rounded-none cursor-pointer bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold uppercase tracking-wider"
                  >
                    <Wrench className="w-3.5 h-3.5 mr-1.5" />
                    Restore &amp; Patch Missing ({cpMissing.length})
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleRestoreCheckpoint(savedCheckpoint, false)}
                  className="h-8 px-2.5 rounded-none cursor-pointer bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355] text-[#2a1c0e] dark:text-[#f5efe6] text-[11px] font-bold uppercase tracking-wider"
                >
                  Load Plan &amp; Logs
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleClearSavedCheckpoint}
                  title="Discard saved checkpoint"
                  className="h-8 px-2 rounded-none cursor-pointer text-[#6b5a47] dark:text-[#a89b8b] hover:text-red-700 dark:hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Analysis / Rewind Progress Banner */}
      {(isAnalyzing || isRewinding) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-white/55 dark:bg-[#211c18] border border-[#8b7355]/40 text-xs text-[#21150c] dark:text-[#f5efe6]">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Loader2 className="w-4 h-4 animate-spin text-[#8b7355] dark:text-[#d4b88c] shrink-0" />
            <span className="font-medium truncate">
              {analysisProgress
                ? `${isRewinding ? "Re-directing" : "Analyzing"} Slice ${analysisProgress.currentChapter} of ${analysisProgress.totalChapters}: ${analysisProgress.chapterTitle}...`
                : isRewinding
                  ? "Harvesting pre-generated assets and re-directing storyboard from rewind point..."
                  : "Reading story text to detect setting and action transitions..."}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] text-[#6b5a47] dark:text-[#a89b8b]">
              {analysisElapsedSec}s
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleHalt}
              className="h-7 px-2.5 rounded-none cursor-pointer border-red-600/50 text-red-700 dark:text-red-400 hover:bg-red-500/15 text-[10px] font-bold uppercase tracking-wider"
            >
              <X className="w-3 h-3 mr-1" />
              Stop
            </Button>
          </div>
        </div>
      )}

      {/* Rewind Summary Banner */}
      {rewindSummary && !isRewinding && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-teal-500/15 border border-teal-600/45 text-xs text-teal-950 dark:text-teal-200">
          <div className="flex items-center gap-2 min-w-0">
            <Rewind className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
            <span>{rewindSummary}</span>
          </div>
          {plan && missingOrFailedBeatIds.length > 0 && !isBusy && (
            <Button
              type="button"
              size="sm"
              onClick={() => handleExecutePlan({ onlyMissingOrFailed: true })}
              className="h-7 px-2.5 rounded-none cursor-pointer bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-bold uppercase tracking-wider shrink-0"
            >
              <Play className="w-3 h-3 mr-1" />
              Generate Pending Tail ({missingOrFailedBeatIds.length})
            </Button>
          )}
        </div>
      )}

      {/* Circuit Breaker Halt / Patch Recovery Banner */}
      {haltBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-red-500/15 border border-red-600/50 text-xs text-red-950 dark:text-red-200">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div className="space-y-0.5">
              <div className="font-bold">
                Generation Auto-Halted to Prevent Wasted API Calls
                {haltBanner.category ? ` (${haltBanner.category})` : ""}
              </div>
              <div className="text-[11px] leading-snug">{haltBanner.reason}</div>
              <div className="text-[11px] opacity-85">
                All completed beats, layers, and page bindings are saved in the checkpoint. Fix the underlying issue (or edit a failed beat&apos;s prompt) and patch only the missing pieces below.
              </div>
            </div>
          </div>
          {plan && missingOrFailedBeatIds.length > 0 && !isBusy && (
            <Button
              type="button"
              size="sm"
              onClick={() => handleExecutePlan({ onlyMissingOrFailed: true })}
              className="h-8 px-3 rounded-none cursor-pointer bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold uppercase tracking-wider shrink-0"
            >
              <Wrench className="w-3.5 h-3.5 mr-1.5" />
              Patch Missing Beats ({missingOrFailedBeatIds.length})
            </Button>
          )}
        </div>
      )}

      {/* Error Banner */}
      {analysisError && (
        <div className="flex items-center gap-2 px-3 py-2 bg-red-500/15 border border-red-500/40 text-xs text-red-900 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{analysisError}</span>
        </div>
      )}

      {/* Execution Summary Banner + One-Click Patch Missing Action */}
      {executionSummary && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-950 dark:text-emerald-300">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{executionSummary}</span>
          </div>
          {plan && missingOrFailedBeatIds.length > 0 && hasExecutionHistoryInPlan && !isBusy && !haltBanner && (
            <Button
              type="button"
              size="sm"
              onClick={() => handleExecutePlan({ onlyMissingOrFailed: true })}
              className="h-7 px-2.5 rounded-none cursor-pointer bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-bold uppercase tracking-wider shrink-0"
            >
              <Wrench className="w-3 h-3 mr-1" />
              Patch Missing ({missingOrFailedBeatIds.length})
            </Button>
          )}
        </div>
      )}

      {/* Structured Run Log & Error Diagnostics Drawer */}
      {runLogs.length > 0 && (
        <div className="border border-[#96784e]/50 dark:border-[#463b2f] bg-[#f6efe2]/85 dark:bg-[#191512]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setShowRunLogs((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2a1c0e] dark:text-[#f0dfc6] hover:underline cursor-pointer"
            >
              {showRunLogs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <FileText className="w-3.5 h-3.5 text-[#8b5a2b] dark:text-[#e2b675]" />
              <span>
                Run Status &amp; Error Log ({runLogs.length} entries
                {runLogErrorCount > 0 ? ` · ${runLogErrorCount} warnings/errors` : ""})
              </span>
            </button>
            <div className="flex items-center gap-1.5">
              {showRunLogs && (
                <div className="inline-flex border border-[#8b7355]/50 text-[10px] font-bold uppercase">
                  <button
                    type="button"
                    onClick={() => setLogFilter("all")}
                    className={cn(
                      "px-2 py-0.5 cursor-pointer",
                      logFilter === "all"
                        ? "bg-[#6f583c] text-white"
                        : "text-[#4a341c] dark:text-[#cfc3b3]",
                    )}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogFilter("errors")}
                    className={cn(
                      "px-2 py-0.5 cursor-pointer",
                      logFilter === "errors"
                        ? "bg-red-700 text-white"
                        : "text-[#4a341c] dark:text-[#cfc3b3]",
                    )}
                  >
                    Errors ({runLogErrorCount})
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={handleExportDiagnosticsLog}
                title="Download structured JSON diagnostics log (status counts, HTTP codes, error categories, beat timings) to help improve prompts & reliability"
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold uppercase tracking-wider bg-white/70 dark:bg-[#241e19] border border-[#8b7355]/60 text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer"
              >
                <Download className="w-3 h-3" /> Export Log JSON
              </button>
            </div>
          </div>

          {showRunLogs && (
            <div className="max-h-60 overflow-y-auto border-t border-[#96784e]/40 dark:border-[#352c23] divide-y divide-[#96784e]/25 dark:divide-[#2c241d] font-mono text-[11px]">
              {runLogs
                .filter((entry) =>
                  logFilter === "errors" ? entry.level === "error" || entry.level === "warn" : true,
                )
                .slice()
                .reverse()
                .map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      "px-3 py-1.5 space-y-0.5",
                      entry.level === "error"
                        ? "bg-red-500/10 text-red-950 dark:text-red-200"
                        : entry.level === "warn"
                          ? "bg-amber-500/10 text-amber-950 dark:text-amber-200"
                          : entry.level === "success"
                            ? "text-emerald-950 dark:text-emerald-200"
                            : "text-[#3a2c1d] dark:text-[#d5c8b6]",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="opacity-65">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="uppercase font-bold px-1 py-0.2 bg-black/10 dark:bg-white/10 text-[9px]">
                        {entry.phase}
                      </span>
                      {entry.beatLabel && (
                        <span className="font-semibold">{entry.beatLabel}</span>
                      )}
                      {typeof entry.httpStatus === "number" && (
                        <span className="px-1 bg-red-600/20 text-red-900 dark:text-red-300 font-bold text-[9px]">
                          HTTP {entry.httpStatus}
                        </span>
                      )}
                      {entry.errorCategory && (
                        <span className="px-1 bg-amber-600/20 text-amber-950 dark:text-amber-200 font-bold text-[9px]">
                          {entry.errorCategory}
                        </span>
                      )}
                      {typeof entry.durationMs === "number" && (
                        <span className="opacity-65 text-[10px]">
                          {(entry.durationMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                    <div className="leading-snug break-words">{entry.message}</div>
                    {entry.errorDetail && entry.errorDetail !== entry.message && (
                      <div className="text-[10px] opacity-80 break-words">
                        Detail: {entry.errorDetail}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Storyboard Plan Metrics & Editable Beat Timeline */}
      {plan && stats && (
        <div className="space-y-3 pt-2 border-t border-[#96784e]/50 dark:border-[#352c23]">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <div className="px-3 py-2 bg-[#f6efe2] dark:bg-[#241e19] border border-[#96784e]/55 dark:border-[#463b2f]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4a341c] dark:text-[#f0dfc6]">
                Images to Generate
              </div>
              <div className="text-lg font-serif font-bold text-[#1a1109] dark:text-[#faf4ec] flex items-baseline gap-2">
                <span>{stats.imagesToGenerate}</span>
                <span
                  className={cn(
                    "text-[10px] font-sans font-bold",
                    plan.pacing === "per_page"
                      ? "text-indigo-800 dark:text-indigo-300"
                      : "text-emerald-800 dark:text-emerald-400",
                  )}
                >
                  {plan.pacing === "per_page"
                    ? "1:1 exact story page match"
                    : `${stats.savingsPct}% fewer than per-page`}
                </span>
              </div>
              <div className="text-[11px] text-[#4a3928] dark:text-[#cfc3b3]">
                <strong className="text-[#21150c] dark:text-[#faf4ec]">
                  ~${(stats.imagesToGenerate * selectedPresetMeta.costPerImageUsd).toFixed(
                    selectedPresetMeta.costPerImageUsd < 0.01 ? 3 : 2,
                  )}
                </strong>{" "}
                ({selectedPresetMeta.shortLabel})
              </div>
            </div>

            <div className="px-3 py-2 bg-[#f6efe2] dark:bg-[#241e19] border border-[#96784e]/55 dark:border-[#463b2f]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4a341c] dark:text-[#f0dfc6]">
                Stage Action Illustrations
              </div>
              <div className="text-lg font-serif font-bold text-[#1a1109] dark:text-[#faf4ec] flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>{stats.actionIllustrationBeats}</span>
              </div>
              <div className="text-[11px] text-[#4a3928] dark:text-[#cfc3b3]">
                {stats.uniqueNewBeats - stats.actionIllustrationBeats} environmental backdrops
              </div>
            </div>

            <div className="px-3 py-2 bg-[#f6efe2] dark:bg-[#241e19] border border-[#96784e]/55 dark:border-[#463b2f]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4a341c] dark:text-[#f0dfc6]">
                {plan.pacing === "per_page" ? "Every Page Tailored" : "Held Steady Across Pages"}
              </div>
              <div className="text-lg font-serif font-bold text-[#1a1109] dark:text-[#faf4ec]">
                {plan.pacing === "per_page"
                  ? `${stats.totalBeats} / ${stats.totalPages}`
                  : `${stats.heldPagesCount} / ${stats.totalPages}`}
              </div>
              <div className="text-[11px] text-[#4a3928] dark:text-[#cfc3b3]">
                {plan.pacing === "per_page"
                  ? "unique bespoke visual per page"
                  : `${stats.totalBeats} total visual beats`}
              </div>
            </div>

            <div className="px-3 py-2 bg-[#f6efe2] dark:bg-[#241e19] border border-[#96784e]/55 dark:border-[#463b2f]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4a341c] dark:text-[#f0dfc6]">
                Reused Without Regenerating
              </div>
              <div className="text-lg font-serif font-bold text-[#1a1109] dark:text-[#faf4ec]">
                {stats.returningLocationReuses + stats.existingAnchorReuses}
              </div>
              <div className="text-[11px] text-[#4a3928] dark:text-[#cfc3b3]">
                {stats.returningLocationReuses} returning · {stats.existingAnchorReuses} existing
                {stats.recycledPreGeneratedCount > 0
                  ? ` · ${stats.recycledPreGeneratedCount} recycled`
                  : ""}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowTimeline((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#3a2714] dark:text-[#f0dfc6] hover:underline cursor-pointer"
              >
                {showTimeline ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                Storyboard Timeline ({plan.beats.length} Visual Beats)
                {plan.usedFallbackHeuristic ? " · Heuristic Fallback Used" : ""}
              </button>

              {!isBusy && plan.beats.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setRewindTargetBeatIndex((prev) => (prev === 0 ? null : 0))
                  }
                  title="Regenerate the entire storyboard plan with a fresh creative direction note while optionally recycling pre-generated S3 stage assets"
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer transition-colors",
                    rewindTargetBeatIndex === 0
                      ? "bg-teal-700 text-white border-teal-700"
                      : "bg-teal-500/15 dark:bg-teal-950/35 border-teal-700/50 text-teal-950 dark:text-teal-200 hover:bg-teal-600/25",
                  )}
                >
                  <Rewind className="w-3 h-3" />
                  Full Plan Rewind / Re-Direct
                </button>
              )}
            </div>

            {totalTimelinePages > 1 && showTimeline && (
              <div className="flex items-center gap-2 text-[11px] font-bold text-[#3a2714] dark:text-[#f0dfc6]">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeTimelinePage <= 1}
                  onClick={() => setTimelinePage((p) => Math.max(1, p - 1))}
                  className="h-7 px-2.5 text-[11px] rounded-none bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355]/60 text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white"
                >
                  Prev
                </Button>
                <span>
                  Page {safeTimelinePage} / {totalTimelinePages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeTimelinePage >= totalTimelinePages}
                  onClick={() =>
                    setTimelinePage((p) => Math.min(totalTimelinePages, p + 1))
                  }
                  className="h-7 px-2.5 text-[11px] rounded-none bg-[#f6efe2] dark:bg-[#241e19] border-[#8b7355]/60 text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355] hover:text-white"
                >
                  Next
                </Button>
              </div>
            )}
          </div>

          {/* Inline Full / Partial Rewind & Asset Recycling Drawer */}
          {rewindTargetBeatIndex !== null && !isBusy && (
            <div className="p-3 bg-teal-500/12 dark:bg-teal-950/30 border border-teal-700/55 dark:border-teal-500/45 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-950 dark:text-teal-100">
                    <Rewind className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span>
                      {rewindTargetBeatIndex === 0
                        ? "Full Plan Regeneration (Rewind to Beat #1)"
                        : `Partial Rewind From Beat #${rewindTargetBeatIndex + 1} — "${plan.beats[rewindTargetBeatIndex]?.locationName || "Selected Beat"}"`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#2a3b36] dark:text-teal-200/85">
                    {rewindTargetBeatIndex === 0
                      ? "Re-directs every page in the active scope from scratch with Gemini."
                      : `Locks Beats #1–#${rewindTargetBeatIndex} (preserving their completed stage images, progressive layers, and page bindings) and re-directs only Beats #${rewindTargetBeatIndex + 1}–#${plan.beats.length}.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRewindTargetBeatIndex(null)}
                  className="text-[10px] font-bold uppercase tracking-wider text-teal-900 dark:text-teal-300 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={rewindDirectionNote}
                  onChange={(e) => setRewindDirectionNote(e.target.value)}
                  placeholder="Optional creative direction for the regenerated beats (e.g. slower pacing, focus on close-up action beats, reuse earlier parlor base set)..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white/90 dark:bg-[#141210] border border-teal-700/45 dark:border-teal-500/45 text-[#1a1109] dark:text-[#faf4ec] placeholder:text-[#6b5a47] dark:placeholder:text-[#8c7e6f] focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-teal-950 dark:text-teal-100 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={recyclePreGeneratedAssets}
                    onChange={(e) => setRecyclePreGeneratedAssets(e.target.checked)}
                    className="w-3.5 h-3.5 accent-teal-700 cursor-pointer"
                  />
                  <Recycle className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>
                    Incorporate &amp; recycle pre-generated S3 &amp; prior-pass stage assets (0 AI cost for matches)
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleRewindAndRegenerate(rewindTargetBeatIndex, false)}
                    className="h-8 px-3 rounded-none cursor-pointer bg-[#f6efe2] dark:bg-[#241e19] border-teal-700/65 text-teal-950 dark:text-teal-100 hover:bg-teal-700 hover:text-white text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Wand2 className="w-3 h-3 mr-1.5" />
                    Re-Plan Only
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleRewindAndRegenerate(rewindTargetBeatIndex, true)}
                    className="h-8 px-3 rounded-none cursor-pointer bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Play className="w-3 h-3 mr-1.5" />
                    {rewindTargetBeatIndex === 0
                      ? "Re-Plan & Generate All"
                      : "Re-Plan & Generate Tail"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {showTimeline && (
            <div className="space-y-2 max-h-[420px] overflow-y-auto custom-scrollbar pr-1">
              {visibleBeats.map((beat, localIdx) => {
                const globalIdx = (safeTimelinePage - 1) * BEATS_PER_PAGE + localIdx;
                const meta = CHANGE_TYPE_META[beat.changeType] || CHANGE_TYPE_META.location;
                const Icon = meta.Icon;
                const progress = beatProgressMap[beat.id];
                const isPromptExpanded = Boolean(expandedPromptBeatIds[beat.id]);
                const isRefineExpanded = Boolean(expandedRefineBeatIds[beat.id]);
                const isLayersExpanded = Boolean(expandedLayerBeatIds[beat.id]);
                const isArchiveExpanded = Boolean(expandedArchiveBeatIds[beat.id]);
                const refineSession = beatRefineSessions[beat.id];
                const isRefiningBeat = Boolean(refiningBeatIds[beat.id]);
                const beatRefineError = beatRefineErrors[beat.id];
                const beatLayers = beatLayersMap[beat.id] || [];
                const layerVersion = beatLayerVersionMap[beat.id] || refineSession?.version || 1;
                const beatLiveS3Key =
                  refineSession?.s3Path ||
                  extractS3KeyFromAssetUrl(beat.existingAnchorUrl) ||
                  `novels/${novelId}/pages/${assetFilter}/${beat.anchorPage.pageKey}.jpg`;
                const canInspectArchive = Boolean(
                  beat.decision === "new" &&
                    (refineSession || beat.existingAnchorUrl || progress?.status === "success"),
                );
                const canRefineBeat = Boolean(
                  selectedPresetMeta.supportsConversationalRefinement &&
                    beat.decision === "new" &&
                    (refineSession || beat.existingAnchorUrl),
                );
                const canEditLayersBeat = Boolean(
                  selectedPresetMeta.supportsLayeredOutput &&
                    beat.decision === "new" &&
                    (refineSession || beat.existingAnchorUrl || beatLayers.length > 0),
                );
                const refinePreviewUrl = refineSession
                  ? `${refineSession.assetUrl}&v=${refineSession.version}`
                  : beat.existingAnchorUrl;
                const baseCompositeUrl = refineSession?.assetUrl || beat.existingAnchorUrl;
                const isCraftingBeat = Boolean(craftingBeatIds[beat.id]);
                const beatCraftError = beatCraftErrors[beat.id];
                const isAction = beat.visualKind === "action_illustration";

                return (
                  <div
                    key={beat.id}
                    className={cn(
                      "p-3 border bg-white/55 dark:bg-[#211c18] transition-colors",
                      isAction
                        ? "border-amber-600/50 dark:border-amber-500/40"
                        : "border-[#96784e]/45 dark:border-[#352c23]",
                    )}
                  >
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold text-[#8b7355] dark:text-[#d4b88c]">
                            #{globalIdx + 1} · {formatBeatRange(beat)}
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[#e8dec9] dark:bg-[#141210] text-[#5c4d3c] dark:text-[#cfc3b3]">
                            {beat.coveredPages.length}{" "}
                            {beat.coveredPages.length === 1 ? "page" : "pages"}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                              meta.badgeClass,
                            )}
                          >
                            <Icon className="w-2.5 h-2.5" />
                            {meta.label}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                              isAction
                                ? "bg-amber-600/20 text-amber-950 dark:text-amber-200 border-amber-600/45"
                                : "bg-stone-500/10 text-stone-800 dark:text-stone-300 border-stone-500/30",
                            )}
                          >
                            {isAction ? (
                              <>
                                <Film className="w-2.5 h-2.5" /> Stage Action Illustration
                              </>
                            ) : (
                              <>
                                <ImageIcon className="w-2.5 h-2.5" /> Environment Backdrop
                              </>
                            )}
                          </span>
                          {!overwriteBatchExisting &&
                            beat.decision === "new" &&
                            beat.existingAnchorUrl && (
                              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                                Existing Anchor
                              </span>
                            )}
                          {beat.layerAction && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                                beat.layerAction === "establish_base"
                                  ? "bg-stone-600/15 text-stone-900 dark:text-stone-200 border-stone-600/40"
                                  : beat.layerAction === "add_layer"
                                    ? "bg-amber-500/20 text-amber-950 dark:text-amber-200 border-amber-600/50"
                                    : beat.layerAction === "replace_layer"
                                      ? "bg-sky-500/20 text-sky-950 dark:text-sky-200 border-sky-600/45"
                                      : beat.layerAction === "remove_layer"
                                        ? "bg-emerald-500/20 text-emerald-950 dark:text-emerald-200 border-emerald-600/45"
                                        : "bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/35",
                              )}
                              title={
                                beat.layerLabel
                                  ? `Layer slot: ${beat.layerId || beat.layerKind} (${beat.layerLabel})`
                                  : undefined
                              }
                            >
                              <Layers className="w-2.5 h-2.5" />
                              {beat.layerAction === "establish_base"
                                ? "Layer 0 Base Set"
                                : beat.layerAction === "add_layer"
                                  ? `+ Layer: ${beat.layerLabel || beat.layerKind || "Overlay"}`
                                  : beat.layerAction === "replace_layer"
                                    ? `Swap: ${beat.layerLabel || beat.layerKind || "Layer"}`
                                    : beat.layerAction === "remove_layer"
                                      ? `− Hide: ${beat.layerLabel || beat.layerId || "Layer"} (Free)`
                                      : "Reuse Layer Stack"}
                            </span>
                          )}
                          {beatLayers.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-amber-500/15 text-amber-950 dark:text-amber-200 border border-amber-600/40">
                              <Layers className="w-2.5 h-2.5" />
                              {beatLayers.length} Layers
                            </span>
                          )}
                          {beat.lockedPrefix && (
                            <span
                              className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-stone-500/15 text-stone-800 dark:text-stone-200 border border-stone-500/40"
                              title="Preserved from before the partial rewind point"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              Locked Prefix
                            </span>
                          )}
                          {beat.recycledAssetUrl && (
                            <span
                              className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-teal-500/15 text-teal-900 dark:text-teal-200 border border-teal-600/45"
                              title={
                                beat.recycledFromLabel
                                  ? `Recycled pre-generated asset: ${beat.recycledFromLabel}`
                                  : "Recycled pre-generated S3 asset"
                              }
                            >
                              <Recycle className="w-2.5 h-2.5" />
                              {beat.decision === "reuse" ? "Recycled Asset" : "Recycled Base Set"}
                            </span>
                          )}
                          {progress?.qaCritique && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                                progress.qaAutoFixed
                                  ? "bg-sky-500/15 text-sky-900 dark:text-sky-200 border-sky-600/40"
                                  : "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200 border-emerald-600/40",
                              )}
                              title={progress.qaCritique}
                            >
                              <ShieldCheck className="w-2.5 h-2.5" />
                              {progress.qaAutoFixed ? "QA Auto-Fixed" : "QA Passed"}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-xs font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
                            {beat.locationName}
                          </span>
                          <span className="text-[10px] text-[#7a6855] dark:text-[#a89b8b]">
                            ({beat.indoorOutdoor} · {beat.timeOfDay})
                          </span>
                        </div>

                        {beat.plotPoint && (
                          <div className="flex items-start gap-1.5 text-[11px] text-[#2a1c0e] dark:text-[#f3e6d3] leading-snug">
                            <Target className="w-3 h-3 mt-0.5 shrink-0 text-[#8b5a2b] dark:text-[#e2b675]" />
                            <span>
                              <strong className="font-bold uppercase tracking-wider text-[10px] text-[#5c3d1e] dark:text-[#e2b675] mr-1">
                                Plot Point:
                              </strong>
                              {beat.plotPoint}
                            </span>
                          </div>
                        )}

                        {selectedPresetMeta.supportsReferenceGrounding &&
                          enableReferenceGrounding &&
                          beat.decision === "new" &&
                          (() => {
                            const explicitlyEmptyBackdrop =
                              beat.visualKind === "environment" &&
                              /\bno\s+(foreground\s+)?characters?\b|\bempty\s+(environmental\s+)?backdrop\b/i.test(
                                beat.visualPrompt,
                              );
                            const matchedRefs = explicitlyEmptyBackdrop
                              ? []
                              : matchCharacterSpritesForBeat(
                                  beat,
                                  characterSprites,
                                  selectedPresetMeta.maxCharacterRefs,
                                );
                            return (
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#5c3d1e] dark:text-[#e2b675]">
                                <Users className="w-3 h-3 shrink-0" />
                                <span className="font-bold uppercase tracking-wider">
                                  Refs:
                                </span>
                                <span className="px-1.5 py-0.5 bg-[#f3e6cf] dark:bg-[#2a2117] border border-[#8b5a2b]/35 dark:border-[#c99d5e]/35 text-[#3a220b] dark:text-[#f5ddb8]">
                                  {globalIdx === 0
                                    ? initialStyleAnchor
                                      ? "Cover Style Anchor"
                                      : "Style Origin"
                                    : selectedPresetMeta.maxContinuityRefs > 1
                                      ? `Style + ${selectedPresetMeta.maxContinuityRefs} Storyboard Frames`
                                      : "Style Anchor + Continuity"}
                                </span>
                                {matchedRefs.map((ref) => (
                                  <span
                                    key={ref.id}
                                    className="px-1.5 py-0.5 bg-amber-500/15 border border-amber-600/35 text-amber-950 dark:text-amber-200 font-semibold"
                                  >
                                    {ref.name}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}

                        <p className="text-[11px] text-[#4e3f30] dark:text-[#cfc3b3] leading-snug">
                          {beat.reason}
                        </p>
                      </div>

                      {/* Per-Beat Quick Controls & Status */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {progress ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold">
                            {progress.status === "pending" && (
                              <span className="text-[#8b7355] dark:text-[#d4b88c] opacity-70">
                                QUEUED
                              </span>
                            )}
                            {progress.status === "generating" && (
                              <span className="text-sky-700 dark:text-sky-400 flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                {progress.message || "GENERATING..."}
                              </span>
                            )}
                            {progress.status === "success" && (
                              <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                <CheckCircle className="w-3 h-3" />
                                {refineSession && refineSession.turnCount > 1
                                  ? `UPDATED (T${refineSession.turnCount})`
                                  : "UPLOADED"}
                              </span>
                            )}
                            {progress.status === "reused" && (
                              <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                <RotateCcw className="w-3 h-3" /> REUSED
                              </span>
                            )}
                            {progress.status === "skipped" && (
                              <span className="text-[#8b7355] dark:text-[#d4b88c]">
                                KEPT EXISTING
                              </span>
                            )}
                            {progress.status === "error" && (
                              <span
                                className="text-red-600 dark:text-red-400 flex items-center gap-1"
                                title={progress.message}
                              >
                                <AlertCircle className="w-3 h-3" />
                                ERROR
                                {progress.httpStatus ? ` (${progress.httpStatus})` : ""}
                              </span>
                            )}
                            {(progress.status === "error" || progress.status === "pending") && !isBusy && (
                              <button
                                type="button"
                                onClick={() => handleRetrySingleBeat(beat)}
                                title="Hydrate prior locked layers and retry/patch just this single beat"
                                className="font-sans px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-amber-700 hover:bg-amber-800 text-white cursor-pointer inline-flex items-center gap-1"
                              >
                                {retryingBeatId === beat.id ? (
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-2.5 h-2.5" />
                                )}
                                {progress.status === "error" ? "Retry Beat" : "Generate Beat"}
                              </button>
                            )}
                            {progress.status === "error" && beat.decision === "new" && !isBusy && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPromptBeatIds((prev) => ({
                                    ...prev,
                                    [beat.id]: !prev[beat.id],
                                  }))
                                }
                                className="font-sans px-2 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f6efe2] dark:bg-[#2a231d] border border-[#8b7355]/60 text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer"
                              >
                                {isPromptExpanded ? "Hide Prompt" : "Edit Prompt"}
                              </button>
                            )}
                            {canEditLayersBeat && !isBusy && (
                              <button
                                type="button"
                                disabled={Boolean(splittingLayerBeatIds[beat.id] || editingLayerBeatIds[beat.id])}
                                onClick={() => handleToggleLayerStudio(beat)}
                                title="Split into Foreground, Background, and Text layers and modify individual layers without degrading the rest"
                                className="font-sans px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-amber-600/20 dark:bg-amber-500/20 border border-amber-700/55 dark:border-amber-400/50 text-amber-950 dark:text-amber-200 hover:bg-amber-600/30 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Layers className="w-2.5 h-2.5" />
                                {isLayersExpanded
                                  ? "Hide Layers"
                                  : beatLayers.length > 0
                                    ? `Layers (${beatLayers.length})`
                                    : "Split Layers"}
                              </button>
                            )}
                            {canRefineBeat && !isBusy && (
                              <button
                                type="button"
                                disabled={isRefiningBeat}
                                onClick={() =>
                                  setExpandedRefineBeatIds((prev) => ({
                                    ...prev,
                                    [beat.id]: !prev[beat.id],
                                  }))
                                }
                                title="Iteratively refine this stage image with GPT Image 2.5 Flare across conversational turns"
                                className="font-sans px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-indigo-600/15 dark:bg-indigo-500/20 border border-indigo-600/45 dark:border-indigo-400/50 text-indigo-950 dark:text-indigo-200 hover:bg-indigo-600/25 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <MessageSquare className="w-2.5 h-2.5" />
                                {isRefineExpanded
                                  ? "Hide Refine"
                                  : `Refine${refineSession ? ` (T${refineSession.turnCount})` : ""}`}
                              </button>
                            )}
                            {!isBusy && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRewindTargetBeatIndex((prev) =>
                                    prev === globalIdx ? null : globalIdx,
                                  )
                                }
                                title={
                                  globalIdx === 0
                                    ? "Rewind and regenerate the full storyboard plan from Beat #1"
                                    : `Lock Beats #1–#${globalIdx} and re-direct the storyboard from Beat #${globalIdx + 1} onward`
                                }
                                className={cn(
                                  "font-sans px-2 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer inline-flex items-center gap-1",
                                  rewindTargetBeatIndex === globalIdx
                                    ? "bg-teal-700 text-white border-teal-700"
                                    : "bg-teal-500/15 dark:bg-teal-950/35 border-teal-700/50 text-teal-950 dark:text-teal-200 hover:bg-teal-600/25",
                                )}
                              >
                                <Rewind className="w-2.5 h-2.5" />
                                {globalIdx === 0 ? "Rewind All" : "Rewind Here"}
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || isCraftingBeat}
                              onClick={() => handleCraftBeatPrompt(beat, globalIdx)}
                              title="Read every page in this beat and craft a custom stage image prompt zeroed in on the exact plot point"
                              className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f3e6cf] dark:bg-[#2d2318] border border-[#8b5a2b]/65 dark:border-[#c99d5e]/55 text-[#3a220b] dark:text-[#f5ddb8] hover:bg-[#8b5a2b]/20 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              {isCraftingBeat ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" /> Crafting...
                                </>
                              ) : (
                                <>
                                  <Target className="w-2.5 h-2.5" /> Focus on Plot
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || isCraftingBeat}
                              onClick={() =>
                                setPlan((prev) =>
                                  prev ? toggleBeatVisualKindInPlan(prev, beat.id) : prev,
                                )
                              }
                              title="Switch between Stage View Action Illustration and Empty Environment Backdrop"
                              className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f6efe2] dark:bg-[#2a231d] border border-[#8b7355]/60 dark:border-[#6e5c48] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer disabled:opacity-50"
                            >
                              {isAction ? "Make Backdrop" : "Make Action Art"}
                            </button>

                            {beat.decision === "reuse" && (
                              <button
                                type="button"
                                disabled={isBusy || isCraftingBeat}
                                onClick={() =>
                                  setPlan((prev) =>
                                    prev ? convertReuseBeatToFresh(prev, beat.id) : prev,
                                  )
                                }
                                title="Generate a brand-new image instead of reusing the earlier location"
                                className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#eef6fb] dark:bg-[#192631] border border-sky-700/50 dark:border-sky-500/50 text-sky-950 dark:text-sky-200 hover:bg-sky-500/20 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <RefreshCw className="w-2.5 h-2.5" /> Generate Fresh
                              </button>
                            )}

                            {globalIdx > 0 && (
                              <button
                                type="button"
                                disabled={isBusy || isCraftingBeat}
                                onClick={() =>
                                  setPlan((prev) =>
                                    prev ? mergeBeatWithPrevious(prev, beat.id) : prev,
                                  )
                                }
                                title="Hold the previous beat's stage image through these pages instead of cutting"
                                className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f6efe2] dark:bg-[#2a231d] border border-[#8b7355]/60 dark:border-[#6e5c48] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Merge className="w-2.5 h-2.5" /> Hold Prev
                              </button>
                            )}

                            {canEditLayersBeat && (
                              <button
                                type="button"
                                disabled={isBusy || Boolean(splittingLayerBeatIds[beat.id] || editingLayerBeatIds[beat.id])}
                                onClick={() => handleToggleLayerStudio(beat)}
                                title="Split this stage image into separate Foreground, Background, and Text layers using Nano Banana 3"
                                className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-amber-600/20 dark:bg-amber-500/20 border border-amber-700/55 dark:border-amber-400/50 text-amber-950 dark:text-amber-200 hover:bg-amber-600/30 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Layers className="w-2.5 h-2.5" />
                                {isLayersExpanded
                                  ? "Hide Layers"
                                  : beatLayers.length > 0
                                    ? `Layers (${beatLayers.length})`
                                    : "Split Layers"}
                              </button>
                            )}

                            {canRefineBeat && (
                              <button
                                type="button"
                                disabled={isBusy || isRefiningBeat}
                                onClick={() =>
                                  setExpandedRefineBeatIds((prev) => ({
                                    ...prev,
                                    [beat.id]: !prev[beat.id],
                                  }))
                                }
                                title="Iteratively refine this existing stage image with GPT Image 2.5 Flare across conversational turns"
                                className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-indigo-600/15 dark:bg-indigo-500/20 border border-indigo-600/45 dark:border-indigo-400/50 text-indigo-950 dark:text-indigo-200 hover:bg-indigo-600/25 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <MessageSquare className="w-2.5 h-2.5" />
                                {isRefineExpanded
                                  ? "Hide Refine"
                                  : `Refine${refineSession ? ` (T${refineSession.turnCount})` : ""}`}
                              </button>
                            )}

                            {canInspectArchive && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setExpandedArchiveBeatIds((prev) => ({
                                    ...prev,
                                    [beat.id]: !prev[beat.id],
                                  }))
                                }
                                title="View archived overridden versions of this stage image stored separately in /_archive/ and restore any version safely"
                                className={cn(
                                  "px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer inline-flex items-center gap-1 disabled:opacity-50",
                                  isArchiveExpanded
                                    ? "bg-amber-800 text-white border-amber-800"
                                    : "bg-[#f6efe2] dark:bg-[#2a231d] border-[#8b7355]/60 dark:border-[#6e5c48] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20",
                                )}
                              >
                                <Archive className="w-2.5 h-2.5" />
                                {isArchiveExpanded ? "Hide Versions" : "Versions"}
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isBusy || isCraftingBeat}
                              onClick={() =>
                                setRewindTargetBeatIndex((prev) =>
                                  prev === globalIdx ? null : globalIdx,
                                )
                              }
                              title={
                                globalIdx === 0
                                  ? "Rewind and regenerate the full storyboard plan from Beat #1"
                                  : `Lock Beats #1–#${globalIdx} and re-direct the storyboard from Beat #${globalIdx + 1} onward`
                              }
                              className={cn(
                                "px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer inline-flex items-center gap-1 disabled:opacity-50",
                                rewindTargetBeatIndex === globalIdx
                                  ? "bg-teal-700 text-white border-teal-700"
                                  : "bg-teal-500/15 dark:bg-teal-950/35 border-teal-700/50 text-teal-950 dark:text-teal-200 hover:bg-teal-600/25",
                              )}
                            >
                              <Rewind className="w-2.5 h-2.5" />
                              {globalIdx === 0 ? "Rewind All" : "Rewind Here"}
                            </button>

                            {beat.decision === "new" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPromptBeatIds((prev) => ({
                                    ...prev,
                                    [beat.id]: !prev[beat.id],
                                  }))
                                }
                                className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f6efe2] dark:bg-[#2a231d] border border-[#8b7355]/60 dark:border-[#6e5c48] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer"
                              >
                                {isPromptExpanded ? "Hide Prompt" : "Edit Prompt"}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {progress?.status === "error" && progress.message && (
                      <div className="mt-2 px-2.5 py-1.5 bg-red-500/12 border border-red-500/40 text-[11px] text-red-900 dark:text-red-200 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono font-bold uppercase text-[9px] px-1 py-0.5 bg-red-600/20">
                          {progress.errorCategory || "error"}
                          {progress.httpStatus ? ` · HTTP ${progress.httpStatus}` : ""}
                        </span>
                        <span className="break-words">{progress.message}</span>
                      </div>
                    )}

                    {isLayersExpanded && canEditLayersBeat && (
                      <NanoBananaLayerStudio
                        locationName={beat.locationName}
                        compositePreviewUrl={baseCompositeUrl}
                        version={layerVersion}
                        layers={beatLayers}
                        selectedLayerId={beatSelectedLayerId[beat.id] || ""}
                        onSelectLayerId={(id) =>
                          setBeatSelectedLayerId((prev) => ({ ...prev, [beat.id]: id }))
                        }
                        editInstruction={beatLayerEditInputs[beat.id] || ""}
                        onChangeEditInstruction={(val) =>
                          setBeatLayerEditInputs((prev) => ({ ...prev, [beat.id]: val }))
                        }
                        isLoadingSavedLayers={Boolean(loadingSavedLayerBeatIds[beat.id])}
                        isSplitting={Boolean(splittingLayerBeatIds[beat.id])}
                        isEditingLayer={Boolean(editingLayerBeatIds[beat.id])}
                        isCompositing={Boolean(compositingLayerBeatIds[beat.id])}
                        disabled={isBusy}
                        error={beatLayerErrors[beat.id]}
                        statusNote={beatLayerNotes[beat.id]}
                        onSplitLayers={() => handleSplitBeatLayers(beat)}
                        onEditSelectedLayer={() => handleEditBeatLayer(beat)}
                        onAddTextLayer={() => handleAddTextLayerSlot(beat)}
                        onToggleLayerVisibility={(layerId) =>
                          handleToggleLayerVisibility(beat, layerId)
                        }
                      />
                    )}

                    {isArchiveExpanded && canInspectArchive && (
                      <StageVersionArchiveDrawer
                        liveKey={beatLiveS3Key}
                        locationName={beat.locationName}
                        refreshToken={beatArchiveRefreshMap[beat.id] || layerVersion}
                        disabled={isBusy}
                        onRestored={async ({ liveUrl, restoredLayers }) => {
                          const nowVer = Date.now();
                          await deleteFromCache("backgrounds", liveUrl);
                          setBeatLayerVersionMap((prev) => ({ ...prev, [beat.id]: nowVer }));
                          setBeatArchiveRefreshMap((prev) => ({ ...prev, [beat.id]: nowVer }));
                          if (restoredLayers && restoredLayers.length > 0) {
                            setBeatLayersMap((prev) => ({ ...prev, [beat.id]: restoredLayers }));
                          }
                          const bindings: Record<string, string> = {};
                          for (const p of beat.coveredPages) {
                            bindings[p.pageKey] = liveUrl;
                          }
                          await onPersistPageBindings(bindings);
                          await onCompleteGeneration();
                        }}
                      />
                    )}

                    {isRefineExpanded && canRefineBeat && (
                      <div className="mt-2.5 pt-2.5 border-t border-indigo-500/30 dark:border-indigo-400/25 space-y-2">
                        <div className="flex flex-col sm:flex-row gap-2.5 items-start">
                          {refinePreviewUrl && (
                            <img
                              src={refinePreviewUrl}
                              alt={`${beat.locationName} current stage image`}
                              className="w-28 h-16 object-cover border border-[#96784e]/50 dark:border-[#463b2f] shrink-0 bg-black/20"
                            />
                          )}
                          <div className="flex-1 min-w-0 w-full space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                              <span className="font-bold uppercase tracking-wider text-indigo-950 dark:text-indigo-200 inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3" />
                                GPT Image 2.5 Flare · Iterative Refinement (Turn{" "}
                                {(refineSession?.turnCount || 1) + 1})
                              </span>
                              <span className="text-[#5c4d3c] dark:text-[#b5a795]">
                                {refineSession?.responseId
                                  ? "Chained conversation thread active"
                                  : "Grounding on current stage image"}
                              </span>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={beatRefineInputs[beat.id] || ""}
                                disabled={isBusy || isRefiningBeat}
                                onChange={(e) =>
                                  setBeatRefineInputs((prev) => ({
                                    ...prev,
                                    [beat.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleRefineBeat(beat);
                                  }
                                }}
                                placeholder="Describe iterative refinement (e.g. warm up the candlelight, move the tall clock to the right, keep character pose)..."
                                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white/85 dark:bg-[#141210] border border-indigo-600/40 dark:border-indigo-400/40 text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8b7355]/80 dark:placeholder:text-[#8c7e6f] focus:outline-none focus:border-indigo-600"
                              />
                              <button
                                type="button"
                                disabled={
                                  isBusy ||
                                  isRefiningBeat ||
                                  !(beatRefineInputs[beat.id] || "").trim()
                                }
                                onClick={() => handleRefineBeat(beat)}
                                className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider bg-indigo-700 hover:bg-indigo-800 text-white cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                              >
                                {isRefiningBeat ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" /> Refining...
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="w-3 h-3" /> Refine Image
                                  </>
                                )}
                              </button>
                            </div>

                            {refineSession?.lastInstruction && (
                              <div className="text-[10px] text-[#5c4d3c] dark:text-[#b5a795] truncate">
                                Last turn: &ldquo;{refineSession.lastInstruction}&rdquo;
                              </div>
                            )}

                            {beatRefineError && (
                              <div className="flex items-center gap-1.5 text-[11px] text-red-700 dark:text-red-300">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>{beatRefineError}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {isPromptExpanded && beat.decision === "new" && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#96784e]/30 dark:border-[#352c23] space-y-2">
                        {beat.focalVisuals && (
                          <div className="text-[11px] text-[#4e3f30] dark:text-[#d9ccba] bg-[#f6efe2]/75 dark:bg-[#191512] border border-[#96784e]/30 dark:border-[#352c23] px-2.5 py-1.5">
                            <strong className="font-bold uppercase tracking-wider text-[10px] text-[#5c3d1e] dark:text-[#e2b675] mr-1.5">
                              Focal Visuals:
                            </strong>
                            {beat.focalVisuals}
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-1.5">
                          <input
                            type="text"
                            value={beatDirectionNotes[beat.id] || ""}
                            disabled={isBusy || isCraftingBeat}
                            onChange={(e) =>
                              setBeatDirectionNotes((prev) => ({
                                ...prev,
                                [beat.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional plot focus or art direction tweak (e.g. emphasize the torn letter on the desk)..."
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white/80 dark:bg-[#141210] border border-[#96784e]/50 dark:border-[#352c23] text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8b7355]/80 dark:placeholder:text-[#8c7e6f] focus:outline-none focus:border-[#8b7355]"
                          />
                          <button
                            type="button"
                            disabled={isBusy || isCraftingBeat}
                            onClick={() => handleCraftBeatPrompt(beat, globalIdx)}
                            className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider bg-[#6f583c] hover:bg-[#5c4830] text-white cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                          >
                            {isCraftingBeat ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" /> Crafting...
                              </>
                            ) : (
                              <>
                                <Wand2 className="w-3 h-3" /> Re-craft for Plot
                              </>
                            )}
                          </button>
                        </div>

                        {beatCraftError && (
                          <div className="flex items-center gap-1.5 text-[11px] text-red-700 dark:text-red-300">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{beatCraftError}</span>
                          </div>
                        )}

                        <textarea
                          value={beat.visualPrompt}
                          disabled={isBusy || isCraftingBeat}
                          onChange={(e) =>
                            setPlan((prev) =>
                              prev
                                ? updateBeatPromptInPlan(prev, beat.id, e.target.value)
                                : prev,
                            )
                          }
                          rows={4}
                          className="w-full p-2 text-xs bg-white/80 dark:bg-[#141210] border border-[#96784e]/50 dark:border-[#352c23] text-[#21150c] dark:text-[#f5efe6] focus:outline-none focus:border-[#8b7355]"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <StyleGuideAssetPickerModal
        isOpen={isStylePickerOpen}
        onClose={() => setIsStylePickerOpen(false)}
        novelId={novelId}
        novelTitle={novelMetadata?.title || novelId}
        assetFilter={assetFilter}
        currentBookCatalog={styleGuideCatalog}
        defaultCoverAnchor={initialStyleAnchor}
        allNovels={allNovels}
        selectedAnchors={effectiveStyleAnchors}
        maxSelections={maxStyleGuideRefs}
        isRefreshing={isRefreshingStyleCatalog}
        onRefreshCurrentBook={refreshRepositoryStyleCatalog}
        onApplySelection={(nextAnchors) => {
          persistCustomStyleAnchors(nextAnchors);
          setIsStylePickerOpen(false);
        }}
      />
    </div>
  );
}
