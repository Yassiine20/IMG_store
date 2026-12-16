import { InMemoryWebStorage, UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { request, Unauthorized } from './api';

const redirect = location.origin + '/admin';
const idleLimit = 30 * 60 * 1000;

async function provider() {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base) throw new Error('Missing API');
  const response = await fetch(base + '/auth/config', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Login configuration unavailable');
  const { issuer, origin, clientId, scope } = await response.json();
  if (typeof clientId !== 'string' ||
      !/^https:\/\/cognito-idp\.eu-west-3\.amazonaws\.com\/eu-west-3_[a-zA-Z0-9]+$/.test(issuer) ||
      !/^https:\/\/wedding-album-[a-f0-9]{20}\.auth\.eu-west-3\.amazoncognito\.com$/.test(origin) ||
      !/^[a-z0-9]{1,128}$/.test(clientId) || scope !== 'album/admin') throw new Error('Invalid login configuration');

  const manager = new UserManager({
    authority: issuer, client_id: clientId, redirect_uri: redirect,
    response_type: 'code', scope: 'openid email ' + scope, disablePKCE: false,
    metadata: {
      issuer, authorization_endpoint: origin + '/oauth2/authorize',
      token_endpoint: origin + '/oauth2/token', revocation_endpoint: origin + '/oauth2/revoke',
    },
    // Only the short-lived PKCE transaction survives the top-level redirect.
    stateStore: new WebStorageStateStore({ store: sessionStorage, prefix: 'album.oidc.' }),
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    loadUserInfo: false, automaticSilentRenew: false, monitorSession: false,
    requestTimeoutInSeconds: 10, staleStateAgeInSeconds: 900,
  });
  return { manager, origin };
}

export async function signIn() {
  const { manager } = await provider();
  await manager.clearStaleState();
  await manager.signinRedirect({ prompt: 'login', nonce: crypto.randomUUID() });
}

async function finish(url: string) {
  const { manager, origin } = await provider();
  let user = await manager.signinRedirectCallback(url);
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
    if (!active()) throw new Unauthorized();
    if ((user.expires_in ?? 0) <= 60) {
      if (!user.refresh_token) throw new Unauthorized();
      try {
        // Concurrent gallery, settings and stats requests share a single renewal.
        renewal ??= manager.signinSilent().finally(() => { renewal = undefined; });
        const next = await renewal;
        if (!next || !active() || next.expired) throw new Unauthorized();
        user = next;
      } catch {
        throw new Unauthorized();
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
    } catch { /* Clear local and hosted sessions even if revocation is offline. */ }
    finally {
      await manager.removeUser();
      const query = new URLSearchParams({ client_id: manager.settings.client_id, logout_uri: redirect });
      location.replace(origin + '/logout?' + query);
    }
  }

  // The API authorizer validates the access token before any organizer UI is mounted.
  try {
    const { alias } = await request<{alias: string}>(access, 'me');
    if (!alias || alias !== user.profile.sub) throw new Unauthorized();
    return { access, activity, active, end, label: user.profile.email || 'Organizer' };
  } catch (error) {
    await manager.removeUser();
    throw error;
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
