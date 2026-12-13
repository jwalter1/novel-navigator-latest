import type { User } from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';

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

export function formatUserLabel(
  user: Pick<RegisteredUserProfile, 'displayName' | 'email' | 'uid'>,
): string {
  const name = user.displayName?.trim();
  const email = user.email?.trim();
  if (name && email && name.toLowerCase() !== email.toLowerCase()) {
    return `${name} (${email})`;
  }
  return name || email || user.uid;
}

/**
 * Creates or updates the signed-in user's profile in Neon `users` table
 * and returns whether legacy Firestore migration has already completed for this user.
 */
export async function upsertCurrentUserProfile(
  user: User,
): Promise<{ firestoreMigrated: boolean }> {
  if (!user?.uid || !user.email) return { firestoreMigrated: false };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { firestoreMigrated: false };
  }

  try {
    const payload: Record<string, string> = {
      email: user.email.trim(),
    };
    const cleanName = user.displayName?.trim();
    if (cleanName && cleanName.length < 100) {
      payload.displayName = cleanName;
    }
    const cleanPhoto = user.photoURL?.trim();
    if (cleanPhoto && cleanPhoto.length < 1000) {
      payload.photoURL = cleanPhoto;
    }

    const res = await apiFetch('/api/user/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { firestoreMigrated: false };
    }
    const data = await res.json().catch(() => null);
    return { firestoreMigrated: Boolean(data?.firestoreMigrated) };
  } catch {
    // Non-fatal: do not crash app startup if profile sync fails
    return { firestoreMigrated: false };
  }
}

/**
 * Admin-only listing of registered users from Neon `users` table.
 */
export async function listRegisteredUsers(): Promise<RegisteredUserProfile[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];

  try {
    const res = await apiFetch('/api/admin/users', { method: 'GET' });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const rawUsers = Array.isArray(data?.users) ? data.users : [];
    const users: RegisteredUserProfile[] = [];

    for (const item of rawUsers) {
      if (!item || typeof item !== 'object') continue;
      const uid = typeof item.uid === 'string' ? item.uid.trim() : '';
      const email = typeof item.email === 'string' ? item.email.trim() : '';
      if (!uid || !email) continue;
      users.push({
        uid,
        email,
        displayName:
          typeof item.displayName === 'string' && item.displayName.trim()
            ? item.displayName.trim()
            : undefined,
        photoURL:
          typeof item.photoURL === 'string' && item.photoURL.trim()
            ? item.photoURL.trim()
            : undefined,
        role:
          typeof item.role === 'string' && item.role.trim()
            ? item.role.trim()
            : undefined,
        createdAt:
          typeof item.createdAt === 'string' && item.createdAt
            ? item.createdAt
            : undefined,
        updatedAt:
          typeof item.updatedAt === 'string' && item.updatedAt
            ? item.updatedAt
            : '',
      });
    }

    users.sort((a, b) => {
      const aTime = Date.parse(a.createdAt || a.updatedAt || '') || 0;
      const bTime = Date.parse(b.createdAt || b.updatedAt || '') || 0;
      return bTime - aTime || a.email.localeCompare(b.email);
    });

    return users;
  } catch {
    return [];
  }
}
