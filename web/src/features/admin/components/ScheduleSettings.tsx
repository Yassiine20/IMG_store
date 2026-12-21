import type { SettingsFields } from '../hooks/useSettings';
import { localTime, utcTime } from '../../../shared/schedule';

export function ScheduleSettings({ busy, draft, edit, canResume }: SettingsFields & { canResume: boolean }) {
  return (
    <fieldset disabled={busy}>
      <legend>Event schedule</legend>
      <p>All times are in Tunisia. Leave opening blank to allow uploads immediately.</p>
      <div className="settings-pair">
        <label>
          Opening time
          <input
            type="datetime-local"
            step="1"
            value={draft.opensAt ? localTime(draft.opensAt) : ''}
            onChange={(e) => edit({ opensAt: e.target.value ? utcTime(e.target.value) : null })}
          />
        </label>
        <label>
          Closing deadline
          <input
            type="datetime-local"
            step="1"
            required
            value={draft.uploadDeadline ? localTime(draft.uploadDeadline) : ''}
            onChange={(e) => edit({ uploadDeadline: utcTime(e.target.value) })}
          />
        </label>
      </div>
      {canResume && (
        <label>
          <input
            type="checkbox"
            checked={!draft.paused}
            onChange={(e) => edit({ paused: !e.target.checked })}
          />{' '}
          Resume with the new deadline
        </label>
      )}
    </fieldset>
  );
}
