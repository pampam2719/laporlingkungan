import { Link } from 'react-router-dom';

export default function PublicInfo({ topic }) {
  const privacy = topic === 'privasi';
  const faq = topic === 'faq';
  const tentang = topic === 'tentang';

  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">
          {privacy ? 'Privasi' : faq ? 'FAQ' : tentang ? 'Tentang' : 'Panduan'}
        </span>
        <h1>
          {privacy
            ? 'Kebijakan Privasi'
            : faq
            ? 'Pertanyaan yang Sering Diajukan'
            : tentang
            ? 'Tentang Portal Ini'
            : 'Panduan Pengguna'}
        </h1>
        <p>
          {privacy
            ? 'Cara kami melindungi identitas dan data pelapor.'
            : faq
            ? 'Jawaban atas pertanyaan umum seputar pelaporan dan penanganan.'
            : tentang
            ? 'Layanan aspirasi & pengaduan publik tingkat kota.'
            : 'Langkah sederhana untuk melapor dan memantau perbaikan.'}
        </p>
      </div>
      <div className="v2-container">
        <article className="v2-panel v2-prose">
          {privacy && (
            <>
              <h2>Data yang kami kumpulkan</h2>
              <p>
                Judul, deskripsi, kategori, lokasi, foto bukti, dan waktu kejadian. Nama dan
                nomor kontak bersifat opsional.
              </p>
              <h2>Yang tidak pernah kami tampilkan publik</h2>
              <ul>
                <li>Nomor telepon pelapor maupun petugas.</li>
                <li>Nama lengkap pelapor. Mode Samaran menyembunyikan nama sepenuhnya.</li>
                <li>Isi laporan terkunci (Mode Terkunci) hanya dapat dibuka dengan kode tiket dan PIN.</li>
              </ul>
              <h2>Hak Anda</h2>
              <p>
                Anda dapat meminta penghapusan laporan yang Anda buat dengan menghubungi pengurus
                kota. Laporan terkunci hanya dapat dibaca oleh petugas verifikator.
              </p>
            </>
          )}
          {!privacy && !faq && !tentang && (
            <>
              <h2>1. Buat laporan</h2>
              <p>
                Isi topik, kronologi minimal 20 karakter, pilih sektor dan urgensi, tentukan
                lokasi, lalu unggah 1-3 foto bukti. Pilih Mode Samaran atau Mode Terkunci bila
                perlu.
              </p>
              <h2>2. Simpan kode tiket</h2>
              <p>
                Setelah terkirim, Anda mendapat kode tiket. Gunakan untuk memantau progres dan
                memberi rating setelah selesai.
              </p>
              <h2>3. Pantau dan beri rating</h2>
              <p>
                Buka halaman Pantau Tiket, masukkan kode, lihat timeline dan bukti foto sebelum &amp;
                sesudah. Beri rating 1-5 setelah status selesai.
              </p>
              <h2>4. Darurat</h2>
              <p>
                Untuk kejadian yang mengancam keselamatan, hubungi layanan darurat 112 (atau
                Ambulans 118, Polisi 110, Damkar 113) terlebih dahulu. Laporan darurat tetap
                diproses dengan tenggat 4 jam.
              </p>
            </>
          )}
          {faq && (
            <>
              <h2>Bagaimana cara melapor?</h2>
              <p>
                Buka beranda, isi formulir "Laporkan Sekarang", unggah 1–3 foto bukti, lalu kirim.
                Anda akan menerima kode tiket.
              </p>
              <h2>Apakah gratis?</h2>
              <p>Ya, seluruh layanan gratis, tanpa pungutan biaya.</p>
              <h2>Apakah identitas saya aman?</h2>
              <p>
                Aktifkan "Mode Samaran" untuk menyembunyikan nama, atau "Mode Terkunci" agar isi
                laporan hanya bisa dibuka dengan kode tiket + PIN.
              </p>
              <h2>Berapa lama ditangani?</h2>
              <p>
                Verifikasi 1×24 jam. Tenggat SLA: Darurat 4 jam, Sedang 3 hari, Rendah 7 hari.
              </p>
              <h2>Bagaimana memantau progres?</h2>
              <p>
                Gunakan kode tiket di halaman "Pantau Tiket" atau "Laporan Saya".
              </p>
              <h2>Bagaimana memberi rating?</h2>
              <p>
                Setelah status "Selesai", buka halaman bukti laporan dan beri rating 1–5.
              </p>
            </>
          )}
          {tentang && (
            <>
              <h2>Tujuan</h2>
              <p>
                Menyediakan kanal sederhana bagi warga untuk menyampaikan aspirasi dan pengaduan
                fasilitas publik, dengan transparansi penanganan hingga selesai.
              </p>
              <h2>Cakupan</h2>
              <p>
                Layanan ini melayani satu kota. Laporan di luar aset pemerintah kota akan
                ditolak dengan alasan dan diarahkan ke instansi berwenang.
              </p>
              <h2>Prinsip</h2>
              <ul>
                <li>Tanpa biaya.</li>
                <li>Identitas terlindungi (opsi samaran &amp; rahasia).</li>
                <li>Transparan hingga selesai.</li>
                <li>Rating kepuasan warga.</li>
              </ul>
            </>
          )}
          <p style={{ marginTop: 20 }}>
            <Link to="/">Kembali ke beranda</Link>
          </p>
        </article>
      </div>
    </>
  );
}
