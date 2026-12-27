# Product Requirements Document (PRD)
## Sistem Presensi Kamera, Laporan Harian & Payroll Otomatis

* **Versi Dokumen:** 1.0 (MVP)
* **Target Platform:** Web Application (Mobile-First, ramah HP spesifikasi rendah)
* **Target Deployment:** Vercel (Next.js) + Free-Tier Object Storage

---

## 1. Ringkasan Eksekutif & Tujuan
Aplikasi ini dirancang untuk membantu pemilik usaha (**Admin/Owner**) memantau kehadiran karyawan lapangan, mengelola laporan harian proyek/cabang, serta menghitung gaji dan lembur secara otomatis. Di lapangan, **Mandor** bertindak sebagai pengawas yang melakukan pencatatan kehadiran karyawan melalui foto kamera ber-watermark waktu serta menyusun laporan harian.

### Tujuan Utama
1. Memastikan keabsahan kehadiran karyawan di lapangan menggunakan bukti foto ber-timestamp.
2. Menyederhanakan pencatatan lokasi kerja karyawan secara otomatis berdasarkan cabang tugas Mandor.
3. Mengotomatisasi rekap jam kerja, lembur, dan perhitungan gaji untuk mengurangi kesalahan manual.
4. Menyediakan fitur ekspor data (Excel/Spreadsheet) untuk kebutuhan arsip dan audit.

---

## 2. Profil Pengguna & Hak Akses (RBAC)

Sistem memiliki **2 tipe role** dengan sistem login menggunakan **Username dan Password** (bukan email):

| Fitur / Hak Akses | Admin / Owner | Mandor |
| :--- | :---: | :---: |
| Login dengan Username & Password | ✅ | ✅ |
| Kelola Data Cabang / Lokasi Tugas | ✅ | ❌ |
| Kelola Data Karyawan Biasa & Mandor | ✅ | ❌ |
| Buat & Reset Akun Mandor (Username & Password) | ✅ | ❌ |
| Lihat Daftar Kehadiran, Lembur & Foto Absensi | ✅ | Terbatas (Cabang Sendiri) |
| Menu Cek & Hitung Gaji (Payroll) | ✅ | ❌ |
| Absensi Foto Karyawan Biasa (+ Watermark Waktu) | ❌ | ✅ |
| Absensi Diri Sendiri (Mandor) | ❌ | ✅ |
| Input Laporan Harian | ❌ | ✅ |
| Export Excel (Absensi Karyawan, Mandor & Laporan) | ✅ | ❌ |

---

## 3. Kebutuhan Fungsional (Functional Requirements)

### 3.1 Autentikasi & Manajemen Akun
* **Login Berbasis Username:** Pengguna masuk menggunakan kombinasi `username` dan `password` (tanpa verifikasi email).
* **Pembuatan Akun Mandor:** Hanya Admin/Owner yang dapat mendaftarkan akun Mandor baru, menentukan `username`, `password` awal, dan menugaskan Mandor ke satu **Cabang** aktif.
* **Status Akun:** Admin dapat menonaktifkan akun Mandor/Karyawan yang sudah tidak bekerja tanpa menghapus riwayat absensi dan gajinya.

### 3.2 Modul Admin / Owner
1. **Manajemen Cabang (Lokasi Tugas):**
   * Tambah, ubah, dan nonaktifkan data cabang (Nama Cabang, Alamat/Keterangan).
2. **Manajemen Karyawan & Mandor:**
   * CRUD (Create, Read, Update, Delete/Archive) data **Karyawan Biasa** (Nama, Jabatan/Posisi, Gaji Pokok/Harian, Tarif Lembur, Status Aktif).
   * CRUD data **Mandor** (Nama, Username, Password, Gaji Pokok/Harian, Tarif Lembur, **Cabang Tugas**).
3. **Monitoring Kehadiran & Lembur:**
   * Menampilkan daftar kehadiran harian/bulanan untuk **Karyawan Biasa** maupun **Mandor**.
   * Filter berdasarkan rentang tanggal, cabang, dan nama karyawan.
   * Menampilkan detail jam masuk, jam pulang, total jam kerja, durasi lembur, lokasi cabang, dan **pratinjau foto absensi**.
4. **Menu Cek & Perhitungan Gaji (Payroll):**
   * Menghitung gaji otomatis berdasarkan periode (mingguan/bulanan) dari data kehadiran dan lembur.
   * Formula dasar: `(Total Hari/Jam Hadir × Tarif Dasar) + (Total Jam Lembur × Tarif Lembur) + Tunjangan - Potongan`.
   * Fitur **Kunci Periode (Lock Payroll)** agar perubahan tarif gaji di masa depan tidak mengubah riwayat gaji yang sudah dibayarkan.
5. **Fitur Export ke Excel / Spreadsheet (`.xlsx` / `.csv`):**
   * Export rekap **Absensi Karyawan Biasa** (filter per periode & cabang).
   * Export rekap **Absensi Mandor** (filter per periode & cabang).
   * Export **Laporan Harian** (filter per periode & cabang).

### 3.3 Modul Mandor
1. **Absensi Foto Karyawan Biasa:**
   * Mandor memilih nama karyawan dari daftar karyawan aktif, lalu mengambil foto melalui kamera HP (atau upload gambar).
   * **Watermark Waktu Otomatis:** Sistem (di sisi klien sebelum upload) otomatis menempelkan teks keterangan **Tanggal & Jam Absensi (WIB)** serta **Nama Cabang** langsung pada gambar.
   * **Auto-Assign Cabang:** Karyawan yang difoto oleh Mandor A (yang bertugas di Cabang 1) otomatis tercatat bertugas di **Cabang 1** pada hari tersebut.
   * Mendukung pilihan tipe absen: **Masuk (Check-In)**, **Pulang (Check-Out)**, dan pencatatan **Lembur**.
