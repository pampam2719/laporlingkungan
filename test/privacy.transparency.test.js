// Test akuntabilitas publik: data pribadi tidak bocor, ringkasan transparansi
// konsisten, dan penilaian warga hanya berlaku untuk laporan yang sudah selesai.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createReport, json, startPair } from './support/harness.js';

let pair;

before(async () => {
  pair = await startPair();
});

after(async () => {
  await pair?.stop();
});

test('feed dan pelacakan publik tidak membocorkan nomor telepon', async () => {
  const feed = await fetch(`${pair.warga}/api/public/reports?limit=50`).then(json);
  assert.ok(feed.reports.length > 0, 'data demo harus tampil di feed');
  for (const report of feed.reports) {
    assert.equal('reporter_phone' in report, false, 'nomor pelapor tidak boleh tampil di feed publik');
    assert.equal('technician_phone' in report, false, 'nomor teknisi tidak boleh tampil di feed publik');
  }

  const created = await createReport(pair.warga, { reporterName: 'Siti Rahmawati' });
  assert.equal(created.status, 201);
  const body = await json(created);

  const track = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(body.ticketCode)}`).then(json);
  assert.equal('reporter_phone' in track.report, false);
  assert.equal('technician_phone' in track.report, false);
  assert.equal(track.report.reporter_name, 'Warga Anonim', 'nama pelapor default tersembunyi');
});

test('ringkasan transparansi publik konsisten dan berisi enam bulan', async () => {
  const data = await fetch(`${pair.warga}/api/public/transparency`).then(json);

  assert.equal(typeof data.stats.total, 'number');
  assert.equal(data.sla.selesaiTepat + data.sla.selesaiTerlambat, data.stats.selesai);
  assert.equal(data.monthly.length, 6);
  for (const row of data.monthly) {
    assert.match(row.month, /^\d{4}-\d{2}$/);
    assert.equal(typeof row.total, 'number');
  }
  assert.equal(data.byCategory.length, 4);
  assert.equal(
    data.byCategory.reduce((sum, row) => sum + row.total, 0),
    data.stats.total,
    'total per kategori harus sama dengan total laporan'
  );
  assert.ok(data.kepatuhan === null || (data.kepatuhan >= 0 && data.kepatuhan <= 100));
  assert.ok(Array.isArray(data.terlambat));
  assert.ok('verifikasiMenit' in data.median && 'perbaikanMenit' in data.median);
});

test('penilaian warga hanya untuk laporan selesai dan tampil di halaman bukti', async () => {
  const done = await fetch(`${pair.warga}/api/public/reports?status=selesai&limit=5`).then(json);
  assert.ok(done.reports.length > 0, 'data demo harus punya laporan selesai');
  const target = done.reports[0];
  const ratingUrl = `${pair.warga}/api/public/reports/${encodeURIComponent(target.ticket_code)}/rating`;

  const rated = await fetch(ratingUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ score: 5, comment: 'Cepat dan rapi' }),
  });
  assert.equal(rated.status, 201);
  assert.equal((await json(rated)).rating.score, 5);

  const track = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(target.ticket_code)}`).then(json);
  assert.equal(track.rating.score, 5);
  assert.equal(track.rating.comment, 'Cepat dan rapi');
  assert.ok(
    track.timeline.some((item) => item.action === 'Penilaian warga'),
    'penilaian harus tercatat di timeline'
  );

  const summary = await fetch(`${pair.warga}/api/public/transparency`).then(json);
  assert.ok(summary.rating.count >= 1);
  assert.ok(summary.rating.average >= 1 && summary.rating.average <= 5);

  const invalidScore = await fetch(ratingUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ score: 9 }),
  });
  assert.equal(invalidScore.status, 400);

  const pending = await createReport(pair.warga, { title: 'Baliho roboh menutup trotoar' });
  const pendingBody = await json(pending);
  const tooEarly = await fetch(
    `${pair.warga}/api/public/reports/${encodeURIComponent(pendingBody.ticketCode)}/rating`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score: 4 }),
    }
  );
  assert.equal(tooEarly.status, 400);
  assert.match((await json(tooEarly)).error, /selesai/);
});

