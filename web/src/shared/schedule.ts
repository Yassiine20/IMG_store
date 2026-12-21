export type EventStatus = 'scheduled' | 'paused' | 'open' | 'closed';
export type Messages = Record<'welcome' | 'scheduled' | 'paused' | 'thanks' | 'closed', string>;
export type Controls = {
  opensAt: string | null;
  uploadDeadline: string;
  paused: boolean;
  countdown: boolean;
  photosOnly: boolean;
  maxImageBytes: number;
  maxVideoBytes: number;
  messages: Messages;
};

const tunis = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Africa/Tunis',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function localTime(iso: string) {
  return tunis.format(new Date(iso)).replace(' ', 'T');
}

// Apply Tunis's offset at the chosen date, independently of the phone's timezone.
export function utcTime(local: string) {
  const wall = Date.parse(local + 'Z');
  if (!Number.isFinite(wall)) return '';
  const offset = Date.parse(localTime(new Date(wall).toISOString()) + 'Z') - wall;
  const iso = new Date(wall - offset).toISOString();
  return localTime(iso).slice(0, local.length) === local ? iso : '';
}

export function remaining(target: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(target) - now) / 1000));
  const units = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  return (
    (seconds >= 86400 ? Math.floor(seconds / 86400) + 'd ' : '') +
    units.map((n) => String(n).padStart(2, '0')).join(':')
  );
}

export const display = (iso: string) => localTime(iso).replace('T', ' ');
