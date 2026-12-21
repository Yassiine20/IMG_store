import { NOTE_LIMIT } from '../../../shared/constants';

export function GuestForm({
  senderName,
  note,
  busy,
  problem,
  setSenderName,
  setNote,
}: {
  senderName: string;
  note: string;
  busy: boolean;
  problem: string | undefined;
  setSenderName: (name: string) => void;
  setNote: (note: string) => void;
}) {
  return (
    <fieldset className="guest-details" disabled={busy}>
      <label htmlFor="sender-name">
        Your name <span aria-hidden="true">*</span>
      </label>
      <input
        id="sender-name"
        autoComplete="name"
        required
        dir="auto"
        value={senderName}
        onChange={(event) => setSenderName(event.target.value)}
      />
      <label htmlFor="guest-note">
        A little message for the couple ♡ <small>Optional</small>
      </label>
      <textarea
        id="guest-note"
        rows={3}
        dir="auto"
        value={note}
        aria-describedby="note-count"
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="note-footer">
        <small>Shared with the couple on every photo and video.</small>
        <small id="note-count">
          {[...note.trim()].length} / {NOTE_LIMIT}
        </small>
      </div>
      {problem && (senderName || note) && <small role="alert">{problem}</small>}
    </fieldset>
  );
}
