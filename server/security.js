// Lapisan keamanan untuk API + portal statis.
// Semua di sini tanpa dependensi tambahan agar mudah diaudit.
import crypto from 'node:crypto';
import fs from 'node:fs';

/* ----------------------------- security headers ----------------------- */

const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // Peta memakai tile OpenStreetMap; pratinjau foto memakai blob: dari warga.
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
  "font-src 'self' data:",
  "connect-src 'self' https://nominatim.openstreetmap.org",
  "worker-src 'self'",
  "manifest-src 'self'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP);
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
}

/* ------------------------------- rate limit --------------------------- */

const buckets = new Map();

// Hanya percaya X-Forwarded-For bila permintaan datang dari proxy tepercaya
// (env TRUST_PROXY). Tanpa itu, siapa pun bisa memalsukan IP untuk melewati
// rate limit laporan, OTP, maupun permintaan hapus data.
const TRUST_PROXY = String(process.env.TRUST_PROXY || '').trim().toLowerCase();

function isLocalProxy(address) {
  const value = String(address || '');
  if (!value) return false;
  if (value === '::1' || value.startsWith('127.')) return true;
  if (value.startsWith('::ffff:127.')) return true;
  if (value.startsWith('10.') || value.startsWith('192.168.')) return true;
  const match = /^172\.(\d{1,3})\./.exec(value);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(value) || /^fe80:/i.test(value)) return true;
  return false;
}

export function clientIp(req) {
  const socket = String(req.socket?.remoteAddress || 'unknown');
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const trustAll = ['1', 'true', 'all'].includes(TRUST_PROXY);
  const trustLocal = TRUST_PROXY === 'loopback' || TRUST_PROXY === 'uniquelocal';
  const canTrust = Boolean(forwarded) && (trustAll || (trustLocal && isLocalProxy(socket)));
  return canTrust ? forwarded : socket;
}

export function rateLimit({ windowMs = 60_000, max = 60, scope = 'umum', message } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${scope}:${clientIp(req)}`;
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: message || `Terlalu banyak permintaan. Coba lagi dalam ${retryAfter} detik.`,
      });
    }
    bucket.count += 1;
    return next();
  };
}

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, 60_000);
cleanup.unref?.();

export function resetRateLimits() {
  buckets.clear();
}

/* ------------------------------ same origin --------------------------- */

// Mutasi hanya boleh datang dari portal sendiri (atau klien tanpa Origin seperti
// pengujian/klien API). Portal meneruskan host aslinya lewat x-forwarded-host.
export function requireSameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const site = String(req.headers['sec-fetch-site'] || '');
  if (site === 'cross-site') {
    return res.status(403).json({ error: 'Permintaan lintas situs ditolak.' });
  }

  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      return res.status(403).json({ error: 'Origin tidak valid.' });
    }
    const expected = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    if (host !== expected) {
      return res.status(403).json({ error: 'Origin permintaan tidak dikenal.' });
    }
  }
  return next();
}

/* --------------------------- uploads (gambar) ------------------------- */

const TYPES = [
  { ext: 'jpg', mime: 'image/jpeg', match: (buf) => buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff },
  { ext: 'png', mime: 'image/png', match: (buf) => buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  {
    ext: 'webp',
    mime: 'image/webp',
    match: (buf) => buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export const ALLOWED_MIME = Object.fromEntries(TYPES.map((type) => [type.ext, type.mime]));

export function sniffImage(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    return TYPES.find((type) => type.match(head)) || null;
  } finally {
    fs.closeSync(fd);
  }
}

// Buang segmen APP1 (EXIF/XMP) dan APP13 (IPTC) dari JPEG. Lokasi GPS pada foto
// ponsel ada di APP1, jadi ini yang mencegah alamat pelapor bocor lewat gambar.
export function stripJpegMetadata(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return buffer;
  const parts = [buffer.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) break;
    const marker = buffer[offset + 1];
    if (marker === 0xda || marker === 0xd9) {
      parts.push(buffer.subarray(offset));
      return Buffer.concat(parts);
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) break;
    const end = offset + 2 + length;
    if (end > buffer.length) break;
    if (marker !== 0xe1 && marker !== 0xed) parts.push(buffer.subarray(offset, end));
    offset = end;
  }
  return Buffer.concat(parts);
}

// Validasi satu berkas hasil multer: cek isi (bukan hanya MIME dari klien),
// tolak SVG/HTML yang bisa menjadi XSS, lalu normalisasi ekstensi + EXIF.
export function normalizeImageUpload(file) {
  const real = sniffImage(file.path);
  if (!real) {
    fs.rmSync(file.path, { force: true });
    return { ok: false, error: 'Isi berkas bukan gambar JPG, PNG, atau WEBP yang sah.' };
  }

  const parsed = file.path.replace(/\.[^./\\]*$/, '');
  const target = `${parsed}.${real.ext}`;
  if (real.ext === 'jpg') {
    const cleaned = stripJpegMetadata(fs.readFileSync(file.path));
    fs.writeFileSync(file.path, cleaned);
  }
  if (target !== file.path) fs.renameSync(file.path, target);
  file.path = target;
  file.filename = target.replace(/^.*[\\/]/, '');
  file.mimetype = real.mime;
  return { ok: true, type: real.ext, path: target };
}

export function removeUploads(files = []) {
  for (const file of files || []) {
    try {
      if (file?.path) fs.rmSync(file.path, { force: true });
    } catch {
      // berkas sudah hilang; tidak ada yang perlu dilakukan
    }
  }
}

/* -------------------------------- misc -------------------------------- */

export function hashIp(value) {
  return crypto.createHash('sha256').update(`laporlingkungan:${value}`).digest('hex').slice(0, 16);
}
