import { Failure } from './api';
import type { Form } from './types';

export function checksum(file: File) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL('./checksum.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data) resolve(data);
      else reject(new Error('Unable to read file.'));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('Unable to prepare file.'));
    };
    worker.postMessage(file);
  });
}

export function transfer(file: File, form: Form, progress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(form.fields)) body.append(key, value);
    body.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.min(99, Math.floor((event.loaded * 100) / event.total)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      const mismatch = xhr.responseText.includes('BadDigest');
      reject(
        new Failure(
          mismatch ? 'File changed. Select it again.' : 'Upload failed.',
          mismatch ? 400 : xhr.status
        )
      );
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(new Failure('Connection interrupted.'));
    xhr.open('POST', form.url);
    xhr.send(body);
  });
}
