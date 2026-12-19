export type BuiltInShelfId =
  | 'currently-reading'
  | 'want-to-read'
  | 'done-reading'
  | 'did-not-finish';

export const BUILT_IN_SHELF_IDS: readonly BuiltInShelfId[] = [
  'currently-reading',
  'want-to-read',
  'done-reading',
  'did-not-finish',
] as const;

export const BUILT_IN_SHELF_SET = new Set<string>(BUILT_IN_SHELF_IDS);

export interface ShelfDefinition {
  id: string;
  name: string;
  parentId: string | null;
  isBuiltIn: boolean;
  hidden: boolean;
  order: number;
  novelIds: string[];
}

export interface ShelfStoreState {
  shelves: ShelfDefinition[];
  promptOnExitReading: boolean;
}

const STORAGE_PREFIX = 'novel_navigator_shelves_v1:';
const MAX_SHELVES = 60;
const MAX_BOOKS_PER_SHELF = 200;

export function createDefaultShelves(): ShelfDefinition[] {
  return [
    {
      id: 'currently-reading',
      name: 'Currently Reading',
      parentId: null,
      isBuiltIn: true,
      hidden: false,
      order: 0,
      novelIds: [],
    },
    {
      id: 'want-to-read',
      name: 'Want to Read',
      parentId: null,
      isBuiltIn: true,
      hidden: false,
      order: 1,
      novelIds: [],
    },
    {
      id: 'done-reading',
      name: 'Done Reading',
      parentId: null,
      isBuiltIn: true,
      hidden: false,
      order: 2,
      novelIds: [],
    },
    {
      id: 'did-not-finish',
      name: 'Did not Finish',
      parentId: null,
      isBuiltIn: true,
      hidden: false,
      order: 3,
      novelIds: [],
    },
  ];
}

export function createDefaultShelfStoreState(): ShelfStoreState {
  return {
    shelves: createDefaultShelves(),
    promptOnExitReading: true,
  };
}

function dedupeStringIds(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

export function sanitizeShelfStoreState(raw: unknown): ShelfStoreState {
  const defaults = createDefaultShelves();
  if (!raw || typeof raw !== 'object') {
    return createDefaultShelfStoreState();
  }

  const obj = raw as Record<string, unknown>;
  const promptOnExitReading =
    typeof obj.promptOnExitReading === 'boolean' ? obj.promptOnExitReading : true;

  const rawShelves = Array.isArray(obj.shelves) ? obj.shelves : [];
  const byId = new Map<string, ShelfDefinition>();

  // Seed built-ins first so they always exist
  for (const def of defaults) {
    byId.set(def.id, { ...def, novelIds: [] });
  }

  for (const item of rawShelves) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 48) : '';
    if (!id || !name) continue;

    const isBuiltIn = BUILT_IN_SHELF_SET.has(id);
    const parentId =
      !isBuiltIn && typeof rec.parentId === 'string' && rec.parentId.trim() && rec.parentId.trim() !== id
        ? rec.parentId.trim()
        : null;
    const hidden = Boolean(rec.hidden);
    const order =
      typeof rec.order === 'number' && Number.isFinite(rec.order) ? rec.order : byId.size;
    const novelIds = dedupeStringIds(rec.novelIds, MAX_BOOKS_PER_SHELF);

    if (isBuiltIn) {
      const existing = byId.get(id)!;
      byId.set(id, {
        ...existing,
        hidden,
        order,
        novelIds,
      });
    } else if (byId.size < MAX_SHELVES) {
      byId.set(id, {
        id,
        name,
        parentId,
        isBuiltIn: false,
        hidden,
        order,
        novelIds,
      });
    }
  }

  // Ensure sub-shelves only point to existing top-level shelves (max depth 1: shelf -> sub-shelf)
  const sanitized = Array.from(byId.values()).map((shelf) => {
    if (!shelf.parentId) return shelf;
    const parent = byId.get(shelf.parentId);
    if (!parent || parent.parentId !== null) {
      return { ...shelf, parentId: null };
    }
    return shelf;
  });

  // Normalize sibling order numbers cleanly
  return {
    shelves: normalizeShelfOrders(sanitized),
    promptOnExitReading,
  };
}

function normalizeShelfOrders(shelves: ShelfDefinition[]): ShelfDefinition[] {
  const byParent = new Map<string, ShelfDefinition[]>();
  for (const shelf of shelves) {
    const key = shelf.parentId ?? '__root__';
    const list = byParent.get(key) ?? [];
    list.push(shelf);
    byParent.set(key, list);
  }

  const normalized: ShelfDefinition[] = [];
  for (const list of byParent.values()) {
    list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    list.forEach((shelf, idx) => {
      normalized.push({ ...shelf, order: idx });
    });
  }
  return normalized;
}

