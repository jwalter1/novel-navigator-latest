import React, { useState, useMemo, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { X, Check, Sparkles, Loader2, ChevronDown, Edit3, Trash2, RefreshCw, Wand2, Layers } from 'lucide-react';
import { CachedAsset } from './CachedAsset';
import {
  StageTextureOverlay,
  StageTextureType,
  STAGE_TEXTURE_OPTIONS,
  DEFAULT_STAGE_TEXTURE_INTENSITY,
  MIN_STAGE_TEXTURE_INTENSITY,
  MAX_STAGE_TEXTURE_INTENSITY,
  loadStoredStageTexture,
  loadStoredStageTextureIntensity,
  saveStoredStageTexture,
  saveStoredStageTextureIntensity,
} from './StageTextureOverlay';
import { cn } from '@/lib/utils';
import {
  generateImage,
  uploadToS3,
  uploadMetadataWithHistory,
  deleteMetadataHistoryEntry,
  restoreAssetVersion,
  getS3Metadata,
  copyS3Object,
  checkS3Exists,
} from '../services/imageService';
import { loadNovelPromptConfig, loadScenePromptConfig } from '../services/promptsService';
import { Chapter, Scene } from '../types';
import { deleteFromCache } from '../services/cacheService';
import { NOVEL_THEMES } from '../data/thematicBackgrounds';
import { loadNovelThemes } from '../lib/thematicBackgroundsLoader';
import { subscribeCatalogHydration } from '../lib/catalogDataLoader';
import { Textarea } from '@/components/ui/textarea';
import { NOVELS_METADATA } from '../data/bookData';
import { resolveSceneBackground, resolveCoverImage, getDeterministicSceneKey, getDeterministicPageKey } from '../lib/resolutionUtils';
import { buildTextGroundedImagePrompt, distillVisualPromptWithAI } from '../lib/backgroundPromptUtils';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { useLanguage } from '../contexts/LanguageContext';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';

interface BackgroundSelectorProps {
  isOpen: boolean;
  onClose: () => void;
  currentSceneId: string;
  currentPageIndex?: number;
  chapters: Chapter[];
  globalSceneImageOverrides?: Record<string, string>;
  globalPageImageOverrides?: Record<string, string>;
  globalChapterImageOverrides?: Record<string, string>;
  globalBackgroundOverrides?: Record<string, string>;
  allS3Assets?: {key: string, url: string}[];
  assetVersion?: number;
  assetFilter?: 'abridged' | 'unabridged';
  pageBackgroundHistory?: Record<string, string[]>;
  onGenerate: (sceneId: string, url: string) => void | Promise<void>;
  onGeneratePage?: (sceneId: string, pageIndex: number, url: string) => void | Promise<void>;
  onReset: (sceneId: string) => void | Promise<void>;
  onResetPage?: (sceneId: string, pageIndex: number) => void | Promise<void>;
  onDelete: (type: 'scene' | 'page' | 'all' | 'history', id: string, pageIndex?: number, url?: string) => void | Promise<void>;
  onRefresh?: () => Promise<void>;
  novelId?: string;
  isDarkMode?: boolean;
  stageTexture?: StageTextureType;
  stageTextureIntensity?: number;
  onChangeStageTexture?: (texture: StageTextureType) => void;
  onChangeStageTextureIntensity?: (intensity: number) => void;
}

const EMPTY_RECORD: Record<string, any> = {};
const EMPTY_ASSETS: { key: string; url: string }[] = [];

export function BackgroundSelector({
  isOpen,
  onClose,
  currentSceneId,
  currentPageIndex = 0,
  chapters,
  globalSceneImageOverrides = EMPTY_RECORD,
  globalPageImageOverrides = EMPTY_RECORD,
  globalChapterImageOverrides = EMPTY_RECORD,
  globalBackgroundOverrides = EMPTY_RECORD,
  allS3Assets = EMPTY_ASSETS,
  assetVersion = 0,
  assetFilter = 'abridged',
  pageBackgroundHistory = EMPTY_RECORD,
  onGenerate,
  onGeneratePage,
  onReset,
  onResetPage,
  onDelete,
  onRefresh,
  novelId = 'great-gatsby',
  isDarkMode = true,
  stageTexture,
  stageTextureIntensity,
  onChangeStageTexture,
  onChangeStageTextureIntensity,
}: BackgroundSelectorProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [, setThemesHydrationTick] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = subscribeCatalogHydration(() => {
      setThemesHydrationTick((n) => n + 1);
    });
    void loadNovelThemes().catch(() => {});
    return unsub;
  }, [isOpen]);

  const [internalStageTexture, setInternalStageTexture] = useState<StageTextureType>(() =>
    loadStoredStageTexture(),
  );
  const [internalStageTextureIntensity, setInternalStageTextureIntensity] = useState<number>(() =>
    loadStoredStageTextureIntensity(),
  );

  const activeStageTexture = stageTexture ?? internalStageTexture;
  const activeStageTextureIntensity =
    stageTextureIntensity ?? internalStageTextureIntensity ?? DEFAULT_STAGE_TEXTURE_INTENSITY;

  const handleSelectStageTexture = (nextTexture: StageTextureType) => {
    setInternalStageTexture(nextTexture);
    if (onChangeStageTexture) {
      onChangeStageTexture(nextTexture);
    } else {
      saveStoredStageTexture(nextTexture);
    }
  };

  const handleStageTextureIntensityChange = (nextIntensity: number) => {
    setInternalStageTextureIntensity(nextIntensity);
    if (onChangeStageTextureIntensity) {
      onChangeStageTextureIntensity(nextIntensity);
    } else {
      saveStoredStageTextureIntensity(nextIntensity);
    }
  };
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDistilling, setIsDistilling] = useState(false);
  const [isPromptEdited, setIsPromptEdited] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedSceneId, setSelectedSceneId] = useState(currentSceneId);
  const [selectedPageIndex, setSelectedPageIndex] = useState(currentPageIndex);
  const [scope, setScope] = useState<'scene' | 'page'>('page');
  const [isSceneMenuOpen, setIsSceneMenuOpen] = useState(false);
  const [isPageMenuOpen, setIsPageMenuOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  const [fullImage, setFullImage] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<any>(null);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [imageRefreshKey, setImageRefreshKey] = useState(Date.now());
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  // Sync selectedSceneId with currentSceneId when modal opens
  React.useEffect(() => {
    if (isOpen) {
      setSelectedSceneId(currentSceneId);
      setSelectedPageIndex(currentPageIndex);
      setScope('page');
      setIsConfirmingClear(false);
    }
  }, [isOpen, currentSceneId, currentPageIndex]);

  // Auto-scroll logic for Scene Menu
  React.useEffect(() => {
    if (isSceneMenuOpen) {
      setTimeout(() => {
        const selected = document.querySelector('.am-scene-selected');
        const container = selected?.closest('.custom-scrollbar');
        if (selected && container) {
          container.scrollTop = (selected as HTMLElement).offsetTop - container.clientHeight / 2 + (selected as HTMLElement).clientHeight / 2;
        }
      }, 150);
    }
  }, [isSceneMenuOpen]);

  // Auto-scroll logic for Page Menu
  React.useEffect(() => {
    if (isPageMenuOpen) {
      setTimeout(() => {
        const selected = document.querySelector('.am-page-selected');
        const container = selected?.closest('.custom-scrollbar');
        if (selected && container) {
          container.scrollTop = (selected as HTMLElement).offsetTop - container.clientHeight / 2 + (selected as HTMLElement).clientHeight / 2;
        }
      }, 150);
    }
  }, [isPageMenuOpen]);

  // Flatten all scenes for easy lookup with indices
  const allScenes = useMemo(() => {
    return chapters.flatMap((ch, chIdx) => ch.scenes.map((s, sIdx) => ({ 
      ...s, 
      chapterTitle: ch.title,
      cIdx: chIdx,
      sIdx: sIdx
    })));
  }, [chapters]);

  const selectedScene = (allScenes.find(s => s.id === selectedSceneId) || allScenes.find(s => s.id === currentSceneId) || allScenes[0] || null) as (Scene & { chapterTitle: string, cIdx: number, sIdx: number }) | null;

  const { t } = useLanguage();
  const bgTextsToTranslate = useMemo(() => {
    if (!isOpen) return [];
    const list: (string | null | undefined)[] = [];
    if (selectedScene) {
      list.push(
        selectedScene.chapterTitle,
        selectedScene.title,
        selectedScene.backgroundDescription,
        selectedScene.precedence,
      );
    }
    if (isSceneMenuOpen) {
      for (const ch of chapters) {
        list.push(ch.title);
        for (const sc of ch.scenes) {
          list.push(sc.title);
        }
      }
    }
    return list;
  }, [isOpen, isSceneMenuOpen, selectedScene, chapters]);

  const trBg = useTranslatedTexts(bgTextsToTranslate, {
    novelTitle: novelId ? NOVELS_METADATA[novelId]?.title : undefined,
    enabled: isOpen,
  });

  // Fetch metadata for the current selection
  React.useEffect(() => {
    const fetchMetadata = async () => {
      if (!isOpen || !selectedScene || !novelId) return;
      
      setIsLoadingMetadata(true);
      try {
        let metaKey = '';
        if (scope === 'scene') {
          metaKey = `novels/${novelId}/scenes/${assetFilter}/${getDeterministicSceneKey(novelId, selectedScene.cIdx, selectedScene.sIdx)}.json`;
        } else {
          metaKey = `novels/${novelId}/pages/${assetFilter}/${getDeterministicPageKey(novelId, selectedScene.cIdx, selectedScene.sIdx, selectedPageIndex)}.json`;
        }
        
        const data = await getS3Metadata(metaKey, imageRefreshKey);
        setMetadata(data);
      } catch (e) {
        console.error("Failed to load metadata:", e);
        setMetadata(null);
      } finally {
        setIsLoadingMetadata(false);
      }
    };

    fetchMetadata();
  }, [isOpen, selectedScene?.id, selectedPageIndex, scope, novelId, imageRefreshKey]);

  const handleRefresh = async () => {
    if (!onRefresh) return;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } catch (e) {
      console.error(e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const sanitizeS3Url = (url: string) => {
    if (url && url.includes('amazonaws.com')) {
      try {
        const urlObj = new URL(url);
        const key = urlObj.pathname.substring(1); // Remove leading slash
        return `/api/s3/get?key=${encodeURIComponent(key)}`;
      } catch (e) {
        return url;
      }
    }
    return url;
  };

  const getBustedUrl = (url: string | null | undefined) => {
    if (!url) return undefined;
    const sanitized = sanitizeS3Url(url);
    
    // If the URL already contains our refresh key, don't add it again
    if (sanitized.includes(`v=${imageRefreshKey}`)) return sanitized;
    
    const sep = sanitized.includes('?') ? '&' : '?';
    return `${sanitized}${sep}v=${imageRefreshKey}`;
  };

  const getOriginalBackgroundUrl = (bg: string) => {
    if (!bg) return '';
    if (bg.includes('http') || bg.startsWith('/api/')) return sanitizeS3Url(bg);

    const s3Specific = allS3Assets.find(
      (a) => a.key === `backgrounds/fallbacks/${novelId}/${bg}.jpg`
    )?.url;
    if (s3Specific) return s3Specific;
    
    const theme = NOVEL_THEMES[novelId];
    
    // Check if it's a theme key
    if (theme && theme[bg]) return theme[bg];
    
    // Fallback to default for this novel (prefer live S3 fallback)
    const s3Default = allS3Assets.find(
      (a) => a.key === `backgrounds/fallbacks/${novelId}/default.jpg`
    )?.url;
    if (s3Default) return s3Default;
    if (theme && theme['default']) return theme['default'];
    
    // Fallback to book cover if no background asset exists
    const metadata = NOVELS_METADATA.find((n) => n.id === novelId);
    const coverFallback = metadata ? resolveCoverImage(metadata, novelId) : '';
    if (coverFallback) return coverFallback;
    
    // Last resort local path
    return `/images/backgrounds/${bg}.jpg`;
  };

  const getBackgroundSourceLabel = (source: string) => {
    switch (source) {
      case "USER_ASSIGNED_IMAGE":
        return <span className="text-blue-600 font-bold">MANUAL ASSIGNMENT</span>;
      case "S3_ASSET_MATCH":
        return <span className="text-cyan-600 font-bold">ASSIGNED (S3)</span>;
      case "THEMATIC_FALLBACK":
        return <span className="text-amber-600 font-bold">THEMATIC FALLBACK</span>;
      case "LOCAL_FALLBACK":
        return <span className="text-gray-500 font-bold">LOCAL FALLBACK</span>;
      default:
        return <span className="text-gray-400 font-bold">{source}</span>;
    }
  };

  const [imageErrorCount, setImageErrorCount] = React.useState<Record<string, number>>({});

  const handleImageError = (e: React.SyntheticEvent<HTMLImageElement, Event>, sceneId: string, type: 'original' | 'generated') => {
    const target = e.target as HTMLImageElement;
    const errorKey = `${sceneId}-${type}`;
    const count = (imageErrorCount[errorKey] || 0) + 1;
    
    if (count > 2) {
      // Prevent infinite loops
      target.src = `https://picsum.photos/seed/${sceneId}/400/225?blur=5`;
      return;
    }

    setImageErrorCount(prev => ({ ...prev, [errorKey]: count }));

    // For original background, try default theme then book cover before picsum
    if (type === 'original') {
      const theme = NOVEL_THEMES[novelId];
      const defaultThemedUrl =
        allS3Assets.find(
          (a) => a.key === `backgrounds/fallbacks/${novelId}/default.jpg`
        )?.url ||
        theme?.['default'];
      if (defaultThemedUrl && !target.src.includes(defaultThemedUrl)) {
        target.src = defaultThemedUrl;
        return;
      }
      const metadata = NOVELS_METADATA.find((n) => n.id === novelId);
      const coverFallback = metadata ? resolveCoverImage(metadata, novelId) : '';
      if (coverFallback && !target.src.includes(coverFallback)) {
        target.src = coverFallback;
        return;
      }
    }
    
    target.src = `https://picsum.photos/seed/${sceneId}/400/225?blur=2`;
  };

  // Update prompt when scene/scope changes
  React.useEffect(() => {
    let active = true;
    const updatePrompt = async () => {
      // Only update if the selector is actually open
      if (isOpen && selectedScene) {
        setIsPromptEdited(false);
        const metadata = NOVELS_METADATA.find(n => n.id === novelId);
        const novelTitle = metadata?.title || 'Novel';
        const author = metadata?.author;

        // Get managed prompt
        const sceneConfig = await loadScenePromptConfig(novelId, selectedScene.id);
        const novelConfig = await loadNovelPromptConfig(novelId);
        const stylePrompt = sceneConfig?.promptOverride || novelConfig?.stylePrompt || metadata?.stylePrompt || 'High quality, detailed, atmospheric lighting.';

        if (!active) return;

        const nextPrompt = buildTextGroundedImagePrompt({
          novelTitle,
          author,
          chapterTitle: selectedScene.chapterTitle,
          chapter: chapters[selectedScene.cIdx],
          scene: selectedScene,
          scope,
          pageIndex: selectedPageIndex,
          stylePrompt,
        });

        setCustomPrompt(nextPrompt);
      }
    };
    
    updatePrompt();
    return () => { active = false; };
  }, [isOpen, selectedScene?.id, selectedScene?.title, selectedScene?.backgroundDescription, selectedScene?.chapterTitle, selectedScene?.cIdx, chapters, novelId, scope, selectedPageIndex]);

  // Helper to get the deterministic keys used for S3 lookup matchers
  const getDeterministicKeys = () => {
    if (!selectedScene || !novelId) return { sceneKey: '', pageKey: '' };
    const sceneKey = getDeterministicSceneKey(novelId, selectedScene.cIdx, selectedScene.sIdx);
    const pageKey = getDeterministicPageKey(novelId, selectedScene.cIdx, selectedScene.sIdx, selectedPageIndex);
    return { sceneKey, pageKey };
  };

  const { sceneKey, pageKey } = getDeterministicKeys();

  const currentImageOverride = selectedScene ? (globalSceneImageOverrides[sceneKey] || globalSceneImageOverrides[selectedScene.id]) : undefined;
  const currentPageImageOverride = selectedScene ? (globalPageImageOverrides[pageKey] || globalPageImageOverrides[`${selectedScene.id}_${selectedPageIndex}`]) : undefined;

  const resolvedBackground = useMemo(() => {
    if (!selectedScene || !novelId) return null;
    return resolveSceneBackground(selectedScene, scope === 'page' ? selectedPageIndex : null, {
      novelId,
      assetVersion,
      assetFilter,
      chapterIndex: selectedScene.cIdx,
      sceneIndex: selectedScene.sIdx,
      assets: allS3Assets,
      overrides: {
        globalPageImageOverrides,
        globalSceneImageOverrides,
        globalChapterImageOverrides,
        globalBackgroundOverrides
      }
    });
  }, [selectedScene, novelId, scope, selectedPageIndex, assetVersion, allS3Assets, globalPageImageOverrides, globalSceneImageOverrides, globalChapterImageOverrides, globalBackgroundOverrides, assetFilter]);

  const resolvedSceneBackground = useMemo(() => {
    if (!selectedScene || !novelId) return null;
    return resolveSceneBackground(selectedScene, null, {
      novelId,
      assetVersion,
      assetFilter,
      chapterIndex: selectedScene.cIdx,
      sceneIndex: selectedScene.sIdx,
      assets: allS3Assets,
      overrides: {
        globalPageImageOverrides,
        globalSceneImageOverrides,
        globalChapterImageOverrides,
        globalBackgroundOverrides
      }
    });
  }, [selectedScene, novelId, scope, selectedPageIndex, assetVersion, allS3Assets, globalPageImageOverrides, globalSceneImageOverrides, globalChapterImageOverrides, globalBackgroundOverrides, assetFilter]);

  useEffect(() => {
    if (isOpen && selectedScene) {
      console.log(`[BackgroundSelector] Scene: ${selectedScene.id} (Key: ${sceneKey}), Override: ${currentImageOverride}`);
      console.log(`[BackgroundSelector] Active prop match?`, currentImageOverride ? "YES" : "NO");
    }
  }, [isOpen, selectedScene?.id, sceneKey, currentImageOverride, selectedPageIndex]);
  
  const handleRestoreHistory = async (entry: { versionId?: string, base64?: string, url?: string, key?: string, contentType?: string, prompt: string }) => {
    if (!selectedScene || !novelId) return;
    setIsProcessing(true);

    try {
      const { sceneKey: sKey, pageKey: pKey } = getDeterministicKeys();
      
      let s3Key = '';
      if (scope === 'scene') {
        s3Key = `novels/${novelId}/scenes/${assetFilter}/${sKey}.jpg`;
      } else {
        s3Key = `novels/${novelId}/pages/${assetFilter}/${pKey}.jpg`;
      }

      let finalUrl = '';

      if (entry.versionId) {
        // Atomic server-side version restore (archives current live image first, then restores)
        const restored = await restoreAssetVersion(s3Key, entry.versionId);
        finalUrl = restored.liveUrl || `/api/s3/get?key=${encodeURIComponent(s3Key)}`;
      } else {
        // Legacy fallback: Archive current live image before overwriting
        const metaKey = s3Key.replace(/\.jpg$/i, '.json');
        await uploadMetadataWithHistory(
          metaKey,
          {
            prompt: entry.prompt,
            generatedAt: new Date().toISOString(),
            novelId,
            sceneId: selectedScene.id,
            pageIndex: scope === 'page' ? selectedPageIndex : undefined
          },
          s3Key
        );

        if (entry.base64) {
          finalUrl = await uploadToS3(s3Key, entry.base64, entry.contentType || 'image/jpeg', {
            skipAutoArchive: true,
          });
        } else if (entry.key) {
          const { exists } = await checkS3Exists(entry.key);
          if (!exists) throw new Error("The source image no longer exists in history storage.");
          await copyS3Object(entry.key, s3Key);
          finalUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}`;
        } else if (entry.url) {
          const urlObj = new URL(entry.url, window.location.origin);
          const urlKey = urlObj.searchParams.get('key');
          if (urlKey) {
            const { exists } = await checkS3Exists(urlKey);
            if (!exists) throw new Error("The source image no longer exists in history storage.");
            await copyS3Object(urlKey, s3Key);
            finalUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}`;
          } else {
            throw new Error("Could not restore from URL: Key missing");
          }
        }
      }

      setImageRefreshKey(Date.now());
      
      // Clear cache for this URL
      const cleanUrl = finalUrl.split('?')[0];
      await deleteFromCache('backgrounds', cleanUrl);

      if (scope === 'scene') onGenerate(sKey, finalUrl);
      else onGeneratePage?.(selectedScene.id, selectedPageIndex, finalUrl);
    } catch (error: any) {
      console.error("Restore failed:", error);
      alert(`Failed to restore stage image. ${error?.message || "Please try again."}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteArchiveEntry = async (index: number) => {
    if (!selectedScene || !novelId) return;
    
    const { sceneKey, pageKey } = getDeterministicKeys();
    const metaKey = scope === 'scene' 
      ? `novels/${novelId}/scenes/${assetFilter}/${sceneKey}.json`
      : `novels/${novelId}/pages/${assetFilter}/${pageKey}.json`;

    if (!confirm(`Are you sure you want to remove this version from the archive?`)) return;
    
    setIsProcessing(true); 
    try {
      console.log(`Deleting archive entry ${index} from ${metaKey}`);
      await deleteMetadataHistoryEntry(metaKey, index);
      // Refresh metadata locally
      setImageRefreshKey(Date.now());
    } catch (error: any) {
      console.error("Delete archive entry failed:", error);
      alert(`Failed to delete archive entry: ${error?.message || "Please try again."}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDistillPrompt = async () => {
    if (!selectedScene || isDistilling || isGenerating) return;
    setIsDistilling(true);
    try {
      const metadata = NOVELS_METADATA.find(n => n.id === novelId);
      const sceneConfig = await loadScenePromptConfig(novelId, selectedScene.id);
      const novelConfig = await loadNovelPromptConfig(novelId);
      const stylePrompt = sceneConfig?.promptOverride || novelConfig?.stylePrompt || metadata?.stylePrompt || '';

      const distilled = await distillVisualPromptWithAI({
        novelId,
        novelTitle: metadata?.title || 'Novel',
        author: metadata?.author,
        chapterTitle: selectedScene.chapterTitle,
        chapter: chapters[selectedScene.cIdx],
        scene: selectedScene,
        scope,
        pageIndex: selectedPageIndex,
        stylePrompt,
      });
      setCustomPrompt(distilled);
      setIsPromptEdited(true);
    } catch (error: any) {
      console.error("Failed to distill prompt from text:", error);
    } finally {
      setIsDistilling(false);
    }
  };

  const handleGenerate = async () => {
    if (!customPrompt.trim() || isProcessing || !selectedScene) return;
    setIsGenerating(true);
    
    // Set up AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    try {
      let promptToUse = customPrompt;
      if (!isPromptEdited) {
        const metadata = NOVELS_METADATA.find(n => n.id === novelId);
        const sceneConfig = await loadScenePromptConfig(novelId, selectedScene.id);
        const novelConfig = await loadNovelPromptConfig(novelId);
        const stylePrompt = sceneConfig?.promptOverride || novelConfig?.stylePrompt || metadata?.stylePrompt || '';
        promptToUse = await distillVisualPromptWithAI({
          novelId,
          novelTitle: metadata?.title || 'Novel',
          author: metadata?.author,
          chapterTitle: selectedScene.chapterTitle,
          chapter: chapters[selectedScene.cIdx],
          scene: selectedScene,
          scope,
          pageIndex: selectedPageIndex,
          stylePrompt,
          signal,
        });
        if (signal.aborted) return;
        setCustomPrompt(promptToUse);
      }

      const base64 = await generateImage(promptToUse, { signal });
      if (signal.aborted) return;

      const { sceneKey, pageKey } = getDeterministicKeys();

      if (scope === 'scene') {
        const s3Key = `novels/${novelId}/scenes/${assetFilter}/${sceneKey}.jpg`;
        
        // 1. Save prompt metadata with history backup (Archives current image before overwrite)
        try {
          const metaKey = s3Key.replace(/\.jpg$/i, '.json');
          await uploadMetadataWithHistory(
            metaKey, 
            { 
              prompt: promptToUse, 
              timestamp: new Date().toISOString(), 
              version: assetFilter,
              novelId, 
              sceneId: selectedScene.id 
            },
            s3Key // provide the key to backup the PREVIOUS image content
          );
        } catch (e) {
          console.warn("Failed to save scene background metadata:", e);
        }

        // 2. Overwrite current active with newly generated (already archived above)
        const url = await uploadToS3(s3Key, base64, 'image/jpeg', { skipAutoArchive: true });

        // Clear cache for this URL
        const cleanUrl = url.split('?')[0];
        await deleteFromCache('backgrounds', cleanUrl);

        onGenerate(sceneKey, url);
        setImageRefreshKey(Date.now());
      } else {
        const s3Key = `novels/${novelId}/pages/${assetFilter}/${pageKey}.jpg`;

        // 1. Save prompt metadata with history backup (Archives current image before overwrite)
        try {
          const metaKey = s3Key.replace(/\.jpg$/i, '.json');
          await uploadMetadataWithHistory(
            metaKey, 
            { 
              prompt: promptToUse, 
              timestamp: new Date().toISOString(), 
              version: assetFilter,
              novelId, 
              sceneId: selectedScene.id, 
              pageIndex: selectedPageIndex 
            },
            s3Key // provide the key to backup the PREVIOUS image content
          );
        } catch (e) {
          console.warn("Failed to save page background metadata:", e);
        }

        // 2. Overwrite current active with newly generated (already archived above)
        const url = await uploadToS3(s3Key, base64, 'image/jpeg', { skipAutoArchive: true });

        // Clear cache for this URL
        const cleanUrl = url.split('?')[0];
        await deleteFromCache('backgrounds', cleanUrl);

        onGeneratePage?.(sceneKey, selectedPageIndex, url);
        setImageRefreshKey(Date.now());
      }
    } catch (error: any) {
      console.error("Generation failed:", error);
      alert(`Failed to generate stage image. ${error?.message || "Please try again."}`);
    } finally {
      setIsGenerating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div 
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/60 backdrop-blur-sm cursor-pointer",
        isMaximized && "modal-maximized-backdrop",
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card 
        className={cn(
          "w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[min(95vh,var(--modal-safe-max-h))] cursor-default transition-colors",
          isDarkMode
            ? "bg-[#191613] border-[#3d342b] text-[#ece6dd]"
            : "bg-[#decaa9] border-[#96784e] text-[#21150c]",
          isMaximized && "modal-maximized-panel",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={cn(
            "p-3.5 sm:p-6 border-b shrink-0",
            isDarkMode
              ? "bg-[#1f1a16] border-[#352c23]"
              : "bg-[#c8af89] border-[#96784e]"
          )}
        >
          <div className="flex flex-col gap-3 mb-3 sm:mb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <h2 className={cn("text-xl sm:text-2xl font-bold font-serif truncate", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}>
                  Stage Image Selector
                </h2>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className={cn(
                    "h-8 w-8 rounded-none border shrink-0",
                    isDarkMode
                      ? "text-[#c4a77d] border-[#3d342b] hover:bg-[#8b7355] hover:text-white"
                      : "text-[#8b7355] border-[#96784e] hover:bg-[#8b7355] hover:text-white"
                  )}
                  onClick={handleRefresh}
                  disabled={isRefreshing || !onRefresh}
                  title="Sync with S3"
                >
                  <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} />
                </Button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    "h-9 w-9 rounded-none",
                    isDarkMode
                      ? "text-[#bfb3a2] hover:bg-white/10 hover:text-white"
                      : "text-[#5c4d3c] hover:bg-[#e8dec9]",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  ariaLabel="Close Stage Image Selector"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                {/* Scope Toggle */}
                <div className={cn("flex p-1 rounded-sm gap-1", isDarkMode ? "bg-[#141210] border border-[#352c23]" : "bg-[#e8dec9]")}>
                  <button
                    onClick={() => setScope('scene')}
                    className={cn(
                      "px-3 py-1 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors cursor-pointer",
                      scope === 'scene'
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                          : "bg-[#decaa9] text-[#21150c] shadow-sm"
                        : isDarkMode
                          ? "text-[#a89b8b] hover:text-white hover:bg-white/5"
                          : "text-[#5c4d3c] hover:bg-white/50"
                    )}
                  >
                    Scene Level
                  </button>
                  <button
                    onClick={() => setScope('page')}
                    className={cn(
                      "px-3 py-1 text-xs font-bold uppercase tracking-wider rounded-sm transition-colors cursor-pointer",
                      scope === 'page'
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                          : "bg-[#decaa9] text-[#21150c] shadow-sm"
                        : isDarkMode
                          ? "text-[#a89b8b] hover:text-white hover:bg-white/5"
                          : "text-[#5c4d3c] hover:bg-white/50"
                    )}
                  >
                    Page Level
                  </button>
                </div>

                {/* Scene Selector Dropdown */}
                <div className="relative">
                  <Button 
                    variant="outline"
                    onClick={() => {
                      setIsSceneMenuOpen(!isSceneMenuOpen);
                      setIsPageMenuOpen(false);
                    }}
                    className={cn(
                      "rounded-none flex items-center gap-2 h-8 px-3 text-xs",
                      isDarkMode
                        ? "bg-[#141210] border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c] hover:text-white"
                        : "bg-[#decaa9] border-[#96784e] text-[#21150c]"
                    )}
                  >
                    <span className="opacity-60">{selectedScene?.chapterTitle ? trBg(selectedScene.chapterTitle) : t('chapter')}:</span>
                    <span className="font-bold">{selectedScene?.title ? trBg(selectedScene.title) : t('loading')}</span>
                    <ChevronDown className={cn("w-3 h-3 transition-transform", isSceneMenuOpen && "rotate-180")} />
                  </Button>

                  {isSceneMenuOpen && (
                    <div
                      className={cn(
                        "absolute top-full left-0 mt-1 w-64 border shadow-xl z-[120] max-h-60 overflow-y-auto",
                        isDarkMode
                          ? "bg-[#191613] border-[#3d342b] sidebar-scrollbar-dark"
                          : "bg-[#decaa9] border-[#96784e] custom-scrollbar"
                      )}
                    >
                      {chapters.map(chapter => (
                        <div key={chapter.id} className={cn("border-b last:border-0", isDarkMode ? "border-[#2e2822]" : "border-[#b39770]")}>
                          <div
                            className={cn(
                              "px-3 py-1 text-[10px] uppercase tracking-widest font-bold",
                              isDarkMode ? "bg-[#141210] text-[#c4a77d]" : "bg-[#d7c09c] text-[#8b7355]"
                            )}
                          >
                            {t('chapter')} {chapter.id}: {trBg(chapter.title)}
                          </div>
                          {chapter.scenes.map(scene => (
                            <button
                              key={scene.id}
                              className={cn(
                                "w-full text-left px-4 py-2 text-sm transition-colors cursor-pointer",
                                isDarkMode
                                  ? scene.id === selectedSceneId
                                    ? "bg-[#2a231c] font-bold text-[#ece6dd] am-scene-selected"
                                    : "text-[#b8afa2] hover:bg-[#241e18] hover:text-white"
                                  : scene.id === selectedSceneId
                                    ? "bg-[#c8af89] font-bold text-[#21150c] am-scene-selected"
                                    : "text-[#5c4d3c] hover:bg-[#e3d4bb]"
                              )}
                              onClick={() => {
                                setSelectedSceneId(scene.id);
                                setSelectedPageIndex(0); // Reset page on scene change
                                setIsSceneMenuOpen(false);
                              }}
                            >
                              {trBg(scene.title)}
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Page Selector Dropdown */}
                {scope === 'page' && selectedScene && (
                  <div className="relative">
                    <Button 
                      variant="outline"
                      onClick={() => {
                        setIsPageMenuOpen(!isPageMenuOpen);
                        setIsSceneMenuOpen(false);
                      }}
                      className={cn(
                        "rounded-none flex items-center gap-2 h-8 px-3 text-xs min-w-[120px]",
                        isDarkMode
                          ? "bg-[#141210] border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c] hover:text-white"
                          : "bg-[#decaa9] border-[#96784e] text-[#21150c]"
                      )}
                    >
                      <span className="opacity-60">Page:</span>
                      <span className="font-bold">{selectedPageIndex}</span>
                      <ChevronDown className={cn("w-3 h-3 transition-transform", isPageMenuOpen && "rotate-180")} />
                    </Button>

                    {isPageMenuOpen && (
                      <div
                        className={cn(
                          "absolute top-full left-0 mt-1 w-32 border shadow-xl z-[120] max-h-60 overflow-y-auto",
                          isDarkMode
                            ? "bg-[#191613] border-[#3d342b] sidebar-scrollbar-dark"
                            : "bg-[#decaa9] border-[#96784e] custom-scrollbar"
                        )}
                      >
                        {selectedScene.dialogue.map((_, idx) => (
                          <button
                            key={idx}
                            className={cn(
                              "w-full text-left px-4 py-2 text-sm transition-colors cursor-pointer",
                              isDarkMode
                                ? idx === selectedPageIndex
                                  ? "bg-[#2a231c] font-bold text-[#ece6dd] am-page-selected"
                                  : "text-[#b8afa2] hover:bg-[#241e18] hover:text-white"
                                : idx === selectedPageIndex
                                  ? "bg-[#c8af89] font-bold text-[#21150c] am-page-selected"
                                  : "text-[#5c4d3c] hover:bg-[#e3d4bb]"
                            )}
                            onClick={() => {
                              setSelectedPageIndex(idx);
                              setIsPageMenuOpen(false);
                            }}
                          >
                            Page {idx}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Scene Info */}
            <div
              className={cn(
                "space-y-3 p-4 border text-sm",
                isDarkMode
                  ? "bg-[#141210]/70 border-[#352c23]"
                  : "bg-white/40 border-[#96784e]"
              )}
            >
              <div>
                <h4 className={cn("text-[10px] uppercase tracking-widest font-bold mb-1", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
                  Scene Description
                </h4>
                <p className={cn("leading-relaxed italic", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}>
                  {selectedScene?.backgroundDescription
                    ? trBg(selectedScene.backgroundDescription)
                    : selectedScene?.dialogue?.[0]?.text?.slice(0, 220) || "Atmospheric setting derived from the active reading passage."}
                </p>
              </div>
              <div>
                <h4 className={cn("text-[10px] uppercase tracking-widest font-bold mb-1", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
                  Precedence
                </h4>
                <p className={cn("leading-relaxed", isDarkMode ? "text-[#b8afa2]" : "text-[#5c4d3c]")}>
                  {selectedScene?.precedence
                    ? trBg(selectedScene.precedence)
                    : selectedScene?.chapterTitle
                      ? trBg(selectedScene.chapterTitle)
                      : "Active narrative scene."}
                </p>
              </div>
            </div>

            {/* Prompt Editor */}
            <div
              className={cn(
                "border p-4 flex flex-col gap-3",
                isDarkMode
                  ? "bg-[#141210]/70 border-[#352c23]"
                  : "bg-white/50 border-[#96784e]"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <label className={cn("text-[10px] uppercase tracking-widest font-bold flex items-center gap-2", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
                  <Edit3 className="w-3 h-3" />
                  AI Generation Prompt
                </label>
                <div className="flex gap-2">
                  <Button
                    onClick={handleDistillPrompt}
                    disabled={isDistilling || isGenerating || isProcessing || !selectedScene}
                    size="sm"
                    variant="outline"
                    title="Translate the scene prose into a focused visual setting prompt"
                    className={cn(
                      "rounded-none flex items-center gap-1.5 h-8 text-xs",
                      isDarkMode
                        ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                        : "border-[#96784e] text-[#5c4d3c] hover:bg-[#e8dec9]"
                    )}
                  >
                    {isDistilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    Distill from Text
                  </Button>
                  {isGenerating && (
                    <Button 
                      onClick={handleCancelGeneration}
                      size="sm"
                      variant="destructive"
                      className="rounded-none h-8 px-4 font-bold tracking-widest uppercase text-[10px]"
                    >
                      Halt
                    </Button>
                  )}
                  <Button 
                    onClick={handleGenerate}
                    disabled={isGenerating || isDistilling || isProcessing || !customPrompt.trim()}
                    size="sm"
                    className="bg-[#8b7355] hover:bg-[#7a654a] text-white rounded-none flex items-center gap-2 h-8"
                  >
                    {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Generate
                  </Button>
                </div>
              </div>
              <Textarea 
                value={customPrompt}
                onChange={(e) => {
                  setCustomPrompt(e.target.value);
                  setIsPromptEdited(true);
                }}
                className={cn(
                  "field-sizing-fixed h-24 min-h-24 max-h-24 overflow-y-auto overscroll-contain rounded-none resize-none focus-visible:ring-[#8b7355] text-xs leading-relaxed",
                  isDarkMode
                    ? "bg-[#191613] border-[#3d342b] text-[#ece6dd] placeholder:text-[#8c8173] sidebar-scrollbar-dark"
                    : "bg-[#decaa9] border-[#96784e] text-[#21150c] custom-scrollbar"
                )}
                placeholder="Describe the scene you want to generate..."
              />
            </div>
          </div>
        </div>

        {/* Content */}
        <div
          className={cn(
            "flex-1 overflow-y-auto p-6",
            isDarkMode ? "bg-[#141210] sidebar-scrollbar-dark" : "bg-[#decaa9] custom-scrollbar"
          )}
        >
          {/* Section: Stage Surface Texture Overlay */}
          <div className="mb-8">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <h3
                  className={cn(
                    "text-[10px] uppercase tracking-widest font-bold flex items-center gap-2",
                    isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]"
                  )}
                >
                  <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  Stage Surface Texture
                  <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
                </h3>
                <span
                  className={cn(
                    "text-xs tabular-nums",
                    isDarkMode ? "text-[#a89b8b]" : "text-[#6b5a46]"
                  )}
                >
                  {(() => {
                    const activeOpt = STAGE_TEXTURE_OPTIONS.find((o) => o.id === activeStageTexture);
                    if (!activeOpt || activeOpt.id === 'none') return 'Off';
                    return `${activeOpt.label} · ${Math.round(activeStageTextureIntensity * 100)}%`;
                  })()}
                </span>
              </div>

              {activeStageTexture !== 'none' && (
                <div className="flex items-center gap-3">
                  <label
                    htmlFor="stage-texture-intensity"
                    className={cn(
                      "text-xs font-medium whitespace-nowrap",
                      isDarkMode ? "text-[#b8afa2]" : "text-[#5c4d3c]"
                    )}
                  >
                    Intensity
                  </label>
                  <input
                    id="stage-texture-intensity"
                    type="range"
                    min={Math.round(MIN_STAGE_TEXTURE_INTENSITY * 100)}
                    max={Math.round(MAX_STAGE_TEXTURE_INTENSITY * 100)}
                    step={1}
                    value={Math.round(activeStageTextureIntensity * 100)}
                    onChange={(e) =>
                      handleStageTextureIntensityChange(Number(e.target.value) / 100)
                    }
                    className="w-28 sm:w-36 accent-[#8b7355] cursor-pointer"
                    aria-label="Stage texture overlay intensity"
                  />
                  <span
                    className={cn(
                      "text-xs font-mono tabular-nums w-9 text-right",
                      isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]"
                    )}
                  >
                    {Math.round(activeStageTextureIntensity * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const activeOpt = STAGE_TEXTURE_OPTIONS.find(
                        (o) => o.id === activeStageTexture
                      );
                      handleStageTextureIntensityChange(
                        activeOpt?.defaultIntensity || DEFAULT_STAGE_TEXTURE_INTENSITY
                      );
                    }}
                    className={cn(
                      "text-xs underline underline-offset-2 transition-colors cursor-pointer whitespace-nowrap",
                      isDarkMode
                        ? "text-[#c4a77d] hover:text-white"
                        : "text-[#8b7355] hover:text-[#2d1f13]"
                    )}
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" role="radiogroup" aria-label="Stage surface texture overlay">
              {STAGE_TEXTURE_OPTIONS.map((option) => {
                const isActive = activeStageTexture === option.id;
                const swatchIntensity = isActive
                  ? activeStageTextureIntensity
                  : option.defaultIntensity;

                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => handleSelectStageTexture(option.id)}
                    className={cn(
                      "group text-left border transition-colors duration-150 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355]",
                      isActive
                        ? isDarkMode
                          ? "border-[#c4a77d] bg-[#211c18]"
                          : "border-[#8b7355] bg-[#decaa9]"
                        : isDarkMode
                          ? "border-[#352c23] bg-[#191613] hover:border-[#6e5a44]"
                          : "border-[#96784e] bg-[#decaa9]/80 hover:border-[#8b7355]/70"
                    )}
                  >
                    <div
                      className={cn(
                        "relative h-16 w-full overflow-hidden",
                        option.id === 'none'
                          ? isDarkMode
                            ? "bg-gradient-to-br from-[#231e19] to-[#110f0d]"
                            : "bg-gradient-to-br from-[#f2ece0] to-[#dfd5c4]"
                          : "bg-[#d6c9b4]"
                      )}
                    >
                      {option.id !== 'none' && (
                        <StageTextureOverlay
                          texture={option.id}
                          intensity={swatchIntensity}
                          variant="swatch"
                        />
                      )}
                      {isActive && (
                        <div className="absolute top-1.5 right-1.5 bg-[#8b7355] text-white p-0.5 border border-white/25 shadow-sm">
                          <Check className="w-3 h-3" />
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-2">
                      <div
                        className={cn(
                          "text-xs font-semibold truncate",
                          isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]"
                        )}
                      >
                        {option.label}
                      </div>
                      <div
                        className={cn(
                          "text-[11px] truncate mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5a46]"
                        )}
                      >
                        {option.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section: Current Active Asset */}
          <div className="mb-8">
            <h3 className={cn("text-[10px] uppercase tracking-widest font-bold mb-4 flex items-center gap-2", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
              <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
              Current Active Asset
              <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
            </h3>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* The Active One (Either Generated or Default) */}
              {selectedScene && (
                <div 
                  className={cn(
                    "group relative cursor-pointer transition-all duration-300 border-2 overflow-hidden border-[#8b7355] shadow-lg flex flex-col",
                    isDarkMode ? "bg-[#211c18]" : "bg-[#decaa9]"
                  )}
                  onClick={() => {
                    const finalUrl = resolvedBackground?.url || getBustedUrl(getOriginalBackgroundUrl(selectedScene.background));
                    setFullImage(finalUrl || '');
                  }}
                >
                  <div className={cn("aspect-video relative overflow-hidden", isDarkMode ? "bg-[#141210]" : "bg-[#b79a70]")}>
                    <StageTextureOverlay
                      texture={activeStageTexture}
                      intensity={activeStageTextureIntensity}
                      isDarkMode={isDarkMode}
                      variant="stage"
                      className="z-0"
                    />
                    {(() => {
                      const imgClassName = cn(
                        "relative z-[1] w-full h-full",
                        activeStageTexture !== 'none'
                          ? "object-contain p-3 drop-shadow-[0_6px_16px_rgba(0,0,0,0.45)]"
                          : "object-cover"
                      );
                      if (resolvedBackground?.url) {
                        return (
                          <CachedAsset 
                            key={`active-gen-${imageRefreshKey}`}
                            src={getBustedUrl(resolvedBackground.url) || ""} 
                            alt="Active Asset" 
                            className={imgClassName}
                            refreshKey={imageRefreshKey}
                            store="backgrounds"
                            onError={(e) => handleImageError(e, selectedScene.id, 'generated')}
                          />
                        );
                      }
                      return (
                        <CachedAsset 
                          key={`active-def-${imageRefreshKey}`}
                          src={getBustedUrl(getOriginalBackgroundUrl(selectedScene.background)) || ""} 
                          alt="Default Asset" 
                          className={imgClassName}
                          refreshKey={imageRefreshKey}
                          store="backgrounds"
                          onError={(e) => handleImageError(e, selectedScene.id, 'original')}
                        />
                      );
                    })()}
                    <div className="absolute inset-0 z-[2] bg-black/5 pointer-events-none transition-colors" />
                    <div className="absolute top-2 right-2 z-[3] bg-[#8b7355] text-white p-1 rounded-full border border-white/20 shadow-sm">
                      <Check className="w-4 h-4" />
                    </div>
                    {(resolvedBackground?.source === 'S3_ASSET_MATCH' || resolvedBackground?.source === 'USER_ASSIGNED_IMAGE') && (
                      <button 
                        className="absolute top-2 left-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 z-10"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (isProcessing) return;
                          setIsProcessing(true);
                          try {
                            // Archive the current active image before deleting if it's an S3 url
                            if (resolvedBackground?.url && resolvedBackground.url.includes('/api/s3/get?key=')) {
                              try {
                                const rawKey = resolvedBackground?.url.split('key=')[1];
                                const imageKey = decodeURIComponent(rawKey.split('&')[0]);
                                const { sceneKey, pageKey: detPageKey } = getDeterministicKeys();
                                const metaKey = scope === 'scene' 
                                  ? `novels/${novelId}/scenes/${assetFilter}/${sceneKey}.json`
                                  : `novels/${novelId}/pages/${assetFilter}/${detPageKey}.json`;
                                // Push the current image to history
                                const currentMeta = metadata || { prompt: "Archived manually" };
                                await uploadMetadataWithHistory(metaKey, currentMeta, imageKey);
                                setImageRefreshKey(Date.now()); // refresh the archive view
                              } catch (err) {
                                console.error("Failed to archive image:", err);
                              }
                            }
  
                            if (scope === 'scene') await Promise.resolve(onDelete('scene', sceneKey || selectedScene.id, undefined, resolvedBackground?.url || undefined));
                            else await Promise.resolve(onDelete('page', sceneKey || selectedScene.id, selectedPageIndex, resolvedBackground?.url || undefined));
                          } finally {
                            setIsProcessing(false);
                          }
                        }}
                        disabled={isGenerating || isProcessing}
                      >
                        {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                      </button>
                    )}
                    <button 
                      className={cn(
                        "absolute bottom-2 left-2 p-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-sm border",
                        isDarkMode
                          ? "bg-[#191613]/90 text-[#ece6dd] border-[#3d342b] hover:bg-[#2a231c]"
                          : "bg-[#decaa9]/90 text-[#21150c] border-[#96784e] hover:bg-white"
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        setImageRefreshKey(Date.now());
                      }}
                      title="Force refresh image"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between mb-2">
                       <p className={cn("font-bold text-sm", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}>
                         {selectedScene.title}
                       </p>
                       <span
                         className={cn(
                           "text-[9px] font-bold border px-1.5 py-0.5 rounded uppercase",
                           isDarkMode ? "text-[#c4a77d] border-[#3d342b]" : "text-[#8b7355] border-[#96784e]"
                         )}
                       >
                         {scope === 'scene' ? "Scene Master" : `Page ${selectedPageIndex}`}
                       </span>
                    </div>
                    
                    <div className="text-[9px] uppercase tracking-widest flex items-center gap-1.5 flex-wrap mb-1">
                      <span className="opacity-40 font-bold">Source:</span>
                      {resolvedBackground?.key && (
                        <span
                          className={cn(
                            "font-mono px-1.5 py-0.5 rounded border normal-case",
                            isDarkMode
                              ? "text-[#c4a77d] bg-[#141210] border-[#352c23]"
                              : "text-[#8b7355] bg-[#d4bc97] border-[#e8dfd0]"
                          )}
                        >
                          {resolvedBackground.key}
                        </span>
                      )}
                      <span className="opacity-60 flex items-center gap-1">
                        ({getBackgroundSourceLabel(resolvedBackground?.source || 'UNKNOWN')})
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                       <span className="text-[8px] font-mono opacity-40 uppercase truncate max-w-[200px]">
                         Original: {selectedScene.background}
                       </span>
                       {resolvedBackground?.source === 'USER_ASSIGNED_IMAGE' && (
                          <button 
                            onClick={async (e) => {
                               e.stopPropagation();
                               if (isProcessing) return;
                               setIsProcessing(true);
                               try {
                                 if (scope === 'scene') await Promise.resolve(onDelete('scene', sceneKey || selectedScene.id, undefined, resolvedBackground?.url || undefined));
                                 else await Promise.resolve(onDelete('page', sceneKey || selectedScene.id, selectedPageIndex, resolvedBackground?.url || undefined));
                               } finally {
                                 setIsProcessing(false);
                               }
                            }}
                            className="text-[8px] text-red-500 hover:text-red-700 font-bold uppercase tracking-widest ml-auto"
                          >
                             Clear Overrides
                          </button>
                       )}
                    </div>
                  </div>
                </div>
              )}

              {/* Show Scene Master as an option if we are in Page scope and have a page override */}
              {selectedScene && scope === 'page' && resolvedBackground?.url !== resolvedSceneBackground?.url && (
                <div 
                  className={cn(
                    "group relative cursor-pointer transition-all duration-300 border overflow-hidden flex flex-col",
                    isDarkMode
                      ? "bg-[#211c18] border-[#352c23] hover:border-[#8b7355]"
                      : "bg-[#decaa9] border-[#96784e] hover:border-[#8b7355]/50"
                  )}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (isProcessing) return;
                    setIsProcessing(true);
                    try {
                      // Archive the current active image before re-assigning if it's an S3 url
                      if (resolvedBackground?.url && resolvedBackground.url.includes('/api/s3/get?key=')) {
                        try {
                          const rawKey = resolvedBackground?.url.split('key=')[1];
                          const imageKey = decodeURIComponent(rawKey.split('&')[0]);
                          const { pageKey: detPageKey } = getDeterministicKeys();
                          const metaKey = `novels/${novelId}/pages/${assetFilter}/${detPageKey}.json`;
                          const currentMeta = metadata || { prompt: "Archived manually" };
                          await uploadMetadataWithHistory(metaKey, currentMeta, imageKey);
                          setImageRefreshKey(Date.now());
                        } catch (err) {
                          console.error("Failed to archive image:", err);
                        }
                      }
                      
                      // Simply delete the page-level override to restore fallback to scene master
                      await Promise.resolve(onDelete('page', sceneKey || selectedScene.id, selectedPageIndex, resolvedBackground?.url || undefined));
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                >
                  <div className={cn("aspect-video relative", isDarkMode ? "bg-[#141210]" : "bg-[#b79a70]")}>
                    {resolvedSceneBackground?.url ? (
                      <CachedAsset 
                        key={`fallback-gen-${imageRefreshKey}`}
                        src={getBustedUrl(resolvedSceneBackground.url) || ""} 
                        alt="Scene Master" 
                        className="w-full h-full object-cover"
                        refreshKey={imageRefreshKey}
                        store="backgrounds"
                      />
                    ) : (
                      <CachedAsset 
                        key={`fallback-def-${imageRefreshKey}`}
                        src={getBustedUrl(getOriginalBackgroundUrl(selectedScene.background)) || ""} 
                        alt="Scene Master" 
                        className="w-full h-full object-cover"
                        refreshKey={imageRefreshKey}
                        store="backgrounds"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors" />
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between mb-1">
                      <p className={cn("font-bold text-sm", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}>Scene Master</p>
                      <span
                        className={cn(
                          "text-[10px] px-1 font-bold uppercase",
                          isDarkMode ? "bg-purple-950/60 text-purple-300" : "bg-purple-100 text-purple-600"
                        )}
                      >
                        Fallback
                      </span>
                    </div>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className={cn(
                        "w-full mt-2 h-7 rounded-none border text-[10px] font-bold",
                        isDarkMode
                          ? "border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c]"
                          : "border-[#96784e] hover:bg-[#e3d4bb]"
                      )}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (isProcessing) return;
                        setIsProcessing(true);
                        try {
                          // Archive the current active image before re-assigning if it's an S3 url
                          if (resolvedBackground?.url && resolvedBackground.url.includes('/api/s3/get?key=')) {
                            try {
                              const rawKey = resolvedBackground.url.split('key=')[1];
                              const imageKey = decodeURIComponent(rawKey.split('&')[0]);
                              const { pageKey: detPageKey } = getDeterministicKeys();
                              const metaKey = `novels/${novelId}/pages/${assetFilter}/${detPageKey}.json`;
                              // Push the current image to history
                              const currentMeta = metadata || { prompt: "Archived manually" };
                              await uploadMetadataWithHistory(metaKey, currentMeta, imageKey);
                              setImageRefreshKey(Date.now()); // refresh the archive view
                            } catch (err) {
                              console.error("Failed to archive image:", err);
                            }
                          }

                          // Simply delete the page-level override to restore fallback to scene master
                          await Promise.resolve(onDelete('page', sceneKey || selectedScene.id, selectedPageIndex, resolvedBackground?.url || undefined));
                        } finally {
                          setIsProcessing(false);
                        }
                      }}
                      disabled={isGenerating || isProcessing}
                    >
                      {isProcessing && <Loader2 className="w-3 h-3 animate-spin mr-1 inline-block" />}
                      RESTORE SCENE MASTER
                    </Button>
                  </div>
                </div>
              )}

              {/* Show Original as an option if not active */}
              {selectedScene && (resolvedBackground?.source === 'S3_ASSET_MATCH' || resolvedBackground?.source === 'USER_ASSIGNED_IMAGE') && (
                <div 
                  className={cn(
                    "group relative cursor-pointer transition-all duration-300 border overflow-hidden flex flex-col",
                    isDarkMode
                      ? "bg-[#211c18] border-[#352c23] hover:border-[#8b7355]"
                      : "bg-[#decaa9] border-[#96784e] hover:border-[#8b7355]/50"
                  )}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (isProcessing) return;
                    setIsProcessing(true);
                    try {
                      const origUrl = getBustedUrl(getOriginalBackgroundUrl(selectedScene.background));
                      if (origUrl) {
                        if (scope === 'scene') await Promise.resolve(onGenerate(sceneKey || selectedScene.id, origUrl));
                        else if (onGeneratePage) await Promise.resolve(onGeneratePage(sceneKey || selectedScene.id, selectedPageIndex, origUrl));
                      } else {
                        if (scope === 'scene') await Promise.resolve(onReset(sceneKey || selectedScene.id));
                        else if (onResetPage) await Promise.resolve(onResetPage(sceneKey || selectedScene.id, selectedPageIndex));
                      }
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                >
                  <div className={cn("aspect-video relative", isDarkMode ? "bg-[#141210]" : "bg-[#b79a70]")}>
                    <CachedAsset 
                      src={getBustedUrl(getOriginalBackgroundUrl(selectedScene.background)) || ""} 
                      alt="Original" 
                      className="w-full h-full object-cover"
                      refreshKey={imageRefreshKey}
                      store="backgrounds"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors" />
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between mb-1">
                      <p className={cn("font-bold text-sm", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}>Original Master</p>
                      <span
                        className={cn(
                          "text-[10px] px-1 font-bold uppercase",
                          isDarkMode ? "bg-[#2e2822] text-[#b8afa2]" : "bg-[#c8af89] text-gray-500"
                        )}
                      >
                        Source
                      </span>
                    </div>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className={cn(
                        "w-full mt-2 h-7 rounded-none border text-[10px] font-bold",
                        isDarkMode
                          ? "border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c]"
                          : "border-[#96784e] hover:bg-[#e3d4bb]"
                      )}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (isProcessing) return;
                        setIsProcessing(true);
                        try {
                          // Explicitly assigning the original master suppresses auto-discovery logic
                          const origUrl = getBustedUrl(getOriginalBackgroundUrl(selectedScene.background));
                          if (origUrl) {
                            if (scope === 'scene') await Promise.resolve(onGenerate(sceneKey || selectedScene.id, origUrl));
                            else if (onGeneratePage) await Promise.resolve(onGeneratePage(sceneKey || selectedScene.id, selectedPageIndex, origUrl));
                          } else {
                            if (scope === 'scene') await Promise.resolve(onReset(sceneKey || selectedScene.id));
                            else if (onResetPage) await Promise.resolve(onResetPage(sceneKey || selectedScene.id, selectedPageIndex));
                          }
                        } finally {
                          setIsProcessing(false);
                        }
                      }}
                      disabled={isGenerating || isProcessing}
                    >
                      {isProcessing && <Loader2 className="w-3 h-3 animate-spin mr-1 inline-block" />}
                      RESTORE ORIGINAL
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Section: Generation Archive */}
          <div>
            <h3 className={cn("text-[10px] uppercase tracking-widest font-bold mb-4 flex items-center gap-2", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
              <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
              Generation Archive ({metadata?.history?.length || 0})
              <span className={cn("w-8 h-px", isDarkMode ? "bg-[#3d342b]" : "bg-[#d4c5b0]")} />
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {isLoadingMetadata && (
                <div className={cn("col-span-full py-12 flex flex-col items-center justify-center gap-3", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
                  <Loader2 className="w-8 h-8 animate-spin" />
                  <p className="text-xs font-serif italic tracking-wider">Accessing S3 Archives...</p>
                </div>
              )}

              {selectedScene && metadata?.history?.map((entry: any, hIdx: number) => {
              const imgSrc = entry.base64 ? `data:${entry.contentType || 'image/jpeg'};base64,${entry.base64}` : entry.url;
              return (
                <div 
                  key={`history-${hIdx}`}
                  className={cn(
                    "group relative cursor-pointer transition-all duration-300 border overflow-hidden flex flex-col shadow-sm",
                    isDarkMode
                      ? "bg-[#211c18] border-[#352c23] hover:border-[#8b7355]"
                      : "bg-[#decaa9] border-[#96784e] hover:border-[#8b7355]/50"
                  )}
                  onClick={() => setFullImage(imgSrc)}
                >
                  <div className={cn("aspect-video relative", isDarkMode ? "bg-[#141210]" : "bg-[#b79a70]")}>
                    {entry.base64 ? (
                      <img 
                        src={imgSrc} 
                        alt={`Archive ${hIdx}`} 
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <CachedAsset 
                        src={imgSrc} 
                        alt={`Archive ${hIdx}`} 
                        className="w-full h-full object-cover"
                        refreshKey={imageRefreshKey}
                        store="backgrounds"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors" />
                    <div className="absolute top-2 right-2 bg-[#8b7355]/80 text-white px-2 py-0.5 text-[8px] font-bold uppercase rounded-sm border border-white/10">
                      Archive v{metadata.history.length - hIdx}
                    </div>
                    <button 
                      className="absolute top-2 left-2 bg-red-500/80 text-white p-1 rounded-sm opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 z-10 border border-white/10"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteArchiveEntry(hIdx);
                      }}
                      title="Delete from archive"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between mb-1">
                      <p className={cn("font-bold text-[10px] truncate", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")} title={entry.prompt}>
                        {entry.timestamp ? new Date(entry.timestamp).toLocaleDateString() : 'Previous'}
                      </p>
                      <span className={cn("text-[8px] font-mono", isDarkMode ? "text-[#c4a77d]" : "text-[#8b7355]")}>
                        {entry.contentType ? entry.contentType.split('/')[1] : 'png'}
                      </span>
                    </div>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className={cn(
                        "w-full mt-2 h-7 rounded-none border text-[10px] font-bold",
                        isDarkMode
                          ? "border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c]"
                          : "border-[#96784e] hover:bg-[#e3d4bb]"
                      )}
                      disabled={isGenerating || isProcessing}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRestoreHistory(entry);
                      }}
                    >
                      {isProcessing ? <Loader2 className="w-3 h-3 animate-spin mr-1 inline-block" /> : null}
                      RESTORE FROM ARCHIVE
                    </Button>
                  </div>
                </div>
              );
            })}

            {/* Legacy Generated Page Backgrounds History (if any) - Only show if S3 archive is empty to bridge transition */}
            {selectedScene && scope === 'page' && (!metadata?.history || metadata.history.length === 0) && pageBackgroundHistory[selectedScene.id]?.map((url, idx) => {
              const isSelected = url === currentPageImageOverride;
              return (
                <div 
                  key={idx}
                  className={cn(
                    "group relative cursor-pointer transition-all duration-300 border overflow-hidden flex flex-col",
                    isDarkMode ? "bg-[#211c18]" : "bg-[#decaa9]",
                    isSelected
                      ? "border-2 border-[#8b7355] shadow-lg"
                      : isDarkMode
                        ? "border-[#352c23] hover:border-[#8b7355]"
                        : "border-[#96784e] hover:border-[#8b7355]/50"
                  )}
                  onClick={() => setFullImage(getBustedUrl(url) || '')}
                >
                  <div className={cn("aspect-video relative", isDarkMode ? "bg-[#141210]" : "bg-[#b79a70]")}>
                    <CachedAsset 
                      src={getBustedUrl(url) || ""} 
                      alt="Generated Page" 
                      className="w-full h-full object-cover"
                      refreshKey={imageRefreshKey}
                      store="backgrounds"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors" />
                    {isSelected && (
                      <div className="absolute top-2 right-2 bg-[#8b7355] text-white p-1 rounded-full border border-white/20">
                        <Check className="w-4 h-4" />
                      </div>
                    )}
                    <button 
                      className="absolute top-2 left-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 z-10"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (isProcessing) return;
                        setIsProcessing(true);
                        try {
                          await Promise.resolve(onDelete('history', selectedScene.id, undefined, url));
                        } finally {
                          setIsProcessing(false);
                        }
                      }}
                      disabled={isGenerating || isProcessing}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button 
                      className={cn(
                        "absolute bottom-2 left-2 p-1.5 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-sm border",
                        isDarkMode
                          ? "bg-[#191613]/90 text-[#ece6dd] border-[#3d342b] hover:bg-[#2a231c]"
                          : "bg-[#decaa9] text-gray-700 border-[#a4875e] hover:bg-[#bca076]"
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        setImageRefreshKey(Date.now());
                      }}
                      title="Force refresh image"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between mb-1">
                      <p
                        className={cn("font-bold text-sm truncate flex-1 mr-2", isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]")}
                        title={decodeURIComponent(url.split('/').pop()?.split('?')[0] || '')}
                      >
                        {decodeURIComponent(url.split('/').pop()?.split('?')[0] || '').replace(/\.(png|jpg|jpeg|webp)$/i, '')}
                      </p>
                      <span className="text-[10px] bg-[#8b7355]/15 text-[#c4a77d] px-1 font-bold uppercase shrink-0">AI</span>
                    </div>
                    <p className={cn("text-[10px] italic uppercase tracking-wider", isDarkMode ? "text-[#a89b8b]" : "text-[#5c4d3c]")}>
                      Page Stage Image
                    </p>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className={cn(
                        "w-full mt-2 h-7 rounded-none border text-[10px] font-bold disabled:opacity-50",
                        isDarkMode
                          ? "border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c]"
                          : "border-[#96784e] hover:bg-[#e3d4bb]"
                      )}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (isProcessing) return;
                        setIsProcessing(true);
                        try {
                          await Promise.resolve(onGeneratePage?.(selectedScene.id, selectedPageIndex, url));
                        } finally {
                          setIsProcessing(false);
                        }
                      }}
                      disabled={isSelected || isProcessing}
                    >
                      {isProcessing ? <Loader2 className="w-3 h-3 animate-spin mr-1 inline-block" /> : null}
                      {isSelected ? "CURRENTLY SELECTED" : "SELECT THIS ASSET"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

        {/* Footer */}
        <div
          className={cn(
            "p-4 border-t flex justify-between items-center",
            isDarkMode ? "bg-[#1f1a16] border-[#352c23]" : "bg-[#c8af89] border-[#96784e]"
          )}
        >
          {isConfirmingClear ? (
            <div className="flex items-center gap-2">
              <span className={cn("text-xs font-bold uppercase tracking-wider", isDarkMode ? "text-red-400" : "text-red-600")}>
                Clear all custom data?
              </span>
              <button 
                onClick={async () => {
                  if (isProcessing) return;
                  setIsProcessing(true);
                  try {
                    await Promise.resolve(onDelete('all', ''));
                  } finally {
                    setIsProcessing(false);
                    setIsConfirmingClear(false);
                  }
                }}
                disabled={isProcessing}
                className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-3 py-1.5 rounded-none flex items-center justify-center min-w-[160px]"
              >
                {isProcessing ? <Loader2 className="w-3 h-3 animate-spin" /> : "Permanently Delete All"}
              </button>
              <button 
                onClick={() => setIsConfirmingClear(false)}
                className={cn(
                  "border text-xs font-bold px-3 py-1.5 rounded-none",
                  isDarkMode
                    ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] hover:bg-[#2c251f]"
                    : "bg-[#decaa9] border-[#96784e] text-[#21150c]"
                )}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button 
              onClick={() => setIsConfirmingClear(true)}
              className={cn(
                "text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-none flex items-center gap-2 transition-colors border border-transparent cursor-pointer",
                isDarkMode
                  ? "text-red-400 hover:text-red-300 hover:bg-red-950/50 hover:border-red-800/50"
                  : "text-red-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200"
              )}
            >
              <Trash2 className="w-3 h-3" />
              Reset Library Assets
            </button>
          )}
          <Button 
            onClick={onClose}
            className={cn(
              "rounded-none px-8 font-serif uppercase tracking-[0.2em] text-xs h-10",
              isDarkMode
                ? "bg-[#d4c5b0] hover:bg-[#e5d8c5] text-[#181512]"
                : "bg-[#2c241a] hover:bg-[#3d3225] text-white"
            )}
          >
            Finalize
          </Button>
        </div>
      </Card>

      {/* Image Popup */}
      {fullImage && (
        <div 
          className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center modal-safe-backdrop cursor-zoom-out overflow-hidden"
          onClick={() => setFullImage(null)}
        >
          <StageTextureOverlay
            texture={activeStageTexture}
            intensity={activeStageTextureIntensity}
            isDarkMode={isDarkMode}
            variant="stage"
            className="z-0"
          />
          <div
            className="relative z-[1] inline-flex max-w-full max-h-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CachedAsset 
              src={fullImage} 
              alt="Full Preview" 
              className="max-w-full max-h-[min(88vh,var(--modal-safe-max-h))] object-contain"
              refreshKey={imageRefreshKey}
              store="backgrounds"
            />
          </div>
          <div className="absolute top-[max(1rem,calc(env(safe-area-inset-top)+0.5rem))] right-[max(1rem,calc(env(safe-area-inset-right)+0.5rem))] z-10 flex items-center gap-2">
            <Button 
              className="bg-white/20 hover:bg-white/40 text-white rounded-none flex items-center gap-2"
              onClick={(e) => {
                e.stopPropagation();
                setImageRefreshKey(Date.now());
                const sep = fullImage.includes('?') ? '&' : '?';
                setFullImage(`${fullImage.split('&v=')[0].split('?v=')[0]}${sep}v=${Date.now()}`);
              }}
            >
              <RefreshCw className="w-5 h-5" />
            </Button>
            <Button 
              className="bg-white/20 hover:bg-white/40 text-white rounded-none"
              onClick={() => setFullImage(null)}
            >
              <X className="w-6 h-6" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
