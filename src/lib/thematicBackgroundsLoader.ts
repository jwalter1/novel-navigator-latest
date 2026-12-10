import { NOVEL_THEMES } from "../data/thematicBackgrounds";
import {
  ensureThematicBackgroundsLoaded,
  isThemesCatalogHydrated,
} from "./catalogDataLoader";

type NovelThemesMap = Record<string, Record<string, string>>;

let loadPromise: Promise<NovelThemesMap> | null = null;

/**
 * Synchronously returns the thematic background registry once it has been loaded
 * from S3, or null while still unloaded (e.g., on initial landing page render).
 */
export function getLoadedNovelThemes(): NovelThemesMap | null {
  return isThemesCatalogHydrated() ? NOVEL_THEMES : null;
}

/**
 * Lazily loads the thematic backgrounds map from S3 (`/api/catalog/themes`)
 * with browser CacheStorage stale-while-revalidate caching so it is completely
 * excluded from the client JS bundle.
 */
export function loadNovelThemes(): Promise<NovelThemesMap> {
  if (isThemesCatalogHydrated()) return Promise.resolve(NOVEL_THEMES);
  if (!loadPromise) {
    loadPromise = ensureThematicBackgroundsLoaded()
      .then(() => NOVEL_THEMES)
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}
