import { useEffect, useState } from 'react';
import { Check, Clock, Copy, Loader, X } from './icons.jsx';
import { STATUS_META, formatDateTime, parsePhotos, slaMeta, statusMeta, urgencyMeta } from '../lib/format.js';

export function StatusBadge({ status, short = false }) {
  const meta = statusMeta(status);
  return <span className={`badge badge-${meta.tone}`}>{short ? meta.short : meta.label}</span>;
}

export function UrgencyBadge({ urgency }) {
  const meta = urgencyMeta(urgency);
  return (
    <span className={`urgency urgency-${meta.tone}`}>
      <span className="urgency-dot" />
      {meta.label}
    </span>
  );
}

export function SlaBadge({ sla, compact = false }) {
  if (!sla || sla.state === 'ditolak') return null;
  const meta = slaMeta(sla);
  return (
    <span
      className={`sla-badge sla-${meta.tone}`}
      title={sla.dueAt ? `Tenggat penanganan ${formatDateTime(sla.dueAt)} (${sla.windowHours} jam)` : undefined}
    >
      <Clock size={12} /> {compact ? meta.short : meta.label}
    </span>
  );
}

export function LivePill({ connected }) {
  return (
    <span className={`live-pill ${connected ? 'is-live' : ''}`}>
      <span className="live-dot" />
      {connected ? 'Live • data otomatis diperbarui' : 'Menghubungkan ulang…'}
    </span>
  );
}

export function PhotoCompare({ before, after, compact = false }) {
  const beforeList = parsePhotos(before);
  const afterList = parsePhotos(after);
  if (!beforeList.length && !afterList.length) {
    return (
      <div className={`photo-empty ${compact ? 'photo-empty-sm' : ''}`}>
        <span>Tidak ada foto bukti</span>
      </div>
    );
  }
  return (
    <div className={`photo-compare ${afterList.length ? 'has-after' : 'single'} ${compact ? 'is-compact' : ''}`}>
      {beforeList.map((src, index) => (
        <figure className="photo-pane" key={`before-${src}-${index}`}>
          <img
            src={src}
            alt={`Foto bukti kerusakan sebelum perbaikan${beforeList.length > 1 ? ` (${index + 1})` : ''}`}
            loading="lazy"
          />
          <figcaption>{beforeList.length > 1 ? `Sebelum (${index + 1}/${beforeList.length})` : 'Sebelum'}</figcaption>
        </figure>
      ))}
      {afterList.map((src, index) => (
        <figure className="photo-pane" key={`after-${src}-${index}`}>
          <img
            src={src}
            alt={`Foto bukti setelah perbaikan${afterList.length > 1 ? ` (${index + 1})` : ''}`}
            loading="lazy"
          />
          <figcaption className="after">
            {afterList.length > 1 ? `Sesudah (${index + 1}/${afterList.length})` : 'Sesudah'}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function StatCard({ label, value, tone = 'navy', icon, hint }) {
  return (
    <div className={`stat-card stat-${tone}`}>
      <div className="stat-top">
        <span className="stat-icon">{icon}</span>
        <span className="stat-label">{label}</span>
      </div>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function Alert({ tone = 'info', title, children }) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}

export function EmptyState({ title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-illustration">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <rect x="10" y="14" width="44" height="36" rx="6" fill="none" stroke="currentColor" strokeWidth="2.5" />
          <path d="M10 26h44" stroke="currentColor" strokeWidth="2.5" />
          <path d="M22 36h12M22 42h20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="17" cy="20" r="1.6" fill="currentColor" />
        </svg>
      </div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, required, error, htmlFor, children }) {
  return (
    <label className={`field ${error ? 'has-error' : ''}`} htmlFor={htmlFor}>
      <span className="field-label">
        {label}
        {required && <span className="req">*</span>}
        {hint && <span className="field-hint">{hint}</span>}
      </span>
      {children}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

export function Spinner({ size = 18 }) {
  return <Loader className="spin" size={size} />;
}

export function CopyButton({ text, label = 'Salin' }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm copy-btn" onClick={copy}>
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? 'Tersalin' : label}
    </button>
  );
}

export function LoadingCard({ text = 'Memuat data…' }) {
  return (
    <div className="loading-card">
      <Spinner />
      <span>{text}</span>
    </div>
  );
}

export { STATUS_META };
