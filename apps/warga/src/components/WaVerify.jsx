import { useState } from 'react';
import { api } from '@shared/api.js';
import { Alert, Spinner } from '@shared/components/ui.jsx';
import { CheckCircle, Phone } from '@shared/components/icons.jsx';

// Verifikasi nomor WhatsApp sebelum laporan Darurat dikirim. Tujuannya mencegah
// laporan "darurat" palsu: nomor harus benar-benar aktif dan bisa menerima kode.
export default function WaVerify({ phone, token, onVerified }) {
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [devCode, setDevCode] = useState('');

  async function sendCode() {
    setError('');
    setInfo('');
    setDevCode('');
    setSending(true);
    try {
      const result = await api.requestWaCode(phone);
      setSent(true);
      setInfo(
        result.delivery === 'terkirim'
          ? `Kode 6 digit dikirim ke WhatsApp ${phone}.`
          : 'Server ini belum punya penyedia WhatsApp, jadi kode tidak terkirim.'
      );
      if (result.devCode) setDevCode(result.devCode);
    } catch (err) {
      setError(err.message || 'Kode tidak bisa dikirim.');
    } finally {
      setSending(false);
    }
  }

  async function confirmCode() {
    setError('');
    setChecking(true);
    try {
      const result = await api.confirmWaCode(phone, code);
      onVerified(result.verificationToken);
      setInfo('Nomor WhatsApp terverifikasi.');
    } catch (err) {
      setError(err.message || 'Kode tidak sesuai.');
    } finally {
      setChecking(false);
    }
  }

  if (token) {
    return (
      <div className="wa-verify is-verified">
        <CheckCircle size={16} />
        <span>
          Nomor WhatsApp <strong>{phone}</strong> terverifikasi. Laporan Darurat siap dikirim.
        </span>
      </div>
    );
  }

  return (
    <div className="wa-verify">
      <div className="wa-verify-head">
        <Phone size={16} />
        <div>
          <strong>Verifikasi WhatsApp untuk laporan Darurat</strong>
          <small>
            Kami mengirim kode 6 digit ke nomor di atas. Hanya nomor yang benar-benar aktif yang bisa
            mengirim laporan Darurat, agar klaim mendesak tidak disalahgunakan.
          </small>
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {info && (
        <p className="wa-verify-info">
          {info}
          {devCode ? <> Kode pengembangan: <strong>{devCode}</strong></> : null}
        </p>
      )}

      <div className="wa-verify-actions">
        <button type="button" className="btn btn-navy btn-sm" onClick={sendCode} disabled={sending || !phone}>
          {sending ? <Spinner size={14} /> : <Phone size={14} />} Kirim kode
        </button>
        {sent && (
          <>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              placeholder="6 digit"
              inputMode="numeric"
              maxLength={6}
              aria-label="Kode verifikasi WhatsApp"
            />
            <button
              type="button"
              className="btn btn-emerald btn-sm"
              onClick={confirmCode}
              disabled={checking || code.length !== 6}
            >
              {checking ? <Spinner size={14} /> : <CheckCircle size={14} />} Verifikasi
            </button>
          </>
        )}
      </div>
    </div>
  );
}
