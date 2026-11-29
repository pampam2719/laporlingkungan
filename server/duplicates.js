// Deteksi laporan serupa.
//
// Tujuannya bukan menghakimi duplikat, tetapi menawarkan kandidat saat warga
// menulis laporan baru: lebih baik warga mendukung laporan yang sudah ada
// daripada membuat tiket kembar yang memecah perhatian teknisi. Keputusan akhir
// tetap di admin lewat aksi "gabungkan".
//
// Penilaian memakai perbandingan kata (Jaccard) pada judul dan lokasi, ditambah
// bonus kategori. Tanpa kamus sinonim, pendekatan ini cukup untuk pola laporan
// warga: "Lampu Jalan Mati di Gang Melati" vs "Lampu Gang Melati Padam".
const STOPWORDS = new Set([
  'yang',
  'dan',
  'atau',
  'di',
  'ke',
  'dari',
  'untuk',
  'pada',
  'dengan',
  'sudah',
  'belum',
  'masih',
  'ada',
  'ini',
  'itu',
  'sejak',
  'karena',
  'agar',
  'juga',
  'sangat',
  'sekali',
  'depan',
  'dekat',
  'samping',
  'sebelah',
  'jl',
  'jalan',
  'gang',
  'no',
  'nomor',
  'rt',
  'rw',
]);

export const DUPLICATE_RULES = {
  // Bobot judul paling besar karena judul adalah ringkasan kerusakan.
  titleWeight: 0.5,
  locationWeight: 0.35,
  categoryWeight: 0.15,
  // Ambang cukup rendah agar kandidat tetap muncul, tetapi tidak setiap laporan
  // sekategori ikut ditawarkan.
  threshold: 0.32,
  // Laporan lama biasanya sudah selesai; tidak perlu ditawarkan lagi.
  maxAgeDays: 45,
  limit: 3,
};

function words(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !STOPWORDS.has(word))
  );
}

// Jaccard: irisan kata dibagi gabungan kata. 0 = tidak ada kemiripan, 1 = sama.
export function tokenSimilarity(a, b) {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

// Menerima dua bentuk data: draf formulir warga (locationName) maupun baris
// database (location_name), agar modul ini bisa dipakai server dan test.
function placeOf(row) {
  return `${row.location_name ?? row.locationName ?? ''} ${row.location_detail ?? row.locationDetail ?? ''}`;
}

export function scoreDuplicate(draft, candidate) {
  const titleScore = tokenSimilarity(draft.title, candidate.title);
  const locationScore = tokenSimilarity(placeOf(draft), placeOf(candidate));
  const sameCategory = Boolean(draft.category) && draft.category === candidate.category;

  const score =
    titleScore * DUPLICATE_RULES.titleWeight +
    locationScore * DUPLICATE_RULES.locationWeight +
    (sameCategory ? DUPLICATE_RULES.categoryWeight : 0);

  const reasons = [];
  if (titleScore >= 0.34) reasons.push('Judul mirip');
  if (locationScore >= 0.34) reasons.push('Lokasi sama');
  if (sameCategory) reasons.push('Kategori sama');

  return { score, reasons };
}

// Urutkan kandidat: kemiripan tertinggi dulu, lalu yang paling banyak didukung,
// lalu yang paling baru supaya laporan hidup lebih diutamakan.
export function findDuplicates(draft, reports, options = {}) {
  const {
    now = Date.now(),
    threshold = DUPLICATE_RULES.threshold,
    limit = DUPLICATE_RULES.limit,
    maxAgeDays = DUPLICATE_RULES.maxAgeDays,
  } = options;

  const oldest = now - maxAgeDays * 86_400_000;
  const scored = [];

  for (const candidate of reports) {
    if (!candidate || candidate.id === draft.id) continue;
    if (draft.ticket_code && candidate.ticket_code === draft.ticket_code) continue;
    // Laporan yang sudah ditutup atau sudah digabung tidak perlu ditawarkan.
    if (candidate.status === 'ditolak' || candidate.merged_into) continue;
    const createdMs = new Date(candidate.created_at).getTime();
    if (!Number.isFinite(createdMs) || createdMs < oldest) continue;

    const { score, reasons } = scoreDuplicate(draft, candidate);
    if (score < threshold) continue;
    scored.push({ report: candidate, score: Math.round(score * 100) / 100, reasons });
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const supportDiff = Number(b.report.support_count || 0) - Number(a.report.support_count || 0);
      if (supportDiff !== 0) return supportDiff;
      return new Date(b.report.created_at).getTime() - new Date(a.report.created_at).getTime();
    })
    .slice(0, limit);
}
