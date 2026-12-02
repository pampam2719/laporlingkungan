import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu, Search, User, X } from './icons.jsx';
import { STAFF_LOGIN_URL } from '@shared/lib/urls.js';

const NAV = [
  { to: '/', label: 'Buat Laporan', end: true },
  { to: '/lacak', label: 'Pantau Tiket' },
  { to: '/peta', label: 'Peta Aduan' },
  { to: '/transparansi', label: 'Statistik' },
];

export default function PortalLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="v2-page v2-shell">
      <a className="v2-skip" href="#konten-utama">
        Lewati ke konten utama
      </a>

      <div className="v2-nav-wrap">
        <header className="v2-nav" role="banner">
          <Link to="/" className="v2-brand" aria-label="Beranda LaporLingkungan">
            <span className="v2-brand-mark" aria-hidden="true">
              <img src="/logo-mark.png" alt="" width="22" height="22" />
            </span>
            <span className="v2-brand-text">
              <strong>LaporLingkungan</strong>
              <small>Layanan aspirasi &amp; pengaduan kota</small>
            </span>
          </Link>

          <button
            type="button"
            className="v2-nav-toggle"
            aria-expanded={open}
            aria-controls="v2-menu"
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>

          <nav
            id="v2-menu"
            className={`v2-nav-links${open ? ' is-open' : ''}`}
            aria-label="Navigasi utama"
          >
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `v2-nav-link${isActive ? ' is-active' : ''}`
                }
                onClick={() => setOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="v2-nav-actions">
            <Link to="/laporan-saya" className="v2-btn v2-btn-ghost" onClick={() => setOpen(false)}>
              Laporan Saya
            </Link>
            <Link to="/lacak" className="v2-btn v2-btn-outline" onClick={() => setOpen(false)}>
              <Search size={15} />
              Cek Kode Tiket
            </Link>
            <a
              href={STAFF_LOGIN_URL}
              target="_blank"
              rel="noreferrer"
              className="v2-btn v2-btn-solid"
            >
              <User size={15} />
              Masuk Akun
            </a>
          </div>
        </header>
      </div>

      <main id="konten-utama" className="v2-main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="v2-footer">
        <div className="v2-container v2-footer-inner">
          <div>
            <p className="v2-footer-call">
              Jangan Takut Lapor, Semua Layanan Gratis! Mari saling menjaga dan mendukung demi menciptakan lingkungan yang aman agar kita bisa bertumbuh dan berkembang bersama.
            </p>
            <p className="v2-muted" style={{ marginTop: 10, fontSize: 14 }}>
              Bantuan darurat: <a href="tel:112">112</a> &middot; Pengurus kota:
              <a href="tel:081211002200"> 0812-1100-2200</a>
            </p>
          </div>
          <div className="v2-footer-col">
            <h3>Navigasi</h3>
            <Link to="/">Buat Laporan</Link>
            <Link to="/lacak">Pantau Tiket</Link>
            <Link to="/peta">Peta Aduan</Link>
            <Link to="/transparansi">Statistik</Link>
          </div>
          <div className="v2-footer-col">
            <h3>Informasi</h3>
            <Link to="/privasi">Kebijakan Privasi</Link>
            <Link to="/panduan">Panduan Pengguna</Link>
            <Link to="/faq">FAQ</Link>
            <Link to="/tentang">Tentang</Link>
            <Link to="/transparansi">Transparansi Publik</Link>
            <Link to="/laporan-saya">Laporan Saya</Link>
            <a href={STAFF_LOGIN_URL} target="_blank" rel="noreferrer">
              Portal Petugas
            </a>
          </div>
        </div>
        <div className="v2-container v2-footer-bottom">
          <span>&copy; {new Date().getFullYear()} LaporLingkungan. Dibuat untuk kota yang lebih responsif.</span>
          <span>
            <Link to="/privasi">Privasi</Link> &middot; <Link to="/panduan">Panduan</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
