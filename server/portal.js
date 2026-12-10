// Server statis untuk SATU portal (warga atau petugas).
// Portal berjalan di origin sendiri dan meneruskan /api + /uploads ke API
// bersama di 8787, sehingga dua web tetap satu backend tanpa CORS.
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

// Tiap portal terhubung ke API/database-nya sendiri.
const apps = {
  warga: {
    label: 'Portal Warga',
    dir: path.join(rootDir, 'dist', 'warga'),
    port: 8080,
    api: 'http://127.0.0.1:8788',
  },
  petugas: {
    label: 'Portal Petugas',
    dir: path.join(rootDir, 'dist', 'petugas'),
    port: 8081,
    api: 'http://127.0.0.1:8787',
  },
};

const name = String(process.argv[2] || process.env.PORTAL || 'warga').toLowerCase();
const config = apps[name];
if (!config) {
  console.error(`Portal tidak dikenal: ${name}. Gunakan "warga" atau "petugas".`);
  process.exit(1);
}

const API_URL = new URL(process.env.API_URL || config.api);
const port = Number(process.env.PORTAL_PORT || config.port);
const indexFile = path.join(config.dir, 'index.html');

if (!fs.existsSync(indexFile)) {
  console.error(`Build ${config.label} belum ada di ${config.dir}. Jalankan: npm run build`);
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');

// Teruskan permintaan API (termasuk SSE /api/events) ke server API.
function proxyToApi(req, res) {
  const headers = {
    ...req.headers,
    host: API_URL.host,
    'x-forwarded-host': req.headers.host || req.headers['x-forwarded-host'],
    'x-forwarded-proto': req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http'),
  };
  delete headers['accept-encoding'];

  const proxyReq = http.request(
    {
      hostname: API_URL.hostname,
      port: API_URL.port || 80,
      path: req.originalUrl,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.setTimeout(0);
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: 'Server API sedang tidak dapat dihubungi.' }));
  });
  req.on('aborted', () => proxyReq.destroy());
  req.pipe(proxyReq);
}

app.use('/api', proxyToApi);
app.use('/uploads', proxyToApi);

app.use(express.static(config.dir, { index: false, maxAge: '1h' }));

// Semua rute lain dilayani SPA portal ini.
app.get('*', (_req, res) => res.sendFile(indexFile));

app.listen(port, process.env.PORTAL_HOST || '0.0.0.0', () => {
  console.log(`${config.label} berjalan di http://localhost:${port} → API ${API_URL.href}`);
});
