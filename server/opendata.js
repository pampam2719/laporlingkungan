// Data terbuka: agregat tanpa data pribadi + ekspor CSV untukmedia/akademisi.
import { CATEGORIES, STATUS, STATUS_KEYS, db } from './db.js';

function toCsv(rows, columns) {
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map((column) => column.label).join(','), ...rows.map((row) => columns.map((column) => escape(column.value(row))).join(','))].join(
    '\r\n'
  );
}

const PUBLIC_STATUS = (status) => STATUS[status]?.label || status;

export function openDataSummary() {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS selesai,
              SUM(CASE WHEN status IN ('diterima','dikerjakan') THEN 1 ELSE 0 END) AS berjalan,
              SUM(CASE WHEN status = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
              SUM(CASE WHEN status = 'ditolak' THEN 1 ELSE 0 END) AS ditolak
       FROM reports WHERE merged_into IS NULL`
    )
    .get();

  const byCategory = CATEGORIES.map((category) => {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS selesai
         FROM reports WHERE merged_into IS NULL AND category = ?`
      )
      .get(category);
    return { category, total: Number(row.total || 0), selesai: Number(row.selesai || 0) };
  });

  const byMonth = db
    .prepare(
      `SELECT substr(created_at, 1, 7) AS bulan, COUNT(*) AS total,
              SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS selesai
       FROM reports WHERE merged_into IS NULL
       GROUP BY bulan ORDER BY bulan DESC LIMIT 12`
    )
    .all()
    .map((row) => ({ bulan: row.bulan, total: Number(row.total || 0), selesai: Number(row.selesai || 0) }));

  const rating = db.prepare('SELECT AVG(score) AS avg, COUNT(*) AS total FROM report_ratings').get();

  return {
    generatedAt: new Date().toISOString(),
    license: 'CC BY 4.0 — LaporLingkungan',
    totals: {
      total: Number(totals.total || 0),
      selesai: Number(totals.selesai || 0),
      berjalan: Number(totals.berjalan || 0),
      menunggu: Number(totals.menunggu || 0),
      ditolak: Number(totals.ditolak || 0),
      ratingRataRata: rating.avg ? Number(Number(rating.avg).toFixed(2)) : null,
      ratingJumlah: Number(rating.total || 0),
    },
    byCategory,
    byMonth,
    statuses: STATUS_KEYS.map((key) => ({ key, label: STATUS[key].label })),
  };
}

// Baris per tiket tanpa identitas pelapor, foto, maupun catatan internal.
export function openDataReports({ limit = 500, category, status, since } = {}) {
  const where = ['merged_into IS NULL'];
  const params = [];
  if (category && CATEGORIES.includes(category)) {
    where.push('category = ?');
    params.push(category);
  }
  if (status && STATUS_KEYS.includes(status)) {
    where.push('status = ?');
    params.push(status);
  }
  if (since) {
    where.push('created_at >= ?');
    params.push(String(since));
  }
  const capped = Math.min(Math.max(Number(limit) || 100, 1), 1000);
  const rows = db
    .prepare(
      `SELECT ticket_code, title, category, location_name, location_area, urgency, status,
              created_at, verified_at, started_at, completed_at, merged_into
       FROM reports
       WHERE ${where.join(' AND ')}
       ORDER BY datetime(created_at) DESC LIMIT ?`
    )
    .all(...params, capped);

  return rows.map((row) => ({ ...row, status_label: PUBLIC_STATUS(row.status) }));
}

export function openDataCsv(options) {
  const rows = openDataReports({ ...options, limit: options?.limit || 1000 });
  return toCsv(rows, [
    { label: 'kode_tiket', value: (row) => row.ticket_code },
    { label: 'judul', value: (row) => row.title },
    { label: 'kategori', value: (row) => row.category },
    { label: 'lokasi', value: (row) => row.location_name },
    { label: 'wilayah', value: (row) => row.location_area },
    { label: 'urgensi', value: (row) => row.urgency },
    { label: 'status', value: (row) => row.status },
    { label: 'dibuat', value: (row) => row.created_at },
    { label: 'diverifikasi', value: (row) => row.verified_at },
    { label: 'mulai_dikerjakan', value: (row) => row.started_at },
    { label: 'selesai', value: (row) => row.completed_at },
  ]);
}

export function performanceCsv() {
  const rows = db
    .prepare(
      `SELECT ticket_code, title, category, urgency, status, location_name,
              created_at, verified_at, started_at, completed_at
       FROM reports WHERE merged_into IS NULL ORDER BY datetime(created_at) DESC LIMIT 1000`
    )
    .all();
  return toCsv(rows, [
    { label: 'kode_tiket', value: (row) => row.ticket_code },
    { label: 'judul', value: (row) => row.title },
    { label: 'kategori', value: (row) => row.category },
    { label: 'urgensi', value: (row) => row.urgency },
    { label: 'status', value: (row) => PUBLIC_STATUS(row.status) },
    { label: 'lokasi', value: (row) => row.location_name },
    { label: 'dibuat', value: (row) => row.created_at },
    { label: 'diverifikasi', value: (row) => row.verified_at },
    { label: 'mulai', value: (row) => row.started_at },
    { label: 'selesai', value: (row) => row.completed_at },
  ]);
}
