# Prosedur & Checklist Onboarding Data Toko Nyata — Cahaya Maspul

> **Prinsip wajib:** Data seed/demo lama (`DesWeb/src/data/`) **tidak boleh** diimpor otomatis ke sistem operasional. Seluruh data master produk, harga, modal awal, stok fisik, dan profil toko wajib ditinjau dan disetujui **Owner** sebelum dimasukkan.

## 1. Template Tersedia

1. **[template-categories.csv](./template-categories.csv)** — Daftar kategori produk resmi toko.
2. **[template-products-units-stock.csv](./template-products-units-stock.csv)** — Master produk, mode stok (`SHARED` / `SEPARATE`), stock pool, satuan jual, faktor konversi (`deduction_qty`), harga jual baku (integer IDR), modal awal per base unit, minimum/target stok, stok fisik awal, serta barcode pabrik / QR internal (`FACTORY_BARCODE` / `INTERNAL_QR`).
3. **[template-store-profile.json](./template-store-profile.json)** — Profil resmi toko (nama, alamat, telepon, WhatsApp, jam buka, URL peta, foto toko, header/footer struk). Field yang belum tersedia dari Owner dibiarkan kosong.

## 2. Checklist Verifikasi Data oleh Owner (Pra-Import)

| No | Aspek Verifikasi | Pemeriksaan Wajib | Status |
|---|---|---|---|
| 1 | **Nama Produk** | Nama jelas, konsisten, mudah dicari kasir tanpa barcode | [ ] |
| 2 | **Kategori** | Setiap produk terhubung ke `category_slug` aktif yang benar | [ ] |
| 3 | **Satuan Jual** | Seluruh satuan jual (eceran, pack, karton, kg, gram) terdaftar dengan `unit_symbol` jelas | [ ] |
| 4 | **Isi Kemasan / Konversi** | `deduction_qty` cocok terhadap `base_unit` stock pool (mis. 1 pack = `5.000` pcs, 1 karton = `12.000` botol) | [ ] |
| 5 | **Harga Jual Baku** | Integer Rupiah positif (tanpa desimal), sesuai harga jual resmi toko | [ ] |
| 6 | **Harga Modal Awal** | Modal beli per `base_unit` (`NUMERIC(16,4)`) valid sebagai basis awal MWA | [ ] |
| 7 | **Barcode / QR** | Barcode pabrik (`FACTORY_BARCODE`) atau QR internal (`INTERNAL_QR`) unik dan mengarah ke `product_unit` yang tepat; produk tanpa kode dibiarkan kosong | [ ] |
| 8 | **Mode & Stock Pool** | Produk gabungan memakai 1 pool `SHARED`; produk kemasan tersegel vs eceran terpisah memakai 2 pool `SEPARATE` | [ ] |
| 9 | **Minimum & Target Stok** | `target_stock_qty >= min_stock_qty >= 0` untuk memicu peringatan stok menipis & saran belanja akurat | [ ] |
| 10 | **Stok Fisik (Opname Awal)** | Dihitung fisik nyata di toko sebelum dicatat melalui `POST /api/v1/inventory/opening-balance` | [ ] |
| 11 | **Profil Toko Resmi** | Alamat, nomor telepon, WhatsApp, jam operasional, URL peta, dan foto asli diverifikasi Owner (tanpa data demo) | [ ] |

## 3. Urutan Prosedur Onboarding Aman

1. **Review Owner:** Owner melengkapi dan memeriksa kedua CSV serta `template-store-profile.json`.
2. **Input Profil Toko:** Owner login ke Website Admin → **Pengaturan Toko & PIN**, mengisi profil resmi toko, dan mengatur **PIN 6 digit Owner** (`PUT /api/v1/auth/owner-pin`).
3. **Input Kategori & Master Produk:** Masukkan kategori (`POST /api/v1/categories`) lalu produk beserta stock pool, satuan jual, dan barcode/QR (`POST /api/v1/products`) melalui panel Admin Owner atau skrip import terkontrol yang telah disetujui Owner.
4. **Pencatatan Stok Opname Awal (Saldo Pembuka):** Catat stok fisik awal dan modal awal **hanya melalui endpoint resmi** `POST /api/v1/inventory/opening-balance` (dengan `Idempotency-Key` UUID v4 per pool) agar seluruh saldo tercatat pada ledger `stock_movements` (`OPENING_BALANCE`) dan inisialisasi MWA konsisten.
5. **Verifikasi Akhir:** Jalankan rekonsiliasi stok (`POST /api/v1/inventory/reconcile` atau tab **Rekonsiliasi & Kesehatan** pada menu **Laporan & HPP**) dan pastikan status `PASSED` dengan `0` anomali sebelum toko mulai bertransaksi.
