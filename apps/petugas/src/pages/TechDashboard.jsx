import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@shared/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { PUBLIC_APP_URL, PUBLIC_HOME_URL } from '@shared/lib/urls.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';
import { formatDateTime, parsePhotos, timeAgo } from '@shared/lib/format.js';
import {
  Alert,
  EmptyState,
  Field,
  LivePill,
  LoadingCard,
  Modal,
  PhotoCompare,
  SlaBadge,
  Spinner,
  StatCard,
  StatusBadge,
  UrgencyBadge,
} from '@shared/components/ui.jsx';
import {
  ArrowRight,
  Camera,
  CheckCircle,
  Clock,
  Inbox,
  LogOut,
  MapPin,
  Play,
  Refresh,
  Search,
  ShieldCheck,
  Ticket,
  Upload,
  User,
  Wrench,
  X,
} from '@shared/components/icons.jsx';

const TABS = [
  { key: 'aktif', label: 'Tugas Aktif' },
  { key: 'diterima', label: 'Belum Dimulai' },
  { key: 'selesai', label: 'Selesai' },
  { key: 'semua', label: 'Semua Tugas' },
];

function matchesTab(report, tab) {
  if (tab === 'semua') return true;
  if (tab === 'aktif') return report.status === 'dikerjakan';
  return report.status === tab;
}

