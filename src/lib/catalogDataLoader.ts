import { resolveBackendUrl } from "./platform";
import { auth } from "../firebase";
import { isAdminUser } from "../services/adminUsersService";
import {
  hydrateCoreCatalogTables,
  hydrateThematicBackgroundsTable,
  isAuxiliaryCatalogHydrated,
  isCoreCatalogHydrated,
  isThemesCatalogHydrated,
  markAuxiliaryCatalogHydrated,
  subscribeCatalogHydration,
  type AuxiliaryCatalogPayload,
  type CoreCatalogPayload,
  type ThematicCatalogPayload,
} from "./catalogHydration";

const CATALOG_CACHE_NAME = "novel-static-catalog-v1";

type CatalogKind = "core" | "themes" | "auxiliary";

const inFlightRequests = new Map<CatalogKind, Promise<void>>();
const networkRevalidated = new Set<CatalogKind>();

function getCatalogCacheKey(kind: CatalogKind, endpoint: string): string {
  if (kind === "auxiliary") return endpoint;
  const scope = isAdminUser(auth.currentUser) ? "admin" : "public";
  return `${endpoint}?_scope=${scope}`;
}

export async function clearCatalogBrowserCache(): Promise<void> {
  networkRevalidated.clear();
  if (typeof caches === "undefined") return;
  try {
    await caches.delete(CATALOG_CACHE_NAME);
  } catch {
    // Ignore CacheStorage errors
  }
}

async function hydrateAuxiliaryCatalogTables(
  payload: AuxiliaryCatalogPayload,
): Promise<void> {
  if (!payload || typeof payload !== "object") return;

  const [
    { GREATEST_BOOKS_MASTER_CATALOG },
    { GREATEST_BOOKS_LISTS },
    { GREATEST_BOOKS_LIST_PREMISES },
    { UNIMPORTED_RELATED_CATALOG },
    { HUGO_NEBULA_AND_REQUESTED_ADDITIONS },
    {
      CURATED_IMPORT_QUEUE_SEED,
      REMOVED_IMPORT_QUEUE_IDS,
      REQUESTED_IMPORT_QUEUE_ADDITIONS,
    },
    { hydrateReimportQueueSeedData },
  ] = await Promise.all([
    import("../data/greatestBooksCatalog"),
    import("../data/greatestBooksLists"),
    import("../data/greatestBooksListPremises"),
    import("../data/unimportedRelatedCatalog"),
    import("../data/requestedImportQueueAdditions"),
    import("../data/curatedImportQueueSeed"),
    import("../data/reimportQueueSeed"),
  ]);

  if (Array.isArray(payload.greatestBooksMasterCatalog)) {
    GREATEST_BOOKS_MASTER_CATALOG.splice(
      0,
      GREATEST_BOOKS_MASTER_CATALOG.length,
      ...payload.greatestBooksMasterCatalog,
    );
  }
  if (Array.isArray(payload.greatestBooksLists)) {
    GREATEST_BOOKS_LISTS.splice(
      0,
      GREATEST_BOOKS_LISTS.length,
      ...payload.greatestBooksLists,
    );
  }
  if (
    payload.greatestBooksListPremises &&
    typeof payload.greatestBooksListPremises === "object"
  ) {
    Object.assign(GREATEST_BOOKS_LIST_PREMISES, payload.greatestBooksListPremises);
  }
  if (Array.isArray(payload.unimportedRelatedCatalog)) {
    UNIMPORTED_RELATED_CATALOG.splice(
      0,
      UNIMPORTED_RELATED_CATALOG.length,
      ...payload.unimportedRelatedCatalog,
    );
  }
  if (Array.isArray(payload.hugoNebulaAndRequestedAdditions)) {
    HUGO_NEBULA_AND_REQUESTED_ADDITIONS.splice(
      0,
      HUGO_NEBULA_AND_REQUESTED_ADDITIONS.length,
      ...payload.hugoNebulaAndRequestedAdditions,
    );
  }
  if (Array.isArray(payload.removedImportQueueIds)) {
    REMOVED_IMPORT_QUEUE_IDS.splice(
      0,
      REMOVED_IMPORT_QUEUE_IDS.length,
      ...payload.removedImportQueueIds,
    );
  }
  if (Array.isArray(payload.curatedImportQueueSeed)) {
    CURATED_IMPORT_QUEUE_SEED.splice(
      0,
      CURATED_IMPORT_QUEUE_SEED.length,
      ...payload.curatedImportQueueSeed,
    );
  }
  if (Array.isArray(payload.requestedImportQueueAdditions)) {
    REQUESTED_IMPORT_QUEUE_ADDITIONS.splice(
      0,
      REQUESTED_IMPORT_QUEUE_ADDITIONS.length,
      ...payload.requestedImportQueueAdditions,
    );
  }
  if (Array.isArray(payload.reimportCandidateSeeds)) {
    hydrateReimportQueueSeedData(payload.reimportCandidateSeeds);
  }

  markAuxiliaryCatalogHydrated();
}

async function applyBundlePayload(kind: CatalogKind, data: unknown): Promise<void> {
  if (kind === "core") {
    hydrateCoreCatalogTables(data as CoreCatalogPayload);
  } else if (kind === "themes") {
    hydrateThematicBackgroundsTable(data as ThematicCatalogPayload);
  } else {
    await hydrateAuxiliaryCatalogTables(data as AuxiliaryCatalogPayload);
  }
}

