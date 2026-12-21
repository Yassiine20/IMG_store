import { ScheduleSettings } from './ScheduleSettings';
import { GuestMessages } from './GuestMessages';
import { UploadSettings } from './UploadSettings';
import { QuickActions } from './QuickActions';
import { useSettings } from '../hooks/useSettings';
import type { AdminProps } from '../api';
import { display } from '../../../shared/schedule';
import LiveStats from './LiveStats';

export default function SettingsPanel({ access, logout }: AdminProps) {
  const {
    saved,
    draft,
    now,
    busy,
    error,
    notice,
    problem,
    save,
    edit,
    cancel,
    restoreDefaults,
    reloadSettings,
  } = useSettings({ access, logout });
  const feedback = (
    <div className="settings-feedback">
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" disabled={busy} onClick={reloadSettings}>
            Reload settings
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
  if (!saved || !draft) return error ? feedback : <p role="status">Loading settings…</p>;

  const current = saved.values;
  const closed = Date.parse(current.uploadDeadline) <= now;
  const dirty = draft !== current;
  return (
    <section className="settings-panel">
      <p className="eyebrow">Active collection · {saved.event}</p>
      <h1>Album settings</h1>
      <QuickActions saved={saved} now={now} busy={busy} dirty={dirty} save={save} />
      <LiveStats key={saved.event} collection={saved.event} access={access} logout={logout} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(draft);
        }}
      >
        <ScheduleSettings busy={busy} draft={draft} edit={edit} canResume={closed && current.paused} />
        <GuestMessages busy={busy} draft={draft} edit={edit} />
        <UploadSettings busy={busy} draft={draft} edit={edit} />
        <small>
          {saved.updatedAt &&
            'Last saved by ' + saved.updatedBy + ' · ' + display(saved.updatedAt) + ' (Tunisia)'}
        </small>
        {problem && <p role="alert">{problem}</p>}
        <div className="album-tools">
          <button className="primary" disabled={busy || !dirty || !!problem}>
            Save changes
          </button>
          <button type="button" disabled={busy || !dirty} onClick={cancel}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={restoreDefaults}>
            Reset to defaults
          </button>
        </div>
      </form>
      {feedback}
    </section>
  );
}
