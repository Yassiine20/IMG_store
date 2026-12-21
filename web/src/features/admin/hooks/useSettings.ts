import { useLatest, usePolling } from '../../../shared/usePolling';
import { ADMIN_POLL_MS, MESSAGE_LIMIT } from '../../../shared/constants';
import { useState, useEffect } from 'react';
import { display, type Controls } from '../../../shared/schedule';
import { request, Unauthorized, type AdminProps, type Collection } from '../api';

export type SettingsFields = { draft: Controls; busy: boolean; edit: (patch: Partial<Controls>) => void };
export type Snapshot = {
  event: Collection;
  revision: number;
  values: Controls;
  defaults: Omit<Controls, 'uploadDeadline'>;
  updatedBy: string | null;
  updatedAt: string | null;
  serverTime: string;
  suspended: boolean;
};

function validation(draft: Controls, original: Controls, now: number) {
  const end = Date.parse(draft.uploadDeadline);
  if (!Number.isFinite(end)) return 'Choose a closing date and time.';
  if (draft.opensAt !== null && !(Date.parse(draft.opensAt) < end))
    return 'Opening must come before closing.';
  if (end <= now && (draft.uploadDeadline !== original.uploadDeadline || (original.paused && !draft.paused)))
    return 'Choose a future deadline to reopen.';
  if (Object.values(draft.messages).some((text) => !text.trim() || [...text].length > MESSAGE_LIMIT))
    return `Each message needs 1–${MESSAGE_LIMIT} characters.`;
  if (
    draft.maxImageBytes < 1e6 ||
    draft.maxImageBytes > 100e6 ||
    draft.maxVideoBytes < 1e6 ||
    draft.maxVideoBytes > 1000e6
  )
    return 'Use 1–100 MB for photos and 1–1,000 MB for videos.';
}

export function useSettings({ access, logout }: AdminProps) {
  const [saved, setSaved] = useState<Snapshot>();
  const [draft, setDraft] = useState<Controls>();
  const [offset, setOffset] = useState(0);
  const [time, tick] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [notice, report] = useState('');
  const [error, fail] = useState('');
  const [reload, retry] = useState(0);

  function accept(result: Snapshot) {
    fail('');
    setSaved(result);
    setDraft(result.values);
    setOffset(Date.parse(result.serverTime) - Date.now());
    tick(Date.now());
  }

  const latest = useLatest({ saved, draft });
  usePolling(
    async (signal) => {
      try {
        const result = await request<Snapshot>(access, 'settings', signal);
        if (signal.aborted) return;
        const { saved, draft } = latest.current;
        if (!saved || (draft === saved.values && saved.revision !== result.revision)) accept(result);
        else if (result.revision !== saved.revision)
          fail('Settings changed elsewhere. Reload the latest version.');
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof Unauthorized) logout();
        else fail('Could not refresh settings. Please reload.');
      }
    },
    { interval: ADMIN_POLL_MS, enabled: !busy, immediate: !saved, refreshKey: reload }
  );
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const now = time + offset;

  function reloadSettings() {
    setSaved(undefined);
    setDraft(undefined);
    fail('');
    report('');
    retry((n) => n + 1);
  }
  function edit(patch: Partial<Controls>) {
    setDraft((old) => old && { ...old, ...patch });
    report('');
  }

  async function save(values: Controls) {
    if (!saved) return;
    const current = saved.values;
    if (busy || validation(values, current, now)) return;
    if (
      values.paused &&
      !current.paused &&
      !confirm('Pause new uploads? Previously approved uploads may still finish.')
    )
      return;
    if (
      Date.parse(values.uploadDeadline) < Date.parse(current.uploadDeadline) &&
      !confirm('Shorten the deadline to ' + display(values.uploadDeadline) + ' Tunisia time?')
    )
      return;
    setBusy(true);
    report('');
    fail('');
    try {
      const result = await request<Snapshot>(access, 'settings', undefined, {
        event: saved.event,
        revision: saved.revision,
        values,
      });
      accept(result);
      report('Settings saved.');
    } catch (reason) {
      if (reason instanceof Unauthorized) logout();
      else fail(reason instanceof Error ? reason.message : 'Could not save. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setDraft(saved?.values);
    report('');
  }
  function restoreDefaults() {
    if (!saved) return;
    const current = saved.values;
    edit({
      ...saved.defaults,
      opensAt: current.opensAt,
      paused: current.paused,
      uploadDeadline: current.uploadDeadline,
    });
    report('Default messages and upload options restored. Schedule preserved. Save to apply.');
  }
  const problem = draft && saved ? validation(draft, saved.values, now) : undefined;
  return {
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
  };
}
