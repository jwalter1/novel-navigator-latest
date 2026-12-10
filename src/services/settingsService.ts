import { db, doc, setDoc, getDoc, collection, getDocs, handleFirestoreError, OperationType, isFirestoreQuotaExceeded } from '../firebase';
import type { PinnedElevenLabsVoice } from './pinnedVoicesService';
import type { VoiceTagsMap } from './voiceTagsService';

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
  | 'not-started'
  | 'in-progress'
  | 'not-completed'
  | 'completed';

export type NovelSortOption =
  | 'default'
  | 'greatest-books'
  | 'pub-newest'
  | 'pub-oldest'
  | 'genre'
  | 'import-newest'
  | 'import-oldest'
  | 'title';

export type NovelGroupOption =
  | 'none'
  | 'publication-date'
  | 'genre'
  | 'author'
  | 'status'
  | 'greatest-books';

export interface AvailableNovelsFilters {
  statusFilter: NovelStatusFilterOption;
  selectedGenre: string | null;
  selectedAuthor: string | null;
  groupBy: NovelGroupOption;
  sortBy: NovelSortOption;
}

export const DEFAULT_AVAILABLE_NOVELS_FILTERS: AvailableNovelsFilters = {
  statusFilter: 'all',
  selectedGenre: null,
  selectedAuthor: null,
  groupBy: 'genre',
  sortBy: 'greatest-books',
};

const VALID_STATUS_FILTERS = new Set<string>([
  'all',
  'currently-reading',
  'not-started',
  'in-progress',
  'not-completed',
  'completed',
]);

const VALID_GROUP_OPTIONS = new Set<string>([
  'none',
  'publication-date',
  'genre',
  'author',
  'status',
  'greatest-books',
]);

const VALID_SORT_OPTIONS = new Set<string>([
  'default',
  'greatest-books',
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


export async function syncSettingsToCloud(uid: string, novelId: string, settings: UserSettings) {
  if (isFirestoreQuotaExceeded) return;
  const basePath = `users/${uid}/settings/${novelId}`;
  
  // 1. Separate large override maps from basic settings
  const { 
    voiceOverrides, 
    voiceIdOverrides, 
    ...basicSettings 
  } = settings as any; // Cast as any temporarily to grab old ones if they are somehow passed

  // 2. Save basic settings to the main document (without overrides to keep it small)
  // We use merge: false to ensure any legacy large fields are removed from the root document
  try {
    await setDoc(doc(db, basePath), {
      ...basicSettings,
      uid,
      novelId,
      updatedAt: new Date().toISOString()
    });

    // Helper to sanitize data - strictly forbid base64 in Firestore
    const sanitize = (data: Record<string, string> | undefined) => {
      if (!data) return undefined;
      const sanitized: Record<string, string> = {};
      Object.entries(data).forEach(([key, value]) => {
        // Only keep small strings (URLs). Discard anything that looks like base64 or is too large.
        if (value && !value.startsWith('data:') && value.length < 2000) {
          sanitized[key] = value;
        }
      });
      return Object.keys(sanitized).length > 0 ? sanitized : undefined;
    };

    // 3. Save each override map entry to its own document in a sub-collection
    const sanitizedOverrides: Record<string, Record<string, string> | undefined> = {
      voiceOverrides: sanitize(voiceOverrides),
      voiceIdOverrides: sanitize(voiceIdOverrides)
    };

    const overridePromises = Object.entries(sanitizedOverrides).map(async ([type, data]) => {
      if (data && Object.keys(data).length > 0) {
        // Save all entries for this type into a single document to minimize write operations
        await setDoc(doc(db, `${basePath}/overrides/${type}`), {
          type,
          data,
          updatedAt: new Date().toISOString()
        });

        // We could potentially delete the old 'entries' sub-collection here if we wanted to be perfectly clean,
        // but that requires listing and deleting all docs which is even MORE writes.
        // The loader already handles falling back if needed.
      }
    });

    await Promise.all(overridePromises);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function loadSettingsFromCloud(uid: string, novelId: string): Promise<UserSettings | null> {
  if (isFirestoreQuotaExceeded) return null;
  const basePath = `users/${uid}/settings/${novelId}`;
  try {
    const mainDocSnap = await getDoc(doc(db, basePath));
    if (!mainDocSnap.exists()) return null;

    const data = mainDocSnap.data() as any;
    const settings: UserSettings = { ...data };

    // Load overrides from sub-documents/collections
    const overrideTypes = [
      'voiceOverrides', 
      'voiceIdOverrides'
    ];

    const overrideResults = await Promise.all(
      overrideTypes.map(async (type) => {
        // 1. Try new collection structure first
        const entriesRef = collection(db, `${basePath}/overrides/${type}/entries`);
        const entriesSnap = await getDocs(entriesRef);
        
        if (!entriesSnap.empty) {
          const map: Record<string, string> = {};
          entriesSnap.forEach(d => {
            const entry = d.data();
            map[entry.id || d.id] = entry.value;
          });
          return { type, data: map };
        }

        // 2. Fallback to old aggregate document structure
        const snap = await getDoc(doc(db, `${basePath}/overrides/${type}`));
        return { type, data: snap.exists() ? snap.data().data : null };
      })
    );

    overrideResults.forEach(({ type, data }) => {
      if (data) {
        (settings as any)[type] = data;
      }
    });

    return settings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, basePath);
  }
  return null;
}

export async function syncGlobalSettingsToCloud(uid: string, settings: GlobalSettings) {
  if (isFirestoreQuotaExceeded) return;
  const path = `users/${uid}/settings/global`;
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
    await setDoc(doc(db, path), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadGlobalSettingsFromCloud(uid: string): Promise<GlobalSettings | null> {
  if (isFirestoreQuotaExceeded) return null;
  const path = `users/${uid}/settings/global`;
  try {
    const docRef = doc(db, path);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return docSnap.data() as GlobalSettings;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  return null;
}
