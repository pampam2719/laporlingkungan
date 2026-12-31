import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import {
  ArrowRight,
  Camera,
  CheckCircle,
  Clock,
  Inbox,
  Loader,
  MapPin,
  ShieldCheck,
  Wrench,
} from '@shared/components/icons.jsx';
import QuickReportForm from '../components/QuickReportForm.jsx';
import { statusMeta, timeAgo } from '@shared/lib/format.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';

const STEPS = [
  {
    n: '01',
    title: 'Laporan Diterima & Validasi',
    body: 'Laporan masuk otomatis dan diverifikasi petugas untuk memastikan data lengkap.',
    time: 'Target < 1×24 jam',
    icon: Inbox,
  },
  {
    n: '02',
    title: 'Disposisi ke Tim Lapangan',
    body: 'Laporan diteruskan ke unit teknis sesuai kategori kerusakan dan tingkat urgensi.',
    time: 'Darurat: 4 jam',
    icon: Wrench,
  },
  {
    n: '03',
    title: 'Proses Penanganan & Bukti Foto',
    body: 'Petugas menindaklanjuti di lapangan dan mengunggah bukti sebelum & sesudah.',
    time: 'Sedang: 3 hari · Rendah: 7 hari',
    icon: Camera,
  },
  {
    n: '04',
    title: 'Konfirmasi & Selesai',
    body: 'Pelapor memantau hasil penanganan dan memberi penilaian kepuasan.',
    time: 'Setelah bukti diunggah',
    icon: CheckCircle,
  },
];

function formatMinutes(value) {
  if (value === null || value === undefined) return '—';
  if (value < 60) return `${value} mnt`;
  const hours = Math.round(value / 60);
  if (hours < 24) return `${hours} jam`;
  return `${Math.round(hours / 24)} hari`;
}

