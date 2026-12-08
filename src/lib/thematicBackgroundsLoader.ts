type NovelThemesMap = Record<string, Record<string, string>>;

let cachedThemes: NovelThemesMap | null = null;
let loadPromise: Promise<NovelThemesMap> | null = null;

/**
 * Synchronously returns the thematic background registry once it has been loaded,
 * or null while still unloaded (e.g., on initial landing page render).
 */
export function getLoadedNovelThemes(): NovelThemesMap | null {
  return cachedThemes;
}

/**
 * Lazily loads the large thematic backgrounds map in a code-split chunk on demand
 * (when opening or preloading a book) so it is excluded from initial landing load.
 */
export function loadNovelThemes(): Promise<NovelThemesMap> {
  if (cachedThemes) return Promise.resolve(cachedThemes);
  if (!loadPromise) {
    loadPromise = import('../data/thematicBackgrounds').then((m) => {
      cachedThemes = m.NOVEL_THEMES;
      return cachedThemes;
    });
  }
  return loadPromise;
}
