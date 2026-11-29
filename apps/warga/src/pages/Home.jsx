import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';
import { CATEGORIES, timeAgo } from '@shared/lib/format.js';
import { STAFF_LOGIN_URL } from '@shared/lib/urls.js';
import {
  EmptyState,
  LivePill,
  LoadingCard,
  PhotoCompare,
  StatCard,
  StatusBadge,
  UrgencyBadge,
} from '@shared/components/ui.jsx';
import {
  ArrowRight,
  Building,
  Camera,
  CheckCircle,
  Clock,
  Inbox,
  Lamp,
  MapPin,
  Road,
  Search,
  ShieldCheck,
  Ticket,
  User,
  Water,
  Wrench,
} from '@shared/components/icons.jsx';

const CATEGORY_ICONS = {
  Penerangan: Lamp,
  'Jalan & Trotoar': Road,
  'Drainase & Kebersihan': Water,
  'Gedung & Fasilitas Umum': Building,
};

const STATUS_FILTERS = [
  { key: '', label: 'Semua laporan' },
  { key: 'menunggu', label: 'Menunggu' },
  { key: 'dikerjakan', label: 'Dikerjakan' },
  { key: 'diterima', label: 'Diterima' },
  { key: 'selesai', label: 'Selesai' },
  { key: 'ditolak', label: 'Ditolak' },
];

