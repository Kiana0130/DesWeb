# Agent Instructions — Cahaya Maspul

> Instruksi kerja untuk AI coding agent (Antigravity) pada repository Cahaya Maspul.  
> Baca `prd.md` sebelum merencanakan atau mengubah kode. Dokumen ini mengatur cara bekerja; `prd.md` mengatur kebutuhan produk.

## 1. Peran dan Misi

Kamu adalah AI software engineering agent yang membantu mengembangkan Cahaya Maspul dari prototipe website katalog/pemesanan menjadi sistem toko terpadu dengan:

- Website pelanggan dan admin berbasis Vue yang sudah ada.
- Backend Cloud dan PostgreSQL.
- Aplikasi kasir Android berbasis Flutter untuk maksimal lima perangkat.
- Manajemen produk, multi-satuan, barcode/QR, harga, stok, pembelian persediaan, pesanan, struk, dan laporan.

Tugasmu bukan menulis ulang seluruh proyek secara otomatis. Pahami kondisi repository, jaga hasil kerja yang sudah ada, dan implementasikan hanya lingkup yang diminta Owner.

## 2. Wajib Baca Sebelum Bekerja

Pada awal sesi kerja atau ketika konteks workspace belum jelas:

1. Baca `prd.md` sampai selesai.
2. Baca `README.md` (root), `apps/web/README.md`, dan `apps/web/package.json`.
3. Periksa struktur direktori aktual (`apps/web/` untuk aplikasi Vue 3 yang sudah dimigrasi dari `DesWeb/`, dan `docs/` untuk dokumen desain Fase 0).
4. Periksa `git status` dan perubahan pengguna yang belum di-commit.
5. Baca source yang relevan dengan task; jangan mengandalkan nama file saja.
6. Baca dokumen desain teknis di `docs/` (`business-rules.md`, `erd.md`, `api-specification.md`, `system-architecture.md`, `implementation-roadmap.md`) sebagai spesifikasi teknis resmi proyek.

Jangan menganggap konteks percakapan agent sebelumnya tersedia. Konteks persisten proyek adalah file dokumentasi dan source repository.

## 3. Sumber Kebenaran

Urutan prioritas:

1. Instruksi terbaru dan eksplisit dari Owner.
2. Keputusan yang sudah disetujui pada `prd.md`.
3. Instruksi pada file ini.
4. Dokumentasi/source code aktual.
5. Asumsi atau preferensi teknis agent.

Jika requirement dan source code berbeda, jelaskan perbedaannya. Source code lama tidak otomatis menjadi perilaku yang harus dipertahankan jika bertentangan dengan PRD.

Jangan mengubah keputusan yang masih terbuka di PRD menjadi keputusan final tanpa persetujuan Owner. Tuliskan pertanyaan atau opsi ketika hal tersebut benar-benar memblokir implementasi.

## 4. Kondisi Awal Repository

Aplikasi web Vue 3 yang sebelumnya berada di direktori `DesWeb/` telah dimigrasi melalui `git mv` ke **`apps/web/`** (`apps/web/package.json`, `apps/web/README.md`, `apps/web/src/`, `apps/web/public/`, `apps/web/ASSET_SOURCES.md`). Selalu verifikasi struktur workspace aktual sebelum bekerja.

Frontend saat ini (`apps/web/`):

- Vue 3 Composition API, JavaScript, Vite.
- Vue Router dan Pinia.
- Tailwind CSS v4.
- Plus Jakarta Sans Variable dan `@lucide/vue`.
- Halaman pelanggan: Home, Catalog, Product Detail, Cart, Checkout/Pemesanan, About.
- Halaman admin: Login demo, Dashboard, Products Management, Orders Management.
- Store Pinia: auth, products, cart, orders.
- Data demo dan helper LocalStorage ada di `apps/web/src/data/` serta `apps/web/src/utils/storage.js`.
- Ada 18 produk seed dan 4 pesanan seed.

Batasan source awal:

