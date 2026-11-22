import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { ArrowRight, MessagesSquare, Radio } from 'lucide-react';
import { api } from './api';
import { authErrorMessage, firebaseSignOut, googleSignIn } from './firebase-auth';
import { Wordmark } from './wordmark';
import { Workspace } from './workspace';
import './style.css';

function Auth({ onSession }) {
  const [demo, setDemo] = useState(null);
  const [legacyUser, setLegacyUser] = useState(null);
  const [previousPassword, setPreviousPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/info').then((info) => setDemo(info.demo)).catch((failure) => setError(authErrorMessage(failure))); }, []);
  async function run(action) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(authErrorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function exchange(user, originalPassword) {
    const idToken = await user.getIdToken();
    try {
      const session = await api('/auth/firebase', { method: 'POST', body: { idToken, previousPassword: originalPassword } });
      onSession(session);
    } catch (failure) {
      if (failure.status !== 409) throw failure;
      setLegacyUser(user);
    }
  }
  const demoSession = (actor) => run(async () => onSession(await api('/auth/demo', { method: 'POST', body: { actor } })));

  return <main className="auth-shell">
    <section className="auth-main">
      <Wordmark />
      <div className="auth-card">
        <h1>{legacyUser ? 'Link your chat account' : demo ? 'Try the local demo' : 'Sign in'}</h1>
        {error && <p role="alert" className="error-text">{error}</p>}
        {legacyUser ? <>
          <p className="subtle">Enter your original chat password to keep your existing chats.</p>
          <form onSubmit={(event) => { event.preventDefault(); run(() => exchange(legacyUser, previousPassword)); }}>
            <label>Original chat password<input type="password" autoComplete="current-password" required value={previousPassword} onChange={(event) => setPreviousPassword(event.target.value)} /></label>
            <button className="primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : 'Link account'}<ArrowRight size={17} /></button>
          </form>
          <div className="auth-links"><button onClick={() => run(async () => { await firebaseSignOut(); setLegacyUser(null); setPreviousPassword(''); })} disabled={busy}>Back to sign in</button></div>
        </> : demo ? <div className="demo-signin"><div><button className="secondary" onClick={() => demoSession('alex')} disabled={busy}>Continue as Alex</button><button className="secondary" onClick={() => demoSession('maya')} disabled={busy}>Continue as Maya</button></div></div>
          : <button className="primary auth-submit" onClick={() => run(async () => exchange(await googleSignIn()))} disabled={busy || demo === null}>{busy ? 'Signing in…' : 'Continue with Google'}<ArrowRight size={17} /></button>}
      </div>
    </section>
    <aside className="auth-art" aria-label="Messaging preview">
      <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-orbit orbit-three" />
      <div className="art-preview" aria-hidden="true">
        <div className="art-preview-head"><span><MessagesSquare size={24} /></span><div><strong>Design review</strong><small><i /> Online now</small></div></div>
        <div className="art-preview-thread"><div className="art-message">Ready to review the new designs?</div><div className="art-message art-message-own">Yes! Let’s take a look.</div><div className="art-message art-typing">•••</div></div>
      </div>
      <div className="art-footer"><span><Radio size={16} /> Live messaging</span></div>
    </aside>
  </main>;
}

function App() {
  const sessionKey = 'chat-session-google';
  const [session, setSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(sessionKey)); }
    catch { return null; }
  });
  function update(value) {
    if (value) sessionStorage.setItem(sessionKey, JSON.stringify(value));
    else {
      sessionStorage.removeItem(sessionKey);
      firebaseSignOut().catch(() => {});
    }
    setSession(value);
  }
  return session?.token && session?.user ? <Workspace session={session} onLogout={() => update(null)} /> : <Auth onSession={update} />;
}

createRoot(document.getElementById('root')).render(<App />);
