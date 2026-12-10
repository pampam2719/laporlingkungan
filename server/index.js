import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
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
import { createUploader } from './uploads.js';
import { clientIp, hashIp, rateLimit, removeUploads, requireSameOrigin, securityHeaders } from './security.js';
import {
  composeStatusMessage,
  createOtp,
  notificationsFor,
  notificationConfig,
  queueNotification,
  queueStatusNotification,
  startNotificationWorker,
  verifyOtp,
} from './notify.js';
import { openDataCsv, openDataReports, openDataSummary, performanceCsv } from './opendata.js';
import { buildSchema, readRows } from './dbview.js';
import { maskNik, nikError, sanitizeNik } from '../shared/lib/nik.js';
import {
  contactAccessFor,
  erasePersonalData,
  exportPersonalData,
  publicAuditTimeline,
  recordDataRequest,
  retentionDays,
  retentionStatus,
  runRetention,
} from './privacy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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
// Token ini satu-satunya penjaga /internal/sync, yang bisa menulis, mengubah,
// dan menghapus laporan. Nilai bawaan hanya untuk pengembangan.
const DEFAULT_SYNC_TOKEN = 'laporlingkungan-internal';
const SYNC_TOKEN = process.env.SYNC_TOKEN || DEFAULT_SYNC_TOKEN;
const IS_PRODUCTION = String(process.env.NODE_ENV || '').toLowerCase() === 'production';

// Batas percobaan sinkronisasi. Setelah batas ini event dianggap "dead": tidak
// lagi menahan antrean, tetapi tetap tersimpan agar bisa dilihat dan dikirim
// ulang dari dashboard admin.
const OUTBOX_MAX_ATTEMPTS = Math.max(1, Number(process.env.SYNC_MAX_ATTEMPTS) || 25);

// Laporan Darurat wajib lewat verifikasi WhatsApp. Bisa dimatikan dengan
// WA_VERIFY_REQUIRED=0, misalnya saat demo tanpa penyedia pesan.
const WA_VERIFY_REQUIRED = String(process.env.WA_VERIFY_REQUIRED ?? '1') !== '0';
const VERIFY_CODE_TTL_MS = 10 * 60_000;
const VERIFY_TOKEN_TTL_MS = 30 * 60_000;
const VERIFY_MAX_ATTEMPTS = 5;
const normalizePhoneDigits = (value) => String(value || '').replace(/[^0-9]/g, '');

if (IS_PRODUCTION && (SYNC_TOKEN === DEFAULT_SYNC_TOKEN || SYNC_TOKEN.length < 16)) {
  console.error(
    [
      '',
      'SYNC_TOKEN belum aman untuk produksi.',
      '  /internal/sync memakai token ini untuk menerima perubahan data dari portal pasangan.',
      '  Nilai bawaan (ada di source code) atau token di bawah 16 karakter tidak boleh dipakai.',
      '',
      '  Buat token acak, misalnya:',
      '    node -e "console.log(require(\'crypto\').randomBytes(24).toString(\'hex\'))"',
      '',
      '  Set SYNC_TOKEN dengan nilai yang SAMA di API warga dan API petugas, lalu jalankan lagi.',
      '  Aplikasi berhenti sekarang agar tidak ada endpoint tulis yang terbuka dengan token publik.',
      '',
    ].join('\n')
  );
  process.exit(1);
}

/* ------------------- pengaman: satu API per port & DB ------------------ */

// Dua API untuk peran yang sama tidak boleh hidup bersamaan: port berebut dan,
// yang lebih membingungkan, kedua proses membuka berkas database yang sama
// sehingga SQLite melempar "database is locked". Pengaman ini mengubah
// kegagalan itu menjadi pesan yang langsung bisa ditindaklanjuti. Alur normal
// (satu API per peran) tidak berubah sama sekali.
function exitApiAlreadyRunning(reason) {
  const lines = [
    '',
    'API sudah berjalan, matikan dulu.',
    `  Penyebab : ${reason}`,
    `  Peran    : ${ROLE} (port ${PORT})`,
    `  Database : ${path.relative(process.cwd(), DB_FILE) || DB_FILE}`,
    '',
    'Cara mematikan API lama:',
    `  Windows      : netstat -ano | findstr :${PORT}   lalu  taskkill /PID <pid> /T /F`,
    `  macOS/Linux  : lsof -i :${PORT}                  lalu  kill <pid>`,
    '  Atau tutup jendela terminal yang sedang menjalankan API / npm run dev:api.',
    '',
    'Kalau dibiarkan, pesan yang muncul bukan ini melainkan "database is locked".',
    '',
  ];
  console.error(lines.join('\n'));
  process.exit(1);
}

// Cek apakah sudah ada yang mendengarkan port ini. Dipakai sebelum initDb agar
// tidak pernah sampai menyentuh berkas database milik proses lain.
function portLooksBusy(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    let settled = false;
    const finish = (busy) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(800, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function isDatabaseLocked(error) {
  const text = String(error?.message || error);
  return /database is locked|database table is locked|SQLITE_BUSY/i.test(text) || error?.errcode === 261;
}

// PORT bernilai 0 berarti port acak (dipakai sebagian skrip uji); lewati cek.
if (PORT && (await portLooksBusy(PORT))) {
  exitApiAlreadyRunning(`sudah ada proses lain yang mendengarkan port ${PORT}.`);
}

try {
  initDb(DB_FILE);
} catch (error) {
  if (isDatabaseLocked(error)) {
    exitApiAlreadyRunning('berkas database sedang dipakai proses API lain (database is locked).');
  }
  throw error;
}

const app = express();
const SESSION_COOKIE = 'll_session';
const SESSION_DAYS = 7;

app.disable('x-powered-by');
// X-Forwarded-* hanya dipercaya bila memang lewat proxy tepercaya. Nilai yang
// diterima: 1/true/all (semua), loopback, uniquelocal, atau IP/CIDR.
const TRUST_PROXY = String(process.env.TRUST_PROXY || '').trim();
app.set('trust proxy', /^(1|true|all)$/i.test(TRUST_PROXY) ? true : TRUST_PROXY || false);
app.use(securityHeaders);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Semua mutasi API harus berasal dari portal sendiri (atau klien tanpa Origin
// seperti pengujian dan sinkronisasi internal).
app.use('/api', requireSameOrigin);

// Batas laju kasar untuk seluruh API; endpoint sensitif punya batas lebih ketat.
app.use('/api', rateLimit({ scope: 'api', windowMs: 60_000, max: 600 }));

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

// Hanya tiga tipe gambar tervalidasi yang boleh tampil dari folder ini.
const { uploadPhoto, uploadsStatic } = createUploader(uploadDir);
app.use('/uploads', uploadsStatic(), express.static(uploadDir, { maxAge: '1d', index: false, dotfiles: 'deny' }));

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
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.position, u.specialty, u.is_active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  // Akun yang dinonaktifkan admin langsung ditolak, bukan menunggu cookie habis.
  if (!row.is_active) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    return null;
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

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    created.toISOString(),
    expires.toISOString()
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86_400_000,
  });
}

