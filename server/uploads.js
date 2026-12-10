// Unggahan foto: multer menyimpan ke disk dengan nama acak, lalu isi berkas
// diverifikasi ulang (magic bytes), EXIF dibuang, dan ekstensi disesuaikan.
import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { normalizeImageUpload } from './security.js';

export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 3;

export function createUploader(uploadDir) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase().slice(0, 6);
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  });

  // MIME dari klien hanya dipakai sebagai saringan awal; isi berkas diperiksa
  // setelah tersimpan (normalizeImageUpload). SVG sengaja tidak diizinkan.
  const upload = multer({
    storage,
    limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_UPLOAD_FILES },
    fileFilter: (_req, file, cb) => {
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.mimetype)) {
        cb(new Error('Foto harus berformat JPG, PNG, atau WEBP.'));
        return;
      }
      cb(null, true);
    },
  });

  function uploadPhoto(req, res, next) {
    upload.array('photo', MAX_UPLOAD_FILES)(req, res, (err) => {
      if (err) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Ukuran tiap foto maksimal 6 MB.'
            : err.code === 'LIMIT_FILE_COUNT'
              ? 'Maksimal 3 foto per laporan.'
              : err.message || 'Gagal mengunggah foto.';
        return res.status(400).json({ error: message });
      }

      for (const file of req.files || []) {
        const result = normalizeImageUpload(file);
        if (!result.ok) return res.status(400).json({ error: result.error });
      }
      return next();
    });
  }

  // `/uploads` hanya menyajikan tiga tipe gambar yang sudah divalidasi, dengan
  // header yang mematikan eksekusi skrip bila ada berkas aneh.
  function uploadsStatic(express) {
    return (req, res, next) => {
      if (!/\.(jpe?g|png|webp)$/i.test(req.path)) {
        return res.status(404).json({ error: 'Berkas tidak ditemukan.' });
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Disposition', 'inline');
      return next();
    };
  }

  return { uploadPhoto, uploadsStatic };
}
