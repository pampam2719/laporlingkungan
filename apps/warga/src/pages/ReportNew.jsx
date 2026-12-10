import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@shared/api.js';
import { formatDateTime, urgencyMeta } from '@shared/lib/format.js';
import {
  Alert,
  CopyButton,
  EmptyState,
  Field,
  LoadingCard,
  Spinner,
} from '@shared/components/ui.jsx';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle,
  MapPin,
  Phone,
  Trash,
  Search,
  User,
} from '@shared/components/icons.jsx';
import {
  CATEGORIES,
  PHONE_DIGITS_MAX,
  URGENCY_OPTIONS,
  phoneDigitsError,
  sanitizePhoneDigits,
} from '@shared/lib/format.js';
import { nikError, sanitizeNik } from '@shared/lib/nik.js';
import WaVerify from '../components/WaVerify.jsx';
import { saveDraft } from '../lib/offlineDrafts.js';

const MAX_FILES = 3;
const MAX_BYTES = 6 * 1024 * 1024;

function acceptForCategory(category) {
  return CATEGORIES.includes(category) ? undefined : 'Catatan yang Anda masukkan tidak dikenal. Coba pilih dari daftar.';
}

function buildLocExample(locationName, locationDetail) {
  if (!locationName.trim()) return 'Jl. Contoh No. 12 RT 02 RW 01';
  const parts = [locationName.trim()];
  if (locationDetail.trim()) parts.push(locationDetail.trim());
  return parts.join(', ');
}

