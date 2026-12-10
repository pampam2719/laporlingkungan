import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/api.js';
import { formatDuration } from '@shared/lib/format.js';
import { Alert, LoadingCard, SlaBadge, StatCard } from '@shared/components/ui.jsx';
import { ArrowRight, CheckCircle, Clock, Inbox } from '@shared/components/icons.jsx';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function monthLabel(key) {
  const [year, month] = key.split('-');
  return `${MONTH_LABELS[Number(month) - 1]} ${year.slice(2)}`;
}

function medianText(minutes) {
  if (minutes === null || minutes === undefined) return 'Belum ada data';
  return formatDuration(minutes * 60_000);
}

export default function Transparency() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setData(await api.transparency());
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxMonth = data ? Math.max(1, ...data.monthly.map((row) => row.total)) : 1;

  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <span className="eyebrow eyebrow-light">Akuntabilitas</span>
          <h1>Transparansi layanan</h1>
          <p>
            Angka di halaman ini dihitung langsung dari data laporan — kepatuhan tenggat, kecepatan verifikasi, dan
            penilaian warga — bukan rekap manual yang bisa dipoles.
          </p>
        </div>
      </div>

      {error && (
        <Alert tone="error" title="Gagal memuat data">
          {error}
        </Alert>
      )}

      {loading && !data && <LoadingCard text="Menghitung ringkasan layanan…" />}

      {data && (
        <>
          <div style={{ marginBottom: 16 }}>
            <a
              className="btn btn-ghost btn-sm"
              href="/api/open-data/reports.csv"
              download
            >
              Unduh data terbuka (CSV)
            </a>
          </div>
          <div className="transparency-kpis">
            <StatCard
              label="Total laporan"
              value={data.stats.total}
              tone="navy"
              hint="Seluruh laporan yang tercatat"
              icon={<Inbox size={18} />}
            />
            <StatCard
              label="Selesai diperbaiki"
              value={data.stats.selesai}
              tone="emerald"
              hint="Lengkap dengan bukti foto"
              icon={<CheckCircle size={18} />}
            />
            <StatCard
              label="Sedang diproses"
              value={data.stats.proses}
              tone="blue"
              hint="Diterima & dikerjakan teknisi"
              icon={<Clock size={18} />}
            />
          </div>

          <div className="transparency-grid">
            <div className="panel">
              <div className="panel-head">
                <h3>Kepatuhan tenggat</h3>
                <span className="panel-sub">Darurat 4 jam · Sedang 72 jam · Rendah 7 hari</span>
              </div>
              {data.kepatuhan === null ? (
                <p className="proof-note">Belum ada laporan selesai yang bisa dihitung.</p>
              ) : (
                <>
                  <div className="compliance">
                    <strong>{data.kepatuhan}%</strong>
                    <span>laporan selesai sebelum tenggat</span>
                  </div>
                  <div className="meter" role="img" aria-label={`Kepatuhan tenggat ${data.kepatuhan} persen`}>
                    <span style={{ width: `${data.kepatuhan}%` }} />
                  </div>
                  <div className="metric-list">
                    <div className="metric-row">
                      <span>Tepat waktu</span>
                      <strong>{data.sla.selesaiTepat} laporan</strong>
                    </div>
                    <div className="metric-row">
                      <span>Selesai terlambat</span>
                      <strong>{data.sla.selesaiTerlambat} laporan</strong>
                    </div>
                    <div className="metric-row">
                      <span>Aktif melewati tenggat</span>
                      <strong>{data.sla.aktifTerlambat} laporan</strong>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Kecepatan layanan</h3>
                <span className="panel-sub">Median, bukan rata-rata</span>
              </div>
              <div className="metric-list">
                <div className="metric-row">
                  <span>Verifikasi pertama</span>
                  <strong>{medianText(data.median.verifikasiMenit)}</strong>
                </div>
                <div className="metric-row">
                  <span>Perbaikan sampai selesai</span>
                  <strong>{medianText(data.median.perbaikanMenit)}</strong>
                </div>
                <div className="metric-row">
                  <span>Penilaian warga</span>
                  <strong>
                    {data.rating.count ? `${data.rating.average}/5 · ${data.rating.count} ulasan` : 'Belum ada'}
                  </strong>
                </div>
              </div>
              <p className="proof-note">
                Warga hanya bisa menilai setelah laporan dinyatakan selesai, sehingga angka kepuasan tidak bisa
                digelembungkan di awal.
              </p>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Laporan masuk 6 bulan terakhir</h3>
              </div>
              <div className="month-chart">
                {data.monthly.map((row) => (
                  <div
                    className="month-bar"
                    key={row.month}
                    title={`${row.total} laporan masuk, ${row.selesai} selesai`}
                  >
                    <span>{row.total}</span>
                    <div className="bar" style={{ height: `${Math.round((row.total / maxMonth) * 100)}%` }} />
                    <span>{monthLabel(row.month)}</span>
                  </div>
                ))}
              </div>
              <div className="chart-legend">
                <span>
                  <i className="legend-dot" /> Jumlah laporan masuk
                </span>
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Per kategori</h3>
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kategori</th>
                    <th className="num">Masuk</th>
                    <th className="num">Selesai</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byCategory.map((row) => (
                    <tr key={row.category}>
                      <td>{row.category}</td>
                      <td className="num">{row.total}</td>
                      <td className="num">{row.selesai}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel panel-spaced">
            <div className="panel-head">
              <h3>Laporan yang perlu perhatian</h3>
              <span className="panel-sub">Masih aktif dan sudah melewati tenggat</span>
            </div>
            {data.terlambat.length === 0 ? (
              <p className="proof-note">Tidak ada laporan aktif yang melewati tenggat saat ini.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Laporan</th>
                    <th>SLA</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.terlambat.map((row) => (
                    <tr key={row.ticket_code}>
                      <td>
                        <span className="ticket-code">{row.ticket_code}</span>
                      </td>
                      <td>{row.title}</td>
                      <td>
                        <SlaBadge sla={row.sla} compact />
                      </td>
                      <td className="num">
                        <Link to={`/laporan/${encodeURIComponent(row.ticket_code)}`}>
                          Bukti <ArrowRight size={13} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
