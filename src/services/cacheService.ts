import { apiFetch } from '../lib/apiAuthFetch';
import { beginCloudSyncOperation } from './cloudSyncStatusService';
import { isAppOffline } from './offlineModeService';

const CLOUD_SYNC_TIMEOUT_MS = 20_000;

function isTransientSyncError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    msg.includes('timed out') ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('client is offline')
  );
}

function isOnline(): boolean {
  return !isAppOffline();
}

function withSyncTimeout<T>(promise: Promise<T>, label: string, timeoutMs = CLOUD_SYNC_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

const DB_NAME = 'GreatGatsbyCache';
const DB_VERSION = 6;
const STORES = {
  SPRITES: 'sprites',
  AUDIO: 'audio',
  BOOKMARKS: 'bookmarks',
  BACKGROUNDS: 'backgrounds',
  VIDEOS: 'videos',
  HIGHLIGHTS: 'highlights',
  CHATS: 'chats'
};

export interface Bookmark {
  id: string;
  novelId: string;
  version?: 'abridged' | 'unabridged';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  timestamp: number;
  updatedAt?: number;
  chapterTitle: string;
  sceneTitle: string;
  previewText: string;
  note?: string;
  tags?: string[];
  uid?: string;
}

export interface Highlight {
  id: string;
  novelId: string;
  version?: 'abridged' | 'unabridged';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  timestamp: number;
  updatedAt?: number;
  chapterTitle: string;
  sceneTitle: string;
  text: string;
  aiInsight?: string;
  source: 'reading' | 'companion';
  color?: string;
  note?: string;
  tags?: string[];
  uid?: string;
}

export function normalizeAnnotationNote(note?: string): string | undefined {
  if (typeof note !== 'string') return undefined;
  const trimmed = note.trim().slice(0, 2000);
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeAnnotationTags(tags?: string[]): string[] | undefined {
  if (!Array.isArray(tags)) return undefined;
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/^#+/, '').trim().slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(tag);
    if (cleaned.length >= 10) break;
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  contextLabel?: string;
}

export interface BookChatSession {
  id: string;
  novelId: string;
  uid?: string;
  title: string;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  contextExcerpt?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let activeCacheUid: string | null = null;

export function setActiveUserCacheScope(uid: string | null): void {
  activeCacheUid = uid || null;
}

export function getActiveUserCacheScope(): string | null {
  return activeCacheUid;
}

function matchesUserScope(itemUid: string | undefined, scopeUid: string | null): boolean {
  if (scopeUid) {
    return itemUid === scopeUid;
  }
  return !itemUid;
}

/**
 * Removes cached signed-in user records (bookmarks, highlights, companion chats)
 * from IndexedDB in a single atomic transaction (used on sign-out or account switch).
 */
export async function clearSignedInUserCache(targetUid?: string): Promise<void> {
  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const storeNames = [STORES.BOOKMARKS, STORES.HIGHLIGHTS, STORES.CHATS];
      const transaction = db_idb.transaction(storeNames, 'readwrite');
      for (const storeName of storeNames) {
        const store = transaction.objectStore(storeName);
        const req = store.openCursor();
        req.onsuccess = (event: any) => {
          const cursor = event.target.result;
          if (!cursor) return;
          const val = cursor.value as { uid?: string } | undefined;
          const recordUid = val?.uid;
          const shouldDelete = targetUid
            ? recordUid === targetUid
            : Boolean(recordUid);
          if (shouldDelete) {
            store.delete(cursor.key);
          }
          cursor.continue();
        };
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (e) {
    console.error('Error clearing signed-in user cache:', e);
  }
}

function openDB(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: any) => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.SPRITES)) {
        db.createObjectStore(STORES.SPRITES);
      }
      if (!db.objectStoreNames.contains(STORES.AUDIO)) {
        db.createObjectStore(STORES.AUDIO);
      }
      if (!db.objectStoreNames.contains(STORES.BOOKMARKS)) {
        const store = db.createObjectStore(STORES.BOOKMARKS, { keyPath: 'id' });
        store.createIndex('novelId', 'novelId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.BACKGROUNDS)) {
        db.createObjectStore(STORES.BACKGROUNDS);
      }
      if (!db.objectStoreNames.contains(STORES.VIDEOS)) {
        db.createObjectStore(STORES.VIDEOS);
      }
      if (!db.objectStoreNames.contains(STORES.HIGHLIGHTS)) {
        const store = db.createObjectStore(STORES.HIGHLIGHTS, { keyPath: 'id' });
        store.createIndex('novelId', 'novelId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.CHATS)) {
        const store = db.createObjectStore(STORES.CHATS, { keyPath: 'id' });
        store.createIndex('novelId', 'novelId', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error);
    };
  });
  return cachedDbPromise;
}

function getCacheKeyVariants(key: string): string[] {
  const variants = new Set<string>([key]);
  if (!key || key.startsWith('blob:') || key.startsWith('data:')) {
    return Array.from(variants);
  }
  if (key.startsWith('/') || key.startsWith('http://') || key.startsWith('https://')) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
      const parsed = new URL(key, origin);
      parsed.searchParams.delete('t');
      parsed.searchParams.delete('v');
      parsed.searchParams.delete('assetVersion');
      const fullClean = parsed.toString();
      const relClean = `${parsed.pathname}${parsed.search}`;
      variants.add(fullClean);
      variants.add(relClean);
      const parsedRaw = new URL(key, origin);
      variants.add(parsedRaw.toString());
      variants.add(`${parsedRaw.pathname}${parsedRaw.search}`);
    } catch {
      const stripped = key.split('&t=')[0].split('&v=')[0].split('?t=')[0].split('?v=')[0];
      variants.add(stripped);
    }
  }
  return Array.from(variants);
}

