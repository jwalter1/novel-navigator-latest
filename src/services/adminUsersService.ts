import {
  db,
  doc,
  getDoc,
  setDoc,
  collection,
  getDocs,
  handleFirestoreError,
  OperationType,
  isFirestoreQuotaExceeded,
  type User,
} from '../firebase';

export const ADMIN_EMAIL = 'jwalter1@gmail.com';
const MAX_SEEN_USER_IDS = 500;

export interface RegisteredUserProfile {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  role?: string;
  createdAt?: string;
  updatedAt: string;
}

export function isAdminUser(
  user?: Pick<User, 'email' | 'emailVerified'> | null,
): boolean {
  if (!user?.email) return false;
  return (
    user.email.trim().toLowerCase() === ADMIN_EMAIL &&
    user.emailVerified === true
  );
}

export function sanitizeAdminSeenUserIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0 && trimmed.length <= 128) {
        seen.add(trimmed);
        if (seen.size >= MAX_SEEN_USER_IDS) break;
      }
    }
  }
  return Array.from(seen);
}

function getAdminSeenStorageKey(adminUid: string): string {
  return `admin_seen_user_ids_v1_${adminUid}`;
}

export function loadAdminSeenUserIdsLocal(adminUid?: string | null): string[] {
  if (!adminUid) return [];
  try {
    const raw = localStorage.getItem(getAdminSeenStorageKey(adminUid));
    if (!raw) return [];
    return sanitizeAdminSeenUserIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveAdminSeenUserIdsLocal(
  adminUid: string,
  ids: string[],
): void {
  if (!adminUid) return;
  try {
    const sanitized = sanitizeAdminSeenUserIds(ids);
    localStorage.setItem(
      getAdminSeenStorageKey(adminUid),
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage errors
  }
}

export function formatUserLabel(user: Pick<RegisteredUserProfile, 'displayName' | 'email' | 'uid'>): string {
  const name = user.displayName?.trim();
  const email = user.email?.trim();
  if (name && email && name.toLowerCase() !== email.toLowerCase()) {
    return `${name} (${email})`;
  }
  return name || email || user.uid;
}

/**
 * Creates or updates the signed-in user's profile in `users/{uid}` so
 * every authenticated visitor is registered immediately upon sign-in,
 * preserving `createdAt` on first write and omitting null/empty fields.
 */
export async function upsertCurrentUserProfile(user: User): Promise<void> {
  if (!user?.uid || !user.email || isFirestoreQuotaExceeded) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, userPath);
  const nowIso = new Date().toISOString();

  try {
    let existingCreatedAt: string | undefined;
    try {
      const existingSnap = await getDoc(userRef);
      if (existingSnap.exists()) {
        const data = existingSnap.data();
        if (typeof data?.createdAt === 'string' && data.createdAt.length > 0) {
          existingCreatedAt = data.createdAt;
        }
      }
    } catch {
      // Proceed with merge write if initial read fails transiently
    }

    const payload: Record<string, string> = {
      uid: user.uid,
      email: user.email.trim(),
      updatedAt: nowIso,
    };

    if (!existingCreatedAt) {
      payload.createdAt = nowIso;
    }

    const cleanName = user.displayName?.trim();
    if (cleanName && cleanName.length < 100) {
      payload.displayName = cleanName;
    }

    const cleanPhoto = user.photoURL?.trim();
    if (cleanPhoto && cleanPhoto.length < 1000) {
      payload.photoURL = cleanPhoto;
    }

    await setDoc(userRef, payload, { merge: true });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    } catch {
      // Non-fatal: do not crash app startup if profile sync fails
    }
  }
}

/**
 * Admin-only listing of registered users from `users` collection.
 * Enforced in Firestore rules via `isAdmin()`.
 * Uses `getDocs` (never `onSnapshot`) for Firestore v12 stream stability.
 */
export async function listRegisteredUsers(): Promise<RegisteredUserProfile[]> {
  if (isFirestoreQuotaExceeded) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];

  const path = 'users';
  try {
    const snap = await getDocs(collection(db, path));
    const users: RegisteredUserProfile[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const uid =
        typeof data?.uid === 'string' && data.uid.trim().length > 0
          ? data.uid.trim()
          : docSnap.id;
      const email =
        typeof data?.email === 'string' ? data.email.trim() : '';
      if (!uid || !email) return;

      const updatedAt =
        typeof data?.updatedAt === 'string' && data.updatedAt.length > 0
          ? data.updatedAt
          : '';
      const createdAt =
        typeof data?.createdAt === 'string' && data.createdAt.length > 0
          ? data.createdAt
          : undefined;
      const displayName =
        typeof data?.displayName === 'string' && data.displayName.trim().length > 0
          ? data.displayName.trim()
          : undefined;
      const photoURL =
        typeof data?.photoURL === 'string' && data.photoURL.trim().length > 0
          ? data.photoURL.trim()
          : undefined;
      const role =
        typeof data?.role === 'string' && data.role.trim().length > 0
          ? data.role.trim()
          : undefined;

      users.push({
        uid,
        email,
        displayName,
        photoURL,
        role,
        createdAt,
        updatedAt,
      });
    });

    users.sort((a, b) => {
      const aTime = Date.parse(a.createdAt || a.updatedAt || '') || 0;
      const bTime = Date.parse(b.createdAt || b.updatedAt || '') || 0;
      return bTime - aTime || a.email.localeCompare(b.email);
    });

    return users;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      // Return empty array gracefully if permission denied or transient failure
    }
    return [];
  }
}
