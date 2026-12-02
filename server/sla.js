// Kebijakan SLA LaporLingkungan.
//
// Tenggat dihitung dari waktu laporan dibuat, karena warga menilai layanan dari
// sejak laporan dikirim — bukan sejak admin kebetulan membukanya. Satu modul ini
// dipakai server (untuk badge, ringkasan, dan eskalasi otomatis) supaya angka di
// dashboard admin dan teknisi tidak pernah berbeda.
export const SLA_HOURS = { Darurat: 4, Sedang: 72, Rendah: 168 };

const HOUR = 3_600_000;

// Peringatan "mendekati tenggat" muncul saat sisa waktu <= 25% jendela SLA,
// dibatasi maksimal 6 jam. Tanpa batas ini, laporan Rendah (7 hari) akan
// dianggap mendekati tenggat sejak 42 jam pertama dan badge-nya kehilangan arti.
const WARNING_RATIO = 0.25;
const WARNING_CAP_MS = 6 * HOUR;

export function slaWindowMs(urgency) {
  return (SLA_HOURS[urgency] ?? SLA_HOURS.Sedang) * HOUR;
}

// Keadaan SLA sebuah laporan:
//   aman | mendekati | terlambat | selesai-tepat | selesai-terlambat | ditolak
// `terlambat` dan `mendekati` adalah yang masuk daftar eskalasi.
export function slaFor(report, now = Date.now()) {
  const windowMs = slaWindowMs(report.urgency);
  const createdMs = new Date(report.created_at).getTime();
  if (!Number.isFinite(createdMs)) return null;

  const dueMs = createdMs + windowMs;
  const base = {
    windowHours: windowMs / HOUR,
    dueAt: new Date(dueMs).toISOString(),
    remainingMs: dueMs - now,
    escalatedAt: report.escalated_at ?? null,
    state: 'aman',
  };

  if (report.status === 'selesai') {
    const doneMs = new Date(report.completed_at || report.updated_at || report.created_at).getTime();
    const late = Number.isFinite(doneMs) && doneMs > dueMs;
    return { ...base, state: late ? 'selesai-terlambat' : 'selesai-tepat', remainingMs: dueMs - doneMs };
  }

  // Laporan ditolak tidak dihitung sebagai pelanggaran layanan.
  if (report.status === 'ditolak') return { ...base, state: 'ditolak' };

  if (now > dueMs) return { ...base, state: 'terlambat' };

  const warningMs = Math.min(windowMs * WARNING_RATIO, WARNING_CAP_MS);
  if (dueMs - now <= warningMs) return { ...base, state: 'mendekati' };

  return base;
}

export function isEscalationState(state) {
  return state === 'terlambat' || state === 'mendekati';
}

export function summarizeSla(reports, { now = Date.now(), escalationLimit = 8 } = {}) {
  const counts = {
    aman: 0,
    mendekati: 0,
    terlambat: 0,
    selesaiTepat: 0,
    selesaiTerlambat: 0,
    ditolak: 0,
  };
  const escalations = [];

  for (const report of reports) {
    const sla = report.sla ?? slaFor(report, now);
    if (!sla) continue;
    if (sla.state === 'aman') counts.aman += 1;
    else if (sla.state === 'mendekati') {
      counts.mendekati += 1;
      escalations.push({ report, sla });
    } else if (sla.state === 'terlambat') {
      counts.terlambat += 1;
      escalations.push({ report, sla });
    } else if (sla.state === 'selesai-tepat') counts.selesaiTepat += 1;
    else if (sla.state === 'selesai-terlambat') counts.selesaiTerlambat += 1;
    else counts.ditolak += 1;
  }

  const selesai = counts.selesaiTepat + counts.selesaiTerlambat;

  return {
    policy: SLA_HOURS,
    ...counts,
    aktif: counts.aman + counts.mendekati + counts.terlambat,
    perluEskalasi: counts.mendekati + counts.terlambat,
    kepatuhan: selesai ? Math.round((counts.selesaiTepat / selesai) * 100) : null,
    escalations: escalations
      .sort((a, b) => new Date(a.sla.dueAt).getTime() - new Date(b.sla.dueAt).getTime())
      .slice(0, escalationLimit)
      .map(({ report, sla }) => ({
        id: report.id,
        ticket_code: report.ticket_code,
        title: report.title,
        location_name: report.location_name ?? null,
        urgency: report.urgency,
        status: report.status,
        technician_name: report.technician_name ?? null,
        sla,
      })),
  };
}