export async function getFromCache(store: 'sprites' | 'audio' | 'backgrounds' | 'videos', key: string): Promise<any> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const request = transaction.objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error('Cache read error:', e);
    return null;
  }
}

export async function saveToCache(store: 'sprites' | 'audio' | 'backgrounds' | 'videos', key: string, value: any): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const request = transaction.objectStore(store).put(value, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error('Cache write error:', e);
  }
}

export async function deleteFromCache(store: 'sprites' | 'audio' | 'backgrounds' | 'videos', key: string): Promise<void> {
  try {
    const db = await openDB();
    const variants = getCacheKeyVariants(key);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      variants.forEach((variantKey) => {
        objectStore.delete(variantKey);
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (e) {
    console.error('Cache delete error:', e);
  }
}


export async function getSpriteHistory(charId: string): Promise<string[]> {
  const data = await getFromCache('sprites', `${charId}:history`);
  return data ? JSON.parse(data) : [];
}

export async function saveSpriteHistory(charId: string, history: string[]): Promise<void> {
  await saveToCache('sprites', `${charId}:history`, JSON.stringify(history));
}

export async function getBookmarks(novelId?: string, uid?: string | null): Promise<Bookmark[]> {
  try {
    const scopeUid = uid !== undefined ? uid : activeCacheUid;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORES.BOOKMARKS, 'readonly');
      const store = transaction.objectStore(STORES.BOOKMARKS);
      let request;
      if (novelId) {
        const index = store.index('novelId');
        request = index.getAll(novelId);
      } else {
        request = store.getAll();
      }
      request.onsuccess = () => {
        const raw: Bookmark[] = request.result || [];
        const results = raw.filter((item) => matchesUserScope(item.uid, scopeUid));
        results.sort((a, b) => b.timestamp - a.timestamp);
        resolve(results);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error('Bookmark read error:', e);
    return [];
  }
}

export async function saveBookmark(bookmark: Bookmark, uid?: string): Promise<Bookmark> {
  const effectiveUid = uid ?? activeCacheUid ?? undefined;
  const cleanNote = normalizeAnnotationNote(bookmark.note);
  const cleanTags = normalizeAnnotationTags(bookmark.tags);
  const sanitizedBookmark: Bookmark = {
    id: bookmark.id,
    novelId: bookmark.novelId,
    ...(bookmark.version === 'abridged' || bookmark.version === 'unabridged'
      ? { version: bookmark.version }
      : {}),
    chapterIndex: bookmark.chapterIndex,
    sceneIndex: bookmark.sceneIndex,
    dialogueIndex: bookmark.dialogueIndex,
    timestamp: bookmark.timestamp,
    chapterTitle: (bookmark.chapterTitle || '').slice(0, 190),
    sceneTitle: (bookmark.sceneTitle || '').slice(0, 190),
    previewText: (bookmark.previewText || '').slice(0, 490),
    ...(bookmark.updatedAt !== undefined ? { updatedAt: bookmark.updatedAt } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    ...(cleanTags ? { tags: cleanTags } : {}),
    ...(effectiveUid || bookmark.uid ? { uid: effectiveUid || bookmark.uid } : {}),
  };

  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.BOOKMARKS, 'readwrite');
      const request = transaction.objectStore(STORES.BOOKMARKS).put(sanitizedBookmark);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (uid && isOnline()) {
      const op = beginCloudSyncOperation(uid, 'bookmarks');
      try {
        const res = await withSyncTimeout(
          apiFetch(`/api/user/bookmarks/${encodeURIComponent(sanitizedBookmark.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...sanitizedBookmark, uid }),
          }),
          'Bookmark save',
        );
        if (!res.ok) {
          throw new Error(`Bookmark save failed (${res.status})`);
        }
        op.succeed('push');
      } catch (error) {
        op.fail('Could not save bookmark to cloud');
        console.warn('Bookmark cloud save failed:', error);
      } finally {
        op.cancel();
      }
    }
  } catch (e) {
    console.error('Bookmark write error:', e);
  }
  return sanitizedBookmark;
}

export async function deleteBookmark(id: string, _novelId: string, uid?: string): Promise<void> {
  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.BOOKMARKS, 'readwrite');
      const request = transaction.objectStore(STORES.BOOKMARKS).delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (uid && isOnline()) {
      const op = beginCloudSyncOperation(uid, 'bookmarks');
      try {
        const res = await withSyncTimeout(
          apiFetch(`/api/user/bookmarks/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          }),
          'Bookmark delete',
        );
        if (!res.ok) {
          throw new Error(`Bookmark delete failed (${res.status})`);
        }
        op.succeed('push');
      } catch (error) {
        op.fail('Could not delete cloud bookmark');
        console.warn('Bookmark cloud delete failed:', error);
      } finally {
        op.cancel();
      }
    }
  } catch (e) {
    console.error('Bookmark delete error:', e);
  }
}

export async function syncBookmarksFromCloud(
  uid: string,
  novelId: string,
  options?: { trackStatus?: boolean; onSyncOutcome?: (succeeded: boolean) => void },
): Promise<Bookmark[]> {
  if (!isOnline()) return getBookmarks(novelId, uid);
  const op = options?.trackStatus === false ? null : beginCloudSyncOperation(uid, 'bookmarks');
  try {
    const res = await withSyncTimeout(
      apiFetch(`/api/user/bookmarks?novelId=${encodeURIComponent(novelId)}`, {
        method: 'GET',
      }),
      'Bookmark sync',
    );
    if (!res.ok) {
      throw new Error(`Bookmark sync failed (${res.status})`);
    }
    const data = await res.json();
    const cloudBookmarks: Bookmark[] = Array.isArray(data?.bookmarks)
      ? data.bookmarks.map((item: Bookmark) => ({ ...item, uid }))
      : [];

    const localBookmarks = await getBookmarks(novelId, uid);
    const mergedMap = new Map<string, Bookmark>();
    for (const lb of localBookmarks) {
      mergedMap.set(lb.id, lb);
    }

    const db_idb = await openDB();
    const transaction = db_idb.transaction(STORES.BOOKMARKS, 'readwrite');
    const store = transaction.objectStore(STORES.BOOKMARKS);

    for (const cb of cloudBookmarks) {
      const existing = mergedMap.get(cb.id);
      const cloudTime = cb.updatedAt ?? cb.timestamp;
      const localTime = existing ? (existing.updatedAt ?? existing.timestamp) : -1;
      if (!existing || cloudTime > localTime || existing.uid !== uid) {
        store.put(cb);
        mergedMap.set(cb.id, cb);
      }
    }

    op?.succeed('pull');
    options?.onSyncOutcome?.(true);
    return Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    op?.fail('Could not sync bookmarks from cloud');
    options?.onSyncOutcome?.(false);
    if (isTransientSyncError(error)) {
      console.warn(`Bookmark sync skipped for ${novelId}:`, error instanceof Error ? error.message : String(error));
    } else {
      console.warn(`Bookmark sync failed for ${novelId}:`, error);
    }
    return getBookmarks(novelId, uid);
  } finally {
    op?.cancel();
  }
}

export async function getHighlights(novelId?: string, uid?: string | null): Promise<Highlight[]> {
  try {
    const scopeUid = uid !== undefined ? uid : activeCacheUid;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORES.HIGHLIGHTS, 'readonly');
      const store = transaction.objectStore(STORES.HIGHLIGHTS);
      let request;
      if (novelId) {
        const index = store.index('novelId');
        request = index.getAll(novelId);
      } else {
        request = store.getAll();
      }
      request.onsuccess = () => {
        const raw: Highlight[] = request.result || [];
        const results = raw.filter((item) => matchesUserScope(item.uid, scopeUid));
        // Sort newest first
        results.sort((a, b) => b.timestamp - a.timestamp);
        resolve(results);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error('Highlight read error:', e);
    return [];
  }
}

export async function saveHighlight(highlight: Highlight, uid?: string): Promise<Highlight> {
  const effectiveUid = uid ?? activeCacheUid ?? undefined;
  const cleanNote = normalizeAnnotationNote(highlight.note);
  const cleanTags = normalizeAnnotationTags(highlight.tags);
  const sanitizedHighlight: Highlight = {
    id: highlight.id,
    novelId: highlight.novelId,
    ...(highlight.version === 'abridged' || highlight.version === 'unabridged'
      ? { version: highlight.version }
      : {}),
    chapterIndex: highlight.chapterIndex,
    sceneIndex: highlight.sceneIndex,
    dialogueIndex: highlight.dialogueIndex,
    timestamp: highlight.timestamp,
    chapterTitle: (highlight.chapterTitle || '').slice(0, 190),
    sceneTitle: (highlight.sceneTitle || '').slice(0, 190),
    text: (highlight.text || '').slice(0, 4900),
    source: highlight.source,
    ...(highlight.updatedAt !== undefined ? { updatedAt: highlight.updatedAt } : {}),
    ...(highlight.aiInsight ? { aiInsight: highlight.aiInsight.slice(0, 9900) } : {}),
    ...(highlight.color ? { color: highlight.color.slice(0, 48) } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    ...(cleanTags ? { tags: cleanTags } : {}),
    ...(effectiveUid || highlight.uid ? { uid: effectiveUid || highlight.uid } : {}),
  };

  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.HIGHLIGHTS, 'readwrite');
      const request = transaction.objectStore(STORES.HIGHLIGHTS).put(sanitizedHighlight);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (uid && isOnline()) {
      const op = beginCloudSyncOperation(uid, 'highlights');
      try {
        const res = await withSyncTimeout(
          apiFetch(`/api/user/highlights/${encodeURIComponent(sanitizedHighlight.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...sanitizedHighlight, uid }),
          }),
          'Highlight save',
        );
        if (!res.ok) {
          throw new Error(`Highlight save failed (${res.status})`);
        }
        op.succeed('push');
      } catch (error) {
        op.fail('Could not save highlight to cloud');
        console.warn('Highlight cloud save failed:', error);
      } finally {
        op.cancel();
      }
    }
  } catch (e) {
    console.error('Highlight write error:', e);
  }
  return sanitizedHighlight;
}

export async function deleteHighlight(id: string, _novelId: string, uid?: string): Promise<void> {
  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.HIGHLIGHTS, 'readwrite');
      const request = transaction.objectStore(STORES.HIGHLIGHTS).delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (uid && isOnline()) {
      const op = beginCloudSyncOperation(uid, 'highlights');
      try {
        const res = await withSyncTimeout(
          apiFetch(`/api/user/highlights/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          }),
          'Highlight delete',
        );
        if (!res.ok) {
          throw new Error(`Highlight delete failed (${res.status})`);
        }
        op.succeed('push');
      } catch (error) {
        op.fail('Could not delete cloud highlight');
        console.warn('Highlight cloud delete failed:', error);
      } finally {
        op.cancel();
      }
    }
  } catch (e) {
    console.error('Highlight delete error:', e);
  }
}

