import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATEGORIES,
  URGENCIES,
  STATUS,
  STATUS_KEYS,
  addLog,
  db,
  getReportByCode,
  getReportById,
  getComments,
  getTimeline,
  initDb,
  nextTicketCode,
  publicStats,
} from './db.js';
import { log } from './log.js';
import { metrics } from './metrics.js';
import { SLA_HOURS, slaFor, summarizeSla } from './sla.js';
import { findDuplicates } from './duplicates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedAssetsDir = path.join(__dirname, 'seed-assets');
// UPLOAD_DIR dipakai test agar unggahan tidak mengotori folder server/uploads.
const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

// Dua API dengan database masing-masing. Portal warga memakai warga.db di 8788,
// portal petugas memakai petugas.db di 8787. Keduanya bertukar data lewat
// endpoint /internal/sync (lihat bagian sinkronisasi di bawah).
const roleArg = String(process.argv[2] || process.env.APP_ROLE || 'warga').toLowerCase();
const ROLE = roleArg === 'petugas' ? 'petugas' : 'warga';
const DEFAULT_PORTS = { warga: 8788, petugas: 8787 };
const PORT = Number(process.env.PORT || DEFAULT_PORTS[ROLE]);
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', `${ROLE}.db`);
const PEER_URL =
  process.env.PEER_API_URL || (ROLE === 'warga' ? 'http://127.0.0.1:8787' : 'http://127.0.0.1:8788');
const IS_PROD = process.env.NODE_ENV === 'production';
const DEMO_ENABLED = process.env.ALLOW_DEMO === '1';
const BIND_HOST = process.env.HOST || (ROLE === 'petugas' ? process.env.STAFF_HOST || '127.0.0.1' : '0.0.0.0');
const SYNC_TOKEN = process.env.SYNC_TOKEN || 'laporlingkungan-internal';
if (IS_PROD && !process.env.SYNC_TOKEN) {
  log('warn', 'security.default_sync_token', {
    message: 'SYNC_TOKEN belum diset di environment produksi; segera atur secret acak yang kuat.',
  });
}

initDb(DB_FILE);

const app = express();
const SESSION_COOKIE = 'll_session';
// Sesi petugas lebih singkat (12 jam) dengan idle timeout 30 menit.
const SESSION_HOURS = ROLE === 'petugas' ? 12 : 24 * 7;
const SESSION_IDLE_MS = ROLE === 'petugas' ? 30 * 60_000 : 7 * 86_400_000;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60_000;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', ROLE === 'petugas' ? 'DENY' : 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (ROLE === 'petugas') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Satu baris log terstruktur + satu sampel metrik untuk setiap permintaan.
app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const pathname = req.originalUrl.split('?')[0];
    metrics.recordRequest({ path: pathname, status: res.statusCode, ms });
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    log(level, 'request', {
      method: req.method,
      path: pathname,
      status: res.statusCode,
      ms: Math.round(ms),
    });
  });
  next();
});

// Aset ilustrasi demo bawaan repo (tidak tergantung folder uploads/ yang di-gitignore).
app.use(
  '/uploads/seed',
  express.static(seedAssetsDir, {
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    },
  })
);
app.use(
  '/uploads',
  express.static(uploadDir, {
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
    },
  })
);

/* ---------------------------- rate limiter ---------------------------- */

function createRateLimiter({ windowMs, max, message, keyFn }) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }, Math.max(60_000, windowMs));
  cleanup.unref?.();

  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : `${req.ip || 'local'}`;
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: message || 'Terlalu banyak permintaan. Silakan coba lagi nanti.' });
    }
    return next();
  };
}

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 20,
  message: 'Terlalu banyak percobaan login. Coba lagi dalam beberapa menit.',
});
const unlockLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 12,
  keyFn: (req) => `${req.ip || 'local'}:${String(req.params.code || '').toUpperCase()}`,
  message: 'Terlalu banyak percobaan PIN. Coba lagi dalam 10 menit.',
});
const reportLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 30,
  message: 'Terlalu banyak laporan dikirim dari jaringan ini. Coba lagi nanti.',
});
const interactionLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 40,
  message: 'Terlalu banyak interaksi. Silakan tunggu sebentar.',
});

/* ------------------------------- uploads ------------------------------ */

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function safeExtForMime(originalname, mimetype) {
  const raw = path.extname(originalname || '').toLowerCase();
  if (ALLOWED_IMAGE_EXTS.has(raw)) return raw;
  if (mimetype === 'image/png') return '.png';
  if (mimetype === 'image/webp') return '.webp';
  return '.jpg';
}

function hasValidImageMagic(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytesRead < 3) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return true;
    }
    // WEBP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function cleanupUploadedFiles(files) {
  if (!Array.isArray(files)) return;
  for (const file of files) {
    if (!file?.path) continue;
    try {
      fs.rmSync(file.path, { force: true });
    } catch {
      // Abaikan kegagalan hapus file sementara.
    }
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = safeExtForMime(file.originalname, file.mimetype);
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(new Error('File bukti harus berupa gambar JPG, PNG, atau WEBP.'));
      return;
    }
    cb(null, true);
  },
});

function uploadPhoto(req, res, next) {
  upload.array('photo', 3)(req, res, (err) => {
    if (err) {
      const message =
        err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran tiap foto maksimal 6 MB.' : err.message || 'Gagal mengunggah foto.';
      return res.status(400).json({ error: message });
    }
    if (Array.isArray(req.files) && req.files.length) {
      for (const file of req.files) {
        if (!hasValidImageMagic(file.path)) {
          cleanupUploadedFiles(req.files);
          return res.status(400).json({ error: 'Isi file bukan gambar JPG, PNG, atau WEBP yang valid.' });
        }
      }
    }
    return next();
  });
}

/* -------------------------------- realtime ---------------------------- */

const clients = new Set();

