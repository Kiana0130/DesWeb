# Cahaya Maspul — Product Requirements Document (PRD)

> **Versi:** 1.0  
> **Status:** Baseline produk untuk perencanaan dan implementasi bertahap  
> **Tanggal:** 26 Desember 2026  
> **Pemilik produk:** Owner Toko Cahaya Maspul  
> **Bahasa produk:** Indonesia  
> **Dokumen pendamping:** `agent.md`, `AGENTS.md`, dan spesifikasi teknis `Cahaya_Maspul_Spesifikasi_Sistem_v1.0.md` (jika tersedia).

---

## 1. Ringkasan Produk

Cahaya Maspul adalah sistem operasional toko sembako yang menggabungkan:

1. **Aplikasi kasir Android** untuk maksimal lima HP anggota keluarga.
2. **Website Admin** untuk Owner mengelola produk, harga, stok, persediaan, pesanan, pengguna, perangkat, dan laporan.
3. **Website Pelanggan** untuk melihat katalog dan mengajukan pesanan.

Semua kanal menggunakan satu backend dan satu database Cloud sebagai sumber data utama. Tidak ada Local Server atau komputer server yang wajib disediakan di toko.

Produk ini dikembangkan dari repository website Cahaya Maspul yang sudah ada. Pekerjaan sebelumnya adalah prototipe frontend untuk tugas Desain Website. Tujuan pengembangan sekarang adalah mengubah prototipe tersebut menjadi sistem yang dapat dipakai untuk operasional toko, dengan tetap mempertahankan bagian UI dan UX yang masih layak.

## 2. Masalah yang Ingin Diselesaikan

| Masalah operasional | Solusi produk |
|---|---|
| Pemilik/anggota keluarga lupa harga jual sehingga harga berubah-ubah | Harga baku disimpan terpusat per produk dan satuan. Kasir mengambil harga dari Cloud. |
| Tidak mengetahui barang yang hampir habis | Setiap kelompok stok memiliki batas minimum dan target stok. Sistem menampilkan peringatan. |
| Belanja persediaan sering melupakan barang yang menipis | Sistem membuat daftar belanja berdasarkan target stok dan stok tersedia. |
| Tidak semua produk memiliki barcode/QR | Mendukung barcode pabrik, QR internal, dan pencarian manual. |
| Produk dijual eceran, pack, dus, atau berdasarkan berat | Produk dapat mempunyai beberapa satuan penjualan dengan harga dan aturan konversi masing-masing. |
| Pack bisa dibuka atau stok pack dan eceran perlu dipisah | Mendukung model stok gabungan maupun stock pool terpisah per produk. |
| Beberapa HP dipakai untuk kasir | Lima perangkat memakai backend dan stok Cloud yang sama. |
| Internet toko kadang lambat/terputus | Aplikasi menyimpan cache dan draft keranjang, tetapi checkout final online-only pada versi pertama. |

## 3. Tujuan dan Ukuran Keberhasilan

### 3.1 Tujuan

- Menjaga harga jual konsisten pada seluruh kasir dan website.
- Mempercepat transaksi dengan scan barcode/QR atau pencarian manual.
- Menjaga stok akurat walaupun ada beberapa kasir aktif.
- Mendukung harga dan stok berdasarkan satuan eceran, pack, karton, kg, gram, dan satuan lain yang dikonfigurasi.
- Mengurangi kejadian kehabisan barang melalui peringatan stok dan daftar belanja.
- Menyediakan riwayat transaksi, mutasi stok, perubahan harga, dan laporan untuk Owner.
- Mengembangkan website yang sudah ada tanpa membuang hasil kerja yang masih berguna.

### 3.2 Kriteria keberhasilan produk

Produk dapat masuk uji operasional ketika:

1. Owner dapat mengelola produk, akun kasir, perangkat, harga, dan stok.
2. Lima HP dapat login secara individual dan melihat data produk yang sama.
3. Scan barcode pabrik dan QR internal menemukan satuan yang benar; produk tanpa kode dapat dicari manual.
4. Penjualan satuan yang berbeda mengurangi stok sesuai aturan konversi.
5. Harga khusus untuk satu transaksi tidak mengubah harga baku produk.
6. Dua kasir tidak dapat menjual unit stok terakhir yang sama secara bersamaan.
7. Transaksi yang dikirim ulang setelah gangguan jaringan tidak tercatat dua kali.
8. Produk yang mencapai batas minimum muncul pada peringatan dan daftar belanja.
9. Transaksi yang sukses tetap tersimpan ketika printer gagal.
10. Website pelanggan dan aplikasi kasir membaca data produk dan ketersediaan dari sumber Cloud yang sama.

Target performa awal (misalnya 95% request API reguler di bawah 2 detik pada koneksi memadai) adalah sasaran yang harus diuji, bukan jaminan sebelum hosting dipilih.

## 4. Pengguna dan Hak Akses

### 4.1 Owner

Owner adalah pemilik toko dan administrator utama. Owner mempunyai hak penuh untuk:

- Mengelola akun kasir dan status perangkat.
- Mengelola produk, kategori, SKU, foto, satuan, barcode, dan QR internal.
- Mengubah harga jual default dan harga modal.
- Mengatur stok, stock pool, minimum stok, target stok, barang masuk, penyesuaian stok, dan pemecahan kemasan.
- Menyetujui perubahan harga yang memerlukan otorisasi.
- Mengelola pesanan website.
- Melihat seluruh transaksi, audit log, stok, dan laporan.
- Mengatur profil toko, struk, dan konfigurasi sistem.

### 4.2 Cashier

Anggota keluarga menggunakan akun masing-masing dengan role `CASHIER`. Cashier dapat:

- Login pada perangkat Android yang sudah diotorisasi.
- Scan barcode/QR dan mencari produk manual.
- Melihat harga dan informasi ketersediaan.
- Membuat keranjang, mengubah kuantitas, dan menyelesaikan transaksi saat online.
- Memilih metode pembayaran dan mencatat nominal pembayaran.
- Mengajukan/menerapkan harga khusus pada baris transaksi sesuai kebijakan Owner.
- Melihat dan mencetak ulang struk sesuai batas akses yang ditentukan.

Cashier tidak dapat mengubah harga baku, data produk, satuan, kode produk, stok, pembelian persediaan, akun/perangkat, pesanan website, atau laporan lengkap. Otorisasi harus ditegakkan backend, bukan hanya dengan menyembunyikan tombol di frontend.

### 4.3 Pelanggan

Pelanggan dapat melihat katalog, detail produk, keranjang, dan mengajukan pesanan untuk diambil di toko. Pembayaran online otomatis bukan bagian versi pertama.

### 4.4 Matriks hak akses ringkas

| Fitur | Owner | Cashier | Pelanggan |
|---|---:|---:|---:|
| Melihat katalog | Ya | Ya | Ya |
| Scan/cari produk | Ya | Ya | Tidak |
| Transaksi POS | Ya | Ya | Tidak |
| Harga khusus transaksi | Ya | Ya, sesuai aturan | Tidak |
| Ubah harga baku | Ya | Tidak | Tidak |
| CRUD produk/satuan/kode | Ya | Tidak | Tidak |
| Mutasi dan penyesuaian stok | Ya | Tidak | Tidak |
| Kelola pengguna/perangkat | Ya | Tidak | Tidak |
| Kelola pesanan website | Ya | Tidak | Buat pesanan sendiri |
| Laporan lengkap | Ya | Tidak | Tidak |

## 5. Platform dan Arsitektur Produk

### 5.1 Baseline teknologi yang disepakati untuk perencanaan

| Lapisan | Baseline |
|---|---|
| Mobile POS | Flutter untuk Android |
| Penyimpanan lokal mobile | SQLite untuk cache dan draft non-final |
| Website Admin | Pertahankan Vue 3, Vue Router, Pinia, Tailwind CSS v4 |
| Website pelanggan | Pertahankan Vue 3 yang sudah ada |
| Backend | NestJS + TypeScript sebagai rekomendasi baseline |
| Database utama | PostgreSQL Cloud |
| Penyimpanan foto | Cloud object storage atau solusi setara |
| API | REST API dengan prefix `/api/v1` |

Pemilihan provider Cloud, region, paket, domain, dan biaya belum diputuskan. Jangan menganggap penyedia tertentu sudah dipilih.

