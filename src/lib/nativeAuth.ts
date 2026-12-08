import {
  auth,
  db,
  googleProvider,
  appleProvider,
  yahooProvider,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  deleteUser,
  collection,
  doc,
  getDocs,
  deleteDoc,
  writeBatch,
  type User,
} from '../firebase';
import { isNativeApp } from './platform';

export type AuthProviderKind = 'apple' | 'google' | 'yahoo';

function isUserCancellationError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const message = String((error as { message?: unknown })?.message || '').toLowerCase();
  return (
    code.includes('popup-closed-by-user') ||
    code.includes('cancelled-popup-request') ||
    code.includes('web-context-cancelled') ||
    code.includes('user_canceled') ||
    message.includes('cancel') ||
    message.includes('dismissed') ||
    message.includes('error 1001') || // ASAuthorizationErrorCanceled (iOS)
    message.includes('error 1000') // ASAuthorizationErrorUnknown dismissal (iOS)
  );
}

function normalizeOAuthError(error: unknown): Error {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  if (code === 'auth/account-exists-with-different-credential') {
    return new Error(
      'An account already exists with this email using a different sign-in provider. Please sign in with the provider you originally used.',
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Signs in with Google using native iOS/Android Google Sign-In on Capacitor, or Firebase popup on web.
 * Always produces a signed-in Firebase JS SDK `User` so Firestore & API auth work identically.
 */
export async function signInWithGoogleAccount(): Promise<User | null> {
  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const result = await FirebaseAuthentication.signInWithGoogle();
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      if (!idToken && !accessToken) {
        throw new Error('Google Sign-In did not return a valid OAuth credential.');
      }
      const credential = GoogleAuthProvider.credential(idToken || null, accessToken || null);
      const userCredential = await signInWithCredential(auth, credential);
      return userCredential.user;
    }

    const userCredential = await signInWithPopup(auth, googleProvider);
    return userCredential.user;
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    const msg = String((error as { message?: unknown })?.message || '').toLowerCase();
    if (msg.includes('no credentials available') || msg.includes('nocredentialexception')) {
      throw new Error(
        'No Google account was found on this device. Please sign in to a Google account in Android Settings and try again.',
      );
    }
    throw error;
  }
}

/**
 * Signs in with Apple using native Sign in with Apple (`ASAuthorizationController` on iOS,
 * Firebase OAuth Custom Tab on Android), or Firebase OAuth popup on web.
 */
export async function signInWithAppleAccount(): Promise<User | null> {
  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const result = await FirebaseAuthentication.signInWithApple();
      const idToken = result.credential?.idToken;
      const rawNonce = result.credential?.nonce;
      if (!idToken) {
        throw new Error('Sign in with Apple did not return an identity token.');
      }
      const provider = new OAuthProvider('apple.com');
      const credential = provider.credential({
        idToken,
        rawNonce,
      });
      const userCredential = await signInWithCredential(auth, credential);
      return userCredential.user;
    }

    const userCredential = await signInWithPopup(auth, appleProvider);
    return userCredential.user;
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error);
  }
}

/**
 * Signs in with Yahoo using Firebase OAuth on Capacitor (ASWebAuthenticationSession on iOS,
 * Custom Tabs on Android), or Firebase OAuth popup on web.
 */
export async function signInWithYahooAccount(): Promise<User | null> {
  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const result = await FirebaseAuthentication.signInWithYahoo({
        scopes: ['email', 'profile'],
      });
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      const rawNonce = result.credential?.nonce;
      if (!idToken && !accessToken) {
        throw new Error('Sign in with Yahoo did not return a valid OAuth credential.');
      }
      const provider = new OAuthProvider('yahoo.com');
      const credential = provider.credential({
        ...(idToken ? { idToken } : {}),
        ...(accessToken ? { accessToken } : {}),
        ...(rawNonce ? { rawNonce } : {}),
      });
      const userCredential = await signInWithCredential(auth, credential);
      return userCredential.user;
    }

    const userCredential = await signInWithPopup(auth, yahooProvider);
    return userCredential.user;
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error);
  }
}

/**
 * Signs out of both the native Capacitor auth layer (if applicable) and Firebase JS SDK.
 */
export async function signOutAccount(): Promise<void> {
  if (isNativeApp()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      await FirebaseAuthentication.signOut();
    } catch {
      // Non-fatal: continue signing out Firebase JS SDK
    }
  }
  await signOut(auth);
}