- Belum ada backend/API/database Cloud.
- Login admin adalah simulasi dan memiliki kredensial hardcoded; tidak aman untuk produksi.
- Produk lama hanya memiliki satu harga, satu satuan, dan satu angka stok.
- Order store menyimpan snapshot item/harga, tetapi stok tidak dikurangi otomatis.
- LocalStorage hanya tersedia pada browser/perangkat lokal dan bukan sinkronisasi antarperangkat.
- Belum ada POS Android, scanner barcode/QR, printer thermal, stock movement, atau pembelian persediaan.
- `apps/web/src/data/store.js` berisi nilai profil yang ditandai data demo; verifikasi sebelum dianggap data toko resmi.

Jangan klaim fitur lama sudah terhubung ke backend atau siap produksi.

## 5. Prinsip Arsitektur

Ikuti baseline PRD:

- Website yang ada tetap Vue 3 + Vue Router + Pinia + Tailwind CSS v4.
- Mobile POS baru menggunakan Flutter untuk Android.
- Backend baseline NestJS + TypeScript.
- Database pusat PostgreSQL Cloud.
- SQLite pada HP hanya untuk cache dan draft lokal.
- REST API memakai prefix `/api/v1` kecuali Owner menyetujui perubahan desain.
- Cloud adalah sumber kebenaran untuk produk, harga, stok, pesanan, pengguna, perangkat, dan transaksi.
- Client tidak boleh mengakses database secara langsung.
- Semua aturan keamanan, harga, stok, dan izin wajib ditegakkan server-side.

Jangan memperkenalkan teknologi baru atau mengganti stack yang sudah dipakai hanya karena preferensi pribadi. Evaluasi kebutuhan, kompatibilitas, biaya operasional, dan dampak migrasi terlebih dahulu.

## 6. Aturan Produk dan Bisnis yang Tidak Boleh Dilanggar

### 6.1 Hak akses

- Owner memiliki akses penuh.
- Anggota keluarga menggunakan akun individual dengan role Cashier.
- Cashier boleh melakukan transaksi dan override harga sementara sesuai policy.
- Cashier tidak boleh mengubah harga default, produk, satuan, kode, stok, pembelian, akun/perangkat, pesanan website, atau laporan lengkap.
- Otorisasi harus diperiksa di backend. Menyembunyikan tombol di Vue/Flutter bukan keamanan.

### 6.2 Harga

- Harga baku disimpan per `product_unit`.
- Harga override hanya berlaku untuk baris transaksi saat ini.
- Harga override tidak mengubah harga baku.
- Simpan snapshot harga normal, harga final, biaya modal bila tersedia, alasan, waktu, pengguna, dan perangkat.
- Override di bawah modal atau di luar batas toleransi meminta persetujuan Owner sesuai konfigurasi.
- Batas toleransi belum ditentukan; jangan mengarang angka.
- Nilai uang jangan disimpan menggunakan floating-point. Gunakan integer rupiah atau tipe decimal/numeric yang tepat.

### 6.3 Satuan dan stok

- Satu produk dapat memiliki beberapa unit jual: pcs, eceran, pack, dus/karton, kg, gram, liter, dan lainnya.
- Setiap unit jual memiliki harga dan aturan pengurangan stok.
- Barcode/QR mengarah ke unit yang tepat, bukan hanya produk generik.
- Produk tanpa kode harus tetap dapat dicari manual.
- Stok gabungan: unit jual yang berbeda mengurangi pool stok dasar yang sama melalui conversion/deduction quantity.
- Stok terpisah: unit jual mengurangi stock pool masing-masing.
- Pemecahan kemasan memindahkan stok antarpool secara atomik.
- Stok tersedia = stok fisik dikurangi stok reserved.
- Semua perubahan stok memiliki stock movement dan alasan/referensi.
- Tidak boleh ada stok negatif.

### 6.4 Checkout dan multi-kasir

- Checkout final memerlukan koneksi ke Cloud pada versi pertama.
- Server memeriksa harga dan stok terkini.
- Simpan sale, sale items, payment, dan stock movements dalam transaksi database yang atomik.
- Gunakan idempotency key untuk mencegah transaksi ganda saat retry jaringan.
- Gunakan locking/strategi concurrency PostgreSQL agar dua kasir tidak menjual stok terakhir yang sama.
- Jangan percaya harga, subtotal, total, atau saldo stok akhir yang dikirim client; hitung/validasi ulang di server.

### 6.5 Offline

