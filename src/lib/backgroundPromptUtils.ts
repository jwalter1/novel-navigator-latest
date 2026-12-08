import { apiFetch as fetch } from './apiAuthFetch';
import { Chapter, Novel, Scene } from '../types';

export interface ScenePromptParams {
  novelId?: string;
  novelTitle: string;
  author?: string;
  chapterTitle?: string;
  scene: Scene;
  chapter?: Chapter;
  scope: 'chapter' | 'scene' | 'page';
  pageIndex?: number;
  stylePrompt?: string;
}

const distilledPromptCache = new Map<string, string>();

/**
 * Resolves the narrative scene for text extraction.
 * If the current scene is an auto-injected chapter intro ("chapter-X-intro"),
 * falls back to the chapter's first substantive narrative scene so imagery
 * reflects the actual opening prose rather than just the chapter title text.
 */
function resolveSubstantiveScene(scene: Scene, chapter?: Chapter): Scene {
  const isIntro = scene.id.startsWith('chapter-') && scene.id.endsWith('-intro');
  if (isIntro && chapter?.scenes?.length) {
    const firstReal = chapter.scenes.find(
      (s) => !(s.id.startsWith('chapter-') && s.id.endsWith('-intro')) && s.dialogue?.length > 0,
    );
    if (firstReal) return firstReal;
  }
  return scene;
}

/**
 * Extracts representative narrative prose from a scene or page for prompt synthesis.
 */
export function extractSceneNarrativeText(
  scene: Scene,
  scope: 'chapter' | 'scene' | 'page',
  pageIndex: number = 0,
  chapter?: Chapter,
): {
  sceneDescription: string;
  focusText: string;
  passageText: string;
} {
  const sourceScene = resolveSubstantiveScene(scene, chapter);
  const lines = sourceScene.dialogue || [];
  const sceneDescription =
    (scene.backgroundDescription && scene.backgroundDescription.trim()) ||
    (sourceScene.backgroundDescription && sourceScene.backgroundDescription.trim()) ||
    '';

  if (lines.length === 0) {
    return {
      sceneDescription,
      focusText: scene.title || chapter?.title || '',
      passageText: scene.title || chapter?.title || '',
    };
  }

  if (scope === 'page' && sourceScene === scene) {
    const safeIdx = Math.max(0, Math.min(pageIndex, lines.length - 1));
    const focusText = (lines[safeIdx]?.text || '').trim().slice(0, 700);
    const startIdx = Math.max(0, safeIdx - 2);
    const endIdx = Math.min(lines.length, safeIdx + 3);
    const surroundingText = lines
      .slice(startIdx, endIdx)
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join(' ')
      .slice(0, 1400);

    return {
      sceneDescription,
      focusText,
      passageText: surroundingText || focusText,
    };
  }

  const total = lines.length;
  const sampledIndices = new Set<number>();
  for (let i = 0; i < Math.min(3, total); i++) sampledIndices.add(i);
  if (total > 6) {
    const mid = Math.floor(total / 2);
    sampledIndices.add(Math.max(0, mid - 1));
    sampledIndices.add(mid);
    if (mid + 1 < total) sampledIndices.add(mid + 1);
  }
  if (total > 3) {
    sampledIndices.add(total - 2);
    sampledIndices.add(total - 1);
  }

  const ordered = Array.from(sampledIndices)
    .sort((a, b) => a - b)
    .map((i) => lines[i]?.text?.trim())
    .filter(Boolean);

  const passageText = ordered.join(' ').slice(0, 1800);
  const focusText = lines
    .slice(0, Math.min(2, total))
    .map((l) => l.text.trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 600);

  return {
    sceneDescription,
    focusText,
    passageText,
  };
}

/**
 * Builds a clean, text-grounded image generation prompt deterministically without API calls.
 * Places the concrete setting and passage details BEFORE style instructions so artistic style
 * does not override the physical setting of the passage.
 */