function publicUser(user) {
  if (!user) return null;
  const { password_hash, ...rest } = user;
  return rest;
}

/* --------------------------- akun warga kota -------------------------- */

// Sesi warga memakai cookie sendiri (ll_warga) agar tidak bercampur dengan
// sesi petugas/admin yang memakai ll_session.
const RESIDENT_COOKIE = 'll_warga';
const RESIDENT_SESSION_DAYS = 30;
const RESIDENT_MIN_PASSWORD = 8;

function currentResident(req) {
  const token = parseCookies(req)[RESIDENT_COOKIE];
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT r.*, s.expires_at FROM resident_sessions s
       JOIN residents r ON r.id = s.resident_id
       WHERE s.token = ?`
    )
    .get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now() || !row.is_active) {
    db.prepare('DELETE FROM resident_sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

// NIK akun tidak pernah dikirim utuh ke browser, hanya bentuk tersamarkan.
function publicResident(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email ?? null,
    address: row.address ?? null,
    nikMasked: maskNik(row.nik),
    createdAt: row.created_at,
  };
}

function createResidentSession(res, residentId) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + RESIDENT_SESSION_DAYS * 86_400_000);
  db.prepare(
    'INSERT INTO resident_sessions (token, resident_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(token, residentId, created.toISOString(), expires.toISOString());
  res.cookie(RESIDENT_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: RESIDENT_SESSION_DAYS * 86_400_000,
  });
}

/* --------------------------- data laporan publik --------------------- */

// Nama pelapor disamarkan ("Budi S.") dan nomor telepon tidak pernah ikut
// keluar, supaya kode tiket yang dibagikan tidak membuka data pribadi warga.
function maskReporterName(name) {
  const clean = String(name || '').trim();
  if (!clean || /^warga anonim$/i.test(clean)) return 'Warga Anonim';
  const parts = clean.split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[1].charAt(0)}.` : parts[0];
}

