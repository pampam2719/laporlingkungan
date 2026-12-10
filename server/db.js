import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');

// Setiap server portal membuka file database-nya sendiri lewat initDb().
export let db = null;

export const CATEGORIES = [
  'Penerangan',
  'Jalan & Trotoar',
  'Drainase & Kebersihan',
  'Gedung & Fasilitas Umum',
];

export const URGENCIES = ['Rendah', 'Sedang', 'Darurat'];

export const STATUS = {
  menunggu: { label: 'Menunggu Verifikasi', tone: 'waiting' },
  diterima: { label: 'Diterima', tone: 'accepted' },
  dikerjakan: { label: 'Sedang Dikerjakan', tone: 'progress' },
  selesai: { label: 'Selesai Diperbaiki', tone: 'done' },
  ditolak: { label: 'Ditolak', tone: 'rejected' },
};

export const STATUS_KEYS = Object.keys(STATUS);

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT,
    position TEXT,
    specialty TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'teknisi')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT NOT NULL UNIQUE,
    reporter_name TEXT NOT NULL,
    reporter_phone TEXT,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    location_name TEXT NOT NULL,
    location_detail TEXT,
    urgency TEXT NOT NULL,
    status TEXT NOT NULL,
    rejection_reason TEXT,
    assigned_to INTEGER REFERENCES users(id),
    photo_before TEXT,
    photo_after TEXT,
    technician_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    verified_at TEXT,
    started_at TEXT,
    completed_at TEXT,
    escalated_at TEXT,
    merged_into TEXT,
    kind TEXT NOT NULL DEFAULT 'keluhan',
    incident_at TEXT,
    anonymous INTEGER NOT NULL DEFAULT 1,
    is_private INTEGER NOT NULL DEFAULT 0,
    access_pin_hash TEXT,
    nik TEXT
  );

  CREATE TABLE IF NOT EXISTS report_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    actor_id INTEGER,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT,
    status_from TEXT,
    status_to TEXT,
    created_at TEXT NOT NULL
  );

  -- Dukungan "saya juga mengalami". Disimpan sebagai baris terpisah dengan
  -- support_id unik agar bisa disinkronkan antardatabase secara idempoten
  -- (menghitung baris, bukan menambah angka yang rawan tertimpa).
  CREATE TABLE IF NOT EXISTS report_supports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    support_id TEXT NOT NULL UNIQUE,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    reporter_name TEXT,
    created_at TEXT NOT NULL
  );

  -- Penilaian kepuasan warga setelah laporan selesai. Satu baris per laporan
  -- agar sinkronisasi antardatabase idempoten (INSERT OR REPLACE).
  CREATE TABLE IF NOT EXISTS report_ratings (
    report_id INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
    score INTEGER NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  -- Akun warga kota. Laporan privat hanya boleh dibuat oleh pemilik akun ini,
  -- sehingga isi laporan bisa dipertanggungjawabkan ke warga terdaftar tanpa
  -- memaksa warga membuka identitasnya di ruang publik.
  CREATE TABLE IF NOT EXISTS residents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nik TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    address TEXT,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS resident_sessions (
    token TEXT PRIMARY KEY,
    resident_id INTEGER NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_resident_sessions_owner ON resident_sessions(resident_id);

  CREATE TABLE IF NOT EXISTS counters (
    year INTEGER PRIMARY KEY,
    last_seq INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
  CREATE INDEX IF NOT EXISTS idx_reports_category ON reports(category);
  CREATE INDEX IF NOT EXISTS idx_reports_assigned ON reports(assigned_to);
  CREATE INDEX IF NOT EXISTS idx_logs_report ON report_logs(report_id);
  CREATE INDEX IF NOT EXISTS idx_supports_report ON report_supports(report_id);

  CREATE TABLE IF NOT EXISTS report_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comment_id TEXT NOT NULL UNIQUE,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    author_type TEXT NOT NULL CHECK (author_type IN ('warga', 'petugas')),
    author_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_comments_report ON report_comments(report_id);

  -- Antrean sinkronisasi ke database portal pasangan (warga <-> petugas).
  CREATE TABLE IF NOT EXISTS sync_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  );

  -- Kabar tindak lanjut untuk pelapor (WhatsApp/e-mail). Dikirim oleh worker
  -- di dalam proses API, dengan percobaan ulang dan status yang bisa diaudit.
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT,
    channel TEXT NOT NULL,
    target TEXT,
    template TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    sent_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status);
  CREATE INDEX IF NOT EXISTS idx_notifications_ticket ON notifications(ticket_code);

  -- Verifikasi kontak (OTP 6 digit) sebelum pelapor menerima kabar WhatsApp.
  CREATE TABLE IF NOT EXISTS contact_otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    verified_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_contact_otps_ticket ON contact_otps(ticket_code);

  -- Verifikasi nomor WhatsApp sebelum laporan "Darurat" dapat dikirim.
  -- Token hanya aktif 30 menit dan sekali pakai.
  CREATE TABLE IF NOT EXISTS phone_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    token TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    verified_at TEXT,
    used_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_phone_verifications_phone ON phone_verifications(phone);

  -- Permintaan hak subjek data (akses/penghapusan) dari pelapor.
  CREATE TABLE IF NOT EXISTS data_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL UNIQUE,
    ticket_code TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('access', 'delete')),
    status TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );

  -- Ringkasan metrik harian: angka /api/metrics tidak hilang saat proses restart.
  CREATE TABLE IF NOT EXISTS metrics_daily (
    day TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    requests INTEGER NOT NULL,
    errors INTEGER NOT NULL,
    p95_ms INTEGER NOT NULL,
    reports INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Jejak siapa membuka data kontak pelapor, untuk akuntabilitas internal.
  CREATE TABLE IF NOT EXISTS contact_access_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT,
    actor_id INTEGER,
    actor_name TEXT,
    reason TEXT,
    created_at TEXT NOT NULL
  );
