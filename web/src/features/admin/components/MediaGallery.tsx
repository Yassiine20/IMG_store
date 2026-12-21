import { formatStorageSize } from '../../../shared/formatting';
import { useEffect, useRef, useState } from 'react';
import {
  type AdminProps,
  request,
  Unauthorized,
  type Collection,
  type Filter,
  type Original,
  type Page,
} from '../api';

function Preview({ item }: { item: Original }) {
  const [failed, fail] = useState(false);
  if (!item.url || failed) return <span>Preview unavailable</span>;
  return item.kind === 'image' ? (
    <img loading="lazy" src={item.url} alt={item.name} onError={() => fail(true)} />
  ) : (
    <video
      preload="none"
      controls
      playsInline
      aria-label={item.name}
      src={item.url}
      onError={() => fail(true)}
    />
  );
}

export default function MediaGallery({
  access,
  collection,
  logout,
}: AdminProps & { collection: Collection }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [history, setHistory] = useState(['']);
  const [page, setPage] = useState<Page>();
  const [message, report] = useState('');
  const [pending, setPending] = useState('');
  const downloads = useRef<AbortController | null>(null);
  useEffect(() => {
    // Downloads started in a previous collection must not continue after logout.
    const active = (downloads.current = new AbortController());
    return () => active.abort();
  }, []);

  useEffect(() => {
    const load = new AbortController();
    const query = new URLSearchParams({
      event: collection,
      type: filter,
      cursor: history[history.length - 1],
    });
    request<Page>(access, 'media?' + query, load.signal)
      .then((result) => {
        if (!load.signal.aborted) setPage(result);
      })
      .catch((error) => {
        if (load.signal.aborted) return;
        if (error instanceof Unauthorized) logout();
        else report(error.message);
      });
    return () => load.abort();
  }, [access, collection, filter, history, logout]);

  function navigate(cursors: string[], nextFilter = filter) {
    setPage(undefined);
    report('');
    setHistory(cursors);
    setFilter(nextFilter);
  }

  async function download(id: string) {
    const controller = downloads.current;
    if (!controller) return;
    setPending(id);
    report('');
    try {
      const { url } = await request<{ url: string }>(
        access,
        'media/download?event=' + collection,
        controller.signal,
        { id }
      );
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noreferrer';
      link.click();
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Unauthorized) logout();
      else report('Download unavailable. Refresh and try again.');
    } finally {
      setPending('');
    }
  }

  return (
    <section aria-label="Originals">
      <div className="album-tools">
        {(['all', 'image', 'video'] as const).map((value, i) => (
          <button key={value} aria-pressed={value === filter} onClick={() => navigate([''], value)}>
            {['All media', 'Photos', 'Videos'][i]}
          </button>
        ))}
      </div>
      <p role="status">
        {message ||
          (!page
            ? 'Loading originals…'
            : !page.items.length
              ? page.next
                ? 'No matches in this batch. Try the next page.'
                : 'No originals here yet.'
              : '')}
      </p>
      <div className="originals">
        {page?.items.map((item) => (
          <article key={item.id}>
            <div className="original-preview">
              <Preview item={item} />
            </div>
            <h3 title={item.name}>{item.name}</h3>
            <p className="guest-name">
              {item.senderName ? (
                <>
                  Shared by <bdi>{item.senderName}</bdi>
                </>
              ) : (
                'Unknown sender'
              )}
            </p>
            {item.message && <blockquote dir="auto">{item.message}</blockquote>}
            <p>
              {new Date(item.modified).toLocaleDateString()} · {formatStorageSize(item.bytes)}
            </p>
            <button disabled={!!pending} onClick={() => download(item.id)}>
              {pending === item.id ? 'Preparing…' : 'Download original'}
            </button>
          </article>
        ))}
      </div>
      <div className="album-tools pages">
        <button disabled={!page || history.length === 1} onClick={() => navigate(history.slice(0, -1))}>
          Previous
        </button>
        Page {history.length}
        <button disabled={!page?.next} onClick={() => page?.next && navigate([...history, page.next])}>
          Next
        </button>
      </div>
    </section>
  );
}
