import { ApiError, jsonRequest } from '../../shared/http';
import type { Guest, Prepared, Result, Settings } from './types';

export class Failure extends ApiError {
  constructor(
    message: string,
    status = 0,
    readonly delay = 0,
    code?: string
  ) {
    super(message, status, code, delay);
  }
}

export function pause(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function backoff(attempt: number, delay = 0) {
  return Math.max(delay, 500 * 2 ** attempt + Math.random() * 300);
}

async function request<T>(
  path: string,
  options: { signal?: AbortSignal; token?: string; body?: object; method?: 'POST' } = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    options.signal?.throwIfAborted();
    try {
      return await jsonRequest<T>(path, { ...options, timeoutMs: 25000 });
    } catch (reason) {
      options.signal?.throwIfAborted();
      if (reason instanceof ApiError && reason.code === 'NO_API')
        throw new Failure('Uploads are currently unavailable.', 503);
      const error =
        reason instanceof ApiError
          ? new Failure(
              'Could not contact the album. Please retry.',
              reason.status,
              reason.retryAfterMs,
              reason.code
            )
          : new Failure('Check your connection and try again.');
      if (attempt >= 2 || (error.status && error.status < 500 && error.status !== 429)) throw error;
      await pause(backoff(attempt, error.delay));
    }
  }
}

export async function verifyInvite(
  token: string,
  signal?: AbortSignal,
  allowedEvents: readonly string[] = ['rehearsal', 'wedding']
) {
  const result: { verified: boolean; event: string; uploadDeadline: string } = await request(
    '/invite/verify',
    {
      method: 'POST',
      token,
      signal,
    }
  );
  if (
    result.verified !== true ||
    !allowedEvents.includes(result.event) ||
    !Number.isFinite(Date.parse(result.uploadDeadline))
  )
    throw new Failure('Verification unavailable', 503);
  return result;
}

export async function settings(signal?: AbortSignal): Promise<Settings> {
  const config: Settings = await request('/config', { signal });
  const limits = [
    config.maxImageBytes,
    config.maxVideoBytes,
    config.maxBatchSize,
    config.maxConcurrentUploads,
    config.presignTtlSeconds,
  ];
  if (
    !limits.every((value) => Number.isSafeInteger(value) && value > 0) ||
    typeof config.uploadsOpen !== 'boolean' ||
    !Number.isFinite(Date.parse(config.uploadDeadline)) ||
    !Array.isArray(config.acceptedContentTypes) ||
    !config.acceptedContentTypes.every((t) => typeof t === 'string')
  ) {
    throw new Failure('Album settings unavailable.');
  }
  config.clockOffset = (Date.parse(config.serverTime) || Date.now()) - Date.now();
  return config;
}

export async function authorize(files: Prepared[], token: string, guest: Guest): Promise<Result[]> {
  const response = await request<{ results: Result[] }>('/uploads', {
    method: 'POST',
    token,
    body: {
      ...guest,
      files: files.map(({ id, file, checksumSha256 }) => ({
        uploadId: id,
        filename: file.name,
        contentType: file.type,
        sizeBytes: file.size,
        checksumSha256,
      })),
    },
  });
  const results: Result[] = response.results;
  if (
    !Array.isArray(results) ||
    results.length !== files.length ||
    results.some((r, i) => r.index !== i || r.uploadId !== files[i].id)
  ) {
    throw new Failure('Unexpected authorization response.');
  }
  return results;
}
