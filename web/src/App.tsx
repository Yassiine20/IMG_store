import { useEffect, useRef, useState } from 'react';

type SelectedFile = {
  id: string;
  file: File;
  previewUrl: string;
};

function formatFileSize(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export default function App() {
  const picker = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const selectedFilesRef = useRef<SelectedFile[]>([]);
  selectedFilesRef.current = selectedFiles;

  useEffect(() => () => {
    selectedFilesRef.current.forEach(({ previewUrl }) => URL.revokeObjectURL(previewUrl));
  }, []);

  function addFiles(files: File[]) {
    const additions = files.map(file => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setSelectedFiles(current => [...current, ...additions]);
  }

  function removeFile(id: string) {
    setSelectedFiles(current => {
      const removed = current.find(item => item.id === id);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return current.filter(item => item.id !== id);
    });
  }

  function clearFiles() {
    selectedFiles.forEach(({ previewUrl }) => URL.revokeObjectURL(previewUrl));
    setSelectedFiles([]);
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
            <p>A little glimpse of the day, a memory we’ll keep forever.</p>
            <div className="file-picker">
              <span className="plus" aria-hidden="true">+</span>
              <h3>Bring your memories together</h3>
              <p>Choose your favourite photos and videos.</p>
              <input
                ref={picker}
                type="file"
                accept="image/*,video/*"
                multiple
                hidden
                aria-label="Choose photos and videos"
                onChange={event => {
                  addFiles(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />
              <button type="button" onClick={() => picker.current?.click()}>
                Choose photos & videos <span aria-hidden="true">↗</span>
              </button>
              <span className="preview-note">Layout preview · files stay on your device</span>
            </div>
            {selectedFiles.length > 0 && (
              <div className="selection">
                <div className="selection-header">
                  <div>
                    <span className="ready-label">Ready to share</span>
                    <p role="status">{selectedFiles.length} {selectedFiles.length === 1 ? 'memory selected' : 'memories selected'}</p>
                  </div>
                  <button className="text-button" type="button" onClick={clearFiles}>Clear all</button>
                </div>
                <p className="review-copy">Everything looks lovely. You can add a few more moments or review your selection below.</p>
                <div className="memory-grid">
                  {selectedFiles.map(({ id, file, previewUrl }) => (
                    <article className="memory-card" key={id}>
                      {file.type.startsWith('image/') ? (
                        <img src={previewUrl} alt="Selected wedding memory" />
                      ) : (
                        <div className="video-preview" aria-label="Selected video">
                          <span aria-hidden="true">▶</span>
                          <small>VIDEO</small>
                        </div>
                      )}
                      <div className="memory-details">
                        <span title={file.name}>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                      </div>
                      <button className="remove-button" type="button" aria-label={`Remove ${file.name}`} onClick={() => removeFile(id)}>×</button>
                    </article>
                  ))}
                </div>
                <button className="add-more-button" type="button" onClick={() => picker.current?.click()}>
                  + Add more memories
                </button>
              </div>
            )}
          </div>
        </section>
      </main>
      <footer>For the moments we’ll want to relive.<span aria-hidden="true">♡</span></footer>
    </div>
  );
}
