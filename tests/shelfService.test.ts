import { describe, it, expect, beforeEach } from 'vitest';
import {
  addBookToCustomShelf,
  clearCustomShelfBooks,
  createDefaultShelfStoreState,
  createShelf,
  deleteShelf,
  getPromptOnExitReading,
  getShelfStoreState,
  getSubShelves,
  getTopLevelShelves,
  removeBookFromCustomShelf,
  reorderShelves,
  resetShelfStoreCacheForTest,
  sanitizeShelfStoreState,
  setActiveShelfUser,
  setPromptOnExitReading,
  setShelfHidden,
  toggleBookInCustomShelf,
} from '../src/services/shelfService';

describe('shelfService', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
      },
      configurable: true,
    });
    resetShelfStoreCacheForTest();
    setActiveShelfUser(null);
  });

  it('initializes all 4 built-in shelves including Done Reading and Did not Finish', () => {
    const state = getShelfStoreState();
    const top = getTopLevelShelves(state.shelves, true);
    expect(top.map((s) => s.id)).toEqual([
      'currently-reading',
      'want-to-read',
      'done-reading',
      'did-not-finish',
    ]);
    expect(top.map((s) => s.name)).toEqual([
      'Currently Reading',
      'Want to Read',
      'Done Reading',
      'Did not Finish',
    ]);
    expect(state.promptOnExitReading).toBe(true);
  });

  it('creates custom top-level shelves and sub-shelves, and cascades delete cleanly', () => {
    const favorites = createShelf('Favorites');
    expect(favorites).not.toBeNull();
    expect(favorites?.parentId).toBeNull();
    expect(favorites?.isBuiltIn).toBe(false);

    const sciFi = createShelf('Sci-Fi Classics', favorites!.id);
    expect(sciFi).not.toBeNull();
    expect(sciFi?.parentId).toBe(favorites!.id);

    const subs = getSubShelves(getShelfStoreState().shelves, favorites!.id, true);
    expect(subs.map((s) => s.name)).toEqual(['Sci-Fi Classics']);

    // Built-in shelves cannot be deleted
    deleteShelf('done-reading');
    expect(getShelfStoreState().shelves.some((s) => s.id === 'done-reading')).toBe(true);

    // Deleting a custom parent shelf removes both parent and its sub-shelves
    deleteShelf(favorites!.id);
    expect(getShelfStoreState().shelves.some((s) => s.id === favorites!.id)).toBe(false);
    expect(getShelfStoreState().shelves.some((s) => s.id === sciFi!.id)).toBe(false);
  });

  it('hides and shows both built-in and custom shelves', () => {
    const custom = createShelf('Summer List')!;
    setShelfHidden('did-not-finish', true);
    setShelfHidden(custom.id, true);

    const visible = getTopLevelShelves(getShelfStoreState().shelves, false);
    expect(visible.some((s) => s.id === 'did-not-finish')).toBe(false);
    expect(visible.some((s) => s.id === custom.id)).toBe(false);

    // Unhide restores visibility
    setShelfHidden('did-not-finish', false);
    const afterUnhide = getTopLevelShelves(getShelfStoreState().shelves, false);
    expect(afterUnhide.some((s) => s.id === 'did-not-finish')).toBe(true);
  });

  it('reorders top-level shelves and sub-shelves independently', () => {
    reorderShelves(null, [
      'done-reading',
      'currently-reading',
      'did-not-finish',
      'want-to-read',
    ]);
    expect(getTopLevelShelves(getShelfStoreState().shelves, true).map((s) => s.id)).toEqual([
      'done-reading',
      'currently-reading',
      'did-not-finish',
      'want-to-read',
    ]);

    const subA = createShelf('2025 Reads', 'done-reading')!;
    const subB = createShelf('2026 Reads', 'done-reading')!;
    reorderShelves('done-reading', [subB.id, subA.id]);
    expect(getSubShelves(getShelfStoreState().shelves, 'done-reading', true).map((s) => s.id)).toEqual([
      subB.id,
      subA.id,
    ]);
  });

  it('adds, toggles, removes, and clears books on shelves', () => {
    addBookToCustomShelf('done-reading', 'frankenstein');
    addBookToCustomShelf('done-reading', 'dracula');
    expect(
      getShelfStoreState().shelves.find((s) => s.id === 'done-reading')?.novelIds,
    ).toEqual(['dracula', 'frankenstein']);

    toggleBookInCustomShelf('done-reading', 'frankenstein');
    expect(
      getShelfStoreState().shelves.find((s) => s.id === 'done-reading')?.novelIds,
    ).toEqual(['dracula']);

    removeBookFromCustomShelf('done-reading', 'dracula');
    expect(
      getShelfStoreState().shelves.find((s) => s.id === 'done-reading')?.novelIds,
    ).toEqual([]);

    addBookToCustomShelf('did-not-finish', 'moby-dick');
    clearCustomShelfBooks('did-not-finish');
    expect(
      getShelfStoreState().shelves.find((s) => s.id === 'did-not-finish')?.novelIds,
    ).toEqual([]);
  });

  it('persists promptOnExitReading preference and isolates per user scope', () => {
    expect(getPromptOnExitReading()).toBe(true);
    setPromptOnExitReading(false);
    expect(getPromptOnExitReading()).toBe(false);

    // Different user starts with default true
    setActiveShelfUser('uid-123');
    expect(getPromptOnExitReading()).toBe(true);

    // Switching back to guest preserves disabled preference
    setActiveShelfUser(null);
    expect(getPromptOnExitReading()).toBe(false);

    // Re-enabling works cleanly
    setPromptOnExitReading(true);
    expect(getPromptOnExitReading()).toBe(true);
  });

  it('sanitizes malformed cloud payloads safely while preserving built-ins', () => {
    const defaultState = createDefaultShelfStoreState();
    const sanitized = sanitizeShelfStoreState({
      promptOnExitReading: false,
      shelves: [
        { id: 'custom-orphan', name: 'Orphan Sub', parentId: 'non-existent', order: 5, novelIds: ['a', 'a', ''] },
      ],
    });
    expect(sanitized.promptOnExitReading).toBe(false);
    expect(sanitized.shelves.length).toBe(defaultState.shelves.length + 1);
    const orphan = sanitized.shelves.find((s) => s.id === 'custom-orphan');
    expect(orphan?.parentId).toBeNull();
    expect(orphan?.novelIds).toEqual(['a']);
  });
});
