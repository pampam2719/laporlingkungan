// Test ambang SLA pada level modul: mengunci batas peringatan 25% (dibatasi 6 jam),
// batas tenggat, dan kepatuhan saat laporan selesai lewat tenggat. Test kontrak API
// hanya membuktikan keadaan 'aman' dan 'terlambat', sehingga ambang batas ini rawan
// bergeser tanpa ketahuan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SLA_HOURS, slaFor, slaWindowMs, summarizeSla } from '../server/sla.js';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-05-01T00:00:00.000Z');

// Peringatan = min(25% jendela, 6 jam).
const WARNING = {
  Darurat: HOUR, // 25% dari 4 jam = 1 jam (di bawah batas 6 jam)
  Sedang: 6 * HOUR, // 25% dari 72 jam = 18 jam, dipotong jadi 6 jam
  Rendah: 6 * HOUR, // 25% dari 168 jam = 42 jam, dipotong jadi 6 jam
};

function createdAgo(ms, overrides = {}) {
  return {
    id: 1,
    ticket_code: '#LPR-2026-001',
    title: 'Lampu taman padam',
    urgency: 'Sedang',
    status: 'menunggu',
    created_at: new Date(NOW - ms).toISOString(),
    ...overrides,
  };
}

function sisa(urgency, remainingMs) {
  return slaFor(createdAgo(slaWindowMs(urgency) - remainingMs, { urgency }), NOW);
}

test('state "mendekati" muncul tepat di bawah batas peringatan', () => {
  for (const urgency of ['Darurat', 'Sedang', 'Rendah']) {
    // Satu milidetik sebelum jendela peringatan: masih aman.
    const aman = sisa(urgency, WARNING[urgency] + 1);
    assert.equal(aman.state, 'aman', `${urgency}: sisa ${WARNING[urgency] + 1} ms harus aman`);
    assert.equal(aman.remainingMs, WARNING[urgency] + 1);

    // Tepat di batas peringatan: sudah mendekati (batasnya inklusif).
    const mendekati = sisa(urgency, WARNING[urgency]);
    assert.equal(mendekati.state, 'mendekati', `${urgency}: sisa ${WARNING[urgency]} ms harus mendekati`);
  }
});

test('batas peringatan 25% dipotong maksimal 6 jam untuk urgensi panjang', () => {
  assert.equal(SLA_HOURS.Rendah, 168);
  // 25% dari 168 jam adalah 42 jam. Dengan batas 6 jam, sisa 24 jam masih aman.
  assert.equal(sisa('Rendah', 24 * HOUR).state, 'aman', 'Rendah dengan sisa 24 jam belum boleh mendekati');
  assert.equal(sisa('Rendah', 7 * HOUR).state, 'aman', 'Rendah dengan sisa 7 jam belum boleh mendekati');
  assert.equal(sisa('Rendah', 6 * HOUR).state, 'mendekati');
  // Sedang: 25% dari 72 jam (18 jam) juga dipotong menjadi 6 jam.
  assert.equal(sisa('Sedang', 7 * HOUR).state, 'aman', 'Sedang dengan sisa 7 jam belum boleh mendekati');
  assert.equal(sisa('Sedang', 6 * HOUR).state, 'mendekati');
  // Darurat: 25% dari 4 jam = 1 jam, di bawah batas, jadi batas 6 jam tidak berlaku.
  assert.equal(sisa('Darurat', 2 * HOUR).state, 'aman');
  assert.equal(sisa('Darurat', HOUR).state, 'mendekati');
});

test('state "terlambat" muncul tepat setelah tenggat', () => {
  for (const urgency of ['Darurat', 'Sedang', 'Rendah']) {
    const lewat = slaFor(createdAgo(slaWindowMs(urgency) + 1, { urgency }), NOW);
    assert.equal(lewat.state, 'terlambat', `${urgency}: 1 ms lewat tenggat harus terlambat`);
    assert.equal(lewat.remainingMs, -1);

    // Tepat pada tenggat belum terlambat, tetapi sudah berada di jendela peringatan.
    const tepat = slaFor(createdAgo(slaWindowMs(urgency), { urgency }), NOW);
    assert.equal(tepat.state, 'mendekati', `${urgency}: tepat di tenggat belum terlambat`);
    assert.equal(tepat.remainingMs, 0);
  }
});