export default function Home() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [trackCode, setTrackCode] = useState('');

  async function load() {
    try {
      const [transparency, reports] = await Promise.all([
        api.transparency(),
        api.reports({ limit: 3 }),
      ]);
      setSummary(transparency);
      setRecent(reports.reports || []);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useLiveUpdates(() => load());

  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.replace('#', ''));
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash, loading]);

  const stats = summary?.stats || { total: 0, selesai: 0, proses: 0 };

  function submitTrack(event) {
    event.preventDefault();
    if (!trackCode.trim()) return;
    navigate(`/lacak?ticket=${encodeURIComponent(trackCode.trim())}`);
  }

  return (
    <>
      <section className="gov-hero">
        <div className="gov-shell gov-hero-grid">
          <div className="gov-hero-copy">
            <span className="gov-badge-official">
              <ShieldCheck size={16} />
              Layanan Terpadu &amp; Terlindungi
            </span>

            <h1 className="gov-h1">Jangan Takut Lapor, Semua Layanan Gratis!</h1>

            <p className="gov-lead">
              Suara Anda sangat berarti. Mari kita saling menjaga dan mendukung demi menciptakan
              lingkungan yang aman agar kita bisa bertumbuh dan berkembang bersama.
            </p>

            <form className="gov-tracker" onSubmit={submitTrack}>
              <label htmlFor="quick-track">Lacak Kode Tiket</label>
              <div className="gov-tracker-row">
                <input
                  id="quick-track"
                  type="text"
                  value={trackCode}
                  onChange={(event) => setTrackCode(event.target.value)}
                  placeholder="Contoh: LPR-2026-007"
                  autoComplete="off"
                />
                <button type="submit" className="gov-btn gov-btn-primary" disabled={!trackCode.trim()}>
                  Lacak
                  <ArrowRight size={15} />
                </button>
              </div>
              <p className="gov-tracker-hint">
                Masukkan kode tiket yang Anda terima setelah laporan dikirim.
              </p>
            </form>
          </div>

          <div id="form-laporan">
            <QuickReportForm />
          </div>
        </div>
      </section>

      <section className="gov-metrics-band" aria-label="Statistik kinerja layanan">
        <div className="gov-shell">
          <div className="gov-metrics">
            <div className="gov-metric">
              <span className="gov-metric-icon" aria-hidden="true">
                <Inbox size={18} />
              </span>
              <span className="gov-metric-label">Total Laporan Masuk</span>
              <span className="gov-metric-value">{stats.total}</span>
              <small>Seluruh laporan yang diterima</small>
            </div>
            <div className="gov-metric">
              <span className="gov-metric-icon" aria-hidden="true">
                <Clock size={18} />
              </span>
              <span className="gov-metric-label">Sedang Ditindaklanjuti</span>
              <span className="gov-metric-value">{stats.proses}</span>
              <small>Dalam verifikasi &amp; penanganan</small>
            </div>
            <div className="gov-metric">
              <span className="gov-metric-icon" aria-hidden="true">
                <CheckCircle size={18} />
              </span>
              <span className="gov-metric-label">Laporan Tuntas</span>
              <span className="gov-metric-value">{stats.selesai}</span>
              <small>Ditutup dengan bukti penanganan</small>
            </div>
            <div className="gov-metric">
              <span className="gov-metric-icon" aria-hidden="true">
                <Wrench size={18} />
              </span>
              <span className="gov-metric-label">Median Waktu Penanganan</span>
              <span className="gov-metric-value">
                {formatMinutes(summary?.median?.perbaikanMenit ?? null)}
              </span>
              <small>Dari laporan masuk hingga selesai</small>
            </div>
          </div>
        </div>
      </section>

      <section className="gov-section" id="alur">
        <div className="gov-shell">
          <div className="gov-section-head">
            <span className="gov-eyebrow">Alur Layanan</span>
            <h2 className="gov-h2">Standar Alur Penanganan Laporan</h2>
            <p className="gov-sub">
              Setiap laporan melewati empat tahap yang sama, dengan estimasi waktu yang jelas dan
              dapat Anda pantau kapan saja.
            </p>
          </div>

          <ol className="gov-steps">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <li key={step.n} className="gov-step">
                  <span className="gov-step-node" aria-hidden="true">
                    <Icon size={22} />
                    <span className="gov-step-number">{step.n}</span>
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  <span className="gov-step-time">
                    <Clock size={12} />
                    {step.time}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="gov-section gov-section-alt" id="transparansi">
        <div className="gov-shell">
          <div className="gov-section-head">
            <span className="gov-eyebrow">Transparansi Publik</span>
            <h2 className="gov-h2">Aduan Terbaru Warga</h2>
            <p className="gov-sub">
              Tiga laporan terakhir yang masuk ke sistem — ditampilkan tanpa identitas pelapor agar
              publik dapat memantau kinerja layanan.
            </p>
          </div>

          {loading ? (
            <div className="gov-loading">
              <Loader size={16} className="gov-spin" />
              Memuat laporan terbaru...
            </div>
          ) : recent.length === 0 ? (
            <div className="gov-empty">Belum ada laporan publik yang ditampilkan.</div>
          ) : (
            <div className="gov-feed">
              {recent.map((report) => {
                const meta = statusMeta(report.status);
                return (
                  <Link
                    key={report.ticket_code}
                    to={`/laporan/${encodeURIComponent(report.ticket_code)}`}
                    className="gov-feed-card"
                  >
                    <div className="gov-feed-top">
                      <span className={`tag tag-${meta.tone}`}>{meta.short}</span>
                      <span className="gov-feed-cat">{report.category}</span>
                    </div>
                    <h3>{report.title}</h3>
                    <div className="gov-feed-meta">
                      <span>
                        <MapPin size={12} />
                        {report.location_name}
                      </span>
                      <span>
                        <Clock size={12} />
                        {timeAgo(report.created_at)}
                      </span>
                    </div>
                    <div className="gov-feed-foot">
                      <span>{report.ticket_code}</span>
                      <span>
                        Lihat bukti <ArrowRight size={13} />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          <div className="gov-feed-actions">
            <Link to="/transparansi" className="gov-btn gov-btn-outline">
              <Inbox size={15} />
              Lihat statistik lengkap
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
