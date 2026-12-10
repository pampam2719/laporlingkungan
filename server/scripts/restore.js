// Pulihkan database dari berkas backup hasil server/scripts/backup.js.
//
//   node server/scripts/restore.js --list
//   node server/scripts/restore.js --from server/backups/warga-2026-...db
//   node server/scripts/restore.js --from <backup> --to server/data/warga.db --force
//
// Backup yang belum pernah direstore belum terbukti backup, jadi skrip ini
// memeriksa integritas sumber DAN hasil salinan sebelum menyatakan berhasil.
//
// Env: DB_DIR (folder database), BACKUP_DIR (folder backup).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = process.env.DB_DIR || path.join(root, 'server', 'data');
const backupDir = process.env.BACKUP_DIR || path.join(root, 'server', 'backups');

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : process.argv[index + 1] || null;
}

function listBackups() {
  if (!fs.existsSync(backupDir)) {
    console.log(`Belum ada folder backup: ${backupDir}`);
    return;
  }
  const files = fs
    .readdirSync(backupDir)
    .filter((name) => name.endsWith('.db'))
    .map((name) => {
      const full = path.join(backupDir, name);
      const stat = fs.statSync(full);
      return { name, size: stat.size, at: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  if (!files.length) {
    console.log(`Belum ada berkas backup di ${backupDir}`);
    return;
  }
  for (const file of files) {
    console.log(`${file.at}  ${(file.size / 1024).toFixed(1).padStart(9)} KB  ${file.name}`);
  }
}

function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    const value = Object.values(integrity || {})[0];
    const reports = db.prepare('SELECT COUNT(*) AS total FROM reports').get();
    const latest = db.prepare('SELECT ticket_code, status FROM reports ORDER BY id DESC LIMIT 1').get();
    return {
      integrity: String(value || 'unknown'),
      reports: Number(reports?.total || 0),
      latest: latest ? `${latest.ticket_code} (${latest.status})` : 'belum ada',
    };
  } finally {
    db.close();
  }
}

const from = arg('from');
if (process.argv.includes('--list') || !from) {
  listBackups();
  if (!from) {
    console.log('\nPakai --from <berkas-backup> untuk memulihkan.');
  }
  process.exit(0);
}

const source = path.resolve(from);
if (!fs.existsSync(source)) {
  console.error(`Berkas backup tidak ditemukan: ${source}`);
  process.exit(1);
}

const target = path.resolve(arg('to') || path.join(dataDir, path.basename(source).replace(/-\d{4}-.*\.db$/, '.db')));
const force = process.argv.includes('--force');

console.log(`Sumber : ${source}`);
console.log(`Tujuan : ${target}`);

const before = inspect(source);
console.log(`Isi    : ${before.reports} laporan, tiket terakhir ${before.latest}`);
if (before.integrity !== 'ok') {
  console.error(`Backup rusak (integrity_check: ${before.integrity}). Restore dibatalkan.`);
  process.exit(1);
}

if (fs.existsSync(target) && !force) {
  console.error(
    [
      '',
      `Berkas tujuan sudah ada: ${target}`,
      'Hentikan API lebih dulu, lalu jalankan ulang dengan --force bila memang ingin menimpanya.',
      'Berkas lama tidak dihapus otomatis: pindahkan dulu bila masih ingin menyimpannya.',
      '',
    ].join('\n')
  );
  process.exit(1);
}

// VACUUM INTO menulis salinan baru yang konsisten, jadi berkas yang sedang
// dipakai proses lain tidak pernah ditimpa secara setengah jadi.
fs.mkdirSync(path.dirname(target), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(`${target}${suffix}`, { force: true });
}

const writer = new DatabaseSync(source, { readOnly: true });
try {
  writer.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
} finally {
  writer.close();
}

const after = inspect(target);
if (after.integrity !== 'ok' || after.reports !== before.reports) {
  console.error(`Restore gagal diverifikasi (isi ${after.reports} laporan, integritas ${after.integrity}).`);
  process.exit(1);
}

console.log(`OK     : ${after.reports} laporan, tiket terakhir ${after.latest}`);
console.log('Jangan lupa memeriksa izin folder unggahan: foto tidak ikut tersalin oleh backup database.');