function broadcast(type, payload) {
  const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

function publish(report, type = 'report:update') {
  const fresh = report?.id ? getReportById(report.id) : null;
  broadcast(type, {
    ticketCode: fresh?.ticket_code ?? null,
    status: fresh?.status ?? null,
    reportId: fresh?.id ?? null,
    at: new Date().toISOString(),
  });
}

// Beri tahu klien (feed warga & dashboard) bahwa sebuah tiket sudah dihapus.
function publishDeleted(ticketCode) {
  broadcast('report:update', {
    ticketCode,
    status: null,
    reportId: null,
    deleted: true,
    at: new Date().toISOString(),
  });
}

app.get('/api/events', (req, res) => {
  // Stream real-time di API petugas wajib login agar orang luar tidak bisa menguping.
  if (ROLE === 'petugas' && !currentUser(req)) {
    return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  res.write(`event: ready\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
  clients.add(res);
  req.on('close', () => {
    clients.delete(res);
  });
});

const heartbeat = setInterval(() => {
  for (const res of clients) {
    try {
      res.write(': ping\n\n');
    } catch {
      clients.delete(res);
    }
  }
}, 25_000);
heartbeat.unref?.();

/* --------------------------------- auth ------------------------------- */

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

function currentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.position, u.specialty, u.is_active,
              s.expires_at, s.last_seen_at, s.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);
  if (!row) return null;
  const now = Date.now();
  if (new Date(row.expires_at).getTime() < now) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  // Idle timeout 30 menit untuk sesi petugas.
  const lastSeenMs = new Date(row.last_seen_at || row.created_at).getTime();
  if (ROLE === 'petugas' && Number.isFinite(lastSeenMs) && now - lastSeenMs > SESSION_IDLE_MS) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  // Akun yang dinonaktifkan admin langsung ditolak, bukan menunggu cookie habis.
  if (!row.is_active) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    return null;
  }
  // Perbarui last_seen_at paling sering tiap 60 detik agar tidak membebani SQLite.
  if (!Number.isFinite(lastSeenMs) || now - lastSeenMs > 60_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token = ?').run(new Date(now).toISOString(), token);
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    position: row.position,
    specialty: row.specialty,
  };
}

function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  req.user = user;
  return next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
    if (req.user.role !== role) return res.status(403).json({ error: 'Anda tidak memiliki akses ke halaman ini.' });
    return next();
  };
}

function createSession(res, userId, req = null) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const maxAgeMs = SESSION_HOURS * 3_600_000;
  const expires = new Date(created.getTime() + maxAgeMs);
  db.prepare(
    'INSERT INTO sessions (token, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(token, userId, created.toISOString(), created.toISOString(), expires.toISOString());
  const isHttps = Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https');
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: ROLE === 'petugas' ? 'strict' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: maxAgeMs,
  });
}

// Bersihkan sesi kedaluwarsa secara berkala agar tabel sessions tidak membengkak.
const sessionCleanup = setInterval(() => {
  try {
    db.prepare('DELETE FROM sessions WHERE datetime(expires_at) < datetime(?)').run(new Date().toISOString());
  } catch {
    // Abaikan jika db belum siap atau ditutup.
  }
}, 30 * 60_000);
sessionCleanup.unref?.();

function publicUser(user) {
  if (!user) return null;
  const { password_hash, ...rest } = user;
  return rest;
}

/* --------------------------- data laporan publik --------------------- */

// Nama pelapor disamarkan ("Budi S.") dan nomor telepon tidak pernah ikut
// keluar, supaya kode tiket yang dibagikan tidak membuka data pribadi warga.
function maskReporterName(name) {
  const clean = String(name || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-zA-Z0-9\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || /^warga anonim$/i.test(clean)) return 'Warga Anonim';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0];
  const initial = parts[1].match(/[a-zA-Z0-9]/)?.[0];
  return initial ? `${parts[0]} ${initial}.` : parts[0];
}

function publicReport(report) {
  if (!report) return null;
  const { reporter_phone: _phone, technician_phone: _technicianPhone, access_pin_hash: _pin, ...rest } = report;
  return {
    ...rest,
    reporter_name: report.anonymous ? 'Warga Anonim' : maskReporterName(report.reporter_name),
    anonymous: Boolean(report.anonymous),
    is_private: Boolean(report.is_private),
  };
}

// Laporan "terkunci" hanya menampilkan status kepada pemegang kode tiket.
// Judul, isi, lokasi, foto, dan timeline tetap tertutup untuk publik.
function lockedReport(report) {
  return {
    ticket_code: report.ticket_code,
    status: report.status,
    urgency: report.urgency,
    sla: slaFor(report),
    is_private: true,
  };
}

function ratingFor(reportId) {
  return db.prepare('SELECT score, comment, created_at FROM report_ratings WHERE report_id = ?').get(reportId) ?? null;
}

function ratingSummary() {
  const row = db.prepare('SELECT COUNT(*) AS count, AVG(score) AS average FROM report_ratings').get();
  return { count: row.count || 0, average: row.average ? Math.round(row.average * 10) / 10 : null };
}

function medianMinutes(values) {
  const clean = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!clean.length) return null;
  const middle = Math.floor(clean.length / 2);
  const ms = clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
  return Math.round(ms / 60_000);
}

/* ------------------------------ meta & public ------------------------- */

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Ringkasan kesehatan layanan: trafik, error rate, latensi, dan antrean sync.
// Hanya tersedia di API portal petugas dan wajib login sebagai admin, supaya
// angka operasional tidak bisa dibaca bebas dari portal warga.
if (ROLE === 'petugas') {
app.get('/api/metrics', requireAuth, requireRole('admin'), (_req, res) => {
  const outbox = db
    .prepare('SELECT COUNT(*) AS total, COALESCE(SUM(attempts), 0) AS attempts FROM sync_outbox')
    .get();
  const deadLetter = db.prepare('SELECT COUNT(*) AS total FROM sync_dead_letter').get();
  const pending = db
    .prepare('SELECT last_error FROM sync_outbox WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get();
  res.json(
    metrics.snapshot({
      service: { role: ROLE, database: path.basename(DB_FILE) },
      sync: {
        queueDepth: outbox.total,
        deadLetterDepth: deadLetter.total,
        pendingAttempts: outbox.attempts,
        queueLastError: pending?.last_error ?? null,
      },
      sseClients: clients.size,
      reports: publicStats().total,
    })
  );
});
}

app.get('/api/meta', (_req, res) => {
  res.json({
    categories: CATEGORIES,
    urgencies: URGENCIES,
    statuses: STATUS_KEYS.map((key) => ({ key, ...STATUS[key] })),
    kinds: [
      { key: 'keluhan', label: 'Keluhan Lapangan' },
      { key: 'usulan', label: 'Usulan Perbaikan' },
      { key: 'informasi', label: 'Tanya Layanan' },
    ],
    sla: SLA_HOURS,
  });
});

app.get('/api/public/stats', (_req, res) => {
  res.json(publicStats());
});

app.get('/api/public/reports', (req, res) => {
  const { status, category } = req.query;
  const limit = Math.min(Number(req.query.limit) || 12, 50);
  const where = ['r.is_private = 0'];
  const params = [];
  if (status && STATUS_KEYS.includes(status)) {
    where.push('r.status = ?');
    params.push(status);
  }
  if (category && CATEGORIES.includes(category)) {
    where.push('r.category = ?');
    params.push(category);
  }
  const rows = db
    .prepare(
      `SELECT r.id, r.ticket_code, r.reporter_name, r.anonymous, r.is_private, r.title, r.description, r.category,
              r.location_name, r.location_detail, r.urgency, r.status, r.rejection_reason,
              r.photo_before, r.photo_after, r.technician_note, r.created_at, r.updated_at,
              r.completed_at, u.name AS technician_name,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r LEFT JOIN users u ON u.id = r.assigned_to
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY datetime(r.created_at) DESC
       LIMIT ?`
    )
    .all(...params, limit);
  res.json({ reports: rows.map((row) => publicReport(row)), stats: publicStats() });
});

// Kandidat serupa untuk formulir warga. Hanya membaca data yang sudah ada,
// sehingga warga bisa memilih mendukung laporan lama sebelum mengirim tiket baru.
app.get('/api/public/reports/similar', (req, res) => {
  const draft = {
    title: String(req.query.title || '').trim(),
    category: String(req.query.category || '').trim(),
    locationName: String(req.query.locationName || '').trim(),
    locationDetail: String(req.query.locationDetail || '').trim(),
    ticket_code: String(req.query.exclude || '').trim() || null,
  };
  if (draft.title.length < 5) return res.json({ candidates: [] });

  const rows = db
    .prepare(
      `SELECT r.id, r.ticket_code, r.title, r.category, r.location_name, r.location_detail,
              r.urgency, r.status, r.created_at,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r
       WHERE r.status <> 'ditolak' AND r.merged_into IS NULL AND r.is_private = 0
       ORDER BY datetime(r.created_at) DESC
       LIMIT 200`
    )
    .all();

  // Ratakan hasil skor ke bentuk laporan agar UI tidak perlu membongkar nested.
  res.json({
    candidates: findDuplicates(draft, rows).map(({ report, score, reasons }) => ({ ...report, score, reasons })),
  });
});

app.get('/api/public/track/:code', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) {
    return res.status(404).json({ error: 'Kode tiket tidak ditemukan. Periksa kembali kode laporan Anda.' });
  }
  if (report.is_private) {
    return res.json({ locked: true, report: lockedReport(report), timeline: [], rating: null });
  }
  res.json({
    report: publicReport({ ...report, sla: slaFor(report) }),
    timeline: getTimeline(report.id),
    rating: ratingFor(report.id),
  });
});

// Buka laporan terkunci dengan PIN akses (hanya pemegang kode tiket).
app.post('/api/public/track/:code/unlock', unlockLimiter, (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (!report.is_private) return res.status(400).json({ error: 'Laporan ini tidak terkunci.' });
  const pin = String(req.body?.pin || '').trim();
  if (!report.access_pin_hash || !bcrypt.compareSync(pin, report.access_pin_hash)) {
    return res.status(403).json({ error: 'PIN akses tidak valid.' });
  }
  return res.json({
    report: publicReport({ ...report, sla: slaFor(report) }),
    timeline: getTimeline(report.id),
    rating: ratingFor(report.id),
  });
});

function readAccessPin(req) {
  return String(req.headers['x-access-pin'] || req.body?.pin || req.query?.pin || '').trim();
}

function verifyPrivateAccess(report, req) {
  if (!report.is_private) return true;
  const pin = readAccessPin(req);
  return Boolean(report.access_pin_hash && pin && bcrypt.compareSync(pin, report.access_pin_hash));
}

// Komentar dua arah pada laporan publik. Laporan terkunci hanya menerima
// komentar setelah PIN akses diverifikasi (diutamakan lewat header x-access-pin).
app.get('/api/public/reports/:code/comments', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (!verifyPrivateAccess(report, req)) {
    return res.status(403).json({ error: 'PIN akses diperlukan untuk laporan terkunci.' });
  }
  res.json({ comments: getComments(report.id) });
});

app.post('/api/public/reports/:code/comments', interactionLimiter, (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (!verifyPrivateAccess(report, req)) {
    return res.status(403).json({ error: 'PIN akses tidak valid.' });
  }
  const authorName = String(req.body?.authorName || 'Warga').trim().slice(0, 60) || 'Warga';
  const body = String(req.body?.body || '').trim();
  if (body.length < 2 || body.length > 500) {
    return res.status(400).json({ error: 'Komentar harus berisi 2-500 karakter.' });
  }
  const commentId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO report_comments (comment_id, report_id, author_type, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(commentId, report.id, 'warga', authorName, body, now);
  enqueueOutbox('comment:added', {
    ticket_code: report.ticket_code,
    comment: { comment_id: commentId, author_type: 'warga', author_name: authorName, body, created_at: now },
  });
  publish(getReportById(report.id), 'report:update');
  res.status(201).json({ ok: true, comment_id: commentId });
});

// Penilaian kepuasan warga setelah laporan selesai. Satu tiket punya satu
// penilaian (bisa diperbarui), dan hasilnya ikut disinkronkan ke portal pasangan.
app.post('/api/public/reports/:code/rating', interactionLimiter, (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (!verifyPrivateAccess(report, req)) {
    return res.status(403).json({ error: 'PIN akses tidak valid untuk laporan terkunci.' });
  }
  if (report.merged_into) {
    return res.status(400).json({ error: `Laporan ini sudah digabungkan ke ${report.merged_into}.` });
  }
  if (report.status !== 'selesai') {
    return res.status(400).json({ error: 'Penilaian kepuasan hanya bisa diberikan setelah laporan selesai.' });
  }

  const score = Number(req.body?.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    return res.status(400).json({ error: 'Nilai kepuasan harus bilangan bulat 1 sampai 5.' });
  }
  const comment = String(req.body?.comment || '').trim().slice(0, 500) || null;
  const createdAt = new Date().toISOString();

  db.prepare(
    'INSERT OR REPLACE INTO report_ratings (report_id, score, comment, created_at) VALUES (?, ?, ?, ?)'
  ).run(report.id, score, comment, createdAt);

  const rating = { score, comment, created_at: createdAt };
  addLog({
    reportId: report.id,
    actorName: 'Warga',
    action: 'Penilaian warga',
    note: `Kepuasan ${score}/5${comment ? ` — ${comment}` : '.'}`,
  });
  enqueueOutbox('rating:added', { ticket_code: report.ticket_code, rating });
  publish(getReportById(report.id));
  res.status(201).json({ ok: true, ticketCode: report.ticket_code, rating });
});

// Ringkasan akuntabilitas untuk halaman transparansi publik: kepatuhan SLA,
// median waktu verifikasi/perbaikan, tren 6 bulan, dan penilaian warga.
app.get('/api/public/transparency', (_req, res) => {
  const now = Date.now();
  // Kecualikan laporan duplikat yang sudah digabungkan agar angka tidak terhitung ganda.
  const rows = db.prepare('SELECT * FROM reports WHERE merged_into IS NULL').all();
  const mergedCount = db.prepare('SELECT COUNT(*) AS total FROM reports WHERE merged_into IS NOT NULL').get().total;
  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {});
  const stats = {
    total: rows.length,
    menunggu: counts.menunggu || 0,
    diterima: counts.diterima || 0,
    dikerjakan: counts.dikerjakan || 0,
    selesai: counts.selesai || 0,
    ditolak: counts.ditolak || 0,
    proses: (counts.diterima || 0) + (counts.dikerjakan || 0),
  };
  const tracked = rows.map((row) => withSla(row, now));
  const done = rows.filter((row) => row.status === 'selesai');
  const onTime = done.filter((row) => slaFor(row, now)?.state === 'selesai-tepat').length;
  const lateActive = tracked.filter((row) => !row.is_private && row.sla?.state === 'terlambat');

  const verifyDurations = rows
    .filter((row) => row.verified_at)
    .map((row) => new Date(row.verified_at).getTime() - new Date(row.created_at).getTime());
  const repairDurations = done
    .filter((row) => row.completed_at)
    .map((row) => new Date(row.completed_at).getTime() - new Date(row.created_at).getTime());

  const monthly = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - offset);
    date.setHours(0, 0, 0, 0);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const inMonth = rows.filter((row) => String(row.created_at).slice(0, 7) === key);
    monthly.push({
      month: key,
      total: inMonth.length,
      selesai: inMonth.filter((row) => row.status === 'selesai').length,
    });
  }

  res.json({
    stats,
    mergedCount,
    kepatuhan: done.length ? Math.round((onTime / done.length) * 100) : null,
    sla: { selesaiTepat: onTime, selesaiTerlambat: done.length - onTime, aktifTerlambat: lateActive.length },
    median: {
      verifikasiMenit: medianMinutes(verifyDurations),
      perbaikanMenit: medianMinutes(repairDurations),
    },
    rating: ratingSummary(),
    monthly,
    byCategory: CATEGORIES.map((category) => {
      const inCategory = rows.filter((row) => row.category === category);
      return {
        category,
        total: inCategory.length,
        selesai: inCategory.filter((row) => row.status === 'selesai').length,
      };
    }),
    terlambat: lateActive
      .sort((a, b) => a.sla.remainingMs - b.sla.remainingMs)
      .slice(0, 6)
      .map((row) => ({
        ticket_code: row.ticket_code,
        title: row.title,
        category: row.category,
        urgency: row.urgency,
        status: row.status,
        sla: row.sla,
      })),
  });
});

// Tolak lebih dulu sebelum multer menulis file, agar API petugas tidak
// menyimpan unggahan yang tidak dipakai.
function wargaOnly(_req, res, next) {
  if (ROLE === 'warga') return next();
  return res.status(404).json({ error: 'Laporan baru hanya diterima di Portal Warga.' });
}

app.post('/api/reports', wargaOnly, reportLimiter, uploadPhoto, (req, res) => {
  const fail = (status, error) => {
    cleanupUploadedFiles(req.files);
    return res.status(status).json({ error });
  };
  const body = req.body || {};
  const title = String(body.title || '').trim();
  const category = String(body.category || '').trim();
  const locationName = String(body.locationName || '').trim();
  const locationDetail = String(body.locationDetail || '').trim();
  const urgency = String(body.urgency || '').trim();
  const description = String(body.description || '').trim();
  const reporterName = String(body.reporterName || '').trim() || 'Warga Anonim';
  const reporterPhone = String(body.reporterPhone || '').trim() || null;

  if (title.length < 5) return fail(400, 'Judul kerusakan minimal 5 karakter.');
  if (!CATEGORIES.includes(category)) return fail(400, 'Kategori fasilitas tidak valid.');
  if (!URGENCIES.includes(urgency)) return fail(400, 'Tingkat urgensi tidak valid.');
  if (locationName.length < 4) return fail(400, 'Detail lokasi wajib diisi (nama jalan/gedung).');
  if (!req.files || !req.files.length) return fail(400, 'Foto bukti kerusakan wajib diunggah.');
  if (reporterPhone && !/^[0-9+()\-\s]{8,20}$/.test(reporterPhone)) {
    return fail(400, 'Nomor kontak/WhatsApp tidak valid.');
  }

  const kind = String(body.kind || 'keluhan').trim();
  if (!['keluhan', 'usulan', 'informasi'].includes(kind)) {
    return fail(400, 'Jenis laporan tidak valid.');
  }

  const flag = (value, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    return ['1', 'true', 'on', 'ya'].includes(String(value).toLowerCase()) ? 1 : 0;
  };
  const anonymous = flag(body.anonymous, 1);
  const isPrivate = flag(body.is_private, 0);

  let accessPinHash = null;
  if (isPrivate) {
    const pin = String(body.accessPin || body.access_pin || '').trim();
    if (!/^[0-9]{4,6}$/.test(pin)) {
      return fail(400, 'Laporan terkunci wajib memiliki PIN akses 4-6 digit.');
    }
    accessPinHash = bcrypt.hashSync(pin, 10);
  }

  let incidentAt = null;
  const incidentRaw = String(body.incidentAt || body.incident_at || '').trim();
  if (incidentRaw) {
    const when = new Date(incidentRaw);
    if (Number.isNaN(when.getTime())) {
      return fail(400, 'Waktu kejadian tidak valid.');
    }
    if (when.getTime() > Date.now() + 3_600_000) {
      return fail(400, 'Waktu kejadian tidak boleh di masa depan.');
    }
    incidentAt = when.toISOString();
  }

  const now = new Date().toISOString();
  const ticketCode = nextTicketCode();
  const photoPath = req.files.map((file) => `/uploads/${file.filename}`).join(',');

  const result = db
    .prepare(
      `INSERT INTO reports (ticket_code, reporter_name, reporter_phone, title, description, category,
        location_name, location_detail, urgency, status, photo_before, kind, incident_at, anonymous, is_private,
        access_pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      ticketCode,
      reporterName,
      reporterPhone,
      title,
      description || null,
      category,
      locationName,
      locationDetail || null,
      urgency,
      photoPath,
      kind,
      incidentAt,
      anonymous,
      isPrivate,
      accessPinHash,
      now,
      now
    );

  const reportId = Number(result.lastInsertRowid);
  addLog({
    reportId,
    actorName: reporterName,
    action: 'Laporan dibuat',
    note: `Laporan diterima sistem dengan kode tiket ${ticketCode}.`,
    to: 'menunggu',
  });

  const report = getReportById(reportId);
  publish(report, 'report:new');
  queueReportSync(report);
  res.status(201).json({ ticketCode, report: publicReport(report) });
});

// "Saya juga mengalami": warga menambah dukungan pada laporan yang sudah ada.
// Disimpan sebagai baris ber-support_id unik agar sinkronisasi antardatabase
// idempoten; dukungan yang telat datang tetap mengikuti laporan yang sudah digabung.
app.post('/api/public/reports/:code/support', wargaOnly, interactionLimiter, (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (report.is_private) {
    return res.status(403).json({ error: 'Laporan rahasia tidak bisa didukung secara publik.' });
  }
  if (report.merged_into) {
    return res.status(400).json({ error: `Laporan ini sudah digabungkan ke ${report.merged_into}.` });
  }
  if (report.status === 'ditolak') {
    return res.status(400).json({ error: 'Laporan yang ditolak tidak bisa didukung.' });
  }

  const reporterName = String(req.body?.reporterName || '').trim().slice(0, 80) || null;
  const support = {
    support_id: crypto.randomUUID(),
    reporter_name: reporterName,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    'INSERT INTO report_supports (support_id, report_id, reporter_name, created_at) VALUES (?, ?, ?, ?)'
  ).run(support.support_id, report.id, support.reporter_name, support.created_at);

  enqueueOutbox('support:added', { ticket_code: report.ticket_code, support });
  const fresh = getReportById(report.id);
  publish(fresh, 'report:update');
  res.status(201).json({ ok: true, ticketCode: report.ticket_code, supportCount: fresh.support_count, support });
});

/* ------------------------------ auth routes --------------------------- */

// Login staf hanya ada di API portal petugas.
if (ROLE === 'petugas') {
app.get('/api/auth/config', (_req, res) => {
  res.json({ demoEnabled: DEMO_ENABLED });
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) return res.status(400).json({ error: 'Email dan password wajib diisi.' });
  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email);
  if (!user) {
    log('warn', 'auth.login_failed', { email, reason: 'unknown_user', ip: req.ip });
    return res.status(401).json({ error: 'Email atau password salah.' });
  }
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    const minutesLeft = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60_000));
    log('warn', 'auth.account_locked_hit', { userId: user.id, ip: req.ip });
    return res.status(429).json({
      error: `Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${minutesLeft} menit.`,
    });
  }
  if (!bcrypt.compareSync(password, user.password_hash)) {
    const nextAttempts = Number(user.failed_login_attempts || 0) + 1;
    if (nextAttempts >= MAX_FAILED_LOGINS) {
      const lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
      db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
        nextAttempts,
        lockedUntil,
        user.id
      );
      log('warn', 'auth.account_locked', { userId: user.id, email: user.email, ip: req.ip, lockedUntil });
      return res.status(429).json({
        error: 'Terlalu banyak percobaan gagal (5×). Akun dikunci selama 15 menit demi keamanan.',
      });
    }
    db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(nextAttempts, user.id);
    log('warn', 'auth.login_failed', { userId: user.id, attempts: nextAttempts, ip: req.ip });
    return res.status(401).json({
      error: `Email atau password salah. Sisa percobaan sebelum terkunci: ${MAX_FAILED_LOGINS - nextAttempts}.`,
    });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'Akun ini sudah dinonaktifkan. Hubungi admin kota.' });
  }
  db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);
  createSession(res, user.id, req);
  log('info', 'auth.login_ok', { userId: user.id, role: user.role, ip: req.ip });
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/change-password', requireAuth, loginLimiter, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Password lama dan password baru wajib diisi.' });
  }
  if (newPassword.length < 10) {
    return res.status(400).json({ error: 'Password baru minimal 10 karakter demi keamanan.' });
  }
  if (newPassword === currentPassword) {
    return res.status(400).json({ error: 'Password baru tidak boleh sama dengan password lama.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Password lama tidak sesuai.' });
  }
  db.prepare('UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(
    bcrypt.hashSync(newPassword, 10),
    user.id
  );
  const keepToken = parseCookies(req)[SESSION_COOKIE];
  const revokedSessions = revokeSessions(user.id, { keepToken });
  log('info', 'auth.password_changed', { userId: user.id, revokedSessions });
  res.json({ ok: true, revokedSessions });
});

