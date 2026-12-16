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

export async function request<T>(key: string, path: string, signal?: AbortSignal, body?: object): Promise<T> {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base) throw new Error('The album API is unavailable.');
  const timeout = AbortSignal.timeout(30000);
  const response = await fetch(base + '/admin/' + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) throw new Unauthorized('Check your organizer key.');
  if (response.status === 409 && path === 'settings') throw new Error('Another organizer changed these settings. Reload the latest version before editing again.');
  if (response.status === 400 && path === 'settings') throw new Error('Check the dates, messages and size limits before saving.');
  if (response.status === 429) throw new Error('Too many requests. Wait a moment and retry.');
  if (!response.ok) throw new Error('Unable to load the album. Please retry.');
  return response.json();
}

export const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB'
  : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1000) + ' KB';
