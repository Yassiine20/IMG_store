import type { SelectedFile, Progress } from '../types';
import { formatFileSize } from '../../../shared/formatting';

export function FilePreview({
  selectedFiles,
  progress,
  busy,
  removeFile,
}: {
  selectedFiles: SelectedFile[];
  progress: Record<string, Progress>;
  busy: boolean;
  removeFile: (id: string) => void;
}) {
  return (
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
          {progress[id] && (
            <div className="upload-status">
              {progress[id].message ?? progress[id].state}
              {progress[id].state === 'Uploading' && <progress value={progress[id].percent} max="100" />}
            </div>
          )}
          <button
            disabled={busy}
            className="remove-button"
            type="button"
            aria-label={`Remove ${file.name}`}
            onClick={() => removeFile(id)}
          >
            ×
          </button>
        </article>
      ))}
    </div>
  );
}