if (DEMO_ENABLED) {
app.post('/api/auth/demo', loginLimiter, (req, res) => {
  const role = String(req.body?.role || '');
  if (role !== 'admin' && role !== 'teknisi') return res.status(400).json({ error: 'Role demo tidak dikenal.' });
  const user = db
    .prepare(
      role === 'admin'
        ? "SELECT * FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY id ASC LIMIT 1"
        : "SELECT * FROM users WHERE role = 'teknisi' AND is_active = 1 ORDER BY id ASC LIMIT 1"
    )
    .get();
  if (!user) return res.status(404).json({ error: 'Akun demo belum tersedia.' });
  createSession(res, user.id, req);
  res.json({ user: publicUser(user) });
});
}
}

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = currentUser(req);
  res.json({ user });
});

/* ------------------------------ admin routes -------------------------- */

// Dashboard admin & teknisi tidak tersedia di API portal warga.
app.use(['/api/admin', '/api/tech'], (_req, res, next) => {
  if (ROLE === 'petugas') return next();
  return res.status(404).json({ error: 'Endpoint ini hanya tersedia di Portal Petugas.' });
});

const adminRouter = express.Router();
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/technicians', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.phone, u.specialty, u.position,
              SUM(CASE WHEN r.status IN ('diterima','dikerjakan') THEN 1 ELSE 0 END) AS active_tasks,
              SUM(CASE WHEN r.status = 'selesai' THEN 1 ELSE 0 END) AS completed_tasks
       FROM users u LEFT JOIN reports r ON r.assigned_to = u.id
       WHERE u.role = 'teknisi' AND u.is_active = 1
       GROUP BY u.id ORDER BY u.name`
    )
    .all();
  res.json({ technicians: rows.map((row) => ({ ...row, active_tasks: row.active_tasks || 0, completed_tasks: row.completed_tasks || 0 })) });
});

adminRouter.get('/reports', (req, res) => {
  const { status, category, urgency, q, technicianId } = req.query;
  const where = [];
  const params = [];
  if (status && STATUS_KEYS.includes(status)) {
    where.push('r.status = ?');
    params.push(status);
  }
  if (category && CATEGORIES.includes(category)) {
    where.push('r.category = ?');
    params.push(category);
  }
  if (urgency && URGENCIES.includes(urgency)) {
    where.push('r.urgency = ?');
    params.push(urgency);
  }
  if (technicianId && Number.isFinite(Number(technicianId))) {
    where.push('r.assigned_to = ?');
    params.push(Number(technicianId));
  }
  if (q && String(q).trim()) {
    where.push('(r.title LIKE ? OR r.ticket_code LIKE ? OR r.location_name LIKE ? OR r.reporter_name LIKE ?)');
    const term = `%${String(q).trim()}%`;
    params.push(term, term, term, term);
  }
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT r.*, u.name AS technician_name,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r LEFT JOIN users u ON u.id = r.assigned_to
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY datetime(r.created_at) DESC`
    )
    .all(...params);

  const byCategory = db
    .prepare('SELECT category, COUNT(*) AS total FROM reports GROUP BY category')
    .all()
    .map((row) => ({ ...row }));

  // Ringkasan SLA dihitung dari seluruh laporan (bukan hasil filter) supaya angka
  // eskalasi tidak berubah hanya karena admin sedang menyaring daftar.
  const slaRows = db
    .prepare(
      `SELECT r.id, r.ticket_code, r.title, r.location_name, r.urgency, r.status,
              r.created_at, r.completed_at, r.updated_at, r.escalated_at,
              u.name AS technician_name
       FROM reports r LEFT JOIN users u ON u.id = r.assigned_to`
    )
    .all();

  res.json({
    reports: rows.map((row) => withSla(row, now)),
    stats: publicStats(),
    byCategory,
    statuses: STATUS_KEYS.map((key) => ({ key, ...STATUS[key] })),
    sla: summarizeSla(slaRows.map((row) => withSla(row, now)), { now }),
  });
});