test('laporan selesai lewat tenggat berstatus "selesai-terlambat"', () => {
  const dueMs = (report) => new Date(report.created_at).getTime() + slaWindowMs(report.urgency);

  const base = createdAgo(0, { status: 'selesai' });
  const devido = dueMs(base);

  const lewatSedikit = slaFor({ ...base, completed_at: new Date(devido + 1).toISOString() }, NOW);
  assert.equal(lewatSedikit.state, 'selesai-terlambat', '1 ms lewat tenggat sudah dihitung terlambat');
  assert.equal(lewatSedikit.remainingMs, -1);

  const lewatJauh = slaFor({ ...base, completed_at: new Date(devido + 5 * HOUR).toISOString() }, NOW);
  assert.equal(lewatJauh.state, 'selesai-terlambat');

  // Tepat pada tenggat masih dihitung tepat waktu.
  const tepat = slaFor({ ...base, completed_at: new Date(devido).toISOString() }, NOW);
  assert.equal(tepat.state, 'selesai-tepat');
  assert.equal(tepat.remainingMs, 0);

  const cepat = slaFor({ ...base, completed_at: new Date(devido - 1).toISOString() }, NOW);
  assert.equal(cepat.state, 'selesai-tepat');
  assert.equal(cepat.remainingMs, 1);

  // Tanpa completed_at, waktu selesai diambil dari updated_at.
  const dariUpdate = slaFor({ ...base, updated_at: new Date(devido + 2 * HOUR).toISOString() }, NOW);
  assert.equal(dariUpdate.state, 'selesai-terlambat');

  // Laporan ditolak tidak dihitung sebagai pelanggaran, walau sudah lewat tenggat.
  const ditolak = slaFor(createdAgo(slaWindowMs('Sedang') + HOUR, { status: 'ditolak' }), NOW);
  assert.equal(ditolak.state, 'ditolak');
});

test('kepatuhan dan daftar eskalasi dihitung dari state SLA tiap laporan', () => {
  const now = NOW;
  const laporan = [
    createdAgo(HOUR, { id: 1, status: 'menunggu' }), // aman
    createdAgo(slaWindowMs('Darurat') - 30 * 60_000, { id: 2, urgency: 'Darurat' }), // mendekati
    createdAgo(8 * 86_400_000, { id: 3, urgency: 'Rendah' }), // terlambat
    createdAgo(10 * HOUR, { id: 4, status: 'selesai', completed_at: new Date(now - 9 * HOUR).toISOString() }), // selesai-tepat
    createdAgo(20 * HOUR, { id: 5, status: 'selesai', completed_at: new Date(now - 3 * HOUR).toISOString() }), // selesai-tepat
    createdAgo(100 * HOUR, { id: 6, status: 'selesai', completed_at: new Date(now - 9 * HOUR).toISOString() }), // selesai-terlambat
    createdAgo(30 * HOUR, { id: 7, status: 'ditolak' }), // ditolak
  ];

  const ringkasan = summarizeSla(laporan, { now });

  assert.equal(ringkasan.aman, 1);
  assert.equal(ringkasan.mendekati, 1);
  assert.equal(ringkasan.terlambat, 1);
  assert.equal(ringkasan.selesaiTepat, 2);
  assert.equal(ringkasan.selesaiTerlambat, 1);
  assert.equal(ringkasan.ditolak, 1);
  assert.equal(ringkasan.aktif, 3, 'aktif = aman + mendekati + terlambat');
  assert.equal(ringkasan.perluEskalasi, 2, 'perluEskalasi = mendekati + terlambat');
  assert.equal(ringkasan.kepatuhan, 67, '2 dari 3 laporan selesai tepat waktu = 67%');
  assert.deepEqual(
    ringkasan.escalations.map((item) => item.id),
    [3, 2],
    'daftar eskalasi diurutkan dari tenggat paling awal'
  );

  // Tanpa laporan selesai, kepatuhan tidak bisa dihitung.
  assert.equal(summarizeSla([createdAgo(HOUR)], { now }).kepatuhan, null);

  // Semua selesai terlambat: kepatuhan 0, bukan null.
  const semuaTelat = summarizeSla(
    [
      createdAgo(100 * HOUR, { id: 8, status: 'selesai', completed_at: new Date(now).toISOString() }),
      createdAgo(100 * HOUR, { id: 9, status: 'selesai', completed_at: new Date(now).toISOString() }),
    ],
    { now }
  );
  assert.equal(semuaTelat.kepatuhan, 0);
});
