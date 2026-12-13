import React, { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import type { User } from "../firebase";
import type { NovelMetadata } from "../types";
import type {
  BookChatSession,
  Bookmark,
  Highlight,
} from "../services/cacheService";
import type { AvailableNovelsFilters } from "../services/settingsService";
import type { RegisteredUserProfile } from "../services/adminUsersService";
import type { SoundscapeSnapshot } from "../services/soundscapeService";
import type { BookMetadataUpdatePayload } from "../components/admin/AdminBookMetadataTab";

export interface AppDomainContextValue {
  user: User | null;
  isAdmin: boolean;
  isGlobalSettingsLoaded: boolean;
  registeredUsers: RegisteredUserProfile[];
  newDetectedUsers: RegisteredUserProfile[];

  allMetadata: NovelMetadata[];
  visibleLibraryMetadata: NovelMetadata[];
  archivedNovelIds: string[];
  isCatalogLoading: boolean;
  availableNovelsFilters: AvailableNovelsFilters;
  handleChangeAvailableNovelsFilters: (
    next:
      | AvailableNovelsFilters
      | ((prev: AvailableNovelsFilters) => AvailableNovelsFilters),
  ) => void;
  handleBookArchiveChanged: (novelId: string, archived: boolean) => void;
  handleRefreshLibrary: (options?: { forceRefresh?: boolean }) => Promise<void>;
  handleCoverUpdated: (targetNovelId: string, rawCoverUrl: string) => void;
  handleMetadataUpdated: (update: BookMetadataUpdatePayload) => void;
  coverRefreshVersion: number;

  bookmarks: Bookmark[];
  setBookmarks: Dispatch<SetStateAction<Bookmark[]>>;
  highlights: Highlight[];
  setHighlights: Dispatch<SetStateAction<Highlight[]>>;
  bookChats: BookChatSession[];
  setBookChats: Dispatch<SetStateAction<BookChatSession[]>>;

  ambientSnapshot: SoundscapeSnapshot;
  cycleSoundscape: () => void;
  toggleFullscreen: () => Promise<void>;
  returnToLandingPage: () => void;

  handleLogin: (anchorEl?: HTMLElement | null) => void;
  handleManageAccount: (
    view?: "account" | "delete",
    anchorEl?: HTMLElement | null,
  ) => void;
  handleLogout: () => Promise<void>;
  handleRefreshProgress: () => Promise<void>;
  handleSyncAllCloudData: () => Promise<void>;
  refreshRegisteredUsers: () => Promise<void>;
  handleDismissNewUserAlert: () => void;
  handleViewNewUserHistory: (targetUid: string) => void;

  getCurrentNovelSessionSeconds: () => number;
  finalizeActiveReadingSession: (
    showPopup?: boolean,
    options?: { endedAtOverride?: number; timedOut?: boolean },
  ) => void;
  markReadingPageAdvanced: (
    locationKey: string,
    text?: string,
    locationMeta?: {
      chapterTitle?: string;
      sceneTitle?: string;
      forceStart?: boolean;
    },
  ) => void;
  ensureActiveReadingSession: (
    fallbackLocationKey?: string,
    fallbackText?: string,
    fallbackChapterTitle?: string,
    fallbackSceneTitle?: string,
  ) => void;
}

const AppDomainContext = createContext<AppDomainContextValue | null>(null);

export function AppDomainProvider({
  value,
  children,
}: {
  value: AppDomainContextValue;
  children: React.ReactNode;
}) {
  return (
    <AppDomainContext.Provider value={value}>
      {children}
    </AppDomainContext.Provider>
  );
}

export function useAppDomain(): AppDomainContextValue {
  const ctx = useContext(AppDomainContext);
  if (!ctx) {
    throw new Error("useAppDomain must be used inside <AppDomainProvider>");
  }
  return ctx;
}