adminRouter.get('/reports/:id/comments', (req, res) => {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  res.json({ comments: getComments(report.id) });
});

adminRouter.post('/reports/:id/comments', (req, res) => {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  const body = String(req.body?.body || '').trim();
  if (body.length < 2 || body.length > 500) {
    return res.status(400).json({ error: 'Komentar harus berisi 2-500 karakter.' });
  }
  const commentId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO report_comments (comment_id, report_id, author_type, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(commentId, report.id, 'petugas', req.user.name, body, now);
  enqueueOutbox('comment:added', {
    ticket_code: report.ticket_code,
    comment: { comment_id: commentId, author_type: 'petugas', author_name: req.user.name, body, created_at: now },
  });
  publish(getReportById(report.id), 'report:update');
  res.status(201).json({ ok: true, comment_id: commentId });
});

adminRouter.get('/reports/:id', (req, res) => {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  res.json({
    report: { ...report, sla: slaFor(report) },
    timeline: getTimeline(report.id),
    comments: getComments(report.id),
    rating: ratingFor(report.id),
  });
});

// Hapus permanen, khusus admin. Dipakai agar kriteria CRUD "Delete" terpenuhi
// secara literal: baris laporan, timeline, dan foto unggahannya ikut dibuang.
adminRouter.delete('/reports/:id', (req, res) => {
  const id = Number(req.params.id);
  const report = getReportById(id);
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });

  // Buang perubahan yang masih mengantre untuk tiket ini, supaya portal
  // pasangan tidak menghidupkan kembali laporan yang sudah dihapus.
  for (const row of db.prepare('SELECT id, payload FROM sync_outbox').all()) {
    try {
      const payload = JSON.parse(row.payload);
      const matches =
        payload?.report?.ticket_code === report.ticket_code ||
        payload?.ticket_code === report.ticket_code ||
        payload?.duplicate === report.ticket_code ||
        payload?.target === report.ticket_code;
      if (matches) {
        db.prepare('DELETE FROM sync_outbox WHERE id = ?').run(row.id);
      }
    } catch {
      // Payload rusak dilewati; flushOutbox tetap menanganinya sendiri.
    }
  }

  db.prepare('DELETE FROM report_logs WHERE report_id = ?').run(id);
  db.prepare('DELETE FROM reports WHERE id = ?').run(id);

  // Foto seed adalah aset demo bersama; yang dihapus hanya unggahan warga/teknisi.
  const allPhotos = [report.photo_before, report.photo_after]
    .filter(Boolean)
    .flatMap((value) => String(value).split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  for (const photo of allPhotos) {
    if (!photo.startsWith('/uploads/') || photo.startsWith('/uploads/seed/')) continue;
    try {
      fs.rmSync(path.join(uploadDir, path.basename(photo)), { force: true });
    } catch (error) {
      log('error', 'upload.delete_failed', { photo, error: String(error?.message || error) });
    }
  }

  publishDeleted(report.ticket_code);
  enqueueOutbox('report:deleted', { ticket_code: report.ticket_code });
  res.json({ ok: true, ticketCode: report.ticket_code });
});

