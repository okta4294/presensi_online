# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router), shadcn/ui + Tailwind CSS, NeonDB (PostgreSQL), Neon Object Storage (bucket `uploads`), target deploy Vercel.

## Users

- **Mandor (pengguna utama di lapangan):** Pengawas proyek/cabang yang bekerja di lapangan menggunakan ponsel Android spesifikasi rendah (RAM 2–3 GB) dengan sinyal seluler normal. Tugasnya mencatat kehadiran karyawan biasa lewat foto kamera, melakukan absensi untuk dirinya sendiri, mencatat lembur bila ada, dan mengirim laporan harian proyek/cabang.
- **Admin / Owner:** Pemilik usaha yang memantau kehadiran karyawan dan mandor lintas cabang, mengelola data cabang serta akun mandor/karyawan, menghitung dan mengunci payroll, serta mengekspor rekap data ke Excel/Spreadsheet untuk arsip dan audit.

## Product Purpose

Aplikasi web presensi lapangan, laporan harian, dan payroll otomatis untuk memastikan keabsahan kehadiran karyawan melalui bukti foto ber-watermark waktu, menyederhanakan pencatatan lokasi kerja otomatis per cabang, mengotomatisasi perhitungan gaji harian beserta lembur, serta menyediakan ekspor data siap audit (`.xlsx`/`.csv`).

Keberhasilan diukur dari kecepatan dan keandalan input absensi di ponsel spesifikasi rendah, akurasi rekap jam kerja dan gaji harian tanpa kesalahan hitung manual, serta efisiensi pemakaian penyimpanan foto di Neon Object Storage.

## Positioning

Presensi lapangan mobile-first yang dirancang khusus untuk ponsel spesifikasi rendah dengan pewarisan cabang otomatis dari akun Mandor (snapshot per catatan absensi), watermark waktu dan cabang yang ditempel langsung di browser sebelum unggah, kompresi foto ketat di sisi klien agar penyimpanan permanen tetap hemat, serta payroll harian terkunci (lock period) yang melindungi riwayat gaji dari perubahan tarif di masa depan.

## Operating Context

- **Lingkungan kerja:** Lapangan/cabang dengan koneksi seluler normal (online langsung; tidak membutuhkan antrean sinkronisasi offline untuk MVP).
- **Alur presensi:** Mandor memilih karyawan aktif, mengambil foto lewat kamera HP (atau unggah gambar), browser menempelkan watermark Tanggal & Jam (WIB) serta Nama Cabang lalu mengompresi foto sebelum diunggah ke Neon Object Storage (`uploads`). Lokasi kerja otomatis mengikuti cabang tugas Mandor saat absen dilakukan.
- **Alur administrasi & audit:** Admin memantau daftar kehadiran dan pratinjau foto per rentang tanggal/cabang, menghitung payroll harian + lembur per periode, mengunci periode yang sudah dibayarkan, dan mengekspor rekap Absensi Karyawan, Absensi Mandor, serta Laporan Harian ke `.xlsx`/`.csv` (kompatibel dengan Microsoft Excel dan Google Sheets).

## Capabilities and Constraints

- **Autentikasi & RBAC:** Login menggunakan `username` dan `password` (tanpa verifikasi email), password di-hash (`bcrypt`/`argon2`), proteksi rute berbasis sesi/JWT untuk dua role (`ADMIN` dan `MANDOR`). Hanya Admin yang dapat membuat/reset akun Mandor serta menonaktifkan akun tanpa menghapus riwayat.
- **Aturan cabang (Snapshot):** Catatan absensi selalu menyimpan `branch_id` Mandor pada saat absen dilakukan; perpindahan cabang Mandor di kemudian hari tidak mengubah riwayat lama.
- **Keabsahan waktu:** Waktu resmi perhitungan kehadiran dan lembur menggunakan waktu server (disimpan UTC, ditampilkan `Asia/Jakarta` / WIB), bukan jam perangkat.
- **Skema Payroll:** Gaji harian (`total hari hadir × tarif harian`) ditambah lembur bila ada (`total jam lembur × tarif lembur`), tunjangan, dan potongan, dengan fitur kunci periode (`DRAFT` → `LOCKED`).
- **Performa HP kentang:** Mobile-first, antarmuka ringan tanpa animasi berat atau library UI berlebihan, akses kamera native (`<input type="file" accept="image/*" capture="environment">` atau `getUserMedia` ringan).
- **Hemat penyimpanan foto:** Foto disimpan permanen di Neon Object Storage (bucket `uploads`, tersinkronisasi per branch database) tanpa penghapusan otomatis; wajib dikompresi di sisi klien sebelum unggah (format WebP/JPEG ringan, target ≤140 KB) agar penyimpanan tetap hemat.
- **Keputusan terbuka (belum ditentukan):** Nama produk/usaha resmi, pilihan ORM (Prisma atau Drizzle), pilihan library ekspor Excel (SheetJS `xlsx` atau ExcelJS), serta detail periode payroll standar (mingguan vs bulanan).

## Evidence on Hand

- PRD MVP: `prd_aplikasi_presensi_laporan_harian_payroll.md` (definisi role, fitur fungsional, aturan bisnis, skema database ringkas, dan roadmap 4 fase).
- Belum ada aset brand, logo, data produksi, maupun kode aplikasi. Jangan mengarang testimoni, angka pengguna, atau klaim bisnis.

## Product Principles

1. **Ringan dulu di HP lapangan:** Setiap alur Mandor harus cepat dimuat dan responsif di ponsel RAM 2–3 GB tanpa beban skrip atau animasi berat.
2. **Hemat kuota & penyimpanan sejak di perangkat:** Kompresi foto dan pemasangan watermark selalu diselesaikan di browser sebelum unggah ke Neon Object Storage agar penyimpanan permanen tetap hemat.
3. **Integritas data historis tidak boleh berubah:** Cabang absensi, waktu server, dan payroll yang sudah dikunci bersifat snapshot permanen agar aman untuk audit.
4. **Pemisahan peran yang tegas dan sederhana:** Mandor hanya fokus pada input lapangan (absensi & laporan harian), sementara Admin memegang seluruh kontrol master data, monitoring, payroll, dan ekspor.

## Accessibility & Inclusion

- Antarmuka mobile-first yang mudah dioperasikan satu tangan di kondisi lapangan (target sentuh jelas, teks terbaca di layar ponsel ukuran kecil dan kondisi cahaya luar ruangan).