### 5.2 Prinsip arsitektur

- PostgreSQL Cloud adalah sumber kebenaran untuk produk, harga, persediaan, transaksi, pesanan, pengguna, dan perangkat.
- Aplikasi Android dan website tidak boleh mengakses database langsung; semua perubahan melalui API.
- Semua aturan harga, stok, role, dan checkout divalidasi server-side.
- Pinia mengelola state UI; LocalStorage bukan database operasional.
- SQLite HP menyimpan cache produk terakhir dan draft keranjang, bukan saldo stok otoritatif.
- Maksimal lima perangkat POS Android aktif terdaftar pada baseline awal.
- Sistem baseline ditujukan untuk satu toko/lokasi, bukan multi-cabang.

### 5.3 Perilaku saat internet terputus

**Online-first, offline-ready secara terbatas.**

Saat online:
- HP mengambil harga dan stok terkini dari API.
- Checkout divalidasi Cloud dan menyimpan transaksi serta stock movement secara atomik.

Saat offline:
- Pengguna dapat melihat katalog terakhir yang tersimpan pada cache.
- Pengguna dapat scan/cari item yang sudah tercache.
- Pengguna dapat membuat atau mengubah draft keranjang.
- Checkout final dinonaktifkan dan tidak boleh menampilkan status berhasil.
- Setelah tersambung kembali, aplikasi refresh harga/stok, validasi keranjang, lalu pengguna mengirim checkout.

Jangan mengimplementasikan final checkout offline multi-device pada versi pertama. Lima HP yang terputus dari Cloud tidak dapat mengetahui penjualan terbaru satu sama lain sehingga berisiko overselling. Jika respons checkout hilang, gunakan idempotency key untuk memeriksa status transaksi sebelum retry.

## 6. Ruang Lingkup Produk

### 6.1 Dalam ruang lingkup versi pertama

**A. Akun dan perangkat**
- Login Owner dan Cashier.
- Akun Cashier individual.
- Role-based authorization di backend.
- Registrasi, daftar, aktivasi, dan pencabutan maksimal lima perangkat POS aktif.

**B. Produk dan katalog**
- CRUD produk dan kategori.
- SKU, nama, deskripsi, foto, status aktif/nonaktif.
- Beberapa satuan penjualan per produk.
- Harga jual per satuan.
- Satu atau beberapa kode identifikasi per satuan.
- Barcode pabrik, QR internal, dan pencarian manual.

**C. Satuan dan stok**
- Stok gabungan: beberapa satuan jual mengurangi pool persediaan yang sama.
- Stok terpisah: pack tersegel dan eceran mempunyai pool berbeda.
- Pemecahan kemasan memindahkan saldo secara atomik.
- Satuan dasar dapat berupa pcs, gram, ml, atau unit lain.
- Kuantitas pecahan didukung jika relevan untuk produk timbang/curah.

**D. Harga**
- Harga baku per satuan hanya dapat diubah Owner.
- Harga khusus dapat diterapkan pada transaksi tertentu.
- Perubahan harga sementara tidak mengubah harga baku.
- Simpan snapshot harga normal, harga akhir, biaya modal bila tersedia, alasan override, pengguna, dan waktu.
- Harga di bawah modal atau di luar toleransi memerlukan persetujuan Owner sesuai konfigurasi.

**E. POS Android**
- Scan barcode/QR memakai kamera.
- Pencarian produk manual.
- Keranjang, kuantitas, pemilihan satuan, dan penghapusan item.
- Perhitungan subtotal, total, pembayaran, dan kembalian.
- Checkout online yang aman dari transaksi ganda.
- Riwayat dan struk transaksi.

**F. Pembayaran dan struk**
- Pembayaran tunai.
- Pencatatan pembayaran non-tunai yang diverifikasi di luar sistem (misalnya transfer/QRIS manual).
- Struk digital.
- Cetak printer thermal ESC/POS 58 mm atau 80 mm setelah model printer diuji.
- Kegagalan cetak tidak membatalkan transaksi.

