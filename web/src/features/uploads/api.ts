import type { Guest, Prepared, Result, Settings } from './types';

export class Failure extends Error {
  constructor(message: string, readonlyStatus = 0, delay = 0) {
    super(message);
    this.status = readonlyStatus;
    this.delay = delay;
  }
  status: number;
  delay: number;
}

export function pause(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

export function backoff(attempt: number, delay = 0) {
  return Math.max(delay, 500 * 2 ** attempt + Math.random() * 300);
}

async function request(path: string, options: RequestInit = {}) {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base) throw new Failure('Uploads are currently unavailable.', 503);
  for (let attempt = 0; ; attempt++) {
    let error: Failure;
    try {
      const response = await fetch(base + path, {
        ...options, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000),
      });
      if (response.ok) return await response.json();
      const after = response.headers.get('retry-after');
      const delay = after ? Number(after) * 1000 || Date.parse(after) - Date.now() || 0 : 0;
      error = new Failure('Could not contact the album. Please retry.', response.status, delay);
    } catch {
      error = new Failure('Check your connection and try again.');
    }
    if (attempt >= 2 || (error.status && error.status < 500 && error.status !== 429)) throw error;
    await pause(backoff(attempt, error.delay));
  }
}

export async function verifyInvite(token: string) {
  const result: { verified: boolean; event: string; uploadDeadline: string } = await request('/invite/verify', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  });
  if (result.verified !== true || !['rehearsal', 'wedding'].includes(result.event) ||
      !Number.isFinite(Date.parse(result.uploadDeadline))) throw new Failure('Verification unavailable', 503);
  return result;
}

export async function settings(): Promise<Settings> {
  const config: Settings = await request('/config');
  const limits = [config.maxImageBytes, config.maxVideoBytes, config.maxBatchSize,
    config.maxConcurrentUploads, config.presignTtlSeconds];
  if (!limits.every(value => Number.isSafeInteger(value) && value > 0) ||
      typeof config.uploadsOpen !== 'boolean' || !Number.isFinite(Date.parse(config.uploadDeadline)) ||
      !Array.isArray(config.acceptedContentTypes) || !config.acceptedContentTypes.every(t => typeof t === 'string')) {
    throw new Failure('Album settings unavailable.');
  }
  config.clockOffset = (Date.parse(config.serverTime) || Date.now()) - Date.now();
  return config;
}

export async function authorize(files: Prepared[], token: string, guest: Guest): Promise<Result[]> {
  const response = await request('/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ ...guest, files: files.map(({ id, file, checksumSha256 }) => ({
      uploadId: id, filename: file.name, contentType: file.type, sizeBytes: file.size, checksumSha256,
    })) }),
  });
  const results: Result[] = response.results;
  if (!Array.isArray(results) || results.length !== files.length ||
      results.some((r, i) => r.index !== i || r.uploadId !== files[i].id)) {
    throw new Failure('Unexpected authorization response.');
  }
  return results;
}
