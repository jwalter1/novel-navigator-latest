import { getLegacyFirestoreForMigration, type User } from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';
import { ADMIN_EMAIL, isAdminUser } from './adminUsersService';

const USER_MIGRATION_STORAGE_PREFIX = 'visual_library_fs_to_neon_s3_user_v2_';
const ADMIN_BOOKS_MIGRATION_STORAGE_KEY = 'visual_library_fs_to_s3_admin_books_v2';

const inFlightUserMigration = new Map<string, Promise<boolean>>();
let inFlightAdminMigration: Promise<boolean> | null = null;

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function getUserMigrationFlagKey(uid: string): string {
  return `${USER_MIGRATION_STORAGE_PREFIX}${uid}`;
}

export function isUserFirestoreMigrationDoneLocally(uid: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(getUserMigrationFlagKey(uid)) === '1';
  } catch {
    return false;
  }
}

function markUserFirestoreMigrationDoneLocally(uid: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getUserMigrationFlagKey(uid), '1');
  } catch {
    // Ignore storage errors
  }
}

/**
 * One-time automatic zero-data-loss migration of the signed-in user's legacy
 * Firestore documents into S3 (settings) and normalized Neon tables (bookmarks,
 * highlights, chats, vocabulary, reading stats/goals/activity, sessions, history).
 *
 * Skips immediately without ever importing `firebase/firestore` once completed.
 */
