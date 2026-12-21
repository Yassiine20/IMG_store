import { ApiError } from '../../../shared/http';

export class Unauthorized extends ApiError {}
export class SignInError extends ApiError {}
export function exchangeError(error: unknown) {
  // Classify locally. Raw OAuth errors may contain sensitive callback data.
  if (error && typeof error === 'object' && 'error' in error && error.error === 'login_required')
    return new SignInError('Your sign-in session expired. Please sign in again. (LOGIN-EXPIRED)');
  if (
    error instanceof Error &&
    /No matching state|No state in response|State does not match/.test(error.message)
  )
    return new SignInError(
      'Start from “Sign in securely” in this tab. Enrollment links only set up your account. (LOGIN-STATE)'
    );
  if (error instanceof Error && error.message.includes('nonce'))
    return new SignInError(
      'The sign-in response did not match your session. Please start again. (LOGIN-NONCE)'
    );
  if (error instanceof TypeError || error instanceof DOMException)
    return new SignInError('Your browser could not reach the sign-in service. (LOGIN-NETWORK)');
  if (error && typeof error === 'object' && 'error' in error && error.error === 'invalid_grant')
    return new SignInError(
      'This sign-in code expired or was already used. Please sign in again. (LOGIN-CODE)'
    );
  return new SignInError('Cognito could not complete the sign-in exchange. (LOGIN-EXCHANGE)');
}

export function accountError({ status, code }: ApiError) {
  if (code === 'ORGANIZER_CONTEXT_REJECTED')
    return new SignInError(
      'The album could not verify your organizer permissions. (ADMIN-CLAIMS)',
      status,
      code
    );
  if (status === 401)
    return new SignInError('The API rejected your sign-in token. (ADMIN-401)', status, code);
  if (status === 403)
    return new SignInError('This session lacks permission to open the album. (ADMIN-403)', status, code);
  if (status === 429)
    return new SignInError('Please wait a minute before signing in again. (ADMIN-429)', status, code);
  return new SignInError('The album could not confirm your account. (ADMIN-' + status + ')', status, code);
}
