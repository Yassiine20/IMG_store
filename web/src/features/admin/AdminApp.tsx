import { useState } from 'react';
import type { AdminProps, Collection } from './api';
import { useAdminSession } from './hooks/useAdminSession';
import { LoginCard } from './components/LoginCard';
import MediaGallery from './components/MediaGallery';
import Invitation from './components/Invitation';
import SettingsPanel from './components/SettingsPanel';
import LiveStats from './components/LiveStats';
import './admin.css';

export default function AdminApp() {
  const { session, message, busy, login, logout } = useAdminSession();
  return (
    <div className="page organizer">
      <header className="site-header">
        <a href="/" className="wordmark" aria-label="Guest album">
          H<span>&amp;</span>N
        </a>
        <span className="header-note">{session?.label ?? 'Private album'}</span>
        {session && <button onClick={logout}>Sign out</button>}
      </header>
      {session ? (
        <Dashboard access={session.access} logout={logout} />
      ) : (
        <LoginCard message={message} busy={busy} login={login} />
      )}
    </div>
  );
}

function Dashboard({ access, logout }: AdminProps) {
  const [tab, show] = useState('Gallery');
  return (
    <main>
      <nav className="album-tools" aria-label="Organizer tools">
        {['Gallery', 'Invitation', 'Settings'].map((label) => (
          <button key={label} aria-pressed={tab === label} onClick={() => show(label)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'Invitation' ? (
        <Invitation access={access} logout={logout} />
      ) : tab === 'Settings' ? (
        <SettingsPanel access={access} logout={logout} />
      ) : (
        <Gallery access={access} logout={logout} />
      )}
    </main>
  );
}

function Gallery({ access, logout }: AdminProps) {
  const [collection, select] = useState<Collection>('rehearsal');
  const [refresh, reload] = useState(0);
  function reset(event: Collection) {
    select(event);
    reload((value) => value + 1);
  }

  return (
    <section>
      <div className="album-tools">
        <h1>Our collection</h1>
        <select
          aria-label="Collection"
          value={collection}
          onChange={(e) => reset(e.target.value as Collection)}
        >
          <option value="rehearsal">Rehearsal</option>
          <option value="wedding">Wedding</option>
        </select>
        <button onClick={() => reset(collection)}>Refresh</button>
      </div>
      <LiveStats key={refresh} collection={collection} access={access} logout={logout} />
      <MediaGallery key={refresh} access={access} collection={collection} logout={logout} />
    </section>
  );
}
