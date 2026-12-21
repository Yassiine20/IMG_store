import type { SelectedFile, Progress } from '../types';

export function UploadSummary({
  selectedFiles,
  progress,
  busy,
  uploaded,
}: {
  selectedFiles: SelectedFile[];
  progress: Record<string, Progress>;
  busy: boolean;
  uploaded: number;
}) {
  if (!busy && !uploaded) return null;
  const total = selectedFiles.reduce((sum, item) => sum + item.file.size, 0);
  const percent = Math.floor(
    selectedFiles.reduce((sum, item) => sum + item.file.size * (progress[item.id]?.percent ?? 0), 0) /
      (total || 1)
  );

  return (
    <div role="status" className="upload-summary">
      {uploaded} of {selectedFiles.length} shared · {percent}%
      <progress max="100" value={percent} />
    </div>
  );
}