async function readBrowserCacheJson<T>(url: string): Promise<T | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(CATALOG_CACHE_NAME);
    const match = await cache.match(url);
    if (!match || !match.ok) return null;
    return (await match.json()) as T;
  } catch {
    return null;
  }
}

async function writeBrowserCacheJson(url: string, data: unknown): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(CATALOG_CACHE_NAME);
    await cache.put(
      url,
      new Response(JSON.stringify(data), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }),
    );
  } catch {
    // Ignore CacheStorage quota or private-mode errors
  }
}

async function fetchBundleWithRetry(
  url: string,
  forceRefresh = false,
): Promise<unknown> {
  const retryDelays = [300, 900, 2000];
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: forceRefresh ? "no-store" : "no-cache",
      });
      if (!response.ok) {
        if (response.status >= 500 || response.status === 429 || response.status === 408) {
          throw new Error(`HTTP ${response.status} loading ${url}`);
        }
        throw new Error(`HTTP ${response.status} loading ${url}`);
      }
      const contentType = response.headers.get("content-type") || "";
      if (contentType && !contentType.includes("json")) {
        throw new Error(`Unexpected content-type ${contentType} for ${url}`);
      }
      return await response.json();
    } catch (err) {
      lastError = err;
      if (attempt >= retryDelays.length) break;
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
    }
  }

  throw lastError;
}

function isKindHydrated(kind: CatalogKind): boolean {
  if (kind === "core") return isCoreCatalogHydrated();
  if (kind === "themes") return isThemesCatalogHydrated();
  return isAuxiliaryCatalogHydrated();
}

async function loadCatalogBundle(
  kind: CatalogKind,
  options?: { forceRefresh?: boolean },
): Promise<void> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh && isKindHydrated(kind) && networkRevalidated.has(kind)) {
    return;
  }

  if (!forceRefresh) {
    const existing = inFlightRequests.get(kind);
    if (existing) return existing;
  }

  const endpoint = resolveBackendUrl(`/api/catalog/${kind}`);
  const fetchUrl = forceRefresh ? `${endpoint}?refresh=1&_t=${Date.now()}` : endpoint;
  const initialCacheKey = getCatalogCacheKey(kind, endpoint);

  const task = (async () => {
    let hydratedFromCache = false;
    if (!forceRefresh && !isKindHydrated(kind)) {
      const cached = await readBrowserCacheJson<unknown>(initialCacheKey);
      if (cached) {
        await applyBundlePayload(kind, cached);
        hydratedFromCache = true;
      }
    }

    const revalidateFromNetwork = async () => {
      const fresh = await fetchBundleWithRetry(fetchUrl, forceRefresh);
      await applyBundlePayload(kind, fresh);
      networkRevalidated.add(kind);
      void writeBrowserCacheJson(getCatalogCacheKey(kind, endpoint), fresh);
    };

    const { isAppOffline } = await import("../services/offlineModeService");
    if (isAppOffline()) {
      if (hydratedFromCache || isKindHydrated(kind)) {
        return;
      }
      // If core catalog isn't cached yet while offline, synthesize metadata from saved offline books
      if (kind === "core") {
        const { listOfflineBooks } = await import("../services/offlineBooksService");
        const offlineRecords = listOfflineBooks();
        if (offlineRecords.length > 0) {
          const seen = new Set<string>();
          const fallbackMeta = offlineRecords
            .filter((rec) => {
              if (seen.has(rec.novelId)) return false;
              seen.add(rec.novelId);
              return true;
            })
            .map((rec) => ({
              id: rec.novelId,
              title: rec.title,
              author: rec.author,
              year: "",
              description: "Saved locally for offline reading.",
              coverImage: rec.coverImage || "",
              accentColor: rec.accentColor || "#c8a97e",
              available: true,
            }));
          hydrateCoreCatalogTables({
            novelsMetadata: fallbackMeta,
          } as CoreCatalogPayload);
          return;
        }
      }
      return;
    }

    if (hydratedFromCache) {
      // Stale-while-revalidate: resolve immediately from local cache and refresh in background
      void revalidateFromNetwork().catch((err) => {
        console.warn(`[CatalogLoader] Background refresh failed for ${kind}:`, err);
      });
      return;
    }

    try {
      await revalidateFromNetwork();
    } catch (err) {
      console.error(`[CatalogLoader] Failed to load ${kind} catalog:`, err);
      throw err;
    }
  })();

  inFlightRequests.set(kind, task);
  try {
    await task;
  } finally {
    if (inFlightRequests.get(kind) === task) {
      inFlightRequests.delete(kind);
    }
  }
}

export function ensureCoreCatalogLoaded(options?: {
  forceRefresh?: boolean;
}): Promise<void> {
  return loadCatalogBundle("core", options);
}

export function ensureThematicBackgroundsLoaded(options?: {
  forceRefresh?: boolean;
}): Promise<void> {
  return loadCatalogBundle("themes", options);
}

export function ensureAuxiliaryCatalogLoaded(options?: {
  forceRefresh?: boolean;
}): Promise<void> {
  return loadCatalogBundle("auxiliary", options);
}

export {
  isAuxiliaryCatalogHydrated,
  isCoreCatalogHydrated,
  isThemesCatalogHydrated,
  subscribeCatalogHydration,
};