export async function syncHighlightsFromCloud(
  uid: string,
  novelId: string,
  options?: { trackStatus?: boolean; onSyncOutcome?: (succeeded: boolean) => void },
): Promise<Highlight[]> {
  if (!isOnline()) return getHighlights(novelId, uid);
  const op = options?.trackStatus === false ? null : beginCloudSyncOperation(uid, 'highlights');
  try {
    const res = await withSyncTimeout(
      apiFetch(`/api/user/highlights?novelId=${encodeURIComponent(novelId)}`, {
        method: 'GET',
      }),
      'Highlight sync',
    );
    if (!res.ok) {
      throw new Error(`Highlight sync failed (${res.status})`);
    }
    const data = await res.json();
    const cloudHighlights: Highlight[] = Array.isArray(data?.highlights)
      ? data.highlights.map((item: Highlight) => ({ ...item, uid }))
      : [];

    const localHighlights = await getHighlights(novelId, uid);
    const mergedMap = new Map<string, Highlight>();
    for (const lh of localHighlights) {
      mergedMap.set(lh.id, lh);
    }

    const db_idb = await openDB();
    const transaction = db_idb.transaction(STORES.HIGHLIGHTS, 'readwrite');
    const store = transaction.objectStore(STORES.HIGHLIGHTS);

    for (const ch of cloudHighlights) {
      const existing = mergedMap.get(ch.id);
      const cloudTime = ch.updatedAt ?? ch.timestamp;
      const localTime = existing ? (existing.updatedAt ?? existing.timestamp) : -1;
      if (!existing || cloudTime > localTime || existing.uid !== uid) {
        store.put(ch);
        mergedMap.set(ch.id, ch);
      }
    }

    op?.succeed('pull');
    options?.onSyncOutcome?.(true);
    return Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    op?.fail('Could not sync highlights from cloud');
    options?.onSyncOutcome?.(false);
    if (isTransientSyncError(error)) {
      console.warn(`Highlight sync skipped for ${novelId}:`, error instanceof Error ? error.message : String(error));
    } else {
      console.warn(`Highlight sync failed for ${novelId}:`, error);
    }
    return getHighlights(novelId, uid);
  } finally {
    op?.cancel();
  }
}

