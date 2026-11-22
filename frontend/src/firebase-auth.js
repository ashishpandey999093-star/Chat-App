import { initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver, GoogleAuthProvider, initializeAuth, inMemoryPersistence, signInWithPopup, signOut,
} from 'firebase/auth';

let auth;

function firebaseAuth() {
  if (auth) return auth;
  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  if (Object.values(config).some((value) => !value)) throw new Error('Firebase sign-in is not configured.');
  auth = initializeAuth(initializeApp(config), {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  return auth;
}

export async function googleSignIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return (await signInWithPopup(firebaseAuth(), provider)).user;
}

export async function firebaseSignOut() {
  if (auth) await signOut(auth);
}

const firebaseErrors = {
  'auth/popup-blocked': 'Allow the Google sign-in popup in your browser and try again.',
  'auth/popup-closed-by-user': 'The Google sign-in window was closed. Try again when you’re ready.',
  'auth/unauthorized-domain': 'This address needs to be added to Firebase Authentication’s authorized domains.',
  'auth/account-exists-with-different-credential': 'This email uses another sign-in method in the shared Firebase project. Choose another Google account or link your Google account there.',
  'auth/too-many-requests': 'Too many attempts. Please try again later.',
  'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection.',
  'auth/operation-not-allowed': 'Google sign-in needs to be enabled in Firebase.',
  'auth/user-disabled': 'This Firebase account is disabled.',
};

export function authErrorMessage(error) {
  if (error.message === 'Failed to fetch') return 'Could not reach the chat server.';
  if (error.code?.startsWith('auth/')) return firebaseErrors[error.code] ?? 'Firebase sign-in failed. Please try again.';
  return error.message;
}
