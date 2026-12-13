import { apiFetch } from '../lib/apiAuthFetch';

export interface NovelPromptConfig {
  novelId: string;
  stylePrompt: string;
  updatedAt: string;
}

export interface ScenePromptConfig {
  sceneId: string;
  promptOverride: string;
  updatedAt: string;
}

interface S3PromptConfigBundle {
  novelId: string;
  stylePrompt?: string;
  updatedAt: string;
  scenes?: Record<string, ScenePromptConfig>;
}

const promptBundleCache = new Map<string, S3PromptConfigBundle | null>();
const inFlightBundleFetch = new Map<string, Promise<S3PromptConfigBundle | null>>();

async function fetchPromptConfigBundle(
  novelId: string,
  forceRefresh = false,
): Promise<S3PromptConfigBundle | null> {
  if (!novelId) return null;
  if (!forceRefresh && promptBundleCache.has(novelId)) {
    return promptBundleCache.get(novelId) ?? null;
  }
  const existing = inFlightBundleFetch.get(novelId);
  if (existing && !forceRefresh) return existing;

  const task = (async (): Promise<S3PromptConfigBundle | null> => {
    try {
      const url = `/api/books/${encodeURIComponent(novelId)}/prompt-config${forceRefresh ? '?refresh=1' : ''}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const bundle = data?.exists && data?.config ? (data.config as S3PromptConfigBundle) : null;
      promptBundleCache.set(novelId, bundle);
      return bundle;
    } catch {
      return null;
    } finally {
      inFlightBundleFetch.delete(novelId);
    }
  })();

  inFlightBundleFetch.set(novelId, task);
  return task;
}

export async function saveNovelPromptConfig(config: NovelPromptConfig): Promise<void> {
  try {
    const res = await apiFetch(
      `/api/books/${encodeURIComponent(config.novelId)}/prompt-config`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stylePrompt: config.stylePrompt,
        }),
      },
    );
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.config) {
        promptBundleCache.set(config.novelId, data.config as S3PromptConfigBundle);
      }
    }
  } catch (error) {
    console.warn('[PromptsService] Failed to save novel prompt config to S3:', error);
  }
}

export async function loadNovelPromptConfig(novelId: string): Promise<NovelPromptConfig | null> {
  const bundle = await fetchPromptConfigBundle(novelId);
  if (!bundle || typeof bundle.stylePrompt !== 'string') return null;
  return {
    novelId: bundle.novelId || novelId,
    stylePrompt: bundle.stylePrompt,
    updatedAt: bundle.updatedAt || new Date().toISOString(),
  };
}

export async function loadAllNovelPromptConfigs(novelIds: string[]): Promise<Record<string, string>> {
  const results: Record<string, string> = {};
  await Promise.all(
    novelIds.map(async (id) => {
      const config = await loadNovelPromptConfig(id);
      if (config && config.stylePrompt) {
        results[id] = config.stylePrompt;
      }
    }),
  );
  return results;
}

export async function saveScenePromptConfig(
  novelId: string,
  config: ScenePromptConfig,
): Promise<void> {
  try {
    const res = await apiFetch(
      `/api/books/${encodeURIComponent(novelId)}/prompt-config`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneId: config.sceneId,
          promptOverride: config.promptOverride,
        }),
      },
    );
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.config) {
        promptBundleCache.set(novelId, data.config as S3PromptConfigBundle);
      }
    }
  } catch (error) {
    console.warn('[PromptsService] Failed to save scene prompt config to S3:', error);
  }
}

export async function loadScenePromptConfig(
  novelId: string,
  sceneId: string,
): Promise<ScenePromptConfig | null> {
  const bundle = await fetchPromptConfigBundle(novelId);
  const scene = bundle?.scenes?.[sceneId];
  if (!scene || typeof scene.promptOverride !== 'string') return null;
  return {
    sceneId: scene.sceneId || sceneId,
    promptOverride: scene.promptOverride,
    updatedAt: scene.updatedAt || bundle?.updatedAt || new Date().toISOString(),
  };
}
