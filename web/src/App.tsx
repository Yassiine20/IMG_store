import { useRef, useState } from 'react';
import { useFileSelection } from './features/uploads/hooks/useFileSelection';
import { guestError } from './features/uploads/validation';
import { useUploads } from './features/uploads/hooks/useUploads';

import { Countdown } from './features/uploads/components/Countdown';
import { FilePicker } from './features/uploads/components/FilePicker';
import { FilePreview } from './features/uploads/components/FilePreview';
import { GuestForm } from './features/uploads/components/GuestForm';
import { UploadSummary } from './features/uploads/components/UploadSummary';
import { ThankYou } from './features/uploads/components/ThankYou';

type PageState = 'review' | 'thanks';

export default function App() {
  const { busy, ready, retry, message, config, share, progress, refresh, reset } = useUploads();
  const picker = useRef<HTMLInputElement>(null);
  const { selectedFiles, addFiles, removeFile, clearFiles: clearSelection } = useFileSelection();
  const [senderName, setSenderName] = useState('');
  const [note, setNote] = useState('');
  const problem = guestError(senderName, note, selectedFiles);
  const [pageState, setPageState] = useState<PageState>('review');
  const uploaded = selectedFiles.filter((item) => progress[item.id]?.state === 'Uploaded').length;
  async function submit() {
    if (problem) return;
    if (await share(selectedFiles, { senderName: senderName.trim(), message: note.trim() })) {
      clearFiles();
      setPageState('thanks');
    }
  }

  function clearFiles() {
    clearSelection();
    setSenderName('');
    setNote('');
    reset();
    setPageState('review');
  }

  return (
    <div className="page">
      <header className="site-header">
        <a className="wordmark" href="#home" aria-label="Houssem and Narjess — home">
          H<span>&amp;</span>N
        </a>
        <span className="header-note">Our wedding album</span>
      </header>
      <main id="home">
        <div className="intro">
          <p className="eyebrow">The wedding of</p>
          <h1 className="couple-names">
            <span>Houssem</span>
            <span className="ampersand">&amp;</span>
            <em>Narjess</em>
          </h1>
          <p className="wedding-subtitle">One beautiful day. A thousand little memories.</p>
          <p className="intro-copy">
            The happy tears. The dance-floor moments. The things we didn’t see.
            <br className="desktop-break" />
            Help us remember it all, through your eyes.
          </p>
        </div>
        <section className="album-card" aria-labelledby="share-heading">
          <div className="invitation-panel">
            <div className="invitation-border">
              <span className="flower" aria-hidden="true">
                ❀
              </span>
              <p className="invitation-label">
                Our favourite people,
                <br />
                our favourite memories.
              </p>
              <p className="invitation-title">
                You were
                <br />
                part of <em>our story.</em>
              </p>
              <span className="invitation-rule" aria-hidden="true" />
              <p className="invitation-signoff">
                With love,<span className="signature">Houssem &amp; Narjess</span>
              </p>
            </div>
          </div>
          <div className="share-panel">
            <h2 id="share-heading">Your moments belong here.</h2>
            <p className="guest-copy" dir="auto">
              {config?.messages?.welcome ?? 'A little glimpse of the day, a memory we’ll keep forever.'}
            </p>
            {config?.countdown && pageState !== 'thanks' && <Countdown config={config} />}
            <FilePicker
              picker={picker}
              ready={ready}
              config={config}
              hidden={pageState === 'thanks'}
              addFiles={addFiles}
            />
            {message && (
              <p role="status" className="guest-copy" dir="auto">
                {message}{' '}
                {retry && (
                  <button className="text-button" onClick={() => void refresh()}>
                    Retry
                  </button>
                )}
              </p>
            )}
            {selectedFiles.length > 0 && pageState === 'review' && (
              <div className="selection">
                <div className="selection-header">
                  <div>
                    <span className="ready-label">Ready to share</span>
                    <p role="status">
                      {selectedFiles.length}{' '}
                      {selectedFiles.length === 1 ? 'memory selected' : 'memories selected'}
                    </p>
                  </div>
                  <button className="text-button" type="button" disabled={busy} onClick={clearFiles}>
                    Clear all
                  </button>
                </div>
                <GuestForm
                  senderName={senderName}
                  note={note}
                  busy={busy}
                  problem={problem}
                  setSenderName={setSenderName}
                  setNote={setNote}
                />
                <UploadSummary
                  selectedFiles={selectedFiles}
                  progress={progress}
                  busy={busy}
                  uploaded={uploaded}
                />
                <FilePreview
                  selectedFiles={selectedFiles}
                  progress={progress}
                  busy={busy}
                  removeFile={removeFile}
                />
                <button
                  className="add-more-button"
                  type="button"
                  disabled={!ready}
                  onClick={() => picker.current?.click()}
                >
                  + Add more memories
                </button>
                <button
                  className="share-preview-button"
                  type="button"
                  disabled={!ready || !!problem}
                  onClick={submit}
                >
                  {busy
                    ? 'Sharing…'
                    : uploaded === selectedFiles.length
                      ? 'Finish'
                      : uploaded
                        ? 'Share remaining memories'
                        : 'Share memories'}{' '}
                  <span aria-hidden="true">↗</span>
                </button>
              </div>
            )}
            {pageState === 'thanks' && (
              <ThankYou
                config={config}
                onMore={() => {
                  setPageState('review');
                  picker.current?.click();
                }}
              />
            )}
          </div>
        </section>
      </main>
      <footer>
        For the moments we’ll want to relive.<span aria-hidden="true">♡</span>
      </footer>
    </div>
  );
}