**G. Inventaris dan pembelian**
- Barang masuk/penerimaan persediaan.
- Penyesuaian stok untuk rusak, hilang, kedaluwarsa, atau stok opname.
- Stock movement untuk setiap perubahan.
- Minimum stok dan target stok per stock pool.
- Peringatan stok menipis.
- Saran pembelian `max(0, target_qty - available_qty)`.
- Daftar belanja dan pencatatan penerimaan barang.

**H. Website pelanggan dan pesanan**
- Pertahankan Home, Catalog, Product Detail, Cart, Checkout/Pemesanan, dan About.
- Produk, satuan, harga, dan ketersediaan diambil dari API.
- Pesanan untuk diambil di toko.
- Owner memproses dan mereservasi stok ketika pesanan diterima untuk diproses.
- Status pesanan: `baru`, `diproses`, `siap_diambil`, `selesai`, `dibatalkan`.

**I. Admin dan laporan**
- Dashboard Owner.
- Produk, kategori, satuan, harga, kode, stok, pembelian, dan pesanan.
- Laporan penjualan harian/rentang tanggal.
- Penjualan per produk dan per kasir.
- Omzet, metode pembayaran, stok menipis, dan perkiraan laba kotor.
- Audit log untuk perubahan penting.

### 6.2 Di luar ruang lingkup versi pertama

- Multi-cabang atau multi-gudang.
- Payment gateway dan pembayaran online otomatis.
- Akuntansi penuh, pajak, payroll, atau ERP.
- Aplikasi iOS.
- Final checkout offline pada banyak HP.
- Integrasi otomatis distributor/marketplace.
- Poin loyalitas dan promosi kompleks.

## 7. Aturan Bisnis Kritis

Aturan berikut tidak boleh dilanggar oleh implementasi:

1. **Harga baku berbeda dari harga transaksi.** Harga override hanya berlaku untuk transaksi/baris terkait.
2. **Harga divalidasi server.** Client tidak menentukan harga final secara otoritatif.
3. **Kode mengarah ke satuan yang tepat.** Kode pack harus memilih unit pack, bukan unit eceran.
4. **Produk tanpa kode tetap bisa dijual** melalui pencarian manual.
5. **Stok gabungan:** setiap unit jual memiliki `deduction_qty` terhadap satu stock pool. Contoh: eceran = 1 pcs, pack isi 5 = 5 pcs.
6. **Stok terpisah:** pack dan eceran mengurangi stock pool masing-masing.
7. **Pecah kemasan:** pengurangan pool pack dan penambahan pool eceran harus terjadi dalam satu transaksi database; tidak boleh setengah berhasil.
8. **Available stock = on-hand stock - reserved stock.**
9. **Checkout POS** mengurangi stok melalui satu transaksi database bersama record sale, sale items, payment, dan stock movements.
10. **Stok tidak boleh negatif.** Gunakan transaksi database dan locking/validasi aman untuk mengatasi checkout bersamaan.
11. **Idempotency key** mencegah request retry membuat transaksi ganda.
12. **Semua mutasi stok memiliki jejak:** jenis, jumlah, referensi, alasan, aktor, perangkat, waktu.
13. **Riwayat transaksi immutable secara operasional.** Jangan hapus transaksi selesai; koreksi dilakukan melalui reversal/retur tercatat dan berotorisasi.
14. **Pesanan website:** status `baru` belum mereservasi stok. Saat masuk `diproses`, stok dicek dan direservasi. `siap_diambil` mempertahankan reservasi. `selesai` mengurangi on-hand dan melepaskan reservasi. `dibatalkan` melepaskan reservasi jika ada.
15. **Snapshot transaksi/pesanan** menjaga nama, satuan, harga, dan nilai terkait pada waktu transaksi agar perubahan katalog tidak mengubah riwayat lama.
16. **Seed bukan data produksi.** Produk seed, pesanan seed, stok demo, dan LocalStorage lama tidak boleh dianggap data toko nyata tanpa verifikasi Owner dan stok opname.
17. **Satu toko** adalah asumsi baseline.

## 8. Contoh Perilaku Satuan dan Stok

### 8.1 Stok gabungan — mi instan

Stok awal 50 pcs. Satu pack berisi 5 pcs.

| Penjualan | Pengurangan |
|---|---:|
| 2 pack | 10 pcs |
| 3 eceran | 3 pcs |
| Total pengurangan | 13 pcs |
| Stok akhir | 37 pcs |

