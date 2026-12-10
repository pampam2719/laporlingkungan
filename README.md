# LaporLingkungan

Portal pengaduan fasilitas publik: warga melaporkan kerusakan (dengan foto, lokasi, urgensi), petugas memverifikasi, menugaskan teknisi, dan menutup laporan dengan bukti perbaikan. Semua perubahan status terlihat oleh pelapor dan tercatat pada timeline publik.

## Arsitektur singkat

Dua API Node (Express) dengan **database SQLite terpisah**, plus dua frontend Vite:

| Bagian | Port | Peran |
|---|---|---|
| API Petugas | 8787 | login staf, dashboard admin/teknisi |
| API Warga | 8788 | feed publik, kirim laporan, lacak tiket |
| Web Warga | 5173 (dev) | `apps/warga` |
| Web Petugas | 5174 (dev) | `apps/petugas` |
| Portal statis | 8080 / 8081 | `server/portal.js` (hasil build, dipakai `npm start`) |

Kedua API bertukar data lewat `POST /internal/sync` dengan header `x-sync-token`; antreannya ada di tabel `sync_outbox` dan dikirim ulang otomatis setiap 4 detik. Database: `server/data/warga.db` dan `server/data/petugas.db`. Foto: `server/uploads`. Keduanya **tidak** masuk git.

## Prasyarat

- **Node 24** (lihat `.nvmrc`). `node:sqlite` masih jalur eksperimental; versi Node lain bisa berperilaku berbeda.
- npm (lockfile `package-lock.json` disertakan).

```bash
nvm use        # atau pastikan `node -v` menampilkan v24.x
npm ci
```

## Menjalankan untuk pengembangan

```bash
npm run dev:api       # dua API: petugas 8787 + warga 8788 (--watch)
npm run dev:warga     # web warga  http://127.0.0.1:5173
npm run dev:petugas   # web petugas http://127.0.0.1:5174
```

Atau dari VS Code: **Ctrl+Shift+B** (Task "Jalankan Semua"), atau **F5** untuk sekaligus membuka Chrome. Definisi task ada di `.vscode/tasks.json`, debug di `.vscode/launch.json`.

**Penting:** hanya boleh ada satu `dev:api` pada satu waktu. Menjalankan yang kedua akan menampilkan `API sudah berjalan, matikan dulu.` dan berhenti — bukan `database is locked`. Matikan yang lama dulu (`netstat -ano | findstr :8788`, lalu `taskkill /PID <pid> /T /F`).

### Akun demo (hanya saat `SEED_DEMO` tidak di-set)

| Email | Password | Peran |
|---|---|---|
| `admin@laporlingkungan.id` | `demo1234` | admin |
| `budi@laporlingkungan.id` | `demo1234` | teknisi |
| `agus@laporlingkungan.id` | `demo1234` | teknisi |

Data contoh: lima laporan (`#LPR-2026-001` … `005`) dengan timeline lengkap.

## Konfigurasi (env)

