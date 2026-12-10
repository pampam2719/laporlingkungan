import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DRAFTS_EVENT, deleteDraft, listDrafts, sendDraft } from '../lib/offlineDrafts.js';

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

function draftLabel(draft) {
  const title = draft.form?.title?.trim();
  return title || 'Draf laporan tanpa judul';
}

export default function MyReports() {
  const [tickets, setTickets] = useState(() => loadMyTickets());
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refreshDrafts = useCallback(async () => {
    try {
      setDrafts(await listDrafts());
    } catch {
      setDrafts([]);
    }
  }, []);

  useEffect(() => {
    const handler = () => setTickets(loadMyTickets());
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  useEffect(() => {
    refreshDrafts();
    const handler = () => refreshDrafts();
    window.addEventListener(DRAFTS_EVENT, handler);
    window.addEventListener('online', handler);
    return () => {
      window.removeEventListener(DRAFTS_EVENT, handler);
      window.removeEventListener('online', handler);
    };
  }, [refreshDrafts]);

  function remove(code) {
    setTickets(removeMyTicket(code));
  }

  async function sendOne(draft) {
    setBusy(draft.id);
    setError('');
    setMessage('');
    try {
      const result = await sendDraft(draft);
      saveMyTicket(result.ticketCode);
      setTickets(loadMyTickets());
      setMessage(`Draf terkirim dengan kode ${result.ticketCode}.`);
    } catch (err) {
      setError(err.message || 'Draf belum bisa dikirim. Coba lagi saat sinyal tersedia.');
    } finally {
      setBusy('');
      refreshDrafts();
    }
  }

  async function discardOne(draft) {
    setBusy(draft.id);
    setError('');
    try {
      await deleteDraft(draft.id);
    } catch (err) {
      setError(err.message || 'Draf tidak bisa dihapus.');
    } finally {
      setBusy('');
      refreshDrafts();
    }
  }

  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">Laporan Saya</span>
        <h1>Riwayat laporan Anda</h1>
        <p>Kode tiket yang pernah Anda kirim tersimpan di perangkat ini. Tidak ada akun yang diperlukan.</p>
      </div>
      <div className="v2-container">
        {drafts.length > 0 && (
          <article className="v2-panel" style={{ marginBottom: 16 }}>
            <h2 style={{ marginTop: 0 }}>Menunggu terkirim ({drafts.length})</h2>
            <p className="v2-muted">
              Laporan ini tersimpan di perangkat karena koneksi terputus saat mengirim. Kirim ulang saat sinyal
              tersedia; isi dan fotonya masih utuh.
            </p>
            <ul className="v2-my-reports">
              {drafts.map((draft) => (
                <li key={draft.id} className="v2-my-report-row">
                  <strong>{draftLabel(draft)}</strong>
                  <span className="v2-muted">
                    {draft.form?.location_name || draft.form?.locationName || 'Lokasi belum diisi'} ·{' '}
                    {new Date(draft.createdAt).toLocaleString('id-ID')}
                  </span>
                  <button
                    type="button"
                    className="v2-btn v2-btn-outline v2-btn-sm"
                    disabled={busy === draft.id}
                    onClick={() => sendOne(draft)}
                  >
                    {busy === draft.id ? 'Mengirim…' : 'Kirim sekarang'}
                  </button>
                  <button
                    type="button"
                    className="v2-btn v2-btn-ghost v2-btn-sm"
                    disabled={busy === draft.id}
                    onClick={() => discardOne(draft)}
                  >
                    Buang
                  </button>
                </li>
              ))}
            </ul>
          </article>
        )}

        {message && <p className="v2-muted" role="status">{message}</p>}
        {error && (
          <p className="v2-muted" role="alert" style={{ color: '#b42318' }}>
            {error}
          </p>
        )}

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