async function deleteCollectionDocs(pathSegments: [string, ...string[]]): Promise<void> {
  try {
    const colRef = collection(db, ...pathSegments);
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return;

    // Firestore writeBatch supports up to 500 operations per batch
    const docs = snapshot.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const docSnap of docs.slice(i, i + 400)) {
        batch.delete(docSnap.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    console.warn(`Skipped cleanup for ${pathSegments.join('/')}:`, error);
  }
}

async function reauthenticateCurrentUser(user: User): Promise<void> {
  const providerIds = user.providerData.map((p) => p.providerId);
  const primaryProvider =
    providerIds.find((id) =>
      id === 'google.com' ||
      id === 'apple.com' ||
      id === 'yahoo.com',
    ) || 'google.com';

  if (isNativeApp()) {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    if (primaryProvider === 'apple.com') {
      const result = await FirebaseAuthentication.signInWithApple();
      const idToken = result.credential?.idToken;
      if (!idToken) throw new Error('Apple re-authentication failed.');
      const credential = new OAuthProvider('apple.com').credential({
        idToken,
        rawNonce: result.credential?.nonce,
      });
      await reauthenticateWithCredential(user, credential);
      return;
    }

    if (primaryProvider === 'yahoo.com') {
      const result = await FirebaseAuthentication.signInWithYahoo({
        scopes: ['email', 'profile'],
      });
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      if (!idToken && !accessToken) throw new Error('Yahoo re-authentication failed.');
      const credential = new OAuthProvider('yahoo.com').credential({
        ...(idToken ? { idToken } : {}),
        ...(accessToken ? { accessToken } : {}),
        ...(result.credential?.nonce ? { rawNonce: result.credential.nonce } : {}),
      });
      await reauthenticateWithCredential(user, credential);
      return;
    }

    const result = await FirebaseAuthentication.signInWithGoogle();
    const credential = GoogleAuthProvider.credential(
      result.credential?.idToken || null,
      result.credential?.accessToken || null,
    );
    await reauthenticateWithCredential(user, credential);
    return;
  }

  const webProvider =
    primaryProvider === 'apple.com'
      ? appleProvider
      : primaryProvider === 'yahoo.com'
        ? yahooProvider
        : googleProvider;
  await reauthenticateWithPopup(user, webProvider);
}

/**
 * Permanently deletes the signed-in user's Firestore user data and Firebase Auth account.
 * Satisfies Apple App Store Review Guideline 5.1.1(v) (Account Deletion).
 */
export async function deleteCurrentUserAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to delete your account.');
  }

  const uid = user.uid;

  // 1. Delete nested settings overrides and settings documents
  try {
    const settingsSnap = await getDocs(collection(db, 'users', uid, 'settings'));
    for (const settingDoc of settingsSnap.docs) {
      for (const overrideType of ['backgrounds', 'sprites', 'audio']) {
        await deleteCollectionDocs([
          'users',
          uid,
          'settings',
          settingDoc.id,
          'overrides',
          overrideType,
          'entries',
        ]);
        try {
          await deleteDoc(
            doc(db, 'users', uid, 'settings', settingDoc.id, 'overrides', overrideType),
          );
        } catch {
          // Ignore if doc does not exist
        }
      }
      try {
        await deleteDoc(settingDoc.ref);
      } catch {
        // Ignore individual deletion failure
      }
    }
  } catch (error) {
    console.warn('Settings cleanup warning during account deletion:', error);
  }

  // 2. Delete top-level user subcollections
  await Promise.all([
    deleteCollectionDocs(['users', uid, 'progress']),
    deleteCollectionDocs(['users', uid, 'readingStats']),
    deleteCollectionDocs(['users', uid, 'readingSessions']),
    deleteCollectionDocs(['users', uid, 'readingHistory']),
  ]);

  // 3. Delete per-novel subcollections (bookmarks, highlights, chats, vocabulary)
  try {
    const novelsSnap = await getDocs(collection(db, 'users', uid, 'novels'));
    for (const novelDoc of novelsSnap.docs) {
      await Promise.all([
        deleteCollectionDocs(['users', uid, 'novels', novelDoc.id, 'bookmarks']),
        deleteCollectionDocs(['users', uid, 'novels', novelDoc.id, 'highlights']),
        deleteCollectionDocs(['users', uid, 'novels', novelDoc.id, 'chats']),
        deleteCollectionDocs(['users', uid, 'novels', novelDoc.id, 'vocabulary']),
      ]);
      try {
        await deleteDoc(novelDoc.ref);
      } catch {
        // Ignore if parent doc does not exist
      }
    }
  } catch (error) {
    console.warn('Novel subcollections cleanup warning during account deletion:', error);
  }

  // 4. Delete user profile document
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    console.warn('User profile doc deletion warning:', error);
  }

  // 5. Delete Firebase Auth account (re-authenticating once if Firebase requires recent login)
  try {
    await deleteUser(user);
  } catch (error) {
    const code = String((error as { code?: unknown })?.code || '');
    if (code === 'auth/requires-recent-login') {
      await reauthenticateCurrentUser(user);
      await deleteUser(user);
    } else {
      throw error;
    }
  }

  // 6. Ensure native auth session is also cleared
  if (isNativeApp()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      await FirebaseAuthentication.signOut();
    } catch {
      // Ignore cleanup errors
    }
  }
}