function ReportCard({ report }) {
  const CategoryIcon = CATEGORY_ICONS[report.category] || Building;
  return (
    <article className="report-card">
      <div className="report-media">
        <PhotoCompare before={report.photo_before} after={report.photo_after} compact />
        <span className="report-status">
          <StatusBadge status={report.status} short />
        </span>
        <span className="report-category">
          <CategoryIcon size={14} />
          {report.category}
        </span>
      </div>
      <div className="report-body">
        <div className="report-meta">
          <span className="ticket-code">{report.ticket_code}</span>
          <span className="meta-dot" />
          <span className="meta-muted">{timeAgo(report.created_at)}</span>
        </div>
        <h3 className="report-title">{report.title}</h3>
        <p className="report-location">
          <MapPin size={15} />
          <span>{report.location_name}</span>
        </p>
        <div className="report-foot">
          <UrgencyBadge urgency={report.urgency} />
          {report.support_count > 0 && (
            <span className="tech-chip support-chip">
              <User size={14} /> {report.support_count} juga mengalami
            </span>
          )}
          {report.technician_name ? (
            <span className="tech-chip">
              <Wrench size={14} /> {report.technician_name}
            </span>
          ) : (
            <span className="tech-chip tech-chip-muted">
              <Clock size={14} /> Belum ditugaskan
            </span>
          )}
          <Link className="card-link" to={`/lacak?ticket=${encodeURIComponent(report.ticket_code)}`}>
            Lacak <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function Home() {
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ticketInput, setTicketInput] = useState('');
  const navigate = useNavigate();

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const data = await api.reports({ status, category, limit: 9 });
        setReports(data.reports);
        setStats(data.stats);
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [status, category]
  );

  useEffect(() => {
    load(true);
  }, [load]);

  const connected = useLiveUpdates(
    useCallback(() => {
      load(false);
    }, [load])
  );

  function submitTrack(event) {
    event.preventDefault();
    const code = ticketInput.trim();
    if (!code) return;
    navigate(`/lacak?ticket=${encodeURIComponent(code)}`);
  }

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="live-dot" />
              Portal Warga RW 07 • pembaruan real-time
            </span>
            <h1>
              Fasilitas lingkungan rusak?
              <span> Laporkan, pantau sampai tuntas.</span>
            </h1>
            <p className="hero-lead">
              Satu kanal terpusat untuk melaporkan lampu jalan mati, jalan berlubang, saluran tersumbat, hingga
              fasilitas umum rusak. Setiap laporan diverifikasi pengurus, ditugaskan ke teknisi, dan dibuktikan dengan
              foto sebelum–sesudah.
            </p>
            <div className="hero-actions">
              <Link to="/lapor" className="btn btn-emerald btn-lg">
                <Camera size={18} /> Buat Laporan Baru
              </Link>
              <Link to="/lacak" className="btn btn-ghost-light btn-lg">
                <Search size={18} /> Lacak Laporan
              </Link>
            </div>
            <ul className="hero-points">
              <li>
                <CheckCircle size={16} /> Tanpa registrasi untuk warga
              </li>
              <li>
                <CheckCircle size={16} /> Kode tiket otomatis
              </li>
              <li>
                <CheckCircle size={16} /> Bukti perbaikan transparan
              </li>
            </ul>
          </div>

          <div className="hero-card">
            <div className="hero-card-head">
              <span className="hero-card-icon">
                <Ticket size={20} />
              </span>
              <div>
                <h3>Lacak laporan Anda</h3>
                <p>Masukkan kode tiket yang diterima saat melapor.</p>
              </div>
            </div>
            <form className="track-mini" onSubmit={submitTrack}>
              <label className="sr-only" htmlFor="hero-ticket">
                Kode tiket
              </label>
              <input
                id="hero-ticket"
                value={ticketInput}
                onChange={(event) => setTicketInput(event.target.value)}
                placeholder="#LPR-2026-004"
                autoComplete="off"
              />
              <button type="submit" className="btn btn-emerald">
                Lacak
              </button>
            </form>
            <div className="hero-card-foot">
              <span>Contoh kode demo:</span>
              <button type="button" className="link-btn" onClick={() => setTicketInput('#LPR-2026-001')}>
                #LPR-2026-001
              </button>
              <button type="button" className="link-btn" onClick={() => setTicketInput('#LPR-2026-004')}>
                #LPR-2026-004
              </button>
            </div>
            <div className="hero-card-stats">
              <div>
                <strong>{stats ? stats.total : '—'}</strong>
                <span>Laporan masuk</span>
              </div>
              <div>
                <strong>{stats ? stats.selesai : '—'}</strong>
                <span>Selesai diperbaiki</span>
              </div>
              <div>
                <strong>{stats ? stats.proses : '—'}</strong>
                <span>Sedang diproses</span>
              </div>
            </div>
          </div>
        </div>

        <div className="container hero-stats">
          <StatCard
            label="Total Laporan Masuk"
            value={stats ? stats.total : '—'}
            tone="navy"
            hint="Seluruh laporan warga yang tercatat di sistem"
            icon={<Inbox size={18} />}
          />
          <StatCard
            label="Sedang Diproses"
            value={stats ? stats.proses : '—'}
            tone="blue"
            hint="Diterima & sedang dikerjakan teknisi"
            icon={<Wrench size={18} />}
          />
          <StatCard
            label="Selesai Diperbaiki"
            value={stats ? stats.selesai : '—'}
            tone="emerald"
            hint="Sudah diverifikasi lengkap dengan bukti foto"
            icon={<CheckCircle size={18} />}
          />
        </div>
      </section>

      <section className="section feed-section">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow eyebrow-light">Transparansi publik</span>
              <h2>Laporan warga terkini</h2>
              <p>Setiap perubahan status oleh pengurus dan teknisi langsung tampil di feed ini.</p>
            </div>
            <LivePill connected={connected} />
          </div>

          <div className="feed-toolbar">
            <div className="chip-group" role="group" aria-label="Filter status">
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item.key || 'all'}
                  type="button"
                  className={`chip ${status === item.key ? 'is-active' : ''}`}
                  onClick={() => setStatus(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="select-inline">
              <span className="sr-only">Filter kategori</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">Semua kategori</option>
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {loading ? (
            <LoadingCard text="Memuat laporan warga…" />
          ) : reports.length === 0 ? (
            <EmptyState
              title="Belum ada laporan pada filter ini"
              text="Coba ubah filter status atau kategori untuk melihat laporan lainnya."
            />
          ) : (
            <div className="report-grid">
              {reports.map((report) => (
                <ReportCard key={report.id} report={report} />
              ))}
            </div>
          )}

          <div className="feed-footer">
            <p>
              Menemukan kerusakan baru? Bantu lingkungan dengan melaporkannya — hanya butuh satu menit dan satu foto.
            </p>
            <Link to="/lapor" className="btn btn-navy">
              <Camera size={17} /> Laporkan kerusakan
            </Link>
          </div>
        </div>
      </section>

      <section className="section how-section">
        <div className="container">
          <div className="section-head centered">
            <div>
              <span className="eyebrow eyebrow-light">Alur penanganan</span>
              <h2>Dari laporan warga menjadi fasilitas yang berfungsi</h2>
              <p>Tiga langkah sederhana, semuanya tercatat dan dapat dilacak kapan saja.</p>
            </div>
          </div>
          <div className="how-grid">
            <div className="how-card">
              <span className="how-number">01</span>
              <span className="how-icon">
                <Camera size={22} />
              </span>
              <h3>Warga melapor</h3>
              <p>
                Isi judul kerusakan, kategori, lokasi, tingkat urgensi, dan unggah foto bukti. Sistem memberi kode tiket
                unik secara otomatis.
              </p>
            </div>
            <div className="how-card">
              <span className="how-number">02</span>
              <span className="how-icon icon-blue">
                <ShieldCheck size={22} />
              </span>
              <h3>Pengurus memverifikasi</h3>
              <p>
                Pengurus wilayah memeriksa validitas laporan, mengatur urgensi, lalu menugaskan teknisi lapangan yang
                sesuai.
              </p>
            </div>
            <div className="how-card">
              <span className="how-number">03</span>
              <span className="how-icon icon-emerald">
                <Wrench size={22} />
              </span>
              <h3>Teknisi menyelesaikan</h3>
              <p>
                Teknisi memperbarui progres, mengunggah foto hasil perbaikan, dan menulis catatan tindakan. Warga melihat
                semuanya langsung.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>Jangan biarkan kerusakan kecil menjadi bahaya.</h2>
              <p>Laporan Anda membantu pengurus memprioritaskan perbaikan yang paling dibutuhkan warga.</p>
            </div>
            <div className="cta-actions">
              <Link to="/lapor" className="btn btn-emerald btn-lg">
                Buat Laporan <ArrowRight size={17} />
              </Link>
              <a
                href={STAFF_LOGIN_URL}
                className="btn btn-ghost-light btn-lg"
                target="_blank"
                rel="noreferrer"
              >
                <ShieldCheck size={17} /> Portal Petugas
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