adminRouter.patch('/reports/:id', (req, res) => {
  const id = Number(req.params.id);
  const report = getReportById(id);
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });

  const { urgency, status, rejectionReason } = req.body || {};
  const now = new Date().toISOString();
  const updates = [];
  const params = [];
  let statusFrom = null;
  let statusTo = null;
  let logAction = null;
  let logNote = null;

  if (urgency !== undefined) {
    if (!URGENCIES.includes(urgency)) return res.status(400).json({ error: 'Tingkat urgensi tidak valid.' });
    if (urgency !== report.urgency) {
      updates.push('urgency = ?');
      params.push(urgency);
      if (!logAction) {
        logAction = 'Urgensi diperbarui';
        logNote = `Tingkat urgensi diubah dari ${report.urgency} menjadi ${urgency}.`;
      }
    }
  }

  if (status !== undefined) {
    if (!STATUS_KEYS.includes(status)) return res.status(400).json({ error: 'Status tidak valid.' });
    if (status === report.status) return res.status(400).json({ error: 'Status laporan sudah sama.' });
    if (status === 'ditolak') {
      const reason = String(rejectionReason || '').trim();
      if (reason.length < 10) {
        return res.status(400).json({ error: 'Alasan penolakan wajib diisi minimal 10 karakter.' });
      }
      updates.push('rejection_reason = ?');
      params.push(reason);
      logAction = 'Laporan ditolak';
      logNote = reason;
    } else if (status === 'diterima') {
      if (report.status !== 'menunggu') {
        return res.status(400).json({ error: 'Hanya laporan yang menunggu verifikasi yang bisa diterima.' });
      }
      if (!report.assigned_to) {
        // verification without assignment is allowed; the admin can assign afterwards
      }
      updates.push('verified_at = ?');
      params.push(now);
      logAction = 'Laporan diverifikasi';
      logNote = 'Laporan dinyatakan valid oleh pengurus kota.';
    } else if (status === 'menunggu') {
      if (report.merged_into) {
        return res.status(400).json({
          error: `Laporan ini sudah digabungkan ke ${report.merged_into} dan tidak bisa dibuka kembali.`,
        });
      }
      if (report.status !== 'ditolak') return res.status(400).json({ error: 'Laporan hanya bisa dibuka kembali dari status ditolak.' });
      updates.push('rejection_reason = NULL', 'verified_at = NULL');
      logAction = 'Laporan dibuka kembali';
      logNote = 'Laporan dikembalikan ke antrean verifikasi.';
    } else {
      return res.status(400).json({ error: 'Perubahan status ini tidak diizinkan dari dashboard pengurus.' });
    }
    updates.push('status = ?');
    params.push(status);
    statusFrom = report.status;
    statusTo = status;
  }

  if (!updates.length) return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });

  updates.push('updated_at = ?');
  params.push(now);
  params.push(id);
  db.prepare(`UPDATE reports SET ${updates.join(', ')} WHERE id = ?`).run(...params);

  if (statusTo) {
    addLog({
      reportId: id,
      actorId: req.user.id,
      actorName: req.user.name,
      action: logAction,
      note: logNote,
      from: statusFrom,
      to: statusTo,
    });
  } else if (logAction) {
    addLog({ reportId: id, actorId: req.user.id, actorName: req.user.name, action: logAction, note: logNote });
  }

  const updated = getReportById(id);
  publish(updated);
  queueReportSync(updated);
  res.json({ report: { ...updated } });
});

adminRouter.post('/reports/:id/assign', (req, res) => {
  const id = Number(req.params.id);
  const report = getReportById(id);
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  if (report.status === 'menunggu') {
    return res.status(400).json({ error: 'Verifikasi laporan terlebih dahulu sebelum menugaskan teknisi.' });
  }
  if (report.status === 'selesai' || report.status === 'ditolak') {
    return res.status(400).json({ error: 'Laporan yang sudah selesai atau ditolak tidak bisa ditugaskan.' });
  }
  const technicianId = Number(req.body?.technicianId);
  const technician = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'teknisi' AND is_active = 1")
    .get(technicianId);
  if (!technician) return res.status(400).json({ error: 'Teknisi aktif tidak ditemukan.' });

  db.prepare('UPDATE reports SET assigned_to = ?, updated_at = ? WHERE id = ?').run(technician.id, new Date().toISOString(), id);
  addLog({
    reportId: id,
    actorId: req.user.id,
    actorName: req.user.name,
    action: 'Teknisi ditugaskan',
    note: `${technician.name} ditugaskan untuk menangani laporan ini.`,
  });

  const updated = getReportById(id);
  publish(updated);
  queueReportSync(updated);
  res.json({ report: { ...updated } });
});

/* ---------------------- duplikat & dukungan warga ------------------- */

// Kandidat yang bisa digabungkan ke tiket ini (dipakai panel detail admin).
adminRouter.get('/reports/:id/duplicates', (req, res) => {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });

  const rows = db
    .prepare(
      `SELECT r.id, r.ticket_code, r.title, r.category, r.location_name, r.location_detail,
              r.urgency, r.status, r.created_at, r.merged_into,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r
       WHERE r.id <> ? AND r.status <> 'ditolak' AND r.merged_into IS NULL`
    )
    .all(report.id);

  res.json({
    candidates: findDuplicates(report, rows, { limit: 5 }).map(({ report: row, score, reasons }) => ({
      ...row,
      score,
      reasons,
    })),
  });
});

