import { useCallback, useRef, useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@shared/api.js';
import { useLiveUpdates } from '@shared/hooks/useLiveUpdates.js';
import { formatDateTime, timeAgo, urgencyMeta } from '@shared/lib/format.js';
import {
  Alert,
  CopyButton,
  EmptyState,
  LivePill,
  LoadingCard,
  PhotoCompare,
  SlaBadge,
  Spinner,
  StatusBadge,
} from '@shared/components/ui.jsx';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle,
  MapPin,
  Search,
  Star,
  User,
  Wrench,
} from '@shared/components/icons.jsx';
import { Timeline } from './Track.jsx';

export default function ReportProof() {
  const { code } = useParams();
  const codeRef = useRef(code);
  useEffect(() => { codeRef.current = code; }, [code]);

  const looksValid = (value) => /^#LPR-\\d{4}-\\d{3}$/i.test(String(value ?? '').trim());

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingMessage, setRatingMessage] = useState('');
  const [ratingError, setRatingError] = useState('');
  const [pin, setPin] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [comments, setComments] = useState([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentName, setCommentName] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [dataBusy, setDataBusy] = useState(false);
  const [dataMessage, setDataMessage] = useState('');
  const [dataError, setDataError] = useState('');
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseConfirm, setEraseConfirm] = useState('');
  const [eraseMessage, setEraseMessage] = useState('');
  const [eraseError, setEraseError] = useState('');

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const response = await api.track(code);
        setData(response);
        setError('');
        if (!response.locked) {
          api
            .reportComments(code, response.report?.is_private ? pin : undefined)
            .then((payload) => setComments(payload.comments || []))
            .catch(() => setComments([]));
        }
        if (response.rating) {
          setScore(response.rating.score);
          setComment(response.rating.comment || '');
        }
      } catch (err) {
        if (!silent) {
          setData(null);
          setError(err.message);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [code]
  );

  useEffect(() => {
    if (!code || !looksValid(code)) {
      if (!code) {
        setData(null);
        setError('Masukkan kode tiket terlebih dahulu.');
      } else {
        setData(null);
        setError('Format kode tiket tidak dikenal. Gunakan kode seperti #LPR-2026-004.');
      }
      setLoading(false);
    } else {
      load();
    }
  }, [code]);

  const connected = useLiveUpdates(
    useCallback(
      (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.ticketCode && payload.ticketCode.toUpperCase() === String(code).toUpperCase()) {
            load(true);
          }
        } catch {
          /* abaikan event rusak */
        }
      },
      [code, load]
    )
  );

  async function unlockReport(event) {
    event.preventDefault();
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const response = await api.unlockReport(code, pin);
      setData(response);
      api
        .reportComments(code, pin)
        .then((payload) => setComments(payload.comments || []))
        .catch(() => setComments([]));
    } catch (err) {
      setUnlockError(err.message);
    } finally {
      setUnlockBusy(false);
    }
  }

  async function submitComment(event) {
    event.preventDefault();
    if (commentBody.trim().length < 2) {
      setCommentError('Komentar minimal 2 karakter.');
      return;
    }
    setCommentBusy(true);
    setCommentError('');
    try {
      await api.postComment(code, {
        authorName: commentName.trim() || 'Warga',
        body: commentBody.trim(),
        pin: data?.report?.is_private ? pin : undefined,
      });
      setCommentBody('');
      const payload = await api.reportComments(code, data?.report?.is_private ? pin : undefined);
      setComments(payload.comments || []);
    } catch (err) {
      setCommentError(err.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function submitRating(event) {
    event.preventDefault();
    if (!score) {
      setRatingError('Pilih nilai 1 sampai 5 terlebih dahulu.');
      return;
    }
    setRatingBusy(true);
    setRatingError('');
    setRatingMessage('');
    try {
      const response = await api.rateReport(code, { score, comment: comment.trim() || undefined });
      setData((previous) => (previous ? { ...previous, rating: response.rating } : previous));
      setRatingMessage('Terima kasih, penilaian Anda tersimpan.');
    } catch (err) {
      setRatingError(err.message);
    } finally {
      setRatingBusy(false);
    }
  }

  async function downloadData() {
    setDataBusy(true);
    setDataError('');
    setDataMessage('');
    try {
      const payload = await api.myData(code);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `data-laporan-${code}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDataMessage('Data pribadi Anda berhasil diunduh.');
    } catch (err) {
      setDataError(err.message);
    } finally {
      setDataBusy(false);
    }
  }

  async function eraseData() {
    if (eraseConfirm.trim().toUpperCase() !== 'HAPUS') {
      setEraseError('Ketik HAPUS untuk mengonfirmasi.');
      return;
    }
    setEraseBusy(true);
    setEraseError('');
    setEraseMessage('');
    try {
      await api.eraseData(code, eraseConfirm.trim());
      setEraseMessage('Data pribadi Anda telah dihapus/anonimkan. Laporan tetap tersimpan untuk statistik.');
      setEraseConfirm('');
      load(true);
    } catch (err) {
      setEraseError(err.message);
    } finally {
      setEraseBusy(false);
    }
  }

  const report = data?.report;
  const shareUrl =
    report && typeof window !== 'undefined'
      ? `${window.location.origin}/laporan/${encodeURIComponent(report.ticket_code)}`
      : '';
  const shareText = report ? `${report.ticket_code} — ${report.title}\n${shareUrl}` : '';

  if (data?.locked) {
    return (
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">Laporan Terkunci</span>
        <h1>{data.report.ticket_code}</h1>
        <p>
          Isi laporan ini hanya dapat dibuka oleh petugas verifikator dan pemegang PIN akses.
        </p>
        <form className="v2-panel" style={{ maxWidth: 420, marginTop: 16 }} onSubmit={unlockReport}>
          <div className="v2-field">
            <div className="v2-field-label">
              <span>PIN Akses (4-6 digit)</span>
            </div>
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              placeholder="Masukkan PIN"
            />
          </div>
          {unlockError && <div className="v2-error">{unlockError}</div>}
          <button
            type="submit"
            className="v2-btn v2-btn-solid v2-btn-block"
            disabled={unlockBusy}
            style={{ marginTop: 12 }}
          >
            {unlockBusy ? 'Membuka...' : 'Buka Laporan'}
          </button>
        </form>
        <p style={{ marginTop: 16 }}>
          <Link to="/">Kembali ke beranda</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="container page">
      <p className="proof-breadcrumb">
        <Link to="/transparansi">Transparansi</Link> / <span>Bukti laporan</span>
      </p>

      {error && (
        <Alert tone="error" title="Laporan tidak ditemukan">
          {error}
        </Alert>
      )}

      {loading && !report && <LoadingCard text="Memuat bukti laporan…" />}

      {!loading && !report && !error && (
        <EmptyState
          title="Bukti laporan tidak tersedia"
          text="Periksa kembali tautan atau kode tiket yang Anda gunakan."
          action={
            <Link to="/lacak" className="btn btn-navy">
              Lacak laporan <ArrowRight size={15} />
            </Link>
          }
        />
      )}

      {report && (
        <>
          <div className="page-head">
            <div>
              <span className="ticket-code ticket-code-lg">{report.ticket_code}</span>
              <h1>{report.title}</h1>
              <p>
                {report.location_name}
                {report.location_detail ? ` — ${report.location_detail}` : ''} · dibuat {timeAgo(report.created_at)}
              </p>
              <div className="track-tags">
                <StatusBadge status={report.status} />
                <span className={`tag tag-${urgencyMeta(report.urgency).tone}`}>
                  Urgensi {urgencyMeta(report.urgency).label}
                </span>
                <SlaBadge sla={report.sla} />
                <span className="tag">{report.category}</span>
              </div>
            </div>
            <LivePill connected={connected} />
          </div>

          <div className="share-row">
            <CopyButton text={shareUrl} label="Salin tautan bukti" />
            <a
              className="btn btn-ghost btn-sm"
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noreferrer"
            >
              Bagikan via WhatsApp
            </a>
            <span className="proof-note">
              Halaman ini bisa dibuka tanpa login. Nomor telepon pelapor dan teknisi tidak ditampilkan.
            </span>
          </div>

          {report.merged_into && (
            <div className="merge-note">
              <AlertTriangle size={18} />
              <div>
                <strong>Laporan ini sudah digabungkan</strong>
                <p>
                  Dukungan warga dialihkan ke{' '}
                  <Link to={`/laporan/${encodeURIComponent(report.merged_into)}`}>{report.merged_into}</Link>.
                </p>
              </div>
            </div>
          )}

          <div className="proof-grid">
            <div>
              <div className="panel">
                <div className="panel-head">
                  <h3>Bukti foto sebelum &amp; sesudah</h3>
                  <span className="panel-sub">Diunggah warga dan teknisi</span>
                </div>
                <PhotoCompare before={report.photo_before} after={report.photo_after} />
              </div>

              {report.description && (
                <div className="panel">
                  <div className="panel-head">
                    <h3>Deskripsi laporan</h3>
                  </div>
                  <p className="proof-note">{report.description}</p>
                </div>
              )}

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

              <div className="panel">
                <div className="panel-head">
                  <h3>Komentar & Tanggapan</h3>
                  <span className="panel-sub">Percakapan dua arah</span>
                </div>
                {comments.length === 0 ? (
                  <p className="proof-note">Belum ada komentar.</p>
                ) : (
                  <ul className="v2-list">
                    {comments.map((item) => (
                      <li key={item.comment_id}>
                        <strong>{item.author_name}</strong>{' '}
                        <span className="v2-muted" style={{ fontSize: 12 }}>
                          ({item.author_type}) · {formatDateTime(item.created_at)}
                        </span>
                        <p style={{ margin: '4px 0 0' }}>{item.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={submitComment} style={{ marginTop: 12 }}>
                  <label className="field">
                    <span className="field-label">Nama (opsional)</span>
                    <input
                      type="text"
                      value={commentName}
                      onChange={(event) => setCommentName(event.target.value)}
                      placeholder="Warga"
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Komentar</span>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={commentBody}
                      onChange={(event) => setCommentBody(event.target.value)}
                      placeholder="Tulis tanggapan atau pertanyaan..."
                    />
                  </label>
                  {commentError && <Alert tone="error">{commentError}</Alert>}
                  <button type="submit" className="btn btn-outline" disabled={commentBusy}>
                    {commentBusy ? 'Mengirim...' : 'Kirim Komentar'}
                  </button>
                </form>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3>Penilaian warga</h3>
                  <span className="panel-sub">Terbuka setelah laporan selesai</span>
                </div>
                {report.status !== 'selesai' ? (
                  <p className="proof-note">
                    Penilaian bisa diberikan setelah teknisi menyelesaikan perbaikan dan bukti foto diunggah.
                  </p>
                ) : data.rating ? (
                  <div className="rating-block">
                    <Star size={24} />
                    <div>
                      <strong>{data.rating.score}/5</strong>
                      <p className="proof-note">
                        Dinilai {formatDateTime(data.rating.created_at)}
                        {data.rating.comment ? ` — ${data.rating.comment}` : ''}
                      </p>
                    </div>
                  </div>
                ) : (
                  <form className="rating-form" onSubmit={submitRating}>
                    <div className="rating-scale" role="radiogroup" aria-label="Nilai kepuasan 1 sampai 5">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={score === value}
                          aria-label={`Nilai ${value} dari 5`}
                          className={score === value ? 'is-active' : ''}
                          onClick={() => setScore(value)}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                    <label className="field">
                      <span className="field-label">Catatan (opsional)</span>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={comment}
                        onChange={(event) => setComment(event.target.value)}
                        placeholder="Contoh: teknisi datang cepat, hasil perbaikan rapi."
                      />
                    </label>
                    {ratingError && <Alert tone="error">{ratingError}</Alert>}
                    {ratingMessage && <Alert tone="info">{ratingMessage}</Alert>}
                    <button type="submit" className="btn btn-emerald" disabled={ratingBusy}>
                      {ratingBusy ? <Spinner size={15} /> : <Star size={15} />} Simpan penilaian
                    </button>
                  </form>
                )}
              </div>
            </div>

            <aside>
              <div className="panel">
                <h3>Ringkasan</h3>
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
                      <small>Identitas lengkap hanya terlihat oleh petugas.</small>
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
                <div className="help-actions">
                  <Link className="btn btn-ghost btn-sm" to={`/lacak?ticket=${encodeURIComponent(report.ticket_code)}`}>
                    Lacak &amp; dukung laporan <ArrowRight size={15} />
                  </Link>
                </div>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3>Timeline penanganan</h3>
                </div>
                <Timeline items={data.timeline} />
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3>Hak data Anda</h3>
                  <span className="panel-sub">Privasi pelapor</span>
                </div>
                <p className="proof-note" style={{ marginBottom: 10 }}>
                  Unduh salinan data pribadi yang tersimpan, atau minta penghapusan identitas Anda
                  (laporan tetap ada untuk statistik).
                </p>
                <div className="help-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={dataBusy}
                    onClick={downloadData}
                  >
                    {dataBusy ? 'Mengunduh…' : 'Unduh data saya (JSON)'}
                  </button>
                </div>
                {dataMessage && <Alert tone="info">{dataMessage}</Alert>}
                {dataError && <Alert tone="error">{dataError}</Alert>}
                <div style={{ marginTop: 12 }}>
                  <label className="field">
                    <span className="field-label">Ketik HAPUS untuk konfirmasi</span>
                    <input
                      type="text"
                      value={eraseConfirm}
                      onChange={(event) => setEraseConfirm(event.target.value)}
                      placeholder="HAPUS"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={eraseBusy}
                    onClick={eraseData}
                    style={{ marginTop: 8 }}
                  >
                    {eraseBusy ? 'Memproses…' : 'Hapus data pribadi saya'}
                  </button>
                </div>
                {eraseMessage && <Alert tone="info">{eraseMessage}</Alert>}
                {eraseError && <Alert tone="error">{eraseError}</Alert>}
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
