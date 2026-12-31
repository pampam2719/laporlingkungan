// Test kontrak API: memastikan bentuk respons, aturan validasi, dan hak akses
// tetap seperti yang dipakai antarmuka warga/petugas.
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { after, before } from 'node:test';
import { createReport, json, login, pngBlob, startPair, waitFor } from './support/harness.js';

let pair;
let admin;
let teknisi;
let ticketCode;

before(async () => {
  pair = await startPair();
});

after(async () => {
  await pair?.stop();
});

test('health, meta, dan statistik publik sesuai kontrak UI', async () => {
  const health = await fetch(`${pair.warga}/api/health`).then(json);
  assert.deepEqual(health, { ok: true });

  const meta = await fetch(`${pair.warga}/api/meta`).then(json);
  assert.ok(meta.categories.includes('Penerangan'), 'kategori Penerangan harus tersedia');
  assert.deepEqual(meta.urgencies, ['Rendah', 'Sedang', 'Darurat']);
  assert.deepEqual(
    meta.statuses.map((status) => status.key),
    ['menunggu', 'diterima', 'dikerjakan', 'selesai', 'ditolak']
  );
  for (const status of meta.statuses) {
    assert.equal(typeof status.label, 'string');
    assert.equal(typeof status.tone, 'string');
  }

  const stats = await fetch(`${pair.warga}/api/public/stats`).then(json);
  for (const key of ['total', 'menunggu', 'diterima', 'dikerjakan', 'selesai', 'ditolak', 'proses']) {
    assert.equal(typeof stats[key], 'number', `stats.${key} harus berupa angka`);
  }
  assert.equal(stats.proses, stats.diterima + stats.dikerjakan);
});

test('laporan baru divalidasi sebelum disimpan', async () => {
  const invalidCategory = await createReport(pair.warga, { category: 'Kategori Karangan' });
  assert.equal(invalidCategory.status, 400);
  assert.match((await json(invalidCategory)).error, /Kategori/);

  const form = new FormData();
  form.append('title', 'Lampu mati di gang sempit');
  form.append('category', 'Penerangan');
  form.append('locationName', 'Jl. Melati');
  form.append('urgency', 'Sedang');
  const noPhoto = await fetch(`${pair.warga}/api/reports`, { method: 'POST', body: form });
  assert.equal(noPhoto.status, 400);
  assert.match((await json(noPhoto)).error, /Foto/);

  // Pengiriman laporan hanya boleh lewat portal warga.
  const wrongPortal = await createReport(pair.petugas);
  assert.equal(wrongPortal.status, 404);
});