Semua opsional untuk pengembangan. Di produksi, lihat bagian Keamanan.

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | 8788 warga / 8787 petugas | port API |
| `DB_FILE` | `server/data/<peran>.db` | berkas database |
| `UPLOAD_DIR` | `server/uploads` | folder foto |
| `PEER_API_URL` | API peran pasangan | tujuan sinkronisasi |
| `SYNC_TOKEN` | `laporlingkungan-internal` | **wajib diganti di produksi** |
| `TRUST_PROXY` | _(kosong)_ | `1`/`true`/`all`/`loopback`/`uniquelocal`; hanya bila di belakang reverse proxy |
| `SEED_DEMO` | `1` | `0` = tanpa akun/laporan demo (produksi) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | — | admin pertama saat `SEED_DEMO=0` (password min. 12 karakter) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | — | WhatsApp Cloud API |
| `RESEND_API_KEY`, `NOTIFY_EMAIL_FROM` | — | e-mail via Resend |
| `NOTIFY_WEBHOOK_URL`, `NOTIFY_WEBHOOK_TOKEN` | — | webhook generik |
| `NOTIFY_INTERVAL_MS` | `15000` | interval worker notifikasi |
| `OTP_DEBUG` | `0` | `1` = kode OTP ikut di respons saat tanpa penyedia pesan |
| `RETENTION_DAYS` | `90` | masa simpan identitas pelapor |
| `LOG_LEVEL`, `LOG_FORMAT` | `info`, `text` | `debug`/`info`/`warn`/`error`, `json` |
| `SLA_SWEEP_MS` | `60000` | interval penyapu eskalasi SLA |
| `SYNC_MAX_ATTEMPTS` | `25` | batas percobaan per event sinkronisasi sebelum dianggap gagal permanen |
| `WA_VERIFY_REQUIRED` | `1` | `0` mematikan kewajiban verifikasi WhatsApp untuk laporan Darurat (mis. demo tanpa penyedia pesan) |
| `DB_DIR`, `BACKUP_DIR` | `server/data`, `server/backups` | dipakai skrip backup/restore |
| `CLEAN_UPLOADS_MIN_AGE_MINUTES` | `60` | usia minimum berkas sebelum dianggap yatim oleh `clean-uploads.js` |

Tanpa penyedia pesan, notifikasi tetap tercatat di tabel `notifications` dengan status `skipped`, jadi alur status dan UI tetap bisa diuji.

## Verifikasi WhatsApp & NIK

Laporan dengan urgensi **Darurat** tidak bisa dikirim sebelum nomornya terbukti aktif, supaya klaim mendesak tidak disalahgunakan (scam). Alurnya:

1. `POST /api/public/verify/request` `{ phone }` — mengantre kode 6 digit ke WhatsApp nomor itu (berlaku 10 menit). Tanpa penyedia pesan, respons berisi `delivery: "belum-tersedia"`, dan `devCode` hanya muncul bila `OTP_DEBUG=1`.
2. `POST /api/public/verify/confirm` `{ phone, code }` — mengembalikan `verificationToken` (sekali pakai, 30 menit).
3. `POST /api/reports` untuk Darurat wajib menyertakan `verification_token` dan `nik`.

NIK wajib untuk Darurat dan divalidasi strukturnya sesuai KTP: 16 digit, kode provinsi yang dikenal, tanggal lahir sah (ditambah 40 untuk perempuan), dan bukan digit berulang. NIK hanya disimpan untuk petugas; API publik tidak pernah mengembalikannya, dan retensi/penghapusan data ikut mengosongkannya. Aturan ini ada di `shared/lib/nik.js` sehingga form dan server memakai logika yang sama.

## Akun warga kota & laporan privat

Menu **Warga Kota** (`/warga-kota`) adalah pintu masuk laporan privat. Warga mendaftar sekali dengan nama, NIK sesuai KTP, nomor WhatsApp aktif, dan kata sandi (minimal 8 karakter). NIK menjadi identitas tunggal: satu NIK satu akun, dan NIK hanya ditampilkan tersamar (`3171••••••0001`) — NIK lengkap tidak pernah dikirim ke browser.

Setelah masuk, halaman itu menampilkan status akun dan daftar laporan privat miliknya beserta statusnya, tanpa perlu menebak PIN. Form laporan otomatis mengisi nama dan nomor dari akun, dan centang **Laporan privat** baru aktif setelah warga masuk. Sebelum masuk, centang itu dinonaktifkan dan tautan mengarah ke menu Warga Kota; API juga menolak permintaan `is_private` tanpa sesi (403), jadi gerbangnya tidak bisa dilewati dari klien.

Sesi warga memakai cookie `ll_warga` (30 hari, httpOnly) dan terpisah dari sesi petugas `ll_session`. Id akun (`resident_id`) tidak ikut disinkronkan ke database petugas karena hanya berlaku di portal warga; PIN tiket tetap dipertahankan sebagai kunci tambahan untuk membuka laporan privat lewat halaman lacak.