function publicReport(report) {
  if (!report) return null;
  const {
    reporter_phone: _phone,
    technician_phone: _technicianPhone,
    access_pin_hash: _pin,
    nik: _nik,
    resident_id: _residentId,
    ...rest
  } = report;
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
  const pending = db
    .prepare('SELECT last_error FROM sync_outbox WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get();
  // Simpan ringkasan hari ini selagi dibaca, lalu sertakan riwayat harian agar
  // angka tidak hilang saat proses API restart.
  const reports = publicStats().total;
  try {
    metrics.persistDaily(db, { role: ROLE, reports });
  } catch (error) {
    log('warn', 'metrics.persist_failed', { error: String(error?.message || error) });
  }
  const history = db
    .prepare('SELECT day, requests, errors, p95_ms AS p95, reports FROM metrics_daily ORDER BY day DESC LIMIT 14')
    .all();
  res.json({
    ...metrics.snapshot({
      service: { role: ROLE, database: path.basename(DB_FILE) },
      sync: { queueDepth: outbox.total, pendingAttempts: outbox.attempts, queueLastError: pending?.last_error ?? null },
      sseClients: clients.size,
      reports,
    }),
    history,
  });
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
      `SELECT r.id, r.ticket_code, r.reporter_name, r.title, r.description, r.category,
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
  // Titik peta (opsional) membuat kandidat disaring berdasarkan jarak.
  const draftLat = Number(req.query.lat);
  const draftLng = Number(req.query.lng);
  if (Number.isFinite(draftLat) && Number.isFinite(draftLng)) {
    draft.lat = draftLat;
    draft.lng = draftLng;
  }
  if (draft.title.length < 5) return res.json({ candidates: [] });

  const rows = db
    .prepare(
      `SELECT r.id, r.ticket_code, r.title, r.category, r.location_name, r.location_detail,
              r.lat, r.lng, r.urgency, r.status, r.created_at,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r
       WHERE r.status <> 'ditolak' AND r.merged_into IS NULL
       ORDER BY datetime(r.created_at) DESC
       LIMIT 200`
    )
    .all();

  // Ratakan hasil skor ke bentuk laporan agar UI tidak perlu membongkar nested.
  res.json({
    candidates: findDuplicates(draft, rows).map(({ report, score, reasons, distanceMeters: distance }) => ({
      ...report,
      score,
      reasons,
      distanceMeters: distance,
    })),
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
  res.json(trackPayload(report));
});

// Payload lacak tiket: data publik + jejak audit + riwayat kabar + info privasi.
// Perkiraan waktu perbaikan dari median laporan selesai di kategori yang sama.
// Ini menjawab pertanyaan "kapan selesai?" dengan data nyata, bukan janji.
function repairEstimate(report) {
  if (!report?.category) return null;
  const rows = db
    .prepare(
      `SELECT started_at, completed_at, created_at FROM reports
       WHERE category = ? AND status = 'selesai' AND merged_into IS NULL
       ORDER BY datetime(completed_at) DESC LIMIT 50`
    )
    .all(report.category);
  const durations = [];
  for (const row of rows) {
    const start = new Date(row.started_at || row.created_at).getTime();
    const end = new Date(row.completed_at).getTime();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) durations.push(end - start);
  }
  // Di bawah tiga contoh, angka belum layak disebut perkiraan.
  if (durations.length < 3) return null;
  durations.sort((a, b) => a - b);
  const medianMs = durations[Math.floor(durations.length / 2)];
  return {
    category: report.category,
    basedOn: durations.length,
    medianPerbaikanJam: Math.round((medianMs / 3_600_000) * 10) / 10,
  };
}

function trackPayload(report) {
  return {
    report: publicReport({ ...report, sla: slaFor(report) }),
    timeline: getTimeline(report.id),
    rating: ratingFor(report.id),
    audit: publicAuditTimeline(report.id),
    notifications: notificationsFor(report.ticket_code),
    privacy: privacyMeta(report),
    estimasi: repairEstimate(report),
  };
}

function privacyMeta(report) {
  return {
    retentionDays: retentionDays(),
    contactVerified: Boolean(report.contact_verified),
    anonymizedAt: report.anonymized_at || null,
    hasContact: Boolean(report.reporter_phone),
  };
}

// Buka laporan terkunci dengan PIN akses (hanya pemegang kode tiket).
app.post('/api/public/track/:code/unlock', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (!report.is_private) return res.status(400).json({ error: 'Laporan ini tidak terkunci.' });
  const pin = String(req.body?.pin || '').trim();
  if (!report.access_pin_hash || !bcrypt.compareSync(pin, report.access_pin_hash)) {
    return res.status(403).json({ error: 'PIN akses tidak valid.' });
  }
  return res.json(trackPayload(report));
});

// Komentar dua arah pada laporan publik. Laporan terkunci hanya menerima
// komentar setelah PIN akses diverifikasi.
app.get('/api/public/reports/:code/comments', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (report.is_private) {
    const pin = String(req.query?.pin || '').trim();
    if (!report.access_pin_hash || !bcrypt.compareSync(pin, report.access_pin_hash)) {
      return res.status(403).json({ error: 'PIN akses diperlukan untuk laporan terkunci.' });
    }
  }
  res.json({ comments: getComments(report.id) });
});

app.post('/api/public/reports/:code/comments', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  if (report.is_private) {
    const pin = String(req.body?.pin || '').trim();
    if (!report.access_pin_hash || !bcrypt.compareSync(pin, report.access_pin_hash)) {
      return res.status(403).json({ error: 'PIN akses tidak valid.' });
    }
  }
  const authorName = String(req.body?.authorName || 'Warga').trim() || 'Warga';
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
app.post('/api/public/reports/:code/rating', (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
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
  const rows = db.prepare('SELECT * FROM reports').all();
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
    stats: publicStats(),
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

/* ------------------- verifikasi WhatsApp (anti-scam) ------------------ */

// Minta kode 6 digit ke nomor WhatsApp pelapor. Kode berlaku 10 menit dan
// dikirim lewat antrean notifikasi yang sama dengan kabar status laporan.
app.post(
  '/api/public/verify/request',
  wargaOnly,
  rateLimit({
    scope: 'wa-verify-request',
    windowMs: 10 * 60_000,
    max: 5,
    message: 'Terlalu banyak permintaan kode. Coba lagi beberapa menit.',
  }),
  (req, res) => {
    const phone = normalizePhoneDigits(req.body?.phone);
    if (!/^[0-9]{8,16}$/.test(phone)) {
      return res.status(400).json({ error: 'Nomor WhatsApp harus 8-16 digit angka.' });
    }

    // Kode lama tidak boleh dipakai lagi setelah kode baru diminta.
    db.prepare('UPDATE phone_verifications SET attempts = ? WHERE phone = ? AND verified_at IS NULL').run(
      VERIFY_MAX_ATTEMPTS,
      phone
    );

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const now = new Date();
    db.prepare(
      `INSERT INTO phone_verifications (phone, code_hash, token, attempts, expires_at, created_at)
       VALUES (?, ?, NULL, 0, ?, ?)`
    ).run(phone, bcrypt.hashSync(code, 10), new Date(now.getTime() + VERIFY_CODE_TTL_MS).toISOString(), now.toISOString());

    const config = notificationConfig();
    queueNotification({
      report: { ticket_code: null, reporter_phone: phone },
      channel: 'whatsapp',
      target: phone,
      template: 'verify.code',
      body: `Kode verifikasi LaporLingkungan Anda: ${code}\nBerlaku 10 menit. Jangan bagikan kode ini kepada siapa pun.`,
    });
    log('info', 'verify.requested', { phone: hashIp(phone), provider: config.provider });

    return res.json({
      ok: true,
      delivery: config.provider === 'none' ? 'belum-tersedia' : 'terkirim',
      // Kode hanya dikembalikan saat pengembangan tanpa penyedia pesan.
      devCode: config.provider === 'none' && config.otpDebug ? code : undefined,
    });
  }
);

// Tukar kode yang benar dengan token sekali pakai untuk mengirim laporan Darurat.
app.post(
  '/api/public/verify/confirm',
  wargaOnly,
  rateLimit({ scope: 'wa-verify-confirm', windowMs: 10 * 60_000, max: 10 }),
  (req, res) => {
    const phone = normalizePhoneDigits(req.body?.phone);
    const code = String(req.body?.code || '').trim();
    if (!/^[0-9]{8,16}$/.test(phone)) {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid.' });
    }
    const row = db
      .prepare('SELECT * FROM phone_verifications WHERE phone = ? AND verified_at IS NULL ORDER BY id DESC LIMIT 1')
      .get(phone);
    if (!row) return res.status(400).json({ error: 'Tidak ada kode aktif. Minta kode baru.' });
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Kode verifikasi sudah kedaluwarsa. Minta kode baru.' });
    }
    if (row.attempts >= VERIFY_MAX_ATTEMPTS) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan kode. Minta kode baru nanti.' });
    }
    if (!/^[0-9]{6}$/.test(code) || !bcrypt.compareSync(code, row.code_hash)) {
      db.prepare('UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      return res.status(400).json({ error: 'Kode verifikasi salah.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + VERIFY_TOKEN_TTL_MS).toISOString();
    db.prepare('UPDATE phone_verifications SET verified_at = ?, token = ?, expires_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      token,
      expiresAt,
      row.id
    );
    log('info', 'verify.confirmed', { phone: hashIp(phone) });
    return res.json({ ok: true, verificationToken: token, expiresAt });
  }
);

/* ----------------------- akun warga kota (privat) --------------------- */

// Pendaftaran warga kota. NIK menjadi identitas tunggal: satu NIK satu akun,
// karena NIK inilah syarat laporan privat dan mencegah satu orang membuat
// banyak akun untuk mengirim laporan privat berulang.
app.post(
  '/api/resident/register',
  wargaOnly,
  rateLimit({
    scope: 'resident-register',
    windowMs: 30 * 60_000,
    max: 10,
    message: 'Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.',
  }),
  (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const nik = sanitizeNik(req.body?.nik);
    const phone = normalizePhoneDigits(req.body?.phone);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120) || null;
    const address = String(req.body?.address || '').trim().slice(0, 160) || null;
    const password = String(req.body?.password || '');

    if (name.length < 3) return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    const nikMessage = nikError(nik);
    if (nikMessage) return res.status(400).json({ error: nikMessage });
    if (!/^[0-9]{8,16}$/.test(phone)) {
      return res.status(400).json({ error: 'Nomor WhatsApp harus 8-16 digit angka.' });
    }
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (password.length < RESIDENT_MIN_PASSWORD) {
      return res.status(400).json({ error: `Kata sandi minimal ${RESIDENT_MIN_PASSWORD} karakter.` });
    }

    const existing = db.prepare('SELECT id FROM residents WHERE nik = ?').get(nik);
    if (existing) {
      return res
        .status(409)
        .json({ error: 'NIK ini sudah terdaftar. Masuk dengan NIK dan kata sandi Anda.' });
    }

    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT INTO residents (nik, name, phone, email, address, password_hash, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(nik, name, phone, email, address, bcrypt.hashSync(password, 10), now);

    const residentId = Number(result.lastInsertRowid);
    createResidentSession(res, residentId);
    log('info', 'resident.registered', { residentId });
    const row = db.prepare('SELECT * FROM residents WHERE id = ?').get(residentId);
    return res.status(201).json({ resident: publicResident(row) });
  }
);

app.post(
  '/api/resident/login',
  wargaOnly,
  rateLimit({
    scope: 'resident-login',
    windowMs: 10 * 60_000,
    max: 10,
    message: 'Terlalu banyak percobaan masuk. Coba lagi beberapa menit.',
  }),
  (req, res) => {
    const identity = String(req.body?.nik || req.body?.identity || '').trim();
    const password = String(req.body?.password || '');
    const nik = sanitizeNik(identity);
    const phone = normalizePhoneDigits(identity);
    const row =
      nik.length === 16
        ? db.prepare('SELECT * FROM residents WHERE nik = ?').get(nik)
        : phone
          ? db.prepare('SELECT * FROM residents WHERE phone = ?').get(phone)
          : null;
    const valid = Boolean(row && row.is_active && bcrypt.compareSync(password, row.password_hash));
    if (!valid) {
      log('warn', 'resident.login_failed', { identity: hashIp(identity), ip: hashIp(clientIp(req)) });
      return res.status(401).json({ error: 'NIK/nomor atau kata sandi salah.' });
    }
    db.prepare('UPDATE residents SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    createResidentSession(res, row.id);
    log('info', 'resident.login', { residentId: row.id, ip: hashIp(clientIp(req)) });
    return res.json({ resident: publicResident(row) });
  }
);

app.post('/api/resident/logout', wargaOnly, (req, res) => {
  const token = parseCookies(req)[RESIDENT_COOKIE];
  if (token) db.prepare('DELETE FROM resident_sessions WHERE token = ?').run(token);
  res.clearCookie(RESIDENT_COOKIE, { path: '/' });
  return res.json({ ok: true });
});

// Dipakai form laporan untuk tahu apakah laporan privat boleh dicentang.
app.get('/api/resident/me', wargaOnly, (req, res) => {
  return res.json({ resident: publicResident(currentResident(req)) });
});

// Daftar laporan privat milik akun ini, tanpa perlu PIN karena pemiliknya jelas.
app.get('/api/resident/reports', wargaOnly, (req, res) => {
  const resident = currentResident(req);
  if (!resident) return res.status(401).json({ error: 'Silakan masuk sebagai warga kota terlebih dahulu.' });
  const rows = db
    .prepare('SELECT * FROM reports WHERE resident_id = ? ORDER BY id DESC LIMIT 50')
    .all(resident.id);
  return res.json({
    resident: publicResident(resident),
    reports: rows.map((row) => {
      const safe = publicReport(row);
      return {
        ticket_code: safe.ticket_code,
        title: safe.title,
        category: safe.category,
        urgency: safe.urgency,
        status: safe.status,
        is_private: safe.is_private,
        created_at: safe.created_at,
        sla: slaFor(row),
      };
    }),
  });
});

app.post(
  '/api/reports',
  wargaOnly,
  rateLimit({
    scope: 'report-create',
    windowMs: 60 * 60_000,
    max: 10,
    message: 'Terlalu banyak laporan dari jaringan ini. Coba lagi nanti atau hubungi pengurus kota.',
  }),
  uploadPhoto,
  (req, res) => {
  // Setiap penolakan wajib membuang berkas yang sudah ditulis multer.
  const reject = (status, message) => {
    removeUploads(req.files);
    return res.status(status).json({ error: message });
  };
  const body = req.body || {};
  // Form warga mengirim snake_case, sedangkan sebagian klien memakai camelCase.
  // Keduanya dibaca agar nomor WhatsApp dan lokasi tidak hilang saat disimpan.
  const pick = (...keys) => {
    for (const key of keys) {
      const value = body[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        return String(value).trim();
      }
    }
    return '';
  };

  // Honeypot: hanya bot yang mengisi kolom tersembunyi ini.
  if (String(body.website || '').trim()) return reject(400, 'Laporan tidak dapat diproses.');
  const title = pick('title');
  const category = pick('category');
  const locationName = pick('location_name', 'locationName');
  const locationDetail = pick('location_detail', 'locationDetail');
  const urgency = pick('urgency');
  const description = pick('description');
  const reporterName = pick('reporter_name', 'reporterName') || 'Warga Anonim';
  const reporterPhone = pick('reporter_phone', 'reporterPhone') || null;

  if (title.length < 5) return reject(400, 'Judul kerusakan minimal 5 karakter.');
  if (!CATEGORIES.includes(category)) return reject(400, 'Kategori fasilitas tidak valid.');
  if (!URGENCIES.includes(urgency)) return reject(400, 'Tingkat urgensi tidak valid.');
  if (locationName.length < 4) return reject(400, 'Detail lokasi wajib diisi (nama jalan/gedung).');
  if (!req.files || !req.files.length) return reject(400, 'Foto bukti kerusakan wajib diunggah.');
  if (reporterPhone && !/^[0-9+()\-\s]{8,20}$/.test(reporterPhone)) {
    return reject(400, 'Nomor kontak/WhatsApp tidak valid.');
  }

  // NIK: wajib untuk laporan Darurat, dan selalu diperiksa strukturnya bila diisi.
  const nik = pick('nik');
  if (nik) {
    const nikMessage = nikError(nik);
    if (nikMessage) return reject(400, nikMessage);
  }
  if (urgency === 'Darurat' && !nik) {
    return reject(400, 'Laporan Darurat wajib menyertakan NIK 16 digit sesuai KTP.');
  }

  // Verifikasi WhatsApp untuk Darurat: nomor harus terbukti aktif, sehingga
  // klaim "darurat" tidak bisa dikirim sembarangan (scam/penipuan).
  let phoneVerified = false;
  if (urgency === 'Darurat' && WA_VERIFY_REQUIRED) {
    const phoneDigits = normalizePhoneDigits(reporterPhone);
    if (!phoneDigits) {
      return reject(400, 'Laporan Darurat wajib menyertakan nomor WhatsApp yang terverifikasi.');
    }
    const token = pick('verification_token', 'verificationToken');
    const row = token
      ? db.prepare('SELECT * FROM phone_verifications WHERE token = ?').get(token)
      : null;
    const stillValid = Boolean(
      row &&
        row.verified_at &&
        !row.used_at &&
        new Date(row.expires_at).getTime() > Date.now() &&
        normalizePhoneDigits(row.phone).slice(-9) === phoneDigits.slice(-9)
    );
    if (!stillValid) {
      return reject(
        400,
        'Laporan Darurat wajib diverifikasi lewat WhatsApp: minta kode, masukkan 6 digit, lalu kirim ulang.'
      );
    }
    db.prepare('UPDATE phone_verifications SET used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    phoneVerified = true;
  }

  const kind = String(body.kind || 'keluhan').trim();
  if (!['keluhan', 'usulan', 'informasi'].includes(kind)) {
    return reject(400, 'Jenis laporan tidak valid.');
  }

  const flag = (value, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    return ['1', 'true', 'on', 'ya'].includes(String(value).toLowerCase()) ? 1 : 0;
  };
  const anonymous = flag(body.anonymous, 1);
  const isPrivate = flag(body.is_private ?? body.isPrivate, 0);

  // Laporan privat hanya untuk warga kota terdaftar. Akun menjadi bukti bahwa
  // pelapor adalah warga yang bisa dihubungi, sehingga laporan sensitif tidak
  // bisa dikirim anonim oleh siapa pun tanpa jejak.
  const resident = currentResident(req);
  if (isPrivate && !resident) {
    return reject(
      403,
      'Laporan privat hanya untuk warga kota yang sudah terdaftar. Masuk atau daftar dulu di menu Warga Kota.'
    );
  }

  let accessPinHash = null;
  if (isPrivate) {
    const pin = String(body.accessPin || body.access_pin || '').trim();
    if (!/^[0-9]{4,6}$/.test(pin)) {
      return reject(400, 'Laporan terkunci wajib memiliki PIN akses 4-6 digit.');
    }
    accessPinHash = bcrypt.hashSync(pin, 10);
  }

  let incidentAt = null;
  const incidentRaw = String(body.incidentAt || body.incident_at || '').trim();
  if (incidentRaw) {
    const when = new Date(incidentRaw);
    if (Number.isNaN(when.getTime())) {
      return reject(400, 'Waktu kejadian tidak valid.');
    }
    if (when.getTime() > Date.now() + 3_600_000) {
      return reject(400, 'Waktu kejadian tidak boleh di masa depan.');
    }
    incidentAt = when.toISOString();
  }

  // Titik peta (opsional). Bila ada, keduanya wajib dan harus dalam rentang sah.
  let lat = null;
  let lng = null;
  const latRaw = String(body.lat ?? '').trim();
  const lngRaw = String(body.lng ?? '').trim();
  if (latRaw || lngRaw) {
    lat = Number(latRaw);
    lng = Number(lngRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return reject(400, 'Koordinat lokasi tidak valid.');
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return reject(400, 'Koordinat lokasi di luar rentang.');
  }
  const locationArea = String(body.locationArea || '').trim().slice(0, 120) || null;

  const now = new Date().toISOString();
  const ticketCode = nextTicketCode();
  const photoPath = req.files.map((file) => `/uploads/${file.filename}`).join(',');

  const result = db
    .prepare(
      `INSERT INTO reports (ticket_code, reporter_name, reporter_phone, title, description, category,
        location_name, location_detail, location_area, lat, lng, urgency, status, photo_before, kind, incident_at,
        anonymous, is_private, access_pin_hash, nik, resident_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      locationArea,
      lat,
      lng,
      urgency,
      photoPath,
      kind,
      incidentAt,
      anonymous,
      isPrivate,
      accessPinHash,
      nik || null,
      resident?.id ?? null,
      now,
      now
    );

  const reportId = Number(result.lastInsertRowid);
  if (phoneVerified) {
    db.prepare('UPDATE reports SET contact_verified = 1 WHERE id = ?').run(reportId);
  }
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

  // Kabar pertama: laporan diterima. Dikirim hanya bila pelapor mengisi kontak
  // dan tidak memilih anonim untuk kabar.
  if (report.reporter_phone && String(body.notify || '1') !== '0') {
    queueNotification({
      report,
      channel: 'whatsapp',
      target: report.reporter_phone,
      template: 'report.received',
      body: composeStatusMessage(report, 'menunggu'),
    });
  }

  // Respons memakai bentuk publik: nomor kontak, NIK, PIN hash, dan id akun
  // tidak perlu (dan tidak boleh) ikut terkirim ke browser.
  res.status(201).json({
    ticketCode,
    report: publicReport(report),
    notifications: notificationsFor(ticketCode),
  });
});