test('laporan tersimpan, mendapat kode tiket, dan bisa dilacak', async () => {
  const res = await createReport(pair.warga, { title: 'Trotoar retak dekat balai warga' });
  assert.equal(res.status, 201);
  const body = await res.json();
  ticketCode = body.ticketCode;
  assert.match(ticketCode, /^#LPR-\d{4}-\d{3}$/);
  assert.equal(body.report.status, 'menunggu');
  assert.match(body.report.photo_before, /^\/uploads\//);

  const track = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(ticketCode)}`).then(json);
  assert.equal(track.report.ticket_code, ticketCode);
  assert.equal(track.timeline.length, 1);
  assert.equal(track.timeline[0].action, 'Laporan dibuat');
});

test('rute admin dilindungi login dan peran', async () => {
  const anonymous = await fetch(`${pair.petugas}/api/admin/reports`);
  assert.equal(anonymous.status, 401);

  teknisi = await login(pair.petugas, 'teknisi');
  const forbidden = await fetch(`${pair.petugas}/api/admin/reports`, {
    headers: { cookie: teknisi.cookie },
  });
  assert.equal(forbidden.status, 403);

  admin = await login(pair.petugas, 'admin');
  const allowed = await fetch(`${pair.petugas}/api/admin/reports`, {
    headers: { cookie: admin.cookie },
  });
  assert.equal(allowed.status, 200);

  // API warga tidak boleh mengekspos dashboard petugas sama sekali.
  const wrongPortal = await fetch(`${pair.warga}/api/admin/reports`, {
    headers: { cookie: admin.cookie },
  });
  assert.equal(wrongPortal.status, 404);

  // Stream SSE di API petugas wajib login.
  const sseAnon = await fetch(`${pair.petugas}/api/events`);
  assert.equal(sseAnon.status, 401);

  // Konfigurasi auth harus tersedia untuk halaman login petugas.
  const authCfg = await fetch(`${pair.petugas}/api/auth/config`).then(json);
  assert.equal(typeof authCfg.demoEnabled, 'boolean');
});

test('ganti password dan lockout akun setelah gagal login berulang', async () => {
  const wrongOld = await fetch(`${pair.petugas}/api/auth/change-password`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'salah', newPassword: 'PasswordBaru123!' }),
  });
  assert.equal(wrongOld.status, 401);

  const tooShort = await fetch(`${pair.petugas}/api/auth/change-password`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'demo1234', newPassword: 'pendek' }),
  });
  assert.equal(tooShort.status, 400);

  // 5× gagal login pada akun agus harus mengunci akun (429).
  for (let i = 1; i <= 4; i += 1) {
    const attempt = await fetch(`${pair.petugas}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'agus@laporlingkungan.id', password: `salah-${i}` }),
    });
    assert.equal(attempt.status, 401);
  }
  const fifth = await fetch(`${pair.petugas}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'agus@laporlingkungan.id', password: 'salah-5' }),
  });
  assert.equal(fifth.status, 429);

  // Bahkan password benar tetap ditolak sementara akun masih terkunci.
  const duringLock = await fetch(`${pair.petugas}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'agus@laporlingkungan.id', password: 'demo1234' }),
  });
  assert.equal(duringLock.status, 429);
});

test('alur verifikasi, penugasan, dan penyelesaian berjalan sesuai aturan', async () => {
  // Laporan dikirim dari portal warga, jadi tunggu salinannya masuk ke database petugas.
  const report = await waitFor(
    async () => {
      const res = await fetch(`${pair.petugas}/api/admin/reports?q=${encodeURIComponent(ticketCode)}`, {
        headers: { cookie: admin.cookie },
      });
      const body = await json(res);
      return body.reports?.find((row) => row.ticket_code === ticketCode) || null;
    },
    { label: 'laporan tersinkron ke portal petugas' }
  );

  const illegalStatus = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'PATCH',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'selesai' }),
  });
  assert.equal(illegalStatus.status, 400);

  const accepted = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'PATCH',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'diterima' }),
  });
  assert.equal(accepted.status, 200);
  const acceptedBody = await json(accepted);
  assert.equal(acceptedBody.report.status, 'diterima');
  assert.ok(acceptedBody.report.verified_at, 'verifikasi harus mengisi verified_at');

  const technicians = await fetch(`${pair.petugas}/api/admin/technicians`, {
    headers: { cookie: admin.cookie },
  }).then(json);
  const budi = technicians.technicians.find((row) => row.name === 'Budi Santoso');
  assert.ok(budi, 'akun demo Budi Santoso harus ada');

  const assigned = await fetch(`${pair.petugas}/api/admin/reports/${report.id}/assign`, {
    method: 'POST',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ technicianId: budi.id }),
  });
  assert.equal(assigned.status, 200);
  assert.equal((await json(assigned)).report.assigned_to, budi.id);

  const myTasks = await fetch(`${pair.petugas}/api/tech/reports`, {
    headers: { cookie: teknisi.cookie },
  }).then(json);
  const task = myTasks.reports.find((row) => row.ticket_code === ticketCode);
  assert.ok(task, 'laporan yang ditugaskan harus muncul di daftar tugas teknisi');

  const started = await fetch(`${pair.petugas}/api/tech/reports/${task.id}/start`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie },
  });
  assert.equal(started.status, 200);
  assert.equal((await json(started)).report.status, 'dikerjakan');

  const withoutProof = new FormData();
  withoutProof.append('note', 'Lampu sudah diganti.');
  const noPhoto = await fetch(`${pair.petugas}/api/tech/reports/${task.id}/complete`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie },
    body: withoutProof,
  });
  assert.equal(noPhoto.status, 400);

  const form = new FormData();
  form.append('note', 'Lampu LED 40W diganti dan dites menyala normal.');
  form.append('photo', pngBlob(), 'sesudah.png');
  const completed = await fetch(`${pair.petugas}/api/tech/reports/${task.id}/complete`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie },
    body: form,
  });
  assert.equal(completed.status, 200);
  const completedBody = await json(completed);
  assert.equal(completedBody.report.status, 'selesai');
  assert.match(completedBody.report.photo_after, /^\/uploads\//);
});

