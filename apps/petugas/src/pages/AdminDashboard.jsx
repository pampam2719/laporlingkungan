import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@shared/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { PUBLIC_HOME_URL } from '@shared/lib/urls.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';
import { CATEGORIES, URGENCIES, formatDateTime, parsePhotos, timeAgo, urgencyMeta } from '@shared/lib/format.js';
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
  AlertTriangle,
  ArrowRight,
  CheckCircle,
  Clock,
  Filter,
  Inbox,
  LogOut,
  MapPin,
  Refresh,
  Search,
  ShieldCheck,
  Ticket,
  Trash,
  User,
  Wrench,
  X,
} from '@shared/components/icons.jsx';

const STATUS_TABS = [
  { key: '', label: 'Semua' },
  { key: 'menunggu', label: 'Menunggu Verifikasi' },
  { key: 'diterima', label: 'Diterima' },
  { key: 'dikerjakan', label: 'Sedang Dikerjakan' },
  { key: 'selesai', label: 'Selesai' },
  { key: 'ditolak', label: 'Ditolak' },
];

function AdminDetail({ reportId, technicians, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [urgency, setUrgency] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [deleteMode, setDeleteMode] = useState(false);
  const [duplicates, setDuplicates] = useState([]);
  const [mergeTarget, setMergeTarget] = useState(null);
  const [commentBody, setCommentBody] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [response, similar] = await Promise.all([
        api.adminReport(reportId),
        api.adminReportDuplicates(reportId),
      ]);
      setData(response);
      setDuplicates(similar.candidates || []);
      setUrgency(response.report.urgency);
      setTechnicianId(response.report.assigned_to ? String(response.report.assigned_to) : '');
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitComment(event) {
    event.preventDefault();
    if (commentBody.trim().length < 2) {
      setError('Tanggapan minimal 2 karakter.');
      return;
    }
    setCommentBusy(true);
    setError('');
    setNotice('');
    try {
      await api.adminPostComment(reportId, commentBody.trim());
      setCommentBody('');
      await load();
      onChanged();
      setNotice('Tanggapan berhasil dikirim ke portal warga.');
    } catch (err) {
      setError(err.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function run(key, action, successMessage) {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      await action();
      await load();
      onChanged();
      setNotice(successMessage);
      setRejectMode(false);
      setRejectReason('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  // Hapus permanen: tidak memakai run() karena setelah sukses laporan sudah
  // tidak ada, jadi detail tidak boleh dimuat ulang.
  async function handleDelete() {
    setBusy('delete');
    setError('');
    setNotice('');
    try {
      await api.adminDeleteReport(report.id);
      onChanged(`Laporan ${report.ticket_code} dihapus permanen dari kedua portal.`);
      onClose();
    } catch (err) {
      setError(err.message);
      setDeleteMode(false);
    } finally {
      setBusy('');
    }
  }

  const report = data?.report;
  const timeline = data?.timeline || [];
  const comments = data?.comments || [];
  const rating = data?.rating || null;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={report ? report.title : 'Detail laporan'}
      subtitle={report ? `${report.ticket_code} • dibuat ${formatDateTime(report.created_at)}` : 'Memuat detail…'}
      footer={
        report ? (
          <div className="modal-actions">
            <span className="modal-foot-note">
              <ShieldCheck size={15} /> Setiap tindakan tercatat pada timeline dan tersinkron ke portal warga.
            </span>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Tutup
            </button>
          </div>
        ) : null
      }
    >
      {loading ? (
        <LoadingCard />
      ) : error && !report ? (
        <Alert tone="error">{error}</Alert>
      ) : (
        report && (
          <div className="admin-detail">
            {error && <Alert tone="error">{error}</Alert>}
            {notice && <Alert tone="success">{notice}</Alert>}

            <div className="detail-top">
              <div className="detail-badges">
                <StatusBadge status={report.status} />
                <UrgencyBadge urgency={report.urgency} />
                <SlaBadge sla={report.sla} />
                <span className="tag">{report.category}</span>
                <span className="tag">
                  <User size={13} /> {report.support_count || 0} dukungan
                </span>
              </div>
              <span className="meta-muted">Diperbarui {timeAgo(report.updated_at)}</span>
            </div>

            <PhotoCompare before={report.photo_before} after={report.photo_after} />

            {report.description && <p className="detail-description">{report.description}</p>}

            <div className="detail-grid">
              <div>
                <span>Lokasi</span>
                <strong>{report.location_name}</strong>
                {report.location_detail && <small>{report.location_detail}</small>}
              </div>
              <div>
                <span>Pelapor</span>
                <strong>{report.reporter_name}</strong>
                <small>{report.reporter_phone || 'Tidak mencantumkan kontak'}</small>
              </div>
              <div>
                <span>Teknisi</span>
                <strong>{report.technician_name || 'Belum ditugaskan'}</strong>
                {report.technician_specialty && <small>{report.technician_specialty}</small>}
              </div>
              <div>
                <span>Riwayat waktu</span>
                <small>Tenggat SLA: {report.sla?.dueAt ? formatDateTime(report.sla.dueAt) : '—'}</small>
                <small>Diverifikasi: {report.verified_at ? formatDateTime(report.verified_at) : '—'}</small>
                <small>Mulai dikerjakan: {report.started_at ? formatDateTime(report.started_at) : '—'}</small>
                <small>Selesai: {report.completed_at ? formatDateTime(report.completed_at) : '—'}</small>
              </div>
            </div>

            {report.status === 'ditolak' && report.rejection_reason && (
              <div className="reject-box">
                <AlertTriangle size={18} />
                <div>
                  <strong>Alasan penolakan</strong>
                  <p>{report.rejection_reason}</p>
                </div>
              </div>
            )}

            {report.status === 'selesai' && report.technician_note && (
              <div className="done-box">
                <CheckCircle size={18} />
                <div>
                  <strong>Catatan teknisi</strong>
                  <p>{report.technician_note}</p>
                </div>
              </div>
            )}

            {rating && (
              <div className="done-box">
                <CheckCircle size={18} />
                <div>
                  <strong>Penilaian kepuasan warga: {rating.score}/5</strong>
                  <p>{rating.comment || 'Tanpa catatan tambahan.'}</p>
                  <small>Dinilai {formatDateTime(rating.created_at)}</small>
                </div>
              </div>
            )}

            <div className="dup-panel">
              <div className="dup-panel-head">
                <h4>
                  <User size={15} /> Komentar &amp; tanggapan ({comments.length})
                </h4>
              </div>
              {comments.length === 0 ? (
                <p className="meta-muted">Belum ada percakapan dengan warga pada tiket ini.</p>
              ) : (
                <ul className="dup-list">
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
              <form onSubmit={submitComment} style={{ marginTop: 10 }}>
                <Field label="Kirim tanggapan petugas" htmlFor="admin-comment-body">
                  <textarea
                    id="admin-comment-body"
                    rows={2}
                    maxLength={500}
                    value={commentBody}
                    onChange={(event) => setCommentBody(event.target.value)}
                    placeholder="Tulis informasi perkembangan atau pertanyaan untuk pelapor…"
                  />
                </Field>
                <button type="submit" className="btn btn-navy btn-sm" disabled={commentBusy}>
                  {commentBusy ? <Spinner size={14} /> : <ArrowRight size={14} />} Kirim Tanggapan
                </button>
              </form>
            </div>

            <div className="dup-panel">
              <div className="dup-panel-head">
                <h4>
                  <User size={15} /> Laporan serupa &amp; dukungan
                </h4>
                <span className="support-pill">
                  <User size={13} /> {report.support_count || 0} warga juga mengalami
                </span>
              </div>
              {report.merged_into ? (
                <p className="meta-muted">
                  Laporan ini sudah digabungkan ke <strong>{report.merged_into}</strong>.
                </p>
              ) : duplicates.length === 0 ? (
                <p className="meta-muted">Tidak ada laporan lain yang mirip dengan tiket ini.</p>
              ) : (
                <>
                  <p className="meta-muted">
                    Pilih laporan yang melaporkan kerusakan sama untuk digabungkan ke tiket ini. Dukungan warga ikut
                    dialihkan.
                  </p>
                  <ul className="dup-list">
                    {duplicates.map((candidate) => (
                      <li key={candidate.id}>
                        <div className="dup-main">
                          <div className="dup-top">
                            <span className="ticket-code">{candidate.ticket_code}</span>
                            <StatusBadge status={candidate.status} short />
                            <span className="dup-score">Kemiripan {Math.round(candidate.score * 100)}%</span>
                          </div>
                          <strong>{candidate.title}</strong>
                          <small>
                            <MapPin size={12} /> {candidate.location_name} · {candidate.support_count || 0} dukungan ·{' '}
                            {timeAgo(candidate.created_at)}
                          </small>
                        </div>
                        {mergeTarget === candidate.id ? (
                          <div className="dup-confirm">
                            <span>
                              Gabungkan <strong>{candidate.ticket_code}</strong> ke {report.ticket_code}?
                            </span>
                            <div className="action-row">
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  run(
                                    'merge',
                                    () => api.adminMergeReport(report.id, candidate.id),
                                    `${candidate.ticket_code} digabungkan ke ${report.ticket_code}.`
                                  )
                                }
                              >
                                {busy === 'merge' ? <Spinner size={15} /> : <ArrowRight size={15} />} Ya, Gabungkan
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMergeTarget(null)}>
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={Boolean(busy) || Boolean(report.merged_into)}
                            onClick={() => setMergeTarget(candidate.id)}
                          >
                            Gabungkan <ArrowRight size={14} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <div className="action-grid">
              {report.status === 'menunggu' && (
                <div className="action-card">
                  <h4>Verifikasi laporan</h4>
                  <p>Periksa foto dan lokasi. Terima jika valid, atau tolak dengan alasan yang jelas.</p>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-emerald"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        run('verify', () => api.adminPatchReport(report.id, { status: 'diterima' }), 'Laporan berhasil diverifikasi.')
                      }
                    >
                      {busy === 'verify' ? <Spinner size={15} /> : <CheckCircle size={16} />} Verifikasi Laporan
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      onClick={() => setRejectMode((value) => !value)}
                      disabled={Boolean(busy)}
                    >
                      <X size={16} /> Tolak
                    </button>
                  </div>
                  {rejectMode && (
                    <div className="reject-form">
                      <Field label="Alasan penolakan" required htmlFor="reject-reason">
                        <textarea
                          id="reject-reason"
                          rows={3}
                          value={rejectReason}
                          onChange={(event) => setRejectReason(event.target.value)}
                          placeholder="Contoh: lokasi bukan aset pemerintah kota, atau laporan duplikat."
                        />
                      </Field>
                      <div className="action-row">
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            run(
                              'reject',
                              () => api.adminPatchReport(report.id, { status: 'ditolak', rejectionReason: rejectReason }),
                              'Laporan ditolak dan alasan sudah terkirim ke portal warga.'
                            )
                          }
                        >
                          {busy === 'reject' ? <Spinner size={15} /> : <X size={16} />} Konfirmasi Penolakan
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejectMode(false)}>
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="action-card">
                <h4>Ubah tingkat urgensi</h4>
                <p>Naikkan prioritas bila kerusakan berisiko membahayakan warga.</p>
                <div className="action-row">
                  <select value={urgency} onChange={(event) => setUrgency(event.target.value)}>
                    {URGENCIES.map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-navy"
                    disabled={Boolean(busy) || urgency === report.urgency}
                    onClick={() =>
                      run('urgency', () => api.adminPatchReport(report.id, { urgency }), 'Tingkat urgensi diperbarui.')
                    }
                  >
                    {busy === 'urgency' ? <Spinner size={15} /> : <AlertTriangle size={16} />} Simpan
                  </button>
                </div>
              </div>

              {['diterima', 'dikerjakan'].includes(report.status) && (
                <div className="action-card">
                  <h4>Penugasan teknisi</h4>
                  <p>Pilih teknisi lapangan yang paling sesuai dengan jenis kerusakan.</p>
                  <div className="action-row">
                    <select value={technicianId} onChange={(event) => setTechnicianId(event.target.value)}>
                      <option value="">Pilih teknisi…</option>
                      {technicians.map((tech) => (
                        <option key={tech.id} value={tech.id}>
                          {tech.name} — {tech.specialty || tech.position} ({tech.active_tasks} tugas aktif)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-navy"
                      disabled={Boolean(busy) || !technicianId || Number(technicianId) === report.assigned_to}
                      onClick={() =>
                        run('assign', () => api.adminAssign(report.id, Number(technicianId)), 'Teknisi berhasil ditugaskan.')
                      }
                    >
                      {busy === 'assign' ? <Spinner size={15} /> : <Wrench size={16} />} Tugaskan
                    </button>
                  </div>
                </div>
              )}

              {report.status === 'ditolak' && (
                <div className="action-card">
                  <h4>Buka kembali laporan</h4>
                  <p>Kembalikan laporan ke antrean verifikasi bila kondisi berubah atau laporan sempat salah ditolak.</p>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      run('reopen', () => api.adminPatchReport(report.id, { status: 'menunggu' }), 'Laporan dikembalikan ke antrean verifikasi.')
                    }
                  >
                    {busy === 'reopen' ? <Spinner size={15} /> : <Refresh size={16} />} Buka Kembali
                  </button>
                </div>
              )}
              <div className="action-card action-card-danger">
                <h4>
                  <Trash size={15} /> Hapus laporan permanen
                </h4>
                <p>
                  Laporan {report.ticket_code} akan dihapus dari Portal Petugas dan Portal Warga, termasuk foto bukti dan
                  seluruh timeline. Warga tidak bisa lagi melacak tiket ini.
                </p>
                {deleteMode ? (
                  <div className="delete-confirm">
                    <Alert tone="error" title="Yakin ingin menghapus permanen?">
                      Tindakan ini tidak bisa dibatalkan dan langsung tersinkron ke database portal warga.
                    </Alert>
                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={Boolean(busy)}
                        onClick={handleDelete}
                      >
                        {busy === 'delete' ? <Spinner size={15} /> : <Trash size={16} />} Ya, Hapus Permanen
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={Boolean(busy)}
                        onClick={() => setDeleteMode(false)}
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      disabled={Boolean(busy)}
                      onClick={() => setDeleteMode(true)}
                    >
                      <Trash size={16} /> Hapus Laporan
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="detail-timeline">
              <h4>Timeline penanganan</h4>
              <ol className="timeline timeline-compact">
                {timeline.map((item, index) => (
                  <li key={item.id} className="timeline-item">
                    <span className={`timeline-dot dot-neutral ${index === timeline.length - 1 ? 'is-current' : ''}`} />
                    <div className="timeline-content">
                      <div className="timeline-head">
                        <strong>{item.action}</strong>
                        <time>{formatDateTime(item.created_at)}</time>
                      </div>
                      {item.note && <p>{item.note}</p>}
                      <span className="timeline-actor">
                        <User size={13} /> {item.actor_name}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )
      )}
    </Modal>
  );
}

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const [filters, setFilters] = useState({ status: '', category: '', urgency: '', q: '' });
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState('');
  const [lastSync, setLastSync] = useState(null);

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const [overview, techs] = await Promise.all([api.adminOverview(filters), api.adminTechnicians()]);
        setData(overview);
        setTechnicians(techs.technicians);
        setLastSync(new Date());
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    load(true);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === search ? prev : { ...prev, q: search }));
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const connected = useLiveUpdates(
    useCallback(() => {
      load(false);
    }, [load])
  );

  const stats = data?.stats || {};
  const activeFilterCount = useMemo(
    () => [filters.status, filters.category, filters.urgency, filters.q].filter(Boolean).length,
    [filters]
  );

  function resetFilters() {
    setSearch('');
    setFilters({ status: '', category: '', urgency: '', q: '' });
  }

  return (
    <div className="dashboard">
      <section className="dash-hero">
        <div className="container">
          <div className="dash-hero-top">
            <div>
              <span className="eyebrow">
                <ShieldCheck size={14} /> Dashboard Pengurus Kota
              </span>
              <h1>Selamat bertugas, {user?.name?.split(' ')[0] || 'Pengurus'}.</h1>
              <p>
                Verifikasi laporan warga, atur prioritas, dan tugaskan teknisi. Semua perubahan langsung tampil di portal
                warga.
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
            <StatCard label="Menunggu Verifikasi" value={stats.menunggu ?? '—'} tone="amber" icon={<Clock size={18} />} />
            <StatCard label="Diterima" value={stats.diterima ?? '—'} tone="sky" icon={<CheckCircle size={18} />} />
            <StatCard label="Sedang Dikerjakan" value={stats.dikerjakan ?? '—'} tone="blue" icon={<Wrench size={18} />} />
            <StatCard label="Selesai" value={stats.selesai ?? '—'} tone="emerald" icon={<CheckCircle size={18} />} />
            <StatCard label="Ditolak" value={stats.ditolak ?? '—'} tone="red" icon={<X size={18} />} />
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
              placeholder="Cari kode tiket, judul, lokasi, atau pelapor…"
              aria-label="Cari laporan"
            />
          </div>
          <label className="select-inline">
            <Filter size={15} />
            <select
              value={filters.category}
              onChange={(event) => setFilters((prev) => ({ ...prev, category: event.target.value }))}
              aria-label="Filter kategori"
            >
              <option value="">Semua kategori</option>
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="select-inline">
            <AlertTriangle size={15} />
            <select
              value={filters.urgency}
              onChange={(event) => setFilters((prev) => ({ ...prev, urgency: event.target.value }))}
              aria-label="Filter urgensi"
            >
              <option value="">Semua urgensi</option>
              {URGENCIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="icon-btn" onClick={() => load(true)} title="Muat ulang data">
            <Refresh size={17} />
          </button>
          {activeFilterCount > 0 && (
            <button type="button" className="link-btn" onClick={resetFilters}>
              Reset filter ({activeFilterCount})
            </button>
          )}
          <span className="sync-note">
            <span className="live-dot" />
            {lastSync ? `Sinkron ${lastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : 'Memuat…'}
          </span>
        </div>

        <div className="status-tabs">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key || 'all'}
              type="button"
              className={`status-tab ${filters.status === tab.key ? 'is-active' : ''}`}
              onClick={() => setFilters((prev) => ({ ...prev, status: tab.key }))}
            >
              {tab.label}
              {tab.key === 'menunggu' && stats.menunggu > 0 && <span className="tab-count">{stats.menunggu}</span>}
            </button>
          ))}
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        {data?.sla && (
          <div className={`panel sla-panel ${data.sla.perluEskalasi > 0 ? 'has-escalation' : ''}`}>
            <div className="panel-head">
              <h3>
                <AlertTriangle size={17} /> SLA &amp; eskalasi
              </h3>
              <span className="panel-sub">Darurat 4 jam · Sedang 3 hari · Rendah 7 hari</span>
            </div>

            <div className="sla-summary">
              <div className="sla-metric sla-metric-late">
                <strong>{data.sla.terlambat}</strong>
                <span>terlambat</span>
              </div>
              <div className="sla-metric sla-metric-warn">
                <strong>{data.sla.mendekati}</strong>
                <span>mendekati tenggat</span>
              </div>
              <div className="sla-metric">
                <strong>{data.sla.kepatuhan == null ? '—' : `${data.sla.kepatuhan}%`}</strong>
                <span>selesai tepat waktu</span>
              </div>
              <div className="sla-metric">
                <strong>{data.sla.aktif}</strong>
                <span>laporan berjalan</span>
              </div>
            </div>

            {data.sla.escalations.length > 0 ? (
              <ul className="sla-list">
                {data.sla.escalations.map((item) => (
                  <li key={item.id}>
                    <span className="ticket-code">{item.ticket_code}</span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>
                        {item.location_name} · {item.urgency} · {item.technician_name || 'Belum ditugaskan'}
                      </small>
                    </div>
                    <SlaBadge sla={item.sla} compact />
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(item.id)}>
                      Tangani <ArrowRight size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sla-clear">
                <ShieldCheck size={15} /> Semua laporan yang sedang berjalan masih di dalam tenggat SLA.
              </p>
            )}
          </div>
        )}

        <div className="panel admin-panel">
          <div className="panel-head">
            <h3>
              <Inbox size={17} /> Daftar laporan
            </h3>
            <span className="panel-sub">{data ? `${data.reports.length} laporan ditampilkan` : 'Memuat…'}</span>
          </div>

          {loading ? (
            <LoadingCard text="Memuat laporan masuk…" />
          ) : !data || data.reports.length === 0 ? (
            <EmptyState
              title="Tidak ada laporan yang cocok"
              text="Ubah filter status, kategori, atau kata kunci pencarian untuk melihat laporan lain."
              action={
                activeFilterCount > 0 ? (
                  <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                    Reset filter
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="admin-list">
              {data.reports.map((report) => {
                const thumb = parsePhotos(report.photo_before)[0];
                return (
                <article key={report.id} className="admin-row">
                  <div className="admin-thumb">
                    {thumb ? (
                      <img src={thumb} alt="" loading="lazy" />
                    ) : (
                      <span className="thumb-empty">
                        <Ticket size={18} />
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
                        <User size={13} /> {report.support_count || 0} dukungan
                      </span>
                      <span>Pelapor: {report.reporter_name}</span>
                    </div>
                  </div>
                  <div className="admin-tags">
                    <StatusBadge status={report.status} short />
                    <UrgencyBadge urgency={report.urgency} />
                    <SlaBadge sla={report.sla} compact />
                    <span className={`tech-mini ${report.technician_name ? '' : 'is-empty'}`}>
                      <Wrench size={13} /> {report.technician_name || 'Belum ditugaskan'}
                    </span>
                  </div>
                  <button type="button" className="btn btn-navy btn-sm" onClick={() => setSelected(report.id)}>
                    Kelola <ArrowRight size={15} />
                  </button>
                </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="dash-insight">
          <div className="panel panel-soft">
            <div className="panel-head">
              <h3>Sebaran laporan per kategori</h3>
            </div>
            <div className="category-bars">
              {CATEGORIES.map((category) => {
                const found = (data?.byCategory || []).find((item) => item.category === category);
                const count = found?.total || 0;
                const total = data?.stats?.total || 1;
                const pct = count === 0 ? 0 : Math.max(4, Math.round((count / total) * 100));
                return (
                  <div key={category} className="category-bar">
                    <div className="category-bar-head">
                      <span>{category}</span>
                      <strong>{count}</strong>
                    </div>
                    <div className="bar-track">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="panel panel-soft">
            <div className="panel-head">
              <h3>Tim teknisi</h3>
              <span className="panel-sub">{technicians.length} personel</span>
            </div>
            <div className="tech-list">
              {technicians.map((tech) => (
                <div key={tech.id} className="tech-list-row">
                  <span className="avatar avatar-teknisi">{tech.name.slice(0, 1)}</span>
                  <div>
                    <strong>{tech.name}</strong>
                    <small>{tech.specialty || tech.position}</small>
                  </div>
                  <span className="tech-count" title="Tugas aktif">
                    {tech.active_tasks} aktif
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {selected && (
        <AdminDetail
          reportId={selected}
          technicians={technicians}
          onClose={() => setSelected(null)}
          onChanged={(message) => {
            if (message) setNotice(message);
            load(false);
          }}
        />
      )}
    </div>
  );
}
