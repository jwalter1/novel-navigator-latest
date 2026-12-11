import {
  auth,
  db,
  googleProvider,
  appleProvider,
  yahooProvider,
  facebookProvider,
  GoogleAuthProvider,
  FacebookAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithCredential,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  deleteUser,
  collection,
  doc,
  getDocs,
  deleteDoc,
  writeBatch,
  type AuthCredential,
  type User,
} from '../firebase';
import { isNativeApp } from './platform';

export type AuthProviderKind = 'apple' | 'google' | 'yahoo' | 'facebook';

export interface PendingAccountLinkInfo {
  providerKind: AuthProviderKind;
  providerLabel: string;
  email: string | null;
}

interface PendingAccountLinkInternal extends PendingAccountLinkInfo {
  credential: AuthCredential;
}

let pendingLinkState: PendingAccountLinkInternal | null = null;

export function getPendingAccountLink(): PendingAccountLinkInfo | null {
  if (!pendingLinkState) return null;
  return {
    providerKind: pendingLinkState.providerKind,
    providerLabel: pendingLinkState.providerLabel,
    email: pendingLinkState.email,
  };
}

export function clearPendingAccountLink(): void {
  pendingLinkState = null;
}

function getProviderDisplayName(kind: AuthProviderKind): string {
  switch (kind) {
    case 'apple':
      return 'Apple';
    case 'google':
      return 'Google';
    case 'facebook':
      return 'Facebook';
    case 'yahoo':
      return 'Yahoo';
  }
}

function getWebProviderForKind(kind: AuthProviderKind) {
  switch (kind) {
    case 'apple':
      return appleProvider;
    case 'google':
      return googleProvider;
    case 'facebook':
      return facebookProvider;
    case 'yahoo':
      return yahooProvider;
  }
}

function extractCredentialFromOAuthError(
  error: unknown,
  kind: AuthProviderKind,
): AuthCredential | null {
  try {
    if (kind === 'facebook') {
      return FacebookAuthProvider.credentialFromError(error as never) || null;
    }
    if (kind === 'google') {
      return GoogleAuthProvider.credentialFromError(error as never) || null;
    }
    return OAuthProvider.credentialFromError(error as never) || null;
  } catch {
    return null;
  }
}

function extractEmailFromOAuthError(error: unknown): string | null {
  const raw = (error as { customData?: { email?: unknown } })?.customData?.email;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function syncFacebookIdentityIfPresent(user: User): void {
  const facebookProviderInfo = user.providerData?.find(
    (p) => p.providerId === 'facebook.com' && /^\d{1,32}$/.test(p.uid || ''),
  );
  if (!facebookProviderInfo?.uid) return;
  void fetch('/api/facebook/register-identity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ facebookUserId: facebookProviderInfo.uid }),
  }).catch(() => {});
}

async function completePendingAccountLinkIfAny(
  signedInUser: User,
  signedInKind: AuthProviderKind,
): Promise<User> {
  if (!pendingLinkState || pendingLinkState.providerKind === signedInKind) {
    return signedInUser;
  }
  const toLink = pendingLinkState;
  pendingLinkState = null;

  try {
    const linked = await linkWithCredential(signedInUser, toLink.credential);
    try {
      await linked.user.reload();
    } catch {
      // Non-fatal
    }
    syncFacebookIdentityIfPresent(linked.user);
    return linked.user;
  } catch (error) {
    const code = String((error as { code?: unknown })?.code || '').toLowerCase();
    if (code === 'auth/provider-already-linked') {
      syncFacebookIdentityIfPresent(signedInUser);
      return signedInUser;
    }
    if (code === 'auth/credential-already-in-use') {
      throw new Error(
        `Signed in, but that ${toLink.providerLabel} login is already linked to a different Novel Navigator account.`,
      );
    }
    throw new Error(
      `Signed in, but linking ${toLink.providerLabel} could not be completed. You can link it anytime from Your Account.`,
    );
  }
}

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

