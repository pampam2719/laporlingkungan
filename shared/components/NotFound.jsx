import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, HomeIcon as Home } from './icons.jsx';

export default function NotFound() {
  return (
    <div className="container page-narrow" style={{ textAlign: 'center', padding: '64px 0' }}>
      <span className="success-icon" style={{ background: '#fef2f2', color: '#dc2626' }}>
        <AlertTriangle size={30} />
      </span>
      <h1 style={{ marginTop: 16 }}>Halaman tidak ditemukan</h1>
      <p style={{ color: 'var(--gov-body)', maxWidth: 460, margin: '8px auto 24px' }}>
        Tautan yang Anda buka tidak tersedia atau sudah dipindahkan. Periksa kembali alamatnya, atau kembali ke
        beranda.
      </p>
      <Link to="/" className="btn btn-navy btn-lg">
        <Home size={17} /> Kembali ke Beranda
      </Link>
    </div>
  );
}