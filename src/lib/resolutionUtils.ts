import { Scene, NovelMetadata } from '../types';
import { getLoadedNovelThemes } from './thematicBackgroundsLoader';
import { NOVELS_METADATA } from '../data/novels/metadata';

export interface BackgroundResolutionResult {
  url: string | null;
  source: 'UNKNOWN' | 'USER_ASSIGNED_IMAGE' | 'USER_ASSIGNED_CATEGORY_OVERRIDE' | 'USER_ASSIGNED_THEME' | 'S3_CHAPTER_OVERRIDE' | 'S3_SCENE_OVERRIDE' | 'DATA_DIRECT_URL' | 'S3_ASSET_MATCH' | 'THEMATIC_FALLBACK' | 'LOCAL_FALLBACK';
  key?: string;
}

export function sanitizeS3Url(url: string): string {
  if (typeof url !== 'string' || !url) return '';
  if (url.includes('amazonaws.com')) {
    try {
      const urlObj = new URL(url);
      const key = urlObj.pathname.substring(1); // Remove leading slash
      return `/api/s3/get?key=${encodeURIComponent(key)}`;
    } catch (e) {
      return url;
    }
  }
  return url;
}

export function resolveCoverImage(metadata?: NovelMetadata, novelId?: string): string {
  if (!metadata) return '';
  const rawCover = metadata.coverImage;
  if (!rawCover) return '';

  if (rawCover.startsWith('http://') || rawCover.startsWith('https://') || rawCover.startsWith('/')) {
    return sanitizeS3Url(rawCover);
  }

  const id = novelId || metadata.id;
  const normalizedId = (id || '').replace(/[-_](unabridged|abridged)$/i, '');
  const loadedThemes = getLoadedNovelThemes();
  const themes = loadedThemes?.[normalizedId] || loadedThemes?.[id];

  if (themes) {
    if (themes[rawCover]) return sanitizeS3Url(themes[rawCover]);
    if (themes['default']) return sanitizeS3Url(themes['default']);
    const firstKey = Object.keys(themes)[0];
    if (firstKey && themes[firstKey]) return sanitizeS3Url(themes[firstKey]);
  }

  return '';
}

/**
 * Maps a local book cover URL (`/images/covers/<slug>.(jpg|jpeg|png|webp)`) to its
 * pre-generated compact progressive JPEG thumbnail (`/images/covers/thumbs/<slug>.jpg`).
 * Preserves any query parameters (e.g. `?v=...`) and returns the original URL unchanged
 * for non-local or already-thumbnail URLs.
 */
export function resolveCoverThumbnail(coverUrl?: string): string {
  if (!coverUrl || typeof coverUrl !== 'string') return '';
  const qIndex = coverUrl.indexOf('?');
  const pathname = qIndex >= 0 ? coverUrl.slice(0, qIndex) : coverUrl;
  const search = qIndex >= 0 ? coverUrl.slice(qIndex) : '';
  const match = pathname.match(/^((?:https?:\/\/[^/]+)?\/images\/covers)\/([^/]+)\.(?:jpg|jpeg|png|webp)$/i);
  if (!match) return coverUrl;
  return `${match[1]}/thumbs/${match[2]}.jpg${search}`;
}

let metadataByIdCache: Map<string, NovelMetadata> | null = null;

function getMetadataByIdMap(): Map<string, NovelMetadata> {
  if (!metadataByIdCache || metadataByIdCache.size !== NOVELS_METADATA.length) {
    metadataByIdCache = new Map(NOVELS_METADATA.map((n) => [n.id, n]));
  }
  return metadataByIdCache;
}

function getBookCoverFallbackUrl(novelId: string): string {
  const normalizedId = (novelId || '').replace(/[-_](unabridged|abridged)$/i, '');
  const byId = getMetadataByIdMap();
  const meta = byId.get(normalizedId) || byId.get(novelId);
  return meta ? resolveCoverImage(meta, normalizedId) : '';
}

export interface ResolutionState {
  novelId: string;
  assetVersion: number;
  chapterIndex?: number;
  sceneIndex?: number;
  assets?: { key: string; url: string }[];
  assetFilter?: 'abridged' | 'unabridged';
  overrides?: {
    globalPageImageOverrides?: Record<string, string>;
    globalSceneImageOverrides?: Record<string, string>;
    globalChapterImageOverrides?: Record<string, string>;
    globalBackgroundOverrides?: Record<string, string>;
  };
}

export function getDeterministicChapterKey(novelId: string, chapterIndex: number) {
  return `${novelId}-c${chapterIndex + 1}`;
}

export function getDeterministicSceneKey(novelId: string, chapterIndex: number, sceneIndex: number) {
  return `${novelId}-c${chapterIndex + 1}-s${sceneIndex}`;
}

