export type Access = () => Promise<string>;
export type Collection = 'rehearsal' | 'wedding';
export type Filter = 'all' | 'image' | 'video';
export type Original = {
  id: string; name: string; kind: Exclude<Filter, 'all'>;
  senderName?: string | null; message?: string | null;
  bytes: number; modified: string; url?: string;
};
export type Page = { items: Original[]; next: string | null };
export type Stats = { image: number; video: number; bytes: number; latest: string | null };

export class Unauthorized extends Error {}
export class SignInError extends Error {}
export class InvitationConflict extends Error {}

export async function request<T>(access: Access, path: string, signal?: AbortSignal, body?: object): Promise<T> {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base) throw new Error('The album API is unavailable.');
  const token = await access();
  const timeout = AbortSignal.timeout(30000);
  const response = await fetch(base + '/admin/' + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (path === 'me' && !response.ok) {
    const detail = await response.json().catch(() => null);
    if (detail?.code === 'ORGANIZER_CONTEXT_REJECTED')
      throw new SignInError('The album could not verify your organizer permissions. (ADMIN-CLAIMS)');
    if (response.status === 401) throw new SignInError('The API rejected your sign-in token. (ADMIN-401)');
    if (response.status === 403) throw new SignInError('This session lacks permission to open the album. (ADMIN-403)');
    if (response.status === 429) throw new SignInError('Please wait a minute before signing in again. (ADMIN-429)');
    throw new SignInError('The album could not confirm your account. (ADMIN-' + response.status + ')');
  }
  if (response.status === 401 || response.status === 403) throw new Unauthorized('Sign in again.');
  if (response.status === 409 && path === 'invitation') {
    const detail = await response.json().catch(() => null);
    throw new InvitationConflict(detail?.error === 'Rehearsal is not active'
      ? 'The rehearsal invitation is unavailable while another event is active.'
      : 'The saved QR code does not match the active invitation. Check the rehearsal invitation hash before deploying again.');
  }
  if (response.status === 409 && path === 'settings') throw new Error('Another organizer changed these settings. Reload the latest version before editing again.');
  if (response.status === 400 && path === 'settings') throw new Error('Check the dates, messages and size limits before saving.');
  if (response.status === 429) throw new Error('Too many requests. Wait a moment and retry.');
  if (!response.ok) throw new Error('Unable to load the album. Please retry.');
  return response.json();
}

export const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB'
  : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1000) + ' KB';
