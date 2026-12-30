# SeaCart · REST API

**Miranti · 20240140278 · Pengembangan Aplikasi Mobile 2026**

Layanan Express dan MySQL 8.0 untuk [aplikasi Android SeaCart](https://github.com/Miranti20/0278_SeaCart/tree/master/android). Pembeli memesan seafood dari pemasok, penjual mengelola stok dan pengantaran, dan super admin memeriksa pembayaran serta aduan. Semua pembayaran memakai data simulasi.

## Menjalankan di Windows

1. Pasang Node.js 22 atau 24 LTS beserta npm dan MySQL Server 8.0. Pastikan internet aktif saat pertama kali menjalankan proyek.
2. Dari folder hasil ekstraksi, klik dua kali **Mulai-SeaCart.cmd**. Tunggu pesan **SeaCart siap. HTTPS aktif di port 3000**. Biarkan jendela terbuka. Jalankan satu salinan server saja.
3. Di laptop yang sama, buka folder **android** dari proyek Mobile di Android Studio, pilih emulator dan tekan **Run**. Tutup server dengan Ctrl+C setelah selesai.

Peluncur membuat basis data lokal pada port 3307. Tidak perlu XAMPP, impor SQL atau kata sandi root server lama. Data tersimpan di `%LOCALAPPDATA%\SeaCart0278`. Jangan unggah folder privat ini ke GitHub. Saat build debug, Gradle menyalin hanya sertifikat publik dari `https\seacart_local.pem` di folder tersebut.

## Layanan dan hak akses

Alamat dasar emulator adalah `https://10.0.2.2:3000/api/`. Dari komputer gunakan `https://127.0.0.1:3000/api/` dan sertifikat publik lokal. Setelah login gunakan header `Authorization: Bearer <accessToken>` pada permintaan yang memerlukan akun.

| Metode dan jalur | Fungsi |
| --- | --- |
| `GET health` | Memeriksa koneksi basis data. Respons sukses berisi pesan “SeaCart siap.” |
| `POST auth/login`, `POST auth/refresh` | Membuka dan memperbarui sesi |
| `GET products`, `GET cart`, `GET addresses` | Melihat katalog, keranjang dan alamat pembeli |
| `POST orders/quote`, `POST orders` | Menghitung ongkir berdasarkan rute jalan dan membuat pesanan |
| `POST orders/:id/accept`, `POST orders/:id/ship` | Menerima dan mengirim pesanan sebagai penjual |
| `POST orders/:id/payments`, `POST orders/:id/verify` | Pembeli mengunggah bukti transfer setelah pesanan diterima penjual. Super admin memeriksanya |
| `GET dashboard`, `GET audit` | Memantau transaksi dan aktivitas sebagai super admin |

## Akun dan data uji

Semua akun demo di bawah memakai kata sandi **SeaCart!2026**.

| Peran | Email | Data awal |
| --- | --- | --- |
| Pembeli | ayu@seacart.test | Rumah di Kasihan sebagai alamat utama dan Kantor di Gamping |
| Pembeli | bima@seacart.test | Alamat Kasihan untuk uji stok serentak |
| Penjual | penjual@seacart.test | Bahari Segar, aktif, 25 produk |
| Calon penjual | mitra@seacart.test | Pesisir Mina, menunggu verifikasi |
| Super admin | admin@seacart.test | Kelola toko, transaksi, kategori, zona dan audit |

### Uji pesanan pertama

1. Masuk sebagai Ayu. Buka **Akun → Alamat saya** untuk mengubah titik di peta. Ketuk atau geser peta, lalu tekan **Gunakan titik ini** dan simpan alamat. Alamat tertulis tetap perlu diisi. Izin lokasi hanya diperlukan saat memakai **Lokasi saya**.
2. Masukkan satu paket Sotong Kupas Rp64.000 ke keranjang. Pilih Rumah di Kasihan. Jika rute jalan menghasilkan ongkir Rp5.000, totalnya Rp69.000. Pilih Transfer dan buat pesanan. Saat layanan rute gagal, periksa koneksi dan pilih **Coba Lagi**.
3. Keluar dan masuk sebagai penjual. Buka pesanan dan tekan **Terima Pesanan**.
4. Masuk kembali sebagai Ayu. Buka detail pesanan dan tekan **Unggah Bukti**. Pilih JPG, PNG atau PDF contoh hingga 5 MB yang tersedia di emulator. Gunakan referensi mutasi dengan nominal yang sama persis. Jangan gunakan bukti bank pribadi atau mengirim uang.
5. Masuk sebagai super admin. Cocokkan berkas, tujuan simulasi **8800278**, nominal, serta referensi. Setujui hanya bila cocok. Masing-masing mutasi berlaku sekali. Penjual dapat mengirim dan mencatat serah terima. Pembeli mengonfirmasi penerimaan lalu menyimpan nota.
6. Untuk uji tanpa mutasi, pilih COD di Kasihan. Penjual wajib memastikan pelunasan sesuai total. Bukti serah terima bersifat opsional untuk kedua metode.

| Referensi uji | Total termasuk ongkir |
| --- | ---: |
| SC-450 | Rp45.000 |
| SC-500 | Rp50.000 |
| SC-550 | Rp55.000 |
| SC-690 | Rp69.000 |
| SC-950 | Rp95.000 |
| SC-1000 | Rp100.000 |

Jika total berbeda, gunakan keranjang lain yang totalnya cocok dengan mutasi yang masih tersedia atau pilih COD sebelum checkout. Jarak dihitung ulang setiap kali alamat berubah dan ketika pesanan dibuat. Tidak ada payment gateway atau transaksi bank sungguhan.

## Aturan pengiriman dan transaksi

- Contoh pasangan kota dan kecamatan meliputi Bantul / Kasihan dan Sleman / Gamping. Gamping hanya menerima transfer, Kasihan dan Wirobrajan mendukung COD, sedangkan Sewon awalnya nonaktif.
- Server meminta rute jalan OSRM untuk titik toko dan alamat pembeli. Rumus ongkir adalah `floor(jarak_meter / 2000) × Rp5.000`. Hasil untuk 1.999 m, 2.000 m, 3.999 m dan 4.000 m berturut-turut Rp0, Rp5.000, Rp5.000 dan Rp10.000. Jika rute tidak valid atau layanan tidak merespons, checkout ditahan dan stok serta keranjang dipertahankan. Jarak simulasi hanya tersedia di lingkungan pengujian otomatis.
- Pembatalan sebelum pelunasan mengubah status pesanan dan pembayaran menjadi **Dibatalkan**. Status transaksi yang sudah dibayar mengikuti proses pengembalian dana.
- Satu checkout menangani seluruh keranjang satu toko. Backend mengunci stok, memvalidasi ulang ringkasan, menyimpan salinan alamat, zona, item dan harga, lalu membersihkan kelompok toko yang dibeli. Kunci idempotensi melindungi pengiriman ulang permintaan yang sama.
- Penjual memiliki waktu dua jam untuk menerima pesanan. Pembeli transfer memiliki waktu dua jam sejak penerimaan untuk mengunggah bukti. Pemeriksaan tenggat berlangsung setiap menit dan saat daftar/detail dibaca.
- Aduan terbuka menahan proses kirim, penyelesaian dan pencairan. Pembatalan sebelum barang berangkat mengembalikan stok satu kali. Stok yang sudah berangkat diperiksa penjual sebelum disesuaikan. Pembatalan pesanan lunas menghasilkan pengembalian penuh. Pada COD, admin mencatat konfirmasi pengembalian tunai dari penjual.
- Sesudah 48 jam sejak pengantaran, admin dapat menutup pesanan lunas dengan bukti yang telah diperiksa, disertai alasan dan tanpa aduan terbuka. Pencairan simulasi hanya sekali untuk transfer selesai, sebesar total termasuk ongkir.

## Konfigurasi lokal dan pemecahan masalah

**Lokasi MySQL.** Peluncur mencari `mysqld.exe` di instalasi standar MySQL Server 8.0 dan konfigurasi layanan MySQL80. Jika terpasang di tempat lain, tambahkan variabel lingkungan pengguna Windows bernama `MYSQLD` dengan nilai jalur lengkap ke `mysqld.exe`, kemudian buka ulang peluncur. Program memeriksa versi sebelum menjalankan server.

**Basis data.** Peluncur memulai instance lokal MySQL 8.0 pada `127.0.0.1:3307` menggunakan direktori data sendiri di `%LOCALAPPDATA%\SeaCart0278\mysql80`. Port 3306 dan data XAMPP atau layanan MySQL80 lama dibiarkan utuh. Data contoh diisi pada database kosong. Data dari XAMPP tidak disalin. Tampilan di Workbench pada koneksi lama tidak menampilkan data demo ini. Akun aplikasi untuk skema `seacart` dibuat secara lokal. Peluncur membaca kunci publik MySQL dari direktori datanya sendiri.

**Lupa kata sandi MySQL80 lama.** SeaCart 1.2 tidak memerlukannya. Jika akses administrator ke layanan lama memang diperlukan, baca [prosedur resmi untuk Windows](https://dev.mysql.com/doc/refman/8.0/en/resetting-permissions.html). Perubahan kata sandi pada layanan itu dapat memengaruhi aplikasi lain yang masih memakai akun tersebut.

**Port sedang dipakai.** Tutup server SeaCart lama sebelum membuka versi baru. Jika aplikasi lain memakai port 3307, hentikan aplikasi itu hanya jika aman. Untuk menelusuri kendala, periksa pesan pada jendela server. Jangan membagikan isi folder `%LOCALAPPDATA%\SeaCart0278` karena terdapat konfigurasi privat, data MySQL, log inisialisasi dan kunci lokal.

**HTTPS.** Server mendengarkan pada loopback laptop. Emulator Android mengakses `https://10.0.2.2:3000/api/`. Node.js menyiapkan sertifikat khusus untuk laptop ini tanpa keytool. Jalankan Mulai-SeaCart.cmd sebelum membuka proyek Android agar dependensi dan sertifikat siap. Gradle menyalin sertifikat publik dari `%LOCALAPPDATA%\SeaCart0278\https\seacart_local.pem` saat membangun aplikasi debug. Kunci privat tetap di profil pengguna. Aplikasi tidak menerima HTTP. Saat berpindah laptop, jalankan peluncur pada laptop tujuan lalu build kembali lewat Run. Jika sertifikat dua tahunnya kedaluwarsa, hentikan server, ganti nama subfolder `https` di direktori privat SeaCart, lalu ulangi langkah 2 dan 3. Pertahankan folder basis data. Versi rilis memerlukan endpoint HTTPS dengan sertifikat tepercaya tersendiri.

**Konfigurasi manual untuk pengembang.** Untuk memakai instance MySQL 8.0 sendiri, jalankan `npm ci` di `backend`, salin `.env.example` ke `.env`, lalu isi kredensial akun khusus, nama database, jalur kunci publik tepercaya di `DB_PUBLIC_KEY`, dan `JWT_SECRET` acak minimal 32 karakter. Gunakan `npm run db:init` sebelum `npm start`. Inisialisasi menambah kolom deskripsi kategori dan status pembayaran pada skema SeaCart lama. Cadangkan data lebih dulu. Isi deskripsi kategori lama melalui menu admin. Jalur manual ini terpisah dari peluncur Windows.

## Pengujian dan riwayat

Pada 30 Desember 2026, tiga tes unit lulus. Peluncur Node.js berhasil membuat database lokal MySQL 8.0.46 dan melayani login serta pembacaan data ketiga peran lewat HTTPS saat dijalankan dua kali di Linux tanpa folder Android. Berkas CMD perlu diuji langsung di Windows.

Jalankan `npm test` dari folder `backend` untuk menguji batas ongkir, kegagalan rute, serta pemeriksaan berkas. Pengujian integrasi memakai `npm run test:integration` dan membutuhkan izin untuk membuat serta menghapus database pengujian terpisah di server pengembangan.

Kode ini berasal dari [riwayat pengembangan backend di proyek SeaCart](https://github.com/Miranti20/0278_SeaCart/commits/master/backend/). Perubahan pada 30 Desember 2026 memisahkan peluncur API dari lokasi folder Mobile. [Catatan progres dan uji penerimaan](https://github.com/Miranti20/0278_SeaCart#daftar-uji-penerimaan-srs) tetap tersedia di proyek awal.