function normalizeOAuthError(
  error: unknown,
  providerKind?: AuthProviderKind,
  fallbackCredential?: AuthCredential | null,
): Error {
  const providerLabel = providerKind ? getProviderDisplayName(providerKind) : undefined;
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();

  if (code === 'auth/account-exists-with-different-credential') {
    const credential =
      fallbackCredential ||
      (providerKind ? extractCredentialFromOAuthError(error, providerKind) : null);
    const email = extractEmailFromOAuthError(error);
    if (credential && providerKind && providerLabel) {
      pendingLinkState = {
        credential,
        providerKind,
        providerLabel,
        email,
      };
      const emailPart = email ? ` for ${email}` : ' with this email';
      return new Error(
        `An account already exists${emailPart}. Sign in below with the provider you originally used (such as Google or Apple) and ${providerLabel} will be linked automatically.`,
      );
    }
    return new Error(
      'An account already exists with this email using a different sign-in provider. Sign in with the provider you originally used, then link additional sign-in methods in Your Account.',
    );
  }

  if (code === 'auth/provider-already-linked') {
    return new Error(`${providerLabel || 'This provider'} is already linked to your account.`);
  }

  if (code === 'auth/credential-already-in-use') {
    return new Error(
      `That ${providerLabel || 'sign-in'} account is already connected to a different Novel Navigator account.`,
    );
  }

  if (code === 'auth/operation-not-allowed') {
    return new Error(
      `${providerLabel || 'This'} sign-in is not enabled yet in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method.`,
    );
  }

  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Signs in with Google using native iOS/Android Google Sign-In on Capacitor, or Firebase popup on web.
 * Always produces a signed-in Firebase JS SDK `User` so Firestore & API auth work identically.
 */
export async function signInWithGoogleAccount(): Promise<User | null> {
  let nativeCredential: AuthCredential | null = null;
  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const result = await FirebaseAuthentication.signInWithGoogle();
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      if (!idToken && !accessToken) {
        throw new Error('Google Sign-In did not return a valid OAuth credential.');
      }
      nativeCredential = GoogleAuthProvider.credential(idToken || null, accessToken || null);
      const userCredential = await signInWithCredential(auth, nativeCredential);
      return await completePendingAccountLinkIfAny(userCredential.user, 'google');
    }

    const userCredential = await signInWithPopup(auth, googleProvider);
    return await completePendingAccountLinkIfAny(userCredential.user, 'google');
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
    throw normalizeOAuthError(error, 'google', nativeCredential);
  }
}

/**
 * Signs in with Apple using native Sign in with Apple (`ASAuthorizationController` on iOS,
 * Firebase OAuth Custom Tab on Android), or Firebase OAuth popup on web.
 */
export async function signInWithAppleAccount(): Promise<User | null> {
  let nativeCredential: AuthCredential | null = null;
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
      nativeCredential = provider.credential({
        idToken,
        rawNonce,
      });
      const userCredential = await signInWithCredential(auth, nativeCredential);
      return await completePendingAccountLinkIfAny(userCredential.user, 'apple');
    }

    const userCredential = await signInWithPopup(auth, appleProvider);
    return await completePendingAccountLinkIfAny(userCredential.user, 'apple');
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error, 'apple', nativeCredential);
  }
}

/**
 * Signs in with Yahoo using Firebase OAuth on Capacitor (ASWebAuthenticationSession on iOS,
 * Custom Tabs on Android), or Firebase OAuth popup on web.
 */
export async function signInWithYahooAccount(): Promise<User | null> {
  let nativeCredential: AuthCredential | null = null;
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
      nativeCredential = provider.credential({
        ...(idToken ? { idToken } : {}),
        ...(accessToken ? { accessToken } : {}),
        ...(rawNonce ? { rawNonce } : {}),
      });
      const userCredential = await signInWithCredential(auth, nativeCredential);
      return await completePendingAccountLinkIfAny(userCredential.user, 'yahoo');
    }

    const userCredential = await signInWithPopup(auth, yahooProvider);
    return await completePendingAccountLinkIfAny(userCredential.user, 'yahoo');
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error, 'yahoo', nativeCredential);
  }
}

/**
 * Signs in with Facebook using Capacitor Firebase Authentication on native builds,
 * or Firebase OAuth popup (`FacebookAuthProvider`) on web.
 */
