// Test aturan deteksi laporan serupa: kemiripan kata, ambang kandidat, dan
// pengecualian laporan yang sudah ditutup/digabung.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DUPLICATE_RULES, findDuplicates, scoreDuplicate, tokenSimilarity } from '../server/duplicates.js';

const NOW = Date.parse('2026-05-01T00:00:00.000Z');
const daysAgo = (days) => new Date(NOW - days * 86_400_000).toISOString();

function report(overrides = {}) {
  return {
    id: 1,
    ticket_code: '#LPR-2026-001',
    title: 'Lampu jalan mati di Gang Melati',
    category: 'Penerangan',
    location_name: 'Jl. Melati Blok C No. 12',
    location_detail: 'Depan pos ronda',
    urgency: 'Sedang',
    status: 'menunggu',
    created_at: daysAgo(1),
    support_count: 0,
    ...overrides,
  };
}

test('tokenSimilarity mengabaikan kata umum dan tanda baca', () => {
  assert.equal(tokenSimilarity('Lampu jalan mati', 'lampu JALAN mati!'), 1);
  assert.equal(tokenSimilarity('Lampu mati', 'lampu mati di gang'), 1, 'kata "di" dan "gang" adalah stopword');
  assert.equal(tokenSimilarity('lampu mati', 'saluran tersumbat'), 0);
  assert.equal(tokenSimilarity('', 'lampu mati'), 0);
});

test('scoreDuplicate memberi alasan yang bisa ditampilkan ke admin', () => {
  const exact = scoreDuplicate(report(), report({ id: 2, ticket_code: '#LPR-2026-002' }));
  assert.ok(exact.score > 0.99, `laporan identik harus bernilai ~1, dapat ${exact.score}`);
  assert.deepEqual(exact.reasons, ['Judul mirip', 'Lokasi sama', 'Kategori sama']);

  const other = scoreDuplicate(
    report(),
    report({
      title: 'Pohon tumbang',
      category: 'Jalan & Trotoar',
      location_name: 'Jl. Kenanga',
      location_detail: 'Sebelah jembatan',
    })
  );
  assert.equal(other.score, 0);
  assert.deepEqual(other.reasons, []);
});

test('findDuplicates hanya menawarkan kandidat terbuka yang masih relevan', () => {
  const draft = report({ id: 1, ticket_code: '#LPR-2026-001' });
  const candidates = [
    report({ id: 2, ticket_code: '#LPR-2026-002' }),
    report({ id: 3, ticket_code: '#LPR-2026-003', merged_into: '#LPR-2026-002' }),
    report({ id: 4, ticket_code: '#LPR-2026-004', status: 'ditolak' }),
    report({ id: 5, ticket_code: '#LPR-2026-005', created_at: daysAgo(DUPLICATE_RULES.maxAgeDays + 1) }),
    report({ id: 6, ticket_code: '#LPR-2026-006', title: 'Saluran mampet', location_name: 'Jl. Kenanga' }),
  ];

  const found = findDuplicates(draft, candidates, { now: NOW });
  assert.deepEqual(found.map((item) => item.report.ticket_code), ['#LPR-2026-002']);

  // Draf dengan kode tiket yang sama tidak boleh mencocokkan dirinya sendiri.
  const sameCode = findDuplicates(draft, [report({ id: 9, ticket_code: '#LPR-2026-001' })], { now: NOW });
  assert.equal(sameCode.length, 0);
});

test('findDuplicates mengurutkan kemiripan, dukungan, lalu laporan terbaru', () => {
  const draft = report({ id: 1, ticket_code: '#LPR-2026-001' });
  const same = report({ id: 2, ticket_code: '#LPR-2026-002', support_count: 2 });
  const moreSupported = report({ id: 3, ticket_code: '#LPR-2026-003', support_count: 9, created_at: daysAgo(3) });
  const partial = report({
    id: 4,
    ticket_code: '#LPR-2026-004',
    title: 'Lampu taman padam',
    location_name: 'Jl. Melati Blok C',
    category: 'Penerangan',
  });

  const found = findDuplicates(draft, [partial, same, moreSupported], { now: NOW });
  assert.deepEqual(
    found.map((item) => item.report.ticket_code),
    ['#LPR-2026-003', '#LPR-2026-002', '#LPR-2026-004']
  );
  assert.ok(found[0].score >= found[2].score);

  // Batas jumlah kandidat dihormati.
  const limited = findDuplicates(draft, [same, moreSupported, partial], { now: NOW, limit: 2 });
  assert.equal(limited.length, 2);
});

test('kandidat di bawah ambang kemiripan tidak ditawarkan', () => {
  const draft = report({ id: 1, ticket_code: '#LPR-2026-001' });
  const weak = report({
    id: 2,
    ticket_code: '#LPR-2026-002',
    title: 'Lampu taman padam',
    location_name: 'Taman Baca RW 07',
    category: 'Gedung & Fasilitas Umum',
  });

  assert.equal(findDuplicates(draft, [weak], { now: NOW, threshold: DUPLICATE_RULES.threshold }).length, 0);
  assert.equal(
    findDuplicates(draft, [weak], { now: NOW, threshold: 0.05 }).length,
    1,
    'ambang yang diturunkan harus memasukkan kandidat lemah'
  );
});
