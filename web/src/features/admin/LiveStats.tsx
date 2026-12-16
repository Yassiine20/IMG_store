import { useEffect, useState } from 'react';
import { type Access, request, size, Unauthorized, type Collection, type Stats } from './api';
import { localTime } from '../schedule';

export default function LiveStats({ collection, access, logout }: {
  collection: Collection; access: Access; logout: () => void;
}) {
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState(false);
  const [notes, setNotes] = useState<number>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let loading = false;
    async function update() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const path = 'stats?event=' + collection;
        const totals = await request<Stats>(access, path, signal);
        if (signal.aborted) return;
        setStats(totals);
        let cursor = '', count = 0;
        do {
          const part = await request<{notes: number; next: string | null}>(access,
            path + '&count=notes&cursor=' + encodeURIComponent(cursor), signal);
          if (signal.aborted) return;
          if (!Number.isInteger(part.notes)) throw new Error('Note count unavailable');
          count += part.notes;
          cursor = part.next || '';
          // Space pages under the API's four requests per second stats limit.
          if (cursor) await new Promise(resolve => window.setTimeout(resolve, 300));
          if (signal.aborted) return;
        } while (cursor);
        setNotes(count);
        setError(false);
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof Unauthorized) logout();
        else setError(true);
      } finally { loading = false; }
    }
    void update();
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [collection, access, logout]);

  return <>
    <dl>
      <div><dt>Photos</dt><dd>{stats?.image ?? '—'}</dd></div>
      <div><dt>Videos</dt><dd>{stats?.video ?? '—'}</dd></div>
      <div><dt>Current storage</dt><dd>{stats ? size(stats.bytes) : '—'}</dd></div>
      <div><dt>With notes</dt><dd>{notes ?? '—'}</dd></div>
    </dl>
    <p>Last upload · {stats?.latest ? localTime(stats.latest).replace('T', ' ') + ' (Tunisia)' : '—'}</p>
    {error && <p role="alert">Statistics unavailable. Retrying automatically.</p>}
  </>;
}
