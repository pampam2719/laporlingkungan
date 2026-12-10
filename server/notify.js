// Kabar tindak lanjut untuk pelapor: antrean di database + worker pengirim.
// Penyedia dipilih lewat env, tanpa dependensi tambahan:
//   - WhatsApp Cloud API : WHATSAPP_TOKEN + WHATSAPP_PHONE_ID
//   - Email (Resend)     : RESEND_API_KEY + NOTIFY_EMAIL_FROM
//   - Webhook generik    : NOTIFY_WEBHOOK_URL
// Tanpa env, pesan tetap tercatat di tabel notifications dengan status "skipped"
// sehingga alur status, UI, dan audit tetap bisa diuji tanpa kredensial.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from './db.js';
import { log } from './log.js';

const MAX_ATTEMPTS = 3;

export function notificationConfig() {
  const provider = process.env.NOTIFY_WEBHOOK_URL
    ? 'webhook'
    : process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID
      ? 'whatsapp'
      : process.env.RESEND_API_KEY
        ? 'email'
        : 'none';
  return {
    provider,
    from: process.env.NOTIFY_EMAIL_FROM || 'LaporLingkungan <noreply@laporlingkungan.go.id>',
    otpDebug: process.env.OTP_DEBUG === '1',
  };
}

const STATUS_TEXT = {
  menunggu: 'menunggu verifikasi petugas',
  diterima: 'sudah diverifikasi dan masuk antrean penanganan',
  dikerjakan: 'sedang dikerjakan teknisi di lokasi',
  selesai: 'sudah selesai diperbaiki',
  ditolak: 'belum dapat diterima',
};

export function composeStatusMessage(report, statusTo, extra = '') {
  const code = report.ticket_code;
  const label = STATUS_TEXT[statusTo] || 'diperbarui';
  const reason = extra ? ` Catatan petugas: ${extra}` : '';
  return [
    `LaporLingkungan — ${code}`,
    `Laporan "${report.title}" ${label}.${reason}`,
    'Pantau bukti dan riwayatnya di portal warga: menu Lacak Tiket.',
    'Pesan otomatis, tidak perlu dibalas.',
  ].join('\n');
}