test('admin bisa menghapus laporan permanen dan jejaknya ikut hilang', async () => {
  const list = await fetch(`${pair.petugas}/api/admin/reports?q=${encodeURIComponent(ticketCode)}`, {
    headers: { cookie: admin.cookie },
  }).then(json);
  const report = list.reports.find((row) => row.ticket_code === ticketCode);
  assert.ok(report, 'laporan harus ada sebelum dihapus');

  const deleted = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'DELETE',
    headers: { cookie: admin.cookie },
  });
  assert.equal(deleted.status, 200);
  assert.equal((await json(deleted)).ticketCode, ticketCode);

  const gone = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    headers: { cookie: admin.cookie },
  });
  assert.equal(gone.status, 404);

  const track = await fetch(`${pair.petugas}/api/public/track/${encodeURIComponent(ticketCode)}`);
  assert.equal(track.status, 404);

  const again = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'DELETE',
    headers: { cookie: admin.cookie },
  });
  assert.equal(again.status, 404, 'menghapus dua kali harus aman (404, bukan 500)');
});

test('metrik layanan hanya terbuka untuk admin di portal petugas', async () => {
  const anonymous = await fetch(`${pair.petugas}/api/metrics`);
  assert.equal(anonymous.status, 401);

  const forbidden = await fetch(`${pair.petugas}/api/metrics`, {
    headers: { cookie: teknisi.cookie },
  });
  assert.equal(forbidden.status, 403);

  // Portal warga tidak menyediakan metrik sama sekali.
  const wrongPortal = await fetch(`${pair.warga}/api/metrics`, {
    headers: { cookie: admin.cookie },
  });
  assert.equal(wrongPortal.status, 404);

  const res = await fetch(`${pair.petugas}/api/metrics`, {
    headers: { cookie: admin.cookie },
  });
  assert.equal(res.status, 200);
  const body = await json(res);

  assert.equal(body.service.role, 'petugas');
  assert.ok(body.requests.total > 0, 'permintaan sebelumnya harus terhitung');
  assert.equal(typeof body.requests.errorRate, 'number');
  assert.equal(typeof body.requests.durationMs.p95, 'number');
  assert.equal(typeof body.sync.queueDepth, 'number');
  assert.equal(typeof body.sync.sent, 'number');
  assert.ok(body.service.uptimeSeconds >= 0);
  assert.ok(body.data.reports > 0);
});

