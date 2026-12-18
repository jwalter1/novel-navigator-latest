import { apiFetch } from '../lib/apiAuthFetch';
import { isAppOffline } from './offlineModeService';
import type { PinnedElevenLabsVoice } from './pinnedVoicesService';
import type { VoiceTagsMap } from './voiceTagsService';
import type { ShelfStoreState } from './shelfService';
import {
  ALL_NOVEL_SOURCE_KEYS,
  VALID_NOVEL_SOURCE_KEYS,
  type NovelSourceKey,
} from '../lib/novelSource';

export type { NovelSourceKey };

export interface UserSettings {
  novelId: string;
  readingSpeed: number;
  isAudioEnabled: boolean;
  isAutoAdvance: boolean;
  autoAdvanceDelay: number;
  isImmersiveReaderEnabled?: boolean;
  variableNarrationPacing?: boolean;
  typography?: 'serif' | 'sans';
  isDarkMode?: boolean;
  themePreference?: 'dark' | 'light';
  soundscape?: string;
  soundscapeVolume?: number;
  voiceOverrides: Record<string, string>;
  voiceIdOverrides?: Record<string, string>;
  uid?: string;
  updatedAt?: string;
}

export type NovelStatusFilterOption =
  | 'all'
  | 'currently-reading'
  | 'want-to-read'
  | 'not-started'
  | 'in-progress'
  | 'not-completed'
  | 'completed'
  | 'offline-ready';

export type NovelSortOption =
  | 'default'
  | 'greatest-books'
  | 'progress-desc'
  | 'progress-asc'
  | 'pub-newest'
  | 'pub-oldest'
  | 'genre'
  | 'import-newest'
  | 'import-oldest'
  | 'title';

export type NovelGroupOption =
  | 'none'
  | 'publication-date'
  | 'import-date'
  | 'source'
  | 'genre'
  | 'author'
  | 'status'
  | 'greatest-books';

export interface AvailableNovelsFilters {
  statusFilter: NovelStatusFilterOption;
  selectedGenre: string | null;
  selectedAuthor: string | null;
  selectedSources: NovelSourceKey[];
  groupBy: NovelGroupOption;
  sortBy: NovelSortOption;
}

export const DEFAULT_AVAILABLE_NOVELS_FILTERS: AvailableNovelsFilters = {
  statusFilter: 'all',
  selectedGenre: null,
  selectedAuthor: null,
  selectedSources: [],
  groupBy: 'genre',
  sortBy: 'greatest-books',
};

const VALID_STATUS_FILTERS = new Set<string>([
  'all',
  'currently-reading',
  'want-to-read',
  'not-started',
  'in-progress',
  'not-completed',
  'completed',
  'offline-ready',
]);

const VALID_GROUP_OPTIONS = new Set<string>([
  'none',
  'publication-date',
  'import-date',
  'source',
  'genre',
  'author',
  'status',
  'greatest-books',
]);

const VALID_SORT_OPTIONS = new Set<string>([
  'default',
  'greatest-books',
  'progress-desc',
  'progress-asc',
  'pub-newest',
  'pub-oldest',
  'genre',
  'import-newest',
  'import-oldest',
  'title',
]);

export function sanitizeAvailableNovelsFilters(raw: unknown): AvailableNovelsFilters {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AVAILABLE_NOVELS_FILTERS };
  }
  const obj = raw as Record<string, unknown>;
  const statusFilter: NovelStatusFilterOption =
    typeof obj.statusFilter === 'string' && VALID_STATUS_FILTERS.has(obj.statusFilter)
      ? (obj.statusFilter as NovelStatusFilterOption)
      : DEFAULT_AVAILABLE_NOVELS_FILTERS.statusFilter;

  let selectedGenre: string | null = DEFAULT_AVAILABLE_NOVELS_FILTERS.selectedGenre;
  if (typeof obj.selectedGenre === 'string') {
    const trimmed = obj.selectedGenre.trim();
    if (trimmed.length > 0 && trimmed.length <= 80 && trimmed !== 'All Genres') {
      selectedGenre = trimmed;
    }
  }

  let selectedAuthor: string | null = DEFAULT_AVAILABLE_NOVELS_FILTERS.selectedAuthor;
  if (typeof obj.selectedAuthor === 'string') {
    const trimmed = obj.selectedAuthor.trim();
    if (trimmed.length > 0 && trimmed.length <= 140 && trimmed !== 'All Authors') {
      selectedAuthor = trimmed;
    }
  }

  let selectedSources: NovelSourceKey[] = [];
  if (Array.isArray(obj.selectedSources)) {
    const unique = new Set<NovelSourceKey>();
    for (const item of obj.selectedSources) {
      if (typeof item === 'string' && VALID_NOVEL_SOURCE_KEYS.has(item)) {
        unique.add(item as NovelSourceKey);
      }
    }
    if (unique.size > 0 && unique.size < ALL_NOVEL_SOURCE_KEYS.length) {
      selectedSources = ALL_NOVEL_SOURCE_KEYS.filter((k) => unique.has(k));
    }
  }

  const groupBy: NovelGroupOption =
    typeof obj.groupBy === 'string' && VALID_GROUP_OPTIONS.has(obj.groupBy)
      ? (obj.groupBy as NovelGroupOption)
      : DEFAULT_AVAILABLE_NOVELS_FILTERS.groupBy;

  const sortBy: NovelSortOption =
    typeof obj.sortBy === 'string' && VALID_SORT_OPTIONS.has(obj.sortBy)
      ? (obj.sortBy as NovelSortOption)
      : DEFAULT_AVAILABLE_NOVELS_FILTERS.sortBy;

  return {
    statusFilter,
    selectedGenre,
    selectedAuthor,
    selectedSources,
    groupBy,
    sortBy,
  };
}