// "Saya juga mengalami": warga menambah dukungan pada laporan yang sudah ada.
// Disimpan sebagai baris ber-support_id unik agar sinkronisasi antardatabase
// idempoten; dukungan yang telat datang tetap mengikuti laporan yang sudah digabung.
app.post('/api/public/reports/:code/support', wargaOnly, (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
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

/* ----------------------- kontak, OTP, dan hak data -------------------- */

// Laporan terkunci hanya bisa diakses dengan PIN yang benar.
function authorizeTicket(req, res, report) {
  if (!report.is_private) return true;
  const pin = String(req.body?.pin || req.query?.pin || '').trim();
  if (!report.access_pin_hash || !bcrypt.compareSync(pin, report.access_pin_hash)) {
    res.status(403).json({ error: 'PIN akses diperlukan untuk laporan terkunci.' });
    return false;
  }
  return true;
}

// Minta kode verifikasi kontak (6 digit) untuk mengaktifkan kabar WhatsApp.
app.post(
  '/api/public/track/:code/contact/request',
  rateLimit({ scope: 'otp-request', windowMs: 10 * 60_000, max: 3, message: 'Terlalu banyak permintaan kode. Coba lagi beberapa menit.' }),
  (req, res) => {
    const report = getReportByCode(req.params.code);
    if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
    if (!authorizeTicket(req, res, report)) return undefined;
    if (!report.reporter_phone) {
      return res.status(400).json({ error: 'Laporan ini tidak menyertakan nomor kontak.' });
    }
    if (report.contact_verified) return res.json({ ok: true, alreadyVerified: true });

    const code = createOtp(report);
    const config = notificationConfig();
    log('info', 'otp.created', { ticketCode: report.ticket_code, provider: config.provider });
    return res.json({
      ok: true,
      // Kode hanya dikembalikan saat pengembangan tanpa penyedia pesan.
      devCode: config.provider === 'none' && config.otpDebug ? code : undefined,
      delivery: config.provider === 'none' ? 'belum-tersedia' : 'terkirim',
    });
  }
);

app.post(
  '/api/public/track/:code/contact/verify',
  rateLimit({ scope: 'otp-verify', windowMs: 10 * 60_000, max: 10 }),
  (req, res) => {
    const report = getReportByCode(req.params.code);
    if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
    if (!authorizeTicket(req, res, report)) return undefined;
    const result = verifyOtp(report, req.body?.code);
    if (!result.ok) return res.status(400).json({ error: result.error });
    log('info', 'otp.verified', { ticketCode: report.ticket_code });
    return res.json({ ok: true, privacy: privacyMeta(getReportByCode(report.ticket_code)) });
  }
);

// Hak subjek data: pelapor bisa mengunduh seluruh data pribadinya...
app.get(
  '/api/public/track/:code/my-data',
  rateLimit({ scope: 'data-access', windowMs: 10 * 60_000, max: 10 }),
  (req, res) => {
    const report = getReportByCode(req.params.code);
    if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
    if (!authorizeTicket(req, res, report)) return undefined;
    recordDataRequest(report, 'access');
    res.setHeader('Cache-Control', 'no-store');
    return res.json(exportPersonalData(report));
  }
);

// ...dan meminta identitasnya dihapus (laporan tetap ada untuk statistik).
app.post(
  '/api/public/track/:code/erase',
  rateLimit({ scope: 'data-erase', windowMs: 60 * 60_000, max: 3 }),
  (req, res) => {
    const report = getReportByCode(req.params.code);
    if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
    if (!authorizeTicket(req, res, report)) return undefined;
    if (String(req.body?.confirm || '').trim().toUpperCase() !== 'HAPUS') {
      return res.status(400).json({ error: 'Ketik HAPUS untuk mengonfirmasi permintaan penghapusan data.' });
    }
    const result = erasePersonalData(report, { reason: 'Permintaan pelapor lewat portal' });
    enqueueOutbox('report:changed', {
      report: Object.fromEntries(REPORT_FIELDS.map((field) => [field, getReportByCode(report.ticket_code)[field] ?? null])),
    });
    return res.json({ ok: true, anonymizedAt: result.anonymizedAt });
  }
);

// Jejak siapa yang membuka data kontak pelapor (dibaca staf, bukan publik).
app.get('/api/public/reports/:code/contact-access', requireAuth, requireRole('admin'), (req, res) => {
  const report = getReportByCode(req.params.code);
  if (!report) return res.status(404).json({ error: 'Kode tiket tidak ditemukan.' });
  logContactAccess({
    ticketCode: report.ticket_code,
    actorId: req.user.id,
    actorName: req.user.name,
    reason: 'Melihat kontak pelapor',
  });
  res.json({ access: contactAccessFor(report.ticket_code) });
});

/* ----------------------------- data terbuka --------------------------- */

const openDataLimit = rateLimit({ scope: 'open-data', windowMs: 60_000, max: 120 });

app.get('/api/open-data', openDataLimit, (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(openDataSummary());
});

app.get('/api/open-data/reports', openDataLimit, (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    generatedAt: new Date().toISOString(),
    license: 'CC BY 4.0 — LaporLingkungan',
    reports: openDataReports({
      limit: req.query.limit,
      category: req.query.category,
      status: req.query.status,
      since: req.query.since,
    }),
  });
});