test('admin mengelola akun petugas: tambah, nonaktifkan, dan reset password', async () => {
  const call = (path, options = {}) =>
    fetch(`${pair.petugas}${path}`, {
      ...options,
      headers: { cookie: admin.cookie, 'Content-Type': 'application/json', ...(options.headers || {}) },
    });

  const passwordLogin = (password) =>
    fetch(`${pair.petugas}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'riani@laporlingkungan.id', password }),
    });

  assert.equal((await fetch(`${pair.petugas}/api/admin/users`)).status, 401);
  assert.equal((await fetch(`${pair.petugas}/api/admin/users`, { headers: { cookie: teknisi.cookie } })).status, 403);

  const list = await call('/api/admin/users').then(json);
  const self = list.users.find((row) => row.is_self);
  assert.equal(self.role, 'admin');
  assert.ok(
    list.users.every((row) => !('password_hash' in row)),
    'hash password tidak boleh ikut terkirim ke antarmuka'
  );

  const weakPassword = await call('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ name: 'Riani Putri', email: 'riani@laporlingkungan.id', password: 'pendek', role: 'teknisi' }),
  });
  assert.equal(weakPassword.status, 400);

  const created = await call('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Riani Putri',
      email: 'riani@laporlingkungan.id',
      password: 'rahasia123',
      role: 'teknisi',
      phone: '0812-3333-4444',
      position: 'Teknisi Lapangan',
      specialty: 'Taman & Fasilitas Umum',
    }),
  });
  assert.equal(created.status, 201);
  const riani = (await json(created)).user;
  assert.equal(riani.active, true);
  assert.equal(riani.email, 'riani@laporlingkungan.id');

  const duplicate = await call('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Riani Duplikat',
      email: 'riani@laporlingkungan.id',
      password: 'rahasia123',
      role: 'teknisi',
    }),
  });
  assert.equal(duplicate.status, 409);

  const firstLogin = await passwordLogin('rahasia123');
  assert.equal(firstLogin.status, 200);
  const rianiCookie = firstLogin.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(rianiCookie, 'login akun baru harus menghasilkan cookie sesi');

  const deactivateSelf = await call(`/api/admin/users/${self.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(deactivateSelf.status, 400);
  assert.match((await json(deactivateSelf)).error, /sendiri/);

  const demoteSelf = await call(`/api/admin/users/${self.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ role: 'teknisi' }),
  });
  assert.equal(demoteSelf.status, 400);

  const deactivated = await call(`/api/admin/users/${riani.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(deactivated.status, 200);
  const deactivatedBody = await json(deactivated);
  assert.equal(deactivatedBody.user.active, false);
  assert.ok(deactivatedBody.revokedSessions >= 1, 'sesi akun nonaktif harus dicabut');

  const afterDeactivate = await fetch(`${pair.petugas}/api/tech/reports`, { headers: { cookie: rianiCookie } });
  assert.equal(afterDeactivate.status, 401, 'sesi akun nonaktif harus langsung ditolak');
  assert.equal((await passwordLogin('rahasia123')).status, 403);

  const reactivated = await call(`/api/admin/users/${riani.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive: true }),
  });
  assert.equal(reactivated.status, 200);
  assert.equal((await json(reactivated)).user.active, true);

  const weakReset = await call(`/api/admin/users/${riani.id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ password: 'baru' }),
  });
  assert.equal(weakReset.status, 400);

  const reset = await call(`/api/admin/users/${riani.id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ password: 'passwordBaru9' }),
  });
  assert.equal(reset.status, 200);

  assert.equal((await passwordLogin('rahasia123')).status, 401, 'password lama harus mati setelah reset');
  assert.equal((await passwordLogin('passwordBaru9')).status, 200, 'password baru harus bisa dipakai login');
});

test('tenggat SLA per urgensi dan eskalasi otomatis laporan terlambat', async () => {
  const meta = await fetch(`${pair.warga}/api/meta`).then(json);
  assert.deepEqual(meta.sla, { Darurat: 4, Sedang: 72, Rendah: 168 });

  const res = await createReport(pair.warga, {
    title: 'Lampu gang padam sejak seminggu',
    category: 'Penerangan',
    urgency: 'Rendah',
  });
  assert.equal(res.status, 201);
  const code = (await res.json()).ticketCode;

  const synced = await waitFor(
    async () => {
      const body = await fetch(`${pair.petugas}/api/admin/reports?q=${encodeURIComponent(code)}`, {
        headers: { cookie: admin.cookie },
      }).then(json);
      return body.reports?.find((row) => row.ticket_code === code) || null;
    },
    { label: 'laporan uji SLA tersinkron ke portal petugas' }
  );

  assert.equal(synced.sla.state, 'aman');
  assert.equal(synced.sla.windowHours, 168);
  const windowHours = (new Date(synced.sla.dueAt) - new Date(synced.created_at)) / 3_600_000;
  assert.equal(Math.round(windowHours), 168, 'tenggat Rendah harus 7 hari dari created_at');

  const verified = await fetch(`${pair.petugas}/api/admin/reports/${synced.id}`, {
    method: 'PATCH',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'diterima' }),
  });
  assert.equal(verified.status, 200);

  const technicians = await fetch(`${pair.petugas}/api/admin/technicians`, {
    headers: { cookie: admin.cookie },
  }).then(json);
  const budi = technicians.technicians.find((row) => row.name === 'Budi Santoso');
  const assigned = await fetch(`${pair.petugas}/api/admin/reports/${synced.id}/assign`, {
    method: 'POST',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ technicianId: budi.id }),
  });
  assert.equal(assigned.status, 200);

  // Tunggu kedua antrean sinkronisasi kosong dulu, supaya mundurnya created_at
  // tidak ditimpa payload lama (sinkronisasi bersifat last-write-wins).
  await waitFor(
    () => {
      for (const file of ['warga.db', 'petugas.db']) {
        const conn = new DatabaseSync(path.join(pair.tmpDir, file));
        const pending = conn.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get().n;
        conn.close();
        if (pending > 0) return false;
      }
      return true;
    },
    { label: 'antrean sinkronisasi kosong' }
  );

  // Mundurkan waktu dibuat 9 hari: lewat tenggat 7 hari untuk urgensi Rendah.
  const lateIso = new Date(Date.now() - 9 * 86_400_000).toISOString();
  for (const file of ['warga.db', 'petugas.db']) {
    const conn = new DatabaseSync(path.join(pair.tmpDir, file));
    conn.prepare('UPDATE reports SET created_at = ? WHERE ticket_code = ?').run(lateIso, code);
    conn.close();
  }

  const escalated = await waitFor(
    async () => {
      const body = await fetch(`${pair.petugas}/api/admin/reports/${synced.id}`, {
        headers: { cookie: admin.cookie },
      }).then(json);
      if (body.report?.sla?.state !== 'terlambat' || !body.report?.escalated_at) return null;
      return body;
    },
    { label: 'eskalasi otomatis laporan terlambat' }
  );

  assert.ok(escalated.report.sla.remainingMs < 0, 'sisa waktu harus negatif saat terlambat');
  assert.ok(
    escalated.timeline.some((item) => item.action === 'Eskalasi otomatis'),
    'timeline harus mencatat eskalasi otomatis sekali saja'
  );
  assert.equal(
    escalated.timeline.filter((item) => item.action === 'Eskalasi otomatis').length,
    1,
    'eskalasi otomatis harus idempoten'
  );

  const overview = await fetch(`${pair.petugas}/api/admin/reports`, { headers: { cookie: admin.cookie } }).then(json);
  assert.ok(overview.sla.terlambat >= 1);
  assert.equal(overview.sla.perluEskalasi, overview.sla.terlambat + overview.sla.mendekati);
  assert.ok(overview.sla.escalations.some((item) => item.ticket_code === code));

  const mine = await fetch(`${pair.petugas}/api/tech/reports`, { headers: { cookie: teknisi.cookie } }).then(json);
  const task = mine.reports.find((row) => row.ticket_code === code);
  assert.ok(task, 'laporan terlambat harus muncul di daftar tugas teknisi');
  assert.equal(task.sla.state, 'terlambat');
  assert.ok(mine.sla.perluEskalasi >= 1);
  assert.equal(typeof mine.sla.kepatuhan, 'number');
});

test('deteksi laporan serupa, dukungan warga, dan penggabungan oleh admin', async () => {
  const callAdmin = (path, options = {}) =>
    fetch(`${pair.petugas}${path}`, {
      ...options,
      headers: { cookie: admin.cookie, 'Content-Type': 'application/json', ...(options.headers || {}) },
    });

  const create = async (overrides) => {
    const res = await createReport(pair.warga, overrides);
    assert.equal(res.status, 201);
    const body = await res.json();
    return body.ticketCode;
  };

  const onPetugas = (code, label) =>
    waitFor(
      async () => {
        const body = await fetch(`${pair.petugas}/api/admin/reports?q=${encodeURIComponent(code)}`, {
          headers: { cookie: admin.cookie },
        }).then(json);
        return body.reports?.find((row) => row.ticket_code === code) || null;
      },
      { label }
    );

  const support = (code, name) =>
    fetch(`${pair.warga}/api/public/reports/${encodeURIComponent(code)}/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(name ? { reporterName: name } : {}),
    });

  const similarFor = (title, category, locationName) =>
    fetch(
      `${pair.warga}/api/public/reports/similar?title=${encodeURIComponent(title)}` +
        `&category=${encodeURIComponent(category)}&locationName=${encodeURIComponent(locationName)}`
    ).then(json);

  const main = await create({
    title: 'Lampu Jalan Mati di Gang Melati',
    locationName: 'Jl. Melati Blok C No. 12',
    category: 'Penerangan',
    urgency: 'Sedang',
  });

  // Kandidat ditawarkan untuk draf dengan judul dan lokasi yang sama.
  const similar = await similarFor('Lampu jalan mati gang melati', 'Penerangan', 'Jl. Melati Blok C No. 12');
  const candidate = similar.candidates.find((row) => row.ticket_code === main);
  assert.ok(candidate, 'laporan yang baru dibuat harus tampil sebagai kandidat serupa');
  assert.ok(candidate.score >= 0.8, `kemiripan harus tinggi, dapat ${candidate.score}`);
  assert.ok(candidate.reasons.includes('Lokasi sama'));
  assert.equal(candidate.support_count, 0);
  assert.ok(similar.candidates.length <= 3, 'kandidat dibatasi agar formulir tidak penuh');

  // Draf yang benar-benar berbeda tidak menawarkan kandidat tersebut.
  const unrelated = await similarFor('Saluran mampet dekat pasar', 'Drainase & Kebersihan', 'Jl. Kenanga Raya');
  assert.ok(!unrelated.candidates.some((row) => row.ticket_code === main));
  assert.ok(unrelated.candidates.every((row) => row.score >= 0.32), 'semua kandidat harus di atas ambang');

  // Dua warga mendukung laporan yang sama.
  const firstSupport = await support(main, 'Warga Satu');
  assert.equal(firstSupport.status, 201);
  assert.equal((await json(firstSupport)).supportCount, 1);
  const secondSupport = await support(main);
  assert.equal(secondSupport.status, 201);
  const secondBody = await json(secondSupport);
  assert.equal(secondBody.supportCount, 2);
  assert.match(secondBody.support.support_id, /^[0-9a-f-]{36}$/);

  const track = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(main)}`).then(json);
  assert.equal(track.report.support_count, 2);

  const feed = await fetch(`${pair.warga}/api/public/reports?limit=50`).then(json);
  assert.equal(feed.reports.find((row) => row.ticket_code === main).support_count, 2);

  // Dukungan hanya diterima di portal warga.
  const wrongPortal = await fetch(`${pair.petugas}/api/public/reports/${encodeURIComponent(main)}/support`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(wrongPortal.status, 404);
  assert.equal((await support('#LPR-2020-999')).status, 404);

  const mainOnPetugas = await onPetugas(main, 'laporan utama tersinkron ke portal petugas');
  await waitFor(
    async () => {
      const body = await callAdmin(`/api/admin/reports/${mainOnPetugas.id}`).then(json);
      return body.report?.support_count === 2;
    },
    { label: 'dukungan tersinkron ke portal petugas' }
  );

  // Laporan duplikat dengan satu dukungan warga.
  const duplicate = await create({
    title: 'Lampu Gang Melati Padam',
    locationName: 'Jl. Melati Blok C',
    category: 'Penerangan',
  });
  assert.equal((await json(await support(duplicate, 'Warga Dua'))).supportCount, 1);

  const duplicateOnPetugas = await onPetugas(duplicate, 'laporan duplikat tersinkron ke portal petugas');
  await waitFor(
    async () => {
      const body = await callAdmin(`/api/admin/reports/${duplicateOnPetugas.id}`).then(json);
      return body.report?.support_count === 1;
    },
    { label: 'dukungan laporan duplikat tersinkron' }
  );

  const candidates = await callAdmin(`/api/admin/reports/${duplicateOnPetugas.id}/duplicates`).then(json);
  assert.ok(
    candidates.candidates.some((row) => row.ticket_code === main),
    'laporan utama harus muncul sebagai kandidat untuk admin'
  );

  // Penggabungan: dukungan pindah, tiket duplikat ditutup dan bertaut ke tiket utama.
  const merged = await callAdmin(`/api/admin/reports/${mainOnPetugas.id}/merge`, {
    method: 'POST',
    body: JSON.stringify({ duplicateId: duplicateOnPetugas.id }),
  });
  assert.equal(merged.status, 200);
  const mergedBody = await json(merged);
  assert.equal(mergedBody.report.support_count, 3);
  assert.equal(mergedBody.movedSupports, 1);
  assert.equal(mergedBody.merged.status, 'ditolak');
  assert.equal(mergedBody.merged.merged_into, main);
  assert.ok(mergedBody.merged.rejection_reason.includes(main));
  assert.equal(mergedBody.merged.support_count, 0);

  // Penggabungan ganda dan ke diri sendiri ditolak.
  const again = await callAdmin(`/api/admin/reports/${mainOnPetugas.id}/merge`, {
    method: 'POST',
    body: JSON.stringify({ duplicateId: duplicateOnPetugas.id }),
  });
  assert.equal(again.status, 400);

  const selfMerge = await callAdmin(`/api/admin/reports/${mainOnPetugas.id}/merge`, {
    method: 'POST',
    body: JSON.stringify({ duplicateId: mainOnPetugas.id }),
  });
  assert.equal(selfMerge.status, 400);

  const unknownDuplicate = await callAdmin(`/api/admin/reports/${mainOnPetugas.id}/merge`, {
    method: 'POST',
    body: JSON.stringify({ duplicateId: 999_999 }),
  });
  assert.equal(unknownDuplicate.status, 400);

  const forbidden = await fetch(`${pair.petugas}/api/admin/reports/${mainOnPetugas.id}/merge`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ duplicateId: duplicateOnPetugas.id }),
  });
  assert.equal(forbidden.status, 403);

  // Portal warga menerima hasil penggabungan dan dukungan yang berpindah.
  await waitFor(
    async () => {
      const body = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(duplicate)}`).then(json);
      return body.report?.status === 'ditolak' && body.report?.merged_into === main;
    },
    { label: 'penggabungan tersinkron ke portal warga' }
  );

  const moved = await waitFor(
    async () => {
      const body = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(main)}`).then(json);
      return body.report?.support_count === 3 ? body : null;
    },
    { label: 'dukungan berpindah ke laporan utama di portal warga' }
  );
  assert.equal(moved.report.support_count, 3);

  const mergedTrack = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(duplicate)}`).then(json);
  assert.equal(mergedTrack.report.support_count, 0);
  assert.equal(mergedTrack.report.status, 'ditolak');

  // Tiket yang sudah digabungkan tidak bisa didukung lagi dan tidak ditawarkan.
  assert.equal((await support(duplicate, 'Warga Telat')).status, 400);
  const afterMerge = await similarFor('Lampu gang melati padam', 'Penerangan', 'Jl. Melati Blok C');
  assert.ok(!afterMerge.candidates.some((row) => row.ticket_code === duplicate));
});
