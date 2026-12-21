import { ApiError, jsonRequest } from '../../shared/http';
import { Unauthorized, accountError } from './auth/errors';

export { Unauthorized } from './auth/errors';
export type AdminProps = { access: Access; logout: () => void };
export type Access = () => Promise<string>;
export type Collection = 'rehearsal' | 'wedding';
export type Filter = 'all' | 'image' | 'video';
export type Original = {
  id: string;
  name: string;
  kind: Exclude<Filter, 'all'>;
  senderName?: string | null;
  message?: string | null;
  bytes: number;
  modified: string;
  url?: string;
};
export type Page = { items: Original[]; next: string | null };
export type Stats = { image: number; video: number; bytes: number; latest: string | null };

export class InvitationConflict extends ApiError {}
export async function request<T>(
  access: Access,
  path: string,
  signal?: AbortSignal,
  body?: object
): Promise<T> {
  const token = await access();
  try {
    return await jsonRequest<T>('/admin/' + path, {
      token,
      signal,
      body,
      timeoutMs: 30000,
      legacyErrorCode: (message) =>
        message === 'Rehearsal is not active' ? 'INACTIVE_REHEARSAL' : undefined,
    });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === 'NO_API') throw error;
    if (path === 'me') throw accountError(error);
    const { status, code } = error;
    if (status === 401 || status === 403) throw new Unauthorized('Sign in again.', status, code);
    if (status === 409 && path === 'invitation') {
      throw new InvitationConflict(
        code === 'INACTIVE_REHEARSAL'
          ? 'The rehearsal invitation is unavailable while another event is active.'
          : 'The saved QR code does not match the active invitation. Check the rehearsal invitation hash before deploying again.',
        status,
        code
      );
    }
    if (status === 409 && path === 'settings')
      throw new ApiError(
        'Another organizer changed these settings. Reload the latest version before editing again.',
        status,
        code
      );
    if (status === 400 && path === 'settings')
      throw new ApiError('Check the dates, messages and size limits before saving.', status, code);
    if (status === 429) throw new ApiError('Too many requests. Wait a moment and retry.', status, code);
    throw error;
  }
}
