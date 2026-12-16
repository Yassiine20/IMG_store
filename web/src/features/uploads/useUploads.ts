import { useEffect, useRef, useState } from 'react';
import { authorize, Failure, settings, verifyInvite } from './api';
import { forgetInvite, readInvite, rememberInvite } from './invitation';
import type { Guest, Item, Progress, Settings } from './types';
import { checksum, transfer } from './uploadClient';
import { runQueue } from './uploadQueue';

const messages = {
  checking: 'Checking your invitation…',
  missing: 'Scan the wedding QR code or open your private invitation link to share memories.',
  invalid: 'This invitation is invalid. Please open the latest link from the organizers.',
  closed: 'The wedding collection is closed.',
  unavailable: 'The album is unavailable. Please try again.',
  ready: '',
};

export function useUploads() {
  const token = useRef<string | null>(null);
  const lock = useRef(false);
  const [config, setConfig] = useState<Settings>();
  const [state, setState] = useState<keyof typeof messages>('checking');
  const attempt = useRef(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, Progress>>({});

  function failed(error: unknown) {
    if (error instanceof Failure && error.status === 401) {
      forgetInvite();
      token.current = null;
      setConfig(undefined);
      setState('invalid');
    } else {
      setState(error instanceof Failure && error.status === 410 ? 'closed' : 'unavailable');
    }
  }

  async function refresh(background = false) {
    const id = ++attempt.current;
    const invitation = token.current;
    if (!invitation) return;
    if (!background) setState('checking');
    try {
      const current = await settings();
      if (id !== attempt.current) return;
      if (!background || !config || current.uploadsOpen !== config.uploadsOpen || state !== 'ready') {
        try {
          await verifyInvite(invitation);
        } catch (error) {
          if (!(error instanceof Failure && error.status === 410)) throw error;
          current.uploadsOpen = false;
        }
      }
      if (id !== attempt.current) return;
      rememberInvite(invitation);
      setConfig(current);
      setState(current.uploadsOpen ? 'ready' : 'closed');
      return current;
    } catch (error) {
      if (id === attempt.current) failed(error);
    }
  }

  useEffect(() => {
    function open() {
      const supplied = new URLSearchParams(location.hash.slice(1)).has('invite');
      if (supplied || !attempt.current) {
        attempt.current++;
        token.current = readInvite();
        if (!token.current) setState(supplied ? 'invalid' : 'missing');
      }
      if (token.current) void refresh();
    }
    open();
    function changed() {
      if (new URLSearchParams(location.hash.slice(1)).has('invite')) open();
    }
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  useEffect(() => {
    if (!token.current || busy || state === 'checking') return;
    function poll() {
      if (!document.hidden && !lock.current) void refresh(true);
    }
    const timer = window.setInterval(poll, 30000);
    document.addEventListener('visibilitychange', poll);
    const boundary = config?.status === 'scheduled' ? config.opensAt :
      config?.status === 'open' ? config.uploadDeadline : undefined;
    const delay = boundary && config ? Date.parse(boundary) - Date.now() - config.clockOffset : 0;
    const edge = delay > 0 && delay <= 30000 ? window.setTimeout(poll, delay + 100) : undefined;
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(edge);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [config, busy, state]);

  async function share(items: Item[], guest: Guest) {
    if (lock.current || !token.current || state !== 'ready') return false;
    const invitation = token.current;
    lock.current = true;
    setBusy(true);
    try {
      const current = await refresh();
      if (!current?.uploadsOpen) return false;
      const remaining = items.filter(item => progress[item.id]?.state !== 'Uploaded');
      const done = new Set<string>();
      await runQueue(remaining, current, {
        checksum, transfer,
        authorize: batch => authorize(batch, invitation, guest),
        update(id, value) {
          if (value.state === 'Uploaded') done.add(id);
          setProgress(old => ({ ...old, [id]: value }));
        },
      });
      return done.size === remaining.length;
    } catch (error) {
      if (invitation === token.current) {
        if (error instanceof Failure && error.status === 410) await refresh();
        else failed(error);
      }
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { busy, ready: !busy && state === 'ready', message: state === 'closed' && config?.status && config.status !== 'open'
      ? config.messages[config.status] : messages[state],
    retry: state === 'unavailable' || state === 'closed',
    progress, config, share, refresh, reset: () => setProgress({}) };
}
