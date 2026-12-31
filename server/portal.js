// Server statis untuk SATU portal (warga atau petugas).
// Portal berjalan di origin sendiri dan meneruskan /api + /uploads ke API
// masing-masing sehingga dua web terpisah tanpa CORS.
//
// Keamanan khusus Portal Petugas:
//   1. Default bind ke 127.0.0.1 (tidak terbuka ke LAN/Wi-Fi umum).
//   2. Security headers lengkap + X-Robots-Tag noindex + Cache-Control no-store.
//   3. Allowlist IP opsional lewat STAFF_ALLOWED_IPS (dipisah koma).
//   4. Gerbang Kode Akses (STAFF_ACCESS_KEY): dibaca dari env atau dibuat
//      otomatis sekali di server/data/staff-access-key.txt (gitignored).
//      Gunakan STAFF_ACCESS_KEY=disabled hanya jika dilindungi SSO/VPN eksternal.
//   5. Menutup /api/public/* lewat origin portal petugas.
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

const apps = {
  warga: {
    label: 'Portal Warga',
    dir: path.join(rootDir, 'dist', 'warga'),
    port: 8080,
    host: process.env.WARGA_HOST || '0.0.0.0',
    api: 'http://127.0.0.1:8788',
  },
  petugas: {
    label: 'Portal Petugas',
    dir: path.join(rootDir, 'dist', 'petugas'),
    port: 8081,
    host: process.env.STAFF_HOST || '127.0.0.1',
    api: 'http://127.0.0.1:8787',
  },
};

const name = String(process.argv[2] || process.env.PORTAL || 'warga').toLowerCase();
const config = apps[name];
if (!config) {
  console.error(`Portal tidak dikenal: ${name}. Gunakan "warga" atau "petugas".`);
  process.exit(1);
}

const isPetugas = name === 'petugas';
const API_URL = new URL(process.env.API_URL || config.api);
const port = Number(process.env.PORTAL_PORT || config.port);
const host = config.host;
const indexFile = path.join(config.dir, 'index.html');

if (!fs.existsSync(indexFile)) {
  console.error(`Build ${config.label} belum ada di ${config.dir}. Jalankan: npm run build`);
  process.exit(1);
}

/* --------------------- gerbang keamanan portal petugas ------------------ */

const GATE_COOKIE = 'll_staff_gate';
const GATE_TTL_MS = 12 * 3_600_000;
const GATE_KEY_FILE = path.join(__dirname, 'data', 'staff-access-key.txt');

function loadStaffAccessKey() {
  if (!isPetugas) return null;
  const fromEnv = String(process.env.STAFF_ACCESS_KEY || '').trim();
  if (fromEnv.toLowerCase() === 'disabled') return null;
  if (fromEnv) return fromEnv;
  try {
    if (fs.existsSync(GATE_KEY_FILE)) {
      const saved = fs.readFileSync(GATE_KEY_FILE, 'utf8').trim();
      if (saved.length >= 6) return saved;
    }
    fs.mkdirSync(path.dirname(GATE_KEY_FILE), { recursive: true });
    const generated = `LL-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    fs.writeFileSync(GATE_KEY_FILE, `${generated}\n`, { mode: 0o600 });
    return generated;
  } catch {
    return `LL-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  }
}

const STAFF_ACCESS_KEY = loadStaffAccessKey();
const GATE_SIGNING_SECRET = crypto
  .createHash('sha256')
  .update(`gate:${STAFF_ACCESS_KEY || 'off'}:${process.env.GATE_SECRET || 'local'}`)
  .digest();

const ALLOWED_IPS = isPetugas && process.env.STAFF_ALLOWED_IPS
  ? new Set(
      process.env.STAFF_ALLOWED_IPS.split(',')
        .map((ip) => ip.trim())
        .filter(Boolean)
    )
  : null;

function timingSafeEquals(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const idx = part.indexOf('=');
        if (idx === -1) return [part, ''];
        return [part.slice(0, idx), decodeURIComponent(part.slice(idx + 1))];
      })
  );
}