export function queueNotification({ report, channel = 'whatsapp', target, template, body }) {
  const to = String(target || report?.reporter_phone || '').trim();
  if (!to) return null;
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO notifications (ticket_code, channel, target, template, body, status, attempts, created_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 0, ?)`
    )
    .run(report.ticket_code, channel, to, template, body, now);
  return Number(result.lastInsertRowid);
}

// Setiap perubahan status yang terlihat warga menjadwalkan satu pesan.
export function queueStatusNotification(report, statusTo, note = '') {
  if (!report?.reporter_phone) return null;
  return queueNotification({
    report,
    channel: 'whatsapp',
    target: report.reporter_phone,
    template: `status.${statusTo}`,
    body: composeStatusMessage(report, statusTo, note),
  });
}

/* ------------------------------ pengirim ------------------------------ */

async function sendWhatsApp(target, body) {
  const res = await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: target.replace(/[^0-9]/g, '').replace(/^0/, '62'),
      type: 'text',
      text: { preview_url: false, body },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`WhatsApp API HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

async function sendEmail(target, body, from) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [target], subject: 'Kabar laporan Anda — LaporLingkungan', text: body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

async function sendWebhook(row) {
  const res = await fetch(process.env.NOTIFY_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.NOTIFY_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.NOTIFY_WEBHOOK_TOKEN}` } : {}),
    },
    body: JSON.stringify({ channel: row.channel, to: row.target, ticketCode: row.ticket_code, text: row.body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Webhook HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

async function deliver(row) {
  const config = notificationConfig();
  if (config.provider === 'none') return { skipped: true, reason: 'Penyedia notifikasi belum dikonfigurasi.' };
  if (config.provider === 'webhook') {
    await sendWebhook(row);
    return { skipped: false };
  }
  if (config.provider === 'email') {
    await sendEmail(row.target, row.body, config.from);
    return { skipped: false };
  }
  await sendWhatsApp(row.target, row.body);
  return { skipped: false };
}

let flushing = false;

export async function flushNotifications({ limit = 10 } = {}) {
  if (flushing) return { sent: 0, failed: 0, skipped: 0 };
  flushing = true;
  const result = { sent: 0, failed: 0, skipped: 0 };
  try {
    const rows = db
      .prepare("SELECT * FROM notifications WHERE status = 'queued' AND attempts < ? ORDER BY id ASC LIMIT ?")
      .all(MAX_ATTEMPTS, limit);

    for (const row of rows) {
      try {
        const outcome = await deliver(row);
        if (outcome.skipped) {
          db.prepare(
            "UPDATE notifications SET status = 'skipped', last_error = ?, attempts = attempts + 1 WHERE id = ?"
          ).run(outcome.reason, row.id);
          result.skipped += 1;
        } else {
          db.prepare("UPDATE notifications SET status = 'sent', sent_at = ? WHERE id = ?").run(
            new Date().toISOString(),
            row.id
          );
          result.sent += 1;
        }
      } catch (error) {
        const message = String(error?.message || error).slice(0, 240);
        const attempts = row.attempts + 1;
        const status = attempts >= MAX_ATTEMPTS ? 'failed' : 'queued';
        db.prepare('UPDATE notifications SET status = ?, attempts = ?, last_error = ? WHERE id = ?').run(
          status,
          attempts,
          message,
          row.id
        );
        result.failed += 1;
        log('warn', 'notify.failed', { id: row.id, attempts, error: message });
      }
    }
  } finally {
    flushing = false;
  }
  return result;
}

export function startNotificationWorker() {
  const intervalMs = Math.max(1000, Number(process.env.NOTIFY_INTERVAL_MS) || 15_000);
  setTimeout(() => void flushNotifications(), 3000).unref?.();
  const timer = setInterval(() => void flushNotifications(), intervalMs);
  timer.unref?.();
  return timer;
}

export function notificationsFor(ticketCode) {
  return db
    .prepare(
      `SELECT id, channel, template, status, attempts, last_error, created_at, sent_at
       FROM notifications WHERE ticket_code = ? ORDER BY id DESC LIMIT 20`
    )
    .all(ticketCode)
    .map((row) => ({
      id: row.id,
      channel: row.channel,
      template: row.template,
      status: row.status,
      attempts: row.attempts,
      error: row.last_error,
      createdAt: row.created_at,
      sentAt: row.sent_at,
    }));
}

/* -------------------------------- OTP --------------------------------- */

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

export function createOtp(report) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  db.prepare('UPDATE contact_otps SET attempts = ? WHERE ticket_code = ? AND verified_at IS NULL').run(
    OTP_MAX_ATTEMPTS,
    report.ticket_code
  );
  db.prepare(
    `INSERT INTO contact_otps (ticket_code, code_hash, attempts, expires_at, created_at)
     VALUES (?, ?, 0, ?, ?)`
  ).run(
    report.ticket_code,
    bcrypt.hashSync(code, 10),
    new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    now.toISOString()
  );
  queueNotification({
    report,
    channel: 'whatsapp',
    target: report.reporter_phone,
    template: 'otp',
    body: `Kode verifikasi LaporLingkungan Anda: ${code}\nBerlaku 10 menit. Jangan bagikan kode ini kepada siapa pun.`,
  });
  return code;
}

export function verifyOtp(report, code) {
  const row = db
    .prepare(
      `SELECT * FROM contact_otps WHERE ticket_code = ? AND verified_at IS NULL ORDER BY id DESC LIMIT 1`
    )
    .get(report.ticket_code);
  if (!row) return { ok: false, error: 'Tidak ada kode verifikasi aktif. Minta kode baru.' };
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return { ok: false, error: 'Kode verifikasi sudah kedaluwarsa. Minta kode baru.' };
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: 'Terlalu banyak percobaan. Minta kode baru nanti.' };
  }
  if (!bcrypt.compareSync(String(code || ''), row.code_hash)) {
    db.prepare('UPDATE contact_otps SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    return { ok: false, error: 'Kode verifikasi salah.' };
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE contact_otps SET verified_at = ? WHERE id = ?').run(now, row.id);
  db.prepare('UPDATE reports SET contact_verified = 1, updated_at = ? WHERE id = ?').run(now, report.id);
  return { ok: true };
}
