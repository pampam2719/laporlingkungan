import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const STORAGE_KEY = 'laporlingkungan:my-tickets';

export function loadMyTickets() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveMyTicket(code) {
  if (!code) return;
  const list = loadMyTickets();
  if (!list.includes(code)) {
    list.unshift(code);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 50)));
    } catch {
      // ignore
    }
  }
}

export function removeMyTicket(code) {
  const list = loadMyTickets().filter((c) => c !== code);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  return list;
}

export default function MyReports() {
  const [tickets, setTickets] = useState(() => loadMyTickets());

  useEffect(() => {
    const handler = () => setTickets(loadMyTickets());
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  function remove(code) {
    setTickets(removeMyTicket(code));
  }

  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">Laporan Saya</span>
        <h1>Riwayat laporan Anda</h1>
        <p>Kode tiket yang pernah Anda kirim tersimpan di perangkat ini. Tidak ada akun yang diperlukan.</p>
      </div>
      <div className="v2-container">
        <article className="v2-panel">
          {tickets.length === 0 ? (
            <p className="v2-muted">
              Belum ada laporan tersimpan. Setelah mengirim laporan, kode tiketnya otomatis muncul di sini.
            </p>
          ) : (
            <ul className="v2-my-reports">
              {tickets.map((code) => (
                <li key={code} className="v2-my-report-row">
                  <Link to={`/lacak?ticket=${encodeURIComponent(code)}`} className="v2-btn v2-btn-outline">
                    {code}
                  </Link>
                  <span className="v2-muted">Lacak status &amp; beri rating</span>
                  <button type="button" className="v2-btn v2-btn-ghost v2-btn-sm" onClick={() => remove(code)}>
                    Hapus
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p style={{ marginTop: 20 }}>
            <Link to="/lapor">Buat laporan baru</Link> · <Link to="/">Kembali ke beranda</Link>
          </p>
        </article>
      </div>
    </>
  );
}
