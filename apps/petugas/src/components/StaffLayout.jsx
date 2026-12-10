import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import { ArrowRight, LogOut, ShieldCheck } from '@shared/components/icons.jsx';
import { PUBLIC_HOME_URL } from '@shared/lib/urls.js';

export default function StaffLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const dashboardPath = user?.role === 'admin' ? '/dashboard' : '/dashboard/teknisi';

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell staff-shell">
      <div className="staff-ribbon">
        <strong>Portal Petugas</strong> · akses terbatas · tersinkron real-time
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
                <>
                  <NavLink to="/akun" className="nav-link">
                    Kelola Akun
                  </NavLink>
                  <NavLink to="/database" className="nav-link">
                    Database
                  </NavLink>
                </>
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
    </div>
  );
}
