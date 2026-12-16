import { useEffect, useState } from 'react';
import { localTime, remaining, utcTime, type Controls, type Messages } from '../schedule';
import LiveStats from './LiveStats';
import { type Access, request, Unauthorized, type Collection } from './api';

type Snapshot = {
  event: Collection;
  revision: number;
  values: Controls;
  defaults: Omit<Controls, 'uploadDeadline'>;
  updatedBy: string | null;
  updatedAt: string | null;
  serverTime: string;
  suspended: boolean;
};

const labels: Record<keyof Messages, string> = {
  welcome: 'Welcome', scheduled: 'Before opening', paused: 'Paused', thanks: 'Thank you', closed: 'Closed',
};
const display = (iso: string) => localTime(iso).replace('T', ' ');

function validation(draft: Controls, original: Controls, now: number) {
  const end = Date.parse(draft.uploadDeadline);
  if (!Number.isFinite(end)) return 'Choose a closing date and time.';
  if (draft.opensAt !== null && !(Date.parse(draft.opensAt) < end)) return 'Opening must come before closing.';
  if (end <= now && (draft.uploadDeadline !== original.uploadDeadline || (original.paused && !draft.paused)))
    return 'Choose a future deadline to reopen.';
  if (Object.values(draft.messages).some(text => !text.trim() || [...text].length > 300))
    return 'Each message needs 1–300 characters.';
  if (draft.maxImageBytes < 1e6 || draft.maxImageBytes > 100e6 || draft.maxVideoBytes < 1e6 || draft.maxVideoBytes > 1000e6)
    return 'Use 1–100 MB for photos and 1–1,000 MB for videos.';
}