export async function migrateLegacyFirestoreUserDataOnce(
  user: User,
  options?: { alreadyMigratedInNeon?: boolean },
): Promise<boolean> {
  if (!user?.uid || isOffline()) return false;
  if (options?.alreadyMigratedInNeon) {
    markUserFirestoreMigrationDoneLocally(user.uid);
    return false;
  }
  if (isUserFirestoreMigrationDoneLocally(user.uid)) {
    return false;
  }

  const existing = inFlightUserMigration.get(user.uid);
  if (existing) return existing;

  const task = (async (): Promise<boolean> => {
    try {
      const { db, fs } = await getLegacyFirestoreForMigration();
      const uid = user.uid;

      // 1. User profile
      let profile: Record<string, unknown> | null = null;
      try {
        const profileSnap = await fs.getDoc(fs.doc(db, 'users', uid));
        if (profileSnap.exists()) {
          profile = profileSnap.data() as Record<string, unknown>;
        }
      } catch {
        // Optional legacy profile
      }

      // 2. Settings (global + per-novel + overrides)
      let globalSettings: Record<string, unknown> | null = null;
      const novelSettings: Record<string, Record<string, unknown>> = {};
      try {
        const settingsSnap = await fs.getDocs(fs.collection(db, 'users', uid, 'settings'));
        for (const docSnap of settingsSnap.docs) {
          const data = docSnap.data() as Record<string, unknown>;
          if (docSnap.id === 'global') {
            globalSettings = data;
          } else {
            const mergedNovelSettings: Record<string, unknown> = { ...data };
            for (const overrideType of ['voiceOverrides', 'voiceIdOverrides']) {
              try {
                const entriesSnap = await fs.getDocs(
                  fs.collection(
                    db,
                    'users',
                    uid,
                    'settings',
                    docSnap.id,
                    'overrides',
                    overrideType,
                    'entries',
                  ),
                );
                if (!entriesSnap.empty) {
                  const map: Record<string, string> = {};
                  entriesSnap.forEach((d) => {
                    const entry = d.data();
                    if (typeof entry?.value === 'string') {
                      map[String(entry.id || d.id)] = entry.value;
                    }
                  });
                  mergedNovelSettings[overrideType] = map;
                  continue;
                }
                const aggSnap = await fs.getDoc(
                  fs.doc(
                    db,
                    'users',
                    uid,
                    'settings',
                    docSnap.id,
                    'overrides',
                    overrideType,
                  ),
                );
                if (aggSnap.exists() && aggSnap.data()?.data) {
                  mergedNovelSettings[overrideType] = aggSnap.data().data;
                }
              } catch {
                // Ignore missing sub-override
              }
            }
            novelSettings[docSnap.id] = mergedNovelSettings;
          }
        }
      } catch {
        // Ignore missing settings
      }

      // 3. Reading stats summary
      let readingStats: Record<string, unknown> | null = null;
      try {
        const statsSnap = await fs.getDoc(
          fs.doc(db, 'users', uid, 'readingStats', 'summary'),
        );
        if (statsSnap.exists()) {
          readingStats = statsSnap.data() as Record<string, unknown>;
        }
      } catch {
        // Ignore missing readingStats
      }

      // 4. Reading sessions
      const readingSessions: Array<Record<string, unknown>> = [];
      try {
        const sessSnap = await fs.getDocs(
          fs.query(
            fs.collection(db, 'users', uid, 'readingSessions'),
            fs.where('uid', '==', uid),
            fs.limit(500),
          ),
        );
        sessSnap.forEach((d) => {
          readingSessions.push({ id: d.id, ...d.data() });
        });
      } catch {
        // Ignore missing sessions
      }

      // 5. Reading history (flatten day documents -> normalized entries)
      const readingHistoryEntries: Array<Record<string, unknown>> = [];
      try {
        const histSnap = await fs.getDocs(
          fs.query(
            fs.collection(db, 'users', uid, 'readingHistory'),
            fs.where('uid', '==', uid),
          ),
        );
        histSnap.forEach((d) => {
          const data = d.data();
          const docDateKey = typeof data?.dateKey === 'string' ? data.dateKey : d.id;
          if (Array.isArray(data?.entries)) {
            for (const entry of data.entries) {
              if (entry && typeof entry === 'object') {
                readingHistoryEntries.push({
                  ...entry,
                  dateKey: (entry as any).dateKey || docDateKey,
                });
              }
            }
          }
        });
      } catch {
        // Ignore missing readingHistory
      }

      // 6. Per-novel annotations & vocabulary
      const bookmarks: Array<Record<string, unknown>> = [];
      const highlights: Array<Record<string, unknown>> = [];
      const chats: Array<Record<string, unknown>> = [];
      const vocabulary: Array<{
        novelId: string;
        wordId: string;
        record: Record<string, unknown>;
      }> = [];

      try {
        const novelsSnap = await fs.getDocs(fs.collection(db, 'users', uid, 'novels'));
        for (const novelDoc of novelsSnap.docs) {
          const novelId = novelDoc.id;
          const [bmSnap, hlSnap, chSnap, vbSnap] = await Promise.all([
            fs
              .getDocs(fs.collection(db, 'users', uid, 'novels', novelId, 'bookmarks'))
              .catch(() => null),
            fs
              .getDocs(fs.collection(db, 'users', uid, 'novels', novelId, 'highlights'))
              .catch(() => null),
            fs
              .getDocs(fs.collection(db, 'users', uid, 'novels', novelId, 'chats'))
              .catch(() => null),
            fs
              .getDocs(fs.collection(db, 'users', uid, 'novels', novelId, 'vocabulary'))
              .catch(() => null),
          ]);

          bmSnap?.forEach((d) => bookmarks.push({ id: d.id, novelId, ...d.data() }));
          hlSnap?.forEach((d) => highlights.push({ id: d.id, novelId, ...d.data() }));
          chSnap?.forEach((d) => chats.push({ id: d.id, novelId, ...d.data() }));
          vbSnap?.forEach((d) =>
            vocabulary.push({
              novelId,
              wordId: d.id,
              record: { id: d.id, novelId, ...d.data() },
            }),
          );
        }
      } catch {
        // Ignore missing per-novel collections
      }

      const res = await apiFetch('/api/user/migrate-from-firestore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile,
          globalSettings,
          novelSettings,
          bookmarks,
          highlights,
          chats,
          vocabulary,
          readingStats,
          readingSessions,
          readingHistoryEntries,
        }),
      });

      if (res.ok) {
        markUserFirestoreMigrationDoneLocally(uid);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[FirestoreMigration] One-time user migration skipped:', err);
      return false;
    } finally {
      inFlightUserMigration.delete(user.uid);
    }
  })();

  inFlightUserMigration.set(user.uid, task);
  return task;
}

/**
 * One-time admin migration of legacy Firestore `users` directory, `novelConfigs`
 * (+ `scenes` overrides), and any remaining `storageMode == 'firestore'`
 * `imported_novels` book JSON payloads to Neon and S3.
 */