app.get('/api/open-data/reports.csv', openDataLimit, (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="laporlingkungan-data-terbuka.csv"');
  res.send(openDataCsv({ limit: req.query.limit, category: req.query.category, status: req.query.status }));
});

/* ------------------------------ auth routes --------------------------- */

// Login staf hanya ada di API portal petugas.
if (ROLE === 'petugas') {
// Brute force dibatasi per akun + IP. Limit global 600/menit terlalu longgar
// untuk login, sementara akun admin memegang data kontak pelapor. Yang dihitung
// hanya percobaan GAGAL, jadi staf yang login berkali-kali dengan password
// benar tidak ikut terkunci.
const LOGIN_WINDOW_MS = 10 * 60_000;
const LOGIN_MAX_FAILURES = 5;
const loginFailures = new Map();

function loginKey(req) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  return `${email}|${clientIp(req)}`;
}

function loginBlockedFor(req) {
  const key = loginKey(req);
  const entry = loginFailures.get(key);
  if (!entry) return 0;
  const now = Date.now();
  if (entry.resetAt <= now) {
    loginFailures.delete(key);
    return 0;
  }
  if (entry.count < LOGIN_MAX_FAILURES) return 0;
  return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
}

function noteLoginFailure(req) {
  const key = loginKey(req);
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (loginFailures.size > 5000) {
    for (const [candidate, value] of loginFailures) {
      if (value.resetAt <= now) loginFailures.delete(candidate);
    }
  }
}

