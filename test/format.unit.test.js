// Validasi form warga dipakai dua komponen (ReportNew dan QuickReportForm).
// Test ini menjaga aturan yang sudah disepakati: nomor hanya digit, dan urgensi
// selalu berupa salah satu dari tiga pilihan berdampak.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHONE_DIGITS_MAX,
  URGENCIES,
  URGENCY_OPTIONS,
  phoneDigitsError,
  sanitizePhoneDigits,
} from '../shared/lib/format.js';
import { distanceMeters, findDuplicates } from '../server/duplicates.js';

test('sanitizePhoneDigits hanya menyisakan digit dan membatasi panjang', () => {
  assert.equal(sanitizePhoneDigits('0812-3456-7890'), '081234567890');
  assert.equal(sanitizePhoneDigits(' +62 812 abcd 3456 '), '628123456');
  assert.equal(sanitizePhoneDigits('x'), '');
  assert.equal(sanitizePhoneDigits('1'.repeat(40)).length, PHONE_DIGITS_MAX);
});

test('phoneDigitsError menolak kosong dan terlalu pendek, menerima nomor wajar', () => {
  assert.match(phoneDigitsError(''), /wajib diisi/i);
  assert.match(phoneDigitsError('0812'), /minimal/i);
  assert.equal(phoneDigitsError('081234567890'), '');
  assert.equal(phoneDigitsError('0812-3456-7890'), '');
});

test('URGENCIES diturunkan dari URGENCY_OPTIONS agar filter dan form tidak berbeda', () => {
  assert.deepEqual(URGENCIES, URGENCY_OPTIONS.map((option) => option.value));
  assert.deepEqual(URGENCIES, ['Rendah', 'Sedang', 'Darurat']);
});

test('distanceMeters menghitung jarak dua titik dan menolak koordinat kosong', () => {
  const a = { lat: -6.2, lng: 106.816666 };
  const b = { lat: -6.2009, lng: 106.816666 };
  const meters = distanceMeters(a, b);
  assert.ok(meters > 90 && meters < 110, `jarak tidak wajar: ${meters}`);
  assert.equal(distanceMeters({ lat: null, lng: null }, b), null);
  assert.equal(distanceMeters(a, { lat: -6.2 }), null);
});

test('findDuplicates menyaring kandidat di luar radius dan menyertakan jarak', () => {
  const draft = {
    title: 'Lampu jalan mati di Gang Melati',
    category: 'Penerangan',
    locationName: 'Gang Melati',
    lat: -6.2,
    lng: 106.816666,
  };
  const dekat = {
    id: 1,
    ticket_code: '#LPR-2026-001',
    title: 'Lampu penerangan padam',
    category: 'Penerangan',
    location_name: 'Gang Melati RT 04',
    status: 'diterima',
    created_at: new Date().toISOString(),
    lat: -6.2002,
    lng: 106.816666,
    support_count: 2,
  };
  const jauh = {
    ...dekat,
    id: 2,
    ticket_code: '#LPR-2026-002',
    lat: -6.31,
    lng: 106.816666,
  };

  const hasil = findDuplicates(draft, [dekat, jauh]);
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].report.ticket_code, '#LPR-2026-001');
  assert.ok(hasil[0].distanceMeters > 0 && hasil[0].distanceMeters < 60);
});
