import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
  type AuthCredential,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';
import { androidBridge, type AndroidAppBlockerInterface } from './nativeAndroidBridge';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface AuthRuntimeDependencies {
  authInstance: Auth | null;
  bridge: Pick<
    AndroidAppBlockerInterface,
    'isNativeGoogleSignInSupported' | 'signInWithNativeGoogle' | 'signOutNativeGoogle'
  >;
  popupSignIn: (authInstance: Auth, provider: GoogleAuthProvider) => Promise<{ user: User }>;
  credentialSignIn: (authInstance: Auth, credential: AuthCredential) => Promise<{ user: User }>;
  buildGoogleCredential: (idToken: string) => AuthCredential;
  firebaseSignOut: (authInstance: Auth) => Promise<void>;
}

const defaultDeps: AuthRuntimeDependencies = {
  authInstance: auth,
  bridge: androidBridge,
  popupSignIn: signInWithPopup,
  credentialSignIn: signInWithCredential,
  buildGoogleCredential: (idToken: string) => GoogleAuthProvider.credential(idToken),
  firebaseSignOut: signOut,
};

export function createAuthActions(deps: AuthRuntimeDependencies = defaultDeps) {
  return {
    async signInWithGoogle(): Promise<User> {
      if (!deps.authInstance) {
        throw new Error('Account sync is currently unavailable.');
      }
      if (deps.bridge.isNativeGoogleSignInSupported()) {
        const { idToken } = await deps.bridge.signInWithNativeGoogle();
        const trimmedToken = typeof idToken === 'string' ? idToken.trim() : '';
        if (!trimmedToken) {
          const err = new Error('Google Sign-In did not return a valid ID token.') as Error & {
            code: string;
          };
          err.code = 'auth/missing-id-token';
          throw err;
        }
        const credential = deps.buildGoogleCredential(trimmedToken);
        const result = await deps.credentialSignIn(deps.authInstance, credential);
        return result.user;
      }
      const result = await deps.popupSignIn(deps.authInstance, googleProvider);
      return result.user;
    },

    async signOutAccount(): Promise<void> {
      try {
        if (deps.authInstance) {
          await deps.firebaseSignOut(deps.authInstance);
        }
      } finally {
        deps.bridge.signOutNativeGoogle();
      }
    },
  };
}

const defaultAuthActions = createAuthActions();

export function subscribeToAuth(callback: (user: User | null) => void): Unsubscribe {
  if (!auth) {
    callback(null);
    return () => {};
  }
  try {
    return onAuthStateChanged(auth, callback);
  } catch (error) {
    console.warn('Auth subscription unavailable; continuing locally.', error);
    callback(null);
    return () => {};
  }
}

export async function signInWithGoogle(): Promise<User> {
  return defaultAuthActions.signInWithGoogle();
}

export async function signOutAccount(): Promise<void> {
  return defaultAuthActions.signOutAccount();
}

export function getReadableAuthErrorMessage(error: unknown): {
  cancelled: boolean;
  message: string;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : typeof error === 'string'
          ? error
          : '';

  if (
    code === 'auth/cancelled-by-user' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/user-cancelled'
  ) {
    return {
      cancelled: true,
      message: 'Google Sign-In was cancelled.',
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      cancelled: false,
      message: 'Google Sign-In popup was blocked by your browser settings.',
    };
  }

  if (code === 'auth/network-request-failed' || code === 'network_error') {
    return {
      cancelled: false,
      message: 'Network error during Google Sign-In. Please check your connection and try again.',
    };
  }

  if (code === 'auth/invalid-credential') {
    return {
      cancelled: false,
      message:
        'Firebase could not verify the Google Sign-In credential. Check your Firebase OAuth configuration and try again.',
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      cancelled: false,
      message: 'Google Sign-In is not enabled in Firebase Authentication settings.',
    };
  }

  if (code === 'auth/missing-id-token' || code === 'empty_id_token') {
    return {
      cancelled: false,
      message: 'Google Sign-In did not return a valid ID token. Please try again.',
    };
  }

  if (rawMessage.trim().length > 0) {
    return {
      cancelled: false,
      message: rawMessage,
    };
  }

  return {
    cancelled: false,
    message: 'Unable to complete Google Sign-In right now.',
  };
}

export const AUTH_PROVIDERS_ARCHITECTURE = {
  googleSignInEnabled: true,
  emailPasswordNote:
    'Email/Password sign-in requires enabling the Email/Password provider in Firebase Authentication Console before calling createUserWithEmailAndPassword / signInWithEmailAndPassword.',
  guestExplorationNote:
    'PrayFirst allows full local-first exploration without forcing sign-in. Signing in with Google syncs your settings, history, focus sessions, and Quran progress to Firestore.',
};
