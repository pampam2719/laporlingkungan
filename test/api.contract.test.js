// Test kontrak API: memastikan bentuk respons, aturan validasi, dan hak akses
// tetap seperti yang dipakai antarmuka warga/petugas.
import assert from 'node:assert/strict';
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
