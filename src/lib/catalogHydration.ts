import type { NovelMetadata } from "../types.ts";
import { NOVELS_METADATA } from "../data/novels/metadata.ts";
import {
  NOVEL_PAGE_COUNTS,
  type NovelPageCountInfo,
} from "../data/novelPageCounts.ts";
import { NOVEL_SHORT_OVERVIEWS } from "../data/novelShortOverviews.ts";
import { hydrateGreatestBooksScoresData } from "../data/greatestBooksScores.ts";
import { hydrateGreatestAuthorsScoresData } from "../data/greatestAuthorsScores.ts";
import { NOVEL_THEMES } from "../data/thematicBackgrounds.ts";
import type { GreatestBooksCatalogEntry } from "../data/greatestBooksCatalog.ts";
import type { GreatestBooksListDefinition } from "../data/greatestBooksLists.ts";
import type { UnimportedBookEntry } from "../data/unimportedRelatedCatalog.ts";
import type { ReimportCandidateSeed } from "../data/reimportQueueSeed.ts";

export interface CoreCatalogPayload {
  version?: string;
  novelsMetadata?: NovelMetadata[];
  novelPageCounts?: Record<string, NovelPageCountInfo>;
  novelShortOverviews?: Record<string, string>;
  greatestBooksScores?: Record<string, number>;
  unimportedGreatestBooksScores?: Record<string, number>;
  greatestAuthorsScores?: Record<string, number>;
}

export interface ThematicCatalogPayload {
  version?: string;
  novelThemes?: Record<string, Record<string, string>>;
}

export interface AuxiliaryCatalogPayload {
  version?: string;
  greatestBooksMasterCatalog?: GreatestBooksCatalogEntry[];
  greatestBooksLists?: GreatestBooksListDefinition[];
  greatestBooksListPremises?: Record<string, string>;
  unimportedRelatedCatalog?: UnimportedBookEntry[];
  hugoNebulaAndRequestedAdditions?: GreatestBooksCatalogEntry[];
  removedImportQueueIds?: string[];
  curatedImportQueueSeed?: GreatestBooksCatalogEntry[];
  requestedImportQueueAdditions?: GreatestBooksCatalogEntry[];
  reimportCandidateSeeds?: ReimportCandidateSeed[];
}

let coreHydrated = false;
let themesHydrated = false;
let auxiliaryHydrated = false;
let hydrationVersion = 0;

const listeners = new Set<() => void>();
const corePostHydrateHooks = new Set<() => void>();

function notifyHydrationListeners(): void {
  hydrationVersion += 1;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function registerCorePostHydrateHook(hook: () => void): void {
  corePostHydrateHooks.add(hook);
}

export function subscribeCatalogHydration(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCatalogHydrationVersion(): number {
  return hydrationVersion;
}

export function isCoreCatalogHydrated(): boolean {
  return coreHydrated;
}

export function isThemesCatalogHydrated(): boolean {
  return themesHydrated;
}

export function isAuxiliaryCatalogHydrated(): boolean {
  return auxiliaryHydrated;
}

export function hydrateCoreCatalogTables(payload: CoreCatalogPayload): void {
  if (!payload || typeof payload !== "object") return;

  if (Array.isArray(payload.novelsMetadata) && payload.novelsMetadata.length > 0) {
    NOVELS_METADATA.splice(0, NOVELS_METADATA.length, ...payload.novelsMetadata);
  }
  if (payload.novelPageCounts && typeof payload.novelPageCounts === "object") {
    Object.assign(NOVEL_PAGE_COUNTS, payload.novelPageCounts);
  }
  if (
    payload.novelShortOverviews &&
    typeof payload.novelShortOverviews === "object"
  ) {
    Object.assign(NOVEL_SHORT_OVERVIEWS, payload.novelShortOverviews);
  }
  if (
    payload.greatestBooksScores &&
    typeof payload.greatestBooksScores === "object"
  ) {
    hydrateGreatestBooksScoresData(
      payload.greatestBooksScores,
      payload.unimportedGreatestBooksScores,
    );
  }
  if (
    payload.greatestAuthorsScores &&
    typeof payload.greatestAuthorsScores === "object"
  ) {
    hydrateGreatestAuthorsScoresData(payload.greatestAuthorsScores);
  }

  coreHydrated = NOVELS_METADATA.length > 0;
  corePostHydrateHooks.forEach((hook) => {
    try {
      hook();
    } catch {
      // Ignore post-hydrate hook errors
    }
  });
  notifyHydrationListeners();
}

export function hydrateThematicBackgroundsTable(
  payload: ThematicCatalogPayload,
): void {
  if (!payload?.novelThemes || typeof payload.novelThemes !== "object") return;
  for (const [novelId, themeMap] of Object.entries(payload.novelThemes)) {
    if (themeMap && typeof themeMap === "object") {
      NOVEL_THEMES[novelId] = {
        ...(NOVEL_THEMES[novelId] || {}),
        ...themeMap,
      };
    }
  }
  themesHydrated = true;
  notifyHydrationListeners();
}

export function markAuxiliaryCatalogHydrated(): void {
  auxiliaryHydrated = true;
  notifyHydrationListeners();
}
