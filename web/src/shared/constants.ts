export const GUEST_POLL_MS = 60_000;

// Draw a fresh delay on each refresh so guests who scan together drift apart.
export function nextGuestPollMs() {
  return Math.round(GUEST_POLL_MS * (0.8 + Math.random() * 0.4));
}
export const ADMIN_POLL_MS = 60_000;
export const NAME_LIMIT = 80;
export const NOTE_LIMIT = 200;
export const MESSAGE_LIMIT = 300;