## Keamanan produksi (wajib)

1. `NODE_ENV=production` **menolak start** bila `SYNC_TOKEN` masih nilai bawaan atau kurang dari 16 karakter. Tanpa penjagaan ini, siapa pun yang bisa menjangkau port API dapat menulis/menghapus laporan lewat `/internal/sync`.
2. Set `SEED_DEMO=0` plus `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` agar tidak ada akun berpassword publik.
3. Isi `TRUST_PROXY` hanya bila API berada di belakang reverse proxy. Tanpa itu, `X-Forwarded-For` diabaikan sehingga IP tidak bisa dipalsukan untuk melewati rate limit.
4. Login staf dibatasi 5 percobaan gagal per email+IP per 10 menit (percobaan yang berhasil tidak dihitung); kegagalan dicatat sebagai `auth.login_failed` pada log.
5. Seluruh mutasi API memeriksa same-origin, dan setiap endpoint punya rate limit sendiri (laporan 10/jam, OTP 3 per 10 menit, hapus data 3/jam).

## Deploy (ringkas)

Contoh systemd untuk mesin Linux dengan dua API + portal statis hasil `npm run build`:

```bash
npm ci --omit=dev
SEED_DEMO=0 SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... npm run build
```

`/etc/systemd/system/laporlingkungan-api@.service`:

```ini
[Unit]
Description=LaporLingkungan API %i
After=network.target

[Service]
Type=simple
User=lapor
WorkingDirectory=/srv/laporlingkungan
EnvironmentFile=/srv/laporlingkungan/.env
ExecStart=/usr/bin/node server/index.js %i
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
systemctl enable --now laporlingkungan-api@petugas laporlingkungan-api@warga
```

`.env` produksi minimal: `NODE_ENV=production`, `SYNC_TOKEN=<32+ karakter acak, sama di kedua API>`, `SEED_DEMO=0`, `SEED_ADMIN_*`, `TRUST_PROXY=loopback`.

Reverse proxy (nginx/Caddy) meneruskan `/api` ke 8788 untuk warga dan 8787 untuk petugas, `/uploads` ke port yang sama, dan menyajikan `dist/warga` serta `dist/petugas`. **Jangan** membuka 8787/8788 langsung ke internet; cukup lewat proxy.

Cron harian:

```cron
15 2 * * * cd /srv/laporlingkungan && node server/scripts/backup.js --keep 14 >> logs/backup.log 2>&1
30 2 * * * cd /srv/laporlingkungan && node server/scripts/retention.js --role petugas >> logs/retention.log 2>&1
30 2 * * * cd /srv/laporlingkungan && node server/scripts/retention.js --role warga >> logs/retention.log 2>&1
```

## Backup dan restore

```bash
node server/scripts/backup.js --keep 14     # VACUUM INTO + rotasi
node server/scripts/restore.js --list       # daftar backup
node server/scripts/restore.js --from server/backups/warga-2026-....db
node server/scripts/restore.js --from <backup> --to server/data/warga.db --force
```

Restore memeriksa `PRAGMA integrity_check` pada sumber dan hasil, membandingkan jumlah laporan, dan menolak menimpa berkas yang sudah ada tanpa `--force`. Hentikan API dulu sebelum restore. **Foto tidak ikut di backup database** — cadangkan `server/uploads` terpisah (mis. `rsync`).

## Pemeriksaan silang dan pembersihan unggahan

```bash
node server/scripts/reconcile.js            # bandingkan status tiket di kedua portal
node server/scripts/clean-uploads.js --dry-run   # lihat foto yatim
node server/scripts/clean-uploads.js             # hapus foto yatim
```

`reconcile.js` keluar dengan kode 1 bila ada tiket yang hanya ada di satu portal atau statusnya berbeda, sehingga bisa dipasang di monitoring. Daftar ringkasnya diambil dari `GET /internal/sync/snapshot` (butuh `x-sync-token`).

