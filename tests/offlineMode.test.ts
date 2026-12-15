import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetOfflineModeStateForTests,
  getOfflineModeSnapshot,
  isAppOffline,
  isManualOfflineMode,
  onAppReconnect,
  setManualOfflineMode,
  subscribeOfflineMode,
  toggleManualOfflineMode,
} from '../src/services/offlineModeService';
import {
  __resetOfflineBooksStateForTests,
  clearAllOfflineBooks,
  formatOfflineBytes,
  getAnyOfflineNovelData,
  getOfflineBookRecord,
  getOfflineNovelData,
  isNovelAvailableOffline,
  listOfflineBooks,
  recordAutoCachedOfflineBook,
  removeOfflineBook,
  saveBookForOffline,
} from '../src/services/offlineBooksService';
import {
  enqueueProgressSync,
  getPendingOutboxCount,
  removeOutboxProgress,
  subscribeOutboxChanges,
} from '../src/services/syncOutboxService';
import type { Novel } from '../src/types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeSampleNovel(id: string, version: 'abridged' | 'unabridged' = 'unabridged'): Novel {
  return {
    version,
    metadata: {
      id,
      title: `Sample Novel (${id})`,
      author: 'Jane Author',
      year: '1925',
      description: 'A sample novel for offline testing.',
      coverImage: '/images/covers/sample.jpg',
      accentColor: '#c8a97e',
      available: true,
    },
    characters: {
      narrator: {
        id: 'narrator',
        name: 'Narrator',
        color: '#c8a97e',
        image: '/images/sprites/narrator.png',
      },
    },
    chapters: [
      {
        id: 1,
        title: 'Chapter 1',
        scenes: [
          {
            id: 'ch1-s1',
            title: 'Opening Scene',
            background: '/images/bg/opening.jpg',
            dialogue: [
              { text: 'It was a bright cold day in April.' },
              { characterId: 'narrator', text: 'And the clocks were striking thirteen.' },
            ],
          },
        ],
      },
    ],
  };
}

describe('offlineModeService', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    __resetOfflineModeStateForTests({ browserOnline: true, manualOffline: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks manual offline mode toggles and persists preference to localStorage', () => {
    expect(isAppOffline()).toBe(false);
    expect(isManualOfflineMode()).toBe(false);
    expect(getOfflineModeSnapshot().reason).toBeNull();

    setManualOfflineMode(true);
    expect(isAppOffline()).toBe(true);
    expect(isManualOfflineMode()).toBe(true);
    expect(getOfflineModeSnapshot().reason).toBe('manual');
    expect(localStorage.getItem('chronicle_manual_offline_mode_v1')).toBe('true');

    const toggled = toggleManualOfflineMode();
    expect(toggled).toBe(false);
    expect(isAppOffline()).toBe(false);
    expect(localStorage.getItem('chronicle_manual_offline_mode_v1')).toBeNull();
  });

  it('notifies subscribers and fires reconnect callbacks when transitioning offline -> online', () => {
    const snapshots: boolean[] = [];
    const reconnectSpy = vi.fn();

    const unsubMode = subscribeOfflineMode((snap) => snapshots.push(snap.isOffline));
    const unsubReconnect = onAppReconnect(reconnectSpy);

    setManualOfflineMode(true);
    expect(snapshots).toEqual([true]);
    expect(reconnectSpy).not.toHaveBeenCalled();

    setManualOfflineMode(false);
    expect(snapshots).toEqual([true, false]);
    expect(reconnectSpy).toHaveBeenCalledTimes(1);

    unsubMode();
    unsubReconnect();
  });

  it('prioritizes network reason when browser is offline', () => {
    __resetOfflineModeStateForTests({ browserOnline: false, manualOffline: false });
    const snap = getOfflineModeSnapshot();
    expect(snap.isOffline).toBe(true);
    expect(snap.isBrowserOnline).toBe(false);
    expect(snap.reason).toBe('network');
  });
});

describe('offlineBooksService', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    __resetOfflineBooksStateForTests();
    await clearAllOfflineBooks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('auto-caches loaded books and retrieves them cleanly offline', async () => {
    const novel = makeSampleNovel('gatsby', 'unabridged');
    await recordAutoCachedOfflineBook(novel);

    expect(isNovelAvailableOffline('gatsby')).toBe(true);
    expect(isNovelAvailableOffline('gatsby', 'unabridged')).toBe(true);
    expect(isNovelAvailableOffline('gatsby', 'abridged')).toBe(false);

    const rec = getOfflineBookRecord('gatsby', 'unabridged');
    expect(rec?.source).toBe('auto');
    expect(rec?.title).toBe('Sample Novel (gatsby)');
    expect(rec?.chapterCount).toBe(1);

    const restored = await getOfflineNovelData('gatsby', 'unabridged');
    expect(restored).not.toBeNull();
    expect(restored?.chapters[0].scenes[0].dialogue).toHaveLength(2);

    const fallback = await getAnyOfflineNovelData('gatsby', 'abridged');
    expect(fallback?.version).toBe('unabridged');
  });

  it('explicitly saves books for offline reading, reports progress, and preserves explicit status', async () => {
    const novel = makeSampleNovel('moby-dick', 'unabridged');
    const phases: string[] = [];

    const saved = await saveBookForOffline(novel, {
      includeArtwork: false,
      onProgress: (p) => phases.push(p.phase),
    });

    expect(saved.source).toBe('explicit');
    expect(phases).toContain('text');
    expect(phases).toContain('complete');
    expect(listOfflineBooks()).toHaveLength(1);

    // Subsequent auto-cache should NOT downgrade an explicit save
    await recordAutoCachedOfflineBook(novel);
    expect(getOfflineBookRecord('moby-dick', 'unabridged')?.source).toBe('explicit');

    await removeOfflineBook('moby-dick', 'unabridged');
    expect(isNovelAvailableOffline('moby-dick')).toBe(false);
    expect(await getOfflineNovelData('moby-dick', 'unabridged')).toBeNull();
  });

  it('formats offline byte sizes cleanly', () => {
    expect(formatOfflineBytes(0)).toBe('0 KB');
    expect(formatOfflineBytes(512)).toBe('512 B');
    expect(formatOfflineBytes(2048)).toBe('2 KB');
    expect(formatOfflineBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});

describe('syncOutboxService offline queueing', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    __resetOfflineModeStateForTests({ browserOnline: true, manualOffline: true });
    removeOutboxProgress('test-uid');
  });

  afterEach(() => {
    removeOutboxProgress('test-uid');
    vi.unstubAllGlobals();
  });

  it('queues reading progress locally while in Offline Mode and reports pending count changes', () => {
    const changeSpy = vi.fn();
    const unsub = subscribeOutboxChanges(changeSpy);

    expect(getPendingOutboxCount('test-uid')).toBe(0);

    enqueueProgressSync('test-uid', {
      novelId: 'gatsby',
      version: 'unabridged',
      sceneProgress: { 'ch1-s1': 1 },
      updatedAt: new Date().toISOString(),
    });

    expect(getPendingOutboxCount('test-uid')).toBe(1);
    expect(changeSpy).toHaveBeenCalled();

    removeOutboxProgress('test-uid', 'gatsby', 'unabridged');
    expect(getPendingOutboxCount('test-uid')).toBe(0);
    unsub();
  });
});
