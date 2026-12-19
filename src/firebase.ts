import { initializeApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  GoogleAuthProvider,
  FacebookAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  getAdditionalUserInfo,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  deleteUser,
  onAuthStateChanged,
  type Auth,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { isNativeApp } from './lib/platform';

const app = initializeApp(firebaseConfig);

function createAuthInstance(): Auth {
  if (isNativeApp()) {
    try {
      return initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      });
    } catch {
      return getAuth(app);
    }
  }
  return getAuth(app);
}

export const auth = createAuthInstance();
export const googleProvider = new GoogleAuthProvider();
export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');
export const yahooProvider = new OAuthProvider('yahoo.com');
yahooProvider.addScope('email');
yahooProvider.addScope('profile');
export const facebookProvider = new FacebookAuthProvider();
facebookProvider.addScope('email');
facebookProvider.addScope('public_profile');

let legacyFirestorePromise: Promise<{
  db: import('firebase/firestore').Firestore;
  fs: typeof import('firebase/firestore');
}> | null = null;

/**
 * Lazy-loaded Firestore accessor used strictly by the one-time client migration
 * helper to copy pre-existing Firestore records into Neon/S3. Never called during
 * normal runtime after migration completes.
 */
export async function getLegacyFirestoreForMigration(): Promise<{
  db: import('firebase/firestore').Firestore;
  fs: typeof import('firebase/firestore');
}> {
  if (!legacyFirestorePromise) {
    legacyFirestorePromise = (async () => {
      const fs = await import('firebase/firestore');
      fs.setLogLevel('silent');
      let db: import('firebase/firestore').Firestore;
      try {
        db = fs.initializeFirestore(
          app,
          { experimentalForceLongPolling: true },
          firebaseConfig.firestoreDatabaseId,
        );
      } catch {
        db = fs.getFirestore(app, firebaseConfig.firestoreDatabaseId);
      }
      return { db, fs };
    })();
  }
  return legacyFirestorePromise;
}

export {
  GoogleAuthProvider,
  FacebookAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  getAdditionalUserInfo,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  deleteUser,
  onAuthStateChanged,
};
export type { AuthCredential, User };
