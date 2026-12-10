import type { BookVersion } from '../types';

export type RecentSearchItemKind =
  | 'book'
  | 'character'
  | 'chapter'
  | 'scene'
  | 'passage'
  | 'highlight'
  | 'bookmark'
  | 'chat';

export interface RecentSearchJumpPayload {
  novelId: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  matchText?: string;
}

export interface RecentSearchSelection {
  id: string;
  kind: RecentSearchItemKind;
  selectedAt: number;
  novelId: string;
  bookTitle: string;
  bookAuthor: string;
  title: string;
  subtitle: string;
  snippet?: string;
  color?: string;
  characterId?: string;
  highlightId?: string;
  bookmarkId?: string;
  chatId?: string;
  jumpTarget?: RecentSearchJumpPayload;
}

const STORAGE_PREFIX = 'visualLibrary.recentSearchItems.v1:';
const MAX_RECENT_SEARCH_ITEMS = 12;
export const RECENT_SEARCH_UPDATED_EVENT = 'visual-library-recent-search-updated';

function getStorageKey(uid?: string | null): string {
  const normalized = typeof uid === 'string' && uid.trim().length > 0 ? uid.trim() : 'guest';
  return `${STORAGE_PREFIX}${normalized}`;
}

function notifyRecentSearchUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RECENT_SEARCH_UPDATED_EVENT));
  }
}

function isValidSelection(raw: unknown): raw is RecentSearchSelection {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.kind === 'string' &&
    typeof obj.selectedAt === 'number' &&
    obj.selectedAt > 0 &&
    typeof obj.novelId === 'string' &&
    obj.novelId.length > 0 &&
    typeof obj.title === 'string'
  );
}

export function loadRecentSearchItems(uid?: string | null): RecentSearchSelection[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidSelection)
      .sort((a, b) => b.selectedAt - a.selectedAt)
      .slice(0, MAX_RECENT_SEARCH_ITEMS);
  } catch {
    return [];
  }
}

export function recordRecentSearchItem(
  item: Omit<RecentSearchSelection, 'selectedAt'>,
  uid?: string | null,
): RecentSearchSelection[] {
  if (typeof window === 'undefined') return [];
  const nextItem: RecentSearchSelection = {
    ...item,
    snippet: item.snippet ? item.snippet.slice(0, 160) : undefined,
    selectedAt: Date.now(),
  };

  try {
    const existing = loadRecentSearchItems(uid).filter((entry) => entry.id !== nextItem.id);
    const updated = [nextItem, ...existing].slice(0, MAX_RECENT_SEARCH_ITEMS);
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(updated));
    notifyRecentSearchUpdated();
    return updated;
  } catch {
    return [nextItem];
  }
}

export function removeRecentSearchItem(
  id: string,
  uid?: string | null,
): RecentSearchSelection[] {
  if (typeof window === 'undefined') return [];
  try {
    const updated = loadRecentSearchItems(uid).filter((entry) => entry.id !== id);
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(updated));
    notifyRecentSearchUpdated();
    return updated;
  } catch {
    return [];
  }
}

export function clearRecentSearchItems(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getStorageKey(uid));
    notifyRecentSearchUpdated();
  } catch {
    // Ignore storage errors
  }
}