Harga per eceran dan pack dapat berbeda dari perkalian harga eceran. Owner menetapkan harga masing-masing satuan.

### 8.2 Stok terpisah — kemasan tersegel dan eceran

Contoh stok awal 5 pack tersegel dan 12 pcs eceran. Jika satu pack isi 5 dibuka:
- pool pack: 5 menjadi 4;
- pool eceran: 12 menjadi 17;
- satu peristiwa pemecahan kemasan tercatat.

### 8.3 Produk timbang/curah

Produk seperti gula curah dapat memakai unit jual kg atau gram dengan konversi ke satuan dasar gram. Presisi dan pembulatan harus ditentukan per produk; jangan memakai JavaScript floating-point untuk menyimpan nilai uang.

## 9. Model Data Konseptual

Entitas yang diperkirakan diperlukan:

- `users`
- `devices`
- `categories`
- `products`
- `product_units`
- `product_codes`
- `stock_pools`
- `stock_movements`
- `sales`
- `sale_items`
- `payments`
- `purchases`
- `purchase_items`
- `web_orders`
- `web_order_items`
- `price_histories`
- `audit_logs`

Relasi penting:
- Satu kategori memiliki banyak produk.
- Satu produk memiliki beberapa unit jual dan dapat memiliki satu atau beberapa stock pool.
- Satu unit jual menunjuk ke satu stock pool dan memiliki aturan pengurangan stok.
- Satu unit dapat memiliki beberapa kode identifikasi; kode aktif harus unik.
- Satu sale memiliki banyak sale items dan pembayaran.
- Setiap penjualan, penerimaan, reservasi, pelepasan reservasi, pemecahan pack, dan penyesuaian membuat stock movement.
- Web order memiliki item snapshot dan reservasi berdasarkan status.

Ini model konseptual, bukan instruksi untuk membuat semua tabel sekaligus tanpa desain rinci. Agent harus membuat ERD, menentukan constraint, index, tipe data, dan migrasi sebelum implementasi database.

## 10. Prioritas dan Roadmap

| Fase | Fokus | Definition of Done |
|---|---|---|
| 0 | Finalisasi business rules dan keputusan tertunda | Owner menyetujui aturan harga, stok, pesanan, pembayaran, printer, dan data awal. |
| 1 | Database dan backend dasar | PostgreSQL, migrations, auth, roles, users/devices, products, units, codes; API dan tests lulus. |
| 2 | Inventory | Stock pools, movements, receiving, adjustments, package break, low stock; uji konversi lulus. |
| 3 | Website integration | Vue memakai API; data operasional tidak lagi bersumber dari LocalStorage. |
| 4 | Mobile POS | Login, device registration, scan, search, cart, checkout, payment, receipt. |
| 5 | Multi-device dan resilience | Uji lima HP, idempotency, konflik stok, cache, retry, dan printer. |
| 6 | Reporting dan hardening | Laporan, audit, backup/restore, security checks, UAT Owner. |

Jangan mengerjakan semua fase sekaligus. Kerjakan berdasarkan instruksi task yang diberikan dan pastikan setiap fase memiliki hasil yang dapat diverifikasi.

## 11. Acceptance Criteria Utama

Sistem siap untuk uji operasional jika semua skenario berikut lulus:

- Owner dapat membuat akun Cashier dan mencabut aksesnya.
- Cashier tidak dapat mengubah harga permanen atau stok melalui UI maupun pemanggilan API langsung.
- Lima perangkat memakai data produk dan stok Cloud yang sama.
- Barcode pabrik dan QR internal memetakan satuan tepat.
- Produk tanpa kode dapat dicari manual.
- Stok gabungan menghitung konversi pack/eceran dengan benar.
- Stok terpisah dapat dipindahkan melalui pemecahan kemasan secara atomik.
- Harga override tidak mengubah harga baku transaksi berikutnya.
- Override di bawah modal/di luar toleransi meminta persetujuan sesuai konfigurasi.
- Dua kasir yang mencoba membeli stok terakhir tidak membuat stok negatif atau oversell.
- Retry dengan idempotency key yang sama tidak membuat sale ganda.
- Printer gagal tetapi transaksi tetap tersimpan dan dapat dicetak ulang.
- Minimum stock memicu peringatan dan saran pembelian yang benar.
- Barang masuk menambah stok lewat stock movement.
- Pesanan website melakukan reservasi, pelepasan, dan pengurangan stok sesuai status.
- Offline hanya mengizinkan cache dan draft cart pada baseline pertama; checkout final tidak berpura-pura sukses.
- Backup dapat dipulihkan pada lingkungan uji.

