import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/api.js';
import { Alert, Field, Spinner, StatusBadge } from '@shared/components/ui.jsx';
import { CheckCircle, ShieldCheck } from '@shared/components/icons.jsx';
import { nikError, sanitizeNik } from '@shared/lib/nik.js';
import { PHONE_DIGITS_MAX, sanitizePhoneDigits } from '@shared/lib/format.js';

const EMPTY_REGISTER = {
  name: '',
  nik: '',
  phone: '',
  email: '',
  address: '',
  password: '',
  confirm: '',
};

// Halaman akun warga kota: syarat untuk mengirim laporan privat dan tempat
// melihat laporan privat milik sendiri tanpa menebak PIN tiket.
export default function WargaKota() {
  const [resident, setResident] = useState(null);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('masuk');
  const [register, setRegister] = useState(EMPTY_REGISTER);
  const [login, setLogin] = useState({ nik: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadReports = useCallback(async () => {
    try {
      const data = await api.residentReports();
      setReports(data.reports || []);
    } catch {
      setReports([]);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.residentMe();
      setResident(me.resident);
      if (me.resident) await loadReports();
      else setReports([]);
    } catch {
      setResident(null);
    } finally {
      setLoading(false);
    }
  }, [loadReports]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function updateRegister(patch) {
    setRegister((prev) => ({ ...prev, ...patch }));
    setFieldErrors((prev) => {
      const next = { ...prev };
      Object.keys(patch).forEach((key) => delete next[key]);
      return next;
    });
  }

  function validateRegister() {
    const errors = {};
    if (register.name.trim().length < 3) errors.name = 'Nama lengkap minimal 3 karakter.';
    const nikMessage = nikError(register.nik);
    if (nikMessage) errors.nik = nikMessage;
    if (!/^[0-9]{8,16}$/.test(register.phone)) errors.phone = 'Nomor WhatsApp harus 8-16 digit angka.';
    if (register.email.trim() && !/^\S+@\S+\.\S+$/.test(register.email.trim())) {
      errors.email = 'Format email tidak valid.';
    }
    if (register.password.length < 8) errors.password = 'Kata sandi minimal 8 karakter.';
    if (register.password !== register.confirm) errors.confirm = 'Ulangi kata sandi dengan benar.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function submitRegister(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!validateRegister()) return;
    setBusy(true);
    try {
      const result = await api.residentRegister({
        name: register.name.trim(),
        nik: sanitizeNik(register.nik),
        phone: register.phone,
        email: register.email.trim(),
        address: register.address.trim(),
        password: register.password,
      });
      setResident(result.resident);
      setRegister(EMPTY_REGISTER);
      setMessage('Akun warga kota dibuat. Sekarang Anda bisa mengirim laporan privat.');
      await loadReports();
    } catch (err) {
      setError(err.message || 'Pendaftaran belum berhasil.');
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await api.residentLogin({ nik: login.nik.trim(), password: login.password });
      setResident(result.resident);
      setLogin({ nik: '', password: '' });
      setMessage(`Selamat datang kembali, ${result.resident.name}.`);
      await loadReports();
    } catch (err) {
      setError(err.message || 'Tidak bisa masuk.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await api.residentLogout();
      setResident(null);
      setReports([]);
      setMode('masuk');
      setMessage('Anda sudah keluar dari akun warga kota.');
    } catch (err) {
      setError(err.message || 'Gagal keluar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">Warga Kota</span>
        <h1>Akun warga kota untuk laporan privat</h1>
        <p>
          Laporan privat (misalnya dugaan pungli atau masalah yang menyangkut tetangga) hanya bisa dikirim oleh
          warga kota yang sudah terdaftar. Daftar sekali dengan NIK sesuai KTP dan nomor WhatsApp aktif, lalu
          kirim laporan tanpa perlu membuka identitas Anda ke publik.
        </p>
      </div>

      <div className="v2-container">
        {error && (
          <Alert tone="error" title="Perlu diperiksa">
            {error}
          </Alert>
        )}
        {message && (
          <p className="v2-muted" role="status">
            {message}
          </p>
        )}

        {loading ? (
          <article className="v2-panel" role="status">
            <Spinner size={16} /> Memeriksa status akun…
          </article>
        ) : resident ? (
          <>
            <article className="v2-panel">
              <h2 style={{ marginTop: 0 }}>
                <ShieldCheck size={20} /> Akun terdaftar
              </h2>
              <ul className="v2-my-reports">
                <li className="v2-my-report-row">
                  <strong>Nama</strong>
                  <span className="v2-muted">{resident.name}</span>
                </li>
                <li className="v2-my-report-row">
                  <strong>NIK</strong>
                  <span className="v2-muted">{resident.nikMasked}</span>
                </li>
                <li className="v2-my-report-row">
                  <strong>WhatsApp</strong>
                  <span className="v2-muted">{resident.phone}</span>
                </li>
                <li className="v2-my-report-row">
                  <strong>Alamat</strong>
                  <span className="v2-muted">{resident.address || 'Belum diisi'}</span>
                </li>
              </ul>
              <p className="v2-muted">
                <CheckCircle size={16} /> Anda memenuhi syarat laporan privat. Centang “Laporan privat” saat
                membuat laporan baru.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Link to="/lapor" className="v2-btn v2-btn-outline">
                  Buat laporan baru
                </Link>
                <button type="button" className="v2-btn v2-btn-ghost" onClick={logout} disabled={busy}>
                  Keluar dari akun
                </button>
              </div>
            </article>

            <article className="v2-panel" style={{ marginTop: 16 }}>
              <h2 style={{ marginTop: 0 }}>Laporan privat saya</h2>
              {reports.length === 0 ? (
                <p className="v2-muted">
                  Belum ada laporan privat. Laporan privat tidak tampil di beranda atau peta publik; Anda bisa
                  memantau statusnya di sini.
                </p>
              ) : (
                <ul className="v2-my-reports">
                  {reports.map((report) => (
                    <li key={report.ticket_code} className="v2-my-report-row">
                      <strong>{report.title}</strong>
                      <span className="v2-muted">
                        {report.ticket_code} · {report.category} ·{' '}
                        {new Date(report.created_at).toLocaleDateString('id-ID')}
                      </span>
                      <StatusBadge status={report.status} />
                      <Link
                        to={`/lacak?ticket=${encodeURIComponent(report.ticket_code)}`}
                        className="v2-btn v2-btn-outline v2-btn-sm"
                      >
                        Lacak
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </>
        ) : (
          <article className="v2-panel">
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button
                type="button"
                className={`v2-btn ${mode === 'masuk' ? 'v2-btn-outline' : 'v2-btn-ghost'}`}
                onClick={() => setMode('masuk')}
                aria-pressed={mode === 'masuk'}
              >
                Masuk
              </button>
              <button
                type="button"
                className={`v2-btn ${mode === 'daftar' ? 'v2-btn-outline' : 'v2-btn-ghost'}`}
                onClick={() => setMode('daftar')}
                aria-pressed={mode === 'daftar'}
              >
                Daftar warga kota
              </button>
            </div>

            {mode === 'masuk' ? (
              <form onSubmit={submitLogin} noValidate>
                <Field label="NIK atau nomor WhatsApp" required htmlFor="warga-nik">
                  <input
                    id="warga-nik"
                    type="text"
                    value={login.nik}
                    onChange={(event) => setLogin((prev) => ({ ...prev, nik: event.target.value }))}
                    placeholder="16 digit NIK atau 08xxxxxxxxxx"
                    autoComplete="username"
                  />
                </Field>
                <Field label="Kata sandi" required htmlFor="warga-password">
                  <input
                    id="warga-password"
                    type="password"
                    value={login.password}
                    onChange={(event) => setLogin((prev) => ({ ...prev, password: event.target.value }))}
                    autoComplete="current-password"
                  />
                </Field>
                <button type="submit" className="v2-btn v2-btn-outline" disabled={busy}>
                  {busy ? <Spinner size={14} /> : <ShieldCheck size={16} />} Masuk
                </button>
                <p className="v2-muted" style={{ marginTop: 12 }}>
                  Belum punya akun? Pilih <strong>Daftar warga kota</strong>.
                </p>
              </form>
            ) : (
              <form onSubmit={submitRegister} noValidate>
                <Field label="Nama lengkap" required htmlFor="daftar-nama" error={fieldErrors.name}>
                  <input
                    id="daftar-nama"
                    type="text"
                    value={register.name}
                    onChange={(event) => updateRegister({ name: event.target.value })}
                    placeholder="Sesuai KTP"
                    autoComplete="name"
                  />
                </Field>
                <Field
                  label="NIK (sesuai KTP)"
                  required
                  htmlFor="daftar-nik"
                  error={fieldErrors.nik}
                  hint="16 digit: kode wilayah (6), tanggal lahir (6), nomor urut (4)"
                >
                  <input
                    id="daftar-nik"
                    type="text"
                    value={register.nik}
                    onChange={(event) => updateRegister({ nik: sanitizeNik(event.target.value) })}
                    placeholder="16 digit"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={16}
                  />
                </Field>
                <Field
                  label="Nomor WhatsApp"
                  required
                  htmlFor="daftar-phone"
                  error={fieldErrors.phone}
                  hint="Dipakai untuk kabar status laporan"
                >
                  <input
                    id="daftar-phone"
                    type="tel"
                    value={register.phone}
                    onChange={(event) => updateRegister({ phone: sanitizePhoneDigits(event.target.value) })}
                    placeholder="081234567890"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={PHONE_DIGITS_MAX}
                    autoComplete="tel"
                  />
                </Field>
                <Field label="Alamat (opsional)" htmlFor="daftar-address" hint="RT/RW atau kelurahan">
                  <input
                    id="daftar-address"
                    type="text"
                    value={register.address}
                    onChange={(event) => updateRegister({ address: event.target.value })}
                    placeholder="Contoh: RT 03 RW 05, Kelurahan Sukomulyo"
                    maxLength={160}
                  />
                </Field>
                <Field label="Email (opsional)" htmlFor="daftar-email" error={fieldErrors.email}>
                  <input
                    id="daftar-email"
                    type="email"
                    value={register.email}
                    onChange={(event) => updateRegister({ email: event.target.value })}
                    placeholder="nama@contoh.id"
                    autoComplete="email"
                  />
                </Field>
                <Field
                  label="Kata sandi"
                  required
                  htmlFor="daftar-password"
                  error={fieldErrors.password}
                  hint="Minimal 8 karakter"
                >
                  <input
                    id="daftar-password"
                    type="password"
                    value={register.password}
                    onChange={(event) => updateRegister({ password: event.target.value })}
                    autoComplete="new-password"
                  />
                </Field>
                <Field label="Ulangi kata sandi" required htmlFor="daftar-confirm" error={fieldErrors.confirm}>
                  <input
                    id="daftar-confirm"
                    type="password"
                    value={register.confirm}
                    onChange={(event) => updateRegister({ confirm: event.target.value })}
                    autoComplete="new-password"
                  />
                </Field>
                <button type="submit" className="v2-btn v2-btn-outline" disabled={busy}>
                  {busy ? <Spinner size={14} /> : <ShieldCheck size={16} />} Daftar sebagai warga kota
                </button>
                <p className="v2-muted" style={{ marginTop: 12 }}>
                  Data akun hanya dipakai untuk memverifikasi bahwa Anda warga kota dan tidak ditampilkan ke
                  publik. Baca <Link to="/privasi">kebijakan privasi</Link>.
                </p>
              </form>
            )}
          </article>
        )}
      </div>
    </>
  );
}
