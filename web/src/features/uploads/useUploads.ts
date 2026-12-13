import { useEffect, useRef, useState } from 'react';
import { authorize, Failure, settings } from './api';
import { forgetInvite, readInvite } from './invitation';
import type { Item, Progress, Settings } from './types';
import { checksum, transfer } from './uploadClient';
import { runQueue } from './uploadQueue';

const scan = 'Scan the wedding QR code to share memories.';
const closed = 'The wedding collection is closed.';

export function useUploads() {
  const token = useRef<string | null>(null);
  const lock = useRef(false);
  const [config, setConfig] = useState<Settings>();
  const [message, setMessage] = useState('Opening the album…');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, Progress>>({});

  async function refresh() {
    try {
      const current = await settings();
      setConfig(current);
      setMessage(!current.uploadsOpen ? closed : !token.current ? scan : '');
      return current;
    } catch {
      setConfig(undefined);
      setMessage('The album is unavailable. Please try again.');
    }
  }

  useEffect(() => {
    token.current ??= readInvite();
    void refresh();
  }, []);

  async function share(items: Item[]) {
    if (lock.current || !token.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      const current = await refresh();
      if (!current?.uploadsOpen) return false;
      const remaining = items.filter(item => progress[item.id]?.state !== 'Uploaded');
      const done = new Set<string>();
      await runQueue(remaining, current, {
        checksum, transfer,
        authorize: batch => authorize(batch, token.current!),
        update(id, value) {
          if (value.state === 'Uploaded') done.add(id);
          setProgress(old => ({ ...old, [id]: value }));
        },
      });
      return done.size === remaining.length;
    } catch (error) {
      if (error instanceof Failure && error.status === 401) {
        forgetInvite();
        token.current = null;
        setMessage(scan);
      } else if (error instanceof Failure && error.status === 410) {
        setMessage(closed);
      } else {
        setConfig(undefined);
        setMessage('Unable to finish. Please try again.');
      }
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { busy, message, progress, config, share, refresh, reset: () => setProgress({}) };
}
