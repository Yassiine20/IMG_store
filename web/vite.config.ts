import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const directory = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
export default defineConfig({
  server: {
    fs: { strict: true, allow: [directory('./'), directory('../node_modules')] },
  },
});