export function getDeterministicPageKey(novelId: string, chapterIndex: number, sceneIndex: number, dialogueIdx: number) {
  return `${novelId}-c${chapterIndex + 1}-s${sceneIndex}-${dialogueIdx}`;
}

export function getAssignmentsKey(novelId: string, _assetFilter?: string) {
  return `novels/${novelId}/assignments.json`;
}

export interface MergedAssignmentOverrides {
  pages: Record<string, string>;
  scenes: Record<string, string>;
  chapters: Record<string, string>;
  backgrounds: Record<string, string>;
}

export function mergeAssignmentsForFilter(
  assignments: any,
  assetFilter: 'abridged' | 'unabridged' = 'abridged'
): MergedAssignmentOverrides {
  const filterMap = (obj: any): Record<string, string> => {
    const cleaned: Record<string, string> = {};
    if (!obj || typeof obj !== 'object') return cleaned;
    Object.entries(obj).forEach(([k, v]) => {
      if (typeof v === 'string' && v && !v.includes('_hist_')) {
        cleaned[k] = v;
      }
    });
    return cleaned;
  };

  if (!assignments || typeof assignments !== 'object') {
    return { pages: {}, scenes: {}, chapters: {}, backgrounds: {} };
  }

  const manual = assignments.manual && typeof assignments.manual === 'object' ? assignments.manual : {};

  const pages: Record<string, string> = {
    ...filterMap(assignments.pages),
    ...(assetFilter === 'abridged' ? filterMap(assignments.pages_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(assignments.pages_unabridged) : {}),
    ...filterMap(manual.pages),
    ...(assetFilter === 'abridged' ? filterMap(manual.pages_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(manual.pages_unabridged) : {}),
  };

  const scenes: Record<string, string> = {
    ...filterMap(assignments.scenes),
    ...(assetFilter === 'abridged' ? filterMap(assignments.scenes_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(assignments.scenes_unabridged) : {}),
    ...filterMap(manual.scenes),
    ...(assetFilter === 'abridged' ? filterMap(manual.scenes_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(manual.scenes_unabridged) : {}),
  };

  const chapters: Record<string, string> = {
    ...filterMap(assignments.chapters),
    ...(assetFilter === 'abridged' ? filterMap(assignments.chapters_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(assignments.chapters_unabridged) : {}),
    ...filterMap(manual.chapters),
    ...(assetFilter === 'abridged' ? filterMap(manual.chapters_abridged) : {}),
    ...(assetFilter === 'unabridged' ? filterMap(manual.chapters_unabridged) : {}),
  };

  const backgrounds: Record<string, string> = {
    ...filterMap(assignments.backgrounds),
    ...filterMap(manual.backgrounds),
  };

  return { pages, scenes, chapters, backgrounds };
}

export function resolveSceneBackground(
  scene: Scene,
  dialogueIdx: number | null,
  state: ResolutionState
): BackgroundResolutionResult {
  const { 
    novelId, 
    assetVersion, 
    chapterIndex, 
    sceneIndex, 
    overrides = {}
  } = state;
  const { 
    globalPageImageOverrides = {},
    globalSceneImageOverrides = {},
    globalChapterImageOverrides = {},
    globalBackgroundOverrides = {}
  } = overrides;

  const addVersion = (url: string) => {
    if (!url) return url;
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const sanitized = sanitizeS3Url(url);
    const cleaned = sanitized.replace(/([?&])v=\d+(&?)/g, (_, p1, p2) => (p1 === '?' && p2 ? '?' : p2 ? p1 : '')).replace(/[?&]$/, '');
    const separator = cleaned.includes('?') ? '&' : '?';
    return `${cleaned}${separator}v=${assetVersion}`;
  };

  const hasIndices = chapterIndex !== undefined && sceneIndex !== undefined;

  // 1. Check for page-specific background assignment
  if (dialogueIdx !== null) {
    const deterministicPageKey = hasIndices ? getDeterministicPageKey(novelId, chapterIndex, sceneIndex, dialogueIdx) : null;
    const legacyPageKey = `${scene.id}_${dialogueIdx}`;

    // Global assignment
    if (deterministicPageKey && globalPageImageOverrides[deterministicPageKey]) {
      return { url: addVersion(globalPageImageOverrides[deterministicPageKey]), source: 'S3_ASSET_MATCH', key: deterministicPageKey };
    }
    if (globalPageImageOverrides[legacyPageKey]) {
      return { url: addVersion(globalPageImageOverrides[legacyPageKey]), source: 'S3_ASSET_MATCH', key: legacyPageKey };
    }
  }

  // 2. Check for scene-specific background assignment (S3 Overrides from assignments.json)
  const deterministicSceneKey = hasIndices ? getDeterministicSceneKey(novelId, chapterIndex, sceneIndex) : null;

  // Global assignment from assignments.json
  if (deterministicSceneKey && globalSceneImageOverrides[deterministicSceneKey]) {
    return { url: addVersion(globalSceneImageOverrides[deterministicSceneKey]), source: 'S3_ASSET_MATCH', key: deterministicSceneKey };
  }
  if (globalSceneImageOverrides[scene.id]) {
    return { url: addVersion(globalSceneImageOverrides[scene.id]), source: 'S3_ASSET_MATCH', key: scene.id };
  }

  // 3. Check for chapter-specific background assignment (from assignments.json)
  const deterministicChapterKey = hasIndices ? getDeterministicChapterKey(novelId, chapterIndex) : null;
  const altChapterKey = hasIndices ? `${novelId}-ch${chapterIndex + 1}` : null;
  if (deterministicChapterKey && globalChapterImageOverrides[deterministicChapterKey]) {
    return { url: addVersion(globalChapterImageOverrides[deterministicChapterKey]), source: 'S3_CHAPTER_OVERRIDE', key: deterministicChapterKey };
  }
  if (altChapterKey && globalChapterImageOverrides[altChapterKey]) {
    return { url: addVersion(globalChapterImageOverrides[altChapterKey]), source: 'S3_CHAPTER_OVERRIDE', key: altChapterKey };
  }

  // 4. Check for deterministic match in S3 assets (Direct Discovery)
  if (dialogueIdx !== null) {
    const deterministicPageKey = hasIndices ? getDeterministicPageKey(novelId, chapterIndex, sceneIndex, dialogueIdx) : null;
    if (deterministicPageKey && state.assets) {
      const match = state.assets.find(a => {
        if (!a.key.includes(deterministicPageKey + '.png')) return false;
        if (state.assetFilter === "unabridged" && a.key.includes("/abridged/") && !a.key.includes("/unabridged/")) return false;
        if (state.assetFilter !== "unabridged" && a.key.includes("/unabridged/")) return false;
        return true;
      });
      if (match) {
        return { url: addVersion(match.url), source: 'S3_ASSET_MATCH', key: deterministicPageKey };
      }
    }
  }
  
  if (deterministicSceneKey && state.assets) {
    const match = state.assets.find(a => {
      if (!a.key.includes(deterministicSceneKey + '.png')) return false;
      if (a.key.match(/-\d+\.png$/)) return false;
      if (state.assetFilter === "unabridged" && a.key.includes("/abridged/") && !a.key.includes("/unabridged/")) return false;
      if (state.assetFilter !== "unabridged" && a.key.includes("/unabridged/")) return false;
      return true;
    });
    if (match) {
       return { url: addVersion(match.url), source: 'S3_ASSET_MATCH', key: deterministicSceneKey };
    }
  }

  if (deterministicChapterKey && state.assets) {
    const match = state.assets.find(a => {
      // Ensure exact key match with extension
      if (!a.key.includes(deterministicChapterKey + '.png')) return false;
      // Ensure it's not a more specific asset (like a scene or page containing this chapter key)
      if (a.key.match(/-s\d/) || a.key.match(/-\d+\.png$/)) return false;
      
      if (state.assetFilter === "unabridged" && a.key.includes("/abridged/") && !a.key.includes("/unabridged/")) return false;
      if (state.assetFilter !== "unabridged" && a.key.includes("/unabridged/")) return false;
      return true;
    });
    if (match) {
       return { url: addVersion(match.url), source: 'S3_ASSET_MATCH', key: deterministicChapterKey };
    }
  }

  // 5. Category-based & thematic background lookup
  let category = scene.background || 'default';
  if (category.includes('%2F')) {
    category = decodeURIComponent(category);
  }
  category = category.split('/').pop()?.replace(/\.(png|jpg|jpeg|webp)$/i, '') || category;

  // Explicit category override from assignments.json takes priority over static fallbacks
  if (category && globalBackgroundOverrides[category]) {
    return { url: addVersion(globalBackgroundOverrides[category]), source: 'S3_ASSET_MATCH', key: category };
  }

  const normalizedNovelId = (novelId || '').replace(/[-_](unabridged|abridged)$/i, '');
  const loadedThemes = getLoadedNovelThemes();
  const novelThemes = loadedThemes?.[normalizedNovelId] || loadedThemes?.[novelId];
  const coverFallbackUrl = getBookCoverFallbackUrl(novelId);
  const stripVersion = (url: string) => sanitizeS3Url(url).split('?')[0];
  const isBespokeThemeUrl = (url?: string): url is string => {
    if (!url) return false;
    if (!coverFallbackUrl) return true;
    return stripVersion(url) !== stripVersion(coverFallbackUrl);
  };

  // Live S3 fallback discovery (ensures newly batch-generated fallbacks apply immediately without rebuild/HMR)
  if (state.assets && state.assets.length > 0) {
    const findS3Fallback = (fallbackKey: string) =>
      state.assets!.find(
        (a) =>
          a.key === `backgrounds/fallbacks/${normalizedNovelId}/${fallbackKey}.png` ||
          a.key === `backgrounds/fallbacks/${normalizedNovelId}/${fallbackKey}.jpg` ||
          a.key === `backgrounds/fallbacks/${novelId}/${fallbackKey}.png` ||
          a.key === `backgrounds/fallbacks/${novelId}/${fallbackKey}.jpg`,
      );

    if (category !== 'default') {
      const s3CategoryFallback = findS3Fallback(category);
      if (s3CategoryFallback) {
        return { url: addVersion(s3CategoryFallback.url), source: 'THEMATIC_FALLBACK', key: category };
      }
    }

    const chapterDefaultKey = `ch${(chapterIndex !== undefined ? chapterIndex : 0) + 1}_default`;
    const s3ChapterFallback = findS3Fallback(chapterDefaultKey);
    if (s3ChapterFallback) {
      return { url: addVersion(s3ChapterFallback.url), source: 'THEMATIC_FALLBACK', key: chapterDefaultKey };
    }
  }
  
  if (novelThemes) {
    // 1. Specific named theme (if background is set to a bespoke background for this book)
    if (category !== 'default' && isBespokeThemeUrl(novelThemes[category])) {
      return { url: addVersion(novelThemes[category]), source: 'THEMATIC_FALLBACK', key: category };
    }
    
    // 2. Chapter-specific fallback (e.g. ch1_default)
    const chapterDefaultKey = `ch${(chapterIndex !== undefined ? chapterIndex : 0) + 1}_default`;
    if (isBespokeThemeUrl(novelThemes[chapterDefaultKey])) {
      return { url: addVersion(novelThemes[chapterDefaultKey]), source: 'THEMATIC_FALLBACK', key: chapterDefaultKey };
    }

    // 3. Theme's global default (check manual default override first if present)
    if (globalBackgroundOverrides['default']) {
      return { url: addVersion(globalBackgroundOverrides['default']), source: 'S3_ASSET_MATCH', key: 'default' };
    }
    if (state.assets && state.assets.length > 0) {
      const s3DefaultFallback = state.assets.find(
        (a) =>
          a.key === `backgrounds/fallbacks/${normalizedNovelId}/default.png` ||
          a.key === `backgrounds/fallbacks/${normalizedNovelId}/default.jpg` ||
          a.key === `backgrounds/fallbacks/${novelId}/default.png` ||
          a.key === `backgrounds/fallbacks/${novelId}/default.jpg`,
      );
      if (s3DefaultFallback) {
        return { url: addVersion(s3DefaultFallback.url), source: 'THEMATIC_FALLBACK', key: category === 'default' ? 'default' : category };
      }
    }
    if (isBespokeThemeUrl(novelThemes['default'])) {
      return { url: addVersion(novelThemes['default']), source: 'THEMATIC_FALLBACK', key: category === 'default' ? 'default' : category };
    }
  }

  if (globalBackgroundOverrides['default']) {
    return { url: addVersion(globalBackgroundOverrides['default']), source: 'S3_ASSET_MATCH', key: 'default' };
  }

  if (state.assets && state.assets.length > 0) {
    const s3DefaultFallback = state.assets.find(
      (a) =>
        a.key === `backgrounds/fallbacks/${normalizedNovelId}/default.png` ||
        a.key === `backgrounds/fallbacks/${normalizedNovelId}/default.jpg` ||
        a.key === `backgrounds/fallbacks/${novelId}/default.png` ||
        a.key === `backgrounds/fallbacks/${novelId}/default.jpg`,
    );
    if (s3DefaultFallback) {
      return { url: addVersion(s3DefaultFallback.url), source: 'THEMATIC_FALLBACK', key: 'default' };
    }
  }

  // Default fallback when no background exists for this book: use the book cover itself
  if (coverFallbackUrl) {
    return { url: addVersion(coverFallbackUrl), source: 'THEMATIC_FALLBACK', key: 'default' };
  }

  // If the original scene.background is a full URL or API path, return it as-is
  if (scene.background.startsWith('http') || scene.background.startsWith('/api/')) {
    return { url: addVersion(scene.background), source: 'THEMATIC_FALLBACK', key: category };
  }

  // Catalog book with intentionally skipped cover and no generated S3 background yet
  if (novelThemes && (Object.prototype.hasOwnProperty.call(novelThemes, category) || Object.prototype.hasOwnProperty.call(novelThemes, 'default'))) {
    return { url: null, source: 'THEMATIC_FALLBACK', key: category };
  }

  // Final fallback for non-catalog entries without a cover
  const fallbackUrl = `/images/backgrounds/${category}.png`;
  return { url: addVersion(fallbackUrl), source: 'LOCAL_FALLBACK', key: category };
}


