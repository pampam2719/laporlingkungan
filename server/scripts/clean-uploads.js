// Hapus berkas foto di folder unggahan yang tidak lagi dirujuk laporan mana pun.
// Foto bisa menjadi yatim bila laporan dihapus langsung di berkas database atau
// saat proses hapus gagal di tengah jalan.
//
//   node server/scripts/clean-uploads.js --dry-run
//   node server/scripts/clean-uploads.js
//
// Env: DB_FILE, UPLOAD_DIR.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const role = process.argv.includes('--role') ? process.argv[process.argv.indexOf('--role') + 1] : 'petugas';
const dbFile = process.env.DB_FILE || path.join(root, 'data', `${role}.db`);
const uploadDir = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(root, 'uploads');
const dryRun = process.argv.includes('--dry-run');
// Beri jeda agar unggahan yang baru masuk (belum sempat tersimpan ke laporan)
// tidak ikut terhapus.
const minAgeMs = Math.max(0, Number(process.env.CLEAN_UPLOADS_MIN_AGE_MINUTES) || 60) * 60_000;

if (!fs.existsSync(dbFile)) {
  console.error(`Database tidak ditemukan: ${dbFile}`);
  process.exit(1);
}
if (!fs.existsSync(uploadDir)) {
  console.error(`Folder unggahan tidak ditemukan: ${uploadDir}`);
  process.exit(1);
}

const db = new DatabaseSync(dbFile, { readOnly: true });
const referenced = new Set();
for (const row of db.prepare('SELECT photo_before, photo_after FROM reports').all()) {
  for (const value of [row.photo_before, row.photo_after]) {
    for (const part of String(value || '').split(',')) {
      const name = part.trim().replace(/^\/uploads\//, '');
      if (name) referenced.add(name);
    }
  }
}
db.close();

const now = Date.now();
let removed = 0;
let kept = 0;
let bytes = 0;

for (const name of fs.readdirSync(uploadDir)) {
  const full = path.join(uploadDir, name);
  const stat = fs.statSync(full);
  // Folder (mis. `seed`) adalah aset demo bersama; tidak disentuh.
  if (!stat.isFile()) continue;
  if (referenced.has(name)) {
    kept += 1;
    continue;
  }
  if (now - stat.mtimeMs < minAgeMs) {
    kept += 1;
    continue;
  }
  bytes += stat.size;
  removed += 1;
  console.log(`${dryRun ? 'akan hapus' : 'hapus'} ${name} (${(stat.size / 1024).toFixed(0)} KB)`);
  if (!dryRun) fs.rmSync(full, { force: true });
}

console.log(
  `${dryRun ? 'DRY RUN' : 'SELESAI'}: ${removed} berkas yatim (${(bytes / 1024 / 1024).toFixed(2)} MB), ` +
    `${kept} berkas dipertahankan, ${referenced.size} nama dirujuk laporan.`
);
