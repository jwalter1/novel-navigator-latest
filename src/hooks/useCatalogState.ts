import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { User } from "../firebase";
import type { Novel, NovelMetadata } from "../types";
import { getCachedNovelData, NOVELS_METADATA } from "../data/bookData";
import { NOVEL_SHORT_OVERVIEWS } from "../data/novelShortOverviews";
import {
  getDynamicCatalogRecord,
  registerDynamicCatalogRecord,
} from "../lib/dynamicCatalog";
import type { BookMetadataUpdatePayload } from "../components/admin/AdminBookMetadataTab";
import {
  clearCatalogBrowserCache,
  ensureAuxiliaryCatalogLoaded,
  ensureCoreCatalogLoaded,
  ensureThematicBackgroundsLoaded,
  isCoreCatalogHydrated,
  isThemesCatalogHydrated,
  subscribeCatalogHydration,
} from "../lib/catalogDataLoader";
import { getNovelSourceType } from "../lib/novelSource";
import { isAdminUser } from "../services/adminUsersService";
import { loadNovelThemes } from "../lib/thematicBackgroundsLoader";
import { fetchCatalogBootstrap, listImportedNovels } from "../services/novelService";
import {
  applyCoverUpdateToMetadataList,
  applyCoverUpdateToNovel,
  extractUniqueGenresFromMetadata,
  filterVisibleLibraryMetadata,
  mergeCatalogMetadata,
  mergeHydratedBaseMetadata,
  resolveActiveTitleMetadata,
} from "../lib/catalogMergeHelpers";
import { applyCoverCacheVersion, resolveCoverThumbnail } from "../lib/resolutionUtils";
import { invalidateCachedImageUrl } from "../components/CachedAsset";
import {
  Bookmark,
  Highlight,
  syncAllBookmarksAndHighlightsFromCloud,
} from "../services/cacheService";
import { getProgress, syncAllProgressFromCloud } from "../services/progressService";
import { syncReadingStatsFromCloud } from "../services/readingStatsService";
import { syncReadingSessionsFromCloud } from "../services/readingSessionsService";
import {
  AvailableNovelsFilters,
  loadAvailableNovelsFiltersLocal,
  loadGlobalSettingsFromCloud,
  sanitizeAvailableNovelsFilters,
  saveAvailableNovelsFiltersLocal,
} from "../services/settingsService";
import { replacePinnedElevenLabsVoices } from "../services/pinnedVoicesService";
import { replaceElevenLabsVoiceTags } from "../services/voiceTagsService";

export interface UseCatalogStateOptions {
  user: User | null;
  selectedNovelId: string | null;
  setSelectedNovelId: Dispatch<SetStateAction<string | null>>;
  novel: Novel | null;
  setNovel: Dispatch<SetStateAction<Novel | null>>;
  currentlyReadingNovelIdsRef: MutableRefObject<string[]>;
  setPinnedNovelIds: Dispatch<SetStateAction<string[]>>;
  setCurrentlyReadingNovelIds: Dispatch<SetStateAction<string[]>>;
  setCurrentlyReadingInitialized: Dispatch<SetStateAction<boolean>>;
  setCurrentlyReadingDismissedIds: Dispatch<SetStateAction<string[]>>;
  setWantToReadNovelIds: Dispatch<SetStateAction<string[]>>;
  setBookmarks: Dispatch<SetStateAction<Bookmark[]>>;
  setHighlights: Dispatch<SetStateAction<Highlight[]>>;
  setProgressRefreshKey: Dispatch<SetStateAction<number>>;
  setAssetVersion: Dispatch<SetStateAction<number>>;
}

