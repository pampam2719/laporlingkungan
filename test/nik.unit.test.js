// NIK dipakai di dua tempat: form warga dan validasi server. Test ini mengunci
// aturan resminya (16 digit, kode wilayah, tanggal lahir, tidak semua digit sama).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NIK_LENGTH, maskNik, nikError, parseNik, sanitizeNik } from '../shared/lib/nik.js';

test('sanitizeNik membuang non-digit dan membatasi 16 digit', () => {
  assert.equal(sanitizeNik('3171-2345-6789-0001'), '3171234567890001');
  assert.equal(sanitizeNik('abc'), '');
  assert.equal(sanitizeNik('1'.repeat(25)).length, NIK_LENGTH);
});

test('NIK sah 16 digit dengan kode provinsi dan tanggal lahir valid', () => {
  assert.equal(nikError('3171232304450001'), '');
  const parsed = parseNik('3171232304450001');
  assert.equal(parsed.province, '31');
  assert.equal(parsed.female, false);
  assert.equal(parsed.birthDate, '23-04-1945');
});

test('NIK perempuan memakai tanggal lahir + 40', () => {
  const parsed = parseNik('3171234504450002');
  assert.equal(parsed.female, true);
  assert.equal(parsed.birthDate, '05-04-1945');
});

test('NIK ditolak bila panjang salah, ada huruf, atau semua digit sama', () => {
  assert.match(nikError(''), /wajib diisi/i);
  assert.match(nikError('317123456789'), /16 digit/i);
  assert.match(nikError('31712345678900ab'), /angka/i);
  assert.match(nikError('1111111111111111'), /semua digit sama/i);
});

test('NIK ditolak bila kode wilayah atau tanggal lahir tidak masuk akal', () => {
  assert.match(nikError('9911234567890001'), /kode wilayah/i);
  assert.match(nikError('3171324567890001'), /tanggal lahir/i);
  assert.match(nikError('3171004567890001'), /tanggal lahir/i);
});

test('maskNik hanya menyisakan 4 digit awal dan akhir', () => {
  assert.equal(maskNik('3171234567890001'), '3171••••••0001');
  assert.equal(maskNik(''), null);
});
