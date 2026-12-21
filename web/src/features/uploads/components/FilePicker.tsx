import type { Settings } from '../types';
import type { RefObject } from 'react';

export function FilePicker({
  picker,
  ready,
  config,
  hidden,
  addFiles,
}: {
  picker: RefObject<HTMLInputElement | null>;
  ready: boolean;
  config: Settings | undefined;
  hidden: boolean;
  addFiles: (files: File[]) => void;
}) {
  return (
    <div className="file-picker" hidden={hidden}>
      <span className="plus" aria-hidden="true">
        +
      </span>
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
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <button type="button" disabled={!ready} onClick={() => picker.current?.click()}>
        {config?.photosOnly ? 'Choose photos' : 'Choose photos & videos'} <span aria-hidden="true">↗</span>
      </button>
      <span className="preview-note">
        {config && `Photos up to ${config.maxImageBytes / 1e6} MB`}
        {config && !config.photosOnly && ` · Videos up to ${config.maxVideoBytes / 1e6} MB`}
      </span>
    </div>
  );
}