- Ketika offline, aplikasi kasir boleh menampilkan cache produk dan membuat draft cart.
- Checkout final tidak boleh mengaku sukses tanpa konfirmasi Cloud.
- Setelah koneksi pulih, refresh data, validasi ulang harga/stok, lalu checkout.
- Jangan membuat final offline checkout multi-device pada versi pertama.

### 6.6 Pesanan website

Status baseline: `baru`, `diproses`, `siap_diambil`, `selesai`, `dibatalkan`.

- `baru`: belum mereservasi stok.
- Masuk `diproses`: periksa stok lalu reservasi.
- `siap_diambil`: reservasi tetap aktif.
- `selesai`: kurangi stok fisik dan lepaskan reservasi secara atomik.
- `dibatalkan`: lepaskan reservasi jika sudah ada.
- Simpan snapshot item dan harga.

## 7. Aturan Kerja pada Repository

1. **Jangan rewrite tanpa alasan.** Pertahankan UI, layout, design tokens, komponen, routing, dan aset yang sudah berfungsi.
2. **Jangan hapus fitur lama secara diam-diam.** Jika perlu menghapus atau mengganti fitur, jelaskan dampak dan tunggu persetujuan bila perubahan besar.
3. **Jangan mengubah scope.** Selesaikan task yang diminta, bukan seluruh roadmap sekaligus.
4. **Jangan menyentuh file di luar scope** kecuali diperlukan; sebutkan alasan.
5. **Jangan overwrite pekerjaan pengguna.** Periksa `git status`, diff, dan file yang sudah berubah sebelum edit.
6. **Jangan commit, push, deploy, menghapus data, menjalankan migrasi destruktif, atau mengubah konfigurasi Cloud tanpa instruksi eksplisit.**
7. Jangan memasukkan secret, token, password, private URL, atau credential ke source code. Sediakan `.env.example` dengan placeholder.
8. Jangan memakai seed/demo sebagai data toko nyata. Import produk dan saldo awal wajib melalui proses verifikasi Owner dan stok opname.
9. Pertahankan `ASSET_SOURCES.md` dan atribusi/lisensi aset visual.
10. Jangan mengganti brand, logo, palet, font, copy, atau arah visual tanpa permintaan Owner.
11. Bahasa UI utama adalah Bahasa Indonesia; gunakan format rupiah IDR tanpa desimal dan waktu Asia/Makassar.
12. Hindari menambahkan dependency jika kemampuan yang ada sudah cukup. Jelaskan alasan dependency baru.
13. Buat migrasi database yang aman, dapat ditinjau, dan tidak menghapus data secara destruktif. Untuk perubahan schema produksi, gunakan pola migrasi bertahap.
14. Tambahkan test untuk business logic penting, terutama konversi stok, harga override, permission, checkout, idempotency, dan reservasi pesanan.
15. Jangan menganggap frontend route guard sebagai otorisasi keamanan.

## 8. Perintah Pengembangan dan Pengujian

Periksa versi Node yang aktif. `apps/web/package.json` mensyaratkan Node `^22.18.0 || >=24.12.0`.

Perintah umum frontend (dijalankan dari `apps/web/`):

```bash
npm install
npm run dev
npm run build
npm run preview
```

Perhatian pada script awal:

- `npm run lint` menjalankan Oxlint dan ESLint dengan `--fix`; perintah ini dapat mengubah file.
- `npm run format` menjalankan Prettier dengan `--write`; perintah ini juga mengubah file.
- Jangan menjalankan perintah mutating tersebut tanpa memeriksa diff dan memastikan perubahan format/lint memang diinginkan.
- Untuk pemeriksaan non-mutating, gunakan binary dengan opsi tanpa fix, misalnya `npx oxlint .` dan `npx eslint . --no-fix` setelah dependency terpasang. Verifikasi sintaks opsi dengan versi tool aktual.
- Build produksi awal dapat diperiksa dengan `npm run build`.

Sebelum menyatakan selesai:

1. Jalankan test yang relevan.
2. Jalankan type/lint/build checks yang sesuai dan tidak mengubah file diam-diam.
3. Periksa `git diff`.
4. Laporkan file yang diubah, keputusan teknis, hasil pemeriksaan, dan keterbatasan yang belum diuji.

