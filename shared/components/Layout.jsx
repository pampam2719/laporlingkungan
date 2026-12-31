import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu, ShieldCheck, X } from './icons.jsx';
import { STAFF_LOGIN_URL } from '@shared/lib/urls.js';

const NAV = [
  { to: '/', label: 'Beranda', end: true },
  { to: '/lacak', label: 'Lacak Tiket' },
  { to: '/transparansi', label: 'Statistik Publik' },
];

export default function PortalLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <div className="gov-app">
      <a className="gov-skip" href="#konten-utama">
        Lewati ke konten utama
      </a>

      <div className="gov-topbar">
        <div className="gov-shell gov-topbar-inner">
          <span className="gov-topbar-flag" aria-hidden="true" />
          <p>
            Portal Resmi Layanan Aspirasi &amp; Pengaduan Lingkungan
            <span aria-hidden="true"> &bull; </span>Aktif 24 Jam
            <span aria-hidden="true"> &bull; </span>Bebas Biaya
          </p>
        </div>
      </div>

      <header className="gov-header" role="banner">
        <div className="gov-shell gov-header-inner">
          <Link to="/" className="gov-brand" aria-label="Beranda LaporLingkungan">
            <span className="gov-brand-mark" aria-hidden="true">
              <img src="/logo-mark.png" alt="" width="24" height="24" />
            </span>
            <span className="gov-brand-text">
              <strong>LaporLingkungan</strong>
              <small>Portal aspirasi &amp; pengaduan lingkungan</small>
            </span>
          </Link>

          <nav
            id="gov-menu"
            className={`gov-nav${open ? ' is-open' : ''}`}
            aria-label="Navigasi utama"
          >
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `gov-nav-link${isActive ? ' is-active' : ''}`}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
            <Link to="/#alur" className="gov-nav-link" onClick={() => setOpen(false)}>
              Alur Layanan
            </Link>
          </nav>

          <div className="gov-header-actions">
            <Link to="/lacak" className="gov-btn gov-btn-outline">
              Cek Status Laporan
            </Link>
            <a
              href={STAFF_LOGIN_URL}
              target="_blank"
              rel="noreferrer"
              className="gov-btn gov-btn-primary"
            >
              Portal Petugas
            </a>
            <button
              type="button"
              className="gov-nav-toggle"
              aria-expanded={open}
              aria-controls="gov-menu"
              aria-label={open ? 'Tutup menu' : 'Buka menu'}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <main id="konten-utama" className="gov-main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="gov-footer">
        <div className="gov-shell gov-footer-inner">
          <div>
            <Link to="/" className="gov-footer-brand">
              <span className="gov-brand-mark" aria-hidden="true">
                <img src="/logo-mark.png" alt="" width="22" height="22" />
              </span>
              <span>
                <strong>LaporLingkungan</strong>
                <small>Portal Resmi Pemerintah Kota</small>
              </span>
            </Link>
            <p className="gov-footer-desc">
              Kanal resmi warga untuk melaporkan masalah lingkungan, mengusulkan perbaikan, dan
              memantau tindak lanjut layanan kota secara terbuka.
            </p>
            <p className="gov-footer-quote">
              Mari saling menjaga dan mendukung demi menciptakan lingkungan yang aman agar kita bisa
              bertumbuh dan berkembang bersama.
            </p>
          </div>

          <div>
            <h3>Tautan Cepat</h3>
            <nav className="gov-footer-links" aria-label="Tautan cepat">
              <Link to="/panduan">Panduan Melapor</Link>
              <Link to="/privasi">Kebijakan Privasi &amp; Perlindungan Pelapor</Link>
              <Link to="/faq">Pertanyaan Umum (FAQ)</Link>
              <a href={STAFF_LOGIN_URL} target="_blank" rel="noreferrer">
                Portal Petugas
              </a>
            </nav>
          </div>

          <div>
            <h3>Kontak Bantuan &amp; Darurat</h3>
            <div className="gov-footer-contact">
              <p>
                <strong>Nomor darurat 24 jam:</strong>
              </p>
              <ul className="gov-footer-emergency">
                <li>
                  Layanan Darurat Terpadu <a href="tel:112">112</a>
                </li>
                <li>
                  Ambulans <a href="tel:118">118</a>
                </li>
                <li>
                  Polisi <a href="tel:110">110</a>
                </li>
                <li>
                  Pemadam Kebakaran <a href="tel:113">113</a>
                </li>
              </ul>
              <p>
                <ShieldCheck size={13} /> Semua layanan bebas biaya.
              </p>
            </div>
          </div>
        </div>

        <div className="gov-shell gov-footer-bottom">
          <span>
            &copy; {new Date().getFullYear()} LaporLingkungan. Dibuat untuk kota yang lebih
            responsif.
          </span>
          <span>
            <Link to="/privasi">Privasi</Link> &middot; <Link to="/panduan">Panduan</Link>{' '}
            &middot; <Link to="/tentang">Tentang</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
