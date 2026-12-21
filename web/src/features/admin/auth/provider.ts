import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { jsonRequest } from '../../../shared/http';

export const redirect = location.origin + '/admin';
export async function provider() {
  const { issuer, origin, clientId, scope } = await jsonRequest<{
    issuer: string;
    origin: string;
    clientId: string;
    scope: string;
  }>('/auth/config', { timeoutMs: 15000 });
  if (
    typeof clientId !== 'string' ||
    !/^https:\/\/cognito-idp\.eu-west-3\.amazonaws\.com\/eu-west-3_[a-zA-Z0-9]+$/.test(issuer) ||
    !/^https:\/\/wedding-album-[a-f0-9]{20}\.auth\.eu-west-3\.amazoncognito\.com$/.test(origin) ||
    !/^[a-z0-9]{1,128}$/.test(clientId) ||
    scope !== 'album/admin'
  )
    throw new Error('Invalid login configuration');

  const manager = new UserManager({
    authority: issuer,
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email ' + scope,
    disablePKCE: false,
    metadata: {
      issuer,
      authorization_endpoint: origin + '/oauth2/authorize',
      token_endpoint: origin + '/oauth2/token',
      revocation_endpoint: origin + '/oauth2/revoke',
    },
    // PKCE transaction state survives the redirect. Tokens stay in memory.
    stateStore: new WebStorageStateStore({ store: sessionStorage, prefix: 'album.oidc.' }),
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    loadUserInfo: false,
    automaticSilentRenew: false,
    monitorSession: false,
    requestTimeoutInSeconds: 10,
    staleStateAgeInSeconds: 900,
  });
  return { manager, origin };
}

export type ResumeHint = { subject: string; until: number };

export async function signIn(resume?: ResumeHint) {
  const { manager } = await provider();
  await manager.clearStaleState();
  await manager.signinRedirect({
    prompt: resume ? 'none' : 'login',
    nonce: crypto.randomUUID(),
    // oidc-client-ts associates this with the local PKCE transaction.
    state: resume,
    redirectMethod: resume ? 'replace' : 'assign',
  });
}
