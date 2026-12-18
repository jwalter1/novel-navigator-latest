import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { auth, onAuthStateChanged, type User } from "../firebase";
import {
  getBookChats,
  getBookmarks,
  getHighlights,
  clearSignedInUserCache,
  setActiveUserCacheScope,
  syncAllBookmarksAndHighlightsFromCloud,
  syncBookChatsFromCloud,
  syncBookmarksFromCloud,
  syncHighlightsFromCloud,
  type BookChatSession,
  type Bookmark,
  type Highlight,
} from "../services/cacheService";
import { clearRecentSearchItems } from "../lib/recentSearchItems";
import { signOutAccount } from "../lib/nativeAuth";
import { syncNativeStatusBar } from "../lib/platform";
import {
  getProgress,
  loadProgressFromCloud,
  syncAllProgressFromCloud,
} from "../services/progressService";
import {
  setActiveReadingStatsUser,
  syncReadingStatsFromCloud,
} from "../services/readingStatsService";
import {
  setActiveReadingSessionsUser,
  syncReadingSessionsFromCloud,
} from "../services/readingSessionsService";
import {
  setActiveReadingHistoryUser,
  syncReadingHistoryFromCloud,
} from "../services/readingHistoryService";
import { setActiveBookInterestUser } from "../services/bookInterestService";
import {
  applyCloudShelfStoreState,
  getShelfStoreState,
  setActiveShelfUser,
  subscribeToShelves,
} from "../services/shelfService";
import { setActiveSyncOutboxUser } from "../services/syncOutboxService";
import {
  setActiveImportQueueUser,
  syncImportQueueFromCloud,
} from "../services/importQueueService";
import {
  migrateLegacyFirestoreAdminDataOnce,
  migrateLegacyFirestoreUserDataOnce,
} from "../services/firestoreMigrationService";
import {
  isAdminUser,
  listRegisteredUsers,
  loadAdminSeenUserIdsLocal,
  sanitizeAdminSeenUserIds,
  saveAdminSeenUserIdsLocal,
  upsertCurrentUserProfile,
  type RegisteredUserProfile,
} from "../services/adminUsersService";
import {
  loadGlobalSettingsFromCloud,
  loadSettingsFromCloud,
  syncGlobalSettingsToCloud,
  syncSettingsToCloud,
  type AvailableNovelsFilters,
  type UserSettings,
} from "../services/settingsService";
import {
  soundscapeEngine,
  type SoundscapeType,
} from "../services/soundscapeService";
import {
  replacePinnedElevenLabsVoices,
  usePinnedElevenLabsVoices,
} from "../services/pinnedVoicesService";
import {
  replaceElevenLabsVoiceTags,
  useElevenLabsVoiceTags,
} from "../services/voiceTagsService";
import type { VoiceName } from "../services/ttsService";
import type { BookVersion, NovelMetadata } from "../types";
import { useReaderStore } from "../stores/useReaderStore";
import { useUIStore } from "../stores/useUIStore";

export interface UseAuthAndCloudSyncParams {
  user: User | null;
  setUser: Dispatch<SetStateAction<User | null>>;
  allMetadata: NovelMetadata[];
  availableNovelsFilters: AvailableNovelsFilters;
  syncAvailableNovelsFiltersForUser: (uid: string | null) => void;
  applyCloudAvailableNovelsFilters: (
    filters: AvailableNovelsFilters,
    uid: string,
  ) => void;
  bookmarks: Bookmark[];
  setBookmarks: Dispatch<SetStateAction<Bookmark[]>>;
  highlights: Highlight[];
  setHighlights: Dispatch<SetStateAction<Highlight[]>>;
  bookChats: BookChatSession[];
  setBookChats: Dispatch<SetStateAction<BookChatSession[]>>;
  pendingJumpRef: MutableRefObject<{ novelId: string } | null>;
  skipProgressRestoreNovelRef: MutableRefObject<string | null>;
  ambientSoundscape: SoundscapeType;
  ambientVolume: number;
}

