import assert from 'node:assert/strict';
import type { Auth, AuthCredential, GoogleAuthProvider, User } from 'firebase/auth';
import { createAuthActions, getReadableAuthErrorMessage } from './authService.ts';
import { createAndroidBridge, type PrayFirstNativeApi } from './nativeAndroidBridge.ts';

const fakeUser = {
  uid: 'firebase-uid-123',
  email: 'believer@example.com',
  displayName: 'Test Believer',
} as unknown as User;

const fakeAuth = { currentUser: null } as unknown as Auth;

async function runTests(): Promise<void> {
  // 1. Browser path uses signInWithPopup when PrayFirstNative.startGoogleSignIn is absent
  {
    let popupCalled = false;
    let credentialCalled = false;
    const browserBridge = createAndroidBridge(() => undefined);

    const actions = createAuthActions({
      authInstance: fakeAuth,
      bridge: browserBridge,
      popupSignIn: async (_authInstance: Auth, _provider: GoogleAuthProvider) => {
        popupCalled = true;
        return { user: fakeUser };
      },
      credentialSignIn: async () => {
        credentialCalled = true;
        return { user: fakeUser };
      },
      buildGoogleCredential: (idToken: string) => ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
      firebaseSignOut: async () => {},
    });

    const user = await actions.signInWithGoogle();
    assert.equal(user.uid, 'firebase-uid-123');
    assert.equal(popupCalled, true);
    assert.equal(credentialCalled, false);
  }

  // 2. Native Android path uses startGoogleSignIn + callback + signInWithCredential
  {
    const globalObj = globalThis as unknown as {
      window?: {
        PrayFirstNative?: PrayFirstNativeApi;
        setTimeout: typeof setTimeout;
        clearTimeout: typeof clearTimeout;
        __prayFirstOnNativeGoogleAuthResult?: (payload: string) => void;
      };
    };
    const prevWindow = globalObj.window;

    try {
      let nativeStartCalls = 0;
      let nativeSignOutCalls = 0;
      const mockWindow: NonNullable<typeof globalObj.window> = {
        setTimeout,
        clearTimeout,
        PrayFirstNative: {
          startGoogleSignIn: () => {
            nativeStartCalls += 1;
            queueMicrotask(() => {
              mockWindow.__prayFirstOnNativeGoogleAuthResult?.(
                JSON.stringify({ status: 'success', idToken: 'google-id-token-abc' }),
              );
            });
          },
          signOutNativeGoogle: () => {
            nativeSignOutCalls += 1;
          },
        },
      };
      globalObj.window = mockWindow;

      const nativeBridge = createAndroidBridge(() => mockWindow.PrayFirstNative);
      let popupCalled = false;
      let receivedToken = '';
      let firebaseSignedOut = false;

      const actions = createAuthActions({
        authInstance: fakeAuth,
        bridge: nativeBridge,
        popupSignIn: async () => {
          popupCalled = true;
          return { user: fakeUser };
        },
        credentialSignIn: async (_authInstance: Auth, credential: AuthCredential) => {
          receivedToken = (credential as unknown as { idToken: string }).idToken;
          return { user: fakeUser };
        },
        buildGoogleCredential: (idToken: string) => ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
        firebaseSignOut: async () => {
          firebaseSignedOut = true;
        },
      });

      const signedInUser = await actions.signInWithGoogle();
      assert.equal(signedInUser.uid, 'firebase-uid-123');
      assert.equal(nativeStartCalls, 1);
      assert.equal(popupCalled, false);
      assert.equal(receivedToken, 'google-id-token-abc');

      await actions.signOutAccount();
      assert.equal(firebaseSignedOut, true);
      assert.equal(nativeSignOutCalls, 1);
    } finally {
      globalObj.window = prevWindow;
    }
  }

  // 3. Cancellation and error formatting distinguish user cancel vs real config errors
  {
    const cancelInfo = getReadableAuthErrorMessage({
      code: 'auth/cancelled-by-user',
      message: 'Google Sign-In was cancelled.',
    });
    assert.equal(cancelInfo.cancelled, true);
    assert.equal(cancelInfo.message, 'Google Sign-In was cancelled.');

    const configInfo = getReadableAuthErrorMessage({
      code: 'android_oauth_not_configured',
      message: 'Add this build SHA-1 in Firebase Console.',
    });
    assert.equal(configInfo.cancelled, false);
    assert.equal(configInfo.message, 'Add this build SHA-1 in Firebase Console.');

    const reauthInfo = getReadableAuthErrorMessage({
      code: 'google_reauth_failed',
      message: 'Google could not verify sign-in for that account on this device.',
    });
    assert.equal(reauthInfo.cancelled, false);
    assert.equal(
      reauthInfo.message,
      'Google could not verify sign-in for that account on this device.',
    );

    const blockedInfo = getReadableAuthErrorMessage({
      code: 'sign_in_temporarily_blocked',
      message: 'Google Sign-In prompts were temporarily paused by Google Play Services.',
    });
    assert.equal(blockedInfo.cancelled, false);
  }

  // 4. Duplicate native callback is ignored; missing credentials & Firebase auth failures produce proper errors
  {
    const globalObj = globalThis as unknown as {
      window?: {
        PrayFirstNative?: PrayFirstNativeApi;
        setTimeout: typeof setTimeout;
        clearTimeout: typeof clearTimeout;
        __prayFirstOnNativeGoogleAuthResult?: (payload: string) => void;
      };
    };
    const prevWindow = globalObj.window;

    try {
      // 4a. Duplicate callback: second cancellation/success callback after first result is ignored
      {
        const mockWindow: NonNullable<typeof globalObj.window> = {
          setTimeout,
          clearTimeout,
          PrayFirstNative: {
            startGoogleSignIn: () => {
              queueMicrotask(() => {
                const cb = mockWindow.__prayFirstOnNativeGoogleAuthResult;
                cb?.(JSON.stringify({ status: 'success', idToken: 'valid-token-once' }));
                cb?.(
                  JSON.stringify({
                    status: 'cancelled',
                    code: 'auth/cancelled-by-user',
                    message: 'Google Sign-In was cancelled.',
                  }),
                );
              });
            },
          },
        };
        globalObj.window = mockWindow;

        let credentialCalls = 0;
        const currentAuth = { currentUser: null } as unknown as Auth & { currentUser: User | null };
        const nativeBridge = createAndroidBridge(() => mockWindow.PrayFirstNative);
        const actions = createAuthActions({
          authInstance: currentAuth,
          bridge: nativeBridge,
          popupSignIn: async () => {
            throw new Error('popup should not be called');
          },
          credentialSignIn: async (_auth, _credential) => {
            credentialCalls += 1;
            currentAuth.currentUser = fakeUser;
            return { user: fakeUser };
          },
          buildGoogleCredential: (idToken: string) =>
            ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
          firebaseSignOut: async () => {},
        });

        const user = await actions.signInWithGoogle();
        assert.equal(credentialCalls, 1);
        assert.equal(user.uid, 'firebase-uid-123');
        assert.equal(user.email, 'believer@example.com');
        assert.equal(currentAuth.currentUser?.uid, 'firebase-uid-123');
      }

      // 4b. Missing credential / blank ID token rejects with non-cancellation error
      {
        const mockWindow: NonNullable<typeof globalObj.window> = {
          setTimeout,
          clearTimeout,
          PrayFirstNative: {
            startGoogleSignIn: () => {
              queueMicrotask(() => {
                mockWindow.__prayFirstOnNativeGoogleAuthResult?.(
                  JSON.stringify({ status: 'success', idToken: '   ' }),
                );
              });
            },
          },
        };
        globalObj.window = mockWindow;
        const nativeBridge = createAndroidBridge(() => mockWindow.PrayFirstNative);
        const actions = createAuthActions({
          authInstance: fakeAuth,
          bridge: nativeBridge,
          popupSignIn: async () => ({ user: fakeUser }),
          credentialSignIn: async () => ({ user: fakeUser }),
          buildGoogleCredential: (idToken: string) =>
            ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
          firebaseSignOut: async () => {},
        });

        await assert.rejects(
          () => actions.signInWithGoogle(),
          (err: unknown) => {
            const readable = getReadableAuthErrorMessage(err);
            assert.equal(readable.cancelled, false);
            assert.match(readable.message, /valid ID token/i);
            return true;
          },
        );
      }

      // 4c. NoCredential native error rejects as non-cancellation error
      {
        const mockWindow: NonNullable<typeof globalObj.window> = {
          setTimeout,
          clearTimeout,
          PrayFirstNative: {
            startGoogleSignIn: () => {
              queueMicrotask(() => {
                mockWindow.__prayFirstOnNativeGoogleAuthResult?.(
                  JSON.stringify({
                    status: 'error',
                    code: 'no_credential',
                    message: 'No Google account is ready for PrayFirst on this device.',
                  }),
                );
              });
            },
          },
        };
        globalObj.window = mockWindow;
        const nativeBridge = createAndroidBridge(() => mockWindow.PrayFirstNative);
        const actions = createAuthActions({
          authInstance: fakeAuth,
          bridge: nativeBridge,
          popupSignIn: async () => ({ user: fakeUser }),
          credentialSignIn: async () => ({ user: fakeUser }),
          buildGoogleCredential: (idToken: string) =>
            ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
          firebaseSignOut: async () => {},
        });

        await assert.rejects(
          () => actions.signInWithGoogle(),
          (err: unknown) => {
            const readable = getReadableAuthErrorMessage(err);
            assert.equal(readable.cancelled, false);
            assert.match(readable.message, /No Google account is ready/i);
            return true;
          },
        );
      }

      // 4d. Firebase signInWithCredential failure rejects cleanly and is not treated as cancellation
      {
        const mockWindow: NonNullable<typeof globalObj.window> = {
          setTimeout,
          clearTimeout,
          PrayFirstNative: {
            startGoogleSignIn: () => {
              queueMicrotask(() => {
                mockWindow.__prayFirstOnNativeGoogleAuthResult?.(
                  JSON.stringify({ status: 'success', idToken: 'valid-token-firebase-fails' }),
                );
              });
            },
          },
        };
        globalObj.window = mockWindow;
        const nativeBridge = createAndroidBridge(() => mockWindow.PrayFirstNative);
        const actions = createAuthActions({
          authInstance: fakeAuth,
          bridge: nativeBridge,
          popupSignIn: async () => ({ user: fakeUser }),
          credentialSignIn: async () => {
            const firebaseErr = new Error('Firebase: Error (auth/invalid-credential).') as Error & {
              code: string;
            };
            firebaseErr.code = 'auth/invalid-credential';
            throw firebaseErr;
          },
          buildGoogleCredential: (idToken: string) =>
            ({ providerId: 'google.com', idToken }) as unknown as AuthCredential,
          firebaseSignOut: async () => {},
        });

        await assert.rejects(
          () => actions.signInWithGoogle(),
          (err: unknown) => {
            const readable = getReadableAuthErrorMessage(err);
            assert.equal(readable.cancelled, false);
            assert.match(readable.message, /Firebase could not verify/i);
            return true;
          },
        );
      }
    } finally {
      globalObj.window = prevWindow;
    }
  }

  console.log('authService.test.ts: all checks passed');
}

void runTests();
