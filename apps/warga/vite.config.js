import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(appDir, '../..');

// API memeriksa same-origin memakai x-forwarded-host (lihat server/security.js).
// Proxy dev harus meneruskan host portal, sama seperti server/portal.js.
function forwardHost(proxy) {
  proxy.on('proxyReq', (proxyReq, req) => {
    if (req.headers.host) proxyReq.setHeader('x-forwarded-host', req.headers.host);
  });
}

export default defineConfig({
  root: appDir,
  plugins: [react()],
  resolve: {
    alias: { '@shared': path.resolve(rootDir, 'shared') },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      // Teruskan host asli seperti server/portal.js di produksi. Tanpa ini,
      // requireSameOrigin di API menolak setiap POST/PATCH dari browser dengan
      // "Origin permintaan tidak dikenal" karena Host berubah jadi port API.
      '/api': { target: 'http://127.0.0.1:8788', configure: forwardHost },
      '/uploads': 'http://127.0.0.1:8788',
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/warga'),
    emptyOutDir: true,
  },
});