app.post('/api/auth/login', (req, res) => {
  const retryAfter = loginBlockedFor(req);
  if (retryAfter) {
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: `Terlalu banyak percobaan login. Coba lagi dalam ${retryAfter} detik.`,
    });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) return res.status(400).json({ error: 'Email dan password wajib diisi.' });
  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    noteLoginFailure(req);
    log('warn', 'auth.login_failed', {
      email,
      ip: hashIp(clientIp(req)),
      alasan: user ? 'password-salah' : 'email-tidak-dikenal',
    });
    return res.status(401).json({ error: 'Email atau password salah.' });
  }
  if (!user.is_active) {
    noteLoginFailure(req);
    log('warn', 'auth.login_inactive', { email, userId: user.id, ip: hashIp(clientIp(req)) });
    return res.status(403).json({ error: 'Akun ini sudah dinonaktifkan. Hubungi admin kota.' });
  }
  loginFailures.delete(loginKey(req));
  log('info', 'auth.login', { userId: user.id, role: user.role, ip: hashIp(clientIp(req)) });
  createSession(res, user.id);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/demo', (req, res) => {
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
  createSession(res, user.id);
  res.json({ user: publicUser(user) });
});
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

// Penjelajah database (read-only). Halaman admin "Database" memakai ini untuk
// menampilkan struktur dan isi kedua database: milik sendiri dan milik portal
// pasangan lewat endpoint /internal/database.
adminRouter.get('/database', async (_req, res) => {
  const own = buildSchema({ role: ROLE, dbFile: DB_FILE });
  let peer;
  try {
    const response = await fetch(`${PEER_URL}/internal/database`, {
      headers: { 'x-sync-token': SYNC_TOKEN },
      signal: AbortSignal.timeout(8000),
    });
    peer = response.ok ? await response.json() : { error: `Portal pasangan menolak (${response.status}).` };
  } catch {
    peer = { error: 'Portal pasangan tidak terjangkau.' };
  }
  res.json({ own, peer });
});

