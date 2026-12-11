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
  signInWithCredential,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signOut,
  deleteUser,
  onAuthStateChanged,
  type Auth,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, setDoc, getDoc, onSnapshot, getDocFromServer, deleteDoc, collection, getDocs, getDocsFromServer, query, where, limit, writeBatch, setLogLevel, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { isNativeApp } from './lib/platform';

const app = initializeApp(firebaseConfig);
setLogLevel('silent');

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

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

export const db = createFirestoreInstance();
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

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

export let isFirestoreQuotaExceeded = false;

// Set this to true to suppress loud Firebase errors in the console and prevent app crashes from them.
const SUPPRESS_FIREBASE_ERRORS = false;

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMessage = error instanceof Error ? error.message : String(error);
  const errCode = (error as any)?.code;

  if (errCode === 'resource-exhausted' || errMessage.includes('Quota limit exceeded')) {
    isFirestoreQuotaExceeded = true;
    if (SUPPRESS_FIREBASE_ERRORS) {
      console.debug('Firestore Quota Exceeded (suppressed)');
    } else {
      console.error('Firestore Quota Exceeded:', errMessage);
    }
    return undefined as any;
  }

  if (
    errCode === 'unavailable' ||
    errCode === 'deadline-exceeded' ||
    errCode === 'aborted' ||
    errMessage.includes('the client is offline') ||
    errMessage.includes('client is offline') ||
    errMessage.includes('timed out') ||
    errMessage.includes('INTERNAL ASSERTION FAILED')
  ) {
    console.warn(`Firestore transient/unavailable (${operationType} ${path || ''}):`, errMessage);
    return undefined as any;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  
  const errorString = JSON.stringify(errInfo);

  if (SUPPRESS_FIREBASE_ERRORS) {
    console.debug('Firestore Error (Suppressed):', errorString);
    // If it's permission-denied, we certainly want to catch it quietly.
    if (errCode === 'permission-denied') {
      return undefined as any;
    }
  } else {
    console.error('Firestore Error:', errorString);
  }

  if (isFirestoreQuotaExceeded) {
    return undefined as never;
  }

  if (!SUPPRESS_FIREBASE_ERRORS) {
    throw new Error(errorString);
  }
  
  return undefined as any;
}

// Test connection with online check and transient startup retry
function isOfflineFirestoreError(error: unknown): boolean {
  const errCode = (error as any)?.code;
  const errMessage = error instanceof Error ? error.message : String(error);
  return (
    errCode === 'unavailable' ||
    errMessage.includes('the client is offline') ||
    errMessage.includes('client is offline')
  );
}

async function testConnection(hasRetried = false): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void testConnection(false);
      }, { once: true });
    }
    return;
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      if (!hasRetried) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        return testConnection(true);
      }
      if (!SUPPRESS_FIREBASE_ERRORS) {
        console.warn("Firestore is currently unreachable (client appears offline). Local reading state will continue working and sync when reconnected.");
      } else {
        console.debug("Firebase client is offline (suppressed).");
      }
    }
  }
}
void testConnection();

export {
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
  onAuthStateChanged,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  deleteDoc,
  collection,
  getDocs,
  getDocsFromServer,
  query,
  where,
  limit,
  writeBatch,
};
export type { AuthCredential, User };
