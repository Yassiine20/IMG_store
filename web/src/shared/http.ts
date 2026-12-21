export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code?: string,
    readonly retryAfterMs = 0
  ) {
    super(message);
  }
}

type Options = {
  timeoutMs: number;
  signal?: AbortSignal;
  token?: string;
  body?: object;
  method?: 'GET' | 'POST';
  legacyErrorCode?: (message: string) => string | undefined;
};
function retryDelay(header: string | null) {
  if (!header) return 0;
  const seconds = Number(header);
  return Math.max(0, Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now() || 0);
}

export async function jsonRequest<T>(
  path: string,
  { timeoutMs, signal, token, body, method, legacyErrorCode }: Options
): Promise<T> {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base) throw new ApiError('The album API is unavailable.', 503, 'NO_API');
  const timeout = AbortSignal.timeout(timeoutMs);
  const headers = new Headers();
  if (token !== undefined) headers.set('Authorization', 'Bearer ' + token);
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch(base + path, {
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers,
    method: method ?? (body ? 'POST' : 'GET'),
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    const code =
      detail?.code ??
      detail?.error?.code ??
      (typeof detail?.error === 'string' ? legacyErrorCode?.(detail.error) : undefined);
    throw new ApiError(
      'Unable to load the album. Please retry.',
      response.status,
      typeof code === 'string' ? code : undefined,
      retryDelay(response.headers.get('retry-after'))
    );
  }
  return response.json();
}