`;

// Buka database milik portal ini, buat skema, lalu isi data awal bila kosong.
export function initDb(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  db = new DatabaseSync(filePath);
  db.exec(SCHEMA);
  migrate();
  seed();
  return db;
}

// Migrasi ringan untuk database lama: CREATE TABLE IF NOT EXISTS tidak menambah
// kolom baru, jadi kolom yang menyusul ditambahkan di sini secara idempoten.
function migrate() {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((row) => row.name);
  if (!columns.includes('is_active')) {
    db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
  }

  // Kolom SLA: kapan laporan otomatis dieskalasi karena melewati tenggat.
  const reportColumns = db.prepare('PRAGMA table_info(reports)').all().map((row) => row.name);
  if (!reportColumns.includes('escalated_at')) {
    db.exec('ALTER TABLE reports ADD COLUMN escalated_at TEXT');
  }

  // Kode tiket laporan utama bila laporan ini digabungkan sebagai duplikat.
  if (!reportColumns.includes('merged_into')) {
    db.exec('ALTER TABLE reports ADD COLUMN merged_into TEXT');
  }

  // Jenis laporan, waktu kejadian, dan dua mode privasi dari formulir warga.
  if (!reportColumns.includes('access_pin_hash')) {
    db.exec('ALTER TABLE reports ADD COLUMN access_pin_hash TEXT');
  }
  if (!reportColumns.includes('kind')) {
    db.exec("ALTER TABLE reports ADD COLUMN kind TEXT NOT NULL DEFAULT 'keluhan'");
  }
  if (!reportColumns.includes('incident_at')) {
    db.exec('ALTER TABLE reports ADD COLUMN incident_at TEXT');
  }
  if (!reportColumns.includes('anonymous')) {
    db.exec('ALTER TABLE reports ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 1');
  }
  if (!reportColumns.includes('is_private')) {
    db.exec('ALTER TABLE reports ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0');
  }
  // Pemilik akun warga untuk laporan privat. Tidak ikut disinkronkan karena id
  // akun hanya berlaku di database portal warga.
  if (!reportColumns.includes('resident_id')) {
    db.exec('ALTER TABLE reports ADD COLUMN resident_id INTEGER');
  }

  // Titik peta (dipilih pelapor) + wilayah hasil reverse geocode.
  if (!reportColumns.includes('lat')) {
    db.exec('ALTER TABLE reports ADD COLUMN lat REAL');
  }
  if (!reportColumns.includes('lng')) {
    db.exec('ALTER TABLE reports ADD COLUMN lng REAL');
  }
  if (!reportColumns.includes('location_area')) {
    db.exec('ALTER TABLE reports ADD COLUMN location_area TEXT');
  }

  // Apakah kontak pelapor sudah diverifikasi lewat OTP.
  if (!reportColumns.includes('contact_verified')) {
    db.exec('ALTER TABLE reports ADD COLUMN contact_verified INTEGER NOT NULL DEFAULT 0');
  }

  // Penanda kapan data pribadi pelapor dianonimkan oleh kebijakan retensi.
  if (!reportColumns.includes('anonymized_at')) {
    db.exec('ALTER TABLE reports ADD COLUMN anonymized_at TEXT');
  }

  // NIK pelapor: wajib untuk laporan Darurat, dipakai memverifikasi identitas.
  if (!reportColumns.includes('nik')) {
    db.exec('ALTER TABLE reports ADD COLUMN nik TEXT');
  }
}

export { dataDir };

export function nextTicketCode() {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT last_seq FROM counters WHERE year = ?').get(year);
  const seq = (row ? row.last_seq : 0) + 1;
  if (row) {
    db.prepare('UPDATE counters SET last_seq = ? WHERE year = ?').run(seq, year);
  } else {
    db.prepare('INSERT INTO counters (year, last_seq) VALUES (?, ?)').run(year, seq);
  }
  return `#LPR-${year}-${String(seq).padStart(3, '0')}`;
}

