// Jalankan layanan produksi: dua API (database terpisah) + dua web terpisah.
//   node server/start-all.js            -> semua layanan
//   node server/start-all.js api        -> hanya API
//   node server/start-all.js api --watch-> API dengan auto-reload (development)
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const services = [
  { group: 'api', label: 'API Petugas  ', args: ['server/index.js', 'petugas'], env: { PORT: '8787' } },
  { group: 'api', label: 'API Warga    ', args: ['server/index.js', 'warga'], env: { PORT: '8788' } },
  { group: 'web', label: 'Web Warga    ', args: ['server/portal.js', 'warga'], env: {} },
  { group: 'web', label: 'Web Petugas  ', args: ['server/portal.js', 'petugas'], env: {} },
];

const argv = process.argv.slice(2);
const only = argv.find((arg) => arg === 'api' || arg === 'web');
const watch = argv.includes('--watch');
const selected = services.filter((service) => !only || service.group === only);

const children = selected.map(({ label, args, env }) => {
  const child = spawn(process.execPath, [...(watch ? ['--watch'] : []), ...args], {
    cwd: rootDir,
    env: { ...process.env, ...env },
    stdio: 'inherit',
  });
  child.on('exit', (code) => console.log(`${label} berhenti (kode ${code}).`));
  return child;
});

const shutdown = () => {
  for (const child of children) child.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
