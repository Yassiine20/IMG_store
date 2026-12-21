import type { SettingsFields } from '../hooks/useSettings';

export function UploadSettings({ busy, draft, edit }: SettingsFields) {
  return (
    <fieldset disabled={busy}>
      <legend>Upload settings</legend>
      <label>
        <input
          type="checkbox"
          checked={draft.photosOnly}
          onChange={(e) => edit({ photosOnly: e.target.checked })}
        />{' '}
        Photos only
      </label>
      <div className="settings-pair">
        <label>
          Photo limit (MB)
          <input
            type="number"
            required
            min="1"
            max="100"
            step="any"
            value={draft.maxImageBytes / 1e6 || ''}
            onChange={(e) => edit({ maxImageBytes: Math.round(Number(e.target.value) * 1e6) })}
          />
        </label>
        <label>
          Video limit (MB)
          <input
            type="number"
            required
            min="1"
            max="1000"
            step="any"
            value={draft.maxVideoBytes / 1e6 || ''}
            onChange={(e) => edit({ maxVideoBytes: Math.round(Number(e.target.value) * 1e6) })}
          />
        </label>
      </div>
    </fieldset>
  );
}