// --- Pure state transformation helpers (unit-testable) ---

export function createShelfInState(
  state: ShelfStoreState,
  name: string,
  parentId: string | null = null,
): { state: ShelfStoreState; created: ShelfDefinition | null } {
  const trimmed = name.trim().slice(0, 48);
  if (!trimmed || state.shelves.length >= MAX_SHELVES) {
    return { state, created: null };
  }

  // Validate parentId (only top-level shelves can host sub-shelves)
  let resolvedParentId: string | null = null;
  if (parentId) {
    const parent = state.shelves.find((s) => s.id === parentId && s.parentId === null);
    if (parent) {
      resolvedParentId = parent.id;
    }
  }

  const slugBase =
    trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'shelf';
  const existingIds = new Set(state.shelves.map((s) => s.id));
  let id = `custom-${slugBase}`;
  let suffix = 2;
  while (existingIds.has(id)) {
    id = `custom-${slugBase}-${suffix}`;
    suffix += 1;
  }

  const siblingCount = state.shelves.filter((s) => s.parentId === resolvedParentId).length;
  const created: ShelfDefinition = {
    id,
    name: trimmed,
    parentId: resolvedParentId,
    isBuiltIn: false,
    hidden: false,
    order: siblingCount,
    novelIds: [],
  };

  return {
    state: {
      ...state,
      shelves: normalizeShelfOrders([...state.shelves, created]),
    },
    created,
  };
}

export function setShelfHiddenInState(
  state: ShelfStoreState,
  shelfId: string,
  hidden: boolean,
): ShelfStoreState {
  let changed = false;
  const next = state.shelves.map((shelf) => {
    if (shelf.id !== shelfId) return shelf;
    if (shelf.hidden === hidden) return shelf;
    changed = true;
    return { ...shelf, hidden };
  });
  return changed ? { ...state, shelves: next } : state;
}

export function deleteShelfInState(
  state: ShelfStoreState,
  shelfId: string,
): ShelfStoreState {
  const target = state.shelves.find((s) => s.id === shelfId);
  if (!target || target.isBuiltIn) return state;
  const next = state.shelves.filter((s) => s.id !== shelfId && s.parentId !== shelfId);
  return {
    ...state,
    shelves: normalizeShelfOrders(next),
  };
}

export function reorderShelvesInState(
  state: ShelfStoreState,
  parentId: string | null,
  orderedIds: string[],
): ShelfStoreState {
  const siblings = state.shelves.filter((s) => s.parentId === parentId);
  if (siblings.length <= 1) return state;

  const orderIndex = new Map<string, number>();
  orderedIds.forEach((id, idx) => {
    if (!orderIndex.has(id)) orderIndex.set(id, idx);
  });

  const maxIdx = orderedIds.length;
  const next = state.shelves.map((shelf) => {
    if (shelf.parentId !== parentId) return shelf;
    const assigned = orderIndex.get(shelf.id);
    return {
      ...shelf,
      order: assigned !== undefined ? assigned : maxIdx + shelf.order,
    };
  });

  return {
    ...state,
    shelves: normalizeShelfOrders(next),
  };
}

export function addBookToShelfInState(
  state: ShelfStoreState,
  shelfId: string,
  novelId: string,
): ShelfStoreState {
  const cleanNovelId = novelId.trim();
  if (!cleanNovelId) return state;
  let changed = false;
  const next = state.shelves.map((shelf) => {
    if (shelf.id !== shelfId) return shelf;
    if (shelf.novelIds.includes(cleanNovelId)) return shelf;
    changed = true;
    return {
      ...shelf,
      novelIds: [cleanNovelId, ...shelf.novelIds].slice(0, MAX_BOOKS_PER_SHELF),
    };
  });
  return changed ? { ...state, shelves: next } : state;
}

export function removeBookFromShelfInState(
  state: ShelfStoreState,
  shelfId: string,
  novelId: string,
): ShelfStoreState {
  let changed = false;
  const next = state.shelves.map((shelf) => {
    if (shelf.id !== shelfId) return shelf;
    if (!shelf.novelIds.includes(novelId)) return shelf;
    changed = true;
    return {
      ...shelf,
      novelIds: shelf.novelIds.filter((id) => id !== novelId),
    };
  });
  return changed ? { ...state, shelves: next } : state;
}

export function toggleBookInShelfInState(
  state: ShelfStoreState,
  shelfId: string,
  novelId: string,
): ShelfStoreState {
  const target = state.shelves.find((s) => s.id === shelfId);
  if (!target) return state;
  return target.novelIds.includes(novelId)
    ? removeBookFromShelfInState(state, shelfId, novelId)
    : addBookToShelfInState(state, shelfId, novelId);
}

