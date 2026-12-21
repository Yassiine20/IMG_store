import type { User } from 'oidc-client-ts';
import { request } from '../api';
import { provider, redirect } from './provider';
import { SignInError, Unauthorized, exchangeError } from './errors';

const idleLimit = 30 * 60 * 1000;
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
  let until = Date.now() + idleLimit;
  let renewal: Promise<User | null> | undefined;
  let ended = false;
  function active() {
    return !ended && Date.now() < until;
  }
  function activity() {
    if (active()) until = Date.now() + idleLimit;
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
    return { access, activity, active, end, label: user.profile.email || 'Organizer' };
  } catch (error) {
    await manager.removeUser();
    if (error instanceof SignInError) throw error;
    if (error instanceof Unauthorized) throw new SignInError('Your sign-in session expired. (LOGIN-EXPIRED)');
    throw new SignInError('Could not reach the album to confirm your account. (ADMIN-NETWORK)');
  }
}

export type Session = Awaited<ReturnType<typeof finish>>;

// Consume the callback once, even under React StrictMode. Strip query data before fetching.
export function takeCallback() {
  const url = new URL(location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return;
  history.replaceState(null, '', '/admin');
  return finish(url.href);
}