export function addLog({ reportId, actorId = null, actorName, action, note = null, from = null, to = null, at = new Date().toISOString() }) {
  db.prepare(
    `INSERT INTO report_logs (report_id, actor_id, actor_name, action, note, status_from, status_to, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(reportId, actorId, actorName, action, note, from, to, at);
}

export function getReportById(id) {
  return db
    .prepare(
      `SELECT r.*, u.name AS technician_name, u.phone AS technician_phone, u.specialty AS technician_specialty,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r LEFT JOIN users u ON u.id = r.assigned_to
       WHERE r.id = ?`
    )
    .get(id);
}

export function getReportByCode(code) {
  const normalized = String(code || '').trim();
  const withHash = normalized.startsWith('#') ? normalized : `#${normalized}`;
  return db
    .prepare(
      `SELECT r.*, u.name AS technician_name, u.phone AS technician_phone, u.specialty AS technician_specialty,
              (SELECT COUNT(*) FROM report_supports s WHERE s.report_id = r.id) AS support_count
       FROM reports r LEFT JOIN users u ON u.id = r.assigned_to
       WHERE UPPER(r.ticket_code) = UPPER(?)`
    )
    .get(withHash);
}

export function getComments(reportId) {
  return db
    .prepare(
      'SELECT comment_id, author_type, author_name, body, created_at FROM report_comments WHERE report_id = ? ORDER BY created_at ASC'
    )
    .all(reportId);
}

export function getTimeline(reportId) {
  return db
    .prepare('SELECT * FROM report_logs WHERE report_id = ? ORDER BY datetime(created_at) ASC, id ASC')
    .all(reportId)
    .map((row) => ({ ...row }));
}

export function publicStats() {
  const counts = db
    .prepare('SELECT status, COUNT(*) AS total FROM reports GROUP BY status')
    .all()
    .reduce((acc, row) => ({ ...acc, [row.status]: row.total }), {});
  const total = db.prepare('SELECT COUNT(*) AS total FROM reports').get().total;
  return {
    total,
    menunggu: counts.menunggu || 0,
    diterima: counts.diterima || 0,
    dikerjakan: counts.dikerjakan || 0,
    selesai: counts.selesai || 0,
    ditolak: counts.ditolak || 0,
    proses: (counts.diterima || 0) + (counts.dikerjakan || 0),
  };
}

/* ----------------------------- seed data ----------------------------- */

function seed() {
  const userCount = db.prepare('SELECT COUNT(*) AS total FROM users').get().total;
  // SEED_DEMO=0 dipakai di produksi: tidak ada akun ber-password publik
  // (demo1234) dan tidak ada laporan contoh. Admin pertama dibuat dari env.
  const demo = String(process.env.SEED_DEMO ?? '1') !== '0';

  if (!demo) {
    if (userCount === 0) {
      const email = String(process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
      const password = String(process.env.SEED_ADMIN_PASSWORD || '');
      if (email && password.length >= 12) {
        db.prepare(
          `INSERT INTO users (name, email, phone, position, specialty, password_hash, role, created_at)
           VALUES (?, ?, NULL, 'Administrator Kota', NULL, ?, 'admin', ?)`
        ).run('Admin Kota', email, bcrypt.hashSync(password, 10), new Date().toISOString());
      } else {
        console.warn(
          '[seed] SEED_DEMO=0 tetapi SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD (min. 12 karakter) belum diisi: ' +
            'belum ada akun staf, jadi portal petugas belum bisa dipakai.'
        );
      }
    }
    return;
  }

  if (userCount === 0) {
    const passwordHash = bcrypt.hashSync('demo1234', 10);
    const insert = db.prepare(
      `INSERT INTO users (name, email, phone, position, specialty, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    // Nomor kontak pribadi tidak lagi di-seed: portal petugas menampilkan
    // kolom ini, dan nomor pengurus lama tidak boleh beredar di UI.
    insert.run('Sari Wulandari', 'admin@laporlingkungan.id', null, 'Koordinator Kota', null, passwordHash, 'admin', now);
    insert.run('Budi Santoso', 'budi@laporlingkungan.id', null, 'Teknisi Lapangan', 'Penerangan & Kelistrikan', passwordHash, 'teknisi', now);
    insert.run('Agus Prasetyo', 'agus@laporlingkungan.id', '0857-8899-1122', 'Teknisi Lapangan', 'Jalan, Drainase & Bangunan', passwordHash, 'teknisi', now);
  }

  // Dukungan demo tetap diisi walau laporan sudah ada (database lama).
  seedSupports();

  const reportCount = db.prepare('SELECT COUNT(*) AS total FROM reports').get().total;
  if (reportCount > 0) return;

  const day = 86_400_000;
  const now = Date.now();
  const iso = (offsetMs) => new Date(now - offsetMs).toISOString();
  const after = (isoString, minutes) => new Date(new Date(isoString).getTime() + minutes * 60_000).toISOString();
  const admin = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get();
  const budi = db.prepare("SELECT * FROM users WHERE email = 'budi@laporlingkungan.id'").get();
  const agus = db.prepare("SELECT * FROM users WHERE email = 'agus@laporlingkungan.id'").get();

  const insert = db.prepare(
    `INSERT INTO reports (ticket_code, reporter_name, reporter_phone, title, description, category,
      location_name, location_detail, urgency, status, rejection_reason, assigned_to,
      photo_before, photo_after, technician_note, created_at, updated_at, verified_at, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const seedRows = [
    {
      ticket_code: '#LPR-2026-001',
      reporter_name: 'Ibu Ratna',
      reporter_phone: '0812-3456-7890',
      title: 'Lampu Jalan Mati di Gang Melati',
      description:
        'Lampu penerangan jalan sudah mati sejak tiga malam terakhir. Gang menjadi sangat gelap dan rawan bagi warga yang pulang malam.',
      category: 'Penerangan',
      location_name: 'Jl. Melati No. 12',
      location_detail: 'Depan warung Bu Sri, dekat simpang Jl. Melati',
      urgency: 'Sedang',
      status: 'selesai',
      assigned_to: budi.id,
      photo_before: '/uploads/seed/lampu-mati.jpg',
      photo_after: '/uploads/seed/lampu-baik.jpg',
      technician_note:
        'Penggantian bola lampu LED 40W dan pemeriksaan kabel pada panel. Lampu sudah menyala normal dan diuji selama dua malam.',
      created_at: iso(6 * day + 3 * 3600_000),
      verified_at: iso(6 * day + 1 * 3600_000),
      started_at: iso(5 * day),
      completed_at: iso(4 * day + 2 * 3600_000),
    },
    {
      ticket_code: '#LPR-2026-002',
      reporter_name: 'Pak Hendra',
      reporter_phone: '0856-7788-3344',
      title: 'Jalan Berlubang di Jl. Kenanga',
      description:
        'Lubang cukup lebar dan dalam. Sudah dua kali ada pengendara motor yang hampir terjatuh, terutama saat malam karena tidak terlihat.',
      category: 'Jalan & Trotoar',
      location_name: 'Jl. Kenanga, dekat simpang empat',
      location_detail: '± 20 meter dari pertigaan Gang Anggrek, seberang warung kelontong',
      urgency: 'Darurat',
      status: 'dikerjakan',
      assigned_to: agus.id,
      photo_before: '/uploads/seed/jalan-berlubang.jpg',
      technician_note: null,
      created_at: iso(3 * day + 5 * 3600_000),
      verified_at: iso(3 * day + 4 * 3600_000),
      started_at: iso(1 * day + 4 * 3600_000),
    },
    {
      ticket_code: '#LPR-2026-003',
      reporter_name: 'Bu Yuni',
      reporter_phone: '0821-9988-7766',
      title: 'Saluran Air Tersumbat di Gang Anggrek',
      description:
        'Air tidak mengalir dan menggenang sejak hujan kemarin. Bau mulai muncul dan jentik nyamuk terlihat di genangan.',
      category: 'Drainase & Kebersihan',
      location_name: 'Gang Anggrek, sisi barat sungai',
      location_detail: 'Di depan rumah No. 8, dekat tiang listrik',
      urgency: 'Sedang',
      status: 'diterima',
      assigned_to: budi.id,
      photo_before: '/uploads/seed/saluran-tersumbat.jpg',
      technician_note: null,
      created_at: iso(2 * day + 6 * 3600_000),
      verified_at: iso(2 * day + 3 * 3600_000),
    },
    {
      ticket_code: '#LPR-2026-004',
      reporter_name: 'Dimas (Karang Taruna)',
      reporter_phone: '0899-1122-3344',
      title: 'Bangku Taman Baca Rusak',
      description:
        'Dua bangku kayu patah pada bagian sandaran dan catnya mengelupas. Anak-anak masih sering memakainya sehingga berisiko.',
      category: 'Gedung & Fasilitas Umum',
      location_name: 'Taman Baca Kota',
      location_detail: 'Halaman balai warga, sebelah kanan pintu masuk',
      urgency: 'Rendah',
      status: 'menunggu',
      assigned_to: null,
      photo_before: '/uploads/seed/taman-rusak.jpg',
      technician_note: null,
      created_at: iso(6 * 3600_000),
    },
    {
      ticket_code: '#LPR-2026-005',
      reporter_name: 'Pak Slamet',
      reporter_phone: '0813-2211-8899',
      title: 'Pohon Tumbang Menutup Akses Jalan',
      description: 'Dahan besar tumbang setelah hujan deras dan menutup separuh badan jalan utama.',
      category: 'Jalan & Trotoar',
      location_name: 'Jl. Kenanga Raya (badan jalan kabupaten)',
      location_detail: 'Dekat gapura perumahan, sebelum jembatan',
      urgency: 'Darurat',
      status: 'ditolak',
      rejection_reason:
        'Lokasi berada di badan jalan kabupaten, bukan aset pemerintah kota. Laporan sudah diteruskan ke Dinas Perhubungan (call center 112) untuk penanganan alat berat.',
      assigned_to: null,
      photo_before: '/uploads/seed/pohon-tumbang.jpg',
      technician_note: null,
      created_at: iso(1 * day + 2 * 3600_000),
      rejected_at: iso(22 * 3600_000),
    },
  ];

  for (const row of seedRows) {
    const assignedAt = row.verified_at ? after(row.verified_at, 30) : null;
    const updatedAt = row.completed_at ?? row.started_at ?? row.rejected_at ?? assignedAt ?? row.created_at;

    insert.run(
      row.ticket_code,
      row.reporter_name,
      row.reporter_phone,
      row.title,
      row.description,
      row.category,
      row.location_name,
      row.location_detail,
      row.urgency,
      row.status,
      row.rejection_reason ?? null,
      row.assigned_to ?? null,
      row.photo_before ?? null,
      row.photo_after ?? null,
      row.technician_note ?? null,
      row.created_at,
      updatedAt,
      row.verified_at ?? null,
      row.started_at ?? null,
      row.completed_at ?? null
    );

    const report = db.prepare('SELECT * FROM reports WHERE ticket_code = ?').get(row.ticket_code);

    addLog({
      reportId: report.id,
      actorName: row.reporter_name,
      action: 'Laporan dibuat',
      note: `Laporan diterima sistem dengan kode tiket ${row.ticket_code}.`,
      to: 'menunggu',
      at: row.created_at,
    });

    if (row.verified_at) {
      addLog({
        reportId: report.id,
        actorId: admin.id,
        actorName: admin.name,
        action: 'Laporan diverifikasi',
        note: 'Laporan dinyatakan valid oleh pengurus kota.',
        from: 'menunggu',
        to: 'diterima',
        at: row.verified_at,
      });
    }

    if (row.assigned_to) {
      const tech = row.assigned_to === budi.id ? budi : agus;
      addLog({
        reportId: report.id,
        actorId: admin.id,
        actorName: admin.name,
        action: 'Teknisi ditugaskan',
        note: `${tech.name} ditugaskan untuk menangani laporan ini.`,
        at: assignedAt,
      });
    }

    if (row.started_at) {
      addLog({
        reportId: report.id,
        actorId: row.assigned_to,
        actorName: row.assigned_to === budi.id ? budi.name : agus.name,
        action: 'Pengerjaan dimulai',
        note: 'Teknisi tiba di lokasi dan mulai melakukan perbaikan.',
        from: 'diterima',
        to: 'dikerjakan',
        at: row.started_at,
      });
    }

    if (row.completed_at) {
      addLog({
        reportId: report.id,
        actorId: row.assigned_to,
        actorName: row.assigned_to === budi.id ? budi.name : agus.name,
        action: 'Perbaikan selesai',
        note: row.technician_note,
        from: 'dikerjakan',
        to: 'selesai',
        at: row.completed_at,
      });
    }

    if (row.status === 'ditolak') {
      addLog({
        reportId: report.id,
        actorId: admin.id,
        actorName: admin.name,
        action: 'Laporan ditolak',
        note: row.rejection_reason,
        from: 'menunggu',
        to: 'ditolak',
        at: row.rejected_at,
      });
    }
  }

  // Seed #LPR-2026-001..005, so the next submitted ticket continues at 006.
  db.prepare(
    'INSERT INTO counters (year, last_seq) VALUES (2026, 5) ON CONFLICT(year) DO UPDATE SET last_seq = 5'
  ).run();

  seedSupports();
}

// Dukungan awal supaya counter "saya juga mengalami" langsung punya isi saat
// demo. Idempoten: hanya diisi bila tabel dukungan masih kosong.
function seedSupports() {
  const existing = db.prepare('SELECT COUNT(*) AS total FROM report_supports').get().total;
  if (existing > 0) return;

  const rows = [
    ['seed-support-001', '#LPR-2026-001', 'Ibu Ratna', 'Warga Jl. Melati'],
    ['seed-support-002', '#LPR-2026-002', 'Pak Hendra', 'Warga Jl. Kenanga'],
    ['seed-support-003', '#LPR-2026-002', 'Joko', 'Pengendara motor'],
    ['seed-support-004', '#LPR-2026-002', 'Bu Sri', 'Pemilik warung'],
    ['seed-support-005', '#LPR-2026-002', 'Dimas', 'Karang Taruna'],
    ['seed-support-006', '#LPR-2026-003', 'Bu Yuni', 'Warga Gang Anggrek'],
    ['seed-support-007', '#LPR-2026-003', 'Pak Hendro', 'Pengurus Kota'],
    ['seed-support-008', '#LPR-2026-003', 'Rina', 'Warga Gang Anggrek'],
    ['seed-support-009', '#LPR-2026-004', 'Dimas', 'Karang Taruna'],
  ];

  const insert = db.prepare(
    'INSERT OR IGNORE INTO report_supports (support_id, report_id, reporter_name, created_at) VALUES (?, ?, ?, ?)'
  );
  for (const [supportId, ticketCode, name, note] of rows) {
    const report = db.prepare('SELECT id, created_at FROM reports WHERE ticket_code = ?').get(ticketCode);
    if (!report) continue;
    insert.run(supportId, report.id, `${name}${note ? ` (${note})` : ''}`, report.created_at);
  }
}