export function buildTextGroundedImagePrompt(params: ScenePromptParams): string {
  const {
    novelTitle,
    chapterTitle,
    scene,
    chapter,
    scope,
    pageIndex = 0,
    stylePrompt = 'Atmospheric painterly illustration, rich lighting, no text or watermarks.',
  } = params;

  const { sceneDescription, focusText, passageText } = extractSceneNarrativeText(
    scene,
    scope,
    pageIndex,
    chapter,
  );

  const chapterMatch = chapterTitle?.match(/Chapter\s+(\d+)/i);
  const chapterLabel = chapterMatch ? `Chapter ${chapterMatch[1]}` : chapterTitle || 'Chapter';

  const parts: string[] = [
    `Scene illustration for "${novelTitle}" (${chapterLabel} — ${scene.title}).`,
  ];

  if (sceneDescription) {
    parts.push(`Physical setting & atmosphere: ${sceneDescription}`);
  }

  const rawExcerpt = scope === 'page' ? focusText : passageText.slice(0, 420);
  if (rawExcerpt) {
    parts.push(`Depict the concrete location, architecture, objects, weather, and mood from this passage: "${rawExcerpt}"`);
  }

  if (stylePrompt.trim()) {
    parts.push(`Art style: ${stylePrompt.trim()}`);
  }

  parts.push('Atmospheric environmental composition without any embedded text, letters, captions, or UI elements.');

  return parts.join(' ');
}

/**
 * Uses server-side Gemini (`gemini-4-hydrogen`) to translate literal scene/page prose
 * and setting description into a focused, vivid visual prompt grounded in the exact text.
 * Falls back cleanly to `buildTextGroundedImagePrompt` on any error.
 */
export async function distillVisualPromptWithAI(
  params: ScenePromptParams & { signal?: AbortSignal },
): Promise<string> {
  const {
    novelId,
    novelTitle,
    author,
    chapterTitle,
    scene,
    chapter,
    scope,
    pageIndex = 0,
    stylePrompt = '',
    signal,
  } = params;

  const { sceneDescription, focusText, passageText } = extractSceneNarrativeText(
    scene,
    scope,
    pageIndex,
    chapter,
  );

  const cacheKey = `${novelId || novelTitle}::${scene.id}::${scope}::${scope === 'page' ? pageIndex : 'all'}::${stylePrompt.slice(0, 60)}`;
  const cached = distilledPromptCache.get(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch('/api/distill-visual-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        novelId,
        novelTitle,
        author,
        chapterTitle,
        sceneTitle: scene.title,
        sceneDescription,
        focusText,
        passageText,
        stylePrompt,
        scope,
      }),
      signal,
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.prompt && typeof data.prompt === 'string' && data.prompt.trim()) {
        const finalPrompt = data.prompt.trim();
        distilledPromptCache.set(cacheKey, finalPrompt);
        return finalPrompt;
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    console.warn('[PromptDistill] Falling back to deterministic text-grounded prompt:', err?.message || err);
  }

  return buildTextGroundedImagePrompt(params);
}

/**
 * Resolves chapter/scene/page context from a deterministic S3 asset key
 * (e.g. `novels/the-castle/scenes/unabridged/the-castle-c3-s1.png` or `.../the-castle-c5-s2-4.png`).
 */
export function resolveAssetContextFromKey(
  assetKey: string,
  novelData: Novel | null,
): {
  chapter?: Chapter;
  scene?: Scene;
  pageIndex?: number;
  scope: 'chapter' | 'scene' | 'page';
} | null {
  if (!novelData || !assetKey) return null;
  const filename = assetKey.split('/').pop()?.replace(/\.(png|jpg|jpeg|webp)$/i, '') || '';

  const pageMatch = filename.match(/-c(\d+)-s(\d+)-(\d+)$/i);
  if (pageMatch) {
    const cIdx = parseInt(pageMatch[1], 10) - 1;
    const sIdx = parseInt(pageMatch[2], 10);
    const pIdx = parseInt(pageMatch[3], 10);
    const chapter = novelData.chapters[cIdx];
    const scene = chapter?.scenes[sIdx];
    if (chapter && scene) {
      return { chapter, scene, pageIndex: pIdx, scope: 'page' };
    }
  }

  const sceneMatch = filename.match(/-c(\d+)-s(\d+)$/i);
  if (sceneMatch) {
    const cIdx = parseInt(sceneMatch[1], 10) - 1;
    const sIdx = parseInt(sceneMatch[2], 10);
    const chapter = novelData.chapters[cIdx];
    const scene = chapter?.scenes[sIdx];
    if (chapter && scene) {
      return { chapter, scene, scope: 'scene' };
    }
  }

  const chapterMatch = filename.match(/-c(\d+)$/i);
  if (chapterMatch) {
    const cIdx = parseInt(chapterMatch[1], 10) - 1;
    const chapter = novelData.chapters[cIdx];
    const scene = chapter?.scenes.find((s) => !s.id.endsWith('-intro')) || chapter?.scenes[0];
    if (chapter && scene) {
      return { chapter, scene, scope: 'chapter' };
    }
  }

  return null;
}
