// Satu kali: mengganti istilah RT/RW pada data demo yang sudah ada agar
// konsisten dengan cakupan satu kota. Aman dijalankan berulang (idempoten).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const files = ['warga.db', 'petugas.db'].map((name) =>
  path.join(__dirname, '..', 'server', 'data', name)
);

const REPORTS = [
  ['Jl. Melati Blok C No. 12', 'Jl. Melati No. 12'],
  ['Depan pos ronda RT 03, tepat di samping warung Bu Sri', 'Depan warung Bu Sri, dekat simpang Jl. Melati'],
  ['Jalan Berlubang Dekat Pos Ronda RW 07', 'Jalan Berlubang di Jl. Kenanga'],
  ['Jl. Kenanga, depan Pos Ronda RW 07', 'Jl. Kenanga, dekat simpang empat'],
  ['Saluran Air Tersumbat di RT 04', 'Saluran Air Tersumbat di Gang Anggrek'],
  ['Gang Anggrek RT 04 / RW 07', 'Gang Anggrek, sisi barat sungai'],
  ['Taman Baca RW 07', 'Taman Baca Kota'],
  ['bukan aset RW 07', 'bukan aset pemerintah kota'],
];

const SUPPORTS = [
  ['Warga RT 03', 'Warga Jl. Melati'],
  ['Warga RW 07', 'Warga Jl. Kenanga'],
  ['Warga RT 04', 'Warga Gang Anggrek'],
  ['Pak RT 04', 'Pengurus Kota'],
  ['Pengurus RT', 'Pengurus Kota'],
];

for (const file of files) {
  let db;
  try {
    db = new DatabaseSync(file);
  } catch {
    console.log('lewati (belum ada):', file);
    continue;
  }

  for (const column of ['title', 'location_name', 'location_detail', 'rejection_reason']) {
    for (const [from, to] of REPORTS) {
      db.prepare(
        `UPDATE reports SET ${column} = REPLACE(${column}, ?, ?) WHERE ${column} LIKE ?`
      ).run(from, to, `%${from}%`);
    }
  }

  for (const [from, to] of SUPPORTS) {
    db.prepare(
      'UPDATE report_supports SET reporter_name = REPLACE(reporter_name, ?, ?) WHERE reporter_name LIKE ?'
    ).run(from, to, `%${from}%`);
  }

  db.prepare(
    "UPDATE report_logs SET note = REPLACE(note, 'pengurus wilayah', 'pengurus kota') WHERE note LIKE '%pengurus wilayah%'"
  ).run();
  db.prepare(
    "UPDATE users SET position = REPLACE(position, 'Koordinator RW 07', 'Koordinator Kota') WHERE position LIKE '%RW 07%'"
  ).run();

  db.close();
  console.log('selesai:', path.basename(file));
}
