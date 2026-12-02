import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/api.js';
import { ArrowRight, Loader, MapPin } from '@shared/components/icons.jsx';
import { statusMeta } from '@shared/lib/format.js';

export default function ComplaintMap() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .reports({ limit: 50 })
      .then((data) => setReports(data.reports || []))
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  }, []);

  const grouped = reports.reduce((acc, report) => {
    const key = report.location_name || 'Lokasi tidak diketahui';
    if (!acc[key]) acc[key] = [];
    acc[key].push(report);
    return acc;
  }, {});

  const entries = Object.entries(grouped).sort((a, b) => b[1].length - a[1].length);

  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">Peta Aduan</span>
        <h1>Sebaran Laporan Publik</h1>
        <p>
          Daftar lokasi laporan yang sedang ditangani. Tampilan ini sengaja tidak
          menggunakan layanan peta pihak ketiga agar tetap ringan dan privat.
        </p>
      </div>
      <div className="v2-container">
        {loading ? (
          <div className="v2-loading">
            <Loader size={16} className="v2-spin" />
            Memuat sebaran...
          </div>
        ) : entries.length === 0 ? (
          <div className="v2-empty">Belum ada laporan publik.</div>
        ) : (
          <div className="v2-panel">
            <table className="v2-table">
              <thead>
                <tr>
                  <th>Lokasi</th>
                  <th>Jumlah</th>
                  <th>Status terbaru</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {entries.map(([location, items]) => {
                  const latest = items[0];
                  return (
                    <tr key={location}>
                      <td>
                        <MapPin size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        {location}
                      </td>
                      <td className="num">{items.length}</td>
                      <td>
                        <span className={`tag tag-${statusMeta(latest.status).tone}`}>
                          {statusMeta(latest.status).short}
                        </span>
                      </td>
                      <td>
                        <Link to={`/laporan/${encodeURIComponent(latest.ticket_code)}`}>
                          Lihat bukti <ArrowRight size={13} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
