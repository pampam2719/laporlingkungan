import { Link } from 'react-router-dom';

export default function PublicInfo({ topic }) {
  const privacy = topic === 'privasi';
  return (
    <>
      <div className="v2-container v2-page-head">
        <span className="v2-eyebrow">{privacy ? 'Privasi' : 'Panduan'}</span>
        <h1>{privacy ? 'Kebijakan Privasi' : 'Panduan Pengguna'}</h1>
        <p>
          {privacy
            ? 'Cara kami melindungi identitas dan data pelapor.'
            : 'Langkah sederhana untuk melapor dan memantau perbaikan.'}
        </p>
      </div>
      <div className="v2-container">
        <article className="v2-panel v2-prose">
          {privacy ? (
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
          ) : (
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
                Buka halaman Pantau Tiket, masukkan kode, lihat timeline dan bukti foto sebelum &
                sesudah. Beri rating 1-5 setelah status selesai.
              </p>
              <h2>4. Darurat</h2>
              <p>
                Untuk kejadian yang mengancam keselamatan, hubungi 112 terlebih dahulu. Laporan
                darurat tetap diproses dengan tenggat 4 jam.
              </p>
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
