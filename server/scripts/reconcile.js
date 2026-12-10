// Bandingkan data kedua portal. Outbox bisa diam-diam kehilangan satu event
// (mis. ditolak 4xx), dan sejak itu kedua database berbeda tanpa gejala.
//
//   node server/scripts/reconcile.js
//   WARGA_API_URL=http://127.0.0.1:8788 PETUGAS_API_URL=http://127.0.0.1:8787 \
//     SYNC_TOKEN=... node server/scripts/reconcile.js
//
// Keluar dengan kode 1 bila ada perbedaan, jadi bisa dipasang di cron/monitoring.
const warga = process.env.WARGA_API_URL || 'http://127.0.0.1:8788';
const petugas = process.env.PETUGAS_API_URL || 'http://127.0.0.1:8787';
const token = process.env.SYNC_TOKEN || 'laporlingkungan-internal';

async function snapshot(base) {
  const res = await fetch(`${base}/internal/sync/snapshot`, {
    headers: { 'x-sync-token': token },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${base} menjawab HTTP ${res.status}`);
  const data = await res.json();
  return new Map((data.reports || []).map((row) => [row.ticket_code, row]));
}

function describe(label, rows) {
  if (!rows.length) return null;
  return `${label}: ${rows.length}`;
}

const [left, right] = await Promise.all([snapshot(warga), snapshot(petugas)]);
const codes = new Set([...left.keys(), ...right.keys()]);

const missingInPetugas = [];
const missingInWarga = [];
const statusDifferent = [];

for (const code of [...codes].sort()) {
  const a = left.get(code);
  const b = right.get(code);
  if (a && !b) missingInPetugas.push(code);
  else if (!a && b) missingInWarga.push(code);
  else if (a && b && a.status !== b.status) {
    statusDifferent.push(`${code}: warga=${a.status}, petugas=${b.status}`);
  }
}

console.log(`Tiket di warga: ${left.size}, di petugas: ${right.size}, gabungan: ${codes.size}`);

const problems = [
  describe('Hanya ada di portal warga', missingInPetugas),
  describe('Hanya ada di portal petugas', missingInWarga),
  statusDifferent.length ? `Status berbeda: ${statusDifferent.length}` : null,
].filter(Boolean);

if (!problems.length) {
  console.log('OK: kedua database konsisten (kode tiket dan status sama).');
  process.exit(0);
}

for (const line of problems) console.log(`BEDA ${line}`);
for (const code of missingInPetugas.slice(0, 10)) console.log(`  - ${code} belum sampai ke petugas`);
for (const code of missingInWarga.slice(0, 10)) console.log(`  - ${code} belum sampai ke warga`);
for (const line of statusDifferent.slice(0, 10)) console.log(`  - ${line}`);

console.log(
  '\nPeriksa log sinkronisasi (sync.rejected / sync.dead) lalu kirim ulang dari dashboard admin.'
);
process.exit(1);
