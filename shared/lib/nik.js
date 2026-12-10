// Validasi NIK (Nomor Induk Kependudukan) sesuai struktur resmi 16 digit:
//
//   1-2   kode provinsi
//   3-4   kode kabupaten/kota
//   5-6   kode kecamatan
//   7-8   tanggal lahir (ditambah 40 untuk perempuan)
//   9-10  bulan lahir
//   11-12 tahun lahir (2 digit)
//   13-16 nomor urut penerbitan
//
// Dipakai di form warga dan di server, supaya aturan pengisiannya tidak
// berbeda antara yang dilihat pelapor dan yang diterima API.
export const NIK_LENGTH = 16;

// Kode provinsi yang dipakai Indonesia (11 s.d. 94).
const PROVINCE_CODES = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '31', '32', '33', '34', '35', '36',
  '51', '52', '53',
  '61', '62', '63', '64', '65',
  '71', '72', '73', '74', '75', '76',
  '81', '82',
  '91', '92', '93', '94',
]);

export function sanitizeNik(value) {
  return String(value ?? '').replace(/[^0-9]/g, '').slice(0, NIK_LENGTH);
}

// Pisahkan NIK menjadi bagian-bagiannya; null bila strukturnya tidak sah.
export function parseNik(value) {
  const nik = sanitizeNik(value);
  if (nik.length !== NIK_LENGTH) return null;

  const province = nik.slice(0, 2);
  const regency = nik.slice(2, 4);
  const district = nik.slice(4, 6);
  const rawDay = Number(nik.slice(6, 8));
  const month = Number(nik.slice(8, 10));
  const shortYear = Number(nik.slice(10, 12));
  const serial = nik.slice(12);

  if (!PROVINCE_CODES.has(province)) return null;

  // Tanggal lahir perempuan ditambah 40.
  const female = rawDay > 40;
  const day = female ? rawDay - 40 : rawDay;
  if (day < 1 || day > 31) return null;
  if (month < 1 || month > 12) return null;

  const thisYear = new Date().getFullYear();
  const fullYear = 2000 + shortYear <= thisYear ? 2000 + shortYear : 1900 + shortYear;
  const birth = new Date(fullYear, month - 1, day);
  if (
    birth.getFullYear() !== fullYear ||
    birth.getMonth() !== month - 1 ||
    birth.getDate() !== day
  ) {
    return null;
  }
  const age = thisYear - fullYear;
  if (age < 0 || age > 120) return null;

  return {
    nik,
    province,
    regency,
    district,
    birthDate: `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${fullYear}`,
    female,
    serial,
  };
}

// Pesan kosong berarti NIK sah. Dipakai form dan API agar teksnya sama.
export function nikError(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return 'NIK wajib diisi, 16 digit sesuai KTP.';
  if (/[^0-9]/.test(raw)) return 'NIK hanya berisi angka 0-9, tanpa spasi atau tanda baca.';

  const nik = sanitizeNik(raw);
  if (nik.length !== NIK_LENGTH) return `NIK harus tepat ${NIK_LENGTH} digit (sekarang ${nik.length} digit).`;
  if (/^(\d)\1{15}$/.test(nik)) return 'NIK tidak valid: semua digit sama.';

  const parsed = parseNik(nik);
  if (!parsed) {
    return 'NIK tidak valid. Periksa kode wilayah (2 digit pertama) dan tanggal lahir (digit 7-12).';
  }
  return '';
}

// NIK tidak boleh tampil utuh di luar petugas; tampilkan 4 digit terakhir saja.
export function maskNik(value) {
  const nik = sanitizeNik(value);
  if (nik.length !== NIK_LENGTH) return value ? '—' : null;
  return `${nik.slice(0, 4)}••••••${nik.slice(-4)}`;
}