// Gabungkan laporan duplikat ke laporan utama. Dukungan warga ikut pindah,
// tiket duplikat ditutup sebagai "ditolak" dengan tautan ke tiket utama, dan
// kedua portal menerima perubahan yang sama.
adminRouter.post('/reports/:id/merge', (req, res) => {
  const target = getReportById(Number(req.params.id));
  if (!target) return res.status(404).json({ error: 'Laporan utama tidak ditemukan.' });

  const duplicate = getReportById(Number(req.body?.duplicateId));
  if (!duplicate) return res.status(400).json({ error: 'Laporan duplikat tidak ditemukan.' });
  if (duplicate.id === target.id) {
    return res.status(400).json({ error: 'Laporan tidak bisa digabungkan ke dirinya sendiri.' });
  }
  if (target.merged_into) {
    return res.status(400).json({ error: `Laporan ini sudah digabungkan ke ${target.merged_into}.` });
  }
  if (duplicate.merged_into) {
    return res.status(400).json({ error: `${duplicate.ticket_code} sudah digabungkan ke ${duplicate.merged_into}.` });
  }
  if (target.status === 'ditolak') {
    return res.status(400).json({ error: 'Laporan yang ditolak tidak bisa menjadi laporan utama.' });
  }
  if (duplicate.status === 'selesai') {
    return res.status(400).json({ error: 'Laporan yang sudah selesai tidak bisa digabungkan.' });
  }

  const now = new Date().toISOString();
  let movedSupports = 0;
  let movedComments = 0;
  const reasonBase = `Laporan ini digabungkan ke ${target.ticket_code} karena melaporkan kerusakan yang sama.`;

  db.exec('BEGIN IMMEDIATE');
  try {
    movedSupports = db
      .prepare('SELECT COUNT(*) AS total FROM report_supports WHERE report_id = ?')
      .get(duplicate.id).total;
    movedComments = db
      .prepare('SELECT COUNT(*) AS total FROM report_comments WHERE report_id = ?')
      .get(duplicate.id).total;

    // Pindahkan dukungan & komentar ke laporan utama secara atomik.
    db.prepare('UPDATE OR IGNORE report_supports SET report_id = ? WHERE report_id = ?').run(target.id, duplicate.id);
    db.prepare('DELETE FROM report_supports WHERE report_id = ?').run(duplicate.id);
    db.prepare('UPDATE OR IGNORE report_comments SET report_id = ? WHERE report_id = ?').run(target.id, duplicate.id);
    db.prepare('DELETE FROM report_comments WHERE report_id = ?').run(duplicate.id);

    const dupRating = db.prepare('SELECT * FROM report_ratings WHERE report_id = ?').get(duplicate.id);
    const targetRating = db.prepare('SELECT report_id FROM report_ratings WHERE report_id = ?').get(target.id);
    if (dupRating && !targetRating) {
      db.prepare('UPDATE report_ratings SET report_id = ? WHERE report_id = ?').run(target.id, duplicate.id);
    }

    const reason = `${reasonBase} ${movedSupports} dukungan warga dialihkan ke laporan utama.`;
    db.prepare(
      "UPDATE reports SET status = 'ditolak', merged_into = ?, rejection_reason = ?, updated_at = ? WHERE id = ?"
    ).run(target.ticket_code, reason, now, duplicate.id);

    addLog({
      reportId: target.id,
      actorId: req.user.id,
      actorName: req.user.name,
      action: 'Laporan digabungkan',
      note: `${duplicate.ticket_code} (${duplicate.reporter_name}) digabungkan ke tiket ini. ${movedSupports} dukungan${movedComments ? ` dan ${movedComments} komentar` : ''} dialihkan.`,
      at: now,
    });
    addLog({
      reportId: duplicate.id,
      actorId: req.user.id,
      actorName: req.user.name,
      action: 'Laporan digabungkan',
      note: `Laporan digabungkan ke ${target.ticket_code} oleh ${req.user.name}.`,
      from: duplicate.status,
      to: 'ditolak',
      at: now,
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const freshTarget = getReportById(target.id);
  const freshDuplicate = getReportById(duplicate.id);
  publish(freshTarget);
  publish(freshDuplicate);
  queueReportSync(freshDuplicate);
  queueReportSync(freshTarget);
  // Kabari portal pasangan agar dukungan di sana ikut pindah, tanpa bergantung
  // pada urutan sinkronisasi laporan.
  enqueueOutbox('report:merged', { duplicate: freshDuplicate.ticket_code, target: freshTarget.ticket_code });

  res.json({
    report: withSla(freshTarget),
    merged: { ...freshDuplicate, sla: slaFor(freshDuplicate) },
    movedSupports,
  });
});

/* ------------------------- kelola akun petugas ---------------------- */

// CRUD entitas kedua: admin mengelola akun admin/teknisi tanpa menyentuh
// database secara manual. Dua pengaman utama: admin tidak bisa mengunci dirinya
// sendiri, dan akun nonaktif langsung kehilangan seluruh sesinya.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+()\-\s]{8,20}$/;

const STAFF_SELECT = `
  SELECT u.id, u.name, u.email, u.phone, u.position, u.specialty, u.role, u.is_active, u.created_at,
         SUM(CASE WHEN r.status IN ('diterima','dikerjakan') THEN 1 ELSE 0 END) AS active_tasks,
         SUM(CASE WHEN r.status = 'selesai' THEN 1 ELSE 0 END) AS completed_tasks
  FROM users u LEFT JOIN reports r ON r.assigned_to = u.id
`;

function staffSummary(row, currentUserId) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    position: row.position,
    specialty: row.specialty,
    role: row.role,
    active: Boolean(row.is_active),
    created_at: row.created_at,
    active_tasks: Number(row.active_tasks || 0),
    completed_tasks: Number(row.completed_tasks || 0),
    is_self: row.id === currentUserId,
  };
}

function revokeSessions(userId, { keepToken = null } = {}) {
  const result = keepToken
    ? db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(userId, keepToken)
    : db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(result.changes || 0);
}

adminRouter.get('/users', (req, res) => {
  const rows = db.prepare(`${STAFF_SELECT} GROUP BY u.id ORDER BY u.role ASC, u.name ASC`).all();
  res.json({
    users: rows.map((row) => staffSummary(row, req.user.id)),
    summary: {
      total: rows.length,
      aktif: rows.filter((row) => row.is_active).length,
      nonaktif: rows.filter((row) => !row.is_active).length,
      admin: rows.filter((row) => row.role === 'admin' && row.is_active).length,
      teknisi: rows.filter((row) => row.role === 'teknisi' && row.is_active).length,
    },
  });
});

adminRouter.post('/users', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const role = String(body.role || 'teknisi');
  const phone = String(body.phone || '').trim() || null;
  const position = String(body.position || '').trim() || null;
  const specialty = String(body.specialty || '').trim() || null;

  if (name.length < 3) return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: 'Format email tidak valid.' });
  if (!['admin', 'teknisi'].includes(role)) return res.status(400).json({ error: 'Peran akun harus admin atau teknisi.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password minimal 8 karakter.' });
  if (phone && !PHONE_PATTERN.test(phone)) return res.status(400).json({ error: 'Nomor telepon tidak valid.' });
  if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email)) {
    return res.status(409).json({ error: 'Email sudah dipakai akun lain.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO users (name, email, phone, position, specialty, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(name, email, phone, position, specialty, bcrypt.hashSync(password, 10), role, now);

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  queueUserSync(created);
  log('info', 'staff.created', { id: created.id, role, by: req.user.id });
  res.status(201).json({ user: staffSummary(created, req.user.id) });
});

adminRouter.patch('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Akun tidak ditemukan.' });

  const body = req.body || {};
  const updates = [];
  const params = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 3) return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    updates.push('name = ?');
    params.push(name);
  }
  if (body.phone !== undefined) {
    const phone = String(body.phone || '').trim() || null;
    if (phone && !PHONE_PATTERN.test(phone)) return res.status(400).json({ error: 'Nomor telepon tidak valid.' });
    updates.push('phone = ?');
    params.push(phone);
  }
  if (body.position !== undefined) {
    updates.push('position = ?');
    params.push(String(body.position || '').trim() || null);
  }
  if (body.specialty !== undefined) {
    updates.push('specialty = ?');
    params.push(String(body.specialty || '').trim() || null);
  }

  const nextRole = body.role === undefined ? target.role : String(body.role);
  if (body.role !== undefined) {
    if (!['admin', 'teknisi'].includes(nextRole)) {
      return res.status(400).json({ error: 'Peran akun harus admin atau teknisi.' });
    }
    if (id === req.user.id && nextRole !== 'admin') {
      return res.status(400).json({ error: 'Anda tidak bisa menurunkan peran akun sendiri. Minta admin lain melakukannya.' });
    }
    updates.push('role = ?');
    params.push(nextRole);
  }

  const nextActive = body.isActive === undefined ? Boolean(target.is_active) : Boolean(body.isActive);
  if (body.isActive !== undefined) {
    if (id === req.user.id && !nextActive) {
      return res.status(400).json({ error: 'Anda tidak bisa menonaktifkan akun sendiri.' });
    }
    updates.push('is_active = ?');
    params.push(nextActive ? 1 : 0);
  }

  // Jangan sampai dashboard petugas kehilangan admin terakhir.
  const losesAdmin =
    target.role === 'admin' && Boolean(target.is_active) && (nextRole !== 'admin' || !nextActive);
  if (losesAdmin) {
    const others = db
      .prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?")
      .get(id).total;
    if (!others) {
      return res
        .status(400)
        .json({ error: 'Minimal harus ada satu admin aktif. Tambahkan admin lain sebelum menonaktifkan akun ini.' });
    }
  }

  if (!updates.length) return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });

  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params, id);

  // Nonaktif = seluruh sesi user itu dicabut saat ini juga.
  const revokedSessions = body.isActive !== undefined && !nextActive ? revokeSessions(id) : 0;

  const fresh = db.prepare(`${STAFF_SELECT} WHERE u.id = ? GROUP BY u.id`).get(id);
  queueUserSync(fresh);
  log('info', 'staff.updated', {
    id,
    by: req.user.id,
    role: nextRole,
    active: nextActive,
    revokedSessions,
  });
  res.json({ user: staffSummary(fresh, req.user.id), revokedSessions });
});

adminRouter.post('/users/:id/reset-password', (req, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Akun tidak ditemukan.' });

  const password = String(req.body?.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), id);

  // Password baru harus dipakai di semua perangkat, jadi sesi lama dicabut.
  // Sesi admin yang sedang membuka halaman ini dibiarkan agar tidak ikut keluar.
  const keepToken = id === req.user.id ? parseCookies(req)[SESSION_COOKIE] : null;
  const revokedSessions = revokeSessions(id, { keepToken });

  log('info', 'staff.password_reset', { id, by: req.user.id, revokedSessions });
  res.json({ ok: true, revokedSessions });
});

app.use('/api/admin', adminRouter);

/* ---------------------------- technician routes ----------------------- */

const techRouter = express.Router();
techRouter.use(requireAuth, requireRole('teknisi'));

techRouter.get('/reports', (req, res) => {
  const rows = db
    .prepare(
      `SELECT r.*, u.name AS technician_name
       FROM reports r JOIN users u ON u.id = r.assigned_to
       WHERE r.assigned_to = ?
       ORDER BY CASE r.status WHEN 'dikerjakan' THEN 0 WHEN 'diterima' THEN 1 WHEN 'selesai' THEN 2 ELSE 3 END,
                datetime(r.created_at) DESC`
    )
    .all(req.user.id);
  const now = Date.now();
  const reports = rows.map((row) => withSla(row, now));
  res.json({
    reports,
    sla: summarizeSla(reports, { now, escalationLimit: 5 }),
    stats: {
      assigned: reports.length,
      active: reports.filter((r) => r.status === 'dikerjakan').length,
      queued: reports.filter((r) => r.status === 'diterima').length,
      completed: reports.filter((r) => r.status === 'selesai').length,
    },
  });
});

techRouter.get('/reports/:id', (req, res) => {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  if (report.assigned_to !== req.user.id) return res.status(403).json({ error: 'Laporan ini bukan tugas Anda.' });
  res.json({
    report: { ...report, sla: slaFor(report) },
    timeline: getTimeline(report.id),
    comments: getComments(report.id),
    rating: ratingFor(report.id),
  });
});

function loadOwnReport(req, res, next) {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  if (report.assigned_to !== req.user.id) return res.status(403).json({ error: 'Laporan ini bukan tugas Anda.' });
  req.report = report;
  return next();
}

techRouter.get('/reports/:id/comments', loadOwnReport, (req, res) => {
  res.json({ comments: getComments(req.report.id) });
});

