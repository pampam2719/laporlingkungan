export const CATEGORIES = [
  'Penerangan',
  'Jalan & Trotoar',
  'Drainase & Kebersihan',
  'Gedung & Fasilitas Umum',
];

// Opsi urgensi untuk form warga: label, dampak, dan kapan sebaiknya dipilih.
// `URGENCIES` tetap berupa daftar nilai untuk filter/select yang hanya butuh string.
export const URGENCY_OPTIONS = [
  {
    value: 'Rendah',
    label: 'Rendah',
    headline: 'Tidak mendesak',
    description: 'Kerusakan kecil dan aktivitas warga masih normal. Ditangani sesuai antrean.',
    tone: 'low',
  },
  {
    value: 'Sedang',
    label: 'Sedang',
    headline: 'Mengganggu aktivitas',
    description: 'Mengganggu aktivitas harian atau berpotensi memburuk bila dibiarkan.',
    tone: 'medium',
  },
  {
    value: 'Darurat',
    label: 'Darurat',
    headline: 'Membahayakan',
    description: 'Mengancam keselamatan atau memutus akses warga. Ditangani lebih dulu.',
    tone: 'high',
  },
];

export const URGENCIES = URGENCY_OPTIONS.map(option => option.value);

// Nomor WhatsApp warga disimpan sebagai digit saja, sesuai nomor asli mereka
// (mis. 081234567890 atau 6281234567890), tanpa huruf, spasi, atau tanda baca.
export const PHONE_DIGITS_MIN = 8;
export const PHONE_DIGITS_MAX = 16;

export function sanitizePhoneDigits(value) {
  return String(value ?? '').replace(/[^0-9]/g, '').slice(0, PHONE_DIGITS_MAX);
}

export function phoneDigitsError(value) {
  const digits = sanitizePhoneDigits(value);
  if (!digits) return 'Nomor HP/WhatsApp wajib diisi.';
  if (digits.length < PHONE_DIGITS_MIN) {
    return `Nomor HP/WhatsApp minimal ${PHONE_DIGITS_MIN} digit. Contoh: 081234567890.`;
  }
  return '';
}

export const STATUS_META = {
  menunggu: { label: 'Menunggu Verifikasi', short: 'Menunggu', tone: 'waiting' },
  diterima: { label: 'Diterima', short: 'Diterima', tone: 'accepted' },
  dikerjakan: { label: 'Sedang Dikerjakan', short: 'Dikerjakan', tone: 'progress' },
  selesai: { label: 'Selesai Diperbaiki', short: 'Selesai', tone: 'done' },
  ditolak: { label: 'Ditolak', short: 'Ditolak', tone: 'rejected' },
};

export const STATUS_OPTIONS = Object.entries(STATUS_META).map(([key, value]) => ({ key, ...value }));

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(value) {
  if (!value) return '—';
  return dateFormatter.format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '—';
  return dateTimeFormatter.format(new Date(value)).replace('.', ':');
}

export function timeAgo(value) {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  if (diff < 0) return 'baru saja';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} bulan lalu`;
  return `${Math.floor(months / 12)} tahun lalu`;
}

export function statusMeta(status) {
  return STATUS_META[status] || { label: status || '—', short: status || '—', tone: 'waiting' };
}

export function urgencyMeta(urgency) {
  const map = {
    Rendah: { label: 'Rendah', headline: 'Tidak mendesak', tone: 'low' },
    Sedang: { label: 'Sedang', headline: 'Mengganggu aktivitas', tone: 'medium' },
    Darurat: { label: 'Darurat', headline: 'Membahayakan', tone: 'high' },
  };
  return map[urgency] || { label: urgency || '—', headline: '', tone: 'low' };
}

export function categoryIconKey(category) {
  if (category === 'Penerangan') return 'lamp';
  if (category === 'Jalan & Trotoar') return 'road';
  if (category === 'Drainase & Kebersihan') return 'water';
  return 'building';
}

// Label badge SLA. State dihitung server (server/sla.js) agar dashboard admin
// dan teknisi tidak pernah menampilkan sisa waktu yang berbeda.
const SLA_META = {
  aman: { label: 'Aman', short: 'Aman', tone: 'aman' },
  mendekati: { label: 'Mendekati tenggat', short: 'Mendekati', tone: 'mendekati' },
  terlambat: { label: 'Terlambat', short: 'Terlambat', tone: 'terlambat' },
  'selesai-tepat': { label: 'Tepat waktu', short: 'Tepat waktu', tone: 'tepat' },
  'selesai-terlambat': { label: 'Selesai terlambat', short: 'Telat', tone: 'terlambat' },
  ditolak: { label: 'Tidak dihitung', short: '—', tone: 'netral' },
};

export function formatDuration(ms) {
  const abs = Math.abs(Number(ms) || 0);
  const minutes = Math.round(abs / 60_000);
  if (minutes < 60) return `${minutes} menit`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} jam`;
  return `${Math.round(hours / 24)} hari`;
}

export function slaMeta(sla) {
  if (!sla) return { label: '—', short: '—', tone: 'netral' };
  const base = SLA_META[sla.state] || { label: sla.state, short: sla.state, tone: 'netral' };
  if (sla.state === 'aman') return { ...base, label: `Sisa ${formatDuration(sla.remainingMs)}` };
  if (sla.state === 'mendekati') return { ...base, label: `Mendekati tenggat · ${formatDuration(sla.remainingMs)} lagi` };
  if (sla.state === 'terlambat') return { ...base, label: `Terlambat ${formatDuration(sla.remainingMs)}` };
  if (sla.state === 'selesai-terlambat') return { ...base, label: `Selesai terlambat ${formatDuration(sla.remainingMs)}` };
  return base;
}
