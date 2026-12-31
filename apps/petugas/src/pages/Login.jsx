import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { PUBLIC_HOME_URL } from '@shared/lib/urls.js';
import { Alert, Spinner } from '@shared/components/ui.jsx';
import { ArrowRight, Lock, ShieldCheck, Ticket, Wrench } from '@shared/components/icons.jsx';

const DEMO_ACCOUNTS = [
  {
    role: 'admin',
    label: 'Login Demo Admin',
    name: 'Sari Wulandari',
    detail: 'Koordinator kota • verifikasi & penugasan laporan',
    icon: ShieldCheck,
  },
  {
    role: 'teknisi',
    label: 'Login Demo Teknisi',
    name: 'Budi Santoso',
    detail: 'Teknisi lapangan • pengerjaan & bukti perbaikan',
    icon: Wrench,
  },
];

export default function Login() {
  const { user, loading, login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    api
      .authConfig()
      .then((cfg) => setDemoEnabled(Boolean(cfg?.demoEnabled)))
      .catch(() => setDemoEnabled(false));
  }, []);

  useEffect(() => {
    if (!loading && user) {
      navigate(user.role === 'admin' ? '/dashboard' : '/dashboard/teknisi', { replace: true });
    }
  }, [user, loading, navigate]);

  async function handleLogin(event) {
    event.preventDefault();
    setError('');
    setPending('form');
    try {
      const account = await login(email.trim(), password);
      const fallback = location.state?.from;
      const safeFallback =
        typeof fallback === 'string' && fallback.startsWith('/') && !fallback.startsWith('//') && fallback !== '/login'
          ? fallback
          : null;
      const allowedAdminPath = safeFallback && (safeFallback.startsWith('/dashboard') || safeFallback.startsWith('/akun'));
      const allowedTechPath = safeFallback && safeFallback.startsWith('/dashboard/teknisi');
      if (account.role === 'admin') {
        navigate(allowedAdminPath ? safeFallback : '/dashboard');
      } else {
        navigate(allowedTechPath ? safeFallback : '/dashboard/teknisi');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPending('');
    }
  }

  async function handleDemo(role) {
    setError('');
    setPending(role);
    try {
      const account = await demoLogin(role);
      navigate(account.role === 'admin' ? '/dashboard' : '/dashboard/teknisi');
    } catch (err) {
      setError(err.message);
    } finally {
      setPending('');
    }
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <div className="login-brand">
          <a href={PUBLIC_HOME_URL} className="login-back" target="_blank" rel="noreferrer">
            ← Kembali ke Portal Warga
          </a>
          <div className="login-brand-inner">
            <span className="login-logo">
              <img
                src={`${import.meta.env.BASE_URL}logo-mark.png`}
                alt="Logo LaporLingkungan"
                width="46"
                height="46"
              />
            </span>
            <h1>Portal Petugas<br />LaporLingkungan</h1>
            <p>
              Ruang kerja terpadu bagi pengurus kota dan teknisi lapangan untuk menindaklanjuti setiap laporan warga.
            </p>
            <ul className="login-points">
              <li>
                <ShieldCheck size={16} /> Verifikasi, atur urgensi, dan tolak laporan tidak valid dengan alasan.
              </li>
              <li>
                <Wrench size={16} /> Tugaskan teknisi dan pantau progres pengerjaan secara real-time.
              </li>
              <li>
                <Ticket size={16} /> Semua perubahan langsung tampil di portal warga.
              </li>
            </ul>
            <div className="login-quote">
              <p>“Setiap laporan yang ditindaklanjuti adalah bukti bahwa lingkungan kita dikelola bersama.”</p>
              <span>Pengurus Kota • Demo</span>
            </div>
          </div>
        </div>

        <div className="login-panel">
          <div className="login-card">
            <div className="login-head">
              <span className="login-eyebrow">Akses terproteksi</span>
              <h2>Masuk ke dashboard</h2>
              <p>
                {demoEnabled
                  ? 'Gunakan akun petugas, atau coba dengan akun demo yang sedang diaktifkan.'
                  : 'Masukkan kredensial akun petugas resmi Anda. Akses dibatasi dan setiap percobaan dicatat.'}
              </p>
            </div>

            {error && <Alert tone="error">{error}</Alert>}

            {demoEnabled && (
              <>
                <div className="demo-grid">
                  {DEMO_ACCOUNTS.map((account) => {
                    const Icon = account.icon;
                    return (
                      <button
                        key={account.role}
                        type="button"
                        className={`demo-btn demo-${account.role}`}
                        onClick={() => handleDemo(account.role)}
                        disabled={Boolean(pending)}
                      >
                        <span className="demo-icon">{pending === account.role ? <Spinner size={18} /> : <Icon size={18} />}</span>
                        <span>
                          <strong>{account.label}</strong>
                          <small>{account.name}</small>
                        </span>
                        <ArrowRight size={16} className="demo-arrow" />
                      </button>
                    );
                  })}
                </div>

                <div className="login-divider">
                  <span>atau masuk dengan akun</span>
                </div>
              </>
            )}

            <form onSubmit={handleLogin} className="login-form">
              <label className="field">
                <span className="field-label">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nama@laporlingkungan.id"
                  autoComplete="email"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
              </label>
              <button type="submit" className="btn btn-navy btn-block" disabled={Boolean(pending)}>
                {pending === 'form' ? <Spinner size={16} /> : null}
                {pending === 'form' ? 'Memeriksa akun…' : 'Masuk ke Dashboard'}
              </button>
            </form>

            <div className="login-hint">
              <strong>
                <Lock size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Keamanan Aktif
              </strong>
              <span>5× percobaan gagal akan mengunci akun selama 15 menit.</span>
              <span>Sesi berakhir otomatis setelah 30 menit tidak aktif (maks. 12 jam).</span>
            </div>

            <form method="post" action="/__gate/logout" style={{ marginTop: 10 }}>
              <button type="submit" className="btn btn-ghost btn-block btn-sm">
                <Lock size={14} /> Kunci Kembali Gerbang Petugas
              </button>
            </form>

            <a href={PUBLIC_HOME_URL} className="login-footer-link" target="_blank" rel="noreferrer">
              Kembali ke portal warga <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