const inFlightAnnotationsSyncByUser = new Map<
  string,
  Promise<{ bookmarks: Bookmark[]; highlights: Highlight[] }>
>();

export async function syncAllBookmarksAndHighlightsFromCloud(
  uid: string,
  _novelIds: string[],
): Promise<{ bookmarks: Bookmark[]; highlights: Highlight[] }> {
  const existingPromise = inFlightAnnotationsSyncByUser.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    if (isOnline()) {
      const bookmarksOp = beginCloudSyncOperation(uid, 'bookmarks');
      const highlightsOp = beginCloudSyncOperation(uid, 'highlights');
      try {
        const res = await withSyncTimeout(
          apiFetch('/api/user/annotations', { method: 'GET' }),
          'Annotations sync',
        );
        if (!res.ok) {
          throw new Error(`Annotations sync failed (${res.status})`);
        }
        const data = await res.json();
        const cloudBookmarks: Bookmark[] = Array.isArray(data?.bookmarks)
          ? data.bookmarks.map((item: Bookmark) => ({ ...item, uid }))
          : [];
        const cloudHighlights: Highlight[] = Array.isArray(data?.highlights)
          ? data.highlights.map((item: Highlight) => ({ ...item, uid }))
          : [];
        const cloudChats: BookChatSession[] = Array.isArray(data?.chats)
          ? data.chats.map((item: BookChatSession) => ({ ...item, uid }))
          : [];

        const [localBookmarks, localHighlights, localChats] = await Promise.all([
          getBookmarks(undefined, uid),
          getHighlights(undefined, uid),
          getBookChats(undefined, uid),
        ]);

        const localBmMap = new Map(localBookmarks.map((b) => [b.id, b]));
        const localHlMap = new Map(localHighlights.map((h) => [h.id, h]));
        const localChatMap = new Map(localChats.map((c) => [c.id, c]));

        const db_idb = await openDB();
        await new Promise<void>((resolve, reject) => {
          const tx = db_idb.transaction(
            [STORES.BOOKMARKS, STORES.HIGHLIGHTS, STORES.CHATS],
            'readwrite',
          );
          const bmStore = tx.objectStore(STORES.BOOKMARKS);
          const hlStore = tx.objectStore(STORES.HIGHLIGHTS);
          const chatStore = tx.objectStore(STORES.CHATS);

          for (const cb of cloudBookmarks) {
            const existing = localBmMap.get(cb.id);
            const cloudTime = cb.updatedAt ?? cb.timestamp;
            const localTime = existing ? (existing.updatedAt ?? existing.timestamp) : -1;
            if (!existing || cloudTime > localTime || existing.uid !== uid) {
              bmStore.put(cb);
            }
          }
          for (const ch of cloudHighlights) {
            const existing = localHlMap.get(ch.id);
            const cloudTime = ch.updatedAt ?? ch.timestamp;
            const localTime = existing ? (existing.updatedAt ?? existing.timestamp) : -1;
            if (!existing || cloudTime > localTime || existing.uid !== uid) {
              hlStore.put(ch);
            }
          }
          for (const cc of cloudChats) {
            const existing = localChatMap.get(cc.id);
            if (!existing || cc.updatedAt > existing.updatedAt || existing.uid !== uid) {
              chatStore.put(cc);
            }
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });

        bookmarksOp.succeed('pull');
        highlightsOp.succeed('pull');
      } catch (error) {
        bookmarksOp.fail('Could not sync bookmarks from cloud');
        highlightsOp.fail('Could not sync highlights from cloud');
        console.warn('Bulk annotations sync failed:', error);
      } finally {
        bookmarksOp.cancel();
        highlightsOp.cancel();
      }
    }

    const [bookmarks, highlights] = await Promise.all([
      getBookmarks(undefined, uid),
      getHighlights(undefined, uid),
    ]);
    return { bookmarks, highlights };
  })();

  inFlightAnnotationsSyncByUser.set(uid, run);
  try {
    return await run;
  } finally {
    if (inFlightAnnotationsSyncByUser.get(uid) === run) {
      inFlightAnnotationsSyncByUser.delete(uid);
    }
  }
}

