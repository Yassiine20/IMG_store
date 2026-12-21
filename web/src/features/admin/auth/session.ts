import type { User } from 'oidc-client-ts';
import { request } from '../api';
import { provider, redirect, signIn, type ResumeHint } from './provider';
import { SignInError, Unauthorized, exchangeError } from './errors';

const idleLimit = 30 * 60 * 1000;
const resumeKey = 'album.admin.resume';

function validHint(value: unknown): value is ResumeHint {
  const hint = value as Partial<ResumeHint> | null;
  const now = Date.now();
  return (
    typeof hint?.subject === 'string' &&
    !!hint.subject &&
    typeof hint.until === 'number' &&
    hint.until > now &&
    hint.until <= now + idleLimit
  );
}

function takeHint(): ResumeHint | undefined {
  try {
    const raw = sessionStorage.getItem(resumeKey);
    sessionStorage.removeItem(resumeKey);
    if (!raw) return;
    const hint: unknown = JSON.parse(raw);
    if (validHint(hint)) return hint;
  } catch {
    // Missing or unavailable tab storage requires an interactive login.
  }
}

async function finish(url: string) {
  const { manager, origin } = await provider().catch(() => {
    throw new SignInError('Could not load the sign-in configuration. (LOGIN-CONFIG)');
  });
  let user: User;
  try {
    user = await manager.signinRedirectCallback(url);
  } catch (error) {
    throw exchangeError(error);
  }
  const resume = user.state;
  if (resume != null && (!validHint(resume) || resume.subject !== user.profile.sub)) {
    await manager.removeUser();
    throw new SignInError('Your previous session is no longer available. Please sign in again.');
  }
  let until = resume?.until ?? Date.now() + idleLimit;
  let savedUntil = 0;
  function remember() {
    // Avoid synchronous storage writes on every scroll event.
    if (until - savedUntil < 1000) return;
    try {
      sessionStorage.setItem(resumeKey, JSON.stringify({ subject: user.profile.sub, until }));
      savedUntil = until;
    } catch {
      // The current in-memory session still works without reload support.
    }
  }
  let renewal: Promise<User | null> | undefined;
  let ended = false;
  function active() {
    return !ended && Date.now() < until;
  }
  function activity() {
    if (!active()) return;
    until = Date.now() + idleLimit;
    remember();
  }

  async function access() {
    if (!active()) throw new Unauthorized('Sign in again.');
    if ((user.expires_in ?? 0) <= 60) {
      if (!user.refresh_token) throw new Unauthorized('Sign in again.');
      try {
        // Concurrent gallery, settings and stats requests share a single renewal.
        renewal ??= manager.signinSilent().finally(() => {
          renewal = undefined;
        });
        const next = await renewal;
        if (!next || !active() || next.expired) throw new Unauthorized('Sign in again.');
        user = next;
      } catch {
        throw new Unauthorized('Sign in again.');
      }
    }
    return user.access_token;
  }

  async function end() {
    if (ended) return;
    ended = true;
    takeHint();
    try {
      await renewal?.catch(() => null);
      await manager.revokeTokens(['refresh_token']);
    } catch {
      /* Clear local and hosted sessions even if revocation is offline. */
    } finally {
      await manager.removeUser();
      const query = new URLSearchParams({ client_id: manager.settings.client_id, logout_uri: redirect });
      location.replace(origin + '/logout?' + query);
    }
  }

  // The API authorizer validates the access token before any organizer UI is mounted.
  try {
    const { alias } = await request<{ alias: string }>(access, 'me');
    if (!alias || alias !== user.profile.sub)
      throw new SignInError('The account returned by the album did not match your sign-in. (ADMIN-IDENTITY)');
    if (!active()) throw new Unauthorized('Sign in again.');
    remember();
    return { access, activity, active, end, label: user.profile.email || 'Organizer' };
  } catch (error) {
    await manager.removeUser();
    if (error instanceof SignInError) throw error;
    if (error instanceof Unauthorized) throw new SignInError('Your sign-in session expired. (LOGIN-EXPIRED)');
    throw new SignInError('Could not reach the album to confirm your account. (ADMIN-NETWORK)');
  }
}

export type Session = Awaited<ReturnType<typeof finish>>;

// Consume either the callback or the reload hint synchronously, including under StrictMode.
export function startSession() {
  const url = new URL(location.href);
  const hint = takeHint();
  if (url.searchParams.has('code') || url.searchParams.has('error')) {
    history.replaceState(null, '', '/admin');
    return finish(url.href);
  }
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (hint && navigation?.type === 'reload') {
    return signIn(hint).then(() => undefined);
  }
}
