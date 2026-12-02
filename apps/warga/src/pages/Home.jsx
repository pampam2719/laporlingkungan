import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import {
  ArrowRight,
  CheckCircle,
  Clock,
  Inbox,
  Loader,
  MapPin,
  Search,
  ShieldCheck,
} from '@shared/components/icons.jsx';
import QuickReportForm from '../components/QuickReportForm.jsx';
import { statusMeta, slaMeta, timeAgo } from '@shared/lib/format.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';

const STEPS = [
  {
    n: '01',
    title: 'Penerimaan & Validasi Sistem',
    body: 'Laporan diterima otomatis dan diverifikasi petugas dalam 1x24 jam.',
    time: 'Otomatis & verifikasi 1x24 jam',
  },
  {
    n: '02',
    title: 'Penugasan Tim Lapangan',
    body: 'Diteruskan ke unit teknis terkait sesuai sektor layanan.',
    time: '2-3 hari kerja',
  },
  {
    n: '03',
    title: 'Eksekusi & Bukti Penanganan',
    body: 'Petugas mengunggah foto sebelum & sesudah perbaikan.',
    time: 'Sesuai jadwal tindak lanjut',
  },
  {
    n: '04',
    title: 'Konfirmasi Pelapor & Selesai',
    body: 'Pelapor memberi rating kepuasan atas hasil kerja.',
    time: 'Setelah bukti diunggah',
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

  const stats = summary?.stats || { total: 0, selesai: 0, proses: 0 };
  const completionRate = stats.total
    ? Math.round((stats.selesai / stats.total) * 100)
    : 0;

  return (
    <>
      <section className="v2-hero">
        <div className="v2-container v2-hero-grid">
          <div className="v2-hero-left">
            <span className="v2-badge-soft">
              <ShieldCheck size={14} />
              100% Aman, Rahasia &amp; Tanpa Biaya
            </span>
            <h1 className="v2-h1">Jangan Takut Lapor, Semua Layanan Gratis!</h1>
            <p className="v2-lead">
              Suara Anda sangat berarti. Mari kita saling menjaga dan mendukung demi menciptakan
              lingkungan yang aman agar kita bisa bertumbuh dan berkembang bersama.
            </p>
            <ul className="v2-assurances">
              <li>
                <CheckCircle size={18} />
                Identitas terlindungi (opsi samaran &amp; rahasia)
              </li>
              <li>
                <CheckCircle size={18} />
                Tanpa pungutan biaya dari awal hingga tuntas
              </li>
              <li>
                <CheckCircle size={18} />
                Dipantau transparan hingga selesai
              </li>
            </ul>

            <div className="v2-mini-track">
              <label htmlFor="quick-track">Lacak Status Cepat</label>
              <div className="v2-mini-track-row">
                <input
                  id="quick-track"
                  type="text"
                  value={trackCode}
                  onChange={(event) => setTrackCode(event.target.value)}
                  placeholder="Masukkan kode tiket, mis. #LPR-2026-007"
                />
                <button
                  type="button"
                  className="v2-btn v2-btn-accent"
                  aria-label="Lacak kode tiket"
                  disabled={!trackCode.trim()}
                  onClick={() => {
                    if (trackCode.trim()) {
                      navigate(`/lacak?ticket=${encodeURIComponent(trackCode.trim())}`);
                    }
                  }}
                >
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </div>

          <div id="form-laporan">
            <QuickReportForm />
          </div>
        </div>
      </section>

      <section className="v2-section">
        <div className="v2-container">
          <div className="v2-section-head">
            <span className="v2-eyebrow">Alur Penanganan</span>
            <h2 className="v2-h2">Bagaimana Laporanmu Diproses?</h2>
            <p className="v2-sub">
              Setiap laporan melewati empat tahap yang transparan, dengan estimasi waktu yang jelas.
            </p>
          </div>
          <div className="v2-bento">
            {STEPS.map((step) => (
              <article key={step.n} className="v2-bento-card">
                <span className="v2-bento-number" aria-hidden="true">
                  {step.n}
                </span>
                <span className="v2-time-badge">
                  <Clock size={12} />
                  {step.time}
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="v2-section" id="transparansi">
        <div className="v2-container">
          <div className="v2-section-head">
            <span className="v2-eyebrow">Transparansi Publik</span>
            <h2 className="v2-h2">Kinerja Layanan Kota</h2>
            <p className="v2-sub">
              Data dihitung langsung dari database, tanpa rekap manual.
            </p>
          </div>

          {loading ? (
            <div className="v2-loading">
              <Loader size={16} className="v2-spin" />
              Memuat statistik...
            </div>
          ) : (
            <>
              <div className="v2-metrics">
                <div className="v2-metric">
                  <span className="v2-metric-label">Total Aduan Masuk</span>
                  <span className="v2-metric-value">{stats.total}</span>
                  <small>Seluruh laporan yang diterima</small>
                </div>
                <div className="v2-metric">
                  <span className="v2-metric-label">Rata-rata Waktu Respons</span>
                  <span className="v2-metric-value">
                    {formatMinutes(summary?.median?.perbaikanMenit ?? null)}
                  </span>
                  <small>Median waktu perbaikan</small>
                </div>
                <div className="v2-metric">
                  <span className="v2-metric-label">Persentase Selesai</span>
                  <span className="v2-metric-value">{completionRate}%</span>
                  <small>{stats.selesai} dari {stats.total} laporan tuntas</small>
                </div>
              </div>

              <div className="v2-section-head" style={{ marginTop: 24, marginBottom: 12 }}>
                <h2 className="v2-h2" style={{ fontSize: 22 }}>
                  Laporan Terbaru yang Sedang Ditangani
                </h2>
              </div>

              {recent.length === 0 ? (
                <div className="v2-empty">Belum ada laporan publik yang ditampilkan.</div>
              ) : (
                <div className="v2-feed-grid">
                  {recent.map((report) => (
                    <Link
                      key={report.ticket_code}
                      to={`/laporan/${encodeURIComponent(report.ticket_code)}`}
                      className="v2-feed-card"
                    >
                      <div className="v2-feed-top">
                        <span className={`tag tag-${statusMeta(report.status).tone}`}>
                          {statusMeta(report.status).short}
                        </span>
                        <span className="v2-muted" style={{ fontSize: 12 }}>
                          {report.category}
                        </span>
                      </div>
                      <h3>{report.title}</h3>
                      <div className="v2-feed-meta">
                        <span>
                          <MapPin size={12} />
                          {report.location_name}
                        </span>
                        <span>
                          <Clock size={12} />
                          {timeAgo(report.created_at)}
                        </span>
                      </div>
                      <div className="v2-feed-foot">
                        <span>{report.ticket_code}</span>
                        <span>
                          Lihat bukti <ArrowRight size={13} />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              <div style={{ marginTop: 18 }}>
                <Link to="/transparansi" className="v2-btn v2-btn-outline">
                  <Inbox size={15} />
                  Lihat statistik lengkap
                </Link>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