export async function getBookChats(novelId?: string, uid?: string | null): Promise<BookChatSession[]> {
  try {
    const scopeUid = uid !== undefined ? uid : activeCacheUid;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORES.CHATS, 'readonly');
      const store = transaction.objectStore(STORES.CHATS);
      let request;
      if (novelId) {
        const index = store.index('novelId');
        request = index.getAll(novelId);
      } else {
        request = store.getAll();
      }
      request.onsuccess = () => {
        const raw: BookChatSession[] = request.result || [];
        const results = raw.filter((item) => matchesUserScope(item.uid, scopeUid));
        results.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(results);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error('Book chat read error:', e);
    return [];
  }
}

export async function saveBookChat(session: BookChatSession, uid?: string): Promise<void> {
  const effectiveUid = uid ?? activeCacheUid ?? undefined;
  const sessionToStore: BookChatSession =
    effectiveUid || session.uid
      ? { ...session, uid: effectiveUid || session.uid }
      : session;

  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.CHATS, 'readwrite');
      const request = transaction.objectStore(STORES.CHATS).put(sessionToStore);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (effectiveUid && isOnline()) {
      const cloudPayload: Record<string, any> = {
        id: sessionToStore.id,
        novelId: sessionToStore.novelId,
        uid: effectiveUid,
        title: sessionToStore.title.slice(0, 240),
        chapterIndex: sessionToStore.chapterIndex,
        sceneIndex: sessionToStore.sceneIndex,
        dialogueIndex: sessionToStore.dialogueIndex,
        chapterTitle: (sessionToStore.chapterTitle || '').slice(0, 240),
        sceneTitle: (sessionToStore.sceneTitle || '').slice(0, 240),
        messages: sessionToStore.messages.slice(-100).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          timestamp: m.timestamp,
          ...(m.contextLabel ? { contextLabel: m.contextLabel } : {})
        })),
        createdAt: sessionToStore.createdAt,
        updatedAt: sessionToStore.updatedAt,
      };
      if (sessionToStore.contextExcerpt) {
        cloudPayload.contextExcerpt = sessionToStore.contextExcerpt.slice(0, 1900);
      }

      try {
        await apiFetch(`/api/user/chats/${encodeURIComponent(sessionToStore.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cloudPayload),
        });
      } catch (error) {
        console.warn('Book chat cloud save failed:', error);
      }
    }
  } catch (e) {
    console.error('Book chat write error:', e);
  }
}

export async function deleteBookChat(id: string, _novelId: string, uid?: string): Promise<void> {
  const effectiveUid = uid ?? activeCacheUid ?? undefined;
  try {
    const db_idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db_idb.transaction(STORES.CHATS, 'readwrite');
      const request = transaction.objectStore(STORES.CHATS).delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    if (effectiveUid && isOnline()) {
      try {
        await apiFetch(`/api/user/chats/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      } catch (error) {
        console.warn('Book chat cloud delete failed:', error);
      }
    }
  } catch (e) {
    console.error('Book chat delete error:', e);
  }
}

