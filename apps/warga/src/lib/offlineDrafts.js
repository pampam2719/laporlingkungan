// Draf laporan yang belum terkirim. Disimpan di IndexedDB karena foto (Blob)
// tidak muat di localStorage; ini kasus inti portal warga: melapor dari lokasi
// kejadian dengan sinyal buruk. Saat pengiriman gagal karena jaringan, isian
// dan foto tetap tersimpan dan bisa dikirim ulang dari halaman Laporan Saya.
const DB_NAME = 'laporlingkungan';
const STORE = 'drafts';
const VERSION = 1;

export const DRAFTS_EVENT = 'laporlingkungan:drafts';

function supported() {
  return typeof indexedDB !== 'undefined';
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!supported()) {
      reject(new Error('Peramban ini tidak mendukung penyimpanan draf.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function announce() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DRAFTS_EVENT));
}

export async function saveDraft({ form, files = [] }) {
  const db = await openDb();
  try {
    const draft = {
      id: `draft-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      form,
      files: files.map((file) => ({ name: file.name, type: file.type, blob: file })),
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    announce();
    return draft;
  } finally {
    db.close();
  }
}

export async function listDrafts() {
  const db = await openDb();
  try {
    const rows = await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    return rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  } finally {
    db.close();
  }
}

export async function deleteDraft(id) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    announce();
  } finally {
    db.close();
  }
}

// Jenis laporan yang dikenal API. Draf lama bisa menyimpan nilai dari versi
// formulir sebelumnya, jadi disamakan dulu sebelum dikirim.
const KIND_MAP = {
  lapangan: 'keluhan',
  'rumah-tiang': 'keluhan',
  'jalur-rise': 'usulan',
  keluhan: 'keluhan',
  usulan: 'usulan',
  informasi: 'informasi',
};

function normalizeKind(value) {
  return KIND_MAP[String(value || '').trim().toLowerCase()] || 'keluhan';
}

// Kirim satu draf sebagai laporan biasa lalu hapus dari perangkat bila berhasil.
export async function sendDraft(draft) {
  const payload = new FormData();
  for (const [key, value] of Object.entries(draft.form || {})) {
    if (key === 'kind') continue;
    payload.append(key, value === null || value === undefined ? '' : String(value));
  }
  payload.append('kind', normalizeKind(draft.form?.kind));
  for (const file of draft.files || []) {
    payload.append('photo', file.blob, file.name || 'foto.jpg');
  }
  const response = await fetch('/api/reports', {
    method: 'POST',
    body: payload,
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Gagal mengirim draf laporan.');
  await deleteDraft(draft.id);
  return data;
}

// Kirim semua draf yang tertunda; berhenti pada kegagalan pertama supaya
// pesan kesalahan yang tampil tetap jelas.
export async function flushDrafts() {
  const drafts = await listDrafts();
  const sent = [];
  for (const draft of drafts) {
    try {
      sent.push(await sendDraft(draft));
    } catch {
      break;
    }
  }
  return sent;
}