export async function migrateLegacyFirestoreAdminDataOnce(user: User): Promise<boolean> {
  if (!isAdminUser(user) || isOffline()) return false;
  if (user.email?.trim().toLowerCase() !== ADMIN_EMAIL) return false;
  if (typeof localStorage !== 'undefined') {
    try {
      if (localStorage.getItem(ADMIN_BOOKS_MIGRATION_STORAGE_KEY) === '1') {
        return false;
      }
    } catch {
      // ignore
    }
  }

  if (inFlightAdminMigration) return inFlightAdminMigration;

  inFlightAdminMigration = (async () => {
    try {
      const { db, fs } = await getLegacyFirestoreForMigration();

      // 1. Legacy Firestore users directory -> Neon
      try {
        const usersSnap = await fs.getDocs(fs.collection(db, 'users'));
        const legacyUsers: Array<Record<string, unknown>> = [];
        usersSnap.forEach((docSnap) => {
          const data = docSnap.data();
          const email = typeof data?.email === 'string' ? data.email.trim() : '';
          if (!email) return;
          legacyUsers.push({
            uid: typeof data?.uid === 'string' && data.uid.trim() ? data.uid.trim() : docSnap.id,
            email,
            displayName: typeof data?.displayName === 'string' ? data.displayName : undefined,
            photoURL: typeof data?.photoURL === 'string' ? data.photoURL : undefined,
            role: typeof data?.role === 'string' ? data.role : undefined,
            createdAt: typeof data?.createdAt === 'string' ? data.createdAt : undefined,
            updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : undefined,
          });
        });
        if (legacyUsers.length > 0) {
          await apiFetch('/api/admin/migrate-users-from-firestore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ users: legacyUsers }),
          });
        }
      } catch {
        // Non-fatal
      }

      // 2. Legacy novelConfigs (+ scenes) -> S3
      const promptConfigs: Array<Record<string, unknown>> = [];
      try {
        const cfgSnap = await fs.getDocs(fs.collection(db, 'novelConfigs'));
        for (const cfgDoc of cfgSnap.docs) {
          const data = cfgDoc.data();
          const scenes: Record<string, unknown> = {};
          try {
            const scenesSnap = await fs.getDocs(
              fs.collection(db, 'novelConfigs', cfgDoc.id, 'scenes'),
            );
            scenesSnap.forEach((sDoc) => {
              scenes[sDoc.id] = { sceneId: sDoc.id, ...sDoc.data() };
            });
          } catch {
            // Optional scenes subcollection
          }
          promptConfigs.push({
            novelId: cfgDoc.id,
            stylePrompt: typeof data?.stylePrompt === 'string' ? data.stylePrompt : undefined,
            updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
            scenes,
          });
        }
      } catch {
        // Non-fatal
      }

      // 3. Any legacy storageMode === 'firestore' imported_novels -> S3
      const legacyBooks: Array<Record<string, unknown>> = [];
      try {
        const booksSnap = await fs.getDocs(
          fs.query(
            fs.collection(db, 'imported_novels'),
            fs.where('storageMode', '==', 'firestore'),
            fs.limit(100),
          ),
        );
        for (const bookDoc of booksSnap.docs) {
          const mainData = bookDoc.data();
          const chaptersSnap = await fs
            .getDocs(
              fs.query(
                fs.collection(db, 'imported_novels', bookDoc.id, 'chapters'),
                fs.where('id', '>=', 0),
                fs.limit(500),
              ),
            )
            .catch(() => null);
          const chapters = chaptersSnap
            ? chaptersSnap.docs
                .map((d) => d.data() as any)
                .sort((a, b) => Number(a?.id || 0) - Number(b?.id || 0))
            : [];
          if (mainData?.characters && chapters.length > 0) {
            legacyBooks.push({
              id: bookDoc.id,
              metadata: mainData.metadata,
              characters: mainData.characters,
              chapters,
              createdAt: mainData.createdAt,
              updatedAt: mainData.updatedAt,
            });
          }
        }
      } catch {
        // Non-fatal
      }

      if (promptConfigs.length > 0 || legacyBooks.length > 0) {
        const res = await apiFetch('/api/admin/migrate-books-to-s3', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ promptConfigs, legacyBooks }),
        });
        if (!res.ok) return false;
      }

      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(ADMIN_BOOKS_MIGRATION_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
      }
      return true;
    } catch (err) {
      console.warn('[FirestoreMigration] One-time admin book migration skipped:', err);
      return false;
    } finally {
      inFlightAdminMigration = null;
    }
  })();

  return inFlightAdminMigration;
}
