import { useCallback, useEffect, useState } from 'react';
import { request, size, Unauthorized, type Collection, type Stats } from './api';
import MediaGallery from './MediaGallery';
import Invitation from './Invitation';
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
  const [invitation, show] = useState(false);
  return <main>
    <nav className="album-tools" aria-label="Organizer tools">
      <button aria-pressed={!invitation} onClick={() => show(false)}>Gallery</button>
      <button aria-pressed={invitation} onClick={() => show(true)}>Invitation</button>
    </nav>
    {invitation ? <Invitation access={access} logout={logout} /> : <Gallery access={access} logout={logout} />}
  </main>;
}

function Gallery({ access, logout }: { access: string; logout: () => void }) {
  const [collection, select] = useState<Collection>('rehearsal');
  const [refresh, reload] = useState(0);
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request<Stats>(access, 'stats?event=' + collection, controller.signal)
      .then(result => { if (!controller.signal.aborted) setStats(result); })
      .catch(reason => {
        if (controller.signal.aborted) return;
        if (reason instanceof Unauthorized) logout();
        else setError(true);
      });
    return () => controller.abort();
  }, [collection, refresh, access, logout]);

  function reset(event: Collection) {
    setStats(undefined);
    setError(false);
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
    <dl>
      <div><dt>Photos</dt><dd>{stats?.image ?? '—'}</dd></div>
      <div><dt>Videos</dt><dd>{stats?.video ?? '—'}</dd></div>
      <div><dt>Current storage</dt><dd>{stats ? size(stats.bytes) : '—'}</dd></div>
    </dl>
    {error && <p role="alert">Statistics unavailable. Refresh to try again.</p>}
    <MediaGallery key={refresh} access={access} collection={collection} logout={logout} />
  </section>;
}