2. **Absensi Mandor:**
   * Mandor dapat melakukan absensi foto untuk dirinya sendiri agar datanya terekam untuk rekap absensi Mandor dan perhitungan gaji.
3. **Input Laporan Harian:**
   * Formulir sederhana untuk mencatat progres pekerjaan harian di cabang tugasnya.
   * Field minimal: Tanggal, Cabang (otomatis terisi sesuai tugas Mandor), Judul/Ringkasan Pekerjaan, Catatan Kendala (opsional), dan Lampiran Foto Progres (opsional).

---

## 4. Aturan Bisnis Penting (Business Rules)

1. **Pewarisan Cabang Otomatis:** Lokasi kerja karyawan pada satu catatan absensi *selalu* mengikuti `branch_id` milik Mandor yang mengunggah foto pada saat absensi dilakukan. Jika Mandor dipindah ke Cabang 2 di kemudian hari, riwayat absensi lama tetap tercatat di Cabang 1 (*snapshot*).
2. **Keabsahan Waktu (Server Timestamp):** Meskipun watermark digambar di HP Mandor, waktu resmi yang dipakai untuk menghitung keterlambatan dan lembur adalah **waktu server** (disimpan dalam UTC, dikonversi ke `Asia/Jakarta` / WIB saat ditampilkan).
3. **Retensi & Ukuran Foto:** Foto wajib dikompresi di browser HP sebelum dikirim ke server (target maksimal `150–300 KB`, format WebP/JPEG) agar hemat kuota internet dan tidak cepat menghabiskan batas *free tier* penyimpanan.

---

## 5. Kebutuhan Non-Fungsional (Ramah HP Kentang)

* **Performa Ringan:** Antarmuka *mobile-first* tanpa animasi berat atau *library* UI berlebihan agar lancar di HP dengan RAM 2–3 GB.
* **Akses Kamera Native:** Menggunakan `<input type="file" accept="image/*" capture="environment">` atau `getUserMedia` ringan agar kompatibel dengan browser standar Android/Chrome.
* **Keamanan:**
  * Password di-hash menggunakan `bcrypt` atau `argon2`.
  * Proteksi rute berbasis sesi/JWT (Mandor tidak bisa mengakses halaman Admin/Payroll).
* **Kompatibilitas Export:** File hasil export `.xlsx` atau `.csv` dapat langsung dibuka di Microsoft Excel maupun Google Sheets tanpa format berantakan.

---

## 6. Rekomendasi Arsitektur & Tech Stack

| Lapisan | Teknologi Disarankan | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Framework Full-Stack** | **Next.js (App Router)** | Integrasi *first-class* di Vercel, build dilakukan di cloud (aman untuk HP kentang). |
| **Styling UI** | **Tailwind CSS** | Ringan, responsif untuk layar HP, ukuran CSS akhir sangat kecil. |
| **Database** | **PostgreSQL (Neon / Supabase Free Tier)** | Relasional, cocok untuk integritas data absensi, cabang, dan payroll. |
| **ORM** | **Prisma / Drizzle ORM** | Mempermudah migrasi skema dan query *type-safe*. |
| **Penyimpanan Foto** | **Cloudflare R2** (10 GB Gratis) atau **Vercel Blob** | Tidak membebani database dan kompatibel dengan lingkungan *serverless* Vercel. |
| **Export Excel** | **SheetJS (`xlsx`)** atau **ExcelJS** | Mendukung pembuatan file `.xlsx` langsung dari data tabel. |

---

## 7. Rancangan Skema Database Ringkas

1. **`branches` (Cabang):** `id`, `name`, `address`, `is_active`, `created_at`
2. **`users` (Akun Login - Admin & Mandor):** `id`, `username` (unique), `password_hash`, `full_name`, `role` (`ADMIN` | `MANDOR`), `branch_id` (nullable untuk Admin), `base_salary`, `overtime_rate`, `is_active`
3. **`employees` (Karyawan Biasa):** `id`, `full_name`, `position`, `base_salary`, `overtime_rate`, `is_active`, `created_at`
4. **`attendances` (Absensi Karyawan & Mandor):** `id`, `subject_type` (`EMPLOYEE` | `MANDOR`), `employee_id` (nullable), `mandor_id` (pencatat/subjek), `branch_id` (*snapshot* cabang saat absen), `date`, `check_in_at`, `check_out_at`, `overtime_hours`, `photo_url`, `notes`
5. **`daily_reports` (Laporan Harian):** `id`, `mandor_id`, `branch_id`, `report_date`, `summary`, `issues`, `photo_url`, `created_at`
6. **`payroll_records` (Arsip Gaji Terkunci):** `id`, `period_start`, `period_end`, `subject_type`, `subject_id`, `total_days`, `total_overtime_hours`, `total_salary`, `status` (`DRAFT` | `LOCKED`), `created_at`

---

## 8. Fase Pengembangan (Roadmap MVP)

* **Fase 1 (Fondasi & Auth):** Setup Next.js + PostgreSQL, login username/password, CRUD Cabang, CRUD Karyawan & Mandor.
* **Fase 2 (Inti Lapangan):** Fitur kamera Mandor + watermark waktu otomatis + kompresi foto + upload ke Cloudflare R2/Vercel Blob + auto-assign cabang.
* **Fase 3 (Laporan & Monitoring):** Input Laporan Harian Mandor, halaman monitoring Admin (filter tanggal/cabang + lihat foto).
* **Fase 4 (Payroll & Export):** Kalkulasi gaji otomatis, fitur kunci periode, dan tombol Export Excel untuk Absensi Karyawan, Absensi Mandor, serta Laporan Harian.