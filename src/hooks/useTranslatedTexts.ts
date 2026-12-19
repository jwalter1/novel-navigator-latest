import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  getCachedPassageTranslation,
  subscribeToTranslationCache,
  translatePassagesBatch,
} from '../services/translationService';
import type { Chapter, NovelMetadata } from '../types';
import { getQuickBookOverview } from '../data/novelShortOverviews';

/**
 * Translates an arbitrary list of dynamic text strings (book titles, descriptions,
 * genres, chapter titles, scene titles/descriptions, etc.) into the active language.
 * Returns a lookup function `tr(raw)` that synchronously serves cached translations
 * and seamlessly updates when uncached entries arrive.
 */
export function useTranslatedTexts(
  texts: ReadonlyArray<string | null | undefined>,
  options?: {
    novelTitle?: string;
    enabled?: boolean;
  },
): (raw: string | null | undefined) => string {
  const { language, isNonEnglish } = useLanguage();
  const enabled = isNonEnglish && (options?.enabled ?? true);
  const novelTitle = options?.novelTitle;

  const [cacheVersion, setCacheVersion] = React.useState(0);

  // Deduplicated ordered list of non-empty strings to translate
  const uniqueTexts = React.useMemo(() => {
    if (!enabled) return [] as string[];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of texts) {
      if (typeof raw !== 'string') continue;
      const clean = raw.trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push(clean);
    }
    return list;
  }, [enabled, texts]);

  const signature = React.useMemo(() => {
    if (!enabled || uniqueTexts.length === 0) return '';
    return `${language}|${uniqueTexts.length}|${uniqueTexts.join('\u0001')}`;
  }, [enabled, language, uniqueTexts]);

  // Stay in sync when another component populates the shared translation cache
  React.useEffect(() => {
    if (!enabled) return;
    return subscribeToTranslationCache(() => {
      setCacheVersion((v) => v + 1);
    });
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || uniqueTexts.length === 0) return;

    const missing: Array<{ index: number; text: string }> = [];
    for (let i = 0; i < uniqueTexts.length; i++) {
      const text = uniqueTexts[i];
      if (getCachedPassageTranslation(language, text) === null) {
        missing.push({ index: i, text });
      }
    }

    if (missing.length === 0) return;

    const controller = new AbortController();
    let cancelled = false;

    const run = async () => {
      try {
        // Translate the first 24 items immediately (metadata + active chapter/scenes),
        // then stream remaining items in chunks of 24 so updates appear progressively.
        const CHUNK = 24;
        for (let offset = 0; offset < missing.length; offset += CHUNK) {
          if (cancelled || controller.signal.aborted) break;
          const batch = missing.slice(offset, offset + CHUNK);
          const res = await translatePassagesBatch({
            targetLanguage: language,
            passages: batch,
            novelTitle,
            signal: controller.signal,
          });
          if (cancelled) break;
          if (Object.keys(res.translations).length > 0) {
            setCacheVersion((v) => v + 1);
          }
          if (res.error) break;
        }
      } catch {
        // Ignore unexpected errors/aborts
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, language, novelTitle, signature]);

  return React.useCallback(
    (raw: string | null | undefined): string => {
      if (typeof raw !== 'string') return '';
      if (!enabled) return raw;
      const clean = raw.trim();
      if (!clean) return raw;
      const cached = getCachedPassageTranslation(language, clean);
      return cached !== null ? cached : raw;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, language, cacheVersion],
  );
}

/**
 * Translates a novel's title, metadata (description, genres, reading time estimates),
 * and chapter/scene titles & descriptions (`precedence`), prioritizing metadata and
 * the currently active chapter first.
 */
