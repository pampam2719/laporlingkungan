import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/api.js';
import {
  Alert,
  CopyButton,
  LoadingCard,
  Spinner,
  StatusBadge,
} from '@shared/components/ui.jsx';
import { AlertTriangle, ArrowRight, Camera, Check, Trash, Phone } from '@shared/components/icons.jsx';
import {
  CATEGORIES,
  PHONE_DIGITS_MAX,
  URGENCY_OPTIONS,
  phoneDigitsError,
  sanitizePhoneDigits,
  timeAgo,
} from '@shared/lib/format.js';
import { nikError, sanitizeNik } from '@shared/lib/nik.js';
import WaVerify from './WaVerify.jsx';

const ACCEPTED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILES = 3;
const MAX_BYTES = 6 * 1024 * 1024;

function tipForCategory(category) {
  const found = CATEGORIES.find(item => item.toLowerCase().replace(/[\s-]+/g, '') === category.toLowerCase().replace(/[\s-]+/g, ''));
  if (!found) return '';
  return `Setelah memilih "${found}", langsung masukkan lokasi dan kalimat singkat alasan laporan, misalnya "jalan macet karena sumbatan air".`;
}

export default function QuickReportForm({
  deferredCategory,
  deferredLocation,
  deferredTitle,
}) {
  const [files, setFiles] = useState([]);
  const [fileErrors, setFileErrors] = useState({});
  const [category, setCategory] = useState(deferredCategory || '');
  const [title, setTitle] = useState(deferredTitle || '');
  const [locationName, setLocationName] = useState(deferredLocation?.location_name || '');
  const [locationDetail, setLocationDetail] = useState(deferredLocation?.location_detail || '');
  const [description, setDescription] = useState('');
  const [urgency, setUrgency] = useState(deferredLocation?.urgency || '');
  const [reporterPhone, setReporterPhone] = useState('');
  const [nik, setNik] = useState('');
  const [waToken, setWaToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState('');

  const openPicker = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.multiple = true;
    input.capture = 'environment';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = () => {
      const added = Array.from(input.files || []);
      addFiles(added);
      input.remove();
    };
    input.click();
    input.remove();
  };

  const addFiles = (incoming) => {
    const valid = [];
    const errors = {};

    for (const file of incoming) {
      if (!file) continue;
      if (!ACCEPTED_MIME.includes(file.type)) {
        errors[file.name] = 'Foto hanya boleh JPG, PNG, atau WEBP.';
        continue;
      }
      if (file.size === 0) {
        errors[file.name] = 'Foto kosong, coba pilih ulang.';
        continue;
      }
      if (file.size > MAX_BYTES) {
        errors[file.name] = 'Foto maksimal 6 MB.';
        continue;
      }
      if (files.length + valid.length >= MAX_FILES) {
        errors[file.name] = `Maksimal ${MAX_FILES} foto.`;
        break;
      }
      if (valid.some(item => item.name === file.name && item.size === file.size)) {
        continue;
      }
      valid.push(file);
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

  const clearFileError = (name) => {
    setFileErrors(prev => {
      const copy = { ...prev };
      delete copy[name];
      return copy;
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const items = Array.from(e.dataTransfer.files || []);
    addFiles(items);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handlePaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const images = items
      .map(item => item.getAsFile())
      .filter(Boolean)
      .filter(file => ACCEPTED_MIME.includes(file.type) && file.size <= MAX_BYTES && file.size > 0);

    if (images.length) {
      e.preventDefault();
      addFiles(images);
    }
  };

  const phoneMessage = phoneDigitsError(reporterPhone);
  const nikMessage = nik.trim() ? nikError(nik) : '';
  const nikOk = urgency === 'Darurat' ? !nikError(nik) : !nikMessage;
  const waOk = urgency !== 'Darurat' || Boolean(waToken);
  const canSubmit =
    category && title.trim() && locationName.trim() && urgency && !phoneMessage && nikOk && waOk && !submitting;

  const submit = async () => {
    if (!canSubmit) return;

    setSubmitting(true);
    setError('');

    try {
      const form = new FormData();
      form.append('category', category);
      form.append('title', title.trim());
      form.append('location_name', locationName.trim());
      form.append('location_detail', locationDetail.trim());
      form.append('urgency', urgency);
      form.append('description', description.trim());
      form.append('reporter_name', 'Warga');
      form.append('reporter_phone', reporterPhone);
      if (nik.trim()) form.append('nik', sanitizeNik(nik));
      if (waToken) form.append('verification_token', waToken);
      files.forEach(file => form.append('photo', file));

      // api.createReport mengembalikan JSON hasil parse, bukan Response.
      const data = await api.createReport(form);
      setSuccess(data);
    } catch (err) {
      setError(err.message || 'Gagal mengirim laporan.');
    } finally {
      setSubmitting(false);
    }
  };

  const suggested = category ? tipForCategory(category) : null;

  return (
    <section className="quick-form" aria-label="Form laporan cepat">
      <div className="quick-form-head">
        <h2>Laporkan masalah dari HP</h2>
        <p>
          Pilih foto, pilih kategori, dan masukkan lokasi. Nama jalan atau lingkungan wajib diisi;
          RT/RW atau titik GPS opsional, membantu kami menemukan lokasi dengan lebih tepat.
        </p>
      </div>

      {error && <Alert tone="error" title="Gagal mengirim">{error}</Alert>}

      {success && (
        <Alert tone="success" title="Laporan terkirim">
          <p>Berikut bukti tiket Anda. Simpan atau kirim ke diri sendiri agar tidak hilang.</p>
          <div className="quick-proof">
            <span className="ticket-code ticket-code-lg">{success.ticketCode}</span>
            <a
              href="/lacak"
              className="btn btn-navy btn-sm"
            >
              Lihat status laporan <ArrowRight size={14} />
            </a>
            <CopyButton text={success.ticketCode} label="Salin kode tiket" />
          </div>
          {success.report && (
            <p className="quick-proof-sub">
              Lokasi: <strong>{success.report.location_name}</strong>
              {success.report.location_detail && <> — {success.report.location_detail}</>}
              {' · '}
              status: <strong>{success.report.status}</strong>
            </p>
          )}
        </Alert>
      )}

      {!success && (
        <>
          <div className="quick-field">
            <label className="field-label" id="qr-category-label">
              Kategori <span aria-hidden="true">*</span>
              <span className="field-hint">Saat ini ditemukan: {CATEGORIES.slice(0, 3).join(', ')}</span>
            </label>
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
              aria-labelledby="qr-category-label"
            >
              <option value="">Pilih kategori laporan</option>
              {CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            {suggested && (
              <p className="quick-suggestion">
                Petunjuk: {suggested}
              </p>
            )}
          </div>

          <div className="quick-field">
            <label className="field-label" id="qr-title-label">
              Judul singkat <span aria-hidden="true">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Contoh: Jalan macet karena sumbatan air"
              maxLength={120}
              aria-labelledby="qr-title-label"
            />
            {title.trim().length > 90 && (
              <span className="quick-char-count">{title.length}/120</span>
            )}
          </div>

          <div className="quick-field">
            <label className="field-label" id="qr-location-label">
              Lokasi <span aria-hidden="true">*</span>
              <span className="field-hint">Nama jalan wajib; RT/RW atau titik GPS opsional</span>
            </label>
            <div className="quick-location-row">
              <input
                type="text"
                value={locationName}
                onChange={e => setLocationName(e.target.value)}
                placeholder="Jalan..."
                maxLength={80}
                aria-labelledby="qr-location-label"
                className="quick-location-main"
              />
              <input
                type="text"
                value={locationDetail}
                onChange={e => setLocationDetail(e.target.value)}
                placeholder="RT/RW atau titik GPS (opsional)"
                maxLength={80}
                aria-label="Detil lokasi opsional (RT/RW atau GPS)"
                className="quick-location-detail"
                onPaste={handlePaste}
              />
            </div>
            <p className="quick-location-hint">
              Contoh: <code>Jl. Melati No. 12</code>, <code>Gang Anggrek RT 02 RW 01</code>,
              atau <code>6.9123, 106.8234</code>.
            </p>
          </div>

          <div className="quick-field">
            <label className="field-label" id="qr-photos-label">
              Foto bukti <span aria-hidden="true">*</span>
              <span className="field-hint">Maksimal {MAX_FILES} file, {MAX_BYTES / 1024 / 1024} MB per file</span>
            </label>
            <div className="quick-photos-wrap" onDrop={handleDrop} onDragOver={handleDragOver}>
              <button type="button" className="quick-picker-btn" onClick={openPicker}>
                <Camera size={32} />
                <span>Pilih dari kamera atau galeri</span>
                <span className="quick-drop-hint">JPG, PNG, atau WEBP</span>
              </button>

              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                capture="environment"
                style={{ display: 'none' }}
                id="quick-report-photos"
                aria-label="Pilih foto bukti"
                onChange={e => addFiles(Array.from(e.target.files || []))}
              />

              <div className="quick-photos">
                {files.map(file => (
                  <div key={file.name} className="quick-photo-item">
                    <span className="quick-photo-check" title="Foto sebelumnya">
                      <Check size={14} />
                    </span>
                    <span className="quick-photo-name">{file.name}</span>
                    <span className="quick-photo-size">{(file.size / 1024 / 1024).toFixed(1)} MB</span>
                    {fileErrors[file.name] && (
                      <span className="quick-photo-error">{fileErrors[file.name]}</span>
                    )}
                    <button
                      type="button"
                      className="quick-photo-remove"
                      onClick={() => removeFile(file.name)}
                      aria-label="Hapus"
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <p className="quick-upload-rules">
              Jika picker diblok, izinkan akses kamera/galeri pada perangkat atau ketik angka koordinat di kolom lokasi.
              Foto tidak didukung dengan baik dari clipboard tanpa izin akses file.
            </p>
          </div>

          <div className="quick-field">
            <label className="field-label" id="qr-description-label">
              Deskripsi singkat
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Apa yang terlihat? Kapan terjadinya?"
            />
          </div>

          <div className="quick-field">
            <span className="field-label" id="qr-urgency-label">
              Tingkat urgensi <span aria-hidden="true">*</span>
              <span className="field-hint">dasar prioritas penanganan</span>
            </span>
            <div className="urgency-options" role="radiogroup" aria-labelledby="qr-urgency-label" aria-describedby="qr-urgency-help">
              {URGENCY_OPTIONS.map(item => {
                const selected = urgency === item.value;
                return (
                  <label key={item.value} className={`urgency-option urgency-tone-${item.tone} ${selected ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="urgency"
                      value={item.value}
                      checked={selected}
                      onChange={() => setUrgency(item.value)}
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
            <p className="urgency-help" id="qr-urgency-help">
              Pilih sesuai kondisi saat ini. Ragu di antara dua pilihan? Pilih <strong>Sedang</strong>;
              petugas akan menyesuaikan prioritas setelah verifikasi.
            </p>
          </div>

          <div className="quick-field">
            <label className="field-label" id="qr-phone-label">
              Nomor HP / WhatsApp <span aria-hidden="true">*</span>
              <span className="field-hint">Wajib untuk notifikasi status via WhatsApp</span>
            </label>
            <input
              type="tel"
              value={reporterPhone}
              onChange={e => {
                setReporterPhone(sanitizePhoneDigits(e.target.value));
                setWaToken('');
              }}
              placeholder="081234567890"
              maxLength={PHONE_DIGITS_MAX}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="tel"
              aria-labelledby="qr-phone-label"
            />
            {phoneMessage && reporterPhone && (
              <p className="field-error">{phoneMessage}</p>
            )}
            <p className="quick-field-hint">
              Hanya angka 0-9, 8–16 digit, tanpa spasi atau tanda baca. Contoh: 081234567890.
            </p>
          </div>

          <div className="quick-field">
            <label className="field-label" htmlFor="qr-nik">
              NIK (sesuai KTP){' '}
              {urgency === 'Darurat' ? <span aria-hidden="true">*</span> : null}
              <span className="field-hint">{urgency === 'Darurat' ? 'wajib untuk Darurat' : 'opsional'}</span>
            </label>
            <input
              id="qr-nik"
              type="text"
              value={nik}
              onChange={e => setNik(sanitizeNik(e.target.value))}
              placeholder="16 digit, mis. 3171234567890001"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={16}
            />
            {nikMessage && <p className="field-error">{nikMessage}</p>}
            <p className="quick-field-hint">
              16 digit: kode wilayah (6), tanggal lahir (6), nomor urut (4). Tidak ditampilkan ke publik.
            </p>
          </div>

          {urgency === 'Darurat' && (
            <WaVerify phone={reporterPhone} token={waToken} onVerified={setWaToken} />
          )}

          <button
            type="submit"
            className="btn btn-navy btn-lg"
            disabled={!canSubmit}
            onClick={submit}
          >
            {submitting ? <Spinner size={16} /> : <Phone size={17} />}
            {submitting ? 'Mengirim…' : 'Kirim laporan'}
          </button>

          <p className="quick-submit-note">
            Setelah dikirim, buka halaman{' '}
            <Link to="/lacak">lacak laporan</Link> untuk melihat status dan foto perbaikan.
          </p>
        </>
      )}

      <p className="quick-meta">
        Petunjuk tambahan: jika HP lain memberi masukan, catat kode tiket dan komentar langsung di halaman lacak atau
        tulis ulang di sini. Kode tiket adalah salah satu opsi pelacak laporan; Anda juga bisa mencari
        dari kategori dan lokasi laporan publik.
      </p>
    </section>
  );
}