function getAvailableNovelsFiltersStorageKey(uid?: string | null): string {
  return uid ? `available_novels_filters_v2_${uid}` : 'available_novels_filters_v2_guest';
}

export function loadAvailableNovelsFiltersLocal(uid?: string | null): AvailableNovelsFilters {
  try {
    const raw = localStorage.getItem(getAvailableNovelsFiltersStorageKey(uid));
    if (!raw) return { ...DEFAULT_AVAILABLE_NOVELS_FILTERS };
    return sanitizeAvailableNovelsFilters(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AVAILABLE_NOVELS_FILTERS };
  }
}

export function saveAvailableNovelsFiltersLocal(
  filters: AvailableNovelsFilters,
  uid?: string | null,
): void {
  try {
    const sanitized = sanitizeAvailableNovelsFilters(filters);
    localStorage.setItem(getAvailableNovelsFiltersStorageKey(uid), JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

export interface GlobalSettings {
  pinnedNovelIds: string[];
  currentlyReadingNovelIds?: string[];
  currentlyReadingDismissedIds?: string[];
  currentlyReadingInitialized?: boolean;
  wantToReadNovelIds?: string[];
  shelvesState?: ShelfStoreState;
  pinnedElevenLabsVoices?: PinnedElevenLabsVoice[];
  elevenLabsVoiceTags?: VoiceTagsMap;
  typography?: 'serif' | 'sans';
  isDarkMode?: boolean;
  themePreference?: 'dark' | 'light';
  soundscape?: string;
  soundscapeVolume?: number;
  availableNovelsFilters?: AvailableNovelsFilters;
  adminSeenUserIds?: string[];
  updatedAt?: string;
}

function sanitizeOverrideStrings(
  data: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!data) return undefined;
  const sanitized: Record<string, string> = {};
  Object.entries(data).forEach(([key, value]) => {
    if (value && !value.startsWith('data:') && value.length < 2000) {
      sanitized[key] = value;
    }
  });
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

/**
 * Saves per-novel user settings to S3 (`users/${uid}/settings/novels/${novelId}.json`).
 */
export async function syncSettingsToCloud(
  uid: string,
  novelId: string,
  settings: UserSettings,
): Promise<void> {
  if (!uid || !novelId) return;
  if (isAppOffline()) return;

  const { voiceOverrides, voiceIdOverrides, ...basicSettings } = settings;
  const payload: UserSettings = {
    ...basicSettings,
    uid,
    novelId,
    voiceOverrides: sanitizeOverrideStrings(voiceOverrides) || {},
    ...(sanitizeOverrideStrings(voiceIdOverrides)
      ? { voiceIdOverrides: sanitizeOverrideStrings(voiceIdOverrides) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  try {
    await apiFetch(`/api/user/settings/novel/${encodeURIComponent(novelId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.warn('[SettingsService] Failed to sync novel settings to S3:', error);
  }
}

/**
 * Loads per-novel user settings from S3 (`users/${uid}/settings/novels/${novelId}.json`).
 */
export async function loadSettingsFromCloud(
  uid: string,
  novelId: string,
): Promise<UserSettings | null> {
  if (!uid || !novelId) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  try {
    const res = await apiFetch(
      `/api/user/settings/novel/${encodeURIComponent(novelId)}`,
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.settings && typeof data.settings === 'object') {
      return data.settings as UserSettings;
    }
    return null;
  } catch (error) {
    console.warn('[SettingsService] Failed to load novel settings from S3:', error);
    return null;
  }
}

/**
 * Saves global user settings to S3 (`users/${uid}/settings/global.json`).
 */
export async function syncGlobalSettingsToCloud(
  uid: string,
  settings: GlobalSettings,
): Promise<void> {
  if (!uid) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  try {
    const sanitizedAdminSeenUserIds = Array.isArray(settings.adminSeenUserIds)
      ? Array.from(
          new Set(
            settings.adminSeenUserIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter((id) => id.length > 0 && id.length <= 128),
          ),
        ).slice(0, 500)
      : undefined;

    const payload: GlobalSettings = {
      ...settings,
      ...(settings.availableNovelsFilters
        ? {
            availableNovelsFilters: sanitizeAvailableNovelsFilters(
              settings.availableNovelsFilters,
            ),
          }
        : {}),
      ...(sanitizedAdminSeenUserIds !== undefined
        ? { adminSeenUserIds: sanitizedAdminSeenUserIds }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    await apiFetch('/api/user/settings/global', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.warn('[SettingsService] Failed to sync global settings to S3:', error);
  }
}

/**
 * Loads global user settings from S3 (`users/${uid}/settings/global.json`).
 */
export async function loadGlobalSettingsFromCloud(
  uid: string,
): Promise<GlobalSettings | null> {
  if (!uid) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  try {
    const res = await apiFetch('/api/user/settings/global');
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.settings && typeof data.settings === 'object') {
      return data.settings as GlobalSettings;
    }
    return null;
  } catch (error) {
    console.warn('[SettingsService] Failed to load global settings from S3:', error);
    return null;
  }
}