adminRouter.get('/database/:table', async (req, res) => {
  const { table } = req.params;
  const { limit, offset, peer } = req.query;
  if (peer === '1') {
    try {
      const qs = new URLSearchParams({ limit: String(limit || 25), offset: String(offset || 0) });
      const response = await fetch(
        `${PEER_URL}/internal/database/${encodeURIComponent(table)}?${qs.toString()}`,
        { headers: { 'x-sync-token': SYNC_TOKEN }, signal: AbortSignal.timeout(8000) }
      );
      if (!response.ok) {
        return res.status(response.status).json({ error: 'Portal pasangan menolak permintaan.' });
      }
      return res.json(await response.json());
    } catch {
      return res.status(502).json({ error: 'Portal pasangan tidak terjangkau.' });
    }
  }
  try {
    res.json(readRows(table, { limit, offset }));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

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
  res.json({ report: { ...report, sla: slaFor(report) }, timeline: getTimeline(report.id) });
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
      if (JSON.parse(row.payload)?.report?.ticket_code === report.ticket_code) {
        db.prepare('DELETE FROM sync_outbox WHERE id = ?').run(row.id);
      }
    } catch {
      // Payload rusak dilewati; flushOutbox tetap menanganinya sendiri.
    }
  }

  db.prepare('DELETE FROM report_logs WHERE report_id = ?').run(id);
  db.prepare('DELETE FROM reports WHERE id = ?').run(id);

  // Foto seed adalah aset demo bersama; yang dihapus hanya unggahan warga/teknisi.
  for (const photo of [report.photo_before, report.photo_after]) {
    if (!photo || !photo.startsWith('/uploads/') || photo.startsWith('/uploads/seed/')) continue;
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

// Kesehatan antrean sinkronisasi ke portal pasangan. Tanpa angka ini,
// sinkronisasi yang tertinggal hanya terlihat di log dan tidak ada yang sadar.
adminRouter.get('/sync', (_req, res) => {
  const queued = db
    .prepare('SELECT COUNT(*) AS total FROM sync_outbox WHERE attempts < ?')
    .get(OUTBOX_MAX_ATTEMPTS).total;
  const dead = db
    .prepare('SELECT COUNT(*) AS total FROM sync_outbox WHERE attempts >= ?')
    .get(OUTBOX_MAX_ATTEMPTS).total;
  const oldest = db.prepare('SELECT created_at FROM sync_outbox ORDER BY id ASC LIMIT 1').get();
  const lastError = db
    .prepare('SELECT last_error FROM sync_outbox WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get();
  const oldestAgeSeconds = oldest
    ? Math.max(0, Math.round((Date.now() - new Date(oldest.created_at).getTime()) / 1000))
    : 0;
  res.json({
    queued: Number(queued || 0),
    dead: Number(dead || 0),
    oldestAgeSeconds,
    lastError: lastError?.last_error || null,
    maxAttempts: OUTBOX_MAX_ATTEMPTS,
    // Antrean lebih tua dari 5 menit berarti portal pasangan mungkin bermasalah.
    healthy: Number(dead || 0) === 0 && oldestAgeSeconds < 300,
  });
});

// Kirim ulang event yang sudah melewati batas percobaan.
adminRouter.post('/sync/retry', (_req, res) => {
  const info = db
    .prepare('UPDATE sync_outbox SET attempts = 0, last_error = NULL WHERE attempts >= ?')
    .run(OUTBOX_MAX_ATTEMPTS);
  void flushOutbox();
  log('info', 'sync.retry_requested', { retried: Number(info.changes || 0) });
  res.json({ ok: true, retried: Number(info.changes || 0) });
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
  if (statusTo) queueStatusNotification(updated, statusTo, statusTo === 'ditolak' ? logNote : '');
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
  const technician = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'teknisi'").get(technicianId);
  if (!technician) return res.status(400).json({ error: 'Teknisi tidak ditemukan.' });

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

/* ------------------- ekspor, retensi, dan notifikasi admin ----------- */

// Ekspor kinerja bulanan (CSV) untuk laporan pimpinan/rapat.
adminRouter.get('/export.csv', (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="kinerja-laporlingkungan-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(performanceCsv());
});

adminRouter.get('/privacy/retention', (_req, res) => {
  res.json({ ...retentionStatus(), dataRequests: db.prepare('SELECT COUNT(*) AS total FROM data_requests').get().total });
});

adminRouter.post('/privacy/retention', (req, res) => {
  const days = Number(req.body?.days) || undefined;
  const result = runRetention({ days, dryRun: Boolean(req.body?.dryRun) });
  log('info', 'privacy.retention.run', { by: req.user.id, ...result, tickets: undefined });
  res.json(result);
});

adminRouter.get('/notifications', (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, ticket_code, channel, status, attempts, last_error, created_at, sent_at
       FROM notifications ORDER BY id DESC LIMIT ?`
    )
    .all(Math.min(Number(req.query.limit) || 50, 200));
  res.json({ provider: notificationConfig().provider, notifications: rows });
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
  const movedSupports = db
    .prepare('SELECT COUNT(*) AS total FROM report_supports WHERE report_id = ?')
    .get(duplicate.id).total;

  // Pindahkan dukungan ke laporan utama. UPDATE OR IGNORE menjaga bila ada baris
  // yang sudah tercatat di laporan utama (support_id unik), lalu sisanya dibuang.
  db.prepare('UPDATE OR IGNORE report_supports SET report_id = ? WHERE report_id = ?').run(target.id, duplicate.id);
  db.prepare('DELETE FROM report_supports WHERE report_id = ?').run(duplicate.id);

  const reason = `Laporan ini digabungkan ke ${target.ticket_code} karena melaporkan kerusakan yang sama. ${movedSupports} dukungan warga dialihkan ke laporan utama.`;
  db.prepare(
    "UPDATE reports SET status = 'ditolak', merged_into = ?, rejection_reason = ?, updated_at = ? WHERE id = ?"
  ).run(target.ticket_code, reason, now, duplicate.id);

  addLog({
    reportId: target.id,
    actorId: req.user.id,
    actorName: req.user.name,
    action: 'Laporan digabungkan',
    note: `${duplicate.ticket_code} (${duplicate.reporter_name}) digabungkan ke tiket ini. ${movedSupports} dukungan dialihkan.`,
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
  res.json({ report: { ...report, sla: slaFor(report) }, timeline: getTimeline(report.id) });
});

function loadOwnReport(req, res, next) {
  const report = getReportById(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
  if (report.assigned_to !== req.user.id) return res.status(403).json({ error: 'Laporan ini bukan tugas Anda.' });
  req.report = report;
  return next();
}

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
  queueStatusNotification(updated, 'dikerjakan');
  res.json({ report: { ...updated } });
});

techRouter.post('/reports/:id/complete', loadOwnReport, uploadPhoto, (req, res) => {
  const report = req.report;
  if (!['dikerjakan', 'diterima'].includes(report.status)) {
    return res.status(400).json({ error: 'Laporan ini tidak sedang dalam pengerjaan.' });
  }
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Foto bukti setelah perbaikan wajib diunggah.' });
  const note = String(req.body?.note || '').trim();
  if (note.length < 5) return res.status(400).json({ error: 'Catatan tindakan perbaikan minimal 5 karakter.' });

  const now = new Date().toISOString();
  const photoAfter = `/uploads/${req.files[0].filename}`;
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
  queueStatusNotification(updated, 'selesai', note);
  res.json({ report: { ...updated } });
});

app.use('/api/tech', techRouter);

/* -------------------------- sinkronisasi dua DB ------------------------ */

// Database warga dan petugas terpisah, tetapi setiap perubahan dikirim ke
// portal pasangan lewat outbox agar kedua web tetap menampilkan data yang sama.
const REPORT_FIELDS = [
  'lat',
  'lng',
  'location_area',
  'contact_verified',
  'anonymized_at',
  'ticket_code',
  'reporter_name',
  'reporter_phone',
  'nik',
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

let syncing = false;

async function flushOutbox() {
  if (syncing) return;
  syncing = true;
  try {
    for (;;) {
      const row = db
        .prepare('SELECT * FROM sync_outbox WHERE attempts < ? ORDER BY id ASC LIMIT 1')
        .get(OUTBOX_MAX_ATTEMPTS);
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
          // 4xx = payload memang tidak valid; jangan biarkan satu event
          // menahan seluruh antrean sinkronisasi berikutnya.
          const detail = await response.text();
          metrics.markSyncRejected(detail);
          log('warn', 'sync.rejected', {
            event: row.event,
            outboxId: row.id,
            status: response.status,
            detail: detail.slice(0, 200),
          });
        }
        db.prepare('DELETE FROM sync_outbox WHERE id = ?').run(row.id);
        metrics.markSyncSent();
        log('debug', 'sync.sent', { event: row.event, outboxId: row.id });
      } catch (error) {
        const message = String(error?.message || error).slice(0, 200);
        db.prepare('UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(
          message,
          row.id
        );
        const attempts = row.attempts + 1;
        metrics.markSyncFailure(message);
        if (attempts >= OUTBOX_MAX_ATTEMPTS) {
          // Berhenti mengulang: jangan biarkan satu event menahan seluruh antrean.
          log('error', 'sync.dead', { event: row.event, outboxId: row.id, attempts, error: message });
        } else {
          log('warn', 'sync.retry', { event: row.event, outboxId: row.id, attempts, error: message });
        }
        break; // dicoba lagi pada interval berikutnya
      }
    }
  } finally {
    syncing = false;
  }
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

// Pindahkan dukungan saat laporan digabungkan di portal pasangan (idempoten).
function applyRemoteMerge({ duplicate, target } = {}) {
  const source = getReportByCode(duplicate);
  const destination = getReportByCode(target);
  if (!source || !destination) throw new Error('Laporan untuk penggabungan tidak ditemukan.');

  db.prepare('UPDATE OR IGNORE report_supports SET report_id = ? WHERE report_id = ?').run(
    destination.id,
    source.id
  );
  db.prepare('DELETE FROM report_supports WHERE report_id = ?').run(source.id);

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

// Struktur dan isi database untuk portal pasangan (dipakai halaman admin
// "Database" di Portal Petugas). Read-only dan dijaga token sinkronisasi.
app.get('/internal/database', (req, res) => {
  if (req.headers['x-sync-token'] !== SYNC_TOKEN) {
    return res.status(403).json({ error: 'Token sinkronisasi tidak valid.' });
  }
  res.json(buildSchema({ role: ROLE, dbFile: DB_FILE }));
});

app.get('/internal/database/:table', (req, res) => {
  if (req.headers['x-sync-token'] !== SYNC_TOKEN) {
    return res.status(403).json({ error: 'Token sinkronisasi tidak valid.' });
  }
  try {
    res.json(readRows(req.params.table, { limit: req.query.limit, offset: req.query.offset }));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Daftar ringkas tiket untuk pemeriksaan silang dua database
// (dipakai server/scripts/reconcile.js).
app.get('/internal/sync/snapshot', (req, res) => {
  if (req.headers['x-sync-token'] !== SYNC_TOKEN) {
    return res.status(403).json({ error: 'Token sinkronisasi tidak valid.' });
  }
  const rows = db
    .prepare(
      `SELECT ticket_code, status, updated_at FROM reports
       WHERE merged_into IS NULL ORDER BY datetime(updated_at) DESC LIMIT 5000`
    )
    .all();
  res.json({ role: ROLE, count: rows.length, reports: rows });
});

app.post('/internal/sync', (req, res) => {
  if (req.headers['x-sync-token'] !== SYNC_TOKEN) {
    return res.status(403).json({ error: 'Token sinkronisasi tidak valid.' });
  }
  const { event, payload } = req.body || {};
  if (!['report:created', 'report:changed', 'report:deleted', 'support:added', 'report:merged', 'rating:added', 'comment:added'].includes(event)) {
    return res.status(400).json({ error: 'Event sinkronisasi tidak dikenal.' });
  }
  try {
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
startNotificationWorker();

/* ------------------------- eskalasi otomatis SLA ----------------------- */

// Satu-satunya aturan bisnis yang berjalan tanpa admin: laporan yang masih aktif
// dan sudah melewati tenggat ditandai sekali (escalated_at), dicatat pada
// timeline, lalu disinkronkan ke portal pasangan. Idempoten karena hanya baris
// dengan escalated_at NULL yang diproses, sehingga aman dijalankan di dua API.
const SLA_SWEEP_MS = Math.max(500, Number(process.env.SLA_SWEEP_MS) || 60_000);

function withSla(row, now = Date.now()) {
  return { ...row, sla: slaFor(row, now) };
}

// Eskalasi hanya menandai escalated_at; tanpa kabar, tidak ada yang bertindak.
// Antrean notifikasi yang sudah ada dipakai agar tidak menambah kanal baru.
function queueEscalationNotice(report, sla, lateMinutes) {
  const admins = db
    .prepare("SELECT email FROM users WHERE role = 'admin' AND is_active = 1 AND email IS NOT NULL")
    .all();
  for (const admin of admins) {
    queueNotification({
      report,
      channel: 'email',
      target: admin.email,
      template: 'sla.escalated',
      body: [
        `LaporLingkungan — eskalasi SLA ${report.ticket_code}`,
        `Laporan "${report.title}" (urgensi ${report.urgency}) melewati tenggat ${sla.windowHours} jam sebanyak ${lateMinutes} menit.`,
        `Status saat ini: ${report.status}. Lokasi: ${report.location_name}.`,
        'Buka dashboard petugas untuk menugaskan teknisi atau memperbarui status.',
      ].join('\n'),
    });
  }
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
    queueEscalationNotice(updated, sla, lateMinutes);
    escalated += 1;
  }

  if (escalated) log('info', 'sla.sweep', { escalated });
  return escalated;
}

setTimeout(() => sweepSlaEscalations(), 2000).unref?.();
setInterval(() => sweepSlaEscalations(), SLA_SWEEP_MS).unref?.();

// Ringkasan metrik harian disimpan berkala, bukan hanya saat endpoint dibaca.
setInterval(() => {
  try {
    metrics.persistDaily(db, { role: ROLE, reports: publicStats().total });
  } catch (error) {
    log('warn', 'metrics.persist_failed', { error: String(error?.message || error) });
  }
}, 5 * 60_000).unref?.();

/* --------------------------- portal statis ---------------------------- */

// Di container produksi satu proses boleh melayani API + web sekaligus.
// PORTAL_DIR hanya diisi saat deploy, jadi alur lokal (API dan web terpisah)
// tidak berubah.
const PORTAL_DIR = process.env.PORTAL_DIR ? path.resolve(process.env.PORTAL_DIR) : null;
const HAS_PORTAL = Boolean(PORTAL_DIR && fs.existsSync(path.join(PORTAL_DIR, 'index.html')));
if (HAS_PORTAL) {
  app.use(express.static(PORTAL_DIR, { index: false, maxAge: '1h' }));
}

/* -------------------------------- 404 API ----------------------------- */

// Server ini hanya menyediakan API + file unggahan. Dua web dijalankan
// terpisah oleh server/portal.js (warga: 8080, petugas: 8081).
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// Rute lain dilayani SPA portal bila mode satu proses dipakai (deploy).
if (HAS_PORTAL) {
  app.get('*', (_req, res) => res.sendFile(path.join(PORTAL_DIR, 'index.html')));
}

app.use((err, _req, res, _next) => {
  log('error', 'server.error', { message: String(err?.message || err), stack: err?.stack });
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

const server = app.listen(PORT, () => {
  log('info', 'api.start', {
    role: ROLE,
    port: PORT,
    database: path.basename(DB_FILE),
    peer: PEER_URL,
    uploads: uploadDir,
  });
});

// Kalau port direbut proses lain di antara pengecekan dan listen, tetap beri
// pesan yang bisa ditindaklanjuti, bukan stack trace EADDRINUSE.
server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    exitApiAlreadyRunning(`port ${PORT} sudah dipakai proses lain.`);
  }
  log('error', 'api.listen_failed', { message: String(error?.message || error) });
  process.exit(1);
});