export function useCatalogState({
  user,
  selectedNovelId,
  setSelectedNovelId,
  novel,
  setNovel,
  currentlyReadingNovelIdsRef,
  setPinnedNovelIds,
  setCurrentlyReadingNovelIds,
  setCurrentlyReadingInitialized,
  setCurrentlyReadingDismissedIds,
  setWantToReadNovelIds,
  setBookmarks,
  setHighlights,
  setProgressRefreshKey,
  setAssetVersion,
}: UseCatalogStateOptions) {
  const [allMetadata, setAllMetadata] = useState<NovelMetadata[]>(() => [
    ...NOVELS_METADATA,
  ]);
  const [coverRefreshVersion, setCoverRefreshVersion] = useState(0);
  const [themesReadyVersion, setThemesReadyVersion] = useState(0);

  const canSeeAdaptations = useMemo(() => isAdminUser(user), [user]);
  const prevCanSeeAdaptationsRef = useRef<boolean>(canSeeAdaptations);

  const [availableNovelsFilters, setAvailableNovelsFilters] =
    useState<AvailableNovelsFilters>(() => loadAvailableNovelsFiltersLocal(null));
  const activeFilterUidRef = useRef<string | null>(null);

  const handleChangeAvailableNovelsFilters = useCallback(
    (
      updater:
        | AvailableNovelsFilters
        | ((prev: AvailableNovelsFilters) => AvailableNovelsFilters),
    ) => {
      setAvailableNovelsFilters((prev) => {
        const nextRaw = typeof updater === "function" ? updater(prev) : updater;
        const sanitized = sanitizeAvailableNovelsFilters(nextRaw);
        const next = canSeeAdaptations
          ? sanitized
          : {
              ...sanitized,
              selectedSources: sanitized.selectedSources.filter(
                (s) => s !== "adaptation",
              ),
            };
        saveAvailableNovelsFiltersLocal(next, user?.uid ?? null);
        return next;
      });
    },
    [user?.uid, canSeeAdaptations],
  );

  const syncAvailableNovelsFiltersForUser = useCallback((uid: string | null) => {
    if (activeFilterUidRef.current !== uid) {
      activeFilterUidRef.current = uid;
      setAvailableNovelsFilters(loadAvailableNovelsFiltersLocal(uid));
    }
  }, []);

  const applyCloudAvailableNovelsFilters = useCallback(
    (rawFilters: unknown, uid: string) => {
      if (!rawFilters) return;
      const sanitizedFilters = sanitizeAvailableNovelsFilters(
        rawFilters as AvailableNovelsFilters,
      );
      setAvailableNovelsFilters(sanitizedFilters);
      saveAvailableNovelsFiltersLocal(sanitizedFilters, uid);
    },
    [],
  );

  const [isCatalogLoading, setIsCatalogLoading] = useState(
    () => !isCoreCatalogHydrated() && NOVELS_METADATA.length === 0,
  );
  const [hasLoadedFullCatalog, setHasLoadedFullCatalog] = useState(false);
  const [archivedNovelIds, setArchivedNovelIds] = useState<string[]>([]);
  const archivedNovelIdSet = useMemo(
    () => new Set(archivedNovelIds),
    [archivedNovelIds],
  );
  const visibleLibraryMetadata = useMemo(
    () =>
      filterVisibleLibraryMetadata(
        allMetadata,
        archivedNovelIdSet,
        canSeeAdaptations,
      ),
    [allMetadata, archivedNovelIdSet, canSeeAdaptations],
  );

  // Strip any persisted 'adaptation' source filter for non-admin accounts
  useEffect(() => {
    if (canSeeAdaptations) return;
    setAvailableNovelsFilters((prev) => {
      if (!prev.selectedSources.includes("adaptation")) return prev;
      return {
        ...prev,
        selectedSources: prev.selectedSources.filter((s) => s !== "adaptation"),
      };
    });
  }, [canSeeAdaptations]);

  useEffect(() => {
    let active = true;
    let lastThemesHydrated = isThemesCatalogHydrated();
    const syncHydratedMetadata = () => {
      if (!active) return;
      const nowThemesHydrated = isThemesCatalogHydrated();
      if (nowThemesHydrated && !lastThemesHydrated) {
        lastThemesHydrated = true;
        setThemesReadyVersion((v) => v + 1);
      }
      if (NOVELS_METADATA.length === 0) return;
      setIsCatalogLoading(false);
      setAllMetadata((prev) => mergeHydratedBaseMetadata(prev, NOVELS_METADATA));
    };

    if (NOVELS_METADATA.length > 0) {
      syncHydratedMetadata();
    }
    const unsub = subscribeCatalogHydration(syncHydratedMetadata);

    let idleHandle: number | null = null;
    const scheduleAuxiliaryPrefetch = () => {
      if (!active) return;
      const win = typeof window !== "undefined" ? window : null;
      if (win && "requestIdleCallback" in win) {
        idleHandle = (
          win as unknown as {
            requestIdleCallback: (
              cb: () => void,
              opts?: { timeout: number },
            ) => number;
          }
        ).requestIdleCallback(
          () => {
            if (active) void ensureAuxiliaryCatalogLoaded().catch(() => {});
          },
          { timeout: 2500 },
        );
      } else {
        idleHandle = globalThis.setTimeout(() => {
          if (active) void ensureAuxiliaryCatalogLoaded().catch(() => {});
        }, 1500) as unknown as number;
      }
    };

    void ensureCoreCatalogLoaded()
      .then(() => {
        syncHydratedMetadata();
        if (active) {
          void loadNovelThemes().catch(() => {});
        }
        scheduleAuxiliaryPrefetch();
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsCatalogLoading(false);
      });

    return () => {
      active = false;
      unsub();
      if (idleHandle !== null) {
        const win = typeof window !== "undefined" ? window : null;
        if (win && "cancelIdleCallback" in win) {
          (
            win as unknown as { cancelIdleCallback: (id: number) => void }
          ).cancelIdleCallback(idleHandle);
        } else {
          globalThis.clearTimeout(idleHandle);
        }
      }
    };
  }, []);

  const handleBookArchiveChanged = useCallback(
    (novelId: string, archived: boolean) => {
      setArchivedNovelIds((prev) => {
        if (archived) {
          return prev.includes(novelId) ? prev : [...prev, novelId];
        }
        return prev.filter((id) => id !== novelId);
      });
      if (archived && selectedNovelId === novelId) {
        setSelectedNovelId(null);
        setNovel(null);
      }
    },
    [selectedNovelId, setSelectedNovelId, setNovel],
  );

  useEffect(() => {
    if (selectedNovelId && archivedNovelIdSet.has(selectedNovelId)) {
      setSelectedNovelId(null);
      setNovel(null);
      return;
    }
    if (!canSeeAdaptations) {
      const activeMeta =
        (novel && novel.metadata) ||
        (selectedNovelId
          ? allMetadata.find((m) => m.id === selectedNovelId) || null
          : null);
      if (activeMeta && getNovelSourceType(activeMeta) === "adaptation") {
        setSelectedNovelId(null);
        setNovel(null);
      }
    }
  }, [
    selectedNovelId,
    archivedNovelIdSet,
    canSeeAdaptations,
    novel,
    allMetadata,
    setSelectedNovelId,
    setNovel,
  ]);

  const activeTitleMetadata = useMemo(
    () => resolveActiveTitleMetadata(selectedNovelId, novel, allMetadata, NOVELS_METADATA),
    [selectedNovelId, novel, allMetadata],
  );

  // Upgrade loaded novel.metadata in place if dynamic catalog hydrated after loadNovel
  useEffect(() => {
    if (!selectedNovelId || !novel || novel.metadata?.id !== selectedNovelId) return;
    const catalogMeta = allMetadata.find((m) => m.id === selectedNovelId);
    if (!catalogMeta) return;
    if (
      novel.metadata.title !== catalogMeta.title ||
      novel.metadata.author !== catalogMeta.author ||
      novel.metadata.coverImage !== catalogMeta.coverImage ||
      novel.metadata.description !== catalogMeta.description ||
      novel.metadata.year !== catalogMeta.year
    ) {
      setNovel((prev) =>
        prev && prev.metadata?.id === selectedNovelId
          ? { ...prev, metadata: { ...prev.metadata, ...catalogMeta } }
          : prev,
      );
    }
  }, [selectedNovelId, novel, allMetadata, setNovel]);

  const activeTitleGenres = useMemo(
    () => extractUniqueGenresFromMetadata(activeTitleMetadata?.genre),
    [activeTitleMetadata?.genre],
  );

  const handleRefreshLibrary = useCallback(
    async (options?: { forceRefresh?: boolean }) => {
      const forceRefresh = Boolean(options?.forceRefresh);
      try {
        const [, bootstrap, globalSettings] = await Promise.all([
          ensureCoreCatalogLoaded({ forceRefresh }).catch((e) => {
            console.error("Failed to load core catalog during refresh:", e);
          }),
          fetchCatalogBootstrap({ forceRefresh }),
          user
            ? loadGlobalSettingsFromCloud(user.uid).catch((e) => {
                console.error("Failed to load global settings during refresh:", e);
                return null;
              })
            : Promise.resolve(null),
        ]);
        const importedList = await listImportedNovels({
          preloadedManifestRecords: bootstrap.records,
          forceRefresh,
        });
        setArchivedNovelIds(bootstrap.archivedIds);

        // Merge with NOVELS_METADATA: reimported records override static metadata by ID, new books append
        const combined = mergeCatalogMetadata(NOVELS_METADATA, importedList);
        setAllMetadata(combined);
        setHasLoadedFullCatalog(true);
        setProgressRefreshKey((prev) => prev + 1);
        if (forceRefresh) {
          const refreshStamp = Date.now();
          setAssetVersion(refreshStamp);
          setCoverRefreshVersion(refreshStamp);
          setNovel((prev) => {
            if (!prev) return prev;
            if (!getCachedNovelData(prev.metadata.id, prev.version)) {
              return null;
            }
            const refreshedMeta = combined.find((m) => m.id === prev.metadata.id);
            if (
              refreshedMeta &&
              refreshedMeta.coverImage !== prev.metadata.coverImage
            ) {
              void invalidateCachedImageUrl(refreshedMeta.coverImage);
              void invalidateCachedImageUrl(
                resolveCoverThumbnail(refreshedMeta.coverImage),
              );
              return { ...prev, metadata: { ...prev.metadata, ...refreshedMeta } };
            }
            return prev;
          });
        }

        if (user) {
          try {
            let priorityNovelIds = Array.from(
              new Set(currentlyReadingNovelIdsRef.current),
            );
            if (globalSettings?.pinnedNovelIds)
              setPinnedNovelIds(globalSettings.pinnedNovelIds);
            if (Array.isArray(globalSettings?.currentlyReadingNovelIds)) {
              setCurrentlyReadingNovelIds(globalSettings.currentlyReadingNovelIds);
              setCurrentlyReadingInitialized(true);
              priorityNovelIds = Array.from(
                new Set([
                  ...globalSettings.currentlyReadingNovelIds,
                  ...priorityNovelIds,
                ]),
              );
            } else if (globalSettings?.currentlyReadingInitialized) {
              setCurrentlyReadingInitialized(true);
            }
            if (Array.isArray(globalSettings?.currentlyReadingDismissedIds)) {
              setCurrentlyReadingDismissedIds(
                globalSettings.currentlyReadingDismissedIds,
              );
            }
            if (Array.isArray(globalSettings?.wantToReadNovelIds)) {
              setWantToReadNovelIds(globalSettings.wantToReadNovelIds);
            }
            if (Array.isArray(globalSettings?.pinnedElevenLabsVoices)) {
              replacePinnedElevenLabsVoices(globalSettings.pinnedElevenLabsVoices);
            }
            if (
              globalSettings?.elevenLabsVoiceTags &&
              typeof globalSettings.elevenLabsVoiceTags === "object"
            ) {
              replaceElevenLabsVoiceTags(globalSettings.elevenLabsVoiceTags);
            }
            if (globalSettings?.availableNovelsFilters) {
              applyCloudAvailableNovelsFilters(
                globalSettings.availableNovelsFilters,
                user.uid,
              );
            }

            // Sync currently reading books first, then remaining library books
            await syncAllProgressFromCloud(user.uid, combined, {
              priorityNovelIds,
            });

            // Sync cloud bookmarks & highlights for novels that have progress or local saved items
            const activeNovelIds = combined
              .filter((m) => {
                const abridged = getProgress(m.id, "abridged");
                const unabridged = getProgress(m.id, "unabridged");
                return (
                  Object.keys(abridged.sceneProgress).length > 0 ||
                  Object.keys(unabridged.sceneProgress).length > 0
                );
              })
              .map((m) => m.id);
            const {
              bookmarks: syncedAllBookmarks,
              highlights: syncedAllHighlights,
            } = await syncAllBookmarksAndHighlightsFromCloud(
              user.uid,
              activeNovelIds,
            );
            setBookmarks(syncedAllBookmarks);
            setHighlights(syncedAllHighlights);
          } catch (e) {
            console.error("Failed to load global settings during refresh:", e);
          }
          try {
            await syncReadingStatsFromCloud(user.uid);
          } catch (e) {
            console.warn("Failed to sync reading stats during refresh:", e);
          }
          try {
            await syncReadingSessionsFromCloud(user.uid);
          } catch (e) {
            console.warn("Failed to sync reading sessions during refresh:", e);
          }
        }
      } catch (error) {
        console.error("Failed to refresh library:", error);
      }
    },
    [
      user,
      currentlyReadingNovelIdsRef,
      setPinnedNovelIds,
      setCurrentlyReadingNovelIds,
      setCurrentlyReadingInitialized,
      setCurrentlyReadingDismissedIds,
      setBookmarks,
      setHighlights,
      setProgressRefreshKey,
      setAssetVersion,
      setNovel,
      applyCloudAvailableNovelsFilters,
    ],
  );

  // Fetch imported novels (and force-refresh catalog + themes whenever admin access changes)
  useEffect(() => {
    const adminAccessChanged =
      prevCanSeeAdaptationsRef.current !== canSeeAdaptations;
    prevCanSeeAdaptationsRef.current = canSeeAdaptations;

    if (adminAccessChanged) {
      void clearCatalogBrowserCache()
        .then(() =>
          Promise.all([
            handleRefreshLibrary({ forceRefresh: true }),
            ensureThematicBackgroundsLoaded({ forceRefresh: true }).catch(() => {}),
          ]),
        )
        .catch(() => {});
      return;
    }

    handleRefreshLibrary();
  }, [handleRefreshLibrary, canSeeAdaptations]);

  const handleCoverUpdated = useCallback(
    (targetNovelId: string, rawCoverUrl: string) => {
      if (!targetNovelId || !rawCoverUrl) return;
      const versionStamp = Date.now();
      const versionedCoverUrl = applyCoverCacheVersion(rawCoverUrl, versionStamp);
      void invalidateCachedImageUrl(versionedCoverUrl);
      void invalidateCachedImageUrl(resolveCoverThumbnail(versionedCoverUrl));

      const staticEntry = NOVELS_METADATA.find((m) => m.id === targetNovelId);
      if (staticEntry) {
        staticEntry.coverImage = versionedCoverUrl;
      }

      setAllMetadata((prev) =>
        applyCoverUpdateToMetadataList(prev, targetNovelId, versionedCoverUrl),
      );
      setNovel((prev) =>
        applyCoverUpdateToNovel(prev, targetNovelId, versionedCoverUrl),
      );
      setAssetVersion(versionStamp);
      setCoverRefreshVersion(versionStamp);
    },
    [setNovel, setAssetVersion],
  );

  const handleMetadataUpdated = useCallback(
    (update: BookMetadataUpdatePayload) => {
      const targetNovelId = update?.novelId;
      if (!targetNovelId || !update?.metadata) return;

      const updatedFields = update.metadata;
      const normalizedPremise = typeof update.premise === "string" ? update.premise.trim() : "";

      if (normalizedPremise) {
        NOVEL_SHORT_OVERVIEWS[targetNovelId] = normalizedPremise;
      } else {
        delete NOVEL_SHORT_OVERVIEWS[targetNovelId];
      }

      const staticIdx = NOVELS_METADATA.findIndex((m) => m.id === targetNovelId);
      if (staticIdx !== -1) {
        NOVELS_METADATA[staticIdx] = {
          ...NOVELS_METADATA[staticIdx],
          ...updatedFields,
        };
      }

      const existingDynamic = getDynamicCatalogRecord(targetNovelId);
      if (existingDynamic) {
        registerDynamicCatalogRecord({
          ...existingDynamic,
          metadata: {
            ...existingDynamic.metadata,
            ...updatedFields,
          },
          shortOverview: normalizedPremise || undefined,
          updatedAt: new Date().toISOString(),
        });
      }

      setAllMetadata((prev) =>
        prev.map((item) =>
          item.id === targetNovelId ? { ...item, ...updatedFields } : item,
        ),
      );
      setNovel((prev) => {
        if (!prev || prev.metadata.id !== targetNovelId) return prev;
        return {
          ...prev,
          metadata: {
            ...prev.metadata,
            ...updatedFields,
          },
        };
      });

      void handleRefreshLibrary({ forceRefresh: true });
    },
    [setNovel, handleRefreshLibrary],
  );

  return {
    allMetadata,
    setAllMetadata,
    isCatalogLoading,
    hasLoadedFullCatalog,
    archivedNovelIds,
    setArchivedNovelIds,
    archivedNovelIdSet,
    visibleLibraryMetadata,
    availableNovelsFilters,
    handleChangeAvailableNovelsFilters,
    syncAvailableNovelsFiltersForUser,
    applyCloudAvailableNovelsFilters,
    themesReadyVersion,
    setThemesReadyVersion,
    coverRefreshVersion,
    activeTitleMetadata,
    activeTitleGenres,
    handleBookArchiveChanged,
    handleRefreshLibrary,
    handleCoverUpdated,
    handleMetadataUpdated,
  };
}
