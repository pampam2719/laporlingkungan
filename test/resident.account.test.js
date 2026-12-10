// Akun warga kota: syarat laporan privat, validasi pendaftaran, dan isolasi
// data antar akun (satu akun tidak boleh melihat laporan privat akun lain).
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createReport, json, registerResident, startPair } from './support/harness.js';

let pair;

before(async () => {
  pair = await startPair();
});

after(async () => {
  await pair?.stop();
});

const NIK_A = '3171232304450001';
const NIK_B = '3171234504450002';
const EMAIL_LOGIN = (payload) =>
  fetch(`${pair.warga}/api/resident/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

test('pendaftaran menolak NIK tidak sah, kata sandi pendek, dan NIK ganda', async () => {
  const badNik = await registerResident(pair.warga, { nik: '123' });
  assert.equal(badNik.res.status, 400);
  assert.match(badNik.body.error, /16 digit/i);

  const weak = await registerResident(pair.warga, { nik: NIK_A, password: 'pendek' });
  assert.equal(weak.res.status, 400);
  assert.match(weak.body.error, /minimal 8/i);

  const ok = await registerResident(pair.warga, { nik: NIK_A });
  assert.equal(ok.res.status, 201);
  assert.equal(ok.body.resident.nikMasked, '3171••••••0001');
  assert.equal('nik' in ok.body.resident, false, 'NIK lengkap tidak boleh dikirim ke browser');

  const duplicate = await registerResident(pair.warga, { nik: NIK_A });
  assert.equal(duplicate.res.status, 409);
  assert.match(duplicate.body.error, /sudah terdaftar/i);
});

test('masuk memakai NIK atau nomor WhatsApp, dan sesi membuka data akun', async () => {
  const wrong = await EMAIL_LOGIN({ nik: NIK_A, password: 'salah-sekali' });
  assert.equal(wrong.status, 401);

  const login = await EMAIL_LOGIN({ nik: NIK_A, password: 'rahasia123' });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(';')[0];

  const guest = await fetch(`${pair.warga}/api/resident/me`).then(json);
  assert.equal(guest.resident, null, 'tanpa sesi tidak ada akun yang terbuka');

  const me = await fetch(`${pair.warga}/api/resident/me`, { headers: { cookie } }).then(json);
  assert.equal(me.resident.name, 'Warga Terdaftar Uji');
  assert.equal(me.resident.phone, '081200001111');

  const byPhone = await EMAIL_LOGIN({ nik: '081200001111', password: 'rahasia123' });
  assert.equal(byPhone.status, 200);
});

test('laporan privat hanya untuk akun terdaftar dan hanya terlihat pemiliknya', async () => {
  const guestAttempt = await createReport(pair.warga, {
    title: 'Dugaan pungli di RT 05',
    is_private: 'true',
    accessPin: '4321',
  });
  assert.equal(guestAttempt.status, 403);
  assert.match((await json(guestAttempt)).error, /warga kota/i);

  const owner = await registerResident(pair.warga, {
    name: 'Budi Santoso',
    nik: NIK_B,
    phone: '081200002222',
  });
  assert.equal(owner.res.status, 201);

  const created = await createReport(
    pair.warga,
    { title: 'Dugaan pungli di RT 05', is_private: 'true', accessPin: '4321' },
    { headers: owner.headers }
  );
  assert.equal(created.status, 201);
  const body = await json(created);
  assert.equal(body.report.is_private, true);
  assert.equal('resident_id' in body.report, false, 'id akun tidak ikut keluar ke klien');

  const mine = await fetch(`${pair.warga}/api/resident/reports`, { headers: owner.headers }).then(json);
  assert.equal(mine.reports.length, 1);
  assert.equal(mine.reports[0].ticket_code, body.ticketCode);
  assert.equal(mine.reports[0].title, 'Dugaan pungli di RT 05');

  const other = await EMAIL_LOGIN({ nik: NIK_A, password: 'rahasia123' });
  const otherCookie = other.headers.getSetCookie()[0].split(';')[0];
  const otherReports = await fetch(`${pair.warga}/api/resident/reports`, {
    headers: { cookie: otherCookie },
  }).then(json);
  assert.equal(otherReports.reports.length, 0, 'akun lain tidak boleh melihat laporan privat ini');

  // Laporan biasa tetap bisa dikirim tanpa akun.
  const normal = await createReport(pair.warga, { title: 'Lampu taman redup' });
  assert.equal(normal.status, 201);
});
