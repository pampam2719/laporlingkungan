import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import { saveMyTicket } from '../pages/MyReports.jsx';
import { timeAgo } from '@shared/lib/format.js';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle,
  Loader,
  Lock,
  MapPin,
  ShieldCheck,
  Star,
  Upload,
  X,
} from '@shared/components/icons.jsx';

const KINDS = [
  { key: 'keluhan', label: 'Pengaduan Lingkungan', icon: AlertTriangle },
  { key: 'usulan', label: 'Usulan Perbaikan', icon: Star },
  { key: 'informasi', label: 'Permintaan Informasi', icon: ShieldCheck },
];

const URGENCY_OPTIONS = [
  { key: 'Rendah', label: 'Biasa' },
  { key: 'Sedang', label: 'Mendesak' },
  { key: 'Darurat', label: 'Darurat' },
];

function toLocalInput(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function QuickReportForm() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [kind, setKind] = useState('keluhan');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Penerangan');
  const [urgency, setUrgency] = useState('Sedang');
  const [incidentAt, setIncidentAt] = useState(toLocalInput(new Date()));
  const [locationName, setLocationName] = useState('');
  const [locationDetail, setLocationDetail] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const [isPrivate, setIsPrivate] = useState(false);
  const [accessPin, setAccessPin] = useState('');
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [gpsState, setGpsState] = useState('');

  // Buat & bersihkan object URL agar tidak bocor memori saat user mengetik.
  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    setPreviews(urls);
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);

  // Deteksi laporan serupa saat warga mengetik judul/lokasi (kecuali rahasia).
  useEffect(() => {
    const trimmed = title.trim();
    if (isPrivate || trimmed.length < 5) {
      setCandidates([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api.similarReports({
          title: trimmed,
          category,
          locationName,
          locationDetail,
        });
        if (!cancelled) setCandidates(data.candidates || []);
      } catch {
        if (!cancelled) setCandidates([]);
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [title, category, locationName, locationDetail, isPrivate]);

  function addFiles(next) {
    const accepted = [];
    for (const file of next) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > 6 * 1024 * 1024) continue;
      accepted.push(file);
    }
    setFiles((current) => {
      const merged = [...current, ...accepted].slice(0, 3);
      return merged;
    });
  }

  function removeFile(index) {
    setFiles((current) => current.filter((_, i) => i !== index));
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragOver(false);
    addFiles(Array.from(event.dataTransfer?.files || []));
  }

  function validate() {
    const next = {};
    if (title.trim().length < 5) next.title = 'Topik minimal 5 karakter.';
    if (description.trim().length < 20) next.description = 'Kronologi minimal 20 karakter.';
    if (locationName.trim().length < 4) next.locationName = 'Nama jalan/gedung wajib diisi.';
    if (!files.length) next.photo = 'Minimal 1 foto bukti wajib diunggah.';
    if (isPrivate && !/^[0-9]{4,6}$/.test(accessPin)) {
      next.accessPin = 'PIN akses 4-6 digit wajib diisi.';
    }
    if (reporterPhone && !/^[0-9+()\-\s]{8,20}$/.test(reporterPhone)) {
      next.reporterPhone = 'Nomor kontak tidak valid.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function useGps() {
    if (!navigator.geolocation) {
      setGpsState('Perangkat ini tidak mendukung GPS.');
      return;
    }
    setGpsState('Mengambil lokasi...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setLocationDetail(`Koordinat ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
        setGpsState('Lokasi GPS terpasang.');
      },
      () => setGpsState('Izin lokasi ditolak atau tidak tersedia.')
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('category', category);
      form.append('locationName', locationName.trim());
      form.append('locationDetail', locationDetail.trim());
      form.append('urgency', urgency);
      form.append('description', description.trim());
      form.append('reporterName', reporterName.trim() || 'Warga Anonim');
      form.append('reporterPhone', reporterPhone.trim());
      form.append('kind', kind);
      if (incidentAt) {
        const parsedDate = new Date(incidentAt);
        if (!Number.isNaN(parsedDate.getTime())) {
          form.append('incidentAt', parsedDate.toISOString());
        }
      }
      form.append('anonymous', anonymous ? '1' : '0');
      form.append('is_private', isPrivate ? '1' : '0');
      if (isPrivate) form.append('accessPin', accessPin);
      files.forEach((file) => form.append('photo', file));
      // api.createReport sudah mem-parse JSON dan melempar Error bila !res.ok.
      const body = await api.createReport(form);
      saveMyTicket(body?.ticketCode);
      setSuccess(body);
      setTitle('');
      setDescription('');
      setLocationName('');
      setLocationDetail('');
      setFiles([]);
      setCandidates([]);
      setAccessPin('');
    } catch (error) {
      setErrors({ submit: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="gov-form-card">
        <div className="gov-success">
          <span className="gov-success-badge">
            <CheckCircle size={14} />
            Laporan terkirim
          </span>
          <h3>Simpan kode tiket Anda</h3>
          <p>
            Gunakan kode ini untuk memantau progres penanganan dan memberikan penilaian setelah
            laporan selesai ditangani.
          </p>
          <span className="gov-ticket">{success.ticketCode}</span>
          <div className="gov-grid-2" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="gov-btn gov-btn-primary gov-btn-block"
              onClick={() => navigate(`/laporan/${encodeURIComponent(success.ticketCode)}`)}
            >
              Lihat bukti laporan
              <ArrowRight size={16} />
            </button>
            <button
              type="button"
              className="gov-btn gov-btn-outline gov-btn-block"
              onClick={() => setSuccess(null)}
            >
              Buat laporan lain
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form className="gov-form-card" onSubmit={handleSubmit} noValidate>
      <div className="gov-form-head">
        <h2>Laporkan Sekarang</h2>
        <span>Tanpa akun &middot; Tanpa biaya</span>
      </div>

      <div className="gov-tabs" role="radiogroup" aria-label="Jenis laporan">
        {KINDS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              role="radio"
              aria-checked={kind === item.key}
              className={`gov-tab${kind === item.key ? ' is-active' : ''}`}
              onClick={() => setKind(item.key)}
            >
              <Icon size={15} />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className={`gov-field${errors.title ? ' is-error' : ''}`}>
        <div className="gov-field-label">
          <span>Judul Laporan</span>
          <small>{title.length}/120</small>
        </div>
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Contoh: Lampu jalan padam di Jl. Melati"
          maxLength={120}
        />
        {errors.title && <div className="gov-field-error">{errors.title}</div>}
      </div>

      {candidates.length > 0 && (
        <div className="gov-notice" role="status">
          <AlertTriangle size={17} />
          <div>
            <strong>Mungkin sudah dilaporkan:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {candidates.map((item) => (
                <li key={item.ticket_code}>
                  <Link to={`/lacak?ticket=${encodeURIComponent(item.ticket_code)}`}>{item.ticket_code}</Link>{' '}
                  — {item.title} ({timeAgo(item.created_at)}, {item.support_count || 0} dukungan)
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className={`gov-field${errors.description ? ' is-error' : ''}`}>
        <div className="gov-field-label">
          <span>Uraian Lengkap</span>
          <small style={{ color: description.trim().length >= 20 ? 'var(--gov-soft-ink)' : undefined }}>
            {description.trim().length}/20
          </small>
        </div>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Jelaskan apa yang terjadi, kapan, dan dampaknya bagi warga."
        />
        {errors.description && <div className="gov-field-error">{errors.description}</div>}
      </div>

      <div className="gov-grid-3">
        <div className="gov-field">
          <div className="gov-field-label">
            <span>
              <Calendar size={13} /> Tanggal Kejadian
            </span>
          </div>
          <input
            type="datetime-local"
            value={incidentAt}
            onChange={(event) => setIncidentAt(event.target.value)}
          />
        </div>
        <div className="gov-field">
          <div className="gov-field-label">
            <span>Kategori Masalah</span>
          </div>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="Penerangan">Penerangan</option>
            <option value="Jalan & Trotoar">Infrastruktur (Jalan &amp; Trotoar)</option>
            <option value="Drainase & Kebersihan">Kebersihan &amp; Drainase</option>
            <option value="Gedung & Fasilitas Umum">Fasilitas Umum</option>
          </select>
        </div>
        <div className="gov-field">
          <div className="gov-field-label">
            <span>Tingkat Urgensi</span>
          </div>
          <select value={urgency} onChange={(event) => setUrgency(event.target.value)}>
            {URGENCY_OPTIONS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={`gov-field${errors.locationName ? ' is-error' : ''}`}>
        <div className="gov-field-label">
          <span>
            <MapPin size={13} /> Lokasi Kejadian
          </span>
          <button type="button" className="gov-inline-btn" onClick={useGps}>
            <MapPin size={12} />
            Pin Lokasi
          </button>
        </div>
        <input
          type="text"
          value={locationName}
          onChange={(event) => setLocationName(event.target.value)}
          placeholder="Nama jalan / gedung"
        />
        {errors.locationName && <div className="gov-field-error">{errors.locationName}</div>}
      </div>

      <div className="gov-field">
        <div className="gov-field-label">
          <span>Detail Lokasi / Patokan</span>
        </div>
        <input
          type="text"
          value={locationDetail}
          onChange={(event) => setLocationDetail(event.target.value)}
          placeholder="Depan warung, dekat simpang, atau koordinat GPS"
        />
        {gpsState && <div className="gov-gps-note">{gpsState}</div>}
      </div>

      <div className="gov-grid-2">
        <div className="gov-field">
          <div className="gov-field-label">
            <span>Nama Pelapor (opsional)</span>
          </div>
          <input
            type="text"
            value={reporterName}
            onChange={(event) => setReporterName(event.target.value)}
            placeholder="Kosongkan untuk anonim"
          />
        </div>
        <div className={`gov-field${errors.reporterPhone ? ' is-error' : ''}`}>
          <div className="gov-field-label">
            <span>Kontak / WhatsApp (opsional)</span>
          </div>
          <input
            type="tel"
            value={reporterPhone}
            onChange={(event) => setReporterPhone(event.target.value)}
            placeholder="08xx-xxxx-xxxx"
          />
          {errors.reporterPhone && <div className="gov-field-error">{errors.reporterPhone}</div>}
        </div>
      </div>

      <div className={`gov-field${errors.photo ? ' is-error' : ''}`}>
        <div className="gov-field-label">
          <span>
            <Camera size={13} /> Bukti Foto
          </span>
          <small>Hingga 3 foto (JPG/PNG/WEBP), maks 6 MB</small>
        </div>
        {files.length ? (
          <div style={{ display: 'grid', gap: 8 }}>
            {files.map((file, index) => (
              <div key={`${file.name}-${index}`} className="gov-preview">
                {previews[index] ? <img src={previews[index]} alt={`Pratinjau ${file.name}`} /> : null}
                <div>
                  <strong>{file.name}</strong>
                  <small>{Math.round(file.size / 1024)} KB</small>
                </div>
                <button
                  type="button"
                  className="gov-link-btn"
                  onClick={() => removeFile(index)}
                  aria-label={`Hapus ${file.name}`}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {files.length < 3 && (
              <button
                type="button"
                className="gov-inline-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} />
                Tambah foto
              </button>
            )}
          </div>
        ) : (
          <label
            className={`gov-dropzone${dragOver ? ' is-over' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <Upload size={22} />
            <strong>Seret &amp; lepas foto di sini</strong>
            <span>atau klik untuk memilih dari perangkat</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => addFiles(Array.from(event.target.files || []))}
            />
          </label>
        )}
        {errors.photo && <div className="gov-field-error">{errors.photo}</div>}
      </div>

      <div className="gov-privacy">
        <label className="gov-privacy-card">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          <strong>Anonim</strong>
          <small>Nama pelapor disembunyikan dari publik.</small>
        </label>
        <label className="gov-privacy-card">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(event) => setIsPrivate(event.target.checked)}
          />
          <strong>Rahasia</strong>
          <small>Laporan hanya diakses petugas berwenang.</small>
        </label>
      </div>

      {isPrivate && (
        <div className={`gov-field${errors.accessPin ? ' is-error' : ''}`}>
          <div className="gov-field-label">
            <span>
              <Lock size={13} /> PIN Akses (4-6 digit)
            </span>
          </div>
          <input
            type="password"
            inputMode="numeric"
            value={accessPin}
            onChange={(event) => setAccessPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Hanya Anda dan petugas yang mengetahui"
          />
          {errors.accessPin && <div className="gov-field-error">{errors.accessPin}</div>}
        </div>
      )}

      {urgency === 'Darurat' && (
        <div className="gov-notice">
          <AlertTriangle size={17} />
          <p>
            Untuk kejadian darurat yang mengancam keselamatan, hubungi <a href="tel:112">112</a>{' '}
            terlebih dahulu. Laporan ini tetap diproses dengan tenggat 4 jam.
          </p>
        </div>
      )}

      <div className="gov-reminder">
        <ShieldCheck size={18} />
        <p>
          Jangan Takut Lapor, Semua Layanan Gratis! Identitas Anda terlindungi sepenuhnya dan tidak
          ada pungutan biaya apa pun.
        </p>
      </div>

      {errors.submit && <div className="gov-error">{errors.submit}</div>}

      <button
        type="submit"
        className="gov-btn gov-btn-primary gov-btn-lg gov-btn-block"
        disabled={submitting}
      >
        {submitting ? (
          <>
            <Loader size={16} className="gov-spin" />
            Mengirim...
          </>
        ) : (
          <>
            Kirim Laporan Sekarang
            <ArrowRight size={17} />
          </>
        )}
      </button>
    </form>
  );
}