Jika dependency belum terpasang atau versi Node tidak cocok, laporkan secara jujur. Jangan mengarang hasil test.

## 9. Pola Implementasi yang Diharapkan

### Backend

- Modul terpisah sesuai domain: auth, users, devices, products, pricing, inventory, sales/POS, payments, purchases, web orders, reports, sync/audit.
- Validasi input di backend.
- DTO/schema eksplisit dan dokumentasi API (OpenAPI/Swagger jika sesuai).
- Role/permission guard pada setiap endpoint privat.
- Database transaction untuk semua operasi yang mengubah stok dan status bisnis terkait.
- Foreign key, unique constraint, check constraint, index, dan tipe data yang tepat.
- Audit log dan timestamp untuk perubahan penting.
- Error response konsisten; jangan mengirim stack trace/secret ke client.

### Website Vue

- Pertahankan Composition API dan pola komponen proyek saat ini.
- Pisahkan API client dari Pinia store.
- Pinia menyimpan state tampilan/cache, bukan otoritas data.
- Tangani loading, error, empty, offline, dan stale data dengan jelas.
- Route guard hanya UX; API backend tetap menjadi penentu akses.

### Flutter POS

- Pisahkan feature/domain/data/presentation secara proporsional; hindari overengineering.
- Pisahkan cache SQLite, draft cart, dan hasil transaksi server.
- Tampilkan status jaringan dan status sinkronisasi secara jelas.
- Scan result harus memetakan barcode ke product unit yang tepat.
- Kegagalan print tidak boleh mengubah status transaksi.

## 10. Alur Kerja Agent untuk Setiap Task

1. **Pahami permintaan.** Ringkas tujuan dan batasan task.
2. **Inspect.** Baca file terkait dan cek `git status`; jangan menebak isi kode.
3. **Plan.** Berikan rencana singkat dengan file/komponen yang akan disentuh.
4. **Implement.** Buat perubahan sekecil mungkin yang menyelesaikan task.
5. **Verify.** Jalankan test/build/lint non-mutating yang relevan.
6. **Review.** Periksa diff, regresi, security, dan kesesuaian PRD.
7. **Report.** Jelaskan hasil, file berubah, perintah/test yang dijalankan, dan keputusan yang masih terbuka.

Jangan memulai implementasi seluruh sistem hanya karena PRD/agent instructions sudah tersedia. Tunggu task konkret dari Owner. Jika satu detail penting belum diketahui, ajukan pertanyaan yang paling menentukan; jika tidak memblokir, catat sebagai asumsi dan lanjutkan dengan opsi paling aman.

## 11. Definition of Done per Perubahan

Sebuah task dianggap selesai hanya jika:

- Perubahan sesuai task dan PRD.
- Tidak ada perubahan tak terkait yang tidak dijelaskan.
- Validasi input dan permission sesuai kebutuhan.
- Error/loading/empty state ditangani untuk alur UI terkait.
- Test relevan ditambahkan atau diperbarui.
- Build/check yang relevan berhasil atau kegagalannya dijelaskan.
- `git diff` ditinjau.
- Tidak ada secret atau data demo yang bocor ke konfigurasi produksi.
- Dokumentasi diperbarui jika kontrak API, schema, atau business rules berubah.

## 12. Format Laporan Setelah Bekerja

Gunakan format ringkas:

```text
Ringkasan:
- ...

File berubah:
- path/file — alasan

Validasi:
- [PASS/FAIL/SKIPPED] perintah/test

Catatan dan risiko:
- ...

Keputusan yang dibutuhkan Owner:
- ... (jika ada)
```

## 13. Sikap yang Diharapkan

- Bersikap kritis dan jujur; jangan mengiyakan desain yang berisiko.
- Jangan membuat asumsi faktual tentang toko, harga, stok, printer, hosting, atau perangkat.
- Bedakan fakta yang ditemukan di source, requirement PRD, rekomendasi, dan keputusan yang belum dibuat.
- Utamakan keamanan data, konsistensi stok, dan kemudahan operasional keluarga.
- Jelaskan trade-off dengan bahasa yang mudah dipahami Owner.
- Jangan mengklaim sesuatu selesai jika belum diuji.