## 12. Keputusan yang Masih Terbuka

Jangan mengarang keputusan untuk hal berikut. Catat sebagai open decision dan minta Owner memutuskan sebelum implementasi yang bergantung padanya:

1. Provider Cloud, region, paket, domain, dan anggaran.
2. Model printer thermal, koneksi (Bluetooth atau Wi-Fi/LAN), dan ukuran kertas.
3. Versi Android minimum dan spesifikasi HP minimum.
4. Jumlah akun Cashier aktual (batas perangkat lima tidak otomatis berarti akun hanya lima).
5. Batas override harga dan kapan PIN/persetujuan Owner diperlukan.
6. Metode pembayaran non-tunai yang ingin dicatat.
7. Apakah semua pesanan website tetap untuk diambil di toko.
8. Target stok dan satuan pembelian pemasok tiap produk.
9. Prosedur retur/refund/reversal dan kewenangan pengajuannya.
10. Kebutuhan ekspor PDF/Excel.
11. Profil toko resmi, alamat, nomor, jam, peta, dan foto toko.
12. Apakah perlu mengadopsi monorepo atau mempertahankan struktur repository sekarang.

## 13. Kondisi Repository Saat Ini

Repository awal berasal dari `Kiana0130/DesWeb` dan source yang diaudit berada pada direktori aplikasi `DesWeb/` (direktori yang memuat `package.json`, `README.md`, dan `src/`). Periksa struktur aktual saat membuka workspace; jangan berasumsi path sama jika repository telah berubah.

Kondisi frontend awal:
- Vue 3 Composition API dengan JavaScript.
- Vite, Vue Router, Pinia, Tailwind CSS v4.
- Font Plus Jakarta Sans Variable dan ikon `@lucide/vue`.
- Halaman pelanggan: Home, Catalog, Product Detail, Cart, Checkout/Pemesanan, About.
- Halaman admin: Login demo, Dashboard, Produk, Pesanan.
- Store: `src/stores/auth.js`, `products.js`, `cart.js`, `orders.js`.
- Data demo di `src/data/`; helper penyimpanan browser di `src/utils/storage.js`.
- 18 produk seed dan 4 pesanan seed.
- Belum ada backend, database Cloud, API, autentikasi produksi, aplikasi kasir, scanner, atau printer.

File/area penting yang perlu diperiksa agent:
- `README.md`
- `package.json`
- `src/router/index.js`
- `src/stores/*`
- `src/data/*`
- `src/utils/storage.js`
- `src/assets/styles/main.css`
- `src/components/`
- `src/views/`
- `ASSET_SOURCES.md`
- `CATATAN_PRESENTASI.md`

`src/data/store.js` memiliki profil yang ditandai sebagai data demo. Verifikasi alamat, kontak, jam buka, dan peta sebelum publikasi.

## 14. Sumber Kebenaran dan Pengelolaan Perubahan

Urutan prioritas jika ada konflik:

1. Instruksi terbaru dan eksplisit dari Owner.
2. Keputusan yang telah disetujui dan dicatat dalam PRD ini.
3. Aturan kerja pada `agent.md` / `AGENTS.md`.
4. Dokumentasi dan implementasi repository saat ini.
5. Asumsi atau saran agent.

Jika ada konflik, jangan diam-diam memilih. Jelaskan konflik dan usulkan opsi. Perubahan kebutuhan harus dicatat pada PRD (versi/tanggal/perubahan) sebelum atau bersamaan dengan perubahan kode yang relevan.

---

**Status akhir:** PRD ini adalah baseline untuk memandu perencanaan. Bagian yang dinyatakan belum diputuskan tidak boleh diperlakukan sebagai requirement final.