techRouter.post('/reports/:id/comments', loadOwnReport, (req, res) => {
  const body = String(req.body?.body || '').trim();
  if (body.length < 2 || body.length > 500) {
    return res.status(400).json({ error: 'Komentar harus berisi 2-500 karakter.' });
  }
  const commentId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO report_comments (comment_id, report_id, author_type, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(commentId, req.report.id, 'petugas', req.user.name, body, now);
  enqueueOutbox('comment:added', {
    ticket_code: req.report.ticket_code,
    comment: { comment_id: commentId, author_type: 'petugas', author_name: req.user.name, body, created_at: now },
  });
  publish(getReportById(req.report.id), 'report:update');
  res.status(201).json({ ok: true, comment_id: commentId });
});

techRouter.post('/reports/:id/start', loadOwnReport, (req, res) => {
  const report = req.report;
  if (report.status !== 'diterima') {
    return res.status(400).json({ error: 'Hanya tugas berstatus Diterima yang bisa dimulai.' });
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE reports SET status = 'dikerjakan', started_at = ?, updated_at = ? WHERE id = ?").run(now, now, report.id);
  addLog({
    reportId: report.id,
    actorId: req.user.id,
    actorName: req.user.name,
    action: 'Pengerjaan dimulai',
    note: 'Teknisi tiba di lokasi dan mulai melakukan perbaikan.',
    from: 'diterima',
    to: 'dikerjakan',
  });
  const updated = getReportById(report.id);
  publish(updated);
  queueReportSync(updated);
  res.json({ report: { ...updated } });
});

techRouter.post('/reports/:id/complete', loadOwnReport, uploadPhoto, (req, res) => {
  const fail = (status, error) => {
    cleanupUploadedFiles(req.files);
    return res.status(status).json({ error });
  };
  const report = req.report;
  if (!['dikerjakan', 'diterima'].includes(report.status)) {
    return fail(400, 'Laporan ini tidak sedang dalam pengerjaan.');
  }
  if (!req.files || !req.files.length) return fail(400, 'Foto bukti setelah perbaikan wajib diunggah.');
  const note = String(req.body?.note || '').trim();
  if (note.length < 5) return fail(400, 'Catatan tindakan perbaikan minimal 5 karakter.');

  const now = new Date().toISOString();
  const photoAfter = req.files.map((file) => `/uploads/${file.filename}`).join(',');
  db.prepare(
    `UPDATE reports SET status = 'selesai', photo_after = ?, technician_note = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(photoAfter, note, now, now, report.id);

  addLog({
    reportId: report.id,
    actorId: req.user.id,
    actorName: req.user.name,
    action: 'Perbaikan selesai',
    note,
    from: report.status,
    to: 'selesai',
  });

  const updated = getReportById(report.id);
  publish(updated);
  queueReportSync(updated);
  res.json({ report: { ...updated } });
});

app.use('/api/tech', techRouter);

/* -------------------------- sinkronisasi dua DB ------------------------ */

// Database warga dan petugas terpisah, tetapi setiap perubahan dikirim ke
// portal pasangan lewat outbox agar kedua web tetap menampilkan data yang sama.
const REPORT_FIELDS = [
  'ticket_code',
  'reporter_name',
  'reporter_phone',
  'title',
  'description',
  'category',
  'location_name',
  'location_detail',
  'urgency',
  'status',
  'rejection_reason',
  'assigned_to',
  'photo_before',
  'photo_after',
  'technician_note',
  'created_at',
  'updated_at',
  'verified_at',
  'started_at',
  'completed_at',
  'escalated_at',
  'merged_into',
  'kind',
  'incident_at',
  'anonymous',
  'is_private',
  'access_pin_hash',
];

function enqueueOutbox(event, payload) {
  db.prepare('INSERT INTO sync_outbox (event, payload, created_at) VALUES (?, ?, ?)').run(
    event,
    JSON.stringify(payload),
    new Date().toISOString()
  );
  void flushOutbox();
}

const MAX_SYNC_ATTEMPTS = 8;

function moveOutboxToDeadLetter(row, errorMessage) {
  db.prepare(
    'INSERT INTO sync_dead_letter (event, payload, attempts, last_error, failed_at) VALUES (?, ?, ?, ?, ?)'
  ).run(row.event, row.payload, row.attempts + 1, String(errorMessage || '').slice(0, 500), new Date().toISOString());
  db.prepare('DELETE FROM sync_outbox WHERE id = ?').run(row.id);
}

let syncing = false;

async function flushOutbox() {
  if (syncing) return;
  syncing = true;
  try {
    for (;;) {
      const row = db.prepare('SELECT * FROM sync_outbox ORDER BY id ASC LIMIT 1').get();
      if (!row) break;
      try {
        const response = await fetch(`${PEER_URL}/internal/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-token': SYNC_TOKEN },
          body: JSON.stringify({ event: row.event, payload: JSON.parse(row.payload) }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          if (response.status >= 500) {
            throw new Error(`Portal pasangan sedang bermasalah (HTTP ${response.status}).`);
          }
          // 4xx = payload memang tidak valid; pindahkan ke dead-letter agar tidak
          // menahan antrean berikutnya sekaligus tidak hilang tanpa jejak.
          const detail = await response.text();
          metrics.markSyncRejected(detail);
          log('warn', 'sync.rejected', {
            event: row.event,
            outboxId: row.id,
            status: response.status,
            detail: detail.slice(0, 200),
          });
          moveOutboxToDeadLetter(row, `HTTP ${response.status}: ${detail}`);
          continue;
        }
        db.prepare('DELETE FROM sync_outbox WHERE id = ?').run(row.id);
        metrics.markSyncSent();
        log('debug', 'sync.sent', { event: row.event, outboxId: row.id });
      } catch (error) {
        const message = String(error?.message || error).slice(0, 200);
        const nextAttempts = row.attempts + 1;
        metrics.markSyncFailure(message);
        if (nextAttempts >= MAX_SYNC_ATTEMPTS) {
          log('error', 'sync.dead_letter', { event: row.event, outboxId: row.id, error: message });
          moveOutboxToDeadLetter(row, message);
          continue;
        }
        db.prepare('UPDATE sync_outbox SET attempts = ?, last_error = ? WHERE id = ?').run(
          nextAttempts,
          message,
          row.id
        );
        log('warn', 'sync.retry', { event: row.event, outboxId: row.id, attempts: nextAttempts, error: message });
        break; // dicoba lagi pada interval berikutnya
      }
    }
  } finally {
    syncing = false;
  }
}

// Kirim metadata akun petugas (tanpa password_hash) agar portal warga dapat
// menampilkan nama & spesialisasi teknisi baru yang ditugaskan.
function queueUserSync(user) {
  if (!user?.id || !user?.email) return;
  enqueueOutbox('user:upserted', {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      position: user.position ?? null,
      specialty: user.specialty ?? null,
      role: user.role,
      is_active: user.is_active ? 1 : 0,
      created_at: user.created_at || new Date().toISOString(),
    },
  });
}