export async function syncBookChatsFromCloud(uid: string, novelId: string): Promise<BookChatSession[]> {
  if (!isOnline()) return getBookChats(novelId, uid);
  try {
    const res = await withSyncTimeout(
      apiFetch(`/api/user/chats?novelId=${encodeURIComponent(novelId)}`, {
        method: 'GET',
      }),
      'Book chat sync',
    );
    if (!res.ok) {
      throw new Error(`Book chat sync failed (${res.status})`);
    }
    const data = await res.json();
    const cloudChats: BookChatSession[] = Array.isArray(data?.chats)
      ? data.chats.map((item: BookChatSession) => ({ ...item, uid }))
      : [];

    const localChats = await getBookChats(novelId, uid);
    const mergedMap = new Map<string, BookChatSession>();
    for (const lc of localChats) {
      mergedMap.set(lc.id, lc);
    }

    const db_idb = await openDB();
    const transaction = db_idb.transaction(STORES.CHATS, 'readwrite');
    const store = transaction.objectStore(STORES.CHATS);

    for (const cc of cloudChats) {
      const existing = mergedMap.get(cc.id);
      if (!existing || cc.updatedAt > existing.updatedAt || existing.uid !== uid) {
        store.put(cc);
        mergedMap.set(cc.id, cc);
      }
    }

    return Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    if (isTransientSyncError(error)) {
      console.warn(`Book chat sync skipped for ${novelId}:`, error instanceof Error ? error.message : String(error));
    } else {
      console.warn(`Book chat sync failed for ${novelId}:`, error);
    }
    return getBookChats(novelId, uid);
  }
}