export function clearShelfBooksInState(
  state: ShelfStoreState,
  shelfId: string,
): ShelfStoreState {
  let changed = false;
  const next = state.shelves.map((shelf) => {
    if (shelf.id !== shelfId || shelf.novelIds.length === 0) return shelf;
    changed = true;
    return { ...shelf, novelIds: [] };
  });
  return changed ? { ...state, shelves: next } : state;
}

export function getTopLevelShelves(
  shelves: ShelfDefinition[],
  includeHidden: boolean = false,
): ShelfDefinition[] {
  return shelves
    .filter((s) => s.parentId === null && (includeHidden || !s.hidden))
    .sort((a, b) => a.order - b.order);
}

export function getSubShelves(
  shelves: ShelfDefinition[],
  parentId: string,
  includeHidden: boolean = false,
): ShelfDefinition[] {
  return shelves
    .filter((s) => s.parentId === parentId && (includeHidden || !s.hidden))
    .sort((a, b) => a.order - b.order);
}

// --- Stateful scoped storage + subscription ---

let activeUserScope: string = 'guest';
let cachedState: ShelfStoreState | null = null;
const listeners = new Set<() => void>();

function getStorageKey(scope: string = activeUserScope): string {
  return `${STORAGE_PREFIX}${scope}`;
}

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function readStateFromStorage(): ShelfStoreState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultShelfStoreState();
    }
    const raw = window.localStorage.getItem(getStorageKey());
    if (!raw) return createDefaultShelfStoreState();
    return sanitizeShelfStoreState(JSON.parse(raw));
  } catch {
    return createDefaultShelfStoreState();
  }
}

function writeStateToStorage(next: ShelfStoreState): void {
  cachedState = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getStorageKey(), JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
  notifyListeners();
}

export function setActiveShelfUser(uid: string | null): void {
  const nextScope = uid && uid.trim().length > 0 ? uid.trim() : 'guest';
  if (nextScope === activeUserScope && cachedState !== null) return;
  activeUserScope = nextScope;
  cachedState = readStateFromStorage();
  notifyListeners();
}

export function getShelfStoreState(): ShelfStoreState {
  if (!cachedState) {
    cachedState = readStateFromStorage();
  }
  return cachedState;
}

export function applyCloudShelfStoreState(raw: unknown): void {
  const sanitized = sanitizeShelfStoreState(raw);
  writeStateToStorage(sanitized);
}

export function subscribeToShelves(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createShelf(
  name: string,
  parentId: string | null = null,
): ShelfDefinition | null {
  const { state, created } = createShelfInState(getShelfStoreState(), name, parentId);
  if (created) {
    writeStateToStorage(state);
  }
  return created;
}

export function setShelfHidden(shelfId: string, hidden: boolean): void {
  const next = setShelfHiddenInState(getShelfStoreState(), shelfId, hidden);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function deleteShelf(shelfId: string): void {
  const next = deleteShelfInState(getShelfStoreState(), shelfId);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function reorderShelves(parentId: string | null, orderedIds: string[]): void {
  const next = reorderShelvesInState(getShelfStoreState(), parentId, orderedIds);
  writeStateToStorage(next);
}

export function addBookToCustomShelf(shelfId: string, novelId: string): void {
  const next = addBookToShelfInState(getShelfStoreState(), shelfId, novelId);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function removeBookFromCustomShelf(shelfId: string, novelId: string): void {
  const next = removeBookFromShelfInState(getShelfStoreState(), shelfId, novelId);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function toggleBookInCustomShelf(shelfId: string, novelId: string): void {
  const next = toggleBookInShelfInState(getShelfStoreState(), shelfId, novelId);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function clearCustomShelfBooks(shelfId: string): void {
  const next = clearShelfBooksInState(getShelfStoreState(), shelfId);
  if (next !== cachedState) {
    writeStateToStorage(next);
  }
}

export function getPromptOnExitReading(): boolean {
  return getShelfStoreState().promptOnExitReading;
}

export function setPromptOnExitReading(enabled: boolean): void {
  const current = getShelfStoreState();
  if (current.promptOnExitReading === enabled) return;
  writeStateToStorage({
    ...current,
    promptOnExitReading: enabled,
  });
}

export function getLocalizedShelfName(
  shelf: Pick<ShelfDefinition, 'id' | 'name'>,
  t: (key: any) => string,
): string {
  switch (shelf.id) {
    case 'currently-reading':
      return t('currentlyReading');
    case 'want-to-read':
      return t('shelfWantToRead');
    case 'done-reading':
      return t('shelfDoneReading');
    case 'did-not-finish':
      return t('shelfDidNotFinish');
    default:
      return shelf.name;
  }
}

export function resetShelfStoreCacheForTest(): void {
  cachedState = null;
}