Antrean sinkronisasi juga bisa dipantau dari dashboard: bila ada event gagal permanen atau antrean tertua lebih dari 5 menit, muncul peringatan dengan tombol **Kirim ulang** (`POST /api/admin/sync/retry`). Angka detailnya di `GET /api/admin/sync`.

## Retensi data pribadi

```bash
node server/scripts/retention.js --dry-run     # lihat dampaknya
node server/scripts/retention.js               # anonimkan
```

Laporan `selesai`/`ditolak` yang lebih tua dari `RETENTION_DAYS` diubah menjadi anonim (nama, nomor, detail lokasi, koordinat dihapus); statistik dan foto tetap ada.

## Pengujian

```bash
npm test          # 35 tes: kontrak API, sinkronisasi dua database, SLA, duplikat, privasi, validasi form
npm run build     # build kedua portal
```

Harness tes menyalakan dua API dengan database dan folder unggahan sementara, jadi aman dijalankan saat layanan dev hidup. CI (`.github/workflows/ci.yml`) menjalankan keduanya pada Node 24.

## Endpoint utama

- `POST /api/reports` (warga) — kirim laporan, multipart `photo`
- `GET /api/public/reports` — feed publik
- `GET /api/public/track/:code` — lacak tiket (`#LPR-...`), dengan PIN untuk laporan terkunci
- `POST /api/resident/register|login`, `POST /api/resident/logout` — akun warga kota (syarat laporan privat)
- `GET /api/resident/me|reports` — status akun dan daftar laporan privat milik sendiri
- `POST /api/public/verify/request|confirm` — verifikasi WhatsApp (kode + token) untuk laporan Darurat
- `POST /api/public/track/:code/contact/request|verify` — OTP kontak
- `GET /api/public/transparency`, `GET /api/open-data`, `GET /api/open-data/reports.csv`
- `GET /api/events` — SSE `report:new` / `report:update`
- `POST /api/auth/login` (petugas), `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/health`, `GET /api/metrics` (admin)

## Troubleshooting

| Gejala | Sebab & solusi |
|---|---|
| `API sudah berjalan, matikan dulu.` | Sudah ada API pada port itu. Matikan proses lama, lalu jalankan lagi. |
| `database is locked` | Dua proses membuka berkas DB yang sama (biasanya API lama di port lain). Hentikan semuanya, cek `netstat -ano \| findstr :8787`. |
| `SYNC_TOKEN belum aman untuk produksi.` | Set `SYNC_TOKEN` acak (sama di kedua API) atau hapus `NODE_ENV=production`. |
| Perubahan status tidak muncul di portal lain | Buka dashboard admin: peringatan sinkronisasi muncul bila antrean tertinggal. Cek baris `sync.retry`/`sync.rejected`/`sync.dead` di log, lalu jalankan `node server/scripts/reconcile.js`. |
| Draf laporan tidak terkirim | Draf tersimpan di perangkat (IndexedDB) dan muncul di halaman **Laporan Saya** dengan tombol kirim ulang. |
| Laporan privat ditolak | Pesan menyebut akun warga kota. Buka menu **Warga Kota**, daftar/masuk, lalu centang laporan privat. Akun butuh NIK 16 digit yang sah dan kata sandi minimal 8 karakter. |
| Laporan Darurat ditolak | Pesan menyebut verifikasi WhatsApp/NIK. Kirim kode lewat panel verifikasi, masukkan 6 digit, isi NIK 16 digit, lalu kirim ulang. Untuk demo tanpa penyedia pesan, set `WA_VERIFY_REQUIRED=0`. |
| Notifikasi `skipped` | Tidak ada penyedia pesan yang dikonfigurasi; isi salah satu env `WHATSAPP_*`, `RESEND_API_KEY`, atau `NOTIFY_WEBHOOK_URL`. |
