import { useCallback, useEffect, useState } from 'react';
import { request, Unauthorized, type Collection } from './api';
import MediaGallery from './MediaGallery';
import Invitation from './Invitation';
import SettingsPanel from './SettingsPanel';
import LiveStats from './LiveStats';
import './admin.css';

type Session = { key: string; alias: string };

export default function AdminApp() {
  const [session, setSession] = useState<Session>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const logout = useCallback(() => {
    setSession(undefined);
    setMessage('Sign in again to view the album.');
  }, []);

  useEffect(() => {
    if (!session) return;
    const duration = 30 * 60 * 1000;
    let until = Date.now() + duration;
    let timer = window.setTimeout(logout, duration);
    function activity() {
      if (Date.now() >= until) return logout();
      until = Date.now() + duration;
      clearTimeout(timer);
      timer = window.setTimeout(logout, duration);
    }
    function check() { if (Date.now() >= until) logout(); }
    const events = ['pointerdown', 'keydown', 'scroll'];
    events.forEach(name => window.addEventListener(name, activity, true));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', logout);
    return () => {
      clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, activity, true));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', logout);
    };
  }, [session, logout]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('access') as HTMLInputElement;
    const key = input.value.trim();
    input.value = '';
    setBusy(true);
    setMessage('');
    try {
      const { alias } = await request<{ alias: string }>(key, 'me');
      setSession({ key, alias });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally { setBusy(false); }
  }

  return <div className="page organizer">
    <header className="site-header">
      <a href="/" className="wordmark" aria-label="Guest album">H<span>&amp;</span>N</a>
      <span className="header-note">{session?.alias ?? 'Private album'}</span>
      {session && <button onClick={logout}>Sign out</button>}
    </header>
    {session ? <Dashboard access={session.key} logout={logout} /> :
      <main className="access-card">
        <p className="eyebrow">Houssem &amp; Narjess</p>
        <h1>Organizer sign-in</h1>
        <form onSubmit={login}>
          <label>Private access key<input autoComplete="current-password" name="access" type="password" required disabled={busy} /></label>
          <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Open album'}</button>
          <p role="status">{message}</p>
        </form>
      </main>}
  </div>;
}

function Dashboard({ access, logout }: { access: string; logout: () => void }) {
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

function Gallery({ access, logout }: { access: string; logout: () => void }) {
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
