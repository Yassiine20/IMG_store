import { useEffect, useRef, useState } from 'react';
import type { SelectedFile } from '../types';

export function useFileSelection() {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const previewUrls = useRef(new Set<string>());

  useEffect(() => {
    const urls = previewUrls.current;
    return () => {
      urls.forEach((previewUrl) => URL.revokeObjectURL(previewUrl));
      urls.clear();
    };
  }, []);

  function addFiles(files: File[]) {
    const additions = files.map((file) => {
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;

      if (previewUrl) previewUrls.current.add(previewUrl);

      return { id: crypto.randomUUID(), file, previewUrl };
    });

    setSelectedFiles((current) => [...current, ...additions]);
  }

  function releasePreview(previewUrl?: string) {
    if (!previewUrl) return;

    URL.revokeObjectURL(previewUrl);
    previewUrls.current.delete(previewUrl);
  }

  function removeFile(id: string) {
    const removed = selectedFiles.find((item) => item.id === id);
    releasePreview(removed?.previewUrl);
    setSelectedFiles((current) => current.filter((item) => item.id !== id));
  }

  function clearFiles() {
    selectedFiles.forEach(({ previewUrl }) => releasePreview(previewUrl));
    setSelectedFiles([]);
  }
  return { selectedFiles, addFiles, removeFile, clearFiles };
}