export async function signInWithFacebookAccount(): Promise<User | null> {
  let nativeCredential: AuthCredential | null = null;
  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      const result = await FirebaseAuthentication.signInWithFacebook({
        scopes: ['email', 'public_profile'],
      });
      const accessToken = result.credential?.accessToken;
      if (!accessToken) {
        throw new Error('Sign in with Facebook did not return a valid OAuth access token.');
      }
      nativeCredential = FacebookAuthProvider.credential(accessToken);
      const userCredential = await signInWithCredential(auth, nativeCredential);
      return await completePendingAccountLinkIfAny(userCredential.user, 'facebook');
    }

    const userCredential = await signInWithPopup(auth, facebookProvider);
    return await completePendingAccountLinkIfAny(userCredential.user, 'facebook');
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error, 'facebook', nativeCredential);
  }
}

/**
 * Links an additional OAuth provider (Apple, Google, Facebook, or Yahoo) to the currently signed-in account.
 */
export async function linkProviderToCurrentUser(
  providerKind: AuthProviderKind,
): Promise<User | null> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to link another sign-in provider.');
  }

  try {
    if (isNativeApp()) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      let credential: AuthCredential;
      if (providerKind === 'google') {
        const result = await FirebaseAuthentication.signInWithGoogle();
        const idToken = result.credential?.idToken;
        const accessToken = result.credential?.accessToken;
        if (!idToken && !accessToken) {
          throw new Error('Google linking did not return a valid OAuth credential.');
        }
        credential = GoogleAuthProvider.credential(idToken || null, accessToken || null);
      } else if (providerKind === 'apple') {
        const result = await FirebaseAuthentication.signInWithApple();
        const idToken = result.credential?.idToken;
        if (!idToken) {
          throw new Error('Apple linking did not return an identity token.');
        }
        credential = new OAuthProvider('apple.com').credential({
          idToken,
          rawNonce: result.credential?.nonce,
        });
      } else if (providerKind === 'facebook') {
        const result = await FirebaseAuthentication.signInWithFacebook({
          scopes: ['email', 'public_profile'],
        });
        const accessToken = result.credential?.accessToken;
        if (!accessToken) {
          throw new Error('Facebook linking did not return a valid OAuth access token.');
        }
        credential = FacebookAuthProvider.credential(accessToken);
      } else {
        const result = await FirebaseAuthentication.signInWithYahoo({
          scopes: ['email', 'profile'],
        });
        const idToken = result.credential?.idToken;
        const accessToken = result.credential?.accessToken;
        if (!idToken && !accessToken) {
          throw new Error('Yahoo linking did not return a valid OAuth credential.');
        }
        credential = new OAuthProvider('yahoo.com').credential({
          ...(idToken ? { idToken } : {}),
          ...(accessToken ? { accessToken } : {}),
          ...(result.credential?.nonce ? { rawNonce: result.credential.nonce } : {}),
        });
      }

      const linked = await linkWithCredential(user, credential);
      try {
        await linked.user.reload();
      } catch {
        // Non-fatal
      }
      syncFacebookIdentityIfPresent(linked.user);
      return linked.user;
    }

    const webProvider = getWebProviderForKind(providerKind);
    const linked = await linkWithPopup(user, webProvider);
    try {
      await linked.user.reload();
    } catch {
      // Non-fatal
    }
    syncFacebookIdentityIfPresent(linked.user);
    return linked.user;
  } catch (error) {
    if (isUserCancellationError(error)) {
      return null;
    }
    throw normalizeOAuthError(error, providerKind);
  }
}

/**
 * Signs out of both the native Capacitor auth layer (if applicable) and Firebase JS SDK.
 */
export async function signOutAccount(): Promise<void> {
  clearPendingAccountLink();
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
      id === 'yahoo.com' ||
      id === 'facebook.com',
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

    if (primaryProvider === 'facebook.com') {
      const result = await FirebaseAuthentication.signInWithFacebook({
        scopes: ['email', 'public_profile'],
      });
      const accessToken = result.credential?.accessToken;
      if (!accessToken) throw new Error('Facebook re-authentication failed.');
      const credential = FacebookAuthProvider.credential(accessToken);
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
        : primaryProvider === 'facebook.com'
          ? facebookProvider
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

  // 4b. Finalize any pending Facebook data deletion receipt for this user
  try {
    await fetch('/api/facebook/complete-client-deletion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  } catch {
    // Non-fatal: continue deleting Firebase Auth account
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
