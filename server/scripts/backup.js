// Backup database SQLite secara aman (tanpa menyalin berkas saat sedang ditulis).
// Pakai: node server/scripts/backup.js [--keep 14]
// Cron produksi: 15 2 * * * cd /srv/laporlingkungan && node server/scripts/backup.js >> logs/backup.log 2>&1
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = process.env.DB_DIR || path.join(root, 'server', 'data');
const backupDir = process.env.BACKUP_DIR || path.join(root, 'server', 'backups');
const keep = Number(process.argv[process.argv.indexOf('--keep') + 1]) || 14;

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

let failed = 0;
for (const file of fs.readdirSync(dataDir).filter((name) => name.endsWith('.db'))) {
  const source = path.join(dataDir, file);
  const target = path.join(backupDir, `${path.basename(file, '.db')}-${stamp}.db`);
  try {
    const db = new DatabaseSync(source);
    // VACUUM INTO membuat salinan konsisten meski WAL sedang aktif.
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    db.close();
    const size = fs.statSync(target).size;
    console.log(`OK ${file} -> ${path.basename(target)} (${(size / 1024).toFixed(1)} KB)`);
  } catch (error) {
    failed += 1;
    console.error(`GAGAL ${file}: ${error.message}`);
  }
}

// Rotasi: simpan hanya N backup terbaru per database.
const backups = fs
  .readdirSync(backupDir)
  .filter((name) => name.endsWith('.db'))
  .map((name) => ({ name, time: fs.statSync(path.join(backupDir, name)).mtimeMs }))
  .sort((a, b) => b.time - a.time);

for (const item of backups.slice(keep)) {
  fs.rmSync(path.join(backupDir, item.name), { force: true });
  console.log(`hapus ${item.name}`);
}

if (failed) process.exitCode = 1;
