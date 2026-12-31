import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { Alert, Field, Modal, Spinner } from '@shared/components/ui.jsx';
import { ArrowRight, Key, Lock, LogOut, ShieldCheck } from '@shared/components/icons.jsx';
import { PUBLIC_HOME_URL } from '@shared/lib/urls.js';

function ChangePasswordModal({ onClose }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    if (newPassword.length < 10) {
      setError('Password baru minimal 10 karakter.');
      return;
    }
    if (newPassword !== repeat) {
      setError('Konfirmasi password baru belum sama.');
      return;
    }
    setBusy(true);
    try {
      const result = await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setRepeat('');
      const revoked = result.revokedSessions
        ? ` ${result.revokedSessions} sesi perangkat lain ikut dicabut.`
        : '';
      setNotice(`Password berhasil diganti.${revoked}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Ganti password akun"
      subtitle="Gunakan minimal 10 karakter dan jangan bagikan ke orang lain."
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Tutup
          </button>
          <button type="submit" form="self-password-form" className="btn btn-navy" disabled={busy}>
            {busy ? <Spinner size={15} /> : <Key size={15} />} Simpan Password
          </button>
        </div>
      }
    >
      <form id="self-password-form" className="account-form" onSubmit={submit}>
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        <Field label="Password lama" required htmlFor="self-current-pw">
          <input
            id="self-current-pw"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </Field>
        <Field label="Password baru" required hint="Minimal 10 karakter" htmlFor="self-new-pw">
          <input
            id="self-new-pw"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            minLength={10}
            required
          />
        </Field>
        <Field label="Ulangi password baru" required htmlFor="self-repeat-pw">
          <input
            id="self-repeat-pw"
            type="password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            autoComplete="new-password"
            minLength={10}
            required
          />
        </Field>
      </form>
    </Modal>
  );
}

export default function StaffLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [changingPassword, setChangingPassword] = useState(false);
  const dashboardPath = user?.role === 'admin' ? '/dashboard' : '/dashboard/teknisi';

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell staff-shell">
      <div className="staff-ribbon">
        <strong>Portal Petugas</strong> · akses terbatas · gerbang terenkripsi · sesi 30 mnt idle
      </div>
      <header className="site-header staff-header">
        <div className="container header-inner">
          <a
            href={PUBLIC_HOME_URL}
            className="brand"
            aria-label="LaporLingkungan, ke portal warga"
            target="_blank"
            rel="noreferrer"
          >
            <span className="brand-mark brand-mark-logo">
              <img src={`${import.meta.env.BASE_URL}logo-mark.png`} alt="" width="40" height="40" />
            </span>
            <span className="brand-text">
              <strong>LaporLingkungan</strong>
              <small>Portal Petugas</small>
            </span>
          </a>

          {user && (
            <nav className="site-nav staff-nav" aria-label="Navigasi portal petugas">
              <NavLink to={dashboardPath} className="nav-link">
                Dashboard
              </NavLink>
              {user.role === 'admin' && (
                <NavLink to="/akun" className="nav-link">
                  Kelola Akun
                </NavLink>
              )}
              <a href={PUBLIC_HOME_URL} className="nav-link" target="_blank" rel="noreferrer">
                Portal Warga
              </a>
            </nav>
          )}

          <div className="header-actions">
            <span className="staff-badge">
              <ShieldCheck size={14} /> Area Terproteksi
            </span>
            {user && (
              <>
                <span className="user-chip">
                  <span className={`avatar avatar-${user.role}`}>{user.name.slice(0, 1)}</span>
                  <span className="user-chip-text">
                    <strong>{user.name}</strong>
                    <small>{user.role === 'admin' ? 'Pengurus Kota' : 'Teknisi Lapangan'}</small>
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setChangingPassword(true)}
                  title="Ganti password akun"
                >
                  <Key size={15} />
                  <span className="hide-sm">Password</span>
                </button>
                <form method="post" action="/__gate/logout" style={{ display: 'inline' }}>
                  <button type="submit" className="btn btn-ghost btn-sm" title="Kunci kembali gerbang portal petugas">
                    <Lock size={15} />
                    <span className="hide-sm">Kunci</span>
                  </button>
                </form>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
                  <LogOut size={16} />
                  <span className="hide-sm">Keluar</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>

      <footer className="staff-footer">
        <div className="container staff-footer-inner">
          <span>© {new Date().getFullYear()} LaporLingkungan · Portal Petugas — data tersinkron real-time dengan Portal Warga.</span>
          <a href={PUBLIC_HOME_URL} target="_blank" rel="noreferrer">
            Buka Portal Warga <ArrowRight size={13} />
          </a>
        </div>
      </footer>

      {changingPassword && <ChangePasswordModal onClose={() => setChangingPassword(false)} />}
    </div>
  );
}
