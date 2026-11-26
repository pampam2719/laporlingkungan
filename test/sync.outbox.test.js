// Test sinkronisasi dua database: setiap perubahan di satu portal harus
// tercermin di portal pasangan lewat antrean sync_outbox.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createReport, json, login, pngBlob, startPair, waitFor } from './support/harness.js';

let pair;
let admin;
let teknisi;
let ticketCode;

before(async () => {
  pair = await startPair();
  admin = await login(pair.petugas, 'admin');
  teknisi = await login(pair.petugas, 'teknisi');
});

after(async () => {
  await pair?.stop();
});

async function track(base, code) {
  const res = await fetch(`${base}/api/public/track/${encodeURIComponent(code)}`);
  if (res.status === 404) return null;
  assert.equal(res.status, 200, `pelacakan tiket di ${base} gagal`);
  return res.json();
}

async function findAdminReport(code) {
  return waitFor(
    async () => {
      const res = await fetch(`${pair.petugas}/api/admin/reports?q=${encodeURIComponent(code)}`, {
        headers: { cookie: admin.cookie },
      });
      const body = await json(res);
      return body.reports?.find((row) => row.ticket_code === code) || null;
    },
    { label: `laporan ${code} tersalin ke portal petugas` }
  );
}

test('laporan dari portal warga tersalin ke database petugas', async () => {
  const res = await createReport(pair.warga, {
    title: 'Drainase mampet di RT 02',
    category: 'Drainase & Kebersihan',
    locationName: 'Gang Anggrek RT 02',
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  ticketCode = body.ticketCode;

  const synced = await waitFor(
    async () => {
      const data = await track(pair.petugas, ticketCode);
      return data?.report?.status === 'menunggu' ? data : null;
    },
    { label: 'salinan laporan di database petugas' }
  );

  assert.equal(synced.report.title, 'Drainase mampet di RT 02');
  assert.equal(synced.report.category, 'Drainase & Kebersihan');
  assert.equal(synced.report.location_name, 'Gang Anggrek RT 02');
  assert.equal(synced.report.photo_before, body.report.photo_before);
  assert.equal(synced.timeline.length, 1, 'timeline awal ikut tersinkron');
});

test('perubahan status di portal petugas kembali ke database warga', async () => {
  const report = await findAdminReport(ticketCode);

  const patched = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'PATCH',
    headers: { cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'diterima' }),
  });
  assert.equal(patched.status, 200);

  const warga = await waitFor(
    async () => {
      const data = await track(pair.warga, ticketCode);
      return data?.report?.status === 'diterima' ? data : null;
    },
    { label: 'status "diterima" tersinkron ke warga' }
  );

  assert.ok(warga.report.verified_at, 'waktu verifikasi harus ikut tersinkron');
  assert.equal(warga.timeline.at(-1).status_to, 'diterima');
});

test('penugasan dan penyelesaian teknisi ikut tersinkron ke warga', async () => {
  const report = await findAdminReport(ticketCode);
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

  const assignedOnWarga = await waitFor(
    async () => {
      const data = await track(pair.warga, ticketCode);
      return data?.report?.assigned_to === budi.id ? data : null;
    },
    { label: 'penugasan teknisi tersinkron ke warga' }
  );
  assert.equal(assignedOnWarga.report.technician_name, budi.name);

  const started = await fetch(`${pair.petugas}/api/tech/reports/${report.id}/start`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie },
  });
  assert.equal(started.status, 200);

  const form = new FormData();
  form.append('note', 'Saluran dibersihkan dan air kembali mengalir.');
  form.append('photo', pngBlob(), 'sesudah.png');
  const completed = await fetch(`${pair.petugas}/api/tech/reports/${report.id}/complete`, {
    method: 'POST',
    headers: { cookie: teknisi.cookie },
    body: form,
  });
  assert.equal(completed.status, 200);
  const photoAfter = (await json(completed)).report.photo_after;

  const finishedOnWarga = await waitFor(
    async () => {
      const data = await track(pair.warga, ticketCode);
      return data?.report?.status === 'selesai' ? data : null;
    },
    { label: 'status "selesai" tersinkron ke warga' }
  );
  assert.equal(finishedOnWarga.report.photo_after, photoAfter);
  assert.equal(finishedOnWarga.report.technician_note, 'Saluran dibersihkan dan air kembali mengalir.');
  assert.ok(finishedOnWarga.timeline.length >= 4, 'seluruh riwayat tindakan ikut tersinkron');
});

test('statistik kedua portal identik setelah sinkronisasi', async () => {
  await waitFor(
    async () => {
      const [warga, petugas] = await Promise.all([
        fetch(`${pair.warga}/api/public/stats`).then(json),
        fetch(`${pair.petugas}/api/public/stats`).then(json),
      ]);
      return JSON.stringify(warga) === JSON.stringify(petugas);
    },
    { label: 'statistik dua portal sama' }
  );
});

test('hapus di portal petugas ikut menghapus data di portal warga', async () => {
  const report = await findAdminReport(ticketCode);

  const deleted = await fetch(`${pair.petugas}/api/admin/reports/${report.id}`, {
    method: 'DELETE',
    headers: { cookie: admin.cookie },
  });
  assert.equal(deleted.status, 200);

  await waitFor(async () => (await track(pair.warga, ticketCode)) === null, {
    label: 'laporan hilang dari portal warga',
  });
  assert.equal(await track(pair.petugas, ticketCode), null);

  await waitFor(
    async () => {
      const res = await fetch(`${pair.petugas}/api/metrics`, {
        headers: { cookie: admin.cookie },
      }).then(json);
      return res.sync.queueDepth === 0;
    },
    { label: 'antrean sinkronisasi terkuras' }
  );

  const [wargaStats, petugasStats] = await Promise.all([
    fetch(`${pair.warga}/api/public/stats`).then(json),
    fetch(`${pair.petugas}/api/public/stats`).then(json),
  ]);
  assert.deepEqual(wargaStats, petugasStats);
});

test('endpoint sinkronisasi menolak token salah dan payload tidak dikenal', async () => {
  const badToken = await fetch(`${pair.warga}/internal/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-token': 'token-palsu' },
    body: JSON.stringify({ event: 'report:created', payload: {} }),
  });
  assert.equal(badToken.status, 403);

  const unknownEvent = await fetch(`${pair.warga}/internal/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-token': pair.syncToken },
    body: JSON.stringify({ event: 'report:unknown', payload: {} }),
  });
  assert.equal(unknownEvent.status, 400);

  const badPayload = await fetch(`${pair.warga}/internal/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-token': pair.syncToken },
    body: JSON.stringify({ event: 'report:changed', payload: {} }),
  });
  assert.equal(badPayload.status, 400);
});
