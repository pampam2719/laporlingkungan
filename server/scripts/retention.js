// Jalankan kebijakan retensi data pribadi.
//   node server/scripts/retention.js            -> terapkan
//   node server/scripts/retention.js --dry-run  -> hanya laporkan
//   RETENTION_DAYS=120 node server/scripts/retention.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from '../db.js';
import { runRetention } from '../privacy.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const role = process.argv.includes('--role') ? process.argv[process.argv.indexOf('--role') + 1] : 'petugas';
const dbFile = process.env.DB_FILE || path.join(root, 'data', `${role}.db`);

initDb(dbFile);
const result = runRetention({ dryRun: process.argv.includes('--dry-run') });
console.log(
  `Retensi ${result.days} hari (sejak ${result.cutoff}) — ${result.affected} laporan ` +
    `${process.argv.includes('--dry-run') ? 'akan' : 'sudah'} dianonimkan.`
);
for (const ticket of result.tickets.slice(0, 20)) console.log(`  ${ticket}`);
