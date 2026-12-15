import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  getCachedPassageTranslation,
  translatePassagesBatch,
} from '../services/translationService';
import type { DialogueLine } from '../types';

export interface UseSceneTranslationResult {
  isTranslationActive: boolean;
  isTranslating: boolean;
  translationError: 'offline' | 'failed' | null;
  translatedByIndex: Record<number, string>;
}

/**
 * Translates dialogue/narration passages for the active scene into the user's selected
 * non-English language whenever `translateBookText` is enabled.
 * Immediately serves cached translations synchronously before fetching any missing lines.
 */
export function useSceneTranslation(params: {
  dialogue: DialogueLine[] | undefined;
  novelTitle?: string;
  /** BCP-47 / app language code of the book's imported verbatim original text (if any). */
  originalLanguageCode?: string;
  /** Optional priority window (e.g. current active dialogue index) translated first. */
  focusIndex?: number;
  enabledOverride?: boolean;
}): UseSceneTranslationResult {
  const { dialogue, novelTitle, originalLanguageCode, focusIndex, enabledOverride } = params;
  const { language, isNonEnglish, translateBookText } = useLanguage();

  const isTranslationActive =
    isNonEnglish && (enabledOverride !== undefined ? enabledOverride : translateBookText);

  const [translatedByIndex, setTranslatedByIndex] = React.useState<Record<number, string>>({});
  const [isTranslating, setIsTranslating] = React.useState(false);
  const [translationError, setTranslationError] = React.useState<'offline' | 'failed' | null>(
    null,
  );

  const focusIndexRef = React.useRef(focusIndex);
  focusIndexRef.current = focusIndex;

  React.useEffect(() => {
    if (!isTranslationActive || !dialogue || dialogue.length === 0) {
      setTranslatedByIndex({});
      setIsTranslating(false);
      setTranslationError(null);
      return;
    }

    // 1. Hydrate imported verbatim original-language text (when language matches) and cached entries
    const matchesOriginalLanguage = Boolean(
      originalLanguageCode &&
        originalLanguageCode.trim().toLowerCase() === language.toLowerCase(),
    );
    const initialCached: Record<number, string> = {};
    const missing: Array<{ index: number; text: string }> = [];
    for (let i = 0; i < dialogue.length; i++) {
      const verbatimOriginal = matchesOriginalLanguage
        ? dialogue[i]?.originalLanguageText?.trim()
        : "";
      if (verbatimOriginal) {
        initialCached[i] = verbatimOriginal;
        continue;
      }
      const rawText = dialogue[i]?.text || '';
      if (!rawText.trim()) continue;
      const hit = getCachedPassageTranslation(language, rawText);
      if (hit !== null) {
        initialCached[i] = hit;
      } else {
        missing.push({ index: i, text: rawText });
      }
    }

    setTranslatedByIndex(initialCached);
    setTranslationError(null);

    if (missing.length === 0) {
      setIsTranslating(false);
      return;
    }

    // Prioritize passages around focusIndex so the visible line translates first
    const startFocus = focusIndexRef.current;
    if (typeof startFocus === 'number' && startFocus >= 0) {
      missing.sort(
        (a, b) => Math.abs(a.index - startFocus) - Math.abs(b.index - startFocus),
      );
    }

    const controller = new AbortController();
    let cancelled = false;
    setIsTranslating(true);

    const run = async () => {
      try {
        // Translate first batch right away so the reader sees results immediately, then continue remaining lines
        const firstBatch = missing.slice(0, 12);
        const restBatches = missing.slice(12);

        const firstRes = await translatePassagesBatch({
          targetLanguage: language,
          passages: firstBatch,
          novelTitle,
          signal: controller.signal,
        });

        if (cancelled) return;
        if (Object.keys(firstRes.translations).length > 0) {
          setTranslatedByIndex((prev) => ({ ...prev, ...firstRes.translations }));
        }
        if (firstRes.error) {
          setTranslationError(firstRes.error);
          setIsTranslating(false);
          return;
        }

        if (restBatches.length > 0) {
          const restRes = await translatePassagesBatch({
            targetLanguage: language,
            passages: restBatches,
            novelTitle,
            signal: controller.signal,
          });
          if (cancelled) return;
          if (Object.keys(restRes.translations).length > 0) {
            setTranslatedByIndex((prev) => ({ ...prev, ...restRes.translations }));
          }
          if (restRes.error) {
            setTranslationError(restRes.error);
          }
        }

        if (!cancelled) {
          setIsTranslating(false);
        }
      } catch {
        if (!cancelled) {
          setIsTranslating(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isTranslationActive, language, dialogue, novelTitle, originalLanguageCode]);

  return {
    isTranslationActive,
    isTranslating,
    translationError,
    translatedByIndex,
  };
}
