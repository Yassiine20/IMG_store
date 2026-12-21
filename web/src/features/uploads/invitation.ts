const key = 'wedding-invite';

export function forgetInvite() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* Storage is optional. */
  }
}

export function readInvite() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has('invite')) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
  const token = params.get('invite')!;
  history.replaceState(history.state, '', location.pathname + location.search);
  forgetInvite();
  if (params.getAll('invite').length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return token;
}

export function rememberInvite(token: string) {
  try {
    sessionStorage.setItem(key, token);
  } catch {
    /* Remains in memory. */
  }
}