export default function ReportNew() {
  const navigate = useNavigate();
  const [files, setFiles] = useState([]);
  const [fileErrors, setFileErrors] = useState({});
  const [form, setForm] = useState({
    title: '',
    category: '',
    locationName: '',
    locationDetail: '',
    urgency: '',
    description: '',
    reporterName: '',
    reporterPhone: '',
    nik: '',
    kind: 'keluhan',
    incidentAt: (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })(),
    anonymous: false,
    isPrivate: false,
    accessPin: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [draftSaved, setDraftSaved] = useState(null);
  const [waToken, setWaToken] = useState('');
  const [resident, setResident] = useState(null);

  // Akun warga kota menentukan boleh-tidaknya laporan privat dikirim, jadi
  // statusnya diperiksa saat form dibuka dan nama/nomor ikut diisikan.
  useEffect(() => {
    let alive = true;
    api
      .residentMe()
      .then((data) => {
        if (!alive) return;
        setResident(data.resident);
        if (data.resident) {
          setForm((prev) => ({
            ...prev,
            reporterName: prev.reporterName || data.resident.name,
            reporterPhone: prev.reporterPhone || data.resident.phone,
          }));
        }
      })
      .catch(() => {
        if (alive) setResident(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const addFiles = (incoming) => {
    const valid = [];
    const errors = {};
    for (const file of incoming) {
      if (!file) continue;
      if (file.type !== 'image/jpeg' && file.type !== 'image/png' && file.type !== 'image/webp') {
        errors[file.name] = 'Foto hanya boleh JPG, PNG, atau WEBP.';
      } else if (file.size === 0) {
        errors[file.name] = 'Foto kosong, coba pilih ulang.';
      } else if (file.size > MAX_BYTES) {
        errors[file.name] = 'Foto maksimal 6 MB.';
      } else if (files.length + valid.length >= MAX_FILES) {
        errors[file.name] = `Maksimal ${MAX_FILES} foto.`;
        break;
      } else if (valid.some(item => item.name === file.name && item.size === file.size)) {
        continue;
      } else {
        valid.push(file);
      }
    }
    setFiles(prev => [...prev, ...valid]);
    setFileErrors(prev => ({ ...prev, ...errors }));
  };

  const removeFile = (name) => {
    setFiles(prev => prev.filter(item => item.name !== name));
    setFileErrors(prev => {
      const copy = { ...prev };
      delete copy[name];
      return copy;
    });
  };

  const clearFileError = (name) => setFileErrors(prev => {
    const copy = { ...prev };
    delete copy[name];
    return copy;
  });

  const openPicker = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.multiple = true;
    input.capture = 'environment';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = () => {
      addFiles(Array.from(input.files || []));
      input.remove();
    };
    input.click();
    input.remove();
  }, [files]);

  const handleDrop = (e) => {
    e.preventDefault();
    addFiles(Array.from(e.dataTransfer.files || []));
  };

  const handleDragOver = (e) => e.preventDefault();

  const handlePaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const images = items
      .map(item => item.getAsFile())
      .filter(Boolean)
      .filter(file => file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp');

    if (images.length) {
      e.preventDefault();
      addFiles(images);
    }
  };

  const updateForm = (patch) => setForm(prev => ({ ...prev, ...patch }));

  const validateForm = () => {
    const warnings = [];
    if (!form.title.trim()) warnings.push('Judul laporan wajib diisi.');
    if (!form.category) warnings.push('Kategori wajib dipilih.');
    if (!form.locationName.trim()) warnings.push({
      field: 'locationName',
      message: 'Nama jalan/lingkungan wajib diisi.',
    });
    if (form.locationName.trim().length < 4) warnings.push({
      field: 'locationName',
      message: 'Nama lokasi terlalu pendek; sertakan nama jalan dan RT/RW atau patokan.',
    });
    if (!form.urgency) warnings.push({
      field: 'urgency',
      message: 'Pilih tingkat urgensi laporan.',
    });
    const phoneMessage = phoneDigitsError(form.reporterPhone);
    if (phoneMessage) warnings.push({ field: 'reporterPhone', message: phoneMessage });
    if (form.isPrivate && !resident) {
      warnings.push({
        field: 'isPrivate',
        message: 'Laporan privat hanya untuk warga kota terdaftar. Masuk atau daftar dulu di menu Warga Kota.',
      });
    }
    if (form.nik.trim()) {
      const nikMessage = nikError(form.nik);
      if (nikMessage) warnings.push({ field: 'nik', message: nikMessage });
    } else if (form.urgency === 'Darurat') {
      warnings.push({ field: 'nik', message: 'Laporan Darurat wajib menyertakan NIK 16 digit sesuai KTP.' });
    }
    if (form.urgency === 'Darurat' && !waToken) {
      warnings.push({ field: 'wa', message: 'Verifikasi WhatsApp dulu sebelum mengirim laporan Darurat.' });
    }
    if (!files.length) warnings.push('Tambahkan setidaknya satu foto.');
    return warnings;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const warnings = validateForm();
    if (warnings.length) {
      setForm(prev => {
        const warn = {};
        warnings.forEach((w, idx) => {
          if (w.field) warn[w.field] = w.message;
        });
        return { ...prev, formErrors: warn };
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = new FormData();
      payload.append('title', form.title.trim());
      payload.append('category', form.category);
      payload.append('location_name', form.locationName.trim());
      payload.append('location_detail', form.locationDetail.trim());
      payload.append('urgency', form.urgency);
      payload.append('description', form.description.trim());
      payload.append('reporter_name', form.reporterName.trim() || 'Warga');
      payload.append('reporter_phone', form.reporterPhone.trim());
      if (form.nik.trim()) payload.append('nik', sanitizeNik(form.nik));
      if (waToken) payload.append('verification_token', waToken);
      payload.append('kind', form.kind);
      payload.append('incident_at', form.incidentAt);
      payload.append('anonymous', form.anonymous ? '1' : '0');
      payload.append('is_private', form.isPrivate ? '1' : '0');
      if (form.isPrivate) payload.append('access_pin', form.accessPin.trim());
      files.forEach(file => payload.append('photo', file));

      // api.createReport sudah mengembalikan JSON hasil parse (shared/api.js).
      const data = await api.createReport(payload);
      setSuccess(data);
    } catch (err) {
      // Tanpa status HTTP berarti fetch gagal total: sinyal hilang atau server
      // tidak terjangkau. Isian dan foto disimpan supaya tidak hilang.
      if (err.offline) {
        try {
          const draft = await saveDraft({
            form: {
              title: form.title.trim(),
              category: form.category,
              location_name: form.locationName.trim(),
              location_detail: form.locationDetail.trim(),
              urgency: form.urgency,
              description: form.description.trim(),
              reporter_name: form.reporterName.trim() || 'Warga',
              reporter_phone: form.reporterPhone.trim(),
              nik: sanitizeNik(form.nik),
              ...(waToken ? { verification_token: waToken } : {}),
              kind: form.kind,
              incident_at: form.incidentAt,
              anonymous: form.anonymous ? '1' : '0',
              is_private: form.isPrivate ? '1' : '0',
              ...(form.isPrivate ? { access_pin: form.accessPin.trim() } : {}),
            },
            files,
          });
          setDraftSaved(draft);
          setForm(prev => ({ ...prev, formErrors: {} }));
          return;
        } catch {
          // IndexedDB tidak tersedia: jatuh ke pesan kesalahan biasa.
        }
      }
      setForm(prev => ({ ...prev, formErrors: { submit: err.message || 'Gagal membuat laporan.' } }));
    } finally {
      setSubmitting(false);
    }
  };

  const warnings = validateForm();

  if (success) {
    return (
      <div className="container page">
        <div className="page-head">
          <span className="eyebrow eyebrow-light">Laporan baru</span>
          <h1>Laporan terkirim</h1>
        </div>
        <div className="panel">
          <CopyButton text={success.ticketCode} label="Salin kode tiket" />
          <div className="proof-row">
            <span className="ticket-code ticket-code-lg">{success.ticketCode}</span>
            <Link to="/lacak" className="btn btn-navy">
              Lacak laporan <ArrowRight size={15} />
            </Link>
            <a href={`mailto:?subject=Laporan%20Portals%20Warga&body=${encodeURIComponent(success.ticketCode)}`}
              className="btn btn-ghost"
            >
              <Phone size={15} /> Kirim ke diri sendiri
            </a>
          </div>
          <EmptyState
            title="Laporan Anda tersimpan"
            text={`Kode tiket Anda: ${success.ticketCode}. Gunakan kode ini untuk lacak laporan atau minta bantuan.`}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="page-head">
        <span className="eyebrow eyebrow-light">Laporan baru</span>
        <h1>Buat Laporan</h1>
        <p>Unggah bukti photo, tulis judul, dan masukkan lokasi. Laporan akan masuk ke queue teknisi yang bertugas di wilayah tersebut.</p>
      </div>

      <form onSubmit={handleSubmit}>
        {draftSaved && (
          <Alert tone="info" title="Laporan disimpan di perangkat">
            Koneksi terputus saat mengirim, jadi isi dan foto laporan disimpan sebagai draf. Buka{' '}
            <Link to="/laporan-saya">Laporan Saya</Link> untuk mengirim ulang begitu sinyal kembali.
          </Alert>
        )}
        {warnings.map((w, idx) => {
          if (typeof w === 'string') return <Alert key={idx} tone="error">{w}</Alert>;
          if (w.field && w.message) return <Alert key={idx} tone="error">{w.message}</Alert>;
          return null;
        })}

        <div className="form-grid">
          <Field label="Judul laporan" required error={form.formErrors?.title}>
            <input
              type="text"
              value={form.title}
              onChange={e => updateForm({ title: e.target.value })}
              placeholder="Contoh: Jalan macet karena sumbatan air"
            />
          </Field>

          <Field label="Kategori" required error={form.formErrors?.category}>
            <select
              value={form.category}
              onChange={e => updateForm({ category: e.target.value })}
            >
              <option value="">Pilih kategori</option>
              {CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
          </Field>

          <Field label="Nama jalan / lingkungan" required error={form.formErrors?.locationName} htmlFor="location-name">
            <input
              id="location-name"
              type="text"
              value={form.locationName}
              onChange={e => updateForm({ locationName: e.target.value })}
              placeholder="Jl. Melati No. 12"
            />
          </Field>

          <Field label="RT/RW atau titik GPS" hint="Opsional" error={form.formErrors?.locationDetail}>
            <input
              type="text"
              value={form.locationDetail}
              onChange={e => updateForm({ locationDetail: e.target.value })}
              placeholder="RT 02 / RW 01 atau 6.9123, 106.8234"
            />
          </Field>

          <div className={`field urgency-field ${form.formErrors?.urgency ? 'has-error' : ''}`}>
            <span className="field-label" id="urgency-label">
              Tingkat urgensi <span className="req">*</span>
              <span className="field-hint">dasar prioritas penanganan</span>
            </span>
            <div className="urgency-options" role="radiogroup" aria-labelledby="urgency-label" aria-describedby="urgency-help">
              {URGENCY_OPTIONS.map(item => {
                const selected = form.urgency === item.value;
                return (
                  <label key={item.value} className={`urgency-option urgency-tone-${item.tone} ${selected ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="urgency"
                      value={item.value}
                      checked={selected}
                      onChange={e => updateForm({ urgency: e.target.value })}
                    />
                    <span className={`urgency-marker urgency-${item.value.toLowerCase()}`} aria-hidden="true">
                      <span className="urgency-marker-dot" />
                    </span>
                    <span className="urgency-text">
                      <strong>{item.label} · {item.headline}</strong>
                      <small>{item.description}</small>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="urgency-help" id="urgency-help">
              Pilih sesuai kondisi saat ini. Ragu di antara dua pilihan? Pilih <strong>Sedang</strong>;
              petugas akan menyesuaikan prioritas setelah verifikasi.
            </p>
            {form.formErrors?.urgency && <span className="field-error">{form.formErrors.urgency}</span>}
          </div>

          {form.urgency === 'Darurat' && (
            <WaVerify phone={form.reporterPhone} token={waToken} onVerified={setWaToken} />
          )}

          <Field label="Deskripsi singkat">
            <textarea
              rows={4}
              value={form.description}
              onChange={e => updateForm({ description: e.target.value })}
              placeholder="Jelaskan masalah dan apa yang ingin anda minta teknisi lakukan."
            />
          </Field>
        </div>

        <div className="form-group">
          <Field label="Unggah bukti photo" required error={form.formErrors?.photo}>
            <PhotoUpload
              files={files}
              fileErrors={fileErrors}
              onAdd={addFiles}
              onRemove={removeFile}
              onClearError={clearFileError}
              openPicker={openPicker}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              maxFiles={MAX_FILES}
              maxBytes={MAX_BYTES}
            />
          </Field>
        </div>

        <div className="form-grid">
          <Field label="Nama pelapor" required htmlFor="reporter-name">
            <input
              id="reporter-name"
              type="text"
              value={form.reporterName}
              onChange={e => updateForm({ reporterName: e.target.value })}
              placeholder="Nama Anda"
            />
          </Field>

          <Field label="Nomor HP / WhatsApp" required hint="Hanya angka 0-9, 8–16 digit" error={form.formErrors?.reporterPhone}>
            <input
              type="tel"
              value={form.reporterPhone}
              onChange={e => {
                updateForm({ reporterPhone: sanitizePhoneDigits(e.target.value) });
                // Nomor berubah = verifikasi sebelumnya tidak berlaku lagi.
                setWaToken('');
              }}
              placeholder="081234567890"
              autoComplete="tel"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={PHONE_DIGITS_MAX}
            />
            <small className="field-hint">Tanpa spasi, tanda +, atau huruf. Contoh: 081234567890.</small>
          </Field>

          <Field
            label="NIK (sesuai KTP)"
            required={form.urgency === 'Darurat'}
            hint={form.urgency === 'Darurat' ? 'wajib untuk Darurat' : 'opsional'}
            error={form.formErrors?.nik}
            htmlFor="nik"
          >
            <input
              id="nik"
              type="text"
              value={form.nik}
              onChange={e => updateForm({ nik: sanitizeNik(e.target.value) })}
              placeholder="16 digit, mis. 3171234567890001"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={16}
            />
            <small className="field-hint">
              16 digit: kode wilayah (6), tanggal lahir (6), nomor urut (4). Tidak ditampilkan ke publik.
            </small>
          </Field>

          <Field label="Jenis laporan" required htmlFor="kind">
            <select
              id="kind"
              value={form.kind}
              onChange={e => updateForm({ kind: e.target.value })}
            >
              {/* Nilai harus sama dengan yang diterima API (/api/meta). */}
              <option value="keluhan">Keluhan Lapangan</option>
              <option value="usulan">Usulan Perbaikan</option>
              <option value="informasi">Tanya Layanan</option>
            </select>
          </Field>

          <Field label="Tanggal kejadian" hint="Opsional, isi bila tahu tanggal kejadiannya">
            <input
              type="date"
              value={form.incidentAt}
              onChange={e => updateForm({ incidentAt: e.target.value })}
            />
          </Field>

          <Field label="Laporan anonim" hint="Opsional">
            <label className="checkbox-wrap">
              <input
                type="checkbox"
                checked={form.anonymous}
                onChange={e => updateForm({ anonymous: e.target.checked })}
              />
              <span>Laporkan secara anonim</span>
            </label>
          </Field>

          <Field
            label="Laporan privat"
            hint={resident ? 'khusus warga terdaftar' : 'perlu akun warga kota'}
          >
            <label className="checkbox-wrap">
              <input
                type="checkbox"
                checked={form.isPrivate}
                disabled={!resident}
                onChange={e => updateForm({ isPrivate: e.target.checked })}
              />
              <span>Laporan privat (khusus warga terdaftar)</span>
            </label>
            <small className="field-hint">
              {resident ? (
                <>Terdaftar sebagai <strong>{resident.name}</strong>. Laporan privat tidak tampil di beranda atau peta publik.</>
              ) : (
                <><Link to="/warga-kota">Masuk atau daftar Warga Kota</Link> untuk membuka laporan privat.</>
              )}
            </small>
            {form.formErrors?.isPrivate && <span className="field-error">{form.formErrors.isPrivate}</span>}
          </Field>

          {form.isPrivate && (
            <Field label="PIN akses (4-6 digit)" required htmlFor="access-pin">
              <input
                id="access-pin"
                type="password"
                value={form.accessPin}
                onChange={e => updateForm({ accessPin: e.target.value })}
                placeholder="4-6 digit"
              />
            </Field>
          )}
        </div>

        <div className="form-group">
          <PhotoUpload
            files={files}
            fileErrors={fileErrors}
            onAdd={addFiles}
            onRemove={removeFile}
            onClearError={clearFileError}
            openPicker={openPicker}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            maxFiles={MAX_FILES}
            maxBytes={MAX_BYTES}
          />
        </div>

        <div className="form-group">
          <button type="submit" className="btn btn-navy btn-lg" disabled={submitting}>
            {submitting ? <Spinner size={16} /> : <Camera size={17} />}
            {submitting ? 'Mengirim...' : 'Kirim Laporan'}
          </button>
          <p className="form-note">
            Setelah dikirim, buka halaman <Link to="/lacak">lacak laporan</Link> untuk melihat status dan foto perbaikan.
          </p>
        </div>
      </form>
    </div>
  );
}

function PhotoUpload({
  files,
  fileErrors,
  onAdd,
  onRemove,
  onClearError,
  openPicker,
  onDrop,
  onDragOver,
  accept,
  capture,
  maxFiles,
  maxBytes,
}) {
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault();
    onDrop(e);
    setDragActive(false);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = () => setDragActive(false);

  const handlePaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const images = items
      .map(item => item.getAsFile())
      .filter(Boolean)
      .filter(file => file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp');

    if (images.length) {
      e.preventDefault();
      onAdd(images);
    }
  };

  return (
    <div className="photo-upload" onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave}>
      <div className={`dropzone${dragActive ? ' active' : ''}`} onClick={openPicker}>
        <input
          type="file"
          accept={accept}
          multiple
          capture={capture}
          style={{ display: 'none' }}
          id="photo-picker"
          onChange={e => onAdd(Array.from(e.target.files || []))}
        />
        <label htmlFor="photo-picker" className="dropzone-label">
          <Camera size={32} />
          <span>Drag & drop foto, atau klik untuk memilih</span>
          <span className="dropzone-hint">JPG, PNG, atau WEBP</span>
        </label>
      </div>

      <div className="photo-preview">
        {files.map((file, idx) => (
          <div key={idx} className="photo-thumb">
            <img src={URL.createObjectURL(file)} alt={file.name} />
                          <button
                type="button"
                className="remove-photo"
                onClick={e => { e.stopPropagation(); onRemove(file.name); }}
                aria-label="Hapus"
              >
                <Trash size={14} />
              </button>
            {fileErrors[file.name] && (
              <span className="photo-error">{fileErrors[file.name]}</span>
            )}
          </div>
        ))}
      </div>

      <p className="photo-error-list">
        {Object.values(fileErrors).filter(Boolean).map((error, idx) => (
          <Alert key={idx} tone="error">{error}</Alert>
        ))}
      </p>
    </div>
  );
}
