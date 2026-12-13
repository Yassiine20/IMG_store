import { sha256 } from '@noble/hashes/sha2.js';

self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const hash = sha256.create();
    const chunkSize = 1024 * 1024;
    for (let offset = 0; offset < data.size; offset += chunkSize) {
      hash.update(new Uint8Array(await data.slice(offset, offset + chunkSize).arrayBuffer()));
    }
    self.postMessage(btoa(String.fromCharCode(...hash.digest())));
  } catch {
    self.postMessage(null);
  }
};