export function useNovelOutlineTranslation(params: {
  metadata?: Partial<NovelMetadata> | null;
  chapters?: Chapter[];
  currentChapterIndex?: number;
  enabled?: boolean;
  includeAllChapters?: boolean;
}): (raw: string | null | undefined) => string {
  const {
    metadata,
    chapters,
    currentChapterIndex = 0,
    enabled = true,
    includeAllChapters = true,
  } = params;

  // Metadata translates in its own stable request so loading chapters never aborts it.
  const metadataTexts = React.useMemo(() => {
    if (!enabled || !metadata) return [] as string[];
    const list: string[] = [];
    if (metadata.title) list.push(metadata.title);
    if (metadata.description) list.push(metadata.description);
    if (metadata.id) {
      const overview = getQuickBookOverview(metadata.id, metadata.description);
      if (overview) list.push(overview);
    }
    if (Array.isArray(metadata.genre)) {
      for (const g of metadata.genre) if (g) list.push(g);
    } else if (typeof metadata.genre === 'string' && metadata.genre) {
      list.push(metadata.genre);
    }
    if (metadata.abridgedEstimate) list.push(metadata.abridgedEstimate);
    if (metadata.unabridgedEstimate) list.push(metadata.unabridgedEstimate);
    if (metadata.originalLanguage) list.push(metadata.originalLanguage);
    return list;
  }, [enabled, metadata]);

  const outlineTexts = React.useMemo(() => {
    const list: string[] = [];
    if (!enabled || !Array.isArray(chapters) || chapters.length === 0) return list;
    const pushChapter = (chap?: Chapter) => {
      if (!chap) return;
      if (chap.title) list.push(chap.title);
      for (const sc of chap.scenes || []) {
        if (sc.title) list.push(sc.title);
        if (sc.precedence) list.push(sc.precedence);
      }
    };
    pushChapter(chapters[currentChapterIndex]);
    for (const offset of [-1, 1, 2]) pushChapter(chapters[currentChapterIndex + offset]);
    if (includeAllChapters) {
      for (const chap of chapters) if (chap.title) list.push(chap.title);
      let sceneCount = 0;
      const MAX_EXTRA_SCENES = 160;
      for (const chap of chapters) {
        for (const sc of chap.scenes || []) {
          if (sceneCount >= MAX_EXTRA_SCENES) break;
          if (sc.title) {
            list.push(sc.title);
            sceneCount += 1;
          }
        }
        if (sceneCount >= MAX_EXTRA_SCENES) break;
      }
    }
    return list;
  }, [enabled, chapters, currentChapterIndex, includeAllChapters]);

  const trMeta = useTranslatedTexts(metadataTexts, {
    novelTitle: metadata?.title,
    enabled,
  });
  const trOutline = useTranslatedTexts(outlineTexts, {
    novelTitle: metadata?.title,
    enabled: enabled && outlineTexts.length > 0,
  });

  return React.useCallback(
    (raw: string | null | undefined): string => {
      if (typeof raw !== 'string') return '';
      const metaHit = trMeta(raw);
      if (metaHit !== raw) return metaHit;
      return trOutline(raw);
    },
    [trMeta, trOutline],
  );
}

/**
 * Lightweight read-only cache lookup hook for list items / cards whose
 * translations are batch-fetched by a parent container (e.g. NovelLanding).
 * Subscribes to cache updates without issuing duplicate network requests.
 */
export function useCachedTranslation(): (raw: string | null | undefined) => string {
  const { language, isNonEnglish } = useLanguage();
  const [cacheVersion, setCacheVersion] = React.useState(0);

  React.useEffect(() => {
    if (!isNonEnglish) return;
    return subscribeToTranslationCache(() => {
      setCacheVersion((v) => v + 1);
    });
  }, [isNonEnglish]);

  return React.useCallback(
    (raw: string | null | undefined): string => {
      if (typeof raw !== 'string') return '';
      if (!isNonEnglish) return raw;
      const clean = raw.trim();
      if (!clean) return raw;
      const cached = getCachedPassageTranslation(language, clean);
      return cached !== null ? cached : raw;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isNonEnglish, language, cacheVersion],
  );
}

