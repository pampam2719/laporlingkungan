import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/api.js';
import { saveMyTicket } from './MyReports.jsx';
import { CATEGORIES, URGENCIES, timeAgo } from '@shared/lib/format.js';
import { Alert, CopyButton, Field, StatusBadge } from '@shared/components/ui.jsx';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  Upload,
  User,
  X,
} from '@shared/components/icons.jsx';

const initialForm = {
  reporterName: '',
  reporterPhone: '',
  title: '',
  category: '',
  locationName: '',
  locationDetail: '',
  urgency: 'Sedang',
  description: '',
};

const urgencyCopy = {
  Rendah: 'Bisa dijadwalkan, tidak mengganggu aktivitas warga.',
  Sedang: 'Mengganggu kenyamanan dan perlu ditangani minggu ini.',
  Darurat: 'Membahayakan keselamatan, perlu penanganan segera.',
};

export default function ReportNew() {
  const [form, setForm] = useState(initialForm);
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [supported, setSupported] = useState({});
  const [supporting, setSupporting] = useState('');
  const [supportError, setSupportError] = useState('');
  const fileRef = useRef(null);
  const topRef = useRef(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }, [result]);

  useEffect(() => {
    if (!photo) {
      setPhotoPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  // Cari laporan serupa saat warga mengetik. Diberi jeda agar tidak memanggil
  // API pada setiap ketikan, dan dibatalkan bila formulir berubah lagi.
  useEffect(() => {
    const title = form.title.trim();
    if (title.length < 5) {
      setCandidates([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api.similarReports({
          title,
          category: form.category,
          locationName: form.locationName,
          locationDetail: form.locationDetail,
        });
        if (!cancelled) setCandidates(data.candidates || []);
      } catch {
        if (!cancelled) setCandidates([]);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.title, form.category, form.locationName, form.locationDetail]);

  async function support(candidate) {
    setSupportError('');
    setSupporting(candidate.ticket_code);
    try {
      const data = await api.supportReport(candidate.ticket_code, { reporterName: form.reporterName });
      setSupported((prev) => ({ ...prev, [candidate.ticket_code]: data.supportCount }));
    } catch (err) {
      setSupportError(err.message);
    } finally {
      setSupporting('');
    }
  }

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function pickFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrors((prev) => ({ ...prev, photo: 'File harus berupa gambar (JPG, PNG, atau WEBP).' }));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, photo: 'Ukuran foto maksimal 6 MB.' }));
      return;
    }
    setErrors((prev) => ({ ...prev, photo: undefined }));
    setPhoto(file);
  }

  function validate() {
    const next = {};
    if (form.title.trim().length < 5) next.title = 'Judul kerusakan minimal 5 karakter.';
    if (!form.category) next.category = 'Pilih kategori fasilitas.';
    if (form.locationName.trim().length < 4) next.locationName = 'Nama jalan/gedung wajib diisi.';
    if (!photo) next.photo = 'Foto bukti kerusakan wajib diunggah.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event) {
    event.preventDefault();
    setServerError('');
    if (!validate()) {
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setSubmitting(true);
    try {
      const data = new FormData();
      Object.entries(form).forEach(([key, value]) => data.append(key, value));
      data.append('photo', photo);
      const response = await api.createReport(data);
      saveMyTicket(response?.ticketCode);
      setResult(response);
      setForm(initialForm);
      setPhoto(null);
    } catch (err) {
      setServerError(err.message);
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <div className="container page-narrow" ref={topRef}>
        <div className="success-card">
          <span className="success-icon">
            <CheckCircle size={30} />
          </span>
          <h1>Laporan berhasil dikirim!</h1>
          <p>
            Terima kasih, <strong>{result.report.reporter_name}</strong>. Laporan Anda sudah masuk ke antrean
            verifikasi pengurus kota. Simpan kode tiket berikut untuk memantau progres perbaikan.
          </p>
          <div className="ticket-display">
            <span className="ticket-display-label">Kode Tiket Anda</span>
            <strong>{result.ticketCode}</strong>
            <CopyButton text={result.ticketCode} label="Salin kode" />
          </div>
          <div className="success-summary">
            <div>
              <span>Judul laporan</span>
              <strong>{result.report.title}</strong>
            </div>
            <div>
              <span>Kategori</span>
              <strong>{result.report.category}</strong>
            </div>
            <div>
              <span>Lokasi</span>
              <strong>{result.report.location_name}</strong>
            </div>
            <div>
              <span>Status awal</span>
              <strong>Menunggu Verifikasi</strong>
            </div>
          </div>
          <div className="success-actions">
            <Link to={`/lacak?ticket=${encodeURIComponent(result.ticketCode)}`} className="btn btn-navy btn-lg">
              <Clock size={17} /> Lacak Progres Laporan
            </Link>
            <button type="button" className="btn btn-ghost btn-lg" onClick={() => setResult(null)}>
              Buat laporan lain
            </button>
          </div>
          <div className="ticket-note">
            <Clock size={16} />
            <span>Tim pengurus biasanya memverifikasi laporan dalam 1×24 jam pada hari kerja.</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container page" ref={topRef}>
      <div className="page-head">
        <span className="eyebrow eyebrow-light">Formulir warga</span>
        <h1>Buat Laporan Kerusakan</h1>
        <p>
          Lengkapi detail kerusakan agar pengurus dapat memverifikasi dan menugaskan teknisi dengan cepat. Data Anda
          tersimpan aman di database terpusat.
        </p>
      </div>

      {serverError && <Alert tone="error" title="Laporan belum terkirim">{serverError}</Alert>}

      <form className="report-form" onSubmit={submit} noValidate>
        <div className="form-main">
          <section className="form-card">
            <div className="form-card-head">
              <span className="form-step">1</span>
              <div>
                <h2>Detail kerusakan</h2>
                <p>Jelaskan apa yang rusak dan di mana lokasinya.</p>
              </div>
            </div>

            <Field label="Judul kerusakan" required htmlFor="title" error={errors.title}>
              <input
                id="title"
                value={form.title}
                onChange={(event) => update('title', event.target.value)}
                placeholder="Contoh: Lampu Jalan Mati di Gang Melati"
                maxLength={120}
              />
            </Field>

            <div className="field-row">
              <Field label="Kategori fasilitas" required htmlFor="category" error={errors.category}>
                <select
                  id="category"
                  value={form.category}
                  onChange={(event) => update('category', event.target.value)}
                >
                  <option value="">Pilih kategori…</option>
                  {CATEGORIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nama jalan / gedung" required htmlFor="locationName" error={errors.locationName}>
                <input
                  id="locationName"
                  value={form.locationName}
                  onChange={(event) => update('locationName', event.target.value)}
                  placeholder="Jl. Melati No. 12"
                />
              </Field>
            </div>

            <Field label="Patokan lokasi" hint="opsional" htmlFor="locationDetail">
              <input
                id="locationDetail"
                value={form.locationDetail}
                onChange={(event) => update('locationDetail', event.target.value)}
                placeholder="Depan warung Bu Sri, dekat simpang Jl. Melati"
              />
            </Field>

            <Field label="Deskripsi tambahan" hint="opsional" htmlFor="description">
              <textarea
                id="description"
                rows={4}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
                placeholder="Ceritakan kondisi kerusakan, sejak kapan, dan dampaknya bagi warga."
                maxLength={1000}
              />
            </Field>
          </section>

          {candidates.length > 0 && (
            <section className="form-card duplicate-card">
              <div className="form-card-head">
                <span className="duplicate-step">
                  <Search size={17} />
                </span>
                <div>
                  <h2>Mungkin sudah dilaporkan</h2>
                  <p>
                    Warga lain mungkin sudah melaporkan kerusakan yang sama. Dukung laporan yang ada agar pengurus
                    melihat berapa banyak warga terdampak — atau tetap kirim laporan baru bila lokasinya berbeda.
                  </p>
                </div>
              </div>

              {supportError && <Alert tone="error">{supportError}</Alert>}

              <ul className="duplicate-list">
                {candidates.map((candidate) => {
                  const count = supported[candidate.ticket_code] ?? candidate.support_count ?? 0;
                  const isSupported = supported[candidate.ticket_code] !== undefined;
                  return (
                    <li key={candidate.id} className="duplicate-item">
                      <div className="duplicate-main">
                        <div className="duplicate-top">
                          <span className="ticket-code">{candidate.ticket_code}</span>
                          <StatusBadge status={candidate.status} short />
                          <span className="duplicate-score">Kemiripan {Math.round(candidate.score * 100)}%</span>
                        </div>
                        <strong>{candidate.title}</strong>
                        <small className="duplicate-meta">
                          <MapPin size={13} /> {candidate.location_name} · {timeAgo(candidate.created_at)}
                        </small>
                        <div className="duplicate-reasons">
                          {candidate.reasons.map((reason) => (
                            <span key={reason} className="tag">
                              {reason}
                            </span>
                          ))}
                          <span className="support-count">
                            <User size={13} /> {count} warga juga mengalami
                          </span>
                        </div>
                      </div>
                      <div className="duplicate-actions">
                        <button
                          type="button"
                          className={`btn btn-sm ${isSupported ? 'btn-ghost' : 'btn-emerald'}`}
                          disabled={isSupported || supporting === candidate.ticket_code}
                          onClick={() => support(candidate)}
                        >
                          {isSupported ? <CheckCircle size={15} /> : <User size={15} />}
                          {supporting === candidate.ticket_code
                            ? 'Mencatat…'
                            : isSupported
                              ? 'Dukungan tercatat'
                              : 'Saya juga mengalami'}
                        </button>
                        <Link
                          className="btn btn-ghost btn-sm"
                          to={`/lacak?ticket=${encodeURIComponent(candidate.ticket_code)}`}
                        >
                          Lihat <ArrowRight size={14} />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="form-card">
            <div className="form-card-head">
              <span className="form-step">2</span>
              <div>
                <h2>Tingkat urgensi</h2>
                <p>Bantu pengurus memprioritaskan laporan yang paling mendesak.</p>
              </div>
            </div>
            <div className="urgency-options">
              {URGENCIES.map((level) => (
                <label key={level} className={`urgency-option ${form.urgency === level ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="urgency"
                    value={level}
                    checked={form.urgency === level}
                    onChange={() => update('urgency', level)}
                  />
                  <span className={`urgency-marker urgency-${level.toLowerCase()}`}>
                    {level === 'Darurat' ? <AlertTriangle size={16} /> : <Clock size={16} />}
                  </span>
                  <span className="urgency-text">
                    <strong>{level}</strong>
                    <small>{urgencyCopy[level]}</small>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="form-card">
            <div className="form-card-head">
              <span className="form-step">3</span>
              <div>
                <h2>Foto bukti kerusakan</h2>
                <p>Ambil foto dari jarak yang cukup jelas. Format JPG/PNG/WEBP, maksimal 6 MB.</p>
              </div>
            </div>

            <div
              className={`upload-zone ${photoPreview ? 'has-photo' : ''} ${errors.photo ? 'has-error' : ''}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                pickFile(event.dataTransfer.files?.[0]);
              }}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') fileRef.current?.click();
              }}
            >
              {photoPreview ? (
                <>
                  <img src={photoPreview} alt="Pratinjau foto bukti kerusakan" />
                  <button
                    type="button"
                    className="upload-remove"
                    onClick={(event) => {
                      event.stopPropagation();
                      setPhoto(null);
                      if (fileRef.current) fileRef.current.value = '';
                    }}
                    aria-label="Hapus foto"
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
                    <Upload size={24} />
                  </span>
                  <strong>Tarik foto ke sini atau klik untuk memilih</strong>
                  <small>Foto membantu teknisi menyiapkan alat dan material yang tepat.</small>
                </div>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => pickFile(event.target.files?.[0])}
            />
            {errors.photo && <span className="field-error">{errors.photo}</span>}
            {photo && <p className="upload-filename">Terpilih: {photo.name}</p>}
          </section>

          <section className="form-card">
            <div className="form-card-head">
              <span className="form-step">4</span>
              <div>
                <h2>Data pelapor</h2>
                <p>Opsional untuk publik, namun tersimpan di database agar pengurus dapat menghubungi Anda.</p>
              </div>
            </div>
            <div className="field-row">
              <Field label="Nama pelapor" hint="opsional" htmlFor="reporterName">
                <div className="input-with-icon">
                  <User size={17} />
                  <input
                    id="reporterName"
                    value={form.reporterName}
                    onChange={(event) => update('reporterName', event.target.value)}
                    placeholder="Nama Anda (atau kosongkan sebagai Warga Anonim)"
                  />
                </div>
              </Field>
              <Field label="Nomor kontak / WhatsApp" hint="opsional" htmlFor="reporterPhone">
                <div className="input-with-icon">
                  <Clock size={17} />
                  <input
                    id="reporterPhone"
                    value={form.reporterPhone}
                    onChange={(event) => update('reporterPhone', event.target.value)}
                    placeholder="08xx-xxxx-xxxx"
                    inputMode="tel"
                  />
                </div>
              </Field>
            </div>
          </section>
        </div>

        <aside className="form-side">
          <div className="side-card">
            <h3>Ringkasan laporan</h3>
            <div className="summary-row">
              <span>Judul</span>
              <strong>{form.title || 'Belum diisi'}</strong>
            </div>
            <div className="summary-row">
              <span>Kategori</span>
              <strong>{form.category || 'Belum dipilih'}</strong>
            </div>
            <div className="summary-row">
              <span>Lokasi</span>
              <strong>{form.locationName || 'Belum diisi'}</strong>
            </div>
            <div className="summary-row">
              <span>Urgensi</span>
              <strong>{form.urgency}</strong>
            </div>
            <div className="summary-row">
              <span>Foto bukti</span>
              <strong>{photo ? 'Siap diunggah' : 'Belum ada'}</strong>
            </div>
            <button type="submit" className="btn btn-emerald btn-lg btn-block" disabled={submitting}>
              {submitting ? 'Mengirim laporan…' : 'Kirim Laporan'}
              {!submitting && <ArrowRight size={17} />}
            </button>
            <p className="side-note">
              <ShieldCheck size={15} /> Kode tiket muncul otomatis setelah laporan terkirim.
            </p>
          </div>

          <div className="side-card side-tip">
            <h3>
              <MapPin size={16} /> Tips foto bukti
            </h3>
            <ul>
              <li>Ambil dari jarak 1–3 meter agar kerusakan terlihat jelas.</li>
              <li>Sertakan patokan sekitar (tiang, nomor rumah, atau papan nama).</li>
              <li>Untuk kerusakan malam hari, aktifkan lampu kilat.</li>
            </ul>
          </div>
        </aside>
      </form>
    </div>
  );
}
