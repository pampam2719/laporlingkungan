// Harness test: menyalakan dua API (warga & petugas) dengan database dan folder
// unggahan sementara, lalu mematikannya kembali. Tidak menyentuh server/data
// maupun server/uploads sehingga aman dijalankan saat layanan demo hidup.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SYNC_TOKEN = 'test-sync-token';

// PNG 1x1 piksel; server hanya memeriksa MIME type, bukan isi gambar.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function pngBlob() {
  return new Blob([PNG], { type: 'image/png' });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(base, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(100);
  }
  throw new Error(`API ${base} tidak siap: ${lastError?.message || 'timeout'}`);
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // proses sudah berhenti
      }
      resolve();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill();
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

// Polling sederhana untuk hal yang sifatnya asinkron (antrean sync, dsb).
export async function waitFor(check, { timeoutMs = 15000, intervalMs = 100, label = 'kondisi' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Menunggu ${label} melebihi ${timeoutMs} ms${lastError ? `: ${lastError.message}` : ''}`);
}

export async function startPair() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laporlingkungan-'));
  const ports = { warga: await freePort(), petugas: await freePort() };
  const bases = {
    warga: `http://127.0.0.1:${ports.warga}`,
    petugas: `http://127.0.0.1:${ports.petugas}`,
  };
  const children = [];
  const output = [];

  for (const role of ['warga', 'petugas']) {
    const peer = role === 'warga' ? ports.petugas : ports.warga;
    const child = spawn(process.execPath, ['server/index.js', role], {
      cwd: projectRoot,
      env: {
        ...process.env,
        PORT: String(ports[role]),
        DB_FILE: path.join(tmpDir, `${role}.db`),
        UPLOAD_DIR: path.join(tmpDir, 'uploads'),
        PEER_API_URL: `http://127.0.0.1:${peer}`,
        SYNC_TOKEN,
        LOG_LEVEL: 'error',
        // Penyapu SLA dipercepat agar eskalasi otomatis bisa diuji tanpa menunggu 60 detik.
        SLA_SWEEP_MS: '800',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => output.push(String(chunk)));
    child.stderr.on('data', (chunk) => output.push(String(chunk)));
    children.push(child);
  }

  try {
    // Di Windows, initDb (schema + seed) bisa memakan 6-10 detik per API, dan
    // node --test menjalankan beberapa berkas uji secara paralel sehingga mesin
    // harus menyalakan banyak API sekaligus. Beri ruang 60 detik agar tidak
    // gagal karena lambat, bukan karena rusak.
    await Promise.all([waitForHealth(bases.warga, 60000), waitForHealth(bases.petugas, 60000)]);
  } catch (error) {
    await Promise.all(children.map(stopChild));
    throw new Error(`${error.message}\n--- output API ---\n${output.join('')}`);
  }

  return {
    ...bases,
    tmpDir,
    syncToken: SYNC_TOKEN,
    async stop() {
      await Promise.all(children.map(stopChild));
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        // Windows kadang masih mengunci berkas WAL sesaat setelah proses anak
        // dimatikan. Folder berada di temp OS, jadi aman dibiarkan terhapus
        // belakangan oleh sistem.
      }
    },
  };
}

export function json(res) {
  return res.json().catch(() => ({}));
}

export async function login(base, role) {
  const res = await fetch(`${base}/api/auth/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) throw new Error(`Login demo "${role}" gagal: HTTP ${res.status}`);
  const cookie = res.headers.getSetCookie()[0]?.split(';')[0];
  const body = await json(res);
  return { cookie, user: body.user };
}

// Daftarkan akun warga kota dan kembalikan cookie sesinya, karena laporan
// privat hanya bisa dikirim oleh warga yang sudah masuk.
export async function registerResident(base, overrides = {}) {
  const res = await fetch(`${base}/api/resident/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Warga Terdaftar Uji',
      nik: '3171232304450001',
      phone: '081200001111',
      password: 'rahasia123',
      ...overrides,
    }),
  });
  const cookie = res.headers.getSetCookie?.()[0]?.split(';')[0];
  const body = await json(res);
  return { res, body, cookie, headers: cookie ? { cookie } : {} };
}

export function createReport(base, overrides = {}, options = {}) {
  const form = new FormData();
  const fields = {
    title: 'Lampu taman padam sejak dua malam',
    category: 'Penerangan',
    locationName: 'Jl. Anggrek RT 04',
    locationDetail: 'Dekat pos ronda',
    urgency: 'Sedang',
    description: 'Lampu padam sehingga gang menjadi gelap.',
    reporterName: 'Warga Uji',
    reporterPhone: '0812-0000-1111',
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('photo', pngBlob(), 'bukti.png');
  return fetch(`${base}/api/reports`, { method: 'POST', body: form, headers: options.headers });
}
