import { useCallback, useEffect, useState } from 'react';
import { SignInError, type Access, type Collection } from './api';
import { signIn, takeCallback, type Session } from './auth';
import MediaGallery from './MediaGallery';
import Invitation from './Invitation';
import SettingsPanel from './SettingsPanel';
import LiveStats from './LiveStats';
import './admin.css';

export default function AdminApp() {
  const [session, setSession] = useState<Session>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const callback = takeCallback();
    if (!callback) return;
    setBusy(true);
    callback.then(setSession).catch(error => {
      setMessage(error instanceof SignInError ? error.message : 'Sign-in was not completed. Please try again.');
    }).finally(() => setBusy(false));
  }, []);

  const logout = useCallback(() => {
    setSession(undefined);
    setBusy(true);
    setMessage('Signing out…');
    void session?.end();
  }, [session]);

  useEffect(() => {
    if (!session) return;
    function check() {
      if (!session?.active()) return logout();
      if (!document.hidden) void session.access().catch(logout);
    }
    function activity() {
      if (!session?.active()) return logout();
      session.activity();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) logout();
    }
    const timer = window.setInterval(check, 30000);
    const events = ['pointerdown', 'keydown', 'scroll'];
    events.forEach(name => window.addEventListener(name, activity, true));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', restore);
    return () => {
      window.clearInterval(timer);
      events.forEach(name => window.removeEventListener(name, activity, true));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', restore);
    };
  }, [session, logout]);

  async function login() {
    setBusy(true);
    setMessage('');
    try { await signIn(); }
    catch {
      setMessage('Secure sign-in is unavailable. Please try again.');
      setBusy(false);
    }
  }

  return <div className="page organizer">
    <header className="site-header">
      <a href="/" className="wordmark" aria-label="Guest album">H<span>&amp;</span>N</a>
      <span className="header-note">{session?.label ?? 'Private album'}</span>
      {session && <button onClick={logout}>Sign out</button>}
    </header>
    {session ? <Dashboard access={session.access} logout={logout} /> :
      <main className="access-card">
        <p className="eyebrow">Houssem &amp; Narjess</p>
        <h1>Private album</h1>
        <p>Invited organizers only. Have your authenticator app ready.</p>
        <button type="button" className="primary" disabled={busy} onClick={login}>
          {busy ? 'Please wait…' : 'Sign in securely'}
        </button>
        <p role="status">{message}</p>
      </main>}
  </div>;
}

function Dashboard({ access, logout }: { access: Access; logout: () => void }) {
  const [tab, show] = useState('Gallery');
  return <main>
    <nav className="album-tools" aria-label="Organizer tools">
      {['Gallery', 'Invitation', 'Settings'].map(label =>
        <button key={label} aria-pressed={tab === label} onClick={() => show(label)}>{label}</button>)}
    </nav>
    {tab === 'Invitation' ? <Invitation access={access} logout={logout} /> :
      tab === 'Settings' ? <SettingsPanel access={access} logout={logout} /> :
      <Gallery access={access} logout={logout} />}
  </main>;
}

function Gallery({ access, logout }: { access: Access; logout: () => void }) {
  const [collection, select] = useState<Collection>('rehearsal');
  const [refresh, reload] = useState(0);
  function reset(event: Collection) {
    select(event);
    reload(value => value + 1);
  }

  return <section>
    <div className="album-tools">
      <h1>Our collection</h1>
      <select aria-label="Collection" value={collection} onChange={e => reset(e.target.value as Collection)}>
        <option value="rehearsal">Rehearsal</option><option value="wedding">Wedding</option>
      </select>
      <button onClick={() => reset(collection)}>Refresh</button>
    </div>
    <LiveStats key={refresh} collection={collection} access={access} logout={logout} />
    <MediaGallery key={refresh} access={access} collection={collection} logout={logout} />
  </section>;
}
