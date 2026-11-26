import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(appDir, '../..');

export default defineConfig({
  root: appDir,
  base: '/',
  plugins: [react()],
  resolve: {
    alias: { '@shared': path.resolve(rootDir, 'shared') },
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/uploads': 'http://127.0.0.1:8787',
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/petugas'),
    emptyOutDir: true,
  },
});