test('laporan terkunci tidak tampil di feed dan terbuka dengan PIN', async () => {
  const created = await createReport(pair.warga, {
    title: 'Pungli di pos keamanan kota',
    is_private: 'true',
    accessPin: '1234',
  });
  assert.equal(created.status, 201);
  const body = await json(created);

  const feed = await fetch(`${pair.warga}/api/public/reports?limit=50`).then(json);
  assert.equal(feed.reports.some((row) => row.ticket_code === body.ticketCode), false);

  const locked = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(body.ticketCode)}`).then(json);
  assert.equal(locked.locked, true);
  assert.equal('title' in locked.report, false);

  const wrong = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(body.ticketCode)}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '9999' }),
  });
  assert.equal(wrong.status, 403);

  const opened = await fetch(`${pair.warga}/api/public/track/${encodeURIComponent(body.ticketCode)}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '1234' }),
  }).then(json);
  assert.equal(opened.report.ticket_code, body.ticketCode);
  assert.ok(Array.isArray(opened.timeline));

  const invalidKind = await createReport(pair.warga, { kind: 'aspirasi' });
  assert.equal(invalidKind.status, 400);

  // Regresi: respons POST /api/reports tidak boleh membocorkan hash PIN atau nomor telepon.
  assert.equal('access_pin_hash' in body.report, false, 'access_pin_hash tidak boleh dikembalikan ke klien');
  assert.equal('reporter_phone' in body.report, false, 'reporter_phone tidak boleh dikembalikan ke klien');

  // Regresi: pencarian laporan serupa tidak boleh membocorkan laporan rahasia.
  const similar = await fetch(
    `${pair.warga}/api/public/reports/similar?title=${encodeURIComponent('Pungli di pos keamanan kota')}`
  ).then(json);
  assert.equal(similar.candidates.some((row) => row.ticket_code === body.ticketCode), false);

  // Regresi: laporan rahasia tidak boleh didukung secara publik atau dinilai tanpa PIN.
  const supportPrivate = await fetch(`${pair.warga}/api/public/reports/${encodeURIComponent(body.ticketCode)}/support`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(supportPrivate.status, 403);

  const ratePrivate = await fetch(`${pair.warga}/api/public/reports/${encodeURIComponent(body.ticketCode)}/rating`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ score: 5 }),
  });
  assert.equal(ratePrivate.status, 403);
});

test('feed publik menghormati flag anonim dan merapikan nama dengan tanda kurung', async () => {
  const anon = await createReport(pair.warga, {
    title: 'Tiang listrik miring di taman kota',
    reporterName: 'Andi Wijaya',
    anonymous: '1',
  });
  assert.equal(anon.status, 201);
  const anonBody = await json(anon);

  const named = await createReport(pair.warga, {
    title: 'Trotoar rusak dekat halte selatan',
    reporterName: 'Dimas (Karang Taruna)',
    anonymous: '0',
  });
  assert.equal(named.status, 201);
  const namedBody = await json(named);

  const feed = await fetch(`${pair.warga}/api/public/reports?limit=50`).then(json);
  const anonRow = feed.reports.find((row) => row.ticket_code === anonBody.ticketCode);
  const namedRow = feed.reports.find((row) => row.ticket_code === namedBody.ticketCode);

  assert.equal(anonRow.anonymous, true);
  assert.equal(anonRow.reporter_name, 'Warga Anonim');
  assert.equal(namedRow.anonymous, false);
  assert.equal(namedRow.reporter_name, 'Dimas');
});

test('upload palsu yang bukan gambar valid ditolak server', async () => {
  const form = new FormData();
  form.append('title', 'Uji upload file palsu berbahaya');
  form.append('category', 'Penerangan');
  form.append('locationName', 'Jl. Pengujian No. 1');
  form.append('urgency', 'Sedang');
  form.append('photo', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.png');

  const res = await fetch(`${pair.warga}/api/reports`, { method: 'POST', body: form });
  assert.equal(res.status, 400);
  assert.match((await json(res)).error, /valid/);
});
