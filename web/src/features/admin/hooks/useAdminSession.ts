import { useCallback, useEffect, useState } from 'react';
import { SignInError } from '../auth/errors';
import { signIn } from '../auth/provider';
import { takeCallback, type Session } from '../auth/session';

export function useAdminSession() {
  const [session, setSession] = useState<Session>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const callback = takeCallback();
    if (!callback) return;
    setBusy(true);
    callback
      .then(setSession)
      .catch((error) => {
        setMessage(
          error instanceof SignInError ? error.message : 'Sign-in was not completed. Please try again.'
        );
      })
      .finally(() => setBusy(false));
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
    events.forEach((name) => window.addEventListener(name, activity, true));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', restore);
    return () => {
      window.clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, activity, true));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', restore);
    };
  }, [session, logout]);

  async function login() {
    setBusy(true);
    setMessage('');
    try {
      await signIn();
    } catch {
      setMessage('Secure sign-in is unavailable. Please try again.');
      setBusy(false);
    }
  }

  return { session, message, busy, login, logout };
}
