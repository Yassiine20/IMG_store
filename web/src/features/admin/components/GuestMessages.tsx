import type { SettingsFields } from '../hooks/useSettings';
import { useState } from 'react';
import type { Messages } from '../../../shared/schedule';
import { MESSAGE_LIMIT } from '../../../shared/constants';

const labels: Record<keyof Messages, string> = {
  welcome: 'Welcome',
  scheduled: 'Before opening',
  paused: 'Paused',
  thanks: 'Thank you',
  closed: 'Closed',
};

export function GuestMessages({ busy, draft, edit }: SettingsFields) {
  const [preview, choose] = useState<keyof Messages>('welcome');
  return (
    <fieldset disabled={busy}>
      <legend>Guest experience</legend>
      <label>
        <input
          type="checkbox"
          checked={draft.countdown}
          onChange={(e) => edit({ countdown: e.target.checked })}
        />{' '}
        Show countdown
      </label>
      <div className="album-tools">
        {(Object.keys(labels) as (keyof Messages)[]).map((key) => (
          <button key={key} type="button" aria-pressed={key === preview} onClick={() => choose(key)}>
            {labels[key]}
          </button>
        ))}
      </div>
      <label>
        {labels[preview]} message
        <textarea
          dir="auto"
          rows={3}
          value={draft.messages[preview]}
          onChange={(e) => edit({ messages: { ...draft.messages, [preview]: e.target.value } })}
        />
      </label>
      <small>
        {[...draft.messages[preview]].length} / {MESSAGE_LIMIT}
      </small>
      <div className="message-preview">
        <small>Guest preview</small>
        <p dir="auto">{draft.messages[preview]}</p>
      </div>
    </fieldset>
  );
}