function signGateToken(expiresAt) {
  const payload = String(expiresAt);
  const sig = crypto.createHmac('sha256', GATE_SIGNING_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function hasValidGateCookie(req) {
  if (!STAFF_ACCESS_KEY) return true;
  const raw = parseCookies(req)[GATE_COOKIE];
  if (!raw || !raw.includes('.')) return false;
  const [expiresRaw, sig] = raw.split('.');
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  const expected = crypto.createHmac('sha256', GATE_SIGNING_SECRET).update(expiresRaw).digest('hex');
  return timingSafeEquals(sig, expected);
}

function normalizeIp(req) {
  const ip = String(req.socket?.remoteAddress || '').trim();
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

const gateAttempts = new Map();
const GATE_WINDOW_MS = 15 * 60_000;
const GATE_MAX_ATTEMPTS = 10;

function checkGateRateLimit(ip) {
  const now = Date.now();
  let entry = gateAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + GATE_WINDOW_MS };
    gateAttempts.set(ip, entry);
  }
  entry.count += 1;
  return entry.count <= GATE_MAX_ATTEMPTS;
}

function resetGateRateLimit(ip) {
  gateAttempts.delete(ip);
}

function renderGatePage({ error = '' } = {}) {
  const escapedError = String(error || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow,noarchive" />
  <title>Gerbang Keamanan — Portal Petugas</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: radial-gradient(circle at top, #132c4f 0%, #091628 58%, #060d18 100%);
      color: #e2e8f0;
    }
    .card {
      width: min(440px, 100%);
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 18px;
      padding: 32px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #34d399;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(52, 211, 153, 0.3);
      padding: 5px 10px;
      border-radius: 999px;
      margin-bottom: 14px;
    }
    h1 { margin: 0 0 8px; font-size: 24px; color: #f8fafc; }
    p { margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #94a3b8; }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 8px; color: #cbd5e1; }
    input {
      width: 100%;
      min-height: 46px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: rgba(2, 6, 23, 0.7);
      color: #f8fafc;
      font-size: 15px;
      letter-spacing: 0.06em;
    }
    input:focus { outline: 2px solid #38bdf8; border-color: transparent; }
    button {
      margin-top: 14px;
      width: 100%;
      min-height: 46px;
      border: 0;
      border-radius: 10px;
      background: #0ea5e9;
      color: #04121f;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover { background: #38bdf8; }
    .err {
      margin: 0 0 14px;
      padding: 10px 12px;
      border-radius: 10px;
      background: rgba(220, 38, 38, 0.16);
      border: 1px solid rgba(248, 113, 113, 0.35);
      color: #fecaca;
      font-size: 13px;
    }
    .foot {
      margin-top: 18px;
      font-size: 12px;
      color: #64748b;
      line-height: 1.5;
    }
    code { color: #cbd5e1; font-family: ui-monospace, SFMono-Regular, monospace; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">Area Terbatas</span>
    <h1>Gerbang Keamanan Petugas</h1>
    <p>Portal ini hanya diperuntukkan bagi pengurus kota dan teknisi berwenang. Masukkan kode akses gerbang untuk membuka halaman login.</p>
    ${escapedError ? `<div class="err" role="alert">${escapedError}</div>` : ''}
    <form method="post" action="/__gate/unlock" autocomplete="off">
      <label for="accessKey">Kode Akses Gerbang</label>
      <input id="accessKey" name="accessKey" type="password" placeholder="LL-XXXXXXXXXXXX" required autofocus />
      <button type="submit">Verifikasi &amp; Lanjutkan</button>
    </form>
    <p class="foot">Kode akses disimpan lokal oleh administrator di <code>server/data/staff-access-key.txt</code> atau env <code>STAFF_ACCESS_KEY</code>.</p>
  </main>
</body>
</html>`;
}

/* -------------------------------- express ------------------------------- */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Header keamanan untuk semua respons portal statis.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', isPetugas ? 'DENY' : 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (isPetugas) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Allowlist IP untuk portal petugas bila STAFF_ALLOWED_IPS diset.
if (ALLOWED_IPS) {
  app.use((req, res, next) => {
    const clientIp = normalizeIp(req);
    if (!ALLOWED_IPS.has(clientIp) && !ALLOWED_IPS.has(req.ip)) {
      return res.status(403).type('text/plain; charset=utf-8').send('Akses ditolak: IP Anda tidak diizinkan.');
    }
    return next();
  });
}

// Endpoint gerbang keamanan khusus Portal Petugas.
if (isPetugas) {
  app.post('/__gate/unlock', express.urlencoded({ extended: false }), (req, res) => {
    const ip = normalizeIp(req);
    if (!checkGateRateLimit(ip)) {
      return res.status(429).send(renderGatePage({ error: 'Terlalu banyak percobaan salah. Coba lagi dalam 15 menit.' }));
    }
    const submitted = String(req.body?.accessKey || '').trim();
    if (!STAFF_ACCESS_KEY || !timingSafeEquals(submitted, STAFF_ACCESS_KEY)) {
      return res.status(403).send(renderGatePage({ error: 'Kode akses gerbang tidak valid.' }));
    }
    resetGateRateLimit(ip);
    const expiresAt = Date.now() + GATE_TTL_MS;
    const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.cookie(GATE_COOKIE, signGateToken(expiresAt), {
      httpOnly: true,
      sameSite: 'strict',
      secure: isHttps,
      path: '/',
      maxAge: GATE_TTL_MS,
    });
    return res.redirect(303, '/login');
  });

  app.post('/__gate/logout', (req, res) => {
    res.clearCookie(GATE_COOKIE, { path: '/' });
    res.clearCookie('ll_session', { path: '/' });
    return res.redirect(303, '/');
  });

  // Kunci seluruh halaman, aset, dan API kecuali /api/health.
  app.use((req, res, next) => {
    if (req.path === '/api/health') return next();
    if (hasValidGateCookie(req)) return next();
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      return res.status(403).json({ error: 'Akses gerbang portal petugas belum diverifikasi.' });
    }
    return res.status(403).type('html').send(renderGatePage());
  });

  // Tutup endpoint publik warga agar tidak bisa diakses lewat origin Portal Petugas.
  app.use('/api/public', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint publik tidak tersedia di Portal Petugas.' });
  });
}

// Teruskan permintaan API (termasuk SSE /api/events) ke server API.
function proxyToApi(req, res) {
  const headers = { ...req.headers, host: API_URL.host };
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

app.use(express.static(config.dir, { index: false, maxAge: isPetugas ? 0 : '1h' }));

// Semua rute lain dilayani SPA portal ini.
app.get('*', (_req, res) => res.sendFile(indexFile));

app.listen(port, host, () => {
  console.log(`${config.label} berjalan di http://${host === '0.0.0.0' ? 'localhost' : host}:${port} → API ${API_URL.href}`);
  if (isPetugas) {
    console.log(
      STAFF_ACCESS_KEY
        ? `[Keamanan Petugas] Gerbang aktif. Kode akses: ${STAFF_ACCESS_KEY} (tersimpan di server/data/staff-access-key.txt)`
        : '[Keamanan Petugas] Gerbang dinonaktifkan lewat STAFF_ACCESS_KEY=disabled.'
    );
  }
});