export function useAuthAndCloudSync({
  user,
  setUser,
  allMetadata,
  availableNovelsFilters,
  syncAvailableNovelsFiltersForUser,
  applyCloudAvailableNovelsFilters,
  setBookmarks,
  setHighlights,
  setBookChats,
  pendingJumpRef,
  skipProgressRestoreNovelRef,
  ambientSoundscape,
  ambientVolume,
}: UseAuthAndCloudSyncParams) {
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const [isGlobalSettingsLoaded, setIsGlobalSettingsLoaded] = useState(false);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUserProfile[]>(
    [],
  );
  const [adminSeenUserIds, setAdminSeenUserIds] = useState<string[]>([]);
  const profileSyncedUidRef = useRef<string | null>(null);
  const lastCacheUidRef = useRef<string | null>(null);
  const lastAdminUsersFetchAtRef = useRef<number>(0);

  const { pinnedVoices: pinnedElevenLabsVoices } = usePinnedElevenLabsVoices();
  const { voiceTagsMap: elevenLabsVoiceTags } = useElevenLabsVoiceTags();

  const selectedNovelId = useReaderStore((s) => s.selectedNovelId);
  const novel = useReaderStore((s) => s.novel);
  const bookVersions = useReaderStore((s) => s.bookVersions);
  const pinnedNovelIds = useReaderStore((s) => s.pinnedNovelIds);
  const currentlyReadingNovelIds = useReaderStore((s) => s.currentlyReadingNovelIds);
  const currentlyReadingDismissedIds = useReaderStore(
    (s) => s.currentlyReadingDismissedIds,
  );
  const currentlyReadingInitialized = useReaderStore(
    (s) => s.currentlyReadingInitialized,
  );
  const wantToReadNovelIds = useReaderStore((s) => s.wantToReadNovelIds);
  const readingSpeed = useReaderStore((s) => s.readingSpeed);
  const isAudioEnabled = useReaderStore((s) => s.isAudioEnabled);
  const isAutoAdvance = useReaderStore((s) => s.isAutoAdvance);
  const autoAdvanceDelay = useReaderStore((s) => s.autoAdvanceDelay);
  const isImmersiveReaderEnabled = useReaderStore(
    (s) => s.isImmersiveReaderEnabled,
  );
  const isVariableNarrationPacing = useReaderStore(
    (s) => s.isVariableNarrationPacing,
  );
  const readerTypography = useReaderStore((s) => s.readerTypography);
  const voiceOverrides = useReaderStore((s) => s.voiceOverrides);
  const voiceIdOverrides = useReaderStore((s) => s.voiceIdOverrides);

  const isDarkMode = useUIStore((s) => s.isDarkMode);
  const isAuthModalOpen = useUIStore((s) => s.isAuthModalOpen);
  const authModalAnchorEl = useUIStore((s) => s.authModalAnchorEl);

  const isAdmin = useMemo(() => isAdminUser(user), [user]);
  const [isAuthResolved, setIsAuthResolved] = useState(false);
  const [shelvesStateVersion, setShelvesStateVersion] = useState(0);

  useEffect(() => {
    return subscribeToShelves(() => {
      setShelvesStateVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    void import("../lib/nativeAuth")
      .then(({ resolvePendingWebRedirectSignIn }) =>
        resolvePendingWebRedirectSignIn(),
      )
      .catch((err) => {
        console.warn("[Auth] Redirect sign-in resolution warning:", err);
      });

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const readerStore = useReaderStore.getState();
      const uiStore = useUIStore.getState();
      const activeNovelId = readerStore.selectedNovelId;
      const nextUid = currentUser?.uid ?? null;
      const prevUid = lastCacheUidRef.current;

      setUser(currentUser);
      setIsAuthResolved(true);
      setActiveUserCacheScope(nextUid);
      setActiveReadingStatsUser(nextUid);
      setActiveReadingSessionsUser(nextUid);
      setActiveReadingHistoryUser(nextUid);
      setActiveBookInterestUser(nextUid);
      setActiveShelfUser(nextUid);
      setActiveSyncOutboxUser(nextUid);
      setActiveImportQueueUser(currentUser ?? null);

      if (prevUid !== nextUid) {
        lastCacheUidRef.current = nextUid;
        if (prevUid) {
          await clearSignedInUserCache(prevUid);
          clearRecentSearchItems(prevUid);
        }
        const [scopedBookmarks, scopedHighlights, scopedChats] =
          await Promise.all([
            getBookmarks(undefined, nextUid),
            getHighlights(undefined, nextUid),
            getBookChats(activeNovelId || undefined, nextUid),
          ]);
        setBookmarks(scopedBookmarks);
        setHighlights(scopedHighlights);
        setBookChats(scopedChats);
      }

      if (currentUser && isAdminUser(currentUser)) {
        void fetch("/api/auth/admin-media-session", {
          method: "POST",
        }).catch(() => {});
      } else {
        void fetch("/api/auth/admin-media-session", {
          method: "DELETE",
        }).catch(() => {});
      }

      void syncImportQueueFromCloud().catch((e) => {
        console.warn("Failed to sync import queue on auth change:", e);
      });

      if (currentUser) {
        if (profileSyncedUidRef.current !== currentUser.uid) {
          profileSyncedUidRef.current = currentUser.uid;
          const profileRes = await upsertCurrentUserProfile(currentUser);
          if (!profileRes.firestoreMigrated) {
            await migrateLegacyFirestoreUserDataOnce(currentUser, {
              alreadyMigratedInNeon: profileRes.firestoreMigrated,
            });
          }
          if (isAdminUser(currentUser)) {
            void migrateLegacyFirestoreAdminDataOnce(currentUser).catch(() => {});
          }
          const facebookProviderInfo = currentUser.providerData?.find(
            (p) =>
              p.providerId === "facebook.com" &&
              /^\d{1,32}$/.test(p.uid || ""),
          );
          if (facebookProviderInfo?.uid) {
            void fetch("/api/facebook/register-identity", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                facebookUserId: facebookProviderInfo.uid,
              }),
            }).catch(() => {});
          }
        }

        if (isAdminUser(currentUser)) {
          const localSeen = loadAdminSeenUserIdsLocal(currentUser.uid);
          if (localSeen.length > 0) {
            setAdminSeenUserIds((prev) =>
              sanitizeAdminSeenUserIds([...prev, ...localSeen]),
            );
          }
        } else {
          setRegisteredUsers([]);
          setAdminSeenUserIds([]);
        }

        void syncReadingStatsFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading stats on auth change:", e);
        });
        void syncReadingSessionsFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading sessions on auth change:", e);
        });
        void syncReadingHistoryFromCloud(currentUser.uid).catch((e) => {
          console.warn("Failed to sync reading history on auth change:", e);
        });

        syncAvailableNovelsFiltersForUser(currentUser.uid);

        const applyGlobalSettings = (
          globalSettings: Awaited<ReturnType<typeof loadGlobalSettingsFromCloud>>,
        ): "dark" | "light" | undefined => {
          if (!globalSettings) return undefined;
          let resolvedCloudThemePref: "dark" | "light" | undefined;
          if (globalSettings.pinnedNovelIds)
            readerStore.setPinnedNovelIds(globalSettings.pinnedNovelIds);
          if (Array.isArray(globalSettings.currentlyReadingNovelIds)) {
            readerStore.setCurrentlyReadingNovelIds(
              globalSettings.currentlyReadingNovelIds,
            );
            readerStore.setCurrentlyReadingInitialized(true);
          } else if (globalSettings.currentlyReadingInitialized) {
            readerStore.setCurrentlyReadingInitialized(true);
          }
          if (Array.isArray(globalSettings.currentlyReadingDismissedIds)) {
            readerStore.setCurrentlyReadingDismissedIds(
              globalSettings.currentlyReadingDismissedIds,
            );
          }
          if (Array.isArray(globalSettings.wantToReadNovelIds)) {
            readerStore.setWantToReadNovelIds(globalSettings.wantToReadNovelIds);
          }
          if (globalSettings.shelvesState && typeof globalSettings.shelvesState === "object") {
            applyCloudShelfStoreState(globalSettings.shelvesState);
          }
          if (Array.isArray(globalSettings.pinnedElevenLabsVoices)) {
            replacePinnedElevenLabsVoices(globalSettings.pinnedElevenLabsVoices);
          }
          if (
            globalSettings.elevenLabsVoiceTags &&
            typeof globalSettings.elevenLabsVoiceTags === "object"
          ) {
            replaceElevenLabsVoiceTags(globalSettings.elevenLabsVoiceTags);
          }
          if (
            globalSettings.themePreference === "dark" ||
            globalSettings.themePreference === "light"
          ) {
            resolvedCloudThemePref = globalSettings.themePreference;
            uiStore.setIsDarkMode(globalSettings.themePreference === "dark");
          } else if (globalSettings.isDarkMode === true) {
            uiStore.setIsDarkMode(true);
          }
          if (
            globalSettings.typography === "serif" ||
            globalSettings.typography === "sans"
          ) {
            readerStore.setReaderTypography(globalSettings.typography);
          }
          if (globalSettings.soundscape) {
            soundscapeEngine.setSoundscape(
              globalSettings.soundscape as SoundscapeType,
            );
          }
          if (globalSettings.soundscapeVolume !== undefined) {
            soundscapeEngine.setVolume(globalSettings.soundscapeVolume);
          }
          if (globalSettings.availableNovelsFilters) {
            applyCloudAvailableNovelsFilters(
              globalSettings.availableNovelsFilters,
              currentUser.uid,
            );
          }
          if (
            isAdminUser(currentUser) &&
            Array.isArray(globalSettings.adminSeenUserIds)
          ) {
            const mergedSeen = sanitizeAdminSeenUserIds([
              ...loadAdminSeenUserIdsLocal(currentUser.uid),
              ...globalSettings.adminSeenUserIds,
            ]);
            setAdminSeenUserIds(mergedSeen);
            saveAdminSeenUserIdsLocal(currentUser.uid, mergedSeen);
          }
          return resolvedCloudThemePref;
        };

        if (activeNovelId) {
          const currentVersion =
            readerStore.novel?.version ||
            readerStore.bookVersions[activeNovelId] ||
            "unabridged";
          const cloudProgress = await loadProgressFromCloud(
            currentUser.uid,
            activeNovelId,
            currentVersion,
          );
          if (
            skipProgressRestoreNovelRef.current !== activeNovelId &&
            pendingJumpRef.current?.novelId !== activeNovelId
          ) {
            if (cloudProgress?.lastPosition) {
              readerStore.setCurrentChapterIndex(
                cloudProgress.lastPosition.chapterIndex,
              );
              readerStore.setCurrentSceneIndex(
                cloudProgress.lastPosition.sceneIndex,
              );
              readerStore.setCurrentDialogueIndex(
                cloudProgress.lastPosition.dialogueIndex,
              );
            } else {
              const localProgress = getProgress(activeNovelId, currentVersion);
              if (localProgress?.lastPosition) {
                readerStore.setCurrentChapterIndex(
                  localProgress.lastPosition.chapterIndex,
                );
                readerStore.setCurrentSceneIndex(
                  localProgress.lastPosition.sceneIndex,
                );
                readerStore.setCurrentDialogueIndex(
                  localProgress.lastPosition.dialogueIndex,
                );
              } else {
                readerStore.setCurrentChapterIndex(0);
                readerStore.setCurrentSceneIndex(0);
                readerStore.setCurrentDialogueIndex(0);
              }
            }
          }

          await syncBookmarksFromCloud(currentUser.uid, activeNovelId);
          setBookmarks(await getBookmarks(undefined, currentUser.uid));

          await syncHighlightsFromCloud(currentUser.uid, activeNovelId);
          setHighlights(await getHighlights(undefined, currentUser.uid));

          const syncedChats = await syncBookChatsFromCloud(
            currentUser.uid,
            activeNovelId,
          );
          setBookChats(syncedChats);

          let resolvedCloudThemePref: "dark" | "light" | undefined;
          try {
            const globalSettings = await loadGlobalSettingsFromCloud(
              currentUser.uid,
            );
            resolvedCloudThemePref = applyGlobalSettings(globalSettings);
          } catch (e) {
            console.error("Failed to load global settings:", e);
          } finally {
            setIsGlobalSettingsLoaded(true);
          }

          const cloudSettings = await loadSettingsFromCloud(
            currentUser.uid,
            activeNovelId,
          );
          if (cloudSettings) {
            if (cloudSettings.readingSpeed !== undefined)
              readerStore.setReadingSpeed(cloudSettings.readingSpeed);
            if (cloudSettings.isAudioEnabled !== undefined)
              readerStore.setIsAudioEnabled(cloudSettings.isAudioEnabled);
            if (cloudSettings.isAutoAdvance !== undefined)
              readerStore.setIsAutoAdvance(cloudSettings.isAutoAdvance);
            if (cloudSettings.autoAdvanceDelay !== undefined)
              readerStore.setAutoAdvanceDelay(cloudSettings.autoAdvanceDelay);
            if (cloudSettings.isImmersiveReaderEnabled !== undefined)
              readerStore.setIsImmersiveReaderEnabled(
                cloudSettings.isImmersiveReaderEnabled,
              );
            if (cloudSettings.variableNarrationPacing !== undefined)
              readerStore.setIsVariableNarrationPacing(
                cloudSettings.variableNarrationPacing,
              );
            if (
              resolvedCloudThemePref === undefined &&
              (cloudSettings.themePreference === "dark" ||
                cloudSettings.themePreference === "light")
            ) {
              uiStore.setIsDarkMode(cloudSettings.themePreference === "dark");
            }
            if (
              cloudSettings.typography === "serif" ||
              cloudSettings.typography === "sans"
            ) {
              readerStore.setReaderTypography(cloudSettings.typography);
            }
            if (cloudSettings.soundscape) {
              soundscapeEngine.setSoundscape(
                cloudSettings.soundscape as SoundscapeType,
              );
            }
            if (cloudSettings.soundscapeVolume !== undefined) {
              soundscapeEngine.setVolume(cloudSettings.soundscapeVolume);
            }
            if (cloudSettings.voiceOverrides !== undefined) {
              readerStore.setVoiceOverrides(
                cloudSettings.voiceOverrides as Record<string, VoiceName>,
              );
            }
            if (cloudSettings.voiceIdOverrides !== undefined) {
              readerStore.setVoiceIdOverrides(cloudSettings.voiceIdOverrides);
            }
          }
        } else {
          try {
            const globalSettings = await loadGlobalSettingsFromCloud(
              currentUser.uid,
            );
            applyGlobalSettings(globalSettings);
          } catch (e) {
            console.error("Failed to load global settings:", e);
          } finally {
            setIsGlobalSettingsLoaded(true);
          }
        }
      } else {
        setIsGlobalSettingsLoaded(false);
        profileSyncedUidRef.current = null;
        setRegisteredUsers([]);
        setAdminSeenUserIds([]);
        uiStore.setReadingHistoryTargetUid(null);
        syncAvailableNovelsFiltersForUser(null);
      }
    });
    return () => unsubscribe();
  }, [selectedNovelId, novel?.version]);

  useEffect(() => {
    void syncNativeStatusBar(isDarkMode);
  }, [isDarkMode]);

  useEffect(() => {
    if (selectedNovelId) {
      const uiStore = useUIStore.getState();
      uiStore.setBookmarksAnchorEl(null);
      uiStore.setReadingHistoryAnchorEl(null);
      uiStore.setAuthModalAnchorEl(null);
    }
  }, [selectedNovelId]);

  const handleLogin = useCallback(
    (anchorEl?: HTMLElement | null) => {
      const uiStore = useUIStore.getState();
      const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
      if (
        resolvedAnchor &&
        uiStore.isAuthModalOpen &&
        uiStore.authModalAnchorEl === resolvedAnchor
      ) {
        uiStore.setIsAuthModalOpen(false);
        uiStore.setAuthModalAnchorEl(null);
        return;
      }
      uiStore.setAuthModalAnchorEl(resolvedAnchor);
      uiStore.setAuthModalInitialView("signin");
      uiStore.setIsAuthModalOpen(true);
    },
    [],
  );

  const handleManageAccount = useCallback(
    (
      view: "account" | "delete" = "account",
      anchorEl?: HTMLElement | null,
    ) => {
      const uiStore = useUIStore.getState();
      const resolvedAnchor = anchorEl instanceof HTMLElement ? anchorEl : null;
      if (
        resolvedAnchor &&
        uiStore.isAuthModalOpen &&
        uiStore.authModalAnchorEl === resolvedAnchor
      ) {
        uiStore.setIsAuthModalOpen(false);
        uiStore.setAuthModalAnchorEl(null);
        return;
      }
      uiStore.setAuthModalAnchorEl(resolvedAnchor);
      uiStore.setAuthModalInitialView(view);
      uiStore.setIsAuthModalOpen(true);
    },
    [],
  );

  const handleLogout = useCallback(async () => {
    try {
      const previousUid = userRef.current?.uid ?? lastCacheUidRef.current;
      lastCacheUidRef.current = null;
      setActiveUserCacheScope(null);
      setBookmarks([]);
      setHighlights([]);
      setBookChats([]);
      await clearSignedInUserCache(previousUid || undefined);
      if (previousUid) {
        clearRecentSearchItems(previousUid);
      }
      await signOutAccount();
    } catch (error) {
      console.error("Logout failed:", error);
    }
  }, [setBookmarks, setHighlights, setBookChats]);

  const handleRefreshProgress = useCallback(async () => {
    if (!user) return;
    const readerStore = useReaderStore.getState();
    try {
      if (!selectedNovelId) {
        const [localB, localH] = await Promise.all([
          getBookmarks(),
          getHighlights(),
        ]);
        const candidateIds = Array.from(
          new Set([
            ...localB.map((b) => b.novelId),
            ...localH.map((h) => h.novelId),
            ...currentlyReadingNovelIds,
            ...allMetadata
              .filter((m) => {
                const abridged = getProgress(m.id, "abridged");
                const unabridged = getProgress(m.id, "unabridged");
                return (
                  Object.keys(abridged.sceneProgress).length > 0 ||
                  Object.keys(unabridged.sceneProgress).length > 0
                );
              })
              .map((m) => m.id),
            ...pinnedNovelIds,
          ]),
        );
        if (candidateIds.length === 0) {
          setBookmarks(localB);
          setHighlights(localH);
          return;
        }
        const { bookmarks: allB, highlights: allH } =
          await syncAllBookmarksAndHighlightsFromCloud(user.uid, candidateIds);
        setBookmarks(allB);
        setHighlights(allH);
        return;
      }

      const currentVersion: BookVersion =
        novel?.version || bookVersions[selectedNovelId] || "unabridged";
      const cloudProgress = await loadProgressFromCloud(
        user.uid,
        selectedNovelId,
        currentVersion,
      );
      if (
        cloudProgress?.lastPosition &&
        skipProgressRestoreNovelRef.current !== selectedNovelId &&
        pendingJumpRef.current?.novelId !== selectedNovelId
      ) {
        readerStore.setCurrentChapterIndex(
          cloudProgress.lastPosition.chapterIndex,
        );
        readerStore.setCurrentSceneIndex(cloudProgress.lastPosition.sceneIndex);
        readerStore.setCurrentDialogueIndex(
          cloudProgress.lastPosition.dialogueIndex,
        );
      }

      await syncBookmarksFromCloud(user.uid, selectedNovelId);
      setBookmarks(await getBookmarks());

      await syncHighlightsFromCloud(user.uid, selectedNovelId);
      setHighlights(await getHighlights());

      const syncedChats = await syncBookChatsFromCloud(
        user.uid,
        selectedNovelId,
      );
      setBookChats(syncedChats);
    } catch (e) {
      console.error("Failed to refresh progress:", e);
    }
  }, [
    user,
    selectedNovelId,
    novel,
    bookVersions,
    allMetadata,
    currentlyReadingNovelIds,
    pinnedNovelIds,
    pendingJumpRef,
    skipProgressRestoreNovelRef,
    setBookmarks,
    setHighlights,
    setBookChats,
  ]);

  const handleSyncAllCloudData = useCallback(async () => {
    if (!user) return;
    try {
      const priorityIds = Array.from(
        new Set(
          [
            selectedNovelId,
            ...currentlyReadingNovelIds,
            ...pinnedNovelIds,
          ].filter((id): id is string => Boolean(id)),
        ),
      );
      const [localB, localH] = await Promise.all([
        getBookmarks(),
        getHighlights(),
      ]);
      const candidateIds = Array.from(
        new Set([
          ...(selectedNovelId ? [selectedNovelId] : []),
          ...localB.map((b) => b.novelId),
          ...localH.map((h) => h.novelId),
          ...currentlyReadingNovelIds,
          ...pinnedNovelIds,
          ...allMetadata
            .filter((m) => {
              const abridged = getProgress(m.id, "abridged");
              const unabridged = getProgress(m.id, "unabridged");
              return (
                Object.keys(abridged.sceneProgress).length > 0 ||
                Object.keys(unabridged.sceneProgress).length > 0
              );
            })
            .map((m) => m.id),
        ]),
      );

      const [, annotationsResult] = await Promise.allSettled([
        syncAllProgressFromCloud(user.uid, allMetadata, {
          priorityNovelIds: priorityIds,
        }),
        syncAllBookmarksAndHighlightsFromCloud(user.uid, candidateIds),
      ]);

      if (annotationsResult.status === "fulfilled") {
        setBookmarks(annotationsResult.value.bookmarks);
        setHighlights(annotationsResult.value.highlights);
      }
    } catch (e) {
      console.error("Failed to sync cloud data:", e);
    }
  }, [
    user,
    selectedNovelId,
    allMetadata,
    currentlyReadingNovelIds,
    pinnedNovelIds,
    setBookmarks,
    setHighlights,
  ]);

  const applyRegisteredUsersIfChanged = useCallback(
    (list: Awaited<ReturnType<typeof listRegisteredUsers>>) => {
      setRegisteredUsers((prev) => {
        if (
          prev.length === list.length &&
          JSON.stringify(prev) === JSON.stringify(list)
        ) {
          return prev;
        }
        return list;
      });
    },
    [],
  );

  const refreshRegisteredUsers = useCallback(async () => {
    if (!isAdminUser(user)) return;
    lastAdminUsersFetchAtRef.current = Date.now();
    const list = await listRegisteredUsers();
    applyRegisteredUsersIfChanged(list);
  }, [user, applyRegisteredUsersIfChanged]);

  useEffect(() => {
    if (!isAdmin || !user || !isGlobalSettingsLoaded) return;

    let cancelled = false;
    const runFetch = async () => {
      if (cancelled) return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      lastAdminUsersFetchAtRef.current = Date.now();
      const list = await listRegisteredUsers();
      if (!cancelled) {
        applyRegisteredUsersIfChanged(list);
      }
    };

    void runFetch();
    const intervalId = window.setInterval(() => {
      void runFetch();
    }, 45_000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        if (Date.now() - lastAdminUsersFetchAtRef.current >= 15_000) {
          void runFetch();
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [isAdmin, user, isGlobalSettingsLoaded, applyRegisteredUsersIfChanged]);

  const newDetectedUsers = useMemo(() => {
    if (!isAdmin || !user || !isGlobalSettingsLoaded) return [];
    const seenSet = new Set(adminSeenUserIds);
    return registeredUsers.filter(
      (u) => u.uid !== user.uid && !seenSet.has(u.uid),
    );
  }, [
    isAdmin,
    user,
    isGlobalSettingsLoaded,
    registeredUsers,
    adminSeenUserIds,
  ]);

  const acknowledgeAdminUsers = useCallback(
    (uidsToAck: string[]) => {
      if (!user || !isAdmin || uidsToAck.length === 0) return;
      setAdminSeenUserIds((prev) => {
        const merged = sanitizeAdminSeenUserIds([...prev, ...uidsToAck]);
        saveAdminSeenUserIdsLocal(user.uid, merged);
        return merged;
      });
    },
    [user, isAdmin],
  );

  const handleDismissNewUserAlert = useCallback(() => {
    acknowledgeAdminUsers(newDetectedUsers.map((u) => u.uid));
  }, [acknowledgeAdminUsers, newDetectedUsers]);

  const handleViewNewUserHistory = useCallback(
    (targetUid: string) => {
      acknowledgeAdminUsers([targetUid]);
      const uiStore = useUIStore.getState();
      uiStore.setReadingHistoryTargetUid(targetUid);
      uiStore.setReadingHistoryInitialScope("all");
      uiStore.setIsReadingHistoryOpen(true);
    },
    [acknowledgeAdminUsers],
  );

  // Sync global user settings
  useEffect(() => {
    if (user && isGlobalSettingsLoaded) {
      syncGlobalSettingsToCloud(user.uid, {
        pinnedNovelIds,
        currentlyReadingNovelIds: currentlyReadingNovelIds.slice(0, 50),
        currentlyReadingDismissedIds: currentlyReadingDismissedIds.slice(0, 50),
        currentlyReadingInitialized,
        wantToReadNovelIds: wantToReadNovelIds.slice(0, 100),
        shelvesState: getShelfStoreState(),
        pinnedElevenLabsVoices: pinnedElevenLabsVoices.slice(0, 50),
        elevenLabsVoiceTags,
        typography: readerTypography,
        isDarkMode,
        themePreference: isDarkMode ? "dark" : "light",
        soundscape: ambientSoundscape,
        soundscapeVolume: ambientVolume,
        availableNovelsFilters,
        ...(isAdmin ? { adminSeenUserIds } : {}),
      });
    }
  }, [
    user,
    isAdmin,
    pinnedNovelIds,
    currentlyReadingNovelIds,
    currentlyReadingDismissedIds,
    currentlyReadingInitialized,
    wantToReadNovelIds,
    shelvesStateVersion,
    pinnedElevenLabsVoices,
    elevenLabsVoiceTags,
    readerTypography,
    isDarkMode,
    isGlobalSettingsLoaded,
    ambientSoundscape,
    ambientVolume,
    availableNovelsFilters,
    adminSeenUserIds,
  ]);

  // Debounced per-novel settings sync
  useEffect(() => {
    if (!user || !selectedNovelId) return;

    const timeoutId = setTimeout(() => {
      const settings: UserSettings = {
        novelId: selectedNovelId,
        readingSpeed,
        isAudioEnabled,
        isAutoAdvance,
        autoAdvanceDelay,
        isImmersiveReaderEnabled,
        variableNarrationPacing: isVariableNarrationPacing,
        typography: readerTypography,
        isDarkMode,
        themePreference: isDarkMode ? "dark" : "light",
        soundscape: ambientSoundscape,
        soundscapeVolume: ambientVolume,
        voiceOverrides,
        voiceIdOverrides,
      };

      syncSettingsToCloud(user.uid, selectedNovelId, settings);
    }, 2000);

    return () => clearTimeout(timeoutId);
  }, [
    user,
    readingSpeed,
    isAudioEnabled,
    isAutoAdvance,
    autoAdvanceDelay,
    isImmersiveReaderEnabled,
    isVariableNarrationPacing,
    readerTypography,
    isDarkMode,
    ambientSoundscape,
    ambientVolume,
    voiceOverrides,
    voiceIdOverrides,
    selectedNovelId,
  ]);

  return {
    user,
    userRef,
    isAdmin,
    isAuthResolved,
    isGlobalSettingsLoaded,
    registeredUsers,
    newDetectedUsers,
    pinnedElevenLabsVoices,
    elevenLabsVoiceTags,
    refreshRegisteredUsers,
    handleLogin,
    handleManageAccount,
    handleLogout,
    handleRefreshProgress,
    handleSyncAllCloudData,
    handleDismissNewUserAlert,
    handleViewNewUserHistory,
    isAuthModalOpen,
    authModalAnchorEl,
  };
}
