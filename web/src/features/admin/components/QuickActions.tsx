import { display, remaining, type Controls } from '../../../shared/schedule';
import type { Snapshot } from '../hooks/useSettings';

export function QuickActions({
  saved,
  now,
  busy,
  dirty,
  save,
}: {
  saved: Snapshot;
  now: number;
  busy: boolean;
  dirty: boolean;
  save: (values: Controls) => Promise<void>;
}) {
  const current = saved.values;
  const closed = Date.parse(current.uploadDeadline) <= now;
  const scheduled = current.opensAt && Date.parse(current.opensAt) > now;
  const state = closed
    ? 'Closed'
    : saved.suspended || current.paused
      ? 'Paused'
      : scheduled
        ? 'Scheduled'
        : 'Open';
  return (
    <div className="schedule-status">
      <div>
        <strong data-state={state}>{state}</strong>
        {state === 'Scheduled' && current.opensAt && <span>Opens in {remaining(current.opensAt, now)}</span>}
        {state === 'Open' && <span>Closes in {remaining(current.uploadDeadline, now)}</span>}
      </div>
      <p>Deadline · {display(current.uploadDeadline)} Tunisia time</p>
      {saved.suspended && <p>Uploads are suspended by the infrastructure administrator.</p>}
      <div className="album-tools">
        {!closed && (
          <button
            disabled={busy || dirty || saved.suspended}
            onClick={() => void save({ ...current, paused: !current.paused })}
          >
            {current.paused ? 'Resume uploads' : 'Pause uploads'}
          </button>
        )}
        {[1, 24, 168].map((hours) => (
          <button
            key={hours}
            disabled={busy || dirty || saved.suspended}
            onClick={() => {
              const base = Math.max(now, Date.parse(current.uploadDeadline));
              void save({
                ...current,
                paused: closed ? false : current.paused,
                uploadDeadline: new Date(base + hours * 3600000).toISOString(),
              });
            }}
          >
            {closed ? 'Reopen for ' : '+'}
            {hours === 168 ? '7 days' : hours === 24 ? '24 hours' : '1 hour'}
          </button>
        ))}
      </div>
      <small>
        {dirty
          ? 'Save or cancel your edits to use quick actions.'
          : 'Quick actions apply immediately. Approved uploads can still finish.'}
      </small>
    </div>
  );
}
