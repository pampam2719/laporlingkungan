import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@shared/api.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';
import { formatDateTime, statusMeta, timeAgo, urgencyMeta } from '@shared/lib/format.js';
import {
  Alert,
  CopyButton,
  EmptyState,
  LoadingCard,
  LivePill,
  PhotoCompare,
  Spinner,
  StatusBadge,
} from '@shared/components/ui.jsx';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle,
  Clock,
  MapPin,
  Phone,
  Search,
  Ticket,
  User,
  Wrench,
} from '@shared/components/icons.jsx';

export function Timeline({ items }) {
  return (
    <ol className="timeline">
      {items.map((item, index) => {
        const meta = item.status_to ? statusMeta(item.status_to) : null;
        const isLast = index === items.length - 1;
        return (
          <li key={item.id} className={`timeline-item ${isLast ? 'is-last' : ''}`}>
            <span className={`timeline-dot dot-${meta?.tone || 'neutral'}`}>
              {isLast ? <CheckCircle size={13} /> : null}
            </span>
            <div className="timeline-content">
              <div className="timeline-head">
                <strong>{item.action}</strong>
                <time>{formatDateTime(item.created_at)}</time>
              </div>
              {item.note && <p>{item.note}</p>}
              <span className="timeline-actor">
                <User size={13} /> {item.actor_name}
                {meta && <em>• {meta.label}</em>}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function Track() {
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('ticket') || '');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [supportCount, setSupportCount] = useState(null);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportError, setSupportError] = useState('');
  const [pin, setPin] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const fetchTicket = useCallback(async (code, silent = false) => {
    if (!code) return;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const response = await api.track(code);
      setData((prev) => {
        if (silent && response.locked && prev && !prev.locked && prev.report?.ticket_code === response.report?.ticket_code) {
          return prev;
        }
        return response;
      });
      setSupportCount(response.report.support_count ?? 0);
      setError('');
    } catch (err) {
      if (!silent) {
        setData(null);
        setError(err.message);
      }
    } finally {
      if (!silent) setLoading(false);
      setSearched(true);
    }
  }, []);

  async function unlockTicket(event) {
    event.preventDefault();
    if (!data?.report?.ticket_code) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const response = await api.unlockReport(data.report.ticket_code, pin);
      setData(response);
      setSupportCount(response.report.support_count ?? 0);
    } catch (err) {
      setUnlockError(err.message);
    } finally {
      setUnlockBusy(false);
    }
  }

  const ticketParam = params.get('ticket') || '';

  useEffect(() => {
    if (ticketParam) fetchTicket(ticketParam);
  }, [ticketParam, fetchTicket]);

  const connected = useLiveUpdates(
    useCallback(
      (event) => {
        if (!ticketParam) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.ticketCode && payload.ticketCode.toUpperCase() === ticketParam.toUpperCase()) {
            fetchTicket(ticketParam, true);
          }
        } catch {
          /* ignore malformed events */
        }
      },
      [ticketParam, fetchTicket]
    )
  );

  async function addSupport() {
    if (!data?.report) return;
    setSupportBusy(true);
    setSupportError('');
    try {
      const response = await api.supportReport(data.report.ticket_code);
      setSupportCount(response.supportCount);
    } catch (err) {
      setSupportError(err.message);
    } finally {
      setSupportBusy(false);
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    const code = input.trim();
    if (!code) {
      setError('Masukkan kode tiket terlebih dahulu.');
      setData(null);
      return;
    }
    setParams({ ticket: code.startsWith('#') ? code : `#${code}` });
    fetchTicket(code);
  }

  const report = data?.report;

  return (
    <div className="container page">
      <div className="page-head track-head">
        <div>
          <span className="eyebrow eyebrow-light">Portal warga</span>
          <h1>Lacak Laporan Anda</h1>
          <p>Masukkan kode tiket untuk melihat timeline penanganan, teknisi yang bertugas, dan bukti perbaikan.</p>
        </div>
        <LivePill connected={connected} />
      </div>

      <form className="track-form" onSubmit={onSubmit}>
        <span className="track-icon">
          <Ticket size={22} />
        </span>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Contoh: #LPR-2026-004"
          aria-label="Kode tiket"
          autoComplete="off"
        />
        <button type="submit" className="btn btn-navy" disabled={loading}>
          {loading ? <Spinner size={16} /> : <Search size={17} />}
          {loading ? 'Mencari…' : 'Lacak'}
        </button>
      </form>

      <p className="track-hint">
        Belum punya kode tiket?{' '}
        <Link to="/lapor">
          Buat laporan baru <ArrowRight size={13} />
        </Link>{' '}
        — kode tiket muncul otomatis setelah laporan dikirim.
      </p>

      {error && (
        <Alert tone="error" title="Tidak ditemukan">
          {error}
        </Alert>
      )}

      {loading && !report && <LoadingCard text="Mencari laporan…" />}

      {!loading && !report && !error && (
        <div className="track-placeholder">
          <EmptyState
            title={searched ? 'Laporan tidak ditemukan' : 'Laporan Anda akan tampil di sini'}
            text="Gunakan kode tiket persis seperti yang diberikan saat melapor, termasuk tanda # (huruf besar/kecil tidak berpengaruh)."
          />
          <div className="track-samples">
            <span>Coba contoh kode demo:</span>
            <button type="button" onClick={() => setInput('#LPR-2026-001')}>
              #LPR-2026-001
            </button>
            <button type="button" onClick={() => setInput('#LPR-2026-002')}>
              #LPR-2026-002
            </button>
            <button type="button" onClick={() => setInput('#LPR-2026-005')}>
              #LPR-2026-005
            </button>
          </div>
        </div>
      )}

      {report && data?.locked && (
        <div className="panel" style={{ maxWidth: 460, margin: '24px auto' }}>
          <div className="panel-head">
            <h3>Laporan Terkunci</h3>
            <span className="ticket-code">{report.ticket_code}</span>
          </div>
          <p className="track-description">
            Status saat ini: <StatusBadge status={report.status} short />. Isi lengkap, lokasi, dan foto hanya bisa
            dibuka oleh petugas atau pemegang PIN akses.
          </p>
          <form onSubmit={unlockTicket} style={{ marginTop: 12 }}>
            <label className="field">
              <span className="field-label">PIN Akses (4–6 digit)</span>
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Masukkan PIN"
                required
              />
            </label>
            {unlockError && <Alert tone="error">{unlockError}</Alert>}
            <button type="submit" className="btn btn-navy btn-block" disabled={unlockBusy} style={{ marginTop: 10 }}>
              {unlockBusy ? <Spinner size={15} /> : null} {unlockBusy ? 'Membuka…' : 'Buka Laporan'}
            </button>
          </form>
        </div>
      )}

      {report && !data?.locked && (
        <div className="track-result">
          <div className="track-grid">
            <div className="track-main">
              <div className="panel track-summary">
                <div className="track-summary-top">
                  <div>
                    <span className="ticket-code ticket-code-lg">{report.ticket_code}</span>
                    <h2>{report.title}</h2>
                  </div>
                  <StatusBadge status={report.status} />
                </div>

                <div className="track-tags">
                  <span className="tag">{report.category}</span>
                  <span className={`tag tag-${urgencyMeta(report.urgency).tone}`}>
                    Urgensi {urgencyMeta(report.urgency).label}
                  </span>
                  <span className="tag">Dibuat {timeAgo(report.created_at)}</span>
                </div>

                {report.merged_into && (
                  <div className="merge-note">
                    <AlertTriangle size={18} />
                    <div>
                      <strong>Laporan ini sudah digabungkan</strong>
                      <p>
                        Dukungan warga dialihkan ke{' '}
                        <Link to={`/lacak?ticket=${encodeURIComponent(report.merged_into)}`}>{report.merged_into}</Link>.
                        Lacak tiket utama untuk melihat progres perbaikan.
                      </p>
                    </div>
                  </div>
                )}

                <div className="support-box">
                  <div>
                    <strong>
                      <User size={15} /> {supportCount ?? 0} warga juga mengalami
                    </strong>
                    <small>Dukungan membantu pengurus memprioritaskan perbaikan yang paling dibutuhkan.</small>
                  </div>
                  {!report.merged_into && report.status !== 'ditolak' && (
                    <button type="button" className="btn btn-emerald btn-sm" disabled={supportBusy} onClick={addSupport}>
                      {supportBusy ? <Spinner size={15} /> : <CheckCircle size={15} />} Saya juga mengalami
                    </button>
                  )}
                </div>
                {supportError && <Alert tone="error">{supportError}</Alert>}

                <div className="track-info">
                  <div>
                    <span className="info-icon">
                      <MapPin size={17} />
                    </span>
                    <div>
                      <span>Lokasi</span>
                      <strong>{report.location_name}</strong>
                      {report.location_detail && <small>{report.location_detail}</small>}
                    </div>
                  </div>
                  <div>
                    <span className="info-icon">
                      <Wrench size={17} />
                    </span>
                    <div>
                      <span>Teknisi bertugas</span>
                      <strong>{report.technician_name || 'Belum ditugaskan'}</strong>
                      {report.technician_specialty && <small>{report.technician_specialty}</small>}
                    </div>
                  </div>
                  <div>
                    <span className="info-icon">
                      <User size={17} />
                    </span>
                    <div>
                      <span>Pelapor</span>
                      <strong>{report.reporter_name}</strong>
                      {report.reporter_phone && <small>{report.reporter_phone}</small>}
                    </div>
                  </div>
                  <div>
                    <span className="info-icon">
                      <Calendar size={17} />
                    </span>
                    <div>
                      <span>Terakhir diperbarui</span>
                      <strong>{formatDateTime(report.updated_at)}</strong>
                    </div>
                  </div>
                </div>

                {report.description && <p className="track-description">{report.description}</p>}

                {report.status === 'ditolak' && report.rejection_reason && (
                  <div className="reject-box">
                    <AlertTriangle size={18} />
                    <div>
                      <strong>Laporan ditolak</strong>
                      <p>{report.rejection_reason}</p>
                    </div>
                  </div>
                )}

                {report.status === 'selesai' && report.technician_note && (
                  <div className="done-box">
                    <CheckCircle size={18} />
                    <div>
                      <strong>Tindakan perbaikan</strong>
                      <p>{report.technician_note}</p>
                      {report.completed_at && <small>Selesai pada {formatDateTime(report.completed_at)}</small>}
                    </div>
                  </div>
                )}
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3>Bukti foto sebelum &amp; sesudah</h3>
                  <span className="panel-sub">Diunggah oleh warga dan teknisi</span>
                </div>
                <PhotoCompare before={report.photo_before} after={report.photo_after} />
              </div>
            </div>

            <aside className="track-side">
              <div className="panel">
                <div className="panel-head">
                  <h3>Timeline penanganan</h3>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Muat ulang"
                    onClick={() => fetchTicket(report.ticket_code)}
                  >
                    <Clock size={16} />
                  </button>
                </div>
                <Timeline items={data.timeline} />
              </div>

              <div className="panel panel-soft">
                <h3>Butuh bantuan?</h3>
                <p>
                  Untuk kejadian yang mengancam keselamatan, hubungi layanan darurat berikut. Saat
                  menanyakan laporan ini, sebutkan kode tiket <strong>{report.ticket_code}</strong>.
                </p>
                <div className="help-actions">
                  <Link className="btn btn-ghost btn-sm" to={`/laporan/${encodeURIComponent(report.ticket_code)}`}>
                    <ArrowRight size={15} /> Bukti publik
                  </Link>
                  <CopyButton text={report.ticket_code} label="Salin kode tiket" />
                  <a className="btn btn-ghost btn-sm" href="tel:118">
                    <Phone size={15} /> Ambulans 118
                  </a>
                  <a className="btn btn-ghost btn-sm" href="tel:110">
                    <Phone size={15} /> Polisi 110
                  </a>
                  <a className="btn btn-ghost btn-sm" href="tel:113">
                    <Phone size={15} /> Damkar 113
                  </a>
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