function applyRemoteUser({ user } = {}) {
  if (!user?.id || !user?.email || !['admin', 'teknisi'].includes(user.role)) {
    throw new Error('Payload user tidak lengkap.');
  }
  const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(user.id);
  if (existing) {
    db.prepare(
      `UPDATE users SET name = ?, email = ?, position = ?, specialty = ?, role = ?, is_active = ?
       WHERE id = ?`
    ).run(
      user.name,
      user.email,
      user.position ?? null,
      user.specialty ?? null,
      user.role,
      user.is_active ? 1 : 0,
      user.id
    );
  } else {
    // Portal warga tidak membuka endpoint login, jadi isi hash placeholder acak.
    const placeholderHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 6);
    db.prepare(
      `INSERT OR IGNORE INTO users (id, name, email, phone, position, specialty, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    ).run(
      user.id,
      user.name,
      user.email,
      user.position ?? null,
      user.specialty ?? null,
      placeholderHash,
      user.role,
      user.is_active ? 1 : 0,
      user.created_at || new Date().toISOString()
    );
  }
  return user.id;
}

// Kirim salinan laporan + timeline ke database portal pasangan.
function queueReportSync(report) {
  if (!report?.ticket_code) return;
  enqueueOutbox(ROLE === 'petugas' ? 'report:changed' : 'report:created', {
    report: Object.fromEntries(REPORT_FIELDS.map((field) => [field, report[field] ?? null])),
    timeline: getTimeline(report.id).map((log) => ({
      actor_id: log.actor_id,
      actor_name: log.actor_name,
      action: log.action,
      note: log.note,
      status_from: log.status_from,
      status_to: log.status_to,
      created_at: log.created_at,
    })),
  });
}

// Terapkan laporan dari portal pasangan (upsert berdasarkan kode tiket).
function applyRemoteReport({ report, timeline = [] }) {
  if (!report?.ticket_code) throw new Error('Payload laporan tanpa kode tiket.');

  const assignedTo =
    report.assigned_to && db.prepare('SELECT id FROM users WHERE id = ?').get(report.assigned_to)
      ? report.assigned_to
      : null;
  const values = REPORT_FIELDS.map((field) =>
    field === 'assigned_to' ? assignedTo : report[field] ?? null
  );

  const existing = db.prepare('SELECT id FROM reports WHERE ticket_code = ?').get(report.ticket_code);
  let reportId;
  if (existing) {
    const assignments = REPORT_FIELDS.map((field) => `${field} = ?`).join(', ');
    db.prepare(`UPDATE reports SET ${assignments} WHERE id = ?`).run(...values, existing.id);
    reportId = existing.id;
  } else {
    const result = db
      .prepare(
        `INSERT INTO reports (${REPORT_FIELDS.join(', ')}) VALUES (${REPORT_FIELDS.map(() => '?').join(', ')})`
      )
      .run(...values);
    reportId = Number(result.lastInsertRowid);
  }

  // Timeline ditulis ulang agar hasil sinkronisasi selalu idempoten.
  db.prepare('DELETE FROM report_logs WHERE report_id = ?').run(reportId);
  const insertLog = db.prepare(
    `INSERT INTO report_logs (report_id, actor_id, actor_name, action, note, status_from, status_to, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const log of timeline) {
    insertLog.run(
      reportId,
      log.actor_id ?? null,
      log.actor_name || 'Sistem',
      log.action || 'Pembaruan',
      log.note ?? null,
      log.status_from ?? null,
      log.status_to ?? null,
      log.created_at || new Date().toISOString()
    );
  }

  return reportId;
}

// Dukungan warga dari portal pasangan. Bila laporan sudah digabungkan, dukungan
// yang telat datang langsung ditempel ke laporan utama.
function applyRemoteSupport({ ticket_code: ticketCode, support } = {}) {
  if (!ticketCode || !support?.support_id) throw new Error('Payload dukungan tidak lengkap.');
  const report = getReportByCode(ticketCode);
  if (!report) throw new Error(`Laporan ${ticketCode} belum ada saat dukungan diterima.`);
  const destination = report.merged_into ? getReportByCode(report.merged_into) : report;
  const target = destination || report;

  db.prepare(
    'INSERT OR IGNORE INTO report_supports (support_id, report_id, reporter_name, created_at) VALUES (?, ?, ?, ?)'
  ).run(support.support_id, target.id, support.reporter_name ?? null, support.created_at || new Date().toISOString());

  publish(getReportById(target.id), 'report:update');
  return target.id;
}

// Komentar yang datang dari portal pasangan (idempoten berdasarkan comment_id).
function applyRemoteComment({ ticket_code: ticketCode, comment } = {}) {
  if (!ticketCode || !comment?.comment_id) throw new Error('Payload komentar tidak lengkap.');
  const report = getReportByCode(ticketCode);
  if (!report) throw new Error(`Laporan ${ticketCode} belum ada saat komentar diterima.`);
  db.prepare(
    'INSERT OR IGNORE INTO report_comments (comment_id, report_id, author_type, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    comment.comment_id,
    report.id,
    comment.author_type || 'warga',
    comment.author_name || 'Warga',
    comment.body || '',
    comment.created_at || new Date().toISOString()
  );
  publish(getReportById(report.id), 'report:update');
  return report.id;
}

// Penilaian yang datang dari portal pasangan. Bila laporan sudah digabungkan,
// penilaian ditempel ke laporan utama agar kedua portal menampilkan angka sama.
function applyRemoteRating({ ticket_code: ticketCode, rating } = {}) {
  if (!ticketCode || !rating) throw new Error('Payload rating tidak lengkap.');
  const report = getReportByCode(ticketCode);
  if (!report) throw new Error(`Laporan ${ticketCode} belum ada saat rating diterima.`);
  const destination = report.merged_into ? getReportByCode(report.merged_into) : null;
  const target = destination || report;

  db.prepare(
    'INSERT OR REPLACE INTO report_ratings (report_id, score, comment, created_at) VALUES (?, ?, ?, ?)'
  ).run(
    target.id,
    Number(rating.score) || 0,
    rating.comment ?? null,
    rating.created_at || new Date().toISOString()
  );

  publish(getReportById(target.id), 'report:update');
  return target.id;
}

// Pindahkan dukungan, komentar & rating saat laporan digabungkan di portal pasangan (idempoten).
function applyRemoteMerge({ duplicate, target } = {}) {
  const source = getReportByCode(duplicate);
  const destination = getReportByCode(target);
  if (!source || !destination) throw new Error('Laporan untuk penggabungan tidak ditemukan.');

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE OR IGNORE report_supports SET report_id = ? WHERE report_id = ?').run(
      destination.id,
      source.id
    );
    db.prepare('DELETE FROM report_supports WHERE report_id = ?').run(source.id);
    db.prepare('UPDATE OR IGNORE report_comments SET report_id = ? WHERE report_id = ?').run(
      destination.id,
      source.id
    );
    db.prepare('DELETE FROM report_comments WHERE report_id = ?').run(source.id);
    const dupRating = db.prepare('SELECT * FROM report_ratings WHERE report_id = ?').get(source.id);
    const targetRating = db.prepare('SELECT report_id FROM report_ratings WHERE report_id = ?').get(destination.id);
    if (dupRating && !targetRating) {
      db.prepare('UPDATE report_ratings SET report_id = ? WHERE report_id = ?').run(destination.id, source.id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  publish(getReportById(destination.id), 'report:update');
  return destination.id;
}

// Hapus laporan yang sudah dihapus di portal pasangan (idempoten).
function applyRemoteDelete({ ticket_code: ticketCode }) {
  const code = String(ticketCode || '').trim();
  if (!code) throw new Error('Payload hapus tanpa kode tiket.');
  const existing = db.prepare('SELECT id FROM reports WHERE ticket_code = ?').get(code);
  if (existing) {
    db.prepare('DELETE FROM report_logs WHERE report_id = ?').run(existing.id);
    db.prepare('DELETE FROM reports WHERE id = ?').run(existing.id);
  }
  return code;
}

function tokensEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

app.post('/internal/sync', (req, res) => {
  if (!tokensEqual(req.headers['x-sync-token'], SYNC_TOKEN)) {
    return res.status(403).json({ error: 'Token sinkronisasi tidak valid.' });
  }
  const { event, payload } = req.body || {};
  if (
    ![
      'report:created',
      'report:changed',
      'report:deleted',
      'support:added',
      'report:merged',
      'rating:added',
      'comment:added',
      'user:upserted',
    ].includes(event)
  ) {
    return res.status(400).json({ error: 'Event sinkronisasi tidak dikenal.' });
  }
  try {
    if (event === 'user:upserted') {
      applyRemoteUser(payload || {});
      return res.json({ ok: true });
    }
    if (event === 'support:added') {
      applyRemoteSupport(payload || {});
      return res.json({ ok: true });
    }
    if (event === 'report:merged') {
      applyRemoteMerge(payload || {});
      return res.json({ ok: true });
    }
    if (event === 'rating:added') {
      applyRemoteRating(payload || {});
      return res.json({ ok: true });
    }
    if (event === 'comment:added') {
      applyRemoteComment(payload || {});
      return res.json({ ok: true });
    }
    if (event === 'report:deleted') {
      publishDeleted(applyRemoteDelete(payload || {}));
      return res.json({ ok: true });
    }
    const reportId = applyRemoteReport(payload || {});
    publish(getReportById(reportId), 'report:update');
    return res.json({ ok: true });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

setTimeout(() => void flushOutbox(), 1500).unref?.();
setInterval(() => void flushOutbox(), 4000).unref?.();

/* ------------------------- eskalasi otomatis SLA ----------------------- */

// Satu-satunya aturan bisnis yang berjalan tanpa admin: laporan yang masih aktif
// dan sudah melewati tenggat ditandai sekali (escalated_at), dicatat pada
// timeline, lalu disinkronkan ke portal pasangan. Idempoten karena hanya baris
// dengan escalated_at NULL yang diproses, sehingga aman dijalankan di dua API.
const SLA_SWEEP_MS = Math.max(500, Number(process.env.SLA_SWEEP_MS) || 60_000);

function withSla(row, now = Date.now()) {
  return { ...row, sla: slaFor(row, now) };
}

function sweepSlaEscalations() {
  const now = Date.now();
  const candidates = db
    .prepare("SELECT * FROM reports WHERE escalated_at IS NULL AND status IN ('menunggu','diterima','dikerjakan')")
    .all();

  let escalated = 0;
  for (const report of candidates) {
    const sla = slaFor(report, now);
    if (!sla || sla.state !== 'terlambat') continue;

    const lateMinutes = Math.max(1, Math.round(-sla.remainingMs / 60_000));
    const at = new Date(now).toISOString();
    db.prepare('UPDATE reports SET escalated_at = ?, updated_at = ? WHERE id = ?').run(at, at, report.id);
    addLog({
      reportId: report.id,
      actorName: 'Sistem SLA',
      action: 'Eskalasi otomatis',
      note: `Tenggat penanganan ${sla.windowHours} jam terlewat ${lateMinutes} menit. Laporan perlu ditindaklanjuti pengurus kota.`,
      at,
    });

    const updated = getReportById(report.id);
    log('warn', 'sla.escalated', {
      reportId: report.id,
      ticketCode: report.ticket_code,
      urgency: report.urgency,
      lateMinutes,
    });
    publish(updated, 'report:update');
    queueReportSync(updated);
    escalated += 1;
  }

  if (escalated) log('info', 'sla.sweep', { escalated });
  return escalated;
}

setTimeout(() => sweepSlaEscalations(), 2000).unref?.();
setInterval(() => sweepSlaEscalations(), SLA_SWEEP_MS).unref?.();

/* -------------------------------- 404 API ----------------------------- */

// Server ini hanya menyediakan API + file unggahan. Dua web dijalankan
// terpisah oleh server/portal.js (warga: 8080, petugas: 8081).
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

app.use((err, _req, res, _next) => {
  log('error', 'server.error', { message: String(err?.message || err), stack: err?.stack });
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

app.listen(PORT, BIND_HOST, () => {
  log('info', 'api.start', {
    role: ROLE,
    host: BIND_HOST,
    port: PORT,
    database: path.basename(DB_FILE),
    peer: PEER_URL,
    uploads: uploadDir,
    demoEnabled: DEMO_ENABLED,
  });
});
