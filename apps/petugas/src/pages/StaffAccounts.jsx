import { useCallback, useEffect, useState } from 'react';
import { api } from '@shared/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { formatDateTime } from '@shared/lib/format.js';
import { Alert, Field, LoadingCard, Modal, Spinner, StatCard } from '@shared/components/ui.jsx';
import { Key, Plus, Refresh, ShieldCheck, User, Wrench } from '@shared/components/icons.jsx';

// Form gabungan untuk tambah akun baru dan edit data akun yang sudah ada.
function AccountForm({ account, onClose, onSaved }) {
  const isEdit = Boolean(account);
  const [form, setForm] = useState(() => ({
    name: account?.name || '',
    email: account?.email || '',
    password: '',
    role: account?.role || 'teknisi',
    phone: account?.phone || '',
    position: account?.position || 'Teknisi Lapangan',
    specialty: account?.specialty || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (isEdit) {
        await api.adminUpdateUser(account.id, {
          name: form.name,
          phone: form.phone,
          position: form.position,
          specialty: form.specialty,
          role: form.role,
        });
        onSaved(`Data akun ${form.name} berhasil diperbarui.`);
      } else {
        await api.adminCreateUser(form);
        onSaved(`Akun ${form.email} dibuat. Bagikan password awal itu ke petugas terkait.`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? `Edit akun ${account.name}` : 'Tambah akun petugas'}
      subtitle={
        isEdit
          ? 'Email dipakai sebagai identitas login dan tidak bisa diubah di sini.'
          : 'Akun baru bisa langsung login ke portal petugas dengan email dan password ini.'
      }
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Batal
          </button>
          <button type="submit" form="staff-account-form" className="btn btn-navy" disabled={busy}>
            {busy ? <Spinner size={15} /> : null} {isEdit ? 'Simpan Perubahan' : 'Buat Akun'}
          </button>
        </div>
      }
    >
      <form id="staff-account-form" className="account-form" onSubmit={submit}>
        {error && <Alert tone="error">{error}</Alert>}

        <Field label="Nama lengkap" required htmlFor="staff-name">
          <input id="staff-name" value={form.name} onChange={set('name')} minLength={3} required autoFocus />
        </Field>

        <Field
          label="Email"
          required
          hint={isEdit ? 'Tidak bisa diubah' : undefined}
          htmlFor="staff-email"
        >
          <input
            id="staff-email"
            type="email"
            value={form.email}
            onChange={set('email')}
            required
            disabled={isEdit}
            placeholder="nama@laporlingkungan.id"
          />
        </Field>

        {!isEdit && (
          <Field label="Password awal" required hint="Minimal 8 karakter" htmlFor="staff-password">
            <input
              id="staff-password"
              type="password"
              value={form.password}
              onChange={set('password')}
              minLength={8}
              required
              placeholder="Password sementara"
            />
          </Field>
        )}

        <div className="field-row">
          <Field label="Peran" required htmlFor="staff-role">
            <select
              id="staff-role"
              value={form.role}
              onChange={set('role')}
              disabled={isEdit && account.is_self}
            >
              <option value="teknisi">Teknisi lapangan</option>
              <option value="admin">Admin / pengurus</option>
            </select>
          </Field>
          <Field label="Nomor telepon" htmlFor="staff-phone">
            <input id="staff-phone" value={form.phone} onChange={set('phone')} placeholder="0812-3456-7890" />
          </Field>
        </div>

        <div className="field-row">
          <Field label="Jabatan" htmlFor="staff-position">
            <input id="staff-position" value={form.position} onChange={set('position')} placeholder="Teknisi Lapangan" />
          </Field>
          <Field label="Spesialisasi" htmlFor="staff-specialty">
            <input
              id="staff-specialty"
              value={form.specialty}
              onChange={set('specialty')}
              placeholder="Penerangan & Kelistrikan"
            />
          </Field>
        </div>

        {isEdit && account.is_self && (
          <p className="account-note">Peran akun sendiri hanya bisa diubah oleh admin lain, agar akses tidak terkunci.</p>
        )}
      </form>
    </Modal>
  );
}

function PasswordForm({ account, onClose, onSaved }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (password.length < 8) {
      setError('Password baru minimal 8 karakter.');
      return;
    }
    if (password !== repeat) {
      setError('Konfirmasi password belum sama.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api.adminResetPassword(account.id, password);
      const revoked = result.revokedSessions
        ? ` ${result.revokedSessions} sesi lama dicabut, jadi perangkat yang masih login harus masuk ulang.`
        : '';
      onSaved(`Password ${account.name} berhasil direset.${revoked}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Reset password ${account.name}`}
      subtitle={account.email}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Batal
          </button>
          <button type="submit" form="staff-password-form" className="btn btn-navy" disabled={busy}>
            {busy ? <Spinner size={15} /> : <Key size={15} />} Reset Password
          </button>
        </div>
      }
    >
      <form id="staff-password-form" className="account-form" onSubmit={submit}>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Password baru" required hint="Minimal 8 karakter" htmlFor="reset-password">
          <input
            id="reset-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
            autoFocus
          />
        </Field>
        <Field label="Ulangi password baru" required htmlFor="reset-password-repeat">
          <input
            id="reset-password-repeat"
            type="password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            minLength={8}
            required
          />
        </Field>
        <p className="account-note">
          Setelah direset, semua sesi akun ini dicabut. Sampaikan password baru lewat saluran pribadi, bukan grup.
        </p>
      </form>
    </Modal>
  );
}

function DeactivateConfirm({ account, busy, onCancel, onConfirm }) {
  return (
    <Modal
      open
      onClose={onCancel}
      title="Nonaktifkan akses?"
      subtitle={`${account.name} · ${account.email}`}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Batal
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner size={15} /> : null} Ya, Nonaktifkan
          </button>
        </div>
      }
    >
      <Alert tone="error" title="Sesi yang sedang berjalan langsung dicabut">
        Akun tidak bisa login lagi dan tugas yang sedang dipegang tidak hilang. Data akun tetap tersimpan, jadi riwayat
        penanganan masih utuh dan akses bisa diaktifkan kembali kapan saja.
      </Alert>
      {account.active_tasks > 0 && (
        <p className="account-note">
          Catatan: akun ini masih memegang {account.active_tasks} tugas aktif. Pindahkan tugasnya ke teknisi lain dari
          dashboard laporan.
        </p>
      )}
    </Modal>
  );
}

