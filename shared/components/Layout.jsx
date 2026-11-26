import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { staffDashboardUrl, STAFF_LOGIN_URL } from '../lib/urls.js';
import { ArrowRight, LogOut, Menu, ShieldCheck, Ticket, Wrench, X } from './icons.jsx';

function Logo() {
  return (
    <Link to="/" className="brand" aria-label="LaporLingkungan, ke beranda">
      <span className="brand-mark brand-mark-logo">
        <img src="/logo-mark.png" alt="" width="40" height="40" />
      </span>
      <span className="brand-text">
        <strong>LaporLingkungan</strong>
        <small>Portal Warga · fasilitas publik RT/RW &amp; kampus</small>
      </span>
    </Link>
  );
}

function Header() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Logo />
        <nav className={`site-nav ${open ? 'is-open' : ''}`} aria-label="Navigasi utama">
          <NavLink to="/" end className="nav-link">
            Beranda
          </NavLink>
          <NavLink to="/lacak" className="nav-link">
            Lacak Laporan
          </NavLink>
          <NavLink to="/lapor" className="nav-link">
            Buat Laporan
          </NavLink>
          {user && (
            <a href={staffDashboardUrl(user.role)} className="nav-link nav-link-dash" target="_blank" rel="noreferrer">
              Dashboard Saya
            </a>
          )}
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <a href={staffDashboardUrl(user.role)} className="user-chip" target="_blank" rel="noreferrer">
                <span className={`avatar avatar-${user.role}`}>{user.name.slice(0, 1)}</span>
                <span className="user-chip-text">
                  <strong>{user.name}</strong>
                  <small>{user.role === 'admin' ? 'Pengurus Wilayah' : 'Teknisi Lapangan'}</small>
                </span>
              </a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} title="Keluar">
                <LogOut size={16} />
                <span className="hide-sm">Keluar</span>
              </button>
            </>
          ) : (
            <a href={STAFF_LOGIN_URL} className="btn btn-navy btn-sm" target="_blank" rel="noreferrer">
              <ShieldCheck size={16} />
              <span className="hide-sm">Portal Petugas</span>
              <span className="show-sm">Petugas</span>
            </a>
          )}
          <button
            type="button"
            className="menu-toggle"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-label="Buka menu"
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand">
          <Logo />
          <p>
            Platform pelaporan dan perbaikan fasilitas publik yang menghubungkan warga, pengurus wilayah, dan teknisi
            lapangan dalam satu alur kerja yang transparan.
          </p>
        </div>
        <div className="footer-col">
          <h4>Portal Warga</h4>
          <Link to="/">Beranda &amp; statistik</Link>
          <Link to="/lapor">Buat laporan baru</Link>
          <Link to="/lacak">Lacak kode tiket</Link>
        </div>
        <div className="footer-col">
          <h4>Portal Petugas</h4>
          <a href={STAFF_LOGIN_URL} target="_blank" rel="noreferrer">
            <ShieldCheck size={14} /> Login pengurus &amp; teknisi
          </a>
          <a href={STAFF_LOGIN_URL} target="_blank" rel="noreferrer">
            <Ticket size={14} /> Demo admin
          </a>
          <a href={STAFF_LOGIN_URL} target="_blank" rel="noreferrer">
            <Wrench size={14} /> Demo teknisi
          </a>
        </div>
        <div className="footer-col footer-note">
          <h4>Demo aplikasi</h4>
          <p>Data pada aplikasi ini adalah data contoh untuk keperluan demonstrasi.</p>
          <span className="footer-badge">
            <span className="live-dot" /> Sinkronisasi real-time aktif
          </span>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© {new Date().getFullYear()} LaporLingkungan. Dibuat untuk lingkungan yang lebih responsif.</span>
        <Link to="/lapor" className="footer-cta">
          Laporkan kerusakan <ArrowRight size={14} />
        </Link>
      </div>
    </footer>
  );
}

export default function PortalLayout() {
  return (
    <div className="app-shell">
      <Header />
      <main className="app-main">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