export default function SettingsPanel({ access, logout }: { access: Access; logout: () => void }) {
  const [saved, setSaved] = useState<Snapshot>();
  const [draft, setDraft] = useState<Controls>();
  const [offset, setOffset] = useState(0);
  const [time, tick] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [notice, report] = useState('');
  const [error, fail] = useState('');
  const [preview, choose] = useState<keyof Messages>('welcome');
  const [reload, retry] = useState(0);

  function accept(result: Snapshot) {
    fail('');
    setSaved(result);
    setDraft(result.values);
    setOffset(Date.parse(result.serverTime) - Date.now());
    tick(Date.now());
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let loading = false;
    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const result = await request<Snapshot>(access, 'settings', signal);
        if (signal.aborted) return;
        if (!saved || (draft === saved.values && saved.revision !== result.revision)) accept(result);
        else if (result.revision !== saved.revision) fail('Settings changed elsewhere. Reload the latest version.');
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof Unauthorized) logout();
        else fail('Could not refresh settings. Please reload.');
      } finally { loading = false; }
    }
    if (!saved) void load();
    function poll() { if (!busy) void load(); }
    const timer = window.setInterval(poll, 60000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [access, logout, saved, draft, busy, reload]);

  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const now = time + offset;
  const feedback = <div className="settings-feedback">
    {error && <p role="alert">{error} <button type="button" disabled={busy} onClick={() => {
      setSaved(undefined); setDraft(undefined); fail(''); report(''); retry(n => n + 1);
    }}>Reload settings</button></p>}
    {notice && <p role="status">{notice}</p>}
  </div>;
  if (!saved || !draft) return error ? feedback : <p role="status">Loading settings…</p>;

  const current = saved.values;
  const closed = Date.parse(current.uploadDeadline) <= now;
  const scheduled = current.opensAt && Date.parse(current.opensAt) > now;
  const state = closed ? 'Closed' : saved.suspended || current.paused ? 'Paused' : scheduled ? 'Scheduled' : 'Open';
  const dirty = draft !== current;
  const problem = validation(draft, current, now);
  function edit(patch: Partial<Controls>) {
    setDraft(old => old && { ...old, ...patch });
    report('');
  }

  async function save(values: Controls) {
    if (!saved || busy || validation(values, current, now)) return;
    if (values.paused && !current.paused && !confirm('Pause new uploads? Previously approved uploads may still finish.')) return;
    if (Date.parse(values.uploadDeadline) < Date.parse(current.uploadDeadline) &&
        !confirm('Shorten the deadline to ' + display(values.uploadDeadline) + ' Tunisia time?')) return;
    setBusy(true); report(''); fail('');
    try {
      const result = await request<Snapshot>(access, 'settings', undefined, {
        event: saved.event, revision: saved.revision, values,
      });
      accept(result);
      report('Settings saved.');
    } catch (reason) {
      if (reason instanceof Unauthorized) logout();
      else fail(reason instanceof Error ? reason.message : 'Could not save. Please retry.');
    } finally { setBusy(false); }
  }

  return <section className="settings-panel">
    <p className="eyebrow">Active collection · {saved.event}</p>
    <h1>Album settings</h1>
    <div className="schedule-status">
      <div><strong data-state={state}>{state}</strong>
        {state === 'Scheduled' && current.opensAt && <span>Opens in {remaining(current.opensAt, now)}</span>}
        {state === 'Open' && <span>Closes in {remaining(current.uploadDeadline, now)}</span>}
      </div>
      <p>Deadline · {display(current.uploadDeadline)} Tunisia time</p>
      {saved.suspended && <p>Uploads are suspended by the infrastructure administrator.</p>}
      <div className="album-tools">
        {!closed && <button disabled={busy || dirty || saved.suspended}
          onClick={() => void save({ ...current, paused: !current.paused })}>
          {current.paused ? 'Resume uploads' : 'Pause uploads'}</button>}
        {[1, 24, 168].map(hours => <button key={hours} disabled={busy || dirty || saved.suspended} onClick={() => {
          const base = Math.max(now, Date.parse(current.uploadDeadline));
          void save({ ...current, paused: closed ? false : current.paused,
            uploadDeadline: new Date(base + hours * 3600000).toISOString() });
        }}>{closed ? 'Reopen for ' : '+'}{hours === 168 ? '7 days' : hours === 24 ? '24 hours' : '1 hour'}</button>)}
      </div>
      <small>{dirty ? 'Save or cancel your edits to use quick actions.' :
        'Quick actions apply immediately. Approved uploads can still finish.'}</small>
    </div>
    <LiveStats key={saved.event} collection={saved.event} access={access} logout={logout} />
    <form onSubmit={event => { event.preventDefault(); void save(draft); }}>
      <fieldset disabled={busy}>
        <legend>Event schedule</legend>
        <p>All times are in Tunisia. Leave opening blank to allow uploads immediately.</p>
        <div className="settings-pair">
          <label>Opening time<input type="datetime-local" step="1" value={draft.opensAt ? localTime(draft.opensAt) : ''}
            onChange={e => edit({ opensAt: e.target.value ? utcTime(e.target.value) : null })} /></label>
          <label>Closing deadline<input type="datetime-local" step="1" required
            value={draft.uploadDeadline ? localTime(draft.uploadDeadline) : ''}
            onChange={e => edit({ uploadDeadline: utcTime(e.target.value) })} /></label>
        </div>
        {closed && current.paused && <label><input type="checkbox" checked={!draft.paused}
          onChange={e => edit({paused: !e.target.checked})} /> Resume with the new deadline</label>}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Guest experience</legend>
        <label><input type="checkbox" checked={draft.countdown} onChange={e => edit({ countdown: e.target.checked })} /> Show countdown</label>
        <div className="album-tools">{(Object.keys(labels) as (keyof Messages)[]).map(key =>
          <button key={key} type="button" aria-pressed={key === preview} onClick={() => choose(key)}>{labels[key]}</button>)}</div>
        <label>{labels[preview]} message
          <textarea dir="auto" rows={3} value={draft.messages[preview]}
            onChange={e => edit({ messages: { ...draft.messages, [preview]: e.target.value } })} /></label>
        <small>{[...draft.messages[preview]].length} / 300</small>
        <div className="message-preview"><small>Guest preview</small><p dir="auto">{draft.messages[preview]}</p></div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Upload settings</legend>
        <label><input type="checkbox" checked={draft.photosOnly} onChange={e => edit({ photosOnly: e.target.checked })} /> Photos only</label>
        <div className="settings-pair">
          <label>Photo limit (MB)<input type="number" required min="1" max="100" step="any"
            value={draft.maxImageBytes / 1e6 || ''} onChange={e => edit({ maxImageBytes: Math.round(Number(e.target.value) * 1e6) })} /></label>
          <label>Video limit (MB)<input type="number" required min="1" max="1000" step="any"
            value={draft.maxVideoBytes / 1e6 || ''} onChange={e => edit({ maxVideoBytes: Math.round(Number(e.target.value) * 1e6) })} /></label>
        </div>
      </fieldset>
      <small>{saved.updatedAt && 'Last saved by ' + saved.updatedBy + ' · ' + display(saved.updatedAt) + ' (Tunisia)'}</small>
      {problem && <p role="alert">{problem}</p>}
      <div className="album-tools">
        <button className="primary" disabled={busy || !dirty || !!problem}>Save changes</button>
        <button type="button" disabled={busy || !dirty} onClick={() => { setDraft(current); report(''); }}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => {
          edit({ ...saved.defaults, opensAt: current.opensAt, paused: current.paused, uploadDeadline: current.uploadDeadline });
          report('Default messages and upload options restored. Schedule preserved. Save to apply.');
        }}>Reset to defaults</button>
      </div>
    </form>
    {feedback}
  </section>;
}
