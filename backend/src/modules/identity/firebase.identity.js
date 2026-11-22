import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export function firebaseTokenVerifier(projectId) {
  const name = `chat-auth-${projectId}`;
  const app = getApps().find((entry) => entry.name === name) ?? initializeApp({ projectId }, name);
  const auth = getAuth(app);
  return (token) => auth.verifyIdToken(token);
}
