// Metrik ringkas yang disajikan lewat GET /api/metrics. Disimpan di memori
// proses supaya tidak menambah tabel baru pada database portal; angka antrean
// sinkronisasi tetap dibaca langsung dari sync_outbox oleh pemanggil.
const startedAt = Date.now();
const MAX_SAMPLES = 500;

const durations = [];
const counters = { total: 0, byStatus: {} };
const sync = { sent: 0, rejected: 0, failed: 0, lastError: null, lastRejected: null, lastSentAt: null };

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Math.round(sorted[index]);
}

export const metrics = {
  recordRequest({ path, status, ms }) {
    counters.total += 1;
    counters.byStatus[status] = (counters.byStatus[status] || 0) + 1;
    // Koneksi SSE (/api/events) sengaja tidak dihitung durasinya: umurnya
    // sepanjang tab browser terbuka dan akan merusak persentil.
    if (path !== '/api/events' && Number.isFinite(ms)) {
      durations.push(ms);
      if (durations.length > MAX_SAMPLES) durations.shift();
    }
  },

  markSyncSent() {
    sync.sent += 1;
    sync.lastSentAt = new Date().toISOString();
  },

  markSyncRejected(detail) {
    sync.rejected += 1;
    sync.lastRejected = String(detail || '').slice(0, 200);
  },

  markSyncFailure(message) {
    sync.failed += 1;
    sync.lastError = String(message || '').slice(0, 200);
  },

  // Simpan ringkasan hari ini ke tabel metrics_daily. UPSERT membuat pemanggilan
  // berkala tidak menumpuk baris; tabel ini yang membuat angka tetap ada setelah
  // proses API restart.
  persistDaily(db, { role = 'warga', reports = 0 } = {}) {
    const day = new Date().toISOString().slice(0, 10);
    const sorted = [...durations].sort((a, b) => a - b);
    const errors = Object.entries(counters.byStatus).reduce(
      (total, [status, count]) => (Number(status) >= 500 ? total + count : total),
      0
    );
    db.prepare(
      `INSERT INTO metrics_daily (day, role, requests, errors, p95_ms, reports, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET
         role = excluded.role,
         requests = excluded.requests,
         errors = excluded.errors,
         p95_ms = excluded.p95_ms,
         reports = excluded.reports,
         updated_at = excluded.updated_at`
    ).run(day, role, counters.total, errors, percentile(sorted, 0.95), reports, new Date().toISOString());
    return day;
  },

  snapshot({ service = {}, sync: syncExtra = {}, sseClients = 0, reports = 0 } = {}) {
    const sorted = [...durations].sort((a, b) => a - b);
    const serverErrors = Object.entries(counters.byStatus).reduce(
      (total, [status, count]) => (Number(status) >= 500 ? total + count : total),
      0
    );
    return {
      at: new Date().toISOString(),
      service: { uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), ...service },
      requests: {
        total: counters.total,
        byStatus: { ...counters.byStatus },
        errorRate: counters.total ? Number((serverErrors / counters.total).toFixed(4)) : 0,
        durationMs: {
          p50: percentile(sorted, 0.5),
          p95: percentile(sorted, 0.95),
          max: sorted.length ? Math.round(sorted[sorted.length - 1]) : 0,
          samples: sorted.length,
        },
      },
      sync: { ...sync, ...syncExtra },
      realtime: { sseClients },
      data: { reports },
    };
  },
};