export default function StaffAccounts() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null); // 'new' | akun yang diedit
  const [resetting, setResetting] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      setData(await api.adminUsers());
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

  async function setActive(account, active) {
    setBusyId(account.id);
    setError('');
    setNotice('');
    try {
      await api.adminUpdateUser(account.id, { isActive: active });
      await load();
      setNotice(
        active
          ? `Akses ${account.name} diaktifkan kembali.`
          : `Akses ${account.name} dinonaktifkan dan sesinya langsung dicabut.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
      setConfirming(null);
    }
  }

  const users = data?.users || [];
  const summary = data?.summary || {};

  return (
    <div className="dashboard">
      <section className="dash-hero">
        <div className="container">
          <div className="dash-hero-top">
            <div>
              <span className="eyebrow">
                <ShieldCheck size={14} /> Manajemen Akses
              </span>
              <h1>Kelola akun petugas.</h1>
              <p>
                Tambah personel baru, perbarui jabatan, cabut akses yang sudah tidak bertugas, dan reset password.
                Semua perubahan berlaku pada login portal petugas.
              </p>
            </div>
            <div className="dash-hero-actions">
              <button type="button" className="btn btn-ghost-light btn-sm" onClick={() => load(true)}>
                <Refresh size={15} /> Muat ulang
              </button>
            </div>
          </div>

          <div className="dash-stats">
            <StatCard label="Total akun" value={summary.total ?? '—'} tone="navy" icon={<User size={18} />} />
            <StatCard label="Aktif" value={summary.aktif ?? '—'} tone="emerald" icon={<ShieldCheck size={18} />} />
            <StatCard label="Admin aktif" value={summary.admin ?? '—'} tone="amber" icon={<ShieldCheck size={18} />} />
            <StatCard label="Teknisi aktif" value={summary.teknisi ?? '—'} tone="blue" icon={<Wrench size={18} />} />
          </div>
        </div>
      </section>

      <div className="container dash-body">
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <div className="panel">
          <div className="panel-head">
            <h3>
              <ShieldCheck size={17} /> Daftar akun petugas
            </h3>
            <div className="account-head-actions">
              <span className="panel-sub">{data ? `${users.length} akun terdaftar` : 'Memuat…'}</span>
              <button type="button" className="btn btn-navy btn-sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Tambah akun
              </button>
            </div>
          </div>

          {loading ? (
            <LoadingCard text="Memuat akun petugas…" />
          ) : (
            <>
              <div className="account-table-wrap">
                <table className="account-table">
                  <thead>
                    <tr>
                      <th>Petugas</th>
                      <th>Peran</th>
                      <th>Jabatan / Spesialisasi</th>
                      <th>Tugas</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((account) => (
                      <tr
                        key={account.id}
                        className={[account.is_self ? 'is-self' : '', account.active ? '' : 'is-inactive']
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <td>
                          <div className="account-person">
                            <span className={`avatar avatar-${account.role}`}>{account.name.slice(0, 1)}</span>
                            <div>
                              <strong>{account.name}</strong>
                              <small>{account.email}</small>
                              {account.is_self && <span className="account-you">Akun Anda</span>}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="tag">{account.role === 'admin' ? 'Admin' : 'Teknisi'}</span>
                        </td>
                        <td>
                          <strong className="account-sub">{account.position || '—'}</strong>
                          <small className="account-sub-muted">{account.specialty || 'Tanpa spesialisasi khusus'}</small>
                        </td>
                        <td>
                          {account.role === 'teknisi' ? (
                            <>
                              <strong className="account-sub">{account.active_tasks} aktif</strong>
                              <small className="account-sub-muted">{account.completed_tasks} selesai</small>
                            </>
                          ) : (
                            <span className="meta-muted">—</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge-${account.active ? 'done' : 'rejected'}`}>
                            {account.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                          <small className="account-sub-muted">Dibuat {formatDateTime(account.created_at)}</small>
                        </td>
                        <td>
                          <div className="account-actions">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(account)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResetting(account)}>
                              <Key size={14} /> Reset
                            </button>
                            {account.active ? (
                              <button
                                type="button"
                                className="btn btn-danger-ghost btn-sm"
                                disabled={account.is_self || busyId === account.id}
                                title={account.is_self ? 'Akun sendiri tidak bisa dinonaktifkan' : undefined}
                                onClick={() => setConfirming(account)}
                              >
                                Nonaktifkan
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-emerald btn-sm"
                                disabled={busyId === account.id}
                                onClick={() => setActive(account, true)}
                              >
                                {busyId === account.id ? <Spinner size={14} /> : null} Aktifkan
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="account-foot">
                Akun nonaktif tetap tersimpan bersama riwayat tugasnya — yang dicabut hanya akses login. Admin terakhir
                yang aktif tidak bisa dinonaktifkan.
                {user ? ` Anda masuk sebagai ${user.name}.` : ''}
              </p>
            </>
          )}
        </div>
      </div>

      {editing && (
        <AccountForm
          account={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            setNotice(message);
            await load();
          }}
        />
      )}

      {resetting && (
        <PasswordForm
          account={resetting}
          onClose={() => setResetting(null)}
          onSaved={async (message) => {
            setResetting(null);
            setNotice(message);
            await load();
          }}
        />
      )}

      {confirming && (
        <DeactivateConfirm
          account={confirming}
          busy={busyId === confirming.id}
          onCancel={() => setConfirming(null)}
          onConfirm={() => setActive(confirming, false)}
        />
      )}
    </div>
  );
}
