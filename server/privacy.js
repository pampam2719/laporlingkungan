// Privasi pelapor: audit publik yang aman, ekspor/penghapusan data pribadi,
// serta kebijakan retensi otomatis (kontak dihapus setelah laporan selesai).
import { db, getReportByCode, getTimeline } from './db.js';
import { log } from './log.js';

const RETENTION_DAYS = Math.max(1, Number(process.env.RETENTION_DAYS) || 90);

export function retentionDays() {
  return RETENTION_DAYS;
}

// Timeline publik: aksi + status saja. Nama pelapor, id petugas, dan catatan
// internal yang menyebut identitas tidak ikut ditampilkan.
export function publicAuditTimeline(reportId) {
  const rows = getTimeline(reportId);
  return rows.map((row) => ({
    action: row.action,
    statusFrom: row.status_from,
    statusTo: row.status_to,
    actor: row.actor_name === 'Sistem SLA' ? 'Sistem' : 'Petugas',
    at: row.created_at,
    note: sanitizeNote(row.note, row.actor_name),
  }));
}

function sanitizeNote(note, actorName) {
  if (!note) return null;
  let text = String(note);
  if (actorName && actorName !== 'Sistem SLA') text = text.replaceAll(actorName, 'Petugas');
  // Buang nomor telepon/email yang mungkin terselip pada catatan lama.
  text = text.replace(/[0-9+()\-\s]{10,20}/g, (match) => (/\d{7,}/.test(match.replace(/\D/g, '')) ? '[kontak disembunyikan]' : match));
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email disembunyikan]');
  return text;
}

export function logContactAccess({ ticketCode, actorId, actorName, reason }) {
  db.prepare(
    'INSERT INTO contact_access_log (ticket_code, actor_id, actor_name, reason, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(ticketCode || null, actorId ?? null, actorName ?? null, reason || null, new Date().toISOString());
}

export function contactAccessFor(ticketCode) {
  return db
    .prepare('SELECT actor_name, reason, created_at FROM contact_access_log WHERE ticket_code = ? ORDER BY id DESC LIMIT 20')
    .all(ticketCode)
    .map((row) => ({ actor: row.actor_name || 'Petugas', reason: row.reason, at: row.created_at }));
}

/* -------------------------- hak subjek data --------------------------- */

export function exportPersonalData(report) {
  const logs = db
    .prepare('SELECT action, note, status_from, status_to, created_at FROM report_logs WHERE report_id = ? ORDER BY id')
    .all(report.id);
  const comments = db
    .prepare('SELECT author_type, author_name, body, created_at FROM report_comments WHERE report_id = ? ORDER BY id')
    .all(report.id);
  const rating = db.prepare('SELECT score, comment, created_at FROM report_ratings WHERE report_id = ?').get(report.id);

  return {
    ticket: {
      ticketCode: report.ticket_code,
      title: report.title,
      description: report.description,
      category: report.category,
      urgency: report.urgency,
      status: report.status,
      kind: report.kind,
      locationName: report.location_name,
      locationDetail: report.location_detail,
      locationArea: report.location_area,
      lat: report.lat,
      lng: report.lng,
      createdAt: report.created_at,
      updatedAt: report.updated_at,
      completedAt: report.completed_at,
      rejectionReason: report.rejection_reason,
      incidentAt: report.incident_at,
    },
    personal: {
      reporterName: report.reporter_name,
      reporterPhone: report.reporter_phone,
      anonymous: Boolean(report.anonymous),
      isPrivate: Boolean(report.is_private),
      contactVerified: Boolean(report.contact_verified),
      anonymizedAt: report.anonymized_at,
    },
    photos: [report.photo_before, report.photo_after].filter(Boolean),
    timeline: logs,
    comments,
    rating: rating || null,
    generatedAt: new Date().toISOString(),
    note: 'Data ini disimpan untuk menjalankan layanan pengaduan. Hubungi pengurus kota untuk pertanyaan lebih lanjut.',
  };
}

// Penghapusan = anonimisasi: identitas pelapor dibuang, laporan tetap ada agar
// statistik dan bukti perbaikan tidak rusak.
export function erasePersonalData(report, { reason = 'Permintaan pelapor' } = {}) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE reports
     SET reporter_name = 'Warga Anonim', reporter_phone = NULL, nik = NULL, anonymous = 1,
         location_detail = NULL, lat = NULL, lng = NULL, contact_verified = 0, anonymized_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(now, now, report.id);

  db.prepare('UPDATE report_comments SET author_name = ? WHERE report_id = ? AND author_type = ?').run(
    'Warga',
    report.id,
    'warga'
  );

  db.prepare(
    `INSERT INTO data_requests (request_id, ticket_code, type, status, note, created_at)
     VALUES (?, ?, 'delete', 'selesai', ?, ?)`
  ).run(`del-${report.id}-${Date.now()}`, report.ticket_code, reason, now);

  log('info', 'privacy.erased', { ticketCode: report.ticket_code, reason });
  return { anonymizedAt: now };
}

export function recordDataRequest(report, type, status = 'selesai', note = null) {
  db.prepare(
    'INSERT INTO data_requests (request_id, ticket_code, type, status, note, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(`req-${report.id}-${Date.now()}`, report.ticket_code, type, status, note, new Date().toISOString());
}

/* ------------------------------ retensi ------------------------------- */

// Hapus kontak pelapor pada laporan yang sudah tuntas melewati masa simpan.
// Foto dan statistik dipertahankan; hanya identitas yang dihapus.
export function runRetention({ days = RETENTION_DAYS, dryRun = false } = {}) {
  const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
  const rows = db
    .prepare(
      `SELECT id, ticket_code FROM reports
       WHERE anonymized_at IS NULL
         AND status IN ('selesai','ditolak')
         AND COALESCE(completed_at, updated_at, created_at) < ?
         AND (reporter_phone IS NOT NULL OR reporter_name NOT IN ('Warga Anonim'))`
    )
    .all(cutoff);

  if (!dryRun) {
    const now = new Date().toISOString();
    const stmt = db.prepare(
      `UPDATE reports SET reporter_name = 'Warga Anonim', reporter_phone = NULL, nik = NULL,
              location_detail = NULL, lat = NULL, lng = NULL, anonymized_at = ?, updated_at = ? WHERE id = ?`
    );
    for (const row of rows) stmt.run(now, now, row.id);
  }

  log('info', 'privacy.retention', { days, affected: rows.length, dryRun });
  return { days, cutoff, affected: rows.length, tickets: rows.map((row) => row.ticket_code) };
}

export function retentionStatus() {
  const stats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN anonymized_at IS NOT NULL THEN 1 ELSE 0 END) AS anonim,
              SUM(CASE WHEN reporter_phone IS NOT NULL THEN 1 ELSE 0 END) AS dengan_kontak
       FROM reports`
    )
    .get();
  return {
    days: RETENTION_DAYS,
    total: Number(stats.total || 0),
    anonymized: Number(stats.anonim || 0),
    withContact: Number(stats.dengan_kontak || 0),
  };
}

export { getReportByCode };
