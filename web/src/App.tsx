import { useEffect, useRef, useState } from 'react';

import { remaining } from './features/schedule';
import type { Settings } from './features/uploads/types';
import { guestError } from './features/uploads/validation';
import { useUploads } from './features/uploads/useUploads';

type SelectedFile = {
  id: string;
  file: File;
  previewUrl?: string;
};

type PageState = 'review' | 'thanks';

function formatFileSize(bytes: number) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function Countdown({ config }: { config: Settings }) {
  const [time, tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const opens = config.status === 'scheduled';
  const target = opens ? config.opensAt : config.uploadDeadline;
  if (!target || (!opens && config.status !== 'open')) return null;
  return <p className="countdown">{opens ? 'Opens in' : 'Closes in'} <strong>{remaining(target, time + config.clockOffset)}</strong></p>;
}

export default function App() {
  const { busy, ready, retry, message, config, share, progress, refresh, reset } = useUploads();
  const picker = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [senderName, setSenderName] = useState('');
  const [note, setNote] = useState('');
  const problem = guestError(senderName, note, selectedFiles);
  const [pageState, setPageState] = useState<PageState>('review');
  const previewUrls = useRef(new Set<string>());

  useEffect(() => () => {
    previewUrls.current.forEach(previewUrl => URL.revokeObjectURL(previewUrl));
    previewUrls.current.clear();
  }, []);

  const uploaded = selectedFiles.filter(item => progress[item.id]?.state === 'Uploaded').length;
  const total = selectedFiles.reduce((sum, item) => sum + item.file.size, 0);
  const percent = Math.floor(selectedFiles.reduce((sum, item) =>
    sum + item.file.size * (progress[item.id]?.percent ?? 0), 0) / (total || 1));

  async function submit() {
    if (problem) return;
    if (await share(selectedFiles, { senderName: senderName.trim(), message: note.trim() })) {
      clearFiles();
      setPageState('thanks');
    }
  }

  function addFiles(files: File[]) {
    const additions = files.map(file => {
      const previewUrl = file.type.startsWith('image/')
        ? URL.createObjectURL(file)
        : undefined;

      if (previewUrl) previewUrls.current.add(previewUrl);

      return { id: crypto.randomUUID(), file, previewUrl };
    });

    setSelectedFiles(current => [...current, ...additions]);
    setPageState('review');
  }

  function releasePreview(previewUrl?: string) {
    if (!previewUrl) return;

    URL.revokeObjectURL(previewUrl);
    previewUrls.current.delete(previewUrl);
  }

  function removeFile(id: string) {
    const removed = selectedFiles.find(item => item.id === id);
    releasePreview(removed?.previewUrl);
    setSelectedFiles(current => current.filter(item => item.id !== id));
  }

  function clearFiles() {
    selectedFiles.forEach(({ previewUrl }) => releasePreview(previewUrl));
    setSelectedFiles([]);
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
            The happy tears. The dance-floor moments. The things we didn’t see.<br className="desktop-break" />
            Help us remember it all, through your eyes.
          </p>
        </div>
        <section className="album-card" aria-labelledby="share-heading">
          <div className="invitation-panel">
            <div className="invitation-border">
              <span className="flower" aria-hidden="true">❀</span>
              <p className="invitation-label">Our favourite people,<br />our favourite memories.</p>
              <p className="invitation-title">You were<br />part of <em>our story.</em></p>
              <span className="invitation-rule" aria-hidden="true" />
              <p className="invitation-signoff">With love,<span className="signature">Houssem &amp; Narjess</span></p>
            </div>
          </div>
          <div className="share-panel">
            <h2 id="share-heading">Your moments belong here.</h2>
            <p className="guest-copy" dir="auto">{config?.messages?.welcome ?? 'A little glimpse of the day, a memory we’ll keep forever.'}</p>
            {config?.countdown && pageState !== 'thanks' && <Countdown config={config} />}
            <div className="file-picker" hidden={pageState === 'thanks'}>
              <span className="plus" aria-hidden="true">+</span>
              <h3>Bring your memories together</h3>
              <p>Choose your favourite {config?.photosOnly ? 'photos' : 'photos and videos'}.</p>
              <input
                ref={picker}
                type="file"
                accept={config?.acceptedContentTypes.join(',') ?? 'image/*,video/*'}
                disabled={!ready}
                multiple
                hidden
                aria-label={config?.photosOnly ? 'Choose photos' : 'Choose photos and videos'}
                onChange={event => {
                  addFiles(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />
              <button type="button" disabled={!ready} onClick={() => picker.current?.click()}>
                {config?.photosOnly ? 'Choose photos' : 'Choose photos & videos'} <span aria-hidden="true">↗</span>
              </button>
              <span className="preview-note">{config && `Photos up to ${config.maxImageBytes / 1e6} MB`}{config && !config.photosOnly && ` · Videos up to ${config.maxVideoBytes / 1e6} MB`}</span>
            </div>
            {message && <p role="status" className="guest-copy" dir="auto">{message} {retry && <button className="text-button" onClick={() => void refresh()}>Retry</button>}</p>}
            {selectedFiles.length > 0 && pageState === 'review' && (
              <div className="selection">
                <div className="selection-header">
                  <div>
                    <span className="ready-label">Ready to share</span>
                    <p role="status">{selectedFiles.length} {selectedFiles.length === 1 ? 'memory selected' : 'memories selected'}</p>
                  </div>
                  <button className="text-button" type="button" disabled={busy} onClick={clearFiles}>Clear all</button>
                </div>
                <fieldset className="guest-details" disabled={busy}>
                  <label htmlFor="sender-name">Your name <span aria-hidden="true">*</span></label>
                  <input id="sender-name" autoComplete="name" required dir="auto" value={senderName}
                    onChange={event => setSenderName(event.target.value)} />
                  <label htmlFor="guest-note">A little message for the couple ♡ <small>Optional</small></label>
                  <textarea id="guest-note" rows={3} dir="auto" value={note} aria-describedby="note-count"
                    onChange={event => setNote(event.target.value)} />
                  <div className="note-footer">
                    <small>Shared with the couple on every photo and video.</small>
                    <small id="note-count">{[...note.trim()].length} / 200</small>
                  </div>
                  {problem && (senderName || note) && <small role="alert">{problem}</small>}
                </fieldset>
                {(busy || uploaded > 0) && <div role="status" className="upload-summary">
                  {uploaded} of {selectedFiles.length} shared · {percent}%
                  <progress max="100" value={percent} />
                </div>}
                <div className="memory-grid">
                  {selectedFiles.map(({ id, file, previewUrl }) => (
                    <article className="memory-card" key={id}>
                      {file.type.startsWith('image/') && previewUrl ? (
                        <img src={previewUrl} alt="" />
                      ) : file.type.startsWith('video/') ? (
                        <div className="video-preview" aria-label="Selected video">
                          <span aria-hidden="true">▶</span>
                          <small>VIDEO</small>
                        </div>
                      ) : (
                        <div className="video-preview" aria-label="Selected file">
                          <small>FILE</small>
                        </div>
                      )}
                      <div className="memory-details">
                        <span title={file.name}>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                      </div>
                      {progress[id] && <div className="upload-status">
                        {progress[id].message ?? progress[id].state}
                        {progress[id].state === 'Uploading' && <progress value={progress[id].percent} max="100" />}
                      </div>}
                      <button disabled={busy} className="remove-button" type="button" aria-label={`Remove ${file.name}`} onClick={() => removeFile(id)}>×</button>
                    </article>
                  ))}
                </div>
                <button className="add-more-button" type="button" disabled={!ready} onClick={() => picker.current?.click()}>
                  + Add more memories
                </button>
                <button className="share-preview-button" type="button" disabled={!ready || !!problem} onClick={submit}>
                  {busy ? 'Sharing…' : uploaded === selectedFiles.length ? 'Finish' : uploaded ? 'Share remaining memories' : 'Share memories'} <span aria-hidden="true">↗</span>
                </button>
              </div>
            )}
            {pageState === 'thanks' && (
              <section className="thanks-panel" aria-labelledby="thanks-heading">
                <span className="thanks-mark" aria-hidden="true">♡</span>
                <p className="eyebrow">A little note from Houssem &amp; Narjess</p>
                <h3 id="thanks-heading">Thank you for sharing<br /><em>these memories.</em></h3>
                <p className="thanks-copy guest-copy" dir="auto">{config?.messages?.thanks ?? 'Every photo, every little moment, helps us remember the day through your eyes.'}</p>
                <div className="thanks-actions">
                  <button className="text-button" type="button" onClick={() => { setPageState('review'); picker.current?.click(); }}>
                    Choose more memories
                  </button>
                </div>
              </section>
            )}
          </div>
        </section>
      </main>
      <footer>For the moments we’ll want to relive.<span aria-hidden="true">♡</span></footer>
    </div>
  );
}