function CompleteModal({ report, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!photo) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function pick(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('File harus berupa gambar (JPG, PNG, atau WEBP).');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError('Ukuran foto maksimal 6 MB.');
      return;
    }
    setError('');
    setPhoto(file);
  }

  async function submit(event) {
    event.preventDefault();
    if (!photo) {
      setError('Foto bukti setelah perbaikan wajib diunggah.');
      return;
    }
    if (note.trim().length < 5) {
      setError('Tulis catatan tindakan perbaikan minimal 5 karakter.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('note', note.trim());
      data.append('photo', photo);
      await api.techComplete(report.id, data);
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Selesaikan perbaikan"
      subtitle={`${report.ticket_code} • ${report.title}`}
      footer={
        <div className="modal-actions">
          <span className="modal-foot-note">
            <ShieldCheck size={15} /> Bukti ini langsung tampil di halaman lacak warga.
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="complete-form" className="btn btn-emerald" disabled={busy}>
            {busy ? <Spinner size={15} /> : <CheckCircle size={16} />}
            {busy ? 'Mengirim…' : 'Tandai Selesai'}
          </button>
        </div>
      }
    >
      <form id="complete-form" className="complete-form" onSubmit={submit}>
        {error && <Alert tone="error">{error}</Alert>}

        <div className="complete-context">
          <div className="detail-badges">
            <StatusBadge status={report.status} short />
            <UrgencyBadge urgency={report.urgency} />
            <span className="tag">{report.category}</span>
          </div>
          <p>
            <MapPin size={15} /> {report.location_name}
            {report.location_detail ? ` — ${report.location_detail}` : ''}
          </p>
        </div>

        <Field label="Catatan tindakan perbaikan" required htmlFor="complete-note">
          <textarea
            id="complete-note"
            rows={4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Mengganti lampu LED 40W dan pembersihkan fitting yang berkarat."
            maxLength={1000}
          />
        </Field>

        <div className="field">
          <span className="field-label">
            Foto bukti setelah perbaikan<span className="req">*</span>
          </span>
          <div
            className={`upload-zone upload-zone-sm ${preview ? 'has-photo' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') fileRef.current?.click();
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              pick(event.dataTransfer.files?.[0]);
            }}
          >
            {preview ? (
              <>
                <img src={preview} alt="Pratinjau foto bukti perbaikan" />
                <button
                  type="button"
                  className="upload-remove"
                  aria-label="Hapus foto"
                  onClick={(event) => {
                    event.stopPropagation();
                    setPhoto(null);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  <X size={16} />
                </button>
                <span className="upload-change">
                  <Camera size={16} /> Ganti foto
                </span>
              </>
            ) : (
              <div className="upload-empty">
                <span className="upload-icon">
                  <Upload size={22} />
                </span>
                <strong>Tarik foto hasil perbaikan atau klik untuk memilih</strong>
                <small>JPG/PNG/WEBP, maksimal 6 MB.</small>
              </div>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => pick(event.target.files?.[0])}
          />
          {photo && <p className="upload-filename">Terpilih: {photo.name}</p>}
        </div>

        {report.photo_before && (
          <div className="complete-before">
            <span className="field-label">Foto sebelum perbaikan</span>
            <PhotoCompare before={report.photo_before} compact />
          </div>
        )}
      </form>
    </Modal>
  );
}

function CommentsModal({ report, onClose }) {
  const [comments, setComments] = useState([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadComments = useCallback(async () => {
    try {
      const res = await api.techComments(report.id);
      setComments(res.comments || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [report.id]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  async function submit(event) {
    event.preventDefault();
    if (body.trim().length < 2) {
      setError('Komentar minimal 2 karakter.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.techPostComment(report.id, body.trim());
      setBody('');
      await loadComments();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Komentar & catatan lapangan"
      subtitle={`${report.ticket_code} • ${report.title}`}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Tutup
          </button>
        </div>
      }
    >
      {error && <Alert tone="error">{error}</Alert>}
      {loading ? (
        <LoadingCard text="Memuat komentar…" />
      ) : comments.length === 0 ? (
        <p className="meta-muted">Belum ada komentar pada tugas ini.</p>
      ) : (
        <ul className="dup-list" style={{ marginBottom: 12 }}>
          {comments.map((item) => (
            <li key={item.comment_id}>
              <div className="dup-main">
                <strong>
                  {item.author_name}{' '}
                  <span className="meta-muted">
                    ({item.author_type}) · {formatDateTime(item.created_at)}
                  </span>
                </strong>
                <p style={{ margin: '4px 0 0' }}>{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit}>
        <Field label="Kirim tanggapan" htmlFor="tech-comment-body">
          <textarea
            id="tech-comment-body"
            rows={3}
            maxLength={500}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Contoh: Tim menuju lokasi pukul 10.00 WIB."
          />
        </Field>
        <button type="submit" className="btn btn-navy btn-sm" disabled={busy}>
          {busy ? <Spinner size={14} /> : <ArrowRight size={14} />} Kirim Tanggapan
        </button>
      </form>
    </Modal>
  );
}

export default function TechDashboard() {
  const { user, logout } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('aktif');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const [lastSync, setLastSync] = useState(null);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await api.techOverview();
      setData(response);
      setLastSync(new Date());
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  const connected = useLiveUpdates(
    useCallback(() => {
      load(false);
    }, [load])
  );

  const reports = data?.reports || [];
  const stats = data?.stats || {};

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return reports.filter((report) => {
      if (!matchesTab(report, tab)) return false;
      if (!keyword) return true;
      return [report.ticket_code, report.title, report.location_name, report.category, report.reporter_name]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(keyword));
    });
  }, [reports, tab, search]);

  async function start(report) {
    setBusyId(report.id);
    setError('');
    setNotice('');
    try {
      await api.techStart(report.id);
      setNotice(`Pengerjaan ${report.ticket_code} dimulai. Warga sudah bisa melihat status terbaru.`);
      await load(false);
      setTab('aktif');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function afterComplete(report) {
    setNotice(`Perbaikan ${report.ticket_code} selesai. Foto bukti sudah tampil di portal warga.`);
    await load(false);
    setTab('selesai');
  }

  return (
    <div className="dashboard">
      <section className="dash-hero tech-hero">
        <div className="container">
          <div className="dash-hero-top">
            <div>
              <span className="eyebrow">
                <Wrench size={14} /> Dashboard Teknisi Lapangan
              </span>
              <h1>Halo, {user?.name?.split(' ')[0] || 'Teknisi'}.</h1>
              <p>
                Kerjakan tugas yang ditugaskan pengurus, perbarui status pengerjaan, dan unggah bukti perbaikan agar warga
                tahu progresnya.
              </p>
            </div>
            <div className="dash-hero-actions">
              <LivePill connected={connected} />
              <a href={PUBLIC_HOME_URL} className="btn btn-ghost-light btn-sm" target="_blank" rel="noreferrer">
                <Ticket size={15} /> Portal Warga
              </a>
              <button type="button" className="btn btn-ghost-light btn-sm" onClick={logout}>
                <LogOut size={15} /> Keluar
              </button>
            </div>
          </div>

          <div className="dash-stats">
            <StatCard label="Total Tugas" value={stats.assigned ?? '—'} tone="navy" icon={<Inbox size={18} />} />
            <StatCard label="Sedang Dikerjakan" value={stats.active ?? '—'} tone="blue" icon={<Wrench size={18} />} />
            <StatCard label="Belum Dimulai" value={stats.queued ?? '—'} tone="sky" icon={<Clock size={18} />} />
            <StatCard label="Selesai" value={stats.completed ?? '—'} tone="emerald" icon={<CheckCircle size={18} />} />
          </div>
        </div>
      </section>

      <div className="container dash-body">
        <div className="dash-toolbar">
          <div className="dash-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari kode tiket, judul, atau lokasi tugas…"
              aria-label="Cari tugas"
            />
          </div>
          <button type="button" className="icon-btn" onClick={() => load(true)} title="Muat ulang data">
            <Refresh size={17} />
          </button>
          <span className="sync-note">
            <span className="live-dot" />
            {lastSync ? `Sinkron ${lastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : 'Memuat…'}
          </span>
        </div>

        <div className="status-tabs">
          {TABS.map((item) => {
            const count =
              item.key === 'aktif'
                ? stats.active
                : item.key === 'diterima'
                  ? stats.queued
                  : item.key === 'selesai'
                    ? stats.completed
                    : stats.assigned;
            return (
              <button
                key={item.key}
                type="button"
                className={`status-tab ${tab === item.key ? 'is-active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                {item.label}
                {count > 0 && <span className="tab-count">{count}</span>}
              </button>
            );
          })}
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        {data?.sla?.perluEskalasi > 0 && (
          <Alert tone="error" title={`${data.sla.terlambat} tugas terlambat · ${data.sla.mendekati} mendekati tenggat`}>
            Dahulukan tugas yang sudah melewati tenggat. Target waktu mengikuti urgensi laporan: Darurat 4 jam, Sedang 3
            hari, Rendah 7 hari sejak laporan dikirim warga.
          </Alert>
        )}

        <div className="panel admin-panel">
          <div className="panel-head">
            <h3>
              <Wrench size={17} /> Daftar tugas
            </h3>
            <span className="panel-sub">{data ? `${visible.length} tugas ditampilkan` : 'Memuat…'}</span>
          </div>

          {loading ? (
            <LoadingCard text="Memuat tugas Anda…" />
          ) : visible.length === 0 ? (
            <EmptyState
              title={reports.length === 0 ? 'Belum ada tugas untuk Anda' : 'Tidak ada tugas pada tab ini'}
              text={
                reports.length === 0
                  ? 'Tugas muncul di sini setelah pengurus kota menugaskan laporan yang sudah diverifikasi.'
                  : 'Pindah ke tab lain atau hapus kata kunci pencarian untuk melihat tugas lainnya.'
              }
              action={
                reports.length === 0 ? (
                  <a href={PUBLIC_HOME_URL} className="btn btn-ghost" target="_blank" rel="noreferrer">
                    Lihat portal warga
                  </a>
                ) : null
              }
            />
          ) : (
            <div className="admin-list">
              {visible.map((report) => {
                const thumb = parsePhotos(report.photo_before)[0];
                return (
                <article key={report.id} className="admin-row tech-row">
                  <div className="admin-thumb">
                    {thumb ? (
                      <img src={thumb} alt="" loading="lazy" />
                    ) : (
                      <span className="thumb-empty">
                        <Wrench size={18} />
                      </span>
                    )}
                  </div>

                  <div className="admin-main">
                    <div className="admin-row-top">
                      <span className="ticket-code">{report.ticket_code}</span>
                      <span className="meta-muted">• {timeAgo(report.created_at)}</span>
                    </div>
                    <h4>{report.title}</h4>
                    <div className="admin-row-meta">
                      <span>
                        <MapPin size={13} /> {report.location_name}
                      </span>
                      <span>{report.category}</span>
                      <span>
                        <User size={13} /> {report.reporter_name}
                      </span>
                    </div>
                    {report.location_detail && <p className="tech-location-detail">{report.location_detail}</p>}
                    {report.status === 'selesai' && report.technician_note && (
                      <p className="tech-location-detail">
                        <CheckCircle size={13} /> {report.technician_note}
                      </p>
                    )}
                  </div>

                  <div className="admin-tags">
                    <StatusBadge status={report.status} short />
                    <UrgencyBadge urgency={report.urgency} />
                    <SlaBadge sla={report.sla} compact />
                    {report.status === 'selesai' && report.completed_at && (
                      <span className="tech-mini">
                        <Clock size={13} /> {formatDateTime(report.completed_at)}
                      </span>
                    )}
                  </div>

                  <div className="tech-actions">
                    {report.status === 'diterima' && (
                      <button
                        type="button"
                        className="btn btn-navy btn-sm"
                        onClick={() => start(report)}
                        disabled={busyId === report.id}
                      >
                        {busyId === report.id ? <Spinner size={14} /> : <Play size={15} />}
                        {busyId === report.id ? 'Memulai…' : 'Mulai Kerjakan'}
                      </button>
                    )}
                    {report.status === 'dikerjakan' && (
                      <button type="button" className="btn btn-emerald btn-sm" onClick={() => setCompleting(report)}>
                        <CheckCircle size={15} /> Selesaikan
                      </button>
                    )}
                    {report.status === 'selesai' && (
                      <a
                        href={`${PUBLIC_APP_URL}/lacak?ticket=${encodeURIComponent(report.ticket_code)}`}
                        className="btn btn-ghost btn-sm"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Lihat <ArrowRight size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setCommenting(report)}
                    >
                      Komentar
                    </button>
                    <a
                      href={`${PUBLIC_APP_URL}/lacak?ticket=${encodeURIComponent(report.ticket_code)}`}
                      className="icon-btn"
                      title="Lacak di portal warga"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Ticket size={16} />
                    </a>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="dash-insight">
          <div className="panel panel-soft tech-guide">
            <div className="panel-head">
              <h3>Alur pengerjaan tugas</h3>
            </div>
            <ol className="tech-steps">
              <li>
                <span>1</span>
                <div>
                  <strong>Mulai kerjakan</strong>
                  <p>Tekan “Mulai Kerjakan” agar status berubah menjadi Sedang Dikerjakan.</p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Perbaiki di lokasi</strong>
                  <p>Gunakan data lokasi dan foto sebelum perbaikan untuk menyiapkan alat serta material.</p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Unggah bukti selesai</strong>
                  <p>Kirim satu foto hasil perbaikan dan catatan tindakan. Status langsung menjadi Selesai.</p>
                </div>
              </li>
            </ol>
          </div>

          <div className="panel panel-soft">
            <div className="panel-head">
              <h3>Ringkasan hari ini</h3>
            </div>
            <div className="tech-today">
              <div>
                <strong>{stats.active ?? 0}</strong>
                <span>tugas sedang dikerjakan</span>
              </div>
              <div>
                <strong>{stats.queued ?? 0}</strong>
                <span>tugas menunggu dimulai</span>
              </div>
              <div>
                <strong>{stats.completed ?? 0}</strong>
                <span>perbaikan selesai</span>
              </div>
              <div>
                <strong>{data?.sla?.perluEskalasi ?? 0}</strong>
                <span>tugas perlu perhatian SLA</span>
              </div>
            </div>
            <p className="meta-muted">
              Data disinkronkan otomatis. Perubahan dari pengurus langsung tampil tanpa memuat ulang halaman.
            </p>
          </div>
        </div>
      </div>

      {completing && (
        <CompleteModal
          report={completing}
          onClose={() => setCompleting(null)}
          onDone={() => afterComplete(completing)}
        />
      )}

      {commenting && (
        <CommentsModal
          report={commenting}
          onClose={() => setCommenting(null)}
        />
      )}
    </div>
  );
}