export async function clearStore(store: 'sprites' | 'audio' | 'backgrounds'): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const request = transaction.objectStore(store).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error(`Error clearing ${store}:`, e);
  }
}

export async function clearNovelFromCache(novelId: string): Promise<void> {
  try {
    const db = await openDB();
    const stores: ('sprites' | 'audio' | 'backgrounds')[] = ['sprites', 'audio', 'backgrounds'];
    
    for (const storeName of stores) {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.openCursor();
        
        request.onsuccess = (event: any) => {
          const cursor = event.target.result;
          if (cursor) {
            const key = cursor.key.toString();
            // Check if key starts with novelId: or involves the novelId in some way.
            // For audio and backgrounds, we use novelId in path usually.
            if (key.includes(novelId) || key.startsWith(`${novelId}:`)) {
              store.delete(cursor.key);
            }
            cursor.continue();
          } else {
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    }
  } catch (e) {
    console.error(`Error clearing novel ${novelId} from cache:`, e);
  }
}

export async function getAllFromStore(store: 'sprites' | 'audio'): Promise<Record<string, string>> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.openCursor();
      const results: Record<string, string> = {};

      request.onsuccess = (event: any) => {
        const cursor = event.target.result;
        if (cursor) {
          results[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.error(`Error getting all from ${store}:`, e);
    return {};
  }
}
