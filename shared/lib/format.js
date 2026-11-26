export const CATEGORIES = [
  'Penerangan',
  'Jalan & Trotoar',
  'Drainase & Kebersihan',
  'Gedung & Fasilitas Umum',
];

export const URGENCIES = ['Rendah', 'Sedang', 'Darurat'];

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
    Rendah: { label: 'Rendah', tone: 'low' },
    Sedang: { label: 'Sedang', tone: 'medium' },
    Darurat: { label: 'Darurat', tone: 'high' },
  };
  return map[urgency] || { label: urgency || '—', tone: 'low' };
}

export function categoryIconKey(category) {
  if (category === 'Penerangan') return 'lamp';
  if (category === 'Jalan & Trotoar') return 'road';
  if (category === 'Drainase & Kebersihan') return 'water';
  return 'building';
}
